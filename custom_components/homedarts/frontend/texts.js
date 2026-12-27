/*
 * The words, numbers and dates of the cards in the language and the formats of Home Assistant.
 *
 * The texts are one module per language in text/, a small file for its translators. The
 * integration joins them with the cards (card_bundle.py), so a card never meets the texts of
 * another version.
 */

import en from "./text/en.js";
import de from "./text/de.js";
import es from "./text/es.js";
import fr from "./text/fr.js";
import nl from "./text/nl.js";
import { hasOwn } from "./older-browsers.js";

// Colour names of Home Assistant's colour picker; they follow the theme.
const THEME_COLORS = new Set([
  "primary",
  "accent",
  "red",
  "pink",
  "purple",
  "deep-purple",
  "indigo",
  "blue",
  "light-blue",
  "cyan",
  "teal",
  "green",
  "light-green",
  "lime",
  "yellow",
  "amber",
  "orange",
  "deep-orange",
  "brown",
  "light-grey",
  "grey",
  "dark-grey",
  "blue-grey",
  "black",
  "white",
]);

// Every language of the cards, English first: its file in text/ has the keys of
// text/en.js in their order (docs/development.md#translations).
export const TEXT = { en, de, es, fr, nl };

// The card speaks Home Assistant's language, also in a regional variant such as "es-419"
// or "de-CH"; a language without card texts reads English.
const LANGUAGES = Object.keys(TEXT);
export function language(hass) {
  const own = String(hass?.locale?.language || hass?.language || "en").toLowerCase();
  return LANGUAGES.find((lang) => own === lang || own.startsWith(`${lang}-`)) ?? "en";
}

// Texts that a page gets later, by language, such as the titles of the tricks.
export function learn(more) {
  for (const [lang, texts] of Object.entries(more)) Object.assign(TEXT[lang], texts);
}

// Every language has every key; an unknown key reads as itself.
export const translate = (hass, key) => TEXT[language(hass)][key] ?? key;

// "{name} requires {remaining}" with its values.
export const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));

// The words of a connection chip's state, by the device class of its entity, as Home
// Assistant shows them; a missing link reads as Home Assistant's Unavailable or Unknown.
const CHIP_WORDS = {
  connectivity: { on: "chip_connected", off: "chip_disconnected" },
  running: { on: "chip_running", off: "chip_not_running" },
  switch: { on: "chip_on", off: "chip_off" },
};
const CHIP_MISSING = { unavailable: "chip_unavailable", unknown: "chip_unknown" };

// A connection chip's class and accessible name. The class draws its dot: filled while
// the entity is on, a ring while it is off, a dash while it is unavailable or unknown,
// so the colour isn't the only sign; the name, "<label>: <state>", says the state.
// An entity of the registry without a state yet, such as right after a reload, is
// unknown: the chip doesn't claim that the link is off.
export function chipState(t, label, state = "unknown", words) {
  const missing = state === "unavailable" || state === "unknown";
  const on = state === "on";
  const word = missing ? CHIP_MISSING[state] : CHIP_WORDS[words][on ? "on" : "off"];
  return {
    cls: on ? "on" : missing ? "off unavailable" : "off",
    name: fill(t("chip_state"), { label, state: t(word) }),
  };
}

// The caller speaks the card's language, in Home Assistant's regional variant where it has one.
export function voiceLanguage(hass) {
  const lang = language(hass);
  const own = String(hass?.locale?.language || hass?.language || "");
  return own.toLowerCase().startsWith(lang) ? own : lang;
}

// Home Assistant asks for card forms without hass. The last hass a card saw, or
// the page language that Home Assistant sets, stands in for it.
export let pageHass = null;
export function keepPageHass(hass) {
  pageHass = hass;
}
const pageLanguage = () =>
  language(pageHass ?? { language: globalThis.document?.documentElement?.lang || "en" });
export const pageText = (key) => TEXT[pageLanguage()][key] ?? key;

