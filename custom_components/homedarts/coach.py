"""Whether a player gets better, and what to practise next.

A 3-dart average of a whole evening says little: a hundred darts at doubles pull it
down, however well they land. So the coach looks at four skills on their own, over
the days on which a player practised them:

- scoring: the points of an X01 visit that starts above 170, where every dart goes
  for points, and those of 99 at treble 20;
- numbers: the darts that hit their number, in Around the Clock and the singles
  training;
- doubles: the darts that hit the double they were thrown at, in every game;
- checkouts: the finishes of the checkout training and of the 121 checkout.

Each has a unit of its own, so all of them are put on one scale that players know:
the 3-dart average of somebody who throws like that. The bot has a scatter for every
average, see bot.SCATTER; LEVELS says what that scatter scores and hits. The skill
with the lowest level holds the player back most, and the plan weak_spot trains it.

The newer half of the days is compared with the older half. A few darts say little,
so better and worse mean more than chance would do: a change of more than one and a
half standard errors, which chance alone brings about one time in eight. All the
skills together make the overall level, each with the weight that its number of darts
gives it, and they show a change sooner than each of them alone.
"""

from __future__ import annotations

import math
from bisect import bisect_right
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from .plans import Plan, Step

SCORING, NUMBERS, DOUBLES, CHECKOUTS = "scoring", "numbers", "doubles", "checkouts"
SKILLS = (SCORING, NUMBERS, DOUBLES, CHECKOUTS)
# A visit that starts above the highest finish goes for points alone.
SCORING_ABOVE = 170
# The finishes of one difficulty, each from the first to the last score.
BANDS = ((2, 40), (41, 60), (61, 100), (101, 170))
# What a player with this 3-dart average does: the points of a visit at the treble 20,
# and in percent the darts that hit their number and their double, and the finishes of
# each band within three visits. Worked out with the scatter and the aim of the bot,
# 6,000 darts per bed and 30,000 finishes per band; the tests work the table out anew.
LEVELS = (
    (20, 35.5, 22.6, 3.4, 14.2, 13.2, 8.8, 3.1),
    (30, 41.7, 40.0, 7.2, 30.3, 30.2, 23.2, 10.2),
    (40, 49.6, 59.1, 12.8, 52.1, 53.6, 44.7, 24.8),
    (50, 59.0, 73.0, 18.4, 69.9, 71.5, 63.3, 43.2),
    (60, 69.4, 83.1, 24.1, 82.3, 83.5, 77.2, 61.3),
    (70, 80.1, 90.0, 29.6, 89.6, 90.4, 86.9, 75.6),
    (80, 91.2, 94.8, 35.3, 94.3, 95.2, 92.6, 85.1),
    (90, 102.4, 97.8, 41.4, 97.2, 97.8, 96.4, 92.3),
    (100, 112.7, 99.2, 47.4, 98.5, 98.8, 98.1, 96.2),
    (110, 124.2, 99.9, 54.9, 99.4, 99.6, 99.4, 98.6),
    (120, 135.4, 100.0, 63.2, 99.8, 99.9, 99.8, 99.6),
)
LOWEST, HIGHEST = LEVELS[0][0], LEVELS[-1][0]
# The tries of a day, stored as one list in this order: what was thrown and what it
# brought, in darts and points, or in finishes tried and made.
DAY_FIELDS = (
    "scoring_darts",
    "scoring_points",
    "number_darts",
    "number_hits",
    "double_darts",
    "double_hits",
    *(f"{part}_{high}" for _, high in BANDS for part in ("finishes", "finished")),
)
# The fields of every skill, the tries and what they brought in turn.
FIELDS = {
    SCORING: ("scoring_darts", "scoring_points"),
    NUMBERS: ("number_darts", "number_hits"),
    DOUBLES: ("double_darts", "double_hits"),
    CHECKOUTS: DAY_FIELDS[6:],
}
PLACE = {name: index for index, name in enumerate(DAY_FIELDS)}
# Days with practice that are kept, and how many of them make a half to compare: two
# weeks of four evenings are two halves of four, two months two halves of eight.
KEPT_DAYS = 60
HALF_DAYS = 8
# So many tries a half needs before it says anything: about ten minutes of each.
ENOUGH = {SCORING: 45, NUMBERS: 45, DOUBLES: 45, CHECKOUTS: 10}
# How far the points of a scoring dart lie from their mean, for their standard error,
# and how many standard errors a change needs to be one.
POINTS_SPREAD = 17
CERTAIN = 1.5
# Skills this close together are even: then the one not practised for longest is next.
EVEN = 4
# The skills that decide a leg: they come first while nothing is known about them.
DECIDING = (DOUBLES, CHECKOUTS)
WEAK_SPOT = "weak_spot"
# Why a skill comes next: it is behind the others.
WEAKEST = "weakest"
# A skill that got better stays better for weeks, as the halves move on with every day
# of practice: it is told again only after this time.
TOLD_AGAIN = timedelta(days=28)


