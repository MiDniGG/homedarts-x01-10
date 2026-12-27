"""A computer opponent for X01 and the Cricket games.

The bot aims like a player: in X01 at the treble 20 to score, along the
checkout route when it can finish, and at the setup shot when it cannot; in
the Cricket games it closes numbers and scores where it pays, in Wild Mouse
also doubles, triples and three in a bed, and in Hidden Cricket it searches
for the numbers that do not show yet. Its darts land
with a Gaussian scatter in millimetres around the aim point. In X01, the
scatter of a level is calibrated so that the bot's 3-dart average in legs of
501 with double out matches the level; in the Cricket games, so that its marks
per round match those of a player with that average, a 24th of it. At
three in a bed of Wild Mouse, it throws with the scatter of level 40 at most.

Below level 20 it plays like somebody who has hardly ever thrown, and a wide scatter
alone doesn't look like that: many of its darts slip and land beside the board. Nobody
like that hits a double in a hundred darts, so a leg against it could go on for ever.
Therefore it does what people do with a child: after some visits in a row that bring it
no further, it takes a step closer to the board with each one, until it hits. The cards
say so while it stands there.
"""

from __future__ import annotations

import math
import random
from bisect import bisect_left
from collections.abc import Sequence
from typing import Any, NamedTuple

from .board import RADIUS_MM, aim_point, bed_name, segment_at, top_bed
from .checkout import (
    BEDS_BY_BULL,
    FINISH_ORDER,
    FINISHING_SCORE,
    TREBLES,
    checkout,
    setup,
)
from .cricket import (
    BED,
    BULL,
    CRICKET_NUMBERS,
    HIDDEN_CRICKET,
    MARKS_TO_CLOSE,
    WILD_MOUSE,
    WILD_MOUSE_TARGETS,
    by_value,
    play_visit,
    play_wild_mouse_visit,
    wild_mouse_bed,
    wild_mouse_order,
)
from .scoring import BULL_25_50, DOUBLE, MASTER, STRAIGHT, evaluate_visit

# 0 plays without the bot; otherwise the 3-dart average it plays, 5 to 120.
MIN_LEVEL = 5
MAX_LEVEL = 120
# From this level on, the darts only scatter; below it, some slip as well, and the bot
# steps closer where it gets nowhere.
STEADY = 20
# Seconds between the bot's darts, and before its visit ends.
DEFAULT_DELAY = 2.0
MAX_DELAY = 10.0
BOT_DARTS = 3

