/*
 * The state that a scene of a skin gets, as docs/skins/homedarts-skin.d.ts promises it: a
 * model of its own, made here and nowhere else from what the entities say. What changes in
 * the cards or in the attributes changes here with it, and never in a skin.
 */

const list = (value) => (Array.isArray(value) ? value : []);
const whole = (value) => (Number.isInteger(value) ? value : null);
const share = (value) => (typeof value === "number" ? value : 0);
const text = (value) => (typeof value === "string" && value ? value : null);

// Plain data that no skin can change, not even by accident.
export function frozen(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(frozen);
  }
  return value;
}

// Targets ---------------------------------------------------------------------------------

// In the attributes of the games, the bull is 25 where both of its beds count and 50 where
// only the bullseye does.
const TARGETS = { D: "any_double", T: "any_treble", 25: "any_bull", 50: "BULL" };
const targetOf = (value) => (value === null ? null : (TARGETS[value] ?? value));
// The rows of the Cricket games: the numbers, then what Wild Mouse closes besides them.
const ROWS = { 25: "any_bull", doubles: "any_double", triples: "any_treble", bed: "three_in_a_bed" };
const rowOf = (key) => (key === null ? null : (ROWS[key] ?? String(key)));
// What the chalkboard of the card says at its left.
function rowName(key, { t }) {
  if (key === null) return "?";
  if (key === 25) return "Bull";
  return key in ROWS ? t(`wild_${key}`) : String(key);
}
// The row that the target of a Cricket game belongs to: T20 is the 20.
const AIMED_ROWS = { ...ROWS, BULL: "any_bull", D: "any_double", T: "any_treble" };
const aimedRow = (key) => (key === null ? null : (AIMED_ROWS[key] ?? key.replace(/^[SDT]/, "")));

// Players ---------------------------------------------------------------------------------

// The dart of a player (darts.py); of an integration that knows none, the plain red one.
const dartFor = (dart) => ({
  color: text(dart?.color) ?? "#e5383b",
  face: text(dart?.face) ?? "happy",
  hat: text(dart?.hat) ?? "none",
  now: [...list(dart?.now)],
  earned: [...list(dart?.earned)],
});

// The values of each kind of game that a side has as well as its players. `score` is the one
// big number of the game.
const VALUES = {
  x01: ({ remaining, start, opened }) => ({ score: remaining, remaining, start, opened }),
  cricket: ({ marks, points }) => ({ score: points, marks, points }),
  party: ({ points }) => ({ score: points, points }),
  killer: ({ points, number, lives, killer }) => ({
    score: lives,
    points,
    number,
    lives,
    killer: killer && lives > 0,
  }),
  card: ({ points, scorecard }) => ({ score: points, points, scorecard }),
  round_the_world: ({ points, progress }) => ({ score: points, points, done: progress }),
  gotcha: ({ points, left }) => ({ score: points, points, left }),
};
const valuesOf = (view) => {
  const kind = view.party?.kind;
  return VALUES[{ golf: "card", baseball: "card" }[kind] ?? (kind in VALUES ? kind : view.mode)];
};
// Those that each partner of a team has alone.
const OWN = { x01: ({ average }) => ({ average }), cricket: ({ mpr }) => ({ mpr }) };

// Who sits where: the scores of a match, or the one who trains.
function seatsOf(view, attributes) {
  if (view.mode === "drill") return [{ player: 1, name: view.drill.name }];
  return list(attributes.scores).filter((score) => Number.isInteger(score?.player));
}

function playersOf({ view, game, attributes, bullOff, up, winners, ui, card }) {
  const values = game && valuesOf(view);
  const own = OWN[view.mode] ?? (() => ({}));
  const drill = view.drill;
  return seatsOf(view, attributes).map((seat) => {
    const { player } = seat;
    const name = seat.bot === true ? null : text(seat.name);
    const shown = seat.bot === true ? card.botTitle(ui.t, text(seat.bot_name)) : (name ?? `${ui.t("score_player")} ${whole(seat.place) ?? player}`);
    const score = game?.scores.find((item) => item.player === player);
    const playoff = view.party?.playoff;
    return {
      key: text(seat.key) ?? `${attributes.match}.${player}`,
      name: shown,
      seat: player,
      named: name !== null,
      bot: seat.bot === true ? (whole(attributes.bot?.level) ?? 0) : null,
      rival: seat.bot === true ? rivalOf(attributes.bot, text(seat.bot_name)) : null,
      avatar: ui.avatar(shown),
      dart: dartFor(attributes.darts_worn?.[player - 1]),
      team: whole(seat.team),
      up: player === up,
      won: winners.includes(player),
      // Also whoever has played a training game to its end, while the others still do.
      out: Boolean(
        (score?.lives === 0 && view.party.phase === "play") || (playoff ? !playoff.includes(player) : score?.finished)
      ),
      legs: whole(seat.legs) ?? 0,
      sets: whole(seat.sets) ?? 0,
      lead: share(seat.lead),
      score: drill ? drillScore(drill) : null,
      ...(score && !bullOff ? { ...values(score), ...own(score) } : {}),
    };
  });
}

