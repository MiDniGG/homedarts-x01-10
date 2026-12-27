/*
 * The sticker of a trick: a badge in the color of its mood, the scene of the trick on it and
 * a ribbon with its title. It bursts into the middle of the card, large and over everything,
 * flies into the free gap between the scores, and is gone before three seconds are over.
 */

import { at, BLUE, box, circle, come, CREAM, GOLD, GREEN, INK, line, MOVES_CSS, path, PINK, PLAIN, RED, star, swing, text, times, WHITE } from "./parts.js";
import { heroOf, HERO_CSS } from "./hero.js";
import { CHEERS } from "./cheers.js";
import { FAILS } from "./fails.js";
import { OWN } from "./own.js";
import { middleFor, placeFor } from "./place.js";
import { tune } from "./tune.js";

export const PICTURES = { ...CHEERS, ...FAILS, ...OWN };

// The badge and its rays by the mood; whoever teases does it in a quiet color.
const MOODS = {
  cheer: ["#ff9f1c", "#ffd166"],
  funny: ["#12a5a5", "#7fe0d3"],
  fail: ["#6c63c7", "#a9a4ea"],
  gold: ["#d99a00", "#ffe27a"],
};
// How long it stays, and when it leaves the middle for the gap, in milliseconds.
const STAYS = 2700;
const LARGE = 1600;
const FLIES = 350;
// The gags that grow with the evening: what counts for each, see their scenes.
const GROWS = { breakfast: "times_all", three_misses: "times_all", sandwich: "times_all", cheer_up: "times" };
// How wide a title may be, and how loud its tune is below the caller.
const WIDE = 268;
const VOLUME = 0.6;

export const STICKER_CSS = `
  ${MOVES_CSS}${HERO_CSS}
  .sticker { position: absolute; transform-origin: 0 0; will-change: transform; }
  .sticker.flies { animation: home ${FLIES}ms cubic-bezier(.5,0,.2,1) ${LARGE}ms forwards; }
  @keyframes home { to { transform: translate(var(--x), var(--y)) scale(var(--s)); } }
  .sticker.home { animation: none; }
  .dims { position: absolute; inset: 0; background: #070b14; opacity: .5; animation: dims ${LARGE + FLIES}ms both; }
  @keyframes dims { 0%, 100% { opacity: 0; } 10%, 82% { opacity: .5; } }
  .dims.home { opacity: 0; animation: none; transition: opacity ${FLIES}ms; }
  .sticker > svg { width: 100%; height: 100%; overflow: visible; font-family: system-ui, "Segoe UI", Roboto, sans-serif; font-weight: 900; }
  .sticker .jump { animation: jump .45s cubic-bezier(.3,1.5,.6,1) both; }
  .sticker .rays { animation: turn 24s linear infinite; }
  @keyframes jump { from { transform: scale(.2) rotate(-14deg); opacity: 0; } }
  .sticker .sweep { animation: sweep 1.5s ease-in-out .5s both; }
  @keyframes sweep { from { transform: translateX(-260px); } to { transform: translateX(260px); } }
  .still * { animation: none !important; }
  .still.sticker.flies { animation: home 1ms ${LARGE}ms forwards; }
  .still.dims { animation: gone 1ms ${LARGE}ms forwards; }
  @keyframes gone { to { opacity: 0; } }
  .still.home { animation: none; transition: none; }
  @media (prefers-reduced-motion: reduce) { .sticker * { animation: none !important; } }
`;

// Rays from the middle to the edge of the badge.
const rays = (color) =>
  `<g class="rays">${times(12, (index) => `<path d="M0 0L-13 -106H13Z" fill="${color}" ${PLAIN} transform="rotate(${index * 30})"/>`)}</g>`;

// What bursts out of the badge into its corners: confetti for a cheer, bubbles for a joke, and small
// puffs of a sigh. Each place is counted from the middle, and has a color or a size.
const CORNERS = [[-138, -84], [138, -88], [-150, -34], [152, -40], [-128, 52], [132, 50], [-116, -108], [112, -110], [-154, 14], [156, 10]];
const BITS = {
  cheer: (index) => (index % 3 ? box(-6, -4, 12, 8, 2, [RED, BLUE, GREEN, PINK, WHITE][index % 5], 'stroke-width="2.5"') : star(0, 0, 10)),
  funny: (index) => at(0, 0, circle(0, 0, 10, "#c9f5ee", 'stroke-width="3"') + circle(-3, -4, 2.6, WHITE, PLAIN), 0, 0.5 + (index % 4) * 0.25),
  fail: (index) => (index % 2 ? line("M-8 0q4 -7 8 0t8 0", "#cfcbff", 4) : circle(0, 0, 4 + (index % 3) * 2, "#cfcbff", 'stroke-width="2.5"')),
};
const bits = (mood) =>
  CORNERS.map(([x, y], index) => at(x, y, come(swing(BITS[mood](index), { y: index % 2 ? 7 : -7, r: 50, takes: 0.9 + (index % 3) * 0.2 }), { x: -x, y: -y, s: 0, r: 200, after: 0.12 + index * 0.02, takes: 0.55 }))).join("");

// The ribbon takes the title as large as it fits. A letter of this font is about 0.58 of its height wide.
function ribbon(title, golden) {
  const size = Math.min(29, WIDE / (0.58 * title.length));
  return (
    [-1, 1].map((side) => `<g transform="scale(${side} 1)">${path("M116 2H166L154 18L166 35H116Z", golden ? "#dc9a00" : "#ead9ae") + path("M116 35V20L142 23Z", golden ? "#8f5f00" : "#a98d55")}</g>`).join("") +
    path("M-142 -20Q0 -32 142 -20V22Q0 10 -142 22Z", golden ? GOLD : CREAM) +
    text(title, 0, (size * 0.36 - 5).toFixed(1), size.toFixed(1), INK, 'text-anchor="middle"')
  );
}

