"""The settings of the caller record a voice pack with one tap: which engines Home
Assistant has and which voices they speak, a recording that goes on when the page is
closed, and what the pack needs from then on by itself: the name of whoever takes part
in a game, as soon as they do, and the calls of a new release, while nobody plays.

A name is personal. It is recorded with the engine that somebody chose here for the pack and
with no other, and the settings say where that engine speaks. A pack that somebody copied
into the folder stays as it is, also one that HomeDarts recorded in another home.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import math
import re
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from contextlib import asynccontextmanager
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from functools import partial
from pathlib import Path
from typing import TYPE_CHECKING, Any

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)
from homeassistant.helpers.start import async_at_started
from homeassistant.util import dt as dt_util
from homeassistant.util import language as language_util
from homeassistant.util.hass_dict import HassKey

from .calls import phrases, speaks
from .const import DOMAIN, PLAYER_DELETED
from .elevenlabs import (
    DEFAULTS_END,
    Account,
    announcers,
    async_account,
    async_ask_voices,
    known_price,
    last_day,
    leaving,
    rate_of,
    switched_off,
)
from .engines import (
    async_at_home,
    async_may_cost,
    async_purse,
    async_refusal,
    async_say,
    engine_entity,
    missing_voice,
    moods_of,
    platform_of,
    require_engine,
)
from .moments import parse_moment
from .moods import ELEVENLABS, Feeling, Mood, felt, pointed, ways
from .pack_calls import Call
from .pack_files import (
    AUDIO_TYPES,
    Mark,
    Recipe,
    Voice,
    others_files,
    pack_size,
    pack_sounds,
    read_mark,
    recorded_files,
)
from .pack_recording import (
    Names,
    alone,
    async_ask_voice,
    async_calls,
    async_complete_voice_pack,
    async_names,
    async_record_pack,
    async_remember_day,
    async_state,
    async_voice_of,
    failed,
    new_recipe,
    over_soon,
    packs_folder,
    price,
    recorded_pack,
    recording,
)
from .sayings import OFF
from .spelling import plain, spelled
from .voice_budget import (
    DAWN,
    NoRoomError,
    PausedError,
    VoiceRefusedError,
    Why,
    books,
)
from .voice_names import async_forget_name, known_names, spoken_as
from .voice_package import added_files
from .voice_takes import takes
from .voices import async_home, async_mark, shortened, valid_pack, voice_folder

if TYPE_CHECKING:
    from .games import BoardGames
    from .games_coordinator import AutodartsGamesCoordinator
    from .runtime import AutodartsConfigEntry

# Sent with every sound of a recording and at its end.
RECORDING_CHANGED = f"{DOMAIN}_voice_recording"
LAST: HassKey[Recording] = HassKey(f"{DOMAIN}_voice_recording")

KEEPING: HassKey[Keeping] = HassKey(f"{DOMAIN}_voice_names")

# After a voice that may cost had failed, also for want of credits, nobody asks its engine
# again for so long without a tap: each attempt may cost as much as a sound that is there.
FAILED: HassKey[dict[str, datetime]] = HassKey(f"{DOMAIN}_voice_failed")
FAILED_FOR = timedelta(hours=12)
# What the engines that may cost have said as samples since Home Assistant started, and how
# much of it is kept: the same words again cost nothing, on whatever screen.
SAMPLES: HassKey[Samples] = HassKey(f"{DOMAIN}_voice_samples")
MANY_SAMPLES = 60
# After so long without a dart, nobody plays a game any more that still stands there.
LEFT_STANDING = timedelta(minutes=10)

_LOGGER = logging.getLogger(__name__)


@dataclass
class Recording:
    """How far the last recording of a pack has come."""

    pack: str
    done: int = 0
    total: int = 0
    # recording, done, failed or, by an engine that has said what it may or by somebody who
    # stopped it, paused, the last two with the reason in the language of the user.
    state: str = "recording"
    error: str | None = None
    stopped: bool = False


@dataclass
class Samples:
    """What was said, by what it was asked with, and one question at a time."""

    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    said: dict[str, tuple[str, bytes]] = field(default_factory=dict)


@dataclass
class Keeping:
    """The one task that keeps the packs up to date, however often the players change
    while it waits for an engine, whether they did since it looked, and when a game last
    began or ended; whether it stepped aside for somebody who tapped, and the pack that it
    leaves alone, as somebody is about to delete it."""

    running: bool = False
    changed: bool = False
    touched: datetime | None = None
    aside: bool = False
    # Who has been at a board this evening, by the key of the name, and on which day it
    # began.
    tonight: dict[str, str] = field(default_factory=dict)
    day: date | None = None
    leaves: str | None = None


@callback
def recording_state(hass: HomeAssistant) -> dict[str, Any] | None:
    """The last recording since Home Assistant started, or None."""
    last = hass.data.get(LAST)
    return asdict(last) if last else None


@callback
def _boards(hass: HomeAssistant) -> Iterator[BoardGames | None]:
    """The games of every board, None for a board that isn't loaded."""
    for entry in hass.config_entries.async_entries(DOMAIN, include_ignore=False):
        loaded = entry.state is ConfigEntryState.LOADED
        yield entry.runtime_data.local.games if loaded else None


