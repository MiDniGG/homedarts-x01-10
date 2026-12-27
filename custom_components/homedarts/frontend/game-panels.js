/*
 * How the cards draw a game: the players with their scores, the tables of Cricket and the
 * scorecards, the facts of a training game and the summary of a match.
 */

import { escapeHtml, fill } from "./texts.js";
import { avatarHtml, finite, named } from "./entities.js";
import {
  botHunts,
  botOf,
  bullOffLeaders,
  bustText,
  checksOut,
  CHECKOUT_DRILLS,
  CRICKET_MARKS,
  CRICKET_NUMBERS,
  cricketTitle,
  gameGroup,
  hearts,
  highestCheckout,
  killerStep,
  legWinners,
  modeAtBoard,
  nameHtml,
  OPEN_GAMES,
  over,
  ownRule,
  partyTitle,
  pickedNumber,
  playerName,
  pointsDecide,
  SCORECARD_GAMES,
  shotKey,
  targetText,
  upScore,
  WILD_TARGETS,
  x01Title,
} from "./games.js";
import { planMeta, planTitle } from "./plans.js";

// Players, tables and facts ---------------------------------------------------

const note = (text, kind = "") => `<span class="note${kind ? ` ${kind}` : ""}">${escapeHtml(text)}</span>`;

// The players of a team as they are called: Alex & Kim.
const teamName = (ui, team, scores) =>
  team.players
    .map((player) => playerName(ui, scores.find((score) => score.player === player) ?? { player, name: null }, true))
    .join(" & ");

// A won match as darts players tell it, the winner first: 3 : 2 in legs, or
// in sets when the match has them; a team counts once. A match of one leg
// has no result to tell.
export function matchResult(game) {
  // A draw has two players level: either goes first.
  const winner = game.draw ? game.scores[0] : game.scores.find((score) => score.player === game.winner);
  if (!winner || game.scores.length < 2 || (game.legsToWin < 2 && game.setsToWin < 2)) return "";
  const count = (score) => (game.setsToWin > 1 ? score.sets : score.legs);
  const teams = game.teams ?? [];
  const others = teams.length
    ? teams
        .filter((team) => !team.players.includes(winner.player))
        .map((team) => game.scores.find((score) => score.player === team.players[0]))
        .filter(Boolean)
    : game.scores.filter((score) => score !== winner);
  return [winner, ...others].map(count).join(" : ");
}

// Who won the match, and how: "Alex wins the match 3 : 2!", or both players
// of a team; without a result "Alex wins the match!". A draw is level: "The
// match is a draw, 2 : 2!".
function winnerText(game, ui) {
  const result = matchResult(game);
  if (game.draw) return fill(ui.t("score_draw"), { result });
  const team = game.teams?.find((item) => item.players.includes(game.winner));
  if (team) {
    const said = result ? fill(ui.t("score_winners_by"), { result }) : ui.t("score_winners");
    return `${teamName(ui, team, game.scores)} ${said}`;
  }
  const score = game.scores.find((item) => item.player === game.winner) ?? { player: game.winner, name: null };
  const said = result ? fill(ui.t("score_winner_by"), { result }) : ui.t("score_winner");
  return `${playerName(ui, score, true)} ${said}`;
}

// "1 dart", "2 darts".
const dartsKey = (count) => (count === 1 ? "leg_dart" : "leg_darts");

const bedChips = (ui, route) =>
  route.map((bed) => `<span class="bed">${escapeHtml(ui.label(bed))}</span>`).join("");

// Legs and sets of a player, where the match has them.
const matchScore = (game, score, t) => [
  game.legsToWin > 1 ? `${t("score_legs")} ${score.legs}` : "",
  game.setsToWin > 1 ? `${t("score_sets")} ${score.sets}` : "",
];

// What the player at the board needs in X01: the route, a bust or the game shot.
function x01Note(practice, ui) {
  const { t } = ui;
  if (practice.won) return note(t(shotKey(practice)), "won");
  if (practice.bust) return note(bustText(practice, ui), "bust");
  if (practice.route.length) return bedChips(ui, practice.route);
  if (!practice.opened) {
    return note(t(modeAtBoard(practice, "inMode") === "master" ? "master_in_needed" : "double_in_needed"));
  }
  if (practice.setup) return setupHtml(practice.setup, ui);
  // Single out finishes up to 180; double out only up to 170.
  return practice.remaining <= highestCheckout(modeAtBoard(practice, "outMode")) ? note(t("no_checkout")) : "";
}

// The setup darts, and the score they leave for the next visit.
const setupHtml = (setup, ui) =>
  `<span class="setup" title="${escapeHtml(ui.t("setup_hint"))}">${bedChips(ui, setup.route)}` +
  `<span class="leave">${escapeHtml(fill(ui.t("setup_leave"), { leave: setup.leave }))}</span></span>`;

// Who the bot is beside its name: one of the players it can be, or the level it plays now.
const botBadge = (bot, t) => (bot.figure ? t(`bot_${bot.figure}`) : fill(t("bot_level"), { level: bot.level }));

// A small arrow while a bot that adapts speeds up or slackens with its players.
const botTrend = (bot, ui) =>
  bot?.trend
    ? ` <span class="bot-trend ${bot.trend}" role="img" aria-label="${escapeHtml(ui.t(`bot_${bot.trend}`))}"` +
      ` title="${escapeHtml(ui.t(`bot_${bot.trend}`))}">${bot.trend === "up" ? "▲" : "▼"}</span>`
    : "";

// Start scores are worth showing when players start from different scores.
const handicap = (practice) => practice.scores.some((score) => score.start !== null && score.start !== practice.game);

