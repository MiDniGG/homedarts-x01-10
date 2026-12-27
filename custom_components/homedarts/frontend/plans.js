/*
 * Training plans: how a card shows the one being played and the plan of the day, and the
 * editor of own plans.
 */

import { hasOwn } from "./older-browsers.js";
import { escapeHtml, fill, formatter, language } from "./texts.js";
import { DRILLS, ENDLESS_DRILLS } from "./games.js";
import { weakestText } from "./form.js";

// Training plans ------------------------------------------------------------------

// The plans that come with the integration, whose names every language has.
const PLAN_PRESETS = {
  warm_up: "plan_warm_up",
  doubles_day: "plan_doubles_day",
  checkout_day: "plan_checkout_day",
  jdc_week: "plan_jdc_week",
  weak_spot: "plan_weak_spot",
};

// The offer starts a game, so it follows the options of the new game screen:
// none with the screen off, and only games the screen offers.
export function offeredPlan(offers, config) {
  if (config.lobby === false) return null;
  const wanted = Array.isArray(config.lobby_games) && config.lobby_games.length ? config.lobby_games.map(String) : null;
  return offers.find((offer) => !wanted || offer.drills.every((drill) => wanted.includes(drill))) ?? null;
}

export const planName = (plan, ui) => (hasOwn(PLAN_PRESETS, plan.key) ? ui.t(PLAN_PRESETS[plan.key]) : plan.name);

// "Step 2 of 4: Bob's 27".
export const planTitle = (plan, ui) =>
  fill(ui.t("plan_step"), { step: plan.step, steps: plan.steps, game: ui.t(`drill_${plan.drill}`) });

// The name of the plan and how far the step is, if it has a limit.
export function planMeta(plan, ui) {
  const limit =
    plan.dartsLimit !== null
      ? fill(ui.t("plan_limit_darts"), { value: plan.darts, limit: plan.dartsLimit })
      : plan.roundsLimit !== null
        ? fill(ui.t("plan_limit_visits"), { value: plan.visits, limit: plan.roundsLimit })
        : "";
  return [planName(plan, ui), limit].filter(Boolean).join(" · ");
}

// Skip and Stop, each with a second tap, which asks for what it does: neither can be undone.
const SURE = { plan_skip: "confirm_skip", plan_stop: "confirm_stop" };
export function planButtons(ui, confirm) {
  const button = (action, key) =>
    `<button type="button" data-plan="${action}" data-focus="plan:${action}">` +
    `${escapeHtml(ui.t(confirm === key ? SURE[key] : key))}</button>`;
  return `<div class="plan-buttons">${button("skip", "plan_skip")}${button("stop", "plan_stop")}</div>`;
}

// The training on offer in words: the plan of the day, whose games say what it is, or the training
// for the weakest skill of a player, with the reason.
export function planOfferWords(offer, ui) {
  const label = offer.skill
    ? [offer.player, fill(ui.t("form_next"), { skill: ui.t(`skill_${offer.skill}`) })].filter(Boolean).join(" · ")
    : fill(ui.t(offer.done ? "plan_done" : "plan_of_the_day"), { name: planName(offer, ui) });
  const line = offer.skill
    ? weakestText(offer.level, offer.best, ui)
    : offer.drills.map((drill) => ui.t(`drill_${drill}`)).join(" · ");
  return { label, line };
}

// One tap starts it.
export function planOfferHtml(offer, ui) {
  if (!offer) return "";
  const { label, line } = planOfferWords(offer, ui);
  return (
    `<button type="button" class="plan-offer" data-plan="start"` +
    ` data-value="${escapeHtml(offer.key)}" data-player="${escapeHtml(offer.player ?? "")}" data-focus="plan:start">` +
    `<span class="plan-offer-name">${escapeHtml(label)}</span>` +
    `<span class="plan-offer-games">${escapeHtml(line)}</span></button>`
  );
}

// What a plan brought --------------------------------------------------------------

const UNIT_WORDS = { darts: "leg_darts", hits: "drill_hits", successes: "drill_checked", score: "drill_points" };

