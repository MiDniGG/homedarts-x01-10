"""Sayings: what the caller has to say besides the numbers.

He teases three darts in the wall, praises whoever recovers and wonders where somebody
is whose turn it is. The board decides it, once for all its screens, as it does with the
tricks, see tricks.py: which saying, to whom and when. It is told as a fact like every
other one, see facts.py, so a correction or an undo takes it back, and a restart tells
the same again. The scoreboard says it when nothing more important is to be said.

The words are data: one file for each language in the folder sayings, written there and
not translated, so an identifier belongs to one language and stays with its saying for
good, as bans and recorded sounds go by it. A fact names one for every language, since
each screen speaks its own.

What keeps it funny:

- Never the same one twice in an evening while others of its moment are left. Whoever
  wants to hear one only now and then hears none twice at all.
- Nobody is teased twice without a kind word in between, and nobody hears more than two
  in a row while others play. Whoever leads gets a share, too.
- `cheek` is how far it may go: nice, cheeky, or unfiltered, which swears. A player can be
  left out of it, and nobody swears then at anybody else in the game either. With children,
  nobody hears more than the nice ones.
- Before a dart that can win the match, nobody says anything.

As the host of the evening, he also speaks when nobody has thrown, see host.py.
"""

from __future__ import annotations

import json
import random
import re
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import asdict, dataclass, field
from datetime import datetime
from functools import partial
from pathlib import Path
from typing import TYPE_CHECKING, Any, NamedTuple

from .const import LANGUAGES
from .evening import Evening, Kept, Seat, Share, key_of

if TYPE_CHECKING:
    from .tricks import Seen

FOLDER = Path(__file__).parent / "sayings"
# How far a saying may go, from the mildest on.
NICE, CHEEKY, UNFILTERED = CHEEK = ("nice", "cheeky", "unfiltered")
# How often there is one: the visits without one that a moment of worth 1 waits for. A
# moment worth 3 waits for a third of them. Measured, see tests/test_sayings.py.
OFF, SOMETIMES, OFTEN, ALWAYS = "off", "sometimes", "often", "always"
PACE = {SOMETIMES: 24, OFTEN: 9, ALWAYS: 1}
# The moods of an evening, see household.py; without one, everything is as it was set.
PARTY, HUSHED, CHILDREN = MOODS = ("party", "calm", "children")
# How surely somebody who takes too long is called.
CALLS = {SOMETIMES: 0.6, OFTEN: 0.85, ALWAYS: 1}
# How many in a row the same player may hear while others play.
IN_A_ROW = 2

# A visit of so many points is a great one, and a finish from so many.
GREAT = 140
HIGH_FINISH = 100
BREAKFAST = 26
# From this score on, few points can be a plan: a way to leave a double.
SETUP = 180
LITTLE = 15
# Darts at a double that missed in a leg until somebody has something to say.
MISSED_DOUBLES = 4
# How far behind makes a comeback, how close the others are then, how far ahead is far,
# and what is close to the end of a leg, in points of X01.
BEHIND = 100
NEAR = 40
AHEAD = 150
CLOSE = 60
# A good visit brings so much more than usual, or this part of the usual where it is less:
# a beginner gets kind words, too.
MORE, MORE_IN_PART, MORE_AT_LEAST = 20, 0.5, 8
# Good visits, or weak ones, before this one that make a series.
SERIES = 2
# Matches won before in the evening that make "again".
WINS = 2
# The hours of the evening, of the late one and of the morning that ends it.
EVENING, LATE, MORNING = 17, 23, 5
# What the caller comes back to once it happened so often in an evening.
GAGS, GAG = ("twenty_six", "miss", "bust", "doubles"), 3
# How tense a match is, see tension, and from which part of a leg on. The more tension, the
# fewer words: where it is tense, few of them in one of these moods are best.
CALM, CHAT, CURIOUS, TENSE, BREATHLESS = range(5)
LATE_IN_A_LEG, NEAR_THE_END = 2 / 3, 0.88
MOODS_OF_TENSION = ("whisper", "excited", "surprised", "shout")
BRIEF = 4


def tension(stakes: str | None, progress: float, *, decides: str, legs: bool) -> int:
    """How tense a match is before the next dart, from CHAT to BREATHLESS: by what the dart
    can decide, how much of the leg is played, whether the leg decides the match for "all",
    for "some" or for "none", and whether the match has more than one."""
    end = progress >= NEAR_THE_END and decides != "none"
    if stakes == "match" or end:
        return BREATHLESS
    if stakes or (legs and decides == "all"):
        return TENSE
    if progress >= LATE_IN_A_LEG or (legs and decides == "some"):
        return CURIOUS
    return CHAT


