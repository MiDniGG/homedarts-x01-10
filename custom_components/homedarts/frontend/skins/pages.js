/*
 * The pages of a skin: each lies over the whole scoreboard, takes taps and brings what is in it.
 * A page with a name has a button at the top; one that is an intro opens with a new game and
 * goes with its first dart, and an outro opens once a game is over and goes with the next one.
 * One can also stand in the place of the new game screen.
 */

import { livingHelpers } from "./helpers.js";
import { CALM_CSS } from "./moment.js";
import { pictureHtml } from "./picture.js";
import { wordsOf } from "./settings.js";

const PAGE_CSS = `
  /* Fields and lists stay as light or dark as the skin. */
  :host { all: initial; color-scheme: inherit; }
  .room {
    position: absolute; inset: 0; box-sizing: border-box; overflow: auto; overscroll-behavior: contain; container-type: size;
    font: 400 16px/1.25 system-ui, sans-serif; color: var(--ad-text); touch-action: manipulation;
  }
  ${CALM_CSS}
`;
// Our own button has a root of its own, and its place there has no box: so nothing that a skin says
// of its buttons makes it huge or hides it.
const WAY_CSS = `
  :host { display: contents !important; }
  button {
    all: initial; position: absolute; z-index: 2147483647; box-sizing: border-box; width: 48px; height: 48px;
    border: 2px solid rgba(255, 255, 255, .5); border-radius: 50%; font: 700 20px/44px system-ui, sans-serif; text-align: center;
    color: #fff; background: rgba(0, 0, 0, .7); cursor: pointer; touch-action: manipulation;
  }
  button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
`;

// Nobody stands longer before a page that has drawn nothing, or that a touch can't close, in
// milliseconds. An introduction goes with the first dart, and most close themselves before.
const LATE = 3000;
const INTRO = 10000;
const CONTROLS = "button, [role=button], input, select, a";
// The corners for our own button, as [side, side]: the first one where the page has nothing to tap.
const EDGE = 8;
const CORNERS = [["top", "right"], ["top", "left"], ["bottom", "right"], ["bottom", "left"]];

// Where a page draws: its room and every shadow root in it.
const rootsOf = (root) => [root, ...[root, ...root.querySelectorAll("*")].flatMap((one) => (one.shadowRoot ? rootsOf(one.shadowRoot) : []))];

// What has the keyboard, wherever on the dashboard that is; null while nothing has it.
function focused() {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at === document.body ? null : at;
}

// Whether somebody sees a button at all.
const showsUp = (one) => one.getClientRects().length > 0 && window.getComputedStyle(one).visibility !== "hidden";

const madeElement = (name, kind) => Object.assign(document.createElement(name), { className: kind });

export class Pages {
  // `look` is the one of the card, which has the skin, its helpers and its sounds.
  constructor(look) {
    this.look = look;
    this.open = null;
    // The buttons that stand at the top, with the words that they show.
    this.bar = null;
    this.words = "";
    // The game that the board had last: undefined before the card knew of any.
    this.game = undefined;
    // The new game whose introduction still has to open.
    this.due = null;
    // Whether the game was over at the last update.
    this.over = true;
  }

  // The pages of the skin, where the card shows any.
  get known() {
    const { host, skin } = this.look;
    return skin?.trouble || host.preview ? undefined : skin?.parts?.pages;
  }

  // The page that stands in the place of the new game screen.
  get starter() {
    const pages = this.known ?? {};
    return Object.keys(pages).find((id) => pages[id]?.newGame);
  }

  // With every update of the card: `state` is that of the game, or null without one.
  draw(skin, state) {
    const pages = this.known;
    if (!pages) {
      this.close();
      this.buttons([]);
      this.game = undefined;
      this.due = null;
      return;
    }
    const { language } = this.look.helpers(skin);
    this.buttons(
      Object.entries(pages)
        .filter(([, page]) => page?.name)
        .map(([id, { name }]) => [id, wordsOf(name, language)])
    );
    const game = state?.game.id ?? null;
    const thrown = Boolean(state?.darts.length);
    const over = Boolean(state?.game.over);
    const ended = over && !this.over && game === this.game;
    this.over = over;
    const begun = this.begun(state, game, thrown);
    const by = this.open?.by;
    if ((by === "intro" && thrown) || (by === "outro" && !over) || (by && game !== this.open.game)) this.close();
    if (this.open) this.tell(this.open, state);
    // A page that somebody has open stays.
    const kind = begun ? "intro" : ended ? "outro" : null;
    const wanted = kind && Object.keys(pages).find((id) => pages[id]?.[kind]);
    if (wanted && !this.open) this.show(wanted, { by: kind });
  }

