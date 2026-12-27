/*
 * The editor of a dart: the large dart tries everything on at once, three rows of choices beside
 * it, and below them what the evening does to this very dart. In a dialog over the card, for a
 * finger on a tablet, a phone and the keyboard: the choices are radio buttons. Only the choices
 * scroll: the dart, the way out and *Done* stay in sight on every screen.
 */

import { arms, at, box, circle, CREAM, INK, MOVES_CSS, oval, path, PLAIN, times, WHITE } from "./parts.js";
import { hero, HERO_CSS, HERO_FACES, HERO_HATS } from "./hero.js";

export const DRESSER_CSS = `
  ${MOVES_CSS}${HERO_CSS}
  .dresser {
    position: fixed; inset: 0; margin: auto; width: min(1180px, calc(100% - 24px)); height: min(770px, calc(100% - 24px)); max-width: none; max-height: none;
    box-sizing: border-box; padding: 0; overflow: hidden; border: 0; border-radius: 28px; background: ${INK}; color: #eef1f7; font-size: 16px; line-height: 1.4;
  }
  .dresser::backdrop { background: rgba(5, 8, 14, .7); }
  .dresser * { box-sizing: border-box; }
  .dresser form { height: 100%; display: grid; grid-template: "stage choices" minmax(0, 1fr) "stage foot" auto / 36% minmax(0, 1fr); }
  .stage { grid-area: stage; position: relative; overflow: hidden; background: color-mix(in srgb, var(--flight) 58%, ${INK}); }
  .picture > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  .shines { animation: turn 60s linear infinite; }
  .hops { animation: hops 1.5s ease-in-out infinite; }
  .hops.new { animation: lands .5s cubic-bezier(.3,1.6,.6,1), hops 1.5s .5s ease-in-out infinite; }
  @keyframes hops { 0%, 100% { transform: translateY(0) rotate(-3deg); } 50% { transform: translateY(-9px) rotate(3deg); } }
  @keyframes lands { from { transform: translateY(-16px) scale(1.1, .9); } }
  button { font: inherit; font-weight: 700; min-height: 56px; border: 0; border-radius: 16px; cursor: pointer; background: ${CREAM}; color: ${INK}; }
  .dice {
    position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); display: flex; align-items: center; gap: 12px;
    padding: 0 24px 0 18px; border-radius: 999px; white-space: nowrap;
  }
  .dice svg { width: 30px; height: 30px; }
  .close { position: absolute; z-index: 1; top: 14px; right: 14px; width: 48px; min-height: 48px; padding: 0; border-radius: 50%; background: #2a3347; color: ${CREAM}; font-size: 20px; }
  .choices { grid-area: choices; padding: 26px 34px 12px; display: grid; align-content: space-between; gap: 14px; min-width: 0; overflow: hidden auto; overscroll-behavior: contain; }
  h2 { margin: 0; padding-right: 48px; font-size: 26px; font-weight: 700; line-height: 1.2; overflow-wrap: anywhere; }
  .lead { margin: 4px 0 0; color: #b4bed0; }
  fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
  :is(legend, h3) { margin: 0 0 8px; padding: 0; font-size: 16px; font-weight: 650; }
  .row { display: grid; grid-template-columns: repeat(8, minmax(0, 76px)); justify-content: space-between; gap: 8px; }
  .pick { position: relative; aspect-ratio: 1; min-width: 0; cursor: pointer; }
  .pick input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
  .pick span { display: block; height: 100%; border: 3px solid transparent; border-radius: 50%; background: #2a3347; }
  .pick span svg { display: block; width: 100%; height: 100%; border-radius: 50%; overflow: hidden; }
  .pick input:checked + span { border-color: ${CREAM}; box-shadow: 0 0 0 4px var(--flight); }
  .pick input:focus-visible + span, button:focus-visible { outline: 3px solid #9bdcff; outline-offset: 4px; }
  .lives { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 0; padding: 0; list-style: none; }
  .lives li { display: grid; grid-template-columns: 78px minmax(0, 1fr); align-items: center; gap: 8px; font-size: 14px; line-height: 1.3; color: #b4bed0; }
  .lives svg { width: 78px; height: 112px; overflow: visible; }
  .foot { grid-area: foot; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px 16px; padding: 12px 34px 24px; }
  .foot button { padding: 0 34px; font-size: 18px; }
  .foot .first { padding: 0 4px; background: none; color: #b4bed0; font-weight: 500; font-size: 16px; text-decoration: underline; text-underline-offset: 4px; }
  .wrong { margin: 0; flex: 1 1 100%; color: #ffb4ab; }
  .wrong:empty { display: none; }
  @media (max-width: 1100px) { .lives { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 860px) and (min-height: 501px) {
    .dresser { height: min(1040px, calc(100% - 24px)); border-radius: 20px; }
    .dresser form { grid-template: "stage" 232px "choices" minmax(0, 1fr) "foot" auto / minmax(0, 1fr); }
    .choices { padding: 18px 20px 8px; gap: 16px; }
    h2 { padding: 0; }
    .foot { padding: 10px 20px 16px; }
    /* The dice beside the dart, not over it. */
    .dice { left: auto; right: 14px; bottom: 14px; transform: none; min-height: 48px; padding: 0 16px 0 12px; }
  }
  @media (max-width: 600px) {
    .row { grid-template-columns: repeat(4, minmax(0, 76px)); }
    .picture > svg { left: -20%; }
    .lives li { grid-template-columns: 62px minmax(0, 1fr); }
    .lives svg { width: 62px; height: 90px; }
  }
  /* A phone on its side. */
  @media (max-height: 500px) {
    .choices { padding: 12px 20px 8px; gap: 12px; }
    .dice { bottom: 10px; min-height: 48px; padding: 0 16px 0 12px; }
    .close { top: 8px; right: 8px; }
    .foot { padding: 6px 20px 10px; }
    .foot button { min-height: 48px; }
  }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
`;

