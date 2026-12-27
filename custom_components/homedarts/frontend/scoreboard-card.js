/*
 * homedarts-scoreboard-card: the game at the board for a tablet or a TV, with the new game
 * screen, the keypad, the caller, the idle mode and the overlay of a stream.
 */

import { styles } from "./older-browsers.js";
import {
  cssColor,
  documentation,
  escapeHtml,
  fill,
  formatClock,
  language,
  pageHass,
  pageText,
} from "./texts.js";
import { GOLD, label, STATUS_COLORS } from "./board.js";
import {
  bySeat,
  cleanName,
  dartKey,
  dartPoints,
  detectionRunning,
  ERROR_STATUSES,
  nameKey,
  SCOREBOARD_DEFAULTS,
  SCOREBOARD_KEYS,
  usable,
  visitThrows,
} from "./entities.js";
import {
  AWAKE_HINT,
  chooseKeypad,
  closedPlan,
  closePlan,
  DOUBLE_TAP,
  focusable,
  FULLSCREEN_CONTROLS,
  fullscreenOffered,
  fullscreenOfBrowser,
  holdPage,
  leaveOverlay,
  newGameAsked,
  onCast,
  overlayConfig,
  overlayOf,
  withFocus,
} from "./page.js";
import { BASE_CSS, EDIT_ICON, OWN_COLOURS_CSS, PAD_CSS, UNDO_CUE } from "./styles.js";
import { recentVisits } from "./training.js";
import {
  dartWorths,
  deadDarts,
  gameName,
  gameState,
  gameView,
  planOffers,
  planResultView,
  worthParts,
  worthSign,
  worthText,
  worthView,
} from "./games.js";
import { offeredPlan, planButtons, planOfferHtml, planResultHtml, planResultWords } from "./plans.js";
import { scoreboardHtml } from "./game-panels.js";
import { bestsView, newBestHtml, playersView } from "./players.js";
import {
  bracketSlots,
  freshSlots,
  groupSetup,
  playsMatch,
  TABLE_POINTS,
  tournamentCalls,
  tournamentCallState,
  tournamentCountdown,
  tournamentHtml,
  tournamentLabel,
  tournamentPlayers,
  LATE_HINTS,
  tournamentStartData,
  tournamentView,
} from "./tournament.js";
import { askBotName, botShown, lineupKey, rollDie, rolled } from "./bot-picker.js";
import { optionSaid } from "./lobby-options.js";
import {
  lastChoice,
  lobbyAverages,
  lobbyBegan,
  lobbyChange,
  lobbyChoice,
  lobbyGames,
  lobbyHas,
  LINEUP_DRAWS,
  lobbyHints,
  lobbyHtml,
  lobbyMatches,
  lobbySuggestions,
  teamsText,
  LONGEST_TIMER,
  rematchChoice,
  rematchHtml,
  pageGame,
  pageLineup,
  pageMatch,
  pageStart,
  playedStarts,
  seatsFor,
  startGameData,
  whoBegins,
} from "./lobby.js";
import { drawPictures, GAME_PICTURES_CSS, gamePicture } from "./game-pictures.js";
import { botAtBoard, padHtml } from "./keypad.js";
import { idlePanels } from "./idle.js";
import { loadLooks, LOOK_WAIT, lookAhead, looksSoon, wears } from "./looks.js";
import { askDarts, closeDresser, DART_CSS, dressButton, keepDart, openDresser } from "./dresser.js";
import { callerState, celebrationHtml, celebrationOf, factsOf } from "./caller.js";
import { wakeCaller } from "./caller-voice.js";
import { CALLER_CSS, CardCaller } from "./card-caller.js";
import { momentsOf, ruleOf, showConfig, Showtime } from "./showtime.js";
import { layered, screenChoices } from "./moods.js";
import { SOUND_BUTTON_CSS, openSound, soundButton } from "./sound-button.js";
import { cardComes, isSeen, keepShown, loadNewCards, scoreboardLeaves, shownBefore } from "./new-version.js";

// What a running game waits for: the milliseconds until the band over the scoreboard says so, and
// the texts below the status there and on its button. What belongs to a normal game never gets
// there: a connection that is gone for a second or two, a detection that restarts, and a takeout,
// which the integration resets after ten seconds without darts.
const WAITS = {
  board: { after: 4000, text: "offline_waits", button: "offline_by_hand", entities: ["manualEntry"] },
  detection: { after: 3000, text: "stopped_waits", button: "start", entities: ["detection", "start"] },
  moving: { after: 10000, text: "stopped_waits" },
  calibration: { after: 3000, text: "calibrating_waits" },
  // A board can go on without one of its cameras.
  cameras: { after: 3000, text: "cameras_waits" },
  error: { after: 3000, text: "error_waits", button: "restart_detection", entities: ["restartDetection"] },
  uncalibrated: { after: 3000, text: "error_waits" },
  takeout: { after: 15000, text: "takeout_waits", button: "restart_detection", entities: ["restartDetection"] },
};
// By the words of the status; the board that is away has a rule of its own, see _waitsFor().
const WAITS_FOR = {
  status_stopped: "detection",
  status_starting: "moving",
  status_stopping: "moving",
  status_calibrating: "calibration",
  status_problem: "cameras",
  status_error: "error",
  status_calibration_failed: "uncalibrated",
  status_takeout: "takeout",
  status_hand: "takeout",
};

// What the middle of the scoreboard can show, one surface at a time, each drawn from its data
// and the helpers of `ui` alone: its markup and the buttons below it, with the title, the line
// below that and the banner that go with it. _surface() says which one shows and gathers its
// data, and _draw() is the one way from there onto the screen.
export const SURFACES = {
  // The new game screen, below the banner of the game that it lies over.
  lobby: ({ choice, banner, bannerKind }, ui) => ({
    title: ui.t("lobby_title"),
    meta: "",
    banner,
    bannerKind,
    main: lobbyHtml(choice, ui),
  }),
  // A panel of the idle mode, whose own markup idlePanels() has made already, as only that
  // tells whether it has something to show.
  panel: ({ panel, html }, ui) => ({
    title: ui.name,
    meta: ui.t(`idle_panel_${panel}`),
    main:
      `<div class="idle-panel" data-panel="${panel}">${html}</div>` +
      `<div class="idle-back muted">${escapeHtml(ui.t("idle_back"))}</div>`,
  }),
  // A tournament between its matches.
  tournament: ({ tournament }, ui) => tournamentHtml(tournament, ui),
  // The match that ended, in numbers.
  summary: ({ view, summary }, ui) => scoreboardHtml({ ...view, summary }, ui),
  // The game being played or just over, with the buttons of a training plan.
  game: ({ view, plan }, ui) => {
    const board = scoreboardHtml(view, ui);
    return { ...board, taps: plan ? planButtons(ui, ui.confirm) : "" };
  },
  // The board without a game, with what a tap can start.
  board: ({ view, offer, opens }, ui) => ({ ...scoreboardHtml(view, ui), taps: startsHtml(offer, opens, ui) }),
  // What a training plan brought, with what to practise next.
  plan: ({ result, offer, opens }, ui) => ({
    ...planResultWords(result, ui),
    main: planResultHtml(result, ui),
    taps: startsHtml(
      offer,
      opens,
      ui,
      `<button type="button" class="plan-close" data-plan="close" data-value="${escapeHtml(result.ended)}"` +
        ` data-focus="plan:close">${escapeHtml(ui.t("lobby_close"))}</button>`
    ),
  }),
  // The overlay between games, when the picture belongs to the stream.
  nothing: () => ({ title: "", meta: "", main: "" }),
};

// How long what a training plan brought stays at least, in seconds, before the new game screen
// opens by itself: there is more to read than after one game.
const PLAN_STAYS = 60;

// What a skin can draw in the middle, by the names of its scenes.
const DRAWN_SURFACES = { game: "game", plan: "planResult" };

// The training on offer and a new game. Side by side, the two take the room of one.
function startsHtml(offer, opens, ui, more = "") {
  const open = opens
    ? `<button type="button" class="lobby-cta" data-lobby="open" data-focus="open">${escapeHtml(ui.t("lobby_open"))}</button>`
    : "";
  const taps = planOfferHtml(offer, ui) + open + more;
  return taps && `<div class="idle-actions">${taps}</div>`;
}

// What a visit is worth without its words, in a tile that is too narrow for them.
const NUMBER_ALONE = (words) => `
    .sum .worth${words} { font-size: 1em; }
    .sum .worth${words} .unit { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
`;
// A phone on its side with the keypad, where the keys leave the height for it: the title and the
// buttons share one row over both halves, so that the picture gets the room of the second one. The
// board to tap keeps the whole height: a treble on it is small enough.
const ONE_ROW = `
    .scoreboard.full.with-pad:not(.board-pad) { grid-template-areas: "header header" "banner pad" "main pad" "visit pad"; }
    .scoreboard.full.with-pad:not(.board-pad):has(> .outcome[hidden]) {
      grid-template-rows: auto minmax(0, 1fr) auto; grid-template-areas: "header header" "main pad" "visit pad";
    }
    .scoreboard.full.with-pad:not(.board-pad):has(> .waits:not([hidden])) {
      grid-template-rows: auto auto auto minmax(0, 1fr) auto;
      grid-template-areas: "header header" "waits pad" "banner pad" "main pad" "visit pad";
    }
    .scoreboard.full.with-pad:not(.board-pad) > header { align-items: center; }
    .scoreboard.full.with-pad:not(.board-pad) > header > .header-actions { flex: 0 0 auto; }
    .scoreboard.full.with-pad:not(.board-pad) > header:is(.keypad-switch, *) > .heading {
      flex: 1 1 0; max-width: none; min-width: 8em; display: flex; align-items: center; gap: 10px;
    }
    .scoreboard.full.with-pad:not(.board-pad) .title { flex: 0 1 auto; }
    .scoreboard.full.with-pad:not(.board-pad) .meta {
      flex: 1 1 0; line-height: 1.2; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
    }
`;

// How long after a change of the turn a tap on the button still means the player before.
const TURN_MS = 1000;

// Two tiles beside each other on a narrow screen, an odd last one in the middle.
const PAIRS = `.players:is(.n3, .n4, .n5, .n6, .n7, .n8) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .players:is(.n3, .n4, .n5, .n6, .n7, .n8) > .player:nth-child(n) { grid-column: auto / span 2; }
    .players:is(.n3, .n5, .n7) > .player:last-child { grid-column: 2 / span 2; }`;

