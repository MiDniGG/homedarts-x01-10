/*
 * The look of one scoreboard: it draws the middle of the card with the scene of a skin, and
 * gives it back to the standard look wherever the skin has none, or fails.
 *
 * The card draws everything else as ever, and tells the look with each of its updates what
 * the middle shows. What a skin has for a big moment, such as a 180, plays on the stage of the
 * card (show/stage.js), which asks celebrate() for it.
 */

import { calmChange, changeOf, changesTo, lastTold } from "./change.js";
import { paint, readColors, schemeOf } from "./colors.js";
import { Pages } from "./pages.js";
import { helpers, helpersWith, livingHelpers, SILENT } from "./helpers.js";
import { Html, render } from "./html.js";
import { CALM_CSS, filmOf, momentOf } from "./moment.js";
import { movesAlone, pictureHtml, pictureKind, picturesIn } from "./picture.js";
import { settingsOf } from "./settings.js";
import { planState, skinState } from "./state.js";

// The entities of the board come one by one: after this many milliseconds, one of the two
// that tell a dart comes alone.
const APART = 60;
// So often in a minute a scene begins anew that lost its WebGL context.
const MOST_RENEWED = 3;
// So long the line stays that says why the standard look shows, in milliseconds.
const TOLD = 20000;
// Where a page notes that loading it again didn't bring the skin, so that it doesn't offer it for ever.
const LOADED_AGAIN = "homedarts-look-loaded-again";
// A drawing that takes longer is worth a word to the author.
const SLOW = 100;

// The room of a scene. It is the container of what is in it, in a card of any height.
const ROOM_CSS = `
  :host { all: initial; position: relative; }
  /* Over its place and not as high as 100% of it: Safari up to 16 makes that two pixels more
     where the place takes its height from a shape. */
  .room {
    container-type: size; position: absolute; inset: 0; overflow: hidden;
    font: 400 16px/1.25 system-ui, sans-serif; color: var(--ad-text);
    print-color-adjust: exact; -webkit-print-color-adjust: exact;
  }
  ${CALM_CSS}
`;

// What the card needs for the place of a scene. Where the card has no height of its own, the
// scene has a shape. On a background that is a pattern, the texts of the card get a calm ground.
const PLACE_CSS = (tileWords) => `
  .main.staged { container-type: inline-size; }
  .main > .scene { flex: none; min-height: 0; pointer-events: none; aspect-ratio: var(--ad-shape-wide, 16 / 9); }
  @container (max-width: 499.98px) { .main > .scene { aspect-ratio: var(--ad-shape-narrow, 4 / 5); } }
  .scoreboard.full .main > .scene { flex: 1 1 0; min-height: 96px; aspect-ratio: auto; }
  .scoreboard.patterned :is(.heading, .main:not(.staged)) {
    border-radius: 6px; background: var(--ad-own-tile); box-shadow: 0 0 0 6px var(--ad-own-tile);
  }
  .scoreboard.patterned .lobby-actions { background: var(--ad-own-tile); }
  ${tileWords(".scoreboard.patterned :is(.heading, .main:not(.staged))")}
`;

const element = (kind) => Object.assign(document.createElement("div"), { className: kind });

export class Look {
  // `until` is how long the middle may stay empty for a skin that isn't there yet.
  constructor(host, id, until, { card, registry }) {
    Object.assign(this, { host, id, until, card, registry });
    this.sheet = host.shadowRoot.appendChild(document.createElement("style"));
    this.sheet.textContent = card.styles(PLACE_CSS(card.tileWords));
    // The size of the scene, once the card has a place for it.
    this.size = null;
    // What the card says of the middle; null while it shows no game. `said` is what it said
    // last of the game, whatever shows.
    this.middle = null;
    this.said = null;
    // The colors where no scene shows a game, see colorless(), and whether the card wears any.
    this.plain = null;
    this.colored = false;
    // The sounds that a scene asked for before the show was there.
    this.early = [];
    // When the scene began anew, as it had lost its WebGL context.
    this.renewed = [];
    // The state for which the scene had nothing, or failed.
    this.refused = null;
    // The drawing that is due, with the next frame or after a while, as where half a dart waits for
    // the other half.
    this.frame = this.timer = null;
    this.halved = false;
    // The games whose picture of the skin didn't load.
    this.unseen = new Set();
    this.pages = new Pages(this);
    // The search for a skin that the page doesn't have, and the line about it that shows.
    this.search = null;
    this.line = null;
    this.forget();
  }

