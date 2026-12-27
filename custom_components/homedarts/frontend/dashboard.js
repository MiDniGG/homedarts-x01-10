/*
 * The dashboard strategy "custom:homedarts": a complete dashboard with live, scoreboard,
 * training, players and board views for every board, and "custom:homedarts-dashboard", the same
 * for a dashboard that is added now. Home Assistant offers no form for a strategy, so it brings
 * its own editor element.
 */

import { language, translate } from "./texts.js";
import {
  bySeat,
  cameraEntities,
  CARD_TYPE,
  DOUBLES_TYPE,
  entityIndex,
  homedartsDevices,
  knownDevice,
  LEADERBOARD_TYPE,
  NEW_STRATEGY_ELEMENT,
  PLAYERS_TYPE,
  SCOREBOARD_TYPE,
  STATUS_TYPE,
  STRATEGY_EDITOR_TYPE,
  STRATEGY_ELEMENT,
  TRAINING_TYPE,
} from "./entities.js";
import { loadForm } from "./page.js";
import { STRATEGY_HELPERS, STRATEGY_LABELS, strategyForm } from "./editors.js";
import { looksSoon } from "./looks.js";

const SETTING_KEYS = [
  "switch.auto_calibrate_on_start",
  "switch.auto_calibrate",
  "switch.auto_distortion",
  "select.standby_minutes",
  "switch.free_stuck_takeout",
];

// The settings of the next game, grouped as players look for them. The new game screen asks
// for the usual ones, so the view keeps the rest in reach, and shows what fits the players.
const GAME_KEYS = [
  "select.practice_game",
  "number.practice_players",
  "number.practice_legs",
  "number.practice_sets",
  "switch.practice_bull_off",
  "switch.practice_bull_off_distance",
  "switch.practice_teams",
  "button.practice_new_leg",
  "button.practice_new_match",
];

const X01_KEYS = [
  "select.practice_in_mode",
  "select.practice_out_mode",
  "select.practice_bull_mode",
  "number.practice_max_rounds",
  "number.practice_max_players",
  "switch.practice_personal_routes",
];

const SINGLE_GAME_KEYS = [
  "switch.practice_three_in_a_bed",
  "select.practice_golf_holes",
  "number.practice_count_up_rounds",
  "switch.practice_bermuda_halve_on_miss",
  "switch.practice_last_round",
  "select.practice_round_the_world_order",
  "number.practice_gotcha_target",
];

const BOT_KEYS = [
  "select.practice_bot",
  "select.practice_bot_mood",
  "number.practice_bot_level",
  "number.practice_bot_delay",
  "switch.practice_manual_entry",
];

// The settings of the next tournament and its buttons; the sensor gets a tile. A row that
// only some formats have shows with those.
const TOURNAMENT_KEYS = [
  "select.tournament_format",
  "select.tournament_game",
  "text.tournament_players",
  "number.tournament_groups",
  "number.tournament_advance",
  "number.tournament_best_of",
  "number.tournament_win_points",
  "number.tournament_draw_points",
  "number.tournament_loss_points",
  "switch.tournament_third_place",
  "switch.tournament_random_draw",
  "number.tournament_pause",
  "number.tournament_summary",
  "button.tournament_start",
  "button.tournament_next_match",
  "button.tournament_stop",
];
const TABLES = ["round_robin", "groups_knockout"];
const FORMATS_OF = {
  "number.tournament_groups": ["groups_knockout"],
  "number.tournament_advance": ["groups_knockout"],
  "number.tournament_win_points": TABLES,
  "number.tournament_draw_points": TABLES,
  "number.tournament_loss_points": TABLES,
  "switch.tournament_third_place": ["knockout", "groups_knockout"],
};

