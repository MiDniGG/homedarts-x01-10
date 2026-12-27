"""Training plans: several training games in a row, and a plan of the day.

A plan is a name and its steps in order. A step is a training game and what ends
it: the darts or the visits it may take, or the end of the game itself. Four
plans come with the integration, and own plans come from the options of a board
or with the action homedarts.start_plan. PlanRunner plays a plan on the practice
game: it starts the game of each step, counts its visits, and moves on once they
are over. It is stored with the games, so a plan goes on after a restart in the
middle of a step.

A plan ends in one of three ways, which plan_finished tells: it is finished, it
is stopped, or another game replaces the one on the board. A plan whose steps
were all skipped without a dart counts as stopped: nobody trained.

What a plan brought stays on the scoreboard until the next game, plan or dart, each
step against the best before it. A step with a limit is no whole game: it counts
against the most that its player brought in the same step, see Progress.steps_of.
A step that plays its game to the end counts against the best whole game of its player,
and where that is not known, against the record of the board. It goes with the evening:
once nobody has thrown for as long as that, or somebody begins another by hand.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import TYPE_CHECKING, Any, cast

from .drills import DRILLS, CheckoutDrill
from .errors import ActionRefused
from .evening import QUIET
from .moments import parse_moment, stamp
from .practice import PracticeGame
from .records import RECORDS, PersonalRecords

if TYPE_CHECKING:
    from .progress import Pending, Progress

# A board event: its type and its attributes.
Event = tuple[str, dict[str, Any]]

MAX_PLANS = 20
MAX_STEPS = 12
# The bests of a player stay for as many steps as all plans of a board have together.
STEPS_KEPT = MAX_PLANS * MAX_STEPS
MAX_NAME = 40
MAX_DARTS = 1000
MAX_ROUNDS = 300
# How much of the time between two visits counts as training: nobody pulls darts for longer.
PAUSE = timedelta(minutes=3)
# What plan_finished tells of how a plan ended.
FINISHED, STOPPED, REPLACED = "finished", "stopped", "replaced"
# A step without a limit plays until its game ends, which these never do.
ENDLESS = ("checkout", "checkout_121")
LOWEST_CHECKOUT, HIGHEST_CHECKOUT = 2, 170
WEEKDAYS = (
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
)
STEP_KEYS = frozenset(("drill", "darts", "rounds", "until", "options"))
PLAN_KEYS = frozenset(("key", "name", "steps", "weekdays"))
# What a step's game tells of its result, where it knows it.
RESULT_KEYS = (
    "hits",
    "hit_rate",
    "score",
    "completed",
    "checkouts",
    "successes",
    "attempts",
    "rate",
    "parts",
)
# What tells how good a step was, for the games that don't count points.
UNITS = {
    "around_the_clock": "hits",
    "doubles": "hits",
    "checkout": "successes",
    "checkout_121": "successes",
}
# A plan given by its steps alone.
UNNAMED = "Training plan"


def _limit(value: object, highest: int) -> int | None:
    return value if type(value) is int and 1 <= value <= highest else None


@dataclass(frozen=True)
class Step:
    """A training game of a plan and what ends it; without a limit, its end.
    The checkout training can stay among the finishes from low to high."""

    drill: str
    darts: int | None = None
    rounds: int | None = None
    low: int = LOWEST_CHECKOUT
    high: int = HIGHEST_CHECKOUT

    def over(self, darts: int, visits: int) -> bool:
        """Whether this many darts and visits reach the limit of the step."""
        return (self.darts is not None and darts >= self.darts) or (
            self.rounds is not None and visits >= self.rounds
        )

    @property
    def whole(self) -> bool:
        """Whether the step plays its game to the end."""
        return self.darts is None and self.rounds is None

    @property
    def key(self) -> str:
        """The step as the bests of a player keep it: its game and what limits it."""
        limit = f"{self.darts or 0}:{self.rounds or 0}"
        return f"{self.drill}:{limit}:{self.low}-{self.high}"

    def unit(self, stopped: bool) -> str:
        """What tells how good the step was: for a game of targets played to its
        end the darts, the fewer the better, else its hits, checkouts or points."""
        if self.whole and not stopped and not RECORDS[self.drill]:
            return "darts"
        return UNITS.get(self.drill, "score")

    def stored(self) -> dict[str, Any]:
        step: dict[str, Any] = {"drill": self.drill}
        if self.darts is not None:
            step["darts"] = self.darts
        if self.rounds is not None:
            step["rounds"] = self.rounds
        if (self.low, self.high) != (LOWEST_CHECKOUT, HIGHEST_CHECKOUT):
            step["options"] = {"low": self.low, "high": self.high}
        return step


@dataclass(frozen=True)
class Plan:
    """A plan by its key, for an own plan its name. An own plan can name the
    weekdays, 0 for Monday, on which it is the plan of the day."""

    key: str
    name: str
    steps: tuple[Step, ...]
    weekdays: tuple[int, ...] = ()

    def stored(self) -> dict[str, Any]:
        plan: dict[str, Any] = {
            "key": self.key,
            "name": self.name,
            "steps": [step.stored() for step in self.steps],
        }
        if self.weekdays:
            plan["weekdays"] = [WEEKDAYS[day] for day in self.weekdays]
        return plan


PRESETS = {
    plan.key: plan
    for plan in (
        Plan(
            "warm_up",
            "Warm-up 15 minutes",
            (
                Step("around_the_clock", darts=45),
                Step("singles", rounds=10),
                Step("doubles", darts=30),
            ),
        ),
        Plan(
            "doubles_day",
            "Doubles day",
            (
                Step("doubles", darts=60),
                Step("bobs_27"),
                Step("checkout", rounds=10, high=40),
            ),
        ),
        Plan(
            "checkout_day",
            "Checkout day",
            (
                Step("checkout", rounds=12, low=41, high=100),
                Step("catch_40", rounds=20),
                Step("checkout_121", rounds=12),
            ),
        ),
        Plan(
            "jdc_week",
            "JDC week",
            (
                Step("around_the_clock", darts=30),
                Step("jdc_challenge"),
                Step("catch_40", rounds=10),
            ),
        ),
    )
}
# The names of the plans that come with the integration, for the calendar.
PRESET_NAMES = {
    "de": {
        "warm_up": "Aufwärmen 15 Minuten",
        "doubles_day": "Doppel-Tag",
        "checkout_day": "Checkout-Tag",
        "jdc_week": "JDC-Woche",
        "weak_spot": "Schwachstelle",
    },
    "nl": {
        "warm_up": "Opwarmen 15 minuten",
        "doubles_day": "Dubbelsdag",
        "checkout_day": "Checkoutdag",
        "jdc_week": "JDC-week",
        "weak_spot": "Zwakke plek",
    },
    "fr": {
        "warm_up": "Échauffement 15 minutes",
        "doubles_day": "Journée des doubles",
        "checkout_day": "Journée des checkouts",
        "jdc_week": "Semaine JDC",
        "weak_spot": "Point faible",
    },
    "es": {
        "warm_up": "Calentamiento 15 minutos",
        "doubles_day": "Día de dobles",
        "checkout_day": "Día de checkouts",
        "jdc_week": "Semana JDC",
        "weak_spot": "Punto débil",
    },
}
# The plan of the day, from Monday to Sunday.
ROTATION = (
    "warm_up",
    "doubles_day",
    "checkout_day",
    "warm_up",
    "doubles_day",
    "jdc_week",
    "checkout_day",
)


def plan_name(key: str, name: str, language: str = "en") -> str:
    """The name of a plan in a language such as de or en-GB; an own plan keeps
    the name it was given, in the language it was given."""
    names = PRESET_NAMES.get(language.split("-")[0].lower(), {})
    return names.get(key, name)


def _checkout_range(options: object) -> tuple[int, int] | None:
    """The finishes a checkout training stays among, if the options make sense:
    the range holds at least one finish that three darts can reach."""
    if not isinstance(options, dict) or set(options) - {"low", "high"}:
        return None
    low = options.get("low", LOWEST_CHECKOUT)
    high = options.get("high", HIGHEST_CHECKOUT)
    if not (
        _limit(low, HIGHEST_CHECKOUT)
        and _limit(high, HIGHEST_CHECKOUT)
        and CheckoutDrill.finishes(low, high)
    ):
        return None
    return low, high


def _short(text: str) -> str:
    """What the user typed, cut short where it is long, for an error."""
    return text if len(text) <= MAX_NAME else f"{text[: MAX_NAME - 1]}…"


class PlanError(ValueError):
    """Why own plans are not valid, for the error of the options: its reason,
    one of the errors of the options, the plan and the step by their number
    from 1, the plan's name and the value at fault, where there are."""

    def __init__(self, reason: str, value: object = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.value = value
        self.plan = 0
        self.name = ""
        self.step = 0

    def placeholders(self) -> dict[str, str]:
        """What the text of the error fills in."""
        plan = f"{self.plan} ({_short(self.name)})" if self.name else str(self.plan)
        value = self.value if isinstance(self.value, str) else repr(self.value)
        return {
            "plan": plan,
            "step": str(self.step),
            "value": _short(value),
            "drills": ", ".join(DRILLS),
            "plans": str(MAX_PLANS),
        }


def read_step(raw: object) -> Step:
    """A step as written in YAML; PlanError tells why it is not valid. At most
    one of darts, rounds and until ends it; until: finished is the default,
    which a game that never ends cannot use."""
    if not isinstance(raw, dict) or set(raw) - STEP_KEYS:
        raise PlanError("step_fields")
    drill = raw.get("drill")
    # A step without its game says what a step has, not that None is no game.
    if drill is None:
        raise PlanError("step_fields")
    if drill not in DRILLS:
        raise PlanError("step_drill", drill)
    darts, rounds, until = raw.get("darts"), raw.get("rounds"), raw.get("until")
    if len([end for end in (darts, rounds, until) if end is not None]) > 1:
        raise PlanError("step_limits")
    if (
        (until is not None and until != "finished")
        or (darts is not None and _limit(darts, MAX_DARTS) is None)
        or (rounds is not None and _limit(rounds, MAX_ROUNDS) is None)
    ):
        raise PlanError("step_limit")
    if drill in ENDLESS and darts is None and rounds is None:
        raise PlanError("step_endless", drill)
    low, high = LOWEST_CHECKOUT, HIGHEST_CHECKOUT
    if (options := raw.get("options")) is not None:
        checkout = _checkout_range(options) if drill == "checkout" else None
        if checkout is None:
            raise PlanError("step_options")
        low, high = checkout
    return Step(drill, darts, rounds, low, high)


def parse_step(raw: object) -> Step | None:
    """A step as written in YAML, None if it is not valid."""
    try:
        return read_step(raw)
    except PlanError:
        return None


def read_plan(raw: object) -> Plan:
    """A plan as written in YAML or as stored; PlanError tells why it is not
    valid, and which of its steps."""
    if not isinstance(raw, dict) or set(raw) - PLAN_KEYS:
        raise PlanError("plan_fields")
    name, steps, days = raw.get("name"), raw.get("steps"), raw.get("weekdays", [])
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= MAX_NAME:
        raise PlanError("plan_name")
    if not isinstance(steps, list) or not 1 <= len(steps) <= MAX_STEPS:
        raise PlanError("plan_steps")
    parsed = []
    for number, step in enumerate(steps, 1):
        try:
            parsed.append(read_step(step))
        except PlanError as error:
            error.step = number
            raise
    if not isinstance(days, list):
        raise PlanError("plan_weekdays", days)
    if wrong := [day for day in days if day not in WEEKDAYS]:
        raise PlanError("plan_weekdays", wrong[0])
    key = raw.get("key", name.strip())
    if not isinstance(key, str):
        raise PlanError("plan_fields")
    return Plan(
        key,
        name.strip(),
        tuple(parsed),
        tuple(sorted({WEEKDAYS.index(day) for day in days})),
    )


def parse_plan(raw: object) -> Plan | None:
    """A plan as written in YAML or as stored, None if it is not valid."""
    try:
        return read_plan(raw)
    except PlanError:
        return None


def read_plans(raw: object) -> tuple[Plan, ...]:
    """The own plans of a board as written in its options; PlanError tells
    which plan is not valid or takes the name of another plan, and why."""
    if not isinstance(raw, list) or len(raw) > MAX_PLANS:
        raise PlanError("plans_list")
    plans = []
    taken = {key.casefold() for key in PRESETS}
    for number, item in enumerate(raw, 1):
        name = item.get("name") if isinstance(item, dict) else None
        try:
            if not isinstance(item, dict):
                raise PlanError("plan_fields")
            # The name is the key of an own plan, whatever else the YAML says.
            plan = read_plan(
                {key: value for key, value in item.items() if key != "key"}
            )
            if plan.key.casefold() in taken:
                raise PlanError("plan_name_taken", plan.name)
        except PlanError as error:
            error.plan = number
            error.name = name.strip() if isinstance(name, str) else ""
            raise
        taken.add(plan.key.casefold())
        plans.append(plan)
    return tuple(plans)


def own_stored(plans: tuple[Plan, ...]) -> list[dict[str, Any]]:
    """Own plans as the options keep them: by their name, which is their key."""
    return [
        {key: value for key, value in plan.stored().items() if key != "key"}
        for plan in plans
    ]


def own_plans(raw: object) -> tuple[Plan, ...] | None:
    """The own plans of a board as written in its options, None if one is not
    valid or takes the name of another plan."""
    try:
        return read_plans(raw)
    except PlanError:
        return None


def _stored_steps(saved: object) -> list[dict[str, Any]]:
    """The results of the steps as stored, without those that make no sense."""
    return [
        dict(result)
        for result in (saved if isinstance(saved, list) else [])
        if isinstance(result, dict)
        and type(result.get("darts")) is int
        and isinstance(result.get("skipped"), bool)
    ][:MAX_STEPS]


def _stored_result(saved: object) -> dict[str, Any] | None:
    """What the last plan brought as stored, None if it makes no sense."""
    if (
        not isinstance(saved, dict)
        or not all(isinstance(saved.get(key), str) for key in ("plan", "name"))
        or not isinstance(saved.get("player"), str | None)
        or not (steps := _stored_steps(saved.get("results")))
    ):
        return None
    return {**saved, "results": steps}


class PlanRunner:
    """The plan on the board, see the module. Its games are those of the
    practice game, for player 1 like every training game."""

    def __init__(
        self, today: date, records: PersonalRecords, progress: Progress
    ) -> None:
        self.records, self.progress = records, progress
        # The own plans of the board, from its options.
        self.custom: tuple[Plan, ...] = ()
        self.day = today
        self.plan: Plan | None = None
        self.index = 0
        # The darts and visits of the step being played.
        self.darts = 0
        self.visits = 0
        # A result per step played; the plan's results, in order.
        self.results: list[dict[str, Any]] = []
        self.started = ""
        # When the last visit was, and for how many seconds the plan has been played.
        self.last: datetime | None = None
        self.seconds = 0.0
        # The best whole game of the player before the last visit, where it is known, and
        # the record of the board before the step, which counts a game with its last dart.
        self.best: float | int | None = None
        self.record: float | int | None = None
        # Who plays the game of the step for the first time ever, by the name.
        self.first: str | None = None
        # What the last plan brought, until the next game, plan or dart.
        self.result: dict[str, Any] | None = None
        # The plans finished on one day, for the offer of the plan of the day.
        self.done_day = ""
        self.done: list[str] = []

    # -- which plan --------------------------------------------------------------

    def today(self) -> Plan:
        """The plan of the day: an own plan that names this weekday, or else the
        rotation of the plans that come with the integration."""
        return self.own_day() or PRESETS[ROTATION[self.day.weekday()]]

    def own_day(self) -> Plan | None:
        """The own plan that names this weekday, if there is one."""
        weekday = self.day.weekday()
        return next((plan for plan in self.custom if weekday in plan.weekdays), None)

    def is_done(self, key: str) -> bool:
        """Whether a plan was played to its end today."""
        return self.done_day == self.day.isoformat() and key in self.done

    def find(self, name: str) -> Plan | None:
        """A plan that comes with the integration by its key, or an own plan by
        its name in any case."""
        return PRESETS[name] if name in PRESETS else self.own(name)

    def own(self, name: str) -> Plan | None:
        """An own plan by its name in any case."""
        wanted = name.strip().casefold()
        return next(
            (plan for plan in self.custom if plan.key.casefold() == wanted), None
        )

    def choose(
        self, key: str | None, name: str | None, steps: list[Any] | None
    ) -> Plan:
        """The plan that start_plan asks for: given by its steps, by its key or
        name in either field, or with none of them the plan of the day."""
        if steps is not None:
            plan = parse_plan({"name": name or UNNAMED, "steps": steps})
            if plan is None:
                raise ActionRefused("invalid_plan")
            return plan
        key = key or name
        if key is None:
            return self.today()
        found = self.find(key)
        if found is None:
            raise ActionRefused("unknown_plan", plan=key)
        return found

    # -- playing -----------------------------------------------------------------

    @property
    def step(self) -> Step:
        """The step being played, while a plan is."""
        return cast(Plan, self.plan).steps[self.index]

    def start(self, plan: Plan, practice: PracticeGame, now: datetime) -> list[Event]:
        """Start a plan with its first step. One being played gives way."""
        events = self._end(practice, REPLACED, now, keep_game=True) if self.plan else []
        self.plan, self.index, self.results = plan, 0, []
        self.started, self.result = stamp(now), None
        self.last, self.seconds = now, 0.0
        self._begin(practice)
        return events

    def _begin(self, practice: PracticeGame) -> None:
        step = self.step
        self._narrow(practice, step.low, step.high)
        self.darts, self.visits = 0, 0
        self.first, self.record = None, self.records.best_of(step.drill, None)
        # For player 1, like every training game; the others keep their seats for
        # the next match.
        practice.play(step.drill, alone=True)

    @staticmethod
    def _narrow(practice: PracticeGame, low: int, high: int) -> None:
        cast(CheckoutDrill, practice.drills["checkout"]).narrow(low, high)

    def booked(
        self, practice: PracticeGame, pending: Pending, now: datetime
    ) -> list[Event]:
        """A visit was booked, with the moment before it; the step may be over."""
        darts = len(pending.booking.darts)
        if not darts:
            return []
        if self.plan is None:
            self.result = None
            return []
        if self.last is not None:
            passed = now.astimezone(UTC) - self.last.astimezone(UTC)
            self.seconds += min(max(passed, timedelta()), PAUSE).total_seconds()
        self.last, self.best = now, pending.best
        if not self.visits:
            self.first = practice.names[0] if pending.first else None
        self.darts += darts
        self.visits += 1
        step = self.step
        if practice.drills[step.drill].finished or step.over(self.darts, self.visits):
            return self._next(practice, now, skipped=False)
        return []

    def skip(self, practice: PracticeGame, now: datetime) -> list[Event]:
        """Leave the step being played for the next one."""
        return self._next(practice, now, skipped=True)

    def stop(self, practice: PracticeGame, now: datetime) -> list[Event]:
        """End the plan and the game on the board."""
        return self._end(practice, STOPPED, now)

    def follow(self, practice: PracticeGame, now: datetime) -> list[Event]:
        """A plan ends once another game takes the place of its step's, or no
        game does. What the last plan brought goes with the next game."""
        if self.plan is None:
            if practice.kind is not None or practice.drill:
                self.result = None
            return []
        if practice.drill == self.step.drill:
            return []
        reason = REPLACED if practice.kind is not None or practice.drill else STOPPED
        return self._end(practice, reason, now, keep_game=True)

    def _next(
        self, practice: PracticeGame, now: datetime, skipped: bool
    ) -> list[Event]:
        plan = cast(Plan, self.plan)
        result = self._result(practice, skipped=skipped)
        self.results.append(result)
        events: list[Event] = [
            (
                "plan_step_finished",
                {
                    **self._named(plan, practice),
                    "step": self.index + 1,
                    "steps": len(plan.steps),
                    **result,
                },
            )
        ]
        self.index += 1
        if self.index < len(plan.steps):
            self._begin(practice)
            return events
        return [*events, *self._end(practice, FINISHED, now)]

    def _result(
        self, practice: PracticeGame, *, skipped: bool = False, stopped: bool = False
    ) -> dict[str, Any]:
        """What a step brought, in the words of its game, and against the best."""
        drill = practice.drills[self.step.drill]
        told = (
            drill.results[0] if drill.finished and drill.results else drill.snapshot()
        )
        return {
            "drill": drill.kind,
            "darts": self.darts,
            "visits": self.visits,
            "finished": drill.finished,
            "skipped": skipped,
            "stopped": stopped,
            **{key: told[key] for key in RESULT_KEYS if key in told},
            **self._against_best(told, practice.names[0], skipped or stopped),
        }

    def _against_best(
        self, told: dict[str, Any], name: str, broken_off: bool
    ) -> dict[str, Any]:
        """The number that tells how good the step was, the best before it, if any,
        whether that is the record of the board, as none of the player is known, whether
        the step beat it, and whether the player has never played its game before. One
        that was broken off, or brought nothing, beats none and is none to beat."""
        step = self.step
        unit = step.unit(broken_off)
        value = told[unit]
        shown = {
            "unit": unit,
            "value": value,
            "best": None,
            "board_best": False,
            "new_best": False,
            "first": False,
        }
        if broken_off:
            return shown
        shown["first"] = bool(name) and name == self.first
        bests = self.progress.steps_of(name)
        best = self.best if step.whole else bests.get(step.key)
        if best is None and step.whole:
            best = self.record
            shown["board_best"] = best is not None
        shown["best"] = best
        if value <= 0:
            return shown
        fewer = unit == "darts"
        better = best is None or (value < best if fewer else value > best)
        if better and not step.whole:
            # The newest is the last one, for the limit of how many stay.
            bests.pop(step.key, None)
            bests[step.key] = value
            if len(bests) > STEPS_KEPT:
                del bests[next(iter(bests))]
        return {**shown, "new_best": better and best is not None}

    @staticmethod
    def _named(plan: Plan, practice: PracticeGame) -> dict[str, Any]:
        return {
            "plan": plan.key,
            "plan_name": plan.name,
            # As in the other events: who threw, and from which seat.
            "name": practice.names[0] or None,
            "player": 1,
        }

    def _end(
        self,
        practice: PracticeGame,
        reason: str,
        now: datetime,
        keep_game: bool = False,
    ) -> list[Event]:
        plan = cast(Plan, self.plan)
        results = list(self.results)
        if self.index < len(plan.steps) and self.darts:
            # The step being played counts with what it brought so far.
            results.append(self._result(practice, stopped=True))
        darts = sum(result["darts"] for result in results)
        if reason == FINISHED and not darts:
            reason = STOPPED
        event = {
            **self._named(plan, practice),
            "reason": reason,
            "completed": reason == FINISHED,
            "steps": len(plan.steps),
            "played": sum(not result["skipped"] for result in results),
            "darts": darts,
            "minutes": round(self.seconds / 60),
            "results": results,
            "started": self.started,
            "ended": stamp(now),
        }
        self.result = self._told(event) if reason != REPLACED and darts else None
        if reason == FINISHED:
            self._mark_done(plan, now.date())
        self._clear(practice)
        if not keep_game:
            practice.play(0)
        return [("plan_finished", event)]

    @staticmethod
    def _told(event: dict[str, Any]) -> dict[str, Any]:
        """What stays of a plan for the scoreboard."""
        kept = ("plan", "completed", "steps", "darts", "minutes", "results")
        return {
            **{key: event[key] for key in (*kept, "started", "ended")},
            "name": event["plan_name"],
            "player": event["name"],
        }

    def rename(self, name: str, new_name: str | None) -> None:
        """The player of the last plan has a new name, or none any more."""
        if (
            self.result
            and (self.result["player"] or "").casefold() == name.strip().casefold()
        ):
            self.result = {**self.result, "player": new_name}

    def result_ends(self) -> datetime | None:
        """When what the last plan brought goes, with the evening; None without any."""
        ended = parse_moment(self.result.get("ended")) if self.result else None
        return ended.astimezone(UTC) + QUIET if ended else None

    def _clear(self, practice: PracticeGame) -> None:
        self.plan, self.index, self.darts, self.visits = None, 0, 0, 0
        self.results, self.started = [], ""
        self._narrow(practice, LOWEST_CHECKOUT, HIGHEST_CHECKOUT)

    def _mark_done(self, plan: Plan, day: date) -> None:
        if self.done_day != day.isoformat():
            self.done_day, self.done = day.isoformat(), []
        if plan.key not in self.done:
            self.done.append(plan.key)

    # -- undo --------------------------------------------------------------------

    def checkpoint(self) -> dict[str, int]:
        """What a visit changes, to undo it. A visit that ended a step cannot be
        undone: the next game is on the board."""
        return {"darts": self.darts, "visits": self.visits}

    def rewind(self, checkpoint: dict[str, int]) -> None:
        self.darts, self.visits = checkpoint["darts"], checkpoint["visits"]

    # -- what shows and what stays -----------------------------------------------

    def snapshot(self) -> dict[str, Any] | None:
        """The plan being played, for the entities and the cards."""
        if self.plan is None:
            return None
        step = self.step
        return {
            "plan": self.plan.key,
            "name": self.plan.name,
            "step": self.index + 1,
            "steps": len(self.plan.steps),
            "drill": step.drill,
            "drills": [item.drill for item in self.plan.steps],
            "darts": self.darts,
            "visits": self.visits,
            "darts_limit": step.darts,
            "rounds_limit": step.rounds,
        }

    def offer(self) -> dict[str, Any]:
        """The plan of the day as the idle screen offers it."""
        plan = self.today()
        return {
            "plan": plan.key,
            "name": plan.name,
            "drills": [step.drill for step in plan.steps],
            "done": self.is_done(plan.key),
        }

    def stored(self) -> dict[str, Any]:
        return {
            "plan": self.plan.stored() if self.plan else None,
            "index": self.index,
            "darts": self.darts,
            "visits": self.visits,
            "results": [dict(result) for result in self.results],
            "started": self.started,
            "last": stamp(self.last) if self.last else None,
            "seconds": self.seconds,
            "first": self.first,
            "record": self.record,
            "result": self.result,
            "done_day": self.done_day,
            "done": list(self.done),
        }

    def restore(self, saved: object, practice: PracticeGame, now: datetime) -> None:
        """The plan as stored, with the game of its step on the board; anything
        else starts without a plan. A result whose evening is over is gone."""
        stored = saved if isinstance(saved, dict) else {}
        done, day = stored.get("done"), stored.get("done_day")
        if isinstance(done, list) and isinstance(day, str):
            self.done_day = day
            self.done = [key for key in done if isinstance(key, str)]
        self.result = _stored_result(stored.get("result"))
        if (ends := self.result_ends()) is None or ends <= now:
            self.result = None
        plan, index = parse_plan(stored.get("plan")), stored.get("index")
        if (
            plan is None
            or type(index) is not int
            or not 0 <= index < len(plan.steps)
            or practice.drill != plan.steps[index].drill
        ):
            return
        self.plan, self.index = plan, index
        self.darts = _limit(stored.get("darts"), MAX_DARTS * MAX_STEPS) or 0
        self.visits = _limit(stored.get("visits"), MAX_DARTS * MAX_STEPS) or 0
        self.results = _stored_steps(stored.get("results"))
        self.last = parse_moment(stored.get("last"))
        seconds, first = stored.get("seconds"), stored.get("first")
        self.seconds = float(seconds) if isinstance(seconds, int | float) else 0.0
        self.first = first if isinstance(first, str) else None
        record = stored.get("record")
        self.record = record if isinstance(record, int | float) else None
        started = stored.get("started")
        self.started = started if isinstance(started, str) else ""
        self._narrow(practice, self.step.low, self.step.high)