  // Whether a new game waits for its first dart, once for each game. The darts of the last game can
  // still be in the board when it starts: it waits until they are pulled, unless others land first.
  begun(state, game, thrown) {
    const darts = JSON.stringify(state?.darts.map(({ bed, x, y }) => [bed, x, y]));
    if (game !== this.game) {
      this.due = this.game === undefined || game === null ? null : { darts, visit: state.visit.id };
      this.game = game;
    }
    const { due } = this;
    if (!due || (thrown && darts === due.darts && state.visit.id === due.visit)) return false;
    this.due = null;
    return !thrown && state.visit.id === due.visit;
  }

  buttons(named) {
    const words = JSON.stringify(named);
    if (words === this.words || (!named.length && !this.bar)) return;
    this.words = words;
    this.bar?.remove();
    this.bar = null;
    if (!named.length) return;
    this.bar = madeElement("span", "pages");
    for (const [id, name] of named) {
      const button = madeElement("button", "page-button");
      Object.assign(button, { type: "button", textContent: name });
      button.addEventListener("click", () => this.show(id));
      this.bar.append(button);
    }
    this.look.host._el.lobby.after(this.bar);
  }

  // Somebody asks for a new game, or the last one is over for a while (`auto`): whether the skin has
  // a page for it. Where that one fails, the new game screen of the card opens, see run().
  newGame(auto) {
    const { starter } = this;
    if (!starter) return false;
    this.show(starter, { auto });
    return true;
  }

  // The page for a new game goes as the new game screen of the card does: with a game that starts
  // elsewhere, and one that opened by itself with a dart as well.
  dismiss(started) {
    if (this.open?.choosing && (started || this.open.auto)) this.close();
  }

