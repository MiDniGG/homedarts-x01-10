/*
 * What the stickers of the tricks are made of: a few shapes, two characters, the dart and the
 * board, and a handful of movements. One ink, one set of colors and one way to move make a
 * family of them.
 *
 * What stands still is the picture: a movement leads to it or swings around it. So whoever asks
 * for less motion sees the same joke.
 */

export const INK = "#1d2433";
export const CREAM = "#fff4dc";
export const RED = "#e5383b";
export const GREEN = "#2a9d5b";
export const GOLD = "#ffc21a";
export const BLUE = "#3a86ff";
export const SKY = "#9bdcff";
export const PINK = "#ff8fc0";
export const ORANGE = "#ff8a3d";
export const GREY = "#b9c2cf";
export const BROWN = "#8d5a3a";
export const WHITE = "#fff";
export const LEAF = "#8fd14f";

// Shapes. The ink around them comes from the sticker.
export const path = (d, fill = "none", more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
export const line = (d, color = INK, width = 4) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
export const circle = (x, y, r, fill = "none", more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
export const oval = (x, y, rx, ry, fill = "none", more = "") => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" ${more}/>`;
export const box = (x, y, width, height, round = 4, fill = "none", more = "") =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${round}" fill="${fill}" ${more}/>`;
export const text = (words, x, y, size, fill = INK, more = "") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" stroke="none" ${more}>${words}</text>`;
export const PLAIN = 'stroke="none"';
// Words in the middle of a place, and the same loud: white with an edge, which shows on everything.
export const label = (words, x, y, size, fill) => text(words, x, y, size, fill, 'text-anchor="middle"');
export const loud = (words, x, y, size, fill = "#fff") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" stroke-width="${(size / 6).toFixed(1)}" paint-order="stroke" text-anchor="middle">${words}</text>`;

// Something at a place, turned and in another size.
export const at = (x, y, what, turn = 0, size = 1) =>
  `<g transform="translate(${x} ${y})${turn ? ` rotate(${turn})` : ""}${size === 1 ? "" : ` scale(${size})`}">${what}</g>`;
export const mirrored = (what) => `<g transform="scale(-1 1)">${what}</g>`;
// The same thing a few times: `each` gets the number of each.
export const times = (count, each) => Array.from({ length: count }, (_, index) => each(index)).join("");

// A window at a place, which shows only what is inside of it.
export const pane = (x, y, width, height, what) => `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">${what}</svg>`;

// Movements -------------------------------------------------------------------------------

// `come` leads here from { x, y, r, s, o }: a place, a turn, a size and how clear it is.
// `swing` goes there and back from here, `turn` goes round; `after` and `takes` are seconds,
// `count` is how often. Everything turns around the origin of what moves, see at().
const UNITS = { x: "px", y: "px", r: "deg" };
const variables = (values) => Object.entries(values).map(([key, value]) => `--${key}:${value}${UNITS[key[0]] ?? ""};`).join("");
// Each movement says all of its places: what it doesn't say, it would take from the one around it.
const move = (name, what, { after = 0, takes = 0.5, count = 1, ease = "ease-out", ...values }) =>
  `<g style="${variables({ x: 0, y: 0, r: 0, s: 1, o: 1, ...values })}animation:${name} ${takes}s ${ease} ${after}s ${count === true ? "infinite" : count} both">${what}</g>`;
export const BACK = "cubic-bezier(.3,1.6,.6,1)";
export const come = (what, options) => move("come", what, { ease: BACK, ...options });
export const swing = (what, options) => move("swing", what, { count: true, ease: "ease-in-out", takes: 0.7, ...options });
export const turn = (what, options = {}) => move("turn", what, { count: true, ease: "linear", takes: 1.2, r: 360, ...options });
// Along three places on the way, given as x1, y1 and so on, such as three hops.
export const travel = (what, options) => move("travel", what, { takes: 1.2, ...options });
// A line that draws itself; `long` is its length.
export const drawn = (d, long, options = {}) => {
  const { color = INK, width = 4, after = 0, takes = 0.6 } = options;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-dasharray="${long}" style="--l:${long};animation:drawn ${takes}s ease-out ${after}s both"/>`;
};

export const MOVES_CSS = `
  @keyframes come { from { transform: translate(var(--x, 0px), var(--y, 0px)) rotate(var(--r, 0deg)) scale(var(--s, 1)); opacity: var(--o, 1); } }
  @keyframes swing { 50% { transform: translate(var(--x, 0px), var(--y, 0px)) rotate(var(--r, 0deg)) scale(var(--s, 1)); opacity: var(--o, 1); } }
  @keyframes turn { to { transform: rotate(var(--r, 360deg)); } }
  @keyframes travel {
    from { transform: translate(var(--x1, 0px), var(--y1, 0px)) rotate(var(--r1, 0deg)); }
    33% { transform: translate(var(--x2, 0px), var(--y2, 0px)) rotate(var(--r2, 0deg)); }
    66% { transform: translate(var(--x3, 0px), var(--y3, 0px)) rotate(var(--r3, 0deg)); }
  }
  @keyframes drawn { from { stroke-dashoffset: var(--l); } }
  .blinks { animation: blinks 1.7s .7s infinite; }
  @keyframes blinks { 0%, 90%, 100% { transform: none; } 95% { transform: scaleY(.1); } }
`;

// Faces -----------------------------------------------------------------------------------

const EYES = {
  open: (size, x, y) => `<g class="blinks">${oval(0, 0, size, size * 1.2, WHITE, 'stroke-width="2.5"')}${circle(x * size * 0.4, y * size * 0.5, size * 0.5, INK, PLAIN)}${circle(x * size * 0.4 + size * 0.17, y * size * 0.5 - size * 0.2, size * 0.16, WHITE, PLAIN)}</g>`,
  happy: (size) => line(`M${-size} ${size * 0.4}Q0 ${-size * 1.3} ${size} ${size * 0.4}`, INK, 3),
  shut: (size) => line(`M${-size} 0Q0 ${size} ${size} 0`, INK, 3),
  dizzy: (size) => line(`M${-size * 0.8} ${-size * 0.8}L${size * 0.8} ${size * 0.8}M${size * 0.8} ${-size * 0.8}L${-size * 0.8} ${size * 0.8}`, INK, 3),
};
const MOUTHS = {
  none: () => "",
  smile: (size) => line(`M${-size} 0Q0 ${size * 1.3} ${size} 0`, INK, 3),
  grin: (size) => path(`M${-size} 0H${size}Q${size * 0.8} ${size * 1.4} 0 ${size * 1.4}T${-size} 0Z`, "#fff", 'stroke-width="2.5"'),
  oh: (size) => oval(0, size * 0.5, size * 0.55, size * 0.75, "#7a1f2b", 'stroke-width="2.5"'),
  flat: (size) => line(`M${-size} ${size * 0.3}H${size}`, INK, 3),
  wave: (size) => line(`M${-size} ${size * 0.3}q${size * 0.5} ${-size * 0.7} ${size} 0t${size} 0`, INK, 3),
};
// `look` is where the eyes look, from -1 to 1 each way.
export const face = ({ eyes = "open", mouth = "smile", look = [0, 0], size = 5, gap = size * 1.25, low = size * 1.9 } = {}) =>
  at(-gap, 0, EYES[eyes](size, ...look)) + at(gap, 0, EYES[eyes](size, ...look)) + at(0, low, MOUTHS[mouth](size * 0.9));

// The dart: it stands on its tip at 0, 0, 104 high, with its face in the barrel: made of `looks`,
// see face(), or `features` of another drawing.
export const dart = (color = RED, { arms = "", hat = "", features, ...looks } = {}) =>
  line("M0 0V-22", "#7f8b9b", 5) +
  path("M0 -68C-32 -76 -28 -104 -20 -108Q-8 -104 0 -92Q8 -104 20 -108C28 -104 32 -76 0 -68Z", color) +
  line("M0 -66V-98", INK, 3) +
  arms +
  path("M-7 -18Q-15 -26 -15 -42T-7 -66H7Q15 -54 15 -42T7 -18Z", CREAM) +
  line("M-9 -23H9", GREY, 3) +
  at(0, -48, features ?? face({ size: 4.6, ...looks })) +
  at(0, -66, hat);
// Two arms at the barrel, each to a hand at x, y.
export const arms = (left, right) =>
  [left, right].map(([x, y], side) => line(`M${side ? 13 : -13} -36Q${x} ${(y - 36) / 2} ${x} ${y}`, INK, 4) + circle(x, y, 4.5, CREAM, 'stroke-width="3"')).join("");
export const CHEERING = arms([-28, -62], [28, -62]);
export const SHRUG = arms([-30, -44], [30, -44]);

// The board from the front, with its colors and a face, 0, 0 in its middle.
const ring = (radius, width, colors) =>
  colors.map((color, index) => {
    const part = (2 * Math.PI * radius) / 20;
    return `<circle r="${radius}" fill="none" stroke="${color}" stroke-width="${width}" stroke-dasharray="${part.toFixed(2)}" stroke-dashoffset="${(part * (index + 0.5)).toFixed(2)}"/>`;
  }).join("");
export const board = (size = 60, looks = {}) =>
  at(0, 0, circle(0, 0, 60, INK) + ring(25, 50, ["#2b3140", "#f3e6c4"]) + ring(50, 7, [RED, GREEN]) + ring(33, 6, [RED, GREEN]) +
    circle(0, 0, 25, "#f3e6c4", 'stroke-width="3"') + at(0, -5, face({ size: 8, ...looks })), 0, size / 60);

// Little things.
export const star = (x, y, size, fill = GOLD) =>
  at(x, y, path("M0 -10L3 -3.5L10 -3L4.6 1.6L6.5 8.5L0 4.8L-6.5 8.5L-4.6 1.6L-10 -3L-3 -3.5Z".replace(/00/g, ""), fill, 'stroke-width="2.5"'), 0, size / 10);
export const heart = (x, y, size, fill = RED) => at(x, y, path("M0 9C-16 -2 -9 -13 0 -5C9 -13 16 -2 0 9Z", fill, 'stroke-width="3"'), 0, size / 10);
export const cloud = (x, y, size = 1, fill = WHITE) => at(x, y, path("M-26 10C-40 10 -38 -8 -24 -7C-22 -22 0 -24 6 -12C18 -20 32 -8 26 0C36 2 32 10 24 10Z", fill, 'stroke-width="3"'), 0, size);
export const puff = (x, y, size, fill = WHITE) => circle(x, y, size, fill, 'stroke-width="2.5"');
export const shine = (x, y, size = 1) => at(x, y, line("M0 -12V-6M0 6V12M-12 0H-6M6 0H12", GOLD, 4), 0, size);
export const wheel = (x, y, r, options) =>
  at(x, y, circle(0, 0, r, "#3b4354") + circle(0, 0, r * 0.55, GREY, 'stroke-width="3"') + turn(line(`M0 ${-r * 0.5}V${r * 0.5}M${-r * 0.5} 0H${r * 0.5}`, INK, 2.5), { takes: 0.5, ...options }));
// The lines behind something that is fast, to its left.
export const speed = (x, y, count = 3) =>
  times(count, (index) => at(x - (index % 2) * 10, y + index * 14, swing(line("M0 0H-26", WHITE, 4), { x: -12, o: 0.2, takes: 0.35, after: index * 0.08 })));