// A player of the scoreboard and of the live card's match list.
function x01Players(practice, ui) {
  const { t, format } = ui;
  const scores = practice.scores.length
    ? practice.scores
    : [{ player: 1, name: practice.name, remaining: practice.remaining, legs: 0, sets: 0, average: null }];
  const match = scores.length > 1;
  const starts = handicap(practice);
  return scores.map((score) => {
    const active = !over(practice) && score.player === practice.player;
    return {
      name: playerName(ui, score, match),
      html: nameHtml(ui, score, match),
      // The bot shows who it is or its level; players their own start score.
      badge: score.bot && practice.bot ? botBadge(practice.bot, t) : starts && score.start ? String(score.start) : "",
      badgeKind: score.bot ? "bot" : "",
      trend: score.bot ? botTrend(practice.bot, ui) : "",
      // An In and Out mode of the player's own.
      rule: ownRule(practice, score) ? { text: ownRule(practice, score), title: t("own_rule") } : null,
      value: String(score.remaining),
      state: practice.winner === score.player ? "winner" : active && match ? "active" : "",
      note: active ? x01Note(practice, ui) : "",
      details: match
        ? [...matchScore(practice, score, t), score.average === null ? "" : `Ø ${format(score.average, 1)}`]
        : [
            practice.darts ? `${practice.darts} ${t(dartsKey(practice.darts))}` : "",
            practice.average === null ? "" : `Ø ${format(practice.average, 1)}`,
          ],
    };
  });
}

// The two teams of a team match: the score, the partners with the one at the
// board, and legs and sets.
function x01Teams(practice, ui) {
  const { t, format } = ui;
  const starts = handicap(practice);
  return practice.teams
    .map((team) => ({ team, members: practice.scores.filter((score) => team.players.includes(score.player)) }))
    .filter(({ members }) => members.length)
    .map(({ team, members }) => {
      const up = practice.winner === null && team.players.includes(practice.player);
      const [first] = members;
      return {
        name: teamName(ui, team, practice.scores),
        badge: starts && first.start ? String(first.start) : "",
        value: String(first.remaining),
        state: team.players.includes(practice.winner) ? "winner" : up ? "active" : "",
        note: up ? x01Note(practice, ui) : "",
        members: members.map((score) => ({
          name: playerName(ui, score, true),
          up: up && score.player === practice.player,
          detail: [ownRule(practice, score), score.average === null ? "" : `Ø ${format(score.average, 1)}`]
            .filter(Boolean)
            .join(" "),
        })),
        details: matchScore(practice, first, t),
      };
    });
}

// Every player, or in a team match the two teams.
function x01Tiles(practice, ui) {
  const teams = x01Teams(practice, ui);
  return teams.length ? teams : x01Players(practice, ui);
}

// The leg that the darts on the board decide: a game shot, with the name of the winner where it
// is not the player at the board. Empty while the leg goes on.
function legNote(game, ui) {
  const winners = legWinners(game);
  if (!winners.length) return "";
  const shot = ui.t(shotKey(game));
  if (winners.includes(game.player)) return note(shot, "won");
  const winner = { ...game.scores.find((score) => score.player === winners[0]), player: winners[0] };
  return note(`${playerName(ui, winner, true)} · ${shot}`, "won");
}

// The last rounds of a game that otherwise lasts until somebody has done it, counted down
// before they are thrown; nothing in the other games, whose rounds are part of the game.
const COUNTED_DOWN = 3;
function endNote(party, t) {
  if (over(party) || !party.rounds || party.playoff || !OPEN_GAMES.includes(party.kind)) return "";
  const left = party.rounds - party.round + 1;
  if (left > COUNTED_DOWN) return "";
  if (left > 1) return fill(t("rounds_left"), { count: left });
  return t(party.kind === "round_the_world" ? "final_round_targets" : "final_round");
}

const targetChip = (target, ui) => `<span class="bed">${escapeHtml(targetText(ui, target))}</span>`;

// What the player at the board aims at in a party game.
function partyNote(party, ui) {
  const { t } = ui;
  const killer = party.kind === "killer";
  const current = party.scores.find((score) => score.player === party.player);
  if (party.needsPlayers) return note(t("needs_players"));
  if (checksOut(party)) {
    if (party.checkedOut) return note(t("game_shot"), "won");
    if (party.bust) return note(t("bust"), "bust");
    const way = party.setup && !party.route.length ? setupHtml(party.setup, ui) : bedChips(ui, party.route);
    return `<span class="bed">${party.remaining}</span> ${way}`;
  }
  if (killer && party.phase === "choose") {
    // The number of the dart on the board that somebody else has: it picks nothing.
    const number = party.taken;
    if (number) return note(fill(t("killer_taken"), { number }), "taken");
    const picked = pickedNumber(party);
    return note(picked ? fill(t("killer_yours"), { number: picked }) : t("killer_choose"));
  }
  // The bot shows its next bed, and whom it goes for.
  if (party.bot?.aim) {
    const prey = botHunts(party, ui);
    return bedChips(ui, [party.bot.aim]) + (prey ? ` ${note(prey, "hunt")}` : "");
  }
  if (pointsDecide(party)) return note(t("playoff_points"));
  if (party.target) return targetChip(party.target, ui);
  if (current?.left !== null && current?.left !== undefined) return note(fill(t("gotcha_left"), { points: current.left }));
  if (killer && current?.killer) return note(t("killer_hunt"));
  return "";
}

// The line below the note: the legs and sets, and in Killer what the player at the board does
// next. A number is one dart, which goes first until the turn passes, and the own double makes a
// killer. Both together would take a second line, and the tile would grow.
function matchLine(party, score, active, ui) {
  const { t } = ui;
  if (active && (party.taken || pickedNumber(party))) return [killerStep(party, ui)];
  const legs = party.scores.length > 1 ? matchScore(party, score, t).filter(Boolean) : [];
  return legs.length || !active || party.kind !== "killer" || !party.target ? legs : [t("killer_own")];
}

