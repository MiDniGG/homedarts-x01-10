/*
 * The settings of a skin: what its author offers, what a dashboard stored of them, and the
 * words that a skin brings in one language or in many.
 */

export const wordsOf = (value, language) =>
  typeof value === "string" ? value : String(value?.[language] ?? value?.en ?? "");

// Whether a stored value is one that the setting allows (still).
const ALLOWED = {
  select: (setting, value) => setting.values.some((item) => item.value === value),
  switch: (_, value) => typeof value === "boolean",
  number: ({ min, max }, value) => Number.isFinite(value) && value >= min && value <= max,
  text: (_, value) => typeof value === "string",
  color: (_, value, color) => color(value) !== null,
};

// What is wrong with a setting as its author wrote it, or null.
export function settingFault(setting) {
  if (!/^[a-z][a-z0-9_]*$/.test(setting?.id ?? "")) return "needs an id of lower-case letters, digits and _";
  if (!(setting.type in ALLOWED)) return `has a type that this HomeDarts doesn't know: ${setting.type}`;
  if (!wordsOf(setting.label, "en")) return "needs a label";
  if (setting.type === "select" && !Array.isArray(setting.values)) return "needs its values";
  if (setting.type === "number" && !(setting.min < setting.max)) return "needs min and max";
  // Any text can be a color here: only a browser knows them all.
  if (!ALLOWED[setting.type](setting, setting.default, () => setting.default ?? null)) {
    return "needs a default that it allows";
  }
  return null;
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
