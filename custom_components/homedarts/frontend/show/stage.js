/*
 * The stage of a scoreboard: where a big moment plays, whoever made it, and what the card
 * keeps for itself then.
 *
 * - One at a time. A dart clears the stage. Without a dart, a greater moment takes the place
 *   of a smaller one, and a smaller one waits until the greater one is over.
 * - A moment always ends: by itself, by the clock, with a tap, with Escape, with a dart, once
 *   it is no longer true, or when nobody sees the page any more.
 * - The card has drawn the game before, so what plays never holds up a dart.
 * - Whatever a moment brought goes with it: its element, its sounds and its WebGL contexts.
 *
 * What plays for a fact is an answer: { over, ms, best, beside, through, heard, complain, mount(place) }.
 * `over` is the "scene", the "card" or the "screen", and a wish; `beside` says that the glow and
 * the confetti of the card come as well, `best` that it tells the best that the visit has set, `through` that taps go to what lies below, and
 * `heard` is the sound that it begins with, and `complain(error)` is told of a fault in place of the card. mount() fills `place` and returns { done, update, destroy }, each of them if it has
 * one; `done` is a promise. A place has:
 *
 * - `root`, a shadow root of its own, and `room`, an element in it that fills it
 * - `signal`, which is aborted at the end
 * - `play(sound, options)`, see sound.js
 * - `pace(milliseconds)`, for who draws by itself: how long each picture took
 */

// The facts of the games, the greatest first (docs/entities.md, "What the last visits did").
const GREATEST = [
  "match_won",
  "match_drawn",
  "leg_won",
  "leg_tied",
  "drill_finished",
  "personal_best",
  "player_out",
  "sent_back",
  "score_halved",
  "life_lost",
  "killer_made",
  "bull_off_won",
  "checkout_attempt",
  "number_closed",
  "number_shown",
  "number_claimed",
  "number_taken",
  "target_done",
  "bust",
  "trick",
  "visit",
  "dart",
  // The replay of a clip, which waits for all of them.
  "highlight",
];
export const rankOf = (type) => (GREATEST.includes(type) ? GREATEST.indexOf(type) : GREATEST.length);

// Nothing stays longer, whatever it says itself.
export const LONGEST = 20000;
// How long a moment stays that doesn't say it: a picture or a text is read by then.
const USUAL = 2500;
export const FADE = 240;
// What fails so early may be asked for once more, in its light form.
const EARLY = 3000;
// Below twelve pictures a second it is no show: the first pictures don't count, as a graphics
// card gets ready with them, and neither does a single long one, as when another program starts.
const SLOW = { after: 700, pictures: 14, milliseconds: 85 };

// The whole screen belongs to one moment, however many scoreboards a page has, and each
// moment shows there once.
export const wholeScreen = { stage: null, shown: new Set() };
const KEPT_SHOWN = 50;

// What stands for a sound that comes too late: its moment is over.
const SILENCE = Object.freeze({ ended: true, stop() {}, volume() {}, heard: Promise.resolve(null) });

// A browser has sixteen WebGL contexts, on Android eight, and takes the oldest one away for
// one more: that of the scoreboard. So those of a moment go back with it, but for a canvas that
// says `data-keep`, which its maker uses again.
function releaseContexts(root) {
  for (const canvas of root.querySelectorAll("canvas:not([data-keep])")) {
    try {
      const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      context?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      // It belongs to a worker, which ends with its maker.
    }
  }
}

export class Stage {
  // `host` is what the stage needs of its card: `board` and `main`, elements; `id` of the
  // board; `fills()`, whether a moment may cover the whole screen; `types()`, whether somebody
  // enters darts by hand; `alone()`, whether no scene is to be seen, as on a second screen;
  // `play()`, see sound.js; `ahead(heard, key)`, which takes the first sound of a moment to a
  // speaker, or returns null, see speaker.js; and `complain(error)`.
  constructor(host) {
    this.host = host;
    // Who may answer a fact, in this order: a function of the fact, of whether only the light
    // form will do, and of all facts that came with it. It returns an answer, null for nothing at all, or undefined.
    this.sources = [];
    this.playing = null;
    this.waiting = [];
    // The ends of the moments that fade at this moment.
    this.fading = new Set();
    this.slow = false;
  }

