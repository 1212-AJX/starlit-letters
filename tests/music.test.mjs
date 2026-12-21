// tests/music.test.mjs — run with:  node --test tests/music.test.mjs
//
// Pure Node (no browser, no dependencies). The real `Music` class is exercised
// end-to-end against a small recording mock of AudioContext: graph wiring,
// scheduler (full loop + wrap + throttled tab), transport, file cleanup,
// volume/mood blending and every SFX kind.

import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  Music, SCORE_EVENTS, SCORE, MOODS, MOOD_ALIASES, SFX_KINDS, SFX_ALIASES, SFX_GAP,
  BPM, BEAT, BARS, BEATS_PER_BAR, LOOP_BEATS, LOOP_SECONDS,
  VOICES, VOICE_TRIM, MASTER_GAIN, LOOKAHEAD, DISPOSE_MS, MAX_SFX_VOICES,
  buildScore, resolveMood, resolveSfxKind, normalizeKey,
} from "../js/music.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ------------------------------------------------------------------ mock Web Audio
const env = {
  contexts: [], audios: [], blobUrls: new Map(), revoked: new Set(), urlSeq: 0,
  failNextPlay: false, nextOptions: null, saved: null, musics: [],
};

class FakeParam {
  constructor(value = 0) { this.value = value; this.calls = []; }
  setValueAtTime(v, t) { this.calls.push(["set", v, t]); this.value = v; return this; }
  linearRampToValueAtTime(v, t) { this.calls.push(["lin", v, t]); this.value = v; return this; }
  exponentialRampToValueAtTime(v, t) {
    if (!(v > 0)) throw new Error(`exponentialRampToValueAtTime needs a positive target, got ${v}`);
    this.calls.push(["exp", v, t]); this.value = v; return this;
  }
  setTargetAtTime(v, t, tc) { this.calls.push(["target", v, t, tc]); this.value = v; return this; }
  cancelScheduledValues(t) { this.calls.push(["cancel", t]); return this; }
}

class FakeNode {
  constructor(ctx, kind) {
    this.ctx = ctx; this.kind = kind; this.outputs = new Set();
    this.connectCalls = 0; this.disconnectCalls = 0;
    ctx.nodes.push(this);
  }
  connect(dest) { this.connectCalls += 1; this.outputs.add(dest); return dest; }
  disconnect() { this.disconnectCalls += 1; this.outputs.clear(); }
}

class FakeSource extends FakeNode {
  constructor(ctx, kind) { super(ctx, kind); this.startCalls = []; this.stopCalls = []; this.onended = null; }
  start(t = 0, offset = 0) { this.startCalls.push([t, offset]); this.ctx.started.push(this); }
  stop(t) { this.stopCalls.push(t); }
}

class FakeOsc extends FakeSource {
  constructor(ctx) { super(ctx, "oscillator"); this.type = "sine"; this.frequency = new FakeParam(440); this.detune = new FakeParam(0); }
}
class FakeBufferSource extends FakeSource {
  constructor(ctx) { super(ctx, "bufferSource"); this.buffer = null; this.loop = false; }
}
class FakeGain extends FakeNode {
  constructor(ctx) { super(ctx, "gain"); this.gain = new FakeParam(1); }
}
class FakeBiquad extends FakeNode {
  constructor(ctx) { super(ctx, "biquad"); this.type = "lowpass"; this.frequency = new FakeParam(350); this.Q = new FakeParam(1); this.gain = new FakeParam(0); }
}
class FakeConvolver extends FakeNode {
  constructor(ctx) { super(ctx, "convolver"); this.buffer = null; }
}
class FakeAnalyser extends FakeNode {
  constructor(ctx) { super(ctx, "analyser"); this.fftSize = 2048; this.smoothingTimeConstant = 0.5; this.fillValue = 0; }
  get frequencyBinCount() { return this.fftSize >> 1; }
  getByteFrequencyData(arr) { arr.fill(this.fillValue); }
}
class FakeMediaStreamDestination extends FakeNode {
  constructor(ctx) {
    super(ctx, "mediaStreamDestination");
    this.stream = { getAudioTracks: () => [{ kind: "audio", id: "mock-audio-track" }] };
  }
}
class FakePanner extends FakeNode {
  constructor(ctx) { super(ctx, "panner"); this.pan = new FakeParam(0); }
}
class FakeCompressor extends FakeNode {
  constructor(ctx) {
    super(ctx, "compressor");
    this.threshold = new FakeParam(-24); this.knee = new FakeParam(30); this.ratio = new FakeParam(12);
    this.attack = new FakeParam(0.003); this.release = new FakeParam(0.25); this.reduction = 0;
  }
}
class FakeMediaElementSource extends FakeNode {
  constructor(ctx, el) { super(ctx, "mediaElementSource"); this.mediaElement = el; }
}

class FakeAudioContext {
  constructor() {
    env.contexts.push(this);
    this.sampleRate = 48000;
    this.currentTime = 0;
    this.state = "suspended";
    this.nodes = [];
    this.started = [];
    this.destination = new FakeNode(this, "destination");
    this.resumeCalls = 0;
    this.closeCalls = 0;
    this.mediaSourceCalls = 0;
    const opts = env.nextOptions || {};
    if (opts.noPan) this.createStereoPanner = undefined;
    if (opts.noComp) this.createDynamicsCompressor = undefined;
  }
  resume() { this.resumeCalls += 1; this.state = "running"; return Promise.resolve(); }
  close() { this.closeCalls += 1; this.state = "closed"; return Promise.resolve(); }
  createGain() { return new FakeGain(this); }
  createOscillator() { return new FakeOsc(this); }
  createBufferSource() { return new FakeBufferSource(this); }
  createBiquadFilter() { return new FakeBiquad(this); }
  createConvolver() { return new FakeConvolver(this); }
  createAnalyser() { return new FakeAnalyser(this); }
  createMediaStreamDestination() { return new FakeMediaStreamDestination(this); }
  createStereoPanner() { return new FakePanner(this); }
  createDynamicsCompressor() { return new FakeCompressor(this); }
  createMediaElementSource(el) { this.mediaSourceCalls += 1; return new FakeMediaElementSource(this, el); }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels, length, sampleRate, duration: length / sampleRate,
      getChannelData: (c) => data[c],
    };
  }
}

