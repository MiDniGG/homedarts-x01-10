"""How the callers' words are spelled for a text-to-speech engine.

Darts are called in English in every language, and a voice reads the words by the rules
of its own: "Game shot" comes out of a German one as "gammeschoht". So an engine gets
these words as its language would write what they sound like, while the screen keeps
them as everybody writes them. A spelling is here only where the phonemes of espeak-ng,
which Piper speaks by, are wrong without it and right with it, and it has to read right
in a voice of a cloud as well: docs/development.md says how to compare them.
"""

from __future__ import annotations

import re
import unicodedata

# By the word in lower case. "on" is a word of French, so it counts after "game" alone.
SPELLINGS = {
    "de": {
        "game shot": "Gehm schott",
        "game on": "Gehm onn",
        "leg": "Legg",
        "legs": "Leggs",
        "match": "Mätsch",
        "double": "Dabbel",
        "doubles": "Dabbels",
        "triple": "Trippel",
        "run": "Rann",
        "runs": "Ranns",
        "caller": "Koller",
        "bot": "Bott",
        "checkouts": "Tscheckauts",
    },
    "es": {"game shot": "Gueim shot", "game on": "Gueim on", "bull": "bul"},
    "fr": {"game on": "Game onne", "bot": "Botte", "checkouts": "tchèque-aoutes"},
    "nl": {
        "leg": "lek",
        "legs": "leks",
        "triple": "trippel",
        "caller": "Koller",
        "checkouts": "tsjekauts",
    },
}
_WORDS = {
    language: re.compile(rf"\b(?:{'|'.join(words)})\b", re.IGNORECASE)
    for language, words in SPELLINGS.items()
}


# What engines take for a stage direction, such as [shouts], or for a tag, such as <break>.
_MARKS = "[]<>\uff3b\uff3d\uff1c\uff1e"


def plain(name: str) -> str:
    """A name as an engine may get it: whoever types one gives the voice no stage
    directions with it, and nothing that nobody sees."""
    seen = [
        " " if char in _MARKS or char.isspace() else char
        for char in name
        if char.isspace() or not unicodedata.category(char).startswith("C")
    ]
    return " ".join("".join(seen).split())


def spelled(text: str, language: str) -> str:
    """The words of a call as an engine that speaks this language of the integration
    should get them."""
    if language not in SPELLINGS:
        return text

    def spell(found: re.Match[str]) -> str:
        word = found[0]
        said = SPELLINGS[language][word.lower()]
        return said[0].upper() + said[1:] if word[0].isupper() else said

    return _WORDS[language].sub(spell, text)
