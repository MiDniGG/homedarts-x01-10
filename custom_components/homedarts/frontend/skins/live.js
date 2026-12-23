/*
 * For whoever makes a skin: with ?homedarts_skin=live at the end of its address, a page looks
 * every second whether a file of a skin in the folder www has changed, runs that skin anew and
 * says in a corner what became of it. Only that page does, and only until it is closed.
 */

const EVERY = 1000;
const FOLDER = "/local/";
const NONE =
  "No skin in the folder www yet: add its file, such as /local/homedarts-mine.js, under Settings → Dashboards → ⋮ → Resources.";

// The address of a file in the folder www, without what stands behind its name.
function fileOf(address) {
  const { origin, pathname } = new URL(address, window.location.href);
  return origin === window.location.origin && pathname.startsWith(FOLDER) ? origin + pathname : null;
}
const folderOf = (file) => file.slice(0, file.lastIndexOf("/") + 1);
const markOf = ({ headers }) => headers.get("etag") ?? headers.get("last-modified");

// What the server says about a file now, past everything that the browser keeps.
async function ask(file, method) {
  try {
    const answer = await window.fetch(file, { method, cache: "no-store" });
    return answer.ok ? answer : null;
  } catch {
    return null;
  }
}

export class Live {
  constructor(registry) {
    this.registry = registry;
    // The scripts of the dashboards in that folder, and whether they register a skin.
    this.scripts = new Map();
    // Every file of the skins, with what tells one version of it from the next.
    this.files = new Map();
    this.running = false;
    this.lines = [NONE];
    this.sign = document.createElement("output");
    this.sign.style.cssText =
      "position:fixed;left:8px;bottom:8px;z-index:9999;max-width:calc(100vw - 40px);padding:6px 12px;border-radius:8px;" +
      "background:#111;color:#fff;font:13px/1.5 system-ui,sans-serif;white-space:pre-line;pointer-events:none;opacity:.92";
    document.body.append(this.sign);
    this.turn();
  }

  // What the skin and its card have to say, below the time of the last change.
  tell(text) {
    this.lines.push(text);
    this.show();
  }

  show() {
    this.sign.textContent = this.lines.slice(0, 6).join("\n");
  }

  // The card asked for this file of a skin.
  asked(address) {
    const file = fileOf(address);
    if (file && !this.files.has(file)) this.files.set(file, null);
  }

  // A skin runs once more as soon as it is found: a browser keeps its file for a month, so what
  // the page began with can be an old one.
  async find() {
    for (const { src } of document.querySelectorAll("script[src]")) {
      const file = fileOf(src);
      if (!file || this.scripts.has(file)) continue;
      const answer = await ask(file, "GET");
      if (!answer) continue;
      const skin = (await answer.text()).includes("homedartsSkins");
      this.scripts.set(file, skin);
      if (!skin) continue;
      this.files.set(file, markOf(answer));
      await this.run(file);
    }
  }

  async run(file) {
    this.lines = [`Live, ${new Date().toLocaleTimeString()}`];
    this.running = true;
    try {
      // The files beside it get the same address behind their names, see address() of the registry.
      await this.registry.load(`${file}?live=${Date.now()}`);
    } catch (error) {
      this.tell(`${file.slice(folderOf(file).length)}: ${error}. The playground names the line.`);
    }
    this.running = false;
  }

  async turn() {
    if (!document.hidden) {
      await this.find();
      const changed = new Set();
      for (const [file, before] of this.files) {
        const answer = await ask(file, "HEAD");
        const mark = answer && markOf(answer);
        if (!mark || mark === before) continue;
        this.files.set(file, mark);
        if (before) changed.add(folderOf(file));
      }
      for (const [file, skin] of this.scripts) if (skin && changed.has(folderOf(file))) await this.run(file);
      this.show();
    }
    setTimeout(() => this.turn(), EVERY);
  }
}