class FakeAudio {
  constructor() {
    env.audios.push(this);
    this.loop = false; this.preload = ""; this.src = ""; this.paused = true;
    this.playCalls = 0; this.pauseCalls = 0; this.loadCalls = 0; this.removedSrc = false;
  }
  play() {
    this.playCalls += 1;
    if (env.failNextPlay) { env.failNextPlay = false; return Promise.reject(new Error("mock autoplay blocked")); }
    this.paused = false;
    return Promise.resolve();
  }
  pause() { this.pauseCalls += 1; this.paused = true; }
  load() { this.loadCalls += 1; }
  removeAttribute(name) { if (name === "src") { this.src = ""; this.removedSrc = true; } }
}

function installEnv() {
  env.saved = {
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
    Audio: Object.getOwnPropertyDescriptor(globalThis, "Audio"),
    create: URL.createObjectURL, revoke: URL.revokeObjectURL,
  };
  globalThis.window = { AudioContext: FakeAudioContext };
  globalThis.Audio = FakeAudio;
  URL.createObjectURL = (file) => {
    const u = `blob:mock/${++env.urlSeq}/${(file && file.name) || "file"}`;
    env.blobUrls.set(u, file);
    return u;
  };
  URL.revokeObjectURL = (u) => { env.revoked.add(u); };
}

function restoreEnv() {
  const s = env.saved;
  if (s.window) Object.defineProperty(globalThis, "window", s.window); else delete globalThis.window;
  if (s.Audio) Object.defineProperty(globalThis, "Audio", s.Audio); else delete globalThis.Audio;
  URL.createObjectURL = s.create;
  URL.revokeObjectURL = s.revoke;
}

// Every Music instance is tracked so an assertion failure can never leave a
// scheduler interval behind and hang the test process.
function make() {
  const m = new Music();
  env.musics.push(m);
  return m;
}

beforeEach(() => {
  env.contexts = []; env.audios = []; env.blobUrls = new Map(); env.revoked = new Set();
  env.urlSeq = 0; env.failNextPlay = false; env.nextOptions = null; env.musics = [];
  installEnv();
});
afterEach(() => {
  for (const m of env.musics) { try { m.dispose(); } catch (err) {} }
  restoreEnv();
});

// Follow `outputs` links in the mock graph.
function reaches(from, target) {
  const stack = [from];
  const seen = new Set();
  while (stack.length) {
    const n = stack.pop();
    if (n === target) return true;
    if (!n || seen.has(n)) continue;
    seen.add(n);
    if (n.outputs) for (const o of n.outputs) stack.push(o);
  }
  return false;
}

// ------------------------------------------------------------------ pure score tests
test("score: an original ~50 s waltz in 3/4 with a complete 24-bar melody", () => {
  assert.ok(LOOP_SECONDS >= 45 && LOOP_SECONDS <= 60, `loop is ${LOOP_SECONDS.toFixed(2)} s`);
  assert.ok(Math.abs(LOOP_SECONDS - 50.23) < 0.05);
  assert.equal(BARS, 24);
  assert.equal(BEATS_PER_BAR, 3);
  assert.equal(LOOP_BEATS, BARS * BEATS_PER_BAR);
  assert.ok(near(LOOP_SECONDS, LOOP_BEATS * BEAT));
  assert.ok(Math.abs(BPM - 86) < 1e-12);
  assert.equal(SCORE.bpm, BPM);
  assert.equal(SCORE.loopSeconds, LOOP_SECONDS);

  // deterministic builder and frozen exported schedule
  assert.deepEqual(buildScore(), buildScore());
  assert.equal(SCORE_EVENTS.length, buildScore().length);
  assert.ok(Object.isFrozen(SCORE_EVENTS) && Object.isFrozen(SCORE_EVENTS[0]));

  let prevBeat = -Infinity;
  for (const ev of SCORE_EVENTS) {
    assert.ok(ev.beat >= prevBeat, "events are sorted by beat");
    prevBeat = ev.beat;
    assert.ok(ev.beat >= 0 && ev.beat < LOOP_BEATS, `beat ${ev.beat} lies inside the loop`);
    assert.ok(ev.vel > 0 && ev.vel <= 1, `velocity ${ev.vel}`);
    assert.ok(VOICES.includes(ev.voice));
  }

  // every bar of the music-box lead adds up to one 3/4 bar
  const boxes = SCORE_EVENTS.filter((e) => e.voice === "box");
  assert.ok(boxes.length >= 60);
  const perBar = Array.from({ length: BARS }, () => 0);
  for (const ev of boxes) {
    const b = Math.floor(ev.beat / BEATS_PER_BAR + 1e-9);
    assert.ok(b >= 0 && b < BARS);
    perBar[b] += ev.dur;
  }
  // bar 8 ends with a one-beat rest (perBar[7] === 2); every other bar is full
  assert.deepEqual(perBar, Array.from({ length: BARS }, (_, i) => (i === 7 ? 2 : BEATS_PER_BAR)));
  assert.ok(near(boxes[0].beat, 0));
  assert.ok(near(boxes.at(-1).beat + boxes.at(-1).dur, LOOP_BEATS), "last melody note closes the loop");
  // a real rest exists (bar 8, beat 3) so the phrase can breathe and the sparkle can answer
  assert.equal(boxes.some((e) => e.beat === 23), false);
  assert.ok(boxes.some((e) => e.beat === 21 && e.dur === 2));

  // all pitches stay inside D major (D E F# G A B C#)
  const D_MAJOR = new Set([2, 4, 6, 7, 9, 11, 1]);
  for (const ev of SCORE_EVENTS) {
    if (ev.midi != null) assert.ok(D_MAJOR.has(ev.midi % 12), `midi ${ev.midi} (${ev.voice} @${ev.beat}) is diatonic`);
    if (ev.notes) for (const m of ev.notes) assert.ok(D_MAJOR.has(m % 12), `pad note ${m} is diatonic`);
  }
});

