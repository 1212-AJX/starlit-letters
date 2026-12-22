// Run with: node --test tests/gesture-pinch.test.mjs
//
// v1.6 OK-aware pinch tests. Synthetic 21-point hands with a realistic OK ring (thumb + curled
// index tips meeting, middle/ring/pinky extended) exercise the whole path landmarks -> describe
// -> classify -> GestureGate -> HandTracker.processFrame, next to negative shapes (fist, open,
// victory, thumb+index touching with curled support fingers, open<->fist morphs).

import test from "node:test";
import assert from "node:assert/strict";

import {
  describeHandLandmarks,
  classifyHandShape,
  GestureGate,
  DEFAULT_THRESHOLDS,
  DEFAULT_GATE_CONFIG,
  DEFAULT_FILTERS,
  FEATURE_KEYS,
  OPTIONAL_FEATURE_KEYS,
  SUPPORT_EXTENSION_RULES,
  GESTURE,
} from "../js/gesture-core.js";
import { HandTracker } from "../js/hands.js";

const DT = 1000 / 60;

// ---------------------------------------------------------------------------------------------
// helpers: deterministic noise, synthetic 21-point hands in palm-width units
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

// Same palm, open hand and closed fist as tests/gesture-core.test.mjs: x to the right, y up,
// origin at the wrist, palm width |MCP5 - MCP17| = 1.0. Only finger joints and the thumb move.
const OPEN = [
  [0, 0], [-0.34, 0.34], [-0.62, 0.58], [-0.86, 0.92], [-1.02, 1.30],
  [-0.50, 1.05], [-0.58, 1.45], [-0.65, 1.70], [-0.72, 1.95],
  [-0.16, 1.12], [-0.19, 1.54], [-0.21, 1.82], [-0.23, 2.10],
  [0.18, 1.08], [0.24, 1.48], [0.27, 1.75], [0.31, 2.00],
  [0.50, 0.96], [0.60, 1.28], [0.66, 1.48], [0.72, 1.68],
];

const FIST = [
  [0, 0], [-0.34, 0.34], [-0.58, 0.55], [-0.48, 0.82], [-0.26, 0.98],
  [-0.50, 1.05], [-0.52, 1.30], [-0.48, 1.20], [-0.40, 1.05],
  [-0.16, 1.12], [-0.17, 1.38], [-0.12, 1.28], [-0.05, 1.12],
  [0.18, 1.08], [0.20, 1.32], [0.26, 1.23], [0.32, 1.10],
  [0.50, 0.96], [0.54, 1.18], [0.58, 1.10], [0.62, 0.99],
];

/**
 * OK sign: the curved thumb and the curled index meet at `contact`, with their tips separated by
 * `gap` palm widths (a small 2D slit models the gap MP often leaves between touching finger pads).
 * Middle/ring/pinky follow `curl` (0 = fully extended like OPEN, 1 = folded like FIST), and
 * `yScale` foreshortens the whole hand in y as if the palm tilted towards the camera.
 */
function makeOK({ gap = 0, curl = 0, yScale = 1, contact = [-0.72, 1.14] } = {}) {
  const p = OPEN.map(([x, y]) => [x, y]);
  p[1] = [-0.34, 0.34];
  p[2] = [-0.58, 0.60];
  p[3] = [-0.76, 0.88];
  p[4] = [contact[0] - gap / 2, contact[1] - 0.02];
  p[5] = [-0.50, 1.05];
  p[6] = [-0.63, 1.30];
  p[7] = [-0.77, 1.28];
  p[8] = [contact[0] + gap / 2, contact[1] + 0.02];
  if (curl > 0) {
    for (let i = 9; i <= 20; i++) {
      p[i] = [OPEN[i][0] + (FIST[i][0] - OPEN[i][0]) * curl, OPEN[i][1] + (FIST[i][1] - OPEN[i][1]) * curl];
    }
  }
  return p.map(([x, y]) => [x, y * yScale]);
}

/** Victory: index + middle spread high, ring/pinky curled, thumb folded over the curled fingers. */
function makeVictory() {
  const p = OPEN.map(([x, y]) => [x, y]);
  p[2] = [-0.56, 0.55];
  p[3] = [-0.46, 0.86];
  p[4] = [0.08, 1.10];
  p[6] = [-0.62, 1.45];
  p[7] = [-0.72, 1.72];
  p[8] = [-0.80, 1.98];
  p[10] = [-0.10, 1.55];
  p[11] = [-0.06, 1.84];
  p[12] = [0.00, 2.10];
  p[14] = [0.20, 1.30];
  p[15] = [0.16, 1.18];
  p[16] = [0.08, 1.10];
  p[18] = [0.50, 1.18];
  p[19] = [0.44, 1.08];
  p[20] = [0.34, 1.05];
  return p;
}

/** Thumb and index tips touch, but the three support fingers are curled by `curl`. */
function makeThumbIndexOnly(curl = 0.5) {
  const p = OPEN.map(([x, y]) => [x, y]);
  p[2] = [-0.60, 0.58];
  p[3] = [-0.80, 0.90];
  p[4] = [-0.66, 1.20];
  p[6] = [-0.70, 1.35];
  p[7] = [-0.78, 1.40];
  p[8] = [-0.68, 1.22];
  for (let i = 9; i <= 20; i++) {
    p[i] = [OPEN[i][0] + (FIST[i][0] - OPEN[i][0]) * curl, OPEN[i][1] + (FIST[i][1] - OPEN[i][1]) * curl];
  }
  return p;
}

function blendOpenFist(amount) {
  return OPEN.map(([x, y], i) => [x + (FIST[i][0] - x) * amount, y + (FIST[i][1] - y) * amount]);
}

/**
 * `jitter` is per-landmark noise in palm-width units; `wobble` is a shared hand translation in
 * normalized image units. Image y grows downwards, so pose y (up) is negated.
 */
function toLandmarks(points, options = {}) {
  const { rnd = Math.random, jitter = 0, wobble = 0, center = [0.5, 0.72], scale = 0.16 } = options;
  const dx = wobble ? (rnd() * 2 - 1) * wobble : 0;
  const dy = wobble ? (rnd() * 2 - 1) * wobble : 0;
  return points.map(([x, y]) => ({
    x: center[0] + dx + (x + (jitter ? (rnd() * 2 - 1) * jitter : 0)) * scale,
    y: center[1] + dy - (y + (jitter ? (rnd() * 2 - 1) * jitter : 0)) * scale,
    z: 0,
  }));
}

function pose(points, options) {
  return describeHandLandmarks(toLandmarks(points, options));
}

// Hand-written legacy features (no wrist / OK support fields), matching whichever shape is named.
const SHAPES = {
  open: { openness: 2.0, pinch: 0.7 },
  fist: { openness: 1.15, pinch: 0.6 },
  pinch: { openness: 1.9, pinch: 0.04 },
  ambiguous: { openness: 1.6, pinch: 0.6 },
};

function feat(kind, extra = {}) {
  return { x: 0.5, y: 0.5, pinchX: 0.5, pinchY: 0.5, palmWidth: 0.16, ...SHAPES[kind], ...extra };
}

/** Strip the optional OK support fields, leaving the kind of features pre-v1.6 callers pass. */
function legacyOnly(features) {
  const copy = { ...features };
  delete copy.supportReach;
  delete copy.extendedSupport;
  delete copy.supportExtended;
  return copy;
}

function clock(start = 0) {
  return { t: start, events: [] };
}

function step(gate, c, features) {
  const t = c.t;
  const out = gate.update(typeof features === "function" ? features(t) : features, t);
  c.t += DT;
  if (out.changed) c.events.push({ t, gesture: out.gesture, dropped: out.dropped, out });
  return out;
}

