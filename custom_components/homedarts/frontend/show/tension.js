/*
 * The tension before a dart that can win the leg, the set or the match: the edge of the
 * scoreboard beats like a heart, and with the sound on one hears it. Calm on purpose: it says
 * that this dart counts, and leaves the board and the scores as they are.
 */

const BEAT = 1.2;
// How loud, by what is at stake.
const VOLUME = { leg: 0.35, set: 0.45, match: 0.55 };
const RATE = 24000;

// Two beats and a pause, made of two falling tones: the buffer plays round and round.
function heartbeat(context) {
  const buffer = context.createBuffer(1, Math.round(RATE * BEAT), RATE);
  const data = buffer.getChannelData(0);
  for (const [start, loud, high] of [[0.02, 1, 70], [0.3, 0.7, 58]]) {
    for (let place = 0; place < RATE * 0.22; place += 1) {
      const time = place / RATE;
      // The tone falls as it fades, as a drum does.
      data[Math.round(start * RATE) + place] += loud * Math.exp(-time * 18) * Math.sin(2 * Math.PI * high * time * (1 - time));
    }
  }
  return buffer;
}

// So long a heart beats without a dart: whoever leaves a match there has left the room.
const RESTS = 180000;

export class Tension {
  // `play` plays a sound through the page's audio, `context()` is that audio.
  constructor(board, { play, context }) {
    this.board = board;
    this.play = play;
    this.context = context;
    this.stakes = null;
    this.wanted = null;
    this.clock = null;
    this.glow = null;
    this.sound = null;
  }

  // What the next dart can win: "leg", "set", "match", or null. `moved` says that something happened
  // in the game: where nobody throws for minutes, the heart rests until then.
  set(stakes, moved = true) {
    if (stakes === this.wanted && !moved) return;
    this.wanted = stakes;
    clearTimeout(this.clock);
    this.clock = stakes ? setTimeout(() => this.beat(null), RESTS) : null;
    this.beat(stakes);
  }

  beat(stakes) {
    if (stakes === this.stakes) return;
    this.stakes = stakes;
    this.sound?.stop();
    this.sound = null;
    this.glow?.remove();
    this.glow = null;
    if (!stakes) return;
    this.glow = document.createElement("div");
    this.glow.className = `tension ${stakes}`;
    this.glow.setAttribute("aria-hidden", "true");
    this.board.append(this.glow);
    const context = this.context();
    if (context) this.sound = this.play(heartbeat(context), { key: "tension", loop: true, volume: VOLUME[stakes] ?? VOLUME.leg });
  }
}

export const TENSION_CSS = (colors) => `
  .tension {
    position: absolute; inset: 0; z-index: 3; pointer-events: none; border-radius: inherit; opacity: .3;
    box-shadow: inset 0 0 clamp(30px, 7cqi, 110px) clamp(3px, .7cqi, 12px) ${colors.leg};
    animation: tension ${BEAT}s ease-in-out infinite;
  }
  .tension.match { box-shadow: inset 0 0 clamp(30px, 7cqi, 110px) clamp(3px, .7cqi, 12px) ${colors.match}; }
  @keyframes tension { 0%, 60%, 100% { opacity: .22; } 8% { opacity: .75; } 20% { opacity: .38; } 32% { opacity: .62; } }
  @media (prefers-reduced-motion: reduce) { .tension { animation: none; } }
`;