// A name pattern such as "Practice {name}" or "{name} de la partie" that finds the {name}.
function namePattern(text) {
  const escape = (part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const [before, after = ""] = text.split("{name}");
  return new RegExp(`^${escape(before)}(.+)${escape(after)}$`, "i");
}

// An entity's name without its board and without the section it sits in, so
// "Autodarts Board Practice players" reads "Players" under "Practice", and
// "Joueurs de la partie" reads "Joueurs" under "Partie".
function rowName(hass, entityId, board, section) {
  let name = hass?.states?.[entityId]?.attributes?.friendly_name;
  if (typeof name !== "string") return null;
  if (board && name.toLowerCase().startsWith(`${board.toLowerCase()} `)) name = name.slice(board.length + 1);
  // The section's name pattern, such as namePattern("Practice {name}").
  name = (section?.exec(name)?.[1] ?? name).trim();
  return name ? name[0].toUpperCase() + name.slice(1) : null;
}

// The power and the light of a board, in this order, as its options name them: those that
// are set and still exist, as a removed entity would leave a tile that only says so.
const CONTROL_KEYS = ["power", "light"];

// What the views of one board share: its entities, their rows, the view names and the
// power and the light that its options name.
function boardContext(hass, t, deviceId, number, count, own = {}) {
  const index = entityIndex(hass, deviceId);
  const id = (key) => index[key]?.[0];
  const device = hass.devices?.[deviceId];
  const name = device?.name_by_user || device?.name || "HomeDarts";
  // Rows and graphs name their entities briefly, the board is the view's. A section such as
  // "practice" leaves out what the names of its entities share, after "practice_entity".
  const patterns = {};
  const row = (entity, section) => {
    const pattern = section && (patterns[section] ??= namePattern(t(`${section}_entity`)));
    const text = rowName(hass, entity, name, pattern);
    if (!text) return entity;
    // The game select is the practice section itself.
    return { entity, name: section && text.toLowerCase() === t(section).toLowerCase() ? t("practice_game_row") : text };
  };
  return {
    t,
    index,
    id,
    // The entities of a key that each player has one of, by seat.
    seats: (key) => bySeat(hass, index[key]),
    // The state of an entity of the board by its key.
    state: (key) => hass.states?.[id(key)],
    // The board's cameras with their entities, and the address of its Board Manager.
    cameras: () => cameraEntities(hass, index),
    url: device?.configuration_url,
    row,
    rows: (keys, section) => keys.map(id).filter(Boolean).map((entity) => row(entity, section)),
    // Several boards get their own set of views.
    suffix: count > 1 ? ` · ${name}` : "",
    slug: count > 1 ? `-${number + 1}` : "",
    card: (type, options = {}) => ({ type: `custom:${type}`, device_id: deviceId, ...options }),
    controls: CONTROL_KEYS.map((key) => own[key]).filter((entity) => typeof entity === "string" && hass.states?.[entity]),
  };
}

const FULL = { grid_options: { columns: "full" } };
// A tile as wide as its section, so that long names such as the detection's correction
// rate stay whole on every screen.
const tile = (row) => ({ type: "tile", ...FULL, ...(typeof row === "string" ? { entity: row } : row) });

// The view of the board's scoreboard on this dashboard.
const scoreboardPath = (board) => `scoreboard${board.slug}`;

// The live card alone, so the board and the game stay in sight on every screen. It is the
// first view of the dashboard, so its button leads to the new game screen of the scoreboard.
// Below the entities chosen in the dashboard's settings, such as the board's power: a
// tap switches what can be switched.
const SWITCHED = new Set(["switch", "light", "fan", "input_boolean"]);
function liveDashboardView(board, entities = []) {
  const tiles = entities.map((entity) =>
    tile(SWITCHED.has(entity.split(".")[0]) ? { entity, tap_action: { action: "toggle" } } : entity)
  );
  return {
    title: `${board.t("view_live")}${board.suffix}`,
    path: `live${board.slug}`,
    icon: "mdi:bullseye-arrow",
    type: "sections",
    max_columns: 2,
    sections: [{ type: "grid", column_span: 2, cards: [...tiles, board.card(CARD_TYPE, { ...FULL, scoreboard_path: scoreboardPath(board) })] }],
  };
}

// A row of an entities card that shows while the condition holds; without the entity that
// the condition reads, always.
const rowWhile = (row, entity, condition) =>
  entity
    ? { type: "conditional", conditions: [{ ...condition, entity }], row: typeof row === "string" ? { entity: row } : row }
    : row;

// The settings of the games in a view of their own beside the live view: first the way to a
// new game, then what the next one starts with, and last what is rarely changed.
function gamesDashboardView(board) {
  const { t, id, rows } = board;
  // A row for every player of the next game: more seats only make the list long.
  const seats = (key) =>
    board
      .seats(key)
      .map((entity, seat) =>
        rowWhile(board.row(entity, "practice"), id("number.practice_players"), { condition: "numeric_state", above: seat })
      );
  const block = (heading, icon, entities, before = []) =>
    entities.length
      ? [{ type: "grid", cards: [{ type: "heading", heading: t(heading), icon }, ...before, { type: "entities", entities }] }]
      : [];
  const game = rows(GAME_KEYS, "practice");
  const tournament = TOURNAMENT_KEYS.filter(id).map((key) => {
    const row = board.row(id(key), "tournament");
    return FORMATS_OF[key]
      ? rowWhile(row, id("select.tournament_format"), { condition: "state", state: FORMATS_OF[key] })
      : row;
  });
  const stage = id("sensor.tournament");
  const start = [
    { type: "markdown", content: t("settings_intro"), text_only: true },
    {
      type: "button",
      ...FULL,
      name: t("lobby_open"),
      icon: "mdi:play-circle-outline",
      show_state: false,
      icon_height: "32px",
      tap_action: { action: "navigate", navigation_path: scoreboardPath(board) },
    },
  ];
  // The In and Out mode of every player, seat by seat, beside the start scores.
  const ins = seats("select.practice_player_in_mode");
  const outs = seats("select.practice_player_out_mode");
  const modes = ins.flatMap((row, seat) => [row, outs[seat]]).filter(Boolean);
  const sections = [
    // The players' names stand right below their number.
    ...block("settings_game", "mdi:account-group-outline", game.length ? [...game, ...seats("text.practice_player")] : [], start),
    ...block("settings_x01", "mdi:numeric", [...rows(X01_KEYS, "practice"), ...seats("number.practice_start"), ...modes]),
    ...block("settings_tournament", "mdi:tournament", tournament, stage ? [tile(stage)] : []),
    ...block("settings_single", "mdi:cards-outline", rows(SINGLE_GAME_KEYS, "practice")),
    ...block("settings_bot", "mdi:robot-outline", rows(BOT_KEYS, "practice")),
  ];
  if (!sections.length) return null;
  return {
    title: `${t("view_games")}${board.suffix}`,
    path: `games${board.slug}`,
    icon: "mdi:tune-variant",
    type: "sections",
    max_columns: 3,
    // The groups differ in height: the next one fills the room below a short one.
    dense_section_placement: true,
    sections,
  };
}

// Options of the scoreboard view that the dashboard's own settings may set.
const STRATEGY_SCOREBOARD = [
  "caller",
  "caller_voice",
  "caller_volume",
  "call_match",
  "call_sayings",
  "call_show",
  "call_darts",
  "call_route",
  "call_target",
  "moments",
  "moment_rules",
  "moments_screen",
  "moments_sound",
  "tricks",
  "teasing",
  "tension",
  "replay",
  "keypad",
  "corrections",
  "idle",
  "lobby_games",
  "idle_panels",
  "fullscreen_button",
  "sound_button",
  "keep_awake",
  "visit_on_top",
  "caller_pack_only",
  "takeout_button",
];

// What the scoreboard of a dashboard that is added now has from the start: the button of the
// caller, who is silent until somebody taps it.
const NEW_SCOREBOARD = { caller: true };

// The look of the scoreboard, and the settings that each look has under a key of its own.
const LOOK_OPTION = /^skin(?:_[a-z][a-z0-9-]*)?$/;

// The options set in the dashboard's settings, without the empty ones.
function scoreboardOptions(config) {
  const chosen = config?.scoreboard && typeof config.scoreboard === "object" ? config.scoreboard : {};
  const set = (value) => value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && !value.length);
  const known = [...STRATEGY_SCOREBOARD, ...Object.keys(chosen).filter((key) => LOOK_OPTION.test(key))];
  return Object.fromEntries(known.filter((key) => set(chosen[key])).map((key) => [key, chosen[key]]));
}

