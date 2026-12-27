/*
 * The pictures of the games on the new game screen: a small drawing for each, in the colors of
 * a dartboard, so that somebody who has never heard of Halve-It has an idea of it. A file of its
 * own, which a page loads with its first new game screen (game-pictures.js).
 *
 * Each is 48 by 48 and has to be read at the size of a thumbnail and from two metres: a few
 * large forms, no line thinner than 3, and a margin of 4. The forms have classes instead of
 * colors, which the card gives them (GAME_PICTURES_CSS): `ink` for what is drawn, `hit` and
 * `good` for the red and the green of the board, `gold` for a dart and for what it wins, `dim`
 * for what stays behind, and `ground` for what is cut out. With `line`, a form is a line.
 */

const round = (value) => Math.round(value * 10) / 10;
// A point of a board: its angle in degrees from the top, clockwise, and how far it is from the middle.
const at = (angle, far, [x, y]) => {
  const turn = (angle * Math.PI) / 180;
  return `${round(x + far * Math.sin(turn))} ${round(y - far * Math.cos(turn))}`;
};
const path = (kind, d) => `<path class="${kind}" d="${d}"/>`;
const line = (kind, d) => path(`line ${kind}`, d);
const disc = (kind, x, y, r) => `<circle class="${kind}" cx="${x}" cy="${y}" r="${r}"/>`;
const ring = (kind, x, y, r) => disc(`line ${kind}`, x, y, r);
const box = (kind, x, y, width, height, corner) =>
  `<rect class="${kind}" x="${x}" y="${y}" width="${width}" height="${height}" rx="${corner}"/>`;
const cross = (kind, x, y, r) => line(kind, `M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}`);

const MIDDLE = [24, 24];
// A bed of a board: between two angles, from one distance to another.
const bed = (from, to, near, far, middle = MIDDLE) =>
  `M${at(from, near, middle)}L${at(from, far, middle)}A${far} ${far} 0 0 1 ${at(to, far, middle)}` +
  `L${at(to, near, middle)}A${near} ${near} 0 0 0 ${at(from, near, middle)}z`;
// The 20 beds around the board, in the colors that `kind` says; those of one color are one form.
function beds(near, far, kind) {
  const forms = {};
  for (let place = 0; place < 20; place += 1) {
    const color = kind(place);
    forms[color] = (forms[color] ?? "") + bed(place * 18 - 8, place * 18 + 8, near, far);
  }
  return Object.entries(forms).map(([color, d]) => path(color, d)).join("");
}
const inTurn = (place) => (place % 2 ? "good" : "hit");
// Where a dart is in the board.
const dart = (x, y) => disc("gold", x, y, 4) + disc("ground", x, y, 1.4);
// One number of a board, large: its middle is below the picture.
const WEDGE = [24, 45];
const wedge = (kind, near, far) => path(kind, bed(-24, 24, near, far, WEDGE));

// X01: as much of the board as there is to throw off, and the 0 in the middle.
const x01 = (score) =>
  beds(14, 20, (place) => (place < Math.round(score / 50) ? inTurn(place) : "dim")) +
  `<ellipse class="line ink" cx="24" cy="24" rx="4.2" ry="6"/>`;

