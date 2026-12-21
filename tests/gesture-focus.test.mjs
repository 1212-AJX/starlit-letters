// Run with: node --test tests/gesture-focus.test.mjs
//
// Pure state-machine tests for js/gesture-focus.js. The module has no DOM or Three.js imports, so
// it runs under plain Node exactly as it does in the browser. Tokens below are mostly strings; a
// dedicated test also proves arbitrary non-null identities (objects, 0, "") and === comparison.

import test from "node:test";
import assert from "node:assert/strict";

import {
  PINCH_FOCUS_IDLE,
  createPinchFocusState,
  stepPinchFocus,
} from "../js/gesture-focus.js";

const IDLE = { active: false, owned: null, claimed: false };
const SEARCHING = { active: true, owned: null, claimed: false };
const YIELDED = { active: true, owned: null, claimed: true };
const owning = (token) => ({ active: true, owned: token, claimed: true });

/** A frame on which the committed gesture is "pinch". */
function pinch(overrides = {}) {
  return { gesture: "pinch", focused: null, candidate: "photo-a", canAcquire: true, ...overrides };
}

/** A frame on which the pinch is over. */
function release(overrides = {}) {
  return { gesture: "none", focused: null, candidate: null, canAcquire: true, ...overrides };
}

/** Assert the complete { state, open, close } response of one step. */
function expectStep(result, state, open = null, close = null) {
  assert.deepEqual(
    Object.keys(result).sort(),
    ["close", "open", "state"],
    "response has exactly state / open / close",
  );
  assert.deepEqual(result, { state, open, close });
}

test("createPinchFocusState: exact idle shape, fresh mutable object on every call", () => {
  const a = createPinchFocusState();
  assert.deepEqual(a, IDLE);
  assert.deepEqual(Object.keys(a), ["active", "owned", "claimed"]);
  assert.equal(Array.isArray(a), false);

  const b = createPinchFocusState();
  assert.notStrictEqual(a, b, "states are never shared between calls");
  a.active = true;
  a.owned = "mutated";
  a.claimed = true;
  assert.deepEqual(b, IDLE, "mutating one snapshot must not affect another");
  assert.deepEqual(createPinchFocusState(), IDLE);

  assert.deepEqual(PINCH_FOCUS_IDLE, IDLE, "exported idle template matches the documented shape");
  assert.equal(Object.isFrozen(PINCH_FOCUS_IDLE), true, "the exported template is immutable");
});

test("non-pinch gestures never open: wrong casing, wrong types and idle frames are all inert", () => {
  const notPinch = [
    "none", "fist", "open", "lost", "release", "", "PINCH", "Pinch", " pinch", "pinch ", "pinching",
    "grab", 1, true, {}, [], null, undefined,
  ];
  for (const gesture of notPinch) {
    const frame = { gesture, focused: null, candidate: "photo-a", canAcquire: true };
    expectStep(stepPinchFocus(createPinchFocusState(), frame), IDLE);
  }

  // Missing gesture / missing input / null input all mean "no pinch".
  expectStep(stepPinchFocus(createPinchFocusState(), {}), IDLE);
  expectStep(stepPinchFocus(createPinchFocusState(), { focused: "photo-a", candidate: "photo-a" }), IDLE);
  expectStep(stepPinchFocus(createPinchFocusState()), IDLE);
  expectStep(stepPinchFocus(), IDLE);
  expectStep(stepPinchFocus(undefined, null), IDLE);
  expectStep(stepPinchFocus(createPinchFocusState(), null), IDLE);

  const before = createPinchFocusState();
  const after = stepPinchFocus(before, release());
  expectStep(after, IDLE);
  assert.notStrictEqual(after.state, before, "even a no-op step returns a fresh snapshot");
  assert.deepEqual(before, IDLE);
});

