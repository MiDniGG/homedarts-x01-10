/*
 * The building blocks of the cards: the styles that several of them share and their icons
 * (docs/development.md#ui-building-blocks). The styles of one card alone are in its own file.
 */

import { GOLD, STATUS_COLORS } from "./board.js";

// Icons -----------------------------------------------------------------------

// Building blocks: the icons of the cards, lines in the colour of their text.
const ICON_PATHS = {
  edit: "M4 20l1.2-4.8L15.6 4.8a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L8.8 18.8z M13.8 6.6l3.6 3.6",
  details: "M9 5l7 7-7 7",
  expand: "M6 9l6 6 6-6",
  undo: "M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
};
// A cue says what a tap does: a pencil edits, an arrow opens the details, a curved arrow
// undoes. At the top right of a tile, or inline after the words of a control that looks
// like text.
export const cueHtml = (kind, inline = false) =>
  `<svg class="cue ${kind}${inline ? " inline" : ""}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS[kind]}"/></svg>`;
export const EDIT_ICON = cueHtml("edit");
export const UNDO_CUE = cueHtml("undo");
// The arrow of the undo, apart from its words, which screen readers say alone.
export const UNDO_ICON = `<span class="undo-icon" aria-hidden="true">↶</span>`;

// Styles ----------------------------------------------------------------------

// Building block, segmented control: buttons that switch the view of a card, one at a
// time, such as the heatmap's mode, whose darts, the period or the pad's keys and board.
const SEGMENTED_CSS = `
  .segmented {
    display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; border-radius: 999px;
    background: color-mix(in srgb, var(--ad-text) 6%, var(--ad-own-tile, transparent));
  }
  .segmented button {
    font: inherit; font-size: 12px; font-weight: 600; padding: 4px 10px; border: 0; border-radius: 999px;
    cursor: pointer; color: var(--ad-muted-text); background: none; white-space: nowrap;
  }
  .segmented button[aria-pressed="true"] { color: #fff; background: var(--ad-accent-fill); }
  /* Finger-sized at a touch screen. */
  @media (any-pointer: coarse) { .segmented button { min-height: 40px; } }
`;

// The colours that a part makes of its text colour, its secondary text and its accent.
// Coloured text is mixed with the text colour: darker on light themes, lighter on dark ones,
// so it stays readable on both. A part can have colours of its own (OWN_COLOURS_CSS): where
// the property `own` has one for its text, all of its text takes that, as no mix with it is
// known to be readable on what lies below.
const mixedColours = (own = "") => {
  const words = (mix) => (own ? `var(${own}, ${mix})` : mix);
  const mixed = (colour, share) => words(`color-mix(in srgb, ${colour} ${share}%, var(--ad-text, #212121))`);
  return `
    --ad-ok-text: ${mixed(STATUS_COLORS.ready, 65)};
    --ad-error-text: ${mixed(STATUS_COLORS.problem, 75)};
    --ad-warn-text: ${mixed(STATUS_COLORS.takeout, 45)};
    --ad-gold-text: ${mixed(GOLD, 45)};
    /* The accent as text on the card, and as a fill under white text: the theme's
       primary colour alone is too light for both on a light card. */
    --ad-accent-text: ${mixed("var(--ad-accent)", 60)};
    --ad-accent-fill: ${own ? "var(--ad-own-fill, " : ""}color-mix(in srgb, var(--ad-accent) 70%, #000)${own ? ")" : ""};
    /* Secondary text that stays readable on tinted tiles. */
    --ad-muted-text: color-mix(in srgb, var(--ad-secondary) 80%, var(--ad-text, #212121));
    /* The tint a control takes under a pointer, and when it is pressed. */
    --ad-hover: color-mix(in srgb, var(--ad-text, #212121) 7%, transparent);
    --ad-press: color-mix(in srgb, var(--ad-text, #212121) 14%, transparent);`;
};
// The same in a browser older than the floor of the cards (docs/scoreboard.md#browsers), which
// knows no color-mix(): a property made of one is void there, and its text loses its colour.
// Plain colours keep it readable, without the fine tints.
const plainOf = (selector, own = "") => {
  const words = (colour) => (own ? `var(${own}, ${colour})` : colour);
  return `@supports not (color: color-mix(in srgb, red, blue)) {
    ${selector} {
      --ad-ok-text: ${words(STATUS_COLORS.ready)};
      --ad-error-text: ${words(STATUS_COLORS.problem)};
      --ad-warn-text: var(--ad-text, #212121);
      --ad-gold-text: var(--ad-text, #212121);
      --ad-accent-text: ${words("var(--ad-accent)")};
      ${own ? "--ad-own-fill: var(--ad-own-accent); --ad-accent-fill: var(--ad-own-fill, var(--ad-accent));" : "--ad-accent-fill: var(--ad-accent);"}
      --ad-muted-text: var(--ad-secondary);
      --ad-hover: rgba(127, 127, 127, .12);
      --ad-press: rgba(127, 127, 127, .24);
    }
  }`;
};

