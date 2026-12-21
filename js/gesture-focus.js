// Pure pinch-to-focus session state machine for the hand-gesture photo viewer.
//
// This module has no DOM, Three.js or app.js dependencies. js/app.js calls stepPinchFocus()
// once per hand-tracking frame, stores the returned `state` for the next frame, and applies the
// one-shot `open` / `close` events through focusPhoto(). The same file runs unchanged in the
// browser and under `node --test`.
//
// Vocabulary
//   token    Any non-null value used as a photo identity (the app passes Photo objects, tests
//            pass strings). Tokens are only ever compared with ===; they are never inspected,
//            copied or coerced.
//   owned    The photo this pinch session opened. Only a session that acquired a candidate owns one.
//   claimed  Set once per session, on the first frame where either a photo is already focused
//            (the session yields, owned stays null) or a candidate can be acquired (it owns that
//            token). A claimed session never acquires or opens anything again.
//
// One pinch press is one session: a contiguous run of frames whose input.gesture is exactly
// "pinch". Every other gesture (including a lost hand, "none", "fist", "open", wrong casing or a
// missing value) ends the session and returns the machine to idle.

/**
 * @typedef {object} PinchFocusState
 * @property {boolean} active  True from the first frame of a pinch until the first frame it ends.
 * @property {*} owned  Photo token opened by this pinch session, or null when it owns nothing.
 * @property {boolean} claimed  True once the session yielded to an existing focus or acquired a
 *   candidate. A claimed session never opens again. `claimed === true` with `owned === null` is
 *   the session that yielded to a photo the user had already opened: it neither opens nor closes.
 */

/**
 * @typedef {object} PinchFocusInput
 * @property {string} [gesture="none"]  Committed gesture for this frame. Only the exact string
 *   "pinch" presses; every other value ("fist", "open", "none", a missing hand, null/undefined,
 *   different casing, ...) is a release.
 * @property {*} [focused=null]  Photo token currently focused by the app, or null when none is.
 * @property {*} [candidate=null]  Photo token under the pinch anchor, or null when there is none.
 * @property {boolean} [canAcquire=true]  False while opening a photo is inappropriate (exporting,
 *   film, modal, ...). While false an unclaimed session keeps searching. It never blocks a
 *   release and never hides an existing focus.
 */

/**
 * @typedef {object} PinchFocusStep
 * @property {PinchFocusState} state  Fresh snapshot to pass into the next call.
 * @property {*} open  Photo token acquired on this frame (at most once per pinch session), else null.
 * @property {*} close  Owned photo token to release on this frame, else null.
 */

/**
 * Immutable template of the idle snapshot. `createPinchFocusState()` returns a fresh, mutable copy,
 * so this constant is only a convenient reference value (e.g. for `assert.deepEqual` in tests).
 *
 * @type {Readonly<PinchFocusState>}
 */
export const PINCH_FOCUS_IDLE = Object.freeze({ active: false, owned: null, claimed: false });

/**
 * Create the idle state for the pinch-to-focus state machine.
 *
 * Every call returns a new plain object with exactly `{ active: false, owned: null, claimed: false }`.
 * Snapshots are never shared or mutated by this module, so callers may keep old ones for comparison.
 *
 * @returns {PinchFocusState}
 */
export function createPinchFocusState() {
  return { active: false, owned: null, claimed: false };
}

/**
 * Read any value as a canonical snapshot without modifying it.
 *
 * Missing, null, primitive or malformed states behave like idle. A state that is not active owns
 * nothing and has not claimed anything. `owned` only counts on an active, claimed session: an
 * unclaimed session is still searching and must never own (or close) a photo. `claimed` stays true
 * with a null owner — that is how a session that yielded to an existing focus is represented.
 * Unknown extra properties are dropped from the returned snapshot.
 *
 * @param {*} state
 * @returns {PinchFocusState}
 */
