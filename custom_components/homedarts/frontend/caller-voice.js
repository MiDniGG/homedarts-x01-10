/*
 * How the caller speaks: the sound of the page, which wants a tap, the browser's own voice, the
 * sounds of a voice pack and the crowd after a 180. What it says is in caller.js, and whose turn
 * it is in caller-queue.js.
 */

import { CallerQueue } from "./caller-queue.js";
import { makeCrowd } from "./crowd.js";
import { BEHIND, Desk } from "./desk.js";
import { keepHere, keptHere } from "./page.js";

// The sound of the page ---------------------------------------------------------

// One audio context for every card; browsers allow sound only after a tap. `wanted` says that
// somebody switched the sound on here before the page was loaded, null until a card asks;
// `waits`, that the browser wants another tap for it; and `voice`, whether the browser has a
// voice of its own, null as long as nobody knows.
export const callerAudio = { unlocked: false, context: null, wanted: null, waits: false, voice: null };

// What this device keeps: whether somebody wants the sound, and that it told of its poor voice.
export const SOUND = "homedarts-sound";
const ROBOT = "homedarts-robot";
// Within this time, a browser that lets a page sound without a tap has done so, in milliseconds.
const SETTLED = 800;
let settling;

// Every card of the page shows whether the sound is on.
const tell = () => window.dispatchEvent(new CustomEvent("homedarts-sound"));

// Browsers start and resume sound only after a tap; one that still refuses says so in vain,
// as the next tap asks again.
export const resumeCaller = () => callerAudio.context?.resume?.()?.catch?.(() => {});

function soundContext() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!callerAudio.context && Context) callerAudio.context = new Context();
  return callerAudio.context;
}

function unlock() {
  clearTimeout(settling);
  Object.assign(callerAudio, { unlocked: true, wanted: false, waits: false });
  findVoice();
}

function mute() {
  clearTimeout(settling);
  Object.assign(callerAudio, { unlocked: false, wanted: false, waits: false });
  silenceCaller();
  tell();
}

// Turns the sound of the page on or off, with the tap that browsers want for it. The device
// remembers it: what somebody switched off stays off.
export function switchSound(on) {
  keepHere(SOUND, on ? "on" : "off");
  if (!on) {
    mute();
    return;
  }
  soundContext();
  resumeCaller();
  unlock();
  tell();
}

// Whoever mutes the caller on this device means every tab of it.
const mutedElsewhere = ({ key, newValue }) => {
  if (key === SOUND && newValue === "off") mute();
};

// The tap for which the sound has waited. Returns whether it is back: somebody may have muted it
// meanwhile, where this tab didn't hear of it.
export function soundTapped() {
  if (!callerAudio.wanted) return false;
  if (keptHere(SOUND) === "on") switchSound(true);
  else mute();
  return callerAudio.unlocked;
}

// Whoever switched the sound on here has it again after the page was loaded anew: at once where
// the browser allows that, as a kiosk can, or on a page that somebody has tapped already, and
// otherwise with the next tap, see waits. A page that nobody sees waits until somebody does.
export function restoreSound() {
  if (callerAudio.unlocked || callerAudio.wanted !== null || document.visibilityState === "hidden") return;
  callerAudio.wanted = keptHere(SOUND) === "on";
  if (!callerAudio.wanted) return;
  const context = soundContext();
  const sounds = () => {
    if (!callerAudio.wanted || context?.state !== "running") return;
    unlock();
    tell();
  };
  context?.addEventListener("statechange", sounds);
  resumeCaller();
  sounds();
  if (!callerAudio.wanted) return;
  settling = setTimeout(() => {
    callerAudio.waits = true;
    tell();
  }, SETTLED);
}

// A tablet that slept, or a phone call in between, can leave the audio context suspended:
// the recorded calls and the fanfare then stay silent. It goes on as the page shows again,
// or at the latest with the next tap, where the browser wants one.
export function wakeCaller() {
  const { unlocked, context } = callerAudio;
  // iOS calls it interrupted.
  if (!unlocked || !["suspended", "interrupted"].includes(context?.state) || document.visibilityState === "hidden") return;
  resumeCaller();
}

// The browser's voice ------------------------------------------------------------

