/*
 * The stickers of the tricks that anybody can hit, one small scene each. The middle of a scene
 * is 0, 0; it has room from -120 to 120 and from -85 to 78, where the ground is.
 */

import {
  arms, at, BACK, BLUE, board, box, BROWN, CHEERING, circle, cloud, come, CREAM, dart, face, GOLD, GREEN, GREY, heart, INK, label, LEAF,
  line, loud, mirrored, ORANGE, oval, path, PINK, PLAIN, puff, RED, shine, SKY, speed, star, swing, text, times, travel, turn, wheel,
  WHITE,
} from "./parts.js";

const cat = (color, looks) =>
  path("M-24 0C-34 -34 -26 -56 -26 -78L-12 -66H12L26 -78C26 -56 34 -34 24 0Z", color) +
  at(0, -46, face({ size: 6, mouth: "wave", ...looks })) +
  line("M-20 -38H-34M-20 -33L-33 -29M20 -38H34M20 -33L33 -29", INK, 2);

const house = (color, roof, looks) =>
  box(-24, -44, 48, 44, 2, color) + path("M-31 -42L0 -72L31 -42Z", roof) + box(-6, -16, 12, 16, 2, BROWN) + at(0, -32, face({ size: 4.5, ...looks }));

const glass = (color) =>
  path("M-26 -84H26L18 0H-18Z", "#ffffffdd") + path("M-23 -58Q-10 -66 0 -58T23 -58L18 0H-18Z", color, PLAIN) + circle(-7, -48, 3, WHITE, PLAIN) + circle(8, -52, 2.5, WHITE, PLAIN) +
  circle(-26, -80, 13, "#ffe066") + line("M-26 -93V-67M-39 -80H-13", WHITE, 2.5) + path("M-26 -84H26L18 0H-18Z") + at(0, -32, face({ size: 4.5, eyes: "happy", mouth: "grin" }));

const plane = (hero) =>
  path("M-62 -4C-60 -14 -30 -20 6 -20H34Q50 -18 50 -4T34 12H0C-30 12 -60 6 -62 -4Z", RED) +
  path("M-60 -8L-76 -34H-58L-42 -12Z", GOLD) +
  at(2, -18, at(0, 22, hero(BLUE, { hat: at(0, 0, path("M-11 12Q-12 -4 0 -5T11 12Z", BROWN)), look: [1, 0], mouth: "grin" }), 0, 0.8)) +
  path("M-16 -20Q-16 6 34 0L36 -16Z", RED, PLAIN) + line("M-14 -19H34") +
  line("M-20 14L-24 -44M22 14L18 -44", INK, 4) + box(-38, -52, 74, 10, 5, GOLD) + box(-34, 8, 74, 10, 5, GOLD) +
  oval(54, -4, 5, 30, "#ffffff66", PLAIN) + at(54, -4, turn(line("M0 -29V29", INK, 5), { takes: 0.5 })) + circle(52, -4, 6, INK) + circle(8, 28, 8, "#3b4354");

const twenty = (index) =>
  at(0, 0, swing(line("M-9 -14V2H-17M9 -14V2H17") + at(0, -34, line("M-26 0L-38 -16M26 0L38 -16") + circle(0, 0, 27, [GOLD, PINK, SKY][index]) + label("20", 0, 5, 27) + at(0, 11, face({ eyes: "happy", size: 3.5, mouth: "smile", gap: 12, low: 2 }))), { y: -13, r: index % 2 ? 9 : -9, takes: 0.44, after: index * 0.07 }));