function run(gate, c, features, frames) {
  let out;
  for (let i = 0; i < frames; i++) out = step(gate, c, features);
  return out;
}

function runUntilChange(gate, c, features, limit = 60) {
  const mark = c.events.length;
  let out;
  for (let i = 0; i < limit; i++) {
    out = step(gate, c, features);
    if (c.events.length > mark) return out;
  }
  return out;
}

function createTracker(gateOptions) {
  const overlay = { width: 640, height: 480, getContext: () => null };
  return new HandTracker({}, overlay, () => {}, gateOptions);
}

// ---------------------------------------------------------------------------------------------
// Feature extraction: wrist + OK support metrics
// ---------------------------------------------------------------------------------------------

test("describeHandLandmarks: wrist + OK support features are added without changing legacy meanings", () => {
  const openLm = toLandmarks(OPEN);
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

  // Legacy formulas and meanings are unchanged.
  assert.ok(Math.abs(open.palmWidth - palmW) < 1e-12);
  assert.ok(Math.abs(open.openness - expectedOpenness) < 1e-12);
  assert.ok(Math.abs(open.pinch - Math.hypot(openLm[4].x - openLm[8].x, openLm[4].y - openLm[8].y) / palmW) < 1e-12);
  assert.ok(Math.abs(open.x - (1 - palmX)) < 1e-12);
  assert.ok(Math.abs(open.y - palmY) < 1e-12);
  assert.ok(Math.abs(open.pinchX - (1 - (openLm[4].x + openLm[8].x) / 2)) < 1e-12);
  assert.ok(Math.abs(open.pinchY - (openLm[4].y + openLm[8].y) / 2) < 1e-12);
  assert.equal(open.gesture, "open");

  // wristX/wristY are landmark 0 with the same mirroring as x.
  assert.equal(open.wristX, 1 - openLm[0].x);
  assert.equal(open.wristY, openLm[0].y);
  assert.notEqual(open.wristX, open.x);
  assert.notEqual(open.wristX, open.pinchX);
  const shiftedLm = openLm.map((p) => ({ ...p }));
  shiftedLm[0] = { ...shiftedLm[0], x: shiftedLm[0].x + 0.06 };
  const shifted = describeHandLandmarks(shiftedLm);
  assert.ok(Math.abs(open.wristX - shifted.wristX - 0.06) < 1e-12, "wristX moves one-to-one with landmark 0");
  assert.ok(Math.abs(open.x - shifted.x - 0.06 / 5) < 1e-12, "palm x only sees 1/5 of a wrist-only shift");
  assert.equal(shifted.pinchX, open.pinchX, "pinch anchor ignores the wrist");
  assert.equal(shifted.pinchY, open.pinchY);
  const raw = describeHandLandmarks(openLm, { mirror: false });
  assert.equal(raw.wristX, openLm[0].x);
  assert.equal(raw.wristY, openLm[0].y);

  // supportReach = mean wrist->tip reach of middle/ring/pinky tips 12/16/20, in palm widths.
  const expectedSupportReach =
    [12, 16, 20].reduce(
      (sum, i) => sum + Math.hypot(openLm[i].x - openLm[0].x, openLm[i].y - openLm[0].y),
      0,
    ) /
    (3 * palmW);
  assert.ok(Math.abs(open.supportReach - expectedSupportReach) < 1e-12);
  assert.equal(open.extendedSupport, 3);
  assert.deepEqual(open.supportExtended, [true, true, true]);

  // Moving and rescaling the OK hand leaves every ratio unchanged.
  const ok = pose(makeOK({ gap: 0.2 }));
  const moved = pose(makeOK({ gap: 0.2 }), { center: [0.31, 0.58], scale: 0.09 });
  assert.equal(ok.gesture, "pinch");
  assert.equal(ok.extendedSupport, 3);
  for (const key of ["openness", "pinch", "supportReach"]) {
    assert.ok(Math.abs(moved[key] - ok[key]) < 1e-9, `${key} must be scale/translation invariant`);
  }

  // A closed fist: support fingers folded, and touching thumb/index do not become a pinch.
  const fist = pose(FIST);
  assert.equal(fist.gesture, "fist");
  assert.equal(fist.extendedSupport, 0);
  assert.deepEqual(fist.supportExtended, [false, false, false]);
  assert.ok(fist.supportReach < DEFAULT_THRESHOLDS.okSupportReachExit, `fist supportReach ${fist.supportReach}`);
  assert.ok(fist.pinch < DEFAULT_THRESHOLDS.pinchEnter);

  // New optional channels never leak into the required feature list.
  assert.deepEqual([...FEATURE_KEYS], ["x", "y", "pinchX", "pinchY", "openness", "pinch", "palmWidth"]);
  assert.deepEqual([...OPTIONAL_FEATURE_KEYS], ["wristX", "wristY"]);
  assert.ok(Object.isFrozen(DEFAULT_THRESHOLDS));
  assert.ok(Object.isFrozen(SUPPORT_EXTENSION_RULES));
});

test("extendedSupport: PIP-angle + reach-ratio test is rotation/mirror invariant and rejects curled fingers", () => {
  const base = toLandmarks(makeOK({ gap: 0.2, curl: 0.45 }));
  const before = describeHandLandmarks(base);
  assert.equal(before.extendedSupport, 2, "curl 0.45 leaves middle and ring straight; the pinky PIP is already folded");
  assert.equal(before.gesture, "pinch");

  // Rotate the image coordinates by 40° about the image centre, and flip left/right.
  const angle = (40 * Math.PI) / 180;
  const rotated = base.map((p) => {
    const dx = p.x - 0.5;
    const dy = p.y - 0.5;
    return {
      x: 0.5 + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: 0.5 + dx * Math.sin(angle) + dy * Math.cos(angle),
    };
  });
  const flipped = base.map((p) => ({ x: 1 - p.x, y: p.y }));
  for (const [name, landmarks] of [
    ["rotated", rotated],
    ["flipped", flipped],
  ]) {
    const f = describeHandLandmarks(landmarks);
    assert.equal(f.extendedSupport, before.extendedSupport, `${name} pose keeps the same extended count`);
    assert.ok(Math.abs(f.supportReach - before.supportReach) < 1e-9, `${name}: supportReach invariant`);
    assert.ok(Math.abs(f.openness - before.openness) < 1e-9, `${name}: openness invariant`);
    assert.equal(f.gesture, before.gesture);
  }

  // Documented geometry thresholds, and the curl progression around them.
  assert.equal(SUPPORT_EXTENSION_RULES.minReachRatio, 1.35);
  assert.equal(SUPPORT_EXTENSION_RULES.minPipDegrees, 160);
  assert.equal(pose(makeOK({ curl: 0.3 })).extendedSupport, 3);
  assert.equal(pose(makeOK({ curl: 0.45 })).extendedSupport, 2);
  assert.equal(pose(makeOK({ curl: 0.5 })).extendedSupport, 1);
  assert.equal(pose(makeOK({ curl: 0.6 })).extendedSupport, 0);
});

// ---------------------------------------------------------------------------------------------
// classifyHandShape: OK-aware pinch rule + legacy fallback
// ---------------------------------------------------------------------------------------------

