"""Personal bests, the training streak in days and the daily goal in darts."""

from __future__ import annotations

import math
from datetime import date, datetime, timedelta
from typing import Any

from .facts import POINTS
from .practice import GAMES

# Record -> whether a higher value is better.
RECORDS: dict[str, bool] = {
    "highest_visit": True,
    "highest_checkout": True,
    **{f"fewest_darts_{game}": False for game in GAMES},
    "best_cricket_mpr": True,
    "around_the_clock": False,
    "doubles": False,
    "bobs_27": True,
    "checkout": True,
    "checkout_121": True,
    "catch_40": True,
    "jdc_challenge": True,
    "singles": True,
    "treble_20": True,
    "best_session_average": True,
}
# Training games whose score is the record.
SCORED_DRILLS = ("catch_40", "jdc_challenge", "singles", "treble_20")
# Training games that a player can play to their end, with a record for whoever did it best.
WHOLE_GAMES = ("around_the_clock", "bobs_27", "doubles", *SCORED_DRILLS)
# Training games whose highest finish checked out is the record.
FINISHED_DRILLS = ("checkout", "checkout_121")
# Records of a leg, which its winner holds; the others are those of a visit, of a
# training game or of a session.
LEG_RECORDS = frozenset(
    {
        "highest_checkout",
        "best_cricket_mpr",
        *(f"fewest_darts_{game}" for game in GAMES),
    }
)
# A session average needs this many darts to count as a record.
SESSION_DARTS = 30
DAILY_GOAL_MAX = 2000
# What the darts of a day change, which an undo brings back with the bests.
DAY = (
    "day",
    "darts_today",
    "before",
    "last_day",
    "streak",
    "best_streak",
    "goal_day",
)


def _day(value: object) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _iso(day: date | None) -> str | None:
    return day.isoformat() if day else None


def _count(value: object, high: int = 10**6) -> int:
    return value if type(value) is int and 0 <= value <= high else 0


def _value(value: object) -> float | int | None:
    """A record value: a finite number that is not negative."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def _key(name: str) -> str:
    """A name as the same player in any upper and lower case."""
    return name.strip().casefold()


def _name(value: object) -> str | None:
    return value if isinstance(value, str) and value else None


def points_counted(score: int, worth: dict[str, Any] | None) -> int | None:
    """The points of a visit for the highest one, given what the beds score and what the
    visit is worth in its game, see facts.Worth: all of them without a game, what an X01
    leg takes off, and none where a game counts marks, strokes or lives. A training game
    that gives more points than the beds has points of its own."""
    if worth is None:
        return score
    counts = worth["unit"] == POINTS and worth["value"] <= score
    return worth["value"] if counts else None


def whole_game(result: dict[str, Any]) -> tuple[str, float | int | None] | None:
    """The record that a training game played to its end counts for, with its value: none
    for Bob's 27 that was lost. None for a game without such a record."""
    drill = result.get("drill")
    if drill in ("around_the_clock", "doubles"):
        return str(drill), _value(result.get("darts"))
    if drill == "bobs_27":
        completed = result.get("completed") is True
        return "bobs_27", _value(result.get("score")) if completed else None
    return (str(drill), _value(result.get("score"))) if drill in SCORED_DRILLS else None


def better_of(
    record: str, one: float | int | None, other: float | int | None
) -> float | int | None:
    """The better of two values of a record, or the only one."""
    if one is None or other is None:
        return other if one is None else one
    return max(one, other) if RECORDS[record] else min(one, other)


