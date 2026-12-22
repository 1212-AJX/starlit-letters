// Run with: node --test tests/gesture-core.test.mjs
//
// Synthetic 60 Hz trajectories for js/gesture-core.js and js/hands.js. The hand poses below are
// deliberately simple but anatomically proportioned (palm width = |index MCP - pinky MCP|), so the
// same feature thresholds the browser uses are exercised end to end: landmarks -> describe ->
// GestureGate -> stable hand objects emitted by HandTracker.processFrame().

import test from "node:test";
import assert from "node:assert/strict";

import {
  OneEuroFilter,
  smoothingAlpha,
  describeHandLandmarks,
  classifyHandShape,
  GestureGate,
  DEFAULT_THRESHOLDS,
  DEFAULT_GATE_CONFIG,
  GESTURE,
} from "../js/gesture-core.js";
import { HandTracker } from "../js/hands.js";

const DT = 1000 / 60;

// ---------------------------------------------------------------------------------------------
// helpers: deterministic noise, synthetic 21-point hands, app-compatible fake DOM
// ---------------------------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stdev(values) {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
}

// Poses in palm-width units: x to the right, y up, origin at the wrist (landmark 0).
// Every pose keeps the same wrist / MCP palm; only finger joints and the thumb move.
const POSES = {
  open: [
    [0, 0], [-0.34, 0.34], [-0.62, 0.58], [-0.86, 0.92], [-1.02, 1.30],
    [-0.50, 1.05], [-0.58, 1.45], [-0.65, 1.70], [-0.72, 1.95],
    [-0.16, 1.12], [-0.19, 1.54], [-0.21, 1.82], [-0.23, 2.10],
    [0.18, 1.08], [0.24, 1.48], [0.27, 1.75], [0.31, 2.00],
    [0.50, 0.96], [0.60, 1.28], [0.66, 1.48], [0.72, 1.68],
  ],
  fist: [
    [0, 0], [-0.34, 0.34], [-0.58, 0.55], [-0.48, 0.82], [-0.26, 0.98],
    [-0.50, 1.05], [-0.52, 1.30], [-0.48, 1.20], [-0.40, 1.05],
    [-0.16, 1.12], [-0.17, 1.38], [-0.12, 1.28], [-0.05, 1.12],
    [0.18, 1.08], [0.20, 1.32], [0.26, 1.23], [0.32, 1.10],
    [0.50, 0.96], [0.54, 1.18], [0.58, 1.10], [0.62, 0.99],
  ],
  pinch: [
    [0, 0], [-0.34, 0.34], [-0.62, 0.60], [-0.80, 0.96], [-0.82, 1.48],
    [-0.50, 1.05], [-0.66, 1.40], [-0.76, 1.45], [-0.82, 1.48],
    [-0.16, 1.12], [-0.19, 1.54], [-0.21, 1.82], [-0.23, 2.10],
    [0.18, 1.08], [0.24, 1.48], [0.27, 1.75], [0.31, 2.00],
    [0.50, 0.96], [0.60, 1.28], [0.66, 1.48], [0.72, 1.68],
  ],
};

function blendPose(a, b, amount = 0.5) {
  return POSES[a].map(([x, y], i) => [x + (POSES[b][i][0] - x) * amount, y + (POSES[b][i][1] - y) * amount]);
}

/**
 * `jitter` is in palm-width units per landmark (per-landmark independent noise);
 * `wobble` is shared hand translation in normalized image units (the thing One Euro must smooth).
 */
function makeLandmarks(pose, options = {}) {
  const points = typeof pose === "string" ? POSES[pose] : pose;
  const { rnd = Math.random, jitter = 0, wobble = 0, center = [0.5, 0.72], scale = 0.16 } = options;
  const dx = wobble ? (rnd() * 2 - 1) * wobble : 0;
  const dy = wobble ? (rnd() * 2 - 1) * wobble : 0;
  return points.map(([x, y]) => ({
    x: center[0] + dx + (x + (jitter ? (rnd() * 2 - 1) * jitter : 0)) * scale,
    y: center[1] + dy - (y + (jitter ? (rnd() * 2 - 1) * jitter : 0)) * scale,
    z: 0,
  }));
}

// Hand-written feature fixtures for exact state-machine timing. Shape values match the synthetic
// poses above (see the description test for the measured values).
const SHAPES = {
  open: { openness: 2.0, pinch: 0.7 },
  fist: { openness: 1.15, pinch: 0.6 },
  pinch: { openness: 1.9, pinch: 0.04 },
  ambiguous: { openness: 1.6, pinch: 0.6 },
};

function feat(kind, extra = {}) {
  return { x: 0.5, y: 0.5, pinchX: 0.5, pinchY: 0.5, palmWidth: 0.16, ...SHAPES[kind], ...extra };
}

function createOverlay() {
  const calls = { clear: [], strokes: 0, fills: 0, arcs: 0, paths: 0 };
  const ctx = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 0,
    clearRect(...args) {
      calls.clear.push(args);
    },
    beginPath() {
      calls.paths++;
    },
    moveTo() {},
    lineTo() {},
    stroke() {
      calls.strokes++;
    },
    arc() {
      calls.arcs++;
    },
    fill() {
      calls.fills++;
    },
  };
  return { width: 640, height: 480, getContext: () => ctx, ctx, calls };
}

function createTracker(gateOptions) {
  const overlay = createOverlay();
  const video = {
    srcObject: null,
    pauseCalls: 0,
    pause() {
      this.pauseCalls++;
    },
  };
  const delivered = [];
  const tracker = new HandTracker(video, overlay, (hands) => delivered.push(hands), gateOptions);
  return { tracker, overlay, video, delivered };
}

// ---------------------------------------------------------------------------------------------
// One Euro filter
// ---------------------------------------------------------------------------------------------

