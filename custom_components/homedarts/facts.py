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

import random
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, NamedTuple

from . import host
from .clock import GONE, Clock
from .evening import Evening, Share
from .sayings import CALLS, CLOSE, OFF, Scene
from .scoring import BULL_25_50, score
from .training import hit_key
from .tricks import Seen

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
    "trick": 4,
    "leg_won": 4,
    "leg_tied": 4,
    "bull_off_won": 4,
    "checkout_attempt": 4,
    "match_won": 5,
    "match_drawn": 5,
    "drill_finished": 5,
    "saying": 6,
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

# What the caller says to somebody who takes too long, told by the clock and not by a dart.
CALLED = ("wait", "wait_more", "slow")
# What no dart brings, and what the evening has heard before one: that, and what the host
# says once a match is over.
TIMED = (*CALLED, *host.AFTERWARDS)
# What comes before the darts of a visit: that, and what begins a match.
EARLY = (*TIMED, *host.OPENINGS)
# What the fact of a saying says of it.
OF_A_SAYING = ("seat", "moment", "teases", "say")

# What the facts of a bot that adapts to the players say of it: it speeds up or slackens,
# see `trend`, or stands closer to the board.
BOT_FACTS = ("bot_pace", "bot_closer")
# The seconds between the darts of the bot from which on it dawdles.
DAWDLES = 4

# What a best says of itself.
OF_A_BEST = ("record", "value", "previous", "previous_name")

# What says where a fact belongs, which the event of a trick says in other words.
PLACE_OF_FACT = ("id", "visit", "seat", "type", "dart", "corrected")

# The keys of a fact that name a seat, or a list of seats.
SEATS = ("seat", "other", "by", "owner", "winners")


def aim(target: str | None) -> str | None:
    """What a dart is to hit, in words that no game reads in another way: a number for
    any of its beds, any_double, any_treble, any_bull, or one bed. For the targets of
    the party and the training games: in a route, 25 is a bed, the outer bull."""
    return None if target is None else AIMS.get(target, target)


# What a visit or a dart can be worth, see Worth: in most games points, but strokes in
# Golf, runs in Baseball and marks in Cricket; `lives` are those that Killer takes, and
# before that a dart makes a `killer` or picks a `number`; `hits` are the targets of a game
# that goes round the board.
POINTS, MARKS, STROKES, RUNS = "points", "marks", "strokes", "runs"
LIVES, KILLER, NUMBER, HITS = "lives", "killer", "number", "hits"


class Worth(NamedTuple):
    """What a visit, or a dart of it, is worth in the game that is played: so many of what
    the game counts, whatever the beds are worth. The cards say it in their language."""

    value: int
    unit: str = POINTS

    def told(self) -> dict[str, Any]:
        return self._asdict()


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
    # What the visit is worth in the game, and each of its darts; none for darts that are
    # worth their beds.
    worth: Worth | None = None
    each: tuple[Worth, ...] = ()


class Landed(NamedTuple):
    """The visit followed last, how many darts of it there were at most, and when the
    newest of them landed, in milliseconds."""

    visit: int
    darts: int
    at: int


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


