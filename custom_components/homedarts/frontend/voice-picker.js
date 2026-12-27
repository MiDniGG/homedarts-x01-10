/*
 * The voice of the caller in the settings of the scoreboard card and of the automatic
 * dashboard: the browser's voice, the packs in the media folder, and a better one, which an
 * engine of Home Assistant records with a tap.
 *
 * Home Assistant builds the forms of the cards. A field without a selector is an element
 * called ha-form- and the type of the field, so this one takes its place in the form like
 * every other field: it gets hass, the value as `data`, `label` and `helper`, and tells a new
 * value with the event value-changed.
 */

import { callerSounds, voicePack, voicePackName } from "./caller.js";
import { callerAudio, callerVoice, loadSound, playCall, resumeCaller, silenceCaller, soundUrl, utter } from "./caller-voice.js";
import { profileNames } from "./players.js";
import { ELEVENLABS, sharedVoices } from "./shared-voices.js";
import { escapeHtml, fill, formatDateTime, formatNumber, formatPercent, formatter, language, TEXT, translate, voiceLanguage } from "./texts.js";
import { VoiceNames } from "./voice-names.js";

export const VOICE_FIELD_TYPE = "homedarts_voice";
export const VOICE_FIELD_ELEMENT = `ha-form-${VOICE_FIELD_TYPE}`;

// Said by an engine in the cloud before anybody chose it: no name of a player.
const NOBODY = "Alex";
// The engine of Home Assistant Cloud, whose voices sound like people.
const NATURAL = "tts.home_assistant_cloud";
// Where Home Assistant sets up its integration for it, which asks for the key.
const CONNECT = `/config/integrations/dashboard/add?domain=${ELEVENLABS}`;
// And where it says what is wrong with one that is there.
const REPAIR = `/config/integrations/integration/${ELEVENLABS}`;
// What a pack says whose voice its provider refuses, or has switched off, by the reason.
const REFUSALS = { gone: "voice_gone", denied: "voice_denied", over: "voice_over" };
const PIPER_DOCS = "https://www.home-assistant.io/integrations/piper/";

// How many characters whole sentences may use in an evening, where nobody says otherwise, and a
// number as somebody types it: also 7.000, 7,000 or 7 000.
const EVENING = 2000;
const NUMBER = /^\d{1,8}$/;
const plainNumber = (typed) => {
  const text = String(typed).trim();
  return /^\d{1,3}([.,\s]\d{3})+$/.test(text) ? text.replace(/\D/g, "") : text;
};

export const VOICE_CSS = `
  :host { display: block; color: var(--primary-text-color); font-size: 14px; }
  fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
  legend { padding: 0; font-size: 16px; }
  p { margin: 4px 0; color: var(--secondary-text-color); line-height: 1.4; }
  .voice, .engine { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 6px 0; }
  .does { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 12px; margin-inline-start: auto; }
  .voice + .voice, .engine + .engine { border-top: 1px solid var(--divider-color); }
  label { flex: 1 1 180px; display: flex; align-items: center; gap: 10px; min-height: 40px; cursor: pointer; overflow-wrap: anywhere; }
  label small { display: block; color: var(--secondary-text-color); font-size: 12px; }
  input { width: 20px; height: 20px; margin: 0; accent-color: var(--primary-color); flex: none; }
  .engine > div, .voice > p { flex: 1 1 100%; }
  .chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 6px 0; }
  .feeling { margin: 12px 0; }
  .feeling legend { font-size: 14px; font-weight: 600; }
  .feeling label { flex: 1 1 0; justify-content: center; min-width: 88px; padding: 0 10px; border-radius: 20px; border: 1px solid var(--divider-color); }
  .feeling .answers label { flex-basis: auto; padding: 8px 16px; }
  .feeling label:has(:checked) { border-color: var(--primary-color); }
  select { flex: 1 1 180px; min-width: 0; min-height: 40px; padding: 0 8px; border-radius: 8px; font: inherit;
    color: inherit; background: var(--card-background-color); border: 1px solid var(--divider-color); }
  button, a { box-sizing: border-box; min-height: 40px; padding: 8px 14px; border-radius: 20px; font: inherit; cursor: pointer;
    color: var(--primary-text-color); background: none; border: 1px solid var(--divider-color); text-decoration: none; }
  button.main { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
  button:disabled { opacity: 0.5; cursor: default; }
  button:focus-visible, a:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
  .engine > .wide { flex-basis: 100%; min-width: 0; }
  .limit input { flex: 0 0 110px; width: 110px; height: auto; min-height: 40px; box-sizing: border-box; padding: 0 10px; border-radius: 8px; font: inherit;
    color: inherit; background: var(--card-background-color); border: 1px solid var(--divider-color); }
  .text { flex-wrap: wrap; gap: 2px 10px; margin: 6px 0; }
  .text span { flex: 1 1 100%; }
  .text input { flex: 1 1 180px; min-width: 0; height: auto; min-height: 40px; box-sizing: border-box; padding: 0 10px; border-radius: 8px; font: inherit;
    color: inherit; background: var(--card-background-color); border: 1px solid var(--divider-color); }
  .add { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; }
  .add textarea { flex: 1 1 180px; box-sizing: border-box; padding: 8px 10px; border-radius: 8px; font: inherit; resize: vertical;
    color: inherit; background: var(--card-background-color); border: 1px solid var(--divider-color); }
  .name { display: flex; align-items: center; gap: 6px; padding: 4px 0; }
  .name span { flex: 1 1 0; min-width: 0; overflow-wrap: anywhere; }
  .name input { flex: 1 1 0; min-width: 0; width: auto; height: auto; min-height: 40px; box-sizing: border-box; padding: 0 10px; border-radius: 8px; font: inherit;
    color: inherit; background: var(--card-background-color); border: 1px solid var(--divider-color); }
  .name button { flex: none; padding: 8px 12px; }
  .names, .better { margin-top: 8px; }
  .names { margin-right: 12px; }
  .box { margin-top: 8px; padding: 10px 14px; border-radius: 12px; border: 1px solid var(--divider-color); }
  .box a { display: inline-block; margin: 4px 0 8px; }
  .box .chips a { margin: 0; }
  progress { width: 100%; height: 8px; accent-color: var(--primary-color); }
  .error { color: var(--error-color); }
`;