class Saying(NamedTuple):
    """One saying, as its file has it."""

    id: str
    moment: str
    cheek: str
    # How a voice says it, see the voice packs, and what the crowd does.
    mood: str
    say: str
    # What has to be true besides the moment, see Scene.fits.
    when: str = ""
    crowd: str = ""


class Recording(NamedTuple):
    """What a voice pack records: the key of the sound, its words and their mood."""

    key: str
    text: str
    mood: str


class Moment(NamedTuple):
    """How much a moment is worth, mostly from 1 to 5, whether what is said then teases,
    whether it is said apart from the visits, by the clock, see clock.py, or by the host:
    it is no turn to hear one, and whether it lasts, so that its sayings would come again
    and again: each is said once in an evening, however often somebody wants to hear
    something."""

    worth: int
    teases: bool = False
    apart: bool = False
    once: bool = False


# Every moment. Of several, the one that is worth most is said, if it may be; chance decides
# between equals, such as whoever won and whoever lost.
MOMENTS = {
    # The host leads through the evening, see host.py; to the crowd he speaks in a game.
    "host_welcome": Moment(5, apart=True, once=True),
    "host_match": Moment(5, apart=True, once=True),
    "host_between": Moment(5, apart=True, once=True),
    "host_next": Moment(5, apart=True, once=True),
    "host_bye": Moment(5, apart=True, once=True),
    "host_crowd": Moment(1, apart=True, once=True),
    "bot_won": Moment(4, teases=True),
    "bot_lost": Moment(5),
    "wins_again": Moment(5),
    "lost": Moment(4, teases=True),
    "won": Moment(4),
    "finish": Moment(5),
    "great": Moment(3),
    "comeback": Moment(3),
    # An evening begins once.
    "first": Moment(24, once=True),
    "rematch": Moment(2, once=True),
    "recover": Moment(3),
    "hot": Moment(3),
    "comfort": Moment(3),
    "bust": Moment(2, teases=True),
    "doubles": Moment(2, teases=True),
    "miss": Moment(2, teases=True),
    "twenty_six": Moment(2, teases=True),
    "melts": Moment(2, teases=True),
    "close": Moment(2),
    "leg": Moment(2),
    "fast": Moment(2, teases=True),
    "leads": Moment(2, teases=True),
    # The bot is another machine: the caller is ashamed of it, or for it in secret.
    "bot_boots": Moment(4, once=True),
    "bot_next": Moment(1, once=True),
    "bot_great": Moment(4),
    "bot_bust": Moment(3),
    # It adapts to the players, or may stand closer to the board, see facts.py.
    "bot_up": Moment(3),
    "bot_down": Moment(3),
    "bot_closer": Moment(3),
    "bot_good": Moment(2),
    "bot_low": Moment(2),
    "low": Moment(1, teases=True),
    "good": Moment(1),
    "again": Moment(1, teases=True),
    "late": Moment(1, once=True),
    "at_last": Moment(3, apart=True),
    "wait": Moment(3, apart=True),
    "wait_more": Moment(3, apart=True),
    "slow": Moment(3, teases=True, apart=True),
}

# Of a hundred sayings, how many each moment brings: measured with players of tests/test_sayings.py
# whose averages go from 25 to 70, over sixty evenings of 120 visits, and what the host brings with
# twelve evenings of twenty legs; what the clock, a bot and the first visit bring is a guess.
# Every other moment brings one or two. A voice pack that is recorded over some months begins
# with what is heard most.
HEARD = {
    "good": 28,
    "host_between": 16,
    "twenty_six": 15,
    "leg": 11,
    "close": 9,
    "host_next": 8,
    "hot": 8,
    "host_match": 7,
    "first": 5,
    "bust": 4,
    "doubles": 4,
    "leads": 4,
    "won": 3,
    "comeback": 3,
    "great": 3,
    "wait": 3,
    "host_welcome": 2,
    "host_bye": 2,
    "host_crowd": 2,
    "bot_good": 3,
    "bot_next": 3,
    "low": 2,
}


def _read(language: str) -> dict[str, tuple[Saying, ...]]:
    entries = json.loads((FOLDER / f"{language}.json").read_text(encoding="utf-8"))
    found: dict[str, list[Saying]] = {moment: [] for moment in MOMENTS}
    for entry in entries:
        found[entry["moment"]].append(Saying(**entry))
    return {moment: tuple(sayings) for moment, sayings in found.items()}