test("OneEuroFilter: first sample, zero/backwards dt, velocity and reset", () => {
  const f = new OneEuroFilter({ minCutoff: 1.2, beta: 2, dCutoff: 1.2 });
  assert.equal(f.initialized, false);
  assert.ok(Number.isNaN(f.value));
  assert.equal(f.filter(0.4, 0), 0.4);
  assert.equal(f.initialized, true);
  assert.equal(f.value, 0.4);
  assert.equal(f.velocity, 0);

  assert.equal(f.filter(0.9, 0), 0.4, "same timestamp keeps the previous estimate");
  assert.equal(f.velocity, 0, "zero dt must not create a derivative spike");
  const moving = f.filter(0.7, 0.05);
  assert.ok(moving > 0.4 && moving < 0.7);
  assert.ok(f.velocity > 0);

  const held = f.value;
  f.filter(0.1, 0.02); // timestamp stepped backwards
  assert.equal(f.value, held);
  f.reset();
  assert.equal(f.initialized, false);
  assert.equal(f.filter(0.25, 100), 0.25, "first sample after reset is not dragged by old state");

  assert.throws(() => new OneEuroFilter({ minCutoff: 0 }), RangeError);
  assert.throws(() => new OneEuroFilter({ beta: -1 }), RangeError);
  assert.throws(() => new OneEuroFilter({ dCutoff: 0 }), RangeError);
  assert.equal(smoothingAlpha(1, 0), 1);
  assert.equal(smoothingAlpha(0, 0.016), 1);
  assert.ok(Math.abs(smoothingAlpha(1, 1) - (2 * Math.PI) / (2 * Math.PI + 1)) < 1e-12);
});

test("OneEuroFilter: non-finite samples never poison the state", () => {
  const f = new OneEuroFilter();
  assert.ok(Number.isNaN(f.filter(Number.NaN, 0)));
  assert.ok(Number.isNaN(f.filter(Number.POSITIVE_INFINITY, 0)));
  assert.equal(f.filter(0.3, 0.1), 0.3);
  assert.equal(f.filter(Number.NaN, 0.2), 0.3);
  assert.equal(f.filter(Number.POSITIVE_INFINITY, 0.3), 0.3);
  const out = f.filter(0.6, 0.4);
  assert.ok(Number.isFinite(out) && out > 0.3 && out < 0.6);
});

test("OneEuroFilter: attenuates alternating jitter at rest, then catches a real step quickly", () => {
  const rnd = mulberry32(7);
  const filter = new OneEuroFilter({ minCutoff: 1.2, beta: 2.0, dCutoff: 1.2 });
  const raw = [];
  const smooth = [];
  for (let i = 0; i < 360; i++) {
    const value = 0.5 + (i % 2 ? 1 : -1) * 0.006 + (rnd() - 0.5) * 0.002;
    raw.push(value);
    smooth.push(filter.filter(value, i / 60));
  }
  const ratio = stdev(smooth.slice(120)) / stdev(raw.slice(120));
  assert.ok(ratio < 0.35, `expected < 35% of input jitter, got ${(ratio * 100).toFixed(1)}%`);

  const step = new OneEuroFilter({ minCutoff: 1.2, beta: 2.0, dCutoff: 1.2 });
  step.filter(0.25, 0);
  let after100ms = 0;
  for (let i = 1; i <= 6; i++) after100ms = step.filter(0.75, i / 60);
  assert.ok(after100ms > 0.70, `100 ms after a 0.5 step the filter should cover >90%, got ${after100ms}`);
  assert.ok(after100ms < 0.750001, "it must not overshoot");
  for (let i = 7; i <= 30; i++) after100ms = step.filter(0.75, i / 60);
  assert.ok(Math.abs(after100ms - 0.75) < 1e-4);
});

// ---------------------------------------------------------------------------------------------
// describeHandLandmarks / classifyHandShape
// ---------------------------------------------------------------------------------------------

test("describeHandLandmarks: palm-width-normalised features, mirrored view coordinates and raw labels", () => {
  const openLm = makeLandmarks("open");
  const open = describeHandLandmarks(openLm);
  const palmW = Math.hypot(openLm[5].x - openLm[17].x, openLm[5].y - openLm[17].y);
  const expectedOpenness =
    [8, 12, 16, 20].reduce(
      (sum, i) => sum + Math.hypot(openLm[i].x - openLm[0].x, openLm[i].y - openLm[0].y),
      0,
    ) /
    (4 * palmW);
  const palmIds = [0, 5, 9, 13, 17];
  const palmX = palmIds.reduce((sum, i) => sum + openLm[i].x, 0) / 5;
  const palmY = palmIds.reduce((sum, i) => sum + openLm[i].y, 0) / 5;

  assert.equal(open.gesture, "open");
  assert.ok(Math.abs(open.palmWidth - palmW) < 1e-12);
  assert.ok(Math.abs(open.openness - expectedOpenness) < 1e-12);
  assert.ok(Math.abs(open.openness - 2.0) < 0.05, `open pose should have openness ~2.0, got ${open.openness}`);
  assert.ok(
    Math.abs(open.pinch - Math.hypot(openLm[4].x - openLm[8].x, openLm[4].y - openLm[8].y) / palmW) < 1e-12,
  );
  assert.ok(Math.abs(open.x - (1 - palmX)) < 1e-12, "x is mirrored like the old hands.js");
  assert.ok(Math.abs(open.y - palmY) < 1e-12);
  assert.ok(Math.abs(open.pinchX - (1 - (openLm[4].x + openLm[8].x) / 2)) < 1e-12);
  assert.ok(Math.abs(open.pinchY - (openLm[4].y + openLm[8].y) / 2) < 1e-12);

  const raw = describeHandLandmarks(openLm, { mirror: false });
  assert.ok(Math.abs(raw.x - palmX) < 1e-12);
  assert.ok(Math.abs(raw.pinchX - (openLm[4].x + openLm[8].x) / 2) < 1e-12);
  assert.equal(raw.gesture, "open");

  // Moving / rescaling the same hand must not change the shape ratios.
  const moved = describeHandLandmarks(makeLandmarks("open", { center: [0.32, 0.6], scale: 0.1 }));
  assert.ok(Math.abs(moved.openness - open.openness) < 1e-9);
  assert.ok(Math.abs(moved.pinch - open.pinch) < 1e-9);

  const fist = describeHandLandmarks(makeLandmarks("fist"));
  const pinch = describeHandLandmarks(makeLandmarks("pinch"));
  assert.equal(fist.gesture, "fist");
  assert.ok(fist.openness < 1.25, `fist openness ${fist.openness}`);
  assert.ok(
    fist.pinch < DEFAULT_THRESHOLDS.pinchEnter,
    "thumb/index can touch inside a closed fist without it becoming a pinch",
  );
  assert.equal(pinch.gesture, "pinch");
  assert.ok(pinch.pinch < 0.01);
  assert.ok(pinch.openness > 1.8);

  assert.equal(describeHandLandmarks(makeLandmarks(blendPose("open", "fist", 0.5))).gesture, "none");
});

