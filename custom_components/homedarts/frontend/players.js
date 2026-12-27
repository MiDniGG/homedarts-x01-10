/*
 * The players as the cards show them: personal bests, profiles, matches, badges and trends.
 */

import { lastOf } from "./older-browsers.js";
import { escapeHtml, fill } from "./texts.js";
import { fmt, GOLD } from "./board.js";
import { avatarHtml, finite, named } from "./entities.js";
import { dressButton } from "./dresser.js";
import { cueHtml } from "./styles.js";
import { spreadView } from "./training.js";
import { botOf, botTitle, gameName, playerName } from "./games.js";
import { summaryOf, summaryTable } from "./game-panels.js";

// Personal bests --------------------------------------------------------------

// Records of the personal-best sensor in reading order, and how each value reads.
const RECORD_ORDER = [
  ["highest_visit", "highest", "count"],
  ["highest_checkout", "highest_checkout", "count"],
  ["fewest_darts", "best_leg", "darts"],
  ["best_cricket_mpr", "best_cricket_mpr", "mpr"],
  ["best_session_average", "best_session_average", "average"],
  ["around_the_clock", "drill_around_the_clock", "darts"],
  ["doubles", "drill_doubles", "darts"],
  ["bobs_27", "drill_bobs_27", "points"],
  ["checkout", "drill_checkout", "count"],
  ["checkout_121", "drill_checkout_121", "count"],
  ["catch_40", "drill_catch_40", "points"],
  ["jdc_challenge", "drill_jdc_challenge", "points"],
  ["singles", "drill_singles", "points"],
  ["treble_20", "drill_treble_20", "points"],
];

// Every personal best that has a value, and the longest training streak.
export function bestsView(bests, streak) {
  const attributes = bests?.attributes || {};
  const value = (key) => (finite(attributes[key]) !== null && attributes[key] > 0 ? attributes[key] : null);
  const records = [];
  for (const [key, name, kind] of RECORD_ORDER) {
    if (key !== "fewest_darts") {
      if (value(key) !== null) records.push({ record: key, name, kind, value: value(key) });
      continue;
    }
    // One fewest-darts record per start score, the shortest game first.
    Object.keys(attributes)
      .map((item) => /^fewest_darts_(\d+)$/.exec(item))
      .filter((match) => match && value(match[0]) !== null)
      .map((match) => ({ record: match[0], name, kind, value: value(match[0]), game: Number(match[1]) }))
      .sort((a, b) => a.game - b.game)
      .forEach((record) => records.push(record));
  }
  const longest = finite(streak?.attributes?.best_streak);
  if (longest > 0) records.push({ record: "best_streak", name: "best_streak", kind: "days", value: longest });
  return records;
}

// The value of a record in the words of its kind.
function recordValue({ kind, value }, { t, format }) {
  if (kind === "mpr") return format(value, 2);
  if (kind === "average") return format(value, 1);
  if (kind === "count") return format(value, 0);
  const key = { darts: "unit_darts", points: "unit_points" }[kind] ?? (value === 1 ? "unit_day" : "unit_days");
  return fill(t(key), { value: format(value, 0) });
}

// The best that a visit or a leg has just set, in one line: of several, the checkout before the
// darts of the leg and the visit. The words name the board, as the best before can be somebody else's.
export function newBestHtml(bests, ui) {
  const { t } = ui;
  const of = (key) => bests.find(({ record }) => record === key);
  const { record, value, previous } = of("highest_checkout") ?? bests.find((best) => best !== of("highest_visit")) ?? bests[0];
  const [, game] = /^fewest_darts_(\d+)$/.exec(record) ?? [];
  const [, name, kind] = RECORD_ORDER.find(([key]) => key === (game ? "fewest_darts" : record));
  const [now, before] = [value, previous].map((one) => recordValue({ kind, value: one }, ui));
  return (
    `<b>${escapeHtml(t("best_new"))}</b> ${escapeHtml(fill(t(name), { game }))} <b>${escapeHtml(now)}</b>` +
    ` <span>${escapeHtml(fill(t("best_before"), { value: before }))}</span>`
  );
}

export function bestsHtml(records, ui) {
  const { t } = ui;
  return records
    .map(
      (record) =>
        `<div><dt>${escapeHtml(fill(t(record.name), { game: record.game }))}</dt>` +
        `<dd data-record="${escapeHtml(record.record)}">${escapeHtml(recordValue(record, ui))}</dd></div>`
    )
    .join("");
}

