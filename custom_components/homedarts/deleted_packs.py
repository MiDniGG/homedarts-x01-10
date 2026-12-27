"""Deletes voice packs, and keeps each for a month in case somebody wants it back.

A deleted pack stays in homedarts/voices, under a hidden name with the moment it was
deleted, such as .piper-en.deleted-1798365600: nothing plays it there or lists it. Deleting
and bringing back are one rename of the folder each, so they work on a full disk, and a
power failure leaves no half of a pack. After the month, the folder goes for good, or earlier
for whoever needs the space. It then gets a name first that nobody can bring back, as
removing its files takes a while.

The month is that of Home Assistant and not of the clock: it counts the days on which it has
seen the pack there. A computer without a battery may start in another year, and a pack goes
rather too late than too early.

Only a folder that stands in homedarts/voices by that very name, and has sounds, is ever
touched. A link stays, as its pack is elsewhere, and what a pack links to stays as well.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import shutil
from collections.abc import Callable, Iterable
from contextlib import suppress
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from homeassistant.core import HassJob, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN
from .export import ExportFolderError, export_folder
from .pack_files import pack_size, pack_sounds
from .pack_recording import (
    PACK_CHANGED,
    forget_before,
    given_up,
    no_folder,
    packs_folder,
)
from .pack_use import async_dashboards, automations, boards
from .shared_voices import LEFT
from .voice_recorder import async_price_again, at_rest, keep_up
from .voices import (
    PACK_NAME,
    async_home,
    pack_name_error,
    printable,
    valid_pack,
    voice_folder,
)

DAYS: HassKey[Days] = HassKey(f"{DOMAIN}_deleted_packs")
STORAGE_KEY = f"{DOMAIN}.deleted_packs"
# How many days a deleted pack can come back.
KEPT_DAYS = 30
# The time after a start before anything goes: most clocks are right by then.
FIRST_LOOK = timedelta(hours=1)
DELETED = re.compile(rf"\.({PACK_NAME.pattern})\.deleted-(\d{{1,11}})")
# One whose files are being removed, or were when something broke that off.
REMOVED = re.compile(rf"\.{PACK_NAME.pattern}\.gone-[0-9a-f]{{8}}")
DAY = 86_400

_LOGGER = logging.getLogger(__name__)


class PackError(Exception):
    """Why a pack stays where it is, by the key of its text."""


@dataclass(frozen=True)
class Deleted:
    """A deleted pack, and when that was, in seconds since 1970."""

    pack: str
    at: int

    @classmethod
    def of(cls, folder: str) -> Deleted | None:
        """The deleted pack of a folder, None for any other folder."""
        found = DELETED.fullmatch(folder)
        return cls(found[1], int(found[2])) if found else None

    @property
    def folder(self) -> str:
        """The name of its folder, by which the settings ask for it."""
        return f".{self.pack}.deleted-{self.at}"

    @property
    def day(self) -> str:
        return dt_util.utc_from_timestamp(self.at).date().isoformat()

    def until(self, days: int) -> datetime:
        """When it goes for good, if Home Assistant goes on running, after so many days."""
        left = dt_util.utcnow() + timedelta(days=KEPT_DAYS - days)
        return datetime.combine(left, dt_util.utc_from_timestamp(self.at).timetz())


class Days:
    """On how many days Home Assistant has seen each deleted pack, by its folder. A clock
    that is a month ahead for a while adds one of them, and one that was behind when somebody
    deleted a pack takes none away."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._store: Store[dict[str, list[Any]]] = Store(hass, 1, STORAGE_KEY)
        self._seen: dict[str, list[Any]] | None = None
        self._lock = asyncio.Lock()

    async def async_of(self, there: Iterable[Deleted]) -> dict[Deleted, int]:
        """The days of the deleted packs that are there, without the one on which somebody
        deleted them. Those of the others are forgotten."""
        today = dt_util.utcnow().date().isoformat()
        async with self._lock:
            if self._seen is None:
                self._seen = await self._store.async_load() or {}
            waited = {}
            for gone in there:
                days, last = self._seen.get(gone.folder, (0, gone.day))
                waited[gone] = days + (last != today)
            seen = {gone.folder: [days, today] for gone, days in waited.items()}
            if seen != self._seen:
                self._seen = seen
                await self._store.async_save(seen)
        return waited