test("classifyHandShape: OK-aware bands need support evidence; legacy features keep the old rule", () => {
  const t = DEFAULT_THRESHOLDS;
  const ok = (overrides = {}) => ({ openness: 1.6, pinch: 0.1, supportReach: 1.8, extendedSupport: 3, ...overrides });

  // Legacy features (no support metrics): every decision follows the old thresholds.
  const legacyWide = { openness: 1.9, pinch: 0.36 };
  assert.equal(classifyHandShape(legacyWide, "none"), "open", "legacy: 0.36 > pinchEnter 0.32, not a pinch");
  assert.equal(classifyHandShape(legacyWide, "pinch"), "pinch", "legacy: exit band 0.42 still holds a pinch");
  assert.equal(classifyHandShape({ openness: 1.6, pinch: 0.4 }, "pinch"), "pinch", "legacy wide exit 0.32–0.42");
  assert.equal(classifyHandShape({ openness: 1.49, pinch: 0.1 }, "none"), "none", "legacy low openness rejects pinch");
  assert.equal(classifyHandShape({ openness: 1.2, pinch: 0.1 }, "none"), "fist");
  assert.equal(classifyHandShape({ openness: 1.2, pinch: 0.1 }, "pinch"), "fist");
  // Partial or non-finite support metrics must not enable the OK route.
  assert.equal(classifyHandShape({ ...legacyWide, supportReach: Number.NaN, extendedSupport: 3 }, "none"), "open");
  assert.equal(classifyHandShape({ ...legacyWide, supportReach: 1.9 }, "none"), "open");
  assert.equal(classifyHandShape({ ...legacyWide, extendedSupport: 3 }, "none"), "open");

  // Generic pinch still runs first and needs no support metrics at all.
  assert.equal(classifyHandShape(ok({ openness: 1.9, pinch: 0.3, supportReach: 0, extendedSupport: 0 }), "none"), "pinch");
  assert.equal(classifyHandShape(ok({ openness: 1.52, pinch: 0.32, supportReach: 0, extendedSupport: 0 }), "none"), "pinch");

  // OK enter band: gap up to 0.38 with support evidence works even when the generic test fails.
  assert.equal(classifyHandShape(ok({ openness: 1.9, pinch: 0.36 }), "none"), "pinch", "gap above generic enter");
  assert.equal(classifyHandShape(ok({ openness: 1.49, pinch: 0.3 }), "none"), "pinch", "openness below generic enter");
  assert.equal(classifyHandShape(ok({ pinch: t.okPinchEnter }), "none"), "pinch", "enter boundary inclusive");
  assert.equal(classifyHandShape(ok({ pinch: t.okPinchEnter + 0.001 }), "none"), "none", "just outside OK enter");
  assert.equal(classifyHandShape(ok({ pinch: 0.36, extendedSupport: 2 }), "none"), "pinch", "2 of 3 support fingers enough");
  assert.equal(classifyHandShape(ok({ pinch: 0.36, extendedSupport: 1 }), "none"), "none", "only 1 extended support finger");
  assert.equal(classifyHandShape(ok({ pinch: 0.36, extendedSupport: 0 }), "none"), "none");
  assert.equal(classifyHandShape(ok({ pinch: 0.36, supportReach: t.okSupportReachEnter }), "none"), "pinch");
  assert.equal(classifyHandShape(ok({ pinch: 0.36, supportReach: t.okSupportReachEnter - 0.001 }), "none"), "none");

  // OK exit band: once pinch is committed, wider gap / lower reach / lower openness still hold.
  const held = (overrides = {}) => ({ openness: 1.34, pinch: 0.5, supportReach: 1.6, extendedSupport: 3, ...overrides });
  assert.equal(classifyHandShape(held(), "none"), "fist", "the same features cannot start a pinch from none");
  assert.equal(classifyHandShape(held(), "fist"), "fist");
  assert.equal(classifyHandShape(held(), "pinch"), "pinch", "openness 1.34 < generic exit 1.38, held by OK exit");
  assert.equal(classifyHandShape(held({ pinch: t.okPinchExit }), "pinch"), "pinch", "exit boundary inclusive");
  assert.equal(classifyHandShape(held({ pinch: t.okPinchExit + 0.001 }), "pinch"), "fist", "beyond OK exit and generic exit");
  assert.equal(classifyHandShape(held({ supportReach: t.okSupportReachExit }), "pinch"), "pinch");
  assert.equal(classifyHandShape(held({ supportReach: t.okSupportReachExit - 0.001 }), "pinch"), "fist");
  assert.equal(classifyHandShape(held({ extendedSupport: 2 }), "pinch"), "pinch");
  assert.equal(classifyHandShape(held({ extendedSupport: 1 }), "pinch"), "fist", "curling the support fingers leaves pinch");

  // Threshold overrides are honoured, and non-finite overrides fall back to the defaults.
  assert.equal(classifyHandShape(ok({ pinch: 0.36 }), "none", { okPinchEnter: 0.35 }), "none");
  assert.equal(classifyHandShape(ok({ pinch: 0.36 }), "none", { okPinchEnter: Number.NaN }), "pinch");
  assert.equal(classifyHandShape(ok({ pinch: 0.36, extendedSupport: 2 }), "none", { okMinSupportExtended: 3 }), "none");
  assert.equal(classifyHandShape(null), "none");
  assert.equal(GESTURE.PINCH, "pinch");
});

test("OK landmark poses: wider entry/wider hold without letting fist, open, victory or curled hands pinch", () => {
  const t = DEFAULT_THRESHOLDS;

  // A loose OK ring whose 2D slit (0.36 palm widths) exceeds the generic enter 0.32.
  const loose = pose(makeOK({ gap: 0.36 }));
  assert.ok(loose.pinch > t.pinchEnter && loose.pinch <= t.okPinchEnter, `loose OK pinch ${loose.pinch}`);
  assert.equal(loose.gesture, "pinch");
  assert.notEqual(classifyHandShape(legacyOnly(loose), "none"), "pinch", "the legacy rule alone would miss this OK");
  assert.equal(pose(makeOK({ gap: 0 })).gesture, "pinch", "touching OK ring enters pinch");

  // Relaxed support fingers: still 2/3 extended, openness below the generic 1.52, gap 0.36 → pinch.
  const relaxed = pose(makeOK({ gap: 0.36, curl: 0.45 }));
  assert.equal(relaxed.extendedSupport, 2);
  assert.ok(relaxed.openness < t.pinchMinOpennessEnter, `relaxed OK openness ${relaxed.openness}`);
  assert.equal(relaxed.gesture, "pinch");

  // Foreshortened OK (palm tilted toward the camera): openness 1.50 < generic enter 1.52, yet pinch.
  const tilted = pose(makeOK({ yScale: 0.8 }));
  assert.ok(tilted.openness < t.pinchMinOpennessEnter, `tilted OK openness ${tilted.openness}`);
  assert.ok(tilted.supportReach >= t.okSupportReachEnter);
  assert.equal(tilted.extendedSupport, 3);
  assert.equal(tilted.gesture, "pinch");
  assert.notEqual(classifyHandShape(legacyOnly(tilted), "none"), "pinch", "legacy rule misses the foreshortened OK");

  // Just beyond both enter routes: gap 0.39, or openness/support reach only good enough for exit.
  assert.equal(pose(makeOK({ gap: 0.39 })).gesture, "none", "gap 0.39 > okPinchEnter 0.38");
  const compressed = pose(makeOK({ yScale: 0.72 }));
  assert.ok(compressed.openness < t.pinchMinOpennessExit, `compressed openness ${compressed.openness}`);
  assert.ok(compressed.supportReach >= t.okSupportReachExit && compressed.supportReach < t.okSupportReachEnter);
  assert.equal(compressed.extendedSupport, 3);
  assert.equal(compressed.gesture, "fist", "without a committed pinch the OK exit band is not an entry route");
  assert.equal(classifyHandShape(compressed, "pinch"), "pinch", "a committed OK survives this foreshortening dip");

  // Negative shapes.
  const fist = pose(FIST);
  assert.equal(fist.gesture, "fist");
  assert.ok(fist.extendedSupport === 0 && fist.supportReach < t.okSupportReachEnter);
  const open = pose(OPEN);
  assert.equal(open.gesture, "open");
  assert.ok(open.pinch > t.okPinchExit, "a spread open hand is far outside even the OK exit gap");
  assert.equal(classifyHandShape(open, "pinch"), "open", "a spread open hand releases pinch instead of holding it");
  const victory = pose(makeVictory());
  assert.equal(victory.gesture, "none");
  assert.ok(victory.pinch > 1, `victory thumb/index gap ${victory.pinch}`);
  assert.ok(victory.extendedSupport < t.okMinSupportExtended, "victory curls ring+pinky, only 1 support finger extended");
  // Thumb + index touching while the support fingers curl: NOT an OK sign, so the OK branch must
  // stay out of it (it would have been a pinch from none otherwise, since the gap is ~0.03).
  const halfCurled = pose(makeThumbIndexOnly(0.5));
  const moreCurled = pose(makeThumbIndexOnly(0.7));
  for (const [name, near] of [
    ["half-curled", halfCurled],
    ["more-curled", moreCurled],
  ]) {
    assert.ok(near.pinch < t.pinchEnter, `${name}: thumb and index tips really touch`);
    assert.ok(near.extendedSupport < t.okMinSupportExtended, `${name}: support fingers are curled`);
    assert.notEqual(near.gesture, "pinch", `${name}: touching thumb+index with curled support fingers is not pinch`);
  }
  assert.equal(halfCurled.gesture, "none");
  assert.equal(moreCurled.gesture, "fist");
  // While a pinch is already committed, the legacy exit band alone keeps it through the half-curl
  // (openness 1.516 still >= generic exit 1.38) — the OK branch neither adds nor removes that.
  assert.equal(classifyHandShape(legacyOnly(halfCurled), "pinch"), "pinch");
  assert.equal(classifyHandShape(halfCurled, "pinch"), "pinch");
  // Curling on to a full fist does release it: neither the generic nor the OK exit band holds.
  const curledFist = pose(makeThumbIndexOnly(0.8));
  assert.ok(curledFist.pinch < t.pinchEnter && curledFist.extendedSupport < t.okMinSupportExtended);
  assert.ok(curledFist.openness < t.pinchMinOpennessExit && curledFist.supportReach < t.okSupportReachExit);
  assert.equal(classifyHandShape(curledFist, "pinch"), "fist");

  // Every intermediate open<->fist morph (thumb/index pass close to each other!) stays non-pinch
  // from none: the OK branch must not turn ordinary hand closing into a pinch.
  const blendResults = [];
  for (let amount = 0.2; amount <= 0.81; amount += 0.05) {
    const f = pose(blendOpenFist(amount));
    blendResults.push(f.gesture);
    assert.notEqual(f.gesture, "pinch", `open->fist morph ${amount.toFixed(2)} must not pinch`);
  }
  assert.ok(blendResults.includes("none") && blendResults.includes("fist"), `morph labels ${blendResults.join(",")}`);
});

