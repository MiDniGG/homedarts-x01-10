/*
 * homedarts-leaderboard-card: records across all players, for all time, the last four weeks
 * or this week.
 */

import { styles } from "./older-browsers.js";
import { cssColor, escapeHtml, fill } from "./texts.js";
import { finite, LEADERBOARD_DEFAULTS, LEADERBOARD_KEYS, named, nameKey, PERIODS } from "./entities.js";
import { BASE_CSS } from "./styles.js";
import { addWeeks, badgesView, ratioOf, trendWeeks } from "./players.js";

// Leaderboard ------------------------------------------------------------------

// Records across all players: all time from the profiles, a period from the weeks.
const LEADERBOARD_RECORDS = [
  { key: "rating", digits: 0, always: true },
  { key: "average", digits: 1 },
  { key: "checkout", digits: 0 },
  { key: "maximums", digits: 0 },
  { key: "best_501", digits: 0, lower: true, unit: "unit_darts" },
  { key: "mpr", digits: 2 },
  { key: "streak", digits: 0, unit: "unit_days", always: true },
  { key: "achievements", digits: 0 },
  { key: "darts", digits: 0 },
];
const PERIOD_WEEKS = { week: 1, month: 4 };

export function leaderboardRecords(profiles, achievements, period = "all") {
  const weeks = PERIOD_WEEKS[period] ?? null;
  const badges = new Map(badgesView(achievements).players.map((player) => [nameKey(player.name), player]));
  const players = (Array.isArray(profiles?.attributes?.players) ? profiles.attributes.players : []).filter(
    (player) => player && named(player.name)
  );
  const rows = players.map((player) => {
    const earned = badges.get(nameKey(player.name));
    if (!weeks) {
      return {
        name: player.name,
        rating: finite(player.rating),
        average: finite(player.average),
        checkout: finite(player.highest_checkout),
        maximums: finite(player.maximums),
        best_501: finite(player.fewest_darts?.["501"]),
        mpr: finite(player.best_mpr),
        streak: finite(player.best_streak),
        achievements: earned?.unlocked ?? null,
        darts: finite(player.darts_thrown),
      };
    }
    const range = trendWeeks(player.trend, weeks);
    const sums = addWeeks(range);
    const since = range[0]?.week ?? "9999";
    return {
      name: player.name,
      average: ratioOf(sums.x01_points, sums.x01_darts, 3),
      checkout: sums.highest_checkout,
      maximums: sums.maximums,
      best_501: sums.best_501,
      mpr: sums.best_mpr,
      streak: null,
      // Every tier unlocked since the first day of the period.
      achievements: (earned?.badges ?? []).reduce(
        (count, badge) => count + badge.dates.filter((date) => date.slice(0, 10) >= since).length,
        0
      ),
      darts: sums.darts,
    };
  });
  const records = LEADERBOARD_RECORDS.filter((record) => !weeks || !record.always)
    .map((record) => {
      const better = (a, b) => (record.lower ? a[record.key] - b[record.key] : b[record.key] - a[record.key]);
      const ranked = rows
        .filter((row) => row[record.key] !== null && row[record.key] > 0)
        .sort((a, b) => better(a, b) || a.name.localeCompare(b.name));
      // Equal values share their place.
      const places = ranked.map((row) => ({
        name: row.name,
        value: row[record.key],
        place: 1 + ranked.filter((other) => better(other, row) < 0).length,
      }));
      return { ...record, places };
    })
    .filter((record) => record.places.length);
  return { period: weeks ? period : "all", records };
}

export function leaderboardRecordsHtml(view, ui, limit = 3) {
  const { t, format } = ui;
  const shown = (record, value) => {
    const number = format(value, record.digits);
    if (!record.unit) return number;
    return fill(t(record.unit === "unit_days" && value === 1 ? "unit_day" : record.unit), { value: number });
  };
  return view.records
    .map((record) => {
      const [leader, ...rest] = record.places.slice(0, Math.max(1, limit));
      const others = rest
        .map(
          (place) =>
            `<li><span class="place">${place.place}.</span><span class="who">${escapeHtml(place.name)}</span>` +
            `<span class="value">${escapeHtml(shown(record, place.value))}</span></li>`
        )
        .join("");
      return (
        `<div class="record" data-record="${record.key}"><div class="record-name">${escapeHtml(t(`record_${record.key}`))}</div>` +
        `<div class="record-leader"><span class="who">${escapeHtml(leader.name)}</span>` +
        `<span class="value">${escapeHtml(shown(record, leader.value))}</span></div>` +
        `${others ? `<ol class="record-places">${others}</ol>` : ""}</div>`
      );
    })
    .join("");
}

