// Pure wrist-swipe state machine for switching photos while a pinch-focused photo is held.
//
// Nothing in this module touches a camera, the DOM, Three.js, timers or Math.random(), and there
// is no module-level mutable data: every step is deterministic. The app calls stepPhotoSwipe()
// once per hand-tracking frame and stores `result.state` for the next frame. The same file runs
// unchanged in the browser and under `node --test`.
//
// v1.6 - short-horizon wrist trajectory + speed-gated rearm
// ---------------------------------------------------------
// v1.5 only compared ONE point against a fixed anchor and then demanded that every later frame
// stay within 0.03 of a moving stability reference for 220 ms (and 260 ms since the turn). A hand
// that kept travelling (or whose filtered wrist kept crawling a little) never satisfied that, so
// after one turn the next swipe felt dead. v1.6 keeps the tiny four-phase machine and the exact
// same call signature, but measures motion from a short trajectory and decides "still" mostly by
// speed:
//
//   * Input can carry wristX/wristY (landmark 0, mirrored, normalised 0..1, already filtered by the
//     app). When wristX is present it is the horizontal/vertical source; when it is absent or null
//     the machine falls back to x/y, so the v1.5 call shape keeps working unchanged. Pass wrist
//     coordinates on every eligible frame of a run; mixing sources inside one run can look like a
//     jump in coordinates.
//   * While armed, the last `windowMs` (<= 12 samples) of accepted positions are kept in a small
//     flat history buffer. A turn needs (a) the median of the last three samples to be at least
//     `distance` from the baseline, horizontal-dominant by `axisRatio`; (b) the recent signed
//     horizontal velocity to point the same way and be at least `minVelocity`; and (c) net travel
//     over the window to be at least `minConsistency` of the total horizontal path. The median
//     ignores a single-frame position spike; back-and-forth jitter has no net travel.
//   * After a turn the machine is in "rearm". It watches the recent Euclidean speed over a short
//     suffix of the buffer (about the last 80 ms). While the hand is faster than `stillSpeed` it
//     cannot rearm at all, so one continuing slide - or a fast trip back to a comfortable pose -
//     can never flip more photos. Once the suffix speed drops to <= stillSpeed the hand counts as
//     still; the stillness reference (anchorX/anchorY) must then stay within `stillTolerance` for
//     `rearmMs`, and at least `cooldownMs` must have elapsed since the turn, before "armed" starts
//     again at the current, confirmed pose. A slow smoothing tail only delays stillness until the
//     speed actually falls; it can no longer deadlock the machine forever.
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
// Consequence: a short `active:false` gap does NOT preserve the history. When eligibility comes
// back the machine starts a new arming window (70 ms by default). This is deliberate: "active"
// closing means the photo may have been closed or the pinch released, so stale travel must never
// carry over. (`active: true` with a malformed sample also resets, for the same reason.)
//
// Coordinates and turn direction
// ------------------------------
//   wristX, wristY  Optional. Mirrored, normalised view coordinates of wrist landmark 0, 0..1,
//         filtered by the caller. Use these for swiping whenever present.
//   x, y  Mirrored view-space coordinates, normalised to 0..1, the same convention as
//         GestureGate / describeHandLandmarks: x grows to the user's RIGHT, y grows downwards.
//         x is always required and validated (0..1). y is optional; when neither wristX nor y is
//         supplied the frame's vertical coordinate reuses the previous stored y (0 on the first
//         frame), so an x-only caller is measured on the horizontal axis and never sees a fake
//         vertical jump. When wristX is present without wristY the same rule supplies y.
//         Feed the SAME hand chosen for this frame, clamped to 0..1 and divided by
//         innerWidth/innerHeight. Do not feed pixels.
//   t     Milliseconds on a monotonic clock, normally performance.now().
//
//   hand moves LEFT  (dx <= -distance): turn = +1 -> NEXT photo
//                                                   (photos[(i + 1) % n])
//   hand moves RIGHT (dx >= +distance): turn = -1 -> PREVIOUS photo
//                                                   (photos[(i - 1 + n) % n])
// `turn` is a one-shot event for the frame that emits it; 0 means "keep the current photo". The
// app owns index wrapping and calling focusPhoto().
//
// Lifecycle (state.phase)
// -----------------------
//   idle    No eligible held pinch. Returned by createPhotoSwipeState(), by every active:false
//           frame, by a malformed tracking sample and by a clock that runs backwards.
//   arming  Entered on the first valid active frame (or immediately "armed" when armMs === 0).
//           The anchor follows the hand and no turn can fire for armMs. This ignores the position
//           jump / re-aim while a photo opens. Once `t - since >= armMs`, "armed" begins with the
//           anchor and history reset at the current pose.
//   armed   `anchorX/anchorY` is the fixed swipe baseline (confirmed pose at a re-anchor).
//           history holds up to 12 recent [t, x, y] samples, including the baseline as its first
//           entry after every reset. A new frame is appended, old entries are pruned (see below),
//           and then:
//             px = median of the x values of the last min(3, n) samples (py likewise).
//             dx = px - anchorX, dy = py - anchorY.
//             Trigger when n >= 3 AND |dx| >= distance AND |dx| >= axisRatio * |dy| AND
//               velocity * dx > 0, |velocity| >= minVelocity,   (recent signed horizontal speed)
//               netX * dx > 0, |netX| / pathX >= minConsistency. (over the buffered window)
//               -> turn = dx < 0 ? +1 : -1, phase becomes "rearm".
//             The median (px, py) is the outlier-resistant displacement/drift measurement used
//             for distance, axis ratio, re-seating and stillness. Velocity is measured from the
//             newest accepted sample to the oldest sample of the recent suffix, so a constant
//             hand speed reports its true speed (no median lag bias). A single-frame spike
//             therefore shows up in `velocity` for that one frame but can never satisfy the
//             median-based distance test by itself.
//             Otherwise, when n >= 3 AND dy != 0 AND |dy| >= axisRatio * |dx|, the hand is clearly
//               being repositioned vertically: the baseline is re-seated at the confirmed (px, py)
//               and history restarts from [t, px, py], so raising/lowering a hand never adds up to
//               a horizontal swipe. Ambiguous diagonals keep the baseline and never turn.
//             Otherwise the frame simply stays armed; dx/dy/velocity are reported for debugging.
//           Here velocity = (x_newest - x_oldest_of_recent_suffix) / (t - t_suffix_oldest), and
//           vy likewise, in view widths per second. The recent suffix is the shortest tail
//           containing at least 3 samples and spanning at least 80 ms (or the whole buffer when
//           it is shorter).
//           netX = px - x of the oldest buffered sample; pathX = sum of |x_i - x_(i-1)| over the
//           buffer. A strict monotone stroke therefore scores ~1; an oscillation scores ~0; a
//           genuine swipe interrupted by a return step needs more net travel before it passes.
//           Until three samples exist (baseline + two frames) the state only collects history:
//           an isolated one-frame spike can never satisfy both the median and the travel tests.
//   rearm   Post-turn lockout. `anchorX/anchorY` is the stillness reference, `since` and
//           `lastTurnAt` are the turn timestamp. history starts again at [turn t, x, y] and grows
//           as above. Each frame computes px/py (median of last three) and the recent suffix
//           velocity (vx, vy) described above; `velocity` in the state is the signed horizontal
//           component vx.
//             speed = hypot(vx, vy) > stillSpeed  -> moving: stillSince = null; the reference
//               follows the confirmed pose (px, py) so that stillness is judged from where the
//               hand actually ends up. No turn can fire in this phase.
//             speed <= stillSpeed                 -> still:
//               * if stillSince was null, stillness starts now. stillSince is back-dated to the
//                 timestamp of the oldest sample in the low-speed suffix (never before `since`),
//                 because the suffix already shows <= stillSpeed net travel across that span.
//                 The reference is set to the confirmed pose (px, py), dx/dy reset.
//               * if the confirmed pose has drifted >= stillTolerance from the reference while
//                 still, the reference is re-seated at (px, py) and stillSince is reset to t.
//               * when t - stillSince >= rearmMs AND t - lastTurnAt >= cooldownMs, phase becomes
//                 "armed" at the confirmed pose (px, py): anchor = (px, py), since = t,
//                 history = [t, px, py], velocity = 0. No turn on that frame.
//           Moving for even one frame clears stillSince, so a continuous slide (including a fast
//           return to the starting pose) never re-arms until the hand really slows down again.
//
// Defaults: what changed from v1.5 and why (derived from geometry / sampling, NOT tuned on people)
// ------------------------------------------------------------------------------------------------
//   option            v1.5     v1.6     rationale
//   armMs             140      70        Opening settle 140 -> 70 ms. At 30 fps the old window
//                                        cost ~5 frames; 70 ms means 2 frames stay arming and the
//                                        third (>= 70 ms) is armed. Opening drift is still free.
//   distance          0.14     0.085     8.5% of view width (109 px at 1280, 33 px at 390) instead
//                                        of 14%. Roughly 0.61x old travel, still > 5x a plausible
//                                        filtered jitter of ~0.015 and > 1.4x the 0.03 tolerance.
//   stillTolerance    0.03     0.03      Unchanged number, new role: a drift guard that applies
//                                        ONLY while the recent speed is already <= stillSpeed in
//                                        rearm. It is no longer an unconditional per-frame gate.
//   rearmMs           220      100       Once the hand is slow, 100 ms at the same spot is enough.
//   cooldownMs        260      150       Earliest rearm after a turn is 150 ms (not 260), so a
//                                        ~150 ms pause followed by the next stroke works.
//   axisRatio         1.5      1.5       Unchanged: |dx| must be >= 1.5|dy|. Accepts wrist
//                                        strokes tilted up to atan(1/1.5) = 33.7 degrees, rejects
//                                        45-degree diagonals and pure vertical movement.
//   windowMs          -        360       Trajectory horizon for net travel / direction
//                                        consistency (and the max span of a retained sample).
//   minVelocity       -        0.12      View widths per second, strictly positive. At this floor
//                                        the 0.085 travel takes ~0.71 s, so slow deliberate slides
//                                        still register; ultra-slow drift is ignored until the hand
//                                        moves purposefully enough.
//   minConsistency    -        0.6       |netX| / pathX must be >= 0.6 over the window: at least
//                                        60% of horizontal motion is net travel in one direction.
//   stillSpeed        -        0.08      View widths per second of recent Euclidean speed (short
//                                        ~80 ms suffix) at or below which the hand counts as still.
//                                        It must be strictly smaller than minVelocity. This creates
//                                        a hysteresis band (0.08, 0.12): a motion slow enough to be
//                                        "rest" can never satisfy the turn speed test, and a motion
//                                        fast enough to turn a page can never make the rearm phase
//                                        believe the hand has stopped. Hence a single continuous
//                                        slide (whatever its speed) can flip at most one photo.
//                                        Rationale for 0.08: feeding synthetic uniform wrist
//                                        noise of +/-0.006 view width (about +/-7.7 px at 1280)
//                                        at 30 fps through the app's wrist OneEuro (minCutoff
//                                        1.6, beta 3.0, dCutoff 1.2) left recent-suffix speeds
//                                        below 0.048/s in a 600-frame deterministic simulation
//                                        (99th percentile ~0.042/s), so 0.08 gives ~1.7x headroom.
//   (one-slide guarantee)             stillSpeed < minVelocity is enforced for every options
//                                        object. A hand moving in the gap (0.08, 0.12] neither
//                                        turns nor re-arms. Combined with the cooldown, a turn
//                                        can only be followed by another after the hand has been
//                                        observed at <= stillSpeed and then accelerated again.
//
// Old v1.5 option names are all still accepted with their v1.5 validation rules (the four new
// options are additional, and every options object must satisfy stillSpeed < minVelocity). Only
// the defaults of armMs/distance/rearmMs/cooldownMs changed. Passing the old values explicitly,
// e.g. { armMs: 140, distance: 0.14, stillTolerance: 0.03, rearmMs: 220, cooldownMs: 260,
// axisRatio: 1.5 }, still yields the old geometry for travel/vertical tests, but rearm is now
// speed-gated, so it is not a bit-for-bit emulation of v1.5. To get the new defaults pass nothing
// (or `null`/`undefined`); to change only one value pass a partial object. The v1.5 QA pacing
// (40 ms frames, .2 of view width over 7 steps, a 330 ms pause and .18 back over 6 steps) still
// turns once per stroke and re-arms during the pause; tests/gesture-swipe.test.mjs pins that.
//
// Robustness contract
// -------------------
// stepPhotoSwipe() never throws for bad state or tracking input. Non-object/null/unknown state is
// treated as idle. An active frame is malformed - and returns idle with turn 0 - when x or t is
// missing/non-finite, x is outside 0..1, or y / wristX / wristY is present (not undefined/null)
// and is not a finite number inside 0..1. `active` must be boolean true; every other value is
// inactive. wristX is the wrist selector: wristX absent/null uses x/y even if wristY is valid;
// wristX present uses wristX and, when present, wristY (wristY alone never switches source).
// A timestamp equal to the previously accepted one is ignored for that frame (fresh snapshot, no
// progress, no turn). A timestamp earlier than the previously accepted one is a discontinuity and
// returns idle with turn 0. Only malformed `options` throw (RangeError), because those are
// programming errors rather than sensor noise; invalid options throw even on inactive frames.
//
// No call mutates `state`, `input`, `options` or PHOTO_SWIPE_DEFAULTS. Every call returns fresh
// plain objects and a fresh history array; a returned snapshot can be JSON-serialised and fed back
// unchanged. Work and allocation are O(1): at most HISTORY_MAX (12) buffered samples, a flat
// history of at most 36 numbers and constant arithmetic per frame. The serialised state stays
// below ~1.2 KB even with a full history.

