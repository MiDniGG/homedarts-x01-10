"""The files of a voice pack: its sounds, and what a recorded pack keeps beside them.

A pack that HomeDarts recorded has two files besides its sounds. `recipe.json` says how it
was made: the engine, the voice with its model and settings, how each mood was asked for,
and the words and the mood of every sound. Whoever has the same voice can go on with it
from there in exactly the same way, so it may be shared with the pack: it never holds a key
or the name of a player. The hidden file holds what stays at home: the home that recorded
the pack, and the files of the names. Both were one file up to 2.20.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from collections import Counter
from collections.abc import Container, Iterable, Mapping
from contextlib import suppress
from dataclasses import asdict, dataclass, field
from datetime import date
from pathlib import Path, PurePath
from typing import Any
from zlib import crc32

from .moods import (
    EXPRESSIVE,
    Feeling,
    Mood,
    Way,
    Ways,
    read_numbers,
    read_ways,
)
from .pack_calls import CALLS, Call

# The sounds a browser and a media player play; darts-caller reads mp3 and wav.
AUDIO_TYPES = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
}
# The files of a pack that are looked at, so a wrong folder cannot keep Home
# Assistant busy; a pack of darts-caller with player names has a few thousand.
MAX_SOUNDS = 10_000
# A generated pack has this file, so the generator replaces only its own packs.
MARK = ".homedarts-voice-pack"
RECIPE = "recipe.json"
# What a voice from elsewhere says of itself, see voice_package.py.
CARD = "voice.json"
# Where a pack of before 2.21 puts the sounds that a recording replaces: it didn't keep what
# it had recorded, so one of them may be somebody's own all the same.
BEFORE = ".before"
# The size of the two files that say how a pack was recorded, at most.
MAX_KEPT = 4_000_000
# A name of a player that is the name of its file, as in darts-caller's packs.
NAME_FILE = re.compile(r"\w[\w ,.'&-]{0,99}")
CHECKSUM = re.compile(r"[0-9a-f]{8}-\d{1,12}")
# Names that Windows keeps for its devices, on a share with the media folder as well.
DEVICE_FILE = re.compile(r"(?:con|nul|aux|prn|com\d|lpt\d)(?:\..*)?")


@dataclass(frozen=True)
class Voice:
    """The engine that speaks a pack, its language and, where it has several, its
    voice."""

    engine: str
    language: str
    voice: str | None = None


@dataclass(frozen=True)
class Sound:
    """What a sound says, in which mood it was asked for, None in a pack from before the
    moods, and the checksum and the size of its file, None where nobody kept them: a file
    with others is somebody's own."""

    say: str
    mood: Mood | None = None
    audio: str | None = None


def checksum(audio: bytes) -> str:
    """What a recorded sound is known by."""
    return f"{crc32(audio):08x}-{len(audio)}"


@dataclass(frozen=True)
class Recipe:
    """How the sounds of a pack were made: the integration of the engine, what people call
    the voice, how much feeling it has, how each mood was asked for, each sound by the
    name of its file, and of an engine that has them, its model and the settings that hold
    for every mood. `until` is the last day of a voice that its provider switches off. No
    sounds at all in a pack from before 2.20, which was given the words of the screen."""

    platform: str | None = None
    name: str | None = None
    feeling: Feeling | None = None
    ways: Ways = field(default_factory=dict)
    sounds: Mapping[str, Sound] | None = None
    model: str | None = None
    settings: Mapping[str, float] = field(default_factory=dict)
    until: date | None = None

    def way(self, mood: Mood | None) -> Way:
        """How the engine is asked for a mood; for one that the voice lacks as for a calm
        call."""
        if mood is None:
            return Way()
        return self.ways.get(mood) or self.ways.get(Mood.CALM) or Way()

    def asks_like(self, other: Recipe) -> bool:
        """Whether another recipe asks the same engine in the same way for a mood."""
        return (self.platform, self.model, self.settings, self.ways, self.feeling) == (
            other.platform,
            other.model,
            other.settings,
            other.ways,
            other.feeling,
        )

    def lacks(
        self, calls: Iterable[Call], files: Iterable[str], new: Recipe | None = None
    ) -> list[Call]:
        """The calls of which the pack has no file, or one with other words or another
        mood than asked for now, or by a `new` recipe. A file that the recipe doesn't know
        stays as it is."""
        there = set(files)
        sounds = self.sounds or {}
        way = (new or self).way
        # Another engine is another voice, also under the same name, and so is a model.
        other = new is not None and (new.platform, new.model) != (
            self.platform,
            self.model,
        )
        return [
            call
            for call in calls
            if call.file not in there
            or (
                (known := sounds.get(call.file)) is not None
                and (
                    other
                    or (known.say, self.way(known.mood)) != (call.text, way(call.mood))
                )
            )
        ]

    def version(self, file: str) -> str:
        """What tells one recording of a sound from the next in its address: browsers keep
        the sound of an address for days."""
        sound = (self.sounds or {}).get(file)
        if sound is None:
            return ""
        if sound.audio:
            return f"?{sound.audio}"
        way = json.dumps(self.way(sound.mood).kept(), sort_keys=True)
        return f"?{crc32(f'{sound.say} {way}'.encode()):x}"


