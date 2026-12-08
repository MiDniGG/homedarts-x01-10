"""Repairs the integration can fix itself: calibrate, follow a moved board,
replace a changed blueprint with the one of the release, restore the backup
of a board added again, or take over a board of the integration under its
former name that was set up anew.

The last three change what the user may want to keep, so they ask first: act,
or keep things as they are. Home Assistant offers no Ignore for a repair with a
flow of its own, so keeping ignores the notice from within the flow."""

from __future__ import annotations

from typing import Any

from homeassistant.components.repairs import (
    ConfirmRepairFlow,
    RepairsFlow,
    RepairsFlowResult,
)
from homeassistant.config_entries import SOURCE_IMPORT, ConfigEntry, ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from yarl import URL

from .backup import ISSUE as BACKUP_AVAILABLE
from .backup import async_adopt, async_restore
from .const import CONF_BOARD_ID, CONF_HOST, CONF_PORT, DEFAULT_PORT, DOMAIN
from .errors import AutodartsApiError
from .local_api import AutodartsLocalClient
from .local_coordinator import AutodartsLocalCoordinator
from .shipped_blueprints import ISSUE as BLUEPRINT_EDITED
from .shipped_blueprints import async_restore_blueprint
from .takeover import CONF_TAKEOVER, ISSUE_DUPLICATE, ISSUE_RESTART


def address_title(entry: ConfigEntry, host: str) -> str:
    """The entry's title at a new address: a title that named the old address
    names the new one; a board's name stays."""
    old = entry.data.get(CONF_HOST)
    if old and entry.title == f"Autodarts ({old})":
        return f"Autodarts ({host})"
    return entry.title


def _address(host: str, port: int) -> str:
    return str(URL.build(scheme="http", host=host, port=port))


@callback
def async_offer_address(
    hass: HomeAssistant, entry: ConfigEntry, host: str, port: int
) -> None:
    """A board with the entry's board ID answers at another address. Any device
    can claim a board ID, so the entry moves only once the user confirms."""
    old = entry.data.get(CONF_HOST)
    ir.async_create_issue(
        hass,
        DOMAIN,
        f"board_moved_{entry.entry_id}",
        is_fixable=True,
        severity=ir.IssueSeverity.WARNING,
        translation_key="board_moved",
        translation_placeholders={
            "old": _address(old, entry.data.get(CONF_PORT, DEFAULT_PORT))
            if old
            else "",
            "new": _address(host, port),
        },
        data={"entry_id": entry.entry_id, "host": host, "port": port},
    )


class CalibrationFlow(RepairsFlow):
    """Many corrected darts: calibrate once the board is empty."""

    def __init__(self, entry_id: str) -> None:
        self._entry_id = entry_id

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        return await self.async_step_confirm()

    async def async_step_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        if user_input is None:
            issue = ir.async_get(self.hass).async_get_issue(DOMAIN, self.issue_id)
            return self.async_show_form(
                step_id="confirm",
                description_placeholders=issue.translation_placeholders
                if issue
                else None,
            )
        entry = self.hass.config_entries.async_get_entry(self._entry_id)
        loaded = entry is not None and entry.state is ConfigEntryState.LOADED
        coordinator = entry.runtime_data.local if entry and loaded else None
        # Only a Board Manager calibrates; a dartboard without Autodarts has none.
        if not isinstance(coordinator, AutodartsLocalCoordinator):
            return self.async_abort(reason="board_unavailable")
        try:
            await coordinator.async_recalibrate()
        except HomeAssistantError:
            return self.async_abort(reason="calibration_failed")
        return self.async_create_entry(data={})


