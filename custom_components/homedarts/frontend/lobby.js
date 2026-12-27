/*
 * The new game screen: the games, the rules and the players that it offers, and the start
 * that it asks the integration for.
 */

import { hasOwn, lastOf } from "./older-browsers.js";
import { documentation, escapeHtml, fill, TEXT } from "./texts.js";
import { avatarHtml, cleanName, finite, LOBBY_LIMITS, named, nameKey } from "./entities.js";
import { cueHtml } from "./styles.js";
import { BOT_MOODS, botChange, botChoice, botPickerHtml, botRowHtml, botStart, closestLevel, lineupKey } from "./bot-picker.js";
import { botTitle, gameGroup, X01_MODES } from "./games.js";
import { evenTeams, longestWaiting, meanOf, nextPartners, shuffled } from "./lineup.js";
import {
  boardOptions,
  mainOptionsHtml,
  moreOptionsHtml,
  optionChange,
  pageOptions,
  pageRules,
  pageStartRules,
  partyRules,
  rulesToChoose,
  toggleHtml,
} from "./lobby-options.js";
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

// The longest time of a timer, almost 25 days: a browser runs a longer one at once.
export const LONGEST_TIMER = 2 ** 31 - 1;
// What is on or off besides the rules of the game, which are those of lobby-options.js.
const LOBBY_SWITCHES = ["teams", "third_place", "random_draw"];
// The taps that change who plays with whom.
export const LINEUP_DRAWS = ["shuffle", "partners", "even"];
// Teams are two pairs of players; start scores of their own go in steps of 100.
const TEAM_SIZE = 4;
// What stands for the bot among the seats of the players.
export const BOT_SEAT = "bot";
const START_STEP = 100;
const START_LIMITS = [101, 1001];
// A fair start score is rounded to this.
const FAIR_STEP = 10;
// Whether the players have start scores of their own to see and to set: once somebody asks for
// them, and by themselves where they start from different ones already.
const ownStarts = (choice) =>
  gameGroup(choice.game) === "x01" &&
  (choice.own_starts === true || choice.fair_start || choice.botStart > 0 || choice.starts.some(Boolean));

// The start score that everybody plays from, by their seats, the bot's last: their own one, or as
// partners the one of their team's first player. 0 is the game's.
export function playedStarts(choice) {
  const own = choice.players.map((_, seat) => choice.starts?.[seat] ?? 0);
  if (botSeat(choice)) own.push(choice.botStart ?? 0);
  return teamsPlay(choice) ? own.map((start, seat) => (seat < TEAM_SIZE ? own[seat % (TEAM_SIZE / 2)] : start)) : own;
}

// Everybody from the score of the game, and back to their own ones while the same players play.
function toggledStarts(choice) {
  const { players, starts, botStart, kept } = choice;
  const who = players.join("\n");
  if (!ownStarts(choice)) return { own_starts: true, ...(kept?.who === who && kept.own) };
  const same = { own_starts: false, fair_start: false, starts: starts.map(() => 0), botStart: 0 };
  return { ...same, kept: { who, own: { starts, botStart } } };
}

// The changes of a choice after which a fair start works out the scores again; other
// changes leave them, with what − and + did to them.
const LINEUP_ACTIONS = ["game", "mode", "add", "guest", "remove", "up", "down", ...LINEUP_DRAWS, "bot"];
const FAIR_TOGGLES = ["fair_start", "teams"];