@callback
def players(hass: HomeAssistant) -> tuple[list[str], list[str] | None]:
    """Whose names a pack says, on any board: those who have finished a leg, whoever
    takes part in a game or a tournament right now, and those that somebody has typed in
    ahead of time. And whose names stay in a pack besides: everybody with a profile and
    whoever was there this evening, or None, all of them, while a board is away, whose
    players nobody knows. The host greets the room as well, see host.py."""
    names = [one.name for one in known_names(hass) if one.ahead]
    stay = list(hass.data.setdefault(KEEPING, Keeping()).tonight.values())
    boards = list(_boards(hass))
    for games in filter(None, boards):
        profiles = games.practice.profiles.players.values()
        names += [profile.name for profile in profiles if profile.legs_played]
        names += [*games.practice.at_the_board(), *games.tournament.entrants()]
        stay += [profile.name for profile in profiles]
        if room := games.practice.room():
            names.append(room)
            stay.append(room)
    return names, None if None in boards else stay


@callback
def _remember(hass: HomeAssistant) -> None:
    """Note who is at the boards. A guest who leaves without a profile may come back in the
    same evening, and nobody should pay for the name and its sentences again. An evening ends
    in the morning, as it does for what the show may cost."""
    keeping = hass.data.setdefault(KEEPING, Keeping())
    day = (dt_util.now() - timedelta(hours=DAWN)).date()
    if day != keeping.day:
        keeping.day, keeping.tonight = day, {}
    for games in filter(None, _boards(hass)):
        for name in (*games.practice.at_the_board(), *games.tournament.entrants()):
            keeping.tonight[name.strip().lower()] = name


@callback
def _forget(hass: HomeAssistant, name: str) -> None:
    """A player was deleted: the name goes from the evening, too, and what somebody has
    typed in of it, unless another board has a player of this name, or is away: nobody knows
    then whether it has."""
    key = name.strip().lower()
    hass.data.setdefault(KEEPING, Keeping()).tonight.pop(key, None)
    _, stay = players(hass)
    if stay is not None and key not in {one.strip().lower() for one in stay}:
        hass.async_create_task(async_forget_name(hass, name))


@callback
def _quiet(hass: HomeAssistant) -> bool:
    """Whether nobody plays on any board, so that an engine can speak for a while. A game
    that somebody left standing, as before an update, is no reason to wait for ever."""
    touched = hass.data.setdefault(KEEPING, Keeping()).touched
    entries = hass.config_entries.async_entries(DOMAIN, include_ignore=False)
    # Also a board that is just being set up again.
    known = [getattr(entry, "runtime_data", None) for entry in entries]
    played = [
        at
        for runtime in filter(None, known)
        if runtime.local.games.practice.goes_on
        for at in (touched, parse_moment(runtime.local.games.training.last_activity))
        if at is not None
    ]
    return all(dt_util.utcnow() - at > LEFT_STANDING for at in played)


Packs = list[tuple[str, dict[str, list[str]], Mark | None]]
# A pack in its folder, with its sounds and what it keeps of its recording.
There = tuple[Path, dict[str, list[str]], Mark]


def _packs(voices: Path, home: str) -> Packs:
    """Every pack with its sounds and what it keeps of its recording; runs in the
    executor."""
    if not voices.is_dir():
        return []
    return [
        (folder.name, sounds, read_mark(folder, home))
        for folder in sorted(voices.iterdir(), key=lambda path: path.name.lower())
        if valid_pack(folder.name) and (sounds := pack_sounds(folder, home))
    ]


