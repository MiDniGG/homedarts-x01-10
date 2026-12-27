/*
 * What led from one state to the next, for a living scene: the integration tells what
 * happened (facts.py), so nothing here guesses it from two states.
 */

// What a correction brings: a winning dart that the board misread still gets its moment,
// everything else that it changes is no news.
const WINS = ["leg_won", "match_won", "match_drawn"];
const MOVES = ["dart", "visit", "other"];

export const lastTold = (told) => told.reduce((last, { event }) => Math.max(last, event.id), 0);

const sameSize = ({ room: before }, { room }) => before.width === room.width && before.height === room.height;

function causeOf(before, now, news, settings) {
  if (!before || before.game.id !== now.game.id) return "first";
  if (now.visit.id < before.visit.id) return "undo";
  if (news.some(({ corrected, event }) => event.type === "dart" && !corrected)) return "dart";
  const same = now.visit.id === before.visit.id;
  const shorter = now.darts.length < before.darts.length;
  if (same && (shorter || before.darts.some((dart, index) => now.darts[index].bed !== dart.bed))) return "correction";
  if (news.some(({ corrected }) => corrected)) return "correction";
  if (!same) return "visit";
  if (settings) return "settings";
  return sameSize(before, now) ? "other" : "size";
}

// `seen` is the last event that the scene knew, `settings` whether what `ui` says has
// changed, and `still` whether nothing should move now.
export function changeOf(before, now, { told, seen, settings, still }) {
  const news = told.filter(({ event }) => event.id > seen);
  const cause = causeOf(before, now, news, settings);
  const events = {
    correction: news.filter(({ event }) => WINS.includes(event.type)),
    dart: news,
    visit: news,
    other: news,
  }[cause] ?? [];
  return Object.freeze({
    cause,
    events: Object.freeze(
      events.filter(({ corrected, event }) => !corrected || WINS.includes(event.type)).map(({ event }) => event)
    ),
    before: cause === "first" ? null : before,
    animate: MOVES.includes(cause) && !still,
  });
}

// What changed where nothing happens any more, such as in the result of a training plan.
export function calmChange(before, now, settings) {
  const cause = !before ? "first" : !sameSize(before, now) ? "size" : settings ? "settings" : "other";
  return Object.freeze({ cause, events: Object.freeze([]), before: null, animate: false });
}

// The steps from one state to the next, each with its state. Another size is always a step of
// its own, before whatever came with it: a scene that fits its canvas to the room then never
// misses one, such as with the dart that was thrown while a tablet was turned.
export function changesTo(before, now, given) {
  if (!before || sameSize(before, now)) return [{ state: now, change: changeOf(before, now, given) }];
  const fitted = Object.freeze({ ...before, room: now.room });
  const size = changeOf(before, fitted, { ...given, told: [], settings: false });
  if (!given.settings && JSON.stringify(fitted) === JSON.stringify(now)) return [{ state: now, change: size }];
  return [{ state: fitted, change: size }, { state: now, change: changeOf(fitted, now, given) }];
}
