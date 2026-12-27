/*
 * The films of the user, on the scoreboard itself: what plays when, a tap to try one, what is
 * wrong with a file, and for administrators a way to add one, so that nobody has to know where
 * the media folder is. Home Assistant's own upload and removal of media do the work.
 */

import { pointsOf } from "./films.js";

// What Home Assistant's upload takes, in bytes; a larger film goes into the folder by another way.
const MOST_SENT = 20 * 1024 * 1024;
const MEGABYTE = 1_000_000;
// The moments to choose from, those that people ask for; the name of a file can say any other.
const OFFERED = ["180", "140+", "100+", "leg_won", "checkout_100+", "match_won", "player_out", "bust", "0"];
const NAMED = { leg_won: "film_leg_won", match_won: "film_match_won", player_out: "film_player_out", bust: "film_bust", 0: "say_no_score" };

// What is wrong with a file, as the integration says it (films.py).
const PROBLEMS = { name: "film_name", size: "film_size", type: "film_type" };
// What plays or shows in a browser, as films.py has it. An iPhone turns a photo into one of the
// types that a page asks for, and leaves it as it is where the page takes any.
const PLAYS = /\.(?:mp4|m4v|mov|webm|gif|webp|avif|png|jpe?g)$/i;
const ACCEPT = "video/mp4,video/quicktime,video/webm,image/gif,image/webp,image/avif,image/png,image/jpeg";

// A moment in words; one that is not offered keeps the name that its file has.
function momentWords(moment, { t, fill }) {
  if (NAMED[moment]) return t(NAMED[moment]);
  const wanted = pointsOf(moment);
  if (!wanted) return moment;
  const [exact, more] = wanted.finish ? ["film_checkout", "film_checkout_more"] : ["film_points", "film_points_more"];
  return fill(t(wanted.more ? more : exact), { points: wanted.points });
}

// The name of a new film: its moment, its player, and a number where that one is there.
export function filmName(moment, player, file, taken) {
  const ending = /\.\w+$/.exec(file)?.[0].toLowerCase() ?? "";
  const who = player.replace(/[~/\\]|\.{2,}/g, " ").trim();
  const name = `${moment}${who ? `-${who}` : ""}`;
  for (let number = 1; ; number += 1) {
    const wanted = `${name}${number > 1 ? `+${number}` : ""}`;
    if (!taken.some((other) => other.toLowerCase().replace(/\.\w+$/, "") === wanted.toLowerCase())) return `${wanted}${ending}`;
  }
}

export class Panel {
  // `show` is the show of the scoreboard, `tools` what the cards have for texts.
  constructor(show, tools) {
    this.show = show;
    this.tools = tools;
    this.box = null;
    // What the last upload or removal said, and the film whose removal waits for its second tap.
    this.said = "";
    this.sending = false;
    this.asked = null;
    this.choice = { moment: OFFERED[0], player: "" };
    // The field for a file, one for all drawings, and whether somebody chooses one right now.
    this.input = null;
    this.choosing = false;
  }

  open() {
    if (this.box) return;
    this.said = "";
    this.box = document.createElement("div");
    this.box.className = "films-panel";
    this.box.setAttribute("role", "dialog");
    this.box.setAttribute("aria-label", this.show.t("films"));
    this.box.addEventListener("click", (event) => this.tap(event));
    this.box.addEventListener("change", (event) => this.change(event));
    // Every letter counts at once: the list can be drawn anew while somebody types.
    this.box.addEventListener("input", ({ target }) => {
      if (target.matches("[data-player]")) this.choice.player = target.value;
    });
    document.addEventListener("keydown", this.key, true);
    this.show.board.append(this.box);
    this.draw();
    this.box.querySelector("[data-close]").focus();
  }

  // Escape closes the list and nothing else, such as a scoreboard that fills the page, wherever the
  // focus went. A film that somebody tries ends first.
  key = (event) => {
    if (event.key !== "Escape" || this.show.stage.playing) return;
    event.stopPropagation();
    this.close();
  };

  close() {
    if (!this.box) return;
    this.gone();
    this.show.button?.focus();
  }

  gone() {
    document.removeEventListener("keydown", this.key, true);
    this.box.remove();
    this.box = null;
    this.asked = null;
  }

  // A dart landed: the list makes room for the game, unless a film is on its way.
  yield() {
    if (this.box && !this.sending && !this.choosing) this.gone();
  }

  // What the last try or the last upload came to.
  say(words) {
    this.said = words;
    this.draw();
  }