// Players ---------------------------------------------------------------------

// Profiles, head-to-head records and recent matches from their two sensors.
export function playersView(profiles, lastMatch) {
  const players = (Array.isArray(profiles?.attributes?.players) ? profiles.attributes.players : [])
    .filter((player) => player && named(player.name))
    .map((player) => ({
      name: player.name,
      dart: player.dart,
      legsPlayed: finite(player.legs_played) ?? 0,
      legsWon: finite(player.legs_won) ?? 0,
      matchesPlayed: finite(player.matches_played) ?? 0,
      matchesWon: finite(player.matches_won) ?? 0,
      rating: finite(player.rating),
      average: finite(player.average),
      first9: finite(player.first_9_average),
      checkoutRate: finite(player.checkout_rate),
      mpr: finite(player.mpr),
      bestMpr: finite(player.best_mpr),
      highestVisit: finite(player.highest_visit),
      highestCheckout: finite(player.highest_checkout),
      fewestDarts: Object.entries(
        player.fewest_darts && typeof player.fewest_darts === "object" ? player.fewest_darts : {}
      )
        .filter(([game, darts]) => /^\d+$/.test(game) && Number.isInteger(darts))
        .map(([game, darts]) => ({ game: Number(game), darts }))
        .sort((a, b) => a.game - b.game),
    }));
  const attributes = lastMatch?.attributes || {};
  const headToHead = (Array.isArray(attributes.head_to_head) ? attributes.head_to_head : []).filter(
    (item) =>
      item &&
      Array.isArray(item.players) &&
      item.players.length === 2 &&
      Array.isArray(item.wins) &&
      item.wins.length === 2 &&
      item.wins.every(Number.isInteger)
  );
  const matches = (Array.isArray(attributes.matches) ? attributes.matches : [])
    .filter((match) => match && typeof match.ended === "string" && Array.isArray(match.players))
    .map((match) => ({
      ended: match.ended,
      game: match.game,
      winner: finite(match.winner),
      // A tournament match that ended level.
      draw: match.draw === true,
      // Both players of the winning team, in a team match.
      winners: Array.isArray(match.winners) ? match.winners.filter(Number.isInteger) : [finite(match.winner)],
      legsToWin: finite(match.legs_to_win) ?? 1,
      setsToWin: finite(match.sets_to_win) ?? 1,
      players: match.players.filter((player) => player && typeof player === "object"),
      // The history keeps the numbers of its summary, which the card asks for.
      details: match.details === true,
    }));
  return { players, headToHead, matches };
}

// The recent matches the card lists before a link to all of them.
const MATCHES_SHOWN = 10;

// What the card keeps the summary of a match of the history under: the end of the
// match, and the names of its players, which a renamed profile changes.
export const matchKey = (match) => [match.ended, ...match.players.map((player) => named(player.name) ?? "")].join("\n");

// The summary of a match of the history, as the integration answers for it: its
// numbers, with the format and the winner of the match.
export const historySummary = (match, numbers) =>
  summaryOf(numbers, match.winner, match.ended, { legsToWin: match.legsToWin, setsToWin: match.setsToWin });

// What a player won in a match of the history: sets when the match had sets,
// otherwise legs. Up to version 1.5, winning the match took the winner's legs
// of the deciding set away again; a match won in legs had all it needed.
export function historyScore(match, player, index) {
  if (match.setsToWin > 1) return finite(player.sets) ?? 0;
  const legs = finite(player.legs) ?? 0;
  return match.winners.includes(index + 1) ? Math.max(legs, match.legsToWin) : legs;
}

// The actions of the profile menu of the players card, in their order, with the title of
// the dialog that asks before each one and the words of the button that does it.
export const MANAGE_ACTIONS = {
  rename: { title: "rename_title", button: "manage_rename" },
  merge: { title: "merge_title", button: "merge_button" },
  delete: { title: "delete_title", button: "manage_delete" },
};
const MANAGE_LABELS = { rename: "manage_rename", merge: "manage_merge", delete: "manage_delete" };

// The small dart beside the name, which opens its editor: for everybody, not only administrators.
const profileDart = (player, ui) =>
  player.dart &&
  dressButton(player.dart, fill(ui.t("dress"), { name: player.name }), `data-dress="${escapeHtml(player.name)}" data-focus="${escapeHtml(`dress:${player.name}`)}"`);

