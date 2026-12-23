/*
 * The big moments of a scoreboard, as far as every page has them: the settings, what happened
 * in the game, and the question whether there is something to show. Only then the page loads
 * homedarts-show.js from show/, which plays it. It gets what it needs of the cards from here,
 * so that it has no second copy of them.
 */

import { styles } from "./older-browsers.js";
import { documentation, escapeHtml, fill, translate } from "./texts.js";
import { GOLD, VISIT_COLORS } from "./board.js";
import { nameKey, pictureUrl } from "./entities.js";
import { onCast } from "./page.js";
import { callerAudio, callerVoice, clearsMoments, factsOf, switchSound } from "./caller.js";

const SHOW_TOOLS = {
  callerAudio,
  callerVoice,
  documentation,
  escapeHtml,
  fill,
  GOLD,
  nameKey,
  styles,
  switchSound,
  VISIT_COLORS,
};

// How big the big moments are: with films, with the glow and the confetti of the card alone, or
// not at all. `celebrations: false` of earlier releases is "off".
export const MOMENT_LEVELS = ["full", "light", "off"];
// In a dashboard that is written in YAML, off without quotes is false.
const levelOf = (value) => (value === false ? "off" : MOMENT_LEVELS.includes(value) ? value : null);
export function momentsOf({ moments, celebrations, show_only: only }) {
  const level = levelOf(moments) ?? (celebrations === false ? "off" : "full");
  // A screen for the moments alone would show nothing at all.
  return only && level === "off" ? "full" : level;
}

// The kinds of moments that somebody can want less of, each by `moment_rules` in the settings: a
// kind without a rule shows what the level above says, and a rule for a kind that this release
// doesn't know does nothing. The glow and the confetti of the card are for big ones alone.
export const MOMENT_KINDS = ["big", "small", "fails"];
const BIG = ["match_won", "match_drawn", "leg_won", "leg_tied", "drill_finished", "personal_best", "player_out", "highlight"];
const FAILS = ["bust", "score_halved", "sent_back"];
export function kindOfMoment({ type, points, scored, marks }) {
  if (FAILS.includes(type)) return "fails";
  const high = type === "visit" && ((scored ?? points) >= 100 || marks >= 9);
  return high || BIG.includes(type) ? "big" : "small";
}

// The level of a kind: never more than that of all moments.
export function ruleOf(config, kind) {
  const levels = [momentsOf(config), levelOf(config.moment_rules?.[kind]) ?? "full"];
  return MOMENT_LEVELS[Math.max(...levels.map((level) => MOMENT_LEVELS.indexOf(level)))];
}

// The settings as the card goes by them: the level of the moments, whose default knows nothing
// of earlier releases, and for a second screen no part of the scoreboard but its big moments.
export function showConfig(config) {
  if (!config || typeof config !== "object") return config;
  const own = { ...config, moments: momentsOf(config) };
  if (config.show_only !== true) return own;
  return {
    ...own,
    show_visit: false,
    show_status: false,
    show_summary: false,
    lobby: false,
    idle: false,
    corrections: false,
    keypad: false,
  };
}

// Brings the module with the show, once for the page. A file that didn't come, as while a tablet
// wakes up before its Wi-Fi, is asked for again with the next game, at an address of its own, as
// some browsers keep the failure.
export function showLoader(base, load = (address) => import(address)) {
  let module = null;
  let tries = 0;
  return () => {
    const address = new URL("homedarts-show.js", base);
    address.search = new URL(base).search;
    if (tries) address.searchParams.set("try", tries);
    module ??= load(address.href).then(
      (made) => made.shows(SHOW_TOOLS),
      (error) => {
        module = null;
        tries += 1;
        console.warn("HomeDarts: the show of the scoreboard did not load", error);
        return null;
      }
    );
    return module;
  };
}
export const loadShow = showLoader(import.meta.url);

// The films as the integration lists them, once for all scoreboards of the page, and anew after a
// minute: a film that somebody copied is there with the next match.
const LISTED = 60000;
// After six hours they are asked for again, also where no match begins: their addresses hold for a
// day, and somebody may have put a new one there.
const STALE = 6 * 3600000;
let listed = { by: null, at: 0, films: null };
function listFilms(hass, anew) {
  if (anew || listed.by !== hass.callWS || Date.now() - listed.at > LISTED) {
    const films = hass
      .callWS({ type: "homedarts/films" })
      .then((list) => ({ ...list, films: list.films.map((film) => ({ ...film, url: pictureUrl(film.url, hass) })) }))
      // Without an answer there are none, as from an integration of before the films.
      .catch(() => ({ folder: null, films: [], problems: [] }));
    listed = { by: hass.callWS, at: Date.now(), films };
  }
  return listed.films;
}

// The scoreboards that are on the page.
const onPage = new Set();

// The show of one card.
export class Showtime {
  constructor(card) {
    this.card = card;
    this.show = null;
    // The match for which the films were asked last.
    this.match = undefined;
    this.asked = 0;
    this.asking = false;
    // The look whose skin has moments of its own, see skins/look.js; null without one.
    this.source = null;
    // The way to stop hearing of the clips, while the card listens to them.
    this.clips = null;
  }

