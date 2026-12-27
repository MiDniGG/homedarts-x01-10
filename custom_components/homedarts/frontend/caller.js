/*
 * The caller: what it says after a dart, a visit and a leg, in words or in the sounds of a voice
 * pack, and the celebration of the big moments. How it speaks is in caller-voice.js.
 */

import { containerUnits } from "./older-browsers.js";
import { fill } from "./texts.js";
import { GOLD, VISIT_COLORS } from "./board.js";
import { dartKey, keyScore, visitThrows } from "./entities.js";
import { hitBeds, newestVisit } from "./training.js";
import { CHECKOUT_DRILLS, checksOut, cricketMarks, DRILLS, greatOf, guestPlace, playerName, targetBeds, upScore } from "./games.js";

// What the caller says --------------------------------------------------------

// What a finished visit counted: the X01 score, Cricket marks or party points.
// Null where nothing fits: busts and game shots have calls of their own, Killer
// and the training games count no points, and a visit joined halfway is unknown.
export function visitCount(view, keys, start) {
  const points = (list) => list.reduce((sum, key) => sum + keyScore(key), 0);
  if (view.mode === "idle") return { kind: "score", score: points(keys) };
  if (view.mode === "x01") {
    const { practice } = view;
    if (practice.bust || practice.won || start === null) return null;
    // Darts before the opening double score nothing, so the remaining score tells.
    return { kind: "score", score: start - practice.remaining };
  }
  // The marks that closed a number or scored, which the integration counts: three darts on numbers
  // that nobody needs any more are none.
  if (view.mode === "cricket") return view.cricket.won || !view.worth ? null : { kind: "marks", marks: view.worth.value };
  // Killer counts lives, and in Golf the last dart counts, whenever the darts are pulled.
  const { party } = view;
  if (view.mode !== "party" || party.won || ["killer", "golf", ...DRILLS].includes(party.kind)) return null;
  if (party.kind === "count_up") return { kind: "score", score: points(keys) };
  // Round the World moves on with every hit and Gotcha may bust: the integration counts.
  if (["round_the_world", "gotcha"].includes(party.kind)) {
    return party.bust || party.scored === null ? null : { kind: "score", score: party.scored };
  }
  if (party.kind === "baseball") {
    const inning = [Number(party.target)];
    return { kind: "runs", runs: keys.reduce((sum, key) => sum + cricketMarks(key, inning), 0) };
  }
  const aim = new Set(targetBeds(party.target));
  return { kind: "score", score: points(keys.filter((key) => hitBeds(key).some((bed) => aim.has(bed)))) };
}

// What the integration tells of the games, in `moments` of the remaining-score sensor: every dart,
// visit and leg as a fact with a number that grows, the visit at the board and the highest number
// so far. Undefined in states without it, as those of the demo.
function toldState(state, previous) {
  const { moments, visit_id: visit } = state?.attributes ?? {};
  if (!Array.isArray(moments)) return undefined;
  const facts = moments.filter((fact) => Number.isInteger(fact?.id));
  return { visit, facts, last: Math.max(previous?.told?.last ?? 0, ...facts.map((fact) => fact.id)) };
}

// What happened in the game since the state before, each fact once: also a visit that began and
// ended in one step, as one entered as its score does, or darts that came with the takeout of
// those before. What came back with an undo is no news. Null where the two states have to tell:
// between games, and without the facts.
export function newsOf(previous, current) {
  if (current.mode === "idle" || !current.told) return null;
  const seen = previous.told?.last ?? current.told.last;
  return current.told.facts.filter((fact) => fact.id > seen);
}

// The same for the show of the scoreboard, and between games, where nobody tells it, a visit
// of three darts by its points.
export function factsOf(previous, current) {
  if (!previous) return [];
  const news = newsOf(previous, current);
  if (news || current.mode !== "idle") return news ?? [];
  return newCounts(previous, current, null).map(({ score }) => ({
    id: `between games ${current.booked}`,
    type: "visit",
    seat: null,
    beds: current.visit.split(" "),
    points: score,
    scored: score,
    bust: false,
    worth: { value: score, unit: "points" },
  }));
}

// Whether what still shows of an earlier moment is in the way, or no longer true: a dart
// landed, one was corrected, or a visit was taken back. A visit entered as its score has no
// darts of its own.
export function clearsMoments(previous, current) {
  if (!previous) return true;
  const news = newsOf(previous, current);
  if (!news) return current.visit !== previous.visit && current.darts > 0;
  const thrown = (fact) => fact.corrected === true || fact.type === "dart" || (fact.type === "visit" && fact.beds.includes(null));
  // The third dart of a visit that is taken back leaves the first two where they are. A saying that
  // nobody wants to hear is taken back as well, and shows nowhere.
  const { visit, facts } = previous.told ?? { facts: [] };
  const shown = facts.filter(({ type }) => type !== "saying");
  const gone = shown.some((fact) => fact.visit === current.told.visit && !current.told.facts.some(({ id }) => id === fact.id));
  return current.told.visit < visit || gone || news.some(thrown);
}

