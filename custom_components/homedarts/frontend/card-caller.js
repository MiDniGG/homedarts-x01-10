/*
 * The caller of one scoreboard: its button and what it tells about the sound, the voice pack that
 * the settings name, and the calls that the scoreboard brings.
 */

import { LOUDEST_VOICE } from "./entities.js";
import { onCast } from "./page.js";
import { documentation, escapeHtml, fill, language, voiceLanguage } from "./texts.js";
import {
  callNames,
  callerCalls,
  callerSounds,
  callerText,
  dartCalls,
  EXTRA_CALLS,
  inOneVoice,
  newsOf,
  soundsAhead,
  unsaid,
  voicePack,
  voicePackName,
} from "./caller.js";
import {
  callerAudio,
  callerComes,
  callerLeaves,
  callerTurns,
  callerVoice,
  cheer,
  CROWD,
  CROWD_AHEAD,
  desk,
  hushCrowd,
  loadAhead,
  loadReactions,
  loadSound,
  nextSound,
  playCall,
  react,
  reactionFile,
  readyCrowd,
  restoreSound,
  robotVoice,
  sayWords,
  showSound,
  SOUND_PATIENCE,
  soundTapped,
  soundUrl,
  switchSound,
  utter,
} from "./caller-voice.js";
import { passes } from "./caller-queue.js";
import { CALLER_TIP_CSS, CallerTip } from "./caller-tip.js";
import { BANDS, BED, bedOf, directed, isModest, isOver, RESULTS, soundsOfShow, victorySheet } from "./direction.js";
import { ASKING, CROWD_FIRST, followConnection, OPENING, sayingIn, sayingOf, sayingSounds, sayingWords, TONES } from "./sayings.js";
import { callPlace, SILENT_SPEAKER, speakerOf } from "./speaker.js";
import { victoriesOf } from "./victories.js";

// After how many milliseconds the card asks anew for a voice pack that lacked something.
const VOICE_AGAIN = 60_000;
// How long the first call with the name of a new player waits for its sound, in milliseconds:
// Home Assistant records it as the game begins. A dart ends the wait as it ends the call.
const NAME_WAIT = 1500;
// And how long a saying waits for its sentence in one go: nobody throws then.
const TAKE_WAIT = 3000;
// How long the words for a speaker wait for it: the first ones, and those behind others.
const TAKE_AFAR = { first: 2200, behind: 400 };
const ON_ITS_WAY = "on its way";
// Of three jokes, one gets a laugh: dry ones die when somebody laughs at each of them.
const LAUGHS = 1 / 3;
// How long the thumb stays that bans what the caller said, in milliseconds.
const THUMB = 10_000;
// What the caller says besides the numbers.
const ASIDES = ["saying", "opening"];
// The sounds of what the host says, in any language.
const HOSTED = /^say_[a-z]+_host_/;
// How long "Tap for sound" stays large, in milliseconds; the button says it from then on.
const TAP_HINT = 12_000;
const BETTER_VOICE = ["scoreboard.html#a-better-voice", "de/scoreboard.html#eine-bessere-stimme"];

export const CALLER_CSS = `${CALLER_TIP_CSS}
  /* After a reload, the browser wants a tap before it lets the page sound: any one will do. This
     one takes it for itself, as what lies below may enter a dart. It lies below the numbers, which
     nobody has to do without, and beside a keypad over the heading, where no key is. */
  .sound-hint { position: absolute; left: 50%; top: 68%; z-index: 5; transform: translate(-50%, -50%); width: max-content; max-width: 90%; }
  .with-pad > .sound-hint { top: 0; transform: translate(-50%, 0); }
  .sound-hint button {
    padding: .5em 1em; border: 3px solid var(--ad-accent-fill); border-radius: 999px; font: inherit; font-size: clamp(22px, 5cqi, 64px); font-weight: 700;
    cursor: pointer; color: #fff; background: rgba(0, 0, 0, .82);
  }
  .with-pad > .sound-hint button { font-size: 22px; }
  /* Never again, please: beside the button of the caller for a while after he said something.
     Finger-sized, and its row gets no higher when it comes. */
  .saying-ban {
    flex: none; width: 40px; height: 40px; margin-block: -4px; padding: 0; border-radius: 999px; font: inherit; font-size: 1.2em; cursor: pointer; color: inherit;
    border: 1px solid var(--ad-line, rgba(127, 127, 127, .4)); background: var(--ad-own-tile, none);
  }
  .saying-ban[hidden] { display: none; }
  /* What to do about a device without a voice, a row of its own in the header as the hint above. */
  .voice-hint { display: flex; align-items: center; gap: .8em; }
  .voice-hint[hidden] { display: none; }
  .voice-hint > span { flex: 1; }
  .voice-hint button {
    flex: none; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 999px; font: inherit; font-size: 1.4em; cursor: pointer; color: inherit; background: none;
  }
`;

// What comes in time, `nothing` for what doesn't.
function orNothing(coming, wait = TAKE_WAIT, nothing = null) {
  let late;
  const waits = new Promise((done) => (late = setTimeout(done, wait, nothing)));
  return Promise.race([coming, waits]).finally(() => clearTimeout(late));
}

