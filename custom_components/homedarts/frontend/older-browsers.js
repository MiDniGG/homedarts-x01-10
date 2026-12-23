/*
 * What the cards of HomeDarts do in a browser older than those they are made for
 * (docs/scoreboard.md#browsers): the calls that it lacks, and the styles rewritten as it
 * reads them. It knows nothing of the cards.
 */

// The cards run in every browser that loads them, also in one older than the browsers
// they are made for: the browser of an older Chromecast, for example, comes with its
// firmware and stays old, and Home Assistant Cast shows the scoreboard with it. Such a
// browser lacks the newer Object.hasOwn and Array.prototype.at, so the cards ask the
// older way (tests/frontend/browser-floor.test.mjs and old-browsers.test.mjs).
export function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

export function lastOf(list) {
  return list[list.length - 1];
}

// Container queries in an older browser ----------------------------------------------------
//
// The cards fit their text and their parts to the room they have, with container queries
// and container units, which came with Chrome 105, Safari 16 and Firefox 110. A browser
// before them skips both, such as that of an older Chromecast, whose browser comes with its
// firmware: there the scores of the scoreboard stayed as small as the text around them, a
// line in the middle of the TV (discussions #896 and #914). For such a browser the cards
// rewrite their styles once: a container unit becomes a share of a custom property that the
// card keeps at a hundredth of its container's size, and the rules of a container query
// apply below a container that the card marks while the query holds there.

export const containerQueries = () => globalThis.window?.CSS?.supports?.("container-type: inline-size") !== false;

// Such a browser knows no color-mix() either, which came with Chrome 111, Safari 16.2 and
// Firefox 113, and skips a colour made of one: a tapped dart of the visit kept the light
// grey of a button that the browser draws by itself, under light text. There a mix becomes
// the colour that weighs more in it: a light tint no tint at all, a strong one its colour.
export const colourMixes = () => globalThis.window?.CSS?.supports?.("color: color-mix(in srgb, red, blue)") !== false;

// Nor the dynamic viewport units (dvh), which came with Chrome 108, Safari 15.4 and Firefox
// 101. A value with one beside a custom property doesn't fall back to the vh before it: the
// browser reads such a value only when it draws the card and then drops it, the one before
// it too. A full-height scoreboard lost its height so, and its scores with it, which left
// the title and the visit on the TV (discussion #896). There a dvh becomes a vh.
const viewportUnits = () => globalThis.window?.CSS?.supports?.("height: 1dvh") !== false;
const VIEWPORT_UNIT = /(\d)[dsl](v(?:h|w|min|max))\b/g;

// The styles of a card as this browser reads them.
export function styles(css) {
  const plain = colourMixes() ? css : plainColours(css);
  const fixed = viewportUnits() ? plain : plain.replace(VIEWPORT_UNIT, "$1$2");
  return containerQueries() ? fixed : legacyCss(fixed);
}

// A value with container units as this browser reads it, for a style of the markup: there a
// container unit becomes a share of the size that the card keeps of its container.
export function containerUnits(value) {
  return containerQueries() ? value : legacyUnits(value);
}

function legacyUnits(text) {
  return text.replace(CONTAINER_UNIT, (_, number, unit) => `calc(${number} * ${CONTAINER_SHARES[unit]})`);
}

const plainStyles = new Map();
// The question of the plain colours that the cards keep for such a browser, which holds there.
const MIXES_NOT = "@supports not (color: color-mix(in srgb, red, blue))";

export function plainColours(css) {
  let plain = plainStyles.get(css);
  if (plain === undefined) {
    plain = unmixed(css.replace(CSS_COMMENT, "").replaceAll(MIXES_NOT, "@media all"));
    plainStyles.set(css, plain);
  }
  return plain;
}

function unmixed(text) {
  const start = text.indexOf("color-mix(");
  if (start < 0) return text;
  const open = start + "color-mix".length;
  const close = closingBracket(text, open);
  const [, first, second] = splitList(unmixed(text.slice(open + 1, close)));
  const share = (part) => /\s(\d*\.?\d+)%$/.exec(part)?.[1];
  const colour = (part) => part.replace(/\s+\d*\.?\d+%$/, "");
  const weight = share(first) ?? (share(second) === undefined ? 50 : 100 - Number(share(second)));
  return `${text.slice(0, start)}${colour(Number(weight) >= 50 ? first : second)}${unmixed(text.slice(close + 1))}`;
}

