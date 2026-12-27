/*
 * The game at the board as the entities of the integration tell it: X01, Cricket, party and
 * training games, the bull-off and the training plan, and the beds to aim at next.
 */

import { finite, named, usable } from "./entities.js";
import { hitBeds } from "./training.js";

// The darts a game counted in the current visit, by bed name.
const gameVisit = (attributes) =>
  (Array.isArray(attributes.visit) ? attributes.visit : []).filter((key) => typeof key === "string");

// The two teams of a team match: the team number and its players.
function teamsView(teams) {
  return (Array.isArray(teams) ? teams : [])
    .filter((team) => team && Number.isInteger(team.team) && Array.isArray(team.players))
    .map((team) => ({ team: team.team, players: team.players.filter(Number.isInteger) }));
}

const teamOf = (score) => (Number.isInteger(score.team) ? score.team : null);

// Whether a seat among the scores is the bot's.
export const botOf = (score) => ({ bot: score.bot === true });

// Who wins the leg with the darts on the board, and what the leg decides: not always the player
// at the board, as in Killer and in Cut-Throat a dart can make somebody else win. Null while the
// leg goes on.
function resultView(result) {
  if (!Array.isArray(result?.winners)) return null;
  return {
    decides: named(result.decides),
    winners: result.winners.filter(Number.isInteger),
    draw: result.draw === true,
    final: result.final === true,
  };
}

// The seats that the darts on the board made win the leg, until they are pulled. An integration
// that doesn't say who only knows that the player at the board has won.
export const legWinners = (game) => {
  if (over(game)) return [];
  return game.result?.winners ?? (game.won ? [game.player] : []);
};

// Whether the leg before ended in a tie and nothing has happened since: it is played again.
function tiedView(moments) {
  const last = Array.isArray(moments) ? moments[moments.length - 1] : null;
  return Boolean(last) && moments.some((fact) => fact.type === "leg_tied" && fact.visit === last.visit);
}

// Where to aim when no checkout exists: the setup darts and the score they leave.
export function setupView(setup) {
  if (!setup || typeof setup.route !== "string" || !Number.isInteger(setup.leave)) return null;
  const route = setup.route.split(/\s+/).filter((bed) => hitBeds(bed).length);
  return route.length ? { route, leave: setup.leave } : null;
}

// The In and Out modes of X01: any dart, a double, or a double or a treble.
export const X01_MODES = ["straight", "double", "master"];
export const BULL_MODES = ["25_50", "50_50"];

// The leg the round limit decided last, from the newest leg of the history.
function roundLimitLeg(legs) {
  const leg = Array.isArray(legs) ? legs[0] : null;
  return Number.isInteger(leg?.rounds) ? { ended: String(leg.ended), name: named(leg.name) } : null;
}

// The X01 rules of a board, as the selects or the sensor give them, or the switches of
// double in and double out where no mode is known.
export const inModeOf = (board) =>
  X01_MODES.includes(board.in_mode) ? board.in_mode : board.double_in === true ? "double" : "straight";
export const outModeOf = (board) =>
  X01_MODES.includes(board.out_mode) ? board.out_mode : board.double_out === false ? "straight" : "double";

// A player's own In or Out mode in X01, which the integration names beside the game's.
const playerMode = (mode) => (X01_MODES.includes(mode) ? mode : null);

