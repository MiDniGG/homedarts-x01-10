"""The caller on speakers of Home Assistant: what a scoreboard would play itself comes
out of the media players that a board names.

The scoreboard decides what is said and when, as it does for its own sound, and one of
the open ones leads, see BoardSpeaker. It sends a cue sheet: the parts of the voice one
after the other, the sounds behind them, and how long the play may wait to begin. This
module puts them into one file (mixing.py, speaker_sounds.py) and hands its address to the
speakers. A play that would begin too late is left out as a whole, and nothing here is
waited for by a game.

- No player tells when a sound is heard. How long one takes is measured by ear in the
  settings; until then, DELAYS holds what is known of its kind.
- A player that takes announcements plays the music on, quieter, and brings it back by
  itself. Any other one plays our sound in place of the music: that begins again once the
  caller has been silent for a while, and it is as loud as before, see borrowed.py.
- The address of a sound is random, stays in memory and is gone after two minutes: a
  speaker has no login. Whoever finds it hears one sentence.
- Boards that share a speaker wait for each other, but never longer than a call may. Where
  that is known before, the page that asks says it itself, if it has sound.
"""

from __future__ import annotations

import asyncio
import logging
import math
import secrets
from collections.abc import Callable, Mapping
from contextlib import suppress
from dataclasses import dataclass, field, replace
from datetime import time
from typing import Any

from aiohttp import web
from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.components.media_player import (
    ATTR_MEDIA_ANNOUNCE,
    ATTR_MEDIA_CONTENT_ID,
    ATTR_MEDIA_CONTENT_TYPE,
    ATTR_MEDIA_EXTRA,
    ATTR_MEDIA_VOLUME_LEVEL,
    DATA_COMPONENT,
    SERVICE_PLAY_MEDIA,
    MediaPlayerEntityFeature,
)
from homeassistant.components.media_player import DOMAIN as MEDIA_PLAYER
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import (
    ATTR_ENTITY_ID,
    ATTR_SUPPORTED_FEATURES,
    SERVICE_MEDIA_STOP,
)
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, State, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import (
    async_track_state_change_event,
    async_track_time_change,
)
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .borrowed import Borrowed, Shelf, later
from .const import CONF_SPEAKER, DOMAIN
from .listeners import HEARD, Listener
from .mixing import Behind, Mix, Voice, beeps, mixed, silence, wav
from .speaker_sounds import SoundError, UnknownSound, sounds_of

_LOGGER = logging.getLogger(__name__)

SPEAKER_URL = "/api/homedarts/speaker/{token}.wav"
# Before the media source item of a sound, see media_source.py.
MEDIA = "speaker/"
# How many milliseconds a kind of player takes from the order to the sound, by its
# integration, until somebody has measured it: from its buffer where it is known, else from
# what people report. docs/speakers.md has where each number is from.
DELAYS = {
    "apple_tv": 2500,
    "cast": 1500,
    "dlna_dmr": 2000,
    "esphome": 600,
    "mpd": 700,
    "music_assistant": 2000,
    "sonos": 800,
    "squeezebox": 1000,
    "vlc_telnet": 1300,
}
DELAY = 1500
LONGEST_DELAY = 10_000
# Up to this delay, the sayings go to a speaker, as USUAL of speaker.js has it.
_USUAL = 3000
# How a player that announces is told how loud, from 0 to 100, by its integration, and
# that nobody wants a chime before each call.
_LOUD: Mapping[str, Callable[[int], dict[str, float]]] = {
    "music_assistant": lambda volume: {"announce_volume": volume},
    "sonos": lambda volume: {"volume": volume},
    "squeezebox": lambda volume: {"announce_volume": volume / 100},
}
_NO_CHIME = {"music_assistant": {"use_pre_announce": False}}
# The kinds of players on which a new announcement takes the place of the one that sounds. A
# clip of a Sonos may interrupt another one of low priority, and Home Assistant gives none
# of them any other; ESPHome and a Squeezebox play the new one at once. Music Assistant
# plays one after the other, and of other kinds nobody knows.
_YIELD = {"esphome", "sonos", "squeezebox"}
# An idle speaker may swallow the first moment of a sound, in milliseconds of silence.
_LEAD = 300
# The pause between two plays of different boards, in milliseconds.
_APART = 300
# How long an address holds, and how long a speaker is left alone that failed, in seconds.
HOLDS = 120
RESTS = 60
# How long after its delay a player may take to fetch a sound, and how long after the end
# of a sound it may take to say that it is done, in seconds.
_FETCHES = 6
_ENDS = 15
# So often in a row nobody fetched a sound: the player says it plays, and doesn't.
_MISSED = 2
# After so many seconds without a call, the speaker gets back what the caller borrowed.
_SILENT = 30
_AFTER_TEST = 2
# So many seconds after its end, nothing of a sound is left to be stopped.
_TAIL = 2
# A player that was stopped may refuse the next sound for a moment, such as a HomePod, so it
# gets a second try. All in seconds.
_JUST_STOPPED = 3
_SECOND_TRY = 0.5
# The sounds that have an address, together, in bytes: each lasts for a while, and a film is
# large. The oldest go.
_MOST = 10_000_000
# The beeps of the test, and the milliseconds between two of them.
BEEPS = 4
BEEP_APART = 1000