# How many characters new names may use in a month at an engine that somebody may pay for,
# where nobody said otherwise.
NAMES_LIMIT = 500
MONTH = re.compile(r"\d{4}-\d\d")


@dataclass(frozen=True)
class Budget:
    """What 2.21 kept in a pack about an engine that may cost: how many characters the names
    of new players may use in a month, 0 for none, and what they have used in which month,
    such as 2026-12. It is read once, for voice_budget.py, which decides now, and stays as it
    is for whoever goes back to that version."""

    names: int = NAMES_LIMIT
    month: str = ""
    spent: float = 0


@dataclass(frozen=True)
class Mark:
    """What a recorded pack keeps: its voice, None in a file
    that lost it, the file of each name of a player by the key of its sound, None in
    a pack without names, such as one that the action recorded, the home that
    recorded it, None in a pack of an earlier release, its recipe, what it may
    cost, and what was recorded for each name, by its file. One that is `adopted` came from
    elsewhere with its sounds: a recording adds what has no sound at all, and changes and
    removes none."""

    voice: Voice | None
    names: dict[str, str] | None
    home: str | None
    recipe: Recipe = field(default_factory=Recipe)
    budget: Budget = field(default_factory=Budget)
    spoken: Mapping[str, Sound] = field(default_factory=dict)
    adopted: bool = False

    @property
    def speaks_names(self) -> bool:
        """Whether the pack gets the names of the players: somebody chose its engine
        for them."""
        return self.voice is not None and self.names is not None


def sound_key(name: str) -> str | None:
    """The key of a sound as darts-caller reads it from the file name: 180 of
    180.mp3, gameshot of Gameshot+2.wav; None for a file that is no sound, is
    hidden, or that Home Assistant does not serve."""
    path = PurePath(name)
    if (
        name.startswith(".")
        or path.suffix.lower() not in AUDIO_TYPES
        or "~" in name
        or ".." in name
    ):
        return None
    return path.stem.split("+", 1)[0].strip().lower() or None


def pack_sounds(folder: Path, home: str) -> dict[str, list[str]] | None:
    """Every sound of a pack by its key, as paths in the pack in the order of
    their names, also in folders of the pack; None when there is no such pack.
    Runs in the executor."""
    if not folder.is_dir():
        return None
    root = folder.resolve()
    mark = read_mark(root, home)
    # The names whose files are called otherwise, such as J. R. or AC/DC.
    named = {file: key for key, file in ((mark and mark.names) or {}).items()}
    sounds: dict[str, list[str]] = {}
    seen = 0
    for top, folders, files in os.walk(root):
        # Hidden folders stay out, and links to folders are not followed.
        folders[:] = sorted(name for name in folders if sound_folder(name))
        inside = (
            "" if top == str(root) else f"{Path(top).relative_to(root).as_posix()}/"
        )
        for name in sorted(files):
            key = sound_key(name)
            if key is None or _leads_out(os.path.join(top, name), root):
                continue
            sounds.setdefault(named.get(key, key), []).append(f"{inside}{name}")
            seen += 1
            if seen >= MAX_SOUNDS:
                return sounds
    return sounds