// The button that opens the menu of a profile, and the menu while it is open: Merge into
// only where there is another profile to merge into.
function manageHtml(name, ui, others) {
  const open = ui.menu === name;
  const label = escapeHtml(fill(ui.t("manage_player"), { name }));
  const button =
    `<button type="button" class="manage" data-manage="${escapeHtml(name)}" data-focus="${escapeHtml(`manage:${name}`)}"` +
    ` aria-haspopup="menu" aria-expanded="${open}" aria-label="${label}"><span aria-hidden="true">⋮</span></button>`;
  if (!open) return button;
  const items = Object.keys(MANAGE_ACTIONS)
    .filter((action) => action !== "merge" || others)
    .map(
      (action) =>
        `<button type="button" role="menuitem" tabindex="-1" data-action="${action}" data-focus="menu:${action}">` +
        `${escapeHtml(ui.t(MANAGE_LABELS[action]))}</button>`
    )
    .join("");
  return `${button}<div class="manage-menu" role="menu" aria-label="${label}">${items}</div>`;
}

// Up to this many players stand side by side in one table, so that nobody scrolls from one
// to the other to compare them; more, and one alone, have a tile each.
export const COMPARED = 4;
export const compared = (view) => view.players.length > 1 && view.players.length <= COMPARED;

// The players side by side: a column for each, a row for each number, the best one marked
// where the players differ.
function compareHtml(view, ui) {
  const { t, format, percent } = ui;
  const { players } = view;
  const shown = (digits) => (value) => (value === null ? "–" : format(value, digits));
  const row = (label, values, show, lowest = false) => {
    const known = values.filter((value) => value !== null);
    if (!known.length) return "";
    const best = lowest ? Math.min(...known) : Math.max(...known);
    const differ = known.length > 1 && known.some((value) => value !== best);
    const cells = values.map((value) => {
      const top = differ && value === best;
      return `<td${top ? ' class="best"' : ""}>${escapeHtml(show(value))}${top ? `<span class="visually-hidden"> ${escapeHtml(t("compare_best"))}</span>` : ""}</td>`;
    });
    return `<tr><th scope="row">${escapeHtml(label)}</th>${cells.join("")}</tr>`;
  };
  const of = (key) => players.map((player) => player[key]);
  const share = (won, played) =>
    `<tr><th scope="row">${escapeHtml(t(won === "legsWon" ? "profile_legs" : "profile_matches"))}</th>` +
    `${players.map((player) => `<td>${player[won]}/${player[played]}</td>`).join("")}</tr>`;
  const legs = [...new Set(players.flatMap((player) => player.fewestDarts.map((best) => best.game)))].sort((a, b) => a - b);
  const heads = players.map(
    (player) =>
      `<th scope="col" class="profile"><div class="profile-name">${avatarHtml(ui.avatar?.(player.name))}${profileDart(player, ui) ?? ""}` +
      `<span>${escapeHtml(player.name)}</span>${ui.manage ? manageHtml(player.name, ui, true) : ""}</div></th>`
  );
  return (
    `<table class="compare"><thead><tr><td></td>${heads.join("")}</tr></thead><tbody>` +
    share("legsWon", "legsPlayed") +
    share("matchesWon", "matchesPlayed") +
    row(t("rating"), of("rating"), shown(0)) +
    row(t("average"), of("average"), shown(1)) +
    row(t("first_9"), of("first9"), shown(1)) +
    row(t("checkout_short"), of("checkoutRate"), (value) => percent(value, 1)) +
    row(t("cricket_mpr"), of("mpr"), shown(2)) +
    row(t("best_mpr"), of("bestMpr"), shown(2)) +
    row(t("highest"), of("highestVisit"), shown(0)) +
    row(t("highest_checkout"), of("highestCheckout"), shown(0)) +
    legs
      .map((game) =>
        row(
          fill(t("best_leg"), { game }),
          players.map((player) => player.fewestDarts.find((best) => best.game === game)?.darts ?? null),
          (value) => (value === null ? "–" : fill(t("unit_darts"), { value })),
          true
        )
      )
      .join("") +
    `</tbody></table>`
  );
}