test("score: it is not Jingle Bells — different metre, contour and opening", () => {
  const boxes = SCORE_EVENTS.filter((e) => e.voice === "box");
  // Jingle Bells' chorus opens with seven repeated E's in 4/4: we have neither.
  assert.notEqual(BEATS_PER_BAR, 4);
  const jingleOpening = [76, 76, 76, 76, 76, 76, 76, 79, 72, 74, 76];
  assert.notDeepEqual(boxes.slice(0, jingleOpening.length).map((e) => e.midi), jingleOpening);
  for (let i = 2; i < boxes.length; i++) {
    assert.ok(!(boxes[i].midi === boxes[i - 1].midi && boxes[i].midi === boxes[i - 2].midi), "no three identical notes in a row");
  }
  // the opening motif: A4 D5 F#5 | E5 D5 B4 — a waltz gesture of our own
  assert.deepEqual(boxes.slice(0, 6).map((e) => e.midi), [69, 74, 78, 76, 74, 71]);
  // no direct quotes of the Jingle Bells pitch sequence anywhere in the lead
  const seq = boxes.map((e) => e.midi).join(",");
  assert.ok(!seq.includes(jingleOpening.join(",")));
});

test("score: five layered voices, complete harmony, glock only plays chord tones", () => {
  const counts = Object.fromEntries(VOICES.map((v) => [v, 0]));
  for (const ev of SCORE_EVENTS) counts[ev.voice] += 1;
  assert.ok(VOICES.length >= 5);
  assert.ok(counts.box >= 60, "music-box lead");
  assert.ok(counts.glock >= 80, "glockenspiel arpeggio + sparkles");
  assert.ok(counts.strings >= 24, "warm string chords");
  assert.ok(counts.bass >= 45, "bass roots + fifths");
  assert.equal(counts.snow, BARS * 2, "snow brushes on beats 2 and 3");

  // strings: one pad event per chord, contiguous over the whole loop, four chord tones each
  const CHORD_TONES = {
    D: new Set([2, 6, 9]), Bm: new Set([11, 2, 6]), G: new Set([7, 11, 2]),
    Em: new Set([4, 7, 11]), A: new Set([9, 1, 4]), A7: new Set([9, 1, 4, 7]),
  };
  const pads = SCORE_EVENTS.filter((e) => e.voice === "strings");
  assert.equal(pads[0].beat, 0);
  let cursor = 0;
  for (const pad of pads) {
    assert.ok(near(pad.beat, cursor), "chords tile the loop without holes");
    assert.ok(pad.dur > 0);
    assert.equal(pad.notes.length, 4);
    for (const m of pad.notes) assert.ok(CHORD_TONES[pad.chord].has(m % 12), `${pad.chord} pad tone ${m}`);
    cursor = pad.beat + pad.dur;
  }
  assert.ok(near(cursor, LOOP_BEATS));

  // every glock note (arpeggio + sparkle) is a tone of the chord sounding at that beat
  const glocks = SCORE_EVENTS.filter((e) => e.voice === "glock");
  for (const g of glocks) {
    const pad = pads.find((p) => g.beat >= p.beat - 1e-9 && g.beat < p.beat + p.dur - 1e-9);
    assert.ok(pad, `chord active at glock beat ${g.beat}`);
    assert.ok(CHORD_TONES[pad.chord].has(g.midi % 12), `glock ${g.midi} against ${pad.chord} @${g.beat}`);
    assert.ok(g.midi >= 79 && g.midi <= 98, "glock lives in its bright high register");
  }
  assert.equal(glocks.filter((g) => g.spark).length, 12, "three shooting-star runs of four 16ths");

  // bass: downbeat root + fifth on beat 3 where the chord lasts a whole bar
  const bass = SCORE_EVENTS.filter((e) => e.voice === "bass");
  const roots = bass.filter((b) => b.vel >= 0.9);
  const fifths = bass.filter((b) => b.vel < 0.9);
  assert.equal(roots.length, pads.length);
  for (const r of roots) assert.ok(CHORD_TONES[pads.find((p) => p.beat <= r.beat && r.beat < p.beat + p.dur).chord].has(r.midi % 12));
  for (const f of fifths) {
    const pad = pads.find((p) => p.beat <= f.beat && f.beat < p.beat + p.dur);
    assert.equal(f.midi, pad.root + 7);
    assert.ok(near(f.beat, pad.beat + 2));
  }
});

