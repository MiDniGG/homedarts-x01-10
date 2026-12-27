"""The games of the practice game, each a mode that the match is played in.

PracticeGame keeps the match frame: the players and their seats, the teams,
the bot, the bull-off, legs and sets, the tallies of the match, undo and
storage. Its mode plays the game: it follows the darts of a visit and books
it, says what the player at the board needs next, shows the game, and adds
what the game counts to the records of a leg, of a match and of its summary.
A mode keeps what only its game has: the X01 start score, the numbers Random
Cricket drew, the party game, or the training game.

GameMode itself is no game, the practice game before one is chosen; its
defaults are what a game does that leaves a part out.
"""

from __future__ import annotations

import copy
from abc import ABC, abstractmethod
from collections.abc import Iterator
from datetime import datetime
from itertools import pairwise
from typing import TYPE_CHECKING, Any

from .bot import NEAR, aim_dart, between
from .checkout import HIGHEST, checkout, setup
from .cricket import (
    BED,
    CRICKET_GAMES,
    CRICKET_NUMBERS,
    DOUBLES,
    DRAWN_GAMES,
    HIDDEN_CRICKET,
    MARKS_TO_CLOSE,
    TRIPLES,
    WILD_MOUSE,
    WILD_MOUSE_TARGETS,
    CricketVisit,
    draw_numbers,
    hidden_target,
    marks_per_round,
    next_target,
    play_visit,
    play_wild_mouse_visit,
    shown,
    valid_draw,
    wild_mouse_target,
)
from .doubles import aimed_at, hits
from .drill_match import DrillMatch
from .drills import CatchDrill, CheckoutDrill, Drill, TrebleDrill
from .facts import MARKS, Count, Fact, Leg, Worth, aim
from .form import FEW_NUMBERS, Effort
from .party import (
    Gotcha,
    Killer,
    OpenGame,
    PartyGame,
    Shanghai,
    Visit,
    inner_single,
    thrown_points,
)
from .party_bot import LATE, Goal, at_a_double, effort, ending, goal, skill_of
from .positions import SCORING_AIM, cricket_aims, x01_aims
from .scoring import (
    BULL,
    DOUBLE,
    SCORE_BEDS,
    STRAIGHT,
    UNWINNABLE_START,
    VISIT_DARTS,
    bounded_count,
    evaluate_visit,
    finishing,
    fits,
    rate,
    score,
    unwinnable_rules,
    visit_darts,
    visits_after,
)
from .scoring import average as _average
from .training import hit_key

if TYPE_CHECKING:
    from .practice import Booking, Player, PracticeGame
    from .summary import Tally

# What a game announces: events by name, each with its data.
type Events = list[tuple[str, dict[str, Any]]]

# The statistics of X01 cover the last ten legs.
STATS_LEGS = 10
STATS_KEYS = ("first9_points", "first9_darts", "at_double", "checkouts")
# The rules of a party game that are not on or off, and the game each belongs to.
PARTY_RULES = {"round_the_world_order": "round_the_world", "gotcha_target": "gotcha"}
# The settings of the practice game that a game is made with, by game: a
# change starts the game anew while it is played.
GAME_SETTINGS: dict[int | str, tuple[str, ...]] = {
    WILD_MOUSE: ("three_in_a_bed",),
    "golf": ("golf_holes",),
    "count_up": ("count_up_rounds",),
    "bermuda": ("bermuda_halve_on_miss",),
    "killer": ("last_round",),
    **{game: (rule, "last_round") for rule, game in PARTY_RULES.items()},
}
# The bot throws faster in the later rounds of a game that takes long: its pause is that
# much of the usual one, by the round.
BRISK = ((8, 1.0), (16, 0.6))


# The party games whose points are those on the board.
SUMS = ("count_up", "gotcha")

# The rows that Wild Mouse closes besides its numbers, as targets.
ROW_TARGETS = {
    DOUBLES: "any_double",
    TRIPLES: "any_treble",
    BED: "three_in_a_bed",
}

# The highest double and treble of Wild Mouse that are in none of its numbers.
OTHER_RINGS = tuple(
    {"number": min(CRICKET_NUMBERS) - 1, "multiplier": ring} for ring in (2, 3)
)


def full(darts: list[dict[str, Any]]) -> int | None:
    """The dart that fills a visit, its third one, once it has landed."""
    return VISIT_DARTS if len(darts) >= VISIT_DARTS else None


def shown_way(remaining: int, darts: int) -> tuple[str, ...]:
    """The beds the cards show in a checkout training for the darts left: the
    route, or else the setup of the next visit."""
    route = checkout(remaining, darts)
    plan = None if route else setup(remaining, darts)
    return plan.route if plan else route


class VisitRefused(ValueError):
    """A visit entered as its score that the game cannot take: the key of the
    message that says why, and what the message names."""

    def __init__(self, key: str, **placeholders: str) -> None:
        super().__init__(key)
        self.key = key
        self.placeholders = placeholders


class GameMode:
    """No game, and the base of the games: what a mode tells the match frame."""

    # The game as events and storage name it: 501, cricket or killer; 0 for
    # no game and for the training games.
    kind: int | str = 0
    # The game as the entities read it: the X01 start score, 0 in the other
    # games, and the Cricket, party or training game being played, if any.
    game = 0
    cricket: str | None = None
    party: PartyGame | None = None
    drill: str | None = None
    # The numbers Random and Hidden Cricket drew for the leg.
    drawn: tuple[int, ...] | None = None
    # A match is played: players take turns, and legs make sets.
    playing = False
    # The bot plays the game, and what its level goes by there, see form.Levels.
    bot = False
    skill = "points"
    # Whether a visit that gets the bot further lets it step back from the board again,
    # see bot.steps; in X01, only a win gets it further.
    steps_back = True
    # Four players can play the game as two teams.
    team_play = False
    # Whether a match of it can move the ratings of its players.
    rated = False

    def __init__(self, match: PracticeGame) -> None:
        self.match = match

    @property
    def settings(self) -> tuple[str, ...]:
        """The settings the game is made with: a change starts it anew."""
        return GAME_SETTINGS.get(self.kind, ())

    @property
    def pace(self) -> float:
        """How much of its usual pause the bot takes before a dart."""
        return 1.0

    @property
    def uses_out_mode(self) -> bool:
        """Whether the Out mode decides how a leg ends, so that a change of
        it waits for the next leg once darts count."""
        return False

    def start(self, index: int) -> int:
        """The score the player starts a leg from; only X01 counts down."""
        return 0

    def slots(self) -> int:
        """The marks every player keeps; only the Cricket games use them."""
        return len(CRICKET_NUMBERS)

    def new_leg(self) -> None:
        """A leg starts, once the players start it from their full score."""

    def restore(self, saved: dict[str, Any]) -> None:
        """What the game keeps of a store, once the players are back."""

    def out_mode_changed(self) -> None:
        """The Out mode of the leg changed."""

    def track(self) -> Events:
        """Follow the darts of the visit: what they announce."""
        return []

    def book(self, now: datetime) -> Events:
        """Book the visit whose darts were pulled: what it announces."""
        return []

    def count(self, ended: bool) -> Count | None:
        """What the game makes of the darts of the visit, from its start, for its facts,
        see facts.py; with `ended`, as it counts them once they are pulled. None where
        no game counts them."""
        return None

    def aimed(self, index: int) -> str | None:
        """What the dart at this index of the visit was to hit before it landed."""
        return None

    def decisive(self) -> bool:
        """Whether the next dart can win the leg for the player at the board, see
        PracticeGame.stakes: at once, or as the last dart of the last round. Asked with
        every state of the game, so it looks at the few beds that can do it, and only
        where the leg is that far."""
        return False

    def wins(self, dart: dict[str, Any]) -> bool:
        """Whether this dart would do it, where decisive() says that one can."""
        return False

    def standing(self, count: Count) -> dict[str, Any]:
        """What the tricks have to know of the game once the visit counts like this,
        besides what it counts: the parts of tricks.Seen that only some games have."""
        return {}

    def effort(self) -> Effort | None:
        """What the darts of the visit say of the player who threw them, before the
        visit is booked, see form.py. None where the bot doesn't play, and for a visit
        without darts."""
        return None

    def ending(self) -> bool:
        """Whether the end of the leg is near for somebody."""
        return False

    def at_a_double(self) -> bool:
        """Whether the next dart is thrown at a double, such as the one that finishes the
        leg."""
        return False

    def bot_goal(self) -> Goal | None:
        """Where the bot at the board aims its next dart; None once its visit is won or
        bust or it pulls its darts, and in the games that it doesn't play."""
        return None

    def passes(self) -> bool:
        """Whether a visit without darts can end, so the next player throws."""
        return False

    def score_visit(
        self, points: int, darts: int | None, at_double: int | None, checkout: bool
    ) -> list[dict[str, Any]]:
        """The darts of a visit entered as its score, which only X01 takes."""
        raise VisitRefused("visit_not_x01")

    def last_visit(self) -> bool:
        """Whether the leg is decided once the player at the board has thrown,
        as the last one of its last round."""
        return False

    def leave(self, seat: int) -> bool:
        """A player leaves the leg being played; whether the seat goes with them.
        The match keeps its seats until this is done, and then takes the seat of
        the player away or leaves it, with a player who is out of the game."""
        return True

    def turn(self, seat: int) -> int:
        """Who throws once somebody has left, where `seat` is next in the seats."""
        return seat

    def following(self) -> int:
        """Who throws once the darts on the board are pulled and the leg goes on."""
        return (self.match.current + 1) % len(self.match.players)

    def turn_details(self) -> dict[str, Any]:
        """What callers need to announce the player at the board next."""
        return {"remaining": None, "checkout": None, "setup": None}

    def visit_result(self) -> dict[str, Any]:
        """What the darts of the visit count in the game, for the events of the
        visit; nothing where its points on the board tell it all."""
        return {}

    def snapshot(self, common: dict[str, Any]) -> dict[str, Any]:
        """The game as the cards show it, with the part the frame shows."""
        return {"game": None, **common}

    def booking(self, booking: Booking, thrown: list[dict[str, Any]]) -> None:
        """Whom the visit being booked counts for, and what its darts were
        aimed at, where the game knows it."""

    def book_leg(self, rounds: int | None) -> dict[str, Any]:
        """Count what the game counts of the leg that the player at the board
        won, and return the record of the leg for the history."""
        return {"darts": self.match._sum(self.match.current, "darts")}

    def leg_entry(
        self, index: int, player: Player, rounds: int | None
    ) -> dict[str, Any]:
        """What the game adds to the player's numbers of the leg that ended,
        for the profiles."""
        return {}

    def match_entry(self, index: int, player: Player) -> dict[str, Any]:
        """What the game adds to the player's result of the match that ended,
        for the history."""
        return {}

    def summary_entry(self, index: int, player: Player, tally: Tally) -> dict[str, Any]:
        """What the game adds to the player's numbers in the match summary."""
        return {}

    def stored(self) -> dict[str, Any]:
        """What the game keeps in the store of the practice game: the numbers
        Random and Hidden Cricket drew, and the state of a party game."""
        return {
            "drawn": None if self.drawn is None else list(self.drawn),
            "party": None,
        }

    def checkpoint(self) -> dict[str, Any]:
        """What the game keeps besides the store to undo the next visit."""
        return {}

    def rewind(self, checkpoint: dict[str, Any]) -> None:
        """Back to a checkpoint, once the store of it is restored."""