function partyPlayers(party, ui) {
  const { t } = ui;
  const match = party.scores.length > 1;
  const killer = party.kind === "killer";
  // The darts of a player can make another one win, who then has the game shot.
  const winners = legWinners(party);
  const noteOf = (score, active) => {
    if (winners.length) return winners.includes(score.player) ? note(t(shotKey(party)), "won") : "";
    if (active) return partyNote(party, ui);
    // The others see what they need next, too, where everybody has a target of their own.
    return party.winner === null && score.target ? targetChip(score.target, ui) : "";
  };
  return party.scores.map((score) => {
    const active = party.winner === null && score.player === party.player;
    // Out in Killer, out of the extra rounds after a tie,
    // or a training game played to its end.
    const out =
      (killer && score.lives === 0) || (party.playoff ? !party.playoff.includes(score.player) : score.finished);
    const lives = score.lives ?? 0;
    const targets = score.progress === null ? "" : `${score.progress}/${party.targets}`;
    // The targets decide a last round of Round the World, not the points, so they are the large number then.
    const counts = targets && party.kind === "round_the_world" && party.rounds;
    return {
      name: playerName(ui, score, match),
      html: nameHtml(ui, score, match),
      // Everybody aims at the doubles of the others, so a number stands beside its name; until
      // it is thrown for, a question mark keeps its place. Elsewhere, the bot shows who it is.
      badge: killer ? String(score.number ?? "?") : score.bot && party.bot ? botBadge(party.bot, t) : "",
      badgeKind: killer ? "number" : "",
      trend: score.bot ? botTrend(party.bot, ui) : "",
      value: killer ? hearts(lives) : counts ? targets : String(score.points),
      lives: killer,
      // Hearts read as "3 lives", not as three heart symbols.
      spoken: killer ? fill(t(lives === 1 ? "killer_life" : "killer_lives"), { count: lives }) : "",
      state: party.winner === score.player ? "winner" : active && match ? "active" : out ? "out" : "",
      note: noteOf(score, active),
      details: [
        ...matchLine(party, score, active, ui),
        killer && score.killer && !out ? t("party_killer") : "",
        killer && out ? t("out") : "",
        counts ? `${score.points} ${t("drill_points")}` : targets,
        score.thrown === null ? "" : `${score.thrown} ${t("drill_points")}`,
        // The points to go of the others; the winner has none.
        !score.left || active ? "" : fill(t("gotcha_left"), { points: score.left }),
      ],
    };
  });
}

// Every dart of the bull-off with its bed and, where measured, its distance;
// once two darts are in, the one that leads.
function bullOffPlayers(bullOff, ui) {
  const match = bullOff.throws.length > 1;
  const leaders = bullOffLeaders(bullOff);
  const thrown = bullOff.throws.filter((item) => item.hit).length;
  const leader = thrown > 1 && leaders.length === 1 ? leaders[0] : null;
  return bullOff.throws.map((item) => ({
    name: playerName(ui, item, match),
    html: nameHtml(ui, item, match),
    value: item.hit ? ui.label(item.hit) : "–",
    state: item.player === bullOff.player ? "active" : item.player === leader ? "winner" : "",
    note: "",
    details: [
      item.distance === null ? "" : `${ui.format(item.distance, 1)}\u00a0mm`,
      item.player === leader ? ui.t("bull_off_leads") : "",
    ],
  }));
}

// A start score of the player's own, the level of the bot or a number in Killer, beside the
// name, and the In and Out mode of a player who plays other ones than the game.
const badge = (player) =>
  (player.badge
    ? ` <span class="badge${player.badgeKind ? ` ${player.badgeKind}` : ""}">${escapeHtml(player.badge)}</span>`
    : "") +
  (player.rule ? ` <span class="badge" title="${escapeHtml(player.rule.title)}">${escapeHtml(player.rule.text)}</span>` : "") +
  (player.trend ?? "");

// The partners of a team, the one at the board in bold.
const membersHtml = (members) =>
  members
    .map((member) => {
      const text = escapeHtml([member.name, member.detail].filter(Boolean).join(" "));
      return member.up ? `<b>${text}</b>` : `<span>${text}</span>`;
    })
    .join(" · ");

// Who is up and who won, for assistive technology: the page shows both by colour.
const turnMark = (player) => (player.state === "active" ? ' aria-current="true"' : "");
const winnerMark = (player, ui) =>
  player.state === "winner" && ui.t ? ` <span class="visually-hidden">${escapeHtml(ui.t("winner"))}</span>` : "";

// A value such as Killer's hearts, with the words a screen reader says instead.
const valueHtml = (tag, style, player) =>
  `<${tag} class="${style}${player.lives ? " lives" : ""}"` +
  `${player.spoken ? ` role="img" aria-label="${escapeHtml(player.spoken)}"` : ""}>${escapeHtml(player.value)}</${tag}>`;

// What the tiles of a full-height scoreboard have to fit: the characters of the longest
// score, three at least, so that a score below 100 keeps its size, and the letters of the
// longest name, with four more for the mark of the player at the board and a picture.
const SCORE_CHARACTERS = 3;
const NAME_LETTERS = 8;
const MARK_LETTERS = 4;
// A name longer than this takes two lines where three and more players share the width.
const LONG_NAME = 12;
const longest = (texts, least) => Math.max(least, ...texts.map((text) => Array.from(text).length));

// Players as large tiles on the scoreboard, with the picture of a linked person.
function playerTiles(players, ui = {}) {
  const tiles = players.map(
    (player) =>
      `<div class="player${player.state ? ` ${player.state}` : ""}"${turnMark(player)}><div class="sheet"><div class="name">` +
      `${avatarHtml(ui.avatar?.(player.name))}${player.html ?? escapeHtml(player.name)}${badge(player)}${winnerMark(player, ui)}</div>` +
      valueHtml("div", "big", player) +
      `<div class="route"><div class="route-line">${player.note}</div></div>` +
      (player.members ? `<div class="members">${membersHtml(player.members)}</div>` : "") +
      `<div class="details"><span class="details-line">${escapeHtml(player.details.filter(Boolean).join(" · "))}</span></div></div></div>`
  );
  const teams = players.some((player) => player.members) ? " teams" : "";
  const names = players.map((player) => [player.name, player.badge].filter(Boolean).join(" "));
  const long = players.length > 2 && longest(names, 0) > LONG_NAME ? " long-names" : "";
  const chars = longest(players.map((player) => player.value), SCORE_CHARACTERS);
  const letters = longest(names, NAME_LETTERS) + MARK_LETTERS;
  return (
    `<div class="players n${Math.max(players.length, 1)}${teams}${long}" style="--chars:${chars};--letters:${letters}">` +
    `${tiles.join("")}</div>`
  );
}

