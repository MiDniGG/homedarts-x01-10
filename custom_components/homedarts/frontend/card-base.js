/*
 * What the cards have in common: they build their parts once and draw only what changed, keep
 * the focus and show hints on a tap; and the pad of the live card and the scoreboard.
 */

import { containerQueries, lastOf, LegacyContainers, styles } from "./older-browsers.js";
import {
  escapeHtml,
  formatClock,
  formatDateTime,
  formatNumber,
  formatPercent,
  keepPageHass,
  language,
  translate,
} from "./texts.js";
import { NORM } from "./board.js";
import {
  boardStatus,
  detectionRunning,
  entityIndex,
  holdStatus,
  homedartsDevices,
  knownDevice,
  MANUAL_STATUSES,
  named,
  nameKey,
  personLinks,
  PLAY_STATUSES,
  resolveKeys,
  usable,
  visitBust,
  visitOver,
  visitThrows,
} from "./entities.js";
import { chooseKeypad, keypadChoice, madeApart, neighbours, onCast, onDark, scrollerOf, withFocus } from "./page.js";
import { Hand } from "./hand.js";
import { askForCards, cardComes, cardGoes } from "./new-version.js";
import { BASE_CSS } from "./styles.js";
import { hitLabel } from "./training.js";
import { gameView, playerName } from "./games.js";
import { summaryView } from "./game-panels.js";
import {
  boardPoint,
  boardSpot,
  botAtBoard,
  LOUPE_ZOOM,
  PAD_SMALL,
  PAD_VIEW,
  PAD_ZOOM,
  PAD_ZOOM_MOST,
  padViewBox,
  SCORE_ACTIONS,
  SCORE_KEYS,
  scoreAnswer,
  scoreEntry,
  scoreHint,
  scoreReady,
  viewBoxText,
} from "./keypad.js";
import { cardForm, FORMS } from "./editors.js";

// How long a hint shows after a tap.
const HINT_SECONDS = 5;

