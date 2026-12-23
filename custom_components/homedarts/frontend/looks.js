/*
 * The looks of the scoreboard: skins that people made (docs/skins). What draws them is a file
 * of its own, homedarts-skins.js from skins/, which a page loads with the first card that has
 * one chosen, and with the editor. It gets what it needs of the cards from here, so that it
 * has no second copy of them.
 */

import { containerQueries, LegacyContainers, styles } from "./older-browsers.js";
import { cssColor, fill, formatNumber, formatPercent, language, pageText, translate } from "./texts.js";
import { dartKey, dartPoints, visitThrows } from "./entities.js";
import { onCast } from "./page.js";
import { tileWords } from "./styles.js";
import { hitLabel } from "./training.js";
import {
  aimBeds,
  bullOffLeaders,
  checksOut,
  deadDarts,
  gameName,
  highestCheckout,
  over,
  targetText,
  WORLD_TARGETS,
} from "./games.js";
import { planName } from "./plans.js";

const LOOK_TOOLS = {
  aimBeds,
  bullOffLeaders,
  checksOut,
  containerQueries,
  cssColor,
  dartKey,
  dartPoints,
  deadDarts,
  fill,
  formatNumber,
  formatPercent,
  gameName,
  highestCheckout,
  hitLabel,
  language,
  LegacyContainers,
  onCast,
  over,
  pageText,
  planName,
  styles,
  targetText,
  tileWords,
  translate,
  visitThrows,
  WORLD_TARGETS,
};

// How long the middle of a card stays empty for its look: the standard one would only flash.
export const LOOK_WAIT = 1000;
// The longest pause before a file that didn't come is asked for once more.
const LONGEST_PAUSE = 60000;

export const wears = (config) => Boolean(config.skin) && config.skin !== "standard";

// The file beside this one, with the same query. In some browsers a file that failed stays
// failed at its address, so each try has one of its own.
export function lookFile(base, tries) {
  const url = new URL("homedarts-skins.js", base);
  url.search = new URL(base).search;
  if (tries) url.searchParams.set("try", tries);
  return url.href;
}

// What draws the looks, once for the page. Without the network it is tried until it is there.
export async function fetchLooks(load = (address) => import(address)) {
  for (let tries = 0, pause = LOOK_WAIT; ; tries += 1, pause = Math.min(2 * pause, LONGEST_PAUSE)) {
    try {
      const module = await load(lookFile(import.meta.url, tries));
      return module.looks(LOOK_TOOLS);
    } catch (error) {
      if (!tries) console.warn("HomeDarts: the looks of the scoreboard did not load", error);
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
}

let looks = null;
export const loadLooks = () => (looks ??= fetchLooks());

// The same for an editor, which opens without the looks where they take too long.
export async function looksSoon(soon = loadLooks()) {
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(resolve, 5 * LOOK_WAIT, null)));
  const made = await Promise.race([soon, late]);
  clearTimeout(timer);
  return made;
}

// The look of a card until what draws it is there: an empty middle for a moment, then the
// standard one.
export function lookAhead(card, until) {
  let timer;
  const stop = () => clearTimeout(timer);
  return {
    draw(middle) {
      stop();
      const left = until - Date.now();
      if (!middle) return;
      if (left <= 0) middle.standard();
      else {
        middle.empty();
        if (card.isConnected) timer = setTimeout(() => card._update(), left);
      }
    },
    end: stop,
    off: stop,
    away() {},
  };
}
