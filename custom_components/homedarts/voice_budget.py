"""What an engine that may cost may say in a month, and what it has said: the one place that
decides about each sentence that somebody may get a bill for.

An engine has one limit for whatever HomeDarts asks of it: every voice recorded with it, the
names of new players and the samples. A sentence counts before the engine hears it, in the
month of that moment, and the count is on the disk by then: nobody knows whether the provider
also bills what fails, or what a power failure ends. It is mended only by what the provider
itself says that a sentence has cost. Whatever goes wrong, less is said rather than more
(docs/decisions/1102-elevenlabs-through-home-assistants-client.md).

It belongs to the engine and not to a pack: a pack can be copied, deleted and recorded anew,
and the bill stays the same. For the same reason, it outlives the last board, as the packs do.
"""

from __future__ import annotations

import asyncio
import math
from collections.abc import Awaitable, Callable, Iterable, Mapping
from dataclasses import asdict, dataclass, field, replace
from datetime import timedelta
from enum import Enum, StrEnum
from pathlib import Path
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN
from .pack_files import Mark, Voice, read_mark
from .voices import async_home, voice_folder

BOOKS: HassKey[Books] = HassKey(f"{DOMAIN}_voice_budget")
# Sent when a provider refuses a voice, and when it speaks with one again.
VOICE_NOTED = f"{DOMAIN}_voice_noted"
STORAGE_KEY = f"{DOMAIN}.voice_budget"
# The repair for an automation that records without a limit.
UNLIMITED = "voice_unlimited"
# How many characters an engine may say in a month where nobody has set a limit: samples,
# words for the speakers, and the names of new players where somebody said yes to them.
STANDARD = 500
# The highest limit that somebody can set.
MOST = 100_000_000
# The seconds after which the account is asked again, which is free.
_LOOK_AGAIN = 60
# The seconds in which the account may not have counted yet what it has said, and before the
# turn of its month in which it may count something in the next one: its clock is another
# than ours, a sentence takes a moment, and what a task knows of the turn may be a minute old.
_LATE = 300
# A day is that long before the turn while the account is silent, as nobody confirms our clock
# then, and so long after it a month is surely over.
_DAY = 86_400
# The seconds of the shortest month, with a day for a clock that is a little off, and of the
# longest.
_SHORT, _LONG = 27 * _DAY, 31 * _DAY
# An evening of the show ends at this hour of the morning.
DAWN = 6
# A clock that was once more than a year ahead closes no month for good. No provider answers
# to one that is as far behind: its certificate isn't valid yet.
_FAR = 400 * _DAY


class Why(Enum):
    """Why an engine is asked for something."""

    # Somebody asked for a recording in the settings, or for a sample.
    TAP = "tap"
    SAMPLE = "sample"
    # An automation that names its engine.
    ACTION = "action"
    # By themselves: the name of a new player, and what a pack lacks.
    NAME = "name"
    GROWS = "grows"
    # Whole sentences with the names of an evening, see voice_takes.py.
    SHOW = "show"
    # What the caller says right now on the speakers of a board, where no recording has it.
    LIVE = "live"


# What may be said without a limit. A recording in the settings always needs one, and so does
# whatever a pack gets by itself.
_WITHOUT = {
    **dict.fromkeys((Why.SAMPLE, Why.NAME, Why.LIVE), STANDARD),
    Why.ACTION: math.inf,
}


# Why a recording pauses, and the same where it goes on without a tap.
_LATER = {
    "voice_pack_limit": "voice_pack_limit_later",
    "voice_pack_no_credits": "voice_pack_no_credits_later",
    "voice_pack_stopped": "voice_pack_stopped_later",
}


class PausedError(HomeAssistantError):
    """A recording that is over for now, as its engine has said what it may: what is there
    stays, and the rest comes later, with a tap."""

    def __init__(self, key: str, **values: str) -> None:
        super().__init__(
            translation_domain=DOMAIN,
            translation_key=key,
            translation_placeholders=values,
        )
        self._told = key, values

    def by_itself(self) -> PausedError:
        """The same where the rest comes without a tap."""
        key, values = self._told
        return PausedError(_LATER[key], **values)