// The practice leg of the remaining-score sensor, or null without a game.
export function practiceView(state) {
  if (!usable(state)) return null;
  const remaining = Number(state.state);
  if (!Number.isInteger(remaining) || remaining < 0) return null;
  const attributes = state.attributes || {};
  const route = typeof attributes.checkout === "string" ? attributes.checkout.split(/\s+/) : [];
  const scores = (Array.isArray(attributes.scores) ? attributes.scores : [])
    .filter((score) => score && Number.isInteger(score.player) && Number.isInteger(score.remaining))
    .map((score) => ({
      player: score.player,
      name: named(score.name),
      remaining: score.remaining,
      start: finite(score.start),
      opened: score.opened !== false,
      team: teamOf(score),
      ...botOf(score),
      legs: finite(score.legs) ?? 0,
      sets: finite(score.sets) ?? 0,
      average: finite(score.average),
      inMode: playerMode(score.in_mode),
      outMode: playerMode(score.out_mode),
    }));
  return {
    game: finite(attributes.game),
    remaining,
    // What the player had before the visit: for its score entered on the keypad, where
    // the remaining score stands in for it, and for the caller, which counts the visit
    // from it where the integration says it.
    from: finite(attributes.visit_from) ?? remaining,
    visitFrom: finite(attributes.visit_from),
    teams: teamsView(attributes.teams),
    route: route.filter((bed) => hitBeds(bed).length),
    setup: setupView(attributes.setup),
    botLevel: finite(attributes.bot?.level),
    bust: attributes.bust === true,
    won: attributes.won === true,
    darts: finite(attributes.darts) ?? 0,
    average: finite(attributes.average),
    player: finite(attributes.player) ?? 1,
    name: named(attributes.name),
    winner: finite(attributes.winner),
    // A tournament match that ended level: over, without a winner.
    draw: attributes.draw === true,
    legsToWin: finite(attributes.legs_to_win) ?? 1,
    setsToWin: finite(attributes.sets_to_win) ?? 1,
    // Without double or master in, every player is in from the first dart.
    opened: attributes.opened !== false,
    inMode: inModeOf(attributes),
    outMode: outModeOf(attributes),
    bullMode: attributes.bull_mode === "50_50" ? "50_50" : "25_50",
    maxRounds: finite(attributes.max_rounds) ?? 0,
    round: finite(attributes.round),
    limit: roundLimitLeg(attributes.legs),
    visit: gameVisit(attributes),
    scores,
  };
}

// The highest score that ends a leg: two trebles 20 and the bull with double out, or
// three trebles 20.
export const highestCheckout = (outMode) => (outMode === "double" ? 170 : 180);

// The In or Out mode of the player at the board: their own, or the game's.
export const modeAtBoard = (practice, key) =>
  practice.scores.find((score) => score.player === practice.player)?.[key] ?? practice[key];

// The In and Out mode of a player who plays other ones than the game, as darts players
// write them, such as DI or SO; nothing for a player who plays the game's.
const RULE_MARKS = { straight: "S", double: "D", master: "M" };
export const ownRule = (practice, score) =>
  [
    score.inMode && score.inMode !== practice.inMode ? `${RULE_MARKS[score.inMode]}I` : "",
    score.outMode && score.outMode !== practice.outMode ? `${RULE_MARKS[score.outMode]}O` : "",
  ]
    .filter(Boolean)
    .join(" ");

export const DRILLS = [
  "around_the_clock",
  "doubles",
  "checkout",
  "bobs_27",
  "checkout_121",
  "catch_40",
  "jdc_challenge",
  "singles",
  "treble_20",
];
// The skills that the coach of the integration looks at, in the order of its card.
export const SKILLS = ["scoring", "numbers", "doubles", "checkouts"];
// Training games that check out a score, with a route to show.
export const CHECKOUT_DRILLS = ["checkout", "checkout_121", "catch_40"];
// Those of them that never end.
export const ENDLESS_DRILLS = ["checkout", "checkout_121"];

