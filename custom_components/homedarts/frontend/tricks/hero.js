/*
 * The hero of a scene: the dart of the player who threw, as the player dressed it (darts.py),
 * and as the evening left it. The stickers draw it, and so does the editor of the darts.
 */

import { at, box, circle, CREAM, dart, face, GOLD, GREY, INK, line, oval, path, PLAIN, RED, star, swing, WHITE } from "./parts.js";

const BLUISH = "#3a86ff";
const DARK_MOUTH = "#7a1f2b";
const heroEye = (x, look = 1, size = 5) =>
  at(x, 0, `<g class="blinks">${oval(0, 0, size, size * 1.2, WHITE, 'stroke-width="2.5"')}${circle(look, 1.4, size * 0.5, INK, PLAIN)}${circle(look + 1, 0, 0.9, WHITE, PLAIN)}</g>`);
const TWO_EYES = heroEye(-6) + heroEye(6);

// The faces, 0, 0 between the eyes; the barrel is 30 wide.
export const HERO_FACES = {
  happy: TWO_EYES + line("M-5 9Q0 16 5 9", INK, 3),
  cool: path("M-14 -4H14V0Q14 6 8 6Q3 6 2 0H-2Q-3 6 -8 6Q-14 6 -14 0Z", INK, 'stroke-width="2"') + line("M-10 -1L-7 3M5 -1L8 3", "#8fa3c8", 2) + line("M-3 12Q3 14 7 9", INK, 3),
  cheeky: heroEye(-6) + line("M2 0Q6 -5 11 0", INK, 3) + path("M-6 8H7Q6 15 0 15T-6 8Z", DARK_MOUTH, 'stroke-width="2.5"') + path("M-1 12Q3 10 5 13Q7 20 2 20Q-2 19 -1 12Z", "#ff8fc0", 'stroke-width="2.5"'),
  starry: star(-7, 0, 7.5) + star(7, 0, 7.5) + path("M-6 9H6Q5 16 0 16T-6 9Z", WHITE, 'stroke-width="2.5"'),
  grumpy: heroEye(-6, 1.5) + heroEye(6, -1.5) + line("M-13 -9L-2 -5M13 -9L2 -5", INK, 4) + line("M-6 13Q0 8 6 13", INK, 3),
  moustache: TWO_EYES + path("M0 9C-4 5 -11 6 -13 12Q-6 15 0 11Q6 15 13 12C11 6 4 5 0 9Z", "#6b4226", 'stroke-width="2"'),
  amazed: heroEye(-7, 0, 6) + heroEye(7, 0, 6) + oval(0, 12, 3.6, 4.8, DARK_MOUTH, 'stroke-width="2.5"'),
  cyclops: heroEye(0, 1, 9) + line("M-6 15Q0 20 6 15", INK, 3),
  robot: box(-12, -5, 24, 10, 4, "#28324a", 'stroke-width="2.5"') + circle(-5, 0, 2.6, "#5fe3ff", PLAIN) + circle(5, 0, 2.6, "#5fe3ff", PLAIN) + line("M-6 12H6M-2 9.5V14.5M2 9.5V14.5", INK, 2),
};

// The hats, 0, 0 at the top of the barrel, which is 16 wide there.
export const HERO_HATS = {
  none: "",
  cap: path("M-14 4Q-15 -12 0 -13T14 4Z", BLUISH) + path("M8 4Q26 1 29 7Q18 10 6 7Z", BLUISH) + circle(0, -13, 2.5, WHITE, 'stroke-width="2.5"'),
  wool: path("M-15 0Q-14 -20 0 -20T15 0Z", "#2a9d5b") + box(-17, -3, 34, 9, 4, CREAM) + circle(0, -23, 6, CREAM) + line("M-9 -10L-4 -6M0 -12L4 -8M8 -11L11 -7", CREAM, 2.5),
  crown: path("M-15 4V-15L-7 -6L0 -18L7 -6L15 -15V4Z", GOLD) + circle(0, -2, 2.6, RED, 'stroke-width="2"') + circle(-9, -1, 2, BLUISH, 'stroke-width="2"') + circle(9, -1, 2, BLUISH, 'stroke-width="2"'),
  cowboy: path("M-12 1Q-13 -16 -5 -15Q0 -11 5 -15Q13 -16 12 1Z", "#a9683c") + line("M-11 -3H11", RED, 4) + path("M-29 -4Q-18 7 0 5T29 -4Q22 11 0 11T-29 -4Z", "#a9683c"),
  propeller: path("M-14 4Q-14 -11 0 -11T14 4Z", RED) + path("M-5 4Q-6 -11 0 -11T5 4Z", GOLD) + line("M0 -11V-18", INK, 3) + at(0, -19, `<g class="spins">${path("M0 0Q-9 -6 -19 -1Q-10 4 0 0ZM0 0Q9 6 19 1Q10 -4 0 0Z", "#9bdcff", 'stroke-width="2.5"')}</g>`),
  chef: path("M-13 4V-6Q-24 -10 -16 -20Q-8 -28 0 -22Q8 -28 16 -20Q24 -10 13 -6V4Z", WHITE) + line("M-12 -2H12", GREY, 2.5),
  viking: path("M-14 -2Q-27 -4 -25 -20Q-19 -11 -10 -11ZM14 -2Q27 -4 25 -20Q19 -11 10 -11Z", CREAM) + path("M-15 4Q-15 -15 0 -15T15 4Z", "#9aa7ba") + line("M0 -15V4M-14 -1H14", INK, 2.5),
  antenna: line("M0 0V-16", INK, 3) + circle(0, -19, 5, RED, 'stroke-width="2.5"'),
};