// The voices that a device brings, by what their names say of them, the best first: those that
// sound like a person, and at the end the robot of a small computer with Linux.
const GRADES = [/premium|natural|neural|siri/i, /enhanced|erweitert|améliorée|mejorada|verbeterd/i];
const ROBOTS = /espeak/i;
const spoken = (lang) => String(lang).toLowerCase().replace("_", "-");
const called = (voice) => `${voice.name} ${voice.voiceURI}`;

function voicesOf(lang) {
  const own = spoken(lang).split("-")[0];
  const voices = window.speechSynthesis?.getVoices?.() ?? [];
  return voices.filter((voice) => spoken(voice.lang).split("-")[0] === own);
}

// A voice of the device that is better than the one the browser would take, or null. One that
// sends the words to the internet is nobody's choice but the user's, and the one that the user
// chose in the system comes first among equals.
export function bestVoice(lang) {
  const local = voicesOf(lang).filter((voice) => voice.localService);
  const near = [...local.filter((voice) => voice.default), ...local.filter((voice) => spoken(voice.lang) === spoken(lang)), ...local];
  for (const grade of GRADES) {
    const found = near.find((voice) => grade.test(called(voice)));
    if (found) return found;
  }
  return null;
}

// Whether the device speaks this language like a robot only, told once.
export function robotVoice(lang) {
  const voices = voicesOf(lang);
  if (!voices.length || !voices.every((voice) => ROBOTS.test(called(voice))) || keptHere(ROBOT)) return false;
  keepHere(ROBOT, "told");
  return true;
}

// How often and how long to look for the voices of the browser, which come a moment after the
// page, in milliseconds.
const LOOK = 250;
const LOOKS = 12;

// Whether the browser can say words at all. The WebView of Android has no speech, and a computer
// with Linux may have no voice for it; then nothing would be heard, and nobody would know why.
async function findVoice() {
  const speech = window.speechSynthesis;
  const speaks = Boolean(speech) && typeof SpeechSynthesisUtterance !== "undefined";
  const known = () => callerAudio.voice || typeof speech.getVoices !== "function" || speech.getVoices().length > 0;
  for (let look = 0; speaks && look < LOOKS && !known(); look += 1) await new Promise((done) => setTimeout(done, LOOK));
  callerAudio.voice = speaks && known();
  // Some browsers bring their voices only once they have fetched them.
  if (speaks && !callerAudio.voice) speech.addEventListener?.("voiceschanged", findVoice, { once: true });
  tell();
}

// Words in the browser's voice, in the language of the card; nothing without a voice.
export function utter(text, lang, volume = 1, { rate, pitch } = {}) {
  const speech = window.speechSynthesis;
  if (!text || !speech || typeof SpeechSynthesisUtterance === "undefined") return null;
  const utterance = new SpeechSynthesisUtterance(text);
  // The words are those of the card's language, so the voice must be too.
  utterance.lang = lang;
  // The voice of a browser gets no louder than it is.
  utterance.volume = Math.min(1, volume);
  if (rate) Object.assign(utterance, { rate, pitch });
  const voice = bestVoice(lang);
  if (voice) utterance.voice = voice;
  // A browser that speaks has a voice, also one that lists none.
  utterance.onstart = () => {
    if (callerAudio.voice) return;
    callerAudio.voice = true;
    tell();
  };
  // Browsers forget an utterance that nobody holds, and never tell its end.
  callerVoice.words = utterance;
  speech.speak(utterance);
  return utterance;
}

// How much longer than its words a call may take before the next one comes anyway, and how often
// to look whether a browser that doesn't tell the end has fallen silent, in milliseconds.
const SPEECH_GRACE = 3000;
const SPEECH_PER_CHARACTER = 120;
const LISTEN = 200;

export function sayWords(text, lang, volume, tone) {
  callerVoice.cheering?.quiet();
  const utterance = utter(text, lang, volume, tone);
  if (!utterance) return null;
  const speech = window.speechSynthesis;
  return new Promise((resolve) => {
    const until = Date.now() + SPEECH_GRACE + text.length * SPEECH_PER_CHARACTER;
    let began = false;
    const watch = setInterval(() => {
      if ((began && speech.speaking === false) || Date.now() >= until) done();
      began ||= speech.speaking === true;
    }, LISTEN);
    const playing = {};
    const done = () => {
      clearInterval(watch);
      if (callerVoice.playing === playing) callerVoice.playing = null;
      resolve();
    };
    playing.stop = done;
    callerVoice.playing = playing;
    Object.assign(utterance, { onend: done, onerror: done });
  });
}

