// Sky fireworks for 《星愿来信》v1.2 — four original jewel-night flowers.
//
// A far camera-space layer: the caller adds `group` to the app camera (the camera itself is
// already part of the scene graph). Every flower is authored in half-height-normalised
// screen units and anchored by a screen fraction, then re-projected through
// `camera.projectionMatrixInverse` each frame — so fov / aspect / viewOffset / resize all
// keep it in the same patch of sky. Nothing here touches the DOM except an optional
// `elementFromPoint` guard in launchAt() that refuses clicks over interface surfaces.
//
// Public API
// ──────────
//   const fw = createSkyFireworks({ THREE, camera, quality: "high", seed: 20261225 });
//   camera.add(fw.group);
//   fw.update(dt, time, { tree, galaxy, enabled, reduced, dim });  // once per frame, before render
//   fw.launchAt(clientX, clientY, { style });                      // → boolean (true = a flower started)
//   fw.launchPreview(xNorm, yNorm, { style, age, power });         // → boolean (staged still/export flower, no DOM)
//   fw.setQuality("balanced");  fw.reset();  fw.dispose();
//   fw.activeCount  fw.spawnedTotal  (+ read-only fw.quality, fw.poolSize for QA)
//
// Four flowers (ids 0..3; `style` also accepts the names / Chinese labels)
//   willow        金柳         champagne-gold strands, long drooping silk tails, slow fall
//   chrysanthemum 翡翠菊       emerald / mint petals, evenly fanned, short-lived, one tiny hook
//   dandelion     冰蓝蒲公英   ice-blue / snow-white needles, straight & crisp, quick flash
//   stardust      莓紫星尘     rose-violet spiral arcs + slowly drifting four-point twinkles
//
// Every flower: rocket with a small sparkling tail → white-hot burst flash (bloom + thin ring)
// → 80–160 primary sparks (drag, gravity, curl, heat-cooling colour, twinkle) → embers.
// A spark also trails 0–2 dim delayed dust beads (pre-allocated extra instances, they are the
// tail of that same spark, not extra "seeds"). Auto shows occasionally double up: one large
// + one small shell a breath apart.
//
// Rendering & budget
//   • ONE InstancedBufferGeometry + ONE ShaderMaterial (multiplicative/additive HDR, linear
//     output for the app's EffectComposer → UnrealBloomPass → OutputPass pipeline).
//   • Fixed instance layout: 6 fire blocks × (1 rocket + 1 flash + 160 sparks × 3 slots) =
//     2,892 quads; nothing is allocated or resized per frame, no textures, no Math.random.
//   • Particle motion is analytic (closed form drag + gravity + curl), evaluated in the
//     vertex shader from spawn-time attributes; update() only advances six scalar ages and
//     rewrites a handful of uniform slots — zero per-frame object / array allocation.
//   • dt is clamped to ≤ 0.5 s; dt = 0, negative, NaN and very large values are all safe.
//
// Auto cadence
//   enabled && !reduced && tree ≥ 0.6 && galaxy ≤ 0.25 → one show every 3.5–6.5 s (irregular,
//   alternating shorter / longer breaths), anchored in the empty side sky (left ≈ 0.11–0.28,
//   right ≈ 0.72–0.90 of the width, y ≈ 0.15–0.47 from the top, inset by the burst radius).
//   galaxy rising or the tree returning only pauses new launches — live flowers finish on
//   their own. The intro is handled by the caller passing enabled = false.
//
// Manual launch (launchAt)
//   CSS pixels in → clamped to the frame → refused if over interface (elementFromPoint) →
//   kept as-is when already in a legal sky pocket, nudged up to ~0.07·min(vw, vh) px into the
//   nearest pocket, otherwise false. Central / low clicks that cannot be nudged cheaply
//   return false. The pool caps concurrency: high 6, balanced 4, low 3; reduced mode never
//   auto-launches and allows only 2 (high/balanced) or 1 (low) manual flowers at once.

export const SKY_FIREWORK_STYLES = Object.freeze(["willow", "chrysanthemum", "dandelion", "stardust"]);
export const SKY_FIREWORK_STYLE_LABELS = Object.freeze({
  willow: "金柳",
  chrysanthemum: "翡翠菊",
  dandelion: "冰蓝蒲公英",
  stardust: "莓紫星尘",
});

// Screen-fraction pockets (x0, x1, y0, y1; origin top-left) where a manual flower may sit.
// Left: below the brand and above the big title. Right: below the countdown and above the dock.
export const FIREWORK_MANUAL_BANDS = Object.freeze([
  Object.freeze([0.06, 0.295, 0.135, 0.5]),
  Object.freeze([0.68, 0.94, 0.135, 0.77]),
]);

export const SKY_FIREWORKS_LIMITS = Object.freeze({
  MAX_FIRES: 6,
  MAX_SPARKS: 160,
  MIN_SPARKS: 80,
  BEADS_PER_SPARK: 2,
  DEPTH_MIN: 24.2,
  DEPTH_MAX: 29.4,
  INTERVAL_MIN: 3.5,
  INTERVAL_MAX: 6.5,
  TREE_MIN: 0.6,
  GALAXY_MAX: 0.25,
  MAX_STEP: 0.5,
  SNAP_RATIO: 0.07,
  INITIAL_DELAY_MIN: 1.5,
  INITIAL_DELAY_MAX: 2.8,
});

const TAU = Math.PI * 2;
const MAX_FIRES = 6;
const MAX_SPARKS = 160;
const MIN_SPARKS = 80;
const BEADS_PER_SPARK = 2;
const PER_SPARK = 1 + BEADS_PER_SPARK; // primary + two dust slots
const SLOT_HEADER = 2; // rocket + burst flash
const BLOCK = SLOT_HEADER + MAX_SPARKS * PER_SPARK; // 482 instances per fire slot
const TOTAL_INSTANCES = MAX_FIRES * BLOCK; // 2892 quads total, fixed forever

const STYLE_KEYS = SKY_FIREWORK_STYLES;

// three quality tiers: concurrency (pool), primary spark count band, debris/beads and cadence
const QUALITY_TIERS = {
  high: { key: "high", pool: 6, sparkLo: 112, sparkHi: 152, doubleChance: 0.3, reducedCap: 2, beadBudget: 2, sizeMul: 1.0 },
  balanced: { key: "balanced", pool: 4, sparkLo: 96, sparkHi: 128, doubleChance: 0.2, reducedCap: 2, beadBudget: 2, sizeMul: 0.94 },
  low: { key: "low", pool: 3, sparkLo: 80, sparkHi: 98, doubleChance: 0.1, reducedCap: 1, beadBudget: 1, sizeMul: 0.88 },
};

const BEAD_POOL = BEADS_PER_SPARK;

// ─────────────────────────────────────────────────────────────
// Pure helpers (safe to unit-test in plain Node)
// ─────────────────────────────────────────────────────────────

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(lo, hi, x) {
  if (hi === lo) return x < lo ? 0 : 1;
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/** "high" | "balanced" | "low"; "auto" picks high on desktop-ish widths, balanced on phones. */
export function resolveSkyFireworksQuality(quality) {
  if (quality === "balanced" || quality === "low" || quality === "high") return quality;
  if (quality === "auto" || quality === undefined || quality === null) {
    const w = typeof globalThis !== "undefined" && typeof globalThis.innerWidth === "number" ? globalThis.innerWidth : 1440;
    return w < 760 ? "balanced" : "high";
  }
  return "high";
}

/** null → -1 (caller picks next from the shuffle deck); accepts 0..3, names and 中文名. */
export function normalizeSkyFireworkStyle(style) {
  if (style === null || style === undefined) return -1;
  if (typeof style === "number" && Number.isFinite(style)) {
    const n = Math.trunc(style);
    return n >= 0 && n < STYLE_KEYS.length ? n : -1;
  }
  if (typeof style === "string") {
    const s = style.trim().toLowerCase();
    for (let i = 0; i < STYLE_KEYS.length; i++) if (STYLE_KEYS[i] === s) return i;
    if (s === "金柳") return 0;
    if (s === "翡翠菊") return 1;
    if (s === "冰蓝蒲公英" || s === "蒲公英") return 2;
    if (s === "莓紫星尘" || s === "星尘") return 3;
  }
  return -1;
}

/** Is this already inside one of the manual-launch sky pockets? Fractions, origin top-left. */
export function isFireworkSkyPoint(sx, sy) {
  if (!(sx >= 0 && sx <= 1 && sy >= 0 && sy <= 1)) return false;
  for (let i = 0; i < FIREWORK_MANUAL_BANDS.length; i++) {
    const b = FIREWORK_MANUAL_BANDS[i];
    if (sx >= b[0] && sx <= b[1] && sy >= b[2] && sy <= b[3]) return true;
  }
  return false;
}

function makeSeed(seed) {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    let n = Math.trunc(seed) % 4294967296;
    if (n < 0) n += 4294967296;
    return (n >>> 0) || 0x9e3779b9;
  }
  if (typeof seed === "string") {
    let h = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0) || 0x9e3779b9;
  }
  return 0x5eed2026;
}

// splitmix32 — tiny, deterministic, returns [0, 1). No Math.random anywhere in this module.
function makeRng(seed) {
  let s = seed >>> 0;
  return function rand() {
    s = (s + 0x9e3779b9) | 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return ((z ^ (z >>> 15)) >>> 0) / 4294967296;
  };
}