const CSS_COMMENT = /\/\*[\s\S]*?\*\//g;
const CONTAINER_UNIT = /(-?(?:\d*\.)?\d+)(cqi|cqw|cqh|cqb|cqmin|cqmax)\b/g;
const CONTAINER_WIDTH = "var(--ad-cqw, 1vw)";
const CONTAINER_HEIGHT = "var(--ad-cqh, 1vh)";
const CONTAINER_SHARES = {
  cqi: CONTAINER_WIDTH,
  cqw: CONTAINER_WIDTH,
  cqh: CONTAINER_HEIGHT,
  cqb: CONTAINER_HEIGHT,
  cqmin: `min(${CONTAINER_WIDTH}, ${CONTAINER_HEIGHT})`,
  cqmax: `max(${CONTAINER_WIDTH}, ${CONTAINER_HEIGHT})`,
};
const CONTAINER_TYPE = /(^|;)\s*container-type:\s*(inline-size|size)\s*(?=;|$)/;
const CONDITION_PART = /^\((min|max)-(width|height):\s*(\d*\.?\d+)(px|em)\)$/;

// The conditions of the container queries by their text, each with its mark (q0, q1, …)
// and its parts; and the selectors of the containers, which the card looks for.
const legacyQueries = new Map();
const legacyContainers = new Set();
const legacyStyles = new Map();

export function legacyCss(css) {
  let legacy = legacyStyles.get(css);
  if (legacy === undefined) {
    const plain = legacyUnits(css.replace(CSS_COMMENT, ""));
    // An element that matches the selector of a container only in a media query it fails
    // is no container, and the mark of one around it doesn't pass down.
    legacy = `* { --ad-container: none; }\n${legacyBlock(plain, [])}`;
    legacyStyles.set(css, legacy);
  }
  return legacy;
}

// Where the bracket at open closes, or the end of the text.
function closingBracket(text, open) {
  const [opening, closing] = text[open] === "{" ? "{}" : "()";
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === opening) depth += 1;
    else if (text[index] === closing && (depth -= 1) === 0) return index;
  }
  return text.length;
}

function legacyBlock(css, conditions) {
  let out = "";
  let at = 0;
  let open = css.indexOf("{");
  while (open >= 0) {
    const close = closingBracket(css, open);
    const head = css.slice(at, open).trim();
    const body = css.slice(open + 1, close);
    if (head.startsWith("@container")) out += legacyBlock(body, [...conditions, head.slice(10).trim()]);
    else if (/^@(?:media|supports)\b/.test(head)) out += `${head} {\n${legacyBlock(body, conditions)}}\n`;
    else if (head.startsWith("@")) out += `${head} {${body}}\n`;
    else out += legacyRule(head, body, conditions);
    at = close + 1;
    open = css.indexOf("{", at);
  }
  return out;
}

// A rule, below a container whose queries hold; a container also passes its size to its
// children and its pseudo-elements, whose container units are shares of it.
function legacyRule(selector, body, conditions) {
  const mark = conditions.length ? queryMark(conditions.join(" and ")) : null;
  const where = (list) => (mark ? markedSelectors(list, mark) : list);
  const type = CONTAINER_TYPE.exec(body)?.[2];
  if (!type) return `${where(selector)} {${body}}\n`;
  for (const one of splitList(selector)) legacyContainers.add(one);
  const size = type === "size";
  const children = splitList(selector)
    .map((one) => `${one} > *, ${one}::before, ${one}::after`)
    .join(", ");
  return (
    `${where(selector)} {${body.replace(CONTAINER_TYPE, "$1")}; --ad-container: ${type};${size ? " contain: size;" : ""} }\n` +
    `${where(children)} { --ad-cqw: var(--ad-cqw-own);${size ? " --ad-cqh: var(--ad-cqh-own);" : ""} }\n`
  );
}

function queryMark(condition) {
  if (!legacyQueries.has(condition)) {
    const parts = condition.split(/\s+and\s+/).map((part) => CONDITION_PART.exec(part.trim()));
    legacyQueries.set(condition, { mark: `q${legacyQueries.size}`, parts });
  }
  return legacyQueries.get(condition).mark;
}

// Whether the conditions of a query hold for a container: a height only for a container of
// both sizes; a condition the cards don't write never holds.
export function queryHolds(parts, box) {
  return parts.every((part) => {
    if (!part || (part[2] === "height" && box.height === null)) return false;
    const limit = Number(part[3]) * (part[4] === "em" ? box.em : 1);
    return part[1] === "min" ? box[part[2]] >= limit : box[part[2]] <= limit;
  });
}