  // What the scene showed last: none of it holds for the next one.
  forget() {
    this.shown = null;
    this.seen = null;
    this.sources = null;
  }

  get skin() {
    return this.registry.off ? undefined : this.registry.known.get(this.id);
  }

  // How many milliseconds the card still waits for the skin with its parts, before it goes on without.
  get coming() {
    const { registry, skin, until } = this;
    return registry.off || skin?.parts || skin?.trouble ? 0 : Math.max(until - Date.now(), 0);
  }

  // What the card asks for ------------------------------------------------------------------

  // Every update of the card ends here. `said` is what it knows of the game, which goes on
  // below the summary of a match, or below the new game screen.
  draw(middle, said = middle) {
    this.middle = middle;
    this.said = said;
    if (this.host.isConnected) this.registry.looks.add(this);
    const { skin } = this;
    if (skin?.file) this.registry.fetch(skin);
    this.bring(skin);
    if (!middle) {
      this.end();
      this.dress(skin);
    } else if (this.stage?.isConnected) {
      this.surround();
      this.later();
    } else this.show();
    this.prepare();
    if (!skin) this.find();
    this.tell();
    // A card that isn't on the page has none over it.
    if (this.host.isConnected) this.pages.draw(skin, skin?.parts?.pages ? this.stateNow() : null);
  }

  // The state of the game, whatever the card shows of it; null without one.
  stateNow() {
    if (!this.said || !this.host._state("practice")) return null;
    return skinState(this.card, this.input(this.said))?.state ?? null;
  }

  // The skin may be on its way with the page, or was installed on another device since the page is
  // open: a moment later the page looks for it.
  find() {
    const { host, id, registry, until } = this;
    if (registry.off || this.search !== null) return;
    this.search = setTimeout(() => {
      this.search = null;
      registry.seek(id, host._hass);
    }, Math.max(until - Date.now(), 0));
  }

  // Why the card shows the standard look in place of this one; null where it doesn't, or nobody knows yet.
  get trouble() {
    const { id, middle, registry, skin } = this;
    if (registry.off) return null;
    if (!skin) return registry.sought.get(id)?.trouble ?? null;
    if (skin.trouble) return skin.trouble;
    return middle && !this.stage && skin.failures.has(kindOf(middle)) ? "failed" : null;
  }

  // What somebody sees of this look now, for the page where they try it: "drawn", or why it isn't:
  // the trouble, "loading" while it is on its way, "standard" where it leaves a game to that, or null
  // while the card has no game to show, such as without its board.
  get fate() {
    const { middle, plain, registry, shown, skin, trouble } = this;
    if (trouble) return trouble;
    if (registry.off) return "standard";
    if (!skin?.parts) return "loading";
    if (!middle) return null;
    if (shown) return "drawn";
    if (skin.parts.scenes?.[middle.scene]) return this.refused === null ? "loading" : "standard";
    // One that brings colors alone shows them, unless none of them came.
    if (this.colored) return "drawn";
    return plain?.skin === skin && plain.failed ? "failed" : "standard";
  }

  // One quiet line below the header says so, once for each page and never in the middle of a visit. A
  // skin that is there and didn't come may come with a new page: that is offered between the visits, as
  // long as it holds.
  tell() {
    const { card, host, id, registry, trouble } = this;
    const el = host._el.look;
    const key = trouble && `${id} ${trouble}`;
    if (this.line && this.line.key !== key) this.hush();
    const visit = card.visitThrows(host._state("visit")).length > 0;
    if (this.line?.offers) el.hidden = visit;
    if (this.line || !key || visit || host.preview || registry.told.has(key)) return;
    registry.told.add(key);
    const t = (name) => host._t(name);
    const look = card.fill(t(`look_${trouble === "unloaded" ? "loading" : trouble}`), { name: registry.nameOf(id, card.language(host._hass)) });
    const offers = ["unloaded", "loading"].includes(trouble) && !card.onCast() && !loadedAgain.has(key);
    this.line = { key, offers, over: offers ? null : setTimeout(() => this.hush(), TOLD) };
    el.textContent = card.fill(t("look_instead"), { look });
    if (offers) el.append(" ", againButton(t("look_again"), key));
    el.hidden = false;
  }