export const BASE_CSS = `
  /* The colours of the text and the lines, by which every rule names them. */
  :host, ha-card {
    --ad-text: var(--primary-text-color); --ad-secondary: var(--secondary-text-color); --ad-line: var(--divider-color);
  }
  :host {
    display: block;${mixedColours()}
    /* How long a change of state takes, and how it moves: quick, and calm at its end. */
    --ad-fast: 150ms;
    --ad-slow: 240ms;
    --ad-ease: cubic-bezier(.2, .7, .2, 1);
  }
  ${plainOf(":host")}
  [hidden] { display: none !important; }
  /* Read by assistive technology, not shown. */
  .visually-hidden {
    position: absolute !important; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0;
    overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap;
  }
  /* Windows High Contrast shows no background colours: pressed buttons get an outline. */
  @media (forced-colors: active) {
    [aria-pressed="true"], [aria-checked="true"] { outline: 3px solid Highlight; outline-offset: -3px; }
  }
  /* A setup: its darts, then the score they leave. */
  .setup { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: center; }
  .setup .leave { font-weight: 700; color: var(--ad-secondary); white-space: nowrap; }
  /* Clipped corners without a scroll container of its own, so sticky parts stick to the page. */
  ha-card { overflow: hidden; overflow: clip; height: 100%; }
  .root { container-type: inline-size; height: 100%; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  /* Building block, switch with words: an icon and its name in a pill, filled while it is
     on, finger-sized at a touch screen: the caller and the keypad. */
  .caller-toggle, .keypad-toggle {
    display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; cursor: pointer;
    font: inherit; font-size: clamp(12px, 1.5cqi, 18px); font-weight: 600; color: var(--ad-muted-text);
    border: 1px solid var(--ad-line, rgba(127,127,127,.4)); background: var(--ad-own-tile, none);
  }
  :is(.caller-toggle, .keypad-toggle)[aria-pressed="true"] {
    color: #fff; background: var(--ad-accent-fill); border: 1px solid var(--ad-accent-fill);
  }
  .keypad-toggle { flex: 0 0 auto; touch-action: manipulation; --mdc-icon-size: 1.3em; }
  @media (any-pointer: coarse) { .keypad-toggle { min-height: 40px; } }
  .title {
    font-size: 16px; font-weight: 600; color: var(--ad-text);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  /* Building block, status: a glowing dot and its words, never the shape of a button. It
     is as wide as the longest words it takes during a game, its dot and words at its end,
     so nothing beside it moves while they change. On a card narrower than that, its words
     wrap instead of running over the edge. */
  .pill {
    display: inline-grid; justify-items: end; align-items: center; flex-shrink: 0; max-width: 100%; min-height: 28px;
    font-size: 12px; font-weight: 600;
    color: color-mix(in srgb, var(--ad-status) 45%, var(--ad-text, #212121));
    transition: color .4s;
  }
  .pill > span { grid-area: 1 / 1; display: inline-flex; align-items: center; gap: 8px; }
  .pill > span::before {
    content: ""; width: 8px; height: 8px; border-radius: 50%;
    background: var(--ad-status); box-shadow: 0 0 8px var(--ad-status);
  }
  .pill::after { content: attr(data-widest); grid-area: 1 / 1; padding-inline-start: 16px; visibility: hidden; }
  /* Building block, hint: the words of a tooltip in a bubble over the card, after a tap. */
  .hint-bubble {
    position: absolute; z-index: 5; max-width: min(260px, calc(100% - 16px)); padding: 6px 10px; border-radius: 8px;
    font-size: 12px; font-weight: 600; line-height: 1.35; text-align: center; pointer-events: none;
    color: var(--card-background-color, #fff); background: color-mix(in srgb, var(--ad-text, #212121) 90%, transparent);
    box-shadow: 0 4px 14px rgba(0, 0, 0, .3); transition: opacity var(--ad-fast) var(--ad-ease);
  }
  @starting-style { .hint-bubble { opacity: 0; } }
  .section-label {
    font-size: 11px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase;
    color: var(--ad-accent-text);
  }
  .muted { font-size: 11px; color: var(--ad-muted-text); }
  /* No word alone on a line: titles and labels balance their lines, text avoids orphans. */
  .title, .section-label, th { text-wrap: balance; }
  .muted, .pad-hint, .lobby-hint, .hint, .empty-hint { text-wrap: pretty; }
  /* Building block, cue: what a tap on a tile does, at its top right: a pencil edits, an
     arrow opens the details; inline after the words of a control that looks like text.
     The pencil turns to the accent while its tile is being edited. */
  .cue {
    position: absolute; top: 6px; right: 6px; width: 14px; height: 14px; overflow: visible; pointer-events: none;
    fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
    color: var(--ad-muted-text);
  }
  .cue.inline { position: static; display: inline-block; width: .9em; height: .9em; margin-left: .3em; vertical-align: -.1em; }
  .picked .cue { color: var(--ad-accent-text); }
  /* A link that opens more below it turns its arrow up once open. */
  .cue.expand { transition: transform .2s; }
  [aria-expanded="true"] > .cue.expand { transform: rotate(180deg); }
  /* Building block, tile: a static one is a tinted area without a frame; one a tap edits
     or opens has a frame, which the pointer lights up, and a cue. */
  .tappable { position: relative; border: 1px solid var(--ad-line, rgba(127,127,127,.3)); }
  @media (hover: hover) { .tappable:not(:disabled):hover { border-color: var(--ad-accent); } }
  /* Building block, tag: a label such as a bed of a route, framed but never filled like a
     button; the one that comes next is tinted and bold. */
  .bed { border-radius: 8px; font-weight: 700; color: var(--ad-accent-text); border: 1px solid var(--ad-accent); }
  .bed:first-child { font-weight: 800; background: color-mix(in srgb, var(--ad-accent) 16%, transparent); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px;
    font: inherit; font-size: 12px; color: var(--ad-secondary); cursor: pointer;
    border: 1px solid var(--ad-line, rgba(127,127,127,.25)); background: none;
  }
  .chip::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--chip, #9e9e9e); }
  .chip.on { --chip: ${STATUS_COLORS.ready}; }
  /* Beside the colour, the shape says the state, 7 px wide so the text never moves: a
     filled dot while a link is up, a ring while it is down, a dash while it is unavailable
     or unknown. Ring and dash are borders, which High Contrast keeps; it gets the dot too. */
  .chip.off::before {
    box-sizing: border-box; background: none; border: 1.5px solid var(--ad-secondary);
  }
  .chip.off.unavailable::before { height: 0; border-width: 2px 0 0; border-radius: 1px; }
  @media (forced-colors: active) { .chip.on::before { forced-color-adjust: none; background: CanvasText; } }
  .chip.alert { --chip: ${STATUS_COLORS.problem}; color: var(--ad-error-text); }
  /* A finger needs about 36 px, more than a mouse pointer. */
  @media (any-pointer: coarse) { .chip { min-height: 40px; } }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; }
  .controls button, button.action {
    flex: 1 1 auto; min-height: 40px; padding: 0 14px; border-radius: 12px; cursor: pointer;
    font: inherit; font-size: 13px; font-weight: 600; color: var(--ad-text);
    border: 1px solid var(--ad-line, rgba(127,127,127,.3)); background: none;
    transition: background .2s, border-color .2s, color .2s;
  }
  :is(.controls button, button.action).primary {
    color: #fff; background: var(--ad-accent-fill); border-color: var(--ad-accent-fill);
  }
  :is(.controls button, button.action).primary.stop { background: none; color: var(--ad-accent-text); }
  /* Building block, control: every button answers. A mouse sees what it can click, a
     finger feels its press, a keyboard sees where it is; a disabled one fades, and the
     second tap a button asks for, to confirm, is red wherever it is. */
  button:not(:disabled) { cursor: pointer; }
  @media (hover: hover) {
    button:not(:disabled):hover { background-image: linear-gradient(var(--ad-hover), var(--ad-hover)); }
  }
  button:not(:disabled):active {
    background-image: linear-gradient(var(--ad-press), var(--ad-press)); transform: scale(.97);
  }
  button:disabled { opacity: .45; cursor: default; }
  :host button.confirm { color: #fff; background: ${STATUS_COLORS.problem}; border-color: ${STATUS_COLORS.problem}; }
  :is(button, [tabindex]):focus-visible { outline: 2px solid var(--ad-accent); outline-offset: 2px; }
  /* Building block, motion: a change of state glides, what appears as a whole fades in from
     a little below, and a device that asks for less motion gets none. Parts drawn anew
     with every tap do not fade in, or they would flicker. */
  button, .tappable {
    transition: background-color var(--ad-fast) var(--ad-ease), border-color var(--ad-fast) var(--ad-ease),
      color var(--ad-fast) var(--ad-ease), box-shadow var(--ad-fast) var(--ad-ease),
      opacity var(--ad-fast) var(--ad-ease), transform var(--ad-fast) var(--ad-ease);
  }
  .appear { transition: opacity var(--ad-slow) var(--ad-ease), transform var(--ad-slow) var(--ad-ease); }
  @starting-style { .appear { opacity: 0; transform: translateY(6px); } }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      transition-duration: 0s !important; animation-duration: 0s !important; animation-iteration-count: 1 !important;
    }
    button:not(:disabled):active { transform: none; }
  }
  svg { display: block; width: 100%; height: 100%; overflow: visible; }
  .number {
    font-size: 22px; font-weight: 700; line-height: 1; text-anchor: middle; dominant-baseline: central;
    pointer-events: none;
  }
  .note { font-weight: 800; color: var(--ad-secondary); }
  .note.won { color: var(--ad-ok-text); }
  /* "(Bot)" stays where a narrow place cuts a name. */
  .bot-name { display: inline-flex; max-width: 100%; vertical-align: bottom; white-space: nowrap; }
  .bot-name > :first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .bot-name > :last-child { flex: none; margin-inline-start: .28em; }
  /* In a narrow column of Cricket, it stands below the name, as a long name has two lines too. */
  .cricket .bot-name { flex-wrap: wrap; justify-content: center; }
  /* The bot that adapts speeds up or slackens. */
  .bot-trend { font-size: .7em; vertical-align: .12em; }
  .bot-trend.up { color: var(--ad-ok-text); }
  .bot-trend.down { color: var(--ad-error-text); }
  .note.bust { color: var(--ad-error-text); }
  .note.rethrow { color: var(--ad-warn-text); }
  .message { padding: 18px; color: var(--ad-secondary); }
  /* The picture of the person a player is linked to. */
  .avatar {
    display: inline-block; flex-shrink: 0; width: 1.25em; height: 1.25em; margin-right: .35em;
    border-radius: 50%; object-fit: cover; vertical-align: -.2em;
    background: color-mix(in srgb, var(--ad-text) 10%, transparent);
  }
  ${SEGMENTED_CSS}
  /* Building block, link: a control that looks like text, with an arrow after it, which
     opens the details of what it names. */
  .link {
    display: inline-flex; align-items: center; padding: 0; border: 0; background: none;
    font: inherit; font-size: 13px; font-weight: 600; color: var(--ad-accent-text); text-align: start;
  }
  @media (hover: hover) { .link:not(:disabled):hover { text-decoration: underline; background-image: none; } }
  .link:not(:disabled):active { background-image: none; opacity: .7; }
  @media (any-pointer: coarse) { .link { min-height: 40px; } }
  /* What opens its details with a tap underlines its words under a mouse. */
  @media (hover: hover) { :is(.metric, .system-info, .camera-name):hover .opens { text-decoration: underline; } }
`;