/**
 * @typedef {"idle" | "arming" | "armed" | "rearm"} PhotoSwipePhase
 *
 * @typedef {object} PhotoSwipeState
 * @property {PhotoSwipePhase} phase  Lifecycle phase; see the module comment.
 * @property {number} anchorX  Swipe baseline in "armed" (confirmed pose at a re-anchor); stillness
 *   reference in "rearm"; 0 while idle. Always inside 0..1.
 * @property {number} anchorY  Vertical baseline paired with anchorX; 0 while idle. 0..1.
 * @property {number} since  Timestamp (ms) at which the current phase began: eligibility entry
 *   for "arming", anchor establishment for "armed", the turn for "rearm". 0 while idle.
 * @property {number | null} stillSince  In "rearm": timestamp (ms) from which the hand has been
 *   still at the current stability reference (may be back-dated to the oldest sample of the
 *   low-speed suffix, never before `since`). Null while moving; null outside "rearm".
 * @property {-1 | 0 | 1} lastTurn  Last turn emitted during this eligibility run, 0 if none yet.
 *   Persists through rearm -> armed; reset when the machine goes idle.
 * @property {number | null} lastTurnAt  Timestamp (ms) of the last emitted turn; null if none.
 * @property {number | null} lastT  Timestamp (ms) of the last accepted active sample; null while
 *   idle. Used for duplicate/backwards timestamp handling.
 * @property {number} dx  Debug: confirmed horizontal displacement (px - anchorX) in "armed" /
 *   "rearm"; 0 while idle, arming, on anchor/turn/rearm-transition frames or while the rearm
 *   reference follows a moving hand. Finite.
 * @property {number} dy  Debug: confirmed vertical displacement (py - anchorY); same zeroing rules
 *   as dx. Finite.
 * @property {number} velocity  Debug: recent signed horizontal speed in view widths per second
 *   (negative = moving left, positive = moving right) over the short recent suffix; finite, 0
 *   while idle/arming and after every baseline reset.
 * @property {-1 | 0 | 1} direction  Debug: sign of `velocity` (-1 leftward, +1 rightward, 0 none).
 * @property {number[]} history  Flat recent trajectory [t, x, y, t, x, y, ...], strictly increasing
 *   timestamps, at most HISTORY_MAX (12) samples, oldest first. Empty while idle/arming. After a
 *   baseline reset the first entry is the confirmed pose [t, px, py] at that frame's timestamp.
 *
 * @typedef {object} PhotoSwipeInput
 * @property {boolean} active  True only when the app-level gate in the module comment is open.
 * @property {number} x  Mirrored view-space x, 0..1 (required; increases to the user's right).
 * @property {number} [y]  Mirrored view-space y, 0..1 (increases downwards). Used when wristX is
 *   absent; pass it whenever it exists so vertical/diagonal motion is rejected.
 * @property {number} [wristX]  Optional mirrored wrist-landmark-0 x, 0..1. Preferred source.
 * @property {number} [wristY]  Optional mirrored wrist-landmark-0 y, 0..1 (paired with wristX).
 * @property {number} t  Monotonic timestamp in milliseconds (performance.now()).
 *
 * @typedef {object} PhotoSwipeOptions
 * @property {number} [armMs=70]  Initial anchor-following window on entering active; >= 0.
 * @property {number} [distance=0.085]  Confirmed horizontal displacement from the baseline
 *   (normalised view width); > 0.
 * @property {number} [stillTolerance=0.03]  Maximum Euclidean drift of the confirmed pose from
 *   the stability reference while stillness continues in "rearm"; > 0. Drift >= this value
 *   restarts the stillness clock. Only consulted when recent speed <= stillSpeed.
 * @property {number} [rearmMs=100]  Stillness time required in "rearm" before "armed" begins;
 *   >= 0. Works together with cooldownMs (the later deadline wins).
 * @property {number} [cooldownMs=150]  Minimum time between a turn and the next "armed" state;
 *   >= 0.
 * @property {number} [axisRatio=1.5]  How much larger |dx| must be than |dy| for a horizontal
 *   swipe (and |dy| than |dx| for a vertical reposition); > 0, normally >= 1.
 * @property {number} [windowMs=360]  Trajectory horizon in milliseconds for net travel /
 *   consistency and pruning; > 0. At least the newest two samples are always kept so sparse
 *   frame streams still accumulate; at most HISTORY_MAX samples are stored.
 * @property {number} [minVelocity=0.12]  Minimum recent horizontal speed for a turn, view widths
 *   per second; > 0.
 * @property {number} [minConsistency=0.6]  Minimum |netX| / pathX for a turn; > 0 and <= 1.
 * @property {number} [stillSpeed=0.08]  Maximum recent Euclidean speed that counts as stillness
 *   in "rearm", view widths per second; >= 0 and strictly less than minVelocity.
 *
 * @typedef {object} PhotoSwipeStep
 * @property {PhotoSwipeState} state  Fresh snapshot to pass into the next call.
 * @property {-1 | 0 | 1} turn  One-shot turn for this frame: +1 next, -1 previous, 0 none.
 */