export function playersHtml(view, ui) {
  const { t, format, percent } = ui;
  const value = (number, digits = 0) => (number === null ? "–" : format(number, digits));
  const tiles = () => view.players
    .map((player) => {
      const rows = [
        ...(player.rating === null ? [] : [[t("rating"), value(player.rating)]]),
        [t("average"), value(player.average, 1)],
        [t("first_9"), value(player.first9, 1)],
        [t("checkout_short"), percent(player.checkoutRate, 1)],
        ...(player.mpr === null ? [] : [[t("cricket_mpr"), value(player.mpr, 2)]]),
        ...(player.bestMpr === null ? [] : [[t("best_mpr"), value(player.bestMpr, 2)]]),
        [t("highest"), value(player.highestVisit)],
        [t("highest_checkout"), value(player.highestCheckout)],
        ...player.fewestDarts.map((best) => [
          fill(t("best_leg"), { game: best.game }),
          fill(t("unit_darts"), { value: best.darts }),
        ]),
      ];
      return (
        `<div class="profile"><div class="profile-name">${avatarHtml(ui.avatar?.(player.name))}${profileDart(player, ui) ?? ""}` +
        `<span>${escapeHtml(player.name)}</span>${ui.manage ? manageHtml(player.name, ui, view.players.length > 1) : ""}</div>` +
        `<div class="muted">${escapeHtml(
          `${t("profile_legs")} ${player.legsWon}/${player.legsPlayed} · ` +
            `${t("profile_matches")} ${player.matchesWon}/${player.matchesPlayed}`
        )}</div><dl>${rows
          .map(([name, shown]) => `<dt>${escapeHtml(name)}</dt><dd>${escapeHtml(shown)}</dd>`)
          .join("")}</dl></div>`
      );
    })
    .join("");
  const headToHead = view.headToHead
    .map((item) => {
      const total = item.wins[0] + item.wins[1];
      const share = total ? Math.round((item.wins[0] * 100) / total) : 50;
      return (
        `<div class="versus"><span class="who">${escapeHtml(item.players[0])}</span>` +
        `<span class="tally">${item.wins[0]} : ${item.wins[1]}</span>` +
        `<span class="who right">${escapeHtml(item.players[1])}</span>` +
        `<div class="balance"><i style="width:${share}%"></i></div></div>`
      );
    })
    .join("");
  return { players: compared(view) ? compareHtml(view, ui) : tiles(), headToHead, matches: matchesHtml(view, ui) };
}

// The evening -----------------------------------------------------------------

// An evening is over once nobody has thrown for so long, in milliseconds, as evening.py has it.
const QUIET = 6 * 3600000;

// What the evening at the board has brought so far (evening.py), with whoever has won most first;
// null as long as nobody has played against anybody. `left` is how long it goes on without a dart.
export function eveningView(practice) {
  const { bot: plays, evening } = practice?.attributes ?? {};
  const { last, legs, matches, players, leaders } = evening ?? {};
  if (!Array.isArray(players) || !players.length || (players.length < 2 && !matches)) return null;
  const most = (one, other) => other.matches - one.matches || other.legs - one.legs;
  return {
    left: Math.max(0, Date.parse(last) + QUIET - Date.now()) || 0,
    legs: finite(legs) ?? 0,
    matches: finite(matches) ?? 0,
    players: players
      .map(({ key, name, bot, guest, seat, player, legs: won, matches: games, highest_visit: highest }) => ({
        name: named(name),
        // One line for all the bots of the evening, called as the one that plays now.
        ...botOf({ bot, bot_name: finite(player) === null ? null : plays?.name }),
        // A guest without a name is called as on the scoreboard, also once the match is over, and has a
        // number of the evening where somebody else is called so now.
        guest: finite(guest),
        seat: finite(seat) ?? finite(player),
        legs: finite(won) ?? 0,
        matches: finite(games) ?? 0,
        highest: finite(highest),
        leads: Array.isArray(leaders) && leaders.includes(key),
      }))
      .sort(most),
  };
}

