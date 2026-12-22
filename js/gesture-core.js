// Pure gesture signal processing for the webcam hand controller.
//
// Nothing in here touches the DOM, MediaPipe or Three.js: every export is plain arithmetic, so
// the exact same code runs in the browser (through js/hands.js) and under `node --test`.
//
// Pipeline:
//   landmarks ──describeHandLandmarks()──▶ { openness, pinch, palmWidth, x, y, pinchX, pinchY,
//                                            wristX, wristY, supportReach, extendedSupport }
//             ──GestureGate.update()─────▶ stable gesture + One Euro filtered features
//
// Time convention: OneEuroFilter.filter(value, t) takes **seconds**; GestureGate timestamps are
// **milliseconds** (performance.now()), because hold and cooldown windows are expressed in ms.

const TWO_PI = Math.PI * 2;

export const GESTURE = Object.freeze({ NONE: "none", FIST: "fist", OPEN: "open", PINCH: "pinch" });

// ---------------------------------------------------------------------------------------------
// One Euro filter (Casiez, Roussel & Vogel, CHI 2012)
//
// Slow movements get heavy smoothing (small cutoff = stable cursor); fast movements raise the
// cutoff through the smoothed derivative, so the cursor catches up without constant lag.
// ---------------------------------------------------------------------------------------------

