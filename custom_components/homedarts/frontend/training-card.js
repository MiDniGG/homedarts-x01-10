/*
 * homedarts-training-card: the local training session with a hit heatmap, statistics,
 * personal bests, the most hit beds and the recent visits.
 */

import { styles } from "./older-browsers.js";
import { cssColor, escapeHtml, fill, formatDateTime, language } from "./texts.js";
import { bedPath, boardSvg, fmt, numbersSvg, STATUS_COLORS, VISIT_COLORS } from "./board.js";
import { finite, HEAT_MODES, named, nameKey, TRAINING_DEFAULTS, TRAINING_KEYS, usable } from "./entities.js";
import { openPage, viewPage, withFocus } from "./page.js";
import { BASE_CSS, cueHtml, DIALOG_CSS } from "./styles.js";
import {
  heatColor,
  heatFill,
  heatLevels,
  heatRatio,
  HISTORY_LIMIT,
  HISTORY_NARROW,
  hitLabel,
  newestVisit,
  pastSessions,
  positionsHtml,
  scaleGradient,
  spreadHtml,
  spreadView,
  topHits,
  validHits,
  validPositions,
  VISIT_EVENTS,
  visitBucket,
  visitPositions,
  visitsFromHistory,
} from "./training.js";
import {
  editPlans,
  PLAN_LIMITS,
  planProblem,
  planRows,
  plansEditorHtml,
  storedPlans,
  weekdayNames,
} from "./plans.js";
import { bestsHtml, bestsView } from "./players.js";
import { formHtml, formView, WEAK_SPOT } from "./form.js";
import { AIM_FLOOR, AimFields, aimHtml, aimRequest, aimRows, aimSummaryHtml, aimView } from "./aim-map.js";

