/*
 * Tournaments: the table, the groups and the bracket, the next match with its countdown, and
 * what the caller says of them.
 */

import { lastOf } from "./older-browsers.js";
import { escapeHtml, fill, formatClock } from "./texts.js";
import { avatarHtml, finite, named, usable } from "./entities.js";
import { gameGroup, gameName } from "./games.js";

const TOURNAMENT_STATUS = ["playing", "waiting", "finished"];
export const TOURNAMENT_FORMATS = ["round_robin", "knockout", "double_knockout", "groups_knockout"];
// The players of every format of the start_tournament action, at least and at most.
const TOURNAMENT_PLAYERS = {
  round_robin: [3, 8],
  knockout: [3, 32],
  double_knockout: [3, 32],
  groups_knockout: [6, 32],
};
export const tournamentPlayers = (format) => TOURNAMENT_PLAYERS[format];
// How a player who comes late joins a tournament of every format.
export const LATE_HINTS = {
  round_robin: "tournament_join_hint",
  knockout: "tournament_join_bracket",
  double_knockout: "tournament_join_bracket",
  groups_knockout: "tournament_join_groups",
};
// Two to eight groups of three to eight players, of which one to four go on into
// the knockout; without a number, groups of about four players and two go on.
export const GROUP_LIMITS = { groups: [2, 8], size: [3, 8], advance: 4, about: 4, through: 2 };
// A tournament match the best of two to 21 legs; none plays the legs and sets to win.
export const BEST_OF_LIMITS = [2, 21];
// The formats with tables, and the points of a win, a draw and a loss in them: two,
// one and none unless the board has others, up to ten each.
export const TABLE_FORMATS = ["round_robin", "groups_knockout"];
export const TABLE_POINTS = ["win_points", "draw_points", "loss_points"];
const DEFAULT_POINTS = [2, 1, 0];
const POINTS_LIMIT = 10;

// The best of a number of legs as the board has it, 0 for none.
export const bestOfLegs = (value) =>
  Number.isInteger(value) && value >= BEST_OF_LIMITS[0] && value <= BEST_OF_LIMITS[1] ? value : 0;

// The points of the tables as the board has them, where they rank a table: a win
// worth more than a loss, a draw from a loss to a win; the defaults otherwise.
export function tablePoints(board) {
  const points = TABLE_POINTS.map((key) => board[key]);
  const [win, draw, loss] = points;
  const counts = points.every((value) => Number.isInteger(value) && value >= 0 && value <= POINTS_LIMIT);
  const used = counts && loss <= draw && draw <= win && loss < win ? points : DEFAULT_POINTS;
  return Object.fromEntries(TABLE_POINTS.map((key, index) => [key, used[index]]));
}

// One step of the points of a win, a draw or a loss that keeps them ranking a table:
// a win stays above a loss, and a draw from a loss to a win.
export function pointsStep(choice, key, step) {
  const { win_points: win, draw_points: draw, loss_points: loss } = choice;
  if (key === "win_points") {
    const raised = Math.min(Math.max(win + step, 1), POINTS_LIMIT);
    const drawn = Math.min(draw, raised);
    return { win_points: raised, draw_points: drawn, loss_points: Math.min(loss, drawn, raised - 1) };
  }
  if (key === "draw_points") return { draw_points: Math.min(Math.max(draw + step, loss), win) };
  return { loss_points: Math.min(Math.max(loss + step, 0), draw, win - 1) };
}
// A knockout has a match for third place from four players, also after the groups.
export const THIRD_PLACE_PLAYERS = 4;
export const THIRD_PLACE_FORMATS = ["knockout", "groups_knockout"];

// Whether this many players make that many groups of three to eight players, each
// with more players than go on.
function groupsFit(count, groups, advance = 1) {
  const smallest = Math.floor(count / groups);
  return (
    groups >= GROUP_LIMITS.groups[0] &&
    groups <= GROUP_LIMITS.groups[1] &&
    smallest >= GROUP_LIMITS.size[0] &&
    Math.ceil(count / groups) <= GROUP_LIMITS.size[1] &&
    advance < smallest
  );
}

