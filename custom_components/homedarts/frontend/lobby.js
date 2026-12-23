/*
 * The new game screen: the games, the rules and the players that it offers, and the start
 * that it asks the integration for.
 */

import { hasOwn, lastOf } from "./older-browsers.js";
import { documentation, escapeHtml, fill, TEXT } from "./texts.js";
import { avatarHtml, cleanName, finite, LOBBY_LIMITS, named, nameKey } from "./entities.js";
import { cueHtml } from "./styles.js";
import { BULL_MODES, gameGroup, inModeOf, outModeOf, X01_MODES } from "./games.js";
import {
  BEST_OF_LIMITS,
  bestOfLegs,
  GROUP_LIMITS,
  groupSetup,
  knockoutPlayers,
  pointsStep,
  TABLE_FORMATS,
  TABLE_POINTS,
  tablePoints,
  THIRD_PLACE_FORMATS,
  THIRD_PLACE_PLAYERS,
  TOURNAMENT_FORMATS,
  tournamentPlayers,
} from "./tournament.js";

const LOBBY_GROUPS = ["x01", "cricket", "party", "training", "more"];

const PARTY_PLAYERS = 8;
// X01 and the Cricket games take up to this many players, as Practice max players
// sets it from LOBBY_LIMITS.players, the party games as many but at least
// PARTY_PLAYERS; every seat has a name of its own.
const PLAYER_LIMIT = 12;

// A game that ended opens the new game screen after this pause, so the result shows first.
export const LOBBY_DELAY = 8000;
// The longest time of a timer, almost 25 days: a browser runs a longer one at once.
export const LONGEST_TIMER = 2 ** 31 - 1;
const LOBBY_OPTIONS = ["bull_off", "bull_off_distance", "teams", "three_in_a_bed", "fair_start"];
// The round limit of X01 in the steps the screen offers, 0 for none, up to 50.
const ROUND_STEPS = [0, 5, 10, 15, 20, 30, 50];
// Teams are two pairs of players; start scores of their own go in steps of 100.
const TEAM_SIZE = 4;
// The bot's level: its 3-dart average, set in steps of 10.
const BOT_LEVELS = [20, 120];
const BOT_STEP = 10;
const BOT_DEFAULT = 60;
const START_STEP = 100;
const START_LIMITS = [101, 1001];
// A fair start score is rounded to this.
const FAIR_STEP = 10;
// The changes of a choice after which a fair start works out the scores again; other
// changes leave them, with what − and + did to them.
const LINEUP_ACTIONS = ["game", "mode", "add", "guest", "remove", "up", "down", "shuffle", "bot"];
const FAIR_TOGGLES = ["fair_start", "teams"];

// What a game asks of the players, and whether the X01 rules apply.
export function gameRules(game, limit = LOBBY_LIMITS.players) {
  const group = gameGroup(game);
  const drill = group === "training";
  return {
    x01: group === "x01",
    drill,
    // Four players of X01 or a Cricket game may play as two teams, and the
    // bot plays these games, too.
    teams: group === "x01" || group === "cricket",
    bot: group === "x01" || group === "cricket",
    minPlayers: game === "killer" ? 2 : 1,
    maxPlayers: drill ? 1 : group === "party" ? Math.max(PARTY_PLAYERS, limit) : group === "x01" || group === "cricket" ? limit : LOBBY_LIMITS.players,
  };
}

// The games of the practice select by group, as far as the card offers them.
export function lobbyGames(options, offered) {
  const wanted = Array.isArray(offered) && offered.length ? new Set(offered.map(String)) : null;
  const games = (Array.isArray(options) ? options : [])
    .map(String)
    .filter((game) => game !== "off" && (!wanted || wanted.has(game)));
  return LOBBY_GROUPS.map((group) => ({ group, games: games.filter((game) => gameGroup(game) === group) })).filter(
    (item) => item.games.length
  );
}

const within = (value, max, fallback) =>
  Number.isInteger(value) ? Math.min(Math.max(value, 1), max) : fallback;

