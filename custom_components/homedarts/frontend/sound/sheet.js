/*
 * "Sound & show", the page that opens on the scoreboard: a dialog of its own shadow root over the
 * card, beside which the game goes on. It keeps nothing: what it shows is what the card goes by,
 * and each tap goes to the board or into this browser at once (moods.js).
 */

import { SHEET_CSS } from "./css.js";
import { DEMO } from "./demo.js";
import { PAGE_OPTIONS, SOUND_PAGES } from "./pages.js";
import { speedOf, watchFrames } from "./speed.js";
import { spotIn, standsIn } from "./spot.js";

const LOWEST = 10;
// So long a look shows itself, and a surprise, in milliseconds.
const TRY = 10000;
const SURPRISE = 5000;
// A tap on the volume is heard once nobody taps any more.
const HEARD = 500;
const FIELDS = { voice: "ha-form-homedarts_voice", sayings: "ha-form-homedarts_sayings", speakers: "ha-form-homedarts_speaker" };
const NOTHING = { mood: null, options: {}, everybody: true };

const all = (names, value) => Object.fromEntries(names.map((name) => [name, value]));
const runKey = ({ id, version }) => `homedarts-look-${id}-${version}`;

// A voice of Piper is called de_DE-thorsten_emotional-medium: here its person is enough.
function spokenBy(pack) {
  const person = /^[a-z]{2,3}_[A-Z]{2}-(\w+)-(?:x_low|low|medium|high)$/.exec(pack)?.[1].replace(/_/g, " ");
  return person ? person.charAt(0).toUpperCase() + person.slice(1) : pack;
}

export class SoundSheet {
  constructor(card, tools) {
    Object.assign(this, { card, tools, page: "home", everywhere: true, sure: false, error: "", registry: null, fields: {}, missed: {}, asked: null, rows: [], focused: "", spot: null, top: 0, pending: {}, waiting: 0, told: "" });
    this.host = document.createElement("div");
    this.host.className = "sound-host";
    const root = this.host.attachShadow({ mode: "open" });
    root.innerHTML =
      `<style>${tools.styles(SHEET_CSS)}</style><dialog aria-labelledby="sound-title"><div class="bar"></div><div class="page"></div><div class="own"></div></dialog>` +
      `<div class="shield" data-do="back" hidden><button type="button" class="trying"></button></div>`;
    this.dialog = root.querySelector("dialog");
    this.dialog.addEventListener("scroll", () => (this.top = this.dialog.scrollTop));
    // Before the listeners of this page: a tap that is over keeps nothing waiting.
    card._hand.watch(root);
    root.addEventListener("click", (event) => this.tapped(event));
    root.addEventListener("change", ({ target }) => this.changed(target));
    root.addEventListener("input", ({ target }) => this.slides(target));
    root.addEventListener("value-changed", (event) => this.filled(event));
    root.addEventListener("focusin", (event) => this.holds(event));
    // A picture that doesn't load: the event doesn't bubble.
    root.addEventListener("error", ({ target }) => this.unseen(target), true);
    // Escape closes this alone, and the page of it that is open first.
    this.dialog.addEventListener("cancel", (event) => {
      if (this.page === "home") return;
      event.preventDefault();
      this.open("home");
    });
    this.dialog.addEventListener("close", () => !this.away && this.end());
    window.addEventListener("homedarts-sound", this.draw);
    if (tools.wears(card._config)) this.seek();
    this.stand();
  }

  // What it knows ------------------------------------------------------------------------------

  t(key, values = {}) {
    return this.html(this.tools.fill(this.tools.translate(this.card._hass, key), values));
  }

  html(words) {
    return this.tools.escapeHtml(words);
  }

  average(value) {
    return this.card._format(value, 1);
  }

  percent(value) {
    return this.card._percent(value);
  }

  get household() {
    return this.card._household ?? NOTHING;
  }

  get admin() {
    return this.card._admin();
  }

  // Whether this user may change what holds for good.
  get may() {
    return this.admin || this.household.everybody;
  }

  get here() {
    return this.tools.screenChoices(this.card._deviceId);
  }

