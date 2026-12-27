/*
 * The skins of the page: those that their files push into window.homedartsSkins, with the
 * parts that the card loads once somebody has chosen one, and what is wrong with them.
 */

import { Live } from "./live.js";
import { readPicture } from "./picture.js";
import { nameIn, rowsOf, settingFault, wordsOf } from "./settings.js";

const PARTS = ["colors", "styles", "fonts", "scenes", "shape", "moment", "prepare", "sounds", "pictures", "pages"];
const FIELDS = ["id", "name", "version", "api", "issues", "about", "author", "picture", "needs", "settings", "from", "file", ...PARTS];
const SCENES = ["game", "planResult"];
const API = 1;
// The version of HomeDarts that a skin can ask for, as a text: the number 2.30 is 2.3.
const isVersion = (needs) => typeof needs === "string" && /^\d+\.\d+(?:\.\d+)?$/.test(needs);
// What draws WebGL with the processor, by the names that browsers have for it.
const PROCESSOR = /swiftshader|llvmpipe|softpipe|software|basic render/i;
// A file that doesn't come is asked for again after these milliseconds: a tablet wakes up
// before its Wi-Fi does.
const TRIES = [1000, 3000, 10000, 30000];
// An address to leave as it is: what a program made is there already, and what Home Assistant has
// signed for this page is valid only without a word more.
const complete = (address) => /^(?:blob|data):/.test(address) || /[?&]authSig=/.test(address);
// A sound of so many bytes is a hit, which is decoded ahead of time. A long one would fill the memory.
const HIT = 64000;
// What the full show needs is asked for again after so long, once it didn't come.
const PREPARE_AGAIN = 60000;
// A scene that failed so often stays off until the page loads again.
const MOST_FAILURES = 3;
// Where a page keeps what it draws, and which skins ended a page while it drew them.
const DRAWING = "homedarts-skin-drawing";
const HUNG = "homedarts-skins-hung";
const DAY = 86400000;
// So often the page looks for a skin that it doesn't have.
const SEEK_AGAIN = 60000;
// A mark that is younger belongs to another page that draws at this very moment.
const MOMENT = 2000;

// Whether a version such as 2.24 is newer than that of the cards, which has all three parts.
function newer(needs, version) {
  const [mine, theirs] = [needs, version].map((one) => one.split(".").map((part) => parseInt(part, 10)));
  for (const place of [0, 1, 2]) {
    const more = (mine[place] ?? 0) - theirs[place];
    if (more) return more > 0;
  }
  return false;
}

// How many letters two words differ by (Levenshtein).
function distance(one, other) {
  let row = Array.from({ length: other.length + 1 }, (_, place) => place);
  for (const [index, letter] of [...one].entries()) {
    const next = [index + 1];
    for (const [place, wanted] of [...other].entries()) {
      next.push(Math.min(row[place] + (letter === wanted ? 0 : 1), row[place + 1] + 1, next[place] + 1));
    }
    row = next;
  }
  return row[other.length];
}

// The name that somebody meant.
function meant(field, known) {
  const found = known.find((name) => distance(field.toLowerCase(), name) < 3);
  return found ? `, did you mean ${found}?` : "";
}

// Whether a skin says where its file came from, and not something else in that place.
function isAddress(from) {
  try {
    return Boolean(new URL(from));
  } catch {
    return false;
  }
}

const store = {
  read(key) {
    try {
      return JSON.parse(window.localStorage.getItem(key));
    } catch {
      return null;
    }
  },
  write(key, value) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // A browser that keeps nothing for this page.
    }
  },
};

// Words for each language, read once: a skin whose words break is none, and nobody meets them later.
const readOnce = (words) => (words && typeof words === "object" ? { ...words } : words);

// What somebody threw, which can be anything.
function wordsOfError(error) {
  try {
    return String(error?.message ?? error);
  } catch {
    return "an error without words";
  }
}

