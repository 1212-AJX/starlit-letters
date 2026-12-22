// ─────────────────────────────────────────────────────────────────────────────
// 星愿来信 · 冷杉枝羽场（fir-boughs）
//
// A deterministic, renderer-agnostic point-field generator for the layered fir
// boughs that give the main tree real branch structure. This module is pure
// data: no THREE.js, no DOM, no timers, no per-frame allocation and no mutation
// of caller-owned options. It writes directly into typed arrays that can be
// appended to the existing particle BufferGeometry / shader.
//
// Anatomy of one whorl (tiers × branches, bottom → top):
//   • a gently lifted, outward-arcing primary bough that droops toward its tip;
//   • alternating pinnate sprays (side twigs) that grow longer / lusher toward
//     the outer bough, each carrying a curved rachis and flared needle tips;
//   • a three-pronged terminal fork forming the readable feathered silhouette;
//   • a restrained deep-green under-fill tied to the boughs (never a volume cloud);
//   • a separate six-shoot spire that closes the cone beneath the star.
//
// Colour is authored as a linear-light ramp: abyssal evergreen cores → forest
// emerald → jade / frost-green tips, with sparse ice rime on upward outer tips
// and rarer candle-gold / champagne glints near the extremities.
// ─────────────────────────────────────────────────────────────────────────────

const TAU = Math.PI * 2;
const PHYLLOTAXIS = Math.PI * (3 - Math.sqrt(5));
const CONE_EXP = 0.94;
const ENVELOPE_SCALE = 1.02;
const CROWN_SHARE = 0.015;
const CROWN_SHOOTS = 6;

const TREE_DEFAULTS = Object.freeze({
  base: -5,
  height: 11.2,
  radius: 4.28,
  tiers: 9,
  branches: 14,
});

const QUALITY_BUDGETS = Object.freeze({
  high: 30000,
  balanced: 16000,
  low: 7200,
});

// The green ramp runs from blue-shadowed evergreen to cool mint. "teal*" entries
// mirror the ramp at the same darkness/lightness for a subtle cool-hue minority.
const PINE_KEYS = Object.freeze([
  "shadow", "ink", "fir", "spruce", "forest", "pine",
  "emerald", "jade", "fern", "glow", "mint",
]);
const TEAL_KEYS = Object.freeze([
  "tealDeep", "tealInk", "tealFir", "tealPine", "tealForest", "tealMid",
  "tealEmerald", "tealJade", "tealFern", "tealGlow", "tealMint",
]);
const FROST_KEYS = Object.freeze(["ice", "iceHi", "snow"]);
const GOLD_KEYS = Object.freeze(["gold", "champagne", "amber"]);

const PALETTE_HEX = Object.freeze({
  shadow: "#032b25",
  ink: "#04392f",
  fir: "#06493a",
  spruce: "#075a38",
  forest: "#0a6d4c",
  pine: "#0f8a5c",
  emerald: "#169b58",
  jade: "#20ae70",
  fern: "#36bd88",
  glow: "#5ad98a",
  mint: "#8de2c2",

  tealDeep: "#032a2a",
  tealInk: "#043b3a",
  tealFir: "#064b47",
  tealPine: "#075b54",
  tealForest: "#096b61",
  tealMid: "#0e8373",
  tealEmerald: "#159a82",
  tealJade: "#23b297",
  tealFern: "#3fc6ab",
  tealGlow: "#6ed6c0",
  tealMint: "#9be6d6",

  ice: "#b7d9f5",
  iceHi: "#d9efff",
  snow: "#f3f8ff",
  gold: "#ffd69b",
  champagne: "#ffe7b6",
  amber: "#ffb96c",
});

/**
 * Convert a CSS sRGB hex colour (#rrggbb) to linear-light RGB (the working
 * colour space of Three.js vertex colours and the main particle shader).
 * Writes into optional `out` and returns it.
 */
export function srgbHexToLinear(hex, out = [0, 0, 0]) {
  if (typeof hex !== "string") throw new TypeError("srgbHexToLinear expects a #rrggbb string");
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) throw new Error(`Invalid sRGB hex colour: ${hex}`);
  const value = Number.parseInt(clean, 16);
  for (let i = 0; i < 3; i++) {
    const channel = ((value >> (16 - i * 8)) & 255) / 255;
    out[i] = channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
  }
  return out;
}

function linearRamp(keys, palette) {
  return Object.freeze(keys.map((key) => {
    const rgb = srgbHexToLinear(palette[key]);
    return Object.freeze([rgb[0], rgb[1], rgb[2]]);
  }));
}

const PINE_RGB = linearRamp(PINE_KEYS, PALETTE_HEX);
const TEAL_RGB = linearRamp(TEAL_KEYS, PALETTE_HEX);
const FROST_RGB = linearRamp(FROST_KEYS, PALETTE_HEX);
const GOLD_RGB = linearRamp(GOLD_KEYS, PALETTE_HEX);

const SPEC_SHARES = Object.freeze({ spine: 0.13, pinna: 0.62, fork: 0.19, fill: 0.06 });

/**
 * Public, frozen design contract. `quality` holds the three particle budgets;
 * `palette` holds the authored sRGB hexes (converted internally to linear RGB).
 */
export const BOUGH_SPEC = Object.freeze({
  name: "fir-bough-field",
  version: 1,
  seed: 20261225,
  tree: TREE_DEFAULTS,
  quality: QUALITY_BUDGETS,
  coneExp: CONE_EXP,
  envelopeScale: ENVELOPE_SCALE,
  crownShare: CROWN_SHARE,
  crownShoots: CROWN_SHOOTS,
  shares: SPEC_SHARES,
  palette: PALETTE_HEX,
});

// ─────────────────────────────────────────────────────────────────────────────
// Public scalar helpers
// ─────────────────────────────────────────────────────────────────────────────

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;

