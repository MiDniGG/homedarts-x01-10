"""What happened in a game, told once for everybody: the journal of its moments.

A card that compares two states of the board can't tell what happened between
them: a visit entered as its score begins and ends in one step, the darts of a
missed takeout come together with the next dart, and a new leg looks like scores
that fell. So the games say it. A fact is worked out from the start of a visit and
its darts, never from two states: whatever brought the darts, the board, the
keypad, the bot, a correction, an undo or a restart, the visit tells the same facts.

The rules of a game count the darts of a visit, see Count, the Teller makes the facts
of it, and Moments keeps those of the last visits. A fact never changes: one that a
correction made untrue goes, and what is true instead comes as a new one. Each has
an `id` that grows with every fact of the board, so whoever reads them knows what
is news without comparing anything.

The beds are named as everywhere, T20, D16, S5, 25, BULL and MISS; what a dart was
to hit has words of its own, see aim.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from typing import TYPE_CHECKING, Any, NamedTuple

from .scoring import BULL_25_50, score
from .training import hit_key

if TYPE_CHECKING:
    from .practice import PracticeGame

# The facts kept, besides those of the visit on the board, which are always all there.
KEPT_FACTS = 20
# The facts of a dart or of the takeout in the order in which they are told; what the
# game makes of the darts, such as a lost life, comes between the dart and the visit.
ORDER = {
    "dart": 0,
    "bust": 2,
    "visit": 3,
    "leg_won": 4,
    "leg_tied": 4,
    "bull_off_won": 4,
    "checkout_attempt": 4,
    "match_won": 5,
    "match_drawn": 5,
    "drill_finished": 5,
}
EFFECT = 1
# The facts of a leg that is won, and of the match with it.
LEG_FACTS = ("leg_won", "match_won", "match_drawn")
# Behind every dart: what is known only once the darts are pulled.
TAKEOUT = 99
# What a dart can be aimed at besides a number and a single bed. In the attributes of
# the games, the bull is `25` where both of its beds count and `50` where only the
# bullseye does; here `BULL` is always the bullseye.
AIMS = {"D": "any_double", "T": "any_treble", "25": "any_bull", "50": "BULL"}

# The highest visit of a board so far is told from this many points on.
TOLD_VISIT = 100

# The keys of a fact that name a seat, or a list of seats.
SEATS = ("seat", "by", "owner", "winners")


def aim(target: str | None) -> str | None:
    """What a dart is to hit, in words that no game reads in another way: a number for
    any of its beds, any_double, any_treble, any_bull, or one bed. For the targets of
    the party and the training games: in a route, 25 is a bed, the outer bull."""
    return None if target is None else AIMS.get(target, target)


class Fact(NamedTuple):
    """A fact as the rules of a game work it out.

    `at` is the dart of the visit with which it is known, from 1, None for the takeout.
    `whole` is a fact of the whole visit, such as a score that a visit without a hit
    halves, which no single dart brought."""

    kind: str
    details: dict[str, Any]
    at: int | None = None
    whole: bool = False


class Leg(NamedTuple):
    """The leg that a dart decides: the seat that wins it, the darts of the winner's side
    in it, the score checked out in X01, and how it was won, see leg_won."""

    winner: int
    darts: int
    how: str
    checkout: int | None = None


class Count(NamedTuple):
    """What a game makes of the darts of the visit, from its start."""

    # The dart that completes the visit: the third one, a bust or the deciding one.
    # None while more can be thrown.
    done: int | None
    bust: bool = False
    # The points the visit counts, and in Cricket its marks; None where the game
    # counts none in a visit.
    scored: int | None = None
    marks: int | None = None
    # What the darts did besides, such as a lost life.
    effects: tuple[Fact, ...] = ()
    leg: Leg | None = None


def finished(result: dict[str, Any]) -> dict[str, Any]:
    """A training game that ended, from its result: only Bob's 27 can be lost, and only
    a game for points has a score."""
    return {
        "completed": result.get("completed", True),
        "score": result.get("score"),
        "darts": result["darts"],
    }


def ordered(facts: list[Fact]) -> list[Fact]:
    """The facts of a visit in the order in which they happened."""
    return sorted(
        facts, key=lambda fact: (fact.at or TAKEOUT, ORDER.get(fact.kind, EFFECT))
    )


def names_seat(value: object, seat: int) -> bool:
    """Whether a seat, or a list of seats, is or has this one."""
    return seat in value if isinstance(value, list) else value == seat


def seats_without(value: Any, gone: int) -> Any:
    """A seat, or a list of seats, once the seat `gone` has left: those behind it move
    up."""
    if isinstance(value, list):
        return [seats_without(seat, gone) for seat in value]
    return value - (value > gone)


class Moments:
    """The facts of the last visits at the board, in the order in which they happened."""

    def __init__(self) -> None:
        # The entries are shared with every state that Home Assistant wrote: none
        # ever changes, see the module.
        self.told: tuple[dict[str, Any], ...] = ()
        # The highest id so far, also of a fact that is gone.
        self.last = 0
        # The visit followed last, and how many darts of it were known.
        self._known = (0, 0)

    def _next(self, now: datetime) -> int:
        """The next id: the time in milliseconds, or one more than the last. A plain
        counter would start again behind what an open card has seen, once a board is
        set up anew, a backup comes back or a power cut takes the last seconds."""
        self.last = max(self.last + 1, int(now.timestamp() * 1000))
        return self.last

    def tell(
        self,
        visit: int,
        seat: int,
        facts: list[Fact],
        darts: int,
        now: datetime,
        *,
        offset: int = 0,
        aimed: Callable[[int], str | None] = lambda _: None,
    ) -> None:
        """The facts of a visit as its darts tell them now, in their order.

        Those told before stay as they are, those that are no longer true go, and
        the others are new; `corrected` marks a new one of a dart that was known
        already. `offset` is how many darts were on the board before the visit, and
        `aimed` says what the dart at an index was to hit, asked only for a new
        dart: a dart that was told stays with what its player saw then."""
        before = [entry for entry in self.told if entry["visit"] == visit]
        known = self._known[1] if self._known[0] == visit else 0
        self._known = visit, darts
        if not before and not facts:
            return
        told = []
        for fact in ordered(facts):
            place = None if fact.whole or fact.at is None else fact.at + offset
            entry = {
                "visit": visit,
                "seat": seat,
                "type": fact.kind,
                "dart": place,
                **fact.details,
            }
            same = next(
                (item for item in before if entry.items() <= item.items()), None
            )
            if same is None:
                same = {"id": self._next(now), **entry}
                if fact.kind == "dart" and fact.at is not None:
                    same["target"] = aimed(fact.at - 1)
                if fact.at is not None and fact.at <= known:
                    same["corrected"] = True
            told.append(same)
        earlier = [entry for entry in self.told if entry["visit"] != visit]
        self._keep(earlier, told)

    def add(
        self, visit: int, seat: int, kind: str, details: dict[str, Any], now: datetime
    ) -> None:
        """A fact that a visit brought once it was booked, such as a personal best."""
        entry = {
            "id": self._next(now),
            "visit": visit,
            "seat": seat,
            "type": kind,
            "dart": None,
            **details,
        }
        self._keep(list(self.told), [entry])

    def _keep(self, earlier: list[dict[str, Any]], told: list[dict[str, Any]]) -> None:
        kept = [*earlier, *told]
        self.told = tuple(kept[-max(KEPT_FACTS, len(told)) :])

    def leave(self, seat: int, since: int) -> None:
        """A player left the match that began with the visit `since`: the seats behind
        move up, in its facts as well, and what happened to the player or by them is
        gone with them, like the facts of the matches before."""

        self.told = tuple(
            {
                key: seats_without(value, seat) if key in SEATS else value
                for key, value in entry.items()
            }
            for entry in self.told
            if entry["visit"] >= since
            and not any(names_seat(entry.get(key), seat) for key in SEATS)
        )

    def stored(self) -> dict[str, Any]:
        return {"last": self.last, "told": list(self.told)}

    def restore(self, saved: object) -> None:
        """The facts as stored; what is no fact is left out."""
        data = saved if isinstance(saved, dict) else {}
        last, told = data.get("last"), data.get("told")
        self.told = tuple(
            entry
            for entry in (told if isinstance(told, list) else [])
            if isinstance(entry, dict)
            and all(type(entry.get(key)) is int for key in ("id", "visit", "seat"))
            and isinstance(entry.get("type"), str)
        )
        self.last = max(
            [
                last if type(last) is int else 0,
                self.last,
                *(entry["id"] for entry in self.told),
            ]
        )


class Ended(NamedTuple):
    """A visit whose darts were pulled, before the game books it: its number, its seat,
    the darts before it on the board and in it, what its darts brought, and the sets of
    everybody."""

    visit: int
    seat: int
    offset: int
    darts: int
    facts: list[Fact]
    sets: list[int]


class Teller(Moments):
    """Tells what happens in the games of a board: it follows the darts of each visit
    and what the takeout decides."""

    def __init__(self, match: PracticeGame) -> None:
        super().__init__()
        self._match = match
        # The visit booked last and the seat that threw it, for what it brings besides.
        self._booked: tuple[int, int] | None = None

    def follow(self, now: datetime) -> None:
        """The darts of the visit on the board, as they are now."""
        match = self._match
        self.tell(
            match.visit_id,
            match.up + 1,
            self._facts(ended=False),
            len(match._thrown()),
            now,
            offset=match._skip,
            aimed=self._aimed,
        )

    def end(self) -> Ended:
        """The visit whose darts were pulled, before the game books it."""
        match = self._match
        return Ended(
            match.visit_id,
            match.up + 1,
            match._skip,
            len(match._thrown()),
            self._facts(ended=True),
            [player.sets for player in match.players],
        )

    def book(
        self,
        ended: Ended | None,
        events: list[tuple[str, dict[str, Any]]],
        now: datetime,
    ) -> None:
        """The visit once the game booked it, with the events that this brought; None
        for darts that no game counts."""
        self._booked = None
        if ended is None:
            return
        self._booked = ended.visit, ended.seat
        won = any(fact.kind == "leg_won" for fact in ended.facts)
        facts = [
            *ended.facts,
            *(
                Fact(kind, fact)
                for kind, details in events
                # A leg that a dart decided is told with the dart.
                if not (won and kind in LEG_FACTS)
                and (fact := self._of(kind, details, ended.sets)) is not None
            ),
        ]
        self.tell(ended.visit, ended.seat, facts, ended.darts, now, offset=ended.offset)
        # A leg that begins with the takeout has the next number already.
        self._match.visit_id = max(self._match.visit_id, ended.visit + 1)

    def best(self, best: dict[str, Any], leg: bool, now: datetime) -> None:
        """A best of the board that the visit booked last brought in a game: by the
        player who threw it, or with `leg` by the winner of the leg it ended. A new
        board beats its highest visit all the time: below 100, that is nothing to
        tell."""
        if self._booked is None:
            return
        if best["record"] == "highest_visit" and best["value"] < TOLD_VISIT:
            return
        visit, seat = self._booked
        if leg:
            seat = self._match.legs[0]["player"]
        details = {
            key: best[key] for key in ("record", "value", "previous", "previous_name")
        }
        self.add(visit, seat, "personal_best", details, now)

    # -- the facts of a visit ----------------------------------------------------

    def _facts(self, ended: bool) -> list[Fact]:
        """What the darts of the visit have brought, worked out from its start; with
        `ended`, as the visit counts now that its darts are pulled."""
        match = self._match
        thrown = match._thrown()
        if match.bulling:
            # The first dart counts, and the closest one is known with the takeout.
            count = Count(done=1) if thrown else None
        else:
            count = None if match.over else match.mode.count(ended)
        if count is None:
            return []
        facts = [
            Fact("dart", {"bed": hit_key(dart), "points": self._points(dart)}, at)
            for at, dart in enumerate(thrown, 1)
            if not dart.get("total")
        ]
        facts += count.effects
        if count.bust:
            facts.append(Fact("bust", {}, count.done))
        # Whoever is left of Killer wins without a visit of their own.
        if count.done or (ended and (thrown or count.leg is None)):
            facts.append(self._visit(thrown, count))
        if count.leg:
            facts += self._leg(count.leg, count.done)
        return facts

    def _points(self, dart: dict[str, Any]) -> int:
        """What a bed is worth in the game, whether or not the game counts it."""
        match = self._match
        x01 = isinstance(match.kind, int)
        return score(dart, match.bull_mode if x01 else BULL_25_50)

    def _aimed(self, index: int) -> str | None:
        """What the dart at this index of the visit was to hit before it landed."""
        match = self._match
        return "any_bull" if match.bulling else match.mode.aimed(index)

    def _visit(self, darts: list[dict[str, Any]], count: Count) -> Fact:
        """The visit once it is complete: darts that land after it change nothing. One
        entered as its score has all its darts at once, also those after a bust."""
        if not any(dart.get("total") for dart in darts):
            darts = darts[: count.done]
        details = {
            # Nobody knows the beds of a visit entered as its score.
            "beds": [None if dart.get("total") else hit_key(dart) for dart in darts],
            "points": sum(self._points(dart) for dart in darts),
            "scored": count.scored,
            "marks": count.marks,
            "bust": count.bust,
        }
        return Fact("visit", details, count.done, whole=True)

    def _leg(self, leg: Leg, at: int | None) -> list[Fact]:
        """The leg that a dart decides, and the match with it."""
        match = self._match
        decides, drawn = match.decision(leg.winner)
        side = {"seat": leg.winner + 1, "winners": match.side_seats(leg.winner)}
        facts = [
            Fact(
                "leg_won",
                {
                    **side,
                    "decides": decides,
                    "how": leg.how,
                    "checkout": leg.checkout,
                    "darts": leg.darts,
                },
                at,
            )
        ]
        if drawn:
            facts.append(Fact("match_drawn", {"seat": leg.winner + 1}, at))
        elif decides == "match":
            facts.append(Fact("match_won", side, at))
        return facts

    def _of(
        self, kind: str, details: dict[str, Any], sets: list[int]
    ) -> dict[str, Any] | None:
        """What the takeout decided, from an event it brought: a leg after its last
        round, a tie, the bull-off or a training game, and the match with the leg.
        `sets` are those before; None for an event that tells nothing new, such as
        whose turn it is, which the state shows."""
        if kind == "drill_finished":
            return finished(details)
        if kind == "leg_tied":
            return {}
        if kind not in (*LEG_FACTS, "bull_off_won"):
            return None
        seat: int = details["player"]
        if kind == "bull_off_won":
            return {
                "seat": seat,
                "bed": details["hit"],
                "distance": details["distance"],
            }
        if kind == "match_drawn":
            return {"seat": seat}
        side = {"seat": seat, "winners": self._match.side_seats(seat - 1)}
        if kind == "match_won":
            return side
        won_set = details["sets"] > sets[seat - 1]
        return {
            **side,
            "decides": "match" if details["match"] else "set" if won_set else "leg",
            "how": "rounds",
            "checkout": None,
            "darts": details["darts"],
        }
