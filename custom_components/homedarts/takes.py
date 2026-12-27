"""Several takes of the great calls, each with words and a mood of its own.

A 180 that always sounds the same is no moment any more after the third, so a recorded pack
says the great calls in two or three ways. The first take is the call itself, in the words
of the translations; the takes here follow it, written in each language and not translated:
what sounds natural differs. An engine that acts gets `drawn` words, as long as a caller on
stage makes them and with a pause before the result; another would only stumble over them.

Every language has the same number of takes for a call, so that the files of a pack are the
same in all of them, and a take still says all of its call: "Game shot" and the leg, or the
number of points.
"""

from __future__ import annotations

from typing import NamedTuple

from .moods import Mood

# The legs whose number is called in more than one way; a match has seldom more.
TAKEN_LEGS = 5
# The key that stands for all of them, whose words have a place for the number.
LEG = "gameshot_l{number}_n"


class Take(NamedTuple):
    """The words of a take, its mood, and its words for an engine that acts, where they
    differ."""

    text: str
    mood: Mood
    drawn: str = ""


# The drawn words of the first takes, whose plain ones are in the translations. English words
# stay as they are in the other languages: "Gaaame" is no word that an engine knows there.
DRAWN = {
    "de": {
        "180": "Einhunderrrt... aaachtzig!",
        "gameshot": "Game shot... und das Leg!",
        LEG: "Game shot... und das {number} Leg!",
        "matchshot": "Game shot... und das Match!",
    },
    "en": {
        "180": "One hundred... and eeeighty!",
        "gameshot": "Gaaame shot... and the leg!",
        LEG: "Gaaame shot... and the {number} leg!",
        "matchshot": "Gaaame shot... and the maaatch!",
        "gameon": "Gaaame on!",
    },
    "es": {
        "180": "¡Ciento... ocheeenta!",
        "gameshot": "¡Game shot... y el leg!",
        LEG: "¡Game shot... y el {number} leg!",
        "matchshot": "¡Game shot... y el partiiido!",
    },
    "fr": {
        "180": "Cent... quatre-viiingts\u00a0!",
        "gameshot": "Game shot... et la manche\u00a0!",
        LEG: "Game shot... et la {number} manche\u00a0!",
        "matchshot": "Game shot... et le match\u00a0!",
    },
    "nl": {
        "180": "Honderd... taaachtig!",
        "gameshot": "Game shot... en de leg!",
        LEG: "Game shot... en de {number} leg!",
        "matchshot": "Game shot... en de wedstriiijd!",
    },
}