test("acquires on the very first pinch frame and emits open exactly once", () => {
  const start = createPinchFocusState();
  const first = stepPinchFocus(start, pinch({ candidate: "photo-a" }));
  assert.notStrictEqual(first.state, start, "returns a new snapshot, never the input object");
  expectStep(first, owning("photo-a"), "photo-a");
  assert.deepEqual(start, IDLE, "the caller's old snapshot is left alone");

  // While the session is claimed, nothing re-opens: same candidate, a different candidate, none.
  let state = first.state;
  for (const candidate of ["photo-a", "photo-b", "photo-c", null, "photo-a"]) {
    const held = stepPinchFocus(state, pinch({ focused: "photo-a", candidate }));
    expectStep(held, owning("photo-a"));
    state = held.state;
  }
});

test("searching session retries every frame and opens once a candidate appears", () => {
  let state = createPinchFocusState();
  for (const candidate of [null, undefined, null]) {
    const out = stepPinchFocus(state, pinch({ candidate }));
    expectStep(out, SEARCHING);
    state = out.state;
  }

  let out = stepPinchFocus(state, pinch({ candidate: "photo-a" }));
  expectStep(out, owning("photo-a"), "photo-a");
  out = stepPinchFocus(out.state, pinch({ focused: "photo-a", candidate: "photo-b" }));
  expectStep(out, owning("photo-a"));

  // Releasing a search that never acquired anything closes nothing.
  expectStep(stepPinchFocus(state, release()), IDLE);
});

test("a photo already focused before the pinch is not stolen, opened or closed", () => {
  let out = stepPinchFocus(createPinchFocusState(), pinch({ focused: "user-photo", candidate: "photo-a" }));
  expectStep(out, YIELDED);
  let state = out.state;

  // Holding the pinch never acquires anything in this session — not even after the user closes
  // their own photo or the candidate under the anchor changes.
  for (const frame of [
    pinch({ focused: "user-photo", candidate: "photo-a" }),
    pinch({ focused: "user-photo", candidate: "photo-b" }),
    pinch({ focused: "user-photo", candidate: null }),
    pinch({ focused: null, candidate: "photo-a" }), // the user closed their photo mid-pinch
    pinch({ focused: null, candidate: "photo-b" }),
  ]) {
    out = stepPinchFocus(state, frame);
    expectStep(out, YIELDED);
    state = out.state;
  }
  expectStep(stepPinchFocus(state, release({ focused: null, candidate: "photo-a" })), IDLE);

  // Second session: the user still has their photo open at pinch start; releasing keeps it open.
  out = stepPinchFocus(createPinchFocusState(), pinch({ focused: "user-photo", candidate: "photo-a" }));
  expectStep(out, YIELDED);
  out = stepPinchFocus(out.state, release({ focused: "user-photo", candidate: "photo-a" }));
  expectStep(out, IDLE);

  // Existing focus wins even when it is the very photo the pinch is hovering: no open, no close.
  out = stepPinchFocus(createPinchFocusState(), pinch({ focused: "photo-a", candidate: "photo-a" }));
  expectStep(out, YIELDED);
  out = stepPinchFocus(out.state, release({ focused: "photo-a", candidate: "photo-a" }));
  expectStep(out, IDLE);
});

test("a photo focused while the session is still searching claims it without an open", () => {
  let out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: null }));
  expectStep(out, SEARCHING);
  out = stepPinchFocus(out.state, pinch({ candidate: null }));
  expectStep(out, SEARCHING);

  // The user clicks a photo while the pinch is held, before any candidate was acquired.
  out = stepPinchFocus(out.state, pinch({ focused: "photo-u", candidate: "photo-a" }));
  expectStep(out, YIELDED);

  // Closing that photo during the same press does not turn the session into an acquiring one.
  out = stepPinchFocus(out.state, pinch({ focused: null, candidate: "photo-a" }));
  expectStep(out, YIELDED);
  out = stepPinchFocus(out.state, release({ focused: "photo-u", candidate: "photo-a" }));
  expectStep(out, IDLE);
});

