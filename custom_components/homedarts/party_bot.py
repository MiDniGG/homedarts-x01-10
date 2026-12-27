"""The bot in the party games: where it aims, and what a visit there says of a player.

It plays like somebody who knows how well they throw. At a number, it weighs what its
next darts are worth at the treble, at the double and at the big single bed, with the
scatter of its level, and takes the best: so a weak one goes for the big bed, a strong
one for the treble, nobody risks half the points of Halve-It for a treble as long as no
dart has hit, and a good dart in Golf ends the visit.

Killer and Gotcha are about people. There it goes for somebody else with every visit,
by chance, a little more often for whoever leads, and the player whom it chose stays the
same until the end of the visit, also after an undo or a restart.

It throws as in X01, also at a number: the level says how well somebody hits what they aim
at, and Killer goes by their doubles alone, see skill_of. What a visit says of a player is
put on the same scale, see form.LEVELS.
"""

from __future__ import annotations

import math
import random
from collections.abc import Mapping, Sequence
from functools import lru_cache
from typing import Any, NamedTuple

from .board import AIM_MM, DOUBLE_MM, OUTER_BULL_MM, SECTOR_DEGREES, TREBLE_MM
from .bot import BOT_DARTS, NEAR, Hand, hand, x01_aim
from .checkout import HIGHEST, checkout
from .doubles import aimed_at
from .form import NUMBER_HITS, NUMBER_MARKS, STROKES_SAVED, Effort
from .party import (
    GOLF_MISS,
    CountUp,
    Golf,
    Gotcha,
    HalveIt,
    Killer,
    OpenGame,
    PartyGame,
    RoundsGame,
    RoundTheWorld,
    Shanghai,
    Visit,
    golf_strokes,
    thrown_points,
)
from .scoring import DOUBLE

# What the level of the bot goes by, see form.Levels.
POINTS, DOUBLES = "points", "doubles"
# Where a dart at a number can land there, by their rings: the treble, the double and the
# inner and the outer single. Everything else is no hit.
TREBLE, DOUBLE_RING, INNER, OUTER, ELSEWHERE = "T", "D", "I", "O", "-"
RINGS = {
    TREBLE: TREBLE_MM,
    DOUBLE_RING: DOUBLE_MM,
    INNER: (OUTER_BULL_MM, TREBLE_MM[0]),
    OUTER: (TREBLE_MM[1], DOUBLE_MM[0]),
}
MARKS_OF = {TREBLE: 3, DOUBLE_RING: 2, INNER: 1, OUTER: 1, ELSEWHERE: 0}
STROKES_OF = {TREBLE: 2, DOUBLE_RING: 1, INNER: 3, OUTER: 4, ELSEWHERE: GOLF_MISS}
# How finely the bot looks at the board: in millimetres and in degrees.
STEP_MM, STEP_DEGREES = 2.0, 2.0
# What a Shanghai is worth beside the points of the visit: it wins the leg at once.
SHANGHAI = 100
# The big single bed is as good as another one that brings hardly more: a beginner aims at
# the number, not at its treble.
BIG_BED = 0.97
# The beds for the targets that are no number; for any double and any treble the highest.
TARGET_BEDS = {"D": "D20", "T": "T20", "25": "BULL", "50": "BULL"}
# In Killer, a player who is a killer already is a danger, and so many times as likely to
# be chosen as somebody who isn't one yet.
DANGER = 2
# In Gotcha, nobody is sent back who has less than this part of the target score, and
# from this level on, the bot also takes a treble on the way there.
WORTH_IT, TREBLES_FROM = 10, 60
# The party games but Gotcha have no end that a visit could come close to.
NO_END = 1001
# The part of the rounds, or of the targets, after which the end of a leg is near.
LATE = 2 / 3


class Goal(NamedTuple):
    """Where the bot aims its next dart, and at whom: the seat of the player whose life
    or whose points the dart is to cost. `easy` is a dart that anybody may throw from
    close to the board, like the one that picks a number in Killer."""

    bed: str
    after: int | None = None
    easy: bool = False


def skill_of(party: PartyGame) -> str:
    """What the level of the bot goes by in the game, and in its extra rounds."""
    return DOUBLES if isinstance(party, Killer) and not party.tied else POINTS


