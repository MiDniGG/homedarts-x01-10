/*
 * The speakers of Home Assistant that the caller speaks from, in the settings of the scoreboard
 * card and of the automatic dashboard: which of them, what comes from there, how loud and when not,
 * and a test that measures how late a speaker is. The board keeps all of it, for each of its
 * screens, so no value of the form changes with it. See voice-picker.js for how such an element
 * gets into a form.
 */

import { voicePackName } from "./caller.js";
import { Hand } from "./hand.js";
import { FAST, USUAL } from "./speaker.js";
import { escapeHtml, fill, language, translate, voiceLanguage } from "./texts.js";
import { VOICE_CSS } from "./voice-picker.js";

export const SPEAKER_FIELD_TYPE = "homedarts_speaker";
export const SPEAKER_FIELD_ELEMENT = `ha-form-${SPEAKER_FIELD_TYPE}`;

const NIGHT = ["22:00", "08:00"];
const VOLUMES = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
// How far apart two taps may be from the beeps, and how long nobody has to tap at all, in
// milliseconds: the slowest speaker is heard after ten seconds.
const OFF_BEAT = 350;
const NO_TAP = 16_000;
const SLOWEST = 10_000;
// A tap isn't more exact than that.
const STEP = 50;

const SPEAKER_CSS = `
  fieldset:disabled { opacity: 0.6; }
  .part { padding: 10px 0; border-top: 1px solid var(--divider-color); }
  h4 { margin: 0 0 4px; font-size: 14px; font-weight: 500; }
  .row { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; }
  .row label { flex: 0 1 auto; }
  input[type="time"] { width: auto; height: 40px; box-sizing: border-box; padding: 0 8px; border-radius: 8px; font: inherit;
    color: inherit; background: var(--card-background-color); border: 1px solid var(--divider-color); }
  .box .beat { width: 100%; min-height: 96px; border-radius: 16px; font-size: 24px; touch-action: manipulation; }
`;

// The boards of the home, each with its name.
function boardsAtHome(hass) {
  const games = Object.values(hass.entities).filter(
    ({ platform, translation_key: key }) => platform === "homedarts" && key === "practice_game"
  );
  return games.map(({ device_id: id }) => ({ id, name: hass.devices?.[id]?.name_by_user || hass.devices?.[id]?.name || id }));
}

// How late a speaker is by the taps along with its beeps, null where they don't fit. The first
// tap comes as a surprise, so it only counts for the beat.
export function delayOf(taps, beeps) {
  const late = taps.map((tap, index) => tap - beeps[index]);
  const [least, median, most] = late.slice(1).sort((one, other) => one - other);
  if (most - least > OFF_BEAT || Math.abs(late[0] - median) > OFF_BEAT * 2) return null;
  return Math.min(SLOWEST, Math.max(0, Math.round(median / STEP) * STEP));
}

