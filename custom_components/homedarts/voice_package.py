"""The package of a voice that is shared: what a release of a repository on GitHub has of it.

- `voice.json` says who made the voice, under which licence, and what speaks it: the card
  that people see before they take it. It has the checksums of all the others, so its own is
  that of the whole voice.
- `sample-1.mp3`, `sample-2.mp3` and `sample-3.mp3` are up to three of its sounds, to listen
  to first.
- `voice.zip` has the sounds, each by the name of its call and in no folder, and the recipe
  of the pack. A voice whose sounds can't be passed on has none: its card says how everybody
  records it with an account of their own.

Nothing of a package is trusted, as anybody can make one. It holds calls and sayings that
HomeDarts knows and nothing else, so no name of a player, no saying of somebody's own, no
hidden file and no key gets into one or out of one, and what programs write into a sound
stays behind (clean_sounds.py). Every size is counted while it is read, and one that is
another than the card says ends it.

This file and what it takes from the others know nothing of Home Assistant: the template for
such a repository checks its voice with the very same code.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import struct
import time
import zipfile
import zlib
from collections.abc import Iterable, Mapping
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path, PurePath
from typing import IO, Any

from .clean_sounds import clean_sound
from .const import LANGUAGES
from .moods import (
    CLOUD,
    ELEVENLABS_TAGS,
    EXPRESSIVE,
    GEMINI,
    GEMINI_STYLES,
    PIPER,
    Feeling,
    Way,
)
from .pack_calls import CALLS
from .pack_files import (
    AUDIO_TYPES,
    CARD,
    MARK,
    RECIPE,
    Mark,
    Recipe,
    Sound,
    Voice,
    checksum,
    others_files,
    own_files,
    read_json,
    read_recipe,
    recipe_text,
)
from .sayings import CHEEKY, UNFILTERED, recordings

SOUNDS = "voice.zip"
SAMPLE = re.compile(r"sample-[1-3]\.(?:mp3|wav|ogg|flac)")
# The key of a card that says what the file is, and its version.
_KIND, _VERSION = "homedarts_voice", 1

# The most that is read of each, in bytes. A pack of Piper has some 30 MB.
MAX_CARD = 64_000
MAX_SAMPLE = 500_000
MAX_ZIP = 100_000_000
MAX_UNPACKED = 250_000_000
MAX_SOUND = 5_000_000
MAX_RECIPE = 1_000_000
MAX_FILES = 3_000
# The list of the files at the end of a zip, which is read as a whole.
_MAX_LIST = 1_000_000
# The seconds that unpacking may take: a small computer with a slow card needs one minute.
MAX_SECONDS = 300
# What stays free on the disk in any case, as Home Assistant writes there all the time.
SPARE = 200_000_000

# The sayings that only those hear who want no filter, by the names of their files.
UNFILTERED_CALLS = frozenset(
    one.key
    for language in LANGUAGES
    for one in {*recordings(language, UNFILTERED)} - {*recordings(language, CHEEKY)}
)
# Some calls to listen to first, the most telling one first.
_TELLING = ("matchshot", "180", "yr_40", "gameshot", "busted")
# One more take of a call, as a pack of somebody's own voice has it.
_TAKE = re.compile(r"\+[0-9]{1,2}$")

_LANGUAGE = re.compile(r"[a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,2}")
_ENGINE = re.compile(r"[a-z0-9_]{1,50}")
_SPEAKER = re.compile(r"[\w .|-]{1,100}")
_SHA256 = re.compile(r"[0-9a-f]{64}")
# The settings of an engine that a recipe of ours has, each from 0 to 1.
_SETTINGS = {"stability", "similarity_boost"}


@dataclass(frozen=True)
class Licence:
    """What may be done with the sounds of a voice, and whom to name for it."""

    licence: str
    credit: str


# The voices of Piper whose recordings, and those of the voice they were trained from, are
# free, from the model card of each. All other voices are shared as their recipe alone: many
# of Piper's come from recordings for research only, and what ElevenLabs speaks may go to
# nobody on terms more permissive than its own.
FREE_VOICES = {
    "de_DE-thorsten_emotional-medium": Licence(
        "CC0-1.0", "Thorsten Müller, Thorsten-Voice"
    ),
    "en_GB-cori-high": Licence("Public domain", "LibriVox"),
    "en_US-ljspeech-high": Licence("Public domain", "The LJ Speech Dataset"),
    "es_ES-davefx-medium": Licence("CC0-1.0", "davefx, OHF-Voice"),
    # Trained further from an English voice, whose licence wants a word as well.
    "fr_FR-siwis-medium": Licence(
        "CC-BY-4.0",
        "The SIWIS French Speech Synthesis Database, and the Hi-Fi TTS dataset of NVIDIA",
    ),
    "nl_NL-mls-medium": Licence("CC-BY-4.0", "Multilingual LibriSpeech (MLS)"),
}


def free_licence(platform: str | None, voice: str | None) -> Licence | None:
    """The licence of the sounds of an engine, None where they can't be passed on."""
    return FREE_VOICES.get(voice or "") if platform == PIPER else None