  // What happened since the last time. `facts` are new; `clear` says that a dart landed, or
  // that what plays is no longer true; `otherwise` shows the standard moment where a film was
  // to come and didn't. Returns whether what plays now or soon takes the place of that.
  follow({ facts, clear, otherwise = () => {} }) {
    if (clear) this.clear("dart");
    if (document.visibilityState === "hidden") return false;
    const next = this.choose(facts, false);
    if (!next) return next === null;
    next.otherwise = otherwise;
    const alone = !next.answer.beside;
    if (!this.playing) {
      this.start(next);
      return alone;
    }
    if (rankOf(next.fact.type) <= rankOf(this.playing.fact.type)) {
      this.end("greater", { next: false });
      this.start(next);
      return alone;
    }
    this.waiting = [...this.waiting, next].sort((one, other) => rankOf(one.fact.type) - rankOf(other.fact.type));
    return alone;
  }

  // The first answer, for the greatest fact that has one. Null is an answer as well: that this
  // moment shows nothing, not even the glow.
  // `all` are those that came together, for an answer that depends on them.
  choose(facts, light, all = facts) {
    for (const fact of [...facts].sort((one, other) => rankOf(one.type) - rankOf(other.type))) {
      for (const source of this.sources) {
        const answer = source(fact, light, all);
        if (answer === null) return null;
        if (answer) return { fact, answer, facts: all };
      }
    }
    return undefined;
  }

  // Where it may go: nobody enters darts through a moment, and only the top layer of the
  // browser covers a page for sure.
  place(over) {
    if (this.host.types()) return "scene";
    if (over !== "screen") return over === "scene" && !this.host.alone?.() ? "scene" : "card";
    return this.host.fills() && typeof this.host.board.showPopover === "function" ? "screen" : "card";
  }

  // `above` puts it over the list of films, where somebody tries one.
  start({ fact, answer, facts, otherwise, again = false, above = false }) {
    const { host } = this;
    const over = this.place(answer.over);
    if (over === "screen") {
      const key = `${host.id} ${fact.type} ${fact.id}`;
      // Another scoreboard of the board shows it, over this one as well.
      if (wholeScreen.shown.has(key) && !again) return;
      wholeScreen.stage?.end("greater", { next: false });
      wholeScreen.shown.add(key);
      if (wholeScreen.shown.size > KEPT_SHOWN) wholeScreen.shown.delete([...wholeScreen.shown][0]);
      wholeScreen.stage = this;
    }
    const layer = document.createElement("div");
    layer.className = `show-layer over-${over}${above ? " above" : ""}`;
    layer.setAttribute("aria-hidden", "true");
    if (over === "scene") {
      const { offsetTop: top, offsetLeft: left, offsetWidth: width, offsetHeight: height } = host.main;
      Object.assign(layer.style, { top: `${top}px`, left: `${left}px`, width: `${width}px`, height: `${height}px` });
    }
    const root = layer.attachShadow({ mode: "open" });
    const room = document.createElement("div");
    room.style.cssText = "position:absolute;inset:0;overflow:hidden";
    root.append(room);
    host.board.append(layer);
    if (over === "screen") {
      layer.popover = "manual";
      layer.showPopover();
    }
    const ended = new AbortController();
    const sounds = new Set();
    const complain = answer.complain ?? host.complain;
    const playing = { fact, facts, best: answer.best === true, otherwise, again, above, complain, layer, root, ended, sounds, live: null, began: Date.now(), pictures: [] };
    this.playing = playing;
    if (answer.through) {
      // A tap ends it and does what it was meant for, wherever on the card that is.
      layer.classList.add("through");
      host.board.addEventListener("pointerdown", this.tap, true);
    } else {
      // A tap on a moment ends it, and presses nothing below it: the whole tap is its own.
      layer.addEventListener("click", (event) => {
        event.stopPropagation();
        this.clear("tap");
      });
    }
    document.addEventListener("keydown", this.key, true);
    document.addEventListener("visibilitychange", this.unseen);
    let count = 0;
    // The first sound of the moment, once it comes from a speaker.
    let afar = null;
    const place = {
      root,
      room,
      signal: ended.signal,
      // Two scoreboards of a board play the same sounds in the same order, so the place in it
      // tells which one the other has played already.
      play: (sound, options) => {
        // As after a wait for a file, while a dart landed.
        if (playing.why) return SILENCE;
        count += 1;
        if (afar && count === 1) return afar;
        const played = host.play(sound, { ...options, key: `${fact.id}.${count}` });
        sounds.add(played);
        return played;
      },
      pace: (milliseconds) => this.pace(playing, milliseconds),
    };
    const mount = () => {
      const ms = Math.min(answer.ms > 0 ? answer.ms : USUAL, LONGEST);
      playing.clock = setTimeout(() => this.end("clock", { playing }), ms);
      playing.began = Date.now();
      try {
        playing.live = answer.mount(place) ?? {};
        playing.live.done?.then(
          () => this.end("done", { playing }),
          (error) => this.fail(error, playing)
        );
      } catch (error) {
        this.fail(error, playing);
      }
    };
    // Who tries a film hears it here.
    const shown = above || again ? null : host.ahead?.(answer.heard, `${fact.type} ${fact.id}`);
    if (!shown) {
      mount();
      return;
    }
    // It is heard seconds later, and nobody sees the moment before that: a tap goes to what is below.
    layer.style.visibility = "hidden";
    sounds.add(shown);
    shown.begins.then((heard) => {
      if (playing.why) return;
      if (heard) afar = { ended: false, stop() {}, volume() {}, heard: Promise.resolve(true) };
      layer.style.visibility = "";
      mount();
    });
  }

