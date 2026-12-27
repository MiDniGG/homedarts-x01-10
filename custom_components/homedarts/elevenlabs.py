"""ElevenLabs as an engine of the caller, by way of Home Assistant's own integration.

The key stays with Home Assistant: HomeDarts neither asks for it nor reads it. Home
Assistant's integration takes the voice and the model with each sentence, but how steady a
voice stays, so how much it acts, is one setting for everything. A caller needs it by the
mood of each call, so HomeDarts asks the client that the integration keeps, with the
sentence and its settings.

Home Assistant promises nothing about that client: it has no way for one integration to
offer something to another besides its entities and actions. So nothing here relies on it.
Without a client that looks as expected, ElevenLabs is an engine like every other, which
gets the voice, the model and the tags of the moods through Home Assistant and only stays
as steady as its own settings say. tests/test_elevenlabs.py compares what is used here with
the source of the integration, and the browser test with the client itself, so a change in
Home Assistant is noticed before it reaches anybody
(docs/decisions/1102-elevenlabs-through-home-assistants-client.md).
"""

from __future__ import annotations

import asyncio
import inspect
import logging
import re
from collections.abc import Callable, Iterator, Mapping
from dataclasses import asdict, dataclass
from datetime import date
from functools import partial
from typing import Any, NamedTuple

from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN
from .moods import ELEVENLABS, EXPRESSIVE
from .pack_files import Voice
from .voice_budget import (
    OutOfCreditsError,
    PausedError,
    Refusal,
    VoiceRefusedError,
    counted,
)

_LOGGER = logging.getLogger(__name__)

# The settings of a voice that hold for every mood. Version 4 knows these two alone, and
# version 3 leaves out what it doesn't know.
SETTINGS = {"similarity_boost": 0.75}
# What its errors say when the credits of the month are used up, now and in earlier years.
_NO_CREDITS = {"insufficient_credits", "quota_exceeded"}
# What they say of a voice that it doesn't have, and of one that is not for this account, or not
# with that model, such as one of its library without a paid plan
# (https://elevenlabs.io/docs/eleven-api/resources/errors). Anything else may pass, such as a
# bill that is still open.
_GONE = {"voice_not_found"}
_DENIED = {
    *("voice_access_denied", "subscription_required", "feature_not_available"),
    "paid_plan_required",
}
# The voices that it once gave to every account, which it calls default voices today and
# premade in its answers, and their last day
# (https://elevenlabs.io/docs/overview/capabilities/voices).
_PREMADE = "premade"
DEFAULTS_END = date(2026, 12, 31)
# Those that it names itself, as of December 27, 2026
# (https://elevenlabs.io/docs/help-center/product/voices/my-voices/what-are-default-voices).
# Once they are gone, no account tells of them any more, and whoever updates HomeDarts only
# then has a pack that knows of no last day. Its legacy voices were default ones before, but
# their identifiers go on, in another voice, so they are none of these
# (https://elevenlabs.io/docs/help-center/product/voices/my-voices/what-are-legacy-voices).
DEFAULTS = {
    "CwhRBWXzGAHq8TQ4Fs17": "Roger",
    "EXAVITQu4vr4xnSDxMaL": "Sarah",
    "FGY2WhTYpPnrIDTdsKH5": "Laura",
    "IKne3meq5aSn9XLyUdCD": "Charlie",
    "JBFqnCBsd6RMkjVDRZzb": "George",
    "N2lVS1w4EtoT3dr4eOWO": "Callum",
    "SAz9YHcvj6GT2YYXdXww": "River",
    "SOYHLrjzK2X1ezoPC6cr": "Harry",
    "TX3LPaxmHKxFdv7VOQHJ": "Liam",
    "Xb7hH8MSUJpSbSDYk0k2": "Alice",
    "XrExE9yKIg1WjnnlVkGX": "Matilda",
    "bIHbv24MWmeRgasZH58o": "Will",
    "cgSgspJ2msm6clMCkdW9": "Jessica",
    "cjVigY5qzO86Huf0OWal": "Eric",
    "iP95p4xoKVk53GoZ742B": "Chris",
    "nPczCjzI2devNBz1zQrb": "Brian",
    "onwK4e9ZLuTAKqWW03F9": "Daniel",
    "pFZP5JQG7iQjIQuC4Bku": "Lily",
    "pqHfZKP75CvOlQylNhV4": "Bill",
}
# The voices of an account by its engine, where Home Assistant doesn't keep them, with what its
# integration kept when they were asked for.
LISTS: HassKey[dict[str, tuple[Any, list[Any]]]] = HassKey(
    f"{DOMAIN}_elevenlabs_voices"
)
# The head of an answer in which it says what the sentence has cost, in credits.
_COST = "character-cost"
# What a voice of the library is as long as nobody has withdrawn it: the one that its owner
# shares, and what somebody has taken over from there.
_PUBLISHED = {"enabled", "copied"}
# What a voice costs for each credit of others where ElevenLabs says something of it that
# nobody can count with, or nothing at all: rather too much, until its answer says what a
# sentence has cost.
_DEAR = 10
# The voice in the options of its integration: Home Assistant speaks with that one where
# nobody names any.
CONF_VOICE = "voice"
# The seconds for a look at the account.
_LOOK = 10
# What makes a voice one for a caller, in its name, its description and its labels.
_ANNOUNCER = re.compile(
    r"announc|commentat|sport|stadium|arena|\bmc\b|\bhost\b|hype|wrestl|boxing|"
    r"energetic|dramatic|booming|powerful|epic|loud|trailer|entertain",
    re.IGNORECASE,
)