def pack_size(folder: Path) -> int | None:
    """What a pack takes on the disk, in bytes, with whatever is in it; None for a link, as
    that pack is elsewhere. Runs in the executor."""
    if folder.is_symlink():
        return None
    size = 0
    for top, _, files in os.walk(folder):
        for name in files:
            # One that a recording replaces meanwhile is gone.
            with suppress(OSError):
                size += os.lstat(os.path.join(top, name)).st_size
    return size


def recorded_files(sounds: Mapping[str, list[str]]) -> set[str]:
    """The names of the sounds in the pack itself, without their type: a recording puts
    none into a folder."""
    return {
        PurePath(file).stem
        for files in sounds.values()
        for file in files
        if "/" not in file
    }


def others_files(folder: Path, ours: Container[str]) -> tuple[int, int]:
    """How many files of a recorded pack aren't of HomeDarts, whatever they are and also in
    its folders, besides `ours`, the sounds of the recording without their type. And how many
    sounds a recording has put aside, of which nobody knows whether they were somebody's own.
    Hidden files are those of a program. Runs in the executor."""
    own = aside = 0
    for top, _, files in os.walk(folder):
        seen = [name for name in files if not name.startswith(".")]
        inside = Path(top).relative_to(folder).parts
        if inside[:1] == (BEFORE,):
            aside += len(seen)
        elif inside:
            own += len(seen)
        else:
            own += sum(
                name not in (RECIPE, CARD) and not _of(name, ours) for name in seen
            )
    return own, aside


def _of(name: str, sounds: Container[str]) -> bool:
    """Whether a file is one of some sounds, in whatever format, see files_of."""
    path = PurePath(name)
    return path.suffix in AUDIO_TYPES and path.stem in sounds


def sound_folder(name: str) -> bool:
    """A folder of a pack whose files Home Assistant serves."""
    return not name.startswith(".") and "~" not in name


def _leads_out(path: str, root: Path) -> bool:
    """Whether a file of a pack is a link out of it, which does not count. Only a
    link is followed: the callers look for a sound with every call, and following
    each file of a pack with thousands of names takes longer than the call."""
    return os.path.islink(path) and not Path(path).resolve().is_relative_to(root)


# -- what a recorded pack keeps -----------------------------------------------------


def read_json(path: Path) -> dict[str, Any] | None:
    """A file with a JSON object, an empty one for anything else, None without the file.
    A pack may come from anywhere, so nothing in it is trusted."""
    try:
        with path.open("rb") as file:
            content = file.read(MAX_KEPT)
        saved = json.loads(content)
    except OSError:
        return None
    except (ValueError, RecursionError):
        saved = None
    return saved if isinstance(saved, dict) else {}


def read_mark(pack: Path, home: str) -> Mark | None:
    """What a recorded pack keeps of its voice and its names, None for a pack that
    somebody copied there, also when HomeDarts recorded it in another home; runs in
    the executor."""
    saved = read_json(pack / MARK)
    if saved is None:
        return None
    names, made = saved.get("names"), saved.get("home")
    if made is not None and made != home:
        return None
    recipe = read_json(pack / RECIPE)
    return Mark(
        _read_voice(saved),
        # The files of names are removed with their players, so a name is never a file
        # elsewhere or a call.
        {
            key: file
            for key, file in names.items()
            if is_name_file(file) and file not in CALLS
        }
        if made is not None and isinstance(names, dict)
        else None,
        made,
        # Up to 2.20, the hidden file had the words of the sounds.
        Recipe(sounds=_read_sounds(saved.get("said")))
        if recipe is None
        else read_recipe(recipe),
        _read_budget(saved.get("budget")),
        _read_sounds(saved.get("spoken")) or {},
        saved.get("adopted") is True,
    )


def _read_budget(saved: object) -> Budget:
    saved = saved if isinstance(saved, dict) else {}
    names, month = saved.get("names"), saved.get("month")
    return Budget(
        names if isinstance(names, int) else NAMES_LIMIT,
        month if isinstance(month, str) and MONTH.fullmatch(month) else "",
        max(0, read_numbers(saved).get("spent", 0)),
    )


def _read_voice(saved: dict[str, Any]) -> Voice | None:
    engine, language, voice = (
        saved.get(key) for key in ("engine", "language", "voice")
    )
    if not isinstance(engine, str) or not isinstance(language, str):
        return None
    return Voice(engine, language, voice if isinstance(voice, str) else None)