// Players as rows in the live card.
const playerRows = (players, ui = {}) =>
  players
    .map(
      (player) =>
        `<div class="player-score${player.state ? ` ${player.state}` : ""}"${turnMark(player)}>` +
        `<span class="who">${player.html ?? escapeHtml(player.name)}${badge(player)}${winnerMark(player, ui)}</span>` +
        `<span class="muted">${escapeHtml(player.details.filter(Boolean).join(" · "))}</span>` +
        valueHtml("span", "rest", player) +
        `</div>`
    )
    .join("");

// The columns of the chalkboard: every player, or every team with its
// partners, the one at the board in bold.
function cricketColumns(cricket, ui) {
  const mpr = (score) => (score.mpr === null ? "–" : ui.format(score.mpr, 2));
  const playing = !over(cricket);
  const teams = cricket.teams
    .map((team) => ({ team, members: cricket.scores.filter((score) => team.players.includes(score.player)) }))
    .filter(({ members }) => members.length)
    .map(({ team, members }) => ({
      ...members[0],
      head: members
        .map((score) => {
          const name = nameHtml(ui, score, true) + (score.bot ? botTrend(cricket.bot, ui) : "");
          return playing && score.player === cricket.player ? `<b>${name}</b>` : name;
        })
        .join(" &#38; "),
      mpr: members.map(mpr).join(" · "),
      active: playing && team.players.includes(cricket.player),
      winner: team.players.includes(cricket.winner),
    }));
  if (teams.length) return teams;
  const match = cricket.scores.length > 1;
  return cricket.scores.map((score) => ({
    ...score,
    head:
      avatarHtml(ui.avatar?.(playerName(ui, score, match))) +
      nameHtml(ui, score, match) +
      (score.bot ? botTrend(cricket.bot, ui) : ""),
    mpr: mpr(score),
    active: playing && cricket.player === score.player,
    winner: cricket.winner === score.player,
  }));
}

// The Cricket chalkboard: marks, points, marks per round, legs and sets. The
// scoreboard shows the next number in its corner; the live card has it beside.
export function cricketTable(cricket, ui, { aim = true } = {}) {
  const { t } = ui;
  const columns = cricketColumns(cricket, ui);
  const match = columns.length > 1;
  // The darts of the player at the board can also make somebody else win, in Cut-Throat.
  const winners = legWinners(cricket);
  const other = (column) => !winners.includes(cricket.player) && winners.includes(column.player);
  const kind = (column) => (column.winner || other(column) ? "winner" : match && column.active ? "active" : "");
  // As on a dart machine, the player at the board sees where a dart scores, because they
  // have closed and somebody still needs it, and what to close, because somebody scores on it.
  // Once a dart has decided the leg, nothing is left to aim at.
  const up = match && !winners.length ? columns.find((column) => column.active) : undefined;
  const others = columns.filter((column) => column !== up);
  const hintOf = (column, slot) => {
    if (column !== up || slot === undefined) return "";
    if (up.marks[slot] >= 3) return others.some((other) => other.marks[slot] < 3) ? "score" : "";
    return others.some((other) => other.marks[slot] >= 3) ? "close" : "";
  };
  const cell = (column, slot) => {
    const hint = hintOf(column, slot);
    const style = [kind(column), hint && `aim-${hint}`].filter(Boolean).join(" ");
    return `<td class="${style}"${hint ? ` title="${escapeHtml(t(`cricket_aim_${hint}`))}"` : ""}>`;
  };
  const row = (style, heading, content, slot) =>
    `<tr class="${style}"><th>${heading}</th>${columns
      .map((column) => `${cell(column, slot)}${content(column)}</td>`)
      .join("")}</tr>`;
  const marks = (count) =>
    `<span role="img" aria-label="${escapeHtml(t(`mark_${count}`))}">${CRICKET_MARKS[count]}</span>`;
  // The numbers, then what Wild Mouse closes besides them; a question mark for a number
  // of Hidden Cricket that does not show yet.
  const keys = [...cricket.numbers.map((number) => (number === null ? null : String(number))), ...cricket.targets];
  const hiddenHeading = `<span role="img" aria-label="${escapeHtml(t("cricket_hidden"))}">?</span>`;
  const rows = keys.map((key, slot) => {
    const bed = key === "25" ? "BULL" : `T${key}`;
    const aimed = key !== null && (cricket.targetRow === null ? bed === cricket.target : key === cricket.targetRow);
    const style = columns.every((column) => column.marks[slot] >= 3) ? "closed" : aimed ? "target" : "";
    const heading =
      key === null
        ? hiddenHeading
        : escapeHtml(key === "25" ? "Bull" : WILD_TARGETS.includes(key) ? t(`wild_${key}`) : key);
    return row(style, heading, (column) => marks(column.marks[slot]), slot);
  });
  const text = (value) => (column) => escapeHtml(value(column));
  const label = (key) => escapeHtml(t(key));
  if (match) rows.push(row("total", label("cricket_points"), text((column) => String(column.points))));
  rows.push(row("detail", label("cricket_mpr"), text((column) => column.mpr)));
  if (match && cricket.legsToWin > 1) rows.push(row("detail", label("score_legs"), text((column) => String(column.legs))));
  if (match && cricket.setsToWin > 1) rows.push(row("detail", label("score_sets"), text((column) => String(column.sets))));
  const head = columns
    .map((column) => ({ ...column, state: kind(column) }))
    .map((column) => `<th class="${column.state}"${turnMark(column)}>${column.head}${winnerMark(column, ui)}</th>`)
    .join("");
  const shown = aim && !over(cricket);
  // A drawn match has no winner, but its last leg has a game shot.
  const shot = shown && (cricket.won || winners.length) ? note(t(shotKey(cricket)), "won") : "";
  const next = shown && cricket.target ? bedChips(ui, [cricket.target]) : "";
  const corner = shot || next;
  // Tactics has twelve numbers and Wild Mouse ten rows; they fit the screen in smaller type.
  const size = keys.length > CRICKET_NUMBERS.length ? " many" : "";
  // The lines that a low screen shares its height among: the names, which take two in the narrow
  // columns of three and more, the numbers, and the points or alone the marks per round.
  const lines = keys.length + (columns.length > 2 ? 3 : 2);
  // The next number sits above the numbers, so the chalkboard fits a landscape screen.
  return (
    `<table class="cricket${size}" style="--rows:${lines}">${
      corner || columns.some((column) => column.head) ? `<thead><tr><th class="aim">${corner}</th>${head}</tr></thead>` : ""
    }<tbody>${rows.join("")}</tbody></table>`
  );
}

