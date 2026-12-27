"""The bot that adapts: it plays about as well as whoever plays against it.

After every visit of a player it looks at the form of all of them, see form.py, and
takes their middle as its own level: at the points, at the doubles and in Cricket. So it
gets better when they do, and worse when they do, all the time. Three things make it an
opponent and not a mirror:

- **a mood that the players choose:** it lets them win more often, plays even, or
  challenges them, by a level that is a little below or above theirs;
- **good and bad spells of its own,** for a leg and for a few visits, which nobody is
  told: so nobody knows how it ends;
- **towards the end of a leg it slackens only half as fast as it speeds up,** so that
  darts that miss on purpose don't pay.

It never looks at who is ahead. It doesn't miss on purpose because somebody is behind:
it plays on another level, and gives its best there.
"""

from __future__ import annotations

import math
import random
from collections.abc import Sequence
from typing import Any, NamedTuple, TypeGuard

from .bot import MAX_LEVEL, MIN_LEVEL
from .form import GUESS, Levels

# The moods, and the part of the level of the players that each of them plays: it wins
# about one leg of three, every second one, or two of three.
KIND, EVEN, TOUGH = "kind", "even", "tough"
MOODS = {KIND: 0.88, EVEN: 1.0, TOUGH: 1.14}
# With real beginners it steps closer to the board like every weak bot, but only while
# nobody gets anywhere, so many visits later, and no further than half a step of those,
# or a whole one as a challenge: most of its players stay at the line, and further steps
# would win it the leg.
WAITS = {KIND: 10, EVEN: 5, TOUGH: 2}
CLOSEST = {KIND: 0.5, EVEN: 0.5, TOUGH: 1.0}
# How much of the way down it goes with a visit once the end of a leg is near.
SLACKENS = 0.5
# Its spells, as a part of its level: how far those of a leg and of a visit stray, and
# how much of the last one each visit keeps.
LEG_SPELL, VISIT_SPELL, SPELL_KEPT = 0.06, 0.07, 0.75
# It has sped up or slackened once its level is so much of the last one it was told at
# further on, and at least so many points: less than that, and an arrow would go up and
# down beside a player who throws the same all the time.
TURNS, TURNS_LEAST = 0.3, 6.0
UP, DOWN = "up", "down"


class Turn(NamedTuple):
    """It has sped up or slackened: from one level to another."""

    trend: str
    before: int
    level: int


def middle(players: Sequence[Levels]) -> Levels:
    """The middle of what the players do; without any, a careful guess."""
    if not players:
        return Levels(GUESS, GUESS, GUESS)
    return Levels(*(sum(part) / len(players) for part in zip(*players, strict=True)))


class Rival:
    """The bot that adapts, in the match being played."""

    def __init__(self) -> None:
        # No cryptographic randomness, which a game needs not.
        self.rng = random.Random()
        self.mood = EVEN
        # What it plays now, without its mood and its spells.
        self.levels = middle([])
        self.leg_spell = self.spell = 0.0
        # The level at which it last told that it sped up or slackened, and which of the
        # two it did with the last visit of a player.
        self.told = 0.0
        self.trend: str | None = None

    # -- the players -----------------------------------------------------------------

    def meet(self, players: Sequence[Levels], what: str) -> None:
        """A match begins, or its players change before the first dart."""
        self.levels = middle(players)
        self.told, self.trend = self._plays(what), None

    def leg(self) -> None:
        """A leg begins, with a spell of its own."""
        self.leg_spell = self.rng.gauss(0, LEG_SPELL)
        self.spell = 0.0

    def follow(
        self, players: Sequence[Levels], what: str, ending: bool = False
    ) -> Turn | None:
        """A player has thrown: the form of all of them now, and whether the end of the
        leg is near. Whether it has sped up or slackened with that."""
        now = middle(players)
        if ending:
            now = Levels(
                *(
                    new if new >= old else old + (new - old) * SLACKENS
                    for old, new in zip(self.levels, now, strict=True)
                )
            )
        self.levels = now
        level, before = self._plays(what), self.told
        self.trend = None
        if abs(level - before) < max(before * TURNS, TURNS_LEAST):
            return None
        self.trend = UP if level > before else DOWN
        self.told = level
        return Turn(self.trend, round(before), round(level))

    # -- its own darts ---------------------------------------------------------------

    def _plays(self, what: str) -> float:
        level: float = getattr(self.levels, what) * MOODS[self.mood]
        # A float also at the ends, so that the store loads as it was written.
        return float(min(max(level, MIN_LEVEL), MAX_LEVEL))

    def level(self, what: str) -> int:
        """The level it plays at now, for whoever shows it: without its spells."""
        return round(self._plays(what))

    def throws(self, what: str) -> float:
        """The level of its next dart."""
        level = self._plays(what) * math.exp(self.leg_spell + self.spell)
        return min(max(level, MIN_LEVEL), MAX_LEVEL)

    def threw(self) -> None:
        """Its visit is over: the next one has a spell of its own."""
        self.spell = self.spell * SPELL_KEPT + self.rng.gauss(0, VISIT_SPELL)

    # -- stored data -----------------------------------------------------------------

    def stored(self) -> dict[str, Any]:
        return {
            "mood": self.mood,
            "levels": [round(level, 2) for level in self.levels],
            "leg_spell": round(self.leg_spell, 4),
            "spell": round(self.spell, 4),
            "told": round(self.told, 2),
            "trend": self.trend,
        }

    def restore(self, saved: dict[str, Any]) -> None:
        """As stored; a part that isn't what it should be begins anew."""
        mood, levels = saved.get("mood"), saved.get("levels")
        self.mood = mood if mood in MOODS else EVEN
        sound = isinstance(levels, list) and all(map(_number, levels))
        self.levels = (
            Levels(*map(float, levels))
            if isinstance(levels, list) and sound and len(levels) == len(Levels._fields)
            else middle([])
        )
        for name in ("leg_spell", "spell", "told"):
            value = saved.get(name)
            setattr(self, name, float(value) if _number(value) else 0.0)
        trend = saved.get("trend")
        self.trend = trend if trend in (UP, DOWN) else None


def _number(value: object) -> TypeGuard[float]:
    return isinstance(value, int | float) and math.isfinite(value)