// ─────────────────────────────────────────────────────────────
// Colour: strictly the existing jewel-night family (linear working space)
// ─────────────────────────────────────────────────────────────
// Palette indexes: 0 willow, 1 chrysanthemum, 2 dandelion, 3 stardust,
//                  4 warm-core (champagne pollen / accents), 5 ice-white seeds, 6 rose-champagne accents.
const PALETTE_HEX = [
  [["#ffe7b6", 0.38], ["#ffd69b", 0.3], ["#ffb96c", 0.12], ["#fff3da", 0.12], ["#f3f8ff", 0.08]],
  [["#43dc9c", 0.36], ["#5ad98a", 0.16], ["#3dd8c0", 0.16], ["#a8f3d2", 0.2], ["#f3f8ff", 0.07], ["#ffe7b6", 0.05]],
  [["#b7d9f5", 0.3], ["#79e5ff", 0.26], ["#78baf3", 0.12], ["#f3f8ff", 0.28], ["#e8f6ff", 0.04]],
  [["#ff7599", 0.28], ["#cc4d6c", 0.22], ["#bb9bff", 0.27], ["#9d8eff", 0.13], ["#f3f8ff", 0.05], ["#ffe7b6", 0.05]],
  [["#ffe7b6", 0.5], ["#ffd69b", 0.28], ["#f3f8ff", 0.14], ["#ffb96c", 0.08]],
  [["#f3f8ff", 0.5], ["#b7d9f5", 0.26], ["#79e5ff", 0.16], ["#e8f6ff", 0.08]],
  [["#ff7599", 0.4], ["#ffe7b6", 0.32], ["#bb9bff", 0.28]],
];
// Cooling embers: multiply the base colour late in life (amber / jade / ice / berry).
const PALETTE_EMBER = [
  [1.0, 0.66, 0.38],
  [0.6, 0.88, 0.7],
  [0.64, 0.8, 1.0],
  [0.92, 0.58, 0.72],
  [1.0, 0.66, 0.38],
  [0.64, 0.8, 1.0],
  [0.92, 0.58, 0.72],
];
// Burst core flashes — a tinted pearl, not a flat white.
const FLASH_HEX = ["#fff0d2", "#e6fff2", "#eaf6ff", "#ffe8f1"];

// Per-style shell & sky parameters (all lengths are half-height-normalised units at scale 1).
// xReach / rise are conservative outer bounds measured from the analytic paths (x: widest
// sideways throw, rise: highest point above the heart). They size the auto-placement inset so
// a flower does not get clipped by the frame edge.
const STYLE_DEFS = [
  { key: "willow", depth: 26.7, xReach: 0.42, rise: 0.37, ascent: [0.72, 0.94], flashLife: [0.34, 0.44], flashReach: [0.15, 0.2], rocketPal: 4 },
  { key: "chrysanthemum", depth: 26.95, xReach: 0.41, rise: 0.385, ascent: [0.68, 0.9], flashLife: [0.28, 0.36], flashReach: [0.13, 0.17], rocketPal: 4 },
  { key: "dandelion", depth: 25.75, xReach: 0.5, rise: 0.48, ascent: [0.6, 0.82], flashLife: [0.24, 0.32], flashReach: [0.12, 0.16], rocketPal: 5 },
  { key: "stardust", depth: 27.35, xReach: 0.51, rise: 0.42, ascent: [0.72, 0.95], flashLife: [0.34, 0.44], flashReach: [0.14, 0.18], rocketPal: 6 },
];

// ─────────────────────────────────────────────────────────────
// GLSL — one instanced quad, one material
// ─────────────────────────────────────────────────────────────
// Vertex attribute layout (per instance):
//   aOrigin vec3   local offset from the fire centre (half-height units) — sparks, rocket start, flash
//   aVel    vec3   initial velocity (half-height units / s) — rocket: sideways bow
//   aShape  vec4   x drag, y gravity, z curl amount, w curl frequency
//   aPlan   vec4   x life, y start time since launch, z core radius, w streak tail seconds
//   aColor  vec3   linear base colour × brightness
//   aEmber  vec3   cooling multiplier late in life
//   aLook   vec4   x twinkle freq, y twinkle phase, z twinkle depth, w white-hot mix
//   aRole   vec4   x role (0 spark, 1 dust, 2 rocket, 3 flash), y curl mode, z glint amount, w seed
//   aMisc   vec4   x curl phase, y fade power, z spiky-twinkle mix, w spare
//   aSlot   float  fire slot index

const VERTEX_SHADER = /* glsl */ `
#define FW_FIRES 6
uniform float uAge[FW_FIRES];
uniform vec3 uCenter[FW_FIRES];
uniform float uScale[FW_FIRES];
uniform float uTime;
uniform float uDim;

attribute vec3 aOrigin;
attribute vec3 aVel;
attribute vec4 aShape;
attribute vec4 aPlan;
attribute vec3 aColor;
attribute vec3 aEmber;
attribute vec4 aLook;
attribute vec4 aRole;
attribute vec4 aMisc;
attribute float aSlot;

varying vec3 vColor;
varying vec4 vLocal;
varying vec2 vQuad;
varying float vGlint;

const float FW_PI = 3.141592653589793;

// Closed-form drag + gravity displacement (no integration, no drift from variable dt).
vec3 flight(float t) {
  float k = max(aShape.x, 0.05);
  float kt = k * t;
  float e = exp(-min(kt, 18.0));
  float s = kt < 0.02 ? t * (1.0 - 0.5 * kt + 0.16666667 * kt * kt) : (1.0 - e) / k;
  return vec3(aVel.x * s, aVel.y * s + aShape.y * (t - s) / k, aVel.z * s);
}

vec3 pathAt(float t) {
  float mode = aRole.y;
  vec3 base = flight(t);
  float A = aShape.z;
  if (A <= 0.0 || t <= 0.0) return base;
  if (mode < 0.5) {
    // willow: an airy lateral sway that grows as the ember slows
    float vl = length(aVel.xy);
    vec2 vd = vl > 0.0001 ? aVel.xy / vl : vec2(0.0, 1.0);
    vec2 perp = vec2(-vd.y, vd.x);
    float ramp = 1.0 - exp(-min(t * 1.35, 10.0));
    float ph = aMisc.x;
    float w = max(aShape.w, 0.25);
    float sw = sin(w * t + ph);
    float fl = cos(w * 0.73 * t + ph * 1.7);
    base.xy += (perp * 0.84 + vd * 0.16) * (A * ramp * sw);
    base.y += A * 0.22 * ramp * (0.5 + 0.5 * fl);
    base.z += A * 0.3 * ramp * fl;
    return base;
  }
  if (mode < 1.5) {
    // chrysanthemum: petal tips bow to one side — a soft pinwheel hook
    float vl = length(aVel.xy);
    vec2 vd = vl > 0.0001 ? aVel.xy / vl : vec2(0.0, 1.0);
    vec2 perp = vec2(-vd.y, vd.x);
    float ramp = 1.0 - exp(-min(t * 3.1, 12.0));
    float wob = 1.0 + 0.16 * sin(max(aShape.w, 0.25) * t + aMisc.x);
    base.xy += perp * (A * ramp * wob);
    base.z += A * 0.4 * ramp;
    return base;
  }
  // stardust: the whole flight curls around the burst heart — a short spiral arc
  float turn = A * (1.0 - exp(-min(t * 1.5, 10.0)));
  float cs = cos(turn);
  float sn = sin(turn);
  vec2 xy = vec2(base.x * cs - base.y * sn, base.x * sn + base.y * cs);
  return vec3(xy, base.z + 0.035 * sin(turn * 2.0 + aMisc.x));
}

// The little rising shell: decelerating ease, sideways bow, faint stagger, ends at the heart.
vec3 rocketAt(float t) {
  float u = clamp(t / max(aPlan.x, 0.001), 0.0, 1.0);
  float e = 1.0 - pow(max(1.0 - u, 0.0), 2.2);
  vec3 p = aOrigin * (1.0 - e);
  float bow = sin(FW_PI * u);
  p.xy += aVel.xy * bow;
  p.x += 0.014 * sin(u * 19.0 + aMisc.x) * (1.0 - u);
  p.y += 0.008 * sin(u * 13.0 + aMisc.x * 1.3) * (1.0 - u);
  return p;
}

void main() {
  int slot = clamp(int(aSlot + 0.5), 0, FW_FIRES - 1);
  float age = uAge[slot];
  float life = aPlan.x;
  float t = age - aPlan.y;
  float role = aRole.x;
  vGlint = 0.0;
  vLocal = vec4(0.0);
  vQuad = vec2(0.0);

  if (life <= 0.0 || t < 0.0 || t >= life || uDim <= 0.0001) {
    vColor = vec3(0.0);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec3 ctr = uCenter[slot];
  float S = max(uScale[slot], 0.0001);
  float u01 = clamp(t / life, 0.0, 1.0);
  float wWorld = max(aPlan.z * S, 0.00001);

  // ── light envelope & cooling colour, shared by every role ──
  float ang = uTime * aLook.x + aLook.y;
  float twk = 1.0 - aLook.z * (0.5 - 0.5 * sin(ang));
  float spike = pow(0.5 + 0.5 * sin(ang), 3.0);
  twk = mix(twk, 1.0 - aLook.z * (1.0 - spike), clamp(aMisc.z, 0.0, 1.0));

  float env;
  if (role < 0.5) {
    env = smoothstep(0.0, 0.03, u01) * pow(max(1.0 - u01, 0.0), max(aMisc.y, 0.1))
      * (0.82 + 0.58 * exp(-u01 * 10.0)) * twk;
  } else if (role < 1.5) {
    env = smoothstep(0.0, 0.06, u01) * pow(max(1.0 - u01, 0.0), max(aMisc.y, 0.1)) * twk;
  } else if (role < 2.5) {
    env = smoothstep(0.0, 0.1, u01) * (1.0 - smoothstep(0.84, 1.0, u01))
      * (0.84 + 0.16 * sin(ang * 0.7 + u01 * 27.0));
  } else {
    env = smoothstep(0.0, 0.03, u01) * pow(max(1.0 - u01, 0.0), 3.0) * (0.35 + 0.4 * (1.0 - u01));
  }

  float hk = role > 2.5 ? 1.0 : (role > 1.5 ? 0.45 + 0.55 * u01 : exp(-u01 * 6.0));
  float hot = clamp(aLook.w * hk, 0.0, 1.0);
  vec3 col = mix(aColor, vec3(1.0, 0.975, 0.94), hot);
  if (role < 1.5) col *= mix(vec3(1.0), aEmber, smoothstep(0.45, 1.0, u01));
  vColor = col * (env * uDim);
  vGlint = aRole.z;

  vec2 q = position.xy * 2.0 - 1.0;
  vQuad = q;

  if (role > 2.5) {
    // ── burst core flash: a white-hot pearl with an expanding halo ──
    float ex = 1.0 - pow(max(1.0 - u01, 0.0), 2.6);
    float R = S * aPlan.z * (0.32 + 0.95 * ex);
    vec2 c = ctr.xy + S * aOrigin.xy;
    gl_Position = projectionMatrix * vec4(c + q * (R * 1.5), ctr.z + S * aOrigin.z, 1.0);
    vLocal = vec4(q * 1.5, 0.0, 3.0);
    return;
  }

  if (role > 0.5 && role < 1.5) {
    // ── delayed dust: soft round bead sitting on the path the spark drew earlier ──
    float R = wWorld * 4.2;
    vec2 c = ctr.xy + S * aOrigin.xy;
    gl_Position = projectionMatrix * vec4(c + q * R, ctr.z + S * aOrigin.z, 1.0);
    vLocal = vec4(q * 4.2, 0.0, 1.0);
    return;
  }

  // ── streak (spark or rocket): a pearl leading a tapered thread along its own path ──
  vec3 H = (role > 1.5) ? rocketAt(t) : (aOrigin + pathAt(t));
  float trailT = min(aPlan.w, t);
  vec3 Tp = (role > 1.5) ? rocketAt(t - trailT) : (aOrigin + pathAt(t - trailT));
  vec3 Hw = ctr + S * H;
  vec3 Tw = ctr + S * Tp;
  vec2 dd = Hw.xy - Tw.xy;
  float D = length(dd);
  vec2 dir = D > 0.0000001 ? dd / D : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float padA = wWorld * 4.2;
  float padB = wWorld * 3.0;
  float halfW = wWorld * 4.0;
  float halfLen = 0.5 * (D + padA + padB);
  vec2 mid = 0.5 * (Tw.xy + Hw.xy);
  vec2 xy = mid + dir * (q.x * halfLen + 0.5 * (padA - padB)) + perp * (q.y * halfW);
  float behind = 0.5 * D - q.x * halfLen - 0.5 * (padA - padB);
  float zz = mix(Tw.z, Hw.z, clamp(q.x * 0.5 + 0.5, 0.0, 1.0));
  gl_Position = projectionMatrix * vec4(xy, zz, 1.0);
  vLocal = vec4(behind / wWorld, q.y * 4.0, D / wWorld, role);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
varying vec3 vColor;
varying vec4 vLocal;
varying vec2 vQuad;
varying float vGlint;

// Four-point sparkle: two long axis rays + two shorter diagonals. All pow() bases are
// non-negative by construction (abs / products), so no NaN can be produced.
float starGlint(float x, float y) {
  float ax = abs(x) + 0.0001;
  float ay = abs(y) + 0.0001;
  float rx = exp(-ay * 3.9) * exp(-ax * 0.58);
  float ry = exp(-ax * 3.9) * exp(-ay * 0.58);
  float u1 = abs(x + y) * 0.70710678;
  float u2 = abs(x - y) * 0.70710678;
  float dg = (exp(-u1 * 4.8) * exp(-u2 * 1.2) + exp(-u2 * 4.8) * exp(-u1 * 1.2)) * 0.42;
  return rx + ry + dg;
}

void main() {
  float lum = vColor.r + vColor.g + vColor.b;
  if (lum <= 0.00002) discard;

  float role = vLocal.w;
  float x = vLocal.x;
  float y = vLocal.y;

  // Gentle edge window: shapes already fade to ~zero inside the padded quad; this only
  // guarantees an exact zero on the outer border (no clipped / polygonal silhouettes).
  float wx = 1.0 - smoothstep(0.8, 1.0, abs(vQuad.x));
  float wy = 1.0 - smoothstep(0.78, 1.0, abs(vQuad.y));
  float win = wx * wy;

  float I;
  if (role < 0.5 || (role > 1.5 && role < 2.5)) {
    // ── a small pearl leading a long tapering silk thread ──
    float tl = max(vLocal.z, 0.3);
    float r2 = x * x + y * y;
    float core = exp(-r2 * 2.1);
    float halo = exp(-r2 * 0.3) * 0.16;
    float tn = clamp(x / tl, 0.0, 1.0);
    float behind = smoothstep(-0.35, 0.3, x);
    float tailFade = pow(max(1.0 - tn, 0.0), 1.55) * behind;
    float sig = mix(0.62, 0.2, pow(tn, 0.55));
    float thread = exp(-(y * y) / max(sig * sig, 0.0004)) * tailFade * 0.52;
    float spine = exp(-y * y * 7.0) * tailFade * pow(max(1.0 - tn, 0.0), 0.45) * 0.82;
    I = core * 1.3 + halo + thread + spine;
    if (vGlint > 0.0005) I += vGlint * starGlint(x, y) * 0.9;
  } else if (role < 1.5) {
    // ── dust bead ──
    float r2 = x * x + y * y;
    I = exp(-r2 * 1.2) + 0.2 * exp(-r2 * 0.26);
    if (vGlint > 0.0005) I += vGlint * starGlint(x, y) * 0.85;
  } else {
    // ── burst flash: hot pearl + bloom + thin halo ring + four fine rays ──
    vec2 p = vLocal.xy / 1.5;
    float r = length(p);
    float rc = min(r, 1.25);
    float core = exp(-rc * rc * 26.0);
    float bloom = exp(-rc * rc * 5.2);
    float halo = exp(-rc * rc * 1.8) * 0.2;
    float rq = (rc - 0.52) / 0.08;
    float ring = exp(-rq * rq) * 0.13;
    float edge = 1.0 - smoothstep(0.7, 1.0, r);
    vec2 ap = abs(p) + 0.0001;
    float rx = exp(-ap.y * 44.0) * exp(-ap.x * 2.4);
    float ry = exp(-ap.x * 44.0) * exp(-ap.y * 2.4);
    float d1 = abs(p.x + p.y) * 0.70710678;
    float d2 = abs(p.x - p.y) * 0.70710678;
    float dg = (exp(-d1 * 50.0) * exp(-d2 * 3.4) + exp(-d2 * 50.0) * exp(-d1 * 3.4)) * 0.34;
    I = (core * 0.9 + bloom * 0.36 + halo + ring) * edge + (rx + ry + dg) * 0.34 * edge;
  }

  I *= win;
  if (I <= 0.00001) discard;
  gl_FragColor = vec4(vColor * I, 1.0);
}
`;

