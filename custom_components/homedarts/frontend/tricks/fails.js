/*
 * The stickers of the darts that went wrong. The joke is on the darts, the wall and the board,
 * never on the person: nobody is laughed at here, and nothing is called a fail.
 */

import {
  arms, at, BACK, BLUE, board, box, BROWN, circle, cloud, come, CREAM, dart, face, GOLD, GREEN, GREY, INK, label, line, loud, ORANGE,
  oval, path, PLAIN, puff, RED, SKY, swing, text, times, travel, turn, WHITE,
} from "./parts.js";

const plaster = (x, y, tilt, after) =>
  at(x, y, come(box(-19, -7.5, 38, 15, 7, "#f0b58a", 'stroke-width="3"') + box(-7, -7.5, 14, 15, 2, "#fbd9bd", 'stroke-width="2"') + circle(-2, 0, 1, INK, PLAIN) + circle(3, 0, 1, INK, PLAIN), { s: 0, r: 60, after, takes: 0.3 }), tilt);

const toast = (looks) =>
  path("M-19 34V-6C-32 -14 -26 -30 0 -30S32 -14 19 -6V34Z", "#d08a45") + path("M-13 28V-8C-22 -14 -16 -23 0 -23S22 -14 13 -8V28Z", "#f3cf91", PLAIN) + at(0, 0, face({ size: 4.5, eyes: "happy", mouth: "grin", ...looks }));

const duck = path("M-28 12Q-34 -8 -14 -8Q-22 -36 2 -38Q24 -36 18 -12Q36 -8 28 12Z", GOLD) + path("M14 -26L34 -22L16 -16Z", ORANGE) + at(4, -26, face({ mouth: "none", size: 4, gap: 4, look: [1, 0] })) + line("M-14 2Q-4 10 6 2", INK, 3);

// The numbers round the board, and the one beside a number that a dart of the visit hit.
const ROUND = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const besideOf = (number, beds) => {
  const place = ROUND.indexOf(number);
  const both = [ROUND[(place + 19) % 20], ROUND[(place + 1) % 20]];
  return both.find((one) => beds.some((bed) => Number(bed?.slice(1)) === one)) ?? both[0];
};

const PLASTERS = [[-74, -50, -24], [62, -64, 18], [-88, 22, 40], [-12, -66, -8], [96, -30, 70], [-34, -28, 30], [-96, -14, -60], [22, -44, -35], [-60, 48, 10]];