// The sounds of a pack -----------------------------------------------------------

// `sounds` are the decoded ones, kept for the next calls; `files` those that came ahead of their
// call, as Home Assistant sent them, and `ahead` who brings them for each pack. `playing` is what
// plays now, `rest` until when on the clock of the audio context, `cheering` the crowd, and
// `sounded` when a film or a skin had a sound for a moment last. Whatever ends a call begins a
// new round.
export const callerVoice = {
  round: 0,
  sounds: new Map(),
  files: new Map(),
  ahead: new Map(),
  playing: null,
  rest: 0,
  words: null,
  crowd: null,
  cheering: null,
  // The sounds of the show.
  show: new Map(),
  // How often a dart silenced it.
  hushed: 0,
  sounded: 0,
  // What holds the peaks of a caller down who is louder than his recordings, see wayOut.
  limiter: null,
};
// The decoded sounds kept, the most recent last.
const KEPT_SOUNDS = 64;
// How much longer than its sound a part of a call may take before the next one comes anyway, as
// when a suspended audio context never ends a sound.
const SOUND_GRACE = 1000;
// A sound that hasn't come by then leaves its call to the browser's voice, in milliseconds; where
// there is no such voice, a score or a result waits longer than what is over with the next dart.
const SOUND_WAIT = 1200;
export const SOUND_PATIENCE = 8000;

// A call of several sounds is one sentence: each sound is played from its first tone to its
// last, whatever silence the file has around them, and the next one comes after the short
// pause of a comma. The next call waits as long as between two sentences.
export const COMMA = 0.12;
export const FULL_STOP = 0.35;
// Whatever is quieter than a hundredth of the loudest tone is silence, and the seconds kept of
// it, so that no consonant is cut off.
const SILENCE = 0.01;
const KEEP_BEFORE = 0.01;
const KEEP_AFTER = 0.04;
// How loud the sounds of a pack that HomeDarts recorded are, as the root mean square of their
// tones: engines speak one word louder than the next. A pack from elsewhere keeps the loudness
// its maker gave it. No sound gets louder than it can without distortion.
const LOUDNESS = 0.12;
const LOUDEST = 0.98;

// A sound that is cut off fades out within so many seconds: one that just stops clicks, and one
// that fades sounds like somebody who falls silent.
const CUT = 0.12;

// The caller can be louder than the recordings of a pack: a volume of 2 adds 14 decibels. The peaks of most of
// them are as loud as a sound can be already, so a limiter holds those down, and what is heard gets louder by
// about five. By its rules, it makes up for that by six tenths of what a full tone loses in it, which is taken
// away again.
const VOICE_LOUDER = Math.log2(10 ** (14 / 20));
const VOICE_LIMIT = { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.04 };
const VOICE_MAKES_UP = 10 ** ((-0.6 * VOICE_LIMIT.threshold * (1 - 1 / VOICE_LIMIT.ratio)) / 20);

// Where the sounds of a pack go: at a volume of up to 1 straight to the device, beyond it through the limiter.
function wayOut(context, volume) {
  if (volume <= 1) return context.destination;
  if (callerVoice.limiter?.context !== context) {
    const [limit, trim] = [context.createDynamicsCompressor(), context.createGain()];
    for (const [name, value] of Object.entries(VOICE_LIMIT)) limit[name].value = value;
    trim.gain.value = 1 / VOICE_MAKES_UP;
    limit.connect(trim);
    trim.connect(context.destination);
    callerVoice.limiter = { context, node: limit };
  }
  return callerVoice.limiter.node;
}

