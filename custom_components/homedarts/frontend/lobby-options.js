/*
 * The rules that a game can be played by, for the new game screen and for a page of a skin:
 * what each can be, what is usual, and half a sentence that says what it means to somebody
 * who has never played darts. The one that most depends on the game shows below it; the
 * others wait behind one line, which says what of them isn't as usual.
 */

import { BULL_MODES, inModeOf, OPEN_GAMES, outModeOf, X01_MODES } from "./games.js";
import { lastOf } from "./older-browsers.js";
import { cueHtml } from "./styles.js";
import { escapeHtml, fill } from "./texts.js";

// The round limit of X01 in the steps the screen offers, 0 for none, up to 50.
const ROUND_LIMITS = [0, 5, 10, 15, 20, 30, 50];
const COUNT_UP_ROUNDS = [1, 3, 5, 8, 10, 12, 15, 20];
const GOTCHA_TARGETS = [101, 201, 301, 401, 501, 601, 701, 801, 901, 1001];
const ON_OFF = [false, true];

// What can be chosen, by the names of start_game, in the order of the screen. `page` is the
// name for a page of a skin, `kind` how the screen shows it, `main` that it shows below the
// game, `label` its text where that has another name, and `fits` which games have it.
const x01 = ({ rules }) => rules.x01;
const only = (id) => ({ game }) => game === id;
const OPTIONS = {
  target_score: { page: "targetScore", kind: "step", main: true, values: GOTCHA_TARGETS, usual: 301, fits: only("gotcha") },
  out_mode: {
    ...{ page: "out", kind: "pick", main: true, values: X01_MODES, usual: "double" },
    fits: ({ rules, game }) => rules.x01 || game === "gotcha",
  },
  holes: { page: "holes", kind: "pick", main: true, values: [9, 18], usual: 9, fits: only("golf") },
  rounds: { page: "countUpRounds", kind: "step", main: true, values: COUNT_UP_ROUNDS, usual: 8, fits: only("count_up") },
  order: {
    ...{ page: "order", kind: "pick", main: true, values: ["ascending", "descending", "random"], usual: "ascending" },
    fits: only("round_the_world"),
  },
  halve_on_miss: { page: "halveOnMiss", kind: "toggle", main: true, values: ON_OFF, usual: true, fits: only("bermuda") },
  three_in_a_bed: {
    ...{ page: "threeInABed", label: "three_in_a_bed", kind: "toggle", main: true, values: ON_OFF, usual: true },
    fits: only("wild_mouse"),
  },
  in_mode: { page: "in", kind: "pick", values: X01_MODES, usual: "straight", fits: x01 },
  bull_mode: { page: "outerBull", kind: "pick", values: BULL_MODES, usual: "25_50", fits: x01 },
  max_rounds: { page: "rounds", kind: "step", values: ROUND_LIMITS, usual: 0, fits: x01 },
  last_round: {
    ...{ page: "lastRound", label: "last_round", kind: "toggle", values: ON_OFF, usual: false },
    // Against the bot, a leg always has one.
    fits: ({ game, bot }) => OPEN_GAMES.includes(game) && !bot,
  },
  bull_off: { page: "bullOff", label: "bull_off", kind: "toggle", values: ON_OFF, usual: false, fits: () => true },
  bull_off_distance: { label: "bull_off_distance", kind: "toggle", values: ON_OFF, usual: false, fits: () => true },
  own_starts: { kind: "toggle", values: ON_OFF, usual: false, fits: x01 },
  fair_start: { label: "fair_start", kind: "toggle", values: ON_OFF, usual: false, fits: x01 },
};
// Those of the party games are on the board only in versions that have an entity for each.
const PARTY_OPTIONS = ["holes", "rounds", "target_score", "order", "halve_on_miss", "last_round"];
// A tournament plays straight or double in and out, the bull 25/50 and no round limit.
const NO_TOURNAMENT = ["bull_mode", "max_rounds", ...PARTY_OPTIONS, "three_in_a_bed"];

const clamped = (value, values, usual) =>
  Number.isInteger(value) ? Math.min(Math.max(value, values[0]), lastOf(values)) : usual;

// The rules as the board has them, each as usual where it has none.
export const boardOptions = (board) => ({
  in_mode: inModeOf(board),
  out_mode: outModeOf(board),
  bull_mode: board.bull_mode === "50_50" ? "50_50" : "25_50",
  max_rounds: clamped(board.max_rounds, ROUND_LIMITS, 0),
  bull_off: board.bull_off === true,
  bull_off_distance: board.bull_off_distance === true,
  three_in_a_bed: board.three_in_a_bed !== false,
  // Whether every player has a start score of their own to set, and whether all of them come
  // from the averages.
  own_starts: false,
  fair_start: false,
  last_round: board.last_round === true,
  ...partyOptions(board),
});