def drill_booking(
    booking: Booking, training: Drill, thrown: list[dict[str, Any]]
) -> None:
    """The beds the darts of a training game were aimed at, where it knows them,
    and the score they checked out."""
    if isinstance(training, CheckoutDrill | CatchDrill):
        aims = x01_aims(training.start, thrown, DOUBLE, None, shown_way)
        if evaluate_visit(training.start, thrown, DOUBLE)[1] == "won":
            booking.checkout = training.start
    elif isinstance(training, TrebleDrill):
        aims = [SCORING_AIM] * len(thrown)
    else:
        doubles = [double for double, _ in training.double_attempts()]
        aims = [*doubles, *[None] * len(thrown)][: len(thrown)]
    booking.aims[booking.start : booking.end] = aims


class DrillMode(GameMode):
    """A training game for player 1 alone, which keeps its own score. With more
    players, it is a match, see DrillMatchMode; `alone` keeps it for player 1
    while the others have their seats, as in a training plan."""

    drill: str

    def __init__(self, match: PracticeGame, kind: str, alone: bool = False) -> None:
        super().__init__(match)
        self.drill = kind
        self.alone = alone

    @property
    def training(self) -> Drill:
        """The training game, with its results of every session."""
        return self.match.drills[self.drill]

    def new_leg(self) -> None:
        self.training.reset(len(self.match._visit))

    def track(self) -> Events:
        training = self.training
        over = training.finished
        events = training.track(self.match._visit)
        if over and not training.finished:
            # The first dart after its end started it again.
            self.match.leg_number += 1
        return events

    def count(self, ended: bool) -> Count | None:
        return None if self.training.finished else self.training.count(ended)

    def aimed(self, index: int) -> str | None:
        return self.training.aimed(index)

    def book(self, now: datetime) -> Events:
        training = self.training
        self.match._record_doubles(training.double_attempts(), 0, now)
        return training.finish_visit(now)

    def snapshot(self, common: dict[str, Any]) -> dict[str, Any]:
        """The training game with the name of player 1, who trains."""
        drill = {**self.training.snapshot(), "name": self.match._name(0)}
        return {"game": None, **common, "drill": drill}

    def booking(self, booking: Booking, thrown: list[dict[str, Any]]) -> None:
        """The visit is player 1's; most games know the bed aimed at."""
        booking.player, booking.game = 0, self.drill
        drill_booking(booking, self.training, thrown)

    def checkpoint(self) -> dict[str, Any]:
        return {"drill_on_board": self.training.on_board}

    def rewind(self, checkpoint: dict[str, Any]) -> None:
        self.training.on_board = bounded_count(
            checkpoint.get("drill_on_board"), 0, 10**6, 0
        )


class MatchMode(GameMode, ABC):
    """A game that players play as a match: X01, the Cricket games and the
    party games."""

    playing = True

    @abstractmethod
    def track(self) -> Events:
        """Follow the darts of the visit: a bust, or a won leg or match."""

    @abstractmethod
    def book(self, now: datetime) -> Events:
        """Book the visit; then the next player throws, or the leg is won."""

    @abstractmethod
    def snapshot(self, common: dict[str, Any]) -> dict[str, Any]:
        """The game as the cards show it, with the part the frame shows."""

    @abstractmethod
    def match_entry(self, index: int, player: Player) -> dict[str, Any]:
        """What the game adds to the player's result of the match that ended,
        for the history."""

    def passes(self) -> bool:
        """A visit without darts counts as one of three misses."""
        return True

    def bot_goal(self) -> Goal | None:
        snapshot = self.match.snapshot()
        if snapshot.get("bust") or snapshot["won"]:
            return None
        bed, three_in_a_bed = aim_dart(snapshot)
        return Goal(bed, easy=three_in_a_bed)

    def booking(self, booking: Booking, thrown: list[dict[str, Any]]) -> None:
        """The visit counts for the player at the board."""
        booking.player, booking.game = self.match.current, self.kind


