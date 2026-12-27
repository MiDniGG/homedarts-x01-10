/*
 * The keypad: its keys, the board to tap with its zoom, and the score of a whole visit.
 */

import { escapeHtml, fill } from "./texts.js";
import { boardSvg, fmt, NORM, numbersSvg, R } from "./board.js";
import { UNDO_ICON } from "./styles.js";
import { avatarHtml } from "./entities.js";
import { BOARD_NUMBERS, modeAtBoard, over, upScore } from "./games.js";

// Correcting and entering darts ---------------------------------------------------

// The bed a pad button enters: S20, D16, T19, 25, BULL or MISS.
export const padBed = (multiplier, number) => `${"SDT"[multiplier - 1]}${number}`;
// The pad's board: the dartboard with its surround, in millimetres.
export const PAD_VIEW = 2 * (R.board + 5);

// On a small screen the board to tap opens this much larger around where the board
// saw the dart being corrected; two fingers zoom up to the most. The loupe under a
// finger shows the board that much larger again.
export const PAD_ZOOM = 2.5;
export const PAD_ZOOM_MOST = 5;
export const LOUPE_ZOOM = 2.5;
// A card narrower than this, or a screen lower, as a phone on its side, is a small screen.
export const PAD_SMALL = 600;

// The views of the keypad as icons, which a narrow pad shows instead of their names: the
// keys as the dots of a keypad, the board as its rings and the score of a visit as a sum.
const VIEW_ICONS = {
  keys:
    `<svg viewBox="0 0 24 24" aria-hidden="true"><g class="dots">` +
    [6, 12, 18].flatMap((y) => [6, 12, 18].map((x) => `<circle cx="${x}" cy="${y}" r="2"/>`)).join("") +
    `</g></svg>`,
  board: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle class="dots" cx="12" cy="12" r="1.3"/></svg>`,
  score: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.5 7V4.5h-11l6.5 7.5-6.5 7.5h11V17"/></svg>`,
};

// The part of the pad's board in sight: all of it, or, zoomed in with `zoom` as
// { scale, x, y }, the square of that scale around x and y in millimetres of the
// drawing (y points down), kept on the board.
export function padViewBox(zoom) {
  const half = PAD_VIEW / 2;
  if (!(zoom?.scale > 1)) return { x: -half, y: -half, size: PAD_VIEW };
  const size = PAD_VIEW / Math.min(zoom.scale, PAD_ZOOM_MOST);
  const middle = (value) => Math.min(Math.max(Number.isFinite(value) ? value : 0, size / 2 - half), half - size / 2);
  return { x: middle(zoom.x) - size / 2, y: middle(zoom.y) - size / 2, size };
}
export const viewBoxText = (view) => [view.x, view.y, view.size, view.size].map(fmt).join(" ");

// Where a point of the screen lies on the drawing of the pad's board, in millimetres.
// The board is drawn square in the middle of its element; a board that is not laid
// out has no point.
export function boardPoint(svg, event, view) {
  const rect = svg.getBoundingClientRect();
  const scale = Math.min(rect.width, rect.height) / view.size;
  if (!(scale > 0)) return null;
  return [
    view.x + view.size / 2 + (event.clientX - rect.left - rect.width / 2) / scale,
    view.y + view.size / 2 + (event.clientY - rect.top - rect.height / 2) / scale,
  ];
}

// Where a tap on the pad's board lands, as the board reports positions: 1 is the
// outer edge of the double ring and y points to the 20.
export function boardSpot(svg, event, view = padViewBox(null)) {
  const point = boardPoint(svg, event, view);
  if (!point) return null;
  const round = (value) => Math.round(value * 1000) / 1000 || 0;
  return [round(point[0] / NORM), round(-point[1] / NORM)];
}

