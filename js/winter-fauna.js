// Winter fauna layer for 《星愿来信》 — an original Canvas2D far scene.
//
// A small deer family (antlered stag, doe, fawn and one far doe) stands on the
// snowfield in front of tiny snow-roofed cabins with warm windows and slow
// chimney smoke. The herd is drawn as “鎏金星鹿”: adult stags with long,
// alert necks and wide, rounded antlers, built from translucent warm-amber
// glass, layered champagne / rose-gold filigree and tiny warm pearl lamps;
// the stag and fawn wear small berry-satin bows (C94C64 family). Every animal
// and cabin is painted procedurally into a canvas (no external images, no
// borrowed paths) and shown as a camera-space sprite at z ≈ -33…-36, so it
// follows orbit / zoom like a painted backdrop.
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
// Wide deltas: the hero stag stands on the right snowfield (h=.184, alpha .97),
// the lighter fawn answers from the lower right (h=.09), while a smaller doe
// and far doe are faded back.  Portrait frames both key deer as bold, simplified
// minis.  The herd keeps clear of the title block and toolbar (asserted by
// tests/winter-fauna.test.mjs via faunaSlotRect), hides itself by galaxy≈.55,
// and is only faintly visible during the opening animation.
//
// Animation is deliberately slow: poses are re-painted at 7–9 fps per animal,
// staggered across frames, with breathing, occasional grazing, head turns,
// ear flicks, blinking, soft pearl twinkle and smoke / window-light breathing.
// reduced=true freezes the herd on a calm alert pose. update() allocates
// nothing in its hot path.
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
  version: "1.3.0",
  wide: Object.freeze({ deer: [4, 3, 2], cabins: [3, 2, 1], order: ["high", "balanced", "low"] }),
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
// 鎏金星鹿 — gilded filigree deer
// ─────────────────────────────────────────────────────────────────────────────
// Local rig space: hooves on y=0, facing −x, antler crown near y=−585.  Every
// silhouette is translucent warm amber glass; a structured skeleton of hand-
// placed champagne / rose-gold wires (contours, rib arches, haunch & shoulder
// scrolls, neck swags, tapering antler branches) is then laid over it, with tiny
// warm pearls sitting at the junctions.  Nothing is random noise: the filigree
// is authored as deliberate tiered curves, so low quality / miniatures keep the
// readable "deer" gesture with fewer, slightly bolder wires and lamps.

export const GILT_DEER_PALETTE = Object.freeze({
  champagne: "#FFDBA2",
  lightGold: "#FFF2D2",
  roseGold: "#F0AA86",
  antiqueGold: "#D79A5A",
  bronze: "#9B5E32",
  deepBronze: "#5A3018",
  warmAmber: "#8C4A20",
  darkAmber: "#34190F",
  warmWhite: "#FFF7E4",
  candle: "#FFD58C",
  berry: "#C94C64",
  berryLight: "#F68BA1",
  berryDark: "#9A334B",
  berryDeep: "#6B2136",
  eye: "#190B10",
  eyeIris: "#9B5527",
});

const GILT_ROLE_PALETTES = Object.freeze({
  stag: Object.freeze({
    champagne: "#FFDBA2", lightGold: "#FFF2D2", roseGold: "#F0AA86", antiqueGold: "#D79A5A",
    bronze: "#9B5E32", deepBronze: "#5A3018", warmAmber: "#8C4A20", darkAmber: "#34190F",
    warmWhite: "#FFF7E4", candle: "#FFD58C", berry: "#C94C64", berryLight: "#F68BA1",
    berryDark: "#9A334B", berryDeep: "#6B2136", eye: "#190B10", eyeIris: "#9B5527",
  }),
  fawn: Object.freeze({
    champagne: "#FFDDAE", lightGold: "#FFF3D4", roseGold: "#F5B092", antiqueGold: "#DDA05F",
    bronze: "#A36638", deepBronze: "#64391F", warmAmber: "#935023", darkAmber: "#381C11",
    warmWhite: "#FFF7E7", candle: "#FFD996", berry: "#C94C64", berryLight: "#FA93A8",
    berryDark: "#A03650", berryDeep: "#70243A", eye: "#1B0C11", eyeIris: "#A25C2D",
  }),
  doe: Object.freeze({
    champagne: "#D7BE9F", lightGold: "#ECD9BF", roseGold: "#CA9D8B", antiqueGold: "#AA8768",
    bronze: "#7B5D49", deepBronze: "#4C3830", warmAmber: "#59392D", darkAmber: "#231A16",
    warmWhite: "#F4E8D6", candle: "#E5C698", berry: "#B0576A", berryLight: "#D88C9D",
    berryDark: "#763347", berryDeep: "#4D2131", eye: "#1A1012", eyeIris: "#875237",
  }),
  far: Object.freeze({
    champagne: "#CCBBA7", lightGold: "#E7D9C5", roseGold: "#BA9A8D", antiqueGold: "#A08B77",
    bronze: "#705E54", deepBronze: "#483C37", warmAmber: "#4B3932", darkAmber: "#201A19",
    warmWhite: "#EBE1D4", candle: "#D3BC9F", berry: "#A85B6A", berryLight: "#C7909B",
    berryDark: "#704451", berryDeep: "#482B35", eye: "#1B1314", eyeIris: "#7F5A46",
  }),
});

// Pose windows are ordered [start, easeIn, easeOut, end] in one slow cycle.
// Every offset sits before the first window, so t=0 (and reduced=true) is the
// calm, alert silhouette with ears forward/up and the head held high.
export const GILT_DEER_STYLES = Object.freeze({
  stag: Object.freeze({
    id: "stag", sx: 1, sy: 1, facing: 1,
    headScale: 1.22, earScale: 0.95, eyeScale: 0.93, antlerScale: 1.0,
    neckTilt: 0, headTilt: 0.10,
    lineAlpha: 1, fillAlpha: 1, lampAlpha: 1, detailCap: 2,
    ribbon: Object.freeze({ type: "bow", scale: 1.0 }),
    palette: GILT_ROLE_PALETTES.stag,
    pose: {
      period: 40, offset: 0.06, graze: [0.55, 0.61, 0.72, 0.78], grazeAmt: 0.26,
      look: [0.20, 0.26, 0.38, 0.44], lookAmt: 0.62, earA: [0.12, 0.135, 0.16, 0.185],
      earB: [0.84, 0.855, 0.875, 0.90], tail: [0.915, 0.93, 0.945, 0.96],
      breathPer: 4.8, breathPhase: 0.4, blinkPer: 5.9, blinkOff: 1.3,
      earBase: 0.72, earFar: 0.98,
    },
  }),
  fawn: Object.freeze({
    id: "fawn", sx: 0.64, sy: 0.64, facing: 1,
    headScale: 1.3, earScale: 1.42, eyeScale: 1.1, antlerScale: 0,
    neckTilt: 0.025, headTilt: 0.21,
    lineAlpha: 1, fillAlpha: 0.98, lampAlpha: 1, detailCap: 2,
    ribbon: Object.freeze({ type: "bow", scale: 0.88 }),
    palette: GILT_ROLE_PALETTES.fawn,
    pose: {
      period: 27, offset: 0.05, graze: [0.50, 0.56, 0.66, 0.72], grazeAmt: 0.20,
      look: [0.16, 0.21, 0.32, 0.38], lookAmt: 0.68, earA: [0.09, 0.105, 0.13, 0.15],
      earB: [0.74, 0.755, 0.78, 0.80], tail: [0.86, 0.875, 0.895, 0.92],
      breathPer: 3.2, breathPhase: 1.4, blinkPer: 4.6, blinkOff: 1.8,
      earBase: 0.76, earFar: 1.02,
    },
  }),
  doe: Object.freeze({
    id: "doe", sx: 0.93, sy: 0.90, facing: 1,
    headScale: 1.08, earScale: 1.12, eyeScale: 0.96, antlerScale: 0,
    neckTilt: -0.01, headTilt: 0.05,
    lineAlpha: 0.6, fillAlpha: 0.66, lampAlpha: 0.58, detailCap: 1,
    ribbon: Object.freeze({ type: "band", scale: 0.84 }),
    palette: GILT_ROLE_PALETTES.doe,
    pose: {
      period: 31, offset: 0.04, graze: [0.48, 0.54, 0.64, 0.70], grazeAmt: 0.25,
      look: [0.18, 0.24, 0.34, 0.40], lookAmt: 0.46, earA: [0.10, 0.115, 0.135, 0.155],
      earB: [0.82, 0.84, 0.86, 0.88], tail: [0.90, 0.915, 0.93, 0.945],
      breathPer: 4.4, breathPhase: 2.2, blinkPer: 5.8, blinkOff: 3.2,
      earBase: 0.74, earFar: 1.0,
    },
  }),
  far: Object.freeze({
    id: "far", sx: 0.86, sy: 0.82, facing: -1,
    headScale: 1.0, earScale: 1.06, eyeScale: 0.96, antlerScale: 0,
    neckTilt: -0.015, headTilt: -0.03,
    lineAlpha: 0.42, fillAlpha: 0.48, lampAlpha: 0.36, detailCap: 0,
    ribbon: Object.freeze({ type: "none", scale: 0 }),
    palette: GILT_ROLE_PALETTES.far,
    pose: {
      period: 34, offset: 0.07, graze: [0.50, 0.57, 0.67, 0.73], grazeAmt: 0.21,
      look: [0.18, 0.24, 0.36, 0.42], lookAmt: 0.36, earA: [0.10, 0.118, 0.14, 0.16],
      earB: [0.80, 0.82, 0.84, 0.86], tail: [0.90, 0.916, 0.935, 0.95],
      breathPer: 4.6, breathPhase: 3.3, blinkPer: 6.4, blinkOff: 4.1,
      earBase: 0.72, earFar: 0.98,
    },
  }),
});

// Feature tiers: 0 always (low / mini), 1 balanced, 2 high.  Miniature actors
// multiply the quality detail value by detailMul, so they normally draw tier 0–1.
/** Pure tier / stroke-weight plan for a detail value and bold multiplier. */
export function giltDetailPlan(detailK, bold) {
  const d = clamp01(Number.isFinite(+detailK) ? +detailK : 1);
  const b = Number.isFinite(+bold) && +bold > 0 ? clamp(+bold, 0.5, 3) : 1;
  return {
    detail: d,
    bold: b,
    level: d >= 0.9 ? 2 : d >= 0.62 ? 1 : 0,
    lineMul: b * (1 + (1 - d) * 0.22),
    lampScale: (1 + (b - 1) * 0.5) * 1.15,
  };
}

/** Slow, deterministic pearl twinkle; stays inside [0.72, 1] (never a strobe). */
export function giltDeerTwinkle(phase, t) {
  const p = Number.isFinite(+phase) ? +phase : 0;
  const s = Number.isFinite(+t) ? +t : 0;
  const frac = p - Math.floor(p);
  return 0.86 + 0.14 * Math.sin(s * (0.85 + frac * 0.55) + p * TAU);
}

/** Deterministic pose for a gilded deer style (pure; exported for tests). */
export function giltDeerPose(styleId, t) {
  const st = GILT_DEER_STYLES[styleId] || GILT_DEER_STYLES.stag;
  return deerPose(st.pose, Number.isFinite(+t) ? +t : 0);
}

// ── Rig geometry (all numbers are authored, in rig units) ───────────────────

const GILT_RIG = Object.freeze({
  shoulder: [-68, -285],
  headAnchor: [-143, -421],
  bodyPivot: [10, -226],
  tail: [129, -296],
});

const GILT_TORSO_PATH = [
  ["M", -90, -305],
  ["C", -72, -314, -46, -312, -24, -302],
  ["C", 0, -294, 26, -291, 52, -294],
  ["C", 76, -297, 96, -309, 115, -313],
  ["C", 131, -315, 143, -301, 145, -280],
  ["C", 147, -258, 137, -237, 118, -227],
  ["C", 104, -220, 91, -225, 82, -237],
  ["C", 73, -250, 59, -255, 43, -248],
  ["C", 24, -235, 4, -219, -20, -218],
  ["C", -48, -217, -74, -231, -96, -246],
  ["C", -108, -253, -122, -262, -127, -277],
  ["C", -132, -292, -120, -303, -103, -305],
  ["C", -99, -306, -94, -305, -90, -305],
];