SAYINGS = {language: _read(language) for language in LANGUAGES}
EVERY = {
    saying.id: saying
    for moments in SAYINGS.values()
    for sayings in moments.values()
    for saying in sayings
}
IDS = frozenset(EVERY)
# Who a saying is about, and the room where the board hangs.
NAME, OTHER, ROOM = "{name}", "{other}", "{room}"
_PLACES = re.compile(f"{NAME}|{OTHER}|{ROOM}")
# What is true in few evenings, matches or legs. An engine may stop at the limit of a month,
# and then the pack lacks what asks for it before anything else.
RARELY = frozenset(
    {
        *("still", "returned", "new", "never", "teams", "room"),
        *("back", "far", "quick", "slow", "stopped", "near"),
        *(
            "beaten",
            "defended",
            "gag=twenty_six",
            "gag=miss",
            "gag=bust",
            "gag=doubles",
        ),
    }
)
# How the moments of the host begin, who speaks to everybody, see host.py.
HOST = "host_"


def _by_use(sayings: Iterable[Saying]) -> list[Saying]:
    """The sayings of a moment, those behind that few evenings hear."""
    return sorted(sayings, key=lambda one: not RARELY.isdisjoint(one.when.split()))


def recordings(language: str, cheek: str = NICE) -> list[Recording]:
    """What a voice pack records of a language up to a level, what is heard most first: a
    moment that comes often has several sayings before a rare one has its first, and in
    each moment what few evenings hear comes last. A saying with a name in it is made of
    the parts around the name, which has a sound of its own, as has a room."""
    allowed = CHEEK[: CHEEK.index(cheek) + 1]
    ranked = [
        (HEARD.get(moment, 1) / place, saying)
        for moment, sayings in SAYINGS[language].items()
        for place, saying in enumerate(
            (one for one in _by_use(sayings) if one.cheek in allowed), 1
        )
    ]
    ranked.sort(key=lambda one: one[0], reverse=True)
    return [
        Recording(key, text, saying.mood)
        for _, saying in ranked
        for key, text in _parts(saying)
    ]


def _parts(saying: Saying) -> list[tuple[str, str]]:
    key, around = f"say_{saying.id}", _PLACES.split(saying.say)
    if len(around) == 1:
        return [(key, saying.say)]
    # The marks behind a name belong to it: a voice would stumble over them.
    parts = [part.lstrip(" ,.:;!?…").rstrip() for part in around]
    spoken = [part for part in parts if any(letter.isalpha() for letter in part)]
    return [(f"{key}_{number}", part) for number, part in enumerate(spoken, 1)]


@dataclass
class Settings:
    """What the people at a board want to hear, which no undo takes back."""

    often: str = SOMETIMES
    cheek: str = NICE
    # With children, everybody hears only the nice ones, whatever the level is.
    children: bool = False
    # Who hears only the nice ones, by the key of the name, and what nobody wants to hear
    # again.
    spared: dict[str, str] = field(default_factory=dict)
    banned: set[str] = field(default_factory=set)
    # That of the evening, which is stored with the household.
    mood: str | None = None

    @property
    def pace(self) -> str:
        """How often the caller has something to say tonight; who never wants to hear it
        doesn't at a party either."""
        if self.often == OFF or self.mood == HUSHED:
            return OFF
        return ALWAYS if self.mood == PARTY else self.often

    @property
    def nice(self) -> bool:
        """Whether children play along, so that there is nothing but the nice ones."""
        return self.children or self.mood == CHILDREN

    def level(self, seats: Sequence[Seat], seat: int) -> str:
        """How far a saying to the player in a seat, from 1, may go. While somebody plays
        along who is left out of it, nobody swears at anybody, and what is said of the
        bot is for all of them."""
        spared = [
            one.name is not None and key_of(one.name) in self.spared for one in seats
        ]
        nice = self.nice or spared[seat - 1]
        if nice or (seats[seat - 1].bot and any(spared)):
            return NICE
        return _milder(self.cheek, CHEEKY) if any(spared) else self.cheek

    def level_of_all(self, seats: Sequence[Seat], others: Iterable[str]) -> str:
        """How far a saying to everybody may go: as far as the one who minds most wants, of
        those who play and of the others who listen, by their names."""
        if any(key_of(name) in self.spared for name in others):
            return NICE
        levels = [self.level(seats, seat) for seat in range(1, len(seats) + 1)]
        return min(levels, key=CHEEK.index)

    def guard(self, other: Settings) -> None:
        """Takes over whatever others chose to be spared: the lock for children, the
        milder level, whoever is left out of it, and what nobody wants to hear again."""
        self.children = self.children or other.children
        self.cheek = _milder(self.cheek, other.cheek)
        self.spared = {**other.spared, **self.spared}
        self.banned |= other.banned

    def spare(self, name: str, spared: bool) -> None:
        self.spared.pop(key_of(name), None)
        if spared:
            self.spared[key_of(name)] = name

    def rename(self, name: str, new_name: str) -> None:
        if key_of(name) in self.spared:
            self.spare(name, False)
            self.spare(new_name, True)

    def ban(self, saying: str, banned: bool) -> None:
        if banned:
            self.banned.add(saying)
        else:
            self.banned.discard(saying)

    def stored(self) -> dict[str, Any]:
        return {
            "often": self.often,
            "cheek": self.cheek,
            "children": self.children,
            "spared": sorted(self.spared.values()),
            "banned": sorted(self.banned),
        }

    def restore(self, saved: object) -> None:
        """As stored; a part that isn't what it should be is as new."""
        data = saved if isinstance(saved, dict) else {}
        self.often = data["often"] if data.get("often") in (OFF, *PACE) else SOMETIMES
        self.cheek = data["cheek"] if data.get("cheek") in CHEEK else NICE
        self.children = data.get("children") is True
        self.spared = {key_of(name): name for name in _texts(data.get("spared"))}
        # One that a later release has is kept for it.
        self.banned = set(_texts(data.get("banned")))


