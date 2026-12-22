// Run with: node --test tests/gesture-swipe.test.mjs
//
// Pure state-machine tests for js/gesture-swipe.js. The module has no DOM, Three.js, timers or
// randomness, so it runs under plain Node exactly as it does in the browser.
//
// Conventions used below:
//   - One "eligibility run" begins on the first valid frame with active:true and ends on any
//     frame with active !== true (or a resetting malformed frame).
//   - armAt(x, y, t) enters active at x/y/t and holds the hand still until the default 140 ms
//     arming window ends, so the returned state is "armed" at timestamp t + 140.
//   - All x/y values are mirrored, normalised view coordinates (x grows to the user's right).

import test from "node:test";
import assert from "node:assert/strict";

import {
  PHOTO_SWIPE_DEFAULTS,
  createPhotoSwipeState,
  stepPhotoSwipe,
} from "../js/gesture-swipe.js";

const DEFAULTS = {
  armMs: 140,
  distance: 0.14,
  stillTolerance: 0.03,
  rearmMs: 220,
  cooldownMs: 260,
  axisRatio: 1.5,
};

const IDLE = {
  phase: "idle",
  anchorX: 0,
  anchorY: 0,
  since: 0,
  stillSince: null,
  lastTurn: 0,
  lastTurnAt: null,
  lastT: null,
  dx: 0,
  dy: 0,
};

const STATE_KEYS = Object.keys(IDLE);
const PHASES = ["idle", "arming", "armed", "rearm"];

/** Build a full expected state from idle defaults plus overrides. */
function stateOf(overrides) {
  return { ...IDLE, ...overrides };
}

/** A valid active tracking frame. */
function activeFrame(x, t, y = 0.5) {
  return { active: true, x, y, t };
}

/** An ineligible frame (open hand, no focus, released pinch, camera off, ...). */
function inactiveFrame(t = 4000) {
  return { active: false, x: 0.5, y: 0.5, t };
}

/** One step with a normalised active frame. */
function stepAt(state, x, t, y = 0.5, options) {
  return stepPhotoSwipe(state, activeFrame(x, t, y), options);
}

/** Assert the exact `{ state, turn }` response, including the canonical state shape. */
function expectStep(result, expectedState, turn = 0) {
  assert.deepEqual(Object.keys(result), ["state", "turn"]);
  assert.deepEqual(Object.keys(result.state), STATE_KEYS);
  assert.deepEqual(result.state, expectedState);
  assert.equal(result.turn, turn);
}

/**
 * Enter active at (x, y, t) and let the arming window finish with the hand still.
 * The returned state is "armed" at timestamp t + armMs, anchored at (x, y).
 */
function armAt(x = 0.5, y = 0.5, t = 1000, options) {
  const armMs = options?.armMs ?? DEFAULTS.armMs;
  const first = stepPhotoSwipe(createPhotoSwipeState(), activeFrame(x, t, y), options);
  assert.equal(first.turn, 0);
  assert.equal(first.state.phase, armMs === 0 ? "armed" : "arming");
  if (armMs === 0) {
    assert.equal(first.state.since, t);
    assert.equal(first.state.lastT, t);
    return first.state;
  }
  const second = stepPhotoSwipe(first.state, activeFrame(x, t + armMs, y), options);
  assert.equal(second.turn, 0);
  assert.equal(second.state.phase, "armed");
  assert.equal(second.state.anchorX, x);
  assert.equal(second.state.anchorY, y);
  assert.equal(second.state.since, t + armMs);
  assert.equal(second.state.lastT, t + armMs);
  return second.state;
}