  // Opens a page in the place of the one that is open. What opened by itself, as an intro or an
  // outro, goes on its own: `by` says which. While somebody is choosing a new game, which `leads`
  // here from the page before, that goes for the pages that they go on to as well.
  show(id, { by = null, leads = false, auto = false } = {}) {
    const { look } = this;
    const { skin, host, card } = look;
    const page = Object.keys(skin.parts.pages).includes(id) ? skin.parts.pages[id] : null;
    if (!page) return look.registry.hint(skin, `ui.open("${id}") is none of the pages`);
    const choosing = leads || page.newGame === true;
    const before = this.open?.before ?? host.shadowRoot.activeElement;
    // Whoever types elsewhere on the dashboard goes on, where a page opens by itself.
    const types = (by || auto) && !before ? focused() : null;
    this.close(false);
    // Below an outro, the result shows through.
    const place = madeElement("div", by === "outro" ? "page clear" : "page");
    place.setAttribute("role", "dialog");
    place.setAttribute("aria-modal", "true");
    const { language } = look.helpers(skin);
    place.setAttribute("aria-label", wordsOf(page.name, language) || (choosing ? host._t("lobby_title") : wordsOf(skin.name, language)));
    place.tabIndex = -1;
    const root = place.attachShadow({ mode: "open" });
    const sheet = document.createElement("style");
    sheet.textContent = card.styles(`${PAGE_CSS}${skin.parts.styles ?? ""}`);
    const room = madeElement("div", "room");
    root.append(sheet, room);
    const containers = card.containerQueries() ? null : new card.LegacyContainers(root);
    const ended = new AbortController();
    const open = { id, place, ended, containers, by, choosing, auto, before, game: this.game, sounds: new Map(), live: null };
    this.open = open;
    // What lies below can't be reached by the keyboard or a screen reader meanwhile.
    open.below = [...host._el.board.children].filter((one) => !one.inert);
    for (const one of open.below) one.inert = true;
    host._el.board.append(place);
    host._el.board.classList.add("paged");
    const own = {
      close: () => this.open === open && this.close(),
      open: (other) => this.open === open && this.show(other, { leads: choosing }),
      start: (game) => this.start(open, game),
      newGame: () => {
        if (this.open !== open) return;
        this.close();
        host._openNewGame(false);
      },
      games: () => host._pageGames(),
      picture: (game) => pictureHtml(game),
      people: () => host._pagePeople(),
      arrange: (draw, lineup) => host._pageLineup(draw, lineup),
      lastGame: () => host._pageLast(),
    };
    const play = (name, options) => look.play(skin, open.sounds, name, options);
    const living = livingHelpers(look.helpers(skin), room, ended.signal, (action) => this.run(action), { play });
    open.ui = Object.freeze(Object.defineProperties({}, {
      ...Object.getOwnPropertyDescriptors(living),
      ...Object.getOwnPropertyDescriptors(own),
    }));
    place.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.close();
    });
    // A tap on what has `data-close` closes the page, after what the page itself does with it.
    place.addEventListener("click", (event) => {
      if (this.open === open && event.composedPath().some((one) => one.matches?.("[data-close]"))) this.close();
    });
    open.late = setTimeout(() => this.inspect(open), LATE);
    this.run(() => {
      const made = page.mount(room, look.stateNow(), open.ui);
      if (typeof made?.then === "function") this.arrives(open, made);
      else open.live = made ?? null;
    });
    if (this.open !== open) return undefined;
    // The page may have given the keyboard to its first button.
    if (types) types.focus({ preventScroll: true });
    else if (!root.activeElement) place.focus({ preventScroll: true });
    return undefined;
  }

  // A page that waits for something in its mount(), such as for a file, lives once that is done.
  async arrives(open, made) {
    try {
      const live = (await made) ?? null;
      if (this.open !== open) {
        live?.destroy?.();
        return;
      }
      open.live = live;
      // It has the state of when it began to wait.
      this.tell(open, this.look.stateNow());
    } catch (error) {
      if (this.open === open) this.fail(error);
    }
  }

  tell(open, state) {
    this.run(() => open.live?.update?.(state, open.ui));
    if (this.open === open && open.waited) this.showWay(open);
  }

  // Whether the page shows anything.
  inspect(open) {
    const drawn = rootsOf(open.place.shadowRoot.querySelector(".room"));
    if (drawn.every((root) => !root.childElementCount && !root.textContent.trim())) this.fail(new Error(`${open.id} has drawn nothing`));
    else if (open.by === "intro") open.late = setTimeout(() => this.showWay(open), INTRO - LATE);
    else this.showWay(open);
  }

  // What closes the page for sure, and what else there is to tap.
  ways({ place }) {
    const drawn = rootsOf(place.shadowRoot.querySelector(".room"));
    const all = (what) => drawn.flatMap((root) => [...root.querySelectorAll(what)]);
    return { closing: all("[data-close]").filter(showsUp), others: all(CONTROLS).filter(showsUp) };
  }

  // A touch screen has no Escape, and a page can wait for a file that never comes, or have only
  // games to start while one is being played. So a page without `data-close` gets our own button.
  showWay(open) {
    const { closing, others } = this.ways(open);
    open.waited = true;
    if (closing.length) {
      open.way?.remove();
      open.way = null;
    } else if (!open.way) this.makeWay(open, others);
  }

  makeWay(open, others) {
    open.way = madeElement("div", "way-out");
    open.way.setAttribute("data-close", "");
    const root = open.way.attachShadow({ mode: "open" });
    const sheet = Object.assign(document.createElement("style"), { textContent: WAY_CSS });
    const way = Object.assign(document.createElement("button"), { type: "button", textContent: "✕" });
    way.setAttribute("aria-label", this.look.host._t("lobby_close"));
    root.append(sheet, way);
    const taken = others.map((one) => one.getBoundingClientRect());
    open.place.shadowRoot.append(open.way);
    const put = (sides) => (way.style.cssText = sides.map((side) => `${side}: ${EDGE}px`).join("; "));
    const free = CORNERS.find((sides) => {
      put(sides);
      const own = way.getBoundingClientRect();
      return !taken.some((one) => one.left < own.right && own.left < one.right && one.top < own.bottom && own.top < one.bottom);
    });
    if (!free) put(CORNERS[0]);
  }

  // The game that a page starts, which the page makes room for. One that the board refuses opens
  // the new game screen, which says why.
  async start(open, game) {
    const { host } = this.look;
    if (this.open !== open || !host._pageMayStart(game)) return false;
    this.close();
    return host._startFromPage(game);
  }

  // What the skin runs. A page that fails goes, so that nobody stands before it, and whoever wants
  // a new game gets the new game screen of the card.
  run(action) {
    const { registry, skin } = this.look;
    try {
      return registry.guarded(skin, action);
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  fail(error) {
    const { open, look } = this;
    look.registry.complain(look.skin, `failed in a page (${error?.message ?? error})`, error);
    this.close();
    if (open?.choosing) look.host._openNewGame(open.auto);
  }

  // `back` gives the keyboard back to where it was.
  close(back = true) {
    const { open, look } = this;
    if (!open) return;
    this.open = null;
    clearTimeout(open.late);
    open.ended.abort();
    for (const sound of open.sounds.values()) sound.stop();
    try {
      open.live?.destroy?.();
    } catch (error) {
      look.registry.complain(look.skin, `failed in destroy() of a page (${error?.message ?? error})`, error);
    }
    open.place.remove();
    for (const one of open.below) one.inert = false;
    look.host._el.board.classList.remove("paged");
    if (back && open.before?.isConnected) open.before.focus({ preventScroll: true });
  }

  // The card gets another look, or leaves the page.
  end() {
    this.close(false);
    this.buttons([]);
    this.game = undefined;
  }
}
