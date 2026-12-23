"""A Unicorn Smartboard: a steel-tip bristle board with sensors and Bluetooth LE.

It advertises itself as ``joofunn Dartboard``, the maker of its electronics, in
both versions of the board. Writing 0x03 to a characteristic of its service
starts the hits, and the lights of its button turn from red to green. A hit
then notifies two bytes: the number, as the board counts it, and the ring, 0
and 1 for the two singles, 2 for the double and 3 for the treble; the bull is
the number 25. The button notifies 0x55 0xAA.

The ring of numbers turns against the sensors, so the board counts its numbers
as if the 15 were beside its button; the options of the entry say which number
is, and the decoder turns every number by as many steps.

The protocol is the one that the kcapp project worked out and documents in the
wiki of kcapp/smartboard, and that pydarts of Sufio reads as well. Neither
publishes a licence, so this module takes only the facts of the protocol from
them, in code of its own.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from ..const import CONF_BUTTON_NUMBER
from .model import BUTTON, BoardModel, Frame

SERVICE_UUID = "0000fff0-0000-1000-8000-00805f9b34fb"
NOTIFY_UUID = "0000fff1-0000-1000-8000-00805f9b34fb"
# The characteristic that starts the hits, and what starts them.
LISTEN_UUID = "0000fff2-0000-1000-8000-00805f9b34fb"
LISTEN = b"\x03"
# The frame of the button.
BUTTON_FRAME = b"\x55\xaa"
# The numbers clockwise from the one the board counts beside its button.
CLOCKWISE = (15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5, 20, 1, 18, 4, 13, 6, 10)
# The number beside the button as the board counts its numbers.
DEFAULT_BUTTON_NUMBER = CLOCKWISE[0]
# The bull, which turns with no ring of numbers.
BULL_NUMBER = 25
# The beds of the rings.
RINGS = {0: "S", 1: "S", 2: "D", 3: "T"}
# The bull in its two rings: the outer bull and the bullseye.
BULLS = {0: "25", 1: "25", 2: "BULL"}


class SmartboardDecoder:
    """The frames of a board whose ring of numbers has the given number beside
    its button."""

    def __init__(self, button_number: int = DEFAULT_BUTTON_NUMBER) -> None:
        self._turn = CLOCKWISE.index(button_number)

    def feed(self, data: bytes) -> list[Frame]:
        data = bytes(data)
        return [Frame(data.hex(" "), self._bed(data))]

    def _bed(self, data: bytes) -> str | None:
        if data == BUTTON_FRAME:
            return BUTTON
        if len(data) != 2:
            return None
        number, ring = data
        if number == BULL_NUMBER:
            return BULLS.get(ring)
        if number not in CLOCKWISE or ring not in RINGS:
            return None
        turned = CLOCKWISE[(CLOCKWISE.index(number) + self._turn) % len(CLOCKWISE)]
        return f"{RINGS[ring]}{turned}"


def button_number(options: Mapping[str, Any]) -> int:
    """The number beside the button in the options of an entry; the board's own
    count for none, or for one that is no number of the board."""
    try:
        number = int(options.get(CONF_BUTTON_NUMBER, DEFAULT_BUTTON_NUMBER))
    except (TypeError, ValueError):
        return DEFAULT_BUTTON_NUMBER
    return number if number in CLOCKWISE else DEFAULT_BUTTON_NUMBER


def _decoder(options: Mapping[str, Any]) -> SmartboardDecoder:
    return SmartboardDecoder(button_number(options))


# Its service is a common one, so Home Assistant knows the board by its name.
SMARTBOARD = BoardModel(
    key="smartboard",
    name="Unicorn Smartboard",
    service=SERVICE_UUID,
    decoder=_decoder,
    notify=NOTIFY_UUID,
    names=("joofunn Dartboard",),
    start=((LISTEN_UUID, LISTEN),),
    rotatable=True,
)