test("describeHandLandmarks: rejects missing, non-finite and degenerate landmarks", () => {
  assert.equal(describeHandLandmarks(null), null);
  assert.equal(describeHandLandmarks([]), null);
  assert.equal(describeHandLandmarks(makeLandmarks("open").slice(0, 20)), null);
  const badXY = makeLandmarks("open");
  badXY[12] = { ...badXY[12], x: Number.NaN };
  assert.equal(describeHandLandmarks(badXY), null);
  const badY = makeLandmarks("open");
  badY[4] = { ...badY[4], y: Number.POSITIVE_INFINITY };
  assert.equal(describeHandLandmarks(badY), null);
  const badZ = makeLandmarks("open");
  badZ[4] = { x: badZ[4].x, y: badZ[4].y, z: Number.NaN };
  assert.notEqual(describeHandLandmarks(badZ), null, "z is ignored; only x/y are required");
  assert.equal(
    describeHandLandmarks(Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }))),
    null,
    "a collapsed hand has no usable palm width",
  );
  const collapsed = makeLandmarks("open");
  collapsed[17] = { ...collapsed[5] };
  const fallback = describeHandLandmarks(collapsed);
  assert.notEqual(fallback, null, "palm width 5-17 falls back to wrist-9 when those two points collapse");
  assert.ok(fallback.palmWidth > 0);
});

test("classifyHandShape: enter/exit bands give per-gesture hysteresis", () => {
  const t = DEFAULT_THRESHOLDS;
  const f = (openness, pinch) => ({ openness, pinch });

  const openMid = (t.openEnter + t.openExit) / 2;
  assert.equal(classifyHandShape(f(openMid, 0.7), "none"), "none");
  assert.equal(classifyHandShape(f(openMid, 0.7), "open"), "open");
  assert.equal(classifyHandShape(f(t.openEnter + 0.01, 0.7), "none"), "open");

  const fistMid = (t.fistEnter + t.fistExit) / 2;
  assert.equal(classifyHandShape(f(fistMid, 0.7), "none"), "none");
  assert.equal(classifyHandShape(f(fistMid, 0.7), "fist"), "fist");
  assert.equal(classifyHandShape(f(t.fistEnter - 0.01, 0.7), "none"), "fist");

  const widePinch = (t.pinchEnter + t.pinchExit) / 2;
  assert.equal(classifyHandShape(f(1.9, widePinch), "none"), "open", "too wide to start a pinch");
  assert.equal(classifyHandShape(f(1.9, widePinch), "pinch"), "pinch", "wide enough to keep a pinch");

  assert.equal(classifyHandShape(f(1.15, 0.1), "none"), "fist", "closed fist with touching thumb/index");
  assert.equal(
    classifyHandShape(f((t.pinchMinOpennessEnter + t.pinchMinOpennessExit) / 2, 0.1), "pinch"),
    "pinch",
    "a slightly relaxing pinch stays pinch",
  );
  assert.equal(classifyHandShape(f(1.15, 0.1), "pinch"), "fist", "curling the whole hand leaves pinch");

  assert.equal(classifyHandShape(null), "none");
  assert.equal(classifyHandShape(f(Number.NaN, 0.2)), "none");
  assert.equal(classifyHandShape({ openness: 2.0, pinch: 0.7 }), "open");
  assert.equal(GESTURE.PINCH, "pinch");
});

// ---------------------------------------------------------------------------------------------
// GestureGate: no hand, latency, candidate hold, hysteresis, cooldown
// ---------------------------------------------------------------------------------------------

test("GestureGate: no hand never triggers, never drops and never becomes visible", () => {
  const gate = new GestureGate();
  let out;
  for (let i = 0; i < 240; i++) {
    out = gate.lost(i * DT);
    assert.equal(out.gesture, "none");
    assert.equal(out.visible, false);
    assert.equal(out.dropped, false);
    assert.equal(out.changed, false);
    assert.equal(out.state, i * DT < DEFAULT_GATE_CONFIG.exitHoldMs ? "idle" : "lost");
  }

  // A hand appearing after a long absence still has to win a full candidate hold.
  const appearedAt = 5000;
  out = gate.update(feat("fist"), appearedAt);
  assert.equal(out.gesture, "none");
  assert.equal(out.visible, true);
  assert.equal(out.state, "candidate");
  assert.equal(out.rawGesture, "fist");
  let commitAt = null;
  for (let i = 1; i < 40 && commitAt === null; i++) {
    const at = appearedAt + i * DT;
    out = gate.update(feat("fist"), at);
    if (out.changed) commitAt = at;
    else assert.equal(out.gesture, "none");
  }
  assert.ok(commitAt !== null);
  assert.ok(commitAt - appearedAt >= DEFAULT_GATE_CONFIG.enterHoldMs);
  assert.ok(commitAt - appearedAt <= DEFAULT_GATE_CONFIG.enterHoldMs + 2 * DT);
  assert.equal(out.gesture, "fist");
  assert.equal(out.since, commitAt);
});

test("GestureGate: real switches need the full candidate hold and commit without extra delay", () => {
  const cfg = DEFAULT_GATE_CONFIG;
  const gate = new GestureGate();
  let t = 0;
  let out;
  const changedAt = [];
  const feed = (kind, frames, extra = {}) => {
    for (let i = 0; i < frames; i++) {
      out = gate.update(feat(kind, extra), t);
      if (out.changed) changedAt.push({ t, gesture: out.gesture, dropped: out.dropped, since: out.since });
      t += DT;
    }
  };

  // acquire open
  feed("open", 30);
  assert.equal(changedAt.length, 1);
  const openAt = changedAt[0].t;
  assert.equal(changedAt[0].gesture, "open");
  assert.ok(openAt >= cfg.enterHoldMs && openAt <= cfg.enterHoldMs + DT);
  assert.equal(out.gesture, "open");
  assert.equal(out.state, "active");
  assert.equal(out.since, openAt);

  // open -> fist: report every frame so we can see exactly when it commits
  let switchStart = t;
  let switchAt = null;
  for (let i = 0; i < 40 && switchAt === null; i++) {
    out = gate.update(feat("fist"), t);
    if (out.changed) {
      switchAt = t;
      changedAt.push({ t, gesture: out.gesture, dropped: out.dropped, since: out.since });
    } else {
      assert.equal(out.gesture, "open", "the old gesture must stay committed while the candidate is pending");
    }
    t += DT;
  }
  assert.ok(switchAt !== null);
  const fistLatency = switchAt - switchStart;
  assert.ok(fistLatency >= cfg.enterHoldMs, `switch happened after ${fistLatency} ms, before the hold elapsed`);
  assert.ok(fistLatency <= cfg.enterHoldMs + 2 * DT, `switch latency ${fistLatency} ms should be ~hold + 1 frame`);
  assert.equal(out.gesture, "fist");
  assert.equal(out.dropped, false);
  assert.equal(out.since, switchAt);

  // stay on fist past the cooldown, then fist -> pinch
  feed("fist", 30);
  switchStart = t;
  switchAt = null;
  for (let i = 0; i < 40 && switchAt === null; i++) {
    out = gate.update(feat("pinch"), t);
    if (out.changed) {
      switchAt = t;
      changedAt.push({ t, gesture: out.gesture, dropped: out.dropped, since: out.since });
    } else {
      assert.equal(out.gesture, "fist");
    }
    t += DT;
  }
  assert.ok(switchAt !== null);
  const pinchLatency = switchAt - switchStart;
  assert.ok(pinchLatency >= cfg.pinchEnterHoldMs && pinchLatency <= cfg.pinchEnterHoldMs + 2 * DT);
  assert.equal(out.gesture, "pinch");
  assert.deepEqual(
    changedAt.map((c) => c.gesture),
    ["open", "fist", "pinch"],
  );
  assert.ok(changedAt.every((c) => c.dropped === false));
});