class NoRoomError(PausedError):
    """The limit of an engine has no room for the next sentence, so nobody has asked the
    engine for it."""

    def __init__(self, why: Why, limit: float) -> None:
        key = "voice_sample_limit" if why is Why.SAMPLE else "voice_pack_limit"
        super().__init__(key, limit=str(round(limit)))


class OutOfCreditsError(PausedError):
    """The account has no credits left for the next sentence."""

    def __init__(self) -> None:
        super().__init__("voice_pack_no_credits")


class Refusal(StrEnum):
    """Why nobody asks for anything in a voice without a tap: its provider has it no more, or
    not for this account, or has said that it switches it off on a day that is over. What it
    says of the last one, nobody knows, and it may speak in another voice."""

    GONE = "gone"
    DENIED = "denied"
    OVER = "over"


_REFUSALS = {
    Refusal.GONE: "voice_gone",
    Refusal.DENIED: "voice_denied",
    Refusal.OVER: "voice_over",
}


class VoiceRefusedError(HomeAssistantError):
    """A voice is refused, and would be the next time as well. What was recorded with it
    stays, and the other voices of its provider speak."""

    def __init__(self, refusal: Refusal) -> None:
        super().__init__(translation_domain=DOMAIN, translation_key=_REFUSALS[refusal])
        self.refusal = refusal


@dataclass(frozen=True)
class Allowance:
    """What somebody allows an engine in a month, and what it has said. A `limit` of 0
    allows nothing, and None is that of nobody. `names` are those of new players and `grows`
    is what a pack lacks, each without a tap. `spent` counts until the month turns, `until`,
    in seconds, which is 0 before the first sentence; `told` is whether the account said so.
    `before` was said in the month before by a clock that nobody could confirm: it counts
    again in a month of the account that ends before `upto`. `late` was said around the turn
    that the account has told, so it counts in both months: the next one begins with it.
    `month` counts the months.
    `show` is how much of the limit whole sentences may use in one evening, 0 for none, and
    `shown` what they have used in the one that ends at `dawn`. `refused` are the voices that
    the provider has refused, by their identifier, or by that and the model where another one
    may do, see _keys: nobody asks for one again without a tap."""

    limit: int | None = None
    names: bool = False
    grows: bool = False
    spent: float = 0
    until: float = 0
    told: bool = False
    before: float = 0
    upto: float = 0
    late: float = 0
    month: int = 0
    show: int = 0
    shown: float = 0
    dawn: float = 0
    refused: Mapping[str, Refusal] = field(default_factory=dict)

    def refusal(self, voice: Voice, model: str | None) -> Refusal | None:
        """Why the provider refuses a voice, None for one that it speaks with."""
        known = (self.refused.get(key) for key in _keys(voice, model))
        return next(filter(None, known), None)

    def bound(self, why: Why, cap: float = math.inf) -> float:
        """How many characters the engine may say in the month for something."""
        yes = {Why.NAME: self.names, Why.GROWS: self.grows, Why.SHOW: self.show > 0}
        if not yes.get(why, True):
            return 0
        limit = _WITHOUT.get(why, 0) if self.limit is None else self.limit
        return min(limit, cap)

    def room(self, why: Why, cap: float = math.inf) -> float:
        """How many of them are left."""
        left = self.bound(why, cap) - self.spent
        return min(left, self.show - self.shown) if why is Why.SHOW else left


def _keys(voice: Voice, model: str | None) -> tuple[str, str]:
    """What the refusal of a voice is kept under: that of the voice, which it has no more
    with any model, and that of the voice with a model, which a plan may lack. An automation
    names no model, and nobody knows which one its engine has taken, so that is one of its
    own."""
    one = voice.voice or ""
    return one, f"{one} {model or ''}"