async def async_voice_packs(
    hass: HomeAssistant, admin: bool = True
) -> list[dict[str, Any]]:
    """The packs to choose from: the number of their sounds, and of a pack that the
    integration recorded how many calls it lacks or says with other words than today, and
    names where it has any, how many files are somebody's own, whatever they are, and how
    many sounds a recording has put aside. Its size is what it takes on the disk, None for a
    link to a pack elsewhere. What a voice costs is for the administrators, who may change it:
    what is said of it, and in characters what the pack lacks."""
    found = voice_folder(hass)
    if found is None:
        return []
    everybody = players(hass)[0]
    home = await async_home(hass)
    packs = []
    for pack, sounds, mark in await hass.async_add_executor_job(_packs, found[1], home):
        missing: list[Call] = []
        own, aside, budget, refused = 0, 0, None, False
        refusal, until = None, None
        # Of one whose voice nobody knows any more, whatever its recipe has.
        ours = (
            {*(mark.recipe.sounds or ()), *(mark.names or {}).values()} if mark else ()
        )
        if mark and (voice := mark.voice):
            files = recorded_files(sounds)
            state = await async_state(hass, found[1] / pack, voice, mark, files)
            missing, ours = state.lacking, state.ours
            if mark.speaks_names:
                names = await async_names(hass, voice, mark, everybody, sounds)
                missing = [*names.calls(mark.recipe.feeling), *missing]
            budget = await _budget(hass, voice.engine) if admin else None
            if admin and mark.speaks_names and (budget is None or budget["show"]):
                refused = await takes(hass).async_refused()
            if budget:
                refusal = await async_refusal(hass, voice, mark.recipe)
                until = last_day(hass, voice, mark.recipe.until)
                each = known_price(hass, voice, mark.recipe.model)
                budget["missing"] = math.ceil(price(mark.recipe, missing) * each)
        if mark:
            own, aside = await hass.async_add_executor_job(
                others_files, found[1] / pack, ours
            )
        else:
            own = await hass.async_add_executor_job(added_files, found[1] / pack)
        packs.append(
            {
                "pack": pack,
                "size": await hass.async_add_executor_job(pack_size, found[1] / pack),
                "sounds": sum(len(files) for files in sounds.values()),
                "recorded": mark is not None,
                "missing": len(missing),
                # The files that somebody has put into a recorded pack, which stay.
                "own": own,
                "aside": aside,
                "budget": budget,
                # Whether the folder of the whole sentences takes no files.
                "refused": refused,
                # Why it gets nothing more without a tap, and the last day of a voice that its
                # provider switches off.
                "voice_refused": refusal,
                "until": until.isoformat() if until else None,
            }
        )
    return packs


async def async_price_again(hass: HomeAssistant, pack: str) -> int | None:
    """What it would cost to record a pack once more, in characters, with the names of the
    players where it has any; None for one that costs nothing, or that nobody can record."""
    mark = await async_mark(hass, pack)
    if mark is None or (voice := mark.voice) is None:
        return None
    if not await async_may_cost(hass, voice.engine):
        return None
    everybody = players(hass)[0] if mark.speaks_names else ()
    names = Names.of(everybody, spoken_as(hass))
    calls = await async_calls(hass, voice, mark.recipe)
    said = price(mark.recipe, [*names.calls(mark.recipe.feeling), *calls])
    return math.ceil(said * known_price(hass, voice, mark.recipe.model))


async def _budget(hass: HomeAssistant, engine: str) -> dict[str, Any] | None:
    """What an engine may cost in a month and what it has cost, with all its voices, and what
    of it goes without a tap, also in one evening of the show; None where nobody pays."""
    if not await async_may_cost(hass, engine):
        return None
    allowed = await books(hass).async_of(engine)
    return {
        "engine": engine,
        "limit": allowed.limit,
        "spent": math.ceil(allowed.spent),
        "grows": allowed.grows,
        "names": allowed.names,
        "show": allowed.show,
    }


