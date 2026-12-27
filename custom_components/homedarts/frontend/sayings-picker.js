/*
 * What the caller has to say besides the numbers, in the settings of the scoreboard card and of
 * the automatic dashboard: how often, how cheeky, who is left out of it, and every saying with a
 * switch and a sample. The board keeps all of it, for each of its screens, so no value of the form
 * changes with it. See voice-picker.js for how such an element gets into a form.
 */

import { callerAudio, callerVoice, playCall, silenceCaller, soundUrl, utter } from "./caller-voice.js";
import { voicePack, voicePackName } from "./caller.js";
import { entityIndex } from "./entities.js";
import { Hand } from "./hand.js";
import { profileNames } from "./players.js";
import { sayingSounds, sayingWords, TONES } from "./sayings.js";
import { escapeHtml, fill, language, translate, voiceLanguage } from "./texts.js";
import { sampleContext, VOICE_CSS } from "./voice-picker.js";

export const SAYINGS_FIELD_TYPE = "homedarts_sayings";
export const SAYINGS_FIELD_ELEMENT = `ha-form-${SAYINGS_FIELD_TYPE}`;

export const SAYINGS_OFTEN = ["off", "sometimes", "often", "always"];
export const SAYINGS_CHEEK = ["nice", "cheeky", "unfiltered"];
// Said in a sample where nobody has a profile, or only one.
const [SOMEBODY, SOMEBODY_ELSE] = ["Alex", "Sam"];

const SAYINGS_CSS = `
  .part { padding: 8px 0; }
  .part + .part { border-top: 1px solid var(--divider-color); }
  h4 { margin: 0 0 4px; font-size: 14px; font-weight: 500; }
  .row { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; }
  .row label { flex: 0 1 auto; }
  summary { min-height: 40px; line-height: 40px; cursor: pointer; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; gap: 12px; border-top: 1px solid var(--divider-color); }
  li label, .level label { flex: 1; }
  .level { display: flex; align-items: center; gap: 12px; }
  li .off { text-decoration: line-through; opacity: 0.7; }
  h5 { margin: 14px 0 4px; font-size: 13px; font-weight: 500; }
`;

// The boards of the home, each with its name.
function boardsOf(hass) {
  const games = Object.values(hass.entities).filter(
    ({ platform, translation_key: key }) => platform === "homedarts" && key === "practice_game"
  );
  return games.map(({ device_id: id }) => ({ id, name: hass.devices?.[id]?.name_by_user || hass.devices?.[id]?.name || id }));
}

