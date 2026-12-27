"""Training games on the local board, for one player; drill_match.py lets several play.

Around the Clock, doubles, checkouts, Bob's 27, the 121 checkout ladder,
Catch 40, the JDC Challenge, the singles training and 99 darts at the treble 20.

Every game follows the darts of the current visit like the X01 game does, and
books a visit when the darts are pulled. A finished game stays on the card
until the next dart, which starts it again.
"""

from __future__ import annotations

import random
from abc import ABC, abstractmethod
from collections.abc import Iterable, Iterator
from datetime import datetime
from itertools import pairwise
from typing import Any

from .checkout import checkout, setup
from .doubles import aimed_at, double_of
from .doubles import hits as hits_double
from .facts import HITS, POINTS, Count, Fact, Worth, aim, finished
from .moments import stamp
from .scoring import BULL, DOUBLE, VISIT_DARTS, evaluate_visit, is_double, rate, score
from .training import hit_key

DRILLS = (
    "around_the_clock",
    "doubles",
    "checkout",
    "bobs_27",
    "checkout_121",
    "catch_40",
    "jdc_challenge",
    "singles",
    "treble_20",
)
RESULTS = 10
# The targets in order: 1 to 20, then the bull.
TARGETS = (*range(1, 21), BULL)
BOBS_START = 27
CHECKOUT_VISITS = 3
# The scores from 2 to 170 that three darts cannot finish on a double.
BOGEY_NUMBERS = frozenset({159, 162, 163, 165, 166, 168, 169})
# Every score from 2 to 170 that three darts can finish on a double, listed:
# finding their routes at the import took up to half a second at every start
# of Home Assistant, longer on a Raspberry Pi.
CHECKOUT_SCORES = tuple(value for value in range(2, 171) if value not in BOGEY_NUMBERS)
# The 121 ladder climbs from 121 to 170; nine darts finish every one of them.
LADDER = tuple(range(121, 171))
# Catch 40: the checkouts 61 to 100, two visits each.
CATCH_TARGETS = tuple(range(61, 101))
CATCH_VISITS = 2
# The JDC Challenge: a Shanghai visit at every number from 10 to 15, one dart
# at every double and the bullseye, then a Shanghai visit at 15 to 20.
JDC_STEPS = (
    *(("shanghai", number) for number in range(10, 16)),
    *(("double", number) for number in TARGETS),
    *(("shanghai", number) for number in range(15, 21)),
)
JDC_PARTS = (6, 27)
JDC_SHANGHAI = 100
JDC_DOUBLE = 50
JDC_BULL = 100
# 99 darts at the treble 20, in visits of three.
TREBLE_VISITS = 33


def _count(value: object, default: int = 0) -> int:
    return value if type(value) is int and value >= 0 else default


def _double_attempts(start: int, darts: list[dict[str, Any]]) -> list[tuple[str, bool]]:
    """Darts of a checkout visit thrown at a double, and whether they hit it:
    those at a score one double finishes, up to a bust or the finish."""
    attempts: list[tuple[str, bool]] = []
    running = start
    for dart in darts[: evaluate_visit(start, darts, DOUBLE)[2]]:
        if double := aimed_at(running):
            attempts.append((double, hits_double(dart, double)))
        running -= score(dart)
    return attempts


def _done(target: str | None, hits: int, at: int | None = None) -> Fact:
    """The game goes on to its next target after so many hits of this one: with a dart,
    or once the visit at it is over."""
    return Fact("target_done", {"target": target, "hits": hits}, at)


def _way(start: int, darts: list[dict[str, Any]], index: int) -> str | None:
    """The first bed of the checkout or the setup that the cards show before the dart
    at this index of a visit from `start`."""
    remaining, outcome, _ = evaluate_visit(start, darts[:index], DOUBLE)
    if outcome:
        return None
    left = VISIT_DARTS - index
    plan = None if (route := checkout(remaining, left)) else setup(remaining, left)
    return next(iter(plan.route if plan else route), None)


def _attempt(
    start: int, darts: list[dict[str, Any]], goal: int, before: int, last: bool
) -> Count:
    """A visit of an attempt at a finish: `before` are the darts of the attempt before
    it, and with `last` the attempt is over after it, finished or not."""
    _, outcome, counted = evaluate_visit(start, darts, DOUBLE)
    won = outcome == "won"
    effects = []
    if won or last:
        details = {"goal": goal, "success": won, "darts": before + counted}
        effects.append(Fact("checkout_attempt", details, counted if won else None))
    full = VISIT_DARTS if len(darts) >= VISIT_DARTS else None
    return Count(
        done=counted if outcome else full,
        bust=outcome == "bust",
        effects=tuple(effects),
    )


def _results(saved: object) -> list[dict[str, Any]]:
    return [
        dict(result)
        for result in (saved if isinstance(saved, list) else [])
        if isinstance(result, dict) and isinstance(result.get("ended"), str)
    ][:RESULTS]


