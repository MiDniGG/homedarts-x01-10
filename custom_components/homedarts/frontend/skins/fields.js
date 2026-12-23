/*
 * The looks in the editors of the scoreboard and of the automatic dashboard: which one, and
 * below it the settings of the chosen one, for the forms of Home Assistant.
 */

import { wordsOf } from "./settings.js";

// A number with more steps than this gets a slider in place of a box.
const SLIDER_STEPS = 20;

const SELECTORS = {
  select: ({ values }, words) => ({
    select: { mode: "dropdown", options: values.map(({ value, label }) => ({ value, label: words(label) || value })) },
  }),
  switch: () => ({ boolean: {} }),
  number: ({ min, max, step = 1, unit }) => ({
    number: {
      min,
      max,
      step,
      mode: (max - min) / step > SLIDER_STEPS ? "slider" : "box",
      ...(unit ? { unit_of_measurement: unit } : {}),
    },
  }),
  text: () => ({ text: {} }),
  color: () => ({ ui_color: {} }),
};

// Puts the looks into `schema`, a list of fields of the form, at this place. `t` gives a text
// of the cards and `lang` their language; `config` is what the form shows first.
export function addLookFields(registry, { fill }, { form, schema, at, t, lang, config }) {
  const words = (value) => wordsOf(value, lang);
  const skins = [...registry.known.values()];
  const options = [
    { value: "standard", label: t("look_standard") },
    ...skins.map((skin) => ({ value: skin.id, label: labelOf(skin, words, t, fill) })),
  ];
  const installed = options.length;
  const settings = skins
    .filter((skin) => skin.settings.length)
    .map((skin) => ({
      type: "expandable",
      name: `skin_${skin.id}`,
      label: fill(t("look_settings"), { name: words(skin.name) }),
      expanded: true,
      visible: { field: "skin", value: skin.id },
      schema: skin.settings.map((setting) => ({
        name: setting.id,
        label: words(setting.label),
        default: setting.default,
        helper: chosenByDefault(setting, words, t, fill),
        selector: SELECTORS[setting.type](setting, words),
      })),
    }));
  const look = {
    name: "skin",
    label: t("skin"),
    helper: t("skin_helper"),
    default: "standard",
    selector: { select: { mode: "dropdown", options } },
  };
  // The chosen look stays in the list when it isn't installed any more.
  const choose = (chosen) => {
    options.length = installed;
    const wanted = chosen?.skin;
    if (wanted && !options.some(({ value }) => value === wanted)) {
      options.push({ value: wanted, label: fill(t("look_missing"), { name: wanted }) });
    }
  };
  schema.splice(at, 0, look, ...settings);
  const mine = new Set([look, ...settings, ...settings.flatMap((section) => section.schema)]);
  const { computeLabel, computeHelper, assertConfig } = form;
  form.computeLabel = (field) => (mine.has(field) ? field.label : computeLabel(field));
  form.computeHelper = (field) => (mine.has(field) ? field.helper : computeHelper(field));
  if (assertConfig) {
    form.assertConfig = (chosen) => {
      choose(chosen);
      assertConfig(chosen);
    };
  }
  choose(config);
}

// A choice that nobody made shows nothing: the words below it name what holds then.
function chosenByDefault(setting, words, t, fill) {
  const standard = setting.type === "select" && setting.values.find(({ value }) => value === setting.default);
  return standard ? fill(t("default_hint"), { value: words(standard.label) || standard.value }) : undefined;
}

// The name of a look, with what is wrong with it. A form of Home Assistant can't change the
// words below a field with its value, so they stand with the name.
function labelOf(skin, words, t, fill) {
  const trouble = skin.trouble ?? (skin.failures.size ? "failed" : null);
  return trouble ? fill(t(`look_${trouble}`), { name: words(skin.name) }) : words(skin.name);
}
