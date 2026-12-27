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

// An iPhone and Firefox don't say what network it is. Where the page came by another address than
// one of the home network, they get a film with its moment, and none ahead of time.
const unknown = ({ url }) => window.navigator.connection === undefined && !atHome(url);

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

// The best that a visit, or the leg that it won, has set.
const bestOf = ({ visit }, facts) => facts.find((fact) => fact.type === "personal_best" && fact.visit === visit);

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
    // Whether a trick has shown already, and what the skin answered for the visit of one.
    this.surprised = false;
    this.asked = null;
    this.stage = new Stage({
      board: this.board,
      main: time.parts.main,
      id: time.board,
      fills: () => time.fills,
      types: () => !time.parts.pad.hidden,
      alone: () => time.only,
      // A speaker takes the sound of a moment from here, and the picture waits for it.
      ahead: (heard, key) => (time.sounds ? (time.speaker?.show(heard, `${time.board} ${key}`) ?? null) : null),
      play: (sound, options) => {
        if (time.sounds) time.sound();
        return this.play(sound, options);
      },
      complain: (error) => console.warn("HomeDarts: a big moment didn't play", error),
    });
    // What the user wants less of gets its light form, whoever has one.
    const ruled = (source) => (fact, light, facts) => source(fact, light || time.rule(fact) === "light", facts);
    this.stage.sources = [
      (fact, light, facts) => this.filmFor(fact, light, facts),
      (fact, light, facts) => this.skinned(fact, light, facts),
      (fact, light, facts) => this.stickerFor(fact, light, facts),
      ...(time.only ? [(fact) => words(fact, { names: this.names, t: this.t, greatOf: card.greatOf, worthText: card.worthText })] : []),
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
    return this.time.plain;
  }

  // Whether this device is too slow for what draws by itself. A film costs it much less.
  get slow() {
    return this.stage.slow;
  }

  // A film for a personal best plays for the leg that set it, where that has none of its own.
  filmFor(fact, light, facts = []) {
    if (light || this.light) return undefined;
    const best = fact.type === "leg_won" && bestOf(fact, facts);
    const found = this.films.find(fact, this.names) ?? (best ? this.films.find(best, this.names) : null);
    return found ? film(this.films.source(found, unknown(found))) : undefined;
  }

  // What the skin has for a fact. It is asked once, also where the picture of a trick had to know.
  // A visit that set a best is one moment with it: the skin hears of the visit first.
  skinned(fact, light, facts = []) {
    const { asked } = this;
    this.asked = null;
    if (asked?.fact === fact) return asked.answer;
    if (fact.type !== "personal_best") return this.time.source?.celebrate(fact, light);
    const visit = facts.find(({ type, visit: number }) => type === "visit" && number === fact.visit);
    const answer = visit && this.skinned(visit, light);
    if (answer !== undefined) return answer;
    const own = this.time.source?.celebrate(fact, light);
    return own && { ...own, best: true };
  }

  // Whether what plays now tells of the best.
  toldBest() {
    return this.stage.playing?.best === true;
  }

  // Whether the user has a film for the points of a visit, such as 26.mp4, or the skin a moment:
  // it comes before the picture of a trick.
  taken(facts) {
    const visit = facts.find(({ type }) => type === "visit");
    if (!visit || this.filmFor(visit, false, facts)) return Boolean(visit);
    const answer = this.skinned(visit, this.time.rule(visit) === "light");
    this.asked = { fact: visit, answer };
    return Boolean(answer);
  }

  // The picture of the card for a trick.
  stickerFor(fact, light, facts) {
    const { stickers } = this.time;
    if (fact.type !== "trick" || !stickers || this.taken(facts)) return undefined;
    // The second and the third of an evening can have a title of their own.
    const name = `trick_${fact.trick}`;
    const keys = [`${name}_${Math.min(fact.times_all ?? 1, 3)}`, name, "trick_surprise"];
    const title = this.t(keys.find((key) => this.t(key) !== key));
    this.surprised = true;
    this.shown();
    // The beds of the visit, for a picture that shows where the darts went.
    const { beds } = facts.find(({ type }) => type === "visit") ?? fact;
    return stickers.sticker({ ...fact, beds }, title, {
      styles: this.card.styles,
      context: () => (this.sounds.ready && this.time.sounds ? this.card.callerAudio.context : null),
      wears: this.time.dartOf(fact.seat),
      still: this.stage.slow || this.time.calm,
      // Who wants no big moments gets a small picture, and nothing goes dark over a video.
      small: light,
      dims: !this.time.overlay,
      goesOn: () => this.time.goesOn(fact),
      kept: () => this.kept(),
    });
  }

  // What a sticker leaves free at last, the strictest list first: the heading with its buttons, the
  // large numbers with the way to finish them, the chalkboard and the scorecard; at least the
  // scores of them. Nobody knows them in a skin. The middle cuts off a scorecard that is too long.
  kept() {
    const { bottom: end } = this.time.parts.main.getBoundingClientRect();
    const seen = ({ left, right, top, bottom }) => ({ left, right, top, bottom: Math.min(bottom, end) });
    const found = (parts) => [...this.board.querySelectorAll(parts)].map((part) => seen(part.getBoundingClientRect()));
    const numbers = found(".main :is(.big, .route, .cricket, .scorecard)");
    return numbers.length ? [[...found("header"), ...numbers], numbers, found(".main :is(.big, .cricket .total, .scorecard .total)")] : [];
  }

  play(sound, options) {
    // Whoever switched the caller off for everybody means every sound.
    if (!this.time.sounds || this.time.speaker?.told.muted) return { ended: true, stop() {}, volume() {}, heard: Promise.resolve(null) };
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
    // Over the next player, a best is no moment: the card has a small line for it.
    const late = (fact) => fact.type === "personal_best" && this.time.tooLate(fact);
    const wanted = facts.filter((fact) => this.time.rule(fact) !== "off" && !late(fact));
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
    // A skin with moments may have a sound or a film for each of them, and a trick has its tune: the
    // button comes with the first one.
    const heard = time.sounds && (time.only || time.tense || time.source || this.surprised || films.all.some((one) => !one.picture));
    time.wantsSound(Boolean(heard));
    const on = this.card.callerAudio.unlocked;
    this.sound.hidden = !time.taps || time.preview || time.caller || !heard;
    if (on) this.sounds.awake();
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
    this.sounds.release(this);
    this.panel.close();
    // The films stay for the whole page, and would hold every card that ever was on it.
    this.films.watchers.delete(this.changed);
  }

  off() {
    this.leave();
    for (const part of [this.sheet, this.button, this.sound, this.hint]) part?.remove();
  }
}
