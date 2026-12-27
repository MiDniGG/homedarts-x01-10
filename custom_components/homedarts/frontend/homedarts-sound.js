/*
 * The page "Sound & show" of the scoreboard, which a page loads with the first tap on its button,
 * see sound-button.js. In Home Assistant it is one file as the cards are (card_bundle.py), so this
 * module names every file of sound/. It gets what it needs of the cards as an argument: an import
 * would bring a second copy of them.
 */

import "./sound/css.js";
import "./sound/demo.js";
import "./sound/speed.js";
import "./sound/spot.js";
import "./sound/pages.js";
import { SoundSheet } from "./sound/sheet.js";
import { SOUND_WORDS } from "./sound/words.js";

export const sounds = (tools) => ({ words: SOUND_WORDS, open: (card) => new SoundSheet(card, tools) });
