/*
 * The big moments of a scoreboard, as far as every page has them: the settings, what happened
 * in the game, and the question whether there is something to show. Only then the page loads
 * homedarts-show.js from show/, which plays it. It gets what it needs of the cards from here,
 * so that it has no second copy of them.
 */

import { styles } from "./older-browsers.js";
import { documentation, escapeHtml, fill, learn, translate } from "./texts.js";
import { GOLD, VISIT_COLORS } from "./board.js";
import { nameKey, pictureUrl } from "./entities.js";
import { onCast } from "./page.js";
import { clearsMoments, factsOf } from "./caller.js";
import { botTitle, greatOf, worthText } from "./games.js";
import { callerAudio, callerTurns, callerVoice, desk, switchSound } from "./caller-voice.js";

const SHOW_TOOLS = {
  callerAudio,
  callerVoice,
  documentation,
  escapeHtml,
  fill,
  GOLD,
  greatOf,
  nameKey,
  styles,
  switchSound,
  VISIT_COLORS,
  worthText,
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
export function kindOfMoment({ type, worth, mood }) {
  if (FAILS.includes(type) || mood === "fail") return "fails";
  // A visit is as great as what the game counts of it: 122 points are nothing in Cricket, but six marks are.
  return (type === "visit" && greatOf(worth) > 0) || BIG.includes(type) ? "big" : "small";
}

// The level of a kind: never more than that of all moments.
export function ruleOf(config, kind) {
  const levels = [momentsOf(config), levelOf(config.moment_rules?.[kind]) ?? "full"];
  return MOMENT_LEVELS[Math.max(...levels.map((level) => MOMENT_LEVELS.indexOf(level)))];
}

// How often a trick may come, from the most to none; `level` of a trick says from which of them on
// it is told, see tricks.py. Whoever doesn't want to be teased gets no trick of darts that went wrong.
export const TRICK_LEVELS = ["party", "normal", "rare", "off"];
const tricksOf = ({ tricks }) => TRICK_LEVELS.indexOf(tricks === false ? "off" : TRICK_LEVELS.includes(tricks) ? tricks : "normal");
export function wantsTrick(config, { level, mood }) {
  return TRICK_LEVELS.indexOf(level) >= tricksOf(config) && (config.teasing !== false || mood !== "fail");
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

// Brings a module, the one with the show or the one with the tricks, once for the page. A file that didn't come, as while a tablet
// wakes up before its Wi-Fi, is asked for again with the next game, at an address of its own, as
// some browsers keep the failure.
export function showLoader(base, load = (address) => import(address), file = "homedarts-show.js", ready = (made) => made.shows(SHOW_TOOLS)) {
  let module = null;
  let tries = 0;
  return () => {
    const address = new URL(file, base);
    address.search = new URL(base).search;
    if (tries) address.searchParams.set("try", tries);
    module ??= load(address.href).then(
      ready,
      (error) => {
        module = null;
        tries += 1;
        console.warn(`HomeDarts: ${file} did not load`, error);
        return null;
      }
    );
    return module;
  };
}
export const loadShow = showLoader(import.meta.url);
// How long the line of a new best stays behind what celebrates it, in milliseconds.
const BEST_STAYS = 6000;
// How late the picture of the first trick may come, in milliseconds.
const LATE = 3000;
// Three doubles in one visit.
const EXAMPLE = { type: "trick", trick: "three_doubles", mood: "cheer", level: "normal", seat: 1, times: 1, times_all: 1, golden: false, beds: ["D20", "D16", "D8"] };
// Their titles are texts of the cards from then on, for skins as well.
export const loadTricks = showLoader(import.meta.url, undefined, "homedarts-tricks.js", (made) => {
  const tricks = made.tricks();
  learn(tricks.titles);
  return tricks;
});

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

// What the page says about the network, where the browser knows it: a phone away from home loads no
// films.
const sparing = () => {
  const { connection } = window.navigator;
  return connection?.saveData === true || connection?.type === "cellular";
};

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
    // The pictures of the tricks once a trick came, and the one that waits for them.
    this.stickers = null;
    this.surprised = false;
    this.late = null;
    // Whether the show has sounds, so that the page needs a switch for them.
    this.hears = false;
    // The clock of the line that tells a new best.
    this.bestTimer = null;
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

  // Whether whoever sits here asks for less motion.
  get calm() {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  }

  // Whether nothing large may come: the settings, whoever sits here or the network asks for less.
  get plain() {
    return this.level !== "full" || this.calm || sparing();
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

  // The speakers of the board, see speaker.js.
  get speaker() {
    return this.card._caller.speaker;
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

  // Whether somebody can throw while a fact of a visit shows: the visit ended before its third dart,
  // such as with a bust, or its darts are pulled already.
  goesOn({ visit }) {
    const { darts, told } = this.card._callerState;
    return darts < 3 || told?.visit !== visit;
  }

  // Whether the next player is at the board already, who wants to see the score: a visit of two darts,
  // whose best is known only now that they are pulled, or anything else that comes late.
  tooLate({ visit }) {
    return this.card._callerState.told.visit !== visit && this.card._followed.state === "running";
  }

  // The dart of the player in this seat, for the picture of a trick.
  dartOf(seat) {
    return this.card._state("practice").attributes.darts_worn?.[seat - 1];
  }

  get names() {
    return this.named(this.card._callerState);
  }

  // Who sits in which seat, for the films of a player and the words of the second screen: the players by
  // their names, and the bot as every screen writes it, so that no film takes it for a player.
  named({ seats }) {
    return Object.fromEntries(seats.map(({ player, name, bot }) => [player, bot ? botTitle(this.t, name) : name]));
  }

  // Whether the clip of a highlight plays once it is recorded.
  get replays() {
    return this.card._config.replay === true && this.level === "full" && !this.preview && !this.card._overlay;
  }

  // Whether the scoreboard lies over the video of a stream.
  get overlay() {
    return Boolean(this.card._overlay);
  }

  // Whether tricks come at all. Over a stream they do where somebody asked for them, and only in
  // the overlay that has room for them.
  get tricks() {
    const { _overlay: overlay, _ownConfig: own, _config: config } = this.card;
    const place = !overlay || (overlay.layout === "full" && own.tricks !== undefined);
    return TRICK_LEVELS[tricksOf(config)] !== "off" && this.level !== "off" && !this.preview && place;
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

  // The show has sounds now, or none any more: this device may want them.
  wantsSound(hears) {
    if (this.hears === hears) return;
    this.hears = hears;
    this.card._caller.show();
  }

  // A film or a moment of a skin has a sound of its own, which takes the place of the crowd and of
  // what the caller says besides the numbers.
  sound() {
    callerVoice.sounded = Date.now();
    callerVoice.cheering?.stop();
    desk.clear();
    callerTurns.make();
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

  // The sound was switched on or off, somewhere on the page.
  switched() {
    this.show?.shown();
  }

  // The card is built anew, with another language, another board or other settings.
  built() {
    this.unhear();
    clearTimeout(this.bestTimer);
    this.show?.off();
    this.show = null;
    this.match = undefined;
  }

  // What changed on the board since the last update. `otherwise` shows the glow and the confetti
  // of the card; returns whether something else takes their place.
  follow(previous, current, otherwise) {
    this.look(current.match);
    if (this.preview) return false;
    const facts = factsOf(previous, current).filter((fact) => this.wants(fact));
    const clear = clearsMoments(previous, current);
    const plays = this.play({ current, otherwise, facts, clear });
    this.tellBest(facts.filter(({ type }) => type === "personal_best"), clear);
    return plays;
  }

  play({ current, otherwise, facts, clear }) {
    const names = this.named(current);
    const { stakes } = current;
    if (clear) this.late = null;
    const ready = this.show && this.stickers;
    const trick = ready ? null : facts.find((fact) => fact.type === "trick");
    if (trick && !this.show?.taken(facts)) {
      const { beds } = facts.find((fact) => fact.type === "visit") ?? {};
      this.surprise({ facts: [{ ...trick, beds }], clear: false, names, stakes });
    }
    if (!this.show) return false;
    return this.show.follow({ facts: facts.filter((fact) => fact !== trick), clear, names, stakes, otherwise });
  }

  // A dart ends what plays at once, also where what comes next waits for the picture of the score.
  yield(previous, current) {
    if (clearsMoments(previous, current)) this.show?.stage.clear("dart");
  }

  // Of what waited, the part that is still true: before a dart, a correction or an undo, a moment would
  // only begin to end at once.
  left(news) {
    const last = news.reduce((found, one, place) => (clearsMoments(...one) ? place : found), 0);
    return news.slice(last);
  }

  // The first trick comes before its picture, which nobody had to load until now. It shows as
  // soon as the picture is there, unless the game went on or it took too long.
  async surprise(late) {
    const began = Date.now();
    Object.assign(this, { late, surprised: true });
    await this.ask();
    if (this.late === late && this.show && this.stickers && Date.now() - began < LATE) this.show.follow(late);
  }

  // One of the surprises, for somebody who wants to know what they are: the one that the settings
  // name as an example. Whether this scoreboard shows any now, `samples` says.
  get samples() {
    return this.tricks && this.rule(EXAMPLE) !== "off";
  }

  sample() {
    return this.surprise({ facts: [EXAMPLE], clear: false, names: {}, stakes: null });
  }

  // A new best belongs to the 180 or the checkout that set it: one small line says it between the
  // scores and the darts, for some seconds behind whatever celebrates them, and leaves who throws and
  // what is left in sight. Not where that has said it already.
  tellBest(bests, clear) {
    const { main, best, visit } = this.card._el;
    if (clear) this.hushBest();
    const off = !bests.length || this.level === "off" || this.overlay || this.rule(bests[0]) === "off";
    if (off || this.show?.toldBest()) return;
    // A screen reader hears what comes into an element that is there.
    best.hidden = false;
    this.card._setHtml(best, this.card._newBest(bests));
    const end = main.offsetTop + main.offsetHeight;
    // Without the darts, such as beside a summary, it lies on the edge of the scores.
    best.style.top = `${(end + (visit?.offsetParent ? visit.offsetTop : end)) / 2}px`;
    best.style.left = `${main.offsetLeft + main.offsetWidth / 2}px`;
    this.restBest();
  }

  restBest() {
    clearTimeout(this.bestTimer);
    this.bestTimer = setTimeout(() => (this.show?.stage.playing ? this.restBest() : this.hushBest()), BEST_STAYS);
  }

  hushBest() {
    clearTimeout(this.bestTimer);
    // A card without a board has nothing on it yet.
    if (!this.card._el) return;
    this.card._el.best.hidden = true;
    this.card._setHtml(this.card._el.best, "");
  }

  // Whether this scoreboard tells of a fact: of each one, but for the tricks that nobody wants here.
  wants(fact) {
    return fact.type !== "trick" || (this.tricks && wantsTrick(this.card._config, fact));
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
    const more = this.only || this.tense || this.replays || this.adds || this.source || this.surprised;
    const shows = this.show || some || more ? await loadShow() : null;
    // A skin with moments has the titles of the tricks before the first one comes.
    if (shows && this.tricks && (this.surprised || this.source)) this.stickers ??= await loadTricks();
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
    this.hushBest();
    this.show?.leave();
    this.match = undefined;
  }
}