const GILT_HEAD_PATH = [
  ["M", 12, -10],
  ["C", 8, -18, -2, -20, -12, -17],
  ["C", -24, -15, -35, -10, -44, -5],
  ["C", -52, -1, -59, 3, -65, 7],
  ["C", -69, 10, -69, 15, -64, 17],
  ["C", -59, 19, -54, 18, -49, 18],
  ["C", -40, 20, -28, 20, -17, 18],
  ["C", -6, 19, 5, 16, 12, 11],
  ["C", 17, 7, 18, 0, 12, -10],
];

const GILT_EAR_PATH = [
  ["M", 0, 4],
  ["C", -9, -4, -13, -17, -8, -30],
  ["C", -4, -40, 2, -43, 6, -37],
  ["C", 12, -27, 14, -13, 9, 2],
  ["C", 6, 6, 2, 6, 0, 4],
];

const GILT_EAR_INNER_PATH = [
  ["M", 0.5, -2],
  ["C", -4, -8, -7, -17, -3, -27],
  ["C", -1, -32, 2, -32, 3, -29],
  ["C", 7, -21, 8, -10, 5, -1],
  ["C", 3, 1, 1, 1, 0.5, -2],
];

const GILT_TAIL_PATH = [
  ["M", 0, 0],
  ["C", 10, -5, 19, 3, 19, 16],
  ["C", 19, 27, 12, 37, 4, 44],
  ["C", -3, 36, -6, 22, -4, 10],
  ["C", -3, 4, -1, 1, 0, 0],
];

const GILT_NECK_DEF = Object.freeze({
  pts: [[-68, -280], [-76, -311], [-88, -342], [-105, -371], [-125, -397], [-143, -421]],
  half: [38, 34, 29, 24, 19, 14.5],
});

const GILT_LEG_DEFS = Object.freeze({
  hindFar: Object.freeze({
    pts: [[82, -267], [74, -243], [64, -218], [68, -191], [82, -165], [94, -139], [92, -110], [85, -71], [80, -37], [80, -17]],
    half: [18, 17.5, 15, 11.5, 12, 11, 6.4, 4.8, 6.2, 4.8],
    hoofX: 79, far: true, joints: [[0.49, 2.8, 0], [0.84, 1.65, 2]],
  }),
  hindNear: Object.freeze({
    pts: [[100, -274], [90, -250], [77, -222], [83, -194], [99, -168], [112, -140], [111, -111], [104, -72], [98, -37], [98, -17]],
    half: [22, 21, 17.5, 13.5, 13.4, 12.2, 7.4, 5.2, 6.8, 5.2],
    hoofX: 97, far: false, joints: [[0.47, 3.7, 0], [0.84, 2.35, 1]],
  }),
  foreFar: Object.freeze({
    pts: [[-50, -268], [-51, -236], [-54, -199], [-55, -166], [-54, -137], [-51, -105], [-49, -68], [-49, -35], [-53, -17]],
    half: [17, 15.8, 12.5, 9.8, 11.4, 6.6, 4.6, 6.0, 4.6],
    hoofX: -54, far: true, joints: [[0.48, 2.6, 0], [0.83, 1.55, 2]],
  }),
  foreNear: Object.freeze({
    pts: [[-72, -270], [-75, -240], [-81, -203], [-87, -169], [-86, -139], [-82, -108], [-78, -70], [-76, -36], [-82, -18]],
    half: [22, 19.5, 14.5, 11.2, 12.8, 7.2, 5.0, 6.6, 5.0],
    hoofX: -90, far: false, joints: [[0.47, 3.45, 0], [0.84, 2.15, 1]],
  }),
});

const GILT_ANTLER_DEFS = Object.freeze({
  branches: [
    { pts: [[0, -13], [5, -27], [14, -43], [28, -58], [43, -72], [56, -88], [60, -102], [54, -114], [44, -121]], half: [6.8, 6.2, 5.5, 4.7, 4.2, 3.8, 3.3, 2.7, 2.0], tier: 0 },
    { pts: [[2, -20], [-11, -26], [-24, -34], [-34, -46], [-38, -59], [-36, -68]], half: [4.8, 4.3, 3.7, 3.1, 2.4, 1.7], tier: 0 },
    { pts: [[13, -41], [0, -49], [-14, -59], [-24, -73], [-27, -86], [-22, -96]], half: [4.1, 3.7, 3.2, 2.6, 2.1, 1.5], tier: 0 },
    { pts: [[27, -59], [17, -69], [10, -82], [9, -95], [14, -105], [21, -109]], half: [3.6, 3.2, 2.8, 2.3, 1.8, 1.3], tier: 0 },
    { pts: [[45, -75], [33, -85], [25, -98], [24, -111], [30, -121]], half: [3.6, 3.2, 2.8, 2.2, 1.5], tier: 0 },
    { pts: [[57, -90], [69, -97], [78, -109], [82, -122]], half: [3.3, 2.9, 2.4, 1.6], tier: 1 },
    { pts: [[52, -110], [59, -117], [63, -126]], half: [2.5, 2.0, 1.4], tier: 2 },
  ],
  nodes: [
    { x: 0, y: -15, r: 3.9, tier: 0, kind: "pearl" },
    { x: 14, y: -43, r: 2.9, tier: 0, kind: "gold" },
    { x: 28, y: -58, r: 2.85, tier: 1, kind: "pearl" },
    { x: 43, y: -72, r: 2.45, tier: 2, kind: "gold" },
    { x: 57, y: -89, r: 2.7, tier: 1, kind: "gold" },
    { x: 82, y: -122, r: 2.5, tier: 0, kind: "pearl" },
    { x: -36, y: -68, r: 2.25, tier: 2, kind: "pearl" },
    { x: -22, y: -96, r: 2.25, tier: 2, kind: "gold" },
    { x: 30, y: -121, r: 2.25, tier: 2, kind: "pearl" },
  ],
  farNodes: [
    { x: 0, y: -15, r: 3.0, tier: 0, kind: "gold" },
    { x: 14, y: -43, r: 2.0, tier: 2, kind: "pearl" },
    { x: 43, y: -72, r: 2.0, tier: 2, kind: "gold" },
  ],
});

// Structured torso wirework.  Ribs start at the dorsal ridge and curl into the
// belly; scrolls coil inside the shoulder and haunch; two long S-lines tie the
// regions together.  `tier` controls detail degradation, never random omission.
const GILT_TORSO_WIRES = [
  // ── tier 0: primary gold wirework, drawn at every quality ────────────────
  { pts: [[-78, -302], [-59, -289], [-47, -267], [-49, -247], [-60, -233], [-70, -238], [-71, -247]], w: 3.05, tone: "champagne", a: 0.98, tier: 0, hi: true, kind: "rib" },
  { pts: [[-30, -296], [-10, -285], [5, -264], [2, -242], [-6, -225], [-19, -221], [-26, -231]], w: 2.8, tone: "lightGold", a: 0.97, tier: 0, hi: true, kind: "rib" },
  { pts: [[27, -291], [45, -281], [58, -264], [54, -251], [43, -243], [34, -248]], w: 2.65, tone: "champagne", a: 0.95, tier: 0, hi: true, kind: "rib" },
  { pts: [[-105, -296], [-90, -299], [-75, -290], [-68, -274], [-72, -260], [-83, -251], [-95, -254], [-101, -264], [-95, -272], [-87, -268]], w: 3.0, tone: "champagne", a: 0.97, tier: 0, hi: true, kind: "shoulder" },
  { pts: [[122, -301], [104, -306], [85, -297], [75, -279], [74, -259], [85, -242], [102, -236], [115, -246]], w: 3.15, tone: "lightGold", a: 0.99, tier: 0, hi: true, kind: "haunch" },
  { pts: [[-118, -280], [-113, -264], [-102, -250], [-88, -243], [-76, -245]], w: 2.8, tone: "champagne", a: 0.94, tier: 0, hi: true, kind: "chest" },

  // ── tier 1: balanced adds secondary ribs, scroll coils, flank S-lines ────
  { pts: [[-54, -297], [-34, -287], [-21, -267], [-23, -245], [-34, -227], [-45, -232], [-45, -242]], w: 2.35, tone: "roseGold", a: 0.95, tier: 1, hi: true, kind: "rib" },
  { pts: [[-3, -289], [18, -279], [33, -262], [30, -248], [20, -234], [8, -236], [7, -246]], w: 2.25, tone: "roseGold", a: 0.92, tier: 1, hi: true, kind: "rib" },
  { pts: [[-93, -289], [-82, -284], [-77, -272], [-81, -262], [-89, -259], [-94, -265], [-90, -271]], w: 2.05, tone: "lightGold", a: 0.9, tier: 1, hi: false, kind: "shoulder" },
  { pts: [[120, -286], [110, -290], [97, -285], [89, -272], [90, -258], [100, -249], [111, -254], [112, -265]], w: 2.3, tone: "roseGold", a: 0.93, tier: 1, hi: true, kind: "haunch" },
  { pts: [[-102, -272], [-82, -279], [-59, -273], [-37, -261], [-17, -247], [3, -236], [22, -238], [35, -242]], w: 1.95, tone: "champagne", a: 0.86, tier: 1, hi: false, kind: "flank" },
  { pts: [[-84, -303], [-55, -302], [-24, -294], [4, -285], [32, -284], [58, -287], [84, -295], [110, -303]], w: 1.8, tone: "lightGold", a: 0.8, tier: 1, hi: false, kind: "dorsal" },
  { pts: [[-92, -249], [-69, -237], [-48, -228], [-30, -221], [-12, -221], [10, -226], [29, -236]], w: 1.85, tone: "roseGold", a: 0.85, tier: 1, hi: false, kind: "ventral" },
  { pts: [[112, -231], [103, -246], [99, -263], [106, -282], [120, -298]], w: 1.9, tone: "roseGold", a: 0.82, tier: 1, hi: false, kind: "haunch" },
  { pts: [[-122, -287], [-115, -270], [-103, -256], [-90, -249]], w: 2.0, tone: "champagne", a: 0.82, tier: 1, hi: false, kind: "chest" },

  // ── tier 2: high-detail echoes & inner curls ────────────────────────────
  { pts: [[-71, -299], [-55, -286], [-44, -267], [-47, -250], [-54, -241]], w: 1.55, tone: "roseGold", a: 0.8, tier: 2, hi: false, kind: "rib" },
  { pts: [[-23, -290], [-5, -280], [8, -263], [5, -245], [-1, -232]], w: 1.5, tone: "roseGold", a: 0.78, tier: 2, hi: false, kind: "rib" },
  { pts: [[110, -282], [103, -279], [99, -271], [102, -263], [109, -264], [111, -272]], w: 2.0, tone: "champagne", a: 0.95, tier: 2, hi: true, kind: "haunch" },
  { pts: [[-102, -279], [-92, -266], [-80, -256], [-72, -257]], w: 1.5, tone: "lightGold", a: 0.74, tier: 2, hi: false, kind: "shoulder" },
  { pts: [[62, -289], [76, -286], [90, -290], [101, -297]], w: 1.6, tone: "lightGold", a: 0.74, tier: 2, hi: false, kind: "filigree" },
  { pts: [[-110, -278], [-101, -270], [-92, -267], [-84, -269]], w: 1.45, tone: "lightGold", a: 0.72, tier: 2, hi: false, kind: "chest" },
];