// Building block, own colours: seven colours that the scoreboard can be given in place of
// those of the theme, on its element or above it: --ad-own-background, --ad-own-text,
// --ad-own-secondary and --ad-own-line, the --ad-own-accent, and the --ad-own-tile with the
// --ad-own-tile-text that lies on it. Everything of the scoreboard follows: its header, the
// darts, the keypad and the notices, each a tile where one is given, so that they stay
// readable whatever the background is. The colours of the status stay. Without them, every
// one of these rules has the value that the theme gives it. The --ad-card-accent is the
// accent of the card's settings.
const OWN_SECONDARY = "var(--ad-own-secondary, var(--ad-own-text, var(--secondary-text-color)))";
const OWN_TILES =
  ":is(.pill, .caller-toggle, .keypad-toggle, .lobby-toggle, .fullscreen-toggle, .page-button, .awake-hint, .voice-hint, .banner, .dart, .sum, .pad button, .pad .segmented)";
// The colours of the text on a part that is such a tile.
export const tileWords = (selector) => `
  ${selector} {
    --ad-own-words: var(--ad-own-tile-text, var(--ad-own-text));
    --ad-text: var(--ad-own-words, var(--primary-text-color));
    --ad-secondary: var(--ad-own-tile-text, ${OWN_SECONDARY});${mixedColours("--ad-own-words")}
  }
  ${plainOf(selector, "--ad-own-words")}`;
