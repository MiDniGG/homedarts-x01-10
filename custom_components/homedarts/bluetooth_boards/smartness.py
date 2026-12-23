"""The boards of Smartness: soft-tip boards with Bluetooth LE that the Smartness
app connects, such as the Turbo Charger 4.0 of Carromco and the Smart Tec of
Sunflex.

They advertise themselves as ``Smartness1`` and notify every hit as one byte,
with the codes of a DARTSLIVE Home (see dartslive.py); 0x65 is the button NEXT.

The protocol is the one that the online-dart project of GittiMcHub documents
for these boards. It publishes no licence, so this module takes only the facts
of the protocol from it, in code of its own.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from .dartslive import bed_of_code
from .model import BUTTON, BoardModel, Frame

# The service of the serial module HM-10, which many other devices have as well.
SERVICE_UUID = "0000ffe0-0000-1000-8000-00805f9b34fb"
NOTIFY_UUID = "0000ffe1-0000-1000-8000-00805f9b34fb"
# The code of the button NEXT, which ends the visit.
NEXT = 0x65


class SmartnessDecoder:
    """The frames of a board of Smartness, one byte in each notification."""

    def feed(self, data: bytes) -> list[Frame]:
        data = bytes(data)
        bed = None
        if len(data) == 1:
            bed = BUTTON if data[0] == NEXT else bed_of_code(data[0])
        return [Frame(data.hex(" "), bed)]


def _decoder(_options: Mapping[str, Any]) -> SmartnessDecoder:
    return SmartnessDecoder()


SMARTNESS = BoardModel(
    key="smartness",
    name="Smartness board",
    service=SERVICE_UUID,
    decoder=_decoder,
    notify=NOTIFY_UUID,
    names=("Smartness",),
)