// What a game asks of the players, and whether the X01 rules apply.
export function gameRules(game, limit = LOBBY_LIMITS.players) {
  const group = gameGroup(game);
  return {
    x01: group === "x01",
    // Four players of X01 or a Cricket game may play as two teams; the bot plays every
    // game but the training games.
    teams: group === "x01" || group === "cricket",
    bot: group !== "training",
    minPlayers: game === "killer" ? 2 : 1,
    maxPlayers: group === "party" || group === "training" ? Math.max(PARTY_PLAYERS, limit) : group === "x01" || group === "cricket" ? limit : LOBBY_LIMITS.players,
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

// The start score of a player's own as the board has it, 0 for that of the game.
const startAt = ({ starts }, index) => (Array.isArray(starts) && Number.isInteger(starts[index]) ? starts[index] : 0);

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
  // The most players of X01 and the Cricket games, as the board has them.
  const most = Number.isInteger(board.max_players)
    ? Math.min(Math.max(board.max_players, LOBBY_LIMITS.players), PLAYER_LIMIT)
    : LOBBY_LIMITS.players;
  const hasBot = Number.isInteger(board.bot) && board.bot > 0 && count < gameRules(game, most).maxPlayers;
  return {
    game,
    max_players: most,
    players: chosen,
    // The start score of every player, 0 for the game's; set ones go back with the start.
    starts: chosen.map((_, index) => startAt(board, index)),
    // The Out mode of every seat of its own, "game" for the game's.
    outs: chosen.map((_, index) => seatMode(board.outs?.[index])),
    // Whether a seat plays its own Out mode now: the start then sets every seat again.
    own_outs: (board.outs ?? []).some((mode) => seatMode(mode) !== "game"),
    // The bot's, from the seat it takes after the players. Only the first four seats have a
    // start score of their own.
    botStart: hasBot && count < LOBBY_LIMITS.players ? startAt(board, count) : 0,
    handicap: starts.some((value) => Number.isInteger(value) && value > 0),
    teams: board.teams === true,
    legs: within(board.legs, LOBBY_LIMITS.legs, 1),
    sets: within(board.sets, LOBBY_LIMITS.sets, 1),
    ...boardOptions(board),
    // Whether the rules that few change show, and how often the players were drawn since the
    // last other tap: every draw shows that something happened.
    more: false,
    drawn: 0,
    // The row whose player is being moved, where a narrow screen shows the arrows of one only, and
    // the names in the order in which somebody has put them by hand.
    moving: null,
    by_hand: null,
    // Who the bot is, where the board has one.
    ...botChoice(board),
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

// The rules of the chosen game, with as many seats as the board gives X01 and Cricket.
const choiceRules = (choice) => gameRules(choice.game, choice.max_players);

// How many players a choice takes: as many as the board allows in a match, eight in a round
// robin and 32 in the other tournaments.
const playerLimit = (choice) =>
  choice.tournament
    ? tournamentPlayers(choice.format)[1]
    : choiceRules(choice).maxPlayers;

// Whether the bot would play the chosen game: every match, but no training game and no tournament.
const botGame = (choice) => Boolean(choice.bot) && !choice.tournament && gameRules(choice.game).bot;

// Whether the bot has a seat in it. The players come first: where they take them all, it sits
// this game out and stays set for the next one.
const botSeat = (choice) => botGame(choice) && choice.players.length < playerLimit(choice);
const botRests = (choice) => botGame(choice) && !botSeat(choice);

// Whether a choice is a match of two teams, the bot in one of them or not.
const teamsPlay = (choice) =>
  choice.teams === true &&
  !choice.tournament &&
  gameRules(choice.game).teams &&
  seatedPlayers(choice).length + Number(botSeat(choice)) === TEAM_SIZE;

// What both teams score with three darts on average, where whoever has no average yet counts as
// much as the others do. Null without teams, and while nobody has one.
function teamAverages(choice) {
  const averages = seatAverages(choice);
  const usual = meanOf(averages.slice(0, seatedPlayers(choice).length));
  if (!teamsPlay(choice) || usual === null) return null;
  return [0, 1].map((team) => meanOf(averages.map((average) => average || usual).filter((_, seat) => seat % 2 === team)));
}

// Everybody who plays, by their seats, which the bot takes the last of, as two teams.
export function lobbyTeams(choice) {
  if (!teamsPlay(choice)) return null;
  const seats = [...seatedPlayers(choice).keys(), ...(botSeat(choice) ? [BOT_SEAT] : [])];
  return [0, 1].map((team) => seats.filter((_, seat) => seat % 2 === team));
}

// The 3-dart averages of the players' last legs, which a fair start goes by.
export function lobbyAverages(profiles) {
  const players = Array.isArray(profiles?.attributes?.players) ? profiles.attributes.players : [];
  return new Map(
    players
      .filter((player) => player && named(player.name) && finite(player.recent_average))
      .map((player) => [nameKey(player.name), player.recent_average])
  );
}

// Who began the last games, the last one first: the one on the board, and the matches of the history,
// of which the first may be that game.
export function lobbyBegan(board, last) {
  const listed = last?.attributes?.matches;
  const matches = (Array.isArray(listed) ? listed : [])
    .map((match) => (Array.isArray(match?.players) ? match.players.map((player) => String(player?.name ?? "")) : []))
    .filter((names) => names.length);
  const now = Array.from({ length: within(board.players, PLAYER_LIMIT, 1) }, (_, index) => String(board.names[index] ?? ""));
  const same = matches.length > 0 && now.every((name, index) => nameKey(name) === nameKey(matches[0][index] ?? ""));
  return [...(same ? [] : [now[0]]), ...matches.map(([first]) => first)];
}

// The players of a choice who get a seat, and their averages.
const seatedPlayers = (choice) => choice.players.slice(0, playerLimit(choice));
const averageOf = (choice, name) => choice.averages?.get(nameKey(name)) ?? null;
// Those of everybody who plays, the bot's after them: one that adapts plays like the middle of
// them, whoever they are.
function seatAverages(choice) {
  const averages = seatedPlayers(choice).map((name) => averageOf(choice, name));
  return botSeat(choice) ? [...averages, choice.bot_adapts ? meanOf(averages) : choice.bot] : averages;
}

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
  const averages = seatAverages(choice);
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
    botStart: botSeat(choice) ? lastOf(starts) : 0,
  };
}

// The level at which the bot plays like the players of a choice: their average, in the
// steps of the bot; none before they have one.
export const botMatch = (choice) => closestLevel(meanOf(seatedPlayers(choice).map((name) => averageOf(choice, name))));

// The seats of these players in the order in which they should begin with new partners: as somebody has
// put them by hand, or by who has waited longest. A bull-off decides it itself.
function beginQueue({ by_hand: order, bull_off: bull, began }, names) {
  if (!order) return bull ? [] : longestWaiting(names, began);
  // Who came later has no place in that order.
  const place = (seat) => order.indexOf(names[seat]) + 1 || order.length + 1;
  return [...names.keys()].sort((one, other) => place(one) - place(other));
}

// The Out mode of a seat of its own: one of X01, or "game" for the game's.
const SEAT_MODES = ["game", ...X01_MODES];
const seatMode = (mode) => (SEAT_MODES.includes(mode) ? mode : "game");

// The choice after a tap: a game, a player added, moved or removed, the format or a rule.
export function lobbyChange(choice, action, value, random = Math.random) {
  const next = { ...choice, players: [...choice.players], starts: [...(choice.starts ?? [])], darts: [...(choice.darts ?? [])] };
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
    // The start scores and the darts stay with their players.
    const kept = next.players
      .map((name, index) => [name, next.starts[index] ?? 0, next.darts[index], next.outs[index]])
      .filter(([name]) => name || !next.tournament)
      .slice(0, playerLimit(next));
    next.players = kept.map(([name]) => name);
    next.starts = kept.map(([, start]) => start);
    next.darts = kept.map(([, , dart]) => dart);
    next.outs = kept.map(([, , , out]) => out);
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
    next.darts.splice(index, 1);
    next.outs.splice(index, 1);
  } else if (action === "up" || action === "down") {
    const other = action === "up" ? index - 1 : index + 1;
    if (other >= 0 && other < next.players.length) {
      [next.players[index], next.players[other]] = [next.players[other], next.players[index]];
      [next.starts[index], next.starts[other]] = [next.starts[other] ?? 0, next.starts[index] ?? 0];
      [next.darts[index], next.darts[other]] = [next.darts[other], next.darts[index]];
      [next.outs[index], next.outs[other]] = [next.outs[other], next.outs[index]];
    }
  } else if (action === "shuffle" || (LINEUP_DRAWS.includes(action) && teamsPlay(next))) {
    const names = seatedPlayers(next);
    const everybody = [...next.players.keys()];
    const drawn = {
      shuffle: () => shuffled(everybody.length, random),
      partners: () => nextPartners(names, beginQueue(next, names)),
      even: () => evenTeams(names, seatAverages(next)) ?? everybody,
    }[action]();
    // The bot has a seat, but no row among the players. Who has none keeps waiting behind them.
    const order = [...drawn, ...everybody].filter((seat, place, seats) => seat < everybody.length && seats.indexOf(seat) === place);
    next.players = order.map((seat) => choice.players[seat]);
    // A start score, the dart and the Out mode stay with their player.
    next.starts = order.map((seat) => choice.starts?.[seat] ?? 0);
    next.darts = order.map((seat) => choice.darts?.[seat]);
    next.outs = order.map((seat) => seatMode(choice.outs?.[seat]));
  } else if (action === "out" && index in next.players) {
    // The next Out mode of the player's own, back to the game's after master.
    next.outs[index] = SEAT_MODES[(SEAT_MODES.indexOf(next.outs[index]) + 1) % SEAT_MODES.length];
  } else if ((action === "lower" || action === "raise") && gameGroup(next.game) === "x01" && index in next.players) {
    // A start score of the player's own in steps of 100; the game's start is 0.
    const game = Number(next.game);
    const shown = (playedStarts(next)[index] || game) + (action === "raise" ? START_STEP : -START_STEP);
    const limited = Math.min(Math.max(shown, START_LIMITS[0]), START_LIMITS[1]);
    const start = limited === game ? 0 : limited;
    next.starts[index] = start;
    // Partners play from one score, so it is that of both.
    const partner = (index + TEAM_SIZE / 2) % TEAM_SIZE;
    if (teamsPlay(next) && index < TEAM_SIZE) {
      if (partner in next.players) next.starts[partner] = start;
      else next.botStart = start;
    }
  } else if (action === "legs" || action === "sets") {
    next[action] = within(next[action] + index, LOBBY_LIMITS[action], next[action]);
  } else if (action === "best_of") {
    // There is no best of one: up from none to two, down from two to none.
    const legs = next.best_of + index;
    next.best_of = legs < BEST_OF_LIMITS[0] ? (index > 0 ? BEST_OF_LIMITS[0] : 0) : Math.min(legs, BEST_OF_LIMITS[1]);
  } else if (TABLE_POINTS.includes(action)) {
    Object.assign(next, pointsStep(next, action, index));
  } else if (action === "more") {
    next.more = !next.more;
  } else if (action === "toggle" && LOBBY_SWITCHES.includes(value)) {
    next[value] = !next[value];
  } else if (action === "bot") {
    // In, out, or somebody else.
    if (value === "add" ? room && !next.bot : next.bot) Object.assign(next, botChange(next, value, botMatch(next)));
  } else if (action === "bot_mood") {
    next.bot_mood = value;
  } else if (action === "toggle" && value === "own_starts") {
    Object.assign(next, toggledStarts(next));
  } else Object.assign(next, optionChange(next, action, value));
  next.drawn = LINEUP_DRAWS.includes(action) ? next.drawn + 1 : 0;
  // The arrows go along with the player whom they move.
  const goesAlong = Number.isInteger(next.moving) && { up: index - 1, down: index + 1 }[action];
  next.moving = action === "handle" ? index : (goesAlong || goesAlong === 0) ? goesAlong : null;
  if (["up", "down", "shuffle"].includes(action)) next.by_hand = action === "shuffle" ? null : [...next.players];
  const fairToggled = action === "toggle" && FAIR_TOGGLES.includes(value);
  // Off, a fair start leaves the game's start scores behind.
  if ((next.fair_start && (LINEUP_ACTIONS.includes(action) || fairToggled)) || (fairToggled && value === "fair_start")) {
    Object.assign(next, fairLineup(next));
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

// The choice as the last game was played: players of a match who all play without a name are still
// as many, and a bot that is set but didn't play is none.
export function lastChoice(board, games, botPlayed = true) {
  const choice = lobbyChoice(botPlayed ? board : { ...board, bot: null }, games);
  const count = within(board.players, PLAYER_LIMIT, 1);
  if (choice.players.length || count < 2) return choice;
  return { ...choice, players: Array(count).fill(""), starts: Array.from({ length: count }, (_, index) => startAt(board, index)), outs: Array.from({ length: count }, (_, index) => seatMode(board.outs?.[index])) };
}

// The bot of the last game goes on in this one, by its name.
const sameBot = (choice, { bot_name: name }) => (name ? { ...choice, bot_name: name, bot_named: lineupKey(choice) } : choice);

// The seats in the order of a rematch, as _next_order of practice.py has them: everybody moves up by
// one. Partners stay partners: beside a bot, which has the last seat, its two opponents change places,
// and where partners have different start scores, whoever's their team plays from stays its first player.
function nextOrder(choice) {
  const seats = [...choice.players.keys()];
  if (!teamsPlay(choice)) return [...seats.slice(1), ...seats.slice(0, 1)];
  const same = choice.starts[0] === choice.starts[TEAM_SIZE / 2];
  if (botSeat(choice)) return same ? [2, 1, 0] : seats;
  return same ? [1, 2, 3, 0] : [1, 0, 3, 2];
}

// The game that has just ended once more, with its players and settings as the board still
// has them. As between friends at a board, the next player in the order begins; the bot keeps
// its seat after the players, and its name, and one that is set but didn't play stays out again.
// Null where the screen doesn't offer the game any more.
export function rematchChoice(board, games, botPlayed = true) {
  if (!games.includes(board.game)) return null;
  const choice = lastChoice(board, games, botPlayed);
  const order = nextOrder(choice);
  const next = (list) => order.map((seat) => list[seat]);
  return sameBot({ ...choice, players: next(choice.players), starts: next(choice.starts), outs: next(choice.outs) }, board);
}

// "Rematch" for a match, "Play again" for a game of one player; and who begins, where not the
// bull-off decides it.
export function rematchHtml(choice, ui, starting = false) {
  const { t } = ui;
  // Nobody chosen is one player without a name.
  const match = Math.max(choice.players.length, 1) + Number(botSeat(choice)) > 1;
  const first = match && !choice.bull_off ? choice.players[0] : "";
  return (
    `<button type="button" class="rematch" data-lobby="again" data-focus="again"${starting ? ' disabled aria-busy="true"' : ""}>` +
    `<span class="rematch-name">${escapeHtml(t(match ? "rematch" : "play_again"))}</span>` +
    `${first ? ` <span class="rematch-first">${escapeHtml(fill(t("rematch_first"), { name: first }))}</span>` : ""}</button>`
  );
}

// The seats of the players in a match: players beyond them sit out.
export const seatsFor = (choice) => choiceRules(choice).maxPlayers;

// A game to choose from, as a page of a skin gets it: how many can play it, with whom, and the
// rules that it can be played by, as `choice` has them.
export function pageGame(id, name, choice, { board, t }) {
  const rules = gameRules(id, choice.max_players);
  const { minPlayers, maxPlayers, teams, bot } = rules;
  const options = pageOptions({ ...choice, game: id }, rules, { board, t });
  return { id, name, group: gameGroup(id), minPlayers, maxPlayers, teams, bot, options };
}

// Everybody's own start score for a page, the bot's after the players'.
const pageStarts = ({ bot, starts, botStart }) => (bot > 0 ? [...starts, botStart] : starts);

// The players of a page in another order, and who plays with whom as two teams where they are four
// with the bot: what both score on average, and who has no average yet, which makes even teams a guess.
export function pageLineup(draw, { players, bot, starts } = {}, { averages = new Map(), began = [] } = {}, random = Math.random) {
  const seated = { ...pageChoice({ game: "501", players, bot, starts, teams: true }), drawn: 0, averages, began };
  const choice = LINEUP_DRAWS.includes(draw) ? lobbyChange(seated, draw, undefined, random) : seated;
  const strengths = seatAverages(choice);
  return {
    players: choice.players,
    starts: pageStarts(choice),
    // The bot is null, as "" is a player without a name.
    pairs: lobbyTeams(choice)?.map((team) => team.map((seat) => (seat === BOT_SEAT ? null : choice.players[seat]))) ?? null,
    averages: teamAverages(choice),
    unknown: seatedPlayers(choice).filter((_, seat) => !strengths[seat]),
  };
}

// A choice in the words of a page, which can start it again as it is.
export const pageStart = ({ game, players, legs, sets, teams, bot = 0, starts, botStart, ...rules }) => ({
  ...{ game, players, legs, sets, teams, starts: pageStarts({ bot, starts, botStart }) },
  ...(bot > 0 && rules.bot_adapts ? { bot: "adaptive", botMood: rules.bot_mood } : { bot }),
  ...pageStartRules(rules),
});

// The bot of a page: one that adapts to its players, as in the mood of the last game, one with a
// level of its own, or none.
const pageBot = (bot) => (bot === "adaptive" ? botChange({ bot: 0 }, bot, null) : { bot: Number(bot) || 0, bot_adapts: false });

// What a page of a skin starts, as the choice has it. A page can say anything: what is no list of
// names or numbers counts as left out.
export function pageChoice({ game, players, legs, sets, teams, bot, botMood, starts, ...rules }) {
  const names = (Array.isArray(players) ? players : []).map((name) => cleanName(String(name ?? "")));
  // One for each player and the bot's after them; 0 is that of the game.
  const own = Array.isArray(starts) ? starts : [];
  const scores = [...names, null].map((_, seat) => Math.max(Math.trunc(Number(own[seat])) || 0, 0));
  return {
    ...pageRules(rules),
    ...{ game: String(game), players: names, starts: scores.slice(0, names.length), botStart: scores[names.length] },
    ...{ legs: within(legs, LOBBY_LIMITS.legs, 1), sets: within(sets, LOBBY_LIMITS.sets, 1), ...pageBot(bot) },
    ...(BOT_MOODS.includes(botMood) && { bot_mood: botMood }),
    ...{ teams: teams === true, fair_start: false, tournament: false },
  };
}

// Who plays which game, in any order.
const lineup = ({ game, players, bot, bot_adapts: adapts }) => JSON.stringify([game, players.map(nameKey).sort(), adapts || bot]);

// The choice of a page on this board. The game that has just ended with the same ones once more is a
// rematch, wherever somebody starts it: the bot keeps its name.
export function pageMatch(start, board, games) {
  const choice = { ...lobbyChoice(board, games), ...pageChoice(start), auto: false };
  return lineup(choice) === lineup(lastChoice(board, games)) ? sameBot(choice, board) : choice;
}

// Whether a suggestion fits what is typed into the name field: any part of the name,
// regardless of case; an empty field fits everybody.
export const lobbyMatches = (name, draft) => nameKey(name).includes(nameKey(draft).trim());

// The start_game action for a choice; rules the game or the board does not have stay out.
export function startGameData(choice, { entry = null, distance = false, bed = false, party } = {}) {
  const rules = choiceRules(choice);
  const players = choice.players.slice(0, seatsFor(choice));
  const data = { game: choice.game, players: players.length ? players : [""] };
  if (entry) data.config_entry_id = entry;
  // Nobody chosen is one player without a name, who may play the bot.
  if (Math.max(players.length, 1) + Number(botSeat(choice)) > 1) {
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
  if (choice.game === "gotcha") data.out_mode = choice.out_mode;
  const bot = botSeat(choice);
  Object.assign(data, partyRules(choice, rules, bot, party));
  // Start scores go with the start once any is set, so the game's start comes back, too:
  // one per player and the bot's after them. A team plays from that of its first player.
  const starts = players.map((_, index) => choice.starts?.[index] ?? 0);
  if (bot && choice.botStart) starts.push(choice.botStart);
  // Only the first four seats have a start score of their own.
  if (rules.x01 && (choice.handicap || starts.some(Boolean))) data.start_scores = starts.slice(0, LOBBY_LIMITS.players);
  // Each of the first four seats plays its own Out mode, or the game's; the bot's follows
  // the game. They go with the start once any is set, so the game's comes back, too.
  const outs = players.slice(0, LOBBY_LIMITS.players).map((_, index) => seatMode(choice.outs?.[index]));
  if (rules.x01 && !choice.tournament && (choice.own_outs || outs.some((mode) => mode !== "game"))) {
    data.out_modes = outs;
  }
  // The bot plays its games once chosen, also after one that it sits out, and leaves them
  // with level 0.
  if (rules.bot && "bot" in choice) Object.assign(data, botStart(choice, botGame(choice)));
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
  treble_20: ["99-at-treble-20", "99-auf-triple-20"],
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
// While a player can come late, now.late is the text that says how.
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
      ? `<p class="muted">${text(now.late || "tournament_back_hint")}</p>` +
        `<div class="suggestions">${[...now.back, ...now.known].map((player) => chip("join", player, "tournament_join_confirm")).join("")}</div>` +
        (now.late
          ? `<div class="name-entry"><input class="lobby-late" type="text" maxlength="${LOBBY_LIMITS.name}" autocomplete="off"` +
            ` enterkeyhint="done" data-focus="lobby-late" placeholder="${text("lobby_name")}" aria-label="${text("tournament_join")}">` +
            `${button("join-name", undefined, text("lobby_add"))}</div>`
          : "")
      : "",
  };
  return (
    `<div class="lobby-now" data-part="now" role="group" aria-label="${text("lobby_now")}"><div class="section-label">${text("lobby_now")}</div>` +
    `<p class="now-title"><b>${escapeHtml(now.title)}</b>${now.meta ? ` <span class="muted">${escapeHtml(now.meta)}</span>` : ""}</p>` +
    `<div class="now-actions">` +
    (now.leavers.length ? fold("leave", "tournament_leave") : "") +
    (joins ? fold("join", now.late ? "tournament_join" : "tournament_back") : "") +
    button(
      "end",
      undefined,
      text(
        ui.confirm === "end"
          ? now.tournament
            ? "confirm_tournament"
            : "confirm_end"
          : now.tournament
            ? "tournament_stop"
            : "lobby_end"
      ),
      ` class="secondary${ui.confirm === "end" ? " confirm" : ""}"`
    ) +
    `</div>${opened[choice.now] ? `<div class="now-opened">${opened[choice.now]}</div>` : ""}</div>`
  );
}

// Who plays with whom and who begins, and the buttons that change it: the draw of a tournament is
// its own. Teams say how even they are, and why that is only a guess.
function lineupHtml(choice, ui, button, text) {
  if (choice.tournament || choice.players.length < 2) return "";
  const teams = teamsPlay(choice);
  const names = seatedPlayers(choice);
  const averages = teamAverages(choice);
  const unknown = names.map((name, seat) => (averageOf(choice, name) ? "" : lobbyPlayerName(choice, seat, ui.t))).filter(Boolean);
  const [first, second] = (averages ?? []).map((average) => ui.format(average, 1));
  const even = averages
    ? [
        text("lobby_teams_averages", { first, second }),
        unknown.length ? text("lobby_teams_unknown", { names: unknown.join(", ") }) : "",
      ]
    : [text("lobby_teams_no_averages")];
  const begins = escapeHtml(whoBegins(choice, ui));
  const four = names.length + Number(botSeat(choice)) === TEAM_SIZE;
  const draw = (action, words) => button(action, undefined, text(words), ' class="draw"');
  return (
    (teams
      ? `<div class="lobby-teams"><p class="against">${escapeHtml(teamsText(choice, ui))}</p>` +
        `<p class="about">${[begins && `${begins}.`, ...even].filter(Boolean).join(" ")}</p></div>`
      : begins && `<div class="lobby-teams"><p class="against">${begins}</p></div>`) +
    `<div class="lineup">${draw("shuffle", "lobby_shuffle")}` +
    (four && ui.teams && gameRules(choice.game).teams
      ? button("toggle", "teams", text("lobby_teams"), ` class="draw" aria-pressed="${choice.teams}"`)
      : "") +
    (teams && names.some(Boolean) ? draw("partners", "lobby_partners") : "") +
    `${averages ? draw("even", "lobby_even") : ""}</div>`
  );
}

// What the legs and sets of a match mean, for somebody who doesn't know the words.
function formatAbout({ legs, sets }) {
  if (legs === 1 && sets === 1) return ["lobby_about_one"];
  return sets === 1 || legs === 1
    ? ["lobby_about_legs", { count: Math.max(legs, sets) }]
    : ["lobby_about_sets", { legs, sets }];
}

// The new game screen: the games by group, the players, the format, the rules and the start. The
// card draws those of its parts anew that a tap has changed.
export function lobbyHtml(choice, ui) {
  const { t } = ui;
  const rules = choiceRules(choice);
  const text = (key, values) => escapeHtml(values ? fill(t(key), values) : t(key));
  // Every button keeps the focus through the next render, for keyboards and screen readers.
  const button = (action, value, content, extra = "") =>
    `<button type="button" data-lobby="${action}"${value === undefined ? "" : ` data-value="${escapeHtml(value)}"`}` +
    ` data-focus="${escapeHtml(`${action}:${value ?? ""}`)}"${extra}>${content}</button>`;
  const block = (label, content, kind) =>
    `<div class="lobby-block ${kind}" data-part="${kind}"><div class="section-label">${text(label)}</div>${content}</div>`;
  const bot = botSeat(choice);
  // Nobody chosen is one player without a name, who may play the bot.
  const match = choice.tournament || (!rules.drill && Math.max(choice.players.length, 1) + Number(bot) > 1);
  const options = rulesToChoose(choice, rules, { match, bot, distance: ui.distance, bed: ui.bed, party: ui.party });
  const main = mainOptionsHtml(options, choice, { t, button });
  // A tournament plays X01 and Cricket, as far as the board offers them.
  const offered = choice.tournament ? ui.tournamentGames : ui.games;
  const modes = ui.tournamentGames.length
    ? `<div class="lobby-mode" data-part="mode" role="group" aria-label="${text("tournament_mode")}">${["match", "tournament"]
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
        `<div class="lobby-group ${group}" data-part="${group}"><div class="section-label">${text(`lobby_group_${group}`)}</div>` +
        `<div class="game-grid">${list
          .map((game) =>
            button("game", game, `${ui.picture(game)}<span>${escapeHtml(ui.name(game))}</span>`, ` class="game" aria-pressed="${game === choice.game}"`)
          )
          .join("")}</div>${list.includes(choice.game) ? lobbyRulesHtml(choice.game, ui) + main : ""}</div>`
    )
    .join("");
  const shown = (name, index) => name || `${t("score_player")} ${index + 1}`;
  const last = choice.players.length - 1;
  // In X01, every player can start from a score of their own, below their name.
  const starts = playedStarts(choice);
  const startHtml = (index, who) => {
    // In a match, only the first four seats have a start score of their own.
    if (!ownStarts(choice) || (!choice.tournament && index >= LOBBY_LIMITS.players)) return "";
    const start = starts[index] || Number(choice.game);
    return (
      `<span class="lobby-start${starts[index] ? " own" : ""}"><span class="lobby-from">${text("lobby_from")}</span>` +
      button("lower", index, "−", ` aria-label="${text("lobby_start_lower", who)}"${start <= START_LIMITS[0] ? " disabled" : ""}`) +
      `<b>${start}</b>` +
      button("raise", index, "+", ` aria-label="${text("lobby_start_raise", who)}"${start >= START_LIMITS[1] ? " disabled" : ""}`) +
      `</span>`
    );
  };
  // In a match, each of the first four players can play an Out mode of their own.
  const outHtml = (index, who) => {
    if (!rules.x01 || choice.tournament || index >= LOBBY_LIMITS.players) return "";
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
  const ownHtml = (index, who) => {
    const own = startHtml(index, who) + outHtml(index, who);
    return own && `<span class="lobby-own">${own}</span>`;
  };
  const seats = choice.tournament ? tournamentPlayers(choice.format)[1] : rules.maxPlayers;
  // The bot sits after the players, with who it is and the start score of a fair start; it
  // shows as resting where they leave it no seat.
  const botRow = botGame(choice)
    ? `<li class="lobby-player bot${bot ? "" : " resting"}"><span class="lobby-row">${botRowHtml(choice, { button, text, t })}` +
      (rules.x01 && bot && lastOf(starts)
        ? `<span class="lobby-from">${text("lobby_bot_start", { start: lastOf(starts) })}</span>`
        : "") +
      `${button("bot", "remove", "✕", ` aria-label="${text("lobby_bot_remove")}"`)}</span></li>`
    : "";
  const players = choice.players
    .map((name, index) => {
      const who = { name: shown(name, index) };
      return (
        `<li class="lobby-player${index >= seats ? " resting" : ""}${choice.moving === index ? " moving" : ""}">` +
        `<span class="lobby-row">${avatarHtml(ui.avatar(name))}${ui.dart(index, who.name)}` +
        `<span class="who">${escapeHtml(who.name)}</span><span class="lobby-moves">` +
        // Where a row has no room for the arrows, a handle opens those of one player.
        (last ? button("handle", index, "⇅", ` class="handle" aria-label="${text("lobby_move", who)}"`) : "") +
        button("up", index, "▲", ` class="move" aria-label="${text("lobby_move_up", who)}"${index === 0 ? " disabled" : ""}`) +
        button("down", index, "▼", ` class="move" aria-label="${text("lobby_move_down", who)}"${index === last ? " disabled" : ""}`) +
        button("remove", index, "✕", ` aria-label="${text("lobby_remove", who)}"`) +
        `</span></span>${ownHtml(index, who)}</li>`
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
  // How a tournament is drawn, and whether its third place is played for.
  const draws = [
    ...(THIRD_PLACE_FORMATS.includes(choice.format) && knockoutPlayers(choice) >= THIRD_PLACE_PLAYERS ? ["third_place"] : []),
    "random_draw",
  ]
    .map((key) => toggleHtml(key, choice[key], t(key), t(`about_${key}`), button))
    .join("");
  const more = moreOptionsHtml(options, { ...choice, own_starts: ownStarts(choice) }, { t, button });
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
  const names = [...choice.players.map(shown), ...(bot ? [botTitle(t, choice.bot_name)] : [])];
  const who = button(
    "who",
    undefined,
    `<span class="who-label">${text("lobby_players")}</span> <span class="who-names">${
      names.length ? escapeHtml(names.join(", ")) : text("lobby_nobody_short")
    }</span>${cueHtml("details", true)}`,
    ' class="lobby-who"'
  );
  const actions =
    `<div class="lobby-actions" data-part="actions">${hints}` +
    who +
    button("close", undefined, text("lobby_close"), ' class="secondary"') +
    button(
      "start",
      undefined,
      ui.confirm === "start"
        ? text("confirm_tournament")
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
        ? `<ol class="lobby-players${teamsPlay(choice) ? " paired" : ""}${choice.drawn ? " drawn" : ""}" data-drawn="${choice.drawn}">${players}${botRow}</ol>`
        : `<p class="lobby-nobody muted">${text("lobby_nobody")}</p>`) +
        lineupHtml(choice, ui, button, text) +
        `<div class="suggestions">${suggestions}</div>${entry}` +
        (bot
          ? botPickerHtml(choice, {
              button,
              text,
              match: botMatch(choice),
              straight: rules.x01 ? choice.out_mode === "straight" : null,
            })
          : ""),
      "players-block"
    )}` +
    (match
      ? block(
          "lobby_format",
          `${formats}<div class="steppers">${bestOf}${legsAndSets}${groupSteppers}${pointSteppers}</div>` +
            (choice.tournament ? draws : `<p class="about">${text(...formatAbout(choice))}</p>`),
          "format"
        )
      : "") +
    (more && `<div class="lobby-block options" data-part="options" role="group" aria-label="${text("lobby_options")}">${more}</div>`) +
    `</div>${actions}</section>`
  );
}

// A player without a name is called by the seat.
const lobbyPlayerName = (choice, seat, t) => choice.players[seat] || `${t("score_player")} ${seat + 1}`;

// "Alex + Kim against Sam + Lea", or the players in their order without teams, after a draw.
export function teamsText(choice, { t }) {
  const name = (seat) => (seat === BOT_SEAT ? botTitle(t, choice.bot_name) : lobbyPlayerName(choice, seat, t));
  const teams = lobbyTeams(choice);
  if (!teams) return choice.players.map((_, seat) => name(seat)).join(", ");
  const [first, second] = teams.map((team) => team.map(name).join(" + "));
  return fill(t("lobby_against"), { first, second });
}

// Who begins once the players were drawn, unless the bull-off decides it.
export const whoBegins = (choice, { t }) =>
  choice.drawn && !choice.bull_off ? fill(t("rematch_first"), { name: lobbyPlayerName(choice, 0, t) }) : "";

// Whether the start waits for players: a tournament needs the players of its format,
// Killer two, of whom one may be the bot; nobody chosen is one player without a name.
const lobbyBlocked = (choice) => {
  if (!choice.tournament) {
    return Math.max(choice.players.length, 1) + Number(botSeat(choice)) < gameRules(choice.game).minPlayers;
  }
  const [fewest, most] = tournamentPlayers(choice.format);
  return choice.players.length < fewest || choice.players.length > most;
};

// "6 matches.", or "6 to 7 matches." for a double elimination.
function matchesText(choice, ui) {
  const [least, most] = tournamentMatches(choice);
  const key = least === most ? "tournament_matches" : "tournament_matches_range";
  return escapeHtml(fill(ui.t(key), { count: least, most }));
}

// What holds the start back or what it does besides: too few players, or detection that
// the start switches on.
export function lobbyHints(choice, ui) {
  const { t } = ui;
  const hints = [];
  const rules = choiceRules(choice);
  // The seats of a match: players beyond them sit out, and so does the bot once they take all.
  const seats = rules.maxPlayers;
  const limit = playerLimit(choice);
  const rests = botRests(choice);
  if (lobbyBlocked(choice)) {
    const [min, max] = tournamentPlayers(choice.format);
    hints.push(choice.tournament ? fill(t("tournament_needs_players"), { min, max }) : t("needs_players"));
  }
  else if (!choice.tournament && choice.players.length > seats) {
    hints.push(fill(t("lobby_resting"), { game: ui.name(choice.game), count: seats }));
  } else if (choice.players.length >= limit && ui.suggestions.length && !rests) {
    // A full game takes no more of the suggestions, which fade.
    hints.push(fill(t("lobby_full"), { count: limit }));
  }
  if (rests) hints.push(fill(t("lobby_bot_rests"), { count: seats }));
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
