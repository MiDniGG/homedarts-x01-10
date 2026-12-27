"""The text-to-speech engines of Home Assistant as the voice packs use them: what each one
knows of the moods, whether it speaks at home and whether it may cost, and how it says one
sentence in a mood.
"""

from __future__ import annotations

import asyncio
import logging
import math
from collections.abc import Awaitable, Callable, Mapping
from functools import partial
from http import HTTPStatus
from typing import TYPE_CHECKING, Any

import aiohttp
import httpx
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.loader import async_get_integration

from .const import DOMAIN
from .elevenlabs import (
    OddClientError,
    Said,
    async_account,
    async_perform,
    async_rate,
    causes,
    client_of,
    cost_of,
    explained,
    is_over,
    last_day,
    price_of,
    switched_off,
)
from .moods import (
    CLOUD,
    ELEVENLABS,
    GEMINI,
    PIPER,
    PIPER_SPEAKERS,
    Mood,
    Way,
    Ways,
    ways,
)
from .pack_files import AUDIO_TYPES, Recipe, Voice
from .voice_budget import Purse, Refusal, Terms, VoiceRefusedError, Why, books
from .voices import printable

if TYPE_CHECKING:
    from homeassistant.components.tts import TextToSpeechEntity

# Text-to-speech brings its own requirements, which Home Assistant installs with it, so its
# module is imported in the functions here, once there is an engine to speak.

# The seconds in which an engine says one short sentence, also on a slow computer.
PATIENCE = 60
# The engines in the internet that nobody pays for by the word: a subscription that is there
# anyway, and the voice that Home Assistant starts with.
_NO_BILL = {CLOUD, "google_translate"}
# The answers of a provider that are about the question.
_CANT = {HTTPStatus.BAD_REQUEST, HTTPStatus.NOT_FOUND, HTTPStatus.UNPROCESSABLE_ENTITY}
# The errors of a connection that was refused, lost or too slow, in the words of the two
# libraries that Home Assistant asks providers with: they say nothing about the question.
_OUT_OF_REACH = (
    OSError,
    httpx.TransportError,
    aiohttp.ClientConnectionError,
    aiohttp.ClientPayloadError,
)
# The engines that make something of drawn words, such as "one hundred and eeeighty".
_ACTORS = {GEMINI, ELEVENLABS}
# The answers that are about whoever asks: they stay the same a moment later.
_NOT_US = {HTTPStatus.UNAUTHORIZED, HTTPStatus.PAYMENT_REQUIRED, HTTPStatus.FORBIDDEN}
# What somebody asks for who hears what comes of it.
_TAPS = {Why.TAP, Why.SAMPLE}
# Says one sentence.
Speak = Callable[[], Awaitable[Said]]

_LOGGER = logging.getLogger(__name__)


@callback
def platform_of(hass: HomeAssistant, engine: str) -> str | None:
    """The integration of Home Assistant that brings an engine, such as wyoming for
    Piper."""
    entity = er.async_get(hass).async_get(engine)
    return entity.platform if entity else None


async def async_at_home(hass: HomeAssistant, engine: str) -> bool:
    """Whether an engine speaks at home, by what its integration says of itself; one
    that says nothing may send its words anywhere."""
    platform = platform_of(hass, engine)
    if platform is None:
        return False
    integration = await async_get_integration(hass, platform)
    return (integration.iot_class or "").startswith("local")


async def async_may_cost(hass: HomeAssistant, engine: str) -> bool:
    """Whether somebody may get a bill for what an engine says."""
    if platform_of(hass, engine) in _NO_BILL:
        return False
    return not await async_at_home(hass, engine)


@callback
def engine_entity(hass: HomeAssistant, engine: str) -> TextToSpeechEntity | None:
    """The entity of an engine, None for one that isn't there now."""
    state = hass.states.get(engine)
    if state is None or state.state == "unavailable":
        return None
    from homeassistant.components import tts

    # What has a state is an entity, and no engine of YAML, which only has a name.
    return tts.get_engine_instance(hass, engine)  # type: ignore[return-value]


@callback
def require_engine(hass: HomeAssistant, engine: str) -> None:
    """Refuse an engine that Home Assistant doesn't have, or that is off right now: what
    it knows of the moods would be lost for good."""
    if engine_entity(hass, engine) is None:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="voice_pack_engine_missing",
            translation_placeholders={"engine": engine},
        )


