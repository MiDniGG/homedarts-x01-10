/*
 * The aim map: where a player scores the most per dart, from their own spread.
 */

import { escapeHtml, fill } from "./texts.js";
import { fmt, NUMBERS, R } from "./board.js";
import { heatFill, offsetText } from "./training.js";

// Where a player scores the most per dart, from their own spread, as aim.py of the
// integration has it (Tibshirani, Price and Taylor, "A statistician plays darts", 2011):
// the points per dart at an aim point are the mean score of 1,000 fixed draws of the
// player's error, each landing point rounded to the millimetre, on a 2 mm grid over the
// board. Home Assistant finds the best aim and its points; the card draws the points of
// every aim point, to the last digit those of Home Assistant. aimSegment, aimDraws and
// aimField also run in a Web Worker, so they take the geometry with the request and use
// nothing else of this module.
const AIM_DRAWS = 1000;
const AIM_GRID = 2;
const AIM_MODEL_KEYS = ["offset_x", "offset_y", "sd_x", "sd_y", "correlation"];
// The beds the best aim is compared with, as Home Assistant sends them.
const AIM_COMPARED = ["T20", "T19", "BULL"];
// Every third point of the grid is drawn, a cell of 6 mm, softened by the blur of the
// density; the colors run from this share of the most points per dart to the most.
const AIM_CELL = 3;
export const AIM_FLOOR = 0.6;

// The number and multiplier of the bed at a point in whole millimetres, as aim.py has
// it: the rings compared by the square of the distance, which is exact, and a point
// exactly between two sectors in the one that rounding half to even picks, as Python does.
export function aimSegment(x, y, geometry) {
  const [bull, outerBull, trebleIn, trebleOut, doubleIn, doubleOut] = geometry.rings;
  const square = x * x + y * y;
  if (square <= bull * bull) return [25, 2];
  if (square <= outerBull * outerBull) return [25, 1];
  if (square > doubleOut * doubleOut) return [0, 0];
  const sector = (Math.atan2(x, y) * (180 / Math.PI)) / 18;
  let index = Math.round(sector);
  if (index - sector === 0.5 && index % 2 !== 0) index -= 1;
  const number = geometry.numbers[((index % 20) + 20) % 20];
  if (square > trebleIn * trebleIn && square <= trebleOut * trebleOut) return [number, 3];
  return [number, square > doubleIn * doubleIn ? 2 : 1];
}

// Pairs of standard normal numbers, spread evenly: a Fibonacci lattice of the unit square,
// mapped by the Box-Muller transform.
export function aimDraws(count) {
  const golden = (Math.sqrt(5) - 1) / 2;
  const draws = new Float64Array(2 * count);
  for (let index = 0; index < count; index += 1) {
    const radius = Math.sqrt(-2 * Math.log((index + 0.5) / count));
    const angle = 2 * Math.PI * ((index * golden) % 1);
    draws[2 * index] = radius * Math.cos(angle);
    draws[2 * index + 1] = radius * Math.sin(angle);
  }
  return draws;
}

