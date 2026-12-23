// Background meteor shower for 《星愿来信》.
//
// A small, camera-space far layer: the caller adds `group` to the app's camera and makes sure
// the camera itself is part of the scene graph. Everything is authored in camera-local
// coordinates at z = -32.3 … -47 (always beyond -30), so the meteors sit behind the tree and
// travel with the view like a painted sky. All geometry is one instanced quad; the head glow,
// four-point star glint and tapered tail are generated procedurally in a single shader, so
// there are no textures or external assets to load.
//
// Public API:
//   const field = createMeteorField({ THREE, camera, seed, poolSize: 8 });
//   camera.add(field.group);
//   field.update(dt, time, { galaxy: 0, enabled: true });   // once per frame, before render
//   field.spawn(count);  field.reset();  field.dispose();
//
// Pure helpers (drawMeteorPlan / travelProgress / lifecycleEnvelope / meteorPose / spawnInterval
// / createRng / normalizeSeed / clampPoolSize) are exported for deterministic static tests.
//
// The shader writes linear HDR colour and is tuned for the app's existing pipeline
// (EffectComposer → UnrealBloomPass → OutputPass with ACES tone mapping). Without that
// pipeline it still renders, only without the bloom halo.

export const METEOR_LIMITS = Object.freeze({
  MIN_LIFE: 2.2,
  MAX_LIFE: 4.5,
  MIN_POOL: 4,
  MAX_POOL: 8,
  MIN_DEPTH: 32,
  MAX_DEPTH: 47,
  // Normalised-screen bounds every head and tail tip stays inside (x right, y up, ±1 = frame edge).
  SAFE_X: 0.92,
  SAFE_TOP: 0.92,
  SAFE_BOTTOM: -0.62,
  // Largest drop (in normalised-screen units) a single path envelope may span.
  MAX_ENV_Y: 0.9,
  TREE_INTERVAL_MIN: 2,
  TREE_INTERVAL_MAX: 4,
  // update() clamps dt to this many seconds so a hitched tab never skips a whole meteor.
  MAX_STEP: 0.1,
  TAU: Math.PI * 2,
});

// Three motion tiers. `span` is the fraction of the safe frame width occupied by the whole
// envelope (head travel + tail), `tau` is tail length divided by head travel, `sigma` is the
// tail's Gaussian radius as a fraction of frame height. Faint + short + slow → bright + long + quick.
const TIERS = [
  {
    name: "faint",
    life: [3.3, 4.5], span: [0.42, 0.66], tau: [0.42, 0.6], depth: [38, 47],
    sigma: [0.003, 0.0044], flareK: [6.0, 7.4], intensity: [0.62, 0.86], fadeOut: [0.3, 0.42], angle: [27, 36],
  },
  {
    name: "mid",
    life: [2.7, 3.8], span: [0.58, 0.82], tau: [0.52, 0.72], depth: [34, 42],
    sigma: [0.004, 0.0056], flareK: [6.4, 8.0], intensity: [0.88, 1.12], fadeOut: [0.32, 0.44], angle: [23, 33],
  },
  {
    name: "bright",
    life: [2.2, 3.3], span: [0.72, 0.98], tau: [0.6, 0.86], depth: [32.3, 38],
    sigma: [0.0052, 0.0075], flareK: [6.8, 8.6], intensity: [1.18, 1.48], fadeOut: [0.34, 0.46], angle: [19, 30],
  },
].map((tier) => Object.freeze(tier));

export const METEOR_TIERS = TIERS;

// Tail tint / hot-head tint pairs. Mostly cool ice, with rarer warm gold, violet and pearl.
const PALETTES = [
  { tail: "#7db8ff", head: "#f3f8ff" }, // ice
  { tail: "#ffc48a", head: "#fff2de" }, // gold
  { tail: "#b39bff", head: "#f4eeff" }, // violet
  { tail: "#cfe6ff", head: "#ffffff" }, // pearl
];
const PALETTE_WEIGHTS = [0.5, 0.24, 0.16, 0.1];

const TRAVEL_POWER = 1.6;
const DEFAULT_SEED = 0x5eed1e77;
const MIN_ASPECT = 0.4;
const MAX_ASPECT = 2.8;

// Lane families (see drawMeteorPlan): chance of a "top band" crossing per tier, the y range
// that band uses, and the inner edges of the two "corner" lanes.
const TOP_BAND_CHANCE = [0.3, 0.5, 0.68];
const TOP_BAND_BOTTOM = 0.34;
const TOP_BAND_PAD = 0.04;
const CORNER_INNER = 0.26;
const CORNER_BOTTOM = 0.04;