const TRAINING_CSS = `${BASE_CSS}${DIALOG_CSS}
  .training header .plans-open { flex: 0 0 auto; min-height: 32px; }
  @media (any-pointer: coarse) { .training header .plans-open { min-height: 40px; } }
  /* On a phone the start of the session goes below the title, which keeps its line. */
  @container (max-width: 520px) {
    .training header { flex-wrap: wrap; row-gap: 2px; }
    .training header .title { flex: 1 1 0; }
    .training header .since { order: 1; flex-basis: 100%; }
  }
  .plans-dialog { width: min(560px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); }
  .plans-list, .plan-steps { display: grid; gap: 12px; margin: 0 0 12px; padding: 0; list-style: none; }
  .plan-edit fieldset {
    margin: 0; padding: 12px; border-radius: 12px; min-width: 0;
    border: 1px solid var(--divider-color, rgba(127,127,127,.3));
  }
  .plan-edit legend { padding: 0 4px; font-size: 14px; font-weight: 700; }
  .plan-days { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .plan-days-label { flex: 1 0 100%; font-size: 13px; font-weight: 600; }
  .plan-days .day {
    min-width: 44px; min-height: 36px; padding: 0 10px; border-radius: 999px; font: inherit; font-size: 13px;
    font-weight: 600; color: var(--primary-text-color); background: none;
    border: 2px solid var(--divider-color, rgba(127,127,127,.3));
  }
  .plan-days .day[aria-pressed="true"] { color: #fff; background: var(--ad-accent-fill); border-color: var(--ad-accent-fill); }
  .plan-steps { gap: 8px; }
  .plan-step { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .plan-step-number { min-width: 1.5em; font-weight: 700; color: var(--ad-muted-text); font-variant-numeric: tabular-nums; }
  .plan-step :is(select, input) {
    min-height: 44px; box-sizing: border-box; padding: 0 10px; border-radius: 12px; font: inherit;
    font-size: max(16px, 1em); color: var(--primary-text-color); background: none;
    border: 2px solid var(--divider-color, rgba(127,127,127,.3));
  }
  .plan-step :is(select, input):focus-visible { outline: 2px solid var(--ad-accent); outline-offset: 2px; }
  .plan-step .plan-game { flex: 1 1 12em; min-width: 0; }
  .plan-step .plan-amount { width: 6em; }
  .plan-step .step-remove {
    min-width: 44px; min-height: 44px; border: 0; border-radius: 12px; background: none; font: inherit;
    font-size: 20px; color: var(--ad-muted-text);
  }
  .plan-edit-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .plan-edit-actions .plan-remove { color: var(--ad-error-text); }
  .plans-add { width: 100%; margin-bottom: 12px; }
  .training { display: flex; flex-direction: column; gap: 18px; padding: 18px; box-sizing: border-box; }
  .hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
  .average {
    font-size: clamp(44px, 14cqw, 72px); font-weight: 800; line-height: 1; letter-spacing: -0.04em;
    color: var(--primary-text-color); font-variant-numeric: tabular-nums;
  }
  .average-label { font-size: 12px; color: var(--secondary-text-color); margin-top: 4px; }
  .totals { display: flex; gap: 18px; }
  .daily { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; }
  .streak {
    padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; white-space: nowrap;
    color: color-mix(in srgb, #ff8a00 55%, var(--primary-text-color, #212121));
    background: color-mix(in srgb, #ff8a00 14%, transparent);
  }
  .goal { flex: 1 1 180px; display: flex; align-items: center; gap: 8px; min-width: 0; }
  .goal-bar {
    flex: 1; height: 6px; border-radius: 999px; overflow: hidden;
    background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
  }
  .goal-bar span { display: block; height: 100%; border-radius: inherit; background: var(--ad-accent); transition: width .4s; }
  .goal.reached .goal-bar span { background: ${STATUS_COLORS.ready}; }
  .goal-text { font-size: 12px; color: var(--secondary-text-color); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .total .value { font-size: 22px; font-weight: 700; color: var(--primary-text-color); font-variant-numeric: tabular-nums; text-align: right; }
  .total .name { font-size: 11px; color: var(--secondary-text-color); text-align: right; }
  /* Whether the player gets better: a row per skill, its bar on the scale that all share. */
  .form { padding: 14px 16px; border-radius: 16px; background: color-mix(in srgb, var(--ad-accent) 7%, transparent); }
  .form-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; }
  .form-said { margin: 8px 0 12px; font-size: 16px; font-weight: 700; line-height: 1.35; color: var(--primary-text-color); }
  .form-said .said-up { color: var(--ad-ok-text); }
  .form-said .said-down { color: var(--ad-error-text); }
  .skills { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
  .skill { display: grid; grid-template-columns: minmax(0, 11em) minmax(0, 1fr) minmax(8em, 1.2fr); gap: 2px 14px; align-items: center; font-size: 14px; }
  .skill-name { font-weight: 600; color: var(--primary-text-color); overflow-wrap: break-word; }
  .skill-figures { display: flex; flex-wrap: wrap; gap: 0 10px; font-variant-numeric: tabular-nums; }
  .skill-change { color: var(--ad-muted-text); }
  .skill-change.up { font-weight: 700; color: var(--ad-ok-text); }
  .skill-change.down { font-weight: 700; color: var(--ad-error-text); }
  .skill-level { display: flex; align-items: center; gap: 10px; }
  .skill-level b { min-width: 2em; text-align: right; font-variant-numeric: tabular-nums; color: var(--primary-text-color); }
  .skill-bar { flex: 1; height: 10px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--primary-text-color) 10%, transparent); }
  .skill-bar span { display: block; height: 100%; border-radius: inherit; background: color-mix(in srgb, var(--ad-accent) 55%, var(--ad-muted-text)); }
  .skill.focus .skill-bar span { background: ${STATUS_COLORS.stopped}; }
  .form-hint { margin: 10px 0 0; font-size: 12px; }
  .form-next { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; margin-top: 12px; }
  .form-words { flex: 1 1 220px; display: grid; gap: 2px; min-width: 0; font-size: 13px; }
  .form-words b { font-size: 16px; color: var(--primary-text-color); }
  .form-next button.action { flex: 0 0 auto; min-width: 8em; }
  @container (max-width: 560px) {
    .skill { grid-template-columns: auto minmax(0, 1fr); }
    .skill-figures { justify-content: flex-end; font-size: 13px; }
    .skill-level { grid-column: 1 / -1; }
    .form-next button.action { flex: 1 1 100%; }
  }
  .body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; align-items: start; }
  .body.single { grid-template-columns: minmax(0, 1fr); }
  @container (max-width: 560px) { .body { grid-template-columns: minmax(0, 1fr); } }
  .heat { display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .heat-frame { position: relative; width: min(100%, 380px); aspect-ratio: 1; }
  /* The hits of a tapped bed, over the bottom of the board. */
  .heat-caption {
    position: absolute; left: 50%; bottom: 0; transform: translateX(-50%); padding: 3px 10px; border-radius: 999px;
    font-size: 12px; font-weight: 700; white-space: nowrap; pointer-events: none; color: var(--primary-text-color);
    --ad-card-fill: var(--ha-card-background, var(--card-background-color, #fff));
    background: linear-gradient(var(--ad-card-fill), var(--ad-card-fill)), var(--primary-background-color, #fff); box-shadow: 0 1px 4px rgba(0,0,0,.25);
  }
  .heat-caption:empty { opacity: 0; }
  .heat-bed { stroke: rgba(0,0,0,.25); stroke-width: .6; }
  .legend { width: min(100%, 320px); display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 8px; }
  /* The outline keeps both ends of the scale visible on a light and a dark theme. */
  .legend-bar { height: 8px; border-radius: 999px; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 45%, transparent); }
  .side { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
  .tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; border-radius: 14px; }
  .tile {
    min-width: 0; padding: 10px 8px; border-radius: 14px; text-align: center;
    background: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
  }
  .tile .value { font-size: 20px; font-weight: 800; color: var(--primary-text-color); font-variant-numeric: tabular-nums; white-space: nowrap; }
  /* A long name takes a second line on a phone instead of losing its end. */
  .tile .name { font-size: 11px; line-height: 1.25; color: var(--ad-muted-text); overflow-wrap: break-word; hyphens: auto; }
  .tile.hot .value { color: var(--ad-gold-text); }
  @container (max-width: 380px) { .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .side > .details { align-self: flex-end; margin-top: -10px; }
  .bests dl { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 6px 18px; margin: 8px 0 0; }
  .bests dl > div { display: flex; justify-content: space-between; gap: 10px; min-width: 0; }
  .bests dt { font-size: 12px; color: var(--secondary-text-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bests dd { margin: 0; font-size: 13px; font-weight: 700; color: var(--primary-text-color); font-variant-numeric: tabular-nums; white-space: nowrap; }
  /* The rows share their columns, so that every bar ends where the others do. */
  .top { display: grid; grid-template-columns: 3.2em minmax(0, 1fr) auto; gap: 6px 10px; }
  .top > .empty-hint { grid-column: 1 / -1; }
  /* The columns of .top again before subgrid, for a browser that doesn't know it. */
  .top-row {
    display: grid; grid-column: 1 / -1; grid-template-columns: 3.2em minmax(0, 1fr) auto;
    grid-template-columns: subgrid; column-gap: 10px; align-items: center; font-size: 13px;
  }
  .top-row .count { text-align: right; }
  .top-row .key { font-weight: 800; color: var(--primary-text-color); }
  .top-row .bar { height: 8px; border-radius: 999px; background: color-mix(in srgb, var(--primary-text-color) 8%, transparent); overflow: hidden; }
  .top-row .fill { height: 100%; border-radius: inherit; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 45%, transparent); }
  .top-row .count { color: var(--secondary-text-color); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .history-chart {
    position: relative; height: 104px; display: flex; align-items: stretch; gap: 4px; margin-top: 8px;
    container-type: inline-size;
  }
  /* Before the first visit, a line of text needs no room for the bars. */
  .history-chart.bare { height: auto; margin-top: 0; }
  @container (max-width: 560px) { .visit-bar.far { display: none; } }
  .visit-bar {
    flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; justify-content: flex-end; align-items: center;
  }
  .visit-bar .fill {
    width: 100%; max-width: 30px; min-height: 3px; border-radius: 5px 5px 2px 2px;
    height: calc((100% - 16px) * var(--height));
  }
  .visit-bar .label {
    font-size: 11px; font-weight: 700; line-height: 14px; margin-bottom: 2px;
    color: var(--secondary-text-color); font-variant-numeric: tabular-nums; white-space: nowrap;
  }
  .visit-bar.empty .fill { background: color-mix(in srgb, var(--primary-text-color) 7%, transparent); height: 3px; }
  .average-line {
    position: absolute; left: 0; right: 0; bottom: calc((100% - 16px) * var(--height));
    border-top: 1px dashed var(--secondary-text-color); opacity: .55; pointer-events: none;
  }
  .footer-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
  .footer-row button.action { flex: 0 0 auto; }
  .footer-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
  .session-table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; font-variant-numeric: tabular-nums; }
  .session-table th {
    padding: 4px 6px; text-align: right; font-size: 11px; font-weight: 600; color: var(--secondary-text-color);
  }
  .session-table td {
    padding: 6px; text-align: right; color: var(--primary-text-color);
    border-top: 1px solid var(--divider-color, rgba(127,127,127,.2));
  }
  .session-table :is(th, td):first-child { text-align: left; }
  .empty-hint { font-size: 13px; color: var(--secondary-text-color); text-align: center; padding: 8px 0; }
  .heat-head { width: 100%; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .heat-controls { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
  .position { fill: #fff; fill-opacity: .85; stroke: rgba(0,0,0,.55); stroke-width: .6; }
  /* The darts of the current visit, like the pins of the live card. */
  .position.live { fill: #3182ce; fill-opacity: 1; stroke: #fff; stroke-width: 2; }
  /* The best aim of the aim map: a white ring on a dark one stands out on every color. */
  .aim-shadow { fill: none; stroke: rgba(0,0,0,.55); stroke-width: 5; }
  .aim-best { fill: none; stroke: #fff; stroke-width: 2.5; }
  .aim-dot { fill: #fff; stroke: rgba(0,0,0,.55); stroke-width: .8; }
  .aim-model { margin: 6px 0 0; font-size: 12px; }
  .heat .groups { width: 100%; display: grid; gap: 2px; }
  .group { display: grid; grid-template-columns: 3.4em minmax(0, 1fr) auto; gap: 10px; align-items: baseline; font-size: 13px; }
  .group-target {
    padding: 1px 0; border-radius: 8px; text-align: center; font-size: 12px; font-weight: 800;
    color: var(--ad-accent-text); border: 1px solid var(--ad-accent);
  }
  .group-change { font-size: 12px; font-weight: 700; white-space: nowrap; }
  .group-change.better { color: var(--ad-ok-text); }
  .group-change.worse { color: var(--ad-error-text); }
`;

