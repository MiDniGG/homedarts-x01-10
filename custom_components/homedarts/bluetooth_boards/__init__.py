"""Dartboards with Bluetooth: their darts on a dartboard without Autodarts.

Experimental until a real board of each make was tested, as a Unicorn
Smartboard was. Each make is a module of its own, with what HomeDarts knows of
it: how Home Assistant's Bluetooth finds it, how it starts to send its hits and
how its notifications become beds. BluetoothBoardLink in link.py connects one
board of any make through Home Assistant's Bluetooth, so an ESPHome Bluetooth
proxy anywhere in the house reaches it too, and enters every dart in the games
of the dartboard as the action throw_dart does.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any, NamedTuple

from homeassistant.components import bluetooth
from homeassistant.core import HomeAssistant, callback

from ..const import CONF_BLUETOOTH, CONF_BLUETOOTH_MODEL, CONF_GRANBOARD
from .dartslive import DARTSLIVE
from .granboard import GRANBOARD
from .model import BoardModel
from .sdb import SDB
from .smartboard import SMARTBOARD
from .smartness import SMARTNESS

# Every make, by its key; the first that matches a device is its model.
MODELS: dict[str, BoardModel] = {
    model.key: model for model in (GRANBOARD, SMARTBOARD, DARTSLIVE, SMARTNESS, SDB)
}


class BluetoothSetting(NamedTuple):
    """The board with Bluetooth of an entry."""

    model: BoardModel
    address: str
    # Whether the entry is a Granboard's from before the other makes, whose
    # data names the Granboard and whose sensor of the connection keeps its ID.
    granboard_only: bool


def configured(data: Mapping[str, Any]) -> BluetoothSetting | None:
    """The board with Bluetooth whose darts the dartboard of the entry
    receives, or None for one without, or of a make this version does not know."""
    if address := data.get(CONF_GRANBOARD):
        return BluetoothSetting(GRANBOARD, str(address), granboard_only=True)
    address = data.get(CONF_BLUETOOTH)
    model = MODELS.get(str(data.get(CONF_BLUETOOTH_MODEL)))
    if address and model:
        return BluetoothSetting(model, str(address), granboard_only=False)
    return None


def board_id(model: BoardModel, address: str) -> str:
    """The board ID of the dartboard of a board with Bluetooth: its model and
    its address without separators, so that the board is set up only once."""
    return f"{model.key}_" + re.sub(r"[^0-9a-z]", "", address.lower())


def model_of(info: bluetooth.BluetoothServiceInfoBleak) -> BoardModel | None:
    """The make of a device that Home Assistant's Bluetooth sees, if it is a
    dartboard that HomeDarts reads."""
    return next((model for model in MODELS.values() if model.matches(info)), None)


@callback
def async_discovered(
    hass: HomeAssistant,
) -> list[tuple[BoardModel, bluetooth.BluetoothServiceInfoBleak]]:
    """The dartboards that Home Assistant's Bluetooth sees now, with their
    makes; none without it."""
    if "bluetooth" not in hass.config.components:
        return []
    return [
        (model, info)
        for info in bluetooth.async_discovered_service_info(hass, connectable=True)
        if (model := model_of(info))
    ]