async def _characters(
    hass: HomeAssistant, voice: Voice, model: str | None, there: There | None = None
) -> dict[str, int]:
    """What a pack is worth in characters, by its feeling, the names of the players
    included: a complete one, or of the one that is `there` already what it lacks or says
    otherwise."""
    everybody = players(hass)[0]
    found = {}
    for feeling in Feeling:
        recipe = new_recipe(hass, voice, feeling, model=model)
        if there is None:
            names = Names.of(everybody, spoken_as(hass))
            calls = await async_calls(hass, voice, recipe)
        else:
            folder, sounds, mark = there
            files = recorded_files(sounds)
            names = await async_names(hass, voice, mark, everybody, sounds, recipe)
            state = await async_state(hass, folder, voice, mark, files, recipe)
            calls = state.lacking
        found[feeling.value] = price(recipe, [*names.calls(feeling), *calls])
    return found


async def _recorded(
    hass: HomeAssistant, engine: str, name: str, voices: list[dict[str, Any]]
) -> None:
    """Tell of each voice whose pack a recording would complete the model that it has and
    what is still to be said."""
    home, found = await async_home(hass), voice_folder(hass)

    def look(folder: Path) -> Iterator[There | None]:
        for one in voices:
            voice = Voice(engine, one["language"], one["voice"])
            pack = folder / _pack_for(folder, one["name"] or name, voice, home)
            mark = read_mark(pack, home)
            yield (pack, pack_sounds(pack, home) or {}, mark) if mark else None

    if found is None:
        return
    packs = await hass.async_add_executor_job(lambda: list(look(found[1])))
    for one, there in zip(voices, packs, strict=True):
        if there and (voice := there[2].voice):
            model = there[2].recipe.model
            left = await _characters(hass, voice, model, there)
            one["recorded"] = {"model": model, "characters": left}


def _voices(
    hass: HomeAssistant, engine: str, language: str, model: str | None
) -> list[dict[str, Any]]:
    """The voices of an engine for a language with the moods of each, the best match of
    the language first."""
    entity = engine_entity(hass, engine)
    if entity is None:
        return []
    platform, options = platform_of(hass, engine), entity.supported_options or []
    voices: dict[str, dict[str, Any]] = {}
    for spoken in language_util.matches(
        language, entity.supported_languages, hass.config.country
    ):
        # An engine without voices to choose from has one for each language, and one
        # voice may speak several.
        known = entity.async_get_supported_voices(spoken) or []
        named: dict[str | None, str | None]
        named = {voice.voice_id: voice.name for voice in known} or {None: None}
        ids = {voice.voice_id for voice in known}
        for voice, name in named.items():
            moods = moods_of(ways(platform, voice, options, ids, model))
            one = {"language": spoken, "voice": voice, "name": name, "moods": moods}
            voices.setdefault(voice or spoken, one)
    return list(voices.values())


async def _engine(
    hass: HomeAssistant, engine: str, name: str, language: str
) -> dict[str, Any] | None:
    """An engine with what the settings say of it, None for one without a voice of the
    language."""
    account: Account | None = None
    if platform_of(hass, engine) == ELEVENLABS:
        await async_ask_voices(hass, engine)
        account, name = await async_account(hass, engine), "ElevenLabs"
    model = account.models[0].id if account and account.models else None
    voices = _voices(hass, engine, language, model)
    if account:
        # An account without any voice has none to choose from, see lacks_voices.
        gone = {None, *switched_off(hass, engine)}
        voices = [voice for voice in voices if voice["voice"] not in gone]
    if not voices:
        return None
    names = {voice["voice"]: voice["name"] or "" for voice in voices}
    suited = announcers(hass, engine, names) if account else set()
    leaves = leaving(hass, engine) if account else set()
    for voice in voices:
        voice["announcer"] = voice["voice"] in suited
        voice["rate"] = rate_of(hass, engine, voice["voice"])
        voice["until"] = DEFAULTS_END.isoformat() if voice["voice"] in leaves else None
    first = Voice(engine, voices[0]["language"], voices[0]["voice"])
    if costs := await async_may_cost(hass, engine):
        await _recorded(hass, engine, name, voices)
    return {
        "engine": engine,
        "name": name,
        "platform": platform_of(hass, engine),
        "at_home": await async_at_home(hass, engine),
        "costs": costs,
        "characters": await _characters(hass, first, model) if costs else None,
        "account": account.told() if account else None,
        "budget": await _budget(hass, engine),
        # Those for announcers first, then those with moods, and last those that go.
        "voices": sorted(
            voices,
            key=lambda one: (
                one["until"] is not None,
                not one["announcer"],
                not one["moods"],
            ),
        ),
        # A voice with moods that somebody could add.
        "more": missing_voice(hass, engine, language, names),
    }


