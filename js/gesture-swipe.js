// Pure wrist-swipe state machine for switching photos while a pinch-focused photo is held.
//
// Nothing in this module touches a camera, the DOM, Three.js, timers or Math.random(), and there
// is no module-level mutable data: every step is deterministic. The app calls stepPhotoSwipe()
// once per hand-tracking frame and stores `result.state` for the next frame. The same file runs
// unchanged in the browser and under `node --test`.
//
// The app owns the gate
// ---------------------
// This state machine does NOT recognise pinches and does not know whether a photo is focused.
// The caller passes `active: true` only when ALL of these hold on the current tracking frame:
//   1. a photo is currently enlarged/focused (`state.focused`, checked AFTER handlePinchFocus()
//      has had the chance to open a photo on this very frame);
//   2. the committed gesture for this frame is exactly "pinch" (not fist/open/none/aiming);
//   3. there is more than one photo to switch between;
//   4. no export, film, modal, overlay or intro is blocking the photo view (the app's existing
//      canPinchFocusNow() gate).
// On every other frame - open hand, fist, aiming, pinch release, hand lost, camera off, the photo
// closed, export/film/modal active - pass `active: false`. That resets the machine to "idle"
// immediately and emits no turn. Open-hand waving and ordinary one-hand view orbit must never be
// fed as active. Because a reset is only observed when the function is called, the no-hand branch
// (and camera shutdown) should also feed active:false, or replace the saved snapshot with
// createPhotoSwipeState(), rather than leaving a stale snapshot untouched while tracking is gone.
//
// Coordinates and turn direction
// ------------------------------
//   x, y  Mirrored view-space coordinates normalised to 0..1, the same convention as
//         GestureGate / describeHandLandmarks: x grows to the user's RIGHT, y grows downwards.
//         Feed the pinch anchor (pinchX, pinchY) or palm centre (x, y) of the SAME hand chosen
//         for this frame, clamped to 0..1 and divided by innerWidth/innerHeight. Do not feed
//         pixels. Always pass y: the axis-ratio test needs it (omitting y makes the test
//         one-dimensional and is only meant for callers that genuinely have no y axis).
//   t     Milliseconds on a monotonic clock, normally performance.now().
//
//   hand moves LEFT  (x decreases, dx <= -distance): turn = +1 -> NEXT photo
//                                                   (photos[(i + 1) % n])
//   hand moves RIGHT (x increases, dx >= +distance): turn = -1 -> PREVIOUS photo
//                                                   (photos[(i - 1 + n) % n])
// `turn` is a one-shot event for the frame that emits it; 0 means "keep the current photo". The
// app owns index wrapping and calling focusPhoto().
//
// Lifecycle (state.phase)
// -----------------------
//   idle    No eligible held pinch. Returned by createPhotoSwipeState(), by every active:false
//           frame, by a malformed tracking sample and by a clock that runs backwards.
//   arming  Entered on the first valid active frame. The anchor follows the hand and NO turn can
//           fire for armMs. This ignores the position jump / re-aim while a photo opens. Once
//           `t - since >= armMs`, "armed" begins with the anchor at the current pose.
//   armed   The anchor is held fixed for horizontal measurement, compared every frame:
//             |dx| >= distance AND |dx| >= axisRatio * |dy|  ->  turn (sign of dx, see above).
//           A clearly vertical displacement (|dy| >= axisRatio * |dx|, dy != 0) instead re-seats
//           the anchor at the current pose. Lowering or raising the hand to a comfortable height
//           therefore never accumulates into a false horizontal swipe, and a later horizontal
//           stroke is measured from the new pose. Ambiguous diagonals neither turn nor move the
//           anchor. On a turn the state moves to "rearm"; lastTurn / lastTurnAt record it.
//   rearm   Post-turn lockout. The hand must stay within stillTolerance (Euclidean distance from
//           a stability reference, y included) continuously for rearmMs, and at least cooldownMs
//           must have passed since the turn, before "armed" can begin again. Any movement of
//           stillTolerance or more re-seats the stability reference at the hand's new pose and
//           restarts the stillness clock. That is what lets the hand immediately travel back to
//           a comfortable position without flipping photos back, and what makes one continuing
//           movement emit only one turn. When both timers have passed, "armed" begins with its
//           anchor at the current pose, ready for the next deliberate swipe in either direction.
//
// Slow swipes are accepted: once armed, only displacement matters, never speed.
//
// Robustness contract
// -------------------
// stepPhotoSwipe() never throws for bad state or tracking input. Non-object/null/unknown state is
// treated as idle. An active frame with missing or non-finite x/y/t, x or y outside 0..1, or a
// present y that is not a finite number, returns idle with turn 0 (a tracking gap). `active` must
// be boolean true; every other value is inactive. A timestamp equal to the previously accepted
// one is ignored for that frame (fresh snapshot, no progress, no turn). A timestamp earlier than
// the previously accepted one is a discontinuity and returns idle with turn 0. Only malformed
// `options` throw (RangeError), because those are programming errors rather than sensor noise.
//
// Every call returns fresh plain objects and never mutates `state`, `input`, `options` or
// PHOTO_SWIPE_DEFAULTS. Time and memory are O(1) per call: constant arithmetic over a flat
// 10-field state with no arrays or nested objects. There is intentionally no zero-allocation
// `out` form; a fresh state snapshot is always returned.