// The scoreboard fills the screen of a tablet or TV at the board, with the options of
// the dashboard's settings: the dashboard stays automatic, so later releases reach it.
function scoreboardDashboardView(board, options = {}) {
  return {
    title: `${board.t("view_scoreboard")}${board.suffix}`,
    path: scoreboardPath(board),
    icon: "mdi:scoreboard-outline",
    panel: true,
    cards: [board.card(SCOREBOARD_TYPE, { full_height: true, ...options })],
  };
}

// Options of the overlay view that the dashboard's own settings may set.
const STRATEGY_OVERLAY = ["overlay", "overlay_layout", "overlay_color"];

// The overlay options set in the dashboard's settings, without the empty ones.
function overlayOptions(config) {
  const chosen = config?.overlay_view && typeof config.overlay_view === "object" ? config.overlay_view : {};
  return Object.fromEntries(
    STRATEGY_OVERLAY.filter((key) => typeof chosen[key] === "string" && chosen[key]).map((key) => [key, chosen[key]])
  );
}

// The scoreboard as the overlay of a stream, for a browser source of OBS: a view that
// the tabs leave out, at the address of the dashboard with /overlay at its end. It is
// see-through and lies along the bottom of the picture unless the settings say otherwise.
function overlayDashboardView(board, options = {}) {
  return {
    title: `${board.t("view_overlay")}${board.suffix}`,
    path: `overlay${board.slug}`,
    icon: "mdi:video-outline",
    subview: true,
    panel: true,
    cards: [board.card(SCOREBOARD_TYPE, { overlay: "transparent", ...options })],
  };
}

