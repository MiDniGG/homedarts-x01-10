/*
 * The speakers of Home Assistant that a board speaks from (speakers.py), as the scoreboards of a
 * page know them: whether they are on, whether this page is the one that says what they play, and
 * what goes there.
 *
 * A speaker is heard late, a HomePod after two or three seconds. So each sound goes by that delay:
 * what is over with the next dart stays at the screen, or is left out where the screen is silent;
 * what a visit brought goes to the speaker as long as nobody throws before it is heard; and what a
 * leg or a match brought always does. One play costs the whole delay, so whatever comes together is
 * one play, with the crowd and the sound of a film behind the voice. A saying is the end of it,
 * which any other call and the next dart cut off, where the speaker can be stopped. One that Home
 * Assistant is still saying in one go doesn't hold up the others, and comes by itself after them.
 *
 * The victory in a match is one play as well, with the blow, the crowd and the band, see direction.js.
 * The music under the end of a match never goes to a speaker: it would come seconds late, break off
 * after the dart that it has to be silent for, and each call would end it.
 *
 * A film waits until its sound is heard, as picture and sound belong together. But it waits for
 * nothing else for long: once that takes too much, it begins at once, with its sound here.
 */

import { factsTold, fills, fresh, passed, passes, untrue } from "./caller-queue.js";
import { callerAudio, callerVoice, COMMA, CROWD, FULL_STOP, readyCrowd } from "./caller-voice.js";
import { isOver } from "./direction.js";

// Up to this delay a call keeps up with the darts, and up to the second one it is heard before the
// next player has thrown, in milliseconds.
export const FAST = 700;
export const USUAL = 3000;
// What a leg or a match brought, which nobody throws away.
const LASTING = ["leg", "limit_leg", "match", "limit_match", "draw", "tie", "tournament_next", "tournament_won", "on"];
// How long a play may wait to begin, by the calls in it: with a dart, with a visit, and any other.
const PATIENCE = { fast: 800, usual: 3000, lasting: 8000 };
// How long a film waits for a speaker that is busy, and with the delay of the speaker in all, and
// how long after that Home Assistant may take to say so.
const FILM = { busy: 1500, all: 4000, answer: 400 };
// What comes within so many milliseconds is one play: a film begins a moment after its call.
const GATHER = 60;
// The pauses within a call and after it, in milliseconds.
const PAUSES = { part: COMMA * 1000, call: FULL_STOP * 1000 };
// How long a page that doesn't lead waits besides the delay of the speaker, for the way there.
const ON_THE_WAY = 150;
// The rest of a sound that isn't worth being stopped, in milliseconds.
const REMNANT = 500;
// When a page asks again that Home Assistant had no answer for, such as while it starts: at first
// and at the latest, in milliseconds.
const ASKS = { first: 2000, last: 60_000 };

// Why a play didn't begin that was too long on its way.
const TOO_LATE = ["late", "busy"];

const lasts = ({ kind }) => LASTING.includes(kind);
// What is over with the next dart of the same visit.
const quick = ({ kind }, darts) => kind === "dart" || (kind !== "saying" && passes(kind) && darts > 0);

// Where a call is said: on the "speaker", on the "screen", or nowhere, null. Then comes what Home
// Assistant says of the speaker, such as whether it has a voice for `words` at all, and whether any
// page speaks `aloud`, and `here` is whether this one can. So every page of a board comes to the same
// answer.
export function callPlace(call, { darts }, { on, delay, everything, words, aloud }, here) {
  const screen = here ? "screen" : null;
  if (!on) return screen;
  if (call.kind === "fanfare") return everything && delay <= USUAL ? "speaker" : screen;
  if (!words) return screen;
  if (lasts(call) || delay <= FAST) return "speaker";
  // Everybody waits for the word after a bust, so a screen says it at once.
  if (quick(call, darts) || delay > USUAL || (call.kind === "bust" && aloud)) return screen;
  return "speaker";
}

// Whether somebody throws already in the visit after the one that brought a call.
function late({ call, state }, now) {
  if (lasts(call) || !(now.darts > 0)) return false;
  if (now.told && state.told) return now.told.visit > state.told.visit;
  return now.player !== state.player || now.booked !== state.booked || now.darts < state.darts;
}

