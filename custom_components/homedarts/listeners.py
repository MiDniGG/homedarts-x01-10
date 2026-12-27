"""Who hears the caller of a board: the pages that have told Home Assistant so, see
ws_speaker in speaker_api.py, or the speakers of the board.

Most play without one, and a bot then waits for nobody. A page tells of itself while it is
open, and is forgotten with its connection. A board that is loaded anew still knows its
pages, as they stay open. speakers.py keeps them; the boards ask here, as they are there
before it.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN


@dataclass
class Listener:
    """A page with a scoreboard of the board: whether its user may control that, and
    whether it has a caller, words for a speaker, which are those of a recorded voice,
    more to say than numbers, sound of its own and somebody who sees it."""

    tell: Callable[[dict[str, Any]], None]
    controls: bool
    caller: bool
    words: bool
    sayings: bool
    sound: bool
    visible: bool
    told: dict[str, Any] | None = None

    @property
    def hears(self) -> bool:
        """Whether somebody hears there what the host says, without a speaker."""
        return self.caller and self.sound and self.visible and self.sayings


# Says of a board, by its entry, what heard() does.
HEARD: HassKey[Callable[[str], float | None]] = HassKey(f"{DOMAIN}_heard")


def heard(hass: HomeAssistant, entry_id: str) -> float | None:
    """How many seconds late somebody hears the host of a board, None where nobody
    does."""
    ask = hass.data.get(HEARD)
    return ask(entry_id) if ask else None
