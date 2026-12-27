"""Voice packs for the caller: recorded or rendered calls instead of a robotic voice.

A voice pack is a folder of homedarts/voices in the media folder, for example
/media/homedarts/voices/russ-bray/, whose sounds are named after what they say,
as darts-caller names the files of its voice packs: 180.mp3, busted.wav,
gameshot.mp3, matchshot.mp3, yr_40.mp3, t20.mp3 or alex.mp3 for a player. A key
with several files, such as gameshot.mp3 and gameshot+2.mp3, plays one of them
at random. So a voice pack of darts-caller works as it is.

The scoreboard card asks for every sound of a pack with the websocket command
homedarts/voice_pack, the caller blueprints for the sound of one call with
homedarts.voice_sound. homedarts.generate_voice_pack records a complete pack
with a text-to-speech engine of Home Assistant, such as Piper for a voice that
never leaves the house, and so do the settings of the caller, which record the
names of the players as well: pack_recording.py records, pack_calls.py has what a
pack says, moods.py how it says it, and voice_recorder.py is what the settings use.
"""

from __future__ import annotations

import hashlib
import random
import re
from pathlib import Path, PurePath
from typing import Any
from urllib.parse import quote

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import instance_id
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN
from .highlights import media_folder
from .pack_files import AUDIO_TYPES, Mark, pack_sounds, read_mark

# The folder of the voice packs inside the media directory.
VOICES = Path("homedarts", "voices")
PACK_LENGTH = 64
# The most bytes of its name: a file system takes 255, also with what a recording or deleting
# adds, and a letter may be four.
PACK_BYTES = 200
# A folder name of letters, digits, spaces, dots, dashes and underscores, that
# starts and ends with a letter or a digit. Home Assistant serves no file of a
# media folder whose path holds .., so a pack name has none either.
PACK_NAME = re.compile(r"(?!.*\.\.)\w(?:[\w .-]{0,62}\w)?")
# The file last played of each sound with several, by the pack and the key.
PLAYED: HassKey[dict[tuple[str, str], str]] = HassKey(f"{DOMAIN}_voice_played")
# What a voice assistant answers when no sound of a pack fits.
NO_SOUND = {"key": "", "media_content_id": "", "media_content_type": ""}


def printable(text: str) -> str:
    """A text for a message, with control characters as ?."""
    return "".join(char if char.isprintable() else "?" for char in text)


def valid_pack(pack: str) -> bool:
    """A plain folder name, nothing that leads elsewhere."""
    return PACK_NAME.fullmatch(pack) is not None and len(pack.encode()) <= PACK_BYTES


def shortened(pack: str, room: int) -> str:
    """As much of a name as a folder can have, with room for so many characters more."""
    kept = pack[: PACK_LENGTH - room].encode()[: PACK_BYTES - room]
    return kept.decode(errors="ignore")


def voice_folder(hass: HomeAssistant) -> tuple[str, Path] | None:
    """The media directory to serve from, and the folder of the voice packs in it."""
    return media_folder(hass, VOICES)


async def async_home(hass: HomeAssistant) -> str:
    """This Home Assistant in the hidden file of a pack. A pack may be shared, and the
    engine of somebody else often has the same name here: only a pack that was recorded
    here may get names of players, or lose them."""
    known = f"{DOMAIN} voice pack {await instance_id.async_get(hass)}"
    return hashlib.sha256(known.encode()).hexdigest()[:16]


async def _pack(hass: HomeAssistant, pack: str) -> tuple[str, dict[str, list[str]]]:
    """The media directory and every sound of a pack; no sounds without the pack."""
    found = voice_folder(hass)
    if found is None or not valid_pack(pack):
        return "", {}
    source, voices = found
    home = await async_home(hass)
    sounds = await hass.async_add_executor_job(pack_sounds, voices / pack, home)
    return source, sounds or {}


def _place(source: str, pack: str, file: str) -> str:
    """Where a sound of a pack is in a media directory, as the media browser names it."""
    return f"{source}/{VOICES.as_posix()}/{pack}/{file}"


async def async_mark(hass: HomeAssistant, pack: str) -> Mark | None:
    """What a pack keeps of its recording, None for one that the integration didn't
    record, so that its files stay as they are."""
    found = voice_folder(hass)
    if found is None or not valid_pack(pack):
        return None
    home = await async_home(hass)
    return await hass.async_add_executor_job(read_mark, found[1] / pack, home)


async def async_voice_pack(
    hass: HomeAssistant, pack: str, mark: Mark | None
) -> dict[str, list[str]]:
    """Every sound of a pack by its key, with the addresses of Home Assistant's
    media view, which load with the login of the scoreboard; none without the
    pack. A call that was recorded with other words has another address: browsers keep
    the sound of an address for days."""
    source, sounds = await _pack(hass, pack)
    version = mark.recipe.version if mark else (lambda file: "")
    return {
        key: [
            quote(f"/media/{_place(source, pack, file)}")
            + version(file.rpartition(".")[0])
            for file in files
        ]
        for key, files in sounds.items()
    }


async def async_voice_sound(
    hass: HomeAssistant, pack: str, keys: list[str]
) -> dict[str, Any]:
    """The sound of the first key the pack has, as media for a media player, one
    of its files at random; empty values when the pack has none of the keys."""
    if not valid_pack(pack):
        raise pack_name_error(pack)
    source, sounds = await _pack(hass, pack)
    for key in keys:
        files = sounds.get(key.strip().lower())
        if files:
            file = _another(hass, pack, key, files)
            return {
                "key": key,
                "media_content_id": f"media-source://media_source/{_place(source, pack, file)}",
                "media_content_type": AUDIO_TYPES[PurePath(file).suffix.lower()],
            }
    return dict(NO_SOUND)


def _another(hass: HomeAssistant, pack: str, key: str, files: list[str]) -> str:
    """One of the files of a sound at random, and never the same one twice in a row."""
    played = hass.data.setdefault(PLAYED, {})
    last = played.get((pack, key))
    # Variety on stage, not security.
    file = random.choice([one for one in files if one != last] or files)
    if len(files) > 1:
        played[pack, key] = file
    return file


def pack_name_error(pack: str) -> ServiceValidationError:
    """A name that no folder of a pack has."""
    return ServiceValidationError(
        translation_domain=DOMAIN,
        translation_key="voice_pack_name",
        translation_placeholders={"pack": printable(pack)},
    )