class StuckHandFlow(RepairsFlow):
    """The board sees a hand all the time: stop and start its detection once
    confirmed, which cleared it on a real board."""

    def __init__(self, entry_id: str) -> None:
        self._entry_id = entry_id

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        return await self.async_step_confirm()

    async def async_step_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        if user_input is None:
            return self.async_show_form(step_id="confirm")
        entry = self.hass.config_entries.async_get_entry(self._entry_id)
        loaded = entry is not None and entry.state is ConfigEntryState.LOADED
        coordinator = entry.runtime_data.local if entry and loaded else None
        # Only Board Manager 2.1 raises this notice, so a client is there when it's loaded.
        if not isinstance(coordinator, AutodartsLocalCoordinator):
            return self.async_abort(reason="board_unavailable")
        try:
            await coordinator.async_restart_detection()
        except HomeAssistantError:
            return self.async_abort(reason="restart_failed")
        return self.async_create_entry(data={})


class BoardMovedFlow(RepairsFlow):
    """The board answers at another address: switch to it once confirmed."""

    def __init__(self, data: dict[str, Any]) -> None:
        self._data = data

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        return await self.async_step_confirm()

    async def async_step_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        entry = self.hass.config_entries.async_get_entry(
            str(self._data.get("entry_id", ""))
        )
        host, port = self._data.get("host"), self._data.get("port")
        if entry is None or not isinstance(host, str) or type(port) is not int:
            return self.async_abort(reason="board_unavailable")
        client = AutodartsLocalClient(host, port, async_get_clientsession(self.hass))
        if user_input is None:
            return self.async_show_form(
                step_id="confirm", description_placeholders={"new": client.base_url}
            )
        # The board may have moved again since the notice appeared.
        try:
            identity = await client.identify()
        except AutodartsApiError:
            return self.async_abort(reason="board_unavailable")
        if identity["board_id"] != entry.data[CONF_BOARD_ID]:
            return self.async_abort(reason="board_unavailable")
        self.hass.config_entries.async_update_entry(
            entry,
            title=address_title(entry, host),
            data={**entry.data, CONF_HOST: host, CONF_PORT: port},
        )
        self.hass.config_entries.async_schedule_reload(entry.entry_id)
        return self.async_create_entry(data={})