export const OWN_COLOURS_CSS = `
  :host { --ad-accent: var(--ad-card-accent); }
  /* The overlay of a stream has colours of its own already, on its stage. */
  .scoreboard:not(.overlay) {
    --ad-text: var(--ad-own-text, var(--primary-text-color));
    --ad-secondary: ${OWN_SECONDARY};
    --ad-line: var(--ad-own-line, var(--divider-color));
    --ad-accent: var(--ad-own-accent, var(--ad-card-accent));
    /* White text lies on it, whatever accent is given. */
    --ad-own-fill: color-mix(in srgb, var(--ad-own-accent) 50%, #000);${mixedColours("--ad-own-text")}
    color: var(--ad-own-text, inherit); background: var(--ad-own-background, none);
  }
  ${plainOf(".scoreboard:not(.overlay)", "--ad-own-text")}
  ${tileWords(`.scoreboard:not(.overlay) ${OWN_TILES}`)}
  /* The words of the status lie on a tile a little larger than they are, so that nothing moves
     with it; the dot keeps the colour of the status. */
  .scoreboard .pill > span {
    border-radius: 6px; background: var(--ad-own-tile, none); box-shadow: 0 0 0 5px var(--ad-own-tile, transparent);
  }
  .scoreboard:not(.overlay) .pill {
    color: var(--ad-own-words, color-mix(in srgb, var(--ad-status) 45%, var(--ad-text, #212121)));
  }
`;