export function speakerElements(Base) {
  class SpeakerPicker extends Base {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      // The board that somebody chose here, what Home Assistant told of it, and what it was asked.
      this._board = null;
      this._told = null;
      this._asked = null;
      this._error = "";
      // The speaker that beeps now, with the taps so far, and what the last test told.
      this._beat = null;
      this._result = "";
      // An answer that comes during the next tap waits for it.
      this._hand = new Hand();
      this._hand.watch(this.shadowRoot);
      this.shadowRoot.addEventListener("click", ({ target }) => {
        const { test, forget } = target.closest("button")?.dataset ?? {};
        if (test) this._test(test);
        if (forget) this._keep({ delays: { [forget]: null } });
      });
      // A tap counts as it comes down.
      this.shadowRoot.addEventListener("pointerdown", (event) => event.target.closest(".beat") && this._tap());
      this.shadowRoot.addEventListener("keydown", (event) => {
        if (!event.target.closest(".beat") || event.repeat || ![" ", "Enter"].includes(event.key)) return;
        event.preventDefault();
        this._tap();
      });
      this.shadowRoot.addEventListener("change", ({ target }) => this._changed(target));
    }

    set hass(hass) {
      const first = !this._hass;
      this._hass = hass;
      if (first) this._load();
    }

    // What else the form knows: the board and the voice of the card, where it has them.
    set context(context) {
      this._context = context;
      this._load();
    }

    connectedCallback() {
      this._load();
    }

    disconnectedCallback() {
      this._ends();
    }

    _t(key, values = {}) {
      return fill(translate(this._hass, key), values);
    }

    get _device() {
      return this._board ?? this._context?.device ?? boardsAtHome(this._hass)[0]?.id ?? null;
    }

    get _spoken() {
      return { language: voiceLanguage(this._hass) };
    }

    _load() {
      if (!this._hass || !this.isConnected) return;
      const device = this._device;
      if (!device || this._asked === device) {
        this._draw();
        return;
      }
      this._asked = device;
      this._told = null;
      this._ask({ type: "homedarts/speaker_settings", ...this._spoken });
    }

    // Asks Home Assistant, and shows its answer, or its error in its own words.
    async _ask(message) {
      try {
        this._told = await this._hass.callWS({ ...message, device_id: this._device });
        this._error = "";
      } catch (error) {
        this._error = error?.message ?? "";
      }
      this._draw();
    }

    _keep(change) {
      return this._ask({ type: "homedarts/set_speaker", ...this._spoken, ...change });
    }

    _changed({ name, value, checked }) {
      if (name === "board") {
        this._board = value;
        this._load();
      }
      const { speakers, quiet } = this._told?.settings ?? {};
      if (name === "speaker") this._keep({ speakers: checked ? [...speakers, value] : speakers.filter((one) => one !== value) });
      if (name === "everything") this._keep({ everything: value === "yes" });
      if (name === "volume") this._keep({ volume: value ? Number(value) : null });
      if (name === "engine") this._keep({ engine: value || null });
      if (name === "quiet") this._keep({ quiet: checked ? NIGHT : null });
      // A field that somebody has just emptied is none yet.
      if (name === "from" && value) this._keep({ quiet: [value, quiet[1]] });
      if (name === "to" && value) this._keep({ quiet: [quiet[0], value] });
    }

    // -- the test ----------------------------------------------------------------

    async _test(entity) {
      this._ends();
      const beat = { entity, began: null, beeps: [], taps: [] };
      this._beat = beat;
      this._result = "";
      this._draw();
      const answer = await this._hass
        .callWS({ type: "homedarts/speaker_test", device_id: this._device, entity_id: entity })
        .catch(() => null);
      if (this._beat !== beat) return;
      if (!answer?.played) {
        this._over("speaker_silent");
        return;
      }
      Object.assign(beat, { began: Date.now(), beeps: answer.beeps });
      beat.timer = setTimeout(() => this._over("speaker_tap_again"), NO_TAP);
    }

    _tap() {
      const { began, beeps, taps, entity } = this._beat;
      if (began === null) return;
      taps.push(Date.now() - began);
      this.shadowRoot.querySelector(".taps").textContent = "●".repeat(taps.length) + "○".repeat(beeps.length - taps.length);
      if (taps.length < beeps.length) return;
      const delay = delayOf(taps, beeps);
      if (delay === null) {
        this._over("speaker_tap_again");
        return;
      }
      this._over("speaker_tapped", { seconds: this._seconds(delay) });
      this._keep({ delays: { [entity]: delay } });
    }

    _over(key, values = {}) {
      const { name } = this._told.players.find((one) => one.entity_id === this._beat.entity);
      this._result = this._t(key, { name, ...values });
      this._ends();
      this._draw();
    }

    _ends() {
      clearTimeout(this._beat?.timer);
      this._beat = null;
    }

    _seconds(milliseconds) {
      return new Intl.NumberFormat(language(this._hass), { maximumFractionDigits: 1 }).format(milliseconds / 1000);
    }

    // -- what it looks like ------------------------------------------------------

    _draw = () => {
      if (this._hand.waits(this._draw)) return;
      const root = this.shadowRoot;
      const boards = boardsAtHome(this._hass);
      const chosen = this._device;
      const t = (key, values) => escapeHtml(this._t(key, values));
      const choice =
        boards.length > 1 && !this._context?.device
          ? `<select name="board" data-key="board" aria-label="${t("speaker_board")}">${boards.map(({ id, name }) => this._item(id, name, id === chosen)).join("")}</select>`
          : "";
      const error = this._error ? `<p class="error" role="alert">${escapeHtml(this._error)}</p>` : "";
      const focused = root.activeElement?.dataset.key;
      const admin = this._hass.user?.is_admin === true;
      root.innerHTML =
        `<style>${VOICE_CSS}${SPEAKER_CSS}</style><fieldset${admin ? "" : " disabled"}><legend>${t("caller_speaker")}</legend>` +
        `<p>${t(chosen ? "caller_speaker_helper" : "speaker_no_board")}</p>${admin ? "" : `<p>${t("speaker_admin")}</p>`}` +
        `${choice}${this._told ? this._settingsHtml(this._told, t) : ""}${error}</fieldset>`;
      [...root.querySelectorAll("[data-key]")].find(({ dataset }) => dataset.key === focused)?.focus();
      if (this._beat) root.querySelector(".beat").focus();
    };

    _item(value, name, chosen) {
      return `<option value="${escapeHtml(value)}"${chosen ? " selected" : ""}>${escapeHtml(name)}</option>`;
    }

    _option(type, name, value, checked, label, hint = "") {
      return (
        `<label><input type="${type}" name="${name}" value="${escapeHtml(value)}" data-key="${escapeHtml(`${name} ${value}`)}"${checked ? " checked" : ""}>` +
        `<span>${escapeHtml(label)}${hint ? `<small>${escapeHtml(hint)}</small>` : ""}</span></label>`
      );
    }

    _delay({ entity_id: id, expected }) {
      return this._told.settings.delays[id] ?? expected;
    }

    _settingsHtml({ settings, players, engines, twice }, t) {
      const { speakers } = settings;
      const rows = players.map((player) => this._row(player, settings)).join("");
      const list = rows || `<p>${t("speaker_none")}</p>`;
      const result = this._result ? `<p role="status">${escapeHtml(this._result)}</p>` : "";
      if (!speakers.length) return list + result;
      const part = (title, inside) => `<div class="part" role="group" aria-label="${title}"><h4>${title}</h4>${inside}</div>`;
      // What is heard together goes by the slowest of them.
      const delay = Math.max(...players.filter((player) => speakers.includes(player.entity_id)).map((player) => this._delay(player)));
      const speed = ["speaker_fast", "speaker_usual", "speaker_slow"][[FAST, USUAL, Infinity].findIndex((most) => delay <= most)];
      const what =
        this._option("radio", "everything", "yes", settings.everything, this._t("speaker_everything"), this._t("speaker_everything_hint")) +
        this._option("radio", "everything", "no", !settings.everything, this._t("speaker_calls"));
      const { volume, engine, quiet } = settings;
      const louds = [...new Set([...VOLUMES, volume ?? 100])].sort((one, other) => one - other);
      const volumes = this._item("", this._t("speaker_volume_same"), volume === null) + louds.map((one) => this._item(one, `${one} %`, one === volume)).join("");
      // Some take no volume for a call, and what is chosen for the others would do nothing there.
      const [loud, own] = [true, false].map((can) => players.filter((one) => speakers.includes(one.entity_id) && one.here && one.louder === can).map(({ name }) => name));
      const alone = own.length ? `<p>${t("speaker_volume_own", { names: own.join(", ") })}</p>` : "";
      const louder = loud.length || !own.length ? `<select name="volume" data-key="volume" aria-label="${t("speaker_volume")}">${volumes}</select>` : "";
      // One that is chosen and gone stays, so that somebody sees why it says nothing.
      const known = engine && !engines.some((one) => one.engine === engine) ? [...engines, { engine, name: engine }] : engines;
      const named = ({ name, costs }) => (costs ? this._t("speaker_engine_costs", { name }) : name);
      const voices = this._item("", this._t("speaker_engine_none"), !engine) + known.map((one) => this._item(one.engine, named(one), one.engine === engine)).join("");
      const limit = known.find((one) => one.engine === engine)?.limit;
      const costs = Number.isInteger(limit) ? `<p>${t("speaker_engine_limit", { limit: new Intl.NumberFormat(language(this._hass)).format(limit) })}</p>` : "";
      const mute = !engine && !voicePackName(this._context?.pack) ? `<p class="error">${t("speaker_no_voice")}</p>` : "";
      const clock = (name, value, label) => `<input type="time" name="${name}" data-key="${name}" value="${value}" aria-label="${label}">`;
      const [from, to] = quiet ?? [];
      const hours = quiet
        ? `<div class="row">${clock("from", from, t("speaker_from"))}<span aria-hidden="true">–</span>${clock("to", to, t("speaker_to"))}</div>`
        : "";
      return (
        (twice.length ? `<p class="box error">${t("speaker_twice", { names: twice.join(", ") })}</p>` : "") +
        `${list}${result}<p>${t(speed)}</p>` +
        part(t("speaker_what"), what) +
        part(t("speaker_volume"), louder + alone) +
        part(t("speaker_engine"), `<select name="engine" data-key="engine" aria-label="${t("speaker_engine")}">${voices}</select>${costs}${mute}`) +
        part(t("speaker_quiet"), this._option("checkbox", "quiet", "on", quiet !== null, this._t("speaker_quiet_on")) + hours)
      );
    }

    _row(player, { speakers, delays }) {
      const { entity_id: id, name, here } = player;
      const t = (key, values) => escapeHtml(this._t(key, values));
      const measured = id in delays;
      const seconds = this._seconds(this._delay(player));
      const hint = here ? this._t(measured ? "speaker_measured" : "speaker_expected", { seconds }) : this._t("speaker_away");
      const forget = measured ? `<button type="button" data-forget="${escapeHtml(id)}" data-key="${escapeHtml(`forget ${id}`)}" aria-label="${t("speaker_forget", { name })}">↺</button>` : "";
      const test = here ? `<button type="button" data-test="${escapeHtml(id)}" data-key="${escapeHtml(`test ${id}`)}" aria-label="${t("speaker_test_of", { name })}">${t("speaker_test")}</button>` : "";
      const beat =
        this._beat?.entity === id
          ? `<div class="box"><p>${t("speaker_tap_hint", { name })}</p><button type="button" class="beat main">${t("speaker_tap")}<br><span class="taps" aria-hidden="true">○○○○</span></button></div>`
          : "";
      return `<div class="voice">${this._option("checkbox", "speaker", id, speakers.includes(id), name, hint)}${forget}${test}</div>${beat}`;
    }
  }

  return { [SPEAKER_FIELD_ELEMENT]: SpeakerPicker };
}
