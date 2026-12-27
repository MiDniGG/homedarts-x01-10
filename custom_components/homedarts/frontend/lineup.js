/*
 * Who plays with whom, as the new game screen and a page of a skin set it: the order drawn at
 * random, other partners after every game, and teams as even as they get. Players are named by
 * their seats; a team is seats 1 and 3, or 2 and 4, and a bot always has the last one.
 */

import { nameKey } from "./entities.js";

const SEATS = [0, 1, 2, 3];
const partnerSeat = (seat) => (seat + 2) % SEATS.length;

export const meanOf = (numbers) => {
  const known = numbers.filter(Boolean);
  return known.length ? known.reduce((sum, number) => sum + number, 0) / known.length : null;
};

// The seats in a random order. Fisher and Yates: every order is as likely.
export function shuffled(count, random = Math.random) {
  const order = [...Array(count).keys()];
  for (let last = count - 1; last > 0; last -= 1) {
    const other = Math.floor(random() * (last + 1));
    [order[last], order[other]] = [order[other], order[last]];
  }
  return order;
}

// The four as `pair` against the other two, and who begins, where that is said. As few as possible
// change their seat, and those without a name least of all: nothing but the seat says who they are.
function seatsOf(pair, names, begins = null) {
  const rest = SEATS.filter((seat) => !pair.includes(seat));
  const both = ([one, other]) => [[one, other], [other, one]];
  const orders = [[pair, rest], [rest, pair]].flatMap(([odd, even]) =>
    both(odd).flatMap(([first, third]) => both(even).map(([second, fourth]) => [first, second, third, fourth]))
  );
  const moved = (order) =>
    order.reduce((sum, seat, place) => sum + (seat === place ? 0 : names[seat] ? 1 : SEATS.length + 1), 0);
  // The bot stays last.
  const allowed = orders.filter(
    (order) => (begins === null || order[0] === begins) && (names.length === SEATS.length || order[SEATS.length - 1] === SEATS.length - 1)
  );
  return allowed.reduce((best, order) => (moved(order) < moved(best) ? order : best));
}

// Whoever plays, in an order that stays the same whatever their seats are, as a rematch moves
// everybody on by one: the bot, those with a name, and those without.
const inOrder = (names) => {
  const known = SEATS.map((seat) => {
    const name = nameKey(names[seat] ?? "");
    return { seat, name, rank: seat >= names.length ? 0 : name ? 1 : 2 };
  });
  return known.sort((one, other) => one.rank - other.rank || one.name.localeCompare(other.name) || one.seat - other.seat).map(({ seat }) => seat);
};

// The players by who has waited longest to begin a game. `began` has the names of those who did,
// the last one first; who isn't among them goes first of all. Where several have waited as long,
// the next one after whoever began last does, in the order that stays the same. Nobody at all where
// several have no name: only their seats tell them apart, so they had better keep them.
export function longestWaiting(names, began = []) {
  if (names.filter((name) => !name).length > 1) return [];
  const seen = began.map(nameKey);
  const ago = names.map((name) => {
    const at = seen.indexOf(nameKey(name));
    return at < 0 ? Infinity : at;
  });
  const order = inOrder(names).filter((seat) => seat < names.length);
  const last = order.indexOf(ago.indexOf(0));
  const turn = (seat) => (order.indexOf(seat) - last - 1 + order.length) % order.length;
  return [...order].sort((one, other) => ago[other] - ago[one] || turn(one) - turn(other));
}

// The next partners of four: after three times, everybody has played with everybody. `names` are
// those of the players, three where a bot is the fourth. The first in the `queue` of seats who can
// begins, but the bot has the last seat, so its partner has the second one.
export function nextPartners(names, queue = []) {
  const [first, ...others] = inOrder(names);
  const next = others[(others.indexOf(partnerSeat(first)) + 1) % others.length];
  return seatsOf([first, next], names, queue.find((seat) => names.length === SEATS.length || seat !== next));
}

// The most even teams by the 3-dart averages of the four, the bot's level included. Who has none yet
// counts as much as the others do on average; null where nobody has one.
export function evenTeams(names, averages) {
  const usual = meanOf(averages.slice(0, names.length));
  if (usual === null) return null;
  const strength = averages.map((average) => average || usual);
  const gap = ([one, other]) => Math.abs(2 * (strength[one] + strength[other]) - strength.reduce((sum, own) => sum + own, 0));
  // Teams that are as even as any stay together.
  const pairs = [2, 1, 3].map((partner) => [0, partner]);
  const best = pairs.reduce((kept, pair) => (gap(pair) < gap(kept) - 0.01 ? pair : kept));
  return seatsOf(best, names);
}
