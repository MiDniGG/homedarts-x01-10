/*
 * homedarts-doubles-card: the hit rate per double, of everybody or of one player.
 */

import { colourMixes, styles } from "./older-browsers.js";
import { cssColor, escapeHtml, fill } from "./texts.js";
import { bedPath, boardSvg, numbersSvg } from "./board.js";
import { DOUBLES_DEFAULTS, DOUBLES_KEYS, finite, nameKey, usable } from "./entities.js";
import { BASE_CSS } from "./styles.js";
import { heatColor, hitBeds, scaleGradient } from "./training.js";
import { BOARD_NUMBERS } from "./games.js";

// Doubles --------------------------------------------------------------------

const DOUBLE_ORDER = [...BOARD_NUMBERS.map((number) => `D${number}`), "BULL"];

// Every double hit by any dart, with its attempts and hit rate where darts were aimed
// at it; `landed` counts the darts in each double by name, such as { D16: 3 }.
function doubleCounts(source, landed) {
  const aimed = new Map(
    (Array.isArray(source?.doubles) ? source.doubles : [])
      .filter(
        (item) =>
          item &&
          DOUBLE_ORDER.includes(item.double) &&
          Number.isInteger(item.attempts) &&
          Number.isInteger(item.hits) &&
          item.attempts > 0
      )
      .map((item) => [item.double, item])
  );
  const counted = landed && typeof landed === "object" ? landed : {};
  const doubles = DOUBLE_ORDER.map((double) => {
    const item = aimed.get(double);
    // A hit of a dart aimed at the double is a hit of the double, also where older
    // data counted no hits.
    const count = Math.max(Number.isInteger(counted[double]) && counted[double] > 0 ? counted[double] : 0, item?.hits ?? 0);
    if (!item && !count) return null;
    return {
      double,
      landed: count,
      attempts: item?.attempts ?? 0,
      hits: item?.hits ?? 0,
      rate: item ? (finite(item.rate) ?? Math.round((item.hits * 1000) / item.attempts) / 10) : null,
    };
  }).filter(Boolean);
  return {
    attempts: finite(source?.attempts) ?? 0,
    hits: finite(source?.hits) ?? 0,
    rate: finite(source?.rate),
    favourite: typeof source?.favourite === "string" ? source.favourite : null,
    landed: doubles.reduce((sum, item) => sum + item.landed, 0),
    doubles,
  };
}

// Everybody's doubles, or one player's from the profiles.
export function doublesView(doubles, profiles, player = "") {
  const wanted = nameKey(player);
  if (wanted) {
    const profile = (Array.isArray(profiles?.attributes?.players) ? profiles.attributes.players : []).find(
      (item) => nameKey(item?.name) === wanted
    );
    // A profile counts every dart by the bed it hit.
    return { player: profile?.name ?? player, known: Boolean(profile), ...doubleCounts(profile?.doubles, profile?.hits) };
  }
  const attributes = doubles?.attributes || {};
  const favourite = usable(doubles) ? doubles.state : null;
  return { player: null, known: true, ...doubleCounts({ ...attributes, favourite }, attributes.landed) };
}

// A hit rate in the colours of the heatmap, whose top is about one hit in two. Thermal is
// the former scale of equal lightness, from red to green.
const DOUBLE_TOP = 50;
export function doubleColor(rate, palette) {
  const value = Math.min(Math.max(rate, 0), DOUBLE_TOP);
  return palette === "thermal" ? `hsl(${Math.round(value * 2.6)} 70% 46%)` : heatColor(value / DOUBLE_TOP);
}

// The colour of a double: its hit rate where darts were aimed at it, else the accent,
// the stronger the more often it was hit; in a browser without color-mix() the accent.
const doubleTint = (item, most, palette) => {
  if (item.rate !== null) return doubleColor(item.rate, palette);
  if (!colourMixes()) return "var(--ad-accent)";
  return `color-mix(in srgb, var(--ad-accent) ${Math.round(35 + (55 * item.landed) / most)}%, transparent)`;
};

