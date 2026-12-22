// ============================================================================
// 星愿来信 · js/music.js
// 《冬夜来信》— an original winter-night music-box miniature, plus interactive SFX.
// Everything is synthesised live with Web Audio: no audio files, no network.
//
// ── Built-in piece ──────────────────────────────────────────────────────────
// "Letters on a Winter Night" — 24 bars of 3/4 at 86 BPM (≈50.23 s), D major.
// Form: A (bars 1–8) · B (bars 9–16, lighter and higher) · A′ (bars 17–24).
// Five voices are layered, each on its own gain bus inside a per-run session:
//   box     八音盒主旋律  (music-box tine: fundamental + inharmonic partials)
//   glock   钟琴 / 星屑   (glass-bar arpeggio + little shooting-star runs)
//   strings 暖弦乐        (detuned saw pad, slow attack, breathing low-pass)
//   bass    低音拨弦      (root on beat 1, fifth on beat 3)
//   snow    雪屑沙锤      (soft brushed-noise pulse on beats 2 & 3)
// setMood("winter" | "galaxy" | "wish" | "festive") cross-fades those voices;
// a number 0..1 blends "winter" → "galaxy" continuously (e.g. the scene's mix).
//
// ── API (all pre-existing behaviour is kept) ────────────────────────────────
//   ensure() playBuiltin() stopSynth() playFile(file) pauseFile() toggle() level()
//   setVolume(0..1) setMood(name | 0..1) playSfx(kind[, opts]) / chime(kind[, opts])
//   releaseFile() dispose()                        (explicit cleanup helpers)
// Properties: ctx, mode, playing, trackName, master, analyser, bins, recordDest,
//   reverb, wet, synthBus, sfxBus, timer, audioEl, fileSource, objectUrl, volume,
//   mood, moodMix, session.
// Nothing is created or resumed at construction/import time: sound only starts
// from a call made inside a user gesture. All sound passes through `master`, so
// `analyser` (beat-reactive visuals) and `recordDest` (video export) both see it.
// ============================================================================

export const BPM = 86;
export const BEATS_PER_BAR = 3;
export const BARS = 24;
export const BEAT = 60 / BPM;
export const LOOP_BEATS = BARS * BEATS_PER_BAR; // 72
export const LOOP_SECONDS = LOOP_BEATS * BEAT; // ≈ 50.23 s

export const VOICES = Object.freeze(["box", "glock", "strings", "bass", "snow"]);
// Per-voice trim (before the mood multiplier). Tuned together with the gentle
// glue compressor in ensure() so the five layers sit under 0 dBFS even at full volume.
export const VOICE_TRIM = Object.freeze({ box: 0.58, glock: 0.56, strings: 1.5, bass: 0.5, snow: 1.0 });
export const VOICE_PAN = Object.freeze({ box: 0, glock: 0.18, strings: 0, bass: 0, snow: -0.22 });

export const MASTER_GAIN = 0.9; // master.gain = MASTER_GAIN * volume
export const LOOKAHEAD = 0.45; // seconds of audio scheduled ahead of the clock
export const TICK_MS = 40; // scheduler interval
export const FADE_OUT = 0.07; // gate fade when stopSynth() is called
export const DISPOSE_MS = 180; // sources are stopped / disconnected after the fade
export const MAX_SFX_VOICES = 16; // simultaneous SFX groups before new ones are dropped

// ---------------------------------------------------------------- moods
export const MOODS = Object.freeze({
  winter: Object.freeze({ box: 1.0, glock: 0.55, strings: 0.7, bass: 0.85, snow: 0.3 }),
  galaxy: Object.freeze({ box: 0.8, glock: 1.0, strings: 0.86, bass: 0.55, snow: 0.66 }),
  wish: Object.freeze({ box: 0.94, glock: 0.84, strings: 1.0, bass: 0.56, snow: 0.36 }),
  festive: Object.freeze({ box: 1.0, glock: 0.8, strings: 0.64, bass: 0.96, snow: 0.62 }),
});
export const DEFAULT_MOOD = "winter";

const MOOD_ALIAS_GROUPS = {
  winter: ["winter", "wintersnight", "calm", "quiet", "lullaby", "night", "snowy", "snowfall", "tree", "classic", "default", "ambient", "hush", "cozy"],
  galaxy: ["galaxy", "dream", "dreamy", "frost", "aurora", "cosmos", "stars", "starry", "starlit", "space", "magic", "magical", "scatter", "sparkle"],
  wish: ["wish", "wishing", "letter", "letters", "blossom", "warm", "hope", "longing", "focus", "memory", "memories"],
  festive: ["festive", "festival", "joy", "bright", "party", "holiday", "celebrate", "celebration", "jolly"],
};