// ---------------------------------------------------------------------------------------------
// GestureGate timing: pinch enter/exit/cooldown vs legacy open/fist/none holds
// ---------------------------------------------------------------------------------------------

test("GestureGate pinch timing: faster entry, steadier exit, legacy open/fist/none holds unchanged", () => {
  const cfg = DEFAULT_GATE_CONFIG;
  // Contract: old defaults untouched, new pinch-specific defaults pinned.
  assert.equal(cfg.enterHoldMs, 160);
  assert.equal(cfg.exitHoldMs, 140);
  assert.equal(cfg.cooldownMs, 260);
  assert.equal(cfg.lostResetMs, 240);
  assert.equal(cfg.pinchEnterHoldMs, 100);
  assert.equal(cfg.pinchExitHoldMs, 200);
  assert.equal(cfg.pinchCooldownMs, 120);
  for (const key of [
    "pinchEnter",
    "pinchExit",
    "pinchMinOpennessEnter",
    "pinchMinOpennessExit",
    "fistEnter",
    "fistExit",
    "openEnter",
    "openExit",
  ]) {
    assert.equal(cfg[key], DEFAULT_THRESHOLDS[key], `${key} must still mirror DEFAULT_THRESHOLDS`);
  }

  // Open acquisition still takes the legacy 160 ms hold.
  const a = clock();
  const g1 = new GestureGate();
  run(g1, a, feat("open"), 40);
  assert.deepEqual(a.events.map((e) => e.gesture), ["open"]);
  assert.ok(a.events[0].t >= cfg.enterHoldMs - 1e-9 && a.events[0].t <= cfg.enterHoldMs + DT + 1e-9);

  // open -> pinch: a 5-frame flash (83 ms) cannot commit; the candidate commits at 100 ms, faster
  // than the legacy 160 ms hold would allow.
  const b = clock();
  const g2 = new GestureGate();
  run(g2, b, feat("open"), 30);
  const pinchStart = b.t;
  let out = run(g2, b, feat("pinch"), 5);
  assert.equal(out.gesture, "open", "83 ms pinch flash is below pinchEnterHoldMs");
  assert.equal(out.rawGesture, "pinch");
  assert.equal(g2.committed, "open");
  for (let i = 0; i < 12 && g2.committed !== "pinch"; i++) out = step(g2, b, feat("pinch"));
  const enter = b.events.at(-1);
  assert.equal(enter.gesture, "pinch");
  assert.equal(out.gesture, "pinch");
  const enterLatency = enter.t - pinchStart;
  assert.ok(enterLatency >= cfg.pinchEnterHoldMs - 1e-9, `pinch committed after ${enterLatency} ms < hold`);
  assert.ok(enterLatency <= cfg.pinchEnterHoldMs + DT + 1e-9, `pinch commit latency ${enterLatency} ms`);
  assert.ok(enterLatency < cfg.enterHoldMs, "pinch entry must be faster than the legacy hold");
  assert.equal(a.events.length, 1, "no extra commits on the first gate");
  assert.equal(b.events.length, 2, "no extra commits while entering pinch");

  // pinch -> open: a clearly open pose must persist for pinchExitHoldMs before it switches.
  const releaseStart = b.t;
  out = runUntilChange(g2, b, feat("open"), 40);
  const release = b.events.at(-1);
  assert.equal(out.gesture, "open");
  assert.equal(release.gesture, "open");
  assert.equal(release.dropped, false);
  assert.equal(release.out.dropped, false);
  const releaseLatency = release.t - releaseStart;
  assert.ok(releaseLatency >= cfg.pinchExitHoldMs - 1e-9, `pinch released after ${releaseLatency} ms < pinchExitHoldMs`);
  assert.ok(releaseLatency <= cfg.pinchExitHoldMs + DT + 1e-9, `pinch release latency ${releaseLatency} ms`);

  // ...and the 200 ms rule also protects against short open flashes while pinch is held.
  const c = clock();
  const g3 = new GestureGate();
  run(g3, c, feat("pinch"), 20);
  assert.equal(c.events.length, 1);
  assert.equal(c.events[0].gesture, "pinch");
  for (let i = 0; i < 8; i++) {
    out = step(g3, c, feat("open"));
    assert.equal(out.rawGesture, "open");
    assert.equal(out.gesture, "pinch", "133 ms open flash must not release pinch");
  }
  run(g3, c, feat("pinch"), 10);
  for (let i = 0; i < 12; i++) {
    out = step(g3, c, feat("open"));
    assert.equal(out.gesture, "pinch", "183 ms open flash must not release pinch");
  }
  run(g3, c, feat("pinch"), 5);
  assert.equal(c.events.length, 1, "no release committed during the short flashes");
  const sustainedStart = c.t;
  out = runUntilChange(g3, c, feat("open"), 40);
  assert.equal(c.events.length, 2);
  assert.equal(c.events[1].gesture, "open");
  assert.ok(c.events[1].t - sustainedStart >= cfg.pinchExitHoldMs - 1e-9);
  assert.ok(c.events[1].t - sustainedStart <= cfg.pinchExitHoldMs + DT + 1e-9);

  // pinch -> none (ambiguous pose) also needs pinchExitHoldMs and reports dropped.
  const d = clock();
  const g4 = new GestureGate();
  run(g4, d, feat("pinch"), 20);
  const dropStart = d.t;
  out = runUntilChange(g4, d, feat("ambiguous"), 40);
  const drop = d.events.at(-1);
  assert.equal(drop.gesture, "none");
  assert.equal(drop.dropped, true);
  assert.equal(out.dropped, true);
  assert.equal(drop.t - dropStart >= cfg.pinchExitHoldMs - 1e-9, true);
  assert.equal(drop.t - dropStart <= cfg.pinchExitHoldMs + DT + 1e-9, true);
  assert.equal(out.state, "cooldown", "a dropped pinch still reports the short cooldown window");

  // Legacy holds for the non-pinch gestures, measured after the cooldown of the previous commit:
  // pinch -> open just happened, so let 30 open frames (500 ms) go by before timing the fist.
  run(g2, b, feat("open"), 30);
  const fistStart = b.t;
  out = runUntilChange(g2, b, feat("fist"), 30);
  const fist = b.events.at(-1);
  assert.equal(out.gesture, "fist");
  assert.equal(fist.gesture, "fist");
  assert.ok(fist.t - fistStart >= cfg.enterHoldMs - 1e-9, `open->fist latency ${fist.t - fistStart} ms`);
  assert.ok(fist.t - fistStart <= cfg.enterHoldMs + 2 * DT + 1e-9, `open->fist latency ${fist.t - fistStart} ms`);

  // fist -> none: legacy exitHoldMs 140, after the general cooldown has expired.
  run(g2, b, feat("fist"), 30);
  const ambStart = b.t;
  out = runUntilChange(g2, b, feat("ambiguous"), 30);
  const amb = b.events.at(-1);
  assert.equal(amb.gesture, "none");
  assert.equal(amb.dropped, true);
  assert.ok(amb.t - ambStart >= cfg.exitHoldMs - 1e-9, `fist->none latency ${amb.t - ambStart} ms`);
  assert.ok(amb.t - ambStart <= cfg.exitHoldMs + 2 * DT + 1e-9, `fist->none latency ${amb.t - ambStart} ms`);

  // fist -> open uses enterHoldMs 160 (fresh gate, 30 fist frames first to clear the cooldown).
  const e = clock();
  const g5 = new GestureGate();
  run(g5, e, feat("fist"), 30);
  assert.deepEqual(
    e.events.map((ev) => ev.gesture),
    ["fist"],
  );
  const openStart = e.t;
  out = runUntilChange(g5, e, feat("open"), 30);
  const toOpen = e.events.at(-1);
  assert.equal(out.gesture, "open");
  assert.ok(toOpen.t - openStart >= cfg.enterHoldMs - 1e-9);
  assert.ok(toOpen.t - openStart <= cfg.enterHoldMs + 2 * DT + 1e-9);
});