// A skin as the page knows it: what its file said, and what became of its parts.
class Skin {
  constructor(said) {
    const { id, version, api, about, author, picture, needs, settings, file } = said;
    const from = isAddress(said.from) ? said.from : undefined;
    const issues = typeof said.issues === "string" ? said.issues : undefined;
    Object.assign(this, { id, name: readOnce(said.name ?? id), version: String(version ?? ""), issues, about, author, picture, needs, from, file });
    this.settings = [];
    this.said = { settings, api };
    // The parts, once they are there; those of a small skin are at once.
    this.parts = file ? null : said;
    // Why the skin can't show: "newer", "loading" failed, "hung" a page, or "failed" when it was read.
    this.trouble = null;
    this.tries = 0;
    this.failures = new Map();
    this.fonts = [];
    // The functions that bring the data of its sounds, by their names.
    this.heard = new Map();
    // Its files in memory, by their names, and whether the full show has all that it needs:
    // null before somebody asked, false on the way. After a fault, not before `again`.
    this.kept = new Map();
    this.ready = null;
    this.again = 0;
    this.hinted = new Set();
  }

  get title() {
    return `${nameIn(this, "en")} ${this.version}`.trim();
  }
}

export class Registry {
  // `games` are the names of the games that the card knows, `version` is that of the cards, null where
  // nobody knows it, as on the website.
  constructor(load = (address) => import(address), { games = [], version = null } = {}) {
    this.games = games;
    this.version = version;
    this.known = new Map();
    // The looks of the cards on the page, and who else wants to know when a skin has changed.
    this.looks = new Set();
    this.watchers = new Set();
    this.load = load;
    // The skins that somebody chose and this page doesn't have, by their ids: when it looked for each,
    // and why it isn't there, "missing" or "unloaded". And what the page told the user of any skin.
    this.sought = new Map();
    this.told = new Set();
    // ?homedarts_skin=standard starts a page without skins, for a wall that shows none any more,
    // and ?homedarts_skin=live one that runs a skin anew whenever its author saves it.
    const asked = new URLSearchParams(window.location.search).get("homedarts_skin");
    this.off = asked === "standard";
    this.live = asked === "live" ? new Live(this) : null;
    this.readHung();
    // The array stays the one that the files push into, with a push of its own from now on: so
    // it doesn't matter which of them loads first.
    const pushed = Array.isArray(window.homedartsSkins) ? window.homedartsSkins : [];
    window.homedartsSkins = pushed;
    pushed.push = (...skins) => {
      Array.prototype.push.apply(pushed, skins);
      skins.forEach((skin) => this.add(skin));
      return pushed.length;
    };
    pushed.forEach((skin) => this.add(skin));
    this.follow();
  }

  // Whether a graphics card draws on this device, asked once for the page. Where the processor
  // has to do it, a 3D world takes seconds for a picture, and the scoreboard waits with it.
  get graphics() {
    if (this.drawn === undefined) {
      const canvas = document.createElement("canvas");
      const asked = { failIfMajorPerformanceCaveat: true };
      const context = canvas.getContext("webgl2", asked) ?? canvas.getContext("webgl", asked);
      // Chrome doesn't always count its own processor as a caveat, and yet it says what draws.
      const named = context?.getExtension("WEBGL_debug_renderer_info");
      const name = named ? String(context.getParameter(named.UNMASKED_RENDERER_WEBGL)) : "";
      this.drawn = Boolean(context) && !PROCESSOR.test(name);
      context?.getExtension("WEBGL_lose_context")?.loseContext();
    }
    return this.drawn;
  }

  // What the author of a skin should know, once for each page.
  hint(skin, text) {
    if (skin.hinted.has(text)) return;
    skin.hinted.add(text);
    console.info(`HomeDarts: the skin ${skin.title}: ${text}`);
    this.live?.tell(`· ${text}`);
  }

  // What a user should know: that a skin doesn't show, why, and whom to tell.
  complain(skin, text, error) {
    if (skin.hinted.has(text)) return;
    skin.hinted.add(text);
    const where = skin.issues ? ` Report it at ${skin.issues}` : "";
    console.warn(`HomeDarts: the skin ${skin.title} ${text}.${where}`, ...(error ? [error] : []));
    this.live?.tell(`✕ ${text}`);
  }

