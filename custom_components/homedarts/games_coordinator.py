"""Play the games of a board in Home Assistant: their timers, store and events.

BoardGames knows nothing of Home Assistant. AutodartsGamesCoordinator brings it
the darts and the actions of Home Assistant, announces the board events it
returns, saves it after a change, and keeps the timers of the games: the end of
an idle session, the next match of a tournament, the bot's darts and the
players' aim models. Two coordinators extend it side by side:
AutodartsLocalCoordinator adds the Board Manager, and AutodartsManualCoordinator
is a dartboard without Autodarts, with no transport at all. Code that needs the
Board Manager asks for AutodartsLocalCoordinator by its type.

The boards of a tournament on several boards find each other by their entries:
the board holding the tournament keeps its timer, starts the matches that are
due on its boards and announces their results.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_CORE_CONFIG_UPDATE
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.core import Event as CoreEvent
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.debounce import Debouncer
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import (
    async_call_later,
    async_track_point_in_utc_time,
    async_track_time_change,
)
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from homeassistant.util import dt as dt_util

from .calls import Caller
from .const import CONF_PLANS, DOMAIN, PLAYER_DELETED, event_signal
from .errors import ActionRefused
from .games import Announcement, BoardGames, Event
from .household import USUAL, VOICE_CHOSEN
from .listeners import heard
from .plans import Plan, own_plans, own_stored
from .positions import Aim
from .quality import RECALIBRATE_RATE, RECOVERED_RATE
from .report import BoardReports
from .storage import BoardStore
from .tournament import TournamentDirector

_LOGGER = logging.getLogger(__name__)
# A tournament match that is due waits this long before it looks again whether
# the board is clear and no other game is played.
FIXTURE_RETRY = timedelta(seconds=5)
# A change of the training session.
SESSION_EVENTS = ("session_started", "session_ended")
# How a board stands that never answered since the start of Home Assistant: like one
# whose detection is stopped, see ManualDarts.
NO_ANSWER = {"running": False, "status": "Stopped", "numThrows": 0, "throws": []}
# The calibration repair when the board itself reports no calibration; when many darts
# need corrections it is calibration_recommended.
CALIBRATION_MISSING = "calibration_missing"


def _work_out(jobs: list[Callable[[], Aim]]) -> list[Aim]:
    """Aim models, in an executor."""
    return [job() for job in jobs]


def board_of(hass: HomeAssistant, key: str) -> AutodartsGamesCoordinator | None:
    """The games of the board of an entry, while it is loaded."""
    entry = hass.config_entries.async_get_entry(key)
    board = getattr(getattr(entry, "runtime_data", None), "local", None)
    if isinstance(board, AutodartsGamesCoordinator) and board.loaded:
        return board
    return None


def _boards(hass: HomeAssistant) -> list[AutodartsGamesCoordinator]:
    """The games of every board that is loaded."""
    return _coordinators(
        hass, [entry.entry_id for entry in hass.config_entries.async_entries(DOMAIN)]
    )


@callback
def board_deleted(hass: HomeAssistant, key: str, stored: object) -> None:
    """A board deleted from Home Assistant leaves its tournaments on several
    boards for good: a board it played matches for gives its match back for
    another board, and the boards of the tournament it held, in `stored`, go
    back to their practice settings."""
    held = TournamentDirector()
    held.restore(stored.get("tournament") if isinstance(stored, dict) else None)
    guests = held.guests()
    for board in _boards(hass):
        games = board.games
        if key in games.tournament.guests():
            games.tournament.vacate(key)
            board._moved()
            board._schedule_fixture()
        elif (
            games.key in guests and games.host is None and not games.tournament.running
        ):
            held.release(games.practice, games.key)
            board._moved()


def _coordinators(
    hass: HomeAssistant, keys: Iterable[str]
) -> list[AutodartsGamesCoordinator]:
    """The games of the boards of these entries that are loaded."""
    return [board for key in keys if (board := board_of(hass, key)) is not None]


@contextmanager
def refusals() -> Iterator[None]:
    """An action the games refuse fails with the message that says why."""
    try:
        yield
    except ActionRefused as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key=err.key,
            translation_placeholders=err.placeholders or None,
        ) from err


class AutodartsGamesCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """The games of one board in Home Assistant, see the module."""

    # A dartboard without Autodarts, see AutodartsManualCoordinator.
    manual_board = False
    # The model its device shows, such as Granboard for a dartboard without
    # Autodarts that receives the darts of one.
    device_model = "Dart Board"

    def __init__(
        self,
        hass: HomeAssistant,
        board_id: str,
        entry: ConfigEntry,
        update_interval: timedelta | None,
        logger: logging.Logger = _LOGGER,
    ) -> None:
        # The board logs its updates under its own logger, the transport's of
        # AutodartsLocalCoordinator.
        super().__init__(
            hass,
            logger,
            name=f"{DOMAIN}_local",
            config_entry=entry,
            update_interval=update_interval,
            # A poll that changes nothing leaves the entities alone; the data
            # carries a revision that changes with the training and games.
            always_update=False,
            # Show the result of consecutive user actions without a long cooldown.
            request_refresh_debouncer=Debouncer(
                hass, logger, cooldown=1, immediate=True
            ),
        )
        self._entry: ConfigEntry = entry
        self.board_id = board_id
        self.device_name = "Autodarts Board"
        self.event_signal = event_signal(entry.entry_id)
        self.reports = BoardReports(hass, entry.entry_id, self)
        self.games = BoardGames(self.reports, dt_util.now())
        self.games.practice.clock = dt_util.now
        self.games.practice.names_elsewhere = self._names_elsewhere
        self.games.key = entry.entry_id
        self.games.practice.room = self._room
        # The options flow checked them; a hand-edited store may hold anything.
        self.games.plans.custom = own_plans(entry.options.get(CONF_PLANS, [])) or ()
        # Set up and not shut down, for the other boards of a tournament.
        self.loaded = False
        # The words of the callers in the language of Home Assistant.
        self.caller = Caller()
        self.store = BoardStore(hass, entry.entry_id, self.reports, self._stored)
        # The players' aim models are worked out off the event loop; the count
        # rises when a best aim changed, for the attributes of the profiles.
        self._aim_task: asyncio.Task[None] | None = None
        self.aim_revision = 0
        self._fixture_unsub: CALLBACK_TYPE | None = None
        self._settle_task: asyncio.Task[None] | None = None
        self._midnight_unsub: CALLBACK_TYPE | None = None
        self._language_unsub: CALLBACK_TYPE | None = None
        self._idle_unsub: CALLBACK_TYPE | None = None
        self._result_unsub: CALLBACK_TYPE | None = None
        self._mood_unsub: CALLBACK_TYPE | None = None
        self._bot_unsub: CALLBACK_TYPE | None = None
        self._silence_unsub: CALLBACK_TYPE | None = None
        # What the games announce before the entities of the board and the
        # automations listen, see _announce_held; None once they do.
        self._held: list[tuple[str, dict[str, Any], str]] | None = []
        self._held_unsub: CALLBACK_TYPE | None = None
        self._game_error_logged = False
        # Whether the board itself reports a missing or failed calibration
        # (AutodartsLocalCoordinator).
        self.board_uncalibrated = False

    # -- loading, starting and stopping ------------------------------------------

    async def async_load(self) -> None:
        """Restore the stored training, games and reports; before the first
        poll. See BoardStore.async_load."""
        await self._async_load_language()
        await self.store.async_load(self._restore)

    async def _async_load_language(self) -> None:
        """The words of the callers and the names of the bot in the language of Home
        Assistant."""
        await self.caller.async_load(self.hass)
        self.games.practice.bot_names.language = self.hass.config.language

    def _names_elsewhere(self) -> list[str]:
        """The players and the bots of the other boards, for a name of the bot here."""
        return [
            name
            for entry in self.hass.config_entries.async_loaded_entries(DOMAIN)
            if (other := entry.runtime_data.local) and other is not self
            for practice in (other.games.practice,)
            for name in (*practice.known_names, practice.bot_name)
            if name
        ]

    def _restore(self, saved: object) -> None:
        self.games.restore(saved, dt_util.now())
        # What nobody wants to hear again holds for every board, also for one that was
        # away when somebody said so.
        for entry in self.hass.config_entries.async_loaded_entries(DOMAIN):
            self.games.sayings.banned |= entry.runtime_data.local.games.sayings.banned

    def _stored(self) -> dict[str, Any]:
        """What the training store holds."""
        return self.games.stored()

    @callback
    def async_start(self) -> None:
        self.loaded = True
        self._announce_held()
        self._join_boards()
        self._schedule_idle_end()
        self._schedule_result_end()
        self._schedule_mood_end()
        self._schedule_fixture()
        self.reports.async_start()
        if self._midnight_unsub is None:
            # Darts today and the streak change with the date, not with a dart.
            self._midnight_unsub = async_track_time_change(
                self.hass, self._async_new_day, hour=0, minute=0, second=1
            )
        if self._language_unsub is None:
            # The callers speak a new language of Home Assistant at once.
            self._language_unsub = self.hass.bus.async_listen(
                EVENT_CORE_CONFIG_UPDATE, self._async_config_changed
            )
        # The bot goes on with its turn after a restart.
        self._schedule_bot()
        # The best aims of the restored darts.
        self._schedule_aim()

    async def async_shutdown(self) -> None:
        # From now on, no other board of a tournament changes these games.
        self.loaded = False
        if self._settle_task is not None:
            self._settle_task.cancel()
            self._settle_task = None
        left = self.games.leave()
        for board in _coordinators(self.hass, [games.key for games in left]):
            board.async_update_listeners()
        await super().async_shutdown()
        for unsub in (
            self._idle_unsub,
            self._result_unsub,
            self._mood_unsub,
            self._fixture_unsub,
            self._midnight_unsub,
            self._language_unsub,
            self._held_unsub,
        ):
            if unsub:
                unsub()
        self._idle_unsub = self._fixture_unsub = self._midnight_unsub = None
        self._language_unsub = self._held_unsub = self._result_unsub = None
        self._mood_unsub = None
        self._cancel_bot()
        self._cancel_silence()
        await self._async_settle()
        await self.store.async_shutdown()

    async def _async_settle(self) -> None:
        """Wait until nothing changes the games any more, before they are
        saved; a board waits for its reads, see AutodartsLocalCoordinator."""

    @callback
    def _async_new_day(self, _now: datetime) -> None:
        # The plan of the day changes with the date, too.
        self.games.plans.day = dt_util.now().date()
        self.data = {**(self.data or {}), **self.games.snapshots()}
        self.async_update_listeners()

    async def _async_config_changed(self, _event: CoreEvent) -> None:
        await self._async_load_language()
        # The summary of the training report speaks the new language, too.
        self.async_update_listeners()

    # -- events and changes of the games -----------------------------------------

    @callback
    def _announce_held(self) -> None:
        """The entities of the board exist now. What happened before, such as a
        visit whose darts were pulled during a restart of Home Assistant, is
        announced once the automations listen too, and with it a session that
        ended after its idle time meanwhile. Whatever follows until then waits
        behind it, so that the events keep their order; when nothing waits, the
        events come at once."""
        due = self._idle_due()
        if self._held or (due is not None and due <= dt_util.utcnow()):
            self._held_unsub = async_at_started(self.hass, self._release_held)
        else:
            self._held = None

    @callback
    def _release_held(self, _hass: HomeAssistant) -> None:
        held, self._held = self._held or [], None
        for kind, attributes, source in held:
            self._emit(kind, attributes, source)

    def _emit(self, kind: str, attributes: dict[str, Any], source: str) -> None:
        if self._held is not None:
            self._held.append((kind, attributes, source))
            return
        # The words of the callers come with the event, in the language of
        # Home Assistant, which translates no blueprint.
        words = self.caller.words(kind, attributes)
        # Publish the corresponding sensor states before event consumers run.
        self.hass.loop.call_soon(
            async_dispatcher_send,
            self.hass,
            self.event_signal,
            kind,
            {**attributes, **words, "source": source},
        )

    def _play(self, step: Callable[[], list[Announcement]]) -> None:
        """Run a step of the games and do what it asks of Home Assistant:
        announce its events, save a change, and move the timers it moved; a
        step that fails halfway still announces and saves what it did."""
        games = self.games
        revision, fixtures = games.revision, games.fixtures
        try:
            for kind, attributes, source in step():
                self._emit(kind, attributes, source)
        finally:
            for kind, attributes, source in games.drain():
                self._emit(kind, attributes, source)
            if games.revision != revision:
                self.store.save_later()
                self._schedule_idle_end()
                self._schedule_result_end()
                self._schedule_mood_end()
                self._schedule_aim()
            if games.fixtures != fixtures:
                self._schedule_fixture()
            self._report_quality()

    def _guarded(self, action: Callable[[], None]) -> None:
        """A fault in the games must never cost the connection to the board."""
        try:
            action()
        except Exception:
            if self._game_error_logged:
                _LOGGER.debug("Training or practice game failed again", exc_info=True)
            else:
                self._game_error_logged = True
                _LOGGER.exception(
                    "Training or practice game failed; the board stays connected"
                )

    def _follow_visit(
        self, data: dict[str, Any], state: dict[str, Any], source: str
    ) -> None:
        """The games follow the visit, see BoardGames.follow_visit."""
        games = self.games
        if games.interrupts_bot(state):
            # The bot throws the rest of its visit at once.
            self._cancel_bot()
        misses = self._takeout_misses()
        self._play(
            lambda: games.follow_visit(data, state, source, dt_util.now(), misses)
        )
        self._schedule_bot()

    def _state(self) -> dict[str, Any]:
        """The board as it last said, or as it stands before it ever answered."""
        return (self.data or {}).get("local") or NO_ANSWER

    def _takeout_misses(self) -> str | None:
        """Whether a miss the board reads now is a hand pulling a dart; only a
        board that sees hands can tell, see AutodartsLocalCoordinator."""
        return None

    def _refresh(self, source: str) -> None:
        """Follow the visit again after a change made in Home Assistant."""
        data, state = dict(self.data or {}), self._state()
        self._guarded(lambda: self._follow_visit(data, state, source))
        self.data = data
        self.async_update_listeners()

    def _start_without_board(self) -> None:
        """Before a dart of Home Assistant's: the games follow a board that never
        answered from now on. The darts of the first state count for nobody, so
        that state has to come before the dart."""
        if self._state() is NO_ANSWER:
            self._refresh("manual")

    async def _async_changed(
        self,
        events: list[Event] | None = None,
        *,
        ends_visit: bool = False,
        next_match: bool = False,
    ) -> None:
        """Save a change of the session, the game or a setting at once, then
        announce it; ends_visit ends a visit as described at _after_change, and
        next_match is that of a tournament, see BoardGames.changed."""
        announced = self.games.changed(
            events or [], dt_util.now(), next_match=next_match
        )
        await self.store.async_save()
        for kind, attributes in announced:
            self._emit(kind, attributes, "training")
        self.data = {**(self.data or {}), **self.games.snapshots()}
        self._schedule_idle_end()
        self._schedule_result_end()
        self._schedule_mood_end()
        self.async_update_listeners()
        self._after_change(
            ends_visit or any(kind in SESSION_EVENTS for kind, _ in announced)
        )

    @callback
    def _after_change(self, ends_visit: bool = False) -> None:
        """A change of the game or the session ends a visit with darts of Home
        Assistant's, entered by hand, undone or the bot's, and one whose darts are
        left over. A setting that leaves both as they are, such as the daily goal or
        the pause of the bot, leaves the visit too. The bot's next dart waits anew."""
        self._cancel_bot()
        games = self.games
        if (games.manual.extras and ends_visit) or games.left_over:
            games.manual.end_visit()
            self._refresh("manual")
        self._schedule_bot()

    # -- the players' aim models -------------------------------------------------

    @callback
    def _schedule_aim(self) -> None:
        """Work out the aim models of the players whose darts changed. A model
        takes some milliseconds and the search for its best aim some tens, which
        never run on the event loop. Home Assistant starts a task eagerly, so
        one may have ended before it is even returned and kept here."""
        running = self._aim_task is not None and not self._aim_task.done()
        if not running and self.games.progress.stale_aims():
            self._aim_task = self._entry.async_create_task(
                self.hass, self._async_players_aim(), f"{DOMAIN} aim"
            )

    async def _async_players_aim(self) -> None:
        """The players' aim models, until every one knows the newest darts; the
        profiles show a changed best aim."""
        try:
            while logs := self.games.progress.stale_aims():
                aims = await self.hass.async_add_executor_job(
                    _work_out, [log.aim_job() for log in logs]
                )
                changed = [
                    log.store_aim(aim) for log, aim in zip(logs, aims, strict=True)
                ]
                if any(changed):
                    self.aim_revision += 1
                    self.async_update_listeners()
        finally:
            self._aim_task = None

    async def async_aim(self, name: str | None = None) -> dict[str, Any]:
        """The aim model of a player's darts or the session's, for the cards;
        worked out off the event loop when darts came or went since the last."""
        log = self.games.progress.log(name)
        if log.aim_stale:
            log.store_aim(await self.hass.async_add_executor_job(log.aim_job()))
        return log.aim()

    # -- the detection quality ---------------------------------------------------

    def _issue_id(self, name: str) -> str:
        return f"{name}_{self._entry.entry_id}"

    @callback
    def _report_quality(self) -> None:
        """Suggest a calibration while the board reports none or one that failed, or
        while many darts need corrections. Both are one repair, with the same fix."""
        issue = self._issue_id("calibration")
        quality = self.games.quality
        rate = quality.rate
        if self.board_uncalibrated:
            self._suggest_calibration(issue, CALIBRATION_MISSING, None)
        elif quality.enough and rate is not None and rate >= RECALIBRATE_RATE:
            self._suggest_calibration(
                issue, "calibration_recommended", {"rate": f"{rate:.0f}"}
            )
        # A missing calibration is over once the board holds one; a high correction
        # rate only once the rate is low again.
        elif rate is None or rate < RECOVERED_RATE or self._suggests_missing(issue):
            ir.async_delete_issue(self.hass, DOMAIN, issue)

    def _suggests_missing(self, issue: str) -> bool:
        """Whether the open repair says that the board reports no calibration."""
        shown = ir.async_get(self.hass).async_get_issue(DOMAIN, issue)
        return shown is not None and shown.translation_key == CALIBRATION_MISSING

    def _suggest_calibration(
        self, issue: str, reason: str, placeholders: dict[str, str] | None
    ) -> None:
        ir.async_create_issue(
            self.hass,
            DOMAIN,
            issue,
            is_fixable=True,
            severity=ir.IssueSeverity.WARNING,
            translation_key=reason,
            translation_placeholders=placeholders,
            data={"entry_id": self._entry.entry_id},
        )

    # -- the training session ----------------------------------------------------

    async def async_start_session(self) -> None:
        started = self.games.training.start(dt_util.now())
        await self._async_changed([started] if started else [])

    async def async_end_session(self) -> None:
        ended = self.games.training.end("manual", dt_util.now())
        await self._async_changed([ended] if ended else [])

    async def async_new_session(self) -> None:
        await self._async_changed(self.games.training.new_session(dt_util.now()))

    async def async_set_auto_start(self, enabled: bool) -> None:
        self.games.training.auto_start = enabled
        await self._async_changed()

    async def async_set_daily_goal(self, darts: int) -> None:
        self.games.records.set_goal(darts, dt_util.now().date())
        await self._async_changed()

    async def async_set_idle_minutes(self, minutes: int) -> None:
        self.games.training.idle_minutes = minutes
        await self._async_changed()

    def _idle_due(self) -> datetime | None:
        """When a running session ends without darts, if the user wants that."""
        training = self.games.training
        last = dt_util.parse_datetime(training.last_activity or "")
        if not training.active or not training.idle_minutes or last is None:
            return None
        return last + timedelta(minutes=training.idle_minutes)

    @callback
    def _schedule_idle_end(self) -> None:
        if self._idle_unsub:
            self._idle_unsub()
            self._idle_unsub = None
        if (due := self._idle_due()) is not None:
            self._idle_unsub = async_track_point_in_utc_time(
                self.hass, self._async_end_idle, max(due, dt_util.utcnow())
            )

    async def _async_end_idle(self, _now: datetime) -> None:
        self._idle_unsub = None
        due = self._idle_due()
        if due is None or due > dt_util.utcnow():
            # A dart arrived in the meantime and rescheduled the end.
            self._schedule_idle_end()
            return
        # The session ended with its last dart, not when the pause ran out.
        training = self.games.training
        ended = training.end("idle", dt_util.now(), at=training.last_activity)
        await self._async_changed([ended] if ended else [])

    @callback
    def _schedule_result_end(self) -> None:
        """What a training plan brought goes with its evening, see plans.py."""
        if self._result_unsub:
            self._result_unsub()
            self._result_unsub = None
        if (due := self.games.plans.result_ends()) is not None:
            self._result_unsub = async_track_point_in_utc_time(
                self.hass, self._async_end_result, max(due, dt_util.utcnow())
            )

    async def _async_end_result(self, _now: datetime) -> None:
        self._result_unsub = None
        self.games.plans.result = None
        await self._async_changed()

    @callback
    def _schedule_mood_end(self) -> None:
        """The mood of an evening goes with it, see household.py."""
        if self._mood_unsub:
            self._mood_unsub()
            self._mood_unsub = None
        if (due := self.games.household.ends()) is not None:
            self._mood_unsub = async_track_point_in_utc_time(
                self.hass, self._async_end_mood, max(due, dt_util.utcnow())
            )

    async def _async_end_mood(self, now: datetime) -> None:
        self._mood_unsub = None
        self.games.household.usual()
        await self._async_household_changed()

    # -- the practice game and the players ---------------------------------------

    async def async_play(self, game: int | str) -> None:
        """Start an X01 match or a training game, or stop playing with 0."""
        self.games.practice.play(game)
        await self._async_changed()

    async def async_new_leg(self) -> None:
        self.games.practice.new_leg()
        await self._async_changed()

    async def async_delete_player(self, name: str) -> bool:
        """Forget a player profile, see BoardGames.delete_player; False when
        there is no profile by that name."""
        with refusals():
            deleted = self.games.delete_player(name)
        if deleted:
            # The voices forget the name with the others, see voice_recorder.py.
            async_dispatcher_send(self.hass, PLAYER_DELETED, name)
            await self._async_changed()
        return deleted

    async def async_set_sayings(
        self,
        *,
        often: str | None = None,
        cheek: str | None = None,
        children: bool | None = None,
        spared: dict[str, bool] | None = None,
        banned: dict[str, bool] | None = None,
    ) -> None:
        """What the caller has to say besides the numbers, and what not, see
        sayings.Settings; what isn't named stays as it is."""
        settings = self.games.sayings
        settings.often = often or settings.often
        settings.cheek = cheek or settings.cheek
        settings.children = settings.children if children is None else children
        for name, spare in (spared or {}).items():
            settings.spare(name, spare)
        for saying, ban in (banned or {}).items():
            settings.ban(saying, ban)
        await self._async_household_changed()

    async def async_set_household(
        self,
        *,
        mood: str | None = None,
        options: dict[str, Any] | None = None,
        everybody: bool | None = None,
    ) -> None:
        """The mood of the evening, with "usual" for none, and what holds on every
        screen of the board, see household.py; what isn't named stays as it is."""
        household = self.games.household
        # The one that can be refused comes first, so that nothing is half done.
        household.change(options or {})
        if mood == USUAL:
            household.usual()
        elif mood is not None:
            household.choose(mood, dt_util.utcnow())
        if everybody is not None:
            household.everybody = everybody
        await self._async_household_changed()
        if "caller_voice" in (options or {}):
            async_dispatcher_send(self.hass, VOICE_CHOSEN)

    async def _async_household_changed(self) -> None:
        """What the people at the board want to hear and see has changed."""
        self.games.practice.facts.settle(dt_util.now())
        # No visit changes with it, so an undo stays possible.
        self.games.revision += 1
        await self.store.async_save()
        self.data = {**(self.data or {}), **self.games.snapshots()}
        self.async_update_listeners()
        self._schedule_silence()
        self._schedule_mood_end()

    async def async_new_evening(self) -> None:
        """Forget what the evening has brought so far, see evening.py, with the visit
        on the board: the next one begins another evening. The game being played and
        the statistics stay."""
        self.games.new_evening(dt_util.now())
        self.games.household.new_evening()
        self.games.plans.result = None
        await self._async_changed()

    async def async_rename_player(self, name: str, new_name: str) -> None:
        """Rename a player profile or merge it into another, see
        BoardGames.rename_player, and announce it with player_renamed; the same
        name again is no change. A merged player's aim model is worked out anew
        from the darts of both."""
        with refusals():
            renamed = self.games.rename_player(name, new_name, dt_util.now())
        if renamed["old"] == renamed["new"]:
            return
        await self._async_changed()
        self._schedule_aim()
        self._emit("player_renamed", renamed, "training")

    async def async_dress(
        self, name: str | None, place: int, dart: dict[str, str]
    ) -> None:
        """Dress the dart of a player or of the guest in a seat, see PracticeGame.dress.
        It changes no game, so the visit before can still be undone."""
        self.games.practice.dress(name, place, dart, dt_util.now())
        self.games.revision += 1
        await self.store.async_save()
        self.data = {**(self.data or {}), **self.games.snapshots()}
        self.async_update_listeners()

    async def async_link_player(self, name: str, person: str | None) -> bool:
        """Link a player to a person, or unlink with None; False when that fails."""
        profiles = self.games.practice.profiles
        changed = profiles.link(name, person) if person else profiles.unlink(name)
        if changed:
            await self._async_changed()
        return changed

    async def async_set_practice_option(self, option: str, enabled: bool) -> None:
        """See BoardGames.set_practice_option. Without the keypad, nobody could
        go on with a visit entered by hand, so it ends."""
        self.games.set_practice_option(option, enabled)
        await self._async_changed(ends_visit=option == "manual_entry" and not enabled)

    async def async_set_x01_rule(self, rule: str, value: str | int) -> None:
        """See BoardGames.set_x01_rule."""
        self.games.set_x01_rule(rule, value)
        await self._async_changed()

    async def async_set_seat_rule(self, index: int, rule: str, value: str) -> None:
        """See BoardGames.set_seat_rule."""
        self.games.set_seat_rule(index, rule, value)
        await self._async_changed()

    async def async_set_start_score(self, index: int, start: int) -> None:
        """A player's own X01 start score, 0 for the game's; a new match."""
        self.games.practice.set_start(index, start)
        await self._async_changed()

    async def async_set_party_rounds(
        self, golf_holes: int | None = None, count_up_rounds: int | None = None
    ) -> None:
        """Holes of Golf and rounds of Count-Up; the game being played starts anew."""
        self.games.practice.set_rounds(golf_holes, count_up_rounds)
        await self._async_changed()

    async def async_set_party_rule(self, rule: str, value: str | int) -> None:
        """The order of Round the World or the target score of Gotcha; the
        game being played starts anew."""
        self.games.practice.set_party_rule(rule, value)
        await self._async_changed()

    async def async_set_achievements(self, enabled: bool) -> None:
        """Achievements reached while they were off unlock quietly when on again."""
        games = self.games
        games.progress.enable(enabled, games.practice.profiles, dt_util.now())
        await self._async_changed()

    async def async_new_match(self) -> None:
        self.games.practice.new_match()
        await self._async_changed()

    async def async_set_players(self, count: int) -> None:
        """A different number of players starts a new match."""
        self.games.practice.set_players(count)
        await self._async_changed()

    async def async_set_max_players(self, count: int) -> None:
        """The most players of X01, the Cricket and the party games."""
        self.games.practice.set_max_players(count)
        await self._async_changed()

    async def async_set_match_format(
        self, legs: int | None = None, sets: int | None = None
    ) -> None:
        self.games.practice.set_format(legs, sets)
        await self._async_changed()

    async def async_set_player_name(self, index: int, name: str) -> bool:
        """Name a seat, see PracticeGame.rename; whether it took the name. A
        refused name changes nothing but the practice settings from before a
        tournament, which come back with any change of a setting."""
        practice = self.games.practice
        resumes = practice.resume is not None
        named = practice.rename(index, name)
        if named or resumes:
            await self._async_changed()
        return named

    async def async_start_game(self, game: int | str, **setup: Any) -> None:
        """Set up a practice game in one step, see BoardGames.start_game."""
        with refusals():
            self.games.start_game(game, **setup)
        await self._async_changed()

    async def async_rematch(self) -> None:
        """Play the match that has just ended once more, see BoardGames.rematch."""
        with refusals():
            self.games.rematch()
        await self._async_changed()

    @callback
    def offer_bot_name(self, players: list[str], another: bool) -> str | None:
        """The name of the bot in the next match, or another one from now on."""
        name = self.games.practice.offer_bot_name(players, another)
        self.store.save_later()
        return name

    async def async_set_bot(
        self,
        level: int | None = None,
        delay: float | None = None,
        adapts: bool = False,
        mood: str | None = None,
    ) -> None:
        """The bot's level, 0 without the bot, or one that adapts to the players, its
        mood, and the seconds between its darts."""
        practice = self.games.practice
        if mood is not None:
            practice.set_mood(mood)
        if adapts:
            practice.adapt_bot()
        elif level is not None:
            practice.set_bot(level)
        if delay is not None:
            practice.bot_delay = delay
        await self._async_changed()

    # -- training plans ----------------------------------------------------------

    async def async_start_plan(
        self,
        plan: str | None = None,
        name: str | None = None,
        steps: list[Any] | None = None,
        player: str | None = None,
    ) -> None:
        """Start a training plan, see BoardGames.start_plan."""
        with refusals():
            events = self.games.start_plan(dt_util.now(), plan, name, steps, player)
        await self._async_changed(events)

    @property
    def plan_options(self) -> object:
        """The own plans as the options of the board hold them, valid or not."""
        return self._entry.options.get(CONF_PLANS, [])

    async def async_save_plans(self, plans: tuple[Plan, ...]) -> None:
        """Keep these own plans in the options of the board, where the options
        flow keeps them, and use them at once: unlike the options flow, the
        board is not loaded again, so a game or a plan being played goes on."""
        options = {
            key: value
            for key, value in self._entry.options.items()
            if key != CONF_PLANS
        }
        if plans:
            options[CONF_PLANS] = own_stored(plans)
        self.hass.config_entries.async_update_entry(self._entry, options=options)
        self.games.plans.custom = plans
        await self._async_changed()

    async def async_next_plan_step(self) -> None:
        """Skip the step of the training plan being played."""
        with refusals():
            events = self.games.next_plan_step(dt_util.now())
        await self._async_changed(events)

    async def async_stop_plan(self) -> None:
        """Stop the training plan being played and the game of its step."""
        with refusals():
            events = self.games.stop_plan(dt_util.now())
        await self._async_changed(events)

    # -- tournaments -------------------------------------------------------------

    def _devices(self) -> list[dr.DeviceEntry]:
        """The board among the devices of Home Assistant."""
        devices = dr.async_entries_for_config_entry(
            dr.async_get(self.hass), self._entry.entry_id
        )
        return [one for one in devices if (DOMAIN, self.board_id) in one.identifiers]

    def board_name(self) -> str:
        """The name of the board as Home Assistant shows it, for the cards and
        events of a tournament on several boards."""
        names = [device.name_by_user or device.name for device in self._devices()]
        return next((name for name in names if name), self.device_name)

    def _room(self) -> str | None:
        """The area of the board, which the host greets, see host.py."""
        areas = ar.async_get(self.hass)
        found = [
            area.name
            for device in self._devices()
            if device.area_id and (area := areas.async_get_area(device.area_id))
        ]
        return next(iter(found), None)

    async def async_start_tournament(
        self,
        boards: list[AutodartsGamesCoordinator] | None = None,
        **options: Any,
    ) -> None:
        """Draw a tournament and start its first match, see
        TournamentDirector.start; with other boards, a tournament on several
        boards, each of which starts a match at once if one is ready for it."""
        others = [board for board in dict.fromkeys(boards or []) if board is not self]
        with refusals():
            events = self.games.start_tournament(
                dt_util.utcnow(),
                self.board_name(),
                [
                    (board.games.key, board.board_name(), board.games)
                    for board in others
                ],
                **options,
            )
        for board in others:
            board._moved()
        await self._async_tournament(events)

    async def async_stop_tournament(self) -> None:
        """Stop the tournament, on every board of a tournament on several boards."""
        if (host := self._tournament_host()) is not None:
            await host.async_stop_tournament()
            return
        with refusals():
            released = self.games.stop_tournament()
        for board in _coordinators(self.hass, [games.key for games in released]):
            board._moved()
        await self._async_tournament()

    async def async_withdraw_player(self, name: str) -> None:
        """A player leaves the tournament, on whichever of its boards it is asked
        for, or the match on the board, see BoardGames.withdraw_player."""
        if (host := self._tournament_host()) is not None:
            await host.async_withdraw_player(name)
            return
        if self.games.match_on:
            await self._async_leave_match(name)
            return
        with refusals():
            events, freed = self.games.withdraw_player(name, dt_util.utcnow())
        for board in _coordinators(self.hass, [games.key for games in freed]):
            board._moved()
        await self._async_tournament(events)

    async def async_join_tournament(self, name: str) -> None:
        """A player comes back into the tournament or joins it late, on whichever of
        its boards it is asked for, see BoardGames.join_tournament."""
        if (host := self._tournament_host()) is not None:
            await host.async_join_tournament(name)
            return
        with refusals():
            events = self.games.join_tournament(name, dt_util.utcnow())
        await self._async_tournament(events)

    async def _async_leave_match(self, name: str) -> None:
        """A player leaves the match being played, see BoardGames.leave_match. The
        visit that decides the leg is ended first, and the leg with it."""
        games = self.games
        if games.leaves_last(name):
            await self.async_next_player()
            if games.practice.over:
                return
        with refusals():
            self._play(lambda: games.leave_match(name, dt_util.now()))
        self._cancel_bot()
        if games.left_over:
            games.manual.end_visit()
        self._refresh("manual")

    async def async_next_tournament_match(self) -> None:
        """Start the next match without waiting for the pause to end."""
        with refusals():
            self.games.next_tournament_match(dt_util.utcnow())
        await self._async_changed(next_match=True)
        self._schedule_fixture()

    async def async_set_tournament(self, **setup: Any) -> None:
        """A setting of the next tournament; a new pause applies at once."""
        self.games.tournament.configure(**setup)
        await self._async_tournament()

    async def _async_tournament(self, events: list[Event] | None = None) -> None:
        await self._async_changed(events)
        self._schedule_fixture()

    def _tournament_host(self) -> AutodartsGamesCoordinator | None:
        """The board holding the tournament on several boards this board plays
        matches of."""
        host = self.games.host
        return None if host is None else board_of(self.hass, host.key)

    @callback
    def _join_boards(self) -> None:
        """Link the board with the other boards of a tournament on several
        boards after a restart or a reload: the boards of its own tournament,
        and the board whose tournament it plays matches of. A board that was
        deleted meanwhile gives its match back."""
        games = self.games
        for other in _boards(self.hass):
            if games.attach(other.games):
                other._moved()
            elif other.games.attach(games):
                other._schedule_fixture()
        for key in games.tournament.guests():
            if self.hass.config_entries.async_get_entry(key) is None:
                games.tournament.vacate(key)

    @callback
    def _moved(self) -> None:
        """Another board of a tournament on several boards changed the games of
        this board: save and show them, and announce the game it started or
        ended."""
        for kind, attributes, source in self.games.follow_game(dt_util.now()):
            self._emit(kind, attributes, source)
        self.store.save_later()
        self.data = {**(self.data or {}), **self.games.snapshots()}
        self.async_update_listeners()
        self._after_change()

    @callback
    def _schedule_fixture(self) -> None:
        """Time the next match of the tournament. A board playing matches of a
        tournament on several boards leaves that to the board holding it."""
        if (host := self._tournament_host()) is not None:
            host._schedule_fixture()
            return
        if self.games.several_boards and self._settle_task is None:
            # After the step that asked for it, which must not see the games
            # of its board change halfway.
            self._settle_task = self._entry.async_create_task(
                self.hass,
                self._async_settle_boards(),
                f"{DOMAIN} boards",
                eager_start=False,
            )
        self._time_fixture()

    async def _async_settle_boards(self) -> None:
        self._settle_task = None
        self._settle_boards()
        self._time_fixture()

    @callback
    def _time_fixture(self, at: datetime | None = None) -> None:
        if self._fixture_unsub:
            self._fixture_unsub()
            self._fixture_unsub = None
        if at is None and (due := self.games.next_fixture()) is not None:
            at = max(due, dt_util.utcnow())
        if at is not None:
            self._fixture_unsub = async_track_point_in_utc_time(
                self.hass, self._async_fixture_due, at
            )

    @callback
    def _settle_boards(self) -> None:
        """A tournament on several boards that this board holds, after a change:
        the results of the other boards are announced here, every board whose
        next match is due starts it once it is clear, and after the last match
        every board goes back to its settings."""
        games = self.games
        for kind, attributes, source in games.take_board_events():
            self._emit(kind, attributes, source)
        changed = games.settle_boards(dt_util.now())
        others = [board.key for board in changed if board is not games]
        for board in _coordinators(self.hass, others):
            board._moved()
        # The other boards show the results of all of them in their tables.
        for board in _coordinators(self.hass, games.guests):
            board.async_update_listeners()
        if games in changed:
            self._moved()
            return
        self.store.save_later()
        self.data = {**(self.data or {}), **games.snapshots()}
        self.async_update_listeners()

    def _fixture_due(self) -> bool:
        due = self.games.next_fixture()
        return due is not None and due <= dt_util.utcnow()

    async def _async_fixture_due(self, _now: datetime) -> None:
        """The pause is over: the next match starts, or with the takeout of the
        darts still on the board, or once another game is decided. A board
        holding a tournament on several boards starts the matches of every
        board that is clear."""
        self._fixture_unsub = None
        if not self._fixture_due():
            # Woken early, or the pause changed meanwhile.
            self._schedule_fixture()
            return
        if self.games.several_boards:
            self._settle_boards()
            if not self._fixture_due():
                self._time_fixture()
                return
        elif self.games.board_free():
            await self.async_next_tournament_match()
            return
        # The takeout starts it at once; the end of another game is checked again.
        self._time_fixture(dt_util.utcnow() + FIXTURE_RETRY)

    # -- corrections, darts entered by hand and the bot --------------------------

    async def async_correct_dart(
        self,
        dart: int,
        segment: dict[str, Any],
        position: tuple[float, float] | None = None,
    ) -> None:
        """Put a dart of the current visit into another bed, see
        BoardGames.correct_dart."""
        self._start_without_board()
        with refusals():
            self.games.correct_dart(dart, segment, position)
        self._refresh("manual")

    async def async_remove_dart(self, dart: int) -> None:
        """Take a dart out of the current visit, see BoardGames.remove_dart."""
        with refusals():
            self.games.remove_dart(dart)
        self._refresh("manual")

    async def async_throw_dart(
        self, segment: dict[str, Any], position: tuple[float, float] | None = None
    ) -> None:
        """A dart entered by hand, as if the board had detected it there."""
        self._start_without_board()
        with refusals():
            self.games.throw_dart(segment, position)
        self._refresh("manual")

    async def async_enter_visit(
        self,
        points: int,
        darts: int | None = None,
        at_double: int | None = None,
        checkout: bool = False,
    ) -> None:
        """An X01 visit entered as its score, or with `checkout` as the checkout
        of what is left: the darts entered by hand in the visit so far give way to
        it, and the next player throws."""
        self._start_without_board()
        with refusals():
            self.games.enter_visit(self._state(), points, darts, at_double, checkout)
        # Ended at once: without darts, the visit of a dartboard without
        # Autodarts would end before its score is in.
        self._refresh("manual")
        self.games.manual.end_visit()
        self._refresh("manual")

    async def async_next_player(self) -> None:
        """End the visit without pulling the darts; without darts, pass."""
        with refusals():
            self._play(lambda: self.games.next_player(dt_util.now()))
        self._refresh("manual")

    async def async_darts_out(self) -> None:
        """The darts are out of the board: the visit ends, if it has any. Without
        one, the player at the board stays up."""
        if self.games.training.visit():
            await self.async_next_player()

    async def async_undo_visit(self) -> None:
        """Take the last visit of a player back, see BoardGames.undo_visit."""
        with refusals():
            self._play(lambda: self.games.undo_visit(dt_util.now()))
        self._cancel_bot()
        self._refresh("manual")

    @callback
    def _schedule_bot(self) -> None:
        """The bot's next dart, or the end of its visit, after its delay, and not before
        the host has finished at the beginning of a leg, where somebody hears him; for a
        player, what the caller says once they take too long."""
        self._schedule_silence()
        if not self.games.practice.bot_up:
            self._cancel_bot()
        elif self._bot_unsub is None:
            practice = self.games.practice
            delay = practice.bot_pause
            late = heard(self.hass, self._entry.entry_id)
            speaks = practice.facts.speaks(dt_util.now())
            if late is not None and speaks:
                delay = max(delay, speaks + late)
            self._bot_unsub = async_call_later(self.hass, delay, self._bot_step)

    @callback
    def _schedule_silence(self) -> None:
        """When the caller asks for the player at the board, see clock.py."""
        self._cancel_silence()
        if due := self.games.silence(dt_util.now()):
            self._silence_unsub = async_track_point_in_utc_time(
                self.hass, self._break_silence, due
            )

    @callback
    def _cancel_silence(self) -> None:
        if self._silence_unsub:
            self._silence_unsub()
            self._silence_unsub = None

    @callback
    def _break_silence(self, _now: datetime) -> None:
        self._silence_unsub = None
        if self.games.break_silence(dt_util.now()):
            self.store.save_later()
            self.data = {**(self.data or {}), **self.games.snapshots()}
            self.async_update_listeners()
        self._schedule_silence()

    @callback
    def _cancel_bot(self) -> None:
        if self._bot_unsub:
            self._bot_unsub()
            self._bot_unsub = None

    @callback
    def _bot_step(self, _now: datetime) -> None:
        self._bot_unsub = None
        if not self.games.practice.bot_up:
            # A step that was due when the game changed.
            return
        self._start_without_board()
        self.games.bot_step()
        self._refresh("bot")
