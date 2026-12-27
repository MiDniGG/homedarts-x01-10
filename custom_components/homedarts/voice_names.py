"""Names and words that the recorded voices know before anybody plays, and how a name is
spoken.

Whoever plays gets a sound for their name as their first game begins. Those who come for a
party tomorrow should have theirs already, so the settings of the caller take names ahead
of time, for every voice that somebody recorded there. Such a name stays although nobody
has a profile with it. A name that a voice reads wrong gets a spelling for the voices alone:
"Schwann" for Siobhan, say, while the scoreboard goes on writing it as it is.

The list belongs to the household and to no pack: a new voice knows it from the start. It
stays in the storage of Home Assistant and goes only where the names of the players go, to
the engines that somebody chose for their voices.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import asdict, dataclass
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN
from .profiles import NAME_LENGTH, clean_name

NAMES: HassKey[list[KnownName]] = HassKey(f"{DOMAIN}_voice_known_names")
STORAGE_KEY = f"{DOMAIN}.voice_names"
# As many names as anybody types in.
MAX_NAMES = 200
# How long the spelling of a name for a voice may be, longer than a name.
SPOKEN_LENGTH = 2 * NAME_LENGTH


@dataclass(frozen=True)
class KnownName:
    """A name, how a voice should say it, None as it is written, and whether it is one of
    somebody who doesn't play yet; else only its spelling is of interest."""

    name: str
    spoken: str | None = None
    ahead: bool = True

    @property
    def key(self) -> str:
        """The key of its sound."""
        return self.name.strip().lower()


def _store(hass: HomeAssistant) -> Store[dict[str, Any]]:
    return Store(hass, 1, STORAGE_KEY, private=True)


async def async_load_names(hass: HomeAssistant) -> None:
    """Read the list once, before the first board looks at its voices. What only a later
    release knows of a name is left out."""
    saved = await _store(hass).async_load() or {}
    hass.data[NAMES] = cleaned(saved.get("names", []))


async def async_remove_names(hass: HomeAssistant) -> None:
    """The last board is gone, and the names go with it."""
    hass.data.pop(NAMES, None)
    await _store(hass).async_remove()


@callback
def known_names(hass: HomeAssistant) -> list[KnownName]:
    return hass.data.get(NAMES, [])


def cleaned(names: Iterable[dict[str, Any]]) -> list[KnownName]:
    """What somebody typed in: each name once, without what says nothing."""
    found: dict[str, KnownName] = {}
    for one in names:
        name = clean_name(one["name"]) or ""
        spoken = " ".join((one.get("spoken") or "").split())[:SPOKEN_LENGTH]
        known = KnownName(
            name, spoken if spoken and spoken != name else None, one.get("ahead", True)
        )
        if name and (known.ahead or known.spoken):
            found.setdefault(known.key, known)
    return list(found.values())[:MAX_NAMES]


async def async_save_names(
    hass: HomeAssistant, names: Iterable[dict[str, Any]]
) -> list[KnownName]:
    """Keep the list, and return it as it is kept."""
    known = hass.data[NAMES] = cleaned(names)
    await _store(hass).async_save({"names": [asdict(name) for name in known]})
    return known


async def async_forget_name(hass: HomeAssistant, name: str) -> None:
    """A player was deleted, and what somebody has typed in of the name goes as well."""
    key = KnownName(name).key
    left = [one for one in known_names(hass) if one.key != key]
    if len(left) < len(known_names(hass)):
        await async_save_names(hass, map(asdict, left))


@callback
def spoken_as(hass: HomeAssistant) -> dict[str, str]:
    """How a voice says a name, by the key of its sound, where that isn't as written."""
    return {one.key: one.spoken for one in known_names(hass) if one.spoken}
