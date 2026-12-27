/*
 * The little tunes of the tricks: a few notes each, made here and played through the audio of
 * the page. A cheer climbs, a joke hops, darts that went wrong sigh, and gold gets a fanfare.
 */

const RATE = 24000;
// The notes of a tune: when each begins, how long it is and its pitch, and the pitch that it
// slides to. Seconds and hertz.
const TUNES = {
  cheer: [[0, 0.18, 523], [0.09, 0.18, 659], [0.18, 0.18, 784], [0.27, 0.6, 1047]],
  funny: [[0, 0.22, 262, 523], [0.24, 0.22, 330, 659], [0.5, 0.4, 784, 392]],
  fail: [[0, 0.3, 311, 300], [0.32, 0.3, 294, 283], [0.64, 0.8, 277, 233]],
  gold: [
    [0, 0.16, 523], [0.16, 0.16, 523], [0.32, 0.16, 523], [0.48, 0.5, 698], [0.48, 0.5, 440], [0.98, 0.9, 1047], [0.98, 0.9, 784], [0.98, 0.9, 659],
  ],
};
const made = new Map();

// The tune as a sound that is ready to play, made once for the page.
export function tune(context, name) {
  if (made.has(name)) return made.get(name);
  const notes = TUNES[name];
  const long = Math.max(...notes.map(([start, takes]) => start + takes));
  const buffer = context.createBuffer(1, Math.ceil(RATE * long), RATE);
  const data = buffer.getChannelData(0);
  for (const [start, takes, from, to = from] of notes) {
    let turns = 0;
    for (let place = 0; place < Math.floor(takes * RATE); place += 1) {
      const gone = place / (takes * RATE);
      turns += (from + (to - from) * gone) / RATE;
      // Three tones above each other, a soft start and an end that fades.
      const wave = [1, 0.35, 0.18].reduce((sum, loud, above) => sum + loud * Math.sin(2 * Math.PI * turns * (above + 1)), 0);
      data[Math.floor(start * RATE) + place] += 0.3 * wave * Math.min(1, place / 200) * (1 - gone) ** 1.5;
    }
  }
  made.set(name, buffer);
  return buffer;
}
