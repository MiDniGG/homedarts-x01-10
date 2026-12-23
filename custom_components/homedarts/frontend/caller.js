/*
 * The caller: what it says after a dart, a visit and a leg, with the voice of the browser or
 * the sounds of a voice pack, and the celebration of the big moments.
 */

import { containerUnits } from "./older-browsers.js";
import { fill } from "./texts.js";
import { GOLD, VISIT_COLORS } from "./board.js";
import { dartKey, keyScore, visitThrows } from "./entities.js";
import { hitBeds, newestVisit } from "./training.js";
import { CHECKOUT_DRILLS, checksOut, DRILLS, playerName, targetBeds, upScore, WILD_TARGETS } from "./games.js";

// What the caller says --------------------------------------------------------

// Marks of a Cricket dart: a treble is three, the outer bull one, the bull two.
function cricketMarks(key, numbers) {
  if (key === "BULL" || key === "25") return numbers.includes(25) ? (key === "BULL" ? 2 : 1) : 0;
  const match = /^([SDT])(\d{1,2})$/.exec(key);
  return match && numbers.includes(Number(match[2])) ? "SDT".indexOf(match[1]) + 1 : 0;
}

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
  if (view.mode === "cricket" && !view.cricket.won) {
    const { cricket } = view;
    // In Wild Mouse a dart marks its number, or doubles or triples once, and a bed once more.
    const marks =
      cricket.kind === "wild_mouse"
        ? keys.reduce((sum, key, index) => {
            const counted = cricket.counted[index];
            return sum + (WILD_TARGETS.includes(counted) ? 1 : cricketMarks(key, counted ? [Number(counted)] : []));
          }, Number(cricket.bed))
        : keys.reduce((sum, key) => sum + cricketMarks(key, cricket.numbers), 0);
    return { kind: "marks", marks };
  }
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

// What the caller listens to: the darts a game counted, or the visit on the board between games.
export function callerState(visit, view, previous = null) {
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
  const aim = drill
    ? !drill.finished && !CHECKOUT_DRILLS.includes(drill.kind) && drill.target
    : party && !party.won && party.winner === null && !party.needsPlayers && !checksOut(party) && party.target;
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
    name: game?.name ?? null,
    bot: up?.bot === true,
    players: game?.scores?.length ?? 0,
    remaining,
    start,
    route: current.practice?.route ?? current.drill?.route ?? current.party?.route ?? [],
    setup: (current.practice ?? current.drill ?? current.party)?.setup?.leave ?? null,
    target: aim || null,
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
    winnerName: winner?.name ?? null,
    // The leg the round limit decided last, by when it ended, and its winner.
    limit: current.practice?.limit?.ended ?? null,
    limitName: current.practice?.limit?.name ?? null,
  };
}

// How the caller may call every dart: by its points or by its bed. Off calls none.
export const DART_CALLS = ["off", "score", "bed"];
const dartCalls = (options) => (DART_CALLS.slice(1).includes(options.call_darts) ? options.call_darts : null);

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

