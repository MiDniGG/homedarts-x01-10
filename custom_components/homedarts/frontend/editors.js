/*
 * The visual editors of the cards and of the strategy, as forms of Home Assistant.
 */

import { fill, pageHass, pageText, translate } from "./texts.js";
import {
  DEFAULTS,
  EXPORT_FORMATS,
  HEAT_MODES,
  HEAT_PALETTES,
  IDLE_PANELS,
  LEADERBOARD_DEFAULTS,
  PERIODS,
  PLAYERS_DEFAULTS,
  SCOREBOARD_DEFAULTS,
  STATUS_DEFAULTS,
  TRAINING_DEFAULTS,
} from "./entities.js";
import { OVERLAY_LAYOUTS, OVERLAY_MODES } from "./page.js";
import { gameName, KNOWN_GAMES } from "./games.js";
import { profileNames } from "./players.js";
import { DART_CALLS } from "./caller.js";
import { MOMENT_KINDS, MOMENT_LEVELS, momentsOf } from "./showtime.js";

const deviceField = { name: "device_id", selector: { device: { filter: { integration: "homedarts" } } } };
const titleField = { name: "title", selector: { text: {} } };
const toggles = (names, defaults) => ({
  type: "grid",
  name: "",
  schema: names.map((name) => ({ name, selector: { boolean: {} }, default: defaults[name] })),
});
const dropdown = (name, prefix, values) => ({
  name,
  selector: {
    select: { mode: "dropdown", options: values.map((value) => ({ value, label: pageText(`${prefix}_${value}`) })) },
  },
});
// How much each kind of moment may show, as an object of its own in the options.
const momentRules = (t) => ({
  type: "expandable",
  name: "moment_rules",
  schema: MOMENT_KINDS.map((name) => ({
    name,
    selector: { select: { mode: "dropdown", options: MOMENT_LEVELS.map((value) => ({ value, label: t(`moments_${value}`) })) } },
  })),
});
// The colour picker of Home Assistant: theme colours, or any colour typed in.
const colorField = (name, defaultColor) => ({
  name,
  selector: { ui_color: defaultColor ? { default_color: defaultColor } : {} },
});
const accentField = colorField("accent_color", "primary");
// The voice pack of the caller, a folder of the media folder.
const voiceField = { name: "caller_voice", selector: { text: {} } };
const ttsField = { name: "caller_tts", selector: { entity: { filter: { domain: "tts" } } } };
// Every dart called by its points or its bed, for players who cannot see the board well.
const dartCallsField = () => dropdown("call_darts", "call_darts", DART_CALLS);
// Where the overlay of a stream lies in the picture, and the colour that a chroma key takes out.
const overlayLayoutField = () => dropdown("overlay_layout", "overlay_layout", OVERLAY_LAYOUTS);
const overlayColorField = { name: "overlay_color", selector: { text: {} } };
// Named players to pick from; any other name can be typed in.
const playerField = (helper) => ({
  name: "player",
  ...(helper ? { helper } : {}),
  selector: {
    select: {
      mode: "dropdown",
      custom_value: true,
      options: profileNames(pageHass).map((name) => ({ value: name, label: name })),
    },
  },
});

// The names of settings that have another key in the texts than in the options of a card.
const FORM_LABELS = Object.fromEntries(MOMENT_KINDS.map((kind) => [kind, `moments_${kind}`]));
const FORM_HELPERS = {
  device_id: "device_helper",
  player: "player_helper",
  accent_color: "color_helper",
  highlight_color: "highlight_color_helper",
  caller_options: "caller_options_helper",
  caller_voice: "caller_voice_helper",
  caller_tts: "caller_tts_helper",
  caller_pack_only: "caller_pack_only_helper",
  takeout_button: "takeout_button_helper",
  call_darts: "call_darts_helper",
  lobby_section: "lobby_section_helper",
  lobby_games: "lobby_games_helper",
  moments_section: "moments_section_helper",
  moments: "moments_helper",
  moment_rules: "moment_rules_helper",
  replay: "replay_helper",
  ...Object.fromEntries(MOMENT_KINDS.map((kind) => [kind, `moments_${kind}_helper`])),
  idle_section: "idle_section_helper",
  idle_panels: "idle_panels_helper",
  keypad: "keypad_helper",
  keep_awake: "keep_awake_helper",
  input_section: "input_section_helper",
  summary_seconds: "summary_seconds_helper",
  overlay_section: "overlay_section_helper",
  overlay_color: "overlay_color_helper",
  scoreboard_path: "scoreboard_path_helper",
};