const moment = (time) => new Promise((done) => setTimeout(done, Math.max(0, time)));

export class CardCaller {
  constructor(card) {
    this.card = card;
    // The voice pack, null while the browser's voice calls; its name, undefined until it was
    // asked for; the answer while it is on its way, and whether Home Assistant has no such pack.
    this.voice = null;
    this.gone = false;
    this.pack = undefined;
    this.coming = null;
    this.lacks = false;
    this.asked = 0;
    // The names whose sounds a call has waited for, who waits, and the news of the packs.
    this.missed = new Set();
    this.waiting = null;
    this.news = null;
    // What the header says of the voice, and whether a tap wants to know.
    this.hint = null;
    this.curious = false;
    this.landed = 0;
    this.parts = null;
    // The saying that the thumb bans, the one that waits to be heard from the speaker, and what
    // shows or hides the thumb.
    this.said = null;
    this.due = null;
    this.thumb = null;
    this.tip = new CallerTip(card);
    // Whether the pack has the words of the host.
    this.hosts = false;
    // The legs whose sounds are on their way and that have had their music, as it comes once in a leg, whether
    // this card has some playing, and the match that is celebrated.
    this.fetched = null;
    this.had = null;
    this.lies = null;
    this.celebrated = null;
    // The speakers of the board, see speaker.js, while the card is on the page.
    this.here = false;
    this.speaker = null;
  }

  get config() {
    return this.card._config;
  }

  get lang() {
    return voiceLanguage(this.card._hass);
  }

  // How loud he speaks: 1 as his pack was recorded, up to 2 for louder than that.
  get voiceVolume() {
    const volume = this.config.caller_volume;
    return Number.isFinite(volume) ? Math.min(LOUDEST_VOICE, Math.max(0, volume)) / 100 : 1;
  }

  // How loud everything around him is: only his voice gets louder than it was recorded.
  get volume() {
    return Math.min(1, this.voiceVolume);
  }

  // Whether this card has a switch for the sound at all: that of the caller or that of the show.
  get wants() {
    return !this.card.preview && Boolean(this.config.caller || this.card._showtime.hears);
  }

  // Whether the calls have a show around them now: whatever decides that, decides it here. Without the calls of
  // the results, it would build up to nothing.
  get shows() {
    return Boolean(this.config.call_show) && this.config.call_results !== false;
  }

  // Whether somebody at the board goes by the words, as they can't see it: whoever wants to hear each dart, the
  // route or the target. Nothing may make them late, and nothing is left out of them.
  get aids() {
    const { call_route: route, call_target: target } = this.config;
    return Boolean(dartCalls(this.config)) || route === true || target === true;
  }

  // What Home Assistant tells of the speakers.
  get told() {
    return this.speaker?.told ?? SILENT_SPEAKER;
  }

  // Whether somebody hears the caller, here or from a speaker.
  get speaks() {
    return this.told.on || (callerAudio.unlocked && !this.dumb && !this.told.muted);
  }

  // Whether nothing can speak here: neither the browser nor a pack.
  get dumb() {
    return callerAudio.voice === false && !this.voice && !this.coming;
  }

  // Whether the caller of this card has a voice for what the host says, here or from a speaker: not that of a
  // pack that lacks his words. A bot waits for him then, see BoardSpeaker.heard().
  get hosted() {
    const { caller, call_sayings: sayings } = this.config;
    const speaks = !this.dumb || (this.told.on && this.told.words);
    return Boolean(caller && sayings) && speaks && (!this.voice || this.hosts);
  }

  t = (key) => this.card._t(key);

  // The button and the hints ---------------------------------------------------------------------

  // The label stays; the pressed state and the speaker tell whether the caller is on.
  button() {
    if (!this.config.caller) return "";
    return (
      `<button class="caller-toggle" aria-pressed="false" title="${escapeHtml(this.t("caller_hint"))}">` +
      `<span class="caller-icon" aria-hidden="true">🔇</span><span class="caller-label">${escapeHtml(this.t("caller"))}</span></button>` +
      `<button type="button" class="saying-ban" hidden>👎</button>`
    );
  }

  voiceHint() {
    return (
      `<p class="voice-hint" role="status" hidden><span><span class="voice-words"></span> ` +
      `<a href="${documentation(BETTER_VOICE)}" target="_blank" rel="noreferrer">${escapeHtml(this.t("voice_better"))}</a></span>` +
      `<button type="button" aria-label="${escapeHtml(this.t("hint_close"))}">×</button></p>`
    );
  }

  soundHint() {
    return `<div class="sound-hint" role="status" hidden><button type="button"></button></div>`;
  }

  // The card is built anew.
  built(root) {
    const part = (name) => root.querySelector(name);
    this.parts = {
      button: part(".caller-toggle"),
      icon: part(".caller-icon"),
      label: part(".caller-label"),
      hint: part(".voice-hint"),
      words: part(".voice-words"),
      tap: part(".sound-hint"),
      ban: part(".saying-ban"),
    };
    this.tip.built(root);
    this.parts.ban?.addEventListener("click", () => this.ban());
    this.parts.button?.addEventListener("click", () => this.toggle());
    this.parts.tap.addEventListener("click", () => this.touch());
    part(".voice-hint button").addEventListener("click", () => {
      this.hint = null;
      this.show();
    });
  }

