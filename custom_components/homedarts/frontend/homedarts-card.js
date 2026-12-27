/*
 * The cards of HomeDarts for Autodarts, served by the HomeDarts integration: this module
 * defines the seven cards and the dashboard strategy, each in a file of its own beside it,
 * such as scoreboard-card.js, on what they share in card-base.js.
 *
 * Home Assistant loads homedarts-strategy.js on every page, whose stand-ins for the
 * cards and the strategy import this module on the first use of one of them, and become
 * what createElements makes. On its own, as in the demo of the website, this module
 * registers everything itself.
 *
 * In Home Assistant, a page loads all of these files as one: the integration joins them when
 * it starts, each after those it takes something from (card_bundle.py, which says what a file
 * has to keep to for that). The live demo of the website loads them one by one. So this module
 * names every file of the cards, also those that it doesn't need itself: a browser then asks
 * for all of them at once instead of for one after the other.
 */

import "./text/en.js";
import "./text/de.js";
import "./text/es.js";
import "./text/fr.js";
import "./text/nl.js";
import "./older-browsers.js";
import { documentation, pageText } from "./texts.js";
import {
  CARD_TYPE,
  DOUBLES_TYPE,
  LEADERBOARD_TYPE,
  NEW_STRATEGY_TYPE,
  PLAYERS_TYPE,
  SCOREBOARD_TYPE,
  STATUS_TYPE,
  TRAINING_TYPE,
} from "./entities.js";
import { strategyElements } from "./dashboard.js";
import { cardBases } from "./card-base.js";
import { liveCard } from "./live-card.js";
import { trainingCard } from "./training-card.js";
import { statusCard } from "./status-card.js";
import { scoreboardCard } from "./scoreboard-card.js";
import { playersCard } from "./players-card.js";
import { leaderboardCard } from "./leaderboard-card.js";
import { doublesCard } from "./doubles-card.js";
import { chosenElements } from "./chosen-note.js";
import { sayingsElements } from "./sayings-picker.js";
import { speakerElements } from "./speaker-picker.js";
import { voiceElements } from "./voice-picker.js";

// Every file of the cards, the ones that others need first; none of them imports this one. The
// tests read the functions of the cards from here.
export * from "./texts.js";
export * from "./board.js";
export * from "./entities.js";
export * from "./page.js";
export * from "./styles.js";
export * from "./training.js";
export * from "./form.js";
export * from "./games.js";
export * from "./plans.js";
export * from "./game-panels.js";
export * from "./players.js";
export * from "./tournament.js";
export * from "./bot-picker.js";
export * from "./lineup.js";
export * from "./lobby-options.js";
export * from "./lobby.js";
export * from "./game-pictures.js";
export * from "./keypad.js";
export * from "./idle.js";
export * from "./caller.js";
export * from "./caller-queue.js";
export * from "./crowd.js";
export * from "./desk.js";
export * from "./caller-voice.js";
export * from "./caller-tip.js";
export * from "./speaker.js";
export * from "./showtime.js";
export * from "./sayings.js";
export * from "./direction.js";
export * from "./victories.js";
export * from "./card-caller.js";
export * from "./aim-map.js";
export * from "./voice-names.js";
export * from "./voice-picker.js";
export * from "./shared-voices.js";
export * from "./sayings-picker.js";
export * from "./speaker-picker.js";
export * from "./editors.js";
export * from "./dashboard.js";
export * from "./looks.js";
export * from "./dresser.js";
export * from "./moods.js";
export * from "./sound-button.js";
export * from "./chosen-note.js";
export * from "./new-version.js";
export * from "./hand.js";
export * from "./card-base.js";
export * from "./live-card.js";
export * from "./training-card.js";
export * from "./status-card.js";
export * from "./scoreboard-card.js";
export * from "./players-card.js";
export * from "./leaderboard-card.js";
export * from "./doubles-card.js";