// The bot as an opponent: its first name, who it is, and how it goes along with its players.
function rivalOf(bot, name) {
  return {
    name,
    figure: text(bot?.figure),
    adapts: bot?.adapts === true,
    mood: text(bot?.mood),
    trend: text(bot?.trend),
    closer: bot?.closer === true,
    after: whole(bot?.after),
  };
}

// A side for each player, or for each of the two teams, with what both partners share.
const SHARED = "score remaining start opened marks points number lives killer scorecard done left".split(" ");
function sidesOf(view, players, teams) {
  const side = (members, key, name) => {
    const [first] = members;
    return {
      key,
      name,
      up: members.some((player) => player.up),
      won: members.some((player) => player.won),
      out: first.out,
      legs: first.legs,
      sets: first.sets,
      lead: first.lead,
      ...Object.fromEntries(SHARED.filter((field) => field in first).map((field) => [field, first[field]])),
      players: members,
    };
  };
  const pairs = teams
    .map((team) => players.filter((player) => team.players.includes(player.seat)))
    .filter((members) => members.length);
  return pairs.length
    ? pairs.map((members) => side(members, `${members[0].key}+`, members.map((player) => player.name).join(" & ")))
    : players.map((player) => side([player], player.key, player.name));
}

// Words -----------------------------------------------------------------------------------

const beds = (route, ui) => route.map((bed) => ui.label(bed)).join(" ");
// What a note is about, its words and the same in short, where the card has them.
const say = (kind, words, short = words) => ({ kind, words, short });
const SILENCE = say(null, "");
const setupNote = ({ route, leave }, ui) =>
  say("aim", `${beds(route, ui)} ${ui.fill(ui.t("setup_leave"), { leave })}`, beds(route, ui));
const bustNote = (game, ui, { bustText }) => say("bust", bustText(game, ui), ui.t("bust_short"));
const wonNote = (game, ui, { shotKey }) => say("won", ui.t(shotKey(game)), ui.t("game_shot"));

