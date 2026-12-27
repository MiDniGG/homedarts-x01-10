/*
 * Who the bot is, as the new game screen offers it: one that adapts to the players, and
 * players from somebody who throws for the first time to a pro, each with a picture and a line
 * that says what to expect. Further down, its 3-dart average is still set as a number.
 */

import { fill } from "./texts.js";
import { botTitle, nameHtml } from "./games.js";

// The players and the 3-dart average of each, the same as FIGURES in bot.py of the integration.
export const BOT_FIGURES = { first_time: 8, beginner: 18, pub: 35, club: 55, pro: 95 };
// How the bot that adapts plays against its players, the same as MOODS in rival.py.
export const BOT_MOODS = ["kind", "even", "tough"];
// The levels in the steps of the number: smaller ones where a few points are a lot.
const BOT_STEPS = [5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120];
const BOT_USUAL = 60;
// With levels below this one, the bot steps closer to the board where nothing goes on.
const STEADY = 20;

const LOWEST = BOT_STEPS[0];
const HIGHEST = BOT_STEPS[BOT_STEPS.length - 1];
const figureOf = (level) => Object.keys(BOT_FIGURES).find((figure) => BOT_FIGURES[figure] === level) ?? null;

// The bot as the board has it set, for the choice of the new game screen: nothing without one.
export const botChoice = ({ bot, bot_kind: kind, bot_mood: mood }) => ({
  ...(Number.isInteger(bot) && bot >= LOWEST ? { bot: Math.min(bot, HIGHEST), bot_adapts: kind === "adaptive" } : {}),
  bot_mood: BOT_MOODS.includes(mood) ? mood : "even",
});

// The level closest to an average, in the steps of the number; none without an average.
export const closestLevel = (average) =>
  average === null
    ? null
    : BOT_STEPS.reduce((best, step) => (Math.abs(step - average) < Math.abs(best - average) ? step : best));

// The bot after a tap: another figure, a level of its own, or none any more. `match` is the
// level at which it plays like the players, if anybody knows.
export function botChange(choice, value, match) {
  if (value === "remove") return { bot: 0, bot_adapts: false };
  // One that has just come adapts to its players, which suits everybody.
  if (value === "add" || value === "adaptive") return { bot: match ?? (choice.bot || BOT_USUAL), bot_adapts: true };
  if (value === "number") return { bot_number: !numberShown(choice) };
  const level = {
    ...BOT_FIGURES,
    lower: BOT_STEPS.filter((step) => step < choice.bot).pop(),
    raise: BOT_STEPS.find((step) => step > choice.bot),
    match,
  }[value];
  if (!level) return {};
  // Who sets a number wants to go on with it.
  return { bot: level, bot_adapts: false, ...(value in BOT_FIGURES ? {} : { bot_number: true }) };
}

// The number shows once somebody asked for it, and for a level that is none of the players.
const numberShown = (choice) => choice.bot_number ?? (!choice.bot_adapts && figureOf(choice.bot) === null);

// The words of the bot that adapts, to one player or to all of them.
const adaptiveFor = (choice) => (choice.players.length > 1 ? "adaptive_many" : "adaptive");

// The bot of a choice in words: the player that it is, or its level.
function botWords(choice) {
  if (choice.bot_adapts) return [`bot_${adaptiveFor(choice)}`];
  const figure = figureOf(choice.bot);
  return figure ? [`bot_${figure}`] : ["bot_level", { level: choice.bot }];
}
export function botName(choice, t) {
  const [key, values = {}] = botWords(choice);
  return fill(t(key), values);
}

// What the start_game action needs of the bot, and level 0 without it.
export function botStart(choice, plays) {
  if (!plays) return { bot_level: 0 };
  return {
    ...(choice.bot_adapts ? { bot: "adaptive", bot_mood: choice.bot_mood } : { bot_level: choice.bot }),
    ...(choice.bot_name ? { bot_name: choice.bot_name } : {}),
  };
}

// The first name of the bot in the next match, or with `another` a new one, against these players:
// the integration knows every name that is taken, and which ones have been here lately. Null from
// one that has no names yet, and for somebody who may only look on.
export async function askBotName(card, players, another) {
  const question = { type: "homedarts/bot_name", device_id: card._deviceId, players: players.filter(Boolean), another };
  const { name } = await card._hass.callWS(question);
  return name;
}