export function doublesHtml(view, ui, palette) {
  const { t, format, percent, label } = ui;
  const most = Math.max(1, ...view.doubles.map((item) => item.landed));
  const told = (item) =>
    [
      fill(t("doubles_landed"), { count: format(item.landed, 0) }),
      item.attempts ? `${format(item.hits, 0)}/${format(item.attempts, 0)} ${t("doubles_aimed")}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  // Every double of the list is a bed of the board.
  const ring = view.doubles
    .map(
      (item) =>
        `<path d="${bedPath(hitBeds(item.double)[0])}" style="fill:${doubleTint(item, most, palette)}"><title>${escapeHtml(
          `${label(item.double)}: ${told(item)}`
        )}</title></path>`
    )
    .join("");
  // The bar tells how often a double was hit, its colour the rate; the doubles aimed at
  // come first, the best rate first.
  const list = [...view.doubles]
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.attempts - a.attempts || b.landed - a.landed)
    .map(
      (item) =>
        `<div class="double${item.double === view.favourite ? " favourite" : ""}" title="${escapeHtml(told(item))}">` +
        `<span class="bed" style="--c:${doubleTint(item, most, palette)}">${escapeHtml(label(item.double))}</span>` +
        `<span class="bar"><i style="width:${Math.round((100 * item.landed) / most)}%;background:${doubleTint(item, most, palette)}"></i></span>` +
        `<span class="landed">${escapeHtml(fill(t("doubles_landed_short"), { count: format(item.landed, 0) }))}</span>` +
        `<span class="count">${item.attempts ? escapeHtml(`${format(item.hits, 0)}/${format(item.attempts, 0)}`) : ""}</span>` +
        `<span class="rate">${escapeHtml(item.rate === null ? "–" : percent(item.rate, 0))}</span></div>`
    )
    .join("");
  return { ring, list };
}

// Styles ----------------------------------------------------------------------

const DOUBLES_CSS = `${BASE_CSS}
  .doubles-card { display: flex; flex-direction: column; gap: 14px; padding: 18px; box-sizing: border-box; }
  /* The title keeps its word; the counts beside it go below it on a narrow card. */
  .doubles-card > header { flex-wrap: wrap; align-items: baseline; row-gap: 4px; }
  .doubles-card > header .title { flex-shrink: 0; }
  .doubles-card > header .meta { flex: 1 1 16em; text-align: right; text-wrap: balance; }
  .doubles-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 18px; align-items: start; }
  @container (max-width: 560px) { .doubles-body { grid-template-columns: minmax(0, 1fr); } }
  .doubles-board { max-width: 380px; width: 100%; margin: 0 auto; aspect-ratio: 1; }
  .ring path { stroke: var(--ha-card-background, var(--card-background-color, #1c1c1c)); stroke-width: 1.5; }
  .double-list { display: grid; gap: 6px; }
  .double {
    display: grid; grid-template-columns: 3.4em minmax(0, 1fr) 3.2em 4.4em 3.4em; gap: 10px; align-items: center;
    font-variant-numeric: tabular-nums;
  }
  .double .bed {
    padding: 2px 0; border-radius: 8px; text-align: center; font-size: 12px; font-weight: 800;
    color: color-mix(in srgb, var(--c) 30%, var(--primary-text-color, #212121)); border: 1px solid var(--c);
  }
  /* The favourite double: tinted in its rate's colour, like the next bed of a route. */
  .double.favourite .bed { background: color-mix(in srgb, var(--c) 20%, transparent); }
  .double .bar {
    height: 6px; border-radius: 999px; overflow: hidden;
    background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
  }
  .double .bar i { display: block; height: 100%; border-radius: inherit; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 45%, transparent); }
  /* The outline keeps both ends of the scale visible on a light and a dark theme. */
  .legend { width: min(100%, 320px); margin-top: 12px; display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 8px; }
  .legend-bar { height: 8px; border-radius: 999px; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 45%, transparent); }
  /* Fixed columns keep the bars of every row equally long. */
  .double .landed { font-size: 13px; font-weight: 700; text-align: right; }
  .double .count { font-size: 12px; color: var(--secondary-text-color); text-align: right; }
  .double .rate { font-size: 13px; font-weight: 700; text-align: right; }
`;

// The class of the card, on the base of all cards.
export function doublesCard(CardBase) {
  return class AutodartsDoublesCard extends CardBase {
    static keys = DOUBLES_KEYS;

    static defaults = DOUBLES_DEFAULTS;

    static form = "doubles";

    getCardSize() {
      return 6;
    }

    _css() {
      return DOUBLES_CSS;
    }

    _build() {
      const t = (key) => escapeHtml(this._t(key));
      this.shadowRoot.innerHTML = `
        <style>${styles(DOUBLES_CSS)}</style>
        <ha-card>
          <div class="root">
            <div class="doubles-card">
              <header>
                <div class="title"></div>
                <div class="muted meta"></div>
              </header>
              <div class="message empty" hidden></div>
              <div class="doubles-body">
                <div class="doubles-board">
                  <svg viewBox="-230 -230 460 460" role="img">
                    <g class="face">${boardSvg("muted")}</g>
                    <g class="ring"></g>
                    <g class="numbers">${numbersSvg("muted")}</g>
                  </svg>
                </div>
                <div>
                  <div class="double-list"></div>
                  <div class="legend">
                    <span class="muted">${escapeHtml(this._percent(0))}</span>
                    <div class="legend-bar" style="background: ${scaleGradient((share) =>
                      doubleColor(share * DOUBLE_TOP, this._config.heatmap_palette)
                    )}"></div>
                    <span class="muted">${escapeHtml(`${this._percent(DOUBLE_TOP)}+`)}</span>
                  </div>
                  <p class="muted">${t("doubles_legend")}</p>
                  <p class="muted">${t("doubles_routes")}</p>
                </div>
              </div>
            </div>
          </div>
        </ha-card>
      `;
      const root = this.shadowRoot;
      this._el = {
        title: root.querySelector(".title"),
        meta: root.querySelector(".meta"),
        empty: root.querySelector(".empty"),
        body: root.querySelector(".doubles-body"),
        ring: root.querySelector(".ring"),
        list: root.querySelector(".double-list"),
        svg: root.querySelector("svg"),
      };
    }

    _update() {
      const c = this._config;
      const el = this._el;
      const t = (key) => this._t(key);
      this.style.setProperty("--ad-accent", cssColor(c.accent_color, "var(--primary-color)"));
      const view = doublesView(this._state("doubles"), this._state("profiles"), c.player);
      el.title.textContent = c.title || [t("doubles_title"), view.player].filter(Boolean).join(" · ");
      el.meta.textContent = [
        view.landed ? `${this._format(view.landed)} ${t("doubles_hit")}` : null,
        view.attempts
          ? `${this._format(view.attempts)} ${t("doubles_darts")}` +
            (view.rate === null ? "" : ` · ${this._percent(view.rate, 1)}`)
          : null,
      ]
        .filter(Boolean)
        .join(" · ");
      el.empty.hidden = view.doubles.length > 0;
      // A name without a profile is most likely mistyped, which the card says.
      el.empty.textContent = view.known ? t("doubles_empty") : fill(t("doubles_unknown_player"), { player: view.player });
      el.body.hidden = view.doubles.length === 0;
      el.svg.setAttribute("aria-label", t("doubles_title"));
      const html = doublesHtml(view, this._ui(), c.heatmap_palette);
      this._setHtml(el.ring, html.ring);
      this._setHtml(el.list, html.list);
    }
  };
}
