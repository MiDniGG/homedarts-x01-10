"""The first name of the bot: another one in every new match.

The screens write "Alex (Bot)", so nobody takes it for a person, and the callers say
"Alex". The names come from a fixed pool in the language of Home Assistant, so a recorded
voice pack can hold every one of them. They are short, easy to say for a voice and to
read from the oche, and none is that of a player: neither in the game nor with a profile,
in any upper and lower case, with or without accents, and also where only the first name
is the same. A name comes back once all the
others had their turn.
"""

from __future__ import annotations

import random
import re
import unicodedata
from collections.abc import Collection
from dataclasses import dataclass, field

from .profiles import clean_name

# As many of each language, only letters, and none of them a call of a voice pack.
# Names may join at the end; one that leaves would stay in the packs for nothing.
BOT_NAMES: dict[str, tuple[str, ...]] = {
    "de": (
        *("Alex", "Anna", "Anton", "Ben", "Carla", "Clara", "Elias", "Ella", "Emil"),
        *("Emma", "Erik", "Felix", "Frida", "Fritz", "Greta", "Hanna", "Ida", "Jakob"),
        *("Jonas", "Jule", "Karl", "Lena", "Leo", "Lotte", "Mats", "Mia", "Mila"),
        *("Moritz", "Nele", "Nora", "Oskar", "Paul", "Paula", "Pia", "Rosa", "Theo"),
        *("Tilda", "Tom", "Willi", "Zoe"),
    ),
    "en": (
        *("Alex", "Alice", "Amy", "Anna", "Bella", "Ben", "Charlie", "Daisy", "Ella"),
        *("Emma", "Ethan", "Evie", "Finn", "Freya", "George", "Grace", "Harry"),
        *("Holly", "Isla", "Jack", "Jess", "Leo", "Lily", "Lucy", "Maya", "Megan"),
        *("Mia", "Molly", "Noah", "Nora", "Oliver", "Oscar", "Owen", "Poppy", "Rosie"),
        *("Ruby", "Sam", "Sophie", "Tom", "Zoe"),
    ),
    "es": (
        *("Alba", "Álex", "Alma", "Ana", "Bruno", "Carla", "Carmen", "Clara", "Daniel"),
        *("Diego", "Elena", "Emma", "Eva", "Gael", "Hugo", "Inés", "Iván", "Julia"),
        *("Laia", "Leo", "Lola", "Lucas", "Luna", "Marco", "Mario", "Marta", "Mateo"),
        *("Nico", "Nora", "Olivia", "Óscar", "Pablo", "Paula", "Rita", "Rosa", "Sara"),
        *("Sergio", "Sofía", "Tomás", "Vera"),
    ),
    "fr": (
        *("Adèle", "Alex", "Alice", "Anna", "Arthur", "Axel", "Camille", "Chloé"),
        *("Clara", "Élise", "Emma", "Flora", "Gabin", "Hugo", "Inès", "Jade", "Jeanne"),
        *("Jules", "Léa", "Léo", "Lina", "Lola", "Louis", "Louise", "Lucas", "Lucie"),
        *("Manon", "Marie", "Mathis", "Nina", "Noé", "Paul", "Romain", "Rose"),
        *("Sacha", "Simon", "Théo", "Tom", "Victor", "Zoé"),
    ),
    "nl": (
        *("Alex", "Anna", "Anouk", "Bas", "Bram", "Daan", "Eva", "Femke", "Finn"),
        *("Fleur", "Gijs", "Guus", "Jesse", "Joost", "Julia", "Koen", "Lars", "Lieke"),
        *("Lotte", "Luuk", "Maud", "Mees", "Milan", "Nina", "Nora", "Olivia"),
        *("Puck", "Renske", "Ruben", "Sanne", "Sem", "Sofie", "Stijn", "Suze", "Sven"),
        *("Tess", "Teun", "Thijs", "Tijn", "Wout"),
    ),
}
# Names that somebody gives the bot count as well, so the list has an end.
REMEMBERED = 200


def names_of(language: str) -> tuple[str, ...]:
    """The names of the bot in a language of Home Assistant, such as "de" or "de-CH",
    and the English ones in a language without any."""
    main = language.replace("_", "-").partition("-")[0].lower()
    return BOT_NAMES.get(main, BOT_NAMES["en"])


def plain(name: str) -> str:
    """A name as two of them are compared: in any case, and without its accents."""
    letters = unicodedata.normalize("NFKD", clean_name(name).casefold())
    return "".join(letter for letter in letters if not unicodedata.combining(letter))


def called(name: str) -> str:
    """The first word of a name, which tells two players apart when they are called: Nora
    K. is Nora, and so is Nora-Marie."""
    words = re.search(r"[^\W\d_]+", plain(name))
    return words[0] if words else plain(name)


@dataclass
class BotName:
    """The name of the bot in the match, the one that waits for its next match, and
    those that had their turn, the last one at the end."""

    name: str | None = None
    next: str | None = None
    # The one that somebody asks for with the game that is being set up.
    wanted: str | None = None
    past: list[str] = field(default_factory=list)
    language: str = "en"
    rng: random.Random = field(default_factory=random.Random)

    def stays(self, taken: Collection[str]) -> None:
        """The same bot goes on, by another name where it has none or one of `taken`,
        the names of the players as `called` writes them."""
        if self.name is None or called(self.name) in taken:
            self.meet(taken)

    def meet(self, taken: Collection[str]) -> None:
        """Another bot sits down: by the name that somebody wants for it, which may be
        the same as before, the one that waits, or one that nobody had for long, but never
        by that of a player. Its successor waits from now on, so that a visit that is
        undone and thrown again brings the same one."""
        for name in (self.wanted, self.next):
            if name and called(name) not in taken:
                break
        else:
            name = self._draw(taken)
        if name == self.name:
            return
        self.leaves()
        self.name = name
        if name == self.next:
            self.next = None
        self.offer(taken)

    def leaves(self) -> None:
        """The bot gets up, and its name had its turn."""
        self._remember(self.name)
        self.name = None

    def offer(self, taken: Collection[str], another: bool = False) -> str | None:
        """The name for the next match, which stays until it is played, or another one,
        as from a roll of the die."""
        if self.next is None or another or called(self.next) in taken:
            self._remember(self.next)
            self.next = self._draw(taken)
        return self.next

    def _draw(self, taken: Collection[str]) -> str | None:
        """A name that is free and had no turn yet or, once all of them had theirs, one
        of the quarter that waits the longest; none where all of them are taken."""
        free = [name for name in names_of(self.language) if called(name) not in taken]
        turns = [plain(name) for name in (*self.past, self.name, self.next) if name]
        last = {name: turn for turn, name in enumerate(turns)}
        new = [name for name in free if plain(name) not in last]
        if not new:
            free.sort(key=lambda name: last[plain(name)])
            new = free[: len(free) // 4 or 1]
        return self.rng.choice(new) if new else None

    def _remember(self, name: str | None) -> None:
        if name:
            self.past = [one for one in self.past if one != name][-REMEMBERED:]
            self.past.append(name)

    def stored(self) -> dict[str, object]:
        return {"name": self.name, "next": self.next, "past": list(self.past)}

    def restore(self, saved: object) -> None:
        """What the store kept, where it knows names already."""
        data = saved if isinstance(saved, dict) else {}

        def read(value: object) -> str | None:
            return (clean_name(value) or None) if isinstance(value, str) else None

        past = data.get("past")
        self.name, self.next = read(data.get("name")), read(data.get("next"))
        self.past = [
            name
            for one in (past if isinstance(past, list) else [])
            if (name := read(one))
        ][-REMEMBERED:]