// Building block, balanced grid: tiles in as many columns as fit, in rows as even as they
// can be, four tiles as two by two rather than three and one; a shorter last row stands
// in the middle, or its last tile fills it. A grid says how many tiles it has with a
// class such as "balanced n4"; beyond eight tiles it fills its rows as they come. The
// widths are those of the card, whose padding the tiles do not get.
export function balancedCss(selector, min, gap, padding, most = 8) {
  const rules = [];
  for (let count = 2; count <= most; count += 1) {
    for (let fit = 1; fit <= count; fit += 1) {
      const rows = Math.ceil(count / fit);
      const columns = Math.ceil(count / rows);
      const from = fit === 1 ? 0 : fit * min + (fit - 1) * gap + padding;
      const to = fit === count ? 0 : (fit + 1) * min + fit * gap + padding - 0.02;
      const query = [from && `(min-width: ${from}px)`, to && `(max-width: ${to}px)`].filter(Boolean).join(" and ");
      const grid = `${selector}.balanced.n${count}`;
      const last = count - (rows - 1) * columns;
      const free = columns - last;
      let place = "";
      if (free > 0 && free % 2 === 0) place = ` ${grid} > :nth-child(${count - last + 1}) { grid-column-start: ${free / 2 + 1}; }`;
      else if (free > 0) place = ` ${grid} > :last-child { grid-column: ${last} / -1; }`;
      rules.push(`  @container ${query} { ${grid} { grid-template-columns: repeat(${columns}, minmax(0, 1fr)); }${place} }`);
    }
  }
  return rules.join("\n");
}