test("pinchCooldownMs: quick re-pinch after leaving pinch; open/fist/none cooldowns stay at 260 ms", () => {
  const cfg = DEFAULT_GATE_CONFIG;

  // pinch -> none -> pinch: the re-pinch is limited by 120 ms cooldown + 100 ms hold, not 260 ms.
  const a = clock();
  const g1 = new GestureGate();
  run(g1, a, feat("pinch"), 20);
  assert.equal(g1.committed, GESTURE.PINCH);
  const dropStart = a.t;
  let out = runUntilChange(g1, a, feat("ambiguous"), 30);
  const drop = a.events.at(-1);
  assert.equal(drop.gesture, "none");
  assert.equal(drop.dropped, true);
  assert.ok(drop.t - dropStart >= cfg.pinchExitHoldMs - 1e-9 && drop.t - dropStart <= cfg.pinchExitHoldMs + DT + 1e-9);
  const firstPinchAt = a.t;
  out = runUntilChange(g1, a, feat("pinch"), 30);
  const re = a.events.at(-1);
  assert.equal(out.gesture, "pinch");
  assert.equal(re.gesture, "pinch");
  assert.equal(re.dropped, false);
  const reAfterFirstFrame = re.t - firstPinchAt;
  assert.ok(reAfterFirstFrame >= cfg.pinchEnterHoldMs - 1e-9, `re-pinch after ${reAfterFirstFrame} ms < hold`);
  assert.ok(reAfterFirstFrame <= cfg.pinchCooldownMs + DT + 1e-9, `re-pinch after ${reAfterFirstFrame} ms`);
  assert.ok(re.t - drop.t < cfg.cooldownMs, `re-pinch ${re.t - drop.t} ms after the drop must not wait the general 260 ms`);

  // pinch -> open -> pinch: the open commit after pinch uses the short cooldown too.
  const b = clock();
  const g2 = new GestureGate();
  run(g2, b, feat("pinch"), 20);
  const relStart = b.t;
  out = runUntilChange(g2, b, feat("open"), 40);
  const rel = b.events.at(-1);
  assert.equal(out.gesture, "open");
  assert.equal(rel.gesture, "open");
  assert.ok(rel.t - relStart >= cfg.pinchExitHoldMs - 1e-9 && rel.t - relStart <= cfg.pinchExitHoldMs + DT + 1e-9);
  const firstRepinchAt = b.t;
  out = runUntilChange(g2, b, feat("pinch"), 30);
  const rep = b.events.at(-1);
  assert.equal(out.gesture, "pinch");
  assert.ok(rep.t - firstRepinchAt >= cfg.pinchEnterHoldMs - 1e-9);
  assert.ok(rep.t - firstRepinchAt <= cfg.pinchCooldownMs + 2 * DT + 1e-9, `re-pinch after open took ${rep.t - firstRepinchAt} ms`);
  assert.ok(rep.t - rel.t <= cfg.pinchCooldownMs + 2 * DT + 1e-9, "pinch -> open -> pinch gap stays short");

  // open -> fist is a non-pinch transition: the general 260 ms cooldown is still binding, i.e.
  // the fist waits LONGER than its own 160 ms hold.
  const c = clock();
  const g3 = new GestureGate();
  run(g3, c, feat("open"), 11);
  assert.equal(g3.committed, GESTURE.OPEN);
  const openCommit = c.events.at(-1);
  assert.ok(openCommit.t >= cfg.enterHoldMs - 1e-9 && openCommit.t <= cfg.enterHoldMs + DT + 1e-9);
  const fistStart = c.t;
  out = runUntilChange(g3, c, feat("fist"), 40);
  const fist = c.events.at(-1);
  assert.equal(out.gesture, "fist");
  assert.equal(fist.gesture, "fist");
  assert.ok(fist.t - openCommit.t >= cfg.cooldownMs - 1e-9, `open->fist gap ${fist.t - openCommit.t} ms < cooldown`);
  assert.ok(fist.t - openCommit.t <= cfg.cooldownMs + 2 * DT + 1e-9, `open->fist gap ${fist.t - openCommit.t} ms`);
  assert.ok(fist.t - fistStart > cfg.enterHoldMs + DT, "the general cooldown, not the hold, delays this fist");

  // fist -> none drop -> fist: the general cooldown after a non-pinch drop is still 260 ms.
  run(g3, c, feat("fist"), 30);
  out = runUntilChange(g3, c, feat("ambiguous"), 30);
  const dropped = c.events.at(-1);
  assert.equal(dropped.gesture, "none");
  assert.equal(dropped.dropped, true);
  const afterDrop = c.t;
  out = runUntilChange(g3, c, feat("fist"), 40);
  const again = c.events.at(-1);
  assert.equal(out.gesture, "fist");
  assert.ok(again.t - dropped.t >= cfg.cooldownMs - 1e-9, `fist re-entry after a drop waited only ${again.t - dropped.t} ms`);
  assert.ok(again.t - dropped.t <= cfg.cooldownMs + 2 * DT + 1e-9);
  assert.ok(again.t - afterDrop > cfg.enterHoldMs, "the 260 ms general cooldown, not the 160 ms hold, binds");
});

