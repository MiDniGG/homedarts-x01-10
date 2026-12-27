"""Where a voice pack is used: the dashboards, automations and scripts that name one, and the
boards on whose page "Sound & show" somebody chose one for all screens."""

from __future__ import annotations

from collections.abc import Container, Iterator
from typing import Any

from homeassistant.components.automation import DATA_COMPONENT as AUTOMATIONS
from homeassistant.components.lovelace.const import LOVELACE_DATA
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.template import is_template_string

from .const import DOMAIN

# The action that records a pack, by which an automation makes a deleted one anew.
RECORDS = f"{DOMAIN}.generate_voice_pack"
# The fields of a card, an automation or a script that name a pack: the caller of the
# cards, the blueprints for the callers and for the walk-on songs, and the actions.
CALLER = "caller_voice"
FIELDS = {CALLER, "voice_pack", "song_pack", "pack"}


@callback
def _chosen(hass: HomeAssistant) -> list[tuple[str, str]]:
    """Every board, with the voice that somebody chose for all its screens, empty where its
    dashboards say which one, see household.py."""
    return [
        (board.board_name(), board.games.household.options.get(CALLER, "").strip())
        for entry in hass.config_entries.async_entries(DOMAIN)
        if entry.state is ConfigEntryState.LOADED
        and (board := entry.runtime_data.local)
    ]


@callback
def boards(hass: HomeAssistant, pack: str) -> list[str]:
    """The boards that have a pack for all their screens, which no dashboard names."""
    return sorted(name for name, voice in _chosen(hass) if voice == pack)


async def async_dashboards(hass: HomeAssistant, pack: str) -> list[str]:
    """The dashboards with a card that speaks with a pack. What every board has for all its
    screens is stronger than what their cards say."""
    if (lovelace := hass.data.get(LOVELACE_DATA)) is None:
        return []
    found = []
    chosen = [voice for _, voice in _chosen(hass)]
    fields = FIELDS - {CALLER} if chosen and all(chosen) else FIELDS
    # A copy: a dashboard may come or go while another one loads.
    for path, dashboard in list(lovelace.dashboards.items()):
        try:
            config = await dashboard.async_load(False)
        except HomeAssistantError:
            # One that Home Assistant makes up has no card of ours.
            continue
        if names(config, pack, fields):
            title = (dashboard.config or {}).get("title")
            found.append(title or f"/{path or 'lovelace'}")
    return sorted(found)


@callback
def automations(hass: HomeAssistant, pack: str) -> list[tuple[str, bool]]:
    """The automations and scripts that name a pack, and whether they record it."""
    return [(name, _records(config, pack)) for name, config in _naming(hass, pack)]


@callback
def speakers(hass: HomeAssistant, pack: str) -> list[str]:
    """Those that speak with it: one may record a pack and say something with it as well."""
    return [
        name
        for name, config in _naming(hass, pack)
        if _speaks(config, pack) or not _records(config, pack)
    ]


@callback
def _naming(hass: HomeAssistant, pack: str) -> list[tuple[str, Any]]:
    """The automations and scripts that name a pack, each with what it does."""
    found = []
    for component in (hass.data.get(AUTOMATIONS), hass.data.get("script")):
        for entity in component.entities if component else ():
            config = getattr(entity, "raw_config", None)
            if names(config, pack) or _may_mean(config, pack):
                state = hass.states.get(entity.entity_id)
                found.append((state.name if state else entity.entity_id, config))
    return found


def _words(config: Any, fields: Container[str] | None = None) -> Iterator[str]:
    """Every text of a dashboard, an automation or a script, however deep, or only those
    of some `fields`. A card whose caller is off keeps the voice that it had, but speaks
    with none."""
    if isinstance(config, dict):
        for key, value in config.items():
            if not isinstance(value, str):
                yield from _words(value, fields)
            elif fields is None or (
                key in fields and (key != CALLER or config.get("caller"))
            ):
                yield value.strip()
    elif isinstance(config, list):
        for one in config:
            if not isinstance(one, str):
                yield from _words(one, fields)
            elif fields is None:
                yield one.strip()


def names(config: Any, pack: str, fields: Container[str] = FIELDS) -> bool:
    """Whether a dashboard, an automation or a script names a pack."""
    return pack in _words(config, fields)


def _open(config: Any) -> bool:
    """Whether a template says which pack is meant."""
    return any(map(is_template_string, _words(config, FIELDS)))


def _may_mean(config: Any, pack: str) -> bool:
    """Whether a template may choose a pack. That is known only as it runs, so the pack counts
    wherever it stands: in a list that the steps go through, say, or in the template."""
    if not _open(config):
        return False
    quoted = f"'{pack}'", f'"{pack}"'
    return any(
        text == pack
        or (is_template_string(text) and any(one in text for one in quoted))
        for text in _words(config)
    )


def _records(config: Any, pack: str) -> bool:
    """Whether one of the steps records a pack that the automation or the script names."""
    return RECORDS in _with(config, pack)


def _speaks(config: Any, pack: str) -> bool:
    """Whether one of them does something else with it."""
    return any(action != RECORDS for action in _with(config, pack))


def _with(config: Any, pack: str) -> Iterator[str]:
    """The actions of the steps, however deep, that name a pack: this one, or one that a
    template chooses."""
    if isinstance(config, dict):
        action = config.get("action", config.get("service"))
        # The list of the steps of an automation may have that name as well.
        if isinstance(action, str) and (names(config, pack) or _open(config)):
            yield action
        for value in config.values():
            yield from _with(value, pack)
    elif isinstance(config, list):
        for one in config:
            yield from _with(one, pack)
