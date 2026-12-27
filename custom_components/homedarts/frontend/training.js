/*
 * The darts of the training as the cards count and draw them: hits per bed, the colours of the
 * heatmap, the visits of the session, groupings and the density of the darts.
 */

import { escapeHtml, fill, translate } from "./texts.js";
import { fmt, NORM, NUMBERS, R } from "./board.js";
import { finite } from "./entities.js";

// Hits are counted per bed as S20, D16, T19, 25, BULL or MISS by the integration.
export function hitBeds(key) {
  const text = String(key);
  if (text === "BULL") return ["Bull"];
  if (text === "25") return ["25"];
  const match = /^([SDT])(\d{1,2})$/.exec(text);
  if (!match || !NUMBERS.includes(Number(match[2]))) return [];
  const number = match[2];
  return { S: [`SI${number}`, `SO${number}`], D: [`D${number}`], T: [`T${number}`] }[match[1]];
}

export function validHits(hits) {
  return Object.entries(hits && typeof hits === "object" ? hits : {})
    .map(([key, count]) => [key, Number(count)])
    .filter(([key, count]) => Number.isInteger(count) && count > 0 && (key === "MISS" || hitBeds(key).length));
}

export function heatLevels(hits, mode = "beds") {
  const levels = new Map();
  const add = (bed, count) => levels.set(bed, (levels.get(bed) || 0) + count);
  for (const [key, count] of validHits(hits)) {
    const beds = hitBeds(key);
    if (mode !== "numbers") {
      beds.forEach((bed) => add(bed, count));
      continue;
    }
    // Numbers mode sums singles, doubles and triples of a sector.
    const number = /^[SDT](\d{1,2})$/.exec(key)?.[1];
    const group = number ? ["SI", "T", "SO", "D"].map((bed) => `${bed}${number}`) : beds.length ? ["Bull", "25"] : [];
    group.forEach((bed) => add(bed, count));
  }
  return levels;
}

export function heatRatio(count, max) {
  return max > 1 ? Math.min(1, Math.max(0, (count - 1) / (max - 1))) : 1;
}

// The accessible scale, after viridis: from blue violet through teal to yellow in OKLCH, lighter
// at its dark end than viridis, so that a rarely hit bed stands out on the dark board. The
// table holds sRGB, because a browser that doesn't know oklch(), as on an old wall tablet,
// paints an SVG shape black. tests/frontend/heat-scale.test.mjs works it out from its stops.
const HEAT_SCALE = [
  "#5844bc", "#524ebe", "#4b58bf", "#4460bf", "#3d68be", "#3870bc", "#3577ba", "#357db7", "#3783b4",
  "#2f8ab4", "#2690b3", "#1f96b1", "#1c9cae", "#1ea2ab", "#27a7a7", "#32aca3", "#3fb09e", "#3eb69b",
  "#40bc98", "#44c193", "#4bc68d", "#55ca86", "#61cf7e", "#6ed374", "#7cd668", "#8cd861", "#9bdb59",
  "#aadd51", "#b9df48", "#c7e03f", "#d5e136", "#e3e32c", "#f1e323",
];

export function heatColor(ratio, palette) {
  const value = Math.min(1, Math.max(0, Number(ratio) || 0));
  // Thermal: from blue (rarely hit) through green and yellow to red (most hit).
  if (palette === "thermal") return `hsl(${Math.round(220 * (1 - value))}, 90%, 55%)`;
  return HEAT_SCALE[Math.round(value * (HEAT_SCALE.length - 1))];
}

// A scale from left to right, for a legend.
export const scaleGradient = (color) => `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map(color).join(", ")})`;

// How much of the board a colour covers: where the rarely hit start, and how much the most hit
// add. The lightness of the accessible scale tells the count only where little of the board
// shines through; the maps of the darts stay more see-through, as their blur fades into the board.
const HEAT_COVER = {
  beds: { accessible: [0.9, 0.05], thermal: [0.6, 0.35] },
  positions: { accessible: [0.5, 0.45], thermal: [0.3, 0.6] },
  aim: { accessible: [0.5, 0.45], thermal: [0.35, 0.55] },
};

// The fill of a shape of the heatmap.
export function heatFill(ratio, palette, kind) {
  const [start, more] = HEAT_COVER[kind][palette === "thermal" ? palette : "accessible"];
  return `fill="${heatColor(ratio, palette)}" fill-opacity="${fmt(start + more * ratio)}"`;
}

export function topHits(hits, limit = 5) {
  return validHits(hits)
    .filter(([key]) => key !== "MISS")
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);
}

