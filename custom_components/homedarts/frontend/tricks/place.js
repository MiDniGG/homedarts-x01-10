/*
 * Where a sticker goes: first large into the middle of the card, over everything, and then as
 * large as it can be without covering a score. The scoreboard has another picture for every game,
 * number of players and screen, so that place is looked for with each sticker, among the gaps
 * between the numbers.
 */

// How much of the height of the card a sticker takes in the middle, and the most of its width, which
// counts on a phone that stands upright. One that is larger still goes up to the edge.
const [SHOWS, LARGEST] = [0.74, 0.96];
const [WIDE_SHOWS, WIDE_LARGEST] = [0.95, 0.99];

// The most of the height and of the width of the card that a sticker takes in a gap, and what it
// takes at least of the shorter one: a smaller one would say nothing to somebody at the line.
const MOST = 0.62;
const LEAST = 0.28;

// The largest place in `whole` that covers none of `kept`: its middle and its height, where
// `shape` is the width of a sticker by its height.
function largest(whole, kept, shape, most) {
  const seen = kept.filter((one) => one.right > one.left && one.bottom > one.top);
  const edges = (from, to) => [[whole[from], ...seen.map((one) => one[to])], [whole[to], ...seen.map((one) => one[from])]];
  const [lefts, rights] = edges("left", "right");
  const [tops, bottoms] = edges("top", "bottom");
  let best = { size: 0, y: 0 };
  for (const left of lefts) {
    for (const right of rights) {
      for (const top of tops) {
        for (const bottom of bottoms) {
          const size = Math.min(most, bottom - top, (right - left) / shape);
          const y = (top + bottom) / 2;
          // Of two places alike the lower one: the heading has the buttons.
          if (size < best.size || (size === best.size && y <= best.y)) continue;
          if (seen.some((one) => one.left < right && one.right > left && one.top < bottom && one.bottom > top)) continue;
          best = { size, x: (left + right) / 2, y };
        }
      }
    }
  }
  return best;
}

// From the middle and the height of a place to its corner, counted from that of the card.
const cornered = ({ size, x, y }, whole, shape) => ({ x: x - whole.left - (size * shape) / 2, y: y - whole.top - size / 2, width: size * shape, height: size });
const measured = (whole, shape) => [(whole.right - whole.left) / shape, whole.bottom - whole.top];
const middleOf = (whole) => ({ x: (whole.left + whole.right) / 2, y: (whole.top + whole.bottom) / 2 });

// The place in the middle of `whole`, the card; `more` from 0 to 1 is how much larger than usual.
export function middleFor(whole, shape, more = 0) {
  const [wide, high] = measured(whole, shape);
  const size = Math.min((SHOWS + (LARGEST - SHOWS) * more) * high, (WIDE_SHOWS + (WIDE_LARGEST - WIDE_SHOWS) * more) * wide);
  return cornered({ size, ...middleOf(whole) }, whole, shape);
}

// `kept` has lists of what to leave free, the strictest first, each thing with left, top, right and
// bottom. With the last one it is small, as it covers something that a player looks at, which
// `free` says; and small at the bottom where not even that one leaves enough, or nobody knows
// the scores, as in a skin.
export function placeFor(whole, kept, shape) {
  const [wide, high] = measured(whole, shape);
  const shorter = Math.min(wide, high);
  const small = LEAST * shorter;
  const places = kept.map((list, index) => largest(whole, list, shape, index < kept.length - 1 ? MOST * shorter : small));
  const at = places.findIndex((place) => place.size && place.size >= small);
  const found = places[at] ?? { size: small, x: middleOf(whole).x, y: whole.bottom - small / 2 };
  return { ...cornered(found, whole, shape), free: at >= 0 && at < places.length - 1 };
}