/**
 * Default thresholds and timings for stepPhotoSwipe(), frozen. See the module comment for the
 * v1.5 -> v1.6 mapping and the reasoning behind every number.
 *
 * @type {Readonly<Required<PhotoSwipeOptions>>}
 */
export const PHOTO_SWIPE_DEFAULTS = Object.freeze({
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
});

/** Maximum samples kept in state.history (fixed-size buffer; 36 numbers at most). */
const HISTORY_MAX = 12;
/** Minimum span of the "recent" suffix used for velocity and stillness (milliseconds). */
const SETTLE_MS = 80;

/**
 * Create the idle state for the photo-swipe state machine.
 *
 * Every call returns a new mutable plain object; snapshots are never shared or mutated by this
 * module, so callers may keep old ones for comparison.
 *
 * @returns {PhotoSwipeState}
 */
export function createPhotoSwipeState() {
  return makeState("idle", 0, 0, 0, null, 0, null, null, 0, 0, 0, 0, []);
}

/**
 * Build a canonical state object with the documented key order.
 *
 * @param {PhotoSwipePhase} phase
 * @param {number} anchorX
 * @param {number} anchorY
 * @param {number} since
 * @param {number | null} stillSince
 * @param {-1 | 0 | 1} lastTurn
 * @param {number | null} lastTurnAt
 * @param {number | null} lastT
 * @param {number} dx
 * @param {number} dy
 * @param {number} velocity
 * @param {-1 | 0 | 1} direction
 * @param {number[]} history
 * @returns {PhotoSwipeState}
 */