@callback
def voice_ways(hass: HomeAssistant, voice: Voice, model: str | None = None) -> Ways:
    """The moods that a voice has, and how its engine is asked for each."""
    entity = engine_entity(hass, voice.engine)
    if entity is None:
        return {}
    known = entity.async_get_supported_voices(voice.language) or []
    return ways(
        platform_of(hass, voice.engine),
        voice.voice,
        entity.supported_options or [],
        {one.voice_id for one in known},
        model,
    )


def acts(platform: str | None, moods: Ways) -> bool:
    """Whether an engine makes something of drawn words."""
    return platform in _ACTORS and bool(moods)


@callback
def missing_voice(
    hass: HomeAssistant, engine: str, language: str, voices: Mapping[Any, object]
) -> str | None:
    """The voice with moods that Piper has for a language and that isn't there, None where
    it is there or where there is none."""
    if platform_of(hass, engine) != PIPER:
        return None
    of = [voice for voice in PIPER_SPEAKERS if voice[:2] == language[:2].lower()]
    return of[0] if of and not voices.keys() & set(of) else None


@callback
def lacks_voices(hass: HomeAssistant) -> bool:
    """Whether ElevenLabs answers, and its account has no voice that anybody could choose,
    such as a free one once ElevenLabs has switched its default voices off."""
    entities = {
        state.entity_id: entity
        for state in hass.states.async_all("tts")
        if platform_of(hass, state.entity_id) == ELEVENLABS
        and (entity := engine_entity(hass, state.entity_id))
    }
    return bool(entities) and not any(
        {
            voice.voice_id
            for language in entity.supported_languages
            for voice in entity.async_get_supported_voices(language) or []
        }
        - switched_off(hass, engine)
        for engine, entity in entities.items()
    )


async def async_refusal(
    hass: HomeAssistant, voice: Voice, recipe: Recipe
) -> Refusal | None:
    """Why nobody asks for anything in the voice of a pack without a tap, None for one that
    speaks."""
    allowed = await books(hass).async_of(voice.engine)
    if refusal := allowed.refusal(voice, recipe.model):
        return refusal
    return Refusal.OVER if is_over(last_day(hass, voice, recipe.until)) else None


async def async_purse(
    hass: HomeAssistant, voice: Voice, model: str | None, cap: float = math.inf
) -> Purse | None:
    """What pays for the sentences of a voice, None for one that nobody pays for. ElevenLabs
    itself tells what a character costs with the model and the voice, when its month turns
    and what is left until then."""
    engine = voice.engine
    if not await async_may_cost(hass, engine):
        return None

    async def look() -> Terms:
        account, rate = await asyncio.gather(
            async_account(hass, engine), async_rate(hass, engine, voice.voice)
        )
        return Terms(price_of(account, model) * rate, account.resets, account.left)

    tells = platform_of(hass, engine) == ELEVENLABS
    return Purse(hass, engine, look if tells else None, cap)


async def async_say(
    hass: HomeAssistant,
    purse: Purse | None,
    voice: Voice,
    recipe: Recipe,
    way: Way,
    text: str,
    why: Why,
) -> tuple[str, bytes]:
    """The type of a sentence, such as .mp3, and its sound, in one of the ways of a recipe.
    Whatever HomeDarts has an engine say comes through here, and what may cost through its
    purse: it counts before the engine hears a word. What the provider makes of the voice is
    remembered: one that it refuses is asked for again only with a tap. So is one whose last
    day is over, as whatever comes then may be in another voice."""
    if why not in _TAPS and is_over(last_day(hass, voice, recipe.until)):
        raise VoiceRefusedError(Refusal.OVER)
    speak = speaker(hass, voice, recipe, way, text)
    if purse is None:
        return (await _async_say(voice.engine, speak))[:2]
    receipt = await purse.async_pay(way.tagged(text), why)
    cost = None
    try:
        said = await _async_say(voice.engine, speak)
        cost = said.cost
    except HomeAssistantError as err:
        cost = cost_of(err)
        if isinstance(err, VoiceRefusedError):
            await books(hass).async_note(voice, recipe.model, err.refusal)
        raise
    finally:
        await purse.async_settle(receipt, cost)
    await books(hass).async_note(voice, recipe.model, None)
    return said[:2]