// What a visit counted that is not on the board any more: as visitCount, from its fact.
function toldCount({ marks, scored }, { kind }) {
  if (marks !== null) return { kind: "marks", marks };
  if (scored === null || kind === "golf") return null;
  if (kind === "baseball") return { kind: "runs", runs: scored };
  // A visit that halves the score has scored nothing.
  return { kind: "score", score: Math.max(0, scored) };
}

// What the visits counted that filled their three darts since the state before. A bust and a game
// shot have calls of their own.
function newCounts(previous, current, news) {
  if (!news) {
    const finished = current.darts === 3 && (previous.darts !== 3 || previous.visit !== current.visit);
    return finished && current.count ? [current.count] : [];
  }
  const shots = news.filter((fact) => fact.type === "leg_won" && fact.how !== "rounds").map((fact) => fact.visit);
  return news
    .filter((fact) => fact.type === "visit" && fact.beds.length === 3 && !fact.bust && !shots.includes(fact.visit))
    .map((fact) => (fact.visit === current.told.visit ? current.count : toldCount(fact, current)))
    .filter(Boolean);
}

// Who a call is for: the name as it is said, which for the bot is its first name alone, and
// whether it is the bot, whom nobody asks for a sound of its own.
const whoIs = (score) => ({ name: score?.botName ?? score?.name ?? null, ...(score?.bot ? { bot: true } : {}), ...guestPlace(score ?? {}) });

// What the caller listens to: the darts a game counted, or the visit on the board between games.
// `practice` is the state of the remaining-score sensor, for what the integration tells.
export function callerState(visit, view, previous = null, practice = undefined) {
  const current = view ?? { mode: "idle" };
  const game = current.practice ?? current.cricket ?? current.party ?? null;
  const winner = game?.scores?.find((score) => score.player === game.winner);
  // Darts after a bust or a game shot are not among the darts of the game. Between games
  // and in the bull-off, the darts are those on the board.
  const idle = ["idle", "bulloff"].includes(current.mode) ? visitThrows(visit).map(dartKey) : [];
  const keys = game ? game.visit : (current.drill?.thrown ?? idle);
  // A checkout training has a remaining score, too.
  const remaining = current.practice?.remaining ?? current.drill?.remaining ?? current.party?.remaining ?? null;
  const player = game?.player ?? null;
  const up = game ? upScore(game) : null;
  // The remaining score before the visit, which the visit's score is counted from: in
  // X01 as the integration says, so a state the card missed, such as the takeout between
  // two visits of a player alone, never adds the visit before to this one.
  const start =
    current.practice?.visitFrom ??
    (!keys.length
      ? remaining
      : previous?.mode === current.mode && previous?.player === player
        ? previous.start
        : null);
  // What a training or a party game aims at next; the checkout training has its route instead.
  const { drill, party } = current;
  const aims = drill
    ? !drill.finished && !CHECKOUT_DRILLS.includes(drill.kind) && drill.target
    : party && !party.won && party.winner === null && !party.needsPlayers && !checksOut(party) && party.target;
  const target = aims || null;
  return {
    darts: keys.length,
    visit: keys.join(" "),
    count: visitCount(current, keys, start),
    mode: current.mode,
    // The numbers of Random and Hidden Cricket, which they draw for every leg.
    kind: game?.kind ?? null,
    numbers: current.cricket?.numbers ?? [],
    // A leg nobody has marked yet: one that has just begun.
    fresh: (current.cricket?.scores ?? []).every((score) => score.marks.every((mark) => mark === 0)),
    player,
    name: up?.botName ?? game?.name ?? null,
    bot: up?.bot === true,
    ...guestPlace(up ?? {}),
    players: game?.scores?.length ?? 0,
    remaining,
    start,
    route: current.practice?.route ?? current.drill?.route ?? current.party?.route ?? [],
    setup: (current.practice ?? current.drill ?? current.party)?.setup?.leave ?? null,
    target,
    // What the player has aimed at so far. The last dart of a visit can move the target on, which
    // is for the visit after it.
    aimed: keys.length > 2 && previous ? previous.aimed : target,
    // A bust of a checkout training ends the visit but is no call of its own.
    bust: game?.bust === true && !(party && checksOut(party)),
    // A visit that counts nothing more: a bust, in a game or a checkout training, which calls
    // no bust of its own.
    voided: game?.bust === true || current.drill?.bust === true,
    // When the board booked its last visit: a visit that came after it is another one, also
    // where the card missed the takeout in between.
    booked: newestVisit(visit) ?? null,
    won: game?.won === true,
    winner: game?.winner ?? null,
    draw: game?.draw === true,
    // Who won the match, and the leg that the round limit decided last, by when it ended.
    winnerIs: whoIs(winner),
    limit: current.practice?.limit?.ended ?? null,
    limitIs: whoIs(current.practice?.limit),
    // The number of the match, and what the next dart can win in it.
    match: practice?.attributes?.match ?? null,
    stakes: practice?.attributes?.stakes ?? null,
    // How tense it is, from 0 to 4, how much of the leg is played, and whether it can end the match.
    tension: practice?.attributes?.tension ?? null,
    progress: practice?.attributes?.leg_progress ?? 0,
    closes: closesMatch(game),
    ...frameState(practice?.attributes ?? {}, game, previous),
    told: toldState(practice, previous),
  };
}

