"""The connection to one dartboard with Bluetooth, of any make.

BluetoothBoardLink connects through Home Assistant's Bluetooth, so an ESPHome
Bluetooth proxy anywhere in the house reaches the board too. It writes what the
make needs to start its hits, subscribes to their notifications, enters every
dart in the games of the dartboard as the action ``throw_dart`` does, and
passes to the next player at the button, as ``next_player`` does. A board that
goes away, asleep, switched off or out of reach, connects again when Home
Assistant sees it once more, and otherwise on a backoff.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections import deque
from time import monotonic
from typing import TYPE_CHECKING, Any

from bleak.backends.characteristic import BleakGATTCharacteristic
from bleak.exc import BleakError
from bleak_retry_connector import (
    BLEAK_RETRY_EXCEPTIONS,
    BleakClientWithServiceCache,
    establish_connection,
)
from homeassistant.components import bluetooth
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.event import async_call_later

from ..manual import parse_bed
from .model import BUTTON, NOTHING, BoardModel

if TYPE_CHECKING:
    from ..games_coordinator import AutodartsGamesCoordinator

_LOGGER = logging.getLogger(__name__)

# Frames right after a connection are dropped: a board may report its last hit
# again as notifications start, which would count a dart twice.
WARM_UP_SECONDS = 2.0
# A hit in the bed of the last one within this time is that hit again: a board,
# or its way through a proxy, may deliver a frame twice, and a dart may set off
# both singles of its number. Nobody throws two darts this fast, nor presses the
# button twice.
REPEAT_SECONDS = 0.3
# The waits between two attempts to connect: doubling up to five minutes. A
# board that Home Assistant sees again is connected at once.
RETRY_FIRST_SECONDS = 2.0
RETRY_MAX_SECONDS = 300.0
# What Bleak raises for a board that does not answer. Beside its own errors,
# BlueZ and the proxies raise others, such as EOFError once the Bluetooth service
# of the system restarts.
CONNECTION_ERRORS = BLEAK_RETRY_EXCEPTIONS
# How many unknown frames the diagnostics keep, for a tester to report.
UNKNOWN_KEPT = 10
# What the diagnostics count: attempts, frames and what came of them.
COUNTED = (
    "connections",
    "disconnects",
    "failures",
    "frames",
    "darts",
    "buttons",
    "ignored",
    "repeats",
    "refused",
    "warm_up",
)


class BluetoothBoardLink:
    """The connection to one dartboard with Bluetooth, whose darts the
    dartboard without Autodarts receives."""

    def __init__(
        self,
        hass: HomeAssistant,
        entry: ConfigEntry,
        board: AutodartsGamesCoordinator,
        model: BoardModel,
        address: str,
    ) -> None:
        self.hass = hass
        self._entry = entry
        self.board = board
        self.model = model
        self.address = address
        self._decoder = model.decoder(entry.options)
        self._client: BleakClientWithServiceCache | None = None
        self._beds: deque[str] = deque()
        self._unknown: deque[str] = deque(maxlen=UNKNOWN_KEPT)
        # The bed of the last hit that counted, and when it came.
        self._last_hit: tuple[str, float] | None = None
        self._seen_unsub: CALLBACK_TYPE | None = None
        self._retry_unsub: CALLBACK_TYPE | None = None
        self._warm_unsub: CALLBACK_TYPE | None = None
        # How long to wait after the next failed attempt.
        self._wait = RETRY_FIRST_SECONDS
        self._connecting = False
        self._draining = False
        self._stopped = True
        # Whether Home Assistant did not see the board at the last attempt.
        self._away = False
        self._counts = dict.fromkeys(COUNTED, 0)
        self._last_error: str | None = None

    @property
    def connected(self) -> bool:
        return self._client is not None

    @property
    def _name(self) -> str:
        """The board in the log: its make and the dartboard it plays for."""
        return f"{self.model.name} of {self.board.device_name}"

    def diagnostics(self) -> dict[str, Any]:
        """The make, the state and the counts of the connection, without the address."""
        return {
            "model": self.model.key,
            "connected": self.connected,
            "away": self._away,
            **self._counts,
            "last_error": self._last_error,
            # Frames that decode to no bed, for a tester to report.
            "unknown_frames": list(self._unknown),
        }

    # -- connecting --------------------------------------------------------------

    @callback
    def async_start(self) -> None:
        """Connect now, and again whenever Home Assistant sees the board."""
        if "bluetooth" not in self.hass.config.components:
            _LOGGER.warning(
                "Home Assistant's Bluetooth is not set up, so the %s cannot "
                "connect; set up Bluetooth, then reload the integration",
                self._name,
            )
            return
        self._stopped = False
        self._seen_unsub = bluetooth.async_register_callback(
            self.hass,
            self._async_seen,
            bluetooth.BluetoothCallbackMatcher(address=self.address, connectable=True),
            bluetooth.BluetoothScanningMode.PASSIVE,
        )
        self._try_now()

    async def async_stop(self) -> None:
        """Stop connecting, and let the board go."""
        self._stopped = True
        self._beds.clear()
        for unsub in (self._seen_unsub, self._retry_unsub, self._warm_unsub):
            if unsub:
                unsub()
        self._seen_unsub = self._retry_unsub = self._warm_unsub = None
        client, self._client = self._client, None
        if client is not None:
            await _let_go(client)

    @callback
    def _async_seen(
        self,
        _info: bluetooth.BluetoothServiceInfoBleak,
        _change: bluetooth.BluetoothChange,
    ) -> None:
        """The board is back: connect at once, rather than after the wait."""
        if self._away and not (self.connected or self._connecting):
            self._try_now()

    @callback
    def _try_now(self) -> None:
        if self._retry_unsub:
            self._retry_unsub()
            self._retry_unsub = None
        self._connecting = True
        self._entry.async_create_background_task(
            self.hass,
            self._async_connect(),
            f"homedarts {self.model.key} {self.address}",
        )

    @callback
    def _retry_later(self) -> None:
        """Try again after a wait that doubles with every failed attempt."""
        if self._stopped:
            return
        delay = self._wait
        self._wait = min(2 * delay, RETRY_MAX_SECONDS)

        @callback
        def retry(_now: Any) -> None:
            self._retry_unsub = None
            self._try_now()

        self._retry_unsub = async_call_later(self.hass, delay, retry)

    async def _async_connect(self) -> None:
        try:
            await self._async_open()
        finally:
            self._connecting = False

    async def _async_open(self) -> None:
        device = bluetooth.async_ble_device_from_address(
            self.hass, self.address, connectable=True
        )
        self._away = device is None
        if device is None:
            _LOGGER.debug("The %s is out of reach", self._name)
            self._retry_later()
            return
        client: BleakClientWithServiceCache | None = None
        # A frame cut off by the last disconnect must not join the first new one.
        self._decoder = self.model.decoder(self._entry.options)
        try:
            client = await establish_connection(
                BleakClientWithServiceCache,
                device,
                self.board.device_name,
                disconnected_callback=self._disconnected,
                ble_device_callback=lambda: (
                    bluetooth.async_ble_device_from_address(
                        self.hass, self.address, connectable=True
                    )
                    or device
                ),
            )
            for characteristic, value in self.model.start:
                await client.write_gatt_char(characteristic, value)
            await client.start_notify(
                _notify_characteristic(client, self.model), self._notified
            )
            if not client.is_connected:
                # Its disconnection came before the client was the current one.
                raise BleakError("The board went away as its hits started")
        except asyncio.CancelledError:
            # Unloaded meanwhile. A board that stays connected to nobody no longer
            # advertises itself, so the next setup would not find it.
            if client is not None:
                await _let_go(client)
            raise
        except CONNECTION_ERRORS as err:
            self._counts["failures"] += 1
            self._last_error = type(err).__name__
            _LOGGER.debug("The %s did not connect: %s", self._name, err)
            if client is not None:
                await _let_go(client)
            self._retry_later()
            return
        if self._stopped:
            await _let_go(client)
            return
        self._client = client
        self._wait = RETRY_FIRST_SECONDS
        self._counts["connections"] += 1
        self._warm_unsub = async_call_later(self.hass, WARM_UP_SECONDS, self._warmed)
        _LOGGER.info("The %s is connected", self._name)
        self.board.async_update_listeners()

    @callback
    def _warmed(self, _now: Any) -> None:
        self._warm_unsub = None

    @callback
    def _disconnected(self, client: Any) -> None:
        if client is not self._client:
            # A client given up already, or one that never connected.
            return
        self._client = None
        self._counts["disconnects"] += 1
        if self._warm_unsub:
            self._warm_unsub()
            self._warm_unsub = None
        _LOGGER.info("The %s disconnected", self._name)
        self.board.async_update_listeners()
        self._retry_later()

    # -- darts -----------------------------------------------------------------

    @callback
    def _notified(
        self, _characteristic: BleakGATTCharacteristic, data: bytearray
    ) -> None:
        for frame in self._decoder.feed(bytes(data)):
            self._counts["frames"] += 1
            _LOGGER.debug(
                "%s frame %r: %s",
                self.model.name,
                frame.text,
                "unknown" if frame.bed is None else frame.bed or "nothing",
            )
            # Bleak hands over frames before start_notify returns, which starts
            # the warm-up.
            if self._client is None or self._warm_unsub:
                self._counts["warm_up"] += 1
            elif frame.bed is None:
                self._unknown.append(frame.text)
            elif frame.bed == NOTHING:
                self._counts["ignored"] += 1
            elif self._repeated(frame.bed):
                self._counts["repeats"] += 1
                _LOGGER.debug(
                    "The %s sent %s again at once; it counts once",
                    self._name,
                    frame.bed,
                )
            else:
                self._beds.append(frame.bed)
        if self._beds and not self._draining:
            self._draining = True
            self._entry.async_create_background_task(
                self.hass,
                self._async_drain(),
                f"homedarts {self.model.key} darts {self.address}",
            )

    def _repeated(self, bed: str) -> bool:
        """Whether a hit is the last one again, in its bed and at once; one that
        is not becomes the last one."""
        now = monotonic()
        last = self._last_hit
        if last is not None and last[0] == bed and now - last[1] < REPEAT_SECONDS:
            return True
        self._last_hit = (bed, now)
        return False

    async def _async_drain(self) -> None:
        """Enter the hits one after another, in the order the board sent them."""
        try:
            while self._beds:
                await self._async_enter(self._beds.popleft())
        finally:
            self._draining = False

    async def _async_enter(self, bed_name: str) -> None:
        try:
            if bed_name == BUTTON:
                self._counts["buttons"] += 1
                await self.board.async_next_player()
                return
            self._counts["darts"] += 1
            bed = parse_bed(bed_name)
            assert bed is not None  # Every bed of a decoder is one of the actions'.
            await self.board.async_throw_dart(bed)
        except ServiceValidationError as err:
            # As the keypad would be refused: the bot's turn, a full visit, or
            # the button without a dart while the game knows no pass.
            self._counts["refused"] += 1
            _LOGGER.debug(
                "The %s's %s does not count: %s",
                self._name,
                bed_name,
                err.translation_key,
            )


def _notify_characteristic(
    client: BleakClientWithServiceCache, model: BoardModel
) -> BleakGATTCharacteristic:
    """The characteristic of the board's service whose notifications carry the
    hits: the make's own, or else the first that notifies."""
    service = client.services.get_service(model.service)
    characteristics = list(service.characteristics) if service else []
    notifying = [item for item in characteristics if "notify" in item.properties]
    for characteristic in notifying:
        if characteristic.uuid.lower() == model.notify:
            return characteristic
    if notifying:
        return notifying[0]
    raise BleakError(f"No notify characteristic in the service {model.service}")


async def _let_go(client: BleakClientWithServiceCache) -> None:
    """Disconnect, even from a board or a proxy that is gone already."""
    with contextlib.suppress(*CONNECTION_ERRORS):
        await client.disconnect()
