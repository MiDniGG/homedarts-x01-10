/*
 * homedarts-players-card: every player with a name, with the statistics, the personal bests,
 * the badges, the trends and the recent matches.
 */

import { styles } from "./older-browsers.js";
import { cssColor, escapeHtml, fill } from "./texts.js";
import { EXPORT_FORMATS, LOBBY_LIMITS, nameKey, PLAYERS_DEFAULTS, PLAYERS_KEYS } from "./entities.js";
import { withFocus } from "./page.js";
import { balancedCss, BASE_CSS, cueHtml, DIALOG_CSS, SUMMARY_CSS } from "./styles.js";
import { spreadHtml } from "./training.js";
import { askDarts, DART_CSS, keepDart, openDresser } from "./dresser.js";
import {
  badgesHtml,
  badgesView,
  compared,
  eveningHtml,
  eveningView,
  historySummary,
  MANAGE_ACTIONS,
  matchKey,
  playersHtml,
  playersView,
  progressView,
  shownBadges,
  trendsHtml,
} from "./players.js";

// Files of the action homedarts.export, downloaded with the user's login.
const EXPORT_DOWNLOADS = "/api/homedarts/export/";

const PLAYERS_CSS = `${BASE_CSS}${DIALOG_CSS}${DART_CSS}
  .profile-name .dress { margin: -10px 2px -10px -8px; }
  .compare .profile-name .dress { margin: -6px 0 0; }
  .players-card { display: flex; flex-direction: column; gap: 16px; padding: 18px; box-sizing: border-box; }
  .profiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
${balancedCss(".profiles", 210, 10, 36)}
  .profile {
    display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border-radius: 14px; min-width: 0;
    background: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
  }
  .profile-name {
    display: flex; align-items: center; min-width: 0; font-size: 17px; font-weight: 800; color: var(--primary-text-color);
  }
  .profile-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Building block, menu: a button with three dots opens the actions of what it sits on,
     in a list below it, for a mouse, a finger and the keyboard alike. */
  .profile { position: relative; }
  .profile-name .manage {
    flex: 0 0 auto; margin: -10px -10px -10px auto; min-width: 44px; min-height: 44px; padding: 0;
    border: 0; border-radius: 10px; background: none; font: inherit; font-size: 20px; line-height: 1;
    color: var(--ad-muted-text);
  }
  .manage-menu {
    position: absolute; top: 48px; right: 8px; z-index: 2; display: flex; flex-direction: column;
    min-width: 160px; padding: 6px 0; border-radius: 12px; box-shadow: 0 6px 20px rgba(0,0,0,.25);
    --ad-card-fill: var(--card-background-color, var(--ha-card-background, #fff));
    background: linear-gradient(var(--ad-card-fill), var(--ad-card-fill)), var(--primary-background-color, #fff);
    border: 1px solid var(--divider-color, rgba(127,127,127,.3));
  }
  .manage-menu button {
    min-height: 40px; padding: 0 16px; border: 0; background: none; text-align: start;
    font: inherit; font-size: 14px; font-weight: 600; color: var(--primary-text-color);
  }
  .manage-menu [data-action="delete"] { color: var(--ad-error-text); }
  .profile-name .avatar { width: 1.6em; height: 1.6em; margin-right: .45em; }
  .profile dl { display: grid; grid-template-columns: 1fr auto; gap: 3px 10px; margin: 4px 0 0; }
  .profile dt { font-size: 12px; color: var(--ad-muted-text); }
  .profile dd { margin: 0; font-size: 13px; font-weight: 700; text-align: right; font-variant-numeric: tabular-nums; }
  /* Up to four players side by side, from a phone to a monitor. */
  .profiles.side-by-side { display: block; }
  .compare { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 14px; font-variant-numeric: tabular-nums; }
  .compare thead td { width: 26%; }
  .compare :is(th, td) { padding: 7px 4px; text-align: center; vertical-align: middle; }
  .compare tbody tr { border-top: 1px solid var(--divider-color, rgba(127,127,127,.2)); }
  .compare tbody th { padding-left: 0; text-align: start; font-size: 12px; font-weight: 400; color: var(--ad-muted-text); overflow-wrap: break-word; hyphens: auto; }
  .compare td { font-weight: 700; }
  .compare .best { color: var(--ad-ok-text); background: color-mix(in srgb, var(--ad-ok-text) 10%, transparent); }
  .compare .profile { display: table-cell; padding: 0 4px 8px; border-radius: 0; background: none; vertical-align: bottom; }
  .compare .profile-name { flex-direction: column; font-size: 15px; line-height: 1.15; }
  .compare .profile-name > span { max-width: 100%; white-space: normal; overflow-wrap: anywhere; hyphens: auto; }
  .compare .profile-name .avatar { margin: 0 0 4px; }
  .compare .profile-name .manage { order: 1; margin: -6px 0 -6px; }
  .compare .manage-menu { top: 100%; }
  .compare .profile:nth-child(-n + 3) .manage-menu { right: auto; left: 0; }
  @container (max-width: 420px) {
    .compare { font-size: 12.5px; }
    .compare .profile { padding: 0 1px 8px; }
    .compare .profile-name { font-size: 11.5px; }
    .compare thead td { width: 23%; }
    .compare :is(th, td) { padding: 7px 2px; }
  }
  .guests { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; }
  .guests :is(th, td) { padding: 7px 5px; text-align: center; }
  .guests thead th { font-size: 12px; font-weight: 400; color: var(--ad-muted-text); vertical-align: bottom; }
  .guests thead tr + tr th { padding-top: 0; }
  .guests thead tr:first-child th[colspan] { padding-bottom: 2px; }
  .guests tbody tr { border-top: 1px solid var(--divider-color, rgba(127,127,127,.2)); }
  .guests tbody th { width: 99%; max-width: 0; padding-left: 0; font-weight: 600; text-align: start; }
  .guests .leads { font-weight: 700; }
  .guests .guest { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .guests .guest > span:not(.bed) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .guests .guest .avatar { flex: 0 0 auto; }
  .guests .guest .bed { flex: 0 0 auto; padding: 1px 8px; font-size: 11px; }
  .evening-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; margin-top: 8px; font-size: 13px; }
  .evening-foot .action { flex: 0 0 auto; }
  .versus { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 4px 10px; padding: 6px 0; }
  .versus .who { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .versus .right { text-align: right; }
  .versus .tally { font-weight: 800; font-variant-numeric: tabular-nums; }
  .balance {
    grid-column: 1 / -1; height: 5px; border-radius: 999px; overflow: hidden;
    background: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
  }
  .balance i { display: block; height: 100%; background: var(--ad-accent); }
  .match {
    display: grid; grid-template-columns: auto auto minmax(0, 1fr); gap: 10px; align-items: baseline;
    padding: 6px 0; border-top: 1px solid var(--divider-color, rgba(127,127,127,.2)); font-size: 13px;
  }
  .match .game { font-weight: 700; }
  /* A match whose summary the history keeps opens it with a tap on its row, big enough for a finger. */
  button.match {
    grid-template-columns: auto auto minmax(0, 1fr) auto; width: 100%; min-height: 44px; margin: 0; border-width: 1px 0 0;
    align-items: center;
    border-radius: 0; background: none; color: inherit; font: inherit; font-size: 13px; text-align: start; cursor: pointer;
  }
  button.match:focus-visible { outline: 2px solid var(--ad-accent); outline-offset: 2px; }
  .match-summary { padding: 4px 0 10px; overflow-x: auto; }
  .match-summary p { margin: 0; font-size: 13px; }
  .more-matches { margin-top: 6px; }
${SUMMARY_CSS}
  .match b { color: var(--ad-ok-text); }
  .players-card header .export { flex: 0 0 auto; margin-left: auto; min-height: 32px; font-size: 13px; }
  /* Finger-sized at a touch screen. */
  @media (any-pointer: coarse) { .players-card header .export { min-height: 40px; } }
`;

