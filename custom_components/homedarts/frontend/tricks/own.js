/*
 * The stickers of the tricks that only one game has, those that nobody tells of, and one for
 * a trick that this card doesn't know yet.
 */

import {
  arms, at, BLUE, box, BROWN, CHEERING, circle, come, CREAM, dart, drawn, face, GOLD, GREEN, GREY, heart, INK, label, LEAF, line, loud,
  ORANGE, oval, pane, path, PINK, PLAIN, puff, RED, shine, speed, star, swing, text, times, travel, WHITE,
} from "./parts.js";

const stripes = times(5, (index) => path(`M${-70 + index * 28} -60H${-42 + index * 28}V-38Q${-56 + index * 28} -24 ${-70 + index * 28} -38Z`, index % 2 ? WHITE : RED));

export const OWN = {
  white_horse: ({ hero }) =>
    line("M-124 78H124") +
    come(swing(
      at(-22, 0, hero(RED, { arms: arms([-26, -58], [30, -34]), look: [1, 0], mouth: "grin" }), 0, 0.66) +
      path("M-62 14C-96 0 -92 34 -104 46Q-78 46 -60 28Z", GREY) + line("M-46 34L-62 72M-28 38L-22 74M20 36L14 74M36 30L60 62", INK, 15) + line("M-46 34L-62 72M-28 38L-22 74M20 36L14 74M36 30L60 62", WHITE, 7) +
        path("M-64 18C-66 -14 -30 -10 6 -8Q26 -40 42 -58L48 -74L58 -60Q92 -36 92 -20Q84 -6 70 -14L56 -22Q50 6 42 34Q-10 46 -52 38Q-64 34 -64 18Z", WHITE) + path("M46 -62Q18 -58 4 -8Q24 -8 34 -30Q46 -40 50 -56Z", GREY) + at(64, -40, face({ mouth: "none", size: 5, gap: 4, look: [1, 0] })) + line("M74 -18Q80 -20 84 -26", INK, 3) + circle(86, -28, 1.5, INK),
      { y: -15, r: -7, takes: 0.42 }), { x: -260, takes: 1, ease: "ease-out" }) + at(-92, 4, speed(0, 0)) + times(3, (index) => at(-70 + index * 40, 74, swing(puff(0, 0, 8, "#ffffffcc"), { x: -18, y: -6, o: 0, takes: 0.42, after: index * 0.1 }))),
  closed_shop: ({ hero }) =>
    box(-80, -40, 160, 118, 3, CREAM) + box(-64, -22, 128, 100, 2, "#2a3040") + at(-22, 78, hero(RED, { mouth: "oh", look: [0, -1] }), 0, 0.8) + at(26, 78, dart(BLUE, { mouth: "flat", look: [0, -1] }), 0, 0.8) +
    pane(-66, -24, 132, 104, come(times(7, (index) => box(-64, -22 + index * 14, 128, 14, 1, index % 2 ? "#aeb8c6" : GREY, 'stroke-width="3"')) + at(0, 26, face({ size: 8, eyes: "shut", mouth: "flat" })), { y: -104, after: 0.5, takes: 0.7, ease: "cubic-bezier(.5,0,.9,1)" })) +
    stripes + box(-74, -72, 148, 14, 3, GOLD) + times(3, (index) => at(52 + index * 15, -80 + index * -4, swing(text("z", 0, 0, 20 + index * 6, WHITE), { y: -6, o: 0.3, after: index * 0.25 }))),
  hole_in_one: ({ hero }) =>
    path("M-124 78V50Q-60 22 0 40T124 36V78Z", LEAF) + oval(34, 50, 24, 8, INK) + line("M34 50V-76", INK, 9) + line("M34 50V-76", WHITE, 3) + at(34, -76, swing(path("M0 0L-54 18L0 36Z", RED) + label("1", -17, 26, 20, WHITE), { r: -7, takes: 0.5 })) +
    at(34, 46, travel(circle(0, 0, 11, WHITE) + circle(-3, -3, 1, GREY) + circle(4, 0, 1, GREY) + circle(-1, 4, 1, GREY), { x1: -150, y1: -30, x2: -84, y2: -84, x3: -20, y3: -6, takes: 1 })) + path("M10 51Q34 66 58 51V60Q34 74 10 60Z", LEAF, PLAIN) +
    at(-82, 60, hero(BLUE, { arms: CHEERING, mouth: "grin", eyes: "happy" }), 0, 0.8) + times(3, (index) => at(34, 30, come(star((index - 1) * 34, -36 - (index % 2) * 14, 9), { s: 0, y: 30, after: 1 + index * 0.08 }))),
  bunker: ({ hero }) =>
    path("M-124 78Q-104 40 -52 48Q0 30 54 46Q104 40 124 78Z", "#f2cf8a") + path("M-6 48V4H8V-8H22V4H34V-8H48V4H62V48Z", "#e3b566") + path("M20 48V30Q28 18 36 30V48Z", BROWN) + line("M28 -8V-34") + swing(path("M28 -34L54 -26L28 -16Z", RED), { r: 2 }) +
    at(-52, 52, come(at(0, -88, hero(RED, { eyes: "dizzy", mouth: "wave" }), 180, 0.9), { y: -130, takes: 0.4 })) + times(4, (index) => at(-76 + index * 16, 44, come(circle(0, 0, 4, "#f2cf8a", 'stroke-width="2"'), { y: 24, after: 0.35 }))) + path("M-84 62Q-50 40 -18 62Q-50 74 -84 62Z", "#f2cf8a") + at(92, 56, line("M0 0L-14 -46", BROWN, 7) + path("M-10 -4L10 -10L14 14Q4 22 -4 14Z", BLUE)),
  home_run: ({ hero }) =>
    path("M-124 78V36Q0 6 124 36V78Z", LEAF) + path("M-40 78L0 34L40 78Z", "#d9a066") + at(-34, 74, hero(BLUE, { mouth: "grin", look: [1, -1], arms: arms([20, -48], [24, -40]), hat: path("M-16 6Q-16 -12 0 -12T16 6H32Q30 0 16 0", RED) }), 0, 1) +
    at(-10, 34, come(path("M-4 6L42 -56Q54 -62 58 -52T10 14Z", BROWN), { r: -150, takes: 0.35, after: 0.2 })) +
    at(74, -58, come(swing(circle(0, 0, 17, WHITE) + line("M-10 -13Q-2 0 -10 13M10 -13Q2 0 10 13", RED, 3), { r: 12 }), { x: -70, y: 88, s: 0.4, after: 0.45, takes: 0.7 })) + line("M20 10L56 -38", WHITE, 4).replace("/>", ' stroke-dasharray="3 11"/>') + star(100, -20, 10) + star(40, -78, 8),
  diet: () =>
    oval(0, 34, 104, 40, WHITE) + oval(0, 32, 76, 27, "#eef2f7") +
    path("M0 -10A54 44 0 0 0 0 78Z".replace("78", "62"), "#e2a55e") + path("M0 -2A44 35 0 0 0 0 54Z", GOLD, PLAIN) + circle(-18, 14, 7, RED, 'stroke-width="3"') + circle(-26, 34, 7, RED, 'stroke-width="3"') + circle(-10, 42, 6, RED, 'stroke-width="3"') + at(-20, 26, "") +
    at(2, 0, travel(path("M0 -10A54 44 0 0 1 0 62Z", "#e2a55e") + path("M0 -2A44 35 0 0 1 0 54Z", GOLD, PLAIN) + circle(16, 16, 7, RED, 'stroke-width="3"') + circle(22, 38, 7, RED, 'stroke-width="3"') + at(24, 27, face({ size: 4.5, eyes: "happy", mouth: "grin" })) + line("M12 -8L6 -34M34 -4L46 -26", INK, 4) + "", { x3: 0, x2: 0, takes: 0.5 })).replace(/^<g/, '<g opacity="1"').replace("translate(2 0)", "translate(58 -34) rotate(16)") +
    at(-96, -22, come(line("M0 -40V44M-9 -40V-20Q-9 -10 0 -10T9 -20V-40", INK, 9) + line("M0 -40V44M-9 -40V-20Q-9 -10 0 -10T9 -20V-40", GREY, 4), { y: -90 }), 8),
  revenge: ({ hero }) =>
    oval(0, 66, 92, 13, WHITE) + path("M-66 60V16L62 -4V60Z", PINK) + path("M-66 16L20 -26Q58 -30 62 -4Z", WHITE) + path("M-66 36L62 24V36L-66 48Z", RED) + at(6, 34, "") + path("M-66 16Q-60 30 -50 14Q-42 30 -30 11Q-22 27 -8 7Q2 24 14 4Q26 20 38 0Q52 14 62 -4L20 -26Z", WHITE) +
    at(22, -14, come(swing(hero(RED, { mouth: "grin", look: [-1, 0], arms: arms([-28, -52], [28, -52]), hat: path("M-15 6Q-24 -12 -12 -20Q-10 -6 -3 2ZM15 6Q24 -12 12 -20Q10 -6 3 2Z", RED) }), { r: 8, takes: 0.5 }), { y: -140, takes: 0.4, after: 0.2 }), 0, 0.86) + circle(-26, 0, 10, RED) + line("M-26 -10Q-26 -22 -16 -24", GREEN, 4) + shine(-86, -34) + shine(88, -10, 0.8),
  own_goal: ({ hero }) =>
    path("M-96 78V-52H96V78", "none", 'stroke="#fff" stroke-width="9"') + times(9, (index) => line(`M${-80 + index * 20} -48V74`, "#ffffff88", 2)) + times(5, (index) => line(`M-92 ${-28 + index * 22}H92`, "#ffffff88", 2)) + path("M-124 78H124V86H-124Z", GREEN) +
    at(-34, 76, swing(hero(GOLD, { arms: arms([-32, -42], [32, -42]), mouth: "wave", look: [1, 0] }), { y: -4, takes: 0.5 }), 0, 1.05) + at(46, 58, come(circle(0, 0, 20, WHITE) + path("M0 -9L9 -2L5 8H-5L-9 -2Z", INK) + line("M0 -9V-19M9 -2L18 -7M5 8L11 16M-5 8L-11 16M-9 -2L-18 -7", INK, 3), { x: -170, y: -60, r: -500, takes: 0.7, ease: "cubic-bezier(.3,.8,.5,1.2)" })),
  nine_lives: () =>
    line("M-128 36Q0 52 128 36", INK, 5) +
    at(0, 42, swing(
      line("M-84 -46L84 -56", BROWN, 7) + path("M-22 0C-30 -28 -22 -44 -24 -72L-12 -62H12L24 -72C22 -44 30 -28 22 0Z", "#3b4354") + path("M-10 0Q-14 -26 0 -30T10 0Z", GREY, PLAIN) + at(0, -46, face({ size: 6.5, mouth: "wave", look: [0, 1] })) + line("M22 -6Q50 -10 46 -30T62 -40", INK, 7) + circle(-22, -48, 5, "#3b4354") + circle(22, -51, 5, "#3b4354"),
      { r: 11, takes: 0.8 }), -6) + at(72, -52, swing(heart(0, 0, 21), { s: 1.25, takes: 0.4 })) + at(-78, -40, swing(heart(0, 0, 13, PINK), { s: 1.25, takes: 0.4, after: 0.2 })),
  back_to_start: ({ hero }) =>
    box(-124, 20, 90, 58, 2, BROWN) + box(38, 20, 90, 58, 2, BROWN) + line("M-34 20L-28 66M38 20L32 66", INK, 9) + box(-114, -58, 66, 40, 5, GOLD) + label("START", -81, -32, 18) + line("M-81 -18V20", INK, 6) +
    at(2, 78, travel(at(0, 0, hero(BLUE, { arms: arms([-30, -66], [30, -66]), mouth: "oh", eyes: "open", look: [0, 1] }), 0, 0.95), { y1: -62, y2: -72, y3: -66, takes: 1.2 })) + at(72, -20, come(loud("0", 0, 0, 54), { s: 0, after: 1.1 })) + path("M-30 66H34V90H-30Z", INK, PLAIN),
  seven_leagues: () =>
    path("M-128 78Q-90 40 -50 64Q0 34 44 62Q90 40 128 78Z", LEAF) +
    [[-42, 0, RED], [38, 0.3, BLUE]].map(([x, after, color]) => at(x, 56, swing(path("M-22 -72H16V-22Q50 -20 48 4H-22Z", color) + box(-26, -80, 46, 15, 5, CREAM) + path("M-22 4H50V12H-22Z", INK) + star(-3, -42, 9) + at(26, -6, face({ size: 3.5, eyes: "happy", low: 6 })), { y: -34, r: -14, takes: 0.6, after: -after }))).join("") + at(-104, -20, speed(0, 0)) + star(96, -56, 10) + star(74, -80, 7),
  // Psst.
  pi: ({ hero }) =>
    box(-92, -86, 184, 128, 5, BROWN) + box(-82, -76, 164, 108, 2, "#1f5a43") + drawn("M-60 -40Q-52 -56 -38 -54H12M-36 -54Q-38 -20 -50 -6M-6 -54Q-10 -14 6 -8", 260, { color: WHITE, width: 8, after: 0.2, takes: 0.9 }) + come(text("3,14…", -68, 24, 25, WHITE), { o: 0, after: 0.9 }) +
    at(72, 78, swing(hero(RED, { mouth: "smile", look: [-1, 0], arms: arms([-40, -56], [20, -20]) }) + circle(-6, -48, 8, "#ffffff44", 'stroke-width="3"') + circle(6.5, -48, 8, "#ffffff44", 'stroke-width="3"') + path("M-14 -62Q-22 -74 -8 -72Q0 -82 8 -72Q22 -74 14 -62Z", WHITE, 'stroke-width="3"'), { r: -5, takes: 0.6 }), 0, 1.1),
  answer: ({ value }) =>
    box(-76, -80, 152, 112, 10, "#d7dde6") + box(-62, -66, 124, 82, 6, "#12324a") + path("M-26 32H26L34 56H-34Z", GREY) + box(-66, 56, 132, 20, 5, "#d7dde6") + times(6, (index) => line(`M${-50 + index * 18} 66H${-42 + index * 18}`, INK, 4)) +
    at(-30, -36, face({ size: 8, look: [1, -1], mouth: "smile", eyes: "happy" })) + times(3, (index) => at(12 + index * 15, -28, travel(circle(0, 0, 4.5, "#43e07c", PLAIN), { y1: 0, y2: -9, y3: 0, takes: 0.6, after: index * 0.12 }))).replace(/^/, '<g class="think">') + "</g>" + come(box(2, -52, 56, 46, 3, "#12324a", PLAIN) + label(value ?? 42, 28, -15, 44, "#43e07c"), { o: 0, after: 1, takes: 0.1 }) + line("M0 -80V-94") + swing(circle(0, -96, 5, RED), { o: 0.3, takes: 0.7 }),
  jackpot: () =>
    path("M-84 78V-34Q-84 -86 0 -86T84 -34V78Z", RED) + path("M-60 -44Q-40 -72 0 -72T60 -44Z", GOLD) + star(0, -54, 11, WHITE) + box(-70, -32, 140, 60, 6, INK) +
    times(3, (index) => at(-44 + index * 44, -2, box(-19, -24, 38, 48, 3, WHITE) + pane(-17, -22, 34, 44, come(label("7", 0, 15, 42, RED) + label("★", 0, -34, 30, GOLD) + label("7", 0, -82, 42, BLUE) + label("♥", 0, -130, 34, PINK) + label("7", 0, -178, 42, GREEN), { y: 178, takes: 0.6 + index * 0.4, ease: "cubic-bezier(.2,.7,.4,1.1)" })))) +
    box(-50, 42, 100, 22, 4, "#a71d2a") + times(5, (index) => at(-34 + index * 17, 66, come(circle(0, 0, 10, GOLD), { y: -26, s: 0, after: 1.5 + index * 0.07 }))) + at(84, 14, come(line("M0 0H16V-44", INK, 8) + circle(16, -52, 11, GOLD), { r: 50, takes: 0.5 })),
  thirteen: () =>
    circle(-66, -48, 26, "#fff3b0") + line("M-124 62H124", INK, 6) +
    come(swing(path("M-60 60V20Q-60 -10 -28 -8H20V60H4V34H-40V60Z", "#2b3140") + at(-56, 6, swing(path("M6 4Q-24 -14 -10 -52Q-2 -58 0 -48Q-6 -20 14 -8Z", "#2b3140"), { r: 16, takes: 0.6 })) + path("M-2 -8C-8 -30 0 -40 -2 -62L14 -50H38L54 -62C52 -38 60 -28 52 -8Q26 10 -2 -8Z", "#2b3140") + at(26, -30, face({ size: 8, look: [1, 0], mouth: "wave" }).replace(new RegExp(`stroke="${INK}"`, "g"), 'stroke="#fff"')) + at(27, 4, box(-24, -5, 48, 9, 4, RED) + circle(0, 10, 9, GOLD) + ""), { y: -4, takes: 0.4 }), { x: -190, takes: 1.3, ease: "steps(9)" }) +
    at(84, 56, come([45, 135, 225, 315].map((angle) => at(0, -26, heart4(), angle)).join("") + line("M0 -26Q4 -8 0 4", GREEN, 5), { s: 0, after: 1 })) + at(84, -42, swing(loud("13", 0, 0, 40), { r: 9 })),
  advent: ({ hero }) =>
    times(12, (index) => at(-110 + ((index * 67) % 220), -80 + ((index * 41) % 130), swing(circle(0, 0, 3 + (index % 3), WHITE, PLAIN), { y: 20, x: 6, takes: 1.6, after: -index * 0.3 }))) +
    path("M-124 78Q-60 56 0 66T124 62V78Z", WHITE) + box(-50, -56, 100, 124, 5, GREEN) + box(-38, -44, 76, 100, 3, "#ffe9a8") + at(0, 54, come(swing(hero(RED, { eyes: "happy", mouth: "grin", arms: arms([-26, -58], [26, -58]), hat: path("M-19 4Q-16 -30 14 -34Q26 -28 24 -12Q14 -20 19 4Z", RED) + box(-22, 0, 44, 10, 5, WHITE) + circle(24, -10, 7, WHITE) }), { r: 7, takes: 0.5 }), { y: 60, s: 0.6, after: 0.4 }), 0, 0.9) +
    come(path("M-38 -44L-92 -54V66L-38 56Z", RED) + label("24", -65, 14, 34, WHITE), { x: 54, after: 0.2, takes: 0.4, ease: "ease-out" }) + star(0, -72, 14),
  night_owl: () =>
    path("M-124 -86H124V78H-124Z", "#1b2347", PLAIN).replace("M-124 -86H124V78H-124Z", "M-103 0A103 103 0 0 1 103 0Q100 60 60 82H-60Q-100 60 -103 0Z") + path("M66 -72A26 26 0 1 0 86 -34A30 30 0 0 1 66 -72Z", "#fff3b0") + [[-70, -36], [-40, -74], [20, -84], [-86, 6]].map(([x, y], index) => at(x, y, swing(star(0, 0, 7), { s: 0.4, after: index * 0.2 }))).join("") +
    line("M-112 60Q0 48 112 60", BROWN, 11) + at(0, 54, swing(path("M-38 0C-54 -40 -44 -66 -42 -86L-20 -74H20L42 -86C44 -66 54 -40 38 0Q0 14 -38 0Z", BROWN) + path("M-22 0Q-24 -30 0 -30T22 0Q0 8 -22 0Z", CREAM) + circle(-17, -48, 17, CREAM) + circle(17, -48, 17, CREAM) + swing(circle(-17, -48, 8, INK) + circle(17, -48, 8, INK) + circle(-14, -51, 2.5, WHITE, PLAIN) + circle(20, -51, 2.5, WHITE, PLAIN), { x: 4, takes: 1.2 }) + path("M-6 -38H6L0 -26Z", ORANGE) + path("M-34 -76Q-8 -112 26 -104Q40 -98 44 -84Q24 -94 34 -74Z", BLUE) + circle(44, -80, 7, WHITE) + line("M-14 6V14M14 6V14", ORANGE, 6), { r: 5, takes: 1 })),
  // A trick of a later release.
  surprise: ({ hero }) =>
    path("M-46 78V16H46V78Z", RED) + path("M-9 16H9V78H-9Z", GOLD) + at(0, 14, come(swing(hero(BLUE, { arms: CHEERING, mouth: "grin", eyes: "happy" }), { r: 8, takes: 0.5 }), { y: 70, after: 0.3 })) + path("M-46 34H46V78H-46Z", RED) + path("M-9 34H9V78H-9Z", GOLD) + at(-54, 16, come(box(0, -16, 108, 18, 3, RED), { r: 0, y: 0, takes: 0.3 }), -28) + times(6, (index) => at(0, -20, come(star(-86 + index * 34, -34 - (index % 2) * 20, 8), { x: 60 - index * 24, y: 60, s: 0, after: 0.4 + index * 0.05 }))),
};
function heart4() {
  return path("M0 0C-22 -10 -14 -26 0 -18C14 -26 22 -10 0 0Z", GREEN, 'stroke-width="3"');
}