# The scatter (standard deviation per axis, in millimetres) that plays a
# level: measured with play_leg() over 600 to 1,500 legs of 501 with double
# out per scatter, in steps of 0.2 to 5 mm; between two levels it is
# interpolated. The tests check the averages it plays. The levels below 20 were
# measured together with the darts that slip, see SLIPS, and the steps closer.
SCATTER = (
    (5, 94.0),
    (8, 85.0),
    (10, 82.0),
    (15, 70.0),
    (20, 48.06),
    (25, 38.69),
    (30, 32.03),
    (35, 26.67),
    (40, 22.92),
    (45, 20.09),
    (50, 18.11),
    (55, 16.29),
    (60, 14.94),
    (65, 13.63),
    (70, 12.6),
    (75, 11.7),
    (80, 10.74),
    (85, 9.89),
    (90, 9.11),
    (95, 8.49),
    (100, 7.86),
    (105, 7.17),
    (110, 6.62),
    (115, 6.03),
    (120, 5.55),
)
# In the Cricket games, a level plays the marks per round (MPR) of a player
# with that 3-dart average: a 24th of it, 2.5 at 60 and 5 at 120, a common
# rule of thumb. The scatter was measured with play_cricket_leg() over 6,000
# legs per scatter, the bot against a player who never scores, and is
# interpolated between two levels. The tests check the MPR it plays. Below level 15,
# the steps closer bring it a little more than that.
AVERAGE_PER_MPR = 24
CRICKET_SCATTER = (
    (5, 112.0),
    (8, 110.0),
    (10, 108.0),
    (15, 103.0),
    (20, 97.06),
    (25, 71.21),
    (30, 50.78),
    (35, 36.79),
    (40, 29.42),
    (45, 24.99),
    (50, 22.0),
    (55, 19.79),
    (60, 18.15),
    (65, 16.7),
    (70, 15.49),
    (75, 14.5),
    (80, 13.64),
    (85, 12.74),
    (90, 12.08),
    (95, 11.4),
    (100, 10.71),
    (105, 10.12),
    (110, 9.51),
    (115, 8.99),
    (120, 8.51),
)
# Three in a bed of Wild Mouse asks for the three darts of a visit in one bed,
# which the scatter of a low level almost never throws: with it, a leg of Wild
# Mouse took level 20 a median of 556 visits, against 84 without three in a
# bed. From level 40 on, the target costs a leg only a few visits, so a dart at
# three in a bed lands with the scatter of level 40 at most. That was measured
# with play_wild_mouse_leg() over 1,000 legs per level, and the tests check it.
BED_LEVEL = 40
# The part of the darts that slip out of the hand and land beside the board. Of those of
# somebody who throws for the first time, two of three do.
SLIPS = ((5, 0.78), (8, 0.64), (10, 0.55), (15, 0.33), (STEADY, 0.0))
# Where they land: on the black ring with the numbers, which ends at 225 mm. A dart that
# scatters further than that is shown there, too.
BESIDE = (1.03 * RADIUS_MM, 1.32 * RADIUS_MM)
# The visits in a row without getting anywhere before the bot takes the first step, and
# how much of its scatter each step takes away; in the Cricket games the bull alone
# would take it a hundred visits otherwise. It never stands closer than BED_LEVEL throws.
PATIENCE, CRICKET_PATIENCE = 4, 2
STEP, CRICKET_STEP = 0.15, 0.25
# The scores in X01 from which a dart or two could finish: a visit that starts there and
# doesn't win gets the bot nowhere.
NEAR = 50
# Somebody who has hardly ever thrown takes so much more time for a dart.
SLOWER = 1.25

# The players that the bot can be, by the average they play: names say more to most
# people than a number.
FIGURES = {
    "first_time": 8,
    "beginner": 18,
    "pub": 35,
    "club": 55,
    "pro": 95,
}
# The bot that plays like whoever plays against it, see rival.py; no bot; and one at a
# level between the figures, from 60 where there was none before.
ADAPTIVE, OFF, OWN_LEVEL = "adaptive", "off", "level"
USUAL_LEVEL = 60


def valid_level(value: object) -> bool:
    """0 for no bot, or a level of 5 to 120."""
    return type(value) is int and (value == 0 or MIN_LEVEL <= value <= MAX_LEVEL)


def figure_of(level: int) -> str | None:
    """The player who plays this average; None for a level between them."""
    return next((name for name, plays in FIGURES.items() if plays == level), None)


def between(rows: Sequence[tuple[float, float]], at: float) -> float:
    """The value of a table between two of its rows, and beyond its ends the last one."""
    index = bisect_left(rows, at, key=lambda row: row[0])
    if index == len(rows):
        return rows[-1][1]
    high_at, high = rows[index]
    if index == 0 or high_at == at:
        return high
    low_at, low = rows[index - 1]
    return low + (high - low) * (at - low_at) / (high_at - low_at)


def scatter(level: float, cricket: bool = False, bed: bool = False) -> float:
    """The scatter in millimetres that plays this 3-dart average, or in the
    Cricket games the marks per round that go with it; at three in a bed that
    of BED_LEVEL at most."""
    if bed:
        level = max(level, BED_LEVEL)
    return between(CRICKET_SCATTER if cricket else SCATTER, level)


def steps(level: float, tries: int, cricket: bool = False, more: int = 0) -> int:
    """How many steps closer to the board the bot stands after so many visits in a row
    that got it nowhere; `more` are visits that it waits besides."""
    if level >= STEADY:
        return 0
    return max(0, tries - (CRICKET_PATIENCE if cricket else PATIENCE) - more)


class Hand(NamedTuple):
    """How the bot throws a dart: its scatter in millimetres, and the part of such darts
    that slip."""

    scatter: float
    slips: float


