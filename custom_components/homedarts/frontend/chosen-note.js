/*
 * A note in the settings of the scoreboard card and of the automatic dashboard: what somebody
 * chose for all screens on the page "Sound & show" is stronger than they are, so a change of them
 * would seem to do nothing. One tap takes those choices back. Without any, the note is empty.
 */

import { SKIN_SETTINGS } from "./moods.js";
import { homedartsDevices, resolveKeys, entityIndex } from "./entities.js";
import { escapeHtml, fill, translate } from "./texts.js";
import { VOICE_CSS } from "./voice-picker.js";

export const CHOSEN_FIELD_TYPE = "homedarts_chosen";
export const CHOSEN_FIELD_ELEMENT = `ha-form-${CHOSEN_FIELD_TYPE}`;

export function chosenElements(Base) {
  class ChosenNote extends Base {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this.shadowRoot.addEventListener("click", ({ target }) => target.closest("button") && this._back());
    }

    set hass(hass) {
      this._hass = hass;
      this._draw();
    }

    set context(context) {
      this._context = context;
      this._draw();
    }

    get _device() {
      return this._context?.device || homedartsDevices(this._hass)[0];
    }

    get _options() {
      const { practice } = resolveKeys(entityIndex(this._hass, this._device), { practice: "sensor.practice_remaining" });
      return this._hass.states[practice]?.attributes.household?.options ?? {};
    }

    _back() {
      const options = Object.fromEntries(Object.keys(this._options).map((name) => [name, null]));
      return this._hass.callWS({ type: "homedarts/set_household", device_id: this._device, options });
    }

    _draw() {
      if (!this._hass) return;
      const t = (key) => translate(this._hass, key);
      // The settings of a look go by its name here.
      const names = [...new Set(Object.keys(this._options).map((name) => t(SKIN_SETTINGS.test(name) ? "skin" : name)))];
      const said = names.join(", ");
      if (said === this._said) return;
      this._said = said;
      // A form leaves room for each of its fields, but none for one that shows nothing.
      this.style.display = names.length ? "" : "none";
      this.shadowRoot.innerHTML = names.length
        ? `<style>${VOICE_CSS}</style><div class="box" role="status"><p>${escapeHtml(fill(t("chosen_over"), { names: said }))}</p>` +
          `<div class="row"><button type="button">${escapeHtml(t("chosen_back"))}</button></div></div>`
        : "";
    }
  }

  return { [CHOSEN_FIELD_ELEMENT]: ChosenNote };
}
