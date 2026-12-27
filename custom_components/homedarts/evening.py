"""The evening at a board: what its games have brought so far, for whoever builds on it.

A party remembers more than one match: who has won how often, the second breakfast, the
180 of an hour ago. So the board keeps it, once for every screen, and no skin has to
count. An evening begins with the first dart of a game and goes on over all of them,
over a restart as well. Whoever throws after six quiet hours begins another one, and
until then the last evening stays to look at.

It is fed with the facts of the visits, see facts.py, and only once a visit is over; what
the visit on the board has brought so far is added for whoever asks, also where it is
the first one of another evening. So a correction has nothing to take back, an undo
brings the evening back with the rest of the game, and neither darts that stay in the
board overnight nor a hand that the board takes for a dart end an evening.

Everybody has a share of it, with a key that stays the same whatever the player is
called and wherever they sit. A player is found by the name, in any upper and lower
case, and a guest without one by the seat, which moves along when the players do. The
bot has its legs and matches, so that it is true who leads, and nothing else.
"""

from __future__ import annotations

import copy
from collections.abc import Callable, Iterable, Sequence
from dataclasses import asdict, dataclass, field, replace
from datetime import UTC, datetime, timedelta
from typing import Any, NamedTuple, Self

from .darts import valid
from .moments import parse_moment, stamp
from .profiles import clean_name

# An evening ends once nobody has thrown for so long.
QUIET = timedelta(hours=6)
# So many matches make one that somebody can win.
SOME = 2
# What the cards get of the surprises, the newest for each level of them, and of the big
# moments: each of them once for a player. The store keeps them all.
SHOWN_TRICKS = 24
SHOWN_MOMENTS = 32
# The big visits by their points, the greatest first, and the finish that is one.
VISITS = ((180, "visit_180"), (140, "visit_140"), (100, "visit_100"))
FINISH = 100
NINE_MARKS = 9
# The training game that is played for the points of its visits, as X01 is.
FOR_POINTS = "treble_20"


class Seat(NamedTuple):
    """Who sits in a seat, counted from 0: the name, None without one, or the bot, and
    the number that the scoreboard calls a guest by, from 1."""

    place: int
    name: str | None
    bot: bool = False
    number: int = 0


def key_of(name: str) -> str:
    """A name is one player in any upper and lower case."""
    return clean_name(name).casefold()


def only_numbers(counts: dict[str, Any]) -> None:
    for key in [
        key for key, value in counts.items() if type(value) not in (int, float)
    ]:
        del counts[key]


class Kept:
    """What the store keeps of a player."""

    @classmethod
    def restored(cls, saved: object) -> Self:
        """As stored; a part that isn't what it should be begins anew."""
        data = saved if isinstance(saved, dict) else {}
        made = cls()
        for name, usual in vars(made).items():
            value = data.get(name)
            if type(value) is not type(usual):
                continue
            # An undo comes back to the store more than once: it stays as it is.
            setattr(made, name, dict(value) if isinstance(value, dict) else value)
        return made