const sketch = (view, what) =>
  `<svg viewBox="${view}" fill="none" stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${what}</svg>`;
const DIE = sketch("-16 -16 32 32", box(-13, -13, 26, 26, 6, WHITE, 'stroke-width="3"') + [[-6, -6], [6, -6], [0, 0], [-6, 6], [6, 6]].map(([x, y]) => circle(x, y, 2.4, INK, PLAIN)).join(""));
const shines = `<g class="shines">${times(14, (index) => `<path d="M0 0L-160 -1460H160Z" fill="#fff" opacity=".13" ${PLAIN} transform="rotate(${(index * 360) / 14})"/>`)}</g>`;
const PICKS = {
  color: (color) => sketch("-38 -38 76 76", circle(0, 0, 26, color, PLAIN)),
  face: (one) => sketch("-22 -24 44 44", circle(0, 0, 30, CREAM, PLAIN) + at(0, -4, HERO_FACES[one])),
  hat: (one) => sketch("-34 -34 68 68", circle(0, 0, 50, "#34405a", PLAIN) + path("M-10 44V14Q-10 6 0 6T10 14V44", CREAM) + at(0, 9, HERO_HATS[one], 0, 1.2)),
};

const LIVES = { hot: { now: ["hot"] }, plaster: { now: ["plaster"] }, sleepy: { now: ["sleepy"] }, cape: { earned: ["cape"] } };

// What there is to wear, in the order of darts.py: tests/fixtures/darts.json holds both together.
export const TO_WEAR = {
  color: ["#e5383b", "#ff8a3d", "#ffc21a", "#2a9d5b", "#12a5a5", "#3a86ff", "#8b5cf6", "#ff6fae"],
  face: ["happy", "cool", "cheeky", "starry", "grumpy", "moustache", "amazed", "cyclops"],
  hat: ["none", "cap", "wool", "crown", "cowboy", "propeller", "chef", "viking"],
};
const PARTS = Object.keys(TO_WEAR);

