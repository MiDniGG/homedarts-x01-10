/*
 * The colors of a skin: seven, which the card carries on to everything that it shows, see
 * OWN_COLOURS_CSS of styles.js.
 */

// The names of the interface, and the properties of the card.
const PROPERTIES = {
  background: "--ad-own-background",
  text: "--ad-own-text",
  muted: "--ad-own-secondary",
  line: "--ad-own-line",
  accent: "--ad-own-accent",
  tile: "--ad-own-tile",
  tileText: "--ad-own-tile-text",
};
export const COLORS = Object.keys(PROPERTIES);

const supported = (property, value) => window.CSS.supports(property, value);

// Whether a value names a place other than this Home Assistant: a picture from there would
// tell its server who plays when, and be missing without the internet. An escape could hide one.
function leavesHome(value) {
  if (value.includes("\\")) return true;
  const addresses = value.match(/(?:[a-z][a-z0-9+.-]*:)?\/\/[^\s"')]+/gi) ?? [];
  return addresses.some((address) => new URL(address, window.location.href).origin !== window.location.origin);
}

// `color` takes a color of CSS and nothing that hides in one, and reads the name of a color of
// the theme, such as red, as that. Here red is red.
function plainColor(value, color) {
  const read = color(value);
  if (read === null || value.startsWith("var(")) return read;
  return supported("color", value) ? value : null;
}

// Those of the colors that the card can take, by their properties; `hint` hears of the others.
export function readColors(colors, color, hint) {
  const properties = {};
  for (const [name, value] of Object.entries(colors ?? {})) {
    if (value === undefined || value === null) continue;
    const read = {
      background: () => (supported("background", value) && !leavesHome(value) ? value : null),
    }[name] ?? (() => plainColor(value, color));
    const taken = name in PROPERTIES && typeof value === "string" ? read() : null;
    if (taken !== null) properties[PROPERTIES[name]] = taken;
    else if (!(name in PROPERTIES)) hint(`colors.${name} is none of the colors: ${COLORS.join(", ")}`);
    else hint(`colors.${name} is no ${name === "background" ? "background without an address on the internet" : "color"}: ${value}`);
  }
  const ground = properties[PROPERTIES.background];
  const pattern = ground !== undefined && !supported("color", ground);
  if (pattern && !properties[PROPERTIES.tile]) {
    hint("colors.background is a pattern without colors.tile, the calm ground that the texts of the card need on it");
  }
  return { properties, pattern };
}

// What lies around a scene: by the texts of the skin and the ground that they stand on, or by
// one of them alone, else by the dashboard. `bright` says how bright a color is.
export function schemeOf({ properties, pattern }, dark, bright) {
  const { text, tileText, tile, background } = PROPERTIES;
  const read = (property) => (property in properties ? bright(properties[property]) : null);
  const words = read(text in properties ? text : tileText);
  const ground = read(pattern ? tile : background);
  if (words === null && ground === null) return dark ? "dark" : "light";
  return (words ?? 0.5) > (ground ?? 0.5) ? "dark" : "light";
}

export function paint(card, { properties, pattern }, scheme) {
  for (const property of Object.values(PROPERTIES)) {
    if (property in properties) card.style.setProperty(property, properties[property]);
    else card.style.removeProperty(property);
  }
  const { board } = card._el;
  board.classList.toggle("patterned", pattern && PROPERTIES.tile in properties);
  // The pictures of the games take the accent, see GAME_PICTURES_CSS.
  board.classList.toggle("tinted", PROPERTIES.accent in properties);
  // The fields of a form follow the ground that they stand on.
  board.style.colorScheme = Object.keys(properties).length ? scheme : "";
}