function makeState(phase, anchorX, anchorY, since, stillSince, lastTurn, lastTurnAt, lastT, dx, dy, velocity, direction, history) {
  return { phase, anchorX, anchorY, since, stillSince, lastTurn, lastTurnAt, lastT, dx, dy, velocity, direction, history };
}

/**
 * Sign of a finite number as -1 | 0 | 1, never -0.
 *
 * @param {number} value
 * @returns {-1 | 0 | 1}
 */
function signOf(value) {
  return value > 0 ? 1 : value < 0 ? -1 : 0;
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
 * @param {boolean} allowZero  True for non-negative values, false for strictly positive values.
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
  const minConsistency = readOption(options, "minConsistency", false);
  if (minConsistency > 1) {
    throw new RangeError("stepPhotoSwipe: options.minConsistency must be a finite number in (0, 1]");
  }
  const minVelocity = readOption(options, "minVelocity", false);
  const stillSpeed = readOption(options, "stillSpeed", true);
  if (stillSpeed >= minVelocity) {
    throw new RangeError("stepPhotoSwipe: options.stillSpeed must be smaller than options.minVelocity");
  }
  return {
    armMs: readOption(options, "armMs", true),
    distance: readOption(options, "distance", false),
    stillTolerance: readOption(options, "stillTolerance", false),
    rearmMs: readOption(options, "rearmMs", true),
    cooldownMs: readOption(options, "cooldownMs", true),
    axisRatio: readOption(options, "axisRatio", false),
    windowMs: readOption(options, "windowMs", false),
    minVelocity,
    minConsistency,
    stillSpeed,
  };
}