// The second screen: nothing but the big moments, for a TV beside the tablet at the board. A
// view that the tabs leave out as well, at the address of the dashboard with /show at its end.
// Whoever keeps the tablet calm wants them there, so of its settings only these count.
function showDashboardView(board, { moment_rules: rules, moments_sound: sound, tricks, teasing, tension, replay } = {}) {
  const wanted = { moment_rules: rules, moments_sound: sound, tricks, teasing, tension, replay };
  const own = Object.fromEntries(Object.entries(wanted).filter(([, value]) => value !== undefined));
  return {
    title: `${board.t("view_show")}${board.suffix}`,
    path: `show${board.slug}`,
    icon: "mdi:party-popper",
    subview: true,
    panel: true,
    cards: [board.card(SCOREBOARD_TYPE, { full_height: true, show_only: true, ...own })],
  };
}

// Goals, graphs of darts, averages and practice legs, and the training settings.
function trainingTrends(board) {
  const { t, id, rows } = board;
  const bars = (title, key) => ({
    type: "statistics-graph",
    title,
    entities: rows([key]),
    stat_types: ["change"],
    period: "day",
    chart_type: "bar",
    days_to_show: 30,
  });
  const week = (title, entities) => ({ type: "history-graph", title, entities, hours_to_show: 168 });
  const trends = [];
  const goals = rows(["number.training_daily_goal", "sensor.darts_today", "sensor.training_streak", "sensor.personal_best"]);
  if (goals.length) trends.push({ type: "entities", title: t("goals_and_bests"), entities: goals });
  if (id("sensor.training_darts")) trends.push(bars(t("darts_per_day"), "sensor.training_darts"));
  if (id("sensor.training_average")) trends.push(week(t("average_trend"), rows(["sensor.training_average"])));
  if (id("sensor.practice_legs_played")) trends.push(bars(t("practice_legs_per_day"), "sensor.practice_legs_played"));
  const practice = rows([
    "sensor.practice_first_9_average",
    "sensor.practice_checkout_rate",
    "sensor.practice_doubles_rate",
  ]);
  if (practice.length) trends.push(week(t("practice_trend"), practice));
  const settings = rows(["switch.training_auto_start", "number.training_idle_timeout"]);
  if (settings.length) trends.push({ type: "entities", title: t("training_settings"), entities: settings });
  return trends;
}