def _milder(*levels: str) -> str:
    return min(levels, key=CHEEK.index)


def _texts(value: object) -> list[str]:
    return [
        one for one in (value if isinstance(value, list) else []) if type(one) is str
    ]


@dataclass
class Tale(Kept):
    """What a leg brought a player so far, for the sayings of the next visit."""

    leg: int = 0
    # Darts at a double that missed, and whether the player heard about the lead.
    doubles: int = 0
    led: int = 0


@dataclass(frozen=True)
class Scene:
    """A visit that is complete, with the game around it."""

    seen: Seen
    seats: Sequence[Seat]
    evening: Evening
    tale: Tale = field(default_factory=Tale)
    # The seats, from 1, of those who play against whoever threw, without a partner; X01:
    # what each seat has left once the visit counts.
    others: Sequence[int] = ()
    left: Sequence[int] = ()
    # The first visit of a match by the players of the match before.
    rematch: bool = False
    # Much faster than the player usually throws, see clock.py.
    fast: bool = False
    # The leg that is won with it, as its fact tells it; whether the match is.
    leg: dict[str, Any] | None = None
    match: bool = False
    # The next dart can win the match for somebody who plays against others, and how tense
    # it is, see tension.
    match_dart: bool = False
    tension: int = CALM
    # The bot throws next, in this seat, and hasn't in this match yet, or takes its time;
    # and what has become of it since its visit before: up, down or closer.
    bot_next: int | None = None
    boots: bool = False
    dawdles: bool = False
    pace: str | None = None

    @property
    def people(self) -> int:
        return sum(not seat.bot for seat in self.seats)

    @property
    def losers(self) -> list[int]:
        """The seats of those who didn't win the leg."""
        won = self.leg["winners"] if self.leg else []
        return [place for place in range(1, len(self.seats) + 1) if place not in won]

    def share(self, seat: int) -> Share:
        return self.evening.share(self.seats[seat - 1], self.seen.now)

    @property
    def tight(self) -> bool:
        """Somebody else had nearly won the leg."""
        near = [self.left[seat - 1] for seat in self.losers if self.left]
        return min(near, default=CLOSE + 1) <= CLOSE

    def fits(self, when: str, moment: str, seat: int) -> bool:
        """Whether everything that a saying asks for is true, for whom it is said to."""
        for part in when.split():
            what, _, value = part.partition("=")
            if value:
                true = _VALUES[what](self, value, moment, seat)
            else:
                true = _STATES[what](self)
            if not true:
                return False
        return True


def _within(count: int, value: str) -> bool:
    """Whether a count is in a range such as 2-3 or 3-."""
    least, _, most = value.partition("-")
    return int(least) <= count and (not most or count <= int(most))


def is_evening(now: datetime) -> bool:
    return now.hour >= EVENING or now.hour < MORNING


def gag(moments: Mapping[str, int]) -> str | None:
    """What happened in an evening again and again, and more often than all the rest, so
    that it is worth another joke later; None before. By how often each moment came."""
    most = max(GAGS, key=lambda moment: moments.get(moment, 0))
    return most if moments.get(most, 0) >= GAG else None


