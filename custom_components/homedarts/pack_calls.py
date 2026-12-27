"""What a recorded voice pack says: every call with its words, its mood and its worth.

The calls come in the order of their worth, the most useful first. A pack is recorded in
this order and speaks from its first sound on, so one that takes a while, or that an engine
with a limit fills over some months, has a 180 long before it has the double 7.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, replace

from .const import LANGUAGES
from .moods import Feeling, Mood, felt, pointed
from .practice import MAX_LEGS, MAX_PLAYERS
from .sayings import UNFILTERED, recordings
from .spelling import spelled
from .takes import DRAWN, LEG, TAKEN_LEGS, TAKES

# The calls that darts-caller has no sound for, and the message with their words.
MORE_CALLS = {
    "draw": "voice_pack_draw",
    "leg_tied": "voice_pack_tie",
    "limit_leg": "voice_pack_limit_leg",
    "limit_match": "voice_pack_limit_match",
    "leave_yourself": "voice_pack_leave",
    "numbers": "voice_pack_numbers",
    "and_the_bull": "voice_pack_and_bull",
    "next_match": "voice_pack_next",
    "against": "voice_pack_against",
    "wins_tournament": "voice_pack_wins",
    "caller_on": "voice_pack_on",
    "bot": "voice_pack_bot",
    "gameshot_set": "voice_pack_set",
    "leg_leads": "voice_pack_leads",
    "leg_to": "voice_pack_to",
    "leg_zero": "voice_pack_zero",
    "legs_level_1": "voice_pack_level_one",
}
# The legs of a match that have a number in "Game shot, and the second leg", as many as the
# languages have words for, see voice_pack_ordinals; whatever comes after them is a leg.
NUMBERED_LEGS = 11
# What three darts can't score, and what nobody can check out: said once in a blue moon.
NEVER_SCORED = frozenset({163, 166, 169, 172, 173, 175, 176, 178, 179})
NEVER_OUT = frozenset({159, 162, 163, 165, 166, 168, 169})
# From this score on, a visit has a mood of its own, so the same number says what is left
# with another sound, c_120, as darts-caller calls it.
LOUD_SCORES = 100
HIGHEST_OUT = 170

_MOODS = {
    "0": Mood.TEASING,
    "26": Mood.TEASING,
    "180": Mood.SHOUT,
    "busted": Mood.ANNOYED,
    "gameshot": Mood.EXCITED,
    "matchshot": Mood.SHOUT,
    "gameshot_set": Mood.EXCITED,
    "gameon": Mood.EXCITED,
    "first_to_throw": Mood.HAPPY,
    "draw": Mood.SURPRISED,
    "leg_tied": Mood.SURPRISED,
    "limit_leg": Mood.HAPPY,
    "limit_match": Mood.HAPPY,
    "wins_tournament": Mood.SHOUT,
    "caller_on": Mood.HAPPY,
    "bullseye": Mood.HAPPY,
}
# The names of the players, as in "Game shot, and the leg, Alex!".
NAME_MOOD = Mood.HAPPY


@dataclass(frozen=True)
class Call:
    """A sound of a pack: the name of its file without the type, what it says and how.
    The takes of a call are files such as 180.mp3 and 180+2.mp3."""

    file: str
    text: str
    mood: Mood = Mood.CALM
    # The words for an engine that acts, where they differ.
    drawn: str = ""


def _mood(key: str) -> Mood:
    """The mood of a call by its key."""
    if key in _MOODS:
        return _MOODS[key]
    if key.isdigit():
        score = int(key)
        return (
            Mood.EXCITED
            if score > LOUD_SCORES
            else Mood.HAPPY
            if score > 60
            else Mood.CALM
        )
    kind, _, count = key.partition("_")
    if kind == "gameshot":
        return Mood.EXCITED
    if kind in ("marks", "runs") and int(count) > 3:
        return Mood.EXCITED if int(count) > 5 else Mood.HAPPY
    return Mood.CALM


def pack_words(say: dict[str, str]) -> dict[str, str]:
    """The words of every call a pack has, by its key, in the words
    of the caller. The scores, a bust, the game shot and the match, what a player
    requires, every dart, the targets of the training and party games, and who throws
    first are named as darts-caller names them, and so is the game shot with the number
    of its leg; it has no names for the rest: Cricket and Baseball, a tie, a draw and the
    round limit, the score to leave, the set and the score in legs, a tournament, and
    players without a name."""
    words = {"0": say["voice_pack_no_score"]}
    words.update({str(score): str(score) for score in range(1, 181)})
    words["busted"] = say["voice_pack_bust"]
    words["gameshot"] = say["voice_pack_leg"]
    words["matchshot"] = say["voice_pack_match"]
    for number, ordinal in enumerate(_ordinals(say), start=1):
        words[_leg(number)] = say["voice_pack_leg_number"].format(number=ordinal)
    words["gameon"] = say["voice_pack_game_on"]
    words["first_to_throw"] = say["voice_pack_first"]
    # Nobody is level after more legs than those that win a match, less one.
    for legs in range(2, MAX_LEGS):
        words[f"legs_level_{legs}"] = say["voice_pack_level"].format(legs=legs)
    words["you_require"] = say["voice_pack_require"]
    words.update(
        {
            f"yr_{left}": say["voice_pack_require_score"].format(remaining=left)
            for left in range(2, HIGHEST_OUT + 1)
        }
    )
    for number in range(1, 21):
        words[f"s{number}"] = str(number)
        words[f"d{number}"] = say["voice_bed_double"].format(number=number)
        words[f"t{number}"] = say["voice_bed_triple"].format(number=number)
    words["bull"] = say["voice_bed_outer"]
    words["bullseye"] = say["voice_bed_bull"]
    words["outside"] = say["voice_bed_miss"]
    words["bs_target_is"] = say["voice_pack_target"]
    words["bs_any_double"] = say["voice_pack_any_double"]
    words["bs_any_triple"] = say["voice_pack_any_treble"]
    words["marks_1"] = say["voice_pack_mark"]
    words["runs_1"] = say["voice_pack_run"]
    for count in range(2, 10):
        words[f"marks_{count}"] = say["voice_pack_marks"].format(count=count)
        words[f"runs_{count}"] = say["voice_pack_runs"].format(count=count)
    for number in range(1, 21):
        words[f"shown_{number}"] = say["voice_pack_shown"].format(number=number)
    for seat in range(1, MAX_PLAYERS + 1):
        words[f"player_{seat}"] = say["voice_player"].format(number=seat)
    words.update({key: say[text] for key, text in MORE_CALLS.items()})
    return words


def _leg(number: int) -> str:
    return LEG.format(number=number)


def _ordinals(say: dict[str, str]) -> list[str]:
    """The numbers of the legs in words, empty ones where a language has too few."""
    known = say["voice_pack_ordinals"].split(", ")
    return [*known, *[""] * NUMBERED_LEGS][:NUMBERED_LEGS]


def _numbers(numbers: Iterable[int], before: str = "") -> list[str]:
    return [f"{before}{number}" for number in numbers]


def _by_worth() -> list[str]:
    """The calls that a game needs most, the most useful first; what isn't named here
    comes after them, and what is never said at the very end."""
    return [
        *("180", "busted", "gameshot", "matchshot", "gameon", "first_to_throw", "0"),
        *_numbers(range(20, LOUD_SCORES + 1)),
        *(_leg(number) for number in range(1, 4)),
        "you_require",
        *_numbers(number for number in range(101, 180) if number not in NEVER_SCORED),
        *_numbers(range(1, 20)),
        *_numbers((left for left in range(2, 171) if left not in NEVER_OUT), "yr_"),
    ]


def _never() -> set[str]:
    """The numbers that nobody can score or has left."""
    return {*_numbers(NEVER_SCORED), *_numbers(NEVER_OUT, "yr_")}


def _takes(say: dict[str, str], language: str) -> list[Call]:
    """The further takes of the great calls: all second ones, then the third ones."""
    ordinals = _ordinals(say)[:TAKEN_LEGS]
    found = []
    for key, takes in TAKES[language].items():
        for number, take in enumerate(takes, start=2):
            places = enumerate(ordinals, start=1) if key == LEG else [(0, "")]
            found += [
                (
                    number,
                    Call(
                        f"{key.format(number=leg)}+{number}",
                        take.text.format(number=ordinal),
                        take.mood,
                        take.drawn.format(number=ordinal),
                    ),
                )
                for leg, ordinal in places
            ]
    return [call for _, call in sorted(found, key=lambda one: one[0])]


def _first_takes(say: dict[str, str], language: str) -> list[Call]:
    """Every call once, the most useful first."""
    words = pack_words(say)
    drawn = dict(DRAWN[language])
    leg = drawn.pop(LEG)
    for number, ordinal in enumerate(_ordinals(say), start=1):
        drawn[_leg(number)] = leg.format(number=ordinal)
    first, never = _by_worth(), _never()
    later = sorted(words.keys() - set(first), key=list(words).index)
    order = [*first, *sorted(later, key=lambda key: key in never)]
    return [Call(key, words[key], _mood(key), drawn.get(key, "")) for key in order]


def _sayings(language: str, cheek: str) -> list[Call]:
    """What the caller has to say besides the numbers, up to a level, see sayings.py."""
    return [
        Call(one.key, one.text, Mood(one.mood)) for one in recordings(language, cheek)
    ]


def pack_calls(
    say: dict[str, str],
    language: str,
    feeling: Feeling,
    *,
    acts: bool = False,
    cheek: str | None = None,
) -> list[Call]:
    """Everything that a pack says, the most useful first: `say` are the messages of the
    integration in the `language` of the voice, `acts` is whether its engine makes
    something of drawn words, and `cheek` is how far its sayings go, None without any. The
    words are spelled for the engine."""
    calls = _first_takes(say, language)
    if feeling is not Feeling.SOBER:
        useful, never = len(_by_worth()), len(calls) - len(_never())
        sayings = _sayings(language, cheek) if cheek else []
        takes = _takes(say, language)
        # An engine may stop at the limit of a month: without a call the caller falls
        # silent in a game, and without a saying nobody misses anything.
        said = [*calls[:useful], *takes, *calls[useful:never]]
        calls = [*said, *sayings, *calls[never:]]
        # The numbers of the loud scores once more, for what is left.
        lefts = _numbers(range(LOUD_SCORES, HIGHEST_OUT + 1))
        calls += [Call(f"c_{left}", left) for left in lefts]
    return [_for_engine(call, language, feeling, acts) for call in calls]


def _for_engine(call: Call, language: str, feeling: Feeling, acts: bool) -> Call:
    """A call as its engine gets it: in the mood of the pack, with its punctuation, and
    spelled as the language of the voice reads it."""
    mood = felt(call.mood, feeling)
    text = call.drawn if acts and call.drawn and mood is not Mood.CALM else call.text
    return replace(
        call, text=pointed(spelled(text, language), mood), mood=mood, drawn=""
    )


# The files of all calls of a recorded pack, whatever its language.
CALLS = frozenset(
    call.file
    for language in LANGUAGES
    for call in pack_calls(defaultdict(str), language, Feeling.LIVELY, cheek=UNFILTERED)
)