// The choice the new game screen starts from: the game, the players and the
// rules as the board has them now. A name twice becomes a guest.
export function lobbyChoice(board, games) {
  const game = games.includes(board.game) ? board.game : games.includes("501") ? "501" : games[0];
  const count = within(board.players, PLAYER_LIMIT, 1);
  const players = [];
  for (let index = 0; index < count; index += 1) {
    const name = String(board.names[index] ?? "").trim();
    players.push(players.some((other) => name && nameKey(other) === nameKey(name)) ? "" : name);
  }
  // Players without any name need not be chosen: the game starts with one of them.
  const chosen = players.some(Boolean) ? players : [];
  const starts = Array.isArray(board.starts) ? board.starts : [];
  // Partners play from the start score of the first player of their team.
  const hasBot = Number.isInteger(board.bot) && board.bot > 0;
  const seats = count + Number(hasBot);
  const own = (index) => (board.teams === true && seats === TEAM_SIZE ? index % 2 : index);
  const start = (index) => (Number.isInteger(starts[own(index)]) ? starts[own(index)] : 0);
  // The most players of X01 and the Cricket games, as the board has them.
  const most = Number.isInteger(board.max_players)
    ? Math.min(Math.max(board.max_players, LOBBY_LIMITS.players), PLAYER_LIMIT)
    : LOBBY_LIMITS.players;
  // The bot takes the seat after the players, or the last one.
  const botSeatIndex = Math.min(count, most - 1);
  return {
    game,
    max_players: most,
    players: chosen,
    // The start score of every player, 0 for the game's; set ones go back with the start.
    starts: chosen.map((_, index) => start(index)),
    // The Out mode of every seat of its own, "game" for the game's.
    outs: chosen.map((_, index) => seatMode(board.outs?.[index])),
    // Whether a seat plays its own Out mode now: the start then sets every seat again.
    own_outs: (board.outs ?? []).some((mode) => seatMode(mode) !== "game"),
    // The bot's, from the seat it takes after the players.
    // Only the first four seats have a start score of their own.
    botStart: hasBot && botSeatIndex < LOBBY_LIMITS.players ? start(botSeatIndex) : 0,
    handicap: starts.some((value) => Number.isInteger(value) && value > 0),
    // Whether the start scores come from the players' averages.
    fair_start: false,
    teams: board.teams === true,
    legs: within(board.legs, LOBBY_LIMITS.legs, 1),
    sets: within(board.sets, LOBBY_LIMITS.sets, 1),
    in_mode: inModeOf(board),
    out_mode: outModeOf(board),
    bull_mode: board.bull_mode === "50_50" ? "50_50" : "25_50",
    max_rounds: Number.isInteger(board.max_rounds) ? Math.min(Math.max(board.max_rounds, 0), lastOf(ROUND_STEPS)) : 0,
    bull_off: board.bull_off === true,
    bull_off_distance: board.bull_off_distance === true,
    three_in_a_bed: board.three_in_a_bed !== false,
    // The bot's level, where the board has a bot.
    ...(Number.isInteger(board.bot) && board.bot >= BOT_LEVELS[0] ? { bot: Math.min(board.bot, BOT_LEVELS[1]) } : {}),
    // A tournament instead of a match, with the settings of the next tournament.
    tournament: false,
    format: TOURNAMENT_FORMATS.includes(board.format) ? board.format : "round_robin",
    third_place: board.third_place === true,
    random_draw: board.random_draw === true,
    // Groups with knockout: the groups (0 lets the board make them) and how
    // many of each go on, as the board has them; without them, two go on.
    groups: Number.isInteger(board.groups) ? board.groups : 0,
    advance: Number.isInteger(board.advance) ? board.advance : GROUP_LIMITS.through,
    // Every match the best of a number of legs, 0 for the legs and sets, and the
    // points of the tables.
    best_of: bestOfLegs(board.best_of),
    ...tablePoints(board),
    draft: "",
    // What the screen asks about the game on the board: who leaves it, or who joins its tournament.
    now: null,
  };
}

// Whether the bot plays the chosen game: in a match of X01 or a Cricket game.
const botSeat = (choice) => Boolean(choice.bot) && !choice.tournament && gameRules(choice.game).bot;

// The rules of the chosen game, with as many seats as the board gives X01 and Cricket.
const choiceRules = (choice) => gameRules(choice.game, choice.max_players);

// How many players a choice takes: up to four in a match, eight in a round robin and
// 32 in the other tournaments; the bot takes a seat of its own.
const playerLimit = (choice) =>
  choice.tournament
    ? tournamentPlayers(choice.format)[1]
    : choiceRules(choice).maxPlayers - Number(botSeat(choice));

// Whether a choice is a match of two teams, the bot in one of them or not.
const teamsPlay = (choice) =>
  choice.teams === true &&
  !choice.tournament &&
  gameRules(choice.game).teams &&
  seatedPlayers(choice).length + Number(botSeat(choice)) === TEAM_SIZE;

// The 3-dart averages of the players' last legs, which a fair start goes by.
export function lobbyAverages(profiles) {
  const players = Array.isArray(profiles?.attributes?.players) ? profiles.attributes.players : [];
  return new Map(
    players
      .filter((player) => player && named(player.name) && finite(player.recent_average))
      .map((player) => [nameKey(player.name), player.recent_average])
  );
}

// The players of a choice who get a seat, and their averages.
const seatedPlayers = (choice) => choice.players.slice(0, playerLimit(choice));
const averageOf = (choice, name) => choice.averages?.get(nameKey(name)) ?? null;
const meanOf = (numbers) => {
  const known = numbers.filter(Boolean);
  return known.length ? known.reduce((sum, number) => sum + number, 0) / known.length : null;
};

// Each player's start score in an X01 game, as the integration works it out in
// fair_starts of rating.py, and the tests of both read the same cases: the strongest
// player, and a player without an average, keep the game's, which is 0. Everybody else
// starts from their share of it, rounded to 10 and at least 101.
export function fairStarts(game, averages) {
  const top = Math.max(0, ...averages.filter(Boolean));
  return averages.map((average) => {
    if (!average || average === top) return 0;
    const start = Math.max(Math.trunc((game * average) / top / FAIR_STEP + 0.5) * FAIR_STEP, START_LIMITS[0]);
    return start >= game ? 0 : start;
  });
}

// The start scores of a choice with a fair start, by the players' averages and the
// level of the bot, and without one the game's. Partners play from one score, by the
// average of both.
function fairLineup(choice) {
  if (!choice.fair_start || gameGroup(choice.game) !== "x01") {
    return { starts: choice.players.map(() => 0), botStart: 0 };
  }
  const game = Number(choice.game);
  const seated = seatedPlayers(choice);
  const averages = seated.map((name) => averageOf(choice, name));
  const bot = botSeat(choice);
  if (bot) averages.push(choice.bot);
  // Only the first four seats have a start score of their own: with more, the others
  // would start behind, so everyone plays the game's.
  if (averages.length > LOBBY_LIMITS.players) return { starts: choice.players.map(() => 0), botStart: 0 };
  let starts = fairStarts(game, averages);
  if (teamsPlay(choice)) {
    const teams = fairStarts(game, [0, 1].map((team) => meanOf(averages.filter((_, seat) => seat % 2 === team))));
    starts = averages.map((_, seat) => teams[seat % 2]);
  }
  return {
    starts: choice.players.map((_, index) => (index < seated.length ? starts[index] : 0)),
    botStart: bot ? lastOf(starts) : 0,
  };
}