const GILT_TORSO_NODES = [
  { x: -90, y: -273, r: 5.2, tier: 0, kind: "pearl" },
  { x: -120, y: -274, r: 3.8, tier: 0, kind: "gold" },
  { x: -60, y: -242, r: 2.7, tier: 0, kind: "gold" },
  { x: -8, y: -228, r: 3.2, tier: 0, kind: "pearl" },
  { x: 101, y: -256, r: 5.4, tier: 0, kind: "pearl" },
  { x: -30, y: -294, r: 3.0, tier: 1, kind: "pearl" },
  { x: -42, y: -230, r: 2.4, tier: 1, kind: "gold" },
  { x: 121, y: -298, r: 3.2, tier: 1, kind: "pearl" },
  { x: 45, y: -243, r: 2.7, tier: 1, kind: "pearl" },
  { x: 95, y: -305, r: 2.8, tier: 2, kind: "gold" },
  { x: 132, y: -267, r: 2.4, tier: 2, kind: "gold" },
  { x: -55, y: -294, r: 2.7, tier: 1, kind: "pearl" },
  { x: 22, y: -236, r: 2.6, tier: 1, kind: "gold" },
  { x: -100, y: -248, r: 2.5, tier: 2, kind: "pearl" },
].map((n, i) => ({ ...n, phase: nodePhase(i + 0.5, 0.9) }));

const GILT_NECK_NODE_DEFS = [
  { i: 4, side: "l", f: 0.15, r: 2.65, tier: 0, kind: "gold" },
  { i: 12, side: "l", f: 0.22, r: 2.75, tier: 1, kind: "pearl" },
  { i: 7, side: "r", f: 0.12, r: 2.35, tier: 0, kind: "pearl" },
  { i: 15, side: "r", f: 0.12, r: 2.45, tier: 1, kind: "gold" },
  { i: 19, side: "c", f: 0, r: 2.5, tier: 2, kind: "pearl" },
];

function mixP(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
}

function sampleRibbon(rib, f) {
  const n = rib.center.length - 1;
  const t = clamp01(f) * n;
  const i = Math.min(n - 1, Math.floor(t));
  const k = t - i;
  const at = (arr) => [lerp(arr[i][0], arr[i + 1][0], k), lerp(arr[i][1], arr[i + 1][1], k)];
  return {
    l: at(rib.left), c: at(rib.center), r: at(rib.right),
    w: lerp(rib.widths[i], rib.widths[i + 1], k),
  };
}

function sliceLine(pts, f0, f1) {
  const n = pts.length - 1;
  const a = Math.max(0, Math.round(clamp01(f0) * n));
  const b = Math.min(n, Math.round(clamp01(f1) * n));
  return pts.slice(a, b + 1);
}

const GILT_CACHE = (() => {
  const legs = {};
  for (const key of Object.keys(GILT_LEG_DEFS)) {
    const l = GILT_LEG_DEFS[key];
    legs[key] = { ...l, key, rib: ribbonOutline(l.pts, l.half, 4), topY: l.pts[0][1] };
  }
  const neck = ribbonOutline(GILT_NECK_DEF.pts, GILT_NECK_DEF.half, 4);
  const antler = GILT_ANTLER_DEFS.branches.map((b) => {
    const half = b.half.map((v) => v * 1.2);
    return { ...b, half, rib: ribbonOutline(b.pts, half, 4) };
  });
  return { legs, neck, antler };
})();

const GILT_NECK_WIRES = (() => {
  const rib = GILT_CACHE.neck;
  const C = rib.center;
  const L = rib.left;
  const R = rib.right;
  const defs = [
    { a: 2, span: 4, tier: 0, w: 2.0, tone: "champagne", alpha: 0.84, echoTier: 1 },
    { a: 6, span: 4, tier: 1, w: 1.7, tone: "roseGold", alpha: 0.78, echoTier: null },
    { a: 10, span: 3, tier: 0, w: 1.85, tone: "roseGold", alpha: 0.82, echoTier: 1 },
    { a: 14, span: 3, tier: 1, w: 1.7, tone: "champagne", alpha: 0.8, echoTier: null },
    { a: 17, span: 2, tier: 2, w: 1.45, tone: "lightGold", alpha: 0.74, echoTier: null },
  ];
  const out = [];
  for (const d of defs) {
    const a = d.a;
    const e = d.a + d.span;
    const mid = mixP(C[a + 2], C[Math.min(20, e + 1)], 0.22);
    const pts = [
      L[a],
      mid,
      R[e],
    ];
    out.push({ pts, w: d.w, tone: d.tone, a: d.alpha, tier: d.tier, hi: d.tier === 0 });
    if (d.echoTier != null) {
      const echo = [
        mixP(L[a], C[a], 0.24),
        mixP(C[a + 2], C[Math.min(20, e + 1)], 0.1),
        mixP(R[e], C[e], 0.22),
      ];
      out.push({ pts: echo, w: 1.0, tone: "lightGold", a: 0.46, tier: d.echoTier, hi: false });
    }
  }
  return out;
})();

const GILT_NECK_NODES = GILT_NECK_NODE_DEFS.map((d) => {
  const rib = GILT_CACHE.neck;
  const side = d.side === "l" ? rib.left : d.side === "r" ? rib.right : rib.center;
  const p = d.f ? mixP(side[d.i], rib.center[d.i], d.f) : side[d.i];
  return { x: p[0], y: p[1], r: d.r, tier: d.tier, kind: d.kind, phase: nodePhase(d.i + d.r, 2.1) };
});

const GILT_NECK_INNER_CREST = (() => {
  const rib = GILT_CACHE.neck;
  const out = [];
  for (let i = 1; i < rib.center.length - 1; i++) out.push(mixP(rib.left[i], rib.center[i], 0.3));
  return out;
})();

const GILT_TAIL_NODE = Object.freeze({ x: 5, y: 43, r: 2.2, tier: 2, kind: "pearl", phase: 0.61 });

const GILT_STROKE_ACCENT = Object.freeze([
  [-96, -303], [-78, -308], [-52, -307], [-26, -299], [-2, -290], [24, -286], [50, -289], [74, -293], [94, -303], [113, -308],
]);
const GILT_FOREHEAD_ACCENT = Object.freeze([
  [8, -15], [-8, -17], [-25, -13], [-41, -7], [-54, -1], [-63, 5],
]);

// ── Low-level drawing helpers ───────────────────────────────────────────────

function tracePathCmds(ctx, cmds) {
  ctx.beginPath();
  for (let i = 0; i < cmds.length; i++) {
    const c = cmds[i];
    if (c[0] === "M") ctx.moveTo(c[1], c[2]);
    else if (c[0] === "L") ctx.lineTo(c[1], c[2]);
    else if (c[0] === "C") ctx.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else if (c[0] === "Q") ctx.quadraticCurveTo(c[1], c[2], c[3], c[4]);
  }
  ctx.closePath();
}

/** Trace a smooth Catmull-Rom spline as cubic Béziers (no polyline facets). */
function traceSmooth(ctx, pts, closed) {
  const n = pts.length;
  if (!n) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (n === 2) {
    ctx.lineTo(pts[1][0], pts[1][1]);
    return;
  }
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const p0 = closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[closed ? (i + 1) % n : i + 1];
    const p3 = closed ? pts[(i + 2) % n] : pts[Math.min(n - 1, i + 2)];
    ctx.bezierCurveTo(
      p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6,
      p2[0], p2[1],
    );
  }
  if (closed) ctx.closePath();
}

function paintWire(ctx, pts, color, width, alpha, glowColor, glowAlpha, hiColor, hiAlpha) {
  if (alpha <= 0.004) return;
  if (glowAlpha > 0.004) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    traceSmooth(ctx, pts, false);
    ctx.strokeStyle = rgba(glowColor, glowAlpha);
    ctx.lineWidth = width * 3.8;
    ctx.stroke();
    ctx.restore();
  }
  traceSmooth(ctx, pts, false);
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = width;
  ctx.stroke();
  if (hiColor && hiAlpha > 0.004) {
    traceSmooth(ctx, pts, false);
    ctx.strokeStyle = rgba(hiColor, hiAlpha);
    ctx.lineWidth = Math.max(0.8, width * 0.38);
    ctx.stroke();
  }
}

function nodePhase(i, salt) {
  const x = Math.sin((i + 1) * 12.9898 + (salt || 0) * 78.233 + 3.17) * 43758.5453;
  return x - Math.floor(x);
}

/** One warm pearl / gold lamp bead: additive halo + crisp luminous core. */
function paintLamp(ctx, x, y, r, intensity, pal, kind, alphaScale) {
  if (!(r > 0.05) || intensity <= 0.02) return;
  const k = clamp01(intensity);
  const a = clamp01(alphaScale == null ? 1 : alphaScale) * k;
  if (a <= 0.015) return;
  ctx.save();
  // Soft additive halo (kept in Canvas2D; no shared bloom changes needed).
  ctx.globalCompositeOperation = "lighter";
  const R = r * 5.6 + 3.0;
  const halo = ctx.createRadialGradient(x, y, 0, x, y, R);
  halo.addColorStop(0, rgba(pal.candle, 0.6 * a));
  halo.addColorStop(0.26, rgba(pal.candle, 0.36 * a));
  halo.addColorStop(0.58, rgba(pal.roseGold, 0.14 * a));
  halo.addColorStop(1, rgba(pal.roseGold, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, TAU);
  ctx.fill();
  if (r >= 3.1) {
    // A restrained glint on the larger beads (only visible as a tiny sparkle).
    ctx.strokeStyle = rgba(pal.warmWhite, 0.28 * a);
    ctx.lineWidth = Math.max(0.7, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(x - R * 0.5, y);
    ctx.lineTo(x + R * 0.5, y);
    ctx.moveTo(x, y - R * 0.5);
    ctx.lineTo(x, y + R * 0.5);
    ctx.stroke();
  }
  ctx.restore();

  // Bead body (normal blend so the cream highlight stays opaque & jewel-like).
  ctx.save();
  const g = ctx.createRadialGradient(x - r * 0.34, y - r * 0.38, r * 0.06, x, y, r * 1.08);
  if (kind === "gold") {
    g.addColorStop(0, rgba(pal.warmWhite, 0.99 * a));
    g.addColorStop(0.36, rgba(pal.lightGold, 0.97 * a));
    g.addColorStop(0.72, rgba(pal.champagne, 0.93 * a));
    g.addColorStop(0.96, rgba(pal.antiqueGold, 0.88 * a));
    g.addColorStop(1, rgba(pal.bronze, 0.62 * a));
  } else {
    g.addColorStop(0, `rgba(255,254,246,${(0.99 * a).toFixed(3)})`);
    g.addColorStop(0.34, rgba(pal.warmWhite, 0.98 * a));
    g.addColorStop(0.7, rgba(pal.candle, 0.94 * a));
    g.addColorStop(0.95, rgba(pal.antiqueGold, 0.86 * a));
    g.addColorStop(1, rgba(pal.bronze, 0.6 * a));
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.08, 0, TAU);
  ctx.fill();
  if (r * 1.08 > 1.15) {
    ctx.strokeStyle = rgba(pal.deepBronze, 0.42 * a);
    ctx.lineWidth = Math.max(0.55, r * 0.26);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.1, 0.15, Math.PI * 1.15);
    ctx.stroke();
    ctx.fillStyle = rgba(pal.warmWhite, 0.9 * a);
    ctx.beginPath();
    ctx.arc(x - r * 0.28, y - r * 0.32, r * 0.3, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function paintLampList(ctx, nodes, tier, pal, style, plan, t, alphaMul) {
  const k = style.lampAlpha * (alphaMul == null ? 1 : alphaMul);
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.tier > tier) continue;
    const tw = giltDeerTwinkle(n.phase != null ? n.phase : nodePhase(i, 1.7), t);
    paintLamp(ctx, n.x, n.y, n.r * plan.lampScale, tw, pal, n.kind, k);
  }
}
// ── Slow pose sampling (the same calm window envelopes as the old fur rig) ───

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

// ── Legs and hooves ─────────────────────────────────────────────────────────

function paintHoof(ctx, leg, style, pal, plan) {
  const near = !leg.far;
  const lm = plan.lineMul;
  const la = style.lineAlpha * (near ? 1 : 0.66);
  const fa = style.fillAlpha * (near ? 1 : 0.68);
  ctx.save();
  ctx.translate(leg.hoofX, 0);
  ctx.scale(1.08, 1.04);
  ctx.beginPath();
  ctx.moveTo(-8, -16);
  ctx.lineTo(3.5, -16);
  ctx.bezierCurveTo(4.5, -11, 6.3, -6, 7.2, -1.8);
  ctx.quadraticCurveTo(7.9, 0.8, 4.6, 0.8);
  ctx.lineTo(-7, 0.8);
  ctx.quadraticCurveTo(-10.2, 0.8, -10.6, -2.6);
  ctx.lineTo(-11.2, -8.8);
  ctx.bezierCurveTo(-11.6, -13, -10.2, -16, -8, -16);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -16, 0, 1);
  g.addColorStop(0, rgba(pal.champagne, 0.95 * fa));
  g.addColorStop(0.32, rgba(pal.antiqueGold, 0.94 * fa));
  g.addColorStop(0.68, rgba(pal.warmAmber, 0.96 * fa));
  g.addColorStop(1, rgba(pal.darkAmber, 0.98 * fa));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.deepBronze, 0.94 * la);
  ctx.lineWidth = 4.8 * lm;
  ctx.stroke();
  ctx.strokeStyle = rgba(pal.lightGold, 0.96 * la);
  ctx.lineWidth = 2.15 * lm;
  ctx.stroke();
  // Coronet band, cleft and toe sheen.
  ctx.beginPath();
  ctx.moveTo(-8, -14.2);
  ctx.quadraticCurveTo(-2, -17.2, 3.8, -14.2);
  ctx.strokeStyle = rgba(pal.warmWhite, 0.9 * la);
  ctx.lineWidth = 1.65 * lm;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-2.2, -13.8);
  ctx.quadraticCurveTo(-3.6, -7, -4.2, -0.4);
  ctx.strokeStyle = rgba(pal.deepBronze, 0.84 * la);
  ctx.lineWidth = 1.55 * lm;
  ctx.stroke();
  if (near) {
    ctx.beginPath();
    ctx.moveTo(-8.6, -5.6);
    ctx.quadraticCurveTo(-6.4, -3.8, -4.6, -6.1);
    ctx.strokeStyle = rgba(pal.lightGold, 0.75 * la);
    ctx.lineWidth = 1.35 * lm;
    ctx.stroke();
  }
  ctx.restore();
}