@dataclass
class Share(Kept):
    """What an evening brought a player so far, over all its games."""

    # The same for the whole evening.
    key: str = ""
    # As the player is written; nothing for a guest, who has a number, and for the bot.
    name: str = ""
    guest: int = 0
    bot: bool = False
    # Of a guest: the seat of the first dart, from 1, by which their dart looks as it does,
    # the number on the scoreboard, which is theirs until another guest throws under it, and
    # the dart as they dressed it.
    seat: int = 0
    number: int = 0
    dart: dict[str, str] = field(default_factory=dict)
    # Whether the player has thrown or won: before, there is only an account below.
    here: bool = False
    # Legs and matches won against somebody, and the most points of a visit.
    legs: int = 0
    matches: int = 0
    highest: int = 0
    # How well the player throws now, see form.py.
    form: dict[str, float] = field(default_factory=dict)
    # How often each trick came, in the order in which they came last.
    came: dict[str, int] = field(default_factory=dict)
    # For each level of the tricks: what the cheers and the teasing add up to, the
    # visits since the last trick, how many that tease came in a row, the last trick, and
    # the last one that whoever wants no teasing saw.
    account: dict[str, int] = field(default_factory=dict)
    quiet: dict[str, int] = field(default_factory=dict)
    teased: dict[str, int] = field(default_factory=dict)
    last: dict[str, str] = field(default_factory=dict)
    kind: dict[str, str] = field(default_factory=dict)
    # How often each moment of the sayings came, and whether the last one teased.
    moments: dict[str, int] = field(default_factory=dict)
    mocked: bool = False
    # The usual seconds to the first dart and between two, see clock.py.
    pace: dict[str, float] = field(default_factory=dict)

    @classmethod
    def restored(cls, saved: object) -> Self:
        made = super().restored(saved)
        kept = (made.form, made.came, made.account, made.quiet, made.teased)
        for counts in (*kept, made.moments, made.pace):
            only_numbers(counts)
        for names in (made.last, made.kind):
            names.update({key: str(name) for key, name in names.items()})
        made.dart = valid(made.dart) or {}
        return made

    def came_to(self, moment: str) -> None:
        """One more of a moment of the sayings."""
        self.moments[moment] = self.moments.get(moment, 0) + 1

    def join(self, other: Share) -> None:
        """Takes over what another share of the same player has; the form, the accounts
        of the tricks and the pace are those of the other one, who threw last."""
        self.here = self.here or other.here
        self.legs += other.legs
        self.matches += other.matches
        self.highest = max(self.highest, other.highest)
        for trick, times in other.came.items():
            self.came[trick] = self.came.get(trick, 0) + times
        self.form = other.form or self.form
        for moment, times in other.moments.items():
            self.moments[moment] = self.moments.get(moment, 0) + times
        self.account, self.quiet = other.account, other.quiet
        self.teased = other.teased
        self.last, self.kind = other.last, other.kind
        self.mocked, self.pace = other.mocked, other.pace or self.pace


type Entries = tuple[dict[str, Any], ...]


def _folded(entries: Iterable[dict[str, Any]]) -> Entries:
    """One entry for each thing and player, in the order in which they came last. The
    states of Home Assistant share them, so none ever changes."""
    found: dict[tuple[object, ...], dict[str, Any]] = {}
    for entry in entries:
        what = tuple(entry.get(part) for part in ("trick", "type", "level", "key"))
        if before := found.pop(what, None):
            entry = {**entry, "times": before["times"] + entry["times"]}
            for best in ("golden", "value"):
                if best in before:
                    entry[best] = max(before[best], entry[best])
        found[what] = entry
    return tuple(found.values())


def _newest_of_each_level(entries: Entries) -> Entries:
    """The tricks that the cards get: a scoreboard that shows only the rare ones loses
    none of them to those that it never showed."""
    shown, levels = [], dict[str, int]()
    for entry in reversed(entries):
        level = entry["level"]
        levels[level] = levels.get(level, 0) + 1
        if levels[level] <= SHOWN_TRICKS:
            shown.append(entry)
    return tuple(reversed(shown))


def _entries(saved: object, *names: str) -> Entries:
    """Those of a store that are what they should be."""
    return tuple(
        entry
        for entry in (saved if isinstance(saved, list) else [])
        if isinstance(entry, dict)
        and all(isinstance(entry.get(name), str) for name in (*names, "key"))
        and all(type(entry.get(name)) is int for name in ("times", "at"))
        and type(entry.get("golden", entry.get("value", 0))) in (bool, int)
    )


def _count(value: object) -> int:
    return value if type(value) is int and value >= 0 else 0


# When the evening began, the darts by the keys, the guests by their seats and what waits.
type Dresses = tuple[
    datetime | None,
    dict[str, dict[str, str]],
    dict[int, str],
    dict[int, tuple[dict[str, str], datetime]],
]