export const CHEERS = {
  three_doubles: ({ hero }) =>
    at(-70, -52, cloud(0, 0)) + at(78, 36, cloud(0, 0, 0.8)) +
    come(at(4, 0, swing(plane(hero), { y: -7, r: -3, takes: 0.9 })), { x: -260, y: 90, r: -40, takes: 1.1, ease: "cubic-bezier(.2,.8,.4,1)" }),
  two_doubles: ({ hero }) =>
    line("M-120 74H120") +
    come(
      at(-34, 46, hero(RED, { arms: arms([-12, -20], [24, -26]), look: [1, 0] }), 0, 0.92) + at(26, 46, dart(BLUE, { arms: arms([-20, -30], [24, -26]), look: [1, 0], mouth: "grin" }), 0, 0.92) +
        line("M-62 52L-34 28H26L58 52M-34 28L-6 54L26 28M54 12L58 52M50 12H64", RED, 6) + wheel(-62, 52, 22) + wheel(58, 52, 22),
      { x: -240, takes: 0.9, ease: "ease-out" }
    ) + at(-100, 20, speed(0, 0)),
  three_triples: () =>
    swing(
      at(0, 18, board(56, { mouth: "oh", eyes: "open", size: 9 })) +
        at(0, -50, turn(path("M0 0L-96 -26V26ZM0 0L96 -26V26Z", "#ff5a5a88", PLAIN), { takes: 1.4 }) + path("M-17 12V-6Q-17 -24 0 -24T17 -6V12Z", RED) + box(-24, 8, 48, 11, 4, "#3b4354") + shine(-6, -10, 0.6)) +
        [-1, 1].map((side) => at(side * 82, 0, at(0, 0, path("M-14 -8H-2L16 -20V20L-2 8H-14Z", GOLD), side < 0 ? 180 : 0) + swing(line(side < 0 ? "M-26 -14Q-34 0 -26 14M-36 -20Q-48 0 -36 20" : "M26 -14Q34 0 26 14M36 -20Q48 0 36 20", RED), { o: 0.1, takes: 0.5 }))).join(""),
      { x: 3, y: -2, r: 1.5, takes: 0.12 }
    ),
  three_twenties: () =>
    times(7, (index) => at(-96 + index * 32, 73, swing(box(-15, -7, 30, 15, 3, [GOLD, PINK, SKY, LEAF][index % 4]), { o: 0.35, takes: 0.88, after: -index * 0.22 }))) +
    line("M0 -120V-74", GREY, 3) + at(0, -62, circle(0, 0, 17, GREY) + swing(line("M-15 -6H15M-15 6H15M-6 -15Q-10 0 -6 15M6 -15Q10 0 6 15", WHITE, 2), { o: 0.5 })) +
    times(5, (index) => at(0, -62, turn(line(`M${24 + index * 3} 0H${50 + index * 12}`, [GOLD, PINK, SKY, LEAF, ORANGE][index], 6), { takes: 3 }), index * 72)) +
    times(3, (index) => at((index - 1) * 66, 70, come(twenty(index), { y: 160, after: index * 0.13 }))),
  three_of_a_kind: ({ value, hero }) =>
    times(3, (index) => at((index - 1) * 34, 34, come(at(0, 0, (index === 1 ? hero : dart)([RED, GOLD, BLUE][index], { hat: circle(0, 28, 6, PINK, 'stroke-width="3"'), eyes: index === 2 ? "open" : "happy" }), 0, 0.85), { y: 90, after: [0.2, 0.35, 1][index] }))) +
    come(path("M-64 6H64Q60 52 22 52H-22Q-60 52 -64 6Z", PINK) + line("M64 6L92 -22H102") + label(value ?? "", 0, 40, 30) + wheel(-36, 60, 15) + wheel(36, 60, 15), { x: -200, takes: 0.6 }),
  same_bed: ({ value }) =>
    box(-104, -90, 58, 168, 4, BROWN) + at(-76, -84, swing(path("M-44 8Q-58 -10 -36 -18Q-30 -40 -6 -32Q14 -46 30 -26Q54 -24 46 -2Q50 18 24 14Q4 26 -14 14Q-34 24 -44 8Z", LEAF), { x: 3, r: 2, takes: 0.26 })) +
    [[16, -30], [26, -6], [12, 18], [30, 10]].map(([x, y], index) => at(-24, -8, swing(path("M-5 -3L4 -5L6 3L-3 5Z", "#e3b566", 'stroke-width="2.5"'), { x, y, r: 160, o: 0.3, takes: 0.52, after: index * 0.13 }))).join("") + line("M-90 -80V-20M-62 -40V30M-88 20V70", "#6d4028") +
    circle(-46, -8, 21, CREAM) + label(value ?? "", -48, 0, 23) +
    at(38, 78, swing(
      at(0, -20, path("M-8 24C-44 10 -34 -44 -12 -56C-6 -84 34 -84 36 -52C44 -20 32 16 14 44L-2 40Z", "#3b4354") + path("M-10 10Q-22 -30 -4 -44Q16 -20 0 16Z", WHITE) + path("M-12 -58C-14 -86 26 -92 38 -58L18 -66Z", RED) + path("M-12 -54L-66 -46L-10 -42Z", GOLD) + at(4, -52, face({ mouth: "none", size: 7, gap: 0, look: [-1, 0] }))),
      { r: 17, x: 8, takes: 0.26 })) +
    times(3, (index) => come(text("KLOPF", -34 + index * 26, -64 + index * 18, 15, INK, 'transform="rotate(-8)"').replace("KLOPF", "♪"), { o: 0, s: 0.3, after: 0.3 + index * 0.4, takes: 0.2 })),
  shanghai_hand: ({ hero }) =>
    times(6, (index) => at(-96 + index * 27, 30 - (index % 2) * 6, swing(circle(0, 0, 20 + index * 1.5, index % 2 ? GREEN : LEAF) + path("M-8 -18L0 -34L8 -18Z", GOLD), { y: index % 2 ? -26 : 26, takes: 0.8, after: -index * 0.13 }))) +
    at(-6, 4, swing(hero(RED, { arms: CHEERING, mouth: "grin", look: [1, 0] }), { y: -20, r: 8, takes: 0.8, after: -0.4 }), 0, 0.62) +
    at(62, 4, swing(
      path("M-30 24C-46 -10 -20 -44 14 -38C34 -36 60 -16 58 4C56 20 30 26 -30 24Z", GREEN) + path("M-10 -38L-22 -66L4 -44M12 -40L14 -68L28 -40", GOLD) + circle(48, -8, 3, INK) +
        at(8, -14, face({ mouth: "none", size: 8, look: [1, 0] })) + path("M8 12H56Q50 26 26 24Z", RED) + line("M40 6Q64 20 76 4", GOLD, 4),
      { y: -12, r: -5, takes: 0.8 })) +
    at(132, 12, swing(path("M-8 0Q14 -26 34 0Q14 22 -8 0Z", ORANGE) + path("M0 0Q12 -12 22 0Q12 10 0 0Z", GOLD, PLAIN), { s: 0.4, takes: 0.4 })),
  tight_group: ({ hero }) =>
    at(-26, 74, come(dart(RED, { eyes: "shut", arms: arms([-14, -24], [34, -46]) }), { x: -110, r: -30 }), 9) + at(26, 74, come(dart(BLUE, { eyes: "shut", arms: arms([-34, -46], [14, -24]) }), { x: 110, r: 30 }), -9) +
    at(0, 78, come(hero(GOLD, { eyes: "happy", arms: arms([-30, -40], [30, -40]) }), { y: -160 })) +
    [[-46, -34, 1], [46, -38, 1.2], [0, -62, 0.8]].map(([x, y, after]) => at(x, y, come(heart(0, 0, 13, PINK), { y: 40, s: 0, after, takes: 0.6 }))).join("") + oval(-9, 29, 4, 2.5, PINK, PLAIN) + oval(9, 29, 4, 2.5, PINK, PLAIN),
  neighbours: () =>
    times(3, (index) => at((index - 1) * 68, 58, come(swing(house([SKY, CREAM, "#ffd3c2"][index], [RED, BLUE, GREEN][index], { eyes: "happy", mouth: index === 1 ? "grin" : "smile" }), { r: index % 2 ? 4 : -4, takes: 0.5 }), { y: 120, after: index * 0.12 }))) +
    times(9, (index) => path(`M${-112 + index * 25} 78V48L${-104 + index * 25} 40L${-96 + index * 25} 48V78Z`, WHITE)) +
    line("M-114 60H114", INK, 3) + at(98, 28, path("M-14 6H14Q12 22 0 22T-14 6Z", "#3b4354")) + times(3, (index) => at(98 + index * 4, 14 - index * 16, swing(puff(0, 0, 6 + index * 2, "#ffffffbb"), { y: -7, o: 0.4, after: index * 0.2 }))),
  world_tour: ({ hero }) =>
    circle(0, 4, 62, "#5bb6f2") + path("M-50 -30Q-24 -60 -2 -50T-10 -20Q-14 6 -34 2T-60 -2Z", LEAF) + path("M10 -10Q34 -22 54 -6T34 34Q22 56 8 40T10 -10Z", LEAF) + at(-4, 6, face({ size: 10, eyes: "dizzy", mouth: "wave" })) +
    at(0, 4, turn(at(0, -80, at(-2, 2, hero(RED, { mouth: "grin", eyes: "happy" }), 0, 0.42) + path("M-26 -4L30 0L-26 14L-16 5Z", WHITE) + line("M-16 5L30 0", INK, 3)) + line("M-46 -65A80 80 0 0 0 -80 0", WHITE, 5).replace("/>", ' stroke-dasharray="2 12"/>'), { takes: 1.8 })) +
    at(76, 78, come(box(-22, -30, 44, 30, 5, BROWN) + line("M-9 -30V-40H9V-30M-22 -18H22") + star(8, -10, 6), { y: -170, after: 0.4 })),
  straight: ({ hero }) =>
    path("M-130 30H130V78H-130Z", "#5b6475") + swing(line("M-116 54H-86M-56 54H-26M4 54H34M64 54H94", WHITE, 5), { x: -60, ease: "steps(12)", takes: 0.3 }) +
    [-86, -8, 84].map((x, index) => at(x, index === 1 ? 0 : 30, line("M0 30V-40") + path("M-17 -66H17V-40H-17Z", [GREEN, BLUE, RED][index]) + label(index + 4, 0, -46, 21, WHITE))).join("") +
    come(
      swing(at(-6, 40, hero(RED, { look: [1, 0], mouth: "grin", arms: arms([10, -24], [26, -30]) }), 0, 0.72) + path("M-62 46Q-64 18 -34 18L-26 12H-14V20H34Q62 22 62 46Z", GOLD) + path("M20 20L10 -4H16L30 20Z", SKY) + circle(56, 32, 5, WHITE), { y: -3, takes: 0.24 }) + wheel(-36, 50, 15) + wheel(38, 50, 15),
      { x: -260, takes: 1, ease: "ease-out" }),
  both_bulls: () =>
    at(-6, 10, swing(
      path("M-40 -34C-74 -36 -84 -62 -74 -78C-66 -58 -48 -56 -28 -54Z", CREAM) + mirrored(path("M-40 -34C-74 -36 -84 -62 -74 -78C-66 -58 -48 -56 -28 -54Z", CREAM)) + path("M-46 -18L-76 -10L-44 4ZM46 -18L76 -10L44 4Z", BROWN) +
        path("M-48 -40Q0 -72 48 -40Q50 6 32 30Q0 50 -32 30Q-50 6 -48 -40Z", BROWN) + path("M-34 14Q0 -6 34 14Q40 48 0 50T-34 14Z", PINK) + circle(-13, 24, 5, INK) + circle(13, 24, 5, INK) + at(0, -20, face({ mouth: "none", size: 10, gap: 19, look: [0, 1] })) + line("M-30 -38L-10 -30M30 -38L10 -30", INK, 5) + circle(0, 40, 8, "none", 'stroke="#ffc21a" stroke-width="5"'),
      { y: 10, r: 4, takes: 0.5 })) +
    [-1, 1].map((side) => at(side * 40, 40, swing(at(side * 26, 6, puff(0, 0, 13) + puff(side * 18, -6, 9) + puff(side * 14, 9, 7)), { x: side * 22, o: 0.1, takes: 0.5 }))).join(""),
  all_red: () =>
    times(3, (index) => at((index - 1) * 60, 62, come(swing(path("M-13 -76C22 -80 24 -30 -4 0C-24 -20 -26 -50 -13 -76Z", RED) + path("M-16 -72C-12 -92 10 -90 12 -74Q-2 -66 -16 -72Z", GREEN) + line("M-2 -86Q-2 -96 8 -100", GREEN, 6) + at(-2, -50, path("M-18 -5H18V5Q10 10 3 1H-3Q-10 10 -18 5Z", INK) + at(0, 16, face({ eyes: "shut", size: 0.01, low: 0, mouth: "grin" })) + line("M-6 14Q0 19 6 14", INK, 3)), { r: index % 2 ? -10 : 10, takes: 0.44 }), { y: 150, after: index * 0.2 }))) +
    [-90, -30, 30, 90].map((x, index) => at(x, 80, swing(path("M-24 0Q-30 -30 -8 -48Q-6 -30 4 -36Q26 -20 22 0Z", ORANGE) + path("M-12 0Q-14 -18 0 -28Q14 -12 10 0Z", GOLD, PLAIN), { s: 1.25, takes: 0.5, after: -index * 0.17 }))).join(""),
  all_green: () =>
    line("M0 64V90", INK, 10) + box(-34, -92, 68, 156, 18, "#3b4354") +
    times(3, (index) => at(0, -62 + index * 48, circle(0, 0, 19, "#24303f") + come(circle(0, 0, 19, "#43e07c") + at(0, -4, face({ size: 4.5, eyes: "happy", mouth: "grin" })), { s: 0, after: 0.3 + index * 0.35 }))) +
    [-1, 1].map((side) => at(side * 56, 0, swing(line(side < 0 ? "M0 -40Q-26 0 0 40M-18 -30Q-38 0 -18 30" : "M0 -40Q26 0 0 40M18 -30Q38 0 18 30", "#43e07c", 6), { x: side * 9, o: 0.4 }))).join(""),
  checkerboard: ({ hero }) =>
    [[-82, -40, RED, 0.3], [78, -58, GREEN, 0.55], [-84, 42, INK, 0.8], [28, -84, WHITE, 1.05]].map(([x, y, color, after]) => {
      const splash = "M-4 -26Q10 -34 14 -16T34 -6Q34 10 16 12T2 30Q-14 30 -14 14T-32 2Q-34 -14 -18 -14T-4 -26Z";
      return at(x, y, come(path(splash, color, 'stroke="#fff" stroke-width="12"') + path(splash, color) + [[-36, -22], [38, 14], [8, 40]].map(([left, top]) => circle(left, top, 5, color, 'stroke="#fff" stroke-width="3"')).join(""), { s: 0, after, takes: 0.3 }));
    }).join("") +
    at(-14, 10, swing(path("M-56 6C-60 -36 -24 -52 14 -48C54 -44 64 -8 52 18C42 42 22 20 10 32C0 50 -50 48 -56 6Z", "#e9b872") + [[-34, -10, RED], [-14, -32, GREEN], [18, -32, INK], [40, -10, WHITE]].map(([x, y, color]) => circle(x, y, 9, color)).join("") + at(-8, 8, face({ size: 6.5, mouth: "grin", eyes: "happy" })), { r: 7, takes: 0.6 })) +
    at(78, 78, swing(hero(BLUE, { look: [-1, 0], mouth: "grin", arms: arms([-34, -58], [22, -22]), hat: path("M-17 2Q-24 -14 0 -14T19 0Q4 6 -17 2Z", RED) + line("M0 -14V-20", INK, 4) }) + at(-34, -58, line("M8 14L-14 -24", BROWN, 6) + path("M-12 -20L-26 -34Q-30 -20 -20 -14Z", GOLD), 0), { r: -8, takes: 0.5 }), 0, 1.05),
  // One more floor for each sandwich of the evening, up to a tower of three.
  sandwich: ({ times_all: all = 1, hero }) => {
    const floors = Math.min(all, 3);
    const filling = [
      path("M-74 4Q-62 -10 -50 4T-26 4T-2 4T22 4T46 4T74 4L66 -8H-66Z", LEAF),
      box(-62, -8, 124, 13, 6, RED),
      path("M-66 -4H66L40 -2L30 14L18 -2H-66Z", GOLD),
      box(-60, -9, 120, 13, 6, PINK),
    ];
    const layers = Array.from({ length: floors }, () => filling).flat();
    const layer = (y, index, what) => at(0, y, come(what, { y: -190, after: (index * 1.02) / (layers.length + 2), takes: 0.4 }));
    const top = 50 - 12 * (layers.length + 0.6);
    return oval(0, 74, 92, 11, WHITE) + at(
      0, 74,
      at(0, -74, layer(58, 0, path("M-66 -10H66V2Q66 16 50 16H-50Q-66 16 -66 2Z", "#e2a55e")) + layers.map((what, index) => layer(44 - 12 * index, index + 1, what)).join("") +
        layer(top, layers.length + 1, path("M-66 8C-66 -46 66 -46 66 8Z", "#e2a55e") + [[-34, -16], [30, -20], [2, -30], [44, -6], [-46, -4]].map(([x, y]) => oval(x, y, 4, 2.5, CREAM, PLAIN)).join("") + at(0, -10, face({ size: 7, mouth: "grin" }))) +
        at(0, top - 24, come(at(0, 10, hero(RED), 0, 0.62), { y: -120, after: 1.1 }))),
      0, [1, 0.85, 0.7][floors - 1]
    );
  },
  upstairs: ({ hero }) =>
    path("M-114 78V48H-44V18H26V-12H114V78Z", GREY) + line("M-114 60H-44M-44 32H26M26 2H114", WHITE, 4) + line("M96 -12V-84") + swing(path("M96 -84L62 -72L96 -58Z", RED), { r: 2 }) +
    at(58, -12, travel(at(0, 0, hero(BLUE, { arms: CHEERING, mouth: "grin" }), 0, 0.72), { x1: -210, y1: 60, x2: -138, y2: 60, x3: -70, y3: 30, takes: 1.1, ease: BACK })),
  slide: ({ hero }) =>
    at(62, -58, turn(times(8, (index) => at(0, 0, line("M0 -27V-37", GOLD, 6), index * 45)), { takes: 6 }) + circle(0, 0, 21, GOLD) + face({ eyes: "happy", size: 4.5 })) +
    line("M-84 78V-52M-58 78V-52M-84 50H-58M-84 24H-58M-84 -2H-58M-84 -28H-58", BLUE, 6) + path("M-92 -54H-48C-10 -46 0 56 104 60V74C-20 76 -26 -26 -60 -40H-92Z", GOLD) +
    at(56, 50, come(at(0, 10, hero(RED, { arms: arms([-26, -66], [30, -60]), mouth: "grin", eyes: "happy" }), -24, 0.8), { x: -118, y: -98, r: 22, after: 0.3, takes: 0.9, ease: "cubic-bezier(.6,0,.4,1)" })) + times(3, (index) => at(98 + index * 9, 62 - index * 7, come(puff(0, 0, 7 - index), { s: 0, after: 1.1 + index * 0.1 }))),
  rescue: ({ hero }) =>
    come(
      at(0, 0, swing(at(-54, 0, path("M0 -14C-22 -34 -48 -14 -76 -24Q-66 2 -76 26C-46 18 -26 34 0 16Z", RED) + "", 0) + at(48, 2, hero(BLUE, { arms: arms([-16, -20], [18, 6]), look: [0, -1], mouth: "grin" }), -90) + star(-32, 0, 0), { y: -9, takes: 0.6 })),
      { x: -270, y: 110, r: -24, takes: 0.8, ease: "ease-out" }) + at(-80, -46, speed(0, 0)) + at(-60, 52, speed(0, 0, 2)) + times(3, (index) => star(82 + index * 12, -50 + index * 22, 9)),
  repdigit: ({ value }) =>
    at(-46, 72, swing(glass(ORANGE), { r: -13, x: -8, takes: 0.7 }), 13) + at(46, 72, swing(mirrored(glass("#ff6b8b")), { r: 13, x: 8, takes: 0.7 }), -13) +
    [[-22, -40, ORANGE], [24, -44, "#ff6b8b"], [-6, -58, "#ff6b8b"], [10, -26, ORANGE]].map(([x, y, color], index) => at(x, y + 6, swing(path("M0 -7Q7 3 0 6Q-7 3 0 -7Z", color, 'stroke-width="2.5"'), { x: x / 2, y: -14 - index * 3, o: 0.2, takes: 0.7 }))).join("") +
    at(0, -22, times(5, (index) => at(0, 0, swing(line("M0 -10V-24", index % 2 ? GOLD : WHITE, 6), { y: 9, o: 0.2, takes: 0.7 }), index * 32 - 64))) + come(loud(value ?? "", 0, -58, 40), { s: 0, after: 0.4 }),
  ton: ({ hero }) =>
    [[-88, 66], [-70, 70], [-79, 56], [86, 68], [68, 72], [78, 58], [52, 74]].map(([x, y], index) => at(x, y, come(oval(0, 0, 13, 6, GOLD) + path("M-13 0V6Q0 14 13 6V0", GOLD) + oval(0, 0, 13, 6, "#ffd95a"), { y: -190, r: 200, after: 0.25 + index * 0.1, takes: 0.4 }))).join("") +
    at(0, -8, come(swing(circle(0, 0, 58, GOLD) + circle(0, 0, 46, "#ffd95a", 'stroke-width="3"') + label("100", 0, 2, 42) + at(0, 16, face({ size: 5.5, gap: 18, low: 7, mouth: "grin" })) + line("M-34 -30Q-26 -40 -14 -42", WHITE, 5), { r: 8, takes: 0.6 }), { y: -190, r: 540, takes: 0.9, ease: "cubic-bezier(.3,1.3,.6,1)" })) +
    at(-78, 58, come(swing(hero(RED, { arms: CHEERING, eyes: "happy", mouth: "grin" }), { y: -10, takes: 0.44 }), { y: 90, after: 0.6 }), -6, 0.8) +
    [[86, -48, 1.8], [94, 6, 1.2], [-92, -42, 1.4]].map(([x, y, size], index) => at(x, y, swing(shine(0, 0, size), { s: 0.3, takes: 0.5, after: index * 0.12 }))).join(""),
  echo: ({ value, hero }) =>
    path("M-128 78L-70 -30L-30 36L16 -58L72 30L94 0L128 78Z", "#7f9bb8") + path("M-84 -4L-70 -30L-54 -4L-66 4ZM-2 -20L16 -58L38 -22L22 -14L12 -26Z", WHITE) +
    at(-62, 78, hero(RED, { mouth: "oh", arms: arms([-14, -40], [14, -40]), look: [1, -1] }), 0, 0.8) +
    [[-14, 4, 44, 0.3], [44, -26, 32, 0.75], [88, -52, 21, 1.2]].map(([x, y, size, after]) => at(x, y, come(loud(value ?? "?", 0, 0, size), { s: 0, x: -30, y: 16, after }))).join(""),
  copycat: ({ value }) =>
    [-1, 1].map((side) => at(side * 54, 74, swing(cat(side < 0 ? ORANGE : "#cfd6df", { look: [-side, 0] }) + line(side < 0 ? "M24 -28Q46 -40 46 -58" : "M-24 -28Q-46 -40 -46 -58", INK, 6), { r: side * -7, takes: 0.6 }), 0, 1.1)).join("") +
    line("M0 -84V78", SKY, 5) + [-54, 54].map((x, index) => at(x, -30, come(loud(value ?? "", 0, 0, 34), { s: 0, after: 0.3 + index * 0.5 }))).join(""),
  counter: ({ value }) =>
    at(-96, 8, box(-16, -30, 26, 60, 5, BROWN)) + come(line("M-86 8L-74 -8L-62 24L-50 -8L-38 24L-26 -8L-14 8", GREY, 6), { x: -90, takes: 0.25, after: 0.5 }) +
    come(path("M-10 -30C-14 -62 52 -66 66 -36C80 -6 66 36 26 38H-6Q-16 36 -14 20Z", RED) + path("M-8 -8Q18 -26 34 -12Q40 6 20 8", RED) + box(-24, -14, 18, 48, 5, WHITE) + loud(value ?? "", 30, 24, 30), { x: -110, takes: 0.25, after: 0.5 }) +
    at(98, 4, come(path("M0 -40L9 -14L34 -26L20 0L38 16L12 16L6 42L-6 16L-30 20L-14 0L-28 -24L-6 -14Z", GOLD), { s: 0, after: 0.7, takes: 0.25 })),
  landing: ({ value, hero }) =>
    oval(0, 66, 84, 18, WHITE) + oval(0, 66, 58, 12, RED) + oval(0, 66, 34, 7, WHITE) +
    at(0, 66, come(swing(path("M-66 -108C-66 -168 66 -168 66 -108Q50 -120 33 -108Q16 -120 0 -108Q-16 -120 -33 -108Q-50 -120 -66 -108Z", BLUE) + path("M-33 -108Q-16 -120 0 -108Q16 -120 33 -108Q30 -152 0 -153Q-30 -152 -33 -108Z", GOLD) + line("M-64 -106L-6 -46M64 -106L6 -46M-32 -108L-3 -50M32 -108L3 -50", INK, 2.5) + at(0, 0, hero(RED, { eyes: "happy", mouth: "grin", arms: arms([-24, -66], [24, -66]) }), 0, 0.7), { r: 2 }), { x: -60, y: -150, r: 14, takes: 1.3, ease: "ease-out" }), 0, 0.92) +
    (value ? at(92, 46, come(circle(0, 0, 21, GOLD) + label(value, 0, 8, 23), { s: 0, after: 1.1 })) : ""),
  premiere: ({ hero }) =>
    path("M-108 78L-34 -88H34L108 78Z", "#fff3b055", PLAIN) + oval(0, 74, 74, 12, "#fff3b0", PLAIN) +
    at(0, 74, come(swing(hero(GOLD, { arms: arms([-30, -58], [26, -22]), eyes: "happy", mouth: "grin", hat: box(-15, 0, 30, 5, 2, INK) + box(-10, -18, 20, 20, 2, INK) + line("M-10 -3H10", RED, 4) }), { r: 9, takes: 0.7 }), { y: 120, after: 0.5 })) +
    [-1, 1].map((side) => come(at(side * 118, 0, path(side < 0 ? "M-20 -96H50Q56 -20 20 30Q6 50 4 90H-20Z" : "M20 -96H-50Q-56 -20 -20 30Q-6 50 -4 90H20Z", RED) + line(side < 0 ? "M4 -92Q8 -10 -8 86M28 -92Q32 -20 6 30" : "M-4 -92Q-8 -10 8 86M-28 -92Q-32 -20 -6 30", "#a71d2a", 4)), { x: side * -66, after: 0.35, takes: 0.7, ease: "ease-in-out" })).join("") + path("M-140 -98H140V-80Q105 -66 70 -80T0 -80T-70 -80T-140 -80Z", GOLD),
  best_so_far: ({ value, hero }) =>
    at(-84, 40, swing(cloud(0, 0, 0.9), { x: -10 })) + at(84, -36, swing(cloud(0, 0, 0.8), { x: 10 })) +
    come(swing(path("M-46 -36C-46 -100 46 -100 46 -36C46 -6 20 8 14 26H-14C-20 8 -46 -6 -46 -36Z", RED) + path("M-17 -36C-17 -76 17 -76 17 -36C17 -4 9 8 6 26H-6C-9 8 -17 -4 -17 -36Z", GOLD) + (value ? label(value, 0, -30, 25) : "") + line("M-14 26L-12 46M14 26L12 46", INK, 3) + at(0, 66, hero(BLUE, { eyes: "happy", mouth: "grin", arms: arms([-26, -54], [26, -54]) }), 0, 0.5) + path("M-17 44H17L13 70H-13Z", BROWN), { x: 6, r: 3, takes: 1 }), { y: 190, takes: 1.2, ease: "ease-out" }),
  steady: ({ hero }) =>
    path("M-60 -34L0 -90L60 -34L52 -26V46H-52V-26Z", BROWN) + circle(0, 12, 27, CREAM) + line("M0 12V-6M0 12L12 18", INK, 5) + box(-19, -58, 38, 28, 3, INK) +
    at(0, -30, travel(at(0, 0, hero(GOLD, { mouth: "oh" }), 0, 0.56), { y1: 18, y2: -8, y3: 18, takes: 1.2, ease: BACK })) + box(-24, -32, 48, 9, 3, "#6d4028") +
    at(0, 46, swing(line("M0 0V26") + circle(0, 34, 10, GOLD), { r: 30, takes: 0.8 }), 15) + line("M-34 46V72M34 46V62") + oval(-34, 72, 6, 9, GREEN) + oval(34, 66, 6, 9, GREEN),
  phoenix: () =>
    path("M-60 78Q-40 50 -14 60Q8 44 30 60Q56 54 66 78Z", GREY) +
    at(0, 58, come(swing(path("M-12 -34C-60 -46 -78 -90 -70 -112C-56 -86 -36 -84 -22 -76ZM12 -34C60 -46 78 -90 70 -112C56 -86 36 -84 22 -76Z", ORANGE), { s: 0.88, takes: 0.4 }) + path("M-10 -4L-18 18L-2 6L0 22L6 6L20 16L10 -4Z", RED) + path("M0 -112C22 -108 24 -84 18 -66C28 -40 16 -4 0 -4S-28 -40 -18 -66C-24 -84 -22 -108 0 -112Z", GOLD) + path("M-4 -110Q-12 -128 2 -134Q2 -122 10 -124Q10 -114 4 -110Z", RED) + path("M-6 -76H6L0 -66Z", ORANGE) + at(0, -88, face({ mouth: "none", size: 5, gap: 9 })), { y: 90, s: 0.3, takes: 0.9 })) +
    times(5, (index) => at(-56 + index * 28, 60, swing(circle(0, 0, 4, ORANGE, 'stroke-width="2"'), { y: -50 - (index % 3) * 20, o: 0, takes: 0.9, after: -index * 0.2 }))) + path("M-50 80Q-34 60 -10 70Q12 60 30 70Q50 66 58 80Z", "#8b95a5"),
  overtake: ({ hero }) =>
    path("M-130 52H130V78H-130Z", "#5b6475") + line("M-110 65H-80M-50 65H-20M10 65H40M70 65H100", WHITE, 4) +
    at(-60, 52, swing(path("M-34 0C-34 -34 26 -34 28 0Z", GREEN) + line("M-16 -22L-8 -2M6 -24L8 -2M-30 -8H26", "#1c6f3f") + path("M26 -4C34 -22 52 -20 52 -8Q50 0 28 0Z", LEAF) + at(42, -10, face({ size: 3.5, mouth: "oh", gap: 3, low: 6, look: [1, -1] })) + line("M-22 0V6M18 0V6", LEAF, 7), { x: -8, takes: 0.8 })) +
    come(at(48, 34, hero(RED, { look: [1, 0], mouth: "grin", arms: arms([-10, -20], [24, -38]) }), 12, 0.86) + line("M12 40H70L62 -8M54 -8H70", BLUE, 6) + wheel(20, 48, 12) + wheel(72, 48, 12), { x: -200, takes: 0.9, ease: "ease-out" }) + at(8, -16, speed(0, 0)),
  comeback: ({ hero }) =>
    path("M-130 58H130V78H-130Z", LEAF) +
    come(swing(at(-6, 40, path("M-46 0C-46 -48 40 -48 42 0Z", GREEN) + line("M-22 -32L-12 -4M8 -34L12 -4M-40 -12H38", "#1c6f3f") + path("M40 -6C50 -30 76 -28 76 -10Q74 0 42 0Z", LEAF) + at(62, -16, face({ size: 5, mouth: "grin", gap: 5, low: 8, look: [1, 0] })) + line("M46 -28H78", INK, 3)) + at(-34, -18, hero(RED, { mouth: "grin", look: [1, 0], arms: arms([-26, -60], [26, -60]) }), 8, 0.6) + path("M-60 -24H16L34 -12L16 0H-60Z", WHITE) + path("M-60 -24L-72 -38V14L-60 0Z", RED) + path("M6 -24H16L34 -12L16 0H6Z", RED) + circle(-20, -12, 7, SKY) + at(-72, -12, swing(path("M0 -13L-44 0L0 13L-8 0Z", ORANGE) + path("M0 -7L-22 0L0 7Z", GOLD, PLAIN), { s: 0.5, takes: 0.16 })) + wheel(-32, 50, 10) + wheel(24, 50, 10), { y: -4, takes: 0.2 }), { x: -280, takes: 0.9, ease: "ease-out" }) + at(-104, 30, speed(0, 0, 2)),
  long_night: ({ value }) =>
    path("M-58 78Q-60 60 -34 60H34Q60 60 58 78Z", GOLD) + path("M-28 64V-20Q-28 -32 -14 -28Q0 -36 14 -28Q28 -32 28 -18V6Q34 20 28 28V64Z", CREAM) + at(0, 12, face({ size: 7, eyes: "shut", mouth: "smile" })) + line("M0 -30V-42", INK, 4) +
    at(0, -40, swing(path("M0 0C-24 -10 -10 -36 0 -50C10 -34 24 -10 0 0Z", ORANGE) + path("M0 -4C-10 -10 -5 -20 0 -28C6 -18 10 -10 0 -4Z", GOLD, PLAIN), { r: 9, s: 1.12, takes: 0.5 })) +
    come(at(64, -34, path("M-34 -20H34V16H-6L-18 30L-16 16H-34Z", WHITE) + label(value ?? 100, 0, 8, 26)), { s: 0, after: 0.6 }),
  // The dog likes a player the more, the more it had to comfort them this evening.
  cheer_up: ({ times = 1, hero }) =>
    path("M-104 84Q-60 58 0 66T104 84Z", LEAF) + [-70, 52, 78].map((x) => at(x, 72, line("M0 0L-5 -11M0 0V-13M0 0L5 -11", GREEN, 4))).join("") +
    at(-24, 0, come(swing(
      path("M-54 78V30Q-56 6 -28 6H16Q34 10 32 34V78H16V52H-34V78Z", "#d9a066") + at(-52, 18, swing(path("M4 0Q-26 -8 -22 -36Q-8 -30 8 -10Z", "#d9a066"), { r: 34, takes: 0.2 })) +
        path("M2 -46Q30 -64 58 -44Q66 -22 82 -12Q80 8 50 10Q14 14 4 -10Z", "#e8b57d") + path("M4 -46C-18 -44 -20 -8 -8 -4C6 -6 12 -24 14 -42Z", BROWN) + oval(80, -14, 8, 6, INK) + at(42, -28, face({ mouth: "none", size: 7, gap: 11, look: [1, 0] })) + line("M58 4Q70 6 76 -2", INK, 3) + at(26, 14, box(-14, -4, 34, 8, 4, RED)),
      { y: -4, takes: 0.3 }) + at(56, 2, hero(BLUE, { eyes: "happy", mouth: "grin" }), 78, 0.72), { x: -230, takes: 0.9, ease: "ease-out" })) +
    [[-78, -34, 14, PINK], [-46, -58, 9, RED], [-94, -2, 10, RED], [-14, -74, 12, PINK], [-104, -52, 8, PINK]].slice(0, 1 + Math.min(times, 4))
      .map(([x, y, size, color], index) => at(x, y, come(heart(0, 0, size, color), { s: 0, after: 1 + index * 0.15 }))).join(""),
};