def _day(value: object) -> bool:
    try:
        return isinstance(value, str) and bool(date.fromisoformat(value))
    except ValueError:
        return False


@dataclass
class PracticeDays:
    """What a player tried and hit on each of the last days with practice: the sums
    of DAY_FIELDS by day. A day's sums are replaced, never changed, so a copy for
    undo is a copy of the table alone."""

    days: dict[str, tuple[int, ...]] = field(default_factory=dict)
    # The day on which each skill was last told to be better, see news.
    told: dict[str, str] = field(default_factory=dict)
    # What the days say, worked out once until they change, see form.
    known: Form | None = field(default=None, repr=False, compare=False)

    @property
    def last(self) -> str:
        """The last day with practice, empty before the first."""
        return next(reversed(self.days), "")

    def add(self, day: date, tries: dict[str, int]) -> None:
        """Count the tries of a visit for its day."""
        if not any(tries.values()):
            return
        key = day.isoformat()
        sums = list(self.days.get(key, (0,) * len(DAY_FIELDS)))
        for name, count in tries.items():
            sums[PLACE[name]] += count
        self.days[key] = tuple(sums)
        self._trim()

    def join(self, other: PracticeDays) -> None:
        """Take over the days of another name or another board of the player."""
        for key, sums in other.days.items():
            mine = self.days.get(key, (0,) * len(DAY_FIELDS))
            self.days[key] = tuple(a + b for a, b in zip(mine, sums, strict=True))
        for skill, day in other.told.items():
            self.told[skill] = max(day, self.told.get(skill, ""))
        self._trim()

    def _trim(self) -> None:
        self.days = dict(sorted(self.days.items())[-KEPT_DAYS:])
        self.known = None

    def news(self, today: date) -> list[str]:
        """The skills that got better and were not told so lately. From now on, they
        are told."""
        quiet = (today - TOLD_AGAIN).isoformat()
        better = [
            name for name in form(self).better if self.told.get(name, "") <= quiet
        ]
        self.told.update(dict.fromkeys(better, today.isoformat()))
        return better

    def __deepcopy__(self, memo: dict[int, Any]) -> PracticeDays:
        return PracticeDays(dict(self.days), dict(self.told), self.known)

    def stored(self) -> dict[str, Any]:
        """The days, and beside them what was told, which an earlier version takes
        for no day and leaves out."""
        return {
            **{key: list(sums) for key, sums in self.days.items()},
            **({"told": dict(self.told)} if self.told else {}),
        }

    @classmethod
    def restored(cls, saved: object) -> PracticeDays:
        """The stored days; those that make no sense are left out, and sums that a
        later version added start at zero."""
        days = cls(
            {
                key: tuple([*sums, *[0] * len(DAY_FIELDS)][: len(DAY_FIELDS)])
                for key, sums in (saved.items() if isinstance(saved, dict) else ())
                if _day(key)
                and isinstance(sums, list)
                and all(type(value) is int and value >= 0 for value in sums)
            }
        )
        told = saved.get("told") if isinstance(saved, dict) else None
        days.told = {
            skill: day
            for skill, day in (told.items() if isinstance(told, dict) else ())
            if skill in SKILLS and _day(day)
        }
        days._trim()
        return days


def band_fields(target: int, success: bool) -> dict[str, int]:
    """A finish tried, for PracticeDays.add."""
    high = next(high for _, high in BANDS if target <= high)
    return {f"finishes_{high}": 1, f"finished_{high}": int(success)}


# -- one scale -----------------------------------------------------------------------


Column = Callable[[Sequence[float]], float]


def _place(index: int) -> Column:
    """A column of LEVELS by its place."""
    return lambda row: row[index]


def _at(level: float, column: Column) -> float:
    """What a level does, between two rows of LEVELS."""
    index = min(bisect_right([row[0] for row in LEVELS], level), len(LEVELS) - 1)
    low, high = LEVELS[index - 1], LEVELS[index]
    part = (level - low[0]) / (high[0] - low[0])
    return column(low) + (column(high) - column(low)) * part