// The training game of the target sensor; a finished game has no target.
export function drillView(state) {
  const attributes = state?.attributes || {};
  if (!state || state.state === "unavailable" || !DRILLS.includes(attributes.drill)) return null;
  const route = typeof attributes.checkout === "string" ? attributes.checkout.split(/\s+/) : [];
  // Two of the checkout trainings never end, so they count no targets and no darts.
  const count = (value, known) => finite(value) ?? (ENDLESS_DRILLS.includes(attributes.drill) ? null : known);
  return {
    kind: attributes.drill,
    // Whoever trains: always player 1.
    name: named(attributes.name),
    target: usable(state) ? String(state.state) : null,
    finished: attributes.finished === true,
    progress: count(attributes.progress, 0),
    targets: count(attributes.targets, 21),
    darts: count(attributes.darts, 0),
    hits: finite(attributes.hits),
    hitRate: finite(attributes.hit_rate),
    score: finite(attributes.score),
    average: finite(attributes.average),
    remaining: finite(attributes.remaining),
    route: route.filter((bed) => hitBeds(bed).length),
    bust: attributes.bust === true,
    won: attributes.won === true,
    // Where the darts left cannot finish, the darts that leave a finish for the next visit.
    setup: setupView(attributes.setup),
    visit: finite(attributes.attempt_visit),
    visits: finite(attributes.attempt_visits),
    attempts: finite(attributes.attempts) ?? 0,
    successes: finite(attributes.successes) ?? 0,
    checkouts: finite(attributes.checkouts),
    rate: finite(attributes.rate),
    // The JDC Challenge: the part being played, and the points of its three parts.
    part: finite(attributes.part),
    parts: Array.isArray(attributes.parts) ? attributes.parts.filter(Number.isInteger) : [],
    best: finite(attributes.best),
    thrown: gameVisit(attributes),
    completed: Array.isArray(attributes.results) ? attributes.results[0]?.completed === true : false,
  };
}

// Beds to aim at in a training game: the route of a checkout, every bed of a
// number and the whole bull for 25, or the double of the doubles.
export function drillBeds(drill) {
  if (!drill || drill.finished) return [];
  if (CHECKOUT_DRILLS.includes(drill.kind)) return hitBeds(drill.route[0] ?? drill.setup?.route[0] ?? "");
  const target = drill.target ?? "";
  return /^\d+$/.test(target) ? targetBeds(target) : hitBeds(target);
}

export const CRICKET_NUMBERS = [20, 19, 18, 17, 16, 15, 25];
const CRICKET_GAMES = ["cricket", "cut_throat", "tactics", "wild_mouse", "random_cricket", "hidden_cricket"];
// What Wild Mouse closes besides the numbers, in the order of its rows.
export const WILD_TARGETS = ["doubles", "triples", "bed"];
// No mark, one, two, and a closed number, as on a Cricket chalkboard.
export const CRICKET_MARKS = ["", "/", "X", "Ⓧ"];

// The Cricket leg of the remaining-score sensor, which has no state then.
export function cricketView(state) {
  const attributes = state?.attributes || {};
  if (!state || state.state === "unavailable" || !CRICKET_GAMES.includes(attributes.game)) return null;
  // Tactics adds the numbers 14 to 10, Wild Mouse doubles, triples and three in a bed;
  // Random and Hidden Cricket draw theirs, and Hidden Cricket has null for a number
  // that does not show yet.
  const hidden = attributes.game === "hidden_cricket";
  const number = (value) => Number.isInteger(value) || (hidden && value === null);
  const numbers =
    Array.isArray(attributes.numbers) && attributes.numbers.length && attributes.numbers.every(number)
      ? attributes.numbers
      : CRICKET_NUMBERS;
  const wild = attributes.game === "wild_mouse";
  const targets =
    wild && Array.isArray(attributes.targets) ? attributes.targets.filter((key) => WILD_TARGETS.includes(key)) : [];
  const slots = numbers.length + targets.length;
  const scores = (Array.isArray(attributes.scores) ? attributes.scores : [])
    .filter(
      (score) => score && Number.isInteger(score.player) && Array.isArray(score.marks) && score.marks.length === slots
    )
    .map((score) => ({
      player: score.player,
      name: named(score.name),
      marks: score.marks.map((mark) => (Number.isInteger(mark) ? Math.min(Math.max(mark, 0), 3) : 0)),
      points: finite(score.points) ?? 0,
      team: teamOf(score),
      ...botOf(score),
      legs: finite(score.legs) ?? 0,
      sets: finite(score.sets) ?? 0,
      mpr: finite(score.mpr),
    }));
  // Wild Mouse aims at any double or triple, too.
  const aim = (target) => hitBeds(target).length || (wild && ["D", "T"].includes(target));
  return {
    kind: attributes.game,
    numbers,
    targets,
    // The row to aim at, as a triple can also count for triples in Wild Mouse.
    targetRow: wild && typeof attributes.target_row === "string" ? attributes.target_row : null,
    // What every dart of the visit counted for, null for nothing.
    counted: Array.isArray(attributes.counted) ? attributes.counted : [],
    bed: wild && attributes.bed === true,
    teams: teamsView(attributes.teams),
    target: typeof attributes.target === "string" && aim(attributes.target) ? attributes.target : null,
    won: attributes.won === true,
    result: resultView(attributes.result),
    darts: finite(attributes.darts) ?? 0,
    points: finite(attributes.points) ?? 0,
    mpr: finite(attributes.mpr),
    player: finite(attributes.player) ?? 1,
    name: named(attributes.name),
    winner: finite(attributes.winner),
    draw: attributes.draw === true,
    legsToWin: finite(attributes.legs_to_win) ?? 1,
    setsToWin: finite(attributes.sets_to_win) ?? 1,
    visit: gameVisit(attributes),
    scores,
  };
}