// ─────────────────────────────────────────────────────────────
// createSkyFireworks
// ─────────────────────────────────────────────────────────────

/**
 * @param {{ THREE: object, camera: object, quality?: string, seed?: number|string }} options
 * @returns {{
 *   group: object, update: Function, launchAt: Function, setQuality: Function,
 *   reset: Function, dispose: Function, activeCount: number, spawnedTotal: number,
 *   quality: string, poolSize: number
 * }}
 */
export function createSkyFireworks({ THREE, camera, quality = "high", seed = 20261225 } = {}) {
  if (
    !THREE ||
    !THREE.InstancedBufferGeometry ||
    !THREE.InstancedBufferAttribute ||
    !THREE.Float32BufferAttribute ||
    !THREE.ShaderMaterial ||
    !THREE.Mesh ||
    !THREE.Group ||
    !THREE.Color
  ) {
    throw new TypeError("createSkyFireworks: pass the Three.js namespace as `THREE`");
  }
  if (!camera || camera.isCamera !== true) {
    throw new TypeError("createSkyFireworks: `camera` must be a Three.js camera");
  }

  const seedValue = makeSeed(seed);
  let rng = makeRng(seedValue);
  let tierKey = resolveSkyFireworksQuality(quality);
  let tier = QUALITY_TIERS[tierKey];

  // ── palettes (built once; linear working colours) ──
  const tmpColor = new THREE.Color();
  const palettes = [];
  for (let p = 0; p < PALETTE_HEX.length; p++) {
    const src = PALETTE_HEX[p];
    const n = src.length;
    const r = new Float32Array(n);
    const g = new Float32Array(n);
    const b = new Float32Array(n);
    const cum = new Float32Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      tmpColor.set(src[i][0]);
      r[i] = tmpColor.r;
      g[i] = tmpColor.g;
      b[i] = tmpColor.b;
      acc += src[i][1];
      cum[i] = acc;
    }
    for (let i = 0; i < n; i++) cum[i] /= acc;
    palettes.push({ n, r, g, b, cum, ember: PALETTE_EMBER[p] });
  }
  const flashColors = FLASH_HEX.map((hex) => {
    tmpColor.set(hex);
    return { r: tmpColor.r, g: tmpColor.g, b: tmpColor.b };
  });

  // ── geometry: one quad, instanced a fixed 2,892 times ──
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.name = "SkyFireworksGeometry";
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3,
  ));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = TOTAL_INSTANCES;

  const arrOrigin = new Float32Array(TOTAL_INSTANCES * 3);
  const arrVel = new Float32Array(TOTAL_INSTANCES * 3);
  const arrShape = new Float32Array(TOTAL_INSTANCES * 4);
  const arrPlan = new Float32Array(TOTAL_INSTANCES * 4);
  const arrColor = new Float32Array(TOTAL_INSTANCES * 3);
  const arrEmber = new Float32Array(TOTAL_INSTANCES * 3);
  const arrLook = new Float32Array(TOTAL_INSTANCES * 4);
  const arrRole = new Float32Array(TOTAL_INSTANCES * 4);
  const arrMisc = new Float32Array(TOTAL_INSTANCES * 4);
  const arrSlot = new Float32Array(TOTAL_INSTANCES);

  for (let s = 0; s < MAX_FIRES; s++) arrSlot.fill(s, s * BLOCK, (s + 1) * BLOCK);

  function instanced(array, itemSize) {
    const attr = new THREE.InstancedBufferAttribute(array, itemSize);
    attr.setUsage(THREE.DynamicDrawUsage);
    return attr;
  }
  const attrOrigin = instanced(arrOrigin, 3);
  const attrVel = instanced(arrVel, 3);
  const attrShape = instanced(arrShape, 4);
  const attrPlan = instanced(arrPlan, 4);
  const attrColor = instanced(arrColor, 3);
  const attrEmber = instanced(arrEmber, 3);
  const attrLook = instanced(arrLook, 4);
  const attrRole = instanced(arrRole, 4);
  const attrMisc = instanced(arrMisc, 4);
  const attrSlot = instanced(arrSlot, 1);
  geometry.setAttribute("aOrigin", attrOrigin);
  geometry.setAttribute("aVel", attrVel);
  geometry.setAttribute("aShape", attrShape);
  geometry.setAttribute("aPlan", attrPlan);
  geometry.setAttribute("aColor", attrColor);
  geometry.setAttribute("aEmber", attrEmber);
  geometry.setAttribute("aLook", attrLook);
  geometry.setAttribute("aRole", attrRole);
  geometry.setAttribute("aMisc", attrMisc);
  geometry.setAttribute("aSlot", attrSlot);

  const dynamicAttrs = [attrOrigin, attrVel, attrShape, attrPlan, attrColor, attrEmber, attrLook, attrRole, attrMisc];
  const dynamicArrays = [arrOrigin, arrVel, arrShape, arrPlan, arrColor, arrEmber, arrLook, arrRole, arrMisc];

  const uAge = new Float32Array(MAX_FIRES);
  const uCenter = new Float32Array(MAX_FIRES * 3);
  const uScale = new Float32Array(MAX_FIRES);
  uAge.fill(-1000);
  uScale.fill(1);

  const uniforms = {
    uAge: { value: uAge },
    uCenter: { value: uCenter },
    uScale: { value: uScale },
    uTime: { value: 0 },
    uDim: { value: 1 },
  };

  const material = new THREE.ShaderMaterial({
    name: "SkyFireworksMaterial",
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "SkyFireworksMesh";
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = -1; // far sky: before the nearer sparkle layers (additive, depth-tested)
  mesh.visible = false;

  const group = new THREE.Group();
  group.name = "SkyFireworks";
  group.add(mesh);

  // ── fire slots (plain pre-allocated objects, never replaced) ──
  const fires = new Array(MAX_FIRES);
  for (let s = 0; s < MAX_FIRES; s++) {
    fires[s] = {
      active: false, style: 0, sx: 0.2, sy: 0.3, depth: 26.5, scale: 1, gain: 1,
      age: 0, burstAt: 0, totalLife: 0, count: 0, manual: false,
    };
  }

  // ── module-level state ──
  let disposed = false;
  let activeCount = 0;
  let spawnedTotal = 0;
  let cursor = 0;
  let timer = 2;
  let lastWasShort = false;
  let lastSide = -1;
  let lastTime = 0;
  let lastReduced = false;
  const deck = [0, 1, 2, 3];
  let deckPos = 0;
  let lastAutoStyle = -1;

  // projection snapshot (camera-space extents at depth 1)
  let projMidX = 0;
  let projMidY = 0;
  let projHalfW = 1;
  let projHalfH = 1;
  let projOK = false;

  // reusable scratch (no per-frame / per-spawn allocation)
  const sp = {
    ox: 0, oy: 0, oz: 0, vx: 0, vy: 0, vz: 0, drag: 2, grav: 0, curlA: 0, curlW: 1,
    life: 1, start: 0, size: 0.01, tail: 0.1,
    cr: 1, cg: 1, cb: 1, er: 1, eg: 1, eb: 1,
    twF: 5, twP: 0, twD: 0.2, hot: 0.6, role: 0, mode: 0, glint: 0, seed: 0,
    phase: 0, alphaPow: 1.6, spiky: 0, bri: 1,
  };
  const anchorA = { x: 0.2, y: 0.3, side: 0 };
  const anchorB = { x: 0.24, y: 0.26, side: 0 };
  const manualAnchor = { x: 0.2, y: 0.3 };

  // ─────────────────────────────────────────────────────────
  // small state helpers
  // ─────────────────────────────────────────────────────────
  function markAttrsDirty() {
    for (let i = 0; i < dynamicAttrs.length; i++) dynamicAttrs[i].needsUpdate = true;
  }

  function zeroSlot(slot) {
    const b = slot * BLOCK;
    const e = b + BLOCK;
    for (let i = 0; i < dynamicArrays.length; i++) {
      const arr = dynamicArrays[i];
      const mul = arr === arrShape || arr === arrPlan || arr === arrLook || arr === arrRole || arr === arrMisc ? 4 : 3;
      arr.fill(0, b * mul, e * mul);
    }
  }

  function killFire(slot) {
    const f = fires[slot];
    if (!f.active) return;
    f.active = false;
    f.age = 0;
    activeCount -= 1;
    uAge[slot] = -1000;
  }

  function firstFreeSlot() {
    const pool = tier.pool;
    for (let k = 0; k < pool; k++) {
      const s = (cursor + k) % pool;
      if (!fires[s].active) {
        cursor = (s + 1) % pool;
        return s;
      }
    }
    return -1;
  }

  function aspectOf() {
    const a = Number(camera.aspect);
    return Number.isFinite(a) && a > 0 ? clamp(a, 0.4, 3.2) : 1.6;
  }

  function narrowOf(aspect) {
    return aspect < 1.05 ? Math.max(0.46, Math.min(1, aspect / 1.15)) : 1;
  }

  function shuffleDeck() {
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = deck[i];
      deck[i] = deck[j];
      deck[j] = t;
    }
    if (lastAutoStyle >= 0 && deck[0] === lastAutoStyle) {
      const t = deck[0];
      deck[0] = deck[1];
      deck[1] = t;
    }
    deckPos = 0;
  }

  function nextAutoStyle() {
    if (deckPos >= deck.length) shuffleDeck();
    const s = deck[deckPos++];
    lastAutoStyle = s;
    return s;
  }

  // 3.5–6.5 s, with an occasional guaranteed slower breath so the rhythm never feels meted out.
  function nextInterval() {
    if (lastWasShort) {
      lastWasShort = false;
      return 4.9 + rng() * 1.6;
    }
    const gap = 3.5 + rng() * 3.0;
    lastWasShort = gap < 4.75;
    return gap;
  }

  // ─────────────────────────────────────────────────────────
  // projection: screen fraction → camera-space fire centre
  // ─────────────────────────────────────────────────────────
  function refreshProjection() {
    const inv = camera.projectionMatrixInverse;
    const e = inv && inv.elements;
    if (!e || e.length < 16) {
      projOK = false;
      return false;
    }
    let xMin = Infinity;
    let xMax = -Infinity;
    let yMin = Infinity;
    let yMax = -Infinity;
    for (let c = 0; c < 4; c++) {
      const nx = c & 1 ? 1 : -1;
      const ny = c & 2 ? 1 : -1;
      const zc = 0.5;
      const px = e[0] * nx + e[4] * ny + e[8] * zc + e[12];
      const py = e[1] * nx + e[5] * ny + e[9] * zc + e[13];
      const pz = e[2] * nx + e[6] * ny + e[10] * zc + e[14];
      const pw = e[3] * nx + e[7] * ny + e[11] * zc + e[15];
      if (!(Math.abs(pw) > 1e-12)) {
        projOK = false;
        return false;
      }
      const iw = 1 / pw;
      const cz = pz * iw;
      if (!(cz < -1e-9)) {
        projOK = false;
        return false;
      }
      const ux = (px * iw) / -cz;
      const uy = (py * iw) / -cz;
      if (!Number.isFinite(ux) || !Number.isFinite(uy)) {
        projOK = false;
        return false;
      }
      if (ux < xMin) xMin = ux;
      if (ux > xMax) xMax = ux;
      if (uy < yMin) yMin = uy;
      if (uy > yMax) yMax = uy;
    }
    const hw = (xMax - xMin) * 0.5;
    const hh = (yMax - yMin) * 0.5;
    if (!(hw > 1e-6 && hh > 1e-6) || !Number.isFinite(hw) || !Number.isFinite(hh)) {
      projOK = false;
      return false;
    }
    projHalfW = hw;
    projHalfH = hh;
    projMidX = (xMin + xMax) * 0.5;
    projMidY = (yMin + yMax) * 0.5;
    projOK = true;
    return true;
  }

  function placeFire(slot) {
    const f = fires[slot];
    const D = f.depth;
    const nx = f.sx * 2 - 1;
    const ny = 1 - f.sy * 2;
    const i3 = slot * 3;
    uCenter[i3] = (projMidX + nx * projHalfW) * D;
    uCenter[i3 + 1] = (projMidY + ny * projHalfH) * D;
    uCenter[i3 + 2] = -D;
    uScale[slot] = projHalfH * D;
    uAge[slot] = f.age;
  }

  function placeAllFires() {
    for (let s = 0; s < MAX_FIRES; s++) {
      if (fires[s].active && projOK) {
        placeFire(s);
      } else {
        uAge[s] = -1000;
        uScale[s] = 1;
        const i3 = s * 3;
        uCenter[i3] = 0;
        uCenter[i3 + 1] = 0;
        uCenter[i3 + 2] = 0;
      }
    }
  }

  // ─────────────────────────────────────────────────────────
  // attribute writers (scratch → typed arrays)
  // ─────────────────────────────────────────────────────────
  function resetSpark() {
    sp.ox = 0; sp.oy = 0; sp.oz = 0;
    sp.vx = 0; sp.vy = 0; sp.vz = 0;
    sp.drag = 2; sp.grav = 0; sp.curlA = 0; sp.curlW = 1;
    sp.life = 1; sp.start = 0; sp.size = 0.01; sp.tail = 0.1;
    sp.cr = 1; sp.cg = 1; sp.cb = 1; sp.er = 1; sp.eg = 1; sp.eb = 1;
    sp.twF = 5; sp.twP = 0; sp.twD = 0.2; sp.hot = 0.6;
    sp.role = 0; sp.mode = 0; sp.glint = 0; sp.seed = 0;
    sp.phase = 0; sp.alphaPow = 1.6; sp.spiky = 0; sp.bri = 1;
  }

  function pickColor(palIndex) {
    const pal = palettes[palIndex];
    const roll = rng();
    let k = 0;
    while (k < pal.n - 1 && roll > pal.cum[k]) k++;
    sp.cr = pal.r[k];
    sp.cg = pal.g[k];
    sp.cb = pal.b[k];
    sp.er = pal.ember[0];
    sp.eg = pal.ember[1];
    sp.eb = pal.ember[2];
  }

  function commit(idx) {
    const i3 = idx * 3;
    const i4 = idx * 4;
    arrOrigin[i3] = sp.ox; arrOrigin[i3 + 1] = sp.oy; arrOrigin[i3 + 2] = sp.oz;
    arrVel[i3] = sp.vx; arrVel[i3 + 1] = sp.vy; arrVel[i3 + 2] = sp.vz;
    arrShape[i4] = sp.drag; arrShape[i4 + 1] = sp.grav; arrShape[i4 + 2] = sp.curlA; arrShape[i4 + 3] = sp.curlW;
    arrPlan[i4] = sp.life; arrPlan[i4 + 1] = sp.start; arrPlan[i4 + 2] = sp.size; arrPlan[i4 + 3] = sp.tail;
    arrColor[i3] = sp.cr * sp.bri; arrColor[i3 + 1] = sp.cg * sp.bri; arrColor[i3 + 2] = sp.cb * sp.bri;
    arrEmber[i3] = sp.er; arrEmber[i3 + 1] = sp.eg; arrEmber[i3 + 2] = sp.eb;
    arrLook[i4] = sp.twF; arrLook[i4 + 1] = sp.twP; arrLook[i4 + 2] = sp.twD; arrLook[i4 + 3] = sp.hot;
    arrRole[i4] = sp.role; arrRole[i4 + 1] = sp.mode; arrRole[i4 + 2] = sp.glint; arrRole[i4 + 3] = sp.seed;
    arrMisc[i4] = sp.phase; arrMisc[i4 + 1] = sp.alphaPow; arrMisc[i4 + 2] = sp.spiky; arrMisc[i4 + 3] = 0;
  }

  // Writes 0–2 delayed dust beads from the primary spark still sitting in `sp`.
  // Returns the latest bead delay (for the fire's total lifetime).
  function commitBeads(idx, count, delayA, delayB) {
    const start0 = sp.start;
    const size0 = sp.size;
    const bri0 = sp.bri;
    const hot0 = sp.hot;
    const twD0 = sp.twD;
    const twF0 = sp.twF;
    const ap0 = sp.alphaPow;
    if (count > 0) {
      sp.role = 1;
      sp.tail = 0;
      sp.start = start0 + delayA;
      sp.size = size0 * 0.72;
      sp.bri = bri0 * 0.5;
      sp.hot = hot0 * 0.32;
      sp.twD = Math.min(0.9, twD0 + 0.28);
      sp.twF = twF0 * 0.82;
      sp.alphaPow = Math.max(1.8, ap0 + 0.7);
      sp.glint = rng() < 0.22 ? 0.35 + rng() * 0.3 : 0;
      commit(idx + 1);
    }
    if (count > 1) {
      sp.start = start0 + delayB;
      sp.size = size0 * 0.5;
      sp.bri = bri0 * 0.3;
      sp.hot = hot0 * 0.18;
      sp.twD = Math.min(0.94, twD0 + 0.45);
      sp.twF = twF0 * 0.68;
      sp.alphaPow = Math.max(2.1, ap0 + 1.0);
      sp.glint = rng() < 0.3 ? 0.4 + rng() * 0.35 : 0;
      commit(idx + 2);
    }
    return count > 1 ? delayB : count > 0 ? delayA : 0;
  }

  // Willow dust is drawn as a chained streak: the delayed bead keeps its own short thread,
  // so one falling strand reads as 3 overlapping silk segments following the same curve.
  function commitWillowBeads(idx, count, delayA, delayB, tailA, tailB) {
    const start0 = sp.start;
    const size0 = sp.size;
    const bri0 = sp.bri;
    const hot0 = sp.hot;
    const twD0 = sp.twD;
    const twF0 = sp.twF;
    const ap0 = sp.alphaPow;
    if (count > 0) {
      sp.role = 0;
      sp.start = start0 + delayA;
      sp.size = size0 * 0.82;
      sp.bri = bri0 * 0.6;
      sp.hot = hot0 * 0.35;
      sp.twD = Math.min(0.9, twD0 + 0.24);
      sp.twF = twF0 * 0.86;
      sp.alphaPow = Math.min(2.4, ap0 + 0.45);
      sp.tail = tailA;
      sp.glint = rng() < 0.18 ? 0.3 + rng() * 0.25 : 0;
      commit(idx + 1);
    }
    if (count > 1) {
      sp.start = start0 + delayB;
      sp.size = size0 * 0.64;
      sp.bri = bri0 * 0.4;
      sp.hot = hot0 * 0.2;
      sp.twD = Math.min(0.94, twD0 + 0.4);
      sp.twF = twF0 * 0.72;
      sp.alphaPow = Math.min(2.8, ap0 + 0.8);
      sp.tail = tailB;
      sp.glint = rng() < 0.24 ? 0.35 + rng() * 0.25 : 0;
      commit(idx + 2);
    }
    return count > 1 ? delayB : count > 0 ? delayA : 0;
  }

  // ─────────────────────────────────────────────────────────
  // ① 金柳 — champagne willow: soft dome, long silk tails, slow droop
  // ─────────────────────────────────────────────────────────
  function buildWillow(slot, base, N, scale, ascent, gain, t) {
    let maxEnd = 0;
    const strandN = Math.round(N * 0.76);
    const beads = Math.min(BEAD_POOL, t.beadBudget);
    const sizeMul = t.sizeMul;
    for (let i = 0; i < N; i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const outer = i < strandN;
      const ang = i * 2.399963229728653 + (rng() - 0.5) * 0.36;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      let speed, lifeS, tailS, sizeS, cA, cW, ap;
      if (outer) {
        speed = (0.4 + 0.26 * rng()) * scale;
        sp.drag = 1.6 + rng() * 0.8;
        sp.grav = -(0.085 + rng() * 0.07) * scale;
        lifeS = 2.6 + rng() * 1.0;
        tailS = 0.42 + rng() * 0.32;
        sizeS = (0.0072 + rng() * 0.0058) * sizeMul;
        cA = (0.015 + rng() * 0.035) * scale;
        cW = 0.9 + rng() * 2.1;
        ap = 1.05 + rng() * 0.45;
      } else {
        speed = (0.15 + 0.22 * rng()) * scale;
        sp.drag = 1.95 + rng() * 0.75;
        sp.grav = -(0.06 + rng() * 0.055) * scale;
        lifeS = 2.2 + rng() * 0.9;
        tailS = 0.32 + rng() * 0.26;
        sizeS = (0.006 + rng() * 0.0045) * sizeMul;
        cA = (0.012 + rng() * 0.03) * scale;
        cW = 0.8 + rng() * 1.8;
        ap = 1.1 + rng() * 0.5;
      }
      sp.ox = 0; sp.oy = 0;
      sp.oz = (rng() - 0.5) * 0.035 * scale;
      sp.vx = cs * speed;
      sp.vy = sn * speed + 0.055 * scale;
      sp.vz = (rng() - 0.5) * 0.07 * scale;
      sp.curlA = cA; sp.curlW = cW; sp.mode = 0; sp.phase = rng() * TAU;
      sp.life = lifeS; sp.start = ascent + rng() * 0.045;
      sp.size = sizeS; sp.tail = tailS;
      pickColor(0);
      sp.twF = 4.5 + rng() * 5.0; sp.twP = rng() * TAU; sp.twD = 0.18 + rng() * 0.24;
      sp.hot = 0.55 + rng() * 0.34; sp.alphaPow = ap; sp.spiky = 0; sp.bri = gain;
      commit(idx);
      const pStart = sp.start;
      const pLife = sp.life;
      const d1 = tailS * (0.62 + 0.28 * rng());
      const tail1 = tailS * (0.75 + 0.2 * rng());
      const d2 = d1 + tail1 * (0.62 + 0.28 * rng());
      const tail2 = tailS * (0.65 + 0.2 * rng());
      const extra = commitWillowBeads(idx, beads, d1, d2, tail1, tail2);
      const end = pStart + pLife + extra;
      if (end > maxEnd) maxEnd = end;
    }
    return maxEnd;
  }

  // ─────────────────────────────────────────────────────────
  // ② 翡翠菊 — emerald chrysanthemum: evenly fanned petals, jade hook at the tips
  // ─────────────────────────────────────────────────────────
  function buildChrysanthemum(slot, base, N, scale, ascent, gain, t) {
    let maxEnd = 0;
    const outerN = Math.round(N * 0.44);
    const innerN = Math.round(N * 0.32);
    const coreN = N - outerN - innerN;
    const beads = Math.min(1, t.beadBudget);
    const sizeMul = t.sizeMul;
    const rot = rng() * TAU;
    let i = 0;

    for (let k = 0; k < outerN; k++, i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const a = rot + (k / outerN) * TAU + (rng() - 0.5) * 0.028;
      const speed = (0.62 + 0.2 * rng()) * scale;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed;
      sp.vz = (rng() - 0.5) * 0.08 * scale;
      sp.oz = (rng() - 0.5) * 0.03 * scale;
      sp.drag = 1.95 + rng() * 0.55;
      sp.grav = -(0.045 + rng() * 0.03) * scale;
      sp.curlA = (0.035 + rng() * 0.035) * scale;
      sp.curlW = 3.6 + rng() * 3.6;
      sp.mode = 1; sp.phase = rng() * TAU;
      sp.life = 1.38 + rng() * 0.34; sp.start = ascent + rng() * 0.02;
      sp.tail = 0.22 + rng() * 0.12;
      sp.size = (0.0105 + rng() * 0.0055) * sizeMul;
      pickColor(1);
      sp.twF = 4.5 + rng() * 4.5; sp.twP = rng() * TAU; sp.twD = 0.16 + rng() * 0.22;
      sp.hot = 0.58 + rng() * 0.3; sp.alphaPow = 1.5 + rng() * 0.4; sp.bri = gain;
      commit(idx);
      const pStart = sp.start;
      const pLife = sp.life;
      const extra = commitBeads(idx, beads, 0.085 + rng() * 0.06, 0);
      const end = pStart + pLife + extra;
      if (end > maxEnd) maxEnd = end;
    }

    for (let k = 0; k < innerN; k++, i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const a = rot + ((k + 0.5) / innerN) * TAU + (rng() - 0.5) * 0.045;
      const speed = (0.4 + 0.16 * rng()) * scale;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed;
      sp.vz = (rng() - 0.5) * 0.08 * scale;
      sp.oz = (rng() - 0.5) * 0.03 * scale;
      sp.drag = 2.1 + rng() * 0.6;
      sp.grav = -(0.038 + rng() * 0.028) * scale;
      sp.curlA = (0.024 + rng() * 0.022) * scale;
      sp.curlW = 3.4 + rng() * 3.2;
      sp.mode = 1; sp.phase = rng() * TAU;
      sp.life = 1.2 + rng() * 0.28; sp.start = ascent + rng() * 0.025;
      sp.tail = 0.18 + rng() * 0.1;
      sp.size = (0.0092 + rng() * 0.0045) * sizeMul;
      pickColor(1);
      sp.twF = 4.5 + rng() * 4.5; sp.twP = rng() * TAU; sp.twD = 0.22 + rng() * 0.24;
      sp.hot = 0.55 + rng() * 0.28; sp.alphaPow = 1.55 + rng() * 0.4; sp.bri = gain;
      commit(idx);
      const pStart = sp.start;
      const pLife = sp.life;
      const extra = commitBeads(idx, beads, 0.085 + rng() * 0.06, 0);
      const end = pStart + pLife + extra;
      if (end > maxEnd) maxEnd = end;
    }

    for (let k = 0; k < coreN; k++, i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const a = rng() * TAU;
      const speed = (0.12 + 0.28 * rng()) * scale;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed;
      sp.vz = (rng() - 0.5) * 0.08 * scale;
      sp.drag = 2.4 + rng() * 0.9;
      sp.grav = -(0.035 + rng() * 0.03) * scale;
      sp.mode = 0; sp.curlA = 0;
      sp.life = 0.8 + rng() * 0.45; sp.start = ascent + rng() * 0.03;
      sp.tail = 0.06 + rng() * 0.05;
      sp.size = (0.0075 + rng() * 0.0048) * sizeMul;
      pickColor(rng() < 0.72 ? 4 : 5);
      sp.twF = 5.5 + rng() * 6; sp.twP = rng() * TAU; sp.twD = 0.45 + rng() * 0.35;
      sp.hot = 0.68 + rng() * 0.28; sp.alphaPow = 1.45 + rng() * 0.35;
      sp.glint = rng() < 0.45 ? 0.45 + rng() * 0.4 : 0;
      sp.spiky = rng() < 0.6 ? 0.65 : 0; sp.bri = gain;
      commit(idx);
      const pStart = sp.start;
      const pLife = sp.life;
      const extra = commitBeads(idx, beads, 0.07 + rng() * 0.05, 0);
      const end = pStart + pLife + extra;
      if (end > maxEnd) maxEnd = end;
    }
    return maxEnd;
  }

  // ─────────────────────────────────────────────────────────
  // ③ 冰蓝蒲公英 — ice dandelion: fine straight needles + tufted seeds, quick & crisp
  // ─────────────────────────────────────────────────────────
  function buildDandelion(slot, base, N, scale, ascent, gain, t) {
    let maxEnd = 0;
    const rayN = Math.round(N * 0.66);
    const seedN = Math.round(N * 0.2);
    const fluffN = N - rayN - seedN;
    const beadBudget = t.beadBudget;
    const sizeMul = t.sizeMul;
    const rot = rng() * TAU;
    let i = 0;

    for (let k = 0; k < rayN; k++, i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const a = rot + (k / rayN) * TAU + (rng() - 0.5) * 0.022;
      const speed = (0.86 + 0.34 * rng()) * scale;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed;
      sp.vz = (rng() - 0.5) * 0.11 * scale;
      sp.oz = (rng() - 0.5) * 0.03 * scale;
      sp.drag = 2.35 + rng() * 0.65;
      sp.grav = -(0.016 + rng() * 0.022) * scale;
      sp.mode = 0; sp.curlA = 0;
      sp.life = 1.08 + rng() * 0.34; sp.start = ascent + rng() * 0.018;
      sp.tail = 0.15 + rng() * 0.085;
      sp.size = (0.0085 + rng() * 0.004) * sizeMul;
      pickColor(2);
      sp.twF = 4.0 + rng() * 5.0; sp.twP = rng() * TAU; sp.twD = 0.1 + rng() * 0.18;
      sp.hot = 0.76 + rng() * 0.22; sp.alphaPow = 1.25 + rng() * 0.3; sp.bri = gain;
      commit(idx);
      const end = sp.start + sp.life;
      if (end > maxEnd) maxEnd = end;
    }

    for (let k = 0; k < seedN; k++, i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const a = rot + ((k + 0.5) / seedN) * TAU + (rng() - 0.5) * 0.07;
      const speed = (0.5 + 0.24 * rng()) * scale;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed;
      sp.vz = (rng() - 0.5) * 0.1 * scale;
      sp.oz = (rng() - 0.5) * 0.03 * scale;
      sp.drag = 2.6 + rng() * 0.6;
      sp.grav = -(0.012 + rng() * 0.02) * scale;
      sp.mode = 0; sp.curlA = 0;
      sp.life = 1.32 + rng() * 0.42; sp.start = ascent + rng() * 0.04;
      sp.tail = 0.1 + rng() * 0.06;
      sp.size = (0.0076 + rng() * 0.0034) * sizeMul;
      pickColor(5);
      sp.twF = 4.5 + rng() * 4.5; sp.twP = rng() * TAU; sp.twD = 0.5 + rng() * 0.24;
      sp.spiky = 0.62; sp.glint = 0.55 + rng() * 0.35;
      sp.hot = 0.7 + rng() * 0.22; sp.alphaPow = 1.3 + rng() * 0.35; sp.bri = gain;
      commit(idx);
      const pStart = sp.start;
      const pLife = sp.life;
      const extra = commitBeads(idx, beadBudget > 0 ? 1 : 0, 0.055 + rng() * 0.04, 0);
      const end = pStart + pLife + extra;
      if (end > maxEnd) maxEnd = end;
    }

    for (let k = 0; k < fluffN; k++, i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const a = rng() * TAU;
      const speed = (0.55 + 0.45 * rng()) * scale;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed;
      sp.vz = (rng() - 0.5) * 0.1 * scale;
      sp.drag = 2.5 + rng() * 0.7;
      sp.grav = -(0.02 + rng() * 0.02) * scale;
      sp.mode = 0; sp.curlA = 0;
      sp.life = 1.25 + rng() * 0.42; sp.start = ascent + rng() * 0.13;
      sp.tail = 0.08 + rng() * 0.07;
      sp.size = (0.0062 + rng() * 0.0032) * sizeMul;
      pickColor(5);
      sp.twF = 5.0 + rng() * 5.0; sp.twP = rng() * TAU; sp.twD = 0.62 + rng() * 0.25;
      sp.spiky = 0.8; sp.glint = 0.72 + rng() * 0.25;
      sp.hot = 0.72 + rng() * 0.22; sp.alphaPow = 1.3 + rng() * 0.35; sp.bri = gain;
      commit(idx);
      const end = sp.start + sp.life;
      if (end > maxEnd) maxEnd = end;
    }
    return maxEnd;
  }

  // ─────────────────────────────────────────────────────────
  // ④ 莓紫星尘 — berry stardust: curling short arcs that dissolve into twinkling motes
  // ─────────────────────────────────────────────────────────
  function buildStardust(slot, base, N, scale, ascent, gain, t) {
    let maxEnd = 0;
    const arcN = Math.round(N * 0.4);
    const moteN = Math.round(N * 0.46);
    const seedN = N - arcN - moteN;
    const beads = Math.min(BEAD_POOL, t.beadBudget);
    const sizeMul = t.sizeMul;
    const rot = rng() * TAU;
    const spin = rng() < 0.5 ? -1 : 1;
    let i = 0;

    for (let k = 0; k < arcN; k++, i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const a = rot + (k / arcN) * TAU + (rng() - 0.5) * 0.5;
      const speed = (0.52 + 0.24 * rng()) * scale;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed + 0.02 * scale;
      sp.vz = (rng() - 0.5) * 0.08 * scale;
      sp.oz = (rng() - 0.5) * 0.03 * scale;
      sp.drag = 1.7 + rng() * 0.55;
      sp.grav = -(0.075 + rng() * 0.055) * scale;
      sp.curlA = spin * (0.8 + 0.65 * rng());
      sp.curlW = 1; sp.mode = 2; sp.phase = rng() * TAU;
      sp.life = 1.85 + rng() * 0.78; sp.start = ascent + rng() * 0.03;
      sp.tail = 0.24 + rng() * 0.14;
      sp.size = (0.0098 + rng() * 0.0058) * sizeMul;
      pickColor(3);
      sp.twF = 4.0 + rng() * 5.0; sp.twP = rng() * TAU; sp.twD = 0.25 + rng() * 0.25;
      sp.hot = 0.55 + rng() * 0.3; sp.alphaPow = 1.2 + rng() * 0.5; sp.bri = gain;
      commit(idx);
      const pStart = sp.start;
      const pLife = sp.life;
      const d1 = 0.16 + rng() * 0.13;
      const d2 = 0.48 + rng() * 0.34;
      const extra = commitBeads(idx, beads, d1, d2);
      const end = pStart + pLife + extra;
      if (end > maxEnd) maxEnd = end;
    }

    for (let k = 0; k < moteN; k++, i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const a = rng() * TAU;
      const speed = (0.13 + 0.26 * rng()) * scale;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed;
      sp.vz = (rng() - 0.5) * 0.14 * scale;
      sp.oz = (rng() - 0.5) * 0.04 * scale;
      sp.drag = 1.35 + rng() * 0.8;
      sp.grav = -(0.028 + rng() * 0.05) * scale;
      sp.curlA = spin * (0.12 + 0.5 * rng());
      sp.curlW = 1; sp.mode = 2; sp.phase = rng() * TAU;
      sp.life = 2.15 + rng() * 1.05; sp.start = ascent + rng() * 0.17;
      sp.tail = 0.045 + rng() * 0.08;
      sp.size = (0.0072 + rng() * 0.0058) * sizeMul;
      pickColor(3);
      sp.twF = 5.0 + rng() * 7.0; sp.twP = rng() * TAU; sp.twD = 0.64 + rng() * 0.3;
      sp.spiky = 0.68 + rng() * 0.3;
      sp.glint = rng() < 0.32 ? 0.45 + rng() * 0.45 : 0;
      sp.hot = 0.35 + rng() * 0.4; sp.alphaPow = 1.15 + rng() * 0.4; sp.bri = gain;
      commit(idx);
      const pStart = sp.start;
      const pLife = sp.life;
      const d1 = 0.28 + rng() * 0.28;
      const d2 = 0.78 + rng() * 0.55;
      const extra = commitBeads(idx, beads, d1, d2);
      const end = pStart + pLife + extra;
      if (end > maxEnd) maxEnd = end;
    }

    for (let k = 0; k < seedN; k++, i++) {
      const idx = base + SLOT_HEADER + i * PER_SPARK;
      resetSpark();
      const a = rng() * TAU;
      const speed = (0.18 + 0.34 * rng()) * scale;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed;
      sp.vz = (rng() - 0.5) * 0.14 * scale;
      sp.oz = (rng() - 0.5) * 0.04 * scale;
      sp.drag = 1.5 + rng() * 0.7;
      sp.grav = -(0.03 + rng() * 0.04) * scale;
      sp.curlA = spin * (0.22 + 0.5 * rng());
      sp.curlW = 1; sp.mode = 2; sp.phase = rng() * TAU;
      sp.life = 1.7 + rng() * 0.9; sp.start = ascent + rng() * 0.22;
      sp.tail = 0.05 + rng() * 0.06;
      sp.size = (0.0085 + rng() * 0.005) * sizeMul;
      pickColor(rng() < 0.55 ? 4 : 3);
      sp.twF = 4.5 + rng() * 6.0; sp.twP = rng() * TAU; sp.twD = 0.8 + rng() * 0.15;
      sp.spiky = 1; sp.glint = 0.85 + rng() * 0.15;
      sp.hot = 0.55 + rng() * 0.3; sp.alphaPow = 1.1 + rng() * 0.3; sp.bri = gain;
      commit(idx);
      const pStart = sp.start;
      const pLife = sp.life;
      const extra = commitBeads(idx, Math.min(beads, 1), 0.25 + rng() * 0.4, 0);
      const end = pStart + pLife + extra;
      if (end > maxEnd) maxEnd = end;
    }
    return maxEnd;
  }

  const builders = [buildWillow, buildChrysanthemum, buildDandelion, buildStardust];

  // ─────────────────────────────────────────────────────────
  // fire creation
  // ─────────────────────────────────────────────────────────
  function startFire(slot, styleIdx, sx, sy, rawScale, manual, companion, gain) {
    const def = STYLE_DEFS[styleIdx];
    const aspect = aspectOf();
    const scale = rawScale * narrowOf(aspect);
    zeroSlot(slot);
    const base = slot * BLOCK;

    let target = Math.round(tier.sparkLo + (tier.sparkHi - tier.sparkLo) * rng());
    if (companion) target = Math.round(target * 0.82);
    if (manual && lastReduced) target = Math.round(target * 0.86);
    target = Math.round(clamp(target, MIN_SPARKS, MAX_SPARKS));

    const asc = lerp(def.ascent[0], def.ascent[1], rng()) + (companion ? 0.16 + 0.06 * rng() : 0);
    const depth = clamp(def.depth + (rng() - 0.5) * 0.5 + (companion ? 0.9 + 0.4 * rng() : 0), 24.2, 29.4);

    // rocket (block head)
    resetSpark();
    sp.ox = (rng() * 2 - 1) * 0.11 * scale;
    sp.oy = -(0.5 + 0.26 * rng()) * scale;
    sp.vy = 0.03 * scale;
    sp.vx = (rng() * 2 - 1) * (0.07 + 0.07 * rng()) * scale;
    sp.life = asc; sp.start = 0;
    sp.size = (0.0105 + 0.003 * rng()) * scale * tier.sizeMul;
    sp.tail = 0.055 + 0.03 * rng();
    pickColor(def.rocketPal);
    sp.twF = 15 + rng() * 8; sp.twP = rng() * TAU; sp.twD = 0.26; sp.hot = 0.72;
    sp.role = 2; sp.alphaPow = 1; sp.spiky = 0; sp.glint = 0.28; sp.phase = rng() * TAU;
    sp.bri = gain * 1.15;
    commit(base);

    // burst core flash (block head + 1)
    resetSpark();
    const fc = flashColors[styleIdx];
    sp.cr = fc.r; sp.cg = fc.g; sp.cb = fc.b;
    sp.life = lerp(def.flashLife[0], def.flashLife[1], rng());
    sp.start = asc;
    sp.size = lerp(def.flashReach[0], def.flashReach[1], rng()) * scale;
    sp.hot = 0.55; sp.role = 3; sp.bri = gain; sp.alphaPow = 2.6;
    commit(base + 1);

    const maxEnd = builders[styleIdx](slot, base, target, scale, asc, gain, tier);

    const f = fires[slot];
    f.active = true;
    f.style = styleIdx;
    f.sx = sx;
    f.sy = sy;
    f.depth = depth;
    f.scale = scale;
    f.gain = gain;
    f.age = 0;
    f.burstAt = asc;
    f.totalLife = maxEnd + 0.14;
    f.count = target;
    f.manual = manual;

    uAge[slot] = 0;
    activeCount += 1;
    spawnedTotal += 1;
    markAttrsDirty();
  }

  // ─────────────────────────────────────────────────────────
  // automatic placement
  // ─────────────────────────────────────────────────────────
  function pickSide() {
    let side;
    if (lastSide >= 0 && rng() < 0.7) side = 1 - lastSide;
    else side = rng() < 0.5 ? 0 : 1;
    lastSide = side;
    return side;
  }

  // The reachable sky pocket for one side, inset by the flower's real sideways throw and
  // its rise so the burst stays inside the frame (only the slow willow droop may hang lower).
  const autoBox = { xlo: 0.2, xhi: 0.3, ylo: 0.25, yhi: 0.4 };
  function computeAutoBox(side, xReach, rise, aspect) {
    let xlo, xhi, yl, yhi;
    if (aspect >= 1.25) {
      xlo = side ? 0.725 : 0.105;
      xhi = side ? 0.895 : 0.275;
      yl = 0.15;
      yhi = side ? 0.465 : 0.365;
    } else if (aspect >= 0.95) {
      xlo = side ? 0.72 : 0.13;
      xhi = side ? 0.87 : 0.28;
      yl = 0.16;
      yhi = 0.42;
    } else {
      xlo = side ? 0.7 : 0.13;
      xhi = side ? 0.87 : 0.3;
      yl = 0.155;
      yhi = 0.3;
    }
    const rx = xReach / (2 * aspect);
    const lo = Math.max(xlo, 0.035 + rx);
    const hi = Math.min(xhi, 0.965 - rx);
    if (lo <= hi) {
      xlo = lo;
      xhi = hi;
    } else {
      const mid = (xlo + xhi) * 0.5;
      xlo = Math.max(0.035, mid - rx * 0.35);
      xhi = Math.min(0.965, mid + rx * 0.35);
    }
    let ylo = Math.max(yl, 0.05 + rise * 0.5);
    if (ylo > yhi) ylo = yhi;
    autoBox.xlo = xlo;
    autoBox.xhi = xhi;
    autoBox.ylo = ylo;
    autoBox.yhi = yhi;
    return autoBox;
  }

  // scale: the effective (already narrow-adjusted) scale of the flower.
  function pickAutoAnchor(side, styleIdx, scale, aspect, out) {
    const def = STYLE_DEFS[styleIdx];
    const b = computeAutoBox(side, def.xReach * scale, def.rise * scale, aspect);
    out.side = side;
    // bias a little toward the outer edge of each pocket where the sky is widest
    const bx = rng();
    const by = rng();
    out.x = b.xlo + (b.xhi - b.xlo) * clamp(bx * 0.78 + 0.11, 0, 1);
    out.y = b.ylo + (b.yhi - b.ylo) * by;
    return true;
  }

  function pickCompanionAnchor(side, styleIdx, scale, aspect, primary, out) {
    const def = STYLE_DEFS[styleIdx];
    const b = computeAutoBox(side, def.xReach * scale, def.rise * scale, aspect);
    const cx = primary.x + (side ? 1 : -1) * (0.012 + 0.04 * rng());
    const cy = primary.y - (0.03 + 0.06 * rng());
    out.side = side;
    out.x = clamp(cx, b.xlo, b.xhi);
    out.y = clamp(cy, b.ylo, b.yhi);
  }

  // Launches one automatic show (1 or 2 flowers). Returns how many fires started.
  function autoShow() {
    const aspect = aspectOf();
    const narrow = narrowOf(aspect);
    const free = tier.pool - activeCount;
    if (free <= 0) return 0;
    const wantDouble = free >= 2 && rng() < tier.doubleChance;

    const styleA = nextAutoStyle();
    const rawA = 0.88 + 0.13 * rng();
    const scaleA = rawA * narrow;
    const side = pickSide();
    pickAutoAnchor(side, styleA, scaleA, aspect, anchorA);
    const slotA = firstFreeSlot();
    if (slotA < 0) return 0;
    startFire(slotA, styleA, anchorA.x, anchorA.y, rawA, false, false, 1);

    let made = 1;
    if (wantDouble) {
      const styleB = nextAutoStyle();
      const rawB = rawA * (0.6 + 0.12 * rng());
      const scaleB = rawB * narrow;
      pickCompanionAnchor(side, styleB, scaleB, aspect, anchorA, anchorB);
      const slotB = firstFreeSlot();
      if (slotB >= 0) {
        startFire(slotB, styleB, anchorB.x, anchorB.y, rawB, false, true, 0.86);
        made += 1;
      }
    }
    return made;
  }

  // ─────────────────────────────────────────────────────────
  // manual launch helpers
  // ─────────────────────────────────────────────────────────
  function viewportW() {
    const g = globalThis;
    if (typeof g.innerWidth === "number" && g.innerWidth > 0) return g.innerWidth;
    const doc = g.document;
    if (doc && doc.documentElement && doc.documentElement.clientWidth > 0) return doc.documentElement.clientWidth;
    return 900 * aspectOf();
  }

  function viewportH() {
    const g = globalThis;
    if (typeof g.innerHeight === "number" && g.innerHeight > 0) return g.innerHeight;
    const doc = g.document;
    if (doc && doc.documentElement && doc.documentElement.clientHeight > 0) return doc.documentElement.clientHeight;
    return 900;
  }

  // True when a real page has an interface surface (not the scene canvas) under the point.
  function uiAt(x, y) {
    const g = globalThis;
    const doc = g.document;
    if (!doc || typeof doc.elementFromPoint !== "function") return false;
    let el = null;
    try {
      el = doc.elementFromPoint(x, y);
    } catch (err) {
      return false;
    }
    if (!el) return false;
    if (el.tagName === "CANVAS") return false;
    if (typeof el.closest === "function" && el.closest("canvas")) return false;
    return true;
  }

  function snapManualAnchor(sx, sy, vw, vh, out) {
    let bestD2 = Infinity;
    let bestX = 0;
    let bestY = 0;
    for (let i = 0; i < FIREWORK_MANUAL_BANDS.length; i++) {
      const b = FIREWORK_MANUAL_BANDS[i];
      const cx = sx < b[0] ? b[0] : sx > b[1] ? b[1] : sx;
      const cy = sy < b[2] ? b[2] : sy > b[3] ? b[3] : sy;
      const dx = (sx - cx) * vw;
      const dy = (sy - cy) * vh;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestX = cx;
        bestY = cy;
      }
    }
    const lim = SKY_FIREWORKS_LIMITS.SNAP_RATIO * Math.min(vw, vh);
    if (!(bestD2 <= lim * lim)) return false;
    out.x = bestX;
    out.y = bestY;
    return true;
  }

  // ─────────────────────────────────────────────────────────
  // public: update / launchAt / setQuality / reset / dispose
  // ─────────────────────────────────────────────────────────

  /**
   * Advance the fireworks. Call once per rendered frame, before composer.render().
   * @param {number} dt seconds since last frame
   * @param {number} time app clock in seconds (twinkle phase only)
   * @param {{tree?: number, galaxy?: number, enabled?: boolean, reduced?: boolean, dim?: number}} [options]
   */
  function update(dt, time, options) {
    if (disposed) return;

    let step = Number(dt);
    if (!Number.isFinite(step) || step <= 0) step = 0;
    else if (step > 0.5) step = 0.5;

    if (typeof time === "number" && Number.isFinite(time)) lastTime = time;
    uniforms.uTime.value = lastTime;

    let tree = 1;
    let galaxy = 0;
    let enabled = true;
    let reduced = false;
    let dim = 1;
    if (options) {
      if (options.tree !== undefined) {
        const v = Number(options.tree);
        if (Number.isFinite(v)) tree = clamp(v, 0, 1);
      }
      if (options.galaxy !== undefined) {
        const v = Number(options.galaxy);
        if (Number.isFinite(v)) galaxy = clamp(v, 0, 1);
      }
      if (options.enabled !== undefined) enabled = !!options.enabled;
      if (options.reduced !== undefined) reduced = !!options.reduced;
      if (options.dim !== undefined) {
        const v = Number(options.dim);
        if (Number.isFinite(v)) dim = clamp(v, 0, 1);
      }
    }
    lastReduced = reduced;
    uniforms.uDim.value = dim;

    // 1 — advance & retire (fires always finish naturally, even while auto is paused)
    for (let s = 0; s < MAX_FIRES; s++) {
      const f = fires[s];
      if (!f.active) continue;
      f.age += step;
      if (f.age >= f.totalLife) killFire(s);
    }

    // 2 — automatic cadence
    const autoOK = enabled && !reduced && tree >= 0.6 - 1e-6 && galaxy <= 0.25 + 1e-6;
    if (autoOK) {
      if (step > 0) timer -= step;
      if (timer <= 0) {
        const made = autoShow();
        timer = made > 0 ? nextInterval() : 0.9 + rng() * 0.9;
      }
    }

    // 3 — project the active fires (also re-anchors everything after a resize)
    if (refreshProjection()) {
      placeAllFires();
    } else {
      for (let s = 0; s < MAX_FIRES; s++) {
        uAge[s] = -1000;
        uScale[s] = 1;
        const i3 = s * 3;
        uCenter[i3] = 0;
        uCenter[i3 + 1] = 0;
        uCenter[i3 + 2] = 0;
      }
    }

    mesh.visible = projOK && activeCount > 0 && dim > 0.0005;
  }

  /**
   * Launch a flower from a user click in CSS pixels.
   * @param {number} clientX
   * @param {number} clientY
   * @param {{style?: string|number|null}} [options]
   * @returns {boolean} true only when a flower actually started.
   */
  function launchAt(clientX, clientY, options) {
    if (disposed) return false;
    const px = Number(clientX);
    const py = Number(clientY);
    if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
    const vw = viewportW();
    const vh = viewportH();
    if (!(vw > 0) || !(vh > 0)) return false;

    if (uiAt(px, py)) return false;

    const rawX = px / vw;
    const rawY = py / vh;
    if (rawX < -0.2 || rawX > 1.2 || rawY < -0.2 || rawY > 1.2) return false;
    const sx = clamp(rawX, 0, 1);
    const sy = clamp(rawY, 0, 1);
    if (!snapManualAnchor(sx, sy, vw, vh, manualAnchor)) return false;

    const cap = lastReduced ? Math.min(tier.pool, tier.reducedCap) : tier.pool;
    if (activeCount >= cap) return false;
    if (!refreshProjection()) return false;

    let styleIdx = -1;
    if (options && options.style !== undefined) styleIdx = normalizeSkyFireworkStyle(options.style);
    if (styleIdx < 0) styleIdx = nextAutoStyle();

    const slot = firstFreeSlot();
    if (slot < 0) return false;

    startFire(slot, styleIdx, manualAnchor.x, manualAnchor.y, 1, true, false, 1);
    placeAllFires();
    mesh.visible = uniforms.uDim.value > 0.0005;
    return true;
  }

  /**
   * Stage a flower at a normalised screen anchor (0..1) for a composed still/export.
   * Unlike launchAt it never consults the DOM or the manual sky pockets, so the composer
   * can place it precisely and snapshot a chosen age (default: just after the burst opens).
   * The caller owns resetting the pool afterwards. Returns true only when a flower started.
   * @param {number} xNorm 0..1 left → right
   * @param {number} yNorm 0..1 top → bottom
   * @param {{style?: string|number|null, age?: number, power?: number}} [options]
   * @returns {boolean}
   */
  function launchPreview(xNorm, yNorm, options = {}) {
    if (disposed) return false;
    const nx = Number(xNorm);
    const ny = Number(yNorm);
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || nx < 0 || nx > 1 || ny < 0 || ny > 1) return false;
    if (activeCount >= tier.pool) return false;
    if (!refreshProjection()) return false;
    let styleIdx = -1;
    if (options && options.style !== undefined) styleIdx = normalizeSkyFireworkStyle(options.style);
    if (styleIdx < 0) styleIdx = nextAutoStyle();
    const slot = firstFreeSlot();
    if (slot < 0) return false;
    const power = options && Number.isFinite(Number(options.power)) ? clamp(Number(options.power), 0.5, 1.35) : 1;
    startFire(slot, styleIdx, nx, ny, power, true, false, 1);
    const f = fires[slot];
    const wantedAge = options && Number.isFinite(Number(options.age)) ? Number(options.age) : f.burstAt + 0.36;
    f.age = clamp(wantedAge, 0, Math.max(0, f.totalLife - 0.08));
    placeAllFires();
    mesh.visible = projOK && activeCount > 0 && uniforms.uDim.value > 0.0005;
    return true;
  }

  /** Switch tier mid-flight: pools shrink by retiring the extra slots; buffers never resize. */
  function setQuality(q) {
    if (disposed) return;
    const key = resolveSkyFireworksQuality(q);
    if (key === tierKey) return;
    tierKey = key;
    tier = QUALITY_TIERS[key];
    for (let s = tier.pool; s < MAX_FIRES; s++) {
      if (fires[s].active) killFire(s);
    }
    if (cursor >= tier.pool) cursor = 0;
    for (let s = tier.pool; s < MAX_FIRES; s++) {
      uAge[s] = -1000;
      uScale[s] = 1;
      const i3 = s * 3;
      uCenter[i3] = 0;
      uCenter[i3 + 1] = 0;
      uCenter[i3 + 2] = 0;
    }
    if (activeCount === 0) mesh.visible = false;
  }

  /** Stop everything and rewind the seed stream + cadence (quality stays as chosen). */
  function reset() {
    if (disposed) return;
    for (let s = 0; s < MAX_FIRES; s++) {
      const f = fires[s];
      f.active = false;
      f.age = 0;
      f.count = 0;
    }
    activeCount = 0;
    spawnedTotal = 0;
    cursor = 0;
    rng = makeRng(seedValue);
    timer = 1.5 + rng() * 1.3;
    lastWasShort = false;
    lastSide = -1;
    lastAutoStyle = -1;
    lastTime = 0;
    lastReduced = false;
    deckPos = 0;
    deck[0] = 0; deck[1] = 1; deck[2] = 2; deck[3] = 3;
    shuffleDeck();
    for (let i = 0; i < dynamicArrays.length; i++) dynamicArrays[i].fill(0);
    markAttrsDirty();
    uAge.fill(-1000);
    uCenter.fill(0);
    uScale.fill(1);
    uniforms.uTime.value = 0;
    uniforms.uDim.value = 1;
    mesh.visible = false;
  }

  /** Release GPU buffers/material and detach the group. Safe to call twice. */
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (let s = 0; s < MAX_FIRES; s++) {
      fires[s].active = false;
      fires[s].age = 0;
    }
    activeCount = 0;
    mesh.visible = false;
    group.remove(mesh);
    if (typeof group.removeFromParent === "function") group.removeFromParent();
    else if (group.parent) group.parent.remove(group);
    geometry.dispose();
    material.dispose();
  }

  reset();

  return {
    group,
    update,
    launchAt,
    launchPreview,
    setQuality,
    reset,
    dispose,
    get activeCount() { return activeCount; },
    get spawnedTotal() { return spawnedTotal; },
    get quality() { return tier.key; },
    get poolSize() { return tier.pool; },
  };
}