// The groups of the new game screen for its players: a number that no longer fits
// leaves it to the board (0, about four players a group), and fewer players go on
// where the groups are small.
export function groupSetup(choice) {
  const count = choice.players.length;
  const options = Array.from({ length: GROUP_LIMITS.groups[1] - 1 }, (_, index) => index + 2).filter((groups) =>
    groupsFit(count, groups)
  );
  const groups = options.includes(choice.groups) ? choice.groups : 0;
  const shown = groups || Math.min(Math.max(Math.floor(count / GROUP_LIMITS.about), 2), GROUP_LIMITS.groups[1]);
  const most = Math.max(Math.min(Math.floor(count / shown) - 1, GROUP_LIMITS.advance), 1);
  const advance = Math.min(Math.max(choice.advance ?? GROUP_LIMITS.through, 1), most);
  return { groups, shown, options: [0, ...options], advance, most };
}

// The players of the knockout: all of them, or those who go on after the groups.
export const knockoutPlayers = (choice) => {
  if (choice.format !== "groups_knockout") return choice.players.length;
  const { shown, advance } = groupSetup(choice);
  return shown * advance;
};

// A match of the tournament sensor: its players, the winner and the result.
function tournamentMatch(item) {
  if (!item || typeof item !== "object") return null;
  const pair = (list, read) => [0, 1].map((index) => read(Array.isArray(list) ? list[index] : undefined));
  return {
    match: finite(item.match),
    round: finite(item.round) ?? 1,
    stage: named(item.stage) ?? "",
    group: named(item.group),
    players: pair(item.players, named),
    winner: named(item.winner),
    draw: item.draw === true,
    bye: item.bye === true,
    // Won without a dart, because the other player left the tournament.
    walkover: item.walkover === true,
    legs: pair(item.legs, (value) => finite(value) ?? 0),
    sets: pair(item.sets, (value) => finite(value) ?? 0),
    ended: named(item.ended),
  };
}