  // Whether children play along and this user can't end that.
  get bound() {
    return this.household.mood === "children" && !this.admin;
  }

  // Whether something was chosen here that this user can take back.
  get chosen() {
    const { mood, options } = this.household;
    return Object.keys(this.here).length > 0 || (this.may && ((mood !== null && !this.bound) || Object.keys(options).length > 0));
  }

  // Here, or from the speakers of the board.
  get speaks() {
    const { _caller: caller, _config: config } = this.card;
    return Boolean(config.caller) && caller.speaks;
  }

  // A voice is wanted, and this device has none.
  get mute() {
    const { _caller: caller, _config: config } = this.card;
    return Boolean(config.caller) && this.tools.callerAudio.unlocked && caller.dumb && !caller.told.on;
  }

  // The speakers that the caller of this board speaks from now, for every screen.
  get aloud() {
    const { on, names } = this.card._caller.told;
    return this.speaks && on ? names.join(", ") : "";
  }

  // Whether a game is on, also behind the example of one.
  get plays() {
    const { gameState, gameView } = this.tools;
    return gameState(gameView((name) => this.card._real(name))) === "running";
  }

  // Whether this scoreboard shows surprises now, so that it can show one.
  get samples() {
    return this.card._showtime.samples;
  }

  // What somebody hears now: whose voice, how it teases and how often, also through the mood.
  playing() {
    const { mood, sayings: { often = "off", cheek = "nice", children } = {} } = this.household;
    // The voice of a browser is none that a speaker has.
    const voice = this.aloud && !this.recorded ? [] : [this.voiceName()];
    if (mood === "calm" || often === "off" || this.card._config.call_sayings === false) return [...voice, this.t("sound_calls")].join(" · ");
    const kind = children || mood === "children" ? "nice" : cheek;
    return [...voice, this.t(`sayings_${kind}`), this.t(`sayings_${mood === "party" ? "always" : often}`)].join(" · ");
  }

  get volume() {
    return Math.round(this.card._caller.voiceVolume * 100);
  }

  // What holds for good: on every screen, or on this one.
  lasting(everywhere = this.page !== "home" && this.everywhere) {
    const { card, tools, pending } = this;
    const told = tools.layered(card._dashboard, { options: this.household.options });
    return tools.showConfig({ ...tools.defaults, ...tools.layered(told, { options: pending }, everywhere ? {} : this.here) });
  }

  // The recorded voice that somebody chose, none once Home Assistant has it no more, such as after
  // it was deleted: the voice of the browser speaks then. A caller that is off hasn't asked for it,
  // but whoever deletes it here has the page of the voices.
  get recorded() {
    const { pack, gone } = this.card._caller;
    const chosen = this.tools.voicePackName(this.lasting().caller_voice);
    return (gone && chosen === pack) || this.fields.voice?.deleted(chosen) ? null : chosen;
  }

  voiceName() {
    const pack = this.recorded;
    return pack ? this.html(spokenBy(pack)) : this.t("voice_browser");
  }

  // Which speakers were chosen for the board. A card without a caller and a show doesn't ask for them.
  speakersWords() {
    const { speaker, told } = this.card._caller;
    if (!speaker) return "";
    if (!told.chosen) return this.t("sound_speakers_none");
    const names = told.names.join(", ");
    return told.muted ? this.t("sound_speakers_off", { names }) : this.html(names);
  }

  sayingsWords() {
    const { often, cheek, children } = this.household.sayings ?? {};
    if (!often || often === "off" || this.lasting().call_sayings === false) return this.t("sayings_off");
    return `${this.t(`sayings_${children ? "nice" : cheek}`)} · ${this.t(`sayings_${often}`)}`;
  }

  callsWords(names) {
    const config = this.lasting();
    const wanted = names.filter((name) => config[name]);
    if (!wanted.length) return this.t("moments_off");
    return wanted.length === names.length ? this.t("sound_calls_all") : this.t("sound_calls_some", { count: wanted.length, all: names.length });
  }

  momentsWords() {
    const words = this.t(`moments_${this.lasting().moments}`);
    return this.lasting().moments === "off" ? words : `${this.t("moments")}: ${words}`;
  }

