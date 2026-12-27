/*
 * The darts of the players as far as every page has them: the small one beside a name, and the way
 * to the editor, which comes with the pictures of the tricks. Which dart somebody has, the
 * integration says alone (darts.py): in the profiles, and for the new game screen when asked.
 */

import { escapeHtml, fill, translate } from "./texts.js";
import { styles } from "./older-browsers.js";
import { loadTricks } from "./showtime.js";

const COLOR = /^#[0-9a-f]{6}$/i;

export const DART_CSS = `
  .dress {
    flex: 0 0 auto; display: inline-grid; place-items: center; width: 44px; min-width: 44px; min-height: 44px; padding: 0;
    border: 0; border-radius: 12px; background: none; cursor: pointer;
  }
  .dress svg { width: 30px; height: 40px; }
`;
// The place stays free for a dart that the integration hasn't said yet.
export const dressButton = (dart, words, more) =>
  COLOR.test(dart?.color)
    ? `<button type="button" class="dress" aria-label="${escapeHtml(words)}" title="${escapeHtml(words)}" ${more}>` +
      `<svg viewBox="-32 -112 64 116" fill="none" stroke="#1d2433" stroke-width="6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">` +
      `<path d="M0 0V-22" stroke="#7f8b9b"/><path d="M0 -68C-32 -76 -28 -104 -20 -108Q-8 -104 0 -92Q8 -104 20 -108C28 -104 32 -76 0 -68Z" fill="${dart.color}"/>` +
      `<path d="M-7 -18Q-15 -26 -15 -42T-7 -66H7Q15 -54 15 -42T7 -18Z" fill="#fff4dc"/><path d="M-5 -46V-44M5 -46V-44M-4 -34Q0 -30 4 -34"/></svg></button>`
    : `<span class="dress"></span>`;

// The darts of these players if they played together: `dart`, what somebody chose of it in `own`, the `first` one
// without that, and whether the integration can keep a choice yet (`known`).
export async function askDarts(card, players, playing) {
  const { players: looks } = await card._hass.callWS({ type: "homedarts/darts", device_id: card._deviceId, players, playing });
  return looks;
}

// The choice of a player, or of the guest in a seat, for the integration to keep.
export const keepDart = (card, who, own) =>
  card._hass.callWS({ type: "homedarts/dress_dart", device_id: card._deviceId, ...who, dart: Object.keys(own).length ? own : null });

// Opens the editor in a card for the dart of `shown`; `save` gets what the player chose of it.
export async function openDresser(card, { shown, look, save }) {
  const tricks = await loadTricks();
  if (!tricks || !card.isConnected || card.shadowRoot.querySelector(".dresser-host")) return;
  // Its own shadow root: neither the styles of the card nor those of the editor reach the other.
  const host = document.createElement("div");
  host.className = "dresser-host";
  host.attachShadow({ mode: "open" });
  card.shadowRoot.append(host);
  const t = (key) => translate(card._hass, key);
  host.dialog = tricks.dresser(host, { name: shown, look, t, escapeHtml, fill, styles, save });
}

// Closes it without a change, where the card shows something else now.
export const closeDresser = (card) => card.shadowRoot.querySelector(".dresser-host")?.dialog.close();