def _runs(scene: Scene, value: str, moment: str, seat: int) -> bool:
    """Whether what the evening laughs about has to do with whoever hears it again."""
    everybody = scene.evening.everybody(scene.seen.now).moments
    own = scene.share(seat).moments
    if MOMENTS[moment].apart:
        return gag(everybody) == value
    # This time counts as well.
    now = {value: everybody.get(value, 0) + (moment == value)}
    often = own.get(value, 0) + (moment == value) >= GAG
    return often and gag({**everybody, **now}) == value


def _all_had(scene: Scene, value: str, moment: str, seat: int) -> bool:
    """Whether the moment comes to somebody for the first time, and everybody else at the
    board knows it already."""
    had = {
        place: scene.share(place).moments.get(moment, 0) > 0
        for place, one in enumerate(scene.seats, 1)
        if not one.bot
    }
    return len(had) >= int(value) and not had.pop(seat) and all(had.values())


# What a saying can ask for besides its moment.
_STATES: dict[str, Callable[[Scene], bool]] = {
    "company": lambda scene: scene.people > 1,
    "alone": lambda scene: len(scene.seats) == 1,
    # One person, as against the bot.
    "single": lambda scene: scene.people == 1,
    "two": lambda scene: len(scene.seats) == scene.people == 2,
    "three": lambda scene: scene.people > 2,
    # Far above what the player usually brings.
    "above": lambda scene: (
        scene.seen.own.visits > 2
        and scene.seen.points >= max(60, 1.6 * scene.seen.own.average)
    ),
    "weak": lambda scene: scene.seen.weak,
    # A bust with too many points, not one that lacks the double.
    "over": lambda scene: (scene.seen.start or 0) < scene.seen.points,
    "tight": lambda scene: scene.tight,
    "evening": lambda scene: is_evening(scene.seen.now),
    # The last round decided it, and no dart.
    "rounds": lambda scene: scene.leg is not None and scene.leg["how"] == "rounds",
    "x01": lambda scene: scene.seen.start is not None,
    # The first dart at a double wins the leg.
    "at_once": lambda scene: scene.tale.doubles == 0 and scene.seen.tries == 1,
    "dawdles": lambda scene: scene.dawdles,
}
_VALUES: dict[str, Callable[[Scene, str, str, int], bool]] = {
    "points": lambda scene, value, moment, seat: _within(scene.seen.points, value),
    "beds": lambda scene, value, moment, seat: scene.seen.beds == value.split(","),
    "misses": lambda scene, value, moment, seat: (
        scene.seen.beds.count("MISS") == int(value)
    ),
    # How often the moment has come for the player in the evening, with this time.
    "times": lambda scene, value, moment, seat: _within(
        scene.share(seat).moments.get(moment, 0) + 1, value
    ),
    # And for anybody.
    "ever": lambda scene, value, moment, seat: _within(
        scene.evening.everybody(scene.seen.now).moments.get(moment, 0) + 1, value
    ),
    # Something else came to them before.
    "had": lambda scene, value, moment, seat: (
        scene.share(seat).moments.get(value, 0) > 0
    ),
    # With this one, a moment has come to everybody who plays.
    "all": _all_had,
    # X01: with so many points left, the visit began.
    "from": lambda scene, value, moment, seat: _within(scene.seen.start or 0, value),
    "gag": _runs,
    # What the evening laughs about, whoever it is about.
    "joke": lambda scene, value, moment, seat: (
        gag(scene.evening.everybody(scene.seen.now).moments) == value
    ),
}


def occasions(scene: Scene) -> list[tuple[str, int]]:
    """Every moment that a visit is, with the seat that hears of it, from 1."""
    return _results(scene) if scene.leg else _visit(scene)


def _results(scene: Scene) -> list[tuple[str, int]]:
    """What the end of a leg or of a match is."""
    leg = scene.leg
    assert leg is not None
    winner: int = leg["seat"]
    bots = [place for place, seat in enumerate(scene.seats, 1) if seat.bot]
    if not scene.match:
        return [] if winner in bots else [("leg", winner), *_finish(scene)]
    if winner in bots:
        return [("bot_won", place) for place in scene.losers[:1]]
    found = [("won", winner), *_finish(scene)]
    if bots:
        found.append(("bot_lost", winner))
    if scene.share(winner).matches >= WINS and len(scene.seats) > 1:
        found.append(("wins_again", winner))
    # Of several who lost, nobody wants to be the one who hears of it.
    if len(scene.losers) == 1 and scene.losers[0] not in bots:
        found.append(("lost", scene.losers[0]))
    return found


def _finish(scene: Scene) -> list[tuple[str, int]]:
    seen = scene.seen
    high = seen.won and (seen.start or 0) >= HIGH_FINISH
    return [("finish", seen.seat)] if high else []


