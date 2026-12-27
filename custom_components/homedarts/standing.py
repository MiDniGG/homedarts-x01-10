"""How a game stands: who is ahead and by how much, and how close the leg is to its end.

A look wants to lean towards whoever is ahead and to grow louder as the leg comes to its
end, in every game. Each game counts something else, up, down or crosswise, so here are
two numbers that mean the same in all of them, from 0 to 1:

- The lead: how many good visits the best of the others needs to catch up. 0 is level or
  behind, and 1 is five of them, or the whole leg where that is shorter. Whoever has won
  the leg has 1.
- The progress: the share of the leg that is done, by whoever has come furthest. In a
  game with rounds, it is the share of its visits. It is 1 only once the leg is decided.

Both are worked out from the state of the game as the cards have it, with the darts on
the board. So they change with a dart, and never because the darts are pulled: only a leg
that its last round decides is won with that. Every leg begins with 0. Alone, in a
training game and in a bull-off, nobody is ahead.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, NamedTuple

from .party import GOLF_MISS, KILLER_LIVES, WORLD_NUMBERS
from .scoring import VISIT_DARTS

# So many good visits that somebody is ahead can hardly be caught up.
FAR = 5
# The most that a leg is done as long as nobody has won it.
NEARLY = 0.99
# What closes a row of Cricket, and the points that are as good as one more mark.
MARKS = 3
MARK_POINTS = 20


class Way(NamedTuple):
    """How far a leg has come: for each seat what counts in the game, what a good visit
    brings of it, what wins the leg where there is such a mark, and the share of the leg
    that is done."""

    come: list[float]
    good: float
    whole: float
    done: float


def _visit(game: dict[str, Any]) -> float:
    """The share of the visit on the board that is thrown."""
    return 1 if game.get("bust") else min(1, len(game["visit"]) / VISIT_DARTS)


def _rounds(game: dict[str, Any], rounds: int) -> float:
    """The share of the visits that are thrown, in a leg of so many rounds."""
    players = len(game["scores"])
    place = (game["player"] - game["starter"]) % players
    thrown = (game["round"] - 1) * players + place + _visit(game)
    return float(thrown / (rounds * players))


def _open(way: Callable[[dict[str, Any]], Way]) -> Callable[[dict[str, Any]], Way]:
    """A game that lasts until somebody has done it, or until the last round where the
    leg has one."""

    def either(game: dict[str, Any]) -> Way:
        found, rounds = way(game), game["rounds"]
        if not rounds or game["phase"] == "choose":
            return found
        return found._replace(done=max(found.done, _rounds(game, rounds)))

    return either


def _x01(game: dict[str, Any]) -> Way:
    """The points scored as a share of the own start score, so that a leg with start
    scores of their own begins level."""
    scores, limit = game["scores"], game["max_rounds"]
    longest = max(one["start"] for one in scores)
    come = [longest * (1 - one["remaining"] / one["start"]) for one in scores]
    done = max(come) / longest
    return Way(come, 60, longest, max(done, _rounds(game, limit)) if limit else done)


def _cricket(game: dict[str, Any]) -> Way:
    """The marks up to closed, and the points as marks: against whoever has them in
    Cut-Throat."""
    scores = game["scores"]
    marks = [sum(one["marks"]) for one in scores]
    whole = MARKS * len(scores[0]["marks"])
    each = -MARK_POINTS if game["game"] == "cut_throat" else MARK_POINTS
    come = [had + one["points"] / each for had, one in zip(marks, scores, strict=True)]
    return Way(come, 3, whole, max(marks) / whole)


def _points(good: float) -> Callable[[dict[str, Any]], Way]:
    """A game for points with a number of rounds."""

    def way(game: dict[str, Any]) -> Way:
        come = [one["points"] for one in game["scores"]]
        return Way(come, good, FAR * good, _rounds(game, game["rounds"]))

    return way


def _golf(game: dict[str, Any]) -> Way:
    """The strokes saved of each hole played: whoever hasn't thrown yet isn't ahead."""
    played = [
        len(one["scorecard"])
        + (one["player"] == game["player"] and bool(game["visit"]))
        for one in game["scores"]
    ]
    come = [
        GOLF_MISS * holes - one["points"]
        for holes, one in zip(played, game["scores"], strict=True)
    ]
    return Way(come, 2, FAR * 2, _rounds(game, game["rounds"]))


def _killer(game: dict[str, Any]) -> Way:
    """The lives, and one more for a killer; the leg is done as far as the lives of the
    others are gone."""
    scores = game["scores"]
    lives = [one["lives"] for one in scores]
    if game["phase"] == "choose":
        return Way([0] * len(scores), 1, KILLER_LIVES, 0)
    gone = 1 - (sum(lives) - max(lives)) / (KILLER_LIVES * (len(lives) - 1))
    come = [had + one["killer"] for had, one in zip(lives, scores, strict=True)]
    return Way(come, 1, KILLER_LIVES + 1, gone)


def _gotcha(game: dict[str, Any]) -> Way:
    come = [one["points"] for one in game["scores"]]
    return Way(come, 60, game["goal"], max(come) / game["goal"])


def _round_the_world(game: dict[str, Any]) -> Way:
    """The numbers in their order, and the bull at the end."""
    targets = WORLD_NUMBERS + 1
    come = [one["progress"] for one in game["scores"]]
    return Way(come, 2, targets, max(come) / targets)


# The games by their names; the others are X01 by its start score, and Cricket.
WAYS: dict[object, Callable[[dict[str, Any]], Way]] = {
    "shanghai": _points(12),
    "halve_it": _points(40),
    "bermuda": _points(40),
    "baseball": _points(2),
    "count_up": _points(60),
    "golf": _golf,
    "killer": _open(_killer),
    "gotcha": _open(_gotcha),
    "round_the_world": _open(_round_the_world),
}


# What a good visit brings in a training game that several players play as a match.
TRAINING = {
    "around_the_clock": 2,
    "doubles": 1,
    "checkout": 1,
    "checkout_121": 1,
    "bobs_27": 40,
    "catch_40": 2,
    "jdc_challenge": 60,
    "singles": 4,
    "treble_20": 100,
}


def _training(game: dict[str, Any], done: float) -> Way:
    """The targets of a race, the finishes or the points; `done` is the share of the
    leg, see DrillMatch.share."""
    good = TRAINING[game["game"]]
    come = [one["points"] for one in game["scores"]]
    return Way(come, good, min(FAR * good, game["targets"] * good), done)


def leads(way: Way, sides: list[object]) -> list[float]:
    """The lead of each seat; `sides` says who plays together."""
    best = dict(zip(sides, way.come, strict=True))
    if len(best) < 2:
        return [0.0] * len(sides)
    first, second = sorted(best.values(), reverse=True)[:2]
    lead = min(1.0, (first - second) / min(FAR * way.good, way.whole))
    return [round(lead, 3) if best[side] == first else 0.0 for side in sides]


def standing(
    game: dict[str, Any], trained: float | None = None
) -> tuple[list[float], float | None]:
    """The lead of each seat and the progress of the leg, of a game as the cards have it;
    no progress without a game. `trained` is the share of a training game that is done,
    see Drill.done and DrillMatch.share."""
    kind, scores = game["game"], game.get("scores", [])
    if trained is not None and not scores:
        return [], round(trained, 3)
    if not kind:
        return [], None
    if game["bull_off"]:
        return [0.0] * len(scores), 0.0
    if result := game["result"]:
        winners = result["winners"]
        return [float(one["player"] in winners) for one in scores], 1.0
    if trained is not None:
        way = _training(game, trained)
    else:
        way = WAYS.get(kind, _x01 if isinstance(kind, int) else _cricket)(game)
    sides = [one.get("team", one["player"]) for one in scores]
    return leads(way, sides), round(max(0.0, min(NEARLY, way.done)), 3)
