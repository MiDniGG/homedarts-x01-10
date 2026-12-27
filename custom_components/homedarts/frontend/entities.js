/*
 * What a card is set up with and what it reads: the options of every card with their
 * defaults, the entities of a board by their translation keys, and what those say of the
 * darts of the visit, the status of the board and the people behind the players.
 */

import { escapeHtml } from "./texts.js";

export const CARD_TYPE = "homedarts-card";
export const TRAINING_TYPE = "homedarts-training-card";
export const STATUS_TYPE = "homedarts-status-card";
export const SCOREBOARD_TYPE = "homedarts-scoreboard-card";
export const PLAYERS_TYPE = "homedarts-players-card";
export const DOUBLES_TYPE = "homedarts-doubles-card";
export const LEADERBOARD_TYPE = "homedarts-leaderboard-card";
export const STRATEGY_TYPE = "homedarts";
export const STRATEGY_ELEMENT = `ll-strategy-dashboard-${STRATEGY_TYPE}`;
// What "Add dashboard" offers: the same dashboard, with the button of the caller from the start.
// Home Assistant stores nothing but the type of a new dashboard, so this type tells it from one
// that was there before, which stays as it is.
export const NEW_STRATEGY_TYPE = "homedarts-dashboard";
export const NEW_STRATEGY_ELEMENT = `ll-strategy-dashboard-${NEW_STRATEGY_TYPE}`;
export const STRATEGY_EDITOR_TYPE = "homedarts-strategy-editor";

export const DEFAULTS = {
  layout: "auto",
  board_style: "classic",
  highlight: "visit",
  blink: true,
  show_markers: true,
  show_numbers: true,
  show_stats: true,
  show_connection: true,
  show_controls: true,
  show_recent: true,
  show_practice: true,
  // A tap on a dart of the visit corrects it; the keypad enters darts by hand while
  // Practice manual entry is on, and on a dartboard without Autodarts.
  corrections: true,
  keypad: false,
  // The summary of a finished match stays until the next game, or this many seconds.
  show_summary: true,
  summary_seconds: 0,
  // The view with the scoreboard, such as /homedarts/scoreboard: between games, a button of
  // the card opens the new game screen there.
  scoreboard_path: "",
};

export const TRAINING_DEFAULTS = {
  mode: "beds",
  board_style: "muted",
  show_form: true,
  scoreboard_path: "",
  show_heatmap: true,
  show_stats: true,
  show_bests: true,
  show_top: true,
  show_history: true,
  show_reset: true,
  show_sessions: true,
  history_size: 20,
  show_heatmap_controls: true,
  heatmap_palette: "accessible",
};

// Hits per bed, per number, where the darts landed, or where to aim.
export const HEAT_MODES = ["beds", "numbers", "positions", "aim"];

// The colours from rarely hit to most hit: a scale that gets lighter, so it reads for every
// eye and in grey, or the former rainbow of equal lightness.
export const HEAT_PALETTES = ["accessible", "thermal"];

export const STATUS_DEFAULTS = {
  show_connection: true,
  show_cameras: true,
  show_system: true,
  show_controls: true,
};

export const DOUBLES_DEFAULTS = { heatmap_palette: "accessible" };

// The formats of the export: csv_semicolon opens in columns in Excel where a comma is
// the decimal mark.
export const EXPORT_FORMATS = ["auto", "csv", "csv_semicolon", "json"];
export const PLAYERS_DEFAULTS = {
  show_evening: true,
  show_head_to_head: true,
  show_matches: true,
  // The export writes a file with player names; the button appears on request.
  export: false,
  export_format: "auto",
  show_badges: true,
  show_locked: true,
  show_trends: true,
  show_spread: true,
  trend_weeks: 12,
};

export const LEADERBOARD_DEFAULTS = {
  period: "all",
  show_period: true,
  limit: 3,
};

export const PERIODS = ["all", "month", "week"];

// The most of `caller_volume`: as his pack was recorded, 100, is the middle.
export const LOUDEST_VOICE = 200;

