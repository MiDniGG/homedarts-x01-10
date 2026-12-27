/*
 * The idle mode of the scoreboard: the panels that it shows by turns while nobody plays.
 */

import { escapeHtml, fill } from "./texts.js";
import { avatarHtml, finite, IDLE_PANELS, named } from "./entities.js";
import { botOf, gameName, nameHtml, playerName } from "./games.js";
import { factsBlock, factsHtml } from "./game-panels.js";
import { bestsHtml, historyScore } from "./players.js";
import { tournamentPanelHtml } from "./tournament.js";

// The best players by 3-dart average, then by legs won.
function leaderboardHtml(data, ui) {
  const ranked = data.players
    .filter((player) => player.legsPlayed > 0)
    .sort(
      (a, b) => (b.average ?? -1) - (a.average ?? -1) || b.legsWon - a.legsWon || a.name.localeCompare(b.name)
    )
    .slice(0, 5);
  if (!ranked.length) return "";
  return `<ol class="ranking">${ranked
    .map(
      (player, index) =>
        `<li><span class="rank">${index + 1}</span>${avatarHtml(ui.avatar(player.name))}` +
        `<span class="who">${escapeHtml(player.name)}</span>` +
        `<span class="score">${player.average === null ? "–" : `Ø ${escapeHtml(ui.format(player.average, 1))}`}</span>` +
        `<span class="muted">${escapeHtml(
          fill(ui.t("idle_legs"), { won: player.legsWon, played: player.legsPlayed })
        )}</span></li>`
    )
    .join("")}</ol>`;
}

function recordsHtml(data, ui) {
  return data.records.length ? `<dl class="records">${bestsHtml(data.records, ui)}</dl>` : "";
}

// Today's darts towards the daily goal, and the session.
function todayHtml(data, ui) {
  const { t, format } = ui;
  const { stats } = data;
  if (stats.today === null) return "";
  const goal = stats.goal > 0;
  const share = goal ? Math.min(100, Math.round((stats.today * 100) / stats.goal)) : 0;
  const facts = [
    { value: format(stats.average, 1), name: t("average") },
    { value: format(stats.highest, 0), name: t("highest") },
    { value: format(stats.max, 0), name: t("max") },
    ...(stats.streak > 0
      ? [{ value: format(stats.streak, 0), name: t(stats.streak === 1 ? "streak_day" : "streak_days") }]
      : []),
  ];
  return (
    `<div class="single"><div class="big">${escapeHtml(format(stats.today, 0))}</div>` +
    `<div class="label">${escapeHtml(goal ? fill(t("idle_goal"), { goal: format(stats.goal, 0) }) : t("darts_today"))}</div>` +
    (goal ? `<div class="goal${share >= 100 ? " reached" : ""}"><i style="width:${share}%"></i></div>` : "") +
    `${factsBlock(factsHtml(facts))}</div>`
  );
}

// The last match of several players: the game, when, and everybody's result.
function lastMatchHtml(data, ui) {
  const { t, format } = ui;
  const match = data.match;
  if (!match) return "";
  const rows = match.players
    .map((player, index) => {
      const who = { ...botOf(player), name: named(player.name), player: index + 1 };
      const name = playerName(ui, who, true);
      // Both partners of the team that won, as in the players card.
      const winner = match.winners.includes(index + 1);
      const numbers = [
        // Legs, or sets in a match of sets, as in the players card.
        String(historyScore(match, player, index)),
        finite(player.average) === null ? "" : `Ø ${format(player.average, 1)}`,
        finite(player.mpr) === null ? "" : `${t("cricket_mpr")} ${format(player.mpr, 2)}`,
      ];
      return (
        `<li class="${winner ? "winner" : ""}">${avatarHtml(ui.avatar(name))}<span class="who">${nameHtml(ui, who, true)}</span>` +
        `<span class="score">${escapeHtml(numbers[0])}</span>` +
        `<span class="muted">${escapeHtml(numbers.slice(1).filter(Boolean).join(" · "))}</span>` +
        `${winner ? '<span class="trophy" aria-hidden="true">🏆</span>' : ""}</li>`
      );
    })
    .join("");
  return (
    `<div class="match-head">${escapeHtml(
      [gameName(t, match.game), ui.date(match.ended), match.draw ? t("history_draw") : ""].filter(Boolean).join(" · ")
    )}</div>` +
    `<ol class="ranking result">${rows}</ol>`
  );
}

function clockHtml(data, ui) {
  const shown = ui.clock(data.now);
  return (
    `<div class="single clock"><div class="big">${escapeHtml(shown.time)}</div>` +
    `${factsBlock(`<span>${escapeHtml(shown.day)}</span>`)}</div>`
  );
}

const IDLE_RENDER = {
  tournament: tournamentPanelHtml,
  leaderboard: leaderboardHtml,
  records: recordsHtml,
  today: todayHtml,
  last_match: lastMatchHtml,
  clock: clockHtml,
};

// The panels with something to show, in the order of the card's list.
export function idlePanels(wanted, data, ui) {
  const list = Array.isArray(wanted) && wanted.length ? [...new Set(wanted)] : IDLE_PANELS;
  return list
    .filter((panel) => IDLE_PANELS.includes(panel))
    .map((panel) => ({ panel, html: IDLE_RENDER[panel](data, ui) }))
    .filter((panel) => panel.html);
}