// The darts on the board that counted nothing in a Cricket game: on a number nobody
// needs any more, or none of the game. The game's darts are the last ones of the visit.
export function deadDarts(view, darts) {
  if (view?.mode !== "cricket") return darts.map(() => false);
  const { counted, visit } = view.cricket;
  const offset = darts.length - counted.length;
  const known = counted.length === visit.length;
  return darts.map((_, index) => known && index >= offset && counted[index - offset] === null);
}

// Beds to aim at in Cricket: the treble of the next open number, or the whole
// bull, whose beds both mark; in Wild Mouse also every double or triple.
export function cricketBeds(cricket) {
  if (!cricket || cricket.won || over(cricket) || !cricket.target) return [];
  return ["BULL", "D", "T"].includes(cricket.target)
    ? targetBeds(cricket.target === "BULL" ? "25" : cricket.target)
    : hitBeds(cricket.target);
}

const PARTY_GAMES = [
  "shanghai",
  "halve_it",
  "killer",
  "golf",
  "baseball",
  "count_up",
  "bermuda",
  "round_the_world",
  "gotcha",
];
// Round the World: the numbers 1 to 20, then the bull.
export const WORLD_TARGETS = 21;
// Party games with a scorecard of every round.
export const SCORECARD_GAMES = ["golf", "baseball"];
export const BOARD_NUMBERS = Array.from({ length: 20 }, (_, index) => index + 1);

// The title of a party game, or of a training game that several players play as one.
export const partyTitle = (t, kind) => t(`${DRILLS.includes(kind) ? "drill" : "party"}_${kind}`);