const SCOREBOARD_CSS = `${BASE_CSS}${PAD_CSS}${DART_CSS}${OWN_COLOURS_CSS}${CALLER_CSS}${GAME_PICTURES_CSS}${SOUND_BUTTON_CSS}
  /* Big moments: a glow around the scoreboard and confetti from its middle, over everything
     and in nobody's way, gone after two seconds and a half. */
  .celebrate {
    position: absolute; inset: 0; z-index: 4; overflow: hidden; pointer-events: none; border-radius: inherit;
  }
  .moment, .moment .glow { position: absolute; inset: 0; }
  .moment .glow {
    border-radius: inherit; opacity: 0;
    box-shadow: inset 0 0 clamp(40px, 9cqi, 140px) clamp(6px, 1.4cqi, 20px) var(--c);
    animation: moment-glow 1.8s ease-out forwards;
  }
  .moment i {
    position: absolute; left: 50%; top: 45%; width: clamp(6px, 1.1cqi, 14px); height: clamp(10px, 1.9cqi, 24px);
    border-radius: 2px; background: var(--c); opacity: 0;
    animation: moment-confetti 2.5s var(--d) cubic-bezier(.15, .75, .35, 1) forwards;
  }
  @keyframes moment-glow { 15% { opacity: 1; } 100% { opacity: 0; } }
  @keyframes moment-confetti {
    0% { opacity: 1; transform: translate(-50%, -50%) rotate(var(--a)) translateY(0) rotate(0deg); }
    75% { opacity: 1; }
    100% {
      opacity: 0; transform: translate(-50%, -50%) rotate(var(--a)) translateY(calc(-1 * var(--r))) rotate(600deg);
    }
  }
  @media (prefers-reduced-motion: reduce) { .moment { display: none; } }
  /* A new best of the board, in one line on the edge between the scores and the darts. Nothing
     moves for it, and what lies below it can be tapped. */
  .best {
    position: absolute; z-index: 3; box-sizing: border-box; width: max-content; max-width: 92%; padding: .3em .9em;
    transform: translate(-50%, -50%); border-radius: 1.2em; font-size: clamp(14px, 2cqi, 38px); line-height: 1.25; text-align: center;
    color: #1d1500; background: ${GOLD}; box-shadow: 0 2px 10px rgba(0, 0, 0, .4); pointer-events: none;
  }
  .best span { opacity: .8; }
  /* The second screen: dark and empty but for the big moments. Its buttons, as for the sound,
     show while somebody points at it, taps it or comes by keyboard. */
  .scoreboard.only { min-height: 56.25cqi; background: #000; color: #fff; border-radius: inherit; }
  .scoreboard.only > :not(header, .celebrate, .sound-hint, .tension, .show-layer, .show-hint, .films-panel), .scoreboard.only .heading { display: none; }
  .scoreboard.only > header { justify-content: flex-end; opacity: 0; transition: opacity .3s; }
  .scoreboard.only:is(:hover, :active) > header, .scoreboard.only > header:focus-within { opacity: 1; }
  /* Secondary text sits on tinted tiles here: its darker mix stays readable on them. */
  .scoreboard {
    --ad-pad: clamp(14px, 2.4cqi, 32px);
    position: relative; display: flex; flex-direction: column; gap: clamp(12px, 2cqi, 24px);
    padding: var(--ad-pad); box-sizing: border-box;
  }
  /* Full height is the screen below Home Assistant's header: a banner, the visit or the
     keypad make the numbers smaller instead of pushing the page past the screen. The
     dynamic viewport leaves room for a phone's browser bar; an older browser gets vh
     instead (styles()), as a vh before it would be void there. On a phone the header also
     covers the status bar and the home indicator takes the bottom: their safe areas count
     as Home Assistant counts them for its own views. */
  .scoreboard.full {
    --ad-taken: calc(
      var(--header-height, 56px) + var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) +
        var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)) + 16px
    );
    height: calc(100dvh - var(--ad-taken));
  }
  :host([alone]) .scoreboard.full:not(.fullscreen) {
    --ad-taken: calc(
      var(--header-height, 56px) + var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) +
        var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))
    );
  }
  /* The new game screen scrolls with the page, its start button stays at the bottom. */
  .scoreboard.full.choosing {
    height: auto;
    min-height: calc(100dvh - var(--ad-taken));
  }
  /* Full screen: the card alone on the screen, from edge to edge, without Home
     Assistant's header, so only the safe areas of a phone or tablet take room from the
     scoreboard. Where the new game screen is taller than the screen, the card scrolls in
     it. Two quick taps leave full screen instead of zooming. */
  :host(:fullscreen) { overflow-y: auto; background: var(--primary-background-color, #111); }
  :host(:fullscreen) ha-card { height: auto; min-height: 100%; border: 0; border-radius: 0; }
  /* The same where the browser offers no full screen: a popover above everything else on the
     page, whose own colors, border and size go. */
  :host([data-filled]) {
    position: fixed; inset: 0; box-sizing: border-box; width: 100%; height: 100dvh; max-width: none; max-height: none;
    margin: 0; border: 0; overflow-y: auto; overscroll-behavior: contain; color: inherit;
    background: var(--primary-background-color, #111);
    padding: var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) var(--safe-area-inset-right, env(safe-area-inset-right, 0px))
      var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)) var(--safe-area-inset-left, env(safe-area-inset-left, 0px));
  }
  :host([data-filled]) ha-card { height: auto; min-height: 100%; border: 0; border-radius: 0; }
  .scoreboard.fullscreen {
    --ad-taken: calc(
      var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) +
        var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))
    );
    touch-action: manipulation;
  }
  /* On an iPad, the button that leaves full screen lies on the top left corner, above the page:
     the title makes room for it. Only Safari's engine on a touch screen knows the property. */
  @supports (-webkit-touch-callout: none) {
    :host(:fullscreen) .scoreboard > header { padding-left: 72px; }
  }
  .heading { display: grid; gap: 2px; min-width: 0; }
  /* The title keeps its words whole: where the buttons beside it leave too little room,
     as on a phone, they follow in a row below it. That row is never wider than the card;
     where the buttons and the status do not fit in it, they wrap. */
  .scoreboard .title {
    font-size: clamp(18px, 3cqi, 36px); font-weight: 700; line-height: 1.15;
    white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: break-word;
  }
  .scoreboard > header { align-items: flex-start; flex-wrap: wrap; row-gap: 8px; }
  .scoreboard > header > .heading { flex: 0 1 auto; max-width: 100%; }
  .scoreboard > header > .header-actions { flex: 1 0 auto; max-width: 100%; }
  /* The keypad's switch comes before the buttons, at their right on a wide card; on a
     phone, where the buttons follow in a row of their own, it stays in the title's row,
     where there is room, so the scores keep theirs. */
  .scoreboard > header.keypad-switch { justify-content: flex-end; }
  .scoreboard > header.keypad-switch > .heading { margin-inline-end: auto; }
  .scoreboard > header.keypad-switch > .keypad-toggle { margin-inline-start: auto; }
  .scoreboard > header.keypad-switch > .header-actions { flex-grow: 0; }
  /* On a phone that lies down, the line below the title breaks beside the buttons instead of
     sending them into a row of their own, which would take the height from the scores. */
  @media (max-height: 500px) and (orientation: landscape) {
    .scoreboard > header:not(.keypad-switch) > .heading { flex: 1 1 0; min-width: 10em; }
    .scoreboard > header:not(.keypad-switch) > .header-actions { flex: 0 1 auto; }
  }
  /* The new game screen has a short title, so its buttons stay beside it on the narrowest of them, too. */
  @media (max-height: 500px) and (max-width: 600px) and (orientation: landscape) {
    .scoreboard:has(.lobby) > header:not(.keypad-switch) > .heading { min-width: 7em; }
    .scoreboard:has(.lobby) > header:not(.keypad-switch) > .header-actions { column-gap: 6px; }
  }
  /* On a phone, the button for full screen stays in the title's row as well, at the height of its
     first line: so the game, the sound and the status have the row below for themselves. */
  @container (max-width: 430px) {
    .scoreboard:not(.only) > header:not(.keypad-switch) { position: relative; }
    .scoreboard:not(.only) > header:not(.keypad-switch) > .heading { flex: 1 0 100%; box-sizing: border-box; padding-inline-end: 52px; }
    .scoreboard:not(.only) > header:not(.keypad-switch) > .header-actions { column-gap: 6px; }
    .scoreboard:not(.only) > header:not(.keypad-switch) .fullscreen-toggle {
      position: absolute; inset-block-start: 9px; inset-inline-end: 0; transform: translateY(-50%);
    }
  }
  .scoreboard .meta { font-size: clamp(12px, 1.7cqi, 28px); }
  .scoreboard .pill { font-size: clamp(12px, 1.5cqi, 24px); }
  /* How the game ended, and beside it, or below it on a phone, the same game once more. */
  .outcome { display: flex; flex-wrap: wrap; align-items: stretch; gap: clamp(8px, 1.2cqi, 16px); }
  .banner { flex: 100 1 14em; display: grid; align-content: center; }
  .again { flex: 1 0 auto; display: grid; }
  .rematch {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    min-height: 56px; min-width: 11em; padding: 6px clamp(20px, 3cqi, 48px); border: none; border-radius: 16px;
    font: inherit; line-height: 1.15; cursor: pointer; touch-action: manipulation; color: #fff; background: var(--ad-accent-fill);
  }
  .rematch-name { font-size: clamp(17px, 2.4cqi, 34px); font-weight: 800; }
  .rematch-first { font-size: clamp(12px, 1.5cqi, 20px); font-weight: 600; }
  .banner {
    padding: .5em 1em; border-radius: 16px; text-align: center; font-weight: 800;
    font-size: clamp(18px, 3.4cqi, 44px); color: var(--ad-ok-text);
    background: color-mix(in srgb, ${STATUS_COLORS.ready} 16%, var(--ad-own-tile, transparent));
  }
  .outcome.offers .banner { font-size: clamp(17px, 2.8cqi, 44px); }
  .banner.rethrow { color: var(--ad-warn-text); background: color-mix(in srgb, ${STATUS_COLORS.takeout} 18%, var(--ad-own-tile, transparent)); }
  .banner.closer { color: var(--ad-accent-text); background: color-mix(in srgb, var(--ad-accent) 16%, var(--ad-own-tile, transparent)); }
  .main { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 12px; min-height: 0; }
  /* At full height the scores are a container of the room left: what is in it sizes by
     that room, and a long table scrolls inside instead of the page. "safe" keeps the
     top of a table that does not fit where it can be scrolled to. */
  .scoreboard.full:not(.choosing) .main {
    flex: 1 1 0; container-type: size; overflow-y: auto; justify-content: safe center;
  }
  /* The keyboard scrolls the scores too; its ring stays inside what scrolls. */
  .scoreboard.full .main:focus-visible { outline-offset: -2px; border-radius: 20px; }
  .players { display: grid; gap: clamp(8px, 1.6cqi, 24px); }
  .players.n1 { grid-template-columns: minmax(0, 1fr); }
  .players.n2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .players.n3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .players.n4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  /* A party of five to eight in two rows as even as they can be, a shorter one in the
     middle, on tiles with less room around the score, so that all of them fit a screen. */
  .players:is(.n5, .n6, .n7, .n8) { gap: clamp(6px, 1.2cqi, 16px); }
  .players:is(.n5, .n6) { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .players:is(.n7, .n8) { grid-template-columns: repeat(8, minmax(0, 1fr)); }
  .players:is(.n5, .n6, .n7, .n8) > .player { grid-column-end: span 2; }
  .players.n5 > .player:nth-child(4), .players.n7 > .player:nth-child(5) { grid-column-start: 2; }
  :is(.n5, .n6, .n7, .n8) > .player { padding: clamp(6px, 1.2cqi, 18px) 8px; gap: clamp(2px, .5cqi, 8px); }
  :is(.n5, .n6, .n7, .n8) > .player .name { font-size: clamp(14px, 2cqi, 30px); }
  :is(.n5, .n6, .n7, .n8) > .player .route { font-size: clamp(12px, 1.6cqi, 22px); }
  :is(.n5, .n6, .n7, .n8) > .player .details { font-size: clamp(11px, 1.4cqi, 18px); }
  /* Nine to twelve players of X01 or Cricket in two rows, half of them in each, so that
     the scores stay as large as those of a party of eight. */
  .players:is(.n9, .n10) { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: clamp(6px, 1.2cqi, 12px); }
  .players:is(.n11, .n12) { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: clamp(6px, 1.2cqi, 12px); }
  :is(.n9, .n10, .n11, .n12) > .player { padding: clamp(6px, 1cqi, 14px) 6px; gap: clamp(2px, .4cqi, 6px); }
  :is(.n9, .n10, .n11, .n12) > .player .name { font-size: clamp(14px, 2cqi, 26px); }
  :is(.n9, .n10, .n11, .n12) > .player .route { font-size: clamp(12px, 1.4cqi, 18px); }
  :is(.n9, .n10, .n11, .n12) > .player .details { font-size: clamp(11px, 1.3cqi, 16px); }
  .player {
    display: flex; flex-direction: column; align-items: center; gap: clamp(4px, .8cqi, 12px); min-width: 0;
    padding: clamp(12px, 2.2cqi, 32px) 12px; border-radius: 20px; border: 2px solid transparent;
    background: color-mix(in srgb, var(--ad-text) 4%, transparent); transition: border-color .3s, background .3s;
  }
  .player .sheet { display: contents; }
  .player.active { border-color: var(--ad-accent); background: color-mix(in srgb, var(--ad-accent) 12%, transparent); }
  .player.winner {
    border-color: ${STATUS_COLORS.ready}; background: color-mix(in srgb, ${STATUS_COLORS.ready} 14%, transparent);
  }
  /* A player who is out fades by colour, which keeps the text readable. */
  .player.out { border-style: dashed; }
  .player.out :is(.name, .big, .details) { color: var(--ad-muted-text); }
  .big.lives { color: var(--ad-error-text); letter-spacing: 0; }
  .badge {
    display: inline-block; margin-left: .3em; padding: 0 .4em; border-radius: 8px; vertical-align: middle;
    font-size: max(.55em, 11px); font-weight: 700; color: var(--ad-muted-text);
    border: 1px solid var(--ad-line, rgba(127,127,127,.4));
  }
  /* The number of a player in Killer, whose double the others aim at. */
  .badge.number { font-size: max(.75em, 11px); line-height: 1.15; color: var(--ad-text); }
  .members { font-size: clamp(13px, 2.1cqi, 28px); color: var(--ad-muted-text); text-align: center; }
  .members b { color: var(--ad-accent-text); }
  .cricket.many tbody th, .cricket.many tbody td { padding-top: .05em; padding-bottom: .05em; line-height: 1.05; }
  .cricket.many td { font-size: clamp(14px, min(3.2cqi, 2.7vh), 42px); }
  .cricket.many tbody th { font-size: clamp(13px, min(2.4cqi, 2.4vh), 32px); }
  .cricket.many tr.total td { font-size: clamp(20px, min(4.2cqi, 3.8vh), 56px); }
  .scorecard { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .scorecard th, .scorecard td { padding: .15em .2em; text-align: center; font-size: clamp(11px, 1.8cqi, 26px); }
  .scorecard thead th { color: var(--ad-muted-text); font-weight: 600; }
  .scorecard tbody th {
    text-align: left; max-width: 8em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    color: var(--ad-text);
  }
  /* Eighteen holes on a phone: every one of them and the total in sight. */
  @container (max-width: 560px) {
    .scorecard.many th, .scorecard.many td { padding-inline: 0; }
    .scorecard.many tbody th { max-width: 5.5em; }
  }
  .scorecard .now { background: color-mix(in srgb, var(--ad-accent) 14%, transparent); }
  .scorecard .total { font-weight: 800; color: var(--ad-text); }
  .scorecard tr.active th { color: var(--ad-accent-text); }
  .scorecard tr.winner > * { background: color-mix(in srgb, ${STATUS_COLORS.ready} 16%, transparent); }
  /* A long name takes a second line in a narrow tile instead of losing its end. */
  .player .name {
    max-width: 100%; min-height: 1.2em; font-size: clamp(16px, 2.8cqi, 40px); font-weight: 700; line-height: 1.2;
    text-align: center; color: var(--ad-text); overflow-wrap: anywhere; hyphens: auto;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
  }
  .player.active .name::before { content: "▶ "; content: "▶ " / ""; color: var(--ad-accent-text); }
  .big {
    font-weight: 800; line-height: 1; letter-spacing: -0.04em; font-variant-numeric: tabular-nums;
    color: var(--ad-text);
  }
  /* Sized by width and height, so a landscape screen shows everything at once. */
  .n1 .big, .single .big { font-size: clamp(80px, min(24cqi, 32vh), 320px); }
  .single .big.long { font-size: clamp(48px, min(11cqi, 20vh), 150px); letter-spacing: -0.02em; }
  .n2 .big { font-size: clamp(64px, min(15cqi, 26vh), 240px); }
  .n3 .big { font-size: clamp(48px, min(10cqi, 22vh), 170px); }
  .n4 .big { font-size: clamp(44px, min(8cqi, 20vh), 140px); }
  :is(.n5, .n6, .n7, .n8) .big { font-size: clamp(36px, min(7cqi, 13vh), 120px); }
  :is(.n9, .n10) .big { font-size: clamp(28px, min(8cqi, 16vh), 110px); }
  :is(.n11, .n12) .big { font-size: clamp(24px, min(6.6cqi, 15vh), 96px); }
  @container (max-width: 640px) {
    ${PAIRS}
    .n3 .big, .n4 .big { font-size: clamp(44px, min(15cqi, 14vh), 120px); }
    :is(.n5, .n6, .n7, .n8) .big { font-size: clamp(32px, min(12cqi, 9vh), 96px); }
    .players:is(.n9, .n10, .n11, .n12) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    :is(.n9, .n10, .n11, .n12) .big { font-size: clamp(24px, min(10cqi, 7vh), 72px); }
  }
  /* The route, a note and the details keep their lines while empty, so a tile stays as
     high from the first dart to the game shot. A tile too narrow for a route with what it
     leaves, or for a long note, keeps two lines for them from the start. */
  .route { align-self: stretch; container-type: inline-size; text-align: center; font-size: clamp(14px, 2.6cqi, 34px); line-height: 1.2; }
  /* Three beds always fit one line: a narrow tile takes smaller type for them. */
  .route-line {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: .4em; min-height: 1.8em;
    font-size: min(1em, 10cqi);
  }
  @container (max-width: 15em) { .player .route-line { min-height: calc(3.28em + 10px); } }
  /* Whom the bot goes for stays beside the bed, so nothing moves with its darts: a long name
     ends in an ellipsis. */
  .route-line:has(> .hunt) { flex-wrap: nowrap; }
  .route-line > .hunt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .route .bed, .setup .bed { padding: .12em .55em; border-radius: 10px; border-width: 2px; }
  .details { font-size: clamp(12px, 1.9cqi, 24px); color: var(--ad-muted-text); font-variant-numeric: tabular-nums; }
  .player .details { align-self: stretch; container-type: inline-size; text-align: center; line-height: 1.4; }
  .details-line { display: block; min-height: 1.4em; }
  @container (max-width: 13em) { .player .details-line { min-height: 2.8em; } }
  .cricket { width: 100%; border-collapse: collapse; table-layout: fixed; font-variant-numeric: tabular-nums; }
  /* On a full screen the chalkboard's rows share its whole height, without bands above
     and below it. */
  .scoreboard.full .main > .cricket { height: 100%; }
  .cricket th, .cricket td { padding: .1em .3em; text-align: center; }
  /* Names break onto a second line in a narrow column instead of losing their end. */
  .cricket thead th {
    font-size: clamp(12px, min(2.6cqi, 3.4vh), 34px); font-weight: 700; line-height: 1.1; color: var(--ad-text);
    overflow-wrap: anywhere; hyphens: auto;
  }
  .cricket tr > :first-child { width: 20%; }
  .cricket tbody th {
    font-size: clamp(16px, min(3cqi, 3vh), 42px); font-weight: 800; color: var(--ad-muted-text);
  }
  .cricket td { font-size: clamp(20px, min(4.4cqi, 3.6vh), 60px); font-weight: 800; line-height: 1.05; color: var(--ad-accent-text); }
  /* A number without marks keeps the line of one with them, so the first mark moves nothing. */
  .cricket td::after { content: "\\200b"; }
  .cricket th.aim { font-size: clamp(14px, min(2.4cqi, 3vh), 30px); }
  .cricket th.aim .bed { display: inline-block; }
  /* A number that everybody has closed steps back and is struck through like a dart that counts
     nothing: who closed it can still be read. */
  .cricket tr.closed > * { color: var(--ad-text); opacity: .55; }
  .cricket tr.closed th { text-decoration: line-through .08em; }
  .cricket tr.target th { color: var(--ad-accent-text); }
  .cricket tr.total > * { border-top: 2px solid var(--ad-line, rgba(127,127,127,.25)); }
  .cricket tr.total td { font-size: clamp(24px, min(5cqi, 4.4vh), 68px); color: var(--ad-text); }
  .cricket tr.detail > * {
    font-size: clamp(12px, min(1.9cqi, 2.4vh), 24px); font-weight: 600; color: var(--ad-muted-text);
  }
  .cricket .active { background: color-mix(in srgb, var(--ad-accent) 14%, transparent); }
  /* Where the player at the board scores, and what they had better close. */
  .cricket td.aim-score { box-shadow: inset 0 0 0 clamp(2px, .35cqi, 4px) ${STATUS_COLORS.ready}; }
  .cricket td.aim-close { box-shadow: inset 0 0 0 clamp(2px, .35cqi, 4px) ${STATUS_COLORS.takeout}; }
  .cricket .winner { background: color-mix(in srgb, ${STATUS_COLORS.ready} 16%, transparent); }
  /* A browser without color-mix() draws no light tint (styles()), so the player at the board
     looked like the others there, as did the round being played: they take the accent
     instead, with a bar below (discussion #931). */
  @supports not (color: color-mix(in srgb, red, blue)) {
    .cricket thead th.active, .scorecard thead th.now {
      color: var(--ad-accent-text); box-shadow: inset 0 -.2em 0 var(--ad-accent);
    }
  }
  .summary { width: 100%; border-collapse: collapse; table-layout: fixed; font-variant-numeric: tabular-nums; }
  .summary th, .summary td { padding: .12em .4em; line-height: 1.2; text-align: center; }
  .summary tr > :first-child { width: 26%; text-align: left; }
  .summary thead th {
    font-size: clamp(12px, min(2.6cqi, 3.4vh), 34px); font-weight: 700; line-height: 1.1; color: var(--ad-text);
    overflow-wrap: anywhere; hyphens: auto;
  }
  .summary tbody th { font-size: clamp(12px, min(1.8cqi, 2.5vh), 24px); font-weight: 600; color: var(--ad-muted-text); }
  /* Sized by width and height, so every row fits a landscape screen. */
  .summary td { font-size: clamp(16px, min(2.8cqi, 2.9vh), 38px); font-weight: 800; color: var(--ad-text); }
  .summary tr.result td { font-size: clamp(24px, min(5cqi, 5vh), 72px); line-height: 1.1; color: var(--ad-accent-text); }
  .summary tbody tr + tr > * { border-top: 1px solid var(--ad-line, rgba(127,127,127,.2)); }
  .summary .winner { background: color-mix(in srgb, ${STATUS_COLORS.ready} 16%, transparent); }
  .single { display: flex; flex-direction: column; align-items: center; gap: clamp(6px, 1.2cqi, 16px); text-align: center; }
  .single .label {
    font-size: clamp(12px, 1.9cqi, 34px); font-weight: 700; letter-spacing: .12em; text-transform: uppercase;
    color: var(--ad-accent-text);
  }
  /* The facts keep their lines while their numbers grow: a narrow box lays them out in
     columns, whose rows stay as many as the facts are. */
  .facts-box { align-self: stretch; container-type: inline-size; font-size: clamp(14px, 2.4cqi, 42px); }
  .facts {
    display: flex; flex-wrap: wrap; justify-content: center; gap: .3em 1.2em;
    color: var(--ad-muted-text); font-variant-numeric: tabular-nums;
  }
  @container (max-width: 48em) { .facts { display: grid; grid-template-columns: repeat(3, auto); justify-content: center; } }
  @container (max-width: 30em) { .facts { grid-template-columns: repeat(2, auto); } }
  .facts b { color: var(--ad-text); }
  .header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
  /* The tile beside the darts has a width of its own, whatever it shows, so the darts
     keep theirs: their beds are sized by it. */
  .visit { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(5em, .6fr); gap: clamp(6px, 1.2cqi, 16px); }
  .dart, .sum {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    padding: clamp(6px, 1.2cqi, 16px); border-radius: 14px;
  }
  .dart {
    position: relative; border: 1px solid transparent;
    background: color-mix(in srgb, var(--ad-text) 4%, var(--ad-own-tile, transparent));
  }
  /* A dart's bed and points grow with its own tile, which is narrow beside a pad. */
  .visit .dart { container-type: inline-size; }
  .dart .segment { font-size: clamp(16px, 24cqi, 72px); font-weight: 800; color: var(--ad-text); }
  .dart.empty .segment { color: var(--ad-muted-text); }
  /* The first empty dart adds a dart the cameras missed: a plus, dashed like darts by hand. */
  button.dart.add { border-style: dashed; }
  .dart.add .segment { color: var(--ad-accent-text); }
  .dart .points { font-size: clamp(11px, 9.5cqi, 44px); line-height: 1.2; min-height: 1.2em; }
  .sum .muted { font-size: clamp(11px, 2.1cqi, 44px); min-height: 1.2em; }
  /* Beside a pad, and in one line with the score, the word has less room. */
  .with-pad .sum .muted { font-size: clamp(11px, 1.6cqi, 28px); }
  @media (max-height: 640px) { .sum .muted { font-size: clamp(11px, 1.6cqi, 28px); } }
  .dart .points { color: var(--ad-muted-text); }
  /* What a dart is worth in Cricket, Golf and others: in words, and as a sign where they have no room. */
  .dart .points .sign { display: none; }
  .dart .points .sign::before { content: attr(data-sign); }
  @container (max-width: 96px) {
    .visit .dart .points .words { display: none; }
    .visit .dart .points .sign { display: inline; }
  }
  .sum { min-width: 0; border: 1px solid transparent; color: var(--ad-accent-text); background: color-mix(in srgb, var(--ad-accent) 14%, var(--ad-own-tile, transparent)); }
  /* The last visit, which a tap undoes; the second tap that confirms is red. */
  button.sum { position: relative; font: inherit; cursor: pointer; touch-action: manipulation; }
  button.sum:focus-visible { outline: 3px solid var(--ad-accent); outline-offset: 2px; }
  /* The undo arrow keeps to the very corner, clear of the words and the score of the last visit. */
  .visit .sum .cue { top: clamp(2px, .4cqi, 8px); right: clamp(2px, .4cqi, 8px); width: clamp(10px, .9cqi, 18px); height: clamp(10px, .9cqi, 18px); }
  .sum.confirm .cue { color: inherit; }
  /* A dart of the visit corrects with a tap; entered, corrected and bot darts are marked. */
  button.dart { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; }
  /* Every tile of the visit is as high as one a finger taps, so the row keeps its height
     whether its darts and the last visit can be tapped or not. */
  @media (any-pointer: coarse) { .visit > :is(.dart, .sum) { min-height: 44px; } }
  button.dart:focus-visible { outline: 3px solid var(--ad-accent); outline-offset: 2px; }
  .visit .dart .cue {
    top: clamp(3px, 4cqi, 10px); right: clamp(3px, 4cqi, 10px); width: clamp(11px, 9cqi, 20px); height: clamp(11px, 9cqi, 20px);
  }
  .dart.picked { border-color: var(--ad-accent); box-shadow: inset 0 0 0 2px var(--ad-accent); }
  .dart.manual, .dart.corrected { border-style: dashed; }
  .dart.manual, .dart.corrected { border-color: var(--ad-line, rgba(127,127,127,.4)); }
  .dart.bot { background: color-mix(in srgb, var(--ad-accent) 10%, var(--ad-own-tile, transparent)); }
  /* A dart that counted nothing in a Cricket game. */
  .dart.dead .segment { color: var(--ad-muted-text); text-decoration: line-through clamp(2px, 2cqi, 4px); }
  .sum .muted { color: inherit; }
  .sum .value { font-size: clamp(22px, 4.2cqi, 72px); font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; }
  /* What the visit is worth, with its word, keeps to its tile: a long word makes the number smaller,
     never the row higher, and stays large enough to read. */
  .sum .value.fitted {
    container-type: inline-size; width: 100%; min-height: 1em; display: flex; justify-content: center; white-space: nowrap;
  }
  .sum .worth {
    --unit: .42;
    font-size: min(
      1em,
      100cqi / (var(--digits) * .6 + var(--letters) * .55 * var(--unit)),
      (100cqi - var(--letters) * 6.1px) / (var(--digits) * .6)
    );
  }
  .sum .unit { font-size: max(11px, var(--unit) * 1em); }
  /* Where the word has no room beside it, the number stands alone, and only a screen reader says the word. */
  @container (max-width: 63px) { ${NUMBER_ALONE(".long")} }
  @container (max-width: 58px) { ${NUMBER_ALONE(".counted")} }
  /* The new game screen: large targets for a finger, readable from the oche. */
  .lobby-toggle, .page-button, .lobby-cta, .lobby button { font: inherit; cursor: pointer; touch-action: manipulation; }
  .takeout-done {
    flex: none; align-self: center; min-height: 56px; padding: 0 clamp(24px, 4cqi, 56px); border: none;
    border-radius: 999px; font: inherit; font-size: clamp(16px, 2.4cqi, 28px); font-weight: 800; color: #fff;
    background: var(--ad-accent-fill); cursor: pointer; touch-action: manipulation;
  }
  .takeout-done[hidden] { display: none; }
  /* While nobody waits for it, the button is there without calling for a tap. */
  .takeout-done.quiet { color: var(--ad-accent-text); background: transparent; box-shadow: inset 0 0 0 2px var(--ad-accent); }
  .page-button, .lobby-toggle {
    display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 14px; border-radius: 999px;
    font-size: clamp(12px, 1.5cqi, 18px); font-weight: 700; color: var(--ad-accent-text);
    border: 1px solid var(--ad-accent); background: var(--ad-own-tile, none);
  }
  .lobby-cta {
    align-self: center; min-height: 56px; padding: 0 clamp(24px, 4cqi, 56px); border: none; border-radius: 999px;
    font-size: clamp(16px, 2.4cqi, 28px); font-weight: 800; color: #fff; background: var(--ad-accent-fill);
  }
  .idle-actions {
    flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: center;
    gap: 8px clamp(8px, 2cqi, 24px);
  }
  .plan-offer {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    min-height: 56px; max-width: 100%; padding: 4px clamp(16px, 3cqi, 40px); border-radius: 28px;
    font: inherit; line-height: 1.15; cursor: pointer; touch-action: manipulation;
    color: var(--ad-accent-text); border: 1px solid var(--ad-accent); background: none;
  }
  .plan-close {
    min-height: 44px; padding: 0 16px; border: none; background: none; color: var(--ad-muted-text);
    font: inherit; font-size: clamp(14px, 1.6cqi, 20px); font-weight: 700; cursor: pointer; touch-action: manipulation;
  }
  /* What a training plan brought: a row for each step, with the number large enough for the oche. */
  .plan-results {
    flex: none; width: 100%; display: grid; grid-template-columns: minmax(0, 1fr); column-gap: clamp(16px, 3cqi, 60px); align-items: start;
    font-size: clamp(16px, 3cqi, 34px);
  }
  .plan-result { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .plan-result :is(th, td) { padding: .16em .4em; line-height: 1.15; text-align: center; vertical-align: middle; }
  .plan-result th { width: 42%; font-size: max(12px, .8em); font-weight: 700; text-align: left; color: var(--ad-text); overflow-wrap: anywhere; }
  .plan-result td { font-weight: 800; color: var(--ad-accent-text); }
  .plan-result .compare { width: 32%; font-size: max(11px, .72em); font-weight: 700; color: var(--ad-muted-text); }
  .plan-result small { display: block; font-size: max(11px, .55em); font-weight: 600; color: var(--ad-muted-text); }
  .plan-result th small { font-size: max(11px, .69em); }
  .plan-result .compare small { font-size: max(11px, .76em); }
  .plan-result small:empty { display: none; }
  .plan-result tr + tr > *, .plan-result + .plan-result tr > * { border-top: 1px solid var(--ad-line, rgba(127,127,127,.2)); }
  .plan-result .new-best > * { background: color-mix(in srgb, ${STATUS_COLORS.ready} 16%, transparent); }
  .plan-result .new-best .compare { color: var(--ad-text); }
  @container (min-width: 760px) {
    .plan-results.two { grid-template-columns: repeat(2, minmax(0, 1fr)); font-size: clamp(14px, 2cqi, 34px); }
    .plan-result + .plan-result tr:first-child > * { border-top: none; }
  }
  /* What comes next stays in reach while the steps of a long plan scroll beneath it, as the
     start of a game does. */
  .plan-results ~ .idle-actions {
    --ad-card-fill: var(--ha-card-background, var(--card-background-color, #1c1c1c));
    position: sticky; bottom: 0; z-index: 1; padding-block: 4px;
    background: var(--ad-own-background, linear-gradient(var(--ad-card-fill), var(--ad-card-fill)), var(--primary-background-color, #111));
  }
  .plan-offer-name { font-size: clamp(14px, 1.8cqi, 22px); font-weight: 700; }
  .plan-offer-games { font-size: clamp(12px, 1.2cqi, 15px); }
  .scoreboard .plan-buttons { flex: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .scoreboard .plan-buttons button {
    min-height: 44px; min-width: 44px; padding: 0 clamp(16px, 2.4cqi, 32px); border-radius: 999px;
    font: inherit; font-size: clamp(14px, 1.6cqi, 20px); font-weight: 700; cursor: pointer; touch-action: manipulation;
    color: var(--ad-accent-text); border: 1px solid var(--ad-accent); background: none;
  }
  .choosing .main { justify-content: flex-start; }
  .lobby {
    display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: clamp(14px, 2.4cqi, 32px); align-items: start;
    font-size: clamp(14px, 1.2cqi, 19px);
  }
  /* A portrait tablet or a phone stacks the games above the players; a small landscape
     screen keeps them side by side. */
  @container (max-width: 880px) { .lobby { grid-template-columns: minmax(0, 1fr); } }
  @media (orientation: landscape) {
    @container (min-width: 640px) { .lobby { grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); } }
  }
  .lobby-games, .lobby-setup {
    display: grid; grid-template-columns: minmax(0, 1fr); gap: clamp(12px, 1.8cqi, 22px); align-content: start;
  }
  .lobby .section-label { margin-bottom: 8px; font-size: clamp(11px, 1.4cqi, 15px); }
  /* How the chosen game is played, below its group. */
  .lobby-rules { margin-top: 10px; }
  .lobby-rules p { margin: 0 0 4px; line-height: 1.4; max-width: 60ch; }
  .game-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(clamp(112px, 15cqi, 180px), 1fr)); gap: 8px; }
  .lobby button {
    min-height: 48px; padding: 0 14px; border-radius: 14px; font-weight: 700; color: var(--ad-text);
    border: 2px solid var(--ad-line, rgba(127,127,127,.3));
    background: color-mix(in srgb, var(--ad-text) 5%, transparent);
  }
  .lobby button:disabled { opacity: .4; cursor: default; }
  /* Training games have longer names. */
  .lobby-group.training .game-grid, .lobby-group.more .game-grid {
    grid-template-columns: repeat(auto-fill, minmax(clamp(150px, 20cqi, 240px), 1fr));
  }
  .lobby .game {
    --picture-size: clamp(34px, 4.2cqi, 50px);
    display: flex; flex-wrap: wrap; align-items: center; align-content: center; justify-content: flex-start;
    gap: 4px clamp(6px, .9cqi, 12px); min-height: clamp(52px, 7cqi, 76px); padding: 6px;
    font-size: clamp(15px, 2.1cqi, 26px); line-height: 1.1; text-align: start; hyphens: auto; overflow-wrap: break-word;
  }
  .game > span { min-width: 0; }
  /* The picture stands beside a name where the tile has room for both, and above it elsewhere. */
  .lobby-group:is(.cricket, .party) .game > span { flex: 1 1 5.2em; }
  .lobby-group:is(.training, .more) .game > span { flex: 1 1 6em; }
  .lobby-group.training .game > span { min-width: min-content; }
  .lobby [aria-pressed="true"] { color: #fff; background: var(--ad-accent-fill); border-color: var(--ad-accent-fill); }
  .lobby-players { list-style: none; margin: 0 0 10px; padding: 0; display: grid; gap: 6px; }
  .lobby-player {
    padding: 4px 4px 4px 12px; border-radius: 16px; font-weight: 700; background: color-mix(in srgb, var(--ad-accent) 12%, transparent);
  }
  /* One row for each player, by the room that the list has. */
  .lobby-players { container-type: inline-size; }
  .lobby-row { display: flex; align-items: center; gap: 6px; min-height: 48px; font-size: clamp(16px, 4.6cqi, 24px); }
  .lobby-player.resting { color: var(--ad-muted-text); background: none; outline: 1px dashed var(--ad-line, rgba(127,127,127,.4)); }
  /* In a narrow column the moves go below the name and the start score. */
  .lobby-player .dress { width: 48px; margin: -6px 0; background: none; border: 0; }
  .lobby-player .who { flex: 1 1 6em; min-width: 0; overflow-wrap: anywhere; hyphens: auto; }
  .lobby-moves { flex: none; display: inline-flex; gap: 4px; margin-inline-start: auto; }
  .lobby-player button { min-width: 48px; padding: 0; }
  .lobby .lobby-moves button { min-width: 44px; min-height: 44px; font-size: 16px; }
  .lobby .lobby-moves .move { border-color: transparent; background: none; }
  .lobby-moves .handle { display: none; }
  @container (max-width: 335px) {
    .lobby-player:not(.moving) .move { display: none; }
    .lobby-player:not(.moving) .handle { display: inline-block; }
  }
  @container (max-width: 285px) { .lobby-row .avatar { display: none; } }
  .lobby-start { display: flex; align-items: center; justify-content: flex-end; gap: 4px; padding-block: 2px; font-size: 18px; font-variant-numeric: tabular-nums; }
  .lobby-start .lobby-from { margin-inline-end: 8px; font-size: 14px; }
  .lobby-start b { min-width: 3.2ch; text-align: center; font-size: .85em; color: var(--ad-muted-text); }
  .lobby-start.own b { color: var(--ad-accent-text); }
  .lobby .lobby-player .lobby-start button { min-width: 36px; }
  .lobby-own { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px 12px; }
  .lobby .lobby-player .lobby-out {
    display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    min-width: 5.2em; padding: 0 8px; font-size: .62em; color: var(--ad-muted-text);
  }
  .lobby-out .out-label { font-size: .85em; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
  .lobby-out .out-value { font-size: 1.15em; }
  .lobby .lobby-player .lobby-out.own { color: var(--ad-accent-text); }
  .lobby-from { font-size: .85em; font-weight: 400; color: var(--ad-muted-text); font-variant-numeric: tabular-nums; }
  /* Who the bot is: a tile for each, the one that adapts across the whole width. */
  .bot-picture { flex: none; width: 44px; height: 44px; margin: -6px 0; }
  .bot-picture :is(.line, .way) { fill: none; stroke-width: 3; stroke-linecap: round; }
  .bot-picture .way { stroke-width: 4.5; }
  .bot-is { display: block; font-size: .8em; font-weight: 400; color: var(--ad-muted-text); }
  /* The die beside its name rolls another one. */
  .lobby .bot-die { display: inline-grid; place-items: center; border: 0; background: none; touch-action: manipulation; }
  .bot-die svg { width: 34px; height: 34px; }
  .bot-picker { display: grid; gap: 8px; margin-top: 16px; }
  .bot-picker .section-label { margin-bottom: 0; }
  /* The last ones share what is left of their row. */
  .bot-figures { display: flex; flex-wrap: wrap; gap: 8px; }
  .lobby .bot-figure {
    display: flex; align-items: center; gap: 10px; padding: 8px 12px; text-align: left; line-height: 1.25; font-weight: 400;
  }
  .bot-figures .bot-figure { flex: 1 1 9.5em; flex-direction: column; align-items: flex-start; gap: 6px; justify-content: flex-start; }
  .bot-figure .bot-picture { width: 52px; height: 52px; margin: 0; }
  .bot-who { min-width: 0; overflow-wrap: anywhere; hyphens: auto; }
  .bot-who b { display: block; font-size: 1.1em; }
  .bot-who > span { font-size: .85em; color: var(--ad-muted-text); }
  .lobby [aria-pressed="true"] .bot-who > span { color: inherit; }
  .bot-moods { display: flex; flex-wrap: wrap; gap: 8px; }
  .bot-tips { margin: 0; font-size: .85em; line-height: 1.4; }
  .bot-by-number { justify-self: start; }
  .bot-number { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; font-size: clamp(16px, 2cqi, 24px); }
  .bot-number .muted { flex: 1 1 12em; font-size: .75em; }
  :is(.suggestions, .lineup) { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
  .lobby .suggestion { display: inline-flex; align-items: center; border-radius: 999px; }
  .lobby .draw { border-radius: 999px; }
  .lobby .suggestion[hidden] { display: none; }
  .suggestion .home { margin-left: 6px; color: var(--ad-ok-text); }
  .lobby .suggestion.guest { border-style: dashed; }
  .lobby-teams { margin: 4px 0 10px; overflow-wrap: anywhere; }
  /* Partners have the same edge: seats 1 and 3, and 2 and 4. */
  .paired > .lobby-player { border-inline-start: 5px solid var(--ad-accent); }
  .paired > .lobby-player:nth-child(even) { border-inline-start-color: var(--ad-warning, #ffa600); }
  .lobby-teams .against { margin: 0 0 2px; font-size: clamp(16px, 1.8cqi, 22px); font-weight: 700; line-height: 1.3; }
  /* What an option means, in half a sentence below it. */
  .lobby .about { margin: 0; font-size: clamp(13px, 1.25cqi, 17px); font-weight: 400; line-height: 1.4; color: var(--ad-muted-text); }
  .lobby-block > .about { margin-top: 8px; }
  /* A draw shows that something happened, also where everybody keeps their place. */
  @media (prefers-reduced-motion: no-preference) {
    .drawn > .lobby-player { animation: drawn .4s ease-out both; }
    .drawn > .lobby-player:nth-child(2) { animation-delay: .06s; }
    .drawn > .lobby-player:nth-child(3) { animation-delay: .12s; }
    .drawn > .lobby-player:nth-child(n + 4) { animation-delay: .18s; }
    @keyframes drawn { from { opacity: 0; transform: translateY(-14px); } }
  }
  .name-entry { display: flex; gap: 8px; }
  .lobby-name, .lobby-late {
    flex: 1; min-width: 0; min-height: 48px; box-sizing: border-box; padding: 0 14px; border-radius: 14px;
    font: inherit; font-size: max(16px, 1em); color: var(--ad-text); background: none;
    border: 2px solid var(--ad-line, rgba(127,127,127,.3));
  }
  .steppers { display: flex; flex-wrap: wrap; gap: 8px 24px; }
  .stepper { display: grid; gap: 4px; }
  .stepper-label { font-size: clamp(13px, 1.6cqi, 18px); font-weight: 600; color: var(--ad-muted-text); }
  .stepper-controls { display: flex; align-items: center; gap: 10px; }
  .lobby .stepper button { min-width: 52px; font-size: 22px; }
  .stepper-value { min-width: 2ch; text-align: center; font-size: clamp(20px, 2.6cqi, 32px); font-variant-numeric: tabular-nums; }
  .lobby-nobody { margin: 0 0 10px; font-size: clamp(12px, 1.5cqi, 16px); }
  /* A rule: its name and what it can be, and below what that means. That of the game itself
     stands below it, the others behind one line. */
  .rule { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .rule .stepper-label { min-width: 3.4em; }
  .rule .about { flex: 1 0 100%; }
  .lobby-group > :is(.rule, .toggle) { margin-top: 14px; }
  .more-rules { display: grid; gap: 16px; margin-top: 14px; }
  .format > .toggle { margin-top: 10px; }
  .lobby .more-options {
    display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; width: 100%; font-weight: 400; text-align: start;
  }
  .more-set { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--ad-muted-text); }
  .more-options[aria-expanded="true"] .cue { transform: rotate(90deg); }
  .lobby .toggle {
    display: flex; align-items: center; justify-content: space-between; gap: 14px; width: 100%; padding: 9px 14px;
    text-align: start; line-height: 1.3;
  }
  .toggle-name { display: block; }
  .lobby .toggle[aria-pressed="true"] {
    color: var(--ad-text); background: color-mix(in srgb, var(--ad-accent) 14%, transparent); border-color: var(--ad-accent);
  }
  .switch { flex: none; box-sizing: border-box; width: 44px; height: 26px; padding: 3px; border-radius: 13px; background: var(--ad-line, rgba(127,127,127,.45)); }
  .switch::before { content: ""; display: block; width: 20px; height: 20px; border-radius: 50%; background: #fff; }
  [aria-pressed="true"] > .switch { background: var(--ad-accent-fill); }
  [aria-pressed="true"] > .switch::before { margin-inline-start: 18px; }
  @media (forced-colors: active) { .switch { border: 1px solid; } .switch::before { background: CanvasText; } }
  .choice-options { display: flex; flex-wrap: wrap; gap: 8px; }
  .rule .stepper-value { min-width: 4ch; font-size: clamp(16px, 2cqi, 24px); }
  /* The start stays in reach at the bottom of the screen while the page scrolls, below
     both columns and above a phone's home indicator, across the whole card. The card's
     background lies on the page's, so the games scrolling beneath stay hidden with a
     theme whose cards are see-through. */
  .lobby-actions {
    --ad-card-fill: var(--ha-card-background, var(--card-background-color, #1c1c1c));
    grid-column: 1 / -1;
    position: sticky; bottom: 0; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end;
    gap: 10px; margin: 0 calc(-1 * var(--ad-pad));
    padding: 10px var(--ad-pad) calc(10px + var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)));
    background: var(--ad-own-background, linear-gradient(var(--ad-card-fill), var(--ad-card-fill)), var(--primary-background-color, #111));
    box-shadow: 0 -10px 12px -10px rgba(0, 0, 0, .45);
  }
  /* On a phone the start fills the rest of the row, or a row of its own. */
  @container (max-width: 560px) { .lobby-actions .start { flex: 1 1 10em; } }
  /* On a screen higher than the choice, as a large monitor, the start bar stays at the
     bottom of the card instead of right below the choice. */
  .scoreboard.full.choosing .lobby { flex: 1 0 auto; grid-template-rows: auto minmax(0, 1fr); }
  .scoreboard.full.choosing .lobby:has(.lobby-now) { grid-template-rows: auto auto minmax(0, 1fr); }
  .scoreboard.full.choosing .lobby-actions { align-self: end; }
  @container (max-width: 880px) {
    .scoreboard.full.choosing .lobby { grid-template-rows: auto auto minmax(0, 1fr); }
    .scoreboard.full.choosing .lobby:has(.lobby-now) { grid-template-rows: auto auto auto minmax(0, 1fr); }
  }
  /* From the start bar to the players, where they are below the games. */
  .lobby .lobby-who {
    display: none; flex: 1 1 100%; align-items: center; gap: 6px; min-width: 0; padding: 0 12px; text-align: start;
    background: none; font-weight: 500;
  }
  .lobby-who .who-label { font-weight: 700; }
  .lobby-who .who-names { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @container (max-width: 880px) { .lobby .lobby-who { display: flex; } }
  @media (orientation: landscape) {
    @container (min-width: 640px) { .lobby .lobby-who { display: none; } }
  }
  /* The game on the board, above the choice of the next one. */
  .lobby-now {
    grid-column: 1 / -1; display: grid; gap: 8px; padding: 12px; border-radius: 16px;
    background: color-mix(in srgb, var(--ad-accent) 12%, transparent);
  }
  .lobby-now p { margin: 0; }
  .lobby .lobby-now .section-label { margin: 0; }
  .now-title { font-size: clamp(16px, 2cqi, 24px); }
  .now-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .now-opened { display: grid; gap: 8px; }
  .now-opened .muted { font-size: 13px; }
  .now-opened .suggestions { margin: 0; }
  .lobby-now [aria-expanded="true"] { border-color: var(--ad-accent); }
  .format-about { margin: 0 0 10px; line-height: 1.4; max-width: 60ch; }
  /* The game waits for the board, which counts nothing now: a band between the header and the
     scores, over every look, whose status can be read from the oche, with the button that goes on.
     Its colours are its own, so that no theme and no skin takes them away. */
  .waits {
    --ad-text: #1d1500;
    flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: clamp(8px, 1cqi, 20px) clamp(12px, 2cqi, 40px);
    padding: clamp(8px, 1cqi, 18px) clamp(14px, 2cqi, 36px); border-radius: clamp(12px, 1.4cqi, 24px);
    color: var(--ad-text); background: #ffb300;
  }
  .waits:is(.board, .error, .uncalibrated, .cameras) { --ad-text: #fff; background: #b3261e; }
  .waits-words { flex: 1 1 60%; min-width: 0; }
  .waits b { display: block; font-size: clamp(21px, min(4.7cqi, 9vh), 96px); font-weight: 800; line-height: 1.1; overflow-wrap: break-word; }
  /* Upright, a screen is narrow and has the height for it. */
  @media (orientation: portrait) {
    .waits-words { flex-basis: 100%; }
    .waits b { font-size: clamp(21px, 6.8cqi, 96px); }
  }
  .waits p { margin: 0; font-size: clamp(14px, min(2cqi, 4vh), 40px); font-weight: 600; line-height: 1.25; }
  .waits .action {
    min-height: clamp(44px, 5cqi, 88px); padding: 0 clamp(16px, 2cqi, 40px); font-size: clamp(16px, min(2.2cqi, 5vh), 44px); font-weight: 800;
    color: #fff; background: #1d1500; border-color: #1d1500;
  }
  .waits:is(.board, .error, .uncalibrated, .cameras) .action { color: #1d1500; background: #fff; border-color: #fff; }
  .lobby-hint { flex: 1 1 100%; font-weight: 700; color: var(--ad-warn-text); }
  .lobby-hint.lobby-error { color: var(--ad-error-text); }
  .lobby-hint:empty { display: none; }
  .lobby .secondary { background: none; }
  .lobby .start {
    min-height: 60px; padding: 0 clamp(20px, 3cqi, 40px); font-size: clamp(17px, 2.3cqi, 26px); font-weight: 800;
    color: #fff; background: var(--ad-accent-fill); border-color: var(--ad-accent-fill);
  }
  /* A phone that lies down has the height for a few games only: the game on the board and the
     start take one line each. */
  @media (max-height: 500px) and (orientation: landscape) {
    .lobby { row-gap: 8px; }
    .lobby-games, .lobby-setup { gap: 8px; }
    .lobby .section-label { margin-bottom: 4px; }
    .lobby .mode { min-height: 44px; }
    /* What is played has two lines, and the buttons take two as well where they need them: a
       tournament has three. */
    .lobby-now { grid-template-columns: auto minmax(min-content, 1fr) auto; align-items: center; gap: 4px 12px; padding: 2px 2px 2px 14px; }
    .lobby-now > .section-label { margin: 0; white-space: nowrap; }
    .now-title { line-height: 1.2; }
    .now-title > * { display: inline-block; max-width: 34vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: bottom; }
    .now-title > .muted { font-size: 12px; }
    .now-actions { flex-wrap: nowrap; gap: 6px; }
    .lobby .now-actions > button { padding: 0 8px; font-size: 14px; line-height: 1.15; }
    .now-opened { grid-column: 1 / -1; padding-block-end: 8px; }
    .lobby :is(.now-actions, .lobby-actions) > button { min-height: 44px; }
    .lobby-actions { flex-wrap: nowrap; padding-block: 6px calc(6px + var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))); }
    .lobby-actions > .lobby-hint { flex: 1 1 0; min-width: 0; font-size: 14px; line-height: 1.2; }
    .lobby-actions > .lobby-who { flex: 1 1 0; }
    .lobby-actions:has(> .lobby-hint) > .lobby-who { display: none; }
    .lobby-actions > .start { flex: 0 0 auto; }
  }
  @media (max-height: 500px) and (max-width: 740px) and (orientation: landscape) {
    .lobby-now { grid-template-columns: minmax(min-content, 1fr) auto; }
    .lobby-now > .section-label { display: none; }
  }
  /* The lowest of them have no height for that line, the choice between a match and a tournament and
     the name of the first group as well, which X01 says with its numbers: a screen reader has it. */
  @media (max-height: 350px) and (orientation: landscape) {
    .lobby:has(> .lobby-now), .lobby-now + .lobby-games { row-gap: 4px; }
    .lobby-now + .lobby-games > .lobby-mode + .lobby-group > .section-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .lobby-now + .lobby-games > .lobby-mode + .lobby-group .game { min-height: 44px; padding-block: 2px; }
  }
  /* With its keyboard open, there is a name to type and no room for a bar above it, and the page
     scrolls it to below the toolbar of Home Assistant. */
  @media (max-height: 240px) and (orientation: landscape) {
    .lobby-actions { position: static; }
    .lobby-name { scroll-margin-top: var(--header-height, 56px); }
  }
  /* Idle mode: panels in turn, faded in unless the device asks for less motion. */
  .idle-panel { display: flex; flex-direction: column; gap: clamp(8px, 1.6cqi, 20px); animation: ad-fade .6s ease both; }
  @keyframes ad-fade { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
  @media (prefers-reduced-motion: reduce) { .idle-panel { animation: none; } }
  .idle-back { text-align: center; font-size: clamp(11px, 1.4cqi, 15px); }
  .ranking {
    list-style: none; margin: 0 auto; padding: 0; width: min(100%, 960px); display: grid; gap: clamp(6px, 1.2cqi, 14px);
  }
  .ranking li {
    display: flex; align-items: center; gap: clamp(8px, 1.6cqi, 20px); padding: clamp(8px, 1.4cqi, 16px) clamp(12px, 2cqi, 24px);
    border-radius: 16px; font-size: clamp(16px, 2.8cqi, 36px); background: color-mix(in srgb, var(--ad-text) 5%, transparent);
  }
  .ranking li.winner { background: color-mix(in srgb, ${STATUS_COLORS.ready} 16%, transparent); }
  .ranking .rank { min-width: 1.2em; font-weight: 800; color: var(--ad-accent-text); }
  .ranking .who { flex: 1; min-width: 0; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ranking .score { font-weight: 800; font-variant-numeric: tabular-nums; }
  .ranking .muted { font-size: .55em; color: var(--ad-muted-text); }
  .match-head { text-align: center; font-size: clamp(14px, 2.2cqi, 28px); font-weight: 700; color: var(--ad-muted-text); }
  .records {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(clamp(160px, 24cqi, 300px), 1fr));
    gap: clamp(8px, 1.4cqi, 16px); width: min(100%, 1100px); margin: 0 auto;
  }
  .records div { padding: clamp(10px, 1.6cqi, 18px); border-radius: 16px; background: color-mix(in srgb, var(--ad-text) 5%, transparent); }
  .records dt { font-size: clamp(12px, 1.6cqi, 18px); color: var(--ad-muted-text); }
  .records dd { margin: 4px 0 0; font-size: clamp(20px, 3.4cqi, 44px); font-weight: 800; font-variant-numeric: tabular-nums; }
  .goal {
    width: min(80%, 640px); height: 12px; border-radius: 999px; overflow: hidden;
    background: color-mix(in srgb, var(--ad-text) 12%, transparent);
  }
  .goal i { display: block; height: 100%; border-radius: inherit; background: var(--ad-accent); }
  .goal.reached i { background: ${STATUS_COLORS.ready}; }
  /* Tournaments: who plays next, the round robin table and the knockout bracket. */
  .tournament { display: flex; flex-direction: column; gap: clamp(10px, 1.8cqi, 24px); width: 100%; }
  .next-up {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px clamp(10px, 2cqi, 24px);
    padding: clamp(10px, 1.6cqi, 20px); border-radius: 18px; text-align: center;
    background: color-mix(in srgb, var(--ad-accent) 12%, transparent);
  }
  .next-up .section-label { flex-basis: 100%; font-size: clamp(11px, 1.4cqi, 15px); }
  .pairing {
    display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: .35em;
    font-size: clamp(20px, 3.6cqi, 48px); font-weight: 800; color: var(--ad-text);
  }
  .pairing .vs { font-size: max(.5em, 11px); font-weight: 600; color: var(--ad-muted-text); }
  .countdown { font-size: clamp(13px, 1.8cqi, 22px); font-weight: 600; color: var(--ad-muted-text); }
  .start-next, .undo-result {
    min-height: 44px; padding: 0 18px; border-radius: 999px; cursor: pointer; touch-action: manipulation;
    font: inherit; font-size: clamp(13px, 1.7cqi, 20px); font-weight: 700;
    color: #fff; background: var(--ad-accent-fill); border: none;
  }
  .undo-result {
    display: inline-grid; align-content: center; justify-items: center; align-self: center; font-weight: 600; color: var(--ad-text); background: none;
    border: 1px solid var(--ad-line, rgba(127,127,127,.4));
  }
  .undo-result::after { content: attr(data-room); height: 0; overflow: hidden; visibility: hidden; }
  /* When a tournament is expected to end, and on several boards a box per board above it, the card's own marked. */
  .forecast { margin: 0; text-align: center; font-size: clamp(12px, 1.6cqi, 18px); color: var(--ad-muted-text); }
  .boards { width: min(100%, 1100px); margin: 0 auto; }
  .boards ul {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    gap: clamp(6px, 1cqi, 12px); margin: 0; padding: 0; list-style: none;
  }
  .boards li {
    display: flex; flex-direction: column; gap: 2px; padding: clamp(8px, 1.2cqi, 14px); border-radius: 14px;
    background: color-mix(in srgb, var(--ad-text) 5%, transparent);
  }
  .boards li.own { box-shadow: inset 0 0 0 2px var(--ad-accent); }
  .boards .board-name {
    font-size: clamp(11px, 1.4cqi, 15px); font-weight: 700; letter-spacing: .06em; text-transform: uppercase;
    color: var(--ad-muted-text);
  }
  .boards .board-match { font-size: clamp(14px, 2cqi, 24px); font-weight: 700; color: var(--ad-text); }
  .boards li.waiting .board-match { font-weight: 600; color: var(--ad-muted-text); }
  .boards .vs { font-size: .7em; font-weight: 600; color: var(--ad-muted-text); }
  .boards .forecast { margin-top: clamp(6px, 1cqi, 10px); }
  .standings {
    width: min(100%, 1100px); margin: 0 auto; border-collapse: collapse; font-variant-numeric: tabular-nums;
    font-size: clamp(14px, 2.2cqi, 30px); color: var(--ad-text);
  }
  .standings th, .standings td { padding: .3em .45em; text-align: center; }
  .standings thead th {
    font-size: max(.55em, 11px); font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--ad-muted-text);
    white-space: nowrap;
  }
  .standings abbr { text-decoration: none; }
  /* The name takes the room the numbers leave, and a long one ends in an ellipsis. */
  .standings .who { width: 40%; max-width: 0; text-align: left; font-weight: 700; }
  .standings .player-name { display: flex; align-items: center; min-width: 0; }
  .standings .player-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* A player who left the tournament, whose name gives way first. */
  .standings .left { flex: none; margin-inline-start: .7em; font-size: max(.6em, 11px); font-weight: 600; color: var(--ad-muted-text); }
  .standings tbody tr { border-top: 1px solid var(--ad-line, rgba(127,127,127,.2)); }
  .standings .rank { width: 2em; font-weight: 800; color: var(--ad-accent-text); }
  .standings .points { font-weight: 800; }
  .standings tr.next { background: color-mix(in srgb, var(--ad-accent) 10%, transparent); }
  .standings tr.champion { background: color-mix(in srgb, ${STATUS_COLORS.ready} 16%, transparent); }
  /* Beside the name, not in it: a long name ends in an ellipsis, and the trophy stays. */
  .standings tr.champion .player-name::after { content: "🏆"; flex: none; margin-inline-start: .3em; }
  /* The places of a group that go on into the knockout. */
  .standings tr.through .rank { box-shadow: inset 4px 0 0 var(--ad-accent); }
  .groups {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
    gap: clamp(10px, 2cqi, 28px); align-items: start;
  }
  .groups .group { min-width: 0; }
  .groups .standings { font-size: clamp(12px, 1.6cqi, 22px); }
  .scoreboard.full .groups .standings { font-size: clamp(11px, min(1.5cqi, 2.6cqh), 22px); }
  .losers-label { margin: clamp(10px, 2cqi, 24px) 0 6px; font-size: clamp(11px, 1.4cqi, 15px); }
  .bracket { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: clamp(10px, 2.4cqi, 36px); }
  .bracket .round { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .bracket .duels { flex: 1; display: flex; flex-direction: column; justify-content: space-around; gap: 10px; }
  .bracket .section-label { font-size: clamp(11px, 1.4cqi, 15px); }
  .bracket .section-label.third { margin-top: 6px; }
  /* Brackets of more than four or eight matches one above the other keep their boxes small enough for a screen. */
  .bracket.big .slot { font-size: clamp(11px, 1.4cqi, 18px); min-height: 1.5em; padding: .15em .6em; }
  .bracket.huge .slot { font-size: clamp(10px, 1cqi, 14px); min-height: 1.4em; padding: .15em .45em; }
  .bracket.big .duels, .bracket.huge .duels { gap: 4px; }
  .duel {
    position: relative; border-radius: 14px; overflow: hidden; background: color-mix(in srgb, var(--ad-text) 4%, transparent);
    border: 2px solid var(--ad-line, rgba(127,127,127,.3));
  }
  .duel.live { border-color: var(--ad-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ad-accent) 25%, transparent); }
  .duel.bye { border-style: dashed; }
  .duel.bye .slot { color: var(--ad-muted-text); }
  .slot {
    display: flex; align-items: center; gap: .3em; min-height: 1.7em; padding: .25em .6em;
    font-size: clamp(13px, 2cqi, 26px); color: var(--ad-text);
  }
  .slot + .slot { border-top: 1px solid var(--ad-line, rgba(127,127,127,.2)); }
  .slot .who { flex: 1; min-width: 0; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .slot.open .who { font-weight: 500; font-style: italic; color: var(--ad-muted-text); }
  .slot .score { font-weight: 800; font-variant-numeric: tabular-nums; }
  .slot .score abbr { font-weight: 600; text-decoration: none; white-space: nowrap; color: var(--ad-muted-text); }
  .slot.won { background: color-mix(in srgb, ${STATUS_COLORS.ready} 16%, transparent); }
  .slot.lost { color: var(--ad-muted-text); }
  .duel.crowned .slot.won .score::before { content: "🏆 "; }
  /* A player who goes on slides into the next round, outlined for a moment. */
  .slot.fresh { animation: ad-advance 1.6s ease-out backwards; }
  @keyframes ad-advance {
    from { opacity: 0; transform: translateX(-1.5em); box-shadow: inset 0 0 0 3px var(--ad-accent); }
    35% { opacity: 1; transform: none; box-shadow: inset 0 0 0 3px var(--ad-accent); }
    to { box-shadow: inset 0 0 0 3px transparent; }
  }
  @media (prefers-reduced-motion: reduce) { .slot.fresh { animation: none; } }
  /* A phone shows the rounds one below the other. */
  @container (max-width: 560px) { .bracket { grid-auto-flow: row; } }
  .lobby-mode { display: flex; gap: 8px; }
  .lobby .mode { flex: 1; font-size: clamp(15px, 2cqi, 22px); }
  .formats { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
  /* Finger-sized at a touch screen. */
  @media (any-pointer: coarse) { .lobby-toggle, .caller-toggle { min-height: 40px; } }
  @media (any-pointer: coarse) { .page-button { min-height: 40px; } }
  /* The buttons of the pages of a skin, and a page over the whole scoreboard. */
  .pages { display: contents; }
  .page { position: absolute; inset: 0; z-index: 7; overflow: hidden; border-radius: inherit; background: var(--ad-own-background, var(--ha-card-background, var(--card-background-color, #fff))); }
  .page.clear { background: none; }
  .page:focus { outline: none; }
  /* Below it, the keypad or the new game screen may be longer than the screen: a page isn't. */
  .scoreboard.paged { min-height: min(560px, 90vh); max-height: 90vh; overflow: hidden; }
  .scoreboard.full.paged { height: calc(100dvh - var(--ad-taken)); min-height: 0; max-height: none; }
  /* The full-screen button: an icon in a ring, finger-sized at a touch screen. */
  .fullscreen-toggle {
    display: inline-grid; place-items: center; width: 36px; height: 36px; padding: 0; border-radius: 999px;
    cursor: pointer; touch-action: manipulation; color: var(--ad-muted-text); --mdc-icon-size: 22px;
    border: 1px solid var(--ad-line, rgba(127,127,127,.4)); background: var(--ad-own-tile, none);
  }
  .fullscreen-toggle[aria-pressed="true"] {
    color: #fff; background: var(--ad-accent-fill); border-color: var(--ad-accent-fill);
  }
  @media (any-pointer: coarse) { .fullscreen-toggle { width: 44px; height: 44px; } }
  /* Once, where the browser can't keep the screen on: what to do instead. It is a row of
     its own in the header, so every layout of the scoreboard keeps its grid areas. */
  .awake-hint, .voice-hint {
    flex: 1 0 100%; box-sizing: border-box; min-width: 0; margin: 0; padding: .6em 1em; border-radius: 12px; font-size: clamp(13px, 1.6cqi, 18px);
    color: var(--ad-warn-text); background: color-mix(in srgb, ${STATUS_COLORS.takeout} 14%, var(--ad-own-tile, transparent));
  }
  :is(.awake-hint, .voice-hint) a { color: inherit; font-weight: 700; }
  /* Why the standard look shows in place of the chosen one: a quiet line, once. */
  .look-hint { flex: 1 0 100%; box-sizing: border-box; min-width: 0; margin: 0; font-size: clamp(12px, 1.4cqi, 18px); color: var(--ad-muted-text); }
  .look-again {
    min-height: 40px; margin-inline-start: .5em; padding: 0 1em; border-radius: 999px; font: inherit; font-weight: 700; cursor: pointer;
    touch-action: manipulation; color: var(--ad-accent-text); border: 1px solid var(--ad-accent); background: var(--ad-own-tile, none);
  }

  /* Full height: numbers and tables take the width (cqi) and the height (cqh) of the
     scores, less what the names, routes and details below them need. */
  .scoreboard.full .main > .players { flex: 1 1 auto; grid-auto-rows: minmax(0, 1fr); }
  /* Each player's tile is a container of its own, so what is on it takes the room that this
     tile has: on a TV, on a phone and beside a pad alike, and readable from the oche. From
     the top: the name, the score in the middle of the room left, the route, the partners and
     the details. A part without words keeps its room, so nothing moves with a dart. */
  .scoreboard.full .player {
    container-type: size; display: block; min-height: 32px; padding: clamp(4px, 1.2cqi, 22px) clamp(6px, 1.2cqi, 24px);
  }
  .scoreboard.full .player .sheet {
    display: grid; height: 100%; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); grid-auto-rows: auto;
    justify-items: center; align-items: center; row-gap: 1.4cqh;
  }
  /* The type of a score fits the longest one of the game (--chars), and that of a name the
     longest name (--letters), so all tiles read alike and keep their size. */
  .scoreboard.full .player .big { font-size: clamp(22px, min(144cqi / var(--chars, 3), 57cqh, 100cqh - 58px), 460px); }
  .scoreboard.full .player .big.lives { font-size: clamp(18px, min(90cqi / var(--chars, 3), 50cqh, 100cqh - 58px), 260px); }
  .scoreboard.full .player .name {
    font-size: clamp(14px, min(170cqi / var(--letters, 12), 11cqh), 72px); line-height: 1.15; min-height: 1.15em;
  }
  /* What to throw next is as large as its beds let it be: three of them, or two and what they leave,
     fill the line of a narrow tile, and fewer leave room for larger type. The line keeps its height;
     three beds and what they leave take a second one. */
  .scoreboard.full .player .route { font-size: clamp(13px, min(14cqi, 12cqh), 104px); }
  .scoreboard.full .player .route-line { column-gap: min(.4em, 3cqi); min-height: 1.6em; font-size: 1em; }
  .scoreboard.full .player .route-line > * { font-size: min(.85em, 10cqi); }
  .scoreboard.full .player .route-line > .hunt { font-size: min(.75em, 8cqi); }
  .scoreboard.full .player .route-line > .bed { font-size: min(1em, 14cqi); }
  .scoreboard.full .player .route-line:has(> .bed:nth-child(3)) > .bed { font-size: min(1em, 10.2cqi - 1.4px); }
  .scoreboard.full .player .route-line > .setup { font-size: min(1em, 11.6cqi); }
  .scoreboard.full .player .route-line > .setup:has(> .bed:nth-child(2)) { font-size: min(1em, 9cqi); }
  .scoreboard.full .player .route-line > .setup:has(> .bed:nth-child(3)) { font-size: min(1em, 10cqi); }
  .scoreboard.full .player .members { font-size: clamp(12px, min(4.4cqi, 7cqh), 44px); }
  .scoreboard.full .player :is(.route, .members, .details) { align-self: end; justify-self: stretch; }
  .scoreboard.full .player .details { font-size: clamp(11px, min(6.4cqi, 7cqh), 44px); line-height: 1.3; }
  .scoreboard.full .player .details-line { min-height: 1.3em; }
  .scoreboard.full .players.teams .big { font-size: clamp(22px, min(144cqi / var(--chars, 3), 47cqh, 100cqh - 74px), 460px); }
  /* A long name takes two lines on the narrow tiles of three and more: then every name has
     the room of two, so that the scores stay side by side. */
  .scoreboard.full .players.long-names .name { font-size: clamp(14px, min(10cqi, 9cqh), 60px); min-height: 2.3em; }
  .scoreboard.full .players.long-names .big { font-size: clamp(22px, min(144cqi / var(--chars, 3), 49cqh, 100cqh - 74px), 460px); }
  .scoreboard.full .players.long-names .big.lives { font-size: clamp(18px, min(90cqi / var(--chars, 3), 42cqh, 100cqh - 74px), 260px); }
  /* A party in two and more rows has no more to say of a player than the score. */
  .scoreboard.full :is(.n5, .n6, .n7, .n8) .player .name { font-size: clamp(14px, min(10cqi, 13cqh), 60px); }
  .scoreboard.full :is(.n5, .n6, .n7, .n8).long-names .big { font-size: clamp(22px, min(144cqi / var(--chars, 3), 42cqh, 100cqh - 74px), 460px); }
  /* A low tile, as beside a pad on a phone: the name beside the score on one line, so that
     every score stays in sight. */
  @container (max-height: 110px) {
    .scoreboard.full .player .sheet {
      grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: minmax(0, 1fr); column-gap: 6px;
    }
    .scoreboard.full :is(.players, .players.long-names) .player .name {
      font-size: clamp(12px, min(112cqi / var(--letters, 12), 36cqh), 28px); min-height: 0; justify-self: start; text-align: left;
    }
    .scoreboard.full :is(.players, .players.long-names, .players.teams) .player :is(.big, .big.lives) {
      font-size: clamp(18px, min(24cqi, 72cqh), 64px);
    }
    .scoreboard.full .player :is(.route, .members, .details) { display: none; }
    /* The name of the bot needs the room more than how strong it is. */
    .scoreboard.full .player .badge.bot { display: none; }
    /* Why the visit counts nothing, and that the leg is won, take the place of the name until
       the darts are pulled: the tile is marked, and nothing moves. */
    .scoreboard.full .player .sheet > .name { grid-area: 1 / 1; }
    .scoreboard.full .player .sheet > .big { grid-area: 1 / 2; }
    .scoreboard.full .player .sheet:has(.note:is(.bust, .won, .taken)) > .name { visibility: hidden; }
    .scoreboard.full .player .route:has(.note:is(.bust, .won, .taken)) {
      display: block; grid-area: 1 / 1; align-self: center; font-size: clamp(11px, min(8cqi, 25cqh), 22px); line-height: 1.15; text-align: left;
    }
    .scoreboard.full .player .route:has(.note:is(.bust, .won, .taken)) > .route-line { min-height: 0; justify-content: flex-start; }
    .scoreboard.full .player .route-line > .note:is(.bust, .won, .taken) { font-size: 1em; }
  }
  .scoreboard.full .single .big { font-size: clamp(40px, min(24cqi, 100cqh - 13cqi), 420px); }
  .scoreboard.full .single .big.long { font-size: clamp(36px, min(11cqi, 100cqh - 13cqi), 200px); }
  .scoreboard.full .main:is(:has(.lobby-cta), :has(.plan-offer), :has(.plan-buttons)) .single .big { font-size: clamp(40px, min(24cqi, 100cqh - 13cqi - 80px), 420px); }
  /* A phone with the keypad below: the way to a new game goes before the figures of the session. */
  @container (max-height: 340px) { .scoreboard.full.with-pad .main:has(.idle-actions) .facts-box { display: none; } }
  .scoreboard.full .cricket td { font-size: clamp(13px, min(5cqi, 6.6cqh), 88px); }
  .scoreboard.full .cricket tbody th { font-size: clamp(12px, min(3.6cqi, 5.8cqh), 68px); line-height: 1.1; }
  .scoreboard.full .cricket thead th { font-size: clamp(12px, min(2.8cqi, 5.4cqh), 54px); }
  .scoreboard.full .cricket tr.total td { font-size: clamp(16px, min(5.4cqi, 7.4cqh), 96px); }
  .scoreboard.full .cricket tr.detail > * { font-size: clamp(11px, min(2.2cqi, 4cqh), 40px); line-height: 1.2; }
  .scoreboard.full .cricket.many td { font-size: clamp(12px, min(3.2cqi, 4.4cqh), 42px); }
  .scoreboard.full .cricket.many tbody th { font-size: clamp(11px, min(2.4cqi, 4cqh), 32px); }
  .scoreboard.full .cricket.many tr.total td { font-size: clamp(14px, min(4.2cqi, 5.6cqh), 56px); }
  /* The summary fills the height as well, in type for the oche; two players have room for more. */
  .scoreboard.full .main > .summary { flex: 1 1 auto; max-height: 100cqh; }
  .scoreboard.full .summary td { font-size: clamp(12px, min(2.8cqi, 4.7cqh), 56px); }
  .scoreboard.full .summary tbody th { font-size: clamp(11px, min(2.1cqi, 4.1cqh), 40px); }
  .scoreboard.full .summary.n2 td { font-size: clamp(12px, min(4cqi, 4.7cqh), 56px); }
  .scoreboard.full .summary.n2 tbody th { font-size: clamp(11px, min(3.2cqi, 4.1cqh), 40px); }
  .summary.n2 tr > :first-child { width: 36%; }
  .scoreboard.full .summary thead th { font-size: clamp(12px, min(2.6cqi, 5cqh), 48px); }
  .scoreboard.full .summary:is(.n3, .n4) thead th { padding-inline: 1px; }
  .scoreboard.full .summary.n2 thead th { font-size: clamp(12px, min(3.6cqi, 5cqh), 48px); }
  /* All steps of a plan in sight, above the row of what comes next. */
  .scoreboard.full .plan-results { font-size: clamp(12px, min(4.6cqi, (100cqh - 140px) / var(--steps) / 2.9), 60px); }
  @container (min-width: 760px) {
    .scoreboard.full .plan-results.two { font-size: clamp(12px, min(2.4cqi, (100cqh - 90px) / var(--rows) / 2.4), 60px); }
  }
  /* A phone with the keypad: the buttons leave the height to the steps. */
  @container (max-height: 340px) {
    .scoreboard.full .plan-results ~ .idle-actions :is(.plan-offer, .lobby-cta) { min-height: 44px; }
    .scoreboard.full .plan-results ~ .idle-actions .plan-offer-games { display: none; }
  }
  /* A phone lying down has one line for each step, and one for the buttons. */
  @container (max-height: 240px) {
    .scoreboard.full .plan-results { font-size: clamp(12px, min(3cqi, (100cqh - 64px) / var(--steps) / 1.6), 26px); }
    .scoreboard.full .plan-result th small { display: none; }
    .scoreboard.full .plan-result td { white-space: nowrap; }
    .scoreboard.full .plan-result td small:not(:empty) { display: inline; margin-inline-start: .4em; }
    .scoreboard.full .plan-result th { width: 30%; }
    .scoreboard.full .plan-result .compare { width: 42%; }
    .scoreboard.full .plan-results ~ .idle-actions { flex-wrap: nowrap; }
    .scoreboard.full .plan-results ~ .idle-actions button { min-width: 0; padding-inline: 12px; }
    .scoreboard.full .plan-results ~ .idle-actions :is(.lobby-cta, .plan-close) { flex: none; }
    .scoreboard.full .plan-offer-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  }
  .scoreboard.full .summary tr.result td { font-size: clamp(16px, min(5.6cqi, 7.5cqh), 96px); }
  .scoreboard.full .slot { font-size: clamp(12px, min(2cqi, 3.3cqh), 26px); }
  /* What the header, the next match and the labels leave of the height, shared by the matches one above the other. */
  .scoreboard.full .bracket:is(.big, .huge) .slot {
    font-size: clamp(11px, min(2cqi, 3.3cqh, 56cqh / var(--rows) / 3.6 - 2.5px), 26px);
  }
  .scoreboard.full .pairing { font-size: clamp(18px, min(3.6cqi, 6cqh), 48px); }
  .scoreboard.full .standings { font-size: clamp(12px, min(2.2cqi, 3.7cqh), 30px); }
  .scoreboard.full .banner { font-size: clamp(16px, min(3.4cqi, 5.5vh), 56px); padding: .3em .6em; }
  .scoreboard.full .outcome.offers .banner { font-size: clamp(16px, min(2.8cqi, 5.5vh), 56px); }
  /* A small landscape screen, such as 800 × 480 or 1024 × 600: less room around the parts. */
  @media (max-height: 640px) {
    .scoreboard.full { --ad-pad: 16px; padding: 10px var(--ad-pad); gap: 8px; }
    .scoreboard.full .visit :is(.dart, .sum) { padding: 4px 6px; flex-direction: row; gap: 8px; }
    /* The score of the visit as high as the darts' beds, and the undo arrow a corner of its own. */
    .scoreboard.full .visit .sum .value { font-size: clamp(16px, min(4.2cqi, 5.5vh), 56px); }
    .scoreboard.full .visit button.sum { padding-inline-end: calc(6px + clamp(10px, .9cqi, 18px)); }
    /* The words and the score of the tile beside the darts side by side need its room. */
    .scoreboard.full .visit { grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(8.5em, .8fr); }
    .scoreboard.full .visit .dart .segment { font-size: clamp(14px, min(19cqi, 5vh), 40px); }
    .scoreboard.full .visit .dart .points .words { display: none; }
    .scoreboard.full .visit .dart .points .sign { display: inline; }
    .scoreboard.full .rematch { min-height: 44px; padding-block: 4px; }
    /* A low screen has no room for a row more: the band takes that of the darts, but where somebody may
       want to correct them only on a phone on its side, whose scores need the rest. */
    @media (orientation: landscape) {
      .scoreboard.full:has(> .waits:not([hidden], .takeout, .cameras)) > .visit { display: none; }
    }
    @media (orientation: landscape) and (max-height: 440px) {
      .scoreboard.full:has(> .waits:not([hidden])) > .visit { display: none; }
    }
  }
  /* On a low touch screen, the tile beside the darts is as high as one that a finger taps: its word
     goes above the number, which leaves both the width for what the visit counts. */
  @media (max-height: 500px) and (any-pointer: coarse) {
    .scoreboard.full .visit .sum { flex-direction: column; gap: 0; }
    .scoreboard.full .visit .sum .worth { --unit: .55; }
  }
  /* Darts entered or corrected on a landscape screen: the pad beside the scores, where
     it is in reach without scrolling. */
  @media (orientation: landscape) {
    .scoreboard.full.with-pad {
      display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); grid-template-rows: auto auto minmax(0, 1fr) auto;
      grid-template-areas: "header header" "banner banner" "main pad" "visit pad"; align-items: stretch;
    }
    .scoreboard.full.with-pad > header { grid-area: header; }
    .scoreboard.full.with-pad > .outcome { grid-area: banner; }
    /* A row of its own only while it shows: an empty one would take its gap. */
    .scoreboard.full.with-pad:has(> .waits:not([hidden])) {
      grid-template-rows: auto auto auto minmax(0, 1fr) auto;
      grid-template-areas: "header header" "waits waits" "banner banner" "main pad" "visit pad";
    }
    /* What a training plan brought always has a banner, beside which the keys need the height. */
    .scoreboard.full.with-pad:has(> .main > .plan-results) { grid-template-areas: "header header" "banner pad" "main pad" "visit pad"; }
    .scoreboard.full.with-pad > .waits { grid-area: waits; }
    .scoreboard.full.with-pad > .main { grid-area: main; }
    .scoreboard.full.with-pad > .visit { grid-area: visit; }
    .scoreboard.full.with-pad > .pad-area { grid-area: pad; align-self: end; min-height: 0; }
    .scoreboard.full.with-pad .pad-numbers { grid-template-columns: repeat(5, minmax(0, 1fr)); }
    .scoreboard.full.with-pad .pad-score { --digit-span: 4; --answer-rows: 3; }
    /* Bulls, miss and the next player share a row, so that the keys end below the header. */
    @media (max-height: 640px) {
      /* A long line of rules breaks beside the buttons instead of moving them down to the keys. */
      .scoreboard.full.with-pad > header > .heading { flex: 1 1 0; min-width: 12em; }
      .scoreboard.full.with-pad .pad-extra { display: grid; grid-template-columns: repeat(auto-fit, minmax(4.2em, 1fr)); }
      .scoreboard.full.with-pad .pad-extra button { padding: 0 4px; line-height: 1.1; }
      .scoreboard.full.with-pad .pad button { min-height: 40px; }
      .scoreboard.full.with-pad :is(.pad, .pad-numbers, .pad-score, .pad-extra) { gap: 4px; }
    }
  }
  /* A portrait tablet: the tiles fill the height, two players one above the other. */
  @media (orientation: portrait) {
    .scoreboard.full .players.n2 { grid-template-columns: minmax(0, 1fr); }
    ${PAIRS}
    .scoreboard.full .single .big { font-size: clamp(80px, min(36cqi, 100cqh - 13cqi), 420px); }
    .scoreboard.full .cricket td { font-size: clamp(14px, min(6cqi, 6.2cqh), 80px); }
    .scoreboard.full .cricket tr.total td { font-size: clamp(18px, min(7cqi, 7.2cqh), 90px); }
    .scoreboard.full .cricket tbody th { font-size: clamp(13px, min(4.4cqi, 5.4cqh), 56px); }
  }
  /* A phone: the pad's keys take less room so the scores stay in sight. Its label gets a
     line of its own, S, D, T and the three views share the next one, and the bulls, the
     miss and the actions share one row. */
  @container (max-width: 560px) {
    .scoreboard.full .pad-head .section-label { flex-basis: 100%; }
    .scoreboard.full :is(.pad, .pad-numbers, .pad-score) { gap: 4px; }
    .scoreboard.full .pad button { min-height: 42px; padding: 0 6px; }
    .scoreboard.full .pad .multiplier { padding: 0 2px; }
    .scoreboard.full .pad-extra { display: grid; grid-template-columns: repeat(auto-fit, minmax(4.2em, 1fr)); gap: 4px; }
    .scoreboard.full .pad-extra button { line-height: 1.1; }
  }
  /* The board to tap fills the room the scores leave, on every screen: below them the
     scores keep a short line each, beside them the board takes the pad's column from
     the top to the bottom. Its zoom switch sits on the board's corner, as on a map, so
     the head keeps one line. */
  .scoreboard.full.board-pad > .main { flex: 1 1 0; min-height: 96px; }
  .scoreboard.full.board-pad > .pad-area { flex: 4 1 0; min-height: 0; display: flex; flex-direction: column; }
  .scoreboard.full.with-pad.board-pad > .pad-area { align-self: stretch; }
  .scoreboard.full .pad.on-board {
    flex: 1 1 0; min-height: 0;
    grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto minmax(min-content, 1fr) auto auto;
    grid-template-areas: "label view" "board board" "hint hint" "extra extra";
  }
  .scoreboard.full .pad.on-board > .pad-head { display: contents; }
  .scoreboard.full .pad.on-board > .pad-head > .section-label { grid-area: label; align-self: center; }
  .scoreboard.full .pad.on-board > .pad-head > .view { grid-area: view; }
  .scoreboard.full .pad.on-board > .pad-head > .zoom {
    grid-area: board; justify-self: end; align-self: start; z-index: 1; margin: 6px; min-height: 0;
    box-shadow: 0 2px 8px rgba(0, 0, 0, .35);
  }
  /* Safari takes no height of 100 % from a flexible row: without a size of its own, the board fills the row. */
  .scoreboard.full .pad.on-board > .pad-board {
    grid-area: board; width: 100%; height: auto; min-height: 0; aspect-ratio: auto; align-self: stretch; contain: size;
  }
  .scoreboard.full .pad.on-board > .pad-hint { grid-area: hint; }
  .scoreboard.full .pad.on-board > .pad-extra { grid-area: extra; }
  .scoreboard.full .section-label { font-size: clamp(11px, 1cqi, 15px); }
  /* A large landscape screen, as a touch monitor beside the board: the keys grow with
     its height. */
  @media (orientation: landscape) and (min-height: 641px) {
    .scoreboard.full.with-pad .pad { font-size: clamp(14px, min(1.8cqi, 2.6vh), 28px); }
    .scoreboard.full.with-pad .pad button:not(.zoom) { min-height: clamp(48px, 7vh, 88px); }
    /* The numbers grow into the room beside the scores and the darts. */
    .scoreboard.full.with-pad > .pad-area { align-self: stretch; display: flex; flex-direction: column; justify-content: flex-end; }
    .scoreboard.full.with-pad .pad:not(.on-board) { flex: 0 1 70vh; min-height: 0; grid-template-rows: auto minmax(0, 1fr) auto; }
    .scoreboard.full.with-pad .pad:not(.on-board) > .pad-numbers { grid-auto-rows: 1fr; font-size: 1.3em; }
  }
  /* A phone on its side: the pad takes the right half from the top to the bottom, its
     numbers in rows of ten as on a large screen, or of seven or five where ten keys
     would be narrower than a finger, 40 px. */
  @media (orientation: landscape) and (max-height: 440px) {
    .scoreboard.full.with-pad {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-areas: "header pad" "banner pad" "main pad" "visit pad";
    }
    .scoreboard.full.with-pad:has(> .waits:not([hidden])) {
      grid-template-areas: "header pad" "waits pad" "banner pad" "main pad" "visit pad";
    }
    .scoreboard.full.with-pad > .pad-area { align-self: stretch; overflow-y: auto; container-type: inline-size; }
    .scoreboard.full.with-pad .pad-numbers { grid-template-columns: repeat(5, minmax(0, 1fr)); }
    @container (min-width: 298px) {
      .scoreboard.full.with-pad .pad-numbers { grid-template-columns: repeat(7, minmax(0, 1fr)); }
      .scoreboard.full.with-pad .pad-score { --digit-span: 3; --answer-rows: 2; }
    }
    @container (min-width: 427px) {
      .scoreboard.full.with-pad .pad-numbers { grid-template-columns: repeat(10, minmax(0, 1fr)); }
      .scoreboard.full.with-pad .pad-score { --digit-span: 2; --answer-rows: 1; }
    }
    .scoreboard.full.with-pad .pad { gap: 4px; }
    .scoreboard.full.with-pad :is(.pad-numbers, .pad-score) { gap: 3px; }
    /* The keys grow into the height that is left below them, and scroll where they have too little. */
    .scoreboard.full.with-pad > .pad-area { display: flex; flex-direction: column; }
    .scoreboard.full.with-pad .pad:not(.on-board) { flex: 1 0 auto; display: flex; flex-direction: column; }
    .scoreboard.full.with-pad .pad:not(.on-board) > :is(.pad-numbers, .pad-score) { flex: 1 0 auto; grid-auto-rows: 1fr; }
    .scoreboard.full.with-pad .pad button { min-height: 40px; padding: 0 4px; }
    .scoreboard.full.with-pad .pad-extra { display: grid; grid-template-columns: repeat(auto-fit, minmax(4.2em, 1fr)); gap: 4px; }
    .scoreboard.full.with-pad .pad-extra button { line-height: 1.1; }
    /* The board's hint gives way, too long for the width of half a phone. */
    .scoreboard.full.with-pad .pad.on-board {
      grid-template-rows: auto minmax(120px, 1fr) auto; grid-template-areas: "label view" "board board" "extra extra";
    }
    .scoreboard.full.with-pad .pad.on-board > .pad-hint { display: none; }
  }
  /* A small phone held upright, a phone whose browser keeps its bars, or one on its side:
     the keypad and the new game keep their icons and give their words up, which screen
     readers still say, as does the label of the keys. The header is two rows then, or one
     on a dartboard without Autodarts, whose status only asks for the darts, and the scores
     get the rest. */
  @media (orientation: portrait) and (max-width: 480px) and (max-height: 720px), (orientation: landscape) and (max-height: 440px) {
    .scoreboard.full.with-pad > header.keypad-switch > .heading { flex: 1 1 calc(100% - 60px); max-width: calc(100% - 52px); }
    .scoreboard.full.with-pad :is(.keypad-toggle, .lobby-toggle) { justify-content: center; min-width: 40px; padding: 0; }
    .scoreboard.full.with-pad :is(.keypad-toggle > span, .lobby-toggle > span:last-child, .pad-head > .section-label) {
      position: absolute; width: 1px; height: 1px; min-width: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
    }
    .scoreboard.full.with-pad.manual > header.keypad-switch > .heading { flex-basis: calc(100% - 160px); }
    .scoreboard.full.with-pad.manual .pill {
      position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
    }
  }
  /* A phone on its side has one row where its keys fit below it: with seven keys in a row, or with
     ten, they are that much lower. */
  @media (orientation: landscape) and (min-height: 401px) and (max-height: 440px) { ${ONE_ROW} }
  @media (orientation: landscape) and (min-height: 358px) and (max-height: 400px) { @container (min-width: 637px) { ${ONE_ROW} } }
  @media (orientation: landscape) and (min-height: 316px) and (max-height: 357px) { @container (min-width: 896px) { ${ONE_ROW} } }
  /* Little room above the visit, as on a phone on its side: the visit without its
     label, the facts smaller, and a smaller start of the next game; with even less
     room, the number and the start alone. */
  @container (max-height: 240px) {
    .scoreboard.full .single { gap: 4px; }
    .scoreboard.full .single .label { display: none; }
    .scoreboard.full .single .facts { font-size: 13px; }
    .scoreboard.full .single .big { font-size: clamp(28px, 100cqh - 64px, 320px); }
    .scoreboard.full .main:is(:has(.lobby-cta), :has(.plan-offer), :has(.plan-buttons)) .single .big { font-size: clamp(28px, 100cqh - 112px, 320px); }
    .scoreboard.full .lobby-cta { min-height: 44px; font-size: 16px; }
  }
  @container (max-height: 150px) {
    .scoreboard.full .single .facts { display: none; }
    .scoreboard.full .main:is(:has(.lobby-cta), :has(.plan-offer), :has(.plan-buttons)) .single .big { font-size: clamp(28px, 100cqh - 56px, 320px); }
  }
  /* A Cricket chalkboard with little room: rows as high as the room allows. */
  @container (max-height: 260px) {
    .scoreboard.full .cricket :is(th, td), .scoreboard.full .cricket.many :is(th, td) { padding-block: 0; line-height: 1.05; }
    .scoreboard.full .cricket td { font-size: clamp(11px, min(4.4cqi, 8cqh), 60px); }
    .scoreboard.full .cricket tbody th { font-size: clamp(11px, min(3cqi, 7cqh), 42px); }
    .scoreboard.full .cricket thead th { font-size: clamp(11px, min(2.6cqi, 6.5cqh), 34px); }
    .scoreboard.full .cricket tr.total td { font-size: clamp(11px, min(4.2cqi, 9cqh), 56px); }
    /* Tactics and Wild Mouse have so many rows that each gets its share of the height; what stands
       below the points gives way. */
    .scoreboard.full .cricket.many :is(thead th, tbody th, td, tr.total td) {
      font-size: clamp(11px, min(4.2cqi, 100cqh / var(--rows) / 1.07), 60px);
    }
    .scoreboard.full .cricket.many tr.total ~ .detail { display: none; }
    /* A portrait no higher than the line of its name, and none in the narrow columns of three
       players and more, whose names need both of their lines. */
    .scoreboard.full .cricket.many .avatar { width: 1em; height: 1em; vertical-align: -.16em; }
    .scoreboard.full .cricket.many thead th:first-child:nth-last-child(n + 4) ~ th .avatar { display: none; }
  }
  /* With no room for all of them, the points stay in sight while a finger scrolls the numbers. */
  @container (max-height: 175px) {
    .scoreboard.full .cricket.many tr.total > * {
      --ad-card-fill: var(--ha-card-background, var(--card-background-color, #1c1c1c));
      position: sticky; bottom: 0; box-shadow: inset 0 2px var(--ad-line, rgba(127,127,127,.25));
      background: var(--ad-own-background, linear-gradient(var(--ad-card-fill), var(--ad-card-fill)), var(--primary-background-color, #111));
    }
  }
  /* The overlay of a stream: no card around it, the scores on plates of their own over the
     picture, in colours that stay readable over any video, whatever the theme, and far from
     a green or a blue key. Sizes follow the height of the picture. */
  ha-card.overlay-card { background: none; border: none; border-radius: 0; box-shadow: none; overflow: visible; }
  .stage {
    --ad-plate: #14171d;
    --ad-plate-edge: #323844;
    --primary-text-color: #ffffff;
    --secondary-text-color: #c5cad3;
    --divider-color: #3a414d;
    --ad-text: #ffffff; --ad-secondary: #c5cad3; --ad-line: #3a414d;
    --ad-muted-text: #c5cad3;
    --ad-accent-text: color-mix(in srgb, var(--ad-accent) 55%, #ffffff);
    --ad-accent-fill: color-mix(in srgb, var(--ad-accent) 70%, #000000);
    --ad-ok-text: ${GOLD};
    --ad-gold-text: ${GOLD};
    --ad-warn-text: #ffd166;
    --ad-error-text: #ff8a80;
    position: relative; container-type: size; aspect-ratio: 16 / 9; overflow: hidden;
    color: var(--ad-text); background: var(--ad-key, transparent);
  }
  @supports not (color: color-mix(in srgb, red, blue)) {
    .stage { --ad-accent-text: #ffffff; --ad-accent-fill: var(--ad-accent); }
  }
  /* In the card editor, what is see-through shows as a checkerboard, as in an image editor. */
  .stage[data-mode="transparent"]:not(.taken) {
    background: repeating-conic-gradient(#9aa0aa 0 25%, #c9ced6 0 50%) 0 0 / 20px 20px;
  }
  /* On the dashboard, the stage is the whole window, above Home Assistant. */
  .stage.taken {
    position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; aspect-ratio: auto;
    margin: 0; padding: 0; border: 0; visibility: visible;
  }
  .stage .overlay {
    position: absolute; display: grid; gap: 1.2cqh; padding: 0; box-sizing: border-box;
    grid-template-columns: minmax(0, 1fr); align-content: end;
    grid-template-areas: "header" "banner" "main" "visit";
  }
  /* Between games the picture belongs to the stream. */
  .stage .overlay.quiet { display: none; }
  .stage .overlay > header { grid-area: header; justify-content: flex-start; }
  .stage .overlay > .outcome { grid-area: banner; }
  .stage .overlay > .main { grid-area: main; gap: 1.2cqh; min-height: 0; justify-content: flex-start; }
  .stage .overlay > .visit { grid-area: visit; }
  .stage .overlay :is(.header-actions, .keypad-toggle, .pad-area, .loupe) { display: none !important; }
  /* The game and its format in one line. */
  .stage .overlay .heading {
    display: block; padding: .7cqh 1.6cqh; border-radius: 1.2cqh; border: .25cqh solid var(--ad-plate-edge);
    background: var(--ad-plate);
  }
  .stage .overlay .heading:has(.title:empty):has(.meta:empty) { display: none; }
  .stage .overlay .title { display: inline; font-size: 2.8cqh; font-weight: 800; }
  .stage .overlay .meta { display: inline; font-size: 2.2cqh; color: var(--ad-muted-text); }
  .stage .overlay .title:not(:empty) + .meta:not(:empty)::before { content: " · "; content: " · " / ""; }
  .stage .overlay .banner {
    flex: 0 1 auto; padding: .8cqh 2.4cqh; border-radius: 1.2cqh; font-size: 3.6cqh;
    color: #14171d; background: ${GOLD};
  }
  .stage .overlay .banner.rethrow { color: #14171d; background: #ffb74d; }
  .stage .overlay .players { gap: 1.2cqh; }
  .stage .overlay .player {
    gap: .5cqh; padding: 1.2cqh 1.6cqh; border-radius: 1.6cqh; border: .3cqh solid var(--ad-plate-edge);
    background: var(--ad-plate);
  }
  .stage .overlay .player.active {
    border-color: var(--ad-accent); background: color-mix(in srgb, var(--ad-accent) 16%, var(--ad-plate));
  }
  .stage .overlay .player.winner { border-color: ${GOLD}; background: color-mix(in srgb, ${GOLD} 16%, var(--ad-plate)); }
  .stage .overlay .player .name { font-size: 3.2cqh; }
  .stage .overlay .big { font-size: 12cqh; }
  .stage .overlay .route { font-size: 2.8cqh; }
  .stage .overlay .details, .stage .overlay .members { font-size: 2.2cqh; }
  .stage .overlay :is(.n5, .n6, .n7, .n8) > .player .name { font-size: 2.4cqh; }
  .stage .overlay :is(.n5, .n6, .n7, .n8) .big { font-size: 7cqh; }
  .stage .overlay .single .big { font-size: 12cqh; }
  .stage .overlay .single .big.long { font-size: 7cqh; }
  .stage .overlay .single .label { font-size: 2.2cqh; }
  .stage .overlay .facts-box { font-size: 2.4cqh; }
  /* Tables, a training game and the screens of a tournament lie on a plate as a whole. */
  .stage .overlay .main > :not(.players) {
    box-sizing: border-box; padding: 1cqh 1.6cqh; border-radius: 1.6cqh; border: .3cqh solid var(--ad-plate-edge);
    background: var(--ad-plate);
  }
  .stage .overlay .main > table { border-collapse: separate; border-spacing: 0; }
  .stage .overlay :is(.dart, .sum) {
    padding: .8cqh 1.2cqh; border-radius: 1.2cqh; border: .25cqh solid var(--ad-plate-edge); background: var(--ad-plate);
  }
  .stage .overlay > .visit { gap: 1cqh; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, .8fr); }
  .stage .overlay .sum {
    color: #ffffff; border-color: var(--ad-accent); background: color-mix(in srgb, var(--ad-accent) 35%, var(--ad-plate));
  }
  .stage .overlay .dart.bot { background: color-mix(in srgb, var(--ad-accent) 14%, var(--ad-plate)); }
  .stage .overlay .dart .segment { font-size: 3.6cqh; }
  .stage .overlay .dart .points { font-size: 2cqh; }
  .stage .overlay .dart .points .words { display: none; }
  .stage .overlay .dart .points .sign { display: inline; }
  .stage .overlay .sum .muted { font-size: 1.8cqh; }
  .stage .overlay .sum .value { font-size: 4cqh; }
  /* A chalkboard or a scorecard beside the stream, in smaller type than on the screen at the board. */
  .stage:not([data-layout="full"]) .overlay :is(.cricket, .scorecard) :is(th, td) {
    padding: .2cqh .8cqh; font-size: 2.4cqh; line-height: 1.1;
  }
  .stage:not([data-layout="full"]) .overlay .cricket tr.total td { font-size: 3cqh; }
  .stage:not([data-layout="full"]) .overlay .cricket tr.detail > * { font-size: 1.8cqh; }
  /* A glow mixes with the key colour, which a chroma key leaves as a fringe; the confetti stays. */
  .stage[data-mode="chroma"] .moment .glow { display: none; }
  /* Lower third: the players side by side along the bottom, the visit beside them. */
  .stage[data-layout="lower_third"] .overlay {
    left: 4cqw; right: 4cqw; bottom: 5cqh; max-height: 50cqh; align-items: end;
    grid-template-columns: minmax(0, max-content) auto; justify-content: start;
    grid-template-areas: "header header" "banner banner" "main visit";
  }
  .stage[data-layout="lower_third"] .overlay .players {
    grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 30cqw); justify-content: start;
  }
  .stage[data-layout="lower_third"] .overlay .main > .cricket { width: 56cqw; }
  .stage[data-layout="lower_third"] .overlay > .visit { width: 14cqw; grid-template-columns: minmax(0, 1fr); gap: .8cqh; }
  .stage[data-layout="lower_third"] .overlay > .visit > :is(.dart, .sum) {
    flex-direction: row; justify-content: space-between; gap: 1cqh;
  }
  .stage[data-layout="lower_third"] .overlay .sum .value { justify-content: flex-end; }
  /* Corner: a box in the top-left corner, a line for each player with the score at its end. */
  .stage[data-layout="corner"] .overlay { top: 4cqh; left: 3cqw; width: 32cqw; align-content: start; }
  .stage[data-layout="corner"] .overlay .players { grid-template-columns: minmax(0, 1fr); gap: .8cqh; }
  .stage[data-layout="corner"] .overlay .player {
    display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 1.6cqh; row-gap: .2cqh;
    grid-template-areas: "name big" "details big" "route route" "members members"; padding: .9cqh 1.6cqh;
  }
  .stage[data-layout="corner"] .overlay .player .name {
    grid-area: name; justify-self: start; text-align: left; font-size: 2.6cqh;
  }
  .stage[data-layout="corner"] .overlay .player .big { grid-area: big; font-size: 7cqh; }
  .stage[data-layout="corner"] .overlay .player .route { grid-area: route; font-size: 2.2cqh; }
  .stage[data-layout="corner"] .overlay .player .route .route-line { justify-content: flex-start; }
  .stage[data-layout="corner"] .overlay .player .details { grid-area: details; text-align: left; font-size: 1.8cqh; }
  .stage[data-layout="corner"] .overlay .player .members { grid-area: members; text-align: left; font-size: 1.8cqh; }
  .stage[data-layout="corner"] .overlay .dart .segment { font-size: 2.8cqh; }
  .stage[data-layout="corner"] .overlay .dart .points { font-size: 1.6cqh; }
  .stage[data-layout="corner"] .overlay .sum .value { font-size: 3.2cqh; }
  /* Full: the scoreboard over the whole picture, for a scene of its own. */
  .stage[data-layout="full"] .overlay {
    inset: 5cqh 4cqw; align-content: stretch; grid-template-rows: auto auto minmax(0, 1fr) auto;
  }
  .stage[data-layout="full"] .overlay > .main { justify-content: center; }
  .stage[data-layout="full"] .overlay .title { font-size: 3.6cqh; }
  .stage[data-layout="full"] .overlay .meta { font-size: 2.8cqh; }
  .stage[data-layout="full"] .overlay .outcome { justify-content: center; }
  .stage[data-layout="full"] .overlay .banner { font-size: 4.6cqh; }
  .stage[data-layout="full"] .overlay .player .name { font-size: 4.4cqh; }
  .stage[data-layout="full"] .overlay :is(.n1, .single) .big { font-size: 30cqh; }
  .stage[data-layout="full"] .overlay .n2 .big { font-size: 22cqh; }
  .stage[data-layout="full"] .overlay .n3 .big { font-size: 17cqh; }
  .stage[data-layout="full"] .overlay .n4 .big { font-size: 13cqh; }
  .stage[data-layout="full"] .overlay :is(.n5, .n6, .n7, .n8) .big { font-size: 9cqh; }
  .stage[data-layout="full"] .overlay .route { font-size: 3.8cqh; }
  .stage[data-layout="full"] .overlay :is(.details, .members) { font-size: 2.8cqh; }
  .stage[data-layout="full"] .overlay .dart .segment { font-size: 5cqh; }
  .stage[data-layout="full"] .overlay .dart .points { font-size: 2.6cqh; }
  .stage[data-layout="full"] .overlay .sum .muted { font-size: 2.2cqh; }
  .stage[data-layout="full"] .overlay .sum .value { font-size: 5.4cqh; }
`;