// The pad that corrects a dart of the visit, on the live card and the scoreboard: the
// keys, or the board to tap with its loupe.
export const PAD_CSS = `
  .pad { font-size: clamp(14px, 1.8cqi, 22px); }
  .pad { display: grid; gap: clamp(6px, 1cqi, 12px); }
  .pad-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pad-head .section-label { flex: 1; min-width: 8em; }
  .pad button {
    min-height: 48px; padding: 0 10px; border-radius: 12px; font: inherit; font-weight: 700; cursor: pointer;
    touch-action: manipulation; color: var(--ad-text);
    border: 2px solid var(--ad-line, rgba(127,127,127,.3));
    background: color-mix(in srgb, var(--ad-text) 5%, var(--ad-own-tile, transparent));
  }
  .pad button:disabled { opacity: .4; cursor: default; }
  .pad button[aria-pressed="true"] {
    color: #fff; background: var(--ad-accent-fill); border-color: var(--ad-accent-fill);
  }
  /* The letter as the beds have it, and below it what it stands for. */
  .pad .multiplier { display: grid; align-content: center; justify-items: center; min-width: 56px; padding: 0 4px; line-height: 1.1; }
  .pad .multiplier small { font-size: max(.62em, 11px); font-weight: 600; }
  .pad .zoom {
    display: grid; place-items: center; width: 44px; height: 44px; min-height: 0; padding: 0; border-radius: 50%;
    background: var(--ad-own-tile, var(--ha-card-background, var(--card-background-color, #fff)));
  }
  .pad .zoom[aria-pressed="true"] {
    color: var(--ad-accent-text); border-color: var(--ad-accent);
    background: var(--ad-own-tile, var(--ha-card-background, var(--card-background-color, #fff)));
  }
  .pad .zoom svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
  .pad-numbers { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 6px; }
  /* A narrow pad keeps S, D, T and its keys or board in one row. */
  @container (max-width: 560px) {
    .pad-numbers { grid-template-columns: repeat(5, minmax(0, 1fr)); }
    .pad-score { --digit-span: 4; --answer-rows: 3; }
    .pad .multiplier { min-width: 44px; }
    .pad .segmented.view { padding: 2px; }
    .pad .segmented.view button { padding: 0 10px; }
  }
  /* The score view: the digits in as many rows as the numbers of the keys, two rows of
     six on a wide pad and four of three on a narrow one, which the answers to a question
     after the score and Cancel keep, so the pad keeps its height: the rows share it
     equally, so answers spanning three rows are as tall as three rows of digits. */
  .pad-score { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); grid-auto-rows: 1fr; gap: 6px; }
  .pad-score > button { grid-column: span var(--digit-span, 2); }
  .pad-score > :is(.answer, .ask-cancel) { grid-column: span var(--span); }
  .pad-score > .answer { grid-row: span var(--answer-rows, 1); }
  .pad-score .enter { color: #fff; background: var(--ad-accent-fill); border-color: var(--ad-accent-fill); }
  /* A question takes the line of the score typed, as tall as its large digits. */
  .score-line { display: flex; align-items: baseline; gap: .5em; flex: 1; min-width: 6em; min-height: 1.68em; }
  .score-line .typed { min-width: 1.8em; font-size: 1.4em; line-height: 1.2; font-weight: 800; font-variant-numeric: tabular-nums; }
  .score-line.ask { align-items: center; font-weight: 700; }
  .pad-extra { display: flex; flex-wrap: wrap; gap: 6px; }
  .pad-extra button { flex: 1 1 5.5em; }
  .pad .secondary { color: var(--ad-accent-text); border-color: var(--ad-accent); background: var(--ad-own-tile, none); }
  /* A long name takes two lines at most and ends in dots. */
  .pad .up {
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; text-overflow: ellipsis; overflow-wrap: anywhere; line-height: 1.3;
  }
  .pad .secondary.go { color: #fff; background: var(--ad-accent-fill); border-color: var(--ad-accent-fill); }
  /* The board instead of the keys: a tap says where the dart is. Zoomed in, it draws
     only within its own box, never over the keys and the edge of the card. */
  .pad .view { margin-left: auto; }
  .pad .segmented button { min-height: 40px; padding: 0 14px; border: 0; border-radius: 999px; font-size: inherit; color: var(--ad-muted-text); background: none; }
  .pad .segmented button[aria-pressed="true"] { color: #fff; background: var(--ad-accent-fill); }
  .pad .segmented.view svg {
    display: none; width: 22px; height: 22px; margin: auto; fill: none;
    stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
  }
  .pad .segmented.view svg .dots { fill: currentColor; stroke: none; }
  /* On a phone up to 389 pixels wide, the names of the views stand closer together: beside S, D
     and T with their words they would take a second row, whose height the scores would lose. */
  @container (max-width: 389px) { .pad .pad-head .segmented.view button { padding: 0 4px; } }
  /* A pad narrower than S, D, T and the three names of the views, as on a 360 pixel
     phone, shows the views as icons. */
  @container (max-width: 369px) {
    .pad .segmented.view svg { display: block; }
    .pad .segmented.view .view-name { display: none; }
    .pad .segmented.view button { min-width: 40px; }
  }
  .pad-wait { margin: 0; font-weight: 700; color: var(--ad-warn-text); }
  .pad-board {
    width: min(100%, 420px, 52vh); height: auto; aspect-ratio: 1; margin-inline: auto; overflow: hidden;
    cursor: crosshair; touch-action: manipulation; -webkit-tap-highlight-color: transparent;
  }
  .pad-board.disabled { opacity: .4; cursor: default; }
  /* Fingers on the board aim and zoom; the page does not scroll or zoom under them. */
  .pad-board[data-pad="spot"] { touch-action: none; }
  :is(.pad-board, .loupe) .spot { vector-effect: non-scaling-stroke; }
  /* The loupe above the finger that aims: the board magnified, a cross on the spot. */
  .loupe {
    position: absolute; z-index: 3; width: 132px; height: 132px; border-radius: 50%; overflow: hidden; pointer-events: none;
    border: 3px solid var(--ad-accent); box-shadow: 0 6px 18px rgba(0, 0, 0, .45);
    background: var(--primary-background-color, #111);
  }
  .loupe svg { display: block; width: 100%; height: 100%; }
  .loupe { transition: opacity var(--ad-fast) var(--ad-ease), transform var(--ad-fast) var(--ad-ease); }
  @starting-style { .loupe { opacity: 0; transform: scale(.8); } }
  .loupe::after {
    content: ""; position: absolute; inset: 0;
    background:
      linear-gradient(var(--ad-accent), var(--ad-accent)) center / 2px 34px no-repeat,
      linear-gradient(var(--ad-accent), var(--ad-accent)) center / 34px 2px no-repeat;
  }
  :is(.pad-board, .loupe) .spot { fill: #3182ce; stroke: #fff; stroke-width: 3; pointer-events: none; }
  :is(.pad-board, .loupe) .spot.seen { fill: none; stroke: var(--ad-accent); stroke-width: 4; stroke-dasharray: 7 5; pointer-events: auto; }
  .pad-hint { text-align: center; font-size: .8em; color: var(--ad-muted-text); }
  .undo-icon { margin-inline-end: .2em; }
  .pad button:focus-visible { outline: 3px solid var(--ad-accent); outline-offset: 2px; }
`;