/**
 * @typedef {"idle" | "arming" | "armed" | "rearm"} PhotoSwipePhase
 *
 * @typedef {object} PhotoSwipeState
 * @property {PhotoSwipePhase} phase  Lifecycle phase; see the module comment.
 * @property {number} anchorX  Horizontal anchor (swipe baseline, or stability reference in
 *   "rearm"); 0 while idle.
 * @property {number} anchorY  Vertical anchor paired with anchorX; 0 while idle.
 * @property {number} since  Timestamp (ms) at which the current phase began: eligibility entry
 *   for "arming", anchor establishment for "armed", the turn for "rearm". 0 while idle.
 * @property {number | null} stillSince  In "rearm": timestamp (ms) at which the hand became still
 *   at the current stability reference. Null outside "rearm".
 * @property {-1 | 0 | 1} lastTurn  Last turn emitted during this eligibility run, 0 if none yet.
 *   Reset when the machine goes idle.
 * @property {number | null} lastTurnAt  Timestamp (ms) of the last emitted turn; null if none.
 * @property {number | null} lastT  Timestamp (ms) of the last accepted active sample; null while
 *   idle. Used for duplicate/backwards timestamp handling.
 * @property {number} dx  Debug: signed x displacement of the latest sample from the anchor
 *   (`x - anchorX`). Always 0 in "arming" and on anchor/turn frames.
 * @property {number} dy  Debug: signed y displacement of the latest sample from the anchor
 *   (`y - anchorY`, 0 when the sample omitted y). Always 0 in "arming" and on anchor/turn frames.
 *
 * @typedef {object} PhotoSwipeInput
 * @property {boolean} active  True only when the app-level gate in the module comment is open.
 * @property {number} x  Mirrored view-space x, 0..1 (increases to the user's right).
 * @property {number} [y]  Mirrored view-space y, 0..1 (increases downwards). Pass it whenever it
 *   exists so vertical and diagonal motion is rejected; omitted/null means "no y this frame".
 * @property {number} t  Monotonic timestamp in milliseconds (performance.now()).
 *
 * @typedef {object} PhotoSwipeOptions
 * @property {number} [armMs=140]  Initial anchor-following window on entering active; >= 0.
 * @property {number} [distance=0.14]  Horizontal displacement (normalised view width) needed
 *   from a fixed anchor; > 0.
 * @property {number} [stillTolerance=0.03]  Maximum Euclidean movement while considered still;
 *   > 0. Movement >= this value restarts the stillness clock during "rearm".
 * @property {number} [rearmMs=220]  Continuous stillness required after a turn before a new
 *   anchor is established; >= 0.
 * @property {number} [cooldownMs=260]  Minimum time between a turn and the next "armed" state;
 *   >= 0. Works together with rearmMs (the later deadline wins).
 * @property {number} [axisRatio=1.5]  How much larger |dx| must be than |dy| for a horizontal
 *   swipe (and |dy| than |dx| for a vertical reposition); > 0, normally >= 1.
 *
 * @typedef {object} PhotoSwipeStep
 * @property {PhotoSwipeState} state  Fresh snapshot to pass into the next call.
 * @property {-1 | 0 | 1} turn  One-shot turn for this frame: +1 next, -1 previous, 0 none.
 */

