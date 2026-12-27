/*
 * The tip about the caller, on a dashboard that has its button without anybody having chosen it:
 * what the button is for, once on every screen, before anything is played. It takes the place of
 * the title beside the buttons for a while, so it covers nothing that somebody needs, and nothing
 * moves when it comes and goes.
 */

import { keepHere, keptHere, onCast } from "./page.js";
import { SOUND } from "./caller-voice.js";
import { fill } from "./texts.js";

const SEEN = "homedarts-caller-tip";
// How long it stays at most, in milliseconds: enough for whoever walks up to the screen.
const STAYS = 20_000;

export const CALLER_TIP_CSS = `
  /* With the tip, the title has the room up to the buttons, as long as they stay where they are. */
  .scoreboard > header > .heading:has(> .caller-tip:not([hidden])) {
    position: relative; flex-grow: 99; align-self: stretch; align-content: start; margin-inline-end: 0; grid-template-columns: auto minmax(0, 1fr); column-gap: 16px;
  }
  .heading > :is(.title, .meta) { grid-column: 1; }
  .caller-tip {
    position: absolute; grid-column: 2; top: 50%; right: 0; z-index: 6; box-sizing: border-box; transform: translateY(-50%);
    width: max-content; max-width: 100%; margin: 0; padding: .3em .8em; border-radius: 12px; cursor: pointer;
    font-size: clamp(14px, 1.6cqi, 24px); font-weight: 600; line-height: 1.25; text-align: center; text-wrap: balance;
    color: #fff; background: var(--ad-accent-fill);
  }
  .caller-tip[hidden] { display: none; }
  /* What it is about has a ring around it meanwhile. */
  .scoreboard:has(.caller-tip:not([hidden])) .caller-toggle { box-shadow: 0 0 0 3px var(--ad-accent-fill); }
  /* A phone has the room of the title and no other. */
  @container (max-width: 700px) {
    .scoreboard > header > .heading:has(> .caller-tip:not([hidden])) { grid-template-columns: none; column-gap: 0; }
    .heading:has(> .caller-tip:not([hidden])) > :is(.title, .meta) { visibility: hidden; }
    .caller-tip { grid-column: auto; left: 0; width: auto; font-size: 13px; }
  }
  @container (max-width: 430px) {
    .scoreboard:not(.only) > header:not(.keypad-switch) .caller-tip { right: 52px; }
    /* Beside the button for full screen stands the one of the page "Sound & show". */
    .scoreboard:not(.only) > header:not(.keypad-switch):has(.sound-open) .caller-tip { right: 104px; padding-inline: .5em; }
  }
`;

// Whether the screen has nothing to tap with, such as a television.
const pointless = () => window.matchMedia?.("(any-pointer: none)").matches === true;

export class CallerTip {
  constructor(card) {
    this.card = card;
    this.part = null;
    this.timer = null;
    this.tapped = false;
    // What the scoreboard shows, not known yet.
    this.seen = { played: true };
  }

  html() {
    return this.card._config.caller && this.card._config.caller_tip ? `<p class="caller-tip" role="status" hidden></p>` : "";
  }

  built(root) {
    this.leave();
    this.part = root.querySelector(".caller-tip");
  }

  // With what the scoreboard shows: whether something is `played`, and whether darts are on the
  // board. Only where somebody looks at it and can tap, and not where the button was tapped before, or
  // where the caller speaks from the speakers of the board: a tap would switch it off for everybody.
  show({ played, darts } = this.seen) {
    this.seen = { played, darts };
    if (darts && this.timer) this.close();
    const { speaker, told } = this.card._caller;
    const never = played || told.chosen || speaker?.waits;
    if (never) this.leave();
    if (!this.part || this.timer || never || darts || this.card.preview || onCast() || document.visibilityState === "hidden") return;
    if ((pointless() && !this.tapped) || keptHere(SEEN) || keptHere(SOUND)) return;
    this.part.textContent = fill(this.card._t("caller_tip"), { caller: this.card._t("caller") });
    this.part.hidden = false;
    this.timer = setTimeout(() => this.close(), STAYS);
  }

  // Somebody taps, wherever it is.
  touch() {
    this.tapped = true;
    this.close();
  }

  // Seen, or no longer needed: it doesn't come again on this screen.
  close() {
    if (!this.timer) return;
    keepHere(SEEN, "yes");
    this.leave();
  }

  // The card leaves the page, or a game begins, before the tip was there for long: it comes again.
  leave() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.part) this.part.hidden = true;
  }
}