// What the card says to the player at the board: the words that it has in the tile of the
// player, of a training game in its middle, where the target is the big number. tests/frontend/skin-state.test.mjs compares both.
const NOTES = {
  x01(game, ui, card) {
    if (game.won) return wonNote(game, ui, card);
    if (game.bust) return bustNote(game, ui, card);
    if (game.route.length) return say("aim", beds(game.route, ui));
    if (!game.opened) {
      return game.inMode === "master" ? say("aim", ui.t("master_in_needed"), "D/T") : say("aim", ui.t("double_in_needed"), ui.t("any_double"));
    }
    if (game.setup) return setupNote(game.setup, ui);
    return game.remaining <= card.highestCheckout(card.modeAtBoard(game, "outMode")) ? say("info", ui.t("no_checkout"), ui.t("no_checkout_short")) : SILENCE;
  },
  cricket(game, ui, card) {
    if (game.won) return wonNote(game, ui, card);
    return game.target === null ? SILENCE : say("aim", card.targetText(ui, game.target));
  },
  party(game, ui, card) {
    const { kind, phase, taken, target, bot } = game;
    const { targetText, botHunts, pointsDecide, checksOut } = card;
    if (checksOut(game)) {
      // A training game of several players: the big number is what they have, so the score
      // to finish stands before its way.
      if (game.checkedOut) return say("won", ui.t("game_shot"));
      if (game.bust) return bustNote(game, ui, card);
      const way = game.setup && !game.route.length ? setupNote(game.setup, ui) : say("aim", beds(game.route, ui));
      return say("aim", `${game.remaining} ${way.words}`.trim(), `${game.remaining} ${way.short}`.trim());
    }
    if (game.won) return wonNote(game, ui, card);
    if (phase === "choose" && kind === "killer") {
      const words = (key, number) => ui.fill(ui.t(key), { number });
      if (taken) return say("aim", `${words("killer_taken", taken)} · ${card.killerStep(game, ui)}`, words("killer_taken_short", taken));
      const picked = card.pickedNumber(game);
      return picked ? say("aim", words("killer_yours", picked)) : say("aim", ui.t("killer_choose"), ui.t("killer_choose_short"));
    }
    if (bot?.aim) {
      const bed = ui.label(bot.aim);
      return say("aim", [bed, botHunts(game, ui)].filter(Boolean).join(" "), bed);
    }
    if (pointsDecide(game)) return say("aim", ui.t("playoff_points"), ui.t("playoff"));
    if (target) return say("aim", targetText(ui, target));
    const current = game.scores.find((score) => score.player === game.player);
    if (current?.left !== null && current?.left !== undefined) {
      return say("aim", ui.fill(ui.t("gotcha_left"), { points: current.left }));
    }
    return current?.killer ? say("aim", ui.t("killer_hunt"), ui.t("party_killer")) : SILENCE;
  },
  drill(drill, ui, card) {
    if (drill.kind === "bobs_27" && drill.finished && !drill.completed) {
      return say("info", ui.t("drill_bobs_lost"), ui.t("drill_bobs_lost_short"));
    }
    if (drill.finished) {
      const [key, unit, value] = drill.score === null ? ["drill_done", "darts", drill.darts] : ["drill_bobs_done", "points", drill.score];
      return say("info", ui.fill(ui.t(key), { [unit]: value }), ui.fill(ui.t(`unit_${unit}`), { value }));
    }
    if (drill.won) return say("won", ui.t("game_shot"));
    if (drill.bust) return bustNote(drill, ui, card);
    if (drill.route.length) return say("aim", beds(drill.route, ui));
    if (drill.setup) return setupNote(drill.setup, ui);
    // The target of a checkout is a score, which is the big number already.
    return drill.target && drill.remaining === null ? say("aim", card.targetText(ui, drill.target)) : SILENCE;
  },
  // The line above the scene says that the closest dart starts, or that it was a tie.
  bulloff: (_, ui) => say("aim", ui.label("BULL")),
};

// Games -----------------------------------------------------------------------------------

// The way to finish, or to prepare a finish.
const wayOf = ({ won, route, setup }) => {
  if (won) return { route: [], leaves: null };
  if (route.length) return { route, leaves: 0 };
  return setup ? { route: setup.route, leaves: setup.leave } : { route: [], leaves: null };
};

const X01_IN_OUT = (game) => ({ in: game.inMode, out: game.outMode, outerBull: game.bullMode === "50_50" ? 50 : 25 });

const PARTY = {
  halve_it: ({ halves }) => ({ halves }),
  bermuda: ({ halves }) => ({ halves }),
  killer: ({ phase, taken, playoff }) => ({ phase, taken, playoff: Boolean(playoff) }),
  golf: ({ playoff }) => ({ playoff: Boolean(playoff) }),
  baseball: ({ playoff }) => ({ playoff: Boolean(playoff) }),
  count_up: ({ playoff }) => ({ playoff: Boolean(playoff) }),
  round_the_world: ({ playoff }, { card }) => ({ targets: card.WORLD_TARGETS, playoff: Boolean(playoff) }),
  gotcha: ({ outMode, playoff }, { attributes }) => ({
    goal: whole(attributes.goal),
    out: outMode,
    playoff: Boolean(playoff),
  }),
};

// The big number of a training game: what is left of the score to check out, the points, or
// the targets that are done.
const drillScore = (drill) =>
  ["checkout", "checkout_121", "catch_40"].includes(drill.kind) ? drill.remaining : (drill.score ?? drill.progress);