# What follows the first take, by the key of the call.
TAKES: dict[str, dict[str, tuple[Take, ...]]] = {
    "de": {
        "180": (
            Take(
                "Hundertachtzig! Unglaublich!",
                Mood.SHOUT,
                "Huuundertachtzig! Unglaublich!",
            ),
            Take("Ja! Einhundertachtzig!", Mood.SHOUT, "Jaaa! Einhundertaaachtzig!"),
        ),
        "140": (Take("Hundertvierzig! Stark!", Mood.EXCITED),),
        "100": (Take("Hundert! Schön geworfen.", Mood.HAPPY),),
        "0": (Take("Das waren null Punkte.", Mood.TEASING),),
        "busted": (
            Take("Oh nein, überworfen!", Mood.SURPRISED, "Oh neeein... überworfen!"),
            Take("Das war zu viel. Überworfen.", Mood.TEASING),
        ),
        "gameshot": (Take("Und aus! Das Leg ist entschieden!", Mood.EXCITED),),
        LEG: (Take("Und aus! Das {number} Leg ist entschieden!", Mood.EXCITED),),
        "matchshot": (
            Take("Aus und vorbei! Game shot, und das Match!", Mood.SHOUT),
            Take("Das war's! Das Match ist entschieden!", Mood.SHOUT),
        ),
    },
    "en": {
        "180": (
            Take(
                "Maximum! One hundred and eighty!",
                Mood.SHOUT,
                "Maaaximum! One hundred and eighty!",
            ),
            Take(
                "Yes! One hundred and eighty!",
                Mood.SHOUT,
                "Yeees! One hundred and eeeighty!",
            ),
        ),
        "140": (Take("One hundred and forty! Lovely darts!", Mood.EXCITED),),
        "100": (Take("One hundred! Nicely done.", Mood.HAPPY),),
        "0": (Take("Nothing there. No score.", Mood.TEASING),),
        "busted": (
            Take("Oh no, that's a bust!", Mood.SURPRISED, "Oh nooo... that's a bust!"),
            Take("Too many. No score.", Mood.TEASING),
        ),
        "gameshot": (Take("That's it! Game shot, and the leg!", Mood.EXCITED),),
        LEG: (Take("That's it! Game shot, and the {number} leg!", Mood.EXCITED),),
        "matchshot": (
            Take("It's all over! Game shot, and the match!", Mood.SHOUT),
            Take("What a finish! That's the match!", Mood.SHOUT),
        ),
    },
    "es": {
        "180": (
            Take(
                "¡Ciento ochenta! ¡Increíble!",
                Mood.SHOUT,
                "¡Cieeento ochenta! ¡Increíble!",
            ),
            Take("¡Sí! ¡Ciento ochenta!", Mood.SHOUT, "¡Sííí! ¡Ciento ocheeenta!"),
        ),
        "140": (Take("¡Ciento cuarenta! ¡Qué bueno!", Mood.EXCITED),),
        "100": (Take("¡Cien! Muy bien.", Mood.HAPPY),),
        "0": (Take("Nada de nada. Sin puntos.", Mood.TEASING),),
        "busted": (
            Take(
                "¡Oh, no! Te has pasado.", Mood.SURPRISED, "¡Oh, nooo... te has pasado!"
            ),
            Take("Demasiado. Sin puntos.", Mood.TEASING),
        ),
        "gameshot": (Take("¡Se acabó! ¡Game shot, y el leg!", Mood.EXCITED),),
        LEG: (Take("¡Se acabó! ¡Game shot, y el {number} leg!", Mood.EXCITED),),
        "matchshot": (
            Take("¡Se acabó! ¡Game shot, y el partido!", Mood.SHOUT),
            Take("¡Vaya cierre! ¡El partido está decidido!", Mood.SHOUT),
        ),
    },
    "fr": {
        "180": (
            Take(
                "Cent quatre-vingts\u00a0! Incroyable\u00a0!",
                Mood.SHOUT,
                "Ceeent quatre-vingts\u00a0! Incroyable\u00a0!",
            ),
            Take(
                "Oui\u00a0! Cent quatre-vingts\u00a0!",
                Mood.SHOUT,
                "Ouiii\u00a0! Cent quatre-viiingts\u00a0!",
            ),
        ),
        "140": (Take("Cent quarante\u00a0! Superbe\u00a0!", Mood.EXCITED),),
        "100": (Take("Cent\u00a0! Bien joué.", Mood.HAPPY),),
        "0": (Take("Rien du tout. Aucun point.", Mood.TEASING),),
        "busted": (
            Take(
                "Oh non, c'est trop\u00a0!",
                Mood.SURPRISED,
                "Oh nooon... c'est trop\u00a0!",
            ),
            Take("C'était trop. Aucun point.", Mood.TEASING),
        ),
        "gameshot": (
            Take("C'est fini\u00a0! Game shot, et la manche\u00a0!", Mood.EXCITED),
        ),
        LEG: (
            Take(
                "C'est fini\u00a0! Game shot, et la {number} manche\u00a0!",
                Mood.EXCITED,
            ),
        ),
        "matchshot": (
            Take("C'est terminé\u00a0! Game shot, et le match\u00a0!", Mood.SHOUT),
            Take("Quelle fin\u00a0! Le match est joué\u00a0!", Mood.SHOUT),
        ),
    },
    "nl": {
        "180": (
            Take(
                "Honderdtachtig! Ongelooflijk!",
                Mood.SHOUT,
                "Hooonderdtachtig! Ongelooflijk!",
            ),
            Take("Ja! Honderdtachtig!", Mood.SHOUT, "Jaaa! Honderdtaaachtig!"),
        ),
        "140": (Take("Honderdveertig! Sterk!", Mood.EXCITED),),
        "100": (Take("Honderd! Mooi gegooid.", Mood.HAPPY),),
        "0": (Take("Helemaal niets. Geen score.", Mood.TEASING),),
        "busted": (
            Take("O nee, te veel!", Mood.SURPRISED, "O neee... te veel!"),
            Take("Dat was te veel. Geen score.", Mood.TEASING),
        ),
        "gameshot": (Take("Dat is hem! Game shot, en de leg!", Mood.EXCITED),),
        LEG: (Take("Dat is hem! Game shot, en de {number} leg!", Mood.EXCITED),),
        "matchshot": (
            Take("Klaar! Game shot, en de wedstrijd!", Mood.SHOUT),
            Take("Wat een slot! De wedstrijd is beslist!", Mood.SHOUT),
        ),
    },
}