test("GestureGate: frame-by-frame label flips and sub-hold flashes never commit", () => {
  // Fresh gate fed alternating fist / open frames for 3 seconds: the candidate resets every frame.
  const gate = new GestureGate();
  let out;
  let t = 0;
  for (let i = 0; i < 180; i++) {
    out = gate.update(feat(i % 2 ? "open" : "fist"), t);
    t += DT;
    assert.equal(out.gesture, "none");
    assert.equal(out.changed, false);
    assert.notEqual(out.state, "active");
  }
  assert.equal(out.state, "candidate");

  // Acquire open cleanly on a fresh gate.
  const gate2 = new GestureGate();
  t = 1000;
  for (let i = 0; i < 30; i++) {
    out = gate2.update(feat("open"), t);
    t += DT;
  }
  assert.equal(out.gesture, "open");

  // 8 frames of fist = 133 ms < 160 ms hold: never commits, old gesture stays visible.
  for (let i = 0; i < 8; i++) {
    out = gate2.update(feat("fist"), t);
    t += DT;
    assert.equal(out.gesture, "open");
    assert.equal(out.changed, false);
  }
  for (let i = 0; i < 20; i++) {
    out = gate2.update(feat("open"), t);
    t += DT;
    assert.equal(out.gesture, "open");
    assert.equal(out.changed, false);
  }

  // A single pinch frame followed by open.
  out = gate2.update(feat("pinch"), t);
  t += DT;
  assert.equal(out.gesture, "open");
  assert.equal(out.rawGesture, "pinch");
  for (let i = 0; i < 15; i++) {
    out = gate2.update(feat("open"), t);
    t += DT;
    assert.equal(out.gesture, "open");
  }

  // A 5-frame pinch flash (83 ms) is still shorter than pinchEnterHoldMs (100 ms).
  for (let i = 0; i < 5; i++) {
    out = gate2.update(feat("pinch"), t);
    t += DT;
    assert.equal(out.gesture, "open");
    assert.equal(out.changed, false);
  }
  for (let i = 0; i < 10; i++) {
    out = gate2.update(feat("open"), t);
    t += DT;
    assert.equal(out.gesture, "open");
    assert.equal(out.changed, false);
  }
});

test("GestureGate: hysteresis bands absorb both threshold chatter and values between enter and exit", () => {
  const gate = new GestureGate();
  let t = 0;
  let out;
  for (let i = 0; i < 20; i++) {
    out = gate.update(feat("open"), t);
    t += DT;
  }
  assert.equal(out.gesture, "open");

  // 1.65 is below openExit, 1.80 is above it: the per-frame target alternates none/open.
  // Temporal hold resets candidate "none" every other frame, so the committed gesture never moves.
  const rawSeen = new Set();
  for (let i = 0; i < 180; i++) {
    out = gate.update(feat("open", { openness: i % 2 ? 1.65 : 1.8 }), t);
    t += DT;
    rawSeen.add(out.rawGesture);
    assert.equal(out.gesture, "open");
    assert.equal(out.changed, false);
    assert.equal(out.state, "active");
  }
  assert.deepEqual([...rawSeen].sort(), ["none", "open"]);

  // 1.79 sits between openEnter (1.86) and openExit (1.72). It must not start an open gesture,
  // but once open is committed, hysteresis alone keeps classifying it as open.
  const fresh = new GestureGate();
  let freshOut;
  for (let i = 0; i < 40; i++) freshOut = fresh.update(feat("open", { openness: 1.79 }), i * DT);
  assert.equal(freshOut.gesture, "none");
  assert.equal(freshOut.rawGesture, "none");
  assert.equal(freshOut.state, "idle", "1.79 is ambiguous before open is committed, not a pending candidate");

  for (let i = 0; i < 120; i++) {
    out = gate.update(feat("open", { openness: 1.79 }), t);
    t += DT;
    assert.equal(out.gesture, "open");
    assert.equal(out.rawGesture, "open");
    assert.equal(out.changed, false);
  }
});