// The tournament being played or just finished, from its sensor; null without one.
export function tournamentView(state) {
  const attributes = state?.attributes ?? {};
  if (!usable(state) || !TOURNAMENT_STATUS.includes(attributes.status)) return null;
  const list = (value) => (Array.isArray(value) ? value : []);
  const game = Number.isInteger(attributes.game) ? attributes.game : named(attributes.game);
  const nextAt = Date.parse(attributes.next_at);
  const endsAt = Date.parse(attributes.ends_at);
  const rows = (value) =>
    list(value)
      .filter((row) => named(row?.name))
      .map((row) => ({
        position: finite(row.position) ?? 0,
        name: row.name,
        played: finite(row.played) ?? 0,
        won: finite(row.won) ?? 0,
        drawn: finite(row.drawn) ?? 0,
        lost: finite(row.lost) ?? 0,
        legsFor: finite(row.legs_for) ?? 0,
        legsAgainst: finite(row.legs_against) ?? 0,
        difference: finite(row.leg_difference) ?? 0,
        points: finite(row.points) ?? 0,
        average: finite(row.average ?? row.mpr),
      }));
  const rounds = (value) =>
    list(value)
      .filter((round) => named(round?.stage))
      .map((round) => ({ stage: round.stage, matches: list(round.matches).map(tournamentMatch).filter(Boolean) }));
  return {
    stage: state.state,
    status: attributes.status,
    format: TOURNAMENT_FORMATS.includes(attributes.format) ? attributes.format : "round_robin",
    game,
    // Cricket ranks by marks per round, X01 by the 3-dart average.
    mpr: typeof game === "string",
    setsToWin: finite(attributes.sets_to_win) ?? 1,
    // Every match the best of this many legs, 0 for the legs and sets to win, and
    // whether a match of the round robin or of a group can end in a draw.
    bestOf: finite(attributes.best_of) ?? 0,
    draws: attributes.draws === true,
    // The points of a win, a draw and a loss in the tables.
    points: TABLE_POINTS.map((key, index) => finite(attributes[key]) ?? DEFAULT_POINTS[index]),
    played: finite(attributes.matches_played) ?? 0,
    total: finite(attributes.matches_total) ?? 0,
    current: tournamentMatch(attributes.current),
    next: tournamentMatch(attributes.next),
    // False while the board waits for a match another board still plays.
    nextReady: attributes.next_ready !== false,
    last: tournamentMatch(attributes.last_result),
    nextAt: Number.isFinite(nextAt) ? nextAt : null,
    pause: finite(attributes.pause) ?? 0,
    summary: finite(attributes.summary) ?? 8,
    winner: named(attributes.winner),
    // The players who left the tournament, and those who may still have a match.
    withdrawn: list(attributes.withdrawn).map(named).filter(Boolean),
    active: list(attributes.active_players).map(named).filter(Boolean),
    started: named(attributes.started),
    standings: rows(attributes.standings),
    // The tables of the groups, and how many of each go on into the knockout.
    groups: list(attributes.groups)
      .filter((group) => named(group?.group))
      .map((group) => ({ name: group.group, standings: rows(group.standings) })),
    advance: finite(attributes.advance) ?? 0,
    bracket: rounds(attributes.bracket),
    // The losers' bracket of a double elimination.
    losers: rounds(attributes.losers_bracket),
    // A tournament on several boards: the board of the sensor, from 1, and every
    // board with its match, or when its next match starts.
    board: finite(attributes.board),
    boards: list(attributes.boards)
      .filter((item) => named(item?.name))
      .map((item) => {
        const at = Date.parse(item.next_at);
        return {
          board: finite(item.board),
          name: item.name,
          match: finite(item.match),
          players: list(item.players).map(named).filter(Boolean),
          nextAt: Number.isFinite(at) ? at : null,
        };
      }),
    // When the tournament is expected to end.
    endsAt: Number.isFinite(endsAt) ? endsAt : null,
  };
}

// The numbered rounds: of a round robin or a group, and of the two brackets of a
// double elimination.
const NUMBERED_ROUNDS = ["round", "winners_round", "losers_round"];

// "Round 2", "Losers round 3", or a knockout stage such as "Semi-final".
export function stageName(t, stage) {
  const [, kind, round] = /^(\w+?)_(\d+)$/.exec(stage) ?? [];
  return NUMBERED_ROUNDS.includes(kind) ? fill(t(`tournament_${kind}`), { round }) : t(`tournament_stage_${stage}`);
}

// The stage of a match, with its group: "Group B · Round 2".
const matchStage = (t, match) =>
  [match.group ? fill(t("tournament_group"), { group: match.group }) : "", stageName(t, match.stage)]
    .filter(Boolean)
    .join(" · ");

// The tournament round of a match, for the scoreboard's match view.
export function tournamentLabel(view, match, t) {
  return [
    t("tournament"),
    matchStage(t, match),
    fill(t("tournament_match"), { match: match.match, matches: view.total }),
  ].join(" · ");
}

// Whether the practice game plays this match: the same two players, in order.
export const playsMatch = (names, match) =>
  Boolean(match) && names.length === 2 && match.players.every((name, index) => name === names[index]);

const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "0");

