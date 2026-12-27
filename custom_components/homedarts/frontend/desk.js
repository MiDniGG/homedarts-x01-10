/*
 * The desk of the show: what sounds behind the caller, when, and how loud. It plays a cue sheet, in
 * milliseconds and with its volumes from 0 to 1:
 *
 *   { voice: [part, …], voice_at, sounds: [{ file, volume, at, after, lasts }, …] }
 *
 * The voice begins `voice_at` after the sheet, and its parts come one after the other, each with the
 * `rest_after` that it asks for. A sound begins `at` after the sheet, or after the end of a part of the
 * voice, counted from 1. Nobody knows how long a part lasts before it is said, so whatever belongs to the
 * end of a word says so. One that `lasts` has faded out by then, and the others play to their end.
 *
 * Before each word, everything behind it gets quiet, and not once it is heard: the first syllable would be
 * lost. After the last word it comes back.
 */

// How much is left of what sounds behind the caller. It takes so many milliseconds to get quiet before he
// speaks, waits so many after him, as after a call that was cut off the next one begins, and needs so many to
// come back.
export const BEHIND = 0.2;
export const ROOM = 320;
const HOLD = 200;
const BACK = 580;
// A sound that comes so much later than it should, in milliseconds, is not heard at all.
const OVERDUE = 500;
// A bed that breaks off, within so many seconds: at once, without a click.
const SNAP = 0.03;
// How long a bed lies there at most, in milliseconds, whatever happens at the board, and how many seconds it
// then takes to go. No news makes it any longer.
const LASTS = 90_000;
const GOES = 4;
// The last moment of a sound that doesn't play to its end, in which it fades, in milliseconds.
const FADES = 600;
// The limiter lets everything through that is quieter than this, in dB, and holds the rest down. By its rules, it
// makes up for that and gets louder by six tenths of what a full tone loses in it, which nobody wants here.
const LIMIT = { threshold: -6, knee: 0, ratio: 12 };
const MAKES_UP = 10 ** ((-0.6 * LIMIT.threshold * (1 - 1 / LIMIT.ratio)) / 20);

const wait = (time) => new Promise((done) => setTimeout(done, time));

export class Desk {
  // `context()` is the audio of the page, null as long as it has none, and `load(file)` brings a sound,
  // decoded, or fails.
  constructor({ context, load }) {
    this.context = context;
    this.load = load;
    this.out = null;
    // What sounds now or in a moment, the bed among it, and what ends the bed in the end.
    this.sounding = new Set();
    this.lies = null;
    this.lying = null;
    this.rests = null;
    // Whoever clears the desk begins a new round: what waits for its moment is gone.
    this.round = 0;
    // Until when somebody speaks, on the clock of the audio, and what sounds behind him is quiet.
    this.until = 0;
    // How loud the caller is, whom everything here follows.
    this.volume = 1;
  }

  get now() {
    return this.context()?.currentTime ?? 0;
  }

  // Everything goes through one hand, and through a limiter: a crowd, a drum and a voice at once are more than
  // a tablet can play.
  way(context) {
    if (this.out?.context !== context) {
      const [out, limit, all] = [context.createGain(), context.createDynamicsCompressor(), context.createGain()];
      for (const [name, value] of Object.entries(LIMIT)) limit[name].value = value;
      out.gain.value = this.until > this.now ? BEHIND : 1;
      all.gain.value = this.volume / MAKES_UP;
      out.connect(limit);
      limit.connect(all);
      all.connect(context.destination);
      this.out = { context, gain: out.gain, all: all.gain, node: out };
    }
    return this.out.node;
  }

  // As loud as the caller, from 0 to 1, also what sounds already.
  loud(volume) {
    if (volume === this.volume) return;
    this.volume = volume;
    this.out?.all.setTargetAtTime(volume / MAKES_UP, this.out.context.currentTime, 0.05);
  }

  // Turns everything to a level, in so many milliseconds and after a delay.
  turn(level, time, delay = 0) {
    if (!this.out) return;
    const { context, gain } = this.out;
    gain.cancelScheduledValues(context.currentTime);
    gain.setTargetAtTime(level, context.currentTime + delay / 1000, time / 3000);
  }