  // An offer that nobody took comes again with the next scoreboard of the page.
  hush() {
    if (this.line?.offers) this.registry.told.delete(this.line.key);
    clearTimeout(this.line?.over);
    this.line = null;
    this.host._el.look.hidden = true;
  }

  // The scene goes with the page that the card was on: Home Assistant keeps the cards of a
  // view that it left and says nothing more to them.
  end() {
    window.cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.frame = this.timer = null;
    this.halved = false;
    this.resized?.disconnect();
    this.leave();
    this.stage?.remove();
    this.spoken?.remove();
    this.buttons?.remove();
    this.host._el.main.classList.remove("staged");
    this.stage = this.spoken = this.buttons = this.resized = this.containers = null;
    if (!this.size?.width || !this.size.height) this.size = null;
    this.forget();
  }

  // The card gets another look, or leaves the page.
  off() {
    this.pages.end();
    this.end();
    clearTimeout(this.search);
    this.search = null;
    this.hush();
    this.wear(null, null);
    this.showtime.from(null);
    this.registry.looks.delete(this);
  }

  // The card was away from the page or from Home Assistant: what comes next is no news.
  away() {
    this.shown = this.seen = null;
    this.unseen.clear();
    this.registry.again(this.skin);
  }

  // The skin, or its parts, came, or came anew.
  changed(id) {
    if (id !== this.id) return;
    // What the one before couldn't draw, this one may.
    this.refused = null;
    this.unseen.clear();
    this.pages.end();
    this.end();
    this.host._update();
    // What the card had no reason to draw anew.
    for (const one of picturesIn(this.host.shadowRoot)) one.draw();
  }

  // One drawing for all that changes until the next frame. A page that nobody sees has none.
  later() {
    if (document.hidden) {
      window.cancelAnimationFrame(this.frame);
      this.frame = null;
    }
    // The other half of a dart is there: nothing to wait for any more.
    if (this.halved && !this.half()) {
      clearTimeout(this.timer);
      this.timer = null;
      this.halved = false;
    }
    if (!this.middle || this.frame !== null || this.timer !== null) return;
    if (document.hidden) this.timer = setTimeout(() => this.turn());
    else this.frame = window.requestAnimationFrame(() => this.turn());
  }

  turn() {
    this.frame = this.timer = null;
    this.halved = this.half();
    if (this.halved) this.timer = setTimeout(() => this.settle(), APART);
    else this.show();
  }

  // A scene that draws itself asked for its frame long ago, and so before this drawing did: without
  // this, each of its pictures would be of the state before.
  flush() {
    if (this.frame === null) return;
    window.cancelAnimationFrame(this.frame);
    this.turn();
  }

  // Whether the scene has yet to draw what is new; on a second screen, none is to be seen.
  get due() {
    return Boolean(this.stage) && !this.showtime.only && (this.frame !== null || this.timer !== null);
  }

  // A dart changes the game and the visit. One of them alone is half a dart, unless the other
  // stays away.
  half() {
    const now = this.now();
    return this.sources !== null && now.filter((state, index) => state !== this.sources[index]).length === 1;
  }

  settle() {
    this.timer = null;
    this.halved = false;
    this.show();
  }

  now() {
    return [this.host._state("practice"), this.host._state("visit")];
  }

  // Around the scene ------------------------------------------------------------------------

  // The colors that hold for the whole card. Those of a function follow the game that the
  // scene draws, see scene(); everywhere else, it is asked without one.
  dress(skin) {
    const colors = skin?.parts?.colors;
    if (typeof colors !== "function") this.wear(skin, colors);
    else if (this.middle?.scene !== "game" || !skin.parts.scenes?.game) this.wear(skin, this.colorless(skin));
    else if (!this.scheme) this.wear(skin, null);
  }