// The round robin table, with the players of the next match marked. The table of a
// group leaves out the matches, the legs and the average, and marks the places that
// go on into the knockout.
function tournamentTable(view, ui, { standings = view.standings, through = 0 } = {}) {
  const { t, format } = ui;
  const compact = through > 0;
  const [win, draw, loss] = view.points;
  const long = (key) => (key === "tournament_points" ? fill(t(`${key}_long`), { win, draw, loss }) : t(`${key}_long`));
  const column = (key) => `<th scope="col"><abbr title="${escapeHtml(long(key))}">${escapeHtml(t(key))}</abbr></th>`;
  const statistic = view.mpr
    ? `<th scope="col">${escapeHtml(t("cricket_mpr"))}</th>`
    : `<th scope="col"><abbr title="${escapeHtml(t("average_long"))}">Ø</abbr></th>`;
  const next = new Set((view.status === "waiting" ? view.next : view.current)?.players ?? []);
  const rows = standings.map((row) => {
    const kind = [
      row.name === view.winner ? "champion" : next.has(row.name) ? "next" : "",
      row.position <= through ? "through" : "",
    ].filter(Boolean);
    const goes = row.position <= through ? ` <span class="visually-hidden">${escapeHtml(t("tournament_through"))}</span>` : "";
    const left = view.withdrawn.includes(row.name) ? ` <small class="left">${escapeHtml(t("tournament_left"))}</small>` : "";
    return (
      `<tr${kind.length ? ` class="${kind.join(" ")}"` : ""}><td class="rank">${row.position}</td>` +
      `<th scope="row" class="who"><span class="player-name">${avatarHtml(ui.avatar(row.name))}` +
      `<span>${escapeHtml(row.name)}</span>${left}${goes}</span></th>` +
      (compact ? "" : `<td>${row.played}</td>`) +
      `<td>${row.won}</td>${view.draws ? `<td>${row.drawn}</td>` : ""}<td>${row.lost}</td>` +
      (compact ? "" : `<td>${row.legsFor}:${row.legsAgainst}</td>`) +
      `<td>${signed(row.difference)}</td>` +
      (compact ? "" : `<td>${row.average === null ? "–" : escapeHtml(format(row.average, view.mpr ? 2 : 1))}</td>`) +
      `<td class="points">${row.points}</td></tr>`
    );
  });
  // Draws have a column of their own where a match can end in one.
  const results = ["tournament_won", ...(view.draws ? ["tournament_drawn"] : []), "tournament_lost"];
  const columns = compact
    ? [...results, "tournament_difference"]
    : ["tournament_played", ...results, "tournament_legs", "tournament_difference"];
  return (
    `<table class="standings"><thead><tr><th scope="col" class="rank">#</th>` +
    `<th scope="col" class="who">${escapeHtml(t("tournament_player"))}</th>` +
    columns.map(column).join("") +
    `${compact ? "" : statistic}${column("tournament_points")}</tr></thead><tbody>${rows.join("")}</tbody></table>`
  );
}

// The tables of the groups side by side, the places that go on marked.
function tournamentGroups(view, ui) {
  const { t } = ui;
  const tables = view.groups.map(
    (group) =>
      `<section class="group"><div class="section-label">${escapeHtml(fill(t("tournament_group"), { group: group.name }))}</div>` +
      `${tournamentTable(view, ui, { standings: group.standings, through: view.advance })}</section>`
  );
  return `<div class="groups">${tables.join("")}</div>`;
}

// Whether the knockout after the groups has begun: a place of it has a player.
const knockoutBegun = (view) =>
  view.bracket.some((round) => round.matches.some((match) => match.players.some((name) => name !== null)));

