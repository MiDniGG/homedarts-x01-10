/*
 * The pages of "Sound & show": what somebody at the board changes with a tap, what the evening
 * is to be like, and what holds for good. Each gets the sheet, which knows the card and what is
 * chosen, and gives HTML; the taps come back to the sheet by `data-do`, the fields by their name.
 */

import { DEMO } from "./demo.js";

export const MOOD_ICONS = { usual: "🎯", party: "🎉", calm: "🤫", children: "🧒" };
const EFFECTS = ["call_sounds", "call_show", "teasing", "tension", "moments_sound"];
const CALLS = ["call_scores", "call_checkouts", "call_results", "call_match"];
const LOW_VISION = ["call_route", "call_target"];
// The options of each page that can hold for one screen alone.
export const PAGE_OPTIONS = {
  voice: ["caller_voice"],
  sayings: ["call_sayings"],
  effects: ["moments", "tricks", ...EFFECTS],
  look: ["skin"],
  calls: [...CALLS, "call_darts", ...LOW_VISION],
};
// Why somebody who tried a look didn't see it.
const MISSED = ["failed", "loading", "standard"];
const RUNS = { good: "#43a047", fair: "#fb8c00", poor: "#e53935" };

const pressed = (on) => `aria-pressed="${on}"`;
const heading = (words, small = "") => `<h3>${words}${small ? ` <small>${small}</small>` : ""}</h3>`;

function choices(sheet, name, values, chosen) {
  const option = (value) =>
    `<label class="choice"><input type="radio" name="${name}" value="${value}" data-key="${name} ${value}"${value === chosen ? " checked" : ""}>` +
    `<span>${sheet.t(`${name}_${value}`)}</span></label>`;
  return `<div role="radiogroup" aria-label="${sheet.t(name)}">${values.map(option).join("")}</div>`;
}

const switches = (sheet, names, config) =>
  names
    // An option of another release has no words here.
    .filter((name) => name in config)
    .map(
      (name) =>
        `<label class="choice switch"><span>${sheet.t(name)}</span>` +
        `<input type="checkbox" role="switch" name="${name}" data-key="${name}"${config[name] === true ? " checked" : ""}></label>`
    )
    .join("");

function home(sheet) {
  const { aloud, bound, household, may, admin } = sheet;
  const { mood } = household;
  const speaks = sheet.speaks;
  const volume = sheet.volume;
  // Nothing speaks on this device, and the words say what helps.
  const mute = sheet.mute ? `<p class="note">${sheet.t("caller_no_voice_hint")}</p>` : "";
  const now =
    `<section>${heading(sheet.t("sound_here"))}<div class="now">` +
    `<button type="button" class="big" data-do="caller" data-key="caller" ${pressed(speaks)}>${speaks ? "🔊" : "🔇"} ${sheet.t(speaks ? "sound_caller_on" : "sound_caller_off")}</button>` +
    `<button type="button" class="big step" data-do="volume" data-value="-10" data-key="softer" aria-label="${sheet.t("sound_softer")}">−</button>` +
    `<button type="button" class="big step" data-do="volume" data-value="10" data-key="louder" aria-label="${sheet.t("sound_louder")}">+</button></div>` +
    `<div class="level"><small id="volume">${sheet.t("sound_volume")}</small><progress max="${sheet.tools.loudest}" value="${volume}" aria-labelledby="volume"></progress><small>${sheet.percent(volume)}</small></div>` +
    `${speaks ? `<p class="words">${sheet.playing()}</p>` : ""}${aloud ? `<p class="note">${sheet.t("sound_aloud", { names: aloud })}</p>` : ""}${mute}</section>`;
  const tile = (name) => {
    const on = name === (mood ?? "usual");
    return (
      `<button type="button" class="big mood" data-do="mood" data-value="${name}" data-key="mood ${name}" ${pressed(on)}${bound && !on ? " disabled" : ""}>` +
      `<b>${MOOD_ICONS[name]} ${sheet.t(`sound_${name}`)}</b><small>${sheet.t(`sound_${name}_hint`)}</small></button>`
    );
  };
  const tonight =
    `<section>${heading(sheet.t("sound_tonight"), sheet.t("sound_all_screens"))}<div class="moods">${Object.keys(MOOD_ICONS).map(tile).join("")}</div>` +
    `<p class="words">${sheet.t("sound_ends")}${mood === "children" ? ` ${sheet.t("sound_children_stay")}` : ""}</p></section>`;
  const row = (icon, page, name, value, opens = may) =>
    `<button type="button" class="row" data-do="open" data-value="${page}" data-key="open ${page}"${opens ? "" : " disabled"}>` +
    `<span aria-hidden="true">${icon}</span><span><b>${name}</b><small>${value}</small></span><span aria-hidden="true">${opens ? "›" : "🔒"}</span></button>`;
  const rows =
    row("🎙️", "voice", sheet.t("caller_voice"), sheet.voiceName()) +
    row("💬", "sayings", sheet.t("caller_sayings"), sheet.sayingsWords()) +
    row("✨", "effects", sheet.t("sound_effects"), sheet.momentsWords()) +
    row("🎨", "look", sheet.t("skin"), sheet.lookName()) +
    row("📣", "calls", sheet.t("sound_calls"), sheet.callsWords(CALLS)) +
    row("📻", "speakers", sheet.t("caller_speaker"), sheet.speakersWords(), admin);
  const everybody = admin
    ? `<label class="choice switch"><span>${sheet.t("sound_everybody")}<small>${sheet.t("sound_everybody_hint")}</small></span>` +
      `<input type="checkbox" role="switch" name="everybody" data-key="everybody"${household.everybody ? " checked" : ""}></label>`
    : "";
  const reset = sheet.chosen
    ? `<button type="button" class="pill end" data-do="reset" data-key="reset">${sheet.t(sheet.sure ? "sound_reset_sure" : "sound_reset")}</button>`
    : "";
  return (
    now +
    tonight +
    `<section>${heading(sheet.t("sound_always"))}<div class="rows">${rows}</div>${may ? "" : `<p class="words">🔒 ${sheet.t("sound_locked")}</p>`}${everybody}</section>` +
    reset
  );
}