/** First-order low-pass alpha for a cutoff in Hz and a time step in seconds. */
export function smoothingAlpha(cutoff, dt) {
  if (!(cutoff > 0) || !(dt > 0)) return 1;
  const tau = 1 / (TWO_PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuroFilter {
  /**
   * @param {{minCutoff?: number, beta?: number, dCutoff?: number}} [options]
   *   minCutoff: cutoff in Hz at rest (> 0); beta: speed coefficient (>= 0);
   *   dCutoff: cutoff in Hz for the derivative estimate (> 0).
   */
  constructor({ minCutoff = 1.0, beta = 1.5, dCutoff = 1.0 } = {}) {
    if (!Number.isFinite(minCutoff) || minCutoff <= 0) throw new RangeError("OneEuroFilter: minCutoff must be > 0");
    if (!Number.isFinite(beta) || beta < 0) throw new RangeError("OneEuroFilter: beta must be >= 0");
    if (!Number.isFinite(dCutoff) || dCutoff <= 0) throw new RangeError("OneEuroFilter: dCutoff must be > 0");
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  /** Forget every previous sample (call after tracking is lost or the camera restarts). */
  reset() {
    this._x = 0;
    this._dx = 0;
    this._t = 0;
    this._initialized = false;
  }

  get initialized() {
    return this._initialized;
  }

  /** Last filtered value, or NaN before the first finite sample. */
  get value() {
    return this._initialized ? this._x : NaN;
  }

  /** Smoothed derivative estimate in units per second. */
  get velocity() {
    return this._initialized ? this._dx : 0;
  }

  /**
   * Filter one scalar sample.
   *
   * `tSeconds` should be monotonic for a live stream. A repeated or backwards timestamp keeps the
   * previous estimate and does not update the clock. Non-finite values are ignored, so one bad
   * landmark can never poison the filter state.
   */
  filter(value, tSeconds) {
    if (!Number.isFinite(value)) return this._initialized ? this._x : NaN;
    if (!Number.isFinite(tSeconds)) return this._initialized ? this._x : value;
    if (!this._initialized) {
      this._x = value;
      this._dx = 0;
      this._t = tSeconds;
      this._initialized = true;
      return value;
    }
    const dt = tSeconds - this._t;
    if (!(dt > 0)) return this._x;

    const dx = (value - this._x) / dt;
    const aD = smoothingAlpha(this.dCutoff, dt);
    this._dx += aD * (dx - this._dx);

    const cutoff = this.minCutoff + this.beta * Math.abs(this._dx);
    const a = smoothingAlpha(cutoff, dt);
    this._x += a * (value - this._x);
    this._t = tSeconds;
    return this._x;
  }
}

// ---------------------------------------------------------------------------------------------
// Hand shape analysis
//
// All distances are normalised by palm width, |index MCP (5) - pinky MCP (17)|, so thresholds do
// not depend on camera resolution, how far the hand is from the camera or how large it is.
//
// Only x/y are used for the features. MediaPipe's z is far noisier than the image-plane
// projection, and z noise would feed directly into the classification and pinch signal.
// ---------------------------------------------------------------------------------------------

export const DEFAULT_THRESHOLDS = Object.freeze({
  // Thumb tip to index tip (in palm widths). Exit > enter: once pinching, a slightly wider gap
  // still reads as a pinch until the fingers really separate.
  pinchEnter: 0.32,
  pinchExit: 0.42,
  // A closed fist can also bring thumb and index tips together. A pinch therefore additionally
  // needs the hand to be open enough that it is not a fist; exit < enter keeps a held pinch alive.
  pinchMinOpennessEnter: 1.52,
  pinchMinOpennessExit: 1.38,
  // OK-aware pinch. Only used when the features carry supportReach + extendedSupport (real
  // landmarks). An OK circle often leaves a tiny 2D gap between the pads, and the curled index
  // lowers `openness` and drags the gap wider while the wrist moves. The generic rule above is
  // left untouched for legacy callers; this second route trades the openness test for evidence
  // that the middle/ring/pinky support fingers are extended, which a fist or a nervous half-curl
  // cannot fake. A plain open hand (no thumb/index contact) is never matched because the OK gap
  // stays far below the thumb-to-index spread of an open palm.
  okPinchEnter: 0.38,
  okPinchExit: 0.56,
  okMinSupportExtended: 2,
  okSupportReachEnter: 1.50,
  okSupportReachExit: 1.42,
  // Mean wrist-to-fingertip reach (in palm widths). Exit bands overlap the enter bands on purpose
  // so a value sitting at a threshold cannot chatter between gestures.
  fistEnter: 1.4,
  fistExit: 1.52,
  openEnter: 1.86,
  openExit: 1.72,
});

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_MCP = 5;
const MIDDLE_MCP = 9;
const INDEX_TIP = 8;
const PINKY_MCP = 17;
const FINGER_TIPS = [8, 12, 16, 20];
const PALM_IDS = [0, 5, 9, 13, 17];
// The three fingers that stay extended in an OK sign: middle, ring and pinky (index is curled
// into the circle with the thumb, so it is deliberately excluded from the support metrics).
const SUPPORT_FINGERS = [
  { mcp: MIDDLE_MCP, pip: 10, tip: 12 },
  { mcp: 13, pip: 14, tip: 16 },
  { mcp: PINKY_MCP, pip: 18, tip: 20 },
];
// Wrist→middle-MCP is about 1.18 palm widths on a typical hand; used only if 5 and 17 degenerate.
const PALM_WIDTH_FROM_ARM = 0.85;
const MIN_PALM_WIDTH = 1e-4;

// A support finger counts as extended when BOTH rotation-invariant 2D checks pass:
//   - wrist→tip is at least 1.35× wrist→MCP (curled fingers in a fist measure ~0.97–1.08);
//   - the PIP joint (MCP–PIP–TIP) is at least 160° (a fist folds it to ~20–35°).
// Extended synthetic fingers measure ~1.69–1.87× and ~175–180°. Halfway between open and fist
// they measure ~1.38–1.44× and ~151–162°, so at most one counts as extended there; this keeps
// the open<->fist transition out of the OK branch. The angle also separates truly extended
// fingers viewed at a tilt (still ~180°) from relaxed, genuinely curled ones.
export const SUPPORT_EXTENSION_RULES = Object.freeze({
  minReachRatio: 1.35,
  minPipDegrees: 160,
});

function numberOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/** Merge partial threshold overrides with DEFAULT_THRESHOLDS, ignoring non-finite values. */
export function resolveThresholds(overrides = {}) {
  const resolved = {};
  for (const key of Object.keys(DEFAULT_THRESHOLDS)) {
    resolved[key] = numberOr(overrides?.[key], DEFAULT_THRESHOLDS[key]);
  }
  return resolved;
}

/**
 * Classify continuous hand features into an instantaneous gesture candidate.
 *
 * `previous` is the gesture the caller currently considers committed (or "none"). It selects the
 * wide "exit" bands, giving per-gesture hysteresis before temporal gating in GestureGate.
 * `thresholds` may be partial; missing entries fall back to DEFAULT_THRESHOLDS.
 *
 * @returns {"none" | "fist" | "open" | "pinch"}
 */
export function classifyHandShape(features, previous = GESTURE.NONE, thresholds = DEFAULT_THRESHOLDS) {
  const openness = features?.openness;
  const pinch = features?.pinch;
  if (!Number.isFinite(openness) || !Number.isFinite(pinch)) return GESTURE.NONE;
  const t = thresholds === DEFAULT_THRESHOLDS ? DEFAULT_THRESHOLDS : resolveThresholds(thresholds);

  const wasPinch = previous === GESTURE.PINCH;
  const pinchLimit = wasPinch ? t.pinchExit : t.pinchEnter;
  const pinchOpenMin = wasPinch ? t.pinchMinOpennessExit : t.pinchMinOpennessEnter;
  // 1. Generic pinch (legacy rule): thumb and index tips are close and the hand is not a fist.
  //    Features without OK support metrics always take this path, exactly as before.
  if (pinch <= pinchLimit && openness >= pinchOpenMin) return GESTURE.PINCH;
  // 1b. OK-aware pinch: support fingers (middle/ring/pinky) are extended, their mean reach is
  //     open-like, and thumb + index form a ring inside the slightly wider OK gap band. This
  //     catches OK poses whose curled index keeps `openness` under the generic minimum and keeps
  //     the lock when motion briefly stretches the visible gap; a fist has no extended support.
  if (isOkPinch(features, wasPinch, t)) return GESTURE.PINCH;
  // 2. Fist: all four fingertips fold back toward the wrist.
  if (openness <= (previous === GESTURE.FIST ? t.fistExit : t.fistEnter)) return GESTURE.FIST;
  // 3. Open: the fingertips reach far away from the wrist.
  if (openness >= (previous === GESTURE.OPEN ? t.openExit : t.openEnter)) return GESTURE.OPEN;
  return GESTURE.NONE;
}

/** True when real-landmark OK support metrics are present and well-formed. */
function hasSupportMetrics(features) {
  return Number.isFinite(features?.supportReach) && Number.isFinite(features?.extendedSupport);
}

/** OK-aware pinch route; never fires for legacy features that lack the support metrics. */
function isOkPinch(features, wasPinch, t) {
  if (!hasSupportMetrics(features)) return false;
  const pinchLimit = wasPinch ? t.okPinchExit : t.okPinchEnter;
  const supportReachMin = wasPinch ? t.okSupportReachExit : t.okSupportReachEnter;
  return (
    features.pinch <= pinchLimit &&
    features.supportReach >= supportReachMin &&
    features.extendedSupport >= t.okMinSupportExtended
  );
}

function isFinitePoint(point) {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function dist2(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Interior angle MCP–PIP–TIP in degrees (180° = straight); NaN for a degenerate joint. */
function pipAngleDegrees(mcp, pip, tip) {
  const ax = mcp.x - pip.x;
  const ay = mcp.y - pip.y;
  const bx = tip.x - pip.x;
  const by = tip.y - pip.y;
  const norm = Math.hypot(ax, ay) * Math.hypot(bx, by);
  if (!(norm > 0)) return NaN;
  const cosine = Math.max(-1, Math.min(1, (ax * bx + ay * by) / norm));
  return (Math.acos(cosine) * 180) / Math.PI;
}

/**
 * Turn 21 MediaPipe hand landmarks into the continuous features used by the gesture pipeline.
 *
 * Returned coordinates are in view space: x is mirrored (1 - x) by default so moving the hand to
 * the right moves the on-screen cursor to the right. Set `mirror: false` for raw camera space.
 * `openness` is the mean wrist→fingertip reach over the four non-thumb fingers; `pinch` is
 * thumb-tip→index-tip distance. Both are in palm widths. `x/y` is the palm centre (mean of wrist
 * and the four MCP joints) and `pinchX/pinchY` is the midpoint between thumb and index tips.
 * `wristX/wristY` is landmark 0 (the wrist) with the same mirroring as x. `supportReach` is the
 * mean wrist→tip reach of the three support fingers (12, 16, 20) in palm widths, and
 * `extendedSupport` counts how many of those three fingers are straight at the PIP joint and
 * reach clearly beyond their MCP joint (0..3); `supportExtended` holds the three booleans
 * (middle, ring, pinky) for diagnostics. Classification uses the raw values.
 *
 * Returns null for missing or non-finite landmarks, or when the hand is too degenerate to have a
 * usable palm width.
 *
 * @param {Array<{x: number, y: number, z?: number}>} landmarks
 * @param {{mirror?: boolean, thresholds?: object}} [options]
 * @returns {null | {x: number, y: number, pinchX: number, pinchY: number, openness: number,
 *   pinch: number, palmWidth: number, wristX: number, wristY: number, supportReach: number,
 *   extendedSupport: number, supportExtended: boolean[], gesture: "none" | "fist" | "open" | "pinch"}}
 */
export function describeHandLandmarks(landmarks, options = {}) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return null;
  for (let i = 0; i < 21; i++) {
    if (!isFinitePoint(landmarks[i])) return null;
  }

  const { mirror = true, thresholds = DEFAULT_THRESHOLDS } = options;
  const lm = landmarks;

  let palmWidth = dist2(lm[INDEX_MCP], lm[PINKY_MCP]);
  if (!(palmWidth > MIN_PALM_WIDTH)) {
    palmWidth = dist2(lm[WRIST], lm[MIDDLE_MCP]) * PALM_WIDTH_FROM_ARM;
  }
  if (!(palmWidth > MIN_PALM_WIDTH)) return null;

  let reach = 0;
  for (const tip of FINGER_TIPS) reach += dist2(lm[tip], lm[WRIST]);
  const openness = reach / (FINGER_TIPS.length * palmWidth);
  const pinch = dist2(lm[THUMB_TIP], lm[INDEX_TIP]) / palmWidth;

  // Support-finger metrics: index 8 is excluded because it is curled into the OK ring.
  let supportReach = 0;
  let extendedSupport = 0;
  const supportExtended = [];
  for (const finger of SUPPORT_FINGERS) {
    const tipDistance = dist2(lm[finger.tip], lm[WRIST]);
    const mcpDistance = dist2(lm[finger.mcp], lm[WRIST]);
    supportReach += tipDistance / palmWidth;
    const reachRatio = mcpDistance > MIN_PALM_WIDTH ? tipDistance / mcpDistance : 0;
    const straightDegrees = pipAngleDegrees(lm[finger.mcp], lm[finger.pip], lm[finger.tip]);
    const extended =
      reachRatio >= SUPPORT_EXTENSION_RULES.minReachRatio &&
      straightDegrees >= SUPPORT_EXTENSION_RULES.minPipDegrees;
    supportExtended.push(extended);
    if (extended) extendedSupport++;
  }
  supportReach /= SUPPORT_FINGERS.length;

  let palmX = 0;
  let palmY = 0;
  for (const index of PALM_IDS) {
    palmX += lm[index].x;
    palmY += lm[index].y;
  }
  palmX /= PALM_IDS.length;
  palmY /= PALM_IDS.length;

  const anchorX = (lm[THUMB_TIP].x + lm[INDEX_TIP].x) / 2;
  const anchorY = (lm[THUMB_TIP].y + lm[INDEX_TIP].y) / 2;
  const flip = (value) => (mirror ? 1 - value : value);

  const features = {
    x: flip(palmX),
    y: palmY,
    pinchX: flip(anchorX),
    pinchY: anchorY,
    wristX: flip(lm[WRIST].x),
    wristY: lm[WRIST].y,
    openness,
    pinch,
    palmWidth,
    supportReach,
    extendedSupport,
    supportExtended,
    gesture: GESTURE.NONE,
  };
  features.gesture = classifyHandShape(features, GESTURE.NONE, thresholds);
  return features;
}

// ---------------------------------------------------------------------------------------------
// GestureGate: hysteresis + candidate hold + cooldown + loss recovery for one hand
// ---------------------------------------------------------------------------------------------

export const FEATURE_KEYS = Object.freeze(["x", "y", "pinchX", "pinchY", "openness", "pinch", "palmWidth"]);
// Optional channels: present on real landmarks, absent from legacy feature fixtures. When missing
// the gate feeds the wrist filters with the palm centre (x/y), so the outputs stay finite.
export const OPTIONAL_FEATURE_KEYS = Object.freeze(["wristX", "wristY"]);
const FILTER_KEYS = Object.freeze([...FEATURE_KEYS, ...OPTIONAL_FEATURE_KEYS]);

/** One Euro settings per channel. Coordinates are normalized image units, shapes are ratios. */
export const DEFAULT_FILTERS = Object.freeze({
  // Palm centre drives scene rotation: quick to follow, still firm when the hand is at rest.
  x: Object.freeze({ minCutoff: 1.2, beta: 2.0, dCutoff: 1.2 }),
  y: Object.freeze({ minCutoff: 1.2, beta: 2.0, dCutoff: 1.2 }),
  // Raw wrist landmark 0, intended for photo swipes: a little quicker than the palm centre so a
  // deliberate left/right wrist move arrives promptly, while resting jitter still shrinks by ~75%.
  wristX: Object.freeze({ minCutoff: 1.6, beta: 3.0, dCutoff: 1.2 }),
  wristY: Object.freeze({ minCutoff: 1.6, beta: 3.0, dCutoff: 1.2 }),
  // Pinch anchor drives the photo-grab cursor.
  pinchX: Object.freeze({ minCutoff: 1.4, beta: 2.4, dCutoff: 1.2 }),
  pinchY: Object.freeze({ minCutoff: 1.4, beta: 2.4, dCutoff: 1.2 }),
  // Shape ratios are for display/debugging; classification itself runs on hysteresis in classifyHandShape.
  openness: Object.freeze({ minCutoff: 0.9, beta: 0.6, dCutoff: 1.0 }),
  pinch: Object.freeze({ minCutoff: 1.0, beta: 0.8, dCutoff: 1.0 }),
  palmWidth: Object.freeze({ minCutoff: 0.5, beta: 0.3, dCutoff: 1.0 }),
});

export const DEFAULT_GATE_CONFIG = Object.freeze({
  // A new gesture must win every frame for this long before it is committed.
  enterHoldMs: 160,
  // A gesture must stop winning for this long before "none" is committed.
  exitHoldMs: 140,
  // No new commit may happen for this long after a commit (including a drop back to "none").
  cooldownMs: 260,
  // After this much absence the filters are wiped, so a returning hand is not dragged by stale coordinates.
  lostResetMs: 240,
  // Pinch is the gesture users hold through motion (grab + wrist slide), so it gets its own timing.
  // Enter: 100 ms (≈3 frames at 30 fps, 6 at 60 fps) makes an OK ring commit sooner without
  // turning a single-frame flicker into a pinch. Exit: once pinch is committed, any other target
  // (open, fist or none) must persist for 200 ms before the lock is released, so a few unstable
  // 2D landmark frames during movement cannot drop the photo. Cooldown: the 120 ms pinch cooldown
  // applies to every commit that enters or leaves pinch, and a PINCH candidate only waits for
  // pinchCooldownMs after the last commit — so pinching right after open/fist, or re-pinching
  // after a release, never waits out the 260 ms general cooldown. A direct open <-> fist / none
  // commit that does not involve pinch keeps the full cooldownMs.
  pinchEnterHoldMs: 100,
  pinchExitHoldMs: 200,
  pinchCooldownMs: 120,
  ...DEFAULT_THRESHOLDS,
  filters: DEFAULT_FILTERS,
});

/**
 * Per-hand gesture state machine.
 *
 *   update(features, tMs)  one detected hand sample (features from describeHandLandmarks)
 *   lost(tMs)              no hand in this frame (also usable for every frame while absent)
 *   reset()                wipe committed state, candidate and filters (camera off / new session)
 *
 * Lifecycle:
 *   - idle / candidate / cooldown: committed gesture is "none" until a candidate has been held
 *     continuously for enterHoldMs (pinchEnterHoldMs for a pinch candidate, where a pinch may
 *     also commit after pinchCooldownMs rather than the general cooldown) and the cooldown
 *     window has passed.
 *   - active: a gesture is committed. It stays committed through brief noise or ambiguous poses;
 *     a rival gesture only replaces it after its own hold time and once the cooldown has expired.
 *     Leaving a committed pinch (to open, fist or none) needs pinchExitHoldMs. When any other
 *     gesture relaxes to an ambiguous pose, "none" is committed after exitHoldMs.
 *   - lost: a hand missing for less than exitHoldMs is coasted (visible: true, previous gesture and
 *     last filtered coordinates are kept) so a one-frame MediaPipe miss cannot break a pinch.
 *     After exitHoldMs the committed gesture drops to "none" (dropped: true), and after
 *     lostResetMs the filters are reset. Any returning hand must win a fresh candidate hold.
 *
 * All timestamps are milliseconds on one monotonic clock (performance.now()). Output:
 *   { visible, gesture, candidate, state, since, dropped, changed, rawGesture,
 *     x, y, wristX, wristY, pinchX, pinchY, openness, pinch, palmWidth }
 * `gesture` is the stable committed gesture; `rawGesture` is this frame's hysteresis-only candidate.
 * `changed` is true on the frame the committed gesture changed; `dropped` is true when it became "none".
 * `wristX/wristY` are One Euro filtered landmark 0; legacy features without wristX/wristY fall
 * back to filtering x/y so those channels remain finite.
 */
export class GestureGate {
  /**
   * @param {Partial<typeof DEFAULT_GATE_CONFIG> & {filters?: object}} [options]
   */
  constructor(options = {}) {
    const filters = {};
    for (const key of FILTER_KEYS) {
      const base = DEFAULT_FILTERS[key];
      const custom = options.filters?.[key] || {};
      filters[key] = Object.freeze({
        minCutoff: numberOr(custom.minCutoff, base.minCutoff),
        beta: numberOr(custom.beta, base.beta),
        dCutoff: numberOr(custom.dCutoff, base.dCutoff),
      });
    }
    this.config = Object.freeze({
      enterHoldMs: Math.max(0, numberOr(options.enterHoldMs, DEFAULT_GATE_CONFIG.enterHoldMs)),
      exitHoldMs: Math.max(0, numberOr(options.exitHoldMs, DEFAULT_GATE_CONFIG.exitHoldMs)),
      cooldownMs: Math.max(0, numberOr(options.cooldownMs, DEFAULT_GATE_CONFIG.cooldownMs)),
      lostResetMs: Math.max(0, numberOr(options.lostResetMs, DEFAULT_GATE_CONFIG.lostResetMs)),
      pinchEnterHoldMs: Math.max(
        0,
        numberOr(options.pinchEnterHoldMs, DEFAULT_GATE_CONFIG.pinchEnterHoldMs),
      ),
      pinchExitHoldMs: Math.max(
        0,
        numberOr(options.pinchExitHoldMs, DEFAULT_GATE_CONFIG.pinchExitHoldMs),
      ),
      pinchCooldownMs: Math.max(
        0,
        numberOr(options.pinchCooldownMs, DEFAULT_GATE_CONFIG.pinchCooldownMs),
      ),
      ...resolveThresholds(options),
      filters: Object.freeze(filters),
    });
    this.filters = {};
    for (const key of FILTER_KEYS) this.filters[key] = new OneEuroFilter(this.config.filters[key]);
    this._values = {};
    this.reset();
  }

  /** Full reset: committed gesture, candidate, cooldown clock, loss state and all filters. */
  reset() {
    for (const key of FILTER_KEYS) {
      this.filters[key].reset();
      this._values[key] = 0;
    }
    this.committed = GESTURE.NONE;
    this.committedAt = 0;
    this.candidate = GESTURE.NONE;
    this.candidateSince = 0;
    this.cooldownUntil = 0;
    this.pinchCooldownUntil = 0;
    this.lostAt = null;
    this.seen = false;
    this._clock = 0;
  }

  _resetFilters() {
    for (const key of FILTER_KEYS) {
      this.filters[key].reset();
      this._values[key] = 0;
    }
  }

  /** Apply the commit cooldowns that start at `fromMs`. */
  _setCooldown(fromMs, pinchRelated) {
    const general = pinchRelated ? this.config.pinchCooldownMs : this.config.cooldownMs;
    this.cooldownUntil = Math.max(this.cooldownUntil, fromMs + general);
    this.pinchCooldownUntil = Math.max(this.pinchCooldownUntil, fromMs + this.config.pinchCooldownMs);
  }

  _stateAt(t) {
    if (this.lostAt !== null && t - this.lostAt >= this.config.exitHoldMs) return "lost";
    if (this.committed !== GESTURE.NONE) return "active";
    if (this.candidate !== GESTURE.NONE) return "candidate";
    if (t < this.cooldownUntil) return "cooldown";
    return "idle";
  }

  _output(t, { visible, rawGesture, dropped, changed }) {
    const gesture = this.committed;
    return {
      visible,
      gesture,
      state: this._stateAt(t),
      candidate: this.candidate,
      since: gesture === GESTURE.NONE ? 0 : this.committedAt,
      dropped,
      changed,
      rawGesture,
      x: this._values.x,
      y: this._values.y,
      wristX: this._values.wristX,
      wristY: this._values.wristY,
      pinchX: this._values.pinchX,
      pinchY: this._values.pinchY,
      openness: this._values.openness,
      pinch: this._values.pinch,
      palmWidth: this._values.palmWidth,
    };
  }

  _time(timestampMs, method) {
    const t = Number(timestampMs);
    if (!Number.isFinite(t)) throw new TypeError(`GestureGate.${method}: timestampMs must be a finite number`);
    // Keep the gate clock monotonic even if a caller's clock jumps backwards.
    const clamped = Math.max(t, this._clock);
    this._clock = clamped;
    return clamped;
  }

  /**
   * Feed one detected hand.
   *
   * @param {{x: number, y: number, pinchX: number, pinchY: number, openness: number, pinch: number,
   *   palmWidth: number, wristX?: number, wristY?: number, supportReach?: number,
   *   extendedSupport?: number}} features
   * @param {number} timestampMs
   * @returns {object} stable output snapshot (see class comment)
   */
  update(features, timestampMs) {
    const t = this._time(timestampMs, "update");
    if (features == null) return this.lost(t);
    for (const key of FEATURE_KEYS) {
      if (!Number.isFinite(features[key])) {
        throw new TypeError(`GestureGate.update: features.${key} must be a finite number`);
      }
    }

    // A hand is back. A brief flicker keeps state and filters continuous. If the caller skipped
    // lost() calls, apply the same loss deadlines here so a long gap can never revive old state:
    // the committed gesture drops, the candidate starts fresh and long gaps wipe the filters.
    let droppedByGap = false;
    let changedByGap = false;
    if (this.lostAt !== null) {
      const gap = t - this.lostAt;
      if (gap >= this.config.exitHoldMs) {
        if (this.committed !== GESTURE.NONE) {
          const wasPinch = this.committed === GESTURE.PINCH;
          this.committed = GESTURE.NONE;
          this.committedAt = 0;
          this._setCooldown(this.lostAt + this.config.exitHoldMs, wasPinch);
          changedByGap = true;
          droppedByGap = true;
        }
        this.candidate = GESTURE.NONE;
        this.candidateSince = t;
      }
      if (gap >= this.config.lostResetMs) this._resetFilters();
      this.lostAt = null;
    }
    this.seen = true;

    const seconds = t / 1000;
    for (const key of FEATURE_KEYS) {
      this._values[key] = this.filters[key].filter(features[key], seconds);
    }
    const wristXInput = Number.isFinite(features.wristX) ? features.wristX : features.x;
    const wristYInput = Number.isFinite(features.wristY) ? features.wristY : features.y;
    this._values.wristX = this.filters.wristX.filter(wristXInput, seconds);
    this._values.wristY = this.filters.wristY.filter(wristYInput, seconds);

    const target = classifyHandShape(features, this.committed, this.config);
    let dropped = droppedByGap;
    let changed = changedByGap;

    if (target === this.committed) {
      // The committed gesture is still the best reading: nothing is pending.
      this.candidate = this.committed;
      this.candidateSince = t;
    } else if (target !== this.candidate) {
      this.candidate = target;
      this.candidateSince = t;
    }

    const readyAt = this.candidate === GESTURE.PINCH ? this.pinchCooldownUntil : this.cooldownUntil;
    if (this.candidate !== this.committed && t >= readyAt) {
      let holdMs;
      if (this.committed === GESTURE.PINCH) holdMs = this.config.pinchExitHoldMs;
      else if (this.candidate === GESTURE.PINCH) holdMs = this.config.pinchEnterHoldMs;
      else holdMs = this.candidate === GESTURE.NONE ? this.config.exitHoldMs : this.config.enterHoldMs;
      if (t - this.candidateSince >= holdMs) {
        const previous = this.committed;
        this.committed = this.candidate;
        this.committedAt = t;
        // Transitions into or out of pinch use the lighter pinch cooldown; general transitions
        // (open <-> fist, or a drop to none from open/fist) keep the full cooldownMs.
        this.cooldownUntil =
          t +
          (previous === GESTURE.PINCH || this.committed === GESTURE.PINCH
            ? this.config.pinchCooldownMs
            : this.config.cooldownMs);
        this.pinchCooldownUntil = t + this.config.pinchCooldownMs;
        this.candidateSince = t;
        changed = changed || previous !== this.committed;
        dropped = dropped || (previous !== GESTURE.NONE && this.committed === GESTURE.NONE);
      }
    }

    return this._output(t, { visible: true, rawGesture: target, dropped, changed });
  }

  /**
   * Feed one frame without a usable hand. Call every frame while the hand is absent.
   * The previous committed gesture is coasted for exitHoldMs, then dropped; filters are reset
   * lostResetMs after the first miss. Re-acquisition always goes through a fresh candidate hold.
   */
  lost(timestampMs) {
    const t = this._time(timestampMs, "lost");
    if (this.lostAt === null) this.lostAt = t;
    const gone = t - this.lostAt;
    let dropped = false;
    let changed = false;

    if (gone >= this.config.exitHoldMs) {
      if (this.committed !== GESTURE.NONE) {
        const wasPinch = this.committed === GESTURE.PINCH;
        this.committed = GESTURE.NONE;
        this.committedAt = 0;
        this._setCooldown(t, wasPinch);
        dropped = true;
        changed = true;
      }
      this.candidate = GESTURE.NONE;
      this.candidateSince = t;
    }
    if (gone >= this.config.lostResetMs) this._resetFilters();

    const visible = this.seen && gone < this.config.exitHoldMs;
    return this._output(t, { visible, rawGesture: GESTURE.NONE, dropped, changed });
  }
}
