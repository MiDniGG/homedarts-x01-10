"""The last bull-offs as the board told them, for the diagnostics.

Who comes closer to the bull can turn on a millimetre, and the scoreboard shows it for a
few seconds only. When a distance looks wrong, this tells where it came from: every state
of the board during the bull-off with its darts, their beds and positions as they were
sent, how many cameras agreed on them, and when it came. Seats stand for the players, no
name is kept, and a restart of Home Assistant forgets it all.
"""

from __future__ import annotations

from collections import deque
from datetime import datetime
from typing import TYPE_CHECKING, Any

from .board import distance_mm
from .moments import stamp
from .training import hit_key, segments

if TYPE_CHECKING:
    from .practice import PracticeGame

# The bull-offs kept, and the states of each: a dart and its takeout bring about six.
BULL_OFFS = 5
STATES = 60


class BullOffLog:
    """What the board said during the last bull-offs, and how each of them ended."""

    def __init__(self) -> None:
        self.bull_offs: deque[dict[str, Any]] = deque(maxlen=BULL_OFFS)
        # The match whose bull-off runs, by its number, and when that began.
        self._match: int | None = None
        self._began: datetime | None = None

    def follow(
        self,
        state: dict[str, Any],
        positions: list[tuple[float, float] | None],
        practice: PracticeGame,
        now: datetime,
    ) -> None:
        """A state of the board, after the game took it, with the positions of all
        darts in it."""
        if practice.bulling is None:
            if self._match == practice.serial:
                # This state decided it.
                self._note(state, positions, None, now)
                self.bull_offs[-1]["winner"] = practice.starter + 1
            self._match = None
            return
        if self._match != practice.serial:
            self._match, self._began = practice.serial, now
            self.bull_offs.append(
                {
                    "began": stamp(now),
                    "by_distance": practice.bull_off_distance,
                    "winner": None,
                    "states": deque(maxlen=STATES),
                }
            )
        self._note(state, positions, practice.up + 1, now)

    def _note(
        self,
        state: dict[str, Any],
        positions: list[tuple[float, float] | None],
        player: int | None,
        now: datetime,
    ) -> None:
        """The state, unless it says what the one before said. `player` is whose turn
        it is after it."""
        assert self._began is not None
        darts = [
            {
                "bed": hit_key(dart),
                "position": None if at is None else [round(value, 4) for value in at],
                "distance": distance_mm(at),
                "cameras": throw.get("method"),
                **{
                    flag: True
                    for flag in ("manual", "corrected", "bot")
                    if dart.get(flag)
                },
            }
            for dart, at, throw in zip(
                segments(state) or [], positions, state.get("throws", []), strict=False
            )
        ]
        said = {"player": player, "event": state.get("event"), "darts": darts}
        states = self.bull_offs[-1]["states"]
        if states and all(states[-1][key] == value for key, value in said.items()):
            return
        seconds = round((now - self._began).total_seconds(), 2)
        states.append({"seconds": seconds, **said})

    def view(self) -> list[dict[str, Any]]:
        """The bull-offs for the diagnostics, the oldest first."""
        return [
            {**bull_off, "states": list(bull_off["states"])}
            for bull_off in self.bull_offs
        ]