export function normalizeKey(value) {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export const MOOD_ALIASES = Object.freeze(Object.fromEntries(
  Object.entries(MOOD_ALIAS_GROUPS).flatMap(([mood, names]) => names.map((n) => [n, mood])),
));

// Returns a canonical mood name ("winter" | "galaxy" | "wish" | "festive") or null.
export function resolveMood(value) {
  const key = normalizeKey(value);
  return Object.hasOwn(MOOD_ALIASES, key) ? MOOD_ALIASES[key] : null;
}

// ---------------------------------------------------------------- SFX names
// `playSfx(kind)` never throws on an unknown kind: everything that is not
// recognised falls back to the soft "chime". Common synonyms are accepted so
// UI code can say playSfx("camera") or playSfx("postcard") naturally.
const SFX_ALIAS_GROUPS = {
  chime: ["chime", "bell", "ding", "sound", "notify", "notification", "sfx", "default"],
  morph: ["morph", "morphin", "morphout", "scatter", "gather", "galaxy", "tree", "transform", "transition", "mode", "wave", "swirl"],
  photo: ["photo", "photos", "polaroid", "snap", "memory", "memories", "add", "upload", "picture", "image"],
  wish: ["wish", "wishing", "wishsend", "starwish", "letter", "send", "hope", "dream", "longing"],
  open: ["open", "show", "reveal", "unfold", "panel", "drawer", "settings", "studio"],
  close: ["close", "hide", "dismiss", "collapse", "back", "shut"],
  shutter: ["shutter", "camera", "cam", "shot", "capture"],
  tick: ["tick", "click", "tap", "ui", "hover", "toggle", "switch", "select", "chip", "press", "key"],
  star: ["star", "sparkle", "spark", "focus", "glint", "twinkle", "magic", "ping"],
  snow: ["snow", "frost", "breeze", "wind", "ice", "winter"],
  paper: ["paper", "card", "postcard", "gallery", "flip", "page", "shuffle", "random", "album"],
  success: ["success", "done", "saved", "save", "ok", "confirm", "complete", "finished"],
  record: ["record", "rec", "recording", "roll"],
  delete: ["delete", "remove", "trash", "clear", "erase", "error", "fail", "undo"],
};

export const SFX_KINDS = Object.freeze(Object.keys(SFX_ALIAS_GROUPS));
export const SFX_ALIASES = Object.freeze(Object.fromEntries(
  Object.entries(SFX_ALIAS_GROUPS).flatMap(([kind, names]) => names.map((n) => [n, kind])),
));
// Minimum time between two triggers of the same kind (seconds) — stops stacked
// events (e.g. ten photos dropped at once) from turning into a loud cluster.
export const SFX_GAP = Object.freeze({
  chime: 0.06, morph: 0.18, photo: 0.06, wish: 0.3, open: 0.08, close: 0.08,
  shutter: 0.07, tick: 0.03, star: 0.06, snow: 0.15, paper: 0.1, success: 0.2,
  record: 0.1, delete: 0.1,
});

// Unknown kinds fall back to "chime" (never throws).
export function resolveSfxKind(kind) {
  const key = normalizeKey(kind);
  return Object.hasOwn(SFX_ALIASES, key) ? SFX_ALIASES[key] : "chime";
}

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- the score
// An original D-major waltz. [midi, beats] per bar; null is a rest.
const P = {
  D4: 62, E4: 64, Fs4: 66, G4: 67, A4: 69, B4: 71, Cs5: 73,
  D5: 74, E5: 76, Fs5: 78, G5: 79, A5: 81, B5: 83, Cs6: 85, D6: 86,
  E6: 88, Fs6: 90, G6: 91, A6: 93, B6: 95, D7: 98,
};

const MELODY_BARS = [
  // A · 雪落窗前 (bars 1–8)
  [[P.A4, 1], [P.D5, 1], [P.Fs5, 1]],
  [[P.E5, 1.5], [P.D5, 0.5], [P.B4, 1]],
  [[P.B4, 1], [P.D5, 1], [P.G5, 1]],
  [[P.Fs5, 2], [P.A5, 1]],
  [[P.Fs5, 1], [P.B5, 0.5], [P.A5, 0.5], [P.Fs5, 1]],
  [[P.G5, 1.5], [P.Fs5, 0.5], [P.D5, 1]],
  [[P.E5, 1], [P.G5, 1], [P.A5, 1]],
  [[P.Fs5, 2], [null, 1]],
  // B · 星子醒来 (bars 9–16)
  [[P.D6, 1.5], [P.Cs6, 0.5], [P.B5, 1]],
  [[P.B5, 1.5], [P.A5, 0.5], [P.G5, 1]],
  [[P.A5, 1], [P.Fs5, 0.5], [P.E5, 0.5], [P.Fs5, 1]],
  [[P.E5, 1], [P.A5, 1], [P.Cs6, 1]],
  [[P.D6, 1.5], [P.B5, 0.5], [P.Fs5, 1]],
  [[P.G5, 1], [P.B5, 1], [P.D6, 1]],
  [[P.E6, 1], [P.B5, 1], [P.G5, 1]],
  [[P.Cs6, 1], [P.A5, 1], [P.E5, 1]],
  // A′ · 把愿望挂上枝头 (bars 17–24)
  [[P.A4, 1], [P.D5, 1], [P.Fs5, 1]],
  [[P.E5, 1.5], [P.D5, 0.5], [P.B4, 1]],
  [[P.B4, 1], [P.D5, 1], [P.G5, 1]],
  [[P.Fs5, 1.5], [P.A5, 0.5], [P.D6, 1]],
  [[P.Fs5, 1], [P.B5, 0.5], [P.A5, 0.5], [P.Fs5, 1]],
  [[P.G5, 1], [P.Fs5, 0.5], [P.E5, 0.5], [P.D5, 1]],
  [[P.E5, 1], [P.A5, 1], [P.Cs6, 1]],
  [[P.D6, 1.5], [P.A5, 0.5], [P.D5, 1]],
];

// pad = warm strings voicing; ladder = high glockenspiel notes (low → high).
const CHORDS = {
  D: { root: 38, pad: [50, 57, 62, 66], ladder: [81, 86, 90, 93] }, // D2 | D3 A3 D4 F#4 | A5 D6 F#6 A6
  Bm: { root: 47, pad: [47, 54, 59, 62], ladder: [83, 86, 90, 95] }, // B2 | B2 F#3 B3 D4 | B5 D6 F#6 B6
  G: { root: 43, pad: [50, 55, 59, 62], ladder: [83, 86, 91, 95] }, // G2 | D3 G3 B3 D4  | B5 D6 G6 B6
  Em: { root: 40, pad: [52, 59, 64, 67], ladder: [83, 88, 91, 95] }, // E2 | E3 B3 E4 G4  | B5 E6 G6 B6
  A: { root: 45, pad: [52, 57, 61, 64], ladder: [81, 85, 88, 93] }, // A2 | E3 A3 C#4 E4 | A5 C#6 E6 A6
  A7: { root: 45, pad: [52, 55, 61, 64], ladder: [81, 85, 88, 91] }, // A2 | E3 G3 C#4 E4 | A5 C#6 E6 G6
};

// One chord per bar; bar 7 turns Em → A7 on beat 3.
const HARMONY_BARS = [
  "D", "Bm", "G", "D", "Bm", "G", [["Em", 2], ["A7", 1]], "D",
  "Bm", "G", "D", "A", "Bm", "G", "Em", "A",
  "D", "Bm", "G", "D", "Bm", "G", "A7", "D",
];

// Six eighth-note slots per bar. "." = rest, digit = index into that chord's ladder.
const GLOCK_PATTERNS = [
  "1.2.1.", "2.1.2.", "1.2.1.", "2.3.2.", "1.2.1.", "2.3.1.", "1.2.1.", "2.1...",
  "123232", "123121", "232123", "123232", "321232", "123232", "321232", "123212",
  "1.2.1.", "2.3.2.", "1.2.3.", "123232", "1.2.1.", "2.3.1.", "123212", "3.2.1.",
];

// 16th-note shooting-star flourishes at the end of each phrase: [beat, midi, velocity].
const SPARKLES = [
  [23.0, 93, 0.5], [23.25, 90, 0.44], [23.5, 86, 0.38], [23.75, 90, 0.34],
  [47.0, 81, 0.36], [47.25, 85, 0.42], [47.5, 88, 0.48], [47.75, 93, 0.52],
  [71.0, 86, 0.44], [71.25, 90, 0.4], [71.5, 93, 0.36], [71.75, 90, 0.32],
];

function hash01(n) {
  // deterministic humanisation so the score (and its tests) never depends on Math.random
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function buildScore() {
  const events = [];
  const chords = [];
  HARMONY_BARS.forEach((bar, b) => {
    const list = Array.isArray(bar) ? bar : [[bar, BEATS_PER_BAR]];
    let at = b * BEATS_PER_BAR;
    for (const [name, dur] of list) {
      const c = CHORDS[name];
      chords.push({ beat: at, dur, name, root: c.root, notes: c.pad.slice() });
      at += dur;
    }
  });
  const chordAt = (beat) => chords.find((c) => beat >= c.beat - 1e-9 && beat < c.beat + c.dur - 1e-9) || null;

  // 1) music-box lead
  let melodyBeat = 0;
  for (const bar of MELODY_BARS) {
    let local = 0;
    for (const [midi, dur] of bar) {
      if (midi != null) {
        const onBeat = Math.abs(local - Math.round(local)) < 1e-9;
        const base = onBeat ? (Math.round(local) === 0 ? 1 : 0.9) : 0.8;
        const vel = Math.round(base * (0.93 + 0.07 * hash01(melodyBeat * 1.7 + 1)) * 1000) / 1000;
        events.push({ beat: melodyBeat, voice: "box", midi, dur, vel });
      }
      melodyBeat += dur;
      local += dur;
    }
  }

  // 2) glockenspiel arpeggio + sparkles
  GLOCK_PATTERNS.forEach((pat, b) => {
    for (let slot = 0; slot < 6; slot++) {
      const ch = pat[slot];
      if (!ch || ch === ".") continue;
      const at = b * BEATS_PER_BAR + slot * 0.5;
      const chord = chordAt(at);
      if (!chord) continue;
      const ladder = CHORDS[chord.name].ladder;
      const idx = Math.min(ladder.length - 1, Math.max(0, Number(ch) || 0));
      const base = slot % 2 === 0 ? 0.86 : 0.6;
      const vel = Math.round(base * (0.92 + 0.12 * hash01(at * 3.1 + 7)) * 1000) / 1000;
      events.push({ beat: at, voice: "glock", midi: ladder[idx], dur: 0.5, vel });
    }
  });
  for (const [at, midi, vel] of SPARKLES) events.push({ beat: at, voice: "glock", midi, dur: 0.25, vel, spark: true });

  // 3) warm strings + 4) bass, both driven by the chord timeline
  for (const c of chords) {
    events.push({ beat: c.beat, voice: "strings", dur: c.dur, notes: c.notes, chord: c.name, root: c.root, vel: 1 });
    events.push({ beat: c.beat, voice: "bass", midi: c.root, dur: Math.min(c.dur, 2.75), vel: 0.92 });
    if (c.dur >= BEATS_PER_BAR) events.push({ beat: c.beat + 2, voice: "bass", midi: c.root + 7, dur: 1, vel: 0.5 });
  }

  // 5) snow brushes on beats 2 and 3 of every bar
  for (let b = 0; b < BARS; b++) {
    events.push({ beat: b * BEATS_PER_BAR + 1, voice: "snow", dur: 0.5, vel: 0.8 });
    events.push({ beat: b * BEATS_PER_BAR + 2, voice: "snow", dur: 0.5, vel: 0.56 });
  }

  const order = Object.fromEntries(VOICES.map((v, i) => [v, i]));
  events.sort((a, b) => a.beat - b.beat || order[a.voice] - order[b.voice] || (a.midi ?? a.root ?? 0) - (b.midi ?? b.root ?? 0));
  return events;
}

// The flattened, time-ordered schedule (beat offsets inside the 72-beat loop).
export const SCORE_EVENTS = Object.freeze(buildScore().map((e) => Object.freeze(
  e.notes ? { ...e, notes: Object.freeze(e.notes.slice()) } : { ...e },
)));

export const SCORE = Object.freeze({
  title: "冬夜来信 · Letters on a Winter Night",
  bpm: BPM,
  bars: BARS,
  beatsPerBar: BEATS_PER_BAR,
  loopBeats: LOOP_BEATS,
  loopSeconds: LOOP_SECONDS,
});

// Synthesised struck-note partials: [frequency ratio, level, decay ratio].
const PING_PARTIALS = Object.freeze({
  tine: [[1, 1, 1], [2.01, 0.33, 0.58], [3.02, 0.135, 0.36], [4.21, 0.07, 0.2], [6.27, 0.04, 0.11]],
  glass: [[1, 1, 1], [2.76, 0.32, 0.46], [5.4, 0.125, 0.22], [8.93, 0.045, 0.1]],
  soft: [[1, 1, 1], [2, 0.16, 0.5], [3, 0.05, 0.3]],
});

export class Music {
  constructor() {
    this.ctx = null;
    this.mode = null; // 'synth' | 'file' | null
    this.playing = false;
    this.trackName = "";
    this.volume = 1; // 0..1 (setVolume)
    this.mood = DEFAULT_MOOD;
    this.moodMix = { ...MOODS[DEFAULT_MOOD] };
    this.session = null; // the currently running synth run
    this.timer = null;
    this.audioEl = null;
    this.fileSource = null;
    this.objectUrl = null;
    this.fileBlob = null; // original upload, retained while paused so gifts can embed it
    this.fileName = "";
    this.fileMime = "";
    this._sfxNodes = new Set();
    this._sfxVoices = new Set();
    this._sfxLast = {};
    this._noiseBuf = null;
    this._canPan = false;
  }

  // ---------------------------------------------------------------- graph
  ensure() {
    if (this.ctx) return true;
    const Ctx = (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext)) ||
      globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx) {
      console.warn("[music] Web Audio is not available in this browser.");
      return false;
    }
    let ctx;
    try {
      ctx = new Ctx();
    } catch (err) {
      console.warn("[music] Web Audio could not start:", err);
      return false;
    }
    this.ctx = ctx;
    this._canPan = typeof ctx.createStereoPanner === "function";

    this.master = ctx.createGain();
    this.master.gain.value = MASTER_GAIN * this.volume;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.75;
    this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    this.recordDest = ctx.createMediaStreamDestination();

    // A gentle glue compressor between master and the outputs keeps five voices + SFX from clipping.
    if (typeof ctx.createDynamicsCompressor === "function") {
      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 3;
      this.compressor.attack.value = 0.006;
      this.compressor.release.value = 0.22;
      this.master.connect(this.compressor);
      this.compressor.connect(this.analyser);
      this.compressor.connect(this.recordDest);
    } else {
      this.compressor = null;
      this.master.connect(this.analyser);
      this.master.connect(this.recordDest);
    }
    this.analyser.connect(ctx.destination);

    // A soft, dark room so neither the music box nor the chimes sound dry.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.4);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.27;
    this.reverb.connect(this.wet);
    this.wet.connect(this.master);

    this.synthBus = ctx.createGain();
    this.synthBus.gain.value = 0.55;
    this.synthBus.connect(this.master);
    this.synthBus.connect(this.reverb);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);
    this._sfxSend = ctx.createGain();
    this._sfxSend.gain.value = 0.28;
    this.sfxBus.connect(this._sfxSend);
    this._sfxSend.connect(this.reverb);

    this._noiseBuf = null;
    this._sfxNodes = new Set();
    this._sfxVoices = new Set();
    this._sfxLast = {};
    return true;
  }

  impulse(seconds = 2.4) {
    const rate = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * seconds));
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const x = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - x, 2.8);
      }
    }
    return buf;
  }

  _noise() {
    if (this._noiseBuf) return this._noiseBuf;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._noiseBuf = buf;
    return buf;
  }

  // ---------------------------------------------------------------- volume & mood
  // 0..1; clamped. Applies to the master bus, so it also sets the level recorded to video.
  // Calling it before ensure() simply stores the value for the next start.
  setVolume(value) {
    if (value !== undefined && value !== null && value !== "") {
      const n = Number(value);
      if (Number.isFinite(n)) {
        const next = clamp(n, 0, 1);
        // Hot paths (UI sliders re-rendering) often repeat the same value: do not
        // pile up redundant automation events on the AudioParam.
        if (this.ctx && this.master && next === this.volume) return this.volume;
        this.volume = next;
        if (this.ctx && this.master) {
          const t = this.ctx.currentTime;
          const target = MASTER_GAIN * next;
          const g = this.master.gain;
          if (typeof g.cancelScheduledValues === "function") {
            try { g.cancelScheduledValues(t); } catch (err) {}
          }
          if (typeof g.setTargetAtTime === "function") g.setTargetAtTime(target, t, 0.03);
          else g.value = target;
        }
      }
    }
    return this.volume;
  }

  // "winter" (default) | "galaxy" | "wish" | "festive" (+ synonyms), or a number
  // 0..1 blending winter → galaxy continuously. Unknown strings are ignored.
  setMood(value) {
    if (typeof value === "number" && Number.isFinite(value)) {
      const t = clamp(value, 0, 1);
      const a = MOODS.winter;
      const b = MOODS.galaxy;
      const next = {};
      let same = true;
      for (const name of VOICES) {
        next[name] = a[name] + (b[name] - a[name]) * t;
        if (Math.abs(next[name] - this.moodMix[name]) > 1e-9) same = false;
      }
      const label = t <= 0 ? "winter" : t >= 1 ? "galaxy" : "blend";
      // Called every animation frame by the scene: an unchanged mix must be a no-op,
      // otherwise AudioParam automation events would accumulate forever.
      if (same && label === this.mood) return this.mood;
      this.mood = label;
      if (same) return this.mood;
      this.moodMix = next;
      this._applyMood();
      return this.mood;
    }
    if (typeof value === "string" && value.trim()) {
      const key = resolveMood(value);
      if (key && key !== this.mood) {
        this.mood = key;
        this.moodMix = { ...MOODS[key] };
        this._applyMood();
      }
    }
    return this.mood;
  }

  _applyMood(immediate = false) {
    const s = this.session;
    if (!s || !this.ctx || s.ended) return;
    const now = this.ctx.currentTime;
    for (const name of VOICES) {
      const g = s.voices[name] && s.voices[name].gain;
      if (!g) continue;
      const target = Math.max(0.0001, VOICE_TRIM[name] * this.moodMix[name]);
      if (immediate || typeof g.setTargetAtTime !== "function") g.value = target;
      else g.setTargetAtTime(target, now, 0.5);
    }
  }

  // ---------------------------------------------------------------- built-in synth
  async playBuiltin() {
    if (!this.ensure()) return false;
    try { await this.ctx.resume(); } catch (err) {}
    if (this.session && this.timer) {
      // Already running: keep the original "no restart" semantics, just switch the source.
      this.releaseFile();
      this.mode = "synth";
      this.trackName = "";
      this.playing = true;
      return true;
    }
    this.releaseFile();
    this.mode = "synth";
    this.playing = false;
    if (this.session) this._disposeSession(this.session);
    this._startSession();
    this.playing = true;
    return true;
  }

  _startSession() {
    const s = this._createSession();
    this.session = s;
    s.loopStart = this.ctx.currentTime + 0.16;
    s.timer = setInterval(() => this._tick(s), TICK_MS);
    this.timer = s.timer;
    this._tick(s);
    return s;
  }

  _createSession() {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const gate = ctx.createGain();
    gate.gain.setValueAtTime(0.0001, now);
    gate.gain.linearRampToValueAtTime(1, now + 0.12);
    gate.connect(this.synthBus);
    const voices = {};
    const owned = [gate];
    for (const name of VOICES) {
      const g = ctx.createGain();
      g.gain.value = Math.max(0.0001, VOICE_TRIM[name] * this.moodMix[name]);
      let tail = g;
      if (this._canPan && VOICE_PAN[name]) {
        const p = ctx.createStereoPanner();
        p.pan.value = VOICE_PAN[name];
        g.connect(p);
        tail = p;
        owned.push(p);
      }
      tail.connect(gate);
      voices[name] = g;
      owned.push(g);
    }
    return {
      gate, voices, owned, nodes: new Set(), timer: null, ended: false,
      loopStart: 0, loop: 0, idx: 0, fadeTimer: null,
    };
  }

  // Look-ahead scheduler: walks SCORE_EVENTS in time order and wraps at LOOP_SECONDS.
  _tick(s) {
    if (!s || s.ended || this.session !== s || !this.ctx) return;
    const now = this.ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    let guard = SCORE_EVENTS.length * 3 + 8;
    // After a throttled background tab, jump ahead by whole loops rather than dumping every missed note.
    const nextTime = s.loopStart + s.loop * LOOP_SECONDS + SCORE_EVENTS[s.idx].beat * BEAT;
    if (nextTime < now - 0.5) {
      const skip = Math.floor((now - nextTime) / LOOP_SECONDS);
      if (skip > 0) s.loop += skip;
    }
    while (guard-- > 0) {
      const ev = SCORE_EVENTS[s.idx];
      const t = s.loopStart + s.loop * LOOP_SECONDS + ev.beat * BEAT;
      if (t >= horizon) break;
      if (t >= now - 0.05) {
        try {
          this._playEvent(s, ev, Math.max(t, now + 0.004));
        } catch (err) {
          console.warn("[music] voice failed:", ev.voice, err);
        }
      }
      s.idx += 1;
      if (s.idx >= SCORE_EVENTS.length) {
        s.idx = 0;
        s.loop += 1;
      }
    }
  }

  _playEvent(s, ev, t) {
    switch (ev.voice) {
      case "box": this._boxNote(s, ev, t); break;
      case "glock": this._glockNote(s, ev, t); break;
      case "bass": this._bassNote(s, ev, t); break;
      case "strings": this._padChord(s, ev, t); break;
      case "snow": this._snowBrush(s, ev, t); break;
      default: break;
    }
  }

  stopSynth() {
    if (this.session) this._endSession(this.session);
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.mode !== "file") this.playing = false;
  }

  _endSession(s) {
    if (!s || s.ended) return;
    s.ended = true;
    if (s.timer != null) {
      clearInterval(s.timer);
      s.timer = null;
    }
    if (this.session === s) {
      this.session = null;
      this.timer = null;
    }
    const ctx = this.ctx;
    const now = ctx ? ctx.currentTime : 0;
    try {
      const g = s.gate.gain;
      if (typeof g.cancelScheduledValues === "function") g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.0001, Number(g.value) || 0.0001), now);
      g.linearRampToValueAtTime(0.0001, now + FADE_OUT);
    } catch (err) {}
    // Let the gate fade first, then stop & disconnect every node that belongs to this run.
    s.fadeTimer = setTimeout(() => this._disposeSession(s), DISPOSE_MS);
  }

  _disposeSession(s) {
    if (!s) return;
    if (s.fadeTimer) {
      clearTimeout(s.fadeTimer);
      s.fadeTimer = null;
    }
    for (const n of s.nodes) {
      try { if (typeof n.stop === "function") n.stop(); } catch (err) {}
      try { n.disconnect(); } catch (err) {}
    }
    s.nodes.clear();
    for (const n of s.owned) {
      try { n.disconnect(); } catch (err) {}
    }
    s.owned.length = 0;
  }

  // ---------------------------------------------------------------- user file
  // Remember the original upload alongside the object URL. prepareGiftFile() and
  // playFile() both use this; releaseFile()/dispose() forget it.
  _rememberFile(file, fallbackName = "") {
    const named = String((file && file.name) || fallbackName || "music");
    this.fileBlob = file || null;
    this.fileName = named;
    this.fileMime = String((file && file.type) || "");
    this.trackName = named.replace(/\.[^.]+$/, "") || "music";
    return named;
  }

  // Pause the element, detach its source and revoke the object URL without
  // forgetting the uploaded file itself.
  _detachFileSource() {
    if (this.audioEl) {
      try { this.audioEl.pause(); } catch (err) {}
      try { this.audioEl.removeAttribute("src"); } catch (err) {
        try { this.audioEl.src = ""; } catch (e2) {}
      }
      try { if (typeof this.audioEl.load === "function") this.audioEl.load(); } catch (err) {}
    }
    if (this.objectUrl) {
      try { URL.revokeObjectURL(this.objectUrl); } catch (err) {}
      this.objectUrl = null;
    }
  }

  async playFile(file) {
    if (!this.ensure()) return false;
    try { await this.ctx.resume(); } catch (err) {}
    this.stopSynth();
    this.playing = false;
    this.pauseFile();
    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.loop = true;
      if ("preload" in this.audioEl) this.audioEl.preload = "auto";
      this.fileSource = this.ctx.createMediaElementSource(this.audioEl);
      this.fileSource.connect(this.master);
    }
    if (this.objectUrl) {
      try { URL.revokeObjectURL(this.objectUrl); } catch (err) {}
      this.objectUrl = null;
    }
    this.objectUrl = URL.createObjectURL(file);
    this.audioEl.src = this.objectUrl;
    this._rememberFile(file);
    this.mode = "file";
    try {
      await this.audioEl.play();
    } catch (err) {
      console.warn("[music] Could not play this audio file:", err);
      this.playing = false;
      return false;
    }
    this.playing = true;
    return true;
  }

  // Gift boot helper. Loads the embedded song as the active source without
  // autoplaying and without creating an AudioContext before a user gesture.
  // The first toggle() from the user then goes through playFile() and starts it.
  // A paused file keeps fileBlob/fileName/fileMime for the next HTML export.
  async prepareGiftFile(blob, name = "") {
    if (!blob) return false;
    const wanted = String(name || blob.name || "music").trim().slice(0, 240) || "music";
    let file = blob;
    if (typeof File === "function" && typeof Blob !== "undefined" && blob instanceof Blob) {
      try { file = new File([blob], wanted, { type: blob.type || "" }); } catch (err) { file = blob; }
    }
    this.stopSynth();
    this.playing = false;
    this.pauseFile();
    this._detachFileSource();
    this._rememberFile(file, wanted);
    this.mode = "file";
    this.playing = false;
    return true;
  }

  pauseFile() {
    if (this.audioEl) {
      try { this.audioEl.pause(); } catch (err) {}
    }
  }

  // Stop the user's file, drop its blob URL and detach its source: nothing is left loaded.
  releaseFile() {
    this._detachFileSource();
    this.fileBlob = null;
    this.fileName = "";
    this.fileMime = "";
    this.trackName = "";
    if (this.mode === "file") {
      this.mode = null;
      this.playing = false;
    }
  }

  // ---------------------------------------------------------------- transport
  async toggle() {
    if (this.playing) {
      this.stopSynth();
      this.pauseFile();
      this.playing = false;
      return false;
    }
    if (this.mode === "file" && this.audioEl && this.objectUrl) {
      if (!this.ensure()) return false;
      try {
        await this.ctx.resume();
        await this.audioEl.play();
      } catch (err) {
        console.warn("[music] Could not resume this audio file:", err);
        this.playing = false;
        return false;
      }
      this.playing = true;
      return true;
    }
    if (this.mode === "file" && this.fileBlob) {
      // The song was prepared at gift boot without a gesture: this toggle is that gesture.
      return this.playFile(this.fileBlob);
    }
    return this.playBuiltin();
  }

  // Release every Web Audio resource (session, SFX, file, context). The instance can
  // be used again afterwards — ensure() builds a fresh graph on the next call.
  dispose() {
    const s = this.session;
    this.session = null;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (s) {
      s.ended = true;
      if (s.timer != null) {
        clearInterval(s.timer);
        s.timer = null;
      }
      this._disposeSession(s);
    }
    this.playing = false;
    for (const n of this._sfxNodes) {
      try { if (typeof n.stop === "function") n.stop(); } catch (err) {}
      try { n.disconnect(); } catch (err) {}
    }
    this._sfxNodes.clear();
    this._sfxVoices.clear();
    this._sfxLast = {};
    this.releaseFile();
    if (this.fileSource) {
      try { this.fileSource.disconnect(); } catch (err) {}
    }
    this.fileSource = null;
    this.audioEl = null;
    const ctx = this.ctx;
    const dead = [this.master, this.compressor, this.analyser, this.reverb, this.wet, this.synthBus, this.sfxBus, this._sfxSend, this.recordDest];
    for (const n of dead) if (n) { try { n.disconnect(); } catch (err) {} }
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.analyser = null;
    this.bins = null;
    this.recordDest = null;
    this.reverb = null;
    this.wet = null;
    this.synthBus = null;
    this.sfxBus = null;
    this._sfxSend = null;
    this._noiseBuf = null;
    this.mode = null;
    this.trackName = "";
    if (ctx && typeof ctx.close === "function") {
      try {
        const p = ctx.close();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch (err) {}
    }
  }

  // 0..1, weighted towards the lower bins so the tree "breathes" on the beat.
  level() {
    if (!this.ctx || !this.playing || !this.analyser) return 0;
    this.analyser.getByteFrequencyData(this.bins);
    let sum = 0;
    const n = 24;
    for (let i = 1; i <= n; i++) sum += this.bins[i] || 0;
    return Math.min(1, sum / (n * 200));
  }

  // ---------------------------------------------------------------- SFX transport
  // Fire-and-forget interactive sound. Returns true when a sound was scheduled,
  // false when it was throttled / capped / Web Audio is unavailable. Never throws.
  playSfx(kind = "chime", opts = {}) {
    const key = resolveSfxKind(kind);
    if (!this.ensure()) return false;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const gap = SFX_GAP[key] ?? 0.05;
    if (now - (this._sfxLast[key] ?? -1) < gap) return false;
    if (this._sfxVoices.size >= MAX_SFX_VOICES) return false;
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch (err) {}
    }
    const fn = this["_sfx_" + key];
    if (typeof fn !== "function") return false;
    this._sfxLast[key] = now;
    const o = opts && typeof opts === "object" ? opts : {};
    const gN = Number(o.gain);
    const pN = Number(o.pan);
    const bag = {
      nodes: [], sources: [], dest: this.sfxBus, t: now + 0.006,
      gain: o.gain == null || !Number.isFinite(gN) ? 1 : clamp(gN, 0, 2),
      pan: o.pan == null || !Number.isFinite(pN) ? 0 : clamp(pN, -1, 1),
    };
    const group = { key };
    this._sfxVoices.add(group);
    try {
      fn.call(this, bag, bag.t);
    } catch (err) {
      console.warn("[music] SFX failed:", key, err);
      for (const n of bag.nodes) {
        try { if (typeof n.stop === "function") n.stop(); } catch (e) {}
        try { n.disconnect(); } catch (e) {}
      }
      this._sfxVoices.delete(group);
      return false;
    }
    this._register(this._sfxNodes, bag.nodes, bag.sources, () => this._sfxVoices.delete(group));
    return bag.sources.length > 0;
  }

  // Friendly alias — both chime(kind) and playSfx(kind) call the same catalogue.
  chime(kind = "chime", opts = {}) {
    return this.playSfx(kind, opts);
  }

  // Track a group of nodes; when the last source fires "ended", disconnect the whole group
  // and drop it from `set` so long playback never accumulates dead nodes.
  _register(set, nodes, sources, onDone) {
    let pending = sources.length;
    if (!pending) {
      if (onDone) onDone();
      return;
    }
    const done = () => {
      if (pending <= 0) return;
      pending -= 1;
      if (pending > 0) return;
      for (const n of nodes) {
        set.delete(n);
        try { n.disconnect(); } catch (err) {}
      }
      if (onDone) onDone();
    };
    for (const n of nodes) set.add(n);
    for (const s of sources) s.onended = done;
  }

  // A panner (when available) feeding bag.dest; panTo adds a linear sweep.
  _out(bag, t, dur, pan, panTo) {
    const dest = bag.dest || this.sfxBus;
    const p = clamp((bag.pan || 0) + (pan || 0), -1, 1);
    const to = panTo == null ? null : clamp((bag.pan || 0) + panTo, -1, 1);
    if (this._canPan && (p !== 0 || to !== null)) {
      const node = this.ctx.createStereoPanner();
      node.pan.setValueAtTime(p, t);
      if (to !== null) node.pan.linearRampToValueAtTime(to, t + dur);
      node.connect(dest);
      bag.nodes.push(node);
      return node;
    }
    return dest;
  }

  // Struck tine / glass-bar / soft mallet note (music box, glockenspiel and SFX chimes).
  _ping(bag, t, midi, amp, decay, opts = {}) {
    const ctx = this.ctx;
    const f = midiToFreq(midi);
    const parts = PING_PARTIALS[opts.timbre || "tine"] || PING_PARTIALS.tine;
    const dest = this._out(bag, t, decay + 0.1, opts.pan || 0, null);
    const peakAmp = amp * (bag.gain ?? 1);
    for (const [ratio, level, len] of parts) {
      const hz = f * ratio;
      if (hz > 15000 || hz < 20) continue;
      const end = Math.max(0.05, decay * len);
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = hz;
      const g = ctx.createGain();
      const peak = Math.max(0.0002, peakAmp * level);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + end);
      o.connect(g);
      g.connect(dest);
      o.start(t);
      o.stop(t + end + 0.03);
      bag.nodes.push(o, g);
      bag.sources.push(o);
    }
  }

  // Filtered-noise gesture: puff, whoosh, paper flutter, shutter clack, snow brush.
  _sweep(bag, t, dur, amp, opts = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noise();
    src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = opts.type || "bandpass";
    const from = Math.max(20, opts.from ?? 1200);
    const to = Math.max(20, opts.to ?? from);
    flt.frequency.setValueAtTime(from, t);
    if (to !== from) flt.frequency.exponentialRampToValueAtTime(to, t + dur);
    flt.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    const peak = Math.max(0.0002, amp * (bag.gain ?? 1));
    const attack = Math.max(0.001, Math.min(opts.attack ?? 0.01, dur * 0.9));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const dest = this._out(bag, t, dur, opts.pan ?? 0, opts.panTo ?? null);
    src.connect(flt);
    flt.connect(g);
    g.connect(dest);
    const off = Math.random() * 1.4;
    src.start(t, off);
    src.stop(t + dur + 0.04);
    bag.nodes.push(src, flt, g);
    bag.sources.push(src);
  }

  // Pitching sine/triangle blip: pops, risers, soft beeps.
  _glide(bag, t, from, to, dur, amp, opts = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = opts.type || "sine";
    o.frequency.setValueAtTime(from, t);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const g = ctx.createGain();
    const peak = Math.max(0.0002, amp * (bag.gain ?? 1));
    const attack = Math.max(0.001, Math.min(opts.attack ?? 0.006, dur * 0.85));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const dest = this._out(bag, t, dur, opts.pan ?? 0, null);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.03);
    bag.nodes.push(o, g);
    bag.sources.push(o);
  }

  // ---------------------------------------------------------------- SFX catalogue
  // Every kind is original, short and tuned to D major so it sits with the piece.
  _sfx_chime(bag, t) {
    this._ping(bag, t, 86, 0.17, 0.8, { timbre: "glass", pan: 0.1 });
    this._ping(bag, t + 0.075, 93, 0.12, 0.75, { timbre: "glass", pan: -0.1 });
    this._ping(bag, t + 0.075, 81, 0.1, 0.95, { timbre: "tine" });
  }

  _sfx_morph(bag, t) {
    // rising air + a five-note glass ladder: the tree "unfolding" into a galaxy
    this._sweep(bag, t, 0.72, 0.13, { from: 320, to: 3600, q: 1.1, attack: 0.18, pan: -0.35, panTo: 0.35 });
    this._glide(bag, t + 0.02, midiToFreq(62), midiToFreq(74), 0.5, 0.045, { attack: 0.09 });
    [74, 81, 86, 90, 93].forEach((m, i) => {
      this._ping(bag, t + 0.06 + i * 0.075, m, 0.135 - i * 0.008, 0.9, { timbre: "glass", pan: -0.3 + i * 0.15 });
    });
  }

  _sfx_photo(bag, t) {
    // warm pop, then two glass notes like a photo landing on the tree
    this._glide(bag, t, 620, 300, 0.09, 0.12, { attack: 0.004 });
    this._ping(bag, t + 0.055, 86, 0.17, 0.55, { timbre: "glass", pan: 0.12 });
    this._ping(bag, t + 0.12, 93, 0.13, 0.65, { timbre: "glass", pan: -0.12 });
    this._sweep(bag, t, 0.16, 0.035, { type: "highpass", from: 4200, q: 0.7, attack: 0.01 });
  }

  _sfx_wish(bag, t) {
    // a wish lifts: D-major glass/tine ladder, airy shimmer, low warm swell
    const amps = [0.15, 0.135, 0.12, 0.1];
    [86, 90, 93, 98].forEach((m, i) => {
      this._ping(bag, t + i * 0.095, m, amps[i], 1.35, { timbre: "tine", pan: -0.22 + i * 0.15 });
    });
    this._ping(bag, t, 74, 0.075, 1.7, { timbre: "soft" });
    this._ping(bag, t + 0.36, 98, 0.07, 1.2, { timbre: "glass", pan: 0.2 });
    this._sweep(bag, t + 0.04, 1.15, 0.085, { from: 2600, to: 7200, q: 0.98, attack: 0.36, pan: -0.2, panTo: 0.25 });
  }

  _sfx_open(bag, t) {
    this._ping(bag, t, 76, 0.14, 0.38, { timbre: "tine", pan: -0.08 });
    this._ping(bag, t + 0.065, 83, 0.14, 0.5, { timbre: "tine", pan: 0.1 });
    this._sweep(bag, t, 0.22, 0.06, { from: 500, to: 1900, q: 0.9, attack: 0.04 });
  }

  _sfx_close(bag, t) {
    this._ping(bag, t, 83, 0.13, 0.32, { timbre: "soft", pan: 0.06 });
    this._ping(bag, t + 0.06, 76, 0.135, 0.42, { timbre: "soft", pan: -0.08 });
    this._sweep(bag, t, 0.2, 0.055, { from: 1800, to: 450, q: 0.9, attack: 0.015 });
  }

  _sfx_shutter(bag, t) {
    // two mechanical clacks (band-passed noise bursts) + a tiny spring thump
    this._sweep(bag, t, 0.036, 0.42, { from: 2600, q: 1.4, attack: 0.002, pan: 0.06 });
    this._sweep(bag, t + 0.06, 0.046, 0.34, { from: 1500, q: 1.1, attack: 0.002, pan: -0.06 });
    this._glide(bag, t + 0.06, 200, 110, 0.055, 0.17, { type: "triangle", attack: 0.003 });
    this._ping(bag, t + 0.004, 98, 0.075, 0.09, { timbre: "glass" });
  }

  _sfx_tick(bag, t) {
    this._ping(bag, t, 90, 0.15, 0.09, { timbre: "glass" });
    this._sweep(bag, t, 0.035, 0.14, { from: 1800, to: 3200, q: 0.8, attack: 0.002 });
  }

  _sfx_star(bag, t) {
    this._ping(bag, t, 93, 0.15, 0.9, { timbre: "glass", pan: 0.08 });
    this._ping(bag, t, 81, 0.06, 0.55, { timbre: "tine", pan: -0.12 });
    this._sweep(bag, t, 0.4, 0.04, { from: 5200, to: 8600, q: 1.2, attack: 0.03 });
  }

  _sfx_snow(bag, t) {
    this._sweep(bag, t, 0.8, 0.075, { type: "highpass", from: 3600, to: 6800, q: 0.7, attack: 0.25, pan: -0.25, panTo: 0.25 });
    this._ping(bag, t + 0.16, 93, 0.055, 0.9, { timbre: "glass", pan: 0.18 });
    this._ping(bag, t + 0.34, 98, 0.045, 0.8, { timbre: "glass", pan: -0.15 });
  }

  _sfx_paper(bag, t) {
    [0, 0.075, 0.16].forEach((d, i) => {
      this._sweep(bag, t + d, 0.055, 0.16 - i * 0.023, {
        from: 1000 + i * 500, to: 2100 + i * 300, q: 0.7, attack: 0.004, pan: i % 2 ? 0.2 : -0.2,
      });
    });
    this._ping(bag, t + 0.17, 86, 0.095, 0.35, { timbre: "tine", pan: 0.1 });
  }

  _sfx_success(bag, t) {
    [74, 78, 81, 86].forEach((m, i) => this._ping(bag, t + i * 0.078, m, 0.135, 1.05, { timbre: "tine", pan: -0.15 + i * 0.1 }));
    this._ping(bag, t + 0.24, 93, 0.08, 1.0, { timbre: "glass", pan: 0.2 });
    this._sweep(bag, t + 0.16, 0.5, 0.04, { type: "highpass", from: 5000, q: 0.7, attack: 0.12 });
  }

  _sfx_record(bag, t) {
    this._glide(bag, t, 660, 660, 0.07, 0.11, { attack: 0.004 });
    this._glide(bag, t + 0.11, 880, 880, 0.07, 0.11, { attack: 0.004 });
  }

  _sfx_delete(bag, t) {
    this._ping(bag, t, 81, 0.135, 0.32, { timbre: "soft", pan: 0.06 });
    this._ping(bag, t + 0.075, 74, 0.14, 0.4, { timbre: "soft", pan: -0.06 });
    this._sweep(bag, t, 0.22, 0.075, { from: 900, to: 300, q: 0.8, attack: 0.02 });
  }

  // ---------------------------------------------------------------- synth voices
  _boxNote(s, ev, t) {
    const bag = { nodes: [], sources: [], dest: s.voices.box, gain: 1, pan: 0 };
    const decay = clamp(2.65 - (ev.midi - 60) * 0.028, 0.85, 2.7);
    this._ping(bag, t, ev.midi, 0.66 * ev.vel, decay, { timbre: "tine" });
    // the tiny pin-pluck tick that makes a comb tine read as "music box"
    const hz = Math.min(4200, midiToFreq(ev.midi) * 3);
    this._sweep(bag, t, 0.035, 0.095 * ev.vel, { from: hz, to: hz * 0.55, q: 1.1, attack: 0.002 });
    this._register(s.nodes, bag.nodes, bag.sources);
  }

  _glockNote(s, ev, t) {
    const bag = { nodes: [], sources: [], dest: s.voices.glock, gain: 1, pan: 0 };
    const base = clamp(2.0 - (ev.midi - 81) * 0.035, 0.7, 2.05);
    this._ping(bag, t, ev.midi, 0.76 * ev.vel, ev.spark ? base * 0.6 : base, { timbre: "glass" });
    this._register(s.nodes, bag.nodes, bag.sources);
  }

  _bassNote(s, ev, t) {
    const ctx = this.ctx;
    const f = midiToFreq(ev.midi);
    const out = s.voices.bass;
    const nodes = [];
    const sources = [];
    const add = (type, mul, amp, decay, attack) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mul;
      const g = ctx.createGain();
      const peak = Math.max(0.0002, amp * ev.vel);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + decay + 0.04);
      nodes.push(o, g);
      sources.push(o);
    };
    add("sine", 1, 0.85, 1.55, 0.014);
    add("triangle", 1, 0.22, 0.75, 0.008);
    add("sine", 2, 0.14, 0.45, 0.008);
    this._register(s.nodes, nodes, sources);
  }

  _padChord(s, ev, t0) {
    const ctx = this.ctx;
    const out = s.voices.strings;
    const dur = ev.dur * BEAT;
    const t = Math.max(0, t0 - 0.04);
    const attack = Math.min(0.55, dur * 0.45);
    const release = 0.95;
    const end = t + dur + release;
    const nodes = [];
    const sources = [];

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.6;
    filter.frequency.setValueAtTime(520, t);
    filter.frequency.exponentialRampToValueAtTime(1500, t + Math.min(0.8, dur * 0.5));
    filter.frequency.exponentialRampToValueAtTime(900, t + dur);
    filter.frequency.exponentialRampToValueAtTime(430, end);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(1, t + attack);
    amp.gain.setValueAtTime(1, t + dur);
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    filter.connect(amp);
    amp.connect(out);
    nodes.push(filter, amp);

    // Slow shared vibrato (≈4.6 Hz, ±4.5 cents) — just enough to feel like bowed strings.
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 4.6;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 4.5;
    lfo.connect(lfoGain);
    lfo.start(t);
    lfo.stop(end + 0.06);
    nodes.push(lfo, lfoGain);
    sources.push(lfo);

    for (const midi of ev.notes) {
      const f = midiToFreq(midi);
      for (const [pan, cents] of [[-0.42, -6], [0.42, 6]]) {
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        o.detune.value = cents;
        lfoGain.connect(o.detune);
        const g = ctx.createGain();
        g.gain.value = 0.058;
        o.connect(g);
        if (this._canPan) {
          const p = ctx.createStereoPanner();
          p.pan.value = pan;
          g.connect(p);
          p.connect(filter);
          nodes.push(p);
        } else {
          g.connect(filter);
        }
        o.start(t);
        o.stop(end + 0.06);
        nodes.push(o, g);
        sources.push(o);
      }
    }
    this._register(s.nodes, nodes, sources);
  }

  _snowBrush(s, ev, t) {
    const bag = { nodes: [], sources: [], dest: s.voices.snow, gain: 1, pan: 0 };
    this._sweep(bag, t, 0.2, 1.7 * ev.vel, { type: "highpass", from: 5200, to: 7600, q: 0.6, attack: 0.02 });
    this._register(s.nodes, bag.nodes, bag.sources);
  }
}