// The pad's board: a tap says where the dart is, and the bed follows from it. The
// darts of the visit show where they are; the dart being corrected, where the board
// saw it.
function padBoardHtml(pad, ui) {
  const { t } = ui;
  const view = padViewBox(pad.zoom);
  // Pins keep their size on the screen when the board is zoomed in.
  const size = view.size / PAD_VIEW;
  const pins = pad.pins
    .map(({ x, y, seen }) => {
      const at = `cx="${fmt(x * NORM)}" cy="${fmt(-y * NORM)}"`;
      return seen
        ? `<circle class="spot seen" ${at} r="${fmt(13 * size)}"><title>${escapeHtml(t("pad_seen"))}</title></circle>`
        : `<circle class="spot" ${at} r="${fmt(8 * size)}"/>`;
    })
    .join("");
  const off = pad.disabled || pad.full;
  return (
    `<svg class="pad-board${off ? " disabled" : ""}"${off ? "" : ` data-pad="spot"`}` +
    ` viewBox="${viewBoxText(view)}" role="img" aria-label="${escapeHtml(t("pad_spot"))}">` +
    `<g class="face">${boardSvg("classic")}</g><g class="numbers">${numbersSvg("classic")}</g>${pins}</svg>` +
    `<div class="pad-hint" aria-hidden="true">${escapeHtml(t("pad_spot_hint"))}</div>`
  );
}

// Score of a visit -------------------------------------------------------------------

// The beds a dart of a visit entered as its score can hit, as the integration makes its
// darts up: their points and whether they are a double or a treble. A miss, the bulls,
// and the single, double and treble of every number; with the bull mode 50/50, the
// outer bull scores what the bullseye does, which stands for both.
const SCORE_BEDS = [
  { points: 0, double: false, treble: false },
  { points: 25, double: false, treble: false, outer: true },
  { points: 50, double: true, treble: false },
  ...[...Array(20)].flatMap((_, index) =>
    [1, 2, 3].map((times) => ({ points: (index + 1) * times, double: times === 2, treble: times === 3 }))
  ),
];
const bedsByPoints = (beds) =>
  beds.reduce((found, bed) => found.set(bed.points, [...(found.get(bed.points) ?? []), bed]), new Map());
const SCORE_BULLS = {
  "25_50": { beds: SCORE_BEDS, byPoints: bedsByPoints(SCORE_BEDS) },
  "50_50": {
    beds: SCORE_BEDS.filter((bed) => !bed.outer),
    byPoints: bedsByPoints(SCORE_BEDS.filter((bed) => !bed.outer)),
  },
};

// Whether a dart opens or ends a leg with this In or Out mode: any dart straight, a
// double or the bullseye with double, and a treble as well with master.
const fitsMode = (dart, mode) => mode === "straight" || dart.double || (mode === "master" && dart.treble);

// How the darts of a visit end from what the player had, as the integration counts them:
// "bust" at a dart that goes below zero, leaves 1 with double or master out or reaches
// zero without the dart the Out mode needs, "won" at zero, and null where they leave the
// rest.
function visitOutcome(from, darts, out) {
  let left = from;
  for (const dart of darts) {
    left -= dart.points;
    if (left < 0 || (out !== "straight" && left === 1) || (left === 0 && !fitsMode(dart, out))) return "bust";
    if (left === 0) return "won";
  }
  return null;
}

// Whether some visit of `count` darts scores `points` and passes `test`, which tells by
// its darts, with the beds of the bull mode.
function someVisit(entry, count, points, test, chosen = []) {
  const { beds, byPoints } = SCORE_BULLS[entry.bull === "50_50" ? "50_50" : "25_50"];
  if (chosen.length === count - 1) return (byPoints.get(points) ?? []).some((dart) => test([...chosen, dart]));
  return beds.some((dart) => dart.points <= points && someVisit(entry, count, points - dart.points, test, [...chosen, dart]));
}

// Whether these darts can open the leg: while it waits for a double, or a double or a
// treble with master in, the first that scores is one.
function opens(entry, darts) {
  const first = darts.find((dart) => dart.points);
  return !entry.opening || !first || fitsMode(first, entry.opening);
}

// The fewest darts that check out what the player has left, or null where no visit can.
export function checkoutDarts(entry) {
  const wins = (darts) => opens(entry, darts) && visitOutcome(entry.from, darts, entry.out) === "won";
  return [1, 2, 3].find((count) => someVisit(entry, count, entry.from, wins)) ?? null;
}