def _visit(scene: Scene) -> list[tuple[str, int]]:
    """What a visit is that ends no leg."""
    seen = scene.seen
    if seen.bot:
        changed = [f"bot_{scene.pace}"] if scene.pace else []
        found = [name for name, true in _BOT.items() if true(seen)]
        return [(name, seen.seat) for name in changed + found]
    found = [name for name, true in _TRUE.items() if true(scene)]
    told = [(name, seen.seat) for name in found]
    told += [("melts", seat) for seat in _caught(scene)]
    if scene.bot_next:
        told.append(("bot_boots" if scene.boots else "bot_next", scene.bot_next))
    return told


def _caught(scene: Scene) -> list[int]:
    """The seat of whoever was far ahead and feels the breath of the player now."""
    seen = scene.seen
    ahead = -BEHIND if seen.ahead is None else seen.ahead
    if not scene.left or seen.own.worst < BEHIND or not -NEAR <= ahead <= 0:
        return []
    best = min(scene.others, key=lambda seat: scene.left[seat - 1])
    return [] if scene.seats[best - 1].bot else [best]


def _is_good(scene: Scene) -> bool:
    """Clearly more than the player usually brings."""
    seen = scene.seen
    usual = seen.own.average
    more = min(MORE, max(MORE_AT_LEAST, MORE_IN_PART * usual))
    return seen.fair and seen.own.visits > 0 and seen.points >= usual + more


def _is_low(scene: Scene) -> bool:
    seen = scene.seen
    far = seen.start is None or seen.start > SETUP
    return seen.fair and seen.points <= LITTLE and seen.weak and far


def _is_close(scene: Scene) -> bool:
    """Everybody can win the leg soon."""
    sides = len(scene.left) > 1
    return sides and max(scene.left) <= CLOSE and not scene.seen.bust


def _is_late(scene: Scene) -> bool:
    hour = scene.seen.now.hour
    return hour >= LATE or hour < MORNING


# The moments of a visit of the bot.
_BOT: dict[str, Callable[[Seen], bool]] = {
    "bot_bust": lambda seen: seen.bust,
    "bot_great": lambda seen: seen.fair and seen.points >= GREAT,
    "bot_low": lambda seen: seen.weak and not seen.bust,
    "bot_good": lambda seen: seen.beat,
}
# The moments of a visit that is said to whoever threw it.
_TRUE: dict[str, Callable[[Scene], bool]] = {
    "bust": lambda scene: scene.seen.bust,
    "great": lambda scene: scene.seen.fair and scene.seen.points >= GREAT,
    "comeback": lambda scene: (
        scene.seen.own.worst >= BEHIND and (scene.seen.ahead or 0) > 0
    ),
    "recover": lambda scene: scene.seen.own.weak >= SERIES and scene.seen.good,
    "hot": lambda scene: scene.seen.own.good == SERIES and scene.seen.beat,
    "comfort": lambda scene: scene.seen.own.weak >= SERIES and scene.seen.weak,
    # Only darts that hit no board: a dart that doesn't count can be a good one.
    "miss": lambda scene: scene.seen.known == ["MISS"] * 3,
    "twenty_six": lambda scene: scene.seen.fair and scene.seen.points == BREAKFAST,
    "doubles": lambda scene: (
        bool(scene.seen.at_doubles)
        and scene.tale.doubles + len(scene.seen.at_doubles) >= MISSED_DOUBLES
        and not scene.seen.bust
    ),
    "close": _is_close,
    "leads": lambda scene: (scene.seen.ahead or 0) >= AHEAD and not scene.tale.led,
    "low": _is_low,
    "good": _is_good,
    "again": lambda scene: (
        scene.seen.fair
        and 0 < scene.seen.points == scene.seen.own.before != BREAKFAST
        and not _is_good(scene)
    ),
    "fast": lambda scene: scene.fast,
    "first": lambda scene: scene.evening.new(scene.seen.now),
    "rematch": lambda scene: scene.rematch and not scene.evening.over(scene.seen.now),
    "late": _is_late,
    # Nobody talks to the crowd once somebody can finish.
    "host_crowd": lambda scene: min(scene.left, default=SETUP) >= SETUP,
}