class Drill(ABC):
    """One training game, restarted by the first dart after it ended."""

    kind = ""
    # How many steps the game has; None for one that never ends.
    steps: int | None = None
    # The steps that are done.
    index = 0
    # What a visit is worth, see facts.Worth.
    unit = POINTS

    def __init__(self) -> None:
        self.results: list[dict[str, Any]] = []
        self.finished = False
        self._visit: list[dict[str, Any]] = []
        self._skip = 0
        self._announced = False
        self.reset()

    def reset(self, on_board: int = 0) -> None:
        """Start again; darts already on the board do not count."""
        self.finished = False
        self._skip = on_board
        self._announced = False

    @property
    def on_board(self) -> int:
        """Darts of the visit that were on the board when the drill began."""
        return self._skip

    @on_board.setter
    def on_board(self, darts: int) -> None:
        self._skip = darts

    def _thrown(self) -> list[dict[str, Any]]:
        return self._visit[self._skip : VISIT_DARTS]

    def _record(self, result: dict[str, Any], now: datetime) -> None:
        self.results.insert(0, {**result, "ended": stamp(now)})
        del self.results[RESULTS:]

    def _values(self, key: str) -> list[int]:
        """A number of each of the last results, for the best of them. The best
        ever is a personal best, see PersonalRecords.best_of."""
        numbers = (result.get(key) for result in self.results)
        return [number for number in numbers if type(number) is int]

    def track(self, visit: list[dict[str, Any]]) -> list[tuple[str, dict[str, Any]]]:
        self._visit = list(visit)
        self._skip = min(self._skip, len(self._visit))
        if self.finished and self._thrown():
            self.reset()
        return self._announce()

    def _announce(self) -> list[tuple[str, dict[str, Any]]]:
        return []

    def double_attempts(self) -> list[tuple[str, bool]]:
        """Darts of the visit thrown at a double, and whether they hit it."""
        return []

    def number_attempts(self) -> tuple[int, int]:
        """The darts of the visit thrown at any bed of a number, and those that hit
        it, for the form of the player, see coach."""
        return 0, 0

    def scoring_attempts(self) -> tuple[int, int]:
        """The darts of the visit thrown for points alone, as those of an X01 leg
        above the highest finish, and what they scored, for the form of the player."""
        return 0, 0

    def count(self, ended: bool) -> Count:
        """What the game makes of the darts of the visit, for its facts, see facts.py;
        with `ended`, as it counts them once they are pulled."""
        thrown = self._thrown()
        sums = [self._brings(thrown[:at]) for at in range(len(thrown) + 1)]
        full = len(thrown) >= VISIT_DARTS
        return Count(
            done=VISIT_DARTS if full else None,
            effects=tuple(self._effects(thrown, ended)),
            worth=Worth(self._worth(sums[-1], ended or full), self.unit),
            each=tuple(Worth(has - had, self.unit) for had, has in pairwise(sums)),
        )

    @abstractmethod
    def _brings(self, darts: list[dict[str, Any]]) -> int:
        """What the first darts of the visit bring in the game: its points, or the
        targets that they hit."""

    def _worth(self, brings: int, over: bool) -> int:
        """What the whole visit is worth, with `over` once no more can come."""
        return brings

    def _effects(self, darts: list[dict[str, Any]], ended: bool) -> Iterable[Fact]:
        """The targets that the visit completes: with a dart, or once it ended."""
        return ()

    @abstractmethod
    def aimed(self, index: int) -> str | None:
        """What the dart at this index of the visit was to hit before it landed, in
        the words of facts.aim."""

    def finish_visit(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        events = self._book(now) if not self.finished and self._thrown() else []
        self._visit, self._skip, self._announced = [], 0, False
        return events

    @abstractmethod
    def _book(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        """Count the darts of the visit; the events if it ends the game."""

    def restore(self, saved: dict[str, Any]) -> None:
        self.results = _results(saved.get("results"))
        self.finished = saved.get("finished") is True

    @property
    def done(self) -> float:
        """The share of the game that is done, with the darts on the board, see
        standing.py."""
        if self.finished:
            return 1
        return self._step() / self.steps if self.steps else 0

    def _step(self) -> float:
        """The steps that are done, of which a visit takes one: each dart is a part."""
        return self.index + self._thrown_share

    @property
    def _thrown_share(self) -> float:
        return len(self._thrown()) / VISIT_DARTS

    def stored(self) -> dict[str, Any]:
        return {"finished": self.finished, "results": [dict(r) for r in self.results]}

    def snapshot(self) -> dict[str, Any]:
        return {
            "drill": self.kind,
            "finished": self.finished,
            "visit": [hit_key(dart) for dart in self._thrown()],
            # A copy: Home Assistant keeps the attributes of every state it wrote.
            "results": [dict(result) for result in self.results],
        }


class TargetDrill(Drill):
    """Hit 1 to 20 and the bull in order: any bed, or only the doubles.

    Around the Clock names its targets by number, 1 to 20 and 25 for the bull,
    where the outer bull and the bullseye both count; the doubles training
    names the double, D1 to D20 and BULL for the bullseye.
    """

    steps = len(TARGETS)
    unit = HITS

    def __init__(self, kind: str) -> None:
        self.kind = kind
        self.doubles = kind == "doubles"
        self.index = 0
        self.darts = 0
        self.hits = 0
        super().__init__()

    def reset(self, on_board: int = 0) -> None:
        super().reset(on_board)
        self.index, self.darts, self.hits = 0, 0, 0

    def _hit(self, dart: dict[str, Any], number: int) -> bool:
        if dart["number"] != number or dart["multiplier"] == 0:
            return False
        return is_double(dart) if self.doubles else True

    def _progress(self, darts: int = VISIT_DARTS) -> tuple[int, int]:
        """Target index and counted darts after the darts of this visit, or the first
        ones of them."""
        index, thrown = self.index, self._thrown()[:darts]
        for count, dart in enumerate(thrown, 1):
            if index == len(TARGETS):
                break
            if self._hit(dart, TARGETS[index]):
                index += 1
                if index == len(TARGETS):
                    return index, count
        return index, len(thrown)

    def _name(self, index: int) -> str | None:
        """A target by its place: its number, or its double; None after the last one."""
        if index == len(TARGETS):
            return None
        target = TARGETS[index]
        return double_of(target) if self.doubles else str(target)

    def _effects(self, darts: list[dict[str, Any]], ended: bool) -> Iterator[Fact]:
        """Every target that a dart hits, and the end of the game with the last one."""
        done = self.index
        for at in range(1, len(darts) + 1):
            index, thrown = self._progress(at)
            if index > done:
                yield _done(aim(self._name(done)), 1, at)
                done = index
                if index == len(TARGETS):
                    hits = self.hits + index - self.index
                    result = self._summary(self.darts + thrown, hits)
                    yield Fact("drill_finished", finished(result), at)

    def _brings(self, darts: list[dict[str, Any]]) -> int:
        return self._progress(len(darts))[0] - self.index

    def count(self, ended: bool) -> Count:
        """The dart at the last target completes the visit, like the third one."""
        count = super().count(ended)
        index, darts = self._progress()
        return count._replace(done=darts) if index == len(TARGETS) else count

    def aimed(self, index: int) -> str | None:
        return aim(self._name(self._progress(index)[0]))

    def double_attempts(self) -> list[tuple[str, bool]]:
        if not self.doubles or self.finished:
            return []
        result: list[tuple[str, bool]] = []
        index = self.index
        for dart in self._thrown():
            if index == len(TARGETS):
                break
            double = double_of(TARGETS[index])
            hit = hits_double(dart, double)
            result.append((double, hit))
            index += int(hit)
        return result

    def number_attempts(self) -> tuple[int, int]:
        if self.doubles or self.finished:
            return 0, 0
        index, darts = self._progress()
        return darts, index - self.index

    def _summary(self, darts: int, hits: int) -> dict[str, Any]:
        return {
            "drill": self.kind,
            "darts": darts,
            "hits": hits,
            "hit_rate": rate(hits, darts),
        }

    def _announce(self) -> list[tuple[str, dict[str, Any]]]:
        index, darts = self._progress()
        if index < len(TARGETS) or self._announced:
            return []
        self._announced = True
        hits = self.hits + index - self.index
        return [("drill_finished", self._summary(self.darts + darts, hits))]

    def _book(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        index, darts = self._progress()
        self.hits += index - self.index
        self.darts += darts
        self.index = index
        if index == len(TARGETS):
            self.finished = True
            self._record(self._summary(self.darts, self.hits), now)
        return []

    def restore(self, saved: dict[str, Any]) -> None:
        super().restore(saved)
        self.index = min(_count(saved.get("index")), len(TARGETS))
        self.darts, self.hits = _count(saved.get("darts")), _count(saved.get("hits"))
        self.hits = min(self.hits, self.index)

    def stored(self) -> dict[str, Any]:
        return {
            **super().stored(),
            "index": self.index,
            "darts": self.darts,
            "hits": self.hits,
        }

    def _step(self) -> float:
        """A target is done with the dart that hits it."""
        return self._progress()[0]

    def snapshot(self) -> dict[str, Any]:
        index, darts = self._progress()
        hits = self.hits + index - self.index
        return {
            **super().snapshot(),
            "target": self._name(index),
            "progress": index,
            "targets": len(TARGETS),
            "darts": self.darts + darts,
            "hits": hits,
            "hit_rate": rate(hits, self.darts + darts),
            "best": min(self._values("darts"), default=None),
        }


class BobsDrill(Drill):
    """Bob's 27: one visit at each double; a visit without a hit costs its value.

    The game is lost as soon as the score drops to zero or below.
    """

    kind = "bobs_27"
    steps = len(TARGETS)

    def __init__(self) -> None:
        self.index = 0
        self.score = BOBS_START
        self.darts = 0
        self.hits = 0
        super().__init__()

    def reset(self, on_board: int = 0) -> None:
        super().reset(on_board)
        self.index, self.score, self.darts, self.hits = 0, BOBS_START, 0, 0

    def _value(self) -> int:
        return 50 if TARGETS[self.index] == BULL else 2 * TARGETS[self.index]

    def _hits(self, darts: list[dict[str, Any]]) -> int:
        target = TARGETS[self.index]
        return sum(dart["number"] == target and is_double(dart) for dart in darts)

    def _visit_hits(self) -> int:
        return self._hits(self._thrown())

    def _brings(self, darts: list[dict[str, Any]]) -> int:
        return self._hits(darts) * self._value()

    def _worth(self, brings: int, over: bool) -> int:
        """A visit without a hit costs the double."""
        return brings if brings or not over else -self._value()

    def double_attempts(self) -> list[tuple[str, bool]]:
        if self.finished:
            return []
        double = double_of(TARGETS[self.index])
        return [(double, hits_double(dart, double)) for dart in self._thrown()]

    def _effects(self, darts: list[dict[str, Any]], ended: bool) -> Iterator[Fact]:
        if ended:
            yield _done(self.aimed(0), self._visit_hits())

    def aimed(self, index: int) -> str | None:
        """The double of the visit."""
        return double_of(TARGETS[self.index])

    def _book(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        hits = self._visit_hits()
        self.score += hits * self._value() if hits else -self._value()
        self.hits += hits
        self.darts += len(self._thrown())
        lost = self.score <= 0
        if not lost and self.index < len(TARGETS) - 1:
            self.index += 1
            return []
        self.finished = True
        result = {
            "drill": self.kind,
            "score": self.score,
            "completed": not lost,
            "darts": self.darts,
            "hits": self.hits,
            "hit_rate": rate(self.hits, self.darts),
        }
        self._record(result, now)
        return [("drill_finished", result)]

    def restore(self, saved: dict[str, Any]) -> None:
        super().restore(saved)
        self.index = min(_count(saved.get("index")), len(TARGETS) - 1)
        score = saved.get("score")
        self.score = score if type(score) is int else BOBS_START
        self.darts, self.hits = _count(saved.get("darts")), _count(saved.get("hits"))

    def stored(self) -> dict[str, Any]:
        return {
            **super().stored(),
            "index": self.index,
            "score": self.score,
            "darts": self.darts,
            "hits": self.hits,
        }

    def snapshot(self) -> dict[str, Any]:
        hits = 0 if self.finished else self._visit_hits()
        target = TARGETS[self.index]
        return {
            **super().snapshot(),
            "target": None
            if self.finished
            else "BULL"
            if target == BULL
            else f"D{target}",
            "progress": self.index + (1 if self.finished else 0),
            "targets": len(TARGETS),
            "score": self.score + hits * self._value(),
            "darts": self.darts + (0 if self.finished else len(self._thrown())),
            "hits": self.hits + hits,
            "hit_rate": rate(
                self.hits + hits,
                self.darts + (0 if self.finished else len(self._thrown())),
            ),
            "best": max(self._values("score"), default=None),
        }


class CheckoutDrill(Drill):
    """A random finish from 2 to 170, checked out on a double in three visits.

    As in X01, a bust voids only its visit: the next visit starts from the
    score the bust left untouched.
    """

    kind = "checkout"
    scores = CHECKOUT_SCORES

    @staticmethod
    def finishes(low: int, high: int) -> tuple[int, ...]:
        """The finishes from low to high that three darts can reach."""
        return tuple(value for value in CHECKOUT_SCORES if low <= value <= high)

    def narrow(self, low: int, high: int) -> None:
        """Stay among the finishes from low to high from the next target on, as
        a step of a training plan asks."""
        self.scores = self.finishes(low, high)

    def __init__(self, rng: random.Random | None = None) -> None:
        self._rng = rng or random.Random()
        self.target = 0
        self.start = 0
        self.visits = 0
        self.attempt_darts = 0
        self.attempts = 0
        self.successes = 0
        super().__init__()

    def reset(self, on_board: int = 0) -> None:
        super().reset(on_board)
        self.attempts, self.successes = 0, 0
        self._next(None)

    def _choose(self, success: bool | None) -> int:
        """The target after an attempt, or the first one."""
        return self._rng.choice(self.scores)

    def _next(self, success: bool | None) -> None:
        self.target = self.start = self._choose(success)
        self.visits, self.attempt_darts = 0, 0

    def _attempt(self, result: dict[str, Any]) -> dict[str, Any]:
        """What the checkout_attempt event tells about the attempt."""
        return {
            **result,
            "attempts": self.attempts,
            "successes": self.successes,
            "rate": rate(self.successes, self.attempts),
        }

    def double_attempts(self) -> list[tuple[str, bool]]:
        return _double_attempts(self.start, self._thrown())

    def count(self, ended: bool) -> Count:
        thrown, darts = self._thrown(), self.attempt_darts
        last = ended and self.visits + 1 >= CHECKOUT_VISITS
        count = _attempt(self.start, thrown, self.target, darts, last)
        return count._replace(worth=Worth(self._brings(thrown)))

    def _brings(self, darts: list[dict[str, Any]]) -> int:
        """What the darts take off the score: nothing after a bust."""
        return self.start - evaluate_visit(self.start, darts, DOUBLE)[0]

    def aimed(self, index: int) -> str | None:
        return _way(self.start, self._thrown(), index)

    def _book(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        remaining, outcome, darts = evaluate_visit(self.start, self._thrown(), DOUBLE)
        self.visits += 1
        self.attempt_darts += darts
        if outcome != "won" and self.visits < CHECKOUT_VISITS:
            # After a bust, the remaining score is the one of the visit start.
            self.start = remaining
            return []
        success = outcome == "won"
        self.attempts += 1
        self.successes += success
        result = {
            "drill": self.kind,
            "target": self.target,
            "success": success,
            "darts": self.attempt_darts,
        }
        self._record(result, now)
        self._next(success)
        return [("checkout_attempt", self._attempt(result))]

    def restore(self, saved: dict[str, Any]) -> None:
        super().restore(saved)
        # A checkout drill never ends; every attempt books its own result.
        self.finished = False
        target, start = saved.get("target"), saved.get("start")
        if target in self.scores and type(start) is int and 0 < start <= target:
            self.target, self.start = target, start
            self.visits = min(_count(saved.get("visits")), CHECKOUT_VISITS - 1)
            self.attempt_darts = _count(saved.get("attempt_darts"))
        self.attempts = _count(saved.get("attempts"))
        self.successes = min(_count(saved.get("successes")), self.attempts)

    def stored(self) -> dict[str, Any]:
        return {
            **super().stored(),
            "target": self.target,
            "start": self.start,
            "visits": self.visits,
            "attempt_darts": self.attempt_darts,
            "attempts": self.attempts,
            "successes": self.successes,
        }

    def snapshot(self) -> dict[str, Any]:
        remaining, outcome, _ = evaluate_visit(self.start, self._thrown(), DOUBLE)
        thrown = len(self._thrown())
        finished = [
            result["target"]
            for result in self.results
            if result.get("success") is True and type(result.get("target")) is int
        ]
        return {
            **super().snapshot(),
            "target": str(self.target),
            **_finish(remaining, outcome, thrown, self.visits, CHECKOUT_VISITS),
            # The highest finish checked out in the last results, see _values.
            "best": max(finished, default=None),
            "attempts": self.attempts,
            "successes": self.successes,
            "rate": rate(self.successes, self.attempts),
        }


def _finish(
    remaining: int, outcome: str | None, thrown: int, visits: int, limit: int
) -> dict[str, Any]:
    """The remaining score, route and visit of a checkout attempt; where the
    darts left cannot finish, the setup for the next visit."""
    over = outcome == "bust" or thrown >= VISIT_DARTS
    if outcome == "won" or (over and visits + 1 >= limit):
        # A finish, or the end of the last visit, ends the attempt: the next
        # target follows when the darts are pulled.
        left = 0
    elif over:
        # The next visit starts with three darts; a bust left the score as it was.
        left = VISIT_DARTS
    else:
        left = VISIT_DARTS - thrown
    route = checkout(remaining, left)
    plan = None if route else setup(remaining, left)
    return {
        "remaining": remaining,
        "checkout": " ".join(route) or None,
        "setup": {"route": " ".join(plan.route), "leave": plan.leave} if plan else None,
        "bust": outcome == "bust",
        "won": outcome == "won",
        "attempt_visit": visits + 1,
        "attempt_visits": limit,
    }


class LadderDrill(CheckoutDrill):
    """121: nine darts to check out, starting at 121.

    A finish climbs to the next score, a miss steps one down, never below 121;
    170 is the top. Nine darts finish every score of the ladder, also the ones
    one visit cannot finish, such as 159.
    """

    kind = "checkout_121"
    scores = LADDER

    def _choose(self, success: bool | None) -> int:
        if success is None:
            return LADDER[0]
        step = LADDER.index(self.target) + (1 if success else -1)
        return LADDER[min(max(step, 0), len(LADDER) - 1)]

    def _attempt(self, result: dict[str, Any]) -> dict[str, Any]:
        return {**super()._attempt(result), "next": self.target}


def catch_points(darts: int, target: int) -> int:
    """Catch 40 points for checking the target out in this many darts: 3 in
    two darts, and in three where no two darts can finish it, as at 99; 2 in
    three darts, 1 in four to six."""
    if darts <= 2 or (darts == VISIT_DARTS and not checkout(target, 2)):
        return 3
    return 2 if darts == VISIT_DARTS else 1


class CatchDrill(Drill):
    """Catch 40: check out 61 to 100 in turn, with two visits each.

    Two darts score 3 points, three darts 2 (3 at 99, which no two darts
    finish) and four to six darts 1. As in X01, a bust voids only its visit:
    the second visit starts from the score before it, and its finish scores 1.
    """

    kind = "catch_40"
    steps = len(CATCH_TARGETS)

    def __init__(self) -> None:
        self.index = 0
        self.start = CATCH_TARGETS[0]
        self.visits = 0
        self.target_darts = 0
        self.score = 0
        self.checkouts = 0
        self.darts = 0
        super().__init__()

    def reset(self, on_board: int = 0) -> None:
        super().reset(on_board)
        self.score, self.checkouts, self.darts = 0, 0, 0
        self._target(0)

    def _target(self, index: int) -> None:
        self.index = index
        self.start = CATCH_TARGETS[min(index, len(CATCH_TARGETS) - 1)]
        self.visits, self.target_darts = 0, 0

    def double_attempts(self) -> list[tuple[str, bool]]:
        return [] if self.finished else _double_attempts(self.start, self._thrown())

    def count(self, ended: bool) -> Count:
        """An attempt at every target; the darts are those that its points count."""
        thrown = self._thrown()
        last = ended and self.visits + 1 >= CATCH_VISITS
        goal = CATCH_TARGETS[self.index]
        count = _attempt(self.start, thrown, goal, self.target_darts, last)
        return count._replace(worth=Worth(self._brings(thrown)))

    def _brings(self, darts: list[dict[str, Any]]) -> int:
        """What the darts take off the score: nothing after a bust."""
        return self.start - evaluate_visit(self.start, darts, DOUBLE)[0]

    def aimed(self, index: int) -> str | None:
        return _way(self.start, self._thrown(), index)

    def _book(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        remaining, outcome, darts = evaluate_visit(self.start, self._thrown(), DOUBLE)
        self.visits += 1
        # A visit without the finish takes its three darts, also after a bust or
        # when the board missed one that bounced out: the next one is the fourth.
        self.target_darts += darts if outcome == "won" else VISIT_DARTS
        self.darts += darts
        if outcome != "won" and self.visits < CATCH_VISITS:
            self.start = remaining
            return []
        if outcome == "won":
            self.score += catch_points(self.target_darts, CATCH_TARGETS[self.index])
            self.checkouts += 1
        if self.index < len(CATCH_TARGETS) - 1:
            self._target(self.index + 1)
            return []
        self.finished = True
        result = {
            "drill": self.kind,
            "score": self.score,
            "checkouts": self.checkouts,
            "darts": self.darts,
        }
        self._record(result, now)
        return [("drill_finished", result)]

    def restore(self, saved: dict[str, Any]) -> None:
        super().restore(saved)
        index = min(_count(saved.get("index")), len(CATCH_TARGETS) - 1)
        self._target(index)
        start = saved.get("start")
        if type(start) is int and 0 < start <= CATCH_TARGETS[index]:
            self.start = start
            # The last target keeps both of its visits once the game is over.
            last = CATCH_VISITS - int(not self.finished)
            self.visits = min(_count(saved.get("visits")), last)
            self.target_darts = _count(saved.get("target_darts"))
        self.checkouts = min(_count(saved.get("checkouts")), index + 1)
        self.score = min(_count(saved.get("score")), 3 * self.checkouts)
        self.darts = _count(saved.get("darts"))

    def stored(self) -> dict[str, Any]:
        return {
            **super().stored(),
            "index": self.index,
            "start": self.start,
            "visits": self.visits,
            "target_darts": self.target_darts,
            "score": self.score,
            "checkouts": self.checkouts,
            "darts": self.darts,
        }

    def _step(self) -> float:
        """A target has a few visits, and is done at once with a finish."""
        _, outcome, _ = evaluate_visit(self.start, self._thrown(), DOUBLE)
        if outcome == "won":
            return self.index + 1
        visits = self.visits + (1 if outcome else self._thrown_share)
        return self.index + visits / CATCH_VISITS

    def snapshot(self) -> dict[str, Any]:
        common = {
            **super().snapshot(),
            "progress": self.index + int(self.finished),
            "targets": len(CATCH_TARGETS),
            "best": max(self._values("score"), default=None),
        }
        if self.finished:
            return {
                **common,
                "target": None,
                "score": self.score,
                "checkouts": self.checkouts,
                "darts": self.darts,
            }
        remaining, outcome, darts = evaluate_visit(self.start, self._thrown(), DOUBLE)
        won = outcome == "won"
        thrown = len(self._thrown())
        return {
            **common,
            "target": str(CATCH_TARGETS[self.index]),
            **_finish(remaining, outcome, thrown, self.visits, CATCH_VISITS),
            "score": self.score
            + (
                catch_points(self.target_darts + darts, CATCH_TARGETS[self.index])
                if won
                else 0
            ),
            "checkouts": self.checkouts + int(won),
            "darts": self.darts + darts,
        }


class JdcDrill(Drill):
    """The JDC Challenge of the Junior Darts Corporation: 57 darts in three parts.

    A Shanghai visit at every number from 10 to 15: each dart in a bed of the
    number scores its value, and a single, double and treble of it in the
    visit add 100. Then one dart at every double from 1 to 20, 50 points a
    hit, and one at the bullseye for 100. Then a Shanghai visit at every
    number from 15 to 20. The most points are 3,380.
    """

    kind = "jdc_challenge"
    steps = len(JDC_STEPS)

    def __init__(self) -> None:
        self.step = 0
        self.parts = [0, 0, 0]
        self.darts = 0
        super().__init__()

    def reset(self, on_board: int = 0) -> None:
        super().reset(on_board)
        self.step, self.parts, self.darts = 0, [0, 0, 0], 0

    @staticmethod
    def _part(step: int) -> int:
        return sum(step >= start for start in JDC_PARTS)

    def _doubles(
        self, darts: list[dict[str, Any]] | None = None
    ) -> list[tuple[int, str, bool]]:
        """Step, double and hit of every dart of the visit, or of these, in the doubles
        part; darts beyond the last double do not count."""
        step, result = self.step, []
        for dart in self._thrown() if darts is None else darts:
            if step == len(JDC_STEPS) or JDC_STEPS[step][0] != "double":
                break
            double = double_of(JDC_STEPS[step][1])
            result.append((step, double, hits_double(dart, double)))
            step += 1
        return result

    def _play(
        self, darts: list[dict[str, Any]] | None = None
    ) -> tuple[int, list[int], int]:
        """Step, points per part and counted darts after the darts of the visit, or
        after these.

        A Shanghai number takes the whole visit and is done when the visit is
        booked; a double takes one dart.
        """
        parts, thrown = list(self.parts), self._thrown() if darts is None else darts
        kind, number = JDC_STEPS[self.step]
        if kind == "shanghai":
            hits = [
                dart["multiplier"]
                for dart in thrown
                if dart["number"] == number and dart["multiplier"]
            ]
            bonus = JDC_SHANGHAI if {1, 2, 3} <= set(hits) else 0
            parts[self._part(self.step)] += number * sum(hits) + bonus
            return self.step, parts, len(thrown)
        doubles = self._doubles(thrown)
        for _, double, hit in doubles:
            parts[1] += (JDC_BULL if double == "BULL" else JDC_DOUBLE) * hit
        return self.step + len(doubles), parts, len(doubles)

    def _brings(self, darts: list[dict[str, Any]]) -> int:
        """The dart that completes a Shanghai brings its hundred as well."""
        return sum(self._play(darts)[1]) - sum(self.parts)

    def double_attempts(self) -> list[tuple[str, bool]]:
        if self.finished:
            return []
        return [(double, hit) for _, double, hit in self._doubles()]

    def _effects(self, darts: list[dict[str, Any]], ended: bool) -> Iterator[Fact]:
        """A double takes one dart, a Shanghai number the whole visit."""
        kind, number = JDC_STEPS[self.step]
        if kind == "double":
            for at, (_, double, hit) in enumerate(self._doubles(), 1):
                yield _done(double, int(hit), at)
        elif ended:
            hits = sum(
                dart["number"] == number and dart["multiplier"] > 0 for dart in darts
            )
            yield _done(str(number), hits)

    def aimed(self, index: int) -> str | None:
        kind, number = JDC_STEPS[self.step]
        if kind == "shanghai":
            return str(number)
        doubles = self._doubles()
        step = self.step + min(index, len(doubles))
        kind, number = JDC_STEPS[step]
        return double_of(number) if kind == "double" else None

    def _book(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        shanghai = JDC_STEPS[self.step][0] == "shanghai"
        step, self.parts, darts = self._play()
        self.darts += darts
        self.step = step + int(shanghai)
        if self.step < len(JDC_STEPS):
            return []
        self.finished = True
        result = {
            "drill": self.kind,
            "score": sum(self.parts),
            "parts": list(self.parts),
            "darts": self.darts,
        }
        self._record(result, now)
        return [("drill_finished", result)]

    def restore(self, saved: dict[str, Any]) -> None:
        super().restore(saved)
        last = len(JDC_STEPS) - int(not self.finished)
        self.step = min(_count(saved.get("step")), last)
        parts = saved.get("parts")
        if isinstance(parts, list) and len(parts) == len(self.parts):
            self.parts = [_count(part) for part in parts]
        self.darts = _count(saved.get("darts"))

    def stored(self) -> dict[str, Any]:
        return {
            **super().stored(),
            "step": self.step,
            "parts": list(self.parts),
            "darts": self.darts,
        }

    def _step(self) -> float:
        """A Shanghai number takes the whole visit, and a double one dart."""
        shanghai = JDC_STEPS[self.step][0] == "shanghai"
        return self._play()[0] + (self._thrown_share if shanghai else 0)

    def snapshot(self) -> dict[str, Any]:
        if self.finished:
            step, parts, darts = len(JDC_STEPS), list(self.parts), 0
        else:
            step, parts, darts = self._play()
        target = None
        if step < len(JDC_STEPS):
            kind, number = JDC_STEPS[step]
            target = str(number) if kind == "shanghai" else double_of(number)
        return {
            **super().snapshot(),
            "target": target,
            "part": self._part(min(step, len(JDC_STEPS) - 1)) + 1,
            "progress": step,
            "targets": len(JDC_STEPS),
            "score": sum(parts),
            "parts": parts,
            "darts": self.darts + darts,
            "best": max(self._values("score"), default=None),
        }


class SinglesDrill(Drill):
    """One visit at every number from 1 to 20 and the bull.

    Every dart in a bed of the number scores a point per mark: a single 1, a
    double 2 and a treble 3; at the bull, the outer bull 1 and the bullseye 2.
    """

    kind = "singles"
    steps = len(TARGETS)

    def __init__(self) -> None:
        self.index = 0
        self.score = 0
        self.darts = 0
        self.hits = 0
        super().__init__()

    def reset(self, on_board: int = 0) -> None:
        super().reset(on_board)
        self.index, self.score, self.darts, self.hits = 0, 0, 0, 0

    def _marks(self, darts: list[dict[str, Any]]) -> list[int]:
        """The points of the darts that hit the current number."""
        number = TARGETS[self.index]
        return [dart["multiplier"] for dart in darts if dart["number"] == number]

    def _scored(self) -> tuple[int, int]:
        """Points and hits of the visit at the current number."""
        hits = [points for points in self._marks(self._thrown()) if points]
        return sum(hits), len(hits)

    def _brings(self, darts: list[dict[str, Any]]) -> int:
        return sum(self._marks(darts))

    def number_attempts(self) -> tuple[int, int]:
        return (0, 0) if self.finished else (len(self._thrown()), self._scored()[1])

    def _effects(self, darts: list[dict[str, Any]], ended: bool) -> Iterator[Fact]:
        if ended:
            yield _done(self.aimed(0), self._scored()[1])

    def aimed(self, index: int) -> str | None:
        """The number of the visit."""
        return aim(str(TARGETS[self.index]))

    def _book(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        points, hits = self._scored()
        self.score += points
        self.hits += hits
        self.darts += len(self._thrown())
        if self.index < len(TARGETS) - 1:
            self.index += 1
            return []
        self.finished = True
        result = {
            "drill": self.kind,
            "score": self.score,
            "darts": self.darts,
            "hits": self.hits,
            "hit_rate": rate(self.hits, self.darts),
        }
        self._record(result, now)
        return [("drill_finished", result)]

    def restore(self, saved: dict[str, Any]) -> None:
        super().restore(saved)
        self.index = min(_count(saved.get("index")), len(TARGETS) - 1)
        self.darts = _count(saved.get("darts"))
        self.hits = min(_count(saved.get("hits")), self.darts)
        self.score = min(_count(saved.get("score")), 3 * self.hits)

    def stored(self) -> dict[str, Any]:
        return {
            **super().stored(),
            "index": self.index,
            "score": self.score,
            "darts": self.darts,
            "hits": self.hits,
        }

    def snapshot(self) -> dict[str, Any]:
        points, hits = (0, 0) if self.finished else self._scored()
        darts = self.darts + (0 if self.finished else len(self._thrown()))
        return {
            **super().snapshot(),
            "target": None if self.finished else str(TARGETS[self.index]),
            "progress": self.index + int(self.finished),
            "targets": len(TARGETS),
            "score": self.score + points,
            "darts": darts,
            "hits": self.hits + hits,
            "hit_rate": rate(self.hits + hits, darts),
            "best": max(self._values("score"), default=None),
        }


class TrebleDrill(Drill):
    """99 at treble 20: 33 visits at the treble 20, for points.

    Every dart counts what its bed is worth, as in the scoring of a leg, so the
    points per dart times three are the 3-dart average of somebody's scoring. A
    visit counts as one of the 33 also where the board missed a dart of it.
    """

    kind = "treble_20"
    steps = TREBLE_VISITS

    def __init__(self) -> None:
        self.index = 0
        self.score = 0
        self.darts = 0
        self.hits = 0
        super().__init__()

    def reset(self, on_board: int = 0) -> None:
        super().reset(on_board)
        self.index, self.score, self.darts, self.hits = 0, 0, 0, 0

    def _scored(self) -> tuple[int, int]:
        """The points of the visit and its trebles 20."""
        thrown = self._thrown()
        trebles = sum(hit_key(dart) == "T20" for dart in thrown)
        return sum(score(dart) for dart in thrown), trebles

    def _brings(self, darts: list[dict[str, Any]]) -> int:
        return sum(score(dart) for dart in darts)

    def scoring_attempts(self) -> tuple[int, int]:
        return (0, 0) if self.finished else (len(self._thrown()), self._scored()[0])

    def aimed(self, index: int) -> str | None:
        """Always the treble 20, so no visit completes a target."""
        return "T20"

    def _totals(self, points: int, darts: int, hits: int) -> dict[str, Any]:
        return {
            "score": points,
            "darts": darts,
            "hits": hits,
            "hit_rate": rate(hits, darts),
            "average": round(3 * points / darts, 2) if darts else None,
        }

    def _book(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        points, hits = self._scored()
        self.score += points
        self.hits += hits
        self.darts += len(self._thrown())
        self.index += 1
        if self.index < TREBLE_VISITS:
            return []
        self.finished = True
        result = {
            "drill": self.kind,
            **self._totals(self.score, self.darts, self.hits),
        }
        self._record(result, now)
        return [("drill_finished", result)]

    def restore(self, saved: dict[str, Any]) -> None:
        super().restore(saved)
        last = TREBLE_VISITS if self.finished else TREBLE_VISITS - 1
        self.index = min(_count(saved.get("index")), last)
        self.darts = min(_count(saved.get("darts")), VISIT_DARTS * self.index)
        self.hits = min(_count(saved.get("hits")), self.darts)
        self.score = min(_count(saved.get("score")), 60 * self.darts)

    def stored(self) -> dict[str, Any]:
        return {
            **super().stored(),
            "index": self.index,
            "score": self.score,
            "darts": self.darts,
            "hits": self.hits,
        }

    def snapshot(self) -> dict[str, Any]:
        points, hits = (0, 0) if self.finished else self._scored()
        darts = self.darts + (0 if self.finished else len(self._thrown()))
        return {
            **super().snapshot(),
            "target": None if self.finished else "T20",
            "progress": self.index,
            "targets": TREBLE_VISITS,
            **self._totals(self.score + points, darts, self.hits + hits),
            "best": max(self._values("score"), default=None),
        }


# The training games that need nothing to start with.
DRILL_RULES: dict[str, type[Drill]] = {
    "bobs_27": BobsDrill,
    "checkout_121": LadderDrill,
    "catch_40": CatchDrill,
    "jdc_challenge": JdcDrill,
    "singles": SinglesDrill,
    "treble_20": TrebleDrill,
}


def make_drill(kind: str, rng: random.Random | None = None) -> Drill:
    if kind == "checkout":
        return CheckoutDrill(rng)
    if kind in DRILL_RULES:
        return DRILL_RULES[kind]()
    return TargetDrill(kind)