async def async_voice_engines(
    hass: HomeAssistant, language: str
) -> list[dict[str, Any]]:
    """The engines of Home Assistant that speak a language, those at home first, with
    their voices and the moods of each. An engine that may cost comes with the characters
    of a pack, and ElevenLabs with what its account tells."""
    found = [
        await _engine(hass, state.entity_id, state.name, language)
        for state in hass.states.async_all("tts")
    ]
    engines = [engine for engine in found if engine]
    return sorted(engines, key=lambda engine: not engine["at_home"])


async def async_voice_samples(
    hass: HomeAssistant,
    voice: Voice,
    say: list[tuple[str, Mood]],
    feeling: Feeling | None,
    model: str | None = None,
    known: Recipe | None = None,
) -> list[dict[str, str]]:
    """Sentences as a pack of this voice would say them: with its moods and a bit of its
    punctuation, or, without a feeling, each in the mood asked for. The `known` recipe of
    a pack that is there is for a name, which gets no punctuation. An engine that may cost
    says each of them once."""
    require_engine(hass, voice.engine)
    recipe = known or new_recipe(hass, voice, feeling or Feeling.LIVELY, model=model)
    purse = await async_purse(hass, voice, recipe.model)
    samples = hass.data.setdefault(SAMPLES, Samples())
    language = speaks(voice.language)

    async def hear(text: str, mood: Mood) -> tuple[str, bytes]:
        heard = felt(mood, feeling) if feeling else mood
        words, way = spelled(plain(text), language), recipe.way(heard)
        if known is None:
            words = pointed(words, heard)
        if purse is None:
            return await async_say(hass, None, voice, recipe, way, words, Why.SAMPLE)
        asked = json.dumps([asdict(voice), recipe.model, way.kept(), words])
        async with samples.lock:
            if asked not in samples.said:
                samples.said[asked] = await async_say(
                    hass, purse, voice, recipe, way, words, Why.SAMPLE
                )
                if len(samples.said) > MANY_SAMPLES:
                    del samples.said[next(iter(samples.said))]
            return samples.said[asked]

    sounds = [await hear(text, mood) for text, mood in say]
    return [
        {"type": AUDIO_TYPES[suffix], "audio": base64.b64encode(audio).decode()}
        for suffix, audio in sounds
    ]


async def async_pack_samples(
    hass: HomeAssistant, pack: str, say: list[tuple[str, Mood]]
) -> list[dict[str, str]]:
    """Names in the voice of a recorded pack, before anybody keeps them."""
    mark = await async_mark(hass, pack)
    if mark is None or mark.voice is None:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="voice_pack_recorded",
            translation_placeholders={"pack": pack},
        )
    feeling = mark.recipe.feeling
    return await async_voice_samples(hass, mark.voice, say, feeling, known=mark.recipe)


async def async_learns(hass: HomeAssistant) -> bool:
    """Whether a voice is about to say a name that somebody has just typed in, or says one
    in a new way: one that may cost only where somebody has said yes to it."""
    found = voice_folder(hass)
    if found is None:
        return False
    home, everybody = await async_home(hass), players(hass)[0]
    for _, sounds, mark in await hass.async_add_executor_job(_packs, found[1], home):
        if mark is None or mark.voice is None or not mark.speaks_names:
            continue
        there = engine_entity(hass, mark.voice.engine)
        if there and (await _by_itself(hass, mark, mark.voice))[0]:
            names = await async_names(hass, mark.voice, mark, everybody, sounds)
            if names.files:
                return True
    return False


@callback
def async_names_changed(hass: HomeAssistant) -> None:
    """The voices learn the names that somebody has just typed in."""
    keep_up(hass)


def _pack_for(voices: Path, name: str, voice: Voice, home: str) -> str:
    """The folder of a new pack, named after its voice: that of an earlier recording
    with the same voice, else one that isn't taken. Runs in the executor."""

    def same(folder: Path) -> bool:
        mark = read_mark(folder, home)
        # One that came from elsewhere stays as it is, beside a recording of the same voice.
        if mark is None or mark.home is None or mark.adopted:
            return False
        return mark.voice == voice

    return folder_for(voices, f"{name} {voice.language}", same)