// The rounds that a scorecard shows in its usual width, also on a phone.
const SHORT_CARD = 9;

// Golf and Baseball: the score of every hole or inning per player, and the total.
function scorecardTable(party, ui) {
  const current = party.winner === null ? party.round : null;
  const played = Math.max(party.rounds ?? 0, current ?? 0, ...party.scores.map((score) => score.scorecard.length));
  const rounds = Array.from({ length: played }, (_, index) => index + 1);
  // Extra rounds go on from 1 after 20.
  const number = (round) => ((round - 1) % 20) + 1;
  const now = (round) => (round === current ? ` class="now"` : "");
  const match = party.scores.length > 1;
  const rows = party.scores.map((score) => {
    const up = current !== null && score.player === party.player;
    // The visit at the board counts for the round being played.
    const booked = score.scorecard.reduce((sum, value) => sum + value, 0);
    const live = up && party.visit.length ? score.points - booked : null;
    const cells = rounds
      .map((round) => `<td${now(round)}>${score.scorecard[round - 1] ?? (round === current && live !== null ? live : "")}</td>`)
      .join("");
    const style = party.winner === score.player ? "winner" : up && match ? "active" : "";
    return (
      `<tr${style ? ` class="${style}"` : ""}><th>${nameHtml(ui, score, match)}</th>${cells}` +
      `<td class="total">${score.points}</td></tr>`
    );
  });
  const head = rounds.map((round) => `<th${now(round)}>${number(round)}</th>`).join("");
  return (
    `<table class="scorecard${played > SHORT_CARD ? " many" : ""}"><thead><tr><th></th>${head}<th class="total">${escapeHtml(ui.t("total"))}</th></tr></thead>` +
    `<tbody>${rows.join("")}</tbody></table>`
  );
}

// The round of a party game: Hole 3/9, Inning 5/9, Round 2/7, or an extra round.
function partyRound(party, t) {
  if (!party.rounds || party.round === null) return "";
  const name = t({ golf: "golf_hole", baseball: "baseball_inning" }[party.kind] ?? "drill_round");
  // After a tie in a training game, the players throw at the bull until one is ahead.
  if (party.playoff && gameGroup(party.kind) === "training") return t("playoff");
  if (party.playoff) return `${t("playoff")} · ${name} ${party.target ?? party.round}`;
  return `${name} ${party.round}/${party.rounds}`;
}

// A training game: the target, what happened and the facts about the game.
// A fact reads "12 darts", or with its name first "Round 3 / 21".
function drillParts(drill, ui) {
  const { t, format, percent } = ui;
  const fact = (value, name = "", lead = false) => ({ value, name, lead });
  const big = drill.finished ? "✓" : targetText(ui, drill.target ?? "–");
  if (drill.kind === "bobs_27") {
    const outcome = drill.completed
      ? note(fill(t("drill_bobs_done"), { points: drill.score }), "won")
      : note(t("drill_bobs_lost"), "bust");
    return {
      big,
      note: drill.finished ? outcome : "",
      facts: [
        fact(String(drill.score ?? "–"), t("drill_points")),
        fact(`${Math.min(drill.progress + 1, drill.targets)} / ${drill.targets}`, t("drill_round"), true),
      ],
    };
  }
  const scored = drill.finished ? note(fill(t("drill_bobs_done"), { points: drill.score }), "won") : "";
  if (drill.kind === "catch_40" && drill.finished) {
    return { big, note: scored, facts: [fact(String(drill.score ?? 0), t("drill_points"))] };
  }
  if (CHECKOUT_DRILLS.includes(drill.kind)) {
    const visit = fact(`${drill.visit ?? 1} / ${drill.visits ?? 3}`, t("drill_visit"), true);
    const facts =
      drill.kind === "catch_40"
        ? [
            fact(`${drill.progress + 1} / ${drill.targets}`, t("drill_round"), true),
            visit,
            fact(String(drill.score ?? 0), t("drill_points")),
          ]
        : [
            visit,
            fact(`${drill.successes} / ${drill.attempts}`, t("drill_checked")),
            // The rate and the best show a dash until they are known, so the facts
            // keep their lines from the first visit.
            fact(drill.rate === null ? "– %" : percent(drill.rate)),
            fact(drill.best === null ? "–" : String(drill.best), t("drill_best"), true),
          ];
    return {
      big: String(drill.remaining ?? drill.target ?? "–"),
      note: drill.won
        ? note(t("game_shot"), "won")
        : drill.bust
          ? note(bustText(drill, ui), "bust")
          : drill.setup && !drill.route.length
            ? setupHtml(drill.setup, ui)
            : bedChips(ui, drill.route),
      facts,
    };
  }
  if (["jdc_challenge", "singles", "treble_20"].includes(drill.kind)) {
    const step =
      drill.kind === "jdc_challenge"
        ? fact(`${drill.part ?? 1} / 3`, t("drill_part"), true)
        : fact(`${Math.min(drill.progress + 1, drill.targets)} / ${drill.targets}`, t("drill_round"), true);
    return {
      big,
      note: scored,
      facts: [
        step,
        fact(String(drill.score ?? 0), t("drill_points")),
        // What it is worth in a leg, with a dash until the first dart.
        ...(drill.kind === "treble_20" ? [fact(`Ø ${drill.average === null ? "–" : format(drill.average, 1)}`)] : []),
        fact(drill.best === null ? "–" : String(drill.best), t("drill_best"), true),
      ],
    };
  }
  return {
    big,
    note: drill.finished ? note(fill(t("drill_done"), { darts: drill.darts }), "won") : "",
    facts: [
      fact(`${drill.progress} / ${drill.targets}`),
      fact(String(drill.darts), t(dartsKey(drill.darts))),
      fact(percent(drill.hitRate), t("drill_hits")),
    ],
  };
}