test("closing the pinch-opened photo mid-session neither reopens it nor triggers a close", () => {
  let out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: "photo-a" }));
  expectStep(out, owning("photo-a"), "photo-a");
  let state = out.state;

  // The user closes photo-a (Esc / "收好") while the pinch is still being held.
  for (let i = 0; i < 6; i++) {
    out = stepPinchFocus(state, pinch({ focused: null, candidate: "photo-a" }));
    expectStep(out, owning("photo-a"));
    assert.strictEqual(out.open, null, "the same press must never re-open its photo");
    state = out.state;
  }
  // A different candidate under the still-held pinch must not be opened either.
  out = stepPinchFocus(state, pinch({ focused: null, candidate: "photo-b" }));
  expectStep(out, owning("photo-a"));
  // Release after the user closed it: focused is null, so close must be null too.
  out = stepPinchFocus(out.state, release({ focused: null, candidate: "photo-a" }));
  expectStep(out, IDLE);
});

test("after a mid-pinch switch to another photo, release leaves the new photo alone and closes nothing", () => {
  let out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: "photo-a" }));
  expectStep(out, owning("photo-a"), "photo-a");
  let state = out.state;

  // The user flips to photo-b (keys / dock / click) while the same pinch is still held.
  out = stepPinchFocus(state, pinch({ focused: "photo-b", candidate: "photo-b" }));
  expectStep(out, owning("photo-a"));
  state = out.state;
  out = stepPinchFocus(state, pinch({ focused: "photo-b", candidate: "photo-a" }));
  expectStep(out, owning("photo-a"));

  // Release while photo-b is focused: the owned photo-a is no longer the focused photo.
  out = stepPinchFocus(out.state, { gesture: "open", focused: "photo-b", candidate: "photo-b" });
  expectStep(out, IDLE);
  assert.strictEqual(out.close, null);

  // Starting again does not carry photo-a ownership over into the new session.
  out = stepPinchFocus(out.state, pinch({ focused: "photo-b", candidate: "photo-a" }));
  expectStep(out, YIELDED);
  out = stepPinchFocus(out.state, release({ focused: "photo-b", candidate: "photo-a" }));
  expectStep(out, IDLE);
});

test("release closes the still-focused owned photo once — fist, open, none and a lost hand are equivalent", () => {
  const nonPinchGestures = [
    "none", "fist", "open", "lost", "", null, undefined, "PINCH", "Pinch", "pinch ", "pinching", 1, true, {},
  ];
  for (const gesture of nonPinchGestures) {
    let out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: "photo-a" }));
    expectStep(out, owning("photo-a"), "photo-a");
    // Still pressed with the owned photo focused: nothing happens.
    out = stepPinchFocus(out.state, pinch({ focused: "photo-a", candidate: "photo-a" }));
    expectStep(out, owning("photo-a"));

    const rel = { gesture, focused: "photo-a", candidate: "photo-a", canAcquire: true };
    const ended = stepPinchFocus(out.state, rel);
    expectStep(ended, IDLE, null, "photo-a");
    assert.strictEqual(ended.close, "photo-a");
    // Release is one-shot: stepping the returned idle state again stays silent.
    expectStep(stepPinchFocus(ended.state, rel), IDLE);
    expectStep(stepPinchFocus(ended.state, release({ focused: "photo-a" })), IDLE);
  }

  // A missing gesture field is the same release as gesture: "none" (the app's lost-hand frames).
  for (const frame of [{ focused: "photo-a" }, { focused: "photo-a", candidate: "photo-a" }]) {
    let out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: "photo-a" }));
    out = stepPinchFocus(out.state, frame);
    expectStep(out, IDLE, null, "photo-a");
  }

  // With no input at all there is no focused information, so the session ends without closing.
  let out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: "photo-a" }));
  expectStep(stepPinchFocus(out.state), IDLE);
  out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: "photo-a" }));
  expectStep(stepPinchFocus(out.state, null), IDLE);
});

