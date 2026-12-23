/*
 * The page around the cards: the overlay of a stream, full screen, the keypad that a screen
 * keeps, the focus and what scrolls.
 */

import { cssColor } from "./texts.js";
import { SCOREBOARD_DEFAULTS } from "./entities.js";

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
// corrections, status or full-screen button, and only the whole picture has room for
// the summary of a match.
export function overlayConfig(config) {
  const overlay = overlayOf(config);
  if (!overlay) return config;
  return {
    ...config,
    full_height: false,
    show_status: false,
    fullscreen_button: false,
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
export function newGameAsked() {
  if (window.location.hash !== NEW_GAME) return false;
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

// The keypad that a screen shows or hides with its button, by board, kept in the browser:
// the tablet at the board and a phone each keep their own. Where the browser keeps nothing,
// such as in some private windows, the page keeps it until it is left.
const keptKeypads = new Map();
const keypadKey = (deviceId) => `homedarts-keypad-${deviceId}`;

export function keypadChoice(deviceId) {
  let kept;
  try {
    kept = window.localStorage.getItem(keypadKey(deviceId));
  } catch {
    kept = keptKeypads.get(keypadKey(deviceId));
  }
  if (kept === "shown") return true;
  return kept === "hidden" ? false : null;
}

export function chooseKeypad(deviceId, shown) {
  const value = shown ? "shown" : "hidden";
  try {
    window.localStorage.setItem(keypadKey(deviceId), value);
  } catch {
    keptKeypads.set(keypadKey(deviceId), value);
  }
  // Every card of the board on the page follows at once.
  window.dispatchEvent(new CustomEvent("homedarts-keypad", { detail: deviceId }));
}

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