@dataclass(frozen=True)
class Receipt:
    """What a sentence was counted with, in which month, in which evening of the show, 0 for
    one of no show, and whether it counts in the next month as well."""

    key: str
    characters: float
    month: int
    dawn: float = 0
    late: bool = False


@dataclass(frozen=True)
class Terms:
    """What a character costs, when the month of the account turns, and what it has left
    until then, each None where nobody knows."""

    price: float = 1
    turns: float | None = None
    left: float | None = None


class Purse:
    """Pays for what one task has an engine say. `look` asks the account for its terms,
    `cap` is how far the month may go for this task, also where the limit is higher, and
    `said` what its sentences have been counted with so far. What the account has left holds
    as the limit does: one that goes on after that sends a bill for it."""

    def __init__(
        self,
        hass: HomeAssistant,
        engine: str,
        look: Callable[[], Awaitable[Terms]] | None = None,
        cap: float = math.inf,
    ) -> None:
        self._books = books(hass)
        self._engine = engine
        self._look = look
        self._cap = cap
        self._terms = Terms()
        # When the account was asked for its terms.
        self._looked = math.inf
        # How far the month may go by what the account has left.
        self._has = math.inf
        self.said: float = 0

    async def _known(self) -> Terms:
        """The terms of now: a long recording goes on into the next month of the account,
        whose clock may be another than ours."""
        clock = dt_util.utcnow().timestamp()
        looked = self._looked <= clock < self._looked + _LOOK_AGAIN
        if self._look is not None and not looked:
            before = await self.async_allowance()
            # What the account may not know of yet, as it is on its way.
            unknown = self._books.on_its_way(self._engine)
            self._terms = await self._look()
            self._looked = clock
            await self._reach_of_account(before, unknown)
        return self._terms

    async def _reach_of_account(self, before: Allowance, unknown: float) -> None:
        """How far the month may go by what the account has left."""
        now = await self._now(self._terms)
        # In the month that the account means: it may have turned since.
        spent = _turned(before, self._terms.turns, True).spent - unknown
        left = self._terms.left
        has = None if left is None else spent + left
        self._has = self._books.lowest(self._engine, now.month, has)

    async def async_allowance(self) -> Allowance:
        """What the engine may say right now, before the account has told anything."""
        return await self._now(Terms())

    async def _now(self, terms: Terms) -> Allowance:
        return await self._books.async_of(self._engine, terms.turns, sure=True)

    async def async_reach(self, sentences: Iterable[tuple[str, Why]]) -> int:
        """How many of some sentences the engine may say, as far as anybody knows before
        the first one."""
        terms, reached, cost = await self._known(), 0, 0.0
        allowed = await self._now(terms)
        for words, why in sentences:
            cost += len(words) * terms.price
            if cost > min(allowed.room(why, self._cap), self._has - allowed.spent):
                break
            reached += 1
        return reached

    async def async_pay(self, words: str, why: Why) -> Receipt:
        """Count a sentence that the engine is about to hear, or refuse it."""
        terms = await self._known()
        receipt = await self._books.async_pay(
            self._engine,
            len(words) * terms.price,
            why,
            cap=self._cap,
            has=self._has,
            turns=terms.turns,
        )
        self.said += receipt.characters
        return receipt

    async def async_settle(self, receipt: Receipt, cost: float | None) -> None:
        """A sentence is over: count it with what its provider says that it has cost, if it
        does."""
        self._books.arrived(receipt)
        if cost is not None:
            self.said += cost - receipt.characters
            await self._books.async_settle(receipt, cost)


@callback
def books(hass: HomeAssistant) -> Books:
    """The one book about all engines."""
    return hass.data.setdefault(BOOKS, Books(hass))