export const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// Card options reach the style only as real colours, never as url() or broken values.
// Colour names of Home Assistant's picker, such as "primary" or "red", follow the theme.
// A theme variable counts only without a fallback: the browser accepts anything there,
// images too. Escapes could hide a url().
export function cssColor(value, fallback) {
  if (typeof value !== "string") return fallback;
  if (THEME_COLORS.has(value)) return `var(--${value}-color)`;
  if (/^var\(--[\w-]+\)$/.test(value)) return value;
  if (/\\|url|image|src\(|var\(/i.test(value)) return fallback;
  return globalThis.CSS?.supports?.("color", value) ? value : fallback;
}

// Formatting ------------------------------------------------------------------

// Intl formatters are expensive to build, so every locale and option set keeps one.
const formatters = new Map();
export function formatter(kind, locale, options) {
  const key = JSON.stringify([kind, locale, options]);
  let cached = formatters.get(key);
  if (!cached) {
    cached = kind === "date" ? new Intl.DateTimeFormat(locale, options) : new Intl.NumberFormat(locale, options);
    formatters.set(key, cached);
  }
  return cached;
}

// Number formats of the user profile, as Home Assistant maps them to locales.
const NUMBER_LOCALES = {
  comma_decimal: ["en-US", "en"],
  decimal_comma: ["de", "es", "it"],
  space_comma: ["fr", "sv", "cs"],
  quote_decimal: ["de-CH"],
  system: undefined,
};

export function formatNumber(hass, value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  const locale = hass?.locale || {};
  const options = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  if (locale.number_format === "none") {
    return formatter("number", "en-US", { ...options, useGrouping: false }).format(value);
  }
  const target = hasOwn(NUMBER_LOCALES, locale.number_format)
    ? NUMBER_LOCALES[locale.number_format]
    : locale.language || hass?.language;
  return formatter("number", target, options).format(value);
}

// "45 %" in German, "45%" in English, as Home Assistant writes percentages.
const PERCENT_SPACE = ["cs", "de", "fi", "fr", "sk", "sv"];
export function formatPercent(hass, value, digits = 0) {
  const number = formatNumber(hass, value, digits);
  if (number === "–") return number;
  return `${number}${PERCENT_SPACE.includes(hass?.locale?.language ?? hass?.language) ? " " : ""}%`;
}

// The 12- or 24-hour clock of the user profile; by default, that of the language.
const clocks = new Map();
function amPm(locale, language) {
  const format = locale.time_format ?? "language";
  const key = `${format}|${language}`;
  if (!clocks.has(key)) {
    let twelve = format === "12";
    if (format === "language" || format === "system") {
      // Only "system" follows the browser; never fall back to it for the language.
      const lang = format === "language" ? language || "en" : undefined;
      twelve = new Date("January 1, 2023 22:00:00").toLocaleString(lang).includes("10");
    }
    clocks.set(key, twelve);
  }
  return clocks.get(key);
}

// The order of the numbers of a date in the user profile's date format.
const DATE_ORDERS = { DMY: ["day", "month", "year"], MDY: ["month", "day", "year"], YMD: ["year", "month", "day"] };
// Half a year: up to there, a day and a month without their year name one day only.
const WITHOUT_YEAR = 183 * 86400000;

// Day, month and time like "26.09., 14:05", or day, month and year like "26.09.2026" for a
// moment more than half a year ago, where the year tells more than the time of the day and
// takes no more room. In the server's or the browser's time zone, with the date in the order
// of the user profile, as Home Assistant writes numeric dates.
export function formatDateTime(hass, time) {
  const moment = new Date(time);
  if (Number.isNaN(moment.getTime())) return "";
  const locale = hass?.locale || {};
  const language = locale.language || hass?.language;
  const twelve = amPm(locale, language);
  const server = hass?.config?.time_zone;
  const clock = { hour: twelve ? "numeric" : "2-digit", minute: "2-digit", hourCycle: twelve ? "h12" : "h23" };
  const format = formatter("date", locale.date_format === "system" ? undefined : language, {
    day: "2-digit",
    month: "2-digit",
    ...(Date.now() - moment.getTime() > WITHOUT_YEAR ? { year: "numeric" } : clock),
    ...(server && locale.time_zone !== "local" ? { timeZone: server } : {}),
  });
  if (!hasOwn(DATE_ORDERS, locale.date_format)) return format.format(moment);
  // The language's separators stay; day, month and year take the places of the profile's order.
  const parts = format.formatToParts(moment);
  const numbers = new Map(parts.map((part) => [part.type, part.value]));
  const order = DATE_ORDERS[locale.date_format].filter((type) => numbers.has(type));
  let next = 0;
  return parts.map((part) => (order.includes(part.type) ? numbers.get(order[next++]) : part.value)).join("");
}

// The time and the day as a clock shows them, in the server's or the browser's time zone.
export function formatClock(hass, moment) {
  const locale = hass?.locale || {};
  const language = locale.language || hass?.language;
  const twelve = amPm(locale, language);
  const server = hass?.config?.time_zone;
  const zone = server && locale.time_zone !== "local" ? { timeZone: server } : {};
  return {
    time: formatter("date", language, {
      hour: twelve ? "numeric" : "2-digit",
      minute: "2-digit",
      hourCycle: twelve ? "h12" : "h23",
      ...zone,
    }).format(moment),
    day: formatter("date", language, { weekday: "long", day: "numeric", month: "long", ...zone }).format(moment),
  };
}

// Documentation ---------------------------------------------------------------

// The documentation website, in English and in German under de/.
const DOCUMENTATION = "https://dennis-otto.github.io/homedarts-for-autodarts";

export const documentation = ([en, de]) => `${DOCUMENTATION}/${pageLanguage() === "de" ? de : en}`;