# The engines whose voices are the same for everybody. ElevenLabs is none of them: there,
# people make voices of themselves (elevenlabs.py knows which).
_SAME_FOR_ALL = {CLOUD, GEMINI, "google_translate"}
# The voices that Piper offers to everybody, in the languages of HomeDarts. One with another
# name is one that somebody has trained, and may be named after them.
_PIPER_VOICES = re.compile(
    r"(?:"
    r"de_DE-(?:eva_k|karlsson|kerstin|mls|pavoque|ramona|thorsten|thorsten_emotional)|"
    r"en_GB-(?:alan|alba|aru|cori|jenny_dioco|northern_english_male|semaine|"
    r"southern_english_female|vctk)|"
    r"en_US-(?:amy|arctic|bryce|danny|hfc_female|hfc_male|joe|john|kathleen|kristin|kusal|"
    r"l2arctic|lessac|libritts|libritts_r|ljspeech|norman|reza_ibrahim|ryan|sam)|"
    r"es_ES-(?:carlfm|davefx|mls_10246|mls_9972|sharvard)|es_MX-(?:ald|claude)|"
    r"fr_FR-(?:gilles|mls|mls_1840|siwis|tom|upmc)|"
    r"nl_BE-(?:nathalie|rdh)|nl_NL-(?:mls|mls_5809|mls_7432|pim|ronnie)"
    r")-(?:x_low|low|medium|high)"
)


def everybodys(platform: str | None, voice: str | None) -> bool:
    """Whether a voice is one that every user of its engine has, by what HomeDarts knows for
    sure. The name of any other says something about whoever made it."""
    if voice is None or platform in _SAME_FOR_ALL:
        return True
    return platform == PIPER and _PIPER_VOICES.fullmatch(voice) is not None


class PackageError(Exception):
    """What is wrong with a package, for whoever makes it. Its `kind` is for whoever only
    wants to have the voice: the "card", the "broken" zip, sounds of an "engine" that nobody
    may pass on, one that takes too long as it is "slow", and of one's own voice that it is
    "empty" or too "large"."""

    def __init__(self, text: str, kind: str = "broken") -> None:
        super().__init__(text)
        self.kind = kind


class DiskFullError(Exception):
    """A voice needs more room than the disk has."""

    def __init__(self, needed: int, free: int) -> None:
        super().__init__(f"{needed} bytes are needed, and {free} are free")
        self.needed, self.free = needed, free


def require_room(folder: Path, size: int) -> None:
    """Refuse what would fill the disk; runs in the executor."""
    free = shutil.disk_usage(folder).free
    if free < size + SPARE:
        raise DiskFullError(size + SPARE, free)


# -- the card -------------------------------------------------------------------------


@dataclass(frozen=True)
class Card:
    """What people see of a voice before they take it. `engine` is the integration that
    speaks it, None for a person, and `voice`, `model` and `feeling` are how to ask for the
    same voice. `size` is that of the zip, and `unpacked` that of everything in it. The
    `samples` have a checksum each. A voice without sounds has no `calls`, and none of these."""

    name: str
    language: str
    author: str
    licence: str
    credit: str = ""
    version: str = ""
    engine: str | None = None
    voice: str | None = None
    model: str | None = None
    feeling: Feeling = Feeling.LIVELY
    unfiltered: bool = False
    calls: int = 0
    size: int = 0
    unpacked: int = 0
    sha256: str = ""
    samples: Mapping[str, str] = field(default_factory=dict)

    def speaks_as(self, other: Card) -> bool:
        """Whether two cards are of one voice, whoever has made it and whatever it says."""
        return (self.name, self.language, self.engine, self.voice, self.model) == (
            other.name,
            other.language,
            other.engine,
            other.voice,
            other.model,
        )