class Books:
    """What every engine may say and has said. Nobody else reads or writes it, and one
    question comes after the other, so two browsers, an automation and a new player together
    get no more than one of them."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._lock = asyncio.Lock()
        self._store = self._disk()
        self._engines: dict[str, Allowance] | None = None
        # What was counted for sentences that the engines are saying right now.
        self._open: list[Receipt] = []
        # How far the month of each account may go, by the lowest answer of the last minutes,
        # with that month and the time of the answer.
        self._had: dict[str, tuple[int, float, float]] = {}

    @callback
    def lowest(self, engine: str, month: int, has: float | None) -> float:
        """How far a month may go by its account, which `has` said right now, None where it
        said nothing. It may count later than we do, so for some minutes the lowest answer
        holds, whichever task asked for it."""
        key, clock = self._key(engine), dt_util.utcnow().timestamp()
        of, low, at = self._had.get(key, (month, math.inf, clock))
        if of != month:
            low = math.inf
        if has is None or (has > low and 0 <= clock - at < _LATE):
            return low
        self._had[key] = month, has, clock
        return has

    @callback
    def on_its_way(self, engine: str) -> float:
        """What was counted for the sentences that an engine is saying right now."""
        key = self._key(engine)
        return sum(one.characters for one in self._open if one.key == key)

    @callback
    def arrived(self, receipt: Receipt) -> None:
        """A sentence was said, or failed."""
        self._open = [one for one in self._open if one is not receipt]

    def _disk(self) -> Store[dict[str, Any]]:
        return Store(self._hass, 1, STORAGE_KEY, private=True, atomic_writes=True)

    async def async_of(
        self, engine: str, turns: float | None = None, *, sure: bool = False
    ) -> Allowance:
        """What an engine may say, and what it has said this month. `turns` is when the month
        of the account ends, where it tells. Whoever is about to pay has to be `sure` that a
        month is over; the settings show the next one at once."""
        async with self._lock:
            known = (await self._known()).get(self._key(engine), Allowance())
            return _turned(known, turns, sure)

    async def async_allow(self, engine: str, **changes: Any) -> None:
        """Change what an engine may say, from its next sentence on. What it has said this
        month counts on; only a sentence begins a new one, which asks the account for it."""
        async with self._lock:
            known = (await self._known()).get(self._key(engine), Allowance())
            await self._keep(self._key(engine), replace(known, **changes))
        if changes.get("limit") is not None:
            ir.async_delete_issue(self._hass, DOMAIN, f"{UNLIMITED}_{engine}")

    async def async_note(
        self, voice: Voice, model: str | None, refusal: Refusal | None
    ) -> None:
        """Remember that the provider refuses a voice, or that it no longer does. Each
        answer takes the place of what was known of the voice, and of it with the model."""
        async with self._lock:
            key, (one, with_model) = self._key(voice.engine), _keys(voice, model)
            now = (await self._known()).get(key, Allowance())
            refused = {
                name: why
                for name, why in now.refused.items()
                if name not in (one, with_model)
            }
            if refusal:
                refused[one if refusal is Refusal.GONE else with_model] = refusal
            if refused != now.refused:
                await self._keep(key, replace(now, refused=refused))
                async_dispatcher_send(self._hass, VOICE_NOTED)

    @callback
    def suggest(self, engine: str) -> None:
        """Suggest a limit, as an automation records without one."""
        ir.async_create_issue(
            self._hass,
            DOMAIN,
            f"{UNLIMITED}_{engine}",
            is_fixable=False,
            severity=ir.IssueSeverity.WARNING,
            translation_key=UNLIMITED,
            translation_placeholders={"engine": engine},
        )

    async def async_pay(
        self,
        engine: str,
        characters: float,
        why: Why,
        *,
        cap: float = math.inf,
        has: float = math.inf,
        turns: float | None = None,
    ) -> Receipt:
        """Count a sentence that an engine is about to hear, or refuse it. `has` is how far
        the credits of the account reach, and `turns` when its month ends, where it tells."""
        async with self._lock:
            key = self._key(engine)
            now = _turned((await self._known()).get(key, Allowance()), turns, True)
            if characters > now.room(why, cap):
                raise NoRoomError(why, now.bound(why, cap))
            if characters > has - now.spent:
                raise OutOfCreditsError
            shows = why is Why.SHOW
            late = _near_turn(now, _DAY if turns is None else _LATE)
            now = replace(now, spent=now.spent + characters)
            if shows:
                now = replace(now, shown=now.shown + characters)
            if late:
                now = replace(now, late=now.late + characters)
            await self._keep(key, now)
            dawn = now.dawn if shows else 0
            receipt = Receipt(key, characters, now.month, dawn, late)
            self._open.append(receipt)
            return receipt

    async def async_settle(self, receipt: Receipt, cost: float) -> None:
        """Count a sentence with what its provider says that it has cost."""
        async with self._lock:
            now = (await self._known())[receipt.key]
            more = cost - receipt.characters
            same = now.month == receipt.month
            # A sentence of the last month gives nothing back in this one.
            if more > 0 or (more and same):
                spent = max(0, now.spent + more)
                tonight = more if receipt.dawn == now.dawn else 0
                shown = max(0, now.shown + tonight)
                late = max(0, now.late + (more if same and receipt.late else 0))
                now = replace(now, spent=spent, shown=shown, late=late)
                await self._keep(receipt.key, now)

    def _key(self, engine: str) -> str:
        """An engine as Home Assistant knows it for good: somebody may rename it."""
        entity = er.async_get(self._hass).async_get(engine)
        return entity.id if entity else engine

    async def _keep(self, key: str, now: Allowance) -> None:
        """In mind first: whatever ends the writing, nothing is said twice for one count.
        Home Assistant only logs a disk that takes nothing, so what is there is read again:
        nobody says what a restart would forget."""
        engines = await self._known()
        engines[key] = now
        count = {one: asdict(allowance) for one, allowance in engines.items()}
        await self._store.async_save(count)
        if await self._disk().async_load() != count:
            raise HomeAssistantError(
                translation_domain=DOMAIN, translation_key="voice_pack_not_counted"
            )

    async def _known(self) -> dict[str, Allowance]:
        if self._engines is None:
            kept = await self._store.async_load()
            self._engines = (
                await self._earlier()
                if kept is None
                else {key: _read(one) for key, one in kept.items()}
            )
        return self._engines

    async def _earlier(self) -> dict[str, Allowance]:
        """What the packs of 2.21 allow, which kept it themselves: the names of new
        players, unless somebody said no to them for one of the voices."""
        found = voice_folder(self._hass)
        if found is None:
            return {}
        home = await async_home(self._hass)
        engines: dict[str, Allowance] = {}
        month = dt_util.now().strftime("%Y-%m")
        for mark in await self._hass.async_add_executor_job(_marks, found[1], home):
            if mark.voice is None or mark.names is None:
                continue
            key, old = self._key(mark.voice.engine), mark.budget
            now = engines.get(key, Allowance(names=True, until=_month_end()))
            engines[key] = replace(
                now,
                names=now.names and old.names > 0,
                spent=now.spent + (old.spent if old.month >= month else 0),
            )
        return engines


def _marks(voices: Path, home: str) -> list[Mark]:
    """What every recorded pack keeps; runs in the executor."""
    folders = sorted(voices.iterdir()) if voices.is_dir() else []
    return [mark for folder in folders if (mark := read_mark(folder, home))]


def _read(kept: Any) -> Allowance:
    """An allowance of the storage. What nobody can count with allows nothing."""
    later = dict.fromkeys(("before", "upto", "late", "shown", "dawn"), 0)
    kept = later | dict(kept if isinstance(kept, Mapping) else {})
    limit, show = kept.get("limit"), kept.get("show")
    numbers = [counted(kept.get(key)) for key in ("spent", "until", *later)]
    if None in numbers:
        return Allowance(limit=0)
    spent, until, before, upto, late, shown, dawn = (number or 0 for number in numbers)
    return Allowance(
        limit if isinstance(limit, int) and limit >= 0 else None,
        kept.get("names") is True,
        kept.get("grows") is True,
        spent,
        until,
        kept.get("told") is True,
        before,
        upto,
        late,
        show=show if isinstance(show, int) and show > 0 else 0,
        shown=shown,
        dawn=dawn,
        refused=_read_refused(kept.get("refused")),
    )


def _read_refused(kept: Any) -> dict[str, Refusal]:
    kept = kept if isinstance(kept, Mapping) else {}
    return {voice: Refusal(why) for voice, why in kept.items() if why in list(Refusal)}


def counted(value: Any) -> float | None:
    """A number that something can be counted with, None for anything else."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def _month_end() -> float:
    """When the next month of the calendar begins."""
    later = dt_util.start_of_local_day().replace(day=1) + timedelta(days=32)
    return dt_util.start_of_local_day(later.replace(day=1)).timestamp()


