/*
 * The picture of a game, on our new game screen and on a page of a skin: a still one, which is
 * there at once, and maybe a moving one, which comes once it is loaded and only then takes the
 * place of the still one.
 *
 * Thirty that move at once are too much for an old tablet, and for the eyes. So only a few of
 * those that somebody sees move, the chosen or touched game first and the others by turns, and none
 * where the device is slow or its user wants less: the still one has everything to say.
 */

import { escapeText, Html } from "./html.js";

const TAG = "homedarts-picture";

// The kinds of files that a browser plays and shows, for everything that a skin brings, by the
// ending of a file; films.py has the same for the films of the user. Nobody keeps a still picture in
// a GIF, and the first bytes of an SVG don't tell whether it moves, see movesAlone().
const KINDS = new Map([
  ...["mp4", "m4v", "mov", "webm"].map((ending) => [ending, "film"]),
  ...["webp", "avif", "png", "jpg", "jpeg"].map((ending) => [ending, "picture"]),
  ["gif", "gif"],
  ["svg", "svg"],
]);

// So many move at once. On a processor six times slower than that of a PC, each takes a sixth to a
// quarter of a core, and of its memory 10 to 20 MB as a GIF, a third of that as a film.
export const MOST = 6;
// Then others have their turn, in milliseconds.
const TURN = 8000;
// How often the page looks whether they may still move.
const LOOK = 1000;
// Whoever scrolls past needs no moving picture.
const SETTLED = 200;
// One comes after the other. The next one doesn't wait longer than that for the one before.
const PATIENCE = 8000;
// One that didn't load gets one more try: most of the gaps in a Wi-Fi are over by then.
const AGAIN = 60000;
// The still one of a skin that isn't there by then leaves its place to ours until it comes.
const EMPTY = 5000;
const FADE = 160;
// A still picture of a GIF needs no more pixels than any place for it has.
const LARGEST = 800;

// A tap is for the button around it.
const CSS = `
  :host {
    display: block; box-sizing: border-box; min-width: 24px; aspect-ratio: 1; border-radius: 22%; object-fit: cover; overflow: hidden;
    pointer-events: none; user-select: none;
  }
  .frame { position: relative; width: 100%; height: 100%; object-fit: inherit; }
  .frame > * { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: inherit; }
  .frame > .game-picture { border-radius: 0; }
  @supports not (aspect-ratio: 1) { .frame::before { content: ""; display: block; padding-top: 100%; } }
  .moving { opacity: 0; transition: opacity ${FADE}ms linear; }
  .moves > .moving { opacity: 1; }
  /* One that is see-through shows no still one below it. */
  .moves > :first-child { opacity: 0; transition: opacity 0s ${FADE}ms; }
`;

// What an address is of: "film", "picture", "gif", "svg", or null. A data address says so at its
// start, whatever its end looks like, and a file only at its end, whatever is in its name.
export function pictureKind(address) {
  const text = String(address).toLowerCase();
  if (!text.startsWith("data:")) return KINDS.get(/\.(\w+)$/.exec(text)?.[1]) ?? null;
  if (text.startsWith("data:video/")) return "film";
  if (!text.startsWith("data:image/")) return null;
  return ["gif", "svg"].find((kind) => text.startsWith(`data:image/${kind}`)) ?? "picture";
}

// What a skin says of the picture of a game, as { still, moving, film }: the names of its files, and
// whether the moving one is a film. A GIF alone is both. A text is what is wrong with it.
export function readPicture(value) {
  const { still, moving } = typeof value === "string" ? { still: value, moving: pictureKind(value) === "gif" ? value : undefined } : (value ?? {});
  const files = [still, moving].filter((file) => file !== undefined);
  if (!files.length || files.some((file) => typeof file !== "string")) {
    return "has to be the name of a file, or { still, moving } with the names of two";
  }
  if (pictureKind(still ?? moving) === "film") return 'is a film, which needs a still picture as well: { still: "….webp", moving: "….mp4" }';
  return { still: still ?? moving, moving: moving ?? null, film: pictureKind(moving) === "film" };
}

export const pictureHtml = (game, kind = "") =>
  new Html(`<${TAG}${kind && ` class="${kind}"`} aria-hidden="true" data-picture="${escapeText(game)}"></${TAG}>`);

export const picturesIn = (root) => [...root.querySelectorAll(TAG)];

// All that are on the page, and the one that somebody touched last.
const onPage = new Set();
let touched = null;
// Those that move now or will in a moment, in the order in which they come.
let chosen = [];
let coming = false;
let turned = 0;
let clock = null;
let soon = null;
let eye = null;