// Whether a visit scores this from where the player stands, as the integration takes it:
// no three darts make 163, 166, 169, 172, 173, 175, 176, 178 or 179; while the leg waits
// for a double, the first dart that scores is one, so 1 or 180 don't open it; and more than
// is left busts only where no dart checks out on the way, as the first treble 20 of 180
// from 60 does without double out.
export function scorable(entry, points) {
  return someVisit(
    entry,
    3,
    points,
    (darts) => opens(entry, darts) && (points === entry.from || visitOutcome(entry.from, darts, entry.out) !== "won")
  );
}

// Whether the score typed can go in: OK and Enter wait for one that a visit scores.
export const scoreReady = (entry, typed) => typed !== "" && scorable(entry, Number(typed));

// The keypad takes the score of a visit in an X01 leg being played: what the player had
// before the visit, the Out mode, the In mode the leg waits for to open, if any, and the
// bull mode.
export function scoreEntry(view) {
  const practice = view.mode === "x01" ? view.practice : null;
  if (!practice || over(practice)) return null;
  return {
    from: practice.from,
    out: modeAtBoard(practice, "outMode"),
    opening: practice.opened ? null : modeAtBoard(practice, "inMode"),
    bull: practice.bullMode,
  };
}

// What a score says before it goes in: what it leaves, a checkout or a bust, or that no
// visit scores it. What the player has left busts where no checkout exists, such as 159
// with double out.
export function scoreHint(entry, points, t) {
  if (!scorable(entry, points)) return fill(t("score_impossible"), { score: points });
  if (points === entry.from && checkoutDarts(entry) !== null) return t("checkout");
  const left = entry.from - points;
  if (left < 0 || (entry.out !== "straight" && left <= 1)) return t("bust");
  return fill(t("setup_leave"), { leave: left });
}

// The darts of a visit thrown while one double, or the bullseye, would have ended the leg;
// those after a bust don't count.
function atDouble(from, darts) {
  let left = from;
  let count = 0;
  for (const dart of darts) {
    if (left < 2) break;
    if (left === 50 || (left <= 40 && left % 2 === 0)) count += 1;
    left -= dart.points;
  }
  return count;
}

// The most darts at a double of the visits of `count` darts that score this and end like this:
// 0 for 140 from 180, whose darts all go before a double is in reach, 1 for a checkout of 170.
function mostAtDouble(entry, count, points, won) {
  const thrown = (most) => (darts) =>
    opens(entry, darts) && (visitOutcome(entry.from, darts, entry.out) === "won") === won && atDouble(entry.from, darts) >= most;
  return counting(1, count).reverse().find((most) => someVisit(entry, count, points, thrown(most))) ?? 0;
}

const counting = (from, to) => [...Array(to - from + 1)].map((_, index) => from + index);

// What a score takes besides itself: the darts of a checkout and the darts at a double,
// asked where they can differ, with no more of them than such a visit can have. With the
// answers so far, the next question, or the data of homedarts.enter_visit once nothing is
// left to ask. A checkout goes in as one, so that the integration refuses it rather than
// book a bust where it can't check out.
export function scoreAnswer(entry, points, answers = {}) {
  const data = { score: points };
  const least = points === entry.from ? checkoutDarts(entry) : null;
  if (least !== null) {
    data.checkout = true;
    if (answers.darts === undefined && least < 3) return { ask: "darts", choices: counting(least, 3) };
    data.darts = answers.darts ?? 3;
    // Darts at a double count with double out alone.
    if (entry.out !== "double") return { data };
    if (answers.doubles === undefined) {
      const most = mostAtDouble(entry, data.darts, points, true);
      if (most > 1) return { ask: "doubles", choices: counting(1, most) };
    }
    data.darts_at_double = answers.doubles ?? 1;
    return { data };
  }
  // A visit that left a double in reach may have thrown at it; what is left where no double
  // finishes it, such as 159, goes in as it is and busts.
  if (entry.out === "double" && entry.from - points <= 50 && points !== entry.from) {
    if (answers.doubles === undefined) {
      const most = mostAtDouble(entry, 3, points, false);
      return most ? { ask: "doubles", choices: counting(0, most) } : { data };
    }
    data.darts_at_double = answers.doubles;
  }
  return { data };
}

