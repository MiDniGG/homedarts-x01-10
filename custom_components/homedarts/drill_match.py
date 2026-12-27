"""The training games as matches of several players.

Every player plays a training game of their own, visit by visit in turn, and
the frame of the party games does the rest: legs and sets, corrections, undo
and players who leave. Around the Clock and the doubles are races, which the
first player through wins at once. In the others everybody plays to the end,
and the best result wins; a tie throws at the bull until somebody is ahead.
"""

from __future__ import annotations

import copy
import random
from datetime import UTC, datetime
from typing import Any

from .drills import (
    CATCH_TARGETS,
    CHECKOUT_SCORES,
    JDC_STEPS,
    TARGETS,
    TREBLE_VISITS,
    CheckoutDrill,
    Drill,
    make_drill,
)
from .party import MISSES, PartyGame, Visit, bed
from .scoring import BULL, SCORE_BEDS, is_double, score

# The checkout training and the 121 ladder never end by themselves: in a match,
# everybody plays this many targets.
MATCH_ATTEMPTS = 10
RACES = ("around_the_clock", "doubles")
ATTEMPT_DRILLS = ("checkout", "checkout_121")
# How many targets a player has to play in each game.
MATCH_TARGETS = {
    "around_the_clock": len(TARGETS),
    "doubles": len(TARGETS),
    "checkout": MATCH_ATTEMPTS,
    "bobs_27": len(TARGETS),
    "checkout_121": MATCH_ATTEMPTS,
    "catch_40": len(CATCH_TARGETS),
    "jdc_challenge": len(JDC_STEPS),
    "singles": len(TARGETS),
    "treble_20": TREBLE_VISITS,
}
# A result of a drill keeps when it ended, which nobody reads in a match.
UNDATED = datetime(1970, 1, 1, tzinfo=UTC)


class SharedCheckout(CheckoutDrill):
    """The checkout training with the targets that all players of a leg share."""

    def __init__(self, targets: list[int]) -> None:
        self.targets = targets
        super().__init__()

    def _choose(self, success: bool | None) -> int:
        return self.targets[min(self.attempts, len(self.targets) - 1)]