def _turned(
    now: Allowance, turns: float | None = None, sure: bool = False
) -> Allowance:
    """An allowance as of this moment. A new month begins with nothing said, once the clock
    has passed the turn of the last one: a clock that goes back opens none a second time.
    Where the account tells when it turns, `turns`, it has to have turned as well."""
    clock = dt_util.utcnow().timestamp()
    now = _tonight(now, clock)
    if now.until > clock + _FAR:
        now = replace(now, until=clock + _LONG, told=False)
    if turns is None or abs(turns - clock) > _FAR:
        return _by_clock(now, clock, sure)
    if now.told:
        if turns < now.until and turns - _LATE <= clock:
            # What another task has heard before the turn. With it, the next answer would
            # open the same month once more.
            return now
        # Another turn a little later is that of the same month, as after a change of plan.
        if clock < now.until - _LATE or turns < now.until + _SHORT:
            now = replace(now, until=turns)
            # Far from it, as after a clock that was ahead, nothing was said around it.
            return now if _near_turn(now, _LATE) else replace(now, late=0)
        return replace(now, spent=now.late, until=turns, late=0, month=now.month + 1)
    now = _by_clock(now, clock, sure)
    again = now.before if turns < now.upto else 0
    known = replace(
        now, spent=now.spent + again, until=turns, told=True, before=0, upto=0
    )
    return replace(known, late=now.spent if _near_turn(known, _LATE) else 0)