const stepsOf = ({ target, progress, targets, darts }) => ({
  target: targetOf(target),
  done: progress,
  steps: targets,
  thrown: darts,
});
const attemptOf = (drill) => ({
  goal: drill.target === null ? null : Number(drill.target),
  remaining: drill.remaining,
  ...wayOf(drill),
  attempt: { visit: drill.visit ?? 1, visits: drill.visits ?? 1 },
  success: drill.won,
});
const triesOf = (drill) => ({
  ...attemptOf(drill),
  attempts: drill.attempts,
  successes: drill.successes,
  rate: drill.rate,
});
const TRAINING = {
  around_the_clock: (drill) => ({ ...stepsOf(drill), hitRate: drill.hitRate }),
  doubles: (drill) => ({ ...stepsOf(drill), hitRate: drill.hitRate }),
  bobs_27: (drill) => ({
    ...stepsOf(drill),
    points: drill.score,
    hits: drill.hits,
    hitRate: drill.hitRate,
    lost: drill.finished && !drill.completed,
  }),
  checkout: triesOf,
  checkout_121: triesOf,
  catch_40: (drill) => ({
    ...attemptOf(drill),
    done: drill.progress,
    steps: drill.targets,
    thrown: drill.darts,
    points: drill.score,
    checkouts: drill.checkouts,
  }),
  jdc_challenge: (drill) => ({ ...stepsOf(drill), part: drill.part, parts: drill.parts, points: drill.score }),
  singles: (drill) => ({ ...stepsOf(drill), points: drill.score, hits: drill.hits, hitRate: drill.hitRate }),
  treble_20: (drill) => ({
    ...stepsOf(drill),
    points: drill.score,
    hits: drill.hits,
    hitRate: drill.hitRate,
    average: drill.average,
  }),
};

// What a game has besides what every game has.
const GAMES = {
  x01: ({ practice }) => ({
    kind: "x01",
    start: practice.game,
    from: practice.from,
    ...wayOf(practice),
    ...X01_IN_OUT(practice),
    round: practice.round,
    rounds: practice.maxRounds || null,
  }),
  cricket({ cricket }, { ui }) {
    const rows = [...cricket.numbers, ...cricket.targets].map((key, slot) => ({
      name: rowName(key, ui),
      target: rowOf(key),
      dead: cricket.scores.every((score) => score.marks[slot] >= 3),
    }));
    const wanted = aimedRow(cricket.targetRow ?? cricket.target);
    const at = rows.findIndex((row) => row.target === wanted);
    return {
      kind: cricket.kind,
      rows,
      aimRow: wanted === null || at < 0 ? null : at,
      lowestWins: cricket.kind === "cut_throat",
    };
  },
  party: ({ party }, input) => ({
    kind: party.kind,
    // The target of a finish is a score, which the note says.
    target: input.card.checksOut(party) ? null : targetOf(party.target),
    lowestWins: party.kind === "golf",
    ...(party.rounds === null ? {} : { round: party.round, rounds: party.rounds }),
    ...PARTY[party.kind]?.(party, input),
  }),
  drill: ({ drill, plan }, { planName }) => ({
    mode: "training",
    kind: drill.kind,
    plan: plan ? { name: planName, step: plan.step, steps: plan.steps } : null,
    ...TRAINING[drill.kind](drill),
    best: drill.best,
  }),
  bulloff: ({ bullOff }) => ({ mode: "bull_off", kind: "bull_off", again: bullOff.rethrow }),
};

// The beds of the live board, which tell the two singles of a number apart.
const aimOf = (view, { aimBeds }) => [
  ...new Set(aimBeds(view).map((bed) => (bed === "Bull" ? "BULL" : bed.replace(/^S[IO]/, "S")))),
];

// Events ----------------------------------------------------------------------------------

// What a visit or a dart is worth, with the words for it in the language of the card.
const worthOf = (worth, card, ui) =>
  worth && { value: worth.value, unit: worth.unit, words: card.worthText(worth, ui.t) };

// The facts of the last visits (facts.py), each with the players that it names in place of
// their seats. One that names somebody who is gone is history.
export function eventsOf(facts, players, card, ui) {
  const at = (seat) => players.find((player) => player.seat === seat);
  // What the caller says is between him and the players.
  const events = list(facts).filter(({ type }) => type !== "saying");
  return events.flatMap(({ seat, corrected, previous_name: held, times_all: timesAll, ...fact }) => {
    const named = { player: at(seat) };
    for (const key of ["by", "owner"]) if (key in fact) named[key] = at(fact[key]);
    if (fact.winners) named.winners = fact.winners.map(at);
    if (Object.values(named).flat().includes(undefined)) return [];
    const own = {
      personal_best: () => ({ previousName: text(held) }),
      trick: () => ({ timesAll: whole(timesAll) ?? 1 }),
      visit: () => {
        const worth = card.worthView(fact.worth);
        return { worth: worthOf(worth, card, ui), great: card.greatOf(worth) };
      },
    }[fact.type]?.();
    return [{ corrected: corrected === true, event: { ...fact, ...own, ...named } }];
  });
}

