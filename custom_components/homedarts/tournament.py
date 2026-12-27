"""Tournaments of three to 32 named players, at one board or at several.

A tournament is a series of practice matches between two players at a time:
X01, with a start score of their own for a handicap if wanted, or a Cricket
game. In a round robin everyone plays everyone once and a table ranks the
players; in a knockout the winners go on through a bracket until the final; in
a double elimination a player is out after the second lost match only; with
groups, a round robin in every group sends its best players into a knockout.
A match is first to a number of legs and sets, or the best of a number of
legs: a match of the round robin or of a group that is level after an even
number of legs ends in a draw, while a knockout match plays a deciding leg.
When a match ends, its result goes into the table or the bracket, and the next
match starts after the summary of the match and a pause, never while darts of a
visit are on the board. The matches count for the player profiles like any
other match. When the tournament ends, the practice game goes back to its
settings from before, with the next match or the next change of a setting.

A tournament on several boards belongs to the board it was started on, the
first of its boards. Every board plays a match of its own: a board whose pause
is over takes the next match whose players are known and play at no other
board, so the matches of a round run side by side. The players of a match get
the pause after their last match too, wherever they played it. The tournament
forecasts its end from the players' averages and the pace of its matches.

A player who has to go home leaves the tournament: the matches still to come are
walkovers for the opponents, which no statistic counts. One who comes late joins
it: everybody plays the newcomer in a round robin or in a group, and in a bracket
the newcomer takes a bye, or meets somebody who has not begun to play.
"""

from __future__ import annotations

import copy
import random
import re
from dataclasses import asdict, dataclass, field, replace
from datetime import UTC, datetime, timedelta
from typing import Any

from .brackets import (
    BRACKET_PLACES,
    GRAND_FINAL,
    GRAND_FINAL_RESET,
    GROUP_NAMES,
    KNOCKOUT_STAGES,
    LOSERS_FINAL,
    LOSERS_ROUNDS,
    ROUTES,
    THIRD_PLACE,
    WINNERS_FINAL,
    WINNERS_ROUNDS,
    Match,
    bracket_size,
    double_knockout,
    enter,
    group_seeds,
    group_stage,
    knockout,
    knockout_plan,
    round_robin,
    shifted,
    snake,
)
from .cricket import CRICKET_GAMES, marks_per_round
from .errors import ActionRefused
from .moments import parse_moment
from .practice import (
    GAMES,
    MATCH_RULES,
    MAX_LEGS,
    MAX_SETS,
    PracticeGame,
    renamed_slots,
    valid_settings,
    valid_start,
)
from .profiles import clean_name, valid_name
from .scoring import BULL_25_50, average, bounded_count

ROUND_ROBIN = "round_robin"
KNOCKOUT = "knockout"
DOUBLE_KNOCKOUT = "double_knockout"
GROUPS_KNOCKOUT = "groups_knockout"
FORMATS = (ROUND_ROBIN, KNOCKOUT, DOUBLE_KNOCKOUT, GROUPS_KNOCKOUT)
# The head-to-head games a tournament plays: X01 and the Cricket games.
TOURNAMENT_GAMES = (*(str(game) for game in GAMES), *CRICKET_GAMES)
MIN_ENTRANTS = 3
MAX_ENTRANTS = 32
# A round robin of more players takes too long at one board: groups play it.
MAX_ROUND_ROBIN = 8
# Groups of three to eight players, two to eight groups, of which one to four
# players each go on into the knockout.
MIN_GROUPS = 2
MAX_GROUPS = len(GROUP_NAMES)
MAX_ADVANCE = 4
DEFAULT_ADVANCE = 2
# Without a number of groups, groups of about this many players.
GROUP_SIZE = 4
# The players every format takes, at least and at most.
ENTRANTS = {
    ROUND_ROBIN: (MIN_ENTRANTS, MAX_ROUND_ROBIN),
    KNOCKOUT: (MIN_ENTRANTS, MAX_ENTRANTS),
    DOUBLE_KNOCKOUT: (MIN_ENTRANTS, MAX_ENTRANTS),
    GROUPS_KNOCKOUT: (MIN_GROUPS * MIN_ENTRANTS, MAX_ENTRANTS),
}
# Seconds between two matches; 0 waits until the next match is started.
DEFAULT_PAUSE = 10
MAX_PAUSE = 600
# Seconds the summary of a match shows before the pause begins, so that the
# table or the bracket with the next match gets the whole pause.
DEFAULT_SUMMARY = 8
MAX_SUMMARY = 60
MAX_SEED = 999_999
# A match of the round robin and of a group is worth two points for a win, as
# in the Premier League, one for a draw and none for a loss, unless the setup
# gives others, up to ten each.
WIN_POINTS = 2
DRAW_POINTS = 1
LOSS_POINTS = 0
MAX_POINTS = 10
# The setting of each, and the place in Tournament.points of a win, a draw and
# a loss.
POINTS = ("win_points", "draw_points", "loss_points")
WIN, DRAW, LOSS = range(3)
# A match of the best of 2 to 21 legs, as many as a match of 11 legs to win
# takes at most; 0 plays the legs and sets to win of the practice game.
MIN_BEST_OF = 2
MAX_BEST_OF = 2 * MAX_LEGS - 1
# The rules every match of a tournament is played with.
RULES = MATCH_RULES
# A match for third place needs two losing semi-finalists.
THIRD_PLACE_ENTRANTS = 4
# A tournament on several boards plays on two to eight boards at once.
MIN_BOARDS = 2
MAX_BOARDS = 8
# The forecast of the end: a visit takes this many seconds at the board, the
# takeout included, until the tournament has timed enough visits of its own; a
# player without darts yet throws the default average or marks per round; an
# X01 leg takes a visit for the checkout, and Cricket closes 21 marks. A match
# that took more than BREAK_SECONDS for a visit had a break, such as a night, and
# tells nothing about the pace.
VISIT_SECONDS = 30
BREAK_SECONDS = 120
TIMED_VISITS = 10
DEFAULT_RATES = {"average": 40.0, "mpr": 1.5}
CHECKOUT_VISITS = 1
CRICKET_MARKS = 21

TOURNAMENT_EVENTS = (
    "tournament_started",
    "tournament_match_finished",
    "tournament_player_withdrawn",
    "tournament_player_joined",
    "tournament_finished",
)
PLAYING = "playing"
WAITING = "waiting"
FINISHED = "finished"
# Eight players play seven rounds of the round robin, in a group too.
MAX_ROUNDS = MAX_ROUND_ROBIN - 1
# The stages the cards name by their key; the numbered rounds they count.
NAMED_STAGES = (
    *KNOCKOUT_STAGES,
    THIRD_PLACE,
    WINNERS_FINAL,
    LOSERS_FINAL,
    GRAND_FINAL,
    GRAND_FINAL_RESET,
)
# The states of the tournament sensor: the stage being played.
STATES = [
    "no_tournament",
    *(f"round_{number}" for number in range(1, MAX_ROUNDS + 1)),
    *KNOCKOUT_STAGES[:0:-1],
    THIRD_PLACE,
    KNOCKOUT_STAGES[0],
    *(f"winners_round_{number}" for number in range(1, WINNERS_ROUNDS)),
    WINNERS_FINAL,
    *(f"losers_round_{number}" for number in range(1, LOSERS_ROUNDS)),
    LOSERS_FINAL,
    GRAND_FINAL,
    GRAND_FINAL_RESET,
    FINISHED,
]

# The draw needs no cryptographic randomness.
_RANDOM = random.Random()
# Earlier than every stored time, for a match without one.
_EPOCH = datetime.min.replace(tzinfo=UTC)


def _shown(due: datetime | None) -> str | None:
    """When a match is due, as the snapshot shows it: no time for a
    tournament stored without its start, whose next match is due at once."""
    return None if due is None or due == _EPOCH else due.isoformat()


def _name(name: str) -> str:
    """A player name as the practice game keeps it."""
    return clean_name(name)


def split_players(text: str) -> list[str]:
    """Names separated by commas, semicolons or new lines, as they were
    written; empty ones are dropped."""
    return [name for name in re.split(r"[,;\r\n]", text) if name.strip()]


def parse_players(text: str) -> list[str]:
    """The names of a list separated by commas, semicolons or new lines, as
    the practice game keeps them."""
    return [name for name in map(_name, split_players(text)) if name]


def check_names(names: list[str]) -> None:
    """Player names must not contain the characters no name contains."""
    if not all(valid_name(name) for name in names):
        raise ActionRefused("invalid_player_name")


def _flag(value: object, default: bool) -> bool:
    return value if isinstance(value, bool) else default


def _moment(value: object) -> datetime | None:
    """A stored time, in UTC when it names no time zone."""
    moment = parse_moment(value)
    if moment is not None and moment.tzinfo is None:
        return moment.replace(tzinfo=UTC)
    return moment


def _rate(value: object) -> float | None:
    """A 3-dart average or marks per round as stored, or None."""
    if isinstance(value, int | float) and not isinstance(value, bool) and value > 0:
        return float(value)
    return None


def valid_points(win: int, draw: int, loss: int) -> bool:
    """Whether a win is worth more than a loss, and a draw from a loss to a win."""
    return loss <= draw <= win and loss < win


def legs_to_win(best_of: int) -> int:
    """The legs that win a match of the best of this many legs: more than half."""
    return best_of // 2 + 1


def _opponent(match: Match, player: int) -> int | None:
    return match.players[1 - match.players.index(player)]


def _outcome(match: Match, player: int) -> int:
    """What a match played is for one of its players: WIN, DRAW or LOSS."""
    if match.draw:
        return DRAW
    return WIN if match.winner == player else LOSS


def _expected(count: int) -> float:
    """How many legs or sets a match to win this many of them takes on average:
    between the count and twice the count less one."""
    return (3 * count - 1) / 2