const TRAINING_TILES = ["highest", "scores_100", "scores_140", "max", "triple_rate", "doubles", "bulls", "misses"];

// The class of the card, on the base of all cards.
export function trainingCard(CardBase) {
  return class AutodartsTrainingCard extends CardBase {
    static keys = TRAINING_KEYS;

    static defaults = TRAINING_DEFAULTS;

    static form = "training";

    constructor() {
      super();
      // The visits of the session and the time of the newest board event read for them.
      this._visits = [];
      this._historyTime = -Infinity;
      // The heatmap mode and whose darts it shows, as switched in the card.
      this._mode = null;
      this._source = null;
      this._positions = null;
      this._positionsFor = null;
      // The darts of the current visit last drawn, and the drawing of the positions.
      this._live = [];
      this._drawn = null;
      // The points per dart of the aim map last drawn, the model of the map computed or
      // on its way, and who computes them.
      this._aimField = null;
      this._aimFor = null;
      this._aimFields = new AimFields();
      this._aimDrawn = null;
      // The form of a player who did not practise alone last, and what it was asked for.
      this._form = null;
      this._formFor = null;
    }

    // A new configuration shows its own mode and player again.
    setConfig(config) {
      this._mode = null;
      this._source = null;
      super.setConfig(config);
    }

    getCardSize() {
      return 9;
    }

    _css() {
      return TRAINING_CSS;
    }

    // The history stream and the worker of the aim map end with the card; the stream
    // starts again when it returns, and the worker with the next map.
    disconnectedCallback() {
      super.disconnectedCallback();
      this._closeHistory();
      // A map on its way comes to nothing, and comes anew when the card returns.
      this._aimFields.stop();
      this._aimFor = this._aimField?.key ?? null;
    }

    connectedCallback() {
      super.connectedCallback();
      if (this._built) this._updateHistory();
    }

    // Only visits and session starts change the card; other board events leave it alone.
    // Of the current visit, only where its darts landed and the newest booked visit matter.
    _relevant(id, state) {
      if (id === this._ids.visit) {
        return `${newestVisit(state)}|${JSON.stringify(visitPositions(state?.attributes?.throws))}`;
      }
      if (id !== this._ids.events) return state;
      const type = state?.attributes?.event_type;
      if (this._event?.id !== id || VISIT_EVENTS.includes(type)) {
        this._event = { id, state };
      }
      return this._event.state;
    }

    _heatHtml(t) {
      const c = this._config;
      const modes = HEAT_MODES.map(
        (mode) => `<button type="button" data-mode="${mode}" aria-pressed="false">${t(`mode_${mode}`)}</button>`
      ).join("");
      const controls = c.show_heatmap_controls
        ? `<div class="heat-controls">
            <div class="segmented modes" role="group" aria-label="${t("mode")}">${modes}</div>
            <div class="segmented sources" role="group" aria-label="${t("heatmap_source")}" hidden></div>
          </div>`
        : "";
      return `
        <div class="heat">
          <div class="heat-head"><div class="section-label">${t("heatmap")}</div>${controls}</div>
          <div class="heat-frame">
            <svg viewBox="-230 -230 460 460" role="img" aria-label="${t("heatmap_label")}">
              <defs><filter id="ad-density" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="4"/>
              </filter></defs>
              <g class="face">${boardSvg(c.board_style)}</g>
              <g class="heat-layer"></g>
              <g class="numbers">${numbersSvg(c.board_style)}</g>
            </svg>
            <div class="heat-caption" aria-live="polite"></div>
          </div>
          <div class="legend">
            <span class="muted legend-min">1</span>
            <div class="legend-bar" style="background: ${scaleGradient((ratio) => heatColor(ratio, c.heatmap_palette))}"></div>
            <span class="muted legend-max">–</span>
          </div>
          <ul class="visually-hidden heat-list"></ul>
          <div class="groups" hidden></div>
        </div>`;
    }

    _sideHtml(t) {
      const c = this._config;
      const tiles = TRAINING_TILES.map(
        (key) => `<div class="tile" data-tile="${key}"><div class="value">–</div><div class="name">${t(key)}</div></div>`
      ).join("");
      return `
        <div class="side">
          ${
            c.show_stats
              ? `<div class="tiles" role="group" aria-label="${t("statistics")}">${tiles}</div>` +
                `<button type="button" class="link details" aria-label="${t("statistics_label")}">` +
                `${t("details")}${cueHtml("details", true)}</button>`
              : ""
          }
          ${
            c.show_top
              ? `<div class="top-section"><div class="section-label">${t("top")}</div><div class="top"></div></div>`
              : ""
          }
        </div>`;
    }

    _bodyHtml(t) {
      const c = this._config;
      const side = c.show_stats || c.show_top;
      if (!c.show_heatmap && !side) return "";
      return `
        <div class="body${c.show_heatmap && side ? "" : " single"}">
          ${c.show_heatmap ? this._heatHtml(t) : ""}
          ${side ? this._sideHtml(t) : ""}
        </div>`;
    }

    _sessionsHtml(t) {
      return `
        <div class="sessions" hidden>
          <div class="section-label">${t("past_sessions")}</div>
          <table class="session-table">
            <thead><tr>
              <th>${t("session_end")}</th><th>${t("duration")}</th><th>${t("darts")}</th>
              <th>${t("average")}</th><th>${t("highest_short")}</th>
            </tr></thead>
            <tbody></tbody>
          </table>
        </div>`;
    }

    _footerHtml(t) {
      return `
        <div class="footer-row">
          <span class="muted session-state"></span>
          <div class="footer-actions">
            <button class="action" data-action="session" hidden></button>
            <button class="action" data-action="new_session">${t("new_session")}</button>
          </div>
        </div>`;
    }

    _build() {
      const c = this._config;
      const t = (key) => escapeHtml(this._t(key));
      // The drawings of the darts hold the colours of the configuration.
      this._drawn = null;
      this._aimDrawn = null;
      this.shadowRoot.innerHTML = `
        <style>${styles(TRAINING_CSS)}</style>
        <ha-card>
          <div class="root">
            <div class="training">
              <header>
                <div class="title"></div>
                <div class="muted since"></div>
                ${this._admin() ? `<button type="button" class="action plans-open">${t("plans_title")}</button>` : ""}
              </header>
              <div class="daily" hidden>
                <span class="streak" hidden><span aria-hidden="true">🔥</span> <span class="streak-text"></span></span>
                <div class="goal" hidden>
                  <div class="goal-bar" hidden><span></span></div>
                  <span class="goal-text"></span>
                </div>
              </div>
              <div class="hero">
                <div>
                  <div class="average">–</div>
                  <div class="average-label">${t("average_long")}</div>
                </div>
                <div class="totals">
                  <div class="total"><div class="value" data-total="darts">–</div><div class="name">${t("darts")}</div></div>
                  <div class="total"><div class="value" data-total="visits">–</div><div class="name">${t("visits")}</div></div>
                </div>
              </div>
              <div class="empty-hint" hidden>${t("no_darts")}</div>
              ${c.show_form ? `<div class="form" role="group" aria-label="${t("form_title")}" hidden></div>` : ""}
              ${this._bodyHtml(t)}
              ${c.show_bests ? `<div class="bests" hidden><div class="section-label">${t("personal_bests")}</div><dl></dl></div>` : ""}
              ${
                c.show_history
                  ? `<div class="history"><div class="section-label">${t("history")}</div><div class="history-chart"></div></div>`
                  : ""
              }
              ${c.show_sessions ? this._sessionsHtml(t) : ""}
              ${c.show_reset ? this._footerHtml(t) : ""}
              ${this._admin() ? this._plansDialogHtml(t) : ""}
            </div>
          </div>
        </ha-card>`;
      const root = this.shadowRoot;
      this._el = {
        title: root.querySelector(".title"),
        since: root.querySelector(".since"),
        daily: root.querySelector(".daily"),
        streak: root.querySelector(".streak"),
        streakText: root.querySelector(".streak-text"),
        goal: root.querySelector(".goal"),
        goalBar: root.querySelector(".goal-bar"),
        goalFill: root.querySelector(".goal-bar span"),
        goalText: root.querySelector(".goal-text"),
        average: root.querySelector(".average"),
        totals: Object.fromEntries([...root.querySelectorAll("[data-total]")].map((el) => [el.dataset.total, el])),
        empty: root.querySelector(".empty-hint"),
        heat: root.querySelector(".heat-layer"),
        heatSvg: root.querySelector(".heat-frame svg"),
        heatCaption: root.querySelector(".heat-caption"),
        heatList: root.querySelector(".heat-list"),
        legendMin: root.querySelector(".legend-min"),
        legendMax: root.querySelector(".legend-max"),
        modes: root.querySelector(".modes"),
        sources: root.querySelector(".sources"),
        groups: root.querySelector(".heat .groups"),
        tiles: Object.fromEntries(
          [...root.querySelectorAll("[data-tile]")].map((el) => [el.dataset.tile, el.querySelector(".value")])
        ),
        bests: root.querySelector(".bests"),
        bestList: root.querySelector(".bests dl"),
        top: root.querySelector(".top"),
        history: root.querySelector(".history-chart"),
        newSession: root.querySelector('[data-action="new_session"]'),
        session: root.querySelector('[data-action="session"]'),
        sessionState: root.querySelector(".session-state"),
        sessions: root.querySelector(".sessions"),
        sessionRows: root.querySelector(".session-table tbody"),
        form: root.querySelector(".form"),
        plansOpen: root.querySelector(".plans-open"),
        plansDialog: root.querySelector(".plans-dialog"),
      };
      if (this._el.plansDialog) this._buildPlans();
      this._el.newSession?.addEventListener("click", () => {
        if (this.preview) return;
        if (this._confirmed("new_session")) this._press(this._ids.newSession);
        this._confirmChanged();
      });
      this._el.session?.addEventListener("click", () => {
        if (this.preview || !this._ids.session) return;
        const running = this._state("session")?.state === "on";
        // Starting is harmless; ending needs a second tap like a new session.
        if (!running || this._confirmed("end_session")) {
          this._call("switch", running ? "turn_off" : "turn_on", { entity_id: this._ids.session });
        }
        this._confirmChanged();
      });
      this._el.form?.addEventListener("click", (event) => {
        if (event.target.closest("[data-form-start]")) this._startWeakSpot();
      });
      // A tap on the tiles opens the details; keyboards and screen readers have a button of their own.
      root.querySelector(".details")?.addEventListener("click", () => this._moreInfo(this._ids.darts));
      // A tap on a bed tells its hits, on a touch screen too.
      this._el.heatSvg?.addEventListener("click", (event) => {
        const title = event.target.closest(".heat-bed")?.querySelector("title");
        this._el.heatCaption.textContent = title ? title.textContent : "";
      });
      this._el.modes?.addEventListener("click", (event) => {
        const button = event.target.closest?.("button[data-mode]");
        if (!button) return;
        this._mode = button.dataset.mode;
        this._update();
      });
      this._el.sources?.addEventListener("click", (event) => {
        const button = event.target.closest?.("button[data-source]");
        if (!button) return;
        this._source = button.dataset.source;
        this._update();
      });
    }

    // The editor of the board's own training plans, for administrators: the plans,
    // each with its name, its weekdays and its steps, which the options of the board
    // keep in YAML as well.
    _plansDialogHtml(t) {
      return (
        `<dialog class="manage-dialog plans-dialog" aria-labelledby="plans-title"><form class="plans-form" novalidate>` +
        `<h2 id="plans-title">${t("plans_title")}</h2><p class="muted">${t("plans_hint")}</p>` +
        `<div class="plans-body"></div><p class="manage-error plans-error" role="alert" hidden></p>` +
        `<div class="controls"><button type="button" class="action plans-cancel">${t("manage_cancel")}</button>` +
        `<button type="submit" class="action primary plans-save">${t("plans_save")}</button></div></form></dialog>`
      );
    }

    _buildPlans() {
      const { plansOpen, plansDialog: dialog } = this._el;
      const body = dialog.querySelector(".plans-body");
      plansOpen.addEventListener("click", () => this._openPlans());
      dialog.querySelector(".plans-cancel").addEventListener("click", () => dialog.close());
      dialog.querySelector(".plans-form").addEventListener("submit", (event) => {
        event.preventDefault();
        this._savePlans();
      });
      // Typing changes only the rows; a choice, a tap on a weekday or a step added or
      // removed draws the plans anew.
      body.addEventListener("input", (event) => {
        if (event.target.tagName === "INPUT") this._editPlans(event.target);
      });
      body.addEventListener("change", (event) => {
        if (event.target.tagName === "SELECT") this._editPlans(event.target);
      });
      body.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-edit]");
        if (button) this._editPlans(button);
      });
      // The keyboard comes back to the button that opened the editor.
      dialog.addEventListener("close", () => {
        this._plans = null;
        plansOpen.focus();
      });
    }

    // The editor opens at once and fills with the plans once the integration sent them.
    async _openPlans() {
      if (this.preview) return;
      const dialog = this._el.plansDialog;
      const body = dialog.querySelector(".plans-body");
      // An answer counts only for the opening that asked for it.
      const opening = (this._opening = {});
      this._plans = null;
      this._plansError("");
      dialog.querySelector(".plans-save").disabled = true;
      this._setHtml(body, `<p class="muted">${escapeHtml(this._t("plans_loading"))}</p>`);
      dialog.showModal();
      try {
        const result = await this._hass.callWS({
          type: "homedarts/plans",
          device_id: this._deviceId,
          language: language(this._hass),
        });
        // Closed meanwhile: the next opening loads them again.
        if (!dialog.open || this._opening !== opening) return;
        this._planLimits = { ...PLAN_LIMITS, ...result.limits };
        this._plans = planRows(result.plans);
        dialog.querySelector(".plans-save").disabled = false;
        this._drawPlans(this._plans.length ? "plans:0:name" : "plans:add");
      } catch (failure) {
        if (this._opening !== opening) return;
        // Nothing to edit: no plans that a save could overwrite.
        this._setHtml(body, "");
        this._plansError(failure?.message || this._t("plans_load_failed"));
      }
    }

    _drawPlans(focus) {
      const body = this._el.plansDialog.querySelector(".plans-body");
      this._setHtml(body, plansEditorHtml(this._plans, this._ui(), this._planLimits, weekdayNames(this._hass)));
      withFocus(body, focus)?.focus();
    }

    _editPlans(control) {
      const focus = editPlans(this._plans, control);
      if (focus) this._drawPlans(focus);
    }

    _plansError(message) {
      const error = this._el.plansDialog.querySelector(".plans-error");
      error.textContent = message;
      error.hidden = !message;
    }

    // What the editor can tell itself it says at once; the integration checks the rest
    // and says what is wrong in the user's language.
    async _savePlans() {
      const dialog = this._el.plansDialog;
      const save = dialog.querySelector(".plans-save");
      if (save.disabled) return;
      const problem = planProblem(this._plans, this._planLimits);
      if (problem) {
        this._plansError(fill(this._t(problem[0]), problem[1]));
        return;
      }
      const opening = this._opening;
      save.disabled = true;
      try {
        await this._hass.callWS({
          type: "homedarts/save_plans",
          device_id: this._deviceId,
          plans: storedPlans(this._plans),
          language: language(this._hass),
        });
        if (this._opening === opening) dialog.close();
      } catch (failure) {
        if (this._opening !== opening) return;
        this._plansError(failure?.message || this._t("plans_failed"));
        save.disabled = false;
      }
    }

    _confirmChanged() {
      const button = this._el?.newSession;
      if (button) {
        const confirming = this._confirm === "new_session";
        button.textContent = this._t(confirming ? "confirm" : "new_session");
        button.classList.toggle("confirm", confirming);
        button.disabled = !this._ids.newSession;
      }
      const toggle = this._el?.session;
      if (toggle) {
        const running = this._state("session")?.state === "on";
        const confirming = running && this._confirm === "end_session";
        toggle.hidden = !this._ids.session;
        toggle.textContent = this._t(confirming ? "confirm_session" : running ? "end_session" : "start_session");
        toggle.classList.toggle("primary", !running);
        toggle.classList.toggle("confirm", confirming);
      }
      this._updateForm();
    }

    _updateSessions() {
      const el = this._el;
      const session = this._state("session");
      if (el.sessionState) {
        // The end of the last session as it was booked; the switch's last change is
        // also every restart of Home Assistant.
        const ended = pastSessions(this._state("lastSession")?.attributes?.sessions, 1)[0]?.ended;
        el.sessionState.textContent = !usable(session)
          ? ""
          : session.state === "on"
            ? this._t("session_running")
            : ended
              ? `${this._t("session_ended")} ${formatDateTime(this._hass, ended)}`
              : this._t("no_session");
      }
      if (!el.sessions) return;
      const sessions = pastSessions(this._state("lastSession")?.attributes?.sessions);
      const duration = (minutes) =>
        minutes === null
          ? "–"
          : minutes < 1
            ? this._t("under_a_minute")
            : fill(this._t("unit_minutes"), { value: this._format(minutes) });
      el.sessions.hidden = !sessions.length;
      this._setHtml(
        el.sessionRows,
        sessions
          .map((item) =>
            [
              formatDateTime(this._hass, item.ended),
              duration(item.minutes),
              this._format(item.darts),
              this._format(item.average, 1),
              this._format(item.best),
            ]
              .map((cell) => `<td>${escapeHtml(cell)}</td>`)
              .join("")
          )
          .map((row) => `<tr>${row}</tr>`)
          .join("")
      );
    }

    // The streak and today's darts towards the daily goal.
    _updateDaily() {
      const el = this._el;
      const streak = this._number("streak");
      const today = this._number("today");
      el.daily.hidden = !(streak > 0) && today === null;
      el.streak.hidden = !(streak > 0);
      el.streakText.textContent = `${this._format(streak)} ${this._t(streak === 1 ? "streak_day" : "streak_days")}`;
      el.goal.hidden = today === null;
      const attributes = this._state("today")?.attributes || {};
      const goal = Number(attributes.goal) || 0;
      el.goalBar.hidden = !goal;
      el.goalFill.style.width = goal ? `${Math.min(100, (today / goal) * 100)}%` : "0";
      el.goal.classList.toggle("reached", attributes.goal_reached === true);
      el.goalText.textContent = `${
        goal ? `${this._format(today)} / ${this._format(goal)}` : this._format(today)
      } ${this._t("darts_today")}`;
    }

    _updateBests() {
      if (!this._el.bests) return;
      const records = bestsView(this._state("bests"), this._state("streak"));
      this._el.bests.hidden = !records.length;
      this._setHtml(this._el.bestList, bestsHtml(records, this._ui()));
    }

    _update() {
      const c = this._config;
      const el = this._el;
      this.style.setProperty("--ad-accent", cssColor(c.accent_color, "var(--primary-color)"));
      el.title.textContent = c.title || `${this._t("training")} · ${this._deviceName()}`;
      el.since.textContent = this._since();
      this._updateDaily();

      const darts = this._number("darts");
      const points = this._number("points");
      const average = this._ids.average
        ? this._number("average")
        : darts > 0 && points !== null
          ? (points / darts) * 3
          : null;
      el.average.textContent = this._format(average, 1);
      el.totals.darts.textContent = this._format(darts);
      el.totals.visits.textContent = this._format(this._number("visits"));
      el.empty.hidden = darts > 0;
      const idle = this._state("session")?.state === "off";
      el.empty.textContent = this._t(idle ? "no_session_hint" : "no_darts");

      const tiles = el.tiles;
      if (tiles.highest) {
        for (const key of ["highest", "scores_100", "scores_140", "max", "doubles", "bulls", "misses"]) {
          tiles[key].textContent = this._format(this._number(key));
        }
        tiles.max.parentElement.classList.toggle("hot", this._number("max") > 0);
        const triples = this._number("triples");
        tiles.triple_rate.textContent = darts > 0 && triples !== null ? this._percent((triples / darts) * 100, 1) : "–";
      }

      this._updateHeatmap(darts);
      this._updateBests();
      this._updateHistory();
      this._updateSessions();
      this._confirmChanged();
    }

    // Whether the player gets better, and what to practise next: of whoever practised alone
    // last, or of the player whose darts the card shows, who may be another one.
    _formView() {
      const state = this._state("form");
      const last = formView(state ? { ...state.attributes, focus: state.state } : null);
      const source = this._heatSource();
      if (!last || !source || nameKey(last.player) === nameKey(source)) return last;
      this._loadForm(source);
      return this._form?.source === source ? this._form.view : null;
    }

    async _loadForm(source) {
      const key = this._positionsKey(source);
      if (this._formFor === key || typeof this._hass.callWS !== "function") return;
      this._formFor = key;
      let view;
      try {
        view = formView(await this._hass.callWS({ type: "homedarts/form", device_id: this._deviceId, player: source }));
      } catch {
        // As for the positions: the next update asks again.
        if (this._formFor === key) this._formFor = null;
        return;
      }
      if (this._formFor !== key) return;
      this._form = { source, view };
      this._updateForm();
    }

    _updateForm() {
      const el = this._el?.form;
      if (!el) return;
      const view = this._formView();
      el.hidden = !view;
      this._setHtml(el, view ? formHtml(view, this._ui(), this._confirm === "weak_spot") : "");
    }

    // One tap starts the training for the weak spot and goes to the scoreboard, where the
    // settings name it. A game on the board ends with it, so then it takes a second tap.
    _startWeakSpot() {
      if (this.preview) return;
      const game = this._state("game");
      const free = !usable(game) || game.state === "off";
      if (free || this._confirmed("weak_spot")) {
        const player = this._formView()?.player;
        this._call("homedarts", "start_plan", { ...this._entryData(), plan: WEAK_SPOT, ...(player ? { player } : {}) });
        const path = String(this._config.scoreboard_path ?? "").trim();
        if (path) openPage(viewPage(path));
      }
      this._updateForm();
    }

    // The heatmap mode chosen in the card, otherwise the configured one.
    _heatMode() {
      const mode = this._mode ?? this._config.mode;
      return HEAT_MODES.includes(mode) ? mode : "beds";
    }

    // Whose darts the heatmap shows: a player's name, or empty for the session.
    _heatSource() {
      return this._source ?? String(this._config.player ?? "").trim();
    }

    _profile(name) {
      const players = this._state("profiles")?.attributes?.players;
      return (Array.isArray(players) ? players : []).find((player) => nameKey(player?.name) === nameKey(name));
    }

    // The session or a player: hits for the beds and numbers, positions from the board.
    _updateHeatmap(darts) {
      const source = this._heatSource();
      const profile = source ? this._profile(source) : null;
      const hits = source ? profile?.hits : this._state("darts")?.attributes?.hits;
      this._updateHeatControls(source);
      if (this._el.heat && ["positions", "aim"].includes(this._heatMode())) this._loadPositions(source);
      this._updateHeat(hits);
      // A player's shares are of the hits the profile counted; darts of older versions have no hits.
      const counted = validHits(hits).reduce((sum, [, count]) => sum + count, 0);
      this._updateTop(hits, source ? counted : darts);
    }

    _updateHeatControls(source) {
      const el = this._el;
      if (el.heatSvg) {
        const labels = { positions: "positions_label", aim: "aim_label" };
        el.heatSvg.setAttribute("aria-label", this._t(labels[this._heatMode()] ?? "heatmap_label"));
      }
      if (!el.modes) return;
      for (const button of el.modes.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", String(button.dataset.mode === this._heatMode()));
      }
      const players = this._state("profiles")?.attributes?.players;
      const names = (Array.isArray(players) ? players : [])
        .filter((player) => named(player?.name) && (finite(player.darts_thrown) ?? 0) > 0)
        .map((player) => player.name)
        .sort((a, b) => a.localeCompare(b));
      if (source && !names.some((name) => nameKey(name) === nameKey(source))) names.push(source);
      el.sources.hidden = !names.length;
      this._setHtml(
        el.sources,
        ["", ...names]
          .map(
            (name) =>
              `<button type="button" data-source="${escapeHtml(name)}" data-focus="${escapeHtml(`source:${name}`)}" aria-pressed="${
                nameKey(name) === nameKey(source)
              }">${escapeHtml(name || this._t("heatmap_session"))}</button>`
          )
          .join("")
      );
    }

    // New positions come with every booked visit: a player's with the darts of the profile,
    // the session's with the newest recent visit, which an undone visit takes back, and
    // with a new session. Without the visit sensor, the visits of the session count them.
    // The recent visits change together with the darts of the visit, so its darts never
    // leave the board before they come back logged.
    _positionsKey(source) {
      const visit = this._state("visit");
      const count = source
        ? finite(this._profile(source)?.darts_thrown)
        : visit
          ? `${this._state("started")?.state}|${newestVisit(visit)}`
          : this._number("visits");
      return `${this._deviceId}|${source}|${count ?? ""}`;
    }

    // The darts of the current visit, while the session logs them.
    _livePositions(source) {
      if (source || this._state("session")?.state !== "on") return [];
      return visitPositions(this._state("visit")?.attributes?.throws);
    }

    // Only the aim map asks for the aim model, which Home Assistant works out anew for new
    // darts; an answer with it serves the positions, too.
    async _loadPositions(source) {
      const aim = this._heatMode() === "aim";
      const darts = this._positionsKey(source);
      const key = aim ? `${darts}|aim` : darts;
      const asked = this._positionsFor;
      if (asked === key || asked === `${darts}|aim` || typeof this._hass.callWS !== "function") return;
      this._positionsFor = key;
      let result;
      try {
        result = await this._hass.callWS({
          type: "homedarts/positions",
          device_id: this._deviceId,
          ...(source ? { player: source } : {}),
          ...(aim ? { aim: true } : {}),
        });
      } catch {
        // No answer is no board without positions: after a restart of Home Assistant or a
        // dropped connection, the drawing stays as it is and the next update asks again.
        if (this._positionsFor === key) this._positionsFor = null;
        return;
      }
      if (this._positionsFor !== key) return;
      const positions = validPositions(result?.positions);
      this._positions = {
        key,
        source,
        positions,
        spread: spreadView(result?.spread),
        aim: aim ? aimView(result?.aim) : null,
      };
      // An answer that arrives after a switch to beds or numbers waits for positions or the aim map.
      if (this._heatMode() === "positions") this._drawPositions();
      if (this._heatMode() === "aim") this._drawAim();
    }

    // Where the player or the session scores the most per dart: the points of every aim
    // point, which the worker computes once per model, with the best aim of Home Assistant.
    // Without enough darts at a treble, the card says how many are missing.
    _drawAim() {
      const el = this._el;
      const source = this._heatSource();
      const shown = this._positions?.source === source ? this._positions.aim : null;
      const view = shown?.model ? shown : null;
      if (view && this._aimFor !== view.key) this._loadAim(view.key, view.model);
      const ready = view && this._aimField?.key === view.key ? this._aimField : null;
      this._live = [];
      el.heatCaption.textContent = "";
      // The map is drawn once per field and best aim, not with every update of the card.
      if (ready && (this._aimDrawn?.field !== ready || this._aimDrawn.best !== view.best)) {
        this._aimDrawn = { source, field: ready, best: view.best, html: aimHtml(ready, view.best, this._config.heatmap_palette) };
      }
      // While the field of a new model is on its way, the last map of the same darts stays.
      const drawn = view && (ready || this._aimDrawn?.source === source) ? this._aimDrawn : null;
      const field = drawn?.field;
      this._setHtml(el.heat, drawn ? drawn.html : "");
      const ui = this._ui();
      this._setHtml(
        el.heatList,
        view
          ? aimRows(view, ui)
              .map(({ bed, text }) => `<li>${escapeHtml(`${ui.label(bed)}: ${text}`)}</li>`)
              .join("")
          : ""
      );
      el.legendMin.textContent = field ? this._format(field.high * AIM_FLOOR, 1) : "–";
      el.legendMax.textContent = field ? this._format(field.high, 1) : "–";
      el.groups.hidden = !shown;
      // Without a model, how many darts at a treble are missing: at least one.
      const more = () =>
        fill(this._t("aim_more"), {
          needed: this._format(shown.needed),
          missing: this._format(Math.max(shown.needed - shown.darts, 1)),
        });
      this._setHtml(
        el.groups,
        view ? aimSummaryHtml(view, ui) : shown ? `<div class="empty-hint">${escapeHtml(more())}</div>` : ""
      );
    }

    async _loadAim(key, model) {
      this._aimFor = key;
      const field = await this._aimFields.compute(aimRequest(model));
      // A newer model is on its way, or the card left the page.
      if (!field || this._aimFor !== key) return;
      this._aimField = { key, ...field };
      if (this._heatMode() === "aim") this._drawAim();
    }

    _drawPositions() {
      const el = this._el;
      if (!el.heat) return;
      const source = this._heatSource();
      const shown = this._positions?.source === source ? this._positions : null;
      // A visit booked just now keeps its darts on the board until they come back logged.
      const live = shown && this._positionsFor !== shown.key ? this._live : this._livePositions(source);
      this._live = live;
      const positions = shown?.positions ?? [];
      // The density is drawn once per answer and visit, not with every update of the card.
      const drawn = JSON.stringify(live);
      if (this._drawn?.shown !== shown || this._drawn.live !== drawn) {
        this._drawn = { shown, live: drawn, html: positionsHtml(positions, live, this._config.heatmap_palette) };
      }
      this._setHtml(el.heat, this._drawn.html);
      this._setHtml(el.heatList, "");
      const count = positions.length + live.length;
      el.legendMin.textContent = this._t("legend_few");
      el.legendMax.textContent = count ? this._t("legend_many") : "–";
      // Groupings need darts at a bed the game knows; without positions, the card says so.
      el.groups.hidden = !shown || (count > 0 && !shown.spread.length);
      this._setHtml(
        el.groups,
        shown && !count
          ? `<div class="empty-hint">${escapeHtml(this._t("positions_empty"))}</div>`
          : spreadHtml(shown?.spread ?? [], this._ui())
      );
    }

    _updateHeat(hits) {
      const el = this._el;
      if (!el.heat) return;
      if (this._heatMode() === "positions") {
        this._drawPositions();
        return;
      }
      if (this._heatMode() === "aim") {
        this._drawAim();
        return;
      }
      // Back in positions mode, no visit of long ago stays on the board.
      this._live = [];
      el.groups.hidden = true;
      el.legendMin.textContent = "1";
      const levels = heatLevels(hits, this._heatMode());
      const max = Math.max(0, ...levels.values());
      const counts = new Map(validHits(hits));
      const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
      // What a hit bed tells: its name, its hits and their share.
      const describe = (bed) => {
        // Tooltips name the scoring bed; singles cover both single areas.
        const key = bed === "Bull" ? "BULL" : bed.replace(/^S[IO]/, "S");
        const numbers = this._heatMode() === "numbers";
        const count = numbers ? levels.get(bed) : counts.get(key);
        const name = numbers ? (bed === "Bull" || bed === "25" ? "Bull" : bed.replace(/^\D+/, "")) : hitLabel(this._hass, key);
        const hits = this._t(count === 1 ? "hit" : "hits");
        return [`${name}: ${count} ${hits} · ${this._percent((count / total) * 100, 1)}`, count];
      };
      const beds = max ? [...levels.keys()].filter((bed) => bedPath(bed)).map((bed) => [bed, describe(bed)]) : [];
      const markup = beds
        .map(([bed, [text]]) => {
          const ratio = heatRatio(levels.get(bed), max);
          return (
            `<path class="heat-bed" d="${bedPath(bed)}" ${heatFill(ratio, this._config.heatmap_palette, "beds")}>` +
            `<title>${escapeHtml(text)}</title></path>`
          );
        })
        .join("");
      // A tapped bed told its hits of the board as it was.
      if (el.heat._adHtml !== markup) el.heatCaption.textContent = "";
      this._setHtml(el.heat, markup);
      // The same counts as a list for screen readers, most hit first, every bed once.
      const listed = new Map(beds.map(([, described]) => described));
      this._setHtml(
        el.heatList,
        [...listed]
          .sort((a, b) => b[1] - a[1])
          .map(([text]) => `<li>${escapeHtml(text)}</li>`)
          .join("")
      );
      el.legendMax.textContent = max ? this._format(max) : "–";
    }

    _updateTop(hits, darts) {
      if (!this._el.top) return;
      const top = topHits(hits, 5);
      const most = top[0]?.[1] || 0;
      this._setHtml(
        this._el.top,
        top.length
          ? top
              .map(([key, count]) => {
                const width = count / most;
                const share = darts > 0 ? ` · ${this._percent((count / darts) * 100, 0)}` : "";
                return (
                  `<div class="top-row"><span class="key">${escapeHtml(hitLabel(this._hass, key))}</span>` +
                  `<div class="bar"><div class="fill" style="width:${fmt(width * 100)}%;background:${heatColor(heatRatio(count, most), this._config.heatmap_palette)}"></div></div>` +
                  `<span class="count">${escapeHtml(`${this._format(count)}×${share}`)}</span></div>`
                );
              })
              .join("")
          : `<div class="empty-hint">–</div>`
      );
    }

    _sessionStart() {
      const started = Date.parse(this._state("started")?.state);
      return Number.isFinite(started) ? started : 0;
    }

    // The visits of the session: what the recorder has since the session started, then
    // every board event as it happens. Home Assistant sends state changes that come
    // together in one message, and the page shows only the last of them; the history
    // stream has each one, so no visit goes missing behind the turn that follows it.
    _updateHistory() {
      if (!this._el.history) {
        this._closeHistory();
        return;
      }
      // Only leaving the page closes the stream, so a card away from the page opens it when it comes back.
      if (!this.isConnected) return;
      const since = this._sessionStart();
      const key = `${this._ids.events}|${since}`;
      if (this._historyFor !== key) this._openHistory(since, key);
      // Without the recorder, the events entity's state still adds the visits it shows.
      if (!this._stream) this._addRows([this._state("events")]);
      this._drawHistory();
    }

    // A new session or board starts an empty history.
    _openHistory(since, key) {
      this._closeHistory();
      this._historyFor = key;
      this._historyStart = since;
      this._visits = [];
      this._historyTime = -Infinity;
      const id = this._ids.events;
      const connection = this._hass.connection;
      if (!id || typeof connection?.subscribeMessage !== "function") return;
      // The recorder keeps ten days by default; older visits are not needed.
      const start = Math.max(since, Date.now() - 7 * 86400000);
      const stream = Promise.resolve(
        connection.subscribeMessage(
          (message) => {
            if (this._historyFor !== key) return;
            this._addRows(message?.states?.[id]);
            this._drawHistory();
          },
          {
            type: "history/stream",
            entity_ids: [id],
            start_time: new Date(start).toISOString(),
            minimal_response: false,
            no_attributes: false,
            significant_changes_only: false,
          }
        )
      );
      this._stream = stream;
      stream.catch(() => {
        // Without the recorder, visits of the open dashboard still appear.
        if (this._stream === stream) this._stream = null;
      });
    }

    _closeHistory() {
      const stream = this._stream;
      this._stream = null;
      this._historyFor = null;
      stream?.then((unsubscribe) => unsubscribe()).catch(() => {});
    }

    // Board events newer than those read before: a stream that starts again after a lost
    // connection sends the older ones once more.
    _addRows(rows) {
      const time = (row) => Date.parse(row?.s ?? row?.state);
      const fresh = (Array.isArray(rows) ? rows : []).filter((row) => time(row) > this._historyTime);
      if (!fresh.length) return;
      this._historyTime = Math.max(...fresh.map(time));
      // The newest visits, as many as the largest chart shows.
      this._visits = visitsFromHistory(fresh, this._historyStart, this._visits).slice(-HISTORY_LIMIT);
    }

    _historySize() {
      return Math.min(HISTORY_LIMIT, Math.max(5, Number(this._config.history_size) || 20));
    }

    _drawHistory() {
      // The stream draws only while the chart exists: without it, the stream is closed.
      const chart = this._el.history;
      const visits = this._visits.slice(-this._historySize());
      chart.classList.toggle("bare", !visits.length);
      if (!visits.length) {
        chart.removeAttribute("role");
        chart.removeAttribute("aria-label");
        this._setHtml(chart, `<div class="empty-hint">${escapeHtml(this._t("history_empty"))}</div>`);
        return;
      }
      const size = this._historySize();
      const labels = size <= 30;
      const share = (score) => fmt(Math.min(180, Math.max(0, score)) / 180);
      // A narrow chart shows only the last slots, the rest marked far, so that every
      // score above its bar stays readable.
      const far = (index) => (index < visits.length - HISTORY_NARROW || index >= Math.max(HISTORY_NARROW, visits.length) ? " far" : "");
      const bars = visits.map((visit, index) => {
        const tip = `${visit.segments.join(" · ")}${visit.segments.length ? " = " : ""}${visit.score}`;
        return (
          `<div class="visit-bar${far(index)}" title="${escapeHtml(tip)}">` +
          (labels ? `<span class="label">${visit.score}</span>` : "") +
          `<div class="fill" style="--height:${share(visit.score)};background:${VISIT_COLORS[visitBucket(visit.score)]}"></div></div>`
        );
      });
      // Empty slots keep the bar width steady while the session fills the chart.
      for (let index = visits.length; index < size; index += 1) {
        bars.push(`<div class="visit-bar empty${far(index)}"><div class="fill"></div></div>`);
      }
      const average = this._number("average");
      const line =
        average !== null
          ? `<div class="average-line" style="--height:${share(average)}" title="${escapeHtml(
              `${this._t("average_long")}: ${this._format(average, 1)}`
            )}"></div>`
          : "";
      chart.setAttribute("role", "img");
      chart.setAttribute(
        "aria-label",
        `${this._t("history")}: ${visits.map((visit) => visit.score).join(", ")}`
      );
      this._setHtml(chart, line + bars.join(""));
    }
  };
}