def folder_for(voices: Path, name: str, same: Callable[[Path], bool]) -> str:
    """The folder of a pack by a name: one that has the `same` voice already, else one that
    isn't taken. Runs in the executor."""
    plain = re.sub(r"[^\w-]+", " ", name).strip(" -_")
    plain = shortened(plain, 4).strip(" -_") or "voice"
    number = 1
    while True:
        pack = plain if number == 1 else f"{plain} {number}"
        folder = voices / pack
        if not folder.exists() or same(folder):
            return pack
        number += 1


@callback
def _tapped(hass: HomeAssistant) -> bool:
    """Whether a recording goes on that somebody has asked for in the settings."""
    last = hass.data.get(LAST)
    return last is not None and last.state == "recording"


def refuse_busy(hass: HomeAssistant) -> None:
    """One recording at a time; what the packs get by themselves steps aside for it."""
    if _tapped(hass) or (recording(hass) and not over_soon(hass)):
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="voice_pack_busy"
        )


@asynccontextmanager
async def at_rest(hass: HomeAssistant, pack: str) -> AsyncIterator[None]:
    """While nothing is recorded into a pack: what it gets by itself steps aside after the
    sound that is on its way, and a recording that somebody asked for, here or by an action,
    is theirs to stop. That of another pack goes on."""
    keeping = hass.data.setdefault(KEEPING, Keeping())
    now = recorded_pack(hass)
    if (now == pack and not over_soon(hass)) or (
        _tapped(hass) and hass.data[LAST].pack == pack
    ):
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="voice_pack_speaks",
            translation_placeholders={"pack": pack},
        )
    if now is not None and now != pack:
        yield
        return
    keeping.leaves = pack
    try:
        async with alone(hass, pack, brief=True):
            yield
    finally:
        keeping.leaves = None


async def require_limit(hass: HomeAssistant, engine: str) -> None:
    """Refuse an engine that may cost as long as nobody has said how much."""
    if not await async_may_cost(hass, engine):
        return
    if (await books(hass).async_of(engine)).limit is None:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="voice_pack_no_limit"
        )


async def async_record_voice(
    hass: HomeAssistant,
    voice: Voice,
    name: str,
    language: str,
    feeling: Feeling = Feeling.LIVELY,
    model: str | None = None,
    allows: dict[str, Any] | None = None,
) -> str:
    """Record a pack with a voice and the names of the players, in the background,
    and return its folder; `language` is that of the user, for a failure. A pack of the
    same voice gets everything anew, as long as nobody pays for it, else what is new. An
    engine that may cost needs a limit, now or from before; what somebody `allows` it from
    now on holds for everything that it says."""
    refuse_busy(hass)
    costs = await async_may_cost(hass, voice.engine)
    if costs and allows:
        await books(hass).async_allow(voice.engine, **allows)
    await require_limit(hass, voice.engine)
    folder = packs_folder(hass)
    home = await async_home(hass)
    try:
        pack = await hass.async_add_executor_job(_pack_for, folder, name, voice, home)
    except OSError as err:
        raise failed(name, err) from err
    recipe = new_recipe(hass, voice, feeling, name, model)
    purse = await async_purse(hass, voice, recipe.model)
    # Another tap may have come first meanwhile.
    refuse_busy(hass)
    last = hass.data[LAST] = Recording(pack)
    work = async_record_pack(
        hass,
        pack,
        voice,
        recipe,
        players(hass)[0],
        anew=not costs,
        purse=purse,
        go_on=lambda: not last.stopped,
        step=_step(hass, last),
    )
    _start(hass, last, work, voice.engine, language)
    return last.pack


async def async_complete_voice(
    hass: HomeAssistant, pack: str, language: str, calls: bool = True
) -> None:
    """Record what a pack of the integration lacks: the calls that came with a later
    release, unless only the names are wanted, and the names of the players in a pack that
    has names. Of a voice that its provider has refused, it is asked first whether it still
    does: nobody forgets that before it speaks."""
    refuse_busy(hass)
    voice, recipe = await async_voice_of(hass, pack)
    await require_limit(hass, voice.engine)
    # Another tap may have come first meanwhile.
    refuse_busy(hass)
    last = hass.data[LAST] = Recording(pack)
    names, stay = players(hass)

    async def work() -> None:
        if await async_refusal(hass, voice, recipe):
            await async_ask_voice(hass, pack, voice, recipe)
        await async_complete_voice_pack(
            hass,
            pack,
            names,
            calls=calls,
            stay=stay,
            go_on=lambda: not last.stopped,
            step=_step(hass, last),
        )

    _start(hass, last, work(), voice.engine, language)