  come() {
    this.here = true;
    callerComes(this);
    window.addEventListener("homedarts-sound", this.changed);
    document.addEventListener("visibilitychange", this.seen);
  }

  leave() {
    this.here = false;
    this.link();
    callerLeaves(this);
    window.removeEventListener("homedarts-sound", this.changed);
    document.removeEventListener("visibilitychange", this.seen);
    clearTimeout(this.tapping);
    if (this.parts) this.parts.tap.hidden = true;
    this.tip.leave();
    this.offer(null);
    this.quiet();
    this.listen(false);
  }

  // Somebody looks at the page again, or for the first time.
  seen = () => {
    if (this.parts) this.show();
  };

  // The speakers of the board know each card that has something to hear, and what it can.
  link() {
    const { _deviceId: board, _hass: hass } = this.card;
    const speaker = this.here && board && this.wants ? speakerOf(board) : null;
    if (speaker !== this.speaker) this.speaker?.leave(this);
    this.speaker = speaker;
    const words = Boolean(this.voice || this.coming);
    speaker?.come(this, hass, { caller: Boolean(this.config.caller), words, sayings: this.hosted });
  }

  // They were switched on or off, or this page leads now. It only does with a voice, where another
  // one has one, so each asks for its own. Where somebody `muted` the caller, the show ends with him.
  heard(muted = false) {
    if (!this.parts) return;
    if (muted) {
      this.quiet();
      hushCrowd();
    }
    if (this.told.on) this.follow();
    if (this.told.leads && this.config.call_sounds) this.speaker.ready();
    this.look();
    this.card._showtime.switched();
    this.card._sheet?.follow();
  }

  // The sound of the page was switched on or off, came back or waits for a tap, or the browser
  // has told whether it has a voice.
  changed = () => {
    if (!this.parts) return;
    if (callerAudio.unlocked && this.wants) {
      if (this.config.caller && this.config.call_sounds) {
        readyCrowd();
        if (this.config.call_sayings || this.config.call_show) loadReactions();
      }
      this.follow();
    }
    this.look();
    this.card._showtime.switched();
  };

  // What the header has to say of the voice.
  look() {
    const speaks = this.config.caller && callerAudio.unlocked && !this.told.on;
    const taps = !this.card.preview && !this.card._overlay && !onCast();
    if (!speaks || (this.hint === "caller_no_voice_hint" && !this.dumb)) this.hint = null;
    if (speaks && taps && this.dumb && this.curious) {
      this.hint = "caller_no_voice_hint";
      this.curious = false;
    }
    if (speaks && taps && callerAudio.voice && !this.voice && !this.coming && robotVoice(this.lang)) this.hint = "caller_robot_hint";
    this.show();
  }

  show() {
    if (this.wants) restoreSound();
    this.link();
    const { button, icon, label, hint, words, tap } = this.parts;
    const { told, speaks: on } = this;
    const dumb = callerAudio.unlocked && this.dumb && !told.on;
    if (button) {
      button.setAttribute("aria-pressed", String(on));
      button.title = this.t(dumb ? "caller_no_voice_hint" : told.on ? "caller_speaker_hint" : "caller_hint");
      icon.textContent = on ? "🔊" : "🔇";
      label.textContent = this.t(dumb ? "caller_no_voice" : "caller");
    }
    this.tip.show();
    hint.hidden = !this.hint;
    if (this.hint) this.card._text(words, this.t(this.hint));
    // Once for a page, and not for ever: a screen without a touch would never get rid of it.
    const waits = callerAudio.waits && this.wants && !told.on;
    if (waits && !this.tapping) {
      this.card._text(tap.firstElementChild, this.t("sound_tap"));
      tap.hidden = false;
      this.tapping = setTimeout(() => (tap.hidden = true), TAP_HINT);
    }
    if (!waits) tap.hidden = true;
  }

  // Taps -----------------------------------------------------------------------------------------

  // The tap that unlocks the sound; a second tap mutes the caller again.
  toggle() {
    if (this.card.preview) return;
    this.curious = true;
    // Each time the caller is switched on, the pack is asked for anew, with the files copied
    // there since.
    this.pack = undefined;
    // With a speaker, the button is that of everybody who hears it.
    const shared = this.told.chosen && this.told.controls;
    const on = shared ? !this.speaks : !callerAudio.unlocked;
    const asked = shared && this.speaker.ask({ type: "homedarts/speaker_mute", muted: !on }).catch(() => {});
    if (callerAudio.unlocked !== on) switchSound(on);
    if (callerAudio.unlocked) {
      const loading = shared ? Promise.all([asked, this.follow()]) : this.follow();
      if (loading) {
        // Speaking inside the tap keeps browsers from blocking later calls. With a pack, a
        // breath does, and its own voice says the words.
        utter(" ", this.lang);
        // Not after a call that came first, nor once somebody switched the caller off.
        const { round } = callerVoice;
        const greeting = (this.greeting = {});
        loading.then(() => round === callerVoice.round && greeting === this.greeting && this.greet());
      } else this.greet();
    }
    this.look();
  }

