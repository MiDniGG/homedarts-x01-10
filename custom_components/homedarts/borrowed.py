"""What the caller borrows from a speaker, and gives back: how loud it was, and the music that
it played. Only for a player that plays our sound in place of its music; one that takes
announcements does all of this by itself.

- The volume and the music go back on their own: whatever happens to the one, the other
  still comes.
- What has to go back is on the disk until it has, so that a restart loses none of it. A
  player that is away gets it once it is there again.
- A volume that nobody knows is never changed, as nobody could set it back.
- A hand on the volume wins: HomeDarts leaves it alone from then on, until nobody has
  spoken for a while.
"""

from __future__ import annotations

import asyncio
import logging
import math
from collections.abc import Callable, Mapping
from dataclasses import dataclass, replace
from datetime import datetime
from typing import TYPE_CHECKING, Any, NamedTuple

from homeassistant.components.media_player import (
    ATTR_MEDIA_CONTENT_ID,
    ATTR_MEDIA_CONTENT_TYPE,
    ATTR_MEDIA_POSITION,
    ATTR_MEDIA_POSITION_UPDATED_AT,
    ATTR_MEDIA_SEEK_POSITION,
    ATTR_MEDIA_VOLUME_LEVEL,
    SERVICE_PLAY_MEDIA,
    MediaPlayerEntityFeature,
)
from homeassistant.const import SERVICE_MEDIA_SEEK, SERVICE_VOLUME_SET
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HassJob,
    HomeAssistant,
    State,
    callback,
)
from homeassistant.helpers.event import (
    async_call_later,
    async_track_state_change_event,
)
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import DOMAIN

if TYPE_CHECKING:
    from .speakers import Player

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = f"{DOMAIN}.speakers"
# What the address of a sound of ours has in it, wherever a player tells it, and that of
# what Home Assistant says itself, such as that somebody rings the bell.
OURS = "homedarts/speaker/"
_SAID = "/api/tts_proxy/"
# Two volumes are the same up to here, and one that a player rounds to its own steps is
# still what it was told up to there.
_SAME = 0.005
_ROUNDED = 0.07
# For so many seconds, a player may be on its way to a volume, and so long after something
# went back, its state may still be that of before.
_SETTLES = 5
_JUST = 15
# A player that comes back gets its things after so many seconds. One that refuses its
# volume is asked again after a minute, so often.
_THERE = 3
_AGAIN = 60
_TRIES = 5
# Music from so long before the last call, in seconds, surprises whoever is in the room. The
# disk hears of the calls that often.
_OLD = 600
_WRITES = 300


@callback
def later(
    hass: HomeAssistant, seconds: float, then: Callable[[], None]
) -> CALLBACK_TYPE:
    job = HassJob(callback(lambda _now: then()), cancel_on_shutdown=True)
    return async_call_later(hass, seconds, job)


class Music(NamedTuple):
    """What a player played before the caller spoke."""

    content: str
    kind: str | None
    position: float | None


@dataclass
class Loud:
    """How loud a player was `before`, how loud it is for the caller, and as what it tells
    that itself, None until it has; and `since` when, on the clock of the loop."""

    before: float
    ours: float
    seen: float | None = None
    since: float = -math.inf


class Shelf:
    """What the players of this home still have to get back, on the disk."""

    def __init__(self, hass: HomeAssistant) -> None:
        # The address of a sound may open it for a day.
        self._store: Store[dict[str, Any]] = Store(hass, 1, STORAGE_KEY, private=True)
        self._kept: dict[str, Any] = {}

    async def async_load(self) -> dict[str, Any]:
        self._kept = await self._store.async_load() or {}
        return dict(self._kept)

    @callback
    def keep(self, entity_id: str, things: dict[str, Any] | None) -> None:
        """Written at once, and no call waits for the disk."""
        if self._kept.get(entity_id) == things:
            return
        if things is None:
            del self._kept[entity_id]
        else:
            self._kept[entity_id] = things
        self._store.async_delay_save(lambda: self._kept, 0)


def is_ours(state: State) -> bool:
    return OURS in str(state.attributes.get(ATTR_MEDIA_CONTENT_ID))


def _music_of(state: State | None) -> Music | None:
    """The music that plays, where it has an address that the player can be told again: no
    app such as Spotify, and no sound of ours."""
    if state is None or state.state != "playing" or is_ours(state):
        return None
    told = state.attributes
    content = told.get(ATTR_MEDIA_CONTENT_ID)
    if not isinstance(content, str) or _SAID in content:
        return None
    if not content.startswith(("http://", "https://", "media-source://")):
        return None
    return Music(content, told.get(ATTR_MEDIA_CONTENT_TYPE), _place(told))