// How much feeling a pack has, see moods.py, and what a new one has.
const FEELINGS = ["sober", "lively", "party"];
const LIVELY = "lively";
// The limit to begin with for a pack that has none, in characters a month.
const SOME = 5000;
// How long a press, or a list that is open, holds the page as it is, in milliseconds.
const HELD = 20_000;

// What the engines have said on this page: nobody waits, or pays, twice for the same sample,
// however often or impatiently they tap.
const samples = new Map();

// An audio context for a sample, unlocked by the tap on it; the caller itself stays as it is.
export function sampleContext() {
  const Context = window.AudioContext || window.webkitAudioContext;
  callerAudio.context ??= Context ? new Context() : null;
  resumeCaller();
  return callerAudio.context;
}

export function voiceElements(Base) {
  class VoicePicker extends sharedVoices(Base) {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      // The packs once Home Assistant told them, the engines once somebody asked for them.
      this._packs = null;
      this._engines = null;
      // The packs that somebody has deleted, which can still come back, and the pack or the
      // folder of a deleted one that a question is about, with whatever uses it.
      this._deleted = [];
      this._checked = [];
      this._asks = null;
      this._used = null;
      this._recording = null;
      this._error = "";
      this._feeling = LIVELY;
      // The language of the caller, null for that of the page.
      this._language = null;
      this._people = new VoiceNames(this);
      // What somebody has filled in here for an engine that costs, by its engine: one limit holds
      // for all its voices. Then the engine whose questions are still open, the pack that shows its
      // limit, and whether it is recorded once that is kept.
      this._allowed = new Map();
      this._question = null;
      this._limitOf = null;
      this._recordsThen = false;
      // The engine whose sample is on its way, and whether ElevenLabs is there without an answer or
      // without a voice.
      this._speaking = null;
      this._elevenOff = false;
      this._elevenEmpty = false;
      // A tap that leaves a field changes the page between its press and its release, and what is
      // drawn anew by then never hears of the tap, or closes the list that it has just opened. So
      // nothing is drawn until it is over: until the release, or until something in the list is
      // chosen or it loses the focus. Nobody hears of every end, so it holds for a while only.
      this._pressed = null;
      this._late = false;
      this.shadowRoot.addEventListener("mousedown", ({ target }) => {
        this._press(HELD);
        if (!target.matches("select")) window.addEventListener("mouseup", () => this._press(0), { once: true });
      });
      this.shadowRoot.addEventListener("focusout", ({ target }) => {
        if (target.matches("select")) this._press(0);
      });
      this.shadowRoot.addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        this._release();
        this[button.dataset.do](button.dataset);
      });
      this.shadowRoot.addEventListener("change", (event) => {
        const { name, value, checked, type, dataset } = event.target;
        if (event.target.matches("select")) this._release();
        // Nothing else depends on such a field, and whoever leaves it is on the way to the next.
        if (dataset.fills) return;
        if (dataset.allow) {
          const given = type === "checkbox" ? checked : type === "radio" ? value === "yes" : value;
          this._allow(dataset.of, { [dataset.allow]: given });
        }
        if (name === "voice") this._choose(value);
        if (name === "feeling") this._feeling = value;
        if (name === "language") {
          this._language = value;
          this._loadEngines();
        }
        if (name === "spoken") this._people.spell(event.target.dataset.name, value);
        // The moods are those of the voice in the list, and the price that of the model. Whoever
        // leaves a field with the Tab key finds the next one in place, and gets there first.
        if (type === "text") setTimeout(() => this._draw());
        else this._draw();
      });
      // A number that somebody is still typing stays, whatever else comes meanwhile.
      this.shadowRoot.addEventListener("input", ({ target: { value, checked, type, dataset } }) => {
        if (["limit", "show"].includes(dataset.allow)) this._allow(dataset.of, { [dataset.allow]: value });
        if (dataset.fills) this._filled[dataset.fills] = type === "checkbox" ? checked : value;
      });
      this.shadowRoot.addEventListener("keydown", ({ key, target: { dataset } }) => {
        if (key === "Enter" && dataset.enter) this[dataset.enter]();
      });
    }

    set hass(hass) {
      const engines = this._engineIds(hass);
      const changed = this._opened && engines !== this._engineIds(this._hass);
      this._hass = hass;
      this._follow();
      // An engine that somebody has just set up in another tab.
      if (changed) this._loadEngines();
    }

    _press(time) {
      clearTimeout(this._pressed);
      this._pressed = setTimeout(() => this._release(), time);
    }

    _release() {
      clearTimeout(this._pressed);
      this._pressed = null;
      if (this._late) this._draw();
    }

    _engineIds(hass) {
      return Object.keys(hass.states)
        .filter((id) => id.startsWith("tts."))
        .join();
    }

    get data() {
      return this._data;
    }

    set data(value) {
      this._data = value;
      this._draw();
    }

    connectedCallback() {
      this._follow();
    }

    disconnectedCallback() {
      this._following?.then((stop) => stop());
      this._following = null;
      clearTimeout(this._pressed);
      this._pressed = null;
      // Settings that are gone choose nothing any more.
      clearTimeout(this._soon);
    }

    _t(key, values = {}) {
      return fill(translate(this._hass, key), values);
    }

    get _admin() {
      return this._hass.user?.is_admin === true;
    }

    // Whether somebody has deleted a pack, and none has taken its place.
    deleted(pack) {
      return this._deleted.some((one) => one.pack === pack) && !this._packs.some((one) => one.pack === pack);
    }

    // The packs, and how far a recording is, also one that somebody started before.
    _follow() {
      if (this._following || !this._hass || !this.isConnected) return;
      const told = ({ recording }) => this._heard(recording);
      this._following = this._hass.connection.subscribeMessage(told, { type: "homedarts/voice_recording" }).catch(() => () => {});
      this._loadPacks();
    }

    async _loadPacks() {
      const { packs, deleted = [], checked = [] } = await this._ask({ type: "homedarts/voice_packs" }, { packs: [] });
      // After an update, the page may be newer than Home Assistant until that has started anew.
      this._packs = packs.map((one) => ({ origin: {}, ...one }));
      this._deleted = deleted;
      this._checked = checked;
      this._draw();
    }

    // What Home Assistant answers, or with an error in its words the other answer.
    async _ask(message, otherwise) {
      try {
        return await this._hass.callWS(message);
      } catch (error) {
        this._error = error?.message ?? "";
        return otherwise;
      }
    }

    _heard(recording) {
      const before = this._recording;
      this._recording = recording;
      const bar = this.shadowRoot.querySelector("progress");
      if (recording?.state === "recording" && bar && recording.stopped === before?.stopped) {
        bar.max = recording.total || 1;
        bar.value = recording.done;
        this.shadowRoot.querySelector(".state").textContent = this._howFar(recording);
        return;
      }
      if (["failed", "paused"].includes(recording?.state)) {
        this._error = recording.error ?? this._t("voice_failed");
        // Without a single sound, the voice from before comes back.
        if (!recording.done && this._former && this._data === recording.pack) this._chooseSoon(this._former.voice);
      }
      if (before?.state === "recording") {
        this._former = null;
        this._loadPacks();
      }
      this._draw();
    }

    // What Home Assistant answered chooses a voice in a task of its own. The settings of an
    // automatic dashboard forget a value for good that comes while they are drawn anew (#1064):
    // the states that arrive together with the answer do just that.
    _chooseSoon(voice) {
      clearTimeout(this._soon);
      this._soon = setTimeout(() => {
        // One whose recording has failed already is none to choose.
        const { state, pack, done } = this._recording ?? {};
        if (!["failed", "paused"].includes(state) || pack !== voice || done) this._choose(voice);
      });
    }

    _choose(voice) {
      const value = voicePackName(voice) ?? undefined;
      this.data = value;
      this.dispatchEvent(new CustomEvent("value-changed", { bubbles: true, detail: { value } }));
    }

    // -- samples -----------------------------------------------------------------

    _browser() {
      silenceCaller();
      utter(this._t("voice_sample", { name: this._someone(true) }), voiceLanguage(this._hass));
    }

    // Two calls of a pack: a 180, and what a player of the pack requires.
    async _pack({ pack }) {
      const context = sampleContext();
      this._error = "";
      const voice = voicePack(await this._ask({ type: "homedarts/voice_pack", pack }, null));
      this._draw();
      if (!voice || !context) return;
      const has = (key) => voice.sounds.has(key);
      const name = profileNames(this._hass).find((player) => has(player.toLowerCase()));
      const calls = [
        { kind: "score", score: 180 },
        { kind: "require", name, remaining: 40, players: name ? 2 : 1 },
      ];
      const sounds = calls.map((call) => callerSounds(call, has, String)).filter(Boolean);
      silenceCaller();
      const options = { round: callerVoice.round, context, fetch: (url) => this._hass.fetchWithAuth(url), even: voice.recorded };
      for (const parts of sounds) {
        await playCall(parts.map(({ sound }) => ({ url: soundUrl(voice.sounds.get(sound)) })), "", options);
      }
    }

    // A name as the chosen voice says it, before and after somebody spells it for the voices.
    async _hear(name, spoken) {
      const text = spoken || name;
      const own = this._packs?.find(({ pack }) => pack === this._data);
      if (own?.recorded) {
        await this._speak({ pack: own.pack, say: [{ text, mood: "happy" }] }, "names");
        return;
      }
      silenceCaller();
      utter(text, voiceLanguage(this._hass));
    }

    // The words of a sample are in the language of the caller, whatever the page speaks.
    _said(key, values = {}) {
      return fill(TEXT[this._language ?? language(this._hass)][key], values);
    }

    // What an engine makes of a 180 and of what a player requires, with the feeling of the pack.
    // A real name goes only to one that speaks at home.
    async _engine({ index }) {
      const { at_home: atHome } = this._engines[index];
      const require = this._said("say_require", { name: this._someone(atHome), remaining: 40 });
      const say = [
        { text: this._said("voice_try_shout"), mood: "shout" },
        { text: require, mood: "calm" },
      ];
      await this._sample(index, { say, feeling: this._feeling });
    }

    // One mood of a voice, as it is.
    async _mood({ index, mood }) {
      await this._sample(index, { say: [{ text: this._said(`voice_try_${mood}`), mood }] });
    }

    async _sample(index, asked) {
      await this._speak({ voice: this._voiceAsked(index), ...asked }, Number(index));
    }

    // Plays what an engine makes of some words.
    async _speak(asked, where) {
      await this._play({ type: "homedarts/voice_sample", language: language(this._hass), ...asked }, where);
    }

    // Plays the sounds that Home Assistant answers with, and says `where` that they are on their way.
    async _play(message, where) {
      const context = sampleContext();
      this._error = "";
      const key = JSON.stringify(message);
      const turn = (this._turn = {});
      this._speaking = where;
      this._draw();
      try {
        if (!samples.has(key)) samples.set(key, this._hass.callWS(message));
        const { sounds, changed } = await samples.get(key);
        // A voice of somebody else that isn't the one any more that they have seen.
        if (changed) {
          samples.delete(key);
          if (this._turn !== turn) return;
          this._speaking = null;
          this._showAgain(changed);
          return;
        }
        const bytes = sounds.map(({ audio }) => Uint8Array.from(atob(audio), (char) => char.charCodeAt(0)).buffer);
        const options = { context, even: true };
        const parts = sounds.map((_, number) => ({ url: `${key} ${number}` }));
        options.fetch = async (url) => ({ ok: true, arrayBuffer: async () => bytes[url.slice(key.length + 1)].slice(0) });
        await Promise.all(parts.map(({ url }) => loadSound(url, options.fetch, context)));
        // Only the last tap is heard.
        if (this._turn !== turn) return;
        silenceCaller();
        playCall(parts, "", { ...options, round: callerVoice.round });
      } catch (error) {
        samples.delete(key);
        if (this._turn !== turn) return;
        this._error = [this._t("voice_sample_failed"), error.message].filter(Boolean).join(" ");
      }
      this._speaking = null;
      this._draw();
    }

    _someone(atHome) {
      return (atHome && profileNames(this._hass)[0]) || NOBODY;
    }

    // The part of the settings with a name, which may hold whatever a player or a folder is called.
    _field(name) {
      return [...this.shadowRoot.querySelectorAll("[data-focus]")].find((one) => one.dataset.focus === name);
    }

    // -- names -------------------------------------------------------------------

    async _names({ act, name }) {
      if (act === "toggle") await this._people.toggle();
      if (act === "add") await this._people.add(name);
      if (act === "drop") await this._people.drop(name);
      if (act === "listen") await this._hear(name, this._field(`spoken ${name}`).value.trim());
      if (act === "typed") {
        const field = this._field("typed");
        const text = field.value;
        field.value = "";
        await this._people.add(text);
      }
    }

    // -- recording ---------------------------------------------------------------

    async _open() {
      this._opened = !this._opened;
      this._draw();
      if (this._opened) await this._loadEngines();
    }

    async _loadEngines(spoken = this._asksFor()) {
      const answer = await this._ask({ type: "homedarts/voice_engines", language: spoken }, { engines: [] });
      this._engines = answer.engines;
      this._elevenOff = answer.elevenlabs_off === true;
      this._elevenEmpty = answer.elevenlabs_empty === true;
      this._draw();
    }

    // The language of the voices to choose from; the calls of darts come from England.
    _asksFor() {
      if (!this._language || this._language === language(this._hass)) return voiceLanguage(this._hass);
      return this._language === "en" ? "en-GB" : this._language;
    }

    _voiceOf(index) {
      const select = this.shadowRoot.querySelector(`select[data-index="${index}"]`);
      return this._engines[index].voices[select ? select.value : 0];
    }

    // The voice of a row as Home Assistant is asked for it.
    _voiceAsked(index) {
      const { language: spoken, voice } = this._voiceOf(index);
      const model = this._modelOf(index);
      return { engine: this._engines[index].engine, language: spoken, ...(voice ? { voice } : {}), ...(model ? { model: model.id } : {}) };
    }

    // The model of ElevenLabs that speaks, the best one until somebody chooses another.
    _modelOf(index) {
      const models = this._engines[index].account?.models ?? [];
      const select = this.shadowRoot.querySelector(`select[data-model="${index}"]`);
      return models[select ? select.value : 0];
    }

    // The recording of a voice that is there already, with the model that is chosen: another one
    // says everything anew.
    _recordedOf(index) {
      const { recorded } = this._voiceOf(index);
      return recorded?.model === (this._modelOf(index)?.id ?? null) ? recorded : null;
    }

    // What is still to be recorded with a voice counts, by what the account says that a character
    // costs with the model and the voice: all of it, or what its pack lacks.
    _count(index) {
      const { characters } = this._recordedOf(index) ?? this._engines[index];
      return Math.ceil(characters[this._feeling] * (this._modelOf(index)?.price ?? 1) * (this._voiceOf(index).rate ?? 1));
    }

    // A model or a voice, with its price where that is another than usual.
    _priced(name, price = 1) {
      return price === 1 ? name : this._t("voice_model_price", { model: name, percent: formatPercent(this._hass, 100 * price) });
    }

    // What of it still fits into the month, by the limit and by what the account has, null for all.
    _fits(count, { limit, spent }, account) {
      const room = Math.max(0, Math.min(limit - spent, account?.left ?? Infinity));
      return count > room ? room : null;
    }

    // What an engine may say: what somebody has filled in here, else what holds already, else what
    // a whole voice needs. Nothing answers for them whether it goes on by itself, until they have.
    _allows({ engine, limit, grows, names, show }, enough) {
      const said = this._allowed.get(engine) ?? {};
      const asked = plainNumber(said.limit ?? limit ?? enough);
      const valid = NUMBER.test(asked);
      // Whoever has a pack of it without new names doesn't get them without a word.
      const known = limit !== null || names || this._packs?.some(({ budget }) => budget?.engine === engine);
      return {
        limit: asked,
        valid,
        grows: said.grows ?? (limit === null ? null : grows),
        names: said.names ?? (known ? names : true),
        // Whole sentences, and how much of the limit they may use in one evening.
        shows: said.shows ?? show > 0,
        show: plainNumber(said.show ?? (show || Math.min(EVENING, valid ? Number(asked) : EVENING))),
      };
    }

    _allow(engine, said) {
      this._allowed.set(engine, { ...this._allowed.get(engine), ...said });
    }

    // What to send of it, or null while a question is open, which then says so.
    _allowance(budget, enough) {
      const { limit, valid, grows, names, shows, show } = this._allows(budget, enough);
      this._error = "";
      if (valid && grows !== null && (!shows || NUMBER.test(show))) {
        this._question = null;
        return { limit: Number(limit), grows, names, show: shows ? Number(show) : 0 };
      }
      // Nobody spends anything month after month without a word: the questions want an answer.
      this._question = budget.engine;
      this._draw();
      this.shadowRoot.querySelector(".open input").focus();
      return null;
    }

    // The new pack is chosen as soon as its recording starts: whoever saves the settings and
    // closes the page has it on the scoreboard once it is there.
    async _record({ index }) {
      const { budget, name: engine } = this._engines[index];
      const name = this._voiceOf(index).name ?? engine;
      const asked = { voice: { ...this._voiceAsked(index), name }, feeling: this._feeling };
      if (budget) {
        asked.budget = this._allowance(budget, this._enough(index));
        if (!asked.budget) return;
      }
      await this._start(asked);
    }

    // The limit to begin with: a whole voice, rounded up, and no more than the account has in a month.
    _enough(index) {
      const enough = Math.max(1, Math.ceil(this._count(index) / 1000)) * 1000;
      return Math.min(enough, this._engines[index].account?.limit ?? enough);
    }

    // A pack of an engine that may cost needs a limit first, also one of an automation.
    async _complete({ pack }) {
      const { budget } = this._packs.find((one) => one.pack === pack);
      if (budget && budget.limit === null) {
        this._limitOf = pack;
        this._recordsThen = true;
        this._draw();
        this.shadowRoot.querySelector(".limit input").focus();
        return;
      }
      await this._start({ pack });
    }

    async _stop() {
      await this._ask({ type: "homedarts/stop_recording" }, null);
      this._draw();
    }

    async _start(what) {
      this._error = "";
      const former = { voice: this._data };
      const answer = await this._ask({ type: "homedarts/record_voice", language: language(this._hass), ...what }, null);
      if (answer) {
        this._opened = false;
        this._allowed.clear();
        if (answer.pack !== this._data) {
          this._former = former;
          this._chooseSoon(answer.pack);
        }
      }
      this._draw();
    }

    // -- deleting ----------------------------------------------------------------

    // Whoever deletes a pack hears first what goes with it, and who is left without it.
    async _askDelete({ pack }) {
      if (this._asks === pack) {
        this._keep({ focus: `delete ${pack}` });
        return;
      }
      this._error = "";
      this._used = await this._ask({ type: "homedarts/voice_pack_use", pack }, { dashboards: [], boards: [], automations: [], records: [] });
      this._shares = null;
      this._askAbout(pack);
    }

    _askRemove({ folder }) {
      this._error = "";
      this._askAbout(this._asks === folder ? null : folder);
    }

    _askAbout(what) {
      this._asks = what;
      this._limitOf = null;
      this._draw();
    }

    _keep({ focus }) {
      this._askAbout(null);
      this._focusOn(focus);
    }

    async _delete({ pack }) {
      await this._change({ pack });
      const gone = this._deleted.find((one) => one.pack === pack);
      this._focusOn(gone ? `restore ${gone.folder}` : `delete ${pack}`);
    }

    async _restore({ folder, pack }) {
      await this._change({ deleted: folder, back: true });
      this._focusOn(`voice ${pack}`);
    }

    async _remove({ folder }) {
      await this._change({ deleted: folder });
      this._focusOn("voice ");
    }

    async _change(what) {
      this._error = "";
      this._askAbout(null);
      await this._ask({ type: "homedarts/delete_voice_pack", language: language(this._hass), ...what }, null);
      await this._loadPacks();
    }

    // What somebody has just tapped is gone: they go on where it went.
    _focusOn(name) {
      [...this.shadowRoot.querySelectorAll("[data-focus]")].find(({ dataset }) => dataset.focus === name)?.focus();
    }

    // -- the picture -------------------------------------------------------------

    _draw() {
      if (!this._hass || !this.isConnected) return;
      this._late = this._pressed !== null;
      if (this._late) return;
      const root = this.shadowRoot;
      const { dataset: { focus } = {}, selectionStart: from, selectionEnd: to } = root.activeElement ?? {};
      const kept = [...root.querySelectorAll("select, textarea"), ...[root.activeElement].filter((one) => one?.matches("[name=spoken]"))];
      const chosen = kept.map((field) => [field.dataset.focus, field.value]);
      const html = this._html();
      if (html === this._drawn) return;
      this._drawn = html;
      root.innerHTML = `<style>${VOICE_CSS}</style>${html}`;
      for (const [name, value] of chosen) {
        const field = this._field(name);
        if (field) field.value = value;
      }
      const active = this._field(focus);
      active?.focus();
      // Whoever is typing goes on where they were.
      if (typeof from === "number") active?.setSelectionRange(from, to);
    }

    _html() {
      const recording = this._recording?.state === "recording" ? this._recording : null;
      const { state, done: count } = this._recording ?? {};
      const kept = state === "failed" && count ? `<p>${escapeHtml(this._t("voice_kept", { count }))}</p>` : "";
      // Whatever is only over for this month is no error.
      const paused = state === "paused" && this._error === this._recording.error;
      const said = `<p ${paused ? 'role="status"' : 'class="error" role="alert"'}>${escapeHtml(this._error)}</p>${kept}`;
      const error = this._error ? said : "";
      return `<fieldset><legend>${escapeHtml(this.label ?? "")}</legend>
        <p>${escapeHtml(this.helper ?? "")}</p>
        ${this._voices(recording)}</fieldset>
        ${this._gone()}${error}${this._admin ? this._people.html() : ""} ${recording ? this._progress(recording) : this._better()} ${this._othersPart()}`;
    }

    _voices(recording) {
      const own = voicePackName(this._data);
      const packs = this._packs ?? [];
      const rows = [
        this._row("", this._t("voice_browser"), this._t("voice_browser_hint"), !own, "_browser"),
        ...packs.map((pack) => this._packRow(pack, own, recording)),
      ];
      // One that is not there yet, or no longer.
      if (own && this._packs && !packs.some(({ pack }) => pack === own)) {
        const gone = this._deleted.some(({ pack }) => pack === own) ? "voice_missing_deleted" : "voice_missing";
        rows.push(this._row(own, own, this._t(recording?.pack === own ? "voice_soon" : gone), true));
      }
      return rows.join("");
    }

    _packRow(one, own, recording) {
      const { pack, size, sounds, recorded, missing, budget, refused, voice_refused: silent, until, own: files, origin } = one;
      const words = [this._t(recorded ? "voice_recorded" : "voice_copied", { count: sounds })];
      const from = this._from(origin);
      if (from) words.push(from);
      // Of a voice that its provider refuses, nothing more comes, whatever is missing. One whose
      // last day is over may still say it, with a tap.
      const gone = silent && silent !== "over";
      if (budget && missing && !gone) {
        words.push(this._t("voice_lacks", this._numbers({ count: missing, characters: budget.missing })));
        const { account } = this._engines?.find(({ engine }) => engine === budget.engine) ?? {};
        const fits = budget.limit === null ? null : this._fits(budget.missing, budget, account);
        if (fits !== null) words.push(this._t("voice_lacks_later", this._numbers({ count: fits })));
      }
      if (budget?.grows && missing && !silent) words.push(this._t("voice_grows", this._numbers({ spent: budget.spent, limit: budget.limit })));
      if (files) words.push(this._t("voice_own", { count: files }));
      if (refused) words.push(this._t("voice_takes_refused"));
      // A link has no size: its pack is elsewhere, and nobody deletes it from here.
      if (size) words.push(this._t("voice_size", this._size(size)));
      const hint = words.join(". ");
      const note = silent ? this._t(REFUSALS[silent], { date: until && this._day(until) }) : this._untilHint(until);
      const complete =
        this._admin && (missing || gone) && !recording
          ? `<button type="button" data-do="_complete" data-pack="${escapeHtml(pack)}" data-focus="complete ${escapeHtml(pack)}">` +
            `${escapeHtml(this._t(gone ? "voice_again" : "voice_complete", { count: missing }))}</button>`
          : "";
      const limit =
        this._admin && budget
          ? `<button type="button" data-do="_limit" data-pack="${escapeHtml(pack)}" data-focus="limit of ${escapeHtml(pack)}" aria-expanded="${this._limitOf === pack}"
              aria-label="${escapeHtml(this._t("voice_budget_of", { name: pack }))}">${escapeHtml(this._t("voice_budget"))}</button>`
          : "";
      const shown = limit && this._limitOf === pack ? this._limitBox(pack, budget) : "";
      const goesOn = this._admin && origin.goes_on && !recording ? this._namesButton(one) : "";
      const goes = this._admin && size && recording?.pack !== pack;
      const offers = this._admin && (goes || this._offers(origin));
      const open = offers && this._more === pack;
      const more = offers
        ? this._button("_toggleMore", "voice_row_more", `more ${pack}`, { pack }, `aria-expanded="${open}" aria-label="${escapeHtml(this._t("voice_row_more_of", { name: pack }))}"`)
        : "";
      const names = goesOn && this._asks === `names/${pack}` ? this._namesBox(one) : "";
      const box = open ? this._moreBox(one, goes) + (goes && this._asks === pack ? this._deleteBox(one) : "") : "";
      return this._row(pack, pack, hint, pack === own, "_pack", limit + complete + goesOn + more, note) + shown + names + box;
    }

    // The last day of a voice that its provider switches off, the same day in every time zone.
    _day(until, month = "long") {
      const how = { day: "numeric", month, year: "numeric", timeZone: "UTC" };
      return formatter("date", language(this._hass), how).format(new Date(until));
    }

    _untilHint(until) {
      return until ? this._t("voice_until_hint", { date: this._day(until) }) : "";
    }

    _button(action, words, focus, data, more = "") {
      const kept = Object.entries(data).map(([key, value]) => `data-${key}="${escapeHtml(value)}"`);
      return `<button type="button" data-do="${action}" ${kept.join(" ")} data-focus="${escapeHtml(focus)}" ${more}>${escapeHtml(this._t(words))}</button>`;
    }

    _size(bytes) {
      const megabytes = bytes / 1e6;
      return { size: formatNumber(this._hass, Math.max(megabytes, 0.1), megabytes < 10 ? 1 : 0) };
    }

    _deleteBox({ pack, size, recorded, own, aside, origin, voice_refused: gone, until }) {
      const { dashboards, boards, again } = this._used;
      // Nothing records a voice again that its provider refuses.
      const records = gone ? [] : this._used.records;
      const automations = gone ? [...this._used.automations, ...this._used.records].sort() : this._used.automations;
      // What a voice costs is said in any case, as an automation may pay for it once more.
      const cost = again && !gone ? this._numbers({ characters: again }) : null;
      const anew = cost && !records.length ? this._t("voice_delete_again", cost) : "";
      const words = [
        // What somebody shares can be loaded once more.
        !recorded && origin.kind !== "shared" && this._t("voice_delete_copied"),
        own && this._t("voice_delete_own", { count: own }),
        aside && this._t("voice_delete_aside", { count: aside }),
        dashboards.length && this._t("voice_delete_dashboards", { names: dashboards.join(", ") }),
        boards.length && this._t("voice_delete_boards", { names: boards.join(", ") }),
        automations.length && this._t("voice_delete_automations", { names: automations.join(", ") }),
        records.length && this._t(cost ? "voice_delete_records_cost" : "voice_delete_records", { ...cost, names: records.join(", ") }),
        anew,
        gone && this._t("voice_delete_gone"),
        !gone && until && this._t("voice_delete_until", { date: this._day(until) }),
        this._t("voice_delete_back"),
      ];
      const ask = this._t("voice_delete_ask", { name: pack, ...this._size(size) });
      return this._sure(ask, words.filter(Boolean), this._button("_delete", "voice_delete", "delete now", { pack }, 'class="main"'), `delete ${pack}`);
    }

    // The packs that can still come back, for a month each.
    _gone() {
      if (!this._deleted.length) return "";
      const rows = this._deleted.map(({ pack, folder, size, until }) => {
        const asks = this._asks === folder;
        const hint = this._t("voice_deleted_until", { ...this._size(size), date: formatDateTime(this._hass, until) });
        const named = (key, more = "") => `aria-label="${escapeHtml(this._t(key, { name: pack }))}" ${more}`;
        const back = this._button("_restore", "voice_restore", `restore ${folder}`, { folder, pack }, named("voice_restore_of"));
        const away = this._button("_askRemove", "voice_remove", `remove ${folder}`, { folder }, named("voice_remove_of", `aria-expanded="${asks}"`));
        const now = this._button("_remove", "voice_remove", "remove now", { folder }, 'class="main"');
        const box = asks ? this._sure(this._t("voice_remove_ask", { name: pack }), [], now, `remove ${folder}`) : "";
        return `<div class="engine"><div><strong>${escapeHtml(pack)}</strong><p>${escapeHtml(hint)}</p></div>${back}${away}</div>${box}`;
      });
      return `<fieldset class="feeling"><legend>${escapeHtml(this._t("voice_deleted"))}</legend>${rows.join("")}</fieldset>`;
    }

    _sure(ask, words, yes, focus, no = "voice_delete_no") {
      const lines = words.map((line) => `<p>${escapeHtml(line)}</p>`).join("");
      return `<div class="box" role="group" aria-label="${escapeHtml(ask)}"><strong>${escapeHtml(ask)}</strong>${lines}
        <div class="chips">${yes}${this._button("_keep", no, "keep", { focus })}</div></div>`;
    }

    // What a pack may cost, for whoever changes their mind or has never been asked.
    _limitBox(pack, budget) {
      const first = this._recordsThen ? `<p role="status">${escapeHtml(this._t("voice_limit_first"))}</p>` : "";
      const keep = this._t(this._recordsThen ? "voice_budget_record" : "voice_budget_keep");
      return `<div class="box">${first}${this._questions(budget, SOME)}
        <button type="button" class="main" data-do="_keepLimit" data-pack="${escapeHtml(pack)}" data-focus="keep limit">${escapeHtml(keep)}</button></div>`;
    }

    _limit({ pack }) {
      this._limitOf = this._limitOf === pack ? null : pack;
      this._recordsThen = false;
      this._question = null;
      this._allowed.clear();
      this._draw();
    }

    async _keepLimit({ pack }) {
      const budget = this._allowance(this._packs.find((one) => one.pack === pack).budget, SOME);
      if (!budget) return;
      const message = { type: "homedarts/voice_budget", language: language(this._hass), pack, budget };
      const kept = (await this._ask(message, "refused")) !== "refused";
      const records = kept && this._recordsThen;
      if (kept) {
        this._limitOf = null;
        this._recordsThen = false;
        this._allowed.clear();
      }
      // The list of the engines has the limit as well.
      if (this._opened) this._loadEngines();
      await this._loadPacks();
      if (records) await this._start({ pack });
    }

    _row(value, name, hint, checked, sample = "", more = "", note = "") {
      const focus = escapeHtml(value);
      const listen = sample
        ? `<button type="button" data-do="${sample}" data-pack="${focus}" data-focus="listen ${focus}" ` +
          `aria-label="${escapeHtml(this._t("voice_listen_to", { name }))}">▶ ${escapeHtml(this._t("voice_listen"))}</button>`
        : "";
      return `<div class="voice"><label><input type="radio" name="voice" value="${focus}" data-focus="voice ${focus}"${checked ? " checked" : ""}>
        <span>${escapeHtml(name)}<small>${escapeHtml(hint)}</small></span></label><div class="does">${more}${listen}</div>${note ? `<p>${escapeHtml(note)}</p>` : ""}</div>`;
    }

    // Nothing is counted before the engine has said its first words.
    _howFar(recording) {
      return this._t(recording.done ? "voice_recording" : "voice_recording_soon", recording);
    }

    _progress(recording) {
      const { stopped } = recording;
      const stop = this._admin
        ? `<button type="button" data-do="_stop" data-focus="stop"${stopped ? " disabled" : ""}>${escapeHtml(this._t(stopped ? "voice_stopping" : "voice_stop"))}</button>`
        : "";
      return `<div class="box"><p class="state" id="state">${escapeHtml(this._howFar(recording))}</p>
        <progress max="${recording.total || 1}" value="${recording.done}" aria-labelledby="state"></progress>
        <p role="status">${escapeHtml(this._t("voice_recording_hint"))}</p>${stop}</div>`;
    }

    _better() {
      if (!this._admin) return `<p>${escapeHtml(this._t("voice_admin"))}</p>`;
      const button =
        `<button type="button" class="better${this._opened ? "" : " main"}" data-do="_open" data-focus="open" ` +
        `aria-expanded="${this._opened === true}">${escapeHtml(this._t("voice_better"))}</button>`;
      if (!this._opened || !this._engines) return button;
      const rows = this._engines.map((engine, index) => this._engineRow(engine, index)).join("");
      const hint = rows ? `<p>${escapeHtml(this._t("voice_better_hint"))}</p>${this._languages()}${this._feelings()}${rows}` : "";
      // Home Assistant starts with an engine that sounds like a robot, too.
      const connected = this._engines.some(({ platform }) => platform === ELEVENLABS);
      const natural = connected || this._engines.some(({ engine, at_home: atHome }) => atHome || engine === NATURAL);
      const ways = natural ? "" : this._ways(this._t(rows ? "voice_more" : "voice_none"));
      return `${button}<div class="box">${hint}${ways}${connected ? "" : this._connect()}</div>`;
    }

    // ElevenLabs stands here also before somebody has connected it, and while it doesn't answer,
    // as with a key that is no longer valid, or has no voice: connecting it once more would only
    // make a second one.
    _connect() {
      const wrong = (this._elevenOff && "voice_eleven_off") || (this._elevenEmpty && "voice_eleven_empty");
      const words = wrong ? [wrong] : ["voice_eleven", "voice_eleven_key"];
      return `<div class="engine"><div><strong>ElevenLabs</strong>${words.map((key) => `<p>${escapeHtml(this._t(key))}</p>`).join("")}</div>
        <a href="${wrong ? REPAIR : CONNECT}" target="_blank" rel="noreferrer">${escapeHtml(this._t(wrong ? "voice_eleven_look" : "voice_eleven_connect"))}</a></div>`;
    }

    _numbers(values) {
      return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, formatNumber(this._hass, value)]));
    }

    // Many a caller speaks English in every country.
    _languages() {
      const own = language(this._hass);
      const names = new Intl.DisplayNames([own], { type: "language" });
      const options = Object.keys(TEXT).map(
        (code) => `<option value="${code}"${code === (this._language ?? own) ? " selected" : ""}>${escapeHtml(names.of(code))}</option>`,
      );
      return `<label>${escapeHtml(this._t("voice_language"))}<select name="language" data-focus="language">${options.join("")}</select></label>`;
    }

    // How much feeling the pack gets.
    _feelings() {
      const choices = FEELINGS.map(
        (feeling) => `<label><input type="radio" name="feeling" value="${feeling}" data-focus="feeling ${feeling}"${feeling === this._feeling ? " checked" : ""}>
          ${escapeHtml(this._t(`voice_feeling_${feeling}`))}</label>`,
      );
      return `<fieldset class="feeling"><legend>${escapeHtml(this._t("voice_feeling"))}</legend>
        <div class="chips">${choices.join("")}</div><p>${escapeHtml(this._t("voice_feeling_hint"))}</p></fieldset>`;
    }

    // Said before anything is spent: what the pack counts, that it may cost money, what the account
    // has left and whether it goes on after that, and what somebody allows in a month.
    _costs({ budget, account }, index) {
      if (!budget) return "";
      const count = this._count(index);
      const whole = this._recordedOf(index) ? "voice_costs_rest" : "voice_costs";
      const words = [this._t(count ? whole : "voice_costs_nothing", this._numbers({ count })), this._t("voice_may_cost")];
      const { limit, valid } = this._allows(budget, this._enough(index));
      const fits = valid ? this._fits(count, { ...budget, limit: Number(limit) }, account) : null;
      if (fits !== null) words.splice(1, 0, this._t("voice_costs_later", this._numbers({ count: fits })));
      if (account?.left === null) words.push(this._t("voice_left_unknown"));
      else if (account) {
        words.push(this._t("voice_left", this._numbers({ left: account.left, limit: account.limit })));
        if (account.resets) words.push(this._t("voice_left_until", { date: formatDateTime(this._hass, account.resets * 1000) }));
        if (account.extends) words.push(this._t("voice_extends"));
      }
      words.push(this._t("voice_sample_costs"));
      return `<div><p>${escapeHtml(words.join(" "))}</p>${this._questions(budget, this._enough(index))}</div>`;
    }

    // The limit of a month for a whole engine, what it has said of it, the question whether missing
    // calls come by themselves, which nothing here answers for anybody, and new names.
    _questions(budget, enough) {
      const { engine } = budget;
      const { limit, valid, grows, names, shows, show } = this._allows(budget, enough);
      const field = (allow, type, html, more = "") =>
        `<input type="${type}" data-of="${escapeHtml(engine)}" data-allow="${allow}" data-focus="${escapeHtml(`${allow} ${more} ${engine}`)}" ${html}>`;
      const answer = (yes) => {
        const html = `name="grows ${escapeHtml(engine)}" value="${yes ? "yes" : "no"}"${grows === yes ? " checked" : ""}`;
        return `<label>${field("grows", "radio", html, yes)}${escapeHtml(this._t(yes ? "voice_grow_yes" : "voice_grow_no"))}</label>`;
      };
      const asks = this._question === engine;
      const wrong = (key) => `<p class="error" role="alert">${escapeHtml(this._t(key))}</p>`;
      const number = (allow, label, value, open) =>
        `<label class="limit${open ? " open" : ""}"><span>${escapeHtml(this._t(label))}</span>${field(
          allow,
          "text",
          `inputmode="numeric" autocomplete="off" value="${escapeHtml(value)}"${open ? ' aria-invalid="true"' : ""}`,
        )}</label>${open ? wrong("voice_limit_number") : ""}`;
      const noNumber = asks && !valid;
      const noAnswer = asks && valid && grows === null;
      const hints = [this._t("voice_limit_hint")];
      if (budget.spent) hints.push(this._t("voice_counted", this._numbers({ spent: budget.spent })));
      return `${number("limit", "voice_limit", limit, noNumber)}<p>${escapeHtml(hints.join(" "))}</p>
        <fieldset class="feeling${noAnswer ? " open" : ""}"><legend>${escapeHtml(this._t("voice_grow_ask", this._numbers({ limit: valid ? Number(limit) : 0 })))}</legend>
          <div class="chips answers">${answer(true)}${answer(false)}</div>${noAnswer ? wrong("voice_grow_first") : ""}</fieldset>
        <label>${field("names", "checkbox", names ? "checked" : "")}${escapeHtml(this._t("voice_new_names"))}</label>
        <label>${field("shows", "checkbox", shows ? "checked" : "")}${escapeHtml(this._t("voice_show"))}</label>
        ${shows ? number("show", "voice_show_limit", show, asks && !NUMBER.test(show)) : ""}`;
    }

    // The models of ElevenLabs, where the account has several.
    _models({ account }, index) {
      const models = account?.models ?? [];
      if (models.length < 2) return "";
      const options = models.map(({ name, price }, number) => `<option value="${number}">${escapeHtml(this._priced(name, price))}</option>`).join("");
      return `<label class="wide">${escapeHtml(this._t("voice_model"))}<select data-model="${index}" data-focus="model ${index}">${options}</select></label>`;
    }

    _engineRow(engine, index) {
      const { name, at_home: atHome, voices, more } = engine;
      const called = (voice) => this._priced(voice.name ? `${voice.name} (${voice.language})` : voice.language, voice.rate);
      // Whatever every voice has is worth no word beside each.
      const some = voices.some(({ moods }) => !moods.length);
      const kind = ({ announcer, moods }) => (announcer ? "voice_announcer" : some && moods.length ? "voice_with_moods" : null);
      // One that goes is no longer praised for anything.
      const listed = (voice) => {
        if (voice.until) return this._t("voice_until", { voice: called(voice), date: this._day(voice.until, "numeric") });
        return kind(voice) ? this._t(kind(voice), { voice: called(voice) }) : called(voice);
      };
      const options = voices.map((voice, number) => `<option value="${number}">${escapeHtml(listed(voice))}</option>`).join("");
      // A single voice needs no list to choose from.
      const several = voices.length > 1;
      const title = several ? name : `${name}, ${called(voices[0])}`;
      const label = escapeHtml(this._t("voice_of", { name }));
      const list = `<select data-index="${index}" data-focus="select ${index}" aria-label="${label}">${options}</select>`;
      const missing = more ? `<p>${escapeHtml(this._t("voice_more_moods", { voice: more }))}</p>` : "";
      const leaves = this._untilHint(this._voiceOf(index).until);
      return `<div class="engine"><div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(this._t(atHome ? "voice_at_home" : "voice_in_cloud"))}</p>${missing}</div>
        ${several ? list : ""}
        ${leaves ? `<div><p>${escapeHtml(leaves)}</p></div>` : ""}
        ${this._models(engine, index)}
        ${this._moods(this._voiceOf(index).moods, index)}
        ${this._costs(engine, index)}
        ${this._speaking === index ? `<div><p role="status">${escapeHtml(this._t("voice_speaking"))}</p></div>` : ""}
        <button type="button" data-do="_engine" data-index="${index}" data-focus="sample ${index}"
          aria-label="${escapeHtml(this._t("voice_listen_to", { name }))}">▶ ${escapeHtml(this._t("voice_listen"))}</button>
        <button type="button" class="main" data-do="_record" data-index="${index}" data-focus="record ${index}">${escapeHtml(this._t("voice_record"))}</button></div>`;
    }

    // The moods of a voice, each to hear with a tap.
    _moods(moods, index) {
      if (!moods.length) return `<div><p>${escapeHtml(this._t("voice_no_moods"))}</p></div>`;
      const chips = moods.map(
        (mood) =>
          `<button type="button" data-do="_mood" data-index="${index}" data-mood="${mood}" data-focus="mood ${index} ${mood}">` +
          `▶ ${escapeHtml(this._t(`voice_mood_${mood}`))}</button>`,
      );
      return `<div><p>${escapeHtml(this._t("voice_moods"))}</p><div class="chips">${chips.join("")}</div></div>`;
    }

    // The two ways to a voice that sounds like a person, each with the page that begins it.
    _ways(hint) {
      const { components } = this._hass.config;
      const apps = components.includes("hassio") && components.includes("my");
      const piper = apps ? "/_my_redirect/supervisor_addon?addon=core_piper" : PIPER_DOCS;
      const cloud = components.includes("cloud") ? "/config/cloud" : "https://www.nabucasa.com/";
      const way = (words, open, href) =>
        `<p>${escapeHtml(words)}</p><a href="${href}" target="_blank" rel="noreferrer">${escapeHtml(open)}</a>`;
      return `<p>${escapeHtml(hint)}</p>
        ${way(this._t("voice_way_piper"), this._t("voice_open_piper"), piper)}
        ${way(this._t("voice_way_cloud"), this._t("voice_open_cloud"), cloud)}`;
    }
  }

  return { [VOICE_FIELD_ELEMENT]: VoicePicker };
}
