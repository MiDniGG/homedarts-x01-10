/*
 * homedarts-status-card: detection, connections, cameras, the board PC and maintenance
 * controls at a glance.
 */

import { styles } from "./older-browsers.js";
import { chipState, cssColor, escapeHtml, fill } from "./texts.js";
import { STATUS_COLORS } from "./board.js";
import {
  CAMERA_KEYS,
  cameraEntities,
  detectionRunning,
  STATUS_DEFAULTS,
  STATUS_KEYS,
  usable,
} from "./entities.js";
import { balancedCss, BASE_CSS, cueHtml } from "./styles.js";
import { shortProcessor } from "./training.js";

const STATUS_CSS = `${BASE_CSS}
  .status-card { display: flex; flex-direction: column; gap: 16px; padding: 18px; box-sizing: border-box; }
  .manual-note { margin: 0; font-size: 13px; line-height: 1.45; }
  .detection {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 12px 14px; border-radius: 16px;
    background: color-mix(in srgb, var(--ad-status) 10%, transparent);
  }
  .detection .name { font-weight: 700; color: var(--primary-text-color); }
  .detection .state { font-size: 12px; color: var(--secondary-text-color); }
  .toggle {
    position: relative; width: 52px; height: 30px; flex-shrink: 0; border-radius: 999px; cursor: pointer;
    border: none; background: color-mix(in srgb, var(--primary-text-color) 20%, transparent); transition: background .2s;
  }
  .toggle::after {
    content: ""; position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%;
    background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.3); transition: transform .2s;
  }
  .toggle[aria-checked="true"] { background: var(--ad-accent); }
  .toggle[aria-checked="true"]::after { transform: translateX(22px); }
  .toggle:disabled { opacity: .45; cursor: default; }
  .info { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
${balancedCss(".info", 150, 8, 36)}
  .info-tile {
    display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 12px; border-radius: 14px;
    background: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
  }
  .info-tile .value { font-size: 15px; font-weight: 700; color: var(--primary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .info-tile .badge {
    align-self: flex-start; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; cursor: pointer;
    border: none; font-family: inherit;
    color: var(--ad-warn-text); background: color-mix(in srgb, ${STATUS_COLORS.takeout} 16%, transparent);
  }
  .info-tile .badge.ok { color: var(--ad-ok-text); background: color-mix(in srgb, ${STATUS_COLORS.ready} 14%, transparent); cursor: default; }
  .metrics { display: flex; gap: 14px; flex-wrap: wrap; }
  .system-info {
    all: unset; display: block; cursor: pointer; overflow-wrap: anywhere;
  }
  .metric {
    all: unset; display: block; cursor: pointer; border-radius: 6px;
  }
  .metric .value { display: block; font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--primary-text-color); }
  .metric .name { display: block; font-size: 11px; color: var(--secondary-text-color); }
  .camera-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
${balancedCss(".camera-grid", 130, 8, 36)}
  .camera {
    display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 14px;
    border: 1px solid var(--divider-color, rgba(127,127,127,.25));
  }
  .camera.problem { border-color: ${STATUS_COLORS.problem}; background: color-mix(in srgb, ${STATUS_COLORS.problem} 8%, transparent); }
  .camera-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .camera-name { font-weight: 700; color: var(--primary-text-color); background: none; border: none; padding: 0; font: inherit; font-weight: 700; cursor: pointer; }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: ${STATUS_COLORS.ready}; box-shadow: 0 0 6px ${STATUS_COLORS.ready}; }
  .camera.problem .dot { background: ${STATUS_COLORS.problem}; box-shadow: 0 0 6px ${STATUS_COLORS.problem}; }
  .camera .fps { font-size: 12px; color: var(--secondary-text-color); font-variant-numeric: tabular-nums; }
  .camera button.action { min-height: 32px; font-size: 12px; }
  /* On a touch screen the small controls grow to a finger's size; the switch by a
     transparent border, which keeps its look. */
  @media (any-pointer: coarse) {
    .toggle { box-sizing: content-box; border: 4px solid transparent; background-clip: padding-box; }
    .info-tile .badge, .camera-name, .camera button.action { min-height: 40px; }
    .system-info { display: flex; align-items: center; min-height: 40px; }
  }
`;

