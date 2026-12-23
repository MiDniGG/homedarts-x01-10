/*
 * The show of the scoreboard: films at the big moments, their sound, the replay of a clip, the
 * tension before a dart that can win, and the second screen. A page loads it only for a scoreboard that has
 * something to show, see showtime.js. In Home Assistant it is one file as the cards are
 * (card_bundle.py), so this module names every file of show/.
 */

import { Films } from "./show/films.js";
import { film } from "./show/film.js";
import { Sounds } from "./show/sound.js";
import { Show } from "./show/show.js";
import "./show/panel.js";
import "./show/replay.js";
import "./show/stage.js";
import "./show/tension.js";
import "./show/words.js";

// `card` is what the show takes from the cards. All scoreboards of a page have the same films
// and one way for their sounds.
export function shows(card) {
  const films = new Films({ fetch: (address, options) => window.fetch(address, options), nameKey: card.nameKey });
  const sounds = new Sounds(card);
  return { film, films, sounds, join: (time) => new Show(time, { card, film, films, sounds }) };
}
