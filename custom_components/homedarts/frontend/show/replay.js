/*
 * The replay: the clip that a camera made of a highlight, such as a 180, once more on the
 * scoreboard. It is a film like any other, with a word in its corner, as nobody should take it
 * for what happens at the board right now.
 */

import { film } from "./film.js";

// So long a clip waits for a break in the game. Later, nobody knows any more what it shows.
export const WAITS = 60000;

const REPLAY_CSS = `
  .replay {
    position: absolute; left: max(3%, env(safe-area-inset-left)); bottom: max(4%, env(safe-area-inset-bottom)); display: flex; align-items: center; gap: .5em;
    padding: .3em .7em; border-radius: .35em; background: rgba(0,0,0,.72); color: #fff; font: 700 clamp(14px, 3.4vmin, 44px)/1.3 system-ui, sans-serif;
  }
  .replay::before { content: ""; width: .6em; height: .6em; border-radius: 50%; background: #ff453a; animation: replay 1.6s ease-in-out infinite; }
  .replay small { font-size: .8em; font-weight: 600; opacity: .85; }
  @keyframes replay { 50% { opacity: .25; } }
  @media (prefers-reduced-motion: reduce) { .replay::before { animation: none; } }
`;

// What the clip shows: the player, and the points of the visit, the finish or another word for it.
function shownIn({ player, points, checkout, label }, { t, fill }) {
  return [player, checkout ? fill(t("film_checkout"), { points: checkout }) : (points ?? label)].filter((part) => part !== null && part !== "").join(" · ");
}

// `read(address)` brings the data of a file, for the sound of the clip.
export function replay(fact, { read, ...said }) {
  const made = film({ addresses: [fact.film], sound: () => read(fact.film) });
  return {
    ...made,
    mount(place) {
      const live = made.mount(place);
      const sheet = document.createElement("style");
      sheet.textContent = REPLAY_CSS;
      const badge = document.createElement("div");
      badge.className = "replay";
      const about = document.createElement("small");
      about.textContent = shownIn(fact, said);
      badge.append(said.t("replay_badge"), about);
      place.root.append(sheet, badge);
      return live;
    },
  };
}