// How much larger than usual it bursts in, from 0 to 1: gold as large as the card, and a gag more
// with the second and with the third time of the evening.
const moreOf = (fact) => (fact.golden ? 1 : (Math.min(fact[GROWS[fact.trick]] ?? 1, 3) - 1) / 2);

// The size of the picture that a sticker is drawn in; the golden one has stars around it.
const sizeOf = ({ golden }) => [340, golden ? 296 : 270];

// `place` is where it lies on the card, and `flies` where it goes from there, see place.js; `wears` is
// the dart of the player who threw, see hero.js.
export function draw(fact, title, { still = false, place = { x: 0, y: 0, width: 340, height: 270 }, flies = null, wears } = {}) {
  const { trick, mood, golden } = fact;
  const [badge, ray] = MOODS[golden ? "gold" : mood] ?? MOODS.funny;
  const scene = (PICTURES[trick] ?? OWN.surprise)({ ...fact, hero: heroOf(wears) });
  const lies = Object.entries({
    ...{ left: place.x, top: place.y, width: place.width, height: place.height },
    ...(flies ? { "--x": flies.x - place.x, "--y": flies.y - place.y } : {}),
  }).map(([key, value]) => `${key}:${value.toFixed(1)}px`);
  if (flies) lies.push(`--s:${(flies.width / (place.width || 1)).toFixed(4)}`);
  const kind = MOODS[mood] && mood !== "gold" ? mood : "funny";
  return `<div class="sticker${still ? " still" : ""}${flies ? " flies" : ""}" style="${lies.join(";")}"><svg viewBox="0 0 ${sizeOf(fact).join(" ")}" stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
    <g transform="translate(170 ${golden ? 124 : 112})${golden ? " scale(1.1)" : ""}"><g class="jump">
      <circle r="104" fill="${badge}" ${PLAIN}/>${rays(ray)}${golden ? `<circle r="107" fill="none" stroke-width="17"/><circle r="107" fill="none" stroke="#ffe27a" stroke-width="9"/>` : '<circle r="106" fill="none" stroke="#fff" stroke-width="7"/>'}
      ${golden ? times(8, (index) => at(0, 0, at(0, -108, swing(star(0, 0, 17), { s: 0.6, r: 40, takes: 0.8, after: index * 0.1 })), index * 45 + 22)) : ""}
      ${bits(golden ? "cheer" : kind)}${scene}
      ${golden ? '<clipPath id="badge"><circle r="103"/></clipPath><g clip-path="url(#badge)"><path class="sweep" d="M-30 -120H10L-10 120H-50Z" fill="#fff8" stroke="none"/></g>' : ""}
      ${at(0, 110, ribbon(title, golden))}
    </g></g></svg></div>`;
}

// Sends the sticker from where it is, also out of its flight, to another place of the card.
function send(part, from, to, still) {
  const goes = `translate(${(to.x - from.x).toFixed(1)}px, ${(to.y - from.y).toFixed(1)}px) scale(${(to.width / from.width).toFixed(4)})`;
  const { transform: was } = window.getComputedStyle(part);
  part.classList.add("home");
  part.style.transform = goes;
  if (!still) part.animate?.([{ transform: was }, { transform: goes }], { duration: FLIES, easing: "cubic-bezier(.5,0,.2,1)" });
}
const apart = (one, other) => ["x", "y", "width"].some((key) => Math.abs(one[key] - other[key]) > 2);

// What the stage plays for a trick, see show/stage.js. `about` is what the show knows: `styles`
// for older browsers, `context()` of the audio of the page, whether the picture stands `still`,
// begins `small` and may dim the card (`dims`), `kept()`, the places that it leaves free at last,
// and `goesOn()`, whether somebody can throw already: then nothing may cover the scores, and it
// goes into the gap at once. `wears` as for draw().
export function sticker(fact, title, { styles, context, still, small = false, dims = true, kept, goesOn, wears }) {
  return {
    over: "card",
    ms: STAYS,
    beside: true,
    through: true,
    mount({ root, room, play }) {
      const sheet = document.createElement("style");
      sheet.textContent = styles(STICKER_CSS);
      root.append(sheet);
      const [width, height] = sizeOf(fact);
      const free = () => placeFor(room.getBoundingClientRect(), kept(), width / height);
      const begins = small || goesOn();
      let gap = free();
      const place = begins ? gap : middleFor(room.getBoundingClientRect(), width / height, moreOf(fact));
      const dark = begins || !dims ? "" : `<div class="dims${still ? " still" : ""}"></div>`;
      room.innerHTML = dark + draw(fact, title, { still, wears, place, flies: begins ? null : gap });
      const audio = context();
      if (audio) play(tune(audio, fact.golden ? "gold" : (MOODS[fact.mood] && fact.mood) || "funny"), { volume: VOLUME });
      const picture = room.lastElementChild;
      const began = Date.now();
      let over;
      const done = new Promise((end) => (over = end));
      return {
        done,
        // The next player is up, who needs the numbers: it leaves the middle at once, looks for
        // its gap again, as the scoreboard shows other things now, and goes where there is none.
        update() {
          if (!goesOn()) return;
          const next = free();
          if (!begins && !next.free) return over();
          const large = !begins && !picture.classList.contains("home") && Date.now() - began < LARGE;
          if (!large && !apart(gap, next)) return;
          gap = next;
          room.querySelector(".dims")?.classList.add("home");
          send(picture, place, next, still);
        },
      };
    },
  };
}