test("moods + SFX names: presets, aliases and safe fallbacks", () => {
  assert.deepEqual(Object.keys(MOODS).sort(), ["festive", "galaxy", "winter", "wish"]);
  for (const [name, mix] of Object.entries(MOODS)) {
    assert.deepEqual(Object.keys(mix).sort(), [...VOICES].sort(), name);
    for (const v of VOICES) assert.ok(mix[v] >= 0 && mix[v] <= 1, `${name}.${v}`);
  }
  // at least three voices change between any two presets -> real, audible mixing
  const names = Object.keys(MOODS);
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const changed = VOICES.filter((v) => MOODS[names[i]][v] !== MOODS[names[j]][v]);
    assert.ok(changed.length >= 3, `${names[i]} vs ${names[j]} only changes ${changed}`);
  }
  assert.equal(resolveMood("winter"), "winter");
  assert.equal(resolveMood(" Winter's Night "), "winter");
  assert.equal(resolveMood("calm"), "winter");
  assert.equal(resolveMood("tree"), "winter");
  assert.equal(resolveMood("classic"), "winter");
  assert.equal(resolveMood("Frost"), "galaxy");
  assert.equal(resolveMood("dreamy"), "galaxy");
  assert.equal(resolveMood("letter"), "wish");
  assert.equal(resolveMood("blossom"), "wish");
  assert.equal(resolveMood("joy"), "festive");
  assert.equal(resolveMood("nonsense"), null);
  assert.equal(resolveMood("constructor"), null, "prototype keys are not moods");
  assert.equal(resolveMood(""), null);
  for (const [alias, mood] of Object.entries(MOOD_ALIASES)) {
    assert.equal(normalizeKey(alias), alias, `alias ${alias} is normalised`);
    assert.ok(mood in MOODS);
  }

  for (const kind of SFX_KINDS) assert.equal(resolveSfxKind(kind), kind);
  assert.equal(SFX_KINDS.length, 14);
  assert.deepEqual(SFX_KINDS.slice(0, 5), ["chime", "morph", "photo", "wish", "open"]);
  assert.ok(SFX_KINDS.includes("shutter"));
  for (const kind of SFX_KINDS) assert.ok(SFX_GAP[kind] > 0 && SFX_GAP[kind] < 1, `gap for ${kind}`);
  assert.equal(resolveSfxKind("Morph-In"), "morph");
  assert.equal(resolveSfxKind("polaroid"), "photo");
  assert.equal(resolveSfxKind("camera"), "shutter");
  assert.equal(resolveSfxKind("postcard"), "paper");
  assert.equal(resolveSfxKind("tick"), "tick");
  assert.equal(resolveSfxKind(undefined), "chime");
  assert.equal(resolveSfxKind("totally-unknown"), "chime");
  assert.equal(resolveSfxKind("constructor"), "chime", "prototype keys fall back to chime");
  for (const [alias, kind] of Object.entries(SFX_ALIASES)) {
    assert.equal(normalizeKey(alias), alias);
    assert.ok(SFX_KINDS.includes(kind));
  }
  for (const kind of SFX_KINDS) assert.equal(typeof Music.prototype["_sfx_" + kind], "function", `_sfx_${kind} exists`);
});

test("source: synthesised locally — no remote or bundled audio assets", async () => {
  const src = await readFile(new URL("../js/music.js", import.meta.url), "utf8");
  for (const bad of ["fetch(", "XMLHttpRequest", "https://", "http://", ".mp3", ".wav", ".ogg", ".m4a", "<audio"]) {
    assert.ok(!src.includes(bad), `music.js must not reference ${bad}`);
  }
  assert.ok(src.includes("createOscillator"), "uses OscillatorNodes");
  assert.ok(src.includes("createBufferSource"), "uses noise buffer sources");
  assert.ok(src.includes("new Audio()"), "Audio is only instantiated for the user's own file");
  assert.ok(src.includes("recordDest"), "keeps the recording destination");
});

// ------------------------------------------------------------------ graph & lifecycle with mock AudioContext
test("public surface: legacy methods/properties remain, new methods exist, nothing is eager", () => {
  const m = make();
  for (const name of ["ensure", "playBuiltin", "stopSynth", "playFile", "pauseFile", "toggle", "level", "setVolume", "setMood", "playSfx", "chime", "dispose", "releaseFile"]) {
    assert.equal(typeof m[name], "function", name);
  }
  assert.equal(m.ctx, null);
  assert.equal(m.mode, null);
  assert.equal(m.playing, false);
  assert.equal(m.trackName, "");
  assert.equal(m.volume, 1);
  assert.equal(m.mood, "winter");
  assert.deepEqual(m.moodMix, { ...MOODS.winter });
  assert.equal(m.timer, null);
  assert.equal(env.contexts.length, 0, "constructing Music must not create an AudioContext");
});

test("ensure(): single master bus feeds analyser + recordDest, reverb and all voices route through it", () => {
  const m = make();
  assert.equal(m.ensure(), true);
  assert.equal(m.ensure(), true);
  assert.equal(env.contexts.length, 1, "ensure() creates exactly one context");
  const ctx = m.ctx;
  assert.equal(ctx.state, "suspended", "nothing is resumed until a user-triggered call");
  assert.equal(ctx.resumeCalls, 0);
  assert.equal(m.timer, null);
  assert.equal(m.playing, false);
  assert.equal(m.analyser.fftSize, 512);
  assert.equal(m.bins.length, 256);
  assert.equal(m.analyser.smoothingTimeConstant, 0.75);
  assert.equal(m.recordDest.stream.getAudioTracks().length, 1);
  assert.ok(m.compressor, "glue compressor present when supported");
  assert.equal(m.master.gain.value, MASTER_GAIN);
  assert.equal(m.synthBus.gain.value, 0.55);
  // master → compressor → analyser → destination and → recordDest
  assert.ok(reaches(m.master, m.compressor));
  assert.ok(reaches(m.master, m.analyser));
  assert.ok(reaches(m.master, m.recordDest), "recording tap sits after the master bus");
  assert.ok(reaches(m.master, ctx.destination));
  assert.ok(reaches(m.analyser, ctx.destination));
  // reverb loop: synth/sfx → reverb → wet → master
  assert.ok(reaches(m.reverb, m.wet) && reaches(m.wet, m.master));
  assert.ok(reaches(m.synthBus, m.master) && reaches(m.synthBus, m.reverb));
  assert.ok(reaches(m.sfxBus, m.master) && reaches(m.sfxBus, m.reverb));
  assert.ok(m.reverb.buffer && m.reverb.buffer.numberOfChannels === 2);
  m.dispose();
});

test("ensure(): still works without StereoPanner / DynamicsCompressor (fallback wiring)", async () => {
  env.nextOptions = { noPan: true, noComp: true };
  const m = make();
  assert.equal(m.ensure(), true);
  const ctx = m.ctx;
  assert.equal(ctx.state, "suspended");
  assert.equal(ctx.resumeCalls, 0);
  assert.equal(m.compressor, null);
  assert.ok(m.master.outputs.has(m.analyser) && m.master.outputs.has(m.recordDest));
  assert.ok(m.analyser.outputs.has(ctx.destination));
  assert.equal(await m.playBuiltin(), true);
  assert.equal(ctx.resumeCalls, 1);
  assert.ok(ctx.started.length > 0);
  assert.equal(ctx.nodes.some((n) => n.kind === "panner"), false, "no panners were created");
  m.stopSynth();
  assert.equal(m.playSfx("morph"), true);
  assert.equal(ctx.nodes.some((n) => n.kind === "panner"), false);
  m.dispose();
  await sleep(40);
});