  lookName() {
    const { skin = "standard" } = this.lasting();
    return this.html(this.looks().find(({ id }) => id === skin)?.name ?? skin);
  }

  get moreLooks() {
    return this.tools.documentation(["skins.html", "de/skins.html"]);
  }

  // Every look that this page has, with what it says of itself.
  looks() {
    const t = (key) => this.tools.translate(this.card._hass, key);
    const standard = { id: "standard", version: "", name: t("look_standard"), about: t("sound_standard") };
    return [standard, ...[...(this.registry?.known.values() ?? [])].map((skin) => this.lookOf(skin))];
  }

  // A skin is the work of somebody else: whatever is wrong with it costs its own tile alone.
  lookOf(skin) {
    const { card, registry, tools } = this;
    const { id, version, trouble } = skin;
    const why = (reason, name) => tools.fill(tools.translate(card._hass, `look_${reason}`), { name });
    try {
      const said = registry.saysOf(skin, tools.language(card._hass));
      return { id, version, ...said, trouble: trouble && why(trouble, said.name) };
    } catch {
      return { id, version, name: id, trouble: why("failed", id) };
    }
  }

  // What the look that holds for good lets somebody set.
  settings() {
    const { card, registry, tools } = this;
    const { skin: id, [`skin_${id}`]: stored } = this.lasting();
    const skin = registry?.known.get(id);
    if (!skin || skin.trouble) return [];
    return registry.rowsOf(skin, stored, (value) => tools.cssColor(value, null), tools.language(card._hass));
  }

  // A number with as many digits behind the point as its steps have.
  number(value, { step, unit }) {
    const digits = (String(step).split(".")[1] ?? "").length;
    return `${this.card._format(Number(value), Math.min(digits, 4))}${unit && `\u00a0${unit}`}`;
  }

