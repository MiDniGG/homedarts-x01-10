/*
 * The show of one scoreboard: what plays there at a big moment, the tension before a dart that
 * can win, and the way to the films of the user. showtime.js, in the card itself, brings it
 * once there is something to show, and tells it what happens in the game.
 */

import { film } from "./film.js";
import { atHome } from "./films.js";
import { Panel, PANEL_CSS } from "./panel.js";
import { replay, WAITS } from "./replay.js";
import { Stage, STAGE_CSS } from "./stage.js";
import { Tension, TENSION_CSS } from "./tension.js";
import { words } from "./words.js";

const SHOW_CSS = `
  .show-toggle {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 36px; height: 36px; padding: 0 7px; border-radius: 999px;
    cursor: pointer; touch-action: manipulation; font: inherit; color: var(--ad-muted-text); --mdc-icon-size: 22px;
    border: 1px solid var(--divider-color, rgba(127,127,127,.4)); background: none;
  }
  .show-toggle[aria-pressed="true"] { color: #fff; background: var(--ad-accent-fill); border-color: var(--ad-accent-fill); }
  .show-toggle.wrong { color: var(--ad-warn-text); }
  .show-toggle[hidden] { display: none; }
  .scoreboard:not(.choosing) .show-toggle.first { display: none; }
  @media (any-pointer: coarse) { .show-toggle { min-width: 44px; height: 44px; } }
  .show-hint { position: absolute; inset: 0; margin: 0; pointer-events: none; display: grid; place-content: center; text-align: center; padding: 10%; color: #8b93a1; font-size: clamp(16px, 2.6cqi, 40px); }
`;

// What the page says about the network, where the browser knows it: a phone away from home
// loads no films.
const sparing = () => {
  const { connection } = window.navigator;
  return connection?.saveData === true || connection?.type === "cellular";
};
// An iPhone and Firefox don't say it. Where the page came by another address than one of the home
// network, they get a film with its moment, and none ahead of time.
const unknown = ({ url }) => window.navigator.connection === undefined && !atHome(url);
const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

const iconButton = (icon, label) => {
  const button = document.createElement("button");
  Object.assign(button, { type: "button", className: "show-toggle", title: label });
  button.setAttribute("aria-label", label);
  const shown = document.createElement("ha-icon");
  shown.setAttribute("icon", icon);
  shown.setAttribute("aria-hidden", "true");
  button.append(shown);
  return button;
};

// The films that somebody tried on this page: each of them is a moment of its own.
let tries = 0;

export class Show {
  // `time` is the showtime of the card, with what the card says of itself; `card` what the show
  // takes from the cards.
  constructor(time, { card, film: makeFilm, films, sounds }) {
    Object.assign(this, { time, card, film: makeFilm, films, sounds });
    this.board = time.parts.board;
    this.sheet = document.createElement("style");
    this.sheet.textContent = card.styles(
      `${STAGE_CSS}${PANEL_CSS}${SHOW_CSS}${TENSION_CSS({ leg: card.VISIT_COLORS.ton, match: card.GOLD })}`
    );
    this.board.append(this.sheet);
    this.names = {};
    // The clip that waits until nobody is in the middle of a visit.
    this.clip = null;
    this.stage = new Stage({
      board: this.board,
      main: time.parts.main,
      id: time.board,
      fills: () => time.fills,
      types: () => !time.parts.pad.hidden,
      play: (sound, options) => this.play(sound, options),
      complain: (error) => console.warn("HomeDarts: a big moment didn't play", error),
    });
    // What the user wants less of gets its light form, whoever has one.
    const ruled = (source) => (fact, light) => source(fact, light || time.rule(fact) === "light");
    this.stage.sources = [
      (fact, light) => this.filmFor(fact, light),
      (fact, light) => this.time.source?.celebrate(fact, light),
      ...(time.only ? [(fact) => words(fact, { names: this.names, t: this.t })] : []),
      (fact, light) => (fact.type === "highlight" && !light ? this.replayOf(fact) : undefined),
    ].map(ruled);
    this.tension = new Tension(this.board, {
      play: (sound, options) => this.play(sound, options),
      context: () => (this.sounds.ready ? card.callerAudio.context : null),
    });
    this.panel = new Panel(this, card);
    this.buttons();
    this.changed = () => this.shown();
    this.here();
    this.shown();
  }

  // The card is on the page, and hears what is known of the films.
  here() {
    this.films.watchers.add(this.changed);
  }

  t = (key) => this.time.t(key);

  get hass() {
    return this.time.hass;
  }

  get admin() {
    return this.hass.user?.is_admin === true;
  }

  // Whether only the light form will do: without films, whatever the reason.
  get light() {
    return this.time.level !== "full" || calm() || sparing();
  }

  // Whether this device is too slow for what draws by itself. A film costs it much less.
  get slow() {
    return this.stage.slow;
  }

  filmFor(fact, light) {
    if (light || this.light) return undefined;
    const found = this.films.find(fact, this.names);
    return found ? film(this.films.source(found, unknown(found))) : undefined;
  }