def throws_points(party: PartyGame) -> bool:
    """Whether nothing but the points of the visit count: in Count-Up, and in the extra
    rounds of a game that otherwise lasts until somebody has done it."""
    return isinstance(party, CountUp) or (
        isinstance(party, OpenGame) and bool(party.tied)
    )


# -- a number --------------------------------------------------------------------


@lru_cache(maxsize=256)
def chances(ring: str, throws: Hand) -> tuple[tuple[str, float], ...]:
    """How likely a dart lands in each bed of a number, aimed at the middle of its
    treble (T), of its double (D) or of its big single bed (S)."""
    aimed, scatter = AIM_MM[ring], throws.scatter
    turns = [
        math.radians((place + 0.5) * STEP_DEGREES - SECTOR_DEGREES / 2)
        for place in range(round(SECTOR_DEGREES / STEP_DEGREES))
    ]
    found = {}
    for name, (inner, outer) in RINGS.items():
        steps = round((outer - inner) / STEP_MM)
        wide = (outer - inner) / steps
        total = 0.0
        for place in range(steps):
            away = inner + (place + 0.5) * wide
            total += away * sum(
                math.exp(
                    -(away**2 + aimed**2 - 2 * away * aimed * math.cos(turn))
                    / (2 * scatter**2)
                )
                for turn in turns
            )
        area = wide * math.radians(STEP_DEGREES)
        found[name] = total * area / (2 * math.pi * scatter**2) * (1 - throws.slips)
    return (*found.items(), (ELSEWHERE, 1 - sum(found.values())))


def _brings(kind: str, number: int, stake: int, landed: str) -> float:
    """What a visit with darts in these beds of the number brings in the game; `stake`
    is what a visit without a hit costs."""
    if kind == Golf.kind:
        return -STROKES_OF[landed[-1]]
    marks = sum(MARKS_OF[bed] for bed in landed)
    if kind == HalveIt.kind:
        return number * marks if marks else -stake
    if kind == Shanghai.kind:
        done = {MARKS_OF[bed] for bed in landed} >= {1, 2, 3}
        return number * marks + (SHANGHAI if done else 0)
    return marks


@lru_cache(maxsize=4096)
def _best(
    kind: str, number: int, stake: int, landed: str, left: int, throws: Hand
) -> tuple[float, str | None]:
    """What the visit is worth after the darts that landed there, with so many left, and
    the ring for the next one; none where pulling the darts is worth more, in Golf."""
    now = _brings(kind, number, stake, landed) if landed else -math.inf
    if not left:
        return now, None

    def after(bed: str) -> float:
        # In Golf, only the last dart counts; elsewhere, their order doesn't matter.
        beds = bed if kind == Golf.kind else "".join(sorted(landed + bed))
        return _best(kind, number, stake, beds, left - 1, throws)[0]

    worth = {bed: after(bed) for bed in MARKS_OF}
    aims = {
        ring: sum(chance * worth[bed] for bed, chance in chances(ring, throws))
        for ring in "TSD"
    }
    ring = max(aims, key=aims.__getitem__)
    nothing = worth[ELSEWHERE]
    if aims["S"] - nothing >= BIG_BED * (aims[ring] - nothing):
        ring = "S"
    if kind == Golf.kind and now >= aims[ring]:
        return now, None
    return aims[ring], ring


def _landed(dart: Mapping[str, Any], number: int) -> str:
    """The bed of the number in which a dart landed."""
    if dart["number"] != number or not dart["multiplier"]:
        return ELSEWHERE
    single = INNER if dart.get("inner") else OUTER
    return {2: DOUBLE_RING, 3: TREBLE}.get(dart["multiplier"], single)


def _number_goal(
    party: PartyGame,
    number: int,
    seat: int,
    darts: Sequence[Mapping[str, Any]],
    throws: Hand,
) -> Goal | None:
    """The bed of the number that brings the most, and nothing once stopping does."""
    beds = [_landed(dart, number) for dart in darts]
    kind, stake = party.kind, 0
    if isinstance(party, HalveIt):
        # Bermuda has the rules of Halve-It, and can be played without halving.
        points = party.points[seat]
        kind, stake = HalveIt.kind, points - points // 2 if party.halves else 0
    landed = "".join(beds[-1:] if isinstance(party, Golf) else sorted(beds))
    ring = _best(kind, number, stake, landed, BOT_DARTS - len(darts), throws)[1]
    return Goal(f"{ring}{number}") if ring else None