test("canAcquire=false keeps an unclaimed session searching; a later true acquires on that frame", () => {
  let state = createPinchFocusState();
  for (const frame of [
    pinch({ candidate: "photo-a", canAcquire: false }),
    pinch({ candidate: "photo-a", canAcquire: false }),
    pinch({ candidate: "photo-b", canAcquire: false }),
    pinch({ candidate: null, canAcquire: false }),
    pinch({ candidate: "photo-a", canAcquire: false }),
  ]) {
    const out = stepPinchFocus(state, frame);
    expectStep(out, SEARCHING);
    state = out.state;
  }
  // Releasing while blocked and unowned closes nothing.
  expectStep(stepPinchFocus(state, release({ canAcquire: false })), IDLE);

  // Still blocked for one more frame, then unblocked with a candidate under the anchor.
  let out = stepPinchFocus(state, pinch({ candidate: "photo-a", canAcquire: false }));
  expectStep(out, SEARCHING);
  out = stepPinchFocus(out.state, pinch({ candidate: "photo-b", canAcquire: true }));
  expectStep(out, owning("photo-b"), "photo-b");
  out = stepPinchFocus(out.state, pinch({ focused: "photo-b", candidate: "photo-a" }));
  expectStep(out, owning("photo-b"));

  // canAcquire=true is the default when the field is omitted, undefined or null.
  for (const frame of [
    { gesture: "pinch", focused: null, candidate: "photo-c" },
    { gesture: "pinch", focused: null, candidate: "photo-c", canAcquire: undefined },
    { gesture: "pinch", focused: null, candidate: "photo-c", canAcquire: null },
  ]) {
    expectStep(stepPinchFocus(createPinchFocusState(), frame), owning("photo-c"), "photo-c");
  }
});

test("canAcquire only gates acquisition: existing focus still claims and owned release still closes", () => {
  // The focused-photo check comes first: a photo already open claims the session even while
  // acquiring is blocked, so later unblocking cannot open anything in this session.
  let out = stepPinchFocus(
    createPinchFocusState(),
    pinch({ focused: "user-photo", candidate: "photo-a", canAcquire: false }),
  );
  expectStep(out, YIELDED);
  out = stepPinchFocus(out.state, pinch({ focused: null, candidate: "photo-a", canAcquire: true }));
  expectStep(out, YIELDED);
  out = stepPinchFocus(out.state, release({ focused: "user-photo", canAcquire: true }));
  expectStep(out, IDLE);

  // Once a photo is owned, canAcquire flipping to false never blocks its release.
  out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: "photo-a" }));
  expectStep(out, owning("photo-a"), "photo-a");
  out = stepPinchFocus(out.state, pinch({ focused: "photo-a", candidate: "photo-a", canAcquire: false }));
  expectStep(out, owning("photo-a"));
  out = stepPinchFocus(out.state, release({ focused: "photo-a", canAcquire: false }));
  expectStep(out, IDLE, null, "photo-a");
});

test("a new pinch is a fresh session: release returns to idle and the next pinch opens again", () => {
  let state = createPinchFocusState();
  for (const token of ["photo-a", "photo-b", "photo-a"]) {
    let out = stepPinchFocus(state, pinch({ candidate: token }));
    expectStep(out, owning(token), token);
    out = stepPinchFocus(out.state, pinch({ focused: token, candidate: token }));
    expectStep(out, owning(token));
    out = stepPinchFocus(out.state, { gesture: "fist", focused: token, candidate: token });
    expectStep(out, IDLE, null, token);
    state = out.state;

    // Non-pinch frames between presses stay idle and silent.
    expectStep(stepPinchFocus(state, { gesture: "open", focused: null, candidate: token }), IDLE);
    expectStep(stepPinchFocus(state, { gesture: "none", focused: token, candidate: token }), IDLE);
  }

  // Even a session that yielded to a user photo (owned=null) resets cleanly: the next pinch after
  // release may acquire and open a candidate.
  let out = stepPinchFocus(createPinchFocusState(), pinch({ focused: "user-photo", candidate: "photo-a" }));
  expectStep(out, YIELDED);
  out = stepPinchFocus(out.state, release({ focused: "user-photo", candidate: "photo-a" }));
  expectStep(out, IDLE);
  out = stepPinchFocus(out.state, pinch({ focused: null, candidate: "photo-c" }));
  expectStep(out, owning("photo-c"), "photo-c");
});