// The calls between two states: the darts, a visit, a requirement and its route, a bust,
// a game shot or the next target.
export function callerCalls(previous, current, options) {
  if (!previous) return [];
  const calls = [];
  const on = (key) => options[key] !== false;
  // Every dart as it lands, for players who cannot see the board, before what it decided.
  const by = dartCalls(options);
  if (by) calls.push(...newDarts(previous, current).map((key) => ({ kind: "dart", key, by })));
  const finished = current.darts === 3 && (previous.darts !== 3 || previous.visit !== current.visit);
  if (on("call_scores") && finished && current.count) {
    calls.push({ ...current.count });
    if (current.count.score === 180 && on("call_sounds")) calls.push({ kind: "fanfare" });
  }
  if (on("call_results") && current.bust && !previous.bust) calls.push({ kind: "bust" });
  if (on("call_results") && current.winner !== null && previous.winner === null) {
    calls.push({ kind: current.limit ? "limit_match" : "match", name: current.winnerName });
  } else if (on("call_results") && current.draw && !previous.draw) {
    calls.push({ kind: "draw" });
  } else if (on("call_results") && current.won && !previous.won && current.winner === null) {
    calls.push({ kind: "leg" });
  } else if (on("call_results") && current.limit !== previous.limit && current.limit && current.winner === null) {
    calls.push({ kind: "limit_leg", name: current.limitName });
  }
  // The numbers a leg drew follow the game shot of the leg before.
  if (on("call_scores")) calls.push(...drawnCalls(previous, current));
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
    player: current.player,
    players: current.players,
  };
  if (up && current.route.length) {
    calls.push({ kind: "require", ...who, remaining: current.remaining });
  } else if (up && current.setup !== null) {
    calls.push({ kind: "setup", ...who, leave: current.setup });
  }
  // The route of the checkout: at the start of a visit, after what the player requires, and
  // whenever a dart leaves another one for the darts left, then with the score it finishes.
  // The bot needs none.
  const route = current.route.join(" ");
  const changed = current.remaining !== previous.remaining || route !== previous.route.join(" ");
  const aiming = next || (current.darts > 0 && current.darts < 3 && changed && current.winner === null);
  if (options.call_route === true && route && aiming && !current.voided && !current.bot) {
    calls.push({ kind: "route", route: current.route, ...(up ? {} : { remaining: current.remaining }) });
  }
  // The target of a training or a party game when it moves on, and for each player whose
  // turn comes, except the bot.
  const aim = current.target !== previous.target || current.player !== previous.player;
  if (options.call_target === true && current.target !== null && aim && !current.bot) {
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

// A call as the caller says it.
export function callerText(call, t) {
  if (call.kind === "numbers") return fill(t("say_numbers"), { numbers: call.numbers.join(", ") });
  if (call.kind === "shown") return fill(t("say_shown"), { number: call.number });
  if (call.kind === "dart") {
    return call.by === "score" && call.key !== "MISS" ? String(keyScore(call.key)) : bedWords(call.key, t);
  }
  if (call.kind === "route") {
    const route = call.route.map((key) => bedWords(key, t)).join(", ");
    return call.remaining === undefined ? route : fill(t("say_route"), { remaining: call.remaining, route });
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
  if (call.kind === "leg") return t("say_leg");
  if (call.kind === "draw") return t("say_draw");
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
    const name = call.players > 1 ? playerName({ t }, call, true) : null;
    const [say, value] =
      call.kind === "require" ? ["say_require", { remaining: call.remaining }] : ["say_setup", { leave: call.leave }];
    return name ? fill(t(say), { name, ...value }) : fill(t(`${say}_alone`), value);
  }
  return "";
}

// How it speaks ---------------------------------------------------------------

// One audio context for every card; browsers allow sound only after a tap.
export const callerAudio = { unlocked: false, context: null };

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
// unlocked, and says in the browser's voice what the pack lacks.

// The pack the card's settings name; none, empty or "browser" is the browser's voice.
export function voicePackName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  return name && name.toLowerCase() !== "browser" ? name : null;
}

// The sounds of a pack as Home Assistant lists them: key -> the addresses of its files in the
// media folder, the only ones the card loads. Null for a pack without sounds.
export function voicePack(result) {
  const sounds = new Map();
  for (const [key, files] of Object.entries(result?.sounds ?? {})) {
    const urls = Array.isArray(files) ? files.filter((url) => typeof url === "string" && url.startsWith("/media/")) : [];
    if (urls.length) sounds.set(key, urls);
  }
  return sounds.size ? { sounds } : null;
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
// bed. Any treble has none in darts-caller's packs.
function targetSounds(target) {
  if (target === "D") return ["bs_any_double"];
  if (target === "T") return [];
  if (target === "50") return ["bullseye"];
  return /^\d+$/.test(target) && target !== "25" ? [target, `s${target}`] : bedSounds(target);
}

// The parts of a call as a pack says them: its recorded sounds, and the words of a name it has
// no sound for, whose file darts-caller names in lower case. Null when the pack cannot say the
// call, which the browser's voice then says whole. What a player requires is one sound, yr_40,
// or you_require and the score, c_40 or 40. A dart is the sound of its bed or of its points,
// a route the sounds of its beds, and a target bs_target_is and the target.
export function callerSounds(call, has, t) {
  const sound = (key) => (has(key) ? { sound: key } : null);
  const one = (key) => (has(key) ? [{ sound: key }] : null);
  // The file of a name is its plain lower case, not the key of a player: Weiß is weiß.
  const name = (words) => sound(String(words).trim().toLowerCase()) ?? { text: words };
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
    return parts([...score, ...call.route.map(bedSounds)]);
  }
  if (call.kind === "target") return parts([["bs_target_is"], targetSounds(call.target)]);
  if (call.kind === "score") return one(String(call.score));
  if (call.kind === "bust") return one("busted");
  if (call.kind === "leg") return one("gameshot");
  if (call.kind === "match") {
    const shot = one("matchshot");
    return shot && call.name ? [...shot, name(call.name)] : shot;
  }
  if (call.kind !== "require") return null;
  const left = call.remaining;
  const score = sound(`c_${left}`) ?? sound(String(left));
  const require = one(`yr_${left}`) ?? (has("you_require") && score ? [{ sound: "you_require" }, score] : null);
  // Alone, nobody needs a name; in a match, unnamed players have a number.
  return require && call.players > 1 ? [name(playerName({ t }, call, true)), ...require] : require;
}

