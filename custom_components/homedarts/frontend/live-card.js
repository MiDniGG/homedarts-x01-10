/*
 * homedarts-card: the current visit on a dartboard drawn with the geometry of the Autodarts
 * Board Manager. Hit beds blink, darts appear at their detected position and the board glows
 * in the detection status colour.
 */

import { styles } from "./older-browsers.js";
import { chipState, cssColor, escapeHtml, fill } from "./texts.js";
import {
  bedPath,
  beds,
  boardSvg,
  fmt,
  GOLD,
  kind,
  label,
  NORM,
  numbersSvg,
  parseSegment,
  R,
  STATUS_COLORS,
  VISIT_COLORS,
} from "./board.js";
import { dartPoints, DEFAULTS, detectionRunning, KEYS, usable, visitThrows } from "./entities.js";
import { newGamePage, openPage } from "./page.js";
import { BASE_CSS, EDIT_ICON, PAD_CSS, SUMMARY_CSS } from "./styles.js";
import { recentVisits, visitBucket } from "./training.js";
import { aimBeds, deadDarts, gameView } from "./games.js";
import { planButtons } from "./plans.js";
import { livePanel } from "./game-panels.js";
import { botAtBoard, padHtml } from "./keypad.js";

const CSS = `${BASE_CSS}${PAD_CSS}
  .layout {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "header board" "visit board" "session board" "footer board";
    align-content: center;
    column-gap: 24px;
    row-gap: 16px;
    padding: 18px;
    box-sizing: border-box;
    height: 100%;
  }
  .layout.vertical {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "header" "visit" "board" "session" "footer";
  }
  .layout.board-only { grid-template-columns: minmax(0, 1fr); grid-template-areas: "header" "board"; }
  .layout.board-only :is(.visit, .session, .footer) { display: none; }
  @container (max-width: 560px) {
    .pad-extra { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); }
    .pad-extra > :is(.bull, .miss) { grid-column: span 2; }
    .pad-extra > .secondary { grid-column: span 3; line-height: 1.15; }
    .pad-extra > :is(.secondary:only-child, :not(.secondary) + .secondary:last-child) { grid-column: 1 / -1; }
  }
  @container (max-width: 520px) {
    .layout.auto {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "header" "visit" "board" "session" "footer";
    }
  }
  header { grid-area: header; }
  /* The status and the keypad switch sit together at the end of the header. */
  header > .title { margin-inline-end: auto; }
  .visit { grid-area: visit; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .session { grid-area: session; min-width: 0; }
  .footer { grid-area: footer; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .board { grid-area: board; align-self: center; }
  .visit-label {
    font-size: 11px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase;
    color: var(--ad-accent-text);
  }
  .score-row { display: flex; align-items: baseline; gap: 10px; margin-top: 2px; }
  .score {
    font-size: clamp(48px, 16cqw, 84px); font-weight: 800; line-height: 1;
    letter-spacing: -0.04em; color: var(--primary-text-color); font-variant-numeric: tabular-nums;
  }
  .score-unit { font-size: 14px; color: var(--secondary-text-color); }
  .progress { margin-left: auto; font-size: 12px; color: var(--secondary-text-color); white-space: nowrap; }
  .slots { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .practice {
    display: grid; gap: 8px; padding: 10px 12px; border-radius: 14px;
    border: 1px solid color-mix(in srgb, var(--ad-accent) 45%, transparent);
    background: color-mix(in srgb, var(--ad-accent) 8%, transparent);
  }
  /* The game and what it says of the game take a line each from the start, so a longer
     line after the first visit moves nothing. */
  .practice-head { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
  .practice-meta { line-height: 1.4; min-height: 1.4em; }
  .practice-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
  .practice-remaining {
    font-size: 34px; font-weight: 800; line-height: 1; letter-spacing: -0.03em;
    color: var(--primary-text-color); font-variant-numeric: tabular-nums;
  }
  .practice-route { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; }
  .practice-route .bed { padding: 3px 9px; }
  .practice-route .note { font-weight: 700; }
  .practice-plan:not([hidden]) { margin-top: 8px; }
  .plan-buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .plan-buttons button {
    min-height: 44px; min-width: 44px; padding: 0 16px; border-radius: 999px; font: inherit; font-weight: 700;
    cursor: pointer; touch-action: manipulation;
    color: var(--ad-accent-text); border: 1px solid var(--ad-accent); background: none;
  }
  .practice-route .note:not(.won, .bust) { font-size: 11px; font-weight: 400; }
  .scoreboard { display: grid; gap: 4px; }
  .player-score {
    display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: baseline;
    gap: 12px; padding: 4px 8px; border-radius: 8px;
  }
  .player-score.active { background: color-mix(in srgb, var(--ad-accent) 18%, transparent); }
  .player-score.out { opacity: .45; }
  .player-score .rest.lives { color: var(--ad-error-text); letter-spacing: .05em; }
  .player-score.winner { background: color-mix(in srgb, ${STATUS_COLORS.ready} 20%, transparent); }
  .player-score .who { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .player-score .rest { font-weight: 800; font-variant-numeric: tabular-nums; }
  .player-score .badge {
    margin-left: .3em; padding: 0 .35em; border-radius: 6px; font-size: 11px; font-weight: 600;
    color: var(--secondary-text-color); border: 1px solid var(--divider-color, rgba(127,127,127,.4));
  }
  .cricket { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; table-layout: fixed; }
  .cricket th, .cricket td { padding: 3px 6px; text-align: center; }
  .cricket thead th {
    font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .cricket th.aim .bed { font-size: 11px; padding: 1px 6px; }
  .cricket tr > :first-child { width: 4.2em; text-align: left; }
  .cricket tbody th { font-weight: 700; color: var(--secondary-text-color); }
  .cricket td { font-size: 17px; font-weight: 800; line-height: 1.1; color: var(--ad-accent-text); }
  .cricket tr.closed > * { opacity: 0.35; }
  .cricket tr.target th { color: var(--ad-accent-text); }
  .cricket tr.total td {
    font-size: 15px; color: var(--primary-text-color);
    border-top: 1px solid var(--divider-color, rgba(127,127,127,.25));
  }
  .cricket tr.detail td { font-size: 12px; font-weight: 600; color: var(--secondary-text-color); }
  .cricket .active { background: color-mix(in srgb, var(--ad-accent) 18%, transparent); }
  /* Where the player at the board scores, and what they had better close. */
  .cricket td.aim-score { box-shadow: inset 0 0 0 2px ${STATUS_COLORS.ready}; }
  .cricket td.aim-close { box-shadow: inset 0 0 0 2px ${STATUS_COLORS.takeout}; }
  .cricket .winner { background: color-mix(in srgb, ${STATUS_COLORS.ready} 20%, transparent); }
  /* A browser without color-mix() draws no light tint (styles()), so the player at the board
     looked like the others there: their name takes the accent instead, with a bar. */
  @supports not (color: color-mix(in srgb, red, blue)) {
    .player-score.active { box-shadow: inset 3px 0 0 var(--ad-accent); }
    .player-score.active .who, .cricket thead th.active { color: var(--ad-accent-text); }
    .cricket thead th.active { box-shadow: inset 0 -3px 0 var(--ad-accent); }
  }
${SUMMARY_CSS}
  .aim path {
    fill: color-mix(in srgb, var(--ad-accent) 35%, transparent);
    stroke: var(--ad-accent); stroke-width: 3; stroke-dasharray: 6 3;
  }
  .recent { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .recent-list { display: flex; flex-wrap: wrap; gap: 6px; }
  /* A visit gone by: its score after a dot in its colour, plain text and nothing to tap. */
  .recent-visit {
    display: inline-flex; align-items: center; gap: 5px;
    font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--primary-text-color);
  }
  .recent-visit::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--bucket); }
  .slot {
    position: relative; padding: 10px 8px 9px; border-radius: 14px; text-align: center;
    border: 1px solid transparent;
    background: color-mix(in srgb, var(--primary-text-color) 4%, transparent);
    transition: border-color .3s, box-shadow .3s, background .3s;
  }
  .slot.empty { background: color-mix(in srgb, var(--primary-text-color) 2%, transparent); }
  .slot.latest {
    border-color: var(--ad-highlight);
    box-shadow: 0 0 0 1px var(--ad-highlight), 0 0 18px color-mix(in srgb, var(--ad-highlight) 35%, transparent);
  }
  .slot .index { font-size: 11px; color: var(--ad-muted-text); }
  .slot .segment { font-size: 22px; font-weight: 800; margin: 2px 0; color: var(--primary-text-color); }
  .slot .value { font-size: 12px; color: var(--ad-muted-text); font-variant-numeric: tabular-nums; }
  .slot.triple .segment { color: color-mix(in srgb, #ef6c57 80%, var(--primary-text-color)); }
  .slot.double .segment { color: color-mix(in srgb, #43b581 70%, var(--primary-text-color)); }
  .slot.bull .segment, .slot.outer-bull .segment { color: color-mix(in srgb, #e5484d 80%, var(--primary-text-color)); }
  .slot.miss .segment { color: var(--secondary-text-color); }
  /* A dart that counted nothing in a Cricket game. */
  .slot.dead .segment { color: var(--ad-muted-text); text-decoration: line-through 2px; }
  .slot > span { display: block; }
  button.slot { width: 100%; font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; }
  button.slot:focus-visible { outline: 3px solid var(--ad-accent); outline-offset: 2px; }
  /* The first empty dart adds a dart the cameras missed: a plus, dashed like darts by hand. */
  button.slot.add { border-style: dashed; }
  .slot.add .segment { color: var(--ad-accent-text); }
  .slot.picked { border-color: var(--ad-accent); box-shadow: inset 0 0 0 2px var(--ad-accent); }
  /* The pad below the darts fits their column, however wide the card is. */
  .visit > .pad-area { margin-top: 2px; container-type: inline-size; }
  .stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; margin-top: 8px; }
  .stat { min-width: 0; }
  .stat .value {
    font-size: 18px; font-weight: 700; color: var(--primary-text-color);
    font-variant-numeric: tabular-nums; white-space: nowrap;
  }
  /* A long name takes a second line in a narrow column instead of losing its end. */
  .stat .name { font-size: 11px; line-height: 1.25; color: var(--secondary-text-color); overflow-wrap: break-word; hyphens: auto; }
  .section-head { display: flex; justify-content: space-between; gap: 8px; }
  .since { font-size: 11px; color: var(--secondary-text-color); }
  /* Between games: one tap to the next, where the game stands once it runs. */
  .new-game {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    width: 100%; min-height: 60px; padding: 8px 16px; border: none; border-radius: 14px;
    font: inherit; line-height: 1.2; cursor: pointer; touch-action: manipulation; color: #fff; background: var(--ad-accent-fill);
  }
  .new-game[hidden] { display: none; }
  .new-game-name { font-size: 17px; font-weight: 800; }
  .new-game-kinds { font-size: 12px; }
  .board { display: flex; justify-content: center; }
  .board-frame {
    width: clamp(180px, 42cqw, 380px); aspect-ratio: 1; border-radius: 50%;
    box-shadow: 0 0 42px 4px color-mix(in srgb, var(--ad-status) 55%, transparent);
    transition: box-shadow .5s;
  }
  .board-frame svg { border-radius: 50%; }
  .layout.vertical .board-frame, .layout.board-only .board-frame { width: min(100%, 420px); }
  @container (max-width: 520px) {
    .layout.auto .board-frame { width: min(100%, 360px); }
    .stats { grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: 12px; }
  }
  .hit { fill: var(--ad-highlight); opacity: .88; pointer-events: none; }
  .blink .hit { animation: ad-blink .8s ease-in-out infinite alternate; }
  .dart .pin { fill: #3182ce; stroke: #fff; stroke-width: 2; }
  .dart text { font-size: 11px; font-weight: 700; line-height: 1; fill: #fff; text-anchor: middle; dominant-baseline: central; }
  .dart.latest .halo { fill: none; stroke: var(--ad-highlight); stroke-width: 2; animation: ad-pulse 1.6s ease-out infinite; transform-box: fill-box; transform-origin: center; }
  @keyframes ad-blink { from { opacity: .18; } to { opacity: .95; } }
  @keyframes ad-pulse { from { opacity: .9; transform: scale(.7); } to { opacity: 0; transform: scale(1.8); } }
  @media (prefers-reduced-motion: reduce) {
    .blink .hit, .dart.latest .halo { animation: none; }
  }
`;