// Whether nobody needs a call any more, for what the board shows now.
const outdated = (item, now) => item.state !== null && (untrue(item, now) || passed(item, now) || late(item, now));

const patience = (items) => {
  const kinds = items.map(({ call, state }) => (lasts(call) ? "lasting" : quick(call, state?.darts) ? "fast" : "usual"));
  return Math.max(...kinds.map((kind) => PATIENCE[kind]));
};

// The plays of one board, one after the other. `play(items, sounds, until, counts)` asks Home Assistant
// for one that begins in time and returns its answer, with `told`, when only a saying is left of the
// words, `later`, the items that aren't ready yet, and `missing`, the places of the sounds that it
// doesn't have; whatever it waits for, `counts` says afterwards whether somebody still wants the play, or
// an item of it. `hush()` takes back what nobody has heard yet and returns whether it is `silent` now,
// `stops()` says whether the speaker can, and `yields()` whether the next play can take the place of one.
// `delay()` is how late it is heard, and `failed(items, why)` hears of the calls that it didn't play.
export class SpeakerTurns {
  constructor(host) {
    this.host = host;
    this.waiting = [];
    this.sounds = [];
    this.playing = null;
    // The last play as long as the band behind it goes on, where the next one takes its place.
    this.fading = null;
    this.gathering = null;
    this.hushing = null;
    // What the board shows.
    this.now = null;
  }

  // What a new state of the game means for what is said, and the calls that it brings, see
  // CallerQueue.follow. `cue(call)` returns the parts of a call.
  follow(state, { news, calls, cue }) {
    this.now = state;
    this.waiting = this.waiting.filter((item) => !outdated(item, state));
    const { playing } = this;
    // An undo takes back for good what a call told, also where the same comes again at once.
    for (const item of [playing, this.fading].flatMap((play) => play?.items ?? [])) {
      item.none ||= item.state !== null && (item.state.match !== state.match || untrue(item, state));
    }
    // Of a play that has come to its saying, only that is left.
    const left = playing?.items.filter((item) => Date.now() < playing.told || fills(item)) ?? [];
    if (left.length) {
      const wrong = left.some((item) => item.state !== null && untrue(item, state));
      // What is heard already is said to its end, unless it only was for the throw that came.
      const unheard = Date.now() < playing.heard || left.every(({ call }) => passes(call.kind));
      if (wrong || (unheard && left.every((item) => outdated(item, state)))) this.hush();
    }
    // The band ends when the next match begins, or as the last dart was none after all.
    const ended = ({ call: { victory } }) => victory !== undefined && (victory !== state.match || !isOver(state));
    if (this.fading?.ends > Date.now() && this.fading.items.some(ended)) this.fade();
    if (calls.length) this.make();
    for (const call of calls) this.waiting.push({ state, call, cue, facts: factsTold(news, call), at: Date.now() });
    if (calls.length) this.gather();
  }

  // A call that no state of a game brings, such as "Caller on".
  add(call, cue) {
    this.make();
    this.waiting.push({ state: null, call, cue, facts: [], at: Date.now() });
    this.gather();
  }

  // Whether somebody still wants to hear a play, or a call of it. It goes with whatever took it back, and a
  // call with an undo also where the speaker says it to its end.
  counts(playing, item) {
    return !playing.gone && !item?.none;
  }

  // Makes room for a call: whatever only fills a silence goes, also at the end of a play.
  make() {
    const { playing, waiting } = this;
    this.waiting = waiting.filter((item) => !fills(item));
    if (!playing || !(playing.items.some(fills) || waiting.some(fills))) return;
    if (playing.items.length && playing.items.every(fills)) this.hush();
    if (this.playing === playing && playing.heard < Infinity) this.wait(Math.min(playing.told, playing.spoken));
  }

