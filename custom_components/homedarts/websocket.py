"""Dart positions for the cards, thousands of them too many for attributes, the
form of a player for the training card, the summary of a match of the history for
the players card, the sounds of a voice pack for the caller of the scoreboard and what
its settings need to record one, to share it and to load one of somebody else, the films for its big moments and the clips of the
highlights for its replay, the own training plans of a board for the editor of the training
card, the darts of the players as they dress them, the name of the bot in the next match,
the sayings of the caller and what the people at a board want to hear of them, the power
and the light of a board for the Board view of the automatic dashboard, and which cards
Home Assistant serves for a page that stays open."""

from __future__ import annotations

from collections.abc import Awaitable
from dataclasses import asdict
from typing import TYPE_CHECKING, Any
from urllib.parse import quote

from homeassistant.auth.models import User
from homeassistant.auth.permissions.const import POLICY_CONTROL
from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.core import CoreState, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.translation import async_get_translations

from .calls import speaks
from .card import CARD_RESOURCES
from .const import CONF_BOARD_ID, CONTROL_DOMAINS, DOMAIN, LANGUAGES
from .darts import valid
from .deleted_packs import (
    async_delete_pack,
    async_deleted_pack,
    async_deleted_packs,
    async_pack_use,
)
from .elevenlabs import is_off
from .engines import lacks_voices
from .evening import key_of
from .films import async_films
from .games_coordinator import AutodartsGamesCoordinator
from .highlights import CLIP_RECORDED, signed
from .household import CHANGES, USUAL
from .moods import EXPRESSIVE, Feeling, Mood
from .pack_files import Voice
from .pack_recording import PACK_CHANGED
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
from .practice import NAME_SLOTS, PARTY_PLAYERS
from .profiles import NAME_LENGTH, clean_name
from .sayings import CHEEK, CHILDREN, IDS, MOODS, NICE, OFF, PACE, SAYINGS
from .shared_voices import (
    CHECKED,
    LICENCES,
    async_go_on,
    async_install,
    async_look,
    async_sample,
    async_share,
    async_shared_pack,
    async_tell_origin,
)
from .voice_budget import MOST
from .voice_names import (
    MAX_NAMES,
    SPOKEN_LENGTH,
    KnownName,
    async_save_names,
    known_names,
    spoken_as,
)
from .voice_recorder import (
    RECORDING_CHANGED,
    async_complete_voice,
    async_learns,
    async_names_changed,
    async_pack_samples,
    async_reason,
    async_record_voice,
    async_set_budget,
    async_stop_recording,
    async_voice_engines,
    async_voice_packs,
    async_voice_samples,
    players,
    recording_state,
)
from .voice_takes import line_of, takes
from .voices import PACK_LENGTH, async_mark, async_voice_pack

if TYPE_CHECKING:
    # Home Assistant 2026.10 validates with probatio and makes "voluptuous" an alias
    # of it, so the types are probatio's; older versions still use voluptuous.
    import probatio as vol
else:
    import voluptuous as vol


@callback
def async_setup_websocket(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_cards)
    websocket_api.async_register_command(hass, ws_positions)
    websocket_api.async_register_command(hass, ws_form)
    websocket_api.async_register_command(hass, ws_match_summary)
    websocket_api.async_register_command(hass, ws_voice_pack)
    websocket_api.async_register_command(hass, ws_voice_packs)
    websocket_api.async_register_command(hass, ws_voice_pack_use)
    websocket_api.async_register_command(hass, ws_delete_voice_pack)
    websocket_api.async_register_command(hass, ws_shared_voice)
    websocket_api.async_register_command(hass, ws_install_voice)
    websocket_api.async_register_command(hass, ws_go_on_with_voice)
    websocket_api.async_register_command(hass, ws_share_voice)
    websocket_api.async_register_command(hass, ws_voice_pack_changes)
    websocket_api.async_register_command(hass, ws_voice_take)
    websocket_api.async_register_command(hass, ws_voice_recording)
    websocket_api.async_register_command(hass, ws_voice_engines)
    websocket_api.async_register_command(hass, ws_voice_sample)
    websocket_api.async_register_command(hass, ws_record_voice)
    websocket_api.async_register_command(hass, ws_voice_names)
    websocket_api.async_register_command(hass, ws_save_voice_names)
    websocket_api.async_register_command(hass, ws_voice_budget)
    websocket_api.async_register_command(hass, ws_stop_recording)
    websocket_api.async_register_command(hass, ws_films)
    websocket_api.async_register_command(hass, ws_clips)
    websocket_api.async_register_command(hass, ws_plans)
    websocket_api.async_register_command(hass, ws_save_plans)
    websocket_api.async_register_command(hass, ws_controls)
    websocket_api.async_register_command(hass, ws_darts)
    websocket_api.async_register_command(hass, ws_dress_dart)
    websocket_api.async_register_command(hass, ws_bot_name)
    websocket_api.async_register_command(hass, ws_sayings)
    websocket_api.async_register_command(hass, ws_set_sayings)
    websocket_api.async_register_command(hass, ws_set_household)