def read_card(content: bytes) -> Card:
    """The card of a voice from its file. One with sounds that an engine has spoken is none,
    unless they are those of a free voice: nobody may pass the others on."""
    try:
        card = _read_card(content)
    except PackageError as err:
        raise PackageError(str(err), "card") from err
    if card.calls and card.engine and free_licence(card.engine, card.voice) is None:
        raise PackageError(
            f"{CARD}: nobody may share what {card.engine} says", "engine"
        )
    return card


def _read_card(content: bytes) -> Card:
    try:
        saved = json.loads(content)
    except (ValueError, RecursionError) as err:
        raise PackageError(f"{CARD} is no JSON") from err
    if not isinstance(saved, dict) or saved.get(_KIND) != _VERSION:
        raise PackageError(f'{CARD} has no "{_KIND}": {_VERSION}')

    def text(key: str, most: int, needed: bool = True) -> str:
        value = saved.get(key) or ""
        if not isinstance(value, str) or len(value) > most or not value.isprintable():
            raise PackageError(f"{CARD}: {key} is no text of up to {most} characters")
        if needed and not value.strip():
            raise PackageError(f"{CARD}: {key} is missing")
        return value.strip()

    def number(key: str, most: int) -> int:
        value = saved.get(key, 0)
        if type(value) is not int or not 0 <= value <= most:
            raise PackageError(f"{CARD}: {key} is no number up to {most}")
        return value

    def like(key: str, shape: re.Pattern[str], most: int, needed: bool = True) -> str:
        value = text(key, most, needed)
        if value and shape.fullmatch(value) is None:
            raise PackageError(f"{CARD}: {key} can't be {value}")
        return value

    calls = number("calls", MAX_FILES)
    engine = like("engine", _ENGINE, 50, needed=not calls) or None
    voice = text("voice", 100, needed=False) or None
    model, feeling = saved.get("model"), saved.get("feeling")
    samples = saved.get("samples") or {}
    if not isinstance(samples, dict) or not all(
        SAMPLE.fullmatch(name) and isinstance(digest, str) and _SHA256.fullmatch(digest)
        for name, digest in samples.items()
    ):
        raise PackageError(
            f"{CARD}: samples are sample-1.mp3 to sample-3.mp3 with their checksums"
        )
    return Card(
        name=text("name", 60),
        language=like("language", _LANGUAGE, 35),
        author=text("author", 80),
        licence=text("licence", 60),
        credit=text("credit", 200, needed=False),
        version=text("version", 30, needed=False),
        engine=engine,
        voice=voice,
        model=model if isinstance(model, str) and model in EXPRESSIVE else None,
        feeling=Feeling(str(feeling)) if feeling in [*Feeling] else Feeling.LIVELY,
        unfiltered=saved.get("unfiltered") is True,
        calls=calls,
        size=number("size", MAX_ZIP) if calls else 0,
        unpacked=number("unpacked", MAX_UNPACKED) if calls else 0,
        sha256=like("sha256", _SHA256, 64) if calls else "",
        samples=dict(sorted(samples.items())) if calls else {},
    )


def card_text(card: Card, **more: Any) -> str:
    """The file of a card, without what it doesn't say."""
    said = {
        key: value for key, value in asdict(card).items() if value not in (None, "", {})
    }
    return json.dumps({_KIND: _VERSION, **said, **more}, ensure_ascii=False, indent=1)


# -- the sounds -----------------------------------------------------------------------


def known_call(name: str) -> str | None:
    """The call of a sound by the name of its file, such as 180+2 of 180+2.mp3; None for
    any file that HomeDarts has no call for, such as the name of a player."""
    path = PurePath(name)
    if name != f"{path.stem}{path.suffix}" or path.suffix not in AUDIO_TYPES:
        return None
    known = path.stem in CALLS or _TAKE.sub("", path.stem) in CALLS
    return path.stem if known else None


def is_sound(suffix: str, audio: bytes) -> bool:
    """Whether a file begins like a sound of its type."""
    if suffix == ".mp3":
        # Tags, or the first frame with its eleven bits.
        return audio[:3] == b"ID3" or (
            len(audio) > 1 and audio[0] == 0xFF and audio[1] & 0xE0 == 0xE0
        )
    if suffix == ".wav":
        return audio[:4] == b"RIFF" and audio[8:12] == b"WAVE"
    return audio.startswith(b"OggS" if suffix == ".ogg" else b"fLaC")