function paintLeg(ctx, leg, style, pal, plan, t) {
  const near = !leg.far;
  const rib = leg.rib;
  const n = rib.center.length;
  const lm = plan.lineMul;
  const lvl = plan.level;
  const la = style.lineAlpha * (near ? 1 : 0.64);
  const fa = style.fillAlpha * (near ? 1 : 0.62);
  const topY = leg.topY;

  // Deep amber glass ribbon: lit shoulder/thigh tapering to darker lower leg.
  traceRibbon(ctx, rib);
  const fill = ctx.createLinearGradient(0, topY, 0, -4);
  fill.addColorStop(0, rgba(pal.warmAmber, 0.9 * fa));
  fill.addColorStop(0.38, rgba(pal.warmAmber, 0.8 * fa));
  fill.addColorStop(0.68, rgba(pal.bronze, 0.74 * fa));
  fill.addColorStop(1, rgba(pal.darkAmber, 0.86 * fa));
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.save();
  traceRibbon(ctx, rib);
  ctx.clip();

  // Warm lit muscle sheen on the leading half of the leg.
  traceSmooth(ctx, sliceLine(rib.center, 0.04, 0.95), false);
  ctx.strokeStyle = rgba(pal.roseGold, (near ? 0.22 : 0.1) * fa);
  ctx.lineWidth = Math.max(4.2, rib.widths[Math.floor(n * 0.32)] * 1.08);
  ctx.stroke();
  traceSmooth(ctx, sliceLine(rib.center, 0.05, 0.93), false);
  ctx.strokeStyle = rgba(pal.lightGold, (near ? 0.3 : 0.14) * fa);
  ctx.lineWidth = Math.max(2.2, rib.widths[Math.floor(n * 0.36)] * 0.5);
  ctx.stroke();

  // Sculpted joint caps at knee/hock and fetlock.
  for (let j = 0; j < leg.joints.length; j++) {
    const jd = leg.joints[j];
    if (jd[2] > lvl) continue;
    if (!near && jd[2] > 0) continue;
    const s = sampleRibbon(rib, jd[0]);
    const prev = sampleRibbon(rib, Math.max(0, jd[0] - 0.04)).c;
    const next = sampleRibbon(rib, Math.min(1, jd[0] + 0.04)).c;
    const ang = Math.atan2(next[1] - prev[1], next[0] - prev[0]) - Math.PI / 2;
    ctx.save();
    ctx.translate(s.c[0], s.c[1]);
    ctx.rotate(ang);
    const jg = ctx.createRadialGradient(-s.w * 0.2, -1.5, 1, 0, 0, s.w * 1.3);
    jg.addColorStop(0, rgba(pal.lightGold, 0.42 * la));
    jg.addColorStop(0.66, rgba(pal.roseGold, 0.18 * la));
    jg.addColorStop(1, rgba(pal.roseGold, 0));
    ctx.fillStyle = jg;
    ctx.beginPath();
    ctx.ellipse(0, 0, s.w * 1.24 + 1.2, s.w * 0.7 + 0.8, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(pal.lightGold, 0.88 * la);
    ctx.lineWidth = 1.9 * lm;
    ctx.beginPath();
    ctx.ellipse(0, 0, s.w * 0.98 + 0.9, s.w * 0.48 + 0.4, 0, Math.PI * 0.06, Math.PI * 0.94);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  const f0 = near ? 0.13 : 0.05;
  const leftEdge = sliceLine(rib.left, f0, 1);
  const rightEdge = sliceLine(rib.right, f0, 1);

  // Soft additive rim light around the leg.
  if (near) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    strokePolyline(ctx, leftEdge, rgba(pal.candle, 0.085 * la), 9 * lm);
    strokePolyline(ctx, rightEdge, rgba(pal.candle, 0.052 * la), 7 * lm);
    ctx.restore();
  }

  // Edge wires: bronze backing keeps them readable on bright snow; the inner
  // hot line gives the gold tube a rounded, lit rim.
  const edge = ctx.createLinearGradient(0, topY, 0, 0);
  edge.addColorStop(0, rgba(pal.roseGold, 0.98 * la));
  edge.addColorStop(0.3, rgba(pal.champagne, 1 * la));
  edge.addColorStop(0.72, rgba(pal.lightGold, 1 * la));
  edge.addColorStop(1, rgba(pal.champagne, 0.98 * la));
  strokePolyline(ctx, leftEdge, rgba(pal.deepBronze, 0.92 * la), (near ? 5.2 : 3.9) * lm);
  strokePolyline(ctx, leftEdge, edge, (near ? 3.35 : 2.25) * lm);
  strokePolyline(ctx, rightEdge, rgba(pal.deepBronze, 0.9 * la), (near ? 4.5 : 3.5) * lm);
  strokePolyline(ctx, rightEdge, edge, (near ? 2.75 : 2.0) * lm);
  if (near) {
    strokePolyline(ctx, leftEdge, rgba(pal.lightGold, 0.86 * la), 1.25 * lm);
    strokePolyline(ctx, rightEdge, rgba(pal.lightGold, 0.7 * la), 1.0 * lm);
  }

  if (near && lvl >= 1) {
    traceSmooth(ctx, sliceLine(rib.center, 0.11, 0.93), false);
    ctx.strokeStyle = rgba(pal.lightGold, 0.62 * la);
    ctx.lineWidth = 1.6 * lm;
    ctx.stroke();
  }

  // Clear joint lamps: knees/hocks on the near legs at every tier, fetlocks
  // from balanced quality up; far legs stay quiet except at high detail.
  for (let j = 0; j < leg.joints.length; j++) {
    const jd = leg.joints[j];
    if (jd[2] > lvl) continue;
    if (!near && jd[2] > 0) continue;
    if (!near && lvl < 2) continue;
    const s = sampleRibbon(rib, jd[0]);
    const tw = giltDeerTwinkle(nodePhase(j + 1, leg.far ? 2.3 : 3.1), t);
    paintLamp(ctx, s.c[0], s.c[1], jd[1] * plan.lampScale, tw, pal, jd[2] === 0 ? "pearl" : "gold", la * (near ? 1 : 0.82));
  }

  paintHoof(ctx, leg, style, pal, plan);
}

// ── Tail ────────────────────────────────────────────────────────────────────

function paintTail(ctx, style, pal, p, plan, t) {
  const lm = plan.lineMul;
  const la = style.lineAlpha;
  const fa = style.fillAlpha;
  ctx.save();
  ctx.translate(GILT_RIG.tail[0], GILT_RIG.tail[1]);
  ctx.rotate(-0.27 - p.tail * 0.46 + p.sway * 0.022);
  ctx.scale(0.82, 0.82);
  tracePathCmds(ctx, GILT_TAIL_PATH);
  const g = ctx.createLinearGradient(0, 0, 10, 44);
  g.addColorStop(0, rgba(pal.warmAmber, 0.9 * fa));
  g.addColorStop(0.5, rgba(pal.bronze, 0.84 * fa));
  g.addColorStop(1, rgba(pal.lightGold, 0.78 * fa));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.deepBronze, 0.92 * la);
  ctx.lineWidth = 4.8 * lm;
  ctx.stroke();
  const lg = ctx.createLinearGradient(0, 0, 6, 44);
  lg.addColorStop(0, rgba(pal.roseGold, 0.99 * la));
  lg.addColorStop(1, rgba(pal.lightGold, 1 * la));
  ctx.strokeStyle = lg;
  ctx.lineWidth = 2.85 * lm;
  ctx.stroke();
  ctx.strokeStyle = rgba(pal.lightGold, 0.84 * la);
  ctx.lineWidth = 1.15 * lm;
  ctx.stroke();
  paintWire(ctx, [[2, 8], [5, 19], [3, 33]], pal.lightGold, 1.45 * lm, 0.8 * la, pal.candle, 0.08 * la);
  if (GILT_TAIL_NODE.tier <= plan.level) {
    paintLamp(ctx, GILT_TAIL_NODE.x, GILT_TAIL_NODE.y, GILT_TAIL_NODE.r * plan.lampScale, giltDeerTwinkle(GILT_TAIL_NODE.phase, t), pal, GILT_TAIL_NODE.kind, style.lampAlpha);
  }
  ctx.restore();
}

// ── Torso: amber glass, rib cage wirework, scrolls, contour and lamps ────────

