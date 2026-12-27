"""Practice games on the local board for up to four players, party games for up
to eight, and training games.

X01 with a start score of its own for every player, Cricket, Cut-Throat,
Tactics, Wild Mouse, Random and Hidden Cricket, the party games, and the
training games; X01 and the Cricket games also as two teams of two, and
against the bot. With several players, a bull-off can decide who starts. X01
has the rules of play.autodarts.io: the In and Out mode straight, double or
master, the bull mode 25/50 or 50/50, and a round limit after which the
lowest score wins.

PracticeGame is the match frame of every game: the players, their seats and
teams, the bot, the bull-off, legs and sets, the tallies of the match, undo
and storage. The game itself is a mode of modes.py that the frame plays in.
"""

from __future__ import annotations

import copy
import random
from collections.abc import Callable, Collection, Iterable, Sequence
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any, cast

from .board import bounced_off, measured_mm
from .bot import (
    BOT_DARTS,
    DEFAULT_DELAY,
    MAX_DELAY,
    SLOWER,
    STEADY,
    aim_dart,
    figure_of,
    steps,
    valid_level,
)
from .bot_names import BotName, called
from .cricket import CRICKET_GAMES, CRICKET_NUMBERS
from .darts import EARLY, HOT, LATE, ROBOT, apart, shown
from .doubles import DoubleHits, DoubleStats
from .drill_match import DrillMatch
from .drills import DRILLS, CheckoutDrill, Drill, make_drill
from .evening import Evening, Seat, Share, key_of
from .facts import Teller, names_seat, seats_without
from .form import Effort, Form, Levels
from .modes import (
    PARTY_RULES,
    STATS_KEYS,
    STATS_LEGS,
    CricketMode,
    DrillMatchMode,
    DrillMode,
    Events,
    GameMode,
    PartyMode,
    VisitRefused,
    X01Mode,
)
from .moments import stamp
from .party import (
    ASCENDING,
    COUNT_UP_ROUNDS,
    GOLF_HOLES,
    GOTCHA_TARGET,
    MAX_ROUNDS,
    PARTY_GAMES,
    WORLD_ORDERS,
    BullOff,
    Killer,
    PartyGame,
    make_party,
    valid_gotcha_target,
)
from .party_bot import Goal
from .profiles import Profiles, clean_name, renamed_seats
from .rival import CLOSEST, EVEN, MOODS, WAITS, Rival
from .sayings import CALM, CHAT, Sayings, tension
from .scoring import (
    BULL_25_50,
    BULL_MODES,
    DOUBLE,
    MASTER,
    MODES,
    SCORE_BEDS,
    STRAIGHT,
    UNWINNABLE_START,
    VISIT_DARTS,
    bounded_count,
    rate,
    seat_after,
    unwinnable_rules,
)
from .scoring import average as _average
from .standing import standing
from .summary import HIGH_VISITS, Tally
from .training import hit_key
from .tricks import Tricks

GAMES = (101, 301, 501, 701, 901, 1001)
LEG_HISTORY = 10
MAX_PLAYERS = 4
# A party game takes a party: as many players as a tournament, each with a name.
PARTY_PLAYERS = 8
# X01 and the Cricket games take up to this many players, as Practice max
# players sets it, from MAX_PLAYERS, and the party games as many but at least
# PARTY_PLAYERS; every seat has a name of its own.
PLAYER_LIMIT = 12
NAME_SLOTS = PLAYER_LIMIT
MAX_LEGS = 11
MAX_SETS = 7
# A start score of its own: 0 plays the game's, otherwise 2 to 1001.
MAX_START = 1001
# Two teams of two: players 1 and 3 against players 2 and 4.
TEAM_PLAYERS = 4
# The rules of the practice game that players switch on and off.
OPTIONS = (
    "double_out",
    "double_in",
    "bull_off",
    "bull_off_distance",
    "personal_routes",
    "teams",
    "manual_entry",
    "three_in_a_bed",
    "bermuda_halve_on_miss",
    "last_round",
)
# The games to choose from, as the practice game select and start_game offer them.
GAME_OPTIONS = (*(str(game) for game in GAMES), *CRICKET_GAMES, *PARTY_GAMES, *DRILLS)
# The rules a match is played with, which a tournament sets for its matches.
MATCH_RULES = ("double_out", "double_in", "bull_off", "bull_off_distance")
# The X01 rules of play.autodarts.io: the In and Out mode, the bull mode and the
# round limit, 0 for none. Double in and double out stand for the In and Out
# mode double, and their switches and the actions' fields for double or straight.
X01_RULES = ("in_mode", "out_mode", "bull_mode", "max_rounds")
MODE_ALIASES = {"double_in": "in_mode", "double_out": "out_mode"}
DEFAULT_RULES: dict[str, str | int] = {
    "in_mode": STRAIGHT,
    "out_mode": DOUBLE,
    "bull_mode": BULL_25_50,
    "max_rounds": 0,
}
# How a leg that a player wins decides the match, see PracticeGame._result,
# and the events of a match that ends.
WON = "won"
DRAWN = "drawn"
MATCH_ENDS = ("match_won", "match_drawn")
# An In or Out mode of a seat's own in X01, for the first four seats like their
# start scores: game follows the game's mode, the others replace it, as when one
# player plays double out and a child straight out.
FOLLOW_GAME = "game"
SEAT_MODES = (FOLLOW_GAME, *MODES)
# The In and Out mode, and the attribute with the mode of every seat.
SEAT_RULES = {"in_mode": "in_modes", "out_mode": "out_modes"}
# A leg with a round limit ends after this many rounds at most.
ROUND_LIMIT = 50


def seats_of(game: str, limit: int = MAX_PLAYERS) -> int:
    """The seats of a game that the bot plays as well, by its option: as many as the
    limit, Practice max players, in X01 and the Cricket games, and at least eight in a
    party game; none in a training game or without one."""
    if game in PARTY_GAMES:
        return max(PARTY_PLAYERS, limit)
    return limit if game.isdigit() or game in CRICKET_GAMES else 0


def valid_start(value: object) -> bool:
    """0 for the game's start score, or a start score of 2 to 1001."""
    return type(value) is int and (value == 0 or 2 <= value <= MAX_START)


def valid_rule(rule: str, value: object) -> bool:
    """An In or Out mode, a bull mode, or a round limit of 0 to 50."""
    if rule == "max_rounds":
        return type(value) is int and 0 <= value <= ROUND_LIMIT
    choices = BULL_MODES if rule == "bull_mode" else MODES
    return rule in X01_RULES and value in choices


def valid_seat_modes(saved: object) -> list[str] | None:
    """Stored modes of the seats, one per seat with a start score of its own;
    a mode that is no mode follows the game's."""
    if not (isinstance(saved, list) and len(saved) == MAX_PLAYERS):
        return None
    return [mode if mode in SEAT_MODES else FOLLOW_GAME for mode in saved]


def seat_mode(own: str, game: str) -> str:
    """The mode a seat plays: its own, or the game's where it follows the game."""
    return game if own == FOLLOW_GAME else own


def valid_party_rule(rule: str, value: object) -> bool:
    """An order of Round the World, or a target score of Gotcha."""
    if rule == "gotcha_target":
        return valid_gotcha_target(value)
    return rule in PARTY_RULES and value in WORLD_ORDERS


