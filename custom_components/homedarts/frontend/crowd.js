/*
 * The crowd that cheers after the call of a 180: formulas, no recording. Sixty voices, each with
 * a throat, a place and a moment to begin of its own, before the roar of those who sit further
 * back, hands that clap, and somebody who can whistle. It is made as the crowd of the skin Big Show
 * is (MIT, by the author of this integration), but by the audio engine of the browser, beside
 * everything else that the page does: it costs no download, and no picture comes late for it.
 */

const RATE = 44100;
const SECONDS = 3.8;
// So many voices shout, of so many different throats.
const VOICES = 60;
const THROATS = 12;
const HANDS = 70;
// How loud each part is in the whole.
const LOUD = { voice: 0.06, roar: 0.7, hands: 0.24, whistle: 0.032 };

const between = (low, high) => low + Math.random() * (high - low);

// How a mouth colours a tone: the middle of its first resonances, how wide and how strong.
const MOUTHS = [
  [[780, 110, 1], [1220, 130, 0.6], [2650, 200, 0.32], [3500, 260, 0.16]],
  [[690, 110, 1], [1650, 150, 0.55], [2500, 200, 0.34], [3500, 260, 0.16]],
  [[540, 100, 1], [1850, 160, 0.5], [2550, 200, 0.34], [3500, 260, 0.15]],
  [[480, 90, 1], [860, 110, 0.55], [2500, 200, 0.12], [3300, 250, 0.06]],
];

// The wave of a voice that shouts, by its pitch and its throat: 1 is a man, 1.17 a woman.
function wave(context, mouth, pitch, throat) {
  const parts = [new Float32Array(Math.floor(9000 / pitch)), new Float32Array(Math.floor(9000 / pitch))];
  for (let part = 1; part < parts[0].length; part += 1) {
    const tones = mouth.map(([middle, wide, strong]) => strong / (1 + ((part * pitch - middle * throat) / (wide * throat * 1.3)) ** 2));
    const level = (0.02 + tones.reduce((sum, tone) => sum + tone)) * part ** -0.6;
    const turn = between(0, 2 * Math.PI);
    parts[0][part] = level * Math.cos(turn);
    parts[1][part] = level * Math.sin(turn);
  }
  return context.createPeriodicWave(...parts);
}

// Noise for both ears, as `shape(seconds)` lets it through.
function noise(context, seconds, shape) {
  const buffer = context.createBuffer(2, Math.round(seconds * RATE), RATE);
  for (const side of [0, 1]) {
    const data = buffer.getChannelData(side);
    for (let index = 0; index < data.length; index += 1) data[index] = (Math.random() * 2 - 1) * shape(index / RATE);
  }
  return buffer;
}

