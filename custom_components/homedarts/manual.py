"""Darts corrected, entered or thrown in Home Assistant, on top of the board's.

The board reports the darts it sees. The training session and the practice
game follow the visit as Home Assistant knows it: the board's darts with the
corrections made in Home Assistant, darts entered by hand and the darts of the
bot, in the order they came. A visit that ends in Home Assistant hides the
board's darts until they are pulled; while the detection does not run, the
darts entered by hand make the visit on their own.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import Any

from .const import LIFECYCLE_STATUSES
from .local_api import number
from .training import DART_FLAGS, hit_key, is_takeout, segments, stored_darts

# Beds as the actions name them: S1 to T20, 25 for the outer bull, BULL and MISS.
BEDS: dict[str, tuple[int, int]] = {
    **{
        f"{prefix}{number}": (number, multiplier)
        for multiplier, prefix in enumerate("SDT", 1)
        for number in range(1, 21)
    },
    "25": (25, 1),
    "BULL": (25, 2),
    "MISS": (0, 0),
}
# Other names players use for the bulls: the single or outer bull, and the
# double bull or bullseye by its score.
ALIASES = {
    "S25": "25",
    "SB": "25",
    "OB": "25",
    "D25": "BULL",
    "DB": "BULL",
    "50": "BULL",
}


def parse_bed(name: object) -> dict[str, Any] | None:
    """A dart in the named bed, in any upper and lower case; None if unknown."""
    key = name.strip().upper() if isinstance(name, str) else ""
    key = ALIASES.get(key, key)
    if key not in BEDS:
        return None
    number, multiplier = BEDS[key]
    return {"number": number, "multiplier": multiplier, "name": key}


# What a new dart can be while a hand is or was at the board: the hand's shadow. A
# hand still there takes only the misses without a place, as it may be one that the
# board sees all the time; one that left this very moment takes every dart, a moment
# later every miss; and one that left seconds ago a miss without a place as the first
# dart of a visit.
HAND_THERE = "any"
HAND_GONE = "every"
HAND_LEFT = "misses"
HAND_BEFORE = "first"


def _unplaced(throw: dict[str, Any]) -> bool:
    """Whether the board found no dart for this throw: it gives no place, or
    the middle of the bull, where no miss lands."""
    coords = throw.get("coords")
    if not isinstance(coords, dict):
        return True
    return coords.get("x") in (0, None) and coords.get("y") in (0, None)


def _key(dart: dict[str, Any]) -> tuple[int, int, str | None]:
    return dart["number"], dart["multiplier"], dart["name"]


def _segment(dart: dict[str, Any]) -> dict[str, Any]:
    return {key: dart[key] for key in ("name", "number", "multiplier")}


def stored_position(saved: object) -> tuple[float, float] | None:
    """A position on the board as a store keeps it, or None."""
    if not isinstance(saved, list | tuple) or len(saved) != 2:
        return None
    x, y = number(saved[0]), number(saved[1])
    return None if x is None or y is None else (float(x), float(y))


@dataclass
class Extra:
    """A dart of Home Assistant's: entered by hand, thrown by the bot or replayed."""

    dart: dict[str, Any]
    position: tuple[float, float] | None
    # The board's darts of the visit that came before it.
    after: int


@dataclass
class Fix:
    """A board dart put into another bed in Home Assistant, or taken out of
    the visit."""

    # What the board saw, to tell when the board changes its mind.
    reading: dict[str, Any]
    # None for a dart taken out of the visit, see remove.
    dart: dict[str, Any] | None
    # Where the correction says the dart is. The board's position is left
    # behind: where the board misread the bed, it misread the spot as well.
    position: tuple[float, float] | None