export const FAILS = {
  // Two more plasters for each time that nobody hit the board this evening.
  three_misses: ({ times_all: all = 1, hero }) =>
    box(-116, -84, 232, 164, 4, "#e9d9bd") + times(4, (index) => line(`M-116 ${-52 + index * 40}H116`, "#d3bf9b", 3)) + line("M-60 -84V-52M30 -52V-12M-40 -12V28M66 28V68M84 -84V-52", "#d3bf9b", 3) +
    PLASTERS.slice(0, 1 + 2 * Math.min(all, 4)).map(([x, y, tilt], index) => plaster(x, y, tilt, 0.25 + index * 0.15)).join("") +
    at(94, 34, hero(RED, { mouth: "wave", look: [-1, 0] }), 90, 0.62) +
    at(0, 62, travel(board(56, { size: 11, look: [0, -1], mouth: "wave" }), { y1: -44, y2: 26, y3: 26, takes: 1.1 })) + at(0, 78, box(-116, 2, 232, 26, 0, "#b98b5a")) + at(68, -10, swing(text("?", 0, 0, 38, INK), { r: 16, x: 3 })) + at(-54, -4, swing(text("?", 0, 0, 27, INK), { r: -16 })),
  // The second breakfast has more of everything, and the third is a buffet.
  breakfast: ({ value, times_all: all = 1, hero }) => {
    const much = Math.min(all, 3);
    const slice = (x, y, turned, after, looks) => at(x, y, travel(toast(looks), { y1: 76, y2: -40 - after * 90, y3: 14, takes: 0.9, after, ease: BACK }), turned);
    const egg = (x, y, after) => at(x, y, come(path("M-30 6C-40 -10 -14 -20 0 -16C22 -22 38 -4 26 8C10 18 -16 18 -30 6Z", WHITE) + circle(0, -3, 11, GOLD), { y: -170, r: 200, after }));
    return (
      (much > 1 ? slice(-2, -30, 0, 0.2, { eyes: "shut", mouth: "smile" }) : "") + (much > 2 ? slice(-52, -22, -20, 0.3) + slice(48, -22, 20, 0.36, { mouth: "oh" }) : "") +
      at(82, 44, come(swing(hero(RED, { mouth: "grin", eyes: "happy", hat: path("M-13 4V-6Q-24 -10 -16 -20Q-8 -28 0 -22Q8 -28 16 -20Q24 -10 13 -6V4Z", WHITE) }), { y: -6, r: 5, takes: 0.5 }), { y: 90, after: 0.35 }), 6, 0.72) +
      [-28, 24].map((x) => at(x, -50, swing(line("M-5 0Q-10 -9 -4 -16T-5 -32M7 0Q2 -9 8 -16T7 -32", WHITE, 4), { y: -9, o: 0.25, takes: 0.8, after: x / 100 }))).join("") +
      slice(-28, -8, -8, 0) + slice(24, -8, 8, 0.1, { mouth: "oh", eyes: "open" }) +
      swing(path("M-64 78V28Q-64 10 -46 10H42Q60 10 60 28V78Z", "#d7dde6") + box(-48, 10, 92, 8, 4, "#5b6475") + label(value ?? 26, -2, 60, 36) + line("M60 28H76V44", INK, 7), { y: 3, takes: 0.24, count: 4 }) +
      egg(92, 66, 0.6) + (much > 1 ? egg(-94, 66, 0.75) : "") +
      (much > 2 ? at(-96, 30, come(path("M-15 -14H15V8Q15 18 0 18T-15 8Z", RED) + line("M15 -8H24V6H15", INK, 4) + swing(line("M-5 -20Q-10 -28 -4 -34M6 -20Q1 -28 7 -34", WHITE, 3), { y: -5, o: 0.4, takes: 0.7 }), { y: -150, after: 0.9 })) : "")
    );
  },
  lonely_one: () =>
    path("M-38 78V38H38V78ZM-100 78V56H-38V78ZM38 78V62H100V78Z", CREAM) + label("1", 0, 72, 32) + label("2", -69, 75, 19) + label("3", 69, 76, 14) +
    at(0, 38, come(swing(path("M-34 0Q-40 -10 -24 -10H20Q28 -34 36 -34T44 -8Q42 0 30 0Z", "#f0c9a0") + circle(-4, -26, 25, BROWN) + line("M-4 -26Q2 -34 -6 -36T-16 -24T-2 -12T14 -28", CREAM, 4) + line("M34 -32L30 -50M42 -30L48 -48") + circle(30, -52, 5, WHITE) + circle(48, -50, 5, WHITE) + circle(31, -52, 1.5, INK) + circle(47, -50, 1.5, INK) + line("M32 -18Q38 -12 42 -20", INK, 3), { x: 4, takes: 0.9 }), { x: -110, y: 0, takes: 1.5, ease: "linear" })) +
    at(82, -26, swing(path("M-16 -20H16V-4Q14 14 0 14T-16 -4Z", GOLD) + line("M-16 -14H-26Q-26 2 -13 2M16 -14H26Q26 2 13 2M0 14V24M-12 26H12"), { r: 12 })) +
    times(7, (index) => at(-90 + index * 30, -78, come(box(-4, -4, 8, 8, 1, [RED, GREEN, BLUE, GOLD][index % 4], 'stroke-width="2"'), { y: -30, r: 180, after: 0.9 + index * 0.06, takes: 0.7 }))),
  // The number that was wanted, and the one beside it that a dart went to.
  wrong_door: ({ hero, value, beds = [] }) =>
    box(-104, -76, 82, 154, 4, "#cfe3f2") + box(-92, -64, 58, 142, 4, RED) + circle(-44, 8, 4.5, GOLD) + label(value ?? 20, -63, -36, 24, WHITE) + box(-6, -76, 98, 154, 4, "#cfe3f2") + box(10, -64, 66, 142, 4, GREEN) + circle(66, 8, 4.5, GOLD) + label(besideOf(value ?? 20, beds), 43, -34, 24, WHITE) +
    line("M-118 78H118") +
    at(43, 78, come(box(-34, -46, 68, 46, 3, "#c99a5b") + path("M-7 -46H7V-24L0 -30L-7 -24Z", CREAM) + at(0, -46, at(0, 26, hero(BLUE, { arms: arms([-26, -44], [26, -44]), mouth: "wave" }), 0, 0.72)) + box(-34, -20, 68, 20, 3, "#c99a5b") + at(0, -12, face({ eyes: "shut", size: 3.5, low: 4 })), { y: -190, after: 0.35, takes: 0.6 })),
  crash: () =>
    line("M-108 48Q-60 0 -44 34T-2 -8T-34 -60T40 -46", WHITE, 5).replace("/>", ' stroke-dasharray="3 12"/>') +
    at(62, -14, travel(swing(path("M-24 26C-44 4 -40 -26 -12 -30C6 -52 44 -34 40 -6C42 18 6 34 -10 30L-20 40L-32 34Z", RED) + line("M-8 -18Q6 -26 20 -18M-22 6Q-14 16 -4 14", "#9f1d27", 4) + at(6, -4, face({ size: 7, eyes: "dizzy", mouth: "oh" })), { s: 0.86, r: 8, takes: 0.24 }), { x1: -160, y1: 60, r1: 60, x2: -90, y2: -44, r2: 280, x3: -20, y3: 30, r3: 140, takes: 1.5 })) +
    at(28, 32, swing(line("M0 0L-16 14M6 6L-4 24M-6 -8L-24 -2", WHITE, 4), { o: 0.3, x: -8, y: 8, takes: 0.4 })) + at(-78, 66, loud("Pfff…", 20, 0, 30)),
  first_dart_bust: ({ hero }) =>
    box(-58, -84, 116, 162, 5, "#6d4028") + box(-46, -72, 92, 150, 2, "#2a3040") +
    at(4, 78, travel(hero(RED, { arms: arms([-30, -60], [22, -26]), mouth: "grin" }), { x1: -110, x2: 0, x3: 0, takes: 1 }), 0, 1.1) +
    `<g style="transform-origin:46px 0">${swing("", {})}<path d="M46 -72L8 -88V94L46 78Z" fill="${BROWN}"/>${circle(16, 6, 5, GOLD)}</g>` + line("M-118 78H118") +
    at(-90, -40, come(path("M-26 -18H26V12H4L-4 26L-8 12H-26Z", WHITE) + label("Hi!", 0, 6, 21), { s: 0, after: 0.35 })) + at(88, -30, come(path("M-28 -18H28V12H6L-2 26L-6 12H-28Z", WHITE) + label("Bye!", 0, 6, 21), { s: 0, after: 1 })),
  serial_bust: ({ hero }) =>
    at(-46, -48, line("M0 -20V-4H22V8", GREY, 10)) + swing(line("M-24 -34V16", SKY, 7), { x: 1, takes: 0.2 }) +
    at(-34, 34, swing(hero(RED, { mouth: "oh", arms: arms([-26, -58], [26, -58]) }), { y: -6, r: -6, takes: 0.6 }), 0, 0.72) +
    at(28, 6, swing(duck, { y: -9, r: 9, takes: 0.7 }), 0, 1.15) +
    path("M-88 16Q-70 6 -52 16T-16 16T20 16T56 16T88 16V34H-88Z", SKY) + path("M-96 20H96V30Q92 66 60 66H-60Q-92 66 -96 30Z", WHITE) + line("M-54 66L-60 78M54 66L60 78", INK, 6) + at(0, 40, face({ size: 6, mouth: "oh" })) +
    [-1, 1].map((side) => at(side * 90, 30, swing(path("M-8 0Q-12 26 0 46Q12 26 8 0Z", SKY), { y: 12, takes: 0.5 }))).join("") + oval(-94, 78, 26, 7, SKY) + oval(94, 78, 26, 7, SKY) + times(4, (index) => at(-60 + index * 38, 4, swing(puff(0, 0, 9 - index), { y: -8, after: index * 0.15 }))),
  on_one: ({ hero }) =>
    box(-124, 48, 248, 30, 2, GREY) + line("M-124 54H124", GOLD, 5) + line("M66 48V-70", INK, 7) + box(34, -84, 64, 48, 8, BLUE) + label("1", 66, -48, 38, WHITE) +
    at(-30, 48, swing(hero(RED, { look: [1, -1], mouth: "flat", arms: arms([-26, -20], [20, -16]) }), { r: 3, takes: 1 })) + at(2, 48, box(-14, -24, 32, 24, 4, BROWN) + line("M-5 -24V-32H9V-24")) +
    at(-6, 30, come(turn(circle(0, 0, 16, "#d8b46a") + line("M-12 -8Q0 4 10 -10M-14 4Q2 -8 12 8M-4 -15Q6 0 -4 14", BROWN, 3), { takes: 0.8 }), { x: 130, takes: 2.4, ease: "linear" })).replace('translate(-6 30)', 'translate(-96 32)') + at(-88, -52, swing(cloud(0, 0, 0.8), { x: 14, takes: 2 })),
  double_trouble: ({ hero }) =>
    line("M-122 78H122") + times(3, (index) => at(-96 + index * 24, 78, come((index === 1 ? hero : dart)([RED, GOLD, BLUE][index], { look: [1, 0], mouth: index === 1 ? "oh" : "flat" }), { x: -20, y: -170, r: 20, after: 0.1 + index * 0.18, takes: 0.3 }), 12 - index * 6, 0.86)) +
    at(52, 20, come(swing(line("M-13 28L-22 56H-32M13 28L16 56H28", INK, 6) + path("M-40 -34Q0 -56 40 -34L28 28Q0 18 -28 28Z", GREEN) + label("D", 0, -10, 26, WHITE) + at(0, 4, face({ size: 5, look: [-1, 0], mouth: "smile" })) + line("M-36 0L-48 14M36 0L42 -16L34 -22", INK, 4), { y: -7, r: 6, takes: 0.36 }), { x: -84, after: 0.7, takes: 1.1, ease: "steps(6)" })) + at(100, -20, swing(text("♪", 0, 0, 24, WHITE), { y: -8 })),
  wire: ({ hero }) =>
    line("M-120 -40Q0 -62 120 -40M-120 46Q0 24 120 46", GREY, 6) + at(-10, 0, box(-120, -36, 90, 66, 2, GREEN, 'opacity=".9"')) +
    at(4, 6, come(circle(0, 0, 50, "#dff4ffdd") + line("M0 -44V44", GREY, 9) + at(13, 36, hero(RED, { look: [-1, 0], mouth: "oh" }), 0, 0.72) + line("M36 36L78 76", INK, 17) + line("M38 38L76 74", BROWN, 9) + circle(0, 0, 50) + line("M-34 -22Q-26 -36 -10 -40", WHITE, 5), { x: 110, y: 70, s: 0.5, takes: 0.6 })) +
    at(-64, 62, come(box(0, -9, 92, 18, 2, GOLD) + times(8, (index) => line(`M${10 + index * 11} -9V${index % 2 ? -1 : 2}`, INK, 2.5)) + circle(0, 0, 14, RED), { x: -80, after: 0.5 })) + at(-14, 70, ""),
  bogey: ({ value, hero }) =>
    box(-52, -86, 104, 164, 4, "#7a4a2f") + box(-42, -76, 84, 154, 3, BROWN) + box(-24, -58, 48, 26, 5, GOLD) + label(value ?? 169, 0, -37, 22) + circle(26, 12, 11, GREY) + path("M26 8a3.5 3.5 0 1 1 .1 0L29 18H23Z", INK, PLAIN) + at(-12, 14, face({ eyes: "shut", size: 6, mouth: "flat" })) +
    line("M-120 78H120") + at(-78, 78, swing(hero(RED, { look: [1, 0], mouth: "wave", arms: arms([-26, -46], [30, -58]) }), { r: 4 })) +
    at(82, 12, swing(circle(0, -34, 17, GOLD) + circle(0, -34, 7, "#6c63c7") + line("M0 -17V30M0 30H16M0 16H12", INK, 13) + line("M0 -17V30M0 30H16M0 16H12", GOLD, 6), { r: 22, takes: 0.5 }), 14),
};