export const SCOREBOARD_DEFAULTS = {
  full_height: false,
  show_visit: true,
  // The darts of the visit above the players instead of below them.
  visit_on_top: false,
  show_status: true,
  // A button that shows the scoreboard alone on the whole screen, which then stays on.
  fullscreen_button: true,
  keep_awake: true,
  // A button beside that of the caller, for everything that somebody hears and sees.
  sound_button: true,
  // The caller speaks only when switched on, and a tap unlocks the sound.
  caller: false,
  // A text-to-speech engine of Home Assistant that speaks instead of the browser.
  // Only the recordings of the voice pack speak, never another voice.
  caller_pack_only: false,
  // A button that tells the board its darts are out, while it waits for them.
  takeout_button: true,
  call_scores: true,
  call_checkouts: true,
  call_results: true,
  // The crowd that cheers after a 180, and the frame of a match: who throws first, the number of
  // the leg and the score in legs.
  call_sounds: true,
  // What the caller says besides the numbers, as the people at the board chose it, see sayings.py.
  call_sayings: true,
  // The end of a match as a show: music, silence before the last darts, and a band for whoever wins.
  call_show: true,
  call_match: true,
  // In percent, beside the volume of the device: up to LOUDEST_VOICE.
  caller_volume: 100,
  // For blind and low-vision players: every dart, the route of a checkout and the next target.
  call_darts: "off",
  call_route: false,
  call_target: false,
  // The new game screen; without a list of games it offers every game of the board.
  lobby: true,
  // Seconds after a game until it opens by itself; 0 leaves the result on the screen.
  lobby_after: 8,
  // Panels in turn when no game runs and nobody threw or tapped for a while.
  idle: true,
  idle_after: 180,
  idle_interval: 10,
  show_summary: true,
  summary_seconds: 0,
  // The big moments: a film of the user where there is one, else confetti and a glow for a
  // 180, a ton, nine marks, a game shot and the match. `celebrations: false` of earlier
  // releases is "off".
  moments: "full",
  // How much each kind of moment may show, as { fails: "off" }, see showtime.js.
  moment_rules: {},
  moments_screen: true,
  moments_sound: true,
  // A heartbeat around the scoreboard before a dart that can win the leg, the set or the match.
  tension: false,
  // The clip that a camera records of a highlight, once more in the next break.
  replay: false,
  // How often a trick may come, a small surprise that the integration finds in a visit, and
  // whether it may tease the darts that went wrong, see showtime.js.
  tricks: "normal",
  teasing: true,
  // A second screen, which shows nothing but the big moments.
  show_only: false,
  // A tap on a dart of the visit corrects it; the keypad enters darts by hand
  // while Practice manual entry is on, and on a dartboard without Autodarts.
  corrections: true,
  keypad: false,
  // The overlay of a stream: the scoreboard alone over the video, for a browser source of OBS.
  overlay: "off",
  overlay_layout: "lower_third",
  overlay_color: "#00FF00",
};

// The tournament first: while one is on, it matters most.
export const IDLE_PANELS = ["tournament", "leaderboard", "records", "today", "last_match", "clock"];

// Limits of the start_game action: four players in X01, the Cricket and the training
// games, and a party of eight in a party game.
export const LOBBY_LIMITS = { players: 4, name: 20, legs: 11, sets: 7 };

// Entities --------------------------------------------------------------------

// Entities a card reads, by domain and translation key of the integration.
const BOARD_KEYS = {
  status: "sensor.local_status",
  numThrows: "sensor.num_throws",
  connected: "binary_sensor.local_connected",
  realtime: "binary_sensor.realtime_connected",
  cameras: "binary_sensor.cameras_active",
  calibrating: "binary_sensor.calibrating",
  cameraProblem: "binary_sensor.camera_problem",
  hand: "binary_sensor.hand_detected",
  takeoutPartial: "binary_sensor.takeout_partial",
  detection: "switch.detection",
  start: "button.start",
  stop: "button.stop",
  reset: "button.reset",
  restartDetection: "button.restart_detection",
  calibrate: "button.calibrate",
};