// The class of the card, on the base of all cards.
export function statusCard(CardBase) {
  return class AutodartsStatusCard extends CardBase {
    static keys = STATUS_KEYS;

    static defaults = STATUS_DEFAULTS;

    static form = "status";

    getCardSize() {
      return 7;
    }

    _css() {
      return STATUS_CSS;
    }

    _watched() {
      const cameras = Object.values(CAMERA_KEYS).flatMap((key) => this._index[key] || []);
      return [...Object.values(this._ids), ...cameras];
    }

    _build() {
      const c = this._config;
      const t = (key) => escapeHtml(this._t(key));
      const connections = `
        <div class="info-tile">
          <span class="section-label">${t("connections")}</span>
          <div class="chips"></div>
        </div>`;
      const system = `
        <div class="info-tile system-tile" hidden>
          <span class="section-label">${t("system")}</span>
          <div class="metrics"></div>
          <button class="system-info muted" hidden></button>
        </div>`;
      const cameras = `
        <div class="cameras-section" hidden>
          <div class="section-label">${t("cameras")}</div>
          <div class="camera-grid"></div>
        </div>`;
      const controls = `
        <div class="controls">
          <button data-action="calibrate">${t("calibrate_all")}</button>
          <button data-action="reset">${t("reset")}</button>
          <button data-action="restart">${t("restart")}</button>
        </div>`;
      this.shadowRoot.innerHTML = `
        <style>${styles(STATUS_CSS)}</style>
        <ha-card>
          <div class="root">
            <div class="status-card">
              <header>
                <div class="title"></div>
                <div class="pill" role="status"></div>
              </header>
              <p class="manual-note muted" hidden>${t("manual_board")}</p>
              <div class="detection">
                <div>
                  <div class="name">${t("detection")}</div>
                  <div class="state"></div>
                </div>
                <button class="toggle" role="switch" aria-checked="false" aria-label="${t("detection")}"></button>
              </div>
              <div class="info">
                <div class="info-tile board-tile">
                  <span class="section-label">${t("board")}</span>
                  <span class="value version">–</span>
                  <button class="badge update-badge"></button>
                </div>
                ${c.show_connection ? connections : ""}
                ${c.show_system ? system : ""}
              </div>
              ${c.show_cameras ? cameras : ""}
              ${c.show_controls ? controls : ""}
            </div>
          </div>
        </ha-card>`;
      const root = this.shadowRoot;
      this._el = {
        title: root.querySelector(".title"),
        pill: root.querySelector(".pill"),
        manual: root.querySelector(".manual-note"),
        detection: root.querySelector(".detection"),
        info: root.querySelector(".info"),
        detectionState: root.querySelector(".detection .state"),
        toggle: root.querySelector(".toggle"),
        version: root.querySelector(".version"),
        update: root.querySelector(".update-badge"),
        chips: root.querySelector(".chips"),
        system: root.querySelector(".system-tile"),
        metrics: root.querySelector(".metrics"),
        systemInfo: root.querySelector(".system-info"),
        camerasSection: root.querySelector(".cameras-section"),
        cameras: root.querySelector(".camera-grid"),
        controls: root.querySelector(".controls"),
      };
      this._el.toggle.addEventListener("click", () => this._toggleDetection());
      this._el.update.addEventListener("click", () => this._moreInfo(this._ids.update));
      for (const list of [this._el.chips, this._el.metrics]) {
        list?.addEventListener("click", (event) => this._moreInfo(event.target.closest("[data-entity]")?.dataset.entity));
      }
      this._el.systemInfo?.addEventListener("click", () => this._moreInfo(this._ids.hostOs));
      this._el.cameras?.addEventListener("click", (event) => {
        const target = event.target.closest("[data-entity], [data-calibrate]");
        if (!target) return;
        if (target.dataset.entity) {
          this._moreInfo(target.dataset.entity);
          return;
        }
        if (this.preview) return;
        const action = `camera:${target.dataset.calibrate}`;
        if (this._confirmed(action)) this._press(target.dataset.calibrate);
        this._confirmChanged();
      });
      this._el.controls?.addEventListener("click", (event) => {
        const action = event.target.closest("button")?.dataset.action;
        if (!action || this.preview) return;
        if (this._confirmed(action)) this._press(this._ids[action]);
        this._confirmChanged();
      });
    }

    _confirmChanged() {
      if (!this._el) return;
      const [status] = this._status();
      this._updateControls(status);
      this._updateCameras(status);
    }

    _update() {
      const c = this._config;
      const el = this._el;
      const t = (key) => this._t(key);
      el.title.textContent = c.title || this._deviceName();
      const [status, statusText] = this._status();
      this.style.setProperty("--ad-status", STATUS_COLORS[status]);
      this.style.setProperty("--ad-accent", cssColor(c.accent_color, "var(--primary-color)"));
      this._showStatus(el.pill, statusText);
      // A dartboard without Autodarts has no detection, connections, board PC or cameras.
      const manual = this._manualBoard();
      el.manual.hidden = !manual;
      for (const part of [el.detection, el.info, el.controls]) if (part) part.hidden = manual;
      if (manual) return;

      const running = detectionRunning((name) => this._state(name), status);
      el.toggle.setAttribute("aria-checked", String(running));
      el.toggle.disabled = status === "offline" || !(this._ids.detection || this._ids[running ? "stop" : "start"]);
      el.detectionState.textContent = t(statusText);

      const device = this._hass.devices?.[this._deviceId];
      el.version.textContent = device?.sw_version ? `${t("version")} ${device.sw_version}` : "–";
      const update = this._state("update");
      el.update.hidden = update?.state !== "on" && update?.state !== "off";
      el.update.classList.toggle("ok", update?.state === "off");
      el.update.disabled = update?.state !== "on";
      // An update opens its details with a tap, and says so with an arrow.
      this._setHtml(
        el.update,
        update?.state === "on"
          ? `${escapeHtml(`${t("update_available")} ${update.attributes?.latest_version ?? ""}`.trim())}${cueHtml("details", true)}`
          : escapeHtml(t("up_to_date"))
      );

      this._updateChips();
      this._updateSystem();
      this._updateCameras(status);
      this._updateControls(status);
    }

    _updateChips() {
      if (!this._el.chips) return;
      // Each chip says its state in its accessible name, which starts with the label that
      // it shows, and in a sentence what it measures, as its tooltip.
      const t = (key) => this._t(key);
      const chip = (name, label, hint, words) => {
        const id = this._ids[name];
        if (!id) return "";
        const told = chipState(t, t(label), this._hass.states[id]?.state, words);
        const title = escapeHtml(fill(t(hint), { label: t(label) }));
        return (
          `<button class="chip ${told.cls}" data-entity="${escapeHtml(id)}" data-focus="${escapeHtml(id)}"` +
          ` title="${title}" aria-label="${escapeHtml(told.name)}">${escapeHtml(t(label))}</button>`
        );
      };
      // The board's own link to Autodarts; Board Manager 1 reports it as a switch.
      const cloud = this._ids.cloudLink ? ["cloudLink", "connectivity"] : ["upstream", "switch"];
      this._setHtml(
        this._el.chips,
        [
          chip("connected", "board", "board_hint", "connectivity"),
          chip("realtime", "realtime", "realtime_hint", "connectivity"),
          chip(cloud[0], "cloud", "cloud_hint", cloud[1]),
        ].join("")
      );
    }

    _updateSystem() {
      if (!this._el.system) return;
      const metric = (name, text, value) =>
        value === null
          ? ""
          : `<button class="metric" data-entity="${escapeHtml(this._ids[name])}" data-focus="${escapeHtml(name)}">` +
            `<span class="value">${escapeHtml(value)}</span>` +
            `<span class="name opens">${escapeHtml(text)}${cueHtml("details", true)}</span></button>`;
      // Percentages read as Home Assistant writes them; other units keep their symbol.
      const measured = (name, digits, unit) => {
        const number = this._number(name);
        if (number === null) return null;
        if (unit === "%") return this._percent(number, digits);
        return `${this._format(number, digits)}${unit ? ` ${unit}` : ""}`;
      };
      const markup = [
        metric("cpu", this._t("cpu"), measured("cpu", 0, "%")),
        metric("memory", this._t("memory"), measured("memory", 0, this._state("memory")?.attributes?.unit_of_measurement)),
        metric("fps", this._t("detection_fps"), measured("fps", 1, "fps")),
        metric("corrected", this._t("corrected"), measured("corrected", 1, "%")),
      ].join("");
      const text = (name) => (usable(this._state(name)) ? String(this._state(name).state) : "");
      const vision = text("vision");
      const info = [
        text("hostOs"),
        shortProcessor(text("processor")),
        vision ? `${this._t("vision_short")} ${vision}` : "",
      ].filter(Boolean);
      if (this._el.systemInfo) {
        this._el.systemInfo.hidden = !info.length;
        this._setHtml(this._el.systemInfo, `<span class="opens">${escapeHtml(info.join(" · "))}</span>${cueHtml("details", true)}`);
      }
      this._el.system.hidden = !markup && !info.length;
      const tiles = this._el.system.parentElement;
      tiles.className = `info balanced n${[...tiles.children].filter((tile) => !tile.hidden).length}`;
      this._setHtml(this._el.metrics, markup);
    }

    _updateCameras(status) {
      if (!this._el.cameras) return;
      const cameras = cameraEntities(this._hass, this._index);
      this._el.camerasSection.hidden = !cameras.length;
      const markup = cameras
        .map((camera) => {
          const problem = this._hass.states[camera.problem]?.state === "on";
          const fpsState = camera.fps ? this._hass.states[camera.fps] : undefined;
          const fps = usable(fpsState) ? `${this._format(Number(fpsState.state), 1)} fps` : "";
          const target = camera.image || camera.problem || camera.fps;
          const confirming = camera.calibrate && this._confirm === `camera:${camera.calibrate}`;
          const calibrate = camera.calibrate
            ? `<button class="action${confirming ? " confirm" : ""}" data-calibrate="${escapeHtml(camera.calibrate)}"` +
              ` data-focus="${escapeHtml(`calibrate:${camera.calibrate}`)}"${status === "offline" ? " disabled" : ""}>` +
              `${escapeHtml(this._t(confirming ? "confirm" : "calibrate"))}</button>`
            : "";
          return (
            `<div class="camera${problem ? " problem" : ""}">` +
            `<div class="camera-head"><button class="camera-name" data-entity="${escapeHtml(target || "")}"` +
            ` data-focus="${escapeHtml(`camera:${camera.number}`)}">` +
            `<span class="opens">${escapeHtml(`${this._t("camera")} ${camera.number}`)}</span>${cueHtml("details", true)}` +
            `</button><span class="dot" title="${escapeHtml(
              this._t(problem ? "camera_failure" : "camera_ok")
            )}"></span></div>` +
            `<div class="fps">${escapeHtml(problem ? this._t("camera_failure") : fps || this._t("camera_ok"))}</div>` +
            `${calibrate}</div>`
          );
        })
        .join("");
      this._el.cameras.className = `camera-grid balanced n${cameras.length}`;
      this._setHtml(this._el.cameras, markup);
    }

    _updateControls(status) {
      const controls = this._el.controls;
      if (!controls) return;
      // Beside every camera's own calibration, this one calibrates them all.
      const words = { calibrate: "calibrate_all", reset: "reset", restart: "restart" };
      for (const action of ["calibrate", "reset", "restart"]) {
        const button = controls.querySelector(`[data-action="${action}"]`);
        const confirming = this._confirm === action;
        button.textContent = this._t(confirming ? "confirm" : words[action]);
        button.classList.toggle("confirm", confirming);
        button.hidden = !this._ids[action];
        button.disabled = status === "offline";
      }
    }
  };
}