export function sayingsElements(Base) {
  class SayingsPicker extends Base {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      // The board that somebody chose here, what Home Assistant told of it, and the question before
      // the caller swears.
      this._board = null;
      this._told = null;
      this._asked = null;
      // Whether children played along when it told that.
      this._under = false;
      this._sure = false;
      this._error = "";
      // Whether the voice of the card has no sayings.
      this._mute = false;
      // An answer that comes during the next tap waits for it.
      this._hand = new Hand();
      this._hand.watch(this.shadowRoot);
      this.shadowRoot.addEventListener("click", (event) => {
        const { sample, level, sure } = event.target.closest("button")?.dataset ?? {};
        if (sample) this._sample(sample);
        if (level) this._sample(this._oneOf(level));
        if (sure === "yes") this._keep({ cheek: "unfiltered" });
        if (sure) this._sure = false;
        if (sure) this._draw();
      });
      this.shadowRoot.addEventListener("change", ({ target }) => this._changed(target));
    }

    set hass(hass) {
      const first = !this._hass;
      this._hass = hass;
      if (first || this._nice !== this._under) this._load();
    }

    // What else the form knows: the board and the voice of the card, where it has them.
    set context(context) {
      this._context = context;
      this._load();
    }

    connectedCallback() {
      this._load();
    }

    _t(key, values = {}) {
      return fill(translate(this._hass, key), values);
    }

    get _device() {
      return this._board ?? this._context?.device ?? boardsOf(this._hass)[0]?.id ?? null;
    }

    // Whether children play along: by the lock below, or by the mood of the evening.
    get _nice() {
      const [practice] = entityIndex(this._hass, this._device)["sensor.practice_remaining"] ?? [];
      const { mood, sayings } = this._hass.states[practice]?.attributes.household ?? {};
      return mood === "children" || sayings?.children === true;
    }

    async _load() {
      if (!this._hass || !this.isConnected) return;
      const [device, lang] = [this._device, language(this._hass)];
      const asked = [device, voicePackName(this._context?.pack)].join();
      const nice = this._nice;
      const same = this._asked === asked;
      // What nobody may hear any more goes at once, before the board has told the others.
      if (!device || same) this._draw();
      if (!device || (same && nice === this._under)) return;
      this._asked = asked;
      this._under = nice;
      if (!same) this._told = null;
      if (!same) this._mute = await this._lacks();
      await this._ask({ type: "homedarts/sayings", device_id: device, language: lang }, (told) => (this._told = told));
    }

    async _pack() {
      const pack = voicePackName(this._context?.pack);
      return pack ? voicePack(await this._hass.callWS({ type: "homedarts/voice_pack", pack }).catch(() => null)) : null;
    }

    // Whether the card speaks with a pack that has recorded none of them: nobody hears them then.
    async _lacks() {
      const voice = await this._pack();
      return voice !== null && ![...voice.sounds.keys()].some((sound) => sound.startsWith("say_"));
    }

    // Asks Home Assistant, and shows its answer, or its error in its own words.
    async _ask(message, take) {
      try {
        take(await this._hass.callWS(message));
        this._error = "";
      } catch (error) {
        this._error = error?.message ?? "";
      }
      this._draw();
    }

    // With another lock, the board tells others: it says so in its states, see `hass` above.
    _keep(change) {
      return this._ask({ type: "homedarts/set_sayings", device_id: this._device, ...change }, (settings) => (this._told.settings = settings));
    }

    _changed({ name, value, checked }) {
      if (name === "board") {
        this._board = value;
        this._load();
      }
      if (name === "often") this._keep({ often: value });
      if (name === "children") this._keep({ children: checked });
      if (name === "spared") this._keep({ spared: { [value]: checked } });
      if (name === "saying") this._keep({ banned: { [value]: !checked } });
      if (name !== "cheek") return;
      // Nobody hears swearing by a slip of the finger.
      this._sure = value === "unfiltered";
      if (this._sure) this._draw();
      else this._keep({ cheek: value });
    }

    // Another one with each tap, of those that somebody may hear.
    _oneOf(level) {
      const { settings, sayings } = this._told;
      const some = sayings.filter(({ id, cheek }) => cheek === level && !settings.banned.includes(id));
      return some[Math.floor(Math.random() * some.length)].id;
    }

    // The area of the board, whose name is recorded as well, or one that is made up.
    _room() {
      const { areas, devices } = this._hass;
      return areas?.[devices?.[this._device]?.area_id]?.name ?? this._t("sayings_room");
    }

    // One of them in the voice of the card, or in that of the browser.
    async _sample(id) {
      const hass = this._hass;
      const saying = this._told.sayings.find((one) => one.id === id);
      // Two who play here, or two who are made up.
      const [name = SOMEBODY, other = SOMEBODY_ELSE] = profileNames(hass);
      const who = { name, other, room: this._room() };
      const context = voicePackName(this._context?.pack) && sampleContext();
      silenceCaller();
      const round = callerVoice.round;
      const voice = context && (await this._pack());
      if (round !== callerVoice.round) return;
      const sounds = voice ? sayingSounds(saying, who) : [];
      if (sounds.length && sounds.every((sound) => voice.sounds.has(sound))) {
        const plan = sounds.map((sound) => ({ url: soundUrl(voice.sounds.get(sound)) }));
        await playCall(plan, "", { round, context: callerAudio.context, fetch: (url) => hass.fetchWithAuth(url), even: voice.recorded });
        return;
      }
      const { volume, ...tone } = TONES[saying.mood];
      utter(sayingWords(saying, who), voiceLanguage(hass), volume, tone);
    }

    // -- what it looks like ------------------------------------------------------

    _draw = () => {
      if (this._hand.waits(this._draw)) return;
      const boards = boardsOf(this._hass);
      const chosen = this._device;
      const choice =
        boards.length > 1 && !this._context?.device
          ? `<div class="part"><h4>${escapeHtml(this._t("sayings_board"))}</h4><select name="board" aria-label="${escapeHtml(this._t("sayings_board"))}">${boards
              .map(({ id, name }) => `<option value="${escapeHtml(id)}"${id === chosen ? " selected" : ""}>${escapeHtml(name)}</option>`)
              .join("")}</select></div>`
          : "";
      const error = this._error ? `<p class="error" role="alert">${escapeHtml(this._error)}</p>` : "";
      const open = this.shadowRoot.querySelector("details")?.open;
      const focused = this.shadowRoot.activeElement?.dataset?.key;
      this.shadowRoot.innerHTML =
        `<style>${VOICE_CSS}${SAYINGS_CSS}</style><fieldset><legend>${escapeHtml(this._t("caller_sayings"))}</legend>` +
        `<p>${escapeHtml(this._t(chosen ? "caller_sayings_helper" : "sayings_no_board"))}</p>${choice}${this._told ? this._settingsHtml(this._told) : ""}${error}</fieldset>`;
      const details = this.shadowRoot.querySelector("details");
      if (details && open) details.open = true;
      const again = [...this.shadowRoot.querySelectorAll("[data-key]")].find(({ dataset }) => dataset.key === focused);
      again?.focus();
    };

    _option(type, name, value, checked, label, { hint = "", disabled = false } = {}) {
      return (
        `<label><input type="${type}" name="${name}" value="${escapeHtml(value)}" data-key="${escapeHtml(`${name} ${value}`)}"${checked ? " checked" : ""}${disabled ? " disabled" : ""}>` +
        `<span>${label}${hint ? `<small>${escapeHtml(hint)}</small>` : ""}</span></label>`
      );
    }

    // Swearing is neither written nor played where nobody may hear it.
    _levels(cheek, nice) {
      return SAYINGS_CHEEK.slice(0, nice ? 1 : SAYINGS_CHEEK.indexOf(cheek) + 1);
    }

    _settingsHtml({ settings, sayings, nice: told, more: left = 0 }) {
      const { often, cheek, children, spared } = settings;
      const nice = children || told || this._nice;
      const t = (key, values) => escapeHtml(this._t(key, values));
      const part = (title, inside) => `<div class="part" role="group" aria-label="${title}"><h4>${title}</h4>${inside}</div>`;
      const oftenHtml = SAYINGS_OFTEN.map((value) => this._option("radio", "often", value, value === often, t(`sayings_${value}`))).join("");
      const chosen = this._sure ? "unfiltered" : cheek;
      const level = nice ? "nice" : chosen;
      const cheekHtml = SAYINGS_CHEEK.map((value) => {
        const [hint, words] = [this._t(`sayings_${value}_hint`), t(`sayings_${value}`)];
        const option = this._option("radio", "cheek", value, value === level, words, { hint, disabled: nice && value !== "nice" });
        // Nobody hears swearing before the question about it was answered.
        const heard = nice ? value === "nice" : value !== "unfiltered" || cheek === value;
        const some = heard && sayings.some((saying) => saying.cheek === value && !settings.banned.includes(saying.id));
        const sample = some
          ? `<button type="button" data-level="${value}" data-key="level ${value}" aria-label="${t("sayings_listen", { words: this._t(`sayings_${value}`) })}">▶</button>`
          : "";
        return `<div class="level">${option}${sample}</div>`;
      }).join("");
      const sure = this._sure && !nice
        ? `<div class="box" role="alert"><p>${t("sayings_sure")}</p><div class="row"><button type="button" data-sure="yes" data-key="yes" class="main">${t("sayings_sure_yes")}</button>` +
          `<button type="button" data-sure="no" data-key="no">${t("sayings_sure_no")}</button></div></div>`
        : "";
      const childrenHtml = this._option("checkbox", "children", "on", children, t("sayings_children"), { hint: this._t("sayings_children_hint") });
      const tonight = nice && !children ? `<p>${t("sayings_tonight")}</p>` : "";
      const players = [...new Set([...profileNames(this._hass), ...spared])];
      const sparedHtml = players.map((name) => this._option("checkbox", "spared", name, spared.includes(name), escapeHtml(name))).join("");
      const levels = this._levels(cheek, nice);
      const listed = sayings.filter((saying) => levels.includes(saying.cheek));
      const names = SAYINGS_CHEEK.slice(levels.length).map((value) => this._t(`sayings_${value}`));
      const more = names.length ? `<p>${t("sayings_more", { count: left + sayings.length - listed.length, levels: names.join(", ") })}</p>` : "";
      return (
        (this._mute ? `<p class="box">${t("sayings_mute")}</p>` : "") +
        part(t("sayings_often_title"), `<div class="row">${oftenHtml}</div>`) +
        part(t("sayings_cheek_title"), cheekHtml + tonight + sure + childrenHtml) +
        (players.length ? part(t("sayings_spared"), `<div class="row">${sparedHtml}</div>`) : "") +
        `<details class="part"><summary>${t("sayings_all", { count: listed.length })}</summary>${this._listHtml(settings, listed)}${more}</details>`
      );
    }

    // Those that somebody may hear, by their moments.
    _listHtml({ banned }, sayings) {
      const moments = [...new Set(sayings.map(({ moment }) => moment))];
      const row = ({ id, say, cheek }) => {
        const [off, spoken] = [banned.includes(id), sayingWords({ say }, { name: SOMEBODY, other: SOMEBODY_ELSE, room: this._room() })];
        const words = escapeHtml(spoken);
        const hint = cheek === "nice" ? "" : this._t(`sayings_${cheek}`);
        return (
          `<li>${this._option("checkbox", "saying", id, !off, off ? `<span class="off">${words}</span>` : words, { hint })}` +
          `<button type="button" data-sample="${escapeHtml(id)}" data-key="${escapeHtml(`sample ${id}`)}" aria-label="${escapeHtml(this._t("sayings_listen", { words: spoken }))}">▶</button></li>`
        );
      };
      return moments
        .map((moment) => `<h5>${escapeHtml(this._t(`saying_${moment}`))}</h5><ul>${sayings.filter((one) => one.moment === moment).map(row).join("")}</ul>`)
        .join("");
    }
  }

  return { [SAYINGS_FIELD_ELEMENT]: SayingsPicker };
}
