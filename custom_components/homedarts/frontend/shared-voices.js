/*
 * The part of the voice of the caller that has to do with other people, see voice-picker.js:
 * where a voice comes from, loading one that somebody shares on GitHub, going on with it here,
 * and making the file with which somebody shares their own.
 */

import { hasOwn } from "./older-browsers.js";
import { documentation, escapeHtml, formatNumber, language, TEXT } from "./texts.js";

export const ELEVENLABS = "elevenlabs";
// What people call the engines, by their integration in Home Assistant.
const ENGINES = {
  cloud: "Home Assistant Cloud",
  [ELEVENLABS]: "ElevenLabs",
  google_generative_ai_conversation: "Google Gemini",
  google_translate: "Google Translate",
  wyoming: "Piper",
};
// What a card says is somebody else's word, also one that every object of JavaScript knows.
const engineName = (engine) => (hasOwn(ENGINES, engine) ? ENGINES[engine] : engine);

// What the maker of an own voice allows, see LICENCES in shared_voices.py.
const LICENCES = {
  "CC-BY-4.0": "voice_licence_by",
  "CC0-1.0": "voice_licence_free",
  "CC-BY-SA-4.0": "voice_licence_alike",
  "CC-BY-NC-4.0": "voice_licence_no_money",
};
const DOWNLOADS = "/api/homedarts/export/";
// The question about the names of a pack: no pack has a slash in its own name.
const namesOf = (pack) => `names/${pack}`;

// A language in the words of the user, such as German (Austria).
function languageName(code, own) {
  try {
    return new Intl.DisplayNames([own], { type: "language" }).of(code.replace("_", "-"));
  } catch {
    return code;
  }
}

