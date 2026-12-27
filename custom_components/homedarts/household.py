"""What the people at a board chose on the scoreboard's page "Sound & show".

- **A mood of the evening** holds on every screen of the board: a party, calm or with
  children. It changes no setting and goes by itself, six quiet hours after it was chosen
  or after the last dart, as the evening itself does. The caller goes by it in sayings.py,
  a card in moods.js. What is off stays off, and nobody hears worse words than they chose.
- **Options for all screens** lie over those of the dashboards, until somebody takes them
  back. A dashboard keeps its own ones, so nothing is lost.
- **Everybody who may control the board** chooses both, as taking all of it back is one tap,
  unless an administrator keeps what holds for good to the administrators. Whoever only
  looks on chooses nothing.
- **Children** come first: only an administrator ends that mood early, as with the lock in
  the settings of the sayings.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Iterable
from datetime import UTC, datetime
from typing import Any

import voluptuous as vol

from .const import DOMAIN
from .evening import QUIET
from .moments import parse_moment, stamp
from .sayings import CHILDREN, MOODS, Settings

# Whether everybody who may control the board may also change what holds for good, until an
# administrator says otherwise.
EVERYBODY = True
# The news that a board has another voice for all its screens, or none any more.
VOICE_CHOSEN = f"{DOMAIN}_voice_chosen"
# What a card says for no mood: everything is as it was set.
USUAL = "usual"

SWITCHES = (
    "call_scores",
    "call_checkouts",
    "call_results",
    "call_match",
    "call_sayings",
    "call_sounds",
    "call_show",
    "call_route",
    "call_target",
    "teasing",
    "tension",
    "moments_sound",
)
# What an option can be, as in the editor of the scoreboard.
OPTIONS: dict[str, Any] = {
    **dict.fromkeys(SWITCHES, bool),
    "call_darts": vol.In(("off", "score", "bed")),
    "moments": vol.In(("full", "light", "off")),
    "tricks": vol.In(("party", "normal", "rare", "off")),
    "caller_voice": vol.All(str, vol.Length(max=200)),
    "skin": vol.All(str, vol.Match(r"^[a-z][a-z0-9-]{1,31}\Z")),
}
# The settings of a skin, by its id: what each can be, only the skin itself knows.
SKIN_SETTINGS = vol.Match(r"^skin_[a-z][a-z0-9-]{1,31}\Z")
SETTING = vol.Match(r"^[a-z][a-z0-9_]{0,63}\Z")
VALUE = vol.Any(None, bool, int, float, vol.All(str, vol.Length(max=200)))
# So many letters all settings of skins together take at most, as JSON: every screen gets
# them with each change, and whoever may choose could send any number of skins.
MOST = 16_000
# None takes an option back, so that the dashboards say again what holds.
CHANGES = vol.Schema(
    {vol.Optional(name): vol.Any(None, value) for name, value in OPTIONS.items()}
    | {SKIN_SETTINGS: vol.Any(None, {SETTING: VALUE})}
)


def _without_none(options: dict[str, Any]) -> dict[str, Any]:
    return {key: one for key, one in options.items() if one is not None}


class Household:
    """The choices of the people at a board, which no undo takes back."""

    def __init__(
        self, sayings: Settings, darts: Callable[[], Iterable[datetime | None]]
    ) -> None:
        """`darts` tells when the last ones landed, in a game and without one."""
        self._sayings = sayings
        self._darts = darts
        self.chosen: datetime | None = None
        self.options: dict[str, Any] = {}
        self.everybody = EVERYBODY

    @property
    def mood(self) -> str | None:
        return self._sayings.mood

    def choose(self, mood: str, now: datetime) -> None:
        self._sayings.mood, self.chosen = mood, now

    def usual(self) -> None:
        """What everybody has set holds again."""
        self._sayings.mood = self.chosen = None

    def ends(self) -> datetime | None:
        """When the mood goes, unless another dart lands; None without one."""
        if self.chosen is None:
            return None
        landed = [dart for dart in self._darts() if dart and dart.tzinfo]
        return max([self.chosen, *landed]).astimezone(UTC) + QUIET

    def new_evening(self) -> None:
        """Somebody began the evening anew by hand: every tablet can, so children stay."""
        if self.mood != CHILDREN:
            self.usual()

    def change(self, options: dict[str, Any]) -> None:
        """Raises `vol.Invalid` where the settings of skins become more than the board
        keeps, and changes nothing then."""
        together = dict(self.options)
        for key, value in options.items():
            if isinstance(value, dict):
                # Whoever chooses one setting of a skin leaves its others as they are.
                own = _without_none({**together.get(key, {}), **value})
                together[key] = own or None
            else:
                together[key] = value
        together = _without_none(together)
        skins = {key: own for key, own in together.items() if isinstance(own, dict)}
        if len(json.dumps(skins, ensure_ascii=False)) > MOST:
            raise vol.Invalid(f"All settings of skins take at most {MOST} letters")
        self.options = together

    def snapshot(self) -> dict[str, Any]:
        """For the cards of every screen, with what the caller says as it was set."""
        said = self._sayings
        return {
            **self._kept(),
            "sayings": {
                "often": said.often,
                "cheek": said.cheek,
                "children": said.children,
            },
        }

    def _kept(self) -> dict[str, Any]:
        return {
            "mood": self.mood,
            "options": self.options,
            "everybody": self.everybody,
        }

    def stored(self) -> dict[str, Any]:
        chosen = stamp(self.chosen) if self.chosen else None
        return {**self._kept(), "chosen": chosen}

    def restore(self, saved: object) -> None:
        data = saved if isinstance(saved, dict) else {}
        chosen = parse_moment(data.get("chosen"))
        if chosen and chosen.tzinfo and data.get("mood") in MOODS:
            self.choose(data["mood"], chosen)
        options = data.get("options")
        for key, value in options.items() if isinstance(options, dict) else ():
            own = value.items() if isinstance(value, dict) else None
            for one in [value] if own is None else [{name: part} for name, part in own]:
                try:
                    self.change(CHANGES({key: one}))
                except vol.Invalid:
                    # Of a later release, or broken: the dashboards say what holds.
                    continue
        self.everybody = data.get("everybody", EVERYBODY) is True