test("does not mutate its inputs, always returns a fresh state object, and is deterministic", () => {
  const token = Object.freeze({ id: "photo-a" });
  const input = Object.freeze({ gesture: "pinch", focused: null, candidate: token, canAcquire: true });
  const inputBefore = { ...input };
  const idle = Object.freeze(createPinchFocusState());
  const idleBefore = { ...idle };

  const first = stepPinchFocus(idle, input);
  assert.deepEqual(idle, idleBefore);
  assert.deepEqual(input, inputBefore);
  assert.strictEqual(first.state.owned, token);
  assert.notStrictEqual(first.state, idle);
  assert.notStrictEqual(first.state, input);
  expectStep(first, owning(token), token);

  // Frozen state snapshots go through a whole lifecycle without being written to.
  const frames = [
    input,
    Object.freeze({ gesture: "pinch", focused: token, candidate: token, canAcquire: true }),
    Object.freeze({ gesture: "pinch", focused: token, candidate: "photo-b", canAcquire: true }),
    Object.freeze({ gesture: "none", focused: token, candidate: token, canAcquire: true }),
    Object.freeze({ gesture: "none", focused: token, candidate: token, canAcquire: true }),
  ];
  let state = idle;
  const snapshots = [{ ...idle }];
  for (const frame of frames) {
    const before = { ...frame };
    const out = stepPinchFocus(state, frame);
    assert.deepEqual(frame, before, "input object must not be written to");
    assert.notStrictEqual(out.state, state, "state snapshot is fresh even on no-op frames");
    assert.notStrictEqual(out.state, frame);
    snapshots.push({ ...out.state });
    state = Object.freeze(out.state); // the next call must also cope with frozen snapshots
  }
  assert.deepEqual(idle, idleBefore);
  assert.deepEqual(frames[0], inputBefore);
  assert.deepEqual(snapshots, [
    { ...IDLE },
    owning(token),
    owning(token),
    owning(token),
    { ...IDLE },
    { ...IDLE },
  ]);

  // Deterministic: the same (state, input) pair produces equal, independent responses.
  const a = stepPinchFocus(idle, input);
  const b = stepPinchFocus(idle, input);
  assert.deepEqual(a, b);
  assert.notStrictEqual(a, b);
  assert.notStrictEqual(a.state, b.state);
  assert.strictEqual(a.open, token);
  assert.strictEqual(b.open, token);
});