class OddClientError(Exception):
    """The client doesn't look as expected, and ElevenLabs was asked for nothing."""


class Said(NamedTuple):
    """A sentence: the type of its sound, such as mp3, the sound, and what its provider says
    that it has cost, None where it says nothing."""

    extension: str
    audio: bytes
    cost: float | None = None


@dataclass(frozen=True)
class Model:
    """A model that acts, and how much of a credit a character costs."""

    id: str
    name: str
    price: float


@dataclass(frozen=True)
class Account:
    """What ElevenLabs tells of the account: the models that act, the best first, and,
    where the key may ask for it, how many credits are left of how many, until when, and
    whether it goes on after them, for money."""

    models: list[Model]
    left: int | None = None
    limit: int | None = None
    resets: int | None = None
    extends: bool = False

    def told(self) -> dict[str, Any]:
        return asdict(self)


@callback
def _entry(hass: HomeAssistant, engine: str) -> ConfigEntry | None:
    """The integration of an engine while it is loaded."""
    entity = er.async_get(hass).async_get(engine)
    entry = (
        hass.config_entries.async_get_entry(entity.config_entry_id)
        if entity and entity.config_entry_id
        else None
    )
    return entry if entry and entry.state is ConfigEntryState.LOADED else None


@callback
def _runtime(hass: HomeAssistant, engine: str) -> Any:
    """What the integration of an engine keeps while it is loaded, or None."""
    return getattr(_entry(hass, engine), "runtime_data", None)


@callback
def is_off(hass: HomeAssistant) -> bool:
    """Whether somebody has connected ElevenLabs, and it doesn't answer Home Assistant now,
    such as with a key that it no longer takes."""
    entries = hass.config_entries.async_entries(
        ELEVENLABS, include_ignore=False, include_disabled=False
    )
    return bool(entries) and all(
        entry.state is not ConfigEntryState.LOADED for entry in entries
    )


@callback
def client_of(hass: HomeAssistant, engine: str) -> Any:
    """The client of the integration, None for one that doesn't look as expected."""
    client = getattr(_runtime(hass, engine), "client", None)
    speech = getattr(client, "text_to_speech", None)
    return client if callable(getattr(speech, "convert", None)) else None


@callback
def announcers(hass: HomeAssistant, engine: str, voices: Mapping[Any, str]) -> set[Any]:
    """The voices that suit a caller, of those with their names: by what ElevenLabs says
    of them, where the integration keeps it."""
    texts = dict(voices)
    for voice in _told(hass, engine):
        known = getattr(voice, "voice_id", None)
        if known in texts:
            labels = getattr(voice, "labels", None)
            labels = labels.values() if isinstance(labels, Mapping) else ()
            about = getattr(voice, "description", None) or ""
            texts[known] = " ".join(map(str, [texts[known], about, *labels]))
    return {voice for voice, text in texts.items() if _ANNOUNCER.search(text)}