def _place(told: Mapping[str, Any]) -> float | None:
    """Where a piece of music is by now; None for a stream, which has no place."""
    position = told.get(ATTR_MEDIA_POSITION)
    if not position or not told.get("media_duration"):
        return None
    since = told.get(ATTR_MEDIA_POSITION_UPDATED_AT)
    gone = (
        (dt_util.utcnow() - since).total_seconds() if isinstance(since, datetime) else 0
    )
    return float(position + gone)


def _somebody_plays(state: State) -> bool:
    """Whether somebody has put on something meanwhile, also in an app without an
    address, or holds it."""
    if is_ours(state):
        return False
    there = state.attributes.get(ATTR_MEDIA_CONTENT_ID)
    return state.state in ("playing", "buffering") or (
        state.state == "paused" and bool(there)
    )


class Borrowed:
    """What one player still has to get back."""

    def __init__(self, player: Player, shelf: Shelf) -> None:
        self.player = player
        self.hass = player.hass
        self.shelf = shelf
        self.loud: Loud | None = None
        self.music: Music | None = None
        # When somebody spoke, about.
        self.spoke: float = 0
        # Somebody turned the volume themselves.
        self.turned = False
        self._away = True
        self._tries = 0
        self._back: CALLBACK_TYPE | None = None
        self._follows: CALLBACK_TYPE | None = None
        # What gives it back, what plays the music, and what went back just now, as the
        # player doesn't tell it at once.
        self._giving: asyncio.Task[None] | None = None
        self._playing: asyncio.Task[None] | None = None
        self._gave: tuple[float, Loud | None, Music | None] = (-math.inf, None, None)
        self._turn = asyncio.Lock()

    # -- before a call -------------------------------------------------------------

    async def async_take(self, volume: int | None) -> None:
        """Remember what plays now, and make the player as loud as somebody wants the
        caller, from 0 to 100."""
        async with self._turn:
            await self._take(volume)

    async def _take(self, volume: int | None) -> None:
        halfway = await self._interrupt()
        when, loud, music = self._gave
        just = self.hass.loop.time() - when < _JUST
        state = self.player.state
        playing = _music_of(state)
        if playing is None and self.music is None and just:
            # It had just been told to go on, and may not have begun yet.
            playing = music
        if playing:
            self.music = playing
        now = dt_util.utcnow().timestamp()
        if now - self.spoke > _WRITES:
            self.spoke = now
        self._tries = 0
        if not halfway:
            self._turned_to(self.player.volume)
        if volume is not None and not self.turned:
            # Just after a return, what the player tells may be that of before.
            await self._make(volume / 100, loud if just else None, halfway or just)
        self._keep()

    async def _interrupt(self) -> bool:
        """A call that comes just as something goes back takes it again. Whether it was
        the volume."""
        halfway, playing = (
            task is not None and not task.done()
            for task in (self._giving, self._playing)
        )
        for task in (self._giving, self._playing):
            if task and not task.done():
                task.cancel()
                await asyncio.wait([task])
        if playing:
            # Such as on a HomePod, whose order lasts as long as the music.
            self.player.stopped = self.hass.loop.time()
            self._gave = self.player.stopped, self._gave[1], self._gave[2]
        return halfway

    async def _make(self, ours: float, gave: Loud | None, again: bool) -> None:
        if not self.player.can(MediaPlayerEntityFeature.VOLUME_SET):
            return
        now = self.player.volume
        if self.loud is None:
            before = now
            if gave and (now is None or abs(now - gave.ours) <= _ROUNDED):
                before = gave.before
            if before is None:
                return
            self.loud = Loud(before, ours)
        elif self.loud.seen is None or self.loud.ours != ours or again:
            self.loud = Loud(self.loud.before, ours)
        else:
            return
        self.loud.since = self.hass.loop.time()
        # Before the order: what is on the disk goes back, whatever ends us now.
        self._keep()
        if now is not None and abs(now - ours) < _SAME and not again:
            self.loud.seen = now
            return
        await self._ask(SERVICE_VOLUME_SET, **{ATTR_MEDIA_VOLUME_LEVEL: ours})

    async def _ask(self, service: str, **data: Any) -> bool:
        try:
            await self.player.act(service, **data)
        except Exception as err:  # Whatever an integration raises, the game goes on.
            _LOGGER.debug("%s refuses %s: %s", self.player.entity_id, service, err)
            return False
        return True

    # -- what the player tells meanwhile -------------------------------------------

    @callback
    def _heard(self, event: Event[EventStateChangedData]) -> None:
        if self.player.state is None:
            self._away = True
            return
        if self.loud:
            self._turned_to(self.player.volume)
            self._keep()
        if self._away:
            self._away = False
            self._tries = 0
            if not self._back:
                self.rest(_THERE)

    @callback
    def _turned_to(self, level: float | None) -> None:
        """Whether a volume is still what the player was told, or that of a hand."""
        loud = self.loud
        if loud is None or level is None:
            return
        if loud.seen is not None and abs(level - loud.seen) < _SAME:
            return
        settles = self.hass.loop.time() - loud.since < _SETTLES
        if loud.seen is None or settles:
            # An old word of the player.
            if abs(level - loud.before) < _SAME:
                return
            if abs(level - loud.ours) <= _ROUNDED:
                loud.seen = level
                return
            on_its_way = sorted((loud.before, level, loud.ours))[1] == level
            if on_its_way and settles and loud.seen is None:
                return
        self.loud = None
        self.turned = True

    # -- and after it --------------------------------------------------------------

    @callback
    def stay(self) -> None:
        """Somebody speaks again: nothing goes back yet."""
        if self._back:
            self._back()
            self._back = None

    @callback
    def rest(self, seconds: float) -> None:
        """Everything goes back once nobody has spoken for so long."""
        self.stay()

        @callback
        def back() -> None:
            self._back = None
            self._giving = self.hass.async_create_background_task(
                self._give_back(), f"{DOMAIN} speaker rests"
            )

        self._back = later(self.hass, seconds, back)

    async def _give_back(self) -> None:
        self.turned = False
        state = self.player.state
        # One that is away gets it once it is there again.
        if state is None:
            return
        self._gave = -math.inf, None, None
        self._turned_to(self.player.volume)
        self.turned = False
        if loud := self.loud:
            # What it tells from now on is its own volume, or on the way to that.
            self.loud = replace(loud, seen=None, since=self.hass.loop.time())
            if await self._ask(
                SERVICE_VOLUME_SET, **{ATTR_MEDIA_VOLUME_LEVEL: loud.before}
            ):
                self.loud = None
                self._tries = 0
                self._gave = self.hass.loop.time(), loud, None
            else:
                self._tries += 1
                if self._tries < _TRIES:
                    self.rest(_AGAIN)
        music, self.music = self.music, None
        old = dt_util.utcnow().timestamp() - self.spoke > _OLD
        if music and not old and not _somebody_plays(state):
            self._gave = self.hass.loop.time(), self._gave[1], music
            self._playing = self.hass.async_create_background_task(
                self._play(music), f"{DOMAIN} music"
            )
        self._keep()

    async def _play(self, music: Music) -> None:
        """The music is worth a try, and no more."""
        began = self.hass.loop.time()
        plays = await self._ask(
            SERVICE_PLAY_MEDIA,
            **{
                ATTR_MEDIA_CONTENT_ID: music.content,
                ATTR_MEDIA_CONTENT_TYPE: music.kind or "music",
            },
        )
        # The order of some lasts as long as the music, and then it is over.
        lasted = self.hass.loop.time() - began > _SETTLES
        seeks = self.player.can(MediaPlayerEntityFeature.SEEK)
        if plays and music.position and seeks and not lasted:
            await self._ask(
                SERVICE_MEDIA_SEEK, **{ATTR_MEDIA_SEEK_POSITION: music.position}
            )

    # -- on the disk ---------------------------------------------------------------

    @callback
    def _keep(self) -> None:
        things: dict[str, Any] | None = None
        if self.loud or self.music:
            if not self._follows:
                self._away = self.player.state is None
                self._follow()
            things = {
                "volume": [self.loud.before, self.loud.ours] if self.loud else None,
                "music": list(self.music) if self.music else None,
                "spoke": self.spoke,
            }
        elif self._follows:
            self._follows()
            self._follows = None
        self.shelf.keep(self.player.entity_id, things)

    @callback
    def _follow(self) -> None:
        self._follows = async_track_state_change_event(
            self.hass, self.player.entity_id, self._heard
        )

    @callback
    def restore(self, things: dict[str, Any]) -> None:
        """What this player still has to get from before a restart. A volume that is
        neither ours nor that of before is that of a hand."""
        if volume := things["volume"]:
            self.loud = Loud(*volume)
        if music := things["music"]:
            self.music = Music(*music)
        self.spoke = things["spoke"]
        self._follow()
        if self.player.state is not None:
            self._away = False
            self.rest(_THERE)