// Whether somebody wins the match with this leg.
function closesMatch(game) {
  const { scores = [], legsToWin, setsToWin } = game ?? {};
  return scores.length > 1 && scores.some(({ legs, sets }) => legs + 1 >= legsToWin && sets + 1 >= setsToWin);
}

// What the frame of a match goes by: the match that began last, also while the board is away,
// whether it has seen no dart, its leg and the one before, who throws first, and the seats with
// their legs.
function frameState(attributes, game, previous) {
  return {
    begun: attributes.match ?? previous?.begun ?? null,
    untouched: attributes.fresh === true,
    leg: attributes.leg ?? null,
    lastLeg: attributes.last_leg?.leg ?? null,
    starter: attributes.starter ?? null,
    legsToWin: game?.legsToWin ?? 1,
    setsToWin: game?.setsToWin ?? 1,
    teams: game?.teams?.length > 0,
    seats: (game?.scores ?? []).map((score) => ({ player: score.player, legs: score.legs, ...whoIs(score) })),
  };
}

// How the caller may call every dart: by its points or by its bed. Off calls none.
export const DART_CALLS = ["off", "score", "bed"];
export const dartCalls = (options) => (DART_CALLS.slice(1).includes(options.call_darts) ? options.call_darts : null);

// The darts of the visit the caller has not called yet: those after the darts it knew of
// this visit, a corrected dart included, or every dart of another player's visit. The darts
// on the board when a game starts or ends were thrown before, so they are not called again.
// Fewer darts after the board booked a visit are those of the next one, where the card
// missed the takeout of a player alone in a game without a score to count from.
function newDarts(previous, current) {
  if (previous.mode !== current.mode) return [];
  const darts = (state) => (state.visit ? state.visit.split(" ") : []);
  const next = current.booked !== previous.booked && current.darts < previous.darts;
  const same = previous.player === current.player && previous.start === current.start && !next;
  const known = same ? darts(previous) : [];
  const thrown = darts(current);
  const first = thrown.findIndex((key, index) => key !== known[index]);
  return first < 0 ? [] : thrown.slice(first);
}

// The call of a leg that somebody won, or of the match with it, which says the leg as well. With
// the frame of the match, a leg of several has its number, or it is the set, and always a name:
// `seen` is one that everybody saw at the board, which a voice may leave out.
function legCall(leg, news, previous, current, framed) {
  const same = (type) => news.find((fact) => fact.type === type && fact.visit === leg.visit);
  if (same("match_drawn")) return { kind: "draw" };
  const { name, ...bot } = whoIs(current.seats.find(({ player }) => player === leg.seat));
  const rounds = leg.how === "rounds";
  const limit = rounds && current.mode === "x01";
  if (same("match_won")) return { kind: limit ? "limit_match" : "match", name, ...bot };
  if (limit) return { kind: "limit_leg", name, ...bot };
  // Everybody saw who threw a game shot. A leg that goes to somebody else, or that its last round
  // decides, needs the name.
  const seen = !rounds && same("visit")?.seat === leg.seat;
  const several = current.legsToWin > 1 || current.setsToWin > 1;
  if (!framed || !several) return { kind: "leg", ...(seen ? {} : { name }), ...bot };
  // The last round decides a leg with the takeout, which begins the next one.
  const ended = current.lastLeg !== null && current.lastLeg !== previous.lastLeg;
  const number = current.setsToWin > 1 ? null : ended ? current.lastLeg : current.leg;
  return {
    kind: "leg",
    ...(leg.decides === "set" ? { set: true } : number === null ? {} : { number }),
    ...(name && current.players > 1 ? { name, ...(seen ? { seen } : {}) } : {}),
    ...bot,
  };
}

// The calls of a leg, a match and a tie since the state before.
function resultCalls(previous, current, news, framed) {
  if (news) {
    return news
      .filter((fact) => ["leg_won", "leg_tied"].includes(fact.type))
      .map((fact) => (fact.type === "leg_tied" ? { kind: "tie" } : legCall(fact, news, previous, current, framed)));
  }
  if (current.winner !== null && previous.winner === null) {
    return [{ kind: current.limit ? "limit_match" : "match", ...current.winnerIs }];
  }
  if (current.draw && !previous.draw) return [{ kind: "draw" }];
  if (current.won && !previous.won && current.winner === null) return [{ kind: "leg" }];
  const limit = current.limit !== previous.limit && current.limit && current.winner === null;
  return limit ? [{ kind: "limit_leg", ...current.limitIs }] : [];
}