// What the evening does to it, and what it has earned.
const CAPE = path("M-13 -58Q-46 -30 -38 -4Q-24 -12 -14 -4Q-6 -12 0 -4Q8 -12 16 -4Q26 -12 38 -4Q46 -30 13 -58Z", "#c1121f");
const CLASP = line("M-14 -62Q0 -52 14 -62", "#c1121f", 6) + star(0, -57, 5);
const FLAME = "M0 14C-13 14 -14 -1 -6 -9Q-6 -2 -1 -3Q-5 -14 5 -22Q4 -12 10 -6C16 3 12 14 0 14Z";
const flameAt = (x, y, size, after) =>
  at(x, y, swing(path(FLAME, "#ff8a3d", 'stroke-width="3"') + at(0, 6, path(FLAME, GOLD, PLAIN), 0, 0.5), { s: 0.85, y: -3, takes: 0.45, after }), 0, size);
const FLAMES = flameAt(-23, -34, 1.05, 0) + flameAt(23, -34, 1.05, 0.15) + flameAt(-15, -8, 0.8, 0.1) + flameAt(15, -8, 0.8, 0.25);
const PLASTER = at(9, -34, box(-10, -4, 20, 8, 4, "#f0b27a", 'stroke-width="2.5"') + box(-3.5, -4, 7, 8, 0, "#ffd9b0", PLAIN), -35);
const ASLEEP = line("M-11 1Q-6 6 -2 1M2 1Q6 6 11 1", INK, 3) + oval(0, 12, 2.6, 3.2, DARK_MOUTH, 'stroke-width="2.5"');
const SNORES = [["z", 24, -58, 15], ["Z", 34, -74, 20]]
  .map(([letter, x, y, size]) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="800" fill="#9bdcff" stroke="none">${letter}</text>`)
  .join("");

export const HERO_CSS = `
  .spins { animation: spins .8s steps(2) infinite; }
  @keyframes spins { 50% { transform: scaleX(.35); } }
`;

// Where a scene needs eyes of its own, they are the joke: closed, or seeing stars.
const TELLING = ["shut", "dizzy"];
const COLOR = /^#[0-9a-f]{6}$/i;

// The dart as somebody wears it, in a scene that says how it holds its arms, and perhaps what it
// has on its head. Only a color as #rrggbb gets in, as it ends up in the picture.
export function hero(worn, color = RED, { hat, arms = "", ...looks } = {}) {
  const now = worn.now ?? [];
  const cape = (worn.earned ?? []).includes("cape");
  const sleepy = now.includes("sleepy");
  const mine = sleepy ? ASLEEP : (HERO_FACES[worn.face] ?? HERO_FACES.happy);
  const features = TELLING.includes(looks.eyes) ? face({ size: 4.6, ...looks }) : mine;
  return (
    (cape ? CAPE : "") + (now.includes("hot") ? FLAMES : "") +
    dart(COLOR.test(worn.color) ? worn.color : color, { arms, features, hat: hat ?? HERO_HATS[worn.hat] ?? "" }) +
    (cape ? CLASP : "") + (now.includes("plaster") ? PLASTER : "") + (sleepy ? SNORES : "")
  );
}
export const heroOf = (worn) => (color, looks) => (worn ? hero(worn, color, looks) : dart(color, looks));