test("GestureGate: cooldown gates commits after a switch, a drop to none and a re-acquisition", () => {
  const gate = new GestureGate({ enterHoldMs: 50, exitHoldMs: 40, cooldownMs: 300, lostResetMs: 200 });
  const timeline = [];
  let out;
  let lastChange = null;

  const feed = (kind, from, to) => {
    const changes = [];
    for (let s = from; s <= to; s += 10) {
      out = gate.update(feat(kind), s);
      timeline.push(out);
      if (out.changed) {
        changes.push([s, out.gesture]);
        lastChange = out;
      }
    }
    return changes;
  };

  // Acquire open at t=50 -> cooldown blocks every commit until t=350.
  assert.deepEqual(feed("open", 0, 50), [[50, "open"]]);
  // Fist candidate is fully held from t=110 on, yet must wait for the cooldown (t=350).
  assert.deepEqual(feed("fist", 60, 340), []);
  assert.equal(out.gesture, "open");
  assert.equal(out.state, "active");
  let changes = feed("fist", 350, 350);
  assert.deepEqual(changes, [[350, "fist"]]);
  assert.equal(out.state, "active");
  assert.deepEqual(feed("fist", 360, 500), []);

  // Open candidate held from t=560, cooldown ends at t=650.
  assert.deepEqual(feed("open", 510, 640), []);
  changes = feed("open", 650, 700);
  assert.deepEqual(changes, [[650, "open"]]);

  // Relax to an ambiguous pose: "none" candidate is held from t=750, cooldown ends at t=950.
  assert.deepEqual(feed("ambiguous", 710, 940), []);
  assert.equal(out.gesture, "open");
  changes = feed("ambiguous", 950, 980);
  assert.deepEqual(changes, [[950, "none"]]);
  assert.equal(lastChange.dropped, true);
  assert.equal(lastChange.changed, true);
  assert.equal(lastChange.state, "cooldown", "after a drop the gate reports cooldown until the gesture window opens");
  // Fist held from t=1040, but the drop cooldown only expires at t=1250.
  assert.deepEqual(feed("fist", 990, 1240), []);
  assert.equal(out.gesture, "none");
  changes = feed("fist", 1250, 1300);
  assert.deepEqual(changes, [[1250, "fist"]]);
  assert.equal(out.state, "active");

  // Only the expected commits happened over the whole 1.7 s timeline.
  assert.deepEqual(
    timeline.filter((o) => o.changed).map((o) => o.gesture),
    ["open", "fist", "open", "none", "fist"],
  );
});

// ---------------------------------------------------------------------------------------------
// GestureGate: pinch hold, occlusion / loss, coordinate smoothing
// ---------------------------------------------------------------------------------------------

test("GestureGate: a committed pinch holds through wide gap jitter, a brief release flash, then releases once", () => {
  const gate = new GestureGate();
  const rnd = mulberry32(99);
  let t = 0;
  let out;
  const commits = [];
  for (let i = 0; i < 30; i++) {
    out = gate.update(describeHandLandmarks(makeLandmarks("pinch", { rnd, jitter: 0.02 })), t);
    if (out.changed) commits.push({ t, gesture: out.gesture });
    t += DT;
  }
  assert.equal(out.gesture, "pinch");
  assert.deepEqual(commits, [{ t: commits[0].t, gesture: "pinch" }]);
  assert.ok(commits[0].t >= DEFAULT_GATE_CONFIG.pinchEnterHoldMs);
  assert.equal(out.state, "active");

  // 120 frames (2 s) where pinch distance alternates 0.34 / 0.40 and openness is 1.60.
  // Both values are above pinchEnter (0.32) and below pinchExit (0.42): only the exit band keeps
  // this a pinch. Without it every frame would classify as open/none and release the photo.
  // These are legacy hand-written features (no OK support metrics), so the generic rule applies.
  for (let i = 0; i < 120; i++) {
    out = gate.update(feat("pinch", { openness: i % 2 ? 1.60 : 1.56, pinch: i % 2 ? 0.4 : 0.34 }), t);
    t += DT;
    assert.equal(out.rawGesture, "pinch", "exit band should classify the wide gap as pinch while committed");
    assert.equal(out.gesture, "pinch");
    assert.equal(out.changed, false);
  }

  // A short, clearly-open flash (5 frames = 83 ms) must not release the pinch.
  for (let i = 0; i < 5; i++) {
    out = gate.update(feat("open"), t);
    t += DT;
    assert.equal(out.gesture, "pinch");
    assert.equal(out.changed, false);
  }
  for (let i = 0; i < 20; i++) {
    out = gate.update(feat("pinch"), t);
    t += DT;
    assert.equal(out.gesture, "pinch");
    assert.equal(out.changed, false);
  }

  // A real release: nail the held open pose and expect exactly one commit, after the full hold.
  const releaseAt = t;
  let releaseCommitAt = null;
  for (let i = 0; i < 40 && releaseCommitAt === null; i++) {
    out = gate.update(feat("open"), t);
    if (out.changed) releaseCommitAt = t;
    else assert.equal(out.gesture, "pinch", "pinch must stay committed until the release candidate wins");
    t += DT;
  }
  assert.ok(releaseCommitAt !== null);
  assert.ok(releaseCommitAt - releaseAt >= DEFAULT_GATE_CONFIG.pinchExitHoldMs);
  assert.ok(releaseCommitAt - releaseAt <= DEFAULT_GATE_CONFIG.pinchExitHoldMs + 2 * DT);
  assert.equal(out.gesture, "open");
  assert.equal(out.dropped, false);
  for (let i = 0; i < 30; i++) {
    out = gate.update(feat("open"), t);
    t += DT;
    assert.equal(out.gesture, "open");
    assert.equal(out.changed, false);
  }
});