// The dialog in the shadow root of `host` for the dart of `name`: `look` has what the player chose of it and the
// first one, without that. `save` gets the choice, only the parts that somebody really chose, and only if it is a new one.
export function dresser(host, { name, look, t, escapeHtml, fill, styles, save }) {
  const text = (key) => escapeHtml(fill(t(`dress_${key}`), { name }));
  let own = { ...look.own };
  const word = (part, one) => text(part === "color" ? `color_${TO_WEAR.color.indexOf(one)}` : one);
  const row = (part) =>
    `<fieldset><legend>${text(part)}</legend><div class="row">${TO_WEAR[part]
      .map((one) => `<label class="pick" title="${word(part, one)}"><input type="radio" name="${part}" value="${one}" aria-label="${word(part, one)}"><span>${PICKS[part](one)}</span></label>`)
      .join("")}</div></fieldset>`;
  host.shadowRoot.innerHTML =
    `<style>${styles(DRESSER_CSS)}</style><dialog class="dresser" aria-labelledby="dresser-title"><form method="dialog"><section class="stage"><div class="picture"></div>` +
    `<button type="button" class="dice">${DIE}${text("dice")}</button></section>` +
    `<section class="choices"><div><h2 id="dresser-title">${text("title")}</h2><p class="lead">${text("lead")}</p></div>` +
    `${PARTS.map(row).join("")}<div><h3>${text("evening")}</h3><ul class="lives"></ul></div></section>` +
    `<footer class="foot"><p class="wrong" role="alert"></p><button type="button" class="first">${text("first")}</button><button type="submit" class="done">${text("done")}</button></footer></form>` +
    `<button type="button" class="close" aria-label="${text("close")}" title="${text("close")}">✕</button></dialog>`;
  const part = (selector) => host.shadowRoot.querySelector(selector);
  const dialog = part("dialog");

  function show() {
    const worn = { ...look.first, ...own };
    dialog.style.setProperty("--flight", worn.color);
    for (const key of PARTS) for (const input of dialog.querySelectorAll(`input[name=${key}]`)) input.checked = input.value === worn[key];
    const ground = oval(0, 46, 78, 12, "#0004", PLAIN);
    const figure = hero(worn, undefined, { arms: arms([-30, -56], [30, -56]) });
    part(".picture").innerHTML = sketch("-210 -330 420 440", `${shines}${ground}<g transform="translate(0 34) scale(2.85)"><g class="hops new">${figure}</g></g>`);
    part(".lives").innerHTML = Object.entries(LIVES)
      .map(([life, more]) => `<li>${sketch("-44 -118 88 126", hero({ ...worn, earned: [], ...more }))}${text(life)}</li>`)
      .join("");
  }
  const wear = (more) => {
    own = more;
    show();
  };

  // From the list, never from the page: what is chosen ends up in the picture.
  dialog.addEventListener("change", ({ target }) => wear({ ...own, [target.name]: TO_WEAR[target.name].find((one) => one === target.value) }));
  part(".dice").addEventListener("click", () => {
    const worn = { ...look.first, ...own };
    const any = (list, but) => list.filter((one) => one !== but)[Math.floor(Math.random() * (list.length - 1))];
    wear(Object.fromEntries(PARTS.map((key) => [key, any(TO_WEAR[key], worn[key])])));
  });
  part(".first").addEventListener("click", () => wear({}));
  part("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const done = part(".done");
    if (done.disabled) return;
    done.disabled = true;
    try {
      if (PARTS.some((key) => own[key] !== look.own[key])) await save(own);
      dialog.close();
    } catch {
      part(".wrong").textContent = t("dress_failed");
      done.disabled = false;
    }
  });

  // The ways out that change nothing: the button, a tap beside the dialog, and Escape, which closes nothing else, such
  // as a scoreboard that fills the page.
  part(".close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", ({ target }) => target === dialog && dialog.close());
  const key = (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    dialog.close();
  };
  window.addEventListener("keydown", key, true);
  dialog.addEventListener("close", () => {
    window.removeEventListener("keydown", key, true);
    host.remove();
  });
  show();
  dialog.showModal();
  part("input:checked").focus();
  return dialog;
}