// The match summary as a compact table: in the practice card, and below a match of
// the history in the players card.
export const SUMMARY_CSS = `
  .summary { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12px; font-variant-numeric: tabular-nums; }
  .summary th, .summary td { padding: 2px 6px; text-align: center; }
  .summary tr > :first-child { width: 36%; text-align: left; }
  .summary thead th { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .summary tbody th { font-weight: 400; color: var(--secondary-text-color); }
  .summary td { font-weight: 700; color: var(--primary-text-color); }
  .summary tr.result td { font-size: 17px; font-weight: 800; color: var(--ad-accent-text); }
  .summary .winner { background: color-mix(in srgb, ${STATUS_COLORS.ready} 20%, transparent); }
`;

export const DIALOG_CSS = `
  /* A dialog of a card: the one that asks before a profile changes or goes, and the
     editor of the training plans. */
  .manage-dialog {
    width: min(420px, calc(100vw - 32px)); box-sizing: border-box; padding: 20px; border-radius: 16px;
    border: 1px solid var(--divider-color, rgba(127,127,127,.3)); color: var(--primary-text-color);
    --ad-card-fill: var(--card-background-color, var(--ha-card-background, #fff));
    background: linear-gradient(var(--ad-card-fill), var(--ad-card-fill)), var(--primary-background-color, #fff);
  }
  .manage-dialog::backdrop { background: rgba(0,0,0,.45); }
  .manage-dialog h2 { margin: 0 0 12px; font-size: 18px; }
  .manage-dialog p { margin: 0 0 12px; font-size: 14px; }
  .manage-field { display: grid; gap: 6px; margin-bottom: 12px; font-size: 13px; font-weight: 600; }
  .manage-field :is(input, select) {
    min-height: 44px; box-sizing: border-box; padding: 0 12px; border-radius: 12px; font: inherit;
    font-size: max(16px, 1em); font-weight: 400; color: var(--primary-text-color); background: none;
    border: 2px solid var(--divider-color, rgba(127,127,127,.3));
  }
  .manage-field :is(input, select):focus-visible { outline: 2px solid var(--ad-accent); outline-offset: 2px; }
  .manage-error { color: var(--ad-error-text); }
`;
