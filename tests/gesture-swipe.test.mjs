// Run with: node --test tests/gesture-swipe.test.mjs
//
// Pure state-machine tests for js/gesture-swipe.js (v1.6: trajectory + speed-gated rearm).
// The module has no DOM, Three.js, timers or randomness, so it runs under plain Node exactly as it
// does in the browser. No browser, server or real camera/hand data is involved here: every
// threshold below is a synthetic, deterministic stream derived from geometry and frame-rate
// arithmetic (see the rationale in the module header), not a real-user tuning claim.
//
// Conventions used below:
//   - One "eligibility run" begins on the first valid frame with active:true and ends on any
//     frame with active !== true (or a resetting malformed frame / backwards clock).
//   - armAt(x, y, t) enters active at x/y/t and holds the hand still until the default 70 ms
//     arming window ends, so the returned state is "armed" at timestamp t + 70.
//   - All x/y/wristX/wristY values are mirrored, normalised view coordinates (x grows right).
//   - "px"/"py" (the confirmed pose) is the median of the last three buffered samples; distance
//     and axis-ratio decisions use (px, py), while velocity uses the newest raw sample against
//     the oldest sample of the recent (~80 ms) suffix.

import test from "node:test";
import assert from "node:assert/strict";

import {
  PHOTO_SWIPE_DEFAULTS,
  createPhotoSwipeState,
  stepPhotoSwipe,
} from "../js/gesture-swipe.js";

const DEFAULTS = {
  armMs: 70,
  distance: 0.085,
  stillTolerance: 0.03,
  rearmMs: 100,
  cooldownMs: 150,
  axisRatio: 1.5,
  windowMs: 360,
  minVelocity: 0.12,
  minConsistency: 0.6,
  stillSpeed: 0.08,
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
  velocity: 0,
  direction: 0,
  history: [],
};

const STATE_KEYS = Object.keys(IDLE);
const PHASES = ["idle", "arming", "armed", "rearm"];
const PALM_DECOY = Object.freeze({ x: 0.98, y: 0.02 });

/** Build a full expected state from idle defaults plus overrides (fresh history array). */
function stateOf(overrides) {
  return { ...IDLE, history: [], ...overrides };
}

/** A valid active tracking frame (palm x/y only, the v1.5 call shape). */
function activeFrame(x, t, y = 0.5) {
  return { active: true, x, y, t };
}

/** A valid active frame that carries filtered wrist coordinates plus deliberately different x/y. */
function wristFrameInput(wristX, t, wristY = 0.5) {
  return { active: true, ...PALM_DECOY, wristX, wristY, t };
}

/** An ineligible frame (open hand, no focus, released pinch, camera off, ...). */
function inactiveFrame(t = 4000) {
  return { active: false, x: 0.5, y: 0.5, t };
}

/** One step with a normalised active palm frame. */
function stepAt(state, x, t, y = 0.5, options) {
  return stepPhotoSwipe(state, activeFrame(x, t, y), options);
}

/** One step with wrist coordinates (palm x/y are deliberately unrelated decoys). */
function stepWrist(state, wristX, t, wristY = 0.5, options) {
  return stepPhotoSwipe(state, wristFrameInput(wristX, t, wristY), options);
}

/** Feed a list of {x?, y?, wristX?, wristY?, t} frames (defaults y = 0.5, active = true). */
function play(state, frames, options) {
  const events = [];
  const results = [];
  let current = state;
  for (const frame of frames) {
    const input = { active: true, ...frame };
    if (!("x" in input) && ("wristX" in input || "wristY" in input)) {
      // Wrist-driven frames still need a valid palm x/y (the app always sends them); use the
      // unrelated PALM_DECOY so any accidental palm-coordinate use is exposed by the assertions.
      input.x = PALM_DECOY.x;
      input.y = PALM_DECOY.y;
    }
    if (!("y" in input)) input.y = "wristY" in input ? PALM_DECOY.y : 0.5;
    const r = stepPhotoSwipe(current, input, options);
    results.push(r);
    if (r.turn !== 0) events.push({ t: input.t, turn: r.turn });
    current = r.state;
  }
  return { state: current, events, results };
}

/** Assert the exact `{ state, turn }` response, including the canonical state shape. */
function expectStep(result, expectedState, turn = 0) {
  assert.deepEqual(Object.keys(result), ["state", "turn"]);
  assert.deepEqual(Object.keys(result.state), STATE_KEYS);
  assert.deepEqual(result.state, expectedState);
  assert.equal(result.turn, turn);
}

/** Assert a canonical, JSON-safe state snapshot without prescribing every value. */
function assertCanonicalState(state) {
  assert.deepEqual(Object.keys(state), STATE_KEYS);
  assert.ok(PHASES.includes(state.phase));
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state, "JSON round-trip is exact");
  assert.equal(typeof state.velocity, "number");
  assert.equal(typeof state.direction, "number");
  assert.ok(Math.abs(state.velocity) <= 100000, "velocity is a sane finite value");
  assert.equal(state.direction, state.velocity > 0 ? 1 : state.velocity < 0 ? -1 : 0);
  assert.ok(Array.isArray(state.history));
  assert.equal(state.history.length % 3, 0);
  assert.ok(state.history.length <= 36, "at most 12 samples / 36 numbers");
  for (const value of state.history) assert.ok(typeof value === "number" && Number.isFinite(value));
  if (state.phase === "idle") {
    assert.deepEqual(state, IDLE);
    return;
  }
  assert.ok(state.lastT !== null && Number.isFinite(state.lastT));
  assert.ok(Number.isFinite(state.since) && state.since <= state.lastT);
  assert.ok(state.anchorX >= 0 && state.anchorX <= 1 && state.anchorY >= 0 && state.anchorY <= 1);
  assert.ok(Number.isFinite(state.dx) && Number.isFinite(state.dy));
  if (state.phase === "arming") {
    assert.equal(state.history.length, 0);
    assert.equal(state.stillSince, null);
  } else {
    assert.ok(state.history.length >= 3, "armed/rearm always carries at least one sample");
    let prior = -Infinity;
    for (let i = 0; i < state.history.length; i += 3) {
      const ht = state.history[i];
      const hx = state.history[i + 1];
      const hy = state.history[i + 2];
      assert.ok(Number.isFinite(ht) && ht > prior, "history timestamps strictly increase");
      assert.ok(hx >= 0 && hx <= 1 && hy >= 0 && hy <= 1);
      prior = ht;
    }
    assert.ok(state.history[0] >= state.since, "history never predates the phase");
    assert.equal(prior, state.lastT, "newest history timestamp is lastT");
    if (state.phase === "rearm") {
      assert.ok(state.stillSince === null || (state.stillSince >= state.since && state.stillSince <= state.lastT));
      assert.ok(state.lastTurn === 1 || state.lastTurn === -1);
    } else {
      assert.equal(state.stillSince, null);
    }
  }
  if (state.lastTurn === 0) assert.equal(state.lastTurnAt, null);
  else assert.ok(Number.isFinite(state.lastTurnAt) && state.lastTurnAt <= state.lastT);
}