  // When the next play begins. It doesn't wait for a crowd to be quiet nor for a saying, where it can
  // take their place on the speaker: then it begins once the caller has said what he had to.
  wait(told) {
    const { playing } = this;
    clearTimeout(playing.timer);
    playing.free = this.host.yields() && playing.items.length ? told + PAUSES.call : playing.ends;
    playing.timer = setTimeout(() => {
      this.playing = null;
      this.fading = playing;
      this.send();
    }, playing.free - Date.now());
  }

  // A sound of the show, with the next play. Returns how it goes on: `begins`, the promise of when
  // it is heard, false where it isn't, and stop(). Null where it would come too late.
  show(sound) {
    this.make();
    const until = Date.now() + Math.min(FILM.busy, FILM.all - this.host.delay());
    if (this.playing?.free > until) return null;
    const shown = { sound, until };
    shown.begins = new Promise((resolve) => (shown.heard = resolve));
    shown.stop = () => {
      this.sounds = this.sounds.filter((one) => one !== shown);
      const { playing } = this;
      if (!playing?.sounds.includes(shown) || playing.ends - Date.now() < REMNANT) return;
      // The words that it came with are said to their end.
      if (!playing.items.length || Date.now() >= playing.spoken) this.hush();
    };
    this.sounds.push(shown);
    this.gather();
    return shown;
  }

  gather() {
    this.gathering ??= setTimeout(() => {
      this.gathering = null;
      this.send();
    }, GATHER);
  }

  async send() {
    if (this.playing || this.gathering) return;
    const items = this.waiting.splice(0).filter(fresh);
    const sounds = this.sounds.splice(0);
    if (!items.length && !sounds.length) return;
    const never = Infinity;
    const playing = { items, sounds, heard: never, told: never, spoken: never, ends: never, free: never, gone: false };
    this.playing = playing;
    this.fading = null;
    const until = sounds.length ? Math.min(...sounds.map((shown) => shown.until)) : Date.now() + patience(items);
    const silent = sounds.length && setTimeout(() => this.playing === playing && this.alone(playing), until + FILM.answer - Date.now());
    await this.hushing;
    const answer = this.playing === playing ? await this.host.play(items, sounds, until, (item) => this.counts(playing, item)).catch(() => null) : null;
    clearTimeout(silent);
    const plays = this.playing === playing && answer?.played === true;
    const heard = new Promise((done) => plays && setTimeout(() => done(this.playing === playing), answer.delay));
    sounds.forEach((shown, index) => shown.heard(plays && !answer.missing?.includes(index) && heard));
    // Taken back meanwhile.
    if (this.playing !== playing) return;
    const later = answer?.later ?? [];
    playing.items = items.filter((item) => !later.includes(item));
    // Any other call takes the place of a saying, and so does whoever throws.
    const comes = this.waiting.length ? [] : later.filter((item) => !outdated(item, this.now));
    this.waiting.push(...comes);
    if (!plays) {
      const why = answer?.why ?? "error";
      this.playing = null;
      // The words didn't have to be that quick.
      if (sounds.length && TOO_LATE.includes(why)) this.waiting.unshift(...playing.items);
      else this.host.failed(playing.items.filter((item) => !outdated(item, this.now)), why);
      this.send();
      return;
    }
    const begins = Date.now() + answer.delay;
    const { told = never, spoken, length } = answer;
    Object.assign(playing, { heard: begins, told: begins + told, spoken: begins + spoken, ends: begins + length });
    // What comes by itself lets the crowd be heard, and is no older for that.
    for (const item of comes) item.at = playing.ends;
    if (comes.length) this.wait(playing.ends);
    else this.wait(this.waiting.length ? Math.min(playing.told, playing.spoken) : playing.spoken);
  }

  // Home Assistant is silent: the film begins without it, and the words try it once more, unless the
  // speaker may be saying them already.
  alone({ items, sounds }) {
    for (const shown of sounds) shown.heard(false);
    if (this.host.stops()) this.waiting.unshift(...items);
    this.hush();
  }

  // Takes back what plays, where the speaker can, and what hasn't begun yet; elsewhere it is said
  // to its end. Of several speakers, a quick one may still wait for the slowest: that one never
  // begins, and where the slowest can stop, nobody hears anything.
  hush() {
    const { playing } = this;
    const { heard } = playing;
    const ends = () => {
      playing.gone = true;
      this.drop();
      this.gather();
    };
    if (heard === Infinity || this.host.stops()) {
      ends();
      this.fade();
    } else if (Date.now() < heard) this.fade().then((answer) => answer?.silent && this.playing === playing && ends());
  }