// Facts in large type, their values bold.
export const factsHtml = (facts) =>
  facts
    .map(({ value, name, lead }) => {
      const bold = `<b>${escapeHtml(value)}</b>`;
      return `<span>${lead ? `${escapeHtml(name)} ${bold}` : `${bold} ${escapeHtml(name)}`}</span>`;
    })
    .join("");

// Facts in their box, which lays them out by its width.
export const factsBlock = (html) => `<div class="facts-box"><div class="facts">${html}</div></div>`;

// Facts in a line of text.
const factsText = (facts) =>
  facts.map(({ value, name, lead }) => (lead ? `${name} ${value}` : `${value} ${name}`).trim()).join(" · ");

function drillBoard(drill, ui) {
  const parts = drillParts(drill, ui);
  // "Bull (25/50)" fits the screen in smaller type than a number.
  const long = parts.big.length > 4 ? " long" : "";
  return (
    `<div class="single"><div class="big${long}">${escapeHtml(parts.big)}</div><div class="route"><div class="route-line">${parts.note}</div></div>` +
    `${factsBlock(factsHtml(parts.facts))}</div>`
  );
}

function idleBoard(stats, ui) {
  const { t, format } = ui;
  const fact = (value, name) => ({ value, name });
  const facts = [
    fact(format(stats.darts, 0), t("darts")),
    fact(format(stats.average, 1), t("average")),
    fact(format(stats.highest, 0), t("highest")),
    fact(format(stats.max, 0), t("max")),
  ];
  if (stats.streak > 0) facts.push(fact(format(stats.streak, 0), t(stats.streak === 1 ? "streak_day" : "streak_days")));
  if (stats.today !== null && stats.today !== undefined) {
    facts.push(
      fact(stats.goal ? `${format(stats.today, 0)} / ${format(stats.goal, 0)}` : format(stats.today, 0), t("darts_today"))
    );
  }
  return (
    `<div class="single"><div class="label">${escapeHtml(t("visit"))}</div>` +
    `<div class="big">${escapeHtml(stats.visit ?? "–")}</div>${factsBlock(factsHtml(facts))}</div>`
  );
}

// Match summary ---------------------------------------------------------------

// The summary of the finished match on the board, as the practice sensor keeps
// it; the next game, which clears the winner, ends it.
export function summaryView(state) {
  const attributes = state?.attributes || {};
  const summary = attributes.summary;
  if (!state || state.state === "unavailable" || !summary || typeof summary !== "object") return null;
  // A draw has no winner, on the board and in the summary alike.
  const decided = Number.isInteger(attributes.winner) || (attributes.draw === true && summary.draw === true);
  if (!decided || summary.winner !== attributes.winner || summary.game !== attributes.game) {
    return null;
  }
  return summaryOf(summary, summary.winner, summary.ended, {
    legsToWin: finite(summary.legs_to_win) ?? 1,
    setsToWin: finite(summary.sets_to_win) ?? 1,
  });
}

// The numbers of a summary, of the match on the board or of one of the history,
// which keeps its format and winner beside them; null for fewer than two players.
export function summaryOf(numbers, winner, ended, format) {
  const raw = (Array.isArray(numbers?.players) ? numbers.players : []).filter(
    (item) => item && Number.isInteger(item.player)
  );
  if (raw.length < 2) return null;
  // X01 has averages, the Cricket games marks per round; party games neither.
  const kind = "average" in raw[0] ? "x01" : "mpr" in raw[0] ? "cricket" : "party";
  return {
    ended: String(ended ?? ""),
    kind,
    winner,
    ...format,
    doubleOut: numbers.double_out !== false,
    players: raw.map((item) => ({
      player: item.player,
      name: named(item.name),
      ...botOf(item),
      legs: finite(item.legs) ?? 0,
      sets: finite(item.sets) ?? 0,
      darts: finite(item.darts),
      average: finite(item.average),
      first9: finite(item.first_9_average),
      checkouts: finite(item.checkouts) ?? 0,
      atDouble: finite(item.darts_at_double) ?? 0,
      checkoutRate: finite(item.checkout_rate),
      highestCheckout: finite(item.highest_checkout),
      scores100: finite(item.scores_100),
      scores140: finite(item.scores_140),
      scores180: finite(item.scores_180),
      bestLeg: finite(item.best_leg),
      mpr: finite(item.mpr),
      marks: finite(item.marks),
    })),
  };
}

// The rows of the summary: the result, then the numbers of the game.
function summaryRows(summary, ui) {
  const { t, format, percent } = ui;
  const value = (number, digits = 0) => (number === null ? "–" : format(number, digits));
  const darts = (number) => (number === null ? "–" : fill(t("unit_darts"), { value: format(number, 0) }));
  const checkout = (player) =>
    player.checkoutRate === null
      ? "–"
      : `${percent(player.checkoutRate, 1)} (${player.checkouts}/${player.atDouble})`;
  const doubles = summary.doubleOut;
  const rows = {
    x01: [
      [t("average"), (player) => value(player.average, 1)],
      [t("first_9"), (player) => value(player.first9, 1)],
      ...(doubles ? [[t("summary_checkout"), checkout]] : []),
      [t("highest_checkout"), (player) => value(player.highestCheckout)],
      [t("max"), (player) => value(player.scores180)],
      [t("scores_140"), (player) => value(player.scores140)],
      [t("scores_100"), (player) => value(player.scores100)],
      [t("summary_best_leg"), (player) => darts(player.bestLeg)],
      ...(doubles ? [[t("summary_at_double"), (player) => value(player.atDouble)]] : []),
    ],
    cricket: [
      [t("cricket_mpr"), (player) => value(player.mpr, 2)],
      [t("summary_marks"), (player) => value(player.marks)],
      [t("summary_best_leg"), (player) => darts(player.bestLeg)],
    ],
    party: [],
  }[summary.kind];
  const sets = summary.setsToWin > 1;
  const legs = [t("score_legs"), (player) => String(player.legs)];
  return [
    ...(sets ? [[t("score_sets"), (player) => String(player.sets)], legs] : [legs]),
    ...rows,
    [t("darts"), (player) => value(player.darts)],
  ];
}

