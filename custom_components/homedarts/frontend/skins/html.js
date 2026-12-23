/*
 * The HTML of a skin: the tag ui.html, which makes every value safe that is put into it, and
 * the way in which what shows is brought up to date with it.
 */

// HTML that a skin made with ui.html or ui.raw. A plain text is never taken for it, as the name
// of a player can be `<b>`.
export class Html {
  constructor(html) {
    this.html = html;
    Object.freeze(this);
  }

  toString() {
    return this.html;
  }
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeText = (text) => String(text ?? "").replace(/[&<>"']/g, (char) => ESCAPES[char]);

// The texts of a template with quotes around every attribute that its author left without, and
// where each value goes: into the text, into a tag or into the value of an attribute. A name
// with a space would otherwise end an attribute without quotes, and what follows would be
// another one, such as an event handler.
const read = new WeakMap();
function placesOf(parts) {
  if (read.has(parts)) return read.get(parts);
  const places = [];
  let at = "text";
  // After the = of an attribute, before its value.
  let value = false;
  const texts = parts.map((part, index) => {
    let text = "";
    for (let place = 0; place < part.length; place += 1) {
      const char = part[place];
      if (at === "text") {
        if (part.startsWith("<!--", place)) at = "comment";
        else if (char === "<" && (/[a-z/!]/i.test(part[place + 1] ?? "a"))) at = "tag";
      } else if (at === "comment") {
        if (part.startsWith("-->", place)) at = "text";
      } else if (at === "tag") {
        if (value && !/\s/.test(char)) {
          value = false;
          if (char === '"' || char === "'") at = char;
          else if (char !== ">") {
            at = "bare";
            text += '"';
          }
        } else if (char === "=") value = true;
        if (char === ">" && at === "tag") at = "text";
      } else if (at === "bare") {
        const closed = char === "/" && part[place + 1] === ">";
        if (closed || char === ">" || /\s/.test(char)) {
          text += '"';
          at = char === ">" ? "text" : "tag";
        }
      } else if (char === at) at = "tag";
      text += char;
    }
    if (index === parts.length - 1) return text;
    if (value) {
      value = false;
      at = "bare";
      text += '"';
    }
    places.push(["text", "tag", "comment"].includes(at) ? at : "value");
    return text;
  });
  // Which of the places had something in it, and which had `undefined`.
  const made = { texts, places, filled: new Set(), blank: new Set() };
  read.set(parts, made);
  return made;
}

// The end of a template before one of its values, as its author wrote it: what else was put in,
// such as the name of a player, is left out.
function before({ texts }, index) {
  const text = texts.slice(0, index + 1).join("…").replace(/\s+/g, " ");
  return text.slice(Math.max(text.lastIndexOf("<"), text.length - 60, 0));
}

const nothing = (value) => value === undefined || (Array.isArray(value) && value.length > 0 && value.every(nothing));

// The places of the templates that had `undefined` in them. A field that only some games have is
// something in those; one that is nothing in every game has a wrong name.
const blank = [];
export const blanks = {
  list: () => blank.filter(({ made, index }) => !made.filled.has(index)).map(({ made, index }) => before(made, index)),
  clear: () => blank.splice(0),
};

// ui.html and ui.raw. `hint` tells the author of the skin what is no error and yet not meant.
export function templates(hint) {
  const look = (made, index, value) => {
    if (!nothing(value)) {
      made.filled.add(index);
      if (Number.isNaN(value)) hint(`NaN was put into HTML, after: ${before(made, index)}`);
    } else if (!made.blank.has(index)) {
      made.blank.add(index);
      blank.push({ made, index });
      hint(`undefined was put into HTML, after: ${before(made, index)}`);
    }
  };
  const put = (value, place) => {
    if (value === null || value === undefined || value === false) return "";
    if (Array.isArray(value)) return value.map((item) => put(item, place)).join("");
    if (value instanceof Html) return place === "value" ? escapeText(value.html) : value.html;
    if (typeof value === "string" && place === "text" && /^\s*<[a-z][^>]*>/i.test(value)) {
      hint(`a text with tags shows as text, unless ui.html is before it: ${value.trim().slice(0, 40)}`);
    }
    return escapeText(value);
  };
  return {
    html(parts, ...values) {
      if (!Array.isArray(parts?.raw)) {
        throw new TypeError("ui.html is a tag: write ui.html`<b>${text}</b>` and not ui.html(text)");
      }
      const made = placesOf(parts);
      const { texts, places } = made;
      values.forEach((value, index) => look(made, index, value));
      return new Html(values.reduce((text, value, index) => text + put(value, places[index]) + texts[index + 1], texts[0]));
    },
    raw: (html) => new Html(String(html ?? "")),
  };
}

// What shows, brought up to date ----------------------------------------------------------
//
// Elements that are the same stay, so a transition runs, an animation goes on and a picture
// isn't loaded again; `data-key` ties one to a thing, such as a player, wherever it moves.

// The attributes that a skin said last for an element. One changes only when the skin says
// something new, so what somebody did to it stays, such as an opened <details>, and so do the
// marks of an older browser's containers (older-browsers.js).
const said = new WeakMap();
const attributesOf = (element) => new Map([...element.attributes].map((item) => [item.name, item]));
const saidOf = (element) => said.get(element) ?? attributesOf(element);

function remember(node) {
  if (node.nodeType !== 1) return;
  said.set(node, attributesOf(node.cloneNode(false)));
  for (const child of node.children) remember(child);
}

const keyOf = (node) => (node.nodeType === 1 ? node.getAttribute("data-key") : null);
// Whether an element of an SVG would lose a length or a shape that the skin gave it, such as the
// `cx` of a circle. Some versions of Safari then write to the console that `cx=""` is no length,
// with every update, so another element takes its place.
const SHAPES = /^(?:[cr][xy]?|d[xy]?|[xy][12]?|width|height|points|transform|viewBox|rotate|textLength|pathLength)$/;
const loses = (live, next) =>
  live.namespaceURI === "http://www.w3.org/2000/svg" &&
  [...saidOf(live).keys()].some((name) => SHAPES.test(name) && !next.hasAttribute(name));
const alike = (live, next) =>
  live.nodeType === next.nodeType &&
  live.nodeName === next.nodeName &&
  live.namespaceURI === next.namespaceURI &&
  keyOf(live) === keyOf(next) &&
  !loses(live, next);
const stands = (node, before) => Boolean(node.compareDocumentPosition(before) & 4);

function setAttributes(live, next) {
  const known = saidOf(live);
  const wanted = attributesOf(next);
  for (const name of known.keys()) if (!wanted.has(name)) live.removeAttribute(name);
  for (const [name, { namespaceURI, value }] of wanted) {
    if (known.get(name)?.value === value) continue;
    if (namespaceURI) live.setAttributeNS(namespaceURI, name, value);
    else live.setAttribute(name, value);
  }
  said.set(live, wanted);
}

// Brings the children of `live` to those of `next`, whose nodes it may take.
export function bringUpToDate(live, next) {
  const wanted = [...next.childNodes];
  const keys = new Set(wanted.map(keyOf).filter((key) => key !== null));
  // The live ones by their keys, before the first of them moves.
  const keyed = keys.size ? new Map([...live.children].map((child) => [keyOf(child), child])) : null;
  let at = live.firstChild;
  for (const want of wanted) {
    // A thing that is gone goes first, so that what stood after it is found in its place.
    while (at && keyOf(at) !== null && !alike(at, want) && !keys.has(keyOf(at))) {
      const gone = at;
      at = at.nextSibling;
      gone.remove();
    }
    let have = at;
    if (have && alike(have, want)) at = at.nextSibling;
    else {
      const other = keyOf(want) === null ? undefined : keyed.get(keyOf(want));
      // One that stands before `at` is in its place already and belongs to another of that key.
      have = other && alike(other, want) && other.parentNode === live && !(at === null || stands(other, at)) ? other : want;
      live.insertBefore(have, at);
    }
    if (have === want) remember(want);
    else if (have.nodeType !== 1) {
      if (have.data !== want.data) have.data = want.data;
    } else {
      setAttributes(have, want);
      if (have.nodeName === "TEMPLATE") have.innerHTML = want.innerHTML;
      else bringUpToDate(have, want);
    }
  }
  while (at) {
    const gone = at;
    at = at.nextSibling;
    gone.remove();
  }
}

// The same for HTML as text. In a <template>, nothing of it loads or runs before it shows.
export function render(element, html) {
  if (!(html instanceof Html)) throw new TypeError("ui.render takes HTML of ui.html");
  const next = document.createElement("template");
  next.innerHTML = html.html;
  bringUpToDate(element, next.content);
}