function trainingDashboardView(board) {
  const trends = trainingTrends(board);
  return {
    title: `${board.t("view_training")}${board.suffix}`,
    path: `training${board.slug}`,
    icon: "mdi:chart-box-outline",
    type: "sections",
    max_columns: 2,
    sections: [
      { type: "grid", column_span: 2, cards: [board.card(TRAINING_TYPE, { ...FULL, scoreboard_path: scoreboardPath(board) })] },
      ...(board.id("sensor.favourite_double")
        ? [{ type: "grid", column_span: 2, cards: [board.card(DOUBLES_TYPE, FULL)] }]
        : []),
      ...(trends.length ? [{ type: "grid", column_span: 2, cards: trends }] : []),
    ],
  };
}

// The players and their records. The view is there before the first game, as the dashboard is
// built once: a view that came with the first profile would show only after a reload.
function playersDashboardView(board) {
  if (!board.id("sensor.player_profiles")) return null;
  return {
    title: `${board.t("view_players")}${board.suffix}`,
    path: `players${board.slug}`,
    icon: "mdi:account-group",
    type: "sections",
    max_columns: 2,
    sections: [
      { type: "grid", column_span: 2, cards: [board.card(PLAYERS_TYPE, FULL)] },
      { type: "grid", column_span: 2, cards: [board.card(LEADERBOARD_TYPE, FULL)] },
    ],
  };
}

// The settings a board has. One it lacks, such as Automatic recalibration on Board Manager
// 2.1, shows unavailable while the board is connected. On a board that is away every setting
// does, which says nothing about the board, so their rows stay.
function boardSettings(board) {
  const connected = board.state("binary_sensor.local_connected")?.state === "on";
  return SETTING_KEYS.filter((key) => !connected || board.state(key)?.state !== "unavailable");
}

// The quality of the detection: the share of corrected darts, and on Board Manager 2 the
// calibration the board reports.
const QUALITY_KEYS = ["sensor.correction_rate", "binary_sensor.calibration_problem", "sensor.calibration_error"];

// The power and the light of the board as tiles above the status card, each with its toggle
// beside its name; a tile with a feature inline takes the width of the section anyway.
const controlTiles = (board) =>
  board.controls.map((entity) => tile({ entity, features: [{ type: "toggle" }], features_position: "inline" }));

// The power and the light that the options of the board name, the status card, the board
// settings, the software update and the detection quality; a dartboard without Autodarts
// has only the power and the light, and no such view without them.
function boardDashboardView(board) {
  const controls = controlTiles(board);
  const view = {
    title: `${board.t("view_board")}${board.suffix}`,
    path: `board${board.slug}`,
    // The state of the board, not Home Assistant's cog of Settings beside the game settings.
    icon: "mdi:heart-pulse",
    type: "sections",
    max_columns: 2,
  };
  if (board.state("sensor.local_status")?.state === "manual") {
    return controls.length ? { ...view, sections: [{ type: "grid", cards: controls }] } : null;
  }
  const settings = board.rows(boardSettings(board));
  const maintenance = [{ type: "heading", heading: board.t("board_settings") }];
  if (settings.length) maintenance.push({ type: "entities", entities: settings });
  maintenance.push(...board.rows(["update.board_software", ...QUALITY_KEYS]).map(tile));
  return {
    ...view,
    sections: [
      { type: "grid", cards: [...controls, board.card(STATUS_TYPE, FULL)] },
      ...(maintenance.length > 1 ? [{ type: "grid", cards: maintenance }] : []),
    ],
  };
}

