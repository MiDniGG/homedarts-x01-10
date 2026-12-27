/*
 * How the end of a match is directed. The closer it comes, the fewer the words; music lies under the last
 * third of the leg that can end it, a minute at most, and breaks off before the dart that can. Then nobody
 * hears anything but the number that is left. Whoever wins gets all of it at once: a blow, the call, the
 * name, the crowd and the band. How tense it is, the integration says, see tension() in sayings.py, and how
 * much of a victory there is, victories.js.
 */

const [TENSE, BREATHLESS] = [3, 4];
const REQUIRES = ["require", "setup"];
export const RESULTS = ["leg", "limit_leg", "draw", "match", "limit_match"];
// From this part of the leg on, the end is near.
const NEAR = 2 / 3;
// The files are loaded a little ahead of it.
const COMES = 0.45;

// A low note and a tick that go round and round, in seconds, for so many milliseconds in a leg: after a minute,
// nobody wants to hear a clock any more.
export const BED = { file: "desk-tight.mp3", loop: 11.04, rises: 2.5, lasts: 60_000 };
const [BOOM, CHEER] = ["desk-boom.mp3", "desk-cheer.mp3"];
// The band has three pieces, and each of them is three, as its parts end on a chord that rings: two hits, a
// phrase, and all of it. Here is when the first two are over, in milliseconds, see tools/sounds/victory.mjs.
export const BANDS = [
  { file: "desk-triumph.mp3", short: 1700, middle: 4850 },
  { file: "desk-shuffle.mp3", short: 1400, middle: 4400 },
  { file: "desk-anthem.mp3", short: 1500, middle: 4450 },
];

// The silence before "Game on" and before the number that is left, in milliseconds.
const BEFORE_THE_GAME = [0, 800, 1000, 1400, 1800];
const BEFORE_THE_NUMBER = 900;
// The victory in its three sizes: when the blow comes, after a moment without anything, and the call right behind
// it; how long it is the turn of the crowd until he says who it was; and how long they cheer, in milliseconds,
// null for as long as they can.
const SIZES = {
  whole: { blow: 300, call: 750, name: 900, cheers: null },
  middle: { blow: 300, call: 750, name: 600, cheers: 5000 },
  short: { blow: 100, call: 450, name: 0, cheers: 2600 },
};

// What the show needs in this leg, as soon as it may need it, with the piece that the band plays.
export const soundsOfShow = ({ closes, progress, tension }, piece) =>
  closes && tension && progress >= COMES ? [BED.file, BOOM, CHEER, BANDS[piece].file] : [];

// What becomes of the music under the end of a match: it "lies" there, "breaks" off as somebody can win with
// the next darts, or "goes", also where nobody plays, as after a draw. Null leaves it as it is: while somebody
// throws, nothing begins and nothing ends.
export function bedOf({ closes, progress, tension, darts, stakes, won, winner }) {
  if (!closes || !tension || progress < NEAR || won || winner !== null) return "goes";
  if (tension >= BREATHLESS && stakes === "match") return "breaks";
  if (darts > 0) return null;
  return tension < BREATHLESS ? "lies" : "breaks";
}

// Whether the match or the leg on the board is decided.
export const isOver = ({ won, winner, draw }) => won || draw || winner !== null;

// How a call is said in the show: with a silence before it, in fewer words, as a whisper, with what the crowd
// does after it, or as the victory in a match; null for one that nobody says. `aids` says that somebody at the
// board goes by the words, as they can't see it. Alone, nobody has an audience.
export function directed(call, { tension, players, match }, aids) {
  const { kind } = call;
  if (players < 2) return call;
  if (kind === "game_on") return { ...call, pause: BEFORE_THE_GAME[tension ?? 0] };
  if (REQUIRES.includes(kind)) {
    if (aids || !(tension >= TENSE)) return call;
    if (kind === "setup") return null;
    return tension >= BREATHLESS ? { ...call, whisper: true, pause: BEFORE_THE_NUMBER } : { ...call, brief: true };
  }
  if (!RESULTS.includes(kind)) return call;
  // Nobody cheers for a machine.
  if (kind.endsWith("match")) return call.bot ? { ...call, crowd: "groan" } : { ...call, victory: match };
  return call.bot ? call : { ...call, crowd: "applause" };
}

// The cue sheet of a victory, see desk.js, for the parts of its call.
export function victorySheet(parts, crowd, { size, piece }) {
  const last = parts.length;
  const { blow, call, name, cheers } = SIZES[size];
  const band = BANDS[piece];
  return {
    voice: parts.map((part, index) => (index < last - 1 ? { ...part, rest_after: name } : part)),
    voice_at: call,
    sounds: [
      { file: BOOM, at: blow },
      ...(crowd ? [{ file: CHEER, after: 1, lasts: cheers }] : []),
      { file: band.file, after: last, at: 100, lasts: band[size] ?? null },
    ],
  };
}

// A device with little memory, as an old tablet has, plays no music under the game, as the darts come first
// there, nor does one that saves data. The number of its processors says nothing: WebKit names two at most on iOS.
export const isModest = ({ deviceMemory = 4, connection }) => deviceMemory < 2 || connection?.saveData === true;