/**
 * Default thresholds and timings for stepPhotoSwipe(), frozen.
 *
 * Rationale:
 *   distance 0.14 of the mirrored view is deliberately larger than the pinch candidate radius
 *     (up to 128 px at 1280 px, i.e. 0.10 of the width) and well above hand jitter, while still
 *     a comfortable forearm/wrist travel. It is roughly 1.4-1.6x the pinch target radius.
 *   axisRatio 1.5 rejects diagonals: the horizontal component must dominate the vertical one
 *     by at least 3:2 (e.g. dx 0.21 with dy 0.14 is accepted, dx 0.21 with dy 0.15 is not).
 *   armMs 140 (about four 30 fps frames) lets a newly opened photo settle before displacement is
 *     measured, yet a hand that is already moving slowly keeps moving: the anchor is simply
 *     taken when arming ends.
 *   stillTolerance 0.03 is small enough that returning to a comfort pose always breaks stillness
 *     (a swipe itself travels at least 0.14), and large enough for filtered resting-hand jitter.
 *   rearmMs 220 requires a real pause after a turn, so the immediate way back does not count.
 *   cooldownMs 260 adds a minimum spacing between turns; together with one more deliberate
 *     distance of travel after re-arming, rapid accidental double flips are prevented.
 *
 * @type {Readonly<Required<PhotoSwipeOptions>>}
 */
export const PHOTO_SWIPE_DEFAULTS = Object.freeze({
  armMs: 140,
  distance: 0.14,
  stillTolerance: 0.03,
  rearmMs: 220,
  cooldownMs: 260,
  axisRatio: 1.5,
});

/**
 * Create the idle state for the photo-swipe state machine.
 *
 * Every call returns a new mutable plain object; snapshots are never shared or mutated by this
 * module, so callers may keep old ones for comparison.
 *
 * @returns {PhotoSwipeState}
 */