class ManualDarts:
    """The visit as Home Assistant knows it, from the board's darts."""

    def __init__(self) -> None:
        self.extras: list[Extra] = []
        # Place among the board's darts of the visit -> the correction, while
        # the board keeps its reading.
        self.fixes: dict[int, Fix] = {}
        # Darts on the board that belong to an ended visit, until they are
        # pulled: the board's readings, told apart from new darts by content.
        self.hidden: list[dict[str, Any]] = []
        # Where each dart of the last visit came from: ("board", place),
        # ("extra", index) or ("hidden", place).
        self.sources: list[tuple[str, int]] = []
        # A dart entered by hand for the next player of a bull-off, which follow_visit
        # puts on the board once the visit before has ended.
        self.beside: Extra | None = None
        self._board: list[dict[str, Any]] = []
        self._readings: list[dict[str, Any]] = []
        self._running = False
        # The board waits for its darts to be pulled, and those of an ended visit
        # were among them.
        self._pulling = False
        self._pulls_hidden = False
        # The visit was taken back with undo_visit: its darts were pulled before.
        self.replayed = False

    # -- storage -------------------------------------------------------------------

    def stored(self) -> dict[str, Any]:
        """The visit as Home Assistant knows it, on top of the board's darts,
        for a restart in the middle of it."""
        return {
            "extras": [
                {
                    "dart": dict(extra.dart),
                    "position": extra.position,
                    "after": extra.after,
                }
                for extra in self.extras
            ],
            "fixes": [
                {
                    "place": place,
                    "reading": dict(fix.reading),
                    # None for a dart taken out of the visit, see remove.
                    "dart": None if fix.dart is None else dict(fix.dart),
                    "position": fix.position,
                }
                for place, fix in self.fixes.items()
            ],
            "hidden": [dict(dart) for dart in self.hidden],
            "readings": [dict(dart) for dart in self._readings],
            "replayed": self.replayed,
        }

    def restore(self, saved: object) -> None:
        """The visit as stored; what is missing or broken in it is left out, and
        then the visit ends with the first state of the board."""
        data = saved if isinstance(saved, dict) else {}
        self.hidden = stored_darts(data.get("hidden")) or []
        self._readings = stored_darts(data.get("readings")) or []
        self.replayed = data.get("replayed") is True
        extras, fixes = data.get("extras"), data.get("fixes")
        for extra in extras if isinstance(extras, list) else []:
            darts = (
                stored_darts([extra.get("dart")]) if isinstance(extra, dict) else None
            )
            if darts and type(extra.get("after")) is int:
                position = stored_position(extra.get("position"))
                self.extras.append(Extra(darts[0], position, extra["after"]))
        for fix in fixes if isinstance(fixes, list) else []:
            if not isinstance(fix, dict) or type(fix.get("place")) is not int:
                continue
            removed = "dart" in fix and fix["dart"] is None
            darts = stored_darts(
                [fix.get("reading"), *([] if removed else [fix.get("dart")])]
            )
            if darts:
                position = stored_position(fix.get("position"))
                dart = None if removed else darts[1]
                self.fixes[fix["place"]] = Fix(darts[0], dart, position)

    @property
    def pending(self) -> bool:
        """Whether the visit has darts or corrections of Home Assistant's."""
        return bool(self.extras or self.fixes)

    @property
    def board_count(self) -> int:
        """How many darts of the visit the board read, also those out of it."""
        return len(self._readings)

    def bot_darts(self) -> int:
        return sum(bool(extra.dart.get("bot")) for extra in self.extras)

    @staticmethod
    def _running_state(state: dict[str, Any]) -> bool:
        status = str(state.get("status", "")).lower()
        return state.get("running") is True and status not in LIFECYCLE_STATUSES

    def _places(self, board: list[dict[str, Any]]) -> list[int]:
        """Where the board's darts of the visit are, besides the hidden ones;
        a hidden reading stands for its first dart on the board."""
        budget = Counter(map(_key, self.hidden))
        places = []
        for place, dart in enumerate(board):
            if budget[_key(dart)]:
                budget[_key(dart)] -= 1
            else:
                places.append(place)
        return places

    def board_darts(self, state: dict[str, Any]) -> int:
        """Darts the board shows beyond those of an ended visit."""
        board = segments(state)
        if board is None or not self._running_state(state):
            return 0
        return len(self._places(board))

    def reread(self, state: dict[str, Any]) -> None:
        """A dart of an ended visit that the board reads as another bed now, such as one
        put right in Autodarts, stays hidden. By its new bed, it would be a new dart, and
        a dart of the visit in its old bed would be taken for it. More than one other bed
        at once are other darts, and so is one that is alone on the board."""
        board, before = segments(state) or [], self._board
        if len(before) < 2 or len(board) < len(before):
            return
        changed = [
            place
            for place, dart in enumerate(before)
            if _key(dart) != _key(board[place])
        ]
        if len(changed) != 1 or changed[0] in self._places(before):
            return
        (place,) = changed
        beds = [_key(dart) for dart in self.hidden]
        self.hidden[beds.index(_key(before[place]))] = board[place]
        # The same state comes here again: it reads no other dart anew then.
        before[place] = board[place]

    def next_dart(self, state: dict[str, Any]) -> dict[str, Any]:
        """The board with the first of its new darts alone."""
        return self.held(state, len(self._readings) + 1)

    def held(self, state: dict[str, Any], keep: int = 0) -> dict[str, Any]:
        """The board as it was before its new darts: only the hidden ones, and as
        many of the visit's as `keep` says."""
        places = set(self._places(segments(state) or [])[keep:])
        throws = [
            throw
            for place, throw in enumerate(state.get("throws", []))
            if place not in places
        ]
        return {**state, "numThrows": len(throws), "throws": throws}

    def apply(self, state: dict[str, Any], misses: str | None = None) -> dict[str, Any]:
        """The board's state with the visit as Home Assistant knows it. With
        misses, one of the HAND_ values, a dart the board reads anew that is the
        shadow of a hand stays out of the visit: a hand at the board pulls darts,
        and nobody throws."""
        board = segments(state)
        if board is None:
            return state
        running = self._running_state(state)
        if self._running and not running:
            # A stopped detection ends the visit, as it does on the board.
            self.extras = []
        self._running = running
        if not running:
            # The darts in the board belong to no visit: they stay as they are,
            # and the darts entered by hand follow them.
            self.hidden, self.fixes = list(board), {}
            self._board, self._readings = board, []
            self._pulling = False
            if not self.extras:
                self.sources = []
                return state
            playing = {**state, "running": True, "status": "Throw", "event": "Throw"}
            return self._effective(playing, [], state.get("throws", []))
        # Hidden darts that were pulled are gone for good.
        present = Counter(map(_key, board))
        hidden = []
        for dart in self.hidden:
            if present[_key(dart)]:
                present[_key(dart)] -= 1
                hidden.append(dart)
        self.hidden = hidden
        self._follow(state, board)
        places = self._places(board)
        visible = [board[place] for place in places]
        for place in range(len(self._readings), len(visible)):
            if self._shadow(place, visible, state["throws"][places[place]], misses):
                self.fixes[place] = Fix(visible[place], None, None)
        self._board, self._readings = board, visible
        self._watch_pull(state)
        self.fixes = {
            place: fix
            for place, fix in self.fixes.items()
            if place < len(visible) and visible[place] == fix.reading
        }
        throws = state.get("throws", [])
        return self._effective(state, [throws[place] for place in places])

    @staticmethod
    def _shadow(
        place: int,
        visible: list[dict[str, Any]],
        throw: dict[str, Any],
        misses: str | None,
    ) -> bool:
        """Whether the new dart at this place of the visit is the shadow of a hand."""
        if misses is None or (misses == HAND_BEFORE and place):
            return False
        if misses == HAND_GONE:
            return True
        return hit_key(visible[place]) == "MISS" and (
            misses == HAND_LEFT or _unplaced(throw)
        )

    @staticmethod
    def _pulls(state: dict[str, Any]) -> bool:
        """Whether the board waits for its darts to be pulled."""
        return str(state.get("status", "")).lower().startswith("takeout")

    def _watch_pull(self, state: dict[str, Any]) -> None:
        """Remember a takeout, for pulled and _follow."""
        pulling = self._pulls(state)
        self._pulls_hidden = pulling and (self._pulls_hidden or bool(self.hidden))
        self._pulling = pulling

    def by_hand(self) -> bool:
        """Whether the visit has darts entered by hand or taken back, none of them
        the bot's."""
        return bool(self.extras) and not self.bot_darts()

    def on_board(self) -> bool:
        """Whether a dart that the board shows belongs to the visit."""
        return any(
            place not in self.fixes or self.fixes[place].dart is not None
            for place in range(len(self._readings))
        )

    def lands(self, state: dict[str, Any], misses: str | None = None) -> bool:
        """Whether the board shows a new dart that is no shadow of a hand."""
        board = segments(state)
        if board is None or not self._running_state(state):
            return False
        places = self._places(board)
        visible = [board[place] for place in places]
        return any(
            not self._shadow(place, visible, state["throws"][places[place]], misses)
            for place in range(len(self._readings), len(visible))
        )

    def pulled(self, state: dict[str, Any]) -> bool:
        """Whether a takeout ends with this state that pulled the darts of a visit
        the board never saw. The darts of a visit taken back were pulled before, and
        those of an ended visit are none of this one."""
        return (
            self._pulling
            and not self._pulls_hidden
            and not self.replayed
            and not self.on_board()
            and self._running_state(state)
            and segments(state) == []
            and not self._pulls(state)
        )

    def before_new(self, state: dict[str, Any]) -> dict[str, Any]:
        """The board as it was before the darts this state adds."""
        throws = state["throws"][: len(self._board)]
        return {**state, "numThrows": len(throws), "throws": throws}

    def last_dart(self) -> int | None:
        """The place in the last visit of the dart the board read last, if it is
        still part of it."""
        source = ("board", len(self._readings) - 1)
        return self.sources.index(source) if source in self.sources else None

    def _follow(self, state: dict[str, Any], board: list[dict[str, Any]]) -> None:
        """Pulled or replaced darts end the visit, as they do for the training."""
        visible = [board[place] for place in self._places(board)]
        if len(visible) >= len(self._readings):
            return
        if not (visible or self.on_board() or self._pulling or is_takeout(state)):
            # The board starts afresh after a reset, and what it had read was out of
            # the visit: the darts entered by hand stay.
            self.fixes = {}
            for extra in self.extras:
                extra.after = 0
            return
        if not visible or is_takeout(state):
            # The darts still on the board are pulled next; they stay hidden.
            self.extras, self.fixes = [], {}
            self.hidden = list(board)
            self.replayed = False
        elif self.missed_takeout(state):
            self.extras, self.fixes = [], {}
            self.replayed = False
        else:
            self._fall_out(visible)

    def missed_takeout(self, state: dict[str, Any]) -> bool:
        """Whether the board shows the darts of the next visit without an empty board
        in between: fewer darts, and not only those of the visit before."""
        board = segments(state)
        if board is None or is_takeout(state):
            return False
        visible = [board[place] for place in self._places(board)]
        return len(visible) < len(self._readings) and bool(
            Counter(map(_key, visible)) - Counter(map(_key, self._readings))
        )

    def _fall_out(self, visible: list[dict[str, Any]]) -> None:
        """The darts behind one that fell out of the board move up, and keep their
        corrections and the darts entered by hand between them."""
        keys = list(map(_key, self._readings))
        stay: list[int] = []
        for key in map(_key, visible):
            behind = stay[-1] + 1 if stay else 0
            if key not in keys[behind:]:
                # The board has put them into another order.
                return
            stay.append(keys.index(key, behind))
        gone = [place for place in range(stay[-1]) if place not in stay]
        moved = {place: index for index, place in enumerate(stay)}
        self.fixes = {
            moved[place]: fix for place, fix in self.fixes.items() if place in moved
        }
        for extra in self.extras:
            extra.after -= sum(place < extra.after for place in gone)

    def _effective(
        self,
        state: dict[str, Any],
        raw: list[dict[str, Any]],
        hidden: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """The board's darts of the visit with the extras between them, after
        the hidden darts where they stay in the list."""
        throws: list[dict[str, Any]] = list(hidden or [])
        sources = [("hidden", place) for place in range(len(throws))]
        for place in range(len(raw) + 1):
            last = place == len(raw)
            for index, extra in enumerate(self.extras):
                if extra.after == place or (last and extra.after > place):
                    throws.append(self._throw(extra.dart, extra.position))
                    sources.append(("extra", index))
            if not last:
                fix = self.fixes.get(place)
                if fix is not None and fix.dart is None:
                    continue
                throws.append(self._fixed(raw[place], fix) if fix else raw[place])
                sources.append(("board", place))
        self.sources = sources
        return {**state, "numThrows": len(throws), "throws": throws}

    @staticmethod
    def _throw(
        dart: dict[str, Any], position: tuple[float, float] | None
    ) -> dict[str, Any]:
        """A dart of Home Assistant's, shaped like the board's darts."""
        throw: dict[str, Any] = {
            "segment": _segment(dart),
            **{flag: True for flag in DART_FLAGS if dart.get(flag)},
        }
        if position is not None:
            throw["coords"] = {"x": position[0], "y": position[1]}
        return throw

    @staticmethod
    def _fixed(raw: dict[str, Any], fix: Fix) -> dict[str, Any]:
        """A board dart in the bed it was corrected to, at the position the
        correction gives, if any."""
        throw = {key: value for key, value in raw.items() if key != "coords"}
        if fix.position is not None:
            throw["coords"] = {"x": fix.position[0], "y": fix.position[1]}
        assert fix.dart is not None  # _effective skips the removed darts.
        return {**throw, "segment": _segment(fix.dart), "corrected": True}

    # -- changes -------------------------------------------------------------------

    def add(
        self, dart: dict[str, Any], position: tuple[float, float] | None, flag: str
    ) -> None:
        """A dart entered by hand (manual) or thrown by the bot (bot)."""
        self.extras.append(Extra({**dart, flag: True}, position, len(self._readings)))

    def correct(
        self,
        place: int,
        dart: dict[str, Any],
        position: tuple[float, float] | None = None,
    ) -> None:
        """Put the dart at this place of the last visit into another bed, at
        the position given, or without one."""
        kind, index = self.sources[place]
        if kind == "extra":
            extra = self.extras[index]
            if _key(extra.dart) != _key(dart):
                manual = {"manual": True} if extra.dart.get("manual") else {}
                extra.dart = {**dart, **manual, "corrected": True}
                extra.position = position
            elif position is not None:
                # The same bed, now with the spot where the dart is.
                extra.position = position
            return
        reading = self._readings[index]
        if _key(reading) == _key(dart):
            # Back to what the board saw, where the board saw it.
            self.fixes.pop(index, None)
        else:
            self.fixes[index] = Fix(reading, dict(dart), position)

    def remove(self, place: int) -> None:
        """Take the dart at this place of the last visit out of it: a dart of
        Home Assistant's goes, and a board dart stays out while the board keeps
        its reading."""
        kind, index = self.sources[place]
        if kind == "extra":
            del self.extras[index]
        else:
            self.fixes[index] = Fix(self._readings[index], None, None)

    def only_removed(self) -> bool:
        """Whether the board shows darts and each of them is out of the visit,
        with nothing else in it: the board can start the visit afresh."""
        return (
            bool(self._readings)
            and not self.hidden
            and not self.extras
            and all(
                place in self.fixes and self.fixes[place].dart is None
                for place in range(len(self._readings))
            )
        )

    def end_visit(self) -> None:
        """The visit ends in Home Assistant; its darts on the board stay hidden."""
        # After a restart, they are known before the board has said anything.
        self.hidden = [*self.hidden, *self._readings]
        self._readings = []
        self.extras, self.fixes = [], {}
        self.replayed = False

    def replay(
        self, darts: list[dict[str, Any]], positions: list[tuple[float, float] | None]
    ) -> None:
        """The darts of an undone visit come back as the current visit."""
        self.extras = [
            Extra(dict(dart), position, len(self._readings))
            for dart, position in zip(darts, positions, strict=True)
        ]
        # What is out of the visit, such as the shadow of a hand, stays out of it.
        self.fixes = {
            place: fix for place, fix in self.fixes.items() if fix.dart is None
        }
        self.replayed = True