// Elements are created on demand: Home Assistant replaces HTMLElement while it boots, and
// the stand-ins of homedarts-strategy.js become cards on a base class of their own. So this
// makes the base classes of the cards, and each card makes its class on one of them.
export function cardBases(Base) {
  class CardBase extends Base {
    static keys = {};

    static defaults = {};

    // The name of the card's form in FORMS.
    static form = null;

    static getStubConfig(hass) {
      const [deviceId] = homedartsDevices(hass);
      return deviceId ? { device_id: deviceId } : {};
    }

    // The visual editor: a form of Home Assistant, in the language of the page.
    static getConfigForm() {
      return this.form ? cardForm(FORMS[this.form](), this.defaults) : undefined;
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      if (!containerQueries()) this._containers = new LegacyContainers(this.shadowRoot);
      this._watchedStates = [];
      this._confirm = null;
      this._passing = null;
      // What somebody presses or types right now, see hand.js.
      this._hand = new Hand();
      this._hand.watch(this.shadowRoot);
      this._initHints();
      // The control of the last tap, which keeps its place when it is drawn anew.
      this.shadowRoot.addEventListener("click", (event) => (this._tapped = event.target.closest("[data-focus]")), true);
    }

    // Building block, hint: what a pointer's tooltip tells shows on a tap too. A finger or a
    // pen on anything with a title that does nothing else shows the title in a bubble over
    // the card, so nothing moves; a mouse keeps the browser's own tooltip. Another tap,
    // Escape or a few seconds close it.
    _initHints() {
      const root = this.shadowRoot;
      root.addEventListener("pointerdown", (event) => (this._pointer = event.pointerType), true);
      root.addEventListener("keydown", () => (this._pointer = null), true);
      root.addEventListener("click", (event) => {
        const target = event.target.closest("[title]");
        const acts = target?.closest("button, a, input, select, label, [role=button], .tappable");
        if (target && !acts && this._pointer && this._pointer !== "mouse") this._showHint(target);
        else this._hideHint();
      });
      root.addEventListener("keydown", (event) => event.key === "Escape" && this._hideHint());
    }

    _showHint(target) {
      // Every card with something to hint at is built in a root; a message is not.
      const box = this.shadowRoot.querySelector(".root");
      let bubble = box.querySelector(":scope > .hint-bubble");
      if (!bubble) {
        bubble = document.createElement("div");
        bubble.className = "hint-bubble";
        bubble.setAttribute("role", "status");
        box.append(bubble);
      }
      bubble.textContent = target.getAttribute("title");
      bubble.hidden = false;
      // Above what was tapped, or below it where the card has no room above, and never
      // beyond the card's sides.
      const area = box.getBoundingClientRect();
      const spot = target.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = bubble;
      const middle = spot.left - area.left + spot.width / 2 - width / 2;
      const above = spot.top - area.top - height - 8;
      bubble.style.left = `${Math.max(8, Math.min(middle, area.width - width - 8))}px`;
      bubble.style.top = `${above >= 4 ? above : spot.bottom - area.top + 8}px`;
      clearTimeout(this._hintTimer);
      this._hintTimer = setTimeout(() => this._hideHint(), HINT_SECONDS * 1000);
    }

    _hideHint() {
      clearTimeout(this._hintTimer);
      const bubble = this.shadowRoot.querySelector(".hint-bubble");
      if (bubble) bubble.hidden = true;
    }

    setConfig(config) {
      if (!config || typeof config !== "object") throw new Error("Invalid configuration");
      this._config = { ...this.constructor.defaults, ...config };
      // What the card's settings say themselves, without the defaults.
      this._ownConfig = config;
      this._built = false;
      this._message = null;
      this._watchedStates = [];
      this._render();
    }

    set hass(hass) {
      this._hass = hass;
      keepPageHass(hass);
      askForCards(hass);
      if (hass.themes !== this._themes) this._followTheme();
      this._render();
    }

    // What the browser draws itself, an open list, a date or a scroll bar, is light or dark as
    // the card is. Home Assistant puts a theme on the dashboard only after the cards have heard
    // of it, so this waits for the next frame.
    _followTheme() {
      this._themes = this._hass?.themes;
      if (this._themeFrame || !this.isConnected) return;
      this._themeFrame = window.requestAnimationFrame(() => {
        this._themeFrame = null;
        const dark = onDark(this);
        const scheme = dark === null ? "" : dark ? "dark" : "light";
        if (this.style.colorScheme !== scheme) this.style.colorScheme = scheme;
      });
    }

    // Home Assistant sets this in the card editor and picker and in the edit mode of a
    // dashboard, where taps must not act. It comes after the states and alone, so the card
    // is drawn anew: after the edit mode its buttons and its idle mode come back at once,
    // not with the next dart.
    set preview(value) {
      const changed = Boolean(value) !== this.preview;
      this._preview = Boolean(value);
      if (changed && this._built) this._update();
    }

    get preview() {
      return Boolean(this._preview);
    }

    // A pending confirmation ends with the card, so it shows no "Confirm?" when it returns.
    disconnectedCallback() {
      cardGoes(this);
      window.removeEventListener("homedarts-keypad", this._keypadListener);
      this._keypadListener = null;
      this._hand.goes();
      this._hideHint();
      clearTimeout(this._statusTimer);
      this._statusTimer = null;
      clearTimeout(this._confirmTimer);
      this._confirm = null;
      this._passed();
      this._confirmChanged();
      clearTimeout(this._summaryTimer);
    }

    // A summary whose time ran out while the card was away is gone when it returns, and
    // the keypad shows as another card of the board chose it meanwhile.
    connectedCallback() {
      cardComes(this);
      this._followTheme();
      if (this._built && (this._summarySeen || this._el.keypadToggle)) this._update();
    }

    // The summary of the finished match, while it shows: until the next game
    // starts or, with summary_seconds, that long after the card first showed it.
    _matchSummary(view) {
      const c = this._config;
      clearTimeout(this._summaryTimer);
      // Party games keep their final scores on screen; they have no numbers to sum up.
      const shown = ["x01", "cricket"].includes(view.mode) && c.show_summary !== false;
      const summary = shown ? summaryView(this._state("practice")) : null;
      // As the form allows: a timer of weeks would fire at once, and again with every update.
      const seconds = Math.min(600, Number(c.summary_seconds) || 0);
      if (!summary || seconds <= 0) return summary;
      if (this._summarySeen?.ended !== summary.ended) this._summarySeen = { ended: summary.ended, at: Date.now() };
      const left = this._summarySeen.at + seconds * 1000 - Date.now();
      if (left <= 0) return null;
      // Only leaving the page stops the timer, so a card away from the page sets it when it comes back.
      if (this.isConnected) this._summaryTimer = setTimeout(() => this._update(), left);
      return summary;
    }

    getGridOptions() {
      return { columns: 12, min_columns: 6 };
    }

    _css() {
      return BASE_CSS;
    }

    // Cards that show the pictures of the persons linked to the players.
    static avatars = false;

    // Entity ids whose state changes redraw the card.
    _watched() {
      return [...Object.values(this._ids), ...(this.constructor.avatars ? this._personIds() : [])];
    }

    // The persons linked to the player profiles.
    _personIds() {
      const players = this._state("profiles")?.attributes?.players;
      return (Array.isArray(players) ? players : []).map((player) => named(player?.person)).filter(Boolean);
    }

    // The state of a watched entity as far as the card cares about it: of a
    // person only the picture and whether they are home, not every move.
    _relevant(id, state) {
      if (!state || !id.startsWith("person.")) return state;
      return `${state.state}|${state.attributes?.entity_picture ?? ""}`;
    }

    _render() {
      if (!this._config || !this._hass || this._held()) return;
      const hass = this._hass;
      const deviceId = this._config.device_id || homedartsDevices(hass)[0];
      // A deleted device must not be mistaken for an unreachable board.
      if (!deviceId || (this._config.device_id && !knownDevice(hass, deviceId))) {
        const message = translate(hass, "no_board");
        if (this._message !== message) {
          this.shadowRoot.innerHTML = `<style>${styles(this._css())}</style><ha-card><div class="message">${escapeHtml(
            message
          )}</div></ha-card>`;
          this._message = message;
        }
        this._built = false;
        return;
      }
      this._message = null;
      this._index = entityIndex(hass, deviceId);
      this._ids = resolveKeys(this._index, this.constructor.keys);
      this._layer(deviceId);
      // The formats of the user profile change what the card shows as much as a state does, and
      // light and dark what a look draws.
      const states = [hass.locale, this._look && hass.themes, ...this._watched().map((id) => (id ? this._relevant(id, hass.states[id]) : undefined))];
      const lang = language(hass);
      const rebuild = !this._built || this._language !== lang || this._deviceId !== deviceId;
      if (
        !rebuild &&
        states.length === this._watchedStates.length &&
        states.every((state, index) => state === this._watchedStates[index])
      ) {
        return;
      }
      if (rebuild) {
        this._language = lang;
        this._deviceId = deviceId;
        this._build();
        this._built = true;
      }
      this._watchedStates = states;
      this._update();
    }

    // What lies over the settings of the card, see the scoreboard.
    _layer() {}

    _t(key) {
      return translate(this._hass, key);
    }

    // Some actions are for administrators; others would only get an error.
    _admin() {
      return this._hass.user?.is_admin === true;
    }

    _state(name) {
      const id = this._ids?.[name];
      return id ? this._hass.states[id] : undefined;
    }

    _number(name) {
      const state = this._state(name);
      const value = usable(state) ? Number(state.state) : NaN;
      return Number.isFinite(value) ? value : null;
    }

    _format(value, digits = 0) {
      return formatNumber(this._hass, value, digits);
    }

    _percent(value, digits = 0) {
      return formatPercent(this._hass, value, digits);
    }

    // Texts, numbers, beds and the pictures of players as the shared renderers read them.
    _ui() {
      const links = personLinks(this._hass, this._state("profiles"));
      return {
        t: (key) => this._t(key),
        format: (value, digits) => this._format(value, digits),
        percent: (value, digits) => this._percent(value, digits),
        label: (key) => hitLabel(this._hass, key),
        date: (value) => formatDateTime(this._hass, value),
        time: (moment) => formatClock(this._hass, moment).time,
        avatar: (name) => links.get(nameKey(name))?.picture ?? null,
        links,
        byHand: this._byHand(),
      };
    }

    _since() {
      const started = this._state("started");
      const shown = usable(started) ? formatDateTime(this._hass, started.state) : "";
      return shown ? `${this._t("since")} ${shown}` : "";
    }

    _deviceName() {
      const device = this._hass.devices?.[this._deviceId];
      return this._config.title || device?.name_by_user || device?.name || "HomeDarts";
    }

    // The board status, with the takeout held for a moment after the board last read it;
    // the card looks again once the hold ends.
    _status() {
      this._statusHold = holdStatus(this._statusHold, boardStatus((name) => this._state(name)), Date.now());
      const { wait } = this._statusHold;
      // A card away from the page sets no timer; it looks again when it returns.
      if (wait > 0 && !this._statusTimer && this.isConnected) {
        this._statusTimer = setTimeout(() => {
          this._statusTimer = null;
          this._update();
        }, wait);
      }
      return this._statusHold.status;
    }

    // A dartboard without Autodarts, whose darts are all entered by hand.
    _manualBoard() {
      return this._state("status")?.state === "manual";
    }

    // Whether no board sees the darts pulled, so that only a button passes the turn: on a
    // dartboard without Autodarts, and while the board is away or its detection is off.
    _byHand() {
      const [status] = this._status();
      return this._manualBoard() || status === "offline" || !detectionRunning((name) => this._state(name), status);
    }

    // A dartboard with Bluetooth, which enters its own darts: its connection tells it apart.
    _bluetoothBoard() {
      return Boolean(this._ids?.bluetooth || this._ids?.granboard);
    }

    // The button of the keypad, on a dartboard without Autodarts, whose darts are all
    // entered on it or come over Bluetooth, unless the card's own settings switch the keypad
    // off. On a board with Autodarts, Practice manual entry switches it, and the button shows
    // on a screen where players went on by hand while the board was away.
    _keypadSwitch() {
      if (!this._manualBoard()) return !this._config.keypad && this._manualEntry() && keypadChoice(this._deviceId) === true;
      return this._ownConfig?.keypad !== false;
    }

    _manualEntry() {
      return this._state("manualEntry")?.state === "on";
    }

    // The keypad for darts entered by hand. On a board with Autodarts: with the keypad
    // option, or once this screen went on by hand, while Practice manual entry is on. On a dartboard without Autodarts: as the
    // button of this screen last chose; until it does, shown, but on a dartboard with
    // Bluetooth only when the card's settings switch it on. Never on the TV of Home
    // Assistant Cast, where nobody taps and the scores take its room.
    _keypad() {
      if (onCast()) return false;
      if (!this._manualBoard()) {
        return this._manualEntry() && Boolean(this._config.keypad || keypadChoice(this._deviceId));
      }
      if (!this._keypadSwitch()) return false;
      return keypadChoice(this._deviceId) ?? (!this._bluetoothBoard() || this._ownConfig?.keypad === true);
    }

    // Building block, switch with words: the keypad's icon and its name, as the caller has,
    // so that it never looks like the full-screen button beside it; pressed while the keypad
    // shows, and only where the board has it, not in the card editor and not on the TV of
    // Home Assistant Cast, where nobody taps.
    _keypadToggleHtml() {
      const t = (key) => escapeHtml(this._t(key));
      return (
        `<button type="button" class="keypad-toggle" aria-pressed="false" title="${t("keypad_toggle_hint")}" hidden>` +
        `<ha-icon icon="mdi:dialpad" aria-hidden="true"></ha-icon><span>${t("keypad_toggle")}</span></button>`
      );
    }

    _showKeypadToggle() {
      // The card follows a choice made on another card of the board while it is on the page.
      if (!this._keypadListener && this.isConnected) {
        this._keypadListener = (event) => event.detail === this._deviceId && this._update();
        window.addEventListener("homedarts-keypad", this._keypadListener);
      }
      const button = this._el.keypadToggle;
      button.hidden = this.preview || onCast() || !this._keypadSwitch();
      button.setAttribute("aria-pressed", String(this._keypad()));
      button.parentElement.classList.toggle("keypad-switch", !button.hidden);
    }

    // A tap shows or hides the keypad on this screen, and the next visit keeps it so.
    _toggleKeypad() {
      if (!this.preview) chooseKeypad(this._deviceId, !this._keypad());
    }

    _call(domain, service, data) {
      // Home Assistant already shows failures as a toast.
      Promise.resolve(this._hass.callService(domain, service, data)).catch(() => {});
    }

    _press(id) {
      if (id) this._call("button", "press", { entity_id: id });
    }

    // The config entry of the board, for the actions of the integration, which need it with
    // several boards.
    _entry() {
      const device = this._hass.devices?.[this._deviceId];
      // Home Assistant 2026.10 keeps a device's one config entry in config_entry_id and
      // stops the other two fields later.
      return device?.config_entry_id ?? device?.primary_config_entry ?? device?.config_entries?.[0] ?? null;
    }

    // The same as the data of an action, empty for a board without one.
    _entryData() {
      const entry = this._entry();
      return entry ? { config_entry_id: entry } : {};
    }

    // The switch starts and stops detection; boards without it have a button each.
    _toggleDetection() {
      if (this.preview) return;
      const running = detectionRunning((name) => this._state(name), this._status()[0]);
      if (this._ids.detection) {
        this._call("switch", running ? "turn_off" : "turn_on", { entity_id: this._ids.detection });
      } else {
        this._press(this._ids[running ? "stop" : "start"]);
      }
    }

    // Destructive actions need a second tap within a few seconds.
    _confirmed(action) {
      if (this._confirm === action) {
        this._confirm = null;
        clearTimeout(this._confirmTimer);
        return true;
      }
      this._confirm = action;
      clearTimeout(this._confirmTimer);
      this._confirmTimer = setTimeout(() => {
        this._confirm = null;
        this._confirmChanged();
      }, 4000);
      return false;
    }

    _confirmChanged() {}

    // Whether a tap passes the turn. In the middle of a visit it asks first; with the visit
    // over, one tap does. A second one before Home Assistant has answered is a double tap: it
    // would take the turn of the next player as well.
    _passes() {
      if (!this._oneTap) return this._confirmed("next");
      if (this._passing) return false;
      clearTimeout(this._confirmTimer);
      this._confirm = null;
      this._passing = setTimeout(() => this._passed(), 4000);
      return true;
    }

    _passed() {
      clearTimeout(this._passing);
      this._passing = null;
    }

    _moreInfo(entityId) {
      if (!entityId || this.preview) return;
      this.dispatchEvent(
        new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId } })
      );
    }

    // Whether what acts now is a keyboard or a screen reader: neither points at the card.
    _keyboard() {
      return !this._pointer;
    }

    // Building block, a hand on the card: what comes by itself while somebody presses something
    // here waits until the tap has found it. A card that isn't built has nothing to press.
    _held() {
      return this._built && this._hand.presses && this._hand.waits(this._again);
    }

    _again = () => {
      this._watchedStates = [];
      this._render();
    };

    // An answer or the clock changes the card, rather than a tap or a state of Home Assistant.
    _came() {
      if (!this._held()) this._update();
    }

    // Replace markup only when it changes, so animations and focus survive updates.
    // A focused element with data-focus gets the focus back after a change, and a
    // text field what was typed in it and where the caret was, unless the markup says
    // itself what is in the field. Where the focused control is gone or off, as a name
    // just added or a stepper at its limit, a keyboard goes on at the nearest one after
    // it, or else before it, instead of at the top of the page. The markup is parsed
    // apart and swapped in at once: Safari scrolls the page to its top when innerHTML
    // empties a part that holds most of it, as the new game screen does.
    _setHtml(element, html) {
      if (!element || element._adHtml === html) return;
      this._steady(element, () => {
        element.textContent = "";
        element.append(...madeApart(element, html).childNodes);
      });
      element._adHtml = html;
    }

    // The same for markup that is made of parts, each of which says so with data-part: those that
    // are as they were stay, which spares a slow device most of the work after a tap.
    _setParts(element, html) {
      if (element._adHtml === html) return;
      const next = madeApart(element, html);
      const [before, after] = [element, next].map((root) => [...root.querySelectorAll("[data-part]")]);
      this._parts ??= new WeakMap();
      for (const part of after) this._parts.set(part, part.outerHTML);
      const namesOf = (parts) => parts.map((part) => part.dataset.part).join();
      this._steady(element, () => {
        if (namesOf(before) !== namesOf(after)) {
          element.textContent = "";
          element.append(...next.childNodes);
        } else before.forEach((part, index) => {
          if (this._parts.get(part) !== this._parts.get(after[index])) part.replaceWith(after[index]);
        });
      });
      element._adHtml = html;
    }

    // Keeps the focus, what is being typed and the place on the page through a change.
    _steady(element, change) {
      const active = this.shadowRoot.activeElement;
      const focus = active && element.contains(active) ? active.dataset.focus : undefined;
      const typed = active?.tagName === "INPUT" ? [active.value, active.selectionStart, active.selectionEnd] : null;
      const near = focus && this._keyboard() ? neighbours(element, active) : [];
      const tapped = this._tapped && element.contains(this._tapped) ? this._tapped : null;
      const top = tapped?.getBoundingClientRect().top;
      change();
      if (top >= 0 && top < window.innerHeight) this._keepPlace(element, tapped.dataset.focus, top);
      if (!focus || active.isConnected) return;
      const target = withFocus(element, focus);
      if (!target || target.disabled) {
        near.map((key) => withFocus(element, key)).find((item) => item && !item.disabled)?.focus({ preventScroll: true });
        return;
      }
      // The control stays where it is; the page does not scroll to it.
      target.focus({ preventScroll: true });
      if (!typed || target.hasAttribute("value")) return;
      target.value = typed[0];
      target.setSelectionRange(typed[1], typed[2]);
    }

    // Building block, steady place: a control in sight that the next render after its
    // tap draws anew stays under the finger. Where a part above it grew or shrank, as
    // the rules of the game chosen before, what scrolls the card moves along by as much.
    _keepPlace(element, key, top) {
      const control = withFocus(element, key);
      const moved = control ? control.getBoundingClientRect().top - top : 0;
      if (moved) scrollerOf(control).scrollTop += moved;
    }

    // Text that is the same stays, so a status region does not announce it again.
    _text(element, text) {
      if (element.textContent !== text) element.textContent = text;
    }

    // The status in words, as wide as the longest words it takes during a game.
    _showStatus(pill, key) {
      this._setHtml(pill, `<span>${escapeHtml(this._t(key))}</span>`);
      const words = (MANUAL_STATUSES.includes(key) ? MANUAL_STATUSES : PLAY_STATUSES).map((name) => this._t(name));
      pill.dataset.widest = words.reduce((longest, text) => (text.length > longest.length ? text : longest));
    }
  }

  // Correcting a dart of the visit, on the live card and the scoreboard: a tap on a
  // dart picks it, the pad puts it where it is with the keys or a spot on the board.
  class PadCard extends CardBase {
    // A tap on the offer of a plan, for a player where it is theirs, or on Skip or Stop of
    // the plan being played.
    _planAction(action, value, player) {
      if (this.preview) return;
      const data = this._entryData();
      if (action === "start") {
        this._call("homedarts", "start_plan", { ...data, plan: value, ...(player ? { player } : {}) });
      }
      else if (this._confirmed(`plan_${action}`)) {
        this._call("homedarts", action === "skip" ? "next_plan_step" : "stop_plan", data);
      }
      this._update();
    }

    // The state of correcting and the taps that change it: the darts, the pad, and the
    // frame the loupe moves in. The pad shows the board instead of the keys, all of it
    // or zoomed in; the fingers on it and when the last one set a dart.
    _initPad(darts, frame) {
      this._padFrame = frame;
      this._pick = null;
      // A dart added by hand to the visit, from a tap on its first empty dart: the darts of
      // the visit then, or null while nothing is being added.
      this._adding = null;
      this._multiplier = 1;
      this._padBoard = false;
      // The score view of the keypad, what is typed there and the question after it.
      this._padScore = false;
      this._typed = "";
      this._asking = null;
      this._scoreTurn = null;
      this._padZoom = null;
      this._touches = new Map();
      this._gesture = null;
      this._touched = 0;
      darts?.addEventListener("click", (event) => {
        const dart = event.target.closest("[data-dart]");
        if (dart) this._pickDart(Number(dart.dataset.dart));
        if (event.target.closest("[data-add]")) this._addDart();
        // The last visit beside the darts undoes it.
        const action = event.target.closest("[data-pad]");
        if (action) this._padAction(action.dataset.pad);
      });
      this._el.pad.addEventListener("click", (event) => {
        const target = event.target.closest("[data-pad]");
        if (!target || target.disabled) return;
        const spot = target.dataset.pad === "spot";
        // A finger that let go of the board has set its dart already.
        if (spot && Date.now() - this._touched < 800) return;
        // A tap on the board says where the dart is.
        const value = spot ? boardSpot(target, event, padViewBox(this._padZoom)) : target.dataset.value;
        this._padAction(target.dataset.pad, value);
      });
      for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) {
        this._el.pad.addEventListener(type, (event) => this._boardTouch(event));
      }
      // A keyboard types the score: digits, Backspace, Enter and Escape press the keys of
      // the score view, and only those it offers, so a bot at the board holds them too.
      this._el.pad.addEventListener("keydown", (event) => {
        const key = this._scoreKey(event);
        if (!key) return;
        event.preventDefault();
        if (key !== true) this._padAction(key.dataset.pad, key.dataset.value);
      });
    }

    // The key of the score view that a key of a keyboard presses, if the view offers it.
    // During the question after a score, a digit answers it, and Backspace goes back to
    // the score as Escape does. Enter takes the score on the pad and on a digit, as on a
    // calculator; on any other key of the pad it presses that key, as everywhere. While OK
    // is off, Enter there does nothing at all (true): the browser must not press the
    // focused digit again.
    _scoreKey(event) {
      const view = this._el.pad.querySelector(".pad-score");
      if (!view || event.ctrlKey || event.altKey || event.metaKey) return null;
      const asking = Boolean(this._asking);
      const other = event.target.closest?.('button:not([data-pad="digit"]):not([data-pad="erase"])');
      const selector = /^[0-9]$/.test(event.key)
        ? `[data-pad="${asking ? "answer" : "digit"}"][data-value="${event.key}"]`
        : {
            Backspace: asking ? '[data-pad="cancel"]' : '[data-pad="erase"]',
            Enter: other ? null : '[data-pad="enter"]',
            Escape: '[data-pad="cancel"]',
          }[event.key];
      const key = selector ? view.querySelector(selector) : null;
      if (key && !key.disabled) return key;
      return event.key === "Enter" && Boolean(selector);
    }

    // Keys of a keyboard reach the pad where the focus is. When the score view opens, a
    // score goes in or a question is answered or left, the pad itself takes the focus, as
    // the key that had it may be gone or off; after a digit only when the focus left the
    // pad. A mouse gives it the focus too, since Safari gives a clicked button none; a
    // finger only when the focus was in the card already, so a tablet keeps its page.
    _padFocus(action) {
      if (!SCORE_ACTIONS.includes(action)) return null;
      if (!this.shadowRoot.activeElement && this._pointer !== "mouse") return null;
      return () => {
        const pad = this._el.pad.querySelector(".pad");
        const active = this.shadowRoot.activeElement;
        const stays = ["digit", "erase"].includes(action) && active && pad?.contains(active);
        if (pad && !stays) pad.focus({ preventScroll: true });
      };
    }

    // The keypad of darts entered by hand, and in an X01 leg its score view. What is typed
    // there is for the player at the board: it goes when the turn does.
    _keypadPad(view, disabled, base, extra) {
      const entry = scoreEntry(view);
      const turn = entry && `${view.practice.player}|${entry.from}`;
      if (this._scoreTurn !== turn) {
        this._scoreTurn = turn;
        this._typed = "";
        this._asking = null;
      }
      const scoring = Boolean(entry && this._padScore) && !this._pick;
      const score = scoring
        ? {
            typed: this._typed,
            hint: this._typed ? scoreHint(entry, Number(this._typed), (key) => this._t(key)) : "",
            ready: scoreReady(entry, this._typed),
            ask: this._asking,
          }
        : null;
      const next = this._nextKey(view);
      // Home Assistant takes no fourth dart, and none counts after a bust: a tap sends none,
      // and the pad shows it. A bust takes no score either: only the next player or an undo.
      const state = (name) => this._state(name);
      const [full, bust] = [visitOver(state), visitBust(state)];
      // In Golf the last dart counts, so to keep an early one is as good a choice as to throw on.
      const kept = view.party?.kind === "golf" && view.party.visit.length > 0;
      Object.assign(this, { _visitFull: full, _visitBust: bust, _oneTap: full || kept });
      if (!this._oneTap) this._passed();
      // The question goes when the third dart comes: one tap is enough from then on.
      const confirm = this._oneTap && extra.confirm === "next" ? null : extra.confirm;
      const up = this._nextUp(view, next);
      return { dart: null, multiplier: this._multiplier, disabled, full, bust, scoreable: Boolean(entry), score, next, up, ...extra, confirm, ...base };
    }

    // What the button that ends the visit says: alone, nobody else throws next, and after the
    // dart that wins a leg, the next leg begins. Once the game is over, there is no button.
    _nextKey(view) {
      const game = view.practice ?? view.cricket ?? view.party ?? view.drill;
      const over = Number.isInteger(game?.winner) || game?.draw === true || game?.finished === true;
      if (over && !visitThrows(this._state("visit")).length) return null;
      if (game?.won === true) return "go_on";
      return view.drill || game?.scores?.length === 1 ? "next_turn" : "next_player";
    }

    // Who throws next, with the picture, for the button that ends the visit: only where the
    // integration knows it, and not after the dart that wins a leg.
    _nextUp(view, next) {
      const seat = next === "next_player" ? this._state("practice")?.attributes?.next_player : null;
      const game = view.practice ?? view.cricket ?? view.party;
      const score = Number.isInteger(seat) ? game?.scores?.find((item) => item.player === seat) : null;
      if (!score) return null;
      const ui = this._ui();
      const name = playerName(ui, score, true);
      return { name, picture: ui.avatar(name) };
    }

    // A score typed on the keypad goes in with what it takes besides itself.
    _scoreAction(action, value) {
      const entry = scoreEntry(gameView((name) => this._state(name)));
      if (!entry) return;
      if (action === "digit") {
        const typed = this._typed === "0" ? value : this._typed + value;
        if (Number(typed) <= 180) this._typed = typed;
        return;
      }
      if (action === "erase") {
        this._typed = this._typed.slice(0, -1);
        return;
      }
      // OK, and Enter on a keyboard with it, waits for a score that a visit scores: it is
      // off until then, and the pad takes no key that is off.
      const points = Number(this._typed);
      const answers = this._asking?.answers ?? {};
      if (action === "answer") answers[this._asking.ask] = Number(value);
      const next = scoreAnswer(entry, points, answers);
      if (next.ask) {
        this._asking = { ...next, answers };
        return;
      }
      this._call("homedarts", "enter_visit", { ...this._entryData(), ...next.data });
      this._typed = "";
      this._asking = null;
    }

    // What the pad shows of the darts of the visit, for any pad: the board instead of
    // the keys, zoomed in or not, and the darts where they are, the one being corrected
    // where the board saw it. A picked dart that left the visit is dropped.
    _padBase(darts) {
      if (this._pick && !darts.some((dart) => dart.dart === this._pick.dart)) this._pick = null;
      const board = this._padBoard;
      const pins = darts
        .filter((dart) => Number.isFinite(dart.x) && Number.isFinite(dart.y))
        .map((dart) => ({ x: dart.x, y: dart.y, seen: dart.dart === this._pick?.dart }));
      return { board, zoom: board ? this._padZoom : null, pins };
    }

    // A tap on a dart of the visit opens the pad to correct it; another tap closes it.
    _pickDart(dart) {
      if (this.preview) return;
      const shown = visitThrows(this._state("visit")).find((item) => item.dart === dart);
      this._pick =
        this._pick?.dart === dart || !shown ? null : { dart, multiplier: Math.min(Math.max(shown.multiplier, 1), 3) };
      this._adding = null;
      if (this._padBoard) this._padZoom = this._openZoom();
      this._update();
    }

    // A tap on the first empty dart of the visit opens the pad for a dart the cameras
    // missed; another tap closes it.
    _addDart() {
      if (this.preview) return;
      this._adding = this._adding === null ? visitThrows(this._state("visit")).length : null;
      this._pick = null;
      if (this._padBoard) this._padZoom = this._openZoom();
      this._update();
    }

    // Whether a tap on an empty dart adds one: with corrections on, in a game, while the
    // visit has room, holds only darts of its own, none of the bot or of an ended visit,
    // and nobody else enters its darts, neither the keypad nor the bot. Home Assistant
    // takes a single dart also with manual entry off. A visit that lost darts since the
    // pad opened, as one pulled, closes it.
    _addable(darts) {
      const view = gameView((name) => this._state(name));
      const visit = this._state("visit");
      const count = darts.length;
      const addable =
        Boolean(this._config.corrections) &&
        !this.preview &&
        view.mode !== "idle" &&
        Array.isArray(visit?.attributes?.throws) &&
        count < 3 &&
        darts.every((dart) => Number.isInteger(dart?.dart) && !dart.bot) &&
        !this._keypad() &&
        !botAtBoard(view);
      if (!addable || count < (this._adding ?? 0)) this._adding = null;
      return addable;
    }

    // The pad of a dart added by hand: the keys or the board, and Cancel.
    _addPad(count, base) {
      return { dart: null, add: count + 1, multiplier: this._multiplier, disabled: false, ...base };
    }

    // Where the board to tap opens: on a small screen, zoomed in on where the board saw
    // the dart being corrected; for darts entered by hand, the whole board.
    _openZoom() {
      const width = this.getBoundingClientRect().width;
      const small = Math.min(width, window.innerHeight) < PAD_SMALL;
      return this._pick && width > 0 && small ? this._zoomAt(this._pick.dart) : null;
    }

    // Zoomed in on a dart of the visit, the one being corrected or else the last one;
    // on the bull without a dart that has a position.
    _zoomAt(dart) {
      const darts = visitThrows(this._state("visit")).filter((item) => Number.isFinite(item.x) && Number.isFinite(item.y));
      const at = darts.find((item) => item.dart === dart) ?? (dart === undefined ? lastOf(darts) : null);
      if (dart !== undefined && !at) return null;
      return { scale: PAD_ZOOM, x: (at?.x ?? 0) * NORM, y: -(at?.y ?? 0) * NORM };
    }

    // Fingers on the board to tap: one aims with the loupe and sets the dart where it
    // lets go; a second finger turns aiming into zooming and moving the board. A mouse
    // clicks instead.
    _boardTouch(event) {
      if (event.pointerType === "mouse") return;
      const touches = this._touches;
      if (event.type === "pointerdown") {
        const svg = event.target.closest?.("svg.pad-board[data-pad='spot']");
        if (!svg) return;
        event.preventDefault();
        svg.setPointerCapture?.(event.pointerId);
        touches.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
        if (!this._gesture) {
          this._gesture = { svg, aim: event.pointerId, pinch: null };
          this._el.loupe.innerHTML = `<svg>${svg.innerHTML}</svg>`;
        } else if (touches.size === 2) {
          const [a, b] = [...touches.values()];
          const middle = { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 };
          this._gesture.aim = null;
          this._gesture.pinch = {
            distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
            scale: this._padZoom?.scale ?? 1,
            anchor: boardPoint(svg, middle, padViewBox(this._padZoom)),
          };
        }
        this._aim(event);
        return;
      }
      const gesture = this._gesture;
      if (!gesture || !touches.has(event.pointerId)) return;
      if (event.type === "pointermove") {
        touches.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
        if (gesture.pinch && touches.size === 2) this._pinch();
        else this._aim(event);
        return;
      }
      touches.delete(event.pointerId);
      if (event.type === "pointerup" && gesture.aim === event.pointerId) {
        const spot = boardSpot(gesture.svg, event, padViewBox(this._padZoom));
        this._touched = Date.now();
        this._endGesture();
        this._padAction("spot", spot);
      } else if (!touches.size) {
        this._endGesture();
      }
    }

    // The loupe above the aiming finger, which would hide the spot itself, or beside it
    // where there is no room above; it shows the board around the spot magnified.
    _aim(event) {
      const gesture = this._gesture;
      const loupe = this._el.loupe;
      const view = padViewBox(this._padZoom);
      const point = gesture.aim === event.pointerId ? boardPoint(gesture.svg, event, view) : null;
      loupe.hidden = !point;
      if (!point) return;
      const size = view.size / LOUPE_ZOOM;
      loupe.firstElementChild.setAttribute("viewBox", viewBoxText({ x: point[0] - size / 2, y: point[1] - size / 2, size }));
      const box = this._padFrame.getBoundingClientRect();
      const width = loupe.offsetWidth || 132;
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      const above = y - width - 24;
      const beside = x + 24 + width <= box.width ? x + 24 : x - 24 - width;
      const left = above >= 0 ? x - width / 2 : beside;
      loupe.style.left = `${Math.round(Math.min(Math.max(left, 0), Math.max(box.width - width, 0)))}px`;
      loupe.style.top = `${Math.round(above >= 0 ? above : Math.max(y - width / 2, 0))}px`;
    }

    // Two fingers zoom the board, and the spot between them stays between them.
    _pinch() {
      const { svg, pinch } = this._gesture;
      const [a, b] = [...this._touches.values()];
      const scale = Math.min(
        Math.max((pinch.scale * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) / pinch.distance, 1),
        PAD_ZOOM_MOST
      );
      const rect = svg.getBoundingClientRect();
      const pixels = Math.min(rect.width, rect.height) / (PAD_VIEW / scale);
      if (!pinch.anchor || !(pixels > 0)) return;
      const middle = { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
      this._padZoom =
        scale > 1.02
          ? {
              scale,
              x: pinch.anchor[0] - (middle.x - rect.left - rect.width / 2) / pixels,
              y: pinch.anchor[1] - (middle.y - rect.top - rect.height / 2) / pixels,
            }
          : null;
      svg.setAttribute("viewBox", viewBoxText(padViewBox(this._padZoom)));
    }

    _endGesture() {
      this._clearGesture();
      this._update();
    }

    _clearGesture() {
      this._gesture = null;
      this._touches.clear();
      this._el.loupe.hidden = true;
    }

    // A finger that aims on the board takes its time, and the pad looks after itself: the darts
    // around it go on, and the pad closes when somebody pulls them.
    _held() {
      return !this._gesture && super._held();
    }

    // Fingers on the board keep the pad as it is until they let go. A pad that closes or
    // shows its keys ends what the fingers did, which no longer reach it.
    _keepPad(pad) {
      if (this._gesture && pad?.board) return true;
      if (this._gesture) this._clearGesture();
      return false;
    }

    _padAction(action, value) {
      if (this.preview) return;
      const focus = this._padFocus(action);
      const pick = this._pick;
      const data = (extra) => ({ ...this._entryData(), ...extra });
      if (!pick && this._visitFull && ["bed", "spot"].includes(action)) return;
      if (this._visitBust && SCORE_KEYS.includes(action)) return;
      if (action === "multiplier") {
        if (pick) pick.multiplier = Number(value);
        else this._multiplier = Number(value);
      } else if (action === "bed" && pick) {
        this._call("homedarts", "correct_dart", data({ dart: pick.dart, segment: value }));
        this._pick = null;
      } else if (action === "bed") {
        this._call("homedarts", "throw_dart", data({ segment: value }));
        this._multiplier = 1;
        this._adding = null;
      } else if (action === "spot") {
        // The bed follows from the spot, in Home Assistant as on the board.
        if (!value) return;
        const [x, y] = value;
        this._call("homedarts", pick ? "correct_dart" : "throw_dart", data({ ...(pick ? { dart: pick.dart } : {}), x, y }));
        this._pick = null;
        this._adding = null;
      } else if (["digit", "erase", "enter", "answer"].includes(action)) {
        this._scoreAction(action, value);
      } else if (action === "board" || action === "keys" || action === "score") {
        this._padBoard = action === "board";
        this._padScore = action === "score";
        this._asking = null;
        this._padZoom = this._padBoard ? this._openZoom() : null;
      } else if (action === "zoom") {
        this._padZoom = padViewBox(this._padZoom).size < PAD_VIEW ? null : this._zoomAt(pick?.dart);
      } else if (action === "remove") {
        // Only the pad of a dart has the key.
        if (this._confirmed(action)) {
          this._call("homedarts", "remove_dart", data({ dart: pick.dart }));
          this._pick = null;
        }
      } else if (action === "cancel") {
        // The question after a score goes, and the score stays to be changed.
        if (this._asking) this._asking = null;
        else {
          this._pick = null;
          this._adding = null;
        }
      } else if (action === "next" ? this._passes() : this._confirmed(action)) {
        // Passing the turn before the visit is over and undoing the last one need a second tap.
        this._call("homedarts", action === "next" ? "next_player" : "undo_visit", data({}));
      }
      this._update();
      focus?.();
    }

  }

  return { CardBase, PadCard };
}
