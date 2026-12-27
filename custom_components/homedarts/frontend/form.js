/*
 * The form of a player on the training card: whether each of the four skills gets better,
 * all of them on one scale, and what to practise next with one tap.
 */

import { escapeHtml, fill } from "./texts.js";
import { finite, named } from "./entities.js";
import { SKILLS } from "./games.js";

// The plan of the integration for what the player should practise next.
export const WEAK_SPOT = "weak_spot";
// The bars reach up to this 3-dart average at least, so that a level of 30 looks like one.
const SCALE = 60;
const ARROWS = { up: "↗", down: "↘", steady: "→" };

// The form as Practise next has it, its state being the skill, and homedarts/form in its
// answer; null for anything else, such as an integration that has none yet.
export function formView(source) {
  if (!Array.isArray(source?.skills)) return null;
  const skills = SKILLS.map((key) => {
    const skill = source.skills.find((item) => item?.skill === key);
    return {
      key,
      tries: finite(skill?.tries) ?? 0,
      missing: finite(skill?.missing) ?? 0,
      value: finite(skill?.value),
      level: finite(skill?.level),
      before: finite(skill?.before),
      trend: ["up", "down", "steady"].includes(skill?.trend) ? skill.trend : null,
    };
  });
  return {
    player: named(source.player) ? source.player : "",
    skills,
    focus: skills.find((skill) => skill.key === source.focus) ?? null,
    reason: ["weakest", "unknown", "even"].includes(source.reason) ? source.reason : null,
    trend: ["up", "down"].includes(source.trend) ? source.trend : null,
    before: finite(source.level_before),
    now: finite(source.level_now),
    drills: [...new Set((Array.isArray(source.plan) ? source.plan : []).map((step) => step?.drill))].filter(Boolean),
  };
}

const skillName = (skill, ui) => ui.t(`skill_${skill.key}`);

// Why a skill comes next: its level and that of the best skill.
export const weakestText = (level, best, ui) =>
  fill(ui.t("form_weakest"), { level: ui.format(level), best: ui.format(best) });

// Points of a visit, or a rate.
const skillValue = (skill, value, ui) => (skill.key === "scoring" ? ui.format(value, 1) : ui.percent(value, 1));

// "All in all better: from 34 to 38. Better: Scoring. About the same: Doubles, Checkouts.",
// or how to get there.
function saidHtml(view, ui) {
  const levels = { before: ui.format(view.before), now: ui.format(view.now) };
  const overall = view.trend
    ? [`<span class="said-${view.trend}">${escapeHtml(fill(ui.t(`form_overall_${view.trend}`), levels))}</span>`]
    : [];
  const parts = [
    ["form_better", "up"],
    ["form_worse", "down"],
    ["form_steady", "steady"],
  ].flatMap(([key, trend]) => {
    const names = view.skills.filter((skill) => skill.trend === trend).map((skill) => skillName(skill, ui));
    return names.length ? [`<span class="said-${trend}">${escapeHtml(fill(ui.t(key), { skills: names.join(", ") }))}</span>`] : [];
  });
  return `<p class="form-said">${[...overall, ...parts].join(" ") || escapeHtml(ui.t("form_early"))}</p>`;
}

function skillHtml(skill, view, scale, ui) {
  const missing = skill.level === null;
  const more = fill(ui.t(skill.key === "checkouts" ? "skill_missing_finishes" : "skill_missing_darts"), {
    count: ui.format(Math.max(skill.missing, 1)),
  });
  const value =
    skill.value === null
      ? ""
      : `<span class="skill-value">${escapeHtml(fill(ui.t(`skill_${skill.key}_value`), { value: skillValue(skill, skill.value, ui) }))}</span>`;
  const change = skill.trend
    ? `<span class="skill-change ${skill.trend}"><span aria-hidden="true">${ARROWS[skill.trend]}</span> ` +
      `${escapeHtml(fill(ui.t("skill_before"), { value: skillValue(skill, skill.before, ui) }))}</span>`
    : "";
  const level = missing ? "" : fill(ui.t("skill_level"), { level: ui.format(skill.level) });
  return (
    `<li class="skill${skill === view.focus ? " focus" : ""}"><span class="skill-name">${escapeHtml(skillName(skill, ui))}</span>` +
    `<span class="skill-figures">${value}${missing ? `<span class="skill-change">${escapeHtml(more)}</span>` : change}</span>` +
    `<span class="skill-level"${level ? ` title="${escapeHtml(level)}"` : ""}><span class="skill-bar" aria-hidden="true">` +
    `<span style="width: ${missing ? 0 : Math.round((skill.level / scale) * 100)}%"></span></span>` +
    `<b><span class="visually-hidden">${escapeHtml(level)}</span><span aria-hidden="true">${missing ? "–" : ui.format(skill.level)}</span></b></span></li>`
  );
}

// What to practise next and why, with the button that starts it.
function nextHtml(view, ui, confirm) {
  const { focus, reason } = view;
  const best = Math.max(...view.skills.map((skill) => skill.level ?? 0));
  const title = focus ? fill(ui.t("form_next"), { skill: skillName(focus, ui) }) : ui.t("form_first");
  const why = reason === "weakest" ? weakestText(focus?.level, best, ui) : reason ? ui.t(`form_${reason}`) : "";
  const games = view.drills.map((drill) => ui.t(`drill_${drill}`)).join(" · ");
  return (
    `<div class="form-next"><div class="form-words"><b>${escapeHtml(title)}</b>` +
    [why, games].filter(Boolean).map((text) => `<span class="muted">${escapeHtml(text)}</span>`).join("") +
    `</div><button type="button" class="action primary${confirm ? " confirm" : ""}" data-form-start data-focus="form-start">` +
    `${escapeHtml(ui.t(confirm ? "confirm_running" : "form_start"))}</button></div>`
  );
}

export function formHtml(view, ui, confirm = false) {
  const known = view.skills.some((skill) => skill.tries > 0);
  const scale = Math.max(SCALE, ...view.skills.map((skill) => skill.level ?? 0));
  const head =
    `<div class="form-head"><div class="section-label">${escapeHtml(ui.t("form_title"))}</div>` +
    `${view.player ? `<span class="muted">${escapeHtml(view.player)}</span>` : ""}</div>`;
  const next = nextHtml(view, ui, confirm);
  // Before the first dart that counts, there is nothing to compare: only the way there.
  if (!known) return head + next;
  const skills = view.skills.map((skill) => skillHtml(skill, view, scale, ui)).join("");
  return (
    `${head}${saidHtml(view, ui)}<ul class="skills">${skills}</ul>${next}` +
    `<p class="muted form-hint">${escapeHtml(ui.t("form_hint"))}</p>`
  );
}
