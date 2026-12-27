"""The games of a board, without Home Assistant.

BoardGames follows the darts on one board: the training session, the practice
game with the players' progress and personal bests, the tournament, the darts
entered by hand and the bot's darts. The boards of a tournament on several
boards are linked: the board it was started on holds it, and the others play
their matches of it. It books the visits, keeps what an undo
needs and stores itself. Each step returns the board events it brings, in their
order, and takes the time as a parameter, so that the engine runs and is tested
without Home Assistant (tests/test_games.py). AutodartsGamesCoordinator plays it
in Home Assistant, with the timers, the store and the events of a board.
"""

from __future__ import annotations

import copy
import random
from collections import deque
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

from .bot import BOT_DARTS, MIN_LEVEL, Bot
from .bull_log import BullOffLog
from .coach import WEAK_SPOT, WEAKEST
from .errors import ActionRefused
from .evening import Seat, key_of
from .household import Household
from .lifecycle import GameLifecycle
from .local_api import number
from .manual import HAND_GONE, Extra, ManualDarts, stored_position
from .modes import VisitRefused
from .moments import parse_moment, stamp
from .plans import PlanRunner
from .practice import FOLLOW_GAME, MAX_PLAYERS, TEAM_PLAYERS, PracticeGame
from .profiles import clean_name, valid_name
from .progress import Progress
from .quality import DetectionQuality
from .rating import fair_starts, team_averages
from .records import LEG_RECORDS, PersonalRecords, points_counted
from .scoring import BULL_25_50, points
from .tournament import (
    FINISHED,
    MAX_BOARDS,
    TournamentCheckpoint,
    TournamentDirector,
    points_of,
)
from .training import (
    UNDO_VISITS,
    TrainingSession,
    hit_key,
    segments,
    visit_details,
)

# What a part of the games reports: the type of a board event and its attributes.
Event = tuple[str, dict[str, Any]]
# A board event to announce, with its source: the board ("websocket", "poll"),
# Home Assistant ("manual", "training") or the bot.
Announcement = tuple[str, dict[str, Any], str]

# Dart and visit events name the practice game being played, so that callers
# can leave the game to the practice caller.
PLAY_EVENTS = ("dart_detected", "dart_corrected", "visit_thrown", "visit_completed")
DART_EVENTS = ("dart_detected", "dart_corrected")
# The source of the darts that a board tells of in the moment in which they land.
LIVE = "websocket"
# The darts of a visit.
VISIT_DARTS = 3
# Results announced with the dart that decides them, which a correction can
# take back; statistics take them from the booking instead.
RESULT_EVENTS = ("leg_won", "match_won", "match_drawn")
# How many visits the bot throws at once at most when a player throws while it is up:
# its dart of the bull-off or the visit that ends a leg, and then the first visit of the
# match or the leg, when it starts that as well, also that of the next set; and in Killer
# a dart that picks no number again and again, until one does.
BOT_VISITS = 100
# Options that start the match anew, see BoardGames.set_practice_option.
NEW_MATCH_OPTIONS = ("double_in", "bull_off", "teams")


def _throw_positions(state: dict[str, Any]) -> list[tuple[float, float] | None] | None:
    """Board positions of the darts on the board; None for a state training rejects."""
    if segments(state) is None:
        return None
    positions: list[tuple[float, float] | None] = []
    for dart in state.get("throws", []):
        coords = dart.get("coords")
        x, y = (
            number(coords.get(axis)) if isinstance(coords, dict) else None
            for axis in ("x", "y")
        )
        positions.append(None if x is None or y is None else (float(x), float(y)))
    return positions


def _aligned(
    positions: list[tuple[float, float] | None], count: int
) -> list[tuple[float, float] | None]:
    """The positions of the last darts, None for those without one."""
    known = positions[-count:] if count else []
    aligned: list[tuple[float, float] | None] = [None] * (count - len(known))
    aligned.extend(known)
    return aligned


class Reports(Protocol):
    """The weekly report and the training journal, which count what the games
    announce and take part in an undo; see BoardReports."""

    def observe(
        self,
        events: list[Event],
        now: datetime,
        booked: list[Event] | None = None,
    ) -> None: ...

    def take_back(self) -> None: ...

    def checkpoint(self) -> dict[str, Any]: ...

    def rewind(self, checkpoint: dict[str, Any]) -> None: ...

    def forget(self, name: str) -> None: ...

    def rename(self, name: str, new_name: str) -> None: ...


@dataclass
class Checkpoint:
    """Everything a player's visit changes when it is booked, as it was before,
    to undo the visit: the practice game, where the visit's darts landed, the
    progress of the players at the board, the weekly report and the journal,
    the personal bests and the step of a training plan."""

    # And the tournament, for the visit that decided a match of it, with the
    # tournament after that, or after its next match started at the board: the
    # visit can be undone while nothing else changed in it.

    practice: dict[str, Any]
    positions: list[tuple[float, float] | None]
    progress: dict[str, Any]
    reports: dict[str, Any]
    records: dict[str, Any]
    plan: dict[str, int]
    # Whether the darts count for no visit of a game, such as those thrown while a
    # tournament waits for its next match: an undo takes the visit before them back.
    aside: bool = False
    tournament: TournamentCheckpoint | None = None
    standing: dict[str, Any] | None = None


