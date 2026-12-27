/*
 * How much of a victory there is. The first match that somebody wins in an evening, a final, a comeback and
 * a match that went to its deciding leg get the whole band. Whoever just wins again gets less, and the same
 * ones who play on and on without any of these the least: the seventh time, nobody wants to wait for the band.
 *
 * It lives as long as the page and belongs to a board, so that a scoreboard that is drawn anew goes on.
 */

import { BANDS } from "./direction.js";

// The stages of a tournament with its last match, see brackets.py.
const LAST_MATCHES = ["final", "grand_final", "grand_final_reset"];
// A match that is over sooner, in legs, has no deciding one: each leg of the short ones is.
const LEGS_TO_DECIDE = 3;
// Whoever was so far behind and wins comes back: legs, points in X01, as the sayings have it, and in another
// game two of the five good visits that make a lead of 1, see standing.py. There, 1 is 300 points, or the whole
// leg where that is shorter. A lead comes rounded.
const LEGS_BEHIND = 2;
const POINTS_BEHIND = 99;
const FULL_LEAD = 300;
const LEAD_BEHIND = 0.4;
// So many matches in a row without the whole band, the same ones play on and on.
const ON_AND_ON = 4;
// About every second match of three legs goes to the deciding one. For that alone, the whole band comes back only
// after so many victories without it.
const RARE = 4;

export class Victories {
  // What the current match has been so far: whether it is the last one of a tournament, whether this leg decides
  // it, whoever wins it, which seats were behind, in legs and in this leg, who has won it, and who plays, as the
  // evening has them.
  match = null;
  leg = null;
  final = false;
  decides = false;
  legsBehind = new Set();
  farBehind = new Set();
  winners = [];
  players = [];
  // The last one that somebody won: who played, how many in a row the same ones have had without the whole band,
  // how many the board has, both also before it, and which piece it had.
  last = { match: null, who: null, before: [0, Infinity], times: 0, since: Infinity, piece: null };

  // Each news of the game, as the board tells it, and of its tournament.
  follow(practice, tournament) {
    const { match = null, leg = null, result = null, evening } = practice;
    if (match === null) return;
    if (match !== this.match) {
      Object.assign(this, { match, leg: null, final: false, decides: false });
      this.legsBehind.clear();
    }
    if (leg !== this.leg) this.farBehind.clear();
    this.leg = leg;
    this.final ||= tournament?.attributes.status === "playing" && LAST_MATCHES.includes(tournament.state);
    this.winners = result?.winners ?? [];
    this.players = (evening?.players ?? []).filter(({ player }) => player !== null);
    if (!result) this.look(practice);
  }

  // Who is behind while they play. In a leg, only before the visit of whoever leads: by then, all the others have
  // had their answer to the last one, and somebody who just hasn't thrown yet isn't behind.
  look({ scores = [], player, visit, leg, legs_to_win: legs, sets_to_win: sets }) {
    this.decides = leg >= LEGS_TO_DECIDE && scores.every((one) => one.legs === legs - 1 && one.sets === sets - 1);
    const most = Math.max(...scores.map((one) => one.match_legs));
    const { lead, start } = scores.find((one) => one.player === player) ?? {};
    const far = start ? lead * Math.min(FULL_LEAD, start) >= POINTS_BEHIND : lead >= LEAD_BEHIND;
    for (const one of scores) {
      if (most - one.match_legs >= LEGS_BEHIND) this.legsBehind.add(one.player);
      if (far && !visit?.length && !one.lead) this.farBehind.add(one.player);
    }
  }

  // The piece of the band for this match, never that of the one before. It goes by the number of the match, so
  // two screens at a board play the same one.
  get piece() {
    const { match, last } = this;
    if (match === last.match) return last.piece;
    const next = match % BANDS.length;
    return next === last.piece ? (next + 1) % BANDS.length : next;
  }

  // Somebody has won it: how much there is of the victory, and which piece. Where a dart takes it back and
  // another one wins it again, it is still the same match.
  won() {
    const { match, piece, last, winners, players } = this;
    const who = players.map(({ key }) => key).sort().join();
    const before = match === last.match ? last.before : [who === last.who ? last.times : 0, last.since];
    const [, rests] = before;
    const first = players.some(({ player, matches }) => winners.includes(player) && matches <= 1);
    const back = winners.some((seat) => this.legsBehind.has(seat) || this.farBehind.has(seat));
    const whole = first || back || this.final || (this.decides && rests >= RARE);
    const [times, since] = whole ? [0, 0] : before.map((many) => many + 1);
    this.last = { match, who, before, times, since, piece };
    if (whole) return { piece, size: "whole" };
    return { piece, size: times >= ON_AND_ON ? "short" : "middle" };
  }
}

const boards = new Map();
export function victoriesOf(board) {
  if (!boards.has(board)) boards.set(board, new Victories());
  return boards.get(board);
}