class Sayings:
    """The sayings of a board: which one a visit brings, and what it takes to know."""

    def __init__(self, evening: Evening, luck: Callable[[int], random.Random]) -> None:
        self.settings = Settings()
        self.evening = evening
        # What chance says of a visit, the same each time it is asked.
        self.luck = luck
        self.match = -1
        self.tales: list[Tale] = []
        # How many legs each seat was behind in the match, at most.
        self.behind: list[int] = []

    # -- which one -------------------------------------------------------------------

    def tale(self, match: int, seat: int, leg: int) -> Tale:
        """What the leg brought the player of this seat."""
        known = match == self.match and seat <= len(self.tales)
        tale = self.tales[seat - 1] if known else Tale()
        return tale if tale.leg == leg else Tale(leg=leg)

    def missed(self, match: int, seat: int) -> int:
        """The darts at a double that the player of this seat missed in the last leg."""
        newest = max((tale.leg for tale in self.tales), default=0)
        return self.tale(match, seat, newest).doubles

    def again(self, seats: Iterable[Seat]) -> bool:
        """Whether those of the match before play again."""
        shares = [self.evening.known(seat) for seat in seats]
        # Whoever is new has no share yet, so they are others.
        keys = sorted(share.key if share else "" for share in shares)
        return len(keys) > 1 and keys == self.evening.rivals

    def trail(self, match: int, legs: Sequence[int]) -> list[int]:
        """A leg is over, and everybody has won so many: how many each was behind in the
        match, at most."""
        if match != self.match or len(self.behind) != len(legs):
            self.behind = [0] * len(legs)
        most = max(legs)
        self.behind = [
            max(before, most - won)
            for before, won in zip(self.behind, legs, strict=True)
        ]
        return self.behind

    def of(self, scene: Scene) -> dict[str, Any] | None:
        """The saying that a visit brings, as its fact tells it, or None."""
        settings, seen = self.settings, scene.seen
        if settings.pace == OFF or scene.match_dart:
            return None
        luck = self.luck(seen.visit)
        chance = luck.random()
        waited = self.evening.waited + 1
        found = occasions(scene)
        luck.shuffle(found)
        found.sort(key=lambda one: -MOMENTS[one[0]].worth)
        for moment, seat in found:
            worth = MOMENTS[moment].worth
            if chance >= worth * waited / PACE[settings.pace]:
                continue
            fits = partial(scene.fits, moment=moment, seat=seat)
            told = self.told(
                moment,
                scene.seats,
                seat,
                seen.visit,
                seen.now,
                fits,
                tension=scene.tension,
            )
            if told:
                return told
        return None

    def told(
        self,
        moment: str,
        seats: Sequence[Seat],
        seat: int,
        visit: int,
        now: datetime,
        fits: Callable[[str], bool] = lambda when: not when,
        *,
        tension: int = CALM,
    ) -> dict[str, Any] | None:
        """One of the sayings of a moment for each language, to the player in a seat; None
        where the player has heard enough, or everything."""
        if not MOMENTS[moment].apart and self._enough(moment, seats, seat, now):
            return None
        level, tight = self.level(moment, seats, seat, now), tension >= TENSE
        say = {}
        for language in LANGUAGES:
            if saying := self._pick(
                language, moment, seats, seat, visit, fits, level, tight=tight
            ):
                say[language] = saying.id
        teases = MOMENTS[moment].teases
        fact = {"seat": seat, "moment": moment, "teases": teases, "say": say}
        return fact if say else None

    def level(
        self, moment: str, seats: Sequence[Seat], seat: int, now: datetime
    ) -> str:
        """How far a saying of this moment may go. What the host says is for everybody, so
        whoever has played this evening counts as well: they are still in the room."""
        if moment.startswith(HOST):
            return self.settings.level_of_all(seats, self.evening.names(now))
        return self.settings.level(seats, seat)

    def allows(
        self, told: dict[str, Any], seats: Sequence[Seat], now: datetime
    ) -> bool:
        """Whether a saying that was told may still be said: in every language, as each
        screen speaks its own."""
        settings = self.settings
        level = CHEEK.index(self.level(told["moment"], seats, told["seat"], now))
        return settings.pace != OFF and all(
            saying in EVERY
            and CHEEK.index(EVERY[saying].cheek) <= level
            and saying not in settings.banned
            for saying in told["say"].values()
        )

    def _enough(
        self, moment: str, seats: Sequence[Seat], seat: int, now: datetime
    ) -> bool:
        """Whether the player in a seat has to be left alone: just teased, or the only
        one whom the caller has talked to for a while."""
        evening = self.evening
        share = evening.share(seats[seat - 1], now)
        if MOMENTS[moment].teases and share.mocked:
            return True
        company = sum(not one.bot for one in seats) > 1
        same = share.key != "" and evening.hears == share.key
        return company and same and evening.in_a_row >= IN_A_ROW

    def _pick(
        self,
        language: str,
        moment: str,
        seats: Sequence[Seat],
        seat: int,
        visit: int,
        fits: Callable[[str], bool],
        level: str,
        *,
        tight: bool,
    ) -> Saying | None:
        name = seats[seat - 1].name
        allowed = CHEEK[: CHEEK.index(level) + 1]
        fitting = [
            saying
            for saying in SAYINGS[language][moment]
            if saying.cheek in allowed
            and saying.id not in self.settings.banned
            and (name or NAME not in saying.say)
            and fits(saying.when)
        ]
        said = self.evening.said
        fresh = [saying for saying in fitting if saying.id not in said]
        again = self.settings.pace != SOMETIMES and not MOMENTS[moment].once
        if not fresh and again:
            least = min((said[saying.id] for saying in fitting), default=0)
            fresh = [saying for saying in fitting if said[saying.id] == least]
        if not fresh:
            return None

        # Whoever wants it cheeky hears more of those, what fits this very moment is better
        # than what always does, and before the end he is as tense as everybody else.
        def tense(saying: Saying) -> int:
            brief = len(saying.say.split()) <= BRIEF
            return (3 if saying.mood in MOODS_OF_TENSION else 1) * (3 if brief else 1)

        weights = [
            (3 if saying.cheek == level else 1)
            * (3 if "=" in saying.when else 1)
            * (tense(saying) if tight else 1)
            for saying in fresh
        ]
        luck = random.Random(f"{self.luck(visit).random()}.{moment}.{language}")
        return luck.choices(fresh, weights)[0]

    # -- the visits that are booked --------------------------------------------------

    def book(self, scene: Scene, told: Iterable[dict[str, Any]]) -> None:
        """The visit is over: the next ones know of it, and so does the evening. Only for
        a visit that is part of the evening."""
        seen = scene.seen
        if seen.match != self.match or len(self.tales) != len(scene.seats):
            self.match = seen.match
            self.tales = [Tale() for _ in scene.seats]
            self.behind = []
        # Whoever threw came first, also to a leg that somebody else loses.
        self.evening.of(scene.seats[seen.seat - 1])
        for moment, seat in occasions(scene):
            if not MOMENTS[moment].apart:
                self.evening.of(scene.seats[seat - 1]).came_to(moment)
                self.evening.together.came_to(moment)
        tale = self.tale(seen.match, seen.seat, seen.leg)
        # A visit that ends the leg with fewer darts has none.
        missed = max(0, len(seen.at_doubles) - seen.won)
        self.tales[seen.seat - 1] = Tale(
            seen.leg,
            tale.doubles + missed,
            int(tale.led or any(fact["moment"] == "leads" for fact in told)),
        )
        self.evening.waited += 1
        for fact in told:
            self.heard(fact, scene.seats)
        if scene.match and scene.leg:
            shares = [self.evening.of(seat) for seat in scene.seats]
            self.evening.won(shares, shares[scene.leg["seat"] - 1])

    def heard(self, told: dict[str, Any], seats: Sequence[Seat]) -> None:
        """A saying was said: the evening remembers it, and so does who heard it."""
        evening = self.evening
        for saying in told["say"].values():
            evening.said[saying] = evening.said.get(saying, 0) + 1
        if told["moment"].startswith(HOST):
            # Whoever led through the evening just now has said enough for a while.
            evening.waited = 0
            evening.together.came_to(told["moment"])
        if MOMENTS[told["moment"]].apart:
            return
        share = evening.of(seats[told["seat"] - 1])
        share.mocked = MOMENTS[told["moment"]].teases
        same = evening.hears == share.key
        evening.in_a_row = evening.in_a_row + 1 if same else 1
        evening.hears, evening.waited = share.key, 0

    def leave(self, seat: int) -> None:
        """A player left the match: those behind move up."""
        del self.tales[seat - 1 : seat]
        del self.behind[seat - 1 : seat]

    # -- stored data -------------------------------------------------------------------

    def stored(self) -> dict[str, Any]:
        """What belongs to the game; the settings are stored beside it."""
        return {
            "match": self.match,
            "tales": [asdict(tale) for tale in self.tales],
            "behind": self.behind,
        }

    def restore(self, saved: object) -> None:
        data = saved if isinstance(saved, dict) else {}
        match, tales = data.get("match"), data.get("tales")
        self.match = match if type(match) is int else -1
        self.tales = [
            Tale.restored(tale) for tale in (tales if isinstance(tales, list) else [])
        ]
        behind = data.get("behind")
        self.behind = [
            legs
            for legs in (behind if isinstance(behind, list) else [])
            if type(legs) is int
        ]