@callback
def _told(hass: HomeAssistant, engine: str) -> list[Any]:
    """What ElevenLabs has told of the voices of the account, as far as anybody keeps it."""
    runtime = _runtime(hass, engine)
    asked, voices = hass.data.get(LISTS, {}).get(engine, (None, []))
    kept = getattr(runtime, "voices", voices if runtime is asked else None)
    return kept if isinstance(kept, list) else []


async def async_ask_voices(hass: HomeAssistant, engine: str) -> None:
    """Home Assistant keeps the voices of the account since 2026.11. An earlier one asks for
    them when it starts, and so does HomeDarts then, once, which is free: else nobody would
    know which of them ElevenLabs switches off."""
    runtime, client = _runtime(hass, engine), client_of(hass, engine)
    lists = hass.data.setdefault(LISTS, {})
    known = hasattr(runtime, "voices") or lists.get(engine, (None,))[0] is runtime
    if client is None or known:
        return
    answer = await _ask(hass, lambda: client.voices.get_all)
    if isinstance(voices := getattr(answer, "voices", None), list):
        lists[engine] = runtime, voices


@callback
def _leave(hass: HomeAssistant, engine: str) -> dict[Any, bool]:
    """Whether ElevenLabs switches each voice off, of those of which anybody knows what they
    are: by its own list, and by what the account says, which counts first. One that somebody
    has taken from its library stays, whatever it is called."""
    entity = er.async_get(hass).async_get(engine)
    ours = entity is not None and entity.platform == ELEVENLABS
    return dict.fromkeys(DEFAULTS if ours else (), True) | {
        getattr(voice, "voice_id", None): voice.category == _PREMADE
        and getattr(voice, "sharing", None) is None
        for voice in _told(hass, engine)
        if getattr(voice, "category", None)
    }


@callback
def leaving(hass: HomeAssistant, engine: str) -> set[Any]:
    """The voices that ElevenLabs switches off."""
    return {voice for voice, leaves in _leave(hass, engine).items() if leaves}


@callback
def switched_off(hass: HomeAssistant, engine: str) -> set[Any]:
    """Those that it has switched off by now, whatever it still tells of them."""
    return leaving(hass, engine) if is_over(DEFAULTS_END) else set()


@callback
def last_day(hass: HomeAssistant, voice: Voice, known: date | None) -> date | None:
    """The last day of a voice that ElevenLabs switches off, None for any other. Of one that
    its list doesn't name, nobody tells once it is gone, or while ElevenLabs doesn't answer,
    and what was `known` holds."""
    leaves = _leave(hass, voice.engine).get(voice.voice)
    if leaves is None:
        return known
    return DEFAULTS_END if leaves else None


@callback
def is_over(until: date | None) -> bool:
    """Whether the last day of a voice is over."""
    return until is not None and dt_util.now().date() > until


async def _ask(hass: HomeAssistant, question: Callable[[], Any]) -> Any:
    """What the client answers, None where it doesn't."""
    try:
        async with asyncio.timeout(_LOOK):
            # The client reads each part of itself from the disk when it is first used.
            method = await hass.async_add_executor_job(question)
            return await method()
    except Exception as err:
        _LOGGER.debug("ElevenLabs told nothing: %s", type(err).__name__)
        return None


@callback
def in_library(hass: HomeAssistant, engine: str, voice: str) -> bool:
    """Whether everybody can have a voice: one of the library in which people publish
    theirs, and in which nobody has withdrawn it. Of a voice that somebody has made of a
    person for themselves, ElevenLabs says something else or nothing. Those that came with
    every account are none: ElevenLabs switches them off."""
    for one in _told(hass, engine):
        if getattr(one, "voice_id", None) == voice:
            shared = getattr(one, "sharing", None)
            return (
                getattr(shared, "enabled_in_library", None) is True
                and getattr(shared, "status", None) in _PUBLISHED
            )
    return False