  // What the show asks of its card -------------------------------------------------------------

  t = (key) => translate(this.card._hass, key);

  get hass() {
    return this.card._hass;
  }

  get board() {
    return this.card._deviceId;
  }

  get parts() {
    const { board, main, pad, fullscreen } = this.card._el;
    return { board, main, pad, fullscreen, actions: fullscreen.parentElement };
  }

  get preview() {
    return this.card.preview;
  }

  // An overlay in a corner or a band of the picture has no room for a film.
  get level() {
    const level = momentsOf(this.card._config);
    const small = this.card._overlay && this.card._overlay.layout !== "full";
    return level === "full" && small ? "light" : level;
  }

  // The level of what happened, by the rules of the user.
  rule(fact) {
    return ruleOf(this.card._config, kindOfMoment(fact));
  }

  get only() {
    return this.card._config.show_only === true;
  }

  // A moment of one board covers no other board on the page, where somebody else is playing.
  get fills() {
    const alone = [...onPage].every(({ board }) => board === this.board);
    return this.card._config.moments_screen !== false && !this.preview && !this.card._overlay && alone;
  }

  // Whether Home Assistant is out of reach: what the scoreboard shows may be long over.
  get lost() {
    return this.hass.connected === false;
  }

  get sounds() {
    return this.card._config.moments_sound !== false;
  }

  get tense() {
    return this.card._config.tension === true && this.level !== "off" && !this.preview && !this.card._overlay;
  }

  // Whether nobody is in the middle of a visit: no dart is on the board, all three are, or none
  // counts any more. And who plays, by their seats.
  get rests() {
    const { darts, voided, won } = this.card._callerState;
    return darts === 0 || darts >= 3 || voided || won;
  }

  get names() {
    return this.card._callerState.names;
  }

  // Whether the clip of a highlight plays once it is recorded.
  get replays() {
    return this.card._config.replay === true && this.level === "full" && !this.preview && !this.card._overlay;
  }

  // Whether somebody can tap here at all.
  get taps() {
    return !this.card._overlay && !onCast();
  }

  // Whether the way to the first film shows: for an administrator, who may add one, on the new
  // game screen and in the preview of the card editor. Otherwise it waits for films to show.
  get adds() {
    const place = this.preview || (this.card._lobby && this.taps);
    return Boolean(place) && this.level === "full" && this.hass.user?.is_admin === true;
  }

  // Whether the caller has a button, which is the switch of every sound.
  get caller() {
    return Boolean(this.card._config.caller);
  }

  // What the card tells ------------------------------------------------------------------------

  // A skin brings its own moments, or takes them away again.
  from(source) {
    if (source === this.source) return;
    this.source = source;
    this.show?.shown();
  }

  // The card is built anew, with another language, another board or other settings.
  built() {
    this.unhear();
    this.show?.off();
    this.show = null;
    this.match = undefined;
  }

  // What changed on the board since the last update. `otherwise` shows the glow and the confetti
  // of the card; returns whether something else takes their place.
  follow(previous, current, otherwise) {
    this.look(current.match);
    if (!this.show || this.preview) return false;
    return this.show.follow({
      facts: factsOf(previous, current),
      clear: clearsMoments(previous, current),
      names: current.names,
      stakes: current.stakes,
      otherwise,
    });
  }

  // Whether there is something to show: asked for with the first update and with every new match,
  // for the way to the first film, and for a skin with moments of its own.
  look(match) {
    if (!this.card.isConnected) return;
    onPage.add(this);
    const more = !this.show && (this.adds || (this.source && this.level !== "off" && !this.preview));
    const stale = Date.now() - this.asked > STALE;
    if (this.asking || (match === this.match && !more && !stale)) return;
    this.match = match;
    this.ask();
  }

  async ask(anew = false) {
    const { hass } = this;
    this.asking = true;
    this.asked = Date.now();
    const list = this.level === "full" && typeof hass.callWS === "function" ? await listFilms(hass, anew) : null;
    const some = list && list.films.length + list.problems.length > 0;
    // A show that is there also hears that the last film is gone.
    const more = this.only || this.tense || this.replays || this.adds || this.source;
    const shows = this.show || some || more ? await loadShow() : null;
    this.asking = false;
    if (!shows || !this.card.isConnected) return;
    if (list) shows.films.take(list);
    this.show ??= shows.join(this);
    this.show.here();
    this.show.keep();
    this.source?.prepare();
    if (this.replays) this.hear();
  }

  // Hears of each clip of a highlight once it is recorded. The connection asks again by itself after
  // Home Assistant was away; an integration of before the replay knows of none.
  hear() {
    const { hass } = this;
    if (this.clips || typeof hass.connection?.subscribeMessage !== "function") return;
    const told = (clip) => this.show?.replay({ ...clip, url: pictureUrl(clip.url, hass) });
    this.clips = hass.connection.subscribeMessage(told, { type: "homedarts/clips" }).catch(() => () => {});
  }

  unhear() {
    this.clips?.then((stop) => stop());
    this.clips = null;
  }

  // The card left the page: it asks again when it is back.
  leave() {
    onPage.delete(this);
    this.unhear();
    this.show?.leave();
    this.match = undefined;
  }
}