class X01Mode(MatchMode):
    """X01: count down from the start score to 0, open and check out as the
    In and Out mode ask; a bust keeps the score of the visit start, and a
    round limit lets the lowest score win."""

    game: int
    bot = True
    steps_back = False
    team_play = True
    rated = True

    def __init__(self, match: PracticeGame, game: int) -> None:
        super().__init__(match)
        self.game = self.kind = game

    @property
    def uses_out_mode(self) -> bool:
        return True

    def start(self, index: int) -> int:
        """The player's own start score, or the game's; partners play from
        the start of the first player of their team."""
        match = self.match
        seat = index % 2 if match._teamed() else index
        # Only the first four seats have a start score of their own.
        own = match.starts[seat] if seat < len(match.starts) else 0
        if own == UNWINNABLE_START and unwinnable_rules(
            self.in_mode(index), self.out_mode(index)
        ):
            # Set while the seat was empty, or before these rules: nobody could win it.
            return self.game
        return own or self.game

    def restore(self, saved: dict[str, Any]) -> None:
        """A score above the start, or nothing left without a won match,
        starts the leg anew."""
        match = self.match
        for index, player in enumerate(match.players):
            start = self.start(index)
            # Only the winners of a finished match, and the player who won the
            # last leg of a draw, have nothing left to score.
            left = player.remaining or index in match._winners() or match.tied
            if player.remaining > start or not left:
                player.new_leg(start, self.slots())

    def in_mode(self, index: int | None = None) -> str:
        """The In mode of a seat, by default of the player at the board: the
        seat's own or the game's, see PracticeGame.mode_of."""
        match = self.match
        return match.mode_of(match.current if index is None else index, "in_mode")

    def out_mode(self, index: int | None = None) -> str:
        """The Out mode of a seat, by default of the player at the board."""
        match = self.match
        return match.mode_of(match.current if index is None else index, "out_mode")

    def rules(self, index: int) -> dict[str, Any]:
        """The X01 rules of the leg for the player in a seat, for its events:
        statistics and records count a checkout with the player's Out mode."""
        in_mode, out_mode = self.in_mode(index), self.out_mode(index)
        return {
            "double_out": out_mode == DOUBLE,
            "double_in": in_mode == DOUBLE,
            "out_mode": out_mode,
            "in_mode": in_mode,
            "bull_mode": self.match.bull_mode,
        }

    def _opening(self) -> int:
        """Darts of the visit before the dart that opens the leg with double or
        master in."""
        match = self.match
        player = match.players[match.current]
        thrown = match._scoring()
        in_mode = self.in_mode()
        if in_mode == STRAIGHT or player.opened:
            return 0
        return next(
            (index for index, dart in enumerate(thrown) if fits(dart, in_mode)),
            len(thrown),
        )

    def _evaluate(self) -> tuple[int, str | None, int]:
        """Remaining score, outcome and counted darts of the current visit."""
        match = self.match
        start = match.players[match.current].remaining
        opening = self._opening()
        remaining, outcome, darts = evaluate_visit(
            start, match._scoring()[opening:], self.out_mode(), match.bull_mode
        )
        return remaining, outcome, opening + darts

    def _preferred(self) -> tuple[str, ...]:
        """The strongest doubles of the player at the board, if routes use
        them; the bot aims at the usual routes."""
        match = self.match
        if (
            not match.personal_routes
            or self.out_mode() == STRAIGHT
            or (match.current == match.bot_seat)
        ):
            return ()
        return (
            match.profiles.preferred(match._name(match.current))
            or match.doubles.preferred()
        )

    def _route(self, remaining: int, darts: int) -> tuple[str, ...]:
        """The checkout route, over the player's strongest doubles if wanted."""
        match = self.match
        return checkout(
            remaining, darts, self.out_mode(), self._preferred(), match.bull_mode
        )

    def _setup(self, remaining: int, darts: int) -> dict[str, Any] | None:
        """Where to aim when the darts in hand cannot finish with double or
        master out."""
        match = self.match
        plan = setup(
            remaining, darts, self._preferred(), self.out_mode(), match.bull_mode
        )
        return {"route": " ".join(plan.route), "leave": plan.leave} if plan else None

    def _way(self, remaining: int, darts: int) -> tuple[str, ...]:
        """The beds the cards show for the darts left: the checkout route, or
        else the setup; empty where neither exists."""
        route = self._route(remaining, darts)
        plan = None if route else self._setup(remaining, darts)
        return tuple(plan["route"].split()) if plan else route

    def track(self) -> Events:
        match = self.match
        current = match.current
        _, outcome, darts = self._evaluate()
        if outcome == match._announced:
            return []
        match._announced = outcome
        player = match.players[current]
        if outcome == "bust":
            return [("bust", {**match._who(current), "remaining": player.remaining})]
        if outcome != "won":
            return []
        leg_darts = match._sum(current, "darts") + darts
        start = self.start(current)
        return match._won(
            current,
            {
                "darts": leg_darts,
                "average": _average(start, leg_darts),
                "checkout": player.remaining,
                "start": start,
                **self.rules(current),
            },
            {
                "average": _average(
                    match._sum(current, "match_points") + player.remaining,
                    match._sum(current, "match_darts") + darts,
                ),
            },
        )

    def count(self, ended: bool) -> Count:
        match = self.match
        remaining, outcome, darts = self._evaluate()
        left = match.players[match.current].remaining
        leg = None
        if outcome == "won":
            leg_darts = match._sum(match.current, "darts") + darts
            leg = Leg(match.current, leg_darts, "darts", left)
        return Count(
            done=darts if outcome else full(match._scoring()),
            bust=outcome == "bust",
            scored=left - remaining,
            leg=leg,
            worth=Worth(left - remaining),
        )

    def aimed(self, index: int) -> str | None:
        """The first bed of the way that the cards show for the darts left: the double
        that opens the leg, the checkout or the setup."""
        match = self.match
        player = match.players[match.current]
        opening = self._opening()
        if self.in_mode() != STRAIGHT and not player.opened and index <= opening:
            # Whichever Out mode, the cards mark the doubles until the leg is open.
            return aim("D")
        remaining, outcome, _ = evaluate_visit(
            player.remaining,
            match._scoring()[opening:index],
            self.out_mode(),
            match.bull_mode,
        )
        if outcome:
            return None
        return next(iter(self._way(remaining, VISIT_DARTS - index)), None)

    def decisive(self) -> bool:
        match = self.match
        remaining, outcome, _ = self._evaluate()
        if outcome:
            return False
        opening = self._waits_for()
        if finishing(remaining, self.out_mode(), match.bull_mode, opening):
            return True
        if match.darts_left > 1 or not self.last_visit():
            return False
        # The last dart before the round limit: the lowest score wins.
        return self._lowest(remaining, opening) < self._to_beat()

    def wins(self, dart: dict[str, Any]) -> bool:
        match = self.match
        remaining, _, _ = self._evaluate()
        thrown = [dart] if fits(dart, self._waits_for()) else []
        left, outcome, _ = evaluate_visit(
            remaining, thrown, self.out_mode(), match.bull_mode
        )
        if outcome == "won":
            return True
        if outcome == "bust":
            # The score from before the visit can be the lowest one as well.
            left = match.players[match.current].remaining
        last = match.darts_left == 1 and self.last_visit()
        return last and left < self._to_beat()

    def _waits_for(self) -> str:
        """The In mode that the next dart has to fit; straight once the leg is open."""
        match = self.match
        opened = (
            self.in_mode() == STRAIGHT
            or match.players[match.current].opened
            or self._opening() < len(match._scoring())
        )
        return STRAIGHT if opened else self.in_mode()

    def standing(self, count: Count) -> dict[str, Any]:
        match = self.match
        start = match.players[match.current].remaining
        left = start - (count.scored or 0)
        alone = len(match._side(match.current)) == len(match.players)
        return {
            "sums": True,
            "start": start,
            "left": left,
            "double_out": match.double_out,
            "ahead": None if alone else self._to_beat() - left,
        }

    def _to_beat(self) -> int:
        """The lowest score of the others, which wins once the rounds are over; alone,
        every score does."""
        match = self.match
        side = match._side(match.current)
        others = [
            player.remaining
            for index, player in enumerate(match.players)
            if index not in side
        ]
        return min(others, default=match.players[match.current].remaining + 1)

    def _lowest(self, remaining: int, opening: str) -> int:
        """The least that one dart can leave of `remaining` without a bust."""
        match = self.match
        # With double or master out, 1 left is a bust, too.
        least = 1 if self.out_mode() == STRAIGHT else 2
        scores = (
            score(dart, match.bull_mode) if fits(dart, opening) else 0
            for dart in SCORE_BEDS
        )
        return min(left for scored in scores if (left := remaining - scored) >= least)

    def score_visit(
        self, points: int, darts: int | None, at_double: int | None, checkout: bool
    ) -> list[dict[str, Any]]:
        """The darts of an X01 visit entered as its score, `points`.

        The darts are made up but for their score, and marked `total`; the last
        `at_double` of those that count were thrown at a double, by default the
        one that checks out. Without `darts`, the visit has three. A score that is
        more than the player has left, leaves 1 with double out, or is what is
        left where no double finishes it, busts; with `checkout`, the visit must
        check out instead.
        """
        match = self.match
        player = match.players[match.current]
        start = player.remaining
        count = VISIT_DARTS if darts is None else darts
        out_mode = self.out_mode()
        made = visit_darts(
            start,
            points,
            count,
            out_mode,
            opening=STRAIGHT if player.opened else self.in_mode(),
            bull_mode=match.bull_mode,
        )
        rules = (out_mode, match.bull_mode)
        # Asked for as a checkout, what is left without a finish is no bust.
        if checkout and (
            made is None or evaluate_visit(start, made, *rules)[1] != "won"
        ):
            raise VisitRefused("checkout_impossible", remaining=str(start))
        if made is None:
            raise VisitRefused(
                "visit_impossible", score=str(points), remaining=str(start)
            )
        _, outcome, counted = evaluate_visit(start, made, *rules)
        won = outcome == "won"
        if at_double is None:
            at_double = int(won)
        if out_mode != DOUBLE:
            at_double = 0
        elif at_double > count or (won and not at_double):
            raise VisitRefused("visit_at_double", darts=str(count))
        # The darts after a bust do not count, nor do their darts at a double.
        first = counted - min(at_double, counted)
        return [
            {
                **dart,
                "total": True,
                **({"at_double": True} if first <= index < counted else {}),
            }
            for index, dart in enumerate(made)
        ]

    def book(self, now: datetime) -> Events:
        match = self.match
        current = match.current
        opening = self._opening()
        remaining, outcome, darts = self._evaluate()
        player = match.players[current]
        match._record_doubles(
            self._count_visit(player, outcome, darts, opening), current, now
        )
        scored = player.remaining - remaining
        player.darts += darts
        player.points += scored
        player.match_darts += darts
        player.match_points += scored
        if self.in_mode() != STRAIGHT and opening < darts and outcome != "bust":
            player.opened = True
        match.profiles.visit(match._name(current), scored, now)
        match.tallies[current].visit(scored)
        player.high_visit(scored)
        events: Events = []
        if outcome == "won":
            match._book_leg(now)
        else:
            player.remaining = remaining
            self._share(current)
            match.current = (current + 1) % len(match.players)
            match.leg_visits += 1
            events.extend(self._round_limit(now))
        if not match.over:
            # Also when playing alone: the next visit is up, for callers.
            events.append(match._turn())
        return events

    def _share(self, index: int) -> None:
        """Partners keep one score: the remaining score and the opening double."""
        match = self.match
        player = match.players[index]
        for other in match._side(index):
            partner = match.players[other]
            partner.remaining, partner.opened = player.remaining, player.opened

    def _count_visit(
        self, player: Player, outcome: str | None, darts: int, opening: int = 0
    ) -> list[tuple[str, bool]]:
        """First nine darts and darts at a double of the visit being booked.

        With double in, darts before the opening double score nothing. Returns
        every dart thrown at the double that finishes, and whether it hit.
        """
        attempts: list[tuple[str, bool]] = []
        for dart, points, aimed, double in self._at_doubles(player, darts, opening):
            if aimed:
                player.at_double += 1
            if double:
                attempts.append((double, hits(dart, double)))
            if player.first9_darts < 9:
                player.first9_darts += 1
                # A bust visit scores nothing, not even its early darts.
                player.first9_points += 0 if outcome == "bust" else points
        return attempts

    def _at_doubles(
        self, player: Player, darts: int, opening: int
    ) -> Iterator[tuple[dict[str, Any], int, bool, str | None]]:
        """The darts of the visit that count, each with its points, whether it was
        thrown at a double, and at which, if anybody knows."""
        match = self.match
        running = player.remaining
        double_out = self.out_mode() == DOUBLE
        for index, dart in enumerate(match._thrown()[:darts]):
            points = score(dart, match.bull_mode) if index >= opening else 0
            counts = double_out and index >= opening
            if dart.get("total"):
                # A visit entered as its score says itself which darts were
                # thrown at a double, though not at which.
                double, aimed = None, counts and dart.get("at_double") is True
            else:
                # A dart is thrown at a double when that double alone finishes.
                double = aimed_at(running) if counts else None
                aimed = double is not None
            yield dart, points, aimed, double
            running -= points

    def effort(self) -> Effort | None:
        match = self.match
        if not match._scoring():
            return None
        player = match.players[match.current]
        opening = self._opening()
        remaining, outcome, darts = self._evaluate()
        tries = sum(aimed for *_, aimed, _ in self._at_doubles(player, darts, opening))
        return Effort(
            # Before the leg is open, a visit goes for a double, and one that busts was
            # about to finish.
            points=None
            if opening or outcome == "bust"
            else player.remaining - remaining,
            left=player.remaining,
            tries=tries,
            hits=int(tries > 0 and outcome == "won"),
            # Close to the finish, or a player who hits nothing at all.
            nowhere=player.remaining <= NEAR
            or (match.current != match.bot_seat and remaining == player.remaining),
        )

    def ending(self) -> bool:
        return min(player.remaining for player in self.match.players) <= HIGHEST[DOUBLE]

    def at_a_double(self) -> bool:
        remaining, _, _ = self._evaluate()
        return self.match.double_out and aimed_at(remaining) is not None

    def _book_stats(self, checked_out: bool = True) -> None:
        """One record per leg for everybody at the board, then a fresh count.

        The bot's darts count for nobody, nor does a leg it checked out, nor a
        leg the round limit decided.
        """
        match = self.match
        seat = match.bot_seat
        players = [item for index, item in enumerate(match.players) if index != seat]
        match.leg_stats.insert(
            0,
            {
                "first9_points": sum(player.first9_points for player in players),
                "first9_darts": sum(player.first9_darts for player in players),
                "at_double": sum(player.at_double for player in players),
                "checkouts": int(
                    checked_out and self.out_mode() == DOUBLE and match.current != seat
                ),
            },
        )
        del match.leg_stats[STATS_LEGS:]
        for player in match.players:
            player.first9_points, player.first9_darts, player.at_double = 0, 0, 0

    def _round_winner(self) -> int | None:
        """The seat that wins the leg on its round limit: once its last round
        is complete, the one side with the lowest score, its first player.
        After a tie, the leg goes on round by round until one side alone has
        the lowest score, or checks out."""
        match = self.match
        players = len(match.players)
        if not match.max_rounds or match.leg_visits < match.max_rounds * players:
            return None
        if match.leg_visits % players:
            return None
        lowest = min(player.remaining for player in match.players)
        seats = [
            index
            for index, player in enumerate(match.players)
            if player.remaining == lowest
        ]
        sides = {tuple(match._side(index)) for index in seats}
        return seats[0] if len(sides) == 1 else None

    def _round_limit(self, now: datetime) -> Events:
        """The leg, and maybe the match, that the round limit decides once the
        visit that completes a round is booked: announced then, with what the
        winner had left, as no dart checks it out."""
        match = self.match
        winner = self._round_winner()
        if winner is None:
            return []
        match.current = winner
        player = match.players[winner]
        darts = match._sum(winner, "darts")
        rounds = match.round - 1
        events = match._won(
            winner,
            {
                "darts": darts,
                "average": _average(match._sum(winner, "points"), darts),
                "checkout": None,
                "remaining": player.remaining,
                "rounds": rounds,
                "start": self.start(winner),
                **self.rules(winner),
            },
            {
                "average": _average(
                    match._sum(winner, "match_points"),
                    match._sum(winner, "match_darts"),
                ),
                "rounds": rounds,
            },
        )
        match._book_leg(now, rounds=rounds)
        return events

    def last_visit(self) -> bool:
        match = self.match
        players = len(match.players)
        visits = match.leg_visits + 1
        return bool(
            match.max_rounds
            and visits >= match.max_rounds * players
            and visits % players == 0
        )

    def leave(self, seat: int) -> bool:
        match = self.match
        match.leg_visits = visits_after(
            match.leg_visits, seat, match.starter, len(match.players)
        )
        return True

    def turn_details(self) -> dict[str, Any]:
        """The score left, and once the leg is open the checkout route, or
        where to aim when none is in reach."""
        match = self.match
        up = match.players[match.current]
        if not (up.opened or self.in_mode() == STRAIGHT):
            return {**super().turn_details(), "remaining": up.remaining}
        route = self._route(up.remaining, 3)
        return {
            "remaining": up.remaining,
            "checkout": " ".join(route) or None,
            "setup": None if route else self._setup(up.remaining, 3),
        }

    def visit_result(self) -> dict[str, Any]:
        """The points that come off the score: none for a bust and for the darts
        before the opening double; and whether the visit busts or wins the leg."""
        match = self.match
        remaining, outcome, _ = self._evaluate()
        scored = match.players[match.current].remaining - remaining
        return {"scored": scored, **({outcome: True} if outcome else {})}

    def snapshot(self, common: dict[str, Any]) -> dict[str, Any]:
        match = self.match
        remaining, outcome, darts = self._evaluate()
        thrown = len(match._scoring())
        player = match.players[match.current]
        side = match._side(match.current)
        # A bust takes an opening double of the visit back.
        opened = (
            self.in_mode() == STRAIGHT
            or player.opened
            or (self._opening() < thrown and outcome != "bust")
        )
        if outcome == "won" or match.over or not opened or match.bulling:
            # No route: a won leg, a double to open with, or the bull-off.
            left = 0
        elif outcome == "bust" or thrown >= 3:
            # The visit is over; the next one starts with three darts.
            left = 3
        else:
            left = 3 - thrown
        route = self._route(remaining, left) if left else ()
        scored = player.remaining - remaining
        leg_darts = match._sum(match.current, "darts") + darts
        winner = match.current if outcome == "won" else None
        return {
            "game": self.game,
            **common,
            "result": match.result(winner),
            "next_player": match.following(winner),
            "player": match.current + 1,
            "name": match._name(match.current),
            "winner": None if match.winner is None else match.winner + 1,
            "remaining": remaining,
            # What the player had before the visit, for its score entered on the cards.
            "visit_from": player.remaining,
            "checkout": " ".join(route) or None,
            "setup": self._setup(remaining, left) if left and not route else None,
            "bust": outcome == "bust",
            "won": outcome == "won",
            "visit": [hit_key(dart) for dart in match._scoring()],
            "darts": leg_darts,
            "average": _average(
                match._sum(match.current, "points") + scored, leg_darts
            ),
            "opened": opened,
            "start": self.start(match.current),
            "round": match.round,
            "scores": [
                {
                    "player": index + 1,
                    "name": match._name(index),
                    "remaining": remaining if index in side else item.remaining,
                    "opened": opened
                    if index in side
                    else item.opened or self.in_mode(index) == STRAIGHT,
                    "start": self.start(index),
                    # The player's own In and Out mode, or the game's.
                    "in_mode": self.in_mode(index),
                    "out_mode": self.out_mode(index),
                    "legs": item.legs,
                    "sets": item.sets,
                    "match_legs": item.match_legs,
                    "average": _average(
                        item.match_points + (scored if index == match.current else 0),
                        item.match_darts + (darts if index == match.current else 0),
                    ),
                    "key": match.key(index),
                    **match._seat(index),
                }
                for index, item in enumerate(match.players)
            ],
        }

    def book_leg(self, rounds: int | None) -> dict[str, Any]:
        """The statistics count the leg; its record has the average and the
        checkout, or the rounds after which the round limit decided it."""
        match = self.match
        self._book_stats(checked_out=not rounds)
        record = super().book_leg(rounds)
        darts = record["darts"]
        start = self.start(match.current)
        return {
            **record,
            "average": _average(match._sum(match.current, "points"), darts)
            if rounds
            else _average(start, darts),
            "checkout": None if rounds else match.players[match.current].remaining,
            "start": start,
            "double_out": self.out_mode() == DOUBLE,
            "double_in": self.in_mode() == DOUBLE,
            **({"rounds": rounds} if rounds else {}),
        }

    def leg_entry(
        self, index: int, player: Player, rounds: int | None
    ) -> dict[str, Any]:
        """The points, first nine darts and darts at a double of the leg, its
        rules and start, and the checkout of the player who threw it; a leg
        the round limit decided was not checked out."""
        match = self.match
        return {
            "points": player.points,
            "first9_points": player.first9_points,
            "first9_darts": player.first9_darts,
            "at_double": player.at_double,
            "double_out": self.out_mode(index) == DOUBLE,
            "double_in": self.in_mode(index) == DOUBLE,
            "start": self.start(index),
            "checkout": player.remaining
            if index == match.current and not rounds
            else 0,
        }

    def match_entry(self, index: int, player: Player) -> dict[str, Any]:
        return {"average": _average(player.match_points, player.match_darts)}

    def summary_entry(self, index: int, player: Player, tally: Tally) -> dict[str, Any]:
        """The averages, checkouts, high visits and best leg of the match."""
        return {
            "average": _average(player.match_points, player.match_darts),
            "first_9_average": _average(tally.first9_points, tally.first9_darts),
            "checkouts": tally.checkouts,
            "darts_at_double": tally.at_double,
            "checkout_rate": rate(tally.checkouts, tally.at_double),
            "highest_checkout": tally.highest_checkout or None,
            "scores_100": tally.scores_100,
            "scores_140": tally.scores_140,
            "scores_180": tally.scores_180,
            "best_leg": tally.best_leg or None,
        }

    def booking(self, booking: Booking, thrown: list[dict[str, Any]]) -> None:
        """What the darts were aimed at along the route or the setup that the
        cards show, and what they scored."""
        super().booking(booking, thrown)
        match = self.match
        player = match.players[match.current]
        opening = (
            None if player.opened or self.in_mode() == STRAIGHT else self._opening()
        )
        aims = x01_aims(
            player.remaining,
            thrown,
            self.out_mode(),
            opening,
            self._way,
            match.bull_mode,
        )
        booking.aims[booking.start : booking.end] = aims
        booking.scored = player.remaining - self._evaluate()[0]
        # A leg that is still to be opened with a double is no scoring yet.
        booking.remaining = player.remaining if opening is None else None


