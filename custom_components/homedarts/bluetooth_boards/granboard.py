# SPDX-FileCopyrightText: 2024 Sobassy
# SPDX-FileCopyrightText: 2025 bastiennoel93
# SPDX-License-Identifier: MIT
# The frames of the Granboard in _MATRIX are those that two MIT-licensed apps read,
# gran-app by sobassy and granboard-app by bastiennoel93, so the file carries their
# license beside the one of the project; see
# docs/decisions/0024-granboard-over-home-assistant-bluetooth.md.
"""A Granboard: a soft-tip board with Bluetooth LE.

A hit sends a short ASCII frame on a notify characteristic of the board's
service: the line and the pin of the switch under the bed, such as ``3.4@`` for
the treble 20, and ``BTN@`` for the button beside the board.

The frames are the board's switch matrix as the MIT-licensed Granboard apps of
sobassy (gran-app) and bastiennoel93 (granboard-app) read it; the tests replay
them, and docs/bluetooth.md tells a tester how to check every bed.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from .model import BUTTON, BoardModel, Frame

# The service of the board, which it announces and whose notifications carry the hits.
SERVICE_UUID = "442f1570-8a00-9a28-cbe1-e1d4212d53eb"
# The frames of each number: its inner single, treble, outer single and double.
_MATRIX: dict[int, tuple[str, str, str, str]] = {
    1: ("2.3", "2.4", "2.5", "2.6"),
    2: ("9.1", "9.0", "9.2", "8.2"),
    3: ("7.1", "7.0", "7.2", "8.4"),
    4: ("0.1", "0.3", "0.5", "0.6"),
    5: ("5.1", "5.2", "5.4", "4.6"),
    6: ("1.0", "1.1", "1.3", "4.4"),
    7: ("11.1", "11.2", "11.4", "8.6"),
    8: ("6.2", "6.4", "6.5", "6.6"),
    9: ("9.3", "9.4", "9.5", "9.6"),
    10: ("2.0", "2.1", "2.2", "4.3"),
    11: ("7.3", "7.4", "7.5", "7.6"),
    12: ("5.0", "5.3", "5.5", "5.6"),
    13: ("0.0", "0.2", "0.4", "4.5"),
    14: ("10.3", "10.4", "10.5", "10.6"),
    15: ("3.0", "3.1", "3.2", "4.2"),
    16: ("11.0", "11.3", "11.5", "11.6"),
    17: ("10.1", "10.0", "10.2", "8.3"),
    18: ("1.2", "1.4", "1.5", "1.6"),
    19: ("6.1", "6.0", "6.3", "8.5"),
    20: ("3.3", "3.4", "3.5", "3.6"),
}
# Every frame ends with this byte.
END = b"@"
# More bytes than any frame has without its end are noise, and are dropped.
MAX_FRAME = 16

# The bed of every frame; the inner and the outer single of a number count alike.
FRAMES: dict[str, str] = {
    **{
        frame: f"{prefix}{number}"
        for number, frames in _MATRIX.items()
        for frame, prefix in zip(frames, "STSD", strict=True)
    },
    "8.0": "25",
    "4.0": "BULL",
    "BTN": BUTTON,
}


class GranboardDecoder:
    """The frames in the notifications of the board, whole even when a
    notification splits a frame or carries several."""

    def __init__(self) -> None:
        self._buffer = b""

    def feed(self, data: bytes) -> list[Frame]:
        *frames, rest = (self._buffer + bytes(data)).split(END)
        self._buffer = rest if len(rest) <= MAX_FRAME else b""
        texts = (
            frame.decode("ascii", "replace").strip("\x00\r\n ") for frame in frames
        )
        return [Frame(text, FRAMES.get(text)) for text in texts if text]


def _decoder(_options: Mapping[str, Any]) -> GranboardDecoder:
    return GranboardDecoder()


# Its service is the board's own, so Home Assistant knows the board by it.
GRANBOARD = BoardModel(
    key="granboard",
    name="Granboard",
    service=SERVICE_UUID,
    decoder=_decoder,
)
