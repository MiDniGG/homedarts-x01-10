"""Films for the big moments: the user's own, played by the scoreboard card.

A film is a file of homedarts/films in the media folder, named after its moment, as the
sounds of a voice pack are after what they say: 180.mp4, match_won.webm, bust.gif. The
moments are those that the games tell, see facts.py, and the points of a visit:

- A trick has its own name, as three_doubles, and trick is one for all of them, see
  tricks.py.
- 180 is a visit of exactly 180 points, 100+ one of 100 points or more, and checkout_170
  or checkout_100+ a leg won with such a finish.
- With the name of a player behind it, as match_won-alex.mp4, a film is for that player.
- With +2, +3 and so on at its end, as 180+2.mp4, it is one more for the same moment, and
  each time one of them plays by chance.

The card asks for the films with the websocket command homedarts/films and loads them from
Home Assistant's own media view, with addresses that are signed for a day: a film element
can't log in. A file that no moment has, or that is too large, comes back as a problem, so
the card can say so where the user looks for the film.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any
from unicodedata import normalize
from urllib.parse import quote

from homeassistant.core import HomeAssistant

from .facts import ORDER
from .highlights import media_folder, signed
from .profiles import clean_name
from .tricks import TRICKS

# The folder of the films inside the media directory.
FILMS = Path("homedarts", "films")
# What browsers play as a film or show as a picture. Whether one plays what is inside a
# film depends on the browser, which the card finds out.
FILM_TYPES = (".mp4", ".m4v", ".mov", ".webm")
PICTURE_TYPES = (".gif", ".webp", ".avif", ".png", ".jpg", ".jpeg")
# Films and pictures that somebody means to be seen, and that no browser shows.
OTHER_TYPES = (
    ".3gp",
    ".avi",
    ".bmp",
    ".flv",
    ".heic",
    ".heif",
    ".mkv",
    ".mpeg",
    ".mpg",
    ".mts",
    ".ogv",
    ".svg",
    ".tif",
    ".tiff",
    ".wmv",
)
# The files that are looked at, so a wrong folder cannot keep Home Assistant busy.
MAX_FILMS = 200
# A film of a few seconds has a few megabytes; more than this is a whole movie.
MAX_SIZE = 200_000_000
MAX_POINTS = 180
# What a dart brings in a game besides its points; the other moments are in ORDER.
EFFECTS = (
    "killer_made",
    "life_lost",
    "number_claimed",
    "number_closed",
    "number_shown",
    "number_taken",
    "personal_best",
    "player_out",
    "score_halved",
    "sent_back",
    "target_done",
)
# The moments by their names, and by what voice packs call them. A dart comes too often
# for a film, and a visit has its points.
MOMENTS = {
    **{kind: kind for kind in (*ORDER, *EFFECTS) if kind not in ("dart", "visit")},
    "busted": "bust",
    "gameshot": "leg_won",
    "matchshot": "match_won",
    **{name: name for name in TRICKS},
}
# What stands between the words of a name.
_BETWEEN = re.compile(r"[\s_-]+")
# A visit or a finish by its points, and with a plus one of that many or more. A plus with
# a number behind it counts the films of a moment instead.
_POINTS = re.compile(r"(checkout_)?(\d{1,3})(\+?)")
_ONE_MORE = re.compile(r"\+\d+$")
# What a computer puts behind the name of a file that it has already, as in 180 (1).mp4.
_AGAIN = re.compile(r"\s*\(\d+\)$")


def film_moment(name: str) -> tuple[str, str | None] | None:
    """The moment and the player that the name of a file says; None for no moment.

    The words may stand apart by an underscore, a dash or a space. The longest name of a
    moment counts, and what stands behind it is the player.
    """
    stem = _ONE_MORE.sub("", _AGAIN.sub("", Path(name).stem.strip()))
    ends = [match.span() for match in _BETWEEN.finditer(stem)]
    for start, end in [(len(stem), len(stem)), *reversed(ends)]:
        words = _BETWEEN.sub("_", stem[:start].casefold())
        moment = MOMENTS.get(words)
        if points := _POINTS.fullmatch(words):
            finish, number, more = points.groups()
            if int(number) <= MAX_POINTS:
                moment = f"{finish or ''}{int(number)}{more}"
        if moment:
            return moment, player_key(stem[end:]) or None
    return None


def player_key(name: str) -> str:
    """A player as the name of a file can say it: Anna-Lena is also anna lena. A Mac
    writes the two dots of an o as a character of their own, and it is the same player."""
    return _BETWEEN.sub(" ", clean_name(normalize("NFC", name)).casefold()).strip()


def _films(folder: Path) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """The films of the folder, and the files that can't be one with the reason.
    Runs in the executor."""
    films: list[dict[str, Any]] = []
    problems: list[dict[str, Any]] = []
    try:
        paths = sorted(folder.iterdir(), key=lambda path: (path.stem, path.name))
    except OSError:
        return films, problems
    root = folder.resolve()
    for path in paths[:MAX_FILMS]:
        kind = path.suffix.lower()
        # Home Assistant serves no file whose path has ~ or .. in it; a link out of the
        # folder doesn't count, as with the voice packs.
        if (
            kind not in (*FILM_TYPES, *PICTURE_TYPES, *OTHER_TYPES)
            or path.name.startswith(".")
            or "~" in path.name
            or ".." in path.name
            or (path.is_symlink() and not path.resolve().is_relative_to(root))
        ):
            continue
        # A name in another encoding, as from an old USB stick, has no address.
        readable = path.name.encode("utf-8", "replace").decode()
        if readable != path.name:
            problems.append({"file": readable, "problem": "name"})
            continue
        if kind in OTHER_TYPES:
            problems.append({"file": path.name, "problem": "type"})
            continue
        try:
            stat = path.stat()
        except OSError:
            # Deleted while it was looked at.
            continue
        found = film_moment(path.name)
        if found is None:
            problems.append({"file": path.name, "problem": "name"})
        elif stat.st_size > MAX_SIZE:
            problems.append({"file": path.name, "problem": "size"})
        else:
            films.append(
                {
                    "file": path.name,
                    "moment": found[0],
                    "player": found[1],
                    "picture": kind in PICTURE_TYPES,
                    "size": stat.st_size,
                    # Another file of the same name is another film.
                    "changed": int(stat.st_mtime),
                }
            )
    return films, problems


async def async_films(
    hass: HomeAssistant, refresh_token_id: str | None
) -> dict[str, Any]:
    """The films of the media folder with their addresses, the files that are none, and
    the folder as the upload of the media browser names it, or none without a media
    folder."""
    found = media_folder(hass, FILMS)
    if found is None:
        return {"folder": None, "films": [], "problems": []}
    source, folder = found
    films, problems = await hass.async_add_executor_job(_films, folder)
    place = f"{source}/{FILMS.as_posix()}"
    return {
        "folder": f"media-source://media_source/{place}",
        "films": [
            {
                **film,
                "url": signed(
                    hass, quote(f"/media/{place}/{film['file']}"), refresh_token_id
                ),
            }
            for film in films
        ],
        "problems": problems,
    }