async def async_set_budget(hass: HomeAssistant, pack: str, **allows: Any) -> None:
    """Change what the engine of a pack may cost in a month, from its next sentence on, also
    while it speaks. What it has said this month counts on."""
    voice, _ = await async_voice_of(hass, pack)
    await books(hass).async_allow(voice.engine, **allows)
    # Whoever says yes is heard at once, also after a failure.
    hass.data.get(FAILED, {}).pop(voice.engine, None)
    keep_up(hass)


@callback
def async_stop_recording(hass: HomeAssistant) -> None:
    """End the recording that somebody asked for after the sound that is on its way: that
    one is paid already."""
    if _tapped(hass):
        hass.data[LAST].stopped = True
        _tell(hass)


def _step(hass: HomeAssistant, last: Recording) -> Any:
    @callback
    def step(done: int, total: int) -> None:
        last.done, last.total = done, total
        _tell(hass)

    return step


@callback
def _tell(hass: HomeAssistant) -> None:
    async_dispatcher_send(hass, RECORDING_CHANGED, recording_state(hass))


@callback
def _start(
    hass: HomeAssistant,
    last: Recording,
    work: Awaitable[Any],
    engine: str,
    language: str,
) -> None:
    """Record in the background, whoever closes the page meanwhile."""

    async def record() -> None:
        await work
        if last.stopped:
            why = PausedError("voice_pack_stopped")
            costs = await async_may_cost(hass, engine)
            grows = costs and (await books(hass).async_of(engine)).grows
            raise why.by_itself() if grows or not costs else why
        # It speaks again, for whatever comes by itself as well.
        hass.data.get(FAILED, {}).pop(engine, None)

    async def run() -> None:
        state = "failed"
        try:
            await record()
            state = "done"
        except PausedError as err:
            state = "paused"
            last.error = await async_reason(hass, err, language)
        except HomeAssistantError as err:
            last.error = await async_reason(hass, err, language)
        finally:
            last.state = state
            _tell(hass)
            keeping = hass.data.setdefault(KEEPING, Keeping())
            if keeping.aside:
                keeping.aside = False
                keep_up(hass)

    _tell(hass)
    hass.async_create_background_task(run(), f"{DOMAIN} voice pack")


async def async_reason(
    hass: HomeAssistant, err: HomeAssistantError, language: str
) -> str:
    """An error of the voice packs in the language of the user, and what caused it as well,
    where that is one of ours."""
    text = (await phrases(hass, language)).get(err.translation_key or "")
    if not text:
        return str(err)
    values = dict(err.translation_placeholders or {})
    if "error" in values and isinstance(err.__cause__, HomeAssistantError):
        values["error"] = await async_reason(hass, err.__cause__, language)
    return text.format(**values)


async def _by_itself(
    hass: HomeAssistant, mark: Mark, voice: Voice
) -> tuple[bool, bool]:
    """Whether an engine says new names without a tap, and the calls that a pack lacks: one
    that may cost only where somebody has said yes to it, within its limit, not right after
    it has failed, and never with a voice that it refuses or that is switched off, nor for a
    pack that came from elsewhere: nobody here has chosen what is in that one."""
    engine = voice.engine
    if not await async_may_cost(hass, engine):
        return True, True
    if mark.adopted:
        return False, False
    failed_at = hass.data.setdefault(FAILED, {}).get(engine)
    if failed_at and dt_util.utcnow() - failed_at < FAILED_FOR:
        return False, False
    if await async_refusal(hass, voice, mark.recipe):
        return False, False
    allowed = await books(hass).async_of(engine)
    return allowed.room(Why.NAME) > 0, allowed.room(Why.GROWS) > 0