// When the tournament is expected to end, until that time has passed. On several
// boards, above it what every board plays, or when its next match starts, the board
// of the card marked.
export function tournamentBoards(view, ui, now = Date.now()) {
  const { t } = ui;
  const time = ui.time ?? ((moment) => formatClock(null, moment).time);
  const ends =
    view.endsAt !== null && view.endsAt > now
      ? `<p class="forecast">${escapeHtml(fill(t("tournament_ends"), { time: time(view.endsAt) }))}</p>`
      : "";
  if (view.boards.length < 2) return ends;
  const rows = view.boards.map((board) => {
    const playing = board.players.length === 2;
    const waits =
      board.nextAt !== null && board.nextAt > now
        ? fill(t("tournament_board_next"), { time: time(board.nextAt) })
        : t("tournament_board_free");
    const match = playing
      ? `${escapeHtml(board.players[0])} <span class="vs">${escapeHtml(t("tournament_vs"))}</span> ${escapeHtml(board.players[1])}`
      : escapeHtml(waits);
    const kind = [playing ? "playing" : "waiting", board.board !== null && board.board === view.board ? "own" : ""];
    return (
      `<li class="${kind.filter(Boolean).join(" ")}"><span class="board-name">${escapeHtml(board.name)}</span>` +
      `<span class="board-match">${match}</span></li>`
    );
  });
  return `<section class="boards" aria-label="${escapeHtml(t("tournament_boards"))}"><ul>${rows.join("")}</ul>${ends}</section>`;
}

// What shows of a tournament between its matches and in idle mode: the boards of a
// tournament on several boards and the expected end, then the table of a round robin,
// the groups until their knockout begins, and the brackets.
function tournamentBody(view, ui, fresh = new Set()) {
  return tournamentBoards(view, ui) + tournamentStage(view, ui, fresh);
}

function tournamentStage(view, ui, fresh) {
  if (view.format === "round_robin") return tournamentTable(view, ui);
  if (view.format === "groups_knockout" && !knockoutBegun(view)) return tournamentGroups(view, ui);
  // Both brackets of a double elimination share the screen, one above the other.
  const rows = bracketRows(view.bracket) + bracketRows(view.losers);
  if (!view.losers.length) return tournamentBracket(view, ui, fresh, rows);
  return (
    tournamentBracket(view, ui, fresh, rows) +
    `<div class="section-label losers-label">${escapeHtml(ui.t("tournament_losers_bracket"))}</div>` +
    tournamentBracket({ ...view, bracket: view.losers, winner: null }, ui, fresh, rows)
  );
}

// The matches one above the other in the fullest round of a bracket.
const bracketRows = (bracket) => Math.max(0, ...bracket.map((round) => round.matches.length));

// Every place of the bracket with its player and whether the match decided it,
// so that a place filled since the last look can be animated.
export function bracketSlots(view) {
  const slots = new Map();
  for (const round of [...(view?.bracket ?? []), ...(view?.losers ?? [])]) {
    round.matches.forEach((match, index) => {
      const decided = match.winner !== null && !match.bye;
      match.players.forEach((name, side) => {
        slots.set(`${round.stage}-${index}-${side}`, `${name}|${decided && name === match.winner}`);
      });
    });
  }
  return slots;
}

// The places that got a player or a result since the last bracket; none at first sight.
export function freshSlots(before, after) {
  const fresh = new Set();
  if (!before) return fresh;
  for (const [key, value] of after) {
    if (before.get(key) !== value && !value.startsWith("null|")) fresh.add(key);
  }
  return fresh;
}