// The legs of two players against each other, once that is more than the last leg told.
function standingCalls({ seats, teams, setsToWin }) {
  if (seats.length !== 2 || teams || setsToWin > 1) return [];
  const [ahead, behind] = [...seats].sort((one, other) => other.legs - one.legs);
  if (ahead.legs + behind.legs < 2) return [];
  if (ahead.legs === behind.legs) return [{ kind: "standing", legs: ahead.legs, to: behind.legs }];
  return [{ kind: "standing", ...ahead, to: behind.legs }];
}

// How a match begins, also after its bull-off, and each of its legs: where it stands and who
// throws first. Alone, only the match has a beginning. One that begins with a dart needs none.
function frameCalls(previous, current) {
  const { begun, darts, leg, mode, players, seats, starter } = current;
  if (!["x01", "cricket", "party"].includes(mode) || starter === null || darts > 0) return [];
  const match = previous.mode === "bulloff" || (current.untouched && begun !== previous.begun);
  const next = !match && begun === previous.begun && previous.leg !== null && leg > previous.leg && players > 1;
  if (!match && !next) return [];
  const who = seats.find(({ player }) => player === starter) ?? { player: starter, name: null };
  return [
    ...(next ? standingCalls(current) : []),
    { kind: "game_on", player: who.player, ...whoIs(who), players, ...(match ? { match } : {}) },
  ];
}

// Whether the one dart that is left to throw is the number that is left, as the 8 of 8: said
// once, it says both.
const saysLeft = (route, remaining) => route.length === 1 && [`S${remaining}`, "25"].includes(route[0]) && keyScore(route[0]) === remaining;

// The calls between two states: the darts, a visit, a requirement and its route, a bust,
// a game shot, the beginning of a match and a leg, or the next target.
export function callerCalls(previous, current, options, news = previous && newsOf(previous, current)) {
  if (!previous) return [];
  const calls = [];
  const on = (key) => options[key] !== false;
  const score = (facts) => {
    for (const count of on("call_scores") ? newCounts(previous, current, facts) : []) {
      calls.push({ ...count });
      if (count.score === 180 && on("call_sounds")) calls.push({ kind: "fanfare" });
    }
  };
  // Every dart as it lands, for players who cannot see the board, before what it decided. Where
  // visits come together, as after a tablet slept, those before the last one are their scores.
  const by = dartCalls(options);
  const thrown = news?.filter((fact) => fact.type === "dart") ?? [];
  const last = by && thrown.length ? thrown[thrown.length - 1].visit : null;
  if (last !== null) score(news.filter((fact) => fact.visit !== last));
  const darts = news ? thrown.filter((fact) => fact.visit === last).map((fact) => fact.bed) : newDarts(previous, current);
  if (by) calls.push(...darts.map((key) => ({ kind: "dart", key, by })));
  score(last === null ? news : news.filter((fact) => fact.visit === last));
  if (on("call_results")) {
    // A training game calls no bust.
    const told = current.mode !== "drill" && news?.some((fact) => fact.type === "bust");
    if (news ? told : current.bust && !previous.bust) calls.push({ kind: "bust" });
    calls.push(...resultCalls(previous, current, news, on("call_match")));
  }
  // The numbers a leg drew follow the game shot of the leg before.
  if (on("call_scores")) calls.push(...drawnCalls(previous, current));
  if (on("call_match")) calls.push(...frameCalls(previous, current));
  const turn =
    current.player !== previous.player || current.remaining !== previous.remaining || previous.darts > 0;
  // The route exists only for a score the darts of a visit can finish; without
  // one, the caller names the score to leave.
  const next =
    ["x01", "drill", "party"].includes(current.mode) &&
    current.darts === 0 &&
    turn &&
    current.winner === null &&
    current.remaining !== null;
  const up = on("call_checkouts") && next;
  const who = {
    name: current.name,
    ...(current.bot ? { bot: true } : {}),
    ...guestPlace(current),
    player: current.player,
    players: current.players,
  };
  if (up && current.route.length) {
    calls.push({ kind: "require", ...who, remaining: current.remaining });
  } else if (up && current.setup !== null) {
    calls.push({ kind: "setup", ...who, leave: current.setup });
  }
  // The route of the checkout: whole at the start of a visit, after what the player requires.
  // Whenever a dart leaves another one for the darts left, only the bed that comes next, with
  // the score that is left: more is not said before the next dart lands. The bot needs none.
  const route = current.route.join(" ");
  const changed = current.remaining !== previous.remaining || route !== previous.route.join(" ");
  const aiming = next || (current.darts > 0 && current.darts < 3 && changed && current.winner === null);
  if (options.call_route === true && route && aiming && !current.voided && !current.bot) {
    const beds = next ? current.route : current.route.slice(0, 1);
    if (!up) calls.push({ kind: "route", route: beds, remaining: current.remaining });
    else if (!saysLeft(beds, current.remaining)) calls.push({ kind: "route", route: beds });
  }
  // The target of a training or a party game when it moves on, and for each player whose
  // turn comes, except the bot. After the last dart of a visit, nobody aims at anything.
  const aim = current.target !== previous.aimed || current.player !== previous.player;
  if (options.call_target === true && current.target !== null && aim && current.darts < 3 && !current.bot) {
    calls.push({ kind: "target", target: current.target });
  }
  return calls;
}