class BoardGames:
    """The training, the games and the statistics of one board.

    The time `now` that steps take is that of Home Assistant's time zone, in
    which a day of training begins and ends.
    """

    def __init__(
        self, reports: Reports, now: datetime, rng: random.Random | None = None
    ) -> None:
        self.training = TrainingSession(now)
        self.practice = PracticeGame()
        self.quality = DetectionQuality()
        self.records = PersonalRecords()
        # The visit whose bests were looked up last, by its fact and darts, and those.
        self._ahead: tuple[
            tuple[int, dict[str, Any]], list[tuple[int, dict[str, Any]]]
        ] = ((0, {}), [])
        # What the people at the board want to hear from the caller; no undo takes back
        # what somebody banned, so the games don't store it with the visits.
        self.sayings = self.practice.sayings.settings
        self.household = Household(self.sayings, self._last_darts)
        self.progress = Progress()
        self.tournament = TournamentDirector()
        # The training plan on the board, which plays training games in a row.
        self.plans = PlanRunner(now.date(), self.records, self.progress)
        # The start and the end of the games, for game_started and game_ended.
        self.life = GameLifecycle()
        # The key of the board, the ID of its entry in Home Assistant, by which
        # the boards of a tournament on several boards know each other.
        self.key = ""
        # A tournament on several boards: the other boards of the tournament
        # this board holds, by their key while they are loaded; the board that
        # holds the tournament this board plays matches of; and the events of
        # the matches on the other boards, which the holding board announces.
        self.guests: dict[str, BoardGames] = {}
        self.host: BoardGames | None = None
        self.board_events: list[Announcement] = []
        # Corrections, darts entered by hand and the bot's darts in the visit.
        self.manual = ManualDarts()
        # Its darts can be seeded, for tests and the recording of the demo.
        self.bot = Bot(rng)
        self.practice.rival.rng = self.bot.rng
        # The names are drawn by chance of their own, so they move no dart.
        self.practice.bot_names.rng = copy.copy(self.bot.rng)
        self._reports = reports
        # Raised with every change of the training or the games, which the
        # coordinator then saves; the entities' data carries it.
        self.revision = 0
        # Raised whenever the next match of a tournament is due at another time.
        self.fixtures = 0
        # What the board said during the last bull-offs, for the diagnostics.
        self.bull_log = BullOffLog()
        # Board positions of the darts in the last state the training took.
        self._positions: list[tuple[float, float] | None] = []
        # The game and the statistics before each of the last visits of the players
        # was booked, the newest last, to undo them one after the other.
        self._undo: deque[Checkpoint] = deque(maxlen=UNDO_VISITS)
        # The events of the step being taken, in order; a step returns them,
        # and they stay here for drain should the step fail halfway.
        self._announced: list[Announcement] = []

    @property
    def bull_mode(self) -> str:
        """What the outer bull scores now: 50 in an X01 game with the bull mode
        50/50, as the game takes it off, and 25 in every other game."""
        practice = self.practice
        return practice.bull_mode if isinstance(practice.kind, int) else BULL_25_50

    # -- stored data -------------------------------------------------------------

    def restore(self, saved: object, now: datetime) -> None:
        """The games as stored; a part that is missing or broken starts anew."""
        stored = saved if isinstance(saved, dict) else {}
        self.training.restore(saved if isinstance(saved, dict) else None)
        self.practice.restore(stored.get("practice"))
        self.records.restore(stored.get("records"))
        self.progress.restore(
            stored.get("progress"), self.practice.profiles, now, self.records
        )
        self.tournament.restore(stored.get("tournament"))
        self.practice.hold = self.tournament.waiting
        self.plans.day = now.date()
        self.plans.restore(stored.get("plan"), self.practice, now)
        self.life.restore(stored.get("lifecycle"))
        self.sayings.restore(stored.get("sayings"))
        self.household.restore(stored.get("household"))
        if isinstance(saved, dict) and "lifecycle" not in saved:
            self.life.adopt(
                self.practice,
                self.tournament.running and not self.tournament.waiting,
                stamp(now),
            )
        practice = stored.get("practice")
        if isinstance(practice, dict) and isinstance(practice.get("visit"), dict):
            self._resume_visit(practice["visit"], now)

    def _last_darts(self) -> list[datetime | None]:
        """When the last dart of a game landed, and the last one at all."""
        return [
            self.practice.evening.last_at,
            parse_moment(self.training.last_activity),
        ]

    def _resume_visit(self, saved: dict[str, Any], now: datetime) -> None:
        """Go on with the visit that was on the board when the games were stored.

        Everything its darts brought was announced then. The first state of the
        board tells how the visit went on, as after a gap in the connection:
        while the board still shows its darts, the visit goes on, with those
        that landed meanwhile; otherwise it ended, and its darts are booked.
        """
        if not self.training.resume_visit(saved, now):
            return
        visit = self.training.visit()
        stored = saved.get("positions")
        known = [
            stored_position(position)
            for position in (stored if isinstance(stored, list) else [])
        ]
        self._positions = _aligned(known, len(visit))
        self.manual.restore(saved.get("manual"))
        self.practice.resume_visit(saved, visit, self._positions, now)

    def _stored_visit(self) -> dict[str, Any] | None:
        """The visit on the board, for _resume_visit."""
        visit = self.training.stored_visit()
        if visit is None:
            return None
        return {
            **visit,
            "positions": _aligned(self._positions, len(self.training.visit())),
            "manual": self.manual.stored(),
            **self.practice.stored_visit(),
        }

    def stored(self) -> dict[str, Any]:
        """Training sessions, the practice game with the visit on the board,
        personal bests, the players' progress, the tournament and the training
        plan, saved together. The visit belongs to the practice game, whose
        unknown parts an older release leaves out: it would keep one beside the
        others as it was, for a later update to go on with."""
        return {
            **self.training.stored(),
            "practice": {**self.practice.stored(), "visit": self._stored_visit()},
            "records": self.records.stored(),
            "progress": self.progress.stored(),
            "tournament": self.tournament.stored(),
            "plan": self.plans.stored(),
            "lifecycle": self.life.stored(),
            "sayings": self.sayings.stored(),
            "household": self.household.stored(),
        }

    # -- the darts on the board --------------------------------------------------

    def interrupts_bot(self, state: dict[str, Any]) -> bool:
        """Whether a player throws while the bot is at the board, which then
        throws the rest of its visit at once, and the next one too where it is
        up again, see follow_visit."""
        self.manual.reread(state)
        return self.practice.bot_up and bool(self.manual.board_darts(state))

    @property
    def left_over(self) -> bool:
        """Whether the darts on the board count for nobody and have to make way: those
        of Home Assistant's, which nobody pulls, and all of them before the bot's turn,
        where they would be the darts of a player who throws too early."""
        practice = self.practice
        return practice.set_aside and (bool(self.manual.extras) or practice.bot_up)

    def follow_visit(
        self,
        data: dict[str, Any],
        state: dict[str, Any],
        source: str,
        now: datetime,
        misses: str | None = None,
    ) -> list[Announcement]:
        """Follow the visit as Home Assistant knows it: the board's darts with
        the corrections, the darts entered by hand and the bot's darts. With
        misses, a miss the board reads anew is a hand pulling a dart, see
        ManualDarts.apply.

        Writes them into data["throws"] with the snapshots of the games for
        the entities, and returns the events they bring.
        """
        # The board's darts show, should the games fail.
        data.pop("throws", None)
        if not self.training.resuming and self.manual.missed_takeout(state):
            # The visit before ends first: with it, the bot may be at the board.
            self._track(data, self.manual.apply(self.manual.held(state)), source, now)
        misses = self._end_full_visit(data, state, source, now, misses)
        visits = BOT_VISITS
        while visits and self.interrupts_bot(state):
            self._finish_bot(data, state, now)
            visits -= 1
        if self.manual.beside:
            entered, self.manual.beside = self.manual.beside, None
            self._pass_the_bull(data, state, source, now)
            self.manual.extras.append(entered)
        while self.practice.bulling and self.manual.lands(state, misses):
            # A dart at the bull beside that of the player before is the next one's, also
            # where both come in one state.
            if self.practice.bull_follower is not None:
                self._pass_the_bull(data, state, source, now)
            landed = self.manual.apply(self.manual.next_dart(state), misses)
            self._track(data, landed, source, now)
        effective = self.manual.apply(state, misses)
        self._track(data, effective, source, now)
        data["throws"] = self._visit_throws(effective)
        return self.drain()

    def _pass_the_bull(
        self, data: dict[str, Any], state: dict[str, Any], source: str, now: datetime
    ) -> None:
        """The visit at the bull ends because the next player has thrown as well. Their
        turn says so: nobody has to call them to the board any more."""
        told = len(self._announced)
        self.manual.end_visit()
        held = self.manual.apply(self.manual.held(state))
        self._track(data, held, source, now)
        for kind, attributes, _ in self._announced[told:]:
            if kind == "turn_changed":
                attributes["thrown"] = True

    def _visit_full(self) -> bool:
        """Whether no other dart belongs to the visit on the board."""
        return len(self.training.visit()) >= VISIT_DARTS or self.practice.visit_decided

    def _end_full_visit(
        self,
        data: dict[str, Any],
        state: dict[str, Any],
        source: str,
        now: datetime,
        misses: str | None,
    ) -> str | None:
        """A full visit with darts entered by hand, or taken back with undo_visit,
        which the board can't know to be full. Where none of its darts is on the
        board, it ends with a takeout, and with the next dart, which is the next
        player's. While one still is, nobody else throws: a further dart is none.
        Returns what new darts are, see ManualDarts.apply."""
        manual = self.manual
        if not manual.by_hand() or not self._visit_full():
            return misses
        lands = manual.lands(state, misses)
        if manual.on_board():
            # One dart after the leg was decided still counts for the session.
            full = len(self.training.visit()) >= VISIT_DARTS
            return HAND_GONE if lands and full else misses
        if lands or manual.pulled(state):
            before = manual.before_new(state)
            manual.end_visit()
            self._track(data, manual.apply(before), source, now)
        return misses

    def drop_last_dart(self) -> bool:
        """Take the dart the board read last out of the visit: a hand followed it at
        once, and it was its shadow. False when the visit has no such dart."""
        place = self.manual.last_dart()
        if place is None or place not in self.training.visit_slots():
            return False
        self.manual.remove(place)
        self.training.remove_dart(place)
        return True

    def drain(self) -> list[Announcement]:
        """The events announced since the last drain, in order: those of a
        step that failed halfway, too."""
        announced, self._announced = self._announced, []
        return announced

    def _track(
        self, data: dict[str, Any], state: dict[str, Any], source: str, now: datetime
    ) -> None:
        """Training, practice game and records follow the darts on the board."""
        announced = self._announced
        changed = False
        # Whether the board waits for a dart, and whether it tells of one as it lands: a
        # board that is only asked now and then says nothing of the pace.
        clock = self.practice.facts.clock
        waits = str(state.get("status", "")).lower() == "throw"
        clock.ready, clock.live = state.get("running") is True and waits, source == LIVE
        self.plans.day = now.date()
        self.training.bull_mode = self.bull_mode
        observed = self.training.observe(state, now)
        completed = any(kind == "visit_completed" for kind, _ in observed)
        for _ in range(self.training.withdrawn()):
            changed = True
            self.records.take_back(now.date())
            self._reports.take_back()
        # The weekly report and the personal bests before they count a
        # completed visit, to undo it.
        reports = self._reports.checkpoint() if completed else {}
        records = self.records.checkpoint() if completed else {}
        thrown: dict[str, Any] = {}
        for kind, attributes in self._recorded(observed, now):
            changed = True
            self.quality.record(kind, attributes)
            if kind in DART_EVENTS and attributes.get("total"):
                # A visit entered as its score announces itself, not its made-up darts.
                continue
            if kind in PLAY_EVENTS:
                # The last dart of a visit says whose it is.
                last = attributes.get("dart_index") or attributes["darts"]
                attributes = {
                    **attributes,
                    "game": self.practice.kind,
                    **self.practice.throws(last),
                }
            if kind == "visit_completed":
                # The game still has the visit as it followed it last.
                attributes.update(self.practice.visit_result())
            elif kind == "visit_thrown":
                thrown = attributes
            elif kind == "personal_best":
                # The visit was booked just before, so its best belongs to it.
                self.practice.facts.best(attributes, False, now)
            announced.append((kind, attributes, source))
            if kind == "visit_completed":
                if not attributes.get("bot"):
                    self.training.weigh(self.practice.worth(ended=True))
                self._checkpoint(attributes, reports, records)
                self._book_visit(source, now, bot=attributes.get("bot") is True)
        if (positions := _throw_positions(state)) is not None:
            self._positions = positions
        # The visit is the last darts on the board; positions of rejected states
        # never shift onto them.
        visit = self.training.visit()
        aligned = _aligned(self._positions, len(visit))
        played = self.practice.track(visit, aligned, now=now)
        self.bull_log.follow(state, self._positions, self.practice, now)
        # The third dart was announced before the game knew it: a bust counts nothing.
        thrown.update(self.practice.visit_result() if thrown else {})
        for kind, attributes in self._recorded(played, now):
            changed = True
            announced.append((kind, attributes, source))
        self.practice.facts.ahead(self._bests_ahead(now), now)
        darts = any(kind in DART_EVENTS for kind, _ in observed)
        for kind, attributes in self._game_events(now, darts=darts):
            changed = True
            announced.append((kind, attributes, source))
        self._publish(data, changed)

    def _bests_ahead(self, now: datetime) -> list[tuple[int, dict[str, Any]]]:
        """The personal bests that the visit on the board sets once its darts are
        pulled, each with the seat it goes to. Known with its last dart, a card says
        them with the 180 or the checkout, and not once the next player throws."""
        practice = self.practice
        visit = practice.facts.complete()
        if visit is None or practice.bot_up:
            return []
        thrown = visit_details(self.training.visit(), self.bull_mode)
        thrown["score"] = points_counted(thrown["score"], visit.get("worth"))
        # Another dart, such as after a correction, makes another fact of the visit, but
        # one after the dart that counts at the bull only makes the visit a better one.
        told = visit["id"], thrown
        if self._ahead[0] == told:
            return self._ahead[1]
        bests = [
            (visit["seat"], best)
            for best in self.records.beaten("visit_completed", thrown)
        ]
        leg = practice.leg_ahead(now) if practice.facts.wins_leg() else {"bot": True}
        if not leg.get("bot"):
            beaten = self.records.beaten("leg_won", leg)
            bests += [(leg["player"], best) for best in beaten]
        self._ahead = told, bests
        return bests

    def _book_visit(
        self, source: str, now: datetime, bot: bool = False, empty: bool = False
    ) -> None:
        """Book the pulled darts in the practice game and the players' progress;
        with empty, the player at the board passes, see PracticeGame.finish_visit."""
        pending = self.progress.before(self.practice)
        # The bot's darts are nobody's training.
        if self.training.active and not bot:
            self.progress.session_visit(pending.booking)
        decided = self.practice.over
        events = self.practice.finish_visit(empty, now=now)
        booked = self._booked(pending.legs_total, decided)
        events += self.progress.after(pending, self.practice, now)
        # The step of a training plan may be over, once its game booked the visit.
        events += self._plan_moved(self.plans.booked(self.practice, pending, now), now)
        # A won game ends before a tournament starts its next match.
        ended = self._game_events(now)
        # A tournament takes the result once the practice game booked it; the
        # board holding a tournament on several boards announces its events.
        fixture = self._fixture(now)
        if self.host is not None:
            self.host.board_events += [
                (kind, details, source) for kind, details in fixture
            ]
        else:
            events += fixture
        recorded = self._recorded(events, now, booked)
        for kind, details in recorded:
            if kind == "personal_best":
                leg = details["record"] in LEG_RECORDS
                self.practice.facts.best(details, leg, now)
        self._announced += [
            (kind, details, source) for kind, details in [*recorded, *ended]
        ]

    def _recorded(
        self, events: list[Event], now: datetime, booked: list[Event] | None = None
    ) -> list[Event]:
        """The events, each followed by the personal bests or daily goal it brings.

        Legs and matches count for the records and the weekly report once the
        practice game booked them, see _booked: a correction can take back the
        leg_won and match_won announced with a winning dart.
        """
        result: list[Event] = []
        for kind, attributes in events:
            if kind == "session_started":
                # The positions of a session start over with it, like its hits.
                self.progress.session_started()
            result.append((kind, attributes))
            if kind == "session_ended":
                started = datetime.fromisoformat(attributes["started"])
                since = started.astimezone(now.tzinfo).date()
                result.extend(self.progress.improved(since, now.date()))
            # The bot sets no personal bests and throws no darts of the day.
            if not attributes.get("bot") and kind not in RESULT_EVENTS:
                if kind == "visit_completed":
                    # The game still has the visit, and knows which points count.
                    worth = self.practice.worth(ended=True)
                    counted = points_counted(attributes["score"], worth)
                    attributes = {**attributes, "score": counted}
                result.extend(self.records.observe(kind, attributes, now))
        for kind, attributes in booked or []:
            if not attributes.get("bot"):
                result.extend(self.records.observe(kind, attributes, now))
        self._reports.observe(result, now, booked)
        return result

    def _booked(self, legs_total: int, decided: bool) -> list[Event]:
        """The leg and the match that booking a visit ended, if any."""
        practice = self.practice
        booked: list[Event] = []
        if practice.legs_total > legs_total and practice.legs:
            booked.append(("leg_won", practice.legs[0]))
        if practice.over and not decided:
            kind = "match_drawn" if practice.tied else "match_won"
            booked.append((kind, {"game": practice.kind}))
        return booked

    def _checkpoint(
        self, visit: dict[str, Any], reports: dict[str, Any], records: dict[str, Any]
    ) -> None:
        """The game before a player's visit is booked, to undo the visit; the
        bot's visits are undone together with the visit before them."""
        aside = self.practice.set_aside
        if visit.get("bot") or (aside and not self._undo):
            # Darts from before the game are no visit of it to take back.
            return
        checkpoint = Checkpoint(
            practice=self.practice.checkpoint(),
            positions=_aligned(self._positions, visit["darts"]),
            # The visit, a leg it ends and training games book for these players.
            progress=self.progress.checkpoint(self.practice.names),
            reports=reports,
            records=records,
            plan=self.plans.checkpoint(),
            aside=aside,
        )
        self._undo.append(checkpoint)

    def _publish(self, data: dict[str, Any], announced: bool) -> None:
        """Snapshots for the entities; a change raises the revision."""
        training, practice = self.training.snapshot(), self.practice_snapshot()
        # The first snapshots only show what was restored.
        if announced or (
            "training" in data
            and (training != data["training"] or practice != data.get("practice"))
        ):
            self.revision += 1
        data.update(
            training=training,
            practice=practice,
            quality=self.quality.snapshot(),
            revision=self.revision,
        )

    def _visit_throws(self, state: dict[str, Any]) -> list[Any]:
        """The darts for the cards, each dart of the visit with its number."""
        throws = state.get("throws")
        numbers = {
            slot: number for number, slot in enumerate(self.training.visit_slots(), 1)
        }
        return [
            {**throw, "dart": numbers[slot]}
            if slot in numbers and isinstance(throw, dict)
            else throw
            for slot, throw in enumerate(throws if isinstance(throws, list) else [])
        ]

    def silence(self, now: datetime) -> datetime | None:
        """When the caller asks for the player at the board next, or for another game,
        see Teller.due. Neither a tournament nor a training plan needs that: they go on by
        themselves."""
        director, _ = self._seat()
        if self.practice.over and (director.running or self.plans.plan is not None):
            return None
        return self.practice.facts.due(now)

    def new_evening(self, now: datetime) -> None:
        """Begins the evening of the board anew. The host says good night to the one that
        ends, but not while a tournament goes on."""
        director, _ = self._seat()
        if not director.running:
            self.practice.facts.end_evening(now)
        self.practice.new_evening()

    def break_silence(self, now: datetime) -> bool:
        """The caller asks for them, if it is still time; whether there is news."""
        due = self.silence(now)
        if due is None or due > now or not self.practice.facts.call(now):
            return False
        self.revision += 1
        return True

    def practice_snapshot(self) -> dict[str, Any]:
        """The practice game for the entities, and whether the last visit of a
        player can be undone now."""
        undo = self._undoable() is not None
        practice = self.practice.snapshot()
        drill = practice["drill"]
        if drill:
            drill["best"] = self.records.best_of(drill["drill"], drill["best"])
        return {
            **practice,
            "undo": undo,
            "plan": self.plans.snapshot(),
            "plan_result": self._plan_result(),
            "plan_of_the_day": self.plans.offer(),
            "weak_spot": self._weak_spot(),
            "household": self.household.snapshot(),
        }

    def _plan_result(self) -> dict[str, Any] | None:
        """What the last training plan brought, with the days in a row on which its
        player, or without a name anybody, has trained."""
        result, today = self.plans.result, self.plans.day
        if result is None:
            return None
        name = result["player"]
        streak = (
            self.progress.streak_of(name, today)
            if name
            else self.records.snapshot(today)["streak"]
        )
        return {**result, "streak": streak}

    def _weak_spot(self) -> dict[str, Any] | None:
        """The training for the weakest skill of whoever practised alone last, which
        the idle screen offers in place of the plan of the day; None while a game is on
        the board, while no skill is behind the others, once it was done today, and on
        the weekday of an own plan."""
        practice, plans = self.practice, self.plans
        if practice.kind is not None or practice.drill or plans.own_day():
            return None
        name, form = self.progress.form()
        if form.reason != WEAKEST or plans.own(WEAK_SPOT) or plans.is_done(WEAK_SPOT):
            return None
        if not name and practice.names[0]:
            # The training is for player 1, who is somebody else.
            return None
        shown = form.snapshot()
        levels = {skill["skill"]: skill["level"] for skill in shown["skills"]}
        return {
            "plan": WEAK_SPOT,
            "player": name or None,
            "skill": form.focus,
            "level": levels[form.focus],
            "best": max(level for level in levels.values() if level is not None),
            "drills": list(dict.fromkeys(step["drill"] for step in shown["plan"])),
        }

    @property
    def _aside(self) -> int:
        """How many of the last visits counted for no game, see Checkpoint.aside."""
        visits = enumerate(reversed(self._undo))
        return next((n for n, visit in visits if not visit.aside), len(self._undo))

    def _undoable(self) -> Checkpoint | None:
        """The visit that undo_visit can take back now. The visit that decided a
        match of a tournament can go until the first dart of the next match at the
        board, while no other board and no player who left changed the tournament."""
        aside = self._aside
        if aside == len(self._undo) or not self.training.can_undo(aside):
            return None
        undo = self._undo[-1 - aside]
        if undo.tournament is not None:
            director, _ = self._seat()
            if director.standing() != undo.standing or not (
                self.practice.over or self.practice.fresh
            ):
                return None
        return undo

    def snapshots(self) -> dict[str, Any]:
        """The training session and the practice game for the entities, with
        the revision of the games."""
        return {
            "training": self.training.snapshot(),
            "practice": self.practice_snapshot(),
            "revision": self.revision,
        }

    def changed(
        self, events: list[Event], now: datetime, *, next_match: bool = False
    ) -> list[Event]:
        """A change of the session or the game, made in Home Assistant: the
        events it brings, with the personal bests they set. A change cannot
        be undone visit by visit, but for the next match of a tournament, see
        _next_match."""
        recorded = self._recorded(events, now)
        idle = any(
            kind == "session_ended" and attributes.get("reason") == "idle"
            for kind, attributes in events
        )
        self.plans.day = now.date()
        if not next_match:
            self._undo.clear()
        self.revision += 1
        return recorded + self._game_events(now, idle=idle)

    def _game_events(
        self, now: datetime, *, darts: bool = False, idle: bool = False
    ) -> list[Event]:
        """The start and the end of the games since the last step, see
        GameLifecycle.follow, after the end of a training plan that another
        game took the place of."""
        self.practice.facts.watch(now)
        director, board = self._seat()
        replaced = self.plans.follow(self.practice, now)
        if replaced:
            self._undo.clear()
        plays = director.running and not director.waiting_at(board)
        events = self.life.follow(
            self.practice, stamp(now), tournament=plays, darts=darts, idle=idle
        )
        # The match of a tournament is announced as such.
        begins = any(
            kind == "game_started" and not details["resumed"] and not plays
            for kind, details in events
        )
        if begins:
            self.practice.facts.open(now)
        return [*(self._recorded(replaced, now) if replaced else []), *events]

    def follow_game(self, now: datetime) -> list[Announcement]:
        """The start and the end of the games after another board of a
        tournament on several boards changed them, see moved."""
        return [
            (kind, attributes, "training")
            for kind, attributes in self._game_events(now)
        ]

    # -- training plans ----------------------------------------------------------

    def start_plan(
        self,
        now: datetime,
        plan: str | None = None,
        name: str | None = None,
        steps: list[Any] | None = None,
        player: str | None = None,
    ) -> list[Event]:
        """Start a training plan: given by its steps, by its key or name, or
        else the plan of the day. weak_spot is the plan for what the player should
        practise next, unless an own plan has that name. It takes the place of the
        game on the board, but no match of a tournament gives way to it."""
        if self.host is not None or self.tournament.running:
            raise ActionRefused("plan_in_tournament")
        if (
            steps is None
            and (plan or name) == WEAK_SPOT
            and not self.plans.own(WEAK_SPOT)
        ):
            # Training games are for player 1, unless a player is named.
            who = self.practice.names[0] if player is None else player
            chosen = self.progress.form(who or None)[1].plan()
        else:
            chosen = self.plans.choose(plan, name, steps)
        if player is not None and not valid_name(player):
            raise ActionRefused("invalid_player_name")
        events = self.plans.start(chosen, self.practice, now)
        if player is not None:
            self.practice.seat_first(self.practice.profiles.spelled(player))
        return events

    def next_plan_step(self, now: datetime) -> list[Event]:
        """Skip the step being played: its result stays as it is."""
        if self.plans.plan is None:
            raise ActionRefused("no_plan")
        return self._plan_moved(self.plans.skip(self.practice, now), now)

    def stop_plan(self, now: datetime) -> list[Event]:
        """Stop the training plan and the game of its step."""
        if self.plans.plan is None:
            raise ActionRefused("no_plan")
        return self.plans.stop(self.practice, now)

    def _plan_moved(self, events: list[Event], now: datetime) -> list[Event]:
        """The events of a step of a plan that ended, and the achievements of a
        plan that this finished. The game of the next step is on the board, so
        the last visit cannot be undone."""
        if events:
            self._undo.clear()
        moved = list(events)
        for kind, attributes in events:
            if kind == "plan_finished" and attributes["completed"]:
                moved += self.progress.plan_finished(
                    attributes["name"], self.practice, now
                )
        return moved

    # -- tournaments -------------------------------------------------------------

    def _seat(self) -> tuple[TournamentDirector, str | None]:
        """The tournament the board plays: its own, or that of the board holding
        a tournament on several boards, with the key of this board in it."""
        if self.host is not None:
            return self.host.tournament, self.key
        return self.tournament, None

    def tournament_state(self) -> str:
        """The stage of the tournament the board plays, see TournamentDirector.state."""
        director, board = self._seat()
        return director.state(board)

    def tournament_snapshot(self) -> dict[str, Any]:
        """The tournament the board plays, as the board sees it."""
        director, board = self._seat()
        return director.snapshot(board)

    @property
    def several_boards(self) -> bool:
        """Whether the board holds a tournament on several boards."""
        tournament = self.tournament.tournament
        return tournament is not None and tournament.several

    def board_free(self) -> bool:
        """Whether the next match of a tournament can start at the board: no
        darts are left on it and the practice game makes way."""
        director, board = self._seat()
        return not self.training.visit() and director.free(self.practice, board)

    def _fixture(self, now: datetime) -> list[Event]:
        """After a visit: the result of a tournament match, and the next match
        once the pause is over, no darts are left on the board and no other
        game is being played."""
        utc = now.astimezone(UTC)
        director, board = self._seat()
        before = director.checkpoint() if self.practice.over else None
        events = director.booked(self.practice, utc, board)
        if events:
            # A player's visit decided the match, never the bot's or a pass.
            self._undo[-1].tournament = before
            self._undo[-1].standing = director.standing()
            self.fixtures += 1
        elif director.due(utc, board) and self.board_free():
            # The last visit was thrown in the pause and belongs to no match.
            self._next_match(utc, board)
            self.fixtures += 1
        return events

    def _next_match(self, now: datetime, board: str | None) -> None:
        """The next match of the tournament starts at the board. A wrong result of
        the match before can still be undone, until the first dart."""
        director, _ = self._seat()
        undo = self._undoable()
        director.next_match(self.practice, now, board)
        if undo is not None and undo.tournament is not None:
            undo.standing = director.standing()
        else:
            self._undo.clear()

    # -- tournaments on several boards -------------------------------------------

    def start_tournament(
        self,
        now: datetime,
        name: str = "",
        boards: list[tuple[str, str, BoardGames]] | None = None,
        **options: Any,
    ) -> list[Event]:
        """Draw a tournament, see TournamentDirector.start. With other boards,
        each with its key and name, a tournament on several boards that this
        board, called by `name`, holds: every board plays a match at once if
        one is ready for it.

        Everything that would refuse the new tournament is checked before the
        refusal that a tournament is being played, on this board or on a board
        it is a guest of: that refusal means that the new one starts once the
        one being played is stopped."""
        self.tournament.lineup(
            players=options.get("players"),
            start_scores=options.get("start_scores"),
            groups=options.get("groups"),
            advance=options.get("advance"),
            chosen=options.get("format"),
            points=points_of(options),
        )
        # The boards of the tournament this board plays in are free once it stops.
        playing = self.host or self
        others: list[tuple[str, str, BoardGames]] = []
        for key, called, games in boards or []:
            if games is self or any(key == other for other, _, _ in others):
                continue
            ours = games is playing or games.host is playing
            if not ours and (games.host is not None or games.tournament.running):
                raise ActionRefused("board_in_tournament", board=called)
            others.append((key, called, games))
        if len(others) >= MAX_BOARDS:
            raise ActionRefused("tournament_boards", max=str(MAX_BOARDS))
        if self.host is not None:
            raise ActionRefused("tournament_running")
        seats = [(self.key, name), *((key, called) for key, called, _ in others)]
        director = self.tournament
        if not director.running:
            # The boards of a finished tournament go back to their settings first.
            self._release_guests()
        events = director.start(
            self.practice, now, boards=seats if others else None, **options
        )
        utc = now.astimezone(UTC)
        for key, _, games in others:
            # A tournament the board finished before gives way to this one.
            if games.tournament.tournament is not None:
                games.tournament.stop(games.practice)
            games.host = self
            self.guests[key] = games
            director.join(games.practice, key, utc)
            games.moved()
        return events

    def moved(self) -> None:
        """A change of the games made on another board of a tournament on several
        boards, which cannot be undone visit by visit."""
        self._undo.clear()
        self.revision += 1

    def stop_tournament(self) -> list[BoardGames]:
        """Stop the tournament this board holds, see TournamentDirector.stop:
        the other boards of a tournament on several boards go back to their
        practice settings too, and are returned."""
        director = self.tournament
        released = self._release_guests() if director.tournament else []
        director.stop(self.practice)
        return released

    def withdraw_player(
        self, name: str, now: datetime
    ) -> tuple[list[Event], list[BoardGames]]:
        """A player leaves the tournament this board holds, see
        TournamentDirector.withdraw: the events it brings, and the other boards
        where a match of the player ended. Nobody won it, so its game stops."""
        director = self.tournament
        events, freed = director.withdraw(name, now.astimezone(UTC))
        self.fixtures += 1
        others = []
        for key in freed:
            games = self if key is None else self.guests.get(key)
            if games is None:
                # A board that is not loaded stops its game once it is back, see
                # TournamentDirector.attach.
                continue
            director.clear(games.practice, key)
            if games is not self:
                games.moved()
                others.append(games)
        if not director.running and not self.several_boards:
            director.release(self.practice)
        return events, others

    def join_tournament(self, name: str, now: datetime) -> list[Event]:
        """A player comes back into the tournament this board holds, or joins it
        late, see TournamentDirector.admit."""
        events = self.tournament.admit(name, now.astimezone(UTC), self.practice)
        self.fixtures += 1
        return events

    def next_tournament_match(self, now: datetime) -> None:
        """Start the next match at this board now, see TournamentDirector.next_match."""
        _, board = self._seat()
        self._next_match(now.astimezone(UTC), board)

    def _release_guests(self) -> list[BoardGames]:
        """The other boards go back to their practice settings and leave."""
        director = self.tournament
        released = list(self.guests.values())
        for key, games in self.guests.items():
            director.release(games.practice, key)
            games.host = None
            games.moved()
        self.guests.clear()
        return released

    def settle_boards(self, now: datetime) -> list[BoardGames]:
        """A tournament on several boards that this board holds, after a change
        on one of its boards: every board whose pause is over takes its next
        match once it is clear, and after the last match every board goes back
        to its practice settings. Returns the boards whose games changed, this
        one too."""
        director = self.tournament
        tournament = director.tournament
        if tournament is None or not tournament.several:
            return []
        if tournament.status == FINISHED:
            changed = [*self._release_guests()]
            if self.practice.hold or director.saved is not None:
                director.release(self.practice)
                self.moved()
                changed.insert(0, self)
            return changed
        utc = now.astimezone(UTC)
        changed = []
        for key in [None, *director.guests()]:
            games = self if key is None else self.guests.get(key)
            if games is None or not director.due(utc, key) or not games.board_free():
                continue
            games._next_match(utc, key)
            games.revision += 1
            changed.append(games)
        return changed

    def next_fixture(self) -> datetime | None:
        """When the next match of the tournament this board holds is due at one
        of its boards that are loaded; None without one."""
        due = [
            at
            for board, at in self.tournament.due_boards()
            if board is None or board in self.guests
        ]
        return min(due, default=None)

    def attach(self, games: BoardGames) -> bool:
        """Another board of the tournament on several boards this board holds is
        back, after a restart or a reload: it plays its matches again. False for
        a board that is no part of it, or that plays a tournament of its own."""
        director = self.tournament
        if (
            games is self
            or games.key not in director.guests()
            or games.key in self.guests
        ):
            return False
        if games.tournament.running or games.host is not None:
            # The board left for a tournament of its own, or of another board:
            # others play its match.
            director.vacate(games.key)
            return False
        self.guests[games.key] = games
        games.host = self
        director.attach(games.practice, games.key)
        return True

    def leave(self) -> list[BoardGames]:
        """The board unloads: the boards of its tournament on several boards
        lose sight of it until it is back. Returns those boards."""
        others = list(self.guests.values())
        for games in others:
            games.host = None
        self.guests.clear()
        if (host := self.host) is not None:
            host.guests.pop(self.key, None)
            self.host = None
            others.append(host)
        return others

    def take_board_events(self) -> list[Announcement]:
        """The events of the matches on the other boards of the tournament this
        board holds, to announce."""
        events, self.board_events = self.board_events, []
        return events

    # -- settings and players ----------------------------------------------------

    def set_practice_option(self, option: str, enabled: bool) -> None:
        """Routes and the bull-off rule apply at once, and double out until the
        first dart of a leg, otherwise from the next leg; double in, the
        bull-off and teams start anew."""
        self.practice.set_option(option, enabled)
        if option in NEW_MATCH_OPTIONS:
            self.practice.new_match()

    def set_x01_rule(self, rule: str, value: str | int) -> None:
        """An X01 rule: the Out mode until the first dart of a leg, otherwise
        from the next leg; another In mode, bull mode or round limit starts
        the match anew."""
        if self.practice.set_rule(rule, value) and rule != "out_mode":
            self.practice.new_match()

    def set_seat_rule(self, index: int, rule: str, value: str) -> None:
        """A seat's own In or Out mode of X01, as the game's rule: the Out mode
        until the first dart of a leg, otherwise from the next leg; another In
        mode starts the match anew."""
        if self.practice.set_seat_rule(index, rule, value) and rule != "out_mode":
            self.practice.new_match()

    def delete_player(self, name: str) -> bool:
        """Forget a player profile, and the name in the records, the player
        slots, the evening and the next tournament; False when nothing knows
        that name. A player of the tournament being played stays."""
        if self.host is not None:
            self.host.tournament.check(name)
        self.tournament.forget(name)
        # Whoever has finished no leg yet has no profile, but a share of the evening.
        known = self.practice.evening.knows(name)
        deleted = self.practice.profiles.delete(name) or known
        if deleted:
            self.practice.forget(name)
            self.records.forget(name)
            self.progress.forget(name)
            self.plans.rename(name, None)
            self._reports.forget(name)
            self.sayings.spare(name, False)
        return deleted

    def rename_player(self, name: str, new_name: str, now: datetime) -> dict[str, Any]:
        """Give a player profile a new name wherever the games keep a name: the
        profile, the progress and the badges, the records, the report and the
        calendar, the player slots and the tournaments. A name that another
        profile has already merges the two players into that profile, as if
        one name had thrown every dart. A player of the tournament being
        played keeps the name, and two names that both play the match being
        played cannot merge. The old and the new name, and whether the
        profiles merged, for the event player_renamed."""
        profiles = self.practice.profiles
        spelled, old = clean_name(new_name), profiles.spelled(name)
        if clean_name(name).casefold() not in profiles.players:
            raise ActionRefused("unknown_player", name=name.strip())
        if not spelled:
            raise ActionRefused("invalid_player_name")
        # The profile's own spelling, so every store finds the name the way
        # the profile keeps it, also for a name with characters no name has.
        if self.host is not None:
            self.host.tournament.check(old)
        self.tournament.check(old)
        if not self.practice.rename_player(old, spelled):
            raise ActionRefused(
                "merge_in_play", name=old, other=profiles.spelled(spelled)
            )
        merged = profiles.rename(old, spelled) is True
        self.tournament.rename(old, spelled)
        self.progress.rename(old, spelled, profiles, now)
        self.plans.rename(old, spelled)
        self.records.rename(old, spelled)
        self._reports.rename(old, spelled)
        self.practice.bot_makes_room()
        self.sayings.rename(old, spelled)
        return {"old": old, "new": spelled, "merged": merged}

    def start_game(
        self,
        game: int | str,
        names: list[str] | None = None,
        legs: int | None = None,
        sets: int | None = None,
        double_out: bool | None = None,
        double_in: bool | None = None,
        bull_off: bool | None = None,
        bull_off_distance: bool | None = None,
        teams: bool | None = None,
        three_in_a_bed: bool | None = None,
        start_scores: list[int] | None = None,
        fair_start: bool = False,
        holes: int | None = None,
        rounds: int | None = None,
        bot_level: int | None = None,
        bot_adapts: bool = False,
        bot_mood: str | None = None,
        bot_name: str | None = None,
        in_mode: str | None = None,
        out_mode: str | None = None,
        bull_mode: str | None = None,
        max_rounds: int | None = None,
        halve_on_miss: bool | None = None,
        last_round: bool | None = None,
        order: str | None = None,
        target_score: int | None = None,
        in_modes: list[str] | None = None,
        out_modes: list[str] | None = None,
    ) -> None:
        """Set up a practice game in one step; unset values stay as they are.
        Double in and double out set the In and Out mode to double or straight.
        A fair start sets the start scores of an X01 game from the averages. A bot
        that adapts to the players needs no level. It is another one than before, by
        the name given or, where that is a player's or none, by one of its own. The
        seats' own In and Out modes, like the start scores, follow the game's for
        every seat a list leaves out."""
        practice = self.practice
        bot, bot_before = practice.bot_names, practice.bot_name
        if names and not all(valid_name(name) for name in names):
            raise ActionRefused("invalid_player_name")
        bot.wanted = clean_name(bot_name or "") or None
        for option, value in (
            ("double_out", double_out),
            ("double_in", double_in),
            ("bull_off", bull_off),
            ("bull_off_distance", bull_off_distance),
            ("teams", teams),
            ("three_in_a_bed", three_in_a_bed),
            ("bermuda_halve_on_miss", halve_on_miss),
            ("last_round", last_round),
        ):
            if value is not None:
                practice.set_option(option, value)
        for party_rule, chosen in (
            ("round_the_world_order", order),
            ("gotcha_target", target_score),
        ):
            if chosen is not None:
                practice.set_party_rule(party_rule, chosen)
        for rule, setting in (
            ("in_mode", in_mode),
            ("out_mode", out_mode),
            ("bull_mode", bull_mode),
            ("max_rounds", max_rounds),
        ):
            if setting is not None:
                practice.set_rule(rule, setting)
        if names:
            for index in range(max(len(practice.names), len(names))):
                practice.set_name(index, names[index] if index < len(names) else "")
        if fair_start and isinstance(game, int):
            start_scores = self._fair_starts(
                game,
                len(names) if names else practice.humans,
                self._fair_bot(bot_level, bot_adapts),
            )
        if start_scores is not None:
            # Players without a start score of their own play the game's.
            for index in range(len(practice.starts)):
                own = start_scores[index] if index < len(start_scores) else 0
                practice.set_start(index, own)
        for rule, modes in (("in_mode", in_modes), ("out_mode", out_modes)):
            if modes is not None:
                for index in range(MAX_PLAYERS):
                    mode = modes[index] if index < len(modes) else FOLLOW_GAME
                    practice.set_seat_rule(index, rule, mode)
        practice.set_rounds(holes, rounds)
        practice.set_format(legs, sets)
        if bot_mood is not None:
            practice.rival.mood = bot_mood
        if bot_adapts:
            # Its level comes with its players, once they have their seats.
            practice.bot_adapts, practice.bot_level = True, MIN_LEVEL
        elif bot_level is not None:
            practice.bot_adapts, practice.bot_level = False, bot_level
        # Who names nobody else wants the bot in a party game only where it is asked for,
        # if only by its name.
        level = practice.bot_level if bot_level is None and bot.wanted else bot_level
        invited = bot_adapts or bool(level)
        practice.play(game, len(names) if names else None, bot=invited)
        if start_scores is not None:
            practice.share_starts(len(start_scores))
        if practice.bot_name == bot_before:
            practice.name_bot()
        bot.wanted = None

    @property
    def match_on(self) -> bool:
        """A match is being played on the board, and no tournament."""
        practice, (director, _) = self.practice, self._seat()
        return bool(practice.kind) and not practice.over and not director.running

    @property
    def entrants(self) -> list[str]:
        """The players of the tournament that the board plays, also those who left."""
        director, _ = self._seat()
        return list(director.tournament.players) if director.tournament else []

    def keeps_dart(self, name: str) -> bool:
        """Whether a player has a profile, or plays the game or the tournament."""
        seat = Seat(-1, name)
        entrants = {key_of(one) for one in self.entrants}
        return self.practice.keeps_dart(seat) or key_of(name) in entrants

    def leave_match(self, name: str, now: datetime) -> list[Announcement]:
        """A player who has to go home leaves the match being played, which goes on
        without them, see PracticeGame.leave. The visit before cannot be undone
        any more, as that would bring the player back."""
        practice = self.practice
        seat = practice.seat_of(name)
        if seat is None:
            raise ActionRefused("not_in_match", name=name.strip())
        if practice._teamed():
            raise ActionRefused("team_player_leaves")
        if not practice.leaves_enough(seat):
            raise ActionRefused("last_two_players", name=name.strip())
        events = practice.leave(seat)
        self._undo.clear()
        self.revision += 1
        self.life.lineup_changed(practice)
        self._announced += [
            (kind, details, "training") for kind, details in self._recorded(events, now)
        ]
        if practice.last_one and not self.training.visit():
            # Whoever is left of Killer has won, without another dart.
            self._book_visit("training", now, empty=True)
        return self.drain()

    def rematch(self) -> None:
        """The match that has just ended once more, with its players and rules. As
        between friends at a board, the next player in the order begins; the bot
        keeps its seat after the players."""
        practice = self.practice
        if not practice.over or practice.hold or practice.resume is not None:
            # The last match of a tournament is no match of its own.
            raise ActionRefused("no_rematch")
        practice.rematch()

    def leaves_last(self, name: str) -> bool:
        """Whether the player who leaves is up with the visit that decides the leg:
        it ends the leg, which nobody has to play anew."""
        practice = self.practice
        return (
            practice.bulling is None
            and practice.seat_of(name) == practice.current
            and practice.decides
        )

    def _fair_bot(self, level: int | None, adapts: bool) -> int | None:
        """The level that a fair start knows the bot by, 0 without it, and None for one
        that adapts: it plays like the players, whoever they are."""
        practice = self.practice
        if adapts or (level is None and practice.bot_adapts):
            return None
        return practice.bot_level if level is None else level

    def _fair_starts(self, game: int, humans: int, bot_level: int | None) -> list[int]:
        """The fair start score of each seat, or of each team: the players by
        their recent average, and the bot by its level, which is its average, or by the
        middle of the players to whom it adapts."""
        practice = self.practice
        # Players of a party game who get no seat here count for nobody, and neither does
        # a bot to whom they leave none.
        humans = min(humans, practice.max_players)
        bot_level = 0 if humans == practice.max_players else bot_level
        averages: list[float | None] = [
            practice.profiles.recent_average(name) for name in practice.names[:humans]
        ]
        if bot_level is None:
            known = [average for average in averages if average]
            averages.append(sum(known) / len(known) if known else None)
        elif bot_level:
            averages.append(float(bot_level))
        if practice.teams and len(averages) == TEAM_PLAYERS:
            averages = team_averages(averages)
        if len(averages) > MAX_PLAYERS:
            # Only the first four seats have a start score of their own: the
            # others would start behind, so everyone plays the game's.
            return []
        return fair_starts(game, averages)

    # -- corrections and darts entered by hand -----------------------------------

    def correct_dart(
        self,
        dart: int,
        segment: dict[str, Any],
        position: tuple[float, float] | None = None,
    ) -> None:
        """Put a dart of the current visit into another bed, at the position
        given; without one, the dart has no position. The bot's darts stay."""
        slots = self.training.visit_slots()
        if not 1 <= dart <= len(slots):
            raise ActionRefused("no_dart", dart=str(dart))
        place = slots[dart - 1]
        kind, index = self.manual.sources[place]
        if kind == "extra" and self.manual.extras[index].dart.get("bot"):
            raise ActionRefused("bot_dart")
        self.manual.correct(place, segment, position)

    def _check_bot(self) -> None:
        """Nobody enters a dart for the bot."""
        if self.practice.bot_up:
            raise ActionRefused("bot_turn")

    def throw_dart(
        self, segment: dict[str, Any], position: tuple[float, float] | None = None
    ) -> None:
        """A dart entered by hand, as if the board had detected it there: also
        with manual entry off, for a dart that the cameras missed."""
        self._check_bot()
        if self.practice.bull_follower is not None:
            # The next player's dart, beside the one that is in the board already.
            self.manual.beside = Extra({**segment, "manual": True}, position, 0)
            return
        if len(self.training.visit()) >= BOT_DARTS:
            raise ActionRefused("visit_full")
        self.manual.add(segment, position, "manual")

    def enter_visit(
        self,
        state: dict[str, Any],
        points: int,
        darts: int | None = None,
        at_double: int | None = None,
        checkout: bool = False,
    ) -> None:
        """An X01 visit entered as its score, or with `checkout` as the checkout
        of what is left, while the board in `state` holds no darts of the visit:
        the darts entered by hand in the visit so far give way to it. The visit
        ends once it was followed, see AutodartsGamesCoordinator.async_enter_visit."""
        # A visit by its score stands for darts the board never sees, so it
        # needs manual entry, unlike a single dart the cameras missed.
        if not self.practice.manual_entry:
            raise ActionRefused("manual_entry_off")
        self._check_bot()
        if self.manual.board_darts(state):
            raise ActionRefused("visit_on_board")
        try:
            visit = self.practice.score_visit(points, darts, at_double, checkout)
        except VisitRefused as err:
            raise ActionRefused(err.key, **err.placeholders) from err
        self.manual.extras = []
        self.training.make_room(len(visit))
        for dart in visit:
            self.manual.add(dart, None, "manual")

    def next_player(self, now: datetime) -> list[Announcement]:
        """End the visit without pulling the darts; without darts, pass."""
        if self.training.visit() or self.manual.extras:
            self.manual.end_visit()
            return []
        if self.practice.passes():
            # Booked like a visit: a pass can end a party game's last round.
            self._book_visit("manual", now, empty=True)
            return self.drain()
        raise ActionRefused("empty_visit")

    def remove_dart(self, dart: int) -> None:
        """Take a dart out of the current visit, as if it was never thrown: a
        dart the board saw twice, or a miss it read while the darts were
        pulled. The bot's darts stay."""
        slots = self.training.visit_slots()
        if not 1 <= dart <= len(slots):
            raise ActionRefused("no_dart", dart=str(dart))
        place = slots[dart - 1]
        kind, index = self.manual.sources[place]
        if kind == "extra" and self.manual.extras[index].dart.get("bot"):
            raise ActionRefused("bot_dart")
        self.manual.remove(place)
        self.training.remove_dart(place)

    def undo_visit(self, now: datetime) -> list[Announcement]:
        """Take the last visit of a player back as the current visit, with the
        game as it was before; the bot's visits after it are undone, too, and so are
        darts thrown since that count for no game. While that visit is on the board,
        the next undo takes the one before it back instead."""
        checkpoint, aside = self._undoable(), self._aside
        darts = self.training.undo_visit(aside) if checkpoint else None
        if checkpoint is None or darts is None:
            raise ActionRefused("undo_unavailable")
        for _ in range(aside + 1):
            self._undo.pop()
        if checkpoint.tournament is not None:
            # The match is played on, and its result leaves the table or the bracket.
            director, _ = self._seat()
            director.rewind(checkpoint.tournament)
            self.practice.hold = False
            self.fixtures += 1
        # Booked again once it ends, the visit must not count twice.
        self.progress.rewind(checkpoint.progress)
        self.plans.rewind(checkpoint.plan)
        self._reports.rewind(checkpoint.reports)
        self.records.rewind(checkpoint.records)
        self.practice.rewind(checkpoint.practice, darts, checkpoint.positions, now)
        self.manual.replay(darts, checkpoint.positions)
        undone = {
            "darts": len(darts),
            "score": points(darts, self.bull_mode),
            "segments": [dart["name"] or hit_key(dart) for dart in darts],
            "game": self.practice.kind,
            **self.practice.throws(),
        }
        return [("visit_undone", undone, "manual")]

    # -- the bot -----------------------------------------------------------------

    def bot_step(self) -> None:
        """The bot's next dart, or the end of its visit once it is over."""
        if not self._bot_throw():
            self.manual.end_visit()

    def _bot_throw(self) -> bool:
        """The bot's next dart; False once its visit is over."""
        practice = self.practice
        aim = practice.bot_aim(self.manual.bot_darts())
        if aim is None:
            return False
        dart, position = self.bot.throw(
            aim.bed,
            practice.bot_throws,
            cricket=practice.bot_marks,
            three_in_a_bed=aim.easy,
            closer=practice.bot_closer,
        )
        self.manual.add(dart, position, "bot")
        return True

    def _finish_bot(
        self, data: dict[str, Any], state: dict[str, Any], now: datetime
    ) -> None:
        """The bot throws the rest of its visit at once and ends it, before the
        new darts on the board count for the next player."""
        before = self.manual.held(state)
        while self._bot_throw():
            self._track(data, self.manual.apply(before), "bot", now)
        self.manual.end_visit()
        self._track(data, self.manual.apply(before), "bot", now)