// The level at which the bot plays like the players of a choice: their average, in the
// steps of the bot; none before they have one.
export function botMatch(choice) {
  const mean = meanOf(seatedPlayers(choice).map((name) => averageOf(choice, name)));
  if (mean === null) return null;
  return Math.min(Math.max(Math.round(mean / BOT_STEP) * BOT_STEP, BOT_LEVELS[0]), BOT_LEVELS[1]);
}

// The Out mode of a seat of its own: one of X01, or "game" for the game's.
const SEAT_MODES = ["game", ...X01_MODES];
const seatMode = (mode) => (SEAT_MODES.includes(mode) ? mode : "game");

// The choice after a tap: a game, a player added, moved or removed, the format or a rule.
export function lobbyChange(choice, action, value) {
  const next = { ...choice, players: [...choice.players], starts: [...(choice.starts ?? [])] };
  next.outs = next.players.map((_, index) => seatMode(choice.outs?.[index]));
  const index = Number(value);
  const room = next.players.length < playerLimit(next);
  if (action === "game") {
    next.game = String(value);
  } else if (action === "mode") {
    // Tournament players need a name; a tournament of guests has no table.
    next.tournament = value === "tournament";
    // A tournament plays straight or double in and out: master comes closest to double.
    for (const rule of ["in_mode", "out_mode"]) if (next.tournament && next[rule] === "master") next[rule] = "double";
    // The start scores stay with their players.
    const kept = next.players
      .map((name, index) => [name, next.starts[index] ?? 0])
      .filter(([name]) => name || !next.tournament)
      .slice(0, playerLimit(next));
    const outs = new Map(next.players.map((name, index) => [name, next.outs[index]]));
    next.players = kept.map(([name]) => name);
    next.starts = kept.map(([, start]) => start);
    next.outs = next.players.map((name) => outs.get(name));
  } else if (action === "now") {
    next.now = next.now === value ? null : value;
  } else if (action === "format" && TOURNAMENT_FORMATS.includes(value)) {
    next.format = value;
  } else if (action === "groups") {
    // The next number of groups that fits, or the board's choice below the fewest.
    const { groups, options } = groupSetup(next);
    next.groups = options[Math.min(Math.max(options.indexOf(groups) + index, 0), options.length - 1)];
  } else if (action === "advance") {
    const { advance, most } = groupSetup(next);
    next.advance = Math.min(Math.max(advance + index, 1), most);
  } else if (action === "add") {
    // The name as the integration takes it: Tom #2 plays as Tom 2, and Weiß is WEISS.
    const name = cleanName(value);
    if (room && name && !next.players.some((player) => nameKey(player) === nameKey(name))) {
      next.players.push(name);
      next.starts.push(0);
      next.outs.push("game");
      next.draft = "";
    }
  } else if (action === "guest" && room && !next.tournament) {
    next.players.push("");
    next.starts.push(0);
    next.outs.push("game");
  } else if (action === "remove") {
    next.players.splice(index, 1);
    next.starts.splice(index, 1);
    next.outs.splice(index, 1);
  } else if (action === "up" || action === "down") {
    const other = action === "up" ? index - 1 : index + 1;
    if (other >= 0 && other < next.players.length) {
      [next.players[index], next.players[other]] = [next.players[other], next.players[index]];
      [next.starts[index], next.starts[other]] = [next.starts[other] ?? 0, next.starts[index] ?? 0];
      [next.outs[index], next.outs[other]] = [next.outs[other], next.outs[index]];
    }
  } else if (action === "shuffle" && next.players.length > 1) {
    // The seats at random, never as they were; the players take their start scores and
    // Out modes along.
    const order = next.players.map((_, seat) => seat);
    while (order.every((seat, place) => seat === place)) {
      for (let place = order.length - 1; place > 0; place -= 1) {
        const other = Math.floor(Math.random() * (place + 1));
        [order[place], order[other]] = [order[other], order[place]];
      }
    }
    const { players, starts, outs } = next;
    next.players = order.map((seat) => players[seat]);
    next.starts = order.map((seat) => starts[seat]);
    next.outs = order.map((seat) => outs[seat]);
  } else if (action === "out" && index in next.players) {
    // The next Out mode of the player's own, back to the game's after master.
    next.outs[index] = SEAT_MODES[(SEAT_MODES.indexOf(next.outs[index]) + 1) % SEAT_MODES.length];
  } else if ((action === "lower" || action === "raise") && gameGroup(next.game) === "x01" && index in next.players) {
    // A start score of the player's own in steps of 100; the game's start is 0.
    const game = Number(next.game);
    const shown = (next.starts[index] || game) + (action === "raise" ? START_STEP : -START_STEP);
    const start = Math.min(Math.max(shown, START_LIMITS[0]), START_LIMITS[1]);
    next.starts[index] = start === game ? 0 : start;
    // Partners play from one score.
    const partner = (index + TEAM_SIZE / 2) % TEAM_SIZE;
    if (teamsPlay(next) && partner in next.players) next.starts[partner] = next.starts[index];
  } else if (action === "legs" || action === "sets") {
    next[action] = within(next[action] + index, LOBBY_LIMITS[action], next[action]);
  } else if (action === "best_of") {
    // There is no best of one: up from none to two, down from two to none.
    const legs = next.best_of + index;
    next.best_of = legs < BEST_OF_LIMITS[0] ? (index > 0 ? BEST_OF_LIMITS[0] : 0) : Math.min(legs, BEST_OF_LIMITS[1]);
  } else if (TABLE_POINTS.includes(action)) {
    Object.assign(next, pointsStep(next, action, index));
  } else if ((action === "in_mode" || action === "out_mode") && X01_MODES.includes(value)) {
    next[action] = next.tournament && value === "master" ? next[action] : value;
  } else if (action === "bull_mode" && BULL_MODES.includes(value)) {
    next.bull_mode = value;
  } else if (action === "max_rounds") {
    // The next step up or down; a limit of the board between steps goes to its neighbours.
    const steps = index > 0 ? ROUND_STEPS.filter((step) => step > next.max_rounds) : ROUND_STEPS.filter((step) => step < next.max_rounds);
    next.max_rounds = (index > 0 ? steps[0] : lastOf(steps)) ?? next.max_rounds;
  } else if (action === "toggle" && [...LOBBY_OPTIONS, "third_place", "random_draw"].includes(value)) {
    next[value] = !next[value];
  } else if (action === "bot") {
    // In, out, weaker, stronger or at the players' level; a new bot plays at a medium level.
    const level = {
      add: BOT_DEFAULT,
      remove: 0,
      lower: next.bot - BOT_STEP,
      raise: next.bot + BOT_STEP,
      match: botMatch(next) ?? next.bot,
    }[value];
    const seated = value === "add" ? room && !next.bot : Boolean(next.bot);
    if (seated && level !== undefined) next.bot = level && Math.min(Math.max(level, BOT_LEVELS[0]), BOT_LEVELS[1]);
  }
  const fairToggled = action === "toggle" && FAIR_TOGGLES.includes(value);
  // Off, a fair start leaves the game's start scores behind.
  if ((next.fair_start && (LINEUP_ACTIONS.includes(action) || fairToggled)) || (fairToggled && value === "fair_start")) {
    Object.assign(next, fairLineup(next));
  }
  // Partners play from one score, the one of the team's first player, so that is what shows.
  if (teamsPlay(next)) {
    next.starts = next.starts.map((_, seat) => next.starts[seat % (TEAM_SIZE / 2)]);
    if (botSeat(next)) next.botStart = next.starts[seatedPlayers(next).length % (TEAM_SIZE / 2)];
  }
  return next;
}