def _level(value: float, column: Column) -> float:
    """The level that does this, at least the lowest and at most the highest."""
    low, high = float(LOWEST), float(HIGHEST)
    for _ in range(20):
        middle = (low + high) / 2
        if _at(middle, column) < value:
            low = middle
        else:
            high = middle
    return (low + high) / 2


@dataclass(frozen=True)
class Measure:
    """A skill over some days: how often it was tried, what it brought in its own
    unit, the points of a visit or a rate in percent, and the level that does so, with
    the standard error of the value and of the level."""

    tries: int
    value: float
    error: float
    level: float
    level_error: float


def _column(skill: str, sums: Sequence[int]) -> Column:
    """The column of LEVELS for a skill, of the finishes that were tried the mix."""
    if skill != CHECKOUTS:
        return _place(1 + SKILLS.index(skill))
    tried = sums[::2]
    return lambda row: (
        sum(count * row[4 + band] for band, count in enumerate(tried)) / sum(tried)
    )


def measure(skill: str, days: Sequence[tuple[int, ...]]) -> Measure | None:
    """A skill over these days, None without a try."""
    sums = [sum(day[PLACE[name]] for day in days) for name in FIELDS[skill]]
    tries, brought = sum(sums[::2]), sum(sums[1::2])
    if not tries:
        return None
    if skill == SCORING:
        value = 3 * brought / tries
        error = 3 * POINTS_SPREAD / math.sqrt(tries)
    else:
        value = 100 * brought / tries
        # With one hit and one miss more: no hit at all is no certainty either.
        rate = (brought + 1) / (tries + 2)
        error = 100 * math.sqrt(rate * (1 - rate) / tries)
    column = _column(skill, sums)
    level = _level(value, column)
    # How far the level moves with the value, around it.
    low, high = max(level - 5, LOWEST), min(level + 5, HIGHEST)
    slope = (_at(high, column) - _at(low, column)) / (high - low)
    return Measure(tries, value, error, level, error / slope)


def _changed(change: float, *errors: float) -> str:
    """Better or worse by more than chance would do, or about the same."""
    if abs(change) <= CERTAIN * math.hypot(*errors):
        return "steady"
    return "up" if change > 0 else "down"


def _overall(parts: Sequence[Measure]) -> tuple[float, float]:
    """The level of several skills together, each weighted by how sure it is."""
    weights = [1 / part.level_error**2 for part in parts]
    level = sum(
        part.level * weight for part, weight in zip(parts, weights, strict=True)
    )
    return level / sum(weights), 1 / math.sqrt(sum(weights))


# -- the form -----------------------------------------------------------------------


@dataclass(frozen=True)
class Skill:
    """A skill of a player: the newer half of the days on which it was practised, and
    the older half where both have enough tries to compare them."""

    name: str
    # Every day with a try, oldest first.
    days: tuple[tuple[int, ...], ...]
    now: Measure | None
    before: Measure | None
    # The last day with a try.
    last: str

    @property
    def known(self) -> bool:
        return self.now is not None and self.now.tries >= ENOUGH[self.name]

    @property
    def trend(self) -> str | None:
        """Better or worse than before, or about the same; None while nobody knows."""
        now, before = self.now, self.before
        if now is None or before is None:
            return None
        return _changed(now.value - before.value, now.error, before.error)


def _skill(name: str, days: PracticeDays) -> Skill:
    tried = [PLACE[key] for key in FIELDS[name][::2]]
    practised = [
        (key, sums) for key, sums in days.days.items() if any(sums[i] for i in tried)
    ][-2 * HALF_DAYS :]
    sums = tuple(sums for _, sums in practised)
    half = len(sums) // 2
    before = measure(name, sums[:half]) if half else None
    now = measure(name, sums[half:]) if before else measure(name, sums)
    if before is None or now is None or min(before.tries, now.tries) < ENOUGH[name]:
        # Too few tries for two halves: all of them say where the player stands.
        before, now = None, measure(name, sums)
    return Skill(name, sums, now, before, practised[-1][0] if practised else "")