test("GestureGate: dropouts are coasted, then a real loss drops, resets filters and requires re-acquisition", () => {
  const cfg = DEFAULT_GATE_CONFIG;
  const gate = new GestureGate();
  let t = 0;
  let out;
  let lastSeen = 0;
  for (let i = 0; i < 40; i++) {
    out = gate.update(feat("pinch", { x: 0.5, y: 0.5, pinchX: 0.46, pinchY: 0.46 }), t);
    lastSeen = t;
    t += DT;
  }
  assert.equal(out.gesture, "pinch");

  // Three missed frames (50 ms) < exitHoldMs: hand stays visible with its stable gesture and coords.
  for (let i = 0; i < 3; i++) {
    out = gate.lost(t);
    t += DT;
    assert.equal(out.gesture, "pinch");
    assert.equal(out.visible, true);
    assert.equal(out.dropped, false);
    assert.equal(out.changed, false);
    assert.equal(out.state, "active");
  }
  assert.ok(t - lastSeen < cfg.exitHoldMs);

  // Hand returns at a slightly moved position while still pinching: no fresh hold, same gesture.
  out = gate.update(feat("pinch", { x: 0.6, y: 0.5, pinchX: 0.58, pinchY: 0.46 }), t);
  assert.equal(out.gesture, "pinch");
  assert.equal(out.visible, true);
  assert.equal(out.changed, false);
  t += DT;
  for (let i = 0; i < 30; i++) {
    out = gate.update(feat("pinch", { x: 0.6, y: 0.5, pinchX: 0.58, pinchY: 0.46 }), t);
    t += DT;
  }
  assert.ok(out.x > 0.59, `cursor should catch the moved hand, got ${out.x}`);
  assert.ok(out.pinchX > 0.57, `pinch anchor should catch the moved hand, got ${out.pinchX}`);

  // Now the hand genuinely leaves. Track the exact drop frame over 20 frames (333 ms > lostResetMs).
  const lossStart = t;
  let dropAt = null;
  let dropState = null;
  for (let i = 0; i < 20; i++) {
    out = gate.lost(t);
    const gone = t - lossStart;
    if (out.dropped) {
      assert.equal(dropAt, null, "drop must happen exactly once");
      dropAt = gone;
      dropState = out.state;
      assert.equal(out.gesture, "none");
      assert.equal(out.changed, true);
      assert.equal(out.visible, false);
    } else if (dropAt === null) {
      assert.equal(out.gesture, "pinch");
      assert.equal(out.visible, true);
    } else {
      assert.equal(out.gesture, "none");
      assert.equal(out.visible, false);
      assert.equal(out.changed, false);
      assert.equal(out.state, "lost");
    }
    t += DT;
  }
  assert.ok(dropAt !== null);
  assert.ok(dropAt >= cfg.exitHoldMs && dropAt <= cfg.exitHoldMs + DT, `drop at ${dropAt} ms`);
  assert.equal(dropState, "lost");
  assert.equal(out.gesture, "none");
  assert.equal(out.visible, false);
  const dropTime = lossStart + dropAt;

  // Reappear far away after > lostResetMs. Filters were reset, so the first sample snaps to the new
  // position, but the old pinch must NOT leak back: fresh candidate, fresh hold and the drop's cooldown.
  const returnAt = t;
  const far = { x: 0.14, y: 0.42, pinchX: 0.12, pinchY: 0.44 };
  out = gate.update(feat("pinch", far), returnAt);
  assert.ok(Math.abs(out.x - far.x) < 1e-12, `stale filter state leaked: x=${out.x}, expected ${far.x}`);
  assert.ok(Math.abs(out.y - far.y) < 1e-12);
  assert.ok(Math.abs(out.pinchX - far.pinchX) < 1e-12);
  assert.equal(out.visible, true);
  assert.equal(out.gesture, "none", "reappearing must not instantly re-arm the old gesture");
  assert.equal(out.changed, false);
  assert.equal(out.state, "candidate");
  assert.equal(out.rawGesture, "pinch");

  let reacquireAt = null;
  const earliest = Math.max(returnAt + cfg.pinchEnterHoldMs, dropTime + cfg.pinchCooldownMs);
  for (let i = 1; i < 40 && reacquireAt === null; i++) {
    const at = returnAt + i * DT;
    out = gate.update(feat("pinch", far), at);
    if (at < earliest) {
      assert.equal(out.gesture, "none", `committed at ${at} before hold/cooldown (earliest ${earliest})`);
      assert.equal(out.changed, false);
    } else if (out.changed) {
      reacquireAt = at;
    }
  }
  assert.ok(reacquireAt !== null, "pinch should be re-acquired once hold and cooldown have both passed");
  assert.ok(reacquireAt >= earliest - 1e-9);
  assert.ok(reacquireAt <= earliest + 2 * DT + 1e-9);
  assert.equal(out.gesture, "pinch");
  assert.equal(out.changed, true);
});

test("GestureGate: a long skipped gap drops the old gesture and resets filters without per-frame lost() calls", () => {
  const gate = new GestureGate();
  let t = 0;
  let out;
  for (let i = 0; i < 30; i++) {
    out = gate.update(feat("open", { x: 0.7, y: 0.4, pinchX: 0.68, pinchY: 0.4 }), t);
    t += DT;
  }
  assert.equal(out.gesture, "open");

  const missedAt = t;
  out = gate.lost(missedAt); // caller reports the hand missing only once, then returns 500 ms later
  assert.equal(out.visible, true);
  assert.equal(out.gesture, "open");
  t = missedAt + 500;
  const back = feat("open", { x: 0.18, y: 0.6, pinchX: 0.2, pinchY: 0.62 });
  out = gate.update(back, t);
  assert.equal(out.gesture, "none", "the old gesture expired during the gap");
  assert.equal(out.changed, true);
  assert.equal(out.dropped, true);
  assert.ok(Math.abs(out.x - back.x) < 1e-12, "gap longer than lostResetMs wipes the filters");
  assert.ok(Math.abs(out.pinchX - back.pinchX) < 1e-12);
  assert.equal(out.state, "candidate");
  assert.equal(out.rawGesture, "open");

  const returnedAt = t;
  let committedAt = null;
  for (let i = 1; i < 30 && committedAt === null; i++) {
    const at = returnedAt + i * DT;
    out = gate.update(back, at);
    if (out.changed) committedAt = at;
    else assert.equal(out.gesture, "none", "re-appearing after the gap still needs a full hold");
  }
  assert.ok(committedAt !== null);
  assert.ok(committedAt - returnedAt >= DEFAULT_GATE_CONFIG.enterHoldMs);
});

test("GestureGate: one-frame flickers around a committed pinch do not release it", () => {
  const gate = new GestureGate();
  let t = 0;
  let out;
  for (let i = 0; i < 40; i++) {
    out = gate.update(feat("pinch"), t);
    t += DT;
  }
  assert.equal(out.gesture, "pinch");
  for (let i = 0; i < 90; i++) {
    // one clear open frame, then five pinch frames, repeated for 1.5 s
    out = gate.update(feat("open"), t);
    t += DT;
    assert.equal(out.gesture, "pinch");
    assert.equal(out.rawGesture, "open");
    for (let k = 0; k < 5; k++) {
      out = gate.update(feat("pinch"), t);
      t += DT;
      assert.equal(out.gesture, "pinch");
      assert.equal(out.rawGesture, "pinch");
    }
  }
  assert.equal(out.changed, false);
  out = gate.lost(t);
  assert.equal(out.gesture, "pinch", "gate still holds the pinch after the flicker storm");
});