def _word(saved: object) -> str | None:
    return saved if isinstance(saved, str) else None


def read_recipe(saved: dict[str, Any]) -> Recipe:
    """A recipe from its file, without whatever of it can't be."""
    feeling = saved.get("feeling")
    return Recipe(
        _word(saved.get("platform")),
        _word(saved.get("name")),
        Feeling(str(feeling)) if feeling in Feeling else None,
        read_ways(saved.get("moods")),
        _read_sounds(saved.get("sounds")),
        model if (model := _word(saved.get("model"))) in EXPRESSIVE else None,
        read_numbers(saved.get("settings")),
        _read_day(saved.get("until")),
    )


def _read_day(saved: object) -> date | None:
    try:
        return date.fromisoformat(str(saved))
    except ValueError:
        return None


def _read_sounds(saved: object) -> dict[str, Sound] | None:
    """The sounds of a recipe: their words, up to 2.20, or their words and their mood."""
    if not isinstance(saved, dict):
        return None
    found = {}
    for file, sound in saved.items():
        said = sound if isinstance(sound, dict) else {"say": sound}
        say, mood, audio = (said.get(key) for key in ("say", "mood", "audio"))
        if isinstance(say, str) and _whole(file) and _whole(say):
            found[file] = Sound(
                say,
                Mood(str(mood)) if mood in Mood else None,
                audio if isinstance(audio, str) and CHECKSUM.fullmatch(audio) else None,
            )
    return found


def _whole(text: str) -> bool:
    """Whether a text from JSON can be written again: half a character can't."""
    return not any("\ud800" <= char <= "\udfff" for char in text)


def mark_text(mark: Mark) -> str:
    """The hidden file of a pack."""
    kept: dict[str, Any] = {**(asdict(mark.voice) if mark.voice else {})}
    kept["home"] = mark.home
    if mark.names is not None:
        kept["names"] = mark.names
        kept["budget"] = asdict(mark.budget)
        kept["spoken"] = _sounds(mark.spoken)
    if mark.adopted:
        kept["adopted"] = True
    return json.dumps(kept, ensure_ascii=False)


def _sounds(sounds: Mapping[str, Sound]) -> dict[str, dict[str, Any]]:
    """Each sound without what nobody knows of it. One that is about to be said anew has
    no checksum: after a power failure, nobody knows which of the two its file is."""
    return {
        file: {
            key: value
            for key, value in vars(sound).items()
            if value is not None and (key != "audio" or sound.say)
        }
        for file, sound in sounds.items()
    }


def recipe_text(mark: Mark) -> str:
    """The recipe of a pack, for people to read as well. One that never knew its sounds
    goes on saying nothing of them."""
    recipe = mark.recipe
    kept = {
        "version": 1,
        "platform": recipe.platform,
        **(asdict(mark.voice) if mark.voice else {}),
        "name": recipe.name,
        "model": recipe.model,
        "settings": dict(recipe.settings),
        "feeling": recipe.feeling,
        "moods": {mood: way.kept() for mood, way in recipe.ways.items()},
    }
    if recipe.until is not None:
        kept["until"] = recipe.until.isoformat()
    if recipe.sounds is not None:
        kept["sounds"] = _sounds(recipe.sounds)
    return json.dumps(kept, ensure_ascii=False, indent=1)


# -- the names of the players -------------------------------------------------------


def is_name_file(name: object) -> bool:
    """Whether a sound of that name is a file of its own in a pack."""
    return (
        isinstance(name, str)
        and NAME_FILE.fullmatch(name) is not None
        and DEVICE_FILE.fullmatch(name) is None
        and sound_key(f"{name}.mp3") == name
    )


def name_files(players: Iterable[str], calls: Iterable[str]) -> dict[str, str]:
    """The file of each player's name by the key of its sound, which is the name in
    lower case. A name that can't be a file name gets one made from it, and one that
    is a call already, such as 20, needs none."""
    taken = set(calls)
    files = {}
    for name in players:
        key = name.strip().lower()
        if key not in taken:
            made = hashlib.sha256(key.encode()).hexdigest()[:12]
            files[key] = key if is_name_file(key) else f"player-{made}"
    return files


# -- writing ------------------------------------------------------------------------


