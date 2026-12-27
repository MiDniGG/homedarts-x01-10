/*
 * The page around the cards: its colors, light or dark, the overlay of a stream, full screen,
 * the keypad that a screen keeps, the focus and what scrolls.
 */

import { cssColor } from "./texts.js";
import { SCOREBOARD_DEFAULTS } from "./entities.js";

// A color as the browser reads it on this card, such as rgb(255, 0, 0); empty for what is none.
export function readColor(card, value) {
  const probe = card.shadowRoot.appendChild(document.createElement("i"));
  probe.style.color = value;
  const read = window.CSS.supports("color", value) ? window.getComputedStyle(probe).color : "";
  probe.remove();
  return read;
}

// How bright a color is, from 0 to 1, as the browser reads it: rgb(), or for a color of a wider
// space color(), or one that says its lightness itself. null for what is no color, and for one
// that lets most of what lies behind it through.
export function brightness(card, value) {
  const read = readColor(card, value);
  const [first, green, blue, opaque = 1] = (read.replace(/^color\([\w-]+/, "").match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number);
  if (blue === undefined || opaque < 0.5) return null;
  // A lightness of 0.6 looks as bright as a gray of 0.5.
  if (/^(?:ok)?l(?:ab|ch)/.test(read)) return (first / (read.startsWith("ok") ? 1 : 100)) * (5 / 6);
  // As the eye takes it (ITU-R BT.601).
  return (first * 299 + green * 587 + blue * 114) / (read.startsWith("color(") ? 1000 : 255_000);
}

// Whether a card has light texts on a dark ground, by the colors of its theme; null outside of
// Home Assistant. A dashboard can have another theme than the page around it, so what Home
// Assistant says of the page doesn't tell.
const [TEXTS, ...GROUNDS] = ["--primary-text-color", "--ha-card-background", "--card-background-color", "--primary-background-color"];
const themesSeen = new Map();
export function onDark(card) {
  const style = window.getComputedStyle(card);
  const [words, ...grounds] = [TEXTS, ...GROUNDS].map((name) => style.getPropertyValue(name).trim());
  if (!words) return null;
  const key = JSON.stringify([words, grounds]);
  if (!themesSeen.has(key)) {
    const ground = grounds.map((value) => brightness(card, value)).find((one) => one !== null);
    themesSeen.set(key, brightness(card, words) > (ground ?? 0.5));
  }
  return themesSeen.get(key);
}

// What the overlay of a stream lies on: a key colour that a chroma key filter takes out,
// or nothing at all, for a browser source that shows what is see-through.
export const OVERLAY_MODES = ["chroma", "transparent"];
// A band along the bottom of the picture, a box in its top-left corner, or all of it.
export const OVERLAY_LAYOUTS = ["lower_third", "corner", "full"];

// The overlay the settings of a scoreboard ask for, or null for the card as it is.
// Unknown values fall back to the defaults, as the code editor may write anything.
export function overlayOf(config) {
  if (!OVERLAY_MODES.includes(config?.overlay)) return null;
  const layout = OVERLAY_LAYOUTS.includes(config.overlay_layout)
    ? config.overlay_layout
    : SCOREBOARD_DEFAULTS.overlay_layout;
  const key =
    config.overlay === "chroma" ? cssColor(config.overlay_color, SCOREBOARD_DEFAULTS.overlay_color) : "transparent";
  return { mode: config.overlay, layout, key };
}

// Nobody taps a stream: the overlay has no new game screen, idle mode, caller, keypad,
// corrections, status or other buttons, and only the whole picture has room for
// the summary of a match.
export function overlayConfig(config) {
  const overlay = overlayOf(config);
  if (!overlay) return config;
  return {
    ...config,
    full_height: false,
    show_status: false,
    fullscreen_button: false,
    sound_button: false,
    keep_awake: false,
    caller: false,
    lobby: false,
    idle: false,
    corrections: false,
    keypad: false,
    ...(overlay.layout === "full" ? {} : { show_summary: false }),
  };
}

// The overlays that hold the page: while one is there, the page shows nothing else, and
// what is around the overlay is see-through.
const overlayHolders = new Set();
const OVERLAY_PAGE_ID = "homedarts-overlay";
const OVERLAY_PAGE_CSS = `
  html, body { background: transparent !important; overflow: hidden !important; }
  body > * { visibility: hidden !important; }
`;

export function holdPage(card, hold) {
  if (hold) overlayHolders.add(card);
  else overlayHolders.delete(card);
  const style = document.getElementById(OVERLAY_PAGE_ID);
  if (overlayHolders.size && !style) {
    const sheet = document.createElement("style");
    sheet.id = OVERLAY_PAGE_ID;
    sheet.textContent = OVERLAY_PAGE_CSS;
    document.head.append(sheet);
  } else if (!overlayHolders.size) {
    style?.remove();
  }
}

// Leaving the page ------------------------------------------------------------

// Whether the entry before the tab's current one is a page of this Home Assistant: only
// once Home Assistant put the current one there by a navigation of its own. A page opened
// from an address, a link or a bookmark, or reached by the browser's back or forward, may
// have another site before it, or the page that a new tab starts with.
let backInside = false;
globalThis.window?.addEventListener("location-changed", (event) => {
  if (!event.detail?.replace) backInside = true;
});
globalThis.window?.addEventListener("popstate", () => (backInside = false));

// Leaving the overlay, which covers the dashboard's own controls, always ends on a page of
// Home Assistant: back to the page before it when Home Assistant led there, otherwise, as
// in OBS or opened from a bookmark, to the dashboard's first view.
export function leaveOverlay() {
  if (backInside && window.history.length > 1) {
    window.history.back();
    return;
  }
  openPage(window.location.pathname.split("/").slice(0, 2).join("/"));
}

// Goes to a page of Home Assistant, such as another view of the dashboard, as its own
// links do.
export function openPage(path) {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
}

// The end of an address that asks the scoreboard there for its new game screen: the live
// card, whose button has no such screen itself, opens the view of the scoreboard with it.
const NEW_GAME = "#new-game";
export const newGamePage = (path) => `${viewPage(path)}${NEW_GAME}`;

// The path starts with a slash and the dashboard, or names a view of this dashboard alone.
export function viewPage(path) {
  const [, dashboard] = window.location.pathname.split("/");
  return path.startsWith("/") ? path : `/${dashboard}/${path}`;
}

// Whether this page was opened for a new game. The request counts once: a page that is
// loaded again, or reached by going back, shows the scoreboard.
export function newGameAsked(later = false) {
  if (window.location.hash !== NEW_GAME) return false;
  if (later) return true;
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  return true;
}

// The screen ------------------------------------------------------------------

// The TV of Home Assistant Cast, whose receiver defines hc-main: nobody taps there.
export const onCast = () => Boolean(window.customElements.get("hc-main"));

// Whether the browser itself offers full screen to the page: not on an iPhone, which shows
// only videos on the whole screen, nor on an iPad in a page opened from the home screen.
export const fullscreenOfBrowser = () => document.fullscreenEnabled === true;

// Full screen of the browser, or else a popover that fills the page. Not on the TV of Home
// Assistant Cast, which shows the dashboard on the whole screen anyway, and where nobody taps.
export const fullscreenOffered = () =>
  (fullscreenOfBrowser() || typeof HTMLElement.prototype.showPopover === "function") && !onCast();

// What a screen keeps of its own in the browser, such as the choice of its keypad: the tablet at
// the board and a phone each keep their own. Where the browser keeps nothing, such as in some
// private windows, the page keeps it until it is left.
const keptOnPage = new Map();

export function keptHere(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return keptOnPage.get(key) ?? null;
  }
}