/**
 * Read any previous value as a canonical active snapshot without modifying it.
 *
 * Returns null for idle, missing, non-object, unknown-phase, incomplete or internally
 * inconsistent snapshots; callers treat null exactly like idle and begin a fresh eligibility run.
 * A valid snapshot is copied with exactly the documented fields (and a fresh copy of history), so
 * unknown extra properties never leak into the next state.
 *
 * @param {*} state
 * @returns {PhotoSwipeState | null}
 */
function restoreState(state) {
  if (state === null || typeof state !== "object" || Array.isArray(state)) return null;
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
    velocity,
    direction,
    history,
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
  if (!isFiniteNumber(dx) || !isFiniteNumber(dy) || !isFiniteNumber(velocity)) return null;
  if (direction !== -1 && direction !== 0 && direction !== 1) return null;
  if (direction !== signOf(velocity)) return null;
  if (!Array.isArray(history) || history.length % 3 !== 0 || history.length > HISTORY_MAX * 3) return null;

  if (phase === "arming") {
    if (history.length !== 0 || stillSince !== null) return null;
  } else {
    if (history.length < 3) return null;
    let priorT = -Infinity;
    for (let i = 0; i < history.length; i += 3) {
      const ht = history[i];
      if (!isFiniteNumber(ht) || !isUnitNumber(history[i + 1]) || !isUnitNumber(history[i + 2])) return null;
      if (ht <= priorT) return null;
      priorT = ht;
    }
    if (history[0] < since || priorT !== lastT) return null;
    if (phase === "rearm") {
      if (stillSince !== null && (!isFiniteNumber(stillSince) || stillSince < since || stillSince > lastT)) return null;
    } else if (stillSince !== null) {
      return null;
    }
  }
  return makeState(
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
    velocity,
    direction,
    history.slice(),
  );
}

