// Hand tracking with MediaPipe Hand Landmarker, running entirely in the browser.
//
// MediaPipe supplies 21 raw landmarks per hand; gesture-core.js turns those into a stable, filtered
// hand for js/app.js:
//   - One Euro filtering for the cursor, pinch anchor and shape values
//   - fist / open / pinch classification with per-gesture hysteresis
//   - candidate hold, cooldown, brief-dropout grace, hand loss reset and fresh re-acquisition
//
// Every emitted hand keeps the object shape app.js already consumes:
//   { x, y, pinchX, pinchY, gesture, openness, pinch }  (plus id / state / rawGesture for debugging)
// and adds fields for the OK-aware pinch and wrist gestures: wristX/wristY (One Euro filtered
// landmark 0, mirrored like x), supportReach/extendedSupport (raw support-finger shape metrics,
// see gesture-core.js) and rawOpenness/rawPinch (this frame's unfiltered shape ratios).
// `gesture` is the committed, stable state; `rawGesture` is the unfiltered per-frame candidate.
//
// The library, its WebAssembly and the model are served from this site, so it also works where
// Google's and other CDNs are blocked (mainland China).

import { GestureGate, describeHandLandmarks } from "./gesture-core.js";

// In the normal site import.meta.url is the module URL. The bundled gift runtime is an
// inline module script with no sibling asset files; it always uses the embedded runtime
// below, so an unavailable import.meta.url must not throw while the bundle initialises.
const moduleRelativeUrl = (relative) => {
  try {
    const base = import.meta.url;
    return base ? new URL(relative, base).href : "";
  } catch {
    return "";
  }
};
// scripts/build-gift-runtime.mjs defines __STARLIT_GIFT_EMBEDDED__ as true. The guarded
// typeof below then constant-folds to false so esbuild removes the legacy URL branch from
// the gift bundle entirely. On the normal site the identifier is undefined and the
// original MediaPipe import/fetch path runs unchanged.

function embeddedGiftRuntime() {
  const runtime = globalThis.__STARLIT_GIFT_RUNTIME__;
  if (!runtime || typeof runtime !== "object") return null;
  const { vision, wasmFileset, modelBytes } = runtime;
  if (!vision || typeof vision.HandLandmarker?.createFromOptions !== "function") return null;
  if (!wasmFileset || typeof wasmFileset.wasmLoaderPath !== "string" || typeof wasmFileset.wasmBinaryPath !== "string") return null;
  if (!(modelBytes instanceof Uint8Array) || modelBytes.byteLength === 0) return null;
  return runtime;
}

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

// Normalized view-space distance within which a detection is treated as the same hand as last frame.
// This is only for identity matching (filters/gates per hand), not for gesture classification.
const MATCH_RADIUS = 0.28;

export class HandTracker {
  /**
   * @param {HTMLVideoElement} video
   * @param {HTMLCanvasElement} overlay
   * @param {(hands: Array<object>) => void} onFrame
   * @param {object} [gateOptions] optional GestureGate overrides (thresholds/timings/filters)
   */
  constructor(video, overlay, onFrame, gateOptions = {}) {
    this.video = video;
    this.overlay = overlay;
    this.octx = overlay.getContext("2d");
    this.onFrame = onFrame;
    this.gateOptions = gateOptions;
    this.running = false;
    this.starting = false;
    this.lastTime = -1;
    this.landmarker = null;
    this.stream = null;
    this.rafId = 0;
    this.session = 0;
    this.tracks = [];
    this.nextTrackId = 1;
  }

