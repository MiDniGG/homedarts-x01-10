"""How well somebody throws right now, worked out from the visits of the evening.

The bot that adapts plays about as well as the players do now, see rival.py. So it has
to know that after every visit, long before a leg or an average of the evening says it.
What a visit says goes into two memories: a short one that follows the last few visits
and a long one of the evening, and both together are the form. So a player who warms up
shows it within a few visits, and a single 180 makes nobody a pro: a visit that is far
from the others counts only as far as a visit may stray.

Three things are kept, each where the games show it: the points of the X01 visits that
go for points alone, the darts at a double and those that hit it, and the marks of the
Cricket visits. The party games show the first two as well: in those at one number, a
visit counts as many points as the same player would have at the treble 20. All of them
are read on one scale that players know, the 3-dart average
of the bot that throws like that, see bot.py.

A form begins with what the profile of the player knows, and that of a stranger with a
careful guess, which the first visits soon replace. And it remembers what the player has
shown: nobody is taken for a beginner for long because of darts that miss on purpose.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import TYPE_CHECKING, Final, NamedTuple

from .bot import AVERAGE_PER_MPR, between

if TYPE_CHECKING:
    from .profiles import Profile

# What the form of a player says who throws like the bot of a level: the points of the
# visits at the treble 20, the part of the darts at a double that hit it, and the marks
# of the visits at the numbers of a Cricket game, of 20 to 15 and of 20 to 10, also those
# on a number beside the one that was aimed at. Then the visits of the party games at one
# number: their marks there, the targets that they hit in Round the World, and the
# strokes that they save in Golf, all aimed as the bot does, see party_bot.py. Worked out
# with the scatter of the bot and the memory below, 20,000 visits a level; the tests work
# the table out anew.
LEVELS: Final = (
    (5, 3.6, 0.002, 0.09, 0.16, 0.05, 0.045, 0.047),
    (10, 9.7, 0.006, 0.21, 0.39, 0.13, 0.135, 0.136),
    (15, 17.3, 0.011, 0.35, 0.64, 0.26, 0.245, 0.274),
    (20, 33.4, 0.034, 0.6, 1.09, 0.74, 0.64, 0.73),
    (30, 39.3, 0.072, 1.15, 1.68, 1.4, 1.18, 1.15),
    (40, 46.7, 0.128, 1.7, 2.13, 2.07, 1.77, 1.46),
    (50, 56.8, 0.184, 2.14, 2.51, 2.57, 2.2, 2.0),
    (60, 67.6, 0.241, 2.61, 2.87, 3.19, 2.49, 2.47),
    (70, 77.9, 0.296, 3.05, 3.32, 3.77, 2.7, 2.81),
    (80, 88.6, 0.353, 3.5, 3.71, 4.4, 2.84, 3.08),
    (90, 101.6, 0.414, 3.94, 4.09, 5.03, 2.93, 3.4),
    (100, 112.6, 0.474, 4.43, 4.56, 5.57, 2.976, 3.58),
    (110, 124.2, 0.549, 4.87, 4.95, 6.23, 2.995, 3.75),
    (120, 136.6, 0.632, 5.3, 5.36, 6.83, 2.999, 3.87),
)
# The columns of the table.
POINTS, DOUBLES, MARKS, CLOSE_MARKS = 1, 2, 3, 4
NUMBER_MARKS, NUMBER_HITS, STROKES_SAVED = 5, 6, 7
# A Cricket game with more numbers than this has them so close together on the board that
# a dart beside one of them often hits another: Tactics.
FEW_NUMBERS = 7
# Nobody knows a stranger: rather too weak a guess than one that spoils the first leg.
GUESS = 25.0
# What a new visit weighs at least in the short and in the long memory. Both begin as
# the mean of all visits, so that the first ones say the most.
SHORT, LONG = 0.3, 0.1
# The visits that what is known beforehand counts as: a guess, and the statistics.
GUESSED, KNOWN = 0.2, 5.0
# The visits after which a player has shown something, the part of it that the form
# keeps at least, and how much of it each visit leaves. Chance shows more than is there:
# a part of what the visits stray is taken off.
SHOWS, KEPT, FADES, CHANCE = 6, 0.75, 0.992, 0.4
# How far the visits of a player stray, in points and in marks: so much, a part of what
# they are worth, and at most; and so many times that, a visit counts at most.
STRAY_POINTS, STRAY_MARKS = (6.0, 0.45, 29.0), (0.5, 0.45, 1.8)
FAR = 1.4
# A visit at one number strays so far that it says only so much of one at the treble 20:
# with more, chance alone would make the bot better than its players.
SAYS = 0.4
# The form of a weak player looks better than the player is: no visit brings less than
# nothing, so the good ones stand out, and what they have shown stays. So much of the
# level counts, at the points and the doubles and in Cricket; worked out in the matches
# of the tests, so that players of every level win about as often.
WEAK_POINTS: Final = ((8, 0.85), (15, 1.0))
WEAK_MARKS: Final = ((9, 0.53), (15, 0.87), (20, 0.95), (30, 0.95), (45, 1.0))
# The darts at a double that the level of the player counts as, the most that the
# statistics do, and how much of the earlier ones each dart leaves.
DOUBLES_GUESSED, DOUBLES_KNOWN, DOUBLES_KEPT = 6, 20, 0.98
# What is left of an X01 leg when the visits no longer go for points alone: so much and
# so many visits of the player more, and never more than a hundred.
TOO_CLOSE, UP_TO = 30, (100, 1.5)
# The darts of so many visits have to begin a leg before their average says something.
FIRST_NINE = 27


def does(level: float, what: int) -> float:
    """What a player with this average does, a column of the table."""
    return between([(row[0], row[what]) for row in LEVELS], level)


def level_of(value: float, what: int) -> float:
    """The average of a player who does this, by a column of the table."""
    return between([(row[what], row[0]) for row in LEVELS], value)


class Effort(NamedTuple):
    """What a visit says of the player who threw it: the points of an X01 visit and what
    was `left` before it, the darts at a double and those that hit it, and the marks of a
    Cricket visit at its numbers, which lie `close` in Tactics; None and 0 for what it
    doesn't say. And whether it got the player nowhere: it began close to the finish and
    didn't win, or closed nothing. In a party game at one number, the points are what the
    visit brought there, and `points_of` is their column of the table."""

    points: int | None = None
    left: int = 0
    tries: int = 0
    hits: int = 0
    marks: int | None = None
    close: bool = False
    nowhere: bool = False
    points_of: int = POINTS


class Levels(NamedTuple):
    """The levels of a player: at the points, at the doubles and in Cricket."""

    points: float
    doubles: float
    marks: float


@dataclass
class Memory:
    """What the visits of one kind say: in the short and in the long memory, the most
    that the player has shown, and how many visits there were, with what was known
    beforehand; none before there is any."""

    short: float = 0.0
    long: float = 0.0
    shown: float = 0.0
    seen: float = 0.0

    @property
    def now(self) -> float:
        """The points or marks of a visit of the player now."""
        return max((self.short + self.long) / 2, self.shown * KEPT)

    def know(self, value: float, seen: float) -> None:
        """What is known before the first visit counts as so many of them."""
        if not self.seen:
            self.short = self.long = value
            self.seen = seen
            # A guess is nothing that anybody has shown.
            self.shown = value if seen >= KNOWN else 0.0

    def see(
        self,
        value: float,
        stray: tuple[float, float, float],
        worth: float = 1.0,
        says: float = 1.0,
    ) -> None:
        """A visit more. One of another kind says only a part of what others do: what it
        brought is `worth` so many times as much here, and strays so many times as
        far."""
        least, part, most = stray
        strays = min(least + part * self.now / worth, most) * worth
        self.seen += says
        # A stranger may be far from the guess: the first visits count further.
        far = strays * FAR * (1 + 1 / self.seen)
        for name, weight in (("short", SHORT), ("long", LONG)):
            known = getattr(self, name)
            step = min(max(value - known, -far), far)
            setattr(self, name, known + step * says * max(weight, 1 / self.seen))
        self.shown *= FADES
        if self.seen >= SHOWS:
            sure = (self.short + self.long) / 2 - CHANCE * strays
            self.shown = max(self.shown, sure)


@dataclass
class Form:
    """The form of a player."""

    points: Memory = field(default_factory=Memory)
    marks: Memory = field(default_factory=Memory)
    # Darts at a double and hits, of which the earlier ones fade.
    tries: float = 0.0
    hits: float = 0.0

    @classmethod
    def restored(cls, saved: dict[str, float]) -> Form:
        """As stored, see stored; what is missing has not been seen."""

        def memory(name: str) -> Memory:
            parts = asdict(Memory())
            return Memory(**{key: saved.get(f"{name}_{key}", 0.0) for key in parts})

        return cls(
            memory("points"),
            memory("marks"),
            saved.get("tries", 0.0),
            saved.get("hits", 0.0),
        )

    def stored(self) -> dict[str, float]:
        """What is known, for the store of the evening; nothing of somebody who has not
        thrown."""
        kept = {
            **{f"points_{key}": value for key, value in asdict(self.points).items()},
            **{f"marks_{key}": value for key, value in asdict(self.marks).items()},
            "tries": self.tries,
            "hits": self.hits,
        }
        return {name: round(value, 3) for name, value in kept.items() if value}

    def learn(self, profile: Profile) -> None:
        """What the statistics of the player know, where the evening says nothing yet."""
        recent = profile.recent_average()
        if recent is not None:
            points = does(recent, POINTS)
            thrown = profile.x01_points and profile.x01_darts
            if profile.first9_darts >= FIRST_NINE and thrown:
                # The first nine darts go for points alone. They are counted over all
                # legs, and the last ones say how much better or worse it goes now.
                ever = profile.x01_points / profile.x01_darts * 3
                points = (
                    profile.first9_points / profile.first9_darts * 3 * recent / ever
                )
            self.points.know(points, KNOWN)
        if profile.cricket_darts:
            rounds = profile.cricket_darts / 3
            level = profile.cricket_marks / rounds * AVERAGE_PER_MPR
            self.marks.know(does(level, MARKS), KNOWN)
        if profile.at_double and not self.tries:
            self.tries = min(profile.at_double, DOUBLES_KNOWN)
            hit = min(profile.checkouts / profile.at_double, 1)
            self.hits = self.tries * hit

    def follow(self, effort: Effort) -> None:
        """The player has thrown another visit."""
        levels = self.levels()
        if effort.points is not None:
            known = self.points.now if self.points.seen else does(levels.points, POINTS)
            # Close to the finish, a player goes for what leaves a good one.
            most, visits = UP_TO
            if effort.left > min(most, TOO_CLOSE + visits * known):
                # As many points as the same player would have at the treble 20.
                usual = does(levels.points, POINTS)
                worth = usual / does(levels.points, effort.points_of)
                self.points.know(known, GUESSED)
                if effort.points_of == POINTS:
                    self.points.see(effort.points, STRAY_POINTS)
                else:
                    brought = effort.points * worth
                    self.points.see(brought, STRAY_MARKS, worth, SAYS)
        if effort.marks is not None:
            marks = float(effort.marks)
            if effort.close:
                # Of the marks there, the board gives away the same part to everybody.
                marks *= does(levels.marks, MARKS) / does(levels.marks, CLOSE_MARKS)
            self.marks.know(does(levels.marks, MARKS), GUESSED)
            self.marks.see(marks, STRAY_MARKS)
        if effort.tries:
            kept = DOUBLES_KEPT**effort.tries
            self.tries = self.tries * kept + effort.tries
            self.hits = self.hits * kept + effort.hits

    @property
    def known(self) -> bool:
        """Whether anything is known of the player."""
        return bool(self.points.seen or self.marks.seen)

    def levels(self) -> Levels:
        """How well the player throws now; what no game has shown yet is taken from what
        the others say."""
        points = level_of(self.points.now, POINTS) if self.points.seen else None
        marks = level_of(self.marks.now, MARKS) if self.marks.seen else None
        scoring = next(one for one in (points, marks, GUESS) if one is not None)
        usual = does(scoring, DOUBLES) * DOUBLES_GUESSED
        share = (self.hits + usual) / (self.tries + DOUBLES_GUESSED)
        double, throws = level_of(share, DOUBLES), scoring if marks is None else marks
        return Levels(
            scoring * between(WEAK_POINTS, scoring),
            double * between(WEAK_POINTS, double),
            throws * between(WEAK_MARKS, throws),
        )
