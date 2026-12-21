// 星海雪晶 / 五角星徽记 + 散开瞬间的雪晶星流 for 《星愿来信》.
//
// A camera-space sky layer with two original, fully procedural pieces of jewellery:
//
//   A) Emblems — six hexagonal snow crystals (six-fold symmetry, three tiers of feather
//      branches, a hexagonal lattice with seam diamonds, translucent frosted plates and
//      crystal tips; a few carry a candle-gold core) and five gold five-point star badges
//      (double outline, engraved inner star, cardinal + diagonal rays, five-point flares;
//      the hero star carries a little stardust). They fade in only after the star sea has
//      settled (mix .28 → .75), breathe slowly and fade back out with mix → 0.
//      Screen placement comes from camera-normalised safe zones (see STARSNOW_LAYOUTS):
//      wide 1440×900 uses only the upper band and the side columns, portrait 390×844 keeps
//      just two flakes + two stars in the sky gap above the photos.
//
//   B) Burst — one pooled wave of 80–132 small snow crystals, five-point stars and
//      four-point stardust glints (quality tier dependent) that unfurls from the tree /
//      galaxy core in a slow spiral, decelerates, drifts, spins and fades. Every stroke
//      is an SDF evaluated in the fragment shader, so the sprites stay crisp at every DPR.
//
// Public API:
//   const starSnow = createStarSnowfall({ THREE, camera, quality = "high", seed = 20261225 });
//   camera.add(starSnow.group);                     // the camera must be part of the scene
//   starSnow.update(dt, time, { mix, dim, reduced });  // once per rendered frame
//   starSnow.triggerBurst({ count: 1 });            // once when the tree scatters into the galaxy
//   starSnow.setQuality("high" | "balanced" | "low");
//   starSnow.reset();  starSnow.dispose();
//   starSnow.activeCount;                           // currently living burst particles
//
// Notes:
//   * 2 draw calls total (one instanced quad for the 11 emblems, one for the burst pool).
//   * update() allocates nothing and never calls Math.random(); randomness is a seeded
//     mulberry32 stream, reset() rewinds it. No external image / texture / font assets.
//   * The shaders write linear HDR colour, additive, depth-test off, renderOrder 4/5 —
//     tuned for the app pipeline (RenderPass → UnrealBloom → OutputPass/ACES). The emblems
//     and burst are drawn after the galaxy particles; photos live in their own scene pass
//     and are always composited above this layer.
//   * Camera-space coordinates at z = −6.4 (emblems) and −5.4 (burst): everything is
//     behind the photos/UI and far in front of the meteor layer (z < −30). Layout is
//     derived from the camera projection every frame, so fov / aspect / view offset /
//     window resizes are handled automatically.

const TAU = Math.PI * 2;
const DEFAULT_SEED = 20261225;
const EMBLEM_SLOTS = 11;
const BURST_POOL = 140; // slot 0 = opening flash, 1..139 = snow crystals / stars / glints
const QUAD_PAD = 1.04;

export const STARSNOW_LIMITS = Object.freeze({
  FADE_START: 0.28,
  FADE_FULL: 0.75,
  BURST_MIN_LIFE: 1.05,
  BURST_MAX_LIFE: 1.9,
  FLASH_LIFE: 0.55,
  MAX_BURST_POOL: BURST_POOL,
  MAX_EMBLEMS: EMBLEM_SLOTS,
  EMBLEM_DEPTH: 6.4,
  BURST_DEPTH: 5.4,
  MAX_STEP: 0.1,
  // portrait / compact-landscape thresholds (visible width ÷ height)
  PORTRAIT_BELOW: 0.82,
  WIDE_FROM: 1.45,
});

// Burst population and shader richness per quality tier. `burst` is the number of snow
// crystals + small stars + glints emitted by one triggerBurst() call (80–132, the spec's
// 80–140 band); `reducedBurst` is used when the caller reports prefers-reduced-motion.
export const STARSNOW_QUALITY = Object.freeze({
  high: Object.freeze({ burst: 132, reducedBurst: 30, detail: 1.0 }),
  balanced: Object.freeze({ burst: 104, reducedBurst: 24, detail: 0.8 }),
  low: Object.freeze({ burst: 80, reducedBurst: 20, detail: 0.58 }),
});

// Screen-space plan for the floating emblems. Coordinates are fractions of the visible
// frame: u → right, v → down; r is the outer radius in fractions of the frame height.
//   wide    : 1440×900 and wider — upper band + side columns, |u − .5| ≥ .27, never in
//             the lower-left title block (u < .45, v > .56) or the bottom toolbar (v > .88).
//   compact : tablet/small desktop ratios (0.82–1.45) — hugging the two side columns.
//   portrait: phones — two flakes + two stars in the open sky gap above the photo field.
// The fade-in drift is ≤ .008 of the frame height, margins below already account for it.
export const STARSNOW_LAYOUTS = Object.freeze({
  wide: Object.freeze([
    Object.freeze({ kind: 0, u: 0.202, v: 0.250, r: 0.086, rot: 0.10, spin: 0.030, pal: "ice", core: 1, variant: 3, bob: 0.0058 }),
    Object.freeze({ kind: 0, u: 0.798, v: 0.266, r: 0.066, rot: -0.18, spin: -0.036, pal: "frost", core: 1, variant: 2, bob: 0.0052, gain: 1.06 }),
    Object.freeze({ kind: 0, u: 0.098, v: 0.442, r: 0.040, rot: 0.36, spin: 0.048, pal: "ice", core: 0, variant: 1, bob: 0.0042 }),
    Object.freeze({ kind: 0, u: 0.905, v: 0.420, r: 0.046, rot: -0.30, spin: -0.042, pal: "aqua", core: 0, variant: 3, bob: 0.0044 }),
    // Lower-right flake: lifted clear of the valley snowfield and kept ~16 % quieter so it
    // never competes with the landscape or the title / dock corner.
    Object.freeze({ kind: 0, u: 0.892, v: 0.672, r: 0.043, rot: 0.22, spin: 0.034, pal: "frost", core: 0, variant: 2, bob: 0.0042, gain: 0.84 }),
    Object.freeze({ kind: 0, u: 0.925, v: 0.190, r: 0.024, rot: 0.52, spin: -0.060, pal: "lilac", core: 1, variant: 1, bob: 0.0036, gain: 1.12 }),
    Object.freeze({ kind: 1, u: 0.064, v: 0.190, r: 0.027, rot: -0.20, rock: 0.075, pal: "candle", variant: 0, bob: 0.0040, gain: 1.06 }),
    Object.freeze({ kind: 1, u: 0.800, v: 0.400, r: 0.034, rot: 0.10, rock: 0.055, pal: "champagne", variant: 3, bob: 0.0042, gain: 1.02 }),
    Object.freeze({ kind: 1, u: 0.955, v: 0.535, r: 0.028, rot: -0.32, rock: 0.080, pal: "candle", variant: 2, bob: 0.0040, gain: 1.08 }),
    Object.freeze({ kind: 1, u: 0.045, v: 0.360, r: 0.019, rot: 0.24, rock: 0.090, pal: "champagne", variant: 0, bob: 0.0034, gain: 1.18 }),
    Object.freeze({ kind: 1, u: 0.822, v: 0.550, r: 0.024, rot: -0.06, rock: 0.070, pal: "candle", variant: 0, bob: 0.0038, gain: 1.14 }),
  ]),
  compact: Object.freeze([
    Object.freeze({ kind: 0, u: 0.140, v: 0.255, r: 0.072, rot: 0.14, spin: 0.032, pal: "ice", core: 1, variant: 3, bob: 0.0052 }),
    Object.freeze({ kind: 0, u: 0.860, v: 0.272, r: 0.058, rot: -0.20, spin: -0.036, pal: "frost", core: 1, variant: 2, bob: 0.0048 }),
    Object.freeze({ kind: 0, u: 0.072, v: 0.452, r: 0.031, rot: 0.40, spin: 0.046, pal: "aqua", core: 0, variant: 1, bob: 0.0038 }),
    Object.freeze({ kind: 0, u: 0.928, v: 0.430, r: 0.034, rot: -0.32, spin: -0.044, pal: "ice", core: 0, variant: 2, bob: 0.0038 }),
    Object.freeze({ kind: 0, u: 0.898, v: 0.690, r: 0.036, rot: 0.26, spin: 0.038, pal: "lilac", core: 0, variant: 1, bob: 0.0040, gain: 0.86 }),
    Object.freeze({ kind: 1, u: 0.060, v: 0.150, r: 0.019, rot: -0.20, rock: 0.070, pal: "candle", variant: 0, bob: 0.0032, gain: 1.12 }),
    Object.freeze({ kind: 1, u: 0.870, v: 0.400, r: 0.026, rot: 0.12, rock: 0.060, pal: "champagne", variant: 3, bob: 0.0036, gain: 1.04 }),
    Object.freeze({ kind: 1, u: 0.940, v: 0.600, r: 0.020, rot: -0.30, rock: 0.075, pal: "candle", variant: 2, bob: 0.0034, gain: 1.10 }),
    Object.freeze({ kind: 1, u: 0.800, v: 0.150, r: 0.016, rot: 0.20, rock: 0.080, pal: "champagne", variant: 0, bob: 0.0030, gain: 1.20 }),
  ]),
  portrait: Object.freeze([
    // Phones: only four emblems, tuned a touch brighter so they hold against the aurora glow.
    Object.freeze({ kind: 0, u: 0.225, v: 0.238, r: 0.040, rot: 0.12, spin: 0.034, pal: "ice", core: 1, variant: 3, bob: 0.0044, gain: 1.38 }),
    Object.freeze({ kind: 0, u: 0.800, v: 0.276, r: 0.032, rot: -0.20, spin: -0.040, pal: "frost", core: 0, variant: 2, bob: 0.0040, gain: 1.32 }),
    Object.freeze({ kind: 1, u: 0.700, v: 0.190, r: 0.0165, rot: -0.08, rock: 0.050, pal: "candle", variant: 0, bob: 0.0030, gain: 1.34 }),
    Object.freeze({ kind: 1, u: 0.150, v: 0.325, r: 0.0175, rot: 0.18, rock: 0.060, pal: "champagne", variant: 2, bob: 0.0032, gain: 1.30 }),
  ]),
});