test("toggle(): starts the built-in, pauses with a fade, disposes every node, then restarts cleanly", async () => {
  const m = make();
  assert.equal(await m.toggle(), true);
  assert.equal(env.contexts.length, 1);
  const ctx = m.ctx;
  assert.equal(ctx.state, "running");
  assert.equal(m.playing, true);
  assert.equal(m.mode, "synth");
  assert.equal(m.trackName, "");
  assert.ok(m.timer !== null);
  const session = m.session;
  assert.ok(session);
  assert.equal(session.idx > 0, true, "the first look-ahead window was scheduled immediately");
  assert.ok(ctx.started.length > 0, "notes were handed to Web Audio at once");
  for (const src of ctx.started) {
    const t = src.startCalls[0][0];
    // strings begin 0.04 s early so their slow attack blooms on the beat
    assert.ok(t >= session.loopStart - 0.05 && t <= ctx.currentTime + LOOKAHEAD + 0.25, `start ${t} in look-ahead window`);
  }
  // each voice bus starts with trim × mood(winter)
  for (const v of VOICES) assert.ok(near(session.voices[v].gain.value, VOICE_TRIM[v] * MOODS.winter[v]));

  const snapshot = new Set(session.nodes);
  assert.ok(snapshot.size > 0);
  assert.equal(await m.toggle(), false, "second toggle pauses");
  assert.equal(m.playing, false);
  assert.equal(m.timer, null);
  assert.equal(m.session, null);
  assert.equal(session.ended, true);
  assert.equal(session.idx >= 0, true);
  // gate is faded (not hard-cut) over FADE_OUT seconds
  const fade = session.gate.gain.calls.filter((c) => c[0] === "lin").at(-1);
  assert.ok(fade && fade[1] === 0.0001 && near(fade[2], ctx.currentTime + 0.07));

  await sleep(DISPOSE_MS + 80);
  assert.equal(session.nodes.size, 0, "tracked nodes are released after the fade");
  for (const n of snapshot) {
    if (typeof n.stop === "function") assert.ok(n.stopCalls.length >= 1, `${n.kind} was stopped`);
    assert.ok(n.disconnectCalls >= 1, `${n.kind} was disconnected`);
  }
  for (const n of session.owned) assert.ok(n.disconnectCalls >= 1, "gate / voice buses disconnected");

  // toggle again → brand-new run from the top
  assert.equal(await m.toggle(), true);
  assert.equal(m.playing, true);
  assert.equal(m.mode, "synth");
  assert.notEqual(m.session, session);
  assert.equal(m.session.loop, 0);
  assert.ok(near(m.session.loopStart, ctx.currentTime + 0.16));
  assert.ok(m.timer !== null);
  m.dispose();
});

test("playBuiltin()/stopSynth(): re-entrant calls never leak a second timer or session", async () => {
  const m = make();
  assert.equal(await m.playBuiltin(), true);
  const s = m.session;
  const timer = m.timer;
  assert.equal(await m.playBuiltin(), true, "second call returns without restarting");
  assert.equal(m.session, s);
  assert.equal(m.timer, timer);
  assert.equal(m.playing, true);
  m.stopSynth();
  m.stopSynth();
  assert.equal(m.playing, false);
  assert.equal(m.timer, null);
  assert.equal(m.session, null);
  await sleep(DISPOSE_MS + 60);
  assert.equal(s.nodes.size, 0);
  assert.equal(await m.playBuiltin(), true);
  assert.notEqual(m.session, s);
  assert.ok(m.timer !== null);
  m.dispose();
  await sleep(30);
  assert.equal(m.timer, null);
  assert.equal(m.session, null);
  assert.equal(m.playing, false);
  m.dispose(); // twice is safe
});

test("scheduler: plays all scored events exactly once per loop, then wraps on time", async () => {
  const m = make();
  const seen = {};
  let firstLoopEvents = 0;
  let wrappedEvents = 0;
  const base = Music.prototype._playEvent;
  m._playEvent = function (session, ev, t) {
    if (t < session.loopStart + LOOP_SECONDS - 1e-6) {
      seen[ev.voice] = (seen[ev.voice] || 0) + 1;
      firstLoopEvents += 1;
    } else {
      wrappedEvents += 1;
    }
    return base.call(this, session, ev, t);
  };
  await m.toggle();
  const ctx = m.ctx;
  const s = m.session;
  const startIdx = s.idx;
  assert.ok(startIdx > 0, "toggle() ticked once before we took over");

  // Simulate ~50.8 s of wall clock in 50 ms steps. JS timers cannot interleave with this loop.
  const end = s.loopStart + LOOP_SECONDS + 0.35;
  for (let t = ctx.currentTime + 0.05; t <= end; t += 0.05) {
    ctx.currentTime = t;
    m._tick(s);
  }
  const expected = Object.fromEntries(VOICES.map((v) => [v, 0]));
  for (const ev of SCORE_EVENTS) expected[ev.voice] += 1;
  assert.deepEqual(seen, expected, "each scored event played once in loop 0");
  assert.equal(firstLoopEvents, SCORE_EVENTS.length);
  assert.ok(wrappedEvents > 0, "events from the next loop were scheduled before the loop boundary");
  assert.ok(s.loop >= 1, "loop counter advanced");
  assert.equal(s.idx >= 0 && s.idx < SCORE_EVENTS.length, true);
  // nothing is ever scheduled further ahead than the look-ahead window
  for (const src of ctx.started) {
    const t = src.startCalls[0][0];
    assert.ok(Number.isFinite(t));
    assert.ok(t <= ctx.currentTime + LOOKAHEAD + 0.01, `start ${t} ≤ ${ctx.currentTime + LOOKAHEAD + 0.01}`);
  }
  // the five timbres were really built: sine tines, glass partials, sawtooth pad, triangle bass, noise
  const kinds = new Set(ctx.nodes.map((n) => n.kind));
  for (const k of ["oscillator", "gain", "biquad", "bufferSource", "panner"]) assert.ok(kinds.has(k), `uses ${k} nodes`);
  const types = new Set(ctx.nodes.filter((n) => n.kind === "oscillator").map((o) => o.type));
  for (const t of ["sine", "sawtooth", "triangle"]) assert.ok(types.has(t), `uses ${t} oscillators`);
  // every source has a finite stop time scheduled (no runaway oscillators)
  for (const src of ctx.started) {
    const stopT = src.stopCalls[0];
    assert.ok(Number.isFinite(stopT) && stopT > src.startCalls[0][0], `${src.kind} stops after it starts`);
  }
  m.dispose();
});