# -- the others ------------------------------------------------------------------


def _choose(weights: Mapping[int, float], players: int, seed: str) -> int:
    """One of these seats by chance, each as likely as it weighs. Every seat has its luck
    for the visit, so that the choice stays while the visit goes on."""
    # Not for security: a game.
    rng = random.Random(seed)
    luck = [rng.random() for _ in range(players)]
    return max(weights, key=lambda seat: luck[seat] ** (1 / weights[seat]))


def _killer_goal(party: Killer, seat: int, result: Visit, seed: str) -> Goal | None:
    """Pick a number, then the own double, then the one of somebody else, who stays the
    same until the end of the visit unless the leg goes on without them."""
    if party.choosing:
        # The one dart of the visit that counts.
        free = [number for number in range(1, 21) if number not in party.numbers]
        if result.darts:
            return None
        return Goal(f"S{random.Random(seed).choice(free)}", easy=True)
    if not result.lives[seat]:
        # Its own double has just cost it the last life.
        return None
    if not result.killers[seat]:
        return Goal(f"D{result.numbers[seat]}")
    # By how they stood before the visit: what its darts change is no reason to turn to
    # somebody else.
    others = {
        other: party.lives[other] * (DANGER if party.killers[other] else 1)
        for other in party.playing(result)
        if other != seat
    }
    after = _choose(others, party.players, seed)
    return Goal(f"D{result.numbers[after]}", after)


def _way(points: int, darts: int, trebles: bool) -> str | None:
    """The bed for a dart on the way to exactly these points with so many darts, None
    where they are out of reach: big single beds as long as they do."""
    if points <= 20:
        return f"S{points}"
    if points <= 20 * darts:
        return "S20"
    if darts > 1:
        return "T20" if trebles and points <= 60 + 20 * (darts - 1) else None
    if points <= 40 and points % 2 == 0:
        return f"D{points // 2}"
    if points <= 60 and points % 3 == 0:
        return f"T{points // 3}"
    return {25: "25", 50: "BULL"}.get(points)


def _within_reach(
    party: Gotcha, seat: int, points: Sequence[int], darts: int, level: float
) -> dict[int, str]:
    """Everybody whom the next darts can send back, with the bed for the first of them;
    nobody where a finish is near, which is worth more."""
    if checkout(party.left(points[seat]), darts, party.out_mode):
        return {}
    return {
        other: way
        for other, theirs in enumerate(points)
        if theirs > points[seat]
        and theirs * WORTH_IT >= party.goal
        and (way := _way(theirs - points[seat], darts, level >= TREBLES_FROM))
    }


def _gotcha_goal(
    party: Gotcha, seat: int, darts: list[dict[str, Any]], level: float, seed: str
) -> Goal:
    """The finish where it is near, somebody who can be sent back, or points. Whoever it
    has chosen in the visit stays the same as long as its darts can reach them."""
    after, ways, points = None, {}, party.points
    for thrown in range(len(darts) + 1):
        points = party.visit(seat, darts[:thrown]).points
        ways = _within_reach(party, seat, points, BOT_DARTS - thrown, level)
        if after not in ways:
            weights = {other: points[other] for other in ways}
            after = _choose(weights, len(points), seed) if ways else None
    if after is not None:
        return Goal(ways[after], after)
    left = party.left(points[seat])
    return Goal(x01_aim(left, BOT_DARTS - len(darts), party.out_mode))


# -- every game ------------------------------------------------------------------


def goal(
    party: PartyGame,
    seat: int,
    darts: list[dict[str, Any]],
    level: float,
    closer: float = 0,
    seed: str = "",
) -> Goal | None:
    """Where the bot in this seat aims after the darts of its visit so far, from so many
    steps closer to the board; None once it pulls them. `seed` names the visit, for what
    it leaves to chance."""
    result = party.visit(seat, darts)
    left = BOT_DARTS - len(darts)
    if not left or result.won is not None or result.bust:
        return None
    if throws_points(party):
        # As in X01.
        return Goal("T20")
    if isinstance(party, Killer):
        return _killer_goal(party, seat, result, seed)
    if isinstance(party, Gotcha):
        return _gotcha_goal(party, seat, darts, level, seed)
    target = party.live_target(seat, result)
    assert target is not None
    if target in TARGET_BEDS:
        return Goal(TARGET_BEDS[target])
    if isinstance(party, RoundTheWorld):
        # Any bed of the number will do, and the next dart has another one.
        return Goal(f"S{target}")
    return _number_goal(party, int(target), seat, darts, hand(level, closer=closer))