test("null, undefined, primitive and inconsistent legacy states are handled like a fresh idle state", () => {
  const badStates = [
    null, undefined, 0, 1, "", "pinch", true, false, Symbol("state"), () => {}, [],
    { active: "true", claimed: true, owned: "photo-old" },
    { active: 1, claimed: true, owned: "photo-old" },
    { owned: "photo-old", claimed: true },
  ];
  for (const bad of badStates) {
    expectStep(stepPinchFocus(bad, release({ focused: "photo-old", candidate: "photo-a" })), IDLE);
    expectStep(stepPinchFocus(bad, pinch({ candidate: "photo-new" })), owning("photo-new"), "photo-new");
  }

  // Inactive snapshots may carry leftover fields; they are idle, own nothing and close nothing.
  const inactive = { active: false, owned: "photo-old", claimed: true };
  expectStep(stepPinchFocus(inactive, release({ focused: "photo-old" })), IDLE);
  expectStep(stepPinchFocus(inactive, pinch({ candidate: "photo-new" })), owning("photo-new"), "photo-new");

  // Extra fields on an otherwise valid snapshot are ignored and dropped from the canonical output.
  let out = stepPinchFocus(
    { active: true, claimed: true, owned: "photo-a", extra: 1, lastFocused: "junk" },
    pinch(),
  );
  expectStep(out, owning("photo-a"));
  assert.deepEqual(Object.keys(out.state), ["active", "owned", "claimed"]);
  out = stepPinchFocus(out.state, release({ focused: "photo-a" }));
  expectStep(out, IDLE, null, "photo-a");

  // A malformed "unclaimed" snapshot that still carries owned is read as searching and owns
  // nothing: it cannot close a photo it never acquired. `claimed` true with no owner, on the
  // other hand, is the valid representation of a session that yielded to an existing focus.
  expectStep(
    stepPinchFocus({ active: true, owned: "photo-a", claimed: false }, release({ focused: "photo-a" })),
    IDLE,
  );
  expectStep(stepPinchFocus({ active: true, owned: "photo-a" }, release({ focused: "photo-a" })), IDLE);
  out = stepPinchFocus({ active: true, owned: "photo-a", claimed: false }, pinch({ candidate: "photo-b" }));
  expectStep(out, owning("photo-b"), "photo-b");
  expectStep(
    stepPinchFocus({ active: true, claimed: true, owned: undefined }, release({ focused: "photo-a" })),
    IDLE,
  );
  expectStep(
    stepPinchFocus({ active: true, claimed: true, owned: undefined }, pinch({ candidate: "photo-b" })),
    YIELDED,
  );

  // Primitive / null inputs mean "no gesture"; undefined fields fall back to their defaults.
  expectStep(stepPinchFocus(createPinchFocusState(), 0), IDLE);
  expectStep(stepPinchFocus(createPinchFocusState(), "pinch"), IDLE);
  expectStep(stepPinchFocus(createPinchFocusState(), { gesture: "pinch" }), SEARCHING);
  out = stepPinchFocus(createPinchFocusState(), {
    gesture: "pinch", focused: undefined, candidate: "photo-a", canAcquire: undefined,
  });
  expectStep(out, owning("photo-a"), "photo-a");
  out = stepPinchFocus(out.state, { gesture: "none", focused: undefined, candidate: undefined });
  expectStep(out, IDLE);
});

test("tokens are arbitrary non-null identities: falsy values work and equality is by identity (===)", () => {
  // Falsy but non-null tokens are valid; events carry the exact value rather than a coerced boolean.
  for (const token of [0, ""]) {
    let out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: token }));
    expectStep(out, { active: true, owned: token, claimed: true }, token);
    assert.strictEqual(out.state.owned, token);
    assert.strictEqual(out.open, token);
    out = stepPinchFocus(out.state, release({ focused: token }));
    expectStep(out, IDLE, null, token);
    assert.strictEqual(out.close, token);

    // A falsy *focused* value still counts as an existing photo: the pinch must yield.
    out = stepPinchFocus(createPinchFocusState(), pinch({ focused: token, candidate: "photo-a" }));
    expectStep(out, YIELDED);
    out = stepPinchFocus(out.state, release({ focused: token, candidate: "photo-a" }));
    expectStep(out, IDLE);
  }

  // Object tokens are compared by reference: an equally-shaped clone is a different photo.
  const photoA = { id: "A" };
  const sameLooking = { id: "A" };
  let out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: photoA }));
  assert.strictEqual(out.open, photoA);
  assert.strictEqual(out.state.owned, photoA);
  expectStep(out, owning(photoA), photoA);

  out = stepPinchFocus(out.state, pinch({ focused: sameLooking, candidate: sameLooking }));
  assert.strictEqual(out.open, null);
  assert.strictEqual(out.close, null);
  assert.strictEqual(out.state.owned, photoA);
  const releasedByClone = stepPinchFocus(out.state, release({ focused: sameLooking }));
  assert.strictEqual(releasedByClone.close, null, "a look-alike object is not the owned photo");
  expectStep(releasedByClone, IDLE);

  out = stepPinchFocus(createPinchFocusState(), pinch({ candidate: photoA }));
  const releasedByReference = stepPinchFocus(out.state, release({ focused: photoA }));
  assert.strictEqual(releasedByReference.close, photoA);
  expectStep(releasedByReference, IDLE, null, photoA);
});