// A bed as a caller says it, as the integration's callers do: "Treble 20", "Double 16",
// "5" for a single, "25", "Bull" or "Miss".
function bedWords(key, t) {
  if (key === "MISS") return t("say_dart_miss");
  if (key === "BULL") return t("say_dart_bull");
  const [, ring, number] = /^([SDT])(\d+)$/.exec(key) ?? [];
  if (!ring || ring === "S") return number ?? key;
  return fill(t(ring === "D" ? "say_dart_double" : "say_dart_treble"), { number });
}

// A target as a caller says it: any double or treble, the bull where both of its beds count,
// the bullseye where only it does, a number or a bed.
function targetWords(target, t) {
  if (target === "D") return t("any_double");
  if (target === "T") return t("any_treble");
  if (target === "25") return t("say_dart_bull");
  return ["50", "BULL"].includes(target) ? t("say_bullseye") : bedWords(target, t);
}

// Random Cricket names the numbers it drew when a leg begins; Hidden Cricket a number as
// soon as a dart shows it. A game that comes back with marks on the board, as after a reload
// of the integration, is one the caller has named already.
function drawnCalls(previous, current) {
  const same = previous.kind === current.kind;
  const drawn = previous.numbers.join() !== current.numbers.join();
  if (current.kind === "random_cricket" && drawn && (same || current.fresh)) {
    return [{ kind: "numbers", numbers: current.numbers.filter((number) => number !== 25) }];
  }
  if (current.kind !== "hidden_cricket" || !same) return [];
  return current.numbers
    .filter((number, slot) => number !== null && previous.numbers[slot] === null)
    .map((number) => ({ kind: "shown", number }));
}

// Who a call is for, in words: the name, for the bot its first name without the "(Bot)" that a
// screen writes, or else the bot or the number of a player.
const said = (call, t) => call.name || playerName({ t }, call, true);

// A call as the caller says it.
export function callerText(call, t) {
  if (call.kind === "numbers") return fill(t("say_numbers"), { numbers: call.numbers.join(", ") });
  if (call.kind === "shown") return fill(t("say_shown"), { number: call.number });
  if (call.kind === "dart") {
    return call.by === "score" && call.key !== "MISS" ? String(keyScore(call.key)) : bedWords(call.key, t);
  }
  if (call.kind === "route") {
    const route = call.route.map((key) => bedWords(key, t)).join(", ");
    return call.remaining === undefined || saysLeft(call.route, call.remaining) ? route : fill(t("say_route"), { remaining: call.remaining, route });
  }
  if (call.kind === "target") return fill(t("say_target"), { target: targetWords(call.target, t) });
  if (call.kind === "score") return call.score === 0 ? t("say_no_score") : String(call.score);
  if (call.kind === "marks") {
    if (call.marks === 0) return t("say_no_score");
    return call.marks === 1 ? t("say_mark") : fill(t("say_marks"), { marks: call.marks });
  }
  if (call.kind === "runs") {
    if (call.runs === 0) return t("say_no_score");
    return call.runs === 1 ? t("say_run") : fill(t("say_runs"), { runs: call.runs });
  }
  if (call.kind === "bust") return t("say_bust");
  if (call.kind === "on") return t("caller_on");
  if (call.kind === "leg") {
    // A leg with a high number is just the leg.
    const number = t("say_ordinals").split(", ")[call.number - 1];
    const counted = number ? ["say_leg_number_name", "say_leg_number"] : ["say_leg_name", "say_leg"];
    const [named, alone] = call.set ? ["say_set_name", "say_set"] : counted;
    return fill(t(call.name ? named : alone), { name: call.name, number });
  }
  if (call.kind === "game_on") {
    return call.players > 1 ? fill(t("say_throws_first"), { name: said(call, t) }) : t("say_game_on");
  }
  if (call.kind === "standing") {
    const words = call.legs > call.to ? "say_leads" : call.legs === 1 ? "say_level_one" : "say_level";
    return fill(t(words), { name: said(call, t), legs: call.legs, to: call.to });
  }
  if (call.kind === "draw") return t("say_draw");
  if (call.kind === "tie") return t("leg_tied");
  if (["match", "limit_match", "limit_leg"].includes(call.kind)) {
    // Without a name the call ends with the match or the leg, before the punctuation of
    // the language.
    const key = { match: "say_match", limit_match: "say_limit_match", limit_leg: "say_limit_leg" }[call.kind];
    const words = call.name ? t(key) : t(key).replace(/,\s*\{name\}/, "");
    return fill(words, { name: call.name });
  }
  if (call.kind === "tournament_next") return fill(t("say_tournament_next"), { first: call.first, second: call.second });
  if (call.kind === "tournament_won") return fill(t("say_tournament_won"), { name: call.name });
  if (call.kind === "require" || call.kind === "setup") {
    // Alone, nobody needs a name; in a match, unnamed players have a number.
    const name = call.players > 1 ? said(call, t) : null;
    // Where it is tense, a name and a number say it, and in the end the number alone.
    if (call.whisper) return String(call.remaining);
    if (call.brief) return `${name}, ${call.remaining}`;
    const [say, value] =
      call.kind === "require" ? ["say_require", { remaining: call.remaining }] : ["say_setup", { leave: call.leave }];
    return name ? fill(t(say), { name, ...value }) : fill(t(`${say}_alone`), value);
  }
  return "";
}