  greet() {
    const { leads, on } = this.told;
    if (leads && on) this.speaker.turns.add({ kind: "on" }, this.cue);
    else callerTurns.add({ kind: "on" }, (call) => this.say(call));
  }

  // Any tap or key on the card gives back the sound that somebody wanted here, without a word:
  // it was meant for something else.
  touch() {
    this.tip.touch();
    if (this.wants && soundTapped() && this.config.caller) utter(" ", this.lang);
  }

  // The voice pack -------------------------------------------------------------------------------

  // The voice pack the card's settings name, asked for once; until Home Assistant answers,
  // and for a pack it does not know, the browser's voice calls. One that is still being
  // recorded, or that lacked a call, is asked for again after a while: the sounds of new
  // players come by themselves. Returns the promise of the answer that is on its way.
  follow() {
    const pack = this.config.caller ? voicePackName(this.config.caller_voice) : null;
    const again = this.lacks && Date.now() - this.asked >= VOICE_AGAIN;
    if (this.pack === pack && !again) return this.coming;
    if (this.pack !== pack) {
      Object.assign(this, { voice: null, gone: false });
      this.missed.clear();
    }
    this.pack = pack;
    this.lacks = false;
    this.asked = Date.now();
    const hass = this.card._hass;
    const asks = pack && typeof hass.callWS === "function" && typeof hass.fetchWithAuth === "function";
    this.coming = asks ? this.load(pack) : null;
    this.listen(asks);
    return this.coming;
  }

  // Home Assistant tells of new sounds, such as the name of somebody who has just joined.
  listen(on) {
    if (Boolean(this.news) === Boolean(on)) return;
    if (on) {
      const told = ({ pack }) => pack === this.pack && this.load(pack);
      const { connection } = this.card._hass;
      this.news = connection?.subscribeMessage(told, { type: "homedarts/voice_pack_changes" }).catch(() => () => {});
    } else {
      this.news.then((stop) => stop());
      this.news = null;
      // Whatever changes until somebody listens again.
      this.lacks = true;
      this.asked = 0;
    }
  }

  async load(pack) {
    let voice = null;
    let gone = false;
    try {
      voice = voicePack(await this.card._hass.callWS({ type: "homedarts/voice_pack", pack }));
    } catch (error) {
      // An unknown pack leaves the calls to the browser's voice. Without an answer, as
      // while the Wi-Fi is away, the sounds from before stay.
      gone = error?.code === "not_found";
      if (!gone) voice = this.voice;
    }
    if (this.pack !== pack) return;
    Object.assign(this, { voice, gone });
    this.hosts = Boolean(voice) && [...voice.sounds.keys()].some((key) => HOSTED.test(key));
    this.lacks = !voice;
    this.coming = null;
    this.ahead();
    this.look();
    this.card._sheet?.follow();
    this.waiting?.();
  }

  // Brings the sounds that this game may need before their calls do. Where nobody plays, a page
  // that is only looked at loads none.
  ahead() {
    const state = this.card._callerState;
    if (!this.voice || !callerAudio.context || !state || (state.mode === "idle" && !state.darts)) return;
    loadAhead(this.pack, soundsAhead(this.voice, state, this.config).map(soundUrl), this.fetch);
  }

  fetch = (url) => this.card._hass.fetchWithAuth(url);

  // Calls ----------------------------------------------------------------------------------------

  // What a new state of the game means for the calls; `more` are those of the tournament, which
  // tell of the next match before it begins.
  announce(previous, current, more) {
    const { told } = this;
    const here = callerAudio.unlocked;
    if (!this.config.caller || this.card.preview || told.muted || !(here || told.on)) {
      this.quiet();
      return;
    }
    this.follow();
    const board = this.card._deviceId;
    const news = previous && newsOf(previous, current);
    const calls = callerCalls(previous, current, this.config, news);
    const begins = calls.findIndex(({ kind }) => EXTRA_CALLS.includes(kind));
    calls.splice(begins < 0 ? calls.length : begins, 0, ...more);
    const saying = this.saying(news, current);
    // The host speaks before the game begins, all others once everything is said.
    const starts = saying?.kind === "opening" ? calls.findIndex(({ kind }) => kind === "game_on") : -1;
    if (saying) calls.splice(starts < 0 ? calls.length : starts, 0, saying);
    this.direct(current);
    if (saying || calls.some(({ kind }) => kind === "fanfare" || RESULTS.includes(kind))) this.landed = Date.now();
    if (news?.some(({ type }) => type === "dart")) {
      hushCrowd();
      this.offer(null);
    }
    const plays = ({ begun, mode, darts }) => [begun, mode, mode === "idle" && darts > 0].join();
    if (previous && plays(previous) !== plays(current)) this.ahead();
    const wanted = this.staged(unsaid(board, this.card._hass.states, calls), current);
    const [aloud, afar] = ["screen", "speaker"].map((place) => wanted.filter((call) => callPlace(call, current, told, here) === place));
    // The sentence in one go is on its way while he still says what comes before it.
    const place = aloud.includes(saying) ? "screen" : afar.includes(saying) && told.leads ? "speaker" : null;
    if (place) Object.assign(saying, { take: this.take(saying, place), told: Date.now() });
    if (here) callerTurns.follow(board, current, { news, calls: aloud, say: (call) => this.say(call) });
    if (told.leads) this.speaker.turns.follow(current, { news, calls: afar, cue: this.cue });
    if (afar.includes(saying)) this.expect(saying);
  }