// Whether a name is one of the players of a choice already.
export const lobbyHas = (choice, name) => choice.players.some((player) => nameKey(player) === nameKey(cleanName(name)));

// How many matches a tournament of the chosen players has, at least and at most: a double
// elimination plays its grand final again when the winner of the losers' bracket wins it.
export function tournamentMatches(choice) {
  const count = choice.players.length;
  const pairs = (players) => (players * (players - 1)) / 2;
  if (choice.format === "round_robin") return [pairs(count), pairs(count)];
  if (choice.format === "double_knockout") return [2 * count - 2, 2 * count - 1];
  let matches = 0;
  if (choice.format === "groups_knockout") {
    const { shown } = groupSetup(choice);
    for (let group = 0; group < shown; group += 1) matches += pairs(Math.floor((count + group) / shown));
  }
  const entrants = knockoutPlayers(choice);
  matches += entrants - 1 + Number(choice.third_place && entrants >= THIRD_PLACE_PLAYERS);
  return [matches, matches];
}

// Names to add: players at home first, then everybody else with a profile or a name field.
export function lobbySuggestions(profiles, names, links, chosen) {
  const taken = new Set(chosen.map(nameKey));
  const people = new Map();
  const listed = (Array.isArray(profiles?.attributes?.players) ? profiles.attributes.players : []).map(
    (player) => player?.name
  );
  for (const name of [...listed, ...names]) {
    const key = nameKey(name);
    if (!named(name) || !key || taken.has(key) || people.has(key)) continue;
    const link = links.get(key);
    people.set(key, { name: name.trim(), picture: link?.picture ?? null, home: link?.home === true });
  }
  const all = [...people.values()];
  return [...all.filter((person) => person.home), ...all.filter((person) => !person.home)];
}

// The game that has just ended once more, with its players and settings as the board still
// has them. As between friends at a board, the next player in the order begins; the bot keeps
// its seat after the players. Null where the screen doesn't offer the game any more.
export function rematchChoice(board, games) {
  if (!games.includes(board.game)) return null;
  const choice = lobbyChoice(board, games);
  // Players of a match who all play without a name are still as many.
  const count = within(board.players, PARTY_PLAYERS, 1);
  const players = choice.players.length || count < 2 ? choice.players : Array(count).fill("");
  const next = (seats) => (seats.length > 1 ? [...seats.slice(1), seats[0]] : seats);
  return { ...choice, players: next(players), starts: next(choice.starts) };
}

// "Rematch" for a match, "Play again" for a game of one player; and who begins, where not the
// bull-off decides it.
export function rematchHtml(choice, ui, starting = false) {
  const { t } = ui;
  const match = choice.players.length + Number(botSeat(choice)) > 1;
  const first = match && !choice.bull_off ? choice.players[0] : "";
  return (
    `<button type="button" class="rematch" data-lobby="again" data-focus="again"${starting ? ' disabled aria-busy="true"' : ""}>` +
    `<span class="rematch-name">${escapeHtml(t(match ? "rematch" : "play_again"))}</span>` +
    `${first ? ` <span class="rematch-first">${escapeHtml(fill(t("rematch_first"), { name: first }))}</span>` : ""}</button>`
  );
}

// Whether a suggestion fits what is typed into the name field: any part of the name,
// regardless of case; an empty field fits everybody.
export const lobbyMatches = (name, draft) => nameKey(name).includes(nameKey(draft).trim());

