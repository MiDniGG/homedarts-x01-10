/*
 * What the caller has to say besides the numbers. Which saying it is, for whom and when, the
 * integration decides once for all screens and tells it as a fact, see sayings.py; here are the
 * words of it, in the language that this screen or its voice pack speaks.
 */

// The words of a language by the identifiers of the sayings, once for all scoreboards of the page.
// They come with the first saying: a caller who has nothing to say needs none.
const books = new Map();

function sayingBook(hass, device, lang) {
  const asked = hass
    .callWS({ type: "homedarts/sayings", device_id: device, language: lang })
    .then(({ sayings }) => new Map(sayings.map((saying) => [saying.id, saying])));
  books.set(lang, asked);
  // Without an answer, the next one asks again.
  asked.catch(() => books.delete(lang));
  return asked;
}

// A saying by its identifier. While children play along, a board tells only the nice ones: one that
// is missing is asked for once more. One without words in this language has no identifier here.
export async function sayingIn(hass, device, lang, id) {
  if (!id) return null;
  const known = books.get(lang);
  const saying = known && (await known).get(id);
  return saying ?? (await sayingBook(hass, device, lang)).get(id);
}

// A connection that was away for a while tells everything at once when it is back. So many
// milliseconds later it has caught up, and what comes then is new.
const CAUGHT_UP = 5000;
const connections = new WeakSet();
let back = 0;

export function followConnection(connection) {
  if (!connection?.addEventListener || connections.has(connection)) return;
  connections.add(connection);
  connection.addEventListener("ready", () => {
    back = Date.now();
  });
}

// Another page of the same browser, as in the tests, begins without the words.
export function forgetBooks() {
  books.clear();
  back = 0;
}

// Those that ask for somebody at the board, or for another game: not while the screen shows that
// somebody is busy with it.
export const ASKING = ["wait", "wait_more", "slow", "host_next", "host_bye"];
// What the host says before the first throw of a match or of a leg: before "Game on!", and gone with
// that throw.
export const OPENING = ["host_welcome", "host_match", "host_between"];

// After so many milliseconds, nobody knows any more what a saying is about.
const TOLD_LATE = 15_000;
// The time by the clock of Home Assistant, as far as its newest state tells: a tablet that slept or
// was away for a while gets everything at once, and its own clock can be wrong.
const serverTime = (states) => Object.values(states).reduce((newest, { last_updated: at }) => Math.max(newest, Date.parse(at) || 0), 0);

// The saying among the news of a game, or null: only one of just now, to the last darts that somebody
// threw. After a gap in the connection, the news can hold those of a visit that is long over. Their
// identifiers are the time in milliseconds.
export function sayingOf(news, states) {
  const told = (news ?? []).filter(({ type }) => type === "saying").pop();
  if (!told || Date.now() - back < CAUGHT_UP) return null;
  const thrown = news.filter(({ type, id }) => ["dart", "visit"].includes(type) && id > told.id);
  const before = [...ASKING, ...OPENING].includes(told.moment);
  const over = thrown.some(({ visit }) => visit !== told.visit || before);
  return over || serverTime(states) - told.id > TOLD_LATE ? null : told;
}

const NAMES = /\{(name|other|room)\}/;
const LETTER = /\p{L}/u;

// The sounds of a saying in a voice pack: one, or the parts around the names of the players, each of
// which has a sound of its own, as has the room. As sayings.py names them. `who` are the names, by
// their places.
export function sayingSounds({ id, say }, who) {
  const parts = say.split(NAMES);
  if (parts.length < 2) return [`say_${id}`];
  let spoken = 0;
  // Every second part is a place.
  return parts.flatMap((part, index) => {
    if (index % 2) return [who[part]?.toLowerCase()];
    return LETTER.test(part) ? [`say_${id}_${(spoken += 1)}`] : [];
  });
}

export const sayingWords = ({ say }, who) => say.replace(new RegExp(NAMES, "g"), (_, place) => who[place] ?? "…");

// How the browser's own voice says it: it knows no moods, only how fast, how high and how loud.
export const TONES = {
  calm: { rate: 0.95, pitch: 0.95 },
  happy: { rate: 1.05, pitch: 1.15 },
  excited: { rate: 1.12, pitch: 1.2 },
  shout: { rate: 1.05, pitch: 1.1 },
  teasing: { rate: 1, pitch: 1.05 },
  annoyed: { rate: 0.95, pitch: 0.85 },
  whisper: { rate: 0.88, pitch: 0.9, volume: 0.6 },
  tipsy: { rate: 0.82, pitch: 1.05 },
  sleepy: { rate: 0.78, pitch: 0.8 },
  surprised: { rate: 1.05, pitch: 1.25 },
};

// The crowd groans and hushes before the words, and laughs and claps after them.
export const CROWD_FIRST = ["groan", "hush"];