// The connection of a dartboard with Bluetooth, which enters its own darts: that of the
// boards set up since 2.7, and that of a Granboard set up before.
const BLUETOOTH_KEYS = {
  bluetooth: "binary_sensor.bluetooth_connected",
  granboard: "binary_sensor.granboard_connected",
};

export const KEYS = {
  ...BOARD_KEYS,
  visit: "sensor.local_visit_score",
  lastThrow: "sensor.last_throw",
  darts: "sensor.training_darts",
  points: "sensor.training_points",
  average: "sensor.training_average",
  triples: "sensor.training_triples",
  bulls: "sensor.training_bulls",
  max: "sensor.training_scores_180",
  started: "sensor.training_started",
  practice: "sensor.practice_remaining",
  drill: "sensor.practice_target",
  manualEntry: "switch.practice_manual_entry",
  game: "select.practice_game",
  ...BLUETOOTH_KEYS,
};

export const TRAINING_KEYS = {
  darts: "sensor.training_darts",
  points: "sensor.training_points",
  average: "sensor.training_average",
  visits: "sensor.training_visits",
  highest: "sensor.training_highest_visit",
  scores_100: "sensor.training_scores_100",
  scores_140: "sensor.training_scores_140",
  max: "sensor.training_scores_180",
  triples: "sensor.training_triples",
  doubles: "sensor.training_doubles",
  bulls: "sensor.training_bulls",
  misses: "sensor.training_misses",
  started: "sensor.training_started",
  events: "event.board_events",
  visit: "sensor.local_visit_score",
  newSession: "button.reset_training",
  session: "switch.training_session",
  lastSession: "sensor.training_last_session",
  streak: "sensor.training_streak",
  today: "sensor.darts_today",
  bests: "sensor.personal_best",
  profiles: "sensor.player_profiles",
  // The form of who practised alone last, and whether a game is on the board.
  form: "sensor.practise_next",
  game: "select.practice_game",
};

export const STATUS_KEYS = {
  ...BOARD_KEYS,
  restart: "button.restart",
  cloudLink: "binary_sensor.cloud_link",
  upstream: "switch.upstream",
  cpu: "sensor.cpu_usage",
  memory: "sensor.memory_usage",
  fps: "sensor.detection_fps",
  corrected: "sensor.correction_rate",
  update: "update.board_software",
  hostOs: "sensor.host_os",
  processor: "sensor.host_processor",
  vision: "sensor.vision_version",
};

export const DOUBLES_KEYS = {
  doubles: "sensor.favourite_double",
  profiles: "sensor.player_profiles",
};

export const PLAYERS_KEYS = {
  profiles: "sensor.player_profiles",
  lastMatch: "sensor.last_match",
  achievements: "sensor.achievements",
  practice: "sensor.practice_remaining",
};

export const LEADERBOARD_KEYS = {
  profiles: "sensor.player_profiles",
  achievements: "sensor.achievements",
};