// The games to offer in the editor: those of a board's practice select, or every game the card knows.
function gameOptions(hass) {
  const select = Object.values(hass?.entities || {}).find(
    (entity) => entity.platform === "homedarts" && entity.translation_key === "practice_game"
  );
  const options = hass?.states?.[select?.entity_id]?.attributes?.options;
  return (Array.isArray(options) ? options.map(String) : KNOWN_GAMES)
    .filter((game) => game !== "off")
    .map((game) => ({ value: game, label: gameName(pageText, /^\d+$/.test(game) ? Number(game) : game) }));
}

// Seconds in a box with their unit.
const secondsField = (name, min, max, defaults = SCOREBOARD_DEFAULTS) => ({
  name,
  selector: { number: { min, max, step: 1, mode: "box", unit_of_measurement: "s" } },
  default: defaults[name],
});

// Every field of a form, also those inside grids and expandable sections.
const formFields = (schema) => schema.flatMap((field) => (field.schema ? formFields(field.schema) : [field]));

// The editor form of a card: its fields in the page language, labels and help,
// and a check that sends options the form cannot show to the code editor.
export function cardForm(schema, defaults) {
  const fields = formFields(schema);
  const options = new Map(
    fields
      .filter((field) => field.selector.select && !field.selector.select.custom_value)
      .map((field) => [field.name, field.selector.select.options])
  );
  // What holds without a choice: for the big moments, settings of an earlier release say it.
  const standing = { ...defaults };
  const standardHint = (name) => {
    const standard = options.get(name)?.find((option) => option.value === standing[name]);
    return standard ? fill(pageText("default_hint"), { value: standard.label }) : undefined;
  };
  return {
    schema,
    computeLabel: (field) => (field.name ? pageText(FORM_LABELS[field.name] ?? field.name) : undefined),
    computeHelper: (field) => {
      if (field.helper) return pageText(field.helper);
      const helper = FORM_HELPERS[field.name] && pageText(FORM_HELPERS[field.name]);
      return field.name === "moments" ? `${standardHint("moments")}. ${helper}` : (helper ?? standardHint(field.name));
    },
    assertConfig: (config) => {
      if (standing.moments) standing.moments = momentsOf({ ...config, moments: undefined });
      for (const field of fields) {
        const value = config?.[field.name];
        if (value === undefined || value === null || value === "") continue;
        // YAML reads 501 as a number; the option is the text "501".
        const allowed = (item) =>
          options.get(field.name).some((option) => option.value === (typeof item === "number" ? String(item) : item));
        const valid = options.has(field.name)
          ? field.selector.select.multiple
            ? Array.isArray(value) && value.every(allowed)
            : allowed(value)
          : field.selector.boolean
            ? typeof value === "boolean"
            : !field.selector.number || Number.isFinite(value);
        if (!valid) {
          throw new Error(fill(pageText("invalid_option"), { name: field.name, value: JSON.stringify(value) }));
        }
      }
    },
  };
}