  // Registering ----------------------------------------------------------------------------

  // A skin is the work of somebody else: whatever is wrong with one costs that one alone, and all
  // the others are there.
  add(said) {
    let id = null;
    let skin = null;
    try {
      id = said?.id;
      if (typeof id !== "string" || !/^[a-z][a-z0-9-]{1,31}$/.test(id) || id === "standard") {
        console.warn(`HomeDarts: a skin needs an id of 2 to 32 lower-case letters, digits and hyphens, not ${JSON.stringify(id)}`);
        return;
      }
      skin = new Skin(said);
      this.take(skin, said);
    } catch (error) {
      const text = `can't be read (${wordsOfError(error)})`;
      if (skin) {
        skin.trouble = "failed";
        this.complain(skin, text, error);
      } else {
        const who = typeof id === "string" ? `the skin ${id}` : "a skin";
        console.warn(`HomeDarts: ${who} ${text}`, error);
        this.live?.tell(`✕ ${who} ${text}`);
      }
    }
    this.changed(id);
  }

  // A skin has come, or its parts have.
  changed(id) {
    for (const look of this.looks) look.changed(id);
    for (const tell of this.watchers) tell();
  }

  take(skin, said) {
    const { id } = skin;
    const before = this.known.get(id);
    if (before) {
      console.info(`HomeDarts: the skin ${skin.title} takes the place of ${before.title}`);
      before.fonts.forEach((font) => document.fonts.delete(font));
    }
    this.known.set(id, skin);
    this.live?.tell(`${skin.title} is there`);
    if (Number(skin.said.api) !== API) {
      skin.trouble = "newer";
      this.complain(skin, `is made for the interface ${skin.said.api}, and this HomeDarts has ${API}`);
    } else if (this.version && isVersion(skin.needs) && newer(skin.needs, this.version)) {
      skin.trouble = "newer";
      this.complain(skin, `needs HomeDarts ${skin.needs}, and this is ${this.version}`);
    } else this.check(skin, said);
    // Whoever makes a skin has mended it by now.
    if (this.isHung(skin) && !this.live?.running) {
      skin.trouble = "hung";
      this.complain(skin, "stopped the page twice, so it stays off until it has another version");
    }
  }