def _told(best: dict[str, Any]) -> bool:
    """Whether to tell of a best. A new board beats its highest visit all the time:
    below 100, that is nothing to tell."""
    return bool(best["record"] != "highest_visit" or best["value"] >= TOLD_VISIT)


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
        # When its newest dart landed, see land.
        self.landed = Landed(0, 0, 0)

    def _next(self, now: datetime) -> int:
        """The next id: the time in milliseconds, or one more than the last. A plain
        counter would start again behind what an open card has seen, once a board is
        set up anew, a backup comes back or a power cut takes the last seconds."""
        self.last = max(self.last + 1, int(now.timestamp() * 1000))
        return self.last

    def land(self, visit: int, darts: int, now: datetime) -> datetime:
        """The visit has so many darts now: when the newest of them landed, or for one
        without darts, when it began. Neither a look at darts that are still there, a
        correction, an undo nor a restart is a throw."""
        was = self.landed
        if was.visit != visit or darts > was.darts:
            self.landed = Landed(visit, darts, int(now.timestamp() * 1000))
        elif not darts:
            # They were none, such as a hand that the board took for a dart.
            self.landed = was._replace(darts=0)
        return self.landed_at(now)

    def landed_at(self, now: datetime | None = None) -> datetime:
        """When the newest dart of the visit followed last landed, in the time zone of
        now."""
        return datetime.fromtimestamp(self.landed.at / 1000, now.tzinfo if now else UTC)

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
        dart: a dart that was told stays with what its player saw then. The bests of the
        visit stay until somebody says how they are now, see Teller.ahead."""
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
        told += [entry for entry in before if entry["type"] == "personal_best"]
        # Before the darts came what was said to whoever took too long, and what began the
        # match.
        told[:0] = [entry for entry in before if entry.get("moment") in EARLY]
        earlier = [entry for entry in self.told if entry["visit"] != visit]
        self._keep(earlier, told)

    def tell_best(
        self, visit: int, seat: int, best: dict[str, Any], now: datetime, **more: bool
    ) -> dict[str, Any]:
        """A best of the board that a visit brought, with what `more` says of it: once,
        also where it was told with the darts and is booked now."""
        entry = {
            "visit": visit,
            "seat": seat,
            "type": "personal_best",
            "dart": None,
            **{key: best[key] for key in OF_A_BEST},
        }
        same = next((item for item in self.told if entry.items() <= item.items()), None)
        if same is None:
            same = {"id": self._next(now), **entry, **more}
            earlier = [item for item in self.told if item["visit"] != visit]
            told = [item for item in self.told if item["visit"] == visit]
            self._keep(earlier, [*told, same])
        return same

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
        return {
            "last": self.last,
            "told": list(self.told),
            "landed": list(self.landed),
        }

    def _landed_before(self) -> Landed:
        """When the darts of the last visit landed, for a store of before 2.16, by the
        numbers of its facts, which are times."""
        if not self.told:
            return Landed(0, 0, 0)
        visit = self.told[-1]["visit"]
        darts = [
            entry["id"]
            for entry in self.told
            if entry["visit"] == visit and entry["type"] == "dart"
        ]
        return Landed(visit, len(darts), max(darts, default=self.told[-1]["id"]))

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
        landed = data.get("landed")
        self.landed = (
            Landed(*landed)
            if isinstance(landed, list)
            and len(landed) == len(Landed._fields)
            and all(type(value) is int for value in landed)
            else self._landed_before()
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
    the darts before it on the board and in it, what its darts brought, the sets of
    everybody, when its newest dart landed, and what the tricks and the sayings see of
    it."""

    visit: int
    seat: int
    offset: int
    darts: int
    facts: list[Fact]
    sets: list[int]
    at: datetime
    seen: Seen | None
    scene: Scene | None