export const FORMS = {
  live: () => [
    deviceField,
    titleField,
    {
      type: "grid",
      name: "",
      schema: [
        dropdown("layout", "layout", ["auto", "horizontal", "vertical", "board"]),
        dropdown("board_style", "style", ["classic", "flat"]),
      ],
    },
    dropdown("highlight", "highlight", ["visit", "last", "none"]),
    toggles(
      [
        "blink",
        "show_markers",
        "show_numbers",
        "show_stats",
        "show_recent",
        "show_practice",
        "show_connection",
        "show_controls",
        "show_summary",
        "corrections",
        "keypad",
      ],
      DEFAULTS
    ),
    // Seconds the summary of a finished match stays; 0 until the next game starts.
    secondsField("summary_seconds", 0, 600, DEFAULTS),
    // A view of a dashboard, as Home Assistant's own cards choose one.
    { name: "scoreboard_path", selector: { navigation: {} } },
    { type: "grid", name: "", schema: [accentField, colorField("highlight_color")] },
  ],
  training: () => [
    deviceField,
    titleField,
    {
      type: "grid",
      name: "",
      schema: [
        dropdown("mode", "mode", HEAT_MODES),
        dropdown("board_style", "style", ["muted", "classic", "flat"]),
        dropdown("heatmap_palette", "palette", HEAT_PALETTES),
      ],
    },
    playerField("heatmap_player_helper"),
    {
      name: "history_size",
      selector: { number: { min: 5, max: 60, step: 1, mode: "slider" } },
      default: TRAINING_DEFAULTS.history_size,
    },
    toggles(
      [
        "show_form",
        "show_heatmap",
        "show_heatmap_controls",
        "show_stats",
        "show_bests",
        "show_top",
        "show_history",
        "show_sessions",
        "show_reset",
      ],
      TRAINING_DEFAULTS
    ),
    { name: "scoreboard_path", helper: "form_path_helper", selector: { navigation: {} } },
    accentField,
  ],
  status: () => [
    deviceField,
    titleField,
    toggles(["show_connection", "show_system", "show_cameras", "show_controls"], STATUS_DEFAULTS),
    accentField,
  ],
  scoreboard: () => [
    deviceField,
    titleField,
    toggles(
      [
        "full_height",
        "show_visit",
        "visit_on_top",
        "show_status",
        "caller",
        "show_summary",
        "fullscreen_button",
        "keep_awake",
      ],
      SCOREBOARD_DEFAULTS
    ),
    secondsField("summary_seconds", 0, 600),
    // The calls matter only with the caller on, so they wait in a closed section.
    {
      type: "expandable",
      name: "caller_options",
      flatten: true,
      schema: [
        toggles(
          ["call_scores", "call_checkouts", "call_results", "call_sounds", "call_route", "call_target"],
          SCOREBOARD_DEFAULTS
        ),
        dartCallsField(),
        voiceField,
        ttsField,
        toggles(["caller_pack_only"], SCOREBOARD_DEFAULTS),
      ],
    },
    {
      type: "expandable",
      name: "lobby_section",
      flatten: true,
      schema: [
        toggles(["lobby"], SCOREBOARD_DEFAULTS),
        { name: "lobby_games", selector: { select: { multiple: true, mode: "dropdown", options: gameOptions(pageHass) } } },
      ],
    },
    {
      type: "expandable",
      name: "idle_section",
      flatten: true,
      schema: [
        toggles(["idle"], SCOREBOARD_DEFAULTS),
        { type: "grid", name: "", schema: [secondsField("idle_after", 10, 3600), secondsField("idle_interval", 3, 120)] },
        {
          name: "idle_panels",
          selector: {
            select: {
              multiple: true,
              mode: "list",
              options: IDLE_PANELS.map((panel) => ({ value: panel, label: pageText(`idle_panel_${panel}`) })),
            },
          },
        },
      ],
    },
    // Corrections are on, the keypad off: it needs Practice manual entry anyway.
    {
      type: "expandable",
      name: "input_section",
      flatten: true,
      schema: [toggles(["corrections", "keypad", "takeout_button"], SCOREBOARD_DEFAULTS)],
    },
    {
      type: "expandable",
      name: "moments_section",
      flatten: true,
      schema: [
        dropdown("moments", "moments", MOMENT_LEVELS),
        momentRules(pageText),
        toggles(["moments_screen", "moments_sound", "tension", "replay", "show_only"], SCOREBOARD_DEFAULTS),
      ],
    },
    // The overlay of a stream is for a browser source of OBS, not for the screen at the board.
    {
      type: "expandable",
      name: "overlay_section",
      flatten: true,
      schema: [
        {
          type: "grid",
          name: "",
          schema: [dropdown("overlay", "overlay", ["off", ...OVERLAY_MODES]), overlayLayoutField()],
        },
        overlayColorField,
      ],
    },
    accentField,
  ],
  players: () => [
    deviceField,
    titleField,
    toggles(
      ["show_head_to_head", "show_matches", "show_badges", "show_locked", "show_trends", "show_spread", "export"],
      PLAYERS_DEFAULTS
    ),
    {
      name: "trend_weeks",
      selector: { number: { min: 4, max: 12, step: 1, mode: "slider" } },
      default: PLAYERS_DEFAULTS.trend_weeks,
    },
    dropdown("export_format", "export_format", EXPORT_FORMATS),
    accentField,
  ],
  leaderboard: () => [
    deviceField,
    titleField,
    {
      type: "grid",
      name: "",
      schema: [
        dropdown("period", "period", PERIODS),
        { name: "limit", selector: { number: { min: 1, max: 5, step: 1, mode: "box" } }, default: LEADERBOARD_DEFAULTS.limit },
      ],
    },
    toggles(["show_period"], LEADERBOARD_DEFAULTS),
    accentField,
  ],
  doubles: () => [deviceField, titleField, playerField(), dropdown("heatmap_palette", "palette", HEAT_PALETTES), accentField],
};