/**
 * Median of three finite numbers using comparisons only (no array allocation or sort).
 *
 * @param {number} a
 * @param {number} b
 * @param {number} c
 * @returns {number}
 */
function medianOfThree(a, b, c) {
  let lo = a;
  let mid = b;
  let hi = c;
  if (lo > mid) {
    const swap = lo;
    lo = mid;
    mid = swap;
  }
  if (mid > hi) {
    const swap = mid;
    mid = hi;
    hi = swap;
  }
  if (lo > mid) mid = lo;
  return mid;
}

/**
 * Append one sample to the flat trajectory buffer, pruning old samples first.
 *
 * Keeps every sample newer than windowMs, but always retains the newest two previous samples (so
 * the three-sample confirmation can still be reached on sparse frame streams) and at most
 * HISTORY_MAX - 1 previous samples (fixed buffer bound). Never mutates `prevHistory`.
 *
 * @param {number[]} prevHistory  Flat [t, x, y, ...] array, may be empty.
 * @param {number} t  Strictly newer timestamp.
 * @param {number} x  Normalised horizontal coordinate.
 * @param {number} y  Normalised vertical coordinate.
 * @param {number} windowMs  Positive trajectory horizon.
 * @returns {number[]} Fresh flat array.
 */
function appendHistory(prevHistory, t, x, y, windowMs) {
  const count = prevHistory.length / 3;
  let start = count;
  while (start > 0 && t - prevHistory[(start - 1) * 3] <= windowMs) start -= 1;
  const minStart = Math.max(0, count - 2);
  if (start > minStart) start = minStart;
  const maxStart = Math.max(0, count - (HISTORY_MAX - 1));
  if (start < maxStart) start = maxStart;
  const next = prevHistory.slice(start * 3);
  next.push(t, x, y);
  return next;
}

/**
 * Summarise a non-empty trajectory after the newest sample has been appended.
 *
 * @param {number[]} history  Flat [t, x, y, ...] array with at least one sample; newest t equals
 *   the current frame timestamp.
 * @param {number} t  Current frame timestamp (greater than every earlier timestamp).
 * @returns {{px: number, py: number, vx: number, vy: number, speed: number, netX: number,
 *   pathX: number, suffixT: number}} Confirmed position px/py (median of last up to 3 samples),
 *   recent-suffix velocity vx/vy in view widths per second, its Euclidean magnitude, net horizontal
 *   travel and total horizontal path over the whole buffer, and the oldest suffix timestamp.
 */
function analyzeTrajectory(history, t) {
  const n = history.length / 3;
  const last = (n - 1) * 3;
  let px = history[last + 1];
  let py = history[last + 2];
  if (n >= 3) {
    const prev2 = last - 3;
    const prev1 = last - 6;
    px = medianOfThree(history[prev1 + 1], history[prev2 + 1], history[last + 1]);
    py = medianOfThree(history[prev1 + 2], history[prev2 + 2], history[last + 2]);
  }
  // Shortest suffix with at least 3 samples and >= SETTLE_MS span, or the whole buffer.
  let s = n - 1;
  while (s > 0) {
    const count = n - s;
    if (count >= 3 && t - history[s * 3] >= SETTLE_MS) break;
    s -= 1;
  }
  const suffixT = history[s * 3];
  const dt = t - suffixT;
  // Velocity uses the newest accepted sample as its endpoint (true speed for constant motion);
  // the median-filtered px/py above remain the outlier-resistant position for distance/drift.
  const vx = ((history[last + 1] - history[s * 3 + 1]) / dt) * 1000;
  const vy = ((history[last + 2] - history[s * 3 + 2]) / dt) * 1000;
  let pathX = 0;
  for (let i = 3; i < history.length; i += 3) pathX += Math.abs(history[i + 1] - history[i - 2]);
  return {
    px,
    py,
    vx,
    vy,
    speed: Math.hypot(vx, vy),
    netX: px - history[1],
    pathX,
    suffixT,
  };
}