  // The speaker didn't say these, and this page can. A saying is no loss.
  alone(items) {
    if (!callerAudio.unlocked || this.told.muted) return;
    const board = this.card._deviceId;
    for (const { call, state, facts } of items) if (!ASIDES.includes(call.kind)) callerTurns.add(call, (one) => this.say(one), { board, state, facts });
  }

  // A call as the speaker gets it, a cue sheet of its own, see sheetOf() in speaker.js: the files of the pack,
  // and words for what it lacks. `before` are the calls that it comes behind, in the same sound.
  cue = async (call, before) => {
    await this.coming;
    if (ASIDES.includes(call.kind)) return this.asideCue(call, before);
    if (this.voice) {
      const missing = this.namesMissing(call);
      if (missing.some((name) => !this.missed.has(name))) await this.namesCome(missing);
    }
    const { voice, pack } = this;
    if (voice && this.namesMissing(call).length) this.lacks = true;
    const how = voice ? { language: this.lang, pack, even: voice.recorded } : { language: this.lang };
    const { volume } = call.whisper ? TONES.whisper : {};
    const file = ({ sound, text, ...rest }) => ({ ...(sound ? { file: soundUrl(voice.sounds.get(sound)) } : { text }), ...(volume && { volume }), ...rest });
    const parts = (this.partsOf(call, true) ?? []).filter(({ sound, text }) => sound || text);
    if (this.celebrates(call)) {
      const sheet = this.victory(call, parts);
      const words = { ...how, voice: sheet.voice.map(file), voice_at: sheet.voice_at, victory: true };
      return this.withSounds(words, sheet.sounds, (...when) => this.winBeside(call, sheet, ...when));
    }
    // The silence before a call is there already until the speaker is heard.
    const waits = before.length ? call.pause : call.pause - this.told.delay;
    const crowd = this.config.call_sounds && callerVoice.sounded < this.landed ? call.crowd : null;
    return this.withCrowd({ ...how, voice: parts.map(file), voice_at: Math.max(0, waits || 0) }, crowd);
  };

  // What sounds behind the words of a speaker comes from there as well. One that only calls leaves it to this
  // screen, in time with the words: `beside` hears how late the speaker is, when they begin in what it plays,
  // when each part of them is over there, and by `counts()`, in every moment of it, whether the call still does.
  withSounds(sheet, sounds, beside) {
    return this.told.everything ? { ...sheet, sounds } : { ...sheet, beside: callerAudio.unlocked ? beside : undefined };
  }

  withCrowd(sheet, crowd, first = false) {
    if (!crowd) return sheet;
    const sounds = [{ file: reactionFile(crowd), volume: CROWD, ...(first ? {} : { after: sheet.voice.length }) }];
    const { hushed } = callerVoice;
    return this.withSounds(first ? { ...sheet, ahead: CROWD_AHEAD } : sheet, sounds, async (delay, begins, said, counts) => {
      await moment(delay + (first ? begins : Math.max(begins, ...said)));
      // Nobody claps for a throw once the next one has landed, nor over a film.
      if (counts() && hushed === callerVoice.hushed && callerVoice.sounded < this.landed) react(crowd, this.volume);
    });
  }

  // Whether nobody but the pack speaks.
  get packOnly() {
    return this.config.caller_pack_only === true;
  }

  // The names in a call that the pack has no sound for, though it records them.
  namesMissing(call) {
    const { voice } = this;
    return voice.names && !call.whisper ? callNames(call).filter((name) => !voice.sounds.has(name)) : [];
  }

  // The parts of a call in the sounds of the pack where that `plays`, with words for what it lacks; null for a
  // call that is left out then. Without a pack, it is said in words.
  partsOf(call, plays) {
    const { voice } = this;
    const words = [{ text: callerText(call, this.t) }];
    // With the pack alone, only its recordings speak: a call or a name it lacks stays silent.
    if (!voice || !plays) return this.packOnly ? null : words;
    const said = callerSounds(call, (key) => voice.sounds.has(key), this.t);
    const sounds = voice.names ? inOneVoice(call, said) : said;
    if (!sounds && (this.packOnly || EXTRA_CALLS.includes(call.kind))) return null;
    const parts = sounds ?? words;
    if (voice.recorded && parts.some((part) => part.text)) this.lacks = true;
    if (!this.packOnly) return parts;
    // Every call that it has begins with one of its sounds or a name.
    return parts.filter((part) => part.sound);
  }

  // The calls as the show has them.
  staged(calls, current) {
    if (!this.shows) return calls;
    return calls.map((call) => directed(call, current, this.aids)).filter(Boolean);
  }