def hand(
    level: float, cricket: bool = False, bed: bool = False, closer: float = 0
) -> Hand:
    """How a level throws, so many steps closer to the board. At three in a bed, which
    is hard enough, no dart slips."""
    wide, slips = scatter(level, cricket, bed), 0.0 if bed else between(SLIPS, level)
    if closer and level < STEADY:
        # Close to STEADY, a step is a small one, so that no level jumps.
        full = min(1.0, (STEADY - level) / (STEADY - 15))
        left = (1 - (CRICKET_STEP if cricket else STEP) * full) ** closer
        wide = max(wide * left, min(wide, scatter(BED_LEVEL, cricket)))
        slips *= left
    return Hand(wide, slips)


# -- aiming ----------------------------------------------------------------------


def x01_aim(
    remaining: int,
    darts: int,
    out_mode: str = DOUBLE,
    opening: str = STRAIGHT,
    bull_mode: str = BULL_25_50,
) -> str:
    """The checkout route if one exists, else the setup shot, else the treble 20.

    Without double out, a score below 60 that the darts left cannot finish
    takes the biggest bed that does not bust. `opening` is the In mode the leg
    still waits for, straight once it is open: before the double or treble
    that opens it, the bot aims at one, see `_opening`.
    """
    if opening != STRAIGHT:
        return _opening(remaining, darts, opening, out_mode, bull_mode)
    if route := checkout(remaining, darts, out_mode, (), bull_mode):
        return route[0]
    if plan := setup(remaining, darts, (), out_mode, bull_mode):
        return plan.route[0]
    if out_mode == STRAIGHT and remaining < 60:
        return max(
            (bed for bed in BEDS_BY_BULL[bull_mode] if bed.score < remaining),
            key=lambda bed: (bed.score, -bed.multiplier),
        ).name
    return "T20"


def _opening(
    remaining: int, darts: int, in_mode: str, out_mode: str, bull_mode: str
) -> str:
    """The bed that opens a leg with double or master in: a double that wins,
    with master in and out a treble that wins as well; with master in the
    treble 20 where it does not bust, as it scores most; then a double ring that
    leaves a finish for the darts left, in the order routes finish on doubles;
    otherwise the double 20, or the biggest double that does not bust where it
    does."""
    lowest = 0 if out_mode == STRAIGHT else 2
    for name in FINISH_ORDER:
        if remaining == FINISHING_SCORE[name]:
            return name
    if in_mode == MASTER:
        for bed in reversed(TREBLES):
            if remaining == bed.score and out_mode != DOUBLE:
                return bed.name
        if remaining - TREBLES[-1].score >= lowest:
            return TREBLES[-1].name
    # The bullseye is too small to open with, unless it wins.
    for name in FINISH_ORDER[:-1]:
        need = remaining - FINISHING_SCORE[name]
        if checkout(need, darts - 1, out_mode, (), bull_mode):
            return name
    safe = [
        name for name in FINISH_ORDER if remaining - FINISHING_SCORE[name] >= lowest
    ]
    if not safe or "D20" in safe:
        return "D20"
    return max(safe, key=FINISHING_SCORE.__getitem__)


def cricket_aim(
    marks: list[int],
    points: int,
    others_marks: list[list[int]],
    others_points: list[int],
    numbers: tuple[int, ...] = CRICKET_NUMBERS,
    cut_throat: bool = False,
) -> str:
    """Close numbers, and score while behind.

    The bot first closes numbers that another player already scores on, then
    scores on a number it closed and another player has open while it is
    behind (in Cut-Throat: while another player has fewer points, on a number
    that player has open), and otherwise closes the next number in order.
    """
    slots = range(len(numbers))
    closed = [marks[slot] >= MARKS_TO_CLOSE for slot in slots]
    threats = [
        slot
        for slot in slots
        if not closed[slot]
        and any(other[slot] >= MARKS_TO_CLOSE for other in others_marks)
    ]
    if cut_throat:
        # Points go to the players with the number open; the fewest win.
        leaders = [
            index
            for index, other in enumerate(others_points)
            if other <= min(others_points)
        ]
        behind = bool(others_points) and min(others_points) < points
        scoring = [
            slot
            for slot in slots
            if closed[slot]
            and any(others_marks[index][slot] < MARKS_TO_CLOSE for index in leaders)
        ]
    else:
        behind = bool(others_points) and max(others_points) > points
        scoring = [
            slot
            for slot in slots
            if closed[slot]
            and any(other[slot] < MARKS_TO_CLOSE for other in others_marks)
        ]
    if threats and not (behind and scoring):
        return top_bed(numbers[threats[0]])
    if scoring and (behind or all(closed)):
        return top_bed(numbers[scoring[0]])
    open_slots = [slot for slot in slots if not closed[slot]]
    return top_bed(numbers[open_slots[0] if open_slots else 0])