  check(skin, said) {
    for (const field of Object.keys(said)) {
      if (!FIELDS.includes(field)) this.hint(skin, `${field} is no part of a skin${meant(field, FIELDS)}`);
    }
    if (!wordsOf(skin.name, "en")) this.hint(skin, "name needs a text, or one for each language with en");
    if (!skin.version) this.hint(skin, "version is missing, by which a browser tells new files from old ones");
    if (!/^https:\/\//.test(skin.issues ?? "")) this.hint(skin, "issues needs the page where people report what is wrong");
    if (skin.about !== undefined && !wordsOf(skin.about, "en")) this.hint(skin, "about needs a sentence, or one for each language with en");
    if (skin.author !== undefined && typeof skin.author !== "string") this.hint(skin, "author has to be a name");
    if (skin.needs !== undefined && !isVersion(skin.needs)) this.hint(skin, 'needs has to be a version of HomeDarts as a text, such as "2.24"');
    if (skin.picture !== undefined && typeof skin.picture !== "string") this.hint(skin, "picture has to be the name of a file");
    else if (skin.picture && !complete(skin.picture) && !skin.from) this.hint(skin, "picture needs from: import.meta.url beside it");
    if (skin.file && !skin.from) this.hint(skin, "file needs from: import.meta.url beside it");
    for (const setting of Array.isArray(skin.said.settings) ? skin.said.settings : []) {
      const fault = settingFault(setting);
      if (fault) this.hint(skin, `the setting ${setting?.id} ${fault}`);
      else skin.settings.push(setting);
    }
    if (skin.parts) this.checkParts(skin);
  }

  checkParts(skin) {
    const { parts } = skin;
    const known = skin.file ? PARTS : FIELDS;
    if (skin.file && "default" in parts) {
      this.hint(skin, `${skin.file} exports its parts as default: export each by its name, such as export const scenes = { … }`);
    } else if (skin.file) {
      for (const part of Object.keys(parts)) {
        // What begins with _ is there for the tests of the skin.
        if (!known.includes(part) && !part.startsWith("_")) this.hint(skin, `${part} is no part of a skin${meant(part, known)}`);
      }
    }
    for (const scene of Object.keys(parts.scenes ?? {})) {
      if (!SCENES.includes(scene)) this.hint(skin, `scenes.${scene} is no scene of this HomeDarts${meant(scene, SCENES)}`);
    }
    if (parts.moment !== undefined && typeof parts.moment !== "function") {
      this.hint(skin, "moment has to be a function: moment(event, state, ui)");
      skin.parts = { ...parts, moment: undefined };
    }
    skin.pictures = new Map();
    for (const [game, said] of Object.entries(parts.pictures ?? {})) {
      const files = readPicture(said);
      if (typeof files === "string") this.hint(skin, `pictures.${game} ${files}`);
      else skin.pictures.set(game, files);
      if (!this.games.includes(game)) this.hint(skin, `pictures.${game} is no game of this HomeDarts${meant(game, this.games)}`);
    }
    if (/@font-face/.test(parts.styles ?? "")) this.hint(skin, "@font-face in styles does nothing: use fonts");
    if (/@property/.test(parts.styles ?? "")) this.hint(skin, "@property in styles does nothing: move something that every browser knows, such as stroke-dashoffset");
    this.addFonts(skin);
  }

  // Files ----------------------------------------------------------------------------------

  // The address of a file beside the first one of the skin: with what stands behind the name of
  // that one, such as the tag of the Marketplace, and with the version of the skin, as browsers
  // keep a file for a month. A file that failed once needs another address to be asked for again.
  address(skin, name) {
    if (complete(name)) return name;
    if (!skin.from) throw new Error("a file of a skin needs from: import.meta.url beside id");
    const url = new URL(name, skin.from);
    for (const [key, value] of new URL(skin.from).searchParams) url.searchParams.set(key, value);
    if (skin.version) url.searchParams.set("v", skin.version);
    if (skin.tries) url.searchParams.set("try", skin.tries);
    this.live?.asked(url.href);
    return url.href;
  }

  // A file of a skin in memory, once for the page: { blob, address }.
  keep(skin, name) {
    if (!skin.kept.has(name)) {
      const coming = this.get(this.address(skin, name)).then((blob) => {
        const kept = { blob, address: URL.createObjectURL(blob) };
        skin.kept.set(name, kept);
        return kept;
      });
      skin.kept.set(name, coming);
      // The next one who asks for it tries anew.
      coming.catch(() => skin.kept.delete(name));
    }
    return Promise.resolve(skin.kept.get(name));
  }

  // The data of a film, for its sound. A clip of the board plays once, so it doesn't stay in memory.
  async read(skin, name) {
    const blob = complete(name) ? await this.get(name) : (await this.keep(skin, name)).blob;
    return blob.arrayBuffer();
  }

  async get(address) {
    const answer = await window.fetch(address);
    if (!answer.ok) throw new Error(`${answer.status} ${address}`);
    return answer.blob();
  }

  // Where a file plays from at once, once it is in memory.
  keptAt(skin, name) {
    return skin.kept.get(name)?.address;
  }

  // What brings the data of one of the sounds of a skin, or null for a name that is none. A file is
  // the same each time, and what a program makes can be another sound each time.
  sound(skin, name) {
    const file = Object.entries(skin.parts.sounds ?? {}).find(([own]) => own === name)?.[1];
    // Decoding takes the bytes away, so each time gets its own copy of them.
    if (typeof file === "function") return async () => new window.Response(await file()).arrayBuffer();
    if (file) {
      if (!skin.heard.has(name)) skin.heard.set(name, async () => (await this.keep(skin, file)).blob.arrayBuffer());
      return skin.heard.get(name);
    }
    this.hint(skin, `${name} is none of its sounds`);
    return null;
  }

  // Gets what the full show of a skin needs, once for the page, when the browser has nothing
  // else to do. A sound that doesn't come leaves the show silent there; `ahead` decodes one.
  prepare(skin, ui, ahead) {
    if (skin.ready !== null || Date.now() < skin.again) return;
    const { prepare, sounds } = skin.parts;
    if (typeof prepare !== "function" && !sounds) {
      skin.ready = true;
      return;
    }
    skin.ready = false;
    const get = async () => {
      const heard = Object.entries(sounds ?? {}).map(([name, file]) =>
        typeof file === "function"
          ? null
          : this.keep(skin, file).then(({ blob }) => blob.size <= HIT && ahead(this.sound(skin, name))).catch(({ message }) => this.hint(skin, `the sound ${name} didn't load: ${message}`))
      );
      try {
        await Promise.all([typeof prepare === "function" ? prepare(ui) : null, ...heard]);
        skin.ready = true;
      } catch (error) {
        skin.ready = null;
        skin.again = Date.now() + PREPARE_AGAIN;
        this.complain(skin, `failed in prepare() (${error?.message ?? error})`, error);
      }
      for (const look of this.looks) look.later();
    };
    if (window.requestIdleCallback) window.requestIdleCallback(get, { timeout: 5000 });
    else setTimeout(get, 300);
  }

  // Loads the parts of a skin, once somebody has chosen it.
  async fetch(skin) {
    if (skin.parts || skin.trouble || skin.loading) return;
    skin.loading = true;
    const first = skin.tries;
    while (!skin.parts && !skin.trouble) {
      try {
        const parts = await this.load(this.address(skin, skin.file));
        skin.parts = parts;
        this.checkParts(skin);
      } catch (error) {
        const wait = error instanceof TypeError ? TRIES[skin.tries - first] : undefined;
        skin.tries += 1;
        if (wait === undefined) {
          skin.trouble = "loading";
          this.complain(skin, `didn't load ${skin.file}`, error);
        } else await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
    skin.loading = false;
    this.changed(skin.id);
  }

  // A file that was missing may be there now that the card is back.
  again(skin) {
    if (skin?.trouble !== "loading") return;
    skin.trouble = null;
    this.fetch(skin);
  }

  // A browser takes @font-face only from the page, never from the styles of a scene, and loads
  // such a font once a text needs it.
  addFonts(skin) {
    const fonts = skin.parts.fonts ?? [];
    if (!Array.isArray(fonts)) this.hint(skin, "fonts has to be a list, such as [{ family, file }]");
    for (const said of Array.isArray(fonts) ? fonts : []) {
      try {
        const { family, file, weight = "normal", style = "normal" } = said;
        const font = new window.FontFace(family, `url("${this.address(skin, file)}")`, { weight, style, display: "swap" });
        document.fonts.add(font);
        skin.fonts.push(font);
      } catch (error) {
        this.hint(skin, `the font ${said?.family} can't be used: ${error.message}`);
      }
    }
  }

  // Installed somewhere else ----------------------------------------------------------------

  // Home Assistant loads the resources of the dashboards with the page. A skin that somebody installs
  // on the phone meanwhile is missing on the tablet at the wall until that loads its page again. So the
  // page asks Home Assistant for the list, as every user may, and imports what is on it: never another
  // address, and each of them is one that Home Assistant loads itself with the next page. What the page
  // has already isn't run again, and what is still on its way is waited for.
  async seek(id, hass) {
    const now = Date.now();
    const { again = 0, trouble = null } = this.sought.get(id) ?? {};
    if (this.known.has(id) || now < again || typeof hass.callWS !== "function") return;
    const search = { again: now + SEEK_AGAIN, trouble };
    this.sought.set(id, search);
    const named = (file) => file.includes(id);
    let found = "missing";
    try {
      const list = await hass.callWS({ type: "lovelace/resources" });
      const files = list.filter(({ type }) => type === "module").map(({ url }) => new URL(url, hass.auth?.data?.hassUrl ?? window.location.href).href);
      if (files.some(named)) found = "unloaded";
      // Something else that was updated since would run a second time beside its older version.
      const there = new Map([...document.querySelectorAll("script[src]")].map(({ src }) => [src.split("?")[0], src]));
      const fresh = files.filter((file) => (there.get(file.split("?")[0]) ?? file) === file);
      for (const file of [...fresh.filter(named), ...fresh.filter((one) => !named(one))]) {
        if (this.known.has(id)) break;
        await this.load(file).catch((error) => console.warn(`HomeDarts: ${file} did not load`, error));
      }
    } catch (error) {
      found = "unloaded";
      console.warn("HomeDarts: Home Assistant did not say which skins are installed", error);
    }
    if (this.known.has(id)) return;
    search.trouble = found;
    for (const look of this.looks) look.tell();
  }

  // The name of a look, or what was asked for where nobody knows it.
  nameOf(id, language) {
    const skin = this.known.get(id);
    return skin ? nameIn(skin, language) : id;
  }

  // What a skin says of itself, for a page that shows them all. A picture whose address is none is
  // left out.
  saysOf(skin, language) {
    const { about, author, picture } = skin;
    const said = { name: nameIn(skin, language), about: wordsOf(about, language), author: wordsOf(author, language), picture: null };
    if (!picture || typeof picture !== "string") return said;
    try {
      return { ...said, picture: this.address(skin, picture) };
    } catch {
      return said;
    }
  }

  // And what it lets somebody set, with what holds of it.
  rowsOf({ settings }, stored, color, language) {
    return rowsOf(settings, stored, color, language);
  }

  // Faults ---------------------------------------------------------------------------------

  // A scene or a function of colors failed, in this kind of game.
  failed(skin, kind, error) {
    skin.failures.set(kind, (skin.failures.get(kind) ?? 0) + 1);
    this.complain(skin, `failed in ${kind} (${error?.message ?? error})`, error);
  }

  gaveUp(skin, kind) {
    return (skin.failures.get(kind) ?? 0) >= MOST_FAILURES;
  }

  // Errors that no card can catch, such as in a timer of a skin: the browser says in which
  // file they happened. A skin of the playground on the website has an address without a folder.
  follow() {
    const named = (where, error) => {
      for (const skin of this.known.values()) {
        const folder = skin.from && !/^blob:/.test(skin.from) && new URL(".", skin.from).href;
        if (folder && String(where).includes(folder)) this.complain(skin, `has an error (${error?.message ?? error})`, error);
      }
    };
    window.addEventListener("error", (event) => named(event.filename, event.error ?? event.message));
    window.addEventListener("unhandledrejection", (event) => named(event.reason?.stack, event.reason));
    for (const query of ["(prefers-reduced-motion: reduce)", "(prefers-color-scheme: dark)"]) {
      window.matchMedia(query).addEventListener?.("change", () => {
        for (const look of this.looks) look.later();
      });
    }
  }

  // Nothing can stop a loop without an end in a scene: the page stands still, and so does the
  // next one. So the card leaves a mark before each drawing and takes it off afterwards. A page
  // that finds one knows which skin ended the page before it, and the second one of a version
  // within a day switches that version off.
  readHung() {
    const drawn = store.read(DRAWING);
    this.hung = store.read(HUNG) ?? {};
    const now = Date.now();
    if (!drawn || now - drawn.at < MOMENT) return;
    store.write(DRAWING, null);
    const before = this.hung[drawn.skin];
    this.hung[drawn.skin] = { at: now, off: before?.off === true || now - (before?.at ?? 0) < DAY };
    store.write(HUNG, this.hung);
  }

  isHung(skin) {
    return this.hung[`${skin.id} ${skin.version}`]?.off === true;
  }

  // Runs what a skin does, with the mark around it.
  guarded(skin, action) {
    store.write(DRAWING, { skin: `${skin.id} ${skin.version}`, at: Date.now() });
    try {
      return action();
    } finally {
      store.write(DRAWING, null);
    }
  }
}