function choose() {
  const wanted = new Set([...onPage].filter((one) => one.wanted));
  if (Date.now() - turned >= TURN) {
    turned = Date.now();
    for (const one of chosen) one.turns += 1;
  }
  const first = (one) => one === touched || one.closest("[aria-pressed=true], [aria-selected=true], [aria-checked=true], [aria-current]") !== null;
  chosen = [...new Set([...wanted].map((one) => one.getRootNode()))]
    // As somebody reads them.
    .flatMap(picturesIn)
    .filter((one) => wanted.has(one))
    .map((one) => ({ one, turns: first(one) ? -1 : one.turns }))
    .sort((one, other) => one.turns - other.turns)
    .slice(0, MOST)
    .map(({ one }) => one);
  for (const one of onPage) if (!chosen.includes(one)) one.rest();
  bring();
}

async function bring() {
  if (coming) return;
  coming = true;
  for (let next; (next = chosen.find((one) => one.waits)); ) {
    let timer;
    const late = new Promise((resolve) => (timer = setTimeout(resolve, PATIENCE)));
    await Promise.race([next.move(), late]);
    clearTimeout(timer);
  }
  coming = false;
}

// Once whoever scrolls or moves the pointer is done.
function chooseSoon() {
  clearTimeout(soon);
  soon = setTimeout(choose, SETTLED);
}

// The picture of the thing below the finger, the pointer or the focus: of a button, its only one.
function touch(event) {
  for (const part of event.composedPath()) {
    const pictures = part.localName === TAG ? [part] : (part.querySelectorAll?.(TAG) ?? []);
    if (!pictures.length) continue;
    if (pictures.length === 1 && pictures[0] !== touched) {
      [touched] = pictures;
      chooseSoon();
    }
    return;
  }
}
const TOUCHES = ["pointerover", "pointerdown", "focusin"];

function seen(entries) {
  for (const { target, isIntersecting } of entries) target.seen = isIntersecting;
  chooseSoon();
}

function enter(picture) {
  if (onPage.has(picture)) return;
  if (!onPage.size) {
    turned = Date.now();
    clock = setInterval(choose, LOOK);
    document.addEventListener("visibilitychange", choose);
    for (const name of TOUCHES) document.addEventListener(name, touch, { capture: true, passive: true });
    eye = window.IntersectionObserver ? new window.IntersectionObserver(seen, { threshold: 0.5 }) : null;
  }
  onPage.add(picture);
  picture.seen = !eye;
  eye?.observe(picture);
  chooseSoon();
}

function leave(picture) {
  if (!onPage.delete(picture)) return;
  eye?.unobserve(picture);
  if (touched === picture) touched = null;
  chosen = chosen.filter((one) => one !== picture);
  if (onPage.size) return;
  clearInterval(clock);
  clearTimeout(soon);
  eye?.disconnect();
  document.removeEventListener("visibilitychange", choose);
  for (const name of TOUCHES) document.removeEventListener(name, touch, { capture: true });
}

// Whether a file moves by itself, which its first bytes tell: a GIF, and a WebP, an AVIF or a PNG
// that says so. null where another address doesn't hand them out. The browser has the file already.
export async function movesAlone(address) {
  try {
    const file = await (await window.fetch(address, { cache: "force-cache" })).blob();
    const head = new TextDecoder("latin1").decode(await file.slice(0, 65536).arrayBuffer());
    return (
      /^GIF8|^.{4}ftypavis/s.test(head) ||
      (/^RIFF.{4}WEBPVP8X/s.test(head) && (head.charCodeAt(20) & 2) > 0) ||
      (head.startsWith("\u2030PNG") && head.split("IDAT")[0].includes("acTL"))
    );
  } catch {
    return null;
  }
}