def tame(recipe: Recipe) -> Recipe:
    """A recipe from elsewhere, with nothing but what one of ours can have: whatever stands
    in it goes to an engine, which would say it, and be paid for it."""
    ways = {
        mood: Way(
            {
                key: value
                for key, value in way.options.items()
                if (
                    value in GEMINI_STYLES.values()
                    if key == "style"
                    else _SPEAKER.fullmatch(value)
                )
            },
            way.tag if way.tag in ELEVENLABS_TAGS.values() else "",
            _settings(way.settings),
        )
        for mood, way in recipe.ways.items()
    }
    sounds = {
        file: sound
        for file, sound in (recipe.sounds or {}).items()
        if known_call(f"{file}.mp3") and len(sound.say) <= 300
    }
    return replace(
        recipe, ways=ways, settings=_settings(recipe.settings), sounds=sounds
    )


def _settings(settings: Mapping[str, float]) -> dict[str, float]:
    return {
        key: value
        for key, value in settings.items()
        if key in _SETTINGS and 0 <= value <= 1
    }


def made_by(card: Card, recipe: Recipe) -> str:
    """The file of a recipe that goes from home to home. What speaks the voice is what its
    card says: an engine by its integration, as its name in a home is nobody's business."""
    kept = replace(
        recipe,
        platform=card.engine,
        name=card.name,
        feeling=card.feeling,
        model=card.model,
    )
    said = json.loads(recipe_text(Mark(None, None, None, kept)))
    said |= {"language": card.language, "voice": card.voice}
    return json.dumps(said, ensure_ascii=False, indent=1)


# -- where a pack comes from ------------------------------------------------------------

# What the card in the folder of a pack says besides: the page of its release.
PAGE = "page"
_PAGE = re.compile(
    r"https://github\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/(?!\.\.?(?:/|$))[\w.-]{1,100}"
    r"(?:/releases/tag/[\w.+-]{1,100})?",
    re.ASCII,
)


@dataclass(frozen=True)
class Origin:
    """Where the sounds of a pack come from: "shared" by somebody else, who said so on the
    card, spoken by an "engine", in this home or another, or "own" files of whoever has put
    them there. The card says the rest, as far as anybody knows it."""

    kind: str
    card: Card
    recipe: Recipe
    page: str = ""


def added_files(folder: Path) -> int:
    """How many files of somebody's own are in a voice that came from somebody else and that
    nobody has gone on with: those that its recipe doesn't know, and those in the place of
    its sounds. Of files that somebody has copied here, nobody knows more. Runs in the
    executor."""
    origin = read_origin(folder, None)
    if origin.kind != "shared":
        return 0
    sounds = dict(origin.recipe.sounds or {})
    return others_files(folder, sounds.keys() - own_files(folder, sounds, ()))[0]


def read_origin(folder: Path, mark: Mark | None) -> Origin:
    """Where a pack comes from, by what is in its folder; runs in the executor."""
    kept = read_json(folder / RECIPE)
    recipe = mark.recipe if mark else tame(read_recipe(kept or {}))
    saved = read_json(folder / CARD) or {}
    page = saved.get(PAGE)
    if isinstance(page, str) and _PAGE.fullmatch(page):
        try:
            card = read_card(json.dumps(saved).encode())
        except PackageError:
            # Somebody has changed it: what speaks the voice is still in its recipe.
            pass
        else:
            return Origin("shared", card, recipe, page)
    if mark is None and kept is None and not (folder / MARK).is_file():
        return Origin("own", Card(folder.name, "", "", ""), recipe)
    voice = (mark and mark.voice) or _voice(kept or {})
    free = free_licence(recipe.platform, voice.voice)
    card = Card(
        name=recipe.name or folder.name,
        language=voice.language,
        author="",
        licence=free.licence if free else "",
        credit=free.credit if free else "",
        engine=recipe.platform,
        voice=voice.voice,
        model=recipe.model,
        feeling=recipe.feeling or Feeling.LIVELY,
    )
    return Origin("engine", card, recipe)


def _voice(kept: Mapping[str, Any]) -> Voice:
    """What a recipe from elsewhere says of its voice."""
    language, voice = kept.get("language"), kept.get("voice")
    return Voice(
        "",
        language if isinstance(language, str) and _LANGUAGE.fullmatch(language) else "",
        voice if isinstance(voice, str) and _SPEAKER.fullmatch(voice) else None,
    )


# -- writing one -----------------------------------------------------------------------


