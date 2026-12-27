/*
 * The big moments of a skin: turns what its moment() answers into something that the stage of
 * the card plays (show/stage.js), which ends it and takes away everything that it brought.
 */

import { livingHelpers, SILENT } from "./helpers.js";
import { Html, render } from "./html.js";
import { pictureKind } from "./picture.js";

// How long a moment that lives may take where it doesn't say it, in milliseconds.
const LIVING = 8000;
const PLACES = ["scene", "card", "screen"];

// Whoever asks for less motion gets the picture without its way there.
export const CALM_CSS = `
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      transition-duration: 0s !important; animation-duration: 0s !important; animation-iteration-count: 1 !important;
    }
  }
`;
const MOMENT_CSS = `
  .room {
    all: initial; container-type: size; font: 400 16px/1.25 system-ui, sans-serif; color: var(--ad-text);
    print-color-adjust: exact; -webkit-print-color-adjust: exact;
  }
  ${CALM_CSS}
`;

// The place of each moment that lives, which a film of ui.film() needs whole.
const places = new WeakMap();

const known = (answer) => {
  if (answer instanceof Html) return { html: answer };
  if (answer?.html instanceof Html || typeof answer?.mount === "function") return answer;
  throw new TypeError("moment() has to answer ui.html`…`, { html }, { mount(root, state, ui) }, null or undefined");
};

// `answer` is what moment() gave for an event. `about` holds what is asked of the look: the
// state, ui, `styles(more)` of the skin, `guarded` for what the skin runs, `sound(name)` for the data of one of
// its sounds, `change(size)` for what changed since, or that only the size did, and `complain(error)`.
export function momentOf(answer, about) {
  if (answer === null || answer === undefined) return answer;
  const { html, over, ms, sound, best, heard } = known(answer);
  return {
    // What is heard from its beginning, which a speaker of Home Assistant may take.
    heard: heard ?? (sound ? about.sound(sound) : null),
    over: PLACES.includes(over) ? over : "card",
    ms: ms ?? (html ? undefined : LIVING),
    best: best === true,
    complain: about.complain,
    mount(place) {
      const sheet = document.createElement("style");
      sheet.textContent = about.styles(MOMENT_CSS);
      place.root.prepend(sheet);
      place.room.className = "room";
      about.dressed(place.root);
      const play = (name, options) => {
        const data = about.sound(name);
        return data ? place.play(data, options) : SILENT;
      };
      if (sound) play(sound);
      if (html) {
        render(place.room, html);
        return {};
      }
      return live(answer, { ...about, place, play });
    },
  };
}

// What a moment that lives gets, and what the stage gets of it. A fault in one of its frames ends it.
function live(living, { state, ui, guarded, change, place, play }) {
  let broken;
  const fault = new Promise((_, failed) => (broken = failed));
  let marked = false;
  const run = (action) => {
    try {
      // Only the first frame has the mark: sixty times a second is too often.
      if (marked) return action();
      marked = true;
      return guarded(action);
    } catch (error) {
      broken(error);
      return false;
    }
  };
  const own = livingHelpers(ui, place.room, place.signal, run, { play, pace: place.pace });
  places.set(own, place);
  const made = guarded(() => living.mount(place.room, state, own)) ?? {};
  const update = (size = false) => {
    const { now, what } = change(size);
    if (typeof made.update === "function") guarded(() => made.update(now, what, own));
  };
  // Its room is another one than that of the scene, so its size changes at another time.
  let { width, height } = own.room;
  const resized = new window.ResizeObserver(() => {
    const { room } = own;
    if (room.width === width && room.height === height) return;
    ({ width, height } = room);
    run(() => update(true));
  });
  resized.observe(place.room);
  return {
    done: Promise.race([fault, made.done ?? new Promise(() => {})]),
    update,
    destroy() {
      resized.disconnect();
      made.destroy?.();
    },
  };
}

// ui.film(): a film as the answer of a moment. `film` is that of the show, `file(name)` and
// `kept(name)` the addresses of a file, the second one only once it is in memory.
export function filmOf(film, { file, kept, read, sound: named }) {
  return (name, { sound, ...options } = {}) => {
    const picture = ["picture", "gif"].includes(pictureKind(name));
    const own = picture || sound === false ? null : () => read(name);
    const made = film({
      ...options,
      addresses: [kept(name), file(name)].filter(Boolean),
      picture,
      sound: typeof sound === "string" ? named(sound) : own,
    });
    return {
      over: made.over,
      ms: made.ms,
      heard: made.heard,
      mount(root, state, ui) {
        const place = places.get(ui);
        if (!place) throw new Error("ui.film() is an answer of moment(), and nothing for a scene");
        return made.mount({ ...place, room: root });
      },
    };
  };
}