/** A small deterministic PRNG for replayable long-session and fuzz tests. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Exports, defaults and canonical snapshot shape
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("exports: frozen defaults, fresh idle snapshots with the exact documented shape", () => {
  assert.deepEqual(PHOTO_SWIPE_DEFAULTS, DEFAULTS);
  assert.deepEqual(Object.keys(PHOTO_SWIPE_DEFAULTS), Object.keys(DEFAULTS));
  assert.equal(Object.isFrozen(PHOTO_SWIPE_DEFAULTS), true);

  const a = createPhotoSwipeState();
  const b = createPhotoSwipeState();
  assert.deepEqual(a, IDLE);
  assert.deepEqual(Object.keys(a), STATE_KEYS);
  assert.equal(Array.isArray(a), false);
  assert.notStrictEqual(a, b, "idle snapshots are never shared between calls");

  a.phase = "armed";
  a.anchorX = 0.9;
  a.lastTurn = 1;
  a.lastT = 5;
  assert.deepEqual(b, IDLE, "mutating one snapshot must not affect another");
  assert.deepEqual(createPhotoSwipeState(), IDLE);
});

test("first valid active frame enters arming with a fresh canonical snapshot; nothing is mutated", () => {
  const before = createPhotoSwipeState();
  const input = Object.freeze({ active: true, x: 0.42, y: 0.71, t: 1000 });
  const result = stepPhotoSwipe(before, input);

  expectStep(
    result,
    stateOf({ phase: "arming", anchorX: 0.42, anchorY: 0.71, since: 1000, lastT: 1000 }),
    0,
  );
  assert.notStrictEqual(result.state, before);
  assert.notStrictEqual(result.state, input);
  assert.deepEqual(before, IDLE, "the previous snapshot is untouched");
  assert.deepEqual(input, { active: true, x: 0.42, y: 0.71, t: 1000 });
  assert.deepEqual(Object.keys(result), ["state", "turn"]);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Initial arming window: opening drift and re-aiming can never turn
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("arming ignores opening drift: the anchor follows the hand and arming completes at armMs", () => {
  const t0 = 1000;
  const first = stepAt(createPhotoSwipeState(), 0.9, t0, 0.4);
  expectStep(first, stateOf({ phase: "arming", anchorX: 0.9, anchorY: 0.4, since: t0, lastT: t0 }));

  // A huge left jump two frames after opening: still arming, so no turn and no accumulated travel.
  const jump = stepAt(first.state, 0.6, t0 + 33, 0.45);
  expectStep(jump, stateOf({ phase: "arming", anchorX: 0.6, anchorY: 0.45, since: t0, lastT: t0 + 33 }));

  const drift = stepAt(jump.state, 0.5, t0 + 100, 0.5);
  expectStep(drift, stateOf({ phase: "arming", anchorX: 0.5, anchorY: 0.5, since: t0, lastT: t0 + 100 }));

  // One millisecond before the window closes: still arming even though the hand is at its anchor.
  const stillArming = stepAt(drift.state, 0.5, t0 + 139, 0.5);
  expectStep(
    stillArming,
    stateOf({ phase: "arming", anchorX: 0.5, anchorY: 0.5, since: t0, lastT: t0 + 139 }),
  );

  // Exactly armMs after entry: armed, anchored at the current pose, no turn on this frame.
  const armed = stepAt(stillArming.state, 0.5, t0 + 140, 0.5);
  expectStep(
    armed,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: t0 + 140, lastT: t0 + 140 }),
    0,
  );

  // Opening travel (0.9 -> 0.5) is not charged to the swipe budget: a fresh 0.14 stroke turns.
  const swipe = stepAt(armed.state, 0.36, t0 + 170, 0.5);
  expectStep(
    swipe,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: t0 + 170,
      stillSince: t0 + 170,
      lastTurn: 1,
      lastTurnAt: t0 + 170,
      lastT: t0 + 170,
    }),
    1,
  );
});

test("slow swipes work: a continuous 0.5 view-width/s stroke that starts at arming still turns once", () => {
  // x(t) = 0.8 - 0.0005 * t, y = 0.5. Arming ends at t = 140 at x = 0.73; from there the hand
  // keeps moving slowly. Travel from the armed anchor first reaches 0.14 at the t = 440 sample
  // (at t = 420 it is -0.1399999999999999, a floating-point hair below the threshold).
  let state = createPhotoSwipeState();
  const turns = [];
  for (let t = 0; t <= 500; t += 20) {
    const x = 0.8 - 0.0005 * t;
    const r = stepAt(state, x, t, 0.5);
    state = r.state;
    if (r.turn !== 0) turns.push({ turn: r.turn, t });

    if (t === 0) {
      expectStep(r, stateOf({ phase: "arming", anchorX: x, anchorY: 0.5, since: 0, lastT: 0 }));
    }
    if (t === 120) {
      assert.equal(r.state.phase, "arming", "0.06 of opening travel has not used up the window");
      assert.equal(r.turn, 0);
    }
    if (t === 140) {
      assert.equal(r.state.phase, "armed");
      assert.equal(r.state.anchorX, x);
      assert.equal(r.turn, 0);
    }
    if (t === 280) {
      // 0.14 of total travel since entry, but only 0.07 since the armed anchor: below threshold.
      assert.equal(r.state.phase, "armed");
      assert.equal(r.turn, 0);
      assert.ok(Math.abs(r.state.dx - -0.07) < 1e-12);
      assert.equal(r.state.anchorX, 0.73);
    }
    if (t === 400) {
      assert.equal(r.state.phase, "armed", "0.13 since the anchor is not enough");
      assert.equal(r.turn, 0);
    }
  }

  assert.deepEqual(turns, [{ turn: 1, t: 440 }]);
  assert.equal(state.phase, "rearm", "continuing slowly after the turn must not re-arm");
  assert.equal(state.lastTurn, 1);
  assert.equal(state.lastTurnAt, 440);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Direction, distance threshold and horizontal-dominance rule
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("armed threshold boundary: right turns -1 (previous), left turns +1 (next), insufficient travel turns 0", () => {
  const armed = armAt(0.5, 0.5, 1000); // armed at 1140, anchor (0.5, 0.5)
  const epsilon = 1e-9;

  // Right: just under the threshold keeps the armed anchor fixed.
  const almostRightX = 0.5 + DEFAULTS.distance - epsilon;
  const almostRight = stepAt(armed, almostRightX, 1200, 0.5);
  expectStep(
    almostRight,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 1140, lastT: 1200, dx: almostRightX - 0.5, dy: 0 }),
    0,
  );

  // Right exactly at the threshold: previous photo (-1) and the documented rearm snapshot.
  const rightX = 0.5 + DEFAULTS.distance;
  const right = stepAt(almostRight.state, rightX, 1233, 0.5);
  expectStep(
    right,
    stateOf({
      phase: "rearm",
      anchorX: rightX,
      anchorY: 0.5,
      since: 1233,
      stillSince: 1233,
      lastTurn: -1,
      lastTurnAt: 1233,
      lastT: 1233,
    }),
    -1,
  );

  // Left: just under the threshold.
  const armedLeft = armAt(0.5, 0.5, 2000); // armed at 2140
  const almostLeftX = 0.5 - DEFAULTS.distance + epsilon;
  const almostLeft = stepAt(armedLeft, almostLeftX, 2200, 0.5);
  expectStep(
    almostLeft,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 2140, lastT: 2200, dx: almostLeftX - 0.5, dy: 0 }),
    0,
  );

  const leftX = 0.5 - DEFAULTS.distance;
  const left = stepAt(almostLeft.state, leftX, 2233, 0.5);
  expectStep(
    left,
    stateOf({
      phase: "rearm",
      anchorX: leftX,
      anchorY: 0.5,
      since: 2233,
      stillSince: 2233,
      lastTurn: 1,
      lastTurnAt: 2233,
      lastT: 2233,
    }),
    1,
  );
});

test("sub-threshold steps accumulate against one fixed anchor and turn exactly at distance", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const midX = 0.43;
  const mid = stepAt(armed, midX, 1200, 0.5);
  expectStep(
    mid,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 1140, lastT: 1200, dx: midX - 0.5, dy: 0 }),
    0,
  );

  const endX = 0.36; // 0.14 left of the original anchor, not 0.14 left of the mid sample
  const done = stepAt(mid.state, endX, 1233, 0.5);
  expectStep(
    done,
    stateOf({
      phase: "rearm",
      anchorX: endX,
      anchorY: 0.5,
      since: 1233,
      stillSince: 1233,
      lastTurn: 1,
      lastTurnAt: 1233,
      lastT: 1233,
    }),
    1,
  );
});

test("small horizontal jitter never turns, never accumulates and keeps the anchor fixed", () => {
  const armed = armAt(0.5, 0.5, 1000);
  // All values stay within [-0.139, +0.139] of the anchor, oscillating around it for many frames.
  const xs = [0.52, 0.639, 0.43, 0.361, 0.58, 0.42, 0.639, 0.361, 0.5, 0.44, 0.56, 0.37, 0.63, 0.40, 0.60];
  let state = armed;
  for (let i = 0; i < xs.length; i++) {
    const t = 1140 + 33 * (i + 1);
    const r = stepAt(state, xs[i], t, 0.5);
    assert.equal(r.turn, 0, `jitter sample ${i} must not turn`);
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.5);
    assert.equal(r.state.anchorY, 0.5);
    assert.equal(r.state.since, 1140);
    assert.equal(r.state.lastTurn, 0);
    assert.equal(r.state.lastTurnAt, null);
    assert.equal(r.state.lastT, t);
    assert.equal(r.state.dx, xs[i] - 0.5);
    assert.equal(r.state.dy, 0);
    state = r.state;
  }

  // Jitter never added up to travel: a full 0.14 from the fixed anchor is still required.
  const lastT = state.lastT;
  const rejected = stepAt(state, 0.37, lastT + 33, 0.5); // 0.13 left: still below
  assert.equal(rejected.turn, 0);
  const accepted = stepAt(rejected.state, 0.36, lastT + 66, 0.5); // 0.14 left: turns
  assert.equal(accepted.turn, 1);
  assert.equal(accepted.state.phase, "rearm");
  assert.equal(accepted.state.anchorX, 0.36);
  assert.equal(accepted.state.lastTurnAt, lastT + 66);
});

test("horizontal swipes tolerate small vertical noise; the axis ratio is inclusive at equality and strict just beyond", () => {
  // Left swipe with dy = +0.09: |dx| = 0.14 >= 1.5 * 0.09 = 0.135 -> next.
  const a = armAt(0.5, 0.5, 1000);
  const left = stepAt(a, 0.36, 1200, 0.59);
  expectStep(
    left,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.59,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1200,
    }),
    1,
  );

  // Right swipe with dy = -0.09 -> previous.
  const b = armAt(0.5, 0.5, 1500);
  const right = stepAt(b, 0.64, 1700, 0.41);
  expectStep(
    right,
    stateOf({
      phase: "rearm",
      anchorX: 0.64,
      anchorY: 0.41,
      since: 1700,
      stillSince: 1700,
      lastTurn: -1,
      lastTurnAt: 1700,
      lastT: 1700,
    }),
    -1,
  );

  // Exactly on the axis-ratio boundary: dx = 0.15, dy = 0.10, ratio = 1.5 -> accepted.
  // (0.75 - 0.6 = 0.15000000000000002, 1.5 * (0.5 - 0.4) = 0.14999999999999997.)
  const c = armAt(0.6, 0.4, 3000);
  const onBoundary = stepAt(c, 0.75, 3200, 0.5);
  expectStep(
    onBoundary,
    stateOf({
      phase: "rearm",
      anchorX: 0.75,
      anchorY: 0.5,
      since: 3200,
      stillSince: 3200,
      lastTurn: -1,
      lastTurnAt: 3200,
      lastT: 3200,
    }),
    -1,
  );

  // Just beyond the boundary: dx = 0.15, dy = 0.10001 -> neither horizontal nor vertical dominant.
  const d = armAt(0.6, 0.4, 4000);
  const beyond = stepAt(d, 0.75, 4200, 0.50001);
  expectStep(
    beyond,
    stateOf({
      phase: "armed",
      anchorX: 0.6,
      anchorY: 0.4,
      since: 4140,
      lastT: 4200,
      dx: 0.75 - 0.6,
      dy: 0.50001 - 0.4,
    }),
    0,
  );

  // The very same displacement is far above the default ratio; it is the override that rejects it.
  const e = armAt(0.6, 0.4, 5000, { axisRatio: 2 });
  const strictDiag = stepAt(e, 0.4, 5200, 0.51, { axisRatio: 2 }); // dx=-0.2, dy=+0.11
  expectStep(
    strictDiag,
    stateOf({
      phase: "armed",
      anchorX: 0.6,
      anchorY: 0.4,
      since: 5140,
      lastT: 5200,
      dx: 0.4 - 0.6,
      dy: 0.51 - 0.4,
    }),
    0,
  );
  const ratioTwoBoundary = stepAt(strictDiag.state, 0.4, 5233, 0.5, { axisRatio: 2 }); // dx=-0.2, dy=+0.1
  expectStep(
    ratioTwoBoundary,
    stateOf({
      phase: "rearm",
      anchorX: 0.4,
      anchorY: 0.5,
      since: 5233,
      stillSince: 5233,
      lastTurn: 1,
      lastTurnAt: 5233,
      lastT: 5233,
    }),
    1,
  );
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Vertical moves and diagonals
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("vertical movement never turns and re-seats the anchor, so a later horizontal stroke works", () => {
  const armed = armAt(0.5, 0.5, 1000);

  // Move the hand up by 0.30 while x stays put: clearly vertical -> neutral re-anchor.
  const up = stepAt(armed, 0.5, 1200, 0.2);
  expectStep(up, stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.2, since: 1140, lastT: 1200 }), 0);

  // Then all the way down by 0.70: again neutral, anchored at the new height.
  const down = stepAt(up.state, 0.5, 1260, 0.9);
  expectStep(down, stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.9, since: 1140, lastT: 1260 }), 0);

  // Horizontal stroke at the new height is measured from the new pose and turns +1 (next).
  const left = stepAt(down.state, 0.36, 1320, 0.9);
  expectStep(
    left,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.9,
      since: 1320,
      stillSince: 1320,
      lastTurn: 1,
      lastTurnAt: 1320,
      lastT: 1320,
    }),
    1,
  );
});

test("ambiguous diagonals neither turn nor move the anchor; straight diagonal paths never turn", () => {
  // A) A diagonal under the axis ratio fails both dominance tests: no turn, no re-anchor.
  const armed = armAt(0.5, 0.5, 1000);
  const diag = stepAt(armed, 0.34, 1200, 0.62); // dx=-0.16, dy=+0.12 (ratio 1.333)
  expectStep(
    diag,
    stateOf({
      phase: "armed",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 1140,
      lastT: 1200,
      dx: 0.34 - 0.5,
      dy: 0.62 - 0.5,
    }),
    0,
  );
  const wider = stepAt(diag.state, 0.33, 1230, 0.63); // dx=-0.17, dy=+0.13: still ambiguous
  expectStep(
    wider,
    stateOf({
      phase: "armed",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 1140,
      lastT: 1230,
      dx: 0.33 - 0.5,
      dy: 0.63 - 0.5,
    }),
    0,
  );
  // A clean horizontal stroke from the unchanged anchor still works.
  const clean = stepAt(wider.state, 0.3, 1260, 0.56); // dx=-0.2, dy=+0.06
  expectStep(
    clean,
    stateOf({
      phase: "rearm",
      anchorX: 0.3,
      anchorY: 0.56,
      since: 1260,
      stillSince: 1260,
      lastTurn: 1,
      lastTurnAt: 1260,
      lastT: 1260,
    }),
    1,
  );

  // B) A 45-degree straight path (equal dx and dy each step): neither condition ever holds.
  let state = armAt(0.8, 0.2, 3000); // armed at 3140
  for (let k = 1; k <= 20; k++) {
    const x = 0.8 - 0.02 * k;
    const y = 0.2 + 0.02 * k;
    const t = 3140 + 30 * k;
    const r = stepAt(state, x, t, y);
    assert.equal(r.turn, 0, `45-degree step ${k} must not turn`);
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.8);
    assert.equal(r.state.anchorY, 0.2);
    assert.equal(r.state.dx, x - 0.8);
    assert.equal(r.state.dy, y - 0.2);
    assert.equal(r.state.lastT, t);
    state = r.state;
  }

  // C) A steeper straight path (vertical dominant each step) re-anchors every step and never turns.
  state = armAt(0.6, 0.2, 5000); // armed at 5140
  for (let k = 1; k <= 10; k++) {
    const x = 0.6 - 0.01 * k;
    const y = 0.2 + 0.04 * k;
    const t = 5140 + 30 * k;
    const r = stepAt(state, x, t, y);
    expectStep(r, stateOf({ phase: "armed", anchorX: x, anchorY: y, since: 5140, lastT: t }), 0);
    state = r.state;
  }
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// One-shot turns, rearm lockout, stillness and consecutive flips
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("one sustained movement in one direction turns exactly once even as it keeps going", () => {
  const armed = armAt(0.8, 0.5, 1000); // armed at 1140
  let state = armed;
  const events = [];
  for (let k = 1; k <= 35; k++) {
    const t = 1140 + 16 * k;
    const x = 0.8 - 0.02 * k; // 0.02 left every 16 ms = 1.25 view widths per second
    const r = stepAt(state, x, t, 0.5);
    state = r.state;
    if (r.turn !== 0) events.push({ turn: r.turn, t, x });
    if (k === 6) {
      assert.equal(r.state.phase, "armed", "0.12 of travel is still below the threshold");
      assert.equal(r.turn, 0);
    }
    if (k > 7) assert.equal(r.turn, 0, `step ${k}: continuing left must not turn again`);
  }
  const sevenX = 0.8 - 0.02 * 7;
  const finalX = 0.8 - 0.02 * 35;
  assert.deepEqual(events, [{ turn: 1, t: 1252, x: sevenX }]);

  // After the turn, each >=0.03 move re-seats the stability reference and restarts its clock,
  // so the hand ends still-rearming at the final pose and never reaches 220 ms of stillness.
  expectStep(
    { state, turn: 0 },
    stateOf({
      phase: "rearm",
      anchorX: finalX,
      anchorY: 0.5,
      since: 1252,
      stillSince: 1700,
      lastTurn: 1,
      lastTurnAt: 1252,
      lastT: 1700,
    }),
    0,
  );
});

test("after a turn, an immediate fast return to the comfort pose never flips back; rearm starts from there", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const leftX = 0.36;
  const turned = stepAt(armed, leftX, 1200, 0.5);
  expectStep(
    turned,
    stateOf({
      phase: "rearm",
      anchorX: leftX,
      anchorY: 0.5,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1200,
    }),
    1,
  );

  // One frame later the hand races 0.14 back to the right, past the original anchor. A rightward
  // travel of a full distance would be a "previous" swipe if the machine were still armed.
  const returned = stepAt(turned.state, 0.5, 1233, 0.5);
  expectStep(
    returned,
    stateOf({
      phase: "rearm",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 1200,
      stillSince: 1233,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1233,
    }),
    0,
  );

  // 220 ms still after the return (253 ms after the turn): rearmMs is satisfied, cooldown is not.
  const stillAt220 = stepAt(returned.state, 0.5, 1453, 0.5);
  expectStep(
    stillAt220,
    stateOf({
      phase: "rearm",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 1200,
      stillSince: 1233,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1453,
    }),
    0,
  );

  // 260 ms after the turn: armed at the current pose, with the previous turn's debug history.
  const rearmed = stepAt(stillAt220.state, 0.5, 1460, 0.5);
  expectStep(
    rearmed,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 1460, lastTurn: 1, lastTurnAt: 1200, lastT: 1460 }),
    0,
  );

  // The next deliberate stroke counts leftward travel from 0.5 and flips to the next photo again.
  const next = stepAt(rearmed.state, 0.36, 1500, 0.5);
  expectStep(
    next,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 1500,
      stillSince: 1500,
      lastTurn: 1,
      lastTurnAt: 1500,
      lastT: 1500,
    }),
    1,
  );
});

test("rearm boundaries: stillness < stillTolerance keeps the clock, >= resets it; rearmMs and cooldownMs both bind", () => {
  // Default timers: rearmMs 220, cooldownMs 260. Still at the turn pose from the turn onward.
  const armed = armAt(0.5, 0.5, 1000);
  const turned = stepAt(armed, 0.36, 1200, 0.5); // +1, stillSince=1200, lastTurnAt=1200
  assert.equal(turned.turn, 1);

  const at220 = stepAt(turned.state, 0.36, 1420, 0.5);
  expectStep(
    at220,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1420,
    }),
    0,
  );
  const at259 = stepAt(at220.state, 0.36, 1459, 0.5);
  expectStep(
    at259,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1459,
    }),
    0,
  );
  const at260 = stepAt(at259.state, 0.36, 1460, 0.5);
  expectStep(
    at260,
    stateOf({ phase: "armed", anchorX: 0.36, anchorY: 0.5, since: 1460, lastTurn: 1, lastTurnAt: 1200, lastT: 1460 }),
    0,
  );

  // A 0.02 drift is still (< 0.03): the reference and the stillness clock stay put.
  const armed2 = armAt(0.5, 0.5, 3000);
  const turned2 = stepAt(armed2, 0.36, 3200, 0.5);
  const drift = stepAt(turned2.state, 0.38, 3233, 0.5);
  expectStep(
    drift,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 3200,
      stillSince: 3200,
      lastTurn: 1,
      lastTurnAt: 3200,
      lastT: 3233,
      dx: 0.38 - 0.36,
      dy: 0,
    }),
    0,
  );

  // At exactly 0.03 from the reference the hand counts as moved: new reference, new clock.
  // (0.39 - 0.36 = 0.030000000000000027 >= 0.03.)
  const moved = stepAt(drift.state, 0.39, 3260, 0.5);
  expectStep(
    moved,
    stateOf({
      phase: "rearm",
      anchorX: 0.39,
      anchorY: 0.5,
      since: 3200,
      stillSince: 3260,
      lastTurn: 1,
      lastTurnAt: 3200,
      lastT: 3260,
    }),
    0,
  );

  // 219 ms after the reset reference: rearmMs is not yet met even though the turn is 279 ms old.
  const notYet = stepAt(moved.state, 0.39, 3479, 0.5);
  expectStep(
    notYet,
    stateOf({
      phase: "rearm",
      anchorX: 0.39,
      anchorY: 0.5,
      since: 3200,
      stillSince: 3260,
      lastTurn: 1,
      lastTurnAt: 3200,
      lastT: 3479,
    }),
    0,
  );
  // 220 ms after the reset reference: both timers are satisfied -> armed at 0.39.
  const nowArmed = stepAt(notYet.state, 0.39, 3480, 0.5);
  expectStep(
    nowArmed,
    stateOf({ phase: "armed", anchorX: 0.39, anchorY: 0.5, since: 3480, lastTurn: 1, lastTurnAt: 3200, lastT: 3480 }),
    0,
  );

  // The Euclidean still test includes y: dx=0.021, dy=0.022 -> hypot = 0.03041 >= 0.03 -> moved.
  const armed3 = armAt(0.5, 0.5, 5000);
  const turned3 = stepAt(armed3, 0.36, 5200, 0.5);
  const xN = 0.36 + 0.021;
  const yN = 0.5 + 0.022;
  const nudged = stepAt(turned3.state, xN, 5233, yN);
  expectStep(
    nudged,
    stateOf({
      phase: "rearm",
      anchorX: xN,
      anchorY: yN,
      since: 5200,
      stillSince: 5233,
      lastTurn: 1,
      lastTurnAt: 5200,
      lastT: 5233,
    }),
    0,
  );
});

test("after rearming, consecutive turns in either direction each start from the new anchor", () => {
  const s0 = armAt(0.5, 0.5, 1000); // armed at 1140

  // First left swipe at 1160 -> +1; return right to 0.5 at 1200 (rearm resets to 0.5).
  const s1 = stepAt(s0, 0.36, 1160, 0.5);
  expectStep(
    s1,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 1160,
      stillSince: 1160,
      lastTurn: 1,
      lastTurnAt: 1160,
      lastT: 1160,
    }),
    1,
  );
  const back1 = stepAt(s1.state, 0.5, 1200, 0.5);
  expectStep(
    back1,
    stateOf({
      phase: "rearm",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 1160,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1160,
      lastT: 1200,
    }),
    0,
  );
  const armed2 = stepAt(back1.state, 0.5, 1460, 0.5);
  expectStep(
    armed2,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 1460, lastTurn: 1, lastTurnAt: 1160, lastT: 1460 }),
    0,
  );

  // Second left swipe from the re-established anchor at 0.5 -> +1 again.
  const s2 = stepAt(armed2.state, 0.36, 1500, 0.5);
  expectStep(
    s2,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 1500,
      stillSince: 1500,
      lastTurn: 1,
      lastTurnAt: 1500,
      lastT: 1500,
    }),
    1,
  );

  // Stay still at 0.36 for 260 ms -> armed at 0.36, then swipe right by 0.14 -> -1.
  const armed3 = stepAt(s2.state, 0.36, 1760, 0.5);
  expectStep(
    armed3,
    stateOf({ phase: "armed", anchorX: 0.36, anchorY: 0.5, since: 1760, lastTurn: 1, lastTurnAt: 1500, lastT: 1760 }),
    0,
  );
  const s3 = stepAt(armed3.state, 0.5, 1800, 0.5);
  expectStep(
    s3,
    stateOf({
      phase: "rearm",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 1800,
      stillSince: 1800,
      lastTurn: -1,
      lastTurnAt: 1800,
      lastT: 1800,
    }),
    -1,
  );

  // Stay still at 0.5 -> armed at 0.5, then another right swipe -> -1 again.
  const armed4 = stepAt(s3.state, 0.5, 2060, 0.5);
  expectStep(
    armed4,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 2060, lastTurn: -1, lastTurnAt: 1800, lastT: 2060 }),
    0,
  );
  const s4 = stepAt(armed4.state, 0.64, 2100, 0.5);
  expectStep(
    s4,
    stateOf({
      phase: "rearm",
      anchorX: 0.64,
      anchorY: 0.5,
      since: 2100,
      stillSince: 2100,
      lastTurn: -1,
      lastTurnAt: 2100,
      lastT: 2100,
    }),
    -1,
  );

  assert.deepEqual([s1.turn, s2.turn, s3.turn, s4.turn], [1, 1, -1, -1]);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// App-owned gate, resets and re-entry
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("inactive frames reset every phase to idle, emit no turn and leave the old snapshot untouched", () => {
  const idle = createPhotoSwipeState();
  const arming = stepAt(idle, 0.5, 1000).state;
  const armed = armAt(0.5, 0.5, 1000);
  const rearm = stepAt(armed, 0.36, 1200, 0.5).state;
  assert.deepEqual([idle.phase, arming.phase, armed.phase, rearm.phase], ["idle", "arming", "armed", "rearm"]);

  for (const state of [idle, arming, armed, rearm]) {
    const snapshot = { ...state };
    const garbageInactive = { active: false, x: NaN, y: Infinity, t: NaN };
    const r = stepPhotoSwipe(state, garbageInactive);
    expectStep(r, IDLE, 0);
    assert.notStrictEqual(r.state, state);
    assert.deepEqual(state, snapshot, "old snapshot untouched by a reset");

    const r2 = stepPhotoSwipe(state, inactiveFrame(9999));
    expectStep(r2, IDLE, 0);
    assert.deepEqual(state, snapshot);
  }

  // After a turn, a reset also clears the turn history.
  const afterTurn = stepPhotoSwipe(rearm, inactiveFrame(1233));
  expectStep(afterTurn, IDLE, 0);
});

test("only boolean true opens the gate: truthy values, missing active and non-object inputs are inactive", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const snapshot = { ...armed };
  const notActive = [undefined, null, false, 0, 1, -1, "true", "pinch", "false", {}, [], NaN];
  for (const active of notActive) {
    const input = { active, x: 0.36, y: 0.5, t: 1200 };
    const r = stepPhotoSwipe(armed, input);
    expectStep(r, IDLE, 0);
    assert.notStrictEqual(r.state, armed);
  }

  // Missing "active" and completely non-object inputs.
  for (const input of [
    { x: 0.36, y: 0.5, t: 1200 },
    null,
    undefined,
    0,
    1,
    "",
    "pinch",
    true,
    [],
    () => ({}),
  ]) {
    expectStep(stepPhotoSwipe(armed, input), IDLE, 0);
  }
  expectStep(stepPhotoSwipe(), IDLE, 0);
  expectStep(stepPhotoSwipe(null, null), IDLE, 0);
  assert.deepEqual(armed, snapshot, "none of these calls mutated the previous snapshot");
});

test("re-entering active after a reset starts from scratch: old anchor, timers and turn history are gone", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const turned = stepAt(armed, 0.36, 1200, 0.5);
  assert.equal(turned.turn, 1);

  // Eligibility closes (pinch released / photo closed / export / ...).
  const paused = stepPhotoSwipe(turned.state, inactiveFrame(1233));
  expectStep(paused, IDLE, 0);

  // New eligibility at a very different x: would be a 0.54 rightward jump from the old anchor,
  // but idle state means a fresh arming window at this pose instead.
  const back = stepAt(paused.state, 0.9, 5000, 0.5);
  expectStep(back, stateOf({ phase: "arming", anchorX: 0.9, anchorY: 0.5, since: 5000, lastT: 5000 }), 0);
  assert.equal(back.state.lastTurn, 0);
  assert.equal(back.state.lastTurnAt, null);

  // A large jump while still arming is treated as opening drift, not as a swipe.
  const drift = stepAt(back.state, 0.55, 5139, 0.5);
  expectStep(drift, stateOf({ phase: "arming", anchorX: 0.55, anchorY: 0.5, since: 5000, lastT: 5139 }), 0);
  const freshArmed = stepAt(drift.state, 0.55, 5140, 0.5);
  expectStep(freshArmed, stateOf({ phase: "armed", anchorX: 0.55, anchorY: 0.5, since: 5140, lastT: 5140 }), 0);

  // The new anchor is 0.55; a left stroke of 0.14 from here flips to the next photo.
  const swiped = stepAt(freshArmed.state, 0.41, 5160, 0.5);
  expectStep(
    swiped,
    stateOf({
      phase: "rearm",
      anchorX: 0.41,
      anchorY: 0.5,
      since: 5160,
      stillSince: 5160,
      lastTurn: 1,
      lastTurnAt: 5160,
      lastT: 5160,
    }),
    1,
  );
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Malformed snapshots, malformed samples, optional y, timestamps
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("null, primitive, partial, unknown-phase and inconsistent snapshots are read as idle without leaking fields", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const rearm = stepAt(armed, 0.36, 1200, 0.5).state;

  const badStates = [
    [null, "null"],
    [undefined, "undefined"],
    [0, "number 0"],
    [1, "number 1"],
    [-1, "number -1"],
    ["idle", "string"],
    [true, "boolean"],
    [Symbol("state"), "symbol"],
    [[], "array"],
    [() => {}, "function"],
    [{}, "empty object"],
    [{ phase: "idle" }, "partial idle"],
    [{ phase: "armed" }, "armed without fields"],
    [{ ...armed, phase: "swipe" }, "unknown phase"],
    [{ ...armed, phase: "IDLE" }, "wrong-case phase"],
    [{ ...armed, anchorX: NaN }, "NaN anchorX"],
    [{ ...armed, anchorY: Infinity }, "infinite anchorY"],
    [{ ...armed, anchorX: 1.2 }, "anchorX above 1"],
    [{ ...armed, anchorY: -0.01 }, "anchorY below 0"],
    [{ ...armed, since: 2000 }, "lastT before since"],
    [{ ...armed, lastT: null }, "missing lastT"],
    [{ ...armed, lastT: "1140" }, "string lastT"],
    [{ ...armed, lastTurn: 2 }, "invalid lastTurn"],
    [{ ...armed, lastTurn: 1, lastTurnAt: null }, "turn without timestamp"],
    [{ ...armed, lastTurn: 1, lastTurnAt: 1300 }, "turn timestamp in the future"],
    [{ ...armed, lastTurn: 0, lastTurnAt: 1200 }, "timestamp without a turn"],
    [{ ...armed, stillSince: 1140 }, "stillSince during armed"],
    [{ ...armed, dx: NaN }, "NaN dx"],
    [{ ...armed, dy: "0" }, "string dy"],
    [{ ...rearm, stillSince: null }, "rearm without stillSince"],
    [{ ...rearm, stillSince: 1100 }, "stillSince before since"],
    [{ ...rearm, stillSince: 1300 }, "stillSince in the future"],
    [{ ...rearm, lastTurnAt: null }, "rearm without lastTurnAt"],
  ];

  // With a valid active sample at x=0.8 (0.3 right of the old anchor), any snapshot that was
  // mistakenly accepted as armed would emit -1. Every bad snapshot must instead start over.
  for (const [state, label] of badStates) {
    const r = stepPhotoSwipe(state, activeFrame(0.8, 4000, 0.6));
    assert.equal(r.turn, 0, `${label}: no turn from a malformed snapshot`);
    assert.equal(r.state.phase, "arming", `${label}: treated as idle -> arming`);
    assert.deepEqual(
      r.state,
      stateOf({ phase: "arming", anchorX: 0.8, anchorY: 0.6, since: 4000, lastT: 4000 }),
      `${label}: fresh session at the current pose`,
    );
    assert.deepEqual(Object.keys(r.state), STATE_KEYS);
  }

  // Unknown extra properties on an otherwise valid snapshot are dropped, not copied through.
  const heavyJunk = "x".repeat(5000);
  const stateWithJunk = { ...armed, junk: heavyJunk, anchorX2: 99, options: { distance: 0.01 } };
  const cleaned = stepAt(stateWithJunk, 0.5, 1200, 0.5);
  expectStep(cleaned, stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 1140, lastT: 1200 }), 0);
  assert.deepEqual(Object.keys(cleaned.state), STATE_KEYS);
  assert.equal("junk" in cleaned.state, false);
  assert.equal(stateWithJunk.junk, heavyJunk, "the caller's object was not modified");
  assert.ok(JSON.stringify(cleaned.state).length < 512);
});

test("malformed active samples (x, y, t) reset to idle and never turn, for every kind of bad value", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const snapshot = { ...armed };
  const symbol = Symbol("bad");

  const badXs = [
    undefined, null, NaN, Infinity, -Infinity, "0.36", "0.5", "", true, false, {}, [], 5n, symbol,
    0.36 - 1, 1.001, 2, 100, -0.0001,
  ];
  for (const x of badXs) {
    const r = stepPhotoSwipe(armed, { active: true, x, y: 0.5, t: 1200 });
    expectStep(r, IDLE, 0);
    assert.notStrictEqual(r.state, armed);
  }

  // These x values would be a full swipe if the bad y or bad t were ignored.
  const badYs = [NaN, Infinity, -Infinity, "0.5", "", true, false, {}, [], 5n, symbol, -0.001, 1.001, 2];
  for (const y of badYs) {
    const r = stepPhotoSwipe(armed, { active: true, x: 0.36, y, t: 1200 });
    expectStep(r, IDLE, 0);
  }
  const badTs = [undefined, null, NaN, Infinity, -Infinity, "1200", "", true, false, {}, [], 1200n, symbol];
  for (const t of badTs) {
    const r = stepPhotoSwipe(armed, { active: true, x: 0.36, y: 0.5, t });
    expectStep(r, IDLE, 0);
  }

  // A malformed first active frame is also just idle.
  expectStep(stepPhotoSwipe(createPhotoSwipeState(), { active: true, x: NaN, y: 0.5, t: 1000 }), IDLE, 0);
  expectStep(stepPhotoSwipe(createPhotoSwipeState(), { active: true, x: 0.5, y: 0.5 }), IDLE, 0);

  assert.deepEqual(armed, snapshot, "the valid previous snapshot was never mutated");
});

test("y is optional: omitting it or passing null falls back to the x axis only and preserves anchorY", () => {
  // No y during arming: anchorY stays 0 and the x swipe still works.
  const a = stepPhotoSwipe(createPhotoSwipeState(), { active: true, x: 0.8, t: 1000 });
  expectStep(a, stateOf({ phase: "arming", anchorX: 0.8, anchorY: 0, since: 1000, lastT: 1000 }), 0);
  const b = stepPhotoSwipe(a.state, { active: true, x: 0.8, t: 1140 });
  expectStep(b, stateOf({ phase: "armed", anchorX: 0.8, anchorY: 0, since: 1140, lastT: 1140 }), 0);
  const c = stepPhotoSwipe(b.state, { active: true, x: 0.66, t: 1200 });
  expectStep(
    c,
    stateOf({
      phase: "rearm",
      anchorX: 0.66,
      anchorY: 0,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1200,
    }),
    1,
  );

  // y:null behaves like an omitted y, and the previously learned anchorY is kept.
  const armed = armAt(0.5, 0.5, 2000);
  const withNullY = stepPhotoSwipe(armed, { active: true, x: 0.36, y: null, t: 2200 });
  expectStep(
    withNullY,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 2200,
      stillSince: 2200,
      lastTurn: 1,
      lastTurnAt: 2200,
      lastT: 2200,
    }),
    1,
  );

  // With y supplied, the same x displacement is rejected when the vertical component is too big.
  const armed2 = armAt(0.5, 0.5, 3000);
  const steep = stepAt(armed2, 0.36, 3200, 0.7); // dx=-0.14, dy=+0.2
  expectStep(
    steep,
    stateOf({
      phase: "armed",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 3140,
      lastT: 3200,
      dx: 0.36 - 0.5,
      dy: 0.7 - 0.5,
    }),
    0,
  );
});

test("a repeated timestamp is ignored: fresh snapshot, no time progress, no turn, no anchor change", () => {
  // Armed: a swipe-sized position at the same timestamp as the previous accepted sample is ignored.
  const armed = armAt(0.5, 0.5, 1000); // lastT = 1140
  const dup = stepAt(armed, 0.36, 1140, 0.5);
  expectStep(dup, armed, 0);
  assert.notStrictEqual(dup.state, armed, "even an ignored frame returns a fresh snapshot");
  const dupAgain = stepAt(dup.state, 0.9, 1140, 0.2);
  expectStep(dupAgain, armed, 0);
  const later = stepAt(dupAgain.state, 0.36, 1141, 0.5);
  expectStep(
    later,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 1141,
      stillSince: 1141,
      lastTurn: 1,
      lastTurnAt: 1141,
      lastT: 1141,
    }),
    1,
  );
});

test("duplicate timestamps during arming and rearm do not advance the clocks", () => {
  // Arming: the duplicate frame at t=1000 must not move the anchor or start any progress.
  const a = stepAt(createPhotoSwipeState(), 0.5, 1000, 0.5);
  const dup = stepAt(a.state, 0.9, 1000, 0.7);
  expectStep(dup, stateOf({ phase: "arming", anchorX: 0.5, anchorY: 0.5, since: 1000, lastT: 1000 }), 0);
  assert.notStrictEqual(dup.state, a.state);

  const at139 = stepAt(dup.state, 0.9, 1139, 0.7); // 139 ms since entry, anchor follows to 0.9/0.7
  expectStep(at139, stateOf({ phase: "arming", anchorX: 0.9, anchorY: 0.7, since: 1000, lastT: 1139 }), 0);
  const at140 = stepAt(at139.state, 0.9, 1140, 0.7);
  expectStep(at140, stateOf({ phase: "armed", anchorX: 0.9, anchorY: 0.7, since: 1140, lastT: 1140 }), 0);

  // Rearm: duplicated turn-time frames at another position are ignored; they must not re-seat the
  // stability reference or consume any of the 260 ms lockout.
  const turned = stepAt(at140.state, 0.76, 1200, 0.7);
  assert.equal(turned.turn, 1);
  const dupRearm = stepAt(turned.state, 0.2, 1200, 0.2);
  expectStep(dupRearm, turned.state, 0);
  assert.notStrictEqual(dupRearm.state, turned.state);

  const beforeCooldown = stepAt(dupRearm.state, 0.76, 1459, 0.7);
  expectStep(
    beforeCooldown,
    stateOf({
      phase: "rearm",
      anchorX: 0.76,
      anchorY: 0.7,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1459,
    }),
    0,
  );
  const armedAgain = stepAt(beforeCooldown.state, 0.76, 1460, 0.7);
  expectStep(
    armedAgain,
    stateOf({ phase: "armed", anchorX: 0.76, anchorY: 0.7, since: 1460, lastTurn: 1, lastTurnAt: 1200, lastT: 1460 }),
    0,
  );
});

test("a backwards timestamp resets to idle with no turn; the next increasing sample begins a new arming window", () => {
  const armed = armAt(0.5, 0.5, 1000); // lastT = 1140
  const snapshot = { ...armed };
  const backwards = stepAt(armed, 0.36, 1139, 0.5); // would otherwise be a perfect left swipe
  expectStep(backwards, IDLE, 0);
  assert.notStrictEqual(backwards.state, armed);
  assert.deepEqual(armed, snapshot);

  // No stale anchor survives: this is a fresh session at x=0.36, not a swipe from 0.5.
  const fresh = stepAt(backwards.state, 0.36, 1160, 0.5);
  expectStep(fresh, stateOf({ phase: "arming", anchorX: 0.36, anchorY: 0.5, since: 1160, lastT: 1160 }), 0);
  const almost = stepAt(fresh.state, 0.36, 1299, 0.5);
  expectStep(almost, stateOf({ phase: "arming", anchorX: 0.36, anchorY: 0.5, since: 1160, lastT: 1299 }), 0);
  const armedAgain = stepAt(almost.state, 0.36, 1300, 0.5);
  expectStep(armedAgain, stateOf({ phase: "armed", anchorX: 0.36, anchorY: 0.5, since: 1300, lastT: 1300 }), 0);
  const swipe = stepAt(armedAgain.state, 0.2, 1316, 0.5);
  expectStep(
    swipe,
    stateOf({
      phase: "rearm",
      anchorX: 0.2,
      anchorY: 0.5,
      since: 1316,
      stillSince: 1316,
      lastTurn: 1,
      lastTurnAt: 1316,
      lastT: 1316,
    }),
    1,
  );

  // The same rule applies in rearm: a rollback is a reset, not a way to reach an anchor.
  const armed2 = armAt(0.5, 0.5, 2000);
  const rearm = stepAt(armed2, 0.36, 2200, 0.5).state;
  expectStep(stepAt(rearm, 0.2, 2199, 0.5), IDLE, 0);
  expectStep(stepPhotoSwipe(rearm, inactiveFrame(2199)), IDLE, 0);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Options
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("custom timers: armMs=0 arms on the first frame; rearmMs and cooldownMs each bind independently", () => {
  // armMs: 0 -> the very first valid active frame is already armed.
  const immediateIn = stepPhotoSwipe(createPhotoSwipeState(), activeFrame(0.5, 1000, 0.5), { armMs: 0 });
  expectStep(immediateIn, stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 1000, lastT: 1000 }), 0);
  const immediateOut = stepAt(immediateIn.state, 0.36, 1016, 0.5, { armMs: 0 });
  expectStep(
    immediateOut,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 1016,
      stillSince: 1016,
      lastTurn: 1,
      lastTurnAt: 1016,
      lastT: 1016,
    }),
    1,
  );

  // A longer armMs keeps following the anchor for the whole window.
  const slowArm = { armMs: 300 };
  const fa = stepPhotoSwipe(createPhotoSwipeState(), activeFrame(0.9, 0, 0.5), slowArm);
  const fb = stepAt(fa.state, 0.3, 299, 0.5, slowArm);
  expectStep(fb, stateOf({ phase: "arming", anchorX: 0.3, anchorY: 0.5, since: 0, lastT: 299 }), 0);
  const fc = stepAt(fb.state, 0.3, 300, 0.5, slowArm);
  expectStep(fc, stateOf({ phase: "armed", anchorX: 0.3, anchorY: 0.5, since: 300, lastT: 300 }), 0);

  // rearmMs is the binding timer: rearmMs 300, cooldownMs 100.
  const slowRearm = { rearmMs: 300, cooldownMs: 100 };
  const a = armAt(0.5, 0.5, 1000, slowRearm); // armed at 1140
  const ta = stepAt(a, 0.36, 1200, 0.5, slowRearm);
  expectStep(
    ta,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1200,
    }),
    1,
  );
  const ta299 = stepAt(ta.state, 0.36, 1499, 0.5, slowRearm); // 299 ms still, 299 ms since turn
  expectStep(
    ta299,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1499,
    }),
    0,
  );
  const ta300 = stepAt(ta299.state, 0.36, 1500, 0.5, slowRearm);
  expectStep(
    ta300,
    stateOf({ phase: "armed", anchorX: 0.36, anchorY: 0.5, since: 1500, lastTurn: 1, lastTurnAt: 1200, lastT: 1500 }),
    0,
  );

  // cooldownMs is the binding timer: rearmMs 100, cooldownMs 300.
  const slowCooldown = { rearmMs: 100, cooldownMs: 300 };
  const b = armAt(0.5, 0.5, 2000, slowCooldown); // armed at 2140
  const tb = stepAt(b, 0.36, 2200, 0.5, slowCooldown);
  assert.equal(tb.turn, 1);
  const tb299 = stepAt(tb.state, 0.36, 2499, 0.5, slowCooldown);
  expectStep(
    tb299,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 2200,
      stillSince: 2200,
      lastTurn: 1,
      lastTurnAt: 2200,
      lastT: 2499,
    }),
    0,
  );
  const tb300 = stepAt(tb299.state, 0.36, 2500, 0.5, slowCooldown);
  expectStep(
    tb300,
    stateOf({ phase: "armed", anchorX: 0.36, anchorY: 0.5, since: 2500, lastTurn: 1, lastTurnAt: 2200, lastT: 2500 }),
    0,
  );
});

test("custom distance and stillTolerance override defaults per call without being stored", () => {
  // distance: 0.125 (exactly representable, unlike 0.14 in binary).
  const far = { distance: 0.125 };
  const armed = armAt(0.75, 0.4, 1000, far); // armed at 1140
  const below = stepAt(armed, 0.626, 1200, 0.4, far); // dx = -0.124
  expectStep(
    below,
    stateOf({ phase: "armed", anchorX: 0.75, anchorY: 0.4, since: 1140, lastT: 1200, dx: 0.626 - 0.75, dy: 0 }),
    0,
  );
  const at = stepAt(below.state, 0.625, 1233, 0.4, far); // dx = -0.125
  expectStep(
    at,
    stateOf({
      phase: "rearm",
      anchorX: 0.625,
      anchorY: 0.4,
      since: 1233,
      stillSince: 1233,
      lastTurn: 1,
      lastTurnAt: 1233,
      lastT: 1233,
    }),
    1,
  );

  // stillTolerance: 0.05 with 200 ms timers. A 0.04 shift still counts as still; 200 ms after
  // the turn the machine arms at the shifted pose.
  const tolerant = { stillTolerance: 0.05, rearmMs: 200, cooldownMs: 200 };
  const a = armAt(0.5, 0.5, 3000, tolerant); // armed at 3140
  const ta = stepAt(a, 0.36, 3200, 0.5, tolerant); // +1, stillSince = lastTurnAt = 3200
  assert.equal(ta.turn, 1);
  const shifted = stepAt(ta.state, 0.4, 3230, 0.5, tolerant); // 0.04 < 0.05: clock keeps running
  expectStep(
    shifted,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 3200,
      stillSince: 3200,
      lastTurn: 1,
      lastTurnAt: 3200,
      lastT: 3230,
      dx: 0.4 - 0.36,
      dy: 0,
    }),
    0,
  );
  const before200 = stepAt(shifted.state, 0.4, 3399, 0.5, tolerant);
  expectStep(
    before200,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 3200,
      stillSince: 3200,
      lastTurn: 1,
      lastTurnAt: 3200,
      lastT: 3399,
      dx: 0.4 - 0.36,
      dy: 0,
    }),
    0,
  );
  const at200 = stepAt(before200.state, 0.4, 3400, 0.5, tolerant);
  expectStep(
    at200,
    stateOf({ phase: "armed", anchorX: 0.4, anchorY: 0.5, since: 3400, lastTurn: 1, lastTurnAt: 3200, lastT: 3400 }),
    0,
  );

  // Under defaults, the same 0.04 shift would have reset the stillness reference at 3230.
  const b = armAt(0.5, 0.5, 5000);
  const tb = stepAt(b, 0.36, 5200, 0.5);
  assert.equal(tb.turn, 1);
  const resetUnderDefaults = stepAt(tb.state, 0.4, 5230, 0.5);
  expectStep(
    resetUnderDefaults,
    stateOf({
      phase: "rearm",
      anchorX: 0.4,
      anchorY: 0.5,
      since: 5200,
      stillSince: 5230,
      lastTurn: 1,
      lastTurnAt: 5200,
      lastT: 5230,
    }),
    0,
  );
});

test("invalid option overrides throw RangeError; null/omitted options use defaults and nothing is mutated", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const snapshot = { ...armed };

  for (const key of ["distance", "stillTolerance", "axisRatio"]) {
    for (const bad of [0, -0.1, NaN, Infinity, -Infinity, "0.2", null, {}, [], true]) {
      assert.throws(
        () => stepAt(armed, 0.36, 1200, 0.5, { [key]: bad }),
        RangeError,
        `${key} must be positive and finite (got ${String(bad)})`,
      );
    }
  }
  for (const key of ["armMs", "rearmMs", "cooldownMs"]) {
    for (const bad of [-1, -0.001, NaN, Infinity, -Infinity, "200", null, {}, [], true]) {
      assert.throws(
        () => stepAt(armed, 0.36, 1200, 0.5, { [key]: bad }),
        RangeError,
        `${key} must be non-negative and finite (got ${String(bad)})`,
      );
    }
  }
  // Invalid options are rejected even on an inactive frame.
  assert.throws(() => stepPhotoSwipe(armed, inactiveFrame(1200), { distance: -1 }), RangeError);

  // Zero is a legal timer override.
  for (const key of ["armMs", "rearmMs", "cooldownMs"]) {
    assert.doesNotThrow(() => stepPhotoSwipe(armed, inactiveFrame(0), { [key]: 0 }));
  }

  // Partial frozen options and a frozen snapshot: only the overridden distance applies.
  const frozenState = Object.freeze({ ...armed });
  const options = Object.freeze({ distance: 0.125 });
  const r = stepPhotoSwipe(frozenState, Object.freeze(activeFrame(0.375, 1200, 0.5)), options);
  expectStep(
    r,
    stateOf({
      phase: "rearm",
      anchorX: 0.375,
      anchorY: 0.5,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1200,
    }),
    1,
  );
  assert.deepEqual(options, { distance: 0.125 });
  assert.deepEqual(frozenState, snapshot);
  assert.deepEqual(PHOTO_SWIPE_DEFAULTS, DEFAULTS);

  // Options are per call: the next call without overrides uses the 0.14 default again, so the
  // same 0.125 displacement is below threshold and null options behave like omitted options.
  const armed2 = armAt(0.5, 0.5, 2000);
  const lenient = stepAt(armed2, 0.375, 2200, 0.5); // dx = -0.125
  expectStep(
    lenient,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 2140, lastT: 2200, dx: 0.375 - 0.5, dy: 0 }),
    0,
  );
  const nullOptions = stepPhotoSwipe(lenient.state, activeFrame(0.375, 2233, 0.5), null);
  expectStep(
    nullOptions,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.5, since: 2140, lastT: 2233, dx: 0.375 - 0.5, dy: 0 }),
    0,
  );
  const withDefault = stepAt(nullOptions.state, 0.36, 2266, 0.5);
  expectStep(
    withDefault,
    stateOf({
      phase: "rearm",
      anchorX: 0.36,
      anchorY: 0.5,
      since: 2266,
      stillSince: 2266,
      lastTurn: 1,
      lastTurnAt: 2266,
      lastT: 2266,
    }),
    1,
  );
  // Unknown option keys are ignored and never enter the state.
  const extraOptions = { distance: 0.125, marker: "x".repeat(2000) };
  const armed3 = armAt(0.75, 0.5, 7000, extraOptions);
  const withExtra = stepAt(armed3, 0.625, 7200, 0.5, extraOptions);
  assert.equal(withExtra.turn, 1);
  assert.equal(JSON.stringify(withExtra.state).includes("x".repeat(50)), false);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Purity, determinism, compact state, long sessions and fuzzing
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("purity: frozen inputs are never mutated, results are fresh and independently mutable", () => {
  const armed = armAt(0.75, 0.4, 1000);
  const frozenArmed = Object.freeze({ ...armed });
  const input = Object.freeze({ active: true, x: 0.625, y: 0.4, t: 1200 });
  const options = Object.freeze({ distance: 0.125 });
  const before = JSON.stringify(frozenArmed);
  const result = stepPhotoSwipe(frozenArmed, input, options);

  expectStep(
    result,
    stateOf({
      phase: "rearm",
      anchorX: 0.625,
      anchorY: 0.4,
      since: 1200,
      stillSince: 1200,
      lastTurn: 1,
      lastTurnAt: 1200,
      lastT: 1200,
    }),
    1,
  );
  assert.notStrictEqual(result.state, frozenArmed);
  assert.notStrictEqual(result.state, input);
  assert.notStrictEqual(result.state, options);
  assert.equal(JSON.stringify(frozenArmed), before);
  assert.deepEqual(input, { active: true, x: 0.625, y: 0.4, t: 1200 });
  assert.deepEqual(options, { distance: 0.125 });
  assert.deepEqual(PHOTO_SWIPE_DEFAULTS, DEFAULTS);

  // The returned snapshot is an ordinary mutable object owned by the caller.
  assert.equal(Object.isFrozen(result.state), false);
  result.state.anchorX = 0.123;
  result.state.phase = "idle";
  assert.equal(frozenArmed.anchorX, 0.75);
  assert.equal(frozenArmed.phase, "armed");
});

test("determinism: replaying the same inputs gives identical outputs; module state never leaks between runs", () => {
  const inputs = [
    activeFrame(0.7, 1000, 0.4),
    activeFrame(0.68, 1033, 0.41),
    activeFrame(0.66, 1080, 0.42),
    activeFrame(0.64, 1140, 0.42),
    activeFrame(0.56, 1200, 0.42),
    activeFrame(0.50, 1233, 0.42),
    activeFrame(0.50, 1400, 0.42),
    activeFrame(0.50, 1460, 0.42),
    activeFrame(0.58, 1500, 0.42),
    inactiveFrame(1533),
    activeFrame(0.3, 2000, 0.5),
    activeFrame(0.3, 2140, 0.5),
    activeFrame(0.16, 2200, 0.5),
  ];
  const runAll = () => {
    let s = createPhotoSwipeState();
    const out = [];
    for (const input of inputs) {
      const r = stepPhotoSwipe(s, input, { distance: 0.14 });
      out.push(r);
      s = r.state;
    }
    return out;
  };

  const first = runAll();
  // Unrelated work in between must not influence the next replay (there is no hidden state).
  const other = armAt(0.5, 0.5, 5000);
  stepAt(other, 0.36, 5200, 0.5);
  stepPhotoSwipe(null, activeFrame(0.2, 9000, 0.3));
  const second = runAll();
  assert.deepEqual(second, first);
  assert.notStrictEqual(second[0], first[0]);
  assert.notStrictEqual(first[0].state, first[1].state);
  assert.ok(first.some((r) => r.turn !== 0), "the replay sequence contains real turns");

  // A JSON-cloned snapshot behaves exactly like the original on the next frame.
  const armed = armAt(0.5, 0.5, 1000);
  const cloned = JSON.parse(JSON.stringify(armed));
  assert.deepEqual(cloned, armed);
  assert.deepEqual(stepAt(cloned, 0.36, 1200, 0.5), stepAt(armed, 0.36, 1200, 0.5));
});

test("state stays flat, small and JSON-safe in every phase, even when options carry large payloads", () => {
  const heavy = { distance: 0.125, marker: "x".repeat(10000) };
  const states = [];
  const record = (result, options) => {
    states.push(result.state);
    return result.state;
  };

  let s = createPhotoSwipeState();
  states.push(s);
  s = record(stepPhotoSwipe(s, activeFrame(0.75, 0, 0.4), heavy), heavy); // arming
  assert.equal(s.phase, "arming");
  s = record(stepAt(s, 0.75, 140, 0.4, heavy)); // armed
  assert.equal(s.phase, "armed");
  s = record(stepAt(s, 0.625, 200, 0.4, heavy)); // rearm (turn +1)
  assert.equal(s.phase, "rearm");
  s = record(stepAt(s, 0.7, 230, 0.4, heavy)); // rearm, reference moved
  assert.equal(s.phase, "rearm");
  s = record(stepAt(s, 0.7, 490, 0.4, heavy)); // armed again
  assert.equal(s.phase, "armed");
  s = record(stepPhotoSwipe(s, inactiveFrame(600), heavy)); // idle
  assert.equal(s.phase, "idle");

  for (const state of states) {
    assert.deepEqual(Object.keys(state), STATE_KEYS);
    assert.ok(JSON.stringify(state).length < 512, "state serialises to a small flat object");
    assert.deepEqual(JSON.parse(JSON.stringify(state)), state, "JSON round-trip is exact");
    for (const value of Object.values(state)) {
      assert.ok(value === null || ["string", "number"].includes(typeof value));
    }
    for (const key of ["anchorX", "anchorY", "since", "dx", "dy"]) {
      assert.ok(Number.isFinite(state[key]), `${key} is finite in every phase`);
    }
    assert.equal("marker" in state, false);
  }
  assert.equal(heavy.marker.length, 10000, "options were not mutated");
});

/** Build a deterministic mixed session: stationary jitter, deliberate strokes, gaps and garbage. */
function makeSessionFrames(count, seed) {
  const rand = mulberry32(seed);
  const frames = [];
  let t = 100;
  let x = 0.7;
  let y = 0.5;
  let dir = -1;
  let movingFrames = 0;
  for (let i = 0; i < count; i++) {
    t += 12 + Math.floor(rand() * 28); // ~26 ms per frame, strictly increasing
    const roll = rand();
    if (roll < 0.035) {
      frames.push({ active: false, x: 0.5, y: 0.5, t });
      movingFrames = 0;
      continue;
    }
    if (roll < 0.06) {
      // Malformed active frame: must behave like a gap, never like a turn.
      const kind = Math.floor(rand() * 3);
      frames.push({
        active: true,
        x: kind === 0 ? NaN : 0.5,
        y: kind === 1 ? Infinity : 0.5,
        t: kind === 2 ? "bad" : t,
      });
      movingFrames = 0;
      continue;
    }
    if (movingFrames > 0) {
      // Deliberate horizontal stroke: 0.035 per frame.
      x = Math.min(0.96, Math.max(0.04, x + dir * 0.035));
      y = Math.min(0.94, Math.max(0.06, y + (rand() - 0.5) * 0.006));
      movingFrames -= 1;
    } else if (rand() < 0.22) {
      dir = rand() < 0.5 ? -1 : 1;
      movingFrames = 5 + Math.floor(rand() * 4);
      x = Math.min(0.96, Math.max(0.04, x + dir * 0.035));
    } else {
      // Stationary jitter, with an occasional neutral vertical adjustment.
      x += (rand() - 0.5) * 0.012;
      y += (rand() - 0.5) * (rand() < 0.1 ? 0.12 : 0.012);
      x = Math.min(0.96, Math.max(0.04, x));
      y = Math.min(0.94, Math.max(0.06, y));
    }
    frames.push({ active: true, x, y, t });
  }
  return frames;
}