export function eveningHtml(view, ui) {
  const t = (key) => escapeHtml(ui.t(key));
  const nameOf = ({ name, bot, botName, seat, guest }) => {
    if (bot) return botTitle(ui.t, botName);
    return name ?? (seat === null ? `${ui.t("lobby_guest")} ${guest}` : `${ui.t("score_player")} ${seat}`);
  };
  const rows = view.players.map((player) => {
    const name = nameOf(player);
    return (
      `<tr${player.leads ? ' class="leads"' : ""}><th scope="row"><span class="guest">${avatarHtml(ui.avatar?.(name))}<span>${escapeHtml(name)}</span>` +
      `${player.leads ? `<span class="bed">${t("evening_leads")}</span>` : ""}</span></th>` +
      `<td>${player.matches}</td><td>${player.legs}</td><td>${player.highest ?? "–"}</td></tr>`
    );
  });
  const played = [["profile_matches", view.matches], ["profile_legs", view.legs]].map(([key, count]) => `${t(key)} ${count}`).join(" · ");
  return (
    `<table class="guests"><thead><tr><td rowspan="2"></td><th scope="colgroup" colspan="2">${t("evening_won")}</th><th scope="col" rowspan="2">${t("highest")}</th></tr>` +
    `<tr><th scope="col">${t("profile_matches")}</th><th scope="col">${t("profile_legs")}</th></tr></thead><tbody>${rows.join("")}</tbody></table>` +
    `<div class="evening-foot"><span class="muted">${t("evening_played")}: ${played}</span>` +
    `<button type="button" class="action${ui.sure ? " confirm" : ""}" data-new-evening data-focus="new-evening">${t(ui.sure ? "confirm" : "evening_new")}</button></div>`
  );
}

// The recent matches, the latest first and the rest behind a link. A match whose
// summary the history keeps opens it below its row, as the integration answers for it.
function matchesHtml(view, ui) {
  const { t, date } = ui;
  const shown = { open: new Set(), summaries: new Map(), all: false, ...ui.matches };
  const listed = shown.all ? view.matches : view.matches.slice(0, MATCHES_SHOWN);
  const rows = listed
    .map((match) => {
      const players = match.players
        .map((player, index) => {
          const who = playerName(ui, { ...botOf(player), name: player.name, player: index + 1 }, true);
          const name = `${who} ${historyScore(match, player, index)}`;
          const tag = match.winners.includes(index + 1) ? "b" : "span";
          return `<${tag}>${escapeHtml(name)}</${tag}>`;
        })
        .join(" · ");
      // Results count legs; a match of sets says so.
      const game = [gameName(t, match.game), match.setsToWin > 1 ? t("score_sets") : "", match.draw ? t("history_draw") : ""]
        .filter(Boolean)
        .join(" · ");
      const parts =
        `<span class="muted">${escapeHtml(date(match.ended))}</span>` +
        `<span class="game">${escapeHtml(game)}</span><span>${players}</span>`;
      if (!match.details) return `<div class="match">${parts}</div>`;
      const open = shown.open.has(match.ended);
      const row =
        `<button type="button" class="match" data-match="${escapeHtml(match.ended)}"` +
        ` data-focus="${escapeHtml(`match:${match.ended}`)}" aria-expanded="${open}">${parts}${cueHtml("expand", true)}</button>`;
      if (!open) return row;
      return `${row}<div class="match-summary">${matchSummaryHtml(match, shown.summaries.get(matchKey(match)), ui)}</div>`;
    })
    .join("");
  if (view.matches.length <= MATCHES_SHOWN) return rows;
  const words = shown.all ? t("matches_fewer") : fill(t("matches_all"), { count: ui.format(view.matches.length, 0) });
  return (
    `${rows}<button type="button" class="link more-matches" data-more-matches data-focus="matches:more"` +
    ` aria-expanded="${shown.all}">${escapeHtml(words)}${cueHtml("expand", true)}</button>`
  );
}

// The summary of an open match of the history: its table once the integration
// answered, until then that it loads, or that it did not.
function matchSummaryHtml(match, answer, ui) {
  const summary = answer?.numbers ? historySummary(match, answer.numbers) : null;
  if (summary) return summaryTable(summary, ui, match.winners.length > 1 ? [{ players: match.winners }] : []);
  // An answer without the numbers of two players is no summary either.
  const failed = Boolean(answer && answer.state !== "loading");
  const key = failed ? "match_summary_failed" : "match_summary_loading";
  return `<p class="muted"${failed ? ' role="alert"' : ""}>${escapeHtml(ui.t(key))}</p>`;
}

