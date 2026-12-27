"""The dart of each player: a little figure with a color, a face and a hat, which the
scoreboard and the skins draw for whoever threw.

Everybody can dress it, and nobody has to: the name decides what nobody chose, by a sum,
so it is the same on every screen and board. The cards know no rule of their own, they ask
(homedarts/darts). What the player chose is kept with the profile, and that of a guest
with the evening: only the parts that somebody really chose, a hat without a color too.

What the evening does to it is worked out and never stored: hot after three good visits
in a row, a plaster after a bust until the next visit that counts, and sleepy late at
night, until a visit of 100 or, where no points count, a good one wakes it. The cape comes with the first 180 and stays.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from typing import Any

# As many colors as can play in one game.
COLORS = (
    "#e5383b",
    "#ff8a3d",
    "#ffc21a",
    "#2a9d5b",
    "#12a5a5",
    "#3a86ff",
    "#8b5cf6",
    "#ff6fae",
)
FACES = (
    "happy",
    "cool",
    "cheeky",
    "starry",
    "grumpy",
    "moustache",
    "amazed",
    "cyclops",
)
HATS = ("none", "cap", "wool", "crown", "cowboy", "propeller", "chef", "viking")
# That of the bot, which nobody else can wear.
ROBOT = {"color": "#9aa7ba", "face": "robot", "hat": "antenna"}
# So many good visits in a row make it hot, and this visit is for good.
HOT = 3
CAPE = 180
# From this hour until that one it is sleepy, and so many visits it stays awake.
LATE, EARLY = 23, 5
AWAKE = 3
_COLOR = re.compile(r"#[0-9a-f]{6}")


def valid(dart: object) -> dict[str, str] | None:
    """The parts that somebody chose; None for anything that nobody can wear."""
    if not isinstance(dart, dict):
        return None
    color = dart.get("color", COLORS[0])
    if (
        isinstance(color, str)
        and _COLOR.fullmatch(color)
        and dart.get("face", "happy") in FACES
        and dart.get("hat", "none") in HATS
    ):
        return {part: dart[part] for part in ("color", "face", "hat") if part in dart}
    return None


def by_name(key: str) -> dict[str, str]:
    """The dart of somebody who never dressed one, by the key of the name."""
    total = 7
    for letter in key:
        total = (total * 31 + ord(letter)) % 65521
    return {
        "color": COLORS[total % 8],
        "face": FACES[total // 8 % 8],
        # Rather a hat than none.
        "hat": HATS[1 + total // 64 % 7],
    }


def apart(players: Sequence[tuple[str, dict[str, str]]]) -> list[dict[str, str]]:
    """The darts of those who play together, each with the key of the player and what they
    chose of it: whoever chose a color keeps it, and of the others no two have the same.
    The keys decide the order, so it stays when the seats change."""
    taken = {own["color"] for _, own in players if "color" in own}
    worn = [{**by_name(key), **own} for key, own in players]
    for index in sorted(range(len(players)), key=lambda one: players[one][0]):
        if "color" in players[index][1]:
            continue
        first = COLORS.index(worn[index]["color"])
        free = [COLORS[(first + step) % 8] for step in range(8)]
        color = next((one for one in free if one not in taken), free[0])
        taken.add(color)
        worn[index]["color"] = color
    return worn


def shown(
    dart: dict[str, str], highest: int, now: Sequence[str] = ()
) -> dict[str, Any]:
    """A dart as the cards get it: with what it has earned, and what it is like now."""
    return {**dart, "now": list(now), "earned": ["cape"] if highest >= CAPE else []}