class CricketMode(MatchMode):
    """The Cricket games: close the numbers with three marks each and score on
    those the others left open. Cut-Throat gives the points to the others,
    Tactics plays 10 to 20 as well, Wild Mouse closes doubles, triples, a bed
    and the bull besides, and Random and Hidden Cricket draw their numbers for
    every leg."""

    cricket: str
    bot = True
    skill = "marks"
    team_play = True
    rated = True

    def __init__(self, match: PracticeGame, kind: str) -> None:
        super().__init__(match)
        self.cricket = self.kind = kind
        # The numbers Random and Hidden Cricket drew for the leg, kept with the
        # game, so that an undone visit and a restart keep them.
        self.drawn = CRICKET_NUMBERS if kind in DRAWN_GAMES else None

    def numbers(self) -> tuple[int, ...]:
        """The numbers of the game: 20 to 15 and the bull, Tactics', or those
        Random and Hidden Cricket drew for the leg."""
        return CRICKET_GAMES[self.cricket] if self.drawn is None else self.drawn

    def targets(self) -> tuple[str, ...]:
        """What Wild Mouse closes besides the numbers; the others close nothing more."""
        if self.cricket != WILD_MOUSE:
            return ()
        if self.match.three_in_a_bed:
            return WILD_MOUSE_TARGETS
        return tuple(target for target in WILD_MOUSE_TARGETS if target != BED)

    def slots(self) -> int:
        """One mark per number and Wild Mouse target."""
        return len(self.numbers()) + len(self.targets())

    def draw(self) -> None:
        """New numbers for a leg of Random or Hidden Cricket, drawn without
        cryptographic randomness, which games need not."""
        hidden = self.cricket == HIDDEN_CRICKET
        self.drawn = draw_numbers(self.match.rng, hidden=hidden)

    def new_leg(self) -> None:
        if self.drawn is not None:
            self.draw()

    def restore(self, saved: dict[str, Any]) -> None:
        """A leg of Random or Hidden Cricket keeps the numbers it drew."""
        if self.drawn is None:
            return
        drawn = saved.get("drawn")
        if valid_draw(drawn):
            self.drawn = tuple(drawn)
            return
        # Marks of numbers that were not drawn, from a store without its
        # draw, start the leg again with new numbers.
        for player in self.match.players:
            player.new_leg(0, self.slots())
        self.draw()

    def _opponents(self) -> list[int]:
        match = self.match
        side = match._side(match.current)
        return [index for index in range(len(match.players)) if index not in side]

    def _play(
        self, darts: int = VISIT_DARTS, following: dict[str, Any] | None = None
    ) -> CricketVisit:
        """What the darts of the visit do, or the first ones of them, without booking
        them; with `following`, also one that could land next."""
        match = self.match
        player = match.players[match.current]
        thrown = match._scoring()[:darts]
        if following is not None:
            thrown = [*thrown, following]
        opponents = [match.players[index] for index in self._opponents()]
        if self.cricket == WILD_MOUSE:
            return play_wild_mouse_visit(
                player.marks,
                player.points,
                thrown,
                [item.marks for item in opponents],
                [item.points for item in opponents],
                self.numbers(),
                self.targets(),
            )
        return play_visit(
            player.marks,
            player.points,
            thrown,
            [item.marks for item in opponents],
            [item.points for item in opponents],
            self.numbers(),
            self.cricket == "cut_throat",
        )

    def _winner(self, visit: CricketVisit) -> int | None:
        """The seat the darts of the visit make the winner of the leg: the
        player at the board, or in Cut-Throat another player whom the points
        they gave left with everything closed and the fewest points."""
        if visit.won:
            return self.match.current
        if visit.other_won is not None:
            return self._opponents()[visit.other_won]
        return None

    def count(self, ended: bool) -> Count:
        match = self.match
        visit = self._play()
        winner = self._winner(visit)
        leg = None
        if winner is not None:
            # The darts of the visit count for the player who threw them.
            own = visit.darts if winner == match.current else 0
            leg = Leg(winner, match._sum(winner, "darts") + own, "darts")
        return Count(
            done=visit.darts if leg else full(match._scoring()),
            marks=visit.counted,
            effects=tuple(self._effects(visit.darts)),
            leg=leg,
            worth=Worth(visit.counted, MARKS),
            each=tuple(self._each()),
        )

    def _each(self) -> Iterator[Worth]:
        """The marks that each dart of the visit closes a number with or scores."""
        darts = range(len(self.match._scoring()) + 1)
        sums = [self._play(at).counted for at in darts]
        for before, after in pairwise(sums):
            yield Worth(after - before, MARKS)

    def _effects(self, darts: int) -> Iterator[Fact]:
        """The numbers that the darts of the visit close, and those of Hidden Cricket
        that they show."""
        match = self.match
        numbers = self.numbers()
        others = [match.players[index].marks for index in self._opponents()]
        marks = match.players[match.current].marks
        for at in range(1, darts + 1):
            before, marks = marks, self._play(at).marks
            for row, (had, has) in enumerate(zip(before, marks, strict=True)):
                told = {"row": row, "target": self._row_target(row)}
                if (
                    self.cricket == HIDDEN_CRICKET
                    and numbers[row] != BULL
                    and has > had
                    and not (had or any(other[row] for other in others))
                ):
                    yield Fact("number_shown", told, at)
                if had < MARKS_TO_CLOSE <= has:
                    dead = all(other[row] >= MARKS_TO_CLOSE for other in others)
                    yield Fact("number_closed", {**told, "dead": dead}, at)

    def effort(self) -> Effort | None:
        match = self.match
        thrown = match._scoring()
        if not thrown:
            return None
        before, visit, numbers = (
            match.players[match.current].marks,
            self._play(),
            self.numbers(),
        )
        # Whether the player still had a number to aim at: the bull is another matter,
        # and so are doubles, triples and a bed.
        aims = any(
            number != BULL and mark < MARKS_TO_CLOSE
            for number, mark in zip(numbers, before, strict=False)
        )
        marks = sum(
            dart["multiplier"]
            for dart in thrown
            if dart["number"] in numbers and dart["number"] != BULL
        )
        closed = sum(visit.marks) > sum(before)
        done = all(mark >= MARKS_TO_CLOSE for mark in visit.marks)
        return Effort(
            marks=marks if aims else None,
            close=len(numbers) > FEW_NUMBERS,
            nowhere=not closed and not (done and visit.counted),
        )

    def ending(self) -> bool:
        """Somebody has closed two of three numbers."""
        return any(
            3 * sum(mark >= MARKS_TO_CLOSE for mark in player.marks)
            >= 2 * len(player.marks)
            for player in self.match.players
        )

    def decisive(self) -> bool:
        """A dart closes one row, and the third one in the same bed that row besides:
        with more of them open, no dart wins the leg."""
        visit = self._play()
        if self._winner(visit) is not None:
            return False
        still_open = sum(mark < MARKS_TO_CLOSE for mark in visit.marks)
        if still_open > 1 + (BED in self.targets() and self.match.darts_left == 1):
            return False
        numbers = self.numbers()
        beds = [dart for dart in SCORE_BEDS if dart["number"] in numbers]
        if self.cricket == WILD_MOUSE:
            # Every other double and every other treble marks the same row, so the
            # highest ones are enough. And a third dart in any bed can score all three.
            beds += [*OTHER_RINGS, *self.match._scoring()[-1:]]
        return any(self.wins(dart) for dart in beds)

    def wins(self, dart: dict[str, Any]) -> bool:
        return self._play(following=dart).won

    def _row_target(self, row: int) -> str:
        """A row of the chalkboard as a target: any bed of its number, any_bull,
        any_double, any_treble or three_in_a_bed."""
        numbers = self.numbers()
        if row < len(numbers):
            return "any_bull" if numbers[row] == BULL else str(numbers[row])
        return ROW_TARGETS[self.targets()[row - len(numbers)]]

    def aimed(self, index: int) -> str | None:
        visit = self._play(index)
        if self._winner(visit) is not None:
            return None
        marks = [player.marks for player in self.match.players]
        for seat in self.match._side(self.match.current):
            marks[seat] = visit.marks
        row, bed = self._next(visit, self._shown_numbers(marks), index)
        if row in ROW_TARGETS:
            # Three in a bed wants the bed of the darts before.
            return bed if row == BED else ROW_TARGETS[row]
        if bed is None:
            return None
        return "any_bull" if bed == "BULL" else bed[1:]

    def _next(
        self, visit: CricketVisit, numbers: list[int | None], darts: int
    ) -> tuple[str | None, str | None]:
        """What to aim at after so many darts of the visit: the row, which only Wild
        Mouse names, and its bed."""
        match = self.match
        others = [match.players[index].marks for index in self._opponents()]
        if self.cricket == HIDDEN_CRICKET:
            # Only the numbers that show are a target.
            return None, hidden_target(visit.marks, numbers, others)
        if self.cricket == WILD_MOUSE:
            # The row to aim at with its bed, as a triple counts for its number or
            # for triples.
            return wild_mouse_target(
                visit.marks,
                self.numbers(),
                self.targets(),
                others,
                match._scoring()[:darts],
            ) or (None, None)
        # With everything closed, the target is a number to score on.
        return None, next_target(
            visit.marks,
            self.numbers(),
            others,
            list(visit.others),
            self.cricket == "cut_throat",
        )

    def track(self) -> Events:
        match = self.match
        visit = self._play()
        winner = self._winner(visit)
        outcome = "won" if winner is not None else None
        if outcome == match._announced:
            return []
        match._announced = outcome
        if winner is None:
            return []
        # The darts of the visit count for the player who threw them.
        own = winner == match.current
        darts, marks = (visit.darts, visit.counted) if own else (0, 0)
        points = visit.points if own else visit.others[self._opponents().index(winner)]
        leg_darts = match._sum(winner, "darts") + darts
        return match._won(
            winner,
            {
                "darts": leg_darts,
                "points": points,
                "mpr": marks_per_round(
                    match._sum(winner, "marks_hit") + marks, leg_darts
                ),
            },
            {
                "mpr": marks_per_round(
                    match._sum(winner, "match_marks") + marks,
                    match._sum(winner, "match_darts") + darts,
                ),
            },
        )

    def book(self, now: datetime) -> Events:
        match = self.match
        visit = self._play()
        winner = self._winner(visit)
        player = match.players[match.current]
        player.marks, player.points = visit.marks, visit.points
        # Cut-Throat gives the points to the others.
        for index, points in zip(self._opponents(), visit.others, strict=True):
            match.players[index].points = points
        player.darts += visit.darts
        player.match_darts += visit.darts
        player.marks_hit += visit.counted
        player.match_marks += visit.counted
        self._share(match.current)
        if winner is not None:
            match.current = winner
            match._book_leg(now)
        else:
            match.current = (match.current + 1) % len(match.players)
        return [] if match.over else [match._turn()]

    def _share(self, index: int) -> None:
        """Partners keep one score: the marks and the points."""
        match = self.match
        player = match.players[index]
        for other in match._side(index):
            partner = match.players[other]
            partner.marks, partner.points = list(player.marks), player.points

    def turn_details(self) -> dict[str, Any]:
        match = self.match
        return {**super().turn_details(), "points": match.players[match.current].points}

    def snapshot(self, common: dict[str, Any]) -> dict[str, Any]:
        match = self.match
        visit = self._play()
        winner = self._winner(visit)
        side, opponents = match._side(match.current), self._opponents()
        done = winner is not None or match.over or match.bulling is not None
        darts = match._sum(match.current, "darts") + visit.darts

        def points(index: int) -> int:
            if index in side:
                return visit.points
            return visit.others[opponents.index(index)]

        marks = [
            visit.marks if index in side else item.marks
            for index, item in enumerate(match.players)
        ]
        numbers = self._shown_numbers(marks)
        row, target = self._next(visit, numbers, VISIT_DARTS)
        wild: dict[str, Any] = {}
        if self.cricket == WILD_MOUSE:
            # Whether the visit was three in a bed that counted.
            wild = {
                "targets": list(self.targets()),
                "bed": visit.bed,
                "target_row": None if done else row,
            }

        return {
            "game": self.cricket,
            **common,
            "result": match.result(winner),
            "next_player": match.following(winner),
            "player": match.current + 1,
            "name": match._name(match.current),
            "winner": None if match.winner is None else match.winner + 1,
            "remaining": None,
            "checkout": None,
            "target": None if done else target,
            "bust": False,
            "won": visit.won,
            "visit": [hit_key(dart) for dart in match._scoring()],
            # What every dart of the visit counted for, None for nothing.
            "counted": list(visit.targets),
            # The marks of the visit that closed a number or scored.
            "visit_marks": visit.counted,
            "darts": darts,
            "average": None,
            "points": visit.points,
            "mpr": marks_per_round(
                match._sum(match.current, "marks_hit") + visit.counted, darts
            ),
            "numbers": numbers,
            "scores": [
                {
                    "player": index + 1,
                    "name": match._name(index),
                    "marks": list(marks[index]),
                    "points": points(index),
                    "legs": item.legs,
                    "sets": item.sets,
                    "match_legs": item.match_legs,
                    "mpr": marks_per_round(
                        item.match_marks
                        + (visit.counted if index == match.current else 0),
                        item.match_darts
                        + (visit.darts if index == match.current else 0),
                    ),
                    "key": match.key(index),
                    **match._seat(index),
                }
                for index, item in enumerate(match.players)
            ],
            **wild,
        }

    def _shown_numbers(self, marks: list[list[int]]) -> list[int | None]:
        """The numbers of the game as the players see them: in Hidden Cricket,
        None for a number no dart has marked yet."""
        numbers = self.numbers()
        if self.cricket != HIDDEN_CRICKET:
            return list(numbers)
        return [
            number if show else None
            for number, show in zip(numbers, shown(numbers, marks), strict=True)
        ]

    def book_leg(self, rounds: int | None) -> dict[str, Any]:
        """The record of the leg has the points and marks per round."""
        match = self.match
        record = super().book_leg(rounds)
        return {
            **record,
            "points": match.players[match.current].points,
            "mpr": marks_per_round(
                match._sum(match.current, "marks_hit"), record["darts"]
            ),
        }

    def leg_entry(
        self, index: int, player: Player, rounds: int | None
    ) -> dict[str, Any]:
        return {"marks": player.marks_hit}

    def match_entry(self, index: int, player: Player) -> dict[str, Any]:
        return {"mpr": marks_per_round(player.match_marks, player.match_darts)}

    def summary_entry(self, index: int, player: Player, tally: Tally) -> dict[str, Any]:
        """The marks of the match, per round, and the best leg."""
        return {
            "mpr": marks_per_round(player.match_marks, player.match_darts),
            "marks": player.match_marks,
            "best_leg": tally.best_leg or None,
        }

    def booking(self, booking: Booking, thrown: list[dict[str, Any]]) -> None:
        """The numbers of the game, which the darts count for, and what the darts
        were aimed at. Nobody knows the numbers of Hidden Cricket, and Wild Mouse
        counts a treble of any number."""
        super().booking(booking, thrown)
        booking.cricket = numbers = self.numbers()
        if self.cricket in (HIDDEN_CRICKET, WILD_MOUSE):
            return
        match = self.match
        others = [match.players[index].marks for index in self._opponents()]
        booking.aims[booking.start : booking.end] = cricket_aims(
            booking.darts,
            booking.booked_positions,
            dict(zip(numbers, match.players[match.current].marks, strict=True)),
            [
                number
                for index, number in enumerate(numbers)
                if any(marks[index] < MARKS_TO_CLOSE for marks in others)
            ],
        )


