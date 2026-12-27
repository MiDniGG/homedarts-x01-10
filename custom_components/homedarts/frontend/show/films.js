/*
 * The user's own films: files of the media folder that are named after their moment, see
 * films.py. One list for the page, as every board plays the same ones.
 *
 * A film has to be there when its moment comes, not seconds later. So the page gets them
 * while nothing else is to do, the greatest moments first, and keeps as many in memory as
 * fit; any other one comes over the network. With each it finds out whether the browser can
 * play it, long before the 180.
 */

import { rankOf } from "./stage.js";

// What the page keeps in memory, in bytes: some ten films of a few seconds.
const MOST_KEPT = 64_000_000;
// A larger film is read for its sound only from memory.
const MOST_READ = 24_000_000;
// How long a browser may think about whether it can play a film.
const ANSWER = 8000;
// The addresses of a home network. A browser that doesn't say whether it is on mobile data, as on an
// iPhone, says at least by which address it came.
const HOME =
  /^(?:[^.:]+|.+\.(?:local|localdomain|lan|home|internal|home\.arpa|fritz\.box)|(?:(?:10|127)\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+|\[(?:::1|f[cd]|fe80).*\])$/i;
export const atHome = (address) => HOME.test(new URL(address, window.location.href).hostname);

// A player as the name of a file can say it, as player_key of films.py: Anna-Lena is also
// anna lena. tests/fixtures/film_names.json has the cases of both.
export const playerKey = (name, nameKey) => nameKey(name.normalize("NFC")).replace(/[\s_-]+/g, " ").trim();

// The points of "180" and "100+", also behind checkout_, or null for another moment.
export function pointsOf(moment) {
  const [, finish, points, more] = /^(checkout_)?(\d+)(\+?)$/.exec(moment) ?? [];
  return points === undefined ? null : { finish: Boolean(finish), points: Number(points), more: Boolean(more) };
}

// How well a film fits a fact, or -1: exactly these points before that many or more, and
// both before a leg however it was won.
function fits(moment, fact) {
  const wanted = pointsOf(moment);
  // A trick has a name of its own, before the one for all of them.
  if (!wanted) return moment === fact.trick ? 1000 : moment === fact.type ? 0 : -1;
  // A film for points is none for a visit of Cricket, whose points count for nothing.
  const scored = fact.type === "visit" && fact.beds.length === 3 && !fact.bust && fact.worth?.unit === "points" ? fact.worth.value : null;
  const points = wanted.finish ? (fact.type === "leg_won" ? fact.checkout : null) : scored;
  if (typeof points !== "number") return -1;
  if (points === wanted.points && !wanted.more) return 1000;
  return wanted.more && points >= wanted.points ? 1 + wanted.points : -1;
}

export class Films {
  constructor({ fetch, nameKey }) {
    this.fetch = fetch;
    this.nameKey = nameKey;
    this.all = [];
    // What can't be a film, or can't be played here: { file, problem }.
    this.problems = [];
    this.folder = null;
    this.unnamed = [];
    this.keeping = null;
    // Whom to tell that the list, or what is known of a film, changed.
    this.watchers = new Set();
  }

  // The list as the integration has it now. What is still the same file stays in memory.
  take({ films, problems, folder }) {
    const same = (one, other) => ["file", "size", "changed"].every((key) => one[key] === other[key]);
    const before = this.all;
    this.all = films.map((film) => {
      const known = before.find((other) => same(film, other));
      // What didn't play before gets another chance: the network may have been away.
      const again = known && !known.plays ? { checked: false, plays: true } : {};
      return known ? Object.assign(known, { url: film.url, ...again }) : { ...film, kept: null, checked: false, plays: true };
    });
    for (const gone of before) if (!this.all.includes(gone) && gone.kept) URL.revokeObjectURL(gone.kept.address);
    this.unnamed = problems;
    this.folder = folder;
    this.tell();
  }

  tell() {
    const broken = this.all.filter((film) => !film.plays).map(({ file }) => ({ file, problem: "play" }));
    this.problems = [...this.unnamed, ...broken];
    for (const watcher of this.watchers) watcher();
  }

  // The film for a fact, by chance one of those that fit best: for one of its players before
  // one for everybody. `names` are the players by their seats.
  find(fact, names) {
    const seats = [fact.seat, ...(fact.winners ?? [])];
    const players = seats.map((seat) => names[seat]).filter(Boolean).map((name) => playerKey(name, this.nameKey));
    const found = this.all
      .filter((film) => film.plays && (film.player === null || players.includes(film.player)))
      .map((film) => ({ film, fit: fits(film.moment, fact) * 2 + (film.player === null ? 0 : 1) }))
      .filter(({ fit }) => fit >= 0);
    const best = Math.max(...found.map(({ fit }) => fit));
    const equal = found.filter(({ fit }) => fit === best);
    return equal.length ? equal[Math.floor(Math.random() * equal.length)].film : null;
  }

  // Where to play it from, the best first, and where its sound comes from. `once` says that the
  // network costs money: the film comes with its own sound then, as far as the browser lets it, and
  // isn't read a second time for it.
  source(film, once = false) {
    const { kept, picture, url } = film;
    const data = async () => {
      if (kept) return kept.blob.arrayBuffer();
      if (once) throw new Error("the film brings its own sound");
      return (await this.read(url)).arrayBuffer();
    };
    // A speaker of Home Assistant gets it from there.
    data.address = url;
    return {
      addresses: [...(kept ? [kept.address] : []), url],
      picture,
      sound: picture || (!kept && film.size > MOST_READ) ? null : data,
      heard: picture ? null : data,
    };
  }

  async read(url) {
    const answer = await this.fetch(url);
    if (!answer.ok) throw new Error(`${answer.status} ${url}`);
    return answer.blob();
  }

  // Gets the films one after the other, once for all scoreboards of the page.
  keep() {
    this.keeping ??= this.getAll().finally(() => (this.keeping = null));
    return this.keeping;
  }

  async getAll() {
    const kept = () => this.all.reduce((sum, film) => sum + (film.kept ? film.size : 0), 0);
    const wanted = [...this.all].sort((one, other) => rankOf(kindOf(one)) - rankOf(kindOf(other)) || one.size - other.size);
    for (const film of wanted) {
      if (!film.kept && kept() + film.size <= MOST_KEPT) {
        try {
          const blob = await this.read(film.url);
          film.kept = { blob, address: URL.createObjectURL(blob) };
        } catch {
          // Without the network, it is asked for once more with the next game.
          continue;
        }
      }
      if (film.checked) continue;
      film.plays = await this.check(film);
      film.checked = true;
      if (!film.plays) this.tell();
    }
  }

  // Whether the browser can play a film: it says so once it has read its beginning. One that it
  // couldn't get says nothing about the film.
  async check(film) {
    for (const address of this.source(film).addresses) {
      if (await answers(address, film.picture)) return true;
    }
    return !(await this.there(film));
  }

  async there({ kept, url }) {
    if (kept) return true;
    try {
      const answer = await this.fetch(url, { headers: { Range: "bytes=0-0" } });
      answer.body?.cancel?.().catch(() => {});
      return answer.ok;
    } catch {
      return false;
    }
  }

  // A film that somebody tried didn't play: returns whether that is the film's own fault.
  async failed(film, error) {
    if (error.unreadable && (await this.there(film))) film.plays = false;
    this.tell();
    return !film.plays;
  }
}

const kindOf = (film) => {
  const points = pointsOf(film.moment);
  return points ? (points.finish ? "leg_won" : "visit") : film.moment;
};

function answers(address, picture) {
  return new Promise((resolve) => {
    const shown = document.createElement(picture ? "img" : "video");
    const say = (plays) => {
      clearTimeout(timer);
      shown.removeAttribute("src");
      if (!picture) shown.load();
      resolve(plays);
    };
    // No answer is no "no": some browsers read a film only once it plays.
    const timer = setTimeout(() => say(true), ANSWER);
    shown.addEventListener(picture ? "load" : "loadedmetadata", () => say(true), { once: true });
    shown.addEventListener("error", () => say(false), { once: true });
    if (!picture) Object.assign(shown, { muted: true, preload: "metadata" });
    shown.src = address;
  });
}
