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
from collections.abc import Collection
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any, cast

from .board import distance_mm
from .bot import DEFAULT_DELAY, MAX_DELAY, valid_level
from .cricket import CRICKET_GAMES, CRICKET_NUMBERS
from .doubles import DoubleHits, DoubleStats
from .drill_match import DrillMatch
from .drills import DRILLS, CheckoutDrill, Drill, make_drill
from .facts import Teller, names_seat, seats_without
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
from .profiles import Profiles, clean_name, renamed_seats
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
from .summary import HIGH_VISITS, Tally
from .training import hit_key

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
        # darts. In X01 and the Cricket games, it takes the last seat.
        self.bot_level = 0
        self.bot_delay = DEFAULT_DELAY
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
        self._visit: list[dict[str, Any]] = []
        # Board positions of the visit's darts, where the board reports them.
        self._positions: list[tuple[float, float] | None] = []
        # What happened in the game, visit by visit, for whoever can't tell it from
        # the states of the board, see facts.py.
        self.facts = Teller(self)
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
        self._announced: str | None = None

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
            # Kept only when set, so that a store of four players stays as it was.
            **(
                {"max_players": self.max_players}
                if self.max_players != MAX_PLAYERS
                else {}
            ),
            "golf_holes": self.golf_holes,
            "count_up_rounds": self.count_up_rounds,
            "bermuda_halve_on_miss": self.bermuda_halve_on_miss,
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
        self, game: int | str, players: int | None = None, alone: bool = False
    ) -> None:
        """Start a match of X01, a Cricket or party game, or a training game,
        with this many players besides the bot or as many as before.

        0 stops playing. With alone, a training game is for player 1, and the
        others keep their seats for the next match.
        """
        self._resume()
        humans = self.humans if players is None else players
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
        """Players besides the bot; the bot takes a seat of its own after them."""
        self._resume()
        bot = int(self._bot_plays())
        humans = min(bounded_count(count, 1, NAME_SLOTS, 1), self.seats - bot)
        mode = self.mode
        if isinstance(mode, DrillMatchMode):
            # A second player makes a training game a match, and the last one ends it.
            self.mode = self._mode(mode.kind, humans)
        elif isinstance(mode, DrillMode) and not mode.alone:
            self.mode = self._mode(mode.drill, humans)
        self.players = [Player() for _ in range(humans + bot)]
        self.new_match()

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
        """The bot's level, 0 without the bot. A bot that joins or leaves the
        game being played starts a new match; otherwise the new level plays
        from the bot's next dart."""
        self._resume()
        if not valid_level(level) or level == self.bot_level:
            return
        humans, playing = self.humans, self._bot_plays()
        self.bot_level = level
        if self._bot_plays() != playing:
            self.set_players(humans)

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
        self.set_name(index, name)
        return True

    def seat_first(self, name: str) -> None:
        """Give the first seat to a player, for a training game: whoever sat there
        takes the seat that the player had, if any, so that both play the next
        match."""
        key = clean_name(name).casefold()
        first = self.names[0]
        for seat, other in enumerate(self.names[1:], 1):
            if key and other.casefold() == key:
                self.names[seat] = first
        self.names[0] = clean_name(name)

    def forget(self, name: str) -> None:
        """Clear the player slots with this name, in any upper and lower case,
        also in the settings a tournament left to come back to."""
        key = name.strip().casefold()

        def cleared(names: list[str]) -> list[str]:
            return ["" if slot.casefold() == key else slot for slot in names]

        self.names = cleared(self.names)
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

    def new_match(self) -> None:
        """Everybody starts from zero legs and sets; player 1 throws first,
        unless a bull-off decides it."""
        self._resume()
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
        self._next_leg()
        self._first_visit = self.visit_id

    def rematch(self) -> None:
        """A new match of the same players, who all move up one seat: the second one
        throws first, and partners stay partners."""
        humans = self.humans
        seats = min(humans, MAX_PLAYERS)
        teamed = self._teamed()
        starts = [self.starts[seat % 2 if teamed else seat] for seat in range(seats)]
        self.names[:humans] = [*self.names[1:humans], self.names[0]]
        self.starts[:seats] = [*starts[1:], starts[0]]
        self.new_match()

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
        self.current = self.starter
        self._skip = len(self._visit)
        self._announced = None

    # -- play ------------------------------------------------------------------

    def _name(self, index: int) -> str | None:
        """The name of the player in a seat; the bot has none of its own."""
        if index == self.bot_seat or index >= len(self.names):
            # Seats beyond the eighth have a name once one was given.
            return None
        return self.names[index] or None

    def _bot_plays(self) -> bool:
        """The bot plays X01 and the Cricket games once it has a level."""
        return self.bot_level > 0 and self.mode.bot

    @property
    def bot_seat(self) -> int | None:
        """The bot's seat, the last one, while it plays."""
        if not self._bot_plays() or len(self.players) < 2:
            return None
        return len(self.players) - 1

    @property
    def bot_up(self) -> bool:
        """Whether the bot throws now: in its turn, or its dart of the bull-off."""
        seat = self.bot_seat
        if seat is None or self.over:
            return False
        return self.up == seat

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
        leg, the match or the game began after them."""
        return bool(self._visit) and self._skip >= len(self._visit)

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

    def lineup(self) -> dict[str, Any]:
        """The game set up on the board as game_started tells it: the game, the
        players by seat with their names, the start scores in X01, the format,
        and the seat and the level of the bot. A training game without a match is
        for player 1 alone."""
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
        }

    def _who(self, index: int) -> dict[str, Any]:
        who = {
            "game": self.mode.kind,
            "player": index + 1,
            "name": self._name(index),
            "players": len(self.players),
        }
        if index == self.bot_seat:
            who["bot"] = True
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
        """The team of a seat and whether the bot sits there, where that applies."""
        seat: dict[str, Any] = {"team": index % 2 + 1} if self._teamed() else {}
        if index == self.bot_seat:
            seat["bot"] = True
        return seat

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
        self.facts.follow(now)
        return events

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
        booked = played and bool(self._thrown() or (empty and self.passes()))
        ended = self.facts.end() if booked else None
        if not self.mode.playing:
            events = self.mode.book(now)
        elif booked:
            events = self._book_bull_off() if self.bulling else self.mode.book(now)
        self.facts.book(ended, events, now)
        self._visit, self._skip, self._announced = [], 0, None
        return self._summarized(events, True, now)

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
        without a name goes by the number of the seat."""
        key = clean_name(name).casefold()
        seats = [seat for seat in range(len(self.players)) if seat != self.bot_seat]
        named = [seat for seat in seats if key and self.names[seat].casefold() == key]
        guests = [
            seat for seat in seats if not self.names[seat] and key == str(seat + 1)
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
        who = {"game": self.mode.kind, "name": self._name(seat), "player": seat + 1}
        up = self.up == seat
        if self.mode.leave(seat):
            # The name stays in the first seat that nobody plays from now on.
            self.names.insert(players - 1, self.names.pop(seat))
            if players <= MAX_PLAYERS:
                self.starts.insert(players - 1, self.starts.pop(seat))
            del self.players[seat], self.tallies[seat], self._places[seat]
            self.facts.leave(seat + 1, self._first_visit)
            self._leave_last_leg(seat + 1)
            self.set_starter = seat_after(self.set_starter, seat, players)
            self.starter = seat_after(self.starter, seat, players)
            self.current = self.mode.turn(seat_after(self.current, seat, players))
            if self.bulling:
                # Who throws first is decided anew among those who stay.
                self.bulling = BullOff(list(range(players - 1)))
                up = True
            if up:
                self._skip = len(self._visit)
                self.visit_id += 1
        elif up and not self._thrown():
            assert self.party is not None
            self.current = self.party.next(seat)
            self.visit_id += 1
        if up:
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

    def _book_bull_off(self) -> Events:
        """The first dart of the visit counts; the closest dart starts the match."""
        bulling = self.bulling
        assert bulling is not None
        winner = bulling.book(
            self._thrown()[0], self._position(0), self.bull_off_distance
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
        thrown = self._thrown()
        live = {
            "distance": distance_mm(self._position(0)) if thrown else None,
            "hit": hit_key(thrown[0]) if thrown else None,
        }
        return {
            "player": bulling.thrower + 1,
            "name": self._name(bulling.thrower),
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
            entry["bot"] = True
        entry.update(self.mode.summary_entry(index, player, tally))
        return entry

    def _settled(self, now: datetime) -> list[dict[str, Any]]:
        """Every player's numbers of the summary once the visit that decides
        the match is booked: a scratch copy of the game books it."""
        # The copy must not touch the profiles and doubles of the players.
        memo: dict[int, Any] = {
            id(self.profiles): Profiles(),
            id(self.doubles): DoubleStats(),
            id(self.double_hits): DoubleHits(),
        }
        scratch = copy.deepcopy(self, memo)
        scratch.finish_visit(now=now)
        assert scratch.summary is not None
        players: list[dict[str, Any]] = scratch.summary["players"]
        return players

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
        # The facts never change either.
        kept = {key: stored.pop(key) for key in ("profiles", "moments")}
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
        self.restore(checkpoint)
        self.resume_visit(checkpoint, visit, positions, now)

    def stored_visit(self) -> dict[str, Any]:
        """What the game knows of the visit on the board besides its darts: how
        many of them were there when the leg or the training game began."""
        return {"on_board": self._skip, **self.mode.checkpoint()}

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
        self._visit, self._skip = [], on_board
        self._announced = None
        self.mode.rewind(saved)
        self.track(visit, positions, now=now)

    # -- state -----------------------------------------------------------------

    def snapshot(self) -> dict[str, Any]:
        seat = self.bot_seat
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
            # Copies: Home Assistant keeps the attributes of every state it wrote.
            "legs": [dict(leg) for leg in self.legs],
            "summary": copy.deepcopy(self.summary),
            # The training game shows itself here.
            "drill": None,
            "double_in": self.double_in,
            "bull_off": self._bull_off_snapshot(),
            "teams": self._teams_snapshot(),
            "bot": None
            if seat is None
            else {"player": seat + 1, "level": self.bot_level},
        }
        return self.mode.snapshot(common)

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
            booking.end = booking.start + 1
            booking.aims[booking.start] = "BULL"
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