// Where a decoded sound begins and ends, in seconds, and how much louder it has to be played.
export function soundShape(buffer) {
  const { sampleRate, length } = buffer;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
  let peak = 0;
  for (const data of channels) for (const value of data) peak = Math.max(peak, Math.abs(value));
  if (!peak) return { from: 0, length: length / sampleRate, gain: 1 };
  const loud = (index) => channels.some((data) => Math.abs(data[index]) > peak * SILENCE);
  let first = 0;
  while (!loud(first)) first += 1;
  let last = length - 1;
  while (!loud(last)) last -= 1;
  let sum = 0;
  for (const data of channels) for (let index = first; index <= last; index += 1) sum += data[index] ** 2;
  const mean = Math.sqrt(sum / channels.length / (last - first + 1));
  const from = Math.max(0, first / sampleRate - KEEP_BEFORE);
  const end = Math.min(length / sampleRate, (last + 1) / sampleRate + KEEP_AFTER);
  return { from, length: end - from, gain: Math.min(LOUDNESS / mean, LOUDEST / peak) };
}

const oneOf = (list) => list[Math.floor(Math.random() * list.length)];

// One of the files of a key, at random, as darts-caller plays them, of those that are here already.
export function soundUrl(urls) {
  const here = urls.filter((url) => callerVoice.files.has(url));
  return oneOf(here.length ? here : urls);
}

async function fetchSound(url, fetch) {
  const response = await fetch(url);
  if (!response.ok) throw Object.assign(new Error(`${url}: ${response.status}`), { status: response.status });
  return response.arrayBuffer();
}

// Decoding takes the data away, so what came ahead is copied for it.
const soundData = async (url, fetch) => callerVoice.files.get(url)?.slice(0) ?? fetchSound(url, fetch);

// A sound decoded for the audio context, with its shape; one that failed is asked for again
// next time.
export function loadSound(url, fetch, context) {
  const kept = callerVoice.sounds;
  const sound =
    kept.get(url) ??
    soundData(url, fetch)
      .then((data) => context.decodeAudioData(data))
      .then((buffer) => ({ buffer, ...soundShape(buffer) }));
  kept.delete(url);
  kept.set(url, sound);
  sound.catch(() => kept.delete(url));
  for (const old of [...kept.keys()].slice(0, -KEPT_SOUNDS)) kept.delete(old);
  return sound;
}

// How much comes ahead of the calls, in bytes, and how much for somebody who pays for each of them.
const AHEAD = 16_000_000;
const THRIFTY = 3_000_000;
function most() {
  const { saveData, type } = navigator.connection ?? {};
  return saveData || type === "cellular" ? THRIFTY : AHEAD;
}

// Brings the files that the next calls may need while nobody speaks, one after the other: a call
// then neither waits for the Wi-Fi nor goes to another voice for a hole in it. For each pack,
// whoever asks last is served, and the files of earlier games make room. Without an answer of Home
// Assistant, the next game asks again.
export async function loadAhead(pack, urls, fetch) {
  const { ahead, files } = callerVoice;
  const mine = {};
  ahead.set(pack, mine);
  const wanted = new Set(urls);
  const full = () => [...files.values()].reduce((sum, { byteLength }) => sum + byteLength, 0) >= most();
  for (const url of wanted) {
    if (files.has(url)) continue;
    await callerTurns.quiet();
    if (ahead.get(pack) !== mine || !callerAudio.unlocked) return;
    for (const old of [...files.keys()].filter((one) => !wanted.has(one))) if (full()) files.delete(old);
    if (full()) return;
    const data = await fetchSound(url, fetch).catch(({ status }) => status);
    if (data === undefined) return;
    if (typeof data !== "number") files.set(url, data);
  }
}

// Once a file of a sound with several was played, another one takes its place: the next 180 sounds
// different, and is here in time all the same.
export async function nextSound(urls, played, fetch) {
  const { files } = callerVoice;
  const others = urls.filter((url) => url !== played);
  if (!others.length || !files.has(played)) return;
  const url = oneOf(others);
  await callerTurns.quiet();
  const data = callerAudio.unlocked && (files.get(url) ?? (await fetchSound(url, fetch).catch(() => null)));
  if (!data) return;
  files.delete(played);
  files.set(url, data);
}