function where(sheet) {
  const half = (everywhere, key) =>
    `<button type="button" data-do="where" data-value="${everywhere}" data-key="where ${everywhere}" ${pressed(sheet.everywhere === everywhere)}>${sheet.t(key)}</button>`;
  return `<div class="where">${half(true, "sound_everywhere")}${half(false, "sound_only_here")}</div>`;
}

function effects(sheet) {
  const config = sheet.lasting();
  const sample = !sheet.samples ? "" : `<button type="button" class="pill" data-do="surprise" data-key="surprise">▶ ${sheet.t("sound_show_one")}</button>`;
  return (
    where(sheet) +
    `<section>${heading(sheet.t("moments_section"))}${choices(sheet, "moments", ["full", "light", "off"], config.moments)}</section>` +
    `<section>${heading(sheet.t("tricks"))}<p class="words">${sheet.t("tricks_helper")}</p>${choices(sheet, "tricks", ["party", "normal", "rare", "off"], config.tricks)}${sample}</section>` +
    `<section>${switches(sheet, EFFECTS, config)}</section>`
  );
}

function calls(sheet) {
  const config = sheet.lasting();
  return (
    where(sheet) +
    `<section>${switches(sheet, CALLS, config)}</section>` +
    `<section>${heading(sheet.t("sound_low_vision"))}<h3>${sheet.t("call_darts")}</h3>${choices(sheet, "call_darts", ["off", "score", "bed"], config.call_darts)}${switches(sheet, LOW_VISION, config)}</section>`
  );
}

// The standard look with the example of a game, as the scoreboard draws it. It is no file, so that
// it has the colors that everybody sees here.
function standard(sheet) {
  const { scores, visit, worth, checkout } = DEMO.practice.attributes;
  const words = (x, y, size, text, more = "") => `<text x="${x}" y="${y}" font-size="${size}"${more}>${text}</text>`;
  const side = ({ name, remaining, average }, place) => {
    const x = 170 + 300 * place;
    return (
      `<rect class="${place ? "tile" : "at"}" x="${x - 144}" y="58" width="288" height="216" rx="14"/>` +
      words(x, 94, 26, name) +
      words(x, 192, 104, remaining, ' font-weight="800" letter-spacing="-4"') +
      (place ? "" : words(x, 230, 28, checkout, ' class="accent"')) +
      words(x, 260, 18, `Ø ${sheet.average(average)}`, ' class="muted"')
    );
  };
  const dart = (bed, place) => `<rect class="tile" x="${26 + 151 * place}" y="288" width="141" height="48" rx="12"/>${words(96 + 151 * place, 319, 22, bed)}`;
  return (
    `<svg class="drawn" viewBox="12 6 616 346" aria-hidden="true">${words(26, 38, 24, "501", ' style="text-anchor: start"')}` +
    `<rect class="line" x="506" y="18" width="108" height="28" rx="14"/>${scores.map(side).join("")}` +
    `${[...visit, "–"].map(dart).join("")}<rect class="at" x="479" y="288" width="135" height="48" rx="12"/>${words(546, 319, 24, worth.value, ' class="accent"')}</svg>`
  );
}