_SPEAKERS: HassKey[Speakers] = HassKey(f"{DOMAIN}_speakers")


@dataclass(frozen=True)
class Settings:
    """What a board keeps of its speakers: which ones, whether they play everything or
    the caller alone, how loud, None as loud as they are, the engine for words without a
    sound, the quiet hours, whether somebody switched them off at the board, and the
    milliseconds that each one takes, as somebody measured them."""

    speakers: tuple[str, ...] = ()
    everything: bool = True
    volume: int | None = None
    engine: str | None = None
    quiet: tuple[str, str] | None = None
    muted: bool = False
    delays: Mapping[str, int] = field(default_factory=dict)

    @classmethod
    def read(cls, options: Mapping[str, Any]) -> Settings:
        kept = options.get(CONF_SPEAKER) or {}
        quiet = kept.get("quiet")
        return cls(
            speakers=tuple(kept.get("speakers", ())),
            everything=kept.get("everything", True),
            volume=kept.get("volume"),
            engine=kept.get("engine"),
            quiet=(quiet[0], quiet[1]) if quiet else None,
            muted=kept.get("muted", False),
            delays=dict(kept.get("delays", {})),
        )

    def kept(self) -> dict[str, Any]:
        return {
            "speakers": list(self.speakers),
            "everything": self.everything,
            "volume": self.volume,
            "engine": self.engine,
            "quiet": list(self.quiet) if self.quiet else None,
            "muted": self.muted,
            "delays": dict(self.delays),
        }

    def rests(self, now: time) -> bool:
        """Whether it is a quiet hour, also over midnight."""
        if self.quiet is None:
            return False
        begin, end = (time.fromisoformat(at) for at in self.quiet)
        if begin <= end:
            return begin <= now < end
        return now >= begin or now < end


class Play:
    """One sound on its way to a player: what it is, whether the player was told of it, and
    whether it fetched it, and when it is over, on the clock of the loop."""

    def __init__(self, owner: object, sound: bytes, ends: float) -> None:
        self.owner = owner
        self.sound = sound
        self.ends = ends
        self.ordered = False
        self.fetched = False
        # Whether it takes the place of one that the player hasn't ended yet.
        self.follows = False
        # It failed or was taken back: nobody waits for it any more.
        self.over = asyncio.Event()
        self.task: asyncio.Task[None] | None = None


