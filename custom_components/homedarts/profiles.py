"""Player profiles: statistics and personal bests per name, matches and head-to-head.

Profiles exist for named players only; a name is the same player regardless of
upper and lower case. Legs count in every game; X01 legs add the averages and
the checkout rate, Cricket legs the marks per round. The highest checkout and
the fewest darts come from X01 legs with double out only; the fewest darts
also only from legs a player played alone, from one of the X01 start scores.
A rated match moves the ratings of its players, see rating.py. The history of
the last matches keeps the numbers of each match summary, which the players
card asks for when a match of the history is opened.
"""

from __future__ import annotations

import copy
import math
import re
from collections.abc import Iterable, Sequence
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any

from .darts import by_name, shown, valid
from .doubles import DoubleStats
from .moments import stamp
from .rating import DIGITS, RECENT_LEGS, START_RATING, rating_changes

# The X01 start scores; a leg from another start sets no fewest darts.
GAMES = (101, 301, 501, 701, 901, 1001)
# The bests of a profile that a merge keeps the better of; every other whole
# number of a profile is a count that a merge adds up.
BESTS = ("highest_visit", "highest_checkout", "best_mpr")

# The matches of the history, with the numbers of their summaries: enough for a
# few evenings or a tournament of eight in groups, and few enough that the list
# without the summaries fits the attributes of the last match sensor.
MATCH_HISTORY = 50
NAME_LENGTH = 20
# Characters no player name contains: Home Assistant would render curly
# brackets, percent and number signs as a template where a name goes into a
# file name or a message, and control characters break both.
NAME_EXCLUDED = re.compile(r"[{}%#\x00-\x1f\x7f-\x9f]")
# The entity ID of a person in Home Assistant, as Home Assistant checks entity
# IDs: slugs without a double underscore, none at either end, and nothing after
# them, not even the line break that `$` lets through.
PERSON = re.compile(r"^(?!.+__)person\.(?!_)[\da-z_]+(?<!_)\Z")


def match_summary(saved: object) -> dict[str, Any] | None:
    """The numbers of a match summary as the history keeps them: whether the
    match was played with double out, and every player's numbers; None if
    invalid. The format, the winner and the end are those of the match."""
    if not isinstance(saved, dict):
        return None
    players = saved.get("players")
    if not isinstance(players, list) or not all(
        isinstance(player, dict) for player in players
    ):
        return None
    return {
        "double_out": saved.get("double_out") is not False,
        "players": copy.deepcopy(players),
    }


def valid_name(name: str) -> bool:
    """Whether a player name is free of the characters no name contains."""
    return NAME_EXCLUDED.search(name) is None


def clean_name(name: str) -> str:
    """A player name as the games keep it: without the characters no name
    contains, at most 20 characters long, and trimmed, also where the cut
    leaves a space at the end: a clean name stays as it is."""
    return NAME_EXCLUDED.sub("", name).strip()[:NAME_LENGTH].rstrip()


def _key(name: str) -> str:
    return clean_name(name).casefold()


def renamed_seats(players: list[Any], names: Iterable[str], name: str) -> list[Any]:
    """The players of a stored match, with the new name for those named one of
    these names, in any upper and lower case."""
    keys = {_key(other) for other in names}
    return [
        {**player, "name": name}
        if isinstance(player, dict)
        and isinstance(player.get("name"), str)
        and _key(player["name"]) in keys
        else player
        for player in players
    ]


def _person(value: object) -> str | None:
    """A person entity ID such as person.alex, or None."""
    if not isinstance(value, str) or not PERSON.match(value):
        return None
    return value


def _ratio(part: int, whole: int, factor: int, digits: int) -> float | None:
    return round(part * factor / whole, digits) if whole else None


def _count(value: object) -> int:
    return value if type(value) is int and value >= 0 else 0