// What the chosen look lets somebody set. Its words are those of its author, of any length.
const SETTING_FIELDS = {
  select: ({ options, value }, named, sheet) =>
    `<select ${named}>${options.map((one, place) => `<option value="${place}"${one.value === value ? " selected" : ""}>${sheet.html(one.label)}</option>`).join("")}</select>`,
  number: ({ min, max, step, value }, named, sheet) =>
    `<input type="range" min="${sheet.html(min)}" max="${sheet.html(max)}" step="${sheet.html(step)}" value="${value}" ${named}>`,
  text: ({ value }, named, sheet) => `<input type="text" maxlength="200" value="${sheet.html(value)}" ${named}>`,
  color: ({ value }, named, sheet) => `<input type="color" value="${sheet.hex(value)}" ${named}>`,
};

function settings(sheet, name) {
  const field = (row) => {
    const named = `data-setting="${row.id}" data-key="setting ${row.id}"`;
    const words = sheet.html(row.label);
    if (row.type === "switch") {
      return `<label class="choice switch"><span>${words}</span><input type="checkbox" role="switch" ${named}${row.value ? " checked" : ""}></label>`;
    }
    const now = row.type === "number" ? ` <output>${sheet.html(sheet.number(row.value, row))}</output>` : "";
    return `<label class="setting"><span>${words}${now}</span>${SETTING_FIELDS[row.type](row, named, sheet)}</label>`;
  };
  const fields = sheet.rows.map(field).join("");
  return fields && `<div class="settings" role="group" aria-label="${sheet.t("look_settings", { name })}">${fields}</div>`;
}

function look(sheet) {
  const chosen = sheet.lasting().skin ?? "standard";
  const tile = ({ id, name, about, author, picture, trouble }) => {
    const missed = !trouble && MISSED.includes(sheet.missed[id]) ? sheet.missed[id] : null;
    const run = missed ? null : sheet.runs(id);
    // A picture that doesn't load leaves the name in its place.
    const plain = `<div class="plain" aria-hidden="true"${picture ? " hidden" : ""}>${sheet.html(name)}</div>`;
    const shown = picture ? `<img src="${sheet.html(picture)}" alt="" loading="lazy">${plain}` : plain;
    return (
      `<div class="look${id === chosen ? " chosen" : ""}">${id === "standard" ? standard(sheet) : shown}` +
      `<label class="choice"><input type="radio" name="skin" value="${sheet.html(id)}" data-key="skin ${sheet.html(id)}"${id === chosen ? " checked" : ""}${trouble ? " disabled" : ""}><b>${sheet.html(trouble ?? name)}</b></label>` +
      (about ? `<p class="words">${sheet.html(about)}</p>` : "") +
      (author ? `<p class="words">${sheet.t("sound_by", { author })}</p>` : "") +
      (run ? `<p class="words run" style="--run: ${RUNS[run]}">${sheet.t(`sound_run_${run}`)}</p>` : "") +
      (missed ? `<p class="words">${sheet.t(`sound_missed_${missed}`)}</p>` : "") +
      (id === chosen ? settings(sheet, name) : "") +
      (trouble ? "" : `<button type="button" class="pill" data-do="try" data-value="${sheet.html(id)}" data-key="try ${sheet.html(id)}">▶ ${sheet.t("sound_try")}</button>`) +
      `</div>`
    );
  };
  const more = sheet.admin ? `<a class="pill" data-key="more" href="${sheet.moreLooks}" target="_blank" rel="noreferrer">${sheet.t("skin_more")}</a>` : "";
  return `${where(sheet)}<section class="looks${sheet.rows.length ? " set" : ""}">${sheet.looks().map(tile).join("")}</section>${more}`;
}

// The voice, the sayings and the speakers are the fields of the editors, below what a page draws
// (sheet.js). The sayings are the board's, for all of its screens; a dashboard can only turn them
// off. The speakers are the board's as well.
const sayings = (sheet) => (sheet.lasting().call_sayings === false ? `<section>${switches(sheet, ["call_sayings"], { call_sayings: false })}</section>` : "");

export const SOUND_PAGES = {
  home: { title: "sound_open", draw: home },
  voice: { title: "caller_voice", draw: where },
  sayings: { title: "caller_sayings", draw: sayings },
  effects: { title: "sound_effects", draw: effects },
  look: { title: "skin", draw: look, wide: true },
  calls: { title: "sound_calls", draw: calls },
  speakers: { title: "caller_speaker", draw: () => "" },
};