function normalizeState(state) {
  const s = state !== null && typeof state === "object" ? state : null;
  if (!s || s.active !== true) return createPinchFocusState();
  const claimed = s.claimed === true;
  return {
    active: true,
    owned: claimed && s.owned !== null && s.owned !== undefined ? s.owned : null,
    claimed,
  };
}

/**
 * Advance the pinch-to-focus state machine by one frame.
 *
 * Pure and deterministic: neither `state` nor `input` is modified, and the returned `state` is a
 * fresh plain object that can be fed straight back on the next frame. The previous snapshot stays
 * untouched. One "session" is one uninterrupted run of frames whose `gesture` is exactly "pinch".
 *
 * Frame rules
 *   1. Release (`gesture !== "pinch"`): always returns idle. `close` is the previously owned token
 *      only if this session had opened a photo AND `focused` still identifies that exact photo
 *      (`focused === owned`). Otherwise `close` is null. A photo the gesture never owned — one
 *      focused by the user before the pinch, closed by them, or switched to mid-pinch — is never
 *      closed. When previously idle, a release frame is a silent no-op.
 *   2. First pinch frame (`active` false -> true): begins a new session with no owner and not yet
 *      claimed, then tries to claim it on this same frame so an eligible candidate opens with no
 *      extra frame of delay.
 *   3. Unclaimed pinch frame: an existing `focused` photo wins. The session becomes claimed with
 *      no owner (`owned: null`) and never opens or closes anything. Otherwise, when `canAcquire`
 *      is true and a non-null `candidate` is under the pinch anchor, it is acquired: `owned` and
 *      `open` become that token and the session becomes claimed. Otherwise the session stays
 *      unclaimed (searching) and retries on every following frame.
 *   4. Claimed pinch frame: no events and no new ownership. Even if the user closes the owned
 *      photo or switches to another one, the same press never re-opens anything; `owned` is kept
 *      until release, where rule 1 decides whether `close` is emitted.
 *
 * `open` and `close` are one-shot events for the current frame only; the caller applies them (for
 * example `focusPhoto(open)` and `focusPhoto(null)`). They are null when there is nothing to do.
 * Compare with `!== null` (not truthiness): a token may be any non-null identity, including a
 * falsy value such as 0 or "".
 *
 * @param {PinchFocusState | null | undefined} state  Snapshot returned by the previous call.
 *   Anything else (null, undefined, a primitive, missing fields, a stale snapshot whose leftover
 *   fields contradict `active`/`claimed`) is read defensively; see normalizeState().
 * @param {PinchFocusInput | null | undefined} [input]  This frame's inputs; omitted fields use defaults.
 * @returns {PinchFocusStep} `{ state, open, close }`.
 */
export function stepPinchFocus(state, input = {}) {
  const previous = normalizeState(state);
  const gesture = input?.gesture ?? "none";
  const focused = input?.focused ?? null;
  const candidate = input?.candidate ?? null;
  const canAcquire = input?.canAcquire ?? true;

  // Release frame: anything except the exact string "pinch" ends the session.
  if (gesture !== "pinch") {
    const shouldClose =
      previous.active && previous.owned !== null && focused === previous.owned;
    return {
      state: createPinchFocusState(),
      open: null,
      close: shouldClose ? previous.owned : null,
    };
  }

  // A claimed session is settled: keep ownership until release, never open again.
  if (previous.active && previous.claimed) {
    return { state: previous, open: null, close: null };
  }

  // First frame of a pinch, or a still-searching session. A photo the user already has open
  // always wins: claim the session and yield without opening anything or taking ownership.
  if (focused !== null) {
    return { state: { active: true, owned: null, claimed: true }, open: null, close: null };
  }

  // Acquire the candidate under the pinch anchor once, as soon as acquisition is allowed.
  if (canAcquire && candidate !== null) {
    return {
      state: { active: true, owned: candidate, claimed: true },
      open: candidate,
      close: null,
    };
  }

  // Searching: nothing under the anchor, or acquisition is temporarily blocked. Retry next frame.
  return { state: { active: true, owned: null, claimed: false }, open: null, close: null };
}