test("scheduler: a throttled background tab skips whole loops instead of bursting stale notes", async () => {
  const m = make();
  await m.toggle();
  const ctx = m.ctx;
  const s = m.session;
  const before = ctx.started.length;
  // jump 3 loops + 5 s into the future without ticking (like a suspended tab)
  const jumped = s.loopStart + LOOP_SECONDS * 3 + 5;
  ctx.currentTime = jumped;
  // keep ticking for 1.5 s of (advanced) clock: only fresh notes should appear, never the missed ones
  for (let i = 0; i < 30; i++) {
    m._tick(s);
    ctx.currentTime += 0.05;
  }
  const fresh = ctx.started.slice(before);
  assert.ok(fresh.length > 0, "music picks up again");
  assert.ok(fresh.length <= 80, `only fresh notes inside the window are scheduled, got ${fresh.length} sources`);
  for (const src of fresh) {
    const t = src.startCalls[0][0];
    assert.ok(t >= jumped - 0.06, `no stale note from the missed loops: ${t} vs ${jumped}`);
    assert.ok(t <= jumped + 1.5 + LOOKAHEAD + 0.01, `start ${t} is inside the catch-up window`);
  }
  assert.ok(s.loop >= 3, "loop counter jumped ahead");
  assert.ok(s.loop <= 5, "the loop counter did not advance beyond the current time");
  m.dispose();
});

test("level(): 0 when paused, weighted lower-bin mapping when playing, 0 after dispose", async () => {
  const m = make();
  assert.equal(m.level(), 0);
  await m.toggle();
  const an = m.analyser;
  an.fillValue = 100;
  assert.ok(near(m.level(), 0.5, 1e-12));
  an.fillValue = 255;
  assert.equal(m.level(), 1);
  an.fillValue = 0;
  assert.equal(m.level(), 0);
  assert.equal(await m.toggle(), false);
  an.fillValue = 255;
  assert.equal(m.level(), 0, "paused → silent level even with stale FFT bins");
  m.dispose();
  assert.equal(m.level(), 0);
});

// ------------------------------------------------------------------ volume / mood
test("setVolume(): clamps to 0..1, stored before ensure(), ramps master gain afterwards", () => {
  const m = make();
  assert.equal(m.setVolume(0.35), 0.35);
  assert.equal(m.volume, 0.35);
  assert.equal(m.ensure(), true);
  assert.ok(near(m.master.gain.value, MASTER_GAIN * 0.35), "pre-ensure volume is applied on creation");
  const last = () => m.master.gain.calls.at(-1);
  assert.equal(m.setVolume(2), 1);
  assert.equal(last()[0], "target");
  assert.ok(near(last()[1], MASTER_GAIN));
  assert.equal(last()[3], 0.03);
  assert.equal(m.setVolume(-5), 0);
  assert.ok(near(last()[1], 0));
  assert.equal(m.setVolume("not-a-number"), 0);
  assert.equal(m.setVolume(undefined), 0);
  assert.equal(m.setVolume(null), 0);
  assert.equal(m.setVolume(""), 0);
  assert.equal(m.setVolume("0.5"), 0.5);
  assert.ok(near(last()[1], MASTER_GAIN * 0.5));
  const callsBefore = m.master.gain.calls.length;
  assert.equal(m.setVolume(0.5), 0.5);
  assert.equal(m.master.gain.calls.length, callsBefore, "repeating the same volume adds no automation events");
  m.dispose();
});