test("long deterministic session (4000 frames): canonical snapshots, consistent events, replayable", () => {
  const frames = makeSessionFrames(4000, 0x5eed1234);
  const runOnce = () => {
    let state = createPhotoSwipeState();
    const out = [];
    let turns = 0;
    for (const input of frames) {
      const before = JSON.stringify(state);
      const r = stepPhotoSwipe(state, input);

      assert.equal(JSON.stringify(state), before, "the previous snapshot is never mutated");
      assert.notStrictEqual(r.state, state);
      assert.deepEqual(Object.keys(r), ["state", "turn"]);
      assert.deepEqual(Object.keys(r.state), STATE_KEYS);
      assert.ok(PHASES.includes(r.state.phase));
      assert.ok(r.turn === -1 || r.turn === 0 || r.turn === 1);
      assert.ok(JSON.stringify(r.state).length < 512);
      assert.deepEqual(JSON.parse(JSON.stringify(r.state)), r.state);
      for (const key of ["anchorX", "anchorY", "since", "dx", "dy"]) {
        assert.ok(Number.isFinite(r.state[key]), `${key} stays finite`);
      }
      assert.ok(r.state.anchorX >= 0 && r.state.anchorX <= 1);
      assert.ok(r.state.anchorY >= 0 && r.state.anchorY <= 1);
      assert.ok(r.state.lastT === null || Number.isFinite(r.state.lastT));
      assert.ok(r.state.lastTurnAt === null || Number.isFinite(r.state.lastTurnAt));
      assert.ok(r.state.stillSince === null || Number.isFinite(r.state.stillSince));

      const validActive =
        input.active === true &&
        typeof input.x === "number" &&
        Number.isFinite(input.x) &&
        input.x >= 0 &&
        input.x <= 1 &&
        typeof input.y === "number" &&
        Number.isFinite(input.y) &&
        input.y >= 0 &&
        input.y <= 1 &&
        typeof input.t === "number" &&
        Number.isFinite(input.t);

      if (!validActive) {
        assert.equal(r.turn, 0);
        assert.deepEqual(r.state, IDLE);
      }
      if (r.state.phase === "idle") {
        assert.deepEqual(r.state, IDLE);
        assert.equal(r.turn, 0);
      }
      if (r.state.phase === "rearm") {
        assert.ok(Number.isFinite(r.state.stillSince));
        assert.equal(r.state.lastTurn === 1 || r.state.lastTurn === -1, true);
      }
      if (r.turn !== 0) {
        turns += 1;
        assert.equal(r.state.phase, "rearm");
        assert.equal(r.state.lastTurn, r.turn);
        assert.equal(r.state.lastTurnAt, input.t);
        assert.equal(r.state.anchorX, input.x);
        assert.equal(r.state.anchorY, input.y);
        assert.equal(r.state.lastT, input.t);
        assert.equal(r.state.since, input.t);
        assert.equal(r.state.stillSince, input.t);
        assert.equal(r.state.dx, 0);
        assert.equal(r.state.dy, 0);
      }
      state = r.state;
      out.push(r);
    }
    return { out, turns, finalState: state };
  };

  const first = runOnce();
  assert.ok(first.turns >= 8, `a busy 4000-frame session should contain turns (got ${first.turns})`);
  const second = runOnce();
  assert.equal(second.turns, first.turns);
  assert.deepEqual(second.out, first.out);
  assert.deepEqual(second.finalState, first.finalState);
});