class PartyMode(MatchMode):
    """A party game for up to eight players, whose rules PartyGame keeps."""

    party: PartyGame
    bot = True

    def __init__(self, match: PracticeGame, party: PartyGame) -> None:
        super().__init__(match)
        self.party = party
        self.kind = party.kind
        self.skill = skill_of(party)

    @property
    def settings(self) -> tuple[str, ...]:
        """Against the bot, a leg has a last round in any case."""
        own = super().settings
        if self.match.bot_seat is None:
            return own
        return tuple(setting for setting in own if setting != "last_round")

    @property
    def pace(self) -> float:
        party = self.party
        return between(BRISK, party.round) if isinstance(party, OpenGame) else 1.0

    @property
    def uses_out_mode(self) -> bool:
        """Gotcha finishes as the Out mode of X01 asks."""
        return isinstance(self.party, Gotcha)

    def out_mode_changed(self) -> None:
        if isinstance(self.party, Gotcha):
            self.party.out_mode = self.match.out_mode

    @property
    def ready(self) -> bool:
        """Whether the game has its players: Killer needs at least two."""
        return len(self.match.players) >= self.party.min_players

    def passes(self) -> bool:
        """Not while the players of Killer choose their numbers."""
        return self.ready and not self.party.choosing

    def new_leg(self) -> None:
        match, party = self.match, self.party
        if isinstance(party, OpenGame):
            # Against the bot, no leg goes on for ever.
            party.ends = match.last_round or match.bot_seat is not None
        party.new_leg(len(match.players), match.starter)
        self.skill = skill_of(party)

    def restore(self, saved: dict[str, Any]) -> None:
        self.party.restore(saved.get("party"))
        self.skill = skill_of(self.party)

    def stored(self) -> dict[str, Any]:
        return {**super().stored(), "party": self.party.stored()}

    def _darts(self) -> list[dict[str, Any]]:
        """The darts of the visit, with the single bed the board saw them in."""
        match = self.match
        return [
            {**dart, "inner": inner_single(match._position(index))}
            for index, dart in enumerate(match._thrown())
        ]

    def _shots(self) -> list[int | None] | None:
        """What everybody has thrown so far in an extra round, in which the points of
        the visits win, see OpenGame; None in every other round."""
        party, current = self.party, self.match.current
        if not isinstance(party, OpenGame) or not party.tied:
            return None
        shots = list(party.shots)
        if self.match.bulling is None and (darts := self._darts()):
            shots[current] = thrown_points(darts)
        return shots

    def _play(self) -> Visit:
        """What the darts of the visit do, without booking them."""
        return self.party.visit(self.match.current, self._darts())

    def count(self, ended: bool) -> Count | None:
        match, party, current = self.match, self.party, self.match.current
        if not self.ready:
            return None
        thrown = self._darts()
        if shots := self._shots():
            # An extra round is about nothing but the points of the visits.
            points = shots[current] or 0
            return Count(
                done=full(thrown), bust=False, scored=points, worth=Worth(points)
            )
        darts = party.booked(current, thrown) if ended else thrown
        result = party.visit(current, darts)
        done = full(thrown)
        if party.choosing:
            done = 1 if thrown else None
        leg = None
        if result.won is not None:
            own = result.darts if result.won == current else 0
            leg = Leg(result.won, match.players[result.won].darts + own, party.how)
        if leg or result.bust:
            # None for whoever is left of Killer, whom no dart made the winner.
            done = result.darts or None
        return Count(
            done=done,
            bust=result.bust,
            scored=result.points[current] - party.points[current]
            if party.counts_points
            else None,
            effects=() if result.bust else tuple(party.effects(current, darts)),
            leg=leg,
            worth=party.worth(current, darts),
            each=tuple(party.each(current, thrown)),
        )

    def aimed(self, index: int) -> str | None:
        party, current = self.party, self.match.current
        result = party.visit(current, self._darts()[:index])
        if result.won is not None or result.bust:
            return None
        return aim(party.live_target(current, result))

    def decisive(self) -> bool:
        party, current = self.party, self.match.current
        if not self.ready or party.choosing:
            return False
        darts = self._darts()
        result = party.visit(current, darts)
        if result.won is not None or result.bust:
            return False
        if any(
            party.visit(current, [*darts, dart]).won == current
            for dart in party.deciding(current, darts)
        ):
            return True
        if self.match.darts_left > 1 or not party.last_visit(current):
            return False
        # The last dart of the last round: what its best bed makes of the leg.
        return any(
            party.leads(current, [*darts, dart])
            for dart in party.last_beds(current, darts)
        )

    def standing(self, count: Count) -> dict[str, Any]:
        party, current = self.party, self.match.current
        if self._shots():
            return {"sums": True, "ahead": None, "lives": None, "goal": None}
        points = party.points[current] + (count.scored or 0)
        others = [other for seat, other in enumerate(party.points) if seat != current]
        return {
            "sums": party.kind in SUMS,
            "ahead": points - max(others) if party.kind in SUMS and others else None,
            "lives": party.lives[current] if isinstance(party, Killer) else None,
            "goal": party.goal,
        }

    def wins(self, dart: dict[str, Any]) -> bool:
        party, current = self.party, self.match.current
        darts = [*self._darts(), dart]
        result = party.visit(current, darts)
        if result.won is not None:
            return result.won == current
        # A bust takes back the visit; the points before it can be the most as well.
        last = self.match.darts_left == 1 and party.last_visit(current)
        return last and party.leads(current, darts)

    def _won(self, winner: int, darts: int, result: Visit) -> Events:
        match = self.match
        return match._won(
            winner,
            {
                "darts": match.players[winner].darts + darts,
                **self.party.announced(winner, result),
            },
            {},
        )

    def track(self) -> Events:
        """Shanghai and Killer can be won with a single dart, and a dart of
        Gotcha can bust the visit."""
        match = self.match
        if not self.ready:
            return []
        result = self._play()
        won = result.won
        outcome = "won" if won is not None else "bust" if result.bust else None
        if outcome == match._announced:
            return []
        match._announced = outcome
        if outcome == "bust":
            party = self.party
            assert isinstance(party, Gotcha)
            remaining = party.left(party.points[match.current])
            return [("bust", {**match._who(match.current), "remaining": remaining})]
        if won is None:
            return []
        darts = result.darts if won == match.current else 0
        return self._won(won, darts, result)

    def book(self, now: datetime) -> Events:
        match = self.match
        if not self.ready:
            return []
        announced = match._announced == "won"
        result = self.party.book(match.current, self._darts())
        events: Events = []
        if result.won is not None and result.won >= 0 and not announced:
            # A win at the end of the last round is known only now.
            darts = result.darts if result.won == match.current else 0
            events = self._won(result.won, darts, result)
        self.skill = skill_of(self.party)
        # Darts after the one that decided the leg do not count.
        player = match.players[match.current]
        player.darts += result.darts
        player.match_darts += result.darts
        if result.won is not None and result.won >= 0:
            match.current = result.won
            match._book_leg(now)
        elif result.won is not None:
            # A tie in points and hits: the leg is played again.
            events = match.tie(list(self.party.points))
        else:
            match.current = self.party.next(match.current)
        if not match.over:
            events.append(match._turn())
        return events

    def effort(self) -> Effort | None:
        if not self.ready:
            return None
        return effort(self.party, self.match.current, self._darts())

    def ending(self) -> bool:
        return self.ready and ending(self.party)

    def at_a_double(self) -> bool:
        return at_a_double(self.party, self.match.current, self._darts())

    def bot_goal(self) -> Goal | None:
        match = self.match
        return goal(
            self.party,
            match.current,
            self._darts(),
            match.bot_level,
            match.bot_closer,
            # The same for the whole visit, also after an undo or a restart.
            seed=f"{match.serial}.{match.visit_id}",
        )

    def last_visit(self) -> bool:
        return self.ready and self.party.last_visit(self.match.current)

    def leave(self, seat: int) -> bool:
        """In Killer, once everybody has a number, the player keeps the seat and is
        out of the game."""
        stays = isinstance(self.party, Killer) and not self.party.choosing
        self.party.leave(seat)
        return not stays

    def turn(self, seat: int) -> int:
        return self.party.turn(seat)

    def following(self) -> int:
        """The party games have an order of their own, which the darts can change, such
        as a player of Killer who loses the last life with them."""
        party = copy.deepcopy(self.party)
        party.book(self.match.current, self._darts())
        return party.next(self.match.current)

    def turn_details(self) -> dict[str, Any]:
        """The points, or Killer's lives, and what to aim at."""
        current = self.match.current
        return {
            **super().turn_details(),
            **self.party.announced(current),
            "target": self.party.target(current),
        }

    def visit_result(self) -> dict[str, Any]:
        """A bust, which only Gotcha knows: the points of the visit don't count."""
        if self.ready and self._play().bust:
            return {"scored": 0, "bust": True}
        return {}

    def snapshot(self, common: dict[str, Any]) -> dict[str, Any]:
        match = self.match
        party = self.party
        ready = self.ready
        live = ready and not match.over and match.bulling is None
        result = self._play() if live else None
        points = result.points if result else list(party.points)
        details = [
            party.live_details(index, result) if result else party.details(index)
            for index in range(len(match.players))
        ]
        won = bool(result and result.won is not None and result.won >= 0)
        target = (
            party.live_target(match.current, result) if result and not won else None
        )
        playoff, shots = party.playoff(), self._shots()
        player = match.players[match.current]
        return {
            "game": party.kind,
            **common,
            "result": match.result(result.won if result else None),
            "next_player": match.following(result.won if result else None),
            "player": match.current + 1,
            "name": match._name(match.current),
            "winner": None if match.winner is None else match.winner + 1,
            "remaining": None,
            "checkout": None,
            "target": target,
            "bust": bool(result and result.bust),
            "won": won,
            "visit": [hit_key(dart) for dart in match._scoring()],
            # What the visit so far scored for the player at the board.
            "scored": (
                shots[match.current] or 0
                if result and shots
                else result.points[match.current] - party.points[match.current]
                if result
                else None
            ),
            "darts": player.darts + (result.darts if result else 0),
            "average": None,
            "points": points[match.current],
            "round": party.shown_round,
            "rounds": party.rounds,
            "playoff": None if playoff is None else [index + 1 for index in playoff],
            "phase": "choose" if party.choosing else "play",
            "needs_players": None if ready else party.min_players,
            "halve_on_miss": party.halves,
            "goal": party.goal,
            "scores": [
                {
                    "player": index + 1,
                    "name": match._name(index),
                    **match._seat(index),
                    "points": points[index],
                    "legs": item.legs,
                    "sets": item.sets,
                    "match_legs": item.match_legs,
                    "key": match.key(index),
                    **match._seat(index),
                    **details[index],
                    **({"playoff_points": shots[index]} if shots else {}),
                }
                for index, item in enumerate(match.players)
            ],
        }

    def book_leg(self, rounds: int | None) -> dict[str, Any]:
        """The record of the leg has the winner's points."""
        match = self.match
        return {**super().book_leg(rounds), "points": self.party.points[match.current]}

    def match_entry(self, index: int, player: Player) -> dict[str, Any]:
        return {"points": self.party.points[index]}

    def booking(self, booking: Booking, thrown: list[dict[str, Any]]) -> None:
        """A Shanghai: a single, double and treble of the round's number."""
        super().booking(booking, thrown)
        if isinstance(self.party, Shanghai):
            booking.shanghai = self._play().won == self.match.current