// So long a big moment waits at most for the picture of the score, in milliseconds.
const SCORE_FIRST = 250;
// So long after a scoreboard has come, a card with tabs shows which of them it opens, in milliseconds.
const TABS_SHOW = 1000;

// The class of the card, on the base with the pad.
// What a dart is worth in its tile: in words, and as a sign, such as those of a chalkboard. It is
// a picture, which the styles draw: as a text, it would be one that the name of the button lacks.
const signHtml = (worth, words) =>
  `<span class="words">${words}</span><span class="sign" role="img" aria-label="${words}" data-sign="${worthSign(worth)}"></span>`;

// What a visit is worth in the tile beside the darts: the number large and what it counts small,
// both as large as the tile has room for them.
function worthHtml(worth, t) {
  const [before, number, after] = worthParts(worth, t);
  const unit = (words) => (words ? `<span class="unit">${escapeHtml(words)}</span>` : "");
  const letters = [before, after].reduce((sum, words) => sum + (words ? words.length + 1 : 0), 0);
  // A number of points is a number and no more; what has words, or is one, such as Killer, is fitted.
  if (!letters && number.length < 4) return `<span class="value">${escapeHtml(number)}</span>`;
  const words = `${letters ? " counted" : ""}${letters > 8 ? " long" : ""}`;
  return (
    `<span class="value fitted"><span class="worth${words}" style="--digits:${number.length};--letters:${letters}">` +
    `${[unit(before && `${before} `), escapeHtml(number), unit(after && ` ${after}`)].join("")}</span></span>`
  );
}