export function createElements(Base) {
  const { CardBase, PadCard } = cardBases(Base);
  return {
    ...strategyElements(Base),
    ...voiceElements(Base),
    ...sayingsElements(Base),
    ...chosenElements(Base),
    ...speakerElements(Base),
    [CARD_TYPE]: liveCard(PadCard),
    [TRAINING_TYPE]: trainingCard(CardBase),
    [STATUS_TYPE]: statusCard(CardBase),
    [SCOREBOARD_TYPE]: scoreboardCard(PadCard),
    [PLAYERS_TYPE]: playersCard(CardBase),
    [DOUBLES_TYPE]: doublesCard(CardBase),
    [LEADERBOARD_TYPE]: leaderboardCard(CardBase),
  };
}

// Card picker entries with their documentation in both languages.
const CARDS = [
  { type: CARD_TYPE, key: "live", docs: ["cards.html#live-card", "de/cards.html#live-karte"] },
  { type: TRAINING_TYPE, key: "training", docs: ["cards.html#training-card", "de/cards.html#trainingskarte"] },
  { type: STATUS_TYPE, key: "status", docs: ["cards.html#board-status-card", "de/cards.html#board-status"] },
  { type: SCOREBOARD_TYPE, key: "scoreboard", docs: ["cards.html#scoreboard-card", "de/cards.html#anzeigetafel"] },
  { type: PLAYERS_TYPE, key: "players", docs: ["cards.html#players-card", "de/cards.html#spielerkarte"] },
  { type: DOUBLES_TYPE, key: "doubles", docs: ["cards.html#doubles-card", "de/cards.html#doubles-karte"] },
  { type: LEADERBOARD_TYPE, key: "leaderboard", docs: ["cards.html#leaderboard-card", "de/cards.html#bestenliste"] },
];
const STRATEGY_DOCS = ["cards.html#automatic-dashboard", "de/cards.html#automatisches-dashboard"];

// Home Assistant reads the entries when it opens its card picker, so the
// getters answer in the language of that moment.
const pickerEntry = ({ type, key, docs }) => ({
  type,
  preview: true,
  get name() {
    return pageText(`picker_${key}`);
  },
  get description() {
    return pageText(`picker_${key}_description`);
  },
  get documentationURL() {
    return documentation(docs);
  },
});

export function register() {
  const registry = window.customElements;
  for (const [type, element] of Object.entries(createElements(window.HTMLElement))) {
    if (!registry.get(type)) registry.define(type, element);
  }
  window.customCards = window.customCards || [];
  for (const card of CARDS) {
    if (!window.customCards.some((known) => known.type === card.type)) window.customCards.push(pickerEntry(card));
  }
  // Offered in the "Add dashboard" dialog of Home Assistant.
  window.customStrategies = window.customStrategies || [];
  if (!window.customStrategies.some((known) => known.type === NEW_STRATEGY_TYPE)) {
    window.customStrategies.push({
      type: NEW_STRATEGY_TYPE,
      strategyType: "dashboard",
      name: "HomeDarts",
      get description() {
        return pageText("picker_strategy_description");
      },
      get documentationURL() {
        return documentation(STRATEGY_DOCS);
      },
    });
  }
}

// The app element of Home Assistant, and hc-main of the receiver of Home Assistant Cast,
// which shows dashboards on a TV and loads this module as a dashboard resource.
export const APP_ELEMENTS = ["home-assistant", "hc-main"];

// A resource in YAML loads this module in parallel with Home Assistant's app, which then
// swaps in a scoped custom element registry. Elements defined before that swap stay invisible
// to dashboards, so the cards wait for the app element; other hosts get them after a timeout.
export async function frontendReady(timeout = 30000) {
  const registry = window.customElements;
  if (APP_ELEMENTS.some((name) => registry.get(name))) return;
  let timer;
  const expired = new Promise((resolve) => {
    timer = setTimeout(resolve, timeout);
  });
  const apps = registry.whenDefined ? APP_ELEMENTS.map((name) => registry.whenDefined(name)) : [];
  await Promise.race([...apps, expired]);
  clearTimeout(timer);
}

if (globalThis.window?.customElements) {
  frontendReady().then(() => {
    register();
  });
}