function paintTorso(ctx, style, pal, plan, t) {
  const lm = plan.lineMul;
  const la = style.lineAlpha;
  const fa = style.fillAlpha;
  const lvl = plan.level;

  // Deep translucent amber glass: opaque enough to hold a dark warm volume
  // against moonlit snow, while light washes still read as lit glass.
  tracePathCmds(ctx, GILT_TORSO_PATH);
  const g = ctx.createLinearGradient(0, -316, 0, -216);
  g.addColorStop(0, rgba(pal.warmAmber, 0.88 * fa));
  g.addColorStop(0.28, rgba(pal.bronze, 0.82 * fa));
  g.addColorStop(0.6, rgba(pal.warmAmber, 0.82 * fa));
  g.addColorStop(0.84, rgba(pal.darkAmber, 0.8 * fa));
  g.addColorStop(1, rgba(pal.darkAmber, 0.7 * fa));
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  tracePathCmds(ctx, GILT_TORSO_PATH);
  ctx.clip();

  // Volumetric washes: lit back & chest, warm haunch, shaded belly.
  softEllipse(ctx, 2, -301, 118, 23, [0, rgba(pal.lightGold, 0.3 * fa), 0.52, rgba(pal.roseGold, 0.11 * fa), 1, rgba(pal.roseGold, 0)]);
  softEllipse(ctx, -88, -278, 50, 46, [0, rgba(pal.lightGold, 0.26 * fa), 0.5, rgba(pal.roseGold, 0.1 * fa), 1, rgba(pal.roseGold, 0)]);
  softEllipse(ctx, 102, -270, 48, 46, [0, rgba(pal.roseGold, 0.26 * fa), 0.52, rgba(pal.lightGold, 0.1 * fa), 1, rgba(pal.roseGold, 0)]);
  softEllipse(ctx, 20, -260, 70, 22, [0, rgba(pal.champagne, 0.12 * fa), 1, rgba(pal.champagne, 0)]);
  const sh = ctx.createLinearGradient(0, -251, 0, -217);
  sh.addColorStop(0, rgba(pal.darkAmber, 0));
  sh.addColorStop(1, rgba(pal.darkAmber, 0.46 * fa));
  ctx.fillStyle = sh;
  ctx.fillRect(-150, -253, 310, 44);

  // Authored wirework (clipped to the silhouette). Primary wires are thick,
  // bright, softly self-lit and carry a hot inner highlight; secondary wires
  // stay slimmer and rosier for hierarchy.
  for (let i = 0; i < GILT_TORSO_WIRES.length; i++) {
    const s = GILT_TORSO_WIRES[i];
    if (s.tier > lvl) continue;
    const ww = Math.min(3.3, s.w * 1.08);
    const wa = Math.min(1, s.a * 1.03);
    const glow = s.hi ? (s.tier === 0 ? 0.18 : 0.12) * la : 0;
    const hiA = s.w >= 2.2 ? wa * la * 0.86 : wa * la * 0.42;
    paintWire(ctx, s.pts, pal[s.tone], ww * lm, wa * la, pal.candle, glow, pal.lightGold, hiA);
  }
  ctx.restore();

  // Layered contour: wide additive halo → deep bronze backing → gold gradient
  // → fine light-gold core. The bronze backing guarantees contrast on snow.
  ctx.save();
  tracePathCmds(ctx, GILT_TORSO_PATH);
  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = rgba(pal.candle, 0.105 * la);
  ctx.lineWidth = 14 * lm;
  ctx.stroke();
  ctx.strokeStyle = rgba(pal.candle, 0.065 * la);
  ctx.lineWidth = 6.5 * lm;
  ctx.stroke();
  ctx.restore();

  tracePathCmds(ctx, GILT_TORSO_PATH);
  ctx.strokeStyle = rgba(pal.deepBronze, 0.94 * la);
  ctx.lineWidth = 6.1 * lm;
  ctx.stroke();
  const cg = ctx.createLinearGradient(-130, 0, 149, 0);
  cg.addColorStop(0, rgba(pal.roseGold, 0.98 * la));
  cg.addColorStop(0.22, rgba(pal.champagne, 1 * la));
  cg.addColorStop(0.46, rgba(pal.antiqueGold, 0.98 * la));
  cg.addColorStop(0.69, rgba(pal.lightGold, 1 * la));
  cg.addColorStop(0.86, rgba(pal.roseGold, 0.98 * la));
  cg.addColorStop(1, rgba(pal.champagne, 0.98 * la));
  tracePathCmds(ctx, GILT_TORSO_PATH);
  ctx.strokeStyle = cg;
  ctx.lineWidth = 4.15 * lm;
  ctx.stroke();
  tracePathCmds(ctx, GILT_TORSO_PATH);
  ctx.strokeStyle = rgba(pal.lightGold, 0.86 * la);
  ctx.lineWidth = 1.55 * lm;
  ctx.stroke();

  // Dorsal light-catching wire and tiny hot glints along the shoulder / croup.
  paintWire(ctx, GILT_STROKE_ACCENT, pal.lightGold, 2.25 * lm, 0.96 * la, pal.candle, 0.17 * la, pal.warmWhite, 0.72 * la);

  paintLampList(ctx, GILT_TORSO_NODES, lvl, pal, style, plan, t, 1);
}

// ── Neck: swagged drapery wires, crest & throat, amber glass ────────────────

function paintNeck(ctx, style, pal, plan, t) {
  const rib = GILT_CACHE.neck;
  const lm = plan.lineMul;
  const la = style.lineAlpha;
  const fa = style.fillAlpha;
  const lvl = plan.level;

  traceRibbon(ctx, rib);
  const g = ctx.createLinearGradient(-58, -280, -150, -430);
  g.addColorStop(0, rgba(pal.warmAmber, 0.9 * fa));
  g.addColorStop(0.42, rgba(pal.bronze, 0.84 * fa));
  g.addColorStop(0.76, rgba(pal.warmAmber, 0.82 * fa));
  g.addColorStop(1, rgba(pal.darkAmber, 0.72 * fa));
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  traceRibbon(ctx, rib);
  ctx.clip();
  softEllipse(ctx, -99, -346, 25, 48, [0, rgba(pal.lightGold, 0.27 * fa), 0.52, rgba(pal.roseGold, 0.1 * fa), 1, rgba(pal.roseGold, 0)]);
  softEllipse(ctx, -134, -407, 18, 31, [0, rgba(pal.lightGold, 0.22 * fa), 0.6, rgba(pal.champagne, 0.06 * fa), 1, rgba(pal.champagne, 0)]);
  softEllipse(ctx, -82, -300, 38, 30, [0, rgba(pal.darkAmber, 0.32 * fa), 1, rgba(pal.darkAmber, 0)]);
  for (let i = 0; i < GILT_NECK_WIRES.length; i++) {
    const w = GILT_NECK_WIRES[i];
    if (w.tier > lvl) continue;
    const ww = Math.min(2.95, w.w * 1.24);
    const wa = Math.min(1, w.a * 1.06);
    const glow = w.hi ? (w.tier === 0 ? 0.155 : 0.1) : 0;
    paintWire(ctx, w.pts, pal[w.tone], ww * lm, wa * la, pal.candle, glow, pal.lightGold, ww >= 2 ? wa * la * 0.82 : wa * la * 0.42);
  }
  if (lvl >= 1) {
    paintWire(ctx, rib.center.slice(2, 19), pal.champagne, 1.45 * lm, 0.54 * la, pal.candle, 0.06 * la, pal.lightGold, 0.3 * la);
    paintWire(ctx, GILT_NECK_INNER_CREST.slice(1, 17), pal.lightGold, 1.5 * lm, 0.7 * la, pal.candle, 0.09 * la, pal.warmWhite, 0.42 * la);
  }
  ctx.restore();

  const crestG = ctx.createLinearGradient(-38, -302, -158, -450);
  crestG.addColorStop(0, rgba(pal.roseGold, 0.98 * la));
  crestG.addColorStop(0.35, rgba(pal.champagne, 1 * la));
  crestG.addColorStop(0.72, rgba(pal.lightGold, 1 * la));
  crestG.addColorStop(1, rgba(pal.champagne, 1 * la));
  const throatG = ctx.createLinearGradient(-104, -280, -160, -432);
  throatG.addColorStop(0, rgba(pal.antiqueGold, 0.92 * la));
  throatG.addColorStop(0.34, rgba(pal.roseGold, 0.97 * la));
  throatG.addColorStop(0.75, rgba(pal.champagne, 0.98 * la));
  throatG.addColorStop(1, rgba(pal.lightGold, 1 * la));

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  strokePolyline(ctx, rib.left, rgba(pal.candle, 0.095 * la), 13 * lm);
  strokePolyline(ctx, rib.left, rgba(pal.candle, 0.06 * la), 6 * lm);
  strokePolyline(ctx, rib.right, rgba(pal.candle, 0.065 * la), 9.5 * lm);
  ctx.restore();

  // Crest wire (back of neck) — slightly thicker than the throat wire.
  strokePolyline(ctx, rib.left, rgba(pal.deepBronze, 0.94 * la), 5.8 * lm);
  strokePolyline(ctx, rib.left, crestG, 3.95 * lm);
  strokePolyline(ctx, rib.left, rgba(pal.lightGold, 0.9 * la), 1.45 * lm);
  // Throat wire.
  strokePolyline(ctx, rib.right, rgba(pal.deepBronze, 0.9 * la), 4.9 * lm);
  strokePolyline(ctx, rib.right, throatG, 3.2 * lm);
  strokePolyline(ctx, rib.right, rgba(pal.lightGold, 0.8 * la), 1.15 * lm);

  paintLampList(ctx, GILT_NECK_NODES, lvl, pal, style, plan, t, 1);
}

// ── Berry satin collar & bow (C94C64 family, small and jewel-like) ──────────

function traceBowTail(ctx, dir, len) {
  // dir=+1 → right tail, dir=-1 → left tail.  len 0..1 trims the tail for the
  // doe's quieter band-knot.
  const l = len == null ? 1 : len;
  ctx.beginPath();
  ctx.moveTo(-1.2, 2.2);
  ctx.bezierCurveTo(-5.6, 9 * l, -11, 17 * l, -19.5, 26.5 * l);
  ctx.lineTo(-11, 31.6 * l);
  ctx.bezierCurveTo(-5.8, 22 * l, -0.8, 11.5 * l, 3.4, 2.8);
  ctx.quadraticCurveTo(1.2, 1, -1.2, 2.2);
  ctx.closePath();
}

function traceBowLoop(ctx) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(5.6, -11.5, 19.5, -17.2, 29.5, -11.2);
  ctx.bezierCurveTo(36.4, -6.6, 34.4, 3.2, 24.2, 6.4);
  ctx.bezierCurveTo(15.4, 8.8, 5.6, 4.4, 0, 0);
  ctx.closePath();
}