// Whom a name of the bot was asked for: with other players, it may need another one.
export const lineupKey = (choice) => JSON.stringify(choice.players);

// The bot of a choice as the screens write it, "Alex (Bot)", with who it is.
export const botShown = (choice, t) => `${botTitle(t, choice.bot_name)}, ${botName(choice, t)}`;

// The die that rolls another name. It is off until the first name is there, and gone without one.
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const die = (pips) =>
  '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="4" y="4" width="32" height="32" rx="8" fill="#fff" stroke="#1d2433" stroke-width="2.5"/>' +
  `${PIPS[pips].map((place) => `<circle cx="${12 + ((place - 1) % 3) * 8}" cy="${12 + Math.trunc((place - 1) / 3) * 8}" r="3" fill="#1d2433"/>`).join("")}</svg>`;

// The row of the bot below the players: its picture, its name with the die, and who it is.
export function botRowHtml(choice, { button, text, t }) {
  const name = nameHtml({ t }, { bot: true, botName: choice.bot_name }, true);
  const roll = text("bot_roll");
  return (
    `${botPicture(choice)}<span class="who">${name} <span class="bot-is">${text(...botWords(choice))}</span></span>` +
    (choice.bot_name === null
      ? ""
      : button("roll", undefined, die(choice.bot_pips ?? 5), ` class="bot-die" aria-label="${roll}" title="${roll}"${choice.bot_name ? "" : " disabled"}`))
  );
}

// The next side of the die, which is another one than before.
export const rolled = (pips = 5, chance = Math.random()) => 1 + ((pips + Math.trunc(chance * 5)) % 6);

// The die rolls, and the new name drops into its place; both keep their size, so nothing around
// them moves. A browser that shows no movement, or shall show none, has the new name at once.
export function rollDie(row) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  row.querySelector(".bot-die svg")?.animate?.(
    [{ transform: "rotate(-420deg) scale(.7)" }, { transform: "rotate(25deg) scale(1.15)", offset: 0.75 }, { transform: "none" }],
    { duration: 600, easing: "cubic-bezier(.2,.7,.3,1)" }
  );
  row.querySelector(".bot-name")?.animate?.(
    [{ opacity: 0, transform: "translateY(-.5em)" }, { opacity: 0, transform: "translateY(-.5em)", offset: 0.4 }, { opacity: 1, transform: "none" }],
    { duration: 600 }
  );
}

// The pictures: one robot, and what tells each of them from the others.
const EYES = '<circle cx="24" cy="35" r="3.4"/><circle cx="40" cy="35" r="3.4"/>';
// Outside the head, a line is a light one: the card behind it may be dark.
const ANTENNA = '<path d="M32 20v-7" class="line" stroke="#94a3b8"/><circle cx="32" cy="10" r="4" fill="#f59e0b"/>';
const SMILE = '<path d="M24 43q8 6 16 0" class="line"/>';
const PARTS = {
  adaptive: `${ANTENNA}${EYES}${SMILE}<path d="M8 27V13M3 17l5-6 5 6" class="way" stroke="#16a34a"/><path d="M56 11v14M51 21l5 6 5-6" class="way" stroke="#ef4444"/>`,
  first_time:
    '<path d="M11 28C10 12 20 5 32 5s22 7 21 23l-7-6-7 6-7-6-7 6-7-6z" fill="#fff7e0"/>' +
    '<circle cx="24" cy="36" r="5" fill="#fff"/><circle cx="40" cy="36" r="5" fill="#fff"/>' +
    '<circle cx="25" cy="37" r="2"/><circle cx="39" cy="37" r="2"/><circle cx="32" cy="46" r="2.6"/>',
  beginner:
    '<path d="M32 20v-8" class="line" stroke="#22c55e"/><path d="M32 13C31 5 23 3 17 5c1 7 8 11 15 8z" fill="#4ade80"/>' +
    `<path d="M32 13c1-6 8-9 14-7 0 6-7 10-14 7z" fill="#22c55e"/>${EYES}${SMILE}`,
  pub:
    '<path d="M13 23c0-9 9-14 19-14 11 0 18 4 19 12l7 3H13z" fill="#7c5c3e"/>' +
    '<path d="M20 36q4-5 8 0M36 36q4-5 8 0" class="line"/><path d="M23 42q9 8 18 0z" fill="#fff"/>' +
    '<path d="M46 45h12v15H46zM58 48h3q2 0 2 3v3q0 3-2 3h-3" fill="#fbbf24"/><path d="M44 45q0-5 5-4 3-4 6 0 5-1 5 4z" fill="#fff"/>',
  club:
    `${ANTENNA}<path d="M11 24h42v6H11z" fill="#ef4444"/><path d="M53 26l8-3-2 6 3 5-9-4z" fill="#ef4444"/>` +
    '<circle cx="24" cy="37" r="3.4"/><circle cx="40" cy="37" r="3.4"/><path d="M25 45h14" class="line"/>',
  pro:
    '<path d="M14 22 11 6l11 8L32 3l10 11 11-8-3 16z" fill="#fbbf24"/><circle cx="32" cy="15" r="2.4" fill="#ef4444"/>' +
    '<path d="M16 31h32v3q0 6-7 6t-8-6h-2q-1 6-8 6t-7-6z"/><path d="M25 45q7 4 14-1" class="line"/>',
};