export function scoreboardCard(PadCard) {
  return class AutodartsScoreboardCard extends PadCard {
    static keys = SCOREBOARD_KEYS;

    static defaults = SCOREBOARD_DEFAULTS;

    static form = "scoreboard";

    static avatars = true;

    // The looks come in a file of their own, for which the editor waits a moment.
    static async getConfigForm() {
      const form = super.getConfigForm();
      const looks = await looksSoon();
      looks?.addFields({ form, schema: form.schema, at: 3, t: pageText, lang: language(pageHass) });
      return form;
    }

    getCardSize() {
      return 8;
    }

    getGridOptions() {
      return { columns: "full", min_columns: 6 };
    }

    _css() {
      return SCOREBOARD_CSS;
    }

    // What plays at the big moments besides the glow and the confetti, see showtime.js.
    _showtime = new Showtime(this);

    // What it says of the game, and whether it may, see card-caller.js.
    _caller = new CardCaller(this);

    // What happened while the score of it isn't drawn yet, see _thenCelebrate().
    _waiting = [];
    // The page "Sound & show" while it is open, and the look that somebody tries from there.
    _sheet = null;
    _tries = null;

    setConfig(config) {
      this._dashboard = config;
      this._layers = null;
      super.setConfig(showConfig(overlayConfig(config)));
    }

    // Lays what people chose on the page "Sound & show" over the settings, see moods.js. The
    // editor shows what it changes itself. While Home Assistant starts, the last choices hold on.
    _layer(deviceId) {
      const told = this._state("practice")?.attributes.household;
      if (told && JSON.stringify(told) !== JSON.stringify(this._household)) this._household = told;
      this._here ??= screenChoices(deviceId);
      const layers = this.preview ? [] : [this._household, this._here];
      if (this._tries) layers[1] = { ...this._here, ...this._tries.layer };
      if (this._layers?.length === layers.length && layers.every((layer, index) => layer === this._layers[index])) return;
      // Building the card anew takes away what somebody has a hand on.
      if (this._built && this._hand.waits(this._again)) return;
      this._layers = layers;
      const chosen = showConfig(overlayConfig(layered(this._dashboard, ...layers)));
      const config = { ...this.constructor.defaults, ...chosen };
      // The volume holds from the next call on, and everything else for a card that is built anew.
      const [now, before] = [config, this._config].map((one) => JSON.stringify({ ...one, caller_volume: 0 }));
      this._config = config;
      if (now === before) return;
      this._relaid = this._built;
      this._built = false;
    }

    _render() {
      const { _el: before } = this;
      super._render();
      // The page "Sound & show" lies in the card, which has just been built anew.
      if (this._sheet && this._el !== before) this._sheet.stand();
      else this._sheet?.follow();
      if (!this._relaid) return;
      this._relaid = false;
      // Another voice is asked for, and what nobody wants to hear any more ends.
      this._caller.changed();
    }

    // The page "Sound & show" lies over the card: a hand on it presses nothing of the game.
    _held() {
      return !this._sheet && super._held();
    }

    // Somebody tries a look for some seconds, with the game that is on or with an example of one;
    // null ends it.
    _try(tries) {
      this._tries = tries;
      this._built = false;
      this._render();
    }

    // What the board says, also while the example of a game shows.
    _real(name) {
      return super._state(name);
    }

    _state(name) {
      const { states } = this._tries ?? {};
      return states && name in states ? states[name] : this._real(name);
    }

    // Somebody chose something for this screen, on this card or on another one of the board.
    _choices = ({ detail }) => {
      if (detail !== this._deviceId) return;
      this._here = undefined;
      this._render();
    };

    // Whoever starts or ends the edit mode of the dashboard is at the screen: the idle time
    // starts again.
    set preview(value) {
      this._activity = Date.now();
      super.preview = value;
    }

    get preview() {
      return super.preview;
    }

    // Home Assistant tells a card how its view lays it out. Alone in its view, no gap of other
    // cards is around it, so its full height leaves none: below a dark look on a wall, a pale
    // strip would stay.
    set layout(value) {
      this._layout = value;
      this.toggleAttribute("alone", value === "panel");
    }

    get layout() {
      return this._layout;
    }

    // Back on the screen counts as a look at it: the idle time starts again.
    connectedCallback() {
      cardComes(this);
      this._followTheme();
      this._caller.come();
      window.addEventListener("homedarts-choices", this._choices);
      if (!this._el) return;
      // What somebody chose while the card was away.
      this._here = undefined;
      this._render();
      this._showAsBefore();
      document.addEventListener("visibilitychange", this._seenAgain);
      this._activity = Date.now();
      this._rejoin();
      this._update();
      // Home Assistant hands a view it shows again its new states within its own update.
      // When none have come a moment later (a new leave or return cancels the wait),
      // nothing changed while the card was away: the caller still knows the game and
      // calls the very next dart again.
      clearTimeout(this._rejoinTimer);
      if (this._away) this._rejoinTimer = setTimeout(() => (this._away = null));
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      scoreboardLeaves(this);
      document.removeEventListener("visibilitychange", this._seenAgain);
      this._caller.leave();
      this._sheet?.end();
      window.removeEventListener("homedarts-choices", this._choices);
      this._leave();
      this._look?.off();
      // What it celebrated is over. Home Assistant attaches the card anew when a tablet is
      // turned, and the confetti would fall again.
      if (this._el) this._setHtml(this._el.celebrate, "");
      this._stopWaiting();
      this._waiting = [];
      this._showtime.leave();
      clearTimeout(this._lobbyTimer);
      clearTimeout(this._answerTimer);
      clearTimeout(this._idleTimer);
      clearTimeout(this._seenTimer);
      clearTimeout(this._tournamentTimer);
      clearTimeout(this._waitsTimer);
      clearInterval(this._tournamentTick);
      this._tournamentTick = null;
      this._idleOff();
      this._stage();
      // The browser leaves full screen with a card that leaves the page, and tells the page.
      if (this._filled) this._fill(false);
      else if (this._fullscreen) this._fullscreenChanged();
    }

    // Each scoreboard listens for itself: with a listener that all of them share, the first one that
    // leaves the page would take it away from those that stay.
    _seenAgain = () => wakeCaller();

    // After the page was loaded again, or Home Assistant built the dashboard anew, the scoreboard
    // shows as before: in idle mode at once, and over the whole page. The browser gives the whole
    // screen only for a tap, which any one on the scoreboard is, see _touch().
    _showAsBefore() {
      const { full, idle } = shownBefore(this);
      this._rests = idle === true;
      if (!full || typeof this.showPopover !== "function") return;
      this._fill(true);
      this._wantsScreen = fullscreenOfBrowser();
      // A card with tabs may put it on the page first and then show another tab.
      this._seenTimer = setTimeout(() => {
        if (this._filled && !isSeen(this)) this._fill(false);
      }, TABS_SHOW);
    }

    // Full screen shows the scoreboard alone on the screen, without the bars of the
    // browser and the header and sidebar of Home Assistant. The button, Escape, which the
    // browser handles, or a double tap on the scoreboard leaves it.
    _toggleFullscreen() {
      if (this.preview) return;
      if (this._filled || !fullscreenOfBrowser()) {
        this._fill(!this._filled);
        return;
      }
      // The browser may say no, for example to a page in a frame: the card stays as it is.
      const asked = this._fullscreen ? document.exitFullscreen() : this.requestFullscreen();
      asked.catch(() => {});
    }

    // Where the browser offers no full screen, the card lies above everything else on the page.
    _fill(on) {
      this._filled = on;
      this._wantsScreen = false;
      if (on) {
        this.popover = "manual";
        this.showPopover();
        window.addEventListener("keydown", this._fillKey);
      } else {
        window.removeEventListener("keydown", this._fillKey);
        // A card that left the page has its popover closed already.
        if (this.isConnected) this.hidePopover();
        this.removeAttribute("popover");
      }
      this.toggleAttribute("data-filled", on);
      this._fullscreenChanged();
    }

    // Escape leaves it, as it leaves the full screen of a browser.
    _fillKey = (event) => {
      if (event.key === "Escape") this._fill(false);
    };

    // The browser tells the card when it enters and leaves full screen, also when Escape or
    // a gesture of the system left it.
    _fullscreenChanged = () => {
      this._fullscreen = this._filled === true || (this.isConnected && this.getRootNode().fullscreenElement === this);
      this._showFullscreen();
      this._keepAwake();
      keepShown(this);
    };

    // In full screen the scoreboard fills the screen, as at full height, without the room
    // that Home Assistant's header takes.
    _showFullscreen() {
      const el = this._el;
      const on = Boolean(this._fullscreen);
      const full = on || Boolean(this._config.full_height);
      el.board.classList.toggle("fullscreen", on);
      el.board.classList.toggle("full", full);
      // At full height the scores have a region of their own, which the keyboard reaches.
      if (full) {
        el.main.tabIndex = 0;
        el.main.setAttribute("role", "region");
        el.main.setAttribute("aria-label", this._t("view_scoreboard"));
      } else {
        for (const name of ["tabindex", "role", "aria-label"]) el.main.removeAttribute(name);
      }
      el.fullscreen.setAttribute("aria-pressed", String(on));
      el.fullscreen.firstElementChild.setAttribute("icon", on ? "mdi:fullscreen-exit" : "mdi:fullscreen");
      if (!on) {
        clearTimeout(this._awakeTimer);
        el.awake.hidden = true;
      }
    }

    // Two taps in quick succession leave full screen, unless one of them was on a control.
    _doubleTap(event) {
      const now = Date.now();
      const double = now - (this._lastTap ?? -Infinity) <= DOUBLE_TAP;
      // A control of a page of a skin is in a shadow root of its own.
      const path = event.composedPath();
      const control = path.slice(0, path.indexOf(this.shadowRoot)).some((part) => part.matches?.(FULLSCREEN_CONTROLS));
      const counts = Boolean(this._fullscreen) && !control;
      this._lastTap = counts && !double ? now : null;
      if (counts && double) this._toggleFullscreen();
    }

    // While the scoreboard fills the screen, the screen stays on where the browser lets a
    // page hold it on: over HTTPS, as with Home Assistant Cloud, and in the Companion app.
    // The browser lets go of it while the page is hidden, so it is held again when the
    // page shows.
    _keepAwake = () => {
      const wanted = Boolean(this._fullscreen && this._config.keep_awake);
      if (wanted) document.addEventListener("visibilitychange", this._keepAwake);
      else document.removeEventListener("visibilitychange", this._keepAwake);
      if (!wanted || document.visibilityState === "hidden") {
        this._letSleep();
        return;
      }
      // Held, or asked for: a lock that the browser let go of is asked for again.
      if (this._awake && !this._awake.lock?.released) return;
      const wakeLock = window.navigator.wakeLock;
      if (typeof wakeLock?.request !== "function") {
        this._awakeHint();
        return;
      }
      const hold = { lock: null };
      this._awake = hold;
      wakeLock.request("screen").then(
        (lock) => {
          // Left full screen while the browser answered.
          if (this._awake !== hold) {
            lock.release();
            return;
          }
          hold.lock = lock;
        },
        () => {
          if (this._awake === hold) this._awake = null;
          this._awakeHint();
        }
      );
    };

    // A lock still asked for is let go of as soon as the browser gives it.
    _letSleep() {
      this._awake?.lock?.release();
      this._awake = null;
    }

    // Once, the first time the browser can't keep the screen on: how to keep it on anyway.
    _awakeHint() {
      if (this._hintedAwake || !this._fullscreen) return;
      this._hintedAwake = true;
      this._el.awake.hidden = false;
      this._awakeTimer = setTimeout(() => (this._el.awake.hidden = true), AWAKE_HINT);
    }

    // On the dashboard, the overlay of a stream takes the whole window, above Home
    // Assistant, which it hides, so that a browser source of OBS shows the overlay alone.
    // The card editor and the dashboard's edit mode show it inside the card, as does a
    // browser without popovers, which put an element above everything else.
    _stage() {
      const stage = this._el?.stage;
      const take = Boolean(stage) && this.isConnected && !this.preview && typeof stage.showPopover === "function";
      holdPage(this, take);
      if (take) window.addEventListener("keydown", this._leaveKey);
      else window.removeEventListener("keydown", this._leaveKey);
      if (!stage || take === this._taken) return;
      this._taken = take;
      stage.classList.toggle("taken", take);
      if (take) {
        stage.popover = "manual";
        stage.showPopover();
      } else {
        // A card that left the page has its popover closed already.
        if (stage.isConnected) stage.hidePopover();
        stage.removeAttribute("popover");
      }
    }

    // Escape leaves the overlay, as a double click on it does.
    _leaveKey = (event) => {
      if (event.key === "Escape") leaveOverlay();
    };

    // A connection to Home Assistant that drops is time away from the board, too.
    set hass(hass) {
      if (hass.connected === false) this._leave();
      super.hass = hass;
      this._rejoin();
    }

    // Away from the page, or from Home Assistant while the connection is down, the caller
    // hears nothing: what changed meanwhile is history, not news. It keeps the states it
    // saw last, to know the first new ones after its return.
    _leave() {
      clearTimeout(this._rejoinTimer);
      this._caller.quiet();
      this._away ??= { states: this._hass?.states };
    }

    // Back on the page with new states, the caller follows the game from them: it calls
    // and celebrates only what changes after its return, never a visit or a match that
    // ended while it was away.
    _rejoin() {
      const hass = this._hass;
      if (!this._away || !this.isConnected || hass.connected === false || hass.states === this._away.states) return;
      this._away = null;
      clearTimeout(this._rejoinTimer);
      this._callerState = callerState(
        this._state("visit"),
        gameView((name) => this._state(name)),
        null,
        this._state("practice")
      );
      this._tournamentCall = tournamentCallState(tournamentView(this._state("tournament")));
      this._look?.away();
    }

    // The player name fields, in the order of their seats.
    _nameIds() {
      return bySeat(this._hass, this._index?.["text.practice_player"]);
    }

    // The start scores of the players, by seat as the names.
    _startIds() {
      return bySeat(this._hass, this._index?.["number.practice_start"]);
    }

    _outIds() {
      return bySeat(this._hass, this._index?.["select.practice_player_out_mode"]);
    }

    _watched() {
      return [...super._watched(), ...this._nameIds(), ...this._startIds(), ...this._outIds()];
    }

    _build() {
      this._look?.off();
      this._look = null;
      const c = this._config;
      const t = (key) => escapeHtml(this._t(key));
      // An icon alone: the pressed state tells whether the scoreboard fills the screen.
      const fullscreen =
        `<button type="button" class="fullscreen-toggle" aria-pressed="false" aria-label="${t("fullscreen")}"` +
        ` title="${t("fullscreen_hint")}"${c.fullscreen_button && fullscreenOffered() ? "" : " hidden"}>` +
        `<ha-icon icon="mdi:fullscreen" aria-hidden="true"></ha-icon></button>`;
      const awake = documentation(["scoreboard.html#full-screen", "de/scoreboard.html#vollbild"]);
      // The overlay of a stream lies on a picture of its own, the stage.
      const overlay = overlayOf(c);
      this._overlay = overlay;
      const stage = overlay ? `<div class="stage" data-mode="${overlay.mode}" data-layout="${overlay.layout}">` : "";
      this.shadowRoot.innerHTML = `
        <style>${styles(SCOREBOARD_CSS)}</style>
        <ha-card${overlay ? ` class="overlay-card"` : ""}>
          <div class="root">
            ${stage}<div class="scoreboard${overlay ? " overlay" : ""}${c.show_only ? " only" : ""}">
              <header>
                <div class="heading">
                  <div class="title"></div>
                  <div class="muted meta"></div>
                  ${this._caller.tip.html()}
                </div>
                ${this._keypadToggleHtml()}
                <div class="header-actions">
                  <button type="button" class="lobby-toggle" hidden><span aria-hidden="true">＋</span><span>${t(
                    "lobby_open"
                  )}</span></button>
                  ${this._caller.button()}
                  ${soundButton(this)}
                  ${c.show_status ? `<div class="pill" role="status"></div>` : ""}
                  ${fullscreen}
                </div>
                <p class="awake-hint" role="status" hidden>${t("awake_hint")}
                  <a href="${awake}" target="_blank" rel="noreferrer">${t("awake_hint_link")}</a></p>
                ${this._caller.voiceHint()}
                <p class="look-hint" role="status" hidden></p>
              </header>
              <div class="waits" role="status" hidden></div>
              <div class="outcome" hidden>
                <div class="banner appear" role="status" hidden></div>
                <div class="again" hidden></div>
              </div>
              <button type="button" class="takeout-done" hidden>${t("takeout_done")}</button>
              ${c.show_visit && c.visit_on_top ? `<div class="visit"></div>` : ""}
              <div class="main"></div>
              ${c.show_visit && !c.visit_on_top ? `<div class="visit"></div>` : ""}
              <div class="pad-area appear" hidden></div>
              <div class="loupe" hidden aria-hidden="true"></div>
              <div class="best" role="status" hidden></div>
              <div class="celebrate" aria-hidden="true"></div>
              ${this._caller.soundHint()}
              <div class="visually-hidden said" role="status"></div>
            </div>${overlay ? "</div>" : ""}
          </div>
        </ha-card>
      `;
      const root = this.shadowRoot;
      this._el = {
        stage: root.querySelector(".stage"),
        board: root.querySelector(".scoreboard"),
        title: root.querySelector(".title"),
        meta: root.querySelector(".meta"),
        pill: root.querySelector(".pill"),
        waits: root.querySelector(".waits"),
        outcome: root.querySelector(".outcome"),
        banner: root.querySelector(".banner"),
        again: root.querySelector(".again"),
        takeout: root.querySelector(".takeout-done"),
        main: root.querySelector(".main"),
        visit: root.querySelector(".visit"),
        lobby: root.querySelector(".lobby-toggle"),
        fullscreen: root.querySelector(".fullscreen-toggle"),
        keypadToggle: root.querySelector(".keypad-toggle"),
        awake: root.querySelector(".awake-hint"),
        look: root.querySelector(".look-hint"),
        sound: root.querySelector(".sound-open"),
        pad: root.querySelector(".pad-area"),
        loupe: root.querySelector(".loupe"),
        best: root.querySelector(".best"),
        celebrate: root.querySelector(".celebrate"),
        // A live region outside the markup that is replaced, so what it says is heard.
        said: root.querySelector(".said"),
      };
      this._showtime.built();
      this._caller.built(root);
      this._hints = "";
      this._taken = false;
      this._el.stage?.addEventListener("dblclick", () => this._taken && leaveOverlay());
      this._initPad(this._el.visit, this._el.board);
      this._callerState = null;
      this._followed = null;
      this._el.takeout.addEventListener("click", () => this._nextTurn());
      this._el.lobby.addEventListener("click", () => this._lobbyAction("open"));
      this._el.fullscreen.addEventListener("click", () => this._toggleFullscreen());
      this._el.keypadToggle.addEventListener("click", () => this._toggleKeypad());
      this._el.sound?.addEventListener("click", () => openSound(this));
      this._el.board.addEventListener("click", (event) => this._doubleTap(event));
      this.addEventListener("fullscreenchange", this._fullscreenChanged);
      this._showFullscreen();
      this._el.again.addEventListener("click", (event) => {
        if (event.target.closest("[data-lobby]")) this._lobbyAction("again");
      });
      this._el.main.addEventListener("click", (event) => {
        const target = event.target.closest("[data-lobby]");
        if (target && !target.disabled) this._lobbyAction(target.dataset.lobby, target.dataset.value);
        const tournament = event.target.closest("[data-tournament]");
        if (tournament && !this.preview) this._tournamentAction(tournament.dataset.tournament);
        const plan = event.target.closest("[data-plan]");
        if (plan?.dataset.plan === "close") {
          if (!this.preview) closePlan(this._deviceId, plan.dataset.value);
          this._openLobbyLater();
          this._update();
        } else if (plan) this._planAction(plan.dataset.plan, plan.dataset.value, plan.dataset.player);
      });
      this._el.main.addEventListener("input", (event) => {
        if (!this._lobby || !event.target.classList.contains("lobby-name")) return;
        this._lobby.draft = event.target.value;
        this._findPlayers();
      });
      this._el.main.addEventListener("keydown", (event) => {
        const late = event.target.classList.contains("lobby-late");
        if (event.key !== "Enter" || !(late || event.target.classList.contains("lobby-name"))) return;
        event.preventDefault();
        this._lobbyAction(late ? "join-name" : "add-name");
      });
      this._el.waits.addEventListener("click", (event) => {
        const waits = event.target.closest("[data-waits]");
        if (waits) this._goOn(waits.dataset.waits);
      });
      // Every tap and key at the screen ends idle mode and starts the idle time again.
      for (const kind of ["click", "keydown"]) this._el.board.addEventListener(kind, () => this._touch());
      // While Home Assistant starts, the card may be on the page before its board is there.
      if (this.isConnected && !this._place) this._showAsBefore();
    }

    // A big moment shows at once, with or without the caller; a new one starts afresh. A film
    // of the user comes in its place.
    _celebrate(previous, current) {
      if (momentsOf(this._config) === "off") return;
      const kind = ruleOf(this._config, "big") === "off" ? null : celebrationOf(previous, current);
      const glow = () => {
        if (!kind || this.preview) return;
        this._moments = (this._moments ?? 0) + 1;
        this._setHtml(this._el.celebrate, celebrationHtml(kind, this._moments));
      };
      if (!this._showtime.follow(previous, current, glow)) glow();
    }

    // The words of a best that the board has just got, for the show.
    _newBest(bests) {
      return newBestHtml(bests, this._ui());
    }

    _announce(visit, view, tournament) {
      // An example of a game is no news.
      if (this._away || this._tries?.states) return;
      const current = callerState(visit, view, this._callerState, this._state("practice"));
      const previous = this._callerState;
      this._callerState = current;
      this._news = [previous, current];
      const followed = tournamentCallState(tournament);
      const before = this._tournamentCall;
      this._tournamentCall = followed;
      this._caller.announce(previous, current, tournamentCalls(before, followed, this._config));
    }

    // New game screen -----------------------------------------------------------

    // The games the screen offers: none without the practice game or with the screen off.
    _lobbyGames() {
      if (this._config.lobby === false) return [];
      return lobbyGames(this._state("game")?.attributes?.options, this._config.lobby_games);
    }

    // The game that ended once more, or null while one runs and where the card offers none.
    _rematch() {
      const games = this._lobbyGames().flatMap((group) => group.games);
      return rematchChoice(this._board(), games, this._botPlayed());
    }

    // Whether the bot had a seat in the last game, or would have one now that nobody has played yet.
    _botPlayed() {
      const scores = this._state("practice")?.attributes?.scores;
      return !Array.isArray(scores) || !scores.length || scores.some((score) => score?.bot);
    }

    // The game, the players and the rules as the board has them now.
    _board() {
      const on = (name) => this._state(name)?.state === "on";
      return {
        game: this._state("game")?.state,
        players: this._number("players"),
        names: this._nameIds().map((id) => {
          const state = this._hass.states[id];
          return usable(state) ? String(state.state) : "";
        }),
        legs: this._number("legs"),
        sets: this._number("sets"),
        in_mode: this._state("inMode")?.state,
        out_mode: this._state("outMode")?.state,
        bull_mode: this._state("bullMode")?.state,
        max_rounds: this._number("maxRounds"),
        max_players: this._number("maxPlayers"),
        double_out: !this._state("doubleOut") || on("doubleOut"),
        double_in: on("doubleIn"),
        bull_off: on("bullOff"),
        bull_off_distance: on("bullOffDistance"),
        teams: on("teams"),
        three_in_a_bed: !this._state("threeInABed") || on("threeInABed"),
        holes: this._number("golfHoles"),
        rounds: this._number("countUpRounds"),
        target_score: this._number("gotchaTarget"),
        order: this._state("worldOrder")?.state,
        halve_on_miss: !this._state("bermudaHalves") || on("bermudaHalves"),
        last_round: on("lastRound"),
        starts: this._startIds().map((id) => {
          const start = Number(this._hass.states[id]?.state);
          return Number.isInteger(start) ? start : 0;
        }),
        outs: this._outIds().map((id) => this._hass.states[id]?.state),
        format: this._state("tournamentFormat")?.state,
        third_place: on("tournamentThird"),
        random_draw: on("tournamentDraw"),
        groups: this._number("tournamentGroups"),
        advance: this._number("tournamentAdvance"),
        best_of: this._number("tournamentBestOf"),
        win_points: this._number("tournamentWinPoints"),
        draw_points: this._number("tournamentDrawPoints"),
        loss_points: this._number("tournamentLossPoints"),
        bot: this._number("botLevel"),
        bot_kind: this._state("botKind")?.state,
        bot_mood: this._state("botMood")?.state,
        bot_name: this._state("practice")?.attributes?.bot?.name,
      };
    }

    // The rules that the board has besides those of every game.
    _boardRules() {
      const ids = this._ids;
      const party = {
        ...{ holes: ids.golfHoles, rounds: ids.countUpRounds, target_score: ids.gotchaTarget },
        ...{ order: ids.worldOrder, halve_on_miss: ids.bermudaHalves, last_round: ids.lastRound },
      };
      return {
        distance: Boolean(ids.bullOffDistance),
        bed: Boolean(ids.threeInABed),
        party: Object.keys(party).filter((key) => party[key]),
      };
    }

    // The tournament games the screen offers, of the games it offers at all.
    _tournamentGames() {
      const offered = new Set(this._lobbyGames().flatMap((group) => group.games));
      const games = this._state("tournamentGame")?.attributes?.options;
      return lobbyGames((Array.isArray(games) ? games : []).filter((game) => offered.has(String(game))));
    }

    // A game by the name players know; newer games by the name Home Assistant gives them.
    _gameName(game) {
      const select = this._state("game");
      return gameName(
        (key) => this._t(key),
        /^\d+$/.test(game) ? Number(game) : game,
        (option) => (this._hass.formatEntityState ? this._hass.formatEntityState(select, option) : null)
      );
    }

    // Whom the integration is asked about: a guest brings along what was chosen here, and so does a new name.
    _lineup() {
      const { players, darts = [], tournament } = this._lobby;
      const asked = players.map((name, index) => ({ name: name || null, dart: darts[index]?.brought ?? null }));
      return { asked, playing: tournament ? 0 : seatsFor(this._lobby) };
    }

    // The darts in the new game, as the game will show them: asked again when somebody comes, goes or moves,
    // and when the profiles have changed.
    async _askDarts() {
      const { asked, playing } = this._lineup();
      const [key, profiles] = [JSON.stringify([asked, playing]), this._state("profiles")];
      if (!asked.length || (this._askedDarts?.key === key && this._askedDarts.profiles === profiles)) return;
      const mine = (this._askedDarts = { key, profiles });
      const looks = await askDarts(this, asked, playing).catch(() => null);
      // Another question is on its way, or nobody waits for this answer any more.
      if (!looks || !this._lobby || this._askedDarts !== mine) return;
      const { players, darts = [] } = this._lobby;
      this._lobby.darts = looks.map((look, index) => {
        const { brought, had, at } = darts[index] ?? {};
        // What a guest has on in this seat stays with the guest when the row moves.
        const guest = !players[index] && !brought ? { brought: look.own, had: look.own, at: index } : { brought, had, at };
        return { ...look, ...guest };
      });
      mine.key = JSON.stringify([this._lineup().asked, playing]);
      this._came();
    }

    // The name of the bot in the next match: asked again with other players, as it is never one of theirs, and for
    // another one when the die rolls. One roll at a time.
    async _askBot(another = false) {
      const choice = this._lobby;
      const key = lineupKey(choice);
      if (!choice.bot || (another ? this._rolling : choice.bot_named === key)) return;
      choice.bot_named = key;
      this._rolling = another;
      const name = await askBotName(this, choice.players, another).catch(() => null);
      if (another) this._rolling = false;
      // Another question is on its way, or nobody waits for this answer any more.
      if (this._lobby?.bot_named !== key || (!another && this._rolling)) return;
      const next = this._lobby;
      next.bot_name = name;
      if (another) next.bot_pips = rolled(next.bot_pips);
      this._came();
      if (!another || !name) return;
      this._say(botShown(next, (key) => this._t(key)));
      rollDie(this._el.main);
    }

    // The editor of a dart. The integration keeps the choice of whoever it knows; that of a new name, and of a guest
    // who plays for the first time, waits in the row until the game has started.
    async _dress(index) {
      const look = this._lobby.darts[index];
      const name = this._lobby.players[index];
      const shown = name || `${this._t("score_player")} ${index + 1}`;
      const save = async (own) => {
        const row = this._lobby.darts[index];
        const kept = row.known && (Boolean(name) || row.at === index);
        if (kept) await keepDart(this, name ? { name } : { seat: index + 1 }, own);
        if (!name || !kept) Object.assign(row, { brought: own, had: kept ? own : row.had });
        this._askedDarts = null;
        this._update();
      };
      await openDresser(this, { shown, look, save });
    }

    // What waits in the rows, for the integration once the game has started.
    async _bringDarts({ players, darts = [] }) {
      for (const [index, name] of players.entries()) {
        const { brought, had, at } = darts[index] ?? {};
        const same = at === index && JSON.stringify(brought) === JSON.stringify(had);
        // Whoever sits out has no seat to keep it for.
        if (brought && !same) await keepDart(this, name ? { name } : { seat: index + 1 }, brought).catch(() => null);
      }
    }

    _lobbyAction(action, value) {
      // The screen waits for the answer to its start.
      if (this.preview || this._starting) return;
      if (action === "open") {
        this._openLobby(false);
        if (this._lobby) this._lobbyFocus();
        return;
      }
      if (action === "again") {
        this._startGame(this._rematch());
        this._update();
        return;
      }
      const choice = this._lobby;
      if (!choice) return;
      if (action === "dress") {
        this._dress(Number(value));
        return;
      }
      // A change answers the refusal of the last start.
      this._lobbyError = "";
      if (action === "close") {
        this._lobby = null;
        this._update();
        this._lobbyFocus();
        return;
      }
      if (action === "start") {
        // A new tournament stops the one being played, which needs a second tap.
        if (!choice.tournament || !this._tournamentRunning() || this._confirmed("start")) this._startGame(choice);
      } else if (action === "who") {
        // From the start bar to the players, which a phone has below all the games.
        this._el.main.querySelector(".players-block").scrollIntoView({ block: "center" });
        if (this._keyboard()) this._el.main.querySelector(".lobby-name").focus({ preventScroll: true });
        return;
      } else if (action === "roll") {
        this._askBot(true);
        return;
      } else if (action === "end") {
        // Ending the game needs a second tap; the screen stays for the next game.
        // A tournament ends with its game.
        if (this._confirmed("end")) {
          if (this._tournamentRunning()) this._press(this._ids.tournamentStop);
          this._call("select", "select_option", { entity_id: this._ids.game, option: "off" });
        }
      } else if (action === "leave") {
        if (this._confirmed(`leave:${value}`)) this._withdraw(value);
      } else if (action === "join") {
        if (this._confirmed(`join:${value}`)) this._joinTournament(value);
      } else if (action === "join-name") {
        const name = this._el.main.querySelector(".lobby-late").value.trim();
        if (name) this._joinTournament(name);
      } else if (action === "mode") {
        const next = lobbyChange(choice, action, value);
        const games = (next.tournament ? this._tournamentGames() : this._lobbyGames()).flatMap((group) => group.games);
        this._lobby = games.includes(next.game) ? next : lobbyChange(next, "game", games.includes("501") ? "501" : games[0]);
      } else if (action === "add-name") {
        const field = this._el.main.querySelector(".lobby-name");
        // A name HomeDarts knows keeps its spelling, however it was typed.
        const known = [...this._el.main.querySelectorAll('.suggestion[data-lobby="add"]')].find(
          (chip) => nameKey(chip.dataset.value) === nameKey(cleanName(field.value))
        );
        this._lobby = lobbyChange(choice, "add", known?.dataset.value ?? field.value);
        // An added name leaves the field; one that is there already stays in it, with the reason.
        if (choice.draft && lobbyHas(choice, field.value)) {
          this._lobbyError = fill(this._t("lobby_twice"), { name: field.value.trim() });
        }
        field.value = this._lobby.draft;
      } else {
        this._lobby = lobbyChange(choice, action, value);
        this._say(this._lobbyValue(action, value));
      }
      this._update();
      // The arrows take the place of the handle that opens them, and the focus goes along with the
      // player whom they move. At an end of the list, it is at the arrow that still leads somewhere.
      const by = { handle: 0, up: -1, down: 1 }[action];
      if (by === undefined) return;
      const place = Number(value) + by;
      const last = this._lobby.players.length - 1;
      const arrow = place <= 0 ? "down" : by <= 0 || place >= last ? "up" : "down";
      this._lobbyFocus(`${arrow}:${place}`);
    }

    // A keyboard goes along with the new game screen: into it when it opens, or to the button of
    // this key, and back to the button that opens it when it closes.
    _lobbyFocus(key) {
      if (!this._keyboard()) return;
      const { main, lobby } = this._el;
      const inside = key ? withFocus(main, key) : focusable(main)[0];
      (this._lobby ? inside : (main.querySelector(".lobby-cta") ?? lobby)).focus({ preventScroll: true });
    }

    // Typing a name searches the players HomeDarts knows: the suggestions that do not fit
    // it go. The draft is never part of the markup, so typing does not replace the field
    // and its keyboard stays; after every render the search applies again.
    _findPlayers() {
      for (const chip of this._el.main.querySelectorAll('.suggestion[data-lobby="add"]')) {
        chip.hidden = !lobbyMatches(chip.dataset.value, this._lobby.draft);
      }
    }

    // What a stepper shows after its button, for a screen reader.
    _lobbyValue(action, value) {
      const choice = this._lobby;
      const index = Number(value);
      if (action === "legs" || action === "sets") return `${this._t(`lobby_${action}`)} ${choice[action]}`;
      if (action === "groups" || action === "advance") {
        const { shown, advance } = groupSetup(choice);
        return `${this._t(`tournament_${action}`)} ${action === "groups" ? shown : advance}`;
      }
      if (action === "best_of") return `${this._t("tournament_best_of")} ${choice.best_of || this._t("tournament_best_of_off")}`;
      if (TABLE_POINTS.includes(action)) return `${this._t(`tournament_${action}`)} ${choice[action]}`;
      if (action === "lower" || action === "raise") {
        const name = choice.players[index] || `${this._t("score_player")} ${index + 1}`;
        return `${name} ${playedStarts(choice)[index] || choice.game}`;
      }
      const t = (key) => this._t(key);
      if (LINEUP_DRAWS.includes(action)) return [teamsText(choice, { t }), whoBegins(choice, { t })].filter(Boolean).join(". ");
      return action === "bot" && choice.bot ? botShown(choice, t) : optionSaid(choice, action, t);
    }

    _say(text) {
      if (text) this._el.said.textContent = text;
    }

    // The new game screen of the card, also where a skin has a page for it.
    _openNewGame(auto) {
      this._openLobby(auto, true);
      if (this._lobby && !auto) this._lobbyFocus();
    }

    // Opened by a tap, or by itself a few seconds after a game ended. A skin can have a page of
    // its own for it, which then opens in both cases, unless the card's is `wanted`.
    _openLobby(auto, wanted = false) {
      clearTimeout(this._lobbyTimer);
      const games = this._lobbyGames().flatMap((group) => group.games);
      // Between the matches of a tournament, its table or bracket shows instead.
      if (this.preview || !games.length || this._lobby || (auto && this._tournamentOwned)) return;
      // Nor does it come up by itself below a page of a skin that somebody has open.
      if (auto && this._look?.pages?.open) return;
      // The screen that opens by itself also waits the idle time before idle mode takes over.
      this._activity = Date.now();
      this._idleOff();
      if (!wanted && this._look?.pages?.newGame(auto)) {
        this._scheduleIdle(this._followed.state);
        return;
      }
      this._lobby = { ...lobbyChoice(this._board(), games), auto, ...this._playersKnown() };
      this._lobbyError = "";
      this._update();
    }

    // The screen waits for the answer of the integration: it closes once the game started,
    // and a start that the integration refuses leaves it with its players and says why.
    // Darts count only while the board detects them: a start switches detection on, which
    // the new game screen says beforehand.
    async _startGame(choice) {
      const options = { entry: this._entry(), ...this._boardRules() };
      this._starting = true;
      try {
        if (choice.tournament) await this._startTournament(tournamentStartData(choice, options));
        else await this._action("start_game", startGameData(choice, options));
        await this._bringDarts(choice);
        this._lobby = null;
        if (this._detectionOff()) this._toggleDetection();
      } catch (failure) {
        this._lobbyError = await this._refusal(failure);
        // A rematch that is refused opens the screen with its players, which says why.
        this._lobby ??= { ...choice, auto: false, ...this._playersKnown() };
      } finally {
        this._starting = false;
      }
      // The start button was off until now. Whoever left the card meanwhile stays away.
      const here = Boolean(this.shadowRoot.activeElement);
      this._update();
      if (here) this._lobbyFocus("start:");
    }

    // What a page of a skin gets of the new game screen: the games that the board offers, the
    // people with their averages, and what the screen would begin with.
    _pageGames() {
      const games = this._lobbyGames().flatMap((group) => group.games);
      const choice = lobbyChoice(this._board(), games);
      const own = { board: this._boardRules(), t: (key) => this._t(key) };
      return games.map((id) => pageGame(id, this._gameName(id), choice, own));
    }

    // What the board knows of the players: their averages, and who began the last games.
    _playersKnown() {
      return { averages: lobbyAverages(this._state("profiles")), began: lobbyBegan(this._board(), this._state("lastMatch")) };
    }

    // The players of a page drawn anew, by what the board knows of them.
    _pageLineup(draw, lineup) {
      return pageLineup(draw, lineup, this._playersKnown());
    }

    _pageLast() {
      const games = this._pageGames().map(({ id }) => id);
      return games.length ? pageStart(lastChoice(this._board(), games, this._botPlayed())) : null;
    }

    _pagePeople() {
      const profiles = this._state("profiles");
      const averages = lobbyAverages(profiles);
      return lobbySuggestions(profiles, this._board().names, this._ui().links, []).map((person) => ({
        ...person,
        average: averages.get(nameKey(person.name)) ?? null,
      }));
    }

    // A page starts what the board offers, and ends a game that is being played only where it says so.
    _pageMayStart({ game, replace = false } = {}) {
      const offered = this._pageGames().some(({ id }) => id === String(game));
      return offered && !this._starting && (replace || !this._running);
    }

    // More players than the game has seats see the new game screen instead, which says who would sit out.
    async _startFromPage(start) {
      const games = this._pageGames().map(({ id }) => id);
      const choice = pageMatch(start, this._board(), games);
      this._lobbyError = "";
      if (choice.players.length > seatsFor(choice)) {
        this._lobby = { ...choice, ...this._playersKnown() };
        this._update();
        this._lobbyFocus();
        return false;
      }
      await this._startGame(choice);
      return !this._lobbyError;
    }

    // The integration checks a new lineup before it says that a tournament is being played:
    // only a tournament that would start stops the one being played, after the second tap,
    // and it starts once the stop succeeded.
    async _startTournament(data) {
      try {
        await this._action("start_tournament", data);
      } catch (failure) {
        if (failure?.translation_key !== "tournament_running" || !this._tournamentRunning()) throw failure;
        await this._action("stop_tournament", this._entryData());
        await this._action("start_tournament", data);
      }
    }

    // An action of the integration whose failure the card shows itself, without the toast
    // of Home Assistant.
    _action(service, data) {
      return this._hass.callService("homedarts", service, data, undefined, false);
    }

    // Why the integration refused an action, in the language of the user as Home Assistant's
    // toast says it, or the message of the answer.
    async _refusal(failure) {
      const { translation_domain: domain, translation_key: key, translation_placeholders: values } = failure ?? {};
      let text = "";
      if (domain && key && typeof this._hass.loadBackendTranslation === "function") {
        try {
          const localize = await this._hass.loadBackendTranslation("exceptions", domain);
          text = localize(`component.${domain}.exceptions.${key}.message`, values);
        } catch {
          // The message of the answer says it in English.
        }
      }
      return text || failure?.message || this._t("lobby_start_failed");
    }

    // Detection is stopped on a board that is online.
    _detectionOff() {
      const [status] = this._status();
      return status !== "offline" && !detectionRunning((name) => this._state(name), status);
    }

    // Where the scores scroll, as those of a party above the keypad of a phone, the player
    // at the board comes into sight with the turn, and stays where somebody scrolls then.
    _showTurn(pad) {
      const { main } = this._el;
      const current = main.querySelector('.player[aria-current="true"]');
      const turn = current && `${[...current.parentElement.children].indexOf(current)} ${pad}`;
      if (turn && turn !== this._turn) {
        const [tile, room, row] = [current, main, main.querySelector(".scorecard .active")].map((element) => element?.getBoundingClientRect());
        // Golf and Baseball have a row for each player below: it comes along where there is room for both.
        const bottom = row && row.bottom - tile.top <= room.bottom - room.top ? row.bottom : tile.bottom;
        main.scrollTop += Math.min(tile.top - room.top, 0) || Math.max(bottom - room.bottom, 0);
      }
      this._turn = turn;
    }

    // The pad while a dart is corrected, or the keypad while darts are entered by hand.
    // The undo of the last visit is the tile beside the darts, so the keypad keeps its keys.
    _pad(view, darts) {
      const disabled = botAtBoard(view);
      const base = this._padBase(darts);
      if (this._pick) {
        const confirm = this._confirm === "remove" ? "remove" : null;
        return { dart: this._pick.dart, multiplier: this._pick.multiplier, disabled, confirm, ...base };
      }
      if (this._adding !== null) return this._addPad(darts.length, base);
      if (this._keypad()) {
        const confirm = this._confirm === "next" ? "next" : null;
        return this._keypadPad(view, disabled, base, { confirm });
      }
      return null;
    }

    // The game goes on by hand: with the keypad on this screen, which works while Practice
    // manual entry is on.
    _goByHand() {
      if (!this._manualEntry()) this._call("switch", "turn_on", { entity_id: this._ids.manualEntry });
      chooseKeypad(this._deviceId, true);
    }

    // What a running game waits for, as nobody at the oche looks at the small status in the
    // header. Who enters the darts by hand needs neither the board nor its detection.
    _waitsFor([status, statusText]) {
      if (status === "offline") return this._keypad() ? null : "board";
      return (!this._manualEntry() && WAITS_FOR[statusText]) || null;
    }

    // The last dart that a player threw, by its number: the bot throws at a stopped board as well.
    _landed() {
      const { moments = [], scores = [] } = this._state("practice")?.attributes ?? {};
      const thrown = ({ type, corrected, seat }) => type === "dart" && !corrected && !scores[seat - 1]?.bot;
      return Math.max(0, ...moments.filter(thrown).map((fact) => fact.id));
    }

    // The band of it, once the game has waited long enough; a timer brings it, as a board that
    // stands still sends nothing.
    _showWaits(waiting) {
      const el = this._el.waits;
      const [, statusText] = this._status();
      const wrong = this._waitsFor(this._status());
      // Once nobody enters the darts by hand any more, the board has to count them again.
      const [byHand, before] = [this._manualEntry(), this._trouble];
      if (wrong !== before?.cause || byHand !== before.byHand) this._trouble = wrong && { cause: wrong, byHand, landed: null, counts: false };
      const cause = waiting ? wrong : null;
      if (cause !== this._waits?.cause) this._waits = cause && { cause, since: Date.now() };
      clearTimeout(this._waitsTimer);
      const { after, text, button, entities = [] } = WAITS[cause] ?? {};
      const left = cause ? this._waits.since + after - Date.now() : 0;
      if (left > 0 && this.isConnected) this._waitsTimer = setTimeout(() => this._came(), left);
      const due = Boolean(cause) && left <= 0;
      if (due) this._countsAllTheSame();
      const shown = due && !this._trouble.counts;
      el.hidden = !shown;
      el.className = `waits ${cause ?? ""}`;
      // Nobody taps a TV that shows the page by Cast.
      const taps = !onCast() && entities.some((name) => this._ids[name]);
      // A screen reader has heard the status from the one in the header, at once.
      const known = this._el.pill ? ' aria-hidden="true"' : "";
      this._setHtml(
        el,
        shown
          ? `<div class="waits-words"><b${known}>${escapeHtml(this._t(statusText))}</b><p>${escapeHtml(this._t(text))}</p></div>` +
              (taps ? `<button type="button" class="action" data-waits="${cause}" data-focus="waits">${escapeHtml(this._t(button))}</button>` : "")
          : ""
      );
    }

    // A dart that lands below the band says that they count after all, such as with a camera less, or
    // that somebody enters them. That holds until something else is wrong, also for the next game.
    _countsAllTheSame() {
      const landed = this._landed();
      const trouble = this._trouble;
      trouble.landed ??= landed;
      if (landed > trouble.landed) trouble.counts = true;
    }

    // The board gets its time once more: a band that comes back says that it didn't help.
    _goOn(cause) {
      if (cause === "board") this._goByHand();
      // The switch can still be on while the board says that it has stopped: never the other way round.
      else if (cause === "detection" && this._ids.detection) this._call("switch", "turn_on", { entity_id: this._ids.detection });
      else if (cause === "detection") this._press(this._ids.start);
      else this._press(this._ids.restartDetection);
      this._waits = null;
      this._update();
    }

    // The button below the header: "next" while a player of a game is up, whatever the board
    // saw of the darts and whatever it waits for, "out" while it waits for its darts to be
    // pulled otherwise, and null without either, or where the keypad has its own.
    _turnButton(status, view) {
      const c = this._config;
      if (c.takeout_button === false || this._overlay || this._manualBoard()) return null;
      const up = ["x01", "cricket", "party"].includes(view.mode) && gameState(view) === "running" && !botAtBoard(view);
      if (up && c.corrections && !this._keypad() && !this._lobby && !this._idle) return "next";
      return status === "takeout" && this._ids.reset ? "out" : null;
    }

    // Ends the visit with one tap, which undoing takes back. With darts, the board starts
    // afresh too, as it may have missed that they are out; without one, the player passes.
    // A tap right after the turn changed was meant for the player before.
    _nextTurn() {
      if (this.preview || Date.now() - this._turnAt < TURN_MS) return;
      const out = this._turnShown === "out";
      const darts = visitThrows(this._state("visit")).filter((dart) => Number.isInteger(dart.dart)).length;
      this._turnAt = Date.now();
      this._pick = null;
      this._adding = null;
      this._call("homedarts", "next_player", { ...this._entryData(), ...(out || darts ? { darts_out: true } : {}) });
      this._update();
    }

    // The last visit can be undone while the board is empty, and the one before it while
    // the visit holds only the darts that came back.
    _undoable() {
      return this._state("practice")?.attributes?.undo === true;
    }

    // The tile beside the darts: what the visit being thrown is worth, or, while the board
    // is empty and between games, the last visit, which a tap undoes where it can. A visit
    // that came back so has the undo of the one before it. It takes the place of a button
    // of its own, so nothing moves when the darts are pulled.
    _visitTile(view, visit, darts, undo) {
      const t = (key) => this._t(key);
      // Before the first dart of a match, the last visit belongs to the game before.
      const fresh = gameState(view) === "running" && view.fresh;
      const last = fresh && !undo ? undefined : recentVisits(visit?.attributes?.recent_visits, 1)[0];
      const current = view.mode !== "idle" && darts.length > 0;
      const points = current ? (usable(visit) ? Number(visit.state) : null) : (last?.score ?? null);
      // The game says what the visit is worth; between games, it is worth its points.
      const worth = worthView(current ? view.worth : last?.worth) ?? (points === null ? null : { value: points, unit: "points" });
      const name = current ? "visit_short" : "last_short";
      const style = current ? "sum" : "sum last";
      // The space keeps the word and the score apart for screen readers and voice control.
      const value = worth ? worthHtml(worth, t) : `<span class="value">–</span>`;
      const content = (key) => `<span class="muted">${escapeHtml(t(key))}</span> ${value}`;
      if (!undo) return `<div class="${style}">${content(name)}</div>`;
      const confirm = this._confirm === "undo";
      const shown = confirm ? "undo_short" : name;
      // The name begins with what the tile says, by which voice control finds it.
      const score = worth ? worthParts(worth, t).filter(Boolean).join(" ") : "–";
      const spoken = `${t(shown)} ${score} – ${t(confirm ? "confirm" : current ? "undo_before" : "undo_visit")}`;
      return (
        `<button type="button" class="${style} tappable${confirm ? " confirm" : ""}" data-pad="undo" data-focus="undo:"` +
        ` aria-label="${escapeHtml(spoken)}">${content(shown)}${UNDO_CUE}</button>`
      );
    }

    // Tournament ------------------------------------------------------------------

    // The buttons between the matches: the next match at once, or, with a second tap, the
    // visit back that decided the last one.
    _tournamentAction(action) {
      if (action === "next") this._press(this._ids.tournamentNext);
      else if (this._confirmed("undo-result")) this._call("homedarts", "undo_visit", this._entryData());
      this._update();
    }

    // The game on the board as the new game screen shows it above the next one: its title,
    // who may leave it, and who may join its tournament; null without a game. A game that is
    // over stays on the board until the next one, and can only be put away.
    _now(view, title, meta, links) {
      const tournament = this._tournamentRunning() ? tournamentView(this._state("tournament")) : null;
      const choices = (names) => names.map((name) => ({ value: name, label: name }));
      if (!tournament) {
        if ([undefined, "off", "unknown", "unavailable"].includes(this._state("game")?.state)) return null;
        const on = gameState(view) === "running";
        return { title, meta, tournament: false, on, leavers: on ? this._leavers(view) : [], back: [], known: [], late: false };
      }
      const players = this._state("tournament").attributes.players ?? [];
      const late = players.length < tournamentPlayers(tournament.format)[1] && LATE_HINTS[tournament.format];
      const known = late ? lobbySuggestions(this._state("profiles"), this._board().names, links, players) : [];
      return {
        title: this._t("tournament"),
        meta: fill(this._t("tournament_progress"), { played: tournament.played, total: tournament.total }),
        tournament: true,
        on: false,
        leavers: choices(tournament.active),
        back: choices(tournament.withdrawn),
        known: choices(known.map((person) => person.name)),
        late,
      };
    }

    // The players who may leave the match on the board, one without a name by the number that
    // the scoreboard calls them: those of a team stay, and so does the last opponent.
    _leavers(view) {
      if (view.mode === "drill") return [];
      const { teams, bot, game, phase, scores } = this._state("practice").attributes;
      if (teams || !Array.isArray(scores)) return [];
      const killer = game === "killer" && phase !== "choose";
      const players = scores.filter((score) => score.player !== bot?.player && !(killer && score.lives === 0));
      if (killer ? players.length < 2 : scores.length < 3) return [];
      return players.map(({ name, player, place = player }) => ({
        value: name || String(place),
        label: name || `${this._t("score_player")} ${place}`,
      }));
    }

    // Takes a player out of the game on the board, or brings one into its tournament. That is
    // what the screen was opened for, so the game shows again, with who is in it now.
    async _changePlayers(service, player, said) {
      try {
        await this._action(service, { ...this._entryData(), player });
        this._say(fill(this._t(said), { name: player }));
        this._lobby = null;
      } catch (failure) {
        this._lobbyError = await this._refusal(failure);
      }
      this._update();
      this._lobbyFocus();
    }

    _withdraw(player) {
      const said = this._tournamentRunning() ? "tournament_has_left" : "match_has_left";
      return this._changePlayers("withdraw_player", player, said);
    }

    _joinTournament(player) {
      return this._changePlayers("join_tournament", player, "tournament_has_joined");
    }

    _tournamentRunning() {
      return ["playing", "waiting"].includes(tournamentView(this._state("tournament"))?.status);
    }

    // The tournament and what the screen shows of it: the round in the match view,
    // or, between its matches, the table or the bracket once the result has shown.
    _tournamentState(view) {
      const tournament = tournamentView(this._state("tournament"));
      this._tournamentOwned = false;
      clearTimeout(this._tournamentTimer);
      if (!tournament) return { tournament, shown: false, label: "" };
      const game = view.practice ?? view.cricket ?? view.party ?? null;
      const names = game ? game.scores.map((score) => score.name) : [];
      const over = gameState(view) !== "running";
      // A new match after the final: the tournament is over for this screen.
      if (tournament.status === "finished" && !over) this._tournamentDismissed = tournament.started;
      // When the screen saw the result of the last match; long ago at first sight.
      const result = tournament.last ? `${tournament.started}|${tournament.last.match}` : null;
      if (this._tournamentResult?.key !== result) {
        this._tournamentResult = { key: result, at: this._tournamentResult ? Date.now() : 0 };
      }
      const playing = tournament.status === "playing" && playsMatch(names, tournament.current);
      const between =
        over &&
        (tournament.status === "waiting" ||
          (tournament.status === "finished" && this._tournamentDismissed !== tournament.started));
      this._tournamentOwned = playing || between;
      // The summary time of the tournament, after which its pause begins; timed on the page only,
      // as nothing but leaving it stops the timer.
      const summary = tournament.summary * 1000;
      const wait = this._tournamentResult.at + summary - Date.now();
      if (between && wait > 0 && this.isConnected) this._tournamentTimer = setTimeout(() => this._came(), wait);
      // The match view names the round, also with the result of the match.
      const labelled = playing ? tournament.current : between && wait > 0 ? tournament.last : null;
      // The bracket animates the places filled since it last changed.
      const slots = bracketSlots(tournament);
      const signature = JSON.stringify([...slots]);
      if (this._bracket?.signature !== signature) {
        this._bracket = { signature, slots, fresh: freshSlots(this._bracket?.slots, slots) };
      }
      return {
        tournament,
        shown: between && wait <= 0,
        label: labelled ? tournamentLabel(tournament, labelled, (key) => this._t(key)) : "",
      };
    }

    _confirmChanged() {
      if (this._el && this.isConnected) this._update();
    }

    // What the last training plan brought, until a dart lands or somebody closes it here.
    _planResult(view, visit) {
      if (view.mode !== "idle" || visitThrows(visit).length) return null;
      const result = planResultView(this._state("practice"));
      return result && result.ended !== closedPlan(this._deviceId) ? result : null;
    }

    // Idle mode -----------------------------------------------------------------

    // What happened since the last update: darts, and a game that started or ended.
    _follow(visit, view, summary = null, result = null) {
      const state = gameState(view);
      const { match } = view;
      const darts = visitThrows(visit);
      const signature = `${darts.map(dartKey).join(" ")}|${view.mode}|${state}`;
      const previous = this._followed;
      this._followed = { signature, state, darts: darts.length, match };
      if (!previous || signature !== previous.signature) {
        this._activity = Date.now();
        this._idleOff();
        if (previous) this._rests = false;
      }
      // Players who throw after a game do not need the screen that opened by itself, and a
      // game that starts elsewhere, by voice or on another screen, needs the scoreboard.
      const another = previous && (previous.state !== "running" || (match !== null && match !== previous.match));
      const started = another && state === "running" && !darts.length;
      const thrown = Boolean(previous && darts.length > previous.darts);
      if (started || (thrown && this._lobby?.auto)) this._lobby = null;
      if (started || thrown) this._look?.pages?.dismiss(started);
      // The summary of a match comes first: the screen opens by itself only after it. What a
      // training plan brought stays for a while, and a dart takes its place.
      const summaryEnded = Boolean(this._summaryShown && !summary);
      const resultGone = Boolean(this._resultShown && !result);
      this._summaryShown = Boolean(summary);
      this._resultShown = Boolean(result);
      if (state === "running" || summary || (resultGone && darts.length)) clearTimeout(this._lobbyTimer);
      else if (previous?.state === "running" || summaryEnded) this._openLobbyLater(result ? PLAN_STAYS : 0);
      this._scheduleIdle(state);
      keepShown(this);
    }

    // The new game screen opens by itself some seconds after a game, as the settings say.
    _openLobbyLater(least = 0) {
      if (this.preview || !this.isConnected) return;
      clearTimeout(this._lobbyTimer);
      const seconds = Math.min(Number(this._config.lobby_after) || 0, 600);
      if (seconds > 0) this._lobbyTimer = setTimeout(() => this._openLobby(true), Math.max(seconds, least) * 1000);
    }

    _scheduleIdle(state) {
      clearTimeout(this._idleTimer);
      const c = this._config;
      if (this.preview || !c.idle || state === "running" || !this.isConnected) {
        this._idleOff();
        return;
      }
      if (this._idle) return;
      const due = this._rests ? 0 : this._activity + Math.max(Number(c.idle_after) || 0, 5) * 1000;
      this._idleTimer = setTimeout(() => this._idleOn(), Math.min(Math.max(due - Date.now(), 0), LONGEST_TIMER));
    }

    _idleOn() {
      this._rests = false;
      if (!this._idlePanels().length) return;
      this._idle = { index: 0, since: Date.now() };
      // A new game screen opened by hand comes back with the tap that ends idle mode.
      this._resting = this._lobby && !this._lobby.auto ? this._lobby : null;
      this._lobby = null;
      // It would lie below a page of a skin that somebody left open.
      this._look?.pages?.close(false);
      clearTimeout(this._lobbyTimer);
      this._idleNext();
      this._update();
      loadNewCards();
    }

    // Milliseconds each panel shows.
    _idleEvery() {
      return Math.max(Number(this._config.idle_interval) || 0, 3) * 1000;
    }

    // The screen changes only when the next panel is due or the clock's minute ends.
    _idleNext() {
      const now = Date.now();
      const panel = this._idle.since + this._idleEvery() - now;
      clearTimeout(this._idleTick);
      this._idleTick = setTimeout(() => this._idleStep(), Math.min(panel, 60000 - (now % 60000)));
    }

    _idleStep() {
      if (Date.now() - this._idle.since >= this._idleEvery()) {
        this._idle.index += 1;
        this._idle.since = Date.now();
      }
      this._idleNext();
      this._update();
    }

    _idleOff() {
      clearTimeout(this._idleTick);
      this._idleTick = null;
      this._idle = null;
    }

    // A tap or a key at the screen.
    _touch() {
      this._activity = Date.now();
      this._rests = false;
      this._caller.touch();
      wakeCaller();
      if (this._wantsScreen) {
        // Home Assistant may put another scoreboard here before the browser answers.
        this._asksScreen = true;
        this._fill(false);
        this.requestFullscreen()
          .catch(() => this.isConnected && this._fill(true))
          .finally(() => {
            this._asksScreen = false;
            keepShown(this);
          });
      }
      if (this._idle) {
        this._idleOff();
        this._lobby = this._resting ?? null;
        this._resting = null;
        this._update();
      } else if (this._followed) {
        this._scheduleIdle(this._followed.state);
      }
      keepShown(this);
    }

    // The idle panels with something to show.
    _idlePanels() {
      const profiles = playersView(this._state("profiles"), this._state("lastMatch"));
      const data = {
        tournament: tournamentView(this._state("tournament")),
        players: profiles.players,
        match: profiles.matches[0] ?? null,
        records: bestsView(this._state("bests"), this._state("streak")),
        stats: this._stats(),
        now: new Date(),
      };
      const ui = { ...this._ui(), clock: (moment) => formatClock(this._hass, moment) };
      return idlePanels(this._config.idle_panels, data, ui);
    }

    // The visit and the training session between games.
    _stats() {
      const visit = this._state("visit");
      return {
        visit: usable(visit) ? visit.state : null,
        darts: this._number("darts"),
        average: this._number("average"),
        highest: this._number("highest"),
        max: this._number("max"),
        streak: this._number("streak"),
        today: this._number("today"),
        goal: Number(this._state("today")?.attributes?.goal) || 0,
      };
    }

    // Rendering -----------------------------------------------------------------

    // Which surface the middle shows, with its data and the helpers that draw it: the new game
    // screen above all, then the idle panel that is due, a tournament between its matches, the
    // summary of a match, the game, and without one what a training plan brought, or the board.
    _surface({ view, summary, result, tournament, games }) {
      const overlay = this._overlay;
      const ui = { ...this._ui(), name: this._deviceName(), stats: this._stats(), confirm: this._confirm };
      // Whoever tries a look sees a game in it, whatever else would lie over that.
      const example = Boolean(this._tries);
      if (this._lobby && !example) return this._lobbySurface(view, summary, games, ui);
      const panels = this._idle && !example ? this._idlePanels() : [];
      if (panels.length) return { surface: "panel", data: panels[this._idle.index % panels.length], ui };
      // Only the whole picture of an overlay has room for the table or the bracket.
      if (tournament.shown && !example && (!overlay || overlay.layout === "full")) {
        const between = {
          ...ui,
          fresh: this._bracket.fresh,
          startNow: Boolean(this._ids.tournamentNext) && !this.preview,
          undo: Boolean(this._config.corrections && !this.preview && this._undoable()),
          confirmUndo: this._confirm === "undo-result",
        };
        return { surface: "tournament", data: { tournament: tournament.tournament }, ui: between };
      }
      const { label } = tournament;
      // A game that is over offers itself once more, with one tap; the matches of a
      // tournament and the steps of a training plan follow each other by themselves.
      const over = !overlay && !this._tournamentOwned && !view.plan && gameState(view) === "over";
      const again = over && games.length ? this._rematch() : null;
      if (summary) return { surface: "summary", data: { view, summary, label, again }, ui };
      if (view.mode !== "idle") {
        // Nobody taps a stream.
        return { surface: "game", data: { view, label, again, plan: Boolean(view.plan) && !overlay }, ui };
      }
      if (overlay) return { surface: "nothing", data: { label }, ui };
      // While the result of a tournament match still shows, the tournament says what comes next.
      const offer = label ? null : offeredPlan(planOffers(this._state("practice")), this._config);
      const opens = !label && games.length > 0;
      if (result) return { surface: "plan", data: { view, result, offer, opens }, ui };
      return { surface: "board", data: { view, label, offer, opens }, ui };
    }

    // The new game screen and the game that it lies over, whose banner stays.
    _lobbySurface(view, summary, games, ui) {
      const choice = this._lobby;
      const { title, meta, banner, bannerKind } = scoreboardHtml({ ...view, summary }, ui);
      const [, statusText] = this._status();
      return {
        surface: "lobby",
        data: { choice, banner, bannerKind },
        ui: {
          ...ui,
          games,
          tournamentGames: this._tournamentGames(),
          tournamentRunning: this._tournamentRunning(),
          now: this._now(view, title, meta, ui.links),
          name: (game) => this._gameName(game),
          picture: (game) => this._look?.pictureHtml(game) ?? gamePicture(game),
          dart: (index, shown) =>
            dressButton(choice.darts?.[index]?.dart, fill(ui.t("dress"), { name: shown }), `data-lobby="dress" data-value="${index}" data-focus="dress:${index}"`),
          suggestions: lobbySuggestions(this._state("profiles"), this._board().names, ui.links, choice.players),
          teams: Boolean(this._ids.teams),
          ...this._boardRules(),
          detectionOff: this._detectionOff(),
          boardError: ERROR_STATUSES.includes(statusText),
          starting: Boolean(this._starting),
          error: this._lobbyError,
        },
      };
    }

    // Draws a surface: its title and the line below, the banner with the offer to play once
    // more, and what the middle of the card shows.
    _draw(surface, data, ui) {
      const el = this._el;
      const { title, meta, banner = "", bannerKind = "", main, taps = "" } = SURFACES[surface](data, ui);
      el.board.classList.toggle("choosing", surface === "lobby");
      el.board.classList.toggle("idling", surface === "panel");
      el.board.classList.toggle("quiet", surface === "nothing");
      this._text(el.title, title);
      // The match view names the round of its tournament.
      this._text(el.meta, [data.label, meta].filter(Boolean).join(" · "));
      const { again } = data;
      el.again.hidden = !again;
      this._setHtml(el.again, again ? rematchHtml(again, ui, Boolean(this._starting)) : "");
      el.outcome.hidden = !banner && !again;
      el.outcome.classList.toggle("offers", Boolean(again));
      el.banner.hidden = !banner;
      // The result stays on one line: 3 : 1.
      this._text(el.banner, banner.replaceAll(" : ", "\u00a0:\u00a0"));
      for (const kind of ["rethrow", "closer"]) el.banner.classList.toggle(kind, bannerKind === kind);
      // The same idle panel with a new minute or number keeps its element, so it does not fade in again.
      const shown = el.main.firstElementChild;
      if (surface === "panel" && shown?.dataset.panel === data.panel) {
        this._setHtml(shown, data.html);
        el.main._adHtml = main;
      } else if (this._look && surface in DRAWN_SURFACES) {
        // A look draws the game, or what a training plan brought, once everything around it has
        // its place, see _update().
        return {
          scene: DRAWN_SURFACES[surface],
          data,
          ui,
          main,
          buttons: taps,
          standard: () => {
            this._setHtml(el.main, main + taps);
            this._showTurn(el.board.classList.contains("with-pad"));
          },
          empty: () => this._setHtml(el.main, `<div style="aspect-ratio:16/9"></div><div class="visually-hidden">${main}</div>`),
        };
      } else {
        this._look?.end();
        // Most taps on the new game screen change one or two of its parts, and the others keep
        // their pictures, which may move.
        if (surface === "lobby") this._setParts(el.main, main);
        else this._setHtml(el.main, main + taps);
        if (surface === "lobby") drawPictures(el.main);
      }
      return null;
    }

    // The look that the settings ask for. What draws it is a file of its own, for which a card
    // without one never asks. An overlay belongs to the picture of a stream and keeps its look.
    _wear() {
      const id = this._config.skin;
      if (this._look || this._overlay || !wears(this._config)) return;
      const until = Date.now() + LOOK_WAIT;
      const ahead = lookAhead(this, until);
      this._look = ahead;
      loadLooks().then((looks) => {
        if (this._look !== ahead) return;
        ahead.off();
        this._look = looks.wear(this, String(id), until);
        this._came();
      });
    }

    // Another view of the dashboard, such as that of the live card, asks for a new game. The skin
    // that may have a page for it can still be on its way.
    _answer() {
      clearTimeout(this._answerTimer);
      const coming = this._look?.coming ?? 0;
      if (!newGameAsked(coming > 0)) return;
      if (coming > 0) this._answerTimer = setTimeout(() => this._came(), coming);
      else this._openLobby(false);
    }

    _update() {
      const c = this._config;
      const el = this._el;
      const t = (key) => this._t(key);
      const overlay = this._overlay;
      this._stage();
      this._caller.show();
      const [status, statusText] = this._status();
      this.style.setProperty("--ad-status", STATUS_COLORS[status]);
      this.style.setProperty("--ad-card-accent", cssColor(c.accent_color, "var(--primary-color)"));
      if (overlay) this.style.setProperty("--ad-key", overlay.key);
      if (el.pill) this._showStatus(el.pill, statusText);

      const visit = this._state("visit");
      const view = gameView((name) => this._state(name));
      const player = this._state("practice")?.attributes?.player;
      if (this._turnOf !== undefined && this._turnOf !== player) this._turnAt = Date.now();
      this._turnOf = player;
      const turn = this._turnButton(status, view);
      this._turnShown = turn;
      el.takeout.hidden = !turn;
      if (turn) {
        el.takeout.classList.toggle("quiet", turn === "next");
        this._text(el.takeout, t(turn === "out" ? "takeout_done" : "next_player"));
      }
      const summary = this._matchSummary(view);
      const tournament = this._tournamentState(view);
      this._announce(visit, view, tournament.tournament);
      const result = this._planResult(view, visit);
      // An example of a game is none that runs.
      if (!this._tries?.states) {
        this._follow(visit, view, summary, result);
        this._running = gameState(view) === "running";
      }
      const played = [gameState(view) !== "none", this._tournamentRunning(), this._idle, result].some(Boolean);
      this._caller.tip.show({ played, darts: visitThrows(visit).length });
      const games = this._lobbyGames();
      this._wear();
      if (!games.length) {
        this._lobby = null;
        this._look?.pages?.dismiss(true);
      } else if (this.isConnected && !this.preview && !overlay) this._answer();
      const { surface, data, ui } = this._surface({ view, summary, result, tournament, games });
      const middle = this._draw(surface, data, ui);
      const lobby = surface === "lobby";
      if (lobby) {
        this._askDarts();
        this._askBot();
      }
      // A game that starts elsewhere needs the scoreboard.
      else closeDresser(this);
      // The big button of the board without a game opens the new game screen; the header needs none.
      el.lobby.hidden = !games.length || lobby || data.opens === true;
      // The hints of the new game screen are read out when they change; what is typed stays.
      const hints = lobby ? [this._lobbyError, ...lobbyHints(data.choice, ui)].filter(Boolean).join(" ") : "";
      if (hints !== this._hints) this._say(hints);
      // They go with the screen, unless something else has been said since.
      if (!hints && el.said.textContent === this._hints) el.said.textContent = "";
      this._hints = hints;
      const field = lobby ? el.main.querySelector(".lobby-name") : null;
      if (field && field !== this.shadowRoot.activeElement) field.value = this._lobby.draft;
      if (this._lobby) this._findPlayers();
      // The countdown to the next match changes every second, the rest stays; on the page only,
      // because nothing but leaving it stops the countdown.
      const counting = this.isConnected && surface === "tournament" && data.tournament.status === "waiting";
      const countdown = el.main.querySelector(".countdown");
      if (countdown) countdown.textContent = tournamentCountdown(data.tournament, Date.now(), t);
      if (counting !== Boolean(this._tournamentTick)) {
        clearInterval(this._tournamentTick);
        this._tournamentTick = counting ? setInterval(() => this._came(), 1000) : null;
      }
      // The new game screen, the idle panels, the match summary and the tournament need the room of the
      // visit; an overlay between games shows none. What a training plan brought leaves the keypad
      // where it is, whose next dart takes its place.
      const away = !["game", "board"].includes(surface);
      const darts = visitThrows(visit).slice(-3);
      if (away || !this._addable(darts)) this._adding = null;
      const pad = this.preview || (away && surface !== "plan") ? null : this._pad(view, darts);
      this._showWaits(!away && !this.preview && !overlay && gameState(view) === "running");
      el.pad.hidden = !pad;
      el.board.classList.toggle("with-pad", Boolean(pad));
      // A class, as Safari can miss a rule with :has() when only the pad inside changes.
      el.board.classList.toggle("board-pad", pad?.board === true);
      el.board.classList.toggle("manual", this._manualBoard());
      this._showKeypadToggle();
      if (!this._keepPad(pad)) this._setHtml(el.pad, pad ? padHtml(pad, { t }) : "");
      if (el.visit) this._showVisit(view, visit, darts, away);
      if (this._look) this._look.draw(middle && { ...middle, pad }, { data: { view, label: tournament.label }, ui, pad });
      else this._showTurn(Boolean(pad));
      // The game shows before anything lies over it.
      if (this._news) this._thenCelebrate(this._news);
      this._news = null;
    }

    // A look draws the game with the next frame, and a slow device takes a tenth of a second to
    // build a big moment: so that one begins with the frame after it, when the score is on the
    // screen. The clock brings it where no frame comes, such as on a page that nobody sees.
    _thenCelebrate(news) {
      const waiting = this._waiting;
      if (!waiting.length && !(this._look?.due && !document.hidden && factsOf(...news).length)) {
        this._celebrate(...news);
        return;
      }
      waiting.push(news);
      this._showtime.yield(...news);
      if (waiting.length > 1) return;
      const go = () => {
        this._stopWaiting();
        for (const one of this._showtime.left(waiting.splice(0))) this._celebrate(...one);
      };
      const look = (drawn) => {
        this._waitingFrame = window.requestAnimationFrame(() => {
          const due = Boolean(this._look?.due);
          if (drawn && !due) go();
          else look(!due);
        });
      };
      look(false);
      this._waitingTimer = setTimeout(go, SCORE_FIRST);
    }

    _stopWaiting() {
      window.cancelAnimationFrame(this._waitingFrame);
      clearTimeout(this._waitingTimer);
    }

    // The darts of the visit and the tile beside them, which make room for what is away
    // from the game.
    _showVisit(view, visit, darts, away) {
      const el = this._el;
      const c = this._config;
      const t = (key) => this._t(key);
      // Darts of the current visit correct with a tap; the bot's darts do not.
      const tappable = c.corrections && !this.preview && !away;
      // The first empty dart adds a dart the cameras missed.
      const addable = !away && this._addable(darts);
      el.visit.hidden = away;
      const undo = Boolean(c.corrections && !this.preview && !away && this._undoable());
      // A dart that counted nothing in a Cricket game is struck through.
      const dead = deadDarts(view, darts);
      // What a dart counts in the game: marks in Cricket, strokes in Golf, not its points.
      const worths = dartWorths(view, darts);
      // On a dartboard without Autodarts every dart is entered by hand; only corrections stand out.
      const marked = this._manualBoard() ? ["corrected", "bot"] : ["manual", "corrected", "bot"];
      const slots = [0, 1, 2].map((index) => {
        const dart = darts[index];
        if (!dart && addable && index === darts.length) {
          const adding = this._adding !== null ? " picked" : "";
          return (
            `<button type="button" class="dart empty add tappable${adding}" data-add data-focus="add"` +
            ` aria-label="${escapeHtml(fill(t("add_title"), { dart: index + 1 }))}">` +
            `<span class="segment" aria-hidden="true">+</span><span class="points"></span></button>`
          );
        }
        if (!dart) return `<div class="dart empty"><span class="segment">–</span><span class="points"></span></div>`;
        const flags = marked.filter((flag) => dart[flag] === true);
        const picked = Boolean(this._pick) && this._pick.dart === dart.dart;
        const style = ["dart", ...flags, ...(picked ? ["picked"] : []), ...(dead[index] ? ["dead"] : [])].join(" ");
        const bed = label(this._hass, dart);
        const worth = worths[index];
        const points = worth ? worthText(worth, t) : dartPoints(dart);
        const shown = worth && worth.unit !== "points" ? signHtml(worth, escapeHtml(points)) : points;
        // The space keeps the bed and the points apart for screen readers.
        const content = `<span class="segment">${escapeHtml(bed)}</span> <span class="points">${shown}</span>`;
        const nothing = dead[index] ? t("cricket_dead") : "";
        const title = nothing ? ` title="${escapeHtml(nothing)}"` : "";
        // The label names the dart and what a tap does: "T20 60 – Correct dart 1".
        const spoken = [`${bed} ${points}`, nothing, fill(t("correct_title"), { dart: dart.dart })];
        return tappable && Number.isInteger(dart.dart) && !dart.bot
          ? `<button type="button" class="${style} tappable" data-dart="${dart.dart}" data-focus="dart-${dart.dart}"` +
              `${title} aria-label="${escapeHtml(spoken.filter(Boolean).join(" – "))}">` +
              `${content}${EDIT_ICON}</button>`
          : `<div class="${style}"${title}>${content}</div>`;
      });
      this._setHtml(el.visit, slots.join("") + this._visitTile(view, visit, darts, undo));
    }
  };
}