// The points per dart at every aim point of the grid, row by row from the bottom, -1 off
// the board, and the most of them.
export function aimField(request) {
  const { model, geometry, draws: count, grid } = request;
  const board = geometry.rings[5];
  const reach = 2 * board;
  const edge = board + reach;
  const width = 2 * edge + 1;
  // The points of every millimetre around the board.
  const cells = new Uint8Array(width * width);
  for (let y = -board; y <= board; y += 1) {
    for (let x = -board; x <= board; x += 1) {
      const [number, multiplier] = aimSegment(x, y, geometry);
      cells[(y + edge) * width + x + edge] = number * multiplier;
    }
  }
  // Where the draws land, as offsets in those cells; a draw beyond the reach misses the
  // board from every aim point on it and scores nothing.
  const draws = aimDraws(count);
  const spread = Math.sqrt(1 - model.correlation * model.correlation);
  const landing = [];
  for (let index = 0; index < count; index += 1) {
    const first = draws[2 * index];
    const second = draws[2 * index + 1];
    const x = Math.floor(model.offset_x + model.sd_x * first + 0.5);
    const y = Math.floor(model.offset_y + model.sd_y * (model.correlation * first + spread * second) + 0.5);
    if (Math.abs(x) <= reach && Math.abs(y) <= reach) landing.push(y * width + x);
  }
  const offsets = Int32Array.from(landing);
  const side = Math.floor(board / grid);
  const size = 2 * side + 1;
  const field = new Float32Array(size * size).fill(-1);
  let high = 0;
  for (let row = 0; row < size; row += 1) {
    const y = (row - side) * grid;
    for (let column = 0; column < size; column += 1) {
      const x = (column - side) * grid;
      if (x * x + y * y > board * board) continue;
      const base = (y + edge) * width + x + edge;
      let sum = 0;
      for (let index = 0; index < offsets.length; index += 1) sum += cells[base + offsets[index]];
      field[row * size + column] = sum / count;
      high = Math.max(high, sum / count);
    }
  }
  return { size, grid, field, high };
}

// The error model of a player or the session with the best aim of Home Assistant, or how
// many darts at a treble it has and needs.
export function aimView(aim) {
  const count = (value, otherwise) => (Number.isInteger(value) && value >= 0 ? value : otherwise);
  const darts = count(aim?.darts, 0);
  const needed = count(aim?.needed, 30);
  const best = aim?.best;
  const valid =
    AIM_MODEL_KEYS.every((key) => Number.isFinite(aim?.[key])) &&
    aim.sd_x > 0 &&
    aim.sd_y > 0 &&
    Math.abs(aim.correlation) < 1 &&
    typeof best?.bed === "string" &&
    [best.x, best.y].every(Number.isInteger) &&
    Number.isFinite(best.expected);
  if (!valid) return { darts, needed, model: null, key: null, best: null, compared: [] };
  const model = Object.fromEntries(AIM_MODEL_KEYS.map((key) => [key, aim[key]]));
  const compared = AIM_COMPARED.filter((bed) => bed !== best.bed && Number.isFinite(best.compared?.[bed])).map(
    (bed) => ({ bed, expected: best.compared[bed] })
  );
  return {
    darts,
    needed,
    model,
    key: AIM_MODEL_KEYS.map((key) => model[key]).join("|"),
    best: { bed: best.bed, x: best.x, y: best.y, expected: best.expected },
    compared,
  };
}

// What the worker needs for a model: the draws, the grid and the board.
export const aimRequest = (model) => ({
  model,
  geometry: { rings: [R.bull, R.outerBull, R.trebleIn, R.trebleOut, R.doubleIn, R.doubleOut], numbers: NUMBERS },
  draws: AIM_DRAWS,
  grid: AIM_GRID,
});

// The script of the worker: the functions above and an answer to every request.
const aimWorkerSource = () =>
  `${[aimSegment, aimDraws, aimField].map(String).join("\n")}\n` +
  "self.onmessage = (event) => {\n" +
  "  const field = aimField(event.data.request);\n" +
  "  self.postMessage({ id: event.data.id, field }, [field.field.buffer]);\n" +
  "};\n";

// The aim maps of a training card, from a Web Worker of its own, which starts with the first
// map and ends with the card. Where the page has no workers or allows none of its own, as
// with a strict content security policy, the card computes the maps itself.
export class AimFields {
  constructor() {
    // undefined until the first map, null without a worker.
    this.worker = undefined;
    this.jobs = new Map();
    this.next = 0;
  }