async def async_keep_packs(hass: HomeAssistant) -> None:
    """Record the names of new players in the packs that have names, and remove those
    of players who are gone. While nobody plays, the calls that such a pack lacks come as
    well, until a game begins: somebody chose its engine here for whatever it says. An
    engine that may cost gets both only where somebody has said yes to it, and within its
    limit. What fails, as while the engine is off, is tried again when the players change,
    at an engine that may cost only half a day later. All of it steps aside for a recording
    that somebody asks for."""
    found = voice_folder(hass)
    if found is None:
        return
    home = await async_home(hass)
    keeping = hass.data.setdefault(KEEPING, Keeping())
    failures = hass.data.setdefault(FAILED, {})
    for pack, _, mark in await hass.async_add_executor_job(_packs, found[1], home):
        if mark is None or mark.voice is None:
            continue
        await async_remember_day(hass, pack, mark.voice, mark.recipe)
        if not mark.speaks_names:
            continue
        names, stay = players(hass)
        engine = mark.voice.engine
        speaks, grows = await _by_itself(hass, mark, mark.voice)
        calls = _quiet(hass) and grows
        if _tapped(hass):
            keeping.aside = True
            return
        try:
            await async_complete_voice_pack(
                hass,
                pack,
                names,
                calls=calls,
                stay=stay,
                by_itself=True,
                say_names=speaks,
                go_on=partial(_goes_on, hass, pack, calls),
            )
        except NoRoomError as err:
            _LOGGER.debug("The voice pack %s waits for the next month: %s", pack, err)
        except HomeAssistantError as err:
            # What is refused before the engine is asked, such as while it is off, has
            # cost nothing, and an engine that refuses one voice speaks with the others.
            refused = isinstance(err, ServiceValidationError) or isinstance(
                err.__cause__, VoiceRefusedError
            )
            if not refused and await async_may_cost(hass, engine):
                failures[engine] = dt_util.utcnow()
            _LOGGER.debug("The voice pack %s lacks sounds: %s", pack, err)


@callback
def _goes_on(hass: HomeAssistant, pack: str, calls: bool) -> bool:
    """Whether what a pack gets by itself may go on after a sound."""
    keeping = hass.data.setdefault(KEEPING, Keeping())
    if _tapped(hass):
        keeping.aside = True
        return False
    if keeping.leaves == pack:
        return False
    return not calls or _quiet(hass)


@callback
def keep_up(hass: HomeAssistant) -> None:
    """Look at what the packs lack, and once more when the players change while a
    recording is still going on."""
    keeping = hass.data.setdefault(KEEPING, Keeping())
    keeping.changed = True
    if keeping.running:
        return
    keeping.running = True

    async def keep() -> None:
        try:
            while keeping.changed:
                keeping.changed = False
                _remember(hass)
                await async_keep_packs(hass)
                names, stay = players(hass)
                everybody = {name.strip().lower() for name in [*names, *(stay or ())]}
                await takes(hass).async_tidy(None if stay is None else everybody)
        finally:
            keeping.running = False

    hass.async_create_background_task(keep(), f"{DOMAIN} voice pack names")


@callback
def async_follow_players(
    hass: HomeAssistant, entry: AutodartsConfigEntry, local: AutodartsGamesCoordinator
) -> None:
    """Keep the packs up to date with a board: when a game begins or ends, after each leg,
    when a player is renamed or deleted, when somebody wants to hear other sayings, and
    once Home Assistant has started, as after an update."""
    games = local.games

    def playing() -> tuple[Any, ...]:
        profiles = games.practice.profiles.players.values()
        legs = [(profile.name, profile.legs_played) for profile in profiles]
        now = [*games.practice.at_the_board(), *games.tournament.entrants()]
        now.append(games.practice.room() or "")
        wanted = games.sayings
        sayings = wanted.often == OFF, wanted.cheek, wanted.children
        return legs, now, games.practice.goes_on, sayings

    known = playing()

    @callback
    def follow() -> None:
        nonlocal known
        if (now := playing()) != known:
            known = now
            hass.data.setdefault(KEEPING, Keeping()).touched = dt_util.utcnow()
            keep_up(hass)

    @callback
    def started(hass: HomeAssistant) -> None:
        keep_up(hass)

    entry.async_on_unload(
        async_dispatcher_connect(hass, PLAYER_DELETED, partial(_forget, hass))
    )
    entry.async_on_unload(local.async_add_listener(follow))
    entry.async_on_unload(async_at_started(hass, started))