  // The colors of a function where no scene shows a game, such as on the new game screen. One
  // that can't do without a game leaves the colors of the dashboard.
  colorless(skin) {
    const ui = this.helpers(skin);
    // Asked once for all that they can follow: a clock draws the card every second.
    const text = JSON.stringify([ui.language, ui.motion, this.dark]);
    if (this.plain?.skin === skin && this.plain.text === text) return this.plain.colors;
    this.plain = { skin, text, colors: null, failed: false };
    try {
      this.plain.colors = this.registry.guarded(skin, () => this.asked(skin.parts.colors, null, ui));
    } catch (error) {
      this.plain.failed = true;
      this.registry.hint(skin, `colors failed without a game, where state is null (${error?.message ?? error})`);
    }
    return this.plain.colors;
  }

  // While a skin says its colors, light or dark is what the dashboard is.
  asked(colors, state, ui) {
    this.asking = true;
    try {
      return colors(state, ui);
    } finally {
      this.asking = false;
    }
  }

  get dark() {
    return this.card.onDark(this.host) ?? this.host._hass.themes?.darkMode ?? window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  wear(skin, colors) {
    const read = readColors(colors, this.color, (text) => this.registry.hint(skin, text));
    this.colored = Object.keys(read.properties).length > 0;
    const { dark } = this;
    const { themes } = this.host._hass;
    const worn = JSON.stringify([read, dark]);
    if (worn === this.worn && themes === this.themes) return;
    Object.assign(this, { worn, themes, scheme: schemeOf(read, dark, (value) => this.card.brightness(this.host, value)) });
    paint(this.host, read, this.scheme);
  }

  color = (value) => this.card.cssColor(value, null);

  // The place of the picture that the skin has for a game of the new game screen; null where ours shows.
  pictureHtml(game) {
    return this.skin?.pictures?.has(game) && !this.unseen.has(game) ? pictureHtml(game, "game-picture").html : null;
  }

  // The addresses of it, see picture.js; null without one. `loose` says that the still one may move by itself.
  picture(game) {
    const { registry, skin } = this;
    const files = skin?.pictures?.get(game);
    if (!files || this.unseen.has(game)) return null;
    const { still, moving, film } = files;
    try {
      return { still: registry.address(skin, still), moving: moving && registry.address(skin, moving), film, loose: pictureKind(still) !== "svg" };
    } catch (error) {
      registry.hint(skin, `the picture of ${game} can't be used: ${error.message}`);
      return null;
    }
  }

  // Whether the still one moves by itself, for the check of a skin: null where nobody can say.
  movesAlone(address) {
    return movesAlone(address);
  }

  // It didn't load, so ours shows in its place until the skin or the card comes back.
  lost(game) {
    this.unseen.add(game);
    this.registry.complain(this.skin, `didn't load the picture of ${game}`);
  }

  // The moving one didn't, so the still one stays.
  stays(game) {
    this.registry.complain(this.skin, `didn't load the moving picture of ${game}`);
  }

  // Whether the pictures of the games may move: not where the show is light or was too slow for the
  // device, and not below a big moment.
  get moves() {
    const { plain, show } = this.showtime;
    return !plain && !show?.slow && !show?.stage.playing;
  }

  // Whether our pictures take the accent of the skin.
  get tinted() {
    return this.host._el.board.classList.contains("tinted");
  }

  // The place of the scene, with the words of the card beside it for a screen reader, as a
  // scene is a picture, and below it the buttons that belong to the card.
  build(skin) {
    const { main } = this.host._el;
    main.textContent = "";
    main._adHtml = null;
    main.classList.add("staged");
    this.stage = element("scene");
    this.stage.inert = true;
    this.stage.setAttribute("aria-hidden", "true");
    const { shape } = skin.parts;
    if (typeof shape !== "function") this.shape(shape);
    const root = this.stage.attachShadow({ mode: "open" });
    const sheet = document.createElement("style");
    sheet.textContent = this.card.styles(`${ROOM_CSS}${skin.parts.styles ?? ""}`);
    root.append(sheet);
    if (!this.card.containerQueries()) this.containers = new this.card.LegacyContainers(root);
    this.spoken = element("visually-hidden");
    this.buttons = element("scene-buttons");
    main.append(this.stage, this.spoken, this.buttons);
    this.surround();
    this.size = this.measure();
    this.resized = new window.ResizeObserver(() => {
      const size = this.measure();
      if (size.width === this.size.width && size.height === this.size.height) return;
      this.size = size;
      this.later();
    });
    this.resized.observe(this.stage);
  }

  // The width of the scene by its height, where the card has no height of its own.
  shape(shape) {
    for (const side of ["wide", "narrow"]) {
      const share = shape?.[side];
      if (share > 0) this.stage.style.setProperty(`--ad-shape-${side}`, String(share));
      else this.stage.style.removeProperty(`--ad-shape-${side}`);
    }
  }

  measure() {
    return { width: this.stage.clientWidth, height: this.stage.clientHeight };
  }

  surround() {
    this.host._setHtml(this.spoken, this.middle.main);
    this.host._setHtml(this.buttons, this.middle.buttons);
    this.buttons.hidden = !this.middle.buttons;
  }

  // The big moments ---------------------------------------------------------------------------

  // The show of the card, see showtime.js.
  get showtime() {
    return this.host._showtime;
  }

  // Whether the skin may use everything: films, 3D and large files. Not where the user or the
  // device wants it light, and not before the skin has what it needs.
  get effects() {
    const { show } = this.showtime;
    return this.skin?.ready && show && !show.light && !show.slow && this.registry.graphics ? "full" : "light";
  }

  // Tells the card whether the skin has moments of its own.
  bring(skin) {
    const { moment, sounds, prepare } = skin?.parts ?? {};
    const own = skin && !skin.trouble && Boolean(moment || sounds || prepare);
    this.showtime.from(own ? this : null);
  }

  // Gets what the full show needs: behind the first drawing of a game, as nothing is as urgent as
  // that, and once the show of the card is there. Asked for with each drawing.
  prepare() {
    const { skin, showtime } = this;
    const { source, show } = showtime;
    if (show) for (const begin of this.early.splice(0)) begin(show);
    // A second screen shows no scene to wait for.
    const drawn = this.middle && (this.shown || showtime.only || !skin?.parts?.scenes?.game);
    if (source !== this || !drawn || !show || show.light || show.slow || this.host.preview || !this.registry.graphics) return;
    this.registry.prepare(skin, this.helpers(skin), (sound) => showtime.sounds && show.sounds.ahead(sound));
  }

  // What the skin has for a fact of the game, asked for by the stage, `light` once the full one
  // failed. The game has this fact already: the card told it before.
  celebrate = (fact, light) => {
    const { registry, skin } = this;
    const { moment, styles = "" } = skin.parts;
    const known = () => (this.host._state("practice") ? skinState(this.card, this.input(this.said)) : null);
    const made = moment ? known() : null;
    const event = fact.type === "highlight" ? highlightOf(fact, made) : made?.told.find((item) => item.event.id === fact.id)?.event;
    if (!event) return undefined;
    const complain = (error) => registry.complain(skin, `failed in moment() for ${event.type} (${error?.message ?? error})`, error);
    const ui = helpersWith(this.helpers(skin), { effects: light ? "light" : this.effects });
    let before = made;
    const change = (size) => {
      const now = known() ?? before;
      const what = changeOf(before.state, now.state, { told: now.told, seen: lastTold(before.told), settings: false, still: false });
      const was = before.state;
      before = now;
      return { now: now.state, what: size ? Object.freeze({ cause: "size", events: [], before: was, animate: false }) : what };
    };
    try {
      return momentOf(registry.guarded(skin, () => moment(event, made.state, ui)), {
        ui,
        change,
        complain,
        state: made.state,
        styles: (more) => this.card.styles(`${more}${styles}`),
        dressed: (root) => !this.card.containerQueries() && new this.card.LegacyContainers(root),
        guarded: (action) => registry.guarded(skin, action),
        sound: (name) => registry.sound(skin, name),
      });
    } catch (error) {
      complain(error);
      return undefined;
    }
  };

  // The sounds of a scene: each of them once at a time, and all of them end with it. What goes round
  // and round goes on, so a scene can ask for it with every update. Any other one begins anew, as
  // with a dart that lands right behind the last one.
  play(skin, sounds, name, options) {
    const before = sounds.get(name);
    if (before?.loop && !before.ended) return before;
    before?.stop();
    const data = this.registry.sound(skin, name);
    const { show } = this.showtime;
    const begin = (one) => one.play(data, { ...options, key: `scene ${skin.id} ${name}` });
    const played = !data ? SILENT : show ? begin(show) : options?.loop ? this.awaited(begin) : SILENT;
    sounds.set(name, played);
    return played;
  }

  // A scene draws before the show of the card is there. What goes round and round begins with it.
  awaited(begin) {
    let real = null;
    let loud = null;
    const late = {
      loop: true,
      get ended() {
        return real ? real.ended : late.over === true;
      },
      stop() {
        late.over = true;
        real?.stop();
      },
      volume(...wanted) {
        loud = wanted;
        real?.volume(...wanted);
      },
    };
    this.early.push((show) => {
      if (late.over) return;
      real = begin(show);
      if (loud) real.volume(...loud);
    });
    return late;
  }

  // The middle -----------------------------------------------------------------------------

  standard() {
    this.end();
    this.middle.standard();
    this.tell();
  }

  // The middle stays empty for a skin that is on its way, as the standard look would only
  // flash; after a second it shows until the skin is there.
  wait() {
    const left = this.until - Date.now();
    if (left <= 0) return this.standard();
    this.middle.empty();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.settle(), left);
  }

