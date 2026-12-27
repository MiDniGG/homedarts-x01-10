"""What the scoreboards and the settings of the caller ask of the speakers of a board, see
speakers.py: whether they lead, that something is played or taken back, and which
speakers there are."""

from __future__ import annotations

from http import HTTPStatus
from pathlib import PurePath
from typing import TYPE_CHECKING, Any

from aiohttp import web
from homeassistant.components import websocket_api
from homeassistant.components.automation import (
    automations_with_entity,
    blueprint_in_automation,
)
from homeassistant.components.http import KEY_HASS, KEY_HASS_USER, HomeAssistantView
from homeassistant.components.media_player import MediaPlayerEntityFeature
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_SUPPORTED_FEATURES
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv

from .const import CONF_BOARD_ID, DOMAIN
from .listeners import Listener
from .speaker_sounds import LARGEST, SoundError, UnknownSound, sounds_of
from .speakers import (
    LONGEST_DELAY,
    BoardSpeaker,
    SpeakerView,
    speakers_of,
)
from .voice_budget import STANDARD
from .voice_recorder import async_voice_engines
from .voices import PACK_LENGTH
from .websocket import LANGUAGE, controls_board, entry_of, may_control, no_board

if TYPE_CHECKING:
    # As in websocket.py.
    import probatio as vol
else:
    import voluptuous as vol

BRING_URL = "/api/homedarts/speaker/bring/{device_id}"
# The error for a sound that the page has to bring again.
UNKNOWN_SOUND = "unknown_sound"
# The blueprints that speak on speakers as well, by their files.
_CALLERS = {"dart_caller", "practice_caller"}
# What one play may have, and how long it may wait to begin, in milliseconds.
_PARTS = 40
_WAITS = 15_000

_MOMENT = vol.All(int, vol.Range(0, 20_000))
_ADDRESS = vol.All(str, vol.Length(min=1, max=2000))
# The longest text of a call, in characters: a saying has fewer than half of them.
_TEXT = 300
_VOLUME = vol.All(vol.Coerce(float), vol.Range(0, 1))
_VOICE = vol.All(
    {
        vol.Exclusive("file", "part"): _ADDRESS,
        vol.Exclusive("text", "part"): vol.All(str, vol.Length(min=1, max=_TEXT)),
        vol.Optional("rest_after"): _MOMENT,
        vol.Optional("volume"): _VOLUME,
    },
    cv.has_at_least_one_key("file", "text"),
)
_SOUND = vol.All(
    {
        vol.Exclusive("file", "sound"): _ADDRESS,
        vol.Exclusive("brought", "sound"): vol.All(str, vol.Length(min=64, max=64)),
        vol.Optional("volume"): _VOLUME,
        vol.Optional("at"): _MOMENT,
        vol.Optional("lasts"): vol.Any(None, _MOMENT),
        vol.Optional("after"): vol.All(int, vol.Range(1, _PARTS)),
    },
    cv.has_at_least_one_key("file", "brought"),
)
_CLOCK = vol.Match(r"^([01]\d|2[0-3]):[0-5]\d$")


async def async_setup_speakers(hass: HomeAssistant) -> None:
    await speakers_of(hass).async_restore()
    for command in (
        ws_speaker,
        ws_play,
        ws_hush,
        ws_mute,
        ws_settings,
        ws_set,
        ws_test,
    ):
        websocket_api.async_register_command(hass, command)
    if hass.http is not None:
        hass.http.register_view(SpeakerView())
        hass.http.register_view(BringView())