/**
 * Advance the photo-swipe state machine by one hand-tracking frame.
 *
 * Pure and deterministic: neither `state`, `input` nor `options` is modified, and the returned
 * `state` is always a fresh plain object (with a fresh history array) that can be fed straight
 * back on the next frame. See the module comment for gating responsibilities, turn direction,
 * coordinates, phase lifecycle and the full robustness contract.
 *
 * Frame rules (in order)
 *   1. Options are resolved and validated first; malformed overrides throw RangeError.
 *   2. `input.active !== true` (including a missing/null/primitives input): returns idle, turn 0.
 *   3. An active frame with an invalid x/y/wristX/wristY/t returns idle, turn 0.
 *   4. Missing/invalid previous state starts a new eligibility run (like idle): the first sample
 *      enters "arming" at that pose, or "armed" immediately when options.armMs === 0.
 *   5. With a valid previous snapshot: t earlier than state.lastT resets to idle; t equal to
 *      state.lastT ignores the sample (fresh copy, no progress, no turn).
 *   6. Otherwise the phase rules in the module comment apply and at most one turn is emitted.
 *
 * Recommended app integration (inside onHands(), after handlePinchFocus()):
 *
 *   import { createPhotoSwipeState, stepPhotoSwipe } from "./gesture-swipe.js";
 *   // hs.wristFilterX / hs.wristFilterY: OneEuroFilter instances for landmark 0 (see gesture-core).
 *   const focusStep = handlePinchFocus(g, cx, cy);
 *   const now = performance.now();
 *   const eligible =
 *     g === "pinch" && !!state.focused && photos.length > 1 && canPinchFocusNow();
 *   // h.wristX/wristY are the mirrored landmark-0 view coordinates (already 0..1 and filtered).
 *   // Pass them whenever the app has them; if they are absent the module falls back to h.x/h.y.
 *   const swipe = stepPhotoSwipe(hs.gestureSwipe, {
 *     active: eligible,
 *     x: clamp(h.x, 0, 1),
 *     y: clamp(h.y, 0, 1),
 *     wristX: Number.isFinite(h.wristX) ? clamp(h.wristX, 0, 1) : undefined,
 *     wristY: Number.isFinite(h.wristY) ? clamp(h.wristY, 0, 1) : undefined,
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
  const rawY = input.y;
  const rawWristX = input.wristX;
  const rawWristY = input.wristY;
  const hasY = rawY !== undefined && rawY !== null;
  const hasWristX = rawWristX !== undefined && rawWristX !== null;
  const hasWristY = rawWristY !== undefined && rawWristY !== null;
  if (
    !isUnitNumber(x) ||
    !isFiniteNumber(t) ||
    (hasY && !isUnitNumber(rawY)) ||
    (hasWristX && !isUnitNumber(rawWristX)) ||
    (hasWristY && !isUnitNumber(rawWristY))
  ) {
    return { state: createPhotoSwipeState(), turn: 0 };
  }

  // Pick the coordinate source for this frame: wrist landmark 0 when wristX is present, else the
  // legacy palm x/y. A missing vertical coordinate keeps the last stored y so an x-only caller
  // has no fake vertical component (0 on the very first frame).
  let sx;
  let sy;
  let hasSy;
  if (hasWristX) {
    sx = rawWristX;
    hasSy = hasWristY;
    sy = hasSy ? rawWristY : 0;
  } else {
    sx = x;
    hasSy = hasY;
    sy = hasSy ? rawY : 0;
  }
  if (!hasSy && prev !== null) {
    const lastIndex = prev.history.length;
    sy = lastIndex > 0 ? prev.history[lastIndex - 1] : prev.anchorY;
  }

  // Rule 4: idle or unusable previous snapshot -> begin a fresh eligibility run at this pose.
  if (prev === null) {
    if (cfg.armMs === 0) {
      return {
        state: makeState("armed", sx, sy, t, null, 0, null, t, 0, 0, 0, 0, [t, sx, sy]),
        turn: 0,
      };
    }
    return {
      state: makeState("arming", sx, sy, t, null, 0, null, t, 0, 0, 0, 0, []),
      turn: 0,
    };
  }

  // Rule 5: clock discontinuity or repeated timestamp.
  if (t < prev.lastT) return { state: createPhotoSwipeState(), turn: 0 };
  if (t === prev.lastT) return { state: prev, turn: 0 };

  // Rule 6: t > prev.lastT and the sample is valid.
  if (prev.phase === "arming") {
    if (t - prev.since >= cfg.armMs) {
      // Arming complete: the anchor and history start at the current pose; a later frame may swipe.
      return {
        state: makeState("armed", sx, sy, t, null, prev.lastTurn, prev.lastTurnAt, t, 0, 0, 0, 0, [t, sx, sy]),
        turn: 0,
      };
    }
    // Still arming: the anchor follows the hand, so opening drift never counts as travel.
    return {
      state: makeState("arming", sx, sy, prev.since, null, prev.lastTurn, prev.lastTurnAt, t, 0, 0, 0, 0, []),
      turn: 0,
    };
  }

  const history = appendHistory(prev.history, t, sx, sy, cfg.windowMs);
  const stats = analyzeTrajectory(history, t);
  const n = history.length / 3;
  const velocity = stats.vx;
  const direction = signOf(velocity);

  if (prev.phase === "armed") {
    const dx = stats.px - prev.anchorX;
    const dy = stats.py - prev.anchorY;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (n >= 3 && absDx >= cfg.distance && absDx >= absDy * cfg.axisRatio) {
      // Horizontal-dominant travel past the confirmed threshold. Also require the recent motion
      // to point the same way, be fast enough, and the buffered path to be mostly net travel.
      const consistent =
        stats.pathX > 0 && Math.abs(stats.netX) / stats.pathX >= cfg.minConsistency;
      if (
        velocity * dx > 0 &&
        stats.netX * dx > 0 &&
        Math.abs(velocity) >= cfg.minVelocity &&
        consistent
      ) {
        // Left => next (+1), right => previous (-1). Reset the trajectory for the rearm phase.
        const turn = dx < 0 ? 1 : -1;
        return {
          state: makeState("rearm", sx, sy, t, null, turn, t, t, 0, 0, velocity, direction, [t, sx, sy]),
          turn,
        };
      }
    }

    if (n >= 3 && absDy > 0 && absDy >= absDx * cfg.axisRatio) {
      // Clearly vertical repositioning: neutral, re-seat the baseline and trajectory at the
      // confirmed pose so it can never add up to a false horizontal swipe.
      return {
        state: makeState(
          "armed",
          stats.px,
          stats.py,
          prev.since,
          null,
          prev.lastTurn,
          prev.lastTurnAt,
          t,
          0,
          0,
          0,
          0,
          [t, stats.px, stats.py],
        ),
        turn: 0,
      };
    }

    // Below threshold, still collecting confirmation samples, or an ambiguous diagonal: keep the
    // baseline fixed and report the confirmed travel / recent velocity for debugging.
    return {
      state: makeState(
        "armed",
        prev.anchorX,
        prev.anchorY,
        prev.since,
        null,
        prev.lastTurn,
        prev.lastTurnAt,
        t,
        dx,
        dy,
        velocity,
        direction,
        history,
      ),
      turn: 0,
    };
  }

  // prev.phase === "rearm": no turn can fire here. Stillness is judged from recent speed first,
  // with the spatial tolerance acting only as a small drift guard while the hand is already slow.
  const still = stats.speed <= cfg.stillSpeed;
  if (!still) {
    // Moving (including continuing after the turn or racing back to a comfort pose). The
    // reference follows the confirmed pose and the stillness clock is cleared.
    return {
      state: makeState(
        "rearm",
        stats.px,
        stats.py,
        prev.since,
        null,
        prev.lastTurn,
        prev.lastTurnAt,
        t,
        0,
        0,
        velocity,
        direction,
        history,
      ),
      turn: 0,
    };
  }

  let anchorX = prev.anchorX;
  let anchorY = prev.anchorY;
  let stillSince = prev.stillSince;
  if (stillSince === null) {
    // First low-speed observation: the suffix already spans >= SETTLE_MS of low net speed, so
    // back-date the stillness clock to its oldest sample (never earlier than the turn).
    stillSince = Math.max(prev.since, stats.suffixT);
    anchorX = stats.px;
    anchorY = stats.py;
  } else if (Math.hypot(stats.px - anchorX, stats.py - anchorY) >= cfg.stillTolerance) {
    // Drifted while slow: restart the stability reference and clock from the confirmed pose.
    anchorX = stats.px;
    anchorY = stats.py;
    stillSince = t;
  }

  if (t - stillSince >= cfg.rearmMs && t - prev.lastTurnAt >= cfg.cooldownMs) {
    // Still long enough and past cooldown: re-anchor at the confirmed pose. No turn this frame.
    return {
      state: makeState(
        "armed",
        stats.px,
        stats.py,
        t,
        null,
        prev.lastTurn,
        prev.lastTurnAt,
        t,
        0,
        0,
        0,
        0,
        [t, stats.px, stats.py],
      ),
      turn: 0,
    };
  }

  // Still, but one of the two lockout timers has not expired yet.
  return {
    state: makeState(
      "rearm",
      anchorX,
      anchorY,
      prev.since,
      stillSince,
      prev.lastTurn,
      prev.lastTurnAt,
      t,
      stats.px - anchorX,
      stats.py - anchorY,
      velocity,
      direction,
      history,
    ),
    turn: 0,
  };
}