def hidden_cricket_aim(
    marks: list[int],
    points: int,
    others_marks: list[list[int]],
    others_points: list[int],
    numbers: Sequence[int | None],
    darts: int,
) -> str:
    """Hidden Cricket, where None stands for a number that does not show yet:
    the bot plays the numbers that show as in Cricket, highest first. Once it
    has closed all of them but the bull while numbers are still hidden, it
    searches: the treble of a number that does not show, another one with every
    dart of the leg, so that it comes round to every number in turn."""
    slots = by_value(numbers)
    hidden = None in numbers
    if hidden and all(
        marks[slot] >= MARKS_TO_CLOSE for slot in slots if numbers[slot] != BULL
    ):
        candidates = sorted(set(range(1, 21)).difference(numbers), reverse=True)
        return top_bed(candidates[darts % len(candidates)])
    return cricket_aim(
        [marks[slot] for slot in slots],
        points,
        [[other[slot] for slot in slots] for other in others_marks],
        others_points,
        tuple(int(numbers[slot] or 0) for slot in slots),
    )


class Aim(NamedTuple):
    """Where the bot aims a dart, and whether at three in a bed, which it
    throws with the scatter of BED_LEVEL at most."""

    bed: str
    three_in_a_bed: bool = False


def _wild_mouse_bed(
    slot: int,
    marks: list[int],
    numbers: tuple[int, ...],
    targets: tuple[str, ...],
    visit: list[dict[str, Any]],
) -> str | None:
    """A bed of the board for a Wild Mouse target: any double or triple becomes
    the highest one whose number the bot has closed or that is no Cricket
    number, so that the dart counts for doubles or triples."""
    bed = wild_mouse_bed(slot, numbers, targets, visit)
    if bed not in ("D", "T"):
        return bed
    free = next(
        number
        for number in range(20, 0, -1)
        if number not in numbers or marks[numbers.index(number)] >= MARKS_TO_CLOSE
    )
    return f"{bed}{free}"


def wild_mouse_aim(
    marks: list[int],
    points: int,
    others_marks: list[list[int]],
    others_points: list[int],
    numbers: tuple[int, ...],
    targets: tuple[str, ...],
    visit: list[dict[str, Any]],
) -> str:
    """Close what others score on, score while behind, else close in order.

    As in Cricket, but over every target of Wild Mouse in the order players
    close them; three in a bed follows the first dart of the visit, and once the
    visit's darts can no longer make a bed, the next target takes over.
    """
    return wild_mouse_dart(
        marks, points, others_marks, others_points, numbers, targets, visit
    ).bed


def wild_mouse_dart(
    marks: list[int],
    points: int,
    others_marks: list[list[int]],
    others_points: list[int],
    numbers: tuple[int, ...],
    targets: tuple[str, ...],
    visit: list[dict[str, Any]],
) -> Aim:
    """The bed of wild_mouse_aim(), and whether the dart is at three in a bed."""
    order = wild_mouse_order(numbers, targets)
    closed = {slot: marks[slot] >= MARKS_TO_CLOSE for slot in order}
    open_slots = [slot for slot in order if not closed[slot]]
    threats = [
        slot
        for slot in open_slots
        if any(other[slot] >= MARKS_TO_CLOSE for other in others_marks)
    ]
    scoring = [
        slot
        for slot in order
        if closed[slot] and any(other[slot] < MARKS_TO_CLOSE for other in others_marks)
    ]
    behind = bool(others_points) and max(others_points) > points
    if threats and not (behind and scoring):
        wanted = [*threats, *open_slots, *scoring]
    elif scoring and (behind or not open_slots):
        wanted = [*scoring, *open_slots]
    else:
        wanted = [*open_slots, *scoring]
    bed_slot = len(numbers) + targets.index(BED) if BED in targets else None
    for slot in wanted:
        if bed := _wild_mouse_bed(slot, marks, numbers, targets, visit):
            return Aim(bed, slot == bed_slot)
    return Aim("T20")