// The darts in the board: as the game has them, with the place where the board saw them.
function dartsOf(throws, events, dead, worths, card, ui) {
  const { dartKey, dartPoints } = card;
  const told = new Map(events.filter(({ type }) => type === "dart").map((event) => [event.dart, event]));
  const places = Math.min(3, Math.max(throws.length, ...told.keys()));
  return Array.from({ length: places }, (_, index) => {
    const dart = throws[index];
    const event = told.get(index + 1);
    const total = !event && dart.total === true;
    const bed = event?.bed ?? (total ? null : dartKey(dart));
    const seen = dart && dartKey(dart) === bed;
    const points = event?.points ?? dartPoints(dart);
    // What the game never told of was thrown before it began.
    const before = !event && !total;
    const [, ring, number] = /^([SDT])(\d+)$/.exec(bed ?? "") ?? [];
    return {
      bed,
      number: ring ? Number(number) : { 25: 25, BULL: 25 }[bed] ?? 0,
      multiplier: { S: 1, D: 2, T: 3, 25: 1, BULL: 2 }[ring ?? bed] ?? 0,
      points,
      worth: before ? null : worthOf(worths[index] ?? { value: points, unit: "points" }, card, ui),
      x: seen ? (dart.x ?? null) : null,
      y: seen ? (dart.y ?? null) : null,
      dead: Boolean(dead[index]) || before,
    };
  });
}

// The evening -----------------------------------------------------------------------------

// What the evening has brought so far (evening.py), with whoever plays now among its players. The
// integration tells a trick for each level on its own, so that whoever wants fewer counts only those.
function eveningOf(evening, players, ui) {
  const guests = list(evening?.players).map(({ key, name, bot, guest, seat: sat, player, dart, legs, matches, highest_visit: highest }) => {
    const seated = players.find(({ seat }) => seat === player) ?? null;
    // A guest without a name is called as in the game, also once it is over, and has a number of the
    // evening where somebody else is called so now.
    const place = whole(sat) ?? whole(player);
    const unnamed = place === null ? `${ui.t("lobby_guest")} ${guest}` : `${ui.t("score_player")} ${place}`;
    // One share for all the bots of the evening, called as the one that plays now.
    const shown = bot === true ? (seated?.name ?? ui.t("bot")) : (text(name) ?? unnamed);
    return {
      key,
      name: shown,
      named: text(name) !== null,
      bot: bot === true,
      avatar: ui.avatar(shown),
      dart: dartFor(dart),
      player: seated,
      legsWon: whole(legs) ?? 0,
      matchesWon: whole(matches) ?? 0,
      highestVisit: whole(highest),
    };
  });
  const who = (key) => guests.find((one) => one.key === key);
  const time = (at) => (text(at) ? Date.parse(at) : null);
  const tricks = new Map();
  for (const { trick, mood, key, times, golden, at } of list(evening?.tricks)) {
    const what = `${trick} ${key}`;
    const before = tricks.get(what);
    // The newest last.
    tricks.delete(what);
    const gold = golden === true || before?.golden === true;
    tricks.set(what, { trick, mood, player: who(key), times: times + (before?.times ?? 0), golden: gold, at });
  }
  const moments = list(evening?.moments).map(({ type, key, times, value, at }) => ({ type, player: who(key), times, value: whole(value), at }));
  const known = ({ player }) => player !== undefined;
  return {
    began: time(evening?.began),
    lastVisit: time(evening?.last),
    legs: whole(evening?.legs) ?? 0,
    matches: whole(evening?.matches) ?? 0,
    players: guests,
    leaders: list(evening?.leaders).map(who).filter(Boolean),
    tricks: [...tricks.values()].filter(known),
    moments: moments.filter(known),
  };
}

// The state -------------------------------------------------------------------------------

// How many can play (practice.py).
const MOST_PLAYERS = 12;

// What a training plan brought (plans.py), for scenes.planResult: no game is on the board then.
const STEP_WORDS = { darts: "darts", hits: "hits", successes: "checkouts", score: "points" };
export function planState(card, { result, offer, ui, room }) {
  const { title: name, banner: note } = card.planResultWords(result, ui);
  const next = offer && card.planOfferWords(offer, ui);
  return frozen({
    scene: "planResult",
    name,
    note,
    player: result.player === null ? null : { name: result.player, avatar: ui.avatar(result.player) },
    completed: result.completed,
    darts: result.darts,
    minutes: result.minutes,
    streak: result.streak,
    count: result.count,
    steps: result.steps.map(({ drill, unit, ...step }) => ({ kind: drill, name: ui.t(`drill_${drill}`), unit: STEP_WORDS[unit], ...step })),
    next: next && { name: next.label, note: next.line },
    room,
  });
}