  // A color as the field of a browser takes it, #ff0000; the names of a theme are none for it. What
  // a browser reads in a way of its own, such as oklch(), it mixes with itself: that is in red, green
  // and blue, from 0 to 1, or beyond that for a color that this field doesn't have.
  hex(color) {
    if (/^#[\da-f]{6}$/i.test(color)) return color;
    const read = (value, kind) => kind.exec(this.tools.readColor(this.card, value))?.slice(1).map(Number);
    const parts =
      read(color, /^rgba?\((\d+), (\d+), (\d+)/) ??
      read(`color-mix(in srgb, ${color}, ${color})`, /^color\(srgb ([^ ]+) ([^ ]+) ([^ )]+)/)?.map((part) => Math.round(255 * Math.min(1, Math.max(0, part || 0)))) ??
      [0, 0, 0];
    return `#${parts.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
  }

  // How a look ran here when somebody tried it.
  runs(id) {
    const look = this.looks().find((one) => one.id === id);
    const run = this.tools.keptHere(runKey(look));
    return ["good", "fair", "poor"].includes(run) ? run : null;
  }

  async seek() {
    this.asked ??= this.tools.loadLooks();
    const { registry } = await this.asked;
    // Somebody has closed the page meanwhile.
    if (!this.host.isConnected) return;
    this.registry = registry;
    // A skin that comes anew, as while its author works on it, has other settings.
    registry.watchers.add(this.draw);
    this.draw();
  }

  // Showing it ---------------------------------------------------------------------------------

  // On the card, which has been built or was built anew.
  stand() {
    const { top, focused, spot } = this;
    // A dialog that left the page is no longer modal, and still says that it is open.
    this.dialog.removeAttribute("open");
    this.card.shadowRoot.append(this.host);
    if (this.away) this.lie();
    else {
      // This moves the keyboard to the first button of the page: it goes back to where it was.
      this.dialog.showModal();
      if (focused) Object.assign(this, { focused, spot });
      else if (spot?.isConnected) spot.focus({ preventScroll: true });
    }
    this.draw();
    this.dialog.scrollTop = top;
  }

  // Where the keyboard is, for a page that is drawn anew: at a key of it, or inside of a field.
  holds(event) {
    if (this.away) return;
    Object.assign(this, { focused: event.target.dataset.key ?? "", spot: event.composedPath()[0] });
  }

  // What the page goes by: another choice, another user, and what the speakers do.
  get news() {
    const { admin, household, speaks } = this;
    const { gone, told: { chosen, names, muted, on } } = this.card._caller;
    return JSON.stringify([admin, household, speaks, gone, chosen, names, muted, on]);
  }

  // The card has news, or the speakers of the board: only some of it changes this page.
  follow() {
    // A game that starts is no example to look at.
    if (this.card._tries?.states && this.plays) this.do_back();
    for (const field of Object.values(this.fields)) field.hass = this.card._hass;
    if (this.drawn !== this.news) this.draw();
  }

  draw = () => {
    // Somebody has a hand on what is here. What they choose wins over what came meanwhile.
    if (this.card._hand.waits(this.draw)) return;
    const { title, draw, wide } = SOUND_PAGES[this.page];
    // The speakers of the home are for administrators, whatever everybody may change.
    if (this.page !== "home" && !(this.page === "speakers" ? this.admin : this.may)) {
      this.open("home");
      return;
    }
    const root = this.host.shadowRoot;
    const { household, spot } = this;
    const told = JSON.stringify(household);
    // The board has told what was chosen, or what somebody chose since.
    if (!this.waiting && told !== this.told) this.pending = {};
    Object.assign(this, { told, drawn: this.news });
    this.rows = this.page === "look" ? this.settings() : [];
    this.dialog.classList.toggle("wide", Boolean(wide));
    const back = this.page === "home" ? "" : `<button type="button" class="round back" data-do="open" data-value="home" data-key="back" aria-label="${this.t("sound_back")}">‹</button>`;
    root.querySelector(".bar").innerHTML =
      `${back}<h2 id="sound-title">${this.t(title)}</h2>` +
      `<button type="button" class="round" data-do="close" data-key="close" aria-label="${this.t("sound_close")}">✕</button>`;
    // No mood changes the speakers.
    const mood = household.mood && !["home", "speakers"].includes(this.page) ? `<p class="note">${this.t("sound_mood_first", { mood: this.tools.translate(this.card._hass, `sound_${household.mood}`) })}</p>` : "";
    const error = this.error ? `<p class="error" role="alert">${this.html(this.error)}</p>` : "";
    root.querySelector(".page").innerHTML = error + mood + draw(this);
    const field = this.field();
    const own = root.querySelector(".own");
    // One that is there stays, with whatever somebody does in it right now.
    if (own.firstElementChild !== field) {
      own.textContent = "";
      if (field) own.append(field);
    }
    if (field && root.activeElement === field) return;
    if (!this.focused) return;
    // What was tapped can be gone, as the button that takes everything back: then the first one.
    const keys = [...root.querySelectorAll("[data-key]")];
    const key = keys.find(({ dataset }) => dataset.key === this.focused) ?? keys[0];
    key.focus({ preventScroll: true });
    // Whoever types goes on where they were.
    if (key.type === "text" && spot?.dataset.key === this.focused) key.setSelectionRange(spot.selectionStart, spot.selectionEnd);
  };

  // The voice and the sayings have their fields already, those of the editors.
  field() {
    if (!FIELDS[this.page]) return null;
    const field = (this.fields[this.page] ??= document.createElement(FIELDS[this.page]));
    const { caller_voice: pack } = this.lasting();
    if (this.page === "voice") field.data = pack;
    field.context = { device: this.card._deviceId, pack };
    field.hass = this.card._hass;
    return field;
  }

  open(page) {
    this.card._hand.ends();
    const names = page === "look" ? ["skin", `skin_${this.lasting(false).skin}`] : (PAGE_OPTIONS[page] ?? []);
    const own = names.some((name) => name in this.here);
    const focused = page === "home" ? `open ${this.page}` : "back";
    Object.assign(this, { page, everywhere: !own, sure: false, error: "", focused });
    if (page === "look") this.seek();
    this.draw();
    this.dialog.scrollTop = 0;
  }

  // Taps ---------------------------------------------------------------------------------------

  tapped({ target }) {
    // A tap beside the page closes it.
    if (target === this.dialog) {
      this.close();
      return;
    }
    const button = target.closest("[data-do]");
    if (!button) return;
    const { do: what, value, key = "" } = button.dataset;
    // The way back from a sample has none: the button that began it has the keyboard again.
    if (key) this.focused = key;
    if (what !== "reset") this.sure = false;
    this[`do_${what}`](value);
  }

  do_close() {
    this.close();
  }

  do_open(page) {
    this.open(page);
  }

  do_back() {
    this.back?.();
  }

  do_where(value) {
    this.everywhere = value === "true";
    this.draw();
  }

  // The caller of this screen, also on a dashboard that has none.
  do_caller() {
    const { card, tools } = this;
    const { unlocked } = tools.callerAudio;
    const { caller } = card._config;
    if (!caller) tools.chooseHere(card._deviceId, { caller: true });
    // The tap itself has to unlock the sound, so nothing waits before it. With a film it may
    // have its sound already.
    if (unlocked && !caller) card._caller.greet();
    else card._caller.toggle();
    this.draw();
  }

  do_volume(step) {
    const volume = Math.min(this.tools.loudest, Math.max(LOWEST, this.volume + Number(step)));
    this.tools.chooseHere(this.card._deviceId, { caller_volume: volume });
    clearTimeout(this.hearing);
    // It is that of this screen, and the speakers have their own.
    if (this.speaks && !this.aloud) this.hearing = setTimeout(() => this.card._caller.greet(), HEARD);
    this.draw();
  }

  do_mood(mood) {
    this.keep({ mood });
  }

  // The board first: where it takes nothing back, this screen keeps its own choices too.
  async do_reset() {
    if (!this.sure) {
      this.sure = true;
      this.draw();
      return;
    }
    this.sure = false;
    const { mood, options } = this.household;
    const ends = mood && !this.bound;
    const asks = this.may && (ends || Object.keys(options).length > 0);
    if (asks && !(await this.keep({ ...(ends ? { mood: "usual" } : {}), options: all(Object.keys(options), null) }))) return;
    this.tools.chooseHere(this.card._deviceId, all(Object.keys(this.here), undefined));
    this.draw();
  }

  // Fields ------------------------------------------------------------------------------------

  changed({ name, type, value, checked, dataset }) {
    this.focused = dataset.key;
    if (name === "everybody") this.keep({ everybody: checked });
    else if (dataset.setting) this.set(dataset.setting, type === "checkbox" ? checked : value);
    else if (PAGE_OPTIONS[this.page]?.includes(name)) this.choose(name, type === "checkbox" ? checked : value);
  }

  // The field of the voice tells its value as in a form.
  filled(event) {
    event.stopPropagation();
    if (this.page === "voice") this.choose("caller_voice", event.detail.value || "browser");
  }

  // A setting of the look as the page shows it, which is a number or one of its values where the field
  // has a text.
  set(id, said) {
    const row = this.rows.find((one) => one.id === id);
    const value = { number: () => Number(said), select: () => row.options[said].value }[row.type]?.() ?? said;
    this.choose(`skin_${this.lasting().skin}`, { [id]: value });
  }

  // The number beside a slider goes with the finger, before anything is chosen.
  slides({ type, value, dataset, previousElementSibling: words }) {
    if (type !== "range") return;
    const row = this.rows.find(({ id }) => id === dataset.setting);
    words.querySelector("output").textContent = this.number(value, row);
  }

  choose(name, value) {
    const { card, tools } = this;
    if (!this.everywhere) {
      tools.chooseHere(card._deviceId, { [name]: value });
      this.draw();
      return;
    }
    // What this screen had of its own would hide it here.
    const back = typeof value === "object" ? all(Object.keys(value), undefined) : undefined;
    if (name in this.here) tools.chooseHere(card._deviceId, { [name]: back });
    this.keep({ options: { [name]: value } });
  }

  // The board keeps it for every screen; the answer comes with the states of Home Assistant. Until then
  // the page shows what was chosen, so that the next step of a slider begins there. Says whether the
  // board took it.
  async keep(change) {
    const { card, tools } = this;
    this.pending = tools.layered(this.pending, null, change.options);
    this.waiting += 1;
    let answer = null;
    try {
      answer = await card._hass.callWS({ type: "homedarts/set_household", device_id: card._deviceId, ...change });
      this.error = "";
    } catch {
      this.error = tools.translate(card._hass, "sound_failed");
    }
    this.waiting -= 1;
    // The states may have come before the answer. What the board refused doesn't hold.
    if (!this.waiting && (this.error || JSON.stringify(answer) === JSON.stringify(this.household))) this.pending = {};
    if (this.host.isConnected) this.draw();
    return !this.error;
  }

  unseen(target) {
    if (target.tagName !== "IMG") return;
    target.hidden = true;
    target.nextElementSibling.hidden = false;
  }

  // Samples -----------------------------------------------------------------------------------

  // Out of the way for a moment, so that somebody sees the scoreboard.
  leave(time, words) {
    const shield = this.host.shadowRoot.querySelector(".shield");
    const button = shield.firstElementChild;
    this.away = true;
    this.dialog.close();
    const ends = Date.now() + time;
    const tell = () => (button.textContent = words(Math.ceil((ends - Date.now()) / 1000)));
    tell();
    shield.hidden = false;
    this.lie();
    const ticks = setInterval(tell, 250);
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.back(), time);
      this.back = () => {
        clearInterval(ticks);
        clearTimeout(timer);
        this.back = null;
        shield.hidden = true;
        this.away = false;
        resolve();
      };
    });
  }

  // The button that brings the page back, over nothing that somebody wants to see: in the header of
  // the card, or at the bottom where that has no room or was scrolled away.
  lie() {
    const root = this.host.shadowRoot;
    const button = root.querySelector(".trying");
    const header = this.card.shadowRoot.querySelector("header");
    const whole = root.querySelector(".shield").getBoundingClientRect();
    const within = header.getBoundingClientRect();
    const { width, height } = button.getBoundingClientRect();
    const spot = within.top < whole.top ? null : spotIn(within, standsIn(header), width, height);
    button.classList.toggle("free", Boolean(spot));
    button.style.left = spot ? `${spot.x - whole.left}px` : "";
    button.style.top = spot ? `${spot.y - whole.top}px` : "";
  }

  async do_surprise() {
    this.card._showtime.sample();
    await this.leave(SURPRISE, () => `✕ ${this.tools.translate(this.card._hass, "sound_back")}`);
    if (this.host.isConnected) this.stand();
  }

  // The look itself, with the game that is on, or with one that was played once.
  async do_try(id) {
    const { card, tools } = this;
    const look = this.looks().find((one) => one.id === id);
    // The standard look draws at once; any other one says itself whether it shows.
    const fate = () => (id === "standard" ? "drawn" : card._look?.fate);
    this.away = true;
    card._try({ layer: { skin: id }, states: this.plays ? null : DEMO });
    const watch = watchFrames(() => fate() === "drawn");
    const words = (seconds) => `✕ ${tools.fill(tools.translate(card._hass, "sound_trying"), { name: look.name, seconds })}`;
    await this.leave(TRY, words);
    const speed = speedOf(watch.stop());
    // Without a game any more, what somebody saw until then counts.
    const end = fate() ?? (speed && "drawn");
    this.missed[id] = end;
    if (speed && end === "drawn") tools.keepHere(runKey(look), speed);
    // A fault takes away what the tile said of an earlier time.
    if (end === "failed") tools.keepHere(runKey(look), "");
    card._try(null);
    // Building the card anew has brought the page back already, unless the card has left it.
  }

  // The end -----------------------------------------------------------------------------------

  close() {
    this.dialog.close();
  }

  end() {
    clearTimeout(this.hearing);
    window.removeEventListener("homedarts-sound", this.draw);
    this.registry?.watchers.delete(this.draw);
    this.host.remove();
    this.back?.();
    if (this.card._sheet === this) this.card._sheet = null;
    this.card._el?.sound?.focus();
  }
}
