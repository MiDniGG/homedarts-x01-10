"""The host: the caller leads through an evening, and not only through a leg.

He welcomes everybody to the first game, says who plays whom and what is special about
it, knows where a match stands between two legs, asks for one more game and says good
night. What he says is a saying like all others, see sayings.py: a fact, in the words of
each language, that a dart ends, and that an undo takes back.

What a line asks for has to be true, and some of it is about somebody: whoever won the
last match is {name} then, and the one who lost it {other}. So the board chooses first
whom the host talks about, once for all languages, and then the words of each. What is
rare goes before what always fits, and each line comes once in an evening.

A thread runs through the evening: at the beginning the host asks who stops whoever won
the last one, and the match or the end of the evening answers it. The answer is only told
where the question was, and the evening itself knows whether somebody has, also where he
had no time to say so.

A break is not the end of an evening. Who comes back after one is welcomed again, and only
after a long rest, or where somebody ends the evening, he says good night.
"""

from __future__ import annotations

import random
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from .const import LANGUAGES
from .evening import Evening, Seat, key_of
from .profiles import Profiles
from .sayings import (
    ALWAYS,
    CHEEK,
    EVERY,
    GAGS,
    NAME,
    OFTEN,
    OTHER,
    ROOM,
    SAYINGS,
    SOMETIMES,
    WINS,
    Saying,
    Sayings,
    gag,
    is_evening,
)

WELCOME, MATCH, BREAK = "host_welcome", "host_match", "host_between"
NEXT, BYE = "host_next", "host_bye"
# What is said before the first dart of a match, and what once it is over.
OPENINGS = (WELCOME, MATCH)
AFTERWARDS = (NEXT, BYE)

# How surely the host says who plays, something between two legs, and asks for another
# game. The first match of an evening and what is in SURE are never without a word.
OPENS = {SOMETIMES: 0.6, OFTEN: 0.95, ALWAYS: 1}
BREAKS = {SOMETIMES: 0.5, OFTEN: 0.9, ALWAYS: 1}
ASKS = {SOMETIMES: 0.4, OFTEN: 0.9, ALWAYS: 1}
SURE = ("still", "returned", "decider", "back", "stopped", "near")
# Whoever has just heard something about the dart that won a leg hears nothing more so soon.
APART = timedelta(seconds=12)
# After a match: when he asks for another one, and when he says good night. Whoever only
# gets something to eat is back by then.
AFTER = ((NEXT, timedelta(seconds=20)), (BYE, timedelta(minutes=15)))
# Who has thrown nothing for so long comes back, and hears so once in a while.
REST, BACK_AGAIN = timedelta(minutes=5), timedelta(hours=1)
# Whoever ends an evening within so long after its last dart is still there.
THERE = timedelta(minutes=30)
# A bot would throw into every line: before the first dart of a leg it waits for a short one,
# of so many letters, so many seconds at most. The host says so many letters in a second, and
# begins a moment after the leg.
SHORT, WAITS, LETTERS, BEGINS = 75, 6.0, 14, 0.5
# Later than so long after it was time for it, nobody wants to hear it any more.
MISSED = timedelta(seconds=30)
# So many matches and so much time make an evening that ends with a good night.
FULL, LONG = 3, timedelta(minutes=45)
# So many matches in a row won by the same player, against the same other one, and so many
# legs behind that whoever is level again has come a long way.
STREAK, LOST = 3, 2
# From this score on, a leg is one that takes a while: with the first average it was over at
# once, and up to the second one it took its time.
LONG_LEG, QUICK, SLOW = 301, 75, 30
# The question of an evening, and its answers.
QUESTION, ANSWERS = "champion", {"stopped", "defended", "beaten"}