  async start() {
    if (this.running || this.starting) return;
    const session = ++this.session;
    this.starting = true;
    let landmarker = null;
    let stream = null;
    try {
      const embedded = embeddedGiftRuntime();
      let files;
      let HandLandmarker;
      let options;
      if (embedded) {
        // Self-contained gift: the HTML carries the vision bundle, SIMD wasm and model.
        ({ HandLandmarker } = embedded.vision);
        files = embedded.wasmFileset;
        const { modelBytes } = embedded;
        options = (delegate) => ({
          baseOptions: { modelAssetBuffer: modelBytes, delegate },
          runningMode: "VIDEO",
          // Every gesture here is one-handed. Tracking one hand avoids a second hand
          // stealing the result or resetting filters, and lowers per-frame work.
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } else if (typeof __STARLIT_GIFT_EMBEDDED__ === "undefined" || !__STARLIT_GIFT_EMBEDDED__) {
        const vision = await import(`${moduleRelativeUrl("../vendor/mediapipe")}/vision_bundle.mjs`);
        ({ HandLandmarker } = vision);
        files = await vision.FilesetResolver.forVisionTasks(`${moduleRelativeUrl("../vendor/mediapipe")}/wasm`);
        options = (delegate) => ({
          baseOptions: { modelAssetPath: moduleRelativeUrl("../models/hand_landmarker.task"), delegate },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } else {
        throw new Error("Embedded gift runtime is missing: cannot start hand tracking.");
      }
      try {
        landmarker = await HandLandmarker.createFromOptions(files, options("GPU"));
      } catch {
        if (session !== this.session) return;
        landmarker = await HandLandmarker.createFromOptions(files, options("CPU"));
      }
      if (session !== this.session) {
        // stop() was called while the model was loading: never touch the camera or start a loop.
        this.closeLandmarker(landmarker);
        return;
      }
      this.landmarker = landmarker;

      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (session !== this.session) {
        // stop() already released this.landmarker; a newer start() (if any) owns everything else.
        this.stopStream(stream);
        return;
      }
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      // stop() during play() has already released the stream, landmarker and overlay.
      if (session !== this.session) return;
      this.overlay.width = this.video.videoWidth || 640;
      this.overlay.height = this.video.videoHeight || 480;
      this.tracks = [];
      this.nextTrackId = 1;
      this.lastTime = -1;
      this.starting = false;
      this.running = true;
      this.loop();
    } catch (error) {
      if (session === this.session) {
        this.starting = false;
        this.releaseSession();
      } else {
        // An older start() lost the race with stop()/a newer start(): release only objects that
        // the current session does not own.
        if (stream && this.stream !== stream) this.stopStream(stream);
        if (landmarker && this.landmarker !== landmarker) this.closeLandmarker(landmarker);
      }
      throw error;
    }
  }

  /**
   * Stop tracking and release everything that was acquired: invalidates an in-flight start(),
   * cancels the animation frame, stops every camera track, detaches the video, closes the
   * landmarker and wipes the overlay + per-hand filters. Safe to call repeatedly.
   */
  stop() {
    this.session++;
    this.releaseSession();
  }

  releaseSession() {
    this.running = false;
    this.starting = false;
    if (this.rafId) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    const stream = this.stream;
    this.stream = null;
    this.stopStream(stream);
    if (this.video) {
      if (this.video.srcObject) {
        try {
          this.video.pause?.();
        } catch {
          /* the element may already be torn down */
        }
      }
      this.video.srcObject = null;
    }
    const landmarker = this.landmarker;
    this.landmarker = null;
    this.closeLandmarker(landmarker);
    this.tracks = [];
    this.nextTrackId = 1;
    this.lastTime = -1;
    if (this.octx) this.octx.clearRect(0, 0, this.overlay?.width || 0, this.overlay?.height || 0);
  }

  stopStream(stream) {
    if (!stream) return;
    try {
      const tracks = stream.getTracks ? stream.getTracks() : [];
      for (const track of tracks) {
        try {
          track.stop();
        } catch {
          /* keep releasing the remaining tracks */
        }
      }
    } catch {
      /* malformed / already released stream */
    }
  }

  closeLandmarker(landmarker) {
    if (!landmarker || typeof landmarker.close !== "function") return;
    try {
      const pending = landmarker.close();
      if (pending && typeof pending.catch === "function") pending.catch(() => {});
    } catch {
      /* already closed or WASM torn down */
    }
  }

  loop = () => {
    this.rafId = 0;
    if (!this.running || !this.landmarker) return;
    try {
      if (this.video.readyState >= 2 && this.video.currentTime !== this.lastTime) {
        this.lastTime = this.video.currentTime;
        const now = performance.now();
        const res = this.landmarker.detectForVideo(this.video, now);
        this.handleResult(res, now);
      }
    } catch (error) {
      console.error("HandTracker: frame failed", error);
    }
    if (this.running) this.rafId = requestAnimationFrame(this.loop);
  };

  handleResult(res, now) {
    const result = res || {};
    const { hands, sketches } = this.processFrame(result.landmarks || [], now);
    this.draw(sketches);
    if (typeof this.onFrame === "function") this.onFrame(hands);
  }

  /**
   * Turn one MediaPipe result worth of raw landmarks into stable hand objects.
   *
   * Pure with respect to the DOM (no camera / canvas access), so it is also what the Node tests
   * drive with synthetic hands and timestamps.
   *
   * @param {Array<Array<{x: number, y: number, z?: number}>>} landmarkSets
   * @param {number} now milliseconds
   * @returns {{hands: Array<object>, sketches: Array<{landmarks: Array<object>, gesture: string}>}}
   */
  processFrame(landmarkSets, now) {
    const t = Number(now);
    if (!Number.isFinite(t)) throw new TypeError("HandTracker.processFrame: now must be a finite number");
    const list = Array.isArray(landmarkSets) ? landmarkSets : [];
    const detections = [];
    for (const landmarks of list) {
      const features = describeHandLandmarks(landmarks);
      if (features) detections.push({ landmarks, features });
    }

    // Greedy nearest-neighbour matching keeps each hand's filters and gate across frames. This
    // matters with two hands: MediaPipe may return them in either order from frame to frame.
    const pairs = [];
    for (const track of this.tracks) {
      for (let i = 0; i < detections.length; i++) {
        const dx = detections[i].features.x - track.lastFeatures.x;
        const dy = detections[i].features.y - track.lastFeatures.y;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq <= MATCH_RADIUS * MATCH_RADIUS) pairs.push({ track, index: i, distanceSq });
      }
    }
    pairs.sort((a, b) => a.distanceSq - b.distanceSq);
    const assignedTrack = new Map();
    const assignedDetection = new Set();
    for (const pair of pairs) {
      if (assignedTrack.has(pair.track) || assignedDetection.has(pair.index)) continue;
      assignedTrack.set(pair.track, pair.index);
      assignedDetection.add(pair.index);
    }

    const frames = [];
    const surviving = [];
    for (const track of this.tracks) {
      const match = assignedTrack.get(track);
      if (match !== undefined) {
        const detection = detections[match];
        const out = track.gate.update(detection.features, t);
        track.lastFeatures = detection.features;
        track.lastLandmarks = detection.landmarks;
        track.lastSeenAt = t;
        frames.push({ track, out, landmarks: detection.landmarks });
        surviving.push(track);
      } else {
        const out = track.gate.lost(t);
        // Within exitHoldMs the gate coasts the last stable gesture; keep drawing the last skeleton.
        if (out.visible) frames.push({ track, out, landmarks: track.lastLandmarks });
        if (out.visible || t - track.lastSeenAt < track.gate.config.lostResetMs) surviving.push(track);
      }
    }

    for (let i = 0; i < detections.length; i++) {
      if (assignedDetection.has(i)) continue;
      const detection = detections[i];
      const track = {
        id: this.nextTrackId++,
        gate: new GestureGate(this.gateOptions),
        lastFeatures: detection.features,
        lastLandmarks: detection.landmarks,
        lastSeenAt: t,
      };
      const out = track.gate.update(detection.features, t);
      surviving.push(track);
      frames.push({ track, out, landmarks: detection.landmarks });
    }

    this.tracks = surviving;
    // Stable order by track age: hands[0] stays the same physical hand even if MediaPipe swaps order.
    frames.sort((a, b) => a.track.id - b.track.id);
    const hands = frames.map(({ track, out }) => {
      // Last detected raw features power the diagnostic fields. During a coasted dropout they
      // intentionally keep the last known values, just like the rest of the emitted hand.
      const raw = track.lastFeatures || {};
      return {
        x: out.x,
        y: out.y,
        wristX: out.wristX,
        wristY: out.wristY,
        pinchX: out.pinchX,
        pinchY: out.pinchY,
        gesture: out.gesture,
        openness: out.openness,
        pinch: out.pinch,
        rawGesture: out.rawGesture,
        state: out.state,
        rawOpenness: raw.openness,
        rawPinch: raw.pinch,
        supportReach: Number.isFinite(raw.supportReach) ? raw.supportReach : null,
        extendedSupport: Number.isFinite(raw.extendedSupport) ? raw.extendedSupport : null,
        id: track.id,
      };
    });
    const sketches = frames.map(({ landmarks, out }) => ({ landmarks, gesture: out.gesture }));
    return { hands, sketches };
  }

  /**
   * Draw the mirrored skeleton overlay. `sketches` is the second value returned by processFrame().
   */
  draw(sketches = []) {
    const c = this.octx;
    const o = this.overlay;
    if (!c || !o) return;
    c.clearRect(0, 0, o.width, o.height);
    for (const sketch of sketches) {
      const { landmarks: lm, gesture } = sketch;
      if (!Array.isArray(lm)) continue;
      const color = gesture === "pinch" ? "#ff8fb8" : gesture === "fist" ? "#7ec8ff" : "#ffd56b";
      c.strokeStyle = color;
      c.fillStyle = color;
      c.lineWidth = 2;
      const px = (p) => [(1 - p.x) * o.width, p.y * o.height];
      for (const [a, b] of CONNECTIONS) {
        if (!lm[a] || !lm[b]) continue;
        c.beginPath();
        c.moveTo(...px(lm[a]));
        c.lineTo(...px(lm[b]));
        c.stroke();
      }
      for (const p of lm) {
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        c.beginPath();
        c.arc(...px(p), 2.5, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
}
