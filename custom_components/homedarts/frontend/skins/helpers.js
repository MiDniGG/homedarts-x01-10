/*
 * The helpers that a skin gets as `ui`: the card's own words, numbers and beds, and what a
 * living scene needs to draw by itself.
 */

import { escapeText, render, templates } from "./html.js";
import { frozen } from "./state.js";

// The texts of the card that a skin can count on. The card has more, which can change.
export const TEXTS =
  `bot score_player score_legs score_sets score_turn score_draw winner out bust bust_short game_shot no_checkout status_takeout
  leg_darts average playoff cricket_points cricket_mpr golf_hole baseball_inning drill_round drill_visit drill_points
  drill_hits drill_checked drill_best drill_part next_player`.split(/\s+/);
// The targets that read other than their beds.
const TARGET_TEXTS = {
  any_double: "any_double",
  any_treble: "any_treble",
  any_bull: "bull_target",
  BULL: "bullseye_target",
  three_in_a_bed: "wild_bed",
};
// A page that nobody saw for a while must not throw a moving thing across the room.
const LONGEST_STEP = 100;

// `about()` is what the card says now: { hass, scheme, motion, effects, alone }; `file` gives the
// address of a file of the skin, `load` one that is in memory, `film` a film as a moment, and
// `hint` tells its author what is no error and yet not meant.
export function helpers(card, { about, settings, file, load, film, hint }) {
  const { html, raw } = templates(hint);
  const text = (key) => card.translate(about().hass, key);
  const dash = (value, make) => (value === null || value === undefined ? "–" : make());
  return frozen({
    html,
    raw,
    escape: escapeText,
    file,
    load,
    film,
    t(key, values = {}) {
      if (!TEXTS.includes(key) && !key.startsWith("trick_")) hint(`ui.t("${key}") is none of the texts that stay, see homedarts-skin.d.ts`);
      // A trick without a title for the second or the third time has the first one, and a trick that
      // this card doesn't know is a surprise.
      const keys = key.startsWith("trick_") ? [key, key.replace(/_\d$/, ""), "trick_surprise"] : [key];
      return card.fill(text(keys.find((one) => text(one) !== one) ?? key), values);
    },
    bed: (bed) => dash(bed, () => card.hitLabel(about().hass, bed)),
    target: (target) =>
      dash(target, () => (target in TARGET_TEXTS ? text(TARGET_TEXTS[target]) : card.hitLabel(about().hass, target))),
    number: (value, digits = 0) => card.formatNumber(about().hass, value, digits),
    percent: (value, digits = 0) => card.formatPercent(about().hass, value, digits),
    get language() {
      return card.language(about().hass);
    },
    get scheme() {
      return about().scheme;
    },
    get motion() {
      return about().motion;
    },
    get effects() {
      return about().effects;
    },
    get alone() {
      return about().alone;
    },
    settings,
  });
}

// The same helpers with other words of the card, such as a show that has to be light this time.
export function helpersWith(ui, words) {
  const own = Object.getOwnPropertyDescriptors(words);
  return Object.freeze(Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(ui), ...own }));
}

// What stands for a sound that there is not, or that comes after its scene or its moment.
export const SILENT = Object.freeze({ ended: true, stop() {}, volume() {} });

// The clocks of a scene or a moment: they end with it, and stand still while nobody sees the page.
function clocksOf(signal, run) {
  const clocks = new Set();
  const start = (clock) => {
    clock.since = Date.now();
    clock.timer = setTimeout(() => {
      clocks.delete(clock);
      run(clock.callback);
    }, clock.left);
  };
  const halt = (clock) => {
    if (clock.timer === null) return;
    clearTimeout(clock.timer);
    clock.timer = null;
    clock.left = Math.max(0, clock.left - (Date.now() - clock.since));
  };
  const seen = () => {
    for (const clock of clocks) {
      halt(clock);
      if (!document.hidden) start(clock);
    }
  };
  const stop = (clock) => {
    halt(clock);
    clocks.delete(clock);
  };
  document.addEventListener("visibilitychange", seen);
  signal.addEventListener("abort", () => {
    document.removeEventListener("visibilitychange", seen);
    for (const clock of [...clocks]) stop(clock);
  });
  return (milliseconds, callback) => {
    const clock = { callback, left: milliseconds, since: 0, timer: null };
    if (!signal.aborted) {
      clocks.add(clock);
      if (!document.hidden) start(clock);
    }
    return { stop: () => stop(clock) };
  };
}

// The same with what only a living scene or a moment has, which lives in `root`. `run` calls what
// it asked for, and takes it off the page where that fails; `play` is for its sounds, and `pace`
// hears how long each picture took. Only a `scene` has flush(), which brings what is new before it
// draws, and only a scene rests while it is scrolled away, as a moment is over soon: `scene.away` says
// so, and `scene.once()` asks for one picture all the same, so that it is right when it is back.
export function livingHelpers(ui, root, signal, run, { play, pace = () => {}, scene = null }) {
  const loops = new Map();
  let asked = null;
  let before = null;
  let once = false;
  const step = (time) => {
    asked = null;
    once = false;
    scene?.flush();
    if (signal.aborted) return;
    if (before !== null) pace(time - before);
    before = time;
    for (const [callback, last] of [...loops]) {
      loops.set(callback, time);
      if (run(() => callback(time, Math.min(LONGEST_STEP, last === null ? 0 : time - last))) === false) {
        loops.delete(callback);
      }
      if (signal.aborted) return;
    }
    ask();
  };
  const ask = () => {
    if (!loops.size || (scene?.away && !once)) before = null;
    else if (asked === null) asked = window.requestAnimationFrame(step);
  };
  if (scene) {
    scene.once = () => {
      once = true;
      ask();
    };
  }
  if (scene && window.IntersectionObserver) {
    const eye = new window.IntersectionObserver((seen) => {
      scene.away = !seen[seen.length - 1].isIntersecting;
      ask();
    });
    eye.observe(root);
    signal.addEventListener("abort", () => eye.disconnect());
  }
  signal.addEventListener("abort", () => {
    loops.clear();
    window.cancelAnimationFrame(asked);
  });
  const frame = (callback) => {
    if (signal.aborted || loops.has(callback)) return;
    loops.set(callback, null);
    ask();
  };
  // Every helper stays its own property, so that a skin can hand them on with `{ ...ui }`.
  return helpersWith(ui, {
    after: clocksOf(signal, run),
    frame,
    play: (name, options) => (signal.aborted ? SILENT : play(name, options)),
    render,
    get room() {
      return { width: root.clientWidth, height: root.clientHeight };
    },
    signal,
  });
}