class Player:
    """A media player, for every board that speaks through it."""

    def __init__(self, hass: HomeAssistant, entity_id: str, shelf: Shelf) -> None:
        self.hass = hass
        self.entity_id = entity_id
        self.turn = asyncio.Lock()
        self.play: Play | None = None
        self.missed = 0
        self.failed = False
        # Whether the log knows of it: once until the player plays again is enough.
        self.warned = False
        # When we stopped it last, on the clock of the loop.
        self.stopped = -math.inf
        self.borrowed = Borrowed(self, shelf)

    # -- what it is ----------------------------------------------------------------

    @property
    def state(self) -> State | None:
        state = self.hass.states.get(self.entity_id)
        return None if state is None or state.state == "unavailable" else state

    @property
    def here(self) -> bool:
        return self.state is not None and not self.failed

    @property
    def platform(self) -> str | None:
        entity = er.async_get(self.hass).async_get(self.entity_id)
        return entity.platform if entity else None

    @property
    def volume(self) -> float | None:
        """How loud it is, from 0 to 1. One that is off, such as an idle Chromecast, has
        no volume in its state, but its entity may know it."""
        if (state := self.state) is None:
            return None
        volume: float | None = state.attributes.get(ATTR_MEDIA_VOLUME_LEVEL)
        if volume is None and (component := self.hass.data.get(DATA_COMPONENT)):
            entity = component.get_entity(self.entity_id)
            volume = entity.volume_level if entity else None
        return volume

    def can(self, feature: MediaPlayerEntityFeature) -> bool:
        features = (
            self.state.attributes.get(ATTR_SUPPORTED_FEATURES, 0) if self.state else 0
        )
        return bool(features & feature)

    @property
    def announces(self) -> bool:
        return self.can(MediaPlayerEntityFeature.MEDIA_ANNOUNCE)

    @property
    def stops(self) -> bool:
        """Whether a sound can be taken back. One that a player announces can't: that
        would stop the music."""
        return not self.announces and self.can(MediaPlayerEntityFeature.STOP)

    @property
    def yields(self) -> bool:
        """Whether the next call of a board takes the place of the one before, such as
        while the crowd or the band still plays: always where it isn't announced."""
        return not self.announces or self.platform in _YIELD

    @property
    def louder(self) -> bool:
        """Whether a call can have a volume of its own. A group of Home Assistant doesn't
        tell how loud its members are, so nobody could set them back."""
        if self.state and isinstance(self.state.attributes.get(ATTR_ENTITY_ID), list):
            return False
        if self.announces:
            return self.platform in _LOUD
        return self.can(MediaPlayerEntityFeature.VOLUME_SET)

    @property
    def expected(self) -> int:
        return DELAYS.get(self.platform or "", DELAY)

    # -- playing -------------------------------------------------------------------

    @callback
    def begin(self, play: Play, delay: int, after: float, volume: int | None) -> None:
        """Order a sound, `after` so many seconds. Nobody waits for it."""
        self.borrowed.stay()
        before, self.play = self.play, play
        play.follows = before is not None and before.ends > self.hass.loop.time()
        play.task = self.hass.async_create_background_task(
            self._order(play, before, delay, after, volume), f"{DOMAIN} speaker"
        )

    async def _order(
        self,
        play: Play,
        before: Play | None,
        delay: int,
        after: float,
        volume: int | None,
    ) -> None:
        token = speakers_of(self.hass).address(play)
        try:
            await asyncio.sleep(after)
            play.ordered = True
            if before and before.task and not before.task.done() and self.stops:
                # Such as a HomePod, which takes one sound at a time and says when it ends.
                await self._stop()
                await asyncio.wait([before.task], timeout=1)
            data: dict[str, Any] = {
                ATTR_MEDIA_CONTENT_ID: f"media-source://{DOMAIN}/{MEDIA}{token}",
                ATTR_MEDIA_CONTENT_TYPE: "music",
            }
            if self.announces:
                kind = self.platform or ""
                loud = _LOUD[kind](volume) if volume and kind in _LOUD else {}
                data |= {
                    ATTR_MEDIA_ANNOUNCE: True,
                    ATTR_MEDIA_EXTRA: {**loud, **_NO_CHIME.get(kind, {})},
                }
            else:
                await self.borrowed.async_take(volume)
            later(self.hass, delay / 1000 + _FETCHES, lambda: self._look(play))
            async with asyncio.timeout_at(play.ends + _ENDS):
                await self._tell(play, data)
        except Exception as err:  # Whatever an integration raises, the game goes on.
            play.over.set()
            # One that was stopped for the next sound may complain, too.
            if self.play is play:
                self._fail(str(err) or type(err).__name__)

    async def _tell(self, play: Play, data: dict[str, Any]) -> None:
        try:
            await self.act(SERVICE_PLAY_MEDIA, **data)
        except Exception:
            since = self.hass.loop.time() - self.stopped
            if since > _JUST_STOPPED or self.play is not play:
                raise
            await asyncio.sleep(_SECOND_TRY)
            await self.act(SERVICE_PLAY_MEDIA, **data)

    async def _stop(self) -> None:
        self.stopped = self.hass.loop.time()
        await self.act(SERVICE_MEDIA_STOP)

    async def act(self, service: str, **data: Any) -> None:
        await self.hass.services.async_call(
            MEDIA_PLAYER,
            service,
            {ATTR_ENTITY_ID: self.entity_id, **data},
            blocking=True,
        )

    @callback
    def _look(self, play: Play) -> None:
        """Whether the player ever came for a sound."""
        if play.over.is_set():
            return
        if play.fetched:
            self.missed = 0
            self.warned = False
            return
        self.missed += 1
        if self.missed >= _MISSED:
            self._fail("it never fetched the sound from Home Assistant")

    @callback
    def _fail(self, why: str) -> None:
        """Leave the player alone for a while."""
        _LOGGER.log(
            logging.DEBUG if self.warned else logging.WARNING,
            "The speaker %s didn't play a call, so HomeDarts leaves it alone for %s "
            "seconds: %s",
            self.entity_id,
            RESTS,
            why,
        )
        self.warned = True
        self.play = None
        self.missed = 0
        self._set_failed(True)
        later(self.hass, RESTS, lambda: self._set_failed(False))
        # Nobody speaks here for a while.
        self.borrowed.rest(_AFTER_TEST)

    @callback
    def _set_failed(self, failed: bool) -> None:
        self.failed = failed
        speakers_of(self.hass).changed(self.entity_id)

    async def hush(self, play: Play) -> bool:
        """Take back a sound that the player can stop, or hasn't been told of yet. Returns
        whether nothing of it is heard any more."""
        if play.ordered and not self.stops:
            return False
        self.play = None
        if play.task and not play.fetched:
            play.task.cancel()
        play.over.set()
        if not (self.stops and (play.ordered or play.follows)):
            # Nothing of ours sounds, and the music stays.
            return True
        try:
            await self._stop()
        except Exception as err:  # Then it speaks to the end.
            _LOGGER.debug("%s didn't stop: %s", self.entity_id, err)
            return False
        return True