test("GestureGate: One Euro channels smooth jittered cursor and pinch anchor, and follow a real move", () => {
  const gate = new GestureGate();
  const rnd = mulberry32(2024);
  let t = 0;
  let out;
  for (let i = 0; i < 40; i++) {
    out = gate.update(feat("open", { x: 0.5, y: 0.5, pinchX: 0.46, pinchY: 0.44 }), t);
    t += DT;
  }
  const rawX = [];
  const outX = [];
  const rawPinchX = [];
  const outPinchX = [];
  for (let i = 0; i < 300; i++) {
    const jx = (rnd() * 2 - 1) * 0.008;
    const jy = (rnd() * 2 - 1) * 0.008;
    const jp = (rnd() * 2 - 1) * 0.01;
    const features = feat("open", { x: 0.5 + jx, y: 0.5 + jy, pinchX: 0.46 + jp, pinchY: 0.44 + jp * 0.5 });
    out = gate.update(features, t);
    t += DT;
    assert.equal(out.gesture, "open");
    rawX.push(features.x);
    outX.push(out.x);
    rawPinchX.push(features.pinchX);
    outPinchX.push(out.pinchX);
  }
  const xRatio = stdev(outX) / stdev(rawX);
  const pinchRatio = stdev(outPinchX) / stdev(rawPinchX);
  assert.ok(xRatio < 0.45, `palm x jitter should drop below 45%, got ${(xRatio * 100).toFixed(1)}%`);
  assert.ok(pinchRatio < 0.55, `pinch anchor jitter should drop below 55%, got ${(pinchRatio * 100).toFixed(1)}%`);

  const targetX = 0.78;
  const targetPinchX = 0.74;
  for (let i = 0; i < 12; i++) {
    out = gate.update(feat("open", { x: targetX, y: 0.5, pinchX: targetPinchX, pinchY: 0.44 }), t);
    t += DT;
  }
  assert.ok(out.x > targetX - 0.02, `after 200 ms a 0.28 move should have arrived, got x=${out.x}`);
  assert.ok(out.pinchX > targetPinchX - 0.02, `pinch anchor should follow, got ${out.pinchX}`);
  assert.equal(out.gesture, "open");
});

test("GestureGate: reset wipes gesture, candidate, cooldown and filters (camera off/on)", () => {
  const gate = new GestureGate();
  let out;
  let t = 0;
  for (let i = 0; i < 30; i++) {
    out = gate.update(feat("open", { x: 0.8 }), t);
    t += DT;
  }
  assert.equal(out.gesture, "open");
  gate.reset();
  out = gate.lost(0);
  assert.equal(out.visible, false);
  assert.equal(out.gesture, "none");
  assert.equal(out.dropped, false);
  out = gate.update(feat("open", { x: 0.2 }), 0);
  assert.equal(out.gesture, "none", "after reset even open needs a fresh hold");
  assert.equal(out.state, "candidate");
  assert.ok(Math.abs(out.x - 0.2) < 1e-12, "reset clears One Euro history");
});

// ---------------------------------------------------------------------------------------------
// HandTracker: app-compatible hand objects, multi-hand identity, dropout, drawing, stop cleanup
// ---------------------------------------------------------------------------------------------

test("HandTracker.processFrame: stable app-compatible hands for two interleaved hands", () => {
  const { tracker } = createTracker();
  const rnd = mulberry32(11);
  let t = 0;
  let res;
  for (let i = 0; i < 36; i++) {
    const handA = makeLandmarks("open", { center: [0.3, 0.72], rnd, jitter: 0.02 });
    const handB = makeLandmarks("fist", { center: [0.72, 0.72], rnd, jitter: 0.02 });
    // Swap detection order every frame, as MediaPipe sometimes does for two hands.
    res = tracker.processFrame(i % 2 ? [handB, handA] : [handA, handB], t);
    t += DT;
    assert.equal(res.hands.length, 2);
    assert.deepEqual(res.hands.map((h) => h.id), [1, 2], "track id order must stay stable");
    if (t > 300) assert.deepEqual(res.hands.map((h) => h.gesture), ["open", "fist"]);
  }
  assert.equal(tracker.tracks.length, 2);
  for (const hand of res.hands) {
    for (const key of ["x", "y", "pinchX", "pinchY", "gesture", "openness", "pinch"]) {
      assert.ok(key in hand, `hand object is missing app.js field ${key}`);
    }
    for (const key of ["x", "y", "pinchX", "pinchY", "openness", "pinch"]) {
      assert.ok(Number.isFinite(hand[key]), `${key} must be finite`);
    }
  }
  // View coordinates are mirrored: camera-left centre 0.3 appears at x ~0.7.
  assert.ok(res.hands[0].x > 0.6);
  assert.ok(res.hands[1].x < 0.4);
  assert.equal(res.sketches.length, 2);
  assert.equal(res.sketches[0].gesture, "open");

  // Drop hand A for good. After the grace window only hand B (id 2) remains.
  for (let i = 0; i < 20; i++) {
    res = tracker.processFrame([makeLandmarks("fist", { center: [0.72, 0.72], rnd, jitter: 0.02 })], t);
    t += DT;
  }
  assert.equal(res.hands.length, 1);
  assert.equal(res.hands[0].id, 2);
  assert.equal(res.hands[0].gesture, "fist");
  assert.equal(tracker.tracks.length, 1);
});

test("HandTracker.processFrame: a single missed frame is coasted; sustained loss clears output; no hand never fires", () => {
  const { tracker } = createTracker();
  const rnd = mulberry32(77);
  let t = 0;
  let res;
  for (let i = 0; i < 30; i++) {
    res = tracker.processFrame([makeLandmarks("pinch", { rnd, jitter: 0.015 })], t);
    t += DT;
  }
  assert.equal(res.hands.length, 1);
  assert.equal(res.hands[0].gesture, "pinch");
  const before = res.hands[0];

  for (let i = 0; i < 3; i++) {
    res = tracker.processFrame([], t);
    t += DT;
    assert.equal(res.hands.length, 1, "brief dropout must keep the hand object alive");
    assert.equal(res.hands[0].gesture, "pinch");
    assert.equal(res.hands[0].x, before.x);
    assert.equal(res.hands[0].pinchX, before.pinchX);
    assert.equal(res.sketches.length, 1);
  }
  res = tracker.processFrame([makeLandmarks("pinch", { rnd, jitter: 0.015 })], t);
  t += DT;
  assert.equal(res.hands.length, 1);
  assert.equal(res.hands[0].id, 1, "same track resumed after the flicker");
  assert.equal(res.hands[0].gesture, "pinch");

  for (let i = 0; i < 14; i++) {
    res = tracker.processFrame([], t);
    t += DT;
  }
  assert.equal(res.hands.length, 0);
  assert.equal(res.sketches.length, 0);
  for (let i = 0; i < 90; i++) {
    res = tracker.processFrame([], t);
    t += DT;
    assert.deepEqual(res.hands, []);
  }
  assert.equal(tracker.tracks.length, 0);

  // A brand-new tracker fed only empty / malformed frames never emits a hand or a gesture.
  const { tracker: fresh } = createTracker();
  for (let i = 0; i < 180; i++) {
    res = fresh.processFrame(i % 2 ? [] : [null, [], [{ x: 0, y: 0 }]], i * DT);
    assert.deepEqual(res.hands, []);
    assert.equal(fresh.tracks.length, 0);
  }
});