// The settings of the cameras and the detection the board takes from Home Assistant; the
// Board Manager's own pages hold the rest, such as the resolution and the frame rate.
const CAMERA_SETTING_KEYS = [
  "switch.auto_calibrate_on_start",
  "switch.auto_calibrate",
  "switch.auto_distortion",
  "button.calibrate",
  "button.restart",
  "button.start_streams",
  "button.stop_streams",
];

// The live picture of every camera beside its settings, for a board with cameras. The
// camera entities start disabled: until one is enabled, the view says where.
function camerasDashboardView(board) {
  const cameras = board.cameras();
  if (board.state("sensor.local_status")?.state === "manual" || !cameras.length) return null;
  const { t } = board;
  const pictures = cameras
    .filter((camera) => camera.image)
    .map((camera) => ({
      type: "picture-entity",
      entity: camera.image,
      name: `${t("camera")} ${camera.number}`,
      camera_view: "live",
      show_state: false,
    }));
  // A switch the board doesn't have stays out, as in the board view; the buttons, and each
  // camera's frame rate and calibration, follow.
  const switches = boardSettings(board).filter((key) => CAMERA_SETTING_KEYS.includes(key));
  const buttons = CAMERA_SETTING_KEYS.filter((key) => key.startsWith("button."));
  const own = cameras.flatMap((camera) => [camera.fps, camera.calibrate].filter(Boolean)).map((entity) => board.row(entity));
  const open = { action: "url", url_path: board.url };
  const settings = [
    { type: "heading", heading: t("camera_settings") },
    { type: "entities", entities: [...board.rows(switches), ...board.rows(buttons), ...own] },
    ...(board.url ? [{ type: "button", ...FULL, name: t("board_manager_open"), icon: "mdi:open-in-new", tap_action: open }] : []),
  ];
  return {
    title: `${t("view_cameras")}${board.suffix}`,
    path: `cameras${board.slug}`,
    icon: "mdi:cctv",
    type: "sections",
    max_columns: 2,
    sections: [
      { type: "grid", column_span: 2, cards: pictures.length ? pictures : [{ type: "markdown", content: t("cameras_disabled") }] },
      { type: "grid", column_span: 2, cards: settings },
    ],
  };
}

// The boards of the dashboard: the chosen one or all. A board removed since the dashboard
// was set up must not leave views without entities.
const strategyDevices = (hass, config) =>
  (config.device_id ? [config.device_id] : homedartsDevices(hass)).filter((id) => knownDevice(hass, id));

// The power and the light that the options of each board name, by device. They are not in
// the states that the dashboard gets, so the integration tells them. Without its answer, as
// from a release before them, the views are those of a board without them.
export async function boardControls(hass, config) {
  if (typeof hass.callWS !== "function") return {};
  const devices = strategyDevices(hass, config);
  const answers = await Promise.all(
    devices.map((device_id) => hass.callWS({ type: "homedarts/controls", device_id }).catch(() => ({})))
  );
  return Object.fromEntries(devices.map((device, number) => [device, answers[number]]));
}

// A complete dashboard for every board: live play, the scoreboard, training, players and
// maintenance; `controls` holds the power and the light of each board by device, `starts` what the
// scoreboard has where the settings say nothing.
export function dashboardStrategy(hass, config = {}, controls = {}, starts = {}) {
  const t = (key) => translate(hass, key);
  const title = config.title || "HomeDarts";
  const devices = strategyDevices(hass, config);
  if (!devices.length) {
    const content = t(config.device_id ? "strategy_board_missing" : "strategy_no_board");
    return { title, views: [{ title: "HomeDarts", cards: [{ type: "markdown", content }] }] };
  }
  const chosen = scoreboardOptions(config);
  const options = { ...starts, ...chosen };
  // The button says once what it is for where nobody has chosen it.
  const tip = starts.caller && chosen.caller === undefined ? { caller_tip: true } : {};
  const overlay = overlayOptions(config);
  const theme = config.theme && typeof config.theme === "string" ? { theme: config.theme } : {};
  const live = Array.isArray(config.live_entities)
    ? config.live_entities.filter((entity) => typeof entity === "string" && entity.includes("."))
    : [];
  const views = devices.flatMap((deviceId, number) => {
    const board = boardContext(hass, t, deviceId, number, devices.length, controls[deviceId]);
    const tabs = [
      liveDashboardView(board, live),
      scoreboardDashboardView(board, { ...options, ...tip }),
      trainingDashboardView(board),
      playersDashboardView(board),
      gamesDashboardView(board),
      boardDashboardView(board),
      camerasDashboardView(board),
    ].filter(Boolean);
    // The theme dresses the views with a tab; the overlay and the second screen have looks
    // of their own.
    return [...tabs.map((view) => ({ ...view, ...theme })), overlayDashboardView(board, overlay), showDashboardView(board, options)];
  });
  return { title, views };
}