// A party game of the remaining-score sensor, which has no state then, or a training game of
// several players, which the integration tells in the same way.
export function partyView(state) {
  const attributes = state?.attributes || {};
  const known = PARTY_GAMES.includes(attributes.game) || DRILLS.includes(attributes.game);
  if (!state || state.state === "unavailable" || !known) return null;
  const route = typeof attributes.checkout === "string" ? attributes.checkout.split(/\s+/) : [];
  const scores = (Array.isArray(attributes.scores) ? attributes.scores : [])
    .filter((score) => score && Number.isInteger(score.player))
    .map((score) => ({
      player: score.player,
      name: named(score.name),
      points: finite(score.points) ?? 0,
      legs: finite(score.legs) ?? 0,
      sets: finite(score.sets) ?? 0,
      number: Number.isInteger(score.number) ? score.number : null,
      lives: Number.isInteger(score.lives) ? score.lives : null,
      killer: score.killer === true,
      scorecard: Array.isArray(score.scorecard) ? score.scorecard.filter(Number.isInteger) : [],
      // Round the World: the targets done; Gotcha: the points left to the target score.
      progress: Number.isInteger(score.progress) ? score.progress : null,
      left: Number.isInteger(score.left) ? score.left : null,
      // What the player aims at next, where everybody is at a target of their own.
      target: typeof score.target === "string" && score.target ? score.target : null,
      // A training game: whether the player has played it to its end.
      finished: score.finished === true,
    }));
  return {
    kind: attributes.game,
    // How Gotcha has to be finished, and whether a visit without a hit halves the points, as
    // in Halve-It always and in Bermuda unless it is played without.
    outMode: attributes.game === "gotcha" ? outModeOf(attributes) : null,
    halves: attributes.halve_on_miss === true,
    round: finite(attributes.round),
    rounds: finite(attributes.rounds),
    // The players of extra rounds after a tie.
    playoff: Array.isArray(attributes.playoff) ? attributes.playoff.filter(Number.isInteger) : null,
    target: typeof attributes.target === "string" && attributes.target ? attributes.target : null,
    phase: attributes.phase === "choose" ? "choose" : "play",
    needsPlayers: finite(attributes.needs_players),
    points: finite(attributes.points) ?? 0,
    // What the visit so far scored, and a Gotcha visit that went too far.
    scored: finite(attributes.scored),
    bust: attributes.bust === true,
    won: attributes.won === true,
    result: resultView(attributes.result),
    // The leg before ended in a tie.
    tied: tiedView(attributes.moments),
    darts: finite(attributes.darts) ?? 0,
    player: finite(attributes.player) ?? 1,
    name: named(attributes.name),
    winner: finite(attributes.winner),
    legsToWin: finite(attributes.legs_to_win) ?? 1,
    setsToWin: finite(attributes.sets_to_win) ?? 1,
    visit: gameVisit(attributes),
    scores,
    // While Killer's numbers are chosen: the number of the dart on the board, when somebody
    // else has it and it picks nothing.
    taken: takenNumber(attributes, scores),
    // How many targets everybody has, and what is left of a finish in the checkout games,
    // which is the state of the sensor.
    targets: finite(attributes.targets) ?? WORLD_TARGETS,
    remaining: finite(Number.parseInt(state.state, 10)),
    route: route.filter((bed) => hitBeds(bed).length),
    setup: setupView(attributes.setup),
    checkedOut: attributes.checked_out === true,
  };
}

function takenNumber({ phase, visit, player }, scores) {
  if (phase !== "choose" || !Array.isArray(visit)) return null;
  const number = Number(/\d+$/.exec(String(visit[0] ?? ""))?.[0]);
  return scores.some((score) => score.player !== player && score.number === number) ? number : null;
}

// The bull-off before a match, while it runs: the bed and distance of every
// dart so far, and whether a tie throws again.
export function bullOffView(state) {
  const bullOff = state?.attributes?.bull_off;
  if (!state || state.state === "unavailable" || !bullOff || typeof bullOff !== "object") return null;
  return {
    player: Number.isInteger(bullOff.player) ? bullOff.player : 1,
    name: named(bullOff.name),
    rethrow: bullOff.rethrow === true,
    byDistance: bullOff.by_distance === true,
    throws: (Array.isArray(bullOff.throws) ? bullOff.throws : [])
      .filter((item) => item && Number.isInteger(item.player))
      .map((item) => ({
        player: item.player,
        name: named(item.name),
        ...botOf(item),
        hit: named(item.hit),
        distance: finite(item.distance),
      })),
  };
}

// The bullseye beats the outer bull, which beats every other bed.
const BULL_RANKS = { BULL: 2, 25: 1 };

// The players whose dart no other beats so far, as the integration decides:
// the better bull bed first; outside the bull, or by distance if the players
// want, the closer dart. Darts the board did not measure stay tied.
export function bullOffLeaders(bullOff) {
  const thrown = bullOff.throws.filter((item) => item.hit);
  const rank = (item) => BULL_RANKS[item.hit] ?? 0;
  const best = Math.max(0, ...thrown.map(rank));
  const leaders = thrown.filter((item) => rank(item) === best);
  const measured = leaders.every((item) => item.distance !== null);
  if (leaders.length < 2 || (best && !bullOff.byDistance) || !measured) return leaders.map((item) => item.player);
  const nearest = Math.min(...leaders.map((item) => item.distance));
  return leaders.filter((item) => item.distance === nearest).map((item) => item.player);
}