def _near_turn(now: Allowance, seconds: float) -> bool:
    """Whether the account may count what is said right now in its next month."""
    return now.told and dt_util.utcnow().timestamp() >= now.until - seconds


def _tonight(now: Allowance, clock: float) -> Allowance:
    """The same in the evening of this moment, which ends in the morning. A clock that goes
    back opens no other one, and one that was far ahead closes none for good."""
    if clock < now.dawn <= clock + 2 * _DAY:
        return now
    today = dt_util.start_of_local_day()
    dawns = [day.replace(hour=DAWN) for day in (today, today + timedelta(days=1))]
    dawn = next(dawn for one in dawns if (dawn := one.timestamp()) > clock)
    return replace(now, shown=0 if now.dawn <= clock else now.shown, dawn=dawn)


def _by_clock(now: Allowance, clock: float, sure: bool) -> Allowance:
    """The same where the account says nothing. The month is then that of the calendar, or
    goes on from the last turn that the account has told, and to be `sure` that it is over by
    the clock of the account as well, a day later."""
    if not now.until:
        return replace(now, until=_month_end())
    if clock < now.until + (_DAY if sure and now.told else 0):
        return now
    until = max(_month_end(), now.until + _LONG) if now.told else _month_end()
    return replace(
        now,
        spent=now.late,
        until=until,
        told=False,
        before=now.spent - now.late,
        upto=now.until + (_SHORT if now.told else _LONG),
        late=0,
        month=now.month + 1,
    )