// The start_game action for a choice; rules the game or the board does not have stay out.
export function startGameData(choice, { entry = null, distance = false, bed = false } = {}) {
  const rules = choiceRules(choice);
  const players = choice.players.slice(0, rules.maxPlayers - Number(botSeat(choice)));
  const data = { game: choice.game, players: players.length ? players : [""] };
  if (entry) data.config_entry_id = entry;
  // Nobody chosen is one player without a name, who may play the bot.
  if (!rules.drill && Math.max(players.length, 1) + Number(botSeat(choice)) > 1) {
    Object.assign(data, { legs: choice.legs, sets: choice.sets, bull_off: choice.bull_off });
    if (distance && choice.bull_off) data.bull_off_distance = choice.bull_off_distance;
  }
  if (rules.x01) {
    Object.assign(data, {
      in_mode: choice.in_mode,
      out_mode: choice.out_mode,
      bull_mode: choice.bull_mode,
      max_rounds: choice.max_rounds,
    });
  }
  const bot = botSeat(choice);
  // Start scores go with the start once any is set, so the game's start comes back, too:
  // one per player, the bot's after them, or one per team, from its first player.
  const starts = players.map((_, index) => choice.starts?.[index] ?? 0);
  if (bot && choice.botStart) starts.push(choice.botStart);
  if (rules.x01 && (choice.handicap || starts.some(Boolean))) {
    // Only the first four seats have a start score of their own.
    data.start_scores = teamsPlay(choice) ? starts.slice(0, TEAM_SIZE / 2) : starts.slice(0, LOBBY_LIMITS.players);
  }
  // Each of the first four seats plays its own Out mode, or the game's; the bot's follows
  // the game. They go with the start once any is set, so the game's comes back, too.
  const outs = players.slice(0, LOBBY_LIMITS.players).map((_, index) => seatMode(choice.outs?.[index]));
  if (rules.x01 && !choice.tournament && (choice.own_outs || outs.some((mode) => mode !== "game"))) {
    data.out_modes = outs;
  }
  // The bot plays its games once chosen, and leaves them with level 0.
  if (rules.bot && "bot" in choice) data.bot_level = bot ? choice.bot : 0;
  if (rules.teams && players.length + Number(bot) === TEAM_SIZE) data.teams = choice.teams === true;
  if (bed && choice.game === "wild_mouse") data.three_in_a_bed = choice.three_in_a_bed !== false;
  return data;
}

// The rules of every game in a sentence or two; the headings of the games page in
// English and in German link to all of them, where the anchor is not the game's own.
const RULES_DOCS = {
  cut_throat: "cut-throat-cricket",
  doubles: ["doubles-training", "doppeltraining"],
  checkout: "checkout-training",
  bobs_27: "bobs-27",
  checkout_121: "121-checkout",
  singles: "singles-training",
};

// How the chosen game is played, and a link to all its rules; nothing for a game the
// card does not know.
function lobbyRulesHtml(game, ui) {
  const key = gameGroup(game) === "x01" ? "x01" : game;
  if (!hasOwn(TEXT.en, `rules_${key}`)) return "";
  const anchor = RULES_DOCS[key] ?? key.replaceAll("_", "-");
  const [en, de] = Array.isArray(anchor) ? anchor : [anchor, anchor];
  const link = documentation([`games.html#${en}`, `de/games.html#${de}`]);
  return (
    `<div class="lobby-rules"><div class="section-label">${escapeHtml(ui.t("lobby_rules"))}</div>` +
    `<p>${escapeHtml(ui.t(`rules_${key}`))}</p>` +
    `<a class="link" href="${escapeHtml(link)}" target="_blank" rel="noreferrer">` +
    `${escapeHtml(ui.t("lobby_rules_more"))}${cueHtml("details", true)}</a></div>`
  );
}

// The game on the board above the choice of the next one: what is played, who has to go
// home, who joins the tournament, and the end of it. Leaving and the end need a second tap.
function lobbyNowHtml(choice, ui, button, text) {
  const { now } = ui;
  if (!now) return "";
  const chip = (action, { value, label }, question) =>
    button(
      action,
      value,
      escapeHtml(ui.confirm === `${action}:${value}` ? fill(ui.t(question), { name: label }) : label),
      ` class="suggestion${ui.confirm === `${action}:${value}` ? " confirm" : ""}"`
    );
  const fold = (kind, label) =>
    button("now", kind, text(label), ` class="secondary" aria-expanded="${choice.now === kind}"`);
  const joins = now.back.length > 0 || now.late;
  const opened = {
    leave: now.leavers.length
      ? `<p class="muted">${text(now.tournament ? "tournament_leave_hint" : "match_leave_hint")}</p>` +
        `<div class="suggestions">${now.leavers.map((player) => chip("leave", player, "tournament_leave_confirm")).join("")}</div>`
      : "",
    join: joins
      ? `<p class="muted">${text(now.late ? "tournament_join_hint" : "tournament_back_hint")}</p>` +
        `<div class="suggestions">${[...now.back, ...now.known].map((player) => chip("join", player, "tournament_join_confirm")).join("")}</div>` +
        (now.late
          ? `<div class="name-entry"><input class="lobby-late" type="text" maxlength="${LOBBY_LIMITS.name}" autocomplete="off"` +
            ` enterkeyhint="done" data-focus="lobby-late" placeholder="${text("lobby_name")}" aria-label="${text("tournament_join")}">` +
            `${button("join-name", undefined, text("lobby_add"))}</div>`
          : "")
      : "",
  };
  return (
    `<div class="lobby-now" role="group" aria-label="${text("lobby_now")}"><div class="section-label">${text("lobby_now")}</div>` +
    `<p class="now-title"><b>${escapeHtml(now.title)}</b>${now.meta ? ` <span class="muted">${escapeHtml(now.meta)}</span>` : ""}</p>` +
    `<div class="now-actions">` +
    (now.leavers.length ? fold("leave", "tournament_leave") : "") +
    (joins ? fold("join", now.late ? "tournament_join" : "tournament_back") : "") +
    button(
      "end",
      undefined,
      text(ui.confirm === "end" ? "confirm" : now.tournament ? "tournament_stop" : "lobby_end"),
      ` class="secondary${ui.confirm === "end" ? " confirm" : ""}"`
    ) +
    `</div>${opened[choice.now] ? `<div class="now-opened">${opened[choice.now]}</div>` : ""}</div>`
  );
}