class Evening:
    """The evening of a board."""

    def __init__(self) -> None:
        # When its first dart landed, and when that of its last visit did.
        self.began: datetime | None = None
        self.last_at: datetime | None = None
        # Legs that were played to their end, and matches.
        self.legs = 0
        self.matches = 0
        # What it brought each player, by the key, in the order in which they came, and
        # everybody together.
        self.shares: dict[str, Share] = {}
        self.together = Share()
        # The guests without a name by the seat, from 0, and how many players and guests
        # there were, for the next key and the next number.
        self.guests: dict[int, str] = {}
        # The darts that guests dressed before their first one landed, by the seat, and
        # when: they wait for the evening that it begins.
        self.waiting: dict[int, tuple[dict[str, str], datetime]] = {}
        self.players = 0
        self.unnamed = 0
        # The tricks that were told, for each level, and the big moments.
        self.tricks: Entries = ()
        self.moments: Entries = ()
        # The sayings that were said, by their identifiers, the visits since the last
        # one, and who heard it, by the key, how many in a row; see sayings.py.
        self.said: dict[str, int] = {}
        self.waited = 0
        self.hears = ""
        self.in_a_row = 0
        # Who played the last match that somebody won, by their keys, who won it, and how
        # many in a row against the same ones.
        self.rivals: list[str] = []
        self.won_by = ""
        self.streak = 0
        # The matches of two that each has won against the other one, by both keys as in
        # "2>1".
        self.duels: dict[str, int] = {}
        # Who won the most matches of the evening before, by the name, and who was the first
        # to win against them in this one, by the key.
        self.champion = ""
        self.stopped_by = ""
        # When the host said good night, and when he welcomed them back after a break.
        self.good_night: datetime | None = None
        self.welcomed: datetime | None = None
        # The visit that was on the board when somebody began a new evening by hand, and
        # when a dart was gone at once after so many quiet hours, see takes.
        self.left_out: int | None = None
        self.doubt: datetime | None = None

    # -- begin and end ---------------------------------------------------------------

    def over(self, at: datetime) -> bool:
        """Whether nobody had thrown for so long that a dart at this time begins another
        one."""
        signs = [sign for sign in (self.began, self.last_at) if sign is not None]
        return self._over(max(signs, default=None), at) is not False

    def new(self, at: datetime) -> bool:
        """Whether a dart at this time is the first one of an evening."""
        return self.began is None or self.over(at)

    @staticmethod
    def _over(sign: datetime | None, at: datetime) -> bool | None:
        """Whether this sign of somebody is too long ago; None without one. In UTC: the
        difference of two times of one zone ignores its change of the hour."""
        if sign is None:
            return None
        return at.astimezone(UTC) - sign.astimezone(UTC) > QUIET

    def clear(self, visit: int | None = None) -> None:
        """Forgets it, with the visit on the board. When the last visit was stays, which
        tells whether a match goes on past midnight."""
        if self.began:
            self.champion = self.best()
        self.began, self.legs, self.matches = None, 0, 0
        self.shares, self.together, self.guests = {}, Share(), {}
        self.waiting = {}
        self.players = self.unnamed = 0
        self.tricks, self.moments = (), ()
        self.said, self.waited, self.hears, self.in_a_row = {}, 0, "", 0
        self.rivals, self.won_by, self.streak = [], "", 0
        self.duels, self.stopped_by = {}, ""
        self.good_night = self.welcomed = None
        self.left_out, self.doubt = visit, None

    def takes(self, at: datetime, darts: int, whole: bool) -> bool:
        """Whether a visit is a part of this evening or begins another. One that is
        passed is no throw. And a dart that is gone before the visit was complete can be
        a hand in the morning, for which nobody loses the last evening; a second one is
        somebody who plays."""
        if whole or not self.over(at):
            return True
        sure = self.began is None or self._over(self.doubt, at) is False
        if darts:
            self.doubt = at
        return sure and darts > 0

    def begin(self, at: datetime) -> None:
        """A visit whose newest dart landed then: the first one of an evening, or one
        more."""
        if self.over(at):
            waiting = self.waiting.items()
            self.clear()
            self.waiting = {
                place: (dart, since)
                for place, (dart, since) in waiting
                if not self._over(since, at)
            }
        if self.began is None:
            self.began = at

    def best(self) -> str:
        """The name of whoever won the most matches of an evening with more than one."""
        leaders = self.leaders()
        if len(leaders) != 1 or self.matches < SOME:
            return ""
        best = self.shares[leaders[0]]
        return "" if best.bot else best.name

    def last_champion(self, at: datetime) -> str:
        """Who won the evening before the one of a dart at this time."""
        return self.best() if self.began and self.over(at) else self.champion

    def won(self, shares: Iterable[Share], winner: Share) -> None:
        """A match was won, against these."""
        rivals = sorted(share.key for share in shares)
        again = (rivals, winner.key) == (self.rivals, self.won_by)
        self.streak = self.streak + 1 if again else 1
        self.rivals, self.won_by = rivals, winner.key

    def duel(self, share: Share, other: Share) -> int:
        """How often the first has won against the second this evening, just the two."""
        return self.duels.get(f"{share.key}>{other.key}", 0)

    # -- the players -----------------------------------------------------------------

    def known(self, seat: Seat) -> Share | None:
        """The share of who sits there, if they have one."""
        if seat.name is None and not seat.bot:
            return self.shares.get(self.guests.get(seat.place, ""))
        key = key_of(seat.name or "")
        for share in self.shares.values():
            if share.bot if seat.bot else share.name and key_of(share.name) == key:
                return share
        return None

    def share(self, seat: Seat, at: datetime) -> Share:
        """What the evening brought a player before a visit at this time."""
        return Share() if self.over(at) else self.known(seat) or Share()

    def names(self, at: datetime) -> list[str]:
        """Everybody with a name who has played before a visit at this time, also those
        who sit out the match."""
        if self.over(at):
            return []
        return [
            share.name for share in self.shares.values() if share.name and not share.bot
        ]

    def everybody(self, at: datetime) -> Share:
        """What it brought all of them together before that."""
        return Share() if self.over(at) else self.together

    def of(self, seat: Seat) -> Share:
        """The share of who sits there, which begins now where there was none."""
        share = self.known(seat)
        if share is None:
            self.players += 1
            share = Share(key=str(self.players), name=seat.name or "", bot=seat.bot)
            self.shares[share.key] = share
            if seat.name is None and not seat.bot:
                self.unnamed += 1
                share.guest, share.seat = self.unnamed, seat.place + 1
                self.guests[seat.place] = share.key
                share.dart, _ = self.waiting.pop(seat.place, ({}, None))
        return share

    def _here(self, seat: Seat) -> Share:
        """The share of somebody who takes part."""
        share = self.of(seat)
        share.here, share.name = True, seat.name or ""
        self.number(seat)
        return share

    def number(self, seat: Seat) -> None:
        """The guest in this seat goes by the number on the scoreboard, also once they
        have left; whoever had it in a match before has none any more."""
        share = self.known(seat)
        if share and share.guest:
            for other in self.shares.values():
                other.number = 0 if other.number == seat.number else other.number
            share.number = seat.number

    def move(self, places: dict[int, int]) -> None:
        """The players sit elsewhere, from these places to others."""
        self.guests = {
            places.get(place, place): key for place, key in self.guests.items()
        }
        self.waiting = {
            places.get(place, place): dart for place, dart in self.waiting.items()
        }

    def dress(self, place: int, dart: dict[str, str], now: datetime) -> None:
        """The dart of the guest in this seat, in this evening or in the one that begins
        with the next visit."""
        share = self.known(Seat(place, None))
        self.waiting.pop(place, None)
        if dart and (share is None or self.over(now)):
            self.waiting[place] = dart, now
        if share is not None:
            share.dart = dart

    def dart_of(self, seat: Seat) -> dict[str, str]:
        """The dart that the guest in this seat dressed; empty without one."""
        if seat.place in self.waiting:
            return self.waiting[seat.place][0]
        share = self.known(seat)
        return share.dart if share else {}

    def dresses(self) -> Dresses:
        """The darts of the guests, to have them again after an undo."""
        darts = {key: share.dart for key, share in self.shares.items()}
        return self.began, darts, dict(self.guests), dict(self.waiting)

    def dress_again(self, dresses: Dresses, now: datetime) -> None:
        """After an undo, what the guests have chosen until then. Whoever has not thrown
        any more waits with it for the first dart, in the seat they have."""
        began, darts, guests, waiting = dresses
        here = self.shares if began == self.began else {}
        for key, share in here.items():
            share.dart = darts.get(key, share.dart)
        gone = {place: key for place, key in guests.items() if key not in here}
        self.waiting = {
            **{place: (darts[key], now) for place, key in gone.items() if darts[key]},
            **waiting,
        }

    def _find(self, name: str) -> Share | None:
        return self.known(Seat(0, name)) if key_of(name) else None

    def knows(self, name: str) -> bool:
        """Whether a player with this name was there."""
        return self._find(name) is not None

    def forget(self, name: str) -> None:
        """The share of a player who is deleted, whose name nothing keeps."""
        share = self._find(name)
        if key_of(name) == key_of(self.champion):
            self.champion = ""
        if share is None:
            return
        del self.shares[share.key]
        self._moved(share.key)
        for entries in ("tricks", "moments"):
            kept = [one for one in getattr(self, entries) if one["key"] != share.key]
            setattr(self, entries, tuple(kept))

    def _moved(self, key: str, to: str = "") -> None:
        """A share is gone, or now that of somebody else, who then has its wins, unless
        they played against each other."""
        duels, self.duels = self.duels, {}
        for pair, times in duels.items():
            two = [to if one == key else one for one in pair.split(">")]
            if all(two) and two[0] != two[1]:
                kept = ">".join(two)
                self.duels[kept] = self.duels.get(kept, 0) + times
        if self.stopped_by == key:
            self.stopped_by = to
        if key not in self.rivals:
            return
        if not to or to in self.rivals:
            self.rivals, self.won_by, self.streak = [], "", 0
            return
        self.rivals = sorted(to if one == key else one for one in self.rivals)
        self.won_by = to if self.won_by == key else self.won_by

    def rename(self, name: str, new_name: str) -> None:
        """The evening of a player goes on under a new name."""
        if key_of(name) == key_of(self.champion):
            self.champion = new_name
        self._call(self._find(name), new_name)

    def name(self, place: int, name: str) -> None:
        """The guest in this seat has a name now, and stays the same person."""
        self._call(self.shares.get(self.guests.pop(place, "")), name)

    def _call(self, share: Share | None, name: str) -> None:
        """Another name for somebody; whoever had it before is the same player."""
        before = self._find(name)
        if share is None:
            return
        if before is None or before is share:
            share.name, share.guest = name, 0
            return
        before.name = name
        before.join(share)
        del self.shares[share.key]
        self._moved(share.key, before.key)
        for entries in ("tricks", "moments"):
            told = [
                {**one, "key": before.key} if one["key"] == share.key else one
                for one in getattr(self, entries)
            ]
            told.sort(key=lambda one: one["at"])
            setattr(self, entries, _folded(told))

    # -- what the visits bring -------------------------------------------------------

    def book(
        self,
        facts: Iterable[dict[str, Any]],
        seats: Sequence[Seat],
        game: object,
        at: datetime,
    ) -> None:
        """What a visit brought, once it is over, from its facts; `at` is when its newest
        dart landed."""
        self.begin(at)
        for fact in facts:
            if bring := _BRINGS.get(fact["type"]):
                bring(self, fact, seats, game)

    def _moment(
        self, kind: str, seat: Seat, fact: dict[str, Any], **value: int
    ) -> None:
        if not seat.bot:
            what = {"type": kind, "key": self._here(seat).key, "times": 1}
            self.moments = _folded([*self.moments, {**what, "at": fact["id"], **value}])

    def _dart(self, fact: dict[str, Any], seats: Sequence[Seat], game: object) -> None:
        self._here(seats[fact["seat"] - 1])

    def _visit(self, fact: dict[str, Any], seats: Sequence[Seat], game: object) -> None:
        seat = seats[fact["seat"] - 1]
        if fact["beds"]:
            self._here(seat)
        if (fact["marks"] or 0) >= NINE_MARKS:
            self._moment("nine_marks", seat, fact, value=fact["marks"])
        # As in the profile of a player: the points that an X01 visit scored, none for a
        # bust and in the bull-off.
        scored = fact["scored"] if isinstance(game, int) else None
        points = (fact["points"] if game == FOR_POINTS else scored) or 0
        if not points or seat.bot:
            return
        share = self._here(seat)
        share.highest = max(share.highest, points)
        if kind := next((kind for least, kind in VISITS if points >= least), None):
            self._moment(kind, seat, fact, value=points)

    def _leg(self, fact: dict[str, Any], seats: Sequence[Seat], game: object) -> None:
        self.legs += 1
        # Also whoever lost it before the own first dart was there.
        shares = [self._here(seat) for seat in seats]
        if len(fact["winners"]) < len(seats):
            for seat in fact["winners"]:
                shares[seat - 1].legs += 1
        winner = seats[fact["seat"] - 1]
        if (fact["checkout"] or 0) >= FINISH:
            self._moment("finish_100", winner, fact, value=fact["checkout"])
        if fact["how"] == "shanghai":
            self._moment("shanghai", winner, fact)

    def _tie(self, fact: dict[str, Any], seats: Sequence[Seat], game: object) -> None:
        self.legs += 1

    def _match(self, fact: dict[str, Any], seats: Sequence[Seat], game: object) -> None:
        self.matches += 1
        shares = [self._here(seat) for seat in seats]
        winners = [shares[seat - 1] for seat in fact.get("winners", ())]
        for share in winners:
            share.matches += 1
        if len(shares) == 2 and len(winners) == 1:
            [won], [lost] = winners, [one for one in shares if one not in winners]
            self.duels[f"{won.key}>{lost.key}"] = self.duel(won, lost) + 1
        champion = self._find(self.champion)
        if winners and champion in shares and champion not in winners:
            self.stopped_by = self.stopped_by or winners[0].key

    def _out(self, fact: dict[str, Any], seats: Sequence[Seat], game: object) -> None:
        if fact["by"] != fact["seat"]:
            self._moment("knockout", seats[fact["by"] - 1], fact)

    def _trick(self, fact: dict[str, Any], seats: Sequence[Seat], game: object) -> None:
        # A visit that is passed can be one, too.
        key = self._here(seats[fact["seat"] - 1]).key
        what = {name: fact[name] for name in ("trick", "mood", "level", "golden")}
        entry = {**what, "key": key, "times": 1, "at": fact["id"]}
        self.tricks = _folded([*self.tricks, entry])

    # -- what it looks like ----------------------------------------------------------

    def with_visit(
        self,
        facts: Sequence[dict[str, Any]],
        seats: Sequence[Seat],
        game: object,
        at: datetime,
    ) -> Evening:
        """The evening with what the visit on the board has brought so far: another one
        where it is the first visit after so many quiet hours."""
        if not facts:
            return self
        shown = copy.copy(self)
        shown.shares = {key: replace(share) for key, share in self.shares.items()}
        shown.guests, shown.duels = dict(self.guests), dict(self.duels)
        shown.book(facts, seats, game, at)
        return shown

    @property
    def here(self) -> list[Share]:
        """Everybody who took part, in the order in which they came."""
        return [share for share in self.shares.values() if share.here]

    def leaders(self) -> list[str]:
        """Who has won the most matches, and of those the most legs: several while they
        are level, and nobody where all of them are."""
        won = {share.key: (share.matches, share.legs) for share in self.here}
        best = max(won.values(), default=(0, 0))
        top = [key for key, has in won.items() if has == best]
        return top if any(best) and len(top) < len(won) else []

    def snapshot(self, seats: Sequence[Seat]) -> dict[str, Any]:
        """The evening for the cards; `seats` are those of the game being played."""
        found = [(share, seat) for seat in seats if (share := self.known(seat))]
        places = {share.key: seat.place + 1 for share, seat in found}
        # A guest keeps what the scoreboard called them, also once they have left, unless
        # another one goes by it in this match.
        numbers = {share.key: seat.number for share, seat in found if share.guest}
        taken = {0, *(one.number for one in seats if not (one.name or one.bot))}
        last = max(self.last_at or self.began, self.began) if self.began else None
        return {
            "began": stamp(self.began) if self.began else None,
            "last": stamp(last) if last else None,
            "legs": self.legs,
            "matches": self.matches,
            "players": [
                {
                    "key": share.key,
                    "name": share.name or None,
                    "player": places.get(share.key),
                    "legs": share.legs,
                    "matches": share.matches,
                    "highest_visit": share.highest or None,
                    **(
                        {
                            "guest": share.guest,
                            "seat": numbers.get(share.key)
                            or (None if share.number in taken else share.number),
                        }
                        if share.guest
                        else {}
                    ),
                    **({"bot": True} if share.bot else {}),
                }
                for share in self.here
            ],
            "leaders": self.leaders(),
            "tricks": list(_newest_of_each_level(self.tricks)),
            "moments": list(self.moments[-SHOWN_MOMENTS:]),
        }

    # -- stored data -----------------------------------------------------------------

    def stored(self) -> dict[str, Any]:
        """What the store keeps. The tricks and the moments never change, so a copy of
        the lists is enough."""
        return {
            "began": stamp(self.began) if self.began else None,
            "last_at": stamp(self.last_at) if self.last_at else None,
            "legs": self.legs,
            "matches": self.matches,
            "shares": [asdict(share) for share in self.shares.values()],
            "together": asdict(self.together),
            "guests": {str(place): key for place, key in self.guests.items()},
            "waiting": {
                str(place): [dart, stamp(since)]
                for place, (dart, since) in self.waiting.items()
            },
            "players": self.players,
            "unnamed": self.unnamed,
            "tricks": list(self.tricks),
            "moments": list(self.moments),
            "said": dict(self.said),
            "waited": self.waited,
            "hears": [self.hears, self.in_a_row],
            "rivals": [self.rivals, self.won_by, self.streak],
            "duels": dict(self.duels),
            "champion": self.champion,
            "stopped_by": self.stopped_by,
            "good_night": stamp(self.good_night) if self.good_night else None,
            "welcomed": stamp(self.welcomed) if self.welcomed else None,
            "left_out": self.left_out,
            "doubt": stamp(self.doubt) if self.doubt else None,
        }

    def restore(self, saved: object) -> None:
        """As stored; before there was one, nothing was."""
        data = saved if isinstance(saved, dict) else {}
        self.clear()
        self.began, self.last_at = _moment(data, "began"), _moment(data, "last_at")
        self.legs, self.matches = _count(data.get("legs")), _count(data.get("matches"))
        shares = data.get("shares")
        for one in shares if isinstance(shares, list) else []:
            share = Share.restored(one)
            if share.key:
                self.shares[share.key] = share
        self.together = Share.restored(data.get("together"))
        guests = data.get("guests")
        self.guests = {
            int(place): key
            for place, key in (guests if isinstance(guests, dict) else {}).items()
            if place.isdecimal() and key in self.shares
        }
        waiting = data.get("waiting")
        for place, one in (waiting if isinstance(waiting, dict) else {}).items():
            dart, since = one if isinstance(one, list) and len(one) == 2 else (0, 0)
            worn, when = valid(dart), parse_moment(since)
            if place.isdecimal() and worn and when and when.tzinfo:
                self.waiting[int(place)] = worn, when
        # No key is ever given twice.
        numbers = [int(key) for key in self.shares if key.isdecimal()]
        self.players = max([_count(data.get("players")), *numbers])
        self.unnamed = _count(data.get("unnamed"))
        self.tricks = _entries(data.get("tricks"), "trick", "mood", "level")
        self.moments = _entries(data.get("moments"), "type")
        said, hears = data.get("said"), data.get("hears")
        self.said = {
            saying: times
            for saying, times in (said if isinstance(said, dict) else {}).items()
            if type(times) is int
        }
        self.waited = _count(data.get("waited"))
        if isinstance(hears, list) and len(hears) == 2:
            self.hears, self.in_a_row = str(hears[0]), _count(hears[1])
        duels = data.get("duels")
        self.duels = {
            pair: times
            for pair, times in (duels if isinstance(duels, dict) else {}).items()
            if type(times) is int and set(pair.split(">")) <= self.shares.keys()
        }
        self.champion = str(data.get("champion") or "")
        stopped_by = str(data.get("stopped_by") or "")
        self.stopped_by = stopped_by if stopped_by in self.shares else ""
        self.good_night = _moment(data, "good_night")
        self.welcomed = _moment(data, "welcomed")
        rivals = data.get("rivals")
        if isinstance(rivals, list) and len(rivals) == 3:
            keys, winner, streak = rivals
            if (
                isinstance(keys, list)
                and winner in keys
                # Others may have thrown that evening as well.
                and all(isinstance(key, str) and key in self.shares for key in keys)
            ):
                self.rivals, self.won_by, self.streak = keys, winner, _count(streak)
        left_out = data.get("left_out")
        self.left_out = left_out if type(left_out) is int else None
        self.doubt = _moment(data, "doubt")

    def adopt(self, saved: object) -> None:
        """The evening as the tricks kept it themselves, up to version 2.15: by the
        names, a guest by the seat as #2, and everybody together without one."""
        data = saved if isinstance(saved, dict) else {}
        self.clear()
        self.last_at = _moment(data, "last_at")
        before = data.get("evenings")
        for name, one in (before if isinstance(before, dict) else {}).items():
            share = Share.restored(one)
            if not name:
                self.together = share
                continue
            place = int(name[1:]) - 1 if name[:1] == "#" and name[1:].isdecimal() else 0
            made = self.of(Seat(place, None if name[:1] == "#" else name))
            made.join(share)


def _moment(data: dict[str, Any], name: str) -> datetime | None:
    """A time of the store; one without its time zone is none."""
    found = parse_moment(data.get(name))
    return found if found and found.tzinfo else None


# What each fact brings the evening.
type _Bring = Callable[[Evening, dict[str, Any], Sequence[Seat], object], None]
_BRINGS: dict[str, _Bring] = {
    "dart": Evening._dart,
    "visit": Evening._visit,
    "leg_won": Evening._leg,
    "leg_tied": Evening._tie,
    "match_won": Evening._match,
    "match_drawn": Evening._match,
    "player_out": Evening._out,
    "trick": Evening._trick,
}