// Elements ------------------------------------------------------------------

// The strategy and its editor, for the registry that Home Assistant uses.
export function strategyElements(Base) {
  // The editor of the dashboard strategy: the board, the title and the scoreboard view.
  class AutodartsStrategyEditor extends Base {
    setConfig(config) {
      this._config = { ...config };
      this._render();
    }

    set hass(hass) {
      this._hass = hass;
      this._render();
    }

    connectedCallback() {
      if (customElements.get("ha-form")) this._render();
      else customElements.whenDefined("ha-form").then(() => this._render());
    }

    _render() {
      if (!this._hass || !this._config || !customElements.get("ha-form")) return;
      if (!this._form) {
        const form = document.createElement("ha-form");
        const schema = strategyForm(this._hass);
        form.schema = schema;
        form.computeLabel = (field) => (field.name ? translate(this._hass, STRATEGY_LABELS[field.name] ?? field.name) : undefined);
        form.computeHelper = (field) =>
          STRATEGY_HELPERS[field.name] ? translate(this._hass, STRATEGY_HELPERS[field.name]) : undefined;
        this.looks?.addFields({
          form,
          schema: schema.find((field) => field.name === "scoreboard").schema,
          at: 0,
          t: (key) => translate(this._hass, key),
          lang: language(this._hass),
          config: this._config.scoreboard,
        });
        form.addEventListener("value-changed", (event) => {
          event.stopPropagation();
          const config = { ...event.detail.value };
          for (const key of ["device_id", "title", "theme", "live_entities"]) if (!config[key]?.length) delete config[key];
          // Scoreboard options left empty follow the card's defaults.
          const scoreboard = scoreboardOptions(config);
          if (Object.keys(scoreboard).length) config.scoreboard = scoreboard;
          else delete config.scoreboard;
          const overlay = overlayOptions(config);
          if (Object.keys(overlay).length) config.overlay_view = overlay;
          else delete config.overlay_view;
          this._config = config;
          this.dispatchEvent(new CustomEvent("config-changed", { bubbles: true, composed: true, detail: { config } }));
        });
        this.appendChild(form);
        this._form = form;
      }
      this._form.hass = this._hass;
      const { starts } = this;
      this._form.data = starts ? { ...this._config, scoreboard: { ...starts, ...this._config.scoreboard } } : this._config;
    }
  }

  class AutodartsDashboardStrategy extends Base {
    static async generate(config, hass) {
      return dashboardStrategy(hass, config, await boardControls(hass, config));
    }

    static async getConfigElement() {
      const [looks] = await Promise.all([looksSoon(), loadForm()]);
      return Object.assign(document.createElement(STRATEGY_EDITOR_TYPE), { looks });
    }
  }

  class NewDashboardStrategy extends AutodartsDashboardStrategy {
    static async generate(config, hass) {
      return dashboardStrategy(hass, config, await boardControls(hass, config), NEW_SCOREBOARD);
    }

    static async getConfigElement() {
      return Object.assign(await super.getConfigElement(), { starts: NEW_SCOREBOARD });
    }
  }

  return {
    [STRATEGY_ELEMENT]: AutodartsDashboardStrategy,
    [NEW_STRATEGY_ELEMENT]: NewDashboardStrategy,
    [STRATEGY_EDITOR_TYPE]: AutodartsStrategyEditor,
  };
}