// The number of a step as it reads on the board: 18, or 4 / 10 for the finishes checked out.
export const stepValue = (step, ui) =>
  [step.value, ...(step.unit === "successes" && step.attempts !== null ? [step.attempts] : [])]
    .map((number) => ui.format(number, 0))
    .join(" / ");

// The number of a step against the best before it.
function stepBest(step, ui) {
  const best = step.best === null ? "" : ui.format(step.best, 0);
  if (step.newBest) return [ui.t("best_new"), fill(ui.t("best_before"), { value: best })];
  if (step.skipped) return [ui.t("plan_skipped"), ""];
  if (step.stopped) return [ui.t("plan_broken_off"), ""];
  // Nothing is known of the player: the record of the board says so.
  const shown = best && `${ui.t(step.boardBest ? "plan_board_best" : "drill_best")} ${best}`;
  return step.first ? [ui.t("plan_first"), shown] : [shown, ""];
}

const counted = (key, value, { t, format }) => fill(t(key), { value: format(value, 0) });

// Who did which training, and what it took: the title, the line below it and the banner.
export function planResultWords(result, ui) {
  const { t, format } = ui;
  const done = result.steps.filter((step) => !step.skipped && !step.stopped).length;
  const all = result.completed && done === result.steps.length;
  return {
    title: planName(result, ui),
    meta: [
      counted("unit_darts", result.darts, ui),
      result.minutes === null ? "" : counted("unit_minutes", result.minutes, ui),
      result.streak > 1 ? `${format(result.streak, 0)} ${t("streak_days")}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
    banner: all
      ? fill(t(result.player ? "plan_result_done_by" : "plan_result_done"), { name: result.player ?? "" })
      : fill(t(done ? "plan_result_steps" : "plan_result_begun"), { done, steps: result.count }),
  };
}

// How each step of a plan went, with a row for each: in one table, or in two that stand side by
// side where there is the width for them.
const MOST_ROWS = 6;
export function planResultHtml(result, ui) {
  const { t, percent } = ui;
  const rows = result.steps.map((step) => {
    const [best, before] = stepBest(step, ui);
    const thrown = [counted("unit_darts", step.darts, ui), step.hitRate === null ? "" : percent(step.hitRate)];
    return (
      `<tr class="${step.newBest ? "new-best" : step.skipped ? "skipped" : ""}"><th scope="row">${escapeHtml(t(`drill_${step.drill}`))}` +
      `<small>${step.skipped ? "" : escapeHtml(thrown.filter(Boolean).join(" · "))}</small></th>` +
      `<td>${step.skipped ? "–" : escapeHtml(stepValue(step, ui))}` +
      `<small>${step.skipped ? "" : escapeHtml(t(UNIT_WORDS[step.unit]))}</small></td>` +
      `<td class="compare">${escapeHtml(best)}<small>${escapeHtml(before)}</small></td></tr>`
    );
  });
  const half = rows.length > MOST_ROWS ? Math.ceil(rows.length / 2) : rows.length;
  const tables = [rows.slice(0, half), rows.slice(half)].filter((part) => part.length);
  return (
    `<div class="plan-results${tables.length > 1 ? " two" : ""}" style="--steps:${rows.length};--rows:${half}">` +
    `${tables.map((part) => `<table class="plan-result"><tbody>${part.join("")}</tbody></table>`).join("")}</div>`
  );
}

// The editor of own plans ---------------------------------------------------------

// The limits of own plans, until the integration tells them with the plans.
export const PLAN_LIMITS = { plans: 20, steps: 12, name: 40, darts: 1000, rounds: 300 };
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
// What ends a step: a number of darts or visits, or the end of its game, which two of the
// training games never reach.
const PLAN_ENDS = ["darts", "rounds", "finished"];
// A new step, and the number a limit starts with.
const NEW_STEP = { drill: "around_the_clock", end: "darts", amount: "30" };
const NEW_AMOUNT = { darts: "30", rounds: "10" };

// The own plans as the options keep them, as the rows of the editor; the number of a
// limit is the text of its field.
export function planRows(plans) {
  return (Array.isArray(plans) ? plans : []).map((plan) => ({
    name: plan.name,
    weekdays: WEEKDAYS.filter((day) => (plan.weekdays ?? []).includes(day)),
    steps: plan.steps.map((step) => {
      const end = PLAN_ENDS.find((key) => key in step) ?? "finished";
      const row = { drill: step.drill, end, amount: end === "finished" ? "" : String(step[end]) };
      return step.options ? { ...row, options: step.options } : row;
    }),
  }));
}

// The rows of the editor as the options keep them. The finishes a checkout training
// stays among, which the editor leaves alone, stay while it is one.
export function storedPlans(rows) {
  return rows.map((row) => ({
    name: row.name.trim(),
    steps: row.steps.map((step) => ({
      drill: step.drill,
      ...(step.end === "finished" ? {} : { [step.end]: Number(step.amount) }),
      ...(step.options && step.drill === "checkout" ? { options: step.options } : {}),
    })),
    ...(row.weekdays.length ? { weekdays: row.weekdays } : {}),
  }));
}

// The first mistake the editor can tell before saving, as its text and values: a plan
// without a name, a name twice, or a number that is not a limit. The integration checks
// the rest.
export function planProblem(rows, limits) {
  const names = new Set();
  for (const [index, row] of rows.entries()) {
    const number = index + 1;
    const name = row.name.trim();
    if (!name) return ["plans_error_name", { number }];
    if (names.has(name.toLowerCase())) return ["plans_error_taken", { name }];
    names.add(name.toLowerCase());
    for (const [position, step] of row.steps.entries()) {
      const max = limits[step.end];
      const amount = Number(step.amount);
      if (max && !(step.amount.trim() && Number.isInteger(amount) && amount >= 1 && amount <= max)) {
        return ["plans_error_amount", { number, step: position + 1, max }];
      }
    }
  }
  return null;
}

// The short names of the weekdays in the card's language, from Monday.
export const weekdayNames = (hass) =>
  WEEKDAYS.map((day, index) => [
    day,
    formatter("date", language(hass), { weekday: "short", timeZone: "UTC" }).format(Date.UTC(2024, 0, 1 + index)),
  ]);

// A step of a plan: its game, the number of its limit and what it counts.
function planStepHtml(step, index, position, count, ui, limits) {
  const t = (key, values = {}) => escapeHtml(fill(ui.t(key), values));
  const at = `data-index="${index}" data-step="${position}"`;
  const focus = (part) => `data-focus="plans:${index}:${position}:${part}"`;
  const option = (value, label, chosen) => `<option value="${value}"${chosen ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const games = DRILLS.map((drill) => option(drill, ui.t(`drill_${drill}`), drill === step.drill)).join("");
  const ends = PLAN_ENDS.filter((end) => end !== "finished" || !ENDLESS_DRILLS.includes(step.drill))
    .map((end) => option(end, ui.t(`plans_end_${end}`), end === step.end))
    .join("");
  const amount =
    step.end === "finished"
      ? ""
      : `<input type="number" class="plan-amount" data-edit="amount" ${at} ${focus("amount")} min="1"` +
        ` max="${limits[step.end]}" step="1" inputmode="numeric" required value="${escapeHtml(step.amount)}"` +
        ` aria-label="${t("plans_amount")}">`;
  return (
    `<li class="plan-step"><span class="plan-step-number" aria-hidden="true">${position + 1}</span>` +
    `<select class="plan-game" data-edit="drill" ${at} ${focus("drill")} aria-label="${t("plans_game")}">${games}</select>` +
    amount +
    `<select class="plan-end" data-edit="end" ${at} ${focus("end")} aria-label="${t("plans_end")}">${ends}</select>` +
    `<button type="button" class="step-remove" data-edit="remove-step" ${at} ${focus("remove")}` +
    ` aria-label="${t("plans_remove_step", { number: position + 1 })}"${count > 1 ? "" : " disabled"}>` +
    `<span aria-hidden="true">×</span></button></li>`
  );
}

// A plan: its name, the weekdays on which it is the plan of the day, and its steps.
function planEditHtml(row, index, ui, limits, days) {
  const t = (key, values = {}) => escapeHtml(fill(ui.t(key), values));
  const number = index + 1;
  const at = `data-index="${index}"`;
  const chips = days
    .map(
      ([day, label]) =>
        `<button type="button" class="day" data-edit="day" ${at} data-day="${day}" data-focus="plans:${index}:${day}"` +
        ` aria-pressed="${row.weekdays.includes(day)}">${escapeHtml(label)}</button>`
    )
    .join("");
  const steps = row.steps.map((step, position) => planStepHtml(step, index, position, row.steps.length, ui, limits));
  return (
    `<li class="plan-edit"><fieldset><legend>${t("plans_plan", { number })}</legend>` +
    `<label class="manage-field">${t("plans_name")}<input type="text" data-edit="name" ${at}` +
    ` data-focus="plans:${index}:name" maxlength="${limits.name}" autocomplete="off" required` +
    ` value="${escapeHtml(row.name)}"></label>` +
    `<div class="plan-days" role="group" aria-labelledby="plan-days-${index}">` +
    `<span class="plan-days-label" id="plan-days-${index}">${t("plans_days")}</span>${chips}</div>` +
    `<ol class="plan-steps">${steps.join("")}</ol>` +
    `<div class="plan-edit-actions">` +
    `<button type="button" class="action" data-edit="add-step" ${at} data-focus="plans:${index}:add-step"` +
    `${row.steps.length < limits.steps ? "" : " disabled"}>${t("plans_add_step")}</button>` +
    `<button type="button" class="action plan-remove" data-edit="remove" ${at} data-focus="plans:${index}:remove">` +
    `${t("plans_remove", { number })}</button></div></fieldset></li>`
  );
}

// Every own plan of the board, or a word that there is none yet, and a button for one more.
export function plansEditorHtml(rows, ui, limits, days) {
  const list = rows.length
    ? `<ol class="plans-list">${rows.map((row, index) => planEditHtml(row, index, ui, limits, days)).join("")}</ol>`
    : `<p class="muted plans-none">${escapeHtml(ui.t("plans_none"))}</p>`;
  return (
    list +
    `<button type="button" class="action plans-add" data-edit="add" data-focus="plans:add"` +
    `${rows.length < limits.plans ? "" : " disabled"}>${escapeHtml(ui.t("plans_add"))}</button>`
  );
}

// What a change in the editor does to the rows, and the control that has the focus
// afterwards; null for a change that only a field shows, which needs no new drawing.
const PLAN_EDITS = {
  name: (rows, { index }, value) => {
    rows[index].name = value;
    return null;
  },
  amount: (rows, { index, step }, value) => {
    rows[index].steps[step].amount = value;
    return null;
  },
  // A game that never ends by itself needs a limit.
  drill: (rows, { index, step }, value) => {
    const row = rows[index].steps[step];
    row.drill = value;
    if (row.end === "finished" && ENDLESS_DRILLS.includes(value)) Object.assign(row, { end: "rounds", amount: NEW_AMOUNT.rounds });
    return `plans:${index}:${step}:drill`;
  },
  end: (rows, { index, step }, value) => {
    const row = rows[index].steps[step];
    row.end = value;
    if (value !== "finished" && !row.amount) row.amount = NEW_AMOUNT[value];
    return `plans:${index}:${step}:end`;
  },
  day: (rows, { index, day }) => {
    const { weekdays } = rows[index];
    rows[index].weekdays = WEEKDAYS.filter((key) => (key === day) !== weekdays.includes(key));
    return `plans:${index}:${day}`;
  },
  "add-step": (rows, { index }) => {
    rows[index].steps.push({ ...NEW_STEP });
    return `plans:${index}:${rows[index].steps.length - 1}:drill`;
  },
  "remove-step": (rows, { index, step }) => {
    rows[index].steps.splice(step, 1);
    return `plans:${index}:add-step`;
  },
  add: (rows) => {
    rows.push({ name: "", weekdays: [], steps: [{ ...NEW_STEP }] });
    return `plans:${rows.length - 1}:name`;
  },
  remove: (rows, { index }) => {
    rows.splice(index, 1);
    return "plans:add";
  },
};

// A change in the editor, by the data of its control.
export function editPlans(rows, control) {
  const { edit, index, step, day } = control.dataset;
  return PLAN_EDITS[edit](rows, { index: Number(index), step: Number(step), day }, control.value);
}