// Badges, trends and groupings of the players card.
const PROGRESS_CSS = `
  .section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
  .badge-player + .badge-player { margin-top: 12px; }
  .badge-owner { display: flex; align-items: baseline; gap: 8px; margin: 8px 0 6px; }
  .badge-owner b { font-size: 15px; color: var(--primary-text-color); }
  .badge-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 8px; }
  .badge {
    display: grid; grid-template-columns: 38px minmax(0, 1fr); gap: 10px; align-items: center; min-width: 0;
    padding: 8px 10px; border-radius: 12px; background: color-mix(in srgb, var(--tier) 13%, transparent);
  }
  /* A medal: the tier's colour with a metallic sheen. */
  .badge-icon {
    width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; --mdc-icon-size: 22px;
    color: #fff; text-shadow: 0 1px 1px rgba(0,0,0,.3);
    background: radial-gradient(circle at 32% 28%, color-mix(in srgb, var(--tier) 35%, #fff), var(--tier) 55%,
      color-mix(in srgb, var(--tier) 70%, #000));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--tier) 45%, transparent), 0 1px 3px rgba(0,0,0,.25);
  }
  .badge-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; font-size: 12px; line-height: 1.3; }
  .badge-text b { font-size: 13px; color: var(--primary-text-color); }
  .badge-text > span { color: var(--ad-muted-text); }
  .badge.locked {
    background: none; border: 1px dashed color-mix(in srgb, var(--primary-text-color) 22%, transparent);
    padding: 7px 9px;
  }
  .badge.locked .badge-icon {
    color: var(--disabled-text-color, #9e9e9e); box-shadow: none; text-shadow: none;
    background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
  }
  .badge.locked .badge-text b { color: var(--secondary-text-color); }
  .badge-bar {
    display: block; height: 4px; margin-top: 3px; border-radius: 999px; overflow: hidden;
    background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
  }
  .badge-bar i { display: block; height: 100%; border-radius: inherit; background: var(--ad-accent); }
  .trend-player, .group-player { padding: 8px 0; border-top: 1px solid var(--divider-color, rgba(127,127,127,.2)); }
  :is(.trend-player, .group-player):first-child { border-top: 0; }
  .trend-name { font-weight: 700; margin-bottom: 6px; color: var(--primary-text-color); }
  .trends { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
${balancedCss(".trends", 140, 8, 36)}
  .trend {
    display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 6px; align-items: center;
    padding: 8px 10px; border-radius: 12px; background: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
  }
  .trend-label { font-size: 11px; line-height: 1.25; color: var(--ad-muted-text); overflow-wrap: break-word; hyphens: auto; }
  .trend-value { font-size: 14px; font-weight: 700; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .trend .spark { grid-column: 1 / -1; height: 24px; }
  .spark polyline {
    fill: none; stroke: var(--ad-accent); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  .spark .dot { stroke-width: 5; }
  .spark .gap { stroke-dasharray: 3 4; opacity: .55; }
  .arrow.up { color: var(--ad-ok-text); }
  .arrow.down { color: var(--ad-error-text); }
  .arrow.steady { color: var(--secondary-text-color); }
  .groups { display: grid; gap: 2px; }
  .group { display: grid; grid-template-columns: 3.4em minmax(0, 1fr) auto; gap: 10px; align-items: baseline; font-size: 13px; }
  .group-target {
    padding: 1px 0; border-radius: 8px; text-align: center; font-size: 12px; font-weight: 800;
    color: var(--ad-accent-text); border: 1px solid var(--ad-accent);
  }
  .group-text { color: var(--primary-text-color); }
  .group-change { font-size: 12px; font-weight: 700; white-space: nowrap; }
  .group-change.better { color: var(--ad-ok-text); }
  .group-change.worse { color: var(--ad-error-text); }
`;

