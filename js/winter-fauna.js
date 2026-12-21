// Winter fauna layer for 《星愿来信》 — an original, hand-painted Canvas2D far scene.
//
// A small deer family (antlered stag, doe, fawn and one far doe) stands on the
// snowfield in front of tiny snow-roofed cabins with warm windows and slow
// chimney smoke. Every animal and cabin is painted procedurally into a small
// canvas (no external images, no borrowed paths) and shown as a camera-space
// sprite at z ≈ -33…-36, so it follows orbit / zoom like a painted backdrop.
//
// Public API:
//   const fauna = createWinterFauna({ THREE, camera, quality: "high", seed: 20261225 });
//   camera.add(fauna.group);                       // camera must already be in the scene
//   fauna.update(dt, time, { galaxy: 0, intro: 1, dim: 1, reduced: false });
//   fauna.setQuality("high" | "balanced" | "low");
//   fauna.dispose();
//
// Layout is expressed in normalised screen coordinates (x → right, y → down)
// and converted to camera-local space from the camera's projection (fov, aspect,
// zoom, and the `camera.view` lens offset created by camera.setViewOffset) every
// time those change, so the herd stays pinned to the same screen composition.
// The layer lowers itself into snow at y≈0.70 (wide) / ≈0.60 (portrait), keeps
// clear of the title block (x<.45, y>.56) and the toolbar, hides itself by
// galaxy≈.55, and is visible only faintly during the opening animation.
//
// Animation is deliberately slow: poses are re-painted at 7–9 fps per animal,
// staggered across frames, with breathing, occasional grazing, head turns,
// ear flicks, blinking and smoke / window-light breathing. reduced=true freezes
// the herd on a calm alert pose. update() allocates nothing in its hot path.
//
// Pure helpers (quality names, fade curve, preset selection, screen→local math)
// are exported for deterministic static tests.

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export const FAUNA_LIMITS = Object.freeze({
  WIDE_MIN_ASPECT: 0.82,
  MIN_DEPTH: 32.5,
  MAX_DEPTH: 36.5,
  GALAXY_START: 0.04,
  GALAXY_END: 0.55,
  INTRO_MIN_ALPHA: 0.14,
  HIGH_FPS: 9,
  BALANCED_FPS: 8,
  LOW_FPS: 7,
});

export const FAUNA_SUMMARY = Object.freeze({
  name: "winter-fauna",
  version: "1.2.0",
  wide: Object.freeze({ deer: [4, 3, 2], cabins: [3, 2, 2], order: ["high", "balanced", "low"] }),
  portrait: Object.freeze({ deer: [2, 2, 2], cabins: [1, 1, 1], order: ["high", "balanced", "low"] }),
  depthRange: Object.freeze([33.2, 35.8]),
});

// ─────────────────────────────────────────────────────────────────────────────
// Small deterministic helpers
// ─────────────────────────────────────────────────────────────────────────────

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a || 1e-9));
  return t * t * (3 - 2 * t);
};
/** Smooth 0→1→0 window over a normalised cycle coordinate u. */
const windowEnv = (u, a, b, c, d) => smoothstep(a, b, u) * (1 - smoothstep(c, d, u));

/** Normalise the public quality names. Unrecognised values fall back to "high". */
export function normalizeFaunaQuality(q) {
  const s = String(q == null ? "" : q).trim().toLowerCase();
  if (s === "low" || s === "minimal" || s === "0" || s === "potato") return "low";
  if (s === "balanced" || s === "medium" || s === "mid" || s === "1") return "balanced";
  return "high";
}

/** Pick the layout family for a camera aspect ratio. */
export function faunaPreset(aspect) {
  const a = Number.isFinite(aspect) && aspect > 0.01 ? aspect : 1.6;
  return a < FAUNA_LIMITS.WIDE_MIN_ASPECT ? "portrait" : "wide";
}

/**
 * Overall layer opacity for the caller's state.
 *   galaxy 0→1 fades the layer out between 0.04 and 0.55 (and back in on return).
 *   intro 0→1 is faintly visible from the start and reaches full strength near 1.
 *   dim 0→1 scales brightness directly (photo focus).
 */
export function faunaFade(galaxy, intro, dim) {
  const g = clamp01(Number.isFinite(+galaxy) ? +galaxy : 0);
  const i = clamp01(Number.isFinite(+intro) ? +intro : 1);
  const d = clamp01(Number.isFinite(+dim) ? +dim : 1);
  const galaxyK = 1 - smoothstep(FAUNA_LIMITS.GALAXY_START, FAUNA_LIMITS.GALAXY_END, g);
  const introK = FAUNA_LIMITS.INTRO_MIN_ALPHA + (1 - FAUNA_LIMITS.INTRO_MIN_ALPHA) * smoothstep(0.06, 0.9, i);
  return galaxyK * introK * d;
}

/**
 * First two rows of a symmetric-axis PerspectiveCamera projection, accounting
 * for zoom and for `camera.setViewOffset()` (the app's horizontal lens shift).
 * Returns [m0, m5, m8, m9] so that for a camera-local point (x,y,−d):
 *   ndcX = m0*x/d − m8,   ndcY = m5*y/d − m9.
 */
export function faunaProjectionBasis(fovDeg, aspect, zoom, view, out) {
  const fov = Number.isFinite(fovDeg) ? clamp(fovDeg, 5, 150) : 41;
  const asp = Number.isFinite(aspect) && aspect > 0.01 ? aspect : 1.6;
  const z = Number.isFinite(zoom) && zoom > 0.01 ? zoom : 1;
  const top0 = Math.tan(fov * DEG * 0.5) / z;
  let m0 = 1 / (top0 * asp);
  let m5 = 1 / top0;
  let m8 = 0;
  let m9 = 0;
  if (
    view && view.enabled &&
    Number.isFinite(view.fullWidth) && view.fullWidth > 0 &&
    Number.isFinite(view.fullHeight) && view.fullHeight > 0 &&
    Number.isFinite(view.width) && view.width > 0 &&
    Number.isFinite(view.height) && view.height > 0 &&
    Number.isFinite(view.offsetX) && Number.isFinite(view.offsetY)
  ) {
    let width = 2 * top0 * asp;
    let height = 2 * top0;
    let left = -0.5 * width;
    let top = top0;
    left += (view.offsetX * width) / view.fullWidth;
    top -= (view.offsetY * height) / view.fullHeight;
    width *= view.width / view.fullWidth;
    height *= view.height / view.fullHeight;
    const right = left + width;
    const bottom = top - height;
    m0 = 2 / width;
    m5 = 2 / height;
    m8 = (right + left) / width;
    m9 = (top + bottom) / height;
  }
  const o = out || [0, 0, 0, 0];
  o[0] = m0;
  o[1] = m5;
  o[2] = m8;
  o[3] = m9;
  return o;
}

/**
 * Convert a normalised screen point (x→right, y→down, 0..1) to camera-local
 * coordinates at `depth` metres in front of the lens. Writes into `out`.
 * `view` is the optional camera.view from PerspectiveCamera.setViewOffset().
 */
export function faunaScreenToLocal(sx, sy, depth, fovDeg, aspect, zoom, out, view) {
  const d = Math.abs(depth);
  const b = faunaProjectionBasis(fovDeg, aspect, zoom, view, [0, 0, 0, 0]);
  const p = out || { x: 0, y: 0, z: 0 };
  p.x = (d * ((sx - 0.5) * 2 + b[2])) / b[0];
  p.y = (d * ((0.5 - sy) * 2 + b[3])) / b[1];
  p.z = -d;
  return p;
}