// Names of every player profile, for the player picker of the doubles card.
export function profileNames(hass) {
  const names = new Set();
  for (const id of Object.values(hass?.entities || {})) {
    if (id.platform !== "homedarts" || id.translation_key !== "player_profiles") continue;
    const players = hass.states?.[id.entity_id]?.attributes?.players;
    for (const player of Array.isArray(players) ? players : []) if (named(player?.name)) names.add(player.name);
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

// Badges, trends and groupings ------------------------------------------------

// The icon of every achievement; the colour of a badge tells its tier.
const ACHIEVEMENT_ICONS = {
  maximum: "mdi:crown",
  ton_plus: "mdi:arrow-up-bold-circle-outline",
  ton_forty: "mdi:rocket-launch",
  high_finish: "mdi:flag-checkered",
  short_leg: "mdi:run-fast",
  nine_darter: "mdi:star-shooting",
  legs_won: "mdi:trophy-variant-outline",
  matches_won: "mdi:trophy",
  hat_trick: "mdi:bullseye",
  all_doubles: "mdi:circle-double",
  cricket_nine: "mdi:pound",
  shanghai: "mdi:dice-multiple",
  around_the_clock: "mdi:clock-time-twelve-outline",
  bobs_27: "mdi:target",
  streak: "mdi:fire",
  darts_thrown: "mdi:arrow-projectile-multiple",
  plans_finished: "mdi:clipboard-check-outline",
};
// Bronze, silver, gold and platinum; an achievement of a single tier is gold.
const TIER_COLORS = ["#c07a3c", "#a9b6c4", GOLD, "#5fd0e8"];

export function tierColor(tier, tiers) {
  if (!tier) return null;
  return TIER_COLORS[tiers === 1 ? 2 : Math.min(tier, TIER_COLORS.length) - 1];
}

// Every player's badges from the achievements sensor: the tier reached, when,
// and how far the value has come towards the next tier.
export function badgesView(achievements) {
  const attributes = achievements?.attributes || {};
  const catalogue = (Array.isArray(attributes.catalogue) ? attributes.catalogue : []).filter(
    (item) =>
      item && typeof item.id === "string" && Array.isArray(item.tiers) && item.tiers.length && item.tiers.every(Number.isFinite)
  );
  const players = (Array.isArray(attributes.players) ? attributes.players : [])
    .filter((player) => player && named(player.name))
    .map((player) => {
      const earned = player.badges && typeof player.badges === "object" ? player.badges : {};
      const progress = player.progress && typeof player.progress === "object" ? player.progress : {};
      const badges = catalogue.map((item) => {
        const tiers = item.tiers.length;
        const reached = Number(earned[item.id]?.tier);
        const tier = Number.isInteger(reached) ? Math.min(Math.max(reached, 0), tiers) : 0;
        const dates = (Array.isArray(earned[item.id]?.dates) ? earned[item.id].dates : []).filter(
          (date) => typeof date === "string"
        );
        const value = finite(progress[item.id]);
        const goal = item.tiers[Math.min(tier, tiers - 1)];
        // A count shows how far it has come; fewest darts and yes-or-no badges do not.
        const measurable = item.lower !== true && goal > 1 && tier < tiers && value !== null;
        return {
          id: item.id,
          tier,
          tiers,
          goal,
          lower: item.lower === true,
          value,
          share: measurable ? Math.min(1, Math.max(0, value / goal)) : null,
          date: lastOf(dates) ?? null,
          dates,
        };
      });
      return { name: player.name, unlocked: badges.reduce((sum, badge) => sum + badge.tier, 0), badges };
    });
  return { players };
}

// The badges a closed gallery shows: those earned, and the next goals, the locked badges
// closest to being earned.
const BADGE_GOALS = 3;
export function shownBadges(player, locked, open) {
  if (!locked) return player.badges.filter((badge) => badge.tier);
  if (open) return player.badges;
  const goals = player.badges
    .filter((badge) => !badge.tier)
    .sort((a, b) => (b.share ?? -1) - (a.share ?? -1))
    .slice(0, BADGE_GOALS);
  return player.badges.filter((badge) => badge.tier || goals.includes(badge));
}

export function badgesHtml(player, ui, locked = true, open = true) {
  const { t, format, date } = ui;
  const before = open && locked ? shownBadges(player, true, false) : null;
  return shownBadges(player, locked, open)
    .map((badge) => {
      const tier = badge.tier && badge.tiers > 1 ? t(`tier_${Math.min(badge.tier, 4)}`) : "";
      const title = `${t(`achievement_${badge.id}`)}${tier ? ` · ${tier}` : ""}`;
      const goal = fill(t(`achievement_${badge.id}_goal`), { value: format(badge.goal) });
      // An earned tier names the goal of the one after it.
      const next = badge.tier && badge.tier < badge.tiers ? fill(t("badge_next"), { goal }) : goal;
      let status = t("badge_locked");
      if (badge.share !== null) status = fill(t("badge_progress"), { value: format(badge.value), goal: format(badge.goal) });
      else if (badge.lower && badge.value !== null && badge.tier < badge.tiers) status = fill(t("badge_best"), { value: format(badge.value) });
      else if (badge.tier) status = fill(t("badge_earned"), { date: date(badge.date) });
      const bar = badge.share === null ? "" : `<span class="badge-bar"><i style="width:${fmt(badge.share * 100)}%"></i></span>`;
      const color = tierColor(badge.tier, badge.tiers);
      return (
        `<div class="badge${badge.tier ? "" : " locked"}${before && !before.includes(badge) ? " appear" : ""}"` +
        ` data-badge="${escapeHtml(badge.id)}"` +
        `${color ? ` style="--tier:${color}"` : ""}>` +
        `<span class="badge-icon"><ha-icon icon="${ACHIEVEMENT_ICONS[badge.id] ?? "mdi:medal-outline"}"></ha-icon></span>` +
        `<span class="badge-text"><b>${escapeHtml(title)}</b><span>${escapeHtml(next)}</span>` +
        `<span class="muted">${escapeHtml(status)}</span>${bar}</span></div>`
      );
    })
    .join("");
}

// The weekly sums of a player's trend that its figures come from.
const TREND_SUMS = [
  "darts",
  "x01_darts",
  "x01_points",
  "first9_points",
  "first9_darts",
  "at_double",
  "checkouts",
  "double_attempts",
  "double_hits",
  "maximums",
];
export const ratioOf = (part, whole, factor) => (whole > 0 ? (part * factor) / whole : null);
const TREND_METRICS = [
  { key: "average", label: "average", digits: 1, of: (sums) => ratioOf(sums.x01_points, sums.x01_darts, 3) },
  { key: "first_9", label: "first_9", digits: 1, of: (sums) => ratioOf(sums.first9_points, sums.first9_darts, 3) },
  {
    key: "checkout_rate",
    label: "checkout_short",
    digits: 1,
    percent: true,
    of: (sums) => ratioOf(sums.checkouts, sums.at_double, 100),
  },
  {
    key: "doubles_rate",
    label: "doubles_rate_short",
    digits: 1,
    percent: true,
    of: (sums) => ratioOf(sums.double_hits, sums.double_attempts, 100),
  },
  // A sum, not a ratio: its arrow compares the darts of a complete week.
  { key: "darts", label: "darts", digits: 0, perWeek: true, of: (sums) => (sums.darts > 0 ? sums.darts : null) },
];

// The last weeks of a trend, oldest first, each with its sums.
export function trendWeeks(trend, size) {
  const weeks = Array.isArray(trend?.weeks) ? trend.weeks.filter((week) => typeof week === "string") : [];
  const count = Math.min(Math.max(1, Math.round(size) || 1), weeks.length);
  const first = weeks.length - count;
  return weeks.slice(first).map((week, index) => {
    const sums = { week };
    for (const name of TREND_SUMS) sums[name] = finite(trend[name]?.[first + index]) ?? 0;
    for (const name of ["highest_checkout", "best_501", "best_mpr"]) sums[name] = finite(trend[name]?.[first + index]);
    return sums;
  });
}

// Sums of several weeks; bests keep the best week.
export function addWeeks(weeks) {
  const total = Object.fromEntries(TREND_SUMS.map((name) => [name, 0]));
  const best = (values, pick) => (values.length ? pick(...values) : null);
  for (const week of weeks) for (const name of TREND_SUMS) total[name] += week[name];
  const known = (name) => weeks.map((week) => week[name]).filter((value) => value !== null && value > 0);
  total.highest_checkout = best(known("highest_checkout"), Math.max);
  total.best_501 = best(known("best_501"), Math.min);
  total.best_mpr = best(known("best_mpr"), Math.max);
  return total;
}

// Every figure of a player's trend: its value over the weeks, the value of each
// week for the sparkline, and whether the newer half of the weeks is better. A ratio
// such as the average compares the two halves. A sum such as the darts compares what
// a week of either half adds up to, a week without darts with none, and only the
// complete weeks: the newer half can hold a week more than the older one, and the
// last week is the current one, which has only begun.
export function trendView(trend, size = 12) {
  const weeks = trendWeeks(trend, size);
  return TREND_METRICS.map((metric) => {
    const compared = metric.perWeek ? weeks.slice(0, -1) : weeks;
    const half = Math.floor(compared.length / 2);
    const figure = (part) => {
      const value = metric.of(addWeeks(part));
      return metric.perWeek && part.length ? (value ?? 0) / part.length : value;
    };
    const before = figure(compared.slice(0, half));
    const after = figure(compared.slice(half));
    // Without both halves there is nothing to compare, and no arrow; neither without a
    // figure in any of the weeks compared, such as complete weeks without darts.
    let direction = null;
    if (before !== null && after !== null && metric.of(addWeeks(compared)) !== null) {
      direction = "steady";
      const change = after - before;
      if (Math.abs(change) >= Math.max(0.5, Math.abs(before) * 0.02)) direction = change > 0 ? "up" : "down";
    }
    return {
      key: metric.key,
      label: metric.label,
      digits: metric.digits,
      percent: metric.percent === true,
      values: weeks.map((week) => metric.of(week)),
      value: metric.of(addWeeks(weeks)),
      direction,
    };
  });
}

// A small line of the weekly values. It runs on through the weeks without a value, whose
// stretch is dashed, so that it never breaks into pieces; a single value is a dot.
export function sparkline(values) {
  const known = values.map((value, index) => [index, value]).filter(([, value]) => value !== null);
  if (!known.length) return "";
  const low = Math.min(...known.map(([, value]) => value));
  const high = Math.max(...known.map(([, value]) => value));
  const x = (index) => fmt(values.length > 1 ? (index * 100) / (values.length - 1) : 50);
  const y = (value) => fmt(high === low ? 12 : 21 - ((value - low) / (high - low)) * 18);
  const point = ([index, value]) => `${x(index)},${y(value)}`;
  const runs = [[known[0]]];
  const gaps = [];
  known.slice(1).forEach((item, at) => {
    const before = known[at];
    if (item[0] === before[0] + 1) lastOf(runs).push(item);
    else {
      gaps.push([before, item]);
      runs.push([item]);
    }
  });
  const line = (points, style = "") => `<polyline${style ? ` class="${style}"` : ""} points="${points.map(point).join(" ")}"/>`;
  const lines =
    known.length === 1
      ? line([known[0], known[0]], "dot")
      : [...gaps.map((pair) => line(pair, "gap")), ...runs.filter((run) => run.length > 1).map((run) => line(run))].join("");
  const end = point(lastOf(known));
  return (
    `<svg class="spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">` +
    `${lines}<polyline class="dot last" points="${end} ${end}"/></svg>`
  );
}

const TREND_ARROWS = { up: "↗", down: "↘", steady: "→" };

export function trendsHtml(players, ui) {
  const { t, format, percent } = ui;
  return players
    .map((player) => {
      const metrics = player.metrics
        .map((metric) => {
          const shown =
            metric.value === null ? "–" : metric.percent ? percent(metric.value, metric.digits) : format(metric.value, metric.digits);
          const trend = metric.direction ? t(`trend_${metric.direction}`) : "";
          const arrow = metric.direction
            ? ` <span class="arrow ${metric.direction}" role="img" title="${escapeHtml(trend)}" aria-label="${escapeHtml(trend)}">` +
              `${TREND_ARROWS[metric.direction]}</span>`
            : "";
          return (
            `<div class="trend" data-metric="${metric.key}"><span class="trend-label">${escapeHtml(t(metric.label))}</span>` +
            `<span class="trend-value">${escapeHtml(shown)}${arrow}</span>` +
            `${sparkline(metric.values)}</div>`
          );
        })
        .join("");
      return (
        `<div class="trend-player"><div class="trend-name">${escapeHtml(player.name)}</div>` +
        `<div class="trends balanced n${player.metrics.length}">${metrics}</div></div>`
      );
    })
    .join("");
}

// Trends and groupings of every named player from the profiles sensor.
export function progressView(profiles, weeks = 12) {
  return (Array.isArray(profiles?.attributes?.players) ? profiles.attributes.players : [])
    .filter((player) => player && named(player.name))
    .map((player) => ({
      name: player.name,
      metrics: trendView(player.trend, weeks),
      groups: spreadView(player.spread),
      // A trend takes two weeks with darts: one alone only repeats the statistics above.
      active: trendWeeks(player.trend, weeks).filter((week) => week.darts > 0 || week.x01_darts > 0).length > 1,
    }));
}