class PersonalRecords:
    """The best values ever, darts per day, the streak and the daily goal.

    The first value of a record sets it quietly; beating it announces a
    personal best. Every detected dart counts for the day, in a session or not.
    """

    def __init__(self) -> None:
        self.bests: dict[str, dict[str, Any]] = {}
        # The last personal best that beat an earlier value.
        self.latest: dict[str, Any] | None = None
        self.streak = 0
        self.best_streak = 0
        self.last_day: date | None = None
        # Darts of `day`; another day starts from zero.
        self.day: date | None = None
        self.darts_today = 0
        # The last day, the streak and the longest one before that day: without its
        # darts, it was no training day.
        self.before: tuple[date | None, int, int] = (None, 0, 0)
        self.goal = 0
        # The day whose darts reach the goal now.
        self.goal_day: date | None = None
        # The last day that has heard of its goal, and that goal: a dart that falls out
        # or an undo takes the darts back, but not the announcement.
        self.told: tuple[date | None, int] = (None, 0)

    # -- storage ---------------------------------------------------------------

    def restore(self, saved: object) -> None:
        if not isinstance(saved, dict):
            return
        bests = saved.get("bests")
        self.bests = {}
        for record, best in (bests if isinstance(bests, dict) else {}).items():
            if record not in RECORDS or not isinstance(best, dict):
                continue
            value = _value(best.get("value"))
            if value is not None and isinstance(best.get("date"), str):
                self.bests[record] = {
                    "value": value,
                    "date": best["date"],
                    "name": _name(best.get("name")),
                }
        latest = saved.get("latest")
        self.latest = (
            {
                "record": latest["record"],
                "value": latest.get("value"),
                "previous": latest.get("previous"),
                "name": _name(latest.get("name")),
                "date": latest.get("date"),
            }
            if isinstance(latest, dict)
            and isinstance(latest.get("record"), str)
            and latest["record"] in RECORDS
            and isinstance(latest.get("date"), str)
            else None
        )
        self.streak = _count(saved.get("streak"))
        self.best_streak = max(_count(saved.get("best_streak")), self.streak)
        self.last_day = _day(saved.get("last_day"))
        self.day = _day(saved.get("day"))
        self.darts_today = _count(saved.get("darts_today"))
        self.before = self._restored_before(saved.get("before"))
        self.goal = _count(saved.get("goal"), DAILY_GOAL_MAX)
        self.goal_day = _day(saved.get("goal_day"))
        # Up to version 2.25, a day that reached its goal had heard of it.
        told = saved.get("told", [saved.get("goal_day"), self.goal])
        valid = isinstance(told, list) and len(told) == 2
        self.told = (_day(told[0]), _count(told[1])) if valid else (None, 0)

    def _restored_before(self, saved: object) -> tuple[date | None, int, int]:
        """As stored; up to version 2.25 nobody kept it, and a streak tells of the day
        before."""
        if isinstance(saved, list) and len(saved) == 3:
            return _day(saved[0]), _count(saved[1]), _count(saved[2])
        if self.day and self.streak > 1:
            yesterday = self.day - timedelta(days=1)
            return yesterday, self.streak - 1, self.best_streak
        return None, 0, self.best_streak

    def merge(self, other: PersonalRecords) -> None:
        """Take over the bests of another board that beat those of this one,
        and its longest streak; the streak, the darts of the day and the daily
        goal stay those of this board."""
        for record, best in other.bests.items():
            ours = self.bests.get(record)
            if ours is None or (
                best["value"] > ours["value"]
                if RECORDS[record]
                else best["value"] < ours["value"]
            ):
                self.bests[record] = dict(best)
        self.best_streak = max(self.best_streak, other.best_streak)
        last_day, streak, best_streak = self.before
        self.before = last_day, streak, max(best_streak, other.best_streak)

    def stored(self) -> dict[str, Any]:
        return {
            "bests": {record: dict(best) for record, best in self.bests.items()},
            "latest": dict(self.latest) if self.latest else None,
            "streak": self.streak,
            "best_streak": self.best_streak,
            "last_day": _iso(self.last_day),
            "day": _iso(self.day),
            "darts_today": self.darts_today,
            "before": [_iso(self.before[0]), *self.before[1:]],
            "goal": self.goal,
            "goal_day": _iso(self.goal_day),
            "told": [_iso(self.told[0]), self.told[1]],
        }

    def best_of(self, record: str, value: float | int | None) -> float | int | None:
        """The personal best of a record, or the value if that is better or the
        only one: a training game knows the best of its last results alone."""
        return better_of(record, self.bests.get(record, {}).get("value"), value)

    # -- counting --------------------------------------------------------------

    def set_goal(self, goal: int, today: date | None) -> None:
        """A goal that today's darts already reach counts as reached, quietly;
        a higher goal that they do not reach is still to be reached today."""
        self.goal = _count(goal, DAILY_GOAL_MAX)
        if self._reached(today):
            self._first_told(today)

    def _reached(self, today: date | None) -> bool:
        """Whether the darts of the day reach the goal, as they are now."""
        reached = bool(self.goal) and self._darts(today) >= self.goal
        if reached:
            self.goal_day = today
        elif self.goal_day == today:
            self.goal_day = None
        return reached

    def _first_told(self, today: date | None) -> bool:
        """Notes that the day has heard of the goal; whether it is the first time, or a
        higher goal than before."""
        day, goal = self.told
        if day == today and goal >= self.goal:
            return False
        self.told = today, self.goal
        return True

    def observe(
        self, kind: str, attributes: dict[str, Any], now: datetime
    ) -> list[tuple[str, dict[str, Any]]]:
        """The personal bests and the daily goal that an event brings."""
        events = self._dart(now.date()) if kind == "dart_detected" else []
        for record, value, name in self._candidates(kind, attributes):
            if (event := self._offer(record, value, name, now)) is not None:
                events.append(event)
        return events

    def beaten(self, kind: str, attributes: dict[str, Any]) -> list[dict[str, Any]]:
        """The personal bests that an event would bring, without counting it."""
        found = (
            self._better(record, value, name)
            for record, value, name in self._candidates(kind, attributes)
        )
        return [best for best in found if best and best["previous"] is not None]

    def _darts(self, today: date | None) -> int:
        return self.darts_today if self.day == today else 0

    def _dart(self, today: date) -> list[tuple[str, dict[str, Any]]]:
        self.darts_today = self._darts(today) + 1
        self.day = today
        if self.last_day != today:
            self.before = self.last_day, self.streak, self.best_streak
            yesterday = today - timedelta(days=1)
            self.streak = self.streak + 1 if self.last_day == yesterday else 1
            self.best_streak = max(self.best_streak, self.streak)
            self.last_day = today
        if self._reached(today) and self._first_told(today):
            return [
                (
                    "daily_goal_reached",
                    {
                        "goal": self.goal,
                        "darts": self.darts_today,
                        "streak": self.streak,
                    },
                )
            ]
        return []

    def take_back(self, today: date) -> None:
        """A dart of today was none: the board withdrew it, or the score of the visit
        came in its place."""
        if not self._darts(today):
            return
        self.darts_today -= 1
        if not self.darts_today:
            self.last_day, self.streak, self.best_streak = self.before
        self._reached(today)

    @staticmethod
    def _candidates(
        kind: str, attributes: dict[str, Any]
    ) -> list[tuple[str, float | int | None, str | None]]:
        value = attributes.get
        name = _name(value("name"))
        if kind == "visit_completed" and _count(value("darts")) <= 3:
            # Merged visits after a missed takeout are not one visit.
            return [("highest_visit", _value(value("score")), None)]
        # A team leg is no one player's: it sets no record of darts or marks.
        alone = value("team") is None
        if kind == "leg_won" and value("game") == "cricket":
            return [("best_cricket_mpr", _value(value("mpr")), name)] if alone else []
        if kind == "leg_won" and value("game") in GAMES:
            # Legs without double out finish more easily; they set no record,
            # nor do legs the round limit decided.
            if value("double_out") is not True or value("rounds") is not None:
                return []
            # A leg counts for the score it really started from.
            start = value("start") or value("game")
            records = [("highest_checkout", _value(value("checkout")), name)]
            if alone and start in GAMES:
                records.append((f"fewest_darts_{start}", _value(value("darts")), name))
            return records
        drill = value("drill")
        if kind == "drill_finished" and (found := whole_game(attributes)):
            return [(*found, None)]
        if kind == "checkout_attempt" and drill in FINISHED_DRILLS:
            success = value("success") is True
            return [(str(drill), _value(value("target")) if success else None, None)]
        if kind == "session_ended" and _count(value("darts")) >= SESSION_DARTS:
            return [("best_session_average", _value(value("average")), None)]
        return []

    def _better(
        self, record: str, value: float | int | None, name: str | None
    ) -> dict[str, Any] | None:
        """What to tell of a value that is the best so far, `previous` being None for
        the first one; None for any other."""
        if not value:
            return None
        best = self.bests.get(record, {"value": None, "name": None})
        previous = best["value"]
        if previous is not None and (
            value <= previous if RECORDS[record] else value >= previous
        ):
            return None
        return {
            "record": record,
            "value": value,
            "previous": previous,
            "name": name,
            # The records are those of the board: this may be somebody else.
            "previous_name": best["name"],
        }

    def _offer(
        self,
        record: str,
        value: float | int | None,
        name: str | None,
        now: datetime,
    ) -> tuple[str, dict[str, Any]] | None:
        best = self._better(record, value, name)
        if best is None:
            return None
        self.bests[record] = {"value": value, "date": now.isoformat(), "name": name}
        if best["previous"] is None:
            return None
        details = {key: best[key] for key in ("record", "value", "previous", "name")}
        self.latest = {**details, "date": now.isoformat()}
        return "personal_best", best

    # -- undo and deleted players ----------------------------------------------

    def checkpoint(self) -> dict[str, Any]:
        """The personal bests and the day before a visit counts, to undo it: the day has
        its darts already."""
        return {
            "bests": {record: dict(best) for record, best in self.bests.items()},
            "latest": dict(self.latest) if self.latest else None,
            **{name: getattr(self, name) for name in DAY},
        }

    def rewind(self, checkpoint: dict[str, Any]) -> None:
        """Back to the checkpoint, as when the undone visit never counted. Its darts
        are on the board again: they stay darts of the day, of the streak and of the
        daily goal. Those of the visits after it, which went first, don't."""
        for name, value in checkpoint.items():
            setattr(self, name, value)
        # The goal may be another one since.
        self._reached(self.day)

    def forget(self, name: str) -> None:
        """Remove a player's name from the records; the values stay."""
        self.rename(name, None)

    def rename(self, name: str, new_name: str | None) -> None:
        """The records of a player under a new name, or under none. A player
        renamed into another one holds the other one's records too, so they
        take the new spelling as well."""
        keys = {_key(name), _key(new_name or name)}
        for best in [*self.bests.values(), *([self.latest] if self.latest else [])]:
            if _key(best.get("name") or "") in keys:
                best["name"] = new_name

    # -- state -----------------------------------------------------------------

    def snapshot(self, today: date) -> dict[str, Any]:
        darts = self._darts(today)
        alive = self.last_day in (today, today - timedelta(days=1))
        return {
            "streak": self.streak if alive else 0,
            "best_streak": self.best_streak,
            "trained_today": self.last_day == today,
            "last_day": _iso(self.last_day),
            "darts_today": darts,
            "goal": self.goal,
            "goal_reached": bool(self.goal) and self.goal_day == today,
            "progress": min(round(darts * 100 / self.goal, 1), 100.0)
            if self.goal
            else None,
            "bests": {record: best["value"] for record, best in self.bests.items()},
            "latest": dict(self.latest) if self.latest else None,
        }