@dataclass
class Seat:
    """A board of a tournament: the ID of its entry and its name, both empty at
    one board, the match it plays, and for a board other than the first the
    practice settings from before the tournament, to go back to after it."""

    key: str = ""
    name: str = ""
    match: int | None = None
    saved: dict[str, Any] | None = None
    # The board left the tournament for good, see TournamentDirector.vacate.
    gone: bool = False


@dataclass
class Withdrawal:
    """A player who left the tournament, by the place in the draw, and whether
    the matches of the groups were still being played then: such a player takes no
    place of the knockout after them."""

    player: int
    groups: bool = False


@dataclass
class TournamentSetup:
    """The settings of the next tournament, as its entities show them."""

    format: str = ROUND_ROBIN
    game: str = "501"
    players: list[str] = field(default_factory=list)
    third_place: bool = False
    random_draw: bool = False
    # Groups with knockout: the number of groups, 0 for groups of about four
    # players, and how many of each group go on into the knockout.
    groups: int = 0
    advance: int = DEFAULT_ADVANCE
    pause: int = DEFAULT_PAUSE
    summary: int = DEFAULT_SUMMARY
    # Every match the best of this many legs, 0 for the format of the practice
    # game, and the points of a win, a draw and a loss in the tables.
    best_of: int = 0
    win_points: int = WIN_POINTS
    draw_points: int = DRAW_POINTS
    loss_points: int = LOSS_POINTS

    @property
    def points(self) -> tuple[int, int, int]:
        return self.win_points, self.draw_points, self.loss_points

    @classmethod
    def restored(cls, saved: object) -> TournamentSetup:
        data = saved if isinstance(saved, dict) else {}
        players = data.get("players")
        names = [
            _name(name)
            for name in (players if isinstance(players, list) else [])
            if isinstance(name, str)
        ]
        return cls(
            format=data["format"] if data.get("format") in FORMATS else ROUND_ROBIN,
            game=data["game"] if data.get("game") in TOURNAMENT_GAMES else "501",
            players=[name for name in names if name][:MAX_ENTRANTS],
            third_place=_flag(data.get("third_place"), False),
            random_draw=_flag(data.get("random_draw"), False),
            groups=bounded_count(data.get("groups"), MIN_GROUPS, MAX_GROUPS, 0),
            advance=bounded_count(data.get("advance"), 1, MAX_ADVANCE, DEFAULT_ADVANCE),
            pause=bounded_count(data.get("pause"), 0, MAX_PAUSE, DEFAULT_PAUSE),
            summary=bounded_count(data.get("summary"), 0, MAX_SUMMARY, DEFAULT_SUMMARY),
            best_of=bounded_count(data.get("best_of"), MIN_BEST_OF, MAX_BEST_OF, 0),
            # As they were set, one after the other: a start with points that make no
            # sense together says so, and none of them is lost until then.
            **{
                key: bounded_count(data.get(key), 0, MAX_POINTS, default)
                for key, default in zip(
                    POINTS, (WIN_POINTS, DRAW_POINTS, LOSS_POINTS), strict=True
                )
            },
        )


def restored_points(data: dict[str, Any]) -> tuple[int, int, int]:
    """The stored points of a win, a draw and a loss; the defaults for points
    that make no sense, and for a store from before version 2.8, which had
    none."""
    win, draw, loss = (
        bounded_count(data.get(key), 0, MAX_POINTS, -1) for key in POINTS
    )
    if min(win, draw, loss) < 0 or not valid_points(win, draw, loss):
        return WIN_POINTS, DRAW_POINTS, LOSS_POINTS
    return win, draw, loss