function paintBow(ctx, x, y, rot, scale, pal, alpha, lineMul, plan, t, lampK) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scale, scale);

  // Hanging satin tails behind the loops.
  traceBowTail(ctx, -1, 1);
  let tg = ctx.createLinearGradient(-10, 2, -18, 31);
  tg.addColorStop(0, rgba(pal.berry, 1));
  tg.addColorStop(0.48, rgba(pal.berry, 0.99));
  tg.addColorStop(0.8, rgba(pal.berryDark, 0.99));
  tg.addColorStop(1, rgba(pal.berryDeep, 0.99));
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.berryDeep, 0.7 * alpha);
  ctx.lineWidth = 1.2 * lineMul;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-3.4, 4.5);
  ctx.quadraticCurveTo(-7.8, 12, -14.6, 23.4);
  ctx.strokeStyle = rgba(pal.berryLight, 0.55 * alpha);
  ctx.lineWidth = 1.05 * lineMul;
  ctx.stroke();

  ctx.save();
  ctx.scale(-1, 1);
  ctx.rotate(-0.07);
  traceBowTail(ctx, 1, 0.93);
  ctx.restore();
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.berryDeep, 0.7 * alpha);
  ctx.lineWidth = 1.2 * lineMul;
  ctx.stroke();
  ctx.save();
  ctx.scale(-1, 1);
  ctx.rotate(-0.07);
  ctx.beginPath();
  ctx.moveTo(-3.6, 4.5);
  ctx.quadraticCurveTo(-8.2, 11.6, -14.2, 22);
  ctx.restore();
  ctx.strokeStyle = rgba(pal.berryLight, 0.48 * alpha);
  ctx.lineWidth = 1.05 * lineMul;
  ctx.stroke();

  // Left loop (mirrored right loop), slightly tilted like tied satin.
  ctx.save();
  ctx.rotate(-0.05);
  ctx.scale(-1, -0.93);
  traceBowLoop(ctx);
  let lg = ctx.createLinearGradient(7, -14, 25, 8);
  lg.addColorStop(0, rgba(pal.berryLight, 0.98));
  lg.addColorStop(0.24, rgba(pal.berry, 1));
  lg.addColorStop(0.64, rgba(pal.berry, 1));
  lg.addColorStop(0.9, rgba(pal.berryDark, 1));
  lg.addColorStop(1, rgba(pal.berryDeep, 0.98));
  ctx.fillStyle = lg;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.berryDeep, 0.68 * alpha);
  ctx.lineWidth = 1.15 * lineMul;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(4, -1.5);
  ctx.bezierCurveTo(9.5, -5.2, 17, -7.8, 26, -5.2);
  ctx.strokeStyle = rgba(pal.berryDeep, 0.62 * alpha);
  ctx.lineWidth = 1.5 * lineMul;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(27, -11.4);
  ctx.bezierCurveTo(22.5, -14.7, 15.8, -14.2, 11.5, -11.2);
  ctx.strokeStyle = rgba(pal.berryLight, 0.78 * alpha);
  ctx.lineWidth = 1.35 * lineMul;
  ctx.stroke();
  ctx.restore();

  // Right loop — lit top front, shaded inner curl.
  ctx.save();
  ctx.rotate(0.045);
  traceBowLoop(ctx);
  lg = ctx.createLinearGradient(26, -13, 7, 7);
  lg.addColorStop(0, rgba(pal.berryLight, 1));
  lg.addColorStop(0.24, rgba(pal.berry, 1));
  lg.addColorStop(0.68, rgba(pal.berry, 1));
  lg.addColorStop(0.92, rgba(pal.berryDark, 1));
  lg.addColorStop(1, rgba(pal.berryDeep, 0.98));
  ctx.fillStyle = lg;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.berryDeep, 0.68 * alpha);
  ctx.lineWidth = 1.15 * lineMul;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(4.2, -1.5);
  ctx.bezierCurveTo(10, -5.4, 18, -8.2, 26, -5.6);
  ctx.strokeStyle = rgba(pal.berryDeep, 0.64 * alpha);
  ctx.lineWidth = 1.5 * lineMul;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(27, -10.8);
  ctx.bezierCurveTo(22, -14.6, 15.2, -13.6, 10.5, -10.6);
  ctx.strokeStyle = rgba(pal.berryLight, 0.74 * alpha);
  ctx.lineWidth = 1.3 * lineMul;
  ctx.stroke();
  ctx.restore();

  // Knot: berry satin pinch + tiny warm-gold pin.
  ctx.beginPath();
  ctx.ellipse(0, -0.7, 6.2, 7.5, -0.08, 0, TAU);
  const kg = ctx.createLinearGradient(-4.5, -7.5, 4.2, 6.5);
  kg.addColorStop(0, rgba(pal.berryLight, 0.98));
  kg.addColorStop(0.3, rgba(pal.berry, 1));
  kg.addColorStop(0.72, rgba(pal.berry, 1));
  kg.addColorStop(1, rgba(pal.berryDark, 1));
  ctx.fillStyle = kg;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.berryDeep, 0.72 * alpha);
  ctx.lineWidth = 1.25 * lineMul;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-3.3, 0.4);
  ctx.quadraticCurveTo(0, 2.8, 3.3, 0.2);
  ctx.strokeStyle = rgba(pal.berryDeep, 0.62 * alpha);
  ctx.lineWidth = 1.2 * lineMul;
  ctx.stroke();
  ctx.restore();

  // Pin is drawn in the parent (unscaled) frame so its halo is round.
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const pinX = x + (-0.5 * cos - (-1.3) * sin) * scale;
  const pinY = y + (-0.5 * sin + (-1.3) * cos) * scale;
  paintLamp(ctx, pinX, pinY, 1.72, giltDeerTwinkle(0.42, t), pal, "gold", lampK);
}

function paintBandKnot(ctx, x, y, scale, pal, alpha, lineMul, plan, t, lampK) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.16);
  ctx.scale(scale * 0.92, scale * 0.92);
  traceBowTail(ctx, -1, 0.7);
  let tg = ctx.createLinearGradient(-8, 2, -14, 24);
  tg.addColorStop(0, rgba(pal.berryDark, 0.95));
  tg.addColorStop(1, rgba(pal.berryDeep, 0.95));
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.berryDeep, 0.8 * alpha);
  ctx.lineWidth = 1.2 * lineMul;
  ctx.stroke();
  ctx.save();
  ctx.scale(-1, 1);
  ctx.rotate(-0.08);
  traceBowTail(ctx, 1, 0.62);
  ctx.restore();
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.berryDeep, 0.8 * alpha);
  ctx.lineWidth = 1.2 * lineMul;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-4.8, 1.4);
  ctx.quadraticCurveTo(0, 4.6, 4.8, 1.2);
  ctx.quadraticCurveTo(3, -3.4, 0, -3.8);
  ctx.quadraticCurveTo(-3, -3.4, -4.8, 1.4);
  ctx.closePath();
  const kg = ctx.createLinearGradient(-4, -3.6, 4, 4);
  kg.addColorStop(0, rgba(pal.berry, 0.98));
  kg.addColorStop(0.55, rgba(pal.berryDark, 1));
  kg.addColorStop(1, rgba(pal.berryDeep, 1));
  ctx.fillStyle = kg;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.berryDeep, 0.8 * alpha);
  ctx.lineWidth = 1.15 * lineMul;
  ctx.stroke();
  ctx.restore();
  paintLamp(ctx, x + 0.3, y + 0.4, 1.45, giltDeerTwinkle(0.42, t), pal, "gold", lampK);
}

function paintCollarBow(ctx, style, pal, p, plan, t) {
  const ribbon = style.ribbon;
  if (!ribbon || ribbon.type === "none" || !(ribbon.scale > 0)) return;
  const rib = GILT_CACHE.neck;
  const A = sampleRibbon(rib, 0.439);
  const B = sampleRibbon(rib, 0.561);
  const lm = plan.lineMul;
  const la = style.lineAlpha;
  const lvl = plan.level;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(A.l[0], A.l[1]);
  ctx.lineTo(B.l[0], B.l[1]);
  ctx.lineTo(B.r[0], B.r[1]);
  ctx.lineTo(A.r[0], A.r[1]);
  ctx.closePath();
  const bandG = ctx.createLinearGradient(A.l[0], A.l[1], B.r[0], B.r[1]);
  bandG.addColorStop(0, rgba(pal.berryLight, 0.98 * la + 0.02));
  bandG.addColorStop(0.26, rgba(pal.berry, 1));
  bandG.addColorStop(0.68, rgba(pal.berry, 1));
  bandG.addColorStop(0.92, rgba(pal.berryDark, 1));
  bandG.addColorStop(1, rgba(pal.berryDeep, 1));
  ctx.fillStyle = bandG;
  ctx.fill();

  // Thin gold piping on both collar edges.
  ctx.strokeStyle = rgba(pal.lightGold, 0.6 * la);
  ctx.lineWidth = 1.05 * lm;
  ctx.beginPath();
  ctx.moveTo(A.l[0], A.l[1]);
  ctx.lineTo(B.l[0], B.l[1]);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(A.r[0], A.r[1]);
  ctx.lineTo(B.r[0], B.r[1]);
  ctx.stroke();

  // Satin specular & deep underside crease.
  const hlA = mixP(A.l, A.r, 0.16);
  const hlB = mixP(B.l, B.r, 0.26);
  ctx.strokeStyle = rgba(pal.warmWhite, 0.72 * la);
  ctx.lineWidth = 2.2 * lm;
  ctx.beginPath();
  ctx.moveTo(hlA[0], hlA[1]);
  ctx.lineTo(hlB[0], hlB[1]);
  ctx.stroke();
  const edgeM = mixP(A.r, B.r, 0.55);
  ctx.strokeStyle = rgba(pal.berryDeep, 0.8);
  ctx.lineWidth = 1.55 * lm;
  ctx.beginPath();
  ctx.moveTo(A.r[0], A.r[1]);
  ctx.lineTo(edgeM[0], edgeM[1]);
  ctx.stroke();

  if (lvl >= 1) {
    const sA = mixP(A.l, A.r, 0.14);
    paintLamp(ctx, sA[0], sA[1], 1.35 * plan.lampScale, giltDeerTwinkle(0.27, t), pal, "gold", style.lampAlpha);
    if (ribbon.type === "bow") {
      const sB = mixP(B.l, B.r, 0.86);
      paintLamp(ctx, sB[0], sB[1], 1.3 * plan.lampScale, giltDeerTwinkle(0.53, t), pal, "pearl", style.lampAlpha);
    }
  }

  const ax = lerp(A.l[0], A.r[0], 0.36) + 1.5;
  const ay = lerp(A.l[1], A.r[1], 0.36) + 2.5;
  if (ribbon.type === "bow") {
    paintBow(ctx, ax, ay, -0.2 + p.sway * 0.018, ribbon.scale, pal, la, lm, plan, t, style.lampAlpha);
  } else {
    paintBandKnot(ctx, ax, ay, ribbon.scale, pal, la, lm, plan, t, style.lampAlpha);
  }
  ctx.restore();
}

// ── Antlers: tapering rounded gold branches, forks & crown ──────────────────

function paintAntlerLayer(ctx, style, pal, plan, t, base, scale, rot, far) {
  const lm = plan.lineMul;
  const lvl = plan.level;
  const la = style.lineAlpha * (far ? 0.68 : 1);
  const fa = style.fillAlpha * (far ? 0.78 : 1);
  const branches = GILT_CACHE.antler;

  ctx.save();
  ctx.translate(base[0], base[1]);
  ctx.rotate(rot);
  ctx.scale(scale, scale);

  // Soft additive halo behind the beam.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < branches.length; i++) {
      const b = branches[i];
      if (b.tier > lvl) continue;
      if (pass === 0) strokePolyline(ctx, b.rib.center, rgba(pal.candle, (far ? 0.045 : 0.085) * la), 15 * lm);
      else strokePolyline(ctx, b.rib.center, rgba(pal.candle, (far ? 0.04 : 0.065) * la), 6.5 * lm);
    }
  }
  ctx.restore();

  const ag = ctx.createLinearGradient(-38, 0, 82, -128);
  ag.addColorStop(0, rgba(pal.antiqueGold, 0.98 * la));
  ag.addColorStop(0.28, rgba(pal.champagne, 1 * la));
  ag.addColorStop(0.62, rgba(pal.roseGold, 0.98 * la));
  ag.addColorStop(1, rgba(pal.lightGold, 1 * la));

  for (let i = 0; i < branches.length; i++) {
    const b = branches[i];
    if (b.tier > lvl) continue;
    const rib = b.rib;
    let sl = 0;
    let sr = 0;
    for (let k = 0; k < rib.left.length; k++) {
      sl += rib.left[k][0] + rib.left[k][1];
      sr += rib.right[k][0] + rib.right[k][1];
    }
    const lit = sl <= sr ? rib.left : rib.right;
    const dark = lit === rib.left ? rib.right : rib.left;

    // Deep bronze backing makes each branch read as a solid carved-gold form.
    traceRibbon(ctx, rib);
    ctx.fillStyle = rgba(pal.deepBronze, 0.94 * la);
    ctx.fill();
    ctx.strokeStyle = rgba(pal.deepBronze, 0.85 * la);
    ctx.lineWidth = 3.0 * lm;
    ctx.stroke();

    // Slightly inset golden body leaves a thin dark border on both sides.
    ctx.save();
    ctx.translate(0, -0.5);
    traceRibbon(ctx, rib);
    ctx.fillStyle = ag;
    ctx.fill();
    ctx.restore();

    // Rounded tip cap (never a sharp point).
    const last = rib.center.length - 1;
    const tipC = rib.center[last];
    const tipR = b.half[b.half.length - 1] * 0.95;
    ctx.fillStyle = rgba(pal.deepBronze, 0.94 * la);
    ctx.beginPath();
    ctx.arc(tipC[0], tipC[1], tipR + 0.6 * lm, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(pal.lightGold, 0.98 * la);
    ctx.beginPath();
    ctx.arc(tipC[0], tipC[1], tipR, 0, TAU);
    ctx.fill();

    // Dark underside and bright bevel along the light-facing edge.
    strokePolyline(ctx, dark, rgba(pal.deepBronze, 0.78 * la), 1.85 * lm);
    const high = [];
    for (let k = 1; k < rib.center.length - 1; k++) high.push(mixP(lit[k], rib.center[k], 0.24));
    traceSmooth(ctx, high, false);
    ctx.strokeStyle = rgba(pal.warmWhite, (far ? 0.55 : 0.9) * la);
    ctx.lineWidth = 1.75 * lm;
    ctx.stroke();
    if (lvl >= 1) {
      traceSmooth(ctx, rib.center.slice(2, rib.center.length - 2), false);
      ctx.strokeStyle = rgba(pal.lightGold, 0.7 * la);
      ctx.lineWidth = 1.05 * lm;
      ctx.stroke();
    }
  }

  // Pedicle coronet ring.
  ctx.beginPath();
  ctx.ellipse(0, -10.5, 8.6, 4.8, -0.12, 0, TAU);
  ctx.fillStyle = rgba(pal.warmAmber, 0.9 * fa);
  ctx.fill();
  ctx.strokeStyle = rgba(pal.deepBronze, 0.88 * la);
  ctx.lineWidth = 3.4 * lm;
  ctx.stroke();
  ctx.strokeStyle = rgba(pal.lightGold, 0.96 * la);
  ctx.lineWidth = 1.8 * lm;
  ctx.stroke();

  const nodes = far ? GILT_ANTLER_DEFS.farNodes : GILT_ANTLER_DEFS.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.tier > lvl) continue;
    if (far && n.tier > 0 && lvl < 2) continue;
    paintLamp(ctx, n.x, n.y, n.r * plan.lampScale, giltDeerTwinkle(nodePhase(i, far ? 5.1 : 4.3), t), pal, n.kind, style.lampAlpha * la);
  }
  ctx.restore();
}