// The summary as a table: a column per player with the picture of a linked
// person, the winner's highlighted, and the result in the first row. In a
// team match, both partners of the winning team are the winners.
export function summaryTable(summary, ui, teams = []) {
  const team = (Array.isArray(teams) ? teams : []).find((item) => item.players.includes(summary.winner));
  const winners = team ? team.players : [summary.winner];
  const column = (player) => (winners.includes(player.player) ? "winner" : "");
  const head = summary.players
    .map((player) => {
      const name = playerName(ui, player, true);
      const state = column(player);
      return `<th class="${state}">${avatarHtml(ui.avatar?.(name))}${nameHtml(ui, player, true)}${winnerMark({ state }, ui)}</th>`;
    })
    .join("");
  const rows = summaryRows(summary, ui)
    .map(
      ([name, cell], index) =>
        `<tr${index ? "" : ` class="result"`}><th>${escapeHtml(name)}</th>${summary.players
          .map((player) => `<td class="${column(player)}">${escapeHtml(cell(player))}</td>`)
          .join("")}</tr>`
    )
    .join("");
  return (
    `<table class="summary n${summary.players.length}"><thead><tr><th class="caption">` +
    `<span class="visually-hidden">${escapeHtml(ui.t("summary"))}</span></th>${head}</tr></thead>` +
    `<tbody>${rows}</tbody></table>`
  );
}

// The X01 rules besides the usual double out, and the round of a leg with a round
// limit; past it, the extra rounds of a tie.
function x01Rules(practice, t) {
  const rules = [
    { double: t("double_in"), master: t("master_in") }[practice.inMode] ?? "",
    { straight: t("straight_out"), master: t("master_out") }[practice.outMode] ?? "",
    practice.bullMode === "50_50" ? t("bull_50_50") : "",
  ];
  if (practice.maxRounds && practice.round !== null) {
    const name = t("drill_round");
    rules.push(
      practice.round > practice.maxRounds
        ? `${t("playoff")} · ${name} ${practice.round}`
        : `${name} ${practice.round}/${practice.maxRounds}`
    );
  }
  return rules;
}

// The bot has taken a step closer to the board, which its players may, too.
const closerNote = (game, t) => (game.bot?.closer && !over(game) ? t("bot_closer") : "");

// The legs that win a set and the sets that win a match.
const matchFormat = (game, t) =>
  game.scores.length > 1
    ? [
        game.legsToWin > 1 ? `${game.legsToWin} ${t("legs_to_win_set")}` : "",
        game.setsToWin > 1 ? `${game.setsToWin} ${t("sets_to_win")}` : "",
      ]
    : [];

// What to do in a game, for whoever sees its number for the first time: under the title, as
// long as the game goes on.
const HOW_TO_PLAY = {
  cricket: "cricket_hint",
  cut_throat: "cut_throat_hint",
  tactics: "tactics_hint",
  wild_mouse: "wild_mouse_hint",
  random_cricket: "random_cricket_hint",
  hidden_cricket: "hidden_cricket_hint",
  shanghai: "shanghai_hint",
  killer: "killer_hint",
  golf: "golf_hint",
  baseball: "baseball_hint",
  count_up: "count_up_hint",
  round_the_world: "next_number_hint",
  gotcha: "gotcha_hint",
  around_the_clock: "next_number_hint",
  doubles: "doubles_hint",
  bobs_27: "doubles_hint",
  checkout: "checkout_hint",
  checkout_121: "checkout_hint",
  catch_40: "checkout_hint",
  singles: "singles_hint",
  treble_20: "treble_20_hint",
};
function howToPlay(game) {
  // In the extra rounds after a last round, the game stands still: only the points of the visit count.
  if (pointsDecide(game)) return "";
  // Halve-It halves what a visit beside the target leaves, and Bermuda unless it is played without.
  if (["halve_it", "bermuda"].includes(game.kind)) return game.halves ? "halve_it_hint" : "target_hint";
  // The last double of a training is the bullseye, which has no ring.
  if (HOW_TO_PLAY[game.kind] === "doubles_hint" && game.target === "BULL") return "bullseye_hint";
  // Gotcha with Double or Master Out reaches the target only with such a dart.
  const last = { double: "gotcha_double_hint", master: "gotcha_master_hint" };
  return (game.kind === "gotcha" && last[game.outMode]) || HOW_TO_PLAY[game.kind];
}