// Sounds that follow each other, on the clock of the audio context, so that no pause between
// them is longer than it should be, however busy the device is. A volume above 1 is louder than the files.
export function playSounds(sounds, context, even, volume = 1) {
  let at = Math.max(context.currentTime, callerVoice.rest);
  const [begins, gains] = [[], []];
  const level = volume > 1 ? volume ** VOICE_LOUDER : volume;
  const sources = sounds.map((sound) => {
    const source = context.createBufferSource();
    source.buffer = sound.buffer;
    const gain = context.createGain();
    gain.gain.value = (even ? sound.gain : 1) * level;
    gains.push(gain);
    source.connect(gain);
    gain.connect(wayOut(context, volume));
    source.start(at, sound.from, sound.length);
    begins.push(at);
    at += sound.length + COMMA;
    return source;
  });
  callerVoice.rest = at - COMMA + FULL_STOP;
  const silence = () => {
    // The clock of a context that sleeps stands still, and nothing on it would fade.
    const running = context.state === "running";
    if (running) for (const { gain } of gains) gain.setTargetAtTime(0, context.currentTime, CUT / 4);
    for (const source of sources) source.stop(running ? context.currentTime + CUT : 0);
  };
  const playing = {};
  callerVoice.playing = playing;
  const wait = (at - context.currentTime) * 1000 + SOUND_GRACE;
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      if (callerVoice.playing === playing) callerVoice.playing = null;
      resolve();
    };
    // While a tablet sleeps, the clock of its audio context stands still, and what was put on
    // it would all be read out when it wakes: a call that is late is over.
    const timer = setTimeout(() => {
      callerVoice.rest = 0;
      playing.stop();
    }, wait);
    playing.stop = () => {
      silence();
      done();
    };
    // Ends with the sound that is heard now; before the first one, with that.
    playing.shorten = () => {
      const last = Math.max(0, begins.filter((begin) => begin <= context.currentTime).length - 1);
      sources[sources.length - 1].onended = null;
      for (const source of sources.slice(last + 1)) source.stop(0);
      sources[last].onended = done;
      callerVoice.rest = begins[last] + sounds[last].length + FULL_STOP;
    };
    sources[sources.length - 1].onended = done;
  });
}

// The parts of a call, its sounds in a row together.
function runs(parts) {
  const found = [];
  for (const part of parts) {
    const before = found[found.length - 1];
    if (part.url && before?.sounds) before.sounds.push(part);
    else found.push(part.url ? { sounds: [part] } : part);
  }
  return found;
}

const inTime = (loading, wait) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The sound is late")), wait);
    loading.finally(() => clearTimeout(timer)).then(resolve, reject);
  });

// One call of a pack: its sounds one after the other, a name without a sound in the browser's
// voice. A sound that does not load in time leaves the whole call to the browser's voice; one the
// browser cannot play ends the call, and the next one still comes. `even` gives every sound
// the same loudness.
export async function playCall(parts, words, { round, lang, fetch, context, even = false, volume = 1, wait = SOUND_WAIT }) {
  let plan;
  try {
    const load = async (part) => (part.url ? { ...part, ...(await loadSound(part.url, fetch, context)) } : part);
    plan = await inTime(Promise.all(parts.map(load)), wait);
  } catch {
    plan = [{ text: words }];
  }
  try {
    for (const part of runs(plan)) {
      if (round !== callerVoice.round) return;
      callerVoice.cheering?.quiet();
      await (part.sounds ? playSounds(part.sounds, context, even, volume) : sayWords(part.text, lang, volume));
    }
  } catch {
    // Nothing more of this call.
  }
}

// The crowd ----------------------------------------------------------------------

// How loud it is beside a voice of full volume.
export const CROWD = 0.9;
// So many milliseconds before the words, it groans or hushes.
export const CROWD_AHEAD = 500;

// Makes the crowd before somebody needs it. A browser that can't gets along without one.
export const readyCrowd = () => (callerVoice.crowd ??= makeCrowd().catch(() => null));

// The crowd cheers, and goes on behind the calls that follow.
export async function cheer(volume) {
  const { context } = callerAudio;
  const buffer = context && (await readyCrowd());
  if (buffer && callerAudio.unlocked) crowdPlays(buffer, context, volume);
}

// The integration serves the sounds that ship with it beside the cards.
function shippedUrl(file, base = import.meta.url) {
  const url = new URL(file, base);
  url.search = new URL(base).search;
  return url.href;
}
const shipped = (url) => window.fetch(url);

