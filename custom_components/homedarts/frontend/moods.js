/*
 * What a scoreboard goes by, in layers: the settings of its dashboard, over them what the people
 * at the board chose for all screens and for this one, and on top the mood of the evening. The
 * board keeps the first and the last of these choices (household.py), this browser the one of its
 * screen. Nothing changes the dashboard, so whoever takes a choice back has it as it was.
 */

import { hasOwn } from "./older-browsers.js";
import { keepHere, keptHere } from "./page.js";
import { momentsOf, TRICK_LEVELS } from "./showtime.js";

const isSwitch = (value) => typeof value === "boolean";
const anyOf = (...values) => (value) => values.includes(value);
const isText = (value) => typeof value === "string";

// What somebody can choose beside the dashboard, and what each can be, as household.py has it.
export const HOUSE_OPTIONS = {
  call_scores: isSwitch,
  call_checkouts: isSwitch,
  call_results: isSwitch,
  call_match: isSwitch,
  call_sayings: isSwitch,
  call_sounds: isSwitch,
  call_show: isSwitch,
  call_route: isSwitch,
  call_target: isSwitch,
  teasing: isSwitch,
  tension: isSwitch,
  moments_sound: isSwitch,
  call_darts: anyOf("off", "score", "bed"),
  moments: anyOf("full", "light", "off"),
  tricks: anyOf(...TRICK_LEVELS),
  caller_voice: isText,
  skin: isText,
};
// The settings of a skin, by its id. What each of them can be, the skin says itself (skins/settings.js).
export const SKIN_SETTINGS = /^skin_[a-z][a-z0-9-]{1,31}$/;
const SETTING = /^[a-z][a-z0-9_]{0,63}$/;
const isSetting = (value) => isSwitch(value) || isText(value) || Number.isFinite(value);
// And what is for one screen alone: whether the caller speaks there, and how loud.
const SCREEN_OPTIONS = { ...HOUSE_OPTIONS, caller: isSwitch, caller_volume: Number.isFinite };

// What a mood changes for the evening. Whoever has no use for something doesn't get it with a mood.
const isOff = (value) => value === false || value === "off";
export const EVENING_MOODS = {
  party: ({ tricks }) => ({ tricks: isOff(tricks) ? "off" : "party" }),
  calm: (config) => ({
    tricks: "off",
    moments: momentsOf(config) === "off" ? "off" : "light",
    ...Object.fromEntries(["moments_sound", "tension", "call_sounds", "call_show", "call_sayings"].map((name) => [name, false])),
  }),
  children: () => ({ teasing: false }),
};

function known(options, checks) {
  const right = ([name, value]) => {
    if (!SKIN_SETTINGS.test(name)) return hasOwn(checks, name) && checks[name](value) ? [[name, value]] : [];
    const settings = Object.entries(value ?? {}).filter(([id, one]) => SETTING.test(id) && isSetting(one));
    return settings.length ? [[name, Object.fromEntries(settings)]] : [];
  };
  return Object.fromEntries(Object.entries(options ?? {}).flatMap(right));
}

// One layer over another. Each setting of a skin lies there by itself: whoever chose one of them
// leaves the others as they are.
function laidOver(below, above) {
  const all = { ...below, ...above };
  for (const [name, settings] of Object.entries(above ?? {})) {
    if (settings && SKIN_SETTINGS.test(name)) all[name] = { ...below[name], ...settings };
  }
  return all;
}

const screenKey = (deviceId) => `homedarts-sound-${deviceId}`;

// What somebody chose for this screen alone, by its board.
export function screenChoices(deviceId) {
  try {
    return known(JSON.parse(keptHere(screenKey(deviceId)) ?? "{}"), SCREEN_OPTIONS);
  } catch {
    return {};
  }
}

// Every card of the board on the page follows at once; undefined takes a choice back.
export function chooseHere(deviceId, changes) {
  keepHere(screenKey(deviceId), JSON.stringify(laidOver(screenChoices(deviceId), changes)));
  window.dispatchEvent(new CustomEvent("homedarts-choices", { detail: deviceId }));
}

// The settings of a dashboard with everything that lies over them.
export function layered(dashboard, household, here) {
  const chosen = laidOver(laidOver(dashboard, known(household?.options, HOUSE_OPTIONS)), here);
  return { ...chosen, ...EVENING_MOODS[household?.mood]?.(chosen) };
}