class BoardSpeaker:
    """The speakers of one board, and the scoreboards that are open for it.

    One of these leads: it sends what is to be said, and all others know that they needn't.
    One that somebody sees comes first, as a browser lets a hidden page sleep, and of those
    one that has a voice for the speaker."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.listeners: list[Listener] = []
        self._unsub: list[CALLBACK_TYPE] = []
        # How often something was taken back: what was asked for before doesn't begin.
        self._hushed = 0

    @property
    def settings(self) -> Settings:
        return Settings.read(self.entry.options)

    @property
    def players(self) -> list[Player]:
        speakers = speakers_of(self.hass)
        return [speakers.player(one) for one in self.settings.speakers]

    def delay(self, player: Player) -> int:
        return self.settings.delays.get(player.entity_id, player.expected)

    # -- who listens ---------------------------------------------------------------

    @callback
    def join(self, listener: Listener) -> CALLBACK_TYPE:
        if not self.listeners:
            self._follow()
        self.listeners.append(listener)
        self.tell()

        @callback
        def leave() -> None:
            self.listeners.remove(listener)
            if self.listeners:
                self.tell()
            else:
                self._unfollow()

        return leave

    @callback
    def _follow(self) -> None:
        settings = self.settings

        @callback
        def tell(*_: object) -> None:
            self.tell()

        self._unsub = [
            async_track_time_change(
                self.hass, tell, hour=at.hour, minute=at.minute, second=0
            )
            for at in map(time.fromisoformat, settings.quiet or ())
        ]
        if settings.speakers:
            self._unsub.append(
                async_track_state_change_event(self.hass, settings.speakers, tell)
            )

    @callback
    def _unfollow(self) -> None:
        for unsub in self._unsub:
            unsub()
        self._unsub = []

    @property
    def leader(self) -> Listener | None:
        able = [one for one in self.listeners if one.controls and one.caller]
        return max(
            able, key=lambda one: (one.visible, one.words, one.sound), default=None
        )

    @callback
    def tell(self) -> None:
        """What each scoreboard has to know, where it changed."""
        leader = self.leader
        told = self.told
        # Without one that leads, nobody says what they play: each screen is for itself.
        told["on"] = told["on"] and leader is not None
        # Whether words come from there at all, whichever voice another screen has.
        told["words"] = told["words"] or (leader is not None and leader.words)
        # Whether a screen says at once what everybody waits for. A page that nobody sees may
        # sleep, such as that of a phone in a pocket: its connection holds on for a while.
        told["aloud"] = any(
            one.caller and one.sound and one.visible for one in self.listeners
        )
        for listener in list(self.listeners):
            now = {
                **told,
                "leads": listener is leader,
                "controls": listener.controls,
            }
            if now != listener.told:
                listener.told = now
                listener.tell(now)

    @property
    def told(self) -> dict[str, Any]:
        settings = self.settings
        here = [player for player in self.players if player.here]
        rests = settings.rests(dt_util.now().time())
        return {
            "chosen": bool(settings.speakers),
            "names": [
                player.state.name if player.state else player.entity_id
                for player in self.players
            ],
            "muted": bool(settings.speakers) and settings.muted,
            "on": bool(here) and not settings.muted and not rests,
            "everything": settings.everything,
            "words": settings.engine is not None,
            "delay": max(map(self.delay, here), default=0),
            "stops": bool(here) and all(player.stops for player in here),
            "yields": bool(here) and all(player.yields for player in here),
        }

    @property
    def heard(self) -> float | None:
        """How many seconds late somebody hears the host, None where nobody does: from the
        speakers, as long as they aren't too slow for him, and otherwise from a page that
        somebody sees, see callPlace() of speaker.js."""
        told, leader = self.told, self.leader
        if told["muted"]:
            return None
        spoken = leader is not None and (told["words"] or leader.words)
        if leader and told["on"] and spoken and told["delay"] <= _USUAL:
            return told["delay"] / 1000 if leader.sayings else None
        return 0 if any(one.hears for one in self.listeners) else None

    @callback
    def set(self, **changes: Any) -> None:
        """Keep what somebody changed, and nothing else: the board goes on."""
        settings = replace(self.settings, **changes)
        self.hass.config_entries.async_update_entry(
            self.entry, options={**self.entry.options, CONF_SPEAKER: settings.kept()}
        )
        if self.listeners:
            self._unfollow()
            self._follow()
            self.tell()

    # -- playing -------------------------------------------------------------------

    async def async_play(
        self,
        voice: list[dict[str, Any]],
        sounds: list[dict[str, Any]],
        *,
        start_by: int,
        language: str,
        pack: str | None = None,
        even: bool = True,
        voice_at: int = 0,
    ) -> dict[str, Any]:
        """Play a cue sheet, or leave it out as a whole where it can't begin in time.

        A part of the voice is the `file` of a pack or `text`, with the silence after it
        (`rest_after`), and the first one begins at `voice_at`. A sound is a `file` of the
        media folder or one that a page `brought`, and begins `at` a millisecond or so many
        `after` a part of the voice, counted from 1; one that `lasts` has faded out by
        then. Both have a `volume` of up to 1. A part that can't be had is left out. So is
        a sound, which the answer names by its place under `missing`; one of a page that is
        gone from memory raises UnknownSound instead: the page brings it again."""
        until = self.hass.loop.time() + start_by / 1000
        hushed = self._hushed
        if not self.told["on"]:
            return {"played": False, "why": "off"}
        if self._in_vain(until):
            return {"played": False, "why": "busy"}
        try:
            async with asyncio.timeout_at(until):
                said, behind = await self._gathered(voice, sounds, language, pack, even)
        except TimeoutError:
            return {"played": False, "why": "late"}
        if not any(part.samples for part in said) and not any(behind):
            return {"played": False, "why": "silent"}
        players = [player for player in self.players if player.here]
        if not players:
            return {"played": False, "why": "off"}
        lead = 0 if all(player.announces for player in players) else _LEAD
        there = [one for one in behind if one]
        mix = await self.hass.async_add_executor_job(mixed, said, there, lead, voice_at)
        answer = await self._begin(players, mix, until, _SILENT, hushed)
        missing = [index for index, one in enumerate(behind) if one is None]
        return {**answer, "missing": missing} if answer["played"] else answer

    async def _gathered(
        self,
        voice: list[dict[str, Any]],
        sounds: list[dict[str, Any]],
        language: str,
        pack: str | None,
        even: bool,
    ) -> tuple[list[Voice], list[Behind | None]]:
        source = sounds_of(self.hass)
        engine = self.settings.engine

        async def part(asked: dict[str, Any]) -> Voice:
            try:
                samples = await (
                    source.async_file(asked["file"], even=even)
                    if "file" in asked
                    else source.async_words(asked["text"], language, engine, pack)
                )
            except HomeAssistantError as err:
                _LOGGER.debug("A part of a call is missing: %s", err)
                return Voice(silence(0))
            return Voice(samples, asked.get("rest_after", 0), asked.get("volume", 1))

        async def sound(asked: dict[str, Any]) -> Behind | None:
            try:
                samples = await (
                    source.async_brought(asked["brought"])
                    if "brought" in asked
                    else source.async_file(asked["file"])
                )
            except UnknownSound:
                raise
            except SoundError as err:
                _LOGGER.debug("A sound is missing: %s", err)
                return None
            after = asked.get("after")
            return Behind(
                samples,
                asked.get("volume", 1),
                asked.get("at", 0),
                after if after and after <= len(voice) else None,
                asked.get("lasts"),
            )

        said = await asyncio.gather(*map(part, voice))
        behind = await asyncio.gather(*map(sound, sounds))
        return said, behind

    async def _begin(
        self,
        players: list[Player],
        mix: Mix,
        until: float,
        silent: float,
        hushed: int,
    ) -> dict[str, Any]:
        """Take the players once they are free, and order the sound from each of them,
        unless somebody took it back meanwhile."""
        loop = self.hass.loop
        taken: list[Player] = []
        try:
            async with asyncio.timeout_at(until):
                # Always in the same order, so that two boards never wait for each other.
                for player in sorted(players, key=lambda one: one.entity_id):
                    await player.turn.acquire()
                    taken.append(player)
                for player in taken:
                    if (play := player.play) and self._waits(play, player):
                        with suppress(TimeoutError):
                            async with asyncio.timeout_at(play.ends):
                                # Whoever takes it back frees the player at once.
                                await play.over.wait()
                        await asyncio.sleep(_APART / 1000)
            sound = await self.hass.async_add_executor_job(wav, mix.samples)
            if hushed != self._hushed:
                return {"played": False, "why": "late"}
            delay = max(map(self.delay, players), default=0)
            volume = self.settings.volume
            for player in players:
                own = self.delay(player)
                # The one that takes longest begins, and all of them are heard together.
                ends = loop.time() + (delay + mix.length) / 1000
                player.begin(Play(self, sound, ends), own, (delay - own) / 1000, volume)
                if not player.announces:
                    player.borrowed.rest(ends - loop.time() + silent)
        except TimeoutError:
            return {"played": False, "why": "busy"}
        finally:
            for player in taken:
                player.turn.release()
        return {
            "played": True,
            "delay": delay,
            "said": mix.said,
            "spoken": mix.spoken,
            "length": mix.length,
        }

    def _waits(self, play: Play, player: Player) -> bool:
        """Whether a sound has to end before the next one: that of another board, and
        any that the next one can't take the place of."""
        ends = play.ends > self.hass.loop.time()
        return ends and (play.owner is not self or not player.yields)

    def _in_vain(self, until: float) -> bool:
        """Whether a speaker is taken for longer than a call can wait, such as by the band
        of another board, while the page that asks could say it itself."""
        leader = self.leader
        return (leader is not None and leader.sound) and any(
            self._waits(play, player) and play.ends > until
            for player in self.players
            if player.here and (play := player.play)
        )

    async def async_hush(self) -> bool:
        """Take back what this board said last, where the speakers can, and what is
        still on its way to them, also to a quick one that waits for a slow one. What is
        over by now is the music again. Returns whether nothing of it is heard any
        more."""
        self._hushed += 1
        now = self.hass.loop.time()
        silent = await asyncio.gather(
            *(
                player.hush(play)
                for player in self.players
                if (play := player.play)
                and play.owner is self
                and play.ends + _TAIL > now
            )
        )
        return all(silent)

    async def async_test(self, entity_id: str) -> dict[str, Any]:
        """Four beeps to tap along with, from one speaker, and after how many
        milliseconds each of them comes in the sound."""
        player = speakers_of(self.hass).player(entity_id)
        if player.state is None:
            return {"played": False, "why": "off"}
        player.failed = False
        lead = 0 if player.announces else _LEAD
        mix = await self.hass.async_add_executor_job(
            lambda: mixed(beeps(BEEPS, BEEP_APART), [], lead)
        )
        until = self.hass.loop.time() + _ENDS
        answer = await self._begin([player], mix, until, _AFTER_TEST, self._hushed)
        return {**answer, "beeps": [BEEP_APART * index for index in range(BEEPS)]}