@dataclass(frozen=True)
class Form:
    """The four skills of a player, and the one to practise next: the weakest, or one
    that nothing is known about yet; none before the first dart that counts."""

    skills: dict[str, Skill]
    focus: str | None
    # Why: "weakest", "unknown", or "even" where no skill is behind the others.
    reason: str | None

    @property
    def _compared(self) -> list[tuple[Measure, Measure]]:
        return [
            (skill.before, skill.now)
            for skill in self.skills.values()
            if skill.before is not None and skill.now is not None
        ]

    @property
    def level(self) -> float | None:
        known = [
            skill.now
            for skill in self.skills.values()
            if skill.now is not None and skill.known
        ]
        return _overall(known)[0] if known else None

    @property
    def better(self) -> list[str]:
        """The skills that got better by more than chance would do."""
        return [name for name, skill in self.skills.items() if skill.trend == "up"]

    def change(self) -> tuple[float, float, str] | None:
        """The level of the older half and of the newer one, and what changed, over
        the skills that both halves know."""
        if not (compared := self._compared):
            return None
        before, before_error = _overall([before for before, _ in compared])
        now, now_error = _overall([now for _, now in compared])
        return before, now, _changed(now - before, before_error, now_error)

    def weakest_finishes(self) -> tuple[int, int]:
        """The finishes from the first to the last score that the player makes least,
        against what the level of the checkouts makes; the common ones from 41 to 100
        without enough tries."""
        skill = self.skills[CHECKOUTS]
        gaps: list[tuple[float, int, int]] = []
        for band, (low, high) in enumerate(BANDS):
            tried, made = (
                sum(day[PLACE[f"{part}_{high}"]] for day in skill.days)
                for part in ("finishes", "finished")
            )
            if tried >= ENOUGH[CHECKOUTS] / 2 and skill.now is not None:
                gap = 100 * made / tried - _at(skill.now.level, _place(4 + band))
                gaps.append((gap, low, high))
        if not gaps:
            return 41, 100
        _, low, high = min(gaps)
        return low, high

    def plan(self) -> Plan:
        """The plan weak_spot: about a quarter of an hour for the focus, and without
        one a little of everything, which tells where the player stands."""
        low, high = self.weakest_finishes()
        steps: dict[str | None, tuple[Step, ...]] = {
            SCORING: (Step("treble_20"),),
            NUMBERS: (Step("around_the_clock", darts=45), Step("singles")),
            DOUBLES: (Step("doubles", darts=60), Step("bobs_27")),
            CHECKOUTS: (
                Step("checkout", rounds=18, low=low, high=high),
                Step("checkout", rounds=12),
            ),
            None: (
                Step("around_the_clock", darts=45),
                Step("doubles", darts=45),
                Step("checkout", rounds=20),
            ),
        }
        return Plan(WEAK_SPOT, "Weak spot", steps[self.focus])

    def snapshot(self) -> dict[str, Any]:
        """The form for the sensor and the training card."""
        change = self.change()
        return {
            "level": None if self.level is None else round(self.level),
            "level_before": None if change is None else round(change[0]),
            "level_now": None if change is None else round(change[1]),
            "trend": None if change is None else change[2],
            "focus": self.focus,
            "reason": self.reason,
            "skills": [_shown(skill) for skill in self.skills.values()],
            "plan": [step.stored() for step in self.plan().steps],
        }


def _shown(skill: Skill) -> dict[str, Any]:
    now, before = skill.now, skill.before
    return {
        "skill": skill.name,
        "tries": now.tries if now else 0,
        # What it still takes until the skill has a level.
        "missing": max(ENOUGH[skill.name] - (now.tries if now else 0), 0),
        "value": round(now.value, 1) if now else None,
        "level": round(now.level) if now and skill.known else None,
        "before": round(before.value, 1) if before else None,
        "trend": skill.trend,
    }


def form(days: PracticeDays) -> Form:
    """The form of a player from the days of practice: worked out once per change of
    them, as every sensor and card asks for it."""
    if days.known is None:
        days.known = _form(days)
    return days.known


def _form(days: PracticeDays) -> Form:
    skills = {name: _skill(name, days) for name in SKILLS}
    levels = {
        name: skill.now.level
        for name, skill in skills.items()
        if skill.now is not None and skill.known
    }
    if not levels:
        return Form(skills, None, None)
    if unknown := [name for name in DECIDING if name not in levels]:
        return Form(skills, unknown[0], "unknown")
    weakest = min(levels, key=lambda name: levels[name])
    if max(levels.values()) - levels[weakest] >= EVEN:
        return Form(skills, weakest, WEAKEST)
    return Form(skills, min(levels, key=lambda name: skills[name].last), "even")