def write(folder: Path, name: str, content: bytes, lasting: bool = False) -> None:
    """A file of a pack that may be played meanwhile; runs in the executor. What is left of
    an earlier try goes first, and is never written through: a pack may come from anywhere,
    also with a link that leads elsewhere. One that is `lasting` is there even if the power
    fails right after it."""
    unfinished = folder / f".{name}"
    unfinished.unlink(missing_ok=True)
    try:
        with unfinished.open("xb") as file:
            file.write(content)
            if lasting:
                file.flush()
                os.fsync(file.fileno())
        unfinished.replace(folder / name)
    except OSError:
        unfinished.unlink(missing_ok=True)
        raise


def files_of(folder: Path, file: str) -> list[Path]:
    """A sound of a pack in whatever format it is there."""
    return [
        path for suffix in AUDIO_TYPES if (path := folder / f"{file}{suffix}").is_file()
    ]


def own_files(
    folder: Path, sounds: Mapping[str, Sound], replaced: Container[str]
) -> set[str]:
    """The sounds of a recording in whose place, or beside which, somebody has put a file of
    their own. Runs in the executor."""
    return {path.stem for path in own_paths(folder, sounds, replaced)}


def own_paths(
    folder: Path, sounds: Mapping[str, Sound], replaced: Container[str]
) -> set[Path]:
    """The files of somebody's own among the sounds of a recording: by their size, and those
    about to be `replaced` by what is in them. In a pack that didn't keep what it had
    recorded, these are the ones in another format than the rest: an engine speaks everything
    in the same. Runs in the executor."""
    own = set()
    formats: dict[Path, str] = {}
    for file, sound in sounds.items():
        for path in files_of(folder, file):
            if sound.audio is None:
                formats[path] = audio_format(path)
            elif not sound.audio.endswith(f"-{path.stat().st_size}") or (
                file in replaced and checksum(path.read_bytes()) != sound.audio
            ):
                own.add(path)
    if formats:
        [(usual, _)] = Counter(formats.values()).most_common(1)
        own |= {path for path, kind in formats.items() if kind != usual}
    return own


def audio_format(path: Path) -> str:
    """What all sounds of an engine have in common: the type of the file and, of a WAV
    file, its channels, its rate and its bits, of an MP3 file, its first frame."""
    with path.open("rb") as file:
        head = file.read(10)
        if head[:3] == b"ID3":
            # The size of the tags, seven bits a byte.
            size = sum(byte << 7 * (3 - place) for place, byte in enumerate(head[6:10]))
            file.seek(size, os.SEEK_CUR)
            return f"mp3 {file.read(3).hex()}"
        body = head + file.read(26)
    if body[:4] == b"RIFF":
        return f"wav {body[20:36].hex()}"
    return f"{path.suffix.lower()} {body[:3].hex()}"


def keep_sound(
    folder: Path,
    file: str,
    suffix: str,
    audio: bytes,
    known: bool = True,
    lasting: bool = False,
) -> None:
    """A recorded sound in a pack, in place of an earlier one, which an engine may have
    spoken in another format; one that isn't `known` to be of a recording goes into a
    hidden folder of the pack, once. Runs in the executor."""
    for path in [] if known else files_of(folder, file):
        before = folder / BEFORE
        before.mkdir(exist_ok=True)
        if not (before / path.name).exists():
            write(before, path.name, path.read_bytes())
    write(folder, f"{file}{suffix}", audio, lasting)
    for other in AUDIO_TYPES.keys() - {suffix}:
        (folder / f"{file}{other}").unlink(missing_ok=True)


def remember(folder: Path, mark: Mark, gone: Iterable[str] = ()) -> None:
    """Keep what a pack is made of, and remove the files that are gone, with whatever a
    recording has put aside of them; runs in the executor. The recipe first: the hidden
    file of 2.20 has the words of the sounds until the recipe has them."""
    for file in gone:
        for path in (*files_of(folder, file), *files_of(folder / BEFORE, file)):
            path.unlink()
    for name, text in ((RECIPE, recipe_text(mark)), (MARK, mark_text(mark))):
        content = text.encode()
        # A pack that is paid for is kept after each sound, and most of it stays the same.
        if not _holds(folder / name, content):
            write(folder, name, content, lasting=True)


def _holds(path: Path, content: bytes) -> bool:
    try:
        return path.read_bytes() == content
    except OSError:
        return False