def valid_delay(value: object) -> bool:
    """Seconds between the bot's darts: 0 to 10."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return False
    return 0 <= value <= MAX_DELAY


def renamed_slots(
    slots: list[str],
    names: tuple[str, str],
    new_name: str,
    playing: Collection[int] = (),
) -> list[str] | None:
    """Player slots with a player's new name, for slots with either name in
    any upper and lower case. A name is one player: the first of those slots
    that plays keeps the new name, or the first of them, and the others give
    it up. None when two of those slots play."""
    keys = {name.strip().casefold() for name in names}
    seats = [seat for seat, slot in enumerate(slots) if slot.casefold() in keys]
    kept = [seat for seat in seats if seat in playing]
    if len(kept) > 1:
        return None
    keep = [*kept, *seats][:1]
    return [
        new_name if seat in keep else "" if seat in seats else slot
        for seat, slot in enumerate(slots)
    ]


def valid_settings(saved: object) -> dict[str, Any] | None:
    """Stored match settings (see PracticeGame.settings), if they are sound."""
    if not isinstance(saved, dict):
        return None
    names, starts = saved.get("names"), saved.get("starts")
    # Up to version 1.9, four players had a name.
    if not (
        bounded_count(saved.get("players"), 1, NAME_SLOTS, 0)
        and isinstance(names, list)
        and MAX_PLAYERS <= len(names) <= NAME_SLOTS
        and all(isinstance(name, str) for name in names)
        and isinstance(starts, list)
        and len(starts) == MAX_PLAYERS
        and all(valid_start(start) for start in starts)
        and valid_level(saved.get("bot_level"))
        and bounded_count(saved.get("legs_to_win"), 1, MAX_LEGS, 0)
        and bounded_count(saved.get("sets_to_win"), 1, MAX_SETS, 0)
        and all(isinstance(saved.get(rule), bool) for rule in MATCH_RULES)
    ):
        return None
    kept = ("players", "bot_level", "legs_to_win", "sets_to_win", *MATCH_RULES)
    mood = saved.get("bot_mood")
    # Up to version 1.12, double in and double out were the In and Out mode.
    rules = {
        **DEFAULT_RULES,
        **{
            rule: DOUBLE if saved[alias] else STRAIGHT
            for alias, rule in MODE_ALIASES.items()
        },
    }
    return {
        **{key: saved[key] for key in kept},
        **{
            rule: saved[rule] if valid_rule(rule, saved.get(rule)) else rules[rule]
            for rule in X01_RULES
        },
        # Up to version 2.20, no bot adapted to the players.
        "bot_adapts": saved.get("bot_adapts") is True and saved["bot_level"] > 0,
        "bot_mood": mood if mood in MOODS else EVEN,
        "names": [clean_name(name) for name in names]
        + [""] * (PARTY_PLAYERS - len(names)),
        "starts": list(starts),
        # The seats' own In and Out modes, where players set one.
        **{
            key: modes
            for key in SEAT_RULES.values()
            if (modes := valid_seat_modes(saved.get(key))) is not None
        },
    }


@dataclass
class Player:
    """Scores of one player; remaining, darts and points restart every leg."""

    remaining: int = 0
    darts: int = 0
    points: int = 0
    # Legs won in the current set, or in the final set of a finished match.
    legs: int = 0
    sets: int = 0
    match_legs: int = 0
    match_darts: int = 0
    match_points: int = 0
    # Points of the first nine darts and darts thrown at a double, per leg.
    first9_points: int = 0
    first9_darts: int = 0
    at_double: int = 0
    # Cricket: marks per number, and the marks that counted per leg and match.
    marks: list[int] = field(default_factory=lambda: [0] * len(CRICKET_NUMBERS))
    marks_hit: int = 0
    match_marks: int = 0
    # Double in: scoring starts with the first double of the leg.
    opened: bool = False
    # Visits of 100+, 140+ and 180 points in the leg, as the tally of the
    # match counts them.
    scores_100: int = 0
    scores_140: int = 0
    scores_180: int = 0

    def new_leg(self, start: int, slots: int = len(CRICKET_NUMBERS)) -> None:
        self.remaining, self.darts, self.points = start, 0, 0
        self.first9_points, self.first9_darts, self.at_double = 0, 0, 0
        self.marks, self.marks_hit = [0] * slots, 0
        self.opened = False
        self.scores_100, self.scores_140, self.scores_180 = 0, 0, 0

    def high_visit(self, points: int) -> None:
        """An X01 visit of the leg, with the points it scored."""
        for low, key in HIGH_VISITS:
            if points >= low:
                setattr(self, key, getattr(self, key) + 1)
                return

    @classmethod
    def restored(cls, saved: object, slots: int = len(CRICKET_NUMBERS)) -> Player:
        data = saved if isinstance(saved, dict) else {}
        numbers = {
            key: bounded_count(data.get(key), 0, 10**6, 0)
            for key, value in asdict(cls()).items()
            if type(value) is int
        }
        marks = data.get("marks")
        valid = isinstance(marks, list) and len(marks) == slots
        return cls(
            **numbers,
            marks=[bounded_count(mark, 0, 3, 0) for mark in marks]
            if valid and isinstance(marks, list)
            else [0] * slots,
            opened=data.get("opened") is True,
        )


class PracticeGame:
    """Matches and training games played with the darts the board detects.

    The training session reports the darts of the current visit; a visit
    ends when the darts are pulled, and then the next player throws. With
    several players, legs make sets and sets make the match; the result stays
    until the next dart. The game being played is the mode: X01, a Cricket,
    party or training game, or none.
    """

    def __init__(self) -> None:
        # The game being played; see modes.py.
        self.mode = GameMode(self)
        # The randomness of the games that draw, such as Random Cricket; no
        # cryptographic randomness, which games need not.
        self.rng = random.Random()
        # The X01 rules: how a leg opens and ends, what the outer bull scores,
        # and the rounds after which the lowest score wins the leg, 0 for none.
        self.in_mode = STRAIGHT
        self.out_mode = DOUBLE
        self.bull_mode = BULL_25_50
        self.max_rounds = 0
        self.bull_off = False
        # The Out mode changed during a leg: the rule of the next leg.
        self.out_mode_next: str | None = None
        # Two darts in the same bull bed: the measured distance decides instead
        # of a rethrow; an option, as the official rules throw again.
        self.bull_off_distance = False
        # Checkout routes over the strongest doubles of the player at the board.
        self.personal_routes = False
        # Four players of X01 or Cricket play as two teams of two.
        self.teams = False
        # Darts entered by hand in Home Assistant, for missed detections.
        self.manual_entry = False
        # Wild Mouse with three in a bed, as its rules have it; casual players
        # often leave it out.
        self.three_in_a_bed = True
        # The bot's 3-dart average, 0 without it, and the seconds between its
        # darts. It takes the last seat in every game but the training games.
        self.bot_level = 0
        self.bot_delay = DEFAULT_DELAY
        # Whether it has a seat in the match: players come first, and where they take
        # them all, it sits the match out. In the party games, somebody has to invite
        # it: a bot left over from X01 joins none unasked.
        self.bot_sits = False
        self.bot_invited = False
        # A bot that adapts to the players, see rival.py: its level is the one that it
        # plays now, and changes with their visits.
        self.bot_adapts = False
        self.rival = Rival()
        # Its first name, another one in every match, see bot_names.py.
        self.bot_names = BotName()
        # The players and the bots of the other boards, which the coordinator knows.
        self.names_elsewhere: Callable[[], Iterable[str]] = tuple
        # The visits in a row in which the bot got nowhere, for the steps closer to the
        # board, and whether a player did since its last one.
        self.bot_tries = 0
        self._moved = False
        # The time now, for what happens without a dart; without a clock, no evening is
        # over before its next one.
        self.clock: Callable[[], datetime] | None = None
        # A start score of their own per player; 0 plays the game's.
        self.starts = [0] * MAX_PLAYERS
        # An In and Out mode of their own per player in X01, FOLLOW_GAME for
        # the game's, and a seat's Out mode changed during a leg, for the next.
        self.in_modes = [FOLLOW_GAME] * MAX_PLAYERS
        self.out_modes = [FOLLOW_GAME] * MAX_PLAYERS
        self.out_modes_next: list[str | None] = [None] * MAX_PLAYERS
        self.golf_holes = GOLF_HOLES[0]
        self.count_up_rounds = COUNT_UP_ROUNDS
        # Bermuda halves the score of a visit without a hit, as play.autodarts.io
        # does; Round the World goes round in an order; Gotcha counts up to this.
        self.bermuda_halve_on_miss = True
        # Whether the open games also have a last round among people, see OpenGame.
        self.last_round = False
        self.round_the_world_order = ASCENDING
        self.gotcha_target = GOTCHA_TARGET
        # The bull-off before a match of several players, while it runs.
        self.bulling: BullOff | None = None
        self.legs_to_win = 1
        self.sets_to_win = 1
        # A tournament match of a best of an even number of legs, which ends in
        # a draw when both players are one leg short of the match; see _drawn.
        self.draws = False
        # A name for each seat: eight, and one more for each seat of X01 and
        # the Cricket games beyond them.
        self.names = [""] * PARTY_PLAYERS
        # The most players of X01, the Cricket and the party games, the bot's
        # seat included; party games take at least eight.
        self.max_players = MAX_PLAYERS
        self.players = [Player()]
        self.current = 0
        # Visits booked in the X01 leg being played, which count its rounds.
        self.leg_visits = 0
        # Who throws first in the current leg, and in the current set: the
        # throw passes on every leg within a set and every set within the match.
        self.starter = 0
        self.set_starter = 0
        self.winner: int | None = None
        # The match ended in a draw: it is over without a winner.
        self.tied = False
        self.legs: list[dict[str, Any]] = []
        self.leg_stats: list[dict[str, int]] = []
        self.legs_total = 0
        # Every player's numbers of the match, and the summary of the last match.
        self.tallies = [Tally()]
        self.summary: dict[str, Any] | None = None
        # When the first dart of the match landed, for the training calendar.
        self.match_started: str | None = None
        # Raised with every new match, so that a game is told from the one
        # before it, after a restart too; see lifecycle.py.
        self.serial = 0
        # Every training game, with its results of every session.
        self.drills: dict[str, Drill] = {kind: make_drill(kind) for kind in DRILLS}
        self.profiles = Profiles()
        self.doubles = DoubleStats()
        self.double_hits = DoubleHits()
        # A tournament keeps a finished match until its next match starts, and
        # leaves the settings from before it to come back with the next match
        # after it, or with the next change of a setting.
        self.hold = False
        self.resume: dict[str, Any] | None = None
        # What Home Assistant calls the room of the board, if it knows it.
        self.room: Callable[[], str | None] = lambda: None
        self._visit: list[dict[str, Any]] = []
        # Board positions of the visit's darts, where the board reports them.
        self._positions: list[tuple[float, float] | None] = []
        # What happened in the game, visit by visit, for whoever can't tell it from
        # the states of the board, see facts.py.
        self.facts = Teller(self)
        # What the evening has brought so far, over all its games, see evening.py.
        self.evening = Evening()
        # The small surprises of the visits, see tricks.py.
        self.tricks = Tricks(self.evening)
        # What the caller has to say besides the numbers, see sayings.py.
        self.sayings = Sayings(self.evening, self._luck)
        # The number of the visit at the board, which grows with every visit and leg
        # and comes back with an undo, and that of the first visit of the match.
        self.visit_id = 1
        self._first_visit = 1
        # The leg being played, counted through the match from 1, also one that ended
        # in a tie; in a training game, how often it was started again.
        self.leg_number = 1
        # The leg before in the match, see _ended_leg.
        self.last_leg: dict[str, Any] | None = None
        # The seats the players had when the match began, which tell a player who
        # moved up after somebody left, see key.
        self._places = [1]
        # Darts of the current visit thrown before the leg began.
        self._skip = 0
        # Who threw them, where a player left with darts in the board: the name, or ""
        # for a guest.
        self._gone: str | None = None
        self._announced: str | None = None

    def _luck(self, visit: int) -> random.Random:
        """Chance for the sayings of a visit, the same however often it is asked."""
        self.tricks.rolls(visit)
        return random.Random(f"{self.tricks.seed}.{visit}.saying")

    @property
    def goes_on(self) -> bool:
        """Whether a game or a training game is played, also one that waits for darts."""
        return self.played != "" and not self.over

    def at_the_board(self) -> list[str]:
        """The names of the players of the game that goes on, none between games."""
        seats = range(len(self.players)) if self.goes_on else ()
        return [name for seat in seats if (name := self._name(seat))]

    @property
    def over(self) -> bool:
        """The match is over: it has a winner, or it ended in a draw."""
        return self.winner is not None or self.tied

    @property
    def double_out(self) -> bool:
        """The Out mode double, which statistics and records count checkouts with."""
        return self.out_mode == DOUBLE

    @double_out.setter
    def double_out(self, enabled: bool) -> None:
        self.out_mode = DOUBLE if enabled else STRAIGHT

    @property
    def double_in(self) -> bool:
        """The In mode double."""
        return self.in_mode == DOUBLE

    @double_in.setter
    def double_in(self, enabled: bool) -> None:
        self.in_mode = DOUBLE if enabled else STRAIGHT

    # -- storage ---------------------------------------------------------------

    def restore(self, saved: object) -> None:
        if not isinstance(saved, dict):
            return
        for option in OPTIONS:
            if isinstance(saved.get(option), bool):
                setattr(self, option, saved[option])
        # Up to version 1.12, double in and double out were the In and Out mode.
        for rule in X01_RULES:
            if valid_rule(rule, saved.get(rule)):
                setattr(self, rule, saved[rule])
        starts = saved.get("starts")
        if isinstance(starts, list) and len(starts) == MAX_PLAYERS:
            self.starts = [start if valid_start(start) else 0 for start in starts]
        # A store keeps the seats' own modes only where one is set.
        for key in SEAT_RULES.values():
            modes = valid_seat_modes(saved.get(key))
            setattr(self, key, modes or [FOLLOW_GAME] * MAX_PLAYERS)
        if saved.get("golf_holes") in GOLF_HOLES:
            self.golf_holes = saved["golf_holes"]
        self.count_up_rounds = bounded_count(
            saved.get("count_up_rounds"), 1, MAX_ROUNDS, COUNT_UP_ROUNDS
        )
        for rule in PARTY_RULES:
            if valid_party_rule(rule, saved.get(rule)):
                setattr(self, rule, saved[rule])
        self.legs_to_win = bounded_count(saved.get("legs_to_win"), 1, MAX_LEGS, 1)
        self.sets_to_win = bounded_count(saved.get("sets_to_win"), 1, MAX_SETS, 1)
        # Up to version 2.7, no match ended in a draw.
        self.draws = saved.get("draws") is True
        level, delay = saved.get("bot_level"), saved.get("bot_delay")
        self.bot_level = level if type(level) is int and valid_level(level) else 0
        # Up to version 2.20, no bot adapted to the players or stepped closer.
        rival = saved.get("rival")
        kept = rival if isinstance(rival, dict) else {}
        self.rival.restore(kept)
        self.bot_adapts = kept.get("adapts") is True and self.bot_level > 0
        self.bot_tries = bounded_count(kept.get("tries"), 0, 10**6, 0)
        self.bot_names.restore(saved.get("bot_names"))
        self._moved = kept.get("moved") is True
        self.bot_delay = (
            float(delay)
            if isinstance(delay, int | float) and valid_delay(delay)
            else DEFAULT_DELAY
        )
        names = saved.get("names")
        if isinstance(names, list):
            self.names = [
                clean_name(name) if isinstance(name, str) else ""
                for name in [*names, *[""] * PARTY_PLAYERS][
                    : max(PARTY_PLAYERS, min(len(names), NAME_SLOTS))
                ]
            ]
        self.max_players = bounded_count(
            saved.get("max_players"), MAX_PLAYERS, PLAYER_LIMIT, MAX_PLAYERS
        )
        players = saved.get("players")
        if not (isinstance(players, list) and 0 < len(players) <= NAME_SLOTS):
            # Version 1.2 stored a single player at the top level.
            players = [
                {"remaining": saved.get("remaining"), "darts": saved.get("darts")}
            ]
        drill = saved.get("drill")
        # A training game of several players is stored as a match, by its game.
        alone = drill in DRILLS
        mode = self._mode(
            drill if alone else saved.get("game"),
            len(players),
            alone and len(players) > 1,
        )
        if mode.drill is None and not mode.playing:
            # A store without a game it knows keeps the X01 game being played.
            mode = self._mode(self.game, len(players))
        self.mode = mode
        slots = self.mode.slots()
        self.players = [Player.restored(player, slots) for player in players]
        last = len(self.players) - 1
        # Before the bot played the party games, the store didn't say whether it had a
        # seat: it had one in X01 and Cricket, and none in a party game.
        sits = saved.get("bot_sits")
        self.bot_sits = (
            sits
            if isinstance(sits, bool)
            else self.bot_level > 0 and self.mode.bot and self.mode.party is None
        )
        self.bot_invited = saved.get("bot_invited") is True
        self.current = bounded_count(saved.get("current"), 0, last, 0)
        self.leg_visits = bounded_count(saved.get("leg_visits"), 0, 10**6, 0)
        self.starter = bounded_count(saved.get("starter"), 0, last, 0)
        # Up to version 1.5, the starter passed on every leg; the legs of the
        # current set tell who started it.
        played = sum(player.legs for player in self.players)
        self.set_starter = bounded_count(
            saved.get("set_starter"),
            0,
            last,
            (self.starter - played) % len(self.players),
        )
        winner = saved.get("winner")
        self.winner = winner if type(winner) is int and 0 <= winner <= last else None
        self.tied = self.winner is None and saved.get("tied") is True
        self.mode.restore(saved)
        # A bull-off decides who starts a match, and a training game has none.
        self.bulling = (
            BullOff.restored(saved.get("bulling"), len(self.players))
            if self.mode.playing
            else None
        )
        stats = saved.get("leg_stats")
        self.leg_stats = [
            {key: record[key] for key in STATS_KEYS}
            for record in (stats if isinstance(stats, list) else [])
            if isinstance(record, dict)
            and all(
                type(record.get(key)) is int and record[key] >= 0 for key in STATS_KEYS
            )
        ][:STATS_LEGS]
        total = saved.get("legs_total")
        self.legs_total = total if type(total) is int and total >= 0 else 0
        self.profiles.restore(saved.get("profiles"))
        self.doubles.restore(saved.get("doubles"))
        self.double_hits.restore(saved.get("double_hits"))
        drills = saved.get("drills")
        for drill_kind, drill in self.drills.items():
            state = drills.get(drill_kind) if isinstance(drills, dict) else None
            if isinstance(state, dict):
                drill.restore(state)
        legs = saved.get("legs")
        self.legs = [
            dict(leg)
            for leg in (legs if isinstance(legs, list) else [])
            if isinstance(leg, dict)
            and leg.get("game") in (*GAMES, *CRICKET_GAMES, *PARTY_GAMES, *DRILLS)
            and type(leg.get("darts")) is int
            # A party game passed without darts to its end has none, and so has
            # an X01 leg the round limit decided after passes.
            and (
                leg["darts"] > 0
                or (
                    leg["darts"] == 0
                    and (leg["game"] in (*PARTY_GAMES, *DRILLS) or "rounds" in leg)
                )
            )
        ][:LEG_HISTORY]
        self._restore_match(saved)

    def _restore_match(self, saved: dict[str, Any]) -> None:
        """The tallies of the match, its summary and an Out mode waiting for
        the next leg; stores before version 1.6 have none of them, and up to
        version 1.12 a double out waited."""
        pending = saved.get("out_mode_next", saved.get("double_out_next"))
        if isinstance(pending, bool):
            pending = DOUBLE if pending else STRAIGHT
        self.out_mode_next = pending if valid_rule("out_mode", pending) else None
        waiting = saved.get("out_modes_next")
        self.out_modes_next = (
            [mode if mode in SEAT_MODES else None for mode in waiting]
            if isinstance(waiting, list) and len(waiting) == MAX_PLAYERS
            else [None] * MAX_PLAYERS
        )
        self.resume = valid_settings(saved.get("resume"))
        tallies = saved.get("tallies")
        self.tallies = (
            [Tally.restored(tally) for tally in tallies]
            if isinstance(tallies, list) and len(tallies) == len(self.players)
            else [Tally() for _ in self.players]
        )
        summary = saved.get("summary")
        self.summary = (
            copy.deepcopy(summary)
            if isinstance(summary, dict) and isinstance(summary.get("players"), list)
            else None
        )
        started = saved.get("match_started")
        self.match_started = started if isinstance(started, str) else None
        serial = saved.get("serial")
        self.serial = serial if type(serial) is int and serial >= 0 else 0
        # Up to version 2.11, nobody counted visits and legs, and nothing was told.
        self.facts.restore(saved.get("moments"))
        tricks = saved.get("tricks")
        self.tricks.restore(tricks)
        self.sayings.restore(saved.get("sayings"))
        if "evening" in saved:
            self.evening.restore(saved["evening"])
        else:
            self.evening.adopt(tricks)
        self.visit_id = bounded_count(saved.get("visit_id"), 1, 10**9, 1)
        self._first_visit = bounded_count(
            saved.get("first_visit"), 1, self.visit_id, self.visit_id
        )
        self.leg_number = bounded_count(saved.get("leg"), 1, 10**6, 1)
        last_leg, places = saved.get("last_leg"), saved.get("places")
        self.last_leg = (
            last_leg
            if isinstance(last_leg, dict) and isinstance(last_leg.get("winners"), list)
            else None
        )
        self._places = (
            list(places)
            if isinstance(places, list) and len(places) == len(self.players)
            else list(range(1, len(self.players) + 1))
        )

    def stored(self) -> dict[str, Any]:
        own = self.mode.stored()
        return {
            "game": self.mode.kind,
            "double_out": self.double_out,
            "double_in": self.double_in,
            **{rule: getattr(self, rule) for rule in X01_RULES},
            "bull_off": self.bull_off,
            "bull_off_distance": self.bull_off_distance,
            "personal_routes": self.personal_routes,
            "teams": self.teams,
            "starts": list(self.starts),
            **self._seat_modes_stored(),
            "manual_entry": self.manual_entry,
            "three_in_a_bed": self.three_in_a_bed,
            "bot_level": self.bot_level,
            "bot_delay": self.bot_delay,
            "bot_sits": self.bot_sits,
            "bot_invited": self.bot_invited,
            "rival": {
                "adapts": self.bot_adapts,
                "tries": self.bot_tries,
                "moved": self._moved,
                **self.rival.stored(),
            },
            "bot_names": self.bot_names.stored(),
            # Kept only when set, so that a store of four players stays as it was.
            **(
                {"max_players": self.max_players}
                if self.max_players != MAX_PLAYERS
                else {}
            ),
            "golf_holes": self.golf_holes,
            "count_up_rounds": self.count_up_rounds,
            "bermuda_halve_on_miss": self.bermuda_halve_on_miss,
            "last_round": self.last_round,
            **{rule: getattr(self, rule) for rule in PARTY_RULES},
            "drawn": own["drawn"],
            "doubles": self.doubles.stored(),
            "double_hits": self.double_hits.stored(),
            "party": own["party"],
            "bulling": self.bulling.stored() if self.bulling else None,
            "legs_to_win": self.legs_to_win,
            "sets_to_win": self.sets_to_win,
            "draws": self.draws,
            "names": list(self.names),
            "players": [asdict(player) for player in self.players],
            "current": self.current,
            "leg_visits": self.leg_visits,
            "starter": self.starter,
            "set_starter": self.set_starter,
            "winner": self.winner,
            "tied": self.tied,
            "legs": [dict(leg) for leg in self.legs],
            "leg_stats": [dict(record) for record in self.leg_stats],
            "legs_total": self.legs_total,
            "drill": self.drill,
            "drills": {kind: drill.stored() for kind, drill in self.drills.items()},
            "profiles": self.profiles.stored(),
            "out_mode_next": self.out_mode_next,
            "resume": copy.deepcopy(self.resume),
            "tallies": [tally.stored() for tally in self.tallies],
            "summary": copy.deepcopy(self.summary),
            "match_started": self.match_started,
            "serial": self.serial,
            "moments": self.facts.stored(),
            "tricks": self.tricks.stored(),
            "sayings": self.sayings.stored(),
            "evening": self.evening.stored(),
            "visit_id": self.visit_id,
            "first_visit": self._first_visit,
            "leg": self.leg_number,
            "last_leg": self.last_leg,
            "places": list(self._places),
        }

    def _seat_modes_stored(self) -> dict[str, Any]:
        """The seats' own In and Out modes and those waiting for the next leg,
        kept only when one is set, so that a store without them stays as it was."""
        stored: dict[str, Any] = {
            key: list(getattr(self, key))
            for key in SEAT_RULES.values()
            if any(mode != FOLLOW_GAME for mode in getattr(self, key))
        }
        if any(mode is not None for mode in self.out_modes_next):
            stored["out_modes_next"] = list(self.out_modes_next)
        return stored

    # -- settings --------------------------------------------------------------

    def play(
        self,
        game: int | str,
        players: int | None = None,
        bot: bool | None = None,
        alone: bool = False,
    ) -> None:
        """Start a match of X01, a Cricket or party game, or a training game,
        with this many players besides the bot or as many as before.

        `bot` says whether somebody asked for the bot, which a party game needs to have
        it; where nobody says anything, it stays in the party games once it is there. 0
        stops playing. With alone, a training game is for player 1, and the others keep
        their seats for the next match.
        """
        self._resume()
        humans = self.humans if players is None else players
        if bot is None:
            bot = self.bot_invited and self.mode.party is not None
        self.bot_invited = bot
        self.mode = self._mode(game, humans, alone)
        # The bot joins the games it plays, and leaves the others.
        self.set_players(humans)

    def _mode(self, kind: object, players: int, alone: bool = False) -> GameMode:
        """The mode factory: the mode that plays a game named as the select
        names it, or as an X01 start score; no game for anything else."""
        if isinstance(kind, str):
            if kind in DRILLS:
                if players > 1 and not alone:
                    match = DrillMatch(kind, players)
                    return DrillMatchMode(self, match)
                return DrillMode(self, kind, alone)
            if kind in CRICKET_GAMES:
                return CricketMode(self, kind)
            if kind in PARTY_GAMES:
                return PartyMode(self, self._party(kind, players))
        if isinstance(kind, int) and kind in GAMES:
            return X01Mode(self, kind)
        return GameMode(self)

    def _party(self, kind: str, players: int) -> PartyGame:
        """A party game with the rules players chose for it."""
        options: dict[str, dict[str, Any]] = {
            "bermuda": {"halve": self.bermuda_halve_on_miss},
            "round_the_world": {"order": self.round_the_world_order},
            "gotcha": {"target": self.gotcha_target, "out_mode": self.out_mode},
        }
        rounds = {"golf": self.golf_holes, "count_up": self.count_up_rounds}
        return make_party(kind, players, rounds.get(kind), **options.get(kind, {}))

    @property
    def game(self) -> int:
        """The X01 start score of the game being played; 0 in another game."""
        return self.mode.game

    @game.setter
    def game(self, start: int) -> None:
        """Play X01 from this start score, or no game with 0, in the match as
        it is."""
        self.mode = self._mode(start, len(self.players))

    @property
    def cricket(self) -> str | None:
        """The Cricket game being played: cricket, cut_throat or tactics."""
        return self.mode.cricket

    @property
    def party(self) -> PartyGame | None:
        """The party game being played."""
        return self.mode.party

    @property
    def drill(self) -> str | None:
        """The training game played instead of a match, if any."""
        return self.mode.drill

    def playing_drill(self) -> Drill | None:
        """The training game of the player at the board in a match of one, with the
        darts of the visit; None in a bull-off, a tie or after the match."""
        match = self.party
        if not isinstance(match, DrillMatch) or match.tied or self.over or self.bulling:
            return None
        return match.live(self.current, self._thrown())

    @property
    def checkout_rng(self) -> random.Random:
        """Where the checkout training takes its targets from."""
        return cast(CheckoutDrill, self.drills["checkout"])._rng

    @property
    def drawn(self) -> tuple[int, ...] | None:
        """The numbers Random and Hidden Cricket drew for the leg."""
        return self.mode.drawn

    @drawn.setter
    def drawn(self, numbers: tuple[int, ...]) -> None:
        self.mode.drawn = tuple(numbers)

    @property
    def humans(self) -> int:
        """The players at the board without the bot."""
        return len(self.players) - (self.bot_seat is not None)

    @property
    def seats(self) -> int:
        """The players the game takes: max_players in X01 and the Cricket games,
        as many but at least eight in the other games and before one is chosen."""
        if self.mode.game or self.mode.cricket:
            return self.max_players
        return max(PARTY_PLAYERS, self.max_players)

    def set_players(self, count: int) -> None:
        """Players besides the bot; the bot takes a seat of its own after them, if they
        leave it one."""
        self._resume()
        humans = min(bounded_count(count, 1, NAME_SLOTS, 1), self.seats)
        mode = self.mode
        if isinstance(mode, DrillMatchMode):
            # A second player makes a training game a match, and the last one ends it.
            self.mode = self._mode(mode.kind, humans)
        elif isinstance(mode, DrillMode) and not mode.alone:
            self.mode = self._mode(mode.drill, humans)
        self.bot_sits = self._bot_joins(humans)
        self.players = [Player() for _ in range(humans + self.bot_sits)]
        self.new_match()

    def _bot_joins(self, humans: int) -> bool:
        """Whether the bot plays the game with so many players: once it has a level, if
        they leave it a seat, and in a party game if somebody invited it."""
        invited = self.bot_invited or self.mode.party is None
        return self.bot_level > 0 and self.mode.bot and invited and humans < self.seats

    def set_max_players(self, count: int) -> None:
        """The most players of X01, the Cricket and the party games, the bot's
        seat included; a match with more players starts anew with as many as
        fit."""
        self._resume()
        count = bounded_count(count, MAX_PLAYERS, PLAYER_LIMIT, self.max_players)
        if count == self.max_players:
            return
        self.max_players = count
        if len(self.players) > self.seats:
            self.set_players(self.humans)

    def set_bot(self, level: int) -> None:
        """The bot's level, 0 without the bot, which it keeps from now on. A bot that
        joins or leaves the game being played starts a new match; otherwise the new
        level plays from the bot's next dart."""
        self._resume()
        if not valid_level(level):
            return
        new = not self.bot_level
        self.bot_adapts, self.bot_level = False, level
        self._bot_comes(new)

    def adapt_bot(self) -> None:
        """A bot that adapts to the players from now on. Like a new level, it starts a
        new match only where the bot joins the game."""
        self._resume()
        new = not self.bot_level
        self.bot_adapts = True
        self._meet()
        self._bot_comes(new)

    def _bot_comes(self, new: bool) -> None:
        """Another bot is set, or none any more. One that nobody had set before, or that
        comes before the first dart, joins the game being played, also a party game; one
        that sits the match out goes on doing so."""
        comes = self.bot_level > 0 and (new or self.fresh)
        self.bot_invited = self.bot_invited or comes
        joins = self._bot_joins(self.humans)
        if joins != self.bot_sits and (comes or self.bot_sits):
            self.set_players(self.humans)

    def set_mood(self, mood: str) -> None:
        """How the bot that adapts plays against its players, also for the next one."""
        self._resume()
        self.rival.mood = mood
        if self.bot_adapts:
            self._meet()

    def _meet(self) -> None:
        """The bot that adapts looks at its players, before their next visit."""
        self.rival.meet(self.levels(), self.mode.skill)
        self.bot_level = self.rival.level(self.mode.skill)

    def set_format(self, legs: int | None = None, sets: int | None = None) -> None:
        """Legs to win a set and sets to win the match, which start the match
        anew; a format players set ends in no draw. A training game has neither
        legs nor sets and goes on."""
        self._resume()
        self.draws = False
        if legs is not None:
            self.legs_to_win = bounded_count(legs, 1, MAX_LEGS, self.legs_to_win)
        if sets is not None:
            self.sets_to_win = bounded_count(sets, 1, MAX_SETS, self.sets_to_win)
        if self.mode.playing:
            self.new_match()

    def set_start(self, index: int, start: int) -> None:
        """A start score of the player's own, or 0 for the game's. It starts
        the match anew where a player starts from another score with it: only
        X01 has start scores, and a seat that rests changes none."""
        self._resume()
        before = self._starts()
        if 0 <= index < MAX_PLAYERS and valid_start(start):
            self.starts[index] = start
        if self._starts() != before:
            self.new_match()

    def _starts(self) -> list[int]:
        """The score every player starts a leg from; 0 in every game but X01."""
        return [self.mode.start(index) for index in range(len(self.players))]

    def set_rounds(
        self, golf_holes: int | None = None, count_up_rounds: int | None = None
    ) -> None:
        """Holes of Golf and rounds of Count-Up; a change starts the game anew
        while it is played."""
        self._resume()
        before = {
            "golf_holes": self.golf_holes,
            "count_up_rounds": self.count_up_rounds,
        }
        if golf_holes in GOLF_HOLES:
            self.golf_holes = golf_holes
        if count_up_rounds is not None:
            self.count_up_rounds = bounded_count(
                count_up_rounds, 1, MAX_ROUNDS, self.count_up_rounds
            )
        self._restart(
            *(
                setting
                for setting, value in before.items()
                if getattr(self, setting) != value
            )
        )

    def set_party_rule(self, rule: str, value: str | int) -> None:
        """The order of Round the World or the target score of Gotcha; a
        change starts the game anew while it is played."""
        self._resume()
        if not valid_party_rule(rule, value) or value == getattr(self, rule):
            return
        setattr(self, rule, value)
        self._restart(rule)

    def set_option(self, option: str, enabled: bool) -> None:
        """Switch a rule of the game on or off.

        Double in and double out set the In and Out mode to double or straight,
        see set_rule. A rule that a game is made with starts the game anew
        while it is played, such as three in a bed of Wild Mouse, which changes
        the targets to close.
        """
        if option in MODE_ALIASES:
            self.set_rule(MODE_ALIASES[option], DOUBLE if enabled else STRAIGHT)
            return
        self._resume()
        changed = enabled != getattr(self, option)
        setattr(self, option, enabled)
        if changed:
            self._restart(option)

    def _restart(self, *changed: str) -> None:
        """Start the game being played anew when a setting it is made with
        changed, such as the holes of Golf."""
        if set(changed) & set(self.mode.settings):
            self.play(self.mode.kind)

    def set_rule(self, rule: str, value: str | int) -> bool:
        """Set an X01 rule; whether it changed what players set.

        The Out mode changes a leg only before its first dart; once darts
        count, it applies from the next leg. A leg keeps its rules, so none
        becomes unwinnable, as for a player on 1 when double out comes on.
        """
        self._resume()
        if not valid_rule(rule, value) or value == self.rule(rule):
            return False
        if rule == "out_mode" and self._leg_begun():
            self.out_mode_next = None if value == self.out_mode else str(value)
            return True
        setattr(self, rule, value)
        if rule == "out_mode":
            self.out_mode_next = None
            self.mode.out_mode_changed()
        return True

    def set_seat_rule(self, index: int, rule: str, value: str) -> bool:
        """A seat's own In or Out mode of X01, or FOLLOW_GAME for the game's;
        whether it changed what players set.

        The seat's Out mode follows the rule of the game's (see set_rule): it
        changes a leg only before its first dart, and once darts count, it
        applies from the next leg, so that no player is left on a score the
        new mode cannot finish. The In mode applies at once.
        """
        self._resume()
        if (
            not 0 <= index < MAX_PLAYERS
            or rule not in SEAT_RULES
            or value not in SEAT_MODES
            or value == self.seat_rule(index, rule)
        ):
            return False
        modes: list[str] = getattr(self, SEAT_RULES[rule])
        if rule == "out_mode" and self._leg_begun():
            self.out_modes_next[index] = None if value == modes[index] else value
            return True
        modes[index] = value
        if rule == "out_mode":
            self.out_modes_next[index] = None
        return True

    def seat_rule(self, index: int, rule: str) -> str:
        """A seat's own In or Out mode as players set it, FOLLOW_GAME for the
        game's; the Out mode may wait for the next leg."""
        waiting = self.out_modes_next[index] if rule == "out_mode" else None
        own: list[str] = getattr(self, SEAT_RULES[rule])
        return waiting or own[index]

    def mode_of(self, index: int, rule: str) -> str:
        """The In or Out mode the player in a seat plays the leg with: the
        seat's own in X01, otherwise the game's. Seats beyond the fourth, and
        every game but X01, such as Gotcha, follow the game."""
        game: str = getattr(self, rule)
        if index >= MAX_PLAYERS or not self.mode.game:
            return game
        own: list[str] = getattr(self, SEAT_RULES[rule])
        return seat_mode(own[index], game)

    def own_modes(self) -> bool:
        """Whether a seat plays an In or Out mode of its own, as players set it."""
        return any(
            self.seat_rule(index, rule) != FOLLOW_GAME
            for rule in SEAT_RULES
            for index in range(MAX_PLAYERS)
        )

    def follow_game(self) -> None:
        """Every seat plays the game's In and Out mode, as in a tournament."""
        self.in_modes = [FOLLOW_GAME] * MAX_PLAYERS
        self.out_modes = [FOLLOW_GAME] * MAX_PLAYERS
        self.out_modes_next = [None] * MAX_PLAYERS

    def unwinnable(
        self,
        starts: list[int] | None = None,
        rules: dict[str, Any] | None = None,
        seats: dict[str, list[str]] | None = None,
    ) -> bool:
        """Whether a seat would start from 3 with In and Out modes that cannot
        win it (see unwinnable_rules), with these start scores, rules or own
        modes of the seats instead of the current ones: each seat with its own
        modes, or the game's. Double in and double out stand for the modes
        double or straight."""
        given = dict(rules or {})
        for alias, rule in MODE_ALIASES.items():
            if alias in given and rule not in given:
                given[rule] = DOUBLE if given[alias] else STRAIGHT
        own = {
            rule: (seats or {}).get(rule)
            or [self.seat_rule(index, rule) for index in range(MAX_PLAYERS)]
            for rule in SEAT_RULES
        }
        scores = (self.starts if starts is None else starts)[: len(self.players)]
        return any(
            start == UNWINNABLE_START
            and unwinnable_rules(
                *(
                    seat_mode(own[rule][index], given.get(rule, self.rule(rule)))
                    for rule in SEAT_RULES
                )
            )
            for index, start in enumerate(scores)
        )

    def setting(self, option: str) -> bool:
        """A rule as players set it; double out may wait for the next leg."""
        if option == "double_out":
            return bool(self.rule("out_mode") == DOUBLE)
        return bool(getattr(self, option))

    def rule(self, rule: str) -> Any:
        """An X01 rule as players set it; the Out mode may wait for the next leg."""
        if rule == "out_mode" and self.out_mode_next is not None:
            return self.out_mode_next
        return getattr(self, rule)

    def tournament_setting(self, option: str) -> bool:
        """A rule of a match for a tournament to play, see setting; a
        tournament plays straight or double in and out, and master comes
        closest to double."""
        if option in MODE_ALIASES:
            return bool(self.rule(MODE_ALIASES[option]) != STRAIGHT)
        return self.setting(option)

    def plain_rules(self) -> bool:
        """Whether X01 is played with the rules a tournament knows: straight or
        double in and out for every player alike, the outer bull 25 and no
        round limit."""
        return (
            MASTER not in (self.in_mode, self.rule("out_mode"))
            and self.bull_mode == BULL_25_50
            and not self.max_rounds
            and not self.own_modes()
        )

    def _leg_begun(self) -> bool:
        """Darts of the X01 or Gotcha leg in progress count already."""
        return bool(
            self.mode.uses_out_mode
            and not self.over
            and (any(player.darts for player in self.players) or self._scoring())
        )

    def set_name(self, index: int, name: str) -> None:
        """A player's name, without the characters no name contains."""
        self._resume()
        if 0 <= index < NAME_SLOTS:
            self.names.extend([""] * (index + 1 - len(self.names)))
            self.names[index] = clean_name(name)
            if self.bot_adapts and self.fresh:
                self._meet()
            if self.names[index]:
                # A guest's dart waits for nobody else.
                self.evening.waiting.pop(index, None)
            self.bot_makes_room()

    def rename(self, index: int, name: str) -> bool:
        """Name one seat, as *Practice player N* does; whether it took the name.

        A name is one player, in any upper and lower case: a seat in play
        keeps a name it has, so another seat cannot take it, while a resting
        seat or the bot's seat, which keeps the name of whoever sat there
        before, gives it up.
        """
        self._resume()
        key = clean_name(name).casefold()
        twins = [
            seat
            for seat, other in enumerate(self.names)
            if key and seat != index and other.casefold() == key
        ]
        if any(seat < len(self.players) and seat != self.bot_seat for seat in twins):
            return False
        for seat in twins:
            self.names[seat] = ""
        if key and index < len(self.players) and index != self.bot_seat:
            self._called(index, clean_name(name))
        self.set_name(index, name)
        return True

    def _called(self, index: int, name: str) -> None:
        """Another name for a seat in the middle of a match, or while its result still
        shows: for the evening, a guest who gets a name stays the same person, and so
        does a name that was mistyped, which has finished no leg. The dart that somebody
        dressed goes along, also when nobody has thrown yet."""
        old, fresh = self.names[index], self.fresh
        profiles = self.profiles
        if not old:
            waiting, _ = self.evening.waiting.get(index, ({}, None))
            here = {} if fresh else self.evening.dart_of(Seat(index, None))
            profiles.hand_dart(name, waiting or here)
            if not fresh:
                self.evening.name(index, name)
            return
        profile = profiles.players.get(key_of(old))
        mistyped = not fresh and (profile is None or not profile.legs_played)
        if mistyped:
            self.evening.rename(old, name)
        if profile is None or key_of(old) == key_of(name):
            return
        # A name that nobody ever threw under was one for its dart alone.
        alone = profiles.only_dressed(old)
        if mistyped or (alone and key_of(name) not in profiles.players):
            profiles.hand_dart(name, profile.dart)
            profile.dart = {}
            if alone:
                del profiles.players[key_of(old)]

    def seat_first(self, name: str) -> None:
        """Give the first seat to a player, for a training game: whoever sat there
        takes the seat that the player had, if any, so that both play the next
        match."""
        key = clean_name(name).casefold()
        first = self.names[0]
        for seat, other in enumerate(self.names[1:], 1):
            if key and other.casefold() == key:
                self.names[seat] = first
                self.evening.move({0: seat, seat: 0})
        self.names[0] = clean_name(name)

    def new_evening(self) -> None:
        """Begins the evening anew, without the darts that are still on the board."""
        self.evening.clear(self.visit_id if self._thrown() else None)

    def forget(self, name: str) -> None:
        """Clear the player slots with this name, in any upper and lower case,
        also in the settings a tournament left to come back to."""
        key = key_of(name)

        def cleared(names: list[str]) -> list[str]:
            return ["" if slot.casefold() == key else slot for slot in names]

        self.names = cleared(self.names)
        self.evening.forget(name)
        if self.resume:
            self.resume["names"] = cleared(self.resume["names"])

    def rename_player(self, name: str, new_name: str) -> bool:
        """A player's new name in the player slots, also in the settings a
        tournament left to come back to, and in the legs and the summary of the
        last match that the cards show. A name is one player, as with *Practice
        player N*: where the new name has a slot already, a seat in play keeps
        the name and the other slot gives it up. False, and nothing changes,
        when both names play the match."""
        playing = {seat for seat in range(len(self.players)) if seat != self.bot_seat}
        names = renamed_slots(self.names, (name, new_name), new_name, playing)
        if names is None:
            return False
        self.names = names
        self.evening.rename(name, new_name)
        if self.resume:
            self.resume["names"] = renamed_slots(
                self.resume["names"], (name, new_name), new_name
            )
        self.legs = renamed_seats(self.legs, (name, new_name), new_name)
        if self.summary:
            self.summary["players"] = renamed_seats(
                self.summary["players"], (name, new_name), new_name
            )
        return True

    def settings(self) -> dict[str, Any]:
        """What players set up for a match, for a tournament to come back to:
        the players besides the bot, their names and start scores, the bot's
        level, the format and the rules, and the seats' own In and Out modes
        where one is set."""
        return {
            "players": self.humans,
            "names": list(self.names),
            "starts": list(self.starts),
            **(
                {
                    key: [self.seat_rule(index, rule) for index in range(MAX_PLAYERS)]
                    for rule, key in SEAT_RULES.items()
                }
                if self.own_modes()
                else {}
            ),
            "bot_level": self.bot_level,
            "bot_adapts": self.bot_adapts,
            "bot_mood": self.rival.mood,
            "legs_to_win": self.legs_to_win,
            "sets_to_win": self.sets_to_win,
            **{rule: self.setting(rule) for rule in MATCH_RULES},
            **{rule: self.rule(rule) for rule in X01_RULES},
        }

    def _resume(self) -> None:
        """Back to the settings a tournament left, once, with a new match."""
        saved, self.resume = self.resume, None
        if saved is None:
            return
        self.names, self.starts = list(saved["names"]), list(saved["starts"])
        self.bot_level = saved["bot_level"]
        self.bot_adapts, self.rival.mood = saved["bot_adapts"], saved["bot_mood"]
        self.legs_to_win = saved["legs_to_win"]
        self.sets_to_win = saved["sets_to_win"]
        self.draws = False
        for rule in (*MATCH_RULES, *X01_RULES):
            setattr(self, rule, saved[rule])
        self.out_mode_next = None
        self.follow_game()
        for key in SEAT_RULES.values():
            if key in saved:
                setattr(self, key, list(saved[key]))
        self.set_players(saved["players"])

    def new_match(self, same_bot: bool = False) -> None:
        """Everybody starts from zero legs and sets; player 1 throws first,
        unless a bull-off decides it. After a match that saw a dart, another bot
        sits down, by its name."""
        self._resume()
        another_bot = self.match_started is not None and not same_bot
        self.serial += 1
        self.players = [Player() for _ in self.players]
        self.tallies = [Tally() for _ in self.players]
        self.match_started = None
        self.starter, self.set_starter, self.winner = 0, 0, None
        self.tied = False
        self.bulling = (
            BullOff(list(range(len(self.players))))
            if self.bull_off and len(self.players) > 1 and self.mode.playing
            else None
        )
        self.leg_number, self.last_leg = 1, None
        self._places = list(range(1, len(self.players) + 1))
        if self.bot_adapts:
            self._meet()
        if self.bot_seat is None:
            self.bot_names.leaves()
        elif another_bot:
            self.name_bot()
        else:
            self.bot_makes_room()
        self._next_leg()
        self._first_visit = self.visit_id

    def rematch(self) -> None:
        """A new match of the same players: the next one in the order throws first, and
        partners stay partners. The bot keeps its seat and its name."""
        order = self._next_order()
        self.names[: len(order)] = [self.names[seat] for seat in order]
        self.evening.move({seat: place for place, seat in enumerate(order)})
        starts = dict(enumerate(self.starts))
        self.starts = [
            starts.get(seat, 0) for seat in order[:MAX_PLAYERS]
        ] + self.starts[len(order) :]
        self.new_match(same_bot=True)

    def _next_order(self) -> list[int]:
        """The seats in the order of a rematch, in which everybody moves up by one.
        Beside a bot, which has the last seat, its two opponents change places. Where
        partners have different start scores, whoever's their team plays from stays its
        first player, so that both teams keep theirs."""
        order = list(range(self.humans))
        if not self._teamed():
            return [*order[1:], order[0]]
        same = self.starts[0] == self.starts[2]
        if self.bot_seat is not None:
            return [2, 1, 0] if same else order
        return [1, 2, 3, 0] if same else [1, 0, 3, 2]

    def share_starts(self, given: int) -> None:
        """Start scores for two teams, one each, are those of both partners."""
        if self._teamed() and given <= TEAM_PLAYERS // 2:
            self.starts[2:] = self.starts[:2]

    def new_leg(self) -> None:
        """Start the leg again from the full score: what it added to the
        match counts no more, and darts already thrown do not count.

        After a finished match, the next match starts.
        """
        if self.over:
            self.new_match()
            return
        for player, tally in zip(self.players, self.tallies, strict=True):
            player.match_darts = max(0, player.match_darts - player.darts)
            player.match_marks = max(0, player.match_marks - player.marks_hit)
            # Only X01 counts the points of its legs for the match.
            player.match_points = max(0, player.match_points - player.points)
            for _, key in HIGH_VISITS:
                left = getattr(tally, key) - getattr(player, key)
                setattr(tally, key, max(0, left))
        self._next_leg()

    def _next_leg(self) -> None:
        """The next leg from the full score; darts already thrown do not count."""
        self.visit_id += 1
        if self.out_mode_next is not None:
            self.out_mode, self.out_mode_next = self.out_mode_next, None
            self.mode.out_mode_changed()
        for index, waiting in enumerate(self.out_modes_next):
            if waiting is not None:
                self.out_modes[index] = waiting
        self.out_modes_next = [None] * MAX_PLAYERS
        self.leg_visits = 0
        slots = self.mode.slots()
        for index, player in enumerate(self.players):
            player.new_leg(self.mode.start(index), slots)
        self.mode.new_leg()
        if self.bot_adapts:
            self.rival.leg()
        self.bot_tries, self._moved = 0, False
        self.current = self.starter
        self._skip, self._gone = len(self._visit), None
        self._announced = None

    # -- play ------------------------------------------------------------------

    def _name(self, index: int) -> str | None:
        """The name of the player in a seat; that of the bot is no player's, see
        bot_name."""
        if index == self.bot_seat or index >= len(self.names):
            # Seats beyond the eighth have a name once one was given.
            return None
        return self.names[index] or None

    @property
    def bot_name(self) -> str | None:
        """The first name of the bot that plays, as a caller says it."""
        return None if self.bot_seat is None else self.bot_names.name

    def taken_names(self, players: Iterable[str] = ()) -> set[str]:
        """The names that the bot can't have, as `called` writes them: those of the
        players of the game and of `players`, and of everybody with a profile, here and
        on the other boards, with the bots there."""
        around = (*self.known_names, *self.names_elsewhere(), *players)
        return {called(name) for name in around if name}

    @property
    def known_names(self) -> list[str]:
        """The players of the game and everybody with a profile."""
        return [*self.names, *(one.name for one in self.profiles.players.values())]

    def name_bot(self) -> None:
        """Another name for the bot that plays, see BotName.meet."""
        if self.bot_seat is not None:
            self.bot_names.meet(self.taken_names())

    def offer_bot_name(self, players: Iterable[str], another: bool) -> str | None:
        """The name of the bot in the next match, against `players`, or another one."""
        return self.bot_names.offer(self.taken_names(players), another)

    def bot_makes_room(self) -> None:
        """The bot takes another name where a player has its own now."""
        if self.bot_seat is not None:
            self.bot_names.stays(self.taken_names())

    def _bot_mark(self) -> dict[str, Any]:
        """What tells the bot from a player, wherever the game shows a seat."""
        return {"bot": True, "bot_name": self.bot_name}

    @property
    def bot_seat(self) -> int | None:
        """The bot's seat, the last one, while it plays."""
        plays = self.bot_sits and self.mode.bot and len(self.players) > 1
        return len(self.players) - 1 if plays else None

    @property
    def bot_up(self) -> bool:
        """Whether the bot throws now: in its turn, or its dart of the bull-off."""
        seat = self.bot_seat
        if seat is None or self.over:
            return False
        return self.up == seat

    def levels(self) -> list[Levels]:
        """How well the players throw now, those of whom anybody knows something; their
        doubles alone say enough where the game is about them."""
        forms = [
            self._form(seat)
            for seat in range(len(self.players))
            if seat != self.bot_seat
        ]
        doubles = self.mode.skill == "doubles"
        return [
            form.levels() for form in forms if form.known or (doubles and form.tries)
        ]

    def _form(self, index: int) -> Form:
        """The form of the player in a seat: what the evening says, unless it is over,
        and where it says nothing yet, the statistics."""
        seat = self.seated(index)
        over = self.clock is not None and self.evening.over(self.clock())
        share = None if over else self.evening.known(seat)
        form = Form.restored(share.form if share else {})
        profile = self.profiles.players.get(key_of(seat.name or ""))
        if profile:
            form.learn(profile)
        return form

    @property
    def bot_throws(self) -> float:
        """The level of the bot's next dart. One that adapts throws at a double as its
        players do, and has good and bad spells."""
        if not self.bot_adapts:
            return self.bot_level
        double = self.mode.at_a_double()
        return self.rival.throws("doubles" if double else self.mode.skill)

    def bot_aim(self, thrown: int) -> Goal | None:
        """Where the bot at the board aims after so many darts of its visit; None once
        the visit is over."""
        if self.bulling:
            return None if thrown else Goal(aim_dart(self.snapshot()).bed)
        return None if thrown >= BOT_DARTS else self.mode.bot_goal()

    @property
    def bot_marks(self) -> bool:
        """Whether the bot throws with the scatter that brings the marks of its level in
        the Cricket games."""
        return self.mode.skill == "marks"

    @property
    def bot_closer(self) -> float:
        """How many steps closer to the board the bot stands."""
        marks = self.mode.skill == "marks"
        if not self.bot_adapts:
            return steps(self.bot_level, self.bot_tries, marks)
        mood = self.rival.mood
        closer = steps(self.bot_level, self.bot_tries, marks, WAITS[mood])
        return min(closer, CLOSEST[mood])

    @property
    def bot_pause(self) -> float:
        """The seconds before the bot's next dart: whoever has hardly ever thrown takes
        a little more time, and in a long leg of a party game a little less."""
        slower = SLOWER if self.bot_level < STEADY else 1
        return self.bot_delay * slower * self.mode.pace

    def _teamed(self) -> bool:
        """Four players of X01 or a Cricket game play as two teams."""
        return self.teams and len(self.players) == TEAM_PLAYERS and self.mode.team_play

    def _side(self, index: int) -> list[int]:
        """The player and their partner in a team, in seat order."""
        return [index % 2, index % 2 + 2] if self._teamed() else [index]

    def _rated(self) -> bool:
        """Whether a match moves the ratings of its players: X01 or a Cricket
        game of named players only, all from one start score. The bot and a guest
        have no rating, and a handicap evens out what a win says about strength."""
        seats = range(len(self.players))
        return (
            self.mode.rated
            and all(self._name(index) for index in seats)
            and len(set(self._starts())) == 1
        )

    def _winners(self) -> list[int]:
        return [] if self.winner is None else self._side(self.winner)

    def _team_name(self, team: int) -> str | None:
        """Alex & Kim, when both players of the team have a name; a team with
        the bot has none, as the bot's seat has no name."""
        first, second = self._name(team), self._name(team + 2)
        return f"{first} & {second}" if first and second else None

    def _teams_snapshot(self) -> list[dict[str, Any]] | None:
        if not self._teamed():
            return None
        return [
            {
                "team": team + 1,
                "name": self._team_name(team),
                "players": [team + 1, team + 3],
            }
            for team in (0, 1)
        ]

    @property
    def set_aside(self) -> bool:
        """Whether the darts on the board count for no visit of the game: the
        leg, the match or the game began after them, or they are those of who left,
        and one more that landed on three of them."""
        return bool(self._visit) and not self._thrown()

    @property
    def kind(self) -> int | str | None:
        """The X01, Cricket or party game being played; None otherwise."""
        return self.mode.kind if self.mode.playing else None

    @property
    def fresh(self) -> bool:
        """Whether the match being played has seen no dart yet: none booked,
        none of a bull-off and none on the board."""
        bulling = self.bulling
        return (
            not self.over
            and not any(player.match_darts for player in self.players)
            and not (bulling and (bulling.index or bulling.rethrow))
            and not self._thrown()
        )

    @property
    def thrower(self) -> str | None:
        """The name of the player at the board in a game, if they have one."""
        if not self.mode.playing:
            return None
        return self._name(self.up)

    def throws(self, dart: int | None = None) -> dict[str, str | None]:
        """Who throws the darts of an event: the name, if they have one, and that of
        the bot at the board. A `dart` of the visit, from 1, can be of a player who has
        left the match since then, and of who begins the next one with it. Between two
        matches of a tournament, it is nobody's."""
        if dart is not None and self._gone is not None and dart <= self._skip:
            return {"name": self._gone or None}
        if dart is not None and self.mode.playing and self.over:
            return {"name": None if self.hold else self._name(0)}
        bot = self.mode.playing and self.up == self.bot_seat
        return {"name": self.thrower, **({"bot_name": self.bot_name} if bot else {})}

    def lineup(self) -> dict[str, Any]:
        """The game set up on the board as game_started tells it: the game, the
        players by seat with their names, the start scores in X01, the format,
        and the seat, the level and the name of the bot. A training game without a
        match is for player 1 alone."""
        training = self.drill is not None
        seats = 1 if training else len(self.players)
        bot = self.bot_seat
        return {
            "game": self.drill if training else self.kind,
            "players": seats,
            "names": [self._name(index) for index in range(seats)],
            "start_scores": self._starts() if self.game else None,
            "legs": None if training else self.legs_to_win,
            "sets": None if training else self.sets_to_win,
            "bot_player": None if bot is None else bot + 1,
            "bot_level": None if bot is None else self.bot_level,
            "bot_name": self.bot_name,
        }

    def victor(self) -> dict[str, Any]:
        """Who won the match, as game_ended tells it: the name of the player or
        of their team, none for the bot or a player without one, and the seat."""
        if self.winner is None:
            return {"winner": None, "player": None}
        who = self._who(self.winner)
        return {
            "winner": who.get("team_name") or who["name"],
            "player": self.winner + 1,
            **self._guest(self.winner),
        }

    def _who(self, index: int) -> dict[str, Any]:
        who = {
            "game": self.mode.kind,
            "player": index + 1,
            "name": self._name(index),
            "players": len(self.players),
            **self._guest(index),
        }
        if index == self.bot_seat:
            who.update(self._bot_mark())
        if self._teamed():
            who["team"] = index % 2 + 1
            who["team_name"] = self._team_name(index % 2)
        return who

    def _sum(self, index: int, key: str) -> int:
        """A number of the player, or of both partners in a team."""
        return sum(getattr(self.players[other], key) for other in self._side(index))

    def _thrown(self) -> list[dict[str, Any]]:
        return self._visit[self._skip : VISIT_DARTS]

    def _scoring(self) -> list[dict[str, Any]]:
        """The darts of the visit that score: none while the bull-off decides
        who starts, whose dart is thrown at the bull."""
        return [] if self.bulling else self._thrown()

    def _record_doubles(
        self, attempts: list[tuple[str, bool]], player: int, now: datetime
    ) -> None:
        # The bot's darts count for nobody's doubles.
        if player != self.bot_seat:
            self.doubles.record(attempts)
            self.profiles.doubles(self._name(player), attempts, now)

    def _position(self, index: int) -> tuple[float, float] | None:
        """Where the board saw the dart at this index of the thrown darts."""
        index += self._skip
        return self._positions[index] if index < len(self._positions) else None

    def _result(self, index: int) -> tuple[int, int, str | None]:
        """Legs in the set, sets and the match decision after the player wins
        this leg: WON, DRAWN or None while the match goes on. A won set keeps
        its legs until the next set starts."""
        player = self.players[index]
        legs, sets = player.legs + 1, player.sets
        if len(self.players) == 1:
            return legs, sets, None
        if legs >= self.legs_to_win:
            sets += 1
        if sets >= self.sets_to_win:
            return legs, sets, WON
        return legs, sets, DRAWN if self._drawn(index, legs) else None

    def _drawn(self, index: int, legs: int) -> bool:
        """Whether the leg that brings the seat to this many legs ends the
        match in a draw: in an X01 or Cricket match of two players and one set
        that allows draws, both players are one leg short of winning it, so
        the best of an even number of legs has played all its legs."""
        if not (self.draws and self.mode.rated and len(self.players) == 2):
            return False
        other = self.players[1 - index]
        return self.sets_to_win == 1 and legs == other.legs == self.legs_to_win - 1

    def _final(self, winner: int, legs: int, sets: int) -> list[dict[str, Any]]:
        """Legs and sets of everybody once this leg decides the match."""
        side = self._side(winner)
        return [
            {
                "player": index + 1,
                "name": self._name(index),
                "legs": legs if index in side else player.legs,
                "sets": sets if index in side else player.sets,
                **self._seat(index),
            }
            for index, player in enumerate(self.players)
        ]

    def _seat(self, index: int) -> dict[str, Any]:
        """The team of a seat, whether the bot sits there and the number of a guest,
        where that applies."""
        seat: dict[str, Any] = {"team": index % 2 + 1} if self._teamed() else {}
        if index == self.bot_seat:
            seat.update(self._bot_mark())
        return {**seat, **self._guest(index)}

    def number_of(self, index: int) -> int:
        """The number that a player without a name is called by, on the scoreboard and by
        the caller: the seat that they began the match in, also once somebody has left and
        the seats moved up."""
        return self._places[index]

    def _guest(self, index: int) -> dict[str, int]:
        """This number, where it isn't the one of the seat."""
        number = self.number_of(index)
        nameless = self._name(index) is None and index != self.bot_seat
        return {"place": number} if nameless and number != index + 1 else {}

    def _won(
        self, winner: int, leg: dict[str, Any], won_match: dict[str, Any]
    ) -> Events:
        """The leg the seat wins, and the match where the leg decides it: who
        won, what the game announces of the leg or of the match, and the legs
        and sets after it."""
        legs, sets, decision = self._result(winner)
        events: Events = [
            (
                "leg_won",
                {
                    **self._who(winner),
                    **leg,
                    "legs": legs,
                    "sets": sets,
                    "match": decision is not None,
                },
            )
        ]
        names = [self._name(index) for index in range(len(self.players))]
        if decision == DRAWN:
            # The player who won the last leg, for the callers.
            events.append(
                (
                    "match_drawn",
                    {
                        **self._who(winner),
                        "legs": legs,
                        "sets": sets,
                        "scores": self._final(winner, legs, sets),
                        "rating_changes": self.profiles.changes(
                            names, self._side(winner), draw=True
                        )
                        if self._rated()
                        else [],
                    },
                )
            )
        elif decision == WON:
            events.append(
                (
                    "match_won",
                    {
                        **self._who(winner),
                        "legs": legs,
                        "sets": sets,
                        "scores": self._final(winner, legs, sets),
                        **won_match,
                        "rating_changes": self.profiles.changes(
                            names, self._side(winner)
                        )
                        if self._rated()
                        else [],
                    },
                )
            )
        return events

    def track(
        self,
        visit: list[dict[str, Any]],
        positions: list[tuple[float, float] | None] | None = None,
        *,
        now: datetime,
    ) -> Events:
        """Follow the darts of the current visit, announcing a bust or a win.

        A won match comes with every player's numbers for its summary, as the
        visit that decided it leaves them once it is booked.
        """
        return self._summarized(self._follow(visit, positions, now), False, now)

    def _follow(
        self,
        visit: list[dict[str, Any]],
        positions: list[tuple[float, float] | None] | None,
        now: datetime,
    ) -> Events:
        self._visit = list(visit)
        self._positions = list(positions or [])
        self._skip = min(self._skip, len(self._visit))
        if self.mode.playing:
            if self.over and self._thrown():
                if self.hold:
                    # Darts thrown while a tournament waits count for no match.
                    self._skip = len(self._visit)
                    return []
                # The first dart after a finished match starts the next one.
                self.new_match()
                self._skip = 0
            if self.match_started is None and self._thrown():
                self.match_started = stamp(now)
        events = [] if self.bulling else self.mode.track()
        return [*events, *self.facts.follow(now)]

    def score_visit(
        self,
        points: int,
        darts: int | None = None,
        at_double: int | None = None,
        checkout: bool = False,
    ) -> list[dict[str, Any]]:
        """The darts of an X01 visit entered as its score, `points`; see
        X01Mode.score_visit. Only a leg being played takes one."""
        if self.bulling or self.over or self.hold:
            raise VisitRefused("visit_not_x01")
        return self.mode.score_visit(points, darts, at_double, checkout)

    def passes(self) -> bool:
        """Whether a visit without darts can end, so the next player throws:
        in X01, the Cricket and the party games, where it counts as a visit of
        three misses, but not in a bull-off or while Killer's numbers are
        chosen."""
        return bool(self.mode.passes() and not self.over and self.bulling is None)

    def visit_result(self) -> dict[str, Any]:
        """What the visit on the board counts in the game, for its events, see
        GameMode.visit_result: nothing in a bull-off, after the match, and for
        darts thrown before the game started."""
        if self.bulling or self.over or not self._thrown():
            return {}
        return self.mode.visit_result()

    def worth(self, ended: bool = False) -> dict[str, Any] | None:
        """What the visit on the board is worth in the game so far, see facts.Worth, with
        each of its darts where one is worth something else than its bed; with `ended`,
        what the whole visit was worth, now that its darts are pulled. None in a bull-off
        and for darts thrown before the game started."""
        if self.bulling or not self._thrown():
            return None
        count = self.mode.count(ended)
        if count is None or count.worth is None:
            return None
        each = {} if ended else {"darts": [dart.told() for dart in count.each]}
        return {**count.worth.told(), **each}

    def finish_visit(self, empty: bool = False, *, now: datetime) -> Events:
        """Book the visit whose darts were pulled; then the next player throws.

        With empty, a visit without darts is booked as well where passes()
        allows it: the player at the board passes. A training game books
        every visit, a match none after its end.
        """
        events: Events = []
        # Every double hit counts, in a game or not and whatever the dart was aimed
        # at; the bot's darts count for nobody.
        if not self.bot_up:
            self.double_hits.record(self._thrown())
        played = self.drill is not None or (self.mode.playing and not self.over)
        # The last one of Killer wins with the darts of those who left.
        ends = bool(self._thrown()) or self.last_one or (empty and self.passes())
        booked = played and ends
        # What the visit says of its player has to be asked before it is booked.
        seat, ending = self.up, self.mode.ending()
        effort = self.mode.effort() if booked and not self.bulling else None
        leg = self.serial, self.leg_number
        ended = self.facts.end(now) if booked else None
        if not self.mode.playing:
            events = self.mode.book(now)
        elif booked:
            events = self._book_bull_off() if self.bulling else self.mode.book(now)
        events = [*self.facts.book(ended, events, now), *events]
        if effort and seat == self.bot_seat:
            self._bot_threw(effort, leg == (self.serial, self.leg_number), now)
        elif effort:
            self._player_threw(seat, effort, ending, now)
        self._visit, self._skip, self._announced = [], 0, None
        self._gone = None
        return self._summarized(events, True, now)

    def _bot_threw(self, effort: Effort, goes_on: bool, now: datetime) -> None:
        """The bot has thrown, in a leg that goes on or has ended with it: whether it
        stands closer to the board from now on."""
        before = self.bot_closer
        if goes_on and effort.nowhere and not (self.bot_adapts and self._moved):
            self.bot_tries += 1
        elif goes_on and self.mode.steps_back:
            # A mark or a hit more, and it steps back again.
            self.bot_tries = 0
        self._moved = False
        if self.bot_adapts:
            self.rival.threw()
        if self.bot_closer > before == 0:
            self._tell_of_bot("bot_closer", {}, now)

    def _player_threw(
        self, seat: int, effort: Effort, ending: bool, now: datetime
    ) -> None:
        """A player has thrown: the evening keeps the form, and the bot that adapts goes
        along with it."""
        self._moved = self._moved or not effort.nowhere
        form = self._form(seat)
        form.follow(effort)
        if share := self.evening.known(self.seated(seat)):
            share.form = form.stored()
        if not self.bot_adapts or self.bot_seat is None:
            return
        skill = self.mode.skill
        turn = self.rival.follow(self.levels(), skill, ending)
        self.bot_level = self.rival.level(skill)
        if turn:
            self._tell_of_bot("bot_pace", turn._asdict(), now)

    def _tell_of_bot(self, kind: str, details: dict[str, Any], now: datetime) -> None:
        assert self.bot_seat is not None
        self.facts.tell_of_bot(self.bot_seat + 1, kind, details, now)

    # -- what a card can't tell from two states ----------------------------------

    @property
    def up(self) -> int:
        """The seat at the board, also in the bull-off."""
        return self.bulling.thrower if self.bulling else self.current

    def side_seats(self, index: int) -> list[int]:
        """The seats of a player and of their partner in a team, from 1."""
        return [seat + 1 for seat in self._side(index)]

    def key(self, index: int) -> str:
        """The same for a player from the start of a match to its end, also once
        somebody left and the seats moved up, or the player has another name."""
        return f"{self.serial}.{self._places[index]}"

    def result(self, winner: int | None) -> dict[str, Any] | None:
        """Who won the leg and what it decides, from the dart that decides it until the
        next leg: `winner` is the seat that the darts on the board make win. Final once
        the match is over; until then, a correction can take it back."""
        if self.over:
            return {
                "decides": "match",
                "winners": [index + 1 for index in self._winners()],
                "draw": self.tied,
                "final": True,
            }
        if winner is None:
            return None
        decides, drawn = self.decision(winner)
        return {
            "decides": decides,
            "winners": [] if drawn else self.side_seats(winner),
            "draw": drawn,
            "final": False,
        }

    def stakes(self) -> str | None:
        """The most that the next dart can decide for the player at the board, or for
        their team: the leg, the set or the match. None while it can decide nothing for
        them, as in a visit that is complete, a bull-off and a training game."""
        if not self.mode.playing or self.over or self.bulling or not self.darts_left:
            return None
        return self.decision(self.current)[0] if self.mode.decisive() else None

    def stakes_of(self, seat: int) -> str | None:
        """The same for a player who throws later, from the seat, as if nothing changed
        until then: the darts on the board don't count."""
        now = self.current, self._visit, self._skip
        self.current, self._visit, self._skip = seat, [], 0
        try:
            return self.stakes()
        finally:
            self.current, self._visit, self._skip = now

    def tension(self, progress: float) -> int:
        """How tense the match is before the next dart, from 0 to 4, once so much of the
        leg is played, see sayings.tension. Calm, where nobody plays, and relaxed, where
        somebody plays alone."""
        if not self.mode.playing or self.over:
            return CALM
        seats = range(len(self.players))
        if len(seats) == 1:
            return CHAT
        wins = {self.decision(seat)[0] == "match" for seat in seats}
        return tension(
            self.stakes(),
            progress,
            decides="some" if len(wins) > 1 else "all" if True in wins else "none",
            legs=max(self.legs_to_win, self.sets_to_win) > 1,
        )

    def winning_beds(self) -> list[str]:
        """Every bed with which the next dart decides what is at stake."""
        return [hit_key(dart) for dart in SCORE_BEDS if self.mode.wins(dart)]

    def following(self, winner: int | None) -> int | None:
        """The seat, from 1, of who throws once the darts are pulled, where `winner` is
        the seat that the darts on the board make win the leg. None alone, where no more
        is thrown, and as long as it isn't decided: in the bull-off, and in the last
        visit of a leg, which decides who begins the next one."""
        players = len(self.players)
        if not self.mode.playing or self.over or self.bulling or players < 2:
            return None
        if winner is not None:
            decides, _ = self.decision(winner)
            starter = self.set_starter if decides == "set" else self.starter
            return None if decides == "match" else (starter + 1) % players + 1
        return None if self.mode.last_visit() else self.mode.following() + 1

    @property
    def darts_left(self) -> int:
        """The darts that can still land in the visit, with those that were on the board
        before it."""
        return max(0, VISIT_DARTS - len(self._visit))

    def decision(self, winner: int) -> tuple[str, bool]:
        """The most that the leg decides if the seat wins it, the leg, the set or the
        match, and whether the match ends in a draw with it."""
        _, sets, decision = self._result(winner)
        if decision is not None:
            return "match", decision == DRAWN
        return "set" if sets > self.players[winner].sets else "leg", False

    def _turn(self) -> tuple[str, dict[str, Any]]:
        """The player at the board next, with what callers need to announce."""
        if self.bulling:
            return (
                "turn_changed",
                {
                    **self._who(self.bulling.thrower),
                    "remaining": None,
                    "checkout": None,
                    "bull_off": True,
                },
            )
        return "turn_changed", {**self._who(self.current), **self.mode.turn_details()}

    @property
    def round(self) -> int:
        """The round of the X01 leg being played, from 1."""
        return self.leg_visits // len(self.players) + 1

    # -- a player who leaves -------------------------------------------------------

    @property
    def visit_decided(self) -> bool:
        """Whether a dart of the visit on the board has won or bust it, so no other
        dart belongs to it."""
        return self._announced is not None

    @property
    def decides(self) -> bool:
        """Whether the leg is decided once the visit at the board ends: a dart of it
        has won, or it is the last one of the last round."""
        return self._announced == "won" or self.mode.last_visit()

    def seat_of(self, name: str) -> int | None:
        """The seat of a player of the match, in any upper and lower case; a player
        without a name goes by the number that they began with."""
        key = clean_name(name).casefold()
        seats = [seat for seat in range(len(self.players)) if seat != self.bot_seat]
        named = [seat for seat in seats if key and self.names[seat].casefold() == key]
        guests = [
            seat
            for seat in seats
            if not self.names[seat] and key == str(self.number_of(seat))
        ]
        return next(iter([*named, *guests]), None)

    def leaves_enough(self, seat: int) -> bool:
        """Whether enough players are left to play on without this one: two, or in
        Killer, once it has begun, one, who has won then."""
        party = self.party
        if isinstance(party, Killer) and not party.choosing:
            return True
        return len(self.players) > 2

    def leave(self, seat: int) -> Events:
        """A player leaves the match, which goes on without them from where it is.
        What they have thrown in the leg counts for no statistic, like a leg that
        nobody ends, and their darts on the board count for no visit."""
        players = len(self.players)
        who = {
            "game": self.mode.kind,
            "name": self._name(seat),
            "player": seat + 1,
            **self._guest(seat),
        }
        up = self.up == seat
        gone = (self._name(self.up) or "") if self._thrown() else self._gone
        if self.mode.leave(seat):
            self.evening.number(self.seated(seat))
            # The name stays in the first seat that nobody plays from now on.
            self.names.insert(players - 1, self.names.pop(seat))
            behind = {other: other - 1 for other in range(seat + 1, players)}
            self.evening.move({seat: players - 1, **behind})
            if players <= MAX_PLAYERS:
                self.starts.insert(players - 1, self.starts.pop(seat))
            del self.players[seat], self.tallies[seat], self._places[seat]
            self.facts.leave(seat + 1, self._first_visit)
            self.tricks.leave(seat + 1)
            self.sayings.leave(seat + 1)
            self._leave_last_leg(seat + 1)
            self.set_starter = seat_after(self.set_starter, seat, players)
            self.starter = seat_after(self.starter, seat, players)
            self.current = self.mode.turn(seat_after(self.current, seat, players))
            if self.bulling:
                # Who throws first is decided anew among those who stay.
                self.bulling = BullOff(list(range(players - 1)))
                up = True
        elif up:
            # Out of Killer. The last one has won once the darts are pulled.
            assert self.party is not None
            self.current = self.party.next(seat)
        if up:
            self._skip, self._gone = len(self._visit), gone
            self.visit_id += 1
            # What another player's darts have won or bust is announced already.
            self._announced = None
        events: Events = [("player_left", {**who, "players": len(self.players)})]
        return [*events, self._turn()] if up and not self.last_one else events

    def _leave_last_leg(self, seat: int) -> None:
        """The leg before once a player left: the seats of its winners move up, and a
        leg that the player won is nobody's any more."""
        if self.last_leg is None:
            return
        winners = self.last_leg["winners"]
        self.last_leg = (
            None
            if names_seat(winners, seat)
            else {**self.last_leg, "winners": seats_without(winners, seat)}
        )

    @property
    def last_one(self) -> bool:
        """Whether only one player of Killer is still in the game, as the others have
        left it."""
        party = self.party
        return (
            isinstance(party, Killer) and not party.choosing and len(party.alive) == 1
        )

    # -- bull-off ----------------------------------------------------------------

    @property
    def bull_dart(self) -> int | None:
        """Which dart of the visit counts in the bull-off, by its index: the first one
        that stayed in the board. One that bounced off is thrown again, as the WDF wants
        (12.03). None while there is none."""
        return next(
            (
                index
                for index, dart in enumerate(self._thrown())
                if not bounced_off(dart, self._position(index))
            ),
            None,
        )

    @property
    def bull_follower(self) -> int | None:
        """The seat that the next dart at the bull belongs to, once the player at the
        board has thrown theirs, which stays in the board where it missed the bull
        (WDF 21). None before that and for the last player; the bot waits for the
        takeout."""
        bulling = self.bulling
        if bulling is None or self.bull_dart is None:
            return None
        return None if bulling.follower == self.bot_seat else bulling.follower

    def _book_bull_off(self) -> Events:
        """The dart that counts is booked; the closest dart starts the match."""
        bulling, counted = self.bulling, self.bull_dart
        assert bulling is not None
        if counted is None:
            # Every dart bounced off: the same player throws again.
            return [self._turn()]
        winner = bulling.book(
            self._thrown()[counted], self._position(counted), self.bull_off_distance
        )
        if winner is None:
            return [self._turn()]
        won = {"distance": bulling.distances[winner], "hit": bulling.hits[winner]}
        self.bulling = None
        self.starter = self.set_starter = winner
        self._next_leg()
        return [("bull_off_won", {**self._who(winner), **won}), self._turn()]

    def _bull_off_snapshot(self) -> dict[str, Any] | None:
        bulling = self.bulling
        if bulling is None:
            return None
        thrown, counted = self._thrown(), self.bull_dart or 0
        live: dict[str, Any] = {"distance": None, "hit": None}
        if thrown:
            dart = thrown[counted]
            live = {
                "distance": measured_mm(dart, self._position(counted)),
                "hit": hit_key(dart),
            }
        return {
            "player": bulling.thrower + 1,
            "name": self._name(bulling.thrower),
            **self._guest(bulling.thrower),
            "rethrow": bulling.rethrow,
            "by_distance": self.bull_off_distance,
            "throws": [
                {
                    "player": index + 1,
                    "name": self._name(index),
                    **self._seat(index),
                    **(
                        live
                        if index == bulling.thrower
                        else {
                            "distance": bulling.distances.get(index),
                            "hit": bulling.hits.get(index),
                        }
                    ),
                }
                for index in bulling.order
            ],
        }

    def statistics(self) -> dict[str, Any]:
        """Averages and rates of the last ten legs and the double drills."""
        totals = {
            key: sum(record[key] for record in self.leg_stats) for key in STATS_KEYS
        }
        drill_darts, drill_hits = 0, 0
        for kind in ("doubles", "bobs_27"):
            for result in self.drills[kind].results:
                darts, hits = result.get("darts"), result.get("hits")
                if type(darts) is int and type(hits) is int and 0 <= hits <= darts:
                    drill_darts += darts
                    drill_hits += hits
        return {
            "first_9_average": _average(
                totals["first9_points"], totals["first9_darts"]
            ),
            "checkout_rate": rate(totals["checkouts"], totals["at_double"]),
            "doubles_rate": rate(
                totals["checkouts"] + drill_hits, totals["at_double"] + drill_darts
            ),
            "legs_played": self.legs_total,
            "legs_counted": len(self.leg_stats),
            "darts_at_double": totals["at_double"] + drill_darts,
        }

    # -- legs and matches ---------------------------------------------------------

    def _leg_entries(self, rounds: int | None = None) -> list[dict[str, Any]]:
        """Every player's numbers of the leg that just ended, for the profiles;
        a leg the round limit decided was not checked out."""
        entries = []
        side = self._side(self.current)
        for index, player in enumerate(self.players):
            entry: dict[str, Any] = {
                "name": self._name(index),
                "won": index in side,
                "darts": player.darts,
            }
            if self._teamed():
                # A team leg sets no record of fewest darts for one player.
                entry["team"] = True
            if rounds:
                entry["rounds"] = rounds
            entry.update(self.mode.leg_entry(index, player, rounds))
            entries.append(entry)
        return entries

    def _match_entries(self) -> list[dict[str, Any]]:
        """Every player's result of the match that just ended, for the history."""
        entries = []
        for index, player in enumerate(self.players):
            entry: dict[str, Any] = {
                "name": self._name(index),
                "legs": player.legs,
                "sets": player.sets,
                "match_legs": player.match_legs,
                **self._seat(index),
                **self.mode.match_entry(index, player),
            }
            entries.append(entry)
        return entries

    def _book_leg(self, now: datetime, rounds: int | None = None) -> None:
        """The leg the player at self.current won: checked out, or decided by
        the round limit after this many rounds."""
        self._tally_leg(checked_out=not rounds)
        self.profiles.leg(self.mode.kind, self._leg_entries(rounds), now)
        winner = self.players[self.current]
        side = self._side(self.current)
        record = self.mode.book_leg(rounds)
        self.legs.insert(
            0,
            {
                **self._who(self.current),
                **record,
                "ended": stamp(now),
            },
        )
        del self.legs[LEG_HISTORY:]
        self.legs_total += 1
        legs, sets, decision = self._result(self.current)
        set_won = sets > winner.sets
        for index in side:
            player = self.players[index]
            player.legs, player.sets = legs, sets
            player.match_legs += 1
        if decision is not None:
            # The result stays: the winners keep the legs of the deciding set,
            # and what they had left when the round limit decided it.
            for index in side:
                self.players[index].remaining = winner.remaining if rounds else 0
            drawn = decision == DRAWN
            self.winner, self.tied = (None, True) if drawn else (self.current, False)
            self.summary = self._summary(self.winner, now)
            # The summary of an X01 or Cricket match goes with it into the
            # history, which keeps it; party games sum up nothing to look at again.
            kept = isinstance(self.mode, X01Mode | CricketMode)
            self.profiles.match(
                self.mode.kind,
                self._match_entries(),
                self.current,
                self.legs_to_win,
                self.sets_to_win,
                side,
                self.match_started,
                now=now,
                rated=self._rated(),
                summary=self.summary if kept else None,
                draw=drawn,
            )
            return
        self._ended_leg(
            [index + 1 for index in side], record["darts"], record.get("checkout")
        )
        players = len(self.players)
        if set_won:
            # A won set starts the next one from zero legs for everybody, and
            # the next player in turn throws first in the new set.
            for player in self.players:
                player.legs = 0
            self.set_starter = (self.set_starter + 1) % players
            self.starter = self.set_starter
        else:
            self.starter = (self.starter + 1) % players
        self._next_leg()

    def _ended_leg(
        self, winners: list[int], darts: int | None, checkout: int | None = None
    ) -> None:
        """The leg ended and the match goes on: who won it, the darts of the winner's
        side and the score checked out, for whoever still shows it. Nobody won a leg
        that ended in a tie."""
        self.last_leg = {
            "leg": self.leg_number,
            "winners": winners,
            "tied": not winners,
            "darts": darts,
            "checkout": checkout,
        }
        self.leg_number += 1

    def tie(self, points: list[int]) -> Events:
        """The players at the top are level after the last round: nobody wins the leg,
        and it is played again, begun by the next player."""
        self._ended_leg([], None)
        self.starter = (self.starter + 1) % len(self.players)
        self._next_leg()
        return [
            (
                "leg_tied",
                {
                    "game": self.mode.kind,
                    "players": len(self.players),
                    "points": max(points),
                    "scores": [
                        {
                            "player": index + 1,
                            "name": self._name(index),
                            "points": scored,
                            **self._seat(index),
                        }
                        for index, scored in enumerate(points)
                    ],
                },
            )
        ]

    # -- match summary ------------------------------------------------------------

    def _tally_leg(self, checked_out: bool = True) -> None:
        """The leg that ended counts for everybody's match numbers. A team
        wins the leg together, in the darts of both partners; the checkout
        counts for the player who threw it. A leg the round limit decided is
        nobody's best leg."""
        for player, tally in zip(self.players, self.tallies, strict=True):
            tally.leg(player.first9_points, player.first9_darts, player.at_double)
        if not checked_out:
            return
        darts = self._sum(self.current, "darts")
        for index in self._side(self.current):
            # What the player who threw it had left, which only X01 keeps.
            checkout = self.players[index].remaining if index == self.current else 0
            double_out = self.mode_of(self.current, "out_mode") == DOUBLE
            self.tallies[index].won(darts, checkout, double_out)

    def _summary(self, winner: int | None, now: datetime) -> dict[str, Any]:
        """The match that just ended: its format, winner, none for a draw, and
        every player."""
        return {
            "game": self.mode.kind,
            "ended": stamp(now),
            "winner": None if winner is None else winner + 1,
            "draw": winner is None,
            "legs_to_win": self.legs_to_win,
            "sets_to_win": self.sets_to_win,
            "double_out": self.double_out,
            "players": [
                self._summary_entry(index) for index in range(len(self.players))
            ],
        }

    def _summary_entry(self, index: int) -> dict[str, Any]:
        """One player's numbers of the match: legs, sets and darts, and those of
        the game, such as the averages of X01 and the marks of Cricket."""
        player, tally = self.players[index], self.tallies[index]
        entry: dict[str, Any] = {
            "player": index + 1,
            "name": self._name(index),
            "legs": player.match_legs,
            "sets": player.sets,
            "darts": player.match_darts,
        }
        if index == self.bot_seat:
            entry.update(self._bot_mark())
        entry.update(self._guest(index))
        entry.update(self.mode.summary_entry(index, player, tally))
        return entry

    def _booked_ahead(self, now: datetime) -> PracticeGame:
        """A scratch copy of the game that has booked the visit on the board."""
        # The copy must not touch the profiles and doubles of the players, nor Home
        # Assistant, nor copy the other boards.
        memo: dict[int, Any] = {
            id(self.names_elsewhere): tuple,
            id(self.room): lambda: None,
            id(self.profiles): Profiles(),
            id(self.doubles): DoubleStats(),
            id(self.double_hits): DoubleHits(),
        }
        scratch = copy.deepcopy(self, memo)
        scratch.finish_visit(now=now)
        return scratch

    def _settled(self, now: datetime) -> list[dict[str, Any]]:
        """Every player's numbers of the summary once the visit that decides
        the match is booked."""
        summary = self._booked_ahead(now).summary
        assert summary is not None
        players: list[dict[str, Any]] = summary["players"]
        return players

    def leg_ahead(self, now: datetime) -> dict[str, Any]:
        """The leg that the darts on the board win, as its booking will note it."""
        return self._booked_ahead(now).legs[0]

    def _summarized(self, events: Events, booked: bool, now: datetime) -> Events:
        """A won or drawn match announces every player's numbers of its summary."""
        if not any(kind in MATCH_ENDS for kind, _ in events):
            return events
        if booked:
            assert self.summary is not None
            players = self.summary["players"]
        else:
            players = self._settled(now)
        return [
            (
                kind,
                {**payload, "summary": copy.deepcopy(players)}
                if kind in MATCH_ENDS
                else payload,
            )
            for kind, payload in events
        ]

    # -- undo ------------------------------------------------------------------

    def checkpoint(self) -> dict[str, Any]:
        """The game as it is, to come back to before the next visit is booked,
        with the darts that were on the board when the leg or the drill began:
        they count for no visit. The profiles stay out of the deep copy: what
        they store is a copy but for the matches of the history, which never
        change and are most of the store, see Profiles.stored."""
        stored = self.stored()
        # The facts and what the evening keeps of them never change either.
        kept = {key: stored.pop(key) for key in ("profiles", "moments", "evening")}
        return {**copy.deepcopy(stored), **kept, **self.stored_visit()}

    def rewind(
        self,
        checkpoint: dict[str, Any],
        visit: list[dict[str, Any]],
        positions: list[tuple[float, float] | None],
        now: datetime,
    ) -> None:
        """Back to a checkpoint, with the darts of its visit thrown again.

        What the darts announced was announced before; only a correction that
        changes it announces anew. The facts are those from before the visit was
        booked, and what follows goes on after the last one that was told.
        """
        self.mode = GameMode(self)
        # Whoever dressed a dart since then keeps it.
        named = {one.name: one.dart for one in self.profiles.players.values()}
        dresses = self.evening.dresses()
        self.restore(checkpoint)
        for name, dart in named.items():
            self.profiles.dress(name, dart)
        self.evening.dress_again(dresses, now)
        self.resume_visit(checkpoint, visit, positions, now)

    def stored_visit(self) -> dict[str, Any]:
        """What the game knows of the visit on the board besides its darts: how
        many of them were there when the leg or the training game began, and who threw
        those before leaving."""
        gone = {} if self._gone is None else {"gone": self._gone}
        return {"on_board": self._skip, **gone, **self.mode.checkpoint()}

    def resume_visit(
        self,
        saved: dict[str, Any],
        visit: list[dict[str, Any]],
        positions: list[tuple[float, float] | None],
        now: datetime,
    ) -> None:
        """The visit that was on the board when the game was stored, thrown
        again. Darts that counted for no visit then count for none now."""
        on_board = bounded_count(saved.get("on_board"), 0, len(visit), 0)
        gone = saved.get("gone")
        self._visit, self._skip = [], on_board
        self._gone = gone if isinstance(gone, str) else None
        self._announced = None
        self.mode.rewind(saved)
        self.track(visit, positions, now=now)

    # -- state -----------------------------------------------------------------

    @property
    def played(self) -> int | str:
        """The game or the training game that is played, for the evening."""
        return self.drill or self.kind or ""

    def seated(self, index: int) -> Seat:
        """Who sits in a seat, for the evening."""
        bot = index == self.bot_seat
        return Seat(index, self._name(index), bot, self.number_of(index))

    @property
    def seats_taken(self) -> list[Seat]:
        """Who sits in each seat."""
        return [self.seated(index) for index in range(len(self.players))]

    # -- the darts of the players, see darts.py --------------------------------------

    def dress(
        self, name: str | None, place: int, dart: dict[str, str], now: datetime
    ) -> None:
        """What a player chose of the dart from now on, or the guest in this seat, from 0;
        nothing for the first one again."""
        if name:
            self.profiles.dress(name, dart)
        else:
            self.evening.dress(place, dart, now)

    def keeps_dart(self, seat: Seat) -> bool:
        """Whether there is somebody to keep a dart for: a player with a profile or in the
        game, or a guest in the game or in the evening."""
        key = key_of(seat.name or "")
        if seat.name and key in self.profiles.players:
            return True
        if seat.name is None and self.evening.known(seat):
            return True
        playing = self.mode.playing or self.drill is not None
        return playing and any(
            key_of(one.name) == key if seat.name and one.name else one[:3] == seat[:3]
            for one in self.seats_taken
        )

    def looks(
        self, players: Sequence[tuple[str | None, dict[str, str] | None]], playing: int
    ) -> list[dict[str, Any]]:
        """The darts of players who would take these seats, as the game will show them:
        what each of them `own`s of it by choice, and the `first` one, without that. A
        guest can bring a choice along that nobody knows yet. The first `playing` of them
        play together, and the others rest."""
        seats = [Seat(place, name) for place, (name, _) in enumerate(players)]
        shares = [self.evening.known(seat) for seat in seats]
        found = [
            (key, own if brought is None else brought)
            for (key, own), (_, brought) in zip(
                map(self._own_dart, seats, shares), players, strict=True
            )
        ]

        def look(place: int, own: dict[str, str]) -> dict[str, Any]:
            mine = (found[place][0], own)
            highest = self._highest(seats[place], shares[place])
            if place >= playing:
                return shown(apart([mine])[0], highest)
            beside = [*found[:place], mine, *found[place + 1 : playing]]
            return shown(apart(beside)[place], highest)

        return [
            {
                "dart": look(place, own),
                "own": own,
                "first": look(place, {}),
                "known": self.keeps_dart(seats[place]),
            }
            for place, (_, own) in enumerate(found)
        ]

    def _own_dart(self, seat: Seat, share: Share | None) -> tuple[str, dict[str, str]]:
        """A key of the player for the first dart, and what they chose of theirs."""
        if seat.bot:
            return "", ROBOT
        if seat.name is None:
            place = share.seat if share and share.seat else seat.place + 1
            return f"#{place}", self.evening.dart_of(seat) or (
                share.dart if share else {}
            )
        key = key_of(seat.name)
        profile = self.profiles.players.get(key)
        return key, profile.dart if profile else {}

    def _highest(self, seat: Seat, share: Share | None) -> int:
        """The best visit of somebody, as far as anybody knows."""
        profile = self.profiles.players.get(key_of(seat.name or ""))
        return max(
            share.highest if share else 0, profile.highest_visit if profile else 0
        )

    def _worn(self, seat: Seat, share: Share) -> dict[str, Any]:
        """The dart of somebody who is no part of the game."""
        return shown(
            apart([self._own_dart(seat, share)])[0], self._highest(seat, share)
        )

    def _likes(self, seat: Seat, bust: bool) -> list[str]:
        """What the dart in this seat is like now."""
        if seat.bot:
            return []
        own = self.tricks.story(self.serial, seat.place + 1)
        if own.busts or (bust and seat.place == self.up):
            return ["plaster"]
        if own.good >= HOT:
            return ["hot"]
        hour = self.facts.hour
        late = hour is not None and (hour >= LATE or hour < EARLY)
        return ["sleepy"] if late and not own.awake else []

    def _show_darts(self, game: dict[str, Any], evening: Evening) -> None:
        """The darts of the seats, and of everybody in the evening."""
        bust = bool((game["drill"] or game).get("bust"))
        found = [(seat, evening.known(seat)) for seat in self.seats_taken]
        worn = apart([self._own_dart(seat, share) for seat, share in found])
        game["darts_worn"] = [
            shown(dart, self._highest(seat, share), self._likes(seat, bust))
            for dart, (seat, share) in zip(worn, found, strict=True)
        ]
        for one in game["evening"]["players"]:
            share = evening.shares[one["key"]]
            # Somebody who isn't in the game has no seat, and nobody beside them.
            nowhere = Seat(-1, share.name or None, share.bot)
            one["dart"] = (
                game["darts_worn"][one["player"] - 1]
                if one["player"]
                else self._worn(nowhere, share)
            )

    def snapshot(self) -> dict[str, Any]:
        seat = self.bot_seat
        evening = self.facts.evening()
        common = {
            "double_out": self.double_out,
            **{rule: getattr(self, rule) for rule in X01_RULES},
            "players": len(self.players),
            "legs_to_win": self.legs_to_win,
            "sets_to_win": self.sets_to_win,
            # A tournament match that ends in a draw when both players are one
            # leg short of winning it, and a match that did.
            "draws": self.draws,
            "draw": self.tied,
            # The number of the match, which tells the cards one from the next, and
            # whether it has seen no dart yet.
            "match": self.serial,
            "fresh": self.mode.playing and self.fresh,
            # What two states can't tell: the visit at the board, the leg, who threw
            # first in it, who won it, the leg before it and what the last visits did.
            "visit_id": self.visit_id,
            "leg": self.leg_number if self.mode.playing or self.drill else None,
            "starter": self.starter + 1
            if self.mode.playing and self.bulling is None
            else None,
            "result": self.result(None),
            "stakes": (stakes := self.stakes()),
            "stakes_beds": self.winning_beds() if stakes else [],
            "next_player": None,
            "last_leg": self.last_leg,
            "moments": list(self.facts.told),
            "evening": evening.snapshot(self.seats_taken),
            # Copies: Home Assistant keeps the attributes of every state it wrote.
            "legs": [dict(leg) for leg in self.legs],
            "summary": copy.deepcopy(self.summary),
            # The training game shows itself here.
            "drill": None,
            "double_in": self.double_in,
            "bull_off": self._bull_off_snapshot(),
            "teams": self._teams_snapshot(),
            "bot": None if seat is None else self._bot_snapshot(seat),
        }
        game = {**self.mode.snapshot(common), **self._guest(self.current)}
        trained = self.drills[self.drill].done if self.drill else None
        if isinstance(match := self.party, DrillMatch):
            trained = match.share(self.current, self._thrown())
        ahead, game["leg_progress"] = standing(game, trained)
        for score, lead in zip(game.get("scores", []), ahead, strict=False):
            score["lead"] = lead
        game["tension"] = self.tension(game["leg_progress"] or 0)
        # What the visit is worth in the game, which its beds don't say.
        game["worth"] = self.worth()
        self._show_darts(game, evening)
        return game

    def _bot_snapshot(self, seat: int) -> dict[str, Any]:
        """The bot in its seat: its name, the level it plays now and the player that this
        is, if it is one of them; whether it adapts, in which mood, and whether it has
        just sped up or slackened; and whether it stands closer to the board."""
        adapts = self.bot_adapts
        return {
            "player": seat + 1,
            "name": self.bot_name,
            "level": self.bot_level,
            "figure": None if adapts else figure_of(self.bot_level),
            "adapts": adapts,
            "mood": self.rival.mood if adapts else None,
            "trend": self.rival.trend if adapts else None,
            "closer": self.bot_closer > 0,
            **self._bot_aims(),
        }

    def _bot_aims(self) -> dict[str, Any]:
        """In a party game, the bed that the bot at the board aims at, and the player
        whose life or points the dart is to cost."""
        if self.party is None:
            return {}
        goal = self.mode.bot_goal() if self.bot_up and not self.bulling else None
        after = goal.after if goal else None
        return {
            "aim": goal.bed if goal else None,
            "after": None if after is None else after + 1,
        }

    # -- analysis ----------------------------------------------------------------

    def booking(self) -> Booking:
        """The visit that finish_visit books next, for the players' statistics.

        Every dart of the visit comes with its position and, where the game
        knows it, the bed it was aimed at; the darts that count for the player
        at the board follow from the start and end of the booked darts.
        """
        visit = list(self._visit)
        booking = Booking(
            visit=visit,
            positions=[
                self._positions[index] if index < len(self._positions) else None
                for index in range(len(visit))
            ],
            aims=[None] * len(visit),
            start=self._skip,
            end=self._skip + len(self._thrown()),
        )
        thrown = self._thrown()
        # A match counts no darts after its end.
        if not thrown or (self.mode.playing and self.over):
            return booking
        if self.bulling:
            booking.player = self.bulling.thrower
            booking.game = "bull_off"
            booking.end = booking.start + (self.bull_dart or 0) + 1
            for index in range(booking.start, booking.end):
                booking.aims[index] = "BULL"
        else:
            self.mode.booking(booking, thrown)
        booking.name = None if booking.player is None else self._name(booking.player)
        return booking


@dataclass
class Booking:
    """A visit as the practice game books it, see PracticeGame.booking."""

    visit: list[dict[str, Any]]
    # Positions and aimed beds, one per dart of the visit.
    positions: list[tuple[float, float] | None]
    aims: list[str | None]
    # The darts from start to end count for the player at the board, if any.
    start: int = 0
    end: int = 0
    player: int | None = None
    name: str | None = None
    game: int | str | None = None
    # X01 points the visit scores, nothing for a bust, and what was left before it.
    scored: int | None = None
    remaining: int | None = None
    # The numbers of the Cricket game being played.
    cricket: tuple[int, ...] = ()
    # A Shanghai: a single, double and treble of the round's number.
    shanghai: bool = False
    # The score the visit checked out in the checkout training.
    checkout: int | None = None

    @property
    def darts(self) -> list[dict[str, Any]]:
        return self.visit[self.start : self.end]

    @property
    def booked_positions(self) -> list[tuple[float, float] | None]:
        return self.positions[self.start : self.end]

    @property
    def booked_aims(self) -> list[str | None]:
        return self.aims[self.start : self.end]