  show() {
    const { skin, middle, registry } = this;
    this.dress(skin);
    if (!skin ? !registry.off : !skin.parts && !skin.trouble) return this.wait();
    const scene = skin?.trouble ? undefined : skin?.parts.scenes?.[middle.scene];
    const kind = kindOf(middle);
    if (!scene || registry.gaveUp(skin, kind)) return this.standard();
    if (!this.host.isConnected) return middle.empty();
    if (!this.size) this.build(skin);
    // A scene always has a room: it waits until the card has a place on the page.
    if (!this.size.width || !this.size.height) return;
    this.sources = this.now();
    const ui = this.helpers(skin);
    const made = this.make(skin, ui);
    if (!made) {
      if (typeof skin.parts.colors === "function") this.wear(skin, this.colorless(skin));
      return this.standard();
    }
    const text = JSON.stringify([made.state, ui.language, ui.motion, ui.effects, this.scheme, this.host._hass.locale]);
    if (text === this.refused) return this.standard();
    if (text === this.shown?.text) return;
    const began = performance.now();
    try {
      const drawn = registry.guarded(skin, () => this.scene(skin, scene, made, ui, text));
      if (!drawn) {
        this.standard();
        this.refused = text;
      }
    } catch (error) {
      registry.failed(skin, kind, error);
      this.standard();
      this.refused = text;
    }
    const took = Math.round(performance.now() - began);
    if (took > SLOW) registry.hint(skin, `a drawing of ${kind} took ${took} ms, above ${SLOW} a dart feels late`);
  }