// What the score view does, and Cancel, after which the pad keeps the keys of a keyboard.
export const SCORE_ACTIONS = ["score", "digit", "erase", "enter", "answer", "cancel"];
// Those of them that enter one, which nothing does after a bust.
export const SCORE_KEYS = ["digit", "erase", "enter", "answer"];

// The score view of the keypad, in the pad's head the score typed so far with what it
// leaves, or the question after it; below, the digits in four rows of three, as tall as
// the numbers of the keys, or the answers and Cancel in the same four rows, so the pad
// keeps its height whatever it shows.
function padScoreHtml(pad, ui, button) {
  const { t } = ui;
  const score = pad.score;
  if (score.ask) {
    const span = 12 / score.ask.choices.length;
    const answers = score.ask.choices
      .map((count) => button("answer", count, String(count), ` class="digit answer" style="--span:${span}"`))
      .join("");
    return (
      `<div class="pad-score">${answers}` +
      `${button("cancel", undefined, escapeHtml(t("pad_cancel")), ` class="secondary ask-cancel" style="--span:12"`)}</div>`
    );
  }
  const digit = (value) => button("digit", value, value, ` class="digit"`);
  const keys = [
    ..."123456789".split("").map(digit),
    button("erase", undefined, "⌫", ` class="digit" aria-label="${escapeHtml(t("score_erase"))}"`, !score.typed),
    digit("0"),
    button("enter", undefined, escapeHtml(t("score_enter")), ` class="digit enter"`, !score.ready),
  ].join("");
  return `<div class="pad-score">${keys}</div>`;
}

// What the head of the score view says: the score typed and what it leaves, or the
// question after it.
function padScoreLine(pad, ui) {
  const { t } = ui;
  const score = pad.score;
  if (score.ask) {
    return `<span class="score-line ask">${escapeHtml(t(score.ask.ask === "darts" ? "score_darts" : "score_doubles"))}</span>`;
  }
  return (
    `<span class="score-line"><span class="typed">${escapeHtml(score.typed || "–")}</span>` +
    `<span class="muted">${escapeHtml(score.hint)}</span></span>`
  );
}

