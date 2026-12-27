"""Loads the files of a release from a public repository on GitHub, and from nowhere else.

Whoever types an address gets no further than that: the address is only an owner, a
repository and a release, the requests go to github.com and to the servers on which GitHub
keeps the files, without a token or a cookie, and every byte is counted while it comes.
"""

from __future__ import annotations

import logging
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from http import HTTPStatus
from typing import IO

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers.aiohttp_client import async_create_clientsession
from yarl import URL

from .const import DOMAIN

HOST = "github.com"
# The servers of GitHub's files, such as release-assets.githubusercontent.com.
_FILES = ".githubusercontent.com"
# As people copy it: owner/repository, the page of the repository or of a release.
_ADDRESS = re.compile(
    r"(?:https?://)?(?:www\.)?(?:github\.com/)?"
    r"(?P<owner>[A-Za-z0-9][A-Za-z0-9-]{0,38})/(?P<repo>[\w.-]{1,100}?)(?:\.git)?"
    r"(?:/releases(?:/latest|/tag/(?P<tag>[\w.+-]{1,100}))?)?/?",
    re.ASCII,
)
# The latest release leads to its own address, and that one to the server of the file; a
# repository with a new name takes one more.
_REDIRECTS = 5
_MOVED = {
    HTTPStatus.MOVED_PERMANENTLY,
    HTTPStatus.FOUND,
    HTTPStatus.SEE_OTHER,
    HTTPStatus.TEMPORARY_REDIRECT,
    HTTPStatus.PERMANENT_REDIRECT,
}
# A home without a way to the internet hears so within seconds, and a slow line has a
# quarter of an hour, as long as something comes.
PATIENCE = aiohttp.ClientTimeout(total=900, sock_connect=10, sock_read=20)
_CHUNK = 65_536

_LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True)
class Release:
    """A release of a repository, the latest one without a tag."""

    owner: str
    repo: str
    tag: str | None = None

    @classmethod
    def of(cls, address: str) -> Release:
        """The release that somebody has typed or pasted."""
        found = _ADDRESS.fullmatch(address.strip())
        if found is None or found["repo"] in (".", ".."):
            raise _error("voice_shared_address")
        return cls(found["owner"], found["repo"], found["tag"])

    @property
    def source(self) -> str:
        """The repository, as people write it."""
        return f"{self.owner}/{self.repo}"

    def is_of(self, other: Release) -> bool:
        """Whether two releases are of one repository, for which GitHub takes any case."""
        return self.source.casefold() == other.source.casefold()

    @property
    def newest(self) -> Release:
        """The latest release of the repository, whichever this one is."""
        return replace(self, tag=None)

    @property
    def page(self) -> str:
        """The page of the release on GitHub, by which it is found once more."""
        page = f"https://{HOST}/{self.source}"
        return f"{page}/releases/tag/{self.tag}" if self.tag else page

    def url(self, file: str) -> URL:
        """The address of one of its files."""
        which = f"download/{self.tag}" if self.tag else "latest/download"
        return URL(f"https://{HOST}/{self.source}/releases/{which}/{file}")


def _error(key: str, **values: str) -> ServiceValidationError:
    return ServiceValidationError(
        translation_domain=DOMAIN, translation_key=key, translation_placeholders=values
    )


def _ours(url: URL) -> bool:
    """Whether an address is one of GitHub's."""
    return (
        url.scheme == "https"
        and url.port == 443
        and url.user is None
        and (url.host == HOST or (url.host or "").endswith(_FILES))
    )


@asynccontextmanager
async def _asked(
    hass: HomeAssistant, url: URL
) -> AsyncIterator[aiohttp.ClientResponse]:
    """The answer of GitHub for a file. Each redirect is looked at before it is followed:
    none leads into the network of the home, or anywhere else."""
    session = async_create_clientsession(
        hass,
        auto_cleanup=False,
        cookie_jar=aiohttp.DummyCookieJar(),
        # What comes is counted as it comes, and never unpacked before that.
        auto_decompress=False,
    )
    try:
        for _ in range(_REDIRECTS + 1):
            if not _ours(url):
                raise _error("voice_shared_elsewhere", host=url.host or "?")
            async with session.get(
                url,
                allow_redirects=False,
                timeout=PATIENCE,
                headers={"Accept-Encoding": "identity"},
            ) as answer:
                if answer.status not in _MOVED:
                    yield answer
                    return
                url = url.join(URL(answer.headers.get("Location", "")))
        raise _error("voice_shared_elsewhere", host=url.host or "?")
    finally:
        # The connections are those of Home Assistant, and stay.
        session.detach()


async def async_load(
    hass: HomeAssistant, release: Release, name: str, most: int, into: IO[bytes]
) -> None:
    """Load a file of a release, up to a size."""
    size = 0
    try:
        async with _asked(hass, release.url(name)) as answer:
            if answer.status == HTTPStatus.NOT_FOUND:
                raise _error("voice_shared_missing", source=release.source, file=name)
            if answer.status == HTTPStatus.TOO_MANY_REQUESTS:
                raise _error("voice_shared_wait")
            if answer.status != HTTPStatus.OK:
                raise _error("voice_shared_status", status=str(answer.status))
            async for part in answer.content.iter_chunked(_CHUNK):
                size += len(part)
                if size > most:
                    raise _error("voice_shared_large", file=name)
                await hass.async_add_executor_job(into.write, part)
    except TimeoutError as err:
        raise _unreachable("no answer in time") from err
    except (aiohttp.ClientError, ValueError) as err:
        raise _unreachable(str(err)) from err


def _unreachable(error: str) -> HomeAssistantError:
    """What people read of it is in their language, and the reason is in the log."""
    _LOGGER.warning("Home Assistant can't reach GitHub: %s", error)
    return HomeAssistantError(
        translation_domain=DOMAIN, translation_key="voice_shared_unreachable"
    )
