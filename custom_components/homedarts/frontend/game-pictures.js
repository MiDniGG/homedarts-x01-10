/*
 * A picture beside each game of the new game screen, that of the skin or ours. Ours are in a
 * file of their own (homedarts-pictures.js), which the page loads with its first new game
 * screen: each has its place from the start, so that nothing moves once they are there.
 */

import { showLoader } from "./showtime.js";
import { escapeHtml } from "./texts.js";

// A plate as dark as a dartboard under every picture, so that it looks the same on a light
// dashboard, on a dark one and on the button of the chosen game. With the colors of a skin it
// takes a tint of their accent, and the darts and what they win are in that color.
export const GAME_PICTURES_CSS = `
  .game-picture {
    --picture-ink: #f5efe0; --picture-hit: #f0524a; --picture-good: #35b87b; --picture-dim: #64768a;
    --picture-gold: #f7b733; --picture-ground: #17202b;
    display: block; flex: none; box-sizing: border-box; width: var(--picture-size); height: var(--picture-size); border-radius: 22%;
    background: var(--picture-ground); forced-color-adjust: none; overflow: hidden; pointer-events: none;
  }
  /* One of a skin has a ground of its own, or none. */
  homedarts-picture.game-picture { background: none; }
  .tinted .game-picture {
    --picture-gold: color-mix(in srgb, var(--ad-own-accent, #f7b733) 60%, #fff);
    --picture-ground: color-mix(in srgb, var(--ad-own-accent, #f7b733) 8%, #10161d);
  }
  @supports not (color: color-mix(in srgb, red, blue)) {
    .tinted .game-picture { --picture-gold: #f7b733; --picture-ground: #17202b; }
  }
  .game-picture .ink { fill: var(--picture-ink); }
  .game-picture .hit { fill: var(--picture-hit); }
  .game-picture .good { fill: var(--picture-good); }
  .game-picture .gold { fill: var(--picture-gold); }
  .game-picture .dim { fill: var(--picture-dim); }
  .game-picture .ground { fill: var(--picture-ground); }
  .game-picture .line { fill: none; stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; }
  .game-picture .line.thick { stroke-width: 6; }
  .game-picture .line.ink { stroke: var(--picture-ink); }
  .game-picture .line.hit { stroke: var(--picture-hit); }
  .game-picture .line.good { stroke: var(--picture-good); }
  .game-picture .line.gold { stroke: var(--picture-gold); }
  .game-picture .line.dim { stroke: var(--picture-dim); }
`;

const loadPictures = showLoader(import.meta.url, undefined, "homedarts-pictures.js", (made) => made.pictureOf);
let pictureOf = null;
// Those that a screen has shown, by its root. They move on into its next drawing: a slow tablet
// would take twice as long for every tap if it drew them all again.
const shownIn = new WeakMap();

// The place of the picture of a game. The name of the game stands beside it, so a screen reader
// has nothing to say about it.
export const gamePicture = (game) =>
  `<svg class="game-picture" aria-hidden="true" viewBox="0 0 48 48" data-picture="${escapeHtml(game)}"></svg>`;

// Draws ours in their places in `root`, now or once the file with them is there. One of a skin
// draws itself (skins/picture.js) and only moves on, so that it neither loads nor begins anew.
export function drawPictures(root, load = loadPictures) {
  const shown = shownIn.get(root) ?? new Map();
  shownIn.set(root, shown);
  let waits = false;
  for (const place of root.querySelectorAll(".game-picture:empty")) {
    const game = place.dataset.picture;
    const before = shown.get(game);
    const ours = place.localName === "svg";
    if (before?.localName === place.localName) {
      if (before !== place) place.replaceWith(before);
    } else if (ours && !pictureOf) waits = true;
    else {
      if (ours) place.innerHTML = pictureOf(game);
      shown.set(game, place);
    }
  }
  if (!waits) return;
  load().then((made) => {
    pictureOf = made;
    if (made) drawPictures(root);
  });
}