// The first picture of a file that may move, for good.
function drawn(image) {
  const canvas = document.createElement("canvas");
  // A drawing can come without a size.
  const [width, height] = [image.naturalWidth || LARGEST, image.naturalHeight || LARGEST];
  const share = Math.min(1, LARGEST / Math.max(width, height));
  Object.assign(canvas, { width: Math.round(width * share), height: Math.round(height * share) });
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const picture = (address) => Object.assign(document.createElement("img"), { alt: "", draggable: false, decoding: "async", src: address });

function film(address) {
  const video = document.createElement("video");
  // As attributes too: Safari reads them, and not what a script set.
  for (const name of ["muted", "playsinline", "loop"]) video.setAttribute(name, "");
  return Object.assign(video, { muted: true, disableRemotePlayback: true, src: address });
}

// The element that shows it. It asks the look of the card around it what the skin has.
class GamePicture extends HTMLElement {
  turns = 0;
  seen = false;
  // What shows now, as a text, so that an element that only moves on the page stays as it is.
  shown = null;
  // What the skin has for it, once the still one is there and a moving one can come.
  source = null;
  // The moving one, while it comes or shows, and what takes away the one that still fades.
  moving = null;
  gone = null;
  // From when on it may try again after one that didn't load.
  again = 0;
  // The clock of a still one that doesn't come.
  late = null;

  // Whoever draws the page anew takes a picture out and puts it back at once.
  connectedCallback() {
    queueMicrotask(() => this.isConnected && this.draw());
  }

  disconnectedCallback() {
    queueMicrotask(() => {
      if (this.isConnected) return;
      clearTimeout(this.late);
      leave(this);
      this.rest(0);
    });
  }

  // The look of the card in which it is, and whether something lies over it, such as a page.
  get around() {
    let covered = false;
    for (let place = this; place; place = place.parentNode ?? place.host) {
      covered ||= place.inert === true;
      if (place._look) return { look: place._look, covered };
    }
    return { look: null, covered };
  }

  get wanted() {
    if (!this.source || Date.now() < this.again || !this.seen || document.hidden) return false;
    const { look, covered } = this.around;
    return !covered && look !== null && look.moves;
  }

  get waits() {
    return this.source !== null && this.moving === null && Date.now() >= this.again;
  }

  draw() {
    const { look } = this.around;
    if (!look) return;
    const own = look.picture(this.dataset.picture);
    const shown = JSON.stringify(own ?? this.dataset.picture);
    if (shown === this.shown) {
      if (this.source) enter(this);
      return;
    }
    clearTimeout(this.late);
    leave(this);
    this.rest(0);
    this.shown = shown;
    this.source = null;
    this.again = 0;
    const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    this.sheet = document.createElement("style");
    this.frame = document.createElement("div");
    root.textContent = "";
    root.append(this.sheet, this.frame);
    if (own) this.load(look, own);
    else this.standard(look);
  }

  // The picture of the card.
  standard({ card, tinted }) {
    const { frame } = this;
    this.sheet.textContent = card.styles(`${card.GAME_PICTURES_CSS}${CSS}`);
    frame.className = tinted ? "frame tinted" : "frame";
    frame.innerHTML = card.gamePicture(this.dataset.picture);
    card.drawPictures(frame);
  }

  // The still one of the skin.
  load(look, own) {
    const { frame } = this;
    const mine = () => this.frame === frame;
    const image = picture(own.still);
    this.sheet.textContent = CSS;
    frame.className = "frame";
    const maybe = own.loose || own.still === own.moving;
    if (!maybe) frame.append(image);
    this.late = setTimeout(() => this.standard(look), EMPTY);
    image.onerror = () => {
      if (!mine()) return;
      look.lost(this.dataset.picture);
      this.draw();
    };
    image.onload = async () => {
      // What moves by itself shows its first picture alone, and moves by turns like all others. Where
      // nobody knows, it only stands.
      const alone = maybe && (own.still === own.moving || (await movesAlone(own.still)));
      if (!mine()) return;
      clearTimeout(this.late);
      this.sheet.textContent = CSS;
      frame.className = "frame";
      frame.textContent = "";
      frame.append(alone === false ? image : drawn(image));
      const moving = own.moving ?? (alone ? own.still : null);
      if (!moving) return;
      this.source = { moving, film: own.film };
      if (this.isConnected) enter(this);
    };
  }

  // Brings the moving one, and is done once it shows, or won't.
  async move() {
    const { look } = this.around;
    const { frame, source } = this;
    const moving = source.film ? film(source.moving) : picture(source.moving);
    moving.className = "moving";
    this.moving = moving;
    frame.append(moving);
    try {
      await (source.film ? moving.play() : moving.decode());
    } catch (error) {
      if (this.moving !== moving) return;
      this.again = this.again ? Infinity : Date.now() + AGAIN;
      this.rest(0);
      // A browser that saves the battery plays nothing by itself, which is no fault of the skin.
      if (error.name !== "NotAllowedError") look?.stays(this.dataset.picture);
      return;
    }
    if (this.moving !== moving) return;
    this.again = 0;
    frame.classList.add("moves");
  }

  // Back to the still one, at once where nobody sees it.
  rest(fade = FADE) {
    const { moving } = this;
    if (moving) {
      this.gone?.();
      this.moving = null;
      this.frame.classList.remove("moves");
      const timer = setTimeout(() => this.gone(), fade);
      this.gone = () => {
        clearTimeout(timer);
        this.gone = null;
        moving.remove();
        // A tablet decodes only a few films at once: this one gives its place back.
        moving.removeAttribute("src");
        moving.load?.();
      };
    }
    if (!fade) this.gone?.();
  }
}

if (!window.customElements.get(TAG)) window.customElements.define(TAG, GamePicture);