// The crowd as a buffer that plays by itself; null where the browser has no engine for it.
export async function makeCrowd() {
  if (!window.OfflineAudioContext) return null;
  const context = new window.OfflineAudioContext(2, SECONDS * RATE, RATE);
  // A node with its values, which goes on to the next one or to a value of it.
  const node = (kind, values, target) => {
    const made = context[`create${kind}`]();
    for (const [key, value] of Object.entries(values)) {
      if (typeof made[key]?.value === "number") made[key].value = value;
      else made[key] = value;
    }
    if (target) made.connect(target);
    return made;
  };
  // Silence, up to `loud` within `up` seconds, that until `hold`, and away until `end`.
  const swell = (at, { up, loud, hold, end }, target) => {
    const made = node("Gain", { gain: 0 }, target);
    made.gain.setValueAtTime(0, at);
    made.gain.linearRampToValueAtTime(loud, at + up);
    made.gain.setValueAtTime(loud, at + hold);
    made.gain.linearRampToValueAtTime(0, at + end);
    return made;
  };
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const some = (count, make) => Array.from({ length: count }, make);

  // The hall around them: what they do comes back from its walls.
  const out = node("DynamicsCompressor", { threshold: -18, ratio: 3 }, context.destination);
  const walls = node("Convolver", { buffer: noise(context, 1.1, (t) => Math.exp(-t * 5.5)) }, node("Gain", { gain: 0.45 }, out));
  const room = node("Gain", {}, out);
  room.connect(walls);

  // Voices crack when they shout, and none keeps its tone: a few of each do for all of them.
  const swing = (frequency, depth) => {
    const made = node("Gain", { gain: depth });
    node("Oscillator", { frequency }, made).start();
    return made;
  };
  const shakes = some(6, () => swing(between(4.4, 6.6), 26));
  const cracks = some(6, () => swing(between(28, 62), 0.3));
  // The further back, the duller.
  const places = some(9, (_, place) =>
    node("BiquadFilter", { type: "lowpass", frequency: between(3800, 8000) }, node("StereoPanner", { pan: place / 4 - 1 }, room))
  );
  const throats = some(THROATS, (_, one) => {
    const [low, high, throat] = one % 3 ? [105, 190, 1] : [190, 330, 1.17];
    const pitch = between(low, high) * between(1.5, 2.3);
    return { pitch, sung: wave(context, MOUTHS[one % MOUTHS.length], pitch, throat * between(0.95, 1.05)) };
  });
  for (let voice = 0; voice < VOICES; voice += 1) {
    const { pitch: own, sung } = throats[voice % THROATS];
    const pitch = own * between(0.93, 1.07);
    // Most shout at once, the others with their second breath, and nobody longer than it lasts.
    const at = (voice % 5 < 3 ? 0 : between(0.7, 1.9)) - Math.log(1 - Math.random() * 0.96) * 0.12;
    const long = between(0.5, 0.95) * (SECONDS - at);
    const loud = swell(at, { up: between(0.06, 0.14), loud: between(0.4, 1) * LOUD.voice, hold: long * 0.4, end: long }, pick(places));
    const rough = node("Gain", { gain: 0.8 }, loud);
    pick(cracks).connect(rough.gain);
    const tone = node("Oscillator", {}, rough);
    tone.setPeriodicWave(sung);
    pick(shakes).connect(tone.detune);
    tone.frequency.setValueAtTime(pitch * 0.78, at);
    tone.frequency.linearRampToValueAtTime(pitch, at + between(0.05, 0.2));
    tone.frequency.linearRampToValueAtTime(pitch * 0.84, at + long);
    tone.start(at);
    tone.stop(at + long);
  }

  // The roar: noise with the colour of voices.
  const roar = node("BufferSource", { buffer: noise(context, 1.7, () => 1), loop: true });
  const wide = swell(0, { up: 0.14, loud: LOUD.roar, hold: SECONDS * 0.35, end: SECONDS - 0.05 }, room);
  for (const [frequency, Q, gain] of [[520, 1.1, 1], [980, 1.3, 1.2], [1750, 1.6, 0.6], [2900, 1.4, 0.3]]) {
    const colour = { type: "bandpass", frequency, Q };
    roar.connect(node("BiquadFilter", colour, node("BiquadFilter", colour, node("Gain", { gain }, wide))));
  }
  roar.start();

  // Hands: dry little bursts, each pair with its own hollow and its own time.
  const applause = swell(0.25, { up: 0.8, loud: LOUD.hands, hold: SECONDS * 0.45, end: SECONDS - 0.3 }, room);
  const hollows = some(6, () => node("BiquadFilter", { type: "bandpass", frequency: between(750, 2300), Q: between(0.8, 2.6) }, applause));
  const burst = (t) => (t < 0.04 ? Math.exp(-t * 155) * Math.min(1, t * 9000) : 0);
  const claps = some(5, () => noise(context, between(0.2, 0.29), burst));
  for (let hands = 0; hands < HANDS; hands += 1) {
    const pair = node("BufferSource", { buffer: pick(claps), loop: true, playbackRate: between(0.88, 1.12) }, pick(hollows));
    pair.start(between(0.2, 0.9));
  }

  // And somebody who can whistle, twice.
  for (const at of [between(0.9, 1.2), between(1.9, 2.2)]) {
    const [low, high, long] = [between(1500, 1900), between(2500, 3200), between(0.6, 0.85)];
    const loud = swell(at, { up: 0.03, loud: LOUD.whistle, hold: long * 0.65, end: long }, pick(places));
    const tone = node("Oscillator", {}, loud);
    tone.frequency.setValueAtTime(low, at);
    tone.frequency.linearRampToValueAtTime(high, at + long * 0.4);
    tone.frequency.setValueAtTime(high, at + long * 0.52);
    tone.frequency.linearRampToValueAtTime(low, at + long);
    tone.start(at);
    tone.stop(at + long);
  }
  return context.startRendering();
}