export const SCOREBOARD_KEYS = {
  ...BOARD_KEYS,
  visit: "sensor.local_visit_score",
  practice: "sensor.practice_remaining",
  drill: "sensor.practice_target",
  darts: "sensor.training_darts",
  average: "sensor.training_average",
  highest: "sensor.training_highest_visit",
  max: "sensor.training_scores_180",
  streak: "sensor.training_streak",
  today: "sensor.darts_today",
  // The new game screen reads the game, the format and the rules as they are set.
  game: "select.practice_game",
  players: "number.practice_players",
  legs: "number.practice_legs",
  sets: "number.practice_sets",
  inMode: "select.practice_in_mode",
  outMode: "select.practice_out_mode",
  bullMode: "select.practice_bull_mode",
  maxRounds: "number.practice_max_rounds",
  maxPlayers: "number.practice_max_players",
  doubleOut: "switch.practice_double_out",
  doubleIn: "switch.practice_double_in",
  bullOff: "switch.practice_bull_off",
  bullOffDistance: "switch.practice_bull_off_distance",
  teams: "switch.practice_teams",
  threeInABed: "switch.practice_three_in_a_bed",
  // The rules of single party games.
  golfHoles: "select.practice_golf_holes",
  countUpRounds: "number.practice_count_up_rounds",
  gotchaTarget: "number.practice_gotcha_target",
  worldOrder: "select.practice_round_the_world_order",
  bermudaHalves: "switch.practice_bermuda_halve_on_miss",
  lastRound: "switch.practice_last_round",
  // The bot for the new game screen, and whether darts can be entered by hand.
  botLevel: "number.practice_bot_level",
  botKind: "select.practice_bot",
  botMood: "select.practice_bot_mood",
  manualEntry: "switch.practice_manual_entry",
  ...BLUETOOTH_KEYS,
  // Profiles with their pictures, records and the last match for the idle panels.
  profiles: "sensor.player_profiles",
  lastMatch: "sensor.last_match",
  bests: "sensor.personal_best",
  // The tournament, its settings for the new game screen and its buttons.
  tournament: "sensor.tournament",
  tournamentGame: "select.tournament_game",
  tournamentFormat: "select.tournament_format",
  tournamentThird: "switch.tournament_third_place",
  tournamentDraw: "switch.tournament_random_draw",
  tournamentGroups: "number.tournament_groups",
  tournamentAdvance: "number.tournament_advance",
  tournamentBestOf: "number.tournament_best_of",
  tournamentWinPoints: "number.tournament_win_points",
  tournamentDrawPoints: "number.tournament_draw_points",
  tournamentLossPoints: "number.tournament_loss_points",
  tournamentNext: "button.tournament_next_match",
  tournamentStop: "button.tournament_stop",
};

// Per-camera entities carry their camera number as an attribute.
export const CAMERA_KEYS = {
  problem: "binary_sensor.individual_camera_problem",
  fps: "sensor.camera_fps",
  calibrate: "button.calibrate_camera",
  image: "camera.board_camera",
};

// Values and darts ------------------------------------------------------------

export const usable = (state) => state && !["unknown", "unavailable"].includes(state.state);
export const finite = (value) => (Number.isFinite(value) ? value : null);
export const named = (value) => (typeof value === "string" && value ? value : null);

// Darts of a visit sensor that name a bed.
export const visitThrows = (state) =>
  (Array.isArray(state?.attributes?.throws) ? state.attributes.throws : []).filter(
    (dart) => dart && Number.isInteger(dart.number) && Number.isInteger(dart.multiplier)
  );

// The points of a dart as the game counts them: with the bull mode 50/50, the outer bull
// scores 50. A dart read from its segment alone has none of its own.
export const dartPoints = (dart) => finite(dart.score) ?? dart.number * dart.multiplier;

// The integration's name of the bed a dart hit: S20, D16, T19, 25, BULL or MISS.
export function dartKey(dart) {
  if (dart.number === 0 || dart.multiplier === 0) return "MISS";
  if (dart.number === 25) return dart.multiplier >= 2 ? "BULL" : "25";
  return `${"SDT"[dart.multiplier - 1] ?? "S"}${dart.number}`;
}

// Points of a bed by its name.
export function keyScore(key) {
  if (key === "BULL") return 50;
  if (key === "25") return 25;
  const match = /^([SDT])(\d{1,2})$/.exec(key);
  return match ? { S: 1, D: 2, T: 3 }[match[1]] * Number(match[2]) : 0;
}

// Entity lookup ---------------------------------------------------------------

// hass.entities is replaced whenever the registry changes, so it keys a cache
// that spares every card from scanning all entities on each state update.
const deviceCache = new WeakMap();
const indexCache = new WeakMap();

export function homedartsDevices(hass) {
  const entities = hass?.entities || {};
  let devices = deviceCache.get(entities);
  if (!devices) {
    const found = new Set();
    for (const entity of Object.values(entities)) {
      if (entity.platform === "homedarts" && entity.device_id) found.add(entity.device_id);
    }
    devices = [...found];
    deviceCache.set(entities, devices);
  }
  return devices;
}

// A device the card or dashboard names must still exist; without a device registry, it may.
export const knownDevice = (hass, deviceId) => !hass?.devices || Boolean(hass.devices[deviceId]);