/** Seeded PRNG (mulberry32 with a string/number FNV hash). */
export function createFaunaRng(seed) {
  const s = typeof seed === "string" ? seed : String(seed == null ? 20261225 : seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = (h ^ 0x9e3779b9) >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hexRgb(hex) {
  let h = String(hex).replace("#", "");
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** "#rrggbb" + alpha → css rgba() string. */
function rgba(hex, a) {
  const c = hexRgb(hex);
  return `rgba(${c[0]},${c[1]},${c[2]},${clamp01(a).toFixed(3)})`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Canvas2D helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Soft elliptical gradient blob; optionally additive. */
function softEllipse(ctx, x, y, rx, ry, stops, mode) {
  if (rx <= 0 || ry <= 0) return;
  ctx.save();
  if (mode === "lighter") ctx.globalCompositeOperation = "lighter";
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (let i = 0; i < stops.length; i += 2) g.addColorStop(clamp01(stops[i]), stops[i + 1]);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function fillPolygon(ctx, pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokePolyline(ctx, pts, style, width) {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.strokeStyle = style;
  ctx.lineWidth = width;
  ctx.stroke();
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

// ── ribbon geometry (legs, antlers): Catmull-Rom centre line + half widths ──

function catmullSample(pts, sub) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    for (let j = 0; j < sub; j++) {
      const t = j / sub;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push([pts[n - 1][0], pts[n - 1][1]]);
  return out;
}

function ribbonOutline(pts, halfWidths, sub) {
  const c = catmullSample(pts, sub || 4);
  const m = c.length;
  const left = [];
  const right = [];
  const ws = [];
  for (let i = 0; i < m; i++) {
    const f = (i / (m - 1)) * (halfWidths.length - 1);
    const a = Math.floor(f);
    const b = Math.min(halfWidths.length - 1, a + 1);
    const w = lerp(halfWidths[a], halfWidths[b], f - a);
    ws.push(w);
    const p = c[i];
    const pa = c[Math.max(0, i - 1)];
    const pb = c[Math.min(m - 1, i + 1)];
    let dx = pb[0] - pa[0];
    let dy = pb[1] - pa[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy;
    const ny = dx;
    left.push([p[0] + nx * w, p[1] + ny * w]);
    right.push([p[0] - nx * w, p[1] - ny * w]);
  }
  return { left, right, center: c, widths: ws };
}

function traceRibbon(ctx, rib) {
  const L = rib.left;
  const R = rib.right;
  ctx.beginPath();
  ctx.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i < L.length; i++) ctx.lineTo(L[i][0], L[i][1]);
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  ctx.closePath();
}

// ─────────────────────────────────────────────────────────────────────────────
// Palette — ink night, frost blue, pale snow and restrained candle gold
// ─────────────────────────────────────────────────────────────────────────────

const PAL = {
  ink: "#081221",
  deep: "#14273d",
  slate: "#233d56",
  steel: "#355570",
  mist: "#587c99",
  blue: "#7d9fb8",
  frost: "#a7c7d8",
  pale: "#cfe2ea",
  snow: "#e8f1f0",
  cream: "#efe0c4",
  warmPale: "#f1d9b0",
  gold: "#e3bf8c",
  amber: "#c6925f",
  ember: "#ffd18a",
  hide: "#1a2c40",
};

// ─────────────────────────────────────────────────────────────────────────────
// Deer anatomy — one base side-profile design, specialised per animal
// Local base space: ground at y=0, animal faces −x, roughly 420 units tall.
// ─────────────────────────────────────────────────────────────────────────────

const DEER_BASE = {
  B: [-62, -184],
  H: [-126, -276],
  neckPts: [[-62, -184], [-80, -213], [-98, -244], [-115, -272], [-128, -284]],
  neckW: [25, 24.5, 21, 15.5, 11.5],
  legs: {
    hindFar: { pts: [[62, -152], [79, -124], [89, -99], [91, -77], [81, -50], [74, -25], [73, -9]], widths: [21, 18.5, 12.5, 9.4, 6.6, 6.2, 7.2], hoofX: 73, hoofW: 12.5 },
    hindNear: { pts: [[92, -173], [86, -156], [101, -131], [112, -104], [114, -78], [103, -48], [95, -24], [94, -9]], widths: [8, 21, 23, 15.5, 11.2, 7.8, 7.0, 8.0], hoofX: 94, hoofW: 15.5 },
    foreFar: { pts: [[-52, -146], [-52, -114], [-51, -80], [-51, -56], [-50, -24], [-50, -9]], widths: [14.5, 13, 9.2, 7.5, 6.2, 7.0], hoofX: -51, hoofW: 12.5 },
    foreNear: { pts: [[-79, -165], [-79, -150], [-74, -116], [-70, -80], [-70, -56], [-72, -24], [-73, -9]], widths: [7.5, 16, 17, 11.6, 9.2, 7.4, 8.2], hoofX: -74, hoofW: 15.5 },
  },
  antler: [
    { pts: [[0, 0], [6, -22], [13, -43], [24, -62], [32, -81], [30, -99], [21, -116], [9, -130]], widths: [4.7, 4.5, 4.1, 3.7, 3.3, 2.9, 2.4, 1.7] },
    { pts: [[2, -12], [-11, -15], [-26, -22], [-39, -38]], widths: [3.3, 2.9, 2.3, 1.4] },
    { pts: [[10, -40], [-4, -50], [-15, -64], [-20, -84]], widths: [3.1, 2.7, 2.2, 1.3] },
    { pts: [[24, -65], [38, -72], [48, -86], [51, -104]], widths: [3, 2.6, 2.1, 1.3] },
    { pts: [[29, -92], [42, -99], [51, -113], [53, -131]], widths: [2.7, 2.3, 1.8, 1.2] },
    { pts: [[17, -120], [-1, -126], [-17, -137], [-24, -152]], widths: [2.5, 2.1, 1.6, 1.1] },
  ],
};

const DEER_SPECS = {
  stag: {
    sx: 1, sy: 1, headScale: 0.98, earScale: 1, antlerScale: 0.97, eyeScale: 1,
    sxHeadExtra: 1, facing: 1,
    palette: {
      rimWarm: "#edcfa0", rimCool: "#bcd9e6", rimMid: "#d3cebc",
      coatTop: "#bdc6c0", coatHi: "#9fb8c2", coatUpper: "#7fa2b8", coatMid: "#567b98",
      coatLow: "#355570", coatDeep: "#203952", bounce: "#6f8fa4",
      legNear: ["#3d5f7b", "#345673", "#284660", "#1c334b"], legFar: ["#243f59", "#1b334c", "#152a40"],
      markLight: ["#c9dce4", "#b6cedb", "#d9ceb8", "#a5c2d1"], markDark: ["#0d2035", "#142b43", "#0a1b2e"],
    },
    mane: 1, dapple: 0, rumpDapple: 0, fluff: true,
    pose: {
      period: 36, offset: 0.1, graze: [0.5, 0.56, 0.68, 0.76], grazeAmt: 0.24,
      look: [0.22, 0.28, 0.42, 0.5], lookAmt: 0.7, earA: [0.05, 0.062, 0.082, 0.1],
      earB: [0.79, 0.802, 0.825, 0.845], tail: [0.86, 0.88, 0.9, 0.93],
      breathPer: 4.8, breathPhase: 0.4, blinkPer: 5.7, blinkOff: 1.3,
      earBase: 0.36, earFar: 0.6,
    },
  },
  doe: {
    sx: 0.94, sy: 0.86, headScale: 0.88, earScale: 1.27, antlerScale: 0, eyeScale: 1.08,
    facing: 1,
    palette: {
      rimWarm: "#e8c998", rimCool: "#bddae6", rimMid: "#d6cfbf",
      coatTop: "#c0c4bc", coatHi: "#a3b7c0", coatUpper: "#84a5ba", coatMid: "#5d7e9a",
      coatLow: "#3a5a76", coatDeep: "#243e58", bounce: "#7594a8",
      legNear: ["#41617c", "#365572", "#29455f", "#1e334a"], legFar: ["#27435c", "#1e374f", "#162b40"],
      markLight: ["#cfdfe5", "#b9d0db", "#dcd0bb", "#a9c4d1"], markDark: ["#102338", "#172d45", "#0b1c2f"],
    },
    mane: 0.45, dapple: 0, rumpDapple: 4, fluff: true,
    pose: {
      period: 28, offset: 0.08, graze: [0.46, 0.52, 0.66, 0.72], grazeAmt: 0.94,
      look: [0.18, 0.24, 0.34, 0.4], lookAmt: 0.55, earA: [0.9, 0.912, 0.932, 0.945],
      earB: [0.04, 0.05, 0.07, 0.085], tail: [0.1, 0.12, 0.14, 0.18],
      breathPer: 4.1, breathPhase: 2.1, blinkPer: 6.4, blinkOff: 3.0,
      earBase: 0.42, earFar: 0.68,
    },
  },
  fawn: {
    sx: 0.72, sy: 0.68, headScale: 0.78, earScale: 1.36, antlerScale: 0, eyeScale: 1.16,
    facing: 1,
    palette: {
      rimWarm: "#e8d0a6", rimCool: "#bddae6", rimMid: "#d6cfbf",
      coatTop: "#c3baa8", coatHi: "#a7b3b2", coatUpper: "#88a2b1", coatMid: "#648294",
      coatLow: "#456278", coatDeep: "#2e485f", bounce: "#7f9cac",
      legNear: ["#46637c", "#3b5873", "#2c4861", "#203950"], legFar: ["#2b465e", "#223a51", "#182e43"],
      markLight: ["#d2dfdc", "#bdd2d3", "#e0d3b9", "#adc6ce"], markDark: ["#172b3f", "#1e374e", "#112538"],
    },
    mane: 0.2, dapple: 1, rumpDapple: 0, fluff: true,
    pose: {
      period: 23, offset: 0.12, graze: [0.44, 0.5, 0.62, 0.69], grazeAmt: 0.62,
      look: [0.16, 0.22, 0.3, 0.37], lookAmt: 0.75, earA: [0.8, 0.812, 0.832, 0.845],
      earB: [0.05, 0.06, 0.08, 0.095], tail: [0.24, 0.26, 0.275, 0.3],
      breathPer: 3.2, breathPhase: 4.3, blinkPer: 4.6, blinkOff: 2.0,
      earBase: 0.44, earFar: 0.72,
    },
  },
  far: {
    sx: 0.93, sy: 0.82, headScale: 0.86, earScale: 1.2, antlerScale: 0, eyeScale: 1, facing: -1,
    palette: {
      rimWarm: "#d6c5a8", rimCool: "#aac8d7", rimMid: "#b4c7cd",
      coatTop: "#9fb4bd", coatHi: "#8aa6b6", coatUpper: "#7193a8", coatMid: "#55768e",
      coatLow: "#37566f", coatDeep: "#263f56", bounce: "#5f7f95",
      legNear: ["#385871", "#304e67", "#264159", "#1c334a"], legFar: ["#223c55", "#1c334a", "#15293d"],
      markLight: ["#aec8d3", "#9fbdcb", "#c0c2b6", "#91b1c2"], markDark: ["#112439", "#182e45", "#0d1f33"],
    },
    mane: 0.3, dapple: 0, rumpDapple: 3, fluff: false,
    pose: {
      period: 31, offset: 0.06, graze: [0.4, 0.47, 0.62, 0.7], grazeAmt: 0.72,
      look: [0.16, 0.22, 0.3, 0.36], lookAmt: 0.42, earA: [0.84, 0.852, 0.87, 0.882],
      earB: [0.04, 0.05, 0.068, 0.08], tail: [0.14, 0.16, 0.175, 0.2],
      breathPer: 4.4, breathPhase: 1.1, blinkPer: 6.8, blinkOff: 4.2,
      earBase: 0.4, earFar: 0.66,
    },
  },
};

const RIB_CACHE = (() => {
  const legs = {};
  for (const key of Object.keys(DEER_BASE.legs)) {
    const l = DEER_BASE.legs[key];
    legs[key] = { rib: ribbonOutline(l.pts, l.widths, 4), hoofX: l.hoofX, hoofW: l.hoofW, topY: l.pts[0][1] };
  }
  const neck = ribbonOutline(DEER_BASE.neckPts, DEER_BASE.neckW, 3);
  const antler = DEER_BASE.antler.map((b) => ribbonOutline(b.pts, b.widths, 3));
  return { legs, neck, antler };
})();

// A calm, deterministic pose sampled from the animal's own slow clock.
function deerPose(cfg, t) {
  const period = cfg.period;
  const cycF = t / period + cfg.offset;
  const cyc = Math.floor(cycF);
  let u = cycF - cyc;
  if (u < 0) u += 1;
  const graze = windowEnv(u, cfg.graze[0], cfg.graze[1], cfg.graze[2], cfg.graze[3]) * cfg.grazeAmt;
  const look = windowEnv(u, cfg.look[0], cfg.look[1], cfg.look[2], cfg.look[3]) * cfg.lookAmt;
  const earA = windowEnv(u, cfg.earA[0], cfg.earA[1], cfg.earA[2], cfg.earA[3]) * ((cyc & 1) ? 1 : -1);
  const earB = windowEnv(u, cfg.earB[0], cfg.earB[1], cfg.earB[2], cfg.earB[3]) * ((cyc & 1) ? -1 : 1);
  const tail = windowEnv(u, cfg.tail[0], cfg.tail[1], cfg.tail[2], cfg.tail[3]);
  const breath = Math.sin((t * TAU) / cfg.breathPer + cfg.breathPhase);
  const nibble = Math.sin(t * 7.1 + cfg.breathPhase) * 0.026 * graze;
  const sway = Math.sin(t * 0.43 + cfg.breathPhase * 1.7);
  const blinkPhase = (((t / cfg.blinkPer + cfg.blinkOff) % 1) + 1) % 1;
  const blink = blinkPhase > 0.955 ? Math.sin(((blinkPhase - 0.955) / 0.045) * Math.PI) : 0;
  return { graze, look, earFlick: earA + earB * 0.7, tail, breath, nibble, sway, blink, cyc };
}

// Fur strokes are generated once with a seeded RNG and reused every redraw.
function buildFurMarks(rng, spec) {
  const pal = spec.palette;
  const marks = [];
  const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const count = spec.fluff ? 70 : 34;

  const add = (x, y, dx, dy, bend, w, color, alpha) => {
    marks.push({ x, y, dx, dy, bend, w, color: rgba(color, alpha) });
  };

  // dorsal band — pale frost / warm rim fuzz
  for (let i = 0; i < Math.round(count * 0.36); i++) {
    const x = lerp(-92, 118, rng());
    const y = -197 + rng() * 30 + (x > 96 ? (x - 96) * 0.34 : 0);
    const dx = 9 + rng() * 17;
    add(x, y, dx, -dx * 0.1 + (rng() - 0.5) * 5, (rng() - 0.5) * 4, 0.9 + rng() * 0.9, pick(pal.markLight), 0.07 + rng() * 0.13);
  }
  // flank — longer directional fur
  for (let i = 0; i < Math.round(count * 0.36); i++) {
    const x = lerp(-72, 122, rng());
    const y = -168 + rng() * 38;
    const dx = 12 + rng() * 20;
    const light = rng() < 0.44;
    add(x, y, dx, dx * 0.16 + (rng() - 0.5) * 5, (rng() - 0.5) * 5, 0.9 + rng() * 0.95, light ? pick(pal.markLight) : pick(pal.markDark), light ? 0.05 + rng() * 0.08 : 0.08 + rng() * 0.1);
  }
  // shoulder / chest ruff
  for (let i = 0; i < Math.round(count * 0.16); i++) {
    const x = lerp(-110, -58, rng());
    const y = -186 + rng() * 50;
    const dx = 7 + rng() * 12;
    add(x, y, dx, dx * 0.38 + (rng() - 0.5) * 5, (rng() - 0.5) * 3.5, 0.9 + rng() * 0.8, pick(pal.markLight), 0.06 + rng() * 0.1);
  }
  // rump — short curved strokes following the haunch
  for (let i = 0; i < Math.round(count * 0.12); i++) {
    const x = 96 + rng() * 40;
    const y = -192 + rng() * 46;
    add(x, y, 2 + rng() * 5, 9 + rng() * 12, 2 + rng() * 2.5, 0.9 + rng() * 0.8, pick(pal.markLight), 0.06 + rng() * 0.1);
  }
  return marks;
}

function buildDapples(rng, spec) {
  const out = [];
  if (spec.dapple) {
    const base = [
      [-52, -180], [-30, -184], [-6, -177], [18, -181], [42, -172], [66, -178], [88, -169],
      [-16, -162], [10, -160], [36, -154], [60, -156], [82, -150], [-36, -168], [30, -166],
    ];
    for (const b of base) {
      out.push({ x: b[0] + (rng() - 0.5) * 5, y: b[1] + (rng() - 0.5) * 4, rx: 3.4 + rng() * 2.4, ry: 2.2 + rng() * 1.2, a: 0.2 + rng() * 0.16, rot: (rng() - 0.5) * 0.5 });
    }
  }
  if (spec.rumpDapple) {
    const base = [[120, -178], [131, -166], [113, -160], [126, -152], [106, -182], [134, -181]];
    for (let i = 0; i < base.length && i < spec.rumpDapple + 2; i++) {
      out.push({ x: base[i][0], y: base[i][1], rx: 3 + rng() * 1.8, ry: 2.1 + rng() * 0.8, a: 0.1 + rng() * 0.08, rot: (rng() - 0.5) * 0.4 });
    }
  }
  return out;
}

function traceTorso(ctx) {
  ctx.beginPath();
  ctx.moveTo(-94, -191);
  ctx.bezierCurveTo(-72, -205, -40, -198, -6, -188);
  ctx.bezierCurveTo(30, -180, 68, -183, 96, -193);
  ctx.bezierCurveTo(118, -201, 137, -187, 139, -164);
  ctx.bezierCurveTo(141, -148, 133, -132, 120, -123);
  ctx.bezierCurveTo(104, -115, 90, -118, 80, -129);
  ctx.bezierCurveTo(56, -122, 20, -118, -16, -120);
  ctx.bezierCurveTo(-52, -122, -88, -131, -106, -147);
  ctx.bezierCurveTo(-118, -160, -114, -180, -101, -188);
  ctx.closePath();
}

function traceTail(ctx) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(11, -4, 17, 8, 16, 22);
  ctx.bezierCurveTo(15, 34, 8, 43, 0, 45);
  ctx.bezierCurveTo(-7, 38, -8, 14, 0, 0);
  ctx.closePath();
}

function paintHoof(ctx, leg, near, bold) {
  const hx = leg.hoofX;
  const hw = leg.hoofW * 0.5;
  const by = -10;
  const g = ctx.createLinearGradient(0, by, 0, 0);
  if (near) {
    g.addColorStop(0, "#213448");
    g.addColorStop(0.55, "#152538");
    g.addColorStop(1, "#0a1523");
  } else {
    g.addColorStop(0, "#16283b");
    g.addColorStop(1, "#0a1624");
  }
  ctx.beginPath();
  ctx.moveTo(hx - hw * 0.8, by);
  ctx.lineTo(hx + hw * 0.8, by);
  ctx.lineTo(hx + hw * 1.02, -3.4);
  ctx.quadraticCurveTo(hx + hw * 1.04, 0, hx + hw * 0.5, 0);
  ctx.lineTo(hx - hw * 0.98, 0);
  ctx.quadraticCurveTo(hx - hw * 1.14, -1.4, hx - hw * 0.96, by * 0.42);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  // coronet band + cold highlight on the toe
  ctx.beginPath();
  ctx.moveTo(hx - hw * 0.8, by + 0.8);
  ctx.quadraticCurveTo(hx, by - 2.2, hx + hw * 0.8, by + 0.8);
  ctx.strokeStyle = near ? "rgba(177,205,219,0.42)" : "rgba(120,150,172,0.28)";
  ctx.lineWidth = 1.1 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(hx - hw * 0.86, -4.2);
  ctx.quadraticCurveTo(hx - hw * 0.72, -3.2, hx - hw * 0.56, -4.8);
  ctx.strokeStyle = "rgba(126,166,188,0.26)";
  ctx.lineWidth = 0.9 * bold;
  ctx.stroke();
}

function paintLeg(ctx, leg, spec, near, bold, detailK) {
  const pal = spec.palette;
  const cols = near ? pal.legNear : pal.legFar;
  const topY = leg.topY;
  const g = ctx.createLinearGradient(0, topY, 0, -2);
  if (near) {
    g.addColorStop(0, cols[0]);
    g.addColorStop(0.3, cols[0]);
    g.addColorStop(0.52, cols[1]);
    g.addColorStop(0.78, cols[2]);
    g.addColorStop(1, cols[3]);
  } else {
    g.addColorStop(0, cols[0]);
    g.addColorStop(0.5, cols[1]);
    g.addColorStop(1, cols[2]);
  }
  traceRibbon(ctx, leg.rib);
  ctx.fillStyle = g;
  ctx.fill();

  if (near) {
    // cold leading edge, soft as frost-lit fur
    ctx.save();
    ctx.globalAlpha = 0.5;
    strokePolyline(ctx, leg.rib.left.slice(2, Math.max(4, leg.rib.left.length - 2)), "rgba(164,199,216,0.34)", 1.25 * bold);
    ctx.globalAlpha = 0.35;
    strokePolyline(ctx, leg.rib.right.slice(1, leg.rib.right.length - 3), "rgba(12,27,44,0.6)", 1.1 * bold);
    ctx.restore();
  }

  // soft light on the upper leg / front of the haunch
  const mid = leg.rib.center[Math.floor(leg.rib.center.length * 0.3)];
  softEllipse(ctx, mid[0] - (near ? 2 : 0), mid[1], 9, 20, [
    0, near ? "rgba(170,205,224,0.15)" : "rgba(130,165,190,0.1)",
    1, "rgba(196,222,235,0)",
  ]);
  // knee / hock hint
  if (near && detailK > 0.55) {
    const kj = leg.rib.center[Math.floor(leg.rib.center.length * 0.52)];
    softEllipse(ctx, kj[0] + 1, kj[1], 7, 6, [0, "rgba(180,206,220,0.18)", 1, "rgba(180,206,220,0)"]);
  }
  paintHoof(ctx, leg, near, bold);
}

function paintTail(ctx, spec, tailLift, sway, bold) {
  const pal = spec.palette;
  ctx.save();
  ctx.translate(132, -190);
  ctx.rotate(-tailLift * 0.34 + sway * 0.018);
  const g = ctx.createLinearGradient(-6, -4, 8, 46);
  g.addColorStop(0, "#d4d5c8");
  g.addColorStop(0.28, "#a9bfc8");
  g.addColorStop(0.62, "#7294ac");
  g.addColorStop(1, pal.coatDeep);
  traceTail(ctx);
  ctx.fillStyle = g;
  ctx.fill();
  // pale rump fringe
  ctx.beginPath();
  ctx.moveTo(-4, 4);
  ctx.bezierCurveTo(4, 12, 5, 30, 0, 42);
  ctx.strokeStyle = rgba(pal.rimWarm, 0.42);
  ctx.lineWidth = 1.5 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(11, 4);
  ctx.bezierCurveTo(17, 14, 15, 28, 8, 38);
  ctx.strokeStyle = "rgba(14,30,48,0.35)";
  ctx.lineWidth = 1.3 * bold;
  ctx.stroke();
  ctx.restore();
}

function paintTorso(ctx, spec, p, def, detailK, bold, marks, dapples) {
  const pal = spec.palette;
  traceTorso(ctx);
  const g = ctx.createLinearGradient(0, -206, 0, -114);
  g.addColorStop(0, pal.coatTop);
  g.addColorStop(0.09, pal.coatHi);
  g.addColorStop(0.22, pal.coatUpper);
  g.addColorStop(0.46, pal.coatMid);
  g.addColorStop(0.7, pal.coatLow);
  g.addColorStop(0.9, pal.coatDeep);
  g.addColorStop(1, "#1a2f45");
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  traceTorso(ctx);
  ctx.clip();

  // volume: light pooling along the back and haunch, shadow under the belly
  softEllipse(ctx, 10, -186, 112, 32, [0, rgba(pal.rimWarm, 0.23), 0.55, rgba(pal.rimMid, 0.09), 1, rgba(pal.rimMid, 0)]);
  softEllipse(ctx, -62, -166, 46, 40, [0, "rgba(184,212,226,0.18)", 0.7, "rgba(184,212,226,0.04)", 1, "rgba(184,212,226,0)"]);
  softEllipse(ctx, 102, -168, 46, 48, [0, "rgba(192,214,224,0.16)", 1, "rgba(192,214,224,0)"]);
  softEllipse(ctx, 24, -124, 96, 17, [0, "rgba(180,175,158,0.1)", 1, "rgba(180,175,158,0)"]);
  const sh = ctx.createLinearGradient(0, -144, 0, -112);
  sh.addColorStop(0, "rgba(8,20,36,0)");
  sh.addColorStop(0.65, "rgba(8,20,36,0.28)");
  sh.addColorStop(1, "rgba(8,20,36,0.5)");
  ctx.fillStyle = sh;
  ctx.fillRect(-130, -146, 280, 42);
  softEllipse(ctx, -108, -150, 30, 46, [0, "rgba(11,24,40,0.36)", 1, "rgba(11,24,40,0)"]);
  softEllipse(ctx, 140, -146, 26, 42, [0, "rgba(10,22,38,0.32)", 1, "rgba(10,22,38,0)"]);

  // winter dapples (fawn / faint doe rump flecks)
  for (let i = 0; i < dapples.length; i++) {
    const s = dapples[i];
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.rot);
    const dg = ctx.createRadialGradient(0, 0, 0, 0, 0, s.rx);
    dg.addColorStop(0, `rgba(233,241,232,${s.a.toFixed(3)})`);
    dg.addColorStop(0.6, `rgba(226,237,229,${(s.a * 0.55).toFixed(3)})`);
    dg.addColorStop(1, "rgba(226,237,229,0)");
    ctx.scale(1, s.ry / s.rx);
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(0, 0, s.rx, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // directional fur strokes
  const n = Math.max(8, Math.round(marks.length * detailK));
  for (let i = 0; i < n; i++) {
    const m = marks[i];
    ctx.beginPath();
    ctx.moveTo(m.x, m.y);
    ctx.quadraticCurveTo(m.x + m.dx * 0.5, m.y + m.dy * 0.5 - m.bend, m.x + m.dx, m.y + m.dy);
    ctx.strokeStyle = m.color;
    ctx.lineWidth = m.w * bold;
    ctx.stroke();
  }

  // snow flecks caught on the back
  if (detailK > 0.6) {
    ctx.fillStyle = "rgba(230,242,243,0.42)";
    for (const sp of [[-54, -194, 1.5], [-8, -187, 1.1], [36, -182, 1.4], [74, -186, 1.1], [112, -194, 1.3], [22, -180, 0.9]]) {
      ctx.beginPath();
      ctx.ellipse(sp[0], sp[1], sp[2] * 1.5, sp[2], 0, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();

  // moon-gold dorsal rim + cool chest rim (drawn unclipped so the edge glows a little)
  const back = () => {
    ctx.beginPath();
    ctx.moveTo(-100, -190);
    ctx.bezierCurveTo(-78, -204, -42, -199, -6, -189);
    ctx.bezierCurveTo(30, -181, 68, -184, 96, -194);
    ctx.bezierCurveTo(117, -201, 135, -188, 138, -169);
  };
  const rg = ctx.createLinearGradient(-112, 0, 142, 0);
  rg.addColorStop(0, rgba(pal.rimWarm, 0.58));
  rg.addColorStop(0.3, rgba(pal.rimMid, 0.45));
  rg.addColorStop(0.62, rgba(pal.rimMid, 0.34));
  rg.addColorStop(0.84, rgba(pal.rimWarm, 0.5));
  rg.addColorStop(1, rgba(pal.rimWarm, 0.66));
  ctx.save();
  ctx.lineCap = "round";
  ctx.shadowColor = rgba(pal.rimWarm, 0.45);
  ctx.shadowBlur = 6;
  back();
  ctx.strokeStyle = rgba(pal.rimWarm, 0.18);
  ctx.lineWidth = 4.2 * bold;
  ctx.stroke();
  ctx.shadowBlur = 0;
  back();
  ctx.strokeStyle = rg;
  ctx.lineWidth = 1.65 * bold;
  ctx.stroke();
  // inner chalky second rim
  ctx.beginPath();
  ctx.moveTo(-82, -191);
  ctx.bezierCurveTo(-58, -197, -30, -192, -4, -184);
  ctx.bezierCurveTo(32, -176, 70, -179, 98, -189);
  ctx.strokeStyle = "rgba(222,238,241,0.22)";
  ctx.lineWidth = 1.05 * bold;
  ctx.stroke();

  // chest / brisket rim (cooler)
  ctx.beginPath();
  ctx.moveTo(-100, -189);
  ctx.bezierCurveTo(-114, -178, -119, -159, -107, -147);
  ctx.bezierCurveTo(-102, -141, -96, -137, -88, -134);
  const cg = ctx.createLinearGradient(-118, -190, -88, -134);
  cg.addColorStop(0, rgba(pal.rimWarm, 0.4));
  cg.addColorStop(0.45, rgba(pal.rimCool, 0.46));
  cg.addColorStop(1, rgba(pal.rimCool, 0.16));
  ctx.strokeStyle = cg;
  ctx.lineWidth = 1.7 * bold;
  ctx.stroke();
  // soft backlight halo behind the shoulder silhouette
  ctx.beginPath();
  ctx.moveTo(-100, -190);
  ctx.bezierCurveTo(-114, -178, -119, -159, -107, -147);
  ctx.shadowColor = rgba(pal.rimCool, 0.4);
  ctx.shadowBlur = 6;
  ctx.strokeStyle = rgba(pal.rimCool, 0.16);
  ctx.lineWidth = 3 * bold;
  ctx.stroke();
  ctx.restore();
}

function paintNeck(ctx, spec, detailK, bold, maneStrokes) {
  const pal = spec.palette;
  const rib = RIB_CACHE.neck;
  traceRibbon(ctx, rib);
  const g = ctx.createLinearGradient(-74, -242, -116, -214);
  g.addColorStop(0, pal.coatTop);
  g.addColorStop(0.16, pal.coatUpper);
  g.addColorStop(0.42, pal.coatMid);
  g.addColorStop(0.72, pal.coatLow);
  g.addColorStop(1, pal.coatDeep);
  ctx.fillStyle = g;
  ctx.fill();

  // soft throat shadow and lit crest modelled inside the ribbon
  ctx.save();
  traceRibbon(ctx, rib);
  ctx.clip();
  softEllipse(ctx, -100, -226, 28, 56, [0, "rgba(237,226,205,0.22)", 0.5, "rgba(224,224,212,0.08)", 1, "rgba(224,224,212,0)"]);
  softEllipse(ctx, -80, -212, 26, 40, [0, "rgba(9,22,38,0.42)", 0.7, "rgba(9,22,38,0.15)", 1, "rgba(9,22,38,0)"]);
  // a few neck fur locks
  const locks = Math.max(4, Math.round(11 * detailK * (spec.fluff ? 1 : 0.6)));
  for (let i = 0; i < locks; i++) {
    const idx = 3 + Math.floor((i / locks) * (rib.center.length - 7));
    const c = rib.center[idx];
    const l = rib.left[Math.min(rib.left.length - 1, idx + 1)];
    ctx.beginPath();
    ctx.moveTo(lerp(c[0], l[0], 0.82), lerp(c[1], l[1], 0.82));
    ctx.quadraticCurveTo(lerp(c[0], l[0], 0.45) - 3, lerp(c[1], l[1], 0.45) - 2, lerp(c[0], l[0], 0.15), lerp(c[1], l[1], 0.15) + 2);
    ctx.strokeStyle = i % 3 === 0 ? "rgba(237,223,200,0.24)" : "rgba(14,30,48,0.25)";
    ctx.lineWidth = (1.3 + (i % 2) * 0.5) * bold;
    ctx.stroke();
  }
  // shaggy stag mane along the crest
  if (spec.mane > 0.4) {
    for (let i = 0; i < maneStrokes.length; i++) {
      const m = maneStrokes[i];
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.quadraticCurveTo(m.x + m.mx, m.y + m.my, m.x + m.ex, m.y + m.ey);
      ctx.strokeStyle = m.color;
      ctx.lineWidth = m.w * bold;
      ctx.stroke();
    }
  }
  ctx.restore();

  // crest rim light
  const cg = ctx.createLinearGradient(-40, -200, -120, -283);
  cg.addColorStop(0, rgba(pal.rimCool, 0.4));
  cg.addColorStop(0.45, rgba(pal.rimMid, 0.42));
  cg.addColorStop(1, rgba(pal.rimWarm, 0.58));
  strokePolyline(ctx, rib.left, cg, 2.0 * bold);
  // faint widest bloom
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.shadowColor = rgba(pal.rimWarm, 0.5);
  ctx.shadowBlur = 7;
  strokePolyline(ctx, rib.left, rgba(pal.rimWarm, 0.5), 3.4 * bold);
  ctx.restore();
  // throat bounce
  strokePolyline(ctx, rib.right.slice(2, rib.right.length - 2), "rgba(157,196,216,0.26)", 1.4 * bold);
}

function buildManeStrokes(rib) {
  const out = [];
  const L = rib.left;
  const C = rib.center;
  const picks = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
  for (const idx of picks) {
    const i = Math.min(L.length - 2, Math.max(1, idx));
    const p = L[i];
    const q = C[i];
    let nx = p[0] - q[0];
    let ny = p[1] - q[1];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const k = 5 + (i % 3) * 1.8;
    out.push({ x: p[0] - nx * 2, y: p[1] - ny * 2, mx: nx * k * 0.6 + 2.4, my: ny * k * 0.6 - 1.2, ex: nx * k + 4.2, ey: ny * k - 3, w: 1.25 + (i % 2) * 0.35, color: i % 2 ? "rgba(238,222,196,0.34)" : "rgba(190,215,227,0.26)" });
  }
  return out;
}

function traceHead(ctx) {
  ctx.beginPath();
  ctx.moveTo(28, -13);
  ctx.bezierCurveTo(24, -26, 10, -29, -2, -25);
  ctx.bezierCurveTo(-16, -21, -30, -17, -42, -8);
  ctx.bezierCurveTo(-50, -3, -54, 2, -53, 7);
  ctx.bezierCurveTo(-52, 12, -46, 15, -40, 15);
  ctx.bezierCurveTo(-34, 16, -28, 17, -22, 17);
  ctx.bezierCurveTo(-12, 23, -2, 22, 8, 19);
  ctx.bezierCurveTo(18, 16, 26, 10, 30, 3);
  ctx.bezierCurveTo(33, -2, 32, -8, 28, -13);
  ctx.closePath();
}

function traceEar(ctx) {
  ctx.beginPath();
  ctx.moveTo(0, 3);
  ctx.bezierCurveTo(-8, -6, -11, -22, -5, -38);
  ctx.bezierCurveTo(-2, -43, 1, -44, 3, -42);
  ctx.bezierCurveTo(10, -30, 12, -14, 8, 2);
  ctx.closePath();
}

function traceEarInner(ctx) {
  ctx.beginPath();
  ctx.moveTo(0.5, -2);
  ctx.bezierCurveTo(-4, -8, -6, -20, -2, -32);
  ctx.bezierCurveTo(0, -36, 2, -36, 3, -34);
  ctx.bezierCurveTo(7, -25, 8, -12, 5, -1);
  ctx.closePath();
}

function paintEar(ctx, bx, by, rot, scale, spec, near, bold) {
  const pal = spec.palette;
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  traceEar(ctx);
  const g = ctx.createLinearGradient(-8, -40, 10, 4);
  if (near) {
    g.addColorStop(0, pal.coatHi);
    g.addColorStop(0.3, pal.coatUpper);
    g.addColorStop(0.7, pal.coatMid);
    g.addColorStop(1, pal.coatLow);
  } else {
    g.addColorStop(0, "#587a93");
    g.addColorStop(0.5, "#3c5c77");
    g.addColorStop(1, "#28445f");
  }
  ctx.fillStyle = g;
  ctx.fill();

  // warm, dim inner ear (rose-taupe, never saturated)
  traceEarInner(ctx);
  const ig = ctx.createLinearGradient(2, -34, -2, 0);
  if (near) {
    ig.addColorStop(0, "rgba(190,156,133,0.82)");
    ig.addColorStop(0.45, "rgba(124,94,99,0.78)");
    ig.addColorStop(1, "rgba(48,46,63,0.82)");
  } else {
    ig.addColorStop(0, "rgba(96,86,96,0.55)");
    ig.addColorStop(1, "rgba(42,48,66,0.6)");
  }
  ctx.fillStyle = ig;
  ctx.fill();

  // inner fuzz
  if (near && bold < 1.6) {
    ctx.save();
    traceEarInner(ctx);
    ctx.clip();
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(1 + i * 1.2, -3 - i * 6);
      ctx.quadraticCurveTo(4 + i * 0.4, -8 - i * 6, 5.5, -11 - i * 6);
      ctx.strokeStyle = "rgba(235,213,188,0.3)";
      ctx.lineWidth = 0.85 * bold;
      ctx.stroke();
    }
    ctx.restore();
  }

  // rim light on the outer (upper/forward) edge
  ctx.beginPath();
  ctx.moveTo(-6, -30);
  ctx.bezierCurveTo(-8, -35, -4, -40, 1, -43);
  ctx.strokeStyle = rgba(pal.rimWarm, near ? 0.68 : 0.35);
  ctx.lineWidth = 1.55 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-8, -14);
  ctx.bezierCurveTo(-11, -23, -10, -30, -7, -36);
  ctx.strokeStyle = "rgba(163,198,216,0.4)";
  ctx.lineWidth = 1.05 * bold;
  ctx.stroke();
  // dark back edge
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.bezierCurveTo(11, -13, 9, -28, 3, -41);
  ctx.strokeStyle = "rgba(12,27,44,0.42)";
  ctx.lineWidth = 1.1 * bold;
  ctx.stroke();
  ctx.restore();
}

function paintAntlerLayer(ctx, spec, pedicle, scale, rot, far, bold) {
  const pal = spec.palette;
  ctx.save();
  ctx.translate(pedicle[0], pedicle[1]);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  const g = ctx.createLinearGradient(-10, 0, 30, -152);
  if (far) {
    g.addColorStop(0, "#34495f");
    g.addColorStop(0.42, "#536b80");
    g.addColorStop(0.8, "#7f9098");
    g.addColorStop(1, "#a3aca4");
  } else {
    g.addColorStop(0, "#576b7e");
    g.addColorStop(0.28, "#82939a");
    g.addColorStop(0.62, "#a7a99d");
    g.addColorStop(0.88, "#c5b99f");
    g.addColorStop(1, "#d7c5a5");
  }
  for (let i = 0; i < RIB_CACHE.antler.length; i++) {
    const rib = RIB_CACHE.antler[i];
    traceRibbon(ctx, rib);
    ctx.fillStyle = g;
    ctx.fill();
    if (!far) {
      // warm upper-left rim along the beam
      strokePolyline(ctx, rib.left, rgba(pal.rimWarm, 0.36), 1.15 * bold);
      // cold shadow underside
      const rEnd = rib.right[Math.floor(rib.right.length * 0.55)];
      strokePolyline(ctx, [rib.right[0], rEnd], "rgba(33,58,80,0.25)", 1.0 * bold);
    }
  }
  if (!far) {
    // tiny snow caught in the forks
    ctx.fillStyle = "rgba(228,240,242,0.62)";
    for (const sp of [[26, -66, 2.1], [31, -92, 1.7], [-11, -55, 1.5], [48, -105, 1.4]]) {
      ctx.beginPath();
      ctx.ellipse(sp[0], sp[1], sp[2] * 1.6, sp[2], -0.3, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function paintHead(ctx, spec, p, detailK, bold) {
  const pal = spec.palette;
  const pal2 = pal;

  // far ear + far antler first (behind the head)
  paintEar(ctx, 14, -22, spec.pose.earFar - p.earFlick * 0.28, spec.earScale * 0.86, spec, false, bold);
  if (spec.antlerScale > 0) {
    paintAntlerLayer(ctx, spec, [15, -21], spec.antlerScale * 0.86, 0.09, true, bold);
  }

  // head silhouette
  traceHead(ctx);
  const hg = ctx.createLinearGradient(8, -30, -8, 22);
  hg.addColorStop(0, pal2.coatTop);
  hg.addColorStop(0.2, pal2.coatUpper);
  hg.addColorStop(0.52, pal2.coatMid);
  hg.addColorStop(0.8, pal2.coatLow);
  hg.addColorStop(1, pal2.coatDeep);
  ctx.fillStyle = hg;
  ctx.fill();

  ctx.save();
  traceHead(ctx);
  ctx.clip();
  // cheek highlight, muzzle shade, soft pale throat
  softEllipse(ctx, -4, -2, 27, 18, [0, "rgba(205,228,236,0.3)", 0.6, "rgba(205,228,236,0.08)", 1, "rgba(205,228,236,0)"]);
  softEllipse(ctx, -44, 10, 17, 14, [0, "rgba(11,25,41,0.36)", 1, "rgba(11,25,41,0)"]);
  softEllipse(ctx, 8, 14, 22, 12, [0, "rgba(215,231,234,0.36)", 1, "rgba(215,231,234,0)"]);
  softEllipse(ctx, -30, -14, 20, 5, [0, "rgba(237,223,202,0.25)", 1, "rgba(237,223,202,0)"]);
  // a few fur ticks on the cheek
  if (detailK > 0.5) {
    for (const fk of [[4, -8, 9, 5], [-8, 3, 9, 3], [10, 5, 8, 6], [-22, -8, 7, 2]]) {
      ctx.beginPath();
      ctx.moveTo(fk[0], fk[1]);
      ctx.quadraticCurveTo(fk[0] + fk[2] * 0.5, fk[1] + fk[3] * 0.3 - 1.4, fk[0] + fk[2], fk[1] + fk[3]);
      ctx.strokeStyle = "rgba(227,235,232,0.14)";
      ctx.lineWidth = 1.1 * bold;
      ctx.stroke();
    }
  }
  ctx.restore();

  // near antler then near ear (antlers grow behind the ears)
  if (spec.antlerScale > 0) {
    paintAntlerLayer(ctx, spec, [5, -23], spec.antlerScale, 0, false, bold);
  }
  paintEar(ctx, 8, -23, spec.pose.earBase + p.earFlick * 0.58 - p.look * 0.14 + p.breath * 0.018, spec.earScale, spec, true, bold);

  // ── face details ───────────────────────────────────────────────────────────
  const eyeX = -15.5;
  const eyeY = -7.6;
  softEllipse(ctx, eyeX + 0.5, eyeY + 0.6, 12, 9, [0, "rgba(10,24,40,0.42)", 0.7, "rgba(10,24,40,0.12)", 1, "rgba(10,24,40,0)"]);

  const erx = 5.1 * spec.eyeScale;
  const ery = 4.35 * spec.eyeScale;
  if (p.blink < 0.55) {
    ctx.save();
    ctx.translate(eyeX, eyeY);
    ctx.rotate(0.12);
    ctx.beginPath();
    ctx.ellipse(0, 0, erx, ery, 0, 0, TAU);
    ctx.fillStyle = "#0b1523";
    ctx.fill();
    // dusty warm rim light on the upper lid
    ctx.beginPath();
    ctx.ellipse(0, 0.3, erx + 0.5, ery + 0.1, 0, Math.PI * 1.04, Math.PI * 1.96);
    ctx.strokeStyle = rgba(pal.rimWarm, 0.55);
    ctx.lineWidth = 1.25 * bold;
    ctx.stroke();
    // catch-light
    ctx.beginPath();
    ctx.arc(-erx * 0.28, -ery * 0.32, 1.2 * Math.min(1.25, spec.eyeScale), 0, TAU);
    ctx.fillStyle = "rgba(247,242,224,0.95)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(erx * 0.18, ery * 0.18, 0.7, 0, TAU);
    ctx.fillStyle = "rgba(208,226,236,0.55)";
    ctx.fill();
    ctx.restore();
    // lower lid shade
    ctx.beginPath();
    ctx.moveTo(eyeX - erx, eyeY + ery * 0.75);
    ctx.quadraticCurveTo(eyeX, eyeY + ery * 1.5, eyeX + erx, eyeY + ery * 0.6);
    ctx.strokeStyle = "rgba(12,27,44,0.4)";
    ctx.lineWidth = 0.9 * bold;
    ctx.stroke();
  } else {
    // closed eye — a calm curved lash
    ctx.beginPath();
    ctx.moveTo(eyeX - erx, eyeY - 0.4);
    ctx.quadraticCurveTo(eyeX, eyeY + ery * 0.95, eyeX + erx, eyeY - 0.8);
    ctx.strokeStyle = "rgba(10,22,36,0.88)";
    ctx.lineWidth = 1.7 * bold;
    ctx.stroke();
  }
  // brow light
  ctx.beginPath();
  ctx.moveTo(eyeX - 6, eyeY - 7.2);
  ctx.quadraticCurveTo(eyeX, eyeY - 9.6, eyeX + 7, eyeY - 6.4);
  ctx.strokeStyle = rgba(pal.rimWarm, 0.34);
  ctx.lineWidth = 1.2 * bold;
  ctx.stroke();
  // when turning, the far eye slides into view
  if (p.look > 0.18) {
    const la = clamp01((p.look - 0.18) * 2.6);
    ctx.save();
    ctx.globalAlpha = la * 0.55;
    ctx.beginPath();
    ctx.ellipse(9.5, -8.2, 3.1, 3.6, 0.1, 0, TAU);
    ctx.fillStyle = "#0d1826";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(8.6, -9.4, 0.8, 0, TAU);
    ctx.fillStyle = "rgba(238,240,226,0.8)";
    ctx.fill();
    ctx.restore();
  }

  // nose — slate blue, never red
  softEllipse(ctx, -48, 6.5, 11, 9.5, [0, "rgba(21,36,52,0.96)", 0.7, "rgba(21,36,52,0.85)", 1, "rgba(21,36,52,0)"]);
  softEllipse(ctx, -50.5, 2.8, 4.6, 2.6, [0, "rgba(166,193,208,0.5)", 1, "rgba(166,193,208,0)"]);
  ctx.beginPath();
  ctx.moveTo(-51.2, 6.8);
  ctx.quadraticCurveTo(-48.4, 8.4, -46.4, 6.4);
  ctx.strokeStyle = "rgba(4,12,22,0.8)";
  ctx.lineWidth = 1.35 * bold;
  ctx.stroke();

  // mouth line + chin
  ctx.beginPath();
  ctx.moveTo(-50.5, 12.4);
  ctx.bezierCurveTo(-45, 15, -37, 16.4, -29.5, 15.2);
  ctx.strokeStyle = "rgba(12,26,42,0.55)";
  ctx.lineWidth = 1.25 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-40, 16.6);
  ctx.quadraticCurveTo(-34, 18.6, -27, 17.2);
  ctx.strokeStyle = "rgba(209,229,235,0.26)";
  ctx.lineWidth = 1.0 * bold;
  ctx.stroke();

  if (detailK > 0.6) {
    ctx.fillStyle = "rgba(224,234,232,0.28)";
    for (const d of [[-35, 9.6], [-31, 11.2], [-37, 12.1]]) {
      ctx.beginPath();
      ctx.arc(d[0], d[1], 0.65, 0, TAU);
      ctx.fill();
    }
  }

  // warm forehead / bridge rim light
  const fg = ctx.createLinearGradient(26, -24, -52, -2);
  fg.addColorStop(0, rgba(pal.rimWarm, 0.62));
  fg.addColorStop(0.45, rgba(pal.rimMid, 0.42));
  fg.addColorStop(1, rgba(pal.rimCool, 0.32));
  ctx.save();
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(26, -14);
  ctx.bezierCurveTo(24, -26, 10, -28, -2, -25);
  ctx.bezierCurveTo(-16, -21, -30, -17, -42, -8);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 1.85 * bold;
  ctx.stroke();
  ctx.shadowColor = rgba(pal.rimWarm, 0.45);
  ctx.shadowBlur = 6;
  ctx.strokeStyle = rgba(pal.rimWarm, 0.2);
  ctx.lineWidth = 3.6 * bold;
  ctx.stroke();
  ctx.restore();

  // tiny snow glints on forehead / ear root
  ctx.fillStyle = "rgba(238,247,246,0.72)";
  for (const sp of [[15, -25, 1.5], [-12, -24, 1.0], [2, -29, 1.1]]) {
    ctx.beginPath();
    ctx.ellipse(sp[0], sp[1], sp[2] * 1.5, sp[2], 0.2, 0, TAU);
    ctx.fill();
  }
}

// Paint one complete deer into the (already cleared / transformed) canvas.
function paintDeer(ctx, def, t, detailK) {
  const spec = def.spec;
  const bold = def.bold || 1;
  const p = deerPose(spec.pose, t);
  const b = p.breath;

  ctx.save();
  ctx.translate(def.ax, def.ay);
  if (spec.facing < 0) ctx.scale(-1, 1);
  ctx.scale(spec.sx, spec.sy);

  // ground shadow and cold snow-bounce
  softEllipse(ctx, 8, 2.5, 134, 15, [0, "rgba(3,10,20,0.5)", 0.55, "rgba(3,10,20,0.25)", 1, "rgba(3,10,20,0)"]);
  softEllipse(ctx, 26, 2, 96, 8, [0, "rgba(2,8,16,0.35)", 1, "rgba(2,8,16,0)"]);
  softEllipse(ctx, -58, 1, 62, 6, [0, "rgba(214,168,112,0.2)", 1, "rgba(214,168,112,0)"], "lighter");
  softEllipse(ctx, 12, 1.5, 104, 6, [0, "rgba(146,196,222,0.16)", 1, "rgba(146,196,222,0)"], "lighter");

  // far legs
  paintLeg(ctx, RIB_CACHE.legs.hindFar, spec, false, bold, detailK);
  paintLeg(ctx, RIB_CACHE.legs.foreFar, spec, false, bold, detailK);

  // breathing transforms torso, tail and neck/head together (legs stay planted)
  ctx.save();
  ctx.translate(10, -116);
  ctx.scale(1 + 0.004 * b, 1 + 0.011 * b);
  ctx.translate(-10, 116);

  paintTail(ctx, spec, p.tail, p.sway, bold);

  // neck + head rotate around the shoulder pivot; the torso is painted afterwards so
  // its chest / withers silhouette naturally covers the base of the neck.
  const neckRot = -2.16 * p.graze + p.sway * 0.014 + p.look * 0.035;
  const headRot = -0.1 - 0.055 * p.look + 0.8 * p.graze + p.nibble + p.sway * 0.016;
  const yaw = 1 - 0.2 * p.look;
  ctx.save();
  ctx.translate(DEER_BASE.B[0], DEER_BASE.B[1]);
  ctx.rotate(neckRot);
  ctx.translate(-DEER_BASE.B[0], -DEER_BASE.B[1]);
  paintNeck(ctx, spec, detailK, bold, def.maneStrokes);
  ctx.translate(DEER_BASE.H[0], DEER_BASE.H[1] - b * 0.8);
  ctx.rotate(headRot);
  ctx.scale(spec.headScale * yaw, spec.headScale);
  paintHead(ctx, spec, p, detailK, bold);
  ctx.restore();

  paintTorso(ctx, spec, p, def, detailK, bold, def.marks, def.dapples);

  ctx.restore();

  // near legs sit in front of the torso; soft haunch / shoulder washes blend their tops
  paintLeg(ctx, RIB_CACHE.legs.hindNear, spec, true, bold, detailK);
  paintLeg(ctx, RIB_CACHE.legs.foreNear, spec, true, bold, detailK);
  softEllipse(ctx, 101, -141, 31, 49, [
    0, rgba(spec.palette.coatLow, 0.5),
    0.5, rgba(spec.palette.coatLow, 0.28),
    0.85, rgba(spec.palette.coatDeep, 0.12),
    1, rgba(spec.palette.coatDeep, 0),
  ]);
  softEllipse(ctx, 96, -176, 22, 24, [0, rgba(spec.palette.rimMid, 0.2), 1, rgba(spec.palette.rimMid, 0)]);
  softEllipse(ctx, -76, -150, 21, 46, [
    0, rgba(spec.palette.coatMid, 0.42),
    0.55, rgba(spec.palette.coatMid, 0.22),
    0.88, rgba(spec.palette.coatLow, 0.08),
    1, rgba(spec.palette.coatLow, 0),
  ]);
  softEllipse(ctx, -66, -172, 20, 26, [0, rgba(spec.palette.rimCool, 0.18), 1, rgba(spec.palette.rimCool, 0)]);

  // a soft snow collar lip at the hooves
  for (const lx of [73, 94, -51, -74]) {
    softEllipse(ctx, lx, 0.8, 11, 3.1, [0, "rgba(195,219,232,0.34)", 0.7, "rgba(170,203,222,0.14)", 1, "rgba(180,211,228,0)"]);
  }

  ctx.restore();
}

function createDeerArtist(def) {
  const spec = DEER_SPECS[def.spec];
  const rng = createFaunaRng(def.seed + ":" + def.id);
  const marks = buildFurMarks(rng, spec);
  const dapples = buildDapples(rng, spec);
  const maneStrokes = spec.mane > 0.4 ? buildManeStrokes(RIB_CACHE.neck) : [];
  return {
    paint(ctx, t, detailK) {
      paintDeer(ctx, { ...def, spec, marks, dapples, maneStrokes }, t, detailK);
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Cabins — snow-roofed timber huts with breathing candle-lit windows and smoke
// ─────────────────────────────────────────────────────────────────────────────

function paintPine(ctx, x, baseY, h, halfW, snowAmt, tiers) {
  const n = tiers || 4;
  ctx.save();
  // trunk
  ctx.fillStyle = "rgba(11,24,40,0.9)";
  ctx.fillRect(x - Math.max(1.6, h * 0.016), baseY - h * 0.2, Math.max(3.2, h * 0.032), h * 0.2);
  const g = ctx.createLinearGradient(x - halfW, 0, x + halfW, 0);
  g.addColorStop(0, "#2a4862");
  g.addColorStop(0.45, "#1b334c");
  g.addColorStop(1, "#11253b");
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1);
    const yb = baseY - h * (0.1 + 0.55 * k);
    const th = h * 0.3;
    const w = halfW * (1 - 0.68 * k);
    ctx.beginPath();
    ctx.moveTo(x, yb - th);
    ctx.lineTo(x + w, yb);
    ctx.lineTo(x + w * 0.48, yb - th * 0.14);
    ctx.lineTo(x + w * 0.16, yb + th * 0.03);
    ctx.lineTo(x - w * 0.12, yb - th * 0.08);
    ctx.lineTo(x - w * 0.46, yb + th * 0.02);
    ctx.lineTo(x - w, yb);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    // cold moon snow on the left shoulders
    ctx.beginPath();
    ctx.moveTo(x, yb - th);
    ctx.quadraticCurveTo(x - w * 0.36, yb - th * 0.62, x - w * 0.84, yb - th * 0.06);
    ctx.strokeStyle = `rgba(168,201,222,${(0.22 + snowAmt * 0.6).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.2, h * 0.018);
    ctx.stroke();
  }
  ctx.restore();
}

function paintSmoke(ctx, x, y, t, opts) {
  const puffs = opts.puffs || 5;
  const rise = opts.rise || 80;
  const drift = opts.drift || 26;
  const scale = opts.scale || 1;
  const alpha = opts.alpha == null ? 0.28 : opts.alpha;
  const seed = opts.seed || 0.17;
  for (let i = 0; i < puffs; i++) {
    const ph = (((t * 0.075 + i / puffs + seed) % 1) + 1) % 1;
    const sway = Math.sin(ph * 5.4 + i * 1.9 + seed * 9 + t * 0.11) * (2.5 + ph * 12 * scale);
    const px = x + sway + ph * ph * drift;
    const py = y - ph * rise;
    const r = (3.2 + ph * 12) * scale;
    const a = Math.pow(1 - ph, 1.5) * smoothstep(0, 0.14, ph) * alpha;
    if (a < 0.004) continue;
    softEllipse(ctx, px, py, r * 1.45, r, [
      0, `rgba(186,209,222,${a.toFixed(3)})`,
      0.5, `rgba(154,186,207,${(a * 0.55).toFixed(3)})`,
      1, "rgba(150,180,200,0)",
    ]);
    if (i === 0) {
      softEllipse(ctx, px + r * 0.2, py + r * 0.2, r * 0.9, r * 0.7, [
        0, `rgba(214,180,148,${(a * 0.4).toFixed(3)})`,
        1, "rgba(214,180,148,0)",
      ]);
    }
  }
}

function paintWindow(ctx, x, y, w, h, splitX, splitY, glowK, bold) {
  // frame
  ctx.fillStyle = "#172c43";
  roundRectPath(ctx, x - 1.6, y - 1.6, w + 3.2, h + 3.2, 2.2);
  ctx.fill();
  ctx.strokeStyle = "rgba(228,196,146,0.24)";
  ctx.lineWidth = 1.2 * bold;
  ctx.stroke();

  const inset = Math.max(1.9, Math.min(w, h) * 0.085);
  const gx = x + inset;
  const gy = y + inset;
  const gw = w - inset * 2;
  const gh = h - inset * 2;
  const gg = ctx.createLinearGradient(gx, gy, gx + gw * 0.5, gy + gh);
  gg.addColorStop(0, "#ffe1ab");
  gg.addColorStop(0.42, "#f5ba72");
  gg.addColorStop(1, "#ce884d");
  ctx.fillStyle = gg;
  ctx.fillRect(gx, gy, gw, gh);

  const rg = ctx.createRadialGradient(gx + gw * 0.4, gy + gh * 0.42, 0, gx + gw * 0.4, gy + gh * 0.42, Math.max(gw, gh) * 0.72);
  rg.addColorStop(0, "rgba(255,248,222,0.85)");
  rg.addColorStop(0.55, "rgba(255,231,180,0.22)");
  rg.addColorStop(1, "rgba(255,225,170,0)");
  ctx.fillStyle = rg;
  ctx.fillRect(gx, gy, gw, gh);

  // the warm light breathes slowly
  ctx.fillStyle = `rgba(255,235,193,${(0.06 + 0.17 * glowK).toFixed(3)})`;
  ctx.fillRect(gx, gy, gw, gh);

  // little silhouettes on the sill: an unlit candle + its warm halo
  if (w > 26) {
    ctx.fillStyle = "rgba(104,62,42,0.55)";
    ctx.fillRect(gx + gw * 0.28, gy + gh * 0.64, Math.max(2.2, gw * 0.075), gh * 0.3);
    softEllipse(ctx, gx + gw * 0.315, gy + gh * 0.58, gw * 0.07, gh * 0.1, [0, "rgba(255,248,220,0.95)", 1, "rgba(255,236,180,0)"]);
  }

  // muntins
  ctx.fillStyle = "#1e354d";
  if (splitX) ctx.fillRect(gx + gw / 2 - 1.25 * bold, gy, 2.5 * bold, gh);
  if (splitY) ctx.fillRect(gx, gy + gh / 2 - 1.25 * bold, gw, 2.5 * bold);
  ctx.strokeStyle = "rgba(69,45,36,0.42)";
  ctx.lineWidth = 0.9 * bold;
  ctx.strokeRect(gx, gy, gw, gh);
}

function paintHalo(ctx, x, y, rx, ry, glowK, strength) {
  const s = Math.max(0, glowK * (strength == null ? 1 : strength));
  softEllipse(ctx, x, y, rx, ry, [
    0, `rgba(255,203,130,${(0.34 * s).toFixed(3)})`,
    0.36, `rgba(247,178,103,${(0.14 * s).toFixed(3)})`,
    0.7, `rgba(232,158,92,${(0.045 * s).toFixed(3)})`,
    1, "rgba(232,158,92,0)",
  ]);
}

function paintIcicles(ctx, x, y, len, w, bold) {
  ctx.beginPath();
  ctx.moveTo(x - w, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w * 0.24, y + len * 0.55);
  ctx.lineTo(x + w * 0.05, y + len);
  ctx.lineTo(x - w * 0.34, y + len * 0.5);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, y, 0, y + len);
  g.addColorStop(0, "rgba(208,233,243,0.78)");
  g.addColorStop(0.6, "rgba(168,205,225,0.42)");
  g.addColorStop(1, "rgba(150,192,214,0.05)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - w * 0.72, y + len * 0.12);
  ctx.lineTo(x - w * 0.1, y + len * 0.14);
  ctx.strokeStyle = "rgba(242,250,251,0.5)";
  ctx.lineWidth = 0.85 * bold;
  ctx.stroke();
}

function paintCabinA(ctx, t, detailK, bold) {
  const glow = 0.86 + 0.12 * Math.sin(t * 0.92 + 0.4) + 0.035 * Math.sin(t * 2.6 + 1.3);

  // pines rooted behind the cabin
  paintPine(ctx, -134, -6, 150, 43, 0.32, 5);
  paintPine(ctx, -104, -8, 108, 30, 0.26, 4);
  paintPine(ctx, 152, -8, 140, 38, 0.34, 5);
  paintPine(ctx, 126, -10, 94, 26, 0.24, 4);

  // contact shadow and cold snow bounce
  softEllipse(ctx, 0, 3, 190, 25, [0, "rgba(3,10,21,0.46)", 0.55, "rgba(3,10,21,0.2)", 1, "rgba(3,10,21,0)"]);
  softEllipse(ctx, 4, -2, 176, 18, [0, "rgba(201,224,236,0.2)", 0.6, "rgba(160,195,216,0.08)", 1, "rgba(160,195,216,0)"]);

  // ── side wing ──────────────────────────────────────────────────────────────
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(22, -12);
  ctx.lineTo(22, -86);
  ctx.lineTo(110, -77);
  ctx.lineTo(112, -15);
  ctx.closePath();
  const wg = ctx.createLinearGradient(22, -86, 112, -12);
  wg.addColorStop(0, "#27445f");
  wg.addColorStop(0.55, "#1c344e");
  wg.addColorStop(1, "#12263c");
  ctx.fillStyle = wg;
  ctx.fill();
  ctx.clip();
  for (let y = -80; y < -10; y += 9.5) {
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(114, y + 8);
    ctx.strokeStyle = "rgba(6,15,27,0.52)";
    ctx.lineWidth = 1.55 * bold;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(20, y - 2.4);
    ctx.lineTo(114, y + 5.6);
    ctx.strokeStyle = "rgba(129,166,192,0.17)";
    ctx.lineWidth = 1.05 * bold;
    ctx.stroke();
  }
  softEllipse(ctx, 72, -48, 46, 43, [0, "rgba(255,190,112,0.26)", 0.6, "rgba(255,186,108,0.08)", 1, "rgba(255,186,108,0)"], "lighter");
  ctx.fillStyle = "rgba(5,14,26,0.38)";
  ctx.fillRect(22, -90, 8, 82);
  ctx.restore();

  // wing snow roof
  ctx.beginPath();
  ctx.moveTo(6, -95);
  ctx.lineTo(120, -79);
  ctx.quadraticCurveTo(129, -78, 128, -69);
  ctx.quadraticCurveTo(127, -62, 121, -63);
  ctx.lineTo(6, -79);
  ctx.closePath();
  const wrg = ctx.createLinearGradient(0, -95, 0, -62);
  wrg.addColorStop(0, "#c3d8e3");
  wrg.addColorStop(0.42, "#99bbd0");
  wrg.addColorStop(0.78, "#6388a6");
  wrg.addColorStop(1, "#3e607e");
  ctx.fillStyle = wrg;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(10, -92.5);
  ctx.lineTo(119, -76.8);
  ctx.strokeStyle = "rgba(240,248,249,0.5)";
  ctx.lineWidth = 1.9 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(24, -82);
  ctx.quadraticCurveTo(62, -80, 100, -72);
  ctx.strokeStyle = "rgba(67,102,134,0.45)";
  ctx.lineWidth = 2.2 * bold;
  ctx.stroke();
  paintIcicles(ctx, 110, -65, 10, 2.1, bold);
  paintIcicles(ctx, 90, -68, 7, 1.8, bold);
  paintIcicles(ctx, 64, -72, 5.5, 1.6, bold);

  // ── chimney (the roof snow will tuck in front of its base) ────────────────
  const chg = ctx.createLinearGradient(0, 0, 26, 0);
  chg.addColorStop(0, "#4a667e");
  chg.addColorStop(0.5, "#2a435c");
  chg.addColorStop(1, "#172d45");
  ctx.fillStyle = chg;
  ctx.fillRect(0, -166, 26, 58);
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(1, -156 + i * 11);
    ctx.lineTo(25, -156 + i * 11);
    ctx.strokeStyle = "rgba(8,20,34,0.42)";
    ctx.lineWidth = 1.2 * bold;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(1, -156);
  ctx.lineTo(1, -110);
  ctx.strokeStyle = "rgba(157,190,211,0.28)";
  ctx.lineWidth = 1.4 * bold;
  ctx.stroke();
  // snow cap
  softEllipse(ctx, 13, -168, 23, 9, [0, "rgba(219,236,243,0.95)", 0.62, "rgba(161,198,220,0.85)", 1, "rgba(130,170,198,0)"]);
  ctx.beginPath();
  ctx.moveTo(-3, -166.5);
  ctx.quadraticCurveTo(12, -178, 28, -167);
  ctx.strokeStyle = "rgba(242,251,251,0.72)";
  ctx.lineWidth = 1.8 * bold;
  ctx.stroke();

  // ── main gable wall ────────────────────────────────────────────────────────
  const wallPath = () => {
    ctx.beginPath();
    ctx.moveTo(-112, -10);
    ctx.lineTo(-112, -100);
    ctx.lineTo(-45, -170);
    ctx.lineTo(22, -100);
    ctx.lineTo(22, -10);
    ctx.closePath();
  };
  wallPath();
  const mg = ctx.createLinearGradient(-112, -170, 22, -10);
  mg.addColorStop(0, "#2c4c68");
  mg.addColorStop(0.45, "#213c56");
  mg.addColorStop(1, "#142a41");
  ctx.fillStyle = mg;
  ctx.fill();

  ctx.save();
  wallPath();
  ctx.clip();
  for (let y = -94; y < -12; y += 10.5) {
    ctx.beginPath();
    ctx.moveTo(-118, y);
    ctx.lineTo(30, y);
    ctx.strokeStyle = "rgba(6,15,27,0.55)";
    ctx.lineWidth = 1.6 * bold;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-118, y - 2.6);
    ctx.lineTo(30, y - 2.6);
    ctx.strokeStyle = "rgba(128,165,192,0.16)";
    ctx.lineWidth = 1.05 * bold;
    ctx.stroke();
  }
  // window / door light wash on the timber
  softEllipse(ctx, -65, -58, 58, 55, [0, "rgba(255,191,114,0.30)", 0.5, "rgba(255,185,108,0.1)", 1, "rgba(255,185,108,0)"], "lighter");
  softEllipse(ctx, -5, -46, 40, 52, [0, "rgba(255,186,108,0.2)", 0.6, "rgba(255,180,102,0.05)", 1, "rgba(255,180,102,0)"], "lighter");
  softEllipse(ctx, -45, -127, 26, 26, [0, "rgba(255,190,114,0.22)", 1, "rgba(255,190,114,0)"], "lighter");
  // deep shadow under the gable roof edges
  ctx.beginPath();
  ctx.moveTo(-112, -100);
  ctx.lineTo(-45, -170);
  ctx.lineTo(22, -100);
  ctx.strokeStyle = "rgba(5,14,26,0.55)";
  ctx.lineWidth = 8 * bold;
  ctx.stroke();
  ctx.restore();

  // corner boards
  for (const bx of [-112, 14]) {
    ctx.fillStyle = "rgba(15,33,51,0.85)";
    ctx.fillRect(bx, -101, 8, 92);
    ctx.fillStyle = "rgba(117,153,181,0.26)";
    ctx.fillRect(bx + 1.2, -100, 1.8, 90);
  }

  // ── main roof: two pillowy snow slabs ──────────────────────────────────────
  const leftRoof = () => {
    ctx.beginPath();
    ctx.moveTo(-45, -181);
    ctx.bezierCurveTo(-74, -154, -105, -124, -136, -98);
    ctx.quadraticCurveTo(-143, -92, -138, -84);
    ctx.quadraticCurveTo(-132, -77, -124, -82);
    ctx.bezierCurveTo(-97, -103, -69, -129, -45, -159);
    ctx.closePath();
  };
  leftRoof();
  const lrg = ctx.createLinearGradient(-45, -181, -130, -84);
  lrg.addColorStop(0, "#c8dce5");
  lrg.addColorStop(0.38, "#a5c5d7");
  lrg.addColorStop(0.72, "#7499b4");
  lrg.addColorStop(1, "#4e7190");
  ctx.fillStyle = lrg;
  ctx.fill();
  const rightRoof = () => {
    ctx.beginPath();
    ctx.moveTo(-45, -181);
    ctx.bezierCurveTo(-16, -154, 16, -124, 49, -99);
    ctx.quadraticCurveTo(56, -92, 51, -84);
    ctx.quadraticCurveTo(45, -77, 37, -82);
    ctx.bezierCurveTo(9, -103, -19, -129, -45, -159);
    ctx.closePath();
  };
  rightRoof();
  const rrg = ctx.createLinearGradient(-45, -181, 48, -84);
  rrg.addColorStop(0, "#c2d8e3");
  rrg.addColorStop(0.36, "#9dbed3");
  rrg.addColorStop(0.72, "#6d92af");
  rrg.addColorStop(1, "#476b8a");
  ctx.fillStyle = rrg;
  ctx.fill();

  // snow volume streaks + highlight edges
  ctx.save();
  leftRoof();
  ctx.clip();
  softEllipse(ctx, -78, -148, 44, 16, [0, "rgba(246,252,251,0.35)", 1, "rgba(246,252,251,0)"]);
  softEllipse(ctx, -112, -110, 42, 13, [0, "rgba(25,51,77,0.2)", 1, "rgba(25,51,77,0)"]);
  ctx.restore();
  ctx.save();
  rightRoof();
  ctx.clip();
  softEllipse(ctx, -20, -142, 34, 14, [0, "rgba(246,252,251,0.3)", 1, "rgba(246,252,251,0)"]);
  softEllipse(ctx, 16, -112, 32, 12, [0, "rgba(238,248,250,0.2)", 1, "rgba(238,248,250,0)"]);
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(-45, -181);
  ctx.bezierCurveTo(-74, -154, -105, -124, -136, -98);
  ctx.strokeStyle = "rgba(243,250,250,0.62)";
  ctx.lineWidth = 2.2 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-45, -181);
  ctx.bezierCurveTo(-16, -154, 16, -124, 49, -99);
  ctx.strokeStyle = "rgba(232,245,248,0.56)";
  ctx.lineWidth = 2.1 * bold;
  ctx.stroke();
  // ridge cap
  ctx.beginPath();
  ctx.moveTo(-45, -183);
  ctx.quadraticCurveTo(-45, -187, -41, -184);
  ctx.strokeStyle = "rgba(244,251,251,0.7)";
  ctx.lineWidth = 2.4 * bold;
  ctx.stroke();

  // icicles along the eaves
  paintIcicles(ctx, -130, -84, 12, 2.2, bold);
  paintIcicles(ctx, -112, -100, 8, 1.8, bold);
  paintIcicles(ctx, -96, -113, 6, 1.6, bold);
  paintIcicles(ctx, 20, -88, 11, 2.1, bold);
  paintIcicles(ctx, 34, -88, 8, 1.9, bold);
  paintIcicles(ctx, 43, -89, 5.5, 1.6, bold);

  // ── windows, attic oculus, door ────────────────────────────────────────────
  paintHalo(ctx, -65, -59, 78, 68, glow, 1);
  paintHalo(ctx, -45, -127, 36, 36, glow, 0.85);
  paintWindow(ctx, -87, -80, 44, 40, true, true, glow, bold);
  // snowy sill under the big window
  softEllipse(ctx, -66, -37, 28, 5, [0, "rgba(224,239,243,0.9)", 0.7, "rgba(168,204,223,0.65)", 1, "rgba(150,190,212,0)"]);
  // attic oculus
  ctx.beginPath();
  ctx.arc(-45, -127, 10.2, 0, TAU);
  ctx.fillStyle = "#172c43";
  ctx.fill();
  ctx.strokeStyle = "rgba(228,196,146,0.32)";
  ctx.lineWidth = 1.2 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-45, -127, 7.4, 0, TAU);
  const og = ctx.createRadialGradient(-46.5, -129, 0, -45, -127, 8);
  og.addColorStop(0, "#fff0c8");
  og.addColorStop(0.55, glow > 0.86 ? "#ffd28c" : "#f3bd79");
  og.addColorStop(1, "#c5804b");
  ctx.fillStyle = og;
  ctx.fill();
  ctx.strokeStyle = "#1e354d";
  ctx.lineWidth = 1.7 * bold;
  ctx.beginPath();
  ctx.moveTo(-45, -134.4);
  ctx.lineTo(-45, -119.6);
  ctx.moveTo(-52.4, -127);
  ctx.lineTo(-37.6, -127);
  ctx.stroke();

  // door (arched top), planks and a warm little window
  ctx.beginPath();
  ctx.moveTo(-22, -10);
  ctx.lineTo(-22, -72);
  ctx.quadraticCurveTo(-22, -87, -6.5, -87);
  ctx.quadraticCurveTo(9, -87, 9, -72);
  ctx.lineTo(9, -10);
  ctx.closePath();
  ctx.fillStyle = "#172c43";
  ctx.fill();
  ctx.strokeStyle = "rgba(226,193,143,0.24)";
  ctx.lineWidth = 1.3 * bold;
  ctx.stroke();
  const dg = ctx.createLinearGradient(-21, -84, 8, -10);
  dg.addColorStop(0, "#28445d");
  dg.addColorStop(0.6, "#1c344b");
  dg.addColorStop(1, "#13273c");
  ctx.fillStyle = dg;
  ctx.beginPath();
  ctx.moveTo(-18.4, -11.5);
  ctx.lineTo(-18.4, -71);
  ctx.quadraticCurveTo(-18.4, -82.6, -6.5, -82.6);
  ctx.quadraticCurveTo(5.4, -82.6, 5.4, -71);
  ctx.lineTo(5.4, -11.5);
  ctx.closePath();
  ctx.fill();
  for (const px of [-12.5, -6.5, -0.5]) {
    ctx.beginPath();
    ctx.moveTo(px, -79);
    ctx.lineTo(px, -12);
    ctx.strokeStyle = "rgba(7,17,30,0.4)";
    ctx.lineWidth = 1.15 * bold;
    ctx.stroke();
  }
  paintWindow(ctx, -11, -68, 14, 20, true, true, glow, bold * 0.85);
  ctx.beginPath();
  ctx.arc(1.2, -42, 1.9, 0, TAU);
  ctx.fillStyle = "#d9b171";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-0.1, -43.3, 0.65, 0, TAU);
  ctx.fillStyle = "rgba(255,243,207,0.85)";
  ctx.fill();
  paintHalo(ctx, -4, -58, 34, 40, glow, 0.8);

  // side wing window
  paintHalo(ctx, 72, -49, 46, 44, glow, 0.9);
  paintWindow(ctx, 57, -66, 30, 34, true, true, glow, bold);

  // ── snow drift bank across the foot of the house ──────────────────────────
  ctx.beginPath();
  ctx.moveTo(-164, -3);
  ctx.bezierCurveTo(-154, -18, -134, -22, -116, -14);
  ctx.bezierCurveTo(-102, -22, -84, -15, -71, -9);
  ctx.bezierCurveTo(-54, -21, -30, -20, -15, -10);
  ctx.bezierCurveTo(-2, -22, 22, -20, 38, -10);
  ctx.bezierCurveTo(56, -21, 86, -20, 104, -12);
  ctx.bezierCurveTo(122, -20, 146, -14, 164, -3);
  ctx.lineTo(164, 11);
  ctx.lineTo(-165, 11);
  ctx.closePath();
  const sg = ctx.createLinearGradient(0, -23, 0, 12);
  sg.addColorStop(0, "rgba(205,227,238,0.82)");
  sg.addColorStop(0.45, "rgba(121,158,187,0.5)");
  sg.addColorStop(1, "rgba(82,120,151,0)");
  ctx.fillStyle = sg;
  ctx.fill();
  // crest lights along the snow bank
  ctx.beginPath();
  ctx.moveTo(-152, -12);
  ctx.bezierCurveTo(-140, -20, -128, -20, -116, -14);
  ctx.strokeStyle = "rgba(235,246,248,0.46)";
  ctx.lineWidth = 1.7 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-49, -14);
  ctx.bezierCurveTo(-36, -21, -22, -20, -15, -10);
  ctx.strokeStyle = "rgba(235,246,248,0.42)";
  ctx.lineWidth = 1.5 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(56, -15);
  ctx.bezierCurveTo(72, -22, 90, -20, 104, -12);
  ctx.strokeStyle = "rgba(235,246,248,0.4)";
  ctx.lineWidth = 1.5 * bold;
  ctx.stroke();

  // woodpile tucked into the left corner
  for (const lg of [[-143, -18, 7.4], [-128, -18, 7.4], [-135.5, -31, 7.4]]) {
    const lgx = lg[0];
    const lgy = lg[1];
    const lgr = lg[2];
    const lgGrad = ctx.createRadialGradient(lgx - 2, lgy - 2, 0, lgx, lgy, lgr);
    lgGrad.addColorStop(0, "#b68c68");
    lgGrad.addColorStop(0.55, "#806049");
    lgGrad.addColorStop(1, "#443847");
    ctx.fillStyle = lgGrad;
    ctx.beginPath();
    ctx.arc(lgx, lgy, lgr, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(38,31,40,0.55)";
    ctx.lineWidth = 1.3 * bold;
    ctx.beginPath();
    ctx.arc(lgx, lgy, lgr * 0.55, 0.2, 5.6);
    ctx.stroke();
    ctx.fillStyle = "rgba(43,32,37,0.55)";
    ctx.beginPath();
    ctx.arc(lgx, lgy, lgr * 0.16, 0, TAU);
    ctx.fill();
  }
  softEllipse(ctx, -136, -39.5, 25, 5.5, [0, "rgba(222,238,243,0.86)", 0.7, "rgba(152,190,214,0.55)", 1, "rgba(150,185,210,0)"]);

  // warm reflection smeared on the snow in front of the windows
  softEllipse(ctx, -64, 1, 84, 13, [0, "rgba(255,196,120,0.30)", 0.45, "rgba(240,165,92,0.11)", 1, "rgba(240,165,92,0)"], "lighter");
  softEllipse(ctx, -2, 2, 38, 8, [0, "rgba(255,191,116,0.24)", 1, "rgba(255,191,116,0)"], "lighter");
  softEllipse(ctx, 72, 0, 42, 8, [0, "rgba(255,190,114,0.2)", 1, "rgba(255,190,114,0)"], "lighter");

  // slow chimney smoke
  paintSmoke(ctx, 13, -175, t, {
    puffs: detailK > 0.68 ? 6 : 4, rise: 84, drift: 34, scale: 1.07, alpha: 0.36, seed: 0.13,
  });
}

function paintCabinB(ctx, t, detailK, bold) {
  const glow = 0.86 + 0.12 * Math.sin(t * 0.78 + 2.3) + 0.035 * Math.sin(t * 2.3 + 0.4);

  paintPine(ctx, -124, -6, 124, 35, 0.3, 4);
  paintPine(ctx, 130, -6, 118, 33, 0.3, 4);
  paintPine(ctx, -92, -9, 84, 25, 0.22, 4);

  softEllipse(ctx, 0, 3, 142, 21, [0, "rgba(3,10,21,0.46)", 0.55, "rgba(3,10,21,0.2)", 1, "rgba(3,10,21,0)"]);
  softEllipse(ctx, 0, 0, 128, 15, [0, "rgba(201,224,236,0.2)", 1, "rgba(201,224,236,0)"]);

  // long timber wall
  const wall = () => {
    ctx.beginPath();
    ctx.moveTo(-101, -10);
    ctx.lineTo(-101, -68);
    ctx.lineTo(98, -76);
    ctx.lineTo(98, -12);
    ctx.closePath();
  };
  wall();
  const mg = ctx.createLinearGradient(-101, -76, 98, -10);
  mg.addColorStop(0, "#2a4b67");
  mg.addColorStop(0.5, "#1e3852");
  mg.addColorStop(1, "#14283f");
  ctx.fillStyle = mg;
  ctx.fill();
  ctx.save();
  wall();
  ctx.clip();
  for (let y = -62; y < -10; y += 9.3) {
    ctx.beginPath();
    ctx.moveTo(-106, y);
    ctx.lineTo(106, y - 7);
    ctx.strokeStyle = "rgba(6,15,27,0.52)";
    ctx.lineWidth = 1.5 * bold;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-106, y - 2.3);
    ctx.lineTo(106, y - 9.3);
    ctx.strokeStyle = "rgba(128,165,192,0.15)";
    ctx.lineWidth = 1.0 * bold;
    ctx.stroke();
  }
  softEllipse(ctx, -53, -44, 48, 36, [0, "rgba(255,190,113,0.28)", 0.55, "rgba(255,186,108,0.08)", 1, "rgba(255,186,108,0)"], "lighter");
  softEllipse(ctx, 28, -46, 36, 36, [0, "rgba(255,187,110,0.22)", 1, "rgba(255,187,110,0)"], "lighter");
  softEllipse(ctx, 78, -48, 32, 42, [0, "rgba(255,187,110,0.2)", 1, "rgba(255,187,110,0)"], "lighter");
  ctx.restore();

  // corner boards
  ctx.fillStyle = "rgba(14,32,50,0.85)";
  ctx.fillRect(-101, -69, 8, 60);
  ctx.fillRect(91, -77, 8, 66);
  ctx.fillStyle = "rgba(117,153,181,0.24)";
  ctx.fillRect(-99.5, -68, 1.8, 58);

  // chimney (behind roof lip)
  const chg = ctx.createLinearGradient(26, 0, 46, 0);
  chg.addColorStop(0, "#4a667e");
  chg.addColorStop(0.5, "#2b445d");
  chg.addColorStop(1, "#182e46");
  ctx.fillStyle = chg;
  ctx.fillRect(25, -172, 20, 64);
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(26, -160 + i * 12);
    ctx.lineTo(44, -160 + i * 12);
    ctx.strokeStyle = "rgba(8,20,34,0.4)";
    ctx.lineWidth = 1.15 * bold;
    ctx.stroke();
  }
  softEllipse(ctx, 35, -173, 19, 8, [0, "rgba(219,236,243,0.94)", 0.62, "rgba(161,198,220,0.82)", 1, "rgba(130,170,198,0)"]);
  ctx.beginPath();
  ctx.moveTo(21, -171.5);
  ctx.quadraticCurveTo(34, -181, 48, -172);
  ctx.strokeStyle = "rgba(242,251,251,0.68)";
  ctx.lineWidth = 1.7 * bold;
  ctx.stroke();

  // big snow-laden roof plane
  const roof = () => {
    ctx.beginPath();
    ctx.moveTo(-55, -151);
    ctx.quadraticCurveTo(0, -160, 57, -158);
    ctx.quadraticCurveTo(65, -157, 71, -148);
    ctx.lineTo(122, -84);
    ctx.quadraticCurveTo(129, -74, 118, -73);
    ctx.lineTo(-127, -61);
    ctx.quadraticCurveTo(-139, -62, -131, -73);
    ctx.closePath();
  };
  roof();
  const rg = ctx.createLinearGradient(0, -162, 0, -60);
  rg.addColorStop(0, "#c9dce5");
  rg.addColorStop(0.22, "#aecbd9");
  rg.addColorStop(0.58, "#7fa3bd");
  rg.addColorStop(1, "#4b6f8d");
  ctx.fillStyle = rg;
  ctx.fill();

  ctx.save();
  roof();
  ctx.clip();
  // wind-polished snow dunes on the roof
  softEllipse(ctx, 14, -131, 74, 13, [0, "rgba(246,252,251,0.34)", 1, "rgba(246,252,251,0)"]);
  softEllipse(ctx, 62, -105, 48, 11, [0, "rgba(34,63,91,0.22)", 1, "rgba(34,63,91,0)"]);
  softEllipse(ctx, -46, -108, 54, 12, [0, "rgba(246,252,251,0.2)", 1, "rgba(246,252,251,0)"]);
  for (const st of [[-86, -98, 40, -15], [12, -122, 58, -7], [58, -108, 44, -9]]) {
    ctx.beginPath();
    ctx.moveTo(st[0], st[1]);
    ctx.quadraticCurveTo(st[0] + st[2] * 0.5, st[1] + st[3] * 0.25 - 3, st[0] + st[2], st[1] + st[3]);
    ctx.strokeStyle = "rgba(239,248,250,0.24)";
    ctx.lineWidth = 1.8 * bold;
    ctx.stroke();
  }
  ctx.restore();

  // rounded eave lip
  ctx.beginPath();
  ctx.moveTo(-132, -72);
  ctx.quadraticCurveTo(-140, -64, -129, -62);
  ctx.lineTo(119, -74);
  ctx.quadraticCurveTo(129, -75, 123, -85);
  ctx.lineTo(117, -74);
  ctx.lineTo(-126, -62);
  ctx.closePath();
  ctx.fillStyle = "rgba(45,76,104,0.55)";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-55, -152);
  ctx.quadraticCurveTo(0, -161, 57, -159);
  ctx.strokeStyle = "rgba(243,250,250,0.68)";
  ctx.lineWidth = 2.3 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(65, -153);
  ctx.lineTo(120, -82);
  ctx.strokeStyle = "rgba(236,247,249,0.34)";
  ctx.lineWidth = 1.9 * bold;
  ctx.stroke();
  paintIcicles(ctx, -101, -63, 11, 2.1, bold);
  paintIcicles(ctx, -62, -65, 8, 1.9, bold);
  paintIcicles(ctx, 2, -68, 12, 2.2, bold);
  paintIcicles(ctx, 46, -70, 8, 1.9, bold);
  paintIcicles(ctx, 94, -73, 10, 2.0, bold);

  // windows + door
  paintHalo(ctx, -51, -44, 62, 52, glow, 1);
  paintHalo(ctx, 28, -47, 42, 40, glow, 0.85);
  paintHalo(ctx, 78, -52, 44, 52, glow, 0.9);
  paintWindow(ctx, -72, -58, 40, 32, true, true, glow, bold);
  paintWindow(ctx, 15, -61, 27, 28, true, true, glow * 0.95, bold);
  // arched door
  ctx.beginPath();
  ctx.moveTo(63, -10);
  ctx.lineTo(63, -64);
  ctx.quadraticCurveTo(63, -79, 76, -79);
  ctx.quadraticCurveTo(89, -79, 89, -64);
  ctx.lineTo(89, -10);
  ctx.closePath();
  ctx.fillStyle = "#172c43";
  ctx.fill();
  ctx.strokeStyle = "rgba(226,193,143,0.24)";
  ctx.lineWidth = 1.2 * bold;
  ctx.stroke();
  const dg = ctx.createLinearGradient(65, -76, 88, -10);
  dg.addColorStop(0, "#2b4862");
  dg.addColorStop(0.6, "#1d354d");
  dg.addColorStop(1, "#13273c");
  ctx.fillStyle = dg;
  ctx.beginPath();
  ctx.moveTo(66, -12);
  ctx.lineTo(66, -63);
  ctx.quadraticCurveTo(66, -75.6, 76, -75.6);
  ctx.quadraticCurveTo(86, -75.6, 86, -63);
  ctx.lineTo(86, -12);
  ctx.closePath();
  ctx.fill();
  paintWindow(ctx, 69.5, -60, 13, 18, true, true, glow, bold * 0.85);
  ctx.beginPath();
  ctx.arc(81, -36, 1.8, 0, TAU);
  ctx.fillStyle = "#d9b171";
  ctx.fill();

  // snow bank at the base
  ctx.beginPath();
  ctx.moveTo(-134, -3);
  ctx.bezierCurveTo(-125, -16, -108, -18, -94, -11);
  ctx.bezierCurveTo(-80, -19, -62, -14, -51, -8);
  ctx.bezierCurveTo(-32, -18, -8, -18, 8, -9);
  ctx.bezierCurveTo(26, -19, 48, -17, 62, -9);
  ctx.bezierCurveTo(80, -19, 104, -17, 118, -9);
  ctx.bezierCurveTo(128, -14, 140, -12, 148, -4);
  ctx.lineTo(148, 10);
  ctx.lineTo(-136, 10);
  ctx.closePath();
  const sg = ctx.createLinearGradient(0, -20, 0, 11);
  sg.addColorStop(0, "rgba(205,227,238,0.82)");
  sg.addColorStop(0.45, "rgba(121,158,187,0.5)");
  sg.addColorStop(1, "rgba(82,120,151,0)");
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-52, -11);
  ctx.bezierCurveTo(-36, -18, -12, -18, 8, -9);
  ctx.strokeStyle = "rgba(235,246,248,0.4)";
  ctx.lineWidth = 1.6 * bold;
  ctx.stroke();

  softEllipse(ctx, -50, 1, 58, 11, [0, "rgba(255,196,120,0.28)", 0.45, "rgba(240,165,92,0.1)", 1, "rgba(240,165,92,0)"], "lighter");
  softEllipse(ctx, 28, 0, 34, 8, [0, "rgba(255,192,116,0.22)", 1, "rgba(255,192,116,0)"], "lighter");
  softEllipse(ctx, 78, 1, 32, 8, [0, "rgba(255,190,114,0.2)", 1, "rgba(255,190,114,0)"], "lighter");

  paintSmoke(ctx, 35, -180, t, {
    puffs: detailK > 0.68 ? 5 : 4, rise: 36, drift: 24, scale: 0.78, alpha: 0.28, seed: 0.53,
  });
}

function paintCabinC(ctx, t, detailK, bold) {
  const glow = 0.84 + 0.13 * Math.sin(t * 0.84 + 4.1) + 0.04 * Math.sin(t * 2.4 + 0.7);
  paintPine(ctx, -68, -4, 70, 20, 0.28, 4);
  paintPine(ctx, 70, -5, 76, 21, 0.3, 4);

  softEllipse(ctx, 0, 2, 92, 15, [0, "rgba(3,10,21,0.45)", 0.55, "rgba(3,10,21,0.2)", 1, "rgba(3,10,21,0)"]);
  softEllipse(ctx, 0, 0, 82, 10, [0, "rgba(201,224,236,0.18)", 1, "rgba(201,224,236,0)"]);

  // tiny gable wall
  const wall = () => {
    ctx.beginPath();
    ctx.moveTo(-45, -5);
    ctx.lineTo(-45, -44);
    ctx.lineTo(-8, -80);
    ctx.lineTo(27, -44);
    ctx.lineTo(27, -5);
    ctx.closePath();
  };
  wall();
  const mg = ctx.createLinearGradient(-45, -80, 27, -5);
  mg.addColorStop(0, "#2b4b67");
  mg.addColorStop(0.55, "#1c3650");
  mg.addColorStop(1, "#13273d");
  ctx.fillStyle = mg;
  ctx.fill();
  ctx.save();
  wall();
  ctx.clip();
  for (let y = -38; y < -6; y += 9) {
    ctx.beginPath();
    ctx.moveTo(-50, y);
    ctx.lineTo(32, y);
    ctx.strokeStyle = "rgba(6,15,27,0.5)";
    ctx.lineWidth = 1.4 * bold;
    ctx.stroke();
  }
  softEllipse(ctx, -19, -30, 28, 26, [0, "rgba(255,191,114,0.3)", 0.6, "rgba(255,186,108,0.08)", 1, "rgba(255,186,108,0)"], "lighter");
  ctx.restore();

  // chimney
  ctx.fillStyle = "#2d475f";
  ctx.fillRect(8, -98, 11, 42);
  ctx.fillStyle = "rgba(150,184,205,0.3)";
  ctx.fillRect(8, -98, 1.7, 42);
  softEllipse(ctx, 13.5, -98.5, 11, 5, [0, "rgba(217,235,242,0.92)", 0.7, "rgba(157,193,215,0.7)", 1, "rgba(140,178,202,0)"]);

  // snowy roof slabs
  ctx.fillStyle = "#b7d3e1";
  ctx.beginPath();
  ctx.moveTo(-8, -87);
  ctx.lineTo(-61, -42);
  ctx.lineTo(-57, -34);
  ctx.lineTo(-8, -72);
  ctx.closePath();
  ctx.fill();
  const lg = ctx.createLinearGradient(-8, -86, -60, -34);
  lg.addColorStop(0, "#dceaf0");
  lg.addColorStop(0.6, "#a5c6d9");
  lg.addColorStop(1, "#6286a5");
  ctx.fillStyle = lg;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-8, -87);
  ctx.lineTo(51, -44);
  ctx.lineTo(47, -35);
  ctx.lineTo(-8, -72);
  ctx.closePath();
  const rg = ctx.createLinearGradient(-8, -86, 50, -34);
  rg.addColorStop(0, "#d7e7ed");
  rg.addColorStop(0.6, "#9fc1d6");
  rg.addColorStop(1, "#5c819f");
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-8, -88);
  ctx.lineTo(-61, -43);
  ctx.strokeStyle = "rgba(243,250,250,0.6)";
  ctx.lineWidth = 2 * bold;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-8, -88);
  ctx.lineTo(51, -45);
  ctx.strokeStyle = "rgba(235,247,249,0.52)";
  ctx.lineWidth = 2 * bold;
  ctx.stroke();
  paintIcicles(ctx, -53, -38, 8, 1.7, bold);
  paintIcicles(ctx, 36, -40, 7, 1.6, bold);

  // window + halo
  paintHalo(ctx, -17, -30, 35, 32, glow, 1);
  paintWindow(ctx, -32, -40, 24, 22, true, true, glow, bold);

  // snow bank
  ctx.beginPath();
  ctx.moveTo(-74, -2);
  ctx.bezierCurveTo(-66, -11, -52, -12, -41, -7);
  ctx.bezierCurveTo(-24, -15, 4, -15, 20, -7);
  ctx.bezierCurveTo(36, -14, 58, -12, 76, -3);
  ctx.lineTo(76, 8);
  ctx.lineTo(-76, 8);
  ctx.closePath();
  const sg = ctx.createLinearGradient(0, -14, 0, 8);
  sg.addColorStop(0, "rgba(200,224,236,0.78)");
  sg.addColorStop(0.5, "rgba(113,150,180,0.46)");
  sg.addColorStop(1, "rgba(82,120,151,0)");
  ctx.fillStyle = sg;
  ctx.fill();
  softEllipse(ctx, -18, 0, 38, 7, [0, "rgba(255,194,117,0.30)", 0.5, "rgba(240,166,94,0.1)", 1, "rgba(240,166,94,0)"], "lighter");

  paintSmoke(ctx, 13.5, -103, t, {
    puffs: detailK > 0.68 ? 4 : 3, rise: 34, drift: 19, scale: 0.62, alpha: 0.3, seed: 0.83,
  });
}

function createCabinArtist(def) {
  return {
    paint(ctx, t, detailK) {
      ctx.save();
      ctx.translate(def.ax, def.ay);
      if (def.variant === "A") paintCabinA(ctx, t, detailK, def.bold || 1);
      else if (def.variant === "B") paintCabinB(ctx, t, detailK, def.bold || 1);
      else paintCabinC(ctx, t, detailK, def.bold || 1);
      ctx.restore();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Actor table, layouts, and the public factory
// ─────────────────────────────────────────────────────────────────────────────

const ACTOR_DEFS = {
  stag: { type: "deer", spec: "stag", W: 384, H: 520, ax: 204, ay: 484, seed: 20261231 },
  doe: { type: "deer", spec: "doe", W: 344, H: 360, ax: 184, ay: 326, seed: 20261232 },
  fawn: { type: "deer", spec: "fawn", W: 264, H: 296, ax: 140, ay: 264, seed: 20261233 },
  far: { type: "deer", spec: "far", W: 344, H: 360, ax: 160, ay: 326, seed: 20261234 },
  cabinA: { type: "cabin", variant: "A", W: 420, H: 320, ax: 210, ay: 276, seed: 1 },
  cabinB: { type: "cabin", variant: "B", W: 300, H: 256, ax: 150, ay: 216, seed: 2 },
  cabinC: { type: "cabin", variant: "C", W: 210, H: 180, ax: 105, ay: 154, seed: 3 },
  stagMini: { type: "deer", spec: "stag", W: 384, H: 520, ax: 204, ay: 484, seed: 20261231, canvasScale: 0.5, bold: 1.95, detailMul: 0.45 },
  fawnMini: { type: "deer", spec: "fawn", W: 264, H: 296, ax: 140, ay: 264, seed: 20261233, canvasScale: 0.5, bold: 2.15, detailMul: 0.35 },
  cabinAMini: { type: "cabin", variant: "A", W: 420, H: 320, ax: 210, ay: 276, seed: 1, canvasScale: 0.5, bold: 1.65, detailMul: 0.72 },
};

// Normalised screen-space composition. x→right, y→down. h = sprite canvas height / viewport height.
// depth is camera-local −z; rank = minimum quality tier (0 low, 1 balanced, 2 high).
const SLOTS_WIDE = [
  { actor: "cabinC", x: 0.722, y: 0.698, h: 0.044, depth: 35.8, alpha: 0.74, rank: 2 },
  { actor: "cabinB", x: 0.857, y: 0.704, h: 0.058, depth: 35.6, alpha: 0.82, rank: 1 },
  { actor: "cabinA", x: 0.917, y: 0.704, h: 0.079, depth: 35.3, alpha: 0.9 },
  { actor: "far", x: 0.737, y: 0.738, h: 0.058, depth: 35.0, alpha: 0.58, rank: 2 },
  { actor: "stag", x: 0.795, y: 0.758, h: 0.14, depth: 33.2, alpha: 0.84 },
  { actor: "doe", x: 0.871, y: 0.784, h: 0.104, depth: 33.9, alpha: 0.81 },
  { actor: "fawn", x: 0.929, y: 0.804, h: 0.06, depth: 33.5, alpha: 0.77, rank: 1 },
];

const SLOTS_PORTRAIT = [
  { actor: "cabinAMini", x: 0.925, y: 0.63, h: 0.035, depth: 35.3, alpha: 0.88 },
  { actor: "fawnMini", x: 0.074, y: 0.623, h: 0.027, depth: 34.6, alpha: 0.6 },
  { actor: "stagMini", x: 0.922, y: 0.666, h: 0.041, depth: 33.8, alpha: 0.82 },
];

const QUALITY_RANK = { low: 0, balanced: 1, high: 2 };
const QUALITY_DETAIL = { low: 0.58, balanced: 0.82, high: 1 };
const QUALITY_FPS = { low: 7, balanced: 8, high: 9 };

/** Tiny read-only helper for tests / tooling: normalised slot copies. */
export function getFaunaSlots(preset) {
  const src = preset === "portrait" ? SLOTS_PORTRAIT : SLOTS_WIDE;
  return src.map((s) => ({ ...s }));
}

/**
 * Create the winter fauna layer.
 * @param {{THREE:any, camera:any, quality?:string, seed?:number}} options
 * @returns {{group:any, update:Function, setQuality:Function, dispose:Function}}
 */
export function createWinterFauna(options) {
  const { THREE, camera, quality: qualityIn = "high", seed = 20261225 } = options || {};
  if (!THREE || typeof THREE.Sprite !== "function" || typeof THREE.CanvasTexture !== "function") {
    throw new TypeError("createWinterFauna: THREE (three.js namespace) is required");
  }
  if (!camera || typeof camera !== "object") {
    throw new TypeError("createWinterFauna: camera is required");
  }

  let quality = normalizeFaunaQuality(qualityIn);
  let presetKey = "wide";
  let detailK = QUALITY_DETAIL[quality];
  let fps = QUALITY_FPS[quality];
  let disposed = false;
  let dirty = true;
  let lastAspect = -1;
  const basis = [0, 0, 0, 0];
  const lastBasis = [NaN, NaN, NaN, NaN];
  let animTime = 0;
  let reducedLatched = false;
  let lastFade = 0;
  let activeActors = [];

  const group = new THREE.Group();
  group.name = "winter-fauna";
  group.visible = false;

  const actorById = Object.create(null);
  const actors = [];
  const EMPTY_OPTS = {};

  // ── build actors (one canvas + CanvasTexture + Sprite each) ────────────────
  for (const id of Object.keys(ACTOR_DEFS)) {
    const def = ACTOR_DEFS[id];
    const scale = def.canvasScale || 1;
    const cw = Math.max(8, Math.round(def.W * scale));
    const ch = Math.max(8, Math.round(def.H * scale));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("createWinterFauna: 2D canvas context unavailable");
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.name = "winter-fauna-" + id;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      color: 0xffffff,
      fog: false,
    });
    material.name = "winter-fauna-mat-" + id;
    const sprite = new THREE.Sprite(material);
    sprite.name = "winter-fauna-" + id;
    sprite.visible = false;
    sprite.center.set(def.ax / def.W, 1 - def.ay / def.H);
    sprite.raycast = () => {};
    group.add(sprite);

    const artist = def.type === "deer"
      ? createDeerArtist(def)
      : createCabinArtist(def);
    const actor = {
      id, def, canvas, ctx, texture, material, sprite, artist,
      cw, ch, hasSlot: false, slot: null, lastTick: -1e9, lastPreset: "",
      detailMul: def.detailMul == null ? 1 : def.detailMul,
      stagger: actors.length * 0.037,
    };
    actorById[id] = actor;
    actors.push(actor);
  }

  function redrawActor(actor, t) {
    const ctx = actor.ctx;
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, actor.cw, actor.ch);
    ctx.setTransform(actor.cw / actor.def.W, 0, 0, actor.ch / actor.def.H, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    actor.artist.paint(ctx, t, clamp01(detailK * actor.detailMul));
    actor.texture.needsUpdate = true;
  }

  // Force the initial (calm, t=0) painting for every actor before first use.
  for (const a of actors) redrawActor(a, 0);

  function syncLayout(aspect) {
    presetKey = faunaPreset(aspect);
    const slots = presetKey === "portrait" ? SLOTS_PORTRAIT : SLOTS_WIDE;
    const rank = QUALITY_RANK[quality];
    const m0 = basis[0];
    const m5 = basis[1];
    const m8 = basis[2];
    const m9 = basis[3];
    const next = [];
    for (const a of actors) {
      a.hasSlot = false;
      a.slot = null;
      a.sprite.visible = false;
    }
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const a = actorById[s.actor];
      if (!a) continue;
      if (s.rank != null && rank < s.rank) continue;
      a.hasSlot = true;
      a.slot = s;
      const d = s.depth;
      const worldH = (s.h * 2 * d) / m5;
      const worldW = worldH * (a.def.W / a.def.H);
      // inverse of ndcX = m0*x/d − m8, ndcY = m5*y/d − m9 (handles camera.view lens offsets)
      a.sprite.position.set((d * ((s.x - 0.5) * 2 + m8)) / m0, (d * ((0.5 - s.y) * 2 + m9)) / m5, -d);
      a.sprite.scale.set(worldW, worldH, 1);
      a.sprite.center.set(a.def.ax / a.def.W, 1 - a.def.ay / a.def.H);
      a.sprite.visible = true;
      a.sprite.updateMatrix?.();
      next.push(a);
    }
    activeActors = next;
    for (let k = 0; k < 4; k++) lastBasis[k] = basis[k];
    lastAspect = aspect;
    // refresh any actor that has just become visible (or the whole active set on resize)
    for (let i = 0; i < activeActors.length; i++) {
      const a = activeActors[i];
      redrawActor(a, animTime);
      a.lastTick = -1e9;
    }
  }

  /**
   * Advance the layer. Call once per frame before rendering.
   * @param {number} dt seconds (clamped to 0.1)
   * @param {number} time renderer clock (kept for interface parity; poses use their own clock)
   * @param {{galaxy?:number,intro?:number,dim?:number,reduced?:boolean}} [opts]
   */
  function update(dt, time, opts) {
    if (disposed) return;
    const o = opts || EMPTY_OPTS;
    const aspect = Number.isFinite(camera.aspect) && camera.aspect > 0.01 ? camera.aspect : 1.6;
    faunaProjectionBasis(camera.fov, aspect, camera.zoom, camera.view, basis);

    if (
      dirty || aspect !== lastAspect ||
      basis[0] !== lastBasis[0] || basis[1] !== lastBasis[1] ||
      basis[2] !== lastBasis[2] || basis[3] !== lastBasis[3]
    ) {
      dirty = false;
      syncLayout(aspect);
    }

    const fade = faunaFade(o.galaxy, o.intro, o.dim);
    lastFade = fade;
    const visible = fade > 0.004 && activeActors.length > 0;
    group.visible = visible;
    if (!visible) return;

    for (let i = 0; i < activeActors.length; i++) {
      const a = activeActors[i];
      a.material.opacity = a.slot.alpha * fade;
    }

    if (o.reduced) {
      if (!reducedLatched) {
        reducedLatched = true;
        animTime = 0;
        for (let i = 0; i < activeActors.length; i++) {
          const a = activeActors[i];
          redrawActor(a, 0);
          a.lastTick = Math.floor(a.stagger * fps);
        }
      }
      return;
    }
    if (reducedLatched) {
      reducedLatched = false;
      animTime = 0;
      for (let i = 0; i < activeActors.length; i++) activeActors[i].lastTick = -1e9;
    }

    const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    animTime += step;
    if (animTime > 100000) animTime = 0;

    for (let i = 0; i < activeActors.length; i++) {
      const a = activeActors[i];
      const tick = Math.floor((animTime + a.stagger) * fps);
      if (tick !== a.lastTick) {
        a.lastTick = tick;
        redrawActor(a, animTime);
      }
    }
  }

  function setQuality(q) {
    if (disposed) return;
    const next = normalizeFaunaQuality(q);
    if (next === quality) return;
    quality = next;
    detailK = QUALITY_DETAIL[quality];
    fps = QUALITY_FPS[quality];
    dirty = true;
    if (lastAspect > 0) {
      dirty = false;
      syncLayout(lastAspect);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    group.visible = false;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (a.sprite.parent === group) group.remove(a.sprite);
      a.texture.dispose();
      a.material.dispose();
      a.canvas.width = 0;
      a.canvas.height = 0;
      a.ctx = null;
      a.artist = null;
      a.slot = null;
      a.sprite.visible = false;
    }
    actors.length = 0;
    activeActors = [];
    for (const k of Object.keys(actorById)) delete actorById[k];
    group.clear();
    if (group.parent) group.removeFromParent();
  }

  return {
    group,
    update,
    setQuality,
    dispose,
    get quality() { return quality; },
    get layout() { return presetKey; },
    get activeCount() { return activeActors.length; },
    get alpha() { return lastFade; },
  };
}

export default createWinterFauna;