function smooth01(x) {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

/**
 * Normalise a quality selector to "high" | "balanced" | "low".
 * Accepts the usual aliases; numeric values map by particle budget. Unknown
 * values fall back to "high", matching the other art layers in the project.
 */
export function normalizeBoughQuality(q) {
  if (typeof q === "number" && Number.isFinite(q)) {
    if (q >= 22000) return "high";
    if (q >= 10000) return "balanced";
    return "low";
  }
  const s = String(q == null ? "" : q).trim().toLowerCase();
  if (s === "low" || s === "lite" || s === "minimal" || s === "0") return "low";
  if (s === "balanced" || s === "medium" || s === "mid" || s === "1") return "balanced";
  return "high";
}

/** Particle budget (30 000 / 16 000 / 7 200) for a named quality tier. */
export function boughCountForTier(tier) {
  return QUALITY_BUDGETS[normalizeBoughQuality(tier)];
}

/** Descriptive alias of `boughCountForTier`. */
export const boughCountForQuality = boughCountForTier;

/**
 * Existing tree cone envelope: R(v) = radius · max(0, 1 − v)^0.94.
 * `v` is normalised height above `tree.base`; no clearance is added here.
 */
export function boughEnvelopeRadius(v, tree = TREE_DEFAULTS) {
  const radius = tree && Number.isFinite(Number(tree.radius))
    ? Math.max(0, Number(tree.radius))
    : TREE_DEFAULTS.radius;
  const u = Number.isFinite(v) ? clamp01(v) : 0;
  return radius * Math.pow(1 - u, CONE_EXP);
}

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic PRNG & allocation helpers
// ─────────────────────────────────────────────────────────────────────────────

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable 32-bit stream derivation from the caller seed + three coordinates. */
function mixSeed(seed, a, b, c) {
  let h = (seed >>> 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (a + 0x7f4a7c15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h ^ (b + 0x165667b1), 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h ^ (c + 0x27d4eb2f), 0x27d4eb2f);
  h ^= h >>> 15;
  return h >>> 0;
}

function normalizeTree(tree) {
  const src = tree && typeof tree === "object" ? tree : {};
  const fin = (key, min, fallback) => {
    if (src[key] === null || src[key] === undefined) return fallback;
    const v = Number(src[key]);
    return Number.isFinite(v) ? Math.max(min, v) : fallback;
  };
  const base = (src.base === null || src.base === undefined) ? NaN : Number(src.base);
  const out = {
    base: Number.isFinite(base) ? base : TREE_DEFAULTS.base,
    height: fin("height", 0.5, TREE_DEFAULTS.height),
    radius: fin("radius", 0.1, TREE_DEFAULTS.radius),
    tiers: Math.round(clamp(fin("tiers", 1, TREE_DEFAULTS.tiers), 1, 24)),
    branches: Math.round(clamp(fin("branches", 1, TREE_DEFAULTS.branches), 1, 48)),
  };
  return out;
}

/**
 * Exact integer apportionment (largest-remainder method). With `minEach > 0`
 * every entry receives that many particles first when the budget allows, so
 * low quality thins each twig instead of deleting whole limbs.
 */
function allocateExact(total, weights, minEach = 0) {
  const n = weights.length;
  const out = new Array(n).fill(0);
  total = Math.max(0, Math.floor(Number.isFinite(total) ? total : 0));
  if (total === 0 || n === 0) return out;

  let budget = total;
  if (minEach > 0 && budget >= minEach * n) {
    out.fill(minEach);
    budget -= minEach * n;
  }
  if (budget === 0) return out;

  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.max(0, Number(weights[i]) || 0);
  if (!(sum > 0)) {
    for (let i = 0; i < budget; i++) out[i % n] += 1;
    return out;
  }

  const remainders = new Array(n);
  let used = 0;
  for (let i = 0; i < n; i++) {
    const exact = budget * Math.max(0, Number(weights[i]) || 0) / sum;
    const base = Math.floor(exact);
    out[i] += base;
    used += base;
    remainders[i] = [exact - base, i];
  }
  remainders.sort((a, b) => (b[0] - a[0]) || (a[1] - b[1]));
  let left = budget - used;
  for (let j = 0; left > 0; j = (j + 1) % n, left--) out[remainders[j][1]] += 1;
  return out;
}

function splitBoughBudget(n) {
  if (n <= 0) return { spine: 0, pinna: 0, fork: 0, fill: 0 };
  if (n === 1) return { spine: 1, pinna: 0, fork: 0, fill: 0 };
  let fill = n >= 32 ? Math.round(n * SPEC_SHARES.fill) : 0;
  let spine = Math.max(1, Math.round(n * SPEC_SHARES.spine));
  let fork = Math.max(1, Math.round(n * SPEC_SHARES.fork));
  let pinna = n - spine - fork - fill;
  if (pinna < 1) {
    fork = Math.min(fork, Math.max(0, n - spine - 1));
    pinna = n - spine - fork - fill;
  }
  if (pinna < 1) {
    fill = 0;
    pinna = n - spine - fork;
  }
  if (pinna < 1) {
    spine = Math.max(1, Math.min(spine, n - 1));
    pinna = n - spine - fork;
  }
  if (pinna < 0) pinna = 0;
  return { spine, pinna, fork, fill };
}

// ─────────────────────────────────────────────────────────────────────────────
// Geometry: spine / pinna / terminal fork / crown shoots
// ─────────────────────────────────────────────────────────────────────────────

/** Fills `out` with the spine frame at arc coordinate `s` (0 at trunk, 1 near tip). */
function spineSample(b, s, out) {
  const ss = s < 0 ? 0 : s;
  const r = b.r0 + (b.spineEnd - b.r0) * ss;
  const lim = Math.min(ss, 1);
  const theta = b.theta0
    + b.twist * Math.pow(ss, 1.25)
    + b.sway * Math.sin(Math.PI * 1.05 * Math.min(ss, 1.06));
  const y = b.y0
    + b.lift * Math.sin(Math.PI * lim) * (1 - 0.2 * lim)
    - b.droop * Math.pow(ss, 1.72);
  const urX = Math.cos(theta);
  const urZ = Math.sin(theta);
  out.r = r;
  out.theta = theta;
  out.urX = urX;
  out.urZ = urZ;
  out.usX = -urZ;
  out.usZ = urX;
  out.x = r * urX;
  out.z = r * urZ;
  out.y = y;
  return out;
}

/** Point on one pinnate spray at parameter `t` (0 at spine, 1 at spray tip). */
function pinnaSample(pin, t, out) {
  const a = pin.alpha + pin.bend * t;
  const h = pin.len * t;
  const f = h * Math.cos(a);
  const l = pin.side * h * Math.sin(a);
  out.a = a;
  out.x = pin.ax + f * pin.urX + l * pin.usX;
  out.z = pin.az + f * pin.urZ + l * pin.usZ;
  out.y = pin.ay + pin.lift * t * (1 - t) - pin.droop * Math.pow(t, 1.55);
  return out;
}

/** Point on a terminal fork prong at parameter `t`. */
function forkSample(b, fk, t, out) {
  const s = fk.s0 + (fk.s1 - fk.s0) * t;
  const lim = Math.min(s, 1);
  const r = b.r0 + (b.spineEnd - b.r0) * s;
  const theta = b.theta0
    + b.twist * Math.pow(s, 1.25)
    + b.sway * Math.sin(Math.PI * 1.05 * Math.min(s, 1.06))
    + fk.side * fk.splay * Math.pow(t, 1.18);
  const y = b.y0
    + b.lift * Math.sin(Math.PI * lim) * (1 - 0.2 * lim)
    - b.droop * Math.pow(s, 1.72)
    - fk.extraDroop * Math.pow(t, 1.55);
  const urX = Math.cos(theta);
  const urZ = Math.sin(theta);
  out.s = s;
  out.r = r;
  out.theta = theta;
  out.urX = urX;
  out.urZ = urZ;
  out.usX = -urZ;
  out.usZ = urX;
  out.x = r * urX;
  out.z = r * urZ;
  out.y = y;
  return out;
}

/** Point on the crown (leader) rachis. */
function crownSample(shoot, t, out) {
  const tt = clamp01(t);
  const u = shoot.u0 + (shoot.u1 - shoot.u0) * Math.pow(tt, 0.94);
  const env = boughEnvelopeRadius(u, shoot.tree);
  const phi = shoot.phi0
    + shoot.twist * Math.pow(tt, 1.15)
    + shoot.wiggle * Math.sin(Math.PI * tt);
  const f = lerp(shoot.f0, shoot.f1, tt) * (1 - 0.20 * tt * tt);
  const rho = env * clamp(f, 0, 0.985);
  out.u = u;
  out.env = env;
  out.phi = phi;
  out.rho = rho;
  out.x = Math.cos(phi) * rho;
  out.z = Math.sin(phi) * rho;
  out.y = shoot.tree.base + shoot.tree.height * u;
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Colour: authored role gradients with sparse rime and candle-gold glints
// ─────────────────────────────────────────────────────────────────────────────

const ROLE = Object.freeze({
  spine: 0,
  pinnaRachis: 1,
  pinnaFan: 2,
  forkRachis: 3,
  forkFan: 4,
  fill: 5,
  crownRachis: 6,
  crownFan: 7,
});
const FAMILY = Object.freeze({ pine: 0, frost: 1, gold: 2 });
const K_SPINE = 0;
const K_PINNA = 1;
const K_FORK = 2;
const K_FILL = 3;
const K_CROWN = 4;

/**
 * Resolve one particle's linear RGB, size and colour family. `baseTone` and
 * `baseBright` describe the pine gradient; accents replace them near tips.
 */
function resolveColor(role, s, tip, upness, baseTone, baseBright, baseSize, rng, tierU, out) {
  const tf = 0.90 + 0.20 * tierU;
  const sc = clamp(s, 0, 1.08);
  const tc = clamp01(tip);
  const up = clamp(upness, -1, 1);
  let pFrost = 0;
  let pGold = 0;

  switch (role) {
    case ROLE.spine:
      pFrost = (0.005 + 0.028 * sc * sc * sc) * tf;
      pGold = 0.004 + 0.030 * Math.pow(sc, 4);
      break;
    case ROLE.pinnaRachis:
      pFrost = (0.010 + 0.075 * tc * tc * (0.82 + 0.30 * sc)) * tf * (1 + 0.10 * up);
      pGold = 0.004 + 0.030 * tc * tc * tc * (0.60 + 0.50 * sc);
      break;
    case ROLE.pinnaFan:
      pFrost = (0.025 + 0.140 * Math.pow(tc, 2.2) * (0.82 + 0.32 * sc)) * tf * (1 + 0.15 * up);
      pGold = 0.006 + 0.045 * Math.pow(tc, 2.8) * (0.70 + 0.50 * sc);
      break;
    case ROLE.forkRachis:
      pFrost = (0.020 + 0.100 * tc * tc) * tf;
      pGold = 0.012 + 0.060 * Math.pow(tc, 2.5);
      break;
    case ROLE.forkFan:
      pFrost = (0.035 + 0.160 * Math.pow(tc, 2.2)) * tf * (1 + 0.16 * up);
      pGold = 0.018 + 0.075 * Math.pow(tc, 2.8);
      break;
    case ROLE.fill:
      pFrost = 0;
      pGold = 0;
      break;
    case ROLE.crownRachis:
      pFrost = (0.020 + 0.100 * tc * tc) * 1.12;
      pGold = 0.008 + 0.035 * Math.pow(tc, 3);
      break;
    case ROLE.crownFan:
      pFrost = (0.040 + 0.170 * tc * tc) * 1.12;
      pGold = 0.018 + 0.065 * Math.pow(tc, 3);
      break;
    default:
      break;
  }
  pFrost = clamp(pFrost, 0, 0.55);
  pGold = clamp(pGold, 0, 0.35);

  const roll = rng();
  if (roll < pGold) {
    // Candle-gold, champagne and a touch of amber: warm glints, never a wash.
    const pick = rng();
    const rgb = pick < 0.46 ? GOLD_RGB[0] : pick < 0.72 ? GOLD_RGB[1] : GOLD_RGB[2];
    const bright = clamp(0.84 + 0.18 * rng(), 0.80, 1.04);
    out.r = rgb[0] * bright;
    out.g = rgb[1] * bright;
    out.b = rgb[2] * bright;
    out.size = clamp(baseSize * (1.30 + 0.28 * rng()) + 0.08, 0.50, 1.00);
    out.family = FAMILY.gold;
    return out;
  }
  if (roll < pGold + pFrost) {
    // Rime gathers on outermost tips: ice-blue first, brightest snow at the point.
    const pick = rng();
    let rgb;
    if (pick < 0.18 && tc > 0.72) rgb = FROST_RGB[2];
    else if (pick < 0.58) rgb = FROST_RGB[1];
    else rgb = FROST_RGB[0];
    const bright = clamp(0.72 + 0.23 * rng() + 0.04 * Math.max(0, up), 0.68, 0.98);
    out.r = rgb[0] * bright;
    out.g = rgb[1] * bright;
    out.b = rgb[2] * bright;
    out.size = clamp(baseSize * (1.14 + 0.24 * rng()) + 0.05, 0.43, 0.90);
    out.family = FAMILY.frost;
    return out;
  }

  // Pine path: quantised linear-light ramp, with an occasional cooler teal leaf.
  const tone = clamp01(baseTone + (rng() - 0.5) * 0.13);
  const bright = clamp(baseBright + (rng() - 0.5) * 0.085, 0.46, 1.04);
  const last = PINE_RGB.length - 1;
  const idx = Math.min(last, Math.max(0, Math.floor(tone * last + 0.5)));
  const rgb = (idx >= 2 && rng() < 0.20) ? TEAL_RGB[idx] : PINE_RGB[idx];
  out.r = rgb[0] * bright;
  out.g = rgb[1] * bright;
  out.b = rgb[2] * bright;
  out.size = clamp(baseSize * (0.93 + 0.14 * rng()), 0.30, 1.20);
  out.family = FAMILY.pine;
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Empty-result helpers
// ─────────────────────────────────────────────────────────────────────────────

function statsHeader(count, quality, seed, tree) {
  return {
    count,
    quality,
    seed,
    tiers: tree.tiers,
    branches: tree.branches,
    primaryBranches: tree.tiers * tree.branches,
    crownShoots: CROWN_SHOOTS,
    crownCount: 0,
    spineCount: 0,
    pinnaCount: 0,
    forkCount: 0,
    fillCount: 0,
    pinnaTwigCount: 0,
    forkTwigCount: 0,
    tierCounts: new Array(tree.tiers).fill(0),
    yMin: 0,
    yMax: 0,
    uMin: 0,
    uMax: 0,
    radiusMax: 0,
    envelopeRatioMax: 0,
    envelopeCapped: 0,
    yClamped: 0,
    sizeMin: 0,
    sizeMax: 0,
    meanSize: 0,
    colorFamilies: { pine: 0, frost: 0, gold: 0 },
    luminanceMean: 0,
    luminanceP50: 0,
    luminanceP90: 0,
    luminanceP95: 0,
    luminanceMax: 0,
    meanLinearRGB: [0, 0, 0],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Public generator
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build the deterministic fir-bough point field.
 *
 * @param {object} [options]
 * @param {number} [options.count]  Particle count. Defaults to the budget of
 *   `options.quality`. `0` returns empty typed arrays and zeroed stats.
 * @param {{base?:number,height?:number,radius?:number,tiers?:number,branches?:number}} [options.tree]
 *   Tree transform/dimensions; omitted fields fall back to BOUGH_SPEC.tree.
 * @param {number} [options.seed=20261225]  Unsigned 32-bit seed for the field.
 * @param {"high"|"balanced"|"low"|string|number} [options.quality="high"]
 *   Used only when `count` is omitted.
 * @returns {{
 *   count:number,
 *   aTree:Float32Array,
 *   aColorA:Float32Array,
 *   aSize:Float32Array,
 *   aRand:Float32Array,
 *   aHeight:Float32Array,
 *   stats:object
 * }}
 */
export function buildBoughField(options = {}) {
  const opt = options && typeof options === "object" ? options : {};
  const quality = normalizeBoughQuality(opt.quality == null ? "high" : opt.quality);
  let count;
  if (opt.count === undefined || opt.count === null) {
    count = QUALITY_BUDGETS[quality];
  } else {
    const numeric = Number(opt.count);
    count = Number.isFinite(numeric) ? Math.max(0, Math.floor(numeric)) : 0;
  }
  const tree = normalizeTree(opt.tree);
  const rawSeed = (opt.seed === undefined || opt.seed === null) ? BOUGH_SPEC.seed : Number(opt.seed);
  const seed = Number.isFinite(rawSeed) ? (rawSeed >>> 0) : BOUGH_SPEC.seed;

  const aTree = new Float32Array(count * 3);
  const aColorA = new Float32Array(count * 3);
  const aSize = new Float32Array(count);
  const aRand = new Float32Array(count);
  const aHeight = new Float32Array(count);
  const stats = statsHeader(count, quality, seed, tree);

  if (count === 0) {
    return { count, aTree, aColorA, aSize, aRand, aHeight, stats };
  }

  const { base, height, radius, tiers, branches } = tree;
  const top = base + height;
  const epsY = Math.max(1e-4, height * 1e-5);
  const minY = base + epsY;
  const maxY = top - epsY;
  const softFloor = base + Math.max(0.002, height * 0.009);
  const crownTopY = top - Math.max(0.0015, height * 0.0005);

  // A shrunk (or lower-quality) tree still keeps the same cone law relative to
  // its configured dimensions; all radial planning uses the actual radius.

  // ── 1. Build bough descriptors (independent of particle count) ─────────────
  const boughs = [];
  for (let ti = 0; ti < tiers; ti++) {
    const tierRng = mulberry32(mixSeed(seed, 0x71e2, ti, 0x1b0a));
    // Lower whorls sit a finger-width higher to leave hanging room; the top
    // whorl stays exactly on the classic (ti + .5) / tiers band.
    const uCenter = (ti + 0.5) / tiers
      + (tiers > 1 ? 0.010 * (1 - ti / (tiers - 1)) : 0.005);
    const tierPhi = (tierRng() - 0.5) * 0.11;
    for (let bi = 0; bi < branches; bi++) {
      const rng = mulberry32(mixSeed(seed, 0xb0a6, ti * 131 + bi, 0x51f7));
      const u0 = clamp(uCenter + (rng() - 0.5) * 0.012, 0.012, 0.972);
      const y0 = base + height * u0;
      const envTier = boughEnvelopeRadius(u0, tree);
      const lengthFactor = 0.935 + 0.065 * rng();
      const reach = envTier * lengthFactor;
      const r0 = Math.min(reach * 0.22, 0.075 + 0.018 * reach);
      const droopScale = 0.30 + 0.70 * Math.sqrt(clamp(envTier / radius, 0, 1));
      const lift = height * (0.004 + 0.006 * rng()) * (0.75 + 0.25 * droopScale);
      const droop = height * (0.025 + 0.013 * rng()) * droopScale;
      const theta0 = bi * (TAU / branches) + ti * PHYLLOTAXIS + tierPhi + (rng() - 0.5) * 0.055;
      const twist = (rng() < 0.5 ? -1 : 1) * (0.032 + 0.072 * rng());
      const sway = (rng() - 0.5) * 0.018;
      const toneBias = (rng() - 0.5) * 0.10;
      const spineEnd = reach * (0.885 + 0.018 * rng());
      const weight = (0.28 + 0.72 * Math.pow(clamp(reach / radius, 0, 1), 0.82)) * (0.93 + 0.14 * rng());
      const pinnaFloor = Math.min(0.09, radius * 0.08);
      const forkFloor = Math.min(0.055, radius * 0.06);

      const bough = {
        ti, bi, u0, y0, envTier, reach, r0, spineEnd, theta0,
        lift, droop, twist, sway, droopScale, toneBias, weight, rng,
        forkFloor,
        pinnae: null, pinnaWeights: null, forks: null, forkWeights: null,
      };

      // Pinnate sprays, alternating sides along the primary bough.
      const maxPinnaLen = Math.max(pinnaFloor, reach * 0.14);
      const pinnaTarget = Math.round(clamp(7 + reach * (3.0 + 0.55 * rng()), 7, 22));
      const pinnae = [];
      const sp = {};
      for (const side of [-1, 1]) {
        const nSide = side < 0 ? Math.ceil(pinnaTarget / 2) : Math.floor(pinnaTarget / 2);
        const sideLenBias = 0.93 + 0.13 * rng();
        for (let rank = 0; rank < nSide; rank++) {
          const s = clamp(0.15 + 0.785 * ((rank + 0.12 + 0.76 * rng()) / nSide), 0.08, 0.955);
          const holeRoll = rng();
          if (holeRoll < 0.055) continue; // a deliberate small break in the spray
          const stubRoll = rng();
          const lenJitter = rng();
          const alpha = 0.82 + 0.27 * rng();
          const bend = (rng() * 2 - 1) * 0.22;
          const liftF = 0.04 + 0.07 * rng();
          const droopF = 0.10 + 0.125 * rng();
          const grow = clamp01((s - 0.07) / 0.62);
          const profile = Math.pow(grow, 0.72) * (1 - 0.11 * smooth01((s - 0.86) / 0.12));
          let len = maxPinnaLen * profile * sideLenBias * (0.82 + 0.34 * lenJitter);
          if (stubRoll < 0.06) len *= 0.55;
          if (!(len > 0.004)) continue;
          spineSample(bough, s, sp);
          pinnae.push({
            s,
            side,
            len,
            alpha,
            bend,
            lift: len * liftF,
            droop: len * droopF,
            ax: sp.x,
            ay: sp.y,
            az: sp.z,
            urX: sp.urX,
            urZ: sp.urZ,
            usX: sp.usX,
            usZ: sp.usZ,
            weight: Math.pow(len, 0.92) * (0.90 + 0.20 * rng()),
          });
        }
      }
      bough.pinnae = pinnae;
      bough.pinnaWeights = pinnae.map((p) => p.weight);

      // Three-pronged terminal fork: a central continuation plus two splayed,
      // slightly lower prongs. All three diverge from the same outer bough node.
      const sF = 0.785 + 0.055 * rng();
      const forks = [{
        side: 0,
        s0: sF,
        s1: 1.0,
        splay: 0,
        extraDroop: 0,
        weight: 1.0,
      }];
      for (const side of [1, -1]) {
        forks.push({
          side,
          s0: sF,
          s1: 1.04 + 0.035 * rng(),
          splay: 0.20 + 0.13 * rng(),
          extraDroop: height * (0.004 + 0.007 * rng()) * (0.4 + 0.6 * droopScale),
          weight: 0.90 + 0.15 * rng(),
        });
      }
      bough.forks = forks;
      bough.forkWeights = forks.map((f) => f.weight);
      boughs.push(bough);
    }
  }

  // ── 2. Crown spire descriptors (six curving leader shoots) ─────────────────
  const crownRng = mulberry32(mixSeed(seed, 0xc0a7, tiers * 97 + branches, 0x51a7));
  const crown = [];
  for (let k = 0; k < CROWN_SHOOTS; k++) {
    crown.push({
      tree,
      u0: 0.885 + 0.020 * crownRng(),
      u1: 0.982 + 0.012 * crownRng(),
      phi0: k * PHYLLOTAXIS + 0.9 + (crownRng() - 0.5) * 0.36,
      twist: (crownRng() < 0.5 ? -1 : 1) * (0.20 + 0.22 * crownRng()),
      wiggle: (crownRng() - 0.5) * 0.12,
      f0: 0.14 + 0.11 * crownRng(),
      f1: 0.26 + 0.14 * crownRng(),
      weight: 1 + 0.25 * crownRng(),
    });
  }
  const crownWeights = crown.map((s) => s.weight);

  // ── 3. Emit output through one envelope-safe writer ────────────────────────
  const luminances = new Float32Array(count);
  const colorOut = { r: 0, g: 0, b: 0, size: 0, family: 0 };
  const sp = {};
  const pp = {};
  const fp = {};
  const cp = {};
  const famCounts = [0, 0, 0];
  const kindCounts = [0, 0, 0, 0, 0];
  let cursor = 0;
  let yMinAcc = Infinity;
  let yMaxAcc = -Infinity;
  let uMinAcc = Infinity;
  let uMaxAcc = -Infinity;
  let radiusMaxAcc = 0;
  let envRatioMaxAcc = 0;
  let envCappedAcc = 0;
  let yClampedAcc = 0;
  let sizeMinAcc = Infinity;
  let sizeMaxAcc = -Infinity;
  let sizeSum = 0;
  let lumSum = 0;
  let lumMax = 0;
  const rgbSum = [0, 0, 0];

  function emit(x, y, z, color, kindIndex) {
    let yy = y;
    if (yy < softFloor) yy = softFloor + (yy - softFloor) * 0.10;
    if (!(yy >= minY)) yy = minY;
    else if (yy > maxY) yy = maxY;
    if (yy !== y) yClampedAcc++;

    const u = clamp((yy - base) / height, 0, 1.12);
    const env = boughEnvelopeRadius(u, tree);
    const limit = env * ENVELOPE_SCALE;
    let xx = x;
    let zz = z;
    const rhoBefore = Math.sqrt(xx * xx + zz * zz);
    if (rhoBefore > limit) {
      const k = rhoBefore > 1e-12 ? limit / rhoBefore : 0;
      xx *= k;
      zz *= k;
      envCappedAcc++;
    }
    const rho = Math.min(rhoBefore, limit);
    const ratio = env > 1e-12 ? rho / env : 0;
    if (rho > radiusMaxAcc) radiusMaxAcc = rho;
    if (ratio > envRatioMaxAcc) envRatioMaxAcc = ratio;
    if (yy < yMinAcc) yMinAcc = yy;
    if (yy > yMaxAcc) yMaxAcc = yy;
    if (u < uMinAcc) uMinAcc = u;
    if (u > uMaxAcc) uMaxAcc = u;

    const i = cursor++;
    const i3 = i * 3;
    aTree[i3] = xx;
    aTree[i3 + 1] = yy;
    aTree[i3 + 2] = zz;

    const r = Math.max(0, color.r);
    const g = Math.max(0, color.g);
    const b = Math.max(0, color.b);
    aColorA[i3] = r;
    aColorA[i3 + 1] = g;
    aColorA[i3 + 2] = b;

    const size = clamp(color.size, 0.30, 1.20);
    aSize[i] = size;
    aHeight[i] = u;

    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luminances[i] = lum;
    lumSum += lum;
    if (lum > lumMax) lumMax = lum;
    rgbSum[0] += r;
    rgbSum[1] += g;
    rgbSum[2] += b;
    sizeSum += size;
    if (size < sizeMinAcc) sizeMinAcc = size;
    if (size > sizeMaxAcc) sizeMaxAcc = size;
    famCounts[color.family]++;
    kindCounts[kindIndex]++;
  }

  // ── 4. Apportion the budget across crown + boughs ──────────────────────────
  const crownBudget = Math.min(count, Math.round(count * CROWN_SHARE));
  const boughBudget = count - crownBudget;
  const boughWeights = boughs.map((b) => b.weight);
  const boughCounts = allocateExact(boughBudget, boughWeights, 0);

  // ── 5. Emit every bough: spine, pinnate fans, terminal fork, tied fill ─────
  for (let bi = 0; bi < boughs.length; bi++) {
    const nb = boughCounts[bi];
    if (nb <= 0) continue;
    const b = boughs[bi];
    const rng = b.rng;
    const uTier = b.u0;
    stats.tierCounts[b.ti] += nb;
    const split = splitBoughBudget(nb);

    // 5a. Dense, slightly irregular spine — the dark structural line of the bough.
    for (let j = 0; j < split.spine; j++) {
      let s = (j + 0.18 + 0.64 * rng()) / split.spine;
      if (split.spine >= 2 && j === split.spine - 1) s = 0.98 + 0.02 * rng();
      s = clamp(s, 0, 1);
      spineSample(b, s, sp);
      const jit = 0.014 + 0.012 * Math.min(1.5, b.reach / 3);
      const offSide = (rng() - 0.5) * 2 * jit;
      const offRad = (rng() - 0.5) * 1.4 * jit;
      const offY = (rng() - 0.5) * 1.5 * jit;
      const x = sp.x + sp.usX * offSide + sp.urX * offRad;
      const z = sp.z + sp.usZ * offSide + sp.urZ * offRad;
      const y = sp.y + offY;
      const baseTone = 0.15 + 0.44 * Math.pow(s, 1.35) + b.toneBias + 0.035 * uTier;
      const baseBright = 0.63 + 0.28 * s;
      const baseSize = 0.39 + 0.10 * (1 - s) + 0.05 * rng();
      resolveColor(ROLE.spine, s, s, 0, baseTone, baseBright, baseSize, rng, uTier, colorOut);
      emit(x, y, z, colorOut, K_SPINE);
    }

    // 5b. Pinnate sprays: a curved rachis plus feather needles fanning upward,
    // downward and sideways. Every surviving spray receives at least one point.
    if (split.pinna > 0 && b.pinnae.length > 0) {
      const pinnaCounts = allocateExact(split.pinna, b.pinnaWeights, 1);
      for (let pi = 0; pi < b.pinnae.length; pi++) {
        const k = pinnaCounts[pi];
        if (k <= 0) continue;
        stats.pinnaTwigCount++;
        const pin = b.pinnae[pi];
        for (let j = 0; j < k; j++) {
          let t;
          if (k === 1) t = 0.70 + 0.22 * rng();
          else if (j === k - 1) t = 1 - 0.025 * rng();
          else t = clamp((j + 0.5) / k + (rng() - 0.5) * 0.5 / k, 0.02, 0.975);
          pinnaSample(pin, t, pp);
          const kindRoll = rng();
          let pKind;
          if (j === k - 1) pKind = rng() < 0.62 ? 1 : 2;
          else pKind = kindRoll < 0.44 ? 0 : kindRoll < 0.78 ? 1 : 2;

          // Local horizontal frame of the spray at `t`.
          const hx = Math.cos(pp.a) * pin.urX + pin.side * Math.sin(pp.a) * pin.usX;
          const hz = Math.cos(pp.a) * pin.urZ + pin.side * Math.sin(pp.a) * pin.usZ;
          const qx = -Math.sin(pp.a) * pin.urX + pin.side * Math.cos(pp.a) * pin.usX;
          const qz = -Math.sin(pp.a) * pin.urZ + pin.side * Math.cos(pp.a) * pin.usZ;

          let x = pp.x;
          let y = pp.y;
          let z = pp.z;
          let upness = 0;
          let role;
          let baseSize;
          let baseTone;
          let baseBright;
          const sPow = Math.pow(pin.s, 1.1);
          const tPow = Math.pow(t, 1.2);

          if (pKind === 0) {
            // Spray spine particle: tiny organic jitter around the rachis.
            const jit = pin.len * (0.012 + 0.028 * rng());
            const qOff = (rng() - 0.5) * 2 * jit;
            x = pp.x + qx * qOff;
            z = pp.z + qz * qOff;
            const dy = (rng() - 0.5) * 2 * jit;
            y = pp.y + dy;
            upness = clamp(dy / Math.max(0.04, 0.13 * pin.len), -1, 1) * 0.4;
            role = ROLE.pinnaRachis;
            baseTone = 0.22 + 0.43 * sPow + 0.16 * tPow + 0.07 * upness + b.toneBias + 0.04 * uTier;
            baseBright = 0.64 + 0.24 * t + 0.06 * upness;
            baseSize = 0.32 + 0.045 * t + 0.055 * rng();
          } else if (pKind === 1) {
            // Vertical feather needle, biased slightly upward and swept back.
            const sign = rng() < 0.54 ? 1 : -1;
            const fanLen = pin.len * (0.105 + 0.17 * Math.pow(t, 1.05)) * (0.62 + 0.56 * rng());
            const back = 0.10 * fanLen * (0.4 + 0.6 * rng());
            x = pp.x - hx * back;
            z = pp.z - hz * back;
            y = pp.y + sign * fanLen;
            upness = clamp((sign * fanLen) / Math.max(0.055, 0.16 * pin.len + 0.05), -1, 1);
            role = ROLE.pinnaFan;
            baseTone = 0.24 + 0.43 * sPow + 0.17 * tPow + 0.105 * upness + b.toneBias + 0.04 * uTier;
            baseBright = 0.67 + 0.25 * t + 0.10 * upness;
            baseSize = 0.34 + 0.13 * t + 0.065 * rng();
          } else {
            // Lateral feather needle: widens the spray in plan view and adds loft.
            const sign = rng() < 0.5 ? 1 : -1;
            const fanLen = pin.len * (0.085 + 0.165 * t) * (0.60 + 0.56 * rng());
            const forward = 0.18 * fanLen;
            x = pp.x + qx * sign * fanLen + hx * forward;
            z = pp.z + qz * sign * fanLen + hz * forward;
            const dy = (rng() - 0.44) * fanLen * 0.58;
            y = pp.y + dy;
            upness = clamp(dy / Math.max(0.04, 0.13 * pin.len), -1, 1);
            role = ROLE.pinnaFan;
            baseTone = 0.24 + 0.43 * sPow + 0.17 * tPow + 0.105 * upness + b.toneBias + 0.04 * uTier;
            baseBright = 0.67 + 0.25 * t + 0.10 * upness;
            baseSize = 0.33 + 0.12 * t + 0.065 * rng();
          }

          resolveColor(role, pin.s, t, upness, baseTone, baseBright, baseSize, rng, uTier, colorOut);
          emit(x, y, z, colorOut, K_PINNA);
        }
      }
    }

    // 5c. Terminal three-pronged fork.
    if (split.fork > 0) {
      const forkCounts = allocateExact(split.fork, b.forkWeights, split.fork >= 3 ? 1 : 0);
      for (let fi = 0; fi < b.forks.length; fi++) {
        const k = forkCounts[fi];
        if (k <= 0) continue;
        stats.forkTwigCount++;
        const fk = b.forks[fi];
        const unit = Math.max(b.forkFloor, b.reach * 0.062);
        const sClamp = clamp(fk.s1, 0.6, 1.06);
        const sBase = Math.min(1, fk.s0);
        for (let j = 0; j < k; j++) {
          let t;
          if (k === 1) t = 0.72 + 0.20 * rng();
          else if (j === k - 1) t = 1 - 0.02 * rng();
          else t = clamp((j + 0.5) / k + (rng() - 0.5) * 0.5 / k, 0.02, 0.975);
          forkSample(b, fk, t, fp);
          const kindRoll = rng();
          let pKind;
          if (j === k - 1) pKind = rng() < 0.55 ? 1 : 2;
          else pKind = kindRoll < 0.45 ? 0 : kindRoll < 0.72 ? 1 : 2;

          const sEval = lerp(sBase, sClamp, t);
          let x = fp.x;
          let y = fp.y;
          let z = fp.z;
          let upness = 0;
          let role;
          let baseSize;
          let baseTone;
          let baseBright;
          const sPow = Math.pow(Math.min(1, fp.s), 1.1);

          if (pKind === 0) {
            const jit = unit * (0.012 + 0.018 * rng());
            const ro = (rng() - 0.5) * 2 * jit;
            const so = (rng() - 0.5) * 2 * jit;
            x = fp.x + fp.urX * ro + fp.usX * so;
            z = fp.z + fp.urZ * ro + fp.usZ * so;
            const dy = (rng() - 0.5) * 2 * jit;
            y = fp.y + dy;
            upness = clamp(dy / (unit * 0.7), -1, 1) * 0.35;
            role = ROLE.forkRachis;
            baseTone = 0.32 + 0.27 * sPow + 0.17 * t + 0.075 * upness + b.toneBias + 0.04 * uTier;
            baseBright = 0.70 + 0.22 * t + 0.08 * upness;
            baseSize = 0.35 + 0.07 * t + 0.05 * rng();
          } else if (pKind === 1) {
            // Upright / drooping prong plume.
            const sign = rng() < 0.52 ? 1 : -1;
            const fl = unit * (0.55 + 0.72 * t) * (0.50 + 0.60 * rng());
            const radOff = fl * (0.08 + 0.22 * rng());
            x = fp.x + fp.urX * radOff;
            z = fp.z + fp.urZ * radOff;
            y = fp.y + sign * fl * (0.82 + 0.30 * rng());
            upness = clamp((y - fp.y) / (unit * 1.15), -1, 1);
            role = ROLE.forkFan;
            baseTone = 0.34 + 0.26 * sPow + 0.19 * t + 0.11 * upness + b.toneBias + 0.04 * uTier;
            baseBright = 0.72 + 0.23 * t + 0.11 * upness;
            baseSize = 0.36 + 0.14 * t + 0.07 * rng();
          } else {
            // Sideways prong plume: side forks flare outward, the centre splits both ways.
            const dirSign = fk.side !== 0 ? fk.side * (rng() < 0.86 ? 1 : -1) : (rng() < 0.5 ? 1 : -1);
            const fl = unit * (0.50 + 0.75 * t) * (0.50 + 0.60 * rng());
            const sweep = fl * (0.12 + 0.22 * rng());
            x = fp.x + fp.usX * dirSign * fl + fp.urX * sweep;
            z = fp.z + fp.usZ * dirSign * fl + fp.urZ * sweep;
            const dy = (rng() - 0.46) * fl * 0.58;
            y = fp.y + dy;
            upness = clamp(dy / (unit * 0.95), -1, 1);
            role = ROLE.forkFan;
            baseTone = 0.34 + 0.26 * sPow + 0.19 * t + 0.11 * upness + b.toneBias + 0.04 * uTier;
            baseBright = 0.72 + 0.23 * t + 0.11 * upness;
            baseSize = 0.35 + 0.13 * t + 0.07 * rng();
          }

          resolveColor(role, sEval, t, upness, baseTone, baseBright, baseSize, rng, uTier, colorOut);
          emit(x, y, z, colorOut, K_FORK);
        }
      }
    }

    // 5d. Deep under-fill tied to actual sprays / spine: shadowed loft, not fog.
    for (let j = 0; j < split.fill; j++) {
      let x, y, z, s, t;
      if (rng() < 0.68 && b.pinnae.length > 0) {
        const pin = b.pinnae[Math.floor(rng() * b.pinnae.length)];
        t = 0.24 + 0.66 * rng();
        pinnaSample(pin, t, pp);
        s = pin.s;
        const pull = 0.025 + 0.09 * rng();
        x = pp.x * (1 - pull) + (rng() - 0.5) * 0.08;
        z = pp.z * (1 - pull) + (rng() - 0.5) * 0.08;
        y = pp.y - pin.len * (0.015 + 0.20 * rng()) + (rng() - 0.5) * 0.05;
      } else {
        s = 0.14 + 0.78 * rng();
        spineSample(b, s, sp);
        const inward = 0.035 + 0.09 * rng();
        const lateral = (rng() - 0.5) * 0.16 * (1 - 0.35 * s);
        x = sp.x - sp.urX * inward + sp.usX * lateral;
        z = sp.z - sp.urZ * inward + sp.usZ * lateral;
        y = sp.y - (0.03 + 0.13 * rng()) + (rng() - 0.5) * 0.05;
        t = 0.5;
      }
      const baseTone = 0.08 + 0.07 * s + b.toneBias * 0.45 + 0.03 * uTier;
      const baseBright = 0.46 + 0.12 * rng();
      const baseSize = 0.30 + 0.055 * rng();
      resolveColor(ROLE.fill, s, t, -0.2, baseTone, baseBright, baseSize, rng, uTier, colorOut);
      emit(x, y, z, colorOut, K_FILL);
    }
  }

  // ── 6. Crown spire: six small upright fronds reaching toward the topper ────
  const crownCounts = allocateExact(crownBudget, crownWeights, crownBudget >= CROWN_SHOOTS ? 1 : 0);
  const crownTier = 0.97;
  for (let ci = 0; ci < crown.length; ci++) {
    const k = crownCounts[ci];
    if (k <= 0) continue;
    const shoot = crown[ci];
    const crownUnit = height * (shoot.u1 - shoot.u0);
    for (let j = 0; j < k; j++) {
      let t;
      if (k === 1) t = 0.74 + 0.20 * crownRng();
      else if (j === k - 1) t = 1 - 0.02 * crownRng();
      else t = clamp((j + 0.5) / k + (crownRng() - 0.5) * 0.5 / k, 0.02, 0.975);
      crownSample(shoot, t, cp);
      const kindRoll = crownRng();
      let pKind;
      if (j === k - 1) pKind = crownRng() < 0.48 ? 1 : 2;
      else pKind = kindRoll < 0.46 ? 0 : kindRoll < 0.75 ? 1 : 2;

      let x, y, z, rho, upness = 0;
      let role;
      let baseSize;
      let baseTone;
      let baseBright;
      if (pKind === 0) {
        const a = cp.phi + (crownRng() - 0.5) * 0.035;
        rho = cp.rho + cp.env * (crownRng() - 0.5) * 0.025;
        x = Math.cos(a) * rho;
        z = Math.sin(a) * rho;
        y = cp.y + (crownRng() - 0.5) * Math.max(0.006, crownUnit * 0.028);
        role = ROLE.crownRachis;
        baseTone = 0.27 + 0.44 * t + 0.03 * crownTier;
        baseBright = 0.65 + 0.28 * t;
        baseSize = 0.34 + 0.05 * t + 0.05 * crownRng();
      } else if (pKind === 1) {
        // Sideways / radial needle hugging the tapering cone envelope.
        const sideSign = crownRng() < 0.5 ? 1 : -1;
        const outSign = crownRng() < 0.72 ? 1 : -1;
        const flare = cp.env * (0.10 + 0.25 * t) * (0.55 + 0.50 * crownRng());
        rho = Math.min(Math.abs(cp.rho + outSign * flare), cp.env * 0.975);
        const a = cp.phi + sideSign * (0.05 + 0.11 * t) * (0.5 + 0.7 * crownRng());
        y = clamp(cp.y + (crownRng() - 0.42) * flare * 0.28, base + epsY, crownTopY);
        const envNew = boughEnvelopeRadius(clamp((y - base) / height, 0, 1), tree);
        if (rho > envNew * 0.975) rho = envNew * 0.975;
        x = Math.cos(a) * rho;
        z = Math.sin(a) * rho;
        upness = clamp((y - cp.y) / Math.max(0.04, flare), -1, 1);
        role = ROLE.crownFan;
        baseTone = 0.29 + 0.46 * t + 0.11 * upness + 0.03 * crownTier;
        baseBright = 0.67 + 0.27 * t + 0.10 * upness;
        baseSize = 0.36 + 0.10 * t + 0.06 * crownRng();
      } else {
        // Upright / drooping needle following the leader's climb.
        const sign = crownRng() < 0.5 ? 1 : -1;
        const fl = crownUnit * (0.07 + 0.15 * t) * (0.5 + 0.6 * crownRng());
        y = clamp(cp.y + sign * fl, base + epsY, crownTopY);
        const envNew = boughEnvelopeRadius(clamp((y - base) / height, 0, 1), tree);
        rho = Math.min(cp.rho, envNew * 0.975);
        const a = cp.phi + (crownRng() - 0.5) * 0.035;
        x = Math.cos(a) * rho;
        z = Math.sin(a) * rho;
        upness = clamp((y - cp.y) / Math.max(0.04, fl * 1.2), -1, 1);
        role = ROLE.crownFan;
        baseTone = 0.29 + 0.46 * t + 0.11 * upness + 0.03 * crownTier;
        baseBright = 0.67 + 0.27 * t + 0.10 * upness;
        baseSize = 0.35 + 0.10 * t + 0.06 * crownRng();
      }

      resolveColor(role, t, t, upness, baseTone, baseBright, baseSize, crownRng, crownTier, colorOut);
      emit(x, y, z, colorOut, K_CROWN);
    }
  }

  if (cursor !== count) throw new Error(`bough field emitted ${cursor}/${count} particles`);

  // ── 7. Independent, stratified morph phases (unique & shuffled) ────────────
  // Using a shuffled low-discrepancy permutation gives the shaders excellent
  // phase coverage per bough while staying statistically independent of x/y/z/color.
  const phaseRng = mulberry32(mixSeed(seed, 0x51a7e1, count, 0xa5a5));
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[i] = i;
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(phaseRng() * (i + 1));
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  for (let i = 0; i < count; i++) aRand[i] = (order[i] + 0.5) / count;

  // ── 8. Stats ───────────────────────────────────────────────────────────────
  const sortedLum = luminances.slice().sort();
  const quantile = (q) => sortedLum[Math.min(count - 1, Math.max(0, Math.floor(q * (count - 1))))];
  stats.crownCount = kindCounts[K_CROWN];
  stats.spineCount = kindCounts[K_SPINE];
  stats.pinnaCount = kindCounts[K_PINNA];
  stats.forkCount = kindCounts[K_FORK];
  stats.fillCount = kindCounts[K_FILL];
  stats.yMin = yMinAcc;
  stats.yMax = yMaxAcc;
  stats.uMin = uMinAcc;
  stats.uMax = uMaxAcc;
  stats.radiusMax = radiusMaxAcc;
  stats.envelopeRatioMax = envRatioMaxAcc;
  stats.envelopeCapped = envCappedAcc;
  stats.yClamped = yClampedAcc;
  stats.sizeMin = sizeMinAcc;
  stats.sizeMax = sizeMaxAcc;
  stats.meanSize = sizeSum / count;
  stats.colorFamilies.pine = famCounts[FAMILY.pine];
  stats.colorFamilies.frost = famCounts[FAMILY.frost];
  stats.colorFamilies.gold = famCounts[FAMILY.gold];
  stats.luminanceMean = lumSum / count;
  stats.luminanceP50 = quantile(0.50);
  stats.luminanceP90 = quantile(0.90);
  stats.luminanceP95 = quantile(0.95);
  stats.luminanceMax = lumMax;
  stats.meanLinearRGB = [rgbSum[0] / count, rgbSum[1] / count, rgbSum[2] / count];

  return { count, aTree, aColorA, aSize, aRand, aHeight, stats };
}