const PICTURES = {
  __proto__: null,
  101: x01(101),
  301: x01(301),
  501: x01(501),
  701: x01(701),
  901: x01(901),
  1001: x01(1001),
  // A number that is closed: three marks.
  cricket: ring("good", 24, 24, 17) + cross("ink", 24, 24, 8),
  cut_throat:
    ring("dim", 24, 24, 17) + path("ink", "M42 6C30 9 20 17 15.5 28.5L20.5 33C31 27 39 17 42 6z") + line("hit thick", "M15 33L8 40"),
  // The board of a coach.
  tactics: cross("hit", 13, 35, 5) + ring("good", 35, 13, 6) + line("gold", "M16 25C17 17 20 14 25 13") + cross("gold", 35, 36, 3),
  wild_mouse:
    disc("ink", 13, 15, 8.5) + disc("ink", 35, 15, 8.5) + disc("hit", 13, 15, 4) + disc("hit", 35, 15, 4) +
    path("ink", "M24 13C34 13 38 21 37 28C36 36 29 42 24 42C19 42 12 36 11 28C10 21 14 13 24 13z") +
    disc("ground", 19, 26, 2.2) + disc("ground", 29, 26, 2.2) + disc("hit", 24, 36, 3),
  random_cricket:
    `<g transform="rotate(12 24 24)">${box("ink", 9, 9, 30, 30, 6)}` +
    [16.5, 31.5].map((x) => disc("ground", x, 16.5, 3) + disc("ground", x, 31.5, 3)).join("") + `${disc("hit", 24, 24, 3.4)}</g>`,
  hidden_cricket:
    ring("ink", 21, 20, 14) + line("gold thick", "M32 31L40 39") +
    line("good", "M17 17C17 11.5 25.5 11.5 25.5 17C25.5 20.5 21.2 20.5 21.2 24") + disc("good", 21.2, 28.4, 1.9),
  // A single, a double and a treble of one number.
  shanghai:
    wedge("ink", 6, 38) + wedge("hit", 33, 40) + wedge("good", 17, 23) + dart(24, 8.5) + dart(27, 17.5) + dart(23, 25),
  halve_it: path("gold", "M22 7A17 17 0 0 0 22 41z") + `<path class="line dim" stroke-dasharray="4 4.5" d="M28 9A15.5 15.5 0 0 1 28 39z"/>`,
  killer:
    path("hit", "M24 35C12 27 12 15 19 15C22 15 24 18 24 18C24 18 26 15 29 15C36 15 36 27 24 35z") +
    ring("ink", 24, 24, 16) + line("ink", "M24 5V11M24 37V43M5 24H11M37 24H43"),
  golf:
    path("good", "M4 38C12 31 36 31 44 38V40A4 4 0 0 1 40 44H8A4 4 0 0 1 4 40z") + line("ink", "M20 37V6") +
    path("hit", "M20 6L38 12.5L20 19z") + disc("ink", 33, 33, 3.6),
  baseball: disc("ink", 24, 24, 18) + line("hit", "M11 12C18 19 18 29 11 36M37 12C30 19 30 29 37 36"),
  count_up:
    box("good", 5, 33, 8, 10, 1.5) + box("good", 15.5, 26, 8, 17, 1.5) + box("good", 26, 19, 8, 24, 1.5) + box("gold", 36.5, 10, 8, 33, 1.5) +
    line("ink", "M6 22L24 7M24 7H15.5M24 7V15.5"),
  bermuda:
    line("gold", "M24 6L43 40H5z") + path("ink", "M23 17V29H15z") + path("hit", "M26 20V29H32z") + line("ink", "M14 34C17 31 20 37 24 34C28 31 31 37 34 34"),
  round_the_world:
    ring("good", 24, 24, 14) + line("good", "M10 24H38M24 10C17 17 17 31 24 38C31 31 31 17 24 10") +
    line("gold", "M6 32C2 40 20 38 32 27C38 21 43 14 41 10") + path("gold", "M44 13L41 4L34.5 11z"),
  // Who gets to the points of another one sends him back.
  gotcha:
    disc("good", 34, 19, 5.5) + path("good", "M26 42C28 34 30 30 31 25H37C38 30 40 34 42 42z") +
    disc("hit", 12, 27, 4.4) + path("hit", "M5 42C7 37 8.5 35 9.5 31H14.5C15.5 35 17 37 19 42z") +
    line("gold", "M32 8C24 4 14 7 12 16M12 16L7 11M12 16L18 12.5"),
  around_the_clock:
    ring("ink", 24, 24, 18) + line("ink", "M24 6V10M24 42V38M6 24H10M42 24H38") + line("gold", "M24 24V14") + line("hit", "M24 24L32 28.5") +
    disc("ink", 24, 24, 2.5),
  doubles: disc("dim", 24, 24, 13) + beds(15, 21, inTurn) + dart(24, 6.5),
  checkout:
    line("ink", "M9 43V6") + path("ink", "M9 7H41V29H9z") +
    path("ground", "M17 7H25V14.3H17zM33 7H41V14.3H33zM11 14.3H17V21.6H11zM25 14.3H33V21.6H25zM17 21.6H25V29H17zM33 21.6H41V29H33z"),
  bobs_27: line("good thick", "M15 7V23M7 15H23") + line("hit thick", "M26 34H41") + line("dim", "M9 41L41 9"),
  // Up with a checkout, down without.
  checkout_121:
    line("ink", "M18 43V5M30 43V5M18 12H30M18 20H30M18 28H30M18 36H30") +
    line("good", "M39 23V8M39 8L35 12.5M39 8L43 12.5") + line("hit", "M9 25V40M9 40L5 35.5M9 40L13 35.5"),
  catch_40:
    path("hit", "M8 24V26A16 16 0 0 0 40 26V24H31V26A7 7 0 0 1 17 26V24z") + path("ink", "M8 17H17V24H8zM31 17H40V24H31z") +
    path("gold", "M24 4L26.5 9.3L32.2 10L28 14L29 19.7L24 16.9L19 19.7L20 14L15.8 10L21.5 9.3z"),
  jdc_challenge:
    path("hit", "M14 4H23L20 20L14 22z") + path("good", "M34 4H25L28 20L34 22z") + disc("gold", 24, 30, 14) +
    path("ground", "M24 20.5L26.9 26.5L33.5 27.3L28.7 31.9L29.9 38.4L24 35.2L18.1 38.4L19.3 31.9L14.5 27.3L21.1 26.5z"),
  // One number after the other.
  singles: beds(6, 20, (place) => (place < 5 ? "ink" : "dim")) + dart(37.3, 19.7),
  treble_20: wedge("dim", 6, 40) + wedge("hit", 16, 26) + dart(18, 24) + dart(24, 27) + dart(30, 22.5),
};
// A game that is newer than this file: a board with a dart in it.
const ANY_GAME = beds(15, 20, inTurn) + ring("ink", 24, 24, 9) + dart(24, 24);

export const pictureOf = (game) => PICTURES[game] ?? ANY_GAME;
