/*
 * A film as a moment: it starts without a tap, so it is silent, and its sound comes through
 * the page's own audio, see sound.js. It ends with its last picture.
 */

import { LONGEST } from "./stage.js";

// How long a picture stays, such as a GIF, which never says that it is over.
const PICTURE = 4000;
// A film that hasn't begun by then comes too late for its moment.
const BEGIN = 2500;

const FILL = "position:absolute;inset:0;width:100%;height:100%";

// The film's own sound, where it can't come through the page's audio. A browser that wants a
// tap for that stops the film, which then goes on silently.
function loud(video) {
  video.muted = false;
  video.play().catch(() => {
    video.muted = true;
    video.play().catch(() => {});
  });
}

// `addresses` are where the film is, the best first, as not every browser plays one from
// memory. `sound` is what the page's audio plays with it, or null for a silent one. `black`
// as "clear" shows what is below through the black of the film, over a dark ground. `heard` is
// its sound for a speaker of Home Assistant, which reads it there.
export function film({ addresses, picture = false, sound = null, heard = sound, over = "screen", ms, fit = "contain", black = "keep" }) {
  return {
    over,
    heard,
    ms: ms ?? (picture ? PICTURE : LONGEST),
    mount({ root, room, signal, play }) {
      const left = [...addresses];
      const shown = document.createElement(picture ? "img" : "video");
      shown.style.cssText = `${FILL};object-fit:${fit}`;
      if (black === "clear") root.host.style.mixBlendMode = "screen";
      else if (!/\.webm(\?|$)/i.test(addresses[addresses.length - 1])) room.style.background = "#000";
      const done = new Promise((ended, failed) => {
        const next = () => {
          if (!left.length) {
            const error = new Error(picture ? "the picture doesn't show" : "the film doesn't play");
            // The browser knows neither its format nor what is in it, or it didn't get it.
            failed(Object.assign(error, { unreadable: picture || shown.error?.code >= 3 }));
            return;
          }
          shown.src = left.shift();
          // The browser says why at the element; what play() says comes on top of it.
          if (!picture) shown.play().catch(() => {});
        };
        shown.addEventListener("error", next);
        if (picture) {
          shown.alt = "";
        } else {
          // As attributes too: Safari reads them, and not what a script set.
          for (const name of ["muted", "playsinline"]) shown.setAttribute(name, "");
          shown.muted = true;
          shown.disableRemotePlayback = true;
          const late = setTimeout(() => failed(new Error("the film doesn't begin")), BEGIN);
          signal.addEventListener("abort", () => clearTimeout(late));
          shown.addEventListener(
            "playing",
            () => {
              clearTimeout(late);
              const plays = sound && play(sound, { from: () => shown.currentTime }).heard;
              plays?.then((does) => does === false && !signal.aborted && loud(shown));
            },
            { once: true }
          );
          shown.addEventListener("ended", ended);
        }
        next();
      });
      room.append(shown);
      return {
        done,
        // A tablet decodes only a few films at once: this one gives its place back.
        destroy() {
          if (picture) return;
          shown.removeAttribute("src");
          shown.load();
        },
      };
    },
  };
}