def _dart(key: str) -> dict[str, Any]:
    """A dart of the snapshot's visit, such as T20, 25, BULL or MISS."""
    if key in ("25", "BULL"):
        return {"number": 25, "multiplier": 1 if key == "25" else 2}
    if key == "MISS":
        return {"number": 0, "multiplier": 0}
    return {"number": int(key[1:]), "multiplier": "SDT".index(key[0]) + 1}


def aim(snapshot: dict[str, Any]) -> str:
    """Where the bot aims next, from the practice game's snapshot."""
    return aim_dart(snapshot).bed


def aim_dart(snapshot: dict[str, Any]) -> Aim:
    """Where the bot aims next and whether at three in a bed, from the practice
    game's snapshot."""
    if snapshot.get("bull_off"):
        return Aim("BULL")
    thrown = len(snapshot.get("visit") or [])
    if "numbers" in snapshot:
        numbers = tuple(snapshot["numbers"])
        player = snapshot["player"]
        scores = snapshot["scores"]
        own = next(score for score in scores if score["player"] == player)
        team = own.get("team")
        others = [
            score
            for score in scores
            if score["player"] != player and (team is None or score.get("team") != team)
        ]
        if snapshot["game"] == HIDDEN_CRICKET:
            return Aim(
                hidden_cricket_aim(
                    own["marks"],
                    own["points"],
                    [score["marks"] for score in others],
                    [score["points"] for score in others],
                    numbers,
                    snapshot["darts"],
                )
            )
        if snapshot["game"] == WILD_MOUSE:
            return wild_mouse_dart(
                own["marks"],
                own["points"],
                [score["marks"] for score in others],
                [score["points"] for score in others],
                numbers,
                tuple(snapshot["targets"]),
                [_dart(key) for key in snapshot["visit"]],
            )
        return Aim(
            cricket_aim(
                own["marks"],
                own["points"],
                [score["marks"] for score in others],
                [score["points"] for score in others],
                numbers,
                snapshot["game"] == "cut_throat",
            )
        )
    # The bot's seat may play an In and Out mode of its own, as its score says.
    seat: dict[str, Any] = next(
        (
            score
            for score in snapshot.get("scores") or []
            if score.get("player") == snapshot.get("player")
        ),
        {},
    )
    return Aim(
        x01_aim(
            snapshot["remaining"],
            BOT_DARTS - thrown,
            seat.get("out_mode", snapshot.get("out_mode", DOUBLE)),
            STRAIGHT
            if snapshot.get("opened") is not False
            else seat.get("in_mode", snapshot.get("in_mode", DOUBLE)),
            snapshot.get("bull_mode", BULL_25_50),
        )
    )


# -- throwing --------------------------------------------------------------------


class Bot:
    """Throws darts with the scatter of its level; the random numbers can be seeded."""

    def __init__(self, rng: random.Random | None = None) -> None:
        # Darts need no cryptographic randomness.
        self.rng = rng or random.Random()

    def throw(
        self,
        bed: str,
        level: float,
        cricket: bool = False,
        three_in_a_bed: bool = False,
        closer: float = 0,
    ) -> tuple[dict[str, Any], tuple[float, float]]:
        """A dart aimed at the bed, thrown from so many steps closer to the board: its
        segment and its position on the board."""
        sigma, slips = hand(level, cricket, three_in_a_bed, closer)
        aim_x, aim_y = aim_point(bed)
        x = aim_x + self.rng.gauss(0, sigma)
        y = aim_y + self.rng.gauss(0, sigma)
        if slips:
            x, y = self._slips(x, y, slips)
        # Positions like the board's, relative to the outer edge of the double
        # ring; the bed is the one at the position the cards show.
        x, y = round(x / RADIUS_MM, 4), round(y / RADIUS_MM, 4)
        number, multiplier = segment_at(x * RADIUS_MM, y * RADIUS_MM)
        dart = {
            "number": number,
            "multiplier": multiplier,
            "name": bed_name(number, multiplier),
        }
        return dart, (x, y)

    def _slips(self, x: float, y: float, slips: float) -> tuple[float, float]:
        """Where a dart of a beginner lands: beside the board in any direction if it
        slips, and in its own one if it misses the board and its numbers altogether."""
        turn = math.atan2(x, y)
        if self.rng.random() < slips:
            turn = self.rng.uniform(-math.pi, math.pi)
        elif math.hypot(x, y) <= BESIDE[1]:
            return x, y
        away = self.rng.uniform(*BESIDE)
        return away * math.sin(turn), away * math.cos(turn)


