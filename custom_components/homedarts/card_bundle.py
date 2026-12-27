"""The cards as the one file that a page loads.

In frontend/ the cards are many files that import each other. Home Assistant answers six
requests of a browser at a time, so a page that asked for each of them would show its
first card later: by half a second from outside the home. The integration therefore joins
them when it starts, each file once and after those it takes something from. What a
browser runs is what the files say, without a build and without a second copy in the
repository; only the lines that are comments stay behind, a fifth of what it would have
to load.

The files of skins/ make a module of their own in the same way, which only a card with a
look of somebody else loads, those of show/ another one, for a scoreboard with something
to show at its big moments, those of tricks/ a third one, with the pictures of the small
surprises, and those of sound/ a fourth one, the page "Sound & show" that a tap opens.
They get what they need of the cards as an argument (looks.js, showtime.js and
sound-button.js): an import would bring a second copy of them. The pictures of the games
are a file alone, homedarts-pictures.js, for the first new game screen of a page. The small
module of every page, homedarts-strategy.js, is one alone too, which only loses its comments.

A file of the cards keeps to this, which tests/test_card_bundle.py checks:

- It takes names from the others with `import { fill } from "./texts.js";`, at the start
  of a line and without giving them other names, and hands on its own with `export` before
  the declaration.
- No other file of its module has the name of one of its functions, constants or classes,
  exported or not: joined, they are all in one scope.
- The files don't import each other in a circle.
- A line that begins with `//` or `/*` is a comment, of the code or of the styles in a
  template string, and no line of another text; what begins with `/*` ends at the end of a
  line. tests/frontend/card-comments.test.mjs checks this.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from pathlib import PurePosixPath

# The modules that name every other file of theirs, and the only ones whose exports stay.
ENTRY = "homedarts-card.js"
SKINS = "homedarts-skins.js"
SHOW = "homedarts-show.js"
TRICKS = "homedarts-tricks.js"
PICTURES = "homedarts-pictures.js"
SOUND_PAGE = "homedarts-sound.js"
# A statement that takes something from another file, or hands on all of it.
_IMPORT = re.compile(r'^(?:import|export \*)[^;"]*"\./([^"]+)";\n', re.MULTILINE)
_EXPORT = re.compile(
    r"^export (?=(?:async function|function|const|let|class) )", re.MULTILINE
)
# The texts of a language are the only thing that a file hands on without a name.
_TEXTS = re.compile(r"^export default ", re.MULTILINE)
# Whole lines of comments, also in the styles.
_COMMENT = re.compile(r"^[ \t]*(?://.*|/\*(?s:.*?)\*/[ \t]*)\n", re.MULTILINE)


def bundle(files: Mapping[str, bytes], entry: str = ENTRY) -> bytes:
    """A module with every file that it needs, as one module.

    `files` are those of the folder by their paths in it, such as text/de.js.
    """
    joined: list[str] = []
    seen: set[str] = set()

    def add(name: str) -> None:
        if name in seen:
            return
        seen.add(name)
        source = files[name].decode()
        for other in _IMPORT.findall(source):
            add(str(PurePosixPath(name).parent / other))
        code = _IMPORT.sub("", source)
        if name != entry:
            code = _EXPORT.sub("", code)
            # The texts in text/de.js are `de` for the file that imports them.
            code = _TEXTS.sub(f"const {PurePosixPath(name).stem} = ", code)
        # The name stays, so that somebody who reads an error of the browser finds the file.
        joined.append(f"// {name}\n{_COMMENT.sub('', code)}")

    add(entry)
    return "\n".join(joined).encode()