test("stepping is idempotent while a state persists: repeated identical frames produce no extra events", () => {
  // Searching: identical frame, identical silent snapshot every time.
  let state = createPinchFocusState();
  let firstSearch = null;
  for (let i = 0; i < 10; i++) {
    const out = stepPinchFocus(state, pinch({ candidate: null }));
    expectStep(out, SEARCHING);
    if (firstSearch === null) firstSearch = out;
    else assert.deepEqual(out, firstSearch);
    state = out.state;
  }

  // Claimed: the same input keeps returning the same state and never repeats open.
  let out = stepPinchFocus(state, pinch({ candidate: "photo-a" }));
  expectStep(out, owning("photo-a"), "photo-a");
  state = out.state;
  for (let i = 0; i < 10; i++) {
    out = stepPinchFocus(state, pinch({ candidate: "photo-a", focused: i === 0 ? null : "photo-a" }));
    expectStep(out, owning("photo-a"));
    state = out.state;
  }

  // Release: close appears on the first release frame only; further frames stay idle and silent.
  out = stepPinchFocus(state, release({ focused: "photo-a" }));
  expectStep(out, IDLE, null, "photo-a");
  for (let i = 0; i < 10; i++) {
    out = stepPinchFocus(out.state, release({ focused: "photo-a" }));
    expectStep(out, IDLE);
  }
});

test("mixed timeline: hold, mouse takeover, yielded press and lost hand across several sessions", () => {
  let state = createPinchFocusState();
  const events = [];
  const feed = (frame) => {
    const out = stepPinchFocus(state, frame);
    if (out.open !== null) events.push(["open", out.open]);
    if (out.close !== null) events.push(["close", out.close]);
    state = out.state;
    return out;
  };

  // Session 1: two empty hover frames, then photo-b opens on the third.
  feed(pinch({ candidate: null }));
  feed(pinch({ candidate: null }));
  feed(pinch({ candidate: "photo-b" }));
  feed(pinch({ focused: "photo-b", candidate: "photo-b" }));
  feed(pinch({ focused: "photo-b", candidate: "photo-a" }));
  // User presses "next photo" while the pinch is still held: photo-c becomes focused.
  feed(pinch({ focused: "photo-c", candidate: "photo-c" }));
  // The hand opens: photo-c is not owned, so nothing closes and the machine returns to idle.
  feed({ gesture: "open", focused: "photo-c", candidate: "photo-c" });
  feed({ gesture: "none", focused: "photo-c", candidate: "photo-c" });
  // Session 2: photo-c is already focused, so the pinch yields; releasing keeps photo-c open.
  feed(pinch({ focused: "photo-c", candidate: "photo-b" }));
  feed(pinch({ focused: "photo-c", candidate: "photo-b" }));
  feed({ gesture: "none", focused: "photo-c", candidate: "photo-b" });
  // Session 3: photo-c was closed; the pinch opens photo-a, and the hand getting lost closes it.
  feed(pinch({ focused: null, candidate: "photo-a" }));
  feed(pinch({ focused: "photo-a", candidate: "photo-a" }));
  feed({ gesture: "none", focused: "photo-a", candidate: "photo-a" });
  // Session 4: a brand-new pinch opens again.
  feed(pinch({ focused: null, candidate: "photo-b" }));
  feed({ gesture: "fist", focused: "photo-b", candidate: "photo-b" });

  assert.deepEqual(events, [
    ["open", "photo-b"],
    ["open", "photo-a"],
    ["close", "photo-a"],
    ["open", "photo-b"],
    ["close", "photo-b"],
  ]);
  assert.deepEqual(state, IDLE);
});