// The new game screen: the games by group, the players, the format, the rules and the start.
export function lobbyHtml(choice, ui) {
  const { t } = ui;
  const rules = choiceRules(choice);
  const text = (key, values) => escapeHtml(values ? fill(t(key), values) : t(key));
  // Every button keeps the focus through the next render, for keyboards and screen readers.
  const button = (action, value, content, extra = "") =>
    `<button type="button" data-lobby="${action}"${value === undefined ? "" : ` data-value="${escapeHtml(value)}"`}` +
    ` data-focus="${escapeHtml(`${action}:${value ?? ""}`)}"${extra}>${content}</button>`;
  const block = (label, content, kind) =>
    `<div class="lobby-block ${kind}"><div class="section-label">${text(label)}</div>${content}</div>`;
  // A tournament plays X01 and Cricket, as far as the board offers them.
  const offered = choice.tournament ? ui.tournamentGames : ui.games;
  const modes = ui.tournamentGames.length
    ? `<div class="lobby-mode" role="group" aria-label="${text("tournament_mode")}">${["match", "tournament"]
        .map((mode) =>
          button(
            "mode",
            mode,
            text(`tournament_mode_${mode}`),
            ` class="mode" aria-pressed="${choice.tournament === (mode === "tournament")}"`
          )
        )
        .join("")}</div>`
    : "";
  // How the chosen game is played shows right below its group, where the eyes are.
  const games = offered
    .map(
      ({ group, games: list }) =>
        `<div class="lobby-group ${group}"><div class="section-label">${text(`lobby_group_${group}`)}</div>` +
        `<div class="game-grid">${list
          .map((game) =>
            button("game", game, escapeHtml(ui.name(game)), ` class="game" aria-pressed="${game === choice.game}"`)
          )
          .join("")}</div>${list.includes(choice.game) ? lobbyRulesHtml(choice.game, ui) : ""}</div>`
    )
    .join("");
  const shown = (name, index) => name || `${t("score_player")} ${index + 1}`;
  const last = choice.players.length - 1;
  // In X01, every player can start from a score of their own.
  const startHtml = (index, who) => {
    // In a match, only the first four seats have a start score of their own.
    if (!rules.x01 || (!choice.tournament && index >= LOBBY_LIMITS.players)) return "";
    const start = choice.starts?.[index] || Number(choice.game);
    return (
      `<span class="lobby-start${choice.starts?.[index] ? " own" : ""}">` +
      button("lower", index, "−", ` aria-label="${text("lobby_start_lower", who)}"${start <= START_LIMITS[0] ? " disabled" : ""}`) +
      `<b>${start}</b>` +
      button("raise", index, "+", ` aria-label="${text("lobby_start_raise", who)}"${start >= START_LIMITS[1] ? " disabled" : ""}`) +
      `</span>` +
      outHtml(index, who)
    );
  };
  // In a match, each of the first four players can play an Out mode of their own.
  const outHtml = (index, who) => {
    if (choice.tournament) return "";
    const mode = seatMode(choice.outs?.[index]);
    const label = mode === "game" ? t("lobby_out_game") : `${t("lobby_out_mode")} ${t(`lobby_${mode}`)}`;
    // Two short lines keep the button narrow: "Out" above the mode, or above "as game".
    const value = mode === "game" ? text("lobby_as_game") : text(`lobby_${mode}`);
    return button(
      "out",
      index,
      `<span class="out-label">${text("lobby_out_mode")}</span> <span class="out-value">${value}</span>`,
      ` class="lobby-out${mode === "game" ? "" : " own"}" aria-label="${text("lobby_out_change", { ...who, mode: label })}"`
    );
  };
  const bot = botSeat(choice);
  const seats = choice.tournament ? tournamentPlayers(choice.format)[1] : rules.maxPlayers - Number(bot);
  // The bot sits after the players, at its level, with the start score of a fair start
  // and the level of the players, where these have an average.
  const level = bot ? botMatch(choice) : null;
  const botRow = bot
    ? `<li class="lobby-player bot"><span class="bot-icon" aria-hidden="true">🤖</span>` +
      `<span class="who">${text("bot")}</span>` +
      (rules.x01 && choice.botStart
        ? `<span class="lobby-from">${text("lobby_bot_start", { start: choice.botStart })}</span>`
        : "") +
      `<span class="lobby-start own">` +
      button("bot", "lower", "−", ` aria-label="${text("lobby_bot_lower")}"${choice.bot <= BOT_LEVELS[0] ? " disabled" : ""}`) +
      `<b>${choice.bot}</b>` +
      button("bot", "raise", "+", ` aria-label="${text("lobby_bot_raise")}"${choice.bot >= BOT_LEVELS[1] ? " disabled" : ""}`) +
      `</span>` +
      (level === null || level === choice.bot
        ? ""
        : button("bot", "match", text("lobby_bot_match", { level }), ' class="bot-match"')) +
      `${button("bot", "remove", "✕", ` aria-label="${text("lobby_bot_remove")}"`)}</li>`
    : "";
  const players = choice.players
    .map((name, index) => {
      const who = { name: shown(name, index) };
      return (
        `<li class="lobby-player${index >= seats ? " resting" : ""}">${avatarHtml(ui.avatar(name))}` +
        `<span class="who">${escapeHtml(who.name)}</span>${startHtml(index, who)}<span class="lobby-moves">` +
        button("up", index, "▲", ` aria-label="${text("lobby_move_up", who)}"${index === 0 ? " disabled" : ""}`) +
        button("down", index, "▼", ` aria-label="${text("lobby_move_down", who)}"${index === last ? " disabled" : ""}`) +
        button("remove", index, "✕", ` aria-label="${text("lobby_remove", who)}"`) +
        `</span></li>`
      );
    })
    .join("");
  const full = choice.players.length >= playerLimit(choice) ? " disabled" : "";
  const suggestions =
    ui.suggestions
      .map((person) =>
        button(
          "add",
          person.name,
          `${avatarHtml(person.picture)}<span>${escapeHtml(person.name)}</span>` +
            (person.home
              ? `<span class="home" role="img" title="${text("lobby_home")}" aria-label="${text("lobby_home")}">⌂</span>`
              : ""),
          ` class="suggestion${person.home ? " home" : ""}"${full}`
        )
      )
      .join("") +
    (choice.tournament ? "" : button("guest", undefined, `+ ${text("lobby_guest")}`, ` class="suggestion guest"${full}`)) +
    (!choice.tournament && rules.bot && !choice.bot
      ? button("bot", "add", `+ ${text("bot")}`, ` class="suggestion bot"${full}`)
      : "");
  const entry =
    `<div class="name-entry"><input class="lobby-name" type="text" maxlength="${LOBBY_LIMITS.name}" autocomplete="off"` +
    // A field that takes no more names says why.
    ` enterkeyhint="done" data-focus="lobby-name"` +
    ` placeholder="${full ? text("lobby_full", { count: playerLimit(choice) }) : text("lobby_name")}"` +
    ` aria-label="${text("lobby_new_player")}"${full}>` +
    `${button("add-name", undefined, text("lobby_add"), full)}</div>`;
  const match = choice.tournament || (!rules.drill && choice.players.length + Number(bot) > 1);
  const stepper = (key, label, { shown = choice[key], lowest = choice[key] <= 1, highest = choice[key] >= LOBBY_LIMITS[key] } = {}) => {
    const name = { name: t(label) };
    return (
      `<div class="stepper"><span class="stepper-label">${text(label)}</span><span class="stepper-controls">` +
      button(key, -1, "−", ` aria-label="${text("lobby_decrease", name)}"${lowest ? " disabled" : ""}`) +
      `<b class="stepper-value">${escapeHtml(shown)}</b>` +
      button(key, 1, "+", ` aria-label="${text("lobby_increase", name)}"${highest ? " disabled" : ""}`) +
      `</span></div>`
    );
  };
  // The groups and how many of each go on, for groups with knockout.
  const grouping = groupSetup(choice);
  const groupSteppers =
    choice.tournament && choice.format === "groups_knockout"
      ? stepper("groups", "tournament_groups", {
          shown: grouping.groups || fill(t("tournament_auto"), { count: grouping.shown }),
          lowest: grouping.groups === 0,
          highest: grouping.groups === lastOf(grouping.options),
        }) +
        stepper("advance", "tournament_advance", {
          shown: grouping.advance,
          lowest: grouping.advance <= 1,
          highest: grouping.advance >= grouping.most,
        })
      : "";
  // A tournament match the best of a number of legs, which takes the place of the
  // legs and sets, and the points of the tables.
  const bestOf = choice.tournament
    ? stepper("best_of", "tournament_best_of", {
        shown: choice.best_of || t("tournament_best_of_off"),
        lowest: !choice.best_of,
        highest: choice.best_of >= BEST_OF_LIMITS[1],
      })
    : "";
  const legsAndSets = choice.tournament && choice.best_of ? "" : stepper("legs", "lobby_legs") + stepper("sets", "lobby_sets");
  const pointSteppers =
    choice.tournament && TABLE_FORMATS.includes(choice.format)
      ? TABLE_POINTS.map((key) =>
          stepper(key, `tournament_${key}`, {
            lowest: pointsStep(choice, key, -1)[key] === choice[key],
            highest: pointsStep(choice, key, 1)[key] === choice[key],
          })
        ).join("")
      : "";
  // The In and Out mode, the bull mode and the round limit of X01; a tournament plays
  // straight or double in and out, the bull 25/50 and no round limit.
  const choices = (key, values, label) =>
    `<div class="choice" role="group" aria-label="${text(label)}"><span class="stepper-label">${text(label)}</span>` +
    `<span class="choice-options">${values
      .map(([value, name]) => button(key, value, name, ` class="option" aria-pressed="${choice[key] === value}"`))
      .join("")}</span></div>`;
  const x01Modes = X01_MODES.filter((mode) => !choice.tournament || mode !== "master").map((mode) => [
    mode,
    text(`lobby_${mode}`),
  ]);
  const limit = { name: t("lobby_max_rounds") };
  const x01 = rules.x01
    ? choices("in_mode", x01Modes, "lobby_in_mode") +
      choices("out_mode", x01Modes, "lobby_out_mode") +
      (choice.tournament
        ? ""
        : choices("bull_mode", BULL_MODES.map((mode) => [mode, mode.replace("_", "/")]), "lobby_bull_mode") +
          `<div class="stepper rounds"><span class="stepper-label">${text("lobby_max_rounds")}</span>` +
          `<span class="stepper-controls">` +
          button("max_rounds", -1, "−", ` aria-label="${text("lobby_decrease", limit)}"${choice.max_rounds ? "" : " disabled"}`) +
          `<b class="stepper-value">${choice.max_rounds || text("lobby_no_limit")}</b>` +
          button(
            "max_rounds",
            1,
            "+",
            ` aria-label="${text("lobby_increase", limit)}"${choice.max_rounds >= lastOf(ROUND_STEPS) ? " disabled" : ""}`
          ) +
          `</span></div>`)
    : "";
  const options = [
    ...(match ? ["bull_off"] : []),
    ...(match && ui.distance && choice.bull_off ? ["bull_off_distance"] : []),
    ...(!choice.tournament && rules.teams && ui.teams && choice.players.length + Number(bot) === TEAM_SIZE
      ? ["teams"]
      : []),
    ...(!choice.tournament && ui.bed && choice.game === "wild_mouse" ? ["three_in_a_bed"] : []),
    ...(rules.x01 ? ["fair_start"] : []),
    ...(choice.tournament && THIRD_PLACE_FORMATS.includes(choice.format) && knockoutPlayers(choice) >= THIRD_PLACE_PLAYERS
      ? ["third_place"]
      : []),
    ...(choice.tournament ? ["random_draw"] : []),
  ];
  const formats = choice.tournament
    ? `<div class="formats">${TOURNAMENT_FORMATS.map((format) =>
        button("format", format, text(`tournament_${format}`), ` class="option" aria-pressed="${choice.format === format}"`)
      ).join("")}</div><p class="muted format-about">${text(`tournament_about_${choice.format}`)}${
        lobbyBlocked(choice) ? "" : ` ${matchesText(choice, ui)}`
      }</p>`
    : "";
  // The start waits for the answer of the integration, which one tap asks for.
  const blocked = lobbyBlocked(choice) || ui.starting;
  // The screen's live region reads the hints out; here they are shown, after why the
  // integration refused the last start.
  const hints =
    (ui.error ? `<span class="lobby-hint lobby-error">${escapeHtml(ui.error)}</span>` : "") +
    lobbyHints(choice, ui)
      .map((hint) => `<span class="lobby-hint">${escapeHtml(hint)}</span>`)
      .join("");
  // Where the players are below the games, the start bar says who plays, and a tap goes there.
  const names = [...choice.players.map(shown), ...(bot ? [t("bot")] : [])];
  const who = button(
    "who",
    undefined,
    `<span class="who-label">${text("lobby_players")}</span> <span class="who-names">${
      names.length ? escapeHtml(names.join(", ")) : text("lobby_nobody_short")
    }</span>${cueHtml("details", true)}`,
    ' class="lobby-who"'
  );
  const actions =
    `<div class="lobby-actions">${hints}` +
    who +
    button("close", undefined, text("lobby_close"), ' class="secondary"') +
    button(
      "start",
      undefined,
      ui.confirm === "start"
        ? text("confirm")
        : choice.tournament
          ? text("tournament_start")
          : text("lobby_start", { game: ui.name(choice.game) }),
      ` class="start${ui.confirm === "start" ? " confirm" : ""}"${blocked ? " disabled" : ""}${ui.starting ? ' aria-busy="true"' : ""}`
    ) +
    `</div>`;
  return (
    `<section class="lobby" aria-label="${text("lobby_label")}">${lobbyNowHtml(choice, ui, button, text)}` +
    `<div class="lobby-games">${modes}${games}</div>` +
    `<div class="lobby-setup">${block(
      "lobby_players",
      (players || botRow
        ? `<ol class="lobby-players">${players}${botRow}</ol>`
        : `<p class="lobby-nobody muted">${text("lobby_nobody")}</p>`) +
        // Before a match, who throws first can be left to chance.
        (!choice.tournament && choice.players.length > 1
          ? button("shuffle", undefined, `<span aria-hidden="true">🔀</span> ${text("lobby_shuffle")}`, ' class="lobby-shuffle"')
          : "") +
        `<div class="suggestions">${suggestions}</div>${entry}`,
      "players-block"
    )}` +
    (match
      ? block(
          "lobby_format",
          `${formats}<div class="steppers">${bestOf}${legsAndSets}${groupSteppers}${pointSteppers}</div>`,
          "format"
        )
      : "") +
    (options.length || x01
      ? block(
          "lobby_options",
          x01 +
            options
              .map((option) =>
                button("toggle", option, text(option), ` class="option" aria-pressed="${choice[option]}"`)
              )
              .join(""),
          "options"
        )
      : "") +
    `</div>${actions}</section>`
  );
}