// The class of the card, on the base with the pad.
export function liveCard(PadCard) {
  return class AutodartsCard extends PadCard {
    static keys = KEYS;

    static defaults = DEFAULTS;

    static form = "live";

    getCardSize() {
      return this._config?.layout === "vertical" ? 10 : 7;
    }

    _css() {
      return CSS;
    }

    // The view with the scoreboard, as the settings name it; the code editor may write anything.
    _scoreboardPath() {
      return String(this._config.scoreboard_path ?? "").trim();
    }

    _visitHtml(t) {
      const c = this._config;
      const practice = `
        <div class="practice" hidden>
          <div class="practice-head">
            <span class="section-label practice-title"></span>
            <span class="muted practice-meta"></span>
          </div>
          <div class="practice-row">
            <span class="practice-remaining">–</span>
            <div class="practice-route"></div>
          </div>
          <div class="scoreboard" hidden></div>
          <div class="practice-plan" hidden></div>
        </div>`;
      // Between games, the way to the next one takes the place of the game.
      const kinds = ["x01", "cricket", "party", "training"].map((group) => t(`lobby_group_${group}`)).join(" · ");
      const next = this._scoreboardPath()
        ? `<button type="button" class="new-game" hidden><span class="new-game-name">${t("lobby_open")}</span>` +
          ` <span class="new-game-kinds">${kinds}</span></button>`
        : "";
      const recent = `<div class="recent" hidden><span class="muted">${t("recent")}</span><div class="recent-list"></div></div>`;
      return `
        <div class="visit">
          <div>
            <div class="visit-label">${t("visit")}</div>
            <div class="score-row">
              <span class="score">–</span>
              <span class="score-unit">${t("points")}</span>
              <span class="progress"></span>
            </div>
          </div>
          ${c.show_practice ? practice + next : ""}
          <div class="slots"></div>
          <div class="pad-area appear" hidden></div>
          ${c.show_recent ? recent : ""}
        </div>`;
    }

    _boardHtml(t) {
      const c = this._config;
      return `
        <div class="board">
          <div class="board-frame">
            <svg viewBox="-230 -230 460 460" role="img" aria-label="${t("board_label")}">
              <g class="face">${boardSvg(c.board_style)}</g>
              <g class="hits${c.blink ? " blink" : ""}"></g>
              <g class="aim"></g>
              ${c.show_numbers ? `<g class="numbers">${numbersSvg(c.board_style)}</g>` : ""}
              <g class="darts"></g>
            </svg>
          </div>
        </div>`;
    }

    _sessionHtml(t) {
      if (!this._config.show_stats) return "";
      const stats = ["darts", "average", "triples", "bulls", "max"]
        .map((key) => `<div class="stat" data-stat="${key}"><div class="value">–</div><div class="name">${t(key)}</div></div>`)
        .join("");
      return `
        <div class="session">
          <div class="section-head">
            <span class="section-label">${t("session")}</span>
            <span class="since"></span>
          </div>
          <div class="stats">${stats}</div>
        </div>`;
    }

    _footerHtml(t) {
      const c = this._config;
      if (!c.show_connection && !c.show_controls) return "";
      const controls = `
        <div class="controls">
          <button class="primary" data-action="toggle"></button>
          <button data-action="reset">${t("reset")}</button>
          <button data-action="calibrate">${t("calibrate")}</button>
        </div>`;
      return `
        <div class="footer">
          ${c.show_connection ? `<div class="chips"></div>` : ""}
          ${c.show_controls ? controls : ""}
        </div>`;
    }

    _build() {
      const c = this._config;
      const t = (key) => escapeHtml(this._t(key));
      const layout = c.layout === "board" ? "board-only" : c.layout;
      this.shadowRoot.innerHTML = `
        <style>${styles(CSS)}</style>
        <ha-card>
          <div class="root">
            <div class="layout ${escapeHtml(layout)}">
              <header>
                <div class="title"></div>
                <div class="pill" role="status"></div>
                ${this._keypadToggleHtml()}
              </header>
              ${this._visitHtml(t)}
              ${this._boardHtml(t)}
              ${this._sessionHtml(t)}
              ${this._footerHtml(t)}
              <div class="loupe" hidden aria-hidden="true"></div>
            </div>
          </div>
        </ha-card>`;
      const root = this.shadowRoot;
      this._el = {
        title: root.querySelector(".title"),
        pill: root.querySelector(".pill"),
        keypadToggle: root.querySelector(".keypad-toggle"),
        score: root.querySelector(".score"),
        progress: root.querySelector(".progress"),
        recent: root.querySelector(".recent"),
        recentList: root.querySelector(".recent-list"),
        practice: root.querySelector(".practice"),
        newGame: root.querySelector(".new-game"),
        practiceTitle: root.querySelector(".practice-title"),
        practicePlan: root.querySelector(".practice-plan"),
        practiceMeta: root.querySelector(".practice-meta"),
        practiceRemaining: root.querySelector(".practice-remaining"),
        practiceRoute: root.querySelector(".practice-route"),
        scoreboard: root.querySelector(".scoreboard"),
        aim: root.querySelector(".aim"),
        layout: root.querySelector(".layout"),
        slots: root.querySelector(".slots"),
        pad: root.querySelector(".pad-area"),
        loupe: root.querySelector(".loupe"),
        since: root.querySelector(".since"),
        stats: Object.fromEntries(
          [...root.querySelectorAll(".stat")].map((el) => [el.dataset.stat, el.querySelector(".value")])
        ),
        footer: root.querySelector(".footer"),
        chips: root.querySelector(".chips"),
        controls: root.querySelector(".controls"),
        hits: root.querySelector(".hits"),
        darts: root.querySelector(".darts"),
        svg: root.querySelector("svg"),
      };
      this._initPad(this._el.slots, this._el.layout);
      this._el.keypadToggle.addEventListener("click", () => this._toggleKeypad());
      this._el.controls?.addEventListener("click", (event) => this._onControl(event));
      this._el.newGame?.addEventListener("click", () => {
        if (!this.preview) openPage(newGamePage(this._scoreboardPath()));
      });
      this._el.practicePlan?.addEventListener("click", (event) => {
        const plan = event.target.closest("[data-plan]");
        if (plan) this._planAction(plan.dataset.plan);
      });
      this._el.chips?.addEventListener("click", (event) => {
        const id = event.target.closest(".chip")?.dataset.entity;
        if (id) this._moreInfo(id);
      });
    }

    _darts() {
      const visit = this._state("visit");
      if (Array.isArray(visit?.attributes?.throws)) return visitThrows(visit);
      // Older integration versions only report the last segment.
      const last = this._state("lastThrow");
      const count = Number(this._state("numThrows")?.state);
      const parsed = usable(last) ? parseSegment(last.state) : null;
      if (!parsed || !(count > 0)) return [];
      return [...Array(Math.min(count, 3) - 1).fill(null), parsed];
    }

    _update() {
      const c = this._config;
      const el = this._el;
      const t = (key) => this._t(key);
      el.title.textContent = this._deviceName();

      const [status, statusText] = this._status();
      this.style.setProperty("--ad-status", STATUS_COLORS[status]);
      this.style.setProperty("--ad-accent", cssColor(c.accent_color, "var(--primary-color)"));
      this.style.setProperty("--ad-highlight", cssColor(c.highlight_color, GOLD));
      this._showStatus(el.pill, statusText);

      const darts = this._darts();
      const known = darts.filter(Boolean);
      const visit = this._state("visit");
      const total = usable(visit)
        ? visit.state
        : known.reduce((sum, dart) => sum + dartPoints(dart), 0);
      el.score.textContent = darts.length || usable(visit) ? total : "–";
      el.progress.textContent = darts.length ? `${t("dart")} ${darts.length} ${t("of")} 3` : "";
      if (el.recent) {
        const visits = recentVisits(visit?.attributes?.recent_visits);
        el.recent.hidden = !visits.length;
        this._setHtml(
          el.recentList,
          visits
            .map(
              (item) =>
                `<span class="recent-visit" style="--bucket:${VISIT_COLORS[visitBucket(item.score)]}" ` +
                `title="${escapeHtml(item.segments.length ? `${item.segments.join(" · ")} = ${item.score}` : String(item.score))}">${item.score}</span>`
            )
            .join("")
        );
      }

      // Darts of the current visit correct with a tap, which Home Assistant carries out
      // also while the board is offline; the bot's darts do not.
      const tappable = c.corrections && !this.preview;
      if (!tappable) this._pick = null;
      // The first empty dart adds a dart the cameras missed.
      const addable = this._addable(darts);
      // The practice sensor carries one game at a time; a training game comes first.
      const view = c.show_practice ? gameView((name) => this._state(name)) : { mode: "idle" };
      const dead = deadDarts(view, darts);
      this._setHtml(
        el.slots,
        [0, 1, 2]
          .map((index) => this._slotHtml(darts[index], index, darts.length, tappable, dead[index], addable))
          .join("")
      );
      this._updatePad(darts);
      this._updatePractice(view);
      this._updateBoard(darts, view);
      this._updateStats();
      // A dartboard without Autodarts has no connections and no detection to control.
      if (el.footer) el.footer.hidden = this._manualBoard();
      this._updateChips();
      this._updateControls(status);
    }

    // A dart of the visit: its bed and points, and a pencil where a tap corrects it. A dart
    // that counted nothing in a Cricket game is struck through.
    _slotHtml(dart, index, count, tappable, dead = false, addable = false) {
      const t = (key) => escapeHtml(this._t(key));
      const head = `<span class="index">${t("dart")} ${index + 1}</span>`;
      if (!dart && addable && index === count) {
        const adding = this._adding !== null ? " picked" : "";
        return (
          `<button type="button" class="slot empty add tappable${adding}" data-add data-focus="add"` +
          ` aria-label="${escapeHtml(fill(this._t("add_title"), { dart: index + 1 }))}">${head} ` +
          `<span class="segment" aria-hidden="true">+</span><span class="value">&nbsp;</span></button>`
        );
      }
      if (!dart) {
        const unknown = index < count;
        return (
          `<div class="slot ${unknown ? "unknown" : "empty"}">${head}` +
          `<span class="segment">${unknown ? "?" : "–"}</span><span class="value">&nbsp;</span></div>`
        );
      }
      const correctable = tappable && Number.isInteger(dart.dart) && !dart.bot;
      const picked = correctable && this._pick?.dart === dart.dart;
      const marks = [dart.total ? "total" : kind(dart), index === count - 1 && "latest", picked && "picked", dead && "dead"];
      const style = ["slot", ...marks.filter(Boolean)].join(" ");
      const bed = label(this._hass, dart);
      const points = dartPoints(dart);
      // The spaces between the parts keep their words apart for screen readers.
      const content = `${head} <span class="segment">${escapeHtml(bed)}</span> <span class="value">${points} ${t("points")}</span>`;
      const nothing = dead ? this._t("cricket_dead") : "";
      const title = nothing ? ` title="${escapeHtml(nothing)}"` : "";
      if (!correctable) return `<div class="${style}"${title}>${content}</div>`;
      // The label starts with what the tile shows and then says what a tap does:
      // "Dart 1 T20 60 points – Correct dart 1".
      const shown = `${this._t("dart")} ${index + 1} ${bed} ${points} ${this._t("points")}`;
      const spoken = [shown, nothing, fill(this._t("correct_title"), { dart: dart.dart })];
      return (
        `<button type="button" class="${style} tappable" data-dart="${dart.dart}" data-focus="dart-${dart.dart}"` +
        `${title} aria-label="${escapeHtml(spoken.filter(Boolean).join(" – "))}">${content}${EDIT_ICON}</button>`
      );
    }

    // The pad of the dart being corrected, or the keypad while darts are entered by hand,
    // below the darts; fingers on its board keep it as it is until they let go. While the
    // bot is at the board, it waits.
    _updatePad(darts) {
      const el = this._el;
      const known = darts.filter(Boolean);
      const base = this._padBase(known);
      const pick = this._pick;
      const view = gameView((name) => this._state(name));
      const disabled = botAtBoard(view);
      let pad = null;
      if (pick) {
        const confirm = this._confirm === "remove" ? "remove" : null;
        pad = { dart: pick.dart, multiplier: pick.multiplier, disabled, confirm, ...base };
      } else if (this._adding !== null) {
        pad = this._addPad(darts.length, base);
      } else if (this._keypad() && !this.preview) {
        // The last visit can be undone while no dart of the next one is in, and again and
        // again while the visit holds only the darts that came back.
        const undo = this._state("practice")?.attributes?.undo === true;
        const confirm = ["next", "undo"].includes(this._confirm) ? this._confirm : null;
        pad = this._keypadPad(view, disabled, base, { undo, confirm });
      }
      el.pad.hidden = !pad;
      if (!this._keepPad(pad)) this._setHtml(el.pad, pad ? padHtml(pad, { t: (key) => this._t(key) }) : "");
      this._showKeypadToggle();
    }

    _updatePractice(view) {
      const el = this._el;
      if (!el.practice) return;
      el.practice.hidden = view.mode === "idle";
      // A board without the practice game has no new game screen.
      if (el.newGame) el.newGame.hidden = view.mode !== "idle" || !usable(this._state("game"));
      if (view.mode === "idle") return;
      const panel = livePanel({ ...view, summary: this._matchSummary(view) }, this._ui());
      el.practiceTitle.textContent = panel.title;
      el.practiceMeta.textContent = panel.meta;
      el.practiceRemaining.textContent = panel.big;
      el.practiceRoute.title = panel.routeTitle ?? "";
      this._setHtml(el.practiceRoute, panel.route);
      el.scoreboard.hidden = !panel.rows;
      this._setHtml(el.scoreboard, panel.rows);
      el.practicePlan.hidden = !view.plan;
      this._setHtml(el.practicePlan, view.plan ? planButtons(this._ui(), this._confirm) : "");
    }

    _updateBoard(darts, view) {
      const c = this._config;
      const latest = darts.length - 1;
      const highlighted =
        c.highlight === "none"
          ? []
          : darts
              .map((dart, index) => (dart && (c.highlight !== "last" || index === latest) ? dart : null))
              // The made-up darts of a visit entered as its score light no bed.
              .filter((dart) => dart && !dart.total);
      const paths = new Set(highlighted.flatMap(beds));
      this._setHtml(
        this._el.hits,
        [...paths]
          .map((id) => bedPath(id))
          .filter(Boolean)
          .map((d) => `<path class="hit" d="${d}"/>`)
          .join("")
      );
      // The bed the player aims at next: the route, the target or the doubles that open a leg.
      this._setHtml(
        this._el.aim,
        aimBeds(view)
          .map((id) => bedPath(id))
          .filter(Boolean)
          .map((d) => `<path d="${d}"/>`)
          .join("")
      );

      this._setHtml(
        this._el.darts,
        c.show_markers
          ? darts
              .map((dart, index) => {
                if (!dart || !Number.isFinite(dart.x) || !Number.isFinite(dart.y)) return "";
                const radius = Math.hypot(dart.x, dart.y) * NORM;
                const scale = radius > R.board - 4 ? (R.board - 4) / radius : 1;
                const x = fmt(dart.x * NORM * scale);
                const y = fmt(-dart.y * NORM * scale);
                return (
                  `<g class="dart${index === latest ? " latest" : ""}" transform="translate(${x} ${y})">` +
                  `<circle class="halo" r="11"/><circle class="pin" r="9.5"/><text>${index + 1}</text></g>`
                );
              })
              .join("")
          : ""
      );
      const summary = darts
        .filter(Boolean)
        .map((dart) => label(this._hass, dart))
        .join(", ");
      this._el.svg.setAttribute(
        "aria-label",
        summary ? `${this._t("board_label")}: ${summary}` : this._t("board_label")
      );
    }

    _updateStats() {
      const stats = this._el.stats;
      if (!stats.darts) return;
      const darts = this._number("darts");
      const points = this._number("points");
      // Older integration versions have no average sensor.
      const average = this._ids.average
        ? this._number("average")
        : darts > 0 && points !== null
          ? (points / darts) * 3
          : null;
      stats.darts.textContent = this._format(darts);
      stats.average.textContent = this._format(average, 1);
      stats.triples.textContent = this._format(this._number("triples"));
      stats.bulls.textContent = this._format(this._number("bulls"));
      stats.max.textContent = this._format(this._number("max"));
      this._el.since.textContent = this._since();
    }

    _updateChips() {
      if (!this._el.chips) return;
      const t = (key) => this._t(key);
      const button = (id, cls, text, name) =>
        `<button class="chip ${cls}" data-entity="${escapeHtml(id)}" data-focus="${escapeHtml(id)}"` +
        `${name ? ` aria-label="${escapeHtml(name)}"` : ""}>${escapeHtml(text)}</button>`;
      // A link's chip says its state in its accessible name; the camera problem says
      // itself in its text.
      const chip = (name, label, words) => {
        const id = this._ids[name];
        if (!id) return "";
        const told = chipState(t, t(label), this._hass.states[id]?.state, words);
        return button(id, told.cls, t(label), told.name);
      };
      const problem = this._state("cameraProblem")?.state === "on";
      this._setHtml(
        this._el.chips,
        [
          chip("connected", "board", "connectivity"),
          chip("realtime", "realtime", "connectivity"),
          problem
            ? button(this._ids.cameraProblem, "alert", t("camera_problem"))
            : chip("cameras", "cameras", "running"),
        ].join("")
      );
    }

    _updateControls(status) {
      const controls = this._el.controls;
      if (!controls) return;
      // Without a detection switch, the board status tells whether detection runs.
      const running = detectionRunning((name) => this._state(name), status);
      const toggle = controls.querySelector('[data-action="toggle"]');
      toggle.textContent = this._t(running ? "stop" : "start");
      toggle.classList.toggle("stop", running);
      toggle.disabled = status === "offline" || !(this._ids.detection || this._ids[running ? "stop" : "start"]);
      for (const action of ["reset", "calibrate"]) {
        const button = controls.querySelector(`[data-action="${action}"]`);
        const confirming = this._confirm === action;
        button.textContent = this._t(confirming ? "confirm" : action);
        button.classList.toggle("confirm", confirming);
        button.disabled = status === "offline" || !this._ids[action];
      }
    }

    _confirmChanged() {
      if (!this._el) return;
      this._updateControls(this._status()[0]);
      // The keypad's second taps, for the next player and the undo.
      this._updatePad(this._darts());
      // Skip and Stop of a training plan.
      this._updatePractice(gameView((name) => this._state(name)));
    }

    _onControl(event) {
      const action = event.target.closest("button")?.dataset.action;
      if (!action || this.preview) return;
      if (action === "toggle") {
        this._toggleDetection();
        return;
      }
      // Reset and calibration discard detected darts, so they need a second tap.
      if (this._confirmed(action)) this._press(this._ids[action]);
      this._confirmChanged();
    }
  };
}