  // What the state is made of: what the practice game says, without the tricks that nobody wants
  // on this scoreboard, also not among those of the evening.
  get attributes() {
    const { attributes } = this.host._state("practice");
    const { moments: facts = [], evening } = attributes;
    const wanted = (trick) => this.showtime.wants({ ...trick, type: "trick" });
    return {
      ...attributes,
      moments: facts.filter((fact) => this.showtime.wants(fact)),
      evening: { ...evening, tricks: (evening?.tricks ?? []).filter(wanted) },
    };
  }

  input(said = this.middle) {
    const { card, host } = this;
    const { data, ui, pad } = said;
    const { plan } = data.view;
    return {
      view: data.view,
      attributes: this.attributes,
      throws: card.visitThrows(host._state("visit")).slice(0, 3),
      ui: { ...ui, fill: card.fill },
      planName: plan ? card.planName(plan, ui) : null,
      tournament: data.label,
      board: { name: host._deviceName(), status: host._status()[0], byHand: host._manualBoard() },
      room: this.place(pad),
    };
  }

  place(pad) {
    const { card, host, size } = this;
    return {
      width: 0,
      height: 0,
      ...size,
      keypad: pad ? (pad.board ? "board" : "keys") : null,
      screen: card.onCast() ? "cast" : host._fullscreen ? "full" : "card",
      preview: host.preview,
    };
  }