// Title, format, winner banner and main markup of the scoreboard.
export function scoreboardHtml(view, ui) {
  const { t } = ui;
  if (view.mode === "drill") {
    const { plan } = view;
    const how = howToPlay(view.drill);
    return {
      title: plan ? planTitle(plan, ui) : t(`drill_${view.drill.kind}`),
      meta: [plan ? planMeta(plan, ui) : "", how ? t(how) : ""].filter(Boolean).join(" · "),
      banner: "",
      bannerKind: "",
      main: drillBoard(view.drill, ui),
    };
  }
  if (view.mode === "idle") {
    return { title: ui.name, meta: t("training"), banner: "", bannerKind: "", main: idleBoard(ui.stats, ui) };
  }
  if (view.mode === "bulloff") {
    // A tie throws again, which the banner tells in the colour of a warning.
    const { rethrow } = view.bullOff;
    return {
      title: t("bull_off"),
      meta: t("bull_off_hint"),
      banner: rethrow ? t("bull_off_rethrow") : "",
      bannerKind: rethrow ? "rethrow" : "",
      main: playerTiles(bullOffPlayers(view.bullOff, ui), ui),
    };
  }
  const game = { cricket: view.cricket, party: view.party }[view.mode] ?? view.practice;
  const round = view.mode === "party" ? partyRound(game, t) : "";
  const hint = howToPlay(game);
  const scorecard = view.mode === "party" && SCORECARD_GAMES.includes(game.kind);
  // The summary of a won match takes the place of the players.
  const main = view.summary
    ? () => summaryTable(view.summary, ui, game.teams)
    : {
        cricket: () => cricketTable(game, ui),
        party: () => playerTiles(partyPlayers(game, ui), ui) + (scorecard ? scorecardTable(game, ui) : ""),
        x01: () => playerTiles(x01Tiles(game, ui), ui),
      }[view.mode];
  // What the players have to know before they throw stands in the banner, large enough to read
  // from there: that a tie plays the leg again, that the leg ends soon, and that they may step
  // closer, as the bot does, which stands beside the round while the leg ends.
  const tied = game.tied && !over(game);
  const closer = closerNote(game, t);
  const ends = view.mode === "party" ? endNote(game, t) : "";
  return {
    title: { cricket: cricketTitle(t, game.kind), party: partyTitle(t, game.kind) }[view.mode] ?? x01Title(t, game),
    meta: [round, ends && closer, hint ? t(hint) : "", ...(view.mode === "x01" ? x01Rules(game, t) : []), ...matchFormat(game, t)]
      .filter(Boolean)
      .join(" · "),
    banner: tied ? t("leg_tied") : over(game) ? winnerText(game, ui) : ends || closer,
    bannerKind: tied ? "rethrow" : ends || closer ? "closer" : "",
    main: main(),
  };
}

// Live card panel -------------------------------------------------------------

// The practice panel of the live card: the game, the line under it, the big
// number, what to aim at next and, in a match, a row for every player.
export function livePanel(view, ui) {
  if (view.summary) return summaryPanel(view, ui);
  const { t, format } = ui;
  const turn = (game) => (over(game) ? "" : `${playerName(ui, upScore(game), true)} ${t("score_turn")}`);
  const winner = (game) => note(winnerText(game, ui), "won");
  if (view.mode === "drill") {
    const parts = drillParts(view.drill, ui);
    const { plan } = view;
    return {
      title: plan ? planTitle(plan, ui) : t(`drill_${view.drill.kind}`),
      meta: [plan ? planMeta(plan, ui) : "", factsText(parts.facts)].filter(Boolean).join(" · "),
      big: parts.big,
      route: parts.note,
      rows: "",
    };
  }
  if (view.mode === "bulloff") {
    const { bullOff } = view;
    const up = { ...bullOff.throws.find((item) => item.player === bullOff.player), player: bullOff.player, name: bullOff.name };
    return {
      title: t("bull_off"),
      meta: `${playerName(ui, up, true)} ${t("score_turn")}`,
      big: "Bull",
      route: bullOff.rethrow ? note(t("bull_off_rethrow"), "rethrow") : note(t("bull_off_hint")),
      rows: playerRows(bullOffPlayers(bullOff, ui), ui),
    };
  }
  if (view.mode === "cricket") {
    const { cricket } = view;
    const match = cricket.scores.length > 1;
    // In a match the points decide; alone, the numbers closed so far.
    const current = cricket.scores.find((score) => score.player === cricket.player);
    const closed = current ? current.marks.filter((mark) => mark >= 3).length : 0;
    const alone = cricket.darts
      ? [`${cricket.darts} ${t(dartsKey(cricket.darts))}`, cricket.mpr === null ? "" : `${t("cricket_mpr")} ${format(cricket.mpr, 2)}`]
      : [];
    return {
      title: cricketTitle(t, cricket.kind),
      meta: match
        ? [turn(cricket), closerNote(cricket, t)].filter(Boolean).join(" · ")
        : alone.filter(Boolean).join(" · "),
      big: match ? String(cricket.points) : `${closed}/${cricket.numbers.length}`,
      route:
        over(cricket)
          ? winner(cricket)
          : cricket.won
            ? note(t(shotKey(cricket)), "won")
            : legNote(cricket, ui) || bedChips(ui, cricket.target ? [cricket.target] : []),
      rows: cricket.scores.length ? cricketTable(cricket, ui, { aim: false }) : "",
    };
  }
  if (view.mode === "party") {
    const { party } = view;
    const match = party.scores.length > 1;
    const current = party.scores.find((score) => score.player === party.player);
    const killer = party.kind === "killer";
    return {
      title: partyTitle(t, party.kind),
      meta: [closerNote(party, t), partyRound(party, t), endNote(party, t), match ? turn(party) : ""].filter(Boolean).join(" · "),
      big: killer ? (party.phase === "choose" ? "?" : String(current?.number ?? "–")) : String(party.points),
      route:
        party.winner !== null
          ? winner(party)
          : party.tied
            ? note(t("leg_tied"), "rethrow")
            : legNote(party, ui) || partyNote(party, ui),
      rows: match ? playerRows(partyPlayers(party, ui), ui) : "",
    };
  }
  const { practice } = view;
  const players = x01Tiles(practice, ui);
  const match = players.length > 1;
  return {
    title: x01Title(t, practice),
    meta: [
      ...x01Rules(practice, t),
      match ? turn(practice) : players[0].details.filter(Boolean).join(" · "),
      closerNote(practice, t),
    ]
      .filter(Boolean)
      .join(" · "),
    big: String(practice.remaining),
    route: over(practice) ? winner(practice) : x01Note(practice, ui),
    routeTitle: practice.route.length ? `${t("checkout")}: ${practice.route.join(" ")}` : "",
    rows: match ? playerRows(players, ui) : "",
  };
}

// A won match with its summary: the result in large type, the summary below.
function summaryPanel(view, ui) {
  const panel = livePanel({ ...view, summary: null }, ui);
  const game = view.cricket ?? view.party ?? view.practice;
  return { ...panel, big: matchResult(game) || panel.big, routeTitle: "", rows: summaryTable(view.summary, ui, game.teams) };
}