class AskFirstFlow(RepairsFlow):
    """A repair that asks first: act on the notice (confirm), or keep things as
    they are (keep).

    Keep ignores the notice rather than deleting it, which a flow that ends with
    an entry would do: an ignored notice stays under the ignored repairs, and
    Home Assistant opens this menu for it again, so the user can still act on it
    later. The flow is built when the notice is opened, so a notice created by an
    earlier version asks too.
    """

    # The abort of keep when the notice is gone, the one of confirm when what it
    # acts on is gone.
    gone: str

    def placeholders(self) -> dict[str, str] | None:
        """The placeholders of the texts of the notice."""
        issue = ir.async_get(self.hass).async_get_issue(DOMAIN, self.issue_id)
        return issue.translation_placeholders if issue else None

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        return self.async_show_menu(
            step_id="init",
            menu_options=["confirm", "keep"],
            description_placeholders=self.placeholders(),
        )

    async def async_step_keep(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        # Ignoring a notice that is gone raises a KeyError.
        if ir.async_get(self.hass).async_get_issue(DOMAIN, self.issue_id) is None:
            return self.async_abort(reason=self.gone)
        ir.async_ignore_issue(self.hass, DOMAIN, self.issue_id, True)
        return self.async_abort(
            reason="kept", description_placeholders=self.placeholders()
        )


class BlueprintEditedFlow(AskFirstFlow):
    """A blueprint the user changed: replace it with the one of the release, or
    keep it."""

    gone = "not_shipped"

    def __init__(self, data: dict[str, Any]) -> None:
        self._file = str(data.get("file", ""))

    async def async_step_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        if user_input is None:
            return self.async_show_form(
                step_id="confirm", description_placeholders=self.placeholders()
            )
        try:
            restored = await async_restore_blueprint(self.hass, self._file)
        except OSError:
            return self.async_abort(reason="write_failed")
        if not restored:
            return self.async_abort(reason="not_shipped")
        return self.async_create_entry(data={})


class BackupFlow(AskFirstFlow):
    """A backup of a board added again: restore it, or keep the new start."""

    gone = "board_unavailable"

    def __init__(self, data: dict[str, Any]) -> None:
        self._data = data

    def placeholders(self) -> dict[str, str]:
        return {
            key: str(self._data.get(key, "")) for key in ("board", "date", "backup")
        }

    async def async_step_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        if user_input is None:
            return self.async_show_form(
                step_id="confirm", description_placeholders=self.placeholders()
            )
        entry = self.hass.config_entries.async_get_entry(
            str(self._data.get("entry_id", ""))
        )
        if entry is None:
            return self.async_abort(reason="board_unavailable")
        try:
            await async_restore(
                self.hass, entry, str(self._data.get("file", "")), "replace"
            )
        except HomeAssistantError:
            return self.async_abort(reason="restore_failed")
        if folder := self._data.get("folder"):
            # The backup of a deleted dartboard without Autodarts: its backups
            # become this board's, so that no other board is offered them.
            await async_adopt(self.hass, entry, str(folder))
        return self.async_create_entry(data={})


class RestartFlow(RepairsFlow):
    """Restart Home Assistant, which unloads the integration under its former
    name once its boards are taken over and its folder is gone."""

    async def async_step_init(
        self, user_input: dict[str, str] | None = None
    ) -> RepairsFlowResult:
        return await self.async_step_confirm()

    async def async_step_confirm(
        self, user_input: dict[str, str] | None = None
    ) -> RepairsFlowResult:
        if user_input is not None:
            await self.hass.services.async_call("homeassistant", "restart")
            return self.async_create_entry(data={})
        return self.async_show_form(step_id="confirm")


class DuplicateFlow(AskFirstFlow):
    """A board set up anew while the integration under its former name still
    holds it: delete the new entry, which writes its backup, and take the old one
    over with its entities, statistics and training, or leave both."""

    gone = "nothing_to_take_over"

    def __init__(self, data: dict[str, Any]) -> None:
        self._data = data

    def placeholders(self) -> dict[str, str]:
        return {key: str(self._data.get(key, "")) for key in ("board", "entry")}

    async def async_step_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> RepairsFlowResult:
        if user_input is None:
            return self.async_show_form(
                step_id="confirm", description_placeholders=self.placeholders()
            )
        entries = self.hass.config_entries
        old_id = str(self._data.get("old_entry_id", ""))
        if entries.async_get_entry(old_id) is None:
            # Deleted meanwhile: the new entry is all there is of the board.
            return self.async_abort(reason="nothing_to_take_over")
        new_id = str(self._data.get("entry_id", ""))
        if entries.async_get_entry(new_id) is not None:
            await entries.async_remove(new_id)
        await entries.flow.async_init(
            DOMAIN, context={"source": SOURCE_IMPORT}, data={CONF_TAKEOVER: old_id}
        )
        return self.async_create_entry(data={})


async def async_create_fix_flow(
    hass: HomeAssistant, issue_id: str, data: dict[str, Any] | None
) -> RepairsFlow:
    """The flow of a fixable issue, named <issue>_<entry_id>, or for a blueprint
    <issue>_<file>_<version>."""
    data = data or {}
    if issue_id.startswith("board_moved_"):
        return BoardMovedFlow(data)
    if issue_id.startswith("calibration_"):
        return CalibrationFlow(str(data.get("entry_id", "")))
    if issue_id.startswith("stuck_hand_"):
        return StuckHandFlow(str(data.get("entry_id", "")))
    if issue_id.startswith(BLUEPRINT_EDITED):
        return BlueprintEditedFlow(data)
    if issue_id.startswith(BACKUP_AVAILABLE):
        return BackupFlow(data)
    if issue_id == ISSUE_RESTART:
        return RestartFlow()
    if issue_id.startswith(ISSUE_DUPLICATE):
        return DuplicateFlow(data)
    # Only the issues above are fixable; any other one has nothing to confirm.
    return ConfirmRepairFlow()