  // What a new state of the game means for what sounds behind the calls: the music under the end of a match,
  // and that of its winner, which ends as soon as another match begins or the last dart was none after all.
  direct(current) {
    const { shows, volume, story } = this;
    const leg = `${current.match} ${current.leg}`;
    story.follow(this.card._state("practice")?.attributes ?? {}, this.card._state("tournament"));
    if (this.celebrated !== null && (!shows || this.celebrated !== current.match || !isOver(current))) this.quiet(1);
    if (this.lies || this.celebrated !== null) desk.loud(volume);
    // The music never comes from a speaker, see speaker.js.
    const music = callerAudio.unlocked && !isModest(navigator) && !onCast() && !this.aids;
    const files = shows && callerAudio.unlocked ? soundsOfShow(current, story.piece) : [];
    if (files.length && this.fetched !== leg) {
      this.fetched = leg;
      // One piece of the band at a time: each of them takes five megabytes once it is decoded.
      for (const { file } of BANDS) if (!files.includes(file)) callerVoice.show.delete(file);
      for (const file of files) if (music || file !== BED.file) showSound(file).catch(() => {});
    }
    const bed = shows && music ? bedOf(current) : "goes";
    if (bed === "lies" && this.had !== leg) {
      // Once in a leg. Where it came too late to be heard, as over a slow network, the next visit has it.
      const asked = (this.lies = {});
      desk.bed(BED, volume).then((sounds) => {
        if (this.lies !== asked) return;
        if (sounds) this.had = leg;
        else this.lies = null;
      });
    }
    if (bed === "breaks") this.had = leg;
    if (bed === "breaks") this.lift();
    if (bed === "goes") this.lift(isOver(current) ? undefined : 1);
  }

  // What the match has been so far, which every card of the board shares.
  get story() {
    return victoriesOf(this.card._deviceId);
  }

  // The music under the game goes, where it is that of this card: another board may have its own.
  lift(seconds) {
    if (this.lies) desk.lift(seconds);
    this.lies = null;
  }

  // And all of it goes, also that of a winner. Whatever ends the caller ends it with him: somebody edits the
  // dashboard or switches him off, the connection is lost, or the card leaves the page.
  quiet(seconds) {
    this.lift(seconds);
    if (this.celebrated !== null) desk.clear(seconds);
    this.celebrated = null;
  }

  // What the integration lets the caller say besides, for a card that wants to hear it.
  saying(news, { seats }) {
    const { call_sayings: wanted, teasing } = this.config;
    followConnection(this.card._hass.connection);
    const told = wanted && typeof this.card._hass.callWS === "function" && sayingOf(news, this.card._hass.states);
    if (!told || (told.teases && teasing === false)) return null;
    // Whoever corrects a dart or sets up a game is there.
    if (ASKING.includes(told.moment) && (this.card._pick || this.card._lobby)) return null;
    const kind = OPENING.includes(told.moment) ? "opening" : "saying";
    const nameOf = (seat) => seats.find(({ player }) => player === seat)?.name ?? "";
    return { kind, say: told.say, who: { name: nameOf(told.seat), other: nameOf(told.other), ...told.places }, fact: told.id };
  }

  // A saying in the language that the pack speaks, or the browser's voice, and its sounds where the
  // pack `plays`; null where nobody knows it, or a film or a skin has sounds of its own for the
  // moment. A pack says it in its own voice or not at all, see `spoken`: as one sentence, where
  // that is there by now, or else in its parts.
  async wordsOf({ say, who, take: coming, told }, plays) {
    const saying = await this.sentence(say);
    if (!saying || callerVoice.sounded >= this.landed) return null;
    // Nobody waits longer than that since it was told.
    const take = await orNothing(coming, Math.max(0, told + TAKE_WAIT - Date.now()));
    if (callerVoice.sounded >= this.landed) return null;
    const { voice } = this;
    const sounds = voice && plays ? sayingSounds(saying, who) : [];
    const spoken = Boolean(take) || (sounds.length > 0 || !this.packOnly) && sounds.every((sound) => voice?.sounds.has(sound));
    const parts = spoken ? sounds.map((sound) => soundUrl(voice.sounds.get(sound))) : [];
    return { saying, spoken, plan: take ? [take] : parts, words: sayingWords(saying, who), even: voice?.recorded };
  }

  // What the crowd does: it may clap for a throw of which the pack says nothing, but it never laughs or groans
  // at a player without a joke, and nothing that the host says is anything without his words.
  crowdFor({ saying: { crowd, moment }, spoken }) {
    const reacts = this.config.call_sounds && (crowd !== "laugh" || Math.random() < LAUGHS);
    const claps = crowd === "applause" && !moment.startsWith("host_");
    return reacts && (spoken || claps) ? crowd : null;
  }