// The parts of a list, such as the selectors of a rule or the arguments of a function,
// split at the commas outside of brackets.
function splitList(list) {
  const selectors = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    if (char === "," && depth === 0) {
      selectors.push(current.trim());
      current = "";
    } else current += char;
  }
  selectors.push(current.trim());
  return selectors;
}

// A selector as its compounds and the combinators between them: " ", ">", "+" or "~".
function selectorParts(selector) {
  const compounds = [];
  const combinators = [];
  let depth = 0;
  let current = "";
  let combinator = null;
  for (const char of selector) {
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    if (depth === 0 && /[\s>+~]/.test(char)) {
      if (current) {
        compounds.push(current);
        current = "";
        combinator = " ";
      }
      if (char.trim()) combinator = char;
    } else {
      if (combinator) combinators.push(combinator);
      combinator = null;
      current += char;
    }
  }
  compounds.push(current);
  return { compounds, combinators };
}

// A selector of a rule of a container query: its subject below a container that has the
// query's mark. The container can be any element above the subject, so the mark goes before
// each compound below a descendant combinator and onto each compound above the subject.
export function markedSelectors(list, mark) {
  const attribute = `[data-cq~="${mark}"]`;
  const marked = [];
  for (const selector of splitList(list)) {
    const { compounds, combinators } = selectorParts(selector);
    const write = (place, onto) =>
      compounds
        .map((compound, index) => {
          const own = `${index === place && !onto ? `${attribute} ` : ""}${compound}${index === place && onto ? attribute : ""}`;
          return index < combinators.length ? `${own}${combinators[index] === " " ? " " : ` ${combinators[index]} `}` : own;
        })
        .join("");
    compounds.forEach((compound, index) => {
      if (compound.startsWith(":host")) return;
      if (index === 0 || combinators[index - 1] === " ") marked.push(write(index, false));
      if (index < combinators.length && /[ >]/.test(combinators[index])) marked.push(write(index, true));
    });
  }
  return marked.join(", ");
}

// Keeps the sizes and the marks of a card's containers in a browser without container
// queries, after every change of its parts and of the size of a container.
export class LegacyContainers {
  constructor(root) {
    this.root = root;
    this.watched = new Set();
    this.pending = false;
    this.resized = new window.ResizeObserver(() => this.later());
    // A card drawn before it is on the page, or while it is hidden, has no sizes yet; its
    // own size tells when it has them.
    this.resized.observe(root.host);
    const changed = new window.MutationObserver(() => this.later());
    changed.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }

  // Once for all the changes of a moment, before the browser paints them.
  later() {
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      this.update();
    });
  }

  update() {
    const boxes = new Map();
    const selector = [...legacyContainers].join(", ");
    for (const element of selector ? this.root.querySelectorAll(selector) : []) {
      const style = window.getComputedStyle(element);
      const type = style.getPropertyValue("--ad-container").trim();
      if (type !== "size" && type !== "inline-size") continue;
      const across = (start, end) => parseFloat(style[start]) + parseFloat(style[end]);
      boxes.set(element, {
        width: element.clientWidth - across("paddingLeft", "paddingRight"),
        height: type === "size" ? element.clientHeight - across("paddingTop", "paddingBottom") : null,
        em: parseFloat(style.fontSize),
      });
    }
    for (const element of this.watched) if (!boxes.has(element)) this.resized.unobserve(element);
    for (const element of boxes.keys()) if (!this.watched.has(element)) this.resized.observe(element);
    this.watched = new Set(boxes.keys());
    for (const [element, box] of boxes) {
      let across = null;
      let down = null;
      for (let above = element.parentElement; above && (across === null || down === null); above = above.parentElement) {
        const outer = boxes.get(above);
        if (outer && across === null) across = outer.width;
        if (outer && down === null && outer.height !== null) down = outer.height;
      }
      const share = (name, size) =>
        size === null ? element.style.removeProperty(name) : element.style.setProperty(name, `${size / 100}px`);
      share("--ad-cqw-own", box.width);
      share("--ad-cqh-own", box.height);
      share("--ad-cqw", across);
      share("--ad-cqh", down);
      const marks = [...legacyQueries.values()].filter((query) => queryHolds(query.parts, box)).map((query) => query.mark);
      if (element.getAttribute("data-cq") !== marks.join(" ")) element.setAttribute("data-cq", marks.join(" "));
    }
  }
}