def _speaker(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> BoardSpeaker | None:
    """The speakers of a board for somebody who may control it; None once the error is
    told."""
    entry = entry_of(hass, msg["device_id"])
    if entry is None:
        no_board(connection, msg)
        return None
    if not controls_board(hass, connection, msg, entry.data[CONF_BOARD_ID]):
        return None
    return speakers_of(hass).board(entry)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/speaker",
        vol.Required("device_id"): str,
        # Whether its scoreboard has a caller, and that a recorded voice for the speakers and
        # more to say than numbers, whether this page has sound of its own, and whether
        # somebody sees it.
        vol.Required("caller"): bool,
        vol.Required("words"): bool,
        vol.Optional("sayings", default=True): bool,
        vol.Required("sound"): bool,
        vol.Required("visible"): bool,
    }
)
@callback
def ws_speaker(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Tell a scoreboard what the speakers of its board do, now and whenever it changes,
    and whether it is the one that says what they play. One that has no caller, or whose
    user only looks on, hears of them, too: its films are heard there already. For as long
    as the page is open, Home Assistant knows whether somebody hears the host, for whom a
    bot waits, see BoardSpeaker.heard."""
    entry = entry_of(hass, msg["device_id"])
    if entry is None:
        no_board(connection, msg)
        return

    @callback
    def tell(told: dict[str, Any]) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], told))

    controls = may_control(hass, connection.user, entry.data[CONF_BOARD_ID])
    connection.send_result(msg["id"])
    connection.subscriptions[msg["id"]] = (
        speakers_of(hass)
        .board(entry)
        .join(
            Listener(
                tell,
                controls,
                caller=msg["caller"],
                words=msg["words"],
                sayings=msg["sayings"],
                sound=msg["sound"],
                visible=msg["visible"],
            )
        )
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/speaker_play",
        vol.Required("device_id"): str,
        vol.Optional("voice", default=list): vol.All([_VOICE], vol.Length(max=_PARTS)),
        vol.Optional("voice_at", default=0): _MOMENT,
        vol.Optional("sounds", default=list): vol.All([_SOUND], vol.Length(max=5)),
        vol.Required("start_by"): vol.All(int, vol.Range(0, _WAITS)),
        vol.Optional("language", default="en"): LANGUAGE,
        vol.Optional("pack"): vol.All(str, vol.Length(min=1, max=PACK_LENGTH)),
        # Whether every sound of the pack gets the same loudness.
        vol.Optional("even", default=True): bool,
    }
)
@websocket_api.async_response
async def ws_play(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Play a cue sheet on the speakers of a board, see BoardSpeaker.async_play."""
    if (speaker := _speaker(hass, connection, msg)) is None:
        return
    try:
        answer = await speaker.async_play(
            msg["voice"],
            msg["sounds"],
            start_by=msg["start_by"],
            language=msg["language"],
            pack=msg.get("pack"),
            even=msg["even"],
            voice_at=msg["voice_at"],
        )
    except UnknownSound as err:
        connection.send_error(msg["id"], UNKNOWN_SOUND, str(err))
        return
    connection.send_result(msg["id"], answer)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/speaker_hush",
        vol.Required("device_id"): str,
    }
)
@websocket_api.async_response
async def ws_hush(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Take back what a board said last: the game went on. The answer says whether it is
    silent now, as a speaker that can't stop says it to the end."""
    if speaker := _speaker(hass, connection, msg):
        connection.send_result(msg["id"], {"silent": await speaker.async_hush()})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/speaker_mute",
        vol.Required("device_id"): str,
        vol.Required("muted"): bool,
    }
)
@websocket_api.async_response
async def ws_mute(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Switch the speakers of a board off or on, as the button of the caller does."""
    if speaker := _speaker(hass, connection, msg):
        speaker.set(muted=msg["muted"])
        if msg["muted"]:
            await speaker.async_hush()
        connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/speaker_settings",
        vol.Required("device_id"): str,
        vol.Required("language"): LANGUAGE,
    }
)
@websocket_api.async_response
async def ws_settings(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The speakers of Home Assistant and what a board keeps of them, for its settings."""
    if (entry := entry_of(hass, msg["device_id"])) is None:
        no_board(connection, msg)
        return
    connection.send_result(msg["id"], await _settings(hass, entry, msg["language"]))


def _limit(budget: dict[str, Any] | None) -> int | None:
    """How many characters an engine may say in a month, None for one that nobody pays."""
    if budget is None:
        return None
    limit: int | None = budget["limit"]
    return STANDARD if limit is None else limit


async def _settings(
    hass: HomeAssistant, entry: ConfigEntry, language: str
) -> dict[str, Any]:
    speakers = speakers_of(hass)
    settings = speakers.board(entry).settings
    can = MediaPlayerEntityFeature.PLAY_MEDIA
    there = {
        state.entity_id: state.name
        for state in hass.states.async_all("media_player")
        if state.attributes.get(ATTR_SUPPORTED_FEATURES, 0) & can
    }
    # One that is chosen and gone stays in the list, so that somebody can take it out.
    named = {**dict.fromkeys(settings.speakers), **there}
    players = [
        {
            "entity_id": entity_id,
            "name": name or entity_id,
            "platform": (player := speakers.player(entity_id)).platform,
            "here": player.state is not None,
            "announces": player.announces,
            "louder": player.louder,
            "expected": player.expected,
        }
        for entity_id, name in named.items()
    ]
    twice = {
        automation
        for entity_id in settings.speakers
        for automation in automations_with_entity(hass, entity_id)
        if PurePath(blueprint_in_automation(hass, automation) or "").stem in _CALLERS
    }
    return {
        "settings": settings.kept(),
        "players": sorted(players, key=lambda one: str(one["name"]).casefold()),
        "engines": [
            {
                **{key: engine[key] for key in ("engine", "name", "at_home", "costs")},
                "limit": _limit(engine["budget"]),
            }
            for engine in await async_voice_engines(hass, language)
        ],
        # The automations that would speak beside the caller.
        "twice": sorted(
            state.name if (state := hass.states.get(one)) else one for one in twice
        ),
    }


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/set_speaker",
        vol.Required("device_id"): str,
        vol.Required("language"): LANGUAGE,
        # What isn't named stays as it is.
        vol.Optional("speakers"): vol.All(
            [cv.entity_domain("media_player")], vol.Length(max=20)
        ),
        vol.Optional("everything"): bool,
        vol.Optional("volume"): vol.Any(None, vol.All(int, vol.Range(5, 100))),
        vol.Optional("engine"): vol.Any(None, cv.entity_domain("tts")),
        vol.Optional("quiet"): vol.Any(None, vol.ExactSequence([_CLOCK, _CLOCK])),
        # How long a speaker takes, or None to go by its kind again.
        vol.Optional("delays"): {
            cv.entity_domain("media_player"): vol.Any(
                None, vol.All(int, vol.Range(0, LONGEST_DELAY))
            )
        },
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Choose the speakers of a board and what they do."""
    if (entry := entry_of(hass, msg["device_id"])) is None:
        no_board(connection, msg)
        return
    speaker = speakers_of(hass).board(entry)
    asked = ("everything", "volume", "engine")
    changes: dict[str, Any] = {key: msg[key] for key in asked if key in msg}
    if "speakers" in msg:
        changes["speakers"] = tuple(dict.fromkeys(msg["speakers"]))
    if "quiet" in msg:
        quiet = msg["quiet"]
        # From eight to eight is no time at all.
        changes["quiet"] = tuple(quiet) if quiet and quiet[0] != quiet[1] else None
    if "delays" in msg:
        delays = {**speaker.settings.delays, **msg["delays"]}
        changes["delays"] = {
            entity_id: delay for entity_id, delay in delays.items() if delay is not None
        }
    speaker.set(**changes)
    connection.send_result(msg["id"], await _settings(hass, entry, msg["language"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/speaker_test",
        vol.Required("device_id"): str,
        vol.Required("entity_id"): cv.entity_domain("media_player"),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_test(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Four beeps from a speaker. The answer comes as they are ordered, so whoever taps
    along with them measures how long the speaker takes."""
    if (entry := entry_of(hass, msg["device_id"])) is None:
        no_board(connection, msg)
        return
    answer = await speakers_of(hass).board(entry).async_test(msg["entity_id"])
    connection.send_result(msg["id"], answer)


class BringView(HomeAssistantView):
    """Takes a sound that only a page has, such as that of a skin, and tells its name."""

    url = BRING_URL
    name = "api:homedarts:speaker:bring"

    async def post(self, request: web.Request, device_id: str) -> web.Response:
        hass = request.app[KEY_HASS]
        entry = entry_of(hass, device_id)
        if entry is None:
            return self.json_message("No HomeDarts board", HTTPStatus.NOT_FOUND)
        if not may_control(hass, request[KEY_HASS_USER], entry.data[CONF_BOARD_ID]):
            return self.json_message("This user only looks on", HTTPStatus.FORBIDDEN)
        if (request.content_length or 0) > LARGEST:
            return self.json_message(
                "This sound is too large", HTTPStatus.REQUEST_ENTITY_TOO_LARGE
            )
        data = await request.content.read(LARGEST + 1)
        while not request.content.at_eof() and len(data) <= LARGEST:
            data += await request.content.read(LARGEST)
        if len(data) > LARGEST:
            return self.json_message(
                "This sound is too large", HTTPStatus.REQUEST_ENTITY_TOO_LARGE
            )
        try:
            return self.json({"sound": await sounds_of(hass).async_bring(data)})
        except SoundError as err:
            return self.json_message(str(err), HTTPStatus.UNPROCESSABLE_ENTITY)
