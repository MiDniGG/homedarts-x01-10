/*
 * Whose turn it is among the calls: one voice says them one after the other, and a game doesn't
 * wait for it. So nothing here is first come, first served. A call knows the state of the game
 * that brought it, and before it begins, the state of now tells whether it still holds:
 *
 * - What a visit counted and what a leg decided is said in any case, also late, unless an undo
 *   or a correction took it back. Where the next player throws already, whoever won the leg with a
 *   dart that everybody saw is not named any more.
 * - A dart is news until the next one lands. One that begins to be said is said to its end, unless
 *   the visit is over: then what it brought comes at once, and it takes the place of the last dart
 *   for a player who throws while the caller speaks, or as fast as if nobody spoke.
 * - What the player at the board needs to know before the next throw, such as the score they
 *   require and the bed to aim at, is over with that throw, even in the middle of a word.
 * - A saying only fills a silence: the next dart ends it, and so does any call that comes. What
 *   the host says before a match or a leg belongs to its beginning: it goes with the first throw.
 *
 * Whatever waited for a quarter of a minute is no news any more, as after a tablet slept.
 *
 * It holds for the browser's own voice as for the sounds of a pack: the browser has a queue of
 * its own, which knows nothing of the game, so it never gets more than the call of now.
 */

// Where the game stands, as far as a dart and the advice for the next throw go by it. When the
// board booked a visit counts between games alone: another sensor says it, a moment after the game
// went on, and the advice of the game would be over before it began.
const throwing = ({ mode, match, leg, player, booked, visit, remaining, target }) =>
  mode === "idle" ? [mode, booked, visit] : [mode, match, leg, player, visit, remaining, target];
const drawn = ({ match, leg, numbers }) => [match, leg, numbers];
// The newest dart that somebody threw, or the visit that was entered as its score. The darts that
// are pulled change nothing: the walk to the board is the time for a saying.
const landed = ({ match, told }) => [match, Math.max(0, ...(told?.facts ?? []).filter(({ type }) => LANDS.includes(type)).map(({ id }) => id))];
const LANDS = ["dart", "visit"];

// The calls that only prepare a throw. Whoever throws doesn't wait for the rest of them.
const ADVICE = ["standing", "opening", "game_on", "numbers", "require", "setup", "route", "target"];
// The calls for a moment of the game, and by what it is over as long as they wait. The numbers that
// a leg drew are worth saying as long as it lasts.
const PASSING = { ...Object.fromEntries([...ADVICE, "dart"].map((kind) => [kind, throwing])), numbers: drawn, saying: landed };

// Which facts of the integration a call tells, see `moments` in facts.py.
const TOLD_BY = {
  dart: "dart",
  score: "visit",
  marks: "visit",
  runs: "visit",
  fanfare: "visit",
  bust: "bust",
  leg: "leg_won",
  limit_leg: "leg_won",
  match: "match_won",
  limit_match: "match_won",
  draw: "match_drawn",
  tie: "leg_tied",
  saying: "saying",
  opening: "saying",
};
// What only fills a silence.
export const fills = (item) => item?.call.kind === "saying";

// What a visit or a leg brought, which takes the place of the dart that brought it.
const brought = ({ kind }) => !["dart", "saying", "opening"].includes(kind) && kind in TOLD_BY;

// After a call that was cut off, a breath, in which it fades out, see CUT in caller-voice.js: a
// browser that is told to stop and to speak in the same moment may do only the first.
export const BREATH = 120;
// Between two darts of a player who doesn't listen for what comes after the first one, at most, in
// milliseconds.
const QUICK = 2500;
// After so long a wait, in milliseconds, nobody knows any more what a call is about.
const OLD = 15_000;
// And a saying is no joke any more after so long.
const FLAT = 6000;

// Whether a call is only for a moment of the game, and gone with it.
export const passes = (kind) => kind in PASSING;

// Whether a call that has waited is still any news.
export const fresh = (item) => Date.now() - item.at < (fills(item) ? FLAT : OLD);

// Which facts of the news a call tells, by their numbers.
export const factsTold = (news, { kind }) => (news ?? []).filter(({ type }) => type === TOLD_BY[kind]).map(({ id }) => id);

// Whether the game went on since a call, as `place` tells it.
const moved = ({ state }, now, place) => JSON.stringify(place(state)) !== JSON.stringify(place(now));
export const passed = (item, now) => passes(item.call.kind) && moved(item, now, PASSING[item.call.kind]);

// Whether no dart of this visit counts any more.
const visitEnded = ({ darts, voided, won, winner }) => darts > 2 || Boolean(voided || won || winner);

// Whether a call that is being said ends for what the board shows now: advice with the throw, and
// a dart with the last one of its visit.
const ends = (item, now) =>
  fills(item) ? passed(item, now) : passes(item.call.kind) && moved(item, now, throwing) && (ADVICE.includes(item.call.kind) || visitEnded(now));