// Dark lines around light parts, which show on a light card, a dark one and a chosen button.
const picture = (who) =>
  `<svg class="bot-picture" viewBox="0 0 66 64" aria-hidden="true"><g fill="#1d2433" stroke="#1d2433" stroke-width="2" stroke-linejoin="round">` +
  `<path d="M12 33H7v9h5M52 33h5v9h-5" fill="#94a3b8"/><rect x="11" y="21" width="42" height="33" rx="9" fill="#cbd5e1"/>${PARTS[who]}</g></svg>`;

// The picture of the bot of a choice: a number between the players has that of the one below.
export function botPicture(choice) {
  if (choice.bot_adapts) return picture("adaptive");
  const [figure] = Object.entries(BOT_FIGURES)
    .filter(([, level]) => level <= choice.bot)
    .pop() ?? ["first_time"];
  return picture(figure);
}

// The choice of the bot below the players. `button` makes the buttons of the new game screen,
// `text` its words, and `straight` says whether a leg ends without a double.
export function botPickerHtml(choice, { button, text, match, straight }) {
  const adapts = choice.bot_adapts;
  const figure = adapts ? "adaptive" : figureOf(choice.bot);
  const tile = (who, words = who) =>
    button(
      "bot",
      who,
      `${picture(who)}<span class="bot-who"><b>${text(`bot_${words}`)}</b> <span>${text(`bot_about_${words}`)}</span></span>`,
      ` class="bot-figure ${who}" aria-pressed="${figure === who}"`
    );
  const moods = adapts
    ? `<div class="choice bot-moods" role="group" aria-label="${text("bot_mood")}">${BOT_MOODS.map((mood) =>
        button("bot_mood", mood, text(`bot_mood_${mood}`), ` class="option" aria-pressed="${choice.bot_mood === mood}"`)
      ).join("")}</div>`
    : "";
  const shown = numberShown(choice);
  const number = shown
    ? `<div class="bot-number"><span class="lobby-start own">` +
      button("bot", "lower", "−", ` aria-label="${text("lobby_bot_lower")}"${choice.bot <= LOWEST ? " disabled" : ""}`) +
      `<b>${choice.bot}</b>` +
      button("bot", "raise", "+", ` aria-label="${text("lobby_bot_raise")}"${choice.bot >= HIGHEST ? " disabled" : ""}`) +
      `</span>${match === null || (match === choice.bot && !adapts) ? "" : button("bot", "match", text("lobby_bot_match", { level: match }), ' class="bot-match"')}` +
      `<span class="muted">${text("bot_about_number")}</span></div>`
    : "";
  // What helps where nobody hits a double yet.
  const weak = adapts || choice.bot < STEADY;
  const tips = [weak && text("bot_tip_closer"), weak && straight === false && text("bot_tip_straight")].filter(Boolean);
  return (
    `<div class="bot-picker" role="group" aria-label="${text("bot_pick")}"><div class="section-label">${text("bot_pick")}</div>` +
    `${tile("adaptive", adaptiveFor(choice))}${moods}<div class="bot-figures">${Object.keys(BOT_FIGURES).map((who) => tile(who)).join("")}</div>` +
    (tips.length ? `<p class="muted bot-tips">${tips.join(" ")}</p>` : "") +
    `${button("bot", "number", text("bot_number"), ` class="secondary bot-by-number" aria-expanded="${shown}"`)}${number}</div>`
  );
}