export const sharedVoices = (Base) =>
  class extends Base {
    // What somebody has filled in here, which stays while the page is drawn anew.
    _filled = { address: "", name: "", author: "", spoken: "", licence: "CC-BY-4.0", mine: false };
    // Whether the voices from others are open, the voice that somebody has looked at, whether it
    // changed since, what is on its way, and what came of it. Then the pack that shows more, and
    // the one that is shared.
    _othersOpen = false;
    _seen = null;
    _changed = false;
    _busy = null;
    _came = [];
    _more = null;
    _shares = null;
    _made = null;
    // What the form of a pack still lacks.
    _lacks = "";

    // -- where a voice comes from --------------------------------------------------

    _from({ kind, engine, owner }) {
      if (kind === "shared") return this._t("voice_from_shared", { owner });
      if (kind === "own") return this._t("voice_from_own");
      return engine ? this._t("voice_from_engine", { engine: engineName(engine) }) : "";
    }

    // Whether there is something to do with a pack besides deleting it.
    _offers({ kind, engine }) {
      return Boolean(engine) || ["own", "shared"].includes(kind);
    }

    _toggleMore({ pack }) {
      this._more = this._more === pack ? null : pack;
      this._asks = null;
      this._shares = null;
      this._made = null;
      this._draw();
    }

    // Whatever somebody does with a pack only now and then.
    _moreBox(one, goes) {
      const { pack, origin } = one;
      const { page, newer, author, licence, engine, voice } = origin;
      const named = (key) => `aria-label="${escapeHtml(this._t(key, { name: pack }))}"`;
      const shared = origin.kind === "shared";
      const words = shared ? [this._t("voice_others_by", { author, licence })] : [];
      // Without its voice here, a pack from elsewhere stays as it is.
      if (engine && !one.recorded && !origin.goes_on) words.push(this._needs("voice_others_could", engine, voice));
      const link = shared ? `<a href="${escapeHtml(page)}" target="_blank" rel="noreferrer">${escapeHtml(this._t("voice_others_page"))}</a>` : "";
      const buttons = [
        shared && this._button("_lookAt", "voice_others_newer", `newer ${pack}`, { address: newer }),
        !shared && this._offers(origin) && this._shareButton(pack, named("voice_share_of")),
        goes && this._button("_askDelete", "voice_delete", `delete ${pack}`, { pack }, `aria-expanded="${this._asks === pack}" ${named("voice_delete_of")}`),
      ];
      const lines = words.map((line) => `<p>${escapeHtml(line)}</p>`).join("");
      return `<div class="box" role="group" ${named("voice_row_more_of")}>${lines}<div class="chips">${link}${buttons.filter(Boolean).join("")}</div>
        ${this._shares === pack ? this._shareBox(one) : ""}</div>`;
    }

    // Some engines have no voices to choose from.
    _needs(key, code, voice) {
      const engine = engineName(code);
      return this._t(key, { engine: voice ? this._t("voice_others_with", { engine, voice }) : engine });
    }

    // -- voices from others ----------------------------------------------------------

    _others() {
      this._othersOpen = !this._othersOpen;
      this._draw();
    }

    // For whatever leads here from another page of the settings.
    openOthers() {
      if (!this._othersOpen) this._others();
      this._focusOn("address");
    }

    // Asks GitHub for a voice. Nothing asks before somebody taps.
    async _look(address = this._filled.address) {
      if (!address.trim() || this._busy) return;
      this._seen = await this._waitFor("look", { type: "homedarts/shared_voice", address });
      this._draw();
      this._focusOn(this._seen ? "install" : "address");
    }

    async _lookAt({ address }) {
      this._othersOpen = true;
      this._filled.address = address;
      await this._look();
    }

    // What Home Assistant answers once it has asked GitHub, null with an error.
    async _waitFor(busy, message) {
      this._busy = busy;
      this._error = "";
      this._came = [];
      this._changed = false;
      this._seen = busy === "look" ? null : this._seen;
      this._draw();
      const answer = await this._ask({ language: language(this._hass), ...message }, null);
      this._busy = null;
      return answer;
    }

    async _listenTo() {
      const { address, digest } = this._seen;
      await this._play({ type: "homedarts/shared_voice", language: language(this._hass), address, listen: digest }, "other");
    }

    // Whoever shares a voice has changed it since somebody looked: nothing of it is heard or
    // loaded before they have seen what it is now.
    _showAgain(seen) {
      this._seen = seen;
      this._changed = true;
      this._draw();
      this._focusOn("look");
    }

    // The new voice is chosen at once, as one that somebody records.
    async _install() {
      const { address, digest } = this._seen;
      const answer = await this._waitFor("install", { type: "homedarts/install_voice", address, digest });
      if (answer?.changed) {
        this._showAgain(answer.changed);
        return;
      }
      if (answer) {
        this._seen = null;
        this._filled.address = "";
        this._came = [this._t("voice_others_there", { name: answer.pack })];
        if (answer.left) this._came.push(this._t("voice_others_left", { count: answer.left }));
        await this._loadPacks();
        this._chooseSoon(answer.pack);
      }
      this._draw();
    }

    // A voice without sounds is recorded here: the same one of the engine, with its model and its
    // feeling, and with the questions of every recording.
    async _recordSame() {
      const { card, goes_on: engine } = this._seen;
      this._opened = true;
      this._language = card.language.split("-")[0];
      await this._loadEngines(card.language);
      const index = this._engines.findIndex((one) => one.engine === engine);
      const { voices = [], account } = this._engines[index] ?? {};
      const choose = (list, number) => {
        const select = this.shadowRoot.querySelector(`select[data-${list}="${index}"]`);
        if (select && number >= 0) select.value = String(number);
      };
      this._feeling = card.feeling;
      choose(
        "index",
        voices.findIndex(({ voice }) => voice === card.voice),
      );
      choose("model", account?.models.findIndex(({ id }) => id === card.model) ?? -1);
      this._draw();
      this._focusOn(`record ${index}`);
    }

    // Lets an engine here say the names of the players in the voice of a pack from elsewhere. One
    // that costs something, or that gets the names on the internet, asks first.
    async _namesFor({ pack }) {
      const { adds } = this._packs.find((one) => one.pack === pack).origin;
      if (adds.at_home && adds.characters === null) {
        await this._goOn({ pack });
        return;
      }
      this._error = "";
      const asks = namesOf(pack);
      this._askAbout(this._asks === asks ? null : asks);
      this._focusOn(this._asks ? "names now" : `go on ${pack}`);
    }

    _namesBox({ pack, origin }) {
      const { names, characters, at_home: atHome } = origin.adds;
      // Where somebody pays, nothing follows later by itself.
      const words = [
        !atHome && this._t(characters === null ? "voice_in_cloud" : "voice_others_names_sent"),
        characters !== null && this._t("voice_others_names_cost", this._numbers({ names, characters })),
      ];
      const yes = this._button("_goOn", "voice_others_names", "names now", { pack }, 'class="main"');
      return this._sure(this._t("voice_others_names_ask", { name: pack }), words.filter(Boolean), yes, `go on ${pack}`, "manage_cancel");
    }

    // Makes the pack one of this home. Home Assistant then tells how far the names are.
    async _goOn({ pack }) {
      this._asks = null;
      this._error = "";
      await this._ask({ type: "homedarts/go_on_with_voice", language: language(this._hass), pack }, null);
      await this._loadPacks();
      this._draw();
    }

    _namesButton({ pack, origin }) {
      const asks = origin.adds.at_home && origin.adds.characters === null ? "" : `aria-expanded="${this._asks === namesOf(pack)}"`;
      return this._button("_namesFor", "voice_others_names", `go on ${pack}`, { pack }, asks);
    }

    _othersPart() {
      if (!this._admin) return "";
      const open = this._othersOpen;
      const button = `<button type="button" class="better" data-do="_others" data-focus="others" aria-expanded="${open}">${escapeHtml(this._t("voice_others"))}</button>`;
      if (!open) return button;
      const waits = { look: "voice_others_looking", install: "voice_others_loading" }[this._busy];
      const status = (waits ? [this._t(waits)] : this._came).map((line) => `<p role="status">${escapeHtml(line)}</p>`).join("");
      const listed = this._checked.map(
        ({ name, language: spoken, address }) =>
          `<div class="engine"><div><strong>${escapeHtml(name)}</strong><p>${escapeHtml(languageName(spoken, language(this._hass)))}</p></div>
            ${this._button("_lookAt", "voice_others_look", `look ${address}`, { address }, `aria-label="${escapeHtml(this._t("voice_others_look_at", { name }))}"`)}</div>`,
      );
      return `${button}<div class="box"><p>${escapeHtml(this._t("voice_others_hint"))}</p>${listed.join("")}
        ${this._textField("address", "voice_others_address", 'maxlength="300" autocapitalize="none" spellcheck="false" placeholder="https://github.com/…" data-enter="_look"')}
        ${this._button("_lookHere", "voice_others_look", "look", {}, this._busy ? "disabled" : "")}
        ${status}${this._seen ? this._card(this._seen) : ""}</div>`;
    }

    _lookHere() {
      return this._look();
    }

    // A field for a text, which keeps what somebody types.
    _textField(name, label, more = 'maxlength="60"') {
      return `<label class="wide text"><span>${escapeHtml(this._t(label))}</span>
        <input type="text" autocomplete="off" data-fills="${name}" data-focus="${name}" value="${escapeHtml(this._filled[name])}" ${more}></label>`;
    }

    // What it takes to record a voice from its recipe. HomeDarts can't tell whether an account has a
    // plan for the library, nor whether a voice that isn't here is gone.
    _takes({ engine, voice }, goesOn, until) {
      return [
        !goesOn && this._needs("voice_others_needs", engine, voice),
        until ? this._untilHint(until) : engine === ELEVENLABS && this._t("voice_library_plan"),
      ];
    }

    // What people see of a voice before they load it.
    _card({ card, source, checked, pack, newest, before, goes_on: goesOn, gone, until }) {
      const engine = engineName(card.engine);
      const spoken = languageName(card.language, language(this._hass));
      const words = [
        card.calls
          ? this._t("voice_others_calls", { count: formatNumber(this._hass, card.calls), language: spoken, ...this._size(card.size) })
          : this._t(gone ? "voice_others_gone" : "voice_others_recipe", { language: spoken, engine }),
        ...(card.calls || gone ? [] : this._takes(card, goesOn, until)),
        card.calls ? this._t("voice_others_by", card) : this._t("voice_others_made", card),
        before && this._t("voice_others_before", before),
        card.credit && this._t("voice_others_credit", card),
        card.engine ? this._t("voice_others_ai", { engine }) : this._t("voice_others_person"),
        card.unfiltered && this._t("voice_others_unfiltered"),
        // Without sounds, there is nothing of somebody else to hear.
        card.calls && !checked && this._t("voice_others_unchecked"),
        pack && this._t(newest ? "voice_others_newest" : "voice_others_update_hint"),
      ];
      const busy = this._busy ? "disabled" : "";
      const main = `class="main" ${busy}`;
      const listen = card.samples
        ? `<button type="button" data-do="_listenTo" data-focus="listen other" ${busy} aria-label="${escapeHtml(this._t("voice_listen_to", card))}">▶ ${escapeHtml(this._t("voice_listen"))}</button>`
        : "";
      const load = !(pack && newest) && this._button("_install", pack ? "voice_others_update" : "voice_others_install", "install", {}, main);
      const record = goesOn && !gone && this._button("_recordSame", "voice_record", "install", {}, main);
      const says = this._speaking === "other" ? `<p role="status">${escapeHtml(this._t("voice_speaking"))}</p>` : "";
      const again = this._changed ? `<p class="error" role="alert">${escapeHtml(this._t("voice_others_changed"))}</p>` : "";
      return `<div class="box" role="group" aria-label="${escapeHtml(card.name)}">${again}<strong>${escapeHtml(card.name)}</strong>
        <p>${escapeHtml(source)}${card.version ? `, ${escapeHtml(this._t("voice_others_version", card))}` : ""}</p>
        ${words
          .filter(Boolean)
          .map((line) => `<p>${escapeHtml(line)}</p>`)
          .join("")}${says}
        <div class="chips">${listen}${(card.calls ? load : record) || ""}</div></div>`;
    }

    // -- sharing a voice of one's own ---------------------------------------------------

    _shareButton(pack, named) {
      return this._button("_share", "voice_share", `share ${pack}`, { pack }, `aria-expanded="${this._shares === pack}" ${named}`);
    }

    _share({ pack }) {
      const { origin } = this._packs.find((one) => one.pack === pack);
      this._shares = this._shares === pack ? null : pack;
      this._asks = null;
      this._made = null;
      this._lacks = "";
      Object.assign(this._filled, { name: origin.name, spoken: language(this._hass), mine: false });
      this._draw();
      this._focusOn(this._shares && !origin.private ? "author" : `share ${pack}`);
    }

    // Says what goes with the voice and what stays, before anything is written.
    _shareBox({ pack, recorded, origin }) {
      if (origin.private) {
        const { until } = origin;
        const why = until ? this._t("voice_share_until", { date: this._day(until) }) : this._t("voice_share_private");
        return `<p>${escapeHtml(why)}</p>`;
      }
      const own = origin.kind === "own";
      const words = own
        ? [this._t("voice_share_own")]
        : [
            origin.sounds ? this._t("voice_share_free", origin) : this._t("voice_share_recipe", { engine: engineName(origin.engine) }),
            recorded && origin.sounds && this._t("voice_share_stays"),
            origin.engine === ELEVENLABS && this._t("voice_library_plan"),
          ];
      const choice = (name, label, values, named) =>
        `<label class="wide text"><span>${escapeHtml(this._t(label))}</span><select data-fills="${name}" data-focus="${name}">${values
          .map((value) => `<option value="${value}"${this._filled[name] === value ? " selected" : ""}>${escapeHtml(named(value))}</option>`)
          .join("")}</select></label>`;
      const asks = own
        ? `${choice("spoken", "voice_share_language", Object.keys(TEXT), (code) => languageName(code, language(this._hass)))}
          ${choice("licence", "voice_share_licence", Object.keys(LICENCES), (licence) => this._t(LICENCES[licence]))}
          <label><input type="checkbox" data-fills="mine" data-focus="mine"${this._filled.mine ? " checked" : ""}>${escapeHtml(this._t("voice_share_mine"))}</label>`
        : "";
      const lacks = this._lacks ? `<p class="error" role="alert">${escapeHtml(this._lacks)}</p>` : "";
      const made = this._made?.map((line) => `<p role="status">${escapeHtml(line)}</p>`).join("") ?? lacks;
      const how = documentation(["scoreboard.html#share-a-voice", "de/scoreboard.html#eine-stimme-teilen"]);
      return `${words
        .filter(Boolean)
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .join("")}${this._textField("name", "voice_share_name")}${this._textField("author", "voice_share_author", 'maxlength="80"')}${asks}${made}
        <div class="chips">${this._button("_make", "voice_share_make", "make", { pack }, `class="main"${this._busy ? " disabled" : ""}`)}
        <a href="${how}" target="_blank" rel="noreferrer">${escapeHtml(this._t("voice_share_how"))}</a></div>`;
    }

    // Home Assistant writes the file, and the browser downloads it with the login of the user.
    async _make({ pack }) {
      const { origin } = this._packs.find((one) => one.pack === pack);
      const { name, author, spoken, licence, mine } = this._filled;
      const own = origin.kind === "own";
      const missing = !name.trim() ? "name" : !author.trim() ? "author" : own && !mine ? "mine" : null;
      this._made = null;
      this._lacks = "";
      if (missing) {
        this._lacks = this._t(missing === "mine" ? "voice_share_first_mine" : "voice_share_first");
        this._draw();
        this._focusOn(missing);
        return;
      }
      const message = { type: "homedarts/share_voice", pack, name: name.trim(), author: author.trim(), ...(own ? { spoken, licence } : {}) };
      const answer = await this._waitFor("share", message);
      const signed = answer && (await this._ask({ type: "auth/sign_path", path: answer.download, expires: 60 }, null));
      if (signed) {
        const link = Object.assign(document.createElement("a"), { href: signed.path, download: answer.download.slice(DOWNLOADS.length) });
        this.shadowRoot.append(link);
        link.click();
        link.remove();
        this._made = [this._t(answer.calls ? "voice_share_done" : "voice_share_done_recipe", { count: formatNumber(this._hass, answer.calls) })];
        if (answer.left) this._made.push(this._t("voice_share_left", { count: answer.left }));
      }
      this._draw();
    }
  };