def no_board(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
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


def entry_of(hass: HomeAssistant, device_id: str) -> ConfigEntry | None:
    """The entry of a board, loaded or not, as its options stay."""
    device = dr.async_get(hass).async_get(device_id)
    identifiers = device.identifiers if device else set()
    return next(
        (
            entry
            for entry in hass.config_entries.async_entries(DOMAIN)
            # A version 1 entry that could not migrate yet may have no board.
            if (DOMAIN, entry.data.get(CONF_BOARD_ID)) in identifiers
        ),
        None,
    )


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/cards"})
@callback
def ws_cards(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The folder of the cards that Home Assistant serves now, which has their version in
    its name, and whether it is done with its start: a page that stays open asks this
    after each restart, and loads itself again for other cards than its own."""
    card = hass.data.get(CARD_RESOURCES)
    connection.send_result(
        msg["id"],
        {
            "folder": card.folder if card else None,
            "running": hass.state is CoreState.running,
        },
    )


def may_control(hass: HomeAssistant, user: User, board_id: str) -> bool:
    """Whether a user may control a board, as a tablet on the wall does."""
    game = er.async_get(hass).async_get_entity_id(
        "select", DOMAIN, f"{board_id}_practice_game"
    )
    return user.permissions.check_entity(game or "", POLICY_CONTROL)


def controls_board(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    board_id: str,
) -> bool:
    """The same, with an error for one who only looks on."""
    if may_control(hass, connection.user, board_id):
        return True
    connection.send_error(
        msg["id"], websocket_api.ERR_UNAUTHORIZED, "This user only looks on"
    )
    return False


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
        no_board(connection, msg)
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
        no_board(connection, msg)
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


PACK = vol.All(str, vol.Length(min=1, max=PACK_LENGTH))
DIGEST = vol.All(str, vol.Length(min=64, max=64))
LANGUAGE = vol.All(str, vol.Length(min=2, max=35))
ADDRESS = vol.All(str, vol.Length(min=3, max=300))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/voice_pack",
        vol.Required("pack"): PACK,
    }
)
@websocket_api.async_response
async def ws_voice_pack(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Every sound of a voice pack by its key, with the addresses the scoreboard
    loads them from with its login, whether the integration recorded it, here or in the home
    that shared it, and in which language of the integration, and whether it gets the names of
    the players; not found for a pack without sounds."""
    pack = msg["pack"]
    mark = await async_mark(hass, pack) or await async_shared_pack(hass, pack)
    sounds = await async_voice_pack(hass, msg["pack"], mark)
    if not sounds:
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_FOUND, "No such voice pack"
        )
        return
    connection.send_result(
        msg["id"],
        {
            "pack": msg["pack"],
            "sounds": sounds,
            "recorded": mark is not None,
            "language": speaks(mark.voice.language) if mark and mark.voice else None,
            "names": mark is not None and mark.speaks_names,
        },
    )


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/voice_pack_changes"})
@callback
def ws_voice_pack_changes(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Tell of each voice pack that has new sounds, such as the name of a player who has
    just begun a game."""

    @callback
    def changed(pack: str) -> None:
        connection.send_event(msg["id"], {"pack": pack})

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(
        hass, PACK_CHANGED, changed
    )
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/voice_take",
        vol.Required("device_id"): str,
        vol.Required("pack"): vol.All(str, vol.Length(min=1, max=PACK_LENGTH)),
        # The saying that the board has told, by the identifier of its fact.
        vol.Required("fact"): int,
    }
)
@websocket_api.async_response
async def ws_voice_take(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The address of a saying with a name in it as one sentence of a pack's voice, said now
    unless somebody has heard it before, or null: then its parts speak. Any user may ask, as
    a scoreboard does, but only for what the board itself has just told."""
    board = _board(hass, msg["device_id"])
    if board is None:
        no_board(connection, msg)
        return
    practice, mark = board.games.practice, await async_mark(hass, msg["pack"])
    told = [one for one in practice.facts.told if one["id"] == msg["fact"]]
    place = None
    if told and mark and mark.voice:
        spoken = spoken_as(hass)
        seats = [
            one._replace(name=practice.bot_name) if one.bot else one
            for one in practice.seats_taken
        ]
        line = line_of(told[0], seats, speaks(mark.voice.language), spoken)
        place = await takes(hass).async_take(mark, line) if line else None
    url = quote(f"/media/{place}") if place else None
    connection.send_result(msg["id"], {"url": url})


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/voice_packs"})
@websocket_api.async_response
async def ws_voice_packs(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The voice packs to choose from in the settings of the caller, for every user, each with
    where it comes from, and for administrators those that somebody has deleted and can still
    bring back, and the voices of others that HomeDarts has checked."""
    admin = connection.user.is_admin
    packs = await async_voice_packs(hass, admin=admin)
    for one in packs:
        one["origin"] = await async_tell_origin(hass, one["pack"], admin)
    told: dict[str, Any] = {"packs": packs, "deleted": [], "checked": []}
    if admin:
        told["deleted"] = await async_deleted_packs(hass)
        told["checked"] = [asdict(one) for one in CHECKED]
    connection.send_result(msg["id"], told)


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/voice_pack_use", vol.Required("pack"): PACK}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_voice_pack_use(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The dashboards, boards, automations and scripts that use a voice pack, for whoever is
    about to delete it."""
    connection.send_result(msg["id"], await async_pack_use(hass, msg["pack"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/delete_voice_pack",
        # The language of the user, for an error.
        vol.Required("language"): LANGUAGE,
        # A pack, or one that is deleted already, by its folder, which comes back or goes for
        # good.
        vol.Exclusive("pack", "what"): PACK,
        vol.Exclusive("deleted", "what"): vol.All(str, vol.Length(min=1, max=255)),
        vol.Optional("back", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_delete_voice_pack(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Delete a voice pack, which can come back for a month, bring one back, or remove one
    for good."""
    try:
        if folder := msg.get("deleted"):
            await async_deleted_pack(hass, folder, msg["back"])
        else:
            await async_delete_pack(hass, msg.get("pack", ""))
    except HomeAssistantError as err:
        reason = await async_reason(hass, err, msg["language"])
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, reason)
        return
    connection.send_result(msg["id"])


async def _answer(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    work: Awaitable[Any],
) -> None:
    """Send what a command returns, or why it failed, in the language of the user."""
    try:
        answer = await work
    except HomeAssistantError as err:
        reason = await async_reason(hass, err, msg["language"])
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, reason)
        return
    connection.send_result(msg["id"], answer)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/shared_voice",
        vol.Required("language"): LANGUAGE,
        vol.Required("address"): ADDRESS,
        # The sounds to listen to first, instead of the card, by the checksum of the card.
        vol.Optional("listen"): DIGEST,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_shared_voice(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The card of a voice that somebody shares on GitHub, or its samples."""
    if digest := msg.get("listen"):
        work = async_sample(hass, msg["address"], digest)
    else:
        work = async_look(hass, msg["address"])
    await _answer(hass, connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/install_voice",
        vol.Required("language"): LANGUAGE,
        vol.Required("address"): ADDRESS,
        # The checksum of the card, so that nobody gets another voice than they have seen.
        vol.Required("digest"): DIGEST,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_install_voice(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Load a voice that somebody shares on GitHub into the voice packs."""
    work = async_install(hass, msg["address"], msg["digest"])
    await _answer(hass, connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/go_on_with_voice",
        vol.Required("language"): LANGUAGE,
        vol.Required("pack"): PACK,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_go_on_with_voice(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Let the same voice at an engine here go on with a voice pack from elsewhere, and say
    the names of the players; homedarts/voice_recording tells the rest."""
    work = async_go_on(hass, msg["pack"], msg["language"])
    await _answer(hass, connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/share_voice",
        vol.Required("language"): LANGUAGE,
        vol.Required("pack"): PACK,
        vol.Required("name"): vol.All(str, vol.Length(min=1, max=60)),
        vol.Required("author"): vol.All(str, vol.Length(min=1, max=80)),
        # Of files that no engine has spoken: the language, and what others may do with them.
        vol.Optional("spoken", default="en"): vol.In(LANGUAGES),
        vol.Optional("licence"): vol.In(LICENCES),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_share_voice(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Write the package of a voice pack, for a repository on GitHub, to download."""
    who = (msg["name"], msg["author"], msg["spoken"], msg.get("licence"))
    await _answer(hass, connection, msg, async_share(hass, msg["pack"], *who))


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/voice_recording"})
@callback
def ws_voice_recording(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Tell how far the recording of a voice pack is: now, with each of its sounds and
    at its end, null when none was recorded since Home Assistant started."""

    @callback
    def changed(state: dict[str, Any] | None) -> None:
        connection.send_event(msg["id"], {"recording": state})

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(
        hass, RECORDING_CHANGED, changed
    )
    connection.send_result(msg["id"])
    changed(recording_state(hass))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/voice_engines",
        vol.Required("language"): LANGUAGE,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_voice_engines(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The engines that can record a voice pack in a language, with their voices; for
    administrators, who may record."""
    engines = await async_voice_engines(hass, msg["language"])
    connection.send_result(
        msg["id"],
        {
            "engines": engines,
            "elevenlabs_off": is_off(hass),
            "elevenlabs_empty": lacks_voices(hass),
        },
    )


# How many characters somebody allows an engine in a month, 0 for none, and what of them it
# may say by itself: what a pack lacks, and the names of new players.
ALLOWS = {
    vol.Required("limit"): vol.All(int, vol.Range(min=0, max=MOST)),
    vol.Required("grows"): bool,
    vol.Required("names"): bool,
    # How much of it whole sentences may use in one evening; without it, that stays.
    vol.Optional("show"): vol.All(int, vol.Range(min=0, max=MOST)),
}
# The voice of an engine to hear or to record.
VOICE = {
    vol.Required("engine"): cv.entity_domain("tts"),
    vol.Required("language"): LANGUAGE,
    vol.Optional("voice"): vol.Any(None, vol.All(str, vol.Length(max=255))),
    # One of ElevenLabs that acts.
    vol.Optional("model"): vol.In(EXPRESSIVE),
}


def _voice(asked: dict[str, Any]) -> Voice:
    return Voice(asked["engine"], asked["language"], asked.get("voice"))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/voice_sample",
        # The language of the user, for an error.
        vol.Required("language"): LANGUAGE,
        # The voice of an engine, or that of a pack that is there.
        vol.Exclusive("voice", "what"): VOICE,
        vol.Exclusive("pack", "what"): vol.All(str, vol.Length(min=1, max=PACK_LENGTH)),
        # How much feeling the pack would have; without it, each mood as it is.
        vol.Optional("feeling"): vol.All(str, vol.Coerce(Feeling)),
        vol.Required("say"): vol.All(
            [
                {
                    vol.Required("text"): vol.All(str, vol.Length(min=1, max=200)),
                    vol.Required("mood"): vol.All(str, vol.Coerce(Mood)),
                }
            ],
            vol.Length(min=1, max=4),
        ),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_voice_sample(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Some sentences in the moods of a voice, as a pack would have them, each as the type
    of its sound and the sound in base64: nothing of it is kept."""
    said = [(line["text"], line["mood"]) for line in msg["say"]]
    try:
        if voice := msg.get("voice"):
            sounds = await async_voice_samples(
                hass, _voice(voice), said, msg.get("feeling"), voice.get("model")
            )
        else:
            sounds = await async_pack_samples(hass, msg.get("pack", ""), said)
    except HomeAssistantError as err:
        reason = await async_reason(hass, err, msg["language"])
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, reason)
        return
    connection.send_result(msg["id"], {"sounds": sounds})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/record_voice",
        # The language of the user, for an error.
        vol.Required("language"): LANGUAGE,
        # A pack of the integration that gets what it lacks, or the voice of a new one.
        vol.Exclusive("pack", "what"): PACK,
        vol.Exclusive("voice", "what"): {
            **VOICE,
            vol.Required("name"): vol.All(str, vol.Length(min=1, max=255)),
        },
        vol.Optional("feeling", default=Feeling.LIVELY): vol.All(
            str, vol.Coerce(Feeling)
        ),
        # What somebody allows an engine that may cost, for everything that it says from then
        # on. Without a limit, now or from before, it is refused.
        vol.Optional("budget"): ALLOWS,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_record_voice(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Start to record a voice pack, or what one lacks, and answer with its name;
    homedarts/voice_recording tells the rest."""
    language = msg["language"]
    try:
        if voice := msg.get("voice"):
            pack = await async_record_voice(
                hass,
                _voice(voice),
                voice["name"],
                language,
                msg["feeling"],
                voice.get("model"),
                msg.get("budget"),
            )
        else:
            pack = msg.get("pack", "")
            await async_complete_voice(hass, pack, language)
    except HomeAssistantError as err:
        reason = await async_reason(hass, err, language)
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, reason)
        return
    connection.send_result(msg["id"], {"pack": pack})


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
        no_board(connection, msg)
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
        no_board(connection, msg)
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
        vol.Required("type"): f"{DOMAIN}/dress_dart",
        vol.Required("device_id"): str,
        # The player, or the seat of a guest without a name, from 1.
        vol.Optional("name"): vol.All(str, vol.Length(min=1, max=100)),
        vol.Optional("seat", default=1): vol.All(int, vol.Range(1, NAME_SLOTS)),
        # The parts that the player chose, or None for the dart of the name again.
        vol.Required("dart"): vol.Any(None, dict),
    }
)
@websocket_api.async_response
async def ws_dress_dart(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Dress the dart of a player, on this board and on every other one that knows the
    name, or of a guest on this one. For every user who may control the board, as a tablet
    on the wall does, and only for somebody who plays or has a profile: nobody fills the
    profiles with names from here."""
    board = _board(hass, msg["device_id"])
    if board is None:
        no_board(connection, msg)
        return
    if not controls_board(hass, connection, msg, board.board_id):
        return
    dart, name = valid(msg["dart"] or {}), clean_name(msg.get("name", "")) or None
    if dart is None or ("name" in msg and not name):
        connection.send_error(
            msg["id"], websocket_api.ERR_INVALID_FORMAT, "No dart that anybody can wear"
        )
        return
    if name and not board.games.keeps_dart(name):
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_FOUND, "Nobody with this name plays here"
        )
        return
    await board.async_dress(name, msg["seat"] - 1, dart)
    for entry in hass.config_entries.async_loaded_entries(DOMAIN):
        other: AutodartsGamesCoordinator | None = entry.runtime_data.local
        if name is None or other is None or other is board:
            continue
        if key_of(name) in other.games.practice.profiles.players:
            await other.async_dress(name, 0, dart)
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/sayings",
        vol.Required("device_id"): str,
        vol.Required("language"): LANGUAGE,
    }
)
@callback
def ws_sayings(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Every saying of the caller in a language, for the scoreboard that says them and
    the list in its settings, and what the people at the board chose. While children play
    along, it is only the nice ones, and how many more there are."""
    board = _board(hass, msg["device_id"])
    if board is None:
        no_board(connection, msg)
        return
    language = speaks(msg["language"])
    settings = board.games.sayings
    every = [saying for some in SAYINGS[language].values() for saying in some]
    told = [one for one in every if one.cheek == NICE or not settings.nice]
    connection.send_result(
        msg["id"],
        {
            "language": language,
            "settings": settings.stored(),
            "nice": settings.nice,
            "more": len(every) - len(told),
            "sayings": [
                {key: value for key, value in saying._asdict().items() if value}
                for saying in told
            ],
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/set_sayings",
        vol.Required("device_id"): str,
        # What isn't named stays as it is.
        vol.Optional("often"): vol.In([OFF, *PACE]),
        vol.Optional("cheek"): vol.In(CHEEK),
        vol.Optional("children"): bool,
        vol.Optional("spared"): {vol.All(str, vol.Length(min=1, max=100)): bool},
        vol.Optional("banned"): {vol.In(IDS): bool},
    }
)
@websocket_api.async_response
async def ws_set_sayings(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """What the caller of a board has to say, and what nobody wants to hear again, which
    holds for every board. For every user who may control the board; only an administrator
    takes the lock for children off, and nobody chooses worse words while they play."""
    board = _board(hass, msg["device_id"])
    if board is None:
        no_board(connection, msg)
        return
    if not controls_board(hass, connection, msg, board.board_id):
        return
    settings = board.games.sayings
    unlocks = msg.get("children") is False and settings.children
    if unlocks and not connection.user.is_admin:
        connection.send_error(
            msg["id"],
            websocket_api.ERR_UNAUTHORIZED,
            "Only an administrator unlocks it",
        )
        return
    nice = settings.mood == CHILDREN or msg.get("children", settings.children)
    if nice and msg.get("cheek", NICE) != NICE:
        connection.send_error(
            msg["id"],
            websocket_api.ERR_NOT_ALLOWED,
            "While children play, only the nice sayings",
        )
        return
    wanted = {
        key: msg[key]
        for key in ("often", "cheek", "children", "spared", "banned")
        if key in msg
    }
    await board.async_set_sayings(**wanted)
    for entry in hass.config_entries.async_loaded_entries(DOMAIN):
        other: AutodartsGamesCoordinator | None = entry.runtime_data.local
        if other is not None and other is not board and "banned" in msg:
            await other.async_set_sayings(banned=msg["banned"])
    connection.send_result(msg["id"], settings.stored())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/set_household",
        vol.Required("device_id"): str,
        # What isn't named stays as it is.
        vol.Optional("mood"): vol.In([USUAL, *MOODS]),
        vol.Optional("options"): CHANGES,
        vol.Optional("everybody"): bool,
    }
)
@websocket_api.async_response
async def ws_set_household(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The mood of the evening and what holds on every screen of a board, see
    household.py. Everybody who may control the board chooses both; only an administrator
    ends the mood with children early, and keeps what holds for good to administrators."""
    board = _board(hass, msg["device_id"])
    if board is None:
        no_board(connection, msg)
        return
    if not controls_board(hass, connection, msg, board.board_id):
        return
    household = board.games.household
    grown = household.mood == CHILDREN and msg.get("mood", CHILDREN) != CHILDREN
    for_good = "options" in msg and not household.everybody
    if (grown or for_good or "everybody" in msg) and not connection.user.is_admin:
        connection.send_error(
            msg["id"],
            websocket_api.ERR_UNAUTHORIZED,
            "Only an administrator changes that",
        )
        return
    wanted = {key: msg[key] for key in ("mood", "options", "everybody") if key in msg}
    await board.async_set_household(**wanted)
    connection.send_result(msg["id"], household.snapshot())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/darts",
        vol.Required("device_id"): str,
        # Who would play, in the order of the seats: a guest without a name can bring a
        # choice along that no game knows yet.
        vol.Required("players"): vol.All(
            [
                {
                    vol.Required("name"): vol.Any(
                        None, vol.All(str, vol.Length(max=100))
                    ),
                    vol.Optional("dart"): vol.Any(None, dict),
                }
            ],
            vol.Length(max=100),
        ),
        # So many of them play together, and the others rest.
        vol.Optional("playing", default=PARTY_PLAYERS): vol.All(
            int, vol.Range(0, NAME_SLOTS)
        ),
    }
)
@callback
def ws_darts(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The darts of players who are about to play, as the game will show them, for the new
    game screen and the editor. The rule is here alone, see darts.py."""
    board = _board(hass, msg["device_id"])
    if board is None:
        no_board(connection, msg)
        return
    players = [
        (clean_name(one["name"] or "") or None, valid(one.get("dart")))
        for one in msg["players"]
    ]
    looks = board.games.practice.looks(players, msg["playing"])
    for (name, _), look in zip(players, looks, strict=True):
        look["known"] = look["known"] or bool(name and board.games.keeps_dart(name))
    connection.send_result(msg["id"], {"players": looks})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/bot_name",
        vol.Required("device_id"): str,
        # Who would play against it: a player who isn't known yet keeps a name, too.
        vol.Required("players"): vol.All(
            [vol.All(str, vol.Length(max=100))], vol.Length(max=100)
        ),
        # Another name than the one that waits, as from a roll of the die.
        vol.Optional("another", default=False): bool,
    }
)
@callback
def ws_bot_name(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The name of the bot in the next match, for the new game screen, or another one. The
    board remembers it, so that no name comes twice; hence only for who may play."""
    board = _board(hass, msg["device_id"])
    if board is None:
        no_board(connection, msg)
        return
    if controls_board(hass, connection, msg, board.board_id):
        name = board.offer_bot_name(msg["players"], msg["another"])
        connection.send_result(msg["id"], {"name": name})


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
    if (entry := entry_of(hass, msg["device_id"])) is None:
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_FOUND, "No HomeDarts board"
        )
        return
    connection.send_result(
        msg["id"],
        {key: entry.options[key] for key in CONTROL_DOMAINS if entry.options.get(key)},
    )


def _names_told(hass: HomeAssistant, names: list[KnownName]) -> dict[str, Any]:
    """The names typed in ahead of time and the spellings, and whom the voices know
    anyway: those who play."""
    ahead = {name.key for name in names if name.ahead}
    known = {name.strip() for name in players(hass)[0]}
    return {
        "names": [asdict(name) for name in names],
        "players": sorted(
            (name for name in known if name.lower() not in ahead), key=str.casefold
        ),
    }


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/voice_names"})
@websocket_api.require_admin
@callback
def ws_voice_names(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The names that the recorded voices know besides the players, and how they say
    them."""
    connection.send_result(msg["id"], _names_told(hass, known_names(hass)))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/save_voice_names",
        vol.Required("names"): vol.All(
            [
                {
                    vol.Required("name"): vol.All(str, vol.Length(max=255)),
                    vol.Optional("spoken"): vol.Any(
                        None, vol.All(str, vol.Length(max=SPOKEN_LENGTH))
                    ),
                    vol.Optional("ahead", default=True): bool,
                }
            ],
            vol.Length(max=MAX_NAMES),
        ),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_save_voice_names(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Keep the names, and let the voices learn them. The answer is what was kept, and
    whether a voice says something of it now."""
    names = await async_save_names(hass, msg["names"])
    learns = await async_learns(hass)
    async_names_changed(hass)
    connection.send_result(msg["id"], {**_names_told(hass, names), "learns": learns})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/voice_budget",
        # The language of the user, for an error.
        vol.Required("language"): LANGUAGE,
        vol.Required("pack"): PACK,
        vol.Required("budget"): ALLOWS,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_voice_budget(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Change what the engine of a pack may cost in a month, with all its voices, and what
    of it goes without a tap."""
    try:
        await async_set_budget(hass, msg["pack"], **msg["budget"])
    except HomeAssistantError as err:
        reason = await async_reason(hass, err, msg["language"])
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, reason)
        return
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/stop_recording"})
@websocket_api.require_admin
@callback
def ws_stop_recording(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """End the recording of a voice pack after its next sound; homedarts/voice_recording
    tells when it has."""
    async_stop_recording(hass)
    connection.send_result(msg["id"])