  _worker() {
    if (this.worker !== undefined) return this.worker;
    this.worker = null;
    if (typeof window.Worker !== "function" || typeof window.URL?.createObjectURL !== "function") return null;
    try {
      const url = window.URL.createObjectURL(new window.Blob([aimWorkerSource()], { type: "text/javascript" }));
      const worker = new window.Worker(url);
      // The worker holds on to its script; the address is needed no longer.
      window.URL.revokeObjectURL(url);
      worker.onmessage = ({ data }) => {
        const job = this.jobs.get(data.id);
        this.jobs.delete(data.id);
        job.resolve(data.field);
      };
      // A worker that can't start leaves its maps, and every later one, to the card.
      worker.onerror = () => {
        worker.terminate();
        this.worker = null;
        const jobs = [...this.jobs.values()];
        this.jobs.clear();
        for (const job of jobs) job.resolve(aimField(job.request));
      };
      this.worker = worker;
    } catch {
      // The card computes the maps.
    }
    return this.worker;
  }

  // The points per dart of a request.
  compute(request) {
    return new Promise((resolve) => {
      const worker = this._worker();
      if (!worker) {
        resolve(aimField(request));
        return;
      }
      this.next += 1;
      this.jobs.set(this.next, { request, resolve });
      worker.postMessage({ id: this.next, request });
    });
  }

  // The card left the page: the worker ends, and maps on their way come to nothing.
  stop() {
    this.worker?.terminate();
    this.worker = undefined;
    const jobs = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of jobs) job.resolve(null);
  }
}

// The points per dart in the heatmap colors, from AIM_FLOOR of the most to the most, with
// the best aim as a ring.
export function aimHtml(field, best, palette) {
  const low = field.high * AIM_FLOOR;
  const side = (field.size - 1) / 2;
  const half = (AIM_CELL * field.grid) / 2;
  const cells = [];
  for (let row = side % AIM_CELL; row < field.size; row += AIM_CELL) {
    for (let column = side % AIM_CELL; column < field.size; column += AIM_CELL) {
      const value = field.field[row * field.size + column];
      if (!(value > low)) continue;
      const ratio = (value - low) / (field.high - low);
      const x = (column - side) * field.grid;
      const y = -(row - side) * field.grid;
      cells.push(
        `<rect x="${fmt(x - half)}" y="${fmt(y - half)}" width="${2 * half}" height="${2 * half}" ` +
          `${heatFill(ratio, palette, "aim")}/>`
      );
    }
  }
  const at = `cx="${best.x}" cy="${-best.y}"`;
  return (
    `<g class="density" filter="url(#ad-density)">${cells.join("")}</g>` +
    `<g class="aim"><circle class="aim-shadow" ${at} r="7"/><circle class="aim-best" ${at} r="7"/>` +
    `<circle class="aim-dot" ${at} r="2"/></g>`
  );
}

// The best aim and the beds compared with it: the bed, its points per dart and how many
// fewer than the best, for the list below the board and for screen readers.
export function aimRows(view, ui) {
  const { t, format } = ui;
  return [
    { bed: view.best.bed, text: fill(t("aim_best"), { points: format(view.best.expected, 1) }), change: "" },
    ...view.compared.map(({ bed, expected }) => {
      // To the tenth that the card shows; a bed as good as the best shows no difference.
      const change = Math.round((expected - view.best.expected) * 10) / 10;
      return { bed, text: fill(t("aim_points"), { points: format(expected, 1) }), change: change ? format(change, 1) : "" };
    }),
  ];
}

export function aimSummaryHtml(view, ui) {
  const { t, format, label } = ui;
  const rows = aimRows(view, ui).map(
    ({ bed, text, change }) =>
      `<div class="group" data-target="${escapeHtml(bed)}"><span class="group-target">${escapeHtml(label(bed))}</span>` +
      `<span class="group-text">${escapeHtml(text)}</span>` +
      `${change ? `<span class="group-change worse">${escapeHtml(change)}</span>` : ""}</div>`
  );
  // Whole millimetres, as the groupings show them.
  const mm = (value) => fill(t("unit_mm"), { value: format(value) });
  const model = fill(t("aim_model"), {
    darts: format(view.darts),
    across: mm(view.model.sd_x),
    up: mm(view.model.sd_y),
  });
  return `${rows.join("")}<p class="muted aim-model">${escapeHtml(`${model} · ${offsetText(ui, view.model)}`)}</p>`;
}