# What is true so often that it makes a line no better, and what makes it much better: with
# 100, nothing else is said.
COMMON = ("company", "alone", "three", "each", "evening", "known", "two")
SURELY = 100
RARE = dict.fromkeys(("still", "returned", *ANSWERS), SURELY) | dict.fromkeys(
    ("champion", "new", "decider", "back", "near", "crowned"), 12
)
SPECIAL = 4
# Lines about whoever is behind.
TEASES = ("ahead", "one", "far", "streak")


@dataclass(frozen=True)
class Stage:
    """What the host knows as he speaks."""

    seats: Sequence[Seat]
    now: datetime
    # What is true, each with the seats, from 1, of those whom it is about.
    true: dict[str, tuple[int, ...]]
    # Where the board hangs, if somebody has told Home Assistant.
    room: str | None = None
    # Whether a bot throws next, which waits only for a short line.
    short: bool = False

    def about(self, saying: Saying) -> tuple[int, ...] | None:
        """Whom a line is about; None where it isn't true, or somebody in it has no
        name."""
        asked = saying.when.split()
        if not all(what in self.true for what in asked):
            return None
        about = max((self.true[what] for what in asked), key=len, default=())
        names = [self.seats[seat - 1].name for seat in about]
        named = [mark for mark, name in zip((NAME, OTHER), names, strict=False) if name]
        marks = [mark for mark in (NAME, OTHER) if mark in saying.say]
        return about if all(mark in named for mark in marks) else None


def _true(facts: dict[str, bool]) -> dict[str, tuple[int, ...]]:
    return {what: () for what, true in facts.items() if true}


def room(
    seats: Sequence[Seat], evening: Evening, now: datetime
) -> dict[str, tuple[int, ...]]:
    """What is true of those who play, whatever they do."""
    people = sum(not seat.bot for seat in seats)
    running = gag(evening.everybody(now).moments)
    return _true(
        {
            "company": people > 1,
            "alone": len(seats) == 1,
            "three": people > 2,
            "evening": is_evening(now),
            **{f"gag={moment}": moment == running for moment in GAGS},
        }
    )


def _returned(
    seats: Sequence[Seat], evening: Evening, now: datetime
) -> dict[str, tuple[int, ...]]:
    """Whether they come back, after a break or even after the good night: each of them has
    thrown in this evening."""
    last = evening.last_at
    people = [evening.known(seat) for seat in seats if not seat.bot]
    here = all(share is not None and share.here for share in people)
    if last is None or not here or evening.new(now):
        return {}
    if evening.good_night and evening.good_night > last:
        return {"still": ()}
    again = evening.welcomed is None or now - evening.welcomed >= BACK_AGAIN
    return {"returned": ()} if again and now - last >= REST else {}


def opening(
    seats: Sequence[Seat],
    sayings: Sayings,
    profiles: Profiles,
    now: datetime,
    teams: bool = False,
) -> dict[str, tuple[int, ...]]:
    """What is true as a match begins."""
    evening = sayings.evening
    people = [place for place, seat in enumerate(seats, 1) if not seat.bot]
    names = [seats[place - 1].name for place in people]
    two = (1, 2) if len(seats) == len(people) == 2 else ()
    true = room(seats, evening, now) | _returned(seats, evening, now)
    true |= _true(
        {
            "known": all(profiles.seasoned(name) for name in names),
            "teams": teams,
            "each": len(people) > 2 and not teams,
        }
    )
    champion = _seat_of(evening.last_champion(now), seats)
    if champion and len(people) > 1:
        true["champion"] = (champion, *(one for one in two if one != champion))
    new = [place for place in people if profiles.unknown(seats[place - 1].name)]
    if len(new) == 1 < len(people) and names[people.index(new[0])]:
        true["new"] = (new[0], *(one for one in two if one != new[0]))
    if len(people) == 1:
        return true | ({"bot": (people[0],)} if len(seats) == 2 else {})
    shares = [evening.share(seats[place - 1], now) for place in people]
    most = max((share.matches for share in evening.shares.values()), default=0)
    front = [one for one in evening.shares.values() if one.matches == most >= WINS]
    if len(front) == 1 and front[0] in shares:
        # Nobody else has as many, not even somebody who only looks on.
        leader = people[shares.index(front[0])]
        true["front"] = (leader, *(place for place in two if place != leader))
    if not two:
        return true
    true["two"] = two
    if evening.duel(*shares) == evening.duel(*reversed(shares)) > 0:
        true["level"] = two
    if sayings.again(seats):
        true["same"] = two
        true |= _last(seats, evening)
    if profiles.strangers(*names):
        true["never"] = two
    return true