// What it does besides: small sounds, made by the code of the skin Big Show as well (MIT).
export const reactionFile = (name) => `crowd-${name}.mp3`;
const reaction = (name) => loadSound(shippedUrl(reactionFile(name)), shipped, callerAudio.context);

const REACTIONS = ["laugh", "groan", "applause", "hush"];
// Who laughs after so many milliseconds has not got the joke.
const PROMPT = 1000;

// They are small, so they are there before the first joke is.
export const loadReactions = () => callerAudio.context && Promise.allSettled(REACTIONS.map(reaction));

// The crowd laughs, groans, claps or hushes. The next dart ends it, see `aside` in hushCrowd: it is
// not about that one. A sound that comes late, or after that dart, is not heard at all.
export async function react(name, volume) {
  const { round, hushed } = callerVoice;
  const asked = Date.now();
  const sound = callerAudio.context && (await reaction(name).catch(() => null));
  const late = Date.now() - asked > PROMPT || round !== callerVoice.round || hushed !== callerVoice.hushed;
  if (!sound || late || !callerAudio.unlocked || callerVoice.cheering) return;
  crowdPlays(sound.buffer, callerAudio.context, volume).aside = true;
}

export function hushCrowd() {
  callerVoice.hushed += 1;
  if (callerVoice.cheering?.aside) callerVoice.cheering.stop();
}

function crowdPlays(buffer, context, volume) {
  const [source, gain] = [context.createBufferSource(), context.createGain()];
  source.buffer = buffer;
  // Never quite the same crowd.
  source.playbackRate.value = 0.94 + Math.random() * 0.12;
  gain.gain.value = CROWD * volume;
  source.connect(gain);
  gain.connect(context.destination);
  const fade = (level, seconds) => gain.gain.setTargetAtTime(level, context.currentTime, seconds);
  const cheering = {
    quiet: () => fade(CROWD * BEHIND * volume, 0.12),
    stop: () => {
      fade(0, 0.05);
      source.stop(context.currentTime + 0.3);
    },
  };
  source.onended = () => {
    if (callerVoice.cheering === cheering) callerVoice.cheering = null;
  };
  callerVoice.cheering = cheering;
  source.start();
  return cheering;
}

// The desk -----------------------------------------------------------------------

// The sounds of the show, decoded once: they are long, and each has the loudness that it needs, see
// tools/sounds/make.mjs. One that failed is asked for again next time.
export function showSound(file) {
  const { context } = callerAudio;
  const kept = callerVoice.show;
  if (!kept.has(file)) {
    const sound = fetchSound(shippedUrl(file), shipped).then((data) => context.decodeAudioData(data));
    kept.set(file, sound);
    sound.catch(() => kept.delete(file));
  }
  return kept.get(file);
}

// What sounds behind the caller of the page.
export const desk = new Desk({ context: () => callerAudio.context, load: showSound });

// Whose turn it is ---------------------------------------------------------------

// What the caller says now ends.
function hushCaller() {
  callerVoice.round += 1;
  callerVoice.playing?.stop();
  callerVoice.rest = 0;
  window.speechSynthesis?.cancel();
}

// The calls of the page, one after the other: a call never talks over the one before.
export const callerTurns = new CallerQueue(hushCaller, () => callerVoice.playing?.shorten?.());

// The caller falls silent: what it plays stops, and the calls waiting are dropped.
export function silenceCaller() {
  callerTurns.clear();
  hushCaller();
  callerVoice.cheering?.stop();
  desk.clear();
}

// The scoreboards on the page. With the last one, its game leaves the page, and the caller has
// nothing more to say. One that is only put elsewhere, as when a tablet is turned, is back at once.
const callers = new Set();
export function callerComes(caller) {
  callers.add(caller);
  window.addEventListener("storage", mutedElsewhere);
}
export async function callerLeaves(caller) {
  callers.delete(caller);
  await null;
  if (callers.size) return;
  window.removeEventListener("storage", mutedElsewhere);
  if (!callerAudio.unlocked) return;
  callerVoice.ahead.clear();
  silenceCaller();
}
