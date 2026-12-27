/*
 * A page that stays open. The screen at the board shows the same page for weeks, with the cards
 * that Home Assistant gave it then: an update reaches it only once somebody loads the page again.
 * So the page asks which cards Home Assistant has now, as it loads and each time the connection
 * comes back, as after the restart that brings an update. Where they are others than its own, it
 * loads itself again at a moment when nobody misses it, once for each version: where the old
 * files come again, from a cache or a proxy, it says what to do and stays as it is.
 */

import { entityIndex, homedartsDevices, resolveKeys, SCOREBOARD_KEYS } from "./entities.js";
import { gameState, gameView } from "./games.js";
import { onCast } from "./page.js";
import { documentation, fill, pageHass, pageText } from "./texts.js";
import { tournamentView } from "./tournament.js";

// The folder of the files of this page, such as 2.21.0-0123abcd, null where their address has none.
const FOLDER = /^https?:\/\/[^/]+\/homedarts\/([^/]+)\//;
export const cardsFolder = (url) => FOLDER.exec(url)?.[1] ?? null;
const versionIn = (folder) => folder.replace(/-[^-]*$/, "");
// The version of the cards of this page, such as 2.21.0, null where their address has none.
export const cardsVersion = (url = import.meta.url) => {
  const folder = cardsFolder(url);
  return folder && versionIn(folder);
};

// `own` are the cards of this page, or those that Home Assistant had when it asked first where
// their address doesn't say it, and `now` those that Home Assistant has; `stuck` says that loading
// the page again brings no others. `asks` is false where no Home Assistant serves the cards, as on
// the website. `touched` is when somebody used the page last.
export const openCards = {
  asks: /^https?:/.test(import.meta.url),
  own: cardsFolder(import.meta.url),
  now: null,
  stuck: false,
  touched: 0,
  cards: new Set(),
  connection: null,
  load: () => window.location.reload(),
};

// What the page leaves for itself: which version it loaded itself again for, and how its
// scoreboards are shown. A tab keeps both to itself, until it is closed.
const TRIED = "homedarts-loaded-for";
const SHOWN = "homedarts-shown-as";

