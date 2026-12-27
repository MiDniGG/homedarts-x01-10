"""Voices that people share: loads one from its repository on GitHub, and writes the
package of one's own.

A voice is loaded after somebody has seen its card and tapped: its sounds go into a hidden
folder beside the packs, voice_package.py takes out of the package what HomeDarts knows, and
the pack takes its place with one rename at the end. The checksum of the card goes with each
tap, so nobody hears or loads anything else than what they have seen. The pack remembers its
card and the page it came from. Loading it once more brings its newest release and keeps
whatever somebody has put into it. With the same voice at an engine here, it becomes a pack
of this home, which gets the names of the players.

A pack is shared as a file to download, which its owner puts into a repository. Nothing is
sent anywhere from here. The sounds are in it only where whoever made them may pass them on:
a voice of an engine whose terms don't allow it goes as its recipe, with which everybody
records it with an account of their own. A voice that somebody has made of a person for
themselves doesn't go at all.
"""

from __future__ import annotations

import asyncio
import base64
import errno
import hashlib
import io
import logging
import math
import re
import shutil
import tempfile
import unicodedata
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from datetime import date
from pathlib import Path, PurePath
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN
from .elevenlabs import in_library, known_price, last_day
from .engines import async_at_home, async_may_cost, engine_entity, platform_of
from .export import ExportFolderError, export_folder, offer_download
from .github_release import Release, async_load
from .moods import ELEVENLABS
from .pack_files import (
    AUDIO_TYPES,
    CARD,
    RECIPE,
    Mark,
    Voice,
    checksum,
    files_of,
    own_paths,
    pack_sounds,
    remember,
)
from .pack_recording import (
    PACK_CHANGED,
    async_names,
    bring_along,
    bring_back,
    no_folder,
    packs_folder,
    price,
    take_place,
)
from .voice_budget import Refusal, books
from .voice_package import (
    MAX_CARD,
    MAX_SAMPLE,
    PAGE,
    SOUNDS,
    Card,
    DiskFullError,
    Origin,
    PackageError,
    card_text,
    everybodys,
    free_licence,
    is_sound,
    made_by,
    read_card,
    read_origin,
    require_room,
    unpack,
    write_package,
)
from .voice_recorder import (
    async_complete_voice,
    at_rest,
    folder_for,
    keep_up,
    players,
    refuse_busy,
    require_limit,
)
from .voices import (
    async_home,
    async_mark,
    pack_name_error,
    printable,
    valid_pack,
    voice_folder,
)

# One voice is loaded at a time.
LOADING: HassKey[asyncio.Lock] = HassKey(f"{DOMAIN}_shared_voice")
# What a loading that a power failure ended has left: voices.py lists no hidden folder.
_PREFIX, _SUFFIX = ".voice-", ".loading"
LEFT = re.compile(rf"{re.escape(_PREFIX)}\w+{re.escape(_SUFFIX)}")
# What an own voice may be shared under.
LICENCES = ("CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0", "CC-BY-NC-4.0")
# Whoever makes HomeDarts, on GitHub. Nobody else shares a voice in its name.
_MAKER = "dennis-otto"
_OURS = "HomeDarts"
# Letters of other alphabets, and digits, that look like one of its letters.
_LOOKALIKES = {
    ord(other): letter
    for letter, others in {
        "h": "\u043d\u04bb\u03b7\u029c",
        "o": "0\u043e\u03bf\u0585\u00f8\u1d0f",
        "m": "\u043c\u03bc\u1d0d",
        "e": "3\u0435\u0454\u03b5\u1d07",
        "d": "\u0501\u0111\u1d05",
        "a": "4@\u0430\u03b1\u0251\u1d00",
        "r": "\u0433\u0280",
        "t": "7\u0442\u03c4\u1d1b",
        "s": "5$\u0455\ua731",
    }.items()
    for other in others
}

_LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True)
class Checked:
    """A voice that HomeDarts has looked at, and the checksum of its card then, which has
    those of all its sounds: whoever gets hold of its repository can't change what people
    load, nor what they read of it."""

    name: str
    language: str
    address: str
    digest: str


# The list of the settings. Nothing is shown of it while it is empty.
CHECKED: tuple[Checked, ...] = ()