test("garbage fuzz: arbitrary bad snapshots and inputs never throw and never emit a turn", () => {
  const rand = mulberry32(0xbadc0de);
  const armed = armAt(0.5, 0.5, 1000);
  const rearm = stepAt(armed, 0.36, 1200, 0.5).state;
  const badStates = [
    null, undefined, 0, 1, -1, "", "armed", true, false, [], {}, () => {}, Symbol("s"),
    { phase: "idle" }, { phase: "armed" }, { ...armed, phase: "nope" },
    { ...armed, anchorX: NaN }, { ...armed, lastT: "1140" }, { ...rearm, stillSince: null },
  ];
  const badInputs = [
    null, undefined, 0, 1, -1, "", "active", true, false, [], {}, () => {}, Symbol("i"),
    { active: true },
    { active: true, x: NaN, y: 0.5, t: 1000 },
    { active: true, x: 0.5, y: Infinity, t: 1000 },
    { active: true, x: 0.5, y: 0.5, t: undefined },
    { active: true, x: 2, y: 0.5, t: 1000 },
    { active: true, x: 0.5, y: 0.5, t: "1000" },
    { active: "true", x: 0.5, y: 0.5, t: 1000 },
    { active: 1, x: 0.5, y: 0.5, t: 1000 },
    { active: false, x: 0.5, y: 0.5, t: 1000 },
    { x: 0.5, y: 0.5, t: 1000 },
  ];

  for (let i = 0; i < 1500; i++) {
    const badState = badStates[Math.floor(rand() * badStates.length)];
    const badInput = badInputs[Math.floor(rand() * badInputs.length)];
    const r = stepPhotoSwipe(badState, badInput);
    assert.equal(r.turn, 0);
    assert.deepEqual(r.state, IDLE);
    assert.deepEqual(Object.keys(r.state), STATE_KEYS);
    assert.notStrictEqual(r.state, badState);
  }

  // Garbage state with a valid active frame is simply a fresh arming session, never a turn.
  for (const badState of badStates) {
    const r = stepPhotoSwipe(badState, activeFrame(0.36, 5000, 0.2));
    assert.equal(r.turn, 0);
    assert.equal(r.state.phase, "arming");
    assert.equal(r.state.anchorX, 0.36);
    assert.equal(r.state.anchorY, 0.2);
    assert.equal(r.state.since, 5000);
    assert.equal(r.state.lastT, 5000);
    assert.equal(r.state.lastTurn, 0);
    assert.equal(r.state.lastTurnAt, null);
    assert.deepEqual(Object.keys(r.state), STATE_KEYS);
  }
});