// The sounds of the packs, loaded once, and the calls waiting their turn: a call never talks
// over the one before. Switching the caller off starts a new round, which ends the calls of
// the one before.
export const callerVoice = { queue: Promise.resolve(), round: 0, sounds: new Map(), playing: null };
// The decoded sounds kept for the next calls, the most recent last.
const KEPT_SOUNDS = 64;
// How much longer than its sound or its words a part of a call may take before the next one
// comes anyway, as when a suspended audio context never ends a sound.
const SOUND_GRACE = 1000;
const SPEECH_GRACE = 3000;
const SPEECH_PER_CHARACTER = 120;

// One of the files of a key, at random, as darts-caller plays them.
export const soundUrl = (urls) => urls[Math.floor(Math.random() * urls.length)];

// A sound decoded for the audio context; one that failed is asked for again next time.
export function loadSound(url, fetch, context) {
  const kept = callerVoice.sounds;
  const sound =
    kept.get(url) ??
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`${url}: ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => context.decodeAudioData(data));
  kept.delete(url);
  kept.set(url, sound);
  sound.catch(() => kept.delete(url));
  for (const old of [...kept.keys()].slice(0, -KEPT_SOUNDS)) kept.delete(old);
  return sound;
}

// Words in the browser's voice, in the language of the card; nothing without a voice.
export function utter(text, lang) {
  const speech = window.speechSynthesis;
  if (!text || !speech || typeof SpeechSynthesisUtterance === "undefined") return null;
  const utterance = new SpeechSynthesisUtterance(text);
  // The words are those of the card's language, so the voice must be too.
  utterance.lang = lang;
  speech.speak(utterance);
  return utterance;
}

// A part of a call that ends by itself, or after a while at the latest.
function ended(target, events, wait) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, wait);
    for (const event of events) target[event] = done;
  });
}

function playSound(buffer, context) {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  const end = ended(source, ["onended"], buffer.duration * 1000 + SOUND_GRACE);
  source.start();
  callerVoice.playing = source;
  return end;
}

function sayWords(text, lang) {
  const utterance = utter(text, lang);
  return utterance ? ended(utterance, ["onend", "onerror"], SPEECH_GRACE + text.length * SPEECH_PER_CHARACTER) : null;
}

// Words in a voice of Home Assistant, for browsers without a voice of their own, such as the
// web views of many tablets: its text-to-speech engine makes the sound, which plays like a
// sound of a pack. A call the engine cannot make stays silent, and the next one still comes.
export async function sayWithEngine(text, { engine, round, hass, context }) {
  try {
    const answer = await hass.callApi("POST", "tts_get_url", { engine_id: engine, message: text });
    if (round !== callerVoice.round) return;
    const sound = await loadSound(answer.path, (url) => window.fetch(url), context);
    if (round !== callerVoice.round) return;
    await playSound(sound, context);
    callerVoice.playing = null;
  } catch {
    // Nothing of this call.
  }
}

// One call of a pack: its sounds one after the other, a name without a sound in the browser's
// voice. A sound that does not load leaves the whole call to the browser's voice; one the
// browser cannot play ends the call, and the next one still comes.
export async function playCall(parts, words, { round, lang, fetch, context, packOnly = false }) {
  let plan = parts;
  let sounds = [];
  try {
    sounds = await Promise.all(parts.map((part) => (part.url ? loadSound(part.url, fetch, context) : null)));
  } catch {
    if (packOnly) return;
    plan = [{ text: words }];
  }
  try {
    for (const [index, part] of plan.entries()) {
      if (round !== callerVoice.round) return;
      await (part.url ? playSound(sounds[index], context) : sayWords(part.text, lang));
      callerVoice.playing = null;
    }
  } catch {
    // Nothing more of this call.
  }
}

// The caller falls silent: what it plays stops, and the calls waiting are dropped.
export function silenceCaller() {
  callerVoice.round += 1;
  callerVoice.playing?.stop();
  callerVoice.playing = null;
  window.speechSynthesis?.cancel();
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
// leg, or a finished visit of a 180, 140 or more, 100 or more, or nine marks in Cricket.
export function celebrationOf(previous, current) {
  if (!previous) return null;
  if (current.winner !== null && previous.winner === null) return "match";
  if (current.won && !previous.won) return "leg";
  const finished = current.darts === 3 && (previous.darts !== 3 || previous.visit !== current.visit);
  const count = finished ? current.count : null;
  if (count?.kind === "marks") return count.marks >= 9 ? "nine" : null;
  if (count?.kind !== "score" || count.score < 100) return null;
  return count.score === 180 ? "max" : count.score >= 140 ? "ton40" : "ton";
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

export function playFanfare() {
  const context = callerAudio.context;
  if (!context) return;
  const start = context.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    const at = start + index * 0.14;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + (index === 3 ? 0.9 : 0.3));
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + 1);
  });
}
