/*
 * The stickers of the tricks, the small surprises that the integration finds in a visit
 * (tricks.py): their pictures, their titles and their tunes. A page loads them only for a
 * scoreboard that wants tricks, see showtime.js. In Home Assistant they are one file as the
 * cards are (card_bundle.py), so this module names every file of tricks/.
 */

import { sticker } from "./tricks/sticker.js";
import { TITLES } from "./tricks/titles.js";
import { dresser } from "./tricks/dresser.js";
import { DART_WORDS } from "./tricks/words.js";
import "./tricks/hero.js";
import "./tricks/parts.js";
import "./tricks/cheers.js";
import "./tricks/fails.js";
import "./tricks/own.js";
import "./tricks/place.js";
import "./tricks/tune.js";

// Every text that a page gets with them, by language.
const texts = Object.fromEntries(Object.entries(TITLES).map(([lang, titles]) => [lang, { ...titles, ...DART_WORDS[lang] }]));
export const tricks = () => ({ sticker, dresser, titles: texts });