  // Says something besides the numbers, with the crowd.
  async aside(call) {
    const { volume } = this;
    const { context } = callerAudio;
    const { round } = callerVoice;
    const told = await this.wordsOf(call, Boolean(context));
    if (!told || round !== callerVoice.round) return;
    const { saying, spoken, plan, words, even } = told;
    const crowd = this.crowdFor(told);
    const first = CROWD_FIRST.includes(crowd);
    if (first) {
      react(crowd, volume);
      await new Promise((done) => setTimeout(done, CROWD_AHEAD));
      // A film may begin while he waits: he doesn't talk into it.
      if (round !== callerVoice.round || callerVoice.sounded >= this.landed) return;
    }
    if (spoken) {
      this.offer(saying);
      const { volume: level = 1, ...tone } = TONES[saying.mood];
      const how = { round, lang: this.lang, fetch: this.fetch, context, even, volume: this.voiceVolume };
      const files = plan.map((url) => ({ url }));
      await (files.length ? playCall(files, "", how) : sayWords(words, this.lang, volume * level, tone));
    }
    if (crowd && !first && round === callerVoice.round) react(crowd, volume);
  }

  // A saying in the language that the pack speaks, or the browser's voice.
  async sentence(say) {
    const { _hass: hass, _deviceId: device } = this.card;
    const speaks = this.voice?.language ?? language(hass);
    return sayingIn(hass, device, speaks, say[speaks]);
  }

  // The address of a saying as one sentence, where a name would stand between its parts. Home
  // Assistant has said it now or keeps it from another evening, and its sound is here already; null
  // where there is none, and then the parts speak.
  async take({ say, who, fact }, place) {
    const { voice, pack } = this;
    const { context } = callerAudio;
    const { _hass: hass, _deviceId: device_id } = this.card;
    const here = place === "screen";
    try {
      const saying = voice?.names && (context || !here) && (await this.sentence(say));
      if (!saying || sayingSounds(saying, who).length < 2 || callerVoice.sounded >= this.landed) return null;
      const { url } = await hass.callWS({ type: "homedarts/voice_take", device_id, pack, fact });
      if (url && here) await loadSound(url, this.fetch, context);
      return url;
    } catch {
      return null;
    }
  }

  // The same as the speaker gets it. Without a saying, it still says the rest. A sentence that Home Assistant is
  // still saying never holds up what comes before it: it comes `later`, by itself. Only behind a victory it
  // doesn't, as the band plays on.
  async asideCue(call, before) {
    const { pack, lang } = this;
    const patience = before.length ? TAKE_AFAR.behind : TAKE_AFAR.first;
    const take = await orNothing(call.take, Math.max(0, call.told + patience - Date.now()), ON_ITS_WAY);
    const comes = take === ON_ITS_WAY;
    if (comes && before.length && !before.some(({ victory }) => victory !== undefined)) return { later: true };
    const told = await this.wordsOf({ ...call, take: comes ? null : take }, true).catch(() => null);
    if (!told) return {};
    const { saying, spoken, plan, words, even } = told;
    const { volume } = TONES[saying.mood];
    const voice = plan.length ? plan.map((file) => ({ file })) : spoken ? [{ text: words, ...(volume && { volume }) }] : [];
    const how = plan.length ? { language: lang, pack, even } : { language: lang };
    const crowd = this.crowdFor(told);
    return this.withCrowd({ ...how, voice }, crowd, CROWD_FIRST.includes(crowd));
  }

  // The thumb for a saying from the speaker, on every screen of the board, once it is heard.
  async expect(call) {
    this.due = call;
    const told = await this.wordsOf(call, true).catch(() => null);
    if (!told?.spoken || this.due !== call) return;
    this.thumb = setTimeout(() => {
      if (callerVoice.sounded < this.landed) this.offer({ ...told.saying, afar: true });
    }, this.told.delay);
  }

  // The thumb that bans a saying shows for a while, or no longer.
  offer(saying) {
    clearTimeout(this.thumb);
    this.due = null;
    const ban = this.parts?.ban;
    if (!ban) return;
    const shows = saying !== null && !this.card._overlay && !onCast();
    this.said = shows ? saying : null;
    ban.hidden = !shows;
    if (!shows) return;
    ban.textContent = "👎";
    ban.title = fill(this.t("saying_ban"), { words: sayingWords(saying, {}) });
    ban.setAttribute("aria-label", ban.title);
    this.thumb = setTimeout(() => this.offer(null), THUMB);
  }

  // Nobody hears it any more, on no screen, and here not even its end.
  async ban() {
    const { said, parts, card } = this;
    if (!said) return;
    this.said = null;
    callerTurns.make();
    hushCrowd();
    if (said.afar) this.speaker?.silence();
    const message = { type: "homedarts/set_sayings", device_id: card._deviceId, banned: { [said.id]: true } };
    const done = await card._hass.callWS(message).then(
      () => true,
      () => false
    );
    parts.ban.textContent = done ? "✓" : "✗";
    card._text(card._el.said, this.t(done ? "saying_banned" : "saying_failed"));
  }