const partyOptions = ({ holes, rounds, target_score: target, order, halve_on_miss: halve }) => ({
  holes: OPTIONS.holes.values.includes(holes) ? holes : OPTIONS.holes.usual,
  rounds: clamped(rounds, COUNT_UP_ROUNDS, OPTIONS.rounds.usual),
  target_score: clamped(target, GOTCHA_TARGETS, OPTIONS.target_score.usual),
  order: OPTIONS.order.values.includes(order) ? order : OPTIONS.order.usual,
  halve_on_miss: halve !== false,
});

// What a choice can set of the rules: `match` says whether more than one plays, `bot` whether the
// bot is among them, and the others what the board has.
export function rulesToChoose(choice, rules, { match, bot = false, distance, bed, party = [] }) {
  const missing = [
    ...(match ? [] : ["bull_off", "bull_off_distance"]),
    ...(distance && choice.bull_off ? [] : ["bull_off_distance"]),
    ...(bed ? [] : ["three_in_a_bed"]),
    ...PARTY_OPTIONS.filter((key) => !party.includes(key)),
    ...(choice.tournament ? NO_TOURNAMENT : []),
  ];
  return Object.keys(OPTIONS).filter((key) => !missing.includes(key) && OPTIONS[key].fits({ rules, game: choice.game, bot }));
}

// The fields of start_game for the rules of a party game that the board has.
export const partyRules = (choice, rules, bot, party = []) =>
  PARTY_OPTIONS.reduce(
    (data, key) =>
      party.includes(key) && OPTIONS[key].fits({ rules, game: choice.game, bot })
        ? { ...data, [key]: key === "holes" ? String(choice[key]) : choice[key] }
        : data,
    {}
  );

// The rules after a tap on one: another value, or the next one up or down, where a number of
// the board between the steps goes to its neighbours. Null for what is no rule.
export function optionChange(choice, action, value) {
  const { kind, values } = OPTIONS[action] ?? {};
  if (action === "toggle") return OPTIONS[value]?.kind === "toggle" ? { [value]: !choice[value] } : null;
  if (kind === "step") {
    const further = values.filter((step) => (Number(value) > 0 ? step > choice[action] : step < choice[action]));
    return { [action]: (Number(value) > 0 ? further[0] : lastOf(further)) ?? choice[action] };
  }
  if (kind !== "pick") return null;
  const picked = values.find((item) => String(item) === String(value));
  const allowed = picked !== undefined && !(choice.tournament && picked === "master");
  return allowed ? { [action]: picked } : {};
}

const labelOf = (key, t) => t(OPTIONS[key].label ?? `lobby_${key}`);

// A value in a word or a number.
function wordOf(key, value, t) {
  if (key === "bull_mode") return value.replace("_", "/");
  if (key === "max_rounds" && !value) return t("lobby_no_limit");
  return typeof value === "string" ? t(`lobby_${value}`) : String(value);
}

// What a value means, in half a sentence.
function aboutOf(key, value, t) {
  const { kind } = OPTIONS[key];
  if (kind === "toggle") return t(`about_${key}`);
  if (kind === "pick") return t(`about_${key}_${value}`);
  return value ? fill(t(`about_${key}`), { count: value }) : t(`about_${key}_none`);
}

// "Rounds 8", after a tap, for a screen reader.
export function optionSaid(choice, action, t) {
  return OPTIONS[action]?.kind === "step" ? `${labelOf(action, t)} ${wordOf(action, choice[action], t)}` : "";
}

const pageValue = (key, value) => (key === "bull_mode" ? Number.parseInt(value, 10) : key === "max_rounds" ? value || null : value);

// The rules of a game for a page of a skin, in words that it can show as they are.
export const pageOptions = (choice, rules, { board, t }) =>
  rulesToChoose(choice, rules, { ...board, match: true })
    .filter((key) => OPTIONS[key].page)
    .map((key) => {
      const { page, kind, values: usually, usual } = OPTIONS[key];
      const named = (value) => (kind === "toggle" ? t(value ? "lobby_on" : "lobby_off") : wordOf(key, value, t));
      const now = choice[key];
      // The board can have a number between the steps.
      const values = usually.includes(now) ? usually : [...usually, now].sort((one, other) => one - other);
      return {
        key: page,
        name: labelOf(key, t),
        value: pageValue(key, now),
        usual: pageValue(key, usual),
        values: values.map((value) => ({
          value: pageValue(key, value),
          name: named(value),
          about: kind === "toggle" && !value ? null : aboutOf(key, value, t),
        })),
      };
    });