def play_leg(
    bot: Bot,
    level: int,
    start: int = 501,
    out_mode: str = DOUBLE,
    bull_mode: str = BULL_25_50,
) -> int:
    """The darts the bot needs for a leg alone, by the rules of the practice game.

    This is how the scatter of every level was calibrated, and how the tests
    check it.
    """
    remaining, total, tries = start, 0, 0
    while True:
        visit: list[dict[str, Any]] = []
        left, counted = remaining, 0
        closer = steps(level, tries)
        outcome: str | None = None
        for dart in range(BOT_DARTS):
            bed = x01_aim(left, BOT_DARTS - dart, out_mode, STRAIGHT, bull_mode)
            visit.append(bot.throw(bed, level, closer=closer)[0])
            left, outcome, counted = evaluate_visit(
                remaining, visit, out_mode, bull_mode
            )
            if outcome:
                break
        total += counted
        if outcome == "won":
            return total
        tries += remaining <= NEAR
        remaining = left


def play_cricket_leg(
    bot: Bot, level: int, numbers: tuple[int, ...] = CRICKET_NUMBERS
) -> tuple[int, int]:
    """The marks that counted and the darts of the bot for a Cricket leg
    against a player who never scores, by the rules of the practice game.

    This is how the Cricket scatter of every level was calibrated, and how the
    tests check it.
    """
    marks, points, counted, total = [0] * len(numbers), 0, 0, 0
    others, scores = [[0] * len(numbers)], [0]
    tries = 0
    while True:
        visit: list[dict[str, Any]] = []
        closer = steps(level, tries, cricket=True)
        result = play_visit(marks, points, visit, others, scores, numbers)
        for _ in range(BOT_DARTS):
            bed = cricket_aim(result.marks, result.points, others, scores, numbers)
            visit.append(bot.throw(bed, level, cricket=True, closer=closer)[0])
            result = play_visit(marks, points, visit, others, scores, numbers)
            if result.won:
                break
        counted += result.counted
        total += result.darts
        if result.won:
            return counted, total
        tries = 0 if sum(result.marks) > sum(marks) else tries + 1
        marks, points = result.marks, result.points


def play_wild_mouse_leg(
    bot: Bot, level: int, targets: tuple[str, ...] = WILD_MOUSE_TARGETS
) -> int:
    """The visits of the bot for a leg of Wild Mouse against a player who never
    scores, by the rules of the practice game.

    This is how the scatter at three in a bed was calibrated, and how the tests
    check it.
    """
    numbers = CRICKET_NUMBERS
    marks, points, visits = [0] * (len(numbers) + len(targets)), 0, 0
    others, scores = [[0] * len(marks)], [0]
    tries = 0
    while True:
        visit: list[dict[str, Any]] = []
        visits += 1
        closer = steps(level, tries, cricket=True)
        result = play_wild_mouse_visit(
            marks, points, visit, others, scores, numbers, targets
        )
        for _ in range(BOT_DARTS):
            bed, at_bed = wild_mouse_dart(
                result.marks, result.points, others, scores, numbers, targets, visit
            )
            visit.append(bot.throw(bed, level, True, at_bed, closer)[0])
            result = play_wild_mouse_visit(
                marks, points, visit, others, scores, numbers, targets
            )
            if result.won:
                return visits
        tries = 0 if sum(result.marks) > sum(marks) else tries + 1
        marks, points = result.marks, result.points