export function keepHere(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    keptOnPage.set(key, value);
  }
}

// The keypad that a screen shows or hides with its button, by board.
const keypadKey = (deviceId) => `homedarts-keypad-${deviceId}`;

export function keypadChoice(deviceId) {
  const kept = keptHere(keypadKey(deviceId));
  if (kept === "shown") return true;
  return kept === "hidden" ? false : null;
}

export function chooseKeypad(deviceId, shown) {
  keepHere(keypadKey(deviceId), shown ? "shown" : "hidden");
  // Every card of the board on the page follows at once.
  window.dispatchEvent(new CustomEvent("homedarts-keypad", { detail: deviceId }));
}

// The result of a training plan that somebody closed on this screen, by board: the moment when the
// plan ended. Home Assistant builds a dashboard anew at any time, and a closed result stays closed.
const planKey = (deviceId) => `homedarts-plan-closed-${deviceId}`;

export const closedPlan = (deviceId) => keptHere(planKey(deviceId));
export const closePlan = (deviceId, ended) => keepHere(planKey(deviceId), ended);

// The controls of the scoreboard, whose taps never count as a double tap that leaves
// full screen: the keypad, the darts of the visit, the new game screen and its fields.
export const FULLSCREEN_CONTROLS = "button, a, input, select, textarea, label, [role=button], .tappable, .pad-area, .loupe";
// Two taps at most this far apart, in milliseconds, are a double tap.
export const DOUBLE_TAP = 400;
// How long the hint stays that the browser can't keep the screen on, in milliseconds.
export const AWAKE_HINT = 15000;

// Forms and the focus ---------------------------------------------------------

// Home Assistant brings its form element with its own editors; the strategy
// editor, which Home Assistant offers no form for, loads it with a card editor.
export async function loadForm() {
  if (customElements.get("ha-form") || !window.loadCardHelpers) return;
  try {
    const helpers = await window.loadCardHelpers();
    const card = await helpers.createCardElement({ type: "entities", entities: [] });
    await card.constructor.getConfigElement?.();
  } catch {
    // The editor shows its form as soon as Home Assistant defines it.
  }
}

// Markup as the content of a part, apart from the page: nothing of it shows yet.
export function madeApart(element, html) {
  const apart = element.cloneNode(false);
  apart.innerHTML = html;
  return apart;
}

// The control in a part that takes the focus and its place by this key.
export function withFocus(element, key) {
  return [...element.querySelectorAll("[data-focus]")].find((item) => item.dataset.focus === key);
}

// The controls of a part that can take the focus now, in their order.
export const focusable = (element) => [...element.querySelectorAll("[data-focus]")].filter((item) => !item.disabled);

// The keys of the controls around one of a part: those after it, then those before it, the
// nearest first.
export function neighbours(element, control) {
  const controls = focusable(element);
  const place = controls.indexOf(control);
  return [...controls.slice(place + 1), ...controls.slice(0, place).reverse()].map((item) => item.dataset.focus);
}

// What scrolls a node: the nearest part around it, across shadow roots, whose content
// runs over and may scroll, else the page.
export function scrollerOf(node) {
  for (let item = node.parentElement; item; item = item.parentElement ?? item.getRootNode().host) {
    if (/auto|scroll/.test(window.getComputedStyle(item).overflowY) && item.scrollHeight > item.clientHeight) return item;
  }
  return document.scrollingElement;
}