export function hitLabel(hass, key) {
  if (key === "BULL") return "Bull";
  if (key === "MISS") return translate(hass, "miss");
  return key;
}

export function visitBucket(score) {
  if (score >= 180) return "max";
  if (score >= 140) return "high";
  if (score >= 100) return "ton";
  if (score >= 60) return "good";
  return "low";
}

// "Intel(R) Core(TM) i3-9100T CPU @ 3.10GHz" reads as "Intel Core i3-9100T".
export function shortProcessor(name) {
  if (typeof name !== "string") return "";
  return name
    .replace(/\((R|TM)\)/gi, "")
    .replace(/\s+CPU\b.*$|\s*@.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Completed visits of the visit sensor, newest first; malformed entries are skipped.
export function recentVisits(visits, limit = 5) {
  if (!Array.isArray(visits)) return [];
  return visits
    .filter((visit) => visit && Number.isFinite(visit.score) && visit.score >= 0 && Array.isArray(visit.segments))
    .slice(0, limit)
    .map((visit) => ({
      score: Math.round(visit.score),
      segments: visit.segments.filter((segment) => typeof segment === "string"),
      // What it was worth in its game; none for a visit without a game.
      worth: visit.worth,
    }));
}

// Finished sessions of the last-session sensor, newest first.
export function pastSessions(sessions, limit = 5) {
  if (!Array.isArray(sessions)) return [];
  return sessions
    .filter((session) => session && Number.isFinite(Date.parse(session.ended)) && session.darts > 0)
    .slice(0, limit)
    .map((session) => ({
      ended: Date.parse(session.ended),
      minutes: finite(session.duration_minutes),
      darts: finite(session.darts),
      average: finite(session.average),
      best: finite(session.highest_visit),
    }));
}

// Board events that change the visits of the training card, and the most visits it shows.
export const VISIT_EVENTS = ["visit_completed", "visit_undone", "session_started"];
export const HISTORY_LIMIT = 60;
// The slots a narrow chart of the last visits shows.
export const HISTORY_NARROW = 10;

// The visits of the session after rows of the board events entity, as the recorder
// or the history stream deliver them, on top of the visits known so far: a session
// start empties the list, a completed visit joins it, and an undone visit leaves it
// again (its darts come back as a new visit). The bot's visits count for nobody.
export function visitsFromHistory(rows, since = 0, known = []) {
  let visits = [...known];
  for (const row of Array.isArray(rows) ? rows : []) {
    const attributes = row?.a || row?.attributes;
    const type = attributes?.event_type;
    const time = Date.parse(row?.s ?? row?.state);
    // The start sensor has whole seconds, so a visit of the previous session
    // can fall into the same second; the start event itself is precise.
    if (!Number.isFinite(time) || time < since) continue;
    if (type === "session_started") {
      visits = [];
      continue;
    }
    if (type === "visit_undone") {
      visits = visits.slice(0, -1);
      continue;
    }
    if (type !== "visit_completed" || attributes.bot === true) continue;
    const score = Number(attributes.score);
    if (!Number.isFinite(score)) continue;
    visits.push({
      time,
      score,
      darts: Number(attributes.darts) || 0,
      segments: Array.isArray(attributes.segments) ? attributes.segments.map(String) : [],
    });
  }
  return visits;
}

// Groupings and positions -----------------------------------------------------

// The groupings of a player or the session, at most `limit` beds.
export function spreadView(groups, limit = 3) {
  return (Array.isArray(groups) ? groups : [])
    .filter(
      (group) =>
        group &&
        typeof group.target === "string" &&
        ["darts", "offset_x", "offset_y", "r50", "r80"].every((key) => Number.isFinite(group[key]))
    )
    .slice(0, limit)
    .map((group) => ({ ...group, change: finite(group.change) }));
}

// "6 mm left of center, 2 mm high", in board directions as the player sees them.
export function offsetText(ui, group) {
  const { t, format } = ui;
  const mm = (value) => fill(t("unit_mm"), { value: format(Math.abs(value)) });
  const parts = [];
  if (Math.abs(group.offset_x) >= 1) {
    parts.push(fill(t(group.offset_x < 0 ? "spread_left" : "spread_right"), { distance: mm(group.offset_x) }));
  }
  if (Math.abs(group.offset_y) >= 1) {
    parts.push(fill(t(group.offset_y < 0 ? "spread_low" : "spread_high"), { distance: mm(group.offset_y) }));
  }
  return parts.join(", ") || t("spread_centered");
}

export function spreadHtml(groups, ui) {
  const { t, format, label } = ui;
  const mm = (value) => fill(t("unit_mm"), { value: format(Math.abs(value)) });
  return groups
    .map((group) => {
      const text = [
        fill(t("spread_group"), { r50: mm(group.r50) }),
        fill(t("spread_group80"), { r80: mm(group.r80) }),
        offsetText(ui, group),
      ].join(" · ");
      const changed = group.change !== null && Math.abs(group.change) >= 1;
      const change = changed
        ? `<span class="group-change ${group.change < 0 ? "better" : "worse"}">${escapeHtml(
            fill(t(group.change < 0 ? "spread_tighter" : "spread_wider"), { value: mm(group.change) })
          )}</span>`
        : "";
      return (
        `<div class="group" data-target="${escapeHtml(group.target)}"><span class="group-target">${escapeHtml(
          label(group.target)
        )}</span><span class="group-text">${escapeHtml(text)}</span>${change}</div>`
      );
    })
    .join("");
}

// A smoothed density of dart positions on a grid over the board, in millimetres.
const DENSITY_CELL = 8;
const DENSITY_SIGMA = 8;
// The newest darts are also drawn as dots, up to this many.
const POSITION_DOTS = 300;
// The edge of the board with its number ring, as positions count: a dart beyond it
// missed the board, and the board is all the drawing shows.
const BOARD_EDGE = R.board / NORM;

const onBoard = (x, y) => Number.isFinite(x) && Number.isFinite(y) && Math.hypot(x, y) <= BOARD_EDGE;
export const validPositions = (positions) =>
  (Array.isArray(positions) ? positions : []).filter(
    (position) => Array.isArray(position) && onBoard(position[0], position[1])
  );

// The darts of the current visit that the session logs once the visit is booked: every
// dart of the visit the board saw on it, not the bot's.
export const visitPositions = (throws) =>
  (Array.isArray(throws) ? throws : [])
    .filter((dart) => Number.isInteger(dart?.dart) && dart.bot !== true)
    .map((dart) => [dart.x, dart.y])
    .filter(([x, y]) => onBoard(x, y));
// When the newest visit was booked; the visit sensor lists the recent visits newest first.
export const newestVisit = (state) => state?.attributes?.recent_visits?.[0]?.time;

export function positionsDensity(positions) {
  const cells = new Map();
  const reach = Math.ceil((3 * DENSITY_SIGMA) / DENSITY_CELL);
  for (const [nx, ny] of validPositions(positions)) {
    const x = nx * NORM;
    const y = -ny * NORM;
    const column = Math.round(x / DENSITY_CELL);
    const row = Math.round(y / DENSITY_CELL);
    for (let i = column - reach; i <= column + reach; i += 1) {
      for (let j = row - reach; j <= row + reach; j += 1) {
        const dx = i * DENSITY_CELL - x;
        const dy = j * DENSITY_CELL - y;
        const weight = Math.exp(-(dx * dx + dy * dy) / (2 * DENSITY_SIGMA * DENSITY_SIGMA));
        if (weight < 0.01) continue;
        const key = `${i},${j}`;
        cells.set(key, (cells.get(key) || 0) + weight);
      }
    }
  }
  return cells;
}

// The density in the heatmap colours, softened by a blur, and the newest darts as dots;
// the darts of the current visit count for the density and stand out as pins.
export function positionsHtml(positions, live, palette) {
  const valid = validPositions(positions);
  const current = validPositions(live);
  const cells = positionsDensity([...valid, ...current]);
  let max = 0;
  for (const value of cells.values()) max = Math.max(max, value);
  const half = DENSITY_CELL / 2;
  const density = [...cells.entries()]
    .filter(([, value]) => value >= max * 0.04)
    .map(([key, value]) => {
      const [column, row] = key.split(",").map(Number);
      const ratio = value / max;
      return (
        `<rect x="${fmt(column * DENSITY_CELL - half)}" y="${fmt(row * DENSITY_CELL - half)}" ` +
        `width="${DENSITY_CELL}" height="${DENSITY_CELL}" ${heatFill(ratio, palette, "positions")}/>`
      );
    })
    .join("");
  const dots = valid
    .slice(-POSITION_DOTS)
    .map(([x, y]) => `<circle class="position" cx="${fmt(x * NORM)}" cy="${fmt(-y * NORM)}" r="2.2"/>`)
    .join("");
  const pins = current
    .map(([x, y]) => `<circle class="position live" cx="${fmt(x * NORM)}" cy="${fmt(-y * NORM)}" r="6"/>`)
    .join("");
  return `<g class="density" filter="url(#ad-density)">${density}</g><g class="positions">${dots}${pins}</g>`;
}