// Colour palettes (hex are sRGB; converted to linear by THREE.Color at build time).
// Snow crystals stay ice-white / frost-blue / pale aqua, with one lilac accent flake;
// the star badges stay candle-gold / champagne and a few dabs of rose / orchid / cyan
// are reserved for the burst glints.
const FLAKE_PALETTES = Object.freeze({
  ice: Object.freeze({ a: "#e9f4ff", b: "#9fd2ff" }),
  frost: Object.freeze({ a: "#c5e3ff", b: "#7fbaff" }),
  aqua: Object.freeze({ a: "#dbf8ff", b: "#86dff2" }),
  lilac: Object.freeze({ a: "#e7deff", b: "#b09cff" }),
});
const STAR_PALETTES = Object.freeze({
  candle: Object.freeze({ a: "#ffbb62", b: "#ffe2a8" }),
  champagne: Object.freeze({ a: "#ffce80", b: "#ffedc6" }),
});
const FLAKE_GOLD_CORE = "#ffd27d";
const FLAKE_ICE_CORE = "#f4f9ff";

// Burst particle colours: [primary, secondary] pairs (sRGB hex).
const BURST_SNOW_COLORS = Object.freeze([
  Object.freeze(["#f3f8ff", "#bfe2ff"]),
  Object.freeze(["#d3ecff", "#86c9ff"]),
  Object.freeze(["#b2dfff", "#76c0ff"]),
  Object.freeze(["#e8fbff", "#9ee6ee"]),
  Object.freeze(["#c4f6e8", "#86e4ce"]),
]);
const BURST_STAR_COLORS = Object.freeze([
  Object.freeze(["#ffc673", "#ffecbe"]),
  Object.freeze(["#ffd894", "#fff4da"]),
  Object.freeze(["#ffb85c", "#ffdca0"]),
  Object.freeze(["#ffe3a6", "#fff6e2"]),
]);
const BURST_GLINT_COLORS = Object.freeze([
  Object.freeze(["#ffc878", "#ffedc6"]),
  Object.freeze(["#ffdb9e", "#fff6e6"]),
  Object.freeze(["#ffbd68", "#ffe4b0"]),
  Object.freeze(["#ffe3a6", "#fff8ea"]),
  Object.freeze(["#ffb3c4", "#ffe6ec"]), // rose dab
  Object.freeze(["#c7adff", "#f4edff"]), // orchid dab
  Object.freeze(["#9fe6ff", "#f0fbff"]), // ice-cyan dab
]);

