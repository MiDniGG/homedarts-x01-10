"""The boards that the app SDBplay connects: soft-tip boards with Bluetooth LE,
such as the Canaveral ED 900 of Decathlon.

They advertise themselves as ``SDB-BT``. A hit notifies a frame of ten bytes:
a counter of four bytes, two more, then the ring, the ones and the tens of the
number and a checksum, the sum of those three. The rings are 0x0A for the inner
single, 0x0B for the treble, 0x0C for the outer single and 0x0D for the double;
0x0C 0x00 0x0E is the outer bull and 0x0D 0x00 0x0F the bullseye. Ring and ones
0x00 are a button: 0xFF in the tens is the button that ends the visit, 0xCC a
long press, 0xDD a cancel and 0xEE a miss or the release of a button, which
enter nothing. A board that sends a frame twice sends it within a second.

The frames are those that dartpunk of aassif reads for the ED 900, and
smart-dartboard of gamma alike. Neither publishes a licence for its code, so
this module takes only the facts of the protocol from them, in code of its own.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Mapping
from typing import Any

from .model import BUTTON, NOTHING, BoardModel, Frame

# The service of many devices, so Home Assistant knows the board by its name.
SERVICE_UUID = "0000fff0-0000-1000-8000-00805f9b34fb"
NOTIFY_UUID = "0000fff1-0000-1000-8000-00805f9b34fb"
LENGTH = 10
# The beds of the rings.
RINGS = {0x0A: "S", 0x0B: "T", 0x0C: "S", 0x0D: "D"}
# Ring, ones and tens of the bull in its two rings.
BULLS = {(0x0C, 0x00, 0x0E): "25", (0x0D, 0x00, 0x0F): "BULL"}
# The tens of the buttons; all but the one that ends the visit enter nothing.
BUTTONS = {0xFF: BUTTON, 0xCC: NOTHING, 0xDD: NOTHING, 0xEE: NOTHING}
# A frame the same as the last one within this time is the same hit again.
REPEAT_SECONDS = 1.0


class SdbDecoder:
    """The frames of a board of SDBplay, one in each notification."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._last: tuple[bytes, float] | None = None

    def feed(self, data: bytes) -> list[Frame]:
        data = bytes(data)
        return [Frame(data.hex(" "), self._bed(data))]

    def _bed(self, data: bytes) -> str | None:
        if len(data) != LENGTH:
            return None
        ring, ones, tens, checksum = data[6:]
        if checksum != (ring + ones + tens) & 0xFF:
            return None
        now = self._clock()
        last, self._last = self._last, (data, now)
        if last is not None and last[0] == data and now - last[1] < REPEAT_SECONDS:
            return NOTHING
        if ring == 0 and ones == 0:
            return BUTTONS.get(tens)
        if bed := BULLS.get((ring, ones, tens)):
            return bed
        number = 10 * tens + ones
        if ring in RINGS and 1 <= number <= 20:
            return f"{RINGS[ring]}{number}"
        return None


def _decoder(_options: Mapping[str, Any]) -> SdbDecoder:
    return SdbDecoder()


SDB = BoardModel(
    key="sdb",
    name="SDB board",
    service=SERVICE_UUID,
    decoder=_decoder,
    notify=NOTIFY_UUID,
    names=("SDB-BT",),
)