// ── Ears ────────────────────────────────────────────────────────────────────

function paintEar(ctx, style, pal, plan, t, bx, by, rot, scale, near, phase) {
  const lm = plan.lineMul;
  const lvl = plan.level;
  const la = style.lineAlpha * (near ? 1 : 0.64);
  const fa = style.fillAlpha * (near ? 1 : 0.72);
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(rot);
  ctx.scale(scale, scale);

  tracePathCmds(ctx, GILT_EAR_PATH);
  const g = ctx.createLinearGradient(-8, -44, 8, 3);
  g.addColorStop(0, rgba(pal.warmAmber, 0.9 * fa));
  g.addColorStop(0.5, rgba(pal.bronze, 0.84 * fa));
  g.addColorStop(1, rgba(pal.darkAmber, 0.82 * fa));
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  tracePathCmds(ctx, GILT_EAR_PATH);
  ctx.clip();
  tracePathCmds(ctx, GILT_EAR_INNER_PATH);
  ctx.fillStyle = rgba(pal.roseGold, near ? 0.4 * fa : 0.2 * fa);
  ctx.fill();
  if (near) softEllipse(ctx, 1, -18, 7, 15, [0, rgba(pal.lightGold, 0.26 * fa), 1, rgba(pal.lightGold, 0)]);
  ctx.restore();

  tracePathCmds(ctx, GILT_EAR_PATH);
  ctx.strokeStyle = rgba(pal.deepBronze, 0.93 * la);
  ctx.lineWidth = 4.6 * lm;
  ctx.stroke();
  const og = ctx.createLinearGradient(-6, -44, 6, 4);
  og.addColorStop(0, rgba(pal.lightGold, 1 * la));
  og.addColorStop(0.5, rgba(pal.champagne, 0.98 * la));
  og.addColorStop(1, rgba(pal.roseGold, 0.95 * la));
  tracePathCmds(ctx, GILT_EAR_PATH);
  ctx.strokeStyle = og;
  ctx.lineWidth = 2.8 * lm;
  ctx.stroke();

  paintWire(ctx, [[1, -3], [2, -17], [2, -33]], pal.lightGold, 1.75 * lm, 0.9 * la, pal.candle, 0.1 * la, pal.warmWhite, 0.55 * la);
  if (lvl >= 1) {
    paintWire(ctx, [[2, -11], [-2.8, -18], [-2.6, -25]], pal.roseGold, 1.3 * lm, 0.78 * la, pal.candle, 0, pal.lightGold, 0.32 * la);
    paintWire(ctx, [[2.4, -17], [6.8, -23], [6.2, -29]], pal.roseGold, 1.3 * lm, 0.78 * la, pal.candle, 0, pal.lightGold, 0.32 * la);
  }
  if (lvl >= 2 && near) {
    paintWire(ctx, [[1.2, -20], [0.4, -26], [-1.2, -30]], pal.lightGold, 1.0 * lm, 0.6 * la, pal.candle, 0);
  }
  if (near || lvl >= 2) {
    paintLamp(ctx, 2, -37.5, 2.15 * plan.lampScale, giltDeerTwinkle(phase, t), pal, near ? "pearl" : "gold", style.lampAlpha * la);
  }
  if (near && lvl >= 2) {
    paintLamp(ctx, 4.6, -4, 1.7 * plan.lampScale, giltDeerTwinkle(phase + 0.37, t), pal, "gold", style.lampAlpha * la);
  }
  ctx.restore();
}

// ── Head: refined profile, gem eye, blinks, antlers & ears ──────────────────

function paintHead(ctx, style, pal, p, plan, t) {
  const lm = plan.lineMul;
  const la = style.lineAlpha;
  const fa = style.fillAlpha;
  const lvl = plan.level;
  const es = style.eyeScale;
  const b = p.breath;

  // Far ear / far antler first.
  paintEar(ctx, style, pal, plan, t, 11, -12, style.pose.earFar - p.earFlick * 0.18 + p.look * 0.02, style.earScale * 0.88, false, nodePhase(3, 1.1));
  if (style.antlerScale > 0) {
    paintAntlerLayer(ctx, style, pal, plan, t, [12, -11], style.antlerScale * 0.88, 0.17, true);
  }

  // Deep amber glass head.
  tracePathCmds(ctx, GILT_HEAD_PATH);
  const hg = ctx.createLinearGradient(4, -22, -26, 24);
  hg.addColorStop(0, rgba(pal.warmAmber, 0.92 * fa));
  hg.addColorStop(0.45, rgba(pal.bronze, 0.85 * fa));
  hg.addColorStop(1, rgba(pal.darkAmber, 0.86 * fa));
  ctx.fillStyle = hg;
  ctx.fill();

  ctx.save();
  tracePathCmds(ctx, GILT_HEAD_PATH);
  ctx.clip();
  softEllipse(ctx, -10, -1, 27, 17, [0, rgba(pal.lightGold, 0.3 * fa), 0.5, rgba(pal.roseGold, 0.11 * fa), 1, rgba(pal.lightGold, 0)]);
  softEllipse(ctx, -26, -13, 23, 7, [0, rgba(pal.roseGold, 0.3 * fa), 1, rgba(pal.roseGold, 0)]);
  softEllipse(ctx, -52, 7, 17, 11, [0, rgba(pal.darkAmber, 0.34 * fa), 1, rgba(pal.darkAmber, 0)]);
  if (lvl >= 1) {
    paintWire(ctx, [[6, -3], [-1, -7], [-9, -2], [-12, 6], [-7, 13], [1, 12], [3, 6], [0, 3], [-4, 5]], pal.roseGold, 2.15 * lm, 0.95 * la, pal.candle, 0.15 * la, pal.lightGold, 0.8 * la);
  }
  if (lvl >= 2) {
    paintWire(ctx, [[-5, -11], [-12, -11], [-17, -5], [-19, 3]], pal.champagne, 1.45 * lm, 0.78 * la, pal.candle, 0.08 * la, pal.lightGold, 0.4 * la);
  }
  paintWire(ctx, [[-55, 16.5], [-43, 18.2], [-29, 19], [-16, 18.2], [-4, 16.2]], pal.lightGold, 1.45 * lm, 0.72 * la, pal.candle, 0);
  ctx.restore();

  // Near antler sits behind the near ear.
  if (style.antlerScale > 0) {
    paintAntlerLayer(ctx, style, pal, plan, t, [0, -13], style.antlerScale, 0, false);
  }
  paintEar(ctx, style, pal, plan, t, 3, -13, style.pose.earBase + p.earFlick * 0.55 + p.look * 0.05 + b * 0.012, style.earScale, true, nodePhase(2, 0.6));

  // Profile outline: soft halo → bronze backing → gold gradient → inner light.
  ctx.save();
  tracePathCmds(ctx, GILT_HEAD_PATH);
  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = rgba(pal.candle, 0.105 * la);
  ctx.lineWidth = 12 * lm;
  ctx.stroke();
  ctx.strokeStyle = rgba(pal.candle, 0.062 * la);
  ctx.lineWidth = 6 * lm;
  ctx.stroke();
  ctx.restore();
  tracePathCmds(ctx, GILT_HEAD_PATH);
  ctx.strokeStyle = rgba(pal.deepBronze, 0.94 * la);
  ctx.lineWidth = 5.5 * lm;
  ctx.stroke();
  const og = ctx.createLinearGradient(14, -18, -70, 16);
  og.addColorStop(0, rgba(pal.champagne, 0.99 * la));
  og.addColorStop(0.45, rgba(pal.champagne, 1 * la));
  og.addColorStop(0.78, rgba(pal.roseGold, 0.99 * la));
  og.addColorStop(1, rgba(pal.lightGold, 0.98 * la));
  tracePathCmds(ctx, GILT_HEAD_PATH);
  ctx.strokeStyle = og;
  ctx.lineWidth = 3.65 * lm;
  ctx.stroke();
  tracePathCmds(ctx, GILT_HEAD_PATH);
  ctx.strokeStyle = rgba(pal.lightGold, 0.88 * la);
  ctx.lineWidth = 1.35 * lm;
  ctx.stroke();
  paintWire(ctx, GILT_FOREHEAD_ACCENT, pal.lightGold, 1.9 * lm, 0.95 * la, pal.candle, 0.16 * la, pal.warmWhite, 0.66 * la);

  // Gem eye with amber iris depth and a crisp catch-light.
  const eyeX = -22;
  const eyeY = -4.3;
  const rx = 5.7 * es;
  const ry = 4.65 * es;
  softEllipse(ctx, eyeX + 0.6, eyeY + 0.5, 11.5 * es, 8.2 * es, [0, rgba(pal.darkAmber, 0.5 * la), 0.65, rgba(pal.darkAmber, 0.16 * la), 1, rgba(pal.darkAmber, 0)]);
  if (p.blink < 0.55) {
    ctx.save();
    ctx.translate(eyeX, eyeY);
    ctx.rotate(0.12);
    const eg = ctx.createRadialGradient(-rx * 0.26, -ry * 0.2, rx * 0.08, 0, 0, rx * 1.14);
    eg.addColorStop(0, "#AF6A32");
    eg.addColorStop(0.36, rgba(pal.eyeIris, 0.96));
    eg.addColorStop(0.66, rgba(pal.eye, 1));
    eg.addColorStop(1, "#0C0508");
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
    ctx.fillStyle = eg;
    ctx.fill();
    ctx.strokeStyle = rgba(pal.deepBronze, 0.95 * la);
    ctx.lineWidth = 2.2 * lm;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx + 0.25, ry + 0.1, 0, Math.PI * 0.98, Math.PI * 2.0);
    ctx.stroke();
    ctx.strokeStyle = rgba(pal.lightGold, 0.88 * la);
    ctx.lineWidth = 1.45 * lm;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx + 0.2, ry + 0.05, 0, Math.PI * 1.05, Math.PI * 1.92);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-rx * 0.28, -ry * 0.32, 1.55 * es, 0, TAU);
    ctx.fillStyle = rgba(pal.warmWhite, 1);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(rx * 0.24, ry * 0.24, 0.85 * es, 0, TAU);
    ctx.fillStyle = rgba(pal.candle, 0.82);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(eyeX - rx * 0.95, eyeY + ry * 0.72);
    ctx.quadraticCurveTo(eyeX, eyeY + ry * 1.5, eyeX + rx * 0.95, eyeY + ry * 0.58);
    ctx.strokeStyle = rgba(pal.darkAmber, 0.46 * la);
    ctx.lineWidth = 1.3 * lm;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(eyeX - rx, eyeY - 0.3);
    ctx.quadraticCurveTo(eyeX, eyeY + ry * 0.95, eyeX + rx, eyeY - 0.7);
    ctx.strokeStyle = rgba(pal.deepBronze, 0.96 * la);
    ctx.lineWidth = 2.3 * lm;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(eyeX + rx * 0.55, eyeY + 0.8);
    ctx.lineTo(eyeX + rx * 0.9, eyeY + 2.0);
    ctx.strokeStyle = rgba(pal.deepBronze, 0.72 * la);
    ctx.lineWidth = 1.45 * lm;
    ctx.stroke();
  }

  // Far eye glides into view when the head turns.
  if (p.look > 0.2) {
    ctx.save();
    ctx.globalAlpha = clamp01((p.look - 0.2) * 2.4) * 0.55;
    ctx.beginPath();
    ctx.ellipse(11.4, -6.6, 2.9 * es, 3.4 * es, 0.1, 0, TAU);
    ctx.fillStyle = rgba(pal.eye, 0.98);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(10.6, -7.6, 0.95 * es, 0, TAU);
    ctx.fillStyle = rgba(pal.warmWhite, 0.9);
    ctx.fill();
    ctx.restore();
  }

  // Nose, nostril, mouth and soft chin highlight.
  softEllipse(ctx, -63.4, 11.6, 8.4, 6.3, [0, "rgba(24,10,7,0.99)", 0.62, rgba(pal.deepBronze, 0.96), 0.9, rgba(pal.darkAmber, 0.75), 1, rgba(pal.darkAmber, 0)]);
  paintWire(ctx, [[-67, 9.7], [-63.5, 8], [-59.8, 8.9]], pal.roseGold, 1.65 * lm, 0.88 * la, pal.candle, 0.06 * la, pal.lightGold, 0.5 * la);
  ctx.beginPath();
  ctx.moveTo(-65.4, 12.4);
  ctx.quadraticCurveTo(-63, 14.2, -60.8, 12.2);
  ctx.strokeStyle = rgba("#170B09", 0.9 * la);
  ctx.lineWidth = 1.6 * lm;
  ctx.stroke();
  paintWire(ctx, [[-62.5, 16.8], [-53, 18.6], [-42, 19.4], [-31, 18.8]], pal.deepBronze, 1.65 * lm, 0.88 * la, pal.lightGold, 0);
  paintWire(ctx, [[-54, 17.6], [-45, 18.1], [-37, 17.8]], pal.lightGold, 1.15 * lm, 0.56 * la, pal.lightGold, 0);
}