def write_package(
    target: Path, card: Card, recipe: Recipe, files: Iterable[Path]
) -> Card:
    """Write a zip with everything that a release needs, and return its card. The `files`
    are the sounds to share; whatever is no call of HomeDarts stays out all the same, and so
    does one that can't be cleaned. None of it says who made it, when or where."""
    sounds = {}
    for path in sorted(files):
        call = known_call(path.name.lower())
        if call is not None and not path.is_symlink() and _shareable(path):
            sounds[call] = path
    inside = target.with_name(f"{target.name}.{SOUNDS}")
    try:
        with zipfile.ZipFile(target, "w") as package:
            card, shared = _write_sounds(inside, card, recipe, sounds)
            if shared:
                samples = {}
                for number, path in enumerate(_samples(shared), 1):
                    suffix = path.suffix.lower()
                    audio = clean_sound(suffix, path.read_bytes()) or b""
                    name = f"sample-{number}{suffix}"
                    samples[name] = hashlib.sha256(audio).hexdigest()
                    _add(package, name, audio)
                card = replace(card, samples=samples)
                with (
                    inside.open("rb") as file,
                    package.open(_info(SOUNDS), "w") as copy,
                ):
                    shutil.copyfileobj(file, copy)
            _add(package, CARD, card_text(card).encode())
    finally:
        inside.unlink(missing_ok=True)
    return card


def _write_sounds(
    path: Path, card: Card, recipe: Recipe, sounds: Mapping[str, Path]
) -> tuple[Card, dict[str, Path]]:
    """Write the zip with the sounds, and return its card and the sounds that are in it."""
    known = recipe.sounds or {}
    said: dict[str, Sound] = {}
    shared: dict[str, Path] = {}
    with zipfile.ZipFile(path, "w") as package:
        for call, file in sounds.items():
            suffix = file.suffix.lower()
            if (audio := clean_sound(suffix, file.read_bytes())) is None:
                continue
            _add(package, f"{call}{suffix}", audio)
            shared[call] = file
            if call in known:
                said[call] = replace(known[call], audio=checksum(audio))
        text = made_by(card, tame(replace(recipe, sounds=said)))
        _add(package, RECIPE, text.encode())
        unpacked = sum(entry.file_size for entry in package.infolist())
    if not shared:
        return card, {}
    size = path.stat().st_size
    if size > MAX_ZIP or unpacked > MAX_UNPACKED or len(shared) >= MAX_FILES:
        raise PackageError(f"{SOUNDS} is larger than a voice can be", "large")
    with path.open("rb") as written:
        digest = hashlib.file_digest(written, "sha256").hexdigest()
    card = replace(
        card,
        calls=len(shared),
        unfiltered=not UNFILTERED_CALLS.isdisjoint(shared),
        size=size,
        unpacked=unpacked,
        sha256=digest,
    )
    return card, shared


def _shareable(path: Path) -> bool:
    """Whether whoever takes the voice would get this file."""
    with path.open("rb") as file:
        head = file.read(12)
    return path.stat().st_size <= MAX_SOUND and is_sound(path.suffix.lower(), head)


def _samples(sounds: Mapping[str, Path]) -> list[Path]:
    """Up to three sounds to listen to first."""
    found = [sounds[call] for call in _TELLING if call in sounds]
    small = [
        path
        for path in found or list(sounds.values())[:3]
        if path.stat().st_size <= MAX_SAMPLE
    ]
    return small[:3]


def _add(package: zipfile.ZipFile, name: str, content: bytes) -> None:
    # Sounds are packed already.
    kind = zipfile.ZIP_DEFLATED if name.endswith(".json") else zipfile.ZIP_STORED
    package.writestr(_info(name), content, kind)


def _info(name: str) -> zipfile.ZipInfo:
    """A file of a zip, with the first day that a zip knows as its date."""
    info = zipfile.ZipInfo(name)
    info.external_attr = 0o644 << 16
    return info


# -- reading one -----------------------------------------------------------------------


def unpack(package: Path, card: Card, target: Path) -> list[str]:
    """Put the sounds of a voice and its recipe into an empty folder, and return the names
    of the files that are left out: whatever is no call of HomeDarts, and sayings without a
    filter where the card doesn't say so. Nothing is unpacked before the list of the zip says
    as much as the card, and before the disk has room for that."""
    try:
        with package.open("rb") as file:
            if file.seek(0, 2) != card.size:
                raise PackageError(f"{SOUNDS} has another size than {CARD} says")
            file.seek(0)
            digest = hashlib.file_digest(file, "sha256").hexdigest()
            if digest != card.sha256:
                raise PackageError(f"{SOUNDS} has another checksum than {CARD} says")
            _check_list(file)
            with zipfile.ZipFile(file) as sounds:
                return _unpack(sounds, card, target)
    # What the libraries of a zip say of one that is broken, or that they can't read.
    except (
        EOFError,
        NotImplementedError,
        RuntimeError,
        ValueError,
        struct.error,
        zipfile.BadZipFile,
        zlib.error,
    ) as err:
        raise PackageError(f"{SOUNDS} is broken: {err}") from err