test("setMood(): aliases, numeric winter→galaxy blend, smooth live cross-fade without restart", async () => {
  const m = make();
  assert.equal(m.mood, "winter");
  assert.deepEqual(m.moodMix, { ...MOODS.winter });
  assert.equal(m.setMood("Frost"), "galaxy");
  assert.deepEqual(m.moodMix, { ...MOODS.galaxy });
  assert.equal(m.setMood("definitely-not-a-mood"), "galaxy", "unknown names are ignored");
  assert.equal(m.setMood("tree"), "winter");
  assert.deepEqual(m.moodMix, { ...MOODS.winter });
  assert.equal(m.setMood(0), "winter");
  assert.deepEqual(m.moodMix, { ...MOODS.winter });
  assert.equal(m.setMood(1), "galaxy");
  assert.deepEqual(m.moodMix, { ...MOODS.galaxy });
  assert.equal(m.setMood(0.5), "blend");
  for (const v of VOICES) assert.ok(near(m.moodMix[v], (MOODS.winter[v] + MOODS.galaxy[v]) / 2));
  assert.equal(m.setMood(99), "galaxy");
  assert.equal(m.setMood(-2), "winter");
  assert.deepEqual(m.moodMix, { ...MOODS.winter });
  assert.equal(m.setMood({}), "winter");

  await m.toggle();
  const s = m.session;
  const ctx = m.ctx;
  const previous = { ...m.moodMix };
  assert.equal(m.setMood("festive"), "festive");
  assert.equal(m.session, s, "changing mood must not restart playback");
  assert.equal(m.timer !== null, true);
  let changed = 0;
  for (const v of VOICES) {
    const target = s.voices[v].gain.calls.at(-1);
    assert.equal(target[0], "target", "voice bus uses a smooth setTargetAtTime ramp");
    assert.ok(near(target[1], VOICE_TRIM[v] * MOODS.festive[v]));
    assert.ok(near(target[2], ctx.currentTime));
    assert.equal(target[3], 0.5);
    if (MOODS.festive[v] !== previous[v]) changed += 1;
  }
  assert.ok(changed >= 3, "at least three voice buses actually move");
  // the scene calls setMood() every frame: repeating the current mood must be a no-op
  const automation = () => VOICES.reduce((n, v) => n + s.voices[v].gain.calls.length, 0);
  const callsBefore = automation();
  assert.equal(m.setMood("festive"), "festive");
  assert.equal(m.setMood("FESTIVE"), "festive");
  assert.equal(automation(), callsBefore, "unchanged mood does not touch the AudioParams again");
  // numeric blend live: e.g. the scene's galaxy mix 0..1
  m.setMood(0.25);
  for (const v of VOICES) {
    const target = s.voices[v].gain.calls.at(-1);
    assert.ok(near(target[1], VOICE_TRIM[v] * (MOODS.winter[v] + (MOODS.galaxy[v] - MOODS.winter[v]) * 0.25)));
  }
  const numericCalls = automation();
  assert.equal(m.setMood(0.25), "blend");
  assert.equal(automation(), numericCalls, "repeating the same numeric blend is also a no-op");
  m.dispose();
});

// ------------------------------------------------------------------ user file handling
test("playFile(): one media element source, pause/resume by toggle, revoke old URLs, release on built-in", async () => {
  const m = make();
  // switching away from a running synth ends & disposes that session
  await m.playBuiltin();
  const synth = m.session;
  const synthNodes = new Set(synth.nodes);
  assert.equal(await m.playFile({ name: "First Song.MP3" }), true);
  assert.equal(synth.ended, true);
  assert.equal(m.session, null);
  assert.equal(m.timer, null, "no synth timer while a file is playing");
  await sleep(DISPOSE_MS + 50);
  assert.equal(synth.nodes.size, 0);
  for (const n of synthNodes) assert.ok(n.disconnectCalls >= 1);

  const ctx = m.ctx;
  const el = m.audioEl;
  assert.ok(el && el.loop === true);
  assert.equal(m.mode, "file");
  assert.equal(m.trackName, "First Song");
  assert.equal(m.playing, true);
  const url1 = m.objectUrl;
  assert.ok(url1 && env.blobUrls.has(url1));
  assert.equal(el.src, url1);
  assert.equal(el.paused, false);
  assert.equal(ctx.mediaSourceCalls, 1, "MediaElementSource created once");
  assert.ok(reaches(m.fileSource, m.master), "user file goes through the same master bus");
  assert.ok(reaches(m.fileSource, m.recordDest) || reaches(m.master, m.recordDest));

  // toggle pauses the file but keeps it loaded so toggle can resume it
  assert.equal(await m.toggle(), false);
  assert.equal(m.playing, false);
  assert.equal(el.paused, true);
  assert.equal(m.mode, "file");
  assert.equal(m.objectUrl, url1, "paused file keeps its blob URL");
  assert.equal(env.revoked.has(url1), false);
  assert.equal(await m.toggle(), true);
  assert.equal(m.playing, true);
  assert.equal(el.paused, false);
  assert.equal(el.playCalls, 2);
  assert.equal(m.mode, "file");

  // switching files revokes the previous URL, reuses the single media source
  assert.equal(await m.playFile({ name: "Second.wav" }), true);
  const url2 = m.objectUrl;
  assert.notEqual(url2, url1);
  assert.ok(env.revoked.has(url1), "previous blob URL revoked");
  assert.equal(env.revoked.has(url2), false);
  assert.equal(el.src, url2);
  assert.equal(m.trackName, "Second");
  assert.equal(m.mode, "file");
  assert.equal(ctx.mediaSourceCalls, 1);

  // switching back to the built-in track releases the file completely
  assert.equal(await m.playBuiltin(), true);
  assert.equal(m.mode, "synth");
  assert.equal(m.playing, true);
  assert.equal(m.trackName, "");
  assert.equal(m.objectUrl, null);
  assert.ok(env.revoked.has(url2), "last blob URL revoked on switch");
  assert.equal(el.src, "");
  assert.equal(el.paused, true);
  assert.ok(el.removedSrc);
  assert.ok(m.session && m.timer);
  m.dispose();
});

test("playFile(): a rejected play() is reported as false; releaseFile() and dispose() leave nothing behind", async () => {
  const m = make();
  env.failNextPlay = true;
  assert.equal(await m.playFile({ name: "Broken.ogg" }), false, "failure returns false instead of throwing");
  assert.equal(m.playing, false);
  assert.equal(m.mode, "file");
  const url = m.objectUrl;
  assert.ok(url && env.blobUrls.has(url));
  // retry via toggle resumes the loaded file
  assert.equal(await m.toggle(), true);
  assert.equal(m.playing, true);
  // explicit release
  m.releaseFile();
  assert.equal(m.objectUrl, null);
  assert.ok(env.revoked.has(url));
  assert.equal(m.audioEl.src, "");
  assert.equal(m.mode, null);
  assert.equal(m.trackName, "");
  assert.equal(m.playing, false, "releasing the loaded file also stops reporting playback");
  assert.equal(m.timer, null);

  // play again, then dispose: closes the context, revokes the URL, forgets the element
  assert.equal(await m.playFile({ name: "Again.mp3" }), true);
  const url3 = m.objectUrl;
  const ctx = m.ctx;
  m.dispose();
  assert.ok(env.revoked.has(url3));
  assert.equal(ctx.state, "closed");
  assert.equal(ctx.closeCalls, 1);
  assert.equal(m.ctx, null);
  assert.equal(m.playing, false);
  assert.equal(m.mode, null);
  assert.equal(m.recordDest, null);
  assert.equal(m.master, null);
  assert.equal(m.audioEl, null);
  assert.equal(m.fileSource, null);
  m.dispose(); // safe twice

  // the same instance can start over on a brand-new context
  assert.equal(await m.toggle(), true);
  assert.equal(env.contexts.length, 2);
  assert.notEqual(m.ctx, ctx);
  assert.equal(m.ctx.state, "running");
  assert.equal(m.playing, true);
  const freshCtx = m.ctx;
  m.dispose();
  const nodesAtDispose = freshCtx.nodes.length;
  await sleep(120);
  assert.equal(freshCtx.nodes.length, nodesAtDispose, "no timer or node factory keeps running after dispose()");
});