// Two scoreboards of one board ------------------------------------------------

// What the caller of each board said last, by its device: the states of Home Assistant it
// called and the calls. Every card of a view gets the same states, so two scoreboards of one
// board work out the same calls from them: the second one says none that the first one said,
// and the page calls each of them once.
const callerSaid = new Map();

// What a call tells, without how a card words it: the cards name a dart each in their own way,
// and the route comes with the score it finishes only from a card that does not say it before.
function callKey(call) {
  const told = { ...call };
  delete told.by;
  if (told.kind === "route") delete told.remaining;
  // One card may name the number of the leg and the other one not.
  if (told.kind === "leg") return told.kind;
  return JSON.stringify(told);
}

export function unsaid(board, states, calls) {
  const last = callerSaid.get(board);
  const said = last?.states === states ? last.said : new Set();
  callerSaid.set(board, { states, said });
  const fresh = calls.filter((call) => !said.has(callKey(call)));
  for (const call of fresh) said.add(callKey(call));
  return fresh;
}

// Voice packs -----------------------------------------------------------------

//
// A voice pack is a folder of /media/homedarts/voices with recorded calls, named as darts-caller
// names the files of its packs: 180.mp3, busted.mp3, gameshot.mp3, yr_40.mp3 or a player's name.
// The caller plays the sounds of a call one after the other through the audio context its tap
// unlocked, and says in the browser's voice what the pack lacks. The settings of the caller
// record a pack, see voice-picker.js.

// The pack the card's settings name; none, empty or "browser" is the browser's voice.
export function voicePackName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  return name && name.toLowerCase() !== "browser" ? name : null;
}

// The sounds of a pack as Home Assistant lists them: key -> the addresses of its files in the
// media folder, the only ones the card loads, whether HomeDarts recorded it, and whether it
// records the names of the players for it. Null for a pack without sounds.
export function voicePack(result) {
  const sounds = new Map();
  for (const [key, files] of Object.entries(result?.sounds ?? {})) {
    const urls = Array.isArray(files) ? files.filter((url) => typeof url === "string" && url.startsWith("/media/")) : [];
    if (urls.length) sounds.set(key, urls);
  }
  return sounds.size ? { sounds, recorded: result.recorded === true, names: result.names === true, language: result.language ?? null } : null;
}

// The sounds of a bed in darts-caller's packs, the first one a pack has counting: t20, d16,
// s5 or 5, bull for the 25, bullseye, and outside for a miss.
function bedSounds(key) {
  if (key === "MISS") return ["outside"];
  if (key === "BULL") return ["bullseye"];
  if (key === "25") return ["bull"];
  const bed = key.toLowerCase();
  return key.startsWith("S") ? [bed, key.slice(1)] : [bed];
}

// The sounds of a target after bs_target_is: any double, the bull, the bullseye, a number or a
// bed. Any treble has one only in the packs that HomeDarts records.
function targetSounds(target) {
  if (target === "D") return ["bs_any_double"];
  if (target === "T") return ["bs_any_triple"];
  if (target === "50") return ["bullseye"];
  return /^\d+$/.test(target) && target !== "25" ? [target, `s${target}`] : bedSounds(target);
}

// The calls of the frame of a match, which not every pack has the sounds for. There they are left
// out: nobody asked for a second voice between the calls of the first one.
export const EXTRA_CALLS = ["game_on", "standing"];

// The calls that are one sound, with the name of a player after it where the call has one.
const NAMED_SOUNDS = {
  on: "caller_on",
  bust: "busted",
  match: "matchshot",
  limit_leg: "limit_leg",
  limit_match: "limit_match",
  draw: "draw",
  tie: "leg_tied",
};

// The file of a name is its plain lower case, not the key of a player: Weiß is weiß.
const soundName = (words) => String(words).trim().toLowerCase();