  fade() {
    this.fading = null;
    this.hushing = this.host.hush().catch(() => null);
    return this.hushing;
  }

  drop() {
    clearTimeout(this.playing?.timer);
    this.playing = null;
    this.fading = null;
  }

  // Somebody switched the caller off, for everybody, or closed the last scoreboard of this page: what the
  // screen would still play along ends as well.
  mute() {
    for (const one of [this.playing, this.fading]) if (one) one.gone = true;
    this.clear();
  }

  // Nobody wants to hear anything any more.
  clear() {
    clearTimeout(this.gathering);
    this.gathering = null;
    for (const shown of this.sounds.splice(0)) shown.heard(false);
    this.waiting = [];
    this.drop();
  }
}

// A sound that the page made, as a file: one channel of 16 bits.
export function wavOf(buffer) {
  const { sampleRate: rate, length, numberOfChannels: count } = buffer;
  const channels = Array.from({ length: count }, (_, index) => buffer.getChannelData(index));
  const file = new DataView(new ArrayBuffer(44 + length * 2));
  const words = (at, text) => [...text].forEach((letter, index) => file.setUint8(at + index, letter.charCodeAt(0)));
  words(0, "RIFF");
  file.setUint32(4, 36 + length * 2, true);
  words(8, "WAVEfmt ");
  file.setUint32(16, 16, true);
  file.setUint16(20, 1, true);
  file.setUint16(22, 1, true);
  file.setUint32(24, rate, true);
  file.setUint32(28, rate * 2, true);
  file.setUint16(32, 2, true);
  file.setUint16(34, 16, true);
  words(36, "data");
  file.setUint32(40, length * 2, true);
  for (let index = 0; index < length; index += 1) {
    const value = channels.reduce((sum, data) => sum + data[index], 0) / count;
    file.setInt16(44 + index * 2, Math.max(-1, Math.min(1, value)) * 32767, true);
  }
  return file.buffer;
}

export const SILENT_SPEAKER = Object.freeze({
  chosen: false,
  names: [],
  controls: false,
  muted: false,
  on: false,
  everything: false,
  words: false,
  aloud: false,
  delay: 0,
  stops: false,
  yields: false,
  leads: false,
});
const UNKNOWN = "unknown_sound";
const crowdSound = async () => wavOf(await readyCrowd());
const ROAR = { sounds: [{ sound: crowdSound, volume: CROWD }] };
// What the scoreboards of a page can, each for itself.
const CAN = ["caller", "words", "sayings"];

// One cue sheet of several, one after the other, each as the desk has it, see desk.js, and the
// language and the pack of its words `about` it. `starts` is after how many parts of the voice each of
// them begins. The crowd does one thing at a time, so many milliseconds `ahead` of the words if it
// groans, and a `victory` has all of it.
export function sheetOf(cues) {
  const all = { voice: [], voice_at: 0, sounds: [], about: {}, starts: [] };
  for (const { voice = [], voice_at = 0, ahead = 0, sounds = [], victory = false, beside, ...about } of cues) {
    const { length } = all.voice;
    const sounding = sounds.length && (!all.sounds.length || victory);
    const waits = voice_at + (sounding || beside ? ahead : 0);
    all.starts.push(length);
    if (length) all.voice[length - 1].rest_after += waits;
    else all.voice_at = waits;
    const rests = (index) => (index < voice.length - 1 ? PAUSES.part : PAUSES.call);
    all.voice.push(...voice.map((part, index) => ({ rest_after: rests(index), ...part })));
    if (voice.length) all.about = about;
    if (sounding) all.sounds = sounds.map(({ after = 0, ...sound }) => (after + length ? { ...sound, after: after + length } : sound));
  }
  return all;
}

