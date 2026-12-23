"""What every dartboard with Bluetooth has in common, whatever its make: how
Home Assistant's Bluetooth knows it, how it starts to send its hits, and how
the notifications of its hits become beds, as the actions name them."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any, Protocol

from homeassistant.components.bluetooth import BluetoothServiceInfoBleak

# The bed of a frame of the button beside the board, which ends the visit.
BUTTON = "BTN"
# The bed of a frame that a board sends for no dart, such as a repeat or the
# release of a button: it is counted, and it enters nothing.
NOTHING = ""


@dataclass(frozen=True)
class Frame:
    """One message of a board: its text, as the log and the diagnostics show it,
    and what it reports: a bed as the actions name it (S20, T20, 25, BULL),
    BUTTON, NOTHING, or None for a frame that is not known."""

    text: str
    bed: str | None


class Decoder(Protocol):
    """The frames in the notifications of one connection to a board: feed takes
    the data of a notification and gives the frames that it completes."""

    def feed(self, data: bytes) -> list[Frame]: ...


@dataclass(frozen=True)
class BoardModel:
    """A make of dartboard with Bluetooth, and how HomeDarts reads it."""

    # The model in the data of an entry and at the start of its board ID.
    key: str
    # The model of its device, and the name an entry gets unless the user
    # chooses another.
    name: str
    # The service of the board whose notifications carry the hits.
    service: str
    # A decoder for each connection, made with the options of the entry.
    decoder: Callable[[Mapping[str, Any]], Decoder]
    # The characteristic that notifies the hits; without one, or where the
    # board has none by this UUID, the first of the service that notifies.
    notify: str | None = None
    # The beginnings of the names that the board advertises, in any case. A
    # board whose service is common to other devices is known by its name; one
    # without names, by its service.
    names: tuple[str, ...] = ()
    # What is written to the board before its hits are subscribed to: the
    # characteristic and the bytes, in this order.
    start: tuple[tuple[str, bytes], ...] = ()
    # Whether the ring of numbers turns against the sensors, so that the
    # options of the entry say which number is beside the button.
    rotatable: bool = False

    def matches(self, info: BluetoothServiceInfoBleak) -> bool:
        """Whether a device that Home Assistant's Bluetooth sees is such a board."""
        if self.names:
            name = (info.name or "").casefold()
            return name.startswith(tuple(prefix.casefold() for prefix in self.names))
        return self.service in (uuid.lower() for uuid in info.service_uuids)