async def async_account(hass: HomeAssistant, engine: str) -> Account:
    """What the account has. Both questions are free, and neither has to be answered: the
    key of Home Assistant may see the models, but the credits only with one more
    permission."""
    client = client_of(hass, engine)
    if client is None:
        return Account(_models(None))
    models, credits = await asyncio.gather(
        _ask(hass, lambda: client.models.list),
        _ask(hass, lambda: client.user.subscription.get),
    )
    limit = getattr(credits, "character_limit", None)
    used = getattr(credits, "character_count", None)
    if not isinstance(limit, int) or not isinstance(used, int):
        return Account(_models(models))
    resets = getattr(credits, "next_character_count_reset_unix", None)
    return Account(
        _models(models),
        max(0, limit - used),
        limit,
        resets if isinstance(resets, int) else None,
        # A number of credits, or that there is no end to them.
        getattr(credits, "max_credit_limit_extension", 0) not in (0, None),
    )


def _models(told: Any) -> list[Model]:
    """The models that act, of those that the account has; all we know of where it says
    nothing."""
    if not told or not isinstance(told, list | tuple):
        return [
            Model(model, name, price) for model, (name, price) in EXPRESSIVE.items()
        ]
    there = {getattr(model, "model_id", None): model for model in told}
    found = []
    for model, (name, price) in EXPRESSIVE.items():
        if model in there:
            rates = getattr(there[model], "model_rates", None)
            rate = getattr(rates, "character_cost_multiplier", None)
            own = getattr(there[model], "name", None)
            found.append(Model(model, own or name, counted(rate) or price))
    return found


def price_of(account: Account, model: str | None) -> float:
    """What a character costs with a model, by the account, else by what we know."""
    if model is None:
        return 1
    told = {one.id: one.price for one in account.models}
    return told.get(model, EXPRESSIVE[model][1])


@callback
def rate_of(hass: HomeAssistant, engine: str, voice: str | None) -> float:
    """How many times the price of its model a voice costs, as far as anybody has heard of
    it: some of the library have a rate of their own, which their owner set years ago
    (https://elevenlabs.io/docs/help-center/product/voices/voice-library/what-are-custom-rates-and-credit-multipliers)."""
    return _rate(_known(hass, engine, _speaks(hass, engine, voice)))


async def async_rate(hass: HomeAssistant, engine: str, voice: str | None) -> float:
    """The same for whoever is about to pay: a voice that Home Assistant hasn't heard of,
    such as one that is newer than its start, is asked for, which is free. One of which
    nobody tells anything is a dear one: without a voice or a model, Home Assistant speaks,
    which doesn't say what a sentence has cost."""
    await async_ask_voices(hass, engine)
    client, voice = client_of(hass, engine), _speaks(hass, engine, voice)
    told = _known(hass, engine, voice)
    if told is None and client and voice:
        told = await _ask(hass, lambda: partial(client.voices.get, voice))
    return _DEAR if told is None else _rate(told)


@callback
def _speaks(hass: HomeAssistant, engine: str, voice: str | None) -> str | None:
    """The voice that is heard: the one that somebody has chosen in the integration where
    nobody names any."""
    entry = _entry(hass, engine)
    return voice or (entry.options.get(CONF_VOICE) if entry else None)


@callback
def _known(hass: HomeAssistant, engine: str, voice: str | None) -> Any:
    """What ElevenLabs has told of a voice, None for one that nobody has heard of."""
    told = _told(hass, engine) if voice else ()
    return next((one for one in told if getattr(one, "voice_id", None) == voice), None)


def _rate(told: Any) -> float:
    """The rate in what ElevenLabs tells of a voice, 1 where it tells none. None of its pages
    names one below: it would cost less than it counts until the answer says so."""
    rate = getattr(getattr(told, "sharing", None), "rate", None)
    if rate is None:
        return 1
    number = counted(rate)
    return _DEAR if number is None else max(1, number)


@callback
def known_price(hass: HomeAssistant, voice: Voice, model: str | None) -> float:
    """What a character costs with a voice and a model, without a look at the account, which
    would hold up whoever only wants to see it."""
    return price_of(Account([]), model) * rate_of(hass, voice.engine, voice.voice)


