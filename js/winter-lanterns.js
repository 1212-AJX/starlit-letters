// Winter lanterns layer for 《星愿来信》 — two original hand-painted candle-lit props.
//
//   • "Carriage" — a weathered brass carriage lantern on the snow: hexagonal body,
//     pierced chimney and crown, a tall carrying loop, amber glass, a warm white-gold
//     candle, snow caps, cold blue rim light, and a berry-red satin bow with holly.
//   • "Bough" — a lighter hanging lantern under a snow-laden fir bough entering from
//     the upper-right edge: forged-iron scroll bracket, interlocked chain, antique
//     bronze/iron frame, pierced pagoda cap, amber glass, and a fine wine-red ribbon.
//
// Everything is drawn procedurally into Canvas 2D textures (no image files, no fonts,
// no external dependencies). The layer is camera-space (the caller does
// `camera.add(lanterns.group)`), so it keeps the same screen composition through orbit
// and zoom while following normalised slots. Large base canvases are painted once;
// only tiny additive flame/glint overlays are re-painted at a capped cadence, plus an
// independent additive glow sprite whose opacity/scale breathes very gently.
//
// Public API:
//   const lanterns = createWinterLanterns({ THREE, camera, quality: "high", seed: 20261225 });
//   camera.add(lanterns.group);                    // camera must already be in the scene
//   lanterns.update(dt, time, { galaxy: 0, intro: 1, dim: 1, reduced: false });
//   lanterns.setQuality("high" | "balanced" | "low");
//   lanterns.dispose();
//   lanterns.activeCount;     // layout-active lanterns (2 wide, 1 portrait)
//   lanterns.activeSprites;   // currently enabled sprites (base + glow [+ overlay])
//   lanterns.quality / .layout / .alpha
//
// `?skipintro`, revisits and exports all call update with intro ≈ 1, so the lanterns
// reach full strength there. `intro` is a dark-to-bright gauge: 0 is fully hidden (so a
// caller can delay the cue, e.g. until 3.6 s into the opening film) and 1 is full
// brightness. The galaxy transition fades them out between galaxy 0.04 and 0.52 (and
// back in on return); `dim` multiplies brightness. reduced=true freezes every motion at
// a calm, deterministic pose. update() allocates nothing in its steady path and never
// calls the seeded PRNG or canvas API except for the small cadenced overlay repaint.
//
// Layout is exposed as clear top-level constants (SLOTS_WIDE / SLOTS_PORTRAIT):
// x→right, y→down in normalised viewport coordinates. Floor slots are anchored at the
// ground contact; the hanging slot is anchored at the centre of its glass chamber.
// `h` is the full transparent-canvas height / viewport height. Pure helpers for quality,
// fade, projection, slots, safe bounds and canvas budgets are exported and work without
// THREE or a DOM.

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export const LANTERN_LIMITS = Object.freeze({
  WIDE_MIN_ASPECT: 1.05,
  GALAXY_START: 0.04,
  GALAXY_END: 0.52,
  INTRO_MIN_ALPHA: 0,
  VISIBLE_EPSILON: 0.004,
  HIGH_FPS: 10,
  BALANCED_FPS: 7,
  LOW_FPS: 0,
  MAX_ACTIVE: 2,
  MAX_SPRITES_PER_LANTERN: 3,
  BREATH_PERIOD: 4.6,
  HANG_BREATH_PERIOD: 5.2,
});

export const LANTERN_CANVAS = Object.freeze({
  carriage: Object.freeze({ width: 600, height: 900, anchorX: 300, anchorY: 790 }),
  hanging: Object.freeze({ width: 1200, height: 900, anchorX: 676, anchorY: 540 }),
});

export const LANTERN_GLOW_REGIONS = Object.freeze({
  carriage: Object.freeze({ cx: 300, cy: 552, size: 390 }),
  hanging: Object.freeze({ cx: 676, cy: 548, size: 410 }),
});

export const LANTERN_OVERLAY_REGIONS = Object.freeze({
  carriage: Object.freeze({ x: 190, y: 438, width: 220, height: 220 }),
  hanging: Object.freeze({ x: 576, y: 448, width: 200, height: 200 }),
});

const QUALITY_RANK = Object.freeze({ low: 0, balanced: 1, high: 2 });
const QUALITY_DETAIL = Object.freeze({ low: 0.56, balanced: 0.8, high: 1 });
const QUALITY_CANVAS_SCALE = Object.freeze({ low: 0.6, balanced: 0.8, high: 1 });
const QUALITY_GLOW_SIZE = Object.freeze({ low: 128, balanced: 192, high: 256 });
const QUALITY_OVERLAY_FPS = Object.freeze({
  low: LANTERN_LIMITS.LOW_FPS,
  balanced: LANTERN_LIMITS.BALANCED_FPS,
  high: LANTERN_LIMITS.HIGH_FPS,
});

// Composition controls. Edit these numbers (and repaint tests if desired) when tuning
// against live 1440×900 / 390×844 screenshots. y is the anchor row, not the sprite top.
//   wide.carriage  → snow pocket under the calligraphy, just left of the first gift.
//   wide.bough     → hanging lantern glass centre; the pine enters from the right edge
//                    and the top of the sprite sits below the top HUD (~y 0.11).
//   portrait       → one compact carriage lantern in the snow strip just right of the
//                    lower-left polaroid and above the blue gift (clear of title/toolbar).
const SLOTS_WIDE = Object.freeze([
  Object.freeze({
    id: "carriage", kind: "carriage", x: 0.362, y: 0.855, h: 0.175,
    depth: 9.0, alpha: 1.0, glow: 0.46, overlayAlpha: 0.3,
    rank: 0, breathPeriod: 4.6, breathPhase: 0.35, stagger: 0,
  }),
  Object.freeze({
    id: "bough", kind: "hanging", x: 0.925, y: 0.245, h: 0.215,
    depth: 10.5, alpha: 0.97, glow: 0.5, overlayAlpha: 0.48,
    rank: 0, breathPeriod: 5.2, breathPhase: 1.9, stagger: 0.31,
  }),
]);

const SLOTS_PORTRAIT = Object.freeze([
  Object.freeze({
    id: "carriage", kind: "carriage", x: 0.23, y: 0.682, h: 0.086,
    depth: 9.0, alpha: 0.96, glow: 0.42, overlayAlpha: 0.27,
    rank: 0, breathPeriod: 4.8, breathPhase: 0.35, stagger: 0,
  }),
]);

// Canvas-envelope safe bounds (transparent edges included). The wide right bound allows
// a few percent of right-edge bleed for the pine bough that enters from off-screen.
export const LANTERN_SAFE_BOUNDS = Object.freeze({
  wide: Object.freeze({ left: 0.02, right: 1.045, top: 0.112, bottom: 0.895 }),
  portrait: Object.freeze({ left: 0.025, right: 0.975, top: 0.12, bottom: 0.79 }),
});

export const LANTERN_SUMMARY = Object.freeze({
  name: "winter-lanterns",
  version: "1.0.0",
  order: Object.freeze(["high", "balanced", "low"]),
  wide: Object.freeze({ lanterns: [2, 2, 2], sprites: [6, 6, 4], overlayFps: [10, 7, 0] }),
  portrait: Object.freeze({ lanterns: [1, 1, 1], sprites: [3, 3, 2], overlayFps: [10, 7, 0] }),
  canvas: Object.freeze({
    high: Object.freeze({ carriage: [600, 900], hanging: [1200, 900], glow: 256 }),
    balanced: Object.freeze({ carriage: [480, 720], hanging: [960, 720], glow: 192 }),
    low: Object.freeze({ carriage: [360, 540], hanging: [720, 540], glow: 128 }),
  }),
  slots: Object.freeze({
    wide: Object.freeze({ carriage: Object.freeze([0.362, 0.855, 0.175]), bough: Object.freeze([0.925, 0.245, 0.215]) }),
    portrait: Object.freeze({ carriage: Object.freeze([0.23, 0.682, 0.086]) }),
  }),
});

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers (safe to import in plain Node — no THREE, no DOM, no globals)
// ─────────────────────────────────────────────────────────────────────────────

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a || 1e-9));
  return t * t * (3 - 2 * t);
};
const finiteOr = (v, fallback) => (Number.isFinite(+v) ? +v : fallback);

/** Normalise a public quality name. Unknown values fall back to "high". */
export function normalizeLanternQuality(q) {
  const s = String(q == null ? "" : q).trim().toLowerCase();
  if (s === "low" || s === "minimal" || s === "0" || s === "potato") return "low";
  if (s === "balanced" || s === "medium" || s === "mid" || s === "1") return "balanced";
  return "high";
}

/** Pick the composition family for a camera aspect ratio. */
export function lanternPreset(aspect) {
  const a = Number.isFinite(aspect) && aspect > 0.01 ? aspect : 1.6;
  return a < LANTERN_LIMITS.WIDE_MIN_ASPECT ? "portrait" : "wide";
}

/**
 * Layer opacity for the caller's state.
 * galaxy 0→1 fades out between 0.04 and 0.52; intro 0→1 rises smoothly from fully
 * dark to full brightness (intro=0 hides the layer, intro=1 is full); dim 0→1 scales
 * candle and snow together.
 */
export function lanternFade(galaxy, intro, dim) {
  const g = clamp01(finiteOr(galaxy, 0));
  const i = clamp01(finiteOr(intro, 1));
  const d = clamp01(finiteOr(dim, 1));
  const galaxyK = 1 - smoothstep(LANTERN_LIMITS.GALAXY_START, LANTERN_LIMITS.GALAXY_END, g);
  const introK = LANTERN_LIMITS.INTRO_MIN_ALPHA +
    (1 - LANTERN_LIMITS.INTRO_MIN_ALPHA) * smoothstep(0.04, 0.9, i);
  return galaxyK * introK * d;
}

/**
 * Gentle two-sine candle breath in [0,1]. Deterministic, continuous, no abrupt edges.
 * Callers that need a frozen frame pass a constant 0.5 instead of calling this.
 */
export function lanternPulse(timeSec, phase = 0, period = LANTERN_LIMITS.BREATH_PERIOD) {
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  const p = clamp(finiteOr(period, LANTERN_LIMITS.BREATH_PERIOD), 1.5, 14);
  const ph = Number.isFinite(phase) ? phase : 0;
  const a = Math.sin((t * TAU) / p + ph);
  const b = Math.sin((t * TAU) / (p * 0.5) + ph * 1.71 + 0.8);
  return clamp01(0.5 + 0.37 * a + 0.13 * b);
}

/**
 * First two rows of a symmetric-axis perspective projection, including zoom and the
 * `camera.view` lens offset made by camera.setViewOffset(). Writes into `out`:
 * [m0, m5, m8, m9], so for camera-local (x, y, −d):
 *   ndcX = m0*x/d − m8,   ndcY = m5*y/d − m9.
 */