def _check_list(file: IO[bytes]) -> None:
    """Refuse a zip with a huge list of files, which would fill the memory before anybody
    could count: the list stands at the end, and its size right behind it. The larger kind
    of zip, whose sizes stand elsewhere, is for more than a voice has."""
    size = file.seek(0, 2)
    file.seek(max(0, size - 42))
    end = file.read()
    if end[-22:-18] != b"PK\x05\x06" or end[:4] == b"PK\x06\x07":
        raise PackageError(f"{SOUNDS} is no plain zip")
    length, start = (int.from_bytes(end[at : at + 4], "little") for at in (-10, -6))
    if length > _MAX_LIST:
        raise PackageError(f"{SOUNDS} has too many files")
    if start + length + 22 != size:
        raise PackageError(f"{SOUNDS} is no plain zip")


def _listed(sounds: zipfile.ZipFile, card: Card) -> list[zipfile.ZipInfo]:
    """The files of a zip, which are those that its card tells of. A zip gives no more of
    each than its list says."""
    entries = sounds.infolist()
    if len(entries) > MAX_FILES:
        raise PackageError(f"{SOUNDS} has more than {MAX_FILES} files")
    names = {entry.filename for entry in entries}
    if len(names) < len(entries):
        raise PackageError(f"{SOUNDS} has a file twice")
    if len(names - {RECIPE}) != card.calls:
        raise PackageError(f"{SOUNDS} has another number of calls than {CARD} says")
    if sum(entry.file_size for entry in entries) != card.unpacked:
        raise PackageError(f"{SOUNDS} is of another size inside than {CARD} says")
    return entries


def _unpack(sounds: zipfile.ZipFile, card: Card, target: Path) -> list[str]:
    entries = _listed(sounds, card)
    require_room(target, card.unpacked)
    recipe = Recipe(sounds={})
    said: dict[str, str] = {}
    left: list[str] = []
    end = time.monotonic() + MAX_SECONDS
    for entry in entries:
        if time.monotonic() > end:
            raise PackageError(f"{SOUNDS} takes too long to unpack", "slow")
        name = entry.filename
        # Whatever packs the others needs more memory than a sound is worth.
        if entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
            raise PackageError(f"{SOUNDS} is packed in a way that few can read")
        if name == RECIPE:
            recipe = _recipe(_content(sounds, entry, MAX_RECIPE))
            continue
        call = known_call(name)
        if call is None or (call in UNFILTERED_CALLS and not card.unfiltered):
            left.append(name)
            continue
        if call in said:
            raise PackageError(f"{SOUNDS} has {call} twice")
        audio = _content(sounds, entry, MAX_SOUND)
        if not is_sound(PurePath(name).suffix, audio):
            raise PackageError(f"{name} is no sound of its type")
        (target / name).write_bytes(audio)
        said[call] = checksum(audio)
    if not said:
        raise PackageError(f"{SOUNDS} has no sound of a call")
    # The words of each are those of the recipe, and the checksum is that of the file.
    known = recipe.sounds or {}
    kept = {
        call: replace(known.get(call, Sound("")), audio=audio)
        for call, audio in said.items()
    }
    text = made_by(card, replace(recipe, sounds=kept))
    (target / RECIPE).write_text(text, encoding="utf-8")
    return left


def _recipe(content: bytes) -> Recipe:
    try:
        saved = json.loads(content)
    except (ValueError, RecursionError) as err:
        raise PackageError(f"{RECIPE} is no JSON") from err
    if not isinstance(saved, dict):
        raise PackageError(f"{RECIPE} is no recipe")
    return tame(read_recipe(saved))


def _content(sounds: zipfile.ZipFile, entry: zipfile.ZipInfo, most: int) -> bytes:
    """A file of a zip, as far as it may be read: what the zip says of its size may be
    anything."""
    try:
        with sounds.open(entry) as file:
            content = file.read(most + 1)
    except OSError as err:
        # Of a file that begins before the zip does; a full disk is no matter of reading.
        raise PackageError(f"{SOUNDS} is broken: {err}") from err
    if len(content) > most:
        raise PackageError(f"{entry.filename} is too large")
    return content