// Beds of a target: a number, any double (with the bull) or treble, the
// whole bull, which games name 25, or the bullseye alone, 50 in Bermuda.
export function targetBeds(target) {
  if (!target) return [];
  if (target === "BULL" || target === "25") return [...hitBeds("BULL"), ...hitBeds("25")];
  if (target === "50") return hitBeds("BULL");
  if (target === "D") return [...BOARD_NUMBERS.flatMap((n) => hitBeds(`D${n}`)), ...hitBeds("BULL")];
  if (target === "T") return BOARD_NUMBERS.flatMap((n) => hitBeds(`T${n}`));
  return ["S", "T", "D"].flatMap((bed) => hitBeds(`${bed}${target}`));
}

// Whether the player at the board checks out a score, not in the visits at the bull after a tie.
export const checksOut = (party) => CHECKOUT_DRILLS.includes(party.kind) && !party.playoff;

// Beds to aim at in a party game: a number, any double or treble, the bull, or
// the doubles a killer hunts.
export function partyBeds(party) {
  if (!party || party.won || party.winner !== null || party.needsPlayers) return [];
  if (checksOut(party)) return party.checkedOut ? [] : hitBeds(party.route[0] ?? party.setup?.route[0] ?? "");
  if (party.kind === "killer") {
    if (party.phase === "choose") return [];
    if (party.target) return hitBeds(party.target);
    return party.scores
      .filter((score) => score.player !== party.player && score.lives > 0 && score.number)
      .flatMap((score) => hitBeds(`D${score.number}`));
  }
  return targetBeds(party.target);
}

// How a target reads: "Any double" for D, "Bull (25/50)" for the bull where
// both beds count, "Bullseye (50)" where only the bullseye does, "Bull" for the
// bullseye, D7 for D7.
export function targetText(ui, target) {
  if (target === "D") return ui.t("any_double");
  if (target === "T") return ui.t("any_treble");
  if (target === "25") return ui.t("bull_target");
  if (target === "50") return ui.t("bullseye_target");
  return ui.label(target);
}

export const hearts = (lives) => (lives > 0 ? "♥".repeat(lives) : "✕");

// Training plans --------------------------------------------------------------

// The training plan being played, as the practice sensor keeps it.
export function planView(state) {
  const plan = state?.attributes?.plan;
  if (!plan || !DRILLS.includes(plan.drill)) return null;
  return {
    key: String(plan.plan),
    name: String(plan.name),
    step: finite(plan.step) ?? 1,
    steps: finite(plan.steps) ?? 1,
    drill: plan.drill,
    darts: finite(plan.darts) ?? 0,
    visits: finite(plan.visits) ?? 0,
    dartsLimit: finite(plan.darts_limit),
    roundsLimit: finite(plan.rounds_limit),
  };
}

// The plans that the idle screen can offer, the first choice first: the training for the
// weakest skill of whoever practised alone last, where one is behind the others, and the
// plan of the day.
export function planOffers(state) {
  const { weak_spot: weak, plan_of_the_day: day } = state?.attributes ?? {};
  const offer = ({ plan, name, drills, done }) => ({
    key: plan,
    name: String(name),
    drills: (Array.isArray(drills) ? drills : []).filter((drill) => DRILLS.includes(drill)),
    done: done === true,
  });
  return [
    ...(named(weak?.plan) && SKILLS.includes(weak.skill)
      ? [
          {
            ...offer(weak),
            player: named(weak.player) ? weak.player : "",
            skill: weak.skill,
            level: finite(weak.level),
            best: finite(weak.best),
          },
        ]
      : []),
    ...(named(day?.plan) ? [offer(day)] : []),
  ];
}

// The game being played -------------------------------------------------------