def _plain_leg(leg: object) -> bool:
    """Whether a stored recent leg is its points and at least one dart."""
    return (
        isinstance(leg, list)
        and len(leg) == 2
        and type(leg[0]) is int
        and type(leg[1]) is int
        and leg[0] >= 0
        and leg[1] > 0
    )


def _results(names: Iterable[str | None], side: Sequence[int]) -> dict[str, bool]:
    """Every named player of a match by key, and whether one of their seats won."""
    won: dict[str, bool] = {}
    for index, name in enumerate(names):
        if key := _key(name or ""):
            won[key] = won.get(key, False) or index in side
    return won


@dataclass
class Profile:
    """Lifetime numbers of one player."""

    name: str
    legs_played: int = 0
    legs_won: int = 0
    matches_played: int = 0
    matches_won: int = 0
    x01_darts: int = 0
    x01_points: int = 0
    first9_points: int = 0
    first9_darts: int = 0
    at_double: int = 0
    checkouts: int = 0
    cricket_darts: int = 0
    cricket_marks: int = 0
    highest_visit: int = 0
    highest_checkout: int = 0
    best_mpr: float = 0.0
    # Start score -> fewest darts for a won X01 leg.
    fewest_darts: dict[str, int] = field(default_factory=dict)
    # Double -> attempts and hits.
    doubles: dict[str, list[int]] = field(default_factory=dict)
    last_played: str | None = None
    # The Home Assistant person this player is, for the picture and presence.
    person: str | None = None
    # The dart as the player dressed it, see darts.py; empty where the name decides.
    dart: dict[str, str] = field(default_factory=dict)
    # The strength of the player, and the matches that moved it.
    rating: float = START_RATING
    rated_matches: int = 0
    # Points and darts of the last X01 legs, the newest first.
    recent_legs: list[list[int]] = field(default_factory=list)

    def double_stats(self) -> DoubleStats:
        stats = DoubleStats()
        stats.counts = self.doubles
        return stats

    def recent_average(self) -> float | None:
        """The 3-dart average of the last X01 legs, which a fair start goes by;
        of a player who played none since these are kept, the lifetime average."""
        if not self.recent_legs:
            return _ratio(self.x01_points, self.x01_darts, 3, 2)
        points = sum(leg[0] for leg in self.recent_legs)
        darts = sum(leg[1] for leg in self.recent_legs)
        return _ratio(points, darts, 3, 2)

    def _join(self, other: Profile) -> None:
        """The rating and the recent legs of one player from two profiles, before
        the counts add up: each rating weighs by the matches that moved it, and
        the legs of the profile that played last come first."""
        matches = self.rated_matches + other.rated_matches
        if matches:
            total = self.rating * self.rated_matches
            total += other.rating * other.rated_matches
            self.rating = round(total / matches, DIGITS)
        newer, older = self, other
        if (other.last_played or "") > (self.last_played or ""):
            newer, older = other, self
        self.recent_legs = [*newer.recent_legs, *older.recent_legs][:RECENT_LEGS]

    def merge(self, other: Profile) -> None:
        """Take over the numbers of another profile of the same player, from
        another board or under another name, as if one name had thrown every
        dart: the counts add up, the better bests stay, and the person is this
        profile's, or the other one's."""
        self._join(other)
        for key, value in asdict(other).items():
            if key in BESTS:
                setattr(self, key, max(getattr(self, key), value))
            elif type(value) is int:
                setattr(self, key, getattr(self, key) + value)
        for game, darts in other.fewest_darts.items():
            self.fewest_darts[game] = min(self.fewest_darts.get(game, darts), darts)
        for double, (attempts, hits) in other.doubles.items():
            count = self.doubles.setdefault(double, [0, 0])
            count[0] += attempts
            count[1] += hits
        self.last_played = max(self.last_played or "", other.last_played or "") or None
        self.person = self.person or other.person
        self.dart = self.dart or other.dart

    def summary(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "legs_played": self.legs_played,
            "legs_won": self.legs_won,
            "matches_played": self.matches_played,
            "matches_won": self.matches_won,
            "average": _ratio(self.x01_points, self.x01_darts, 3, 2),
            "first_9_average": _ratio(self.first9_points, self.first9_darts, 3, 2),
            "checkout_rate": _ratio(self.checkouts, self.at_double, 100, 1),
            "mpr": _ratio(self.cricket_marks, self.cricket_darts, 3, 2),
            "highest_visit": self.highest_visit or None,
            "highest_checkout": self.highest_checkout or None,
            "best_mpr": self.best_mpr or None,
            "fewest_darts": dict(self.fewest_darts),
            "doubles": self.double_stats().snapshot(),
            "last_played": self.last_played,
            "person": self.person,
            "dart": shown(
                {**by_name(_key(self.name)), **self.dart}, self.highest_visit
            ),
            # No rating before the first match that moves it.
            "rating": self.rating if self.rated_matches else None,
            "rated_matches": self.rated_matches,
            "recent_average": self.recent_average(),
        }

    @classmethod
    def restored(cls, saved: dict[str, Any]) -> Profile | None:
        name = saved.get("name")
        name = clean_name(name) if isinstance(name, str) else ""
        if not name:
            return None
        profile = cls(name=name)
        for key, value in asdict(cls(name="")).items():
            if type(value) is int:
                setattr(profile, key, _count(saved.get(key)))
        mpr = saved.get("best_mpr")
        if isinstance(mpr, int | float) and not isinstance(mpr, bool) and mpr >= 0:
            profile.best_mpr = float(mpr)
        fewest = saved.get("fewest_darts")
        if isinstance(fewest, dict):
            profile.fewest_darts = {
                str(game): darts
                for game, darts in fewest.items()
                if str(game).isdigit() and type(darts) is int and darts > 0
            }
        doubles = DoubleStats()
        doubles.restore(saved.get("doubles"))
        profile.doubles = doubles.counts
        if isinstance(saved.get("last_played"), str):
            profile.last_played = saved["last_played"]
        profile.person = _person(saved.get("person"))
        profile.dart = valid(saved.get("dart")) or {}
        rating = saved.get("rating")
        if (
            isinstance(rating, int | float)
            and not isinstance(rating, bool)
            and math.isfinite(rating)
        ):
            profile.rating = float(rating)
        recent = saved.get("recent_legs")
        if isinstance(recent, list):
            profile.recent_legs = [list(leg) for leg in recent if _plain_leg(leg)][
                :RECENT_LEGS
            ]
        return profile