// Styles ----------------------------------------------------------------------

const LEADERBOARD_CSS = `${BASE_CSS}
  .leaderboard { display: flex; flex-direction: column; gap: 14px; padding: 18px; box-sizing: border-box; }
  .leaderboard header { flex-wrap: wrap; }
  .records { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
  .record {
    display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border-radius: 14px; min-width: 0;
    background: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
  }
  .record-name { font-size: 12px; font-weight: 700; letter-spacing: .02em; color: var(--ad-accent-text); }
  .record-leader { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; min-width: 0; }
  .record-leader .who {
    font-size: 17px; font-weight: 800; color: var(--primary-text-color);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .record-leader .who::before { content: "👑 "; font-size: 14px; }
  .record-leader .value { font-size: 20px; font-weight: 800; color: var(--ad-gold-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .record-places { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; font-size: 13px; }
  .record-places li { display: grid; grid-template-columns: 1.8em minmax(0, 1fr) auto; gap: 6px; color: var(--ad-muted-text); }
  .record-places .who { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .record-places .value { font-variant-numeric: tabular-nums; }
`;

// The class of the card, on the base of all cards.
export function leaderboardCard(CardBase) {
  return class AutodartsLeaderboardCard extends CardBase {
    static keys = LEADERBOARD_KEYS;

    static defaults = LEADERBOARD_DEFAULTS;

    static form = "leaderboard";

    constructor() {
      super();
      // The period switched in the card, until the configuration changes.
      this._chosen = null;
    }

    setConfig(config) {
      this._chosen = null;
      super.setConfig(config);
    }

    getCardSize() {
      return 5;
    }

    _css() {
      return LEADERBOARD_CSS;
    }

    _period() {
      const period = this._chosen ?? this._config.period;
      return PERIODS.includes(period) ? period : "all";
    }

    _build() {
      const t = (key) => escapeHtml(this._t(key));
      const periods = this._config.show_period
        ? `<div class="segmented periods" role="group" aria-label="${t("period")}">${PERIODS.map(
            (period) => `<button type="button" data-period="${period}" aria-pressed="false">${t(`period_${period}`)}</button>`
          ).join("")}</div>`
        : "";
      this.shadowRoot.innerHTML = `
        <style>${styles(LEADERBOARD_CSS)}</style>
        <ha-card>
          <div class="root">
            <div class="leaderboard">
              <header><div class="title"></div>${periods}</header>
              <div class="message empty" hidden>${t("leaderboard_empty")}</div>
              <div class="records"></div>
            </div>
          </div>
        </ha-card>
      `;
      const root = this.shadowRoot;
      this._el = {
        title: root.querySelector(".title"),
        empty: root.querySelector(".empty"),
        records: root.querySelector(".records"),
        periods: root.querySelector(".periods"),
      };
      this._el.periods?.addEventListener("click", (event) => {
        const button = event.target.closest?.("button[data-period]");
        if (!button) return;
        this._chosen = button.dataset.period;
        this._update();
      });
    }

    _update() {
      const c = this._config;
      const el = this._el;
      this.style.setProperty("--ad-accent", cssColor(c.accent_color, "var(--primary-color)"));
      el.title.textContent = c.title || this._t("leaderboard");
      const period = this._period();
      for (const button of el.periods?.querySelectorAll("button") ?? []) {
        button.setAttribute("aria-pressed", String(button.dataset.period === period));
      }
      const view = leaderboardRecords(this._state("profiles"), this._state("achievements"), period);
      el.empty.hidden = view.records.length > 0;
      const limit = Math.min(5, Math.max(1, Math.round(Number(c.limit)) || LEADERBOARD_DEFAULTS.limit));
      this._setHtml(el.records, leaderboardRecordsHtml(view, this._ui(), limit));
    }
  };
}