class DrillMatchMode(PartyMode):
    """A training game that several players play in turn, each their own."""

    # The bot plays no training game, alone or in a match.
    bot = False
    party: DrillMatch

    def new_leg(self) -> None:
        # The targets come from the same source as those of a player alone.
        self.party.rng = self.match.checkout_rng
        super().new_leg()

    def count(self, ended: bool) -> Count | None:
        """The visit as the player's own game counts it. That this game ends is told
        with the takeout, see DrillMatch.book."""
        party, current = self.party, self.match.current
        count = super().count(ended)
        if party.tied or count is None:
            return count
        thrown = self._darts()
        passed = ended and not thrown
        darts = party.booked(current, thrown) if ended else thrown
        own = party.live(current, darts).count(ended)
        effects = [fact for fact in own.effects if fact.kind != "drill_finished"]
        if passed:
            effects = [fact._replace(at=None) for fact in effects]
        return count._replace(
            done=None if passed else own.done,
            bust=own.bust,
            effects=tuple(effects),
            worth=own.worth,
            each=own.each,
        )

    def effort(self) -> Effort | None:
        """A training game has a measure of its own, and the bot plays none."""
        return None

    def ending(self) -> bool:
        return self.ready and self.party.share(self.match.current, []) >= LATE

    def aimed(self, index: int) -> str | None:
        party = self.party
        if party.tied:
            return super().aimed(index)
        return party.live(self.match.current, self._darts()).aimed(index)

    def decisive(self) -> bool:
        party, current = self.party, self.match.current
        if party.race or party.tied:
            return super().decisive()
        beds = party.closing(current, self._darts())
        return any(self.wins(dart) for dart in beds)

    def wins(self, dart: dict[str, Any]) -> bool:
        party = self.party
        if party.race or party.tied:
            return super().wins(dart)
        return party.closes(self.match.current, [*self._darts(), dart])

    def book(self, now: datetime) -> Events:
        match, party = self.match, self.party
        player, who = match.current, match._who(match.current)
        if not party.tied:
            drill = party.live(player, match._thrown())
            match._record_doubles(drill.double_attempts(), player, now)
        events = super().book(now)
        told: Events = [(kind, {**who, **details}) for kind, details in party.events]
        return [*told, *events]

    def turn_details(self) -> dict[str, Any]:
        party = self.party
        details = super().turn_details()
        if party.tied:
            return details
        shown = party.attempt(party.drills[self.match.current].snapshot())
        return {
            **details,
            **{key: shown[key] for key in ("remaining", "checkout", "setup")},
        }

    def snapshot(self, common: dict[str, Any]) -> dict[str, Any]:
        match, party = self.match, self.party
        shown = super().snapshot(common)
        live = not match.over and match.bulling is None
        drill = party.visit(match.current, match._thrown()).drill if live else {}
        progress = shown["scores"][match.current]["progress"]
        return {
            **shown,
            **party.attempt(drill),
            "targets": party.targets,
            # A race has no rounds: everybody is at a target of their own.
            "round": None if party.race else min(progress + 1, party.targets),
            "rounds": None if party.race else party.targets,
        }

    def booking(self, booking: Booking, thrown: list[dict[str, Any]]) -> None:
        super().booking(booking, thrown)
        if not self.party.tied:
            drill_booking(booking, self.party.live(self.match.current, thrown), thrown)
