"""Serve the bundled Lovelace cards and have them ready on every dashboard, also on Cast."""

from __future__ import annotations

import asyncio
import gzip
import hashlib
import logging
import re
from dataclasses import dataclass, field
from http import HTTPStatus
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from aiohttp import hdrs, web
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import HomeAssistantView
from homeassistant.components.lovelace.const import LOVELACE_DATA
from homeassistant.components.lovelace.resources import ResourceStorageCollection
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.loader import async_get_integration
from homeassistant.util.hass_dict import HassKey

from .card_bundle import ENTRY as CARD
from .card_bundle import PICTURES, SHOW, SKINS, SOUND_PAGE, TRICKS, bundle
from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

# Every file of the cards: the small module of every page, and the many that become the card
# module, with the texts of each language in text/. A page gets that one, all cards in one
# file, from the small module on the first use of a card. The files of skins/, show/ and
# tricks/ become one more each, which a card asks for once it has a look other than the
# standard one, and a scoreboard once it has something to show at its big moments or wants
# small surprises. The pictures of the games come with its first new game screen.
FRONTEND = Path(__file__).parent / "frontend"
# What Home Assistant loads on every page, whether it shows a card or not: small stand-ins
# for the cards and the dashboard strategy, which is there before Home Assistant stops
# waiting for it.
STRATEGY = "homedarts-strategy.js"
# The sounds of the crowd beside the caller, which a scoreboard asks for when they come.
SOUND = ".mp3"
# A month, as Home Assistant sends its own static files; the tests compare the two.
CACHE_CONTROL = "public, max-age=2678400"
# One content coding of Accept-Encoding with its optional weight, a number from 0 to 1
# with up to three decimals (RFC 9110, sections 12.4.2 and 12.5.3).
_CODING = re.compile(
    r"\s*([\w!#$%&'*+.^`|~-]+)\s*(?:;\s*q\s*=\s*([01](?:\.\d{0,3})?)\s*)?",
    re.IGNORECASE,
)


@dataclass(slots=True)
class CardResources:
    """The address of the module that the dashboard resources keep for Cast, and the
    folder of all files of the cards in it, which a page that stays open compares with
    that of its own (new-version.js)."""

    url: str
    folder: str
    # Boards are set up side by side; one at a time looks at the resources.
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


CARD_RESOURCES: HassKey[CardResources] = HassKey(f"{DOMAIN}_card_resources")


async def async_register_card(hass: HomeAssistant) -> None:
    """Make custom:homedarts-card available without a manual dashboard resource."""
    if hass.http is None or "frontend" not in hass.config.components:
        return
    version = (await async_get_integration(hass, DOMAIN)).version
    files, digest = await hass.async_add_executor_job(_load)
    # Version and content change the addresses, so browsers never keep a stale card.
    # The whole folder has the version in its address: the relative import of the
    # card module by the stand-ins keeps it.
    tag = f"{version}-{digest}"
    for name, (content, compressed) in files.items():
        hass.http.register_view(FileView(name, content, compressed, tag))
    url = versioned(tag, STRATEGY)
    add_extra_js_url(hass, url)
    hass.data[CARD_RESOURCES] = CardResources(url, tag)


async def async_add_card_resources(hass: HomeAssistant) -> None:
    """Keep the small module in the dashboard resources, at its current address.

    Home Assistant Cast shows a dashboard on a TV through Chromecast and loads only
    its resources, never the modules that the frontend adds to every page. A browser
    loads a resource and a module of the frontend at one address once. Earlier releases
    kept the card module there too, and it has to go: every dashboard would load it,
    with or without a card. Resources in YAML are the user's own: the documentation
    names the line for them.
    """
    if (card := hass.data.get(CARD_RESOURCES)) is None or (
        resources := _resources(hass)
    ) is None:
        return
    async with card.lock:
        try:
            # Home Assistant reads the resources on their first use.
            await resources.async_get_info()
            await _async_keep(resources, STRATEGY, card.url)
            for item in _ours(resources, CARD):
                await resources.async_delete_item(item["id"])
        except HomeAssistantError as err:
            # Every browser still loads the cards; only Cast misses them.
            _LOGGER.warning("The cards are missing in the dashboard resources: %s", err)


async def async_remove_card_resources(hass: HomeAssistant) -> None:
    """Remove the modules from the dashboard resources, with the last board."""
    await async_remove_modules(hass, CARD, STRATEGY)


async def async_remove_modules(
    hass: HomeAssistant, *modules: str, folder: str = DOMAIN
) -> None:
    """Remove these modules from the dashboard resources, at any version: those of
    the cards with the last board, and those of the integration under its former
    name once its boards are taken over (takeover.py)."""
    if (resources := _resources(hass)) is None:
        return
    try:
        await resources.async_get_info()
        for item in _ours(resources, *modules, folder=folder):
            await resources.async_delete_item(item["id"])
    except HomeAssistantError as err:
        _LOGGER.warning("The cards stay in the dashboard resources: %s", err)


def _resources(hass: HomeAssistant) -> ResourceStorageCollection | None:
    """The dashboard resources that Home Assistant keeps, not those of YAML."""
    lovelace = hass.data.get(LOVELACE_DATA)
    if lovelace is not None and isinstance(
        lovelace.resources, ResourceStorageCollection
    ):
        return lovelace.resources
    return None


def versioned(tag: str, name: str) -> str:
    """The address of a file of the cards in the folder of this version."""
    return f"/{DOMAIN}/{tag}/{name}"