test("HandTracker.processFrame: a returning hand is re-acquired, not revived with its old gesture", () => {
  const { tracker } = createTracker();
  const rnd = mulberry32(303);
  let t = 0;
  let res;
  for (let i = 0; i < 30; i++) {
    res = tracker.processFrame([makeLandmarks("open", { rnd, jitter: 0.015 })], t);
    t += DT;
  }
  assert.equal(res.hands[0].gesture, "open");

  // Leave for 1 s: way past exitHoldMs and lostResetMs.
  for (let i = 0; i < 60; i++) {
    res = tracker.processFrame([], t);
    t += DT;
  }
  assert.equal(res.hands.length, 0);
  assert.equal(tracker.tracks.length, 0);

  // Reappear at a different place, with a different hand shape.
  const first = tracker.processFrame(
    [makeLandmarks("fist", { center: [0.28, 0.7], rnd, jitter: 0.015 })],
    t,
  );
  assert.equal(first.hands.length, 1);
  assert.equal(first.hands[0].gesture, "none", "re-appearing hand must not instantly fire a gesture");
  assert.equal(first.hands[0].rawGesture, "fist");
  assert.equal(first.hands[0].state, "candidate");
  assert.ok(first.hands[0].x > 0.6, "re-appearing hand uses fresh, un-lagged coordinates");
  let commitAt = null;
  for (let i = 1; i < 40 && commitAt === null; i++) {
    const at = t + i * DT;
    res = tracker.processFrame([makeLandmarks("fist", { center: [0.28, 0.7], rnd, jitter: 0.015 })], at);
    if (res.hands[0].gesture === "fist") commitAt = at;
    else assert.equal(res.hands[0].gesture, "none");
  }
  assert.ok(commitAt !== null);
  assert.ok(commitAt - t >= DEFAULT_GATE_CONFIG.enterHoldMs);
});

test("HandTracker.draw: clears the overlay and strokes every connection for each stable hand", () => {
  const { tracker, overlay } = createTracker();
  let res = tracker.processFrame([makeLandmarks("open")], 0);
  res = tracker.processFrame([makeLandmarks("open")], DT);
  const callsBefore = overlay.calls.clear.length;
  const strokesBefore = overlay.calls.strokes;
  const arcsBefore = overlay.calls.arcs;
  tracker.draw(res.sketches);
  assert.equal(overlay.calls.clear.length, callsBefore + 1);
  assert.deepEqual(overlay.calls.clear.at(-1), [0, 0, 640, 480]);
  assert.equal(overlay.calls.strokes - strokesBefore, 21, "21 bone connections per hand");
  assert.equal(overlay.calls.arcs - arcsBefore, 21, "21 joint dots per hand");
  assert.equal(overlay.ctx.lineWidth, 2);
  assert.equal(overlay.ctx.strokeStyle, "#ffd56b");
});

test("HandTracker.stop: cancels rAF, stops every camera track, closes the landmarker, clears overlay; idempotent", () => {
  const { tracker, overlay, video } = createTracker();
  // Give the tracker a live track so there is per-hand state to wipe.
  let t = 0;
  for (let i = 0; i < 20; i++) {
    tracker.processFrame([makeLandmarks("pinch")], t);
    t += DT;
  }
  assert.equal(tracker.tracks.length, 1);

  const cancelled = [];
  const scheduled = [];
  const previousCancel = globalThis.cancelAnimationFrame;
  const previousRequest = globalThis.requestAnimationFrame;
  globalThis.cancelAnimationFrame = (id) => cancelled.push(id);
  globalThis.requestAnimationFrame = (cb) => {
    scheduled.push(cb);
    return 99;
  };
  const previousError = console.error;
  console.error = () => {};
  try {
    const trackStops = [];
    const stream = {
      getTracks: () => [
        { stop: () => trackStops.push("camera") },
        { stop: () => trackStops.push("microphone") },
      ],
    };
    const closeCalls = [];
    tracker.stream = stream;
    tracker.video.srcObject = stream;
    tracker.landmarker = {
      close: () => {
        closeCalls.push(1);
        return Promise.resolve();
      },
    };
    tracker.running = true;
    tracker.starting = false;
    tracker.rafId = 17;

    tracker.stop();

    assert.equal(tracker.running, false);
    assert.equal(tracker.starting, false);
    assert.equal(tracker.rafId, 0);
    assert.deepEqual(cancelled, [17], "pending animation frame is cancelled");
    assert.deepEqual(trackStops, ["camera", "microphone"], "every media track is stopped");
    assert.equal(video.srcObject, null, "video is detached from the stream");
    assert.equal(video.pauseCalls, 1, "video is paused while still attached");
    assert.equal(closeCalls.length, 1, "landmarker.close() is called once");
    assert.equal(tracker.landmarker, null);
    assert.equal(tracker.stream, null);
    assert.equal(tracker.tracks.length, 0, "per-hand gates/filters are dropped");
    assert.deepEqual(overlay.calls.clear.at(-1), [0, 0, 640, 480], "overlay is cleared");
    const afterStop = tracker.processFrame([], t);
    assert.deepEqual(afterStop.hands, [], "a stopped tracker emits no coasting hands from its old tracks");

    // The stale loop callback must exit immediately, and stopping again must not re-release anything.
    tracker.loop();
    assert.equal(scheduled.length, 0, "loop() after stop must not schedule another frame");
    assert.equal(tracker.rafId, 0);
    tracker.stop();
    assert.equal(closeCalls.length, 1);
    assert.deepEqual(trackStops, ["camera", "microphone"]);
    assert.deepEqual(cancelled, [17]);
    assert.equal(video.srcObject, null);
    const result = tracker.processFrame([makeLandmarks("open")], t);
    assert.equal(result.hands[0].gesture, "none", "a fresh hand after stop starts from scratch");
  } finally {
    globalThis.cancelAnimationFrame = previousCancel;
    globalThis.requestAnimationFrame = previousRequest;
    console.error = previousError;
  }

  // The last check built a new candidate on the stopped tracker; stopping again must still be safe.
  tracker.stop();
  assert.equal(tracker.running, false);
});