@callback
def _days(hass: HomeAssistant) -> Days:
    return hass.data.setdefault(DAYS, Days(hass))


# -- in the folder of the packs, all in the executor ------------------------------------


def _folders(voices: Path) -> set[str]:
    """The folders there by their very names, without links: a disk that takes RUSS for russ
    would delete a pack that nobody named."""
    if not voices.is_dir():
        return set()
    with os.scandir(voices) as entries:
        return {entry.name for entry in entries if entry.is_dir(follow_symlinks=False)}


def _delete(voices: Path, pack: str, home: str, now: int) -> tuple[Deleted, int]:
    folder = voices / pack
    if folder.is_symlink():
        raise PackError("voice_pack_link")
    if pack not in _folders(voices) or not pack_sounds(folder, home):
        raise PackError("voice_pack_gone")
    size = pack_size(folder) or 0
    gone = Deleted(pack, now)
    forget_before(voices, pack)
    _rename(folder, gone.folder, "voice_pack_gone")
    return gone, size


def _rename(folder: Path, name: str, gone: str) -> Path:
    """Give a folder another name, unless somebody else has done so meanwhile."""
    try:
        return folder.rename(folder.with_name(name))
    except FileNotFoundError as err:
        raise PackError(gone) from err


def _bring_back(voices: Path, gone: Deleted) -> None:
    if gone.folder not in _folders(voices):
        raise PackError("voice_pack_over")
    if os.path.lexists(voices / gone.pack):
        raise PackError("voice_pack_taken")
    _rename(voices / gone.folder, gone.pack, "voice_pack_over")


def _give_up(voices: Path, gone: Deleted) -> Path:
    """Make a deleted pack one that nobody can bring back, before the first of its files
    goes: else somebody could get half of it."""
    if gone.folder not in _folders(voices):
        raise PackError("voice_pack_over")
    return _rename(voices / gone.folder, given_up(gone.pack), "voice_pack_over")


def _remove(folder: Path) -> None:
    """Remove the files of a pack that is given up, which somebody else may do as well."""
    with suppress(FileNotFoundError):
        shutil.rmtree(folder)


def _deleted(voices: Path) -> list[tuple[Deleted, int]]:
    """Every deleted pack with its size, the last one first."""
    found = [gone for name in _folders(voices) if (gone := Deleted.of(name))]
    found.sort(key=lambda gone: (-gone.at, gone.pack))
    return [(gone, pack_size(voices / gone.folder) or 0) for gone in found]


def _clean(voices: Path, over: Iterable[Deleted]) -> None:
    """Remove the packs whose month is over, and what is left of a removal that something
    broke off."""
    for gone in over:
        try:
            _give_up(voices, gone)
        except PackError:
            # Somebody has brought it back this very moment, or removed it.
            continue
        except OSError as err:
            _LOGGER.warning("The deleted voice pack %s stays: %s", gone.pack, err)
    for name in _folders(voices):
        try:
            if REMOVED.fullmatch(name) or (
                LEFT.fullmatch(name) and _old(voices / name)
            ):
                _remove(voices / name)
        except OSError as err:
            _LOGGER.warning("The folder %s of a voice pack stays: %s", name, err)


def _old(folder: Path) -> bool:
    """Whether a voice that is being loaded there is none any more, but what a power failure
    has left of it."""
    with suppress(FileNotFoundError):
        return folder.stat().st_mtime < dt_util.utcnow().timestamp() - DAY
    return False


# -- for the settings and the action ----------------------------------------------------