// ── Grounding: snow shadow, warm glass bounce, tiny snow lip at the hooves ──

function paintGrounding(ctx, style, pal, plan) {
  const la = style.lampAlpha;
  const fa = style.fillAlpha;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  softEllipse(ctx, 0, -282, 168, 182, [0, rgba(pal.candle, 0.085 * la), 0.52, rgba(pal.roseGold, 0.035 * la), 1, rgba(pal.roseGold, 0)]);
  ctx.restore();
  softEllipse(ctx, 8, 3.6, 140, 14, [0, `rgba(3,9,18,${(0.56 * Math.min(1, fa + 0.15)).toFixed(3)})`, 0.55, "rgba(3,9,18,0.28)", 1, "rgba(3,9,18,0)"]);
  softEllipse(ctx, 10, 3.8, 102, 7.5, [0, "rgba(2,7,15,0.38)", 1, "rgba(2,7,15,0)"]);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  softEllipse(ctx, -4, 4.2, 100, 9, [0, rgba(pal.candle, 0.16 * la), 0.5, rgba(pal.roseGold, 0.06 * la), 1, rgba(pal.roseGold, 0)]);
  ctx.restore();
}

function paintSnowLip(ctx, style, pal, plan) {
  const la = style.lineAlpha;
  const lm = plan.lampScale;
  const xs = [GILT_CACHE.legs.hindFar.hoofX + 2, GILT_CACHE.legs.hindNear.hoofX + 2, GILT_CACHE.legs.foreFar.hoofX + 2, GILT_CACHE.legs.foreNear.hoofX + 2];
  for (let i = 0; i < xs.length; i++) {
    softEllipse(ctx, xs[i], 1.7, 12.5, 2.9, [0, rgba(pal.warmWhite, 0.25 * la), 0.6, `rgba(207,205,190,${(0.15 * la).toFixed(3)})`, 1, "rgba(180,195,205,0)"]);
    if (i >= 2) {
      softEllipse(ctx, xs[i] - 7, 0.8, 5.2 * lm, 1.5, [0, rgba(pal.warmWhite, 0.38 * la), 1, rgba(pal.warmWhite, 0)]);
    }
  }
}

// ── Complete gilded deer ─────────────────────────────────────────────────────

function paintGiltDeer(ctx, def, style, t, detailK) {
  const pal = style.palette;
  const p = deerPose(style.pose, t);
  const plan = giltDetailPlan(detailK, def.bold || 1);
  if (style.detailCap != null && plan.level > style.detailCap) plan.level = style.detailCap;
  const b = p.breath;

  ctx.save();
  ctx.translate(def.ax, def.ay);
  if (style.facing < 0) ctx.scale(-1, 1);
  ctx.scale(style.sx, style.sy);

  paintGrounding(ctx, style, pal, plan);

  // All four legs are planted outside the breathing transform.  Near legs sit
  // under the translucent torso fill, so their tops are naturally veiled.
  paintLeg(ctx, GILT_CACHE.legs.hindFar, style, pal, plan, t);
  paintLeg(ctx, GILT_CACHE.legs.foreFar, style, pal, plan, t);
  paintLeg(ctx, GILT_CACHE.legs.hindNear, style, pal, plan, t);
  paintLeg(ctx, GILT_CACHE.legs.foreNear, style, pal, plan, t);

  // Slow breath lifts the back, neck and head together around the belly pivot.
  ctx.save();
  ctx.translate(GILT_RIG.bodyPivot[0], GILT_RIG.bodyPivot[1]);
  ctx.scale(1 + 0.004 * b, 1 + 0.015 * b);
  ctx.translate(-GILT_RIG.bodyPivot[0], -GILT_RIG.bodyPivot[1]);

  paintTail(ctx, style, pal, p, plan, t);

  const neckRot = style.neckTilt + (-1.85 * p.graze + p.sway * 0.012 + p.look * 0.03);
  const headRot = style.headTilt - 0.06 * p.look + 0.66 * p.graze + p.nibble + p.sway * 0.014;

  // Neck + head + antlers (torso fill is laid over the very base of the neck).
  ctx.save();
  ctx.translate(GILT_RIG.shoulder[0], GILT_RIG.shoulder[1]);
  ctx.rotate(neckRot);
  ctx.translate(-GILT_RIG.shoulder[0], -GILT_RIG.shoulder[1]);
  paintNeck(ctx, style, pal, plan, t);
  ctx.translate(GILT_RIG.headAnchor[0], GILT_RIG.headAnchor[1] - b * 0.8);
  ctx.rotate(headRot);
  ctx.scale(style.headScale * (1 - 0.16 * p.look), style.headScale);
  paintHead(ctx, style, pal, p, plan, t);
  ctx.restore();

  paintTorso(ctx, style, pal, plan, t);

  // Collar and bow ride the neck, and sit above torso & wirework.
  ctx.save();
  ctx.translate(GILT_RIG.shoulder[0], GILT_RIG.shoulder[1]);
  ctx.rotate(neckRot);
  ctx.translate(-GILT_RIG.shoulder[0], -GILT_RIG.shoulder[1]);
  paintCollarBow(ctx, style, pal, p, plan, t);
  ctx.restore();

  ctx.restore(); // breath

  paintSnowLip(ctx, style, pal, plan);
  ctx.restore();
}

function createDeerArtist(def) {
  const style = GILT_DEER_STYLES[def.spec] || GILT_DEER_STYLES.stag;
  return {
    paint(ctx, t, detailK) {
      paintGiltDeer(ctx, def, style, t, detailK);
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
  stag: { type: "deer", spec: "stag", W: 496, H: 668, ax: 308, ay: 636, seed: 20261231, canvasScale: 1.25 },
  doe: { type: "deer", spec: "doe", W: 448, H: 504, ax: 284, ay: 478, seed: 20261232, canvasScale: 1.15 },
  fawn: { type: "deer", spec: "fawn", W: 336, H: 400, ax: 202, ay: 368, seed: 20261233, canvasScale: 1.25 },
  far: { type: "deer", spec: "far", W: 436, H: 488, ax: 158, ay: 456, seed: 20261234, canvasScale: 1.15 },
  cabinA: { type: "cabin", variant: "A", W: 420, H: 320, ax: 210, ay: 276, seed: 1 },
  cabinB: { type: "cabin", variant: "B", W: 300, H: 256, ax: 150, ay: 216, seed: 2 },
  cabinC: { type: "cabin", variant: "C", W: 210, H: 180, ax: 105, ay: 154, seed: 3 },
  stagMini: { type: "deer", spec: "stag", W: 496, H: 668, ax: 308, ay: 636, seed: 20261231, canvasScale: 0.75, bold: 1.7, detailMul: 0.64 },
  fawnMini: { type: "deer", spec: "fawn", W: 336, H: 400, ax: 202, ay: 368, seed: 20261233, canvasScale: 0.75, bold: 1.95, detailMul: 0.56 },
  cabinAMini: { type: "cabin", variant: "A", W: 420, H: 320, ax: 210, ay: 276, seed: 1, canvasScale: 0.5, bold: 1.65, detailMul: 0.72 },
};

// Normalised screen-space composition. x→right, y→down. h = sprite canvas height / viewport height.
// depth is camera-local −z; rank = minimum quality tier (0 low, 1 balanced, 2 high).
const SLOTS_WIDE = [
  { actor: "cabinC", x: 0.722, y: 0.698, h: 0.044, depth: 35.8, alpha: 0.74, rank: 2 },
  { actor: "cabinB", x: 0.857, y: 0.704, h: 0.058, depth: 35.6, alpha: 0.82, rank: 1 },
  { actor: "cabinA", x: 0.917, y: 0.704, h: 0.079, depth: 35.3, alpha: 0.9 },
  { actor: "far", x: 0.729, y: 0.735, h: 0.046, depth: 35.15, alpha: 0.46, rank: 2 },
  { actor: "doe", x: 0.872, y: 0.742, h: 0.062, depth: 34.25, alpha: 0.56 },
  { actor: "stag", x: 0.792, y: 0.756, h: 0.184, depth: 33.2, alpha: 0.97 },
  { actor: "fawn", x: 0.942, y: 0.825, h: 0.09, depth: 33.55, alpha: 0.94, rank: 1 },
];

const SLOTS_PORTRAIT = [
  { actor: "cabinAMini", x: 0.925, y: 0.63, h: 0.035, depth: 35.3, alpha: 0.88 },
  { actor: "fawnMini", x: 0.076, y: 0.623, h: 0.041, depth: 34.6, alpha: 0.72 },
  { actor: "stagMini", x: 0.916, y: 0.676, h: 0.058, depth: 33.8, alpha: 0.95 },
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
 * Normalised screen-space bounding rectangle of a slot's sprite canvas.
 * `aspect` is viewport width / height; slot x/y are viewport-normalised and
 * h is canvas height / viewport height, so the horizontal span depends on
 * aspect.  Pure helper for layout tests and overlays (returns a fresh object).
 */
export function faunaSlotRect(slot, aspect) {
  if (!slot || !ACTOR_DEFS[slot.actor]) return null;
  const def = ACTOR_DEFS[slot.actor];
  const asp = Number.isFinite(aspect) && aspect > 0.01 ? aspect : 1.6;
  const w = (slot.h * (def.W / def.H)) / asp;
  const x0 = slot.x - w * (def.ax / def.W);
  const x1 = slot.x + w * (1 - def.ax / def.W);
  const y0 = slot.y - slot.h * (def.ay / def.H);
  const y1 = slot.y + slot.h * (1 - def.ay / def.H);
  return { left: x0, right: x1, top: y0, bottom: y1, width: w, height: slot.h };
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