// The knockout bracket: a column per round; the match for third place below the final.
// The last round crowns the champion: the final, or the grand final of a double
// elimination. The more matches stand one above the other, the smaller are their boxes, so
// that a TV, where nobody scrolls, shows them all.
function tournamentBracket(view, ui, fresh, rows) {
  const { t } = ui;
  const live = (view.status === "waiting" ? view.next : view.current)?.match ?? null;
  const crown = view.winner ? lastOf(view.bracket.filter((round) => round.stage !== "third_place"))?.stage : null;
  const size = rows > 8 ? " huge" : rows > 4 ? " big" : "";
  const box = (match, stage, index) => {
    const decided = match.winner !== null && !match.bye;
    const slots = match.players.map((name, side) => {
      const key = `${stage}-${index}-${side}`;
      const classes = [
        "slot",
        name === null ? "open" : "",
        decided && name === match.winner ? "won" : "",
        decided && name !== match.winner ? "lost" : "",
        fresh.has(key) ? "fresh" : "",
      ].filter(Boolean);
      const shown = name ?? t(match.bye ? "tournament_bye" : "tournament_open");
      const result = String(view.setsToWin > 1 ? match.sets[side] : match.legs[side]);
      // Nobody threw for a walkover: the winner has the word for it, the other nothing.
      const word = `<abbr title="${escapeHtml(t("tournament_walkover_long"))}">${escapeHtml(t("tournament_walkover"))}</abbr>`;
      const score = !decided ? "" : !match.walkover ? result : name === match.winner ? word : "";
      return (
        `<div class="${classes.join(" ")}">${avatarHtml(name && ui.avatar(name))}` +
        `<span class="who">${escapeHtml(shown)}</span><span class="score">${score}</span></div>`
      );
    });
    const kind = [
      "duel",
      match.bye ? "bye" : "",
      match.walkover ? "walkover" : "",
      match.match !== null && match.match === live ? "live" : "",
      stage === crown ? "crowned" : "",
    ].filter(Boolean);
    return `<div class="${kind.join(" ")}">${slots.join("")}</div>`;
  };
  const third = view.bracket.find((round) => round.stage === "third_place");
  const columns = view.bracket
    .filter((round) => round !== third)
    .map(
      (round) =>
        `<div class="round ${escapeHtml(round.stage)}"><div class="section-label">${escapeHtml(stageName(t, round.stage))}</div>` +
        `<div class="duels">${round.matches.map((match, index) => box(match, round.stage, index)).join("")}` +
        (third && round.stage === "final"
          ? `<div class="section-label third">${escapeHtml(stageName(t, third.stage))}</div>` +
            third.matches.map((match, index) => box(match, third.stage, index)).join("")
          : "") +
        `</div></div>`
    );
  return `<div class="bracket${size}" style="--rows:${rows}">${columns.join("")}</div>`;
}

// The visit that decided the last match, taken back with its result by a second tap. The
// button has room for either of its texts all the time (data-room), so that on a phone the
// second one doesn't take it away from under the finger.
function undoButton(ui) {
  if (!ui.undo) return "";
  const texts = ["tournament_undo", "confirm"].map((key) => escapeHtml(ui.t(key)));
  const [says, other] = ui.confirmUndo ? texts.reverse() : texts;
  return (
    `<button type="button" class="undo-result${ui.confirmUndo ? " confirm" : ""}" data-tournament="undo" data-focus="undo-result"` +
    ` data-room="${other}">${says}</button>`
  );
}

// Who plays next, while the tournament waits; the countdown is filled in every second.
function tournamentNextUp(view, ui) {
  const { t } = ui;
  const match = view.status === "waiting" ? view.next : null;
  if (!match) return "";
  const [first, second] = match.players.map((name) => name ?? t("tournament_open"));
  return (
    `<div class="next-up"><span class="section-label">${escapeHtml(
      `${t("tournament_next")} · ${matchStage(t, match)}`
    )}</span>` +
    `<span class="pairing">${avatarHtml(ui.avatar(first))}<b>${escapeHtml(first)}</b>` +
    `<span class="vs">${escapeHtml(t("tournament_vs"))}</span><b>${escapeHtml(second)}</b>${avatarHtml(
      ui.avatar(second)
    )}</span>` +
    `<span class="countdown" role="timer"></span>` +
    (ui.startNow && view.nextReady
      ? `<button type="button" class="start-next" data-tournament="next">${escapeHtml(t("tournament_start_now"))}</button>`
      : "") +
    undoButton(ui) +
    `</div>`
  );
}