// `card` holds the functions of the cards, `input` what the scoreboard knows. Null where
// there is no game that can be played.
export function skinState(card, input) {
  const { view, throws, attributes, ui, tournament, board, room } = input;
  const { drill, bullOff } = view;
  if (view.mode === "idle" || (view.party?.needsPlayers ?? null) !== null) return null;
  // In the bull-off, the game that it begins has no score yet.
  const game = view.practice ?? view.cricket ?? view.party ?? null;
  const over = drill ? drill.finished : Boolean(game) && card.over(game);
  const result = drill ? null : attributes.result;
  const winners = list(result?.winners);
  const seat = bullOff ? bullOff.player : drill ? 1 : game.player;
  const players = playersOf({ view, game, attributes, bullOff, up: over ? null : seat, winners, ui, card });
  if (!players.length) return null;
  const at = (number) => players.find((player) => player.seat === number) ?? null;
  const told = eventsOf(attributes.moments, players, card, ui);
  const visit = whole(attributes.visit_id) ?? 0;
  const events = told.map(({ event }) => event).filter((event) => event.visit === visit);
  const darts = dartsOf(throws, events, card.deadDarts(view, throws), card.dartWorths(view, throws), card, ui);
  const more = GAMES[view.mode](view, { ...input, card });
  const bust = Boolean((game ?? drill)?.bust);
  const scored = { x01: () => game.from - game.remaining, party: () => (game.kind === "killer" ? null : game.scored) }[view.mode];
  const leaders = bullOff ? card.bullOffLeaders(bullOff) : [];
  const note = over && !drill ? SILENCE : NOTES[view.mode](bullOff ?? drill ?? game, ui, card);
  const state = {
    scene: "game",
    game: {
      mode: view.mode,
      ...more,
      id: drill ? `${attributes.match}.${whole(attributes.leg) ?? 1}` : String(attributes.match),
      name: bullOff ? ui.t("bull_off") : card.gameName(ui.t, drill?.kind ?? game.kind ?? game.game),
      sides: sidesOf(view, players, list(game?.teams)),
      players,
      maxPlayers: drill ? 1 : MOST_PLAYERS,
      up: players.find((player) => player.up) ?? null,
      next: at(whole(attributes.next_player)),
      note: note.words,
      noteKind: note.kind,
      shortNote: note.short,
      aim: aimOf(view, card),
      progress: share(attributes.leg_progress),
      over,
      ...(bullOff
        ? {
            throws: bullOff.throws.map((item) => ({
              player: at(item.player),
              bed: item.hit,
              distance: item.distance,
              leads: leaders.includes(item.player),
            })),
          }
        : {}),
    },
    match: drill
      ? null
      : {
          legsToWin: whole(attributes.legs_to_win) ?? 1,
          setsToWin: whole(attributes.sets_to_win) ?? 1,
          leg: whole(attributes.leg) ?? 1,
          starter: at(attributes.starter),
          fresh: view.fresh,
          stakes: text(attributes.stakes),
          stakesBeds: list(attributes.stakes_beds),
          result: result
            ? { decides: result.decides, winners: winners.map(at).filter(Boolean), draw: result.draw, final: result.final }
            : null,
          lastLeg: attributes.last_leg
            ? { ...attributes.last_leg, winners: list(attributes.last_leg.winners).map(at).filter(Boolean) }
            : null,
          tournament: tournament ? { name: tournament } : null,
        },
    darts,
    visit: {
      id: visit,
      points: darts.reduce((sum, dart) => sum + dart.points, 0),
      scored: over ? null : (scored?.() ?? null),
      marks: view.mode === "cricket" ? (whole(attributes.visit_marks) ?? 0) : null,
      worth: worthOf(view.worth, card, ui),
      great: card.greatOf(view.worth),
      bust,
      done: events.some((event) => event.type === "visit"),
      events,
    },
    evening: eveningOf(attributes.evening, players, ui),
    board,
    room,
  };
  return { state: frozen(state), told };
}