// ------------------------------------------------------------------ SFX
test("playSfx(): all 14 kinds synthesise independently of the music transport; unknown → chime; chime() alias", () => {
  for (const kind of SFX_KINDS) {
    const m = make();
    assert.equal(m.ctx, null, "no eager context");
    assert.equal(m.playSfx(kind), true, `${kind} should schedule`);
    assert.equal(m.playing, false, "SFX never starts the music transport");
    assert.equal(m.mode, null);
    assert.equal(m.timer, null);
    assert.equal(m.session, null, "SFX is independent from the music session");
    const ctx = m.ctx;
    assert.ok(ctx && ctx.state === "running", "SFX resumes the context from the gesture");
    assert.ok(ctx.started.length >= 1, `${kind} created sources`);
    assert.ok(m._sfxNodes.size > 0);
    assert.ok(ctx.started.some((src) => reaches(src, m.sfxBus)), `${kind} reaches the SFX bus`);
    assert.ok(reaches(m.sfxBus, m.master), "SFX shares the master bus (so level() and recordDest see it)");
    // every SFX source gets a finite stop time
    for (const src of ctx.started) {
      assert.ok(Number.isFinite(src.stopCalls[0]) && src.stopCalls[0] > src.startCalls[0][0]);
    }
    m.dispose();
    assert.equal(m._sfxNodes.size, 0, "dispose clears SFX nodes");
  }
  // unknown kind → soft chime fallback, no throw
  {
    const m = make();
    assert.equal(m.playSfx("definitely-not-a-kind"), true);
    assert.equal(m._sfxVoices.size, 1);
    assert.ok(m._sfxNodes.size > 0);
    m.dispose();
  }
  // chime(kind) is the same catalogue as playSfx(kind)
  {
    const m = make();
    assert.equal(m.chime("wish"), true);
    assert.equal(m.chime(), true);
    m.dispose();
  }
});

test("playSfx(): per-kind throttle, voice cap and gain/pan options", () => {
  const m = make();
  assert.equal(m.playSfx("photo"), true);
  const made = m.ctx.nodes.length;
  assert.equal(m.playSfx("photo"), false, "immediate duplicate is throttled");
  assert.equal(m.ctx.nodes.length, made, "a throttled call creates no nodes");
  // the first SFX was scheduled on the gesture and resumed the context
  assert.equal(m.ctx.state, "running");
  m.ctx.currentTime += 0.5;
  assert.equal(m.playSfx("photo"), true, "allowed again after the gap");
  assert.equal(m.playSfx("open"), true, "other kinds are independent");
  assert.equal(m.playSfx("shutter"), true);
  assert.equal(m._sfxVoices.size, 4, "two photo groups (before/after the gap) + open + shutter");
  m.dispose();

  // voice cap: the mock never fires onended, so groups accumulate until the cap
  const capped = make();
  let accepted = 0;
  for (let i = 0; i < MAX_SFX_VOICES + 6; i++) {
    if (capped.ctx) capped.ctx.currentTime += 1;
    if (capped.playSfx(SFX_KINDS[i % SFX_KINDS.length])) accepted += 1;
  }
  assert.equal(accepted, MAX_SFX_VOICES);
  assert.equal(capped._sfxVoices.size, MAX_SFX_VOICES);
  assert.equal(capped.playSfx("chime"), false);
  capped.dispose();
  assert.equal(capped._sfxVoices.size, 0);

  // options: pan is clamped to ±1; gain is honoured; silent gain=0 still schedules
  const opt = make();
  assert.equal(opt.playSfx("star", { gain: 2, pan: -5 }), true);
  const panners = opt.ctx.nodes.filter((n) => n.kind === "panner");
  assert.ok(panners.length >= 1);
  // the option is added to each partial's own pan and then clamped into [-1, 1]
  for (const p of panners) assert.ok(p.pan.value >= -1 && p.pan.value <= 1, `pan ${p.pan.value} clamped`);
  assert.ok(panners.some((p) => p.pan.value === -1), "option pan -5 was clamped to -1");
  opt.ctx.currentTime += 1;
  assert.equal(opt.playSfx("chime", { gain: 0, pan: "x" }), true);
  opt.dispose();
});

test("playSfx() during music playback leaves the music session untouched", async () => {
  const m = make();
  await m.toggle();
  const s = m.session;
  const nodesBefore = s.nodes.size;
  assert.equal(m.playSfx("wish"), true);
  assert.equal(m.session, s, "SFX does not restart or replace the session");
  assert.equal(m.playing, true);
  // SFX nodes live in their own set, separate from session nodes
  assert.equal(m._sfxNodes.size > 0, true);
  for (const n of m._sfxNodes) assert.equal(s.nodes.has(n), false);
  assert.ok(s.nodes.size >= nodesBefore);
  m.stopSynth();
  await sleep(DISPOSE_MS + 40);
  assert.equal(s.nodes.size, 0, "stopping the synth does not need to touch SFX groups");
  assert.ok(m._sfxNodes.size > 0, "one-shot SFX keeps its own lifetime");
  m.dispose();
  assert.equal(m._sfxNodes.size, 0);
});