  // Plays a cue sheet and returns once its voice is through. `say(part, index)` says a part of the voice and
  // returns the promise of its end: false where nobody wants to hear the rest.
  async play({ voice, voice_at: begins = 0, sounds }, say, volume = 1) {
    const { round } = this;
    const start = (after) => {
      const due = round === this.round ? sounds.filter((one) => (one.after ?? 0) === after) : [];
      for (const one of due) this.begin(one, volume);
    };
    start(0);
    await wait(Math.max(0, begins - ROOM));
    for (const [index, part] of voice.entries()) {
      if ((await say(part, index)) === false) return;
      start(index + 1);
      if (part.rest_after) await wait(Math.max(0, part.rest_after - ROOM));
    }
  }

  // A sound of a sheet, or the bed with `loop`, the seconds in which it goes round. Returns what plays, or null.
  async begin({ file, volume: share = 1, at = 0, loop = null, rises = 0, lasts = null }, volume) {
    const { round } = this;
    this.loud(volume);
    const context = this.context();
    const asked = Date.now();
    const buffer = context && (await this.load(file).catch(() => null));
    const late = Date.now() - asked - at;
    if (!buffer || late > OVERDUE || round !== this.round || context.state !== "running") return null;
    const [source, gain] = [context.createBufferSource(), context.createGain()];
    source.buffer = buffer;
    source.connect(gain);
    gain.connect(this.way(context));
    const when = context.currentTime + Math.max(0, -late) / 1000;
    gain.gain.value = rises ? 0 : share;
    if (rises) gain.gain.setTargetAtTime(share, when, rises / 3);
    const sound = { source, gain, stop: (seconds) => this.end(sound, seconds) };
    if (loop) {
      // The file has a little more of it at both ends, see tools/sounds/make.mjs.
      const from = (buffer.duration - loop) / 2;
      Object.assign(source, { loop: true, loopStart: from, loopEnd: from + loop });
      source.start(when, from);
    } else source.start(when);
    if (lasts && !loop) {
      gain.gain.setTargetAtTime(0, when + (lasts - FADES) / 1000, FADES / 4000);
      source.stop(when + lasts / 1000);
    }
    source.onended = () => {
      gain.disconnect();
      this.sounding.delete(sound);
      if (this.lies === sound) this.lies = null;
    };
    this.sounding.add(sound);
    return sound;
  }

  end(sound, seconds) {
    const { now } = this;
    const { source, gain } = sound;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, seconds / 4);
    source.stop(now + seconds);
    this.sounding.delete(sound);
  }

  // The bed under the end of a match, which goes round and round until it goes, or for as long as it may.
  // Returns the promise of whether it sounds, also where it lies there already or is on its way.
  bed(sound, volume) {
    if (!this.lies) this.lying = this.lay(sound, volume);
    return this.lying;
  }

  async lay(sound, volume) {
    // It still counts as there while it goes, so that it can break off in the middle of that.
    clearTimeout(this.rests);
    this.rests = setTimeout(() => this.lies?.stop?.(GOES), sound.lasts ?? LASTS);
    const lies = (this.lies = {});
    const plays = await this.begin(sound, volume);
    if (this.lies === lies) this.lies = plays;
    else plays?.stop(SNAP);
    return plays !== null && this.lies === plays;
  }

  // The bed goes; without a time of its own it breaks off, in the middle of a note. Returns whether one was there.
  lift(seconds = SNAP) {
    clearTimeout(this.rests);
    const { lies } = this;
    this.lies = null;
    lies?.stop?.(seconds);
    return Boolean(lies);
  }

  // The caller is about to speak: whatever sounds gets quiet. Returns the promise of the moment in which he can
  // begin, null where he can at once.
  room() {
    const waits = this.sounding.size > 0 && this.until <= this.now;
    this.until = Infinity;
    this.turn(BEHIND, ROOM);
    return waits ? wait(ROOM) : null;
  }

  // He is through, and unless he goes on, it comes back.
  back() {
    this.until = this.now + HOLD / 1000;
    this.turn(1, BACK, HOLD);
  }

  // Nothing of it any more, also of what was to come; what is heard fades within so many seconds.
  clear(seconds = 0.3) {
    this.round += 1;
    this.lift(seconds);
    for (const sound of [...this.sounding]) sound.stop(seconds);
  }
}