// What the board shows: a training game, a bull-off, Cricket, a party game, X01, or none. With a
// game, also the number of its match, which tells one from the next, and whether no dart of it
// has been thrown yet. Every field, with what it means, is in tests/frontend/game-view.mjs.
export function gameView(stateOf) {
  const view = gameOnBoard(stateOf);
  if (view.mode === "idle") return view;
  const { match, fresh } = stateOf("practice")?.attributes ?? {};
  return { ...view, match: finite(match), fresh: fresh === true };
}

function gameOnBoard(stateOf) {
  const drill = drillView(stateOf("drill"));
  if (drill) {
    const plan = planView(stateOf("practice"));
    return plan ? { mode: "drill", drill, plan } : { mode: "drill", drill };
  }
  const bullOff = bullOffView(stateOf("practice"));
  if (bullOff) return { mode: "bulloff", bullOff };
  const cricket = cricketView(stateOf("practice"));
  if (cricket) return { mode: "cricket", cricket };
  const party = partyView(stateOf("practice"));
  if (party) return { mode: "party", party };
  const practice = practiceView(stateOf("practice"));
  if (practice) return { mode: "x01", practice };
  return { mode: "idle" };
}

// Beds to aim at next, outlined on the live board.
export function aimBeds(view) {
  const { mode, practice } = view;
  if (mode === "drill") return drillBeds(view.drill);
  if (mode === "bulloff") return targetBeds("25");
  if (mode === "cricket") return cricketBeds(view.cricket);
  if (mode === "party") return partyBeds(view.party);
  if (mode !== "x01" || over(practice)) return [];
  // Before double in, every double opens the leg.
  if (!practice.opened) return targetBeds("D");
  // Without a checkout, the setup's first dart.
  return practice.won ? [] : hitBeds(practice.route[0] ?? practice.setup?.route[0] ?? "");
}

// Players and names -----------------------------------------------------------

// Whether the match is over: it has a winner, or ended in a draw.
export const over = (game) => game.winner !== null || game.draw === true;

// The score of the player at the board, with the name and whether it is the bot.
export const upScore = (game) =>
  game.scores?.find((score) => score.player === game.player) ?? { player: game.player, name: game.name };

// Players without a name are numbered in a match; alone, nobody needs a name.
// The bot is the bot.
export const playerName = (ui, score, match) =>
  score.bot ? ui.t("bot") : score.name || (match ? `${ui.t("score_player")} ${score.player}` : "");

// The Cricket game as players call it: Cricket, Cut-Throat Cricket, Tactics.
export const cricketTitle = (t, kind) => t(kind === "cricket" ? "cricket" : `cricket_${kind}`);

// A game as players call it: 501, Cricket, Killer, Bob's 27. Games the card does
// not know yet read as Home Assistant names the option, if it is asked.
export function gameName(t, game, fallback) {
  if (Number.isInteger(game)) return String(game);
  if (CRICKET_GAMES.includes(game)) return cricketTitle(t, game);
  if (PARTY_GAMES.includes(game)) return t(`party_${game}`);
  if (DRILLS.includes(game)) return t(`drill_${game}`);
  return (fallback && fallback(game)) || String(game ?? "");
}

// Every game of the practice select this card knows, for the editor before a board is seen.
export const KNOWN_GAMES = ["101", "301", "501", "701", "901", "1001", ...CRICKET_GAMES, ...PARTY_GAMES, ...DRILLS];

export function gameGroup(game) {
  if (/^\d+$/.test(game)) return "x01";
  if (game.startsWith("cricket") || CRICKET_GAMES.includes(game)) return "cricket";
  if (PARTY_GAMES.includes(game)) return "party";
  return DRILLS.includes(game) ? "training" : "more";
}

// Whether a game is on --------------------------------------------------------

// Whether a game is on: none without a game, over once a match or a training game is decided.
export function gameState(view) {
  if (view.mode === "idle") return "none";
  if (view.mode === "drill") return view.drill.finished ? "over" : "running";
  if (view.mode === "bulloff") return "running";
  const game = view.practice ?? view.cricket ?? view.party;
  return over(game) ? "over" : "running";
}
