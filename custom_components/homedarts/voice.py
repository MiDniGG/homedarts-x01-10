"""What a voice assistant says after an action at the board: a visit, a dart, the
next player or a visit taken back, in the language of Home Assistant, in the words
of the scoreboard's caller, or why the action was refused."""

from __future__ import annotations

import re
from collections.abc import Iterable
from contextlib import suppress
from dataclasses import dataclass

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.translation import async_get_translations

from .calls import speaks
from .const import DOMAIN
from .practice import PracticeGame

# The words of a bed by its multiplier, as the actions name the bed.
BED_WORDS = {"S": "voice_bed_single", "D": "voice_bed_double", "T": "voice_bed_triple"}
OTHER_BEDS = {
    "25": "voice_bed_outer",
    "BULL": "voice_bed_bull",
    "MISS": "voice_bed_miss",
}


# What joins the names of players in a sentence, in the languages of the
# integration: "Alex and Sam", "Ana e Inés", or a comma.
JOINTS = re.compile(r"(?:^|(?<=\s))(?:and|und|y|e|et|en|&)(?=\s|$)|[,;]", re.IGNORECASE)


def plain(text: str) -> str:
    """A name as it is spoken: without case, spaces and punctuation."""
    return re.sub(r"[\W_]+", "", text.casefold())


def names(text: str, known: Iterable[str]) -> list[str]:
    """The players that a voice assistant heard in one text, such as "Alex and Anna
    Lena". A known player is found by all the words of the name, also where the
    assistant writes it in another way, such as "Annalena"; every other word is a
    name of its own, as nothing tells how many words a new name has."""
    spellings = {plain(name): name for name in known if plain(name)}
    found = []
    for phrase in JOINTS.split(text):
        words = phrase.split()
        while words:
            count = next(
                (
                    count
                    for count in range(len(words), 1, -1)
                    if plain("".join(words[:count])) in spellings
                ),
                1,
            )
            said = " ".join(words[:count])
            found.append(spellings.get(plain(said), said))
            del words[:count]
    return found


def heard(said: str, known: Iterable[str]) -> str:
    """The known player whose name a voice assistant may have written in another
    way, such as "annalena" for Anna Lena; any other name as it was said."""
    return next((name for name in known if plain(name) == plain(said) != ""), said)


async def _message(hass: HomeAssistant, domain: str, key: str) -> str | None:
    """A message of an integration in the language of Home Assistant; English where
    the language lacks it."""
    # This integration speaks a language without its region, such as German for
    # de-CH, as its callers do; Home Assistant itself also speaks regions.
    language = (
        speaks(hass.config.language) if domain == DOMAIN else hass.config.language
    )
    texts = await async_get_translations(hass, language, "exceptions", {domain})
    return texts.get(f"component.{domain}.exceptions.{key}.message")


async def spoken(hass: HomeAssistant, key: str, **placeholders: str) -> str:
    """A message of the integration in the language of Home Assistant, for a voice
    assistant to say; English where the language lacks it."""
    text = await _message(hass, DOMAIN, key) or key
    return text.format(**placeholders) if placeholders else text


async def refusal(hass: HomeAssistant, error: ServiceValidationError) -> str:
    """Why an action was refused, for a voice assistant to say instead of the key of
    a message: the message of the integration, or of Home Assistant itself for a
    board's entry it does not know, in the language of Home Assistant."""
    domain, key = error.translation_domain, error.translation_key
    if domain and key and (text := await _message(hass, domain, key)):
        # A message whose placeholders are missing is said as the error tells it.
        with suppress(KeyError, IndexError):
            return text.format(**(error.translation_placeholders or {}))
    return str(error)


def _sentence(text: str) -> str:
    """A sentence begins with a capital, also where a name such as "the bot" does."""
    return text[:1].upper() + text[1:]


@dataclass(frozen=True)
class Turn:
    """The player at the board before an action: their seat and what they had left
    in X01, the legs every player had won in the match, and the leg being played."""

    seat: int
    left: int | None
    legs: tuple[int, ...]
    leg: int = 1

    @classmethod
    def of(cls, practice: PracticeGame) -> Turn:
        seat = practice.current
        legs = tuple(player.match_legs for player in practice.players)
        return cls(seat, left(practice, seat), legs, practice.leg_number)

    def tied(self, practice: PracticeGame) -> bool:
        """Whether the action ended the leg in a tie, so that it is played again."""
        last = practice.last_leg
        return practice.leg_number > self.leg and last is not None and last["tied"]

    def winner(self, practice: PracticeGame) -> int | None:
        """The seat that the action won a leg or the match for, if it did: the
        player at the board, or another one, as the round limit, Cut-Throat and
        party games can end a leg for somebody else. Of a team, the player at the
        board, or else its first one."""
        won = [
            seat
            for seat, (player, legs) in enumerate(
                zip(practice.players, self.legs, strict=False)
            )
            if player.match_legs > legs
        ]
        return self.seat if self.seat in won else next(iter(won), None)