  // The field stays the same while the list is drawn anew: the window in which somebody looks for a
  // film knows only the one that opened it.
  file() {
    if (this.input) return this.input;
    const input = Object.assign(document.createElement("input"), { type: "file", accept: ACCEPT });
    input.dataset.file = "";
    input.addEventListener("click", () => (this.choosing = true));
    input.addEventListener("cancel", () => (this.choosing = false));
    input.addEventListener("change", () => {
      this.choosing = false;
      if (!input.files.length) return;
      // The same file may be chosen once more, which only a new field tells.
      this.input = null;
      this.send(input.files[0]);
    });
    this.input = input;
    return input;
  }

  draw() {
    if (!this.box) return;
    const { escapeHtml, documentation } = this.tools;
    const { films, admin } = this.show;
    const t = (key) => escapeHtml(this.show.t(key));
    const row = (film, index) => {
      const words = momentWords(film.moment, this.words());
      const who = film.player ? ` · ${film.player}` : "";
      const problem = film.plays ? "" : `<em>${t("film_play")}</em>`;
      return `<li><button type="button" class="film" data-play="${index}"><span aria-hidden="true">▶</span>
        <b>${escapeHtml(words)}${escapeHtml(who)}</b><small>${escapeHtml(film.file)}</small></button>${this.remove(film.file)}${problem}</li>`;
    };
    const wrong = films.unnamed.map(
      ({ file, problem }) =>
        `<li><span class="film"><b>${escapeHtml(file)}</b></span>${this.remove(file)}<em>${t(PROBLEMS[problem])}</em></li>`
    );
    const rows = [...films.all.map(row), ...wrong].join("");
    const help = documentation(["films.html", "de/films.html"]);
    const typing = this.box.getRootNode().activeElement?.matches("[data-player]");
    this.box.innerHTML = `
      <header><h2>${t("films")}</h2><button type="button" data-close aria-label="${t("lobby_close")}">✕</button></header>
      <p>${t(rows ? "films_intro" : "films_none")}</p>
      ${rows ? `<ul>${rows}</ul>` : ""}
      ${admin && films.folder ? this.form(t) : ""}
      <p role="status">${escapeHtml(this.said)}</p>
      <a href="${help}" target="_blank" rel="noreferrer">${t("films_help")}</a>`;
    this.box.querySelector(".films-file")?.append(this.file());
    if (typing) this.box.querySelector("[data-player]")?.focus();
  }

  words() {
    return { t: (key) => this.show.t(key), fill: this.tools.fill };
  }

  // Deleting takes a second tap.
  remove(file) {
    if (!this.show.admin) return "";
    const { escapeHtml, fill } = this.tools;
    const sure = this.asked === file;
    const label = sure ? this.show.t("confirm") : fill(this.show.t("film_remove"), { name: file });
    return `<button type="button" class="${sure ? "confirm" : ""}" data-remove="${escapeHtml(file)}" aria-label="${escapeHtml(label)}">${
      sure ? escapeHtml(label) : "🗑"
    }</button>`;
  }

  form(t) {
    const { escapeHtml } = this.tools;
    const options = OFFERED.map(
      (moment) =>
        `<option value="${moment}"${moment === this.choice.moment ? " selected" : ""}>${escapeHtml(momentWords(moment, this.words()))}</option>`
    ).join("");
    return `<fieldset${this.sending ? " disabled" : ""}><legend>${t("films_add")}</legend>
      <label>${t("films_when")} <select data-moment>${options}</select></label>
      <label>${t("films_who")} <input data-player type="text" maxlength="20" placeholder="${t("films_everybody")}" value="${escapeHtml(this.choice.player)}"></label>
      <label class="films-file">${t(this.sending ? "films_sending" : "films_file")}</label>
    </fieldset>`;
  }

  tap(event) {
    // Nothing of this is a tap on the scoreboard below, such as one of two that leave full screen.
    event.stopPropagation();
    const { play, remove, close } = event.target.closest("[data-play], [data-remove], [data-close]")?.dataset ?? {};
    if (close !== undefined) this.close();
    else if (play !== undefined) this.show.try(this.show.films.all[Number(play)]);
    else if (remove !== undefined && this.asked === remove) this.delete(remove);
    else if (remove !== undefined) {
      this.asked = remove;
      this.draw();
      [...this.box.querySelectorAll("[data-remove]")].find((button) => button.dataset.remove === remove).focus();
    }
  }

  change({ target }) {
    if (target.matches("[data-moment]")) this.choice.moment = target.value;
  }