def at_a_double(party: PartyGame, seat: int, darts: list[dict[str, Any]]) -> bool:
    """Whether the next dart is one at a double: the finish of Gotcha, and the round of
    Halve-It and Bermuda for any double. Killer is about nothing else, see skill_of."""
    if throws_points(party):
        return False
    result = party.visit(seat, darts)
    if isinstance(party, Gotcha):
        left = party.left(result.points[seat])
        return party.out_mode == DOUBLE and aimed_at(left) is not None
    return party.live_target(seat, result) == "D"


def effort(party: PartyGame, seat: int, darts: list[dict[str, Any]]) -> Effort | None:
    """What a visit says of the player who threw it, before it is booked: the points, the
    darts at a double or what it brought at a number, whichever the game is about; and
    whether it got the player nowhere. None for a dart that picks a number."""
    if not darts or party.choosing:
        return None
    if throws_points(party):
        scored = thrown_points(darts)
        return Effort(points=scored, left=NO_END, nowhere=not scored)
    result = party.visit(seat, darts)
    if isinstance(party, Gotcha):
        return _gotcha_effort(party, seat, darts, result)
    if isinstance(party, Killer):
        # A life that the player takes from themselves is no dart that hit.
        hits = sum(
            fact.kind == "killer_made"
            or (fact.kind == "life_lost" and fact.details["seat"] != seat + 1)
            for fact in party.effects(seat, darts)
        )
        return Effort(tries=result.darts, hits=hits, nowhere=not hits)
    target = party.target(seat)
    if isinstance(party, RoundTheWorld):
        done = result.progress[seat] - party.progress[seat]
        # The bull at the end is another matter.
        if result.progress[seat] >= len(party.sequence) - 1:
            return Effort(nowhere=not done)
        return at_a_number(done, NUMBER_HITS)
    if isinstance(party, Golf):
        strokes = golf_strokes(darts[-1], party.number())
        return at_a_number(GOLF_MISS - strokes, STROKES_SAVED)
    if target == "D":
        return Effort(tries=len(darts), hits=result.hits, nowhere=not result.hits)
    if target in TARGET_BEDS:
        return Effort(nowhere=not result.hits)
    marks = sum(dart["multiplier"] for dart in darts if str(dart["number"]) == target)
    return at_a_number(marks, NUMBER_MARKS)


def at_a_number(brought: int, column: int) -> Effort:
    """What a visit at a number says, by what it brought there and its column of the
    table of the form."""
    return Effort(points=brought, points_of=column, left=NO_END, nowhere=not brought)


def _gotcha_effort(
    party: Gotcha, seat: int, darts: list[dict[str, Any]], result: Visit
) -> Effort:
    """As in X01, the other way round; a visit that sends somebody back went for exactly
    those points, not for the most."""
    before = party.left(party.points[seat])
    tries = sum(
        at_a_double(party, seat, darts[:thrown]) for thrown in range(result.darts)
    )
    scored = result.points[seat] - party.points[seat]
    sent = any(new < old for new, old in zip(result.points, party.points, strict=True))
    return Effort(
        points=None if result.bust or sent else scored,
        left=before,
        tries=tries,
        hits=int(tries > 0 and result.won == seat),
        nowhere=before <= NEAR or not scored,
    )


def ending(party: PartyGame) -> bool:
    """Whether the end of the leg is near for somebody, or its last round is."""
    if isinstance(party, OpenGame) and party.nearly_over:
        return True
    if isinstance(party, Killer):
        # Somebody has one life left, or is out already.
        return min(party.lives) <= 1
    if isinstance(party, Gotcha):
        return min(map(party.left, party.points)) <= HIGHEST[DOUBLE]
    if isinstance(party, RoundTheWorld):
        return max(party.progress) >= LATE * len(party.sequence)
    rounds = party.length if isinstance(party, RoundsGame) else party.rounds
    assert rounds is not None
    return party.round > LATE * rounds