def left(practice: PracticeGame, seat: int) -> int | None:
    """What a player has left in an X01 game, with the darts of the visit on the
    board; None in every other game."""
    if not isinstance(practice.kind, int):
        return None
    scores: list[dict[str, object]] = practice.snapshot()["scores"]
    remaining = scores[seat]["remaining"]
    return remaining if isinstance(remaining, int) else None


async def name(hass: HomeAssistant, practice: PracticeGame, seat: int) -> str:
    """A player's name as the voice says it: the first name of the bot, and a player
    without a name by the number that the scoreboard calls them."""
    if seat == practice.bot_seat:
        return practice.bot_name or await spoken(hass, "voice_bot")
    if seat < len(practice.names) and practice.names[seat]:
        return practice.names[seat]
    return await spoken(hass, "voice_player", number=str(practice.number_of(seat)))


async def bed(hass: HomeAssistant, key: str) -> str:
    """A bed as the voice says it, such as "Triple 20", "Bull" or "Miss"."""
    if key in OTHER_BEDS:
        return await spoken(hass, OTHER_BEDS[key])
    return await spoken(hass, BED_WORDS[key[0]], number=key[1:])


async def _ended(hass: HomeAssistant, practice: PracticeGame, turn: Turn) -> str | None:
    """The leg or the match the action won, and for whom, if it did, or the tie."""
    if turn.tied(practice):
        return await spoken(hass, "caller_leg_tied")
    winner = turn.winner(practice)
    if winner is None:
        return None
    key = "voice_leg"
    if practice.over:
        key = "voice_match_drawn" if practice.tied else "voice_match"
    return await spoken(hass, key, name=await name(hass, practice, winner))


async def up_next(hass: HomeAssistant, practice: PracticeGame) -> str:
    """Who throws now, and in X01 what they require, as the caller says it."""
    seat = practice.current
    who = await name(hass, practice, seat)
    remaining = left(practice, seat)
    if remaining is None:
        return _sentence(await spoken(hass, "voice_next", name=who))
    return _sentence(
        await spoken(hass, "voice_next_left", name=who, left=str(remaining))
    )


async def passed(hass: HomeAssistant, practice: PracticeGame, turn: Turn) -> str:
    """After the next player was called: the leg or match the visit ended, if it did,
    and who throws now."""
    ended = await _ended(hass, practice, turn)
    if ended is None:
        return await up_next(hass, practice)
    if practice.over:
        return _sentence(ended)
    return f"{_sentence(ended)} {await up_next(hass, practice)}"


async def visit(
    hass: HomeAssistant, practice: PracticeGame, turn: Turn, score: int
) -> str:
    """After a visit entered as its score: what it scored and left, a bust, or the
    leg or match it ended, and who throws next."""
    if turn.winner(practice) is not None:
        return await passed(hass, practice, turn)
    who = await name(hass, practice, turn.seat)
    remaining = str(left(practice, turn.seat))
    key = "voice_bust" if score and remaining == str(turn.left) else "voice_visit"
    said = await spoken(hass, key, score=str(score), name=who, left=remaining)
    if practice.current == turn.seat:
        return _sentence(said)
    return f"{_sentence(said)} {await up_next(hass, practice)}"


async def dart(hass: HomeAssistant, practice: PracticeGame, key: str) -> str:
    """After a dart entered by hand: the bed, and in X01 what is left, a bust or the
    game shot. The leg or match it wins counts once the visit ends, which the next
    player announces."""
    said = await bed(hass, key)
    if not isinstance(practice.kind, int):
        return await spoken(hass, "voice_dart", bed=said)
    snapshot = practice.snapshot()
    if snapshot.get("bust"):
        return await spoken(hass, "voice_dart_bust", bed=said)
    if snapshot.get("won"):
        shot = await spoken(hass, "voice_game_shot")
        return f"{said}. {_sentence(shot)}"
    remaining = str(left(practice, practice.current))
    return await spoken(hass, "voice_dart_left", bed=said, left=remaining)


async def undone(hass: HomeAssistant, practice: PracticeGame, score: int) -> str:
    """After a visit taken back: whose and how many points, to throw anew."""
    who = await name(hass, practice, practice.current)
    return _sentence(await spoken(hass, "voice_undone", score=str(score), name=who))


async def gone(
    hass: HomeAssistant, practice: PracticeGame, who: str, match: bool
) -> str:
    """After a player left: in a match, also who throws now, or who has won it, as the
    last one of Killer."""
    said = await spoken(hass, "voice_left", name=who)
    if not match:
        return said
    if practice.over:
        winner = practice.victor()["winner"]
        won = await spoken(hass, "voice_match", name=winner or "") if winner else ""
        return f"{said} {won}".strip()
    return f"{said} {await up_next(hass, practice)}"