export function lanternProjectionBasis(fovDeg, aspect, zoom, view, out) {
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
 * Convert a normalised viewport point (x→right, y→down) to camera-local coordinates
 * at `depth` metres in front of the lens. `view` is optional camera.view.
 */
export function lanternScreenToLocal(sx, sy, depth, fovDeg, aspect, zoom, out, view) {
  const d = Math.abs(finiteOr(depth, 1));
  const b = lanternProjectionBasis(fovDeg, aspect, zoom, view, [0, 0, 0, 0]);
  const p = out || { x: 0, y: 0, z: 0 };
  p.x = (d * ((sx - 0.5) * 2 + b[2])) / b[0];
  p.y = (d * ((0.5 - sy) * 2 + b[3])) / b[1];
  p.z = -d;
  return p;
}

/** Seeded PRNG (mulberry32 with a string/number FNV-1a hash). */
export function createLanternRng(seed) {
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

/** Read-only copies of the composition slots for tests, debug tools and the integrator. */
export function getLanternSlots(preset) {
  const src = preset === "portrait" ? SLOTS_PORTRAIT : SLOTS_WIDE;
  return src.map((s) => ({ ...s }));
}

/**
 * Composition slots after aspect-aware edge pinning. On wide screens the hanging
 * sprite is nudged right just enough that the pine bough always enters from the
 * viewport's right border — at 1440×900 it already does, while 16:9/21:9 need a small
 * horizontal shift. This keeps the artwork scale, depth and vertical slots unchanged.
 */
export function resolveLanternSlots(aspect = 1.6) {
  const a = Number.isFinite(aspect) && aspect > 0.01 ? aspect : 1.6;
  const slots = getLanternSlots(lanternPreset(a));
  if (lanternPreset(a) === "wide" && a > 1.6) {
    const hang = slots.find((s) => s.kind === "hanging");
    if (hang) {
      const targetRight = 1.003;
      const b = getLanternBounds(hang, a);
      if (b.right < targetRight) hang.x = Math.min(0.975, hang.x + targetRight - b.right);
    }
  }
  return slots;
}

/**
 * Map a slot to normalised viewport bounds of its full sprite canvas at `aspect`.
 * Note that normalized horizontal size of a square-pixel canvas divides by aspect.
 */
export function getLanternBounds(slot, aspect = 1.6) {
  if (!slot || typeof slot !== "object") return null;
  const meta = LANTERN_CANVAS[slot.kind] || LANTERN_CANVAS.carriage;
  const a = Number.isFinite(aspect) && aspect > 0.01 ? aspect : 1.6;
  const x = finiteOr(slot.x, 0.5);
  const y = finiteOr(slot.y, 0.5);
  const h = Math.max(0, finiteOr(slot.h, 0));
  const width = (h * (meta.width / meta.height)) / a;
  const left = x - (meta.anchorX / meta.width) * width;
  const top = y - (meta.anchorY / meta.height) * h;
  return { left, right: left + width, top, bottom: top + h, width, height: h };
}

/** True when a slot's canvas envelope stays inside the layout-safe frame for its aspect. */
export function isLanternSlotSafe(slot, aspect = 1.6) {
  if (!slot || typeof slot !== "object") return false;
  if (!Number.isFinite(slot.x) || !Number.isFinite(slot.y) || !Number.isFinite(slot.h) || slot.h <= 0) return false;
  const a = Number.isFinite(aspect) && aspect > 0.01 ? aspect : 1.6;
  const preset = lanternPreset(a);
  if (preset === "portrait" && slot.kind === "hanging") return false;
  const safe = LANTERN_SAFE_BOUNDS[preset];
  const b = getLanternBounds(slot, a);
  const eps = 1e-7;
  return b.left >= safe.left - eps && b.right <= safe.right + eps &&
    b.top >= safe.top - eps && b.bottom <= safe.bottom + eps;
}

/**
 * Pixel + sprite budget for a lantern at a quality tier. Pure data, no canvas needed.
 * overlay is null at low quality (fully static base + independently breathing glow).
 */
export function getLanternCanvasPlan(kind, qualityInput = "high") {
  const q = normalizeLanternQuality(qualityInput);
  const k = kind === "hanging" ? "hanging" : "carriage";
  const meta = LANTERN_CANVAS[k];
  const scale = QUALITY_CANVAS_SCALE[q];
  const width = Math.max(8, Math.round(meta.width * scale));
  const height = Math.max(8, Math.round(meta.height * scale));
  const region = LANTERN_OVERLAY_REGIONS[k];
  const hasOverlay = QUALITY_OVERLAY_FPS[q] > 0;
  const overlay = hasOverlay
    ? {
      x: region.x, y: region.y, width: region.width, height: region.height,
      pixelWidth: Math.max(4, Math.round(region.width * scale)),
      pixelHeight: Math.max(4, Math.round(region.height * scale)),
    }
    : null;
  const glowSize = QUALITY_GLOW_SIZE[q];
  const sprites = hasOverlay ? 3 : 2;
  const pixels = width * height + glowSize * glowSize + (overlay ? overlay.pixelWidth * overlay.pixelHeight : 0);
  return {
    kind: k, quality: q, width, height, scale,
    overlay, overlayFps: QUALITY_OVERLAY_FPS[q], glowSize, sprites, pixels,
  };
}

/** Deterministic visual seed derivation for individual artwork layers. */
export function deriveLanternSeed(seed, label) {
  const base = createLanternRng(String(seed == null ? 20261225 : seed) + ":" + String(label));
  return Math.floor(base() * 0xffffffff) >>> 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Canvas 2D primitives (painting time only — never called from update())
// ─────────────────────────────────────────────────────────────────────────────

function addStops(g, stops) {
  if (!stops || !stops.length) return;
  if (Array.isArray(stops[0])) {
    // Accept both flat [offset, color, offset, color] and pair [[offset, color], ...]
    // lists so hand-authored gradients stay readable in either style.
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      if (s) g.addColorStop(clamp01(Number(s[0])), s[1]);
    }
    return;
  }
  for (let i = 0; i < stops.length; i += 2) g.addColorStop(clamp01(Number(stops[i])), stops[i + 1]);
}

function linear(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  addStops(g, stops);
  return g;
}

function radial(ctx, cx, cy, r0, r1, stops) {
  const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
  addStops(g, stops);
  return g;
}

function softEllipse(ctx, cx, cy, rx, ry, stops, mode) {
  if (!(rx > 0) || !(ry > 0)) return;
  ctx.save();
  if (mode) ctx.globalCompositeOperation = mode;
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  addStops(g, stops);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function tracePoly(ctx, pts, close = true) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
}

function fillPoly(ctx, pts, fill) {
  tracePoly(ctx, pts, true);
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokePoly(ctx, pts, stroke, width, close = false) {
  tracePoly(ctx, pts, close);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(Math.abs(r), Math.abs(w) * 0.5, Math.abs(h) * 0.5);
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

function fillRoundRect(ctx, x, y, w, h, r, fill) {
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeRoundRect(ctx, x, y, w, h, r, stroke, width) {
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Thin four-point cold glint, drawn additively. */
function paintGlint(ctx, x, y, size, alpha, color = "255,236,188", cross = true) {
  if (!(alpha > 0.004) || !(size > 0)) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  softEllipse(ctx, x, y, size * 0.92, size * 0.92, [
    0, `rgba(${color},${alpha.toFixed(3)})`,
    0.28, `rgba(${color},${(alpha * 0.48).toFixed(3)})`,
    1, `rgba(${color},0)`,
  ]);
  if (cross) {
    ctx.fillStyle = `rgba(${color},${Math.min(1, alpha * 1.15).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.quadraticCurveTo(x + size * 0.11, y - size * 0.11, x + size * 0.86, y);
    ctx.quadraticCurveTo(x + size * 0.11, y + size * 0.11, x, y + size);
    ctx.quadraticCurveTo(x - size * 0.11, y + size * 0.11, x - size * 0.86, y);
    ctx.quadraticCurveTo(x - size * 0.11, y - size * 0.11, x, y - size);
    ctx.fill();
  }
  ctx.restore();
}

function paintRivet(ctx, x, y, r, warm = true) {
  softEllipse(ctx, x + r * 0.35, y + r * 0.55, r * 1.8, r * 1.45, [
    0, "rgba(3,5,9,0.52)", 1, "rgba(3,5,9,0)",
  ]);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = radial(ctx, x, y, 0, r, warm
    ? [[0, "#fff0c2"], [0.3, "#d8b06e"], [0.7, "#806039"], [1, "#211b15"]]
    : [[0, "#e4f3f8"], [0.3, "#91b5c6"], [0.72, "#405764"], [1, "#111b23"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(9,8,8,0.55)";
  ctx.lineWidth = Math.max(0.8, r * 0.2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.32, Math.max(0.6, r * 0.27), 0, TAU);
  ctx.fillStyle = warm ? "rgba(255,247,218,0.9)" : "rgba(233,248,253,0.85)";
  ctx.fill();
}

/** Miniature snow crystal / star fleck. */
function paintSnowFleck(ctx, x, y, r, alpha, color = "224,242,250") {
  if (alpha <= 0.004) return;
  softEllipse(ctx, x, y, r * 2.3, r * 2.3, [
    0, `rgba(${color},${(alpha * 0.35).toFixed(3)})`, 1, `rgba(${color},0)`,
  ], "lighter");
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.6, r), 0, TAU);
  ctx.fillStyle = `rgba(${color},${alpha.toFixed(3)})`;
  ctx.fill();
}

/**
 * Draw one faceted brass/iron pillar with bevel, cold rim and a pair of collars.
 * `quad` is [topLeft, topRight, bottomRight, bottomLeft]; stops span left→right.
 */
function paintMetalBar(ctx, quad, stops, opts = {}) {
  const xs = [quad[0][0], quad[1][0], quad[2][0], quad[3][0]];
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  fillPoly(ctx, quad, linear(ctx, x0, 0, x1, 0, stops));
  // soft dark edges so each bar separates from glass and neighbouring metal
  ctx.lineJoin = "round";
  strokePoly(ctx, [quad[3], quad[0]], "rgba(6,7,10,0.66)", opts.edge || 2.4);
  strokePoly(ctx, [quad[1], quad[2]], "rgba(5,7,11,0.72)", opts.edge || 2.4);
  if (opts.coolLeft) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    strokePoly(ctx, [[quad[0][0] + 2.6, quad[0][1] + 5], [quad[3][0] + 2.6, quad[3][1] - 5]],
      opts.coolLeft, opts.coolWidth || 1.8);
    ctx.restore();
  }
  if (opts.coolRight) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    strokePoly(ctx, [[quad[1][0] - 2.4, quad[1][1] + 5], [quad[2][0] - 2.4, quad[2][1] - 5]],
      opts.coolRight, opts.coolWidth || 1.8);
    ctx.restore();
  }
  if (opts.warmCenter) {
    const tx = lerp(quad[0][0], quad[1][0], opts.warmCenter);
    const bx = lerp(quad[3][0], quad[2][0], opts.warmCenter);
    const tx2 = lerp(quad[0][0], quad[1][0], opts.warmCenter - 0.13);
    const bx2 = lerp(quad[3][0], quad[2][0], opts.warmCenter - 0.13);
    strokePoly(ctx, [[tx2, quad[0][1] + 10], [bx2, quad[3][1] - 12]], "rgba(255,235,184,0.55)", opts.warmWidth || 2.2);
    strokePoly(ctx, [[tx, quad[0][1] + 10], [bx, quad[3][1] - 12]], "rgba(55,35,16,0.38)", 1.8);
  }
}

/** Horizontal cast collar hugging a tapered pillar (xL/xR at centre row). */
function paintPillarCollar(ctx, cxTop, cxBot, y, halfW, stops, metalEdge = true) {
  const cx = lerp(cxTop, cxBot, clamp01((y - 400) / 280));
  const w = halfW * 2;
  const g = linear(ctx, cx - halfW, y - 5, cx + halfW, y + 6, stops);
  roundedRectPath(ctx, cx - halfW, y - 5.2, w, 10.4, 3.2);
  ctx.fillStyle = g;
  ctx.fill();
  if (metalEdge) {
    ctx.strokeStyle = "rgba(8,8,10,0.62)";
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - halfW + 2.5, y - 3.2);
    ctx.lineTo(cx + halfW - 2.5, y - 3.2);
    ctx.strokeStyle = "rgba(255,236,188,0.6)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

/** Warm candle flame painted into a static base layer. `by` is the wick top. */
function paintFlameBase(ctx, cx, by, w, h, detailK = 1, lean = 0, aura = 1) {
  const top = by - h;
  softEllipse(ctx, cx, by - h * 0.45, w * 1.72, h * 1.12, [
    0, `rgba(255,214,132,${(0.30 * aura).toFixed(3)})`,
    0.42, `rgba(255,176,88,${(0.14 * aura).toFixed(3)})`,
    1, "rgba(255,156,70,0)",
  ], "lighter");

  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.2, by + 1.5);
  ctx.bezierCurveTo(cx - w * 0.48, by - h * 0.13, cx - w * 0.46, by - h * 0.48, cx - w * 0.2 + lean * 0.35, by - h * 0.78);
  ctx.bezierCurveTo(cx - w * 0.08 + lean * 0.8, by - h * 0.9, cx + lean, top, cx + w * 0.05 + lean, top + h * 0.015);
  ctx.bezierCurveTo(cx + w * 0.16 + lean * 0.8, by - h * 0.27, cx + w * 0.49, by - h * 0.49, cx + w * 0.42, by - h * 0.17);
  ctx.bezierCurveTo(cx + w * 0.4, by - h * 0.03, cx + w * 0.25, by + 2.8, cx + w * 0.08, by + 2.6);
  ctx.quadraticCurveTo(cx - w * 0.06, by + 3.4, cx - w * 0.2, by + 1.5);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, cx, top, cx, by + 2, [
    0, "rgba(255,190,82,0.72)",
    0.12, "rgba(255,224,134,0.95)",
    0.32, "rgba(255,241,183,0.98)",
    0.55, "rgba(255,248,218,1)",
    0.76, "rgba(255,206,103,0.98)",
    0.93, "rgba(248,147,57,0.94)",
    1, "rgba(202,90,32,0.35)",
  ]);
  ctx.fill();

  // Golden inner tongue
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.12, by - 1);
  ctx.bezierCurveTo(cx - w * 0.29, by - h * 0.2, cx - w * 0.2, by - h * 0.48, cx + lean * 0.6, by - h * 0.65);
  ctx.bezierCurveTo(cx + w * 0.22 + lean * 0.4, by - h * 0.35, cx + w * 0.24, by - h * 0.12, cx + w * 0.05, by - 0.5);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, cx, by - h * 0.65, cx, by + 1, [
    0, "rgba(255,241,188,0.25)",
    0.35, "rgba(255,252,228,0.88)",
    0.82, "rgba(255,237,176,0.96)",
    1, "rgba(255,190,90,0.7)",
  ]);
  ctx.fill();
  ctx.restore();

  // White-hot core
  softEllipse(ctx, cx + lean * 0.28, by - h * 0.38, w * 0.2, h * 0.24, [
    0, "rgba(255,254,241,0.96)",
    0.42, "rgba(255,246,206,0.76)",
    1, "rgba(255,219,130,0)",
  ], "lighter");
  // Cool root just above the wick, a quiet counterpoint to all the amber
  softEllipse(ctx, cx, by - h * 0.05, w * 0.26, h * 0.09, [
    0, "rgba(180,222,242,0.46)",
    1, "rgba(180,222,242,0)",
  ], "lighter");

  if (detailK > 0.6) {
    // two tiny detached sparks drifting upward, seeded by geometry not randomness
    softEllipse(ctx, cx + w * 0.22 + lean, by - h * 1.04, 2.4, 2.4, [0, "rgba(255,231,167,0.85)", 1, "rgba(255,190,90,0)"], "lighter");
    softEllipse(ctx, cx - w * 0.34, by - h * 0.86, 1.8, 1.8, [0, "rgba(255,219,148,0.7)", 1, "rgba(255,190,90,0)"], "lighter");
  }
}

/** Fine vector/glass texturing used by both base paintings. */
function paintGlassDust(ctx, rng, count, x0, y0, x1, y1, warm = true) {
  for (let i = 0; i < count; i++) {
    const x = lerp(x0, x1, rng());
    const y = lerp(y0, y1, rng());
    const r = 0.6 + rng() * 1.3;
    const a = 0.1 + rng() * 0.2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = warm
      ? `rgba(255,238,192,${a.toFixed(3)})`
      : `rgba(200,229,242,${a.toFixed(3)})`;
    ctx.fill();
  }
}

/** Saturated berry-red satin bow with holly leaves and berries. Origin = knot. */
function paintBerryBow(ctx, cx, cy, s, detailK = 1) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // contact shadow on the metal behind the ribbon
  softEllipse(ctx, 4, 10, 34, 38, [0, "rgba(2,3,8,0.45)", 1, "rgba(2,3,8,0)"]);

  // holly leaves (behind loops)
  const leafFill1 = linear(ctx, -22, -30, 3, 1, [[0, "#3a826b"], [0.35, "#1b5b4e"], [0.76, "#0b3a34"], [1, "#082b2d"]]);
  ctx.beginPath();
  ctx.moveTo(-1, -8);
  ctx.bezierCurveTo(-14, -18, -25, -33, -25, -49);
  ctx.bezierCurveTo(-10, -43, 3, -28, 4, -9);
  ctx.closePath();
  ctx.fillStyle = leafFill1;
  ctx.fill();
  ctx.strokeStyle = "rgba(4,18,22,0.56)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  // cold dew rim on the upper edge
  ctx.beginPath();
  ctx.moveTo(-2, -11);
  ctx.bezierCurveTo(-13, -21, -22, -33, -24, -46);
  ctx.strokeStyle = "rgba(198,228,237,0.68)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // midrib and side veins
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.quadraticCurveTo(-10, -28, -22, -43);
  ctx.strokeStyle = "rgba(175,212,193,0.6)";
  ctx.lineWidth = 1.25;
  ctx.stroke();
  for (const [vx, vy, ex, ey] of [[-7, -20, -16, -22], [-11, -28, -21, -31], [-16, -35, -13, -41]]) {
    ctx.beginPath();
    ctx.moveTo(vx, vy);
    ctx.quadraticCurveTo((vx + ex) * 0.5 - 1, (vy + ey) * 0.5, ex, ey);
    ctx.strokeStyle = "rgba(180,214,197,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // second leaf sweeping up-right, warmed by the candle near its root
  ctx.beginPath();
  ctx.moveTo(3, -8);
  ctx.bezierCurveTo(10, -29, 24, -45, 43, -47);
  ctx.bezierCurveTo(37, -29, 27, -13, 9, -3);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, 3, -8, 41, -44, [[0, "#0a3731"], [0.45, "#1b5d4f"], [0.8, "#397b61"], [1, "#7b9f84"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(4,18,22,0.55)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(6, -10);
  ctx.bezierCurveTo(14, -28, 27, -42, 41, -46);
  ctx.strokeStyle = "rgba(225,208,168,0.55)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(6, -9);
  ctx.quadraticCurveTo(21, -27, 38, -42);
  ctx.strokeStyle = "rgba(199,220,191,0.52)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // satin tails (under loops, with swallow-tail notches)
  const tail1 = linear(ctx, -28, 2, 0, 64, [[0, "#722038"], [0.36, "#c33d58"], [0.62, "#8d213b"], [1, "#421223"]]);
  ctx.beginPath();
  ctx.moveTo(-2, 7);
  ctx.bezierCurveTo(-12, 22, -25, 38, -31, 65);
  ctx.lineTo(-15, 58);
  ctx.lineTo(-11, 68);
  ctx.bezierCurveTo(-11, 42, 1, 23, 5, 9);
  ctx.closePath();
  ctx.fillStyle = tail1;
  ctx.fill();
  ctx.strokeStyle = "rgba(36,6,17,0.55)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-3, 11);
  ctx.bezierCurveTo(-12, 25, -22, 41, -26, 59);
  ctx.strokeStyle = "rgba(255,176,186,0.53)";
  ctx.lineWidth = 2.1;
  ctx.stroke();

  const tail2 = linear(ctx, 2, 5, 42, 65, [[0, "#8b233c"], [0.38, "#d24761"], [0.68, "#8e213c"], [1, "#3e1021"]]);
  ctx.beginPath();
  ctx.moveTo(4, 7);
  ctx.bezierCurveTo(20, 23, 34, 41, 44, 64);
  ctx.lineTo(29, 58);
  ctx.lineTo(26, 69);
  ctx.bezierCurveTo(22, 43, 10, 23, 0, 10);
  ctx.closePath();
  ctx.fillStyle = tail2;
  ctx.fill();
  ctx.strokeStyle = "rgba(36,6,17,0.52)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(7, 11);
  ctx.bezierCurveTo(21, 27, 32, 42, 38, 57);
  ctx.strokeStyle = "rgba(255,185,190,0.48)";
  ctx.lineWidth = 2.1;
  ctx.stroke();

  // left/up loop
  const loopL = linear(ctx, -25, -31, 5, 8, [[0, "#ff9eac"], [0.16, "#d94b67"], [0.42, "#a42a47"], [0.72, "#61182f"], [1, "#3c0e20"]]);
  ctx.beginPath();
  ctx.moveTo(-2, -1);
  ctx.bezierCurveTo(-11, -19, -28, -41, -41, -28);
  ctx.bezierCurveTo(-53, -16, -37, 6, -7, 6);
  ctx.closePath();
  ctx.fillStyle = loopL;
  ctx.fill();
  ctx.strokeStyle = "rgba(43,7,19,0.68)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // satiny crest and pinch fold
  ctx.beginPath();
  ctx.moveTo(-10, -10);
  ctx.bezierCurveTo(-19, -24, -33, -31, -40, -24);
  ctx.strokeStyle = "rgba(255,204,211,0.68)";
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-3, 1);
  ctx.bezierCurveTo(-16, -5, -27, -15, -34, -23);
  ctx.strokeStyle = "rgba(59,9,26,0.5)";
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // right/up loop (larger, catching cool rim light)
  const loopR = linear(ctx, 0, -3, 42, -27, [[0, "#481125"], [0.28, "#a82d49"], [0.52, "#e85b74"], [0.72, "#c23a55"], [1, "#73203b"]]);
  ctx.beginPath();
  ctx.moveTo(3, 1);
  ctx.bezierCurveTo(13, -25, 35, -42, 49, -33);
  ctx.bezierCurveTo(62, -22, 48, 5, 10, 8);
  ctx.closePath();
  ctx.fillStyle = loopR;
  ctx.fill();
  ctx.strokeStyle = "rgba(43,7,19,0.68)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(15, -14);
  ctx.bezierCurveTo(25, -29, 39, -35, 47, -28);
  ctx.strokeStyle = "rgba(255,206,212,0.7)";
  ctx.lineWidth = 2.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(9, 1);
  ctx.bezierCurveTo(25, -3, 39, -14, 47, -25);
  ctx.strokeStyle = "rgba(61,10,27,0.55)";
  ctx.lineWidth = 2.4;
  ctx.stroke();
  // narrow cool reflection where loop turns up
  ctx.beginPath();
  ctx.moveTo(41, -35);
  ctx.quadraticCurveTo(52, -28, 49, -17);
  ctx.strokeStyle = "rgba(190,225,238,0.46)";
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // berries clustered at the root of the leaves
  const berries = [[17, -9, 7.6], [28, -3, 6.4], [16, 2, 5.8]];
  for (let i = 0; i < berries.length; i++) {
    const [bx, by, br] = berries[i];
    softEllipse(ctx, bx + 2, by + 3, br * 1.8, br * 1.6, [0, "rgba(4,3,10,0.5)", 1, "rgba(4,3,10,0)"]);
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, TAU);
    ctx.fillStyle = radial(ctx, bx - br * 0.28, by - br * 0.35, 0.5, br * 1.12, [
      [0, "#ffc1ba"], [0.16, "#f26375"], [0.42, "#c62c4c"], [0.78, "#75152f"], [1, "#360c1a"],
    ]);
    ctx.fill();
    ctx.strokeStyle = "rgba(36,6,17,0.62)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(bx - br * 0.3, by - br * 0.38, br * 0.26, br * 0.17, -0.55, 0, TAU);
    ctx.fillStyle = "rgba(255,241,233,0.92)";
    ctx.fill();
    if (detailK > 0.65) {
      ctx.beginPath();
      ctx.arc(bx + br * 0.28, by + br * 0.28, br * 0.11, 0, TAU);
      ctx.fillStyle = "rgba(102,224,214,0.55)";
      ctx.fill();
    }
  }

  // central knot — plump wrapped satin
  ctx.beginPath();
  ctx.moveTo(-6, -7);
  ctx.bezierCurveTo(1, -11, 9, -10, 12, -5);
  ctx.bezierCurveTo(15, 1, 11, 10, 4, 11);
  ctx.bezierCurveTo(-4, 12, -10, 5, -8, -1);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, -8, -8, 12, 11, [[0, "#5e162d"], [0.3, "#c53b58"], [0.54, "#f36f84"], [0.72, "#be3452"], [1, "#60192f"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(43,7,19,0.68)";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-3, -5);
  ctx.quadraticCurveTo(2, -8, 6, -5);
  ctx.strokeStyle = "rgba(255,216,220,0.72)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-2, 3);
  ctx.quadraticCurveTo(3, 7, 8, 3);
  ctx.strokeStyle = "rgba(55,8,23,0.5)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // tiny loose dew speck on the right loop
  if (detailK > 0.72) paintGlint(ctx, 35, -27, 5.5, 0.42, "210,236,245", false);
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────────────────────
// 1) Carriage lantern — foreground brass lantern, 600×900 logical canvas
//    Ground contact anchor = (300, 790). All coordinates below are logical px.
// ─────────────────────────────────────────────────────────────────────────────

function traceCarriageHandle(ctx) {
  ctx.beginPath();
  ctx.moveTo(229, 221);
  ctx.bezierCurveTo(193, 180, 191, 110, 239, 79);
  ctx.bezierCurveTo(268, 61, 333, 61, 362, 81);
  ctx.bezierCurveTo(410, 109, 409, 180, 372, 222);
}

function paintCarriageGroundBack(ctx, rng, detailK) {
  // Warm spill pooled on the snowfield — kept inside the canvas so it blends into the
  // painted ground of the scene without a hard cutoff.
  softEllipse(ctx, 300, 821, 252, 65, [
    0, "rgba(255,185,100,0.27)",
    0.3, "rgba(255,192,112,0.18)",
    0.62, "rgba(241,152,86,0.075)",
    1, "rgba(235,139,76,0)",
  ], "lighter");
  softEllipse(ctx, 300, 812, 178, 39, [
    0, "rgba(255,214,139,0.26)",
    0.42, "rgba(255,189,105,0.13)",
    1, "rgba(255,174,88,0)",
  ], "lighter");
  // Soft reflected candle-light streak below the plinth (snow/ice wet-look bounce)
  softEllipse(ctx, 300, 844, 35, 43, [
    0, "rgba(255,213,134,0.33)",
    0.38, "rgba(255,187,102,0.17)",
    1, "rgba(255,187,102,0)",
  ], "lighter");
  softEllipse(ctx, 266, 838, 14, 28, [0, "rgba(255,223,158,0.21)", 1, "rgba(255,197,112,0)"], "lighter");
  softEllipse(ctx, 335, 840, 15, 29, [0, "rgba(255,223,158,0.19)", 1, "rgba(255,197,112,0)"], "lighter");
  softEllipse(ctx, 300, 858, 56, 20, [0, "rgba(255,219,147,0.18)", 1, "rgba(255,196,108,0)"], "lighter");

  // Contact shadow directly under the foot, then a tighter occlusion core.
  softEllipse(ctx, 302, 794, 122, 26, [
    0, "rgba(1,4,12,0.8)",
    0.52, "rgba(2,6,14,0.52)",
    0.82, "rgba(3,8,17,0.17)",
    1, "rgba(3,8,17,0)",
  ]);
  softEllipse(ctx, 300, 791, 78, 12, [0, "rgba(0,3,8,0.72)", 1, "rgba(0,3,8,0)"]);

  // Cold snow ridges catching the pure night light around the pool.
  softEllipse(ctx, 133, 825, 66, 9, [0, "rgba(171,213,234,0.29)", 1, "rgba(171,213,234,0)"], "lighter");
  softEllipse(ctx, 472, 819, 62, 8, [0, "rgba(156,200,224,0.22)", 1, "rgba(156,200,224,0)"], "lighter");
  softEllipse(ctx, 190, 858, 88, 7, [0, "rgba(197,222,235,0.16)", 1, "rgba(197,222,235,0)"], "lighter");
  softEllipse(ctx, 405, 852, 74, 6, [0, "rgba(197,222,235,0.14)", 1, "rgba(197,222,235,0)"], "lighter");

  // Scattered snow grains, some amber-lit close to the lantern, some blue further out.
  const grains = Math.round(48 * detailK) + 12;
  for (let i = 0; i < grains; i++) {
    const ang = rng() * TAU;
    const rad = Math.sqrt(rng());
    const x = 300 + Math.cos(ang) * rad * 218;
    const y = 817 + Math.sin(ang) * rad * 49;
    const warm = Math.abs(x - 300) < 126 && Math.abs(y - 821) < 42;
    const r = 0.75 + rng() * 1.45;
    const a = (warm ? 0.28 : 0.19) + rng() * 0.17;
    softEllipse(ctx, x, y, r * 2.1, r * 1.5,
      [0, warm ? `rgba(255,224,159,${a.toFixed(3)})` : `rgba(199,229,242,${a.toFixed(3)})`, 1, "rgba(255,255,255,0)"],
      "lighter");
  }

  // A few hairline sweep arcs add the grain of wind-combed snow.
  ctx.save();
  ctx.lineCap = "round";
  for (let i = 0; i < 7; i++) {
    const y = 800 + i * 8.5 + (i % 2) * 2;
    const left = 140 + (i % 3) * 21;
    const right = 446 - (i % 4) * 17;
    ctx.beginPath();
    ctx.moveTo(left, y + 4);
    ctx.quadraticCurveTo(300, y + 13 + (i % 2) * 3, right, y);
    ctx.strokeStyle = i < 4 ? "rgba(255,198,125,0.085)" : "rgba(179,215,235,0.075)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.restore();
}

function paintCarriageHandle(ctx, detailK) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // broad dark drop and soft warm bounce on the upper arch
  traceCarriageHandle(ctx);
  ctx.strokeStyle = "rgba(0,2,7,0.5)";
  ctx.lineWidth = 22;
  ctx.shadowColor = "rgba(255,176,94,0.18)";
  ctx.shadowBlur = 9;
  ctx.stroke();
  ctx.shadowBlur = 0;
  // main cast-brass arch
  traceCarriageHandle(ctx);
  ctx.strokeStyle = linear(ctx, 205, 76, 396, 223, [
    0, "#2a1c12",
    0.14, "#7e5c31",
    0.31, "#d9b672",
    0.47, "#f0d491",
    0.58, "#9a7641",
    0.73, "#6b4b28",
    0.86, "#c49d5c",
    1, "#402b18",
  ]);
  ctx.lineWidth = 14.5;
  ctx.stroke();
  // recessed central groove gives the round bar volume
  traceCarriageHandle(ctx);
  ctx.strokeStyle = "rgba(38,22,10,0.45)";
  ctx.lineWidth = 6.2;
  ctx.stroke();
  // bright inner shoulder reflection
  ctx.beginPath();
  ctx.moveTo(225, 213);
  ctx.bezierCurveTo(195, 172, 199, 112, 242, 84);
  ctx.bezierCurveTo(268, 68, 315, 65, 342, 73);
  ctx.strokeStyle = linear(ctx, 219, 72, 358, 180, [
    0, "rgba(255,225,165,0.2)",
    0.22, "rgba(255,240,196,0.78)",
    0.46, "rgba(255,244,211,0.9)",
    0.72, "rgba(255,226,168,0.34)",
    1, "rgba(255,226,168,0.04)",
  ]);
  ctx.lineWidth = 2.8;
  ctx.stroke();
  // cold moonlit outside rim along the left/top curve
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.beginPath();
  ctx.moveTo(229, 203);
  ctx.bezierCurveTo(201, 167, 200, 111, 239, 81);
  ctx.bezierCurveTo(258, 68, 280, 64, 303, 64);
  ctx.strokeStyle = linear(ctx, 204, 190, 286, 60, [[0, "rgba(149,205,234,0.1)"], [0.45, "rgba(183,226,246,0.75)"], [1, "rgba(228,248,255,0.65)"]]);
  ctx.lineWidth = 1.9;
  ctx.stroke();
  ctx.restore();
  // second, narrower highlight on the right shoulder (warmer)
  ctx.beginPath();
  ctx.moveTo(374, 144);
  ctx.bezierCurveTo(388, 171, 381, 197, 366, 214);
  ctx.strokeStyle = "rgba(255,226,172,0.49)";
  ctx.lineWidth = 2;
  ctx.stroke();
  // patina ticks and tiny file marks
  if (detailK > 0.58) {
    const ticks = [[211, 144, 5, -2], [218, 188, 5, 4], [305, 59, 6, 1], [359, 91, 5, 4], [393, 157, 4, 4], [231, 90, 4, -3]];
    for (let i = 0; i < ticks.length; i++) {
      const [x, y, dx, dy] = ticks[i];
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx, y + dy);
      ctx.strokeStyle = i % 2 ? "rgba(255,238,196,0.36)" : "rgba(31,47,40,0.4)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  // hinge lugs bolted onto the cap shoulders
  for (const side of [-1, 1]) {
    const hx = 300 + side * 77;
    softEllipse(ctx, hx + side * 2, 193, 21, 30, [0, "rgba(0,2,8,0.5)", 1, "rgba(0,2,8,0)"]);
    fillRoundRect(ctx, hx - 11, 194, 22, 34, 7,
      linear(ctx, hx - 11, 0, hx + 11, 0, [[0, "#271a10"], [0.28, "#8a693d"], [0.48, "#e3c27e"], [0.65, "#b28a4d"], [1, "#3a2817"]]));
    strokeRoundRect(ctx, hx - 11, 194, 22, 34, 7, "rgba(7,7,8,0.68)", 2);
    ctx.beginPath();
    ctx.moveTo(hx - 6, 199);
    ctx.lineTo(hx - 7, 221);
    ctx.strokeStyle = "rgba(181,222,241,0.54)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    paintRivet(ctx, hx, 204, 3.7, true);
    paintRivet(ctx, hx, 219, 4.2, true);
  }
  ctx.restore();
}

function paintCarriageChimney(ctx, detailK) {
  ctx.save();
  ctx.lineJoin = "round";
  // tiny urn finial above the rain dome
  softEllipse(ctx, 300, 109, 16, 14, [0, "rgba(255,202,114,0.35)", 1, "rgba(255,202,114,0)"], "lighter");
  ctx.beginPath();
  ctx.ellipse(300, 112, 9.5, 8.2, 0, 0, TAU);
  ctx.fillStyle = radial(ctx, 297, 108, 1, 11, [[0, "#fff0c4"], [0.3, "#d9b774"], [0.66, "#795a32"], [1, "#201812"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(8,8,10,0.6)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  fillRoundRect(ctx, 292, 118, 16, 14, 4, linear(ctx, 292, 0, 308, 0, [[0, "#2a1d12"], [0.45, "#b18a4e"], [0.64, "#e5c580"], [1, "#3c2a18"]]));
  strokeRoundRect(ctx, 292, 118, 16, 14, 4, "rgba(8,8,10,0.55)", 1.5);

  // pierced rain-dome hood
  const dome = () => {
    ctx.beginPath();
    ctx.moveTo(262, 158);
    ctx.bezierCurveTo(264, 143, 279, 133, 300, 131);
    ctx.bezierCurveTo(321, 133, 336, 143, 338, 158);
    ctx.closePath();
  };
  softEllipse(ctx, 300, 153, 54, 18, [0, "rgba(0,2,8,0.52)", 1, "rgba(0,2,8,0)"]);
  dome();
  ctx.fillStyle = linear(ctx, 260, 150, 340, 145, [
    0, "#1b2731", 0.16, "#4b5858", 0.34, "#a58956", 0.48, "#d9b979",
    0.6, "#9c7b48", 0.78, "#56412a", 1, "#1e1a17",
  ]);
  ctx.fill();
  ctx.save();
  dome();
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(300, 129);
  ctx.bezierCurveTo(320, 135, 337, 145, 338, 160);
  ctx.strokeStyle = "rgba(20,13,9,0.55)";
  ctx.lineWidth = 2.4;
  ctx.stroke();
  // three crescent vent slots glowing faintly from within
  for (const vx of [280, 300, 320]) {
    softEllipse(ctx, vx, 151, 11, 12, [0, "rgba(255,190,91,0.5)", 1, "rgba(255,190,91,0)"], "lighter");
    roundedRectPath(ctx, vx - 3.1, 143, 6.2, 12.5, 3);
    ctx.fillStyle = linear(ctx, vx, 143, vx, 156, [[0, "#3c2316"], [0.38, "#bd6e2f"], [0.7, "#ffd17f"], [1, "#ffe8aa"]]);
    ctx.fill();
    ctx.strokeStyle = "rgba(18,12,9,0.8)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  // cold upper-left rim on the dome
  ctx.beginPath();
  ctx.moveTo(266, 154);
  ctx.bezierCurveTo(270, 141, 282, 134, 300, 132);
  ctx.strokeStyle = "rgba(184,224,243,0.66)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();

  // chimney stack tapering down to the crown
  softEllipse(ctx, 300, 183, 48, 17, [0, "rgba(0,2,8,0.4)", 1, "rgba(0,2,8,0)"]);
  const stack = [[278, 156], [322, 156], [334, 191], [266, 191]];
  fillPoly(ctx, stack, linear(ctx, 266, 0, 334, 0, [
    0, "#1b2831", 0.18, "#516167", 0.34, "#b29965", 0.5, "#7f663e",
    0.64, "#c19855", 0.8, "#675133", 0.94, "#25231e", 1, "#10151a",
  ]));
  ctx.save();
  tracePoly(ctx, stack, true);
  ctx.clip();
  // vertical flutes
  for (const fx of [282, 291, 309, 318]) {
    ctx.beginPath();
    ctx.moveTo(fx, 159);
    ctx.lineTo(lerp(266, 282, 0) + fx * 0 + (fx - 300) * 0.35 + 300, 192);
    ctx.strokeStyle = "rgba(21,15,12,0.48)";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx - 1.8, 159);
    ctx.lineTo(fx - 1.8 + (fx - 300) * 0.35, 191);
    ctx.strokeStyle = "rgba(255,232,182,0.42)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  // three tall lancet vents, lit from the flame below
  const vents = [287, 300, 313];
  for (let i = 0; i < vents.length; i++) {
    const vx = vents[i];
    softEllipse(ctx, vx, 176, 11, 15, [0, "rgba(255,184,85,0.48)", 1, "rgba(255,184,85,0)"], "lighter");
    ctx.beginPath();
    ctx.moveTo(vx - 3.6, 185);
    ctx.lineTo(vx - 3.6, 170);
    ctx.quadraticCurveTo(vx - 3.6, 164, vx, 162.5);
    ctx.quadraticCurveTo(vx + 3.6, 164, vx + 3.6, 170);
    ctx.lineTo(vx + 3.6, 185);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, vx, 163, vx, 186, [
      0, "#3a2216", 0.3, "#a85925", 0.6, "#ffd180", 0.84, "#fff0bd", 1, "#f4aa50",
    ]);
    ctx.fill();
    ctx.strokeStyle = "rgba(16,11,9,0.84)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(vx - 1.6, 185);
    ctx.lineTo(vx - 1.6, 170);
    ctx.strokeStyle = "rgba(255,244,205,0.49)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
  // cold steel-brass rim on the left flank
  ctx.beginPath();
  ctx.moveTo(280, 157);
  ctx.lineTo(270, 189);
  ctx.strokeStyle = "rgba(174,219,240,0.58)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // snow dollop draped over the rain dome
  const snowTop = () => {
    ctx.beginPath();
    ctx.moveTo(263, 155);
    ctx.bezierCurveTo(261, 148, 270, 141, 281, 139);
    ctx.bezierCurveTo(287, 132, 301, 129, 311, 134);
    ctx.bezierCurveTo(322, 131, 335, 138, 339, 147);
    ctx.bezierCurveTo(342, 151, 338, 156, 331, 157);
    ctx.bezierCurveTo(314, 161, 288, 162, 272, 159);
    ctx.quadraticCurveTo(265, 159, 263, 155);
    ctx.closePath();
  };
  snowTop();
  ctx.fillStyle = linear(ctx, 300, 130, 300, 161, [[0, "#fbfeff"], [0.4, "#e3f2f9"], [0.75, "#b2d2e3"], [1, "#719bb6"]]);
  ctx.fill();
  ctx.save();
  snowTop();
  ctx.clip();
  softEllipse(ctx, 282, 140, 20, 8, [0, "rgba(255,255,255,0.76)", 1, "rgba(255,255,255,0)"]);
  softEllipse(ctx, 314, 154, 28, 6, [0, "rgba(89,134,163,0.5)", 1, "rgba(89,134,163,0)"]);
  ctx.restore();
  ctx.strokeStyle = "rgba(229,246,252,0.8)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(267, 149);
  ctx.quadraticCurveTo(278, 138, 291, 137);
  ctx.stroke();

  // crown collar below the stack, pierced with three lozenges
  softEllipse(ctx, 300, 214, 66, 17, [0, "rgba(0,2,8,0.46)", 1, "rgba(0,2,8,0)"]);
  const collar = [[252, 188], [348, 188], [363, 222], [237, 222]];
  fillPoly(ctx, collar, linear(ctx, 237, 0, 363, 0, [
    0, "#17232d", 0.16, "#48575a", 0.31, "#a38a59", 0.46, "#d9bb7c",
    0.57, "#9a7a46", 0.72, "#5a4a31", 0.88, "#2d3437", 1, "#0f171e",
  ]));
  ctx.save();
  tracePoly(ctx, collar, true);
  ctx.clip();
  softEllipse(ctx, 300, 211, 75, 13, [0, "rgba(162,199,213,0.15)", 1, "rgba(162,199,213,0)"], "screen");
  for (const vx of [270, 300, 330]) {
    ctx.save();
    ctx.translate(vx, 208);
    ctx.rotate(vx === 300 ? 0 : (vx < 300 ? -0.16 : 0.16));
    softEllipse(ctx, 0, 0, 19, 15, [0, vx === 300 ? "rgba(255,193,92,0.58)" : "rgba(255,174,78,0.38)", 1, "rgba(255,174,78,0)"], "lighter");
    roundedRectPath(ctx, -9, -9, 18, 18, 5);
    ctx.fillStyle = radial(ctx, 0, 4, 1, 14, [[0, "#fff2bb"], [0.4, "#ffc66c"], [0.78, "#b7612a"], [1, "#512818"]]);
    ctx.fill();
    ctx.strokeStyle = "rgba(17,11,9,0.88)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.strokeStyle = "rgba(247,217,154,0.66)";
    ctx.lineWidth = 1;
    ctx.strokeRect(-5.5, -5.5, 11, 11);
    // little cross mullion inside each pierced lozenge
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(0, 7.5);
    ctx.strokeStyle = "rgba(66,33,17,0.62)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();
  }
  // vertical brass ribs and cold rim
  for (const rx of [255, 283, 317, 345]) {
    ctx.beginPath();
    ctx.moveTo(rx, 190);
    ctx.lineTo(rx + (rx - 300) * 0.2, 221);
    ctx.strokeStyle = rx < 300 ? "rgba(196,227,240,0.5)" : "rgba(39,26,15,0.46)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
  // collar lip bands
  strokePoly(ctx, [[253, 190], [347, 190]], "rgba(255,231,177,0.58)", 1.8);
  strokePoly(ctx, [[241, 218], [359, 218]], "rgba(16,12,10,0.6)", 2.2);
  ctx.restore();
}

function paintCarriageRoof(ctx, detailK) {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const traceRoof = () => {
    ctx.beginPath();
    ctx.moveTo(264, 212);
    ctx.lineTo(336, 212);
    ctx.bezierCurveTo(348, 227, 371, 246, 398, 266);
    ctx.bezierCurveTo(424, 284, 450, 294, 463, 301);
    ctx.quadraticCurveTo(470, 313, 455, 328);
    ctx.quadraticCurveTo(300, 348, 145, 328);
    ctx.quadraticCurveTo(130, 313, 137, 301);
    ctx.bezierCurveTo(150, 294, 176, 284, 202, 266);
    ctx.bezierCurveTo(229, 246, 252, 227, 264, 212);
    ctx.closePath();
  };
  softEllipse(ctx, 302, 330, 190, 22, [0, "rgba(0,2,8,0.56)", 1, "rgba(0,2,8,0)"]);

  // base roof fill, warm in the middle, cold steel on the far flank
  traceRoof();
  ctx.fillStyle = linear(ctx, 134, 300, 466, 300, [
    0, "#0f1820", 0.1, "#23333e", 0.24, "#5a5c4f", 0.39, "#967746",
    0.49, "#cdb079", 0.58, "#a07e49", 0.7, "#6c5131", 0.84, "#343430", 0.95, "#18242c", 1, "#0b1219",
  ]);
  ctx.fill();
  ctx.save();
  traceRoof();
  ctx.clip();

  // central raised facet, lit from the candle below
  fillPoly(ctx, [[270, 210], [330, 210], [378, 292], [384, 338], [216, 338], [222, 292]],
    linear(ctx, 300, 220, 300, 334, [
      0, "rgba(255,226,158,0.82)", 0.22, "rgba(208,170,100,0.7)",
      0.55, "rgba(140,105,61,0.68)", 0.82, "rgba(58,42,28,0.55)", 1, "rgba(22,18,16,0.42)",
    ]));
  // two receding side facets
  fillPoly(ctx, [[264, 212], [222, 292], [144, 302], [134, 327], [218, 332]],
    linear(ctx, 136, 280, 256, 250, [[0, "rgba(8,18,28,0.74)"], [0.45, "rgba(35,63,75,0.45)"], [1, "rgba(126,132,113,0.08)"]]));
  fillPoly(ctx, [[336, 212], [378, 292], [459, 302], [466, 327], [382, 332]],
    linear(ctx, 342, 245, 465, 315, [[0, "rgba(100,85,57,0.16)"], [0.55, "rgba(34,29,24,0.48)"], [1, "rgba(7,14,21,0.7)"]]));
  // rounded pagoda ridge lines with embossed twin highlights
  for (const side of [-1, 1]) {
    const sx = 300 + side * 31;
    ctx.beginPath();
    ctx.moveTo(sx, 215);
    ctx.bezierCurveTo(sx + side * 22, 241, sx + side * 56, 273, sx + side * 78, 296);
    ctx.bezierCurveTo(sx + side * 85, 306, sx + side * 88, 316, sx + side * 89, 329);
    ctx.strokeStyle = "rgba(35,24,14,0.72)";
    ctx.lineWidth = 4.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sx - side * 1.7, 216);
    ctx.bezierCurveTo(sx + side * 20, 242, sx + side * 54, 273, sx + side * 75, 296);
    ctx.strokeStyle = side < 0 ? "rgba(191,228,243,0.58)" : "rgba(255,234,183,0.66)";
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  // central crease and chased leaf-scale filigree
  ctx.beginPath();
  ctx.moveTo(300, 216);
  ctx.lineTo(300, 316);
  ctx.strokeStyle = "rgba(47,31,17,0.3)";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(298.2, 216);
  ctx.lineTo(298.2, 316);
  ctx.strokeStyle = "rgba(255,239,197,0.48)";
  ctx.lineWidth = 1.25;
  ctx.stroke();
  const scaleRows = detailK > 0.6 ? 4 : 2;
  for (let row = 0; row < scaleRows; row++) {
    const y = 244 + row * 12;
    const half = 32 + row * 10;
    for (let sx = -half; sx <= half; sx += 25) {
      const px = 300 + sx + ((row & 1) ? 8 : 0);
      ctx.beginPath();
      ctx.moveTo(px - 9, y + 7);
      ctx.quadraticCurveTo(px, y - 4, px + 9, y + 7);
      ctx.strokeStyle = "rgba(42,27,14,0.46)";
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px - 8, y + 5.4);
      ctx.quadraticCurveTo(px, y - 4.6, px + 8, y + 5.4);
      ctx.strokeStyle = "rgba(255,229,171,0.38)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  // broad spill of candle light on the underside of the roof
  softEllipse(ctx, 300, 329, 150, 22, [0, "rgba(255,193,96,0.48)", 0.48, "rgba(255,170,73,0.23)", 1, "rgba(255,154,60,0)"], "lighter");

  // heavy eave rail — a curved band following the pagoda silhouette
  ctx.beginPath();
  ctx.moveTo(130, 307);
  ctx.quadraticCurveTo(300, 320, 470, 307);
  ctx.lineTo(466, 332);
  ctx.quadraticCurveTo(300, 354, 134, 332);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, 300, 299, 300, 344, [
    0, "#ffe4a7", 0.14, "#d4ad68", 0.35, "#8c6738", 0.58, "#3c2b1b",
    0.78, "#775733", 0.92, "#b89458", 1, "#322317",
  ]);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(139, 305);
  ctx.quadraticCurveTo(300, 319, 461, 305);
  ctx.strokeStyle = "rgba(255,240,198,0.74)";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(147, 329);
  ctx.quadraticCurveTo(300, 348, 453, 329);
  ctx.strokeStyle = "rgba(12,10,10,0.66)";
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.restore();

  // cold-blue outside rim tracing the flared left tip
  ctx.beginPath();
  ctx.moveTo(140, 305);
  ctx.bezierCurveTo(132, 312, 132, 320, 143, 328);
  ctx.bezierCurveTo(160, 334, 186, 338, 212, 341);
  ctx.strokeStyle = linear(ctx, 130, 304, 222, 342, [[0, "rgba(194,231,248,0.86)"], [0.46, "rgba(157,207,230,0.58)"], [1, "rgba(128,177,201,0.06)"]]);
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(460, 303);
  ctx.quadraticCurveTo(467, 311, 460, 322);
  ctx.strokeStyle = "rgba(184,217,232,0.34)";
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // scalloped brass drops along the eave edge
  const dropCount = detailK > 0.6 ? 11 : 7;
  for (let i = 0; i < dropCount; i++) {
    const t = dropCount === 1 ? 0.5 : i / (dropCount - 1);
    const x = lerp(170, 430, t);
    const edgeY = 328 + Math.sin(t * Math.PI) * 16.5;
    softEllipse(ctx, x + 2, edgeY + 8, 10, 12, [0, "rgba(0,2,6,0.44)", 1, "rgba(0,2,6,0)"]);
    ctx.beginPath();
    ctx.moveTo(x - 6, edgeY - 1);
    ctx.quadraticCurveTo(x - 7.5, edgeY + 8, x, edgeY + 14.5);
    ctx.quadraticCurveTo(x + 7.5, edgeY + 8, x + 6, edgeY - 1);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, x - 7, edgeY, x + 7, edgeY + 14, [
      0, "#231b14", 0.25, "#e0bc75", 0.5, "#916c3a", 0.75, "#c79e5d", 1, "#302216",
    ]);
    ctx.fill();
    ctx.strokeStyle = "rgba(18,13,10,0.55)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // icicles on the cold left eave and two on the right
  const icicles = detailK > 0.6
    ? [[173, 332, 19, 5], [191, 337, 12, 3.5], [416, 338, 15, 4.2], [436, 330, 22, 5.6], [446, 322, 9, 3]]
    : [[176, 333, 16, 4.4], [432, 332, 18, 4.8]];
  for (let i = 0; i < icicles.length; i++) {
    const [x, y, len, w] = icicles[i];
    ctx.beginPath();
    ctx.moveTo(x - w, y);
    ctx.quadraticCurveTo(x - w * 0.4, y + len * 0.55, x + w * 0.12, y + len);
    ctx.quadraticCurveTo(x + w * 0.45, y + len * 0.5, x + w, y);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, x, y, x, y + len, [[0, "rgba(226,246,253,0.84)"], [0.45, "rgba(173,219,238,0.55)"], [1, "rgba(133,191,220,0.06)"]]);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - w * 0.55, y + 1);
    ctx.lineTo(x - 0.2, y + len * 0.76);
    ctx.strokeStyle = "rgba(250,254,255,0.62)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // ── snow cap resting across the roof: cool, puffy, with crisp wet-blue underside
  const traceSnowCap = () => {
    ctx.beginPath();
    ctx.moveTo(162, 305);
    ctx.bezierCurveTo(166, 290, 182, 280, 203, 272);
    ctx.bezierCurveTo(216, 258, 236, 248, 257, 245);
    ctx.bezierCurveTo(267, 230, 287, 220, 307, 225);
    ctx.bezierCurveTo(331, 220, 355, 231, 369, 248);
    ctx.bezierCurveTo(390, 256, 405, 271, 418, 288);
    ctx.bezierCurveTo(425, 295, 433, 300, 439, 303);
    ctx.bezierCurveTo(418, 313, 394, 315, 369, 308);
    ctx.bezierCurveTo(344, 319, 311, 321, 284, 312);
    ctx.bezierCurveTo(255, 322, 217, 320, 190, 312);
    ctx.bezierCurveTo(178, 309, 169, 307, 162, 305);
    ctx.closePath();
  };
  ctx.save();
  ctx.shadowColor = "rgba(4,10,19,0.66)";
  ctx.shadowBlur = 11;
  ctx.shadowOffsetY = 6;
  traceSnowCap();
  ctx.fillStyle = linear(ctx, 300, 218, 300, 322, [
    0, "#fbfeff", 0.26, "#ebf7fc", 0.55, "#cbe4f0", 0.8, "#9fc3d8", 0.94, "#7da6c0", 1, "#6690ab",
  ]);
  ctx.fill();
  ctx.restore();
  ctx.save();
  traceSnowCap();
  ctx.clip();
  // pillowy highlights, one for each accumulation lobe
  softEllipse(ctx, 227, 274, 35, 15, [0, "rgba(255,255,255,0.74)", 1, "rgba(255,255,255,0)"]);
  softEllipse(ctx, 286, 243, 37, 16, [0, "rgba(255,255,255,0.88)", 1, "rgba(255,255,255,0)"]);
  softEllipse(ctx, 346, 256, 34, 15, [0, "rgba(252,255,255,0.72)", 1, "rgba(255,255,255,0)"]);
  softEllipse(ctx, 390, 287, 31, 10, [0, "rgba(246,253,255,0.54)", 1, "rgba(246,253,255,0)"]);
  // blue hollows between lobes
  softEllipse(ctx, 260, 309, 28, 15, [0, "rgba(97,145,176,0.58)", 0.58, "rgba(98,146,176,0.25)", 1, "rgba(93,138,167,0)"]);
  softEllipse(ctx, 323, 310, 32, 17, [0, "rgba(85,132,163,0.62)", 0.6, "rgba(92,138,166,0.25)", 1, "rgba(91,136,164,0)"]);
  softEllipse(ctx, 378, 305, 22, 11, [0, "rgba(83,127,158,0.5)", 1, "rgba(83,127,158,0)"]);
  softEllipse(ctx, 199, 303, 22, 10, [0, "rgba(96,140,168,0.44)", 1, "rgba(96,140,168,0)"]);
  // warm candle bounce along the overhanging lip
  softEllipse(ctx, 303, 319, 86, 10, [0, "rgba(255,204,128,0.24)", 1, "rgba(255,188,107,0)"], "lighter");
  ctx.restore();
  // crisp snow crest strokes
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(247,253,255,0.8)";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(169, 301);
  ctx.bezierCurveTo(176, 287, 190, 279, 207, 273);
  ctx.bezierCurveTo(222, 258, 237, 250, 255, 248);
  ctx.bezierCurveTo(269, 233, 287, 226, 303, 227);
  ctx.stroke();
  ctx.strokeStyle = "rgba(190,224,239,0.6)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(312, 227);
  ctx.bezierCurveTo(332, 224, 350, 233, 365, 249);
  ctx.stroke();
  ctx.restore();
  // small extra snow clumps seated on the eave
  for (const [sx, sy, srx, sry] of [[431, 309, 22, 9], [177, 311, 17, 8], [461, 322, 10, 5]]) {
    softEllipse(ctx, sx + 2, sy + 5, srx * 1.15, sry * 1.8, [0, "rgba(5,11,20,0.5)", 1, "rgba(5,11,20,0)"]);
    softEllipse(ctx, sx, sy, srx, sry, [
      0, "rgba(251,254,255,0.98)", 0.55, "rgba(216,237,247,0.95)", 0.86, "rgba(140,181,208,0.85)", 1, "rgba(107,151,181,0)",
    ]);
    softEllipse(ctx, sx - srx * 0.25, sy - sry * 0.25, srx * 0.54, sry * 0.4, [0, "rgba(255,255,255,0.68)", 1, "rgba(255,255,255,0)"]);
  }
  if (detailK > 0.55) {
    paintGlint(ctx, 294, 235, 8.5, 0.5, "226,246,253", true);
    paintGlint(ctx, 431, 301, 6, 0.4, "220,244,254", false);
  }
  ctx.restore();
}

function paintCarriageGallery(ctx, detailK) {
  ctx.save();
  ctx.lineJoin = "round";
  // dark recessed frieze body
  const body = [[159, 333], [441, 333], [432, 386], [168, 386]];
  fillPoly(ctx, body, linear(ctx, 300, 331, 300, 388, [
    0, "#100d0c", 0.35, "#2e2116", 0.58, "#4a301d", 0.82, "#2b1b12", 1, "#0f0c0b",
  ]));
  ctx.save();
  tracePoly(ctx, body, true);
  ctx.clip();
  // inner amber wash from the pierced openings
  softEllipse(ctx, 300, 357, 165, 27, [0, "rgba(255,173,80,0.35)", 0.56, "rgba(238,135,58,0.14)", 1, "rgba(238,135,58,0)"], "lighter");
  // vertical bronze colonnettes separating the lancets
  for (const bx of [176, 196, 231, 276, 323, 368, 403, 424]) {
    ctx.beginPath();
    ctx.moveTo(bx, 339);
    ctx.lineTo(bx + (bx - 300) * 0.07, 381);
    ctx.strokeStyle = "rgba(20,14,10,0.8)";
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx - 1.8, 340);
    ctx.lineTo(bx - 1.8 + (bx - 300) * 0.07, 380);
    ctx.strokeStyle = bx < 300 ? "rgba(171,212,231,0.5)" : "rgba(215,186,132,0.56)";
    ctx.lineWidth = 1.7;
    ctx.stroke();
    paintRivet(ctx, bx, 343, 2.8, bx > 300);
    paintRivet(ctx, bx, 377, 2.9, bx > 300);
  }
  const windows = [213, 255, 300, 345, 387];
  for (let wi = 0; wi < windows.length; wi++) {
    const wx = windows[wi];
    const ww = wi === 2 ? 20 : 15;
    const top = wi === 2 ? 342 : 345;
    const bottom = 374;
    ctx.save();
    ctx.shadowColor = "rgba(255,166,79,0.85)";
    ctx.shadowBlur = 10 * detailK;
    ctx.beginPath();
    ctx.moveTo(wx - ww, bottom - 3);
    ctx.lineTo(wx - ww, top + 11);
    ctx.quadraticCurveTo(wx - ww, top + 2, wx, top);
    ctx.quadraticCurveTo(wx + ww, top + 2, wx + ww, top + 11);
    ctx.lineTo(wx + ww, bottom - 3);
    ctx.quadraticCurveTo(wx, bottom + 4, wx - ww, bottom - 3);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, wx, top, wx, bottom, [
      0, "#6e351c", 0.18, "#c36a2a", 0.42, "#ffc15f", 0.64, "#ffe7a2",
      0.82, "#ffd078", 1, "#b95e28",
    ]);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(32,18,11,0.86)";
    ctx.lineWidth = 3.6;
    ctx.stroke();
    ctx.strokeStyle = "rgba(229,189,117,0.72)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // fine inner mullion, the pierced silhouette
    ctx.beginPath();
    ctx.moveTo(wx, top + 6);
    ctx.lineTo(wx, bottom + 2);
    ctx.strokeStyle = "rgba(72,34,16,0.58)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx - ww + 2, top + 17);
    ctx.lineTo(wx + ww - 2, top + 17);
    ctx.strokeStyle = "rgba(69,31,15,0.45)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // hot lower-inner rim
    ctx.beginPath();
    ctx.moveTo(wx - ww + 3, bottom - 5);
    ctx.quadraticCurveTo(wx, bottom + 0.5, wx + ww - 3, bottom - 5);
    ctx.strokeStyle = "rgba(255,249,213,0.72)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  // tiny interleaved pierced pinholes
  for (const cx of [234, 277, 323, 366]) {
    softEllipse(ctx, cx, 356, 9, 11, [0, "rgba(255,188,88,0.52)", 1, "rgba(255,188,88,0)"], "lighter");
    ctx.beginPath();
    ctx.arc(cx, 356, 3.3, 0, TAU);
    ctx.fillStyle = "rgba(255,220,148,0.92)";
    ctx.fill();
    ctx.strokeStyle = "rgba(21,14,10,0.9)";
    ctx.lineWidth = 1.7;
    ctx.stroke();
  }
  ctx.restore();

  // top & bottom rail trims with beading
  const topRail = [[159, 331], [441, 331], [438, 342], [162, 342]];
  fillPoly(ctx, topRail, linear(ctx, 300, 330, 300, 343, [
    0, "#fff0c5", 0.2, "#c39b5b", 0.56, "#765631", 0.85, "#302216", 1, "#1a130e",
  ]));
  const botRail = [[166, 376], [434, 376], [432, 389], [168, 389]];
  fillPoly(ctx, botRail, linear(ctx, 300, 375, 300, 390, [
    0, "#e1be79", 0.22, "#a37e47", 0.55, "#4e3822", 0.8, "#75562f", 1, "#2a1c12",
  ]));
  strokePoly(ctx, [[161, 334], [439, 334]], "rgba(255,238,196,0.72)", 1.5);
  strokePoly(ctx, [[168, 387], [432, 387]], "rgba(10,8,8,0.7)", 1.8);
  const beadCount = detailK > 0.58 ? 19 : 11;
  for (let i = 0; i < beadCount; i++) {
    const t = i / (beadCount - 1);
    paintRivet(ctx, lerp(177, 423, t), 382.2, 2.45, i % 4 !== 1);
  }
  ctx.restore();
}

function paintCarriageGlass(ctx, rng, detailK) {
  ctx.save();
  ctx.lineJoin = "round";
  // deep interior so no transparent pinholes can show through between panes
  fillPoly(ctx, [[165, 393], [435, 393], [448, 693], [153, 693]], "#100c0c");

  // ── side panes, receding outward ───────────────────────────────────────────
  const paneLeft = [[192, 405], [230, 403], [231, 678], [182, 692]];
  ctx.save();
  tracePoly(ctx, paneLeft, true);
  ctx.clip();
  ctx.fillStyle = linear(ctx, 182, 0, 234, 0, [
    0, "#141a22", 0.18, "#2b2623", 0.4, "#56331f", 0.64, "#9f5728", 0.85, "#e08e40", 1, "#ffc46c",
  ]);
  ctx.fillRect(175, 394, 65, 305);
  ctx.fillStyle = linear(ctx, 210, 404, 210, 692, [
    0, "rgba(6,9,14,0.76)", 0.2, "rgba(14,10,10,0.32)", 0.56, "rgba(255,209,130,0.04)", 0.88, "rgba(255,205,126,0.12)", 1, "rgba(25,13,10,0.42)",
  ]);
  ctx.fillRect(175, 394, 65, 305);
  softEllipse(ctx, 227, 543, 24, 130, [0, "rgba(255,230,170,0.72)", 0.38, "rgba(255,174,84,0.36)", 1, "rgba(255,146,55,0)"], "lighter");
  // leaning cold-glass reflections
  fillPoly(ctx, [[202, 413], [214, 411], [205, 625], [194, 650]],
    linear(ctx, 204, 412, 198, 638, [[0, "rgba(176,221,241,0.26)"], [0.5, "rgba(176,221,241,0.09)"], [1, "rgba(176,221,241,0)"]]));
  ctx.beginPath();
  ctx.moveTo(220, 417);
  ctx.quadraticCurveTo(214, 490, 219, 554);
  ctx.strokeStyle = "rgba(250,240,211,0.26)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // lower amber bloom
  softEllipse(ctx, 219, 672, 38, 25, [0, "rgba(255,196,105,0.35)", 1, "rgba(255,170,76,0)"], "lighter");
  ctx.restore();
  strokePoly(ctx, paneLeft, "rgba(7,9,12,0.58)", 2.2, true);
  strokePoly(ctx, [[194, 407], [228, 405]], "rgba(184,225,242,0.36)", 1.3);

  const paneRight = [[416, 404], [447, 412], [456, 692], [417, 679]];
  ctx.save();
  tracePoly(ctx, paneRight, true);
  ctx.clip();
  ctx.fillStyle = linear(ctx, 415, 0, 458, 0, [
    0, "#ffc46c", 0.14, "#e59040", 0.36, "#a75929", 0.58, "#66391f", 0.8, "#27272a", 1, "#111820",
  ]);
  ctx.fillRect(408, 396, 56, 304);
  ctx.fillStyle = linear(ctx, 434, 404, 434, 692, [
    0, "rgba(5,9,14,0.8)", 0.22, "rgba(19,11,10,0.35)", 0.58, "rgba(255,209,130,0.02)", 0.9, "rgba(255,203,124,0.1)", 1, "rgba(24,13,10,0.48)",
  ]);
  ctx.fillRect(408, 396, 56, 304);
  softEllipse(ctx, 420, 542, 22, 132, [0, "rgba(255,219,155,0.51)", 0.4, "rgba(255,164,74,0.29)", 1, "rgba(255,146,55,0)"], "lighter");
  fillPoly(ctx, [[429, 415], [440, 417], [445, 654], [435, 634]],
    linear(ctx, 436, 416, 441, 646, [[0, "rgba(177,218,238,0.22)"], [0.55, "rgba(177,218,238,0.08)"], [1, "rgba(177,218,238,0)"]]));
  ctx.beginPath();
  ctx.moveTo(423, 414);
  ctx.quadraticCurveTo(427, 494, 427, 573);
  ctx.strokeStyle = "rgba(255,244,214,0.22)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  softEllipse(ctx, 435, 674, 34, 22, [0, "rgba(255,187,98,0.27)", 1, "rgba(245,158,71,0)"], "lighter");
  ctx.restore();
  strokePoly(ctx, paneRight, "rgba(6,8,12,0.62)", 2.2, true);

  // ── main front pane ────────────────────────────────────────────────────────
  const paneFront = [[246, 404], [396, 404], [398, 679], [243, 682]];
  ctx.save();
  tracePoly(ctx, paneFront, true);
  ctx.clip();
  ctx.fillStyle = linear(ctx, 300, 402, 300, 684, [
    0, "#111014", 0.11, "#2b1813", 0.23, "#743319", 0.37, "#b95721",
    0.5, "#e48630", 0.61, "#ffb84f", 0.73, "#d9782c", 0.87, "#763218", 1, "#24120f",
  ]);
  ctx.fillRect(236, 398, 172, 292);
  // radiant glow around the flame
  softEllipse(ctx, 300, 553, 168, 232, [
    0, "rgba(255,194,104,0.44)", 0.24, "rgba(255,164,76,0.3)", 0.48, "rgba(238,130,52,0.15)",
    0.76, "rgba(214,105,39,0.045)", 1, "rgba(206,96,36,0)",
  ], "lighter");
  // warm penumbra hugging the flame so the brighter flame/candle silhouette reads
  // against honey-orange glass instead of merging into one milky highlight
  softEllipse(ctx, 300, 552, 62, 88, [
    0, "rgba(255,184,88,0)", 0.5, "rgba(250,151,66,0.11)", 0.78, "rgba(205,96,39,0.12)", 1, "rgba(177,76,32,0)",
  ]);
  // darker top corners and warm lower belly
  softEllipse(ctx, 253, 411, 46, 38, [0, "rgba(4,8,11,0.68)", 0.6, "rgba(5,8,11,0.28)", 1, "rgba(5,8,11,0)"]);
  softEllipse(ctx, 389, 411, 42, 34, [0, "rgba(4,8,11,0.62)", 0.6, "rgba(5,8,11,0.23)", 1, "rgba(5,8,11,0)"]);
  softEllipse(ctx, 308, 682, 92, 20, [0, "rgba(255,188,93,0.44)", 1, "rgba(255,172,72,0)"], "lighter");
  softEllipse(ctx, 325, 552, 83, 140, [0, "rgba(255,211,145,0.12)", 1, "rgba(255,195,112,0)"], "lighter");
  // deep glass refraction bands on either side
  ctx.fillStyle = linear(ctx, 243, 0, 273, 0, [[0, "rgba(10,13,17,0.54)"], [0.5, "rgba(11,13,17,0.16)"], [1, "rgba(11,13,17,0)"]]);
  ctx.fillRect(243, 402, 34, 282);
  ctx.fillStyle = linear(ctx, 368, 0, 399, 0, [[0, "rgba(10,12,16,0)"], [0.5, "rgba(11,12,15,0.16)"], [1, "rgba(9,12,16,0.5)"]]);
  ctx.fillRect(368, 402, 32, 282);
  // large soft tilted window reflection (night sky / snow)
  fillPoly(ctx, [[270, 404], [300, 404], [263, 566], [244, 592]],
    linear(ctx, 291, 402, 252, 577, [[0, "rgba(202,232,246,0.25)"], [0.42, "rgba(197,228,243,0.11)"], [1, "rgba(197,228,243,0)"]]));
  fillPoly(ctx, [[311, 404], [321, 404], [284, 645], [274, 652]],
    linear(ctx, 316, 404, 280, 647, [[0, "rgba(255,249,228,0.17)"], [0.52, "rgba(255,243,214,0.09)"], [1, "rgba(255,243,214,0)"]]));
  fillPoly(ctx, [[364, 407], [378, 407], [354, 507], [348, 494]],
    linear(ctx, 369, 405, 353, 505, [[0, "rgba(179,219,239,0.19)"], [1, "rgba(179,219,239,0)"]]));
  // narrow crisp edge reflections near the left stile and bottom corner
  ctx.beginPath();
  ctx.moveTo(254, 416);
  ctx.quadraticCurveTo(250, 482, 255, 547);
  ctx.strokeStyle = "rgba(247,250,238,0.34)";
  ctx.lineWidth = 2.1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(260, 421);
  ctx.quadraticCurveTo(256, 480, 260, 526);
  ctx.strokeStyle = "rgba(186,225,242,0.26)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(388, 512);
  ctx.quadraticCurveTo(391, 575, 384, 629);
  ctx.strokeStyle = "rgba(255,242,206,0.17)";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(377, 438);
  ctx.quadraticCurveTo(382, 449, 383, 468);
  ctx.strokeStyle = "rgba(207,234,246,0.3)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // faint reflected lantern-like shimmer inside the glass
  softEllipse(ctx, 300, 639, 86, 18, [0, "rgba(255,231,170,0.24)", 1, "rgba(255,196,108,0)"], "lighter");
  // dust motes drifting in the warm air
  paintGlassDust(ctx, rng, Math.round(24 * detailK), 254, 424, 386, 630, true);
  ctx.restore();
  // glass borders: dark gasket + fine cold/warm glints
  strokePoly(ctx, paneFront, "rgba(6,8,11,0.74)", 2.3, true);
  strokePoly(ctx, [[249, 408], [392, 408]], "rgba(190,225,240,0.42)", 1.3);
  strokePoly(ctx, [[247, 677], [394, 675]], "rgba(255,207,127,0.45)", 1.4);

  // ── candle, wick and flame ────────────────────────────────────────────────
  // candle-cup bowl behind the wax column
  const bowl = () => {
    ctx.beginPath();
    ctx.moveTo(263, 637);
    ctx.quadraticCurveTo(266, 654, 287, 658);
    ctx.lineTo(313, 658);
    ctx.quadraticCurveTo(334, 654, 337, 637);
    ctx.closePath();
  };
  softEllipse(ctx, 302, 658, 45, 11, [0, "rgba(3,3,6,0.5)", 1, "rgba(3,3,6,0)"]);
  bowl();
  ctx.fillStyle = linear(ctx, 263, 640, 337, 654, [
    0, "#1c2028", 0.18, "#6d5a3d", 0.38, "#e3c17c", 0.52, "#9e7746", 0.7, "#4d3928", 1, "#17191f",
  ]);
  ctx.fill();
  ctx.strokeStyle = "rgba(9,8,9,0.7)";
  ctx.lineWidth = 2;
  ctx.stroke();
  // pedestal stem and foot
  fillRoundRect(ctx, 294, 656, 12, 15, 3, linear(ctx, 294, 0, 306, 0, [[0, "#1d1e21"], [0.42, "#c29a5b"], [0.64, "#f0d191"], [1, "#3d3024"]]));
  ctx.beginPath();
  ctx.ellipse(300, 671, 28, 7.5, 0, 0, TAU);
  ctx.fillStyle = linear(ctx, 272, 667, 328, 675, [[0, "#1a1b20"], [0.26, "#83643f"], [0.5, "#e5c17c"], [0.72, "#8b6a3f"], [1, "#17171b"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(9,8,9,0.68)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(300, 637.5, 37, 9.7, 0, 0, TAU);
  ctx.fillStyle = linear(ctx, 263, 633, 337, 642, [[0, "#343c42"], [0.2, "#9b855c"], [0.44, "#ffe4a4"], [0.58, "#d3ad6c"], [0.8, "#79613f"], [1, "#262b32"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(9,8,9,0.7)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(300, 637, 28, 6, 0, 0, TAU);
  ctx.fillStyle = "rgba(35,21,13,0.8)";
  ctx.fill();
  // ivory wax column
  const candle = [[287, 594], [313, 594], [315, 639], [285, 639]];
  fillPoly(ctx, candle, linear(ctx, 285, 0, 315, 0, [
    0, "#725b40", 0.14, "#b8925e", 0.32, "#ffe8b2", 0.48, "#f6d79a", 0.7, "#c1965a", 0.9, "#8a6742", 1, "#533e2f",
  ]));
  ctx.save();
  tracePoly(ctx, candle, true);
  ctx.clip();
  softEllipse(ctx, 299, 621, 9, 29, [0, "rgba(255,244,207,0.38)", 1, "rgba(255,239,195,0)"]);
  softEllipse(ctx, 291, 630, 9, 24, [0, "rgba(255,178,86,0.16)", 1, "rgba(255,165,77,0)"], "lighter");
  softEllipse(ctx, 312, 612, 7, 27, [0, "rgba(93,57,32,0.35)", 1, "rgba(93,57,32,0)"]);
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(300, 594, 13, 4.5, 0, 0, TAU);
  ctx.fillStyle = linear(ctx, 287, 591, 313, 598, [[0, "#947147"], [0.36, "#f2d397"], [0.68, "#e2be7e"], [1, "#80603c"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(105,72,37,0.62)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(300, 594.5, 8.5, 2.5, 0, 0, TAU);
  ctx.fillStyle = "rgba(255,239,196,0.48)";
  ctx.fill();
  // wax drips: rounded lobes with translucent rims
  for (const [dx, len, w] of [[-6, 23, 4.4], [3, 14, 3.6], [8, 31, 4.8], [-1, 8, 3.2]]) {
    roundedRectPath(ctx, 300 + dx - w * 0.5, 592, w, len, w * 0.5);
    ctx.fillStyle = linear(ctx, 300 + dx - w, 592, 300 + dx + w, 592 + len, [[0, "#fff3cf"], [0.45, "#e7c187"], [0.82, "#b08750"], [1, "#75542f"]]);
    ctx.fill();
    ctx.strokeStyle = "rgba(95,63,34,0.46)";
    ctx.lineWidth = 1;
    ctx.stroke();
    softEllipse(ctx, 300 + dx - w * 0.1, 592 + len * 0.62, w * 0.28, len * 0.18, [0, "rgba(255,247,216,0.42)", 1, "rgba(255,247,216,0)"]);
  }
  // curled wick
  ctx.beginPath();
  ctx.moveTo(301, 595);
  ctx.bezierCurveTo(303, 590, 297.5, 586, 301, 581);
  ctx.strokeStyle = "#2d1b12";
  ctx.lineWidth = 2.7;
  ctx.lineCap = "round";
  ctx.stroke();
  softEllipse(ctx, 301, 583, 4.6, 4.6, [0, "rgba(255,232,159,0.98)", 0.5, "rgba(255,168,69,0.6)", 1, "rgba(255,150,50,0)"], "lighter");
  // the flame itself
  paintFlameBase(ctx, 300, 589, 48, 80, detailK, 1.6, 0.42);
  // faint glass reflection of the hot core
  softEllipse(ctx, 262, 498, 8, 33, [0, "rgba(255,247,218,0.27)", 1, "rgba(255,244,211,0)"], "lighter");
  ctx.restore();
}

function paintBrassScroll(ctx, tracePath, width = 4) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  tracePath();
  ctx.strokeStyle = "rgba(24,15,10,0.8)";
  ctx.lineWidth = width + 2.8;
  ctx.stroke();
  tracePath();
  ctx.strokeStyle = linear(ctx, 220, 430, 395, 670, [[0, "#f5dc9e"], [0.36, "#bd9555"], [0.7, "#816038"], [1, "#d7b372"]]);
  ctx.lineWidth = width;
  ctx.stroke();
  tracePath();
  ctx.strokeStyle = "rgba(255,242,204,0.62)";
  ctx.lineWidth = Math.max(1, width * 0.28);
  ctx.stroke();
  ctx.restore();
}

function paintCarriageFrame(ctx, detailK) {
  ctx.save();
  ctx.lineJoin = "round";
  // ── four visible pillars (two slightly darker outside corners) ─────────────
  const outerLeft = [[165, 400], [190, 393], [194, 688], [157, 680]];
  const frontLeft = [[219, 394], [248, 388], [247, 687], [213, 692]];
  const frontRight = [[388, 388], [417, 394], [424, 691], [389, 686]];
  const outerRight = [[430, 394], [457, 400], [462, 682], [426, 689]];

  paintMetalBar(ctx, outerLeft, [
    0, "#0d151e", 0.17, "#293c48", 0.38, "#61737b", 0.52, "#b8a173", 0.64, "#695437", 0.82, "#3e3427", 1, "#131a21",
  ], { coolLeft: "rgba(166,220,244,0.82)", coolWidth: 2.2, edge: 2.2 });
  paintMetalBar(ctx, outerRight, [
    0, "#141a1d", 0.16, "#443a2c", 0.35, "#8b6d43", 0.5, "#c6a469", 0.63, "#735b3b", 0.8, "#37444a", 1, "#101a23",
  ], { coolRight: "rgba(168,208,230,0.52)", coolWidth: 1.8, edge: 2.2 });
  paintMetalBar(ctx, frontLeft, [
    0, "#151a20", 0.1, "#4c4539", 0.25, "#9b7c4d", 0.4, "#e8c985", 0.51, "#f9e3aa",
    0.6, "#c7a262", 0.74, "#82633a", 0.88, "#3a2b1d", 1, "#141313",
  ], { coolLeft: "rgba(183,225,244,0.74)", coolWidth: 2.2, warmCenter: 0.47, warmWidth: 2.4, edge: 2.4 });
  paintMetalBar(ctx, frontRight, [
    0, "#171513", 0.1, "#43372a", 0.24, "#82653e", 0.38, "#caa360", 0.5, "#f4daa0",
    0.6, "#bc9659", 0.74, "#6f583a", 0.86, "#45565f", 1, "#101920",
  ], { coolRight: "rgba(170,214,236,0.72)", coolWidth: 2, warmCenter: 0.49, warmWidth: 2.1, edge: 2.4 });

  // collars (cast rings) on the four pillars
  paintPillarCollar(ctx, 180, 176, 414, 17.5, [[0, "#192530"], [0.22, "#697b80"], [0.46, "#e0c892"], [0.6, "#9a7b4b"], [0.82, "#514331"], [1, "#121b24"]]);
  paintPillarCollar(ctx, 233.5, 230, 417, 19.2, [[0, "#251d16"], [0.18, "#816442"], [0.42, "#ecce8c"], [0.55, "#fff0c2"], [0.68, "#b18b52"], [0.86, "#5b432a"], [1, "#1d1712"]]);
  paintPillarCollar(ctx, 403.5, 406.5, 417, 19.5, [[0, "#1a1715"], [0.2, "#755d3e"], [0.42, "#cfaa68"], [0.56, "#f4dfa8"], [0.7, "#a37f4a"], [0.86, "#49545a"], [1, "#101920"]]);
  paintPillarCollar(ctx, 438, 438, 414, 17.2, [[0, "#22201a"], [0.24, "#8d754f"], [0.48, "#d5b77b"], [0.7, "#67543a"], [0.9, "#38474f"], [1, "#111b23"]]);

  paintPillarCollar(ctx, 176, 176, 668, 19, [[0, "#141e27"], [0.2, "#5f7075"], [0.45, "#cbb283"], [0.62, "#806641"], [0.84, "#4d4031"], [1, "#111a22"]]);
  paintPillarCollar(ctx, 230.5, 230, 666, 20.5, [[0, "#231a14"], [0.17, "#765a3b"], [0.42, "#e1c080"], [0.56, "#ffebad"], [0.72, "#a8814c"], [0.87, "#5b432b"], [1, "#1a1411"]]);
  paintPillarCollar(ctx, 406, 406.5, 666, 20.5, [[0, "#171514"], [0.2, "#725a3d"], [0.43, "#d0aa66"], [0.57, "#f9e0a4"], [0.72, "#9a7745"], [0.88, "#42535c"], [1, "#0f1821"]]);
  paintPillarCollar(ctx, 444, 444, 667, 19, [[0, "#1f1e19"], [0.22, "#846e4a"], [0.5, "#c5a873"], [0.72, "#614f38"], [0.9, "#35454e"], [1, "#0f1922"]]);

  // rivet rows along the two front pillars
  for (const ry of [433, 447]) {
    paintRivet(ctx, 232.5, ry, 3.5, true);
    paintRivet(ctx, 403.5, ry, 3.5, true);
  }
  for (const ry of [642, 654]) {
    paintRivet(ctx, 230.5, ry, 3.5, true);
    paintRivet(ctx, 406.5, ry, 3.5, true);
  }
  if (detailK > 0.55) {
    for (const [px, py] of [[181, 435], [440, 435], [177, 644], [443, 645]]) paintRivet(ctx, px, py, 2.8, px < 300);
  }
  // slim centre flutes down the front pillars
  for (const [xt, xb, y0, y1, hi] of [[237, 234, 432, 640, "rgba(255,238,192,0.48)"], [397, 400, 432, 640, "rgba(255,238,192,0.4)"]]) {
    ctx.beginPath();
    ctx.moveTo(xt, y0);
    ctx.lineTo(xb, y1);
    ctx.strokeStyle = hi;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(xt + 3.2, y0);
    ctx.lineTo(xb + 3.2, y1);
    ctx.strokeStyle = "rgba(34,23,15,0.46)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // ── top beam with a little embossed star cartouche ─────────────────────────
  softEllipse(ctx, 300, 399, 152, 15, [0, "rgba(0,2,7,0.6)", 1, "rgba(0,2,7,0)"]);
  const beam = [[153, 385], [447, 385], [439, 409], [161, 409]];
  fillPoly(ctx, beam, linear(ctx, 300, 384, 300, 411, [
    0, "#ffe5ab", 0.11, "#bd9455", 0.3, "#76552e", 0.48, "#2c1f14",
    0.64, "#5e4428", 0.8, "#ba9355", 0.92, "#dab97a", 1, "#3e2c1a",
  ]));
  ctx.save();
  tracePoly(ctx, beam, true);
  ctx.clip();
  softEllipse(ctx, 300, 405, 130, 16, [0, "rgba(255,194,99,0.42)", 1, "rgba(255,173,77,0)"], "lighter");
  // beaded moulding
  const beads = detailK > 0.58 ? 23 : 13;
  for (let i = 0; i < beads; i++) {
    const t = beads === 1 ? 0.5 : i / (beads - 1);
    const bx = lerp(172, 428, t);
    if (Math.abs(bx - 300) < 24) continue;
    ctx.beginPath();
    ctx.arc(bx, 394.5, 2.55, 0, TAU);
    ctx.fillStyle = radial(ctx, bx - 0.7, 394, 0.2, 3.1, [[0, "#fff1c7"], [0.5, "#bd9656"], [1, "#46301b"]]);
    ctx.fill();
    ctx.strokeStyle = "rgba(22,14,9,0.55)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  // brass corner studs
  for (const sx of [178, 422]) {
    paintRivet(ctx, sx, 397, 5.2, sx < 300);
  }
  ctx.restore();
  strokePoly(ctx, [[161, 385], [439, 385]], "rgba(255,238,194,0.8)", 1.9);
  strokePoly(ctx, [[167, 407], [433, 407]], "rgba(11,9,9,0.74)", 2.2);

  // central cartouche (a four-point star in a bevelled lozenge)
  ctx.save();
  ctx.translate(300, 396);
  ctx.beginPath();
  ctx.moveTo(-24, 0); ctx.lineTo(-10, -9.5); ctx.lineTo(10, -9.5); ctx.lineTo(24, 0);
  ctx.lineTo(10, 9.5); ctx.lineTo(-10, 9.5); ctx.closePath();
  ctx.fillStyle = linear(ctx, -22, -9, 22, 9, [[0, "#2a1d13"], [0.35, "#c7a15d"], [0.52, "#ffebaf"], [0.72, "#8a693f"], [1, "#251b13"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(14,10,8,0.78)";
  ctx.lineWidth = 2.3;
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,235,184,0.6)";
  ctx.lineWidth = 1.05;
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * TAU - Math.PI / 2;
    const rr = i % 2 === 0 ? 7.4 : 2.2;
    const px = Math.cos(ang) * rr;
    const py = Math.sin(ang) * rr;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = "#fff2bf";
  ctx.fill();
  ctx.restore();

  // brass scroll spandrels inside the main glass corners
  paintBrassScroll(ctx, () => {
    ctx.beginPath(); ctx.moveTo(252, 674);
    ctx.bezierCurveTo(256, 660, 267, 654, 273, 660);
    ctx.bezierCurveTo(279, 666, 271, 675, 265, 670);
    ctx.bezierCurveTo(261, 666, 266, 661, 270, 664);
  }, 3.6);
  paintBrassScroll(ctx, () => {
    ctx.beginPath(); ctx.moveTo(390, 674);
    ctx.bezierCurveTo(386, 660, 375, 654, 369, 660);
    ctx.bezierCurveTo(363, 666, 371, 675, 377, 670);
    ctx.bezierCurveTo(381, 666, 376, 661, 372, 664);
  }, 3.6);
  paintBrassScroll(ctx, () => {
    ctx.beginPath(); ctx.moveTo(251, 417);
    ctx.bezierCurveTo(258, 414, 265, 417, 269, 425);
    ctx.bezierCurveTo(272, 431, 266, 434, 263, 429);
  }, 3.2);
  paintBrassScroll(ctx, () => {
    ctx.beginPath(); ctx.moveTo(391, 417);
    ctx.bezierCurveTo(384, 414, 377, 417, 373, 425);
    ctx.bezierCurveTo(370, 431, 376, 434, 379, 429);
  }, 3.2);
  if (detailK > 0.64) {
    // little leaf finial under each front corner
    paintBrassScroll(ctx, () => {
      ctx.beginPath(); ctx.moveTo(262, 666);
      ctx.quadraticCurveTo(258, 652, 264, 643);
      ctx.quadraticCurveTo(271, 652, 268, 663);
    }, 2.4);
    paintBrassScroll(ctx, () => {
      ctx.beginPath(); ctx.moveTo(380, 666);
      ctx.quadraticCurveTo(384, 652, 378, 643);
      ctx.quadraticCurveTo(371, 652, 374, 663);
    }, 2.4);
  }

  // ribbon wrap around the right front pillar, then the bow and holly
  const wrap = [[383, 449], [423, 453], [424, 470], [384, 466]];
  fillPoly(ctx, wrap, linear(ctx, 384, 449, 422, 470, [
    0, "#3b0f21", 0.22, "#9a2845", 0.48, "#ea5872", 0.62, "#b43a55", 0.84, "#732039", 1, "#32101d",
  ]));
  ctx.save();
  tracePoly(ctx, wrap, true);
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(387, 453);
  ctx.lineTo(421, 456);
  ctx.strokeStyle = "rgba(255,202,211,0.64)";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(386, 463.5);
  ctx.lineTo(423, 467);
  ctx.strokeStyle = "rgba(37,7,18,0.62)";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();
  strokePoly(ctx, wrap, "rgba(31,6,16,0.6)", 1.5, true);
  paintBerryBow(ctx, 422, 459, 0.92, detailK);

  // ── stepped cast-brass plinth and snow-dusted feet ─────────────────────────
  ctx.save();
  // top sill beam directly below the glass
  softEllipse(ctx, 300, 696, 169, 20, [0, "rgba(0,2,7,0.66)", 1, "rgba(0,2,7,0)"]);
  const sill = [[153, 678], [447, 678], [455, 699], [145, 699]];
  fillPoly(ctx, sill, linear(ctx, 300, 677, 300, 701, [
    0, "#ffe8b0", 0.14, "#be9658", 0.34, "#65492b", 0.52, "#2a1d14",
    0.7, "#76572f", 0.86, "#d0aa68", 1, "#46311c",
  ]));
  ctx.save();
  tracePoly(ctx, sill, true);
  ctx.clip();
  softEllipse(ctx, 300, 685, 139, 11, [0, "rgba(255,191,95,0.5)", 1, "rgba(255,174,75,0)"], "lighter");
  const sillBeads = detailK > 0.58 ? 25 : 13;
  for (let i = 0; i < sillBeads; i++) {
    const t = i / (sillBeads - 1);
    const bx = lerp(168, 432, t);
    if (Math.abs(bx - 300) < 20) continue;
    ctx.beginPath();
    ctx.arc(bx, 690, 2.7, 0, TAU);
    ctx.fillStyle = radial(ctx, bx - 0.7, 689.5, 0.2, 3.1, [[0, "#fff0bc"], [0.52, "#bd9450"], [1, "#452c18"]]);
    ctx.fill();
  }
  ctx.restore();
  strokePoly(ctx, [[157, 680], [443, 680]], "rgba(255,237,193,0.73)", 1.9);
  strokePoly(ctx, [[149, 697], [451, 697]], "rgba(8,8,10,0.74)", 2.3);

  // upper plinth band with wide reflecting facets
  const upperBand = [[149, 698], [451, 698], [464, 719], [136, 719]];
  fillPoly(ctx, upperBand, linear(ctx, 136, 0, 464, 0, [
    0, "#101a23", 0.07, "#3c515b", 0.14, "#857b61", 0.26, "#ba9454", 0.4, "#f3d99a",
    0.5, "#d4ac68", 0.62, "#f2d492", 0.74, "#a17c48", 0.86, "#5e513c", 0.94, "#253943", 1, "#0d1620",
  ]));
  ctx.save();
  tracePoly(ctx, upperBand, true);
  ctx.clip();
  softEllipse(ctx, 300, 704, 162, 11, [0, "rgba(255,236,187,0.36)", 1, "rgba(255,221,160,0)"], "lighter");
  for (const px of [175, 199, 223, 377, 401, 425]) paintRivet(ctx, px, 708.5, 3.1, px > 250);
  ctx.restore();
  strokePoly(ctx, [[151, 700], [449, 700]], "rgba(255,238,197,0.65)", 1.4);
  strokePoly(ctx, [[137, 718], [463, 718]], "rgba(9,8,10,0.74)", 2.2);

  // belly: three visible facets of the hexagonal base
  const belly = [[139, 718], [461, 718], [474, 741], [126, 741]];
  fillPoly(ctx, belly, linear(ctx, 126, 718, 474, 741, [
    0, "#0c161e", 0.12, "#293b45", 0.26, "#5d5341", 0.42, "#8b6c42", 0.54, "#a78048",
    0.68, "#6d5332", 0.84, "#3d3930", 1, "#0b141c",
  ]));
  fillPoly(ctx, [[201, 718], [399, 718], [411, 741], [189, 741]],
    linear(ctx, 300, 718, 300, 741, [
      0, "#f5d99a", 0.14, "#b58e52", 0.42, "#6d4f2f", 0.64, "#8d6a3d", 0.86, "#5c4127", 1, "#2d1e14",
    ]));
  ctx.save();
  tracePoly(ctx, belly, true);
  ctx.clip();
  softEllipse(ctx, 300, 741, 94, 15, [0, "rgba(255,190,96,0.47)", 0.54, "rgba(255,168,75,0.2)", 1, "rgba(255,155,64,0)"], "lighter");
  // facet seams
  ctx.beginPath();
  ctx.moveTo(201, 718); ctx.lineTo(189, 741);
  ctx.moveTo(399, 718); ctx.lineTo(411, 741);
  ctx.strokeStyle = "rgba(14,11,10,0.76)";
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(203.4, 718); ctx.lineTo(191.4, 741);
  ctx.strokeStyle = "rgba(255,233,181,0.47)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(389, 718); ctx.lineTo(400, 741);
  ctx.strokeStyle = "rgba(153,220,243,0.39)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
  // embossed scroll ornament and little star on the front facet
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(300, 0);
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(13, 734);
    ctx.bezierCurveTo(25, 736, 42, 734, 54, 728);
    ctx.bezierCurveTo(66, 722, 82, 722, 88, 728);
    ctx.bezierCurveTo(92, 732, 87, 738, 80, 735);
    ctx.bezierCurveTo(75, 733, 77, 727, 82, 729);
    ctx.strokeStyle = "rgba(27,18,12,0.74)";
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(13, 732.6);
    ctx.bezierCurveTo(25, 734.6, 42, 732.6, 54, 726.6);
    ctx.bezierCurveTo(66, 720.6, 82, 720.6, 88, 726.6);
    ctx.strokeStyle = "rgba(255,227,174,0.58)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }
  // small chased diamond at the centre of the base
  ctx.beginPath();
  ctx.moveTo(300, 722); ctx.lineTo(308, 731); ctx.lineTo(300, 739); ctx.lineTo(292, 731); ctx.closePath();
  ctx.fillStyle = linear(ctx, 292, 722, 308, 739, [[0, "#2e2015"], [0.46, "#efd18e"], [1, "#75552f"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(24,16,11,0.72)";
  ctx.lineWidth = 1.7;
  ctx.stroke();

  // lower band and foot skirt
  const lowerBand = [[126, 740], [474, 740], [484, 758], [116, 758]];
  fillPoly(ctx, lowerBand, linear(ctx, 116, 0, 484, 0, [
    0, "#0f1921", 0.1, "#3f535d", 0.24, "#8d774f", 0.39, "#d9b670", 0.5, "#b28d53",
    0.63, "#e3c380", 0.78, "#735a38", 0.9, "#2f4048", 1, "#0c151d",
  ]));
  softEllipse(ctx, 300, 745, 156, 8, [0, "rgba(255,208,126,0.3)", 1, "rgba(255,196,110,0)"], "lighter");
  strokePoly(ctx, [[130, 742], [470, 742]], "rgba(255,238,195,0.67)", 1.4);
  strokePoly(ctx, [[120, 757], [480, 757]], "rgba(8,8,10,0.72)", 2.2);
  const foot = [[121, 758], [479, 758], [489, 781], [112, 781]];
  fillPoly(ctx, foot, linear(ctx, 300, 757, 300, 783, [
    0, "#ddbd7a", 0.16, "#9b7848", 0.28, "#4f3a26", 0.46, "#201813",
    0.66, "#493423", 0.82, "#6c5033", 0.93, "#a08052", 1, "#211813",
  ]));
  ctx.save();
  tracePoly(ctx, foot, true);
  ctx.clip();
  // patina, engraved horizontal score and soft pat of candle bounce on the foot
  ctx.beginPath();
  ctx.moveTo(124, 766);
  ctx.lineTo(475, 766);
  ctx.strokeStyle = "rgba(255,235,193,0.29)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  softEllipse(ctx, 300, 776, 118, 10, [0, "rgba(255,189,93,0.3)", 1, "rgba(255,170,75,0)"], "lighter");
  for (let i = 0; i < 8; i++) {
    const bx = 144 + i * 45 + (i % 2) * 3;
    softEllipse(ctx, bx, 770 + (i % 3) * 2, 8, 2.2, [0, "rgba(8,10,13,0.34)", 1, "rgba(8,10,13,0)"]);
  }
  ctx.restore();
  // paw feet blocks at both ends
  for (const side of [-1, 1]) {
    const fx = 300 + side * 168;
    const block = [[fx - 28, 779], [fx + 28, 779], [fx + 34, 795], [fx - 35, 795]];
    fillPoly(ctx, block, linear(ctx, fx - 34, 0, fx + 34, 0, side < 0
      ? [[0, "#0f1b24"], [0.22, "#607780"], [0.46, "#aa9060"], [0.68, "#625039"], [1, "#251c15"]]
      : [[0, "#1e1813"], [0.26, "#7a6040"], [0.5, "#c4a46d"], [0.76, "#5e5141"], [1, "#0e1820"]]));
    ctx.strokeStyle = "rgba(8,8,10,0.7)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx - 21, 782);
    ctx.lineTo(fx + 21, 782);
    ctx.strokeStyle = "rgba(255,238,195,0.47)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    paintRivet(ctx, fx, 786, 3.2, side > 0);
  }
  ctx.restore();
  ctx.restore();
}

function paintCarriageSnowFront(ctx, rng, detailK) {
  ctx.save();
  ctx.lineJoin = "round";
  // snow bank rooted around the feet, never a flat white oval
  const bankRight = () => {
    ctx.beginPath();
    ctx.moveTo(355, 809);
    ctx.bezierCurveTo(373, 794, 409, 786, 451, 790);
    ctx.bezierCurveTo(475, 788, 496, 795, 503, 806);
    ctx.bezierCurveTo(485, 816, 432, 820, 385, 816);
    ctx.bezierCurveTo(371, 815, 361, 813, 355, 809);
    ctx.closePath();
  };
  softEllipse(ctx, 424, 813, 88, 11, [0, "rgba(0,4,12,0.58)", 1, "rgba(0,4,12,0)"]);
  bankRight();
  ctx.fillStyle = linear(ctx, 430, 785, 430, 821, [
    0, "#f3fbff", 0.24, "#d8ebf5", 0.58, "#a4c5da", 0.83, "#6f97b2", 1, "#4f7691",
  ]);
  ctx.fill();
  ctx.save();
  bankRight();
  ctx.clip();
  softEllipse(ctx, 403, 796, 39, 11, [0, "rgba(255,255,255,0.63)", 1, "rgba(255,255,255,0)"]);
  softEllipse(ctx, 470, 800, 27, 8, [0, "rgba(244,252,255,0.55)", 1, "rgba(244,252,255,0)"]);
  softEllipse(ctx, 431, 819, 68, 10, [0, "rgba(58,98,126,0.55)", 1, "rgba(58,98,126,0)"]);
  softEllipse(ctx, 372, 808, 34, 13, [0, "rgba(255,195,109,0.25)", 1, "rgba(255,176,83,0)"], "lighter");
  ctx.restore();

  const bankLeft = () => {
    ctx.beginPath();
    ctx.moveTo(72, 806);
    ctx.bezierCurveTo(93, 790, 129, 783, 166, 787);
    ctx.bezierCurveTo(199, 782, 228, 795, 242, 811);
    ctx.bezierCurveTo(207, 824, 136, 825, 96, 818);
    ctx.bezierCurveTo(84, 816, 76, 812, 72, 806);
    ctx.closePath();
  };
  softEllipse(ctx, 157, 817, 90, 11, [0, "rgba(0,4,12,0.56)", 1, "rgba(0,4,12,0)"]);
  bankLeft();
  ctx.fillStyle = linear(ctx, 155, 782, 155, 826, [
    0, "#eef8fd", 0.2, "#d4e9f4", 0.5, "#9fc2d9", 0.8, "#6c96b2", 1, "#456e8c",
  ]);
  ctx.fill();
  ctx.save();
  bankLeft();
  ctx.clip();
  softEllipse(ctx, 131, 793, 34, 10, [0, "rgba(245,252,255,0.6)", 1, "rgba(245,252,255,0)"]);
  softEllipse(ctx, 198, 794, 30, 9, [0, "rgba(246,253,255,0.59)", 1, "rgba(246,253,255,0)"]);
  softEllipse(ctx, 160, 822, 69, 10, [0, "rgba(52,92,121,0.58)", 1, "rgba(52,92,121,0)"]);
  softEllipse(ctx, 235, 808, 34, 13, [0, "rgba(255,196,109,0.24)", 1, "rgba(255,176,83,0)"], "lighter");
  ctx.restore();
  // crisp highlight rims
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(78, 806);
  ctx.bezierCurveTo(100, 792, 131, 787, 160, 789);
  ctx.strokeStyle = "rgba(241,251,255,0.72)";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(365, 807);
  ctx.bezierCurveTo(386, 795, 412, 790, 447, 792);
  ctx.strokeStyle = "rgba(235,249,255,0.68)";
  ctx.lineWidth = 2.1;
  ctx.stroke();

  // small drift peeking in front of the central foot
  const drift = () => {
    ctx.beginPath();
    ctx.moveTo(223, 811);
    ctx.bezierCurveTo(252, 801, 337, 800, 381, 811);
    ctx.bezierCurveTo(349, 820, 263, 821, 223, 811);
    ctx.closePath();
  };
  softEllipse(ctx, 300, 815, 78, 9, [0, "rgba(0,3,10,0.45)", 1, "rgba(0,3,10,0)"]);
  drift();
  ctx.fillStyle = linear(ctx, 300, 801, 300, 821, [[0, "#f0f9fd"], [0.36, "#c7e0ee"], [0.74, "#90b5cc"], [1, "#5e87a1"]]);
  ctx.fill();
  softEllipse(ctx, 300, 805, 62, 5, [0, "rgba(255,213,143,0.4)", 1, "rgba(255,196,116,0)"], "lighter");
  // tiny cold glints on the banks
  if (detailK > 0.5) {
    paintGlint(ctx, 108, 800, 7, 0.51, "224,245,253", true);
    paintGlint(ctx, 424, 800, 7.6, 0.5, "225,245,253", true);
    paintGlint(ctx, 468, 809, 4.5, 0.38, "225,245,253", false);
    paintGlint(ctx, 173, 797, 4.2, 0.38, "225,245,253", false);
  }
  // last loose snow sparkles around the plinth
  const flecks = Math.round(15 * detailK) + 4;
  for (let i = 0; i < flecks; i++) {
    const bx = 98 + rng() * 407;
    const by = 782 + rng() * 22;
    paintSnowFleck(ctx, bx, by, 0.8 + rng() * 1.25, 0.25 + rng() * 0.36,
      Math.abs(bx - 300) < 100 ? "255,224,163" : "212,238,250");
  }
  ctx.restore();
}

function paintCarriageBase(ctx, width, height, detailK, seed) {
  const rng = createLanternRng(seed + ":carriage");
  ctx.setTransform(width / 600, 0, 0, height / 900, 0, 0);
  ctx.clearRect(0, 0, 600, 900);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  paintCarriageGroundBack(ctx, rng, detailK);
  paintCarriageHandle(ctx, detailK);
  paintCarriageChimney(ctx, detailK);
  paintCarriageRoof(ctx, detailK);
  paintCarriageGallery(ctx, detailK);
  paintCarriageGlass(ctx, rng, detailK);
  paintCarriageFrame(ctx, detailK);
  paintCarriageSnowFront(ctx, rng, detailK);
  // a last quiet sparkle on the brass roof corner catches the cold night sky
  if (detailK > 0.58) paintGlint(ctx, 449, 308, 6, 0.3, "194,231,247", false);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2) Hanging lantern under a snow-laden fir bough, 1200×900 logical canvas
//    Glass-centre anchor = (676, 540). Pine enters from the right edge (x=1200).
// ─────────────────────────────────────────────────────────────────────────────

const HANG_CX = 676;

const NEEDLE_DARK = ["#061920", "#082328", "#0a2a2d", "#0b2b30", "#082129", "#0d3031"];
const NEEDLE_MID = ["#103b3b", "#154943", "#19544a", "#1d5c50", "#205f53", "#143f3f", "#276458"];
const NEEDLE_LIGHT = ["#377a6a", "#478a75", "#5d9c86", "#76ad98", "#8fc0aa", "#a8cabc"];
const NEEDLE_COOL = ["#709f9f", "#8fb8b7", "#b6d4d2", "#c7dfdc"];
const NEEDLE_WARM = ["#657e68", "#819276", "#a29777", "#bd9b70"];

const HANG_BOUGHS_BACK = Object.freeze([
  {
    name: "main", layer: "back",
    curves: [
      [[1218, 33], [1134, 19], [1044, 28], [970, 56]],
      [[970, 56], [913, 78], [871, 106], [839, 136]],
      [[839, 136], [821, 155], [807, 175], [795, 190]],
    ],
    width: [18.5, 3.2], needleLen: 36, twigCount: 6, twigLen: 78, density: 3.0,
    snow: { u0: 0.13, u1: 0.83, thick: 17, seed: 1.2 },
  },
  {
    name: "upperLeft", layer: "back",
    curves: [
      [[968, 59], [899, 34], [823, 37], [759, 61]],
      [[759, 61], [723, 73], [687, 94], [654, 119]],
      [[654, 119], [636, 134], [619, 150], [604, 163]],
    ],
    width: [11.5, 2.4], needleLen: 31, twigCount: 5, twigLen: 56, density: 2.7,
    snow: { u0: 0.18, u1: 0.77, thick: 10.5, seed: 2.7 },
  },
  {
    name: "topSpray", layer: "back",
    curves: [
      [[797, 49], [754, 32], [702, 36], [659, 55]],
      [[659, 55], [630, 68], [605, 83], [582, 99]],
    ],
    width: [6.5, 2.1], needleLen: 27, twigCount: 3, twigLen: 38, density: 2.4,
    snow: { u0: 0.25, u1: 0.82, thick: 7.5, seed: 4.1 },
  },
  {
    name: "topFeather", layer: "back",
    curves: [
      [[838, 43], [808, 23], [777, 17], [744, 21]],
      [[744, 21], [724, 24], [706, 31], [686, 42]],
    ],
    width: [5, 1.9], needleLen: 24, twigCount: 2, twigLen: 30, density: 2.3,
    snow: { u0: 0.15, u1: 0.84, thick: 6.5, seed: 5.9 },
  },
]);

const HANG_BOUGHS_FRONT = Object.freeze([
  {
    name: "diagonal", layer: "front",
    curves: [
      [[1220, 92], [1144, 84], [1064, 104], [1001, 136]],
      [[1001, 136], [961, 155], [927, 167], [895, 171]],
      [[895, 171], [874, 174], [855, 178], [839, 186]],
    ],
    width: [13.5, 3.0], needleLen: 33, twigCount: 5, twigLen: 64, density: 2.9,
    snow: { u0: 0.16, u1: 0.77, thick: 12.5, seed: 7.3 }, warmth: 0.2,
  },
  {
    name: "rightDrape", layer: "front",
    curves: [
      [[1122, 70], [1074, 101], [1034, 137], [1005, 177]],
      [[1005, 177], [985, 205], [959, 231], [930, 247]],
      [[930, 247], [919, 252], [907, 256], [896, 260]],
    ],
    width: [10.5, 2.6], needleLen: 30, twigCount: 4, twigLen: 52, density: 2.7,
    snow: { u0: 0.2, u1: 0.8, thick: 10.5, seed: 8.8 }, warmth: 0.34,
  },
  {
    name: "farAccent", layer: "front",
    curves: [
      [[1188, 139], [1154, 164], [1128, 192], [1103, 220]],
      [[1103, 220], [1087, 239], [1066, 253], [1042, 261]],
    ],
    width: [7.2, 2.2], needleLen: 28, twigCount: 3, twigLen: 46, density: 2.5,
    snow: { u0: 0.14, u1: 0.75, thick: 8.5, seed: 11.4 }, warmth: 0.18,
  },
]);

function cubicPoint(p0, p1, p2, p3, t) {
  const it = 1 - t;
  const a = it * it * it;
  const b = 3 * it * it * t;
  const c = 3 * it * t * t;
  const d = t * t * t;
  return [
    a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
    a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
  ];
}

function sampleBoughCurves(curves, perCurve = 4) {
  const out = [];
  for (let s = 0; s < curves.length; s++) {
    const [p0, p1, p2, p3] = curves[s];
    for (let j = 0; j <= perCurve; j++) {
      if (s > 0 && j === 0) continue;
      out.push(cubicPoint(p0, p1, p2, p3, j / perCurve));
    }
  }
  return out;
}

function boughHalfWidth(bough, u) {
  return lerp(bough.width[0], bough.width[1], Math.pow(clamp01(u), 0.82)) * 0.5;
}

function sampleQuadratic(p0, p1, p2, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const it = 1 - t;
    out.push([
      it * it * p0[0] + 2 * it * t * p1[0] + t * t * p2[0],
      it * it * p0[1] + 2 * it * t * p1[1] + t * t * p2[1],
    ]);
  }
  return out;
}

function buildBoughTwigs(spine, bough, rng) {
  const twigs = [];
  const n = spine.length;
  for (let i = 0; i < bough.twigCount; i++) {
    const u = lerp(0.12, 0.86, (i + 0.2 + rng() * 0.62) / bough.twigCount);
    const idx = clamp(Math.round(u * (n - 1)), 1, n - 2);
    const p = spine[idx];
    const pa = spine[idx - 1];
    const pb = spine[idx + 1];
    let tx = pb[0] - pa[0];
    let ty = pb[1] - pa[1];
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    const side = i % 2 === 0 ? 1 : -1;
    const nx = -ty * side;
    const ny = tx * side;
    const angle = 0.48 + rng() * 0.46;
    const dx = tx * Math.cos(angle) + nx * Math.sin(angle);
    const dy = ty * Math.cos(angle) + ny * Math.sin(angle);
    let len = bough.twigLen * (1 - 0.34 * u) * (0.72 + rng() * 0.38);
    // keep sprays inside the design envelope (room for the chain and lantern below)
    const endY = p[1] + dy * len + 12;
    if (endY > 320) len *= Math.max(0.35, (320 - p[1]) / Math.max(1, endY - p[1]));
    const bend = (rng() - 0.5) * 0.46;
    const qx = tx * Math.cos(bend) - ty * Math.sin(bend);
    const qy = tx * Math.sin(bend) + ty * Math.cos(bend);
    const ctrl = [p[0] + dx * len * 0.55 - qx * len * 0.12, p[1] + dy * len * 0.55 - qy * len * 0.12];
    const end = [p[0] + dx * len, p[1] + dy * len];
    const pts = sampleQuadratic(p, ctrl, end, 5);
    twigs.push({
      pts,
      width0: Math.max(1.5, boughHalfWidth(bough, u) * 0.58),
      width1: 0.7,
      needleLen: bough.needleLen * (0.62 + rng() * 0.18),
      density: Math.max(1.25, bough.density * 0.64),
      sideFactor: side,
    });
  }
  return twigs;
}

function pickColor(palette, rng) {
  return palette[Math.floor(rng() * palette.length) % palette.length];
}

/**
 * A single curved fir needle. `side` chooses the half-plane normal; angle is measured
 * away from the twig toward its tip so needles sweep forward rather than bristling 90°.
 */
function strokeFirNeedle(ctx, pt, idx, spine, twigSide, angle, length, width, color, bow, halfW) {
  const n = spine.length;
  const pa = spine[Math.max(0, idx - 1)];
  const pb = spine[Math.min(n - 1, idx + 1)];
  let tx = pb[0] - pa[0];
  let ty = pb[1] - pa[1];
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl; ty /= tl;
  const nx = -ty * twigSide;
  const ny = tx * twigSide;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const bx = pt[0] + nx * halfW * 0.45;
  const by = pt[1] + ny * halfW * 0.45;
  const dx = tx * ca + nx * sa;
  const dy = ty * ca + ny * sa;
  const ex = bx + dx * length + nx * bow * length * 0.35 + tx * length * 0.1;
  const ey = by + dy * length + ny * bow * length * 0.35 + ty * length * 0.1;
  const mx = bx + dx * length * 0.52;
  const my = by + dy * length * 0.52;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.quadraticCurveTo(mx, my, ex, ey);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function paintNeedleSet(ctx, spine, twig, cfg, rng, detailK) {
  const n = spine.length;
  const detail = clamp(detailK, 0.4, 1);
  const warm = cfg.warmth || 0;
  for (let pass = 0; pass < 3; pass++) {
    const stepSkip = detailK < 0.65 && pass === 2 ? 2 : 1;
    for (let idx = 0; idx < n; idx += stepSkip) {
      const uLocal = n === 1 ? 0.5 : idx / (n - 1);
      const pt = spine[idx];
      const pa = spine[Math.max(0, idx - 1)];
      const pb = spine[Math.min(n - 1, idx + 1)];
      const tx = pb[0] - pa[0];
      const ty = pb[1] - pa[1];
      const tl = Math.hypot(tx, ty) || 1;
      const nxBase = -ty / tl;
      // upper side is the one whose normal points toward negative canvas y
      const upperSign = nxBase < 0 ? 1 : -1;
      const halfW = lerp(twig.w0, twig.w1, Math.pow(uLocal, 0.85)) * 0.5;
      const lengthBase = twig.needleLen * (1 - 0.22 * uLocal) / (1 + detail * 0.18);
      if (pass === 0) {
        // dark back silhouette, long sweeping fuzz
        const cnt = Math.max(1, Math.round(twig.density * 1.42 * detail));
        for (const side of [-1, 1]) {
          for (let k = 0; k < cnt; k++) {
            const angle = 0.28 + rng() * 0.84;
            const len = lengthBase * (0.86 + rng() * 0.38);
            const col = pickColor(NEEDLE_DARK, rng);
            strokeFirNeedle(ctx, pt, idx, spine, side, angle, len, 4.2 + rng() * 1.5, col, (rng() - 0.45) * 0.6, halfW);
          }
        }
      } else if (pass === 1) {
        // green mid-tone fan
        const cnt = Math.max(1, Math.round(twig.density * 1.08 * detail));
        for (const side of [-1, 1]) {
          for (let k = 0; k < cnt; k++) {
            const angle = 0.24 + rng() * 0.9;
            const len = lengthBase * (0.8 + rng() * 0.34);
            let col = pickColor(NEEDLE_MID, rng);
            if (warm > 0 && side === -upperSign && rng() < warm * 0.28) col = pickColor(NEEDLE_WARM, rng);
            strokeFirNeedle(ctx, pt, idx, spine, side, angle, len, 2.05 + rng() * 1.05, col, (rng() - 0.45) * 0.55, halfW);
          }
        }
      } else {
        // moonlit cold/frosted upper highlights
        const cnt = Math.max(1, Math.round(twig.density * 0.62 * detail));
        for (const side of [-1, 1]) {
          const onUpper = side === upperSign;
          const c2 = onUpper ? cnt : Math.max(1, Math.round(cnt * 0.42));
          for (let k = 0; k < c2; k++) {
            const angle = 0.2 + rng() * 0.72;
            const len = lengthBase * (0.66 + rng() * 0.35);
            let col = pickColor(onUpper ? NEEDLE_LIGHT : NEEDLE_MID, rng);
            if (onUpper && rng() < 0.25) col = pickColor(NEEDLE_COOL, rng);
            if (warm > 0 && rng() < warm * 0.11) col = pickColor(NEEDLE_WARM, rng);
            strokeFirNeedle(ctx, pt, idx, spine, side, angle, len, 1.25 + rng() * 0.65, col, (rng() - 0.42) * 0.55, halfW);
          }
        }
      }
    }
  }
}

function paintBoughSpine(ctx, spine, bough) {
  const n = spine.length;
  const left = [];
  const right = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const hw = boughHalfWidth(bough, u) * 0.68;
    const pa = spine[Math.max(0, i - 1)];
    const pb = spine[Math.min(n - 1, i + 1)];
    let tx = pb[0] - pa[0];
    let ty = pb[1] - pa[1];
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    left.push([spine[i][0] - ty * hw, spine[i][1] + tx * hw]);
    right.push([spine[i][0] + ty * hw, spine[i][1] - tx * hw]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < n; i++) ctx.lineTo(left[i][0], left[i][1]);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  const p0 = spine[0];
  const p1 = spine[n - 1];
  ctx.fillStyle = linear(ctx, p0[0], p0[1] - 14, p1[0], p1[1] + 14, [
    0, "#1b2d2c", 0.22, "#29413b", 0.5, "#183230", 0.78, "#0c2228", 1, "#071820",
  ]);
  ctx.fill();
  // a few dry bark/lichen strokes along the top of the branch
  ctx.save();
  ctx.lineCap = "round";
  for (let i = 1; i < n - 2; i++) {
    if (i % 2 !== 0) continue;
    const u = i / (n - 1);
    const hw = boughHalfWidth(bough, u) * 0.42;
    const p = spine[i];
    const q = spine[Math.min(n - 1, i + 1)];
    ctx.beginPath();
    ctx.moveTo(p[0], p[1] - hw);
    ctx.quadraticCurveTo((p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5 - hw * 1.1, q[0], q[1] - hw * 0.7);
    ctx.strokeStyle = i % 4 === 0 ? "rgba(155,188,172,0.34)" : "rgba(5,15,20,0.46)";
    ctx.lineWidth = 1.4 + (i % 3) * 0.4;
    ctx.stroke();
  }
  ctx.restore();
}

function paintBoughSnow(ctx, bough, spine, rng, detailK) {
  const sc = bough.snow;
  if (!sc) return;
  const n = spine.length;
  const outer = [];
  const inner = [];
  const centers = [];
  for (let idx = 0; idx < n; idx++) {
    const u = idx / (n - 1);
    const v = (u - sc.u0) / (sc.u1 - sc.u0);
    if (v < -0.02 || v > 1.02) continue;
    const vv = clamp01(v);
    const pa = spine[Math.max(0, idx - 1)];
    const pb = spine[Math.min(n - 1, idx + 1)];
    let tx = pb[0] - pa[0];
    let ty = pb[1] - pa[1];
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    let nx = -ty;
    let ny = tx;
    if (ny > 0) { nx = -nx; ny = -ny; }
    const hw = boughHalfWidth(bough, u);
    // uneven hand-placed pillow thickness, tapered smoothly at both ends
    const profile = Math.pow(Math.sin(Math.PI * vv), 0.62);
    const lump = 0.72 + 0.2 * Math.sin(vv * 9.3 + sc.seed) + 0.13 * Math.sin(vv * 21 + sc.seed * 2.1);
    const th = Math.max(1.2, sc.thick * profile * lump * (0.9 + rng() * 0.15));
    const cx = spine[idx][0] + nx * (hw + 1.5);
    const cy = spine[idx][1] + ny * (hw + 1.5);
    centers.push([cx, cy, nx, ny, th]);
    outer.push([cx + nx * th, cy + ny * th]);
    inner.push([cx - nx * th * 0.58, cy - ny * th * 0.58]);
  }
  if (outer.length < 3) return;
  const traceSnow = () => {
    ctx.beginPath();
    ctx.moveTo(outer[0][0], outer[0][1]);
    for (let i = 1; i < outer.length; i++) {
      const prev = outer[i - 1];
      const p = outer[i];
      ctx.quadraticCurveTo((prev[0] + p[0]) * 0.5, (prev[1] + p[1]) * 0.5, p[0], p[1]);
    }
    for (let i = inner.length - 1; i >= 0; i--) ctx.lineTo(inner[i][0], inner[i][1]);
    ctx.closePath();
  };
  // shadow tucked below the snow line
  ctx.save();
  ctx.shadowColor = "rgba(1,7,15,0.68)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 4;
  traceSnow();
  ctx.fillStyle = linear(ctx, 0, 10, 0, 310, [[0, "#f8fdff"], [0.35, "#e2f2fa"], [0.68, "#bfdbe9"], [0.9, "#8bb1ca"], [1, "#6e99b4"]]);
  ctx.fill();
  ctx.restore();
  ctx.save();
  traceSnow();
  ctx.clip();
  // soft top highlight and cool lower-edge shades following the ribbon
  for (let i = 1; i < centers.length - 1; i += 2) {
    const [cx, cy, nx, ny, th] = centers[i];
    softEllipse(ctx, cx + nx * th * 0.38, cy + ny * th * 0.38, 16 + th * 0.8, 5 + th * 0.22, [
      0, "rgba(255,255,255,0.76)", 1, "rgba(255,255,255,0)",
    ]);
    softEllipse(ctx, cx - nx * th * 0.25, cy - ny * th * 0.25, 19 + th, 6 + th * 0.3, [
      0, "rgba(70,118,150,0.5)", 1, "rgba(70,118,150,0)",
    ]);
  }
  ctx.restore();
  // bright wet edge line on the outer silhouette
  ctx.beginPath();
  ctx.moveTo(outer[0][0], outer[0][1]);
  for (let i = 1; i < outer.length; i++) ctx.lineTo(outer[i][0], outer[i][1]);
  ctx.strokeStyle = "rgba(246,253,255,0.8)";
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
  // extra rounded snow puffs resting along the top
  const puffs = Math.max(2, Math.round(4 * detailK));
  for (let k = 0; k < puffs; k++) {
    const idx = Math.round(lerp(0.2, 0.82, (k + rng() * 0.7) / puffs) * (centers.length - 1));
    const [cx, cy, nx, ny, th] = centers[clamp(idx, 0, centers.length - 1)];
    const r = 5 + rng() * 5;
    softEllipse(ctx, cx + nx * th * 0.9, cy + ny * th * 0.9, r * 1.5, r * 0.8, [
      0, "rgba(250,254,255,0.95)", 0.55, "rgba(222,242,250,0.9)", 0.84, "rgba(153,196,220,0.65)", 1, "rgba(120,168,196,0)",
    ]);
    softEllipse(ctx, cx + nx * th * 1.02 - r * 0.25, cy + ny * th * 1.02 - r * 0.22, r * 0.48, r * 0.26, [0, "rgba(255,255,255,0.86)", 1, "rgba(255,255,255,0)"]);
  }
  // occasional tiny glassy icicle hanging from the snow line
  if (detailK > 0.62 && centers.length > 5) {
    const ic = centers[Math.floor(centers.length * 0.55)];
    const [cx, cy, nx, ny, th] = ic;
    const ix = cx + nx * th * 0.3;
    const iy = cy + ny * th * 0.25;
    ctx.beginPath();
    ctx.moveTo(ix - 3.2, iy);
    ctx.quadraticCurveTo(ix - 1.3, iy + 9, ix + 0.5, iy + 16);
    ctx.quadraticCurveTo(ix + 2, iy + 8, ix + 3.2, iy);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, ix, iy, ix, iy + 16, [[0, "rgba(230,247,253,0.87)"], [0.5, "rgba(164,215,236,0.55)"], [1, "rgba(124,187,217,0.03)"]]);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(ix - 2, iy + 1);
    ctx.lineTo(ix - 0.4, iy + 11.5);
    ctx.strokeStyle = "rgba(251,255,255,0.6)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function paintFirBough(ctx, bough, rng, detailK) {
  const perCurve = detailK < 0.65 ? 3 : 4;
  const spine = sampleBoughCurves(bough.curves, perCurve);
  const twigs = buildBoughTwigs(spine, bough, rng);
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  paintBoughSpine(ctx, spine, bough);
  const mainCfg = { warmth: bough.warmth || 0 };
  paintNeedleSet(ctx, spine, {
    w0: bough.width[0] * 0.72, w1: Math.max(2, bough.width[1] * 0.8),
    needleLen: bough.needleLen, density: bough.density,
  }, mainCfg, rng, detailK);
  for (let t = 0; t < twigs.length; t++) {
    const tw = twigs[t];
    paintBoughSpine(ctx, tw.pts, { width: [tw.width0 * 2, tw.width1 * 2] });
    paintNeedleSet(ctx, tw.pts, {
      w0: tw.width0, w1: tw.width1, needleLen: tw.needleLen, density: tw.density,
    }, mainCfg, rng, detailK);
  }
  ctx.restore();
  paintBoughSnow(ctx, bough, spine, rng, detailK);
  if (detailK > 0.6) {
    const sc = bough.snow;
    if (sc) {
      const idx = Math.round(lerp(0.25, 0.8, (sc.seed * 0.173) % 1) * (spine.length - 1));
      const p = spine[clamp(idx, 0, spine.length - 1)];
      paintGlint(ctx, p[0] + 4, p[1] - sc.thick * 0.62, 4.2 + (sc.seed % 2), 0.4, "221,243,251", false);
    }
  }
}

function paintIronStroke(ctx, tracePath, width, midStops, opts = {}) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // soft cast/ambient shadow
  tracePath();
  ctx.strokeStyle = "rgba(0,4,10,0.62)";
  ctx.lineWidth = width + 5;
  ctx.shadowColor = "rgba(0,2,7,0.66)";
  ctx.shadowBlur = 7;
  ctx.shadowOffsetY = 3;
  ctx.stroke();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  // forged body
  tracePath();
  ctx.strokeStyle = "#090f16";
  ctx.lineWidth = width + 2.4;
  ctx.stroke();
  // forged body gradient + worn bronze belly
  tracePath();
  ctx.strokeStyle = linear(ctx, opts.x0 || 580, opts.y0 || 85, opts.x1 || 1220, opts.y1 || 208, midStops);
  ctx.lineWidth = width;
  ctx.stroke();
  // narrow top cold reflection
  ctx.save();
  ctx.translate(-0.8, -1.7);
  tracePath();
  ctx.strokeStyle = opts.cold || "rgba(152,203,228,0.6)";
  ctx.lineWidth = Math.max(1.25, width * 0.2);
  ctx.stroke();
  ctx.restore();
  // warm/hammered inner highlight
  ctx.save();
  ctx.translate(1.2, 1.6);
  tracePath();
  ctx.strokeStyle = opts.warm || "rgba(196,151,97,0.43)";
  ctx.lineWidth = Math.max(1, width * 0.15);
  ctx.stroke();
  ctx.restore();
  ctx.restore();
}

function paintHangingArm(ctx, detailK) {
  ctx.save();
  // ── long shepherd's-crook arm entering from the right border ───────────────
  const traceArm = () => {
    ctx.beginPath();
    ctx.moveTo(1218, 108);
    ctx.bezierCurveTo(1132, 84, 1024, 86, 934, 121);
    ctx.bezierCurveTo(874, 145, 826, 177, 782, 191);
    ctx.bezierCurveTo(744, 203, 700, 205, 675, 191);
    ctx.bezierCurveTo(654, 178, 628, 162, 610, 159);
    ctx.bezierCurveTo(594, 156, 581, 171, 586, 188);
    ctx.bezierCurveTo(590, 202, 612, 207, 621, 193);
    ctx.bezierCurveTo(628, 182, 615, 170, 604, 179);
  };
  paintIronStroke(ctx, traceArm, 13.5, [
    0, "#0b141d", 0.1, "#1a2932", 0.23, "#444b48", 0.36, "#6d654f",
    0.48, "#8c7754", 0.58, "#51493c", 0.72, "#27343c", 0.86, "#4c4f48", 1, "#101922",
  ], {
    x0: 590, y0: 88, x1: 1210, y1: 205,
    cold: "rgba(159,209,235,0.72)",
    warm: "rgba(207,157,99,0.42)",
  });
  // upper scroll curling out beneath the arm on the right
  const traceCurlR = () => {
    ctx.beginPath();
    ctx.moveTo(901, 133);
    ctx.bezierCurveTo(939, 144, 951, 174, 928, 193);
    ctx.bezierCurveTo(905, 209, 876, 190, 882, 166);
    ctx.bezierCurveTo(886, 151, 906, 147, 915, 161);
    ctx.bezierCurveTo(922, 173, 907, 184, 898, 176);
  };
  paintIronStroke(ctx, traceCurlR, 8.4, [
    0, "#101b24", 0.3, "#35474d", 0.55, "#726855", 0.72, "#3e4645", 1, "#101a23",
  ], { x0: 876, y0: 130, x1: 952, y1: 207, cold: "rgba(160,210,234,0.52)", warm: "rgba(198,152,99,0.38)" });
  // smaller counter-curl above the lantern (partly tucked behind the fir)
  const traceCurlL = () => {
    ctx.beginPath();
    ctx.moveTo(764, 184);
    ctx.bezierCurveTo(765, 160, 744, 144, 724, 150);
    ctx.bezierCurveTo(706, 155, 708, 174, 723, 178);
    ctx.bezierCurveTo(732, 180, 738, 172, 733, 166);
  };
  paintIronStroke(ctx, traceCurlL, 7.5, [
    0, "#0d1821", 0.35, "#283a42", 0.62, "#665f52", 0.82, "#2e3d43", 1, "#0d161e",
  ], { x0: 705, y0: 143, x1: 768, y1: 195, cold: "rgba(153,201,224,0.59)" });
  // forged leaf finial resting on the long arm
  ctx.save();
  ctx.translate(1075, 103);
  ctx.rotate(-0.22);
  ctx.beginPath();
  ctx.moveTo(-30, 2);
  ctx.bezierCurveTo(-14, -13, 10, -17, 33, -4);
  ctx.bezierCurveTo(15, 10, -10, 13, -30, 2);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, -28, -12, 31, 11, [[0, "#30414a"], [0.32, "#817a64"], [0.6, "#414b49"], [1, "#0d1922"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(9,13,17,0.8)";
  ctx.lineWidth = 2.1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-24, 1);
  ctx.quadraticCurveTo(1, -7, 27, -3);
  ctx.strokeStyle = "rgba(186,213,214,0.56)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  // hammered collars around the arm at three structural points
  for (const [cx, cy, ang] of [[1118, 96, 1.33], [934, 121, 1.19], [782, 191, 0.62]]) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang - Math.PI * 0.5);
    fillRoundRect(ctx, -9, -6.5, 18, 13, 4, linear(ctx, -9, 0, 9, 0, [[0, "#0e171f"], [0.26, "#586a70"], [0.5, "#c5ad82"], [0.64, "#75664e"], [1, "#111a22"]]));
    ctx.strokeStyle = "rgba(5,9,13,0.76)";
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-6, -3.2);
    ctx.lineTo(6, -3.2);
    ctx.strokeStyle = "rgba(219,239,243,0.57)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    paintRivet(ctx, 0, 0.8, 2.1, true);
    ctx.restore();
  }
  // heavy forged eyelet where the chain is hitched
  ctx.save();
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.ellipse(676, 198.5, 8.2, 10.8, 0, 0, TAU);
  ctx.strokeStyle = "#080e15";
  ctx.lineWidth = 8.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(676, 198.5, 8.2, 10.8, 0, 0, TAU);
  ctx.strokeStyle = linear(ctx, 667, 187, 685, 210, [[0, "#a5845c"], [0.3, "#4a5353"], [0.65, "#262e32"], [1, "#0b121a"]]);
  ctx.lineWidth = 5.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(676, 198.5, 8.2, 10.8, 0, Math.PI * 1.06, Math.PI * 1.72);
  ctx.strokeStyle = "rgba(178,220,239,0.7)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
  // patina flecks and hand-file highlights
  if (detailK > 0.58) {
    for (const [x, y, dx, dy, c] of [
      [1008, 94, 9, 2, "rgba(255,224,165,0.43)"], [994, 99, 8, 2, "rgba(8,13,17,0.6)"],
      [846, 161, 9, 5, "rgba(197,229,240,0.4)"], [833, 168, 8, 5, "rgba(7,11,16,0.6)"],
      [708, 197, 8, -1, "rgba(242,224,178,0.38)"], [591, 184, 2, 9, "rgba(185,224,240,0.44)"],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx, y + dy);
      ctx.strokeStyle = c;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function paintHangingChain(ctx, detailK) {
  const X = HANG_CX;
  ctx.save();
  ctx.lineCap = "round";
  // dark links, slightly varied warm/cold reflected highlights
  const links = [
    { y: 211, rx: 6.3, ry: 12.2, v: true },
    { y: 224, rx: 9.5, ry: 4.7, v: false },
    { y: 238, rx: 6.3, ry: 12.2, v: true },
    { y: 251.5, rx: 9.5, ry: 4.7, v: false },
    { y: 265, rx: 6.3, ry: 12.2, v: true },
  ];
  for (let i = 0; i < links.length; i++) {
    const lk = links[i];
    ctx.save();
    ctx.shadowColor = "rgba(0,3,8,0.55)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.ellipse(X, lk.y, lk.rx, lk.ry, 0, 0, TAU);
    ctx.strokeStyle = "#070d14";
    ctx.lineWidth = lk.v ? 6.3 : 5.5;
    ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(X, lk.y, lk.rx, lk.ry, 0, 0, TAU);
    ctx.strokeStyle = linear(ctx, X - lk.rx, lk.y - lk.ry, X + lk.rx, lk.y + lk.ry, lk.v
      ? [[0, "#d3b381"], [0.16, "#7d6c51"], [0.44, "#2d393d"], [0.72, "#596769"], [1, "#111b24"]]
      : [[0, "#bfa274"], [0.22, "#5d5548"], [0.5, "#1c282f"], [0.8, "#4c5d63"], [1, "#0a131c"]]);
    ctx.lineWidth = lk.v ? 3.5 : 2.9;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(X, lk.y, lk.rx, lk.ry, 0, Math.PI * 1.05, Math.PI * 1.64);
    ctx.strokeStyle = lk.v ? "rgba(194,230,245,0.7)" : "rgba(155,203,226,0.5)";
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(X, lk.y, lk.rx, lk.ry, 0, Math.PI * 0.12, Math.PI * 0.56);
    ctx.strokeStyle = "rgba(242,191,121,0.43)";
    ctx.lineWidth = 1.1;
    ctx.stroke();
    if (detailK > 0.6) {
      paintRivet(ctx, X, lk.y + (lk.v ? 10.5 : 3.8), 1.9, i % 2 === 0);
    }
  }
  // top connector loop tucked into the forged eyelet
  ctx.beginPath();
  ctx.ellipse(X, 204, 5.2, 7.2, 0, 0, TAU);
  ctx.strokeStyle = "#090f16";
  ctx.lineWidth = 5.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(X, 204, 5.2, 7.2, 0, Math.PI * 1.05, Math.PI * 1.7);
  ctx.strokeStyle = "rgba(174,213,230,0.6)";
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}

function paintChainRibbon(ctx, detailK) {
  const X = HANG_CX;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // thin wine-red binding wound around the middle vertical chain link
  softEllipse(ctx, X + 9, 244, 24, 26, [0, "rgba(1,4,10,0.38)", 1, "rgba(1,4,10,0)"]);
  const bind = [[X - 12, 235], [X + 11, 237], [X + 11, 242.5], [X - 12, 240.5]];
  fillPoly(ctx, bind, linear(ctx, X - 12, 235, X + 11, 242, [[0, "#3e0f20"], [0.32, "#92243e"], [0.5, "#d24b62"], [0.68, "#8d233e"], [1, "#3c0f20"]]));
  ctx.strokeStyle = "rgba(26,5,13,0.65)";
  ctx.lineWidth = 1.15;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X - 10, 237.3);
  ctx.lineTo(X + 9, 239.3);
  ctx.strokeStyle = "rgba(255,180,189,0.7)";
  ctx.lineWidth = 1.35;
  ctx.stroke();
  // knot
  softEllipse(ctx, X + 12, 243, 9, 9, [0, "rgba(24,4,13,0.62)", 1, "rgba(24,4,13,0)"]);
  ctx.beginPath();
  ctx.ellipse(X + 12, 242, 5.8, 7.1, -0.25, 0, TAU);
  ctx.fillStyle = radial(ctx, X + 10.4, 240, 0.6, 8, [[0, "#e36177"], [0.34, "#b43754"], [0.72, "#701c35"], [1, "#37101f"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(32,6,16,0.68)";
  ctx.lineWidth = 1.25;
  ctx.stroke();
  // small left loop
  ctx.beginPath();
  ctx.moveTo(X + 8, 241);
  ctx.bezierCurveTo(X - 4, 226, X - 23, 225, X - 24, 236);
  ctx.bezierCurveTo(X - 24, 246, X - 5, 248, X + 9, 245);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, X - 24, 227, X + 8, 247, [[0, "#d64e67"], [0.35, "#9c2946"], [0.7, "#681a32"], [1, "#3b0f20"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(36,7,17,0.65)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X - 19, 232);
  ctx.quadraticCurveTo(X - 10, 228, X - 1, 233);
  ctx.strokeStyle = "rgba(255,174,186,0.6)";
  ctx.lineWidth = 1.35;
  ctx.stroke();
  // small right loop
  ctx.beginPath();
  ctx.moveTo(X + 13, 240);
  ctx.bezierCurveTo(X + 27, 226, X + 44, 230, X + 42, 241);
  ctx.bezierCurveTo(X + 39, 252, X + 22, 250, X + 12, 246);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, X + 12, 228, X + 43, 250, [[0, "#541329"], [0.32, "#ac3350"], [0.56, "#e25a73"], [0.78, "#9b2a46"], [1, "#4e1227"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(36,7,17,0.65)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X + 19, 236);
  ctx.quadraticCurveTo(X + 29, 232, X + 37, 238);
  ctx.strokeStyle = "rgba(255,190,200,0.63)";
  ctx.lineWidth = 1.45;
  ctx.stroke();
  // two fine tails, diagonally trailing toward the cap but stopping above it
  const tailA = () => {
    ctx.beginPath();
    ctx.moveTo(X + 9, 246);
    ctx.bezierCurveTo(X + 3, 260, X + 13, 273, X + 7, 292);
    ctx.lineTo(X + 15.5, 286);
    ctx.lineTo(X + 18, 293);
    ctx.bezierCurveTo(X + 19, 274, X + 13, 259, X + 14, 247);
    ctx.closePath();
  };
  tailA();
  ctx.fillStyle = linear(ctx, X + 5, 248, X + 17, 291, [[0, "#681a32"], [0.4, "#c84360"], [0.64, "#9e2b47"], [1, "#491126"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(32,6,16,0.6)";
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X + 11, 252);
  ctx.bezierCurveTo(X + 9, 268, X + 14, 276, X + 12, 285);
  ctx.strokeStyle = "rgba(255,174,187,0.55)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  const tailB = () => {
    ctx.beginPath();
    ctx.moveTo(X + 16, 246);
    ctx.bezierCurveTo(X + 29, 258, X + 26, 269, X + 35, 284);
    ctx.lineTo(X + 27, 282);
    ctx.lineTo(X + 25, 290);
    ctx.bezierCurveTo(X + 22, 274, X + 22, 263, X + 11, 248);
    ctx.closePath();
  };
  tailB();
  ctx.fillStyle = linear(ctx, X + 12, 247, X + 33, 287, [[0, "#57162c"], [0.36, "#a52f4c"], [0.6, "#dc506a"], [0.82, "#88243f"], [1, "#431024"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(32,6,16,0.6)";
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X + 18, 252);
  ctx.bezierCurveTo(X + 27, 262, X + 26, 270, X + 31, 280);
  ctx.strokeStyle = "rgba(255,186,197,0.55)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  if (detailK > 0.72) paintGlint(ctx, X + 35, 238, 4, 0.33, "207,235,247", false);
  ctx.restore();
}

function paintHangBail(ctx, detailK) {
  const X = HANG_CX;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const traceBail = () => {
    ctx.beginPath();
    ctx.moveTo(X - 56, 345);
    ctx.bezierCurveTo(X - 69, 316, X - 45, 279, X, 276.5);
    ctx.bezierCurveTo(X + 45, 279, X + 69, 316, X + 56, 345);
  };
  traceBail();
  ctx.strokeStyle = "rgba(0,4,10,0.55)";
  ctx.lineWidth = 13;
  ctx.shadowColor = "rgba(0,2,7,0.62)";
  ctx.shadowBlur = 7;
  ctx.shadowOffsetY = 3;
  ctx.stroke();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  traceBail();
  ctx.strokeStyle = linear(ctx, X - 58, 282, X + 55, 345, [
    0, "#090f17", 0.16, "#2e3d45", 0.36, "#85765c", 0.5, "#c29f6c",
    0.62, "#5a5447", 0.82, "#27333a", 1, "#090f17",
  ]);
  ctx.lineWidth = 8.6;
  ctx.stroke();
  traceBail();
  ctx.strokeStyle = "rgba(8,12,17,0.54)";
  ctx.lineWidth = 3.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X - 53, 338);
  ctx.bezierCurveTo(X - 60, 313, X - 39, 284, X - 3, 279.5);
  ctx.strokeStyle = linear(ctx, X - 57, 280, X - 5, 330, [[0, "rgba(174,216,237,0.1)"], [0.4, "rgba(180,220,238,0.68)"], [1, "rgba(224,241,237,0.66)"]]);
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X + 14, 279.5);
  ctx.bezierCurveTo(X + 40, 284, X + 59, 307, X + 57, 331);
  ctx.strokeStyle = "rgba(227,190,125,0.53)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  // hinge knuckles fixed to the roof ridge
  for (const side of [-1, 1]) {
    const hx = X + side * 57;
    softEllipse(ctx, hx + side * 2, 348, 15, 19, [0, "rgba(0,2,8,0.62)", 1, "rgba(0,2,8,0)"]);
    ctx.beginPath();
    ctx.arc(hx, 344, 10.4, 0, TAU);
    ctx.fillStyle = radial(ctx, hx - 3.2, 340.2, 1, 12.5, [[0, "#f1d6a0"], [0.22, "#9c8359"], [0.55, "#4a4c45"], [0.8, "#232d32"], [1, "#0b131b"]]);
    ctx.fill();
    ctx.strokeStyle = "rgba(6,10,14,0.8)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(hx, 347, 10, 0.15, Math.PI - 0.22);
    ctx.strokeStyle = side < 0 ? "rgba(175,219,240,0.65)" : "rgba(215,186,129,0.53)";
    ctx.lineWidth = 1.7;
    ctx.stroke();
    paintRivet(ctx, hx, 344, 3.9, side > 0);
  }
  // finial knob between the hinge lugs
  fillRoundRect(ctx, X - 15, 318, 30, 12, 4, linear(ctx, X - 15, 0, X + 15, 0, [[0, "#111b23"], [0.22, "#5e6c6e"], [0.48, "#c4aa7c"], [0.64, "#6a5c46"], [0.86, "#2e3b3e"], [1, "#0d151d"]]));
  strokeRoundRect(ctx, X - 15, 318, 30, 12, 4, "rgba(5,9,13,0.78)", 1.8);
  ctx.beginPath();
  ctx.ellipse(X, 318, 17, 5.2, 0, 0, TAU);
  ctx.fillStyle = linear(ctx, X - 17, 316, X + 17, 321, [[0, "#20313a"], [0.3, "#829190"], [0.52, "#e2d2ab"], [0.72, "#817862"], [1, "#172730"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(6,10,14,0.7)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  if (detailK > 0.56) {
    paintGlint(ctx, X - 47, 311, 5.5, 0.32, "202,233,246", false);
  }
  ctx.restore();
}

function paintHangCap(ctx, detailK) {
  const X = HANG_CX;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // snow tuft resting on the finial
  const tuft = () => {
    ctx.beginPath();
    ctx.moveTo(X - 26, 326);
    ctx.bezierCurveTo(X - 23, 317, X - 12, 314, X - 2, 318);
    ctx.bezierCurveTo(X + 10, 313, X + 22, 318, X + 27, 326);
    ctx.bezierCurveTo(X + 19, 331, X + 1, 332, X - 13, 329);
    ctx.quadraticCurveTo(X - 22, 329, X - 26, 326);
    ctx.closePath();
  };
  tuft();
  ctx.fillStyle = linear(ctx, X, 313, X, 332, [[0, "#fbfeff"], [0.44, "#dfeff8"], [0.8, "#a7c9dc"], [1, "#769eb8"]]);
  ctx.fill();
  softEllipse(ctx, X - 9, 318, 11, 4.5, [0, "rgba(255,255,255,0.82)", 1, "rgba(255,255,255,0)"]);

  // pagoda roof silhouette
  const traceRoof = () => {
    ctx.beginPath();
    ctx.moveTo(X - 23, 332);
    ctx.lineTo(X + 23, 332);
    ctx.bezierCurveTo(X + 34, 341, X + 41, 349, X + 55, 360);
    ctx.bezierCurveTo(X + 75, 371, X + 101, 376, X + 122, 373);
    ctx.bezierCurveTo(X + 126, 382, X + 122, 393, X + 108, 401);
    ctx.quadraticCurveTo(X, 414, X - 108, 401);
    ctx.bezierCurveTo(X - 122, 393, X - 126, 382, X - 122, 373);
    ctx.bezierCurveTo(X - 101, 376, X - 75, 371, X - 55, 360);
    ctx.bezierCurveTo(X - 41, 349, X - 34, 341, X - 23, 332);
    ctx.closePath();
  };
  // faint warm spill from frieze below
  softEllipse(ctx, X, 407, 108, 13, [0, "rgba(255,186,94,0.44)", 0.5, "rgba(255,163,71,0.19)", 1, "rgba(255,146,55,0)"], "lighter");
  softEllipse(ctx, X, 409, 115, 15, [0, "rgba(0,3,9,0.55)", 1, "rgba(0,3,9,0)"]);
  traceRoof();
  ctx.fillStyle = linear(ctx, X - 126, 380, X + 126, 380, [
    0, "#07121b", 0.12, "#22333e", 0.27, "#565448", 0.41, "#977c51",
    0.5, "#c0a16d", 0.59, "#836744", 0.73, "#494233", 0.86, "#25333c", 1, "#07111a",
  ]);
  ctx.fill();
  ctx.save();
  traceRoof();
  ctx.clip();
  // front warm facet
  fillPoly(ctx, [[X - 22, 331], [X + 22, 331], [X + 47, 362], [X + 75, 393], [X + 85, 414], [X - 85, 414], [X - 75, 393], [X - 47, 362]],
    linear(ctx, X, 333, X, 410, [
      0, "rgba(219,188,135,0.46)", 0.26, "rgba(164,137,97,0.42)", 0.58, "rgba(100,84,63,0.45)",
      0.84, "rgba(48,43,36,0.48)", 1, "rgba(24,25,24,0.5)",
    ]));
  // dark side facets
  fillPoly(ctx, [[X - 23, 332], [X - 47, 362], [X - 123, 375], [X - 126, 398], [X - 83, 403]],
    linear(ctx, X - 125, 365, X - 32, 345, [[0, "rgba(4,11,19,0.86)"], [0.45, "rgba(24,44,55,0.58)"], [1, "rgba(90,102,95,0.1)"]]));
  fillPoly(ctx, [[X + 23, 332], [X + 47, 362], [X + 123, 375], [X + 126, 398], [X + 83, 403]],
    linear(ctx, X + 32, 350, X + 125, 383, [[0, "rgba(83,72,53,0.12)"], [0.48, "rgba(32,31,27,0.46)"], [1, "rgba(4,11,19,0.8)"]]));
  // ridges with embossed edges
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(X + side * 21, 334);
    ctx.bezierCurveTo(X + side * 36, 350, X + side * 59, 377, X + side * 85, 404);
    ctx.strokeStyle = "rgba(4,10,15,0.78)";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(X + side * 19.2, 334.5);
    ctx.bezierCurveTo(X + side * 33.5, 351, X + side * 56, 377, X + side * 81.5, 402.5);
    ctx.strokeStyle = side < 0 ? "rgba(175,219,239,0.65)" : "rgba(227,194,137,0.6)";
    ctx.lineWidth = 1.55;
    ctx.stroke();
  }
  // chased feather scales on the front facet
  const rows = detailK > 0.58 ? 3 : 2;
  for (let row = 0; row < rows; row++) {
    const y = 354 + row * 11;
    const half = 24 + row * 13;
    for (let sx = -half; sx <= half; sx += 21) {
      const px = X + sx + ((row & 1) ? 7 : 0);
      ctx.beginPath();
      ctx.moveTo(px - 8, y + 6.5);
      ctx.quadraticCurveTo(px, y - 4, px + 8, y + 6.5);
      ctx.strokeStyle = "rgba(4,8,12,0.5)";
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px - 7, y + 5);
      ctx.quadraticCurveTo(px, y - 4.4, px + 7, y + 5);
      ctx.strokeStyle = "rgba(232,200,147,0.39)";
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
  ctx.beginPath();
  ctx.moveTo(X, 336);
  ctx.lineTo(X, 399);
  ctx.strokeStyle = "rgba(8,12,16,0.39)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X - 1.7, 336);
  ctx.lineTo(X - 1.7, 399);
  ctx.strokeStyle = "rgba(237,205,151,0.45)";
  ctx.lineWidth = 1.1;
  ctx.stroke();
  // heavy flared eave
  ctx.beginPath();
  ctx.moveTo(X - 126, 380);
  ctx.quadraticCurveTo(X, 391, X + 126, 380);
  ctx.lineTo(X + 117, 403);
  ctx.quadraticCurveTo(X, 419, X - 117, 403);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, X, 377, X, 413, [
    0, "#f0d19a", 0.14, "#ad8b58", 0.33, "#715b3e", 0.53, "#2c2a25",
    0.73, "#5d4e37", 0.88, "#977b50", 1, "#24211d",
  ]);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(X - 122, 379);
  ctx.quadraticCurveTo(X, 390, X + 122, 379);
  ctx.strokeStyle = "rgba(255,231,179,0.73)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X - 111, 399);
  ctx.quadraticCurveTo(X, 412, X + 111, 399);
  ctx.strokeStyle = "rgba(5,9,13,0.7)";
  ctx.lineWidth = 2.3;
  ctx.stroke();
  softEllipse(ctx, X, 404, 89, 12, [0, "rgba(255,184,91,0.39)", 1, "rgba(255,165,71,0)"], "lighter");
  ctx.restore();
  // rim lights & upturned corner tips
  ctx.beginPath();
  ctx.moveTo(X - 123, 374);
  ctx.quadraticCurveTo(X - 128, 382, X - 118, 394);
  ctx.strokeStyle = linear(ctx, X - 127, 373, X - 109, 397, [[0, "rgba(198,232,247,0.92)"], [0.48, "rgba(156,207,233,0.57)"], [1, "rgba(124,181,208,0.03)"]]);
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X + 123, 374);
  ctx.quadraticCurveTo(X + 126, 382, X + 120, 391);
  ctx.strokeStyle = "rgba(182,218,235,0.32)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // snow lying along the left roof slope
  const slopeSnow = () => {
    ctx.beginPath();
    ctx.moveTo(X - 98, 391);
    ctx.bezierCurveTo(X - 87, 375, X - 68, 358, X - 46, 347);
    ctx.bezierCurveTo(X - 34, 337, X - 18, 332, X - 5, 334);
    ctx.bezierCurveTo(X + 6, 333, X + 15, 338, X + 21, 347);
    ctx.bezierCurveTo(X + 9, 349, X - 15, 352, X - 33, 360);
    ctx.bezierCurveTo(X - 55, 368, X - 74, 380, X - 87, 394);
    ctx.bezierCurveTo(X - 92, 397, X - 97, 395, X - 98, 391);
    ctx.closePath();
  };
  ctx.save();
  ctx.shadowColor = "rgba(1,6,13,0.68)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 4;
  slopeSnow();
  ctx.fillStyle = linear(ctx, X - 80, 350, X - 12, 395, [[0, "#fafeff"], [0.3, "#e6f5fb"], [0.63, "#c2deec"], [0.87, "#92b9d0"], [1, "#719ab4"]]);
  ctx.fill();
  ctx.restore();
  ctx.save();
  slopeSnow();
  ctx.clip();
  softEllipse(ctx, X - 55, 353, 29, 10, [0, "rgba(255,255,255,0.8)", 1, "rgba(255,255,255,0)"]);
  softEllipse(ctx, X - 15, 343, 27, 10, [0, "rgba(255,255,255,0.85)", 1, "rgba(255,255,255,0)"]);
  softEllipse(ctx, X - 51, 383, 28, 11, [0, "rgba(78,125,156,0.53)", 1, "rgba(78,125,156,0)"]);
  softEllipse(ctx, X - 10, 356, 25, 9, [0, "rgba(255,183,96,0.17)", 1, "rgba(255,173,84,0)"], "lighter");
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(X - 94, 389);
  ctx.bezierCurveTo(X - 82, 373, X - 63, 357, X - 43, 347);
  ctx.bezierCurveTo(X - 34, 339, X - 22, 335, X - 10, 335);
  ctx.strokeStyle = "rgba(244,252,255,0.83)";
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // snow cushions on the right eave and corner
  for (const [sx, sy, srx, sry] of [[X + 82, 389, 26, 10], [X + 108, 389, 10, 5.5], [X - 111, 386, 8, 5]]) {
    softEllipse(ctx, sx + 1, sy + 5, srx * 1.12, sry * 1.8, [0, "rgba(0,3,9,0.5)", 1, "rgba(0,3,9,0)"]);
    softEllipse(ctx, sx, sy, srx, sry, [
      0, "rgba(250,254,255,0.98)", 0.52, "rgba(211,235,247,0.95)", 0.84, "rgba(137,181,208,0.88)", 1, "rgba(104,150,180,0)",
    ]);
    softEllipse(ctx, sx - srx * 0.25, sy - sry * 0.28, srx * 0.47, sry * 0.38, [0, "rgba(255,255,255,0.7)", 1, "rgba(255,255,255,0)"]);
  }
  // two small icicles from the icy left corner
  for (const [ix, iy, len, w] of [[X - 113, 393, 17, 3.6], [X - 102, 399, 10, 2.9]]) {
    ctx.beginPath();
    ctx.moveTo(ix - w, iy);
    ctx.quadraticCurveTo(ix - w * 0.35, iy + len * 0.55, ix + w * 0.12, iy + len);
    ctx.quadraticCurveTo(ix + w * 0.5, iy + len * 0.52, ix + w, iy);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, ix, iy, ix, iy + len, [[0, "rgba(225,245,253,0.86)"], [0.5, "rgba(166,216,237,0.55)"], [1, "rgba(126,189,219,0.04)"]]);
    ctx.fill();
  }
  if (detailK > 0.56) {
    paintGlint(ctx, X - 36, 345, 6.4, 0.45, "224,246,253", true);
    paintGlint(ctx, X + 82, 385, 4.4, 0.35, "217,241,251", false);
  }
  ctx.restore();
}

function paintHangFrieze(ctx, detailK) {
  const X = HANG_CX;
  ctx.save();
  ctx.lineJoin = "round";
  const body = [[X - 101, 398], [X + 101, 398], [X + 92, 434], [X - 92, 434]];
  fillPoly(ctx, body, linear(ctx, X, 396, X, 436, [
    0, "#0d0c0b", 0.32, "#272017", 0.56, "#49331f", 0.8, "#251a12", 1, "#0d0c0c",
  ]));
  ctx.save();
  tracePoly(ctx, body, true);
  ctx.clip();
  softEllipse(ctx, X, 416, 101, 21, [0, "rgba(255,175,80,0.37)", 0.55, "rgba(236,134,56,0.15)", 1, "rgba(236,134,56,0)"], "lighter");
  // narrow fluted columns between the pierced arches
  for (const dx of [-85, -51, -17, 17, 51, 85]) {
    const bx = X + dx;
    ctx.beginPath();
    ctx.moveTo(bx, 401);
    ctx.lineTo(bx, 432);
    ctx.strokeStyle = "rgba(8,8,10,0.85)";
    ctx.lineWidth = 4.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx - 1.5, 402);
    ctx.lineTo(bx - 1.5, 431);
    ctx.strokeStyle = dx < 0 ? "rgba(161,209,235,0.62)" : "rgba(221,189,132,0.62)";
    ctx.lineWidth = 1.45;
    ctx.stroke();
    paintRivet(ctx, bx, 404, 2.6, dx > 0);
    paintRivet(ctx, bx, 429, 2.6, dx > 0);
  }
  const wins = [-68, -34, 0, 34, 68];
  for (let wi = 0; wi < wins.length; wi++) {
    const wx = X + wins[wi];
    const center = wi === 2;
    const ww = center ? 12 : 10.8;
    const top = center ? 404.5 : 407;
    const bottom = 424;
    ctx.save();
    ctx.shadowColor = "rgba(255,165,77,0.9)";
    ctx.shadowBlur = 9 * detailK;
    ctx.beginPath();
    ctx.moveTo(wx - ww, bottom - 2);
    ctx.lineTo(wx - ww, top + 8);
    ctx.quadraticCurveTo(wx - ww, top + 1.5, wx, top);
    ctx.quadraticCurveTo(wx + ww, top + 1.5, wx + ww, top + 8);
    ctx.lineTo(wx + ww, bottom - 2);
    ctx.quadraticCurveTo(wx, bottom + 3, wx - ww, bottom - 2);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, wx, top, wx, bottom, [
      0, "#552b1b", 0.2, "#b25d28", 0.48, "#ffbc5d", 0.67, "#ffebaf", 0.84, "#ffce75", 1, "#a75625",
    ]);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(18,12,10,0.9)";
    ctx.lineWidth = 3.3;
    ctx.stroke();
    ctx.strokeStyle = "rgba(218,183,120,0.7)";
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx, top + 5);
    ctx.lineTo(wx, bottom + 1);
    ctx.strokeStyle = "rgba(67,32,17,0.58)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx - ww + 2, top + 13);
    ctx.lineTo(wx + ww - 2, top + 13);
    ctx.strokeStyle = "rgba(70,32,16,0.46)";
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx - ww + 2.5, bottom - 4);
    ctx.quadraticCurveTo(wx, bottom - 0.3, wx + ww - 2.5, bottom - 4);
    ctx.strokeStyle = "rgba(255,248,215,0.7)";
    ctx.lineWidth = 1.15;
    ctx.stroke();
  }
  for (const dx of [-51, -17, 17, 51]) {
    const cx = X + dx;
    softEllipse(ctx, cx, 416, 7.5, 10, [0, "rgba(255,189,88,0.54)", 1, "rgba(255,189,88,0)"], "lighter");
    ctx.beginPath();
    ctx.arc(cx, 416, 3.0, 0, TAU);
    ctx.fillStyle = "rgba(255,223,153,0.93)";
    ctx.fill();
    ctx.strokeStyle = "rgba(18,12,10,0.9)";
    ctx.lineWidth = 1.55;
    ctx.stroke();
  }
  ctx.restore();
  // small top and bottom trim rails
  fillPoly(ctx, [[X - 101, 397], [X + 101, 397], [X + 98, 406], [X - 98, 406]],
    linear(ctx, X, 396, X, 407, [[0, "#f7ddac"], [0.2, "#b08c5a"], [0.6, "#6a5237"], [0.88, "#30271e"], [1, "#171716"]]));
  fillPoly(ctx, [[X - 94, 426], [X + 94, 426], [X + 92, 436], [X - 92, 436]],
    linear(ctx, X, 425, X, 437, [[0, "#dec18d"], [0.22, "#9a794e"], [0.55, "#433a2d"], [0.82, "#645037"], [1, "#241f19"]]));
  strokePoly(ctx, [[X - 98, 399], [X + 98, 399]], "rgba(255,232,184,0.68)", 1.25);
  strokePoly(ctx, [[X - 91, 433], [X + 91, 433]], "rgba(6,9,12,0.75)", 1.7);
  ctx.restore();
}

function paintHangGlass(ctx, rng, detailK) {
  const X = HANG_CX;
  ctx.save();
  ctx.lineJoin = "round";
  fillPoly(ctx, [[X - 102, 435], [X + 102, 435], [X + 108, 692], [X - 108, 692]], "#0e0b0c");

  // left side pane
  const paneL = [[X - 86, 443], [X - 54, 439], [X - 53, 679], [X - 88, 686]];
  ctx.save();
  tracePoly(ctx, paneL, true);
  ctx.clip();
  ctx.fillStyle = linear(ctx, X - 88, 0, X - 52, 0, [
    0, "#111b25", 0.2, "#24282c", 0.42, "#493323", 0.66, "#884f29", 0.86, "#c57836", 1, "#f2ae58",
  ]);
  ctx.fillRect(X - 94, 432, 48, 264);
  ctx.fillStyle = linear(ctx, X, 436, X, 690, [
    0, "rgba(3,8,13,0.82)", 0.2, "rgba(15,11,11,0.38)", 0.56, "rgba(255,199,118,0.03)", 0.9, "rgba(255,188,105,0.1)", 1, "rgba(20,12,10,0.47)",
  ]);
  ctx.fillRect(X - 94, 432, 48, 264);
  softEllipse(ctx, X - 56, 556, 17, 112, [0, "rgba(255,225,163,0.73)", 0.44, "rgba(255,169,78,0.31)", 1, "rgba(255,145,55,0)"], "lighter");
  fillPoly(ctx, [[X - 77, 447], [X - 68, 445], [X - 73, 614], [X - 82, 637]],
    linear(ctx, X - 73, 446, X - 79, 624, [[0, "rgba(177,221,241,0.3)"], [0.5, "rgba(177,221,241,0.09)"], [1, "rgba(177,221,241,0)"]]));
  ctx.beginPath();
  ctx.moveTo(X - 63, 451);
  ctx.quadraticCurveTo(X - 65, 527, X - 62, 588);
  ctx.strokeStyle = "rgba(250,240,213,0.26)";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  softEllipse(ctx, X - 63, 666, 31, 19, [0, "rgba(255,184,94,0.31)", 1, "rgba(255,164,73,0)"], "lighter");
  ctx.restore();
  strokePoly(ctx, paneL, "rgba(5,8,11,0.64)", 2, true);

  // right side pane
  const paneR = [[X + 54, 439], [X + 86, 443], [X + 89, 686], [X + 53, 679]];
  ctx.save();
  tracePoly(ctx, paneR, true);
  ctx.clip();
  ctx.fillStyle = linear(ctx, X + 51, 0, X + 90, 0, [
    0, "#f2aa52", 0.15, "#d8843a", 0.38, "#945027", 0.58, "#553222", 0.8, "#24292e", 1, "#111b24",
  ]);
  ctx.fillRect(X + 50, 432, 48, 264);
  ctx.fillStyle = linear(ctx, X, 436, X, 690, [
    0, "rgba(3,8,13,0.83)", 0.2, "rgba(16,11,11,0.39)", 0.58, "rgba(255,199,118,0.02)", 0.9, "rgba(255,188,105,0.075)", 1, "rgba(20,12,10,0.52)",
  ]);
  ctx.fillRect(X + 50, 432, 48, 264);
  softEllipse(ctx, X + 55, 556, 15, 111, [0, "rgba(255,220,155,0.57)", 0.42, "rgba(255,164,74,0.27)", 1, "rgba(255,145,55,0)"], "lighter");
  fillPoly(ctx, [[X + 69, 447], [X + 79, 448], [X + 82, 635], [X + 74, 617]],
    linear(ctx, X + 74, 448, X + 79, 626, [[0, "rgba(177,221,240,0.24)"], [0.55, "rgba(177,221,240,0.08)"], [1, "rgba(177,221,240,0)"]]));
  softEllipse(ctx, X + 65, 665, 29, 17, [0, "rgba(255,180,91,0.26)", 1, "rgba(255,162,71,0)"], "lighter");
  ctx.restore();
  strokePoly(ctx, paneR, "rgba(5,8,11,0.65)", 2, true);

  // front pane
  const paneF = [[X - 39, 436], [X + 39, 436], [X + 39, 679], [X - 40, 680]];
  ctx.save();
  tracePoly(ctx, paneF, true);
  ctx.clip();
  ctx.fillStyle = linear(ctx, X, 434, X, 684, [
    0, "#151316", 0.1, "#322019", 0.24, "#73391d", 0.4, "#c8742e",
    0.53, "#ffc96e", 0.64, "#ffe194", 0.75, "#eb9a40", 0.88, "#8e4220", 1, "#2d1814",
  ]);
  ctx.fillRect(X - 45, 431, 90, 258);
  softEllipse(ctx, X, 552, 101, 190, [
    0, "rgba(255,250,222,0.91)", 0.25, "rgba(255,235,175,0.66)", 0.5, "rgba(255,191,100,0.35)",
    0.78, "rgba(243,144,56,0.12)", 1, "rgba(243,144,56,0)",
  ], "lighter");
  softEllipse(ctx, X - 27, 442, 26, 25, [0, "rgba(3,7,11,0.72)", 0.62, "rgba(4,7,10,0.32)", 1, "rgba(4,7,10,0)"]);
  softEllipse(ctx, X + 27, 442, 25, 24, [0, "rgba(3,7,11,0.65)", 0.6, "rgba(4,7,10,0.27)", 1, "rgba(4,7,10,0)"]);
  softEllipse(ctx, X + 1, 678, 43, 15, [0, "rgba(255,189,95,0.46)", 1, "rgba(255,174,76,0)"], "lighter");
  softEllipse(ctx, X + 8, 552, 48, 113, [0, "rgba(255,244,200,0.33)", 1, "rgba(255,211,132,0)"], "lighter");
  ctx.fillStyle = linear(ctx, X - 40, 0, X - 24, 0, [[0, "rgba(7,11,15,0.6)"], [0.5, "rgba(8,11,15,0.19)"], [1, "rgba(8,11,15,0)"]]);
  ctx.fillRect(X - 40, 434, 19, 252);
  ctx.fillStyle = linear(ctx, X + 24, 0, X + 42, 0, [[0, "rgba(7,10,14,0)"], [0.5, "rgba(8,10,14,0.18)"], [1, "rgba(6,9,13,0.57)"]]);
  ctx.fillRect(X + 24, 434, 19, 252);
  // tall cool glass reflections
  fillPoly(ctx, [[X - 24, 440], [X - 8, 440], [X - 27, 588], [X - 39, 609]],
    linear(ctx, X - 15, 438, X - 32, 599, [[0, "rgba(197,230,246,0.28)"], [0.46, "rgba(190,225,242,0.12)"], [1, "rgba(190,225,242,0)"]]));
  fillPoly(ctx, [[X + 3, 439], [X + 11, 439], [X - 13, 642], [X - 20, 649]],
    linear(ctx, X + 7, 438, X - 17, 645, [[0, "rgba(255,249,228,0.2)"], [0.55, "rgba(255,244,214,0.09)"], [1, "rgba(255,244,214,0)"]]));
  fillPoly(ctx, [[X + 24, 441], [X + 33, 441], [X + 16, 511], [X + 12, 498]],
    linear(ctx, X + 28, 439, X + 15, 509, [[0, "rgba(178,220,241,0.22)"], [1, "rgba(178,220,241,0)"]]));
  ctx.beginPath();
  ctx.moveTo(X - 29, 455);
  ctx.quadraticCurveTo(X - 33, 509, X - 29, 554);
  ctx.strokeStyle = "rgba(248,250,238,0.38)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X + 30, 515);
  ctx.quadraticCurveTo(X + 33, 562, X + 27, 607);
  ctx.strokeStyle = "rgba(255,241,206,0.18)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X + 18, 454);
  ctx.quadraticCurveTo(X + 22, 464, X + 22, 480);
  ctx.strokeStyle = "rgba(204,233,247,0.31)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  softEllipse(ctx, X + 1, 642, 43, 13, [0, "rgba(255,229,164,0.23)", 1, "rgba(255,193,104,0)"], "lighter");
  paintGlassDust(ctx, rng, Math.round(15 * detailK), X - 34, 453, X + 34, 632, true);
  ctx.restore();
  strokePoly(ctx, paneF, "rgba(5,8,11,0.76)", 2.1, true);
  strokePoly(ctx, [[X - 36, 440], [X + 36, 440]], "rgba(190,225,241,0.42)", 1.2);
  strokePoly(ctx, [[X - 37, 676], [X + 37, 675]], "rgba(255,207,128,0.4)", 1.2);

  // ── candle, holder and flame (scaled smaller and more slender than on the ground) ──
  const bowl = () => {
    ctx.beginPath();
    ctx.moveTo(X - 23.5, 638);
    ctx.quadraticCurveTo(X - 21, 652, X - 9, 656);
    ctx.lineTo(X + 9, 656);
    ctx.quadraticCurveTo(X + 21, 652, X + 23.5, 638);
    ctx.closePath();
  };
  softEllipse(ctx, X + 1, 657, 30, 9, [0, "rgba(2,2,6,0.52)", 1, "rgba(2,2,6,0)"]);
  bowl();
  ctx.fillStyle = linear(ctx, X - 23, 640, X + 23, 654, [[0, "#161d25"], [0.22, "#64553e"], [0.42, "#d8b677"], [0.56, "#8e6c42"], [0.74, "#42362c"], [1, "#12171f"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(7,8,10,0.75)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  fillRoundRect(ctx, X - 4.5, 655, 9, 14, 2.5, linear(ctx, X - 4.5, 0, X + 4.5, 0, [[0, "#161b21"], [0.44, "#b28e57"], [0.64, "#e9c98e"], [1, "#342c25"]]));
  ctx.beginPath();
  ctx.ellipse(X, 670, 20, 6, 0, 0, TAU);
  ctx.fillStyle = linear(ctx, X - 20, 666, X + 20, 675, [[0, "#12171e"], [0.26, "#775e42"], [0.5, "#d9b477"], [0.73, "#7f6342"], [1, "#12161c"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(7,8,10,0.7)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(X, 638, 26.5, 7.7, 0, 0, TAU);
  ctx.fillStyle = linear(ctx, X - 26, 633, X + 26, 642, [[0, "#28343f"], [0.2, "#897b61"], [0.44, "#ffe1a2"], [0.58, "#c9a267"], [0.8, "#6f5b41"], [1, "#1e2832"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(7,8,10,0.75)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(X, 637.5, 19.5, 4.6, 0, 0, TAU);
  ctx.fillStyle = "rgba(29,19,13,0.82)";
  ctx.fill();
  // slim ivory candle column
  const candle = [[X - 10, 597], [X + 10, 597], [X + 11.5, 640], [X - 11.5, 640]];
  fillPoly(ctx, candle, linear(ctx, X - 11, 0, X + 11, 0, [
    0, "#715c46", 0.14, "#be9d69", 0.34, "#fff0c8", 0.5, "#ffe4ad", 0.7, "#caa369", 0.9, "#8b6c47", 1, "#564334",
  ]));
  ctx.save();
  tracePoly(ctx, candle, true);
  ctx.clip();
  softEllipse(ctx, X - 1, 621, 6.5, 26, [0, "rgba(255,250,225,0.7)", 1, "rgba(255,244,209,0)"]);
  softEllipse(ctx, X - 8, 631, 7, 20, [0, "rgba(255,176,85,0.23)", 1, "rgba(255,165,77,0)"], "lighter");
  softEllipse(ctx, X + 9, 613, 5, 22, [0, "rgba(77,46,29,0.37)", 1, "rgba(77,46,29,0)"]);
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(X, 597, 10, 3.6, 0, 0, TAU);
  ctx.fillStyle = linear(ctx, X - 10, 594, X + 10, 600, [[0, "#977445"], [0.36, "#fff1c7"], [0.68, "#f2d49b"], [1, "#86633f"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(102,70,37,0.6)";
  ctx.lineWidth = 1.05;
  ctx.stroke();
  for (const [dx, len, w] of [[-5, 19, 3.8], [2.5, 12, 3.1], [6.5, 25, 4.1], [-1, 7, 2.8]]) {
    roundedRectPath(ctx, X + dx - w * 0.5, 594, w, len, w * 0.5);
    ctx.fillStyle = linear(ctx, X + dx - w, 594, X + dx + w, 594 + len, [[0, "#fff2cc"], [0.46, "#e3bd84"], [0.82, "#aa824e"], [1, "#73532f"]]);
    ctx.fill();
    ctx.strokeStyle = "rgba(91,61,34,0.43)";
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(X + 1, 598);
  ctx.bezierCurveTo(X + 3, 593, X - 2, 590, X + 1, 585);
  ctx.strokeStyle = "#2b1a12";
  ctx.lineWidth = 2.3;
  ctx.lineCap = "round";
  ctx.stroke();
  softEllipse(ctx, X + 1, 587, 3.8, 3.8, [0, "rgba(255,232,159,0.98)", 0.5, "rgba(255,168,69,0.59)", 1, "rgba(255,150,50,0)"], "lighter");
  paintFlameBase(ctx, X, 592, 41, 68, detailK, -1.1);
  softEllipse(ctx, X - 29, 505, 5.5, 24, [0, "rgba(255,247,218,0.27)", 1, "rgba(255,244,211,0)"], "lighter");
  ctx.restore();
}

function paintHangFrame(ctx, detailK) {
  const X = HANG_CX;
  ctx.save();
  ctx.lineJoin = "round";
  // four visible piers: steel-blue at the corners, warm bronze on the front
  paintMetalBar(ctx, [[X - 108, 434], [X - 87, 432], [X - 86, 688], [X - 109, 687]], [
    0, "#060d16", 0.18, "#213440", 0.4, "#526873", 0.54, "#978c76", 0.66, "#555a54", 0.84, "#29343b", 1, "#0c141d",
  ], { coolLeft: "rgba(172,223,246,0.86)", coolWidth: 1.9, edge: 1.8 });
  paintMetalBar(ctx, [[X + 87, 432], [X + 108, 434], [X + 109, 687], [X + 86, 688]], [
    0, "#0d151d", 0.16, "#3c3f3a", 0.34, "#776a51", 0.5, "#b89a68", 0.64, "#695a43", 0.82, "#30424c", 1, "#0c1620",
  ], { coolRight: "rgba(161,209,232,0.5)", coolWidth: 1.6, edge: 1.8 });
  paintMetalBar(ctx, [[X - 55, 434], [X - 38, 434], [X - 38, 682], [X - 54, 682]], [
    0, "#11161b", 0.1, "#3f3c35", 0.26, "#816a4b", 0.41, "#c8a56c", 0.51, "#f0d6a0",
    0.62, "#b08d5b", 0.75, "#69533b", 0.88, "#31383a", 1, "#0f171e",
  ], { coolLeft: "rgba(181,223,242,0.74)", coolWidth: 1.8, warmCenter: 0.48, warmWidth: 1.8, edge: 2.1 });
  paintMetalBar(ctx, [[X + 38, 434], [X + 55, 434], [X + 54, 682], [X + 38, 682]], [
    0, "#141517", 0.1, "#3d352b", 0.24, "#786044", 0.38, "#bf9b62", 0.5, "#efd69f",
    0.6, "#b08e5e", 0.74, "#64533f", 0.86, "#3c4c55", 1, "#0d1821",
  ], { coolRight: "rgba(170,216,238,0.72)", coolWidth: 1.7, warmCenter: 0.5, warmWidth: 1.6, edge: 2.1 });
  // cast collars (top and bottom) on all four piers
  paintPillarCollar(ctx, X - 97.5, X - 97.5, 447, 13.0, [[0, "#111c26"], [0.24, "#526771"], [0.46, "#c8b189"], [0.6, "#7b6c54"], [0.83, "#3e4545"], [1, "#0c151e"]]);
  paintPillarCollar(ctx, X - 46.5, X - 46, 448, 11.5, [[0, "#1b1815"], [0.2, "#715e44"], [0.43, "#dbbd85"], [0.56, "#f7e1af"], [0.7, "#a28456"], [0.86, "#4e463b"], [1, "#14181c"]]);
  paintPillarCollar(ctx, X + 46.5, X + 46, 448, 11.5, [[0, "#181716"], [0.2, "#6d5a41"], [0.42, "#c6a56e"], [0.55, "#f0d8a2"], [0.7, "#997d54"], [0.86, "#43515a"], [1, "#0d1720"]]);
  paintPillarCollar(ctx, X + 97.5, X + 97.5, 447, 13.0, [[0, "#1e1d1a"], [0.24, "#775f43"], [0.46, "#c3a36f"], [0.66, "#65543f"], [0.86, "#364851"], [1, "#0d1821"]]);
  paintPillarCollar(ctx, X - 97.5, X - 97.5, 669, 13.0, [[0, "#111c25"], [0.22, "#4f646e"], [0.46, "#bda77f"], [0.6, "#766851"], [0.84, "#394448"], [1, "#0b141d"]]);
  paintPillarCollar(ctx, X - 46, X - 46, 668, 11.8, [[0, "#1b1815"], [0.2, "#6a583f"], [0.43, "#d1af77"], [0.57, "#f1d9a0"], [0.72, "#987b51"], [0.86, "#4a473d"], [1, "#12181d"]]);
  paintPillarCollar(ctx, X + 46, X + 46, 668, 11.8, [[0, "#171615"], [0.2, "#66543e"], [0.42, "#c3a16b"], [0.56, "#eed49c"], [0.72, "#94784b"], [0.88, "#42535c"], [1, "#0d1720"]]);
  paintPillarCollar(ctx, X + 97.5, X + 97.5, 669, 13.0, [[0, "#1d1c19"], [0.24, "#735d41"], [0.48, "#b79867"], [0.68, "#60503d"], [0.86, "#34464f"], [1, "#0c1720"]]);
  // rivets and subtle bronze flutes
  for (const side of [-1, 1]) {
    const fx = X + side * 46.5;
    for (const ry of [463, 479, 641, 654]) paintRivet(ctx, fx, ry, side > 0 ? 3.0 : 3.1, side > 0);
    ctx.beginPath();
    ctx.moveTo(fx + 1.5, 490);
    ctx.lineTo(fx + 1.5, 630);
    ctx.strokeStyle = side < 0 ? "rgba(245,220,166,0.4)" : "rgba(235,211,162,0.3)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx + 4.3, 490);
    ctx.lineTo(fx + 4.3, 630);
    ctx.strokeStyle = "rgba(17,15,14,0.45)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }
  for (const [px, py] of [[X - 98, 467], [X + 98, 467], [X - 98, 646], [X + 98, 646]]) paintRivet(ctx, px, py, 2.6, px > X);
  // small brass spandrel scrolls inside the front pane corners
  paintBrassScroll(ctx, () => {
    ctx.beginPath(); ctx.moveTo(X - 35, 674);
    ctx.bezierCurveTo(X - 33, 661, X - 24, 656, X - 19, 661);
    ctx.bezierCurveTo(X - 14, 667, X - 21, 674, X - 26, 669);
  }, 2.8);
  paintBrassScroll(ctx, () => {
    ctx.beginPath(); ctx.moveTo(X + 35, 674);
    ctx.bezierCurveTo(X + 33, 661, X + 24, 656, X + 19, 661);
    ctx.bezierCurveTo(X + 14, 667, X + 21, 674, X + 26, 669);
  }, 2.8);
  paintBrassScroll(ctx, () => {
    ctx.beginPath(); ctx.moveTo(X - 35, 444);
    ctx.bezierCurveTo(X - 29, 441, X - 23, 444, X - 19, 451);
  }, 2.4);
  paintBrassScroll(ctx, () => {
    ctx.beginPath(); ctx.moveTo(X + 35, 444);
    ctx.bezierCurveTo(X + 29, 441, X + 23, 444, X + 19, 451);
  }, 2.4);

  // iron header band bridging frieze and piers
  const head = [[X - 102, 431], [X + 102, 431], [X + 98, 444], [X - 98, 444]];
  fillPoly(ctx, head, linear(ctx, X, 430, X, 445, [
    0, "#dbbe8b", 0.16, "#8c7553", 0.38, "#403f37", 0.55, "#232a2c",
    0.72, "#514a3d", 0.9, "#a58c65", 1, "#28241e",
  ]));
  strokePoly(ctx, [[X - 98, 432.5], [X + 98, 432.5]], "rgba(250,223,176,0.55)", 1.25);
  strokePoly(ctx, [[X - 95, 442.5], [X + 95, 442.5]], "rgba(5,9,12,0.73)", 1.8);
  softEllipse(ctx, X, 442, 82, 10, [0, "rgba(255,188,95,0.37)", 1, "rgba(255,171,77,0)"], "lighter");

  // ── forged base: sill, plinth, engraved facets and pendant amber bead ───────
  ctx.save();
  softEllipse(ctx, X, 688, 128, 15, [0, "rgba(0,2,7,0.63)", 1, "rgba(0,2,7,0)"]);
  // bottom sill hugging the glass
  const sill = [[X - 110, 679], [X + 110, 679], [X + 118, 692], [X - 118, 692]];
  fillPoly(ctx, sill, linear(ctx, X, 678, X, 694, [
    0, "#f3dba7", 0.16, "#b2915d", 0.35, "#5b4c37", 0.54, "#272925",
    0.72, "#615039", 0.88, "#af9467", 1, "#342d24",
  ]));
  ctx.save();
  tracePoly(ctx, sill, true);
  ctx.clip();
  softEllipse(ctx, X, 685, 100, 9, [0, "rgba(255,188,95,0.52)", 1, "rgba(255,171,76,0)"], "lighter");
  const beads = detailK > 0.58 ? 23 : 13;
  for (let i = 0; i < beads; i++) {
    const bx = X + lerp(-97, 97, i / (beads - 1));
    if (Math.abs(bx - X) < 15) continue;
    ctx.beginPath();
    ctx.arc(bx, 686, 2.1, 0, TAU);
    ctx.fillStyle = radial(ctx, bx - 0.5, 685.5, 0.2, 2.5, [[0, "#fff0c0"], [0.5, "#b18e5c"], [1, "#3b2e21"]]);
    ctx.fill();
  }
  ctx.restore();
  strokePoly(ctx, [[X - 107, 680.5], [X + 107, 680.5]], "rgba(255,235,190,0.69)", 1.45);
  strokePoly(ctx, [[X - 112, 690.5], [X + 112, 690.5]], "rgba(5,8,11,0.75)", 2);

  const upper = [[X - 116, 692], [X + 116, 692], [X + 124, 712], [X - 124, 712]];
  fillPoly(ctx, upper, linear(ctx, X - 124, 0, X + 124, 0, [
    0, "#0a151f", 0.09, "#354b58", 0.19, "#776f5b", 0.3, "#a98659", 0.42, "#e1c187",
    0.5, "#bd9b67", 0.59, "#dcc087", 0.71, "#8e7250", 0.84, "#485454", 0.94, "#223845", 1, "#09141e",
  ]));
  ctx.save();
  tracePoly(ctx, upper, true);
  ctx.clip();
  softEllipse(ctx, X, 698, 110, 9, [0, "rgba(255,232,181,0.36)", 1, "rgba(255,217,151,0)"], "lighter");
  for (const dx of [-92, -72, -52, 52, 72, 92]) paintRivet(ctx, X + dx, 702, 2.65, dx > 0);
  ctx.restore();
  strokePoly(ctx, [[X - 118, 694], [X + 118, 694]], "rgba(255,233,190,0.56)", 1.2);
  strokePoly(ctx, [[X - 121, 711], [X + 121, 711]], "rgba(5,8,11,0.75)", 2);

  // three-faceted belly
  const belly = [[X - 126, 711], [X + 126, 711], [X + 131, 730], [X - 131, 730]];
  fillPoly(ctx, belly, linear(ctx, X - 131, 711, X + 131, 730, [
    0, "#07131d", 0.12, "#293d4b", 0.27, "#5b5548", 0.43, "#836b49", 0.55, "#a18154",
    0.7, "#66523a", 0.86, "#39454a", 1, "#08131d",
  ]));
  fillPoly(ctx, [[X - 47, 712], [X + 47, 712], [X + 54, 730], [X - 54, 730]],
    linear(ctx, X, 711, X, 731, [
      0, "#ead09b", 0.16, "#aa8658", 0.42, "#654f37", 0.65, "#80603f", 0.86, "#553f2d", 1, "#28211c",
    ]));
  ctx.save();
  tracePoly(ctx, belly, true);
  ctx.clip();
  softEllipse(ctx, X, 733, 63, 12, [0, "rgba(255,185,92,0.43)", 0.55, "rgba(255,164,72,0.18)", 1, "rgba(255,153,62,0)"], "lighter");
  ctx.beginPath();
  ctx.moveTo(X - 47, 712); ctx.lineTo(X - 54, 730);
  ctx.strokeStyle = "rgba(6,9,12,0.8)";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X + 47, 712); ctx.lineTo(X + 54, 730);
  ctx.strokeStyle = "rgba(6,9,12,0.8)";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();
  // small chased scroll motif on the belly front
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(X + side * 8, 723);
    ctx.bezierCurveTo(X + side * 16, 726, X + side * 25, 723, X + side * 30, 719);
    ctx.bezierCurveTo(X + side * 35, 716, X + side * 42, 718, X + side * 41, 723);
    ctx.bezierCurveTo(X + side * 40, 727, X + side * 35, 725, X + side * 37, 722);
    ctx.strokeStyle = "rgba(22,16,12,0.76)";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(X + side * 8, 722);
    ctx.bezierCurveTo(X + side * 16, 725, X + side * 25, 722, X + side * 30, 718);
    ctx.strokeStyle = "rgba(245,214,160,0.56)";
    ctx.lineWidth = 1.15;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(X, 716); ctx.lineTo(X + 5, 722); ctx.lineTo(X, 727); ctx.lineTo(X - 5, 722); ctx.closePath();
  ctx.fillStyle = linear(ctx, X - 5, 716, X + 5, 727, [[0, "#2d2117"], [0.48, "#ebcc90"], [1, "#6e5132"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(22,15,11,0.74)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const lower = [[X - 131, 729], [X + 131, 729], [X + 136, 741], [X - 136, 741]];
  fillPoly(ctx, lower, linear(ctx, X - 136, 0, X + 136, 0, [
    0, "#07121c", 0.09, "#354b58", 0.22, "#80725b", 0.36, "#cab082", 0.5, "#a18661",
    0.62, "#d5b985", 0.77, "#655643", 0.9, "#2f414b", 1, "#07131c",
  ]));
  softEllipse(ctx, X, 734, 105, 6, [0, "rgba(255,203,120,0.31)", 1, "rgba(255,190,103,0)"], "lighter");
  strokePoly(ctx, [[X - 129, 731], [X + 129, 731]], "rgba(255,232,188,0.57)", 1.2);
  strokePoly(ctx, [[X - 132, 739], [X + 132, 739]], "rgba(4,8,11,0.75)", 1.9);

  const lip = [[X - 137, 739], [X + 137, 739], [X + 140, 750], [X - 140, 750]];
  fillPoly(ctx, lip, linear(ctx, X, 738, X, 752, [[0, "#e2c28b"], [0.2, "#8f7652"], [0.4, "#3d372e"], [0.64, "#232927"], [0.84, "#544a3b"], [1, "#1c201f"]]));
  strokePoly(ctx, [[X - 136, 741], [X + 136, 741]], "rgba(255,230,182,0.46)", 1.1);
  strokePoly(ctx, [[X - 139, 749], [X + 139, 749]], "rgba(4,7,10,0.75)", 1.8);
  // pendant brass cup and glowing amber crystal drop
  softEllipse(ctx, X, 764, 15, 20, [0, "rgba(255,170,80,0.42)", 0.55, "rgba(255,159,68,0.19)", 1, "rgba(255,145,55,0)"], "lighter");
  ctx.beginPath();
  ctx.ellipse(X, 752.5, 7.5, 4.2, 0, 0, TAU);
  ctx.strokeStyle = "#18191a";
  ctx.lineWidth = 3.3;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X, 752);
  ctx.bezierCurveTo(X + 10.5, 759, X + 10, 770, X, 776);
  ctx.bezierCurveTo(X - 10, 770, X - 10.5, 759, X, 752);
  ctx.closePath();
  ctx.fillStyle = radial(ctx, X - 2.4, 762, 1, 15, [[0, "#fff3c4"], [0.24, "#ffd177"], [0.55, "#d77d38"], [0.82, "#7d3c25"], [1, "#301c1c"]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(19,12,12,0.8)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X - 4, 758);
  ctx.quadraticCurveTo(X - 5.4, 764, X - 2.6, 770);
  ctx.strokeStyle = "rgba(255,247,213,0.72)";
  ctx.lineWidth = 1.45;
  ctx.stroke();
  fillRoundRect(ctx, X - 6, 750.5, 12, 5.3, 2, linear(ctx, X - 6, 0, X + 6, 0, [[0, "#4e4c42"], [0.45, "#dec089"], [0.62, "#8a714d"], [1, "#222321"]]));
  ctx.restore();
  ctx.restore();
}

function paintHangingBase(ctx, width, height, detailK, seed) {
  const rng = createLanternRng(seed + ":hanging");
  ctx.setTransform(width / 1200, 0, 0, height / 900, 0, 0);
  ctx.clearRect(0, 0, 1200, 900);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  // atmospheric dark backing behind the right-hand pine mass so needles stay legible
  // on the bright aurora background without forming a rectangular cutout
  softEllipse(ctx, 1080, 110, 235, 165, [
    0, "rgba(3,10,21,0.35)", 0.46, "rgba(3,10,21,0.22)", 0.8, "rgba(3,10,21,0.07)", 1, "rgba(3,10,21,0)",
  ]);
  // back boughs
  for (let i = 0; i < HANG_BOUGHS_BACK.length; i++) {
    paintFirBough(ctx, HANG_BOUGHS_BACK[i], rng, detailK);
  }
  // bracket sits over the back needles, then front boughs overlap it naturally
  paintHangingArm(ctx, detailK);
  for (let i = 0; i < HANG_BOUGHS_FRONT.length; i++) {
    paintFirBough(ctx, HANG_BOUGHS_FRONT[i], rng, detailK);
  }
  // chain, wine ribbon, lantern
  paintHangingChain(ctx, detailK);
  paintChainRibbon(ctx, detailK);
  paintHangBail(ctx, detailK);
  paintHangCap(ctx, detailK);
  paintHangFrieze(ctx, detailK);
  paintHangGlass(ctx, rng, detailK);
  paintHangFrame(ctx, detailK);
  // quiet cold sparkle on the outer pine tips
  if (detailK > 0.58) {
    paintGlint(ctx, 619, 39, 5.5, 0.35, "207,237,248", true);
    paintGlint(ctx, 1092, 153, 5, 0.28, "211,238,247", false);
    paintGlint(ctx, 750, 34, 4.5, 0.25, "221,242,248", false);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Additive overlays + glow textures (small, re-painted only as needed)
// ─────────────────────────────────────────────────────────────────────────────

function paintCarriageOverlay(ctx, cw, ch, t, detailK) {
  const r = LANTERN_OVERLAY_REGIONS.carriage;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, cw, ch);
  ctx.setTransform(cw / r.width, 0, 0, ch / r.height, -r.x * cw / r.width, -r.y * ch / r.height);
  const s1 = Math.sin(t * 2.25 + 0.2);
  const s2 = Math.sin(t * 5.7 + 1.1);
  const sx = 1 + 0.035 * s1;
  const sy = 1 + 0.045 * s2;
  // soft local bloom around the flame — additive, small, nowhere near full-screen
  softEllipse(ctx, 300, 552, 73, 94, [
    0, "rgba(255,216,145,0.08)",
    0.4, "rgba(255,178,86,0.038)",
    1, "rgba(255,162,74,0)",
  ], "lighter");
  // breathing golden tongue
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.translate(300, 588);
  ctx.scale(sx, sy);
  ctx.translate(-300, -588);
  ctx.beginPath();
  ctx.moveTo(300 - 15, 586);
  ctx.bezierCurveTo(300 - 29, 566, 300 - 21, 542, 300 + 1.2, 517);
  ctx.bezierCurveTo(300 + 20, 543, 300 + 30, 565, 300 + 17, 584);
  ctx.bezierCurveTo(300 + 11, 593, 300 - 8, 593, 300 - 15, 586);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, 300, 512, 300, 592, [
    0, "rgba(255,197,95,0.07)",
    0.24, "rgba(255,217,131,0.16)",
    0.52, "rgba(255,235,177,0.22)",
    0.78, "rgba(255,195,89,0.15)",
    1, "rgba(255,178,77,0.06)",
  ]);
  ctx.fill();
  ctx.restore();
  softEllipse(ctx, 300, 551, 11.5 + 1.0 * s1, 31 + 2.2 * s2, [
    0, "rgba(255,249,220,0.25)",
    0.46, "rgba(255,225,156,0.11)",
    1, "rgba(255,216,133,0)",
  ], "lighter");
  // small glints on glass and brass; never bright enough to become a beacon
  const g1 = 0.5 + 0.5 * Math.sin(t * 1.12 + 0.6);
  const g2 = 0.5 + 0.5 * Math.sin(t * 1.53 + 2.2);
  const g3 = 0.5 + 0.5 * Math.sin(t * 0.88 + 4.1);
  paintGlint(ctx, 264, 481, 14 + 3 * g1, 0.09 + (0.2 + 0.07 * detailK) * g1, "223,243,252", true);
  paintGlint(ctx, 234.5, 444, 8, 0.05 + 0.19 * g2, "255,236,184", false);
  paintGlint(ctx, 350, 623, 7, 0.04 + 0.14 * g3, "255,218,151", false);
  ctx.globalCompositeOperation = "source-over";
}

function paintHangingOverlay(ctx, cw, ch, t, detailK) {
  const r = LANTERN_OVERLAY_REGIONS.hanging;
  const X = HANG_CX;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, cw, ch);
  ctx.setTransform(cw / r.width, 0, 0, ch / r.height, -r.x * cw / r.width, -r.y * ch / r.height);
  const s1 = Math.sin(t * 2.05 + 0.9);
  const s2 = Math.sin(t * 5.2 + 2.0);
  const sx = 1 + 0.04 * s1;
  const sy = 1 + 0.045 * s2;
  softEllipse(ctx, X, 552, 65, 88, [
    0, "rgba(255,225,167,0.22)",
    0.42, "rgba(255,185,98,0.115)",
    1, "rgba(255,159,72,0)",
  ], "lighter");
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.translate(X, 592);
  ctx.scale(sx, sy);
  ctx.translate(-X, -592);
  ctx.beginPath();
  ctx.moveTo(X - 12, 590);
  ctx.bezierCurveTo(X - 24, 572, X - 17, 550, X + 0.6, 528);
  ctx.bezierCurveTo(X + 16, 551, X + 24, 571, X + 14, 588);
  ctx.bezierCurveTo(X + 8, 595, X - 6, 596, X - 12, 590);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, X, 524, X, 596, [
    0, "rgba(255,194,91,0.15)",
    0.25, "rgba(255,230,162,0.34)",
    0.52, "rgba(255,247,209,0.44)",
    0.8, "rgba(255,205,107,0.29)",
    1, "rgba(255,176,76,0.08)",
  ]);
  ctx.fill();
  ctx.restore();
  softEllipse(ctx, X + 0.5, 552, 9.4 + 0.8 * s1, 27 + 2.0 * s2, [
    0, "rgba(255,254,240,0.52)",
    0.46, "rgba(255,238,187,0.26)",
    1, "rgba(255,216,133,0)",
  ], "lighter");
  const g1 = 0.5 + 0.5 * Math.sin(t * 1.08 + 0.3);
  const g2 = 0.5 + 0.5 * Math.sin(t * 1.47 + 1.8);
  const g3 = 0.5 + 0.5 * Math.sin(t * 0.94 + 3.6);
  paintGlint(ctx, X - 27, 486, 12 + 2.5 * g1, 0.08 + (0.21 + 0.08 * detailK) * g1, "220,242,252", true);
  paintGlint(ctx, X - 96, 454, 7.2, 0.04 + 0.17 * g2, "255,231,178", false);
  paintGlint(ctx, X + 64, 594, 6.2, 0.03 + 0.14 * g3, "255,214,142", false);
  ctx.globalCompositeOperation = "source-over";
}

function paintGlowTexture(ctx, size) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, size, size);
  ctx.setTransform(size / 256, 0, 0, size / 256, 0, 0);
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  addStops(g, [
    0, "rgba(255,226,168,0.48)",
    0.16, "rgba(255,207,137,0.34)",
    0.36, "rgba(255,175,94,0.17)",
    0.62, "rgba(248,142,70,0.065)",
    0.86, "rgba(232,124,59,0.015)",
    1, "rgba(230,120,58,0)",
  ]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // two offset breaths break the mathematical-circle feel of the halo
  softEllipse(ctx, 114, 111, 74, 80, [0, "rgba(255,231,182,0.14)", 1, "rgba(255,231,182,0)"]);
  softEllipse(ctx, 151, 137, 59, 66, [0, "rgba(255,183,101,0.10)", 1, "rgba(255,183,101,0)"]);
  softEllipse(ctx, 131, 123, 24, 37, [0, "rgba(255,246,215,0.16)", 1, "rgba(255,236,188,0)"]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public factory
// ─────────────────────────────────────────────────────────────────────────────

function configureTexture(THREE, texture, mip, name) {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = !!mip;
  texture.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.name = name;
  return texture;
}

/**
 * Build the original winter-lantern layer.
 *
 * @param {object} options
 * @param {any} options.THREE Three.js namespace (r170-compatible Sprite/CanvasTexture API).
 * @param {any} options.camera Perspective camera already attached to the scene; the
 *   caller must add the returned `group` with `camera.add(lanterns.group)`.
 * @param {"high"|"balanced"|"low"|string} [options.quality="high"] Initial detail tier.
 * @param {number|string} [options.seed=20261225] Deterministic artwork seed.
 * @returns {{
 *   group:any,
 *   update:(dt:number,time:number,opts?:{galaxy?:number,intro?:number,dim?:number,reduced?:boolean})=>void,
 *   setQuality:(quality:string)=>void,
 *   dispose:()=>void,
 *   quality:string, layout:string, activeCount:number, activeSprites:number, alpha:number
 * }}
 */
export function createWinterLanterns(options) {
  const { THREE, camera, quality: qualityIn = "high", seed = 20261225 } = options || {};
  if (!THREE || typeof THREE.Sprite !== "function" || typeof THREE.CanvasTexture !== "function" ||
      typeof THREE.SpriteMaterial !== "function" || typeof THREE.Group !== "function") {
    throw new TypeError("createWinterLanterns: THREE (three.js r170 namespace) is required");
  }
  if (!camera || typeof camera !== "object") {
    throw new TypeError("createWinterLanterns: camera is required");
  }
  if (typeof document === "undefined" || !document || typeof document.createElement !== "function") {
    throw new Error("createWinterLanterns: DOM canvas support is required to paint artwork");
  }

  let quality = normalizeLanternQuality(qualityIn);
  let detailK = QUALITY_DETAIL[quality];
  let overlayFps = QUALITY_OVERLAY_FPS[quality];
  let presetKey = "wide";
  let disposed = false;
  let dirty = true;
  let layoutSynced = false;
  let lastAspect = -1;
  let animTime = 0;
  let reducedLatched = false;
  let lastFade = 0;
  let activeSpriteCount = 0;
  const basis = [0, 0, 0, 0];
  const lastBasis = [NaN, NaN, NaN, NaN];
  const activeLanterns = [];
  const EMPTY_OPTS = {};

  const group = new THREE.Group();
  group.name = "winter-lanterns";
  group.visible = false;

  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = Math.max(4, w | 0);
    c.height = Math.max(4, h | 0);
    return c;
  }

  function makeLantern(kind) {
    const meta = LANTERN_CANVAS[kind];
    const plan = getLanternCanvasPlan(kind, quality);
    const baseCanvas = makeCanvas(plan.width, plan.height);
    const baseTexture = configureTexture(THREE, new THREE.CanvasTexture(baseCanvas), true, "winter-lanterns-" + kind + "-base");
    const baseMaterial = new THREE.SpriteMaterial({
      map: baseTexture, transparent: true, opacity: 0, color: 0xffffff,
      depthTest: true, depthWrite: false, fog: false,
    });
    baseMaterial.name = "winter-lanterns-" + kind + "-base-mat";
    const baseSprite = new THREE.Sprite(baseMaterial);
    baseSprite.name = "winter-lanterns-" + kind + "-base";
    baseSprite.center.set(meta.anchorX / meta.width, 1 - meta.anchorY / meta.height);
    baseSprite.renderOrder = 6;
    baseSprite.visible = false;
    baseSprite.raycast = () => {};
    group.add(baseSprite);

    const glowCanvas = makeCanvas(plan.glowSize, plan.glowSize);
    const glowTexture = configureTexture(THREE, new THREE.CanvasTexture(glowCanvas), false, "winter-lanterns-" + kind + "-glow");
    const glowMaterial = new THREE.SpriteMaterial({
      map: glowTexture, transparent: true, opacity: 0, color: 0xffffff,
      blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false,
      fog: false, toneMapped: false,
    });
    glowMaterial.name = "winter-lanterns-" + kind + "-glow-mat";
    const glowSprite = new THREE.Sprite(glowMaterial);
    glowSprite.name = "winter-lanterns-" + kind + "-glow";
    glowSprite.center.set(0.5, 0.5);
    glowSprite.renderOrder = 7;
    glowSprite.visible = false;
    glowSprite.raycast = () => {};
    group.add(glowSprite);

    const overlayRegion = LANTERN_OVERLAY_REGIONS[kind];
    const overlayCanvas = makeCanvas(plan.overlay ? plan.overlay.pixelWidth : 4, plan.overlay ? plan.overlay.pixelHeight : 4);
    const overlayTexture = configureTexture(THREE, new THREE.CanvasTexture(overlayCanvas), false, "winter-lanterns-" + kind + "-overlay");
    const overlayMaterial = new THREE.SpriteMaterial({
      map: overlayTexture, transparent: true, opacity: 0, color: 0xffffff,
      blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false,
      fog: false, toneMapped: false,
    });
    overlayMaterial.name = "winter-lanterns-" + kind + "-overlay-mat";
    const overlaySprite = new THREE.Sprite(overlayMaterial);
    overlaySprite.name = "winter-lanterns-" + kind + "-overlay";
    overlaySprite.center.set(0.5, 0.5);
    overlaySprite.renderOrder = 8;
    overlaySprite.visible = false;
    overlaySprite.raycast = () => {};
    group.add(overlaySprite);

    return {
      kind, meta, overlayRegion,
      baseCanvas, baseCtx: null, baseTexture, baseMaterial, baseSprite,
      glowCanvas, glowCtx: null, glowTexture, glowMaterial, glowSprite,
      overlayCanvas, overlayCtx: null, overlayTexture, overlayMaterial, overlaySprite,
      hasOverlay: false, active: false, slot: null,
      overlayLastTick: -1e9, glowW: 1, glowH: 1, overlayW: 1, overlayH: 1,
    };
  }

  const lanterns = [makeLantern("carriage"), makeLantern("hanging")];
  const lanternById = Object.create(null);
  lanternById.carriage = lanterns[0];
  lanternById.bough = lanterns[1];

  function paintOverlayFor(l, t, dK) {
    if (!l.hasOverlay) return;
    const cw = l.overlayCanvas.width;
    const ch = l.overlayCanvas.height;
    const ctx = l.overlayCtx || l.overlayCanvas.getContext("2d");
    if (!ctx) throw new Error("createWinterLanterns: 2D canvas context unavailable");
    l.overlayCtx = ctx;
    if (l.kind === "carriage") paintCarriageOverlay(ctx, cw, ch, t, dK);
    else paintHangingOverlay(ctx, cw, ch, t, dK);
    l.overlayTexture.needsUpdate = true;
  }

  function paintGlowFor(l) {
    const plan = getLanternCanvasPlan(l.kind, quality);
    const size = plan.glowSize;
    if (l.glowCanvas.width !== size || l.glowCanvas.height !== size) {
      l.glowCanvas.width = size;
      l.glowCanvas.height = size;
    }
    const ctx = l.glowCtx || l.glowCanvas.getContext("2d");
    if (!ctx) throw new Error("createWinterLanterns: 2D canvas context unavailable");
    l.glowCtx = ctx;
    paintGlowTexture(ctx, size);
    l.glowTexture.needsUpdate = true;
  }

  function paintBaseFor(l) {
    const plan = getLanternCanvasPlan(l.kind, quality);
    if (l.baseCanvas.width !== plan.width || l.baseCanvas.height !== plan.height) {
      l.baseCanvas.width = plan.width;
      l.baseCanvas.height = plan.height;
    }
    const ctx = l.baseCanvas.getContext("2d");
    if (!ctx) throw new Error("createWinterLanterns: 2D canvas context unavailable");
    l.baseCtx = ctx;
    if (l.kind === "carriage") paintCarriageBase(ctx, plan.width, plan.height, detailK, seed);
    else paintHangingBase(ctx, plan.width, plan.height, detailK, seed);
    l.baseTexture.needsUpdate = true;
    l.hasOverlay = !!plan.overlay;
    if (l.hasOverlay) {
      if (l.overlayCanvas.width !== plan.overlay.pixelWidth || l.overlayCanvas.height !== plan.overlay.pixelHeight) {
        l.overlayCanvas.width = plan.overlay.pixelWidth;
        l.overlayCanvas.height = plan.overlay.pixelHeight;
        l.overlayCtx = null;
      }
      paintOverlayFor(l, 0, detailK);
      l.overlaySprite.visible = true;
    } else {
      l.overlaySprite.visible = false;
    }
    l.overlayLastTick = -1e9;
    l.baseMaterial.opacity = 0;
    l.glowMaterial.opacity = 0;
    l.overlayMaterial.opacity = 0;
  }

  function syncLayout(aspect) {
    presetKey = lanternPreset(aspect);
    const slots = resolveLanternSlots(aspect);
    activeLanterns.length = 0;
    for (let i = 0; i < lanterns.length; i++) {
      const l = lanterns[i];
      l.active = false;
      l.slot = null;
      l.baseSprite.visible = false;
      l.glowSprite.visible = false;
      l.overlaySprite.visible = false;
    }
    const rank = QUALITY_RANK[quality];
    let spriteCount = 0;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const l = lanternById[slot.id];
      if (!l) continue;
      if (slot.rank != null && rank < slot.rank) continue;
      const meta = l.meta;
      const d = slot.depth;
      const worldH = (slot.h * 2 * d) / basis[1];
      const worldW = worldH * (meta.width / meta.height);
      const unit = worldH / meta.height;
      // inverse of ndcX = m0*x/d − m8, ndcY = m5*y/d − m9
      const px = (d * ((slot.x - 0.5) * 2 + basis[2])) / basis[0];
      const py = (d * ((0.5 - slot.y) * 2 + basis[3])) / basis[1];
      const pz = -d;
      l.slot = slot;
      l.active = true;
      l.baseSprite.position.set(px, py, pz);
      l.baseSprite.scale.set(worldW, worldH, 1);
      l.baseSprite.center.set(meta.anchorX / meta.width, 1 - meta.anchorY / meta.height);
      l.baseSprite.visible = true;

      const gr = LANTERN_GLOW_REGIONS[l.kind];
      l.glowW = gr.size * unit;
      l.glowH = gr.size * unit;
      l.glowSprite.position.set(px + (gr.cx - meta.anchorX) * unit, py + (meta.anchorY - gr.cy) * unit, pz);
      l.glowSprite.scale.set(l.glowW, l.glowH, 1);
      l.glowSprite.center.set(0.5, 0.5);
      l.glowSprite.visible = true;

      const or = l.overlayRegion;
      l.overlayW = or.width * unit;
      l.overlayH = or.height * unit;
      l.overlaySprite.position.set(
        px + (or.x + or.width * 0.5 - meta.anchorX) * unit,
        py + (meta.anchorY - (or.y + or.height * 0.5)) * unit,
        pz,
      );
      l.overlaySprite.scale.set(l.overlayW, l.overlayH, 1);
      l.overlaySprite.center.set(0.5, 0.5);
      l.overlaySprite.visible = l.hasOverlay;

      activeLanterns.push(l);
      spriteCount += l.hasOverlay ? 3 : 2;
    }
    activeSpriteCount = spriteCount;
    lastAspect = aspect;
    for (let k = 0; k < 4; k++) lastBasis[k] = basis[k];
  }

  // Initial artwork paint + layout. Group stays hidden until the first update().
  for (let i = 0; i < lanterns.length; i++) {
    paintGlowFor(lanterns[i]);
    paintBaseFor(lanterns[i]);
  }
  const bootAspect = Number.isFinite(camera.aspect) && camera.aspect > 0.01 ? camera.aspect : 1.6;
  lanternProjectionBasis(camera.fov, bootAspect, camera.zoom, camera.view, basis);
  syncLayout(bootAspect);
  layoutSynced = true;
  dirty = false;

  /**
   * Advance the layer once per frame before rendering.
   * The steady-state path does no allocation, no PRNG calls and no base repaint.
   * @param {number} dt seconds (clamped to 0.1)
   * @param {number} time renderer clock (accepted for interface parity; motion uses its own clock)
   * @param {{galaxy?:number,intro?:number,dim?:number,reduced?:boolean}} [opts]
   */
  function update(dt, time, opts) {
    if (disposed) return;
    const o = opts || EMPTY_OPTS;
    const aspect = Number.isFinite(camera.aspect) && camera.aspect > 0.01 ? camera.aspect : 1.6;
    lanternProjectionBasis(camera.fov, aspect, camera.zoom, camera.view, basis);
    if (
      dirty || aspect !== lastAspect ||
      basis[0] !== lastBasis[0] || basis[1] !== lastBasis[1] ||
      basis[2] !== lastBasis[2] || basis[3] !== lastBasis[3]
    ) {
      dirty = false;
      syncLayout(aspect);
    }

    const fade = lanternFade(o.galaxy, o.intro, o.dim);
    lastFade = fade;
    const visible = fade > LANTERN_LIMITS.VISIBLE_EPSILON && activeLanterns.length > 0;
    group.visible = visible;
    if (!visible) return;

    const reduced = !!o.reduced;
    if (reduced) {
      if (!reducedLatched) {
        reducedLatched = true;
        animTime = 0;
        for (let i = 0; i < activeLanterns.length; i++) {
          const l = activeLanterns[i];
          if (l.hasOverlay) {
            paintOverlayFor(l, 0, detailK);
            l.overlayLastTick = Math.floor((l.slot.stagger || 0) * overlayFps);
          }
        }
      }
    } else {
      if (reducedLatched) {
        reducedLatched = false;
        animTime = 0;
        for (let i = 0; i < activeLanterns.length; i++) activeLanterns[i].overlayLastTick = -1e9;
      }
      const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
      animTime += step;
      if (animTime > 100000) animTime = 0;
    }

    for (let i = 0; i < activeLanterns.length; i++) {
      const l = activeLanterns[i];
      const s = l.slot;
      l.baseMaterial.opacity = s.alpha * fade;
      const breath = reduced ? 0.5 : lanternPulse(animTime, s.breathPhase, s.breathPeriod);
      const pulseDelta = breath - 0.5;
      l.glowMaterial.opacity = clamp01(s.glow * fade * (0.78 + 0.24 * pulseDelta));
      const gs = 1 + pulseDelta * 0.08;
      l.glowSprite.scale.set(l.glowW * gs, l.glowH * gs, 1);
      if (l.hasOverlay) {
        l.overlayMaterial.opacity = clamp01(s.overlayAlpha * fade * (0.89 + 0.22 * pulseDelta));
        if (!reduced && overlayFps > 0) {
          const tick = Math.floor((animTime + (s.stagger || 0)) * overlayFps);
          if (tick !== l.overlayLastTick) {
            l.overlayLastTick = tick;
            paintOverlayFor(l, animTime + (s.stagger || 0) * 3.7, detailK);
          }
        }
      }
    }
  }

  /** Switch detail tier at runtime. Existing textures/materials are kept and repainted. */
  function setQuality(nextInput) {
    if (disposed) return;
    const next = normalizeLanternQuality(nextInput);
    if (next === quality) return;
    quality = next;
    detailK = QUALITY_DETAIL[quality];
    overlayFps = QUALITY_OVERLAY_FPS[quality];
    for (let i = 0; i < lanterns.length; i++) {
      paintGlowFor(lanterns[i]);
      paintBaseFor(lanterns[i]);
      lanterns[i].overlayLastTick = -1e9;
    }
    if (layoutSynced && lastAspect > 0) {
      lanternProjectionBasis(camera.fov, lastAspect, camera.zoom, camera.view, basis);
      syncLayout(lastAspect);
      dirty = false;
    } else {
      dirty = true;
    }
  }

  /** Release every texture, material and canvas, and detach the group. Idempotent. */
  function dispose() {
    if (disposed) return;
    disposed = true;
    group.visible = false;
    for (let i = 0; i < lanterns.length; i++) {
      const l = lanterns[i];
      const sprites = [l.baseSprite, l.glowSprite, l.overlaySprite];
      for (let s = 0; s < sprites.length; s++) {
        if (sprites[s].parent === group) group.remove(sprites[s]);
        sprites[s].visible = false;
      }
      l.baseTexture.dispose();
      l.glowTexture.dispose();
      l.overlayTexture.dispose();
      l.baseMaterial.dispose();
      l.glowMaterial.dispose();
      l.overlayMaterial.dispose();
      l.baseCanvas.width = 0;
      l.baseCanvas.height = 0;
      l.glowCanvas.width = 0;
      l.glowCanvas.height = 0;
      l.overlayCanvas.width = 0;
      l.overlayCanvas.height = 0;
      l.baseCtx = null;
      l.glowCtx = null;
      l.overlayCtx = null;
      l.slot = null;
      l.active = false;
    }
    lanterns.length = 0;
    activeLanterns.length = 0;
    activeSpriteCount = 0;
    for (const key of Object.keys(lanternById)) delete lanternById[key];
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
    get activeCount() { return activeLanterns.length; },
    get activeSprites() { return activeSpriteCount; },
    get alpha() { return lastFade; },
  };
}

export default createWinterLanterns;