// ─────────────────────────────────────────────────────────────
// Deterministic randomness & small maths helpers (no allocations)
// ─────────────────────────────────────────────────────────────
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
function lerp(a, b, t) {
  return a + (b - a) * t;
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

/** mulberry32-style generator; returns a function producing floats in [0, 1). */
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

/** Pool size is clamped to the 4–8 band; nonsense falls back to 8. */
export function clampPoolSize(poolSize) {
  const n = Number(poolSize);
  if (!Number.isFinite(n)) return METEOR_LIMITS.MAX_POOL;
  return Math.round(clamp(n, METEOR_LIMITS.MIN_POOL, METEOR_LIMITS.MAX_POOL));
}

/**
 * Draw one meteor plan (allocation-free when `out` is supplied).
 *
 * The plan lives in normalised-screen coordinates: x → right, y → up, ±1 at the frame edge.
 * `x0,y0` is the tail tip at u = 0. At life progress u the tail tip is at
 * (x0 + p·dx, y0 + p·dy) and the head is `tau` further along the same vector, where
 * p = travelProgress(u). The axis-aligned box from (x0,y0) to (x0+dx,y0+dy) spans the tail
 * tip; adding tau·(dx,dy) reaches the final head. The whole envelope is kept inside
 * METEOR_LIMITS bounds for every u.
 *
 * Two lane families keep the shower out of the tree's silhouette:
 *   - "top band": shallow (10–19°) long streaks that cross the open sky above the tree;
 *   - "corner": steeper (20–34°) streaks that stay on the side the meteor enters from
 *     (left half for left→right, right half for right→left).
 * Bright/long meteors favour the top band, faint ones favour the corners.
 */
export function drawMeteorPlan(rng, aspect, out = {}) {
  const a = clamp(Number.isFinite(aspect) && aspect > 0 ? aspect : 1.6, MIN_ASPECT, MAX_ASPECT);
  const safe = METEOR_LIMITS;
  const safeW = safe.SAFE_X * 2;
  const stylePick = rng();
  const tier = stylePick < 0.4 ? 0 : stylePick < 0.77 ? 1 : 2;
  const def = TIERS[tier];
  const dir = rng() < 0.5 ? 1 : -1;
  const tau = lerp(def.tau[0], def.tau[1], rng());
  const life = lerp(def.life[0], def.life[1], rng());
  const fadeIn = lerp(0.08, 0.14, rng());
  const fadeOut = lerp(def.fadeOut[0], def.fadeOut[1], rng());
  const depth = lerp(def.depth[0], def.depth[1], rng());
  const sigma = lerp(def.sigma[0], def.sigma[1], rng());
  const flareK = lerp(def.flareK[0], def.flareK[1], rng());
  const intensity = lerp(def.intensity[0], def.intensity[1], rng());
  const roll = (rng() - 0.5) * 0.5;
  const phase = rng() * METEOR_LIMITS.TAU;
  const flareGain = lerp(0.72, 1.0, rng());
  const span = lerp(def.span[0], def.span[1], rng());

  let envX, envY, envTop, envLeft, alpha;
  if (rng() < TOP_BAND_CHANCE[tier]) {
    // ── top band: shallow crossing over the tree's crown, free sky above it ──
    alpha = (lerp(10, 19, rng()) * Math.PI) / 180;
    envX = safeW * span;
    envY = Math.tan(alpha) * envX * a;
    const bandSpan = safe.SAFE_TOP - TOP_BAND_BOTTOM - TOP_BAND_PAD;
    if (envY > bandSpan) {
      envX *= bandSpan / envY;
      envY = bandSpan;
    }
    const slackY = safe.SAFE_TOP - TOP_BAND_BOTTOM - envY;
    envTop = safe.SAFE_TOP - slackY * Math.pow(rng(), 1.4) * 0.9;
    const bias = rng();
    const side = dir > 0 ? Math.pow(bias, 1.3) : 1 - Math.pow(bias, 1.3);
    envLeft = -safe.SAFE_X + (safeW - envX) * side;
  } else {
    // ── corner lane: confined to the entering side, never crossing the trunk ──
    alpha = (lerp(20, 34, rng()) * Math.PI) / 180;
    envX = (safe.SAFE_X - CORNER_INNER) * (0.55 + 0.45 * span);
    envY = Math.tan(alpha) * envX * a;
    const zoneSpan = safe.SAFE_TOP - CORNER_BOTTOM;
    if (envY > zoneSpan) {
      envX *= zoneSpan / envY;
      envY = zoneSpan;
    }
    const slackY = safe.SAFE_TOP - CORNER_BOTTOM - envY;
    envTop = safe.SAFE_TOP - slackY * Math.pow(rng(), 1.4) * 0.85;
    const slackX = safe.SAFE_X - CORNER_INNER - envX;
    const bias = Math.pow(rng(), 1.5);
    envLeft = dir > 0 ? -safe.SAFE_X + slackX * bias : CORNER_INNER + slackX * (1 - bias);
  }

  // Head travel vector: (1 + tau) of it is the full envelope width.
  const dxAbs = envX / (1 + tau);
  out.tier = tier;
  out.dir = dir;
  out.x0 = dir > 0 ? envLeft : envLeft + envX;
  out.y0 = envTop;
  out.dx = dir * dxAbs;
  out.dy = -Math.tan(alpha) * dxAbs * a;
  out.tau = tau;
  out.life = life;
  out.fadeIn = fadeIn;
  out.fadeOut = fadeOut;
  out.depth = depth;
  out.sigma = sigma;
  out.flareK = flareK;
  out.intensity = intensity;
  out.roll = roll;
  out.phase = phase;
  out.flareGain = flareGain;

  let c = rng();
  let color = PALETTES.length - 1;
  let acc = 0;
  for (let i = 0; i < PALETTE_WEIGHTS.length; i++) {
    acc += PALETTE_WEIGHTS[i];
    if (c < acc) {
      color = i;
      break;
    }
  }
  out.color = color;
  return out;
}

/** Head/tail progress along the plan, 0 → 1. Eases out like a meteor slowing as it burns. */
export function travelProgress(u) {
  const k = u <= 0 ? 1 : u >= 1 ? 0 : 1 - u;
  return 1 - Math.pow(k, TRAVEL_POWER);
}

/** Fade-in × fade-out envelope for life progress u (0 at both ends, 1 in the plateau). */
export function lifecycleEnvelope(plan, u) {
  if (!(u > 0) || u >= 1) return 0;
  const fadeIn = plan.fadeIn > 0 ? smoothstep(0, plan.fadeIn, u) : 1;
  const fadeOut = 1 - smoothstep(1 - plan.fadeOut, 1, u);
  return fadeIn * fadeOut;
}

/** Normalised-screen head/tail positions + envelope at life progress u. */
export function meteorPose(plan, u, out = {}) {
  const k = clamp(u, 0, 1);
  const p = travelProgress(k);
  const headK = plan.tau + p;
  out.headX = plan.x0 + headK * plan.dx;
  out.headY = plan.y0 + headK * plan.dy;
  out.tailX = plan.x0 + p * plan.dx;
  out.tailY = plan.y0 + p * plan.dy;
  out.progress = p;
  out.envelope = lifecycleEnvelope(plan, u);
  return out;
}

/**
 * Seconds until the next automatic meteor. Tree state averages 2–4 s; galaxy mix 0→1 speeds
 * the cadence up linearly to exactly 2× (interval ÷ 1 at mix 0, ÷ 2 at mix 1).
 */
export function spawnInterval(unit, galaxy = 0) {
  const u = clamp(Number.isFinite(unit) ? unit : 0.5, 0, 1);
  const g = clamp(Number.isFinite(galaxy) ? galaxy : 0, 0, 1);
  return lerp(METEOR_LIMITS.TREE_INTERVAL_MIN, METEOR_LIMITS.TREE_INTERVAL_MAX, u) / (1 + g);
}

/** Short grace period before the first meteor of a fresh/reset field. */
export function initialSpawnDelay(unit) {
  return lerp(0.9, 2.0, clamp(Number.isFinite(unit) ? unit : 0.5, 0, 1));
}

// ─────────────────────────────────────────────────────────────
// Shaders — one instanced quad per meteor; no textures
// ─────────────────────────────────────────────────────────────
const VERTEX_SHADER = /* glsl */ `
attribute vec3 aHead;
attribute vec2 aDir;
attribute vec3 aShape;      // x: tail length, y: sigma, z: flare reach (camera-space units)
attribute vec3 aColor;      // tail tint (linear)
attribute vec3 aHeadColor;  // hot-head tint (linear)
attribute vec4 aParams;     // x: intensity, y: roll, z: phase, w: flare gain

varying vec2 vLocal;        // along: + is behind the head (toward the tail tip); across: sideways
varying float vTailLen;
varying float vSigma;
varying float vFlare;
varying float vIntensity;
varying float vRoll;
varying float vPhase;
varying float vFlareGain;
varying vec3 vColor;
varying vec3 vHeadColor;

void main() {
  vec2 side = vec2(-aDir.y, aDir.x);
  float lateral = max(aShape.z, 3.8 * aShape.y);
  float along = mix(-aShape.z, aShape.x, position.x);
  float across = mix(-lateral, lateral, position.y);
  // aDir is the direction of travel (head minus trailing tail). Positive
  // along is the tail coordinate, so the streak must trail in -aDir.
  // Adding aDir here would put the fading tail in front of its bright head.
  vec3 localPos = vec3(aHead.xy - aDir * along + side * across, aHead.z);

  vLocal = vec2(along, across);
  vTailLen = aShape.x;
  vSigma = aShape.y;
  vFlare = aShape.z;
  vIntensity = aParams.x;
  vRoll = aParams.y;
  vPhase = aParams.z;
  vFlareGain = aParams.w;
  vColor = aColor;
  vHeadColor = aHeadColor;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;

varying vec2 vLocal;
varying float vTailLen;
varying float vSigma;
varying float vFlare;
varying float vIntensity;
varying float vRoll;
varying float vPhase;
varying float vFlareGain;
varying vec3 vColor;
varying vec3 vHeadColor;

void main() {
  float intensity = vIntensity;
  if (intensity < 0.0004) discard;

  float sigma = max(vSigma, 1e-5);
  float tailLen = max(vTailLen, 1e-4);
  float flare = max(vFlare, 1e-4);
  float along = vLocal.x;
  float across = vLocal.y;

  // ── trailing streak: a hot thin spine inside a softer, tapering veil ────────────
  vec3 tailCol = vec3(0.0);
  float s = along / tailLen;
  if (s > 0.0 && s < 1.0) {
    float k = 1.0 - s;
    float taper = pow(k, 0.74);
    float y = across / (sigma * max(taper, 1e-3));
    float yy = y * y;
    float spine = exp(-0.5 * yy / (0.34 * 0.34));
    float veil = exp(-0.5 * yy);
    float ramp = smoothstep(0.0, 0.016, s);
    float coreFall = pow(k, 2.65) * ramp;
    float veilFall = pow(k, 1.85) * ramp;
    float shimmer = 0.93 + 0.07 * sin(s * 23.0 + vPhase * 3.7 + uTime * 1.7);
    vec3 coreColor = mix(vColor, vHeadColor, 0.42 * k + 0.18);
    vec3 veilColor = mix(vColor, vHeadColor, 0.22 * k);
    tailCol = coreColor * spine * coreFall * 1.12 + veilColor * veil * veilFall * 0.29 * shimmer;
  }

  // ── bright head: hot core + layered soft halo ───────────────────────────────────
  vec3 headCol = vec3(0.0);
  float r = length(vLocal);
  float wnd = 1.0 - smoothstep(0.72, 1.0, r / flare);
  if (wnd > 0.001) {
    float rs = r / sigma;
    float core = exp(-0.5 * rs * rs / (0.42 * 0.42));
    float haloA = exp(-0.5 * rs * rs / (1.05 * 1.05));
    float haloB = exp(-0.5 * rs * rs / (2.35 * 2.35));
    vec3 haloCol = mix(vColor, vHeadColor, 0.55);
    headCol = (vHeadColor * core * 3.15 + haloCol * haloA * 0.55 + haloCol * haloB * 0.18) * wnd;
  }

  // ── restrained star glint: 4 thin primary rays + 4 fainter 45° rays ─────────────
  // Rolled a few degrees off the flight line; each ray fades to nothing inside the quad,
  // so it needs no extra window. Kept subtle: a glint, not a cartoon sparkle.
  float cr = cos(vRoll);
  float sr = sin(vRoll);
  float u = along * cr + across * sr;
  float w = -along * sr + across * cr;
  float thin = 0.11 * sigma;
  float soft = 0.3 * sigma;

  float lenU = pow(max(1.0 - abs(u) / (0.98 * flare), 0.0), 2.2);
  float rayU = lenU * (exp(-0.5 * w * w / (thin * thin)) + 0.4 * exp(-0.5 * w * w / (soft * soft)));
  float lenW = pow(max(1.0 - abs(w) / (0.56 * flare), 0.0), 2.2);
  float rayW = lenW * (exp(-0.5 * u * u / (thin * thin)) + 0.36 * exp(-0.5 * u * u / (soft * soft)));

  float d1 = (u + w) * 0.70710678;
  float d2 = (u - w) * 0.70710678;
  float diagA = pow(max(1.0 - abs(d1) / (0.3 * flare), 0.0), 2.2)
    * (exp(-0.5 * d2 * d2 / (thin * thin)) + 0.25 * exp(-0.5 * d2 * d2 / (soft * soft)));
  float diagB = pow(max(1.0 - abs(d2) / (0.24 * flare), 0.0), 2.2)
    * (exp(-0.5 * d1 * d1 / (thin * thin)) + 0.25 * exp(-0.5 * d1 * d1 / (soft * soft)));

  float glint = (rayU * 1.05 + rayW * 0.62 + (diagA + diagB) * 0.24) * vFlareGain;
  float twinkle = 0.9 + 0.1 * sin(uTime * 1.9 + vPhase * 5.1 + 0.7 * sin(uTime * 0.7 + vPhase));
  vec3 glintCol = mix(vHeadColor, vColor, 0.28);
  headCol += glintCol * glint * 1.08 * twinkle;

  gl_FragColor = vec4((tailCol + headCol) * intensity, 1.0);
}
`;

// ─────────────────────────────────────────────────────────────
// createMeteorField
// ─────────────────────────────────────────────────────────────
/**
 * @param {{ THREE: object, camera: import("three").Camera, seed?: number|string, poolSize?: number }} options
 * @returns {{ group: object, update: Function, spawn: Function, reset: Function, dispose: Function }}
 */
export function createMeteorField({ THREE, camera, seed, poolSize = 8 } = {}) {
  if (!THREE || !THREE.InstancedBufferGeometry || !THREE.InstancedBufferAttribute || !THREE.ShaderMaterial) {
    throw new TypeError("createMeteorField: pass the Three.js namespace as `THREE`");
  }
  if (!camera || camera.isCamera !== true) {
    throw new TypeError("createMeteorField: `camera` must be a Three.js camera");
  }

  const size = clampPoolSize(poolSize);
  const seedValue = normalizeSeed(seed);
  let rng = createRng(seedValue);

  // ── static instanced quad: position.xy is (along 0→1, across 0→1) in the vertex shader ──
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.name = "MeteorFieldGeometry";
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3,
  ));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = size;

  // ── fixed instance buffers: rewritten in place every frame, never reallocated ──
  const arrHead = new Float32Array(size * 3);
  const arrDir = new Float32Array(size * 2);
  const arrShape = new Float32Array(size * 3);
  const arrColor = new Float32Array(size * 3);
  const arrHeadColor = new Float32Array(size * 3);
  const arrParams = new Float32Array(size * 4);

  const attrHead = new THREE.InstancedBufferAttribute(arrHead, 3).setUsage(THREE.DynamicDrawUsage);
  const attrDir = new THREE.InstancedBufferAttribute(arrDir, 2).setUsage(THREE.DynamicDrawUsage);
  const attrShape = new THREE.InstancedBufferAttribute(arrShape, 3).setUsage(THREE.DynamicDrawUsage);
  const attrColor = new THREE.InstancedBufferAttribute(arrColor, 3).setUsage(THREE.DynamicDrawUsage);
  const attrHeadColor = new THREE.InstancedBufferAttribute(arrHeadColor, 3).setUsage(THREE.DynamicDrawUsage);
  const attrParams = new THREE.InstancedBufferAttribute(arrParams, 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aHead", attrHead);
  geometry.setAttribute("aDir", attrDir);
  geometry.setAttribute("aShape", attrShape);
  geometry.setAttribute("aColor", attrColor);
  geometry.setAttribute("aHeadColor", attrHeadColor);
  geometry.setAttribute("aParams", attrParams);

  const uniforms = { uTime: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    name: "MeteorFieldMaterial",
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
  mesh.name = "MeteorFieldMesh";
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = -1; // additive + depth-tested, so it plays nicely behind the tree
  mesh.visible = false;

  const group = new THREE.Group();
  group.name = "MeteorField";
  group.add(mesh);

  const palette = PALETTES.map((p) => ({ tail: new THREE.Color(p.tail), head: new THREE.Color(p.head) }));

  // ── reusable pool slots (plain objects, never reallocated) ──
  const slots = new Array(size);
  for (let i = 0; i < size; i++) {
    slots[i] = {
      active: false, age: 0, tier: 0, dir: 1, x0: 0, y0: 0, dx: 0, dy: 0, tau: 0.5,
      life: 3, fadeIn: 0.1, fadeOut: 0.36, depth: 38, sigma: 0.004, flareK: 7,
      intensity: 1, roll: 0, phase: 0, flareGain: 0.9, color: 0,
    };
  }

  // ── state ──
  let disposed = false;
  let activeCount = 0;
  let spawnedTotal = 0;
  let cursor = 0;
  let timer = initialSpawnDelay(rng());
  let wasDisabled = false;

  function clearSlot(i) {
    const j3 = i * 3;
    const j2 = i * 2;
    const j4 = i * 4;
    arrHead[j3] = 0; arrHead[j3 + 1] = 0; arrHead[j3 + 2] = 0;
    arrDir[j2] = 0; arrDir[j2 + 1] = 0;
    arrShape[j3] = 0; arrShape[j3 + 1] = 0; arrShape[j3 + 2] = 0;
    arrColor[j3] = 0; arrColor[j3 + 1] = 0; arrColor[j3 + 2] = 0;
    arrHeadColor[j3] = 0; arrHeadColor[j3 + 1] = 0; arrHeadColor[j3 + 2] = 0;
    arrParams[j4] = 0; arrParams[j4 + 1] = 0; arrParams[j4 + 2] = 0; arrParams[j4 + 3] = 0;
  }

  function clearDynamic(i) {
    const j3 = i * 3;
    const j2 = i * 2;
    const j4 = i * 4;
    arrHead[j3] = 0; arrHead[j3 + 1] = 0; arrHead[j3 + 2] = 0;
    arrDir[j2] = 0; arrDir[j2 + 1] = 0;
    arrShape[j3] = 0; arrShape[j3 + 1] = 0; arrShape[j3 + 2] = 0;
    arrParams[j4] = 0;
  }

  function markDynamicDirty() {
    attrHead.needsUpdate = true;
    attrDir.needsUpdate = true;
    attrShape.needsUpdate = true;
    attrParams.needsUpdate = true;
  }

  function markAllDirty() {
    attrHead.needsUpdate = true;
    attrDir.needsUpdate = true;
    attrShape.needsUpdate = true;
    attrColor.needsUpdate = true;
    attrHeadColor.needsUpdate = true;
    attrParams.needsUpdate = true;
  }

  function deactivateSlot(i) {
    const slot = slots[i];
    if (!slot.active) return;
    slot.active = false;
    slot.age = 0;
    activeCount -= 1;
    clearDynamic(i);
  }

  function spawnSlot(i) {
    const slot = slots[i];
    const aspect = Number.isFinite(camera.aspect) && camera.aspect > 0 ? camera.aspect : 1.6;
    drawMeteorPlan(rng, aspect, slot);
    slot.active = true;
    slot.age = 0;
    activeCount += 1;
    spawnedTotal += 1;

    const col = palette[slot.color];
    const j3 = i * 3;
    const j4 = i * 4;
    arrColor[j3] = col.tail.r; arrColor[j3 + 1] = col.tail.g; arrColor[j3 + 2] = col.tail.b;
    arrHeadColor[j3] = col.head.r; arrHeadColor[j3 + 1] = col.head.g; arrHeadColor[j3 + 2] = col.head.b;
    arrParams[j4] = 0;
    arrParams[j4 + 1] = slot.roll;
    arrParams[j4 + 2] = slot.phase;
    arrParams[j4 + 3] = slot.flareGain;
    // head/dir/shape stay collapsed until the next update() writes them (intensity is 0 → invisible).
    arrShape[j3] = 0; arrShape[j3 + 1] = 0; arrShape[j3 + 2] = 0;
    attrColor.needsUpdate = true;
    attrHeadColor.needsUpdate = true;
    attrShape.needsUpdate = true;
    attrParams.needsUpdate = true;
  }

  /** Spawn up to `count` meteors immediately from the pool. Returns how many were started. */
  function spawn(count = 1) {
    if (disposed) return 0;
    let n = Math.floor(Number(count));
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (n > size) n = size;
    let made = 0;
    for (let k = 0; k < n; k++) {
      let found = -1;
      for (let s = 0; s < size; s++) {
        const i = (cursor + s) % size;
        if (!slots[i].active) {
          found = i;
          break;
        }
      }
      if (found < 0) break;
      cursor = (found + 1) % size;
      spawnSlot(found);
      made += 1;
    }
    return made;
  }

  /**
   * Stage one explicit meteor plan for a composed still/export (no RNG, no cadence).
   * Coordinates are the module's normalised-screen units (x right, y up, ±1 edges);
   * x0,y0 is the tail tip at u=0 and dx,dy is the head's full travel vector. Call
   * update(dt, ...) afterwards to write the visible frame; reset() cleans the pool.
   * @param {object} plan
   * @returns {boolean}
   */
  function spawnPreview(plan = {}) {
    if (disposed) return false;
    let found = -1;
    for (let s = 0; s < size; s++) {
      const i = (cursor + s) % size;
      if (!slots[i].active) { found = i; break; }
    }
    if (found < 0) return false;
    const num = (v, fb) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
    const slot = slots[found];
    slot.active = true;
    slot.age = Math.max(0, num(plan.age, 0));
    slot.tier = clamp(Math.round(num(plan.tier, 2)), 0, 2);
    slot.dir = plan.dir === 1 ? 1 : -1;
    slot.x0 = clamp(num(plan.x0, 0.55), -1.15, 1.15);
    slot.y0 = clamp(num(plan.y0, 0.55), -0.8, 0.9);
    slot.dx = clamp(num(plan.dx, -0.9), -1.8, 1.8);
    slot.dy = clamp(num(plan.dy, -0.16), -1.2, 1.2);
    slot.tau = clamp(num(plan.tau, 0.22), 0.05, 1.5);
    slot.life = Math.max(0.2, num(plan.life, 1.8));
    slot.fadeIn = Math.max(0.01, num(plan.fadeIn, 0.1));
    slot.fadeOut = Math.max(0.05, num(plan.fadeOut, 0.36));
    slot.depth = clamp(num(plan.depth, 36), METEOR_LIMITS.MIN_DEPTH, METEOR_LIMITS.MAX_DEPTH);
    slot.sigma = clamp(num(plan.sigma, 0.006), 0.001, 0.02);
    slot.flareK = clamp(num(plan.flareK, 7.8), 1, 12);
    slot.intensity = clamp(num(plan.intensity, 1.3), 0.2, 1.7);
    slot.roll = num(plan.roll, 0);
    slot.phase = num(plan.phase, 0);
    slot.flareGain = clamp(num(plan.flareGain, 0.9), 0.1, 1);
    const colorIdx = Math.round(num(plan.color, 0));
    slot.color = ((colorIdx % palette.length) + palette.length) % palette.length;
    cursor = (found + 1) % size;
    activeCount += 1;
    spawnedTotal += 1;

    const col = palette[slot.color];
    const j3 = found * 3;
    const j4 = found * 4;
    arrColor[j3] = col.tail.r; arrColor[j3 + 1] = col.tail.g; arrColor[j3 + 2] = col.tail.b;
    arrHeadColor[j3] = col.head.r; arrHeadColor[j3 + 1] = col.head.g; arrHeadColor[j3 + 2] = col.head.b;
    arrParams[j4] = 0;
    arrParams[j4 + 1] = slot.roll;
    arrParams[j4 + 2] = slot.phase;
    arrParams[j4 + 3] = slot.flareGain;
    attrColor.needsUpdate = true;
    attrHeadColor.needsUpdate = true;
    attrParams.needsUpdate = true;
    return true;
  }

  /** Deactivate everything, restore the seed stream and the initial grace timer. */
  function reset() {
    if (disposed) return;
    for (let i = 0; i < size; i++) {
      slots[i].active = false;
      slots[i].age = 0;
      clearSlot(i);
    }
    activeCount = 0;
    spawnedTotal = 0;
    cursor = 0;
    rng = createRng(seedValue);
    timer = initialSpawnDelay(rng());
    wasDisabled = false;
    uniforms.uTime.value = 0;
    mesh.visible = false;
    markAllDirty();
  }

  /**
   * Advance the field. Call once per rendered frame.
   * @param {number} dt seconds since the previous frame (clamped to MAX_STEP)
   * @param {number} time app clock in seconds, only used for a faint shimmer
   * @param {{galaxy?: number, enabled?: boolean}} [options]
   */
  function update(dt, time, options) {
    if (disposed) return;

    let step = Number(dt);
    if (!Number.isFinite(step) || step < 0) step = 0;
    if (step > METEOR_LIMITS.MAX_STEP) step = METEOR_LIMITS.MAX_STEP;

    const galaxyRaw = options ? Number(options.galaxy) : 0;
    const galaxy = Number.isFinite(galaxyRaw) ? clamp(galaxyRaw, 0, 1) : 0;
    const enabled = options && options.enabled !== undefined ? !!options.enabled : true;

    if (!enabled) {
      if (activeCount > 0) {
        for (let i = 0; i < size; i++) deactivateSlot(i);
        markDynamicDirty();
      }
      wasDisabled = true;
      mesh.visible = false;
      return;
    }
    if (wasDisabled) {
      wasDisabled = false;
      if (timer < 0.4) timer = 0.4; // no instant pop the frame a disabled field comes back
    }

    // ── automatic cadence: 2–4 s in tree mode, twice as often at galaxy = 1 ──
    timer -= step;
    if (step > 0 && timer <= 0) {
      if (activeCount < size) spawn(1);
      timer = spawnInterval(rng(), galaxy);
    }

    // ── read the visible frame straight from the camera projection ──
    // Unprojecting the four NDC corners of clip-z 0.5 gives rays at view depth 1, wherever the
    // frustum sits (fov, aspect, zoom, setViewOffset all included). No fixed pixel sizes.
    const e = camera.projectionMatrixInverse.elements;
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
    if (!(xR - xL > 1e-6 && yTop - yBot > 1e-6 && xL < xR && yBot < yTop)) {
      mesh.visible = false;
      return; // malformed projection — stay silent rather than draw garbage
    }

    const halfWUnit = (xR - xL) * 0.5;
    const halfHUnit = (yTop - yBot) * 0.5;
    const midXUnit = (xL + xR) * 0.5;
    const midYUnit = (yBot + yTop) * 0.5;
    const fullHUnit = yTop - yBot;

    uniforms.uTime.value = Number.isFinite(time) ? time : 0;

    for (let i = 0; i < size; i++) {
      const slot = slots[i];
      const j3 = i * 3;
      const j2 = i * 2;
      const j4 = i * 4;
      if (!slot.active) {
        clearDynamic(i);
        continue;
      }
      slot.age += step;
      const u = slot.age / slot.life;
      if (u >= 1) {
        deactivateSlot(i);
        continue;
      }

      const d = slot.depth;
      const halfW = halfWUnit * d;
      const halfH = halfHUnit * d;
      const anchorX = (midXUnit + slot.x0 * halfWUnit) * d;
      const anchorY = (midYUnit + slot.y0 * halfHUnit) * d;
      const tx = slot.dx * halfW;
      const ty = slot.dy * halfH;
      const travel = Math.sqrt(tx * tx + ty * ty) || 1e-6;
      const invTravel = 1 / travel;
      const p = travelProgress(u);

      arrHead[j3] = anchorX + (slot.tau + p) * tx;
      arrHead[j3 + 1] = anchorY + (slot.tau + p) * ty;
      arrHead[j3 + 2] = -d;
      arrDir[j2] = tx * invTravel;
      arrDir[j2 + 1] = ty * invTravel;
      const sigma = slot.sigma * fullHUnit * d;
      arrShape[j3] = slot.tau * travel;
      arrShape[j3 + 1] = sigma;
      arrShape[j3 + 2] = sigma * slot.flareK;
      arrParams[j4] = slot.intensity * lifecycleEnvelope(slot, u);
    }

    markDynamicDirty();
    mesh.visible = activeCount > 0;
  }

  /** Release GPU geometry + material and detach from the camera. Safe to call twice. */
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (let i = 0; i < size; i++) {
      slots[i].active = false;
      slots[i].age = 0;
    }
    activeCount = 0;
    mesh.visible = false;
    group.remove(mesh);
    if (group.parent) group.removeFromParent();
    geometry.dispose();
    material.dispose();
  }

  return {
    group,
    update,
    spawn,
    spawnPreview,
    reset,
    dispose,
    // read-only diagnostics (not part of the moving parts; handy for QA)
    poolSize: size,
    get activeCount() { return activeCount; },
    get spawnedTotal() { return spawnedTotal; },
  };
}
