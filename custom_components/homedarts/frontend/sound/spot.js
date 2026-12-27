/*
 * Where the button lies that ends a look or a surprise: the scoreboard shows below it, and it
 * covers nothing that there is to read. The header of the card has room nearly always, elsewhere on
 * a tablet than on a phone, so this measures what stands there.
 */

// What it keeps away from what stands beside it and above it, how far below the header it may
// still reach, and how closely this looks.
const BESIDE = 8;
const ABOVE = 3;
const BELOW = 8;
const STEP = 4;

// The words of a heading, each line by itself: its element is as wide as the room it has.
function linesOf(element) {
  const words = document.createTreeWalker(element, window.NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const lines = [];
  while (words.nextNode()) {
    range.selectNodeContents(words.currentNode);
    lines.push(...range.getClientRects());
  }
  return lines;
}

// What stands in the header of the card.
export function standsIn(header) {
  const buttons = [...header.querySelectorAll("button, .pill")].map((one) => one.getBoundingClientRect());
  return [...linesOf(header), ...buttons].filter(({ width, height }) => width && height);
}

// The middle of the widest gap that something so wide has beside what stands in its way, and how
// high the middle of what follows lies.
function gapIn(within, beside, wide) {
  const { right, top, bottom } = within;
  let [left, widest, gap] = [within.left, 0, null];
  for (const next of [...beside, { left: right, right, top, bottom }]) {
    const room = next.left - left - 2 * BESIDE;
    if (room >= wide && room > widest) [widest, gap] = [room, { x: (left + next.left) / 2, level: (next.top + next.bottom) / 2 }];
    left = Math.max(left, next.right);
  }
  return gap;
}

// The middle of the first place from the top in `within` for something so wide and so high, level
// with what follows it where that has room, or null where there is none.
export function spotIn(within, taken, wide, high) {
  let spot = null;
  for (let top = within.top; top + high <= within.bottom + BELOW; top += STEP) {
    const beside = taken.filter((one) => one.top < top + high + ABOVE && one.bottom > top - ABOVE).sort((one, other) => one.left - other.left);
    const gap = gapIn(within, beside, wide);
    if (spot && gap?.x !== spot.x) break;
    if (gap) spot = { ...gap, from: spot?.from ?? top, to: top };
  }
  return spot && { x: spot.x, y: Math.min(Math.max(spot.level, spot.from + high / 2), spot.to + high / 2) };
}