// The dashboard's settings: the board, the title and, in a section of its own, what
// the scoreboard view offers, in the page language.
export const strategyForm = (hass) => [
  deviceField,
  titleField,
  { name: "live_entities", selector: { entity: { multiple: true } } },
  {
    type: "expandable",
    name: "scoreboard",
    schema: [
      toggles(
        ["caller", "keypad", "corrections", "idle", "fullscreen_button", "keep_awake", "visit_on_top", "takeout_button"],
        SCOREBOARD_DEFAULTS
      ),
      voiceField,
      ttsField,
      toggles(["caller_pack_only"], SCOREBOARD_DEFAULTS),
      dartCallsField(),
      toggles(["call_route", "call_target"], SCOREBOARD_DEFAULTS),
      { name: "lobby_games", selector: { select: { multiple: true, mode: "dropdown", options: gameOptions(hass) } } },
      {
        name: "idle_panels",
        selector: {
          select: {
            multiple: true,
            mode: "list",
            options: IDLE_PANELS.map((panel) => ({ value: panel, label: translate(hass, `idle_panel_${panel}`) })),
          },
        },
      },
      {
        name: "moments",
        selector: {
          select: {
            mode: "dropdown",
            options: MOMENT_LEVELS.map((value) => ({ value, label: translate(hass, `moments_${value}`) })),
          },
        },
      },
      momentRules((key) => translate(hass, key)),
      toggles(["moments_screen", "moments_sound", "tension", "replay"], SCOREBOARD_DEFAULTS),
    ],
  },
  {
    type: "expandable",
    name: "overlay_view",
    schema: [
      {
        type: "grid",
        name: "",
        schema: [
          {
            name: "overlay",
            selector: {
              select: {
                mode: "dropdown",
                options: OVERLAY_MODES.map((value) => ({ value, label: translate(hass, `overlay_${value}`) })),
              },
            },
          },
          {
            name: "overlay_layout",
            selector: {
              select: {
                mode: "dropdown",
                options: OVERLAY_LAYOUTS.map((value) => ({ value, label: translate(hass, `overlay_layout_${value}`) })),
              },
            },
          },
        ],
      },
      overlayColorField,
    ],
  },
];

// Labels and help of the dashboard's settings that differ from those of the cards.
export const STRATEGY_LABELS = {
  ...FORM_LABELS,
  live_entities: "strategy_live_entities",
  scoreboard: "strategy_scoreboard",
  overlay_view: "strategy_overlay",
};
export const STRATEGY_HELPERS = {
  ...FORM_HELPERS,
  device_id: "strategy_device_helper",
  live_entities: "strategy_live_entities_helper",
  scoreboard: "strategy_scoreboard_helper",
  overlay_view: "strategy_overlay_helper",
};