class Profiles:
    """Every named player, the last matches and who beat whom."""

    def __init__(self) -> None:
        self.players: dict[str, Profile] = {}
        self.matches: list[dict[str, Any]] = []
        # "a\x00b" with names in a fixed order -> wins of a and of b.
        self.head_to_head: dict[str, list[int]] = {}

    def spelled(self, name: str) -> str:
        """A name as its player's profile spells it, such as Alex for alex; a new
        name as it is."""
        profile = self.players.get(_key(name))
        return profile.name if profile else name

    def rate(self, name: str, cricket: bool) -> float | None:
        """A player's 3-dart average, or marks per round in Cricket; None
        before the player's first darts of the game."""
        profile = self.players.get(_key(name))
        if profile is None:
            return None
        if cricket:
            return _ratio(profile.cricket_marks, profile.cricket_darts, 3, 2)
        return _ratio(profile.x01_points, profile.x01_darts, 3, 2)

    def recent_average(self, name: str) -> float | None:
        """A player's 3-dart average of the last X01 legs, see Profile."""
        profile = self.players.get(_key(name))
        return profile.recent_average() if profile else None

    def _profile(self, name: str | None, now: datetime) -> Profile | None:
        name = clean_name(name) if name else ""
        if not name:
            return None
        key = _key(name)
        if key not in self.players:
            self.players[key] = Profile(name=name)
        profile = self.players[key]
        profile.last_played = stamp(now)
        return profile

    # -- recording -------------------------------------------------------------

    def visit(self, name: str | None, points: int, now: datetime) -> None:
        """The score of an X01 visit: nothing for a bust or before double in."""
        if profile := self._profile(name, now):
            profile.highest_visit = max(profile.highest_visit, points)

    def doubles(
        self, name: str | None, attempts: list[tuple[str, bool]], now: datetime
    ) -> None:
        """Darts a player threw at doubles."""
        if attempts and (profile := self._profile(name, now)):
            profile.double_stats().record(attempts)

    def preferred(self, name: str | None) -> tuple[str, ...]:
        """The doubles a named player hits best, strongest first."""
        profile = self.players.get(_key(name)) if name and name.strip() else None
        return profile.double_stats().preferred() if profile else ()

    def leg(
        self, game: int | str, players: list[dict[str, Any]], now: datetime
    ) -> None:
        """A finished leg, with every player's numbers of that leg."""
        for entry in players:
            profile = self._profile(entry.get("name"), now)
            if profile is None:
                continue
            won = entry.get("won") is True
            team = entry.get("team") is True
            profile.legs_played += 1
            profile.legs_won += int(won)
            darts = _count(entry.get("darts"))
            if isinstance(game, int):
                profile.x01_darts += darts
                profile.x01_points += _count(entry.get("points"))
                if darts:
                    profile.recent_legs.insert(0, [_count(entry.get("points")), darts])
                    del profile.recent_legs[RECENT_LEGS:]
                profile.first9_points += _count(entry.get("first9_points"))
                profile.first9_darts += _count(entry.get("first9_darts"))
                profile.at_double += _count(entry.get("at_double"))
                double_out = entry.get("double_out") is True
                # In a team, the checkout counts for the partner who threw it.
                checkout = _count(entry.get("checkout"))
                if won and double_out and checkout:
                    profile.checkouts += 1
                    profile.highest_checkout = max(profile.highest_checkout, checkout)
                # The fewest darts count for the score the player really started
                # from, only for a leg the player played alone, and not for a
                # leg the round limit decided.
                start = entry.get("start", game)
                alone = not team and entry.get("rounds") is None
                if won and darts and double_out and start in GAMES and alone:
                    best = profile.fewest_darts.get(str(start))
                    profile.fewest_darts[str(start)] = min(best or darts, darts)
            elif game == "cricket":
                marks = _count(entry.get("marks"))
                profile.cricket_darts += darts
                profile.cricket_marks += marks
                # Marks of a team leg are no one player's best.
                if won and darts and not team:
                    profile.best_mpr = max(
                        profile.best_mpr, round(marks * 3 / darts, 2)
                    )

    def match(
        self,
        game: int | str,
        players: list[dict[str, Any]],
        winner: int,
        legs_to_win: int,
        sets_to_win: int,
        winners: list[int] | None = None,
        started: str | None = None,
        *,
        now: datetime,
        rated: bool = False,
        summary: dict[str, Any] | None = None,
        draw: bool = False,
    ) -> None:
        """A finished match of several players: history, head-to-head and, for a
        rated match, the ratings. The history keeps the numbers of the match
        summary with it, see match_summary.

        A draw has no winner: winner and winners name one side of the two, the
        players count the match as played but not won, and the head-to-head
        records stay as they are; the ratings move as for half a win.

        In a team match, both players of the winning team win it, and each of
        them beats both opponents; partners play no head-to-head. A player in
        two seats, by names kept from before each seat needed a name of its
        own, plays the match once and never against themselves. The match
        started with its first dart, for the training calendar.
        """
        side = winners or [winner]
        names = [entry.get("name") for entry in players]
        for name in names:
            self._profile(name, now)
        won = _results(names, side)
        if rated:
            for key, change in self._changes(won, draw).items():
                profile = self.players[key]
                profile.rating = round(profile.rating + change, DIGITS)
                profile.rated_matches += 1
        if draw:
            won = dict.fromkeys(won, False)
        for key, victory in won.items():
            self.players[key].matches_played += 1
            self.players[key].matches_won += int(victory)
        match: dict[str, Any] = {
            "started": started,
            "ended": stamp(now),
            "game": game,
            "legs_to_win": legs_to_win,
            "sets_to_win": sets_to_win,
            "winner": None if draw else winner + 1,
            "players": [dict(entry) for entry in players],
        }
        if draw:
            match["draw"] = True
        elif len(side) > 1:
            match["winners"] = [index + 1 for index in side]
        if details := match_summary(summary):
            match["summary"] = details
        self.matches.insert(0, match)
        del self.matches[MATCH_HISTORY:]
        losers = [key for key, victory in won.items() if not victory]
        for champion in [key for key, victory in won.items() if victory]:
            for other in losers:
                self._beat(champion, other)

    def _changes(self, won: dict[str, bool], draw: bool = False) -> dict[str, float]:
        """What a match adds to each player's rating, by key, for a draw with
        the two sides of `won`; a player without a profile yet stands where a
        new one starts."""
        new = Profile(name="")
        standing = {
            key: (profile.rating, profile.rated_matches)
            for key, profile in ((key, self.players.get(key, new)) for key in won)
        }
        return rating_changes(
            standing,
            [key for key, victory in won.items() if victory],
            [key for key, victory in won.items() if not victory],
            draw=draw,
        )

    def changes(
        self, names: Sequence[str | None], side: Sequence[int], draw: bool = False
    ) -> list[dict[str, Any]]:
        """What a rated match that these seats win, or draw, does to the ratings
        of its players, before it is booked: each player's name, new rating and
        change."""
        changes = self._changes(_results(names, side), draw)
        result: dict[str, dict[str, Any]] = {}
        for name in names:
            key = _key(name or "")
            if key in changes and key not in result:
                profile = self.players.get(key, Profile(name=clean_name(name or "")))
                result[key] = {
                    "name": profile.name,
                    "rating": round(profile.rating + changes[key], DIGITS),
                    "change": changes[key],
                }
        return list(result.values())

    def _beat(self, champion: str, other: str) -> None:
        """A win of the champion over another player, both by their keys."""
        first, second = sorted((champion, other))
        wins = self.head_to_head.setdefault(f"{first}\x00{second}", [0, 0])
        wins[0 if first == champion else 1] += 1

    def seasoned(self, name: str | None) -> bool:
        """Whether somebody with this name has finished a match here before."""
        profile = self.players.get(_key(name or ""))
        return profile is not None and profile.matches_played > 0

    def unknown(self, name: str | None) -> bool:
        """Whether nobody with this name has ever thrown a dart of a game here."""
        return _key(name or "") not in self.players

    def strangers(self, first: str | None, second: str | None) -> bool:
        """Whether two players who have both played matches never had one together."""
        both = {_key(first or ""), _key(second or "")}
        return (
            self.seasoned(first)
            and self.seasoned(second)
            and not any(both == set(pair.split("\x00")) for pair in self.head_to_head)
            and not any(
                both <= {_key(entry.get("name") or "") for entry in match["players"]}
                for match in self.matches
            )
        )

    def delete(self, name: str) -> bool:
        """Forget a player and their head-to-head records; matches stay."""
        key = _key(name)
        if key not in self.players:
            return False
        del self.players[key]
        for pair in [pair for pair in self.head_to_head if key in pair.split("\x00")]:
            del self.head_to_head[pair]
        return True

    def rename(self, name: str, new_name: str) -> bool | None:
        """Give a player a new name in the profile, the head-to-head records
        and the matches of the history; a new spelling of the same name, such
        as Sam for sam, is a new name too.

        A name that another profile has already merges the player into that
        profile, see Profile.merge, under the new spelling: the head-to-head
        records against the same players add up, and those of the two against
        each other go, as no player plays against themselves. Returns whether
        the profiles merged; None without a profile by that name or a new name.
        """
        old, spelled = _key(name), clean_name(new_name)
        new = spelled.casefold()
        if old not in self.players or not new:
            return None
        profile = self.players[old]
        target = self.players.get(new) if new != old else None
        kept = profile
        if target is not None:
            target.merge(profile)
            kept = target
        kept.name = spelled
        # The player keeps the place of the name that played first.
        players: dict[str, Profile] = {}
        for key, other in self.players.items():
            if key in (old, new):
                players.setdefault(new, kept)
            else:
                players[key] = other
        self.players = players
        records, self.head_to_head = self.head_to_head, {}
        for pair, wins in records.items():
            keys = [new if key == old else key for key in pair.split("\x00")]
            if keys[0] == keys[1]:
                continue
            ordered = sorted(keys)
            counts = wins if ordered == keys else wins[::-1]
            merged = self.head_to_head.setdefault("\x00".join(ordered), [0, 0])
            merged[0] += counts[0]
            merged[1] += counts[1]
        for match in self.matches:
            match["players"] = renamed_seats(match["players"], (name, spelled), spelled)
            if details := match.get("summary"):
                # A summary of its own: the one it takes the place of may still
                # be in the copy of the games to undo a visit, see stored().
                match["summary"] = {
                    **details,
                    "players": renamed_seats(
                        details["players"], (name, spelled), spelled
                    ),
                }
        return target is not None

    def link(self, name: str, person: str) -> bool:
        """Make a player a Home Assistant person; a person is one player only.

        Linking creates the profile of a player who has not played yet, so the
        picture shows from the first game. False without a valid name or person.
        """
        name = clean_name(name)
        if not name or _person(person) is None:
            return False
        key = _key(name)
        for other in self.players.values():
            if other.person == person:
                other.person = None
        profile = self.players.setdefault(key, Profile(name=name))
        profile.person = person
        return True

    def dress(self, name: str, dart: dict[str, str]) -> None:
        """What a player chose of the dart, nothing for that of the name; a player who has
        not played yet gets a profile for it, as with a person."""
        if dart:
            made = Profile(name=clean_name(name))
            self.players.setdefault(_key(name), made).dart = dart
        elif profile := self.players.get(_key(name)):
            profile.dart = {}

    def hand_dart(self, name: str, dart: dict[str, str]) -> None:
        """The dart of somebody who has this name now, unless the player has one."""
        profile = self.players.get(_key(name))
        if dart and not (profile and profile.dart):
            self.dress(name, dart)

    def only_dressed(self, name: str) -> bool:
        """Whether a profile holds nothing but a dart."""
        profile = self.players.get(_key(name))
        return profile is not None and profile == Profile(
            name=profile.name, dart=profile.dart
        )

    def unlink(self, name: str) -> bool:
        """Forget which person a player is; False when there is no such profile."""
        profile = self.players.get(_key(name))
        if profile is None:
            return False
        profile.person = None
        return True

    # -- storage ---------------------------------------------------------------

    def merge(self, other: Profiles) -> None:
        """Take over the players, matches and head-to-head records of another
        board. A name is the same player in any upper and lower case, and a
        person stays with the player linked to it here."""
        persons = {profile.person for profile in self.players.values()}
        for key, theirs in other.players.items():
            if theirs.person in persons:
                theirs.person = None
            if key in self.players:
                self.players[key].merge(theirs)
            else:
                self.players[key] = theirs
        # The same match is there once, with its summary where one side kept
        # it: a backup made before the history kept summaries has none.
        known = sorted(
            [*self.matches, *other.matches], key=lambda match: "summary" not in match
        )
        unique: list[dict[str, Any]] = []
        for match in known:
            if _plain(match) not in map(_plain, unique):
                unique.append(match)
        unique.sort(key=lambda match: match["ended"], reverse=True)
        self.matches = unique[:MATCH_HISTORY]
        for pair, (first, second) in other.head_to_head.items():
            wins = self.head_to_head.setdefault(pair, [0, 0])
            wins[0] += first
            wins[1] += second

    def stored(self) -> dict[str, Any]:
        """The profiles, the matches and the head-to-head records to keep. What
        a match holds is shared and never changes: a rename gives the match new
        players, so no copy of the history needs one of each match."""
        return {
            "players": [asdict(profile) for profile in self.players.values()],
            "matches": [dict(match) for match in self.matches],
            "head_to_head": {
                pair: list(wins) for pair, wins in self.head_to_head.items()
            },
        }

    def restore(self, saved: object) -> None:
        if not isinstance(saved, dict):
            return
        players = saved.get("players")
        self.players = {}
        for entry in players if isinstance(players, list) else []:
            if isinstance(entry, dict) and (profile := Profile.restored(entry)):
                self.players[_key(profile.name)] = profile
        matches = saved.get("matches")
        self.matches = [
            _restored_match(match)
            for match in (matches if isinstance(matches, list) else [])
            if isinstance(match, dict)
            and isinstance(match.get("ended"), str)
            and isinstance(match.get("players"), list)
        ][:MATCH_HISTORY]
        pairs = saved.get("head_to_head")
        # Earlier versions stored a player in two seats against themselves.
        self.head_to_head = {
            pair: list(wins)
            for pair, wins in (pairs if isinstance(pairs, dict) else {}).items()
            if isinstance(pair, str)
            and pair.count("\x00") == 1
            and len(set(pair.split("\x00"))) == 2
            and isinstance(wins, list)
            and len(wins) == 2
            and all(type(win) is int and win >= 0 for win in wins)
        }

    # -- state -----------------------------------------------------------------

    def summary(self, ended: str) -> dict[str, Any] | None:
        """The numbers of the summary of the match of the history that ended
        then, see match_summary; None for a match that is gone or that the
        history kept without them, as before version 2.4."""
        for match in self.matches:
            if match["ended"] == ended and "summary" in match:
                details: dict[str, Any] = copy.deepcopy(match["summary"])
                return details
        return None

    def snapshot(self) -> dict[str, Any]:
        """The players, the matches and the head-to-head records for the
        sensors. A match says only whether the history keeps its summary, which
        the cards ask for by the end of the match, see summary(): the numbers of
        every summary would make the attributes of the sensor too large."""
        names = {key: profile.name for key, profile in self.players.items()}
        return {
            "players": [
                profile.summary()
                for profile in sorted(
                    self.players.values(),
                    key=lambda profile: profile.last_played or "",
                    reverse=True,
                )
            ],
            "matches": [_listed(match) for match in self.matches],
            "head_to_head": [
                {
                    "players": [names.get(key, key) for key in pair.split("\x00")],
                    "wins": list(wins),
                }
                for pair, wins in sorted(
                    self.head_to_head.items(), key=lambda item: -sum(item[1])
                )
            ],
        }


def _restored_match(saved: dict[str, Any]) -> dict[str, Any]:
    """A stored match of the history, with the numbers of its summary only
    where they are valid."""
    match = dict(saved)
    details = match_summary(match.pop("summary", None))
    if details:
        match["summary"] = details
    return match


def _plain(match: dict[str, Any]) -> dict[str, Any]:
    """A match of the history without the numbers of its summary."""
    return {key: value for key, value in match.items() if key != "summary"}


def _listed(match: dict[str, Any]) -> dict[str, Any]:
    """A match of the history as the sensor lists it: without the numbers of
    its summary, but with whether the history keeps them."""
    listed = _plain(match)
    if "summary" in match:
        listed["details"] = True
    return listed