// The names of players in a call, as the keys of their sounds. Alone, nobody needs one, and a
// pack gets none for a name of the bot: it has them already, or it says "Bot".
export function callNames(call) {
  if (call.bot || call.players < 2) return [];
  return [call.name, call.first, call.second].filter(Boolean).map(soundName);
}

// A call of a pack that gets the names of the players, as long as it lacks one: without the
// name, as a word of the browser's voice in the middle of a sentence is worse than none. Null
// where the call says nothing without it: then the browser's voice says all of it.
const NEEDS_NAMES = ["tournament_next", "tournament_won"];
export function inOneVoice(call, parts) {
  if (!parts || parts.every(({ sound }) => sound)) return parts;
  return NEEDS_NAMES.includes(call.kind) ? null : parts.filter(({ sound }) => sound);
}

// The parts of a call as a pack says them: its recorded sounds, and the words of a name it has
// no sound for, whose file darts-caller names in lower case. Null when the pack cannot say the
// call, which the browser's voice then says whole. What a player requires is one sound, yr_40,
// or you_require and the score, c_40 or 40. A dart is the sound of its bed or of its points,
// a route the sounds of its beds, and a target bs_target_is and the target. For the calls
// after them, darts-caller has no files: only the packs that HomeDarts records have them.
export function callerSounds(call, has, t) {
  const sound = (key) => (has(key) ? { sound: key } : null);
  const one = (key) => (has(key) ? [{ sound: key }] : null);
  // A name; the bot without a sound for its own is "Bot", where the pack says that.
  const name = (words) => sound(soundName(words)) ?? (call.bot && sound("bot")) ?? { text: words };
  // Who won, after the call that says so: the bot only by its own name, as "Game shot, and the match" is enough.
  const winner = () => (call.name && (!call.bot || has(soundName(call.name))) ? [name(call.name)] : []);
  // The player a call is for: unnamed players are sounds of their own.
  const player = () => (!call.name && !call.bot && sound(`player_${call.place ?? call.player}`)) || name(said(call, t));
  // The sound of a call and the name after it.
  const called = (key) => {
    const words = one(key);
    return words && [...words, ...winner()];
  };
  // Every part the first of its sounds that the pack has; without one for each part, none.
  const parts = (choices) => {
    const found = choices.map((keys) => keys.find(has));
    return found.every(Boolean) ? found.map((key) => ({ sound: key })) : null;
  };
  if (call.kind === "dart") {
    return parts([call.by === "score" && call.key !== "MISS" ? [String(keyScore(call.key))] : bedSounds(call.key)]);
  }
  if (call.kind === "route") {
    const score = call.remaining === undefined ? [] : [[`c_${call.remaining}`, String(call.remaining)]];
    return parts(saysLeft(call.route, call.remaining) ? score : [...score, ...call.route.map(bedSounds)]);
  }
  if (call.kind === "target") return parts([["bs_target_is"], targetSounds(call.target)]);
  if (call.kind === "score") return one(String(call.score));
  if (call.kind === "leg") {
    // "Game shot, and the second leg" is one sound or two; without its number, the leg is a leg.
    const leg = call.set ? one("gameshot_set") : (one(`gameshot_l${call.number}_n`) ?? parts([["gameshot"], [`leg_${call.number}`]]));
    const words = leg ?? one("gameshot");
    return words && [...words, ...winner().filter((who) => !call.seen || who.sound)];
  }
  if (call.kind === "game_on") {
    const on = one(call.match && has("matchon") ? "matchon" : "gameon") ?? [];
    const who = call.players > 1 ? player() : {};
    const first = who.sound ? [who, ...(one("first_to_throw") ?? [])] : [];
    // A name alone says nothing.
    return on.length || first.length > 1 ? [...first, ...on] : null;
  }
  if (call.kind === "standing") {
    if (call.legs === call.to) return one(`legs_level_${call.legs}`);
    // The sound 0 is "No score".
    const score = parts([["leg_leads"], [String(call.legs)], ["leg_to"], [call.to === 0 ? "leg_zero" : String(call.to)]]);
    const who = player();
    return score && who.sound ? [who, ...score] : null;
  }
  if (call.kind in NAMED_SOUNDS) return called(NAMED_SOUNDS[call.kind]);
  // What a visit of Cricket or Baseball counted.
  const count = call.marks ?? call.runs;
  if (count !== undefined) return one(count === 0 ? "0" : `${call.kind}_${count}`);
  if (call.kind === "shown") return one(`shown_${call.number}`);
  if (call.kind === "numbers") {
    return parts([["numbers"], ...call.numbers.map((number) => [`s${number}`, String(number)]), ["and_the_bull"]]);
  }
  if (call.kind === "tournament_next") {
    const between = parts([["next_match"], ["against"]]);
    return between && [between[0], name(call.first), between[1], name(call.second)];
  }
  if (call.kind === "tournament_won") return has("wins_tournament") ? [name(call.name), sound("wins_tournament")] : null;
  // What is left is a score that a player requires or leaves.
  const requires = call.kind === "require";
  const left = requires ? call.remaining : call.leave;
  const score = sound(`c_${left}`) ?? sound(String(left));
  const lead = requires ? "you_require" : "leave_yourself";
  if (score && call.whisper) return [score];
  if (score && call.brief) return [player(), score];
  const words = (requires && one(`yr_${left}`)) || (has(lead) && score ? [{ sound: lead }, score] : null);
  // Alone, nobody needs a name; in a match, unnamed players have a number.
  return words && call.players > 1 ? [player(), ...words] : words;
}