// ---------------------------------------------------------------------------------------------
// End-to-end OK landmarks through the gate: entry, motion robustness, release, re-pinch
// ---------------------------------------------------------------------------------------------

test("OK landmarks end-to-end: prompt entry, lock survives widened gaps and short glitches, real open releases", () => {
  const cfg = DEFAULT_GATE_CONFIG;
  const t = DEFAULT_THRESHOLDS;
  const rnd = mulberry32(1234);
  const gate = new GestureGate();
  const c = clock();

  // --- 1. Entry with a loose, foreshortened, jittery OK: 100 ms instead of the legacy 160 ms.
  const entryPoints = makeOK({ gap: 0.33, yScale: 0.8 });
  let out;
  for (let i = 0; i < 30 && gate.committed !== GESTURE.PINCH; i++) {
    const f = pose(entryPoints, {
      rnd,
      jitter: 0.012,
      wobble: 0.003,
      center: [0.5 + 0.001 * i, 0.72],
    });
    out = step(gate, c, f);
    if (i === 0) {
      assert.ok(f.openness < t.pinchMinOpennessEnter, `entry OK openness ${f.openness} should sit below generic enter`);
      assert.ok(f.pinch > t.pinchEnter, `entry OK gap ${f.pinch} should sit above generic enter`);
      assert.equal(f.extendedSupport, 3);
      assert.ok(f.supportReach >= t.okSupportReachEnter);
    }
  }
  assert.equal(out.gesture, "pinch");
  assert.equal(out.rawGesture, "pinch");
  assert.equal(out.state, "active");
  assert.equal(c.events.length, 1);
  assert.equal(c.events[0].gesture, "pinch");
  const entryLatency = c.events[0].t;
  assert.ok(entryLatency >= cfg.pinchEnterHoldMs - 1e-9, `entry committed at ${entryLatency} ms`);
  assert.ok(entryLatency <= cfg.pinchEnterHoldMs + DT + 1e-9, `entry committed at ${entryLatency} ms`);
  assert.ok(entryLatency < cfg.enterHoldMs, "OK entry must be faster than the legacy 160 ms hold");

  // --- 2. Four seconds of holding while the hand drifts, with three kinds of instability:
  //   * 3-frame "wide ring" bursts: gap 0.50 (> generic exit 0.42), still inside OK exit 0.56;
  //   * 2-frame fully open flashes and 3-frame fist flashes: rawGesture flips, but each burst is
  //     well under pinchExitHoldMs (200 ms), so the committed pinch must never release;
  //   * per-landmark jitter and a wandering hand centre throughout.
  const kinds = { base: 0, wide: 0, openFlash: 0, fistFlash: 0 };
  const rawSeen = { base: new Set(), wide: new Set(), openFlash: new Set(), fistFlash: new Set() };
  const commitCountBefore = c.events.length;
  for (let i = 0; i < 240; i++) {
    let points;
    let kind = "base";
    let jitter = 0.016;
    const center = [0.5 + 0.07 * Math.sin(i / 20), 0.72 + 0.02 * Math.sin(i / 13)];
    if (i % 36 >= 10 && i % 36 <= 12) {
      kind = "wide";
      points = makeOK({ gap: 0.5, curl: 0.18, yScale: 0.78 });
      jitter = 0.01;
    } else if (i % 60 >= 25 && i % 60 <= 26) {
      kind = "openFlash";
      points = OPEN;
      jitter = 0.012;
    } else if (i % 84 >= 50 && i % 84 <= 52) {
      kind = "fistFlash";
      points = FIST;
      jitter = 0.012;
    } else {
      points = makeOK({ gap: 0.28, curl: 0.1, yScale: 0.8 });
    }
    const f = pose(points, { rnd, jitter, center });
    out = step(gate, c, f);
    kinds[kind]++;
    rawSeen[kind].add(out.rawGesture);
    assert.equal(out.gesture, "pinch", `frame ${i} (${kind}): expected pinch to hold, raw=${out.rawGesture}`);
    assert.equal(out.changed, false, `frame ${i} (${kind}): unexpected commit while holding pinch`);
    assert.equal(out.state, "active");
    if (kind === "wide") {
      assert.ok(f.pinch > t.pinchExit && f.pinch <= t.okPinchExit, `wide ring pinch ${f.pinch}`);
      assert.ok(f.extendedSupport >= t.okMinSupportExtended);
      assert.equal(out.rawGesture, "pinch", "OK exit band must absorb the widened ring");
    }
  }
  assert.equal(c.events.length, commitCountBefore, "no commits during the 4 s hold stress");
  assert.ok(kinds.base > 150 && kinds.wide >= 18 && kinds.openFlash >= 8 && kinds.fistFlash >= 8, JSON.stringify(kinds));
  assert.deepEqual([...rawSeen.base], ["pinch"]);
  assert.deepEqual([...rawSeen.wide], ["pinch"]);
  assert.ok(rawSeen.openFlash.has("open"), "open flashes really looked open to the raw classifier");
  assert.ok(rawSeen.fistFlash.has("fist"), "fist flashes really looked like a fist to the raw classifier");

  // --- 3. Wrist-slide-like motion: the ring gap widens to ~0.50 and openness drops below the
  // generic enter threshold for 24 straight frames. Generic pinch fails on BOTH gap and openness;
  // the OK exit band (support fingers still extended) keeps both rawGesture and gesture pinch.
  for (let i = 0; i < 24; i++) {
    const f = pose(makeOK({ gap: 0.5, yScale: 0.76 }), { rnd, jitter: 0.014, center: [0.44 + 0.005 * i, 0.72] });
    out = step(gate, c, f);
    assert.ok(f.pinch > t.pinchExit, `moving OK gap ${f.pinch} > pinchExit`);
    assert.ok(f.openness < t.pinchMinOpennessEnter, `moving OK openness ${f.openness} < generic enter`);
    assert.ok(f.supportReach >= t.okSupportReachExit && f.extendedSupport >= t.okMinSupportExtended);
    assert.equal(out.rawGesture, "pinch", "generic rule fails, OK exit band holds");
    assert.equal(out.gesture, "pinch");
    assert.equal(out.changed, false);
  }
  assert.equal(c.events.length, commitCountBefore);

  // --- 4. A real release: a sustained open hand (drifting, jittery) commits open after 200 ms.
  let releaseAt = null;
  let releaseOut = null;
  let releaseStart = null;
  for (let i = 0; i < 40 && releaseAt === null; i++) {
    const at = c.t;
    if (releaseStart === null) releaseStart = at;
    const f = pose(OPEN, { rnd, jitter: 0.012, center: [0.5 + 0.04 * Math.sin(i / 8), 0.72] });
    out = step(gate, c, f);
    if (out.changed) {
      releaseAt = at;
      releaseOut = out;
    } else {
      assert.equal(out.gesture, "pinch", "pinch must hold until the open candidate wins");
    }
  }
  assert.ok(releaseAt !== null, "open hand should release pinch");
  assert.equal(releaseOut.gesture, "open");
  assert.equal(releaseOut.dropped, false);
  assert.equal(releaseOut.rawGesture, "open");
  const releaseLatency = releaseAt - releaseStart;
  assert.ok(releaseLatency >= cfg.pinchExitHoldMs - 1e-9, `release took ${releaseLatency} ms < pinchExitHoldMs`);
  assert.ok(releaseLatency <= cfg.pinchExitHoldMs + 2 * DT + 1e-9, `release took ${releaseLatency} ms`);
  assert.equal(c.events.length, 2);

  // --- 5. Re-pinch right after the release: only pinchCooldownMs (120 ms) + hold (100 ms) apply.
  const repinchStart = c.t;
  let repinchAt = null;
  for (let i = 0; i < 40 && repinchAt === null; i++) {
    const at = c.t;
    const f = pose(makeOK({ gap: 0.3, yScale: 0.8 }), { rnd, jitter: 0.01, wobble: 0.002 });
    out = step(gate, c, f);
    if (out.changed) repinchAt = at;
    else assert.equal(out.gesture, "open", "pinch must not commit before its hold and pinch cooldown");
  }
  assert.ok(repinchAt !== null, "OK should re-enter pinch promptly after the release");
  assert.equal(out.gesture, "pinch");
  assert.equal(out.rawGesture, "pinch");
  const repinchLatency = repinchAt - repinchStart;
  assert.ok(repinchLatency >= cfg.pinchEnterHoldMs - 1e-9, `re-pinch latency ${repinchLatency} ms < hold`);
  assert.ok(repinchLatency <= cfg.pinchCooldownMs + 2 * DT + 1e-9, `re-pinch latency ${repinchLatency} ms after release`);
  assert.ok(repinchAt - releaseAt <= cfg.pinchCooldownMs + 3 * DT, "re-pinch must not wait the general 260 ms cooldown");
  assert.equal(c.events.length, 3);
  assert.deepEqual(
    c.events.map((ev) => ev.gesture),
    ["pinch", "open", "pinch"],
  );
  assert.ok(c.events.every((ev) => ev.dropped === false));
});

