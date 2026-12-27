/* How smoothly this screen draws a look, measured while somebody tries it. */

// A look loads and warms up first, in milliseconds.
const WARMS_UP = 2500;
// Fewer frames than these say nothing, as in a page that nobody sees.
const LEAST = 20;
const [SMOOTH, FAIR] = [40, 20];

// Collects the times between the frames until it is stopped. Only those count in which the look
// `shows`: one that has to load has not begun, and one that failed is over.
export function watchFrames(shows) {
  const gaps = [];
  let began = null;
  let last = null;
  let asked = 0;
  const frame = (now) => {
    if (!shows()) began = null;
    else if (began === null) began = now;
    else if (now - began > WARMS_UP) gaps.push(now - last);
    last = now;
    asked = window.requestAnimationFrame(frame);
  };
  asked = window.requestAnimationFrame(frame);
  return {
    stop() {
      window.cancelAnimationFrame(asked);
      return gaps;
    },
  };
}

// What the slower frames say, as those are what somebody sees: 9 of 10 come faster.
export function speedOf(gaps) {
  if (gaps.length < LEAST) return null;
  const slow = [...gaps].sort((one, other) => one - other)[Math.floor(gaps.length * 0.9)];
  const rate = 1000 / slow;
  if (rate >= SMOOTH) return "good";
  return rate >= FAIR ? "fair" : "poor";
}
