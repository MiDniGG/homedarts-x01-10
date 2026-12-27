/*
 * The names that the recorded voices know ahead of time, and how they say a name, in the
 * settings of the caller: people who will come sooner or later, nicknames, and a spelling for
 * whoever a voice calls by the wrong name. Voice-picker.js shows it below the voices.
 */

import { LOBBY_LIMITS } from "./entities.js";
import { profileNames } from "./players.js";
import { escapeHtml } from "./texts.js";

const keyOf = (name) => name.trim().toLowerCase();
// Names as somebody types them: one per line, or with commas in between, each once.
function typed(text) {
  const names = text.split(/[\n,;]+/).map((name) => name.trim().slice(0, LOBBY_LIMITS.name).trim());
  return [...new Map(names.filter(Boolean).map((name) => [keyOf(name), name])).values()];
}

export class VoiceNames {
  // `host` is the element of the settings, which has the words, Home Assistant and the samples.
  constructor(host) {
    this.host = host;
    this.opened = false;
    // The list once Home Assistant told it, and who plays and is known anyway.
    this.names = null;
    this.players = [];
    // What is told of the last change.
    this.saved = null;
  }

  async toggle() {
    this.opened = !this.opened;
    this.saved = null;
    this.host._draw();
    if (this.opened) this._take(await this.host._ask({ type: "homedarts/voice_names" }, { names: [], players: [] }));
  }

  _take({ names, players }) {
    this.names = names;
    this.players = players;
    this.host._draw();
  }

  async _save(names) {
    const kept = names.map(({ name, spoken, ahead }) => ({ name, spoken, ahead }));
    const answer = await this.host._ask({ type: "homedarts/save_voice_names", names: kept }, null);
    this.saved = answer && (answer.learns ? "voice_names_saved" : "voice_names_kept");
    this._take(answer ?? this);
  }

  // Each name once, however it is written.
  add(text) {
    const known = new Set(this.names.filter(({ ahead }) => ahead).map(({ name }) => keyOf(name)));
    const others = this.names.filter(({ name, ahead }) => ahead || !typed(text).some((one) => keyOf(one) === keyOf(name)));
    const spoken = (name) => this.names.find((one) => keyOf(one.name) === keyOf(name))?.spoken ?? null;
    const news = typed(text).filter((name) => !known.has(keyOf(name)));
    return this._save([...others, ...news.map((name) => ({ name, spoken: spoken(name), ahead: true }))]);
  }

  drop(name) {
    return this._save(this.names.filter((one) => one.name !== name));
  }

  // How the voices say a name; a player who comes with a game is only in the list for that.
  spell(name, spoken) {
    const known = this.names.find((one) => one.name === name);
    const ahead = known?.ahead ?? false;
    return this._save([...this.names.filter((one) => one !== known), { name, spoken: spoken.trim() || null, ahead }]);
  }

  // Everybody whose name the voices say, those who come sooner or later first.
  _rows() {
    const spoken = new Map(this.names.map((one) => [keyOf(one.name), one.spoken]));
    return [
      ...this.names.filter(({ ahead }) => ahead),
      ...this.players.map((name) => ({ name, spoken: spoken.get(keyOf(name)) ?? null, ahead: false })),
    ];
  }

  // Persons of Home Assistant and players without a finished leg, to add with a tap.
  _chips() {
    const { _hass: hass } = this.host;
    const persons = Object.entries(hass.states)
      .filter(([id]) => id.startsWith("person."))
      .map(([, { attributes }]) => attributes?.friendly_name)
      .filter(Boolean);
    const known = new Set(this._rows().map(({ name }) => keyOf(name)));
    const names = new Map([...persons, ...profileNames(hass)].map((name) => [keyOf(name), typed(name)[0]]));
    return [...names].filter(([key, name]) => name && !known.has(key)).map(([, name]) => name);
  }

  html() {
    const { host } = this;
    const t = (key, values) => escapeHtml(host._t(key, values));
    const count = this.names?.filter(({ ahead }) => ahead).length ?? 0;
    const button =
      `<button type="button" class="names" data-do="_names" data-act="toggle" data-focus="names" aria-expanded="${this.opened}">` +
      `${t("voice_names")}${count ? ` (${count})` : ""}</button>`;
    if (!this.opened || !this.names) return button;
    const chips = this._chips().map(
      (name) => `<button type="button" data-do="_names" data-act="add" data-name="${escapeHtml(name)}" data-focus="add ${escapeHtml(name)}">+ ${escapeHtml(name)}</button>`,
    );
    const rows = this._rows().map((one) => this._row(one, t));
    const costs = host._packs?.some(({ budget }) => budget);
    return `${button}<div class="box"><p>${t("voice_names_hint")}</p>${costs ? `<p>${t("voice_names_cost")}</p>` : ""}
      <div class="add"><textarea rows="2" data-names data-focus="typed" aria-label="${t("voice_names_field")}" placeholder="${t("voice_names_example")}"></textarea>
        <button type="button" class="main" data-do="_names" data-act="typed" data-focus="keep">${t("voice_names_add")}</button></div>
      ${chips.length ? `<div class="chips">${chips.join("")}</div>` : ""}
      ${host._speaking === "names" ? `<p role="status">${t("voice_speaking")}</p>` : ""}
      ${this.saved ? `<p role="status">${t(this.saved)}</p>` : ""}
      ${rows.length ? `<p>${t("voice_names_spoken_hint")}</p>${rows.join("")}` : ""}</div>`;
  }

  _row({ name, spoken, ahead }, t) {
    const own = escapeHtml(name);
    const drop = ahead
      ? `<button type="button" data-do="_names" data-act="drop" data-name="${own}" data-focus="drop ${own}" aria-label="${t("voice_names_remove", { name })}">✕</button>`
      : "";
    return `<div class="name"><span>${own}</span>
      <input type="text" name="spoken" data-name="${own}" data-focus="spoken ${own}" value="${escapeHtml(spoken ?? "")}"
        placeholder="${own}" maxlength="${2 * LOBBY_LIMITS.name}" aria-label="${t("voice_names_spoken", { name })}">
      <button type="button" data-do="_names" data-act="listen" data-name="${own}" data-focus="hear ${own}" aria-label="${t("voice_listen_to", { name })}">▶</button>${drop}</div>`;
  }
}