def speaker(
    hass: HomeAssistant, voice: Voice, recipe: Recipe, way: Way, text: str
) -> Speak:
    """What says a sentence in one of the ways of a recipe. An engine that doesn't speak
    the language refuses it here, before the first sound."""
    words = way.tagged(text)

    async def by_home_assistant(source: str | None = None) -> Said:
        from homeassistant.components import tts

        asked = source or _source(hass, voice, words, recipe, way)
        return Said(*await tts.async_get_media_source_audio(hass, asked))

    client = client_of(hass, voice.engine) if recipe.platform == ELEVENLABS else None
    if not client or not voice.voice or not recipe.model:
        return partial(by_home_assistant, _source(hass, voice, words, recipe, way))
    model, settings = recipe.model, {**recipe.settings, **way.settings}

    async def by_client() -> Said:
        try:
            return await async_perform(client, voice, model, words, settings)
        except OddClientError:
            _LOGGER.debug("The client of ElevenLabs looks different than expected")
            return await by_home_assistant()

    return by_client


def _source(
    hass: HomeAssistant, voice: Voice, text: str, recipe: Recipe, way: Way
) -> str:
    """What the engine is asked for, as a media source."""
    from homeassistant.components import tts

    options = {
        **({"voice": voice.voice} if voice.voice else {}),
        **({"model": recipe.model} if recipe.model else {}),
        **way.options,
    }
    try:
        return tts.generate_media_source_id(
            hass, text, voice.engine, voice.language, options or None, cache=False
        )
    except HomeAssistantError as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="voice_pack_engine",
            translation_placeholders={
                "engine": voice.engine,
                "language": printable(voice.language),
                "error": str(err),
            },
        ) from err


def says_no(err: BaseException) -> bool:
    """Whether an engine can't say something in that way, such as in a mood that its
    provider no longer has, rather than not now: one that is busy, out of order, slow or
    out of reach says nothing about the way. Most tell by the status of their provider, and
    an error without one may be either."""
    status = _status(err)
    return not gives_up(err) and (status is None or status in _CANT)


def gives_up(err: BaseException) -> bool:
    """Whether an engine says the same a moment later, such as with a wrong key or of a voice
    that is gone."""
    return isinstance(err, VoiceRefusedError) or _status(err) in _NOT_US


def _status(err: BaseException) -> int | None:
    """What the provider of an engine answered, None where nobody knows."""
    for cause in causes(err):
        if isinstance(cause, _OUT_OF_REACH):
            return HTTPStatus.REQUEST_TIMEOUT
        for name in ("status_code", "code", "status"):
            if isinstance(status := getattr(cause, name, None), int):
                return status
    return None


async def _async_say(engine: str, ask: Speak) -> Said:
    """The type of a sound and the sound. Whatever goes wrong in the engine is an error
    of Home Assistant, also an engine that never answers: nobody could record any more."""
    try:
        async with asyncio.timeout(PATIENCE):
            extension, audio, cost = await ask()
    except TimeoutError as err:
        raise HomeAssistantError(
            f"{engine} said nothing within {PATIENCE} seconds"
        ) from err
    except Exception as err:
        if (told := explained(err)) is err:
            raise
        raise told from err
    if not audio:
        raise HomeAssistantError(f"{engine} gave an empty sound")
    suffix = f".{extension.lower()}"
    if suffix not in AUDIO_TYPES:
        raise HomeAssistantError(f"{engine} speaks {extension}, not mp3")
    return Said(suffix, audio, cost)


# The moods to show first where an engine is asked for several in the same way.
_TELLING = (
    *(Mood.CALM, Mood.HAPPY, Mood.SHOUT, Mood.ANNOYED, Mood.WHISPER),
    *(Mood.TIPSY, Mood.SLEEPY, Mood.SURPRISED, Mood.TEASING, Mood.EXCITED),
)


def moods_of(moods: Ways) -> list[Mood]:
    """The moods of a voice that sound different, in the order of moods.py: Piper has one
    speaker for a shout and for a surprise."""
    told: list[Mood] = []
    for mood in _TELLING:
        if mood in moods and moods[mood] not in [moods[other] for other in told]:
            told.append(mood)
    return [mood for mood in Mood if mood in told]