// Whether the start waits for players: a tournament needs the players of its format,
// Killer two; nobody chosen is one player without a name.
const lobbyBlocked = (choice) => {
  if (!choice.tournament) return Math.max(choice.players.length, 1) < gameRules(choice.game).minPlayers;
  const [fewest, most] = tournamentPlayers(choice.format);
  return choice.players.length < fewest || choice.players.length > most;
};

// "6 matches.", or "6 to 7 matches." for a double elimination.
function matchesText(choice, ui) {
  const [least, most] = tournamentMatches(choice);
  const key = least === most ? "tournament_matches" : "tournament_matches_range";
  return escapeHtml(fill(ui.t(key), { count: least, most }));
}

// What holds the start back or what it does besides: too few players, a training
// game that one player plays, or detection that the start switches on.
export function lobbyHints(choice, ui) {
  const { t } = ui;
  const hints = [];
  const rules = choiceRules(choice);
  // The seats of a match: the bot takes one; players beyond them sit out.
  const seats = rules.maxPlayers - Number(botSeat(choice));
  const limit = playerLimit(choice);
  if (lobbyBlocked(choice)) {
    const [min, max] = tournamentPlayers(choice.format);
    hints.push(choice.tournament ? fill(t("tournament_needs_players"), { min, max }) : t("needs_players"));
  }
  else if (!choice.tournament && rules.drill && choice.players.length > 1) {
    hints.push(fill(t("lobby_one_player"), { name: choice.players[0] || `${t("score_player")} 1` }));
  } else if (!choice.tournament && choice.players.length > seats) {
    hints.push(fill(t("lobby_resting"), { game: ui.name(choice.game), count: seats }));
  } else if (choice.players.length >= limit && ui.suggestions.length) {
    // A full game takes no more of the suggestions, which fade.
    hints.push(fill(t("lobby_full"), { count: limit }));
  }
  // A fair start can only say so much about a player who has no X01 legs yet.
  if (rules.x01 && choice.fair_start && seatedPlayers(choice).some((name) => !averageOf(choice, name))) {
    hints.push(t("lobby_fair_unknown"));
  }
  if (choice.tournament && ui.tournamentRunning) hints.push(t("lobby_tournament_running"));
  else if (ui.now?.on) hints.push(t("lobby_replaces"));
  if (ui.detectionOff) hints.push(t("lobby_detection"));
  else if (ui.boardError) hints.push(t("lobby_board_error"));
  return hints;
}