export function createPhotoSwipeState() {
  return {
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
}

/**
 * True for a finite number of type "number" (numeric strings and boxed numbers are rejected).
 *
 * @param {*} value
 * @returns {boolean}
 */
function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * True for a finite number inside the normalised 0..1 view-space domain.
 *
 * @param {*} value
 * @returns {boolean}
 */
function isUnitNumber(value) {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

/**
 * Read one option override, falling back to PHOTO_SWIPE_DEFAULTS and validating the result.
 *
 * @param {object} options
 * @param {keyof PhotoSwipeOptions} key
 * @param {boolean} allowZero  True for millisecond timers, false for positive distances.
 * @returns {number}
 */
function readOption(options, key, allowZero) {
  const raw = options[key];
  if (raw === undefined) return PHOTO_SWIPE_DEFAULTS[key];
  const valid =
    typeof raw === "number" &&
    Number.isFinite(raw) &&
    raw >= 0 &&
    (allowZero || raw > 0);
  if (!valid) {
    throw new RangeError(
      `stepPhotoSwipe: options.${key} must be a finite ${allowZero ? "non-negative" : "positive"} number`,
    );
  }
  return raw;
}

/**
 * Merge partial overrides with the defaults without mutating either object.
 *
 * @param {PhotoSwipeOptions} options
 * @returns {Required<PhotoSwipeOptions>}
 */
function resolveOptions(options) {
  return {
    armMs: readOption(options, "armMs", true),
    distance: readOption(options, "distance", false),
    stillTolerance: readOption(options, "stillTolerance", false),
    rearmMs: readOption(options, "rearmMs", true),
    cooldownMs: readOption(options, "cooldownMs", true),
    axisRatio: readOption(options, "axisRatio", false),
  };
}

/**
 * Read any previous value as a canonical active snapshot without modifying it.
 *
 * Returns null for idle, missing, non-object, unknown-phase, incomplete or internally
 * inconsistent snapshots; callers treat null exactly like idle and begin a fresh eligibility run.
 * A valid snapshot is copied with exactly the ten documented fields, so unknown extra properties
 * never leak into the next state.
 *
 * @param {*} state
 * @returns {PhotoSwipeState | null}
 */
function restoreState(state) {
  if (state === null || typeof state !== "object") return null;
  const {
    phase,
    anchorX,
    anchorY,
    since,
    stillSince,
    lastTurn,
    lastTurnAt,
    lastT,
    dx,
    dy,
  } = state;
  if (phase !== "arming" && phase !== "armed" && phase !== "rearm") return null;
  if (!isUnitNumber(anchorX) || !isUnitNumber(anchorY)) return null;
  if (!isFiniteNumber(since) || !isFiniteNumber(lastT)) return null;
  if (lastT < since) return null;
  if (lastTurn !== -1 && lastTurn !== 0 && lastTurn !== 1) return null;
  if (lastTurn === 0) {
    if (lastTurnAt !== null) return null;
  } else if (!isFiniteNumber(lastTurnAt) || lastTurnAt > lastT) {
    return null;
  }
  if (!isFiniteNumber(dx) || !isFiniteNumber(dy)) return null;
  if (phase === "rearm") {
    if (!isFiniteNumber(stillSince) || stillSince < since || stillSince > lastT) return null;
  } else if (stillSince !== null) {
    return null;
  }
  return { phase, anchorX, anchorY, since, stillSince, lastTurn, lastTurnAt, lastT, dx, dy };
}

/**
 * Advance the photo-swipe state machine by one hand-tracking frame.
 *
 * Pure and deterministic: neither `state`, `input` nor `options` is modified, and the returned
 * `state` is always a fresh plain object that can be fed straight back on the next frame. The
 * previous snapshot stays untouched. See the module comment for gating responsibilities, turn
 * direction, coordinates, phase lifecycle and the full robustness contract.
 *
 * Frame rules (in order)
 *   1. Options are resolved and validated first; malformed overrides throw RangeError.
 *   2. `input.active !== true` (including a missing/null/primitives input): returns idle, turn 0.
 *   3. An active frame with invalid x/y/t returns idle, turn 0. x and t are required finite
 *      numbers; x is inside 0..1. y may be omitted/null (vertical component treated as 0);
 *      otherwise it must be a finite number inside 0..1.
 *   4. Missing/invalid previous state starts a new eligibility run (like idle): the first sample
 *      enters "arming" at that pose, or "armed" immediately when options.armMs === 0.
 *   5. With a valid previous snapshot: t earlier than state.lastT resets to idle; t equal to
 *      state.lastT ignores the sample (fresh copy, no progress, no turn).
 *   6. Otherwise the phase rules in the module comment apply and at most one turn is emitted.
 *
 * Recommended app integration (inside onHands(), after handlePinchFocus()):
 *
 *   import { createPhotoSwipeState, stepPhotoSwipe } from "./gesture-swipe.js";
 *   // hs.gestureSwipe = createPhotoSwipeState();   // alongside hs.pinchFocus
 *   const focusStep = handlePinchFocus(g, cx, cy);
 *   const now = performance.now();
 *   const eligible =
 *     g === "pinch" && !!state.focused && photos.length > 1 && canPinchFocusNow();
 *   // `h` is the same chosen hand used for cx/cy: pinchX/pinchY are already mirrored 0..1.
 *   const swipe = stepPhotoSwipe(hs.gestureSwipe, {
 *     active: eligible,
 *     x: cx / innerWidth,          // or clamp(pinchX, 0, 1); NEVER pixels
 *     y: cy / innerHeight,         // always pass y so diagonals / vertical moves are rejected
 *     t: now,
 *   });
 *   hs.gestureSwipe = swipe.state;
 *   if (swipe.turn !== 0) {
 *     const i = photos.indexOf(state.focused);
 *     const next = photos[(i + (swipe.turn > 0 ? 1 : photos.length - 1)) % photos.length];
 *     const old = state.focused;
 *     focusPhoto(next);
 *     // Keep pinch ownership on the photo that is now displayed, so releasing the pinch puts
 *     // THIS photo back. Only re-point when this pinch owned the old photo; a yielded session
 *     // (owned === null) keeps its documented "never close what it did not own" behaviour.
 *     if (hs.pinchFocus.owned === old) hs.pinchFocus = { ...hs.pinchFocus, owned: next };
 *     playSfx("paper");
 *   }
 *
 * Also reset in the `!hands.length` early-return branch and when the camera stops (feed
 * active:false or assign createPhotoSwipeState()), because no step call means no reset.
 *
 * @param {PhotoSwipeState | null | undefined} state  Snapshot returned by the previous call.
 *   Null, undefined, primitives or malformed snapshots are treated as idle; see restoreState().
 * @param {PhotoSwipeInput | null | undefined} input  This frame's gate, view coordinates and
 *   timestamp. Missing/malformed frames reset to idle; see the robustness contract.
 * @param {PhotoSwipeOptions | null} [options]  Optional partial overrides for
 *   PHOTO_SWIPE_DEFAULTS. Merged per call and never stored in the state. Invalid values throw
 *   RangeError.
 * @returns {PhotoSwipeStep} `{ state, turn }` with turn in {-1, 0, +1}.
 */
export function stepPhotoSwipe(state, input, options) {
  const cfg =
    options === undefined || options === null ? PHOTO_SWIPE_DEFAULTS : resolveOptions(options);
  const prev = restoreState(state);

  // Rule 2: the caller's gate. Only boolean true is eligible; everything else resets.
  if (input === null || typeof input !== "object" || input.active !== true) {
    return { state: createPhotoSwipeState(), turn: 0 };
  }

  // Rule 3: validate the sample before letting it influence any state.
  const x = input.x;
  const t = input.t;
  const hasY = input.y !== undefined && input.y !== null;
  const y = hasY ? input.y : 0;
  if (!isUnitNumber(x) || !isFiniteNumber(t) || (hasY && !isUnitNumber(y))) {
    return { state: createPhotoSwipeState(), turn: 0 };
  }

  // Rule 4: idle or unusable previous snapshot -> begin a fresh eligibility run at this pose.
  if (prev === null) {
    return {
      state: {
        phase: cfg.armMs === 0 ? "armed" : "arming",
        anchorX: x,
        anchorY: y,
        since: t,
        stillSince: null,
        lastTurn: 0,
        lastTurnAt: null,
        lastT: t,
        dx: 0,
        dy: 0,
      },
      turn: 0,
    };
  }

  // Rule 5: clock discontinuity or repeated timestamp.
  if (t < prev.lastT) return { state: createPhotoSwipeState(), turn: 0 };
  if (t === prev.lastT) return { state: prev, turn: 0 };

  // Rule 6: t > prev.lastT and the sample is valid. `anchorY` is the y paired with this sample's
  // x; when y is omitted the previous y anchor is preserved and the vertical component is 0.
  const anchorY = hasY ? y : prev.anchorY;

  if (prev.phase === "arming") {
    if (t - prev.since >= cfg.armMs) {
      // Arming complete: fix the anchor at the current pose; a later frame may swipe from here.
      return {
        state: {
          phase: "armed",
          anchorX: x,
          anchorY,
          since: t,
          stillSince: null,
          lastTurn: prev.lastTurn,
          lastTurnAt: prev.lastTurnAt,
          lastT: t,
          dx: 0,
          dy: 0,
        },
        turn: 0,
      };
    }
    // Still arming: the anchor follows the hand, so opening drift never counts as travel.
    return {
      state: {
        phase: "arming",
        anchorX: x,
        anchorY,
        since: prev.since,
        stillSince: null,
        lastTurn: prev.lastTurn,
        lastTurnAt: prev.lastTurnAt,
        lastT: t,
        dx: 0,
        dy: 0,
      },
      turn: 0,
    };
  }

  if (prev.phase === "armed") {
    const dx = x - prev.anchorX;
    const dy = hasY ? y - prev.anchorY : 0;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (absDx >= cfg.distance && absDx >= absDy * cfg.axisRatio) {
      // Horizontal-dominant swipe past the distance threshold. Left => next (+1), right => prev.
      const turn = dx < 0 ? 1 : -1;
      return {
        state: {
          phase: "rearm",
          anchorX: x,
          anchorY,
          since: t,
          stillSince: t,
          lastTurn: turn,
          lastTurnAt: t,
          lastT: t,
          dx: 0,
          dy: 0,
        },
        turn,
      };
    }

    if (absDy > 0 && absDy >= absDx * cfg.axisRatio) {
      // Clearly vertical repositioning: neutral, re-seat the baseline here so it can never add
      // up to a false horizontal swipe and a later horizontal stroke works from the new pose.
      return {
        state: {
          phase: "armed",
          anchorX: x,
          anchorY,
          since: prev.since,
          stillSince: null,
          lastTurn: prev.lastTurn,
          lastTurnAt: prev.lastTurnAt,
          lastT: t,
          dx: 0,
          dy: 0,
        },
        turn: 0,
      };
    }

    // Below threshold or an ambiguous diagonal: keep the anchor fixed, report travel for debug.
    return {
      state: {
        phase: "armed",
        anchorX: prev.anchorX,
        anchorY: prev.anchorY,
        since: prev.since,
        stillSince: null,
        lastTurn: prev.lastTurn,
        lastTurnAt: prev.lastTurnAt,
        lastT: t,
        dx,
        dy,
      },
      turn: 0,
    };
  }

  // prev.phase === "rearm": post-turn lockout until the hand has been still long enough.
  const dx = x - prev.anchorX;
  const dy = hasY ? y - prev.anchorY : 0;

  if (Math.hypot(dx, dy) >= cfg.stillTolerance) {
    // Moved (including returning to a comfort pose): new stability reference, restart clock.
    return {
      state: {
        phase: "rearm",
        anchorX: x,
        anchorY,
        since: prev.since,
        stillSince: t,
        lastTurn: prev.lastTurn,
        lastTurnAt: prev.lastTurnAt,
        lastT: t,
        dx: 0,
        dy: 0,
      },
      turn: 0,
    };
  }

  if (t - prev.stillSince >= cfg.rearmMs && t - prev.lastTurnAt >= cfg.cooldownMs) {
    // Still for long enough and past cooldown: re-anchor at the current pose. No turn this frame.
    return {
      state: {
        phase: "armed",
        anchorX: x,
        anchorY,
        since: t,
        stillSince: null,
        lastTurn: prev.lastTurn,
        lastTurnAt: prev.lastTurnAt,
        lastT: t,
        dx: 0,
        dy: 0,
      },
      turn: 0,
    };
  }

  // Still, but one of the two lockout timers has not expired yet.
  return {
    state: {
      phase: "rearm",
      anchorX: prev.anchorX,
      anchorY: prev.anchorY,
      since: prev.since,
      stillSince: prev.stillSince,
      lastTurn: prev.lastTurn,
      lastTurnAt: prev.lastTurnAt,
      lastT: t,
      dx,
      dy,
    },
    turn: 0,
  };
}