// The pad of the scoreboard: single, double or treble, the numbers, the bulls
// and a miss. It corrects a dart of the visit, or enters darts by hand with
// the next player and, on the live card, the undo of the last visits, which need a
// second tap. The undo key keeps its place while there is nothing to undo.
export function padHtml(pad, ui) {
  const { t } = ui;
  const button = (action, value, content, extra = "", off = false) =>
    `<button type="button" data-pad="${action}"${value === undefined ? "" : ` data-value="${escapeHtml(value)}"`}` +
    ` data-focus="${escapeHtml(`${action}:${value ?? ""}`)}"` +
    `${(pad.disabled && action !== "cancel") || off || (pad.full && ["bed", "multiplier"].includes(action)) || (pad.bust && SCORE_KEYS.includes(action)) ? " disabled" : ""}${extra}>${content}</button>`;
  const title = pad.dart
    ? fill(t("correct_title"), { dart: pad.dart })
    : pad.add
      ? fill(t("add_title"), { dart: pad.add })
      : pad.score
        ? t("score_title")
        : t("enter_title");
  const multipliers = [
    [1, "pad_single"],
    [2, "pad_double"],
    [3, "pad_treble"],
  ]
    .map(([multiplier, name]) =>
      button(
        "multiplier",
        multiplier,
        `<span aria-hidden="true">${"SDT"[multiplier - 1]}</span><small>${escapeHtml(t(name))}</small>`,
        ` class="multiplier" aria-pressed="${pad.multiplier === multiplier}"`
      )
    )
    .join("");
  const numbers = BOARD_NUMBERS.map((number) =>
    button("bed", padBed(pad.multiplier, number), String(number), ` class="pad-number"`)
  ).join("");
  const bulls = [
    button("bed", "25", "25", ` class="bull"`),
    button("bed", "BULL", "Bull", ` class="bull"`),
    button("bed", "MISS", escapeHtml(t("miss")), ` class="miss"`),
  ].join("");
  const confirm = (action, key) => escapeHtml(t(pad.confirm === action ? "confirm" : key));
  // The player whose turn it is next is named with the picture, where that is known.
  const next = () =>
    pad.up && pad.confirm !== "next"
      ? `<span class="up">${avatarHtml(pad.up.picture)}${escapeHtml(fill(t("next_name"), { name: pad.up.name }))}</span>`
      : confirm("next", pad.next ?? "next_player");
  const confirming = (action) => (pad.confirm === action ? " confirm" : "");
  // A dart the board saw twice, or a miss it read at the takeout, comes out with a second tap.
  const cancel = button("cancel", undefined, escapeHtml(t("pad_cancel")), ` class="secondary"`);
  const actions = pad.dart
    ? button("remove", undefined, confirm("remove", "remove_dart"), ` class="secondary${confirming("remove")}"`) + cancel
    : pad.add
      ? cancel
      : (pad.next === null ? "" : button("next", undefined, next(), ` class="secondary${pad.full ? " go" : ""}${confirming("next")}"`)) +
      (pad.undo === undefined
        ? ""
        : button(
            "undo",
            undefined,
            `${UNDO_ICON} ${confirm("undo", "undo_visit")}`,
            ` class="secondary${confirming("undo")}" title="${escapeHtml(t("undo_hint"))}"`,
            !pad.undo
          ));
  // The board instead of the keys, for the spot where the dart is.
  // The keys or the board, one of the two, as the segmented control of every card.
  // In an X01 leg, the keypad also takes the score of a visit.
  // A narrow pad shows the views as icons, so they keep a line with S, D and T.
  const viewButton = (action, label, pressed) => {
    const name = escapeHtml(t(label));
    return button(
      action,
      undefined,
      `${VIEW_ICONS[action]}<span class="view-name">${name}</span>`,
      ` aria-pressed="${pressed}" aria-label="${name}"`
    );
  };
  const view =
    `<div class="segmented view" role="group" aria-label="${escapeHtml(t("pad_view"))}">` +
    viewButton("keys", "pad_keys", pad.board !== true && !pad.score) +
    viewButton("board", "pad_board", pad.board === true) +
    (pad.scoreable ? viewButton("score", "pad_score", Boolean(pad.score)) : "") +
    `</div>`;
  // On the board, a switch between the whole board and its part around the dart: a
  // magnifier with a plus zooms in, one with a minus shows all of it.
  const zoomed = padViewBox(pad.zoom).size < PAD_VIEW;
  const magnifier =
    `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/>` +
    `<path d="M14.5 14.5 20 20M7 10h6${zoomed ? "" : "M10 7v6"}"/></svg>`;
  const zoom = pad.board
    ? button(
        "zoom",
        undefined,
        magnifier,
        ` class="zoom" aria-pressed="${zoomed}" aria-label="${escapeHtml(t("pad_zoom"))}"` +
          ` title="${escapeHtml(t(zoomed ? "pad_whole" : "pad_zoom"))}"`
      )
    : "";
  const body = pad.board
    ? padBoardHtml(pad, ui)
    : pad.score
      ? padScoreHtml(pad, ui, button)
      : `<div class="pad-numbers">${numbers}</div>`;
  const keys = !pad.board && !pad.score;
  // The pad itself takes the focus where a key that had it goes away, so that the keys
  // of a keyboard keep reaching it; the Tab key passes it by.
  return (
    `<section class="pad${pad.dart ? " correcting" : ""}${pad.board ? " on-board" : ""}${pad.score ? " on-score" : ""}"` +
    ` tabindex="-1" data-focus="pad" aria-label="${escapeHtml(title)}">` +
    `<div class="pad-head"><span class="section-label">${escapeHtml(title)}</span>` +
    `${keys ? multipliers : ""}${pad.score ? padScoreLine(pad, ui) : ""}${zoom}${view}</div>` +
    (pad.disabled ? `<p class="pad-hint pad-wait">${escapeHtml(t("pad_bot_wait"))}</p>` : "") +
    `${body}<div class="pad-extra">${keys ? bulls : ""}${actions}</div></section>`
  );
}

// While the bot is at the board, its darts count; nobody enters or corrects any.
export function botAtBoard(view) {
  const game = view.practice ?? view.cricket ?? view.party ?? null;
  const thrower = view.bullOff?.throws.find((item) => item.player === view.bullOff.player);
  return Boolean((game ? upScore(game) : thrower)?.bot);
}