export function entityIndex(hass, deviceId) {
  const entities = hass?.entities || {};
  let byDevice = indexCache.get(entities);
  if (!byDevice) {
    byDevice = new Map();
    indexCache.set(entities, byDevice);
  }
  let index = byDevice.get(deviceId);
  if (!index) {
    index = {};
    for (const entity of Object.values(entities)) {
      if (entity.platform !== "homedarts" || entity.device_id !== deviceId) continue;
      if (!entity.translation_key) continue;
      const key = `${entity.entity_id.split(".")[0]}.${entity.translation_key}`;
      (index[key] ||= []).push(entity.entity_id);
    }
    byDevice.set(deviceId, index);
  }
  return index;
}

// The name or start score fields of the players in the order of their seats. Each tells its seat in
// the attribute seat, as a user may rename its entity ID; a field that does not, such as one whose state
// is missing, follows the others in the order of the entity IDs.
export function bySeat(hass, ids = []) {
  const seat = (id) => {
    const value = hass.states?.[id]?.attributes?.seat;
    return Number.isInteger(value) ? value : Infinity;
  };
  return [...ids].sort((a, b) => seat(a) - seat(b) || a.localeCompare(b, "en", { numeric: true }));
}

export function resolveKeys(index, keys) {
  return Object.fromEntries(Object.entries(keys).map(([name, key]) => [name, index[key]?.[0]]));
}

export function cameraEntities(hass, index) {
  const cameras = new Map();
  for (const [role, key] of Object.entries(CAMERA_KEYS)) {
    for (const id of index[key] || []) {
      const number = Number(hass.states[id]?.attributes?.camera);
      if (!Number.isInteger(number) || number < 1) continue;
      if (!cameras.has(number)) cameras.set(number, { number });
      cameras.get(number)[role] ??= id;
    }
  }
  return [...cameras.values()].sort((a, b) => a.number - b.number);
}

// People ----------------------------------------------------------------------

// Pictures that Home Assistant serves itself or that come from the web; no other schemes.
// Home Assistant's own get its address, as in its own cards: the receiver of Home Assistant
// Cast has an address of its own.
export function pictureUrl(value, hass) {
  if (typeof value !== "string" || !/^(\/(?!\/)|https?:\/\/)/i.test(value)) return null;
  return value.startsWith("/") && typeof hass?.hassUrl === "function" ? hass.hassUrl(value) : value;
}

export const avatarHtml = (picture) =>
  picture ? `<img class="avatar" src="${escapeHtml(picture)}" alt="" draggable="false">` : "";

