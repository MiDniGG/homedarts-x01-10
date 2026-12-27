/*
 * The settings of a skin: what its author offers, what a dashboard stored of them, and the
 * words that a skin brings in one language or in many.
 */

export function wordsOf(value, language) {
  const words = typeof value === "string" ? value : (value?.[language] ?? value?.en);
  // Whatever else an author wrote there is no word to show.
  return ["string", "number"].includes(typeof words) ? String(words) : "";
}

// The name of a skin: in another language where it has none in this one, or else its id.
export const nameIn = ({ id, name }, language) =>
  wordsOf(name, language) || Object.values(Object(name)).find((one) => one && typeof one === "string") || id;

// Whether a stored value is one that the setting allows (still).
const ALLOWED = {
  select: (setting, value) => setting.values.some((item) => item.value === value),
  switch: (_, value) => typeof value === "boolean",
  number: ({ min, max }, value) => Number.isFinite(value) && value >= min && value <= max,
  text: (_, value) => typeof value === "string",
  color: (_, value, color) => color(value) !== null,
};

// What Home Assistant keeps of a choice (household.py), and so the page "Sound & show".
const LONGEST = 200;
const isKept = (value) => typeof value === "boolean" || Number.isFinite(value) || (typeof value === "string" && value.length <= LONGEST);

// What is wrong with a setting as its author wrote it, or null.
export function settingFault(setting) {
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(setting?.id ?? "")) return "needs an id of lower-case letters, digits and _, 64 at most";
  if (!Object.keys(ALLOWED).includes(setting.type)) return `has a type that this HomeDarts doesn't know: ${setting.type}`;
  if (!wordsOf(setting.label, "en")) return "needs a label";
  if (setting.type === "select" && !(Array.isArray(setting.values) && setting.values.every((item) => isKept(item?.value)))) {
    return `needs its values, each a text of at most ${LONGEST} letters, a number, true or false`;
  }
  if (setting.type === "number" && !(setting.min < setting.max)) return "needs min and max";
  // Any text can be a color here: only a browser knows them all.
  if (!isKept(setting.default) || !ALLOWED[setting.type](setting, setting.default, () => setting.default)) {
    return "needs a default that it allows";
  }
  return null;
}

// What somebody can set of a skin, for a page that shows it in this language: each setting by itself,
// so that whatever is wrong with one costs its own row.
export function rowsOf(settings, stored, color, language) {
  return settings.flatMap((setting) => {
    try {
      const { id, type, min, max, unit, step = 1, values = [] } = setting;
      const option = ({ value, label }) => ({ value, label: wordsOf(label, language) || value });
      const row = { id, type, label: wordsOf(setting.label, language), value: settingsOf([setting], stored, color)[id] };
      return [{ ...row, min, max, step, unit: wordsOf(unit, language), options: type === "select" ? values.map(option) : [] }];
    } catch {
      return [];
    }
  });
}

// The value of each setting by its id: what is stored, where it is allowed, else the default.
// `color` turns the name of a color of the theme into one that CSS knows.
export function settingsOf(settings, stored, color) {
  const values = settings.map((setting) => {
    const own = stored?.[setting.id];
    const value = ALLOWED[setting.type](setting, own, color) ? own : setting.default;
    return [setting.id, setting.type === "color" ? (color(value) ?? value) : value];
  });
  return Object.freeze(Object.fromEntries(values));
}