  // The state now. A shape that follows it gives the scene another size, which is part of it.
  make(skin, ui) {
    const { shape } = skin.parts;
    const { scene, data } = this.middle;
    if (scene === "planResult") {
      // A shape that follows the game has none to follow.
      if (this.stage && typeof shape === "function") this.shape(null);
      return { state: planState(this.card, { ...data, ui: this.middle.ui, room: this.place(null) }), told: [] };
    }
    const made = skinState(this.card, this.input());
    if (!made || typeof shape !== "function") return made;
    if (!this.stage) this.build(skin);
    const { width, height } = this.size;
    try {
      this.shape(shape(made.state, ui));
    } catch (error) {
      this.registry.complain(skin, `failed in shape (${error?.message ?? error})`, error);
    }
    this.size = this.measure();
    return width === this.size.width && height === this.size.height ? made : skinState(this.card, this.input());
  }

  // Draws a state, or says that this game looks standard.
  scene(skin, scene, { state, told }, ui, text) {
    const { colors } = skin.parts;
    const game = state.scene === "game";
    if (game && typeof colors === "function") this.wear(skin, this.asked(colors, state, ui));
    const drawing = scene(state, ui);
    if (drawing === null) return false;
    if (!(drawing instanceof Html) && typeof drawing?.mount !== "function") throw new TypeError(nonsense(drawing));
    if (!this.stage) this.build(skin);
    const { shown } = this;
    const [facts, before] = [JSON.stringify([ui.language, ui.motion, ui.effects, this.scheme]), shown?.state ?? null];
    this.shown = { state, text, facts };
    if (drawing instanceof Html) {
      if (!this.room || this.living) this.enter();
      render(this.room, drawing);
      // The update took what an older browser knows of the containers.
      this.containers?.later();
    } else {
      const fresh = this.living?.scene !== drawing;
      if (fresh) this.mount(skin, drawing, state, ui);
      // Nobody saw what happens while it is scrolled away: it is there at once, as after a pause.
      const { eye } = this.living;
      const still = ui.motion === "reduced" || document.hidden || eye.away;
      const known = fresh ? null : before;
      const settings = facts !== shown?.facts;
      const steps = game
        ? changesTo(known, state, { told, seen: this.seen, settings, still })
        : [{ state, change: calmChange(known, state, settings) }];
      this.living.drawn = false;
      for (const step of steps) this.living.live.update(step.state, step.change, this.living.ui);
      if (eye.away) eye.once();
    }
    this.seen = lastTold(told);
    return true;
  }

  // An empty room, for each scene a new one.
  enter() {
    this.leave();
    this.room = element("room");
    this.stage.shadowRoot.append(this.room);
  }

  mount(skin, scene, state, ui) {
    this.enter();
    const ended = new AbortController();
    const sounds = new Map();
    // Whether it is scrolled away, and a way to one picture there, see livingHelpers().
    const eye = { away: false, flush: () => this.flush() };
    const living = { scene, ended, sounds, eye, live: null };
    const kind = kindOf(this.middle);
    this.living = living;
    const run = (action) => {
      try {
        // Only the first frame after an update has the mark: sixty times a second is too often.
        if (living.drawn) return action();
        living.drawn = true;
        return this.registry.guarded(skin, action);
      } catch (error) {
        this.registry.failed(skin, kind, error);
        this.refused = this.shown.text;
        this.standard();
        return false;
      }
    };
    const play = (name, options) => this.play(skin, sounds, name, options);
    living.ui = livingHelpers(ui, this.room, ended.signal, run, { play, scene: eye });
    // A browser has few WebGL contexts and takes the oldest one away for a new one: a scene that
    // lost its own begins anew. One that loses it again and again gives it back itself, or sits on
    // a graphics card that can't: without its picture it makes room for the standard look then, and
    // where only a helper of it is gone, it goes on as it is.
    const lost = ({ target }) => {
      this.renewed = this.renewed.filter((time) => Date.now() - time < 60000);
      if (this.renewed.length >= MOST_RENEWED) {
        this.registry.hint(skin, "a scene lost its WebGL context again and again: give none back while it shows");
        const { width, height } = target.getBoundingClientRect();
        if (width * height * 2 < this.size.width * this.size.height) return;
        this.refused = this.shown.text;
        this.standard();
        return;
      }
      this.renewed.push(Date.now());
      this.leave();
      this.shown = null;
      this.later();
    };
    this.room.addEventListener("webglcontextlost", lost, { capture: true, signal: ended.signal });
    living.live = scene.mount(this.room, state, living.ui);
    if (typeof living.live?.update !== "function") {
      throw new TypeError("mount() has to return { update(state, change, ui) { … } }");
    }
  }