def cost_in(headers: Any) -> float | None:
    """What an answer says that it has cost, None for one that says nothing."""
    if not isinstance(headers, Mapping):
        return None
    told = {str(name).lower(): value for name, value in headers.items()}
    try:
        return counted(float(told[_COST]))
    except (KeyError, TypeError, ValueError):
        return None


def cost_of(err: BaseException) -> float | None:
    """What a sentence has cost that failed, where its provider says so."""
    for cause in causes(err):
        if (cost := cost_in(getattr(cause, "headers", None))) is not None:
            return cost
    return None


def causes(err: BaseException) -> Iterator[BaseException]:
    """An error and what caused it, each once: an engine may raise an error from itself."""
    seen: list[BaseException] = []
    cause: BaseException | None = err
    while cause is not None and cause not in seen:
        seen.append(cause)
        yield cause
        cause = cause.__cause__


async def async_perform(
    client: Any, voice: Voice, model: str, text: str, settings: Mapping[str, float]
) -> Said:
    """A sentence with settings of its own. The client that also gives the head of the
    answer tells what it has cost; without it, the one that Home Assistant uses will do."""
    how = {
        "text": text,
        "model_id": model,
        "language_code": re.split(r"[-_]", voice.language)[0].lower(),
        "voice_settings": dict(settings),
        "output_format": "mp3_44100_128",
    }
    speech = client.text_to_speech
    raw = getattr(speech, "with_raw_response", None)
    answer = _begun(getattr(raw, "convert", None), voice.voice, how, "__aenter__")
    if answer is not None:
        async with answer as heard:
            audio = b"".join([part async for part in heard.data])
            return Said("mp3", audio, cost_in(heard.headers))
    parts = _begun(speech.convert, voice.voice, how, "__aiter__")
    if parts is None:
        raise OddClientError
    return Said("mp3", b"".join([part async for part in parts]))


def _begun(convert: Any, voice: str | None, how: dict[str, Any], has: str) -> Any:
    """What a method of the client gives before anything is sent, None for one that isn't
    there, wants something else or gives something else."""
    if not callable(convert):
        return None
    try:
        begun = convert(voice, **how)
    except TypeError:
        return None
    if hasattr(begun, has):
        return begun
    if inspect.iscoroutine(begun):
        begun.close()
    return None


def _answer(err: BaseException) -> tuple[Any, dict[str, Any], set[Any]]:
    """The error of the client in an error, also in one of Home Assistant, None without one,
    with what ElevenLabs says in it, and its codes."""
    source = next((one for one in (err, *err.args) if hasattr(one, "body")), None)
    body = getattr(source, "body", None)
    detail = body.get("detail") if isinstance(body, dict) else None
    detail = detail if isinstance(detail, dict) else {}
    return source, detail, {detail.get("code"), detail.get("status")}


def refusal_of(err: BaseException) -> Refusal | None:
    """Whether ElevenLabs refuses the voice that it was asked for, whatever it shall say.
    None for whatever may pass, such as without an answer, with a key that it doesn't take or
    with a bill that is still open, and for an answer that nobody knows."""
    says = _answer(err)[2]
    if _GONE & says:
        return Refusal.GONE
    return Refusal.DENIED if _DENIED & says else None


def explained(err: Exception) -> HomeAssistantError:
    """An error of ElevenLabs in its own words, also one that came through Home Assistant,
    and never with the head of its answer, which is nobody's business."""
    if isinstance(err, PausedError):
        return err
    source, detail, says = _answer(err)
    if source is None:
        if isinstance(err, HomeAssistantError):
            return err
        return HomeAssistantError(str(err) or type(err).__name__)
    if _NO_CREDITS & says:
        return OutOfCreditsError()
    if refusal := refusal_of(err):
        _LOGGER.debug("ElevenLabs refuses a voice: %s", detail.get("message"))
        return VoiceRefusedError(refusal)
    if "invalid_api_key" in says:
        return HomeAssistantError(
            translation_domain=DOMAIN, translation_key="voice_pack_key"
        )
    message = detail.get("message")
    if isinstance(message, str):
        return HomeAssistantError(message)
    return HomeAssistantError(
        f"ElevenLabs answers with {getattr(source, 'status_code', None)}"
    )