class Speakers:
    """The players that the boards speak through, and the addresses of what they play."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.boards: dict[str, BoardSpeaker] = {}
        self._players: dict[str, Player] = {}
        self._sounds: dict[str, Play] = {}
        self._shelf = Shelf(hass)

    async def async_restore(self) -> None:
        """What the speakers didn't get back before a restart comes now."""
        for entity_id, things in (await self._shelf.async_load()).items():
            self.player(entity_id).borrowed.restore(things)

    @callback
    def board(self, entry: ConfigEntry) -> BoardSpeaker:
        return self.boards.setdefault(entry.entry_id, BoardSpeaker(self.hass, entry))

    def heard(self, entry_id: str) -> float | None:
        board = self.boards.get(entry_id)
        return board.heard if board else None

    @callback
    def player(self, entity_id: str) -> Player:
        if entity_id not in self._players:
            self._players[entity_id] = Player(self.hass, entity_id, self._shelf)
        return self._players[entity_id]

    @callback
    def changed(self, entity_id: str) -> None:
        """A player failed, or gets another chance."""
        for board in self.boards.values():
            if entity_id in board.settings.speakers:
                board.tell()

    @callback
    def address(self, play: Play) -> str:
        """A name for a sound that nobody guesses, for as long as it takes to play it."""
        token = secrets.token_urlsafe(16)
        self._sounds[token] = play
        while self._size > _MOST and len(self._sounds) > 1:
            del self._sounds[next(iter(self._sounds))]

        @callback
        def forget() -> None:
            self._sounds.pop(token, None)

        later(self.hass, HOLDS, forget)
        return token

    @property
    def _size(self) -> int:
        """How many bytes they are, each sound once for all of its speakers."""
        sounds = {id(play.sound): play.sound for play in self._sounds.values()}
        return sum(map(len, sounds.values()))

    @callback
    def fetch(self, token: str) -> bytes | None:
        play = self._sounds.get(token)
        if play is None:
            return None
        play.fetched = True
        return play.sound


@callback
def speakers_of(hass: HomeAssistant) -> Speakers:
    if _SPEAKERS not in hass.data:
        speakers = hass.data[_SPEAKERS] = Speakers(hass)
        hass.data[HEARD] = speakers.heard
    return hass.data[_SPEAKERS]


class SpeakerView(HomeAssistantView):
    """A sound for a speaker, which has no login: its random name is the key to it."""

    url = SPEAKER_URL
    name = "api:homedarts:speaker"
    requires_auth = False

    async def get(self, request: web.Request, token: str) -> web.Response:
        sound = speakers_of(request.app[KEY_HASS]).fetch(token)
        if sound is None:
            raise web.HTTPNotFound
        return web.Response(
            body=sound, content_type="audio/wav", headers={"Cache-Control": "no-store"}
        )

    # Some players ask what a sound is before they fetch it.
    head = get
