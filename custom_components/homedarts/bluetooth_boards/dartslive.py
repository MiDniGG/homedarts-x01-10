"""A DARTSLIVE Home: a soft-tip board with Bluetooth LE.

A hit notifies a frame of five bytes, such as ``a1 03 3d 00 00`` for the
treble 1: the second byte is 0x03 for a hit, the third its code. The codes
count up the rings: 0x01 to 0x14 are the inner singles of 1 to 20, 0x15 to 0x28
the outer singles, 0x29 to 0x3C the doubles and 0x3D to 0x50 the trebles; 0x51
is the outer bull, 0x52 the bullseye and 0x54 the CHANGE button. The boards of
Smartness count their beds with the same codes, see smartness.py.

The frames are those that several projects read alike, among them
dartboard-connector of minimalcorp and dartslive-scorer of drfletcher2k. None
publishes a licence for its code, so this module takes only the facts of the
protocol from them, in code of its own.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from .model import BUTTON, BoardModel, Frame

# The Nordic UART service, which many other devices have as well.
SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
NOTIFY_UUID = "6e40fff6-b5a3-f393-e0a9-e50e24dcca9e"
# The second byte of the frame of a hit.
HIT = 0x03
# The code of the CHANGE button, which ends the visit.
CHANGE = 0x54
# The beds of the rings, in the order of their codes.
RINGS = "SSDT"
NUMBERS = 20
# The bull in its two rings.
BULLS = {0x51: "25", 0x52: "BULL"}


def bed_of_code(code: int) -> str | None:
    """The bed of a code, or None for a code of no bed."""
    if 1 <= code <= len(RINGS) * NUMBERS:
        ring, number = divmod(code - 1, NUMBERS)
        return f"{RINGS[ring]}{number + 1}"
    return BULLS.get(code)


class DartsliveDecoder:
    """The frames of a DARTSLIVE Home, one in each notification."""

    def feed(self, data: bytes) -> list[Frame]:
        data = bytes(data)
        bed = None
        if len(data) >= 3 and data[1] == HIT:
            bed = BUTTON if data[2] == CHANGE else bed_of_code(data[2])
        return [Frame(data.hex(" "), bed)]


def _decoder(_options: Mapping[str, Any]) -> DartsliveDecoder:
    return DartsliveDecoder()


DARTSLIVE = BoardModel(
    key="dartslive",
    name="DARTSLIVE Home",
    service=SERVICE_UUID,
    decoder=_decoder,
    notify=NOTIFY_UUID,
    names=("DARTSLIVE",),
)