// The speaker of one board, for all of its scoreboards on this page.
class PageSpeaker {
  constructor(board) {
    this.board = board;
    this.told = SILENT_SPEAKER;
    this.cards = new Map();
    this.hass = null;
    // What Home Assistant was asked last, and what ends its answers.
    this.asked = null;
    this.stopping = null;
    this.again = null;
    this.connection = null;
    // The names of the sounds that this page has brought, by what makes them.
    this.brought = new WeakMap();
    // The moments whose sound is on its way, as another card of the page may show them, too.
    this.shown = new Map();
    this.turns = new SpeakerTurns({
      play: (...what) => this.play(...what),
      hush: () => this.ask({ type: "homedarts/speaker_hush" }),
      stops: () => this.told.stops,
      yields: () => this.told.yields,
      delay: () => this.told.delay,
      failed: (items, why) => this.failed(items, why),
    });
  }

  // What the speaker didn't say, this page can. Where it was too late there, as another board has the
  // speaker for so long, only what a leg or a match brought is still news, or what has just happened.
  failed(items, why) {
    const news = ({ call, at }) => !TOO_LATE.includes(why) || lasts(call) || Date.now() - at <= FAST;
    [...this.cards].find(([, { caller }]) => caller)?.[0].alone(items.filter(news));
  }

  ask(message) {
    return this.hass.callWS({ ...message, device_id: this.board });
  }

  // Whether Home Assistant hasn't said yet what the speakers of the board do.
  get waits() {
    return this.asked !== null && this.told === SILENT_SPEAKER;
  }

  // A scoreboard comes, or something about it changed. All of them share one line to Home Assistant,
  // which hears what they can do together.
  come(card, hass, can) {
    this.cards.set(card, can);
    this.hass = hass;
    const { connection } = hass;
    if (typeof connection?.subscribeMessage !== "function") return;
    if (this.connection !== connection) {
      this.connection?.removeEventListener?.("ready", this.back);
      connection.addEventListener?.("ready", this.back);
      this.connection = connection;
    }
    this.listen();
  }

  // Each page tells Home Assistant once what it can, and again when that has changed.
  listen(wait = ASKS.first) {
    const can = Object.fromEntries(CAN.map((what) => [what, [...this.cards.values()].some((one) => one[what])]));
    const sound = callerAudio.unlocked;
    const visible = document.visibilityState !== "hidden";
    const message = { type: "homedarts/speaker", device_id: this.board, ...can, sound, visible };
    const asked = JSON.stringify(message);
    if (this.asked === asked) return;
    this.asked = asked;
    clearTimeout(this.again);
    const hears = (told) => {
      if (this.asked === null) return;
      const muted = told.muted && !this.told.muted;
      this.told = told;
      if (muted) this.turns.mute();
      else if (!told.leads) this.turns.clear();
      for (const one of [...this.cards.keys()]) one.heard(muted);
    };
    const line = this.stop().then(() => this.connection.subscribeMessage(hears, message, { resubscribe: false }));
    this.stopping = line.catch(() => {
      // Home Assistant may still be starting. An integration of before the speakers never answers.
      if (this.asked === asked) {
        this.again = setTimeout(() => {
          this.asked = "";
          this.listen(Math.min(ASKS.last, wait * 2));
        }, wait);
      }
      return null;
    });
  }

  // Home Assistant is there again, and knows nothing of the line of before, whose number may be that
  // of another one by now.
  back = () => {
    if (this.asked === null) return;
    this.stopping = null;
    this.asked = "";
    this.listen();
  };

  leave(card) {
    this.cards.delete(card);
    if (this.cards.size) return;
    this.asked = null;
    clearTimeout(this.again);
    this.connection?.removeEventListener?.("ready", this.back);
    this.connection = null;
    this.stop();
    this.told = SILENT_SPEAKER;
    this.turns.mute();
  }

  // The answers of before end first, so that this page never takes the lead from itself.
  async stop() {
    const { stopping } = this;
    this.stopping = null;
    endQuietly(await stopping);
  }

  // -- what it plays -------------------------------------------------------------