  // Begins to say a call: in the pack's sounds where it has them, in the browser's voice where
  // not. The crowd leaves its place to the sound of a film or of a skin.
  say(call) {
    this.greeting = null;
    const { volume } = this;
    if (call.kind === "fanfare") return callerVoice.sounded < this.landed ? cheer(volume) : null;
    if (ASIDES.includes(call.kind)) return this.aloud(() => this.aside(call));
    const { round } = callerVoice;
    if (call.pause) return this.later(call.pause, { ...call, pause: 0 });
    const plays = Boolean(callerAudio.context);
    if (this.voice && plays) {
      const missing = this.namesMissing(call);
      if (missing.some((name) => !this.missed.has(name))) return this.waitFor(missing, call);
      if (missing.length) this.lacks = true;
    }
    const parts = this.partsOf(call, plays);
    if (!parts) return null;
    if (this.plays && this.celebrates(call)) return this.win(call, parts);
    const said = this.aloud(() => this.speak(parts, callerText(call, this.t), call));
    if (!said || !call.crowd || !this.config.call_sounds) return said;
    // The sound of a film for the leg comes instead of the crowd.
    return said.then(() => (round === callerVoice.round && callerVoice.sounded < this.landed ? react(call.crowd, volume) : null));
  }

  // Says the parts of a call, or `words` where a sound of the pack doesn't come.
  speak(parts, words, { kind, whisper }) {
    const { fetch, lang, voice } = this;
    const { context } = callerAudio;
    const { volume: soft, ...tone } = whisper ? TONES.whisper : { volume: 1 };
    const volume = this.voiceVolume * soft;
    if (!voice || !context) return sayWords(words, lang, volume, tone);
    const plan = parts.map((part) => (part.sound ? { url: soundUrl(voice.sounds.get(part.sound)) } : part));
    const wait = callerAudio.voice === false && !passes(kind) ? { wait: SOUND_PATIENCE } : {};
    const playing = playCall(plan, this.packOnly ? "" : words, { round: callerVoice.round, lang, fetch, context, even: voice.recorded, volume, ...wait });
    playing.then(() => parts.forEach(({ sound }, index) => sound && nextSound(voice.sounds.get(sound), plan[index].url, fetch)));
    return playing;
  }

  // Says something while everything behind it is quiet: at once where nothing sounds, as a browser wants the
  // first words within the tap that switched the sound on.
  aloud(speak) {
    const { round } = callerVoice;
    const room = desk.room();
    const said = room ? room.then(() => (round === callerVoice.round ? speak() : null)) : speak();
    // A call that was cut off leaves it quiet for the one that has begun since.
    const back = () => (round === callerVoice.round || !callerTurns.speaking) && desk.back();
    Promise.resolve(said).then(back, back);
    return said;
  }

  // The same call after a silence, unless the game went on.
  async later(pause, call) {
    const { round } = callerVoice;
    await new Promise((done) => setTimeout(done, pause));
    return round === callerVoice.round ? this.say(call) : null;
  }

  // Whether a call is the victory in a match with its music. A film or a skin with sounds of its own for it
  // takes the place of that, and so does the next match, or an undo.
  celebrates({ victory }) {
    if (victory === undefined) return false;
    const now = this.card._callerState;
    return callerVoice.sounded < this.landed && victory === now.match && isOver(now);
  }

  // Whether the browser lets the band play.
  get plays() {
    return callerAudio.unlocked && callerAudio.context?.state === "running";
  }

  // The words around the name of a winner, and the name.
  wordsOfVictory(call) {
    return [callerText({ ...call, name: null }, this.t), `${call.name}!`];
  }

  // Somebody has won the match: the cue sheet of it, for the parts of the call. The name is a part of its own,
  // after a breath.
  victory(call, [first, second]) {
    const words = this.wordsOfVictory(call);
    const name = second?.sound ? second : { text: words[1] };
    const parts = [first.text ? { text: words[0] } : first, ...(call.name && (first.text || second) ? [name] : [])];
    return victorySheet(parts, this.config.call_sounds, this.story.won());
  }

  // The speaker says who has won, and the rest of it is heard here, in time with that.
  async winBeside(call, sheet, delay, begins, said, counts) {
    const { round } = callerVoice;
    const since = Date.now() + delay;
    await moment(delay + begins);
    if (!this.plays || !counts() || !this.celebrates(call)) return;
    this.celebrated = call.victory;
    const say = async (part, index) => {
      await this.aloud(() => moment(since + said[index] - Date.now()));
      return round === callerVoice.round && this.celebrated === call.victory && counts();
    };
    desk.play(sheet, say, this.volume);
  }

  // Somebody has won the match, and this screen says so.
  win(call, sounds) {
    const { round } = callerVoice;
    const words = this.wordsOfVictory(call);
    this.celebrated = call.victory;
    const say = async (part, index) => {
      if (round !== callerVoice.round) return false;
      await this.aloud(() => this.speak([part], words[index], call));
      return round === callerVoice.round;
    };
    return desk.play(this.victory(call, sounds), say, this.volume);
  }

  // The first call with the name of a new player waits a moment for its sound, once.
  async waitFor(names, call) {
    const { round } = callerVoice;
    await this.namesCome(names);
    // The game went on meanwhile, or somebody switched the caller off.
    return round === callerVoice.round ? this.say(call) : null;
  }

  async namesCome(names) {
    const here = () => names.every((name) => this.voice?.sounds.has(name));
    await new Promise((done) => {
      const timer = setTimeout(done, NAME_WAIT);
      this.waiting = () => {
        if (!here()) return;
        clearTimeout(timer);
        done();
      };
    });
    for (const name of names) this.missed.add(name);
  }
}