// The class of the card, on the base of all cards.
export function playersCard(CardBase) {
  return class AutodartsPlayersCard extends CardBase {
    static keys = PLAYERS_KEYS;

    static defaults = PLAYERS_DEFAULTS;

    static form = "players";

    static avatars = true;

    getCardSize() {
      return 6;
    }

    _css() {
      return PLAYERS_CSS;
    }

    // Of the game that is being played, the card shows only what the evening has brought.
    _relevant(id, state) {
      return id === this._ids.practice ? state?.attributes?.evening : super._relevant(id, state);
    }

    _build() {
      const c = this._config;
      const t = (key) => escapeHtml(this._t(key));
      const section = (name, title) =>
        `<div class="${name}-section" hidden><div class="section-label">${t(title)}</div><div class="${name}"></div></div>`;
      this.shadowRoot.innerHTML = `
        <style>${styles(`${PLAYERS_CSS}${PROGRESS_CSS}`)}</style>
        <ha-card>
          <div class="root">
            <div class="players-card">
              <header>
                <div class="title"></div>
                <div class="muted count"></div>
                ${
                  // The export is an action for administrators; others would only get an error.
                  c.export && this._admin()
                    ? `<button class="action export">${t("export_button")}</button>`
                    : ""
                }
              </header>
              <div class="message empty" hidden>${t("no_profiles")}</div>
              <div class="profiles"></div>
              ${
                // Renaming, merging and deleting a profile are actions for administrators, too.
                this._admin()
                  ? `<dialog class="manage-dialog" aria-labelledby="manage-title"><form class="manage-form">` +
                    `<h2 id="manage-title"></h2><div class="manage-body"></div>` +
                    `<p class="manage-error" role="alert" hidden></p><div class="controls">` +
                    `<button type="button" class="action manage-cancel">${t("manage_cancel")}</button>` +
                    `<button type="submit" class="action primary manage-confirm"></button></div></form></dialog>`
                  : ""
              }
              ${c.show_evening ? section("evening", "evening_now") : ""}
              ${c.show_head_to_head ? section("h2h", "head_to_head") : ""}
              ${c.show_matches ? section("matches", "recent_matches") : ""}
              ${this._progressHtml(t)}
            </div>
          </div>
        </ha-card>
      `;
      const root = this.shadowRoot;
      this._el = {
        title: root.querySelector(".title"),
        count: root.querySelector(".count"),
        empty: root.querySelector(".empty"),
        profiles: root.querySelector(".profiles"),
        eveningSection: root.querySelector(".evening-section"),
        evening: root.querySelector(".evening"),
        h2hSection: root.querySelector(".h2h-section"),
        h2h: root.querySelector(".h2h"),
        matchesSection: root.querySelector(".matches-section"),
        matches: root.querySelector(".matches"),
        export: root.querySelector(".export"),
        dialog: root.querySelector(".manage-dialog"),
      };
      this._el.export?.addEventListener("click", () => this._export());
      this._el.evening?.addEventListener("click", (event) => this._eveningClick(event));
      // The matches of the history whose summary is open, by their end, the summaries the
      // integration answered, and whether the card lists all matches.
      this._matches = { open: new Set(), summaries: new Map(), all: false };
      this._el.matches?.addEventListener("click", (event) => this._matchClick(event));
      this._menu = null;
      if (this._el.dialog) this._buildManage();
      this._el.profiles.addEventListener("click", (event) => {
        const name = event.target.closest("[data-dress]")?.dataset.dress;
        if (name !== undefined && !this.preview) this._dress(name);
      });
      // The players whose badge gallery shows all its badges.
      this._openBadges = new Set();
      root.querySelector(".badges-list")?.addEventListener("click", (event) => {
        const name = event.target.closest("[data-badges]")?.dataset.badges;
        if (name === undefined) return;
        if (!this._openBadges.delete(name)) this._openBadges.add(name);
        this._updateProgress();
      });
    }

    // A tap or a click anywhere else closes the menu. One listener for the life of the card,
    // whose shadow root outlives every build.
    _closeMenu = (event) => {
      if (this._menu !== null && !event.target.closest(".manage-menu, [data-manage]")) this._toggleMenu(null);
    };

    // The menu of a profile and the dialog that asks before its action.
    async _dress(name) {
      const [look] = await askDarts(this, [{ name }], 0);
      await openDresser(this, { shown: name, look, save: (own) => keepDart(this, { name }, own) });
    }

    _buildManage() {
      const { profiles, dialog } = this._el;
      profiles.addEventListener("click", (event) => {
        const button = event.target.closest("[data-manage], [data-action]");
        if (button?.dataset.manage !== undefined) this._toggleMenu(button.dataset.manage);
        else if (button) this._openManage(button.dataset.action);
      });
      profiles.addEventListener("keydown", (event) => this._menuKey(event));
      this.shadowRoot.addEventListener("pointerdown", this._closeMenu);
      dialog.querySelector(".manage-cancel").addEventListener("click", () => dialog.close());
      dialog.querySelector(".manage-form").addEventListener("submit", (event) => {
        event.preventDefault();
        this._confirmManage();
      });
      dialog.addEventListener("input", () => this._renameHint());
      // The keyboard comes back to the menu button of the player, also of a new name once
      // the profiles show it.
      dialog.addEventListener("close", () => {
        const active = this.shadowRoot.activeElement;
        if (dialog.contains(active)) active.blur();
        this._focusLater = this._returnTo;
        this._returnTo = null;
        this._focusMenuButton();
      });
    }

    // Opens the menu of a profile, or closes the one that is open with null or the same name.
    _toggleMenu(name, focus = "first") {
      if (this.preview) return;
      const before = this._menu;
      this._menu = name === before ? null : name;
      this._update();
      if (this._menu === null) {
        withFocus(this._el.profiles, `manage:${before}`).focus();
        return;
      }
      const items = this._menuItems();
      items[focus === "last" ? items.length - 1 : 0].focus();
    }

    _focusMenuButton() {
      const button = this._focusLater && withFocus(this._el.profiles, `manage:${this._focusLater}`);
      if (!button) return;
      this._focusLater = null;
      button.focus();
    }

    _menuItems() {
      return [...this._el.profiles.querySelectorAll(".manage-menu [role=menuitem]")];
    }

    // The keys of a menu button: the arrows open the menu, and in the menu they move from
    // action to action; Escape closes it, and so does Tab, which goes on.
    _menuKey(event) {
      const name = event.target.dataset.manage;
      if (name !== undefined) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (this._menu !== name) this._toggleMenu(name, event.key === "ArrowUp" ? "last" : "first");
        }
        return;
      }
      if (!event.target.closest(".manage-menu")) return;
      const items = this._menuItems();
      const index = items.indexOf(event.target);
      const moves = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 };
      if (event.key in moves) {
        event.preventDefault();
        items[(moves[event.key] + items.length) % items.length].focus();
      } else if (event.key === "Escape") {
        event.preventDefault();
        this._toggleMenu(null);
      } else if (event.key === "Tab") {
        // The menu button keeps the place, and Tab goes on from there.
        this._toggleMenu(null);
      }
    }

    // The dialog of an action of the open menu: what it does, and the new name or the
    // player to merge into.
    _openManage(action) {
      const name = this._menu;
      const { dialog } = this._el;
      const text = (key, values = {}) => escapeHtml(fill(this._t(key), { name, ...values }));
      this._menu = null;
      this._update();
      this._managing = { action, name };
      this._returnTo = name;
      const others = playersView(this._state("profiles"), null)
        .players.map((player) => player.name)
        .filter((other) => nameKey(other) !== nameKey(name));
      const body = {
        rename:
          `<label class="manage-field">${text("rename_label")}<input class="manage-input" type="text"` +
          ` maxlength="${LOBBY_LIMITS.name}" autocomplete="off" required value="${escapeHtml(name)}"></label>` +
          `<p class="muted manage-hint" aria-live="polite">${text("rename_hint")}</p>`,
        merge:
          `<label class="manage-field">${text("merge_label")}<select class="manage-input">` +
          others.map((other) => `<option>${escapeHtml(other)}</option>`).join("") +
          `</select></label><p>${text("merge_hint")}</p>`,
        delete: `<p>${text("delete_hint")}</p>`,
      }[action];
      dialog.querySelector("h2").textContent = fill(this._t(MANAGE_ACTIONS[action].title), { name });
      dialog.querySelector(".manage-body").innerHTML = body;
      const confirm = dialog.querySelector(".manage-confirm");
      confirm.textContent = this._t(MANAGE_ACTIONS[action].button);
      // What cannot be undone is red, as the second tap of a button that asks first.
      confirm.classList.toggle("confirm", action !== "rename");
      confirm.disabled = false;
      dialog.querySelector(".manage-error").hidden = true;
      dialog.showModal();
      (dialog.querySelector(".manage-input") || dialog.querySelector(".manage-cancel")).focus();
    }

    // Under the new name, whether it is another player's, whose profile it then joins.
    _renameHint() {
      const { action, name } = this._managing;
      if (action !== "rename") return;
      const hint = this._el.dialog.querySelector(".manage-hint");
      const typed = nameKey(this._el.dialog.querySelector(".manage-input").value);
      const other = playersView(this._state("profiles"), null).players.find(
        (player) => nameKey(player.name) === typed && typed !== nameKey(name)
      );
      hint.textContent = other ? fill(this._t("rename_merges"), { other: other.name }) : this._t("rename_hint");
    }

    // The action the dialog asked for; its error stays in the dialog, in the words of the integration.
    async _confirmManage() {
      const asked = this._managing;
      const { action, name } = asked;
      const { dialog } = this._el;
      const value = dialog.querySelector(".manage-input")?.value.trim();
      const confirm = dialog.querySelector(".manage-confirm");
      const error = dialog.querySelector(".manage-error");
      if (confirm.disabled || (action !== "delete" && !value)) return;
      const [service, data] =
        action === "delete" ? ["delete_player", { name }] : ["rename_player", { player: name, new_name: value }];
      confirm.disabled = true;
      try {
        await this._hass.callWS({
          type: "call_service",
          domain: "homedarts",
          service,
          service_data: { ...data, ...this._entryData() },
        });
        // Closed and opened again meanwhile, the dialog asks something else.
        if (this._managing !== asked) return;
        this._returnTo = action === "delete" ? null : value;
        dialog.close();
      } catch (failure) {
        if (this._managing !== asked) return;
        error.textContent = failure?.message || this._t("manage_failed");
        error.hidden = false;
        confirm.disabled = false;
      }
    }

    // The format of the options, or the CSV that a spreadsheet of the user opens in columns:
    // with semicolons where the user's numbers have a decimal comma.
    _exportFormat() {
      const chosen = this._config.export_format;
      if (chosen !== "auto" && EXPORT_FORMATS.includes(chosen)) return chosen;
      return this._format(1.5, 1).includes(",") ? "csv_semicolon" : "csv";
    }

    // The action writes the file; it downloads through Home Assistant with the
    // user's login, also while Home Assistant does not serve the www folder.
    async _export() {
      const button = this._el.export;
      if (this.preview || button.disabled) return;
      button.disabled = true;
      button.textContent = this._t("exporting");
      try {
        const result = await this._hass.callWS({
          type: "call_service",
          domain: "homedarts",
          service: "export",
          service_data: {
            format: this._exportFormat(),
            what: "all",
            ...this._entryData(),
          },
          return_response: true,
        });
        const download = result?.response?.download;
        if (typeof download !== "string" || !download.startsWith(EXPORT_DOWNLOADS)) {
          throw new Error(result?.response?.path || "");
        }
        const signed = await this._hass.callWS({ type: "auth/sign_path", path: download, expires: 60 });
        const link = document.createElement("a");
        link.href = signed.path;
        link.download = download.slice(EXPORT_DOWNLOADS.length);
        this.shadowRoot.append(link);
        link.click();
        link.remove();
      } catch (error) {
        const detail = error?.message ? `: ${error.message}` : "";
        this.dispatchEvent(
          new CustomEvent("hass-notification", {
            bubbles: true,
            composed: true,
            detail: { message: `${this._t("export_failed")}${detail}` },
          })
        );
      } finally {
        button.disabled = false;
        button.textContent = this._t("export_button");
      }
    }

    _update() {
      const c = this._config;
      const el = this._el;
      this.style.setProperty("--ad-accent", cssColor(c.accent_color, "var(--primary-color)"));
      el.title.textContent = c.title || this._t("players_title");
      const view = playersView(this._state("profiles"), this._state("lastMatch"));
      el.count.textContent = view.players.length ? String(view.players.length) : "";
      el.empty.hidden = view.players.length > 0;
      // A menu stays open only while its profile is there.
      if (!view.players.some((player) => player.name === this._menu)) this._menu = null;
      this._askSummaries(view);
      const html = playersHtml(view, {
        ...this._ui(),
        manage: Boolean(this._el.dialog),
        menu: this._menu,
        matches: this._matches,
      });
      el.profiles.className = compared(view) ? "profiles side-by-side" : `profiles balanced n${view.players.length}`;
      this._setHtml(el.profiles, html.players);
      // Unless the keyboard went on meanwhile.
      if (!this.shadowRoot.activeElement) this._focusMenuButton();
      this._updateEvening();
      if (el.h2hSection) {
        el.h2hSection.hidden = !view.headToHead.length;
        this._setHtml(el.h2h, html.headToHead);
      }
      if (el.matchesSection) {
        el.matchesSection.hidden = !view.matches.length;
        this._setHtml(el.matches, html.matches);
      }
      this._updateProgress();
    }

    _updateEvening() {
      clearTimeout(this._eveningTimer);
      const { eveningSection: section, evening } = this._el;
      if (!section) return;
      const view = eveningView(this._state("practice"));
      section.hidden = !view;
      if (!view) return;
      section.querySelector(".section-label").textContent = this._t(view.left ? "evening_now" : "evening_last");
      // It is the last one as soon as nobody has thrown for so long, also where nothing else changes.
      if (view.left && this.isConnected) this._eveningTimer = setTimeout(() => this._updateEvening(), view.left);
      this._setHtml(evening, eveningHtml(view, { ...this._ui(), sure: this._confirm === "new_evening" }));
    }

    connectedCallback() {
      super.connectedCallback();
      if (this._built) this._updateEvening();
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      clearTimeout(this._eveningTimer);
    }

    // Forgets the evening with the second tap; the statistics stay.
    _eveningClick(event) {
      if (this.preview || !event.target.closest("[data-new-evening]")) return;
      if (this._confirmed("new_evening")) this._call("homedarts", "new_evening", this._entryData());
      this._updateEvening();
    }

    // Also asked of a card that leaves the page before it was ever drawn.
    _confirmChanged() {
      if (this._built) this._updateEvening();
    }

    // A tap on a match of the history opens its summary or closes it, and asks again for
    // a summary that did not load; the link below lists all matches or the latest again.
    _matchClick(event) {
      const button = event.target.closest("[data-match], [data-more-matches]");
      if (!button) return;
      const { open, summaries } = this._matches;
      const ended = button.dataset.match;
      const failed = [...summaries].filter(([, answer]) => answer.state === "failed");
      const retry = open.has(ended) && failed.some(([, answer]) => answer.ended === ended);
      if (ended === undefined) this._matches.all = !this._matches.all;
      else if (!retry && !open.delete(ended)) open.add(ended);
      for (const [key] of failed) summaries.delete(key);
      this._update();
    }

    // The summaries of the open matches that the card has not asked the integration for
    // yet: after a rename, the history names other players, so the card asks again. An
    // open match that left the history closes.
    _askSummaries(view) {
      const { open, summaries } = this._matches;
      const listed = new Map(view.matches.filter((match) => match.details).map((match) => [match.ended, match]));
      for (const ended of [...open]) {
        const match = listed.get(ended);
        if (!match) open.delete(ended);
        else if (!summaries.has(matchKey(match))) this._loadSummary(match);
      }
    }

    async _loadSummary(match) {
      const key = matchKey(match);
      const { summaries } = this._matches;
      if (typeof this._hass.callWS !== "function") {
        summaries.set(key, { state: "failed", ended: match.ended });
        return;
      }
      summaries.set(key, { state: "loading" });
      try {
        const numbers = await this._hass.callWS({
          type: "homedarts/match_summary",
          device_id: this._deviceId,
          ended: match.ended,
        });
        // An answer without the numbers of two players is no summary either: the next tap asks again.
        const loaded = historySummary(match, numbers) ? { state: "loaded", numbers } : null;
        summaries.set(key, loaded ?? { state: "failed", ended: match.ended });
      } catch {
        // After a restart of Home Assistant or a dropped connection; the next tap asks again.
        summaries.set(key, { state: "failed", ended: match.ended });
      }
      this._came();
    }

    // Badges, trends and groupings, each in a section of its own.
    _progressHtml(t) {
      const c = this._config;
      const section = (name, title, extra = "") =>
        `<div class="${name}-section" hidden><div class="section-head"><div class="section-label">${t(title)}</div>` +
        `<span class="muted ${name}-meta"></span></div><div class="${name}-list"></div>${extra}</div>`;
      return [
        c.show_badges ? section("badges", "badges") : "",
        c.show_trends ? section("trends", "trends") : "",
        c.show_spread ? section("groups", "spread", `<p class="muted">${t("spread_hint")}</p>`) : "",
      ].join("");
    }

    // Below a player's badges, a link to all of them, or back to the earned ones and the
    // next goals; none where all of them show anyway.
    _moreBadgesHtml(player) {
      if (!this._config.show_locked || shownBadges(player, true, false).length === player.badges.length) return "";
      const open = this._openBadges.has(player.name);
      const words = open ? this._t("badges_fewer") : fill(this._t("badges_all"), { count: this._format(player.badges.length) });
      return (
        `<button type="button" class="link more-badges" data-badges="${escapeHtml(player.name)}"` +
        ` data-focus="${escapeHtml(`badges:${player.name}`)}" aria-expanded="${open}">` +
        `${escapeHtml(words)}${cueHtml("expand", true)}</button>`
      );
    }

    _updateProgress() {
      const c = this._config;
      const root = this.shadowRoot;
      const ui = this._ui();
      const badges = root.querySelector(".badges-section");
      if (badges) {
        const players = badgesView(this._state("achievements")).players.filter(
          (player) => c.show_locked || player.unlocked
        );
        badges.hidden = !players.length;
        const count = (player) =>
          player.unlocked === 1 ? this._t("badge_count_one") : fill(this._t("badge_count"), { count: this._format(player.unlocked) });
        this._setHtml(
          badges.querySelector(".badges-list"),
          players
            .map(
              (player) =>
                `<div class="badge-player"><div class="badge-owner"><b>${escapeHtml(player.name)}</b>` +
                `<span class="muted">${escapeHtml(count(player))}</span></div>` +
                `<div class="badge-list">${badgesHtml(player, ui, c.show_locked, this._openBadges.has(player.name))}</div>` +
                this._moreBadgesHtml(player) +
                `</div>`
            )
            .join("")
        );
      }
      const weeks = Math.min(12, Math.max(4, Math.round(Number(c.trend_weeks)) || PLAYERS_DEFAULTS.trend_weeks));
      const progress = progressView(this._state("profiles"), weeks);
      const trends = root.querySelector(".trends-section");
      if (trends) {
        const active = progress.filter((player) => player.active);
        trends.hidden = !active.length;
        trends.querySelector(".trends-meta").textContent = fill(this._t("trends_range"), { weeks });
        this._setHtml(trends.querySelector(".trends-list"), trendsHtml(active, ui));
      }
      const groups = root.querySelector(".groups-section");
      if (groups) {
        const grouped = progress.filter((player) => player.groups.length);
        groups.hidden = !grouped.length;
        this._setHtml(
          groups.querySelector(".groups-list"),
          grouped
            .map(
              (player) =>
                `<div class="group-player"><div class="trend-name">${escapeHtml(player.name)}</div>` +
                `<div class="groups">${spreadHtml(player.groups, ui)}</div></div>`
            )
            .join("")
        );
      }
    }
  };
}