def _seat_of(name: str, seats: Sequence[Seat]) -> int:
    """The seat, from 1, of whoever has this name; 0 where nobody does."""
    keys = [key_of(seat.name or "") if not seat.bot else "" for seat in seats]
    return keys.index(key_of(name)) + 1 if name and key_of(name) in keys else 0


def _last(seats: Sequence[Seat], evening: Evening) -> dict[str, tuple[int, ...]]:
    """How the last match of these two went, with whoever won it first."""
    keys = [share.key if (share := evening.known(seat)) else "" for seat in seats]
    winner = keys.index(evening.won_by) + 1
    order = (winner, 3 - winner)
    return {"last": order, **({"streak": order} if evening.streak >= STREAK else {})}


def between(
    true: dict[str, tuple[int, ...]],
    legs: Sequence[int],
    needed: int,
    behind: Sequence[int],
    winner: int,
) -> dict[str, tuple[int, ...]]:
    """What is true between two legs of two players or teams: how many each has won, how
    many win the match, how many each was behind at most, and who won the last one."""
    ours, theirs = legs[winner], legs[1 - winner]
    order = (winner + 1, 2 - winner)
    lead = order if ours > theirs else order[::-1]
    most, least = max(legs), min(legs)
    found = {
        "ahead": (lead, most == 1 and least == 0),
        "level": ((), ours == theirs),
        "one": (lead, most == needed - 1 and least < most),
        "far": (lead, most == needed - 1 and least < most - 1),
        "back": (order, behind[winner] >= LOST and ours >= theirs),
    }
    return true | {what: about for what, (about, holds) in found.items() if holds}


def pace(leg: dict[str, Any], start: int) -> str:
    """Whether a leg of X01 from this score was over at once or took its time; nothing for
    one in between, and for one that is always short."""
    darts: int = leg["darts"]
    if start < LONG_LEG or darts <= 0:
        return ""
    average = start * 3 / darts
    return "quick" if average >= QUICK else "slow" if average <= SLOW else ""


def asked_for(lines: Iterable[str]) -> set[str]:
    """What these lines ask for, by their identifiers."""
    return {
        part for line in lines if line in EVERY for part in EVERY[line].when.split()
    }


def takes(lines: Iterable[str]) -> float:
    """For how many seconds a bot waits until this is said, in the language that takes
    longest."""
    longest = max(len(EVERY[line].say) for line in lines)
    return min(WAITS, BEGINS + longest / LETTERS)


def closing(
    seats: Sequence[Seat], evening: Evening, winner: int, near: bool, now: datetime
) -> dict[str, tuple[int, ...]]:
    """What is true once a match is over, which the player in this seat, from 1, has won,
    or nobody with 0; `near` where the only other one had a dart for it."""
    true = room(seats, evening, now)
    said = asked_for(evening.said)
    waits = QUESTION in said and said.isdisjoint(ANSWERS)
    champion = _seat_of(evening.champion, seats)
    keys = [share.key if (share := evening.known(seat)) else "" for seat in seats]
    stopped_by = evening.stopped_by
    stopper = keys.index(stopped_by) + 1 if stopped_by in keys else 0
    order = (winner, 3 - winner)
    if winner and len(seats) == 2:
        if near:
            true["near"] = order
        if waits and stopper == winner and champion == order[1]:
            # Nobody has done it before.
            true["stopped"] = order
    if waits and stopper and champion:
        true["beaten"] = (stopper, champion)
    best = _seat_of(evening.best(), seats)
    if best and waits and not stopped_by and best == champion:
        true["defended"] = (best,)
    elif best and (best != champion or stopped_by):
        true["crowned"] = (best,)
    return true


