/*
 * An example of a game, in the states of its entities, for somebody who tries a look while no
 * game is on: 501, in the middle of a visit.
 */

const seat = (player, name, remaining, average) => ({
  player,
  name,
  remaining,
  opened: true,
  start: 501,
  in_mode: "straight",
  out_mode: "double",
  legs: player - 1,
  sets: 0,
  match_legs: player - 1,
  average,
  key: `1.${player}`,
  lead: player === 1 ? 0.9 : 0,
});
const DARTS = [
  { color: "#3a86ff", face: "cheeky", hat: "viking", now: [], earned: [] },
  { color: "#12a5a5", face: "amazed", hat: "cap", now: [], earned: [] },
];
const SCORES = [seat(1, "Alex", 40, 72.4), seat(2, "Sam", 205, 58.1)];

export const DEMO = {
  practice: {
    state: "40",
    attributes: {
      game: 501,
      double_out: true,
      double_in: false,
      in_mode: "straight",
      out_mode: "double",
      bull_mode: "25_50",
      max_rounds: 0,
      players: 2,
      legs_to_win: 3,
      sets_to_win: 1,
      draws: false,
      draw: false,
      match: 1,
      fresh: false,
      visit_id: 11,
      leg: 2,
      starter: 2,
      result: null,
      stakes: null,
      stakes_beds: [],
      tension: 2,
      next_player: 2,
      last_leg: null,
      bull_off: null,
      teams: null,
      bot: null,
      plan: null,
      player: 1,
      name: "Alex",
      winner: null,
      visit_from: 160,
      checkout: "D20",
      setup: null,
      bust: false,
      won: false,
      visit: ["T20", "T20"],
      darts: 14,
      average: 72.4,
      opened: true,
      start: 501,
      round: 5,
      scores: SCORES,
      leg_progress: 0.92,
      worth: { value: 120, unit: "points", darts: [] },
      darts_worn: DARTS,
      moments: [],
      evening: { began: null, last: null, legs: 1, matches: 0, players: [], leaders: [], tricks: [], moments: [] },
    },
  },
  visit: {
    state: "120",
    attributes: { throws: [1, 2].map(() => ({ segment: "T20", number: 20, multiplier: 3, score: 60 })), recent_visits: [] },
  },
  drill: undefined,
  // A tournament between its matches takes an example for its next one.
  tournament: undefined,
};