def _error(key: str, **values: str) -> ServiceValidationError:
    return ServiceValidationError(
        translation_domain=DOMAIN, translation_key=key, translation_placeholders=values
    )


# What people read of a package that isn't as it should be, by its kind. What it is exactly
# is for whoever has made it, and in the log.
_BROKEN = {"engine": "voice_shared_paid", "slow": "voice_shared_endless"}
_UNSHARED = {
    "card": "voice_share_letters",
    "empty": "voice_share_empty",
    "large": "voice_share_large",
}


def _broken(err: PackageError, source: str) -> ServiceValidationError:
    _LOGGER.warning("The voice of %s isn't loaded: %s", source, printable(str(err)))
    return _error(_BROKEN.get(err.kind, "voice_shared_broken"))


def _unwritten(err: Exception) -> HomeAssistantError:
    """What keeps a voice from the disk."""
    if isinstance(err, DiskFullError):
        needed, free = (str(size // 1_000_000) for size in (err.needed, err.free))
        return _error("voice_shared_room", needed=needed, free=free)
    _LOGGER.warning("The voice can't be written: %s", err)
    full = isinstance(err, OSError) and err.errno in (errno.ENOSPC, errno.EDQUOT)
    return HomeAssistantError(
        translation_domain=DOMAIN,
        translation_key="voice_shared_full" if full else "voice_shared_disk",
    )


# -- where the packs come from ----------------------------------------------------------


@callback
def _engine_of(hass: HomeAssistant, card: Card) -> str | None:
    """The engine here that has the voice of a card, None without one."""
    for engine in hass.states.async_entity_ids("tts") if card.engine else ():
        entity = engine_entity(hass, engine)
        if entity is None or platform_of(hass, engine) != card.engine:
            continue
        known = entity.async_get_supported_voices(card.language) or []
        if card.voice is None or card.voice in {voice.voice_id for voice in known}:
            return engine
    return None


async def _origin(hass: HomeAssistant, pack: str) -> tuple[Path, Mark | None, Origin]:
    """The folder of a pack, what it keeps of a recording here, and where it comes from."""
    folder = packs_folder(hass) / pack
    mark = await async_mark(hass, pack)
    return folder, mark, await hass.async_add_executor_job(read_origin, folder, mark)


async def async_tell_origin(
    hass: HomeAssistant, pack: str, admin: bool = True
) -> dict[str, Any]:
    """Where a pack comes from, for the settings. What is only for administrators, who may do
    something with it: its card, whether its sounds or only its recipe may be shared, the
    last day of a voice that its provider switches off, where a newer version would be, and
    which engine here could go on with it, None for a pack that goes on already, and what
    that would say and cost."""
    folder, mark, origin = await _origin(hass, pack)
    card, release = origin.card, Release.of(origin.page) if origin.page else None
    told = {
        "kind": origin.kind,
        "engine": card.engine,
        # Whose page it is, and not who somebody says to be.
        "owner": _owner(release) if release else "",
    }
    if not admin:
        return told
    engine = None if mark else _engine_of(hass, card)
    return {
        **told,
        "page": origin.page,
        "newer": _newer(card, release) if release else "",
        "sounds": origin.kind == "own"
        or free_licence(card.engine, card.voice) is not None,
        "private": origin.kind == "engine" and not await _is_everybodys(hass, card),
        # Of somebody else's voice, nobody here has seen it.
        "until": _until(
            hass, card, origin.recipe.until if origin.kind == "engine" else None
        ),
        "goes_on": engine,
        "adds": await _adds(hass, folder, engine, origin) if engine else None,
        **_told(card, release),
    }


def _told(card: Card, release: Release | None = None) -> dict[str, Any]:
    told = {
        key: getattr(card, key)
        for key in (
            *("name", "language", "author", "licence", "credit", "version"),
            *("engine", "voice", "model", "feeling", "unfiltered", "calls", "size"),
        )
    }
    if release:
        told |= _honest(card, release)
    return told


def _honest(card: Card, release: Release) -> dict[str, str]:
    """The names on a card that sound as if they were those of HomeDarts, with whoever has
    shared it: only what is in a repository of HomeDarts comes from there."""
    honest: dict[str, str] = {}
    owner = _owner(release)
    if _is_like_ours(card.author):
        honest["author"] = owner
    if _is_like_ours(card.name) and owner != _OURS:
        honest["name"] = f"{card.name} ({owner})"
    return honest


def _is_like_ours(name: str) -> bool:
    """Whether people read HomeDarts in a name, with whatever letters it is written."""
    plain = unicodedata.normalize("NFKD", name).casefold().translate(_LOOKALIKES)
    return _OURS.casefold() in re.sub(r"[^a-z]", "", plain)


def _owner(release: Release) -> str:
    """Who shares a voice, by whose repository it is."""
    return _OURS if release.owner.casefold() == _MAKER else release.owner


def _newer(card: Card, release: Release) -> str:
    """Where the next version of a voice is: the one of the list, else the latest release,
    also of a voice that was loaded from the page of another one."""
    for one in CHECKED:
        listed = Release.of(one.address)
        if listed.is_of(release) and (one.name, one.language) == (
            card.name,
            card.language,
        ):
            return listed.page
    return release.newest.page


async def _adds(
    hass: HomeAssistant, folder: Path, engine: str, origin: Origin
) -> dict[str, Any]:
    """What an engine would say to go on with a pack: how many names of players, for how many
    characters, None where nobody pays, and whether it says them at home."""
    card, home = origin.card, await async_home(hass)
    mark = _adopted(engine, origin, home)
    sounds = await hass.async_add_executor_job(pack_sounds, folder, home) or {}
    voice = Voice(engine, card.language, card.voice)
    names = await async_names(hass, voice, mark, players(hass)[0], sounds)
    characters = None
    if await async_may_cost(hass, engine):
        said = price(mark.recipe, names.calls(mark.recipe.feeling))
        characters = math.ceil(said * known_price(hass, voice, mark.recipe.model))
    return {
        "names": len(names.files),
        "characters": characters,
        "at_home": await async_at_home(hass, engine),
    }


def _adopted(engine: str, origin: Origin, home: str) -> Mark:
    """What a pack from elsewhere keeps once it goes on here."""
    voice = Voice(engine, origin.card.language, origin.card.voice)
    return Mark(voice, {}, home, origin.recipe, adopted=True)


async def _is_everybodys(hass: HomeAssistant, card: Card) -> bool:
    """Whether everybody can have the voice of a card, so that its name says nothing about
    the home that has recorded it, and others can record it as well."""
    if card.engine != ELEVENLABS or card.voice is None:
        return everybodys(card.engine, card.voice)
    if await _is_gone(hass, card):
        return False
    return any(in_library(hass, engine, card.voice) for engine in _elevens(hass))


@callback
def _elevens(hass: HomeAssistant) -> list[str]:
    """The accounts of ElevenLabs that Home Assistant has."""
    engines = hass.states.async_entity_ids("tts")
    return [engine for engine in engines if platform_of(hass, engine) == ELEVENLABS]


@callback
def _until(hass: HomeAssistant, card: Card, known: date | None = None) -> str | None:
    """The last day of the voice of a card, where ElevenLabs switches it off: one of those
    that it once gave to every account. Where nobody tells, what a recording here has `known`
    of it holds."""
    if card.engine != ELEVENLABS:
        return None
    days = {
        last_day(hass, Voice(engine, card.language, card.voice), known)
        for engine in _elevens(hass)
    }
    day = max(filter(None, days or {known}), default=None)
    return day.isoformat() if day else None


async def _is_gone(hass: HomeAssistant, card: Card) -> bool:
    """Whether ElevenLabs has said here that it has the voice of a card no more. Nobody asks
    it for that: a voice that no account here has may be there all the same."""
    if card.engine != ELEVENLABS or card.voice is None:
        return False
    accounts = [await books(hass).async_of(engine) for engine in _elevens(hass)]
    return any(one.refused.get(card.voice) is Refusal.GONE for one in accounts)


async def async_shared_pack(hass: HomeAssistant, pack: str) -> Mark | None:
    """What a voice from elsewhere says of itself, as if it was recorded here: its language,
    and what tells one release of a sound from the next."""
    if not valid_pack(pack) or voice_folder(hass) is None:
        return None
    _, _, origin = await _origin(hass, pack)
    if origin.kind != "shared":
        return None
    voice = Voice("", origin.card.language, origin.card.voice)
    return Mark(voice, None, None, origin.recipe)


# -- a voice of somebody else -----------------------------------------------------------


@asynccontextmanager
async def _loading(hass: HomeAssistant) -> AsyncIterator[None]:
    lock = hass.data.setdefault(LOADING, asyncio.Lock())
    if lock.locked():
        raise _error("voice_shared_busy")
    async with lock:
        yield


async def _card(hass: HomeAssistant, release: Release) -> tuple[Card, str]:
    """The card of a voice on GitHub, and its checksum, with which people come back. One of
    the list has to be the one that was checked."""
    file = io.BytesIO()
    await async_load(hass, release, CARD, MAX_CARD, file)
    digest = hashlib.sha256(file.getvalue()).hexdigest()
    checked = _checked(release)
    if checked and checked.digest != digest:
        raise _error("voice_shared_changed")
    try:
        return read_card(file.getvalue()), digest
    except PackageError as err:
        raise _broken(err, release.source) from err


def _checked(release: Release) -> Checked | None:
    for one in CHECKED:
        if Release.of(one.address) == release:
            return one
    return None


async def async_look(hass: HomeAssistant, address: str) -> dict[str, Any]:
    """What people see of a voice before they load it: its card with its checksum, whether
    HomeDarts has checked it, the pack that is it already, whether that one is the newest,
    or who shared it under what until now, the engine here that has the same voice, and
    whether its provider has it no more, or until when."""
    release = Release.of(address)
    card, digest = await _card(hass, release)
    return await _seen(hass, release, card, digest)


async def _seen(
    hass: HomeAssistant, release: Release, card: Card, digest: str
) -> dict[str, Any]:
    there = await hass.async_add_executor_job(
        _there, packs_folder(hass), card, release.source
    )
    pack, old = there or (None, card)
    before = (old.author, old.licence) != (card.author, card.licence)
    return {
        "card": {**_told(card, release), "samples": len(card.samples)},
        "digest": digest,
        "address": release.page,
        "source": release.source,
        "checked": _checked(release) is not None,
        "pack": pack,
        "newest": pack is not None and old == card,
        "before": _told(old, release) if before else None,
        "goes_on": _engine_of(hass, card),
        "gone": await _is_gone(hass, card),
        "until": _until(hass, card),
    }


def _there(voices: Path, card: Card, source: str) -> tuple[str, Card] | None:
    """The pack of a voice that was loaded before, and the card that it came with."""
    if not voices.is_dir():
        return None
    for folder in sorted(voices.iterdir()):
        if valid_pack(folder.name) and _is_of(folder, card, source):
            return folder.name, read_origin(folder, None).card
    return None


def _is_of(folder: Path, card: Card, source: str) -> bool:
    """Whether a folder has this very voice: of the same repository, by the same name, and
    spoken by the same one. A card that names another engine or another voice than the one
    before is that of a new voice, whatever its name."""
    origin = read_origin(folder, None)
    if folder.is_symlink() or origin.kind != "shared":
        return False
    same = Release.of(origin.page).source.casefold() == source.casefold()
    return same and origin.card.speaks_as(card)


async def async_sample(
    hass: HomeAssistant, address: str, digest: str
) -> dict[str, Any]:
    """The samples of a voice whose card somebody has seen, by its checksum, as the settings
    play them, or the card that it has now."""
    release = Release.of(address)
    card, now = await _card(hass, release)
    if now != digest:
        return {"changed": await _seen(hass, release, card, now)}
    sounds = []
    for name, sha256 in card.samples.items():
        file = io.BytesIO()
        await async_load(hass, release, name, MAX_SAMPLE, file)
        suffix, audio = PurePath(name).suffix, file.getvalue()
        if hashlib.sha256(audio).hexdigest() != sha256 or not is_sound(suffix, audio):
            err = PackageError(f"{name} isn't the sound that {CARD} says")
            raise _broken(err, release.source)
        sounds.append(
            {"type": AUDIO_TYPES[suffix], "audio": base64.b64encode(audio).decode()}
        )
    return {"sounds": sounds}


async def async_install(
    hass: HomeAssistant, address: str, digest: str
) -> dict[str, Any]:
    """Load the sounds of a voice whose card somebody has seen, by its checksum, and return
    its pack and how many files of it were left out, or the card that it has now."""
    release = Release.of(address)
    voices = packs_folder(hass)
    async with _loading(hass):
        card, now = await _card(hass, release)
        if now != digest:
            return {"changed": await _seen(hass, release, card, now)}
        try:
            staging = await hass.async_add_executor_job(_prepare, hass, voices, card)
            try:
                with (staging / SOUNDS).open("w+b") as file:
                    await async_load(hass, release, SOUNDS, card.size, file)
                left = await hass.async_add_executor_job(
                    _unpack, staging, card, release
                )
                pack = await hass.async_add_executor_job(_folder, voices, card, release)
                async with at_rest(hass, pack):
                    await hass.async_add_executor_job(_place, staging, voices / pack)
            finally:
                await hass.async_add_executor_job(shutil.rmtree, staging, True)
        except ExportFolderError as err:
            raise no_folder(voices) from err
        except PackageError as err:
            raise _broken(err, release.source) from err
        except (DiskFullError, OSError) as err:
            raise _unwritten(err) from err
    if left:
        _LOGGER.info("The voice %s has files that no call has: %s", pack, left[:20])
    async_dispatcher_send(hass, PACK_CHANGED, pack)
    keep_up(hass)
    return {"pack": pack, "left": len(left)}


def _prepare(hass: HomeAssistant, voices: Path, card: Card) -> Path:
    """A hidden folder to load into, beside the packs, so that the pack takes its place with
    one rename; runs in the executor."""
    voices = export_folder(hass.config, str(voices))
    voices.mkdir(parents=True, exist_ok=True)
    for folder in voices.iterdir():
        if LEFT.fullmatch(folder.name) and not folder.is_symlink():
            shutil.rmtree(folder, ignore_errors=True)
    bring_back(voices)
    # The package and its sounds lie there side by side for a moment. What the card says is
    # checked again once the package is there.
    require_room(voices, card.size + card.unpacked)
    return Path(tempfile.mkdtemp(prefix=_PREFIX, suffix=_SUFFIX, dir=voices))


def _unpack(staging: Path, card: Card, release: Release) -> list[str]:
    """The pack of a loaded voice, with its card and the page it came from."""
    folder = staging / "pack"
    folder.mkdir()
    left = unpack(staging / SOUNDS, card, folder)
    (staging / SOUNDS).unlink()
    text = card_text(card, **{PAGE: release.page})
    (folder / CARD).write_text(text, encoding="utf-8")
    return left


def _folder(voices: Path, card: Card, release: Release) -> str:
    """Where a voice goes: into its pack, whatever somebody calls that now, else into a new
    one."""
    if there := _there(voices, card, release.source):
        return there[0]
    name = _honest(card, release).get("name", card.name)
    return folder_for(voices, f"{name} {card.language}", lambda _: False)


def _place(staging: Path, target: Path) -> None:
    """Put a loaded voice in place of its earlier release, with whatever that one has got
    since: files of somebody's own, names of players, and calls that were recorded here."""
    new = staging / "pack"
    if target.exists():
        # Neither of the two is a pack of this home to these functions: what is somebody's
        # own is what the recipe of the earlier release doesn't know.
        before, now = read_origin(target, None).recipe, read_origin(new, None)
        old, sounds = dict(before.sounds or {}), dict(now.recipe.sounds or {})
        own = own_paths(target, old, old)
        again = old.keys() & sounds.keys()
        ours = {path for file in again for path in files_of(target, file)} - own
        brought = bring_along(target, new, ours, (CARD, RECIPE))
        stay = brought - again - {path.stem for path in own}
        kept = {file: sound for file, sound in old.items() if file in stay}
        kept |= {file: sound for file, sound in sounds.items() if file not in brought}
        recipe = replace(now.recipe, sounds=kept)
        (new / RECIPE).write_text(made_by(now.card, recipe), encoding="utf-8")
    take_place(new, target)


# -- a voice that goes on here ----------------------------------------------------------


async def async_go_on(hass: HomeAssistant, pack: str, language: str) -> None:
    """Make a pack from elsewhere one of this home, with the same voice at an engine here,
    and record the names of the players into it, but nothing else: whoever tapped has seen
    what that costs, and every sound of the pack stays as it is. `language` is that of the
    user, for a failure."""
    if not valid_pack(pack):
        raise pack_name_error(pack)
    refuse_busy(hass)
    folder, mark, origin = await _origin(hass, pack)
    engine = _engine_of(hass, origin.card)
    if mark or engine is None:
        raise _error("voice_shared_engine", voice=origin.card.voice or pack)
    await require_limit(hass, engine)
    kept = _adopted(engine, origin, await async_home(hass))
    try:
        async with at_rest(hass, pack):
            await hass.async_add_executor_job(_keep, hass, folder, kept)
    except ExportFolderError as err:
        raise no_folder(folder.parent) from err
    except OSError as err:
        raise _unwritten(err) from err
    await async_complete_voice(hass, pack, language, calls=False)


def _keep(hass: HomeAssistant, folder: Path, mark: Mark) -> None:
    export_folder(hass.config, str(folder.parent))
    if folder.is_symlink():
        raise _error("voice_shared_link", pack=folder.name)
    remember(folder, mark)


# -- a voice of one's own ----------------------------------------------------------------


async def async_share(
    hass: HomeAssistant,
    pack: str,
    name: str,
    author: str,
    language: str,
    licence: str | None = None,
) -> dict[str, Any]:
    """Write the package of a pack and offer it for download. Files that no engine has
    spoken need a licence, which only whoever owns them can give; an engine has that of its
    voice, or its sounds stay here. A voice that isn't everybody's stays as well: its name
    alone would tell whom somebody has made a voice of."""
    if not valid_pack(pack):
        raise pack_name_error(pack)
    folder, _, origin = await _origin(hass, pack)
    if origin.kind == "shared":
        raise _error("voice_share_theirs", page=origin.page)
    if origin.kind == "own":
        if licence is None:
            raise _error("voice_share_licence")
        card = Card(name, language, author, licence)
    elif origin.card.engine is None or not origin.card.language:
        raise _error("voice_share_unknown", pack=pack)
    elif not await _is_everybodys(hass, origin.card):
        until = _until(hass, origin.card, origin.recipe.until)
        raise _error("voice_share_leaves" if until else "voice_share_private")
    else:
        card = replace(origin.card, name=name, author=author)
        # Of a voice whose sounds stay here, there is nothing to license but settings.
        card = replace(card, licence=card.licence or "CC0-1.0")
    home = await async_home(hass)
    try:
        path, card, left = await hass.async_add_executor_job(
            _write, hass, folder, origin, card, home
        )
    except PackageError as err:
        raise _error(_UNSHARED[err.kind]) from err
    except ExportFolderError as err:
        raise no_folder(folder.parent) from err
    except OSError as err:
        raise _unwritten(err) from err
    return {"download": offer_download(hass, path), "calls": card.calls, "left": left}


def _write(
    hass: HomeAssistant, folder: Path, origin: Origin, card: Card, home: str
) -> tuple[Path, Card, int]:
    """The package in the folder of the exports, and how many files of the pack are not in
    it; runs in the executor."""
    there = {
        folder / file
        for files in (pack_sounds(folder, home) or {}).values()
        for file in files
    }
    sounds = origin.kind == "own" or free_licence(card.engine, card.voice) is not None
    if origin.kind == "own":
        files = [path for path in there if path.parent == folder]
    else:
        # What HomeDarts has recorded, by its checksum: any other file by the name of a call
        # is somebody's own, which has neither this voice nor its licence.
        files = [
            path
            for file, sound in (origin.recipe.sounds or {}).items()
            for path in (files_of(folder, file) if sounds and sound.audio else ())
            if checksum(path.read_bytes()) == sound.audio
        ]
    # Checked as whoever loads it will check it.
    read_card(card_text(replace(card, calls=0, engine=card.engine or "own")).encode())
    exports = export_folder(hass.config, None)
    exports.mkdir(parents=True, exist_ok=True)
    plain = re.sub(r"[^A-Za-z0-9]+", "-", card.name).strip("-").lower() or "voice"
    path = exports / f"homedarts-voice-{plain}.zip"
    unfinished = exports / f".{path.name}"
    try:
        card = write_package(unfinished, card, origin.recipe, files)
        if card.engine is None and not card.calls:
            raise PackageError("no file is a sound of a call", "empty")
        unfinished.replace(path)
    finally:
        unfinished.unlink(missing_ok=True)
    return path, card, len(there) - card.calls if sounds else 0