function kept(key) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key, value) {
  try {
    window.sessionStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function forget(key) {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Nothing is kept there.
  }
}

// How a scoreboard is shown: `full` on the whole screen, `idle` in idle mode. The page keeps it for
// the scoreboard that takes its place, whenever that comes. Home Assistant builds a dashboard anew
// after each gap in its connection, however long that takes on a slow server, and the automatic one
// also when a device or an area changes; and after its own updates it loads the page again itself,
// without asking the cards. A place is a board on a page of a dashboard. Where a board has more than
// one scoreboard there, they are numbered as they come, and each has a note of its own: the first
// that of a scoreboard alone.
const placeOf = (card) => [SHOWN, window.location.pathname, card._config.device_id ?? ""].join(" ");
const noteOf = (place, nth) => (nth ? `${place}#${nth}` : place);
const showingAt = (place) => [...openCards.cards].filter((card) => card._place === place);

// One that comes again itself keeps its number, as when somebody turns the tablet.
function takePlace(card) {
  const place = placeOf(card);
  const taken = showingAt(place).filter((other) => other !== card).map((other) => other._nth);
  let nth = card._place === place ? card._nth : 0;
  while (taken.includes(nth)) nth += 1;
  card._place = place;
  card._nth = nth;
  return noteOf(place, nth);
}

export function keepShown(card) {
  // Neither one that has left the page nor one that hasn't asked yet how to show.
  if (!openCards.cards.has(card) || !card._place) return;
  const [full, idle] = [Boolean(card._fullscreen || card._asksScreen), Boolean(card._idle || card._rests)];
  const shown = full || idle ? JSON.stringify({ full, idle }) : null;
  if (card._shown === shown) return;
  card._shown = shown;
  const note = takePlace(card);
  if (shown) keep(note, shown);
  else forget(note);
}

// Whether it has a box on the page: an element in something that isn't displayed has none.
export const isSeen = (card) => card.getClientRects().length > 0;

// How the scoreboard before this one was shown in its place. Whoever edits the dashboard is at the
// screen, one scoreboard alone fills it, and never one that nobody sees, such as in a tab of a card
// that shows another one. Up to 2.24, a page kept one for all places right before it loaded itself
// again, also for the update that brings this.
export function shownBefore(card) {
  if (!openCards.asks) return {};
  const note = takePlace(card);
  if (card.preview) forget(note);
  const { full, idle } = JSON.parse(kept(note) ?? kept(SHOWN) ?? "{}");
  forget(SHOWN);
  card._shown = undefined;
  return { full: full === true && isSeen(card) && ![...openCards.cards].some((other) => other !== card && other._fullscreen), idle: idle === true };
}

// How long a scoreboard is away until it left the others alone, in milliseconds: where Home
// Assistant puts another one in its place, that comes at once. And the timers of those that are
// away, by their place.
const ALONE = 5_000;
const away = new Map();

// A scoreboard that leaves the page while another page is open has nobody to follow it: somebody
// went elsewhere. Where all of them leave, the ones that follow come in the same order.
export function scoreboardLeaves(card) {
  const { _place: place, _nth: nth } = card;
  if (!place) return;
  const timers = away.get(place) ?? [];
  if (place !== placeOf(card)) forget(noteOf(place, nth));
  if (showingAt(place).length) away.set(place, [...timers, setTimeout(() => moveUp(place, nth), ALONE)]);
  else {
    timers.forEach(clearTimeout);
    away.delete(place);
  }
}

// The scoreboards that stay have the numbers that they get on a page that is loaded again, and none
// of them the note of the one that left.
function moveUp(place, left) {
  const stay = showingAt(place).sort((one, other) => one._nth - other._nth);
  for (const [nth, card] of stay.entries()) {
    if (card._nth === nth) continue;
    forget(noteOf(place, card._nth));
    card._nth = nth;
    card._shown = undefined;
    keepShown(card);
  }
  if (left >= stay.length) forget(noteOf(place, left));
}

// When nobody misses the page --------------------------------------------------------------------

// For so long, nobody has touched the page and no dart has landed, in milliseconds.
const REST = 5 * 60_000;
// A game or a tournament that nobody has gone on with for so long was left, and it goes on with
// the new cards just the same.
const LEFT = 6 * 3_600_000;
// How often to look whether that is so.
const LOOKS_EVERY = 10_000;

const GAME = Object.fromEntries(["practice", "drill", "visit", "tournament"].map((name) => [name, SCOREBOARD_KEYS[name]]));

// Whether somebody plays at a board of Home Assistant, on this page or not; `rest` is how long the
// last dart has to be ago.
function plays(hass, rest) {
  return homedartsDevices(hass).some((device) => {
    const ids = resolveKeys(entityIndex(hass, device), GAME);
    const stateOf = (name) => hass.states[ids[name]];
    const running =
      gameState(gameView(stateOf)) === "running" || ["playing", "waiting"].includes(tournamentView(stateOf("tournament"))?.status);
    const changes = Object.keys(GAME).map((name) => Date.parse(stateOf(name)?.last_updated ?? ""));
    const last = Math.max(0, ...changes.filter(Number.isFinite));
    return Date.now() - last < (running ? LEFT : rest);
  });
}

function typing() {
  let field = document.activeElement;
  while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement;
  return Boolean(field?.matches("input, textarea, select, [contenteditable]"));
}

// Whether the page can load itself again now. Home Assistant says what it has open: a dialog, such
// as that of the settings, in which a voice is recorded, in the history of the page, what isn't
// saved yet in isDirtyState, and the edit mode of a dashboard in the address. A tab behind others
// waits until somebody has looked at it. A card without idle mode, or with a later one, may be the
// one that somebody uses beside a scoreboard in idle mode.
function free(hass) {
  const cards = [...openCards.cards];
  const idle = cards.every((card) => card._idle);
  if (document.visibilityState === "hidden" || onCast() || !cards.length || cards.some((card) => card.preview)) return false;
  if (window.isDirtyState || window.history.state?.dialog || /[?&]edit=1/.test(window.location.search)) return false;
  if (!idle && (typing() || Date.now() - openCards.touched < REST)) return false;
  return !plays(hass, idle ? 0 : REST);
}

// The connection on which the page asks right now whether it can load itself again.
let checking = null;

// Loads the page again where that is due and nobody misses it. Idle mode asks as it begins.
export async function loadNewCards() {
  const { connection } = openCards;
  if (checking === connection || !due()) return;
  // Home Assistant may be going down at this moment, as for another restart. The browser would show
  // its own error in place of the page then, and nobody is there to load it again. While it doesn't
  // answer, one question waits; that of a connection before this one is nobody's any more.
  checking = connection;
  const answer = await cardsOf(pageHass);
  if (checking === connection) checking = null;
  if (!answer?.running || !due()) return;
  // Once, also where the browser asks before it leaves the page. One that keeps nothing would load
  // the page again and again.
  openCards.stuck = true;
  look();
  if (keep(TRIED, openCards.now)) openCards.load();
}

// Whether other cards are there, and the page can still get them by itself.
const waits = () => openCards.now !== null && openCards.now !== openCards.own && !openCards.stuck;
const due = () => waits() && free(pageHass);

// What Home Assistant has -------------------------------------------------------------------------

const cardsOf = (hass) => hass.callWS({ type: "homedarts/cards" }).catch(() => null);

const USES = ["pointerdown", "keydown", "wheel"];
// While Home Assistant starts, it doesn't know the question yet: how often and how long to ask.
const AGAIN = 10_000;
const TIMES = 60;
let asking;
let looking = null;

function used(event) {
  openCards.touched = Date.now();
  if (event.type === "wheel" || waits()) return;
  // Whoever uses the page can do something about the old cards.
  for (const use of USES) window.removeEventListener(use, used, true);
  const { own, now } = openCards;
  const detail = {
    id: "homedarts-old-cards",
    message: fill(pageText("cards_old"), { old: versionIn(own), now: versionIn(now) }),
    duration: 60_000,
    dismissable: true,
    action: {
      text: pageText("cards_old_help"),
      action: () => window.open(documentation(["scoreboard.html#after-an-update", "de/scoreboard.html#nach-einem-update"]), "_blank", "noreferrer"),
    },
  };
  document.querySelector("home-assistant").dispatchEvent(new CustomEvent("hass-notification", { detail }));
}

// The page looks for its moment only while it shows a card and other cards are there.
function look() {
  const looks = waits() && openCards.cards.size > 0;
  if (looks === Boolean(looking)) return;
  clearInterval(looking);
  looking = looks ? setInterval(loadNewCards, LOOKS_EVERY) : null;
}

async function ask(times = TIMES) {
  clearTimeout(asking);
  const answer = await cardsOf(pageHass);
  if (!answer?.running || !answer.folder) {
    if (times > 1) asking = setTimeout(ask, AGAIN, times - 1);
    return;
  }
  openCards.own ??= answer.folder;
  openCards.now = answer.folder;
  openCards.stuck = kept(TRIED) === openCards.now;
  for (const use of USES) window.removeEventListener(use, used, true);
  if (openCards.now === openCards.own) {
    if (openCards.stuck) window.sessionStorage.removeItem(TRIED);
  } else {
    openCards.touched = Date.now();
    for (const use of USES) window.addEventListener(use, used, { capture: true, passive: true });
  }
  look();
  loadNewCards();
}

const again = () => ask();

// A card is on the page, and one has left it.
export function cardComes(card) {
  if (!openCards.asks) return;
  openCards.cards.add(card);
  look();
}

export function cardGoes(card) {
  openCards.cards.delete(card);
  look();
}

// Home Assistant gave a card its states: the first time, and with every other connection, the page
// asks.
export function askForCards({ connection }) {
  if (!openCards.asks || !connection || connection === openCards.connection) return;
  openCards.connection?.removeEventListener("ready", again);
  openCards.connection = connection;
  connection.addEventListener("ready", again);
  ask();
}