// Whether somebody throws already in the visit after a leg whose winner everybody saw.
const thrownPast = ({ state, call }, now) => call.seen === true && now.darts > 0 && now.told?.visit > state.told?.visit;

// Whether what a call tells never happened after all: an undo or a correction took its fact
// away. Facts from before the oldest one of now are only too old to be kept, and another match
// says nothing of the one before. Between games nobody tells facts: there, the visit has to go on
// with the darts that the call knew.
export function untrue({ facts, state, call }, now) {
  if (facts.length) {
    const kept = now.told?.facts.map(({ id }) => id) ?? [];
    const oldest = kept.length ? Math.min(...kept) : 0;
    return now.match === state.match && facts.some((id) => id >= oldest && !kept.includes(id));
  }
  const between = [state, now].every(({ mode }) => mode === "idle");
  const goes = `${now.visit} `.startsWith(`${state.visit} `);
  return between && call.kind in TOLD_BY && now.booked === state.booked && now.darts > 0 && !goes;
}

export class CallerQueue {
  // `hush()` stops what is being said, and `shorten()` ends it with the part that is being said.
  constructor(hush, shorten) {
    this.hush = hush;
    this.shorten = shorten;
    this.waiting = [];
    this.speaking = null;
    this.breath = null;
    this.listeners = [];
    this.dart = { visit: null, at: 0 };
  }

  // What a new state of a board means for the calls, and the calls that it brings. `news` are the
  // facts since the state before, null where nobody tells them. `say(call)` begins to say a call
  // and returns the promise of its end, or nothing where there is nothing to hear.
  follow(board, state, { news, calls, say }) {
    const here = (item) => item?.board === board;
    if (here(this.speaking) && untrue(this.speaking, state)) this.cut();
    this.waiting = this.waiting.filter((item) => !here(item) || !untrue(item, state));
    // A player who throws like that is done before the caller is: of the last dart of the visit,
    // they hear what the visit brought.
    const quick = this.quick(state, calls) || this.speaking || this.waiting.length;
    const behind = quick && visitEnded(state) && calls.some(brought);
    if (calls.length) this.make();
    this.waiting = this.waiting.filter((item) => !here(item) || !passed(item, state));
    for (const item of this.waiting) if (here(item) && thrownPast(item, state)) item.call = { ...item.call, name: undefined };
    for (const call of calls) {
      if (behind && call.kind === "dart") continue;
      this.waiting.push({ board, state, call, facts: factsTold(news, call), say, at: Date.now() });
    }
    if (here(this.speaking)) {
      if (ends(this.speaking, state)) this.cut();
      else if (thrownPast(this.speaking, state)) this.shorten();
    }
    this.next();
  }

  // Makes room for a call: whatever only fills a silence goes.
  make() {
    this.waiting = this.waiting.filter((item) => !fills(item));
    if (fills(this.speaking)) this.cut();
  }

  // Whether a dart landed right after the one before it in the same visit.
  quick({ visit }, calls) {
    if (!calls.some(({ kind }) => kind === "dart")) return false;
    const { dart } = this;
    this.dart = { visit, at: Date.now() };
    return visit.startsWith(`${dart.visit} `) && this.dart.at - dart.at <= QUICK;
  }

  // A call that no state of a game brings, such as "Caller on", or one that a speaker didn't say, with
  // the `board`, the `state` and the `facts` that it is from.
  add(call, say, { board = null, state = null, facts = [] } = {}) {
    this.make();
    this.waiting.push({ board, state, call, facts, say, at: Date.now() });
    this.next();
  }

  // The first call begins in the same moment in which it comes: a browser wants the first words
  // within the tap that switched the sound on.
  next() {
    if (this.speaking || this.breath) return;
    this.waiting = this.waiting.filter(fresh);
    if (!this.waiting.length) {
      for (const listener of this.listeners.splice(0)) listener();
      return;
    }
    const item = this.waiting.shift();
    this.speaking = item;
    const ended = () => {
      if (this.speaking !== item) return;
      this.speaking = null;
      this.next();
    };
    new Promise((resolve) => resolve(item.say(item.call))).then(ended, ended);
  }

  cut() {
    this.speaking = null;
    this.hush();
    this.breath = setTimeout(() => {
      this.breath = null;
      this.next();
    }, BREATH);
  }

  // Nobody wants to hear anything any more.
  clear() {
    clearTimeout(this.breath);
    this.breath = null;
    this.speaking = null;
    this.waiting = [];
    this.next();
  }

  // Once nobody speaks.
  quiet() {
    return new Promise((resolve) => {
      this.listeners.push(resolve);
      this.next();
    });
  }
}