// The characters no player name contains, as NAME_EXCLUDED of the integration: Home
// Assistant would run curly brackets, percent and number signs as a template, and
// control characters break file names and messages.
// eslint-disable-next-line no-control-regex -- the control characters are what it excludes
const NAME_EXCLUDED = /[{}%#\u0000-\u001f\u007f-\u009f]/g;

// A player name as clean_name of the integration makes it: without those characters, at
// most 20 characters long, counted as Python counts them, by code point, so that an emoji
// is never cut in half, and trimmed, also where the cut leaves a space at the end.
export const cleanName = (name) =>
  Array.from(String(name ?? "").replace(NAME_EXCLUDED, "").trim())
    .slice(0, LOBBY_LIMITS.name)
    .join("")
    .trimEnd();

// Names are the same player regardless of upper and lower case, as _key of the
// integration compares them, case-folded: the lower case of the upper case of the lower
// case folds Weiß, WEISS and WEIẞ into one name, as Python's casefold does. The tests of
// both read their cases from tests/fixtures/name_keys.json.
export const nameKey = (name) => cleanName(name).toLowerCase().toUpperCase().toLowerCase();

// The person each player is linked to, with the picture and whether they are home.
export function personLinks(hass, profiles) {
  const links = new Map();
  const players = Array.isArray(profiles?.attributes?.players) ? profiles.attributes.players : [];
  for (const player of players) {
    if (!named(player?.name) || !named(player.person)) continue;
    const state = hass?.states?.[player.person];
    links.set(nameKey(player.name), {
      person: player.person,
      picture: pictureUrl(state?.attributes?.entity_picture, hass),
      home: state?.state === "home",
    });
  }
  return links;
}

// Board status ----------------------------------------------------------------

// Whether a visit takes no further dart by hand: it has its three, a dart of it went bust, or
// the game says that it is complete, as with the dart that wins the leg and the one that picks a
// number in Killer. None after it counts.
export const visitBust = (stateOf) => ["practice", "drill"].some((name) => stateOf(name)?.attributes?.bust === true);
export function visitOver(stateOf) {
  const { moments, visit_id: visit } = stateOf("practice")?.attributes ?? {};
  const told = Array.isArray(moments) && moments.some((fact) => fact?.type === "visit" && fact.visit === visit);
  return told || visitThrows(stateOf("visit")).length >= 3 || visitBust(stateOf);
}

// What the status says while a game goes on; it keeps the width of the longest.
export const PLAY_STATUSES = ["status_ready", "status_full", "status_takeout", "status_hand"];
// The same on a dartboard without Autodarts.
export const MANUAL_STATUSES = ["status_manual", "status_manual_full"];
// What the status says while the board reports an error.
export const ERROR_STATUSES = ["status_error", "status_calibration_failed"];

export function boardStatus(stateOf) {
  const on = (name) => stateOf(name)?.state === "on";
  const connected = stateOf("connected");
  const detection = stateOf("detection")?.state;
  const status = String(stateOf("status")?.state || "").toLowerCase();
  // A dartboard without Autodarts waits for darts entered by hand; three make a visit, or a bust.
  if (status === "manual") {
    return visitOver(stateOf) ? ["takeout", "status_manual_full"] : ["ready", "status_manual"];
  }
  if (!connected || connected.state !== "on" || status === "offline") return ["offline", "status_offline"];
  if (on("calibrating") || status === "calibrating") return ["calibrating", "status_calibrating"];
  // An error of the board comes before everything it says of its cameras and its darts,
  // with its reason where the integration knows it.
  if (status === "error") {
    const failed = stateOf("status").attributes?.reason === "calibration_failed";
    return ["problem", failed ? "status_calibration_failed" : "status_error"];
  }
  if (on("cameraProblem")) return ["problem", "status_problem"];
  if (status === "starting") return ["stopped", "status_starting"];
  if (status === "stopping") return ["stopped", "status_stopping"];
  if (detection === "off" || status === "stopped") return ["stopped", "status_stopped"];
  if (status.includes("takeout") || on("takeoutPartial")) return ["takeout", "status_takeout"];
  if (on("hand")) return ["takeout", "status_hand"];
  if (Number(stateOf("numThrows")?.state) >= 3) return ["takeout", "status_full"];
  // Ready is only a board that says so, or one whose status sensor is switched off while
  // its detection runs: a status that the integration doesn't know yet promises nothing.
  return ["", "throw"].includes(status) ? ["ready", "status_ready"] : ["unknown", "status_unknown"];
}

// How long the takeout stays on the status after the board last read it. A hand at the
// board that the cameras see and lose several times a second would switch the screen
// between "Ready" and the takeout as often, and the scoreboard would jump with it; the
// takeout shows at once, and "Ready" only once the board read no takeout for so long.
const TAKEOUT_HOLD_MS = 1500;
const HELD_STATUSES = ["status_takeout", "status_hand", "status_full"];

// The status to show at the time now, after the status shown before (hold): what the board
// reads, or the takeout still, with the milliseconds it stays (wait). A takeout read keeps
// its time (seen), from which the hold counts.
export function holdStatus(hold, read, now) {
  const seen = HELD_STATUSES.includes(read[1]) ? now : (hold?.seen ?? -Infinity);
  const holding = hold && HELD_STATUSES.includes(hold.status[1]) && read[1] === "status_ready";
  const wait = holding ? seen + TAKEOUT_HOLD_MS - now : 0;
  return wait > 0 ? { status: hold.status, seen, wait } : { status: read, seen, wait: 0 };
}

// Whether detection runs: the detection switch tells, or without it the board status.
export function detectionRunning(stateOf, status) {
  const detection = stateOf("detection");
  return detection ? detection.state === "on" : !["stopped", "offline"].includes(status);
}