/** Approximate numeric comparison for floating-point derived values. */
function close(actual, expected, epsilon = 1e-9, label = "value") {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${label}: expected ${actual} to be within ${epsilon} of ${expected}`,
  );
}

/**
 * Enter active at (x, y, t) and let the arming window finish with the hand still.
 * The returned state is "armed" at timestamp t + armMs, anchored at (x, y).
 */
function armAt(x = 0.5, y = 0.5, t = 1000, options) {
  const armMs = options?.armMs ?? DEFAULTS.armMs;
  const first = stepPhotoSwipe(createPhotoSwipeState(), activeFrame(x, t, y), options);
  assert.equal(first.turn, 0);
  if (armMs === 0) {
    assert.equal(first.state.phase, "armed");
    assert.deepEqual(first.state.history, [t, x, y]);
    return first.state;
  }
  assert.equal(first.state.phase, "arming");
  const second = stepPhotoSwipe(first.state, activeFrame(x, t + armMs, y), options);
  assert.equal(second.turn, 0);
  assert.equal(second.state.phase, "armed");
  assert.equal(second.state.anchorX, x);
  assert.equal(second.state.anchorY, y);
  assert.equal(second.state.since, t + armMs);
  assert.equal(second.state.lastT, t + armMs);
  assert.deepEqual(second.state.history, [t + armMs, x, y]);
  return second.state;
}

/** Arm using wrist coordinates; the palm x/y carried by every frame are PALM_DECOY. */
function armWristAt(wristX = 0.5, wristY = 0.5, t = 1000, options) {
  const armMs = options?.armMs ?? DEFAULTS.armMs;
  const first = stepPhotoSwipe(createPhotoSwipeState(), wristFrameInput(wristX, t, wristY), options);
  assert.equal(first.turn, 0);
  if (armMs === 0) {
    assert.equal(first.state.phase, "armed");
    return first.state;
  }
  const second = stepPhotoSwipe(first.state, wristFrameInput(wristX, t + armMs, wristY), options);
  assert.equal(second.turn, 0);
  assert.equal(second.state.phase, "armed");
  assert.deepEqual(second.state.history, [t + armMs, wristX, wristY]);
  return second.state;
}

/**
 * The standard left stroke used across rearm tests. Starting from armAt(0.5, 0.5, t0) (armed at
 * t0 + 70), four frames at t0 + 100/130/160/190 move .46 -> .42 -> .38 -> .38. Only the fourth
 * sample confirms px = .38 (dx = -.12 >= .085); the turn is emitted at t0 + 190 with velocity
 * (.38 - .46) / 90 ms = -.888... widths/s. The returned state is phase "rearm" at t0 + 190.
 */
function standardLeftTurn(options) {
  const t0 = 1000;
  const armed = armAt(0.5, 0.5, t0, options);
  const { state, events } = play(
    armed,
    [
      { x: 0.46, t: 1100 },
      { x: 0.42, t: 1130 },
      { x: 0.38, t: 1160 },
      { x: 0.38, t: 1190 },
    ],
    options,
  );
  assert.deepEqual(events, [{ t: 1190, turn: 1 }]);
  return state;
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
// Exports, defaults, canonical snapshot, first frame
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("exports: frozen v1.6 defaults keep the v1.5 option names, idle snapshots are fresh and canonical", () => {
  assert.deepEqual(PHOTO_SWIPE_DEFAULTS, DEFAULTS);
  assert.deepEqual(Object.keys(PHOTO_SWIPE_DEFAULTS), Object.keys(DEFAULTS));
  assert.equal(Object.isFrozen(PHOTO_SWIPE_DEFAULTS), true);

  // Tuning contract: all six v1.5 option keys survive; the four new keys are additive.
  for (const key of ["armMs", "distance", "stillTolerance", "rearmMs", "cooldownMs", "axisRatio"]) {
    assert.ok(key in PHOTO_SWIPE_DEFAULTS, `${key} must remain an option`);
  }
  for (const key of ["windowMs", "minVelocity", "minConsistency", "stillSpeed"]) {
    assert.ok(key in PHOTO_SWIPE_DEFAULTS, `${key} must exist`);
  }
  // Lower latency than v1.5 (armMs 140, distance 0.14, rearmMs 220, cooldownMs 260).
  assert.ok(DEFAULTS.armMs <= 100 && DEFAULTS.armMs >= 60);
  assert.ok(DEFAULTS.distance <= 0.105 && DEFAULTS.distance >= 0.075);
  assert.ok(DEFAULTS.distance < 0.14 && DEFAULTS.armMs < 140);
  assert.ok(DEFAULTS.rearmMs < 220 && DEFAULTS.cooldownMs < 260);
  // The hysteresis ordering is what makes one continuous slide flip at most once.
  assert.ok(DEFAULTS.stillSpeed < DEFAULTS.minVelocity);
  assert.equal(PHOTO_SWIPE_DEFAULTS.stillTolerance, 0.03, "old tolerance value is retained");

  const a = createPhotoSwipeState();
  const b = createPhotoSwipeState();
  assert.deepEqual(a, IDLE);
  assert.deepEqual(Object.keys(a), STATE_KEYS);
  assert.equal(Array.isArray(a), false);
  assert.notStrictEqual(a, b);
  assert.notStrictEqual(a.history, b.history, "idle history arrays are never shared");

  a.phase = "armed";
  a.history.push(1, 0.5, 0.5);
  a.lastTurn = 1;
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
  assert.notStrictEqual(result.state.history, before.history);
  assert.notStrictEqual(result.state, input);
  assert.deepEqual(before, IDLE, "the previous snapshot is untouched");
  assert.deepEqual(input, { active: true, x: 0.42, y: 0.71, t: 1000 });
  assert.deepEqual(Object.keys(result), ["state", "turn"]);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Arming window and wrist/palm coordinate source
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("arming: 70 ms of anchor-following, opening drift is free, then a fresh stroke turns once", () => {
  const t0 = 1000;
  const first = stepAt(createPhotoSwipeState(), 0.9, t0, 0.4);
  expectStep(first, stateOf({ phase: "arming", anchorX: 0.9, anchorY: 0.4, since: t0, lastT: t0 }));

  // Huge opening jumps while arming: the anchor follows, the history stays empty, no turn.
  const jump = stepAt(first.state, 0.6, t0 + 33, 0.45);
  expectStep(jump, stateOf({ phase: "arming", anchorX: 0.6, anchorY: 0.45, since: t0, lastT: t0 + 33 }));
  const drift = stepAt(jump.state, 0.5, t0 + 69, 0.5);
  expectStep(drift, stateOf({ phase: "arming", anchorX: 0.5, anchorY: 0.5, since: t0, lastT: t0 + 69 }));

  // Exactly armMs after entry: armed, anchored at the current pose, history starts here.
  const armed = stepAt(drift.state, 0.5, t0 + 70, 0.5);
  expectStep(
    armed,
    stateOf({
      phase: "armed",
      anchorX: 0.5,
      anchorY: 0.5,
      since: t0 + 70,
      lastT: t0 + 70,
      history: [t0 + 70, 0.5, 0.5],
    }),
    0,
  );

  // Opening travel from 0.9 to 0.5 was never charged: a fresh four-frame stroke from .5 flips.
  const stroke = [
    { x: 0.46, t: 1100 },
    { x: 0.42, t: 1130 },
    { x: 0.38, t: 1160 },
    { x: 0.38, t: 1190 },
  ];
  const { state, events, results } = play(armed.state, stroke);
  assert.deepEqual(events, [{ t: 1190, turn: 1 }]);
  assert.equal(results[0].state.dx, 0.46 - 0.5); // n = 2: raw confirmed pose, no decision yet
  assert.equal(results[1].state.dx, 0.46 - 0.5); // median(.5,.46,.42)
  assert.equal(results[2].state.dx, 0.42 - 0.5); // median(.46,.42,.38), just below .085
  assert.equal(results[3].turn, 1);
  assert.equal(state.phase, "rearm");
  assert.equal(state.anchorX, 0.38);
  assert.equal(state.anchorY, 0.5);
  assert.equal(state.since, 1190);
  assert.equal(state.stillSince, null);
  assert.equal(state.lastTurn, 1);
  assert.equal(state.lastTurnAt, 1190);
  assert.deepEqual(state.history, [1190, 0.38, 0.5]);
  assert.equal(state.velocity, ((0.38 - 0.46) / 90) * 1000);
  assert.equal(state.direction, -1);
});

test("arming: armMs=0 arms on the first frame; a longer custom armMs holds the anchor until its boundary", () => {
  const immediateIn = stepPhotoSwipe(createPhotoSwipeState(), activeFrame(0.5, 1000, 0.5), { armMs: 0 });
  expectStep(
    immediateIn,
    stateOf({
      phase: "armed",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 1000,
      lastT: 1000,
      history: [1000, 0.5, 0.5],
    }),
    0,
  );
  const immediateOut = stepAt(immediateIn.state, 0.45, 1040, 0.5, { armMs: 0 });
  assert.equal(immediateOut.turn, 0);
  const almost = stepAt(immediateOut.state, 0.40, 1080, 0.5, { armMs: 0 });
  assert.equal(almost.turn, 0, "third sample confirms px=.45 -> dx=-.05, still short");
  const done = stepAt(almost.state, 0.40, 1120, 0.5, { armMs: 0 });
  assert.equal(done.turn, 1);

  const slowArm = { armMs: 300 };
  const fa = stepPhotoSwipe(createPhotoSwipeState(), activeFrame(0.9, 0, 0.5), slowArm);
  const fb = stepAt(fa.state, 0.3, 299, 0.5, slowArm);
  expectStep(fb, stateOf({ phase: "arming", anchorX: 0.3, anchorY: 0.5, since: 0, lastT: 299 }), 0);
  const fc = stepAt(fb.state, 0.3, 300, 0.5, slowArm);
  expectStep(
    fc,
    stateOf({ phase: "armed", anchorX: 0.3, anchorY: 0.5, since: 300, lastT: 300, history: [300, 0.3, 0.5] }),
    0,
  );
});

test("wrist coordinates are preferred over palm x/y when wristX is present (stepAt-style palm motion is ignored)", () => {
  const armed = armWristAt(0.6, 0.5, 1000);
  assert.deepEqual(
    armed,
    stateOf({
      phase: "armed",
      anchorX: 0.6,
      anchorY: 0.5,
      since: 1070,
      lastT: 1070,
      history: [1070, 0.6, 0.5],
    }),
  );

  // Palm x/y stay at unrelated decoy values for every frame; only wristX moves (.6 -> .48).
  const frames = [
    { wristX: 0.56, wristY: 0.5, t: 1100 },
    { wristX: 0.52, wristY: 0.5, t: 1130 },
    { wristX: 0.48, wristY: 0.5, t: 1160 },
    { wristX: 0.48, wristY: 0.5, t: 1190 },
  ];
  const { state, events, results } = play(armed, frames);
  assert.deepEqual(events, [{ t: 1190, turn: 1 }]);
  assert.equal(results[2].state.dx, 0.52 - 0.6, "below threshold before the confirming fourth frame");
  expectStep(
    results[3],
    stateOf({
      phase: "rearm",
      anchorX: 0.48,
      anchorY: 0.5,
      since: 1190,
      stillSince: null,
      lastTurn: 1,
      lastTurnAt: 1190,
      lastT: 1190,
      dx: 0,
      dy: 0,
      velocity: ((0.48 - 0.56) / 90) * 1000,
      direction: -1,
      history: [1190, 0.48, 0.5],
    }),
    1,
  );
  assert.equal(state.phase, "rearm");

  // Wrist vertical motion with a motionless wristX never turns, even while palm x races left.
  const verticalArmed = armWristAt(0.5, 0.5, 2000);
  let vertical = verticalArmed;
  for (let k = 1; k <= 8; k++) {
    const r = stepPhotoSwipe(vertical, {
      active: true,
      x: 0.9 - 0.08 * k,
      y: 0.5,
      wristX: 0.5,
      wristY: 0.5 - 0.045 * k,
      t: 2070 + 30 * k,
    });
    assert.equal(r.turn, 0, `vertical wrist frame ${k} must not turn`);
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.5, "palm x never moves the wrist baseline");
    assert.equal(r.state.dx, 0);
    vertical = r.state;
  }
  assert.ok(vertical.anchorY < 0.31, "the vertical baseline followed the wrist down");
});

test("fallback: missing or null wristX uses palm x/y; wristY alone never switches the source", () => {
  // Classic v1.5 shape: no wrist fields at all. Jump to .41 and hold; confirmed dx = -.09.
  let state = armAt(0.5, 0.5, 1000);
  const legacy = play(state, [
    { x: 0.41, t: 1130 },
    { x: 0.41, t: 1160 },
  ]);
  assert.deepEqual(legacy.events, [{ t: 1160, turn: 1 }]);
  assert.equal(legacy.state.phase, "rearm");
  assert.equal(legacy.state.anchorX, 0.41);
  assert.equal(legacy.state.anchorY, 0.5);
  assert.equal(legacy.results[1].state.velocity, ((0.41 - 0.5) / 90) * 1000);

  // wristX: null + a valid but unrelated wristY: palm x/y is the source, wristY is ignored.
  let s = stepPhotoSwipe(createPhotoSwipeState(), {
    active: true,
    x: 0.5,
    y: 0.5,
    wristX: null,
    wristY: 0.99,
    t: 2000,
  }).state;
  assert.equal(s.phase, "arming");
  s = stepPhotoSwipe(s, { active: true, x: 0.5, y: 0.5, wristX: null, wristY: 0.99, t: 2070 }).state;
  assert.equal(s.phase, "armed");
  assert.equal(s.anchorY, 0.5);
  const fb1 = stepPhotoSwipe(s, { active: true, x: 0.41, y: 0.5, wristX: null, wristY: 0.99, t: 2100 });
  assert.equal(fb1.turn, 0);
  const fb2 = stepPhotoSwipe(fb1.state, { active: true, x: 0.41, y: 0.5, wristX: null, wristY: 0.99, t: 2130 });
  assert.equal(fb2.turn, 1, "palm x/y triggers even though wristY is 0.99");
  assert.equal(fb2.state.anchorX, 0.41);
  assert.equal(fb2.state.anchorY, 0.5);

  // wristX: undefined behaves like an omitted property (fallback, not a reset).
  const fb3 = stepPhotoSwipe(armAt(0.5, 0.5, 3000), {
    active: true,
    x: 0.41,
    y: 0.5,
    wristX: undefined,
    wristY: 0.99,
    t: 3140,
  });
  assert.equal(fb3.turn, 0);
  const fb4 = stepPhotoSwipe(fb3.state, { active: true, x: 0.41, y: 0.5, wristX: undefined, wristY: 0.99, t: 3170 });
  assert.equal(fb4.turn, 1);
});

test("wristX present without wristY: horizontal swipe works and vertical keeps the previous stored y", () => {
  let state = armWristAt(0.5, 0.5, 1000);
  const frames = [
    { wristX: 0.46, wristY: undefined, t: 1100 },
    { wristX: 0.42, wristY: undefined, t: 1130 },
    { wristX: 0.38, wristY: undefined, t: 1160 },
    { wristX: 0.38, wristY: undefined, t: 1190 },
  ];
  const { state: end, events, results } = play(state, frames);
  // Every frame keeps y = 0.5 (not 0, not palm 0.02), so there is no fake vertical component.
  for (const r of results) {
    assert.equal(r.state.anchorY, 0.5);
    assert.ok(r.state.history.filter((_, i) => i % 3 === 2).every((hy) => hy === 0.5));
  }
  assert.deepEqual(events, [{ t: 1190, turn: 1 }]);
  assert.equal(end.phase, "rearm");
  assert.equal(end.anchorX, 0.38);
  assert.equal(end.anchorY, 0.5);

  // First-ever frame with wristX only: there is no previous y, so it starts at 0.
  const first = stepPhotoSwipe(createPhotoSwipeState(), { active: true, x: 0.5, wristX: 0.6, t: 500 });
  expectStep(first, stateOf({ phase: "arming", anchorX: 0.6, anchorY: 0, since: 500, lastT: 500 }), 0);
  const second = stepPhotoSwipe(first.state, { active: true, x: 0.5, wristX: 0.6, t: 570 });
  assert.equal(second.state.phase, "armed");
  assert.equal(second.state.anchorY, 0);
  state = second.state;
  assert.equal(state.phase, "armed");
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Direction, distance threshold and axis ratio
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("direction and default distance: .08 raw below threshold never turns; .09+ confirms left +1 and right -1", () => {
  // Below threshold: eight .01 steps (.08 raw) then four hold frames. Confirmed dx peaks at -.08.
  const base = armAt(0.5, 0.5, 1000); // armed 1070
  const below = [];
  for (let k = 1; k <= 8; k++) below.push({ x: 0.5 - 0.01 * k, t: 1070 + 40 * k });
  for (let k = 9; k <= 12; k++) below.push({ x: 0.42, t: 1070 + 40 * k });
  const low = play(base, below);
  assert.deepEqual(low.events, []);
  assert.equal(low.state.phase, "armed");
  assert.equal(low.state.anchorX, 0.5, "anchor stays fixed below threshold");
  assert.equal(low.state.lastTurn, 0);
  assert.equal(low.state.lastTurnAt, null);
  close(low.state.dx, -0.08, 1e-12, "confirmed dx at .42");
  assert.equal(low.results[8].state.dx, 0.42 - 0.5);

  // At/above threshold: continue the same stream to .41 and hold. The turn fires on the second
  // .41 sample (t = 1470) once px = .41 confirms travel of .09 (>= .085).
  const above = [];
  for (let k = 1; k <= 9; k++) above.push({ x: 0.5 - 0.01 * k, t: 1070 + 40 * k });
  for (let k = 10; k <= 12; k++) above.push({ x: 0.41, t: 1070 + 40 * k });
  const high = play(base, above);
  assert.deepEqual(high.events, [{ t: 1470, turn: 1 }]);
  assert.equal(high.results[8].turn, 0);
  assert.equal(high.results[8].state.phase, "armed");
  assert.equal(high.results[8].state.dx, 0.42 - 0.5, "first .41 sample is only the unconfirmed newest sample");
  const turn = high.results[9];
  expectStep(
    turn,
    stateOf({
      phase: "rearm",
      anchorX: 0.41,
      anchorY: 0.5,
      since: 1470,
      stillSince: null,
      lastTurn: 1,
      lastTurnAt: 1470,
      lastT: 1470,
      velocity: ((0.41 - 0.42) / 80) * 1000,
      direction: -1,
      history: [1470, 0.41, 0.5],
    }),
    1,
  );
  assert.equal(high.results[10].turn, 0, "holding at the new rest pose in rearm never re-turns");
  assert.equal(high.results[11].turn, 0);

  // Rightward mirror from a fresh session: .08 raw never turns, .09 confirms previous (-1).
  const baseRight = armAt(0.5, 0.5, 2000); // armed 2070
  const rightLow = [];
  for (let k = 1; k <= 8; k++) rightLow.push({ x: 0.5 + 0.01 * k, t: 2070 + 40 * k });
  for (let k = 9; k <= 12; k++) rightLow.push({ x: 0.58, t: 2070 + 40 * k });
  const lowR = play(baseRight, rightLow);
  assert.deepEqual(lowR.events, []);
  assert.equal(lowR.state.phase, "armed");
  assert.equal(lowR.state.anchorX, 0.5);

  const rightHigh = [];
  for (let k = 1; k <= 9; k++) rightHigh.push({ x: 0.5 + 0.01 * k, t: 2070 + 40 * k });
  for (let k = 10; k <= 12; k++) rightHigh.push({ x: 0.59, t: 2070 + 40 * k });
  const highR = play(baseRight, rightHigh);
  assert.deepEqual(highR.events, [{ t: 2470, turn: -1 }]);
  const turnR = highR.results[9];
  expectStep(
    turnR,
    stateOf({
      phase: "rearm",
      anchorX: 0.59,
      anchorY: 0.5,
      since: 2470,
      stillSince: null,
      lastTurn: -1,
      lastTurnAt: 2470,
      lastT: 2470,
      velocity: ((0.59 - 0.58) / 80) * 1000,
      direction: 1,
      history: [2470, 0.59, 0.5],
    }),
    -1,
  );
});

test("distance boundary is inclusive: exact custom distance turns left +1 / right -1, 1e-9 short does not", () => {
  // distance 0.0625 is exactly representable in binary; anchors/targets below are too.
  const opts = { distance: 0.0625 };
  const epsilon = 1e-9;

  // Left, just short of the boundary: velocity/consistency pass, only distance fails.
  const armed = armAt(0.75, 0.5, 1000, opts); // armed 1070, anchor .75
  const shortX = 0.75 - 0.0625 + epsilon;
  const short = play(armed, [
    { x: shortX, t: 1200 },
    { x: shortX, t: 1230 },
  ], opts);
  assert.deepEqual(short.events, []);
  const s = short.results[1].state;
  assert.equal(s.phase, "armed");
  assert.equal(s.anchorX, 0.75);
  assert.equal(s.lastTurn, 0);
  assert.equal(s.dx, shortX - 0.75);
  assert.ok(Math.abs(s.dx) < 0.0625);
  close(s.velocity, ((shortX - 0.75) / 160) * 1000, 1e-9, "velocity passes while distance fails");
  assert.ok(Math.abs(s.velocity) >= DEFAULTS.minVelocity, "velocity clears the default minVelocity");

  // Left exactly at the boundary: turn +1 on the second sample at the target.
  const targetX = 0.75 - 0.0625; // 0.6875
  const left = play(armed, [
    { x: targetX, t: 1200 },
    { x: targetX, t: 1230 },
  ], opts);
  assert.deepEqual(left.events, [{ t: 1230, turn: 1 }]);
  expectStep(
    left.results[1],
    stateOf({
      phase: "rearm",
      anchorX: targetX,
      anchorY: 0.5,
      since: 1230,
      stillSince: null,
      lastTurn: 1,
      lastTurnAt: 1230,
      lastT: 1230,
      velocity: ((targetX - 0.75) / 160) * 1000,
      direction: -1,
      history: [1230, targetX, 0.5],
    }),
    1,
  );

  // Right just short: no turn, armed, anchor fixed.
  const armedR = armAt(0.25, 0.5, 2000, opts);
  const shortRX = 0.25 + 0.0625 - epsilon;
  const shortR = play(armedR, [
    { x: shortRX, t: 2200 },
    { x: shortRX, t: 2230 },
  ], opts);
  assert.deepEqual(shortR.events, []);
  assert.equal(shortR.state.phase, "armed");
  assert.equal(shortR.state.anchorX, 0.25);
  assert.equal(shortR.state.lastTurnAt, null);

  // Right exactly at the boundary: turn -1.
  const targetRX = 0.25 + 0.0625; // 0.3125
  const right = play(armedR, [
    { x: targetRX, t: 2200 },
    { x: targetRX, t: 2230 },
  ], opts);
  assert.deepEqual(right.events, [{ t: 2230, turn: -1 }]);
  expectStep(
    right.results[1],
    stateOf({
      phase: "rearm",
      anchorX: targetRX,
      anchorY: 0.5,
      since: 2230,
      stillSince: null,
      lastTurn: -1,
      lastTurnAt: 2230,
      lastT: 2230,
      velocity: ((targetRX - 0.25) / 160) * 1000,
      direction: 1,
      history: [2230, targetRX, 0.5],
    }),
    -1,
  );
});

test("axisRatio boundary: dx = 1.5*dy is accepted, a hair steeper stays ambiguous and never re-seats", () => {
  // Default axisRatio 1.5. Target dx = .15, dy = .10 exactly on the boundary (positive dy = -1).
  const a = armAt(0.6, 0.4, 1000);
  const onBoundary = play(a, [
    { x: 0.675, y: 0.45, t: 1200 },
    { x: 0.75, y: 0.5, t: 1240 },
    { x: 0.75, y: 0.5, t: 1280 },
  ]);
  assert.deepEqual(onBoundary.events, [{ t: 1280, turn: -1 }]);
  expectStep(
    onBoundary.results[2],
    stateOf({
      phase: "rearm",
      anchorX: 0.75,
      anchorY: 0.5,
      since: 1280,
      stillSince: null,
      lastTurn: -1,
      lastTurnAt: 1280,
      lastT: 1280,
      velocity: ((0.75 - 0.675) / 80) * 1000,
      direction: 1,
      history: [1280, 0.75, 0.5],
    }),
    -1,
  );
  assert.equal(onBoundary.results[1].state.phase, "armed");
  assert.equal(onBoundary.results[1].state.dx, 0.675 - 0.6);

  // Just beyond the ratio: dx = .15, dy = .10001 -> neither horizontal- nor vertical-dominant.
  const b = armAt(0.6, 0.4, 1000);
  const beyond = play(b, [
    { x: 0.675, y: 0.450005, t: 1200 },
    { x: 0.75, y: 0.50001, t: 1240 },
    { x: 0.75, y: 0.50001, t: 1280 },
    { x: 0.75, y: 0.50001, t: 1320 },
  ]);
  assert.deepEqual(beyond.events, []);
  const stuck = beyond.results[2].state;
  assert.equal(stuck.phase, "armed");
  assert.equal(stuck.anchorX, 0.6, "ambiguous diagonal keeps the baseline");
  assert.equal(stuck.anchorY, 0.4);
  close(stuck.dx, 0.15000000000000002, 1e-12, "dx at target");
  close(stuck.dy, 0.10001, 1e-12, "dy just beyond");
  assert.equal(beyond.results[3].state.phase, "armed");
  assert.equal(beyond.results[3].state.dx, stuck.dx);
  assert.equal(beyond.results[3].state.velocity, 0, "holding still cannot rescue the rejected diagonal");

  // The same dx=.15, dy=.10 is exactly on the default ratio boundary (accepted above) but is
  // rejected when axisRatio is overridden to 2: the override is what changes the outcome.
  const strictRatio = play(armAt(0.6, 0.4, 2000, { axisRatio: 2 }), [
    { x: 0.675, y: 0.45, t: 2200 },
    { x: 0.75, y: 0.5, t: 2240 },
    { x: 0.75, y: 0.5, t: 2280 },
  ], { axisRatio: 2 });
  assert.deepEqual(strictRatio.events, []);
  assert.equal(strictRatio.state.phase, "armed");
  assert.equal(strictRatio.state.anchorX, 0.6, "axisRatio 2 rejects the 3:2 diagonal");
  assert.equal(strictRatio.state.anchorY, 0.4);
});

test("axisRatio=2 with binary-exact steps: ratio 2 turns left once; a slightly steeper ratio never turns", () => {
  // Each frame moves dx = -.03125 (1/32) and dy = +0.015625 (1/64), ratio exactly 2.
  const opts = { axisRatio: 2 };
  const a = armAt(0.75, 0.25, 1000, opts);
  const framesAtBoundary = [];
  for (let k = 1; k <= 8; k++) {
    framesAtBoundary.push({ x: 0.75 - 0.03125 * k, y: 0.25 + 0.015625 * k, t: 1070 + 40 * k });
  }
  const boundary = play(a, framesAtBoundary, opts);
  // k=3 confirms k=2: dx=-.0625 too short. k=4 confirms k=3: dx=-.09375, dy=+.046875,
  // 2*dy = .09375 exactly -> accepted; velocity is (-.0625)/80ms = -.78125 widths/s.
  assert.deepEqual(boundary.events, [{ t: 1230, turn: 1 }]);
  const turn = boundary.results[3];
  expectStep(
    turn,
    stateOf({
      phase: "rearm",
      anchorX: 0.625,
      anchorY: 0.3125,
      since: 1230,
      stillSince: null,
      lastTurn: 1,
      lastTurnAt: 1230,
      lastT: 1230,
      velocity: ((0.625 - 0.6875) / 80) * 1000,
      direction: -1,
      history: [1230, 0.625, 0.3125],
    }),
    1,
  );
  assert.equal(boundary.results[2].turn, 0);
  assert.equal(boundary.results[2].state.dx, -0.0625);
  assert.equal(boundary.results[2].state.dy, 0.03125);
  assert.equal(boundary.state.phase, "rearm");
  assert.equal(boundary.state.lastTurnAt, 1230);

  // Slightly steeper (dy step .016, dx step -.03125): confirmed dx/dy = .09375/.048 < 2 and
  // dy/dx = .512 < 2 -> ambiguous forever, anchor never moves.
  const b = armAt(0.75, 0.25, 1000, opts);
  const steepFrames = [];
  for (let k = 1; k <= 8; k++) {
    steepFrames.push({ x: 0.75 - 0.03125 * k, y: 0.25 + 0.016 * k, t: 1070 + 40 * k });
  }
  const steep = play(b, steepFrames, opts);
  assert.deepEqual(steep.events, []);
  for (const r of steep.results) {
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.75);
    assert.equal(r.state.anchorY, 0.25);
  }
  assert.ok(steep.results[3].state.dx <= -0.09374 && steep.results[3].state.dx >= -0.09376);
  close(steep.results[3].state.dy, 0.048, 1e-12, "dy at k=4");
  assert.equal(steep.results[4].state.phase, "armed", "k=5 does not accidentally re-seat the anchor");
});

test("tilted strokes within the axis ratio work; a diagonal that stays outside it is neither a turn nor a re-seat", () => {
  // Linear left tilt: dx = -.025, dy = +.0125 per 40 ms frame (vertical component is half dx).
  const a = armAt(0.5, 0.5, 1000);
  const tiltFrames = [];
  for (let k = 1; k <= 6; k++) tiltFrames.push({ x: 0.5 - 0.025 * k, y: 0.5 + 0.0125 * k, t: 1070 + 40 * k });
  const tilt = play(a, tiltFrames);
  // k=5 confirms k=4: dx=-.10, dy=+.05 -> 1.5*dy=.075 <= .10; velocity (-.05)/80ms = -.625.
  assert.deepEqual(tilt.events, [{ t: 1270, turn: 1 }]);
  const turned = tilt.results[4];
  expectStep(
    turned,
    stateOf({
      phase: "rearm",
      anchorX: 0.375,
      anchorY: 0.5625,
      since: 1270,
      stillSince: null,
      lastTurn: 1,
      lastTurnAt: 1270,
      lastT: 1270,
      velocity: ((0.375 - 0.425) / 80) * 1000,
      direction: -1,
      history: [1270, 0.375, 0.5625],
    }),
    1,
  );
  // Ambiguous diagonal: dx = -.16, dy = +.12 from anchor (ratio 1.333 < 1.5, inverse .75 < 1.5).
  const b = armAt(0.5, 0.5, 2000);
  const diagFrames = [
    { x: 0.40, y: 0.58, t: 2130 },
    { x: 0.40, y: 0.58, t: 2160 },
    { x: 0.40, y: 0.58, t: 2190 },
    { x: 0.40, y: 0.58, t: 2220 },
  ];
  const diag = play(b, diagFrames);
  assert.deepEqual(diag.events, []);
  for (const r of diag.results) {
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.5, "ambiguous diagonal does not move the baseline");
    assert.equal(r.state.anchorY, 0.5);
  }
  close(diag.results[1].state.dx, -0.1, 1e-12, "dx after three samples");
  close(diag.results[1].state.dy, 0.08, 1e-12, "dy after three samples");
  assert.equal(diag.results[2].state.dx, diag.results[1].state.dx);
  assert.equal(diag.results[2].state.dy, diag.results[1].state.dy);
  assert.ok(Math.abs(diag.results[2].state.velocity) >= 0.12, "velocity passes; diagonal dominance rejects");
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Vertical moves and straight diagonals
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("vertical movement never turns and re-seats the baseline at the confirmed pose; a later horizontal stroke works", () => {
  const armed = armAt(0.5, 0.5, 1000); // armed at 1070, history [1070,.5,.5]

  // First upward sample: only two samples exist (n < 3), so no decision yet; raw dy is reported.
  const upFirst = stepAt(armed, 0.5, 1100, 0.2);
  expectStep(
    upFirst,
    stateOf({
      phase: "armed",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 1070,
      lastT: 1100,
      dx: 0,
      dy: -0.3,
      velocity: 0,
      direction: 0,
      history: [1070, 0.5, 0.5, 1100, 0.5, 0.2],
    }),
    0,
  );

  // Second upward sample: median y of (.5,.2,.2) = .2 -> clearly vertical -> re-seat at (.5,.2).
  const upSecond = stepAt(upFirst.state, 0.5, 1120, 0.2);
  expectStep(
    upSecond,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.2, since: 1070, lastT: 1120, history: [1120, 0.5, 0.2] }),
    0,
  );

  // Big downward move: again the first sample only collects, the second re-seats at (.5,.9).
  const downFirst = stepAt(upSecond.state, 0.5, 1160, 0.9);
  assert.equal(downFirst.turn, 0);
  assert.equal(downFirst.state.anchorY, 0.2);
  assert.equal(downFirst.state.dy, 0.7);
  const downSecond = stepAt(downFirst.state, 0.5, 1180, 0.9);
  expectStep(
    downSecond,
    stateOf({ phase: "armed", anchorX: 0.5, anchorY: 0.9, since: 1070, lastT: 1180, history: [1180, 0.5, 0.9] }),
    0,
  );

  // Horizontal stroke at the new height, dt 30 ms: .44 -> .41 -> .38. At .38, px = .41 gives
  // dx = -.09 (>= .085), dy = 0; velocity = (.38 - .5) / 90ms = -1.333... widths/s.
  const stroke = play(downSecond.state, [
    { x: 0.44, y: 0.9, t: 1210 },
    { x: 0.41, y: 0.9, t: 1240 },
    { x: 0.38, y: 0.9, t: 1270 },
  ]);
  assert.deepEqual(stroke.events, [{ t: 1270, turn: 1 }]);
  expectStep(
    stroke.results[2],
    stateOf({
      phase: "rearm",
      anchorX: 0.38,
      anchorY: 0.9,
      since: 1270,
      stillSince: null,
      lastTurn: 1,
      lastTurnAt: 1270,
      lastT: 1270,
      velocity: ((0.38 - 0.5) / 90) * 1000,
      direction: -1,
      history: [1270, 0.38, 0.9],
    }),
    1,
  );
});

test("straight 45-degree paths never turn: equal dx/dy stays ambiguous, a steeper path re-seats repeatedly", () => {
  // 45 degrees: dx = -.02, dy = +.02 per 30 ms frame. Neither axis ever dominates by 1.5x.
  let state = armAt(0.8, 0.2, 1000); // armed 1070
  for (let k = 1; k <= 22; k++) {
    const x = 0.8 - 0.02 * k;
    const y = 0.2 + 0.02 * k;
    const t = 1070 + 30 * k;
    const r = stepAt(state, x, t, y);
    assert.equal(r.turn, 0, `45-degree step ${k} must not turn`);
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.8, "ambiguous 45-degree path keeps the anchor");
    assert.equal(r.state.anchorY, 0.2);
    if (k >= 2) {
      close(r.state.dx, -0.02 * (k - 1), 1e-9, `dx at step ${k}`);
      close(r.state.dy, 0.02 * (k - 1), 1e-9, `dy at step ${k}`);
    }
    assertCanonicalState(r.state);
    state = r.state;
  }
  assert.equal(state.lastT, 1070 + 30 * 22);
  assert.equal(state.history.length, 36, "history saturated at 12 samples");

  // Steeper path: dx = -.01, dy = +.04 per 30 ms frame. Every second frame confirms the previous
  // pose as vertical-dominant and re-seats the baseline there; no frame ever turns.
  state = armAt(0.6, 0.2, 5000); // armed at 5070
  for (let k = 1; k <= 10; k++) {
    const x = 0.6 - 0.01 * k;
    const y = 0.2 + 0.04 * k;
    const t = 5070 + 30 * k;
    const r = stepAt(state, x, t, y);
    assert.equal(r.turn, 0, `steep step ${k} must not turn`);
    assert.equal(r.state.phase, "armed");
    if (k % 2 === 0) {
      // Median of (pose k-2, pose k-1, pose k) = pose k-1; the re-seat uses that confirmed pose.
      const poseX = 0.6 - 0.01 * (k - 1);
      const poseY = 0.2 + 0.04 * (k - 1);
      expectStep(
        r,
        stateOf({
          phase: "armed",
          anchorX: poseX,
          anchorY: poseY,
          since: 5070,
          lastT: t,
          history: [t, poseX, poseY],
        }),
        0,
      );
    } else {
      assert.equal(r.state.history.length, 6, "odd steps are collecting samples since the re-seat");
    }
    state = r.state;
  }
  assert.equal(state.anchorX, 0.51);
  assert.equal(state.anchorY, 0.56);
  assert.deepEqual(state.history, [5370, 0.51, 0.56]);
});

test("a one-frame vertical or horizontal spike is absorbed by the three-sample median", () => {
  // Armed, seed with three stationary frames so any would-be decision has n >= 4.
  const armed = armAt(0.5, 0.5, 1000); // armed 1070, history [1070,.5,.5]
  const warm = play(armed, [
    { x: 0.5, y: 0.5, t: 1100 },
    { x: 0.5, y: 0.5, t: 1130 },
    { x: 0.5, y: 0.5, t: 1160 },
  ]);
  assert.deepEqual(warm.events, []);

  // Horizontal spike at t = 1190: raw x plunges to .25 for one frame. Confirmed px stays .5,
  // so there is no turn and no baseline movement; velocity reports the spike for that one frame.
  const spike = stepAt(warm.state, 0.25, 1190, 0.5);
  assert.equal(spike.turn, 0);
  assert.equal(spike.state.phase, "armed");
  assert.equal(spike.state.anchorX, 0.5);
  assert.equal(spike.state.dx, 0);
  const spikeVelocity = ((0.25 - 0.5) / 80) * 1000; // suffix oldest = t 1110? n=5, span>=80 -> t 1110? see below
  assert.ok(spike.state.velocity < -1, "raw spike shows in velocity, not in confirmed distance");
  assert.equal(spike.state.direction, -1);
  assert.ok(Number.isFinite(spike.state.velocity) && spikeVelocity < 0);

  // Return frame: confirmed px = median(.25,.5,.5)... wait last three raw are .25,.5 at previous
  // and .5 now -> median .5. No turn.
  const back = stepAt(spike.state, 0.5, 1220, 0.5);
  assert.equal(back.turn, 0);
  assert.equal(back.state.phase, "armed");
  assert.equal(back.state.anchorX, 0.5);
  assert.equal(back.state.dx, 0);

  // Vertical spike: jump y to .95 for one frame, then back; anchorY never moves.
  const vSpike = stepAt(back.state, 0.5, 1250, 0.95);
  assert.equal(vSpike.turn, 0);
  assert.equal(vSpike.state.anchorY, 0.5);
  const vBack = stepAt(vSpike.state, 0.5, 1280, 0.5);
  assert.equal(vBack.turn, 0);
  assert.equal(vBack.state.anchorY, 0.5);
  const vNext = stepAt(vBack.state, 0.5, 1310, 0.5);
  assert.equal(vNext.turn, 0);
  assert.equal(vNext.state.anchorY, 0.5);
  assert.equal(vNext.state.phase, "armed");

  // A second horizontal spike, this time at the very first sample after a fresh armed baseline
  // (n = 2, below the three-sample decision floor) and followed by a normal frame: still safe.
  const fresh = armAt(0.5, 0.5, 3000); // armed 3070
  const s1 = stepAt(fresh, 0.25, 3100, 0.5);
  assert.equal(s1.turn, 0);
  assert.equal(s1.state.phase, "armed");
  const s2 = stepAt(s1.state, 0.5, 3130, 0.5);
  assert.equal(s2.turn, 0);
  assert.equal(s2.state.phase, "armed");
  assert.equal(s2.state.anchorX, 0.5);
  assert.equal(s2.state.anchorY, 0.5);
  assert.equal(s2.state.dx, 0);

  // And a one-frame vertical spike on that first sample cannot re-seat the baseline either.
  const s3 = stepAt(fresh, 0.5, 3100, 0.95);
  assert.equal(s3.turn, 0);
  assert.equal(s3.state.phase, "armed");
  assert.equal(s3.state.anchorY, 0.5, "n<3 never re-seats on a single sample");
  const s4 = stepAt(s3.state, 0.5, 3130, 0.5);
  assert.equal(s4.turn, 0);
  assert.equal(s4.state.phase, "armed");
  assert.equal(s4.state.anchorY, 0.5);
  assert.equal(s4.state.dy, 0);
});

test("after a horizontal spike the inflated path blocks immediate swipes, then a genuine stroke works once the window clears", () => {
  const armed = armAt(0.5, 0.5, 1000);
  let state = armed;
  let t = 1070;
  // Seed, spike x to .25 at t=1190, return to .5 at t=1220.
  for (const [dt, x] of [[30, 0.5], [30, 0.5], [30, 0.5], [30, 0.25], [30, 0.5]]) {
    t += dt;
    const r = stepAt(state, x, t, 0.5);
    assert.equal(r.turn, 0, `spike sequence frame at ${t} must not turn`);
    state = r.state;
  }
  assert.equal(t, 1220);
  // Hold still until the spike (t=1190) is older than windowMs (t = 1580+).
  while (t < 1610) {
    t += 30;
    const r = stepAt(state, 0.5, t, 0.5);
    assert.equal(r.turn, 0);
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.5);
    state = r.state;
  }
  assert.equal(t, 1610);
  assert.ok(state.history[0] >= 1280, "spike has been pruned out of the trajectory");

  // Genuine left stroke: .46 -> .42 -> .38 -> .38 at 30 ms intervals. It turns on the 4th frame.
  const stroke = play(state, [
    { x: 0.46, t: 1640 },
    { x: 0.42, t: 1670 },
    { x: 0.38, t: 1700 },
    { x: 0.38, t: 1730 },
    { x: 0.36, t: 1760 },
  ]);
  assert.deepEqual(stroke.events, [{ t: 1730, turn: 1 }]);
  assert.equal(stroke.results[2].turn, 0, "px = .42 gives dx = -.08, below threshold");
  assert.equal(stroke.state.phase, "rearm");
  assert.equal(stroke.state.lastTurn, 1);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Slow swipes, jitter, direction consistency
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("slow default swipe: .5 view-widths/s from entry turns once at t = 280 ms; continuing at that speed never re-arms", () => {
  // x(t) = 0.8 - 0.0005*t, y = 0.5. Arming ends at t = 80 (first sample with t >= 70) at x = .76.
  // Confirmed px then lags one sample: dx reaches -.085 at the t = 280 sample (px = .67); the
  // t = 260 sample only confirms .68 (dx = -.08). Raw speed is .5 widths/s (>= .12).
  let state = createPhotoSwipeState();
  const turns = [];
  const resultsAt = {};
  for (let t = 0; t <= 500; t += 20) {
    const x = 0.8 - 0.0005 * t;
    const r = stepAt(state, x, t, 0.5);
    state = r.state;
    if (r.turn !== 0) turns.push({ turn: r.turn, t });
    resultsAt[t] = r;

    if (t === 0) {
      expectStep(r, stateOf({ phase: "arming", anchorX: x, anchorY: 0.5, since: 0, lastT: 0 }));
    }
    if (t === 60) {
      assert.equal(r.state.phase, "arming", "60 ms < armMs 70");
      assert.equal(r.turn, 0);
    }
    if (t === 80) {
      assert.equal(r.state.phase, "armed");
      assert.equal(r.state.anchorX, x);
      assert.equal(r.turn, 0);
      assert.deepEqual(r.state.history, [80, x, 0.5]);
    }
    if (t === 240) {
      // 0.08 raw travel since the anchor; confirmed px = x(220) = .69 -> dx = -.07 (below .085).
      assert.equal(r.state.phase, "armed");
      assert.equal(r.turn, 0);
      assert.ok(Math.abs(r.state.dx + 0.07) < 1e-12);
      assert.equal(r.state.anchorX, 0.76);
    }
    if (t === 260) {
      assert.equal(r.state.phase, "armed", "dx = -.08 is still below the default .085");
      assert.equal(r.turn, 0);
      assert.ok(Math.abs(r.state.dx + 0.08) < 1e-12);
    }
  }

  assert.deepEqual(turns, [{ turn: 1, t: 280 }]);
  const turn = resultsAt[280];
  assert.equal(turn.state.phase, "rearm");
  assert.equal(turn.state.anchorX, 0.8 - 0.0005 * 280); // raw pose at the turn
  assert.equal(turn.state.anchorY, 0.5);
  assert.equal(turn.state.since, 280);
  assert.equal(turn.state.stillSince, null);
  assert.equal(turn.state.lastTurn, 1);
  assert.equal(turn.state.lastTurnAt, 280);
  assert.ok(Math.abs(turn.state.velocity + 0.5) < 1e-12, "velocity is the true recent speed");
  assert.equal(turn.state.dx, 0);
  assert.equal(turn.state.dy, 0);

  assert.equal(state.phase, "rearm");
  assert.equal(state.lastTurn, 1);
  assert.equal(state.lastTurnAt, 280);
  assert.equal(state.stillSince, null, "still moving faster than stillSpeed -> never still");
  assert.ok(Math.abs(state.velocity + 0.5) < 1e-9);
  assert.ok(Math.abs(state.dx) < 1e-12 && Math.abs(state.dy) < 1e-12, "reference follows while moving");
  assert.equal(state.history.length, 36, "history is capped at 12 samples");
});

test("slow but deliberate .15 widths/s still turns once; ultra-slow .10 widths/s drift never turns until sped up", () => {
  // .15 widths/s -> .006 per 40 ms frame. Confirmed px lags one sample: dx = -.006*(k-1).
  // |dx| >= .085 first at k - 1 >= 14.166 -> k = 16 (t = 1070 + 640 = 1710).
  let state = armAt(0.5, 0.5, 1000);
  const slowTurns = [];
  for (let k = 1; k <= 50; k++) {
    const r = stepAt(state, 0.5 - 0.006 * k, 1070 + 40 * k, 0.5);
    state = r.state;
    if (r.turn !== 0) slowTurns.push({ k, t: 1070 + 40 * k, turn: r.turn });
  }
  assert.deepEqual(slowTurns, [{ k: 16, t: 1710, turn: 1 }]);
  assert.equal(state.phase, "rearm", "continuing .15/s > stillSpeed .08 never re-arms");
  assert.equal(state.stillSince, null);
  close(state.velocity, -0.15, 1e-9, "steady .15/s velocity");

  // Ultra-slow .10 widths/s -> .004 per 40 ms frame, still > distance in raw travel after 80
  // frames (.32 total) but always below minVelocity .12, so it never turns.
  state = armAt(0.5, 0.5, 1000);
  for (let k = 1; k <= 80; k++) {
    const r = stepAt(state, 0.5 - 0.004 * k, 1070 + 40 * k, 0.5);
    assert.equal(r.turn, 0, `ultra-slow drift frame ${k} must not turn`);
    state = r.state;
  }
  assert.equal(state.phase, "armed");
  assert.equal(state.anchorX, 0.5);
  assert.equal(state.lastTurn, 0);
  assert.equal(state.lastTurnAt, null);
  close(state.dx, -0.316, 1e-9, "plenty of sub-speed travel accumulated");
  close(state.velocity, -0.1, 1e-9, "but recent speed is only .10 widths/s");

  // Speeding up to .15/s (.006/frame) is recognized immediately: dx is already past distance
  // and now velocity/consistency confirm in the same direction.
  let fastTurn = null;
  for (let k = 81; k <= 90; k++) {
    const r = stepAt(state, 0.5 - 0.004 * 80 - 0.006 * (k - 80), 1070 + 40 * k, 0.5);
    state = r.state;
    if (r.turn !== 0) {
      fastTurn = { k, t: 1070 + 40 * k, turn: r.turn };
      break;
    }
  }
  assert.deepEqual(fastTurn, { k: 81, t: 4310, turn: 1 });
  assert.equal(state.phase, "rearm");
});

test("small horizontal jitter never turns and never moves the anchor", () => {
  const armed = armAt(0.5, 0.5, 1000); // armed 1070
  const xs = [0.52, 0.47, 0.53, 0.46, 0.55, 0.45, 0.54, 0.475, 0.525, 0.46, 0.55, 0.445, 0.55, 0.45, 0.54, 0.48, 0.52, 0.47, 0.53, 0.46];
  let state = armed;
  for (let i = 0; i < xs.length; i++) {
    const t = 1100 + 33 * i;
    const r = stepAt(state, xs[i], t, 0.5 + (i % 2 === 0 ? 0.004 : -0.004));
    assert.equal(r.turn, 0, `jitter sample ${i} must not turn`);
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.5);
    assert.equal(r.state.anchorY, 0.5);
    assert.equal(r.state.since, 1070);
    assert.equal(r.state.lastTurn, 0);
    assert.equal(r.state.lastTurnAt, null);
    assert.equal(r.state.lastT, t);
    assert.ok(Math.abs(r.state.dx) < 0.085);
    assertCanonicalState(r.state);
    state = r.state;
  }
  // Jitter never added up to travel: a real continuous stroke from the same anchor still turns
  // once, and only after enough clean motion has replaced the jittery samples in the window.
  assert.equal(state.lastT, 1100 + 33 * (xs.length - 1));
  const strokeFrames = [];
  for (let k = 1; k <= 22; k++) strokeFrames.push({ x: 0.49 - 0.018 * k, t: state.lastT + 33 * k });
  const stroke = play(state, strokeFrames);
  assert.deepEqual(stroke.events, [{ t: state.lastT + 33 * 9, turn: 1 }]);
  for (let k = 0; k < 8; k++) assert.equal(stroke.results[k].turn, 0, `post-jitter stroke frame ${k + 1}`);
  for (let k = 9; k < 22; k++) assert.equal(stroke.results[k].turn, 0, `no chained turn on frame ${k + 1}`);
  assert.equal(stroke.state.phase, "rearm");
  assert.equal(stroke.state.lastTurn, 1);
  assert.equal(stroke.state.lastTurnAt, state.lastT + 33 * 9);
});

test("direction consistency rejects large alternating oscillation even when confirmed displacement exceeds distance", () => {
  // Alternating .40 / .60 every 30 ms. Confirmed px reaches |dx| = .10 in both directions, and
  // raw velocity points with it, but net travel over the window is only 1/3 of the walked path.
  const armed = armAt(0.5, 0.5, 1000); // armed 1070
  const frames = [];
  for (let k = 1; k <= 26; k++) frames.push({ x: k % 2 === 1 ? 0.4 : 0.6, t: 1070 + 30 * k });
  const shake = play(armed, frames);
  assert.deepEqual(shake.events, []);
  for (const r of shake.results) {
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.5);
    assert.equal(r.state.anchorY, 0.5);
  }
  const extreme = shake.results[2].state; // raw .40 -> last three .40,.60,.40 -> px = .40
  close(extreme.dx, -0.1, 1e-12, "confirmed dx reaches -.10");
  close(extreme.dy, 0, 1e-12);
  assert.ok(extreme.velocity <= -1.1, "raw velocity points left and clears minVelocity");
  assert.equal(extreme.direction, -1);
  // Same sequence with dt = 20 ms (span 90 ms, still 3+ samples): still rejected on consistency.
  const fastShake = play(armed, Array.from({ length: 26 }, (_, i) => ({ x: (i + 1) % 2 === 1 ? 0.4 : 0.6, t: 1070 + 20 * (i + 1) })));
  assert.deepEqual(fastShake.events, []);
  assert.equal(fastShake.state.anchorX, 0.5);

  // A clean continuous left stroke from the same anchor (.40 - .02k every 30 ms) is accepted
  // once enough clean travel has replaced the oscillation in the window: confirmation px lags raw
  // by one frame, so it turns once on frame 11 (t = 2180). It never chains a second turn.
  const afterFrames = [];
  for (let k = 1; k <= 20; k++) afterFrames.push({ x: 0.40 - 0.02 * k, t: 1850 + 30 * k });
  const after = play(shake.state, afterFrames);
  assert.deepEqual(after.events, [{ t: 2180, turn: 1 }]);
  for (let k = 0; k < 10; k++) assert.equal(after.results[k].turn, 0, `consistency blocks stroke frame ${k + 1}`);
  for (let k = 10; k < 20; k++) assert.equal(after.results[k].turn, k === 10 ? 1 : 0);
  assert.equal(after.state.phase, "rearm");
  assert.equal(after.state.lastTurn, 1);
  assert.equal(after.state.lastTurnAt, 2180);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// One-shot turns, rearm, stillness and consecutive flips
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("one sustained movement turns exactly once even while continuing far past the threshold", () => {
  const armed = armAt(0.8, 0.5, 1000); // armed at 1070
  let state = armed;
  const events = [];
  for (let k = 1; k <= 35; k++) {
    const t = 1070 + 16 * k;
    const x = 0.8 - 0.02 * k; // .02 left every 16 ms = 1.25 view widths/s
    const r = stepAt(state, x, t, 0.5);
    state = r.state;
    if (r.turn !== 0) events.push({ turn: r.turn, t, x });
    if (k <= 5) {
      assert.equal(r.turn, 0, `step ${k}: below the confirmed threshold`);
      assert.equal(r.state.phase, "armed");
    }
    if (k > 6) assert.equal(r.turn, 0, `step ${k}: continuing left must not turn again`);
  }
  // k=6: px = median(.72,.70,.68) = .70 -> dx = -.10, velocity = (.68-.76)/80ms = -1.0/s.
  assert.deepEqual(events, [{ turn: 1, t: 1166, x: 0.68 }]);
  const finalX = 0.8 - 0.02 * 35;
  assert.equal(state.phase, "rearm");
  assert.equal(state.since, 1166);
  assert.equal(state.lastTurn, 1);
  assert.equal(state.lastTurnAt, 1166);
  assert.equal(state.lastT, 1070 + 16 * 35);
  assert.equal(state.stillSince, null, "still moving at 1.25 widths/s -> never still");
  assert.equal(state.dx, 0);
  assert.equal(state.dy, 0);
  assert.ok(Math.abs(state.velocity + 1.25) < 1e-9);
  assert.equal(state.direction, -1);
  close(state.anchorX, finalX + 0.02, 1e-12, "rearm reference follows the confirmed pose while moving: median of k=33..35");
  assert.equal(state.history.length, 36);
  assert.equal(state.history[state.history.length - 3], 1070 + 16 * 35);
  assert.equal(state.history[1], 0.8 - 0.02 * 24, "window/12-sample cap starts at k = 24");
});

test("after a turn, a fast immediate return to the comfort pose never flips back; only after slowing does rearm start there", () => {
  const turned = standardLeftTurn();
  const anchorAtTurn = 0.38;
  assert.equal(turned.phase, "rearm");
  assert.equal(turned.anchorX, anchorAtTurn);

  // Fast return to the right: .42, .46, .50, .54 at 30 ms intervals. No turn in any frame.
  let state = turned;
  const returnedFrames = [
    { x: 0.42, t: 1220 },
    { x: 0.46, t: 1250 },
    { x: 0.5, t: 1280 },
    { x: 0.54, t: 1310 },
  ];
  const returned = [];
  for (const frame of returnedFrames) {
    const r = stepAt(state, frame.x, frame.t, 0.5);
    returned.push(r);
    assert.equal(r.turn, 0, `fast return frame at ${frame.t} must not turn`);
    assert.equal(r.state.phase, "rearm");
    assert.equal(r.state.stillSince, null);
    assert.equal(r.state.lastTurn, 1);
    assert.equal(r.state.lastTurnAt, 1190);
    assert.ok(r.state.velocity > 0.8, "rightward speed far above stillSpeed");
    state = r.state;
  }
  assert.equal(state.phase, "rearm");
  close(state.anchorX, 0.50, 1e-12, "reference follows confirmed pose while returning: median(.46,.50,.54)=.50");

  // The hand arrives at .54 at t = 1310 but the ~80 ms velocity suffix still contains the
  // rightward travel at t = 1340 (.889/s) and t = 1370 (.444/s), so both frames stay "moving".
  const hold1340 = stepAt(state, 0.54, 1340, 0.5);
  assert.equal(hold1340.turn, 0);
  assert.equal(hold1340.state.phase, "rearm");
  assert.equal(hold1340.state.stillSince, null);
  assert.equal(hold1340.state.anchorX, 0.54);
  assert.ok(Math.abs(hold1340.state.velocity - 0.08 / 0.09) < 1e-12);
  const hold1370 = stepAt(hold1340.state, 0.54, 1370, 0.5);
  assert.equal(hold1370.turn, 0);
  assert.equal(hold1370.state.phase, "rearm");
  assert.equal(hold1370.state.stillSince, null);
  assert.ok(Math.abs(hold1370.state.velocity - 0.4444444444444444) < 1e-12);

  // t = 1400: the suffix [1310 .54, 1340 .54, 1370 .54, 1400 .54] has zero net speed. stillSince
  // is back-dated to the oldest sample of that low-speed suffix (1310), never before since.
  const still1 = stepAt(hold1370.state, 0.54, 1400, 0.5);
  expectStep(
    still1,
    stateOf({
      phase: "rearm",
      anchorX: 0.54,
      anchorY: 0.5,
      since: 1190,
      stillSince: 1310,
      lastTurn: 1,
      lastTurnAt: 1190,
      lastT: 1400,
      velocity: 0,
      direction: 0,
      history: [
        1190, 0.38, 0.5, 1220, 0.42, 0.5, 1250, 0.46, 0.5, 1280, 0.5, 0.5,
        1310, 0.54, 0.5, 1340, 0.54, 0.5, 1370, 0.54, 0.5, 1400, 0.54, 0.5,
      ],
    }),
    0,
  );
  // t = 1409: 219 ms since the turn, 99 ms since the back-dated stillSince -> rearmMs (100) not met.
  const beforeRearm = stepAt(still1.state, 0.54, 1409, 0.5);
  assert.equal(beforeRearm.turn, 0);
  assert.equal(beforeRearm.state.phase, "rearm");
  assert.equal(beforeRearm.state.stillSince, 1310);
  // t = 1410: 220 ms since the turn, 100 ms since stillSince, cooldown (150) satisfied -> armed.
  const rearmed = stepAt(beforeRearm.state, 0.54, 1410, 0.5);
  expectStep(
    rearmed,
    stateOf({
      phase: "armed",
      anchorX: 0.54,
      anchorY: 0.5,
      since: 1410,
      stillSince: null,
      lastTurn: 1,
      lastTurnAt: 1190,
      lastT: 1410,
      history: [1410, 0.54, 0.5],
    }),
    0,
  );

  // Next deliberate stroke is leftward again from .54 to .45: px = .45 at the second sample
  // gives dx = -.09 (>= .085); velocity = (.45 - .54) / 70 ms = -1.2857 widths/s -> turn +1.
  const nextLeft = play(rearmed.state, [
    { x: 0.45, t: 1450 },
    { x: 0.45, t: 1480 },
  ]);
  assert.deepEqual(nextLeft.events, [{ t: 1480, turn: 1 }]);
  assert.equal(nextLeft.state.lastTurn, 1);
  assert.equal(nextLeft.state.lastTurnAt, 1480);
  assert.equal(nextLeft.state.anchorX, 0.45);

  // From a fresh armed pose, a rightward stroke after rearm flips to previous (-1):
  const rightArmed = armAt(0.54, 0.5, 5000);
  const nextRight = play(rightArmed, [
    { x: 0.63, t: 5140 },
    { x: 0.63, t: 5170 },
  ]);
  assert.deepEqual(nextRight.events, [{ t: 5170, turn: -1 }]);
  assert.equal(nextRight.state.phase, "rearm");
});

test("rearm boundaries: a stopped hand re-arms exactly at cooldownMs (150 ms); stillSince starts back-dated", () => {
  const turned = standardLeftTurn(); // turn at 1190, anchor (.38,.5), stillSince null
  assert.equal(turned.phase, "rearm");
  assert.equal(turned.since, 1190);
  assert.equal(turned.stillSince, null);
  assert.equal(turned.lastTurn, 1);

  // First frame after the turn, hand already still at .38 (t = 1220, 30 ms later).
  const still = stepAt(turned, 0.38, 1220, 0.5);
  expectStep(
    still,
    stateOf({
      phase: "rearm",
      anchorX: 0.38,
      anchorY: 0.5,
      since: 1190,
      stillSince: 1190,
      lastTurn: 1,
      lastTurnAt: 1190,
      lastT: 1220,
      velocity: 0,
      history: [1190, 0.38, 0.5, 1220, 0.38, 0.5],
    }),
    0,
  );
  assert.equal(still.state.direction, 0);

  // t = 1289: 99 ms of stillness (< rearmMs 100), 99 ms since the turn (< cooldown 150).
  const early = stepAt(still.state, 0.38, 1289, 0.5);
  assert.equal(early.turn, 0);
  assert.equal(early.state.phase, "rearm");
  assert.equal(early.state.stillSince, 1190);
  assert.equal(early.state.anchorX, 0.38);
  assert.equal(early.state.velocity, 0);
  assert.deepEqual(early.state.history, [1190, 0.38, 0.5, 1220, 0.38, 0.5, 1289, 0.38, 0.5]);

  // t = 1290: stillness reaches 100 ms (rearmMs met) but the turn is only 100 ms old (< 150).
  const rearmMsMet = stepAt(early.state, 0.38, 1290, 0.5);
  assert.equal(rearmMsMet.turn, 0);
  assert.equal(rearmMsMet.state.phase, "rearm");
  assert.equal(rearmMsMet.state.since, 1190);
  assert.equal(rearmMsMet.state.stillSince, 1190);
  assert.equal(rearmMsMet.state.lastTurn, 1);

  // t = 1339: 149 ms since the turn -> still one millisecond short of cooldown.
  const oneShort = stepAt(rearmMsMet.state, 0.38, 1339, 0.5);
  assert.equal(oneShort.turn, 0);
  assert.equal(oneShort.state.phase, "rearm");
  assert.equal(oneShort.state.stillSince, 1190);

  // t = 1340: 150 ms since the turn and 150 ms of stillness -> armed at the confirmed pose.
  const rearmed = stepAt(oneShort.state, 0.38, 1340, 0.5);
  expectStep(
    rearmed,
    stateOf({
      phase: "armed",
      anchorX: 0.38,
      anchorY: 0.5,
      since: 1340,
      stillSince: null,
      lastTurn: 1,
      lastTurnAt: 1190,
      lastT: 1340,
      velocity: 0,
      direction: 0,
      history: [1340, 0.38, 0.5],
    }),
    0,
  );
  // lastTurn persists into the new armed phase until the next turn.
  assert.equal(rearmed.state.lastTurn, 1);
  assert.equal(rearmed.state.lastTurnAt, 1190);

  // Consecutive flip: from the new anchor .38, left to .29 (jump, then hold) turns +1.
  const next = play(rearmed.state, [
    { x: 0.29, t: 1370 },
    { x: 0.29, t: 1400 },
  ]);
  assert.deepEqual(next.events, [{ t: 1400, turn: 1 }]);
  assert.equal(next.results[1].state.phase, "rearm");
  assert.equal(next.results[1].state.anchorX, 0.29);
  assert.equal(next.results[1].state.lastTurn, 1);
  assert.equal(next.results[1].state.lastTurnAt, 1400);
  close(next.results[1].state.velocity, -1.5, 1e-12, "(-.09) / 60 ms");
});

test("custom timers bind independently: rearmMs binds when cooldown is shorter, cooldownMs binds when rearm is shorter", () => {
  // Build the same turn at t = 1190 under custom options, then hold still at .38.
  const frames = [
    { x: 0.46, t: 1100 },
    { x: 0.42, t: 1130 },
    { x: 0.38, t: 1160 },
    { x: 0.38, t: 1190 },
    { x: 0.38, t: 1220 },
    { x: 0.38, t: 1289 },
    { x: 0.38, t: 1290 },
  ];

  // rearmMs 100 binds when cooldownMs is only 50 (the turn is already 99 ms old at t = 1289).
  const rearmBinds = { rearmMs: 100, cooldownMs: 50 };
  const a = play(armAt(0.5, 0.5, 1000, rearmBinds), frames, rearmBinds);
  assert.deepEqual(a.events, [{ t: 1190, turn: 1 }]);
  assert.equal(a.results[4].state.phase, "rearm"); // t=1220
  assert.equal(a.results[5].state.phase, "rearm"); // t=1289: stillSince elapsed 99 < 100
  assert.equal(a.results[5].state.stillSince, 1190);
  assert.equal(a.results[6].state.phase, "armed"); // t=1290: elapsed 100 and cooldown 100 >= 50
  assert.equal(a.results[6].state.since, 1290);
  assert.equal(a.results[6].state.anchorX, 0.38);
  assert.equal(a.results[6].state.lastTurnAt, 1190);

  // cooldownMs 150 binds when rearmMs is only 50: at t=1289 stillSince elapsed 99 >= 50, but
  // the turn is only 99 ms old < 150; t=1290 also only 100 ms since the turn.
  const cooldownBinds = { rearmMs: 50, cooldownMs: 150 };
  const extra = [...frames, { x: 0.38, t: 1339 }, { x: 0.38, t: 1340 }];
  const b = play(armAt(0.5, 0.5, 1000, cooldownBinds), extra, cooldownBinds);
  assert.deepEqual(b.events, [{ t: 1190, turn: 1 }]);
  assert.equal(b.results[6].state.phase, "rearm"); // t=1290: only 100 ms since the turn
  assert.equal(b.results[7].state.phase, "rearm"); // t=1339: 149 ms since the turn
  assert.equal(b.results[7].state.stillSince, 1190);
  assert.equal(b.results[8].state.phase, "armed"); // t=1340: 150 ms since the turn
  assert.equal(b.results[8].state.since, 1340);

  // Zero timers remove only the duration requirements, not the speed gate: a hand still moving
  // at the next frame stays in rearm; a hand already resting re-arms at that next frame.
  const zero = { rearmMs: 0, cooldownMs: 0 };
  const turnedZero = standardLeftTurn(); // turn at 1190, anchor (.38,.5)
  const moving = stepAt(turnedZero, 0.37, 1230, 0.5, zero);
  assert.equal(moving.turn, 0);
  assert.equal(moving.state.phase, "rearm", "moving faster than stillSpeed cannot re-arm even with zero timers");
  assert.equal(moving.state.stillSince, null);
  close(moving.state.velocity, -0.25, 1e-12, "0.01 / 40 ms = .25 widths/s");
  const resting = stepAt(turnedZero, 0.38, 1230, 0.5, zero);
  assert.equal(resting.turn, 0);
  assert.equal(resting.state.phase, "armed");
  assert.equal(resting.state.since, 1230);
  assert.equal(resting.state.anchorX, 0.38);
});

test("stillSpeed gate: motion above the speed threshold never re-arms; motion at or below it re-arms (custom thresholds)", () => {
  const turned = standardLeftTurn();
  // Move right at a constant .3125 view-widths/s (.0125 per 40 ms) after the turn.
  const optsStrict = { stillSpeed: 0.3, minVelocity: 0.5, rearmMs: 100, cooldownMs: 150 };
  const movingFrames = [];
  for (let k = 1; k <= 8; k++) movingFrames.push({ x: 0.38 + 0.0125 * k, t: 1190 + 40 * k });
  const strict = play(turned, movingFrames, optsStrict);
  assert.deepEqual(strict.events, []);
  for (const r of strict.results) {
    assert.equal(r.state.phase, "rearm", "speed .3125 > stillSpeed .3 -> never still");
    assert.equal(r.state.stillSince, null);
    assert.equal(r.state.lastTurn, 1);
    assert.equal(r.state.lastTurnAt, 1190);
    close(r.state.velocity, 0.3125, 1e-9, "steady speed");
  }
  assert.ok(strict.state.anchorX > 0.46, "reference follows the confirmed pose while moving");

  // Same movement with stillSpeed .32 (and minVelocity .5): now it is <= stillSpeed, stillness
  // starts back-dated at the turn (suffix spans the turn sample and the first moving sample),
  // so rearm completes when cooldown is reached at t = 1350 (4 frames after the turn).
  const optsLoose = { stillSpeed: 0.32, minVelocity: 0.5, rearmMs: 100, cooldownMs: 150 };
  const loose = play(turned, movingFrames, optsLoose);
  assert.deepEqual(loose.events, []);
  assert.equal(loose.results[0].state.phase, "rearm"); // t=1230
  assert.equal(loose.results[0].state.stillSince, 1190);
  assert.equal(loose.results[1].state.phase, "rearm"); // t=1270
  assert.equal(loose.results[2].state.phase, "rearm"); // t=1310: cooldown only 120 ms
  assert.equal(loose.results[3].state.phase, "armed"); // t=1350: 160 ms since turn, 160 since stillSince
  assert.equal(loose.results[3].state.since, 1350);
  assert.equal(loose.results[3].state.lastTurn, 1);
  assert.equal(loose.results[3].state.lastTurnAt, 1190);
  close(loose.results[3].state.anchorX, 0.38 + 0.0125 * 3, 1e-12, "confirmed pose at the transition");
  // The hand drifts only .3125 < minVelocity .5 after rearming, so no turn follows.
  assert.equal(loose.state.phase, "armed");
  assert.equal(loose.state.lastTurnAt, 1190);
});

test("stillTolerance is only a drift guard during slow stillness: >= .03 drift resets the reference and stillness clock", () => {
  const turned = standardLeftTurn();
  // Custom pair keeps the rearm phase open long enough while a slow (.125 widths/s) rightward
  // drift continues: stillSpeed .25 accepts it as slow, minVelocity .5 means it cannot turn,
  // cooldownMs 400 delays rearming past the drift.
  const opts = { stillSpeed: 0.25, minVelocity: 0.5, rearmMs: 100, cooldownMs: 400 };
  const frames = [];
  for (let k = 1; k <= 12; k++) frames.push({ x: 0.38 + 0.005 * k, t: 1190 + 40 * k });
  const run = play(turned, frames, opts);
  assert.deepEqual(run.events, []);
  // k=1 (t=1230): first low-speed observation. Confirmed px=.385 -> reference=.385, stillSince
  // back-dated to the turn sample (suffix = [turn .38, .385]).
  expectStep(
    run.results[0],
    stateOf({
      phase: "rearm",
      anchorX: 0.385,
      anchorY: 0.5,
      since: 1190,
      stillSince: 1190,
      lastTurn: 1,
      lastTurnAt: 1190,
      lastT: 1230,
      dx: 0,
      dy: 0,
      velocity: ((0.385 - 0.38) / 40) * 1000,
      direction: 1,
      history: [1190, 0.38, 0.5, 1230, 0.385, 0.5],
    }),
    0,
  );
  // k=3 (t=1310): px=.39 -> drift .005; k=4 (1350): px=.395 -> drift .01, but cooldown (160 ms)
  // is not yet met. (Drift stays below .03 for these frames.)
  assert.equal(run.results[2].state.phase, "rearm");
  close(run.results[2].state.dx, 0.005, 1e-12, "drift at k=3");
  assert.equal(run.results[3].state.phase, "rearm");
  close(run.results[3].state.dx, 0.01, 1e-12, "drift at k=4");
  assert.equal(run.results[3].state.stillSince, 1190);
  // k=7 (t=1470): px=.415? confirmed px = .38 + .005*(k-1) = .41 -> drift .025 < .03; clock kept.
  assert.equal(run.results[6].state.phase, "rearm");
  assert.equal(run.results[6].state.stillSince, 1190);
  close(run.results[6].state.dx, 0.025, 1e-12, "drift just under stillTolerance");
  // k=8 (t=1510): confirmed px = .415 -> drift .03 >= stillTolerance -> reference re-seats at
  // .415 and stillness clock restarts at t=1510 (not back-dated on a drift reset).
  expectStep(
    run.results[7],
    stateOf({
      phase: "rearm",
      anchorX: 0.38 + 0.005 * 7,
      anchorY: 0.5,
      since: 1190,
      stillSince: 1510,
      lastTurn: 1,
      lastTurnAt: 1190,
      lastT: 1510,
      dx: 0,
      dy: 0,
      velocity: ((0.38 + 0.005 * 8) - (0.38 + 0.005 * 6)) / 80 * 1000,
      direction: 1,
      history: run.results[7].state.history,
    }),
    0,
  );
  assert.equal(run.results[7].state.history.length, 27, "turn sample + k=1..8 = 9 samples (27 numbers)");
  // k=10 (t=1590): 400 ms since the turn (cooldown met) but only 80 ms of stillness since the
  // reset at 1510 (< rearmMs 100) -> still rearm.
  assert.equal(run.results[9].state.phase, "rearm");
  assert.equal(run.results[9].state.stillSince, 1510);
  assert.equal(run.results[9].state.lastT, 1590);
  // k=11 (t=1630): 120 ms of stillness, cooldown met -> armed at the confirmed pose .43.
  assert.equal(run.results[10].state.phase, "armed");
  assert.equal(run.results[10].state.since, 1630);
  assert.equal(run.results[10].state.anchorX, 0.43);
  assert.equal(run.results[10].state.anchorY, 0.5);
  assert.equal(run.results[10].state.stillSince, null);
  assert.equal(run.results[10].state.lastTurn, 1);
  assert.equal(run.results[10].state.lastTurnAt, 1190);

  // Contrast 1: with a looser stillSpeed .16 (and minVelocity .5 so the drift cannot turn), the
  // drift is below the speed gate every frame, so the spatial guard is what binds: drift stays
  // < .03 until k=8, but the 150 ms cooldown is already met at t=1350 (k=4) -> re-arms there.
  const looser = play(turned, frames, { stillSpeed: 0.16, minVelocity: 0.5, rearmMs: 100, cooldownMs: 150 });
  assert.equal(looser.events.length, 0);
  assert.equal(looser.results[3].state.phase, "armed"); // k=4, t=1350
  assert.equal(looser.results[3].state.since, 1350);
  close(looser.results[3].state.anchorX, 0.38 + 0.005 * 3, 1e-12, "rearmed at confirmed .395 while drifting slowly");

  // Contrast 2: under default stillSpeed .08 the same drift (.125/s) is faster than stillness,
  // so the hand is "moving" in rearm for the whole run and never re-arms or turns (velocity is
  // above minVelocity .12, but no turn can fire from rearm).
  const defaultDrift = play(turned, frames, undefined);
  assert.equal(defaultDrift.events.length, 0);
  assert.equal(defaultDrift.results[3].state.phase, "rearm");
  assert.equal(defaultDrift.results[3].state.stillSince, null);
  assert.equal(defaultDrift.state.phase, "rearm");
  assert.equal(defaultDrift.state.lastTurnAt, 1190);
});

test("after pausing briefly between strokes, consecutive flips work in both directions (+1 / +1 / -1 / -1)", () => {
  // Cycle 1: from armed .50 slide left 4 x .025 (dt 40) to .40, then hold 320 ms.
  let state = armAt(0.5, 0.5, 1000); // armed 1070
  const turns = [];
  const runStroke = (fromX, toX, tStart, steps, holdFrames) => {
    const xs = [];
    for (let i = 1; i <= steps; i++) xs.push(fromX + ((toX - fromX) * i) / steps);
    let t = tStart;
    for (const x of xs) {
      t += 40;
      const r = stepAt(state, x, t, 0.5);
      state = r.state;
      if (r.turn !== 0) turns.push({ t, turn: r.turn });
    }
    for (let i = 0; i < holdFrames; i++) {
      t += 40;
      const r = stepAt(state, toX, t, 0.5);
      state = r.state;
      if (r.turn !== 0) turns.push({ t, turn: r.turn });
    }
    return t;
  };

  // Stroke 1: .50 -> .40 (4 steps), hold 8 frames (320 ms). Turn fires mid-stroke; no further turn.
  let t = runStroke(0.5, 0.4, 1070, 4, 8);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].turn, 1);
  assert.equal(state.phase, "armed", "8 rest frames after the turn are enough to re-arm");
  assert.ok(state.since - turns[0].t >= 150, "rearm respected cooldown");
  close(state.anchorX, 0.4, 1e-12, "rearmed at the rest pose");

  // Stroke 2: another left swipe .40 -> .30, hold 8 frames.
  t = runStroke(0.4, 0.3, t, 4, 8);
  assert.equal(turns.length, 2);
  assert.equal(turns[1].turn, 1, "second left swipe turns +1 again after the pause");
  assert.equal(state.phase, "armed");
  assert.ok(turns[1].t > turns[0].t);

  // Stroke 3: right swipe .30 -> .40 (turn -1), hold 8 frames.
  t = runStroke(0.3, 0.4, t, 4, 8);
  assert.equal(turns.length, 3);
  assert.equal(turns[2].turn, -1);
  assert.equal(state.phase, "armed");

  // Stroke 4: right swipe .40 -> .50 (turn -1).
  t = runStroke(0.4, 0.5, t, 4, 8);
  assert.equal(turns.length, 4);
  assert.equal(turns[3].turn, -1);
  assert.equal(state.phase, "armed");
  assert.deepEqual(turns.map((x) => x.turn), [1, 1, -1, -1]);
  assert.deepEqual(turns.map((x) => x.t), [1270, 1750, 2230, 2710]);
  assert.equal(state.lastTurn, -1);
  assert.equal(state.lastTurnAt, 2710);
  assert.ok(turns.every((x, i) => i === 0 || x.t - turns[i - 1].t >= 150), "turns are always >= cooldownMs apart");
  assertCanonicalState(state);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// App-owned gate, resets and re-entry
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("inactive frames reset every phase to canonical idle, emit no turn and leave the old snapshot untouched", () => {
  const idle = createPhotoSwipeState();
  const arming = stepAt(idle, 0.5, 1000).state;
  const armed = armAt(0.5, 0.5, 1000);
  const rearm = standardLeftTurn();
  assert.deepEqual([idle.phase, arming.phase, armed.phase, rearm.phase], ["idle", "arming", "armed", "rearm"]);

  for (const state of [idle, arming, armed, rearm]) {
    const snapshot = JSON.stringify(state);
    const frozenSnapshot = structuredClone(state);
    const garbageInactive = { active: false, x: NaN, y: Infinity, wristX: "bad", wristY: -1, t: NaN };
    const r = stepPhotoSwipe(state, garbageInactive);
    expectStep(r, IDLE, 0);
    assert.notStrictEqual(r.state, state);
    assert.notStrictEqual(r.state.history, state.history);
    assert.equal(JSON.stringify(state), snapshot, "old snapshot untouched by a reset");
    assert.deepEqual(state, frozenSnapshot);

    const r2 = stepPhotoSwipe(state, inactiveFrame(9999));
    expectStep(r2, IDLE, 0);
    assert.equal(JSON.stringify(state), snapshot);
  }

  // After a turn, a reset also clears the turn history.
  const afterReset = stepPhotoSwipe(rearm, inactiveFrame(1233));
  expectStep(afterReset, IDLE, 0);
  assert.equal(afterReset.state.lastTurn, 0);
  assert.equal(afterReset.state.lastTurnAt, null);
});

test("only boolean true opens the gate: truthy values, missing active and non-object inputs are inactive", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const snapshot = JSON.stringify(armed);
  const notActive = [undefined, null, false, 0, 1, -1, "true", "pinch", "false", {}, [], NaN];
  for (const active of notActive) {
    const input = { active, x: 0.36, y: 0.5, wristX: 0.36, wristY: 0.5, t: 1200 };
    const r = stepPhotoSwipe(armed, input);
    expectStep(r, IDLE, 0);
    assert.notStrictEqual(r.state, armed);
  }

  // Missing "active" and completely non-object inputs.
  for (const input of [
    { x: 0.36, y: 0.5, t: 1200 },
    { x: 0.36, y: 0.5, wristX: 0.36, wristY: 0.5, t: 1200 },
    null,
    undefined,
    0,
    1,
    "",
    "pinch",
    true,
    [],
    () => ({}),
    Symbol("pinch"),
  ]) {
    expectStep(stepPhotoSwipe(armed, input), IDLE, 0);
  }
  expectStep(stepPhotoSwipe(), IDLE, 0);
  expectStep(stepPhotoSwipe(null, null), IDLE, 0);
  assert.equal(JSON.stringify(armed), snapshot, "none of these calls mutated the previous snapshot");
});

test("a brief active:false gap does not preserve history: re-entry needs a fresh arming window and forgets old turns", () => {
  // Accumulate .08 of sub-threshold travel, then eligibility blinks off for one frame.
  const armed = armAt(0.5, 0.5, 1000);
  const partial = play(armed, [
    { x: 0.46, t: 1100 },
    { x: 0.42, t: 1130 },
    { x: 0.42, t: 1160 },
  ]);
  assert.equal(partial.state.phase, "armed");
  assert.equal(partial.state.lastTurn, 0);
  expectStep(stepPhotoSwipe(partial.state, inactiveFrame(1170)), IDLE, 0);

  // Short missing active (one frame): the next valid frame starts arming at the new pose and
  // the old travel is gone. Reaching the old threshold instantly does not turn.
  const back = stepAt(createPhotoSwipeState(), 0.5, 1200, 0.5);
  expectStep(back, stateOf({ phase: "arming", anchorX: 0.5, anchorY: 0.5, since: 1200, lastT: 1200 }));
  const stillArming = stepAt(back.state, 0.40, 1269, 0.5);
  expectStep(stillArming, stateOf({ phase: "arming", anchorX: 0.40, anchorY: 0.5, since: 1200, lastT: 1269 }), 0);
  const armedAgain = stepAt(stillArming.state, 0.40, 1270, 0.5);
  expectStep(
    armedAgain,
    stateOf({ phase: "armed", anchorX: 0.4, anchorY: 0.5, since: 1270, lastT: 1270, history: [1270, 0.4, 0.5] }),
    0,
  );
  assert.equal(armedAgain.state.lastTurn, 0);
  assert.equal(armedAgain.state.lastTurnAt, null);

  // After a real turn and a reset, the remembered lastTurn is cleared and a far-away jump while
  // arming is just opening drift.
  const turned = standardLeftTurn();
  const reset = stepPhotoSwipe(turned, inactiveFrame(1200));
  expectStep(reset, IDLE, 0);
  const fresh = play(reset.state, [
    { x: 0.95, t: 5000 },
    { x: 0.55, t: 5069 },
    { x: 0.55, t: 5070 },
  ]);
  assert.deepEqual(fresh.events, []);
  expectStep(
    fresh.results[2],
    stateOf({ phase: "armed", anchorX: 0.55, anchorY: 0.5, since: 5070, lastT: 5070, history: [5070, 0.55, 0.5] }),
    0,
  );
  const swiped = play(fresh.state, [
    { x: 0.51, t: 5100 },
    { x: 0.47, t: 5130 },
    { x: 0.46, t: 5160 },
  ]);
  // At .46: px = median(.51,.47,.46)=.47 -> dx = -.08, still below .085. One more left frame.
  assert.deepEqual(swiped.events, []);
  const swiped2 = stepAt(swiped.state, 0.46, 5190, 0.5);
  assert.equal(swiped2.turn, 1);
  assert.equal(swiped2.state.phase, "rearm");
  assert.equal(swiped2.state.lastTurn, 1);
  assert.equal(swiped2.state.lastTurnAt, 5190);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Malformed snapshots, malformed samples, optional y, timestamps
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("null, primitive, partial, unknown-phase and inconsistent snapshots read as idle; extras never leak", () => {
  const armed = armAt(0.5, 0.5, 1000); // armed at 1070, history [1070,.5,.5]
  const rearm = standardLeftTurn();
  const hist = armed.history;
  const thirteen = [];
  for (let k = 0; k < 13; k++) thirteen.push(1000 + k, 0.5, 0.5);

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
    [{ ...armed, lastT: "1070" }, "string lastT"],
    [{ ...armed, lastT: 1071 }, "lastT disagrees with newest history timestamp"],
    [{ ...armed, since: 1071 }, "history predates since"],
    [{ ...armed, lastTurn: 2 }, "invalid lastTurn"],
    [{ ...armed, lastTurn: 1, lastTurnAt: null }, "turn without timestamp"],
    [{ ...armed, lastTurn: 1, lastTurnAt: 1300 }, "turn timestamp in the future"],
    [{ ...armed, lastTurn: 0, lastTurnAt: 1200 }, "timestamp without a turn"],
    [{ ...armed, stillSince: 1070 }, "stillSince during armed"],
    [{ ...armed, dx: NaN }, "NaN dx"],
    [{ ...armed, dy: "0" }, "string dy"],
    [{ ...armed, velocity: NaN }, "NaN velocity"],
    [{ ...armed, velocity: Infinity }, "infinite velocity"],
    [{ ...armed, velocity: "0" }, "string velocity"],
    [{ ...armed, direction: 2 }, "direction out of range"],
    [{ ...armed, direction: 1 }, "direction disagrees with zero velocity"],
    [{ ...armed, velocity: 0.1, direction: -1, dx: 0.1 }, "direction disagrees with velocity sign"],
    [{ ...armed, history: null }, "null history"],
    [{ ...armed, history: "not-an-array" }, "string history"],
    [{ ...armed, history: {} }, "object history"],
    [{ ...armed, history: [] }, "empty history while armed"],
    [{ ...armed, history: [1070, 0.5] }, "history length not a multiple of 3"],
    [{ ...armed, history: [...hist, 1100, 0.5, 0.5] }, "history last timestamp != lastT"],
    [{ ...armed, history: [...hist, 1060, 0.5, 0.5] }, "non-increasing history timestamp"],
    [{ ...armed, history: [...hist, 1100, NaN, 0.5] }, "NaN history x"],
    [{ ...armed, history: [...hist, 1100, 0.5, 2] }, "out-of-range history y"],
    [{ ...armed, history: [...hist, "1100", 0.5, 0.5] }, "string history timestamp"],
    [{ ...armed, history: thirteen, lastT: 1012, since: 1000 }, "oversized history (13 samples > 12)"],
    [{ ...rearm, stillSince: 1100 }, "stillSince before since"],
    [{ ...rearm, stillSince: 1300 }, "stillSince in the future"],
    [{ ...rearm, stillSince: "1190" }, "string stillSince"],
    [{ ...rearm, lastTurnAt: null }, "rearm without lastTurnAt"],
    [{ ...rearm, lastTurnAt: 1190, lastTurn: 0 }, "rearm with zero lastTurn"],
    [{ ...rearm, history: [] }, "rearm without history"],
    [{ ...rearm, phase: "armed", stillSince: 1195 }, "rearm snapshot relabelled armed with stillSince set"],
  ];

  for (const [state, label] of badStates) {
    const r = stepPhotoSwipe(state, activeFrame(0.80, 4000, 0.6));
    assert.equal(r.turn, 0, `${label}: no turn from a malformed snapshot`);
    assert.equal(r.state.phase, "arming", `${label}: treated as idle -> fresh arming`);
    assert.deepEqual(
      r.state,
      stateOf({ phase: "arming", anchorX: 0.8, anchorY: 0.6, since: 4000, lastT: 4000 }),
      `${label}: fresh session at the current pose`,
    );
    assert.deepEqual(Object.keys(r.state), STATE_KEYS);
  }

  // Unknown extra properties on a valid snapshot are dropped, not copied through; history is
  // deep-copied rather than shared with the caller's array.
  const heavyJunk = "x".repeat(5000);
  const callerHistory = armed.history.slice();
  const stateWithJunk = { ...armed, history: callerHistory, junk: heavyJunk, options: { distance: 0.01 } };
  const cleaned = stepAt(stateWithJunk, 0.5, 1100, 0.5);
  expectStep(
    cleaned,
    stateOf({
      phase: "armed",
      anchorX: 0.5,
      anchorY: 0.5,
      since: 1070,
      lastT: 1100,
      history: [1070, 0.5, 0.5, 1100, 0.5, 0.5],
    }),
    0,
  );
  assert.deepEqual(Object.keys(cleaned.state), STATE_KEYS);
  assert.equal("junk" in cleaned.state, false);
  assert.equal(stateWithJunk.junk, heavyJunk, "the caller's object was not modified");
  assert.notStrictEqual(cleaned.state.history, callerHistory, "history is copied, never shared");
  callerHistory[1] = 0.01;
  assert.equal(cleaned.state.history[1], 0.5, "mutating the caller's history cannot affect the result");
  assert.ok(JSON.stringify(cleaned.state).length < 512);
});

test("malformed active samples (x, y, t, wristX, wristY) reset to idle and never turn for any kind of bad value", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const snapshot = JSON.stringify(armed);
  const symbol = Symbol("bad");

  const badXs = [
    undefined, null, NaN, Infinity, -Infinity, "0.36", "0.5", "", true, false, {}, [], 5n, symbol,
    0.36 - 1, 1.001, 2, 100, -0.0001,
  ];
  for (const x of badXs) {
    // Even with wrist coordinates that would otherwise be a perfect swipe, bad x is malformed.
    const r = stepPhotoSwipe(armed, { active: true, x, y: 0.5, wristX: 0.40, wristY: 0.5, t: 1200 });
    expectStep(r, IDLE, 0);
    assert.notStrictEqual(r.state, armed);
  }

  const badYs = [NaN, Infinity, -Infinity, "0.5", "", true, false, {}, [], 5n, symbol, -0.001, 1.001, 2];
  for (const y of badYs) {
    const r = stepPhotoSwipe(armed, { active: true, x: 0.36, y, wristX: 0.36, wristY: 0.5, t: 1200 });
    expectStep(r, IDLE, 0);
    // With wristY valid, a bad palm y is still malformed input.
    const r2 = stepPhotoSwipe(armed, { active: true, x: 0.36, y, t: 1200 });
    expectStep(r2, IDLE, 0);
  }
  const badTs = [undefined, null, NaN, Infinity, -Infinity, "1200", "", true, false, {}, [], 1200n, symbol];
  for (const t of badTs) {
    const r = stepPhotoSwipe(armed, { active: true, x: 0.36, y: 0.5, wristX: 0.36, wristY: 0.5, t });
    expectStep(r, IDLE, 0);
  }

  // Wrist-specific malformed values: present but not finite unit numbers.
  const badWristXs = [...badYs, 0.36 - 1, 1.001, 2, 100, -0.0001, null /* handled below separately */];
  for (const wristX of badWristXs) {
    if (wristX === null) continue; // null wristX means "absent" -> fallback, tested elsewhere
    const r = stepPhotoSwipe(armed, { active: true, x: 0.36, y: 0.5, wristX, wristY: 0.5, t: 1200 });
    expectStep(r, IDLE, 0);
  }
  for (const wristY of badYs) {
    const r = stepPhotoSwipe(armed, { active: true, x: 0.36, y: 0.5, wristX: 0.36, wristY, t: 1200 });
    expectStep(r, IDLE, 0);
    // Invalid wristY is malformed even when wristX is absent/null (fallback does not hide it).
    const r2 = stepPhotoSwipe(armed, { active: true, x: 0.36, y: 0.5, wristX: null, wristY, t: 1200 });
    expectStep(r2, IDLE, 0);
  }

  // Malformed frames during arming, armed and rearm all reset; the first frame being malformed is idle.
  expectStep(stepPhotoSwipe(createPhotoSwipeState(), { active: true, x: NaN, y: 0.5, t: 1000 }), IDLE, 0);
  expectStep(stepPhotoSwipe(createPhotoSwipeState(), { active: true, x: 0.5, y: 0.5 }), IDLE, 0);
  expectStep(stepPhotoSwipe(createPhotoSwipeState(), { active: true, x: 0.5, wristX: NaN, t: 1000 }), IDLE, 0);
  const arming = stepAt(createPhotoSwipeState(), 0.5, 1000).state;
  expectStep(stepPhotoSwipe(arming, { active: true, x: 0.5, y: 0.5, wristX: Infinity, t: 1030 }), IDLE, 0);
  const rearm = standardLeftTurn();
  expectStep(stepPhotoSwipe(rearm, { active: true, x: 0.38, y: 0.5, wristX: -0.2, wristY: 0.5, t: 1230 }), IDLE, 0);

  assert.equal(JSON.stringify(armed), snapshot, "the valid previous snapshot was never mutated");
});

test("y is optional: omitted/null carries the previous stored y, x-only swipes work, steep supplied y is rejected", () => {
  // A) x-only from the very first frame: anchorY stays 0 and a left stroke turns +1.
  const a = stepPhotoSwipe(createPhotoSwipeState(), { active: true, x: 0.8, t: 1000 });
  expectStep(a, stateOf({ phase: "arming", anchorX: 0.8, anchorY: 0, since: 1000, lastT: 1000 }), 0);
  const b = stepPhotoSwipe(a.state, { active: true, x: 0.8, t: 1070 });
  expectStep(
    b,
    stateOf({ phase: "armed", anchorX: 0.8, anchorY: 0, since: 1070, lastT: 1070, history: [1070, 0.8, 0] }),
    0,
  );
  let state = b.state;
  const events = [];
  let t = 1070;
  for (const x of [0.76, 0.72, 0.68, 0.64]) {
    t += 30;
    const r = stepPhotoSwipe(state, { active: true, x, t });
    state = r.state;
    if (r.turn !== 0) events.push({ t, turn: r.turn });
    if (r.turn !== 0) {
      assert.equal(r.state.anchorX, 0.64);
      assert.equal(r.state.anchorY, 0);
      assert.equal(r.state.dy, 0);
    }
  }
  assert.deepEqual(events, [{ t: 1190, turn: 1 }]);
  assert.equal(state.phase, "rearm");

  // B) y:null / omitted after a y-aware armed baseline keeps the stored y (no fake vertical jump).
  const armed = armAt(0.5, 0.5, 2000); // armed 2070
  let cur = armed;
  const frames = [
    { x: 0.47, t: 2100 },
    { x: 0.44, t: 2130 },
    { x: 0.41, t: 2160 },
    { x: 0.40, t: 2190 },
  ];
  const res = [];
  for (const f of frames) {
    const r = stepPhotoSwipe(cur, { active: true, x: f.x, t: f.t });
    res.push(r);
    assert.equal(r.state.anchorY, 0.5);
    assert.equal(r.state.dy, 0, "omitted y has zero vertical component");
    assert.ok(r.state.history.filter((_, i) => i % 3 === 2).every((hy) => hy === 0.5));
    cur = r.state;
  }
  assert.deepEqual(res.map((r) => r.turn), [0, 0, 0, 1]);
  assert.equal(res[3].state.phase, "rearm");
  assert.equal(res[3].state.anchorX, 0.40);
  assert.equal(res[3].state.anchorY, 0.5);
  // y:null behaves exactly like an omitted y.
  const yNull = stepPhotoSwipe(armed, { active: true, x: 0.41, y: null, t: 2100 });
  assert.equal(yNull.turn, 0);
  assert.equal(yNull.state.phase, "armed");
  assert.equal(yNull.state.dy, 0);
  assert.equal(yNull.state.anchorY, 0.5);
  assert.deepEqual(yNull.state.history, [2070, 0.5, 0.5, 2100, 0.41, 0.5]);

  // C) Supplying y makes a steep displacement vertical-dominant: no turn, baseline re-seated.
  const armed2 = armAt(0.5, 0.5, 3000); // armed 3070
  const steep = play(armed2, [
    { x: 0.41, y: 0.7, t: 3200 },
    { x: 0.41, y: 0.7, t: 3230 },
  ]);
  assert.deepEqual(steep.events, []);
  assert.equal(steep.results[0].turn, 0);
  assert.equal(steep.results[0].state.phase, "armed");
  assert.equal(steep.results[0].state.anchorX, 0.5, "n=2 does not re-seat yet");
  assert.equal(steep.results[1].state.phase, "armed");
  assert.equal(steep.state.anchorX, 0.41, "vertical-dominant move re-seats at confirmed (.41,.7)");
  assert.equal(steep.state.anchorY, 0.7);
  assert.equal(steep.state.lastTurn, 0);
  assert.equal(steep.state.lastTurnAt, null);
  // The same x/y displacement measured horizontally (dy omitted) would turn; proves y is used.
  const flat = play(armAt(0.5, 0.5, 3000), [
    { x: 0.41, y: 0.5, t: 3230 },
    { x: 0.41, y: 0.5, t: 3260 },
  ]);
  assert.deepEqual(flat.events, [{ t: 3260, turn: 1 }]);
});

test("a repeated timestamp is ignored: fresh snapshot and fresh history, no progress, no turn, no anchor change", () => {
  // Armed: a swipe-sized position at the same timestamp is ignored.
  const armed = armAt(0.5, 0.5, 1000); // lastT = 1070
  const dup = stepAt(armed, 0.36, 1070, 0.5);
  expectStep(dup, armed, 0);
  assert.notStrictEqual(dup.state, armed, "even an ignored frame returns a fresh snapshot");
  assert.notStrictEqual(dup.state.history, armed.history, "history is freshly copied too");
  const dupAgain = stepAt(dup.state, 0.9, 1070, 0.2);
  expectStep(dupAgain, armed, 0);
  const later = stepAt(dupAgain.state, 0.36, 1071, 0.5); // only 1 ms later: n=2, not enough
  assert.equal(later.turn, 0);
  assert.equal(later.state.phase, "armed");
  assert.equal(later.state.anchorX, 0.5);
  const confirm = stepAt(later.state, 0.36, 1072, 0.5); // n=3, px=.36 -> dx=-.14, velocity=-.14/.001=-140
  assert.equal(confirm.turn, 1);
  assert.equal(confirm.state.phase, "rearm");
  assert.equal(confirm.state.lastT, 1072);
  assert.equal(confirm.state.anchorX, 0.36);
  assert.equal(confirm.state.velocity, ((0.36 - 0.5) / (1072 - 1070)) * 1000);

  // Duplicate during arming: anchor and timers do not advance.
  const a = stepAt(createPhotoSwipeState(), 0.5, 1000, 0.5);
  const dupArm = stepAt(a.state, 0.9, 1000, 0.7);
  expectStep(dupArm, stateOf({ phase: "arming", anchorX: 0.5, anchorY: 0.5, since: 1000, lastT: 1000 }), 0);
  assert.notStrictEqual(dupArm.state, a.state);
  const at1069 = stepAt(dupArm.state, 0.9, 1069, 0.7); // 69 ms, anchor follows, still arming
  expectStep(at1069, stateOf({ phase: "arming", anchorX: 0.9, anchorY: 0.7, since: 1000, lastT: 1069 }), 0);
  const at1070 = stepAt(at1069.state, 0.9, 1070, 0.7);
  expectStep(
    at1070,
    stateOf({ phase: "armed", anchorX: 0.9, anchorY: 0.7, since: 1070, lastT: 1070, history: [1070, 0.9, 0.7] }),
    0,
  );

  // Duplicate during rearm: a duplicate at another pose is ignored, does not re-seat or consume cooldown.
  const turned = standardLeftTurn(); // turn at 1190, lastT=1190
  const dupRearm = stepAt(turned, 0.36, 1190, 0.5);
  expectStep(dupRearm, turned, 0);
  assert.notStrictEqual(dupRearm.state, turned);
  assert.notStrictEqual(dupRearm.state.history, turned.history);
  const still = stepAt(dupRearm.state, 0.38, 1220, 0.5);
  assert.equal(still.state.stillSince, 1190);
  const dupStill = stepAt(still.state, 0.9, 1220, 0.5);
  expectStep(dupStill, still.state, 0);
  const beforeCooldown = stepAt(dupStill.state, 0.38, 1339, 0.5);
  assert.equal(beforeCooldown.state.phase, "rearm");
  assert.equal(beforeCooldown.state.stillSince, 1190);
  const armedAgain = stepAt(beforeCooldown.state, 0.38, 1340, 0.5);
  assert.equal(armedAgain.state.phase, "armed");
  assert.equal(armedAgain.state.since, 1340);
  assert.equal(armedAgain.state.lastTurn, 1);
  assert.equal(armedAgain.state.lastTurnAt, 1190);
});

test("backwards timestamps reset to idle with no turn in armed and rearm; the next increasing sample starts a new arming window", () => {
  const armed = armAt(0.5, 0.5, 1000); // lastT = 1070
  const snapshot = JSON.stringify(armed);
  const backwards = stepAt(armed, 0.36, 1069, 0.5); // would otherwise be a swipe-sized jump
  expectStep(backwards, IDLE, 0);
  assert.notStrictEqual(backwards.state, armed);
  assert.equal(JSON.stringify(armed), snapshot);

  // No stale anchor or history survives: fresh arming at the new pose, then armed there.
  const fresh = stepAt(backwards.state, 0.36, 1090, 0.5);
  expectStep(fresh, stateOf({ phase: "arming", anchorX: 0.36, anchorY: 0.5, since: 1090, lastT: 1090 }), 0);
  const almost = stepAt(fresh.state, 0.36, 1159, 0.5); // 69 ms < 70
  assert.equal(almost.state.phase, "arming");
  assert.equal(almost.turn, 0);
  const armedAgain = stepAt(almost.state, 0.36, 1160, 0.5);
  expectStep(
    armedAgain,
    stateOf({ phase: "armed", anchorX: 0.36, anchorY: 0.5, since: 1160, lastT: 1160, history: [1160, 0.36, 0.5] }),
    0,
  );
  const swipe = play(armedAgain.state, [
    { x: 0.27, t: 1190 },
    { x: 0.27, t: 1220 },
  ]);
  assert.deepEqual(swipe.events, [{ t: 1220, turn: 1 }]);
  assert.equal(swipe.state.phase, "rearm");

  // Clock rollback during rearm (including while still) is a reset, not a way to rearm early.
  const turned = standardLeftTurn(); // lastT 1190
  const still = stepAt(turned, 0.38, 1220, 0.5);
  assert.equal(still.state.phase, "rearm");
  expectStep(stepAt(still.state, 0.38, 1219, 0.5), IDLE, 0);
  expectStep(stepAt(still.state, 0.38, 1190, 0.5), IDLE, 0);
  expectStep(stepPhotoSwipe(still.state, inactiveFrame(1219)), IDLE, 0);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Options
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("invalid option overrides throw RangeError; null/omitted options use defaults; zero/edge values are validated", () => {
  const armed = armAt(0.5, 0.5, 1000);
  const snapshot = JSON.stringify(armed);
  const commonBad = [NaN, Infinity, -Infinity, null, {}, [], true, false];

  for (const key of ["distance", "stillTolerance", "axisRatio", "windowMs"]) {
    for (const bad of [0, -0.1, "0.2", ...commonBad]) {
      assert.throws(
        () => stepAt(armed, 0.36, 1200, 0.5, { [key]: bad }),
        RangeError,
        `${key} must be positive and finite (got ${String(bad)})`,
      );
    }
  }
  for (const key of ["armMs", "rearmMs", "cooldownMs", "stillSpeed"]) {
    for (const bad of [-1, -0.001, "200", ...commonBad]) {
      assert.throws(
        () => stepAt(armed, 0.36, 1200, 0.5, { [key]: bad }),
        RangeError,
        `${key} must be non-negative and finite (got ${String(bad)})`,
      );
    }
  }
  for (const key of ["minVelocity"]) {
    for (const bad of [0, -0.01, -1, "0.2", ...commonBad]) {
      assert.throws(
        () => stepAt(armed, 0.36, 1200, 0.5, { [key]: bad }),
        RangeError,
        `${key} must be positive and finite (got ${String(bad)})`,
      );
    }
  }
  for (const bad of [0, -0.01, 1.0001, 2, 10, "0.6", ...commonBad]) {
    assert.throws(
      () => stepAt(armed, 0.36, 1200, 0.5, { minConsistency: bad }),
      RangeError,
      `minConsistency must be in (0, 1] (got ${String(bad)})`,
    );
  }
  // The hysteresis ordering is enforced: stillSpeed must be strictly below minVelocity.
  assert.throws(() => stepAt(armed, 0.5, 1200, 0.5, { minVelocity: 0.08 }), RangeError, "default stillSpeed .08 vs minVelocity .08");
  assert.throws(() => stepAt(armed, 0.5, 1200, 0.5, { stillSpeed: 0.12 }), RangeError, "default minVelocity .12 vs stillSpeed .12");
  assert.throws(() => stepAt(armed, 0.5, 1200, 0.5, { stillSpeed: 0.2, minVelocity: 0.15 }), RangeError);
  assert.throws(() => stepAt(armed, 0.5, 1200, 0.5, { stillSpeed: 0.25 }), RangeError, "single override violating default ordering");

  // Invalid options are rejected even on inactive frames (validation happens first).
  assert.throws(() => stepPhotoSwipe(armed, inactiveFrame(1200), { distance: -1 }), RangeError);
  assert.throws(() => stepPhotoSwipe(null, null, { minConsistency: 2 }), RangeError);
  assert.throws(() => stepPhotoSwipe(armed, inactiveFrame(1200), { stillSpeed: 0.2 }), RangeError);

  // Legal zero timers, zero stillSpeed and minConsistency at both ends do not throw on any frame.
  for (const key of ["armMs", "rearmMs", "cooldownMs", "stillSpeed"]) {
    assert.doesNotThrow(() => stepPhotoSwipe(armed, inactiveFrame(0), { [key]: 0 }));
  }
  for (const minConsistency of [0.0001, 0.6, 1]) {
    assert.doesNotThrow(() => stepPhotoSwipe(armed, inactiveFrame(0), { minConsistency }));
  }
  assert.doesNotThrow(() => stepPhotoSwipe(armed, inactiveFrame(0), { stillSpeed: 0, minVelocity: 0.0001 }));
  assert.doesNotThrow(() => stepPhotoSwipe(armed, inactiveFrame(0), { stillSpeed: 0, minVelocity: 0.01, minConsistency: 1 }));
  assert.doesNotThrow(() => stepPhotoSwipe(armed, inactiveFrame(0), null));
  assert.doesNotThrow(() => stepPhotoSwipe(armed, inactiveFrame(0), undefined));

  // Invalid options do not mutate the frozen defaults or the snapshot.
  assert.deepEqual(PHOTO_SWIPE_DEFAULTS, DEFAULTS);
  assert.equal(JSON.stringify(armed), snapshot);
});

test("custom options apply per call and are never stored; frozen inputs work; unknown option keys are ignored", () => {
  // Custom distance .0625: .375 from anchor .5 is .125 which is > .0625 -> turns (default would not).
  const armed = armAt(0.5, 0.5, 1000);
  const snapshot = JSON.stringify(armed);
  const quiet = stepAt(armed, 0.375, 1140, 0.5);
  assert.equal(quiet.turn, 0, "default distance .085: .125 raw jump only confirms .125? see below");
  assert.equal(quiet.state.phase, "armed");

  // Wait: .625-.5 = .125 raw. With n=2 no decision; with n=3 median(.5,.375,.375)=.375 gives dx=-.125.
  const second = stepAt(quiet.state, 0.375, 1170, 0.5);
  assert.equal(second.turn, 1, "default distance .085 is exceeded by .125 confirmed travel");
  assert.equal(second.state.phase, "rearm");
  assert.equal(second.state.anchorX, 0.375);

  // Custom strict distance that is NOT met: armed with custom distance .2 does not turn on .125.
  const armedWide = armAt(0.5, 0.5, 2000, { distance: 0.2 });
  const wide = play(armedWide, [
    { x: 0.375, t: 2140 },
    { x: 0.375, t: 2170 },
  ], { distance: 0.2 });
  assert.deepEqual(wide.events, []);
  assert.equal(wide.state.phase, "armed");
  assert.equal(wide.state.anchorX, 0.5);

  // The same .125 jump DOES turn when the custom distance is .0625 (already verified by logic;
  // use a fresh session and a smaller step to make the 3-sample median unambiguous).
  const armedNarrow = armAt(0.75, 0.5, 3000, { distance: 0.0625 });
  const narrow = play(armedNarrow, [
    { x: 0.6875, t: 3140 },
    { x: 0.6875, t: 3170 },
  ], { distance: 0.0625 });
  assert.deepEqual(narrow.events, [{ t: 3170, turn: 1 }]);

  // Options are per call: the next call without overrides uses defaults again.
  const base = armAt(0.5, 0.5, 5000); // armed 5070
  const withOverride = stepAt(base, 0.44, 5100, 0.5, { distance: 0.05 }); // dx=-.06 raw, n=2 no turn
  assert.equal(withOverride.turn, 0);
  const withOverride2 = stepAt(withOverride.state, 0.44, 5130, 0.5, { distance: 0.05 }); // px=.44 dx=-.06 >=.05 -> turns
  assert.equal(withOverride2.turn, 1);
  // Re-run the same inputs without override: dx=-.06 < .085 -> no turn.
  const noOverride = play(base, [
    { x: 0.44, t: 5100 },
    { x: 0.44, t: 5130 },
  ]);
  assert.deepEqual(noOverride.events, []);
  assert.equal(noOverride.state.phase, "armed");
  assert.equal(noOverride.state.anchorX, 0.5);

  // Null and undefined options behave like omitted options (defaults).
  const nullOpt1 = stepPhotoSwipe(base, activeFrame(0.44, 5100, 0.5), null);
  const undefOpt1 = stepPhotoSwipe(base, activeFrame(0.44, 5100, 0.5), undefined);
  assert.deepEqual(nullOpt1, undefOpt1);
  const nullOpt2 = stepPhotoSwipe(nullOpt1.state, activeFrame(0.44, 5130, 0.5), null);
  assert.equal(nullOpt2.turn, 0, "null options use default distance .085, so dx=-.06 does not turn");

  // Frozen snapshot, frozen history, frozen input and frozen options: output is fresh and inputs survive.
  const frozenState = Object.freeze({ ...base, history: Object.freeze(base.history.slice()) });
  const frozenInput = Object.freeze({ active: true, x: 0.41, y: 0.5, wristX: 0.41, wristY: 0.5, t: 5140 });
  const frozenOptions = Object.freeze({ distance: 0.0625, minVelocity: 0.1, stillSpeed: 0.05 });
  const r = stepPhotoSwipe(frozenState, frozenInput, frozenOptions);
  assert.equal(r.turn, 0); // n=2 on first sample
  const r2 = stepPhotoSwipe(Object.freeze(r.state), frozenInput, frozenOptions);
  assert.equal(r2.turn, 0); // same t as r.state.lastT -> duplicate ignored
  const r3 = stepPhotoSwipe(r.state, Object.freeze({ ...frozenInput, t: 5170 }), frozenOptions);
  assert.equal(r3.turn, 1); // wristX .41, dx=-.09 (>=.0625), velocity -1.5/s >= .1
  assert.equal(r3.state.phase, "rearm");
  assert.equal(r3.state.lastTurn, 1);
  assert.deepEqual(base.history, [5070, 0.5, 0.5]);
  assert.deepEqual(frozenOptions, { distance: 0.0625, minVelocity: 0.1, stillSpeed: 0.05 });
  assert.deepEqual(PHOTO_SWIPE_DEFAULTS, DEFAULTS);

  // Unknown option keys are ignored and never enter the state.
  const extraOptions = { distance: 0.125, marker: "x".repeat(2000) };
  const armed3 = armAt(0.75, 0.5, 7000, extraOptions);
  const withExtra = play(armed3, [
    { x: 0.625, t: 7200 },
    { x: 0.625, t: 7230 },
  ], extraOptions);
  assert.deepEqual(withExtra.events, [{ t: 7230, turn: 1 }]);
  assert.equal(JSON.stringify(withExtra.state).includes("x".repeat(50)), false);
  assert.equal(extraOptions.marker.length, 2000, "options were not mutated");
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Purity, determinism, compact state, long sessions and fuzzing
// ─────────────────────────────────────────────────────────────────────────────────────────────

test("purity: frozen inputs and snapshots are never mutated; results and histories are fresh and independently mutable", () => {
  const armed = armAt(0.75, 0.4, 1000); // armed 1070
  const frozenArmed = Object.freeze({ ...armed, history: Object.freeze(armed.history.slice()) });
  const input = Object.freeze({ active: true, x: 0.9, y: 0.2, wristX: 0.68, wristY: 0.45, t: 1200 });
  const options = Object.freeze({ distance: 0.085, minVelocity: 0.1, stillSpeed: 0.05 });
  const before = JSON.stringify(frozenArmed);
  const result = stepPhotoSwipe(frozenArmed, input, options);
  assert.equal(result.turn, 0, "first new sample only collects history (n = 2)");
  assert.notStrictEqual(result.state, frozenArmed);
  assert.notStrictEqual(result.state.history, frozenArmed.history);
  assert.equal(JSON.stringify(frozenArmed), before);
  assert.deepEqual(input, { active: true, x: 0.9, y: 0.2, wristX: 0.68, wristY: 0.45, t: 1200 });
  assert.deepEqual(options, { distance: 0.085, minVelocity: 0.1, stillSpeed: 0.05 });

  const input2 = Object.freeze({ active: true, x: 0.9, y: 0.2, wristX: 0.64, wristY: 0.45, t: 1230 });
  const r2 = stepPhotoSwipe(Object.freeze(result.state), input2, options);
  assert.equal(r2.turn, 0, "second sample confirms px=.68 -> dx=-.07, still below .085");
  const input3 = Object.freeze({ active: true, x: 0.9, y: 0.2, wristX: 0.64, wristY: 0.45, t: 1260 });
  const r3 = stepPhotoSwipe(Object.freeze(r2.state), input3, options);
  assert.equal(r3.turn, 1);
  expectStep(
    r3,
    stateOf({
      phase: "rearm",
      anchorX: 0.64,
      anchorY: 0.45,
      since: 1260,
      stillSince: null,
      lastTurn: 1,
      lastTurnAt: 1260,
      lastT: 1260,
      velocity: ((0.64 - 0.75) / (1260 - 1070)) * 1000,
      direction: -1,
      history: [1260, 0.64, 0.45],
    }),
    1,
  );
  assert.notStrictEqual(r3.state.history, frozenArmed.history);
  assert.deepEqual(result.state.history, [1070, 0.75, 0.4, 1200, 0.68, 0.45], "earlier result was not mutated by the next step");
  assert.deepEqual(r2.state.history, [1070, 0.75, 0.4, 1200, 0.68, 0.45, 1230, 0.64, 0.45], "intermediate snapshot survived");
  assert.deepEqual(frozenArmed.history, [1070, 0.75, 0.4], "frozen history survived untouched");
  assert.deepEqual(frozenArmed, armed);

  // The returned snapshot is an ordinary mutable object owned by the caller.
  assert.equal(Object.isFrozen(r3.state), false);
  assert.equal(Object.isFrozen(r3.state.history), false);
  const historyBefore = armed.history.slice();
  r3.state.anchorX = 0.123;
  r3.state.history[1] = 0.99;
  r3.state.phase = "idle";
  r3.state.history.push(9, 9, 9);
  assert.equal(frozenArmed.anchorX, 0.75);
  assert.equal(frozenArmed.phase, "armed");
  assert.deepEqual(frozenArmed.history, historyBefore);
  assert.deepEqual(armed.history, historyBefore);
});

test("determinism: replaying the same inputs gives identical outputs; module state never leaks between runs", () => {
  const inputs = [
    { active: true, x: 0.72, y: 0.45, wristX: 0.72, wristY: 0.45, t: 1000 },
    { active: true, x: 0.72, y: 0.45, wristX: 0.72, wristY: 0.45, t: 1033 },
    { active: true, x: 0.70, y: 0.45, wristX: 0.70, wristY: 0.45, t: 1080 },
    { active: true, x: 0.66, y: 0.46, wristX: 0.66, wristY: 0.46, t: 1140 },
    { active: true, x: 0.62, y: 0.46, wristX: 0.62, wristY: 0.46, t: 1200 },
    { active: true, x: 0.57, y: 0.46, wristX: 0.57, wristY: 0.46, t: 1240 },
    { active: true, x: 0.57, y: 0.46, wristX: 0.57, wristY: 0.46, t: 1270 },
    { active: true, x: 0.57, y: 0.46, wristX: 0.57, wristY: 0.46, t: 1400 },
    { active: true, x: 0.57, y: 0.46, wristX: 0.57, wristY: 0.46, t: 1460 },
    { active: true, x: 0.63, y: 0.46, wristX: 0.63, wristY: 0.46, t: 1500 },
    { active: false, x: 0.5, y: 0.5, t: 1533 },
    { active: true, x: 0.3, y: 0.5, t: 2000 },
    { active: true, x: 0.3, y: 0.5, t: 2070 },
    { active: true, x: 0.39, y: 0.5, t: 2100 },
    { active: true, x: 0.39, y: 0.5, t: 2130 },
  ];
  const runAll = () => {
    let s = createPhotoSwipeState();
    const out = [];
    for (const input of inputs) {
      const r = stepPhotoSwipe(s, input, { distance: 0.085 });
      out.push(r);
      s = r.state;
    }
    return out;
  };

  const first = runAll();
  // Unrelated work in between must not influence the next replay (there is no hidden state).
  const other = armAt(0.5, 0.5, 5000);
  play(other, [
    { x: 0.4, t: 5200 },
    { x: 0.4, t: 5300 },
  ]);
  stepPhotoSwipe(null, activeFrame(0.2, 9000, 0.3));
  const second = runAll();
  assert.deepEqual(second, first);
  assert.notStrictEqual(second[0], first[0]);
  assert.notStrictEqual(first[0].state, first[1].state);
  assert.notStrictEqual(first[0].state.history, first[1].state.history);
  assert.ok(first.some((r) => r.turn !== 0), "the replay sequence contains real turns");
  assert.deepEqual(first.map((r) => r.turn).filter((t) => t !== 0), [1, -1]);

  // A JSON-cloned snapshot behaves exactly like the original on the next frame, for every phase.
  for (const s of [
    stepAt(createPhotoSwipeState(), 0.5, 1000).state,
    armAt(0.5, 0.5, 1000),
    standardLeftTurn(),
    stepAt(standardLeftTurn(), 0.38, 1220, 0.5).state,
  ]) {
    const cloned = JSON.parse(JSON.stringify(s));
    assert.deepEqual(cloned, s);
    assert.deepEqual(stepAt(cloned, 0.37, 1300, 0.5), stepAt(s, 0.37, 1300, 0.5));
    assert.deepEqual(stepWrist(cloned, 0.37, 1300, 0.5), stepWrist(s, 0.37, 1300, 0.5));
  }
});

test("state stays canonical, small and JSON-safe in every phase, including after turns with large option payloads", () => {
  const heavy = { distance: 0.085, marker: "x".repeat(10000) };
  const states = [];
  const record = (result) => {
    states.push(result.state);
    return result.state;
  };

  let s = createPhotoSwipeState();
  states.push(s);
  s = record(stepPhotoSwipe(s, activeFrame(0.75, 0, 0.4), heavy)); // arming
  assert.equal(s.phase, "arming");
  s = record(stepAt(s, 0.75, 70, 0.4, heavy)); // armed
  assert.equal(s.phase, "armed");
  s = record(stepAt(s, 0.66, 110, 0.4, heavy)); // n=2
  assert.equal(s.phase, "armed");
  s = record(stepAt(s, 0.66, 140, 0.4, heavy)); // n=3, px=.66, dx=-.09 -> turn +1 (rearm)
  assert.equal(s.phase, "rearm");
  assert.equal(s.lastTurn, 1);
  s = record(stepAt(s, 0.66, 170, 0.4, heavy)); // still in rearm (stillSince)
  assert.equal(s.phase, "rearm");
  s = record(stepAt(s, 0.7, 200, 0.4, heavy)); // moving -> stillSince null
  assert.equal(s.phase, "rearm");
  s = record(stepAt(s, 0.7, 300, 0.4, heavy)); // suffix still spans the .66 -> .70 move
  assert.equal(s.phase, "rearm");
  assert.equal(s.stillSince, null);
  s = record(stepAt(s, 0.7, 400, 0.4, heavy)); // speed gate passes: still + cooldown (400-140 >= 150)
  assert.equal(s.phase, "armed");
  assert.equal(s.anchorX, 0.7);
  // Once armed at .70, drive a wrist swipe; the turn resets the trajectory and the continuing
  // moving hand then fills the rearm history to its maximum (12 samples / 36 numbers).
  let cur = s;
  let t = 400;
  for (let k = 1; k <= 30; k++) {
    t += 20;
    cur = stepWrist(cur, 0.70 - 0.008 * k, t, 0.5, heavy).state;
  }
  assert.equal(cur.phase, "rearm");
  assert.equal(cur.history.length, 36, "continuing motion after the wrist turn filled the buffer");
  assert.equal(cur.lastTurn, 1);
  s = record({ state: cur, turn: 0 });
  s = record(stepPhotoSwipe(cur, inactiveFrame(9999), heavy)); // idle
  assert.equal(s.phase, "idle");

  let maxLength = 0;
  for (const state of states) {
    assertCanonicalState(state);
    assert.deepEqual(Object.keys(state), STATE_KEYS);
    const json = JSON.stringify(state);
    maxLength = Math.max(maxLength, json.length);
    assert.ok(json.length < 1400, `state serialises to a small object (got ${json.length})`);
    assert.deepEqual(JSON.parse(json), state, "JSON round-trip is exact");
    for (const value of Object.values(state)) {
      assert.ok(value === null || ["string", "number"].includes(typeof value) || Array.isArray(value));
    }
    for (const key of ["anchorX", "anchorY", "since", "dx", "dy", "velocity"]) {
      assert.ok(Number.isFinite(state[key]), `${key} is finite in every phase`);
    }
    assert.equal("marker" in state, false);
  }
  assert.ok(states.some((st) => st.history.length === 36), "the 12-sample / 36-number buffer is exercised");
  assert.ok(maxLength > 400, `full history really is represented (max JSON length ${maxLength})`);
  assert.equal(heavy.marker.length, 10000, "options were not mutated");
  // No nested state objects: only the flat numbers of history are an array.
  for (const state of states) {
    for (const [key, value] of Object.entries(state)) {
      if (Array.isArray(value)) assert.equal(key, "history");
      else assert.ok(value === null || typeof value !== "object", `${key} is a primitive or null`);
    }
  }
});

test("fixed-size history stays bounded over a long run and old snapshots/history arrays never alias", () => {
  const armed = armAt(0.5, 0.5, 1000);
  let state = armed;
  let t = 1070;
  const seen = new Set();
  for (let k = 1; k <= 5000; k++) {
    t += 20;
    // Small bounded horizontal jitter around .5 with constant y (never enough to turn or re-seat;
    // a varying y alone could legitimately re-seat the baseline as a vertical reposition).
    const x = 0.5 + 0.006 * Math.sin(k * 0.7);
    const y = 0.5;
    const r = stepAt(state, x, t, y);
    assert.equal(r.turn, 0, `long stationary jitter frame ${k}`);
    assert.equal(r.state.phase, "armed");
    assert.equal(r.state.anchorX, 0.5);
    assert.equal(r.state.anchorY, 0.5);
    assert.ok(r.state.history.length <= 36);
    assert.equal(JSON.stringify(r.state).length < 1400, true);
    if (k > 20) assert.equal(r.state.history.length, 36, "buffer saturates at 12 samples and never grows");
    assert.notStrictEqual(r.state.history, state.history, "every frame gets a fresh history array");
    assert.equal(state.history.length <= 36, true);
    seen.add(state.history); // keep references alive so alias/reuse bugs would show up below
    state = r.state;
  }
  assert.equal(seen.size, 5000, "all 5000 returned snapshots carry distinct history arrays");
  assert.equal(state.lastT, t);
  assert.ok(state.history[0] > 1070, "oldest sample fell out of the bounded window long ago");
  assertCanonicalState(state);
});

/** Build a deterministic mixed session: wrist-driven strokes, pauses, jitter, gaps, spikes and garbage. */
function makeSessionFrames(count, seed) {
  const rand = mulberry32(seed);
  const frames = [];
  let t = 100;
  let wx = 0.7;
  let wy = 0.5;
  let dir = -1;
  let movingFrames = 0;
  let restingFrames = 0;
  for (let i = 0; i < count; i++) {
    t += 16 + Math.floor(rand() * 18); // ~25 ms per frame, strictly increasing
    const roll = rand();
    if (roll < 0.03) {
      frames.push({ active: false, x: 0.5, y: 0.5, t });
      movingFrames = 0;
      restingFrames = 4;
      continue;
    }
    if (roll < 0.05) {
      // Malformed active frame: must behave like a gap, never like a turn.
      const kind = Math.floor(rand() * 5);
      frames.push({
        active: true,
        x: kind === 0 ? NaN : 0.5,
        y: kind === 1 ? Infinity : 0.5,
        wristX: kind === 2 ? 1.4 : kind === 3 ? NaN : 0.5,
        wristY: kind === 4 ? "bad" : 0.5,
        t: kind === 1 ? "bad" : t,
      });
      movingFrames = 0;
      restingFrames = 4;
      continue;
    }
    const useWrist = rand() < 0.72;
    if (movingFrames > 0) {
      // Deliberate horizontal wrist stroke: 0.038 per frame, small vertical wobble.
      wx = Math.min(0.95, Math.max(0.05, wx + dir * 0.038));
      wy = Math.min(0.92, Math.max(0.08, wy + (rand() - 0.5) * 0.008));
      movingFrames -= 1;
    } else if (restingFrames > 0) {
      // Brief pause: tiny jitter around the rest pose so rearm can happen.
      wx += (rand() - 0.5) * 0.002;
      wy += (rand() - 0.5) * 0.002;
      restingFrames -= 1;
    } else if (rand() < 0.19) {
      // Start a new deliberate stroke; alternate direction most of the time.
      dir = rand() < 0.55 ? -dir : rand() < 0.5 ? -1 : 1;
      movingFrames = 4 + Math.floor(rand() * 3);
      // Keep enough room for the stroke within 0..1.
      if ((dir < 0 && wx < 0.25) || (dir > 0 && wx > 0.75)) dir = -dir;
      wx = Math.min(0.95, Math.max(0.05, wx + dir * 0.038));
    } else if (rand() < 0.15) {
      // Occasional pure vertical adjustment (no turn expected unless wrist is omitted below).
      wy = wy > 0.6 ? wy - 0.12 : wy + 0.12;
      restingFrames = 2;
    } else {
      // Stationary jitter.
      wx += (rand() - 0.5) * 0.008;
      wy += (rand() - 0.5) * 0.006;
    }
    wx = Math.min(0.95, Math.max(0.05, wx));
    wy = Math.min(0.92, Math.max(0.08, wy));
    if (useWrist) {
      // Palm x/y is intentionally unrelated noise: the state machine must follow wristX/wristY.
      frames.push({ active: true, x: Math.min(0.95, Math.max(0.05, wx + 0.22)), y: wy, wristX: wx, wristY: wy, t });
    } else {
      // Legacy frames without wristX: palm x/y mirrors the same trajectory for the fallback path.
      frames.push({ active: true, x: wx, y: wy, t });
    }
  }
  return frames;
}

test("long deterministic session (4000 frames, mixed wrist/legacy): canonical snapshots, consistent events, replayable", () => {
  const frames = makeSessionFrames(4000, 0x5eed1234);
  const runOnce = () => {
    let state = createPhotoSwipeState();
    const out = [];
    let turns = 0;
    let previousTurnAt = null;
    let previousPhase = "idle";
    let previousWasReset = true;
    for (const input of frames) {
      const before = JSON.stringify(state);
      const r = stepPhotoSwipe(state, input);

      assert.equal(JSON.stringify(state), before, "the previous snapshot is never mutated");
      assert.notStrictEqual(r.state, state);
      assert.notStrictEqual(r.state.history, state.history);
      assert.deepEqual(Object.keys(r), ["state", "turn"]);
      assertCanonicalState(r.state);
      assert.ok(r.turn === -1 || r.turn === 0 || r.turn === 1);
      assert.ok(JSON.stringify(r.state).length < 1400);
      for (const key of ["anchorX", "anchorY", "since", "dx", "dy", "velocity"]) {
        assert.ok(Number.isFinite(r.state[key]), `${key} stays finite`);
      }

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
        Number.isFinite(input.t) &&
        (input.wristX === undefined || (typeof input.wristX === "number" && Number.isFinite(input.wristX) && input.wristX >= 0 && input.wristX <= 1)) &&
        (input.wristY === undefined || (typeof input.wristY === "number" && Number.isFinite(input.wristY) && input.wristY >= 0 && input.wristY <= 1));

      if (!validActive) {
        assert.equal(r.turn, 0);
        assert.deepEqual(r.state, IDLE);
      }
      if (r.state.phase === "idle") {
        assert.deepEqual(r.state, IDLE);
        assert.equal(r.turn, 0);
      } else if (r.turn === 0 && r.state.phase === "arming" && !previousWasReset && previousPhase !== "arming") {
        assert.fail(`unexpected fall back to arming from ${previousPhase} at t=${input.t}`);
      }
      if (r.state.phase === "rearm") {
        assert.ok(r.state.stillSince === null || Number.isFinite(r.state.stillSince));
        assert.equal(r.state.lastTurn === 1 || r.state.lastTurn === -1, true);
      }
      if (r.turn !== 0) {
        turns += 1;
        assert.equal(r.state.phase, "rearm");
        assert.equal(r.state.lastTurn, r.turn);
        assert.equal(r.state.lastTurnAt, input.t);
        assert.equal(r.state.lastT, input.t);
        assert.equal(r.state.since, input.t);
        assert.equal(r.state.stillSince, null);
        assert.equal(r.state.dx, 0);
        assert.equal(r.state.dy, 0);
        assert.equal(r.state.history.length, 3, "a turn resets the trajectory to the current sample");
        const usedX = input.wristX !== undefined ? input.wristX : input.x;
        const usedY = input.wristY !== undefined ? input.wristY : input.y;
        assert.equal(r.state.anchorX, usedX);
        assert.equal(r.state.anchorY, usedY);
        assert.equal(r.state.history[1], usedX);
        assert.equal(r.state.history[2], usedY);
        // Direction: left (negative velocity) is +1 (next), right is -1 (previous).
        assert.equal(Math.sign(r.state.velocity) === -r.turn, true, "turn sign opposes horizontal motion");
        if (previousTurnAt !== null) {
          assert.ok(input.t - previousTurnAt >= DEFAULTS.cooldownMs + 19, "turns are spaced by at least cooldown + one frame");
        }
        previousTurnAt = input.t;
      }

      previousWasReset = r.state.phase === "idle" || (r.state.phase === "arming" && (previousPhase === "idle" || previousWasReset));
      previousPhase = r.state.phase;
      state = r.state;
      out.push(r);
    }
    return { out, turns, finalState: state };
  };

  const first = runOnce();
  assert.ok(first.turns >= 12, `a busy 4000-frame session should contain turns (got ${first.turns})`);
  const second = runOnce();
  assert.equal(second.turns, first.turns);
  assert.deepEqual(second.out, first.out);
  assert.deepEqual(second.finalState, first.finalState);
});

test("garbage fuzz: arbitrary bad snapshots and inputs never throw and never emit a turn", () => {
  const rand = mulberry32(0xbadc0de);
  const armed = armAt(0.5, 0.5, 1000);
  const rearm = standardLeftTurn();
  const stillRearm = stepAt(rearm, 0.38, 1220, 0.5).state;
  const badStates = [
    null, undefined, 0, 1, -1, "", "armed", true, false, [], {}, () => {}, Symbol("s"),
    { phase: "idle" }, { phase: "armed" }, { ...armed, phase: "nope" },
    { ...armed, anchorX: NaN }, { ...armed, lastT: "1070" }, { ...stillRearm, stillSince: 1300 },
    { ...armed, history: null }, { ...armed, history: [1070, 0.5] }, { ...armed, history: [...armed.history, NaN, 0.5, 0.5] },
    { ...armed, velocity: NaN, direction: 0 }, { ...armed, velocity: 0.1, direction: -1 },
    { ...rearm, stillSince: 1300 }, { ...rearm, history: [] }, { ...turnedWithNaNHistory(armed) },
  ];
  const badInputs = [
    null, undefined, 0, 1, -1, "", "active", true, false, [], {}, () => {}, Symbol("i"),
    { active: true },
    { active: true, x: NaN, y: 0.5, t: 1000 },
    { active: true, x: 0.5, y: Infinity, t: 1000 },
    { active: true, x: 0.5, y: 0.5, t: undefined },
    { active: true, x: 2, y: 0.5, t: 1000 },
    { active: true, x: 0.5, y: 0.5, t: "1000" },
    { active: true, x: 0.5, y: 0.5, wristX: NaN, wristY: 0.5, t: 1000 },
    { active: true, x: 0.5, y: 0.5, wristX: 2, wristY: 0.5, t: 1000 },
    { active: true, x: 0.5, y: 0.5, wristX: 0.5, wristY: "0.5", t: 1000 },
    { active: "true", x: 0.5, y: 0.5, t: 1000 },
    { active: 1, x: 0.5, y: 0.5, t: 1000 },
    { active: false, x: 0.5, y: 0.5, wristX: 0.5, wristY: 0.5, t: 1000 },
    { x: 0.5, y: 0.5, t: 1000 },
  ];
  function turnedWithNaNHistory() {
    return { ...rearm, history: [1190, 0.38, 0.5, 1220, 0.38, NaN] };
  }

  for (let i = 0; i < 3000; i++) {
    const badState = badStates[Math.floor(rand() * badStates.length)];
    const badInput = badInputs[Math.floor(rand() * badInputs.length)];
    const r = stepPhotoSwipe(badState, badInput);
    assert.equal(r.turn, 0);
    assert.deepEqual(r.state, IDLE);
    assert.deepEqual(Object.keys(r.state), STATE_KEYS);
    assert.notStrictEqual(r.state, badState);
    assert.deepEqual(Object.keys(r), ["state", "turn"]);
  }

  // Garbage state with a valid active frame is simply a fresh arming session, never a turn.
  for (const badState of badStates) {
    if (badState === null || typeof badState !== "object" || badState instanceof Symbol) continue;
    const r = stepPhotoSwipe(badState, wristFrameInput(0.36, 5000, 0.2));
    assert.equal(r.turn, 0);
    assert.equal(r.state.phase, "arming");
    assert.equal(r.state.anchorX, 0.36);
    assert.equal(r.state.anchorY, 0.2);
    assert.equal(r.state.since, 5000);
    assert.equal(r.state.lastT, 5000);
    assert.equal(r.state.lastTurn, 0);
    assert.equal(r.state.lastTurnAt, null);
    assertCanonicalState(r.state);
  }

  // Fuzz for exceptions only on random *plausible* active frames with arbitrary junk text states:
  // whatever the result, it must be a canonical idle or active snapshot with turn in {-1,0,1}.
  const fuzzRand = mulberry32(0xf00d5eed);
  let s = createPhotoSwipeState();
  let t = 100;
  for (let i = 0; i < 1500; i++) {
    t += 1 + Math.floor(fuzzRand() * 50);
    const roll = fuzzRand();
    let input;
    if (roll < 0.1) input = badInputs[Math.floor(fuzzRand() * badInputs.length)];
    else {
      input = {
        active: fuzzRand() < 0.95,
        x: Math.min(1, Math.max(0, 0.5 + (fuzzRand() - 0.5) * 0.4)),
        y: Math.min(1, Math.max(0, 0.5 + (fuzzRand() - 0.5) * 0.3)),
        t,
      };
      if (fuzzRand() < 0.5) {
        input.wristX = Math.min(1, Math.max(0, 0.5 + (fuzzRand() - 0.5) * 0.4));
        input.wristY = Math.min(1, Math.max(0, 0.5 + (fuzzRand() - 0.5) * 0.3));
      }
    }
    const before = JSON.stringify(s);
    const r = stepPhotoSwipe(s, input);
    assert.equal(JSON.stringify(s), before);
    assertCanonicalState(r.state);
    assert.ok(r.turn === -1 || r.turn === 0 || r.turn === 1);
    if (r.turn !== 0) assert.equal(r.state.phase, "rearm");
    s = r.state;
  }
});

test("v1.5 QA pacing compatibility: synthetic 40 ms frames, a 0.2 travel over 7 steps and a 330 ms wait still work", () => {
  // Mirrors the module-level shape of the v1.5 Chrome QA probe (which drives the app with
  // simulated hands): 40 ms gaps, jitter .51/.49, a vertical jump to y=.7, seven left frames of
  // .2 total, then 330 ms pause and a rightward return of .18 over six frames. No browser here.
  // A) Left stroke after jitter + vertical jump.
  let s = createPhotoSwipeState();
  const leftEvents = [];
  const sendL = (t, x, y = 0.5) => {
    const r = stepPhotoSwipe(s, { active: true, x, y, t });
    if (r.turn !== 0) leftEvents.push({ t, turn: r.turn });
    s = r.state;
    return r;
  };
  sendL(0, 0.5, 0.5);
  assert.equal(sendL(220, 0.5, 0.5).state.phase, "armed");
  sendL(260, 0.51, 0.5);
  sendL(300, 0.49, 0.5);
  sendL(340, 0.5, 0.7);
  const trace = [];
  for (let i = 1; i <= 7; i++) {
    sendL(340 + 40 * i, 0.5 - (0.2 * i) / 7, 0.7);
    trace.push(s.phase);
  }
  assert.deepEqual(leftEvents, [{ t: 540, turn: 1 }], "left stroke turns exactly once, by frame 5 of 7");
  assert.equal(s.phase, "rearm");
  assert.equal(s.lastTurn, 1);
  assert.equal(s.lastTurnAt, 540);
  assert.equal(s.lastTurn, 1, "continuing to frame 7 did not chain another turn");
  assert.ok(trace.includes("rearm"));
  // The remaining two moving frames must not re-arm: the hand is still moving at ~.71 widths/s.
  assert.equal(s.stillSince, null);

  // B) Left stroke, 330 ms pause, rightward return. Arming from a fresh eligibility run.
  s = createPhotoSwipeState();
  const events = [];
  const send = (t, x, y = 0.5) => {
    const r = stepPhotoSwipe(s, { active: true, x, y, t });
    if (r.turn !== 0) events.push({ t, turn: r.turn });
    s = r.state;
    return r;
  };
  send(0, 0.5);
  send(220, 0.5);
  assert.equal(s.phase, "armed");
  for (let i = 1; i <= 7; i++) send(260 + 40 * i, 0.5 - (0.2 * i) / 7, 0.5);
  assert.deepEqual(events, [{ t: 420, turn: 1 }]);
  assert.equal(s.phase, "rearm");
  // 330 ms after the last frame (which was 120 ms after the turn), a single frame at .3 re-arms.
  const afterWait = send(540 + 330, 0.3, 0.5);
  assert.equal(afterWait.turn, 0);
  assert.equal(afterWait.state.phase, "armed", "330 ms pause is enough to re-arm at .3");
  assert.equal(afterWait.state.anchorX, 0.3);
  assert.equal(afterWait.state.anchorY, 0.5);
  assert.equal(afterWait.state.lastTurn, 1);
  assert.equal(afterWait.state.lastTurnAt, 420);
  // Return right by .18 over six frames at 40 ms: turns -1 once (frame 4), index would go back.
  for (let i = 1; i <= 6; i++) send(870 + 40 * i, 0.3 + (0.18 * i) / 6, 0.5);
  assert.deepEqual(events, [{ t: 420, turn: 1 }, { t: 1030, turn: -1 }]);
  assert.equal(s.phase, "rearm");
  assert.equal(s.lastTurn, -1);
  assert.equal(s.lastTurnAt, 1030);
});