// ---------------------------------------------------------------------------------------------
// Wrist channels: landmark 0, One Euro filtering, fallback for legacy features
// ---------------------------------------------------------------------------------------------

test("GestureGate: wristX/wristY use their own One Euro channels, fall back to x/y for legacy features", () => {
  const cfg = DEFAULT_GATE_CONFIG;
  assert.deepEqual(DEFAULT_FILTERS.wristX, { minCutoff: 1.6, beta: 3.0, dCutoff: 1.2 });
  assert.deepEqual(DEFAULT_FILTERS.wristY, { minCutoff: 1.6, beta: 3.0, dCutoff: 1.2 });
  assert.deepEqual(cfg.filters.wristX, DEFAULT_FILTERS.wristX);
  assert.deepEqual(cfg.filters.wristY, DEFAULT_FILTERS.wristY);

  // Custom partial filter options are merged for the new channels too; bad numbers fall back.
  const custom = new GestureGate({ filters: { wristX: { minCutoff: 2.5, beta: Number.NaN } } });
  assert.deepEqual(custom.config.filters.wristX, { minCutoff: 2.5, beta: 3.0, dCutoff: 1.2 });
  assert.ok(Object.isFrozen(custom.config.filters.wristX));
  assert.ok(Object.isFrozen(custom.config.filters.wristY));

  // 1. Legacy features without wrist fields: wristX/wristY fall back to the filtered palm x/y.
  const legacyGate = new GestureGate();
  const a = clock();
  const legacyOpen = feat("open", { x: 0.62, y: 0.41, pinchX: 0.28, pinchY: 0.19 });
  let out = run(legacyGate, a, legacyOpen, 90);
  out = legacyGate.update(legacyOpen, a.t);
  a.t += DT;
  assert.ok(Math.abs(out.wristX - 0.62) < 1e-6, `fallback wristX ${out.wristX}`);
  assert.ok(Math.abs(out.wristY - 0.41) < 1e-6, `fallback wristY ${out.wristY}`);
  assert.ok(Math.abs(out.x - 0.62) < 1e-6 && Math.abs(out.pinchX - 0.28) < 1e-6);
  // The fallback is smoothed like x/y, not a hard copy: a sudden x change lags.
  out = legacyGate.update(feat("open", { x: 0.72, y: 0.51, pinchX: 0.28, pinchY: 0.19 }), a.t);
  a.t += DT;
  assert.ok(out.wristX > 0.62 && out.wristX < 0.72, `fallback wristX should lag with the x filter, got ${out.wristX}`);
  assert.ok(out.wristY > 0.41 && out.wristY < 0.51);

  // 2. Explicit wrist channels are filtered independently of x / pinchX.
  const gate = new GestureGate();
  const b = clock();
  const sample = (overrides = {}) =>
    feat("open", { x: 0.72, y: 0.66, pinchX: 0.71, pinchY: 0.64, wristX: 0.28, wristY: 0.33, ...overrides });
  out = run(gate, b, sample(), 90);
  assert.ok(Math.abs(out.wristX - 0.28) < 1e-6, `steady wristX ${out.wristX}`);
  assert.ok(Math.abs(out.wristY - 0.33) < 1e-6, `steady wristY ${out.wristY}`);
  assert.ok(Math.abs(out.x - 0.72) < 0.01 && Math.abs(out.pinchX - 0.71) < 0.01);

  // 3. Resting wrist jitter is strongly attenuated on both axes...
  const rnd = mulberry32(4242);
  const rawX = [];
  const rawY = [];
  const smoothX = [];
  const smoothY = [];
  for (let i = 0; i < 300; i++) {
    const jx = (i % 2 ? 1 : -1) * 0.006 + (rnd() - 0.5) * 0.002;
    const jy = (rnd() * 2 - 1) * 0.008;
    out = step(gate, b, sample({ wristX: 0.28 + jx, wristY: 0.33 + jy }));
    assert.equal(out.gesture, "open");
    if (i >= 60) {
      rawX.push(jx);
      rawY.push(jy);
      smoothX.push(out.wristX - 0.28);
      smoothY.push(out.wristY - 0.33);
    }
  }
  const ratioX = stdev(smoothX) / stdev(rawX);
  const ratioY = stdev(smoothY) / stdev(rawY);
  assert.ok(ratioX < 0.4, `wristX jitter should drop below 40%, got ${(ratioX * 100).toFixed(1)}%`);
  assert.ok(ratioY < 0.45, `wristY jitter should drop below 45%, got ${(ratioY * 100).toFixed(1)}%`);
  assert.ok(Math.max(...smoothX) - Math.min(...smoothX) < 0.02, "filtered wrist jitter stays far below a swipe");

  // 4. A real horizontal wrist move arrives within ~200 ms, without overshoot or x/y bleed.
  const target = 0.56;
  for (let i = 0; i < 12; i++) out = step(gate, b, sample({ wristX: target }));
  assert.ok(out.wristX > target - 0.02, `after 200 ms wristX=${out.wristX} should have reached ${target}`);
  assert.ok(out.wristX <= target + 1e-9, "One Euro must not overshoot a clean step");
  assert.ok(Math.abs(out.wristY - 0.33) < 1e-3, "an X-only wrist move leaves the Y channel at rest");
  assert.equal(out.gesture, "open");

  // 5. Reset wipes wrist filter history so a new session snaps to the first sample.
  gate.reset();
  out = gate.update(sample({ wristX: 0.91, wristY: 0.12 }), b.t + 100);
  assert.equal(out.wristX, 0.91);
  assert.equal(out.wristY, 0.12);
});

