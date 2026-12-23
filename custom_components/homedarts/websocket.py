"""Dart positions for the cards, thousands of them too many for attributes, the
form of a player for the training card, the summary of a match of the history for
the players card, the sounds of a voice pack for the caller of the scoreboard, the
films for its big moments and the clips of the highlights for its replay, the own training plans of a board for the editor of
the training card, and the power and the light of a board for the Board view of the
automatic dashboard."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.translation import async_get_translations

from .calls import speaks
from .const import CONF_BOARD_ID, CONTROL_DOMAINS, DOMAIN
from .films import async_films
from .games_coordinator import AutodartsGamesCoordinator
from .highlights import CLIP_RECORDED, signed
from .plans import (
    MAX_DARTS,
    MAX_NAME,
    MAX_PLANS,
    MAX_ROUNDS,
    MAX_STEPS,
    PlanError,
    own_stored,
    read_plans,
)
from .profiles import NAME_LENGTH
from .voices import PACK_LENGTH, async_voice_pack

if TYPE_CHECKING:
    # Home Assistant 2026.10 validates with probatio and makes "voluptuous" an alias
    # of it, so the types are probatio's; older versions still use voluptuous.
    import probatio as vol
else:
    import voluptuous as vol


@callback
def async_setup_websocket(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_positions)
    websocket_api.async_register_command(hass, ws_form)
    websocket_api.async_register_command(hass, ws_match_summary)
    websocket_api.async_register_command(hass, ws_voice_pack)
    websocket_api.async_register_command(hass, ws_films)
    websocket_api.async_register_command(hass, ws_clips)
    websocket_api.async_register_command(hass, ws_plans)
    websocket_api.async_register_command(hass, ws_save_plans)
    websocket_api.async_register_command(hass, ws_controls)


def _no_board(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    connection.send_error(
        msg["id"], websocket_api.ERR_NOT_FOUND, "No loaded Autodarts board"
    )


def _board(hass: HomeAssistant, device_id: str) -> AutodartsGamesCoordinator | None:
    """The local board of an Autodarts device, if it is loaded."""
    device = dr.async_get(hass).async_get(device_id)
    if device is None:
        return None
    for entry in hass.config_entries.async_entries(DOMAIN):
        local: AutodartsGamesCoordinator | None = (
            entry.runtime_data.local if entry.state is ConfigEntryState.LOADED else None
        )
        if local and (DOMAIN, local.board_id) in device.identifiers:
            return local
    return None


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/positions",
        vol.Required("device_id"): str,
        vol.Optional("player"): vol.All(str, vol.Length(max=NAME_LENGTH)),
        # Only the aim map asks for the aim model, the positions alone cost nothing.
        vol.Optional("aim", default=False): bool,
    }
)
@websocket_api.async_response
async def ws_positions(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The positions of the session's darts, or of a player's last darts, and
    their aim model when asked."""
    board = _board(hass, msg["device_id"])
    if board is None:
        _no_board(connection, msg)
        return
    player = msg.get("player")
    aim = await board.async_aim(player) if msg["aim"] else None
    result = board.games.progress.positions(player)
    connection.send_result(msg["id"], result if aim is None else {**result, "aim": aim})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/form",
        vol.Required("device_id"): str,
        vol.Required("player"): vol.All(str, vol.Length(max=NAME_LENGTH)),
    }
)
@callback
def ws_form(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The form of a named player, whether each skill gets better and what to
    practise next; that of whoever practised alone last is in Practise next."""
    if (board := _board(hass, msg["device_id"])) is None:
        _no_board(connection, msg)
        return
    name, form = board.games.progress.form(msg["player"])
    connection.send_result(msg["id"], {"player": name or None, **form.snapshot()})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/match_summary",
        vol.Required("device_id"): str,
        # The end of the match, as the history lists it.
        vol.Required("ended"): vol.All(str, vol.Length(min=1, max=64)),
    }
)
@callback
def ws_match_summary(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The numbers of the summary of a match of the history, by its end; not
    found for a match the history no longer keeps or keeps without them."""
    board = _board(hass, msg["device_id"])
    summary = board.games.practice.profiles.summary(msg["ended"]) if board else None
    if summary is None:
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_FOUND, "No summary of such a match"
        )
        return
    connection.send_result(msg["id"], {"ended": msg["ended"], **summary})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/voice_pack",
        vol.Required("pack"): vol.All(str, vol.Length(min=1, max=PACK_LENGTH)),
    }
)
@websocket_api.async_response
async def ws_voice_pack(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Every sound of a voice pack by its key, with the addresses the scoreboard
    loads them from with its login; not found for a pack without sounds."""
    sounds = await async_voice_pack(hass, msg["pack"])
    if not sounds:
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_FOUND, "No such voice pack"
        )
        return
    connection.send_result(msg["id"], {"pack": msg["pack"], "sounds": sounds})


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/films"})
@websocket_api.async_response
async def ws_films(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The films of the user for the big moments, with addresses that need no login."""
    connection.send_result(
        msg["id"], await async_films(hass, connection.refresh_token_id)
    )


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/clips"})
@callback
def ws_clips(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Tell of each clip of a highlight once it is recorded, for the replay on the
    scoreboard, with an address that needs no login."""

    @callback
    def recorded(clip: dict[str, Any]) -> None:
        url = signed(hass, clip["url"], connection.refresh_token_id)
        connection.send_event(msg["id"], {**clip, "url": url})

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(
        hass, CLIP_RECORDED, recorded
    )
    connection.send_result(msg["id"])


# The limits of own plans, for the fields of the editor.
PLAN_LIMITS = {
    "plans": MAX_PLANS,
    "steps": MAX_STEPS,
    "name": MAX_NAME,
    "darts": MAX_DARTS,
    "rounds": MAX_ROUNDS,
}


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/plans",
        vol.Required("device_id"): str,
        # The language of the user, for the error; else that of Home Assistant.
        vol.Optional("language"): vol.All(str, vol.Length(min=2, max=35)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_plans(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The own training plans of a board as its options keep them, with their
    limits; for administrators, who change them. Options that are not valid,
    such as a hand-edited store, are refused with the error that tells why, so
    that the editor never offers an empty list that would overwrite them."""
    board = _board(hass, msg["device_id"])
    if board is None:
        _no_board(connection, msg)
        return
    try:
        plans = read_plans(board.plan_options)
    except PlanError as error:
        await _refuse_plans(hass, connection, msg, error)
        return
    connection.send_result(
        msg["id"], {"plans": own_stored(plans), "limits": PLAN_LIMITS}
    )


async def _refuse_plans(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    error: PlanError,
) -> None:
    """Refuse plans with the error of the options that tells which plan and step
    is wrong, in the language of the user, such as German for de-CH, with its
    placeholders filled in."""
    language = speaks(msg.get("language") or hass.config.language)
    texts = await async_get_translations(hass, language, "options", [DOMAIN])
    text = texts.get(f"component.{DOMAIN}.options.error.{error.reason}", error.reason)
    for key, value in error.placeholders().items():
        text = text.replace(f"{{{key}}}", value)
    connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, text)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/save_plans",
        vol.Required("device_id"): str,
        vol.Required("plans"): list,
        # The language of the user, for the error; else that of Home Assistant.
        vol.Optional("language"): vol.All(str, vol.Length(min=2, max=35)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_save_plans(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Keep the own training plans of a board, which the options of the board
    show in YAML as well; an invalid list is refused with an error that tells
    which plan and step is wrong and why."""
    board = _board(hass, msg["device_id"])
    if board is None:
        _no_board(connection, msg)
        return
    try:
        plans = read_plans(msg["plans"])
    except PlanError as error:
        await _refuse_plans(hass, connection, msg, error)
        return
    await board.async_save_plans(plans)
    connection.send_result(msg["id"], {"plans": own_stored(plans)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/controls",
        vol.Required("device_id"): str,
    }
)
@callback
def ws_controls(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The power and the light that the options of a board name, those that are
    set, for the Board view of the automatic dashboard; for every user, as the
    dashboard is, and whether the board is loaded or not, as its options stay.
    Their entity IDs are no secret: every user sees the states of all entities."""
    device = dr.async_get(hass).async_get(msg["device_id"])
    identifiers = device.identifiers if device else set()
    entry = next(
        (
            entry
            for entry in hass.config_entries.async_entries(DOMAIN)
            # A version 1 entry that could not migrate yet may have no board.
            if (DOMAIN, entry.data.get(CONF_BOARD_ID)) in identifiers
        ),
        None,
    )
    if entry is None:
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_FOUND, "No HomeDarts board"
        )
        return
    connection.send_result(
        msg["id"],
        {key: entry.options[key] for key in CONTROL_DOMAINS if entry.options.get(key)},
    )