class Teller(Moments):
    """Tells what happens in the games of a board: it follows the darts of each visit
    and what the takeout decides."""

    def __init__(self, match: PracticeGame) -> None:
        super().__init__()
        self._match = match
        # The visit booked last and the seat that threw it, for what it brings besides.
        self._booked: tuple[int, int] | None = None
        # The hour on the clock at the last look at the board, None before.
        self.hour: int | None = None
        # A visit, and its tricks that the events of the board have told already.
        self._heard: tuple[int, set[str]] = (-1, set())
        # How fast the visit on the board is, see clock.py.
        self.clock = Clock()
        # The visit whose saying nobody wanted to hear: it gets no other one.
        self._hushed = -1
        # When the match was over, and how much the host has said since or left out, see
        # host.AFTER.
        self.closed: datetime | None = None
        self.after = 0

    def follow(self, now: datetime) -> list[tuple[str, dict[str, Any]]]:
        """The darts of the visit on the board, as they are now; returns the trick that
        they brought, for whoever hears of the events of the board."""
        match = self._match
        last = self.last
        self.hour = now.hour
        at = self.land(match.visit_id, len(match._thrown()), now)
        self.watch(now)
        self.clock.follow(len(match._thrown()), now)
        facts, _, _ = self._facts(at, ended=False)
        self.tell(
            match.visit_id,
            match.up + 1,
            facts,
            len(match._thrown()),
            now,
            offset=match._skip,
            aimed=self._aimed,
        )
        return self._tricks(last)

    def watch(self, now: datetime) -> None:
        """Whoever is up now has their own clock, also where no dart has told of it, as in
        a new game: nobody has waited for them yet, however long the last one stood still."""
        match = self._match
        if match.visit_id != self.clock.visit:
            self.clock = self.clock.of(match.visit_id)
            self.clock.follow(len(match._thrown()), now)

    def _tricks(self, last: int) -> list[tuple[str, dict[str, Any]]]:
        """The tricks told since the fact with this id, as events of the board: each
        once for a visit, also where the board reads a dart anew and then as before."""
        events = []
        for entry in self.told:
            if entry["type"] != "trick" or entry["id"] <= last:
                continue
            if self._heard[0] != entry["visit"]:
                self._heard = entry["visit"], set()
            if entry["trick"] in self._heard[1]:
                continue
            self._heard[1].add(entry["trick"])
            details = {key: entry[key] for key in entry if key not in PLACE_OF_FACT}
            events.append(("trick", {**self._match._who(entry["seat"] - 1), **details}))
        return events

    def end(self, now: datetime) -> Ended:
        """The visit whose darts were pulled, before the game books it."""
        match = self._match
        at = self.land(match.visit_id, len(match._thrown()), now)
        facts, seen, scene = self._facts(at, ended=True)
        return Ended(
            match.visit_id,
            match.up + 1,
            match._skip,
            len(match._thrown()),
            facts,
            [player.sets for player in match.players],
            at,
            seen,
            scene,
        )

    def book(
        self,
        ended: Ended | None,
        events: list[tuple[str, dict[str, Any]]],
        now: datetime,
    ) -> list[tuple[str, dict[str, Any]]]:
        """The visit once the game booked it, with the events that this brought; None
        for darts that no game counts. Returns the trick that only the takeout told."""
        self._booked = None
        if ended is None:
            return []
        last = self.last
        match, evening = self._match, self._match.evening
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
        scene = ended.scene
        if scene and not won:
            # What the last round of a leg decides is known only now.
            scene = self._decided(scene, facts)
            said = any(fact.kind == "saying" for fact in facts)
            hushed = ended.visit == self._hushed or self._called()
            if scene.leg and not (said or hushed):
                facts += self._new(match.sayings.of(scene), None)
        facts += self._between(facts, ended, now)
        self.tell(ended.visit, ended.seat, facts, ended.darts, now, offset=ended.offset)
        # Complete before its darts were pulled, or the end of a leg.
        whole = any(
            fact.at is not None if fact.kind == "visit" else fact.kind in LEG_FACTS
            for fact in facts
        )
        shares = Share(), Share()
        if ended.visit != evening.left_out and evening.takes(
            ended.at, ended.darts, whole
        ):
            told = self._of_visit(ended.visit)
            evening.begin(ended.at)
            if scene:
                self._book_sayings(scene, told)
            evening.book(told, match.seats_taken, match.played, ended.at)
            evening.last_at = ended.at
            shares = evening.of(match.seated(ended.seat - 1)), evening.together
        if ended.seen:
            trick = next((fact.details for fact in facts if fact.kind == "trick"), None)
            match.tricks.book(ended.seen, trick, len(ended.sets), *shares)
        if match.stakes_of(match.current) == "match":
            # What the visit changed for the others made the next dart one for the match.
            self._take_back(lambda _: True)
        # A leg that begins with the takeout has the next number already.
        match.visit_id = max(match.visit_id, ended.visit + 1)
        if match.over:
            self.closed, self.after = now, 0
        return self._tricks(last)

    def _of_visit(self, visit: int) -> list[dict[str, Any]]:
        return [entry for entry in self.told if entry["visit"] == visit]

    def evening(self) -> Evening:
        """The evening with what the visit on the board has brought so far."""
        match, evening = self._match, self._match.evening
        if match.visit_id == evening.left_out:
            return evening
        # What the caller says to whoever has not thrown begins no evening.
        facts = [
            fact for fact in self._of_visit(match.visit_id) if fact["type"] != "saying"
        ]
        at = self.landed_at()
        return evening.with_visit(facts, match.seats_taken, match.played, at)

    def best(self, best: dict[str, Any], leg: bool, now: datetime) -> None:
        """A best of the board that the visit booked last brought in a game: by the
        player who threw it, or with `leg` by the winner of the leg it ended."""
        if self._booked is None or not _told(best):
            return
        visit, seat = self._booked
        if leg:
            seat = self._match.legs[0]["player"]
        self.tell_best(visit, seat, best, now)

    def tell_of_bot(
        self, seat: int, kind: str, details: dict[str, Any], now: datetime
    ) -> None:
        """What the visit booked last did to the bot in this seat: it speeds up or
        slackens with its players, or steps closer to the board."""
        assert self._booked is not None
        visit, _ = self._booked
        entry = {"id": self._next(now), "visit": visit, "seat": seat, "type": kind}
        self._keep(list(self.told), [{**entry, "dart": None, **details}])

    def complete(self) -> dict[str, Any] | None:
        """The visit on the board as it was told, once nothing more can be thrown in it;
        None before, and for one that went too far."""
        facts = self._of_visit(self._match.visit_id)
        visit = next((fact for fact in facts if fact["type"] == "visit"), None)
        return None if visit is None or visit["bust"] else visit

    def wins_leg(self) -> bool:
        """Whether a dart of the visit on the board has decided the leg."""
        facts = self._of_visit(self._match.visit_id)
        return any(fact["type"] == "leg_won" for fact in facts)

    def ahead(self, bests: list[tuple[int, dict[str, Any]]], now: datetime) -> None:
        """The bests that the visit on the board brings once it is booked, each with its
        seat: told with the dart that sets them. Those that a correction took back go."""
        visit = self._match.visit_id
        more = {"corrected": True} if (self.complete() or {}).get("corrected") else {}
        now_told = [
            self.tell_best(visit, seat, best, now, **more)
            for seat, best in bests
            if _told(best)
        ]
        self.told = tuple(
            entry
            for entry in self.told
            if entry["visit"] != visit
            or entry["type"] != "personal_best"
            or entry in now_told
        )

    # -- the facts of a visit ----------------------------------------------------

    def _facts(
        self, at: datetime, ended: bool
    ) -> tuple[list[Fact], Seen | None, Scene | None]:
        """What the darts of the visit have brought, worked out from its start, and the
        visit as the tricks and the sayings see it once it is complete; with `ended`, as
        the visit counts now that its darts are pulled. `at` is when the newest one
        landed: they may be pulled much later."""
        match = self._match
        thrown = match._thrown()
        if match.bulling:
            # One dart counts, and the closest one is known with the takeout.
            counted = match.bull_dart
            done = None if counted is None else counted + 1
            count = Count(done=done) if thrown else None
        else:
            count = None if match.over else match.mode.count(ended)
        if count is None:
            return [], None, None
        seen = scene = None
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
            visit = self._visit(thrown, count)
            facts.append(visit)
            if not match.bulling:
                seen = self._seen(visit, count, at)
                if trick := match.tricks.of(seen):
                    facts.append(Fact("trick", trick, count.done, whole=True))
        if count.leg:
            facts += self._leg(count.leg, count.done)
        if thrown and self._called():
            facts += self._at_last(match.up + 1, at)
        if seen and match.mode.playing:
            scene = self._decided(self._scene(seen), facts)
            facts += self._say(scene, count.done)
        return facts, seen, scene

    # -- the sayings, see sayings.py ---------------------------------------------

    def _scene(self, seen: Seen) -> Scene:
        """A visit with the game around it."""
        match = self._match
        side = match._side(match.current)
        left: list[int] = []
        bot = 0 if match.bot_seat is None else match.bot_seat + 1
        bot_next = bot if bot and match.following(None) == bot else None
        if seen.left is not None:
            left = [player.remaining for player in match.players]
            for seat in side:
                left[seat] = seen.left
        starts = match._starts() if left else []
        played = max(
            (1 - score / start for score, start in zip(left, starts, strict=True)),
            default=0,
        )
        return Scene(
            seen,
            match.seats_taken,
            match.evening,
            match.sayings.tale(match.serial, seen.seat, seen.leg),
            [seat + 1 for seat in range(len(match.players)) if seat not in side],
            left,
            rematch=match.visit_id == match._first_visit
            and match.sayings.again(match.seats_taken),
            fast=self.clock.fast(
                match.visit_id,
                match.evening.share(match.seated(seen.seat - 1), seen.now),
            ),
            match_dart=self._match_dart(left),
            tension=match.tension(played),
            bot_next=bot_next,
            boots=not match.tricks.story(match.serial, bot).visits,
            dawdles=match.bot_delay >= DAWDLES,
            pace=self._bot_changed(seen.seat) if seen.bot else None,
        )

    def _match_dart(self, left: list[int]) -> bool:
        """Whether the next dart can win the match for whoever throws next. In X01 a
        score that is close to a finish is enough; elsewhere what the visit on the board
        changes for the others is known with the takeout, see book."""
        match = self._match
        following = match.following(None)
        if following is None:
            return False
        if left:
            wins = match.decision(following - 1)[0] == "match"
            return wins and left[following - 1] <= CLOSE
        return match.stakes_of(following - 1) == "match"

    def _bot_changed(self, seat: int) -> str | None:
        """What has become of the bot in this seat since its visit before: up, down or
        closer."""
        for fact in reversed(self.told):
            if fact["visit"] < self._match._first_visit:
                break
            if fact["type"] in BOT_FACTS:
                return str(fact.get("trend", "closer"))
            before = fact["visit"] != self._match.visit_id
            if before and fact["type"] == "visit" and fact["seat"] == seat:
                break
        return None

    @staticmethod
    def _decided(scene: Scene, facts: list[Fact]) -> Scene:
        """The same with the leg that is won, and the match with it."""
        leg = next((fact.details for fact in facts if fact.kind == "leg_won"), None)
        if leg is None:
            return scene
        won = any(fact.kind == "match_won" for fact in facts)
        drawn = any(fact.kind == "match_drawn" for fact in facts)
        return replace(scene, leg=None if drawn else leg, match=won, match_dart=False)

    def _say(self, scene: Scene, at: int | None) -> list[Fact]:
        """What the caller says to a visit; one that began with a call or with the match
        has had enough. It is chosen once: as long as the darts are the same, the visit
        keeps what was said, and where that was taken back, there is nothing in its
        place."""
        seen = scene.seen
        told = self._of_visit(seen.visit)
        opened = any(fact.get("moment") in host.OPENINGS for fact in told)
        if opened or self._called() or seen.visit == self._hushed:
            return []
        for fact in told:
            if fact["type"] == "visit" and fact["beds"] == seen.beds:
                return self._said(at, whole=True)
        return self._new(self._match.sayings.of(scene), at)

    @staticmethod
    def _new(told: dict[str, Any] | None, at: int | None) -> list[Fact]:
        return [Fact("saying", told, at, whole=True)] if told else []

    def _said(self, at: int | None, *, whole: bool) -> list[Fact]:
        """What was said in the visit on the board, besides what came before its darts."""
        return [
            Fact("saying", {key: fact[key] for key in OF_A_SAYING}, at, whole=whole)
            for fact in self._of_visit(self._match.visit_id)
            if fact["type"] == "saying" and fact["moment"] not in EARLY
        ]

    def _speak(
        self, moment: str, seat: int, now: datetime, at: int | None
    ) -> list[Fact]:
        match = self._match
        seats = match.seats_taken
        told = match.sayings.told(moment, seats, seat, match.visit_id, now)
        return [Fact("saying", told, at)] if told else []

    def _at_last(self, seat: int, now: datetime) -> list[Fact]:
        """The first dart of whoever was called is greeted, once, and never before one
        that can win the match."""
        told = self._of_visit(self._match.visit_id)
        if self._match.stakes() == "match":
            return []
        if any(fact["type"] == "dart" for fact in told):
            return self._said(1, whole=False)
        return self._speak("at_last", seat, now, 1)

    def settle(self, now: datetime) -> None:
        """The people at the board chose what they want to hear: a saying that they don't
        want any more is taken back, so whoever says it falls silent."""
        match = self._match
        seats = match.seats_taken
        self._take_back(lambda fact: not match.sayings.allows(fact, seats, now))

    def _take_back(self, unwanted: Callable[[dict[str, Any]], bool]) -> None:
        """Takes sayings of this match back; no other one comes in their place."""
        gone = [
            fact
            for fact in self.told
            if fact["type"] == "saying"
            and fact["visit"] >= self._match._first_visit
            and unwanted(fact)
        ]
        if gone:
            self._hushed = gone[-1]["visit"]
            self.told = tuple(fact for fact in self.told if fact not in gone)

    def _called(self) -> bool:
        """Whether the caller has asked where the player of the visit is."""
        told = self._of_visit(self._match.visit_id)
        return any(fact.get("moment") in ("wait", "wait_more") for fact in told)

    def _book_sayings(self, scene: Scene, told: list[dict[str, Any]]) -> None:
        """What was said with a visit that is over, and how fast it was."""
        match, visit = self._match, scene.seen.visit
        match.sayings.book(
            scene,
            [
                fact
                for fact in told
                if fact["type"] == "saying" and fact["moment"] not in TIMED
            ],
        )
        self.clock.book(visit, match.evening.of(scene.seats[scene.seen.seat - 1]))

    def due(self, now: datetime) -> datetime | None:
        """When the player at the board has taken so long that the caller asks; None
        while nobody waits for a dart, and before one that can win the match."""
        match, evening = self._match, self._match.evening
        if match.over:
            return self._due_after(now)
        if (
            match.sayings.settings.pace == OFF
            or not match.mode.playing
            or match.bulling
            or match.bot_up
            or evening.last_at is None
            or now - evening.last_at > GONE
            or any(fact["type"] == "visit" for fact in self._of_visit(match.visit_id))
            or match.stakes() == "match"
        ):
            return None
        share = evening.share(match.seated(match.current), now)
        if self.clock.darts and share.moments.get("slow"):
            # Some can't let go of a dart, and it hurts to hear of it again.
            return None
        return self.clock.due(share)

    def call(self, now: datetime) -> bool:
        """The caller asks where the player at the board is, or about the dart in the
        hand, or the host has something to say after a match; whether anything was
        said."""
        match, clock = self._match, self.clock
        if match.over:
            return self._after(now)
        settings, seat = match.sayings.settings, match.current + 1
        moment = "slow" if clock.darts else "wait_more" if clock.called else "wait"
        clock.nudged = clock.nudged or bool(clock.darts)
        clock.called += not clock.darts
        # Not always, and one that wasn't called at first isn't later either.
        chance = match.sayings.luck(match.visit_id).random()
        if chance >= CALLS[settings.pace]:
            return False
        facts = self._speak(moment, seat, now, None)
        for fact in facts:
            self._add(fact.details, now)
            match.sayings.heard(fact.details, match.seats_taken)
            share = match.evening.of(match.seated(match.current))
            share.came_to(moment)
            clock.rest(share)
        return bool(facts)

    def _add(self, told: dict[str, Any], now: datetime) -> None:
        """A saying that no dart brought, before the first one of the visit."""
        entry = {
            "id": self._next(now),
            "visit": self._match.visit_id,
            "seat": told["seat"],
            "type": "saying",
            "dart": None,
            **told,
        }
        self._keep(list(self.told), [entry])

    # -- the host, see host.py ---------------------------------------------------

    def _host(
        self,
        moment: str,
        true: dict[str, tuple[int, ...]],
        visit: int,
        now: datetime,
        chances: dict[str, float] | None = None,
    ) -> dict[str, Any] | None:
        """What the host says of a moment of which this is true; not always, where there
        are chances for it."""
        match = self._match
        sayings, seats = match.sayings, match.seats_taken
        often = sayings.settings.pace
        if often == OFF:
            return None
        if chances and true.keys().isdisjoint(host.SURE):
            luck = random.Random(f"{sayings.luck(visit).random()}.{moment}.whether")
            if luck.random() >= chances[often]:
                return None
        room = match.room()
        true = {**true, **({"room": ()} if room else {})}
        stage = host.Stage(seats, now, true, room, match.bot_up)
        return host.speak(sayings, moment, stage, visit)

    def speaks(self, now: datetime) -> float:
        """For how many seconds more a bot waits before it throws the first dart of a leg:
        what the host says there, nobody could hear to its end otherwise."""
        told = next((fact for fact in self.told[::-1] if fact["type"] == "saying"), {})
        if told.get("moment") not in (*host.OPENINGS, host.BREAK):
            return 0
        since: float = now.timestamp() - told["id"] / 1000
        if since >= host.WAITS:
            return 0
        return max(0, host.takes(told["say"].values()) - since)

    def open(self, now: datetime) -> bool:
        """A match begins and nobody has thrown: the host welcomes everybody, or says who
        plays. Where somebody still chooses the game, once is enough. The first visit
        books it, see book. Whether anything was said."""
        match, evening = self._match, self._match.evening
        if (
            not match.mode.playing
            or match.over
            or match._thrown()
            or match.visit_id == self._hushed
            or (self.told and self.told[-1].get("moment") in host.OPENINGS)
        ):
            return False
        seats, teams = match.seats_taken, match._teamed()
        true = host.opening(seats, match.sayings, match.profiles, now, teams)
        first = evening.new(now)
        moment = host.WELCOME if first else host.MATCH
        chances = None if first else host.OPENS
        told = self._host(moment, true, match.visit_id, now, chances)
        if told:
            self._add(told, now)
            if "returned" in host.asked_for(told["say"].values()):
                evening.welcomed = now
        return told is not None

    def _between(self, facts: list[Fact], ended: Ended, now: datetime) -> list[Fact]:
        """What the host says of the match once a leg is over and the darts are pulled,
        where nobody has just heard something about the dart that won it."""
        match = self._match
        leg = next((fact.details for fact in facts if fact.kind == "leg_won"), None)
        players = len(match.players)
        if leg is None or match.over or players < 2:
            return []
        behind = match.sayings.trail(match.serial, [one.legs for one in match.players])
        true = host.room(match.seats_taken, match.evening, now)
        if all(match.decision(seat) == ("match", False) for seat in range(players)):
            true["decider"] = ()
        if players == 2 and match.sets_to_win == 1:
            legs = [one.legs for one in match.players]
            winner = leg["seat"] - 1
            true = host.between(true, legs, match.legs_to_win, behind, winner)
        if isinstance(match.kind, int):
            seat = match.legs[0]["player"]
            if pace := host.pace(match.legs[0], match.mode.start(seat - 1)):
                true[pace] = (seat,)
        said = any(fact.kind == "saying" for fact in facts)
        if ended.visit == self._hushed or (said and now - ended.at < host.APART):
            return []
        told = self._host(host.BREAK, true, ended.visit, now, host.BREAKS)
        return [Fact("saying", told, whole=True)] if told else []

    def _full(self) -> bool:
        """Whether the evening is one that ends with a good night."""
        evening = self._match.evening
        began, last = evening.began, evening.last_at
        if began is None or last is None or evening.matches < host.FULL:
            return False
        return last - began >= host.LONG

    def end_evening(self, now: datetime) -> None:
        """Somebody ends the evening after its last match: the host says good night, if
        they are still there and he hasn't yet."""
        match, evening = self._match, self._match.evening
        last, night = evening.last_at, evening.good_night
        if (
            (match.over or not match.mode.playing)
            and self._full()
            and last is not None
            and now - last < host.THERE
            and (night is None or night < last)
        ):
            self._good_night(now)
        self.closed = None

    def _good_night(self, now: datetime) -> bool:
        match = self._match
        true = host.closing(match.seats_taken, match.evening, 0, False, now)
        if said := self._tell_after(host.BYE, true, now):
            match.evening.good_night = now
        return said

    def _due_after(self, now: datetime) -> datetime | None:
        """When the host has something to say once a match is over and nobody has begun
        another one: he asks for it, and much later he says good night to a long
        evening."""
        if (
            self.closed is None
            or self.after >= len(host.AFTER)
            or self._match.sayings.settings.pace == OFF
        ):
            return None
        moment, wait = host.AFTER[self.after]
        due = self.closed + wait
        if (moment == host.BYE and not self._full()) or now - due > host.MISSED:
            return None
        return due

    def _after(self, now: datetime) -> bool:
        """What is due after a match; whether anything was said."""
        match, (moment, _) = self._match, host.AFTER[self.after]
        self.after += 1
        if moment == host.BYE:
            return self._good_night(now)
        seats, near = match.seats_taken, False
        winner = 0 if match.winner is None else match.winner + 1
        if winner and len(seats) == 2 and match.sets_to_win == 1:
            # The other one missed a double of the last leg, which was one for the match.
            other = 2 - winner
            needed = match.players[other].legs == match.legs_to_win - 1
            near = needed and match.sayings.missed(match.serial, other + 1) > 0
        true = host.closing(seats, match.evening, winner, near, now)
        return self._tell_after(host.NEXT, true, now, host.ASKS)

    def _tell_after(
        self,
        moment: str,
        true: dict[str, tuple[int, ...]],
        now: datetime,
        chances: dict[str, float] | None = None,
    ) -> bool:
        """Says something once a match is over, which no visit books."""
        match = self._match
        told = self._host(moment, true, match.visit_id, now, chances)
        if told:
            self._add(told, now)
            match.sayings.heard(told, match.seats_taken)
        return told is not None

    def _seen(self, visit: Fact, count: Count, now: datetime) -> Seen:
        """The visit as the tricks see it, see tricks.py."""
        match, seat, beds = self._match, self._match.current, visit.details["beds"]
        return Seen(
            match=match.serial,
            leg=match.leg_number,
            visit=match.visit_id,
            seat=seat + 1,
            kind=match.kind,
            now=now,
            beds=beds,
            places=[match._position(at) for at in range(len(beds))],
            aims=[match.mode.aimed(at) for at in range(len(beds))],
            points=visit.details["points"],
            scored=count.scored,
            marks=count.marks,
            bust=count.bust,
            bot=match.bot_up,
            effects=count.effects,
            won=count.leg is not None,
            darts=match.players[seat].match_darts,
            **match.mode.standing(count),
            **match.tricks.before(match.serial, match.seated(seat), now),
        )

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
            "worth": count.worth.told() if count.worth else None,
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