def _weight(saying: Saying, level: str) -> int:
    special = [part for part in saying.when.split() if part not in COMMON]
    best = max((RARE.get(part, SPECIAL) for part in special), default=1)
    return best * (3 if saying.cheek == level else 1)


def _certain(weights: list[int]) -> list[int]:
    """The weights, where what is rare enough leaves nothing to chance."""
    if max(weights) < SURELY:
        return weights
    return [weight if weight >= SURELY else 0 for weight in weights]


type Lines = dict[tuple[int, ...], dict[str, list[Saying]]]


def _lines(
    moment: str, stage: Stage, allowed: Collection[str], heard: Collection[str]
) -> Lines:
    """What can be said now, by whom it is about, in each language."""
    lines: Lines = {}
    for language in LANGUAGES:
        for saying in SAYINGS[language][moment]:
            about = stage.about(saying)
            if about is not None and saying.cheek in allowed and saying.id not in heard:
                lines.setdefault(about, {}).setdefault(language, []).append(saying)
    return lines


def _short(lines: Lines) -> Lines:
    """Those for which a bot waits; a language that has none of them keeps the others."""
    found: Lines = {}
    has = {
        language
        for words in lines.values()
        for language, some in words.items()
        if any(len(one.say) <= SHORT for one in some)
    }
    for about, words in lines.items():
        for language, some in words.items():
            kept = [one for one in some if len(one.say) <= SHORT or language not in has]
            if kept:
                found.setdefault(about, {})[language] = kept
    return found


def speak(
    sayings: Sayings, moment: str, stage: Stage, visit: int
) -> dict[str, Any] | None:
    """What the host says, as its fact tells it; None where nothing is left."""
    settings, evening = sayings.settings, sayings.evening
    level = sayings.level(moment, stage.seats, 1, stage.now)
    allowed = CHEEK[: CHEEK.index(level) + 1]
    lines = _lines(moment, stage, allowed, {*settings.banned, *evening.said})
    if not lines and evening.new(stage.now):
        # Another evening: what the last one heard is as new.
        lines = _lines(moment, stage, allowed, settings.banned)
    if not lines:
        return None
    if stage.short:
        lines = _short(lines)

    def weigh(fitting: Iterable[Saying]) -> list[int]:
        return _certain([_weight(saying, level) for saying in fitting])

    luck = random.Random(f"{sayings.luck(visit).random()}.{moment}")
    # Better about somebody of whom every language has something to say.
    best = _certain(
        [
            max(weigh(one for fitting in words.values() for one in fitting))
            for words in lines.values()
        ]
    )
    weights = [
        weight * len(words) for weight, words in zip(best, lines.values(), strict=True)
    ]
    about = luck.choices(list(lines), weights)[0]
    chosen = []
    for language in LANGUAGES:
        # A line about nobody is true all the same.
        places = dict.fromkeys((about, ()))
        fitting = [
            saying
            for place in places
            for saying in lines.get(place, {}).get(language, [])
        ]
        if fitting:
            one = luck.choices(fitting, weigh(fitting))[0]
            chosen.append((language, one))
    say = {language: saying.id for language, saying in chosen}
    return {
        "seat": about[0] if about else 1,
        **({"other": about[1]} if len(about) > 1 else {}),
        "moment": moment,
        "teases": not asked_for(say.values()).isdisjoint(TEASES),
        **(
            {"places": {"room": stage.room}}
            if any(ROOM in saying.say for _, saying in chosen)
            else {}
        ),
        "say": say,
    }