// The rules that a page of a skin gives a game, as the choice has them; what it leaves out, or
// what no rule can be, stays as the board has it.
export function pageRules({ in: opening, out, outerBull, rounds, bullOff, lastRound, threeInABed, ...party }) {
  const said = (name, value) => OPTIONS[name].values.includes(value) && { [name]: value };
  const number = (name, value) => Number.isInteger(value) && { [name]: clamped(value, OPTIONS[name].values) };
  return {
    ...said("in_mode", opening),
    ...said("out_mode", out),
    ...said("bull_mode", `${outerBull}_50`),
    ...number("max_rounds", rounds === null ? 0 : rounds),
    ...said("bull_off", bullOff),
    ...said("last_round", lastRound),
    ...said("three_in_a_bed", threeInABed),
    ...said("holes", party.holes),
    ...number("rounds", party.countUpRounds),
    ...number("target_score", party.targetScore),
    ...said("order", party.order),
    ...said("halve_on_miss", party.halveOnMiss),
  };
}

// The rules of a choice in the words of a page.
export const pageStartRules = (choice) => ({
  ...{ in: choice.in_mode, out: choice.out_mode, outerBull: pageValue("bull_mode", choice.bull_mode) },
  ...{ rounds: pageValue("max_rounds", choice.max_rounds), bullOff: choice.bull_off, threeInABed: choice.three_in_a_bed },
  lastRound: choice.last_round,
  ...{ holes: choice.holes, countUpRounds: choice.rounds, targetScore: choice.target_score },
  ...{ order: choice.order, halveOnMiss: choice.halve_on_miss },
});

// A switch with what it does below its name.
export const toggleHtml = (key, on, label, about, button) =>
  button(
    "toggle",
    key,
    `<span class="toggle-words"><span class="toggle-name">${escapeHtml(label)}</span>` +
      ` <span class="about">${escapeHtml(about)}</span></span><span class="switch" aria-hidden="true"></span>`,
    ` class="toggle" aria-pressed="${on}"`
  );

// One rule: its name, what it can be, and below what the chosen one means.
function optionHtml(key, choice, { t, button }) {
  const { kind, values } = OPTIONS[key];
  const [label, value] = [labelOf(key, t), choice[key]];
  if (kind === "toggle") return toggleHtml(key, value, label, aboutOf(key, value, t), button);
  const name = escapeHtml(label);
  const step = (by, sign, words, off) =>
    button(key, by, sign, ` aria-label="${escapeHtml(fill(t(words), { name: label }))}"${off ? " disabled" : ""}`);
  const content =
    kind === "pick"
      ? `<span class="choice-options">${values
          .filter((item) => !choice.tournament || item !== "master")
          .map((item) => button(key, item, escapeHtml(wordOf(key, item, t)), ` class="option" aria-pressed="${item === value}"`))
          .join("")}</span>`
      : `<span class="stepper-controls">${step(-1, "−", "lobby_decrease", value <= values[0])}` +
        `<b class="stepper-value">${escapeHtml(wordOf(key, value, t))}</b>` +
        `${step(1, "+", "lobby_increase", value >= lastOf(values))}</span>`;
  return (
    `<div class="${kind === "pick" ? "choice" : "stepper"} rule" role="group" aria-label="${name}" aria-describedby="about-${key}">` +
    `<span class="stepper-label">${name}</span>${content}` +
    `<p class="about" id="about-${key}">${escapeHtml(aboutOf(key, value, t))}</p></div>`
  );
}

// The rule that belongs to the game itself, which shows below it.
export const mainOptionsHtml = (keys, choice, ui) =>
  keys
    .filter((key) => OPTIONS[key].main)
    .map((key) => optionHtml(key, choice, ui))
    .join("");

// The others behind one line, which says what of them isn't as usual.
export function moreOptionsHtml(keys, choice, { t, button }) {
  const more = keys.filter((key) => !OPTIONS[key].main);
  if (!more.length) return "";
  // A fair start is what gives everybody a start score of their own.
  const own = more
    .filter((key) => choice[key] !== OPTIONS[key].usual && !(key === "own_starts" && choice.fair_start))
    .map((key) => (OPTIONS[key].kind === "toggle" ? labelOf(key, t) : `${labelOf(key, t)}: ${wordOf(key, choice[key], t)}`));
  return (
    button(
      "more",
      undefined,
      `<b>${escapeHtml(t("lobby_options"))}</b> <span class="more-set">${escapeHtml(own.join(", ") || t("lobby_usual"))}</span>` +
        cueHtml("details", true),
      ` class="more-options" aria-expanded="${choice.more === true}"`
    ) + (choice.more ? `<div class="more-rules">${more.map((key) => optionHtml(key, choice, { t, button })).join("")}</div>` : "")
  );
}