  // The scene that shows ends.
  leave() {
    const { living } = this;
    this.living = null;
    living?.ended.abort();
    for (const sound of living?.sounds.values() ?? []) sound.stop();
    try {
      living?.live?.destroy?.();
    } catch (error) {
      this.registry.complain(this.skin, `failed in destroy() (${error?.message ?? error})`, error);
    }
    this.room?.remove();
    this.room = null;
  }

  helpers(skin) {
    if (this.helped?.skin !== skin) {
      const about = () => ({
        hass: this.host._hass,
        scheme: this.asking ? (this.dark ? "dark" : "light") : this.scheme,
        motion: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduced" : "full",
        effects: this.effects,
        alone: this.showtime.only,
      });
      const settings = settingsOf(skin.settings, this.host._config[`skin_${skin.id}`], this.color);
      const file = (name) => this.registry.address(skin, name);
      const hint = (text) => this.registry.hint(skin, text);
      const load = async (name) => (await this.registry.keep(skin, name)).address;
      const film = (name, options) => {
        const { show } = this.showtime;
        if (!show) throw new Error("ui.film() is an answer of moment(), and nothing for a scene");
        const read = (address) => this.registry.read(skin, address);
        const kept = (address) => this.registry.keptAt(skin, address);
        return filmOf(show.film, { file, kept, read, sound: (one) => this.registry.sound(skin, one) })(name, options);
      };
      this.helped = { skin, ui: helpers(this.card, { about, settings, file, load, film, hint }) };
    }
    return this.helped.ui;
  }
}

// What this page, or the one before it in this tab, has loaded again for.
const loadedAgain = {
  has(key) {
    try {
      return window.sessionStorage.getItem(LOADED_AGAIN) === key;
    } catch {
      return false;
    }
  },
  add(key) {
    try {
      window.sessionStorage.setItem(LOADED_AGAIN, key);
    } catch {
      // A browser that keeps nothing for this page offers it again.
    }
  },
};

function againButton(words, key) {
  const button = Object.assign(document.createElement("button"), { type: "button", className: "look-again", textContent: words });
  button.addEventListener("click", () => {
    loadedAgain.add(key);
    window.location.reload();
  });
  return button;
}

// The clip of a highlight as an event for a skin, where its player is one of this game.
function highlightOf({ id, seat, points, checkout, label, film }, made) {
  const player = made?.state.game.players.find((one) => one.seat === seat);
  return player && Object.freeze({ id, type: "highlight", player, points, checkout, label, film });
}

function kindOf({ scene, data }) {
  const { drill, bullOff, cricket, party } = data.view;
  if (scene !== "game") return scene;
  return bullOff ? "bull_off" : ((drill ?? cricket ?? party)?.kind ?? "x01");
}

// What to do about something that a scene must not return.
function nonsense(drawing) {
  if (drawing === undefined) return "the scene returned nothing: return ui.html`…`, or null for the standard look";
  if (typeof drawing?.then === "function") return "the scene is async: it has to return its HTML at once";
  if (typeof drawing === "string") return "the scene returned a plain text: write ui.html before it";
  return `the scene returned ${Array.isArray(drawing) ? "an array" : `a ${typeof drawing}`}: return ui.html\`…\``;
}
