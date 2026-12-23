/*
 * The skins of the page: those that their files push into window.homedartsSkins, with the
 * parts that the card loads once somebody has chosen one, and what is wrong with them.
 */

import { Live } from "./live.js";
import { settingFault, wordsOf } from "./settings.js";

const PARTS = ["colors", "styles", "fonts", "scenes", "shape", "moment", "prepare", "sounds"];
const FIELDS = ["id", "name", "version", "api", "issues", "settings", "from", "file", ...PARTS];
const SCENES = ["game"];
const API = 1;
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
// A mark that is younger belongs to another page that draws at this very moment.
const MOMENT = 2000;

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

// A skin as the page knows it: what its file said, and what became of its parts.
class Skin {
  constructor(said) {
    const { id, version, api, issues, settings, from, file } = said;
    Object.assign(this, { id, name: said.name ?? id, version: String(version ?? ""), issues, from, file });
    this.settings = [];
    this.said = { settings, api };
    // The parts, once they are there; those of a small skin are at once.
    this.parts = file ? null : said;
    // Why the skin can't show: "newer", "loading" failed, or "hung" a page.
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
    return `${wordsOf(this.name, "en")} ${this.version}`.trim();
  }
}

export class Registry {
  constructor(load = (address) => import(address)) {
    this.known = new Map();
    // The looks of the cards on the page.
    this.looks = new Set();
    this.load = load;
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

  add(said) {
    const id = said?.id;
    if (typeof id !== "string" || !/^[a-z][a-z0-9-]{1,31}$/.test(id) || id === "standard") {
      console.warn(`HomeDarts: a skin needs an id of 2 to 32 lower-case letters, digits and hyphens, not ${JSON.stringify(id)}`);
      return;
    }
    const skin = new Skin(said);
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
    } else this.check(skin, said);
    // Whoever makes a skin has mended it by now.
    if (this.isHung(skin) && !this.live?.running) {
      skin.trouble = "hung";
      this.complain(skin, "stopped the page twice, so it stays off until it has another version");
    }
    for (const look of this.looks) look.changed(id);
  }

  check(skin, said) {
    for (const field of Object.keys(said)) {
      if (!FIELDS.includes(field)) this.hint(skin, `${field} is no part of a skin${meant(field, FIELDS)}`);
    }
    if (!wordsOf(skin.name, "en")) this.hint(skin, "name needs a text, or one for each language with en");
    if (!skin.version) this.hint(skin, "version is missing, by which a browser tells new files from old ones");
    if (!/^https:\/\//.test(skin.issues ?? "")) this.hint(skin, "issues needs the page where people report what is wrong");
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
    if (/@font-face/.test(parts.styles ?? "")) this.hint(skin, "@font-face in styles does nothing: use fonts");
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
    for (const look of this.looks) look.changed(skin.id);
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
    for (const { family, file, weight = "normal", style = "normal" } of skin.parts.fonts ?? []) {
      try {
        const font = new window.FontFace(family, `url("${this.address(skin, file)}")`, { weight, style, display: "swap" });
        document.fonts.add(font);
        skin.fonts.push(font);
      } catch (error) {
        this.hint(skin, `the font ${family} can't be used: ${error.message}`);
      }
    }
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