  play(sound, options) {
    if (!this.time.sounds) return { ended: true, stop() {}, volume() {}, heard: Promise.resolve(null) };
    return this.sounds.play(sound, { ...options, board: this.time.board, owner: this, lost: () => this.time.lost });
  }

  replayOf(fact) {
    return replay(fact, { t: this.t, fill: this.card.fill, read: async (address) => (await this.films.read(address)).arrayBuffer() });
  }

  // A clip of a highlight is recorded: it waits until nobody aims. Where nobody knows its board, as
  // with a camera of the room and several of them, the players tell.
  replay({ id, device_id: board, player, points, checkout, label, url }) {
    const { names } = this.time;
    const seats = Object.keys(names);
    const seat = seats.find((one) => this.card.nameKey(names[one]) === this.card.nameKey(player));
    if (board ? board !== this.time.board : player && seats.length && !seat) return;
    const fact = { id, type: "highlight", seat: seat ? Number(seat) : null, player, points, checkout, label, film: url };
    this.clip = { fact, until: Date.now() + WAITS };
    this.again();
  }

  again() {
    const { clip } = this;
    if (!clip || !this.time.rests) return;
    this.clip = null;
    if (this.light || Date.now() > clip.until || this.time.rule(clip.fact) === "off") return;
    this.stage.follow({ facts: [clip.fact], clear: false });
    if (this.stage.playing) this.hint?.remove();
  }

  // What happened: see Stage.follow. `stakes` is what the next dart can win.
  follow({ facts, clear, names, stakes, otherwise }) {
    this.names = names;
    this.tension.set(this.time.tense ? stakes : null, clear || facts.length > 0);
    // Nobody looks for a film while darts fly.
    if (clear) this.panel.yield();
    const { playing } = this.stage;
    const wanted = facts.filter((fact) => this.time.rule(fact) !== "off");
    const plays = this.stage.follow({ facts: wanted, clear, otherwise });
    // What goes on hears of the takeout, and of everything else that doesn't end it.
    if (playing && playing === this.stage.playing) this.stage.tell();
    if (this.stage.playing) this.hint?.remove();
    // Whatever just happened comes first, also where it is a glow of the card.
    if (!facts.length) this.again();
    return plays;
  }

  // The films of the page, once the integration has listed them.
  keep() {
    if (!this.light && !this.films.all.some(unknown)) this.films.keep();
  }

  refresh() {
    return this.time.ask(true);
  }

  // The buttons in the header: the films, and the sound where the caller has no button for it.
  buttons() {
    const { actions, fullscreen } = this.time.parts;
    this.button = iconButton("mdi:filmstrip", this.t("films"));
    this.button.addEventListener("click", () => this.panel.open());
    this.sound = iconButton("mdi:volume-off", this.t("show_sound"));
    this.sound.addEventListener("click", () => {
      this.card.switchSound(!this.card.callerAudio.unlocked);
      this.shown();
    });
    for (const button of [this.sound, this.button]) actions.insertBefore(button, fullscreen);
    if (!this.time.only) return;
    this.hint = document.createElement("p");
    this.hint.className = "show-hint";
    this.hint.textContent = this.t("show_only_hint");
    this.board.append(this.hint);
  }

  // What is known of the films changed, or the sound.
  shown() {
    const { films, time } = this;
    const some = films.all.length + films.problems.length > 0;
    // Without a film yet, an administrator finds it on the new game screen.
    this.button.classList.toggle("first", !some && !time.preview);
    this.button.hidden = !time.taps || time.level !== "full" || !(some || this.admin);
    this.button.classList.toggle("wrong", films.problems.length > 0);
    // A skin with moments may have a sound or a film for each of them.
    const heard = time.sounds && (time.only || time.tense || time.source || films.all.some((one) => !one.picture));
    const on = this.card.callerAudio.unlocked;
    this.sound.hidden = !time.taps || time.preview || time.caller || !heard;
    this.sound.setAttribute("aria-pressed", String(on));
    this.sound.firstElementChild.setAttribute("icon", on ? "mdi:volume-high" : "mdi:volume-off");
    this.panel.draw();
  }

  // A tap in the panel plays a film as its moment would, over the list.
  try(one) {
    this.stage.clear("tap");
    tries += 1;
    this.panel.say("");
    this.stage.start({
      fact: { id: tries, type: "try" },
      answer: film(this.films.source(one, unknown(one))),
      above: true,
      otherwise: async (error) => this.panel.say((await this.films.failed(one, error)) ? "" : this.t("film_late")),
    });
  }

  // The card leaves the page, or is built anew.
  leave() {
    this.tension.set(null);
    this.stage.leave();
    this.panel.close();
    // The films stay for the whole page, and would hold every card that ever was on it.
    this.films.watchers.delete(this.changed);
  }

  off() {
    this.leave();
    for (const part of [this.sheet, this.button, this.sound, this.hint]) part?.remove();
  }
}