  async delete(file) {
    this.asked = null;
    await this.work(() =>
      this.show.hass.callWS({ type: "media_source/local_source/remove", media_content_id: `${this.show.films.folder}/${file}` })
    );
  }

  async send(file) {
    const { fill } = this.tools;
    if (!PLAYS.test(file.name)) {
      this.say(this.show.t("film_type"));
      return;
    }
    if (file.size > MOST_SENT) {
      this.say(fill(this.show.t("films_most"), { size: Math.floor(MOST_SENT / MEGABYTE) }));
      return;
    }
    const { films } = this.show;
    const taken = [...films.all, ...films.unnamed].map((film) => film.file);
    const body = new FormData();
    body.append("media_content_id", films.folder);
    body.append("file", file, filmName(this.choice.moment, this.choice.player, file.name, taken));
    this.sending = true;
    this.draw();
    await this.work(async () => {
      const answer = await this.show.hass.fetchWithAuth("/api/media_source/local_source/upload", { method: "POST", body });
      if (!answer.ok) throw new Error(`${answer.status} ${answer.statusText}`.trim());
    });
  }

  // Changes the folder, says what went wrong, and shows what is in it then.
  async work(change) {
    try {
      await change();
      this.said = "";
      await this.show.refresh();
    } catch (error) {
      this.said = this.tools.fill(this.show.t("films_failed"), { reason: error?.message ?? String(error) });
    }
    this.sending = false;
    this.draw();
  }
}

export const PANEL_CSS = `
  /* The card's ground lies on that of the page, or it is the one of the skin: nothing of the game shines
     through, also with a theme whose cards are see-through. */
  .films-panel {
    --ad-card-fill: var(--ha-card-background, var(--card-background-color, #fff));
    position: absolute; inset: 0; z-index: 6; overflow-y: auto; box-sizing: border-box; padding: var(--ad-pad, 16px);
    border-radius: inherit; background: var(--ad-own-background, linear-gradient(var(--ad-card-fill), var(--ad-card-fill)), var(--primary-background-color, #fff));
    color: var(--ad-text);
  }
  .films-panel header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .films-panel h2 { margin: 0; font-size: clamp(18px, 3cqi, 32px); }
  .films-panel ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .films-panel li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 8px; align-items: center; }
  .films-panel li em { grid-column: 1 / -1; color: var(--ad-error-text); font-style: normal; font-size: 14px; }
  .films-panel .film {
    display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 10px; align-items: center; text-align: start; font: inherit; color: inherit;
    padding: 8px 12px; min-height: 44px; border-radius: 12px; border: 1px solid var(--ad-line, rgba(127,127,127,.4)); background: none;
  }
  .films-panel .film > span { grid-row: 1 / span 2; color: var(--ad-accent-text); }
  .films-panel span.film { grid-template-columns: minmax(0, 1fr); border-style: dashed; }
  .films-panel .film :is(b, small) { overflow-wrap: anywhere; }
  .films-panel .film small { color: var(--ad-muted-text); }
  .films-panel :is([data-close], [data-remove]) {
    min-width: 44px; min-height: 44px; border-radius: 12px; border: 1px solid var(--ad-line, rgba(127,127,127,.4));
    background: none; color: inherit; font: inherit;
  }
  .films-panel [data-remove].confirm { color: #fff; background: var(--ad-danger-fill, #c62828); }
  .films-panel fieldset {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr)); gap: 12px; margin: 16px 0 0; padding: 12px;
    border-radius: 12px; border: 1px solid var(--ad-line, rgba(127,127,127,.4));
  }
  .films-panel legend { font-weight: 700; padding: 0 6px; }
  .films-panel label { display: grid; gap: 4px; align-content: end; }
  .films-panel :is(select, input) {
    font: inherit; min-height: 44px; box-sizing: border-box; width: 100%; padding: 0 10px; border-radius: 10px; color: inherit;
    border: 1px solid var(--ad-line, rgba(127,127,127,.4)); background: var(--ad-own-tile, var(--secondary-background-color, transparent));
  }
  .films-panel .films-file {
    position: relative; align-self: end; place-content: center; text-align: center; min-height: 44px; border-radius: 12px; cursor: pointer; font-weight: 700;
    color: #fff; background: var(--ad-accent-fill);
  }
  .films-panel .films-file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; min-height: 0; height: 100%; }
  .films-file:focus-within { outline: 2px solid var(--ad-accent); outline-offset: 2px; }
  .films-panel fieldset[disabled] { opacity: .6; }
  .films-panel a { color: var(--ad-accent-text); }
`;