test("wristX follows landmark-0 shifts one-to-one and filters hand wobble; full-hand movement stays small", () => {
  const base = toLandmarks(OPEN, { center: [0.5, 0.72] });
  const f0 = describeHandLandmarks(base);
  const gate = new GestureGate();
  const c = clock();
  let out = run(gate, c, describeHandLandmarks(base), 60);
  assert.equal(out.gesture, "open");
  assert.ok(Math.abs(out.wristX - f0.wristX) < 1e-9);
  const startWrist = out.wristX;
  const startX = out.x;
  const startPinchX = out.pinchX;

  // Move ONLY landmark 0 to camera-right by 0.06 image units (= 0.375 palm widths at scale 0.16).
  const shifted = base.map((p) => ({ ...p }));
  shifted[0].x += 0.06;
  const f1 = describeHandLandmarks(shifted);
  assert.ok(Math.abs(f1.wristX - (f0.wristX - 0.06)) < 1e-12, "mirrored wristX reflects landmark 0 one-to-one");
  assert.ok(Math.abs(f1.wristX - startWrist + 0.06) < 1e-12);
  assert.ok(Math.abs(f1.x - (f0.x - 0.06 / 5)) < 1e-12, "palm x only moves 1/5 as far");
  assert.equal(f1.pinchX, f0.pinchX);
  assert.equal(f1.pinchY, f0.pinchY);

  out = run(gate, c, f1, 24);
  assert.equal(out.gesture, "open");
  assert.ok(Math.abs(out.wristX - (startWrist - 0.06)) < 0.001, `wristX should have followed the 0.06 shift: ${out.wristX - startWrist}`);
  assert.ok(Math.abs(out.x - (startX - 0.06 / 5)) < 0.001, "palm x followed its own, much smaller shift");
  assert.ok(Math.abs(out.pinchX - startPinchX) < 1e-9, "pinch anchor is untouched by a wrist-only move");

  // Alternating ±0.012 image-unit wobble on landmark 0: raw wrist span 0.024, filtered far smaller
  // and well below any swipe distance (gesture-swipe's default is 0.14).
  const baseline = out.wristX;
  const rawWobble = [];
  const smoothWobble = [];
  for (let i = 0; i < 240; i++) {
    const lm = shifted.map((p) => ({ ...p }));
    lm[0].x += (i % 2 ? 1 : -1) * 0.012;
    const f = describeHandLandmarks(lm);
    rawWobble.push(f.wristX - baseline);
    out = step(gate, c, f);
    smoothWobble.push(out.wristX - baseline);
    assert.equal(out.gesture, "open", "landmark-0 wobble must not change the hand pose label");
  }
  const rawSpan = Math.max(...rawWobble) - Math.min(...rawWobble);
  const smoothSpan = Math.max(...smoothWobble) - Math.min(...smoothWobble);
  assert.ok(rawSpan > 0.02, `raw wrist really wobbled (${rawSpan})`);
  assert.ok(smoothSpan < 0.01, `±0.012 landmark-0 wobble should shrink to a few thousandths, got ${smoothSpan}`);
  assert.ok(smoothSpan < 0.14, "filtered wobble stays far below the swipe distance");
});

// ---------------------------------------------------------------------------------------------
// HandTracker.processFrame: new fields on the emitted hand objects
// ---------------------------------------------------------------------------------------------

test("HandTracker.processFrame: hands expose filtered wrist, raw ratios and OK support diagnostics", () => {
  const tracker = createTracker();
  const t = DEFAULT_THRESHOLDS;
  const rnd = mulberry32(5150);
  let now = 0;
  let res;
  let lastLandmarks;
  for (let i = 0; i < 30; i++) {
    lastLandmarks = toLandmarks(makeOK({ gap: 0.34, yScale: 0.8 }), {
      center: [0.56, 0.72],
      rnd,
      jitter: 0.008,
      wobble: 0.001,
    });
    res = tracker.processFrame([lastLandmarks], now);
    now += DT;
  }
  assert.equal(res.hands.length, 1);
  const hand = res.hands[0];
  const expected = describeHandLandmarks(lastLandmarks);

  // Existing app.js fields are all still there and finite.
  for (const key of ["x", "y", "pinchX", "pinchY", "openness", "pinch"]) {
    assert.ok(key in hand, `hand is missing legacy field ${key}`);
    assert.ok(Number.isFinite(hand[key]), `${key} must be finite, got ${hand[key]}`);
  }
  for (const key of ["gesture", "rawGesture", "state"]) {
    assert.equal(typeof hand[key], "string", `hand.${key} must be a string`);
  }
  // New fields requested by the app/diagnostics layer.
  for (const key of ["wristX", "wristY", "rawOpenness", "rawPinch", "supportReach", "extendedSupport", "rawGesture", "state", "id"]) {
    assert.ok(key in hand, `hand is missing v1.6 field ${key}`);
  }
  assert.ok(Number.isFinite(hand.wristX) && Number.isFinite(hand.wristY));
  assert.equal(hand.rawOpenness, expected.openness, "rawOpenness is this frame's unfiltered features.openness");
  assert.equal(hand.rawPinch, expected.pinch, "rawPinch is this frame's unfiltered features.pinch");
  assert.equal(hand.supportReach, expected.supportReach);
  assert.equal(hand.extendedSupport, expected.extendedSupport);
  assert.equal(hand.extendedSupport, 3);
  assert.ok(hand.supportReach >= t.okSupportReachEnter);
  assert.ok(hand.rawOpenness < t.pinchMinOpennessEnter, "this OK commits through the OK-aware route");
  assert.ok(hand.rawPinch > t.pinchEnter && hand.rawPinch <= t.okPinchEnter);
  assert.ok(Math.abs(hand.wristX - expected.wristX) < 0.03, `filtered wristX ${hand.wristX} vs raw ${expected.wristX}`);
  assert.ok(Math.abs(hand.wristY - expected.wristY) < 0.03, `filtered wristY ${hand.wristY} vs raw ${expected.wristY}`);
  assert.equal(hand.gesture, "pinch");
  assert.equal(hand.rawGesture, "pinch");
  assert.equal(hand.state, "active");
  assert.equal(hand.id, 1);

  // One coasted frame keeps the last raw diagnostics and filtered wrist, with gesture intact.
  res = tracker.processFrame([], now);
  now += DT;
  assert.equal(res.hands.length, 1);
  assert.equal(res.hands[0].gesture, "pinch");
  assert.equal(res.hands[0].supportReach, hand.supportReach);
  assert.equal(res.hands[0].extendedSupport, hand.extendedSupport);
  assert.equal(res.hands[0].rawOpenness, hand.rawOpenness);
  assert.equal(res.hands[0].rawPinch, hand.rawPinch);
  assert.equal(res.hands[0].wristX, hand.wristX);
  assert.equal(res.hands[0].wristY, hand.wristY);
  assert.equal(res.hands[0].rawGesture, "none", "rawGesture is the gate's reading for the missing frame");
  assert.equal(res.hands[0].state, "active");
});

test("describeHandLandmarks: optional OK support fields do not disturb the old gesture labels", () => {
  // Same labels as the pre-v1.6 suite for shared poses (open/fist/legacy pinch), plus legacy
  // feature fixtures still classifying through classifyHandShape / GestureGate without any
  // support fields.
  assert.equal(pose(OPEN).gesture, "open");
  assert.equal(pose(FIST).gesture, "fist");
  const touchPinchPose = pose(OPEN.map(([x, y], i) => (i === 4 || i === 8 ? [-0.82, 1.48] : [x, y])));
  assert.equal(touchPinchPose.gesture, "pinch");
  assert.ok(touchPinchPose.openness > 1.8 && touchPinchPose.pinch < 0.01);

  const gate = new GestureGate();
  const c = clock();
  run(gate, c, feat("open"), 20);
  run(gate, c, feat("fist"), 40);
  run(gate, c, feat("pinch"), 40);
  assert.deepEqual(
    c.events.map((e) => e.gesture),
    ["open", "fist", "pinch"],
  );
  const out = gate.update(feat("pinch"), c.t);
  assert.equal(out.gesture, "pinch");
  assert.ok(Number.isFinite(out.wristX) && Number.isFinite(out.wristY), "wrist outputs always finite");
});