// The files that the calls of a card may need in this game, a list for each sound and the
// likeliest first: the names of the players, what ends a leg and begins the next one, the beds
// where the card says them, what a visit counts, and what a player requires.
export function soundsAhead({ sounds }, { mode, seats }, options) {
  const numbers = (from, to, before = "", after = "") =>
    Array.from({ length: to - from + 1 }, (_, index) => `${before}${from + index}${after}`);
  const beds = [
    ...["s", "d", "t"].flatMap((ring) => numbers(1, 20, ring)),
    ...["bull", "bullseye", "outside", "bs_target_is", "bs_any_double", "bs_any_triple"],
  ];
  const aims = dartCalls(options) || options.call_route === true || options.call_target === true;
  const counts = mode === "cricket" ? ["0", ...numbers(1, 9, "marks_")] : [...numbers(20, 100), "140", "180", ...numbers(0, 19), ...numbers(101, 180)];
  const requires = ["x01", "drill"].includes(mode) ? [...numbers(2, 170, "yr_"), ...numbers(2, 170, "c_")] : [];
  const keys = [
    ...seats.flatMap(({ name }) => (name ? [soundName(name)] : [])),
    ...["busted", "gameshot", "matchshot", "matchon", "gameon", "first_to_throw", "you_require"],
    ...(aims ? beds : []),
    ...counts,
    ...requires,
    ...numbers(1, 11, "gameshot_l", "_n"),
    ...numbers(1, 11, "leg_"),
    ...numbers(1, 10, "legs_level_"),
    ...["leg_leads", "leg_to", "leg_zero", "gameshot_set", "draw", "leg_tied", "bot"],
  ];
  return [...new Set(keys)].map((key) => sounds.get(key)).filter(Boolean);
}

// Celebration -----------------------------------------------------------------

// Big moments at the board, celebrated without a word, as the banner and the caller say
// what happened: a glow in the colour of the moment, and confetti for a 180, a game shot and
// the match. Nothing of it moves the scoreboard, and it fades out by itself.
const CELEBRATION_GLOW = {
  max: GOLD,
  match: GOLD,
  leg: VISIT_COLORS.ton,
  ton40: VISIT_COLORS.high,
  ton: VISIT_COLORS.ton,
  nine: GOLD,
};
const CONFETTI = { max: 36, match: 48, leg: 28 };
const CONFETTI_COLORS = [GOLD, VISIT_COLORS.high, VISIT_COLORS.ton, "var(--ad-accent)", "#e5484d"];

// What the change from one caller state to the next celebrates, if anything: the match, a
// leg, or a finished visit of a 180, 140 or more, 100 or more, and in Cricket nine marks, seven or
// five. The match comes with the dart that decides it, where the integration tells it.
export function celebrationOf(previous, current) {
  if (!previous) return null;
  const news = newsOf(previous, current);
  const happened = (type) => news.some((fact) => fact.type === type);
  if (news ? happened("match_won") : current.winner !== null && previous.winner === null) return "match";
  if (news ? happened("leg_won") : current.won && !previous.won) return "leg";
  const moments = newCounts(previous, current, news).map(momentOf);
  return MOMENTS.find((moment) => moments.includes(moment)) ?? null;
}

// The moments of a visit, the greatest first.
const MOMENTS = ["max", "nine", "ton40", "ton"];
function momentOf({ kind, score, marks }) {
  const worth = { score: { value: score, unit: "points" }, marks: { value: marks, unit: "marks" } }[kind];
  return [null, "ton", "ton40", kind === "marks" ? "nine" : "max"][greatOf(worth)];
}

// The glow and the confetti of a moment; every piece flies its own way, the same in every run.
export function celebrationHtml(kind, round) {
  const count = CONFETTI[kind] ?? 0;
  const pieces = Array.from({ length: count }, (_, index) => {
    const angle = Math.round((index * 360) / count + (index % 3) * 11);
    const reach = 26 + ((index * 37) % 24);
    const color = CONFETTI_COLORS[index % CONFETTI_COLORS.length];
    return `<i style="--a:${angle}deg;--r:${containerUnits(`${reach}cqi`)};--d:${(index % 6) * 50}ms;--c:${color}"></i>`;
  });
  return (
    `<div class="moment ${kind}" data-round="${round}" style="--c:${CELEBRATION_GLOW[kind]}">` +
    `<div class="glow"></div>${pieces.join("")}</div>`
  );
}