async def _in_folder[T](hass: HomeAssistant, pack: str, job: Callable[[Path], T]) -> T:
    """Do something in the folder of the packs, where Home Assistant allows writing."""
    folder = packs_folder(hass)

    def work() -> T:
        return job(export_folder(hass.config, str(folder)))

    try:
        return await hass.async_add_executor_job(work)
    except ExportFolderError as err:
        raise no_folder(folder) from err
    except PackError as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key=str(err),
            translation_placeholders={"pack": printable(pack)},
        ) from err
    except OSError as err:
        raise HomeAssistantError(
            translation_domain=DOMAIN,
            translation_key="voice_pack_stuck",
            translation_placeholders={"pack": pack, "error": str(err)},
        ) from err


def _told(gone: Deleted, size: int, days: int = 0) -> dict[str, Any]:
    return {"pack": gone.pack, "size": size, "until": gone.until(days).isoformat()}


async def async_delete_pack(hass: HomeAssistant, pack: str) -> dict[str, Any]:
    """Delete a voice pack, and return its size and until when it can come back. The
    scoreboards that use it speak with the voice of the browser from then on."""
    if not valid_pack(pack):
        raise pack_name_error(pack)
    home = await async_home(hass)
    now = int(dt_util.utcnow().timestamp())
    async with at_rest(hass, pack):
        gone, size = await _in_folder(
            hass, pack, lambda voices: _delete(voices, pack, home, now)
        )
    async_dispatcher_send(hass, PACK_CHANGED, pack)
    return _told(gone, size)


async def async_deleted_packs(hass: HomeAssistant) -> list[dict[str, Any]]:
    """The deleted packs that can still come back."""
    if (found := voice_folder(hass)) is None:
        return []
    packs = await hass.async_add_executor_job(_deleted, found[1])
    days = await _days(hass).async_of(gone for gone, _ in packs)
    return [
        {"folder": gone.folder, **_told(gone, size, days[gone])} for gone, size in packs
    ]


async def async_deleted_pack(hass: HomeAssistant, folder: str, back: bool) -> None:
    """Bring a deleted pack back, or remove it for good. Whoever has joined or left since
    then gets or loses their name in it."""
    if (gone := Deleted.of(folder)) is None:
        raise pack_name_error(folder)
    if not back:
        await _in_folder(
            hass, gone.pack, lambda voices: _remove(_give_up(voices, gone))
        )
        return
    await _in_folder(hass, gone.pack, lambda voices: _bring_back(voices, gone))
    async_dispatcher_send(hass, PACK_CHANGED, gone.pack)
    keep_up(hass)


@callback
def async_clean_packs(hass: HomeAssistant) -> None:
    """Remove the packs whose month is over, once a while after the start and once a day."""

    async def clean(_: datetime) -> None:
        if (found := voice_folder(hass)) is None:
            return
        there = await hass.async_add_executor_job(_folders, found[1])
        days = await _days(hass).async_of(filter(None, map(Deleted.of, there)))
        over = [gone for gone, waited in days.items() if waited > KEPT_DAYS]
        await hass.async_add_executor_job(_clean, found[1], over)

    async_call_later(hass, FIRST_LOOK, HassJob(clean, cancel_on_shutdown=True))
    async_track_time_interval(hass, clean, timedelta(days=1), cancel_on_shutdown=True)


# -- where a pack is used ---------------------------------------------------------------


async def async_pack_use(hass: HomeAssistant, pack: str) -> dict[str, Any]:
    """The dashboards whose cards speak with a pack, the boards that have it for all their
    screens, the automations and scripts that name it, apart from those that record it anew
    with their next run, and what that costs in characters, `again`, where somebody pays for
    its voice."""
    named = automations(hass, pack)
    return {
        "dashboards": await async_dashboards(hass, pack),
        "boards": boards(hass, pack),
        "automations": sorted(name for name, records in named if not records),
        "records": sorted(name for name, records in named if records),
        "again": await async_price_again(hass, pack),
    }