  async play(items, sounds, until, counts = () => true) {
    const calls = items.map(({ call }) => call);
    const cues = await Promise.all(items.map(({ call, cue }, index) => (call.kind === "fanfare" ? ROAR : cue(call, calls.slice(0, index)))));
    const later = items.filter((_, index) => cues[index].later);
    const { voice, voice_at, sounds: behind, about, starts } = sheetOf(cues);
    const saying = items.findIndex((item) => fills(item) && !later.includes(item));
    // The sound of a film takes the place of the crowd and the band, as on the screen.
    const wanted = sounds.length ? sounds.map(({ sound }) => ({ sound })) : behind;
    const send = async () => {
      const heard = await Promise.all(wanted.map(({ sound, ...how }) => this.source(sound ?? how).then((from) => from && { ...how, ...from })));
      const there = heard.filter(Boolean);
      // An engine took its time for a sentence, and meanwhile somebody threw.
      if (!counts()) return { played: false, why: "late" };
      if (!voice.length && !there.length) return { played: false, why: "silent", later };
      const start_by = Math.max(0, until - Date.now());
      const { missing = [], ...answer } = await this.ask({ type: "homedarts/speaker_play", voice, voice_at, sounds: there, start_by, ...about });
      const lost = missing.map((index) => there[index]);
      Object.assign(answer, { later, missing: [...heard.keys()].filter((index) => !heard[index] || lost.includes(heard[index])) });
      if (!answer.played) return answer;
      const { delay, said = [] } = answer;
      const before = starts.map((parts) => said[parts - 1] ?? 0);
      cues.forEach(({ beside }, index) => beside?.(delay, before[index], said.slice(starts[index], starts[index + 1]), () => counts(items[index])));
      return saying < 0 ? answer : { ...answer, told: before[saying] };
    };
    try {
      return await send();
    } catch (error) {
      if (error?.code !== UNKNOWN) throw error;
      // Home Assistant has started anew, or needed the room.
      this.brought = new WeakMap();
      return send();
    }
  }

  // Where Home Assistant finds a sound: one that came with it by its name, a film by its address
  // there, and any other one is brought, once. A sound that can't be had is none, and the rest is played without it.
  async source(sound) {
    if (sound.file) return { file: sound.file };
    if (sound.address) return { file: new URL(sound.address, window.location.href).pathname };
    if (!this.brought.has(sound)) this.brought.set(sound, this.bring(sound));
    const name = await this.brought.get(sound);
    if (name === null) this.brought.delete(sound);
    return name && { brought: name };
  }

  async bring(sound) {
    try {
      const body = await sound();
      const answer = await this.hass.fetchWithAuth(`/api/homedarts/speaker/bring/${this.board}`, { method: "POST", body });
      return answer.ok ? (await answer.json()).sound : null;
    } catch {
      return null;
    }
  }

  // The crowd is there before the first 180 is.
  ready() {
    if (this.told.leads && this.told.on && this.told.everything) this.source(crowdSound);
  }

  // Somebody has heard enough of what it says.
  silence() {
    return this.ask({ type: "homedarts/speaker_hush" }).catch(() => {});
  }

  // The sound of a big moment, where it goes to the speaker: what makes it, and what tells one
  // moment from the next. Returns `begins`, the promise of the moment in which it is heard, with
  // which the picture begins, and stop(). Null where the screen has it for itself.
  show(sound, key) {
    const { on, everything, delay, leads } = this.told;
    if (!sound || !on || !everything || delay > USUAL) return null;
    // Nobody jokes behind it.
    callerVoice.sounded = Date.now();
    if (!leads) return { begins: new Promise((done) => setTimeout(() => done(true), delay + ON_THE_WAY)), stop() {} };
    const known = this.shown.get(key);
    if (known) return known;
    const shown = this.turns.show(sound);
    if (!shown) return null;
    this.shown.clear();
    this.shown.set(key, shown);
    return shown;
  }
}

// Nothing waits for the end of a line, and Home Assistant may be gone by then: it has forgotten it anyway.
async function endQuietly(end) {
  try {
    await end?.();
  } catch {
    // See above.
  }
}

const speakers = new Map();

export function speakerOf(board) {
  if (!speakers.has(board)) speakers.set(board, new PageSpeaker(board));
  return speakers.get(board);
}