// When the next match starts: in a few seconds, after the takeout, or when asked.
export function tournamentCountdown(view, now, t) {
  if (view.status !== "waiting") return "";
  if (!view.nextReady) return t("tournament_board_free");
  if (!view.pause || view.nextAt === null) return t("tournament_on_request");
  const seconds = Math.min(Math.max(Math.ceil((view.nextAt - now) / 1000), 0), view.pause);
  if (!seconds) return t("tournament_after_takeout");
  // A long pause counts down in minutes and seconds.
  const time =
    seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min`;
  return fill(t("tournament_countdown"), { time });
}

// The tournament between its matches: who plays next, and the table or the bracket.
export function tournamentHtml(view, ui) {
  const { t } = ui;
  const body = tournamentBody(view, ui, ui.fresh);
  return {
    title: t("tournament"),
    meta: [
      t(`tournament_${view.format}`),
      gameName(t, view.game),
      view.bestOf ? fill(t("tournament_best_of_legs"), { legs: view.bestOf }) : "",
      view.status === "finished" ? "" : fill(t("tournament_progress"), { played: view.played, total: view.total }),
    ]
      .filter(Boolean)
      .join(" · "),
    banner: view.winner ? fill(t("tournament_winner"), { name: view.winner }) : "",
    main:
      `<div class="tournament ${view.format}">${tournamentNextUp(view, ui)}${body}` +
      `${view.status === "finished" ? undoButton(ui) : ""}</div>`,
  };
}

// The idle panel of a tournament: its table or bracket.
export function tournamentPanelHtml(data, ui) {
  const view = data.tournament;
  if (!view) return "";
  return tournamentBody(view, ui);
}

// What the caller follows of a tournament.
export function tournamentCallState(view) {
  return view
    ? {
        started: view.started,
        status: view.status,
        match: view.current?.match ?? null,
        players: view.current?.players ?? [],
        winner: view.winner,
      }
    : null;
}

// The calls of a tournament: every match as it starts, and the champion. Nothing
// at first sight: undefined is a card that has not seen the tournament sensor yet.
export function tournamentCalls(previous, current, options) {
  if (previous === undefined || !current || options.call_results === false) return [];
  const same = previous?.started === current.started;
  if (current.status === "finished") {
    return same && previous.status !== "finished" ? [{ kind: "tournament_won", name: current.winner }] : [];
  }
  if (current.status !== "playing" || (same && current.match === previous.match)) return [];
  const [first, second] = current.players;
  return [{ kind: "tournament_next", first, second }];
}

// The start_tournament action for the choice of the new game screen.
export function tournamentStartData(choice, { entry = null, distance = false } = {}) {
  const named = choice.players.map((name, index) => [name, choice.starts?.[index] ?? 0]).filter(([name]) => name);
  const players = named.map(([name]) => name);
  const starts = named.map(([, start]) => start);
  const data = {
    players,
    format: choice.format,
    game: choice.game,
    legs: choice.legs,
    sets: choice.sets,
    bull_off: choice.bull_off,
    random_draw: choice.random_draw,
    best_of: choice.best_of,
  };
  if (entry) data.config_entry_id = entry;
  if (distance && choice.bull_off) data.bull_off_distance = choice.bull_off_distance;
  if (gameGroup(choice.game) === "x01") {
    Object.assign(data, { double_out: choice.out_mode !== "straight", double_in: choice.in_mode !== "straight" });
  }
  // A handicap goes with the start, and so does the game's start score when it is back.
  if (gameGroup(choice.game) === "x01" && (choice.handicap || starts.some(Boolean))) data.start_scores = starts;
  if (THIRD_PLACE_FORMATS.includes(choice.format)) {
    data.third_place = choice.third_place && knockoutPlayers(choice) >= THIRD_PLACE_PLAYERS;
  }
  // The groups go along, 0 for those the board makes, and so do the qualifiers.
  if (choice.format === "groups_knockout") {
    const { groups, advance } = groupSetup(choice);
    Object.assign(data, { groups, advance });
  }
  // The points of the tables, for the formats that rank players in one.
  if (TABLE_FORMATS.includes(choice.format)) {
    for (const key of TABLE_POINTS) data[key] = choice[key];
  }
  return data;
}