  // Escape ends the moment and nothing else, such as the list of films below it.
  key = (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    this.clear("escape");
  };

  tap = () => this.clear("tap");

  unseen = () => {
    if (document.visibilityState === "hidden") this.clear("hidden");
  };

  // What plays hears of the changes that don't end it.
  tell() {
    try {
      this.playing?.live?.update?.();
    } catch (error) {
      this.fail(error, this.playing);
    }
  }

  // A device that can't keep up gets the light form from now on, until the page loads again.
  pace(playing, milliseconds) {
    if (Date.now() - playing.began < SLOW.after) return;
    playing.pictures.push(milliseconds);
    if (playing.pictures.length < SLOW.pictures) return;
    const usual = playing.pictures.sort((one, other) => one - other)[playing.pictures.length >> 1];
    playing.pictures = [];
    if (usual <= SLOW.milliseconds) return;
    this.slow = true;
    this.end("slow", { playing });
  }

  // A moment that fails at once costs nobody the celebration: there is a lighter one.
  fail(error, playing) {
    if (playing.why) return;
    playing.complain(error);
    this.end("error", { playing, next: false });
    // Whoever tries a film hears why, however late it is.
    if (!playing.above && (Date.now() - playing.began > EARLY || this.playing)) {
      this.next();
      return;
    }
    const lighter = playing.again ? undefined : this.choose([playing.fact], true, playing.facts);
    if (lighter) this.start({ ...lighter, otherwise: playing.otherwise, again: true });
    else if (lighter === undefined) playing.otherwise(error);
  }

  // Nothing of what plays or waits is wanted any more.
  clear(why) {
    this.waiting = [];
    this.end(why);
  }

  // Ends what plays, with picture and sound fading together; at once where nobody sees it.
  end(why, { playing = this.playing, next = true } = {}) {
    if (!playing || playing.why) return;
    playing.why = why;
    clearTimeout(playing.clock);
    if (wholeScreen.stage === this) wholeScreen.stage = null;
    this.playing = null;
    document.removeEventListener("keydown", this.key, true);
    document.removeEventListener("visibilitychange", this.unseen);
    this.host.board.removeEventListener("pointerdown", this.tap, true);
    for (const sound of playing.sounds) sound.stop();
    const gone = () => {
      clearTimeout(gone.timer);
      this.fading.delete(gone);
      playing.ended.abort();
      try {
        playing.live?.destroy?.();
      } catch (error) {
        playing.complain(error);
      }
      releaseContexts(playing.root);
      playing.layer.remove();
    };
    if (why === "hidden") gone();
    else {
      playing.layer.classList.add("going");
      this.fading.add(gone);
      gone.timer = setTimeout(gone, FADE);
    }
    if (next) this.next();
  }

  // The card leaves the page, and everything with it, at once.
  leave() {
    this.clear("hidden");
    for (const gone of [...this.fading]) gone();
  }

  next() {
    const next = this.waiting.shift();
    if (next) this.start(next);
  }
}

export const STAGE_CSS = `
  .show-layer { position: absolute; z-index: 5; overflow: hidden; border-radius: inherit; transition: opacity ${FADE}ms ease-out; }
  .show-layer.over-card { inset: 0; }
  .show-layer.above { z-index: 7; }
  .show-layer.over-screen {
    position: fixed; inset: 0; width: 100vw; height: 100vh; height: 100dvh; max-width: none; max-height: none;
    margin: 0; padding: 0; border: none; border-radius: 0; background: none;
  }
  .show-layer.going { opacity: 0; }
  .show-layer:is(.going, .through) { pointer-events: none; }
`;