def auto_groups(count: int) -> int:
    """The number of groups for this many players without one given: groups of
    about four players, two at least and eight at most."""
    return min(max(count // GROUP_SIZE, MIN_GROUPS), MAX_GROUPS)


def fits_groups(count: int, groups: int, advance: int) -> bool:
    """Whether this many players make groups of three to eight players, each
    with more players than go on into the knockout."""
    if not (MIN_GROUPS <= groups <= MAX_GROUPS and 1 <= advance <= MAX_ADVANCE):
        return False
    smallest, largest = count // groups, -(-count // groups)
    return (
        smallest >= MIN_ENTRANTS and largest <= MAX_ROUND_ROBIN and advance < smallest
    )


class Tournament:
    """A tournament being played, or finished."""

    def __init__(
        self,
        *,
        format: str,
        game: str,
        players: list[str],
        legs: int,
        sets: int,
        rules: dict[str, bool],
        starts: list[int] | None = None,
        third_place: bool = False,
        groups: int = 0,
        advance: int = DEFAULT_ADVANCE,
        seed: int | None = None,
        started: str | None = None,
        boards: list[tuple[str, str]] | None = None,
        rates: list[float | None] | None = None,
        best_of: int = 0,
        points: tuple[int, int, int] = (WIN_POINTS, DRAW_POINTS, LOSS_POINTS),
        seeds: list[int] | None = None,
    ) -> None:
        self.format = format
        self.game = game
        # The names in the order of the draw, and the X01 start score of every
        # player: 0 for the game's, another one for a handicap.
        self.players = list(players)
        count = len(players)
        # The seed of every player in the bracket of a knockout or of a double
        # elimination: the place in the draw, but for one who came late.
        self.seeds = seeds or list(range(count))
        self.starts = [
            start if valid_start(start) and game.isdigit() else 0
            for start in [*(starts or []), *[0] * count][:count]
        ]
        # Every match the best of this many legs, which takes the place of the
        # legs and sets to win; 0 for those.
        self.best_of = best_of
        self.legs_to_win = legs_to_win(best_of) if best_of else legs
        self.sets_to_win = 1 if best_of else sets
        # The points of a win, a draw and a loss in the tables.
        self.points = points
        self.rules = dict(rules)
        # The players of every group, and the group and the place in it of
        # every seed of the knockout after the groups.
        self.groups = snake(count, groups) if format == GROUPS_KNOCKOUT else []
        self.advance = advance if self.groups else 0
        self.seeding = group_seeds(groups, advance) if self.groups else ()
        knockout_players = len(self.seeding) if self.groups else count
        self.third_place = (
            third_place
            and format in (KNOCKOUT, GROUPS_KNOCKOUT)
            and knockout_players >= THIRD_PLACE_ENTRANTS
        )
        self.seed = seed
        self.started = started
        self.ended: str | None = None
        self.status = PLAYING
        # The boards that play the matches, the first one the tournament's own,
        # and the averages or marks per round of the players' profiles at the
        # start, for the forecast.
        self.seats = [Seat(key, name) for key, name in boards or [("", "")]]
        # The players who left, in that order.
        self.withdrawals: list[Withdrawal] = []
        given = list(rates or [])
        self.rates = [_rate(rate) for rate in [*given, *[None] * count][:count]]
        if format == ROUND_ROBIN:
            self.matches = round_robin(count)
        elif format == KNOCKOUT:
            self.matches = knockout(self.seeds, self.third_place)
        elif format == DOUBLE_KNOCKOUT:
            self.matches = double_knockout(self.seeds)
        else:
            stage = group_stage(self.groups)
            later = knockout_plan(range(knockout_players), self.third_place)
            self.matches = [*stage, *shifted(later, len(stage))]
        for index in range(len(self.matches)):
            self._settle(index)
        first = self.upcoming()
        assert first is not None
        self.begin(first, 0, started)

    @property
    def several(self) -> bool:
        """Whether the tournament plays on several boards."""
        return len(self.seats) > 1

    @property
    def draws(self) -> bool:
        """Whether a match can end in a draw: the best of an even number of
        legs, in the round robin or the groups."""
        return (
            self.best_of > 0
            and self.best_of % 2 == 0
            and self.format in (ROUND_ROBIN, GROUPS_KNOCKOUT)
        )

    def draws_in(self, match: Match) -> bool:
        """Whether this match can end in a draw: one of the round robin or of a
        group. A knockout match needs a winner: level after all its legs, it
        goes on to a deciding leg."""
        return self.draws and (self.format == ROUND_ROBIN or match.group is not None)

    @property
    def kind(self) -> int | str:
        """The game as the practice game names it: 501 or cricket."""
        return int(self.game) if self.game.isdigit() else self.game

    @property
    def rounds(self) -> int:
        return max(match.round for match in self.matches)

    def upcoming(self) -> int | None:
        """The match to play next: the first one whose players are known."""
        return next(
            (index for index, match in enumerate(self.matches) if match.ready), None
        )

    def last_played(self, board: int | None = None) -> int | None:
        """The match that ended last at a board, of all or at one; of two that
        ended at the same time, the later one in the order of play."""
        played = [
            index
            for index, match in enumerate(self.matches)
            if match.on_board and (board is None or match.board == board)
        ]
        return max(
            played,
            key=lambda index: (_moment(self.matches[index].ended) or _EPOCH, index),
            default=None,
        )

    def free_for(self, board: int, index: int) -> bool:
        """Whether a board can take this match: its players are known, and no
        other board plays it or another match of them."""
        match = self.matches[index]
        if not match.ready:
            return False
        for number, seat in enumerate(self.seats):
            if number == board or seat.match is None:
                continue
            if seat.match == index or not set(match.players).isdisjoint(
                self.matches[seat.match].players
            ):
                return False
        return True

    def next_for(self, board: int) -> int | None:
        """The match a board plays next: the first one it can take."""
        return next(
            (
                index
                for index in range(len(self.matches))
                if self.free_for(board, index)
            ),
            None,
        )

    def begin(self, index: int, board: int, at: str | None) -> None:
        """A board takes a match."""
        match = self.matches[index]
        self.seats[board].match = index
        match.started = match.started or at
        if self.several:
            match.board = board
        self.refresh()

    def refresh(self) -> None:
        """The status of a tournament still being played, after a board took
        a match or ended one."""
        busy = any(seat.match is not None for seat in self.seats)
        self.status = PLAYING if busy else WAITING

    def rested(self, index: int, board: int) -> datetime | None:
        """When the board and the players of a match last ended a match."""
        players = set(self.matches[index].players)
        ends = [
            moment
            for match in self.matches
            if match.on_board
            and (
                not self.several
                or match.board == board
                or not players.isdisjoint(match.players)
            )
            and (moment := _moment(match.ended)) is not None
        ]
        return max(ends, default=None)

    def names(self, match: Match) -> list[str | None]:
        return [
            None if player is None else self.players[player] for player in match.players
        ]

    def _stage(self, stage: str) -> Match:
        return next(match for match in self.matches if match.stage == stage)

    def _settle(self, index: int, at: str | None = None) -> None:
        """A bye goes on as soon as its player is known, and so does the opponent
        of a player who left the tournament once both are known. Stored results come
        back without a time and bring their walkovers themselves, see restored."""
        match = self.matches[index]
        if match.bye:
            if match.winner is None and match.players[0] is not None:
                match.winner = match.players[0]
                self._advance(index, at)
        elif at is not None and match.ready and (order := self._leaving(match)):
            # Of two players who left, the one who stayed longer goes on.
            match.winner = _opponent(match, order[0])
            match.walkover, match.ended = True, at
            self._advance(index, at)

    def _leaving(self, match: Match) -> list[int]:
        """The players of a match who left the tournament, in that order."""
        return [
            item.player for item in self.withdrawals if item.player in match.players
        ]

    def _advance(self, index: int, at: str | None = None) -> None:
        """The winner of a match goes on, and so does the loser where losers
        play on: in the match for third place and the losers' bracket. The
        last match of the groups draws the knockout after them."""
        match = self.matches[index]
        if match.stage == GRAND_FINAL:
            assert match.winner_to is not None
            self._decide(match, self.matches[match.winner_to[0]])
            self._settle(match.winner_to[0], at)
            return
        for target, player in (
            (match.winner_to, match.winner),
            (match.loser_to, match.loser),
        ):
            if target is not None and player is not None:
                self.matches[target[0]].players[target[1]] = player
                self._settle(target[0], at)
        if match.group is not None and all(
            other.played for other in self.matches if other.group is not None
        ):
            tables = [self._ranked(group) for group in range(len(self.groups))]
            qualifiers = [tables[group][place] for group, place in self.seeding]
            for entered in enter(self.matches, dict(enumerate(qualifiers))):
                self._settle(entered, at)

    @staticmethod
    def _decide(final: Match, reset: Match) -> None:
        """The winner of the winners' bracket wins the grand final, and with it
        the tournament; else both players have lost once, and the second grand
        final decides."""
        if final.winner == final.players[0]:
            reset.players, reset.winner = [final.winner, None], final.winner
        else:
            reset.players, reset.bye = list(final.players), False

    def record(self, index: int, practice: PracticeGame, ended: str) -> None:
        """The result of the practice match that just ended: a win or a draw."""
        match = self.matches[index]
        players = practice.players
        if practice.tied:
            match.draw = True
        else:
            assert practice.winner is not None
            match.winner = match.players[practice.winner]
        match.legs = [player.match_legs for player in players]
        match.sets = [player.sets for player in players]
        match.points = [player.match_points for player in players]
        match.marks = [player.match_marks for player in players]
        match.darts = [player.match_darts for player in players]
        match.ended = ended
        self._advance(index, ended)

    # -- players who leave -------------------------------------------------------

    @property
    def _in_groups(self) -> bool:
        """The matches of the groups are still being played."""
        return any(
            match.group is not None and not match.decided for match in self.matches
        )

    def entrant(self, name: str) -> int | None:
        """The place in the draw of the player with this name, in any upper and
        lower case."""
        key = name.strip().casefold()
        return next(
            (
                player
                for player, other in enumerate(self.players)
                if other.casefold() == key
            ),
            None,
        )

    def remaining(self, player: int) -> bool:
        """Whether a player may still have a match to play: in the round robin or
        the bracket, or in the knockout after groups that are still played."""
        return player not in [item.player for item in self.withdrawals] and (
            any(
                player in match.players and not match.bye and not match.decided
                for match in self.matches
            )
            or (self._in_groups and self.status != FINISHED)
        )

    def withdraw(self, player: int, at: str) -> list[int]:
        """A player leaves the tournament. The open matches of the player go to the
        opponents, and so does every later one, once its players are known. Returns
        the boards whose match ended with it."""
        self.withdrawals.append(Withdrawal(player, groups=self._in_groups))
        freed = []
        for number, seat in enumerate(self.seats):
            if seat.match is not None and player in self.matches[seat.match].players:
                match = self.matches[seat.match]
                match.started = match.started or at
                seat.match = None
                freed.append(number)
        playing = {seat.match for seat in self.seats}
        for index, match in enumerate(self.matches):
            if not match.decided and index not in playing:
                self._settle(index, at)
        return freed

    # -- players who come back or come late --------------------------------------

    def returned(self, player: int, at: str) -> Tournament | None:
        """The tournament with a player back who had left it: the matches that went
        to the opponents are open again. None once the tournament went on with one
        of those results, in a match that was played or is being played."""
        saved = self.stored()
        saved["withdrawals"] = [
            item for item in saved["withdrawals"] if item["player"] != player
        ]
        open_again = set()
        for index, (match, stored) in enumerate(
            zip(self.matches, saved["matches"], strict=True)
        ):
            if match.walkover and match.loser == player:
                open_again.add(index)
                stored.update(
                    winner=None, walkover=False, started=None, ended=None, board=None
                )
        back = self._again(
            saved, at, {index: index for index in range(len(self.matches))}
        )
        kept = all(
            index in open_again
            or not match.on_board
            or back.matches[index].winner == match.winner
            for index, match in enumerate(self.matches)
        )
        return back if kept and self._plays_on(back) else None

    @property
    def most(self) -> int:
        """The most players that the format takes, in this number of groups."""
        most = ENTRANTS[self.format][1]
        return min(most, len(self.groups) * MAX_ROUND_ROBIN) if self.groups else most

    def joined(self, name: str, rate: float | None, at: str) -> Tournament | None:
        """The tournament with one more player, who came late: drawn anew with the
        newcomer, who starts from the start score of the game, and with every match
        as it was. In a round robin the newcomer meets everybody, also those who
        have left, and in the groups everybody of the next group in the order of the
        draw. In a bracket the newcomer takes the first seed that changes no match
        that has begun. None where there is none: everybody has begun to play, or
        the knockout after the groups."""
        for seed in self._late_seeds():
            saved = self.stored()
            for key, value in (
                ("players", name),
                ("starts", 0),
                ("rates", rate),
                ("seeds", seed),
            ):
                saved[key].append(value)
            if (again := self._drawn_anew(saved, at)) is not None:
                return again
        return None

    def _late_seeds(self) -> list[int]:
        """The seeds that a player who comes late can take: those of the byes, from
        the opponent with the lowest seed on. A full bracket gets twice the places, in
        which everybody has a bye but the opponent of the newcomer: the matches after
        that round are those of the bracket before."""
        count = len(self.players)
        if self.format not in (KNOCKOUT, DOUBLE_KNOCKOUT):
            return [count]
        size = bracket_size(max(self.seeds) + 1)
        if count == size:
            size *= 2
        return [seed for seed in range(size) if seed not in self.seeds]

    def _drawn_anew(self, saved: dict[str, Any], at: str) -> Tournament | None:
        """The tournament of a store with another draw, in which every match that has
        begun has its place, by its players: nobody has two open matches with both
        players known in a bracket, and a pair meets once in a group. None where one
        of them has none."""
        old, saved["matches"] = saved["matches"], []
        draw = Tournament.restored(saved)
        assert draw is not None
        playing = {seat.match for seat in self.seats}
        moved: dict[int, int] = {}
        stored: list[dict[str, Any]] = [{} for _ in draw.matches]
        for index, match in enumerate(self.matches):
            if not match.played and index not in playing:
                continue
            pair = set(match.players)
            place = next(
                (
                    place
                    for place, other in enumerate(draw.matches)
                    if other.ready and set(other.players) == pair
                ),
                None,
            )
            if place is not None:
                moved[index], stored[place] = place, old[index]
                draw._replay(place, old[index])
            elif match.on_board or index in playing:
                return None
        return self._again({**saved, "matches": stored}, at, moved)

    def _again(
        self, saved: dict[str, Any], at: str, moved: dict[int, int]
    ) -> Tournament:
        """The tournament of a changed store, going on where this one is: the boards
        keep the matches they play, at their new place in the order of play, and
        the opponents of players who left win the matches open again."""
        again = Tournament.restored(saved)
        assert again is not None
        for number, seat in enumerate(self.seats):
            again.seats[number] = replace(seat)
            if seat.match is not None:
                place = again.seats[number].match = moved[seat.match]
                begun = self.matches[seat.match]
                again.matches[place].started = begun.started
                again.matches[place].board = begun.board
        again.refresh()
        playing = {seat.match for seat in again.seats}
        for index, match in enumerate(again.matches):
            if not match.decided and index not in playing:
                match.started = match.board = None
                again._settle(index, at)
        return again

    def _plays_on(self, other: Tournament) -> bool:
        """Whether the boards can go on with their matches in the other tournament."""
        return all(
            seat.match is None
            or (
                other.matches[seat.match].ready
                and other.matches[seat.match].players
                == self.matches[seat.match].players
            )
            for seat in self.seats
        )

    # -- results ---------------------------------------------------------------

    def _averages(self, scored: list[int], darts: list[int]) -> list[float | None]:
        """3-dart averages in X01, marks per round in Cricket."""
        rate = marks_per_round if self.game in CRICKET_GAMES else average
        return [rate(part, count) for part, count in zip(scored, darts, strict=True)]

    @property
    def _statistic(self) -> str:
        return "mpr" if self.game in CRICKET_GAMES else "average"

    def _scored(self, match: Match) -> list[int]:
        return match.marks if self.game in CRICKET_GAMES else match.points

    def _table(self, group: int | None = None) -> list[tuple[int, dict[str, Any]]]:
        """The table of the round robin or of a group, with the place of every
        player in the draw: points, then the points of the matches among the
        players level on points, the leg difference, the average and the order
        of the draw."""
        members = (
            list(range(len(self.players))) if group is None else self.groups[group]
        )
        legs_for, legs_against, scored, darts = (
            dict.fromkeys(members, 0) for _ in range(4)
        )
        # The wins, draws and losses of every player.
        results = {player: [0, 0, 0] for player in members}
        played = [
            match for match in self.matches if match.played and match.group == group
        ]
        for match in played:
            for side, player in enumerate(match.players):
                assert player is not None
                results[player][_outcome(match, player)] += 1
                legs_for[player] += match.legs[side]
                legs_against[player] += match.legs[1 - side]
                scored[player] += self._scored(match)[side]
                darts[player] += match.darts[side]
        points = {
            player: sum(
                count * worth for count, worth in zip(counts, self.points, strict=True)
            )
            for player, counts in results.items()
        }
        averages = dict(
            zip(
                members,
                self._averages(
                    [scored[player] for player in members],
                    [darts[player] for player in members],
                ),
                strict=True,
            )
        )

        def among(player: int) -> int:
            level = {other for other in members if points[other] == points[player]}
            return sum(
                self.points[_outcome(match, player)]
                for match in played
                if player in match.players and _opponent(match, player) in level
            )

        # Who left before the groups were decided takes no place of the knockout.
        left = [item.player for item in self.withdrawals if item.groups]

        def rank(player: int) -> tuple[bool, int, int, int, float, int]:
            value = averages[player]
            return (
                player in left,
                -points[player],
                -among(player),
                legs_against[player] - legs_for[player],
                -(value if value is not None else -1.0),
                player,
            )

        return [
            (
                player,
                {
                    "position": position,
                    "name": self.players[player],
                    "played": sum(results[player]),
                    "won": results[player][WIN],
                    "drawn": results[player][DRAW],
                    "lost": results[player][LOSS],
                    "legs_for": legs_for[player],
                    "legs_against": legs_against[player],
                    "leg_difference": legs_for[player] - legs_against[player],
                    "points": points[player],
                    self._statistic: averages[player],
                },
            )
            for position, player in enumerate(sorted(members, key=rank), 1)
        ]

    def _ranked(self, group: int) -> list[int]:
        """The players of a group by their place in its table."""
        return [player for player, _ in self._table(group)]

    def standings(self) -> list[dict[str, Any]]:
        """The round robin table."""
        return [row for _, row in self._table()]

    def tables(self) -> list[dict[str, Any]]:
        """The table of every group."""
        return [
            {
                "group": GROUP_NAMES[group],
                "standings": [row for _, row in self._table(group)],
            }
            for group in range(len(self.groups))
        ]

    def podium(self) -> list[str | None]:
        """Winner, runner-up and third of a finished tournament."""
        if self.format == ROUND_ROBIN:
            return [row["name"] for row in self.standings()[:3]]
        if self.format == DOUBLE_KNOCKOUT:
            reset = self._stage(GRAND_FINAL_RESET)
            final = reset if reset.played else self._stage(GRAND_FINAL)
            third = self._stage(LOSERS_FINAL).loser
        else:
            final = self._stage(KNOCKOUT_STAGES[0])
            third = self._stage(THIRD_PLACE).winner if self.third_place else None
        return [
            self.players[player] if player is not None else None
            for player in (final.winner, final.loser, third)
        ]

    # -- state -----------------------------------------------------------------

    def numbers(self) -> dict[int, int]:
        """Matches to play by their place in the order of play, from 1; byes have none."""
        played = [index for index, match in enumerate(self.matches) if not match.bye]
        return {index: number for number, index in enumerate(played, 1)}

    def match(
        self, index: int | None, numbers: dict[int, int]
    ) -> dict[str, Any] | None:
        """A match as the sensor shows it, with its number from numbers()."""
        if index is None:
            return None
        match = self.matches[index]
        result: dict[str, Any] = {
            "match": numbers.get(index),
            "round": match.round,
            "stage": match.stage,
            **({} if match.group is None else {"group": GROUP_NAMES[match.group]}),
            "players": self.names(match),
            "winner": None if match.winner is None else self.players[match.winner],
            "draw": match.draw,
            "bye": match.bye,
            # Only on the few it is about, as every match is in the attributes.
            **({"walkover": True} if match.walkover else {}),
            "legs": list(match.legs),
            "sets": list(match.sets),
            "ended": match.ended,
        }
        if self.several:
            # The board, from 1, that plays or played the match.
            result["board"] = None if match.board is None else match.board + 1
        if match.played:
            result[self._statistic] = self._averages(self._scored(match), match.darts)
        return result

    def after(self, index: int, skip: set[int] | None = None) -> int | None:
        """The match after this one in the order of play, known or not; with
        skip, not one of those, such as the matches of the other boards."""
        return next(
            (
                later
                for later in range(index + 1, len(self.matches))
                if not self.matches[later].bye
                and not self.matches[later].decided
                and later not in (skip or set())
            ),
            None,
        )

    # -- forecast --------------------------------------------------------------

    def _rates_now(self) -> list[float]:
        """The average or the marks per round of every player: in the
        tournament, else from the profile at its start, else the default."""
        count = len(self.players)
        scored, darts = [0] * count, [0] * count
        for match in self.matches:
            if not match.played:
                continue
            for side, player in enumerate(match.players):
                assert player is not None
                scored[player] += self._scored(match)[side]
                darts[player] += match.darts[side]
        default = DEFAULT_RATES[self._statistic]
        return [
            measured or profile or default
            for measured, profile in zip(
                self._averages(scored, darts), self.rates, strict=True
            )
        ]

    def _visit_seconds(self) -> float:
        """How long a visit takes: as the matches played so far without a break
        took them, once they had enough of them, else the default."""
        seconds, visits = 0.0, 0.0
        for match in self.matches:
            begun, ended = _moment(match.started), _moment(match.ended)
            if not (match.played and begun and ended and ended > begun):
                continue
            taken, thrown = (ended - begun).total_seconds(), sum(match.darts) / 3
            if taken <= thrown * BREAK_SECONDS:
                seconds += taken
                visits += thrown
        return seconds / visits if visits >= TIMED_VISITS else VISIT_SECONDS

    def _length(self, index: int, rates: list[float], visit: float) -> timedelta:
        """How long a match takes: a leg ends once the faster of its players
        has thrown their score down or closed the board, with as many visits of
        the other one, times the legs and sets a match takes on average. A
        player not known yet throws the mean of all players."""
        match = self.matches[index]
        mean = sum(rates) / len(rates)
        visits = []
        for player in match.players:
            rate = mean if player is None else rates[player]
            if self.game in CRICKET_GAMES:
                visits.append(CRICKET_MARKS / rate)
            else:
                start = (player is not None and self.starts[player]) or int(self.game)
                visits.append(start / rate + CHECKOUT_VISITS)
        if self.draws_in(match):
            # The best of an even number of legs: all of them at most.
            legs = (self.legs_to_win + self.best_of) / 2
        else:
            legs = _expected(self.legs_to_win) * _expected(self.sets_to_win)
        return timedelta(seconds=legs * 2 * min(visits) * visit)

    def ends_at(self, summary: int, pause: int) -> str | None:
        """When the tournament is expected to end: every match still to play
        on the board that is free first, with the summary and the pause between
        two matches, each as long as the players' averages and the pace of the
        tournament make it. Only stored times go in, so the forecast changes
        with the tournament, not with the clock."""
        start = _moment(self.started)
        if start is None or self.status == FINISHED:
            return None
        gap = timedelta(seconds=summary + pause)
        rates, visit = self._rates_now(), self._visit_seconds()
        ends: list[datetime] = []
        free: list[datetime] = []
        for number, seat in enumerate(self.seats):
            if seat.gone:
                continue
            if seat.match is not None:
                begun = _moment(self.matches[seat.match].started) or start
                ends.append(begun + self._length(seat.match, rates, visit))
                free.append(ends[-1] + gap)
                continue
            last = self.last_played(number if self.several else None)
            ended = None if last is None else _moment(self.matches[last].ended)
            ends.append(ended or start)
            free.append(start if ended is None else ended + gap)
        taken = {seat.match for seat in self.seats}
        for index, match in enumerate(self.matches):
            if match.bye or match.decided or index in taken:
                continue
            board = free.index(min(free))
            ends[board] = free[board] + self._length(index, rates, visit)
            free[board] = ends[board] + gap
        return max(ends).isoformat()

    def bracket(self, losers: bool = False) -> list[dict[str, Any]]:
        """The rounds of the bracket with their matches, byes included; the
        match for third place comes after the final. A double elimination has
        the winners' bracket with the grand final, and the losers' bracket on
        its own; the second grand final shows once it is played."""
        stages: list[str] = []
        for match in self.matches:
            if match.group is None and match.stage not in stages:
                stages.append(match.stage)
        if THIRD_PLACE in stages:
            stages = [*(stage for stage in stages if stage != THIRD_PLACE), THIRD_PLACE]
        rounds: list[dict[str, Any]] = []
        numbers = self.numbers()
        for stage in stages:
            if stage.startswith("losers_") != losers:
                continue
            indexes = sorted(
                (
                    index
                    for index, match in enumerate(self.matches)
                    if match.stage == stage
                    and not (stage == GRAND_FINAL_RESET and match.bye)
                ),
                key=lambda index: self.matches[index].slot,
            )
            if indexes:
                rounds.append(
                    {
                        "stage": stage,
                        "round": self.matches[indexes[0]].round,
                        "matches": [self.match(index, numbers) for index in indexes],
                    }
                )
        return rounds

    def views(self) -> dict[str, Any]:
        """The table of a round robin, the bracket of the other formats, the
        losers' bracket of a double elimination and the tables of the groups."""
        if self.format == ROUND_ROBIN:
            return {"standings": self.standings()}
        views: dict[str, Any] = {"bracket": self.bracket()}
        if self.format == DOUBLE_KNOCKOUT:
            views["losers_bracket"] = self.bracket(losers=True)
        if self.groups:
            views |= {"groups": self.tables(), "advance": self.advance}
        return views

    def stored(self) -> dict[str, Any]:
        return {
            "format": self.format,
            "game": self.game,
            "players": list(self.players),
            "starts": list(self.starts),
            "legs_to_win": self.legs_to_win,
            "sets_to_win": self.sets_to_win,
            "best_of": self.best_of,
            **dict(zip(POINTS, self.points, strict=True)),
            "rules": dict(self.rules),
            "third_place": self.third_place,
            "groups": len(self.groups),
            "advance": self.advance,
            "seed": self.seed,
            "started": self.started,
            "ended": self.ended,
            "status": self.status,
            "rates": list(self.rates),
            "seeds": list(self.seeds),
            "withdrawals": [asdict(item) for item in self.withdrawals],
            "matches": [
                {
                    key: value
                    for key, value in asdict(match).items()
                    if key not in ROUTES
                }
                for match in self.matches
            ],
            # The boards of a tournament on several boards.
            **(
                {"seats": [asdict(seat) for seat in self.seats]} if self.several else {}
            ),
        }

    @staticmethod
    def _boards(saved: object) -> list[tuple[str, str]] | None:
        """The keys and names of the stored boards of a tournament on several
        boards; None for one board, or for boards that make no sense."""
        if not isinstance(saved, list) or not MIN_BOARDS <= len(saved) <= MAX_BOARDS:
            return None
        if not all(
            isinstance(seat, dict)
            and isinstance(seat.get("key"), str)
            and isinstance(seat.get("name"), str)
            for seat in saved
        ):
            return None
        keys = {seat["key"] for seat in saved}
        if len(keys) < len(saved):
            return None
        return [(seat["key"], seat["name"]) for seat in saved]

    @staticmethod
    def _seeds(saved: object, count: int) -> list[int] | None:
        """The stored seeds of this many players; None for those that make no sense,
        and for a store from before version 2.12, which had none."""
        if (
            isinstance(saved, list)
            and len(saved) == count
            and all(type(seed) is int and 0 <= seed < BRACKET_PLACES for seed in saved)
            and len(set(saved)) == count
        ):
            return list(saved)
        return None

    @classmethod
    def restored(cls, saved: object) -> Tournament | None:
        """The stored tournament; the draw is made again and the stored results
        are replayed onto it as far as they fit."""
        if not isinstance(saved, dict):
            return None
        players = saved.get("players")
        if not (
            saved.get("format") in FORMATS
            and saved.get("game") in TOURNAMENT_GAMES
            and isinstance(players, list)
            and ENTRANTS[saved["format"]][0]
            <= len(players)
            <= ENTRANTS[saved["format"]][1]
            and all(isinstance(name, str) and _name(name) for name in players)
        ):
            return None
        groups, advance = saved.get("groups"), saved.get("advance")
        if saved["format"] != GROUPS_KNOCKOUT:
            groups, advance = 0, DEFAULT_ADVANCE
        elif not (
            type(groups) is int
            and type(advance) is int
            and fits_groups(len(players), groups, advance)
        ):
            return None
        rules = saved.get("rules")
        rules = rules if isinstance(rules, dict) else {}
        starts = saved.get("starts")
        seed = saved.get("seed")
        rates = saved.get("rates")
        seeds = cls._seeds(saved.get("seeds"), len(players))
        boards = cls._boards(saved.get("seats"))
        tournament = cls(
            format=saved["format"],
            game=saved["game"],
            players=[_name(name) for name in players],
            legs=bounded_count(saved.get("legs_to_win"), 1, MAX_LEGS, 1),
            sets=bounded_count(saved.get("sets_to_win"), 1, MAX_SETS, 1),
            rules={
                rule: _flag(rules.get(rule), rule == "double_out") for rule in RULES
            },
            starts=starts if isinstance(starts, list) else None,
            third_place=saved.get("third_place") is True,
            groups=groups,
            advance=advance,
            seed=seed if type(seed) is int else None,
            started=saved["started"] if isinstance(saved.get("started"), str) else None,
            boards=boards,
            rates=rates if isinstance(rates, list) else None,
            best_of=bounded_count(saved.get("best_of"), MIN_BEST_OF, MAX_BEST_OF, 0),
            points=restored_points(saved),
            seeds=seeds,
        )
        # Who left comes before the results: the last one of the groups draws the
        # knockout, in which a player who left before it takes no place.
        tournament._restore_withdrawals(saved.get("withdrawals"))
        matches = saved.get("matches")
        for index, stored in enumerate(matches if isinstance(matches, list) else []):
            if not tournament._replay(index, stored):
                break
        for seat in tournament.seats:
            seat.match = None
        if tournament.upcoming() is None:
            tournament.status = FINISHED
            ended = saved.get("ended")
            tournament.ended = ended if isinstance(ended, str) else None
        elif boards is not None:
            tournament._reseat(saved["seats"])
        elif saved.get("status") == WAITING and tournament.last_played() is not None:
            tournament.status = WAITING
        else:
            tournament.seats[0].match = tournament._begun(matches)
        # A match no board plays has not begun.
        playing = {seat.match: number for number, seat in enumerate(tournament.seats)}
        for index, match in enumerate(tournament.matches):
            if not match.decided:
                match.started = match.started if index in playing else None
                match.board = playing.get(index) if tournament.several else None
        return tournament

    def _begun(self, saved: object) -> int | None:
        """The match that one board was playing, by its stored start: others may be
        open before it, see joined and returned. Without one, the first to play."""
        for index, stored in enumerate(saved if isinstance(saved, list) else []):
            if (
                index < len(self.matches)
                and self.matches[index].ready
                and isinstance(stored, dict)
                and _moment(stored.get("started")) is not None
            ):
                return index
        return self.upcoming()

    def _restore_withdrawals(self, saved: object) -> None:
        """The players who left; the stored matches have their walkovers."""
        for item in saved if isinstance(saved, list) else []:
            if not isinstance(item, dict):
                continue
            player = item.get("player")
            if (
                type(player) is int
                and 0 <= player < len(self.players)
                and player not in [other.player for other in self.withdrawals]
            ):
                left = Withdrawal(player, groups=item.get("groups") is True)
                self.withdrawals.append(left)

    def _reseat(self, saved: list[dict[str, Any]]) -> None:
        """The stored matches of the boards, where they fit, and the practice
        settings of the boards to go back to."""
        for number, (seat, stored) in enumerate(zip(self.seats, saved, strict=True)):
            index = stored.get("match")
            if (
                type(index) is int
                and 0 <= index < len(self.matches)
                and self.free_for(number, index)
            ):
                seat.match = index
            if number:
                seat.saved = valid_settings(stored.get("saved"))
                seat.gone = stored.get("gone") is True
        self.refresh()

    def _replay(self, index: int, saved: object) -> bool:
        """A stored result for the match at this place; False where it does not fit."""
        if index >= len(self.matches) or not isinstance(saved, dict):
            return False
        match = self.matches[index]
        if match.bye:
            return True
        if match.ready and saved.get("players") == match.players[::-1]:
            # Drawn before a player came late: who throws first stays.
            match.players.reverse()
        winner, ended = saved.get("winner"), saved.get("ended")
        # Up to version 2.7, no match ended in a draw.
        draw = winner is None and saved.get("draw") is True
        if winner is None and not draw:
            self._timed(match, saved)
            return True
        if (
            not match.ready
            or saved.get("players") != match.players
            or (winner not in match.players and not draw)
            or (draw and not self.draws_in(match))
            or not isinstance(ended, str)
            or parse_moment(ended) is None
        ):
            return False
        for key in ("legs", "sets", "points", "marks", "darts"):
            values = saved.get(key)
            if (
                isinstance(values, list)
                and len(values) == 2
                and all(type(value) is int and value >= 0 for value in values)
            ):
                setattr(match, key, list(values))
        match.winner, match.draw, match.ended = winner, draw, ended
        # Up to version 2.9, every match was played.
        match.walkover = saved.get("walkover") is True and not draw
        if match.walkover:
            # A draw begins its first match: here nobody threw, unless the store says so.
            match.started = None
        self._timed(match, saved)
        self._advance(index)
        return True

    def _timed(self, match: Match, saved: dict[str, Any]) -> None:
        """When a board began the stored match, and which board."""
        if _moment(saved.get("started")) is not None:
            match.started = saved["started"]
        board = saved.get("board")
        if self.several and type(board) is int and 0 <= board < len(self.seats):
            match.board = board


@dataclass
class TournamentCheckpoint:
    """A tournament and the practice settings from before it, see
    TournamentDirector.checkpoint."""

    tournament: Tournament | None
    saved: dict[str, Any] | None


def points_of(
    options: dict[str, Any],
) -> tuple[int | None, int | None, int | None]:
    """The points of a win, a draw and a loss that options give, None for the
    setup's."""
    win, draw, loss = (options.get(key) for key in POINTS)
    return win, draw, loss


class TournamentDirector:
    """The setup of the next tournament and the tournament being played.

    It sets the practice game up for every match and takes the result when the
    match is booked. Between two matches, the practice game holds the result:
    darts thrown meanwhile start no new match. The settings of the practice
    game from before the tournament go back to it when the tournament ends.

    A tournament on several boards knows its boards by their key: the director
    takes the practice game of the board a key names, and None for its own,
    the first board of the tournament.
    """

    def __init__(self) -> None:
        self.setup = TournamentSetup()
        self.tournament: Tournament | None = None
        # The practice settings from before the tournament being played.
        self.saved: dict[str, Any] | None = None

    @property
    def waiting(self) -> bool:
        """The board of the director waits for its next match."""
        return self.waiting_at()

    def waiting_at(self, board: str | None = None) -> bool:
        tournament = self.tournament
        return (
            tournament is not None
            and tournament.status != FINISHED
            and tournament.seats[self._seat(board)].match is None
        )

    @property
    def running(self) -> bool:
        """A tournament is being played, or waits for its next match."""
        return self.tournament is not None and self.tournament.status != FINISHED

    def _seat(self, board: str | None) -> int:
        """The place of a board among the boards of the tournament: 0 for the
        board of the director, else the board of this key."""
        tournament = self.tournament
        if board is None or tournament is None:
            return 0
        return next(
            number for number, seat in enumerate(tournament.seats) if seat.key == board
        )

    def entrants(self) -> list[str]:
        """The names of the players of the tournament being played."""
        tournament = self.tournament
        if not self.running or tournament is None:
            return []
        return list(tournament.players)

    def guests(self) -> list[str]:
        """The keys of the other boards of the tournament being played."""
        tournament = self.tournament
        if not self.running or tournament is None:
            return []
        return [seat.key for seat in tournament.seats[1:]]

    def name(self) -> str:
        """The name of the first board of the tournament."""
        return self.tournament.seats[0].name if self.tournament else ""

    def configure(self, **values: Any) -> None:
        """Settings of the next tournament; None leaves one as it is."""
        for key, value in values.items():
            if value is not None:
                setattr(self.setup, key, value)

    # -- the tournament ------------------------------------------------------------

    def lineup(
        self,
        *,
        players: list[str] | None = None,
        start_scores: list[int] | None = None,
        groups: int | None = None,
        advance: int | None = None,
        chosen: str | None = None,
        points: tuple[int | None, int | None, int | None] = (None, None, None),
    ) -> tuple[list[tuple[str, int]], int, int, int]:
        """Check the players of a new tournament, as start takes them, without
        touching the one being played: the entrants with their start scores,
        the groups and qualifiers asked for, and the number of groups drawn;
        and the points of a win, a draw and a loss. Unset values come from the
        setup."""
        win, draw, loss = (
            own if given is None else given
            for given, own in zip(points, self.setup.points, strict=True)
        )
        if not valid_points(win, draw, loss):
            raise ActionRefused(
                "tournament_points", win=str(win), draw=str(draw), loss=str(loss)
            )
        check_names(list(players or []))
        given_starts = list(start_scores or [])
        entrants = [
            (_name(name), given_starts[index] if index < len(given_starts) else 0)
            for index, name in enumerate(
                self.setup.players if players is None else players
            )
            if name.strip()
        ]
        names = [name for name, _ in entrants]
        seen: set[str] = set()
        for name in names:
            if name.casefold() in seen:
                raise ActionRefused("duplicate_player", name=name)
            seen.add(name.casefold())
        chosen = chosen or self.setup.format
        fewest, most = ENTRANTS[chosen]
        if not fewest <= len(names) <= most:
            raise ActionRefused(
                "tournament_players",
                count=str(len(names)),
                min=str(fewest),
                max=str(most),
            )
        groups = self.setup.groups if groups is None else groups
        advance = self.setup.advance if advance is None else advance
        drawn = groups or auto_groups(len(names))
        if chosen == GROUPS_KNOCKOUT and not fits_groups(len(names), drawn, advance):
            raise ActionRefused(
                "tournament_groups",
                count=str(len(names)),
                groups=str(drawn),
                advance=str(advance),
            )
        return entrants, groups, advance, drawn

    def start(
        self,
        practice: PracticeGame,
        now: datetime,
        *,
        players: list[str] | None = None,
        start_scores: list[int] | None = None,
        legs: int | None = None,
        sets: int | None = None,
        seed: int | None = None,
        rules: dict[str, bool | None] | None = None,
        groups: int | None = None,
        advance: int | None = None,
        boards: list[tuple[str, str]] | None = None,
        **setup: Any,
    ) -> list[tuple[str, dict[str, Any]]]:
        """Draw a tournament and set the practice game up for its first match.

        Unset values come from the setup; legs, sets and rules from the practice
        game. Start scores go with the players in their order; 0 or none plays
        the game's. A seed draws the order at random, the same order for the
        same seed. Groups with knockout make groups of about four players
        with 0 groups. Boards, the key and the name of each with this board first,
        make a tournament on several boards, which the other boards then join.
        A tournament being played has to be stopped first; the new lineup is
        checked before that, so that a refusal for a tournament being played
        means that the new one starts once it is stopped.
        """
        entrants, groups, advance, drawn = self.lineup(
            players=players,
            start_scores=start_scores,
            groups=groups,
            advance=advance,
            chosen=setup.get("format"),
            points=points_of(setup),
        )
        names = [name for name, _ in entrants]
        if self.running:
            raise ActionRefused("tournament_running")
        self.configure(players=names, groups=groups, advance=advance, **setup)
        if seed is None and self.setup.random_draw:
            seed = _RANDOM.randint(1, MAX_SEED)
        order = list(entrants)
        if seed is not None:
            random.Random(seed).shuffle(order)
        given = rules or {}
        cricket = self.setup.game in CRICKET_GAMES
        self.tournament = Tournament(
            format=self.setup.format,
            game=self.setup.game,
            players=[name for name, _ in order],
            starts=[start for _, start in order],
            legs=practice.legs_to_win if legs is None else legs,
            sets=practice.sets_to_win if sets is None else sets,
            rules={
                # A double out waiting for the next leg is the one players set.
                rule: practice.tournament_setting(rule)
                if given.get(rule) is None
                else bool(given[rule])
                for rule in RULES
            },
            third_place=self.setup.third_place,
            groups=drawn,
            advance=advance,
            seed=seed,
            started=now.isoformat(),
            boards=boards,
            rates=[practice.profiles.rate(name, cricket) for name, _ in order],
            best_of=self.setup.best_of,
            points=self.setup.points,
        )
        # The settings to go back to: those before an earlier tournament, if
        # the practice game has not gone back to them yet.
        self.saved = practice.resume or practice.settings()
        practice.resume = None
        self._play(practice, 0)
        tournament = self.tournament
        return [
            (
                "tournament_started",
                {
                    **self._about(tournament),
                    "players": list(tournament.players),
                    "start_scores": list(tournament.starts),
                    "legs_to_win": tournament.legs_to_win,
                    "sets_to_win": tournament.sets_to_win,
                    "best_of": tournament.best_of,
                    "seed": tournament.seed,
                    **(
                        {
                            "groups": len(tournament.groups),
                            "advance": tournament.advance,
                        }
                        if tournament.groups
                        else {}
                    ),
                    **(
                        {"boards": [seat.name for seat in tournament.seats]}
                        if tournament.several
                        else {}
                    ),
                },
            )
        ]

    def join(self, practice: PracticeGame, board: str, now: datetime) -> None:
        """Another board takes its place as the tournament starts: its practice
        settings wait for the end of the tournament, and it plays a match at
        once if one is ready for it."""
        tournament = self.tournament
        assert tournament is not None
        number = self._seat(board)
        tournament.seats[number].saved = practice.resume or practice.settings()
        practice.resume = None
        practice.hold = False
        index = tournament.next_for(number)
        if index is not None:
            tournament.begin(index, number, now.isoformat())
            self._play(practice, number)

    def attach(self, practice: PracticeGame, board: str) -> None:
        """A board of the tournament is back after a restart: a result it
        showed waits for its next match again."""
        tournament = self.tournament
        assert tournament is not None
        number = self._seat(board)
        tournament.seats[number].gone = False
        practice.hold = (
            tournament.seats[number].match is None
            and tournament.last_played(number) is not None
        )
        if practice.hold:
            # A player of its match may have left the tournament meanwhile.
            self._stop_given_up(practice, number)

    def _stop_given_up(self, practice: PracticeGame, number: int) -> None:
        """Stop the practice game of a board while it still plays the match that a
        player gave up by leaving the tournament."""
        tournament = self.tournament
        assert tournament is not None
        last = tournament.last_played(number if tournament.several else None)
        assert last is not None
        match = tournament.matches[last]
        if match.walkover and not practice.over and self._plays_match(practice, match):
            practice.play(0)

    def _plays_match(self, practice: PracticeGame, match: Match) -> bool:
        """Whether the practice game plays the game and the players of a match."""
        tournament = self.tournament
        assert tournament is not None
        names = [str(name) for name in tournament.names(match)]
        return (
            practice.kind == tournament.kind
            and len(practice.players) == len(names)
            and practice.names[: len(names)] == names
        )

    def vacate(self, board: str) -> None:
        """A board that left the tournament for good gives its match back, for
        another board to play."""
        tournament = self.tournament
        if board not in self.guests() or tournament is None:
            return
        seat = tournament.seats[self._seat(board)]
        seat.gone = True
        if seat.match is not None:
            match = tournament.matches[seat.match]
            match.started = match.board = None
            seat.match = None
            tournament.refresh()

    def stop(self, practice: PracticeGame) -> None:
        """End the tournament; the practice match being played goes on, and
        the practice settings from before come back after it."""
        if self.tournament is None:
            raise ActionRefused("no_tournament")
        self.tournament = None
        practice.hold = False
        self._hand_back(practice)

    def release(self, practice: PracticeGame, board: str | None = None) -> None:
        """A board after the tournament, or before it stops: the practice
        settings from before come back with its next match or change of a
        setting."""
        practice.hold = False
        if board is None:
            self._hand_back(practice)
            return
        tournament = self.tournament
        assert tournament is not None
        seat = tournament.seats[self._seat(board)]
        if seat.saved is not None:
            practice.resume, seat.saved = seat.saved, None

    def _hand_back(self, practice: PracticeGame) -> None:
        """The practice settings from before the tournament go back to the
        practice game with its next match or change of a setting."""
        if self.saved is not None:
            practice.resume, self.saved = self.saved, None

    def check(self, name: str) -> None:
        """A player of the tournament being played cannot be deleted or
        renamed."""
        key = name.strip().casefold()
        tournament = self.tournament
        if (
            self.running
            and tournament is not None
            and any(player.casefold() == key for player in tournament.players)
        ):
            raise ActionRefused("player_in_tournament", name=name.strip())

    def forget(self, name: str) -> None:
        """Take a deleted player off the setup of the next tournament; a player
        of the tournament being played cannot be deleted."""
        self.check(name)
        key = clean_name(name).casefold()
        self.setup.players = [
            player for player in self.setup.players if player.casefold() != key
        ]
        if self.saved:
            self.saved["names"] = [
                "" if slot.casefold() == key else slot for slot in self.saved["names"]
            ]

    def rename(self, name: str, new_name: str) -> None:
        """A renamed player's new name in the setup of the next tournament, in
        a finished tournament and in the player slots the practice game gets
        back after the tournament; a player renamed into one who is in the
        setup already is there once. A player of the tournament being played
        keeps the name, and so does the tournament, as does a finished one
        when the player is renamed into another of its players: two entrants
        of one name would leave its table, bracket and podium unreadable."""
        self.check(name)
        names = (name, new_name)
        keys = {player.strip().casefold() for player in names}
        players: list[str] = []
        for player in self.setup.players:
            if player.casefold() not in keys:
                players.append(player)
            elif new_name not in players:
                players.append(new_name)
        self.setup.players = players
        if (
            self.tournament is not None
            and not self.running
            and not self._merges_entrants(self.tournament, keys)
        ):
            self.tournament.players = [
                new_name if player.casefold() in keys else player
                for player in self.tournament.players
            ]
        if self.saved:
            self.saved["names"] = renamed_slots(self.saved["names"], names, new_name)

    @staticmethod
    def _merges_entrants(tournament: Tournament, keys: set[str]) -> bool:
        """Whether a rename merges two players who both played the tournament."""
        entrants = {player.casefold() for player in tournament.players}
        return len(keys) > 1 and keys <= entrants

    def next_match(
        self, practice: PracticeGame, now: datetime, board: str | None = None
    ) -> None:
        """Start the next match at a board now, or set its current one up again
        when the practice game plays something else."""
        tournament = self.tournament
        if tournament is None:
            raise ActionRefused("no_tournament")
        if tournament.status == FINISHED:
            raise ActionRefused("tournament_finished")
        number = self._seat(board)
        index = tournament.seats[number].match
        if index is not None and self.plays(practice, board):
            first, second = tournament.names(tournament.matches[index])
            raise ActionRefused(
                "tournament_match_running", first=str(first), second=str(second)
            )
        if index is None:
            index = tournament.next_for(number)
            if index is None:
                raise ActionRefused("tournament_no_match")
            tournament.begin(index, number, now.isoformat())
        self._play(practice, number)

    def _play(self, practice: PracticeGame, number: int) -> None:
        """The practice game as the match of a board wants it."""
        tournament = self.tournament
        assert tournament is not None
        index = tournament.seats[number].match
        assert index is not None
        entrants = tournament.matches[index].players
        names = self._current_names(number)
        for rule, value in tournament.rules.items():
            setattr(practice, rule, value)
        # The rules of the tournament, not an Out mode left for the next leg;
        # its matches count the outer bull 25 and have no round limit.
        practice.out_mode_next = None
        practice.bull_mode, practice.max_rounds = BULL_25_50, 0
        # Every player plays the rules of the tournament: the seats' own In and
        # Out modes wait with the other settings for the end of the tournament.
        practice.follow_game()
        for slot in range(len(practice.names)):
            practice.set_name(slot, names[slot] if slot < len(names) else "")
            entrant = entrants[slot] if slot < len(entrants) else None
            practice.set_start(
                slot, 0 if entrant is None else tournament.starts[entrant]
            )
        practice.hold = False
        # Tournaments are for the players: the bot sits them out.
        practice.bot_adapts, practice.bot_level = False, 0
        practice.set_players(len(names))
        practice.set_format(tournament.legs_to_win, tournament.sets_to_win)
        practice.draws = tournament.draws_in(tournament.matches[index])
        practice.play(tournament.kind)

    def _current_names(self, number: int) -> list[str]:
        tournament = self.tournament
        assert tournament is not None
        index = tournament.seats[number].match
        assert index is not None
        return [str(name) for name in tournament.names(tournament.matches[index])]

    def plays(self, practice: PracticeGame, board: str | None = None) -> bool:
        """Whether the practice game plays the match of a board: its game and
        players, with the format, the rules and the start scores of the
        tournament. A match whose settings were changed is another one."""
        tournament = self.tournament
        if tournament is None or tournament.status == FINISHED:
            return False
        number = self._seat(board)
        index = tournament.seats[number].match
        if index is None:
            return False
        names = self._current_names(number)
        starts = [
            0 if entrant is None else tournament.starts[entrant]
            for entrant in tournament.matches[index].players
        ]
        return (
            practice.kind == tournament.kind
            and len(practice.players) == len(names)
            and practice.names[: len(names)] == names
            and practice.starts[: len(starts)] == starts
            and practice.legs_to_win == tournament.legs_to_win
            and practice.sets_to_win == tournament.sets_to_win
            and practice.draws == tournament.draws_in(tournament.matches[index])
            and all(
                practice.setting(rule) == on for rule, on in tournament.rules.items()
            )
            and practice.plain_rules()
        )

    def booked(
        self, practice: PracticeGame, now: datetime, board: str | None = None
    ) -> list[tuple[str, dict[str, Any]]]:
        """The result of the tournament match of a board, which its practice
        game just booked."""
        tournament = self.tournament
        if tournament is None or not practice.over or not self.plays(practice, board):
            return []
        number = self._seat(board)
        seat = tournament.seats[number]
        index = seat.match
        assert index is not None
        tournament.record(index, practice, now.isoformat())
        seat.match = None
        match = tournament.matches[index]
        winner, loser = match.winner, match.loser
        following = tournament.next_for(number)
        result = {
            **self._about(tournament),
            "match": tournament.numbers()[index],
            "round": match.round,
            "stage": match.stage,
            **({} if match.group is None else {"group": GROUP_NAMES[match.group]}),
            **({"board": seat.name} if tournament.several else {}),
            "players": tournament.names(match),
            # A draw has neither.
            "winner": None if winner is None else tournament.players[winner],
            "loser": None if loser is None else tournament.players[loser],
            "draw": match.draw,
            "legs": list(match.legs),
            "sets": list(match.sets),
            "next": None
            if following is None
            else tournament.names(tournament.matches[following]),
        }
        events: list[tuple[str, dict[str, Any]]] = [
            ("tournament_match_finished", result)
        ]
        if tournament.upcoming() is not None:
            tournament.refresh()
            practice.hold = True
            return events
        self.release(practice, board)
        return [*events, self._finished(tournament, now)]

    def _finished(
        self, tournament: Tournament, now: datetime
    ) -> tuple[str, dict[str, Any]]:
        """The last match is decided: the end of the tournament, as announced."""
        tournament.status, tournament.ended = FINISHED, now.isoformat()
        champion, runner_up, third = tournament.podium()
        return (
            "tournament_finished",
            {
                **self._about(tournament),
                "winner": champion,
                "runner_up": runner_up,
                "third": third,
                "players": list(tournament.players),
            },
        )

    def withdraw(
        self, name: str, now: datetime
    ) -> tuple[list[tuple[str, dict[str, Any]]], list[str | None]]:
        """A player leaves the tournament being played, see Tournament.withdraw:
        the events it brings, and the boards whose match ended with it, for clear
        to end it there: None for the board of the director, else its key."""
        tournament = self.tournament
        if tournament is None:
            raise ActionRefused("no_tournament")
        if tournament.status == FINISHED:
            raise ActionRefused("tournament_finished")
        player = tournament.entrant(name)
        if player is None:
            raise ActionRefused("not_in_tournament", name=name.strip())
        name = tournament.players[player]
        if not tournament.remaining(player):
            raise ActionRefused("tournament_player_out", name=name)
        before = sum(match.walkover for match in tournament.matches)
        freed = tournament.withdraw(player, now.isoformat())
        events: list[tuple[str, dict[str, Any]]] = [
            (
                "tournament_player_withdrawn",
                {
                    **self._about(tournament),
                    "name": name,
                    "walkovers": sum(match.walkover for match in tournament.matches)
                    - before,
                    "withdrawn": self._withdrawn(tournament),
                },
            )
        ]
        if tournament.upcoming() is None:
            events.append(self._finished(tournament, now))
        else:
            tournament.refresh()
        return events, [
            tournament.seats[number].key if number else None for number in freed
        ]

    def admit(
        self, name: str, now: datetime, practice: PracticeGame
    ) -> list[tuple[str, dict[str, Any]]]:
        """A player who left the tournament being played comes back, or one who came
        late joins it, see Tournament.returned and Tournament.joined: the events it
        brings."""
        tournament = self.tournament
        if tournament is None:
            raise ActionRefused("no_tournament")
        if tournament.status == FINISHED:
            raise ActionRefused("tournament_finished")
        at = now.isoformat()
        player = tournament.entrant(name)
        if player is not None:
            name = tournament.players[player]
            if player not in [item.player for item in tournament.withdrawals]:
                raise ActionRefused("already_in_tournament", name=name)
            back = tournament.returned(player, at)
            if back is None:
                raise ActionRefused("tournament_went_on", name=name)
            self.tournament = back
        else:
            check_names([name])
            name = _name(name)
            if len(tournament.players) >= tournament.most:
                raise ActionRefused("tournament_full", max=str(tournament.most))
            rate = practice.profiles.rate(name, tournament.game in CRICKET_GAMES)
            late = tournament.joined(name, rate, at)
            if late is None:
                raise ActionRefused("too_late_for_tournament", name=name)
            self.tournament = late
        return [
            (
                "tournament_player_joined",
                {
                    **self._about(self.tournament),
                    "name": name,
                    "returned": player is not None,
                    "players": list(self.tournament.players),
                    "withdrawn": self._withdrawn(self.tournament),
                },
            )
        ]

    def clear(self, practice: PracticeGame, board: str | None = None) -> None:
        """The match of a board ended with a player who left: its practice game
        stops, without a result, and waits for the next match, or gets back its
        settings from before the tournament when that was the last one. Another
        game chosen meanwhile is played to its end."""
        tournament = self.tournament
        assert tournament is not None
        self._stop_given_up(practice, self._seat(board))
        if tournament.status == FINISHED:
            self.release(practice, board)
        else:
            practice.hold = True

    @staticmethod
    def _withdrawn(tournament: Tournament) -> list[str]:
        """The names of the players who left, in that order."""
        return [tournament.players[item.player] for item in tournament.withdrawals]

    @staticmethod
    def _about(tournament: Tournament) -> dict[str, Any]:
        return {
            "format": tournament.format,
            "game": tournament.kind,
            "matches": len(tournament.numbers()),
        }

    def _due_at(self, number: int) -> datetime | None:
        """When the next match of a board is due: once the summary of the last
        match of the board and of each of its players, then the pause, are
        over; at once for a board and players who have not played yet. None
        without a pause, while the board plays, and without a match it could
        take."""
        tournament = self.tournament
        if (
            tournament is None
            or tournament.status == FINISHED
            or tournament.seats[number].match is not None
        ):
            return None
        index = tournament.next_for(number)
        if index is None:
            return None
        rested = tournament.rested(index, number)
        if rested is None:
            # A tournament stored without its start: at once.
            return _moment(tournament.started) or _EPOCH
        if not self.setup.pause:
            return None
        return rested + timedelta(seconds=self.setup.summary + self.setup.pause)

    def due_at(self, board: str | None = None) -> datetime | None:
        """When the next match of a board is due; None without a pause."""
        return self._due_at(self._seat(board))

    def due(self, now: datetime, board: str | None = None) -> bool:
        return (at := self.due_at(board)) is not None and at <= now

    def due_boards(self) -> list[tuple[str | None, datetime]]:
        """The boards whose next match is due at a known time, with that time:
        None for the board of the director, else the key of the board."""
        tournament = self.tournament
        if tournament is None:
            return []
        return [
            (seat.key if number else None, at)
            for number, seat in enumerate(tournament.seats)
            if (at := self._due_at(number)) is not None
        ]

    def free(self, practice: PracticeGame, board: str | None = None) -> bool:
        """Whether the practice game of a board can make way for its next match
        by itself: it shows a result, a win or a draw, or nothing is played. A
        match of the last two players of the board started anew during the
        pause, by a change of its settings, makes way until its first dart.
        Another game chosen during the pause is played to its end first."""
        if practice.over or (practice.kind is None and practice.drill is None):
            return True
        tournament = self.tournament
        if tournament is None or not self.waiting_at(board):
            return False
        number = self._seat(board)
        last = tournament.last_played(number if tournament.several else None)
        if last is None:
            return False
        return practice.fresh and self._plays_match(practice, tournament.matches[last])

    # -- undo --------------------------------------------------------------------

    def checkpoint(self) -> TournamentCheckpoint:
        """The tournament before it takes a result, to take the result back."""
        return TournamentCheckpoint(copy.deepcopy(self.tournament), self.saved)

    def standing(self) -> dict[str, Any] | None:
        """The tournament as it stands, which tells whether anything changed since."""
        return self.tournament.stored() if self.tournament else None

    def rewind(self, checkpoint: TournamentCheckpoint) -> None:
        """Back to a checkpoint, as when the match was never decided."""
        self.tournament, self.saved = checkpoint.tournament, checkpoint.saved

    # -- storage and state ---------------------------------------------------------

    def stored(self) -> dict[str, Any]:
        return {
            "setup": asdict(self.setup),
            "tournament": self.tournament.stored() if self.tournament else None,
            "practice": dict(self.saved) if self.saved else None,
        }

    def restore(self, saved: object) -> None:
        data = saved if isinstance(saved, dict) else {}
        self.setup = TournamentSetup.restored(data.get("setup"))
        self.tournament = Tournament.restored(data.get("tournament"))
        self.saved = valid_settings(data.get("practice")) if self.running else None

    def _shown(self, number: int) -> int:
        """The match a board plays, or the one it plays next during a pause, or
        the first match still to play while it waits for another board."""
        tournament = self.tournament
        assert tournament is not None
        index = tournament.seats[number].match
        if index is None:
            index = self._waits_for(number)
        if index is None:
            index = tournament.upcoming()
        assert index is not None
        return index

    def _waits_for(self, number: int) -> int | None:
        """The match a board without one takes next: the first it can take, or
        else the first one still to play that no other board plays, its
        players possibly still open; None when the other boards play the
        rest."""
        tournament = self.tournament
        assert tournament is not None
        index = tournament.next_for(number)
        if index is None:
            taken = {seat.match for seat in tournament.seats if seat.match is not None}
            index = tournament.after(-1, taken)
        return index

    def state(self, board: str | None = None) -> str:
        """The stage a board plays, or the next one during a pause."""
        tournament = self.tournament
        if tournament is None:
            return "no_tournament"
        if tournament.status == FINISHED:
            return FINISHED
        return tournament.matches[self._shown(self._seat(board))].stage

    def snapshot(self, board: str | None = None) -> dict[str, Any]:
        """Everything a card or an automation needs to know about the
        tournament, as a board sees it: its own match first."""
        tournament = self.tournament
        if tournament is None:
            return {
                "status": None,
                "format": None,
                "game": None,
                "players": [],
                "winner": None,
                "fixtures": [],
            }
        number = self._seat(board)
        finished = tournament.status == FINISHED
        current = None if finished else tournament.seats[number].match
        upcoming = None if finished else self._shown(number)
        taken = {seat.match for seat in tournament.seats if seat.match is not None}
        if current is not None:
            # Matches of a player who came late or came back may be open before it.
            following = tournament.after(-1, taken)
        else:
            following = None if finished else self._waits_for(number)
        last = tournament.last_played(number if tournament.several else None)
        due = self._due_at(number)
        numbers = tournament.numbers()
        status = FINISHED if finished else WAITING if current is None else PLAYING
        return {
            "status": status,
            "format": tournament.format,
            "game": tournament.kind,
            "legs_to_win": tournament.legs_to_win,
            "sets_to_win": tournament.sets_to_win,
            "best_of": tournament.best_of,
            # Whether the matches of the round robin or the groups can end in a
            # draw, and the points of the tables.
            "draws": tournament.draws,
            **dict(zip(POINTS, tournament.points, strict=True)),
            **tournament.rules,
            "third_place": tournament.third_place,
            "seed": tournament.seed,
            "players": list(tournament.players),
            "withdrawn": self._withdrawn(tournament),
            # Who may still have a match to play, and so can leave.
            "active_players": [
                name
                for player, name in enumerate(tournament.players)
                if tournament.remaining(player)
            ],
            "start_scores": list(tournament.starts),
            "round": None if upcoming is None else tournament.matches[upcoming].round,
            "rounds": tournament.rounds,
            "matches_played": sum(match.played for match in tournament.matches),
            "matches_total": len(numbers),
            "current": tournament.match(current, numbers),
            "next": tournament.match(following, numbers),
            # Whether the board can start its next match now; False while it
            # waits for a match another board still plays.
            "next_ready": (
                not finished
                and current is None
                and tournament.next_for(number) is not None
            ),
            "last_result": tournament.match(last, numbers),
            "pause": self.setup.pause,
            "summary": self.setup.summary,
            "next_at": _shown(due),
            "ends_at": tournament.ends_at(self.setup.summary, self.setup.pause),
            "winner": tournament.podium()[0] if finished else None,
            "started": tournament.started,
            "ended": tournament.ended,
            **self._boards(number, numbers),
            "fixtures": [tournament.match(index, numbers) for index in numbers],
            **tournament.views(),
        }

    def _boards(self, number: int, numbers: dict[int, int]) -> dict[str, Any]:
        """The boards of a tournament on several boards, each with its match or
        when its next one is due, and the board, from 1, the snapshot is of."""
        tournament = self.tournament
        assert tournament is not None
        if not tournament.several:
            return {}
        boards = []
        for place, seat in enumerate(tournament.seats):
            if seat.gone:
                continue
            due = self._due_at(place)
            match = None if seat.match is None else tournament.matches[seat.match]
            boards.append(
                {
                    "board": place + 1,
                    "name": seat.name,
                    "match": None if seat.match is None else numbers[seat.match],
                    "players": [] if match is None else tournament.names(match),
                    "next_at": _shown(due),
                }
            )
        return {"board": number + 1, "boards": boards}