class DrillMatch(PartyGame):
    """One training game per player."""

    def __init__(self, kind: str, players: int) -> None:
        self.kind = kind
        self.race = kind in RACES
        self.targets = MATCH_TARGETS[kind]
        # The targets done, the finishes and the step of the ladder are no points.
        self.counts_points = not self.race and kind not in ATTEMPT_DRILLS
        self.rng = random.Random()
        super().__init__(players)

    def new_leg(self, players: int, starter: int) -> None:
        super().new_leg(players, starter)
        # The finishes of the checkout training, the same for everybody.
        self.finishes = (
            self.rng.sample(CHECKOUT_SCORES, MATCH_ATTEMPTS)
            if self.kind == "checkout"
            else []
        )
        self._deal()
        # The players of a tie in throwing order, and the marks at the bull of
        # those who have thrown in this round of it.
        self.tied: list[int] = []
        self.shots: list[int] = []
        # The events of the visit booked last, and the result it brought.
        self.events: list[tuple[str, dict[str, Any]]] = []
        self.result: dict[str, Any] | None = None

    def _deal(self) -> None:
        self.drills: list[Drill] = [
            SharedCheckout(self.finishes)
            if self.kind == "checkout"
            else make_drill(self.kind)
            for _ in range(self.players)
        ]
        self._count()

    def _count(self) -> None:
        self.points = [self._score(drill.snapshot()) for drill in self.drills]

    # -- the players' games ------------------------------------------------------

    def _score(self, shown: dict[str, Any]) -> int:
        """What a player has: the targets done in a race, the finishes of the
        checkout training, the step of the ladder, or the points."""
        key = {"checkout": "successes", "checkout_121": "target"}.get(
            self.kind, "progress" if self.race else "score"
        )
        return int(shown[key])

    def _progress(self, shown: dict[str, Any]) -> int:
        """How many targets a player has played."""
        return int(shown["attempts" if self.kind in ATTEMPT_DRILLS else "progress"])

    def done(self, player: int) -> bool:
        """Whether the player has played to the end, or lost at Bob's 27."""
        drill = self.drills[player]
        return drill.finished or self._progress(drill.snapshot()) >= self.targets

    def live(self, player: int, darts: list[dict[str, Any]]) -> Drill:
        """The player's game with the darts of the visit, which books none."""
        drill = copy.copy(self.drills[player])
        drill.track(darts)
        return drill

    def share(self, player: int, darts: list[dict[str, Any]]) -> float:
        """The share of the leg that is done, with the darts of the visit: in a race by
        whoever has come furthest, in the others by everybody."""
        if self.tied:
            return 1
        shares = [
            self._share(self.live(seat, darts) if seat == player else drill)
            for seat, drill in enumerate(self.drills)
        ]
        return max(shares) if self.race else sum(shares) / len(shares)

    def _share(self, drill: Drill) -> float:
        if self.kind in ATTEMPT_DRILLS:
            return min(1, self._progress(drill.snapshot()) / self.targets)
        return drill.done

    def _rank(self, player: int) -> tuple[bool, int]:
        """Who is lost at Bob's 27 comes last, the one who lasted longer first."""
        points = self.points[player]
        if self.kind == "bobs_27" and points <= 0:
            return False, self._progress(self.drills[player].snapshot())
        return True, points

    # -- the visit ---------------------------------------------------------------

    def visit(self, player: int, darts: list[dict[str, Any]]) -> Visit:
        points = list(self.points)
        if self.tied:
            return Visit(points, darts=len(darts), drill={"target": str(BULL)})
        shown = self.live(player, darts).snapshot()
        points[player] = self._score(shown)
        progress = [self._progress(drill.snapshot()) for drill in self.drills]
        progress[player] = self._progress(shown)
        if not self.race:
            return Visit(points, darts=len(darts), progress=progress, drill=shown)
        # Darts after the last target do not count.
        thrown = shown["darts"] - self.drills[player].snapshot()["darts"]
        won = player if shown["progress"] == self.targets else None
        return Visit(points, won, darts=thrown, progress=progress, drill=shown)

    def booked(self, player: int, darts: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """A player who passes without a dart plays three misses."""
        return darts or MISSES

    def book(self, player: int, darts: list[dict[str, Any]]) -> Visit:
        result = self.visit(player, darts)
        self.turns += 1
        self.events, self.result = [], None
        if self.tied:
            result.won = self._shoot(darts)
            return result
        drill = self.drills[player]
        drill.track(self.booked(player, darts))
        booked = drill.finish_visit(UNDATED)
        self._count()
        result.points = list(self.points)
        if drill.finished:
            self.result = {
                key: value for key, value in drill.results[0].items() if key != "ended"
            }
            self.events = [("drill_finished", dict(self.result))]
        else:
            self.events = booked
        if not self.race:
            result.won = self._leader()
        return result

    def _shoot(self, darts: list[dict[str, Any]]) -> int | None:
        """A visit at the bull after a tie: the outer bull counts one, the
        bullseye two. The winner once a round of it has one."""
        self.shots.append(
            sum(dart["multiplier"] for dart in darts if dart["number"] == BULL)
        )
        if len(self.shots) < len(self.tied):
            return None
        best = max(self.shots)
        leaders = [
            player
            for player, shot in zip(self.tied, self.shots, strict=True)
            if shot == best
        ]
        self.shots = []
        if len(leaders) == 1:
            return leaders[0]
        self.tied = leaders
        return None

    def _leader(self) -> int | None:
        """The winner once everybody is done; a tie goes on at the bull. Whoever
        outlasts all others at Bob's 27 has won before the end."""
        playing = [player for player in range(self.players) if not self.done(player)]
        ranks = [self._rank(player) for player in range(self.players)]
        if len(playing) == 1:
            last = playing[0]
            reached = self._progress(self.drills[last].snapshot())
            others = [rank for player, rank in enumerate(ranks) if player != last]
            if all(not alive and lost < reached for alive, lost in others):
                return last
        if playing:
            return None
        leaders = self._leaders()
        if len(leaders) == 1:
            return leaders[0]
        self.tied = leaders
        return None

    def _leaders(self) -> list[int]:
        """The players with the best result, in throwing order."""
        order = [
            (self.starter + offset) % self.players for offset in range(self.players)
        ]
        best = max(self._rank(player) for player in order)
        return [player for player in order if self._rank(player) == best]

    # -- what the next dart can decide -------------------------------------------

    def deciding(
        self, player: int, darts: list[dict[str, Any]]
    ) -> list[dict[str, int]]:
        """The last target of a race is the bull; the other games end with a visit,
        see closing."""
        return [bed(BULL, ring) for ring in (1, 2)] if self.race else []

    def best(self) -> dict[str, int]:
        """The bed that brings the most in a tie, which is thrown at the bull."""
        return bed(BULL, 2)

    def closing(self, player: int, darts: list[dict[str, Any]]) -> list[dict[str, int]]:
        """The beds worth a look for the last dart of a game that is no race: only
        once the others are done, the finishes of what is left, the best beds of the
        last targets, and a miss, after which a lead can be enough."""
        if not all(self.done(seat) for seat in range(self.players) if seat != player):
            return []
        shown = self.live(player, darts).snapshot()
        left, target = shown.get("remaining"), shown["target"]
        return [
            *(dart for dart in SCORE_BEDS if is_double(dart) and score(dart) == left),
            *(dart for dart in SCORE_BEDS if target == f"D{dart['number']}"),
            *(bed(20, ring) for ring in (1, 2, 3)),
            bed(BULL, 2),
            bed(0, 0),
        ]

    def closes(self, player: int, darts: list[dict[str, Any]]) -> bool:
        """Whether the last of these darts ends the visit, and the leg with it for
        the player."""
        before = self.live(player, darts[:-1]).count(ended=False)
        after = self.live(player, darts).count(ended=False)
        return before.done is None and bool(after.done) and self.leads(player, darts)

    # -- turns -------------------------------------------------------------------

    def turn(self, player: int) -> int:
        """The player, or the next one who still has something to throw."""
        if self.tied:
            return self.tied[len(self.shots)]
        order = [(player + offset) % self.players for offset in range(self.players)]
        return next((seat for seat in order if not self.done(seat)), player)

    def next(self, player: int) -> int:
        return self.turn((player + 1) % self.players)

    def last_visit(self, player: int) -> bool:
        if self.tied:
            return len(self.shots) + 1 == len(self.tied)
        if self.race:
            return False
        scratch = copy.deepcopy(self)
        won = scratch.book(player, MISSES).won
        return won is not None or bool(scratch.tied)

    def playoff(self) -> list[int] | None:
        return list(self.tied) or None

    def leave(self, player: int) -> None:
        super().leave(player)
        del self.drills[player]
        if player in self.tied:
            place = self.tied.index(player)
            del self.tied[place], self.shots[place : place + 1]
        self.tied = [seat - (seat > player) for seat in self.tied]
        if self.tied and len(self.shots) == len(self.tied):
            # Everybody else has thrown: the best of them throw again.
            best = max(self.shots)
            self.tied = [
                seat
                for seat, shot in zip(self.tied, self.shots, strict=True)
                if shot == best
            ]
            self.shots = []
        if not self.tied and all(self.done(seat) for seat in range(self.players)):
            # The others were done and waited: a visit of the best decides.
            self.tied = self._leaders()

    # -- what the cards show -----------------------------------------------------

    def target(self, player: int) -> str | None:
        if self.tied:
            return str(BULL)
        target: str | None = self.drills[player].snapshot()["target"]
        return target

    def live_target(self, player: int, result: Visit) -> str | None:
        target: str | None = result.drill["target"]
        return target

    def details(self, player: int) -> dict[str, Any]:
        details: dict[str, Any] = {
            "progress": self._progress(self.drills[player].snapshot()),
            "finished": self.done(player),
        }
        if self.race:
            # In a race everybody is at a target of their own.
            details["target"] = self.target(player)
        return details

    def live_details(self, player: int, result: Visit) -> dict[str, Any]:
        details = self.details(player)
        if result.progress:
            if self.race and result.progress[player] != details["progress"]:
                # Only the darts of the player at the board move a target.
                details["target"] = self.live_target(player, result)
            details["progress"] = result.progress[player]
        return details

    def attempt(self, shown: dict[str, Any]) -> dict[str, Any]:
        """What is left of a finish, its route and visit, where the game has one."""
        return {
            "remaining": shown.get("remaining"),
            "checkout": shown.get("checkout"),
            "setup": shown.get("setup"),
            "bust": shown.get("bust", False),
            "checked_out": shown.get("won", False),
            "attempt_visit": shown.get("attempt_visit"),
            "attempt_visits": shown.get("attempt_visits"),
        }

    # -- storage -----------------------------------------------------------------

    def stored(self) -> dict[str, Any]:
        return {
            **super().stored(),
            "drills": [drill.stored() for drill in self.drills],
            "finishes": list(self.finishes),
            "tied": list(self.tied),
            "shots": list(self.shots),
        }

    def restore(self, saved: object) -> None:
        super().restore(saved)
        if not isinstance(saved, dict):
            return
        finishes, drills = saved.get("finishes"), saved.get("drills")
        if (
            self.kind == "checkout"
            and isinstance(finishes, list)
            and len(finishes) == MATCH_ATTEMPTS
            and all(finish in CHECKOUT_SCORES for finish in finishes)
        ):
            self.finishes = list(finishes)
        self._deal()
        if (
            isinstance(drills, list)
            and len(drills) == self.players
            and all(isinstance(drill, dict) for drill in drills)
        ):
            for drill, state in zip(self.drills, drills, strict=True):
                drill.restore(state)
        self._count()
        tied, shots = saved.get("tied"), saved.get("shots")
        if (
            isinstance(tied, list)
            and all(type(seat) is int and 0 <= seat < self.players for seat in tied)
            and len(set(tied)) == len(tied)
            and isinstance(shots, list)
            and all(type(shot) is int and shot >= 0 for shot in shots)
            and len(shots) < max(len(tied), 1)
        ):
            self.tied, self.shots = list(tied), list(shots)