def _ours(
    resources: ResourceStorageCollection, *modules: str, folder: str = DOMAIN
) -> list[dict[str, Any]]:
    """The resources of these modules, at any version or none, whatever their query."""
    return [
        item
        for item in resources.async_items()
        if _module(item["url"], folder) in modules
    ]


def _module(url: str, folder: str = DOMAIN) -> str | None:
    """The module of the cards that a resource loads, or None for any other.

    Home Assistant takes any text as the address of a resource, so a typo in the
    resource of another card must not stop the boards from setting up.
    """
    try:
        path = urlsplit(url).path
    except ValueError:
        return None
    match = re.fullmatch(rf"/{re.escape(folder)}/(?:[^/]+/)?([^/]+)", path)
    return match[1] if match else None


async def _async_keep(
    resources: ResourceStorageCollection, module: str, url: str
) -> None:
    """One resource of the module at this address: added, brought up to date, the
    rest gone."""
    found = _ours(resources, module)
    if not found:
        await resources.async_create_item({"res_type": "module", "url": url})
        return
    first, *others = found
    if first["url"] != url or first["type"] != "module":
        await resources.async_update_item(
            first["id"], {"res_type": "module", "url": url}
        )
    for item in others:
        await resources.async_delete_item(item["id"])


class FileView(HomeAssistantView):
    """A file of the cards, compressed for every browser that accepts gzip.

    Home Assistant sends a static file as it is on disk. The cards are more than half
    a megabyte of text, which gzip makes a quarter of that; a phone on slow Wi-Fi
    downloads them on its first visit and after every update.

    The file is served in the folder of any version, such as
    /homedarts/1.16.0-0123abcd/homedarts-card.js, and without one, at
    /homedarts/homedarts-card.js. The folder of a version that has gone serves today's
    file, as a page that Home Assistant sent before an update still asks for it.
    """

    # Like every other frontend file: the dashboards load it before anyone logs in.
    requires_auth = False

    def __init__(self, name: str, content: bytes, compressed: bytes, tag: str) -> None:
        sound = name.endswith(SOUND)
        self._type = "audio/mpeg" if sound else "text/javascript"
        self._charset = None if sound else "utf-8"
        self.url = f"/{DOMAIN}/{name}"
        self.extra_urls = [versioned("{version}", name)]
        # The name says which file this is; Home Assistant gives it to no route.
        self.name = f"{DOMAIN}:{name}"
        self._content = content
        self._compressed = compressed
        self._tag = tag

    def _headers(self, version: str | None) -> dict[str, str]:
        """The headers of the static files in the folder of this version.

        The weak tag stands for both encodings, as the content is the same, and lets a
        browser revalidate its copy for free. Any other address, such as the one of a
        resource in YAML without the version, is revalidated on every load, so that a
        browser never keeps an old file there.
        """
        current = version == self._tag
        return {
            hdrs.CACHE_CONTROL: CACHE_CONTROL if current else "no-cache",
            hdrs.ETAG: f'W/"{self._tag}"',
            hdrs.VARY: hdrs.ACCEPT_ENCODING,
        }

    async def get(
        self, request: web.Request, version: str | None = None
    ) -> web.Response:
        headers = self._headers(version)
        if any(tag.value in ("*", self._tag) for tag in request.if_none_match or ()):
            return web.Response(status=HTTPStatus.NOT_MODIFIED, headers=headers)
        if _accepts_gzip(request.headers.get(hdrs.ACCEPT_ENCODING, "")):
            return web.Response(
                body=self._compressed,
                content_type=self._type,
                charset=self._charset,
                headers={**headers, hdrs.CONTENT_ENCODING: "gzip"},
            )
        return web.Response(
            body=self._content,
            content_type=self._type,
            charset=self._charset,
            headers=headers,
        )


def _accepts_gzip(accept_encoding: str) -> bool:
    """Whether a request takes gzip, by name or as `*`, with a weight above 0.

    A coding named more than once counts the first time; a malformed one not at all.
    """
    weights: dict[str, float] = {}
    for item in accept_encoding.split(","):
        if coding := _CODING.fullmatch(item):
            weights.setdefault(coding[1].lower(), float(coding[2] or 1))
    # RFC 9110 counts x-gzip as gzip.
    weight = weights.get("gzip", weights.get("x-gzip", weights.get("*", 0.0)))
    return weight > 0


def _load() -> tuple[dict[str, tuple[bytes, bytes]], str]:
    """Read every file of the cards, join those of each module and compress them.

    The files go into the digest in the order of their paths, so a change of any of
    them, such as a text of one language, moves both addresses to a new folder.
    """
    files = {
        path.relative_to(FRONTEND).as_posix(): path.read_bytes()
        for path in FRONTEND.rglob("*")
        if path.suffix in (".js", SOUND)
    }
    digest = hashlib.sha256(b"".join(files[name] for name in sorted(files)))
    served = {
        STRATEGY: bundle(files, STRATEGY),
        CARD: bundle(files),
        SKINS: bundle(files, SKINS),
        SHOW: bundle(files, SHOW),
        TRICKS: bundle(files, TRICKS),
        PICTURES: bundle(files, PICTURES),
        SOUND_PAGE: bundle(files, SOUND_PAGE),
        **{name: content for name, content in files.items() if name.endswith(SOUND)},
    }
    # Without a time stamp the same file always compresses to the same bytes.
    return {
        name: (content, gzip.compress(content, compresslevel=9, mtime=0))
        for name, content in served.items()
    }, digest.hexdigest()[:8]