// ─────────────────────────────────────────────────────────────
// Deterministic randomness & small maths (no allocations)
// ─────────────────────────────────────────────────────────────
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
function smoothstep(lo, hi, x) {
  const span = hi - lo;
  if (span === 0) return x < lo ? 0 : 1;
  const t = clamp((x - lo) / span, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Turn any seed (integer, float or string) into a non-zero uint32. */
export function normalizeSeed(seed) {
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
  return DEFAULT_SEED;
}

/** mulberry32 generator → floats in [0, 1). */
export function createRng(seed) {
  let a = normalizeSeed(seed);
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pick the emblem layout family for a visible width ÷ height ratio. */
export function layoutModeForAspect(aspect) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1.6;
  if (a < STARSNOW_LIMITS.PORTRAIT_BELOW) return "portrait";
  if (a < STARSNOW_LIMITS.WIDE_FROM) return "compact";
  return "wide";
}

function normalizeQualityName(q) {
  return q === "low" || q === "balanced" || q === "high" ? q : "high";
}

/** Fade factor for the emblems: 0 below mix .28, 1 from mix .75 on. */
export function emblemFade(mix) {
  const m = Number.isFinite(mix) ? mix : 0;
  return smoothstep(STARSNOW_LIMITS.FADE_START, STARSNOW_LIMITS.FADE_FULL, m);
}

// ─────────────────────────────────────────────────────────────
// GLSL — shared signed-distance helpers
// ─────────────────────────────────────────────────────────────
const GLSL_COMMON = /* glsl */ `
const float PI = 3.141592653589793;
const float TAU = 6.283185307179586;

float stroke(float d, float hw, float aa) {
  return 1.0 - smoothstep(hw - aa, hw + aa, abs(d));
}

float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

// Signed distance to a rhombus (half-diagonals along the rotated axes).
float rhombusSD(vec2 p, vec2 c, vec2 halfDiag, float ang) {
  vec2 d = p - c;
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 l = abs(vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y));
  float denom = sqrt(halfDiag.x * halfDiag.x + halfDiag.y * halfDiag.y);
  return (l.x / halfDiag.x + l.y / halfDiag.y - 1.0) * (halfDiag.x * halfDiag.y / max(denom, 1e-5));
}

// Signed distance to an upright five-pointed star (one point on +y). Negative inside.
float starSD(vec2 p, float rOuter, float rInner) {
  float r = length(p);
  float a = atan(p.x + 1e-7, p.y + 1e-7);
  float sector = TAU / 5.0;
  float fa = abs(mod(a + sector * 0.5, sector) - sector * 0.5);
  vec2 q = vec2(sin(fa), cos(fa)) * r;
  vec2 O = vec2(0.0, rOuter);
  vec2 I = vec2(sin(PI / 5.0), cos(PI / 5.0)) * rInner;
  vec2 e = I - O;
  vec2 w = q - O;
  float h = clamp(dot(w, e) / max(dot(e, e), 1e-8), 0.0, 1.0);
  float d = length(w - e * h);
  float side = e.x * w.y - e.y * w.x;
  return side > 0.0 ? d : -d;
}

// Four-point diamond glint: long horizontal / vertical spikes + short diagonals.
float glint4(vec2 p, float thin, float arm) {
  vec2 ap = abs(p);
  float h = exp(-ap.y / thin) * exp(-ap.x / arm);
  float v = exp(-ap.x / thin) * exp(-ap.y / arm);
  vec2 d = abs(vec2(p.x + p.y, p.x - p.y) * 0.70710678);
  float diag = exp(-d.y / thin) * exp(-d.x / (arm * 0.62)) + exp(-d.x / thin) * exp(-d.y / (arm * 0.62));
  return h + v + 0.32 * diag;
}
`;

// ─────────────────────────────────────────────────────────────
// GLSL — emblem layer (snow crystal / gold star badge)
// ─────────────────────────────────────────────────────────────
const EMBLEM_VERTEX = /* glsl */ `
attribute vec2 aCenter;
attribute float aRadius;
attribute float aRotation;
attribute float aKind;
attribute vec3 aColor;
attribute vec3 aAccent;
attribute vec3 aCore;
attribute vec4 aParams; // x: variant, y: seed, z: gain, w: gold-core flag
uniform float uTime;
uniform float uLevel;
uniform float uReduced;

varying vec2 vP;
varying float vKind;
varying vec3 vColor;
varying vec3 vAccent;
varying vec3 vCore;
varying vec4 vParams;
varying float vGain;

void main() {
  vP = position.xy;
  float c = cos(aRotation);
  float s = sin(aRotation);
  vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
  vec3 local = vec3(aCenter + q * (aRadius * ${QUAD_PAD.toFixed(2)}), 0.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(local, 1.0);

  float tw = 0.88 + 0.12 * sin(uTime * (0.75 + aParams.y * 0.9) + aParams.y * 37.0);
  vGain = uLevel * mix(tw, 1.0, uReduced) * aParams.z;
  vKind = aKind;
  vColor = aColor;
  vAccent = aAccent;
  vCore = aCore;
  vParams = aParams;
}
`;

const EMBLEM_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uDetail;
uniform float uReduced;
uniform float uDpr;

varying vec2 vP;
varying float vKind;
varying vec3 vColor;
varying vec3 vAccent;
varying vec3 vCore;
varying vec4 vParams;
varying float vGain;

${GLSL_COMMON}

// One feather branch of the snow crystal: tapered stem, rhombus-tipped end and an
// optional tiny secondary twig pointing back toward the arm, all in folded wedge space.
// returns (stem, tipOutline + tipFill, twig, tipSpark)
vec4 snowBranch(vec2 q, vec2 A, vec2 dir, float L, float px, float pxc, float aa, float twigOn) {
  vec2 B = A + dir * L;
  vec2 ab = B - A;
  float h = clamp(dot(q - A, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
  float d = length(q - A - ab * h);
  float wB = mix(1.05, 0.70, h) * pxc;
  float stem = 1.0 - smoothstep(wB - aa, wB + aa, d);

  float ang = atan(dir.y, dir.x);
  float sd = rhombusSD(q, B, vec2(0.050, 0.019), ang);
  float fill = 1.0 - smoothstep(-aa, aa, sd);
  float outl = stroke(sd, 1.05 * pxc, aa);

  float twig = 0.0;
  if (twigOn > 0.5) {
    vec2 M = A + dir * (L * 0.56);
    float dt = segDist(q, M, M + vec2(L * 0.33, 0.0));
    twig = 1.0 - smoothstep(0.72 * pxc - aa, 0.72 * pxc + aa, dt);
  }
  float spark = exp(-dot(q - B, q - B) / 0.00042);
  return vec4(stem, outl + fill * 0.26, twig, spark);
}

vec3 snowflakeShape(vec2 p, float px, vec4 params, vec3 colA, vec3 colB, vec3 coreCol) {
  float aa = px;
  float r = length(p);
  if (r > 1.02) return vec3(0.0);
  float pxc = max(px * uDpr, 1e-6);

  // Fold the plane into sixty-degree sectors centred on the six arms and mirror across
  // each arm axis: q.x runs along the arm, q.y is the perpendicular (≥ 0) offset.
  float a = atan(p.y + 1e-7, p.x + 1e-7);
  float sector = PI / 3.0;
  float fa = mod(a + sector * 0.5, sector) - sector * 0.5;
  float af = abs(fa);
  vec2 q = vec2(cos(af), sin(af)) * r;

  float seed = params.y;
  float variant = params.x;
  float rich = step(0.5, mod(variant, 2.0));
  float twigOn = step(1.5, variant);
  float coreOn = params.w;
  float twk = mix(0.74 + 0.26 * sin(uTime * 1.6 + seed * 53.0), 1.0, uReduced);
  vec3 col = vec3(0.0);
  vec3 ice = mix(colB, colA, clamp(0.30 + 0.70 * exp(-r * 1.45), 0.0, 1.0));

  // Three hexagonal rings (vertices on the arms): hub, inner lattice, outer rim.
  float hxHub = 0.8660254 * q.x + 0.5 * q.y - 0.8660254 * 0.205;
  float hxInn = 0.8660254 * q.x + 0.5 * q.y - 0.8660254 * 0.468;
  float hxOut = 0.8660254 * q.x + 0.5 * q.y - 0.8660254 * 0.842;

  // Soft aura + translucent frosted plates (kept light so the line work stays crisp).
  col += ice * (exp(-r * r * 3.0) * 0.040 + (1.0 - smoothstep(-aa, aa, hxOut)) * 0.026);
  col += ice * (1.0 - smoothstep(-aa, aa, hxInn)) * exp(-r * r * 4.5) * 0.024;

  float ringHub = stroke(hxHub, 1.55 * pxc, aa);
  float ringInn = stroke(hxInn, 1.00 * pxc, aa);
  float ringOut = stroke(hxOut, 1.32 * pxc, aa);
  float ringOut2 = stroke(hxOut + 3.2 * pxc, 0.62 * pxc, aa);
  float ringInn2 = stroke(hxInn + 2.6 * pxc, 0.50 * pxc, aa);

  // Main arm shaft (tapers toward the outer rim) and its crystal tip.
  float gate = smoothstep(0.19, 0.245, q.x) * (1.0 - smoothstep(0.795, 0.845, q.x));
  float wShaft = mix(1.45, 0.82, smoothstep(0.20, 0.84, q.x)) * pxc;
  float shaft = (1.0 - smoothstep(wShaft - aa, wShaft + aa, abs(q.y))) * gate;
  float sHotW = 0.50 * pxc;
  float shaftHot = exp(-q.y * q.y / (sHotW * sHotW)) * gate;

  vec2 tipC = vec2(0.888, 0.0);
  float sdTip = rhombusSD(q, tipC, vec2(0.106, 0.050), 0.0);
  float tipIn = 1.0 - smoothstep(-aa, aa, sdTip);
  float tipOut = stroke(sdTip, 1.32 * pxc, aa);
  float tipOut2 = stroke(rhombusSD(q, tipC, vec2(0.050, 0.021), 0.0), 0.62 * pxc, aa);
  float tipHot = exp(-dot(q - vec2(0.945, 0.0), q - vec2(0.945, 0.0)) / 0.00045);

  // Feather branches: three tiers, angled 29° off the arm (mirrored on both sides).
  vec2 bDir = vec2(0.8750, 0.4840);
  vec4 br1 = snowBranch(q, vec2(0.300, 0.0), bDir, 0.215, px, pxc, aa, twigOn);
  vec4 br2 = snowBranch(q, vec2(0.490, 0.0), bDir, 0.155, px, pxc, aa, twigOn);
  vec4 br3 = snowBranch(q, vec2(0.660, 0.0), bDir, 0.100, px, pxc, aa, 0.0);

  // Rhombus beads at the branch anchors (the diamond lattice along each arm).
  float sdB1 = rhombusSD(q, vec2(0.300, 0.0), vec2(0.042, 0.019), 0.0);
  float sdB2 = rhombusSD(q, vec2(0.490, 0.0), vec2(0.035, 0.016), 0.0);
  float sdB3 = rhombusSD(q, vec2(0.660, 0.0), vec2(0.028, 0.013), 0.0);
  float beadOut = stroke(sdB1, 1.0 * pxc, aa) + stroke(sdB2, 0.95 * pxc, aa) + stroke(sdB3, 0.9 * pxc, aa);
  float beadIn = (1.0 - smoothstep(-aa, aa, sdB1)) + (1.0 - smoothstep(-aa, aa, sdB2)) + (1.0 - smoothstep(-aa, aa, sdB3));

  // Diamond lattice cells straddling each sector seam (they complete in the neighbour).
  vec2 latC = vec2(0.575 * 0.8660254, 0.575 * 0.5);
  float sdLat = rhombusSD(q, latC, vec2(0.074, 0.044), PI / 6.0);
  float sdLatIn = rhombusSD(q, latC, vec2(0.074 * 0.46, 0.044 * 0.46), PI / 6.0);
  float latOut = stroke(sdLat, 1.12 * pxc, aa);
  float latIn2 = stroke(sdLatIn, 0.62 * pxc, aa);
  float latFill = 1.0 - smoothstep(-aa, aa, sdLat);
  float latFillIn = 1.0 - smoothstep(-aa, aa, sdLatIn);

  vec2 latC0 = vec2(0.328 * 0.8660254, 0.328 * 0.5);
  float sdLat0 = rhombusSD(q, latC0, vec2(0.046, 0.025), PI / 6.0);
  float lat0Out = stroke(sdLat0, 0.92 * pxc, aa);
  float lat0Fill = 1.0 - smoothstep(-aa, aa, sdLat0);

  // Translucent facets: crystal tip, arm beads, lattice diamonds.
  float tipsFill = tipIn * 0.22;
  float jewelFill = beadIn * 0.24 + latFill * 0.085 + latFillIn * 0.09 + lat0Fill * 0.08 * rich;

  float lineI = ringHub * (1.62 + 0.42 * coreOn)
              + ringInn * 0.78
              + ringOut * 1.28
              + shaft * 1.16
              + beadOut * 1.02
              + tipOut * 1.14
              + latOut * 1.06 * mix(0.80, 1.0, rich)
              + (br1.x * 1.02 + br2.x * 0.97 + br3.x * 0.92)
              + shaftHot * 0.42
              + (br1.w + br2.w + br3.w) * 0.72 * twk;
  float extraI = rich * (ringOut2 * 0.62 + ringInn2 * 0.50 + tipOut2 * 0.60 + latIn2 * 0.62 + lat0Out * 0.86)
               + twigOn * uDetail * (br1.z + br2.z) * 0.78;

  col += ice * ((lineI + extraI) * (0.95 + 0.05 * uDetail) + tipsFill + jewelFill) * twk;
  // Tip jewels read as bright ice-white: outline + translucent fill + hotspot.
  col += vec3(1.0, 0.98, 0.94) * (tipHot * 1.15 + (br1.y + br2.y + br3.y) * 1.02) * twk;

  // Hub jewel: six-petal glow, halo ring, hot centre (gold on the "gold core" flakes).
  vec3 hubCol = mix(ice, coreCol, 0.35 + 0.55 * coreOn);
  float coreHot = exp(-r * r / 0.0013);
  float coreWide = exp(-r * r / 0.012);
  col += hubCol * (coreWide * 0.14 + coreHot * (1.35 + 0.80 * coreOn) * twk);
  col += mix(hubCol, vec3(1.0), 0.35) * stroke(r - 0.078, 0.76 * pxc, aa) * 0.68;
  col += coreCol * pow(max(0.0, cos(6.0 * af)), 26.0) * exp(-r * 14.0) * 0.95 * twk;

  // Frost motes that twinkle on the lattice.
  float speck = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float sa = 0.07 + 0.40 * fract(seed * (6.3 + 3.7 * fi) + 0.29 + 0.41 * fi);
    float sr = 0.33 + 0.46 * fract(seed * (9.1 + 2.3 * fi) + 0.57 + 0.37 * fi);
    vec2 sp = vec2(cos(sa), sin(sa)) * sr;
    vec2 dd = q - sp;
    float tw = mix(0.55 + 0.45 * sin(uTime * (1.9 + fi * 0.7) + seed * 44.0 + fi * 2.1), 1.0, uReduced);
    float dotv = exp(-dot(dd, dd) / 0.00030);
    float crossv = (exp(-abs(dd.x) / (0.75 * pxc)) * exp(-abs(dd.y) / 0.030)
                  + exp(-abs(dd.y) / (0.75 * pxc)) * exp(-abs(dd.x) / 0.030)) * 0.55;
    speck += (dotv + crossv) * tw;
  }
  col += mix(colA, vec3(1.0), 0.35) * speck * (0.35 + 0.65 * uDetail) * 0.9;

  return col;
}

vec3 starShape(vec2 p, float px, vec4 params, vec3 colA, vec3 colB, vec3 coreCol) {
  float aa = px;
  float r = length(p);
  if (r > 1.06) return vec3(0.0);
  float pxc = max(px * uDpr, 1e-6);
  float seed = params.y;
  float variant = params.x;
  float dustOn = step(0.5, mod(variant, 2.0));
  float twk = mix(0.76 + 0.24 * sin(uTime * 1.35 + seed * 53.0), 1.0, uReduced);
  vec3 hi = mix(colA, colB, 0.55);
  vec3 col = vec3(0.0);

  // Warm aura — deeper amber so the badge stays gold instead of bleaching to white.
  col += mix(colA, colB, 0.22) * (exp(-r * r * 3.4) * 0.070 + exp(-r * r * 12.0) * 0.055);

  // Four long cardinal rays + four shorter diagonal rays (a carved sparkle, not a blob).
  vec2 ap = abs(p);
  float thin = 1.05 * pxc;
  float rayH = exp(-ap.y / thin) * pow(max(0.0, 1.0 - ap.x / 0.98), 1.85) * smoothstep(0.14, 0.30, ap.x);
  float rayV = exp(-ap.x / thin) * pow(max(0.0, 1.0 - ap.y / 0.92), 1.85) * smoothstep(0.14, 0.30, ap.y);
  vec2 dg = abs(vec2(p.x + p.y, p.x - p.y) * 0.70710678);
  float rayD = exp(-dg.x / (0.85 * thin)) * pow(max(0.0, 1.0 - dg.y / 0.70), 1.9) * smoothstep(0.14, 0.32, dg.y);
  col += hi * (rayH + rayV + 0.70 * rayD) * 0.80 * twk;

  // Soft five-fold flares emanating from the star points.
  float aFromTop = atan(p.x + 1e-7, p.y + 1e-7);
  float a5 = mod(aFromTop + PI * 0.2, TAU * 0.2) - PI * 0.2;
  float fl = pow(max(0.0, cos(a5 * 5.0)), 34.0);
  fl *= smoothstep(0.48, 0.66, r) * (1.0 - smoothstep(0.80, 1.0, r));
  col += mix(colB, colA, 0.25) * fl * 0.74 * twk;

  // Five-pointed badge: light translucent body, bold gold rim, inner companion + engraved star.
  float sd = starSD(p, 0.60, 0.262);
  float inside = 1.0 - smoothstep(-aa, aa, sd);
  float coreFall = exp(-r * r * 4.4);
  col += mix(colA, colB, 0.08 + 0.55 * coreFall) * inside * (0.060 + 0.16 * coreFall);
  col += mix(colA, colB, 0.18) * stroke(sd, 1.80 * pxc, aa) * 1.72 * twk;
  col += colB * stroke(sd + 4.0 * pxc, 0.70 * pxc, aa) * 0.80 * twk;

  float sd2 = starSD(p, 0.312, 0.138);
  col += colB * stroke(sd2, 0.92 * pxc, aa) * 0.78 * twk;
  col += colA * (1.0 - smoothstep(-aa, aa, sd2)) * (0.045 + 0.09 * exp(-r * r * 14.0));

  float sdC = rhombusSD(p, vec2(0.0), vec2(0.068, 0.041), 0.0);
  col += (1.0 - smoothstep(-aa, aa, sdC)) * mix(colB, vec3(1.0), 0.30) * 0.24;
  col += coreCol * exp(-r * r / 0.0018) * 0.85 * twk;

  // Crystal dot near each point.
  vec2 qq = vec2(sin(a5), cos(a5)) * r;
  float dj = length(qq - vec2(0.0, 0.545));
  col += mix(colB, vec3(1.0), 0.30) * exp(-dj * dj / 0.0011) * 1.00 * twk;

  // A few fine stardust glints drifting around the hero badge.
  if (dustOn > 0.5) {
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float da = seed * 21.0 + fi * 2.25 + 0.6;
      float dr = 0.74 + 0.075 * fi + 0.05 * fract(seed * 5.3);
      vec2 dc = vec2(cos(da), sin(da)) * dr;
      vec2 dd = p - dc;
      float tw = mix(0.50 + 0.50 * sin(uTime * (1.7 + 0.45 * fi) + seed * 40.0 + fi * 2.1), 1.0, uReduced);
      float gl = exp(-abs(dd.x) / (0.8 * pxc)) * exp(-abs(dd.y) / 0.055)
               + exp(-abs(dd.y) / (0.8 * pxc)) * exp(-abs(dd.x) / 0.055);
      float dotv = exp(-dot(dd, dd) / 0.0009);
      col += mix(colB, vec3(1.0), 0.35) * (gl * 0.55 + dotv * 0.80) * tw * (0.4 + 0.6 * uDetail);
    }
  }
  return col;
}

void main() {
  vec2 p = vP;
  float px = max(max(fwidth(p.x), fwidth(p.y)), 1e-7);
  vec3 col;
  if (vKind < 0.5) {
    col = snowflakeShape(p, px, vParams, vColor, vAccent, vCore);
  } else {
    col = starShape(p, px, vParams, vColor, vAccent, vCore);
  }
  gl_FragColor = vec4(col * vGain, 1.0);
}
`;

// ─────────────────────────────────────────────────────────────
// GLSL — burst layer (snow crystal / five-point star / four-point glint / flash)
// ─────────────────────────────────────────────────────────────
const BURST_FRAGMENT = /* glsl */ `
uniform float uDim;
uniform float uDpr;

varying vec2 vP;
varying float vKind;
varying vec3 vColor;
varying vec3 vTint;
varying float vAlpha;

${GLSL_COMMON}

vec3 burstSnow(vec2 p, float px, vec3 colA, vec3 colB) {
  float aa = px;
  float r = length(p);
  if (r > 1.02) return vec3(0.0);
  float pxc = max(px * uDpr, 1e-6);
  float a = atan(p.y + 1e-7, p.x + 1e-7);
  float sector = PI / 3.0;
  float fa = mod(a + sector * 0.5, sector) - sector * 0.5;
  vec2 q = vec2(cos(abs(fa)), sin(abs(fa))) * r;

  float gate = smoothstep(0.05, 0.15, q.x) * (1.0 - smoothstep(0.82, 0.93, q.x));
  float shaft = (1.0 - smoothstep(1.05 * pxc - aa, 1.05 * pxc + aa, abs(q.y))) * gate;

  vec2 bd = vec2(0.8750, 0.4840);
  vec2 A1 = vec2(0.40, 0.0);
  vec2 B1 = A1 + bd * 0.28;
  float b1 = 1.0 - smoothstep(0.92 * pxc - aa, 0.92 * pxc + aa, segDist(q, A1, B1));
  vec2 A2 = vec2(0.64, 0.0);
  vec2 B2 = A2 + bd * 0.17;
  float b2 = 1.0 - smoothstep(0.78 * pxc - aa, 0.78 * pxc + aa, segDist(q, A2, B2));

  float hx = 0.8660254 * q.x + 0.5 * q.y - 0.8660254 * 0.285;
  float ring = stroke(hx, 0.78 * pxc, aa);
  float sd = rhombusSD(q, vec2(0.0), vec2(0.11, 0.06), 0.0);
  float gem = (1.0 - smoothstep(-aa, aa, sd)) * 0.8;
  float tip = exp(-dot(q - vec2(0.945, 0.0), q - vec2(0.945, 0.0)) / 0.006);

  vec3 ice = mix(colB, colA, 0.55);
  vec3 col = ice * (shaft * 1.15 + (b1 + b2) * 0.95 + ring * 0.60 + gem);
  col += colA * (tip * 1.10 + exp(-r * r * 4.0) * 0.14);
  return col;
}

vec3 burstStar(vec2 p, float px, vec3 colA, vec3 colB) {
  float aa = px;
  float r = length(p);
  float sd = starSD(p, 0.66, 0.30);
  float inside = 1.0 - smoothstep(-aa, aa, sd);
  float core = exp(-r * r * 5.0);
  vec3 col = mix(colA, colB, 0.25 + 0.65 * core) * inside * (0.50 + 0.95 * core);
  col += mix(colB, vec3(1.0), 0.35) * stroke(sd, 1.05 * px, aa) * 0.9;
  col += colA * (exp(-r * r * 2.6) * 0.17 + exp(-r * r * 32.0) * 0.95);
  return col;
}

vec3 burstGlint(vec2 p, float px, vec3 colA, vec3 colB) {
  float r = length(p);
  float pxc = max(px * uDpr, 1e-6);
  float g = glint4(p, 1.0 * pxc, 0.33);
  float core = exp(-r * r * 46.0);
  float halo = exp(-r * r * 5.5);
  return mix(colA, colB, 0.55) * (g * 0.86 + halo * 0.22) + mix(colA, vec3(1.0), 0.55) * core * 0.9;
}

vec3 burstFlash(vec2 p, vec3 colA, vec3 colB) {
  float r2 = dot(p, p);
  return colA * (exp(-r2 * 9.0) * 0.60 + exp(-r2 * 40.0) * 0.45) + mix(colB, vec3(1.0), 0.5) * exp(-r2 * 170.0) * 0.40;
}

void main() {
  vec2 p = vP;
  float px = max(max(fwidth(p.x), fwidth(p.y)), 1e-7);
  vec3 col;
  if (vKind < 0.5) {
    col = burstSnow(p, px, vColor, vTint);
  } else if (vKind < 1.5) {
    col = burstStar(p, px, vColor, vTint);
  } else if (vKind < 2.5) {
    col = burstGlint(p, px, vColor, vTint);
  } else {
    col = burstFlash(p, vColor, vTint);
  }
  gl_FragColor = vec4(col * vAlpha, 1.0);
}
`;

// Burst vertex shader: hand-written trajectory, shared varyings with BURST_FRAGMENT
// (vAlpha carries alpha × HDR intensity).
const BURST_VERTEX = /* glsl */ `
attribute vec2 aOrigin;
attribute vec4 aPath;
attribute vec4 aTiming;
attribute vec4 aMisc;
attribute vec2 aShape;
attribute vec3 aColor;
attribute vec3 aTint;

uniform float uTime;
uniform float uBurstAge;
uniform float uDim;
uniform float uHalf;
uniform vec2 uCenter;
uniform vec2 uOrigin;     // burst origin offset from the frame centre, half-height units

varying vec2 vP;
varying float vKind;
varying vec3 vColor;
varying vec3 vTint;
varying float vAlpha;

const float TAU = 6.283185307179586;

void main() {
  vP = position.xy;
  float kind = aShape.y;
  float life = max(aTiming.x, 1e-3);
  float k = clamp(uBurstAge / life, 0.0, 1.0);
  float alive = step(0.0, uBurstAge) * step(uBurstAge, life);

  vKind = kind;
  vColor = aColor;
  vTint = aTint;
  vAlpha = 0.0;

  if (alive < 0.5) {
    gl_Position = vec4(3.0, 3.0, 3.0, 1.0);
    return;
  }

  float R = aPath.x;
  float swirl = aPath.y;
  float fall = aPath.z;
  float flut = aPath.w;

  float ease = 1.0 - pow(1.0 - k, aTiming.y);       // fast outward sweep, then coasts
  float spinEase = 1.0 - pow(1.0 - k, 1.55);

  float r0 = length(aOrigin);
  vec2 dir0 = r0 > 1e-4 ? aOrigin / r0 : vec2(1.0, 0.0);
  float ang = atan(dir0.y, dir0.x) + swirl * spinEase;
  float rad = r0 + R * ease;
  vec2 pos = uOrigin + vec2(cos(ang), sin(ang)) * rad;
  pos.y -= fall * pow(k, 1.7);

  float ph = aMisc.x * TAU;
  pos += vec2(sin(k * 8.0 + ph), cos(k * 6.3 + ph * 1.3)) * flut * k;

  float isFlash = step(2.5, kind);
  float fadeIn = mix(smoothstep(0.0, 0.075, k), smoothstep(0.0, 0.10, k), isFlash);
  float fadeOut = mix(1.0 - smoothstep(0.52, 1.0, k), 1.0 - smoothstep(0.12, 1.0, k), isFlash);
  float twk = 0.82 + 0.18 * sin(uTime * (1.4 + aMisc.w * 2.2) + ph * 3.0);
  twk = mix(twk, 1.0, isFlash);
  float env = fadeIn * fadeOut * twk;
  vAlpha = env * aMisc.y * uDim;

  float rot = aTiming.z + aTiming.w * uBurstAge * (1.0 - 0.35 * k);
  float size = aShape.x * mix(0.72 + 0.28 * ease, 0.55 + 0.65 * ease, isFlash);
  vec2 q = position.xy;
  float isGlint = step(1.5, kind) * (1.0 - isFlash);
  q.y *= 1.0 + isGlint * aMisc.z * (1.0 - smoothstep(0.0, 0.5, k));

  float c = cos(rot);
  float s = sin(rot);
  vec2 rp = vec2(c * q.x - s * q.y, s * q.x + c * q.y) * size;
  vec2 world = uCenter + (pos + rp) * uHalf;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 0.0, 1.0);
}
`;

// ─────────────────────────────────────────────────────────────
// Factory
// ─────────────────────────────────────────────────────────────
const EMPTY_OPTIONS = Object.freeze({});

/**
 * Create the star-snow sky layer. The caller adds `group` to the app camera (the camera
 * itself must already be in the scene) and drives it from the render loop.
 *
 * @param {{ THREE: object, camera: import("three").Camera, quality?: string, seed?: number|string }} options
 * @returns {{
 *   group: object,
 *   update: (dt: number, time: number, options?: { mix?: number, dim?: number, reduced?: boolean }) => void,
 *   triggerBurst: (options?: { count?: number }) => number,
 *   setQuality: (quality: string) => void,
 *   reset: () => void,
 *   dispose: () => void,
 *   activeCount: number,
 *   quality: string,
 *   burstCount: number,
 *   visibleEmblems: number,
 * }}
 */
export function createStarSnowfall({ THREE, camera, quality = "high", seed = DEFAULT_SEED } = {}) {
  if (
    !THREE ||
    !THREE.InstancedBufferGeometry ||
    !THREE.InstancedBufferAttribute ||
    !THREE.Float32BufferAttribute ||
    !THREE.ShaderMaterial ||
    !THREE.Color ||
    !THREE.Mesh ||
    !THREE.Group
  ) {
    throw new TypeError("createStarSnowfall: pass the Three.js namespace as `THREE`");
  }
  if (!camera || camera.isCamera !== true) {
    throw new TypeError("createStarSnowfall: `camera` must be a Three.js camera");
  }

  let tierName = normalizeQualityName(quality);
  let tier = STARSNOW_QUALITY[tierName];
  const seedValue = normalizeSeed(seed);
  let rng = createRng(seedValue);

  // ── colour helpers (linear working space) ────────────────────────────────
  const colorCache = new Map();
  function lin(hex) {
    let c = colorCache.get(hex);
    if (!c) {
      const col = new THREE.Color(hex);
      c = new Float32Array([col.r, col.g, col.b]);
      colorCache.set(hex, c);
    }
    return c;
  }
  const flakePalLinear = {};
  for (const key of Object.keys(FLAKE_PALETTES)) {
    flakePalLinear[key] = { a: lin(FLAKE_PALETTES[key].a), b: lin(FLAKE_PALETTES[key].b) };
  }
  const starPalLinear = {};
  for (const key of Object.keys(STAR_PALETTES)) {
    starPalLinear[key] = { a: lin(STAR_PALETTES[key].a), b: lin(STAR_PALETTES[key].b) };
  }
  const flakeGoldCore = lin(FLAKE_GOLD_CORE);
  const flakeIceCore = lin(FLAKE_ICE_CORE);
  const snowCols = BURST_SNOW_COLORS.map((p) => ({ a: lin(p[0]), b: lin(p[1]) }));
  const starCols = BURST_STAR_COLORS.map((p) => ({ a: lin(p[0]), b: lin(p[1]) }));
  const glintCols = BURST_GLINT_COLORS.map((p) => ({ a: lin(p[0]), b: lin(p[1]) }));

  // ── pre-build the three layout families (static attributes copied on mode switch) ──
  function prepareMode(modeName) {
    const plans = STARSNOW_LAYOUTS[modeName];
    const kindArr = new Float32Array(EMBLEM_SLOTS);
    const colorArr = new Float32Array(EMBLEM_SLOTS * 3);
    const accentArr = new Float32Array(EMBLEM_SLOTS * 3);
    const coreArr = new Float32Array(EMBLEM_SLOTS * 3);
    const paramsArr = new Float32Array(EMBLEM_SLOTS * 4);
    const slots = new Array(EMBLEM_SLOTS).fill(null);
    for (let i = 0; i < plans.length && i < EMBLEM_SLOTS; i++) {
      const p = plans[i];
      const isFlake = p.kind === 0;
      const pal = isFlake ? flakePalLinear[p.pal] : starPalLinear[p.pal];
      const core = isFlake ? (p.core ? flakeGoldCore : flakeIceCore) : lin(STAR_PALETTES[p.pal].b);
      const j = i * 3;
      kindArr[i] = p.kind;
      colorArr[j] = pal.a[0]; colorArr[j + 1] = pal.a[1]; colorArr[j + 2] = pal.a[2];
      accentArr[j] = pal.b[0]; accentArr[j + 1] = pal.b[1]; accentArr[j + 2] = pal.b[2];
      coreArr[j] = core[0]; coreArr[j + 1] = core[1]; coreArr[j + 2] = core[2];

      // Deterministic per-slot choreography seeded from the factory stream.
      const slotSeed = rng();
      const phU = rng() * TAU;
      const phV = rng() * TAU;
      const wU = 0.22 + rng() * 0.17;
      const wV = 0.19 + rng() * 0.15;
      const rockW = 0.24 + rng() * 0.13;
      const bobMix = rng();
      const pulse = 0.010 + rng() * 0.008;
      const j4 = i * 4;
      paramsArr[j4] = p.variant || 0;
      paramsArr[j4 + 1] = slotSeed;
      paramsArr[j4 + 2] = p.gain != null ? p.gain : 1; // per-emblem gain (quiet lower-side flake)
      paramsArr[j4 + 3] = isFlake ? (p.core ? 1 : 0) : 0;

      slots[i] = {
        kind: p.kind,
        u: p.u,
        v: p.v,
        r: p.r,
        rot: p.rot || 0,
        spin: isFlake ? p.spin || 0 : 0,
        rock: isFlake ? 0 : p.rock || 0.07,
        rockW,
        sway: 0.024 + rng() * 0.018,
        bob: p.bob != null ? p.bob : 0.0042,
        bobMix,
        wU,
        wV,
        phU,
        phV,
        pulse,
      };
    }
    return { slots, kindArr, colorArr, accentArr, coreArr, paramsArr };
  }
  const modes = {
    wide: prepareMode("wide"),
    compact: prepareMode("compact"),
    portrait: prepareMode("portrait"),
  };

  // ── shared quad ───────────────────────────────────────────────────────────
  const quadPos = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
  const quadIndex = [0, 1, 2, 2, 1, 3];

  // ── emblem layer ──────────────────────────────────────────────────────────
  const emblemGeo = new THREE.InstancedBufferGeometry();
  emblemGeo.name = "StarSnowfallEmblemGeometry";
  emblemGeo.setAttribute("position", new THREE.Float32BufferAttribute(quadPos, 3));
  emblemGeo.setIndex(quadIndex);
  emblemGeo.instanceCount = EMBLEM_SLOTS;

  const arrCenter = new Float32Array(EMBLEM_SLOTS * 2);
  const arrRadius = new Float32Array(EMBLEM_SLOTS);
  const arrRotation = new Float32Array(EMBLEM_SLOTS);
  const arrKind = new Float32Array(EMBLEM_SLOTS);
  const arrColor = new Float32Array(EMBLEM_SLOTS * 3);
  const arrAccent = new Float32Array(EMBLEM_SLOTS * 3);
  const arrCore = new Float32Array(EMBLEM_SLOTS * 3);
  const arrParams = new Float32Array(EMBLEM_SLOTS * 4);

  const attrCenter = new THREE.InstancedBufferAttribute(arrCenter, 2).setUsage(THREE.DynamicDrawUsage);
  const attrRadius = new THREE.InstancedBufferAttribute(arrRadius, 1).setUsage(THREE.DynamicDrawUsage);
  const attrRotation = new THREE.InstancedBufferAttribute(arrRotation, 1).setUsage(THREE.DynamicDrawUsage);
  const attrKind = new THREE.InstancedBufferAttribute(arrKind, 1);
  const attrColor = new THREE.InstancedBufferAttribute(arrColor, 3);
  const attrAccent = new THREE.InstancedBufferAttribute(arrAccent, 3);
  const attrCore = new THREE.InstancedBufferAttribute(arrCore, 3);
  const attrParams = new THREE.InstancedBufferAttribute(arrParams, 4);

  emblemGeo.setAttribute("aCenter", attrCenter);
  emblemGeo.setAttribute("aRadius", attrRadius);
  emblemGeo.setAttribute("aRotation", attrRotation);
  emblemGeo.setAttribute("aKind", attrKind);
  emblemGeo.setAttribute("aColor", attrColor);
  emblemGeo.setAttribute("aAccent", attrAccent);
  emblemGeo.setAttribute("aCore", attrCore);
  emblemGeo.setAttribute("aParams", attrParams);

  const emblemUniforms = {
    uTime: { value: 0 },
    uLevel: { value: 0 },
    uDetail: { value: tier.detail },
    uReduced: { value: 0 },
    uDpr: { value: 1 },
  };
  const emblemMaterial = new THREE.ShaderMaterial({
    name: "StarSnowfallEmblemMaterial",
    uniforms: emblemUniforms,
    vertexShader: EMBLEM_VERTEX,
    fragmentShader: EMBLEM_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });

  const emblemMesh = new THREE.Mesh(emblemGeo, emblemMaterial);
  emblemMesh.name = "StarSnowfallEmblems";
  emblemMesh.frustumCulled = false;
  emblemMesh.renderOrder = 4;
  emblemMesh.position.set(0, 0, -STARSNOW_LIMITS.EMBLEM_DEPTH);
  emblemMesh.visible = false;

  // ── burst layer ───────────────────────────────────────────────────────────
  const burstGeo = new THREE.InstancedBufferGeometry();
  burstGeo.name = "StarSnowfallBurstGeometry";
  burstGeo.setAttribute("position", new THREE.Float32BufferAttribute(quadPos, 3));
  burstGeo.setIndex(quadIndex);
  burstGeo.instanceCount = 0;

  const arrOrigin = new Float32Array(BURST_POOL * 2);
  const arrPath = new Float32Array(BURST_POOL * 4);
  const arrTiming = new Float32Array(BURST_POOL * 4);
  const arrMisc = new Float32Array(BURST_POOL * 4);
  const arrShape = new Float32Array(BURST_POOL * 2);
  const arrBColor = new Float32Array(BURST_POOL * 3);
  const arrTint = new Float32Array(BURST_POOL * 3);

  const attrOrigin = new THREE.InstancedBufferAttribute(arrOrigin, 2).setUsage(THREE.DynamicDrawUsage);
  const attrPath = new THREE.InstancedBufferAttribute(arrPath, 4).setUsage(THREE.DynamicDrawUsage);
  const attrTiming = new THREE.InstancedBufferAttribute(arrTiming, 4).setUsage(THREE.DynamicDrawUsage);
  const attrMisc = new THREE.InstancedBufferAttribute(arrMisc, 4).setUsage(THREE.DynamicDrawUsage);
  const attrShape = new THREE.InstancedBufferAttribute(arrShape, 2).setUsage(THREE.DynamicDrawUsage);
  const attrBColor = new THREE.InstancedBufferAttribute(arrBColor, 3).setUsage(THREE.DynamicDrawUsage);
  const attrTint = new THREE.InstancedBufferAttribute(arrTint, 3).setUsage(THREE.DynamicDrawUsage);

  burstGeo.setAttribute("aOrigin", attrOrigin);
  burstGeo.setAttribute("aPath", attrPath);
  burstGeo.setAttribute("aTiming", attrTiming);
  burstGeo.setAttribute("aMisc", attrMisc);
  burstGeo.setAttribute("aShape", attrShape);
  burstGeo.setAttribute("aColor", attrBColor);
  burstGeo.setAttribute("aTint", attrTint);

  const burstUniforms = {
    uTime: { value: 0 },
    uBurstAge: { value: 0 },
    uDim: { value: 1 },
    uHalf: { value: 1 },
    uCenter: { value: new THREE.Vector2(0, 0) },
    uOrigin: { value: new THREE.Vector2(0, 0) },
    uDpr: { value: 1 },
  };
  const burstMaterial = new THREE.ShaderMaterial({
    name: "StarSnowfallBurstMaterial",
    uniforms: burstUniforms,
    vertexShader: BURST_VERTEX,
    fragmentShader: BURST_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });

  const burstMesh = new THREE.Mesh(burstGeo, burstMaterial);
  burstMesh.name = "StarSnowfallBurst";
  burstMesh.frustumCulled = false;
  burstMesh.renderOrder = 5;
  burstMesh.position.set(0, 0, -STARSNOW_LIMITS.BURST_DEPTH);
  burstMesh.visible = false;

  const group = new THREE.Group();
  group.name = "StarSnowfall";
  group.add(emblemMesh);
  group.add(burstMesh);

  // ── runtime state ─────────────────────────────────────────────────────────
  let disposed = false;
  let currentMode = "";
  let currentData = null;
  let visibleEmblems = 0;

  // scrub the emblem statics once so the attributes exist even before the first layout switch
  arrKind.fill(0);
  for (let i = 0; i < EMBLEM_SLOTS; i++) arrRadius[i] = 0;

  // burst slots: parallel plain-object view over the attribute arrays (no per-frame alloc)
  const burstSlots = new Array(BURST_POOL);
  for (let i = 0; i < BURST_POOL; i++) burstSlots[i] = { life: 0, kind: 0 };

  let burstAge = 0;
  let burstRunning = false;
  let emitted = 0; // particle count, excluding the opening flash (slot 0)
  let activeCount = 0;
  let burstMaxLife = 0;
  let lastReduced = false;
  let burstOriginX = 0; // height units, relative to the frame centre
  let burstOriginY = 0.03;

  // frustum scratch (reused every frame)
  const fr = { valid: false, xL: 0, xR: 1, yBot: 0, yTop: 1, wX: 1, hY: 1, aspect: 1.6, cx: 0, cy: 0, halfH: 1 };

  function readDpr() {
    const d = typeof globalThis !== "undefined" && typeof globalThis.devicePixelRatio === "number"
      ? globalThis.devicePixelRatio
      : 1;
    return Number.isFinite(d) ? clamp(d, 1, 3) : 1;
  }

  // Unproject the four NDC corners of clip z = 0.5 → camera-space frame corners at view
  // depth 1 (fov, aspect, zoom and setViewOffset all included). Same derivation as the
  // meteor layer; the centre (cx, cy) absorbs any view offset.
  function readFrustum() {
    const e = camera.projectionMatrixInverse && camera.projectionMatrixInverse.elements;
    if (!e || e.length < 16) {
      fr.valid = false;
      return false;
    }
    let px, py, pz;
    let xA, yA, xB, yB, xC, yC, xD, yD;
    px = -e[0] - e[4] + 0.5 * e[8] + e[12];
    py = -e[1] - e[5] + 0.5 * e[9] + e[13];
    pz = -e[2] - e[6] + 0.5 * e[10] + e[14];
    xA = -px / pz; yA = -py / pz;
    px = e[0] - e[4] + 0.5 * e[8] + e[12];
    py = e[1] - e[5] + 0.5 * e[9] + e[13];
    pz = e[2] - e[6] + 0.5 * e[10] + e[14];
    xB = -px / pz; yB = -py / pz;
    px = -e[0] + e[4] + 0.5 * e[8] + e[12];
    py = -e[1] + e[5] + 0.5 * e[9] + e[13];
    pz = -e[2] + e[6] + 0.5 * e[10] + e[14];
    xC = -px / pz; yC = -py / pz;
    px = e[0] + e[4] + 0.5 * e[8] + e[12];
    py = e[1] + e[5] + 0.5 * e[9] + e[13];
    pz = e[2] + e[6] + 0.5 * e[10] + e[14];
    xD = -px / pz; yD = -py / pz;

    const xL = Math.min(xA, xB, xC, xD);
    const xR = Math.max(xA, xB, xC, xD);
    const yBot = Math.min(yA, yB, yC, yD);
    const yTop = Math.max(yA, yB, yC, yD);
    const wX = xR - xL;
    const hY = yTop - yBot;
    if (!(wX > 1e-6 && hY > 1e-6 && Number.isFinite(wX) && Number.isFinite(hY))) {
      fr.valid = false;
      return false;
    }
    fr.valid = true;
    fr.xL = xL;
    fr.xR = xR;
    fr.yBot = yBot;
    fr.yTop = yTop;
    fr.wX = wX;
    fr.hY = hY;
    fr.aspect = clamp(wX / hY, 0.2, 6);
    fr.cx = (xL + xR) * 0.5;
    fr.cy = (yBot + yTop) * 0.5;
    fr.halfH = hY * 0.5;
    return true;
  }

  function applyMode(modeName) {
    const data = modes[modeName];
    if (!data || data === currentData) return;
    currentMode = modeName;
    currentData = data;
    arrKind.set(data.kindArr);
    arrColor.set(data.colorArr);
    arrAccent.set(data.accentArr);
    arrCore.set(data.coreArr);
    arrParams.set(data.paramsArr);
    attrKind.needsUpdate = true;
    attrColor.needsUpdate = true;
    attrAccent.needsUpdate = true;
    attrCore.needsUpdate = true;
    attrParams.needsUpdate = true;
  }

  function writeEmblemDynamics(data, time, reduced) {
    const slots = data.slots;
    const D = STARSNOW_LIMITS.EMBLEM_DEPTH;
    const f = fr;
    let count = 0;
    for (let i = 0; i < EMBLEM_SLOTS; i++) {
      const s = slots[i];
      const j2 = i * 2;
      if (!s) {
        arrCenter[j2] = 0;
        arrCenter[j2 + 1] = 0;
        arrRadius[i] = 0;
        arrRotation[i] = 0;
        continue;
      }
      let rad = s.r;
      let rot = s.rot;
      let du = 0;
      let dv = 0;
      if (!reduced) {
        rad *= 1 + s.pulse * Math.sin(time * (0.42 + s.wU) + s.phV);
        if (s.kind === 0) {
          rot += s.spin * time + s.sway * Math.sin(time * s.wU * 0.8 + s.phU);
        } else {
          rot += s.rock * Math.sin(time * s.rockW + s.phV);
        }
        du = s.bob * (0.72 + 0.28 * s.bobMix) * Math.sin(time * s.wU + s.phU);
        dv = s.bob * (0.72 + 0.28 * (1 - s.bobMix)) * Math.cos(time * s.wV + s.phV);
      }
      const b = s.r + 0.008; // keep the drifting breathing inside the frame
      let u = s.u + du / f.aspect;
      const uLo = b / f.aspect + 0.012;
      const uHi = 1 - b / f.aspect - 0.012;
      if (u < uLo) u = uLo;
      else if (u > uHi) u = uHi;
      const v = s.v + dv;
      const hw = rad * f.hY * D;
      arrCenter[j2] = D * (f.xL + u * f.wX);
      arrCenter[j2 + 1] = D * (f.yBot + (1 - v) * f.hY);
      arrRadius[i] = hw;
      arrRotation[i] = rot;
      count += 1;
    }
    visibleEmblems = count;
    attrCenter.needsUpdate = true;
    attrRadius.needsUpdate = true;
    attrRotation.needsUpdate = true;
  }

  // ── burst emission (only runs on triggerBurst: pooled buffers rewritten in place) ──
  const burstScratch = { aspect: 1.6, sx: 0, sy: 0, ox: 0 };

  function writeBurstUniforms() {
    const D = STARSNOW_LIMITS.BURST_DEPTH;
    burstUniforms.uHalf.value = D * fr.halfH;
    burstUniforms.uCenter.value.set(D * fr.cx, D * fr.cy);
    burstUniforms.uOrigin.value.set(burstOriginX, burstOriginY);
  }

  function endBurst() {
    burstRunning = false;
    emitted = 0;
    activeCount = 0;
    burstMaxLife = 0;
    burstGeo.instanceCount = 0;
    burstMesh.visible = false;
  }

  function recountBurst() {
    let alive = 0;
    for (let i = 1; i <= emitted; i++) {
      if (burstAge < burstSlots[i].life) alive += 1;
    }
    activeCount = alive;
    return alive;
  }

  function emitBurst(count, aspect, reducedNow) {
    burstAge = 0;
    burstRunning = true;
    burstMesh.visible = true;

    // Slot 0: the opening flash (a soft warm bloom big enough to be caught by UnrealBloom).
    {
      arrOrigin[0] = 0; arrOrigin[1] = 0;
      arrPath[0] = 0; arrPath[1] = 0; arrPath[2] = 0; arrPath[3] = 0;
      arrTiming[0] = STARSNOW_LIMITS.FLASH_LIFE; arrTiming[1] = 2; arrTiming[2] = 0; arrTiming[3] = 0;
      arrMisc[0] = 0.3; arrMisc[1] = reducedNow ? 0.45 : 0.80; arrMisc[2] = 0; arrMisc[3] = 0;
      arrShape[0] = 0.46; arrShape[1] = 3;
      arrBColor[0] = 1.0; arrBColor[1] = 0.72; arrBColor[2] = 0.42;
      arrTint[0] = 1.0; arrTint[1] = 0.9; arrTint[2] = 0.75;
    }

    // Where the tree / galaxy core sits on screen. The app shifts the wide view by 5.5 %
    // through setViewOffset, so the world origin appears at u ≈ .555 there.
    const originU = aspect > 1.08 ? 0.555 : 0.5;
    const originV = 0.5;
    const ox = (originU - 0.5) * 2 * aspect;
    const oy = (0.5 - originV) * 2 + 0.028; // a touch above the core, where the tree crown was
    burstOriginX = ox;
    burstOriginY = oy;

    const portrait = aspect < STARSNOW_LIMITS.PORTRAIT_BELOW;
    const rMaxBase = Math.min(1.28, aspect * (portrait ? 0.86 : 0.9));
    const uMin = 0.035;
    const uMax = 0.965;
    const vMin = 0.07;
    const vMax = portrait ? 0.735 : 0.86;
    const titleGuard = !portrait; // wide/compact layouts have the lower-left title block
    const golden = 2.399963229728653;

    for (let i = 1; i <= count; i++) {
      const j2 = i * 2;
      const j4 = i * 4;
      const j3 = i * 3;

      // Low-discrepancy kind selection keeps the snow / star / glint mix balanced in every wave.
      const kindRoll = ((i - 1) * 0.61803398875 + rng() * 0.30 + 0.17) % 1;
      const kind = kindRoll < 0.44 ? 0 : kindRoll < 0.78 ? 1 : 2;

      // Direction: stratified golden-angle spiral, slightly jittered.
      const theta = i * golden + (rng() - 0.5) * 0.55 + seedValue * 0.0001;
      const rStart = 0.010 + Math.pow(rng(), 1.35) * 0.048;
      const startX = Math.cos(theta) * rStart;
      const startY = Math.sin(theta) * rStart;

      let swirl;
      if (rng() < 0.76) swirl = 0.26 + rng() * 0.72;
      else swirl = -(0.16 + rng() * 0.38);
      // The lower-left quadrant holds the calligraphy title on wide screens, so bend the
      // final swirl direction out of it (up-left / down / right) before fitting the reach.
      if (titleGuard) {
        const finalAngle = theta + swirl;
        if (Math.cos(finalAngle) < -0.05 && Math.sin(finalAngle) < -0.05) swirl += 1.35;
      }
      const fall = 0.012 + rng() * 0.058;
      const flut = 0.004 + rng() * 0.010;
      let R = rMaxBase * (0.10 + 0.90 * Math.pow(rng(), 0.62));

      // Fit the landing point inside the frame and outside the title / toolbar / top UI.
      // Scaling the radial reach keeps the spiral; six passes are plenty for this geometry.
      let fitBad = true;
      for (let pass = 0; pass < 6; pass++) {
        const ex = ox + startX + R * Math.cos(theta + swirl);
        const ey = oy + startY + R * Math.sin(theta + swirl) - fall;
        const ue = 0.5 + ex / (2 * aspect);
        const ve = 0.5 - ey / 2;
        let bad = ue < uMin || ue > uMax || ve < vMin || ve > vMax;
        if (!bad && titleGuard && ue < 0.465 && ve > 0.56) bad = true;
        fitBad = bad;
        if (!bad) break;
        R *= 0.82;
        if (R < 0.06) break;
      }
      if (fitBad) R = 0.04; // collapsed into the core: always inside the frame and clear of UI

      const life = Math.min(STARSNOW_LIMITS.BURST_MAX_LIFE, 1.06 + rng() * 0.60 + 0.14 * (R / rMaxBase) + (kind === 0 ? 0.04 : 0));
      const easePow = 2.05 + rng() * 0.72;
      const spin0 = (rng() * 2 - 1) * Math.PI;
      const spinRate = kind === 0
        ? (rng() * 2 - 1) * (0.65 + rng() * 0.9)
        : kind === 1
          ? (rng() * 2 - 1) * (0.5 + rng() * 0.7)
          : (rng() * 2 - 1) * 0.65;
      const phase = rng();
      const twinkleFreq = 0.6 + rng() * 1.3;

      let size;
      let intensity;
      let stretch = 0;
      let cols;
      if (kind === 0) {
        size = 0.0085 + rng() * 0.0100 + (rng() < 0.06 ? 0.0075 : 0);
        intensity = 1.28 + rng() * 0.62;
        cols = snowCols[Math.floor(rng() * snowCols.length) % snowCols.length];
      } else if (kind === 1) {
        size = 0.0082 + rng() * 0.0105 + (rng() < 0.08 ? 0.0080 : 0);
        intensity = 1.58 + rng() * 0.82;
        cols = starCols[Math.floor(rng() * starCols.length) % starCols.length];
      } else {
        size = 0.0085 + rng() * 0.0110 + (rng() < 0.06 ? 0.0075 : 0);
        intensity = 1.48 + rng() * 0.92;
        const gi = rng();
        cols = gi < 0.32 ? glintCols[0] : gi < 0.56 ? glintCols[1] : gi < 0.72 ? glintCols[3] : gi < 0.82 ? glintCols[2] : gi < 0.90 ? glintCols[4] : gi < 0.96 ? glintCols[5] : glintCols[6];
        stretch = 0.55 + rng() * 1.75;
      }
      if (reducedNow) intensity *= 0.86;

      arrOrigin[j2] = startX;
      arrOrigin[j2 + 1] = startY;
      arrPath[j4] = R;
      arrPath[j4 + 1] = swirl;
      arrPath[j4 + 2] = fall;
      arrPath[j4 + 3] = flut;
      arrTiming[j4] = life;
      arrTiming[j4 + 1] = easePow;
      arrTiming[j4 + 2] = spin0;
      arrTiming[j4 + 3] = spinRate;
      arrMisc[j4] = phase;
      arrMisc[j4 + 1] = intensity;
      arrMisc[j4 + 2] = stretch;
      arrMisc[j4 + 3] = twinkleFreq;
      arrShape[j2] = size;
      arrShape[j2 + 1] = kind;
      arrBColor[j3] = cols.a[0]; arrBColor[j3 + 1] = cols.a[1]; arrBColor[j3 + 2] = cols.a[2];
      arrTint[j3] = cols.b[0]; arrTint[j3 + 1] = cols.b[1]; arrTint[j3 + 2] = cols.b[2];

      burstSlots[i].life = life;
      burstSlots[i].kind = kind;
      if (life > burstMaxLife) burstMaxLife = life;
    }
    burstSlots[0].life = STARSNOW_LIMITS.FLASH_LIFE;
    burstSlots[0].kind = 3;
    if (burstMaxLife < STARSNOW_LIMITS.FLASH_LIFE) burstMaxLife = STARSNOW_LIMITS.FLASH_LIFE;

    emitted = count;
    activeCount = count;
    burstGeo.instanceCount = count + 1;

    attrOrigin.needsUpdate = true;
    attrPath.needsUpdate = true;
    attrTiming.needsUpdate = true;
    attrMisc.needsUpdate = true;
    attrShape.needsUpdate = true;
    attrBColor.needsUpdate = true;
    attrTint.needsUpdate = true;
  }

  /** Trigger one burst wave. `count` is a particle multiplier (default 1), capped per tier. */
  function triggerBurst(options) {
    if (disposed) return 0;
    const opt = options && typeof options === "object" ? options : EMPTY_OPTIONS;
    const raw = opt.count === undefined ? 1 : Number(opt.count);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    if (!readFrustum()) {
      // Still deterministic if the camera has not been rendered yet: fall back to its aspect.
      const a = Number.isFinite(camera.aspect) && camera.aspect > 0 ? camera.aspect : 1.6;
      fr.valid = true;
      fr.aspect = a;
      fr.xL = -a * 0.5; fr.xR = a * 0.5; fr.yBot = -0.5; fr.yTop = 0.5;
      fr.wX = a; fr.hY = 1; fr.cx = 0; fr.cy = 0; fr.halfH = 0.5;
    }
    const base = lastReduced ? tier.reducedBurst : tier.burst;
    const count = clamp(Math.round(base * clamp(raw, 0.25, 1.5)), 1, Math.min(tier.burst, BURST_POOL - 1));
    emitBurst(count, fr.aspect, lastReduced);
    writeBurstUniforms();
    burstUniforms.uBurstAge.value = 0;
    return count;
  }

  /** Change the quality tier; an in-flight burst is trimmed to the new particle ceiling. */
  function setQuality(q) {
    const name = normalizeQualityName(q);
    if (name === tierName) return;
    tierName = name;
    tier = STARSNOW_QUALITY[name];
    emblemUniforms.uDetail.value = tier.detail;
    if (burstRunning && emitted > tier.burst) {
      const limit = tier.burst;
      for (let i = limit + 1; i <= emitted; i++) burstSlots[i].life = 0;
      emitted = limit;
      burstGeo.instanceCount = emitted + 1;
      recountBurst();
    }
  }

  /** Clear the active burst, rewind the seeded stream and hide the burst layer. */
  function reset() {
    if (disposed) return;
    rng = createRng(seedValue);
    for (let i = 0; i < BURST_POOL; i++) {
      burstSlots[i].life = 0;
      burstSlots[i].kind = 0;
    }
    burstAge = 0;
    burstUniforms.uBurstAge.value = 0;
    endBurst();
    burstSlots[0].life = 0;
  }

  /**
   * Advance the layer. Call once per rendered frame.
   * @param {number} dt seconds since the previous frame (clamped to 0.1)
   * @param {number} time app clock in seconds (drives drift, spin, twinkle)
   * @param {{ mix?: number, dim?: number, reduced?: boolean }} [options]
   *   mix     tree→galaxy blend (0..1): emblems fade in across .28 → .75 and out below .28
   *   dim     photo-focus attenuation (0..1), applied to both emblems and the burst
   *   reduced prefers-reduced-motion: emblems freeze in place, bursts get a small handful
   */
  function update(dt, time, options) {
    if (disposed) return;
    let step = Number(dt);
    if (!Number.isFinite(step) || step < 0) step = 0;
    if (step > STARSNOW_LIMITS.MAX_STEP) step = STARSNOW_LIMITS.MAX_STEP;

    let t = Number(time);
    if (!Number.isFinite(t)) t = 0;

    const opt = options && typeof options === "object" ? options : EMPTY_OPTIONS;
    const mixRaw = Number(opt.mix);
    const mix = Number.isFinite(mixRaw) ? clamp(mixRaw, 0, 1) : 0;
    const dimRaw = Number(opt.dim);
    const dim = Number.isFinite(dimRaw) ? clamp(dimRaw, 0, 1) : 1;
    const reduced = !!opt.reduced;
    lastReduced = reduced;

    const dpr = readDpr();
    emblemUniforms.uTime.value = t;
    emblemUniforms.uReduced.value = reduced ? 1 : 0;
    emblemUniforms.uDetail.value = tier.detail;
    emblemUniforms.uDpr.value = dpr;

    const level = emblemFade(mix) * dim;
    emblemUniforms.uLevel.value = level;

    // Burst ageing runs regardless of mix (the caller may fire it just before the blend).
    if (burstRunning) {
      burstAge += step;
      recountBurst();
      if (burstAge >= burstMaxLife) endBurst();
    }

    const ok = readFrustum();
    if (!ok) {
      emblemMesh.visible = false;
      burstMesh.visible = false;
      return;
    }

    const modeName = layoutModeForAspect(fr.aspect);
    if (modeName !== currentMode || !currentData) applyMode(modeName);

    if (level > 0.002) {
      writeEmblemDynamics(currentData, t, reduced);
      emblemMesh.visible = true;
    } else {
      emblemMesh.visible = false;
    }

    if (burstRunning) {
      burstUniforms.uTime.value = t;
      burstUniforms.uBurstAge.value = burstAge;
      burstUniforms.uDim.value = dim;
      burstUniforms.uDpr.value = dpr;
      writeBurstUniforms();
      burstMesh.visible = activeCount > 0 || burstAge < STARSNOW_LIMITS.FLASH_LIFE;
    } else {
      burstMesh.visible = false;
    }
  }

  /** Release GPU geometry/material and detach from the camera. Safe to call twice. */
  function dispose() {
    if (disposed) return;
    disposed = true;
    emblemMesh.visible = false;
    burstMesh.visible = false;
    group.remove(emblemMesh);
    group.remove(burstMesh);
    if (group.parent) group.removeFromParent();
    emblemGeo.dispose();
    burstGeo.dispose();
    emblemMaterial.dispose();
    burstMaterial.dispose();
    burstRunning = false;
    emitted = 0;
    activeCount = 0;
    visibleEmblems = 0;
    colorCache.clear();
  }

  // Prime the static arrays for the widest layout so a read before the first update is sane.
  applyMode("wide");

  return {
    group,
    update,
    triggerBurst,
    setQuality,
    reset,
    dispose,
    get activeCount() { return activeCount; },
    // read-only diagnostics for QA / integration (not part of the moving API)
    get quality() { return tierName; },
    get burstCount() { return emitted; },
    get visibleEmblems() { return emblemMesh.visible ? visibleEmblems : 0; },
  };
}
