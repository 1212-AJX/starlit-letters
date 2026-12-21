// ─────────────────────────────────────────────────────────────
// 星愿来信 · v1.2 「极光冬夜长卷」
// js/valley-sky.js — original procedural backdrop + aurora overlay.
//
//   paintValleyBackdrop(canvas, { quality = 'high', seed = 20261225 } = {})
//     Paints a full, opaque, hand-illustrated winter-night panorama into an
//     already-sized 2D canvas (pure Canvas2D; this half never imports three).
//
//   createAuroraOverlay({ THREE, camera, quality = 'high', seed = 20261225 } = {})
//     → { mesh, update(time, { galaxy, dim, reduced }), setQuality(q), dispose() }
//     A camera-facing far plane carrying a slow additive aurora shader. The
//     caller adds `mesh` to the scene; the plane follows the camera itself,
//     sits far behind every foreground object (depthTest on, depthWrite off,
//     renderOrder -20) and draws before the other transparent layers.
//
// Everything here is original procedural drawing: no image assets, no text,
// no tree, no photos. Palette: ink night #070B1D, emerald #43DC9C/#169B58,
// ice #79E5FF, snow white, warm gold #FFD69B, a little violet #BB9BFF and
// berry. All composition anchors are normalised so 16:10, 16:9 and 9:19.5
// (and sizes in between) keep their own quiet title / tree bay.
// ─────────────────────────────────────────────────────────────

const TAU = Math.PI * 2;
const DEFAULT_SEED = 20261225;
const DEFAULT_QUALITY = 'high';

const QUALITY_TABLE = {
  low: {
    skyPixels: 72000, auroraPixels: 40000, terrainPixels: 110000,
    fieldStars: 820, bandStars: 500, glints: 5,
    rays: 64, hems: 48, knots: 5,
    forestFar: 0.56, forestNear: 0.55, forestBase: 0.62,
    drifts: 3, sparkles: 240, grass: 14, grain: 0.45,
  },
  balanced: {
    skyPixels: 140000, auroraPixels: 82000, terrainPixels: 235000,
    fieldStars: 1500, bandStars: 940, glints: 11,
    rays: 132, hems: 96, knots: 7,
    forestFar: 0.8, forestNear: 0.8, forestBase: 0.8,
    drifts: 4, sparkles: 480, grass: 26, grain: 0.74,
  },
  high: {
    skyPixels: 230000, auroraPixels: 136000, terrainPixels: 400000,
    fieldStars: 2450, bandStars: 1600, glints: 20,
    rays: 228, hems: 168, knots: 9,
    forestFar: 1, forestNear: 1, forestBase: 1,
    drifts: 5, sparkles: 840, grass: 42, grain: 1,
  },
};

// ─────────────────────────────────────────────────────────────
// Tiny shared helpers
// ─────────────────────────────────────────────────────────────
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(a, b, x) {
  if (a === b) return x < a ? 0 : 1;
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
const bell = (x) => Math.exp(-x * x);
const bell2 = (x, w) => Math.exp(-(x * x) / (w * w));

function normalizeQuality(q) {
  const k = String(q == null ? DEFAULT_QUALITY : q).toLowerCase();
  return k === 'low' || k === 'balanced' || k === 'high' ? k : DEFAULT_QUALITY;
}
function sanitizeSeed(seed) {
  const n = Number(seed);
  if (!Number.isFinite(n)) return DEFAULT_SEED >>> 0;
  return n >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth value-noise on a shuffled lattice. fbm is normalised to 0..1.
function makeNoise(seed) {
  const rng = mulberry32(seed);
  const perm = new Uint8Array(512);
  const val = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    perm[i] = i;
    val[i] = rng();
  }
  for (let i = 255; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];

  function noise(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const X = xi & 255;
    const Y = yi & 255;
    const a = val[perm[X + perm[Y]]];
    const b = val[perm[X + 1 + perm[Y]]];
    const c = val[perm[X + perm[Y + 1]]];
    const d = val[perm[X + 1 + perm[Y + 1]]];
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function fbm(x, y, oct) {
    let s = 0;
    let a = 1;
    let n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * noise(x, y);
      n += a;
      const nx = x * 2.03 + 17.13;
      const ny = y * 2.03 - 9.41;
      x = nx;
      y = ny;
      a *= 0.5;
    }
    return s / n;
  }
  return { noise, fbm };
}

function allocCanvas(doc, w, h) {
  const c = doc.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// Piecewise curve: mostly linear, slightly rounded at the knots so ridgelines
// do not read as a polyline before the fractal detail goes on top.
function makeCurve(points, smoothAmount = 0.4) {
  const n = points.length;
  return function curve(u) {
    if (u <= points[0][0]) return points[0][1];
    if (u >= points[n - 1][0]) return points[n - 1][1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (points[mid][0] <= u) lo = mid;
      else hi = mid;
    }
    const a = points[lo];
    const b = points[hi];
    let t = (u - a[0]) / (b[0] - a[0]);
    t = (1 - smoothAmount) * t + smoothAmount * t * t * (3 - 2 * t);
    return a[1] + (b[1] - a[1]) * t;
  };
}

// Soft elliptical glow (uses the current composite mode of the context).
function softGlow(ctx, cx, cy, rx, ry, rgb, alpha, inner = 0) {
  if (!(rx > 0) || !(ry > 0) || !(alpha > 0)) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, inner, 0, 0, 1);
  g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`);
  g.addColorStop(0.34, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(alpha * 0.58).toFixed(4)})`);
  g.addColorStop(0.64, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(alpha * 0.22).toFixed(4)})`);
  g.addColorStop(0.86, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(alpha * 0.055).toFixed(4)})`);
  g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(-1.08, -1.08, 2.16, 2.16);
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// Landscape layout (all values normalised to the canvas)
// ─────────────────────────────────────────────────────────────
// Far ridge: low, quiet foothills on the left; the real massif rises on the
// right so the title corner stays calm. Base meets the snow line ~0.70.
// Hand-cut, angular alpine skylines (x, y). The left side stays low and quiet
// for the title; the right side carries the twin hero massifs. A little
// fractal grain is added on top in the field pass.
const LAND_FAR = [
  [-0.02, 0.632], [0.04, 0.615], [0.085, 0.628], [0.125, 0.607], [0.175, 0.625],
  [0.225, 0.614], [0.28, 0.628], [0.34, 0.624], [0.40, 0.634], [0.46, 0.626],
  [0.51, 0.638], [0.555, 0.628], [0.595, 0.605], [0.625, 0.586], [0.648, 0.6],
  [0.672, 0.552], [0.695, 0.57], [0.715, 0.505], [0.733, 0.53], [0.752, 0.546],
  [0.778, 0.527], [0.805, 0.55], [0.83, 0.525], [0.855, 0.545], [0.875, 0.503],
  [0.897, 0.464], [0.915, 0.5], [0.935, 0.49], [0.955, 0.515], [0.975, 0.5],
  [1.0, 0.525], [1.04, 0.52],
];
const LAND_NEAR = [
  [-0.02, 0.668], [0.05, 0.655], [0.10, 0.667], [0.16, 0.655], [0.22, 0.67],
  [0.29, 0.66], [0.36, 0.673], [0.43, 0.665], [0.50, 0.676], [0.56, 0.665],
  [0.61, 0.642], [0.655, 0.658], [0.69, 0.625], [0.725, 0.64], [0.752, 0.603],
  [0.772, 0.574], [0.795, 0.6], [0.815, 0.588], [0.84, 0.605], [0.862, 0.578],
  [0.888, 0.6], [0.915, 0.593], [0.94, 0.61], [0.97, 0.6], [1.0, 0.615],
  [1.04, 0.61],
];
// Portrait: the snowfield begins around y≈0.60, the forest line sits just
// above it and the two mountain layers live in 0.45–0.60.
const TALL_FAR = [
  [-0.02, 0.56], [0.05, 0.545], [0.11, 0.557], [0.17, 0.54], [0.24, 0.556],
  [0.31, 0.548], [0.38, 0.56], [0.45, 0.55], [0.52, 0.56], [0.575, 0.54],
  [0.615, 0.52], [0.645, 0.498], [0.67, 0.492], [0.695, 0.512], [0.722, 0.505],
  [0.75, 0.525], [0.78, 0.512], [0.81, 0.531], [0.84, 0.518], [0.875, 0.53],
  [0.905, 0.512], [0.935, 0.53], [0.965, 0.518], [1.0, 0.535], [1.04, 0.53],
];
const TALL_NEAR = [
  [-0.02, 0.585], [0.05, 0.574], [0.11, 0.584], [0.18, 0.574], [0.25, 0.585],
  [0.32, 0.576], [0.40, 0.586], [0.48, 0.577], [0.55, 0.57], [0.59, 0.558],
  [0.625, 0.57], [0.65, 0.548], [0.68, 0.566], [0.71, 0.552], [0.745, 0.56],
  [0.775, 0.548], [0.805, 0.56], [0.84, 0.548], [0.88, 0.56], [0.915, 0.55],
  [0.95, 0.563], [0.98, 0.555], [1.04, 0.565],
];

function buildLayout(aspect) {
  const tall = aspect < 0.84;
  const horizon = tall ? 0.600 : 0.699;
  const farBase = makeCurve(tall ? TALL_FAR : LAND_FAR, 0.26);
  const nearBase = makeCurve(tall ? TALL_NEAR : LAND_NEAR, 0.26);
  const snowTop = (u) =>
    horizon +
    (tall ? 0.0038 : 0.0085) * Math.sin(u * (tall ? 6.2 : 4.6) + 0.9) +
    (tall ? 0.0018 : 0.0038) * Math.sin(u * 13.0 + 2.1) -
    (tall ? 0 : 0.014) * bell2(u - 0.86, 0.15);
  const gal = tall
    ? { y0: 0.024, slope: 0.40, amp: 0.026, freq: 4.2, phase: 0.25, width: 0.068 }
    : { y0: 0.008, slope: 0.43, amp: 0.038, freq: 4.7, phase: 0.3, width: 0.079 };
  const galaxyY = (u) => gal.y0 + gal.slope * u + gal.amp * Math.sin(u * gal.freq + gal.phase);
  return { aspect, tall, horizon, farBase, nearBase, snowTop, gal, galaxyY };
}

// ─────────────────────────────────────────────────────────────
// Curtain specifications shared by the painted field and the fine strokes
// ─────────────────────────────────────────────────────────────
function buildCurtains(L) {
  const tall = L.tall;
  const sm = (a, b, x) => smoothstep(a, b, x);
  if (tall) {
    return [
      {
        name: 'back',
        hem: (u) => 0.202 + 0.026 * Math.sin(u * 5.3 + 2.3) + 0.011 * Math.sin(u * 13.1 + 0.2),
        env: (u) => 0.9 * sm(-0.08, 0.08, u) * (1 - sm(0.72, 0.98, u)) * (0.55 + 0.45 * Math.pow(Math.sin(u * 6.4 + 0.8), 2)),
        decay: 0.062, strength: 0.62, freq: 11.5,
        colHem: [82, 178, 190], colTop: [78, 132, 202],
      },
      {
        name: 'main',
        hem: (u) => 0.300 + 0.036 * Math.sin(u * 5.2 - 0.45) + 0.014 * Math.sin(u * 11.4 + 0.95) + 0.005 * Math.sin(u * 25.0 + 0.4),
        env: (u) => 0.88 * sm(-0.04, 0.14, u) * (1 - sm(0.82, 1.03, u)) * (0.62 + 0.38 * Math.pow(Math.sin(u * 6.0 + 0.3), 2)) * (0.88 + 0.12 * Math.sin(u * 16.0)),
        decay: 0.078, strength: 1, freq: 12.5,
        colHem: [72, 214, 150], colTop: [92, 172, 196],
      },
      {
        name: 'violet',
        hem: (u) => 0.236 + 0.030 * Math.sin(u * 5.9 + 1.9) + 0.011 * Math.sin(u * 14.1 + 0.5),
        env: (u) => 0.74 * (0.95 * bell2(u - 0.83, 0.17) + 0.25 * bell2(u - 0.52, 0.10)) * (0.7 + 0.3 * Math.sin(u * 17.0 + 0.2)),
        decay: 0.056, strength: 0.58, freq: 15.0,
        colHem: [174, 124, 232], colTop: [96, 106, 206],
      },
      {
        name: 'rose',
        hem: (u) => 0.242 + 0.026 * Math.sin(u * 6.4 + 0.7) + 0.010 * Math.sin(u * 15.1 + 1.2),
        env: (u) => 0.8 * (bell2(u - 0.085, 0.11) * 0.95 + 0.45 * bell2(u - 0.3, 0.08)),
        decay: 0.05, strength: 0.46, freq: 16.0,
        colHem: [214, 132, 168], colTop: [150, 96, 180],
      },
      {
        name: 'echo',
        hem: (u) => 0.402 + 0.024 * Math.sin(u * 6.1 + 2.5) + 0.009 * Math.sin(u * 13.6 + 0.3),
        env: (u) => 0.8 * sm(0.06, 0.28, u) * (1 - sm(0.86, 1.04, u)) * (0.5 + 0.5 * Math.pow(Math.sin(u * 8.3 + 0.7), 2)),
        decay: 0.036, strength: 0.4, freq: 14.0,
        colHem: [68, 186, 158], colTop: [60, 126, 162],
      },
    ];
  }
  return [
    {
      name: 'back',
      hem: (u) => 0.222 + 0.030 * Math.sin(u * 5.4 + 2.1) + 0.012 * Math.sin(u * 12.7 + 0.4),
      env: (u) => 0.86 * sm(-0.08, 0.10, u) * (1 - sm(0.44, 0.70, u)) * (0.55 + 0.45 * Math.pow(Math.sin(u * 7.2 + 1.0), 2)),
      decay: 0.075, strength: 0.62, freq: 14.5,
      colHem: [82, 178, 190], colTop: [76, 132, 202],
    },
    {
      name: 'main',
      hem: (u) => 0.322 + 0.046 * Math.sin(u * 5.05 - 0.55) + 0.018 * Math.sin(u * 11.3 + 1.15) + 0.006 * Math.sin(u * 26.0 + 0.3),
      env: (u) => 0.94 * sm(0.15, 0.33, u) * (1 - sm(0.885, 1.05, u)) * (0.62 + 0.38 * Math.pow(Math.sin(u * 6.3 + 0.2), 2)) * (0.86 + 0.14 * Math.sin(u * 17.0)),
      decay: 0.098, strength: 1, freq: 15.5,
      colHem: [72, 214, 150], colTop: [92, 174, 196],
    },
    {
      name: 'violet',
      hem: (u) => 0.252 + 0.032 * Math.sin(u * 6.0 + 1.85) + 0.012 * Math.sin(u * 14.3 + 0.5),
      env: (u) => 0.72 * sm(0.56, 0.72, u) * (1 - sm(0.9, 1.04, u)) * (0.55 + 0.45 * Math.pow(Math.sin(u * 9.4 + 0.9), 2)),
      decay: 0.068, strength: 0.58, freq: 19.0,
      colHem: [174, 124, 232], colTop: [96, 106, 206],
    },
    {
      name: 'rose',
      hem: (u) => 0.262 + 0.028 * Math.sin(u * 6.6 + 0.7) + 0.010 * Math.sin(u * 15.3 + 1.2),
      env: (u) => clamp(0.84 * (0.95 * bell2(u - 0.075, 0.085) + 0.5 * bell2(u - 0.97, 0.07)), 0, 1),
      decay: 0.058, strength: 0.5, freq: 20.0,
      colHem: [214, 132, 168], colTop: [150, 96, 180],
    },
    {
      name: 'echo',
      hem: (u) => 0.452 + 0.026 * Math.sin(u * 6.1 + 2.5) + 0.010 * Math.sin(u * 13.4 + 0.3),
      env: (u) => 0.84 * sm(0.38, 0.58, u) * (1 - sm(0.94, 1.07, u)) * (0.5 + 0.5 * Math.pow(Math.sin(u * 8.0 + 0.6), 2)),
      decay: 0.04, strength: 0.42, freq: 17.5,
      colHem: [68, 188, 160], colTop: [60, 128, 164],
    },
  ];
}

// Shared safety falloffs: the title corner is kept dark and calm, and the bay
// behind the tree is smaller and quieter than the rest of the sky.
function starFalloff(x, y) {
  const title = (1 - smoothstep(0.25, 0.49, x)) * smoothstep(0.48, 0.66, y);
  const pocket = bell2(x - 0.545, 0.16) * bell2(y - 0.43, 0.22);
  return clamp(1 - 0.88 * title - 0.45 * pocket, 0.03, 1);
}
function centerPocket(x, y) {
  return 1 - 0.4 * bell2(x - 0.545, 0.16) * bell2(y - 0.43, 0.22);
}

// ─────────────────────────────────────────────────────────────
// 1 · Sky & Milky Way field (low-res ImageData, scaled with smoothing)
// ─────────────────────────────────────────────────────────────
function buildSkyField(doc, fw, fh, L, seed) {
  const c = allocCanvas(doc, fw, fh);
  const g = c.getContext('2d');
  const img = g.createImageData(fw, fh);
  const data = img.data;
  const { noise, fbm } = makeNoise(seed ^ 0x3c6ef372);
  const { tall, aspect, horizon, gal, galaxyY } = L;

  for (let j = 0; j < fh; j++) {
    const v = (j + 0.5) / fh;
    const rowOff = j * fw * 4;
    for (let i = 0; i < fw; i++) {
      const u = (i + 0.5) / fw;
      const idx = rowOff + i * 4;

      // ---- ink-teal night gradient -------------------------------------
      let r, gr, bl;
      if (v < 0.30) {
        const t = smoothstep(0, 0.30, v);
        r = lerp(7, 10, t); gr = lerp(11, 18, t); bl = lerp(30, 43, t);
      } else if (v < 0.56) {
        const t = smoothstep(0.30, 0.56, v);
        r = lerp(10, 13, t); gr = lerp(18, 32, t); bl = lerp(43, 56, t);
      } else {
        const t = smoothstep(0.56, horizon + 0.02, v);
        r = lerp(13, 22, t); gr = lerp(32, 54, t); bl = lerp(56, 70, t);
      }

      // faint vertical atmosphere: deeper ink at the very top, a breath of
      // teal near the mountains and a muted violet bloom upper right.
      const topDark = 1 - 0.18 * smoothstep(0.24, 0.0, v);
      r *= topDark; gr *= topDark; bl *= topDark;
      const tealGlow = bell2(u - 0.66, 0.36) * bell2(v - 0.55, 0.18);
      r += tealGlow * 5; gr += tealGlow * 20; bl += tealGlow * 21;
      const blueBloom = bell2(u - 0.86, 0.27) * bell2(v - 0.12, 0.22);
      r += blueBloom * 5; gr += blueBloom * 9; bl += blueBloom * 25;
      const violetBloom = bell2(u - 0.1, 0.28) * bell2(v - 0.16, 0.22);
      r += violetBloom * 13; gr += violetBloom * 8; bl += violetBloom * 25;
      const horizonHaze = bell2(v - horizon, 0.05) * (0.42 + 0.58 * bell2(u - 0.7, 0.36));
      r += horizonHaze * 12; gr += horizonHaze * 28; bl += horizonHaze * 32;

      // ---- Milky Way: upper-left → centre-right -------------------------
      const yc = galaxyY(u);
      const spread = gal.width * (0.82 + 0.3 * Math.sin(u * 4.9 + 1.0));
      const warp = fbm(u * 2.7 + 1.9, v * 3.9 + 0.7, 3) - 0.5;
      const tt = (v - yc) / spread + warp * 0.56;
      const envX = 0.30 + 0.92 * bell2(u - 0.16, 0.25) + 0.56 * bell2(u - 0.73, 0.24);
      const env = Math.exp(-tt * tt * 1.12) * envX;
      if (env > 0.012) {
        const flow = fbm(u * 3.1 + tt * 1.5 + 3.7, v * 4.4 - tt * 1.1, 3) - 0.5;
        const gas = fbm(u * 8.3 + 2.8 * flow + tt * 2.3, v * 6.0 + 2.4 * flow + tt * 1.5, 4);
        const fine = fbm(u * 27.0 + tt * 5.0, v * 46.0 - tt * 2.0, 2);
        // winding dark dust lane with feathered edges
        const laneT = tt + 0.24 * Math.sin(u * 8.3 + 0.9) + 0.42 * (fbm(u * 4.1 + 5.0, v * 4.8 + 2.0, 3) - 0.5);
        const lane = Math.exp(-(laneT * laneT) / 0.07) * (0.3 + 0.7 * fbm(u * 15.0, v * 21.0, 2));
        const dustAtten = 1 - 0.82 * lane;
        const core = Math.exp(-tt * tt * 3.0);
        const warm = smoothstep(0.36, 0.76, fbm(u * 2.3 + 8.0, v * 3.0 + 1.2, 2)) * (0.42 + 0.58 * core);
        const glow = env * (0.15 + 0.92 * gas * gas + 0.34 * fine * gas) * dustAtten * centerPocket(u, v);
        const halo = env * 0.24 * dustAtten * centerPocket(u, v);

        // cool blue → violet/rose inside the stream → pale ivory knots
        let cr = lerp(40, 112, clamp(core * 0.85 + warm * 0.25, 0, 1));
        let cg = lerp(84, 86, clamp(core * 0.85 + warm * 0.25, 0, 1));
        let cb = lerp(140, 184, clamp(core * 0.85 + warm * 0.25, 0, 1));
        const roseMix = clamp(core * warm * 0.95, 0, 1);
        cr = lerp(cr, 196, roseMix); cg = lerp(cg, 106, roseMix); cb = lerp(cb, 150, roseMix);
        const ivory = clamp((gas - 0.57) * 2.2, 0, 1) * core * 0.42;
        cr += ivory * 46; cg += ivory * 40; cb += ivory * 28;
        const amt = halo * 0.46 + glow * 0.72;
        r += cr * amt; gr += cg * amt; bl += cb * amt;
      }

      data[idx] = r < 0 ? 0 : r > 255 ? 255 : r;
      data[idx + 1] = gr < 0 ? 0 : gr > 255 ? 255 : gr;
      data[idx + 2] = bl < 0 ? 0 : bl > 255 ? 255 : bl;
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

// ─────────────────────────────────────────────────────────────
// 2 · Aurora field (transparent ImageData with additive colours)
// ─────────────────────────────────────────────────────────────
function buildAuroraField(doc, aw, ah, L, seed, curtains) {
  const c = allocCanvas(doc, aw, ah);
  const g = c.getContext('2d');
  const img = g.createImageData(aw, ah);
  const data = img.data;
  const { noise, fbm } = makeNoise(seed ^ 0x1f83d9ab);
  const horizon = L.horizon;
  const cols = aw;
  const hems = curtains.map((cur) => {
    const a = new Float32Array(cols);
    const e = new Float32Array(cols);
    for (let i = 0; i < cols; i++) {
      const u = (i + 0.5) / cols;
      a[i] = cur.hem(u);
      e[i] = clamp(cur.env(u), 0, 1);
    }
    return { hem: a, env: e };
  });
  const pocketCols = new Float32Array(cols);
  for (let i = 0; i < cols; i++) {
    const u = (i + 0.5) / cols;
    pocketCols[i] = 1 - 0.36 * bell2(u - 0.545, 0.16);
  }

  for (let j = 0; j < ah; j++) {
    const v = (j + 0.5) / ah;
    for (let i = 0; i < cols; i++) {
      const u = (i + 0.5) / cols;
      let ar = 0, ag = 0, ab = 0;
      // shared vertical light fibres, stretched along y
      const w1 = fbm(u * 2.9 + 2.1, v * 2.2 + 0.6, 2) - 0.5;
      const bend = 0.02 * Math.sin(v * 8.0 + u * 5.0 + 0.7);
      const sx = (u + bend + w1 * 0.085 + 1) * 17.0;
      const sy = v * 1.15 + 3.3;
      const s1 = fbm(sx, sy, 4);
      const s2 = fbm(sx * 2.35 + 11.4, sy * 1.5 + 1.9, 2);
      const fibre = clamp(smoothstep(0.36, 0.7, s1) * (0.5 + 0.72 * s2), 0, 1);
      const fibreCore = fibre * fibre;
      const pocket = pocketCols[i];

      for (let k = 0; k < curtains.length; k++) {
        const cur = curtains[k];
        const env = hems[k].env[i];
        if (env < 0.012) continue;
        const d = hems[k].hem[i] - v;
        if (d < -0.055 || d > 0.42) continue;
        const lower = smoothstep(-0.0022, 0.0055, d);
        const dd = d > 0 ? d : 0;
        const fade = Math.exp(-dd / cur.decay);
        const body = lower * fade * (0.11 + 1.06 * fibre + 0.46 * fibreCore);
        const hemLine = Math.exp(-Math.abs(d) / 0.0072) * (0.22 + 0.62 * smoothstep(0.3, 0.76, s1));
        const below = d < 0 ? Math.exp(d / 0.022) * 0.36 * (0.5 + 0.5 * fibre) : 0;
        const haze = Math.exp(-dd * 2.3) * 0.14;
        const strength = cur.strength * env * pocket * 0.98;
        const topMix = clamp(smoothstep(0.0, 0.16, d) * 0.85 + fibre * 0.15, 0, 1);
        const ch = cur.colHem;
        const ct = cur.colTop;
        const cr = lerp(ch[0], ct[0], topMix);
        const cg = lerp(ch[1], ct[1], topMix);
        const cb = lerp(ch[2], ct[2], topMix);
        const amt = strength * (body * 0.95 + hemLine * 0.95 + below * 0.46 + haze);
        ar += cr * amt;
        ag += cg * amt;
        ab += cb * amt;
      }

      // near-horizon softer emerald bounce under the main band (only sky)
      if (v > 0.46 && v < horizon + 0.01) {
        const bounce = bell2(v - 0.52, 0.055) * (0.25 + 0.75 * bell2(u - 0.7, 0.28));
        ar += bounce * 6; ag += bounce * 24; ab += bounce * 20;
      }

      const idx = (j * cols + i) * 4;
      data[idx] = ar > 255 ? 255 : ar;
      data[idx + 1] = ag > 255 ? 255 : ag;
      data[idx + 2] = ab > 255 ? 255 : ab;
      data[idx + 3] = 255; // copied with 'lighter' — rgb is already the additive light
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

// ─────────────────────────────────────────────────────────────
// 3 · Mountain and snowfield field (alpha ImageData)
// ─────────────────────────────────────────────────────────────
const FAR_COL = {
  shadow: [20, 42, 76], light: [96, 128, 160], rim: [184, 212, 234],
  rock: [12, 26, 50], haze: [30, 64, 88],
};
const NEAR_COL = {
  shadow: [8, 22, 46], light: [58, 92, 126], rim: [152, 192, 220],
  rock: [5, 14, 30], haze: [20, 48, 70],
};

function buildTerrainField(doc, fw, fh, L, seed) {
  const c = allocCanvas(doc, fw, fh);
  const g = c.getContext('2d');
  const img = g.createImageData(fw, fh);
  const data = img.data;
  const { noise, fbm } = makeNoise(seed ^ 0x5be0cd19);
  const { tall, aspect } = L;
  const du = 1 / fw;
  const farY = new Float32Array(fw);
  const nearY = new Float32Array(fw);
  const snowY = new Float32Array(fw);
  const farLit = new Float32Array(fw);
  const nearLit = new Float32Array(fw);

  for (let i = 0; i < fw; i++) {
    const u = (i + 0.5) / fw;
    snowY[i] = L.snowTop(u);
    farY[i] = L.farBase(u) +
      (fbm(u * 19.0 + 2.3, 1.7, 3) - 0.5) * (tall ? 0.012 : 0.015) +
      (fbm(u * 68.0 + 0.4, 4.1, 2) - 0.5) * (tall ? 0.004 : 0.005) +
      (noise(u * 150.0 + 0.7, 3.1) - 0.5) * 0.0022;
    nearY[i] = L.nearBase(u) +
      (fbm(u * 17.0 + 7.7, 2.4, 3) - 0.5) * (tall ? 0.011 : 0.014) +
      (fbm(u * 60.0 + 1.9, 6.6, 2) - 0.5) * (tall ? 0.004 : 0.005) +
      (noise(u * 140.0 + 6.1, 1.3) - 0.5) * 0.002;
  }
  for (let i = 0; i < fw; i++) {
    const i0 = (i - 2 + fw) % fw;
    const i1 = (i + 2) % fw;
    const sf = (farY[i1] - farY[i0]) / (4 * du);
    const sn = (nearY[i1] - nearY[i0]) / (4 * du);
    farLit[i] = clamp(0.47 - sf * 0.33 + 0.16 * (noise(i * 0.31 + 2.2, 6.1) - 0.5), 0, 1);
    nearLit[i] = clamp(0.46 - sn * 0.32 + 0.18 * (noise(i * 0.27 + 7.9, 2.8) - 0.5), 0, 1);
  }

  for (let j = 0; j < fh; j++) {
    const v = (j + 0.5) / fh;
    const rowOff = j * fw * 4;
    for (let i = 0; i < fw; i++) {
      const u = (i + 0.5) / fw;
      const idx = rowOff + i * 4;
      let r = 0, gg = 0, bl = 0, a = 0;

      // ------------- far snow mountain -------------
      const df = v - farY[i];
      if (df > -0.0025) {
        const cov = smoothstep(-0.0018, 0.0016, df);
        const d = df > 0 ? df : 0;
        const n1 = fbm(u * 20.0 + 1.7, v * 29.0 + 4.2, 3);
        const gully = 1 - Math.abs(2 * fbm(u * 33.0 + v * 11.0 + 2.2, v * 16.0 - u * 13.0, 3) - 1);
        const n2 = fbm(u * 72.0 + 5.0, v * 116.0 + 3.0, 2);
        const lit = smoothstep(0.2, 0.8, farLit[i] + (n1 - 0.5) * 0.22);
        let sh = 0.03 + 0.93 * lit;
        sh += (n1 - 0.5) * 0.24;
        sh += (lit - 0.45) * (gully - 0.5) * 0.36;
        sh += (n2 - 0.5) * 0.09;
        sh = clamp(sh, 0, 1.2);
        let cr = FAR_COL.shadow[0] + (FAR_COL.light[0] - FAR_COL.shadow[0]) * sh;
        let cg = FAR_COL.shadow[1] + (FAR_COL.light[1] - FAR_COL.shadow[1]) * sh;
        let cbl = FAR_COL.shadow[2] + (FAR_COL.light[2] - FAR_COL.shadow[2]) * sh;
        const rim = Math.exp(-d / 0.0045) * (0.14 + 0.86 * lit) + Math.exp(-d / 0.02) * lit * 0.16;
        cr += (FAR_COL.rim[0] - cr) * rim * 0.82;
        cg += (FAR_COL.rim[1] - cg) * rim * 0.82;
        cbl += (FAR_COL.rim[2] - cbl) * rim * 0.82;
        const rockBase = smoothstep(0.52, 0.78, (1 - n1) * 0.5 + (1 - gully) * 0.5);
        const rock = clamp(rockBase * (0.2 + 0.8 * (1 - lit)) * smoothstep(0.002, 0.02, d) * 0.86, 0, 0.86);
        cr = lerp(cr, FAR_COL.rock[0], rock);
        cg = lerp(cg, FAR_COL.rock[1], rock);
        cbl = lerp(cbl, FAR_COL.rock[2], rock);
        const fog = clamp(smoothstep(0.03, 0.15, d) * 0.55 + 0.06, 0, 0.72);
        cr = lerp(cr, FAR_COL.haze[0], fog);
        cg = lerp(cg, FAR_COL.haze[1], fog);
        cbl = lerp(cbl, FAR_COL.haze[2], fog);
        const calm = (1 - smoothstep(0.2, 0.56, u)) * 0.34;
        cr = lerp(cr, FAR_COL.haze[0], calm);
        cg = lerp(cg, FAR_COL.haze[1], calm);
        cbl = lerp(cbl, FAR_COL.haze[2], calm);
        r = cr; gg = cg; bl = cbl; a = cov;
      }

      // ------------- near snow mountain -------------
      const dn = v - nearY[i];
      if (dn > -0.0025) {
        const cov = smoothstep(-0.0018, 0.0016, dn);
        const d = dn > 0 ? dn : 0;
        const n1 = fbm(u * 17.0 + 6.3, v * 26.0 + 1.1, 3);
        const gully = 1 - Math.abs(2 * fbm(u * 29.0 + v * 12.0 + 0.9, v * 15.0 - u * 14.0, 3) - 1);
        const n2 = fbm(u * 62.0 + 3.0, v * 102.0 + 8.0, 2);
        const lit = smoothstep(0.2, 0.8, nearLit[i] + (n1 - 0.5) * 0.2);
        let sh = 0.02 + 0.95 * lit;
        sh += (n1 - 0.5) * 0.28;
        sh += (lit - 0.45) * (gully - 0.5) * 0.4;
        sh += (n2 - 0.5) * 0.1;
        sh = clamp(sh, 0, 1.22);
        let cr = NEAR_COL.shadow[0] + (NEAR_COL.light[0] - NEAR_COL.shadow[0]) * sh;
        let cg = NEAR_COL.shadow[1] + (NEAR_COL.light[1] - NEAR_COL.shadow[1]) * sh;
        let cbl = NEAR_COL.shadow[2] + (NEAR_COL.light[2] - NEAR_COL.shadow[2]) * sh;
        const rim = Math.exp(-d / 0.0048) * (0.12 + 0.88 * lit) + Math.exp(-d / 0.02) * lit * 0.18;
        cr += (NEAR_COL.rim[0] - cr) * rim * 0.85;
        cg += (NEAR_COL.rim[1] - cg) * rim * 0.85;
        cbl += (NEAR_COL.rim[2] - cbl) * rim * 0.85;
        const rockBase = smoothstep(0.52, 0.78, (1 - n1) * 0.5 + (1 - gully) * 0.5);
        const rock = clamp(rockBase * (0.2 + 0.8 * (1 - lit)) * smoothstep(0.002, 0.02, d) * 0.86, 0, 0.86);
        cr = lerp(cr, NEAR_COL.rock[0], rock);
        cg = lerp(cg, NEAR_COL.rock[1], rock);
        cbl = lerp(cbl, NEAR_COL.rock[2], rock);
        const fog = clamp(smoothstep(0.035, 0.14, d) * 0.46 + 0.04, 0, 0.56);
        cr = lerp(cr, NEAR_COL.haze[0], fog);
        cg = lerp(cg, NEAR_COL.haze[1], fog);
        cbl = lerp(cbl, NEAR_COL.haze[2], fog);
        const calm = (1 - smoothstep(0.18, 0.52, u)) * 0.28;
        cr = lerp(cr, NEAR_COL.haze[0], calm);
        cg = lerp(cg, NEAR_COL.haze[1], calm);
        cbl = lerp(cbl, NEAR_COL.haze[2], calm);
        r = lerp(r, cr, cov);
        gg = lerp(gg, cg, cov);
        bl = lerp(bl, cbl, cov);
        a = Math.max(a, cov);
      }

      // ------------- snowfield base shading -------------
      const ds = v - snowY[i];
      if (ds > -0.0025) {
        const cov = smoothstep(-0.0015, 0.0015, ds);
        const t = clamp(ds / Math.max(0.001, 1 - snowY[i]), 0, 1);
        const persp = 1 / (0.085 + 0.915 * t);
        const wx = (u - 0.52) * aspect * persp * 0.82;
        const wz = persp * 1.75;
        const sw = 0.36 * Math.sin(wz * 0.7 + 0.8 * Math.sin(wx * 0.8 + 0.5));
        const nA = fbm(wx * 0.5 + sw + 2.1, wz * 0.42 + 0.13, 3);
        const nB = fbm(wx * 0.5 + sw + 2.26, wz * 0.42 + 0.04, 3);
        const litS = clamp(0.5 + (nA - nB) * 4.3, 0, 1);
        const nRip = fbm(wx * 1.45 + 0.4 * Math.sin(wz * 1.6) + 4.2, wz * 2.1 + 0.6, 2);
        const nFin = noise(wx * 5.2 + 1.7, wz * 6.8 + 4.8);
        const depth = Math.pow(t, 0.62);
        let sr = lerp(52, 20, depth);
        let sg = lerp(94, 44, depth);
        let sb = lerp(120, 74, depth);
        const kk = litS - 0.5;
        const amp = lerp(26, 60, depth);
        sr += kk * amp; sg += kk * amp * 1.05; sb += kk * amp * 1.12;
        const ripp = (nRip - 0.5) * lerp(8, 22, depth);
        sr += ripp; sg += ripp * 1.04; sb += ripp * 1.14;
        const finn = (nFin - 0.5) * lerp(4, 10, depth);
        sr += finn; sg += finn; sb += finn * 1.06;
        // cold sheen riding just below the snow line
        const sheen = bell2(v - snowY[i] - 0.014, 0.024) * (0.34 + 0.66 * bell2(u - 0.67, 0.32));
        sr += sheen * 8; sg += sheen * 18; sb += sheen * 22;
        // emerald aurora bounced into the far snow (right half)
        const aur = bell2(v - snowY[i] - 0.055, 0.06) * (0.22 + 0.78 * bell2(u - 0.78, 0.26));
        sr += aur * 6; sg += aur * 26; sb += aur * 22;
        if (!tall) {
          // warm tree-light pooled on the snow between the roots and the viewer
          const w1 = bell2(u - 0.565, 0.098) * bell2(v - 0.79, 0.05);
          const w2 = bell2(u - 0.555, 0.035) * bell2(v - 0.878, 0.085);
          const warm = Math.min(1.12, w1 * 0.8 + w2 * 0.46) * (0.62 + 0.38 * nRip);
          sr += warm * 114; sg += warm * 70; sb += warm * 26;
        } else {
          const w1 = bell2(u - 0.58, 0.17) * bell2(v - 0.672, 0.05);
          const warm = w1 * 0.42;
          sr += warm * 62; sg += warm * 36; sb += warm * 14;
        }
        sr = sr < 0 ? 0 : sr > 255 ? 255 : sr;
        sg = sg < 0 ? 0 : sg > 255 ? 255 : sg;
        sb = sb < 0 ? 0 : sb > 255 ? 255 : sb;
        r = lerp(r, sr, cov);
        gg = lerp(gg, sg, cov);
        bl = lerp(bl, sb, cov);
        a = Math.max(a, cov);
      }

      data[idx] = r;
      data[idx + 1] = gg;
      data[idx + 2] = bl;
      data[idx + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return { canvas: c, farY, nearY, snowY, width: fw };
}

// ─────────────────────────────────────────────────────────────
// 4 · Full-resolution painted detail (all Canvas2D, seeded)
// ─────────────────────────────────────────────────────────────
function starSprite(doc, rgb) {
  const c = allocCanvas(doc, 48, 48);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.16, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},1)`);
  gr.addColorStop(0.36, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.42)`);
  gr.addColorStop(0.68, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.08)`);
  gr.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, 48, 48);
  return c;
}

function drawSparkle(ctx, x, y, r, rgb, alpha, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 1;
  // soft centre bloom
  const hg = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
  hg.addColorStop(0, `rgba(255,255,255,${Math.min(1, alpha * 1.3)})`);
  hg.addColorStop(0.22, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha * 0.82})`);
  hg.addColorStop(0.6, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha * 0.2})`);
  hg.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.5, 0, TAU);
  ctx.fill();
  const armW = Math.max(0.55, r * 0.075);
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.rotate(k * (Math.PI / 2));
    const len = k % 2 === 0 ? r : r * 0.56;
    const ag = ctx.createLinearGradient(0, 0, 0, -len);
    ag.addColorStop(0, `rgba(255,255,255,${Math.min(1, alpha * 1.25)})`);
    ag.addColorStop(0.34, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha * 0.6})`);
    ag.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.moveTo(-armW, 0);
    ctx.quadraticCurveTo(-armW * 0.32, -len * 0.24, 0, -len);
    ctx.quadraticCurveTo(armW * 0.32, -len * 0.24, armW, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawNebulaKnots(ctx, W, H, L, q, seed) {
  const rng = mulberry32(seed ^ 0x6a09e667);
  const u = rng;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const anchors = [
    [0.105, 0.075, 0.150, 0.082, 132, 84, 196, 0.17],
    [0.225, 0.145, 0.115, 0.062, 206, 108, 152, 0.11],
    [0.34, 0.198, 0.105, 0.055, 82, 118, 190, 0.10],
    [0.53, 0.272, 0.11, 0.05, 76, 104, 176, 0.075],
    [0.69, 0.325, 0.10, 0.052, 90, 126, 180, 0.07],
    [0.82, 0.355, 0.11, 0.06, 142, 96, 172, 0.10],
    [0.04, 0.02, 0.12, 0.07, 110, 80, 170, 0.13],
    [0.93, 0.415, 0.13, 0.055, 76, 130, 158, 0.085],
    [0.155, 0.11, 0.07, 0.035, 226, 164, 168, 0.07],
  ];
  const count = Math.min(anchors.length, q.knots + 3);
  for (let k = 0; k < count; k++) {
    const a = anchors[k % anchors.length];
    const jx = (u() - 0.5) * 0.02;
    const jy = (u() - 0.5) * 0.012;
    const x = (a[0] + jx) * W;
    const y = (a[1] + jy + (L.tall ? 0.01 : 0)) * H;
    const rx = a[2] * W * (0.85 + u() * 0.35);
    const ry = a[3] * H * (0.85 + u() * 0.35);
    softGlow(ctx, x, y, rx, ry, [a[4], a[5], a[6]], a[7] * (0.74 + u() * 0.26));
  }
  ctx.restore();
}

function auroraStrand(u, v, freq, phase, noise, fbm) {
  const w1 = fbm(u * 2.9 + 2.1 + phase, v * 2.2 + 0.6 + phase * 2.0, 2) - 0.5;
  const bend = 0.02 * Math.sin(v * 8.0 + u * 5.0 + 0.7 + phase * 3.0);
  const s1 = fbm((u + bend + w1 * 0.085 + 1) * freq + phase * 11.0, v * 1.15 + 3.3 + phase * 4.0, 4);
  const s2 = fbm((u + bend + w1 * 0.085 + 1) * freq * 2.35 + 11.4, v * 1.72 + 1.9, 2);
  return clamp(smoothstep(0.33, 0.72, s1) * (0.62 + 0.6 * s2), 0, 1);
}

function drawAuroraDetails(ctx, W, H, L, q, seed, curtains, px) {
  const rng = mulberry32(seed ^ 0x77aa55ee);
  const { noise, fbm } = makeNoise(seed ^ 0x1f83d9ab);
  const pickX = (envFn) => {
    for (let t = 0; t < 14; t++) {
      const u = rng();
      if (rng() * 0.95 <= envFn(u)) return u;
    }
    return 0.6;
  };
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  // Fine vertical light fibres inside the curtain bodies. They are painted on
  // top of the smooth field so the rays keep a crisp hairline edge.
  for (let k = 0; k < q.rays; k++) {
    const cur = curtains[Math.floor(rng() * curtains.length)];
    const u = pickX(cur.env);
    const env = cur.env(u);
    if (env < 0.06) continue;
    const hy = cur.hem(u) * H;
    const len = (0.055 + 0.155 * Math.pow(rng(), 1.45)) * H * (L.tall ? 0.82 : 1);
    const x = u * W + (rng() - 0.5) * 1.6 * px;
    const sway = (rng() - 0.5) * 0.014 * W;
    const a = (0.04 + 0.125 * rng()) * env * cur.strength;
    const g = ctx.createLinearGradient(0, hy + 2 * px, 0, hy - len);
    const ch = cur.colHem;
    const ct = cur.colTop;
    g.addColorStop(0, `rgba(${ch[0]},${ch[1]},${ch[2]},${(a * 1.25).toFixed(4)})`);
    g.addColorStop(0.3, `rgba(${Math.round(lerp(ch[0], ct[0], 0.45))},${Math.round(lerp(ch[1], ct[1], 0.45))},${Math.round(lerp(ch[2], ct[2], 0.45))},${a.toFixed(4)})`);
    g.addColorStop(1, `rgba(${ct[0]},${ct[1]},${ct[2]},0)`);
    ctx.strokeStyle = g;
    ctx.lineWidth = (0.45 + rng() * 1.35) * px + 0.22;
    ctx.beginPath();
    ctx.moveTo(x, hy + 1.2 * px);
    ctx.quadraticCurveTo(x + sway * 0.35, hy - len * 0.5, x + sway, hy - len);
    ctx.stroke();
  }

  // Crisp, broken lower hem: a soft under-glow plus a thin brighter fringe.
  for (let k = 0; k < q.hems; k++) {
    const cur = curtains[Math.floor(rng() * curtains.length)];
    const u0 = pickX(cur.env);
    const env0 = cur.env(u0);
    const du = (0.012 + 0.05 * rng()) * (L.tall ? 0.72 : 1);
    const u1 = clamp(u0 + du, 0, 1);
    const env1 = cur.env(u1);
    if (Math.min(env0, env1) < 0.08) continue;
    const x0 = u0 * W;
    const x1 = u1 * W;
    const ym0 = cur.hem((u0 + u1) * 0.5) * H;
    const strength = Math.min(env0, env1) * cur.strength * (0.6 + 0.4 * rng());
    const ch = cur.colHem;
    const lift = 0.34;
    const lr = Math.round(ch[0] + (255 - ch[0]) * lift);
    const lg = Math.round(ch[1] + (255 - ch[1]) * lift);
    const lb = Math.round(ch[2] + (255 - ch[2]) * lift);
    for (let pass = 0; pass < 2; pass++) {
      const wide = pass === 0;
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      const aa = wide ? 0.075 * strength : 0.26 * strength;
      const rr = wide ? ch[0] : lr;
      const rg = wide ? ch[1] : lg;
      const rb = wide ? ch[2] : lb;
      g.addColorStop(0, `rgba(${rr},${rg},${rb},0)`);
      g.addColorStop(0.45, `rgba(${rr},${rg},${rb},${aa.toFixed(4)})`);
      g.addColorStop(1, `rgba(${rr},${rg},${rb},0)`);
      ctx.strokeStyle = g;
      ctx.lineWidth = (wide ? 3.4 + rng() * 4 : 0.6 + rng() * 0.9) * px;
      ctx.beginPath();
      ctx.moveTo(x0, cur.hem(u0) * H);
      ctx.quadraticCurveTo(cur.hem((u0 + u1) * 0.5) * H, ym0 - (wide ? 1.5 : 0.4) * px, x1, cur.hem(u1) * H);
      ctx.stroke();
    }
  }

  // A handful of tiny drifting motes of light just above the hem (static dots;
  // the shader overlay supplies the motion).
  const moteCount = Math.round(q.hems * 0.55);
  for (let k = 0; k < moteCount; k++) {
    const cur = curtains[Math.floor(rng() * curtains.length)];
    const u = pickX(cur.env);
    const env = cur.env(u);
    if (env < 0.1) continue;
    const above = Math.pow(rng(), 2.0) * 0.11;
    const v = cur.hem(u) - above - 0.004;
    if (v < 0.01) continue;
    const ch = cur.colHem;
    const a = (0.12 + 0.34 * rng()) * env * cur.strength;
    const s = (0.7 + rng() * 1.5) * px + 0.3;
    ctx.fillStyle = `rgba(${Math.min(255, ch[0] + 24)},${Math.min(255, ch[1] + 24)},${Math.min(255, ch[2] + 24)},${a.toFixed(4)})`;
    ctx.fillRect(u * W, v * H, s, s);
  }
  ctx.restore();
}

function drawStars(ctx, W, H, L, q, seed, px, sprites) {
  const rng = mulberry32(seed ^ 0x1a2b3c4d);
  const areaK = Math.pow(clamp((W * H) / (1440 * 900), 0.16, 4.2), 0.72);
  const nField = Math.round(q.fieldStars * areaK);
  const nBand = Math.round(q.bandStars * areaK);
  const skyMax = L.horizon + 0.02;
  const spIce = sprites[0];
  const spWarm = sprites[1];
  const spViolet = sprites[2];

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // --- uniform field stars ------------------------------------------------
  for (let i = 0; i < nField; i++) {
    const x = rng();
    const y = Math.pow(rng(), 0.94) * skyMax;
    const fall = starFalloff(x, y);
    if (fall < 0.03) continue;
    const lum = (0.04 + 0.56 * Math.pow(rng(), 3.9)) * fall;
    const size = (0.34 + Math.pow(rng(), 6.0) * 0.95) * px + 0.18;
    const kind = rng();
    ctx.fillStyle = kind > 0.93 ? 'rgb(255,223,174)' : kind > 0.84 ? 'rgb(198,180,255)' : kind > 0.42 ? 'rgb(182,216,250)' : 'rgb(232,240,250)';
    ctx.globalAlpha = clamp(lum, 0, 1);
    const xw = x * W;
    const yw = y * H;
    if (size < 1.05 * px + 0.2) {
      ctx.fillRect(xw, yw, size, size);
    } else {
      ctx.beginPath();
      ctx.arc(xw, yw, size * 0.58, 0, TAU);
      ctx.fill();
    }
    if (lum > 0.31 && rng() < 0.2) {
      const sr = (2.6 + 4.6 * Math.pow(rng(), 2.2)) * px;
      ctx.globalAlpha = Math.min(1, lum * (0.55 + rng() * 0.35));
      ctx.drawImage(kind > 0.9 ? spWarm : spIce, xw - sr, yw - sr, sr * 2, sr * 2);
    }
  }

  // --- Milky Way star dust & bright band stars ---------------------------
  for (let i = 0; i < nBand; i++) {
    const x = rng();
    const bw = L.gal.width * (0.62 + 0.5 * rng());
    const y = L.galaxyY(x) + (rng() + rng() + rng() - 1.5) * bw * 1.15;
    if (y < 0.005 || y > skyMax) continue;
    const fall = starFalloff(x, y);
    if (fall < 0.03) continue;
    const lum = (0.045 + 0.52 * Math.pow(rng(), 3.2)) * fall;
    const size = (0.3 + Math.pow(rng(), 6.0) * 0.8) * px + 0.16;
    const k = rng();
    ctx.fillStyle = k > 0.9 ? 'rgb(255,226,196)' : k > 0.78 ? 'rgb(208,188,255)' : k > 0.36 ? 'rgb(186,216,250)' : 'rgb(236,242,250)';
    ctx.globalAlpha = clamp(lum, 0, 1);
    ctx.fillRect(x * W, y * H, size, size);
    if (rng() < 0.018) {
      const sr = (2.4 + 4 * rng()) * px;
      ctx.globalAlpha = clamp(lum * 1.2 + 0.05, 0, 1);
      ctx.drawImage(k > 0.86 ? spViolet : k > 0.7 ? spWarm : spIce, x * W - sr, y * H - sr, sr * 2, sr * 2);
    }
  }

  // --- signature four-point sparkles --------------------------------------
  const glintTarget = Math.round(q.glints * Math.pow(areaK, 0.5));
  let placed = 0;
  let guard = 0;
  while (placed < glintTarget && guard++ < glintTarget * 30) {
    const onBand = rng() < 0.66;
    const x = rng();
    let y;
    if (onBand) {
      y = L.galaxyY(x) + (rng() + rng() - 1) * L.gal.width * 1.25;
    } else {
      y = (0.04 + 0.55 * rng()) * Math.min(1, L.horizon + 0.02);
    }
    if (y < 0.025 || y > skyMax - 0.02) continue;
    const fall = starFalloff(x, y);
    if (fall < 0.34) continue;
    const r = (5.2 + 8.8 * Math.pow(rng(), 1.8)) * px;
    const alpha = (0.24 + 0.28 * rng()) * fall;
    const warm = rng() < 0.26;
    const rgb = warm ? [255, 220, 176] : rng() < 0.2 ? [208, 186, 255] : [186, 224, 255];
    drawSparkle(ctx, x * W, y * H, r, rgb, alpha, (rng() - 0.5) * 0.5);
    placed++;
  }
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// 5 · Spruce silhouettes at the snow line (two layers + ground mist)
// ─────────────────────────────────────────────────────────────
function drawSpruce(ctx, x, baseY, h, halfW, fill, lean, snow, snowRgb) {
  const tiers = 4;
  const topY = baseY - h;
  // trunk
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x + lean * 0.4 - halfW * 0.075, baseY + 1);
  ctx.lineTo(x + lean * 0.4 + halfW * 0.075, baseY + 1);
  ctx.lineTo(x + lean * 0.25 + halfW * 0.045, baseY - h * 0.3);
  ctx.lineTo(x + lean * 0.25 - halfW * 0.045, baseY - h * 0.3);
  ctx.closePath();
  ctx.fill();
  for (let k = tiers - 1; k >= 0; k--) {
    const t0 = k / tiers;
    const t1 = (k + 1) / tiers;
    const tipY = topY + h * t0 * 0.82 - h * 0.02;
    const botY = topY + h * (t1 * 0.82 + 0.13);
    const tipX = x + lean * (1 - t0);
    const w = halfW * (0.3 + 0.7 * Math.pow(t1, 0.92));
    const droop = h * 0.055;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo(tipX + w * 0.22, tipY + (botY - tipY) * 0.42, tipX + w, botY);
    ctx.quadraticCurveTo(tipX + w * 0.42, botY - droop, tipX, botY - droop * 0.5);
    ctx.quadraticCurveTo(tipX - w * 0.42, botY - droop, tipX - w, botY);
    ctx.quadraticCurveTo(tipX - w * 0.22, tipY + (botY - tipY) * 0.42, tipX, tipY);
    ctx.closePath();
    ctx.fill();
    if (snow && k >= 1) {
      // a whisper of snow along the upper edge of the lit (right) branches
      ctx.strokeStyle = `rgba(${snowRgb[0]},${snowRgb[1]},${snowRgb[2]},${snow * (0.45 + 0.25 * k / tiers)})`;
      ctx.lineWidth = Math.max(0.75, h * 0.011);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tipX + w * 0.36, tipY + (botY - tipY) * 0.58);
      ctx.quadraticCurveTo(tipX + w * 0.66, tipY + (botY - tipY) * 0.8, tipX + w * 0.9, botY - droop * 0.12);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tipX + w * 0.2, tipY + (botY - tipY) * 0.64);
      ctx.quadraticCurveTo(tipX + w * 0.34, tipY + (botY - tipY) * 0.8, tipX + w * 0.46, botY - droop * 0.52);
      ctx.stroke();
    }
  }
}

function drawForest(ctx, W, H, L, q, seed, px) {
  const rng = mulberry32(seed ^ 0x2545f491);
  const tall = L.tall;
  const horizon = L.horizon;

  const farGroups = (x) => {
    const g = 0.38 + 0.62 * (0.5 + 0.5 * Math.sin(x * (tall ? 17.0 : 22.0) + 0.7)) * (0.6 + 0.4 * Math.sin(x * 47.0 + 2.1));
    return clamp(g, 0, 1);
  };
  const nearGroups = (x) => {
    if (tall) {
      return clamp(0.12 + 1.0 * bell2(x - 0.09, 0.16) + 0.8 * bell2(x - 0.34, 0.075) + 0.52 * bell2(x - 0.67, 0.05), 0, 1);
    }
    return clamp(0.2 + 1.0 * bell2(x - 0.075, 0.13) + 0.6 * bell2(x - 0.31, 0.06) + 0.62 * bell2(x - 0.64, 0.05) + 0.66 * bell2(x - 0.865, 0.055), 0, 1);
  };

  // ---------- far, hazy forest belt ----------
  const farCount = Math.round((tall ? 150 : 236) * q.forestFar * (0.7 + 0.3 * Math.min(1.8, L.aspect)));
  ctx.save();
  for (let i = 0; i < farCount; i++) {
    const u = rng();
    if (rng() > farGroups(u)) continue;
    const baseV = L.snowTop(u) + 0.003 + rng() * 0.006;
    const hh = (tall ? 0.012 : 0.014) + Math.pow(rng(), 1.9) * (tall ? 0.034 : 0.05);
    const h = hh * H;
    const halfW = h * (0.18 + rng() * 0.06);
    const tone = rng();
    ctx.fillStyle = tone > 0.55 ? 'rgba(20, 48, 62, 0.78)' : 'rgba(15, 38, 52, 0.86)';
    drawSpruce(ctx, u * W, baseV * H, h, halfW, ctx.fillStyle, (rng() - 0.5) * halfW * 0.5, 0, [120, 160, 185]);
  }
  ctx.restore();

  // thin veil in front of the far wood — atmosphere, not an outline
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  let hz = ctx.createLinearGradient(0, (horizon - 0.055) * H, 0, (horizon + 0.016) * H);
  hz.addColorStop(0, 'rgba(50, 98, 120, 0)');
  hz.addColorStop(0.55, 'rgba(56, 104, 126, 0.2)');
  hz.addColorStop(0.86, 'rgba(64, 114, 134, 0.26)');
  hz.addColorStop(1, 'rgba(64, 114, 134, 0)');
  ctx.fillStyle = hz;
  ctx.fillRect(0, (horizon - 0.07) * H, W, 0.11 * H);
  ctx.globalCompositeOperation = 'lighter';
  softGlow(ctx, 0.72 * W, (horizon - 0.006) * H, W * 0.42, H * 0.028, [92, 148, 166], tall ? 0.12 : 0.14);
  ctx.restore();

  // ---------- near, darker grouping with snow-dusted shoulders ----------
  const nearCount = Math.round((tall ? 56 : 96) * q.forestNear * (0.75 + 0.25 * Math.min(1.8, L.aspect)));
  ctx.save();
  for (let i = 0; i < nearCount; i++) {
    const u = rng();
    if (rng() > nearGroups(u)) continue;
    // keep the right-hand snowfield open for the fauna layer (portrait) and
    // the trailing right margin lighter in landscape as well.
    if (tall && u > 0.8) continue;
    const baseV = L.snowTop(u) + 0.009 + rng() * 0.008;
    const hh = (tall ? 0.016 : 0.018) + Math.pow(rng(), 1.7) * (tall ? 0.044 : 0.068);
    const h = hh * H;
    const halfW = h * (0.19 + rng() * 0.065);
    const g = ctx.createLinearGradient(0, baseV * H - h, 0, baseV * H);
    const topTone = rng() > 0.5 ? 'rgba(10, 29, 40, 0.96)' : 'rgba(8, 25, 37, 0.96)';
    const bottomTone = 'rgba(6, 19, 30, 0.95)';
    g.addColorStop(0, topTone);
    g.addColorStop(1, bottomTone);
    ctx.fillStyle = g;
    drawSpruce(ctx, u * W, baseV * H, h, halfW, g, (rng() - 0.5) * halfW * 0.55, 0.36 + rng() * 0.22, [142, 184, 212]);
  }
  ctx.restore();

  // low snow mist twisting around the trunks
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 5; k++) {
    const cx = (0.08 + k * 0.21 + (rng() - 0.5) * 0.06) * W;
    const rx = (0.13 + rng() * 0.12) * W;
    softGlow(ctx, cx, (horizon + 0.004 + rng() * 0.012) * H, rx, H * (0.014 + rng() * 0.01), [94, 142, 164], 0.09 + rng() * 0.05);
  }
  ctx.restore();
}

// Hand-painted mountain accents on top of the soft field: crisp snow-edge
// light on the lit (left) flanks and a few pale couloirs / dark ribs flowing
// down from the main summits.
function drawMountainDetail(ctx, W, H, L, seed, px, terrain) {
  const rng = mulberry32(seed ^ 0x4f1bbcdc);
  const { farY, nearY, width: fw } = terrain;
  const uOf = (i) => (i + 0.5) / fw;
  ctx.save();
  ctx.lineCap = 'round';
  for (let layer = 0; layer < 2; layer++) {
    const ys = layer === 0 ? farY : nearY;
    // thin snow-ridge highlights, only where the crest faces the light
    for (let i = 2; i < fw - 2; i += 2) {
      const u = uOf(i);
      const slope = (ys[i + 2] - ys[i - 2]) / (4 / fw);
      const lit = smoothstep(0.5, 2.6, -slope);
      if (lit < 0.16) continue;
      const a = lit * (layer ? 0.5 : 0.36) * (0.3 + 0.7 * smoothstep(0.2, 0.62, u));
      ctx.strokeStyle = `rgba(${layer ? 212 : 190},${layer ? 232 : 216},${layer ? 248 : 238},${a.toFixed(4)})`;
      ctx.lineWidth = (layer ? 1.1 : 0.8) * px;
      ctx.beginPath();
      ctx.moveTo(u * W, ys[i] * H - 0.5 * px);
      ctx.lineTo(uOf(i + 2) * W, ys[i + 2] * H - 0.5 * px);
      ctx.stroke();
    }
    // find the summits (local troughs in screen y) with real prominence
    const peaks = [];
    for (let i = 8; i < fw - 8; i++) {
      if (ys[i] <= ys[i - 3] && ys[i] < ys[i + 3] && ys[i] <= ys[i - 7] && ys[i] <= ys[i + 7]) {
        const prom = Math.max(ys[i - 12] - ys[i], ys[i + 12] - ys[i]);
        if (prom > 0.006) peaks.push({ i, prom });
      }
    }
    peaks.sort((p, q) => q.prom - p.prom);
    const top = peaks.slice(0, layer ? 12 : 10);
    for (let k = 0; k < top.length; k++) {
      const pk = top[k];
      const u = uOf(pk.i);
      const e = 0.25 + 0.75 * smoothstep(0.16, 0.6, u);
      const ridges = 2 + (rng() < 0.45 ? 1 : 0);
      for (let s = 0; s < ridges; s++) {
        const side = s % 2 === 0 ? -1 : 1; // left flank lit, right flank shadow
        const off = (0.003 + rng() * 0.011) * W;
        const x0 = u * W + side * off;
        const y0 = (ys[pk.i] + 0.008 + rng() * 0.012) * H;
        const drop = (0.022 + Math.pow(rng(), 1.4) * 0.05) * H * (L.tall ? 0.72 : 1);
        const bend = side * (0.008 + rng() * 0.014) * W;
        const x1 = x0 + bend;
        const y1 = y0 + drop;
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        if (side < 0) {
          const a = (0.12 + 0.14 * rng()) * e;
          g.addColorStop(0, `rgba(216,236,250,${a.toFixed(4)})`);
          g.addColorStop(0.42, `rgba(176,208,232,${(a * 0.55).toFixed(4)})`);
          g.addColorStop(1, 'rgba(150,188,216,0)');
          ctx.lineWidth = (0.7 + rng() * 1.3) * px;
        } else {
          const a = (0.12 + 0.16 * rng()) * e;
          g.addColorStop(0, `rgba(4,12,28,${a.toFixed(4)})`);
          g.addColorStop(0.5, `rgba(6,16,34,${(a * 0.55).toFixed(4)})`);
          g.addColorStop(1, 'rgba(8,20,40,0)');
          ctx.lineWidth = (0.8 + rng() * 1.5) * px;
        }
        ctx.strokeStyle = g;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(x0 + bend * 0.25, (y0 + y1) * 0.5, x1, y1);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// 6 · Foreground snow: sculpted drifts, crest light, glints, grass
// ─────────────────────────────────────────────────────────────
function drawSnowDetails(ctx, W, H, L, q, seed, px, sprites) {
  const rng = mulberry32(seed ^ 0x2f7a4d19);
  const tall = L.tall;
  const horizon = L.horizon;
  const sparkWarm = sprites[1];
  const sparkIce = sprites[0];

  // Drift curves (x, y) in normalised coordinates. The right-hand middle
  // snowfield is kept calm; the strongest shapes live in the lower third and
  // in the left-centre where the title sits (there they are simply darker).
  const drifts = tall
    ? [
        { pts: [[-0.05, 0.641], [0.12, 0.632], [0.30, 0.648], [0.50, 0.640], [0.70, 0.634], [0.88, 0.642], [1.05, 0.636]], depth: 0.05, aTop: 0.11, aMid: 0.1, aBot: 0.15 },
        { pts: [[-0.05, 0.705], [0.18, 0.686], [0.40, 0.711], [0.62, 0.692], [0.82, 0.702], [1.05, 0.684]], depth: 0.07, aTop: 0.12, aMid: 0.12, aBot: 0.2 },
        { pts: [[0.18, 0.79], [0.36, 0.762], [0.56, 0.786], [0.76, 0.758], [1.05, 0.774]], depth: 0.09, aTop: 0.16, aMid: 0.12, aBot: 0.25 },
        { pts: [[-0.05, 0.885], [0.16, 0.858], [0.40, 0.888], [0.64, 0.866], [0.86, 0.886], [1.05, 0.870]], depth: 0.1, aTop: 0.19, aMid: 0.12, aBot: 0.3 },
        { pts: [[-0.05, 0.968], [0.22, 0.942], [0.48, 0.974], [0.74, 0.95], [1.05, 0.964]], depth: 0.08, aTop: 0.15, aMid: 0.1, aBot: 0.3 },
      ]
    : [
        { pts: [[-0.04, 0.735], [0.14, 0.729], [0.32, 0.742], [0.50, 0.733], [0.70, 0.724], [0.88, 0.716], [1.04, 0.724]], depth: 0.045, aTop: 0.1, aMid: 0.09, aBot: 0.14 },
        { pts: [[-0.04, 0.792], [0.16, 0.776], [0.34, 0.8], [0.55, 0.792], [0.76, 0.756], [0.94, 0.742], [1.04, 0.75]], depth: 0.065, aTop: 0.14, aMid: 0.12, aBot: 0.22 },
        { pts: [[0.36, 0.868], [0.54, 0.842], [0.70, 0.858], [0.86, 0.828], [1.04, 0.802]], depth: 0.085, aTop: 0.17, aMid: 0.12, aBot: 0.28 },
        { pts: [[-0.04, 0.928], [0.18, 0.902], [0.38, 0.938], [0.60, 0.916], [0.82, 0.902], [1.04, 0.914]], depth: 0.095, aTop: 0.17, aMid: 0.1, aBot: 0.32 },
        { pts: [[-0.04, 0.994], [0.22, 0.968], [0.46, 1.0], [0.72, 0.974], [1.04, 0.986]], depth: 0.07, aTop: 0.1, aMid: 0.08, aBot: 0.34 },
      ];
  const count = Math.min(drifts.length, q.drifts + 1);
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  for (let k = 0; k < count; k++) {
    const dr = drifts[k];
    const curve = makeCurve(dr.pts);
    const N = 54;
    const top = dr.depth * H;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const u = -0.04 + (1.08 * i) / N;
      const x = u * W;
      const y = curve(u) * H;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = N; i >= 0; i--) {
      const u = -0.04 + (1.08 * i) / N;
      ctx.lineTo(u * W, curve(u) * H + top * 0.72);
    }
    ctx.closePath();
    let grd = ctx.createLinearGradient(0, curve(0.5) * H - top * 0.1, 0, curve(0.5) * H + top * 0.8);
    grd.addColorStop(0, `rgba(155,194,220,${dr.aTop})`);
    grd.addColorStop(0.28, `rgba(84,126,156,${dr.aMid})`);
    grd.addColorStop(0.72, `rgba(9,22,42,${dr.aBot})`);
    grd.addColorStop(1, 'rgba(7,16,32,0)');
    ctx.fillStyle = grd;
    ctx.fill();

    // Broken crest highlight, stronger toward the right (away from title).
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const segs = 2 + Math.floor(rng() * 2);
    for (let s = 0; s < segs; s++) {
      let u0 = 0.2 + rng() * 0.7;
      let u1 = Math.min(1.04, u0 + 0.12 + rng() * 0.26);
      if (u1 - u0 < 0.05) continue;
      const right = (u0 + u1) * 0.5;
      const fadeTitle = 0.2 + 0.8 * smoothstep(0.28, 0.58, right);
      const alpha = (0.065 + 0.115 * rng()) * fadeTitle * (0.6 + 0.3 * k);
      const lg = ctx.createLinearGradient(u0 * W, 0, u1 * W, 0);
      lg.addColorStop(0, 'rgba(190,224,244,0)');
      lg.addColorStop(0.35, `rgba(188,222,242,${alpha.toFixed(4)})`);
      lg.addColorStop(0.65, `rgba(210,236,248,${(alpha * 0.85).toFixed(4)})`);
      lg.addColorStop(1, 'rgba(170,206,228,0)');
      ctx.strokeStyle = lg;
      ctx.lineWidth = (0.8 + rng() * 1.0 + k * 0.25) * px;
      ctx.beginPath();
      for (let i = 0; i <= 18; i++) {
        const u = u0 + ((u1 - u0) * i) / 18;
        const x = u * W;
        const y = curve(u) * H - 0.0015 * H * Math.sin(Math.PI * i / 18);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      // soft second pass, wider and fainter
      ctx.lineWidth = (5 + rng() * 5) * px;
      ctx.strokeStyle = (() => {
        const sg = ctx.createLinearGradient(u0 * W, 0, u1 * W, 0);
        sg.addColorStop(0, 'rgba(124,176,206,0)');
        sg.addColorStop(0.5, `rgba(124,176,206,${(alpha * 0.22).toFixed(4)})`);
        sg.addColorStop(1, 'rgba(124,176,206,0)');
        return sg;
      })();
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();

  // ── wind-combed ripples across the snow (shorter toward the horizon) ─────
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const areaK = Math.pow(clamp((W * H) / (1440 * 900), 0.2, 3.5), 0.65);
  const rippleN = Math.round((tall ? 70 : 150) * q.forestBase * areaK);
  for (let k = 0; k < rippleN; k++) {
    const u = rng();
    const t = Math.pow(rng(), 1.62);
    const v = L.snowTop(u) + 0.012 + t * (0.988 - L.snowTop(u));
    const fall = starFalloff(u, v);
    if (fall < 0.1) continue;
    // keep the right-hand far field calm where tiny cabins / deer will stand
    const faunazone = smoothstep(0.68, 0.72, u) * (1 - smoothstep(0.95, 1.0, u)) * (1 - smoothstep(0.7, 0.745, v));
    if (rng() < faunazone * 0.88) continue;
    const len = (0.016 + 0.15 * t + rng() * 0.04) * (tall ? 0.56 : 1);
    const x0 = (u - len * 0.5) * W;
    const x1 = (u + len * 0.5) * W;
    const y0 = v * H;
    const rise = -(1.2 + 3.2 * t + rng() * 1.5) * px;
    const alpha = (0.05 + 0.125 * rng()) * fall * (0.42 + 0.58 * t);
    const gold = bell2(u - 0.565, 0.1) * bell2(v - 0.8, 0.06);
    const cr = Math.round(lerp(156, 255, gold));
    const cg = Math.round(lerp(198, 216, gold));
    const cb = Math.round(lerp(226, 164, gold));
    const lg = ctx.createLinearGradient(x0, 0, x1, 0);
    lg.addColorStop(0, `rgba(${cr},${cg},${cb},0)`);
    lg.addColorStop(0.46, `rgba(${cr},${cg},${cb},${alpha.toFixed(4)})`);
    lg.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.strokeStyle = lg;
    ctx.lineWidth = (0.55 + rng() * 0.8 + t * 0.65) * px;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(u * W, (y0 + y0 + rise) * 0.5 - (1 + t * 1.5) * px, x1, y0 + rise);
    ctx.stroke();
  }
  ctx.restore();

  // soft lee-side shadows give the drifts some volume
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  for (let k = 0; k < 7; k++) {
    const u = 0.3 + rng() * 0.68;
    const v = 0.77 + rng() * 0.19;
    if (rng() < 0.26) continue;
    softGlow(ctx, u * W, v * H, (0.07 + rng() * 0.09) * W, (0.012 + rng() * 0.022) * H, [3, 9, 22], 0.2);
  }
  ctx.restore();

  // ── thin reflections: warm gold under the tree, icy blue at right ────────
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  if (!tall) {
    softGlow(ctx, 0.565 * W, 0.79 * H, 0.165 * W, 0.052 * H, [255, 186, 112], 0.17);
    softGlow(ctx, 0.552 * W, 0.862 * H, 0.055 * W, 0.09 * H, [255, 178, 104], 0.12);
    softGlow(ctx, 0.56 * W, 0.802 * H, 0.085 * W, 0.014 * H, [255, 216, 164], 0.24);
    // broken gold ripple marks in the pool
    for (let k = 0; k < 16; k++) {
      const u = 0.565 + (rng() + rng() - 1) * 0.105;
      const v = 0.777 + rng() * 0.1;
      const w = (0.012 + rng() * 0.045) * W;
      const a = 0.05 + rng() * 0.17;
      const g = ctx.createLinearGradient((u - w / W) * W, 0, (u + w / W) * W, 0);
      g.addColorStop(0, 'rgba(255,208,146,0)');
      g.addColorStop(0.45, `rgba(255,214,158,${a.toFixed(4)})`);
      g.addColorStop(1, 'rgba(255,196,128,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = (0.7 + rng() * 1.1) * px;
      ctx.beginPath();
      ctx.moveTo((u - w / W) * W, v * H);
      ctx.quadraticCurveTo(u * W, v * H - (1 + rng() * 2) * px, (u + w / W) * W, v * H + (rng() - 0.5) * 2 * px);
      ctx.stroke();
    }
    // ice-blue wind sheen sweeping across the right field
    softGlow(ctx, 0.73 * W, 0.733 * H, 0.28 * W, 0.026 * H, [112, 188, 232], 0.16);
    softGlow(ctx, 0.85 * W, 0.772 * H, 0.2 * W, 0.03 * H, [96, 170, 220], 0.1);
    softGlow(ctx, 0.64 * W, 0.742 * H, 0.14 * W, 0.015 * H, [124, 222, 180], 0.085);
    // cool thin glints along the mid-right drift
    for (let k = 0; k < 12; k++) {
      const u = 0.62 + rng() * 0.38;
      const v = 0.728 + rng() * 0.06;
      const w = (0.012 + rng() * 0.04) * W;
      const a = 0.05 + rng() * 0.14;
      const g = ctx.createLinearGradient((u - w / W) * W, 0, (u + w / W) * W, 0);
      g.addColorStop(0, 'rgba(180,224,246,0)');
      g.addColorStop(0.5, `rgba(176,222,246,${a.toFixed(4)})`);
      g.addColorStop(1, 'rgba(160,204,232,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = (0.6 + rng() * 0.9) * px;
      ctx.beginPath();
      ctx.moveTo((u - w / W) * W, v * H);
      ctx.quadraticCurveTo(u * W, v * H - (1 + rng() * 1.6) * px, (u + w / W) * W, v * H + (rng() - 0.5) * 2 * px);
      ctx.stroke();
    }
  } else {
    // portrait: keep the snow below the tree quieter, with a small warm hint
    softGlow(ctx, 0.56 * W, 0.672 * H, 0.26 * W, 0.045 * H, [255, 186, 112], 0.09);
    softGlow(ctx, 0.3 * W, 0.655 * H, 0.3 * W, 0.03 * H, [104, 182, 222], 0.11);
    softGlow(ctx, 0.8 * W, 0.71 * H, 0.25 * W, 0.025 * H, [96, 150, 190], 0.08);
    for (let k = 0; k < 12; k++) {
      const u = 0.1 + rng() * 0.8;
      const v = 0.62 + rng() * 0.075;
      const w = (0.03 + rng() * 0.085) * W;
      const a = 0.04 + rng() * 0.085;
      const g = ctx.createLinearGradient((u - w / W) * W, 0, (u + w / W) * W, 0);
      g.addColorStop(0, 'rgba(170,214,240,0)');
      g.addColorStop(0.5, `rgba(170,214,240,${a.toFixed(4)})`);
      g.addColorStop(1, 'rgba(170,214,240,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = (0.6 + rng() * 0.8) * px;
      ctx.beginPath();
      ctx.moveTo((u - w / W) * W, v * H);
      ctx.quadraticCurveTo(u * W, v * H - px, (u + w / W) * W, v * H);
      ctx.stroke();
    }
  }
  ctx.restore();

  // ── snow crystals scattered over the drifts ──────────────────────────────
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const sparkN = Math.round(q.sparkles * Math.pow(clamp((W * H) / (1440 * 900), 0.2, 3.5), 0.6));
  for (let k = 0; k < sparkN; k++) {
    const u = rng();
    const v = horizon + 0.008 + Math.pow(rng(), 0.82) * (0.995 - horizon);
    const ff = starFalloff(u, v);
    if (ff < 0.08) continue;
    // leave the quiet middle of the right field mostly alone
    if (u > 0.68 && u < 0.98 && v < 0.72) {
      if (rng() < 0.72) continue;
    }
    const depthK = smoothstep(horizon + 0.01, 0.95, v);
    const warm = bell2(u - 0.56, 0.12) * bell2(v - 0.8, 0.08);
    const isWarm = rng() < 0.16 + 0.68 * warm;
    const size = (0.5 + Math.pow(rng(), 4.2) * 1.7) * px * (0.7 + 0.55 * depthK) + 0.2;
    const a = (0.1 + 0.62 * Math.pow(rng(), 2.4)) * ff * (0.55 + 0.6 * depthK);
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.fillStyle = isWarm ? 'rgb(255,222,174)' : rng() < 0.3 ? 'rgb(206,234,250)' : 'rgb(160,210,244)';
    ctx.fillRect(u * W, v * H, size, size);
    if (a > 0.42 && rng() < 0.25) {
      ctx.globalAlpha = clamp(a * 1.25, 0, 1);
      const sr = (4 + 6 * rng()) * px;
      ctx.drawImage(isWarm ? sparkWarm : sparkIce, u * W - sr, v * H - sr, sr * 2, sr * 2);
    }
  }
  ctx.restore();

  // ── frosted grass tufts: only in the far bottom corners ─────────────────
  const grassN = Math.max(3, Math.round(q.grass / 2.6));
  const tufts = [
    [0.935, 0.988], [0.985, 0.962], [0.89, 1.0], [0.02, 0.988], [0.055, 1.0],
    [0.76, 0.997], [0.845, 0.994],
  ];
  ctx.save();
  for (let t = 0; t < tufts.length; t++) {
    const [tx, ty] = tufts[t];
    const blades = Math.max(2, Math.round(grassN / 3));
    for (let b = 0; b < blades; b++) {
      const bx = (tx + (rng() - 0.5) * 0.05) * W;
      const by = (ty + (rng() - 0.4) * 0.018) * H;
      const len = (0.010 + rng() * 0.022) * H * (L.tall ? 1.15 : 1);
      const lean = (rng() - 0.5) * len * 0.95;
      const bend = (rng() - 0.5) * len * 0.35;
      const bright = rng();
      ctx.strokeStyle = `rgba(${24 + bright * 30},${46 + bright * 42},${62 + bright * 44},${0.32 + rng() * 0.3})`;
      ctx.lineWidth = (0.5 + rng() * 0.75) * px + 0.18;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + lean * 0.45 + bend, by - len * 0.55, bx + lean, by - len);
      ctx.stroke();
      if (rng() < 0.42) {
        ctx.fillStyle = `rgba(224,238,250,${0.25 + rng() * 0.25})`;
        ctx.beginPath();
        ctx.arc(bx + lean, by - len, (0.7 + rng() * 0.8) * px + 0.2, 0, TAU);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// 7 · Final grade: quiet title corner, tree bay, vignette, film grain
// ─────────────────────────────────────────────────────────────
function drawGrade(ctx, W, H, L, q, seed, px) {
  const rng = mulberry32(seed ^ 0x70f3a1c7);
  const tall = L.tall;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';

  // Evening ink settling over the bottom edge (behind the toolbar / sheet).
  let bot = ctx.createLinearGradient(0, H * (tall ? 0.76 : 0.88), 0, H);
  bot.addColorStop(0, 'rgba(3, 6, 15, 0)');
  bot.addColorStop(tall ? 0.5 : 0.62, tall ? 'rgba(3, 6, 15, 0.34)' : 'rgba(3, 6, 15, 0.3)');
  bot.addColorStop(1, tall ? 'rgba(2, 5, 12, 0.72)' : 'rgba(2, 5, 12, 0.58)');
  ctx.fillStyle = bot;
  ctx.fillRect(0, H * (tall ? 0.76 : 0.88), W, H * (tall ? 0.24 : 0.12));

  // Left-bottom title corner: broad, soft ink pool so the calligraphy sits
  // on a calm field. Kept gentler near the horizon so the portrait snow
  // ledge on the left can still carry a tiny silhouette.
  if (tall) {
    softGlow(ctx, 0.5 * W, 0.86 * H, 0.78 * W, 0.19 * H, [3, 6, 15], 0.62);
    softGlow(ctx, 0.08 * W, 0.65 * H, 0.5 * W, 0.17 * H, [3, 6, 15], 0.3);
    softGlow(ctx, 0.5 * W, 0.49 * H, 0.2 * W, 0.07 * H, [3, 6, 15], 0.22);
  } else {
    softGlow(ctx, 0.09 * W, 0.84 * H, 0.52 * W, 0.31 * H, [3, 6, 15], 0.8);
    softGlow(ctx, 0.07 * W, 0.66 * H, 0.38 * W, 0.18 * H, [3, 6, 15], 0.46);
    softGlow(ctx, 0.25 * W, 0.96 * H, 0.55 * W, 0.16 * H, [3, 6, 15], 0.42);
  }

  // The tree bay: a breath of extra ink behind where the fir will stand so
  // its 52k lights and glass jewels keep the contrast.
  softGlow(ctx, 0.542 * W, 0.43 * H, 0.21 * W, 0.31 * H, [3, 7, 19], 0.26);

  // top margin / status bar
  let top = ctx.createLinearGradient(0, 0, 0, H * 0.11);
  top.addColorStop(0, 'rgba(2, 5, 14, 0.5)');
  top.addColorStop(1, 'rgba(2, 5, 14, 0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, H * 0.11);

  // lens vignette
  const cx = 0.53 * W;
  const cy = 0.47 * H;
  const inner = Math.min(W, H) * 0.34;
  const outer = Math.hypot(W * 0.62, H * 0.62);
  const vg = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
  vg.addColorStop(0, 'rgba(2, 5, 12, 0)');
  vg.addColorStop(0.62, 'rgba(2, 5, 12, 0.12)');
  vg.addColorStop(0.85, 'rgba(2, 5, 12, 0.36)');
  vg.addColorStop(1, 'rgba(1, 3, 9, 0.6)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // film grain: millions of tiny dabs avoid banding in the big gradients and
  // give the illustration a printed, hand-made surface.
  ctx.save();
  const grainK = q.grain;
  const lightN = Math.round(4800 * grainK * Math.pow(clamp((W * H) / (1440 * 900), 0.2, 3.2), 0.72));
  for (let i = 0; i < lightN; i++) {
    const x = rng() * W;
    const y = rng() * H;
    // keep the dark title corner even quieter
    const quiet = starFalloff(x / W, y / H);
    ctx.fillStyle = rng() < 0.24 ? 'rgba(206,226,250,1)' : 'rgba(255,255,255,1)';
    ctx.globalAlpha = (0.012 + rng() * 0.022) * (0.4 + 0.6 * quiet);
    const s = rng() < 0.86 ? 1 : 1.6;
    ctx.fillRect(x, y, s, s);
  }
  const darkN = Math.round(1800 * grainK * Math.pow(clamp((W * H) / (1440 * 900), 0.2, 3.2), 0.72));
  for (let i = 0; i < darkN; i++) {
    ctx.fillStyle = 'rgba(2, 5, 12, 1)';
    ctx.globalAlpha = 0.02 + rng() * 0.035;
    ctx.fillRect(rng() * W, rng() * H, 1, 1);
  }
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// paintValleyBackdrop — public API (Canvas2D only)
// ─────────────────────────────────────────────────────────────
export function paintValleyBackdrop(canvas, options = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('paintValleyBackdrop(canvas, …) expects a 2D canvas element');
  }
  const W = Math.max(1, Math.round(canvas.width || 0));
  const H = Math.max(1, Math.round(canvas.height || 0));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('paintValleyBackdrop: 2D canvas context is unavailable');
  const quality = normalizeQuality(options.quality == null ? DEFAULT_QUALITY : options.quality);
  const q = QUALITY_TABLE[quality];
  const seed = sanitizeSeed(options.seed === undefined ? DEFAULT_SEED : options.seed);
  const aspect = W / H;
  const L = buildLayout(aspect);
  const px = Math.sqrt((W * H) / (1440 * 900));
  const doc = canvas.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) throw new Error('paintValleyBackdrop: unable to create offscreen canvases');
  const curtains = buildCurtains(L);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#060a18';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1 · sky gradient + Milky Way
  {
    const fw = Math.max(120, Math.round(Math.sqrt(q.skyPixels * aspect)));
    const fh = Math.max(120, Math.round(fw / aspect));
    const field = buildSkyField(doc, fw, fh, L, seed);
    ctx.drawImage(field, 0, 0, W, H);
  }

  // 2 · aurora body (additive field)
  {
    const aw = Math.max(110, Math.round(Math.sqrt(q.auroraPixels * aspect)));
    const ah = Math.max(110, Math.round(aw / aspect));
    const field = buildAuroraField(doc, aw, ah, L, seed, curtains);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(field, 0, 0, W, H);
    ctx.restore();
  }

  // 3 · soft galaxy knots (violet / rose / ice)
  drawNebulaKnots(ctx, W, H, L, q, seed);

  // 4 · fine aurora fibres, crisp hems and luminous motes
  drawAuroraDetails(ctx, W, H, L, q, seed, curtains, px);

  // 5 · stars: field, Milky Way dust, four-point sparkles
  const sprites = [starSprite(doc, [150, 204, 255]), starSprite(doc, [255, 216, 168]), starSprite(doc, [188, 164, 255])];
  drawStars(ctx, W, H, L, q, seed, px, sprites);

  // 6 · snow mountains + snowfield base (alpha field)
  {
    const fw = Math.max(140, Math.round(Math.sqrt(q.terrainPixels * aspect)));
    const fh = Math.max(140, Math.round(fw / aspect));
    const terrain = buildTerrainField(doc, fw, fh, L, seed);
    ctx.drawImage(terrain.canvas, 0, 0, W, H);
    drawMountainDetail(ctx, W, H, L, seed, px, terrain);
  }

  // 7 · snowline atmosphere: glow hugging the horizon
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  softGlow(ctx, 0.7 * W, (L.horizon - 0.004) * H, 0.45 * W, 0.035 * H, [86, 146, 166], L.tall ? 0.1 : 0.13);
  softGlow(ctx, 0.2 * W, (L.horizon + 0.006) * H, 0.3 * W, 0.022 * H, [74, 130, 152], 0.08);
  ctx.restore();

  // 8 · spruce belts
  drawForest(ctx, W, H, L, q, seed, px);

  // 9 · sculpted snow: drifts, crest highlights, reflections, glints, grass
  drawSnowDetails(ctx, W, H, L, q, seed, px, sprites);

  // 10 · final grade
  drawGrade(ctx, W, H, L, q, seed, px);

  ctx.restore();
  return canvas;
}

// ─────────────────────────────────────────────────────────────
// createAuroraOverlay — additive shader plane that follows the camera
// ─────────────────────────────────────────────────────────────
const AURORA_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const AURORA_FRAGMENT = `
precision highp float;

varying vec2 vUv;
uniform float uTime;
uniform float uAspect;
uniform float uGalaxy;
uniform float uDim;
uniform float uSeed;

#ifndef AURORA_OCTAVES
#define AURORA_OCTAVES 3
#endif
#ifndef AURORA_FINE
#define AURORA_FINE 1
#endif

// Hash without sine — stable on every driver, no reliance on huge arguments.
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + uSeed * 5.137);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.55;
  float n = 0.0;
  for (int i = 0; i < AURORA_OCTAVES; i++) {
    s += a * vnoise(p);
    n += a;
    p = mat2(1.62, 1.18, -1.18, 1.62) * p + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return s / max(n, 0.0001);
}

// Long vertical light fibres inside a curtain. x varies quickly, y slowly.
float strands(vec2 p, float flow, float freq, float seed) {
  float warp = fbm(vec2(p.x * 2.3 + seed * 3.1 + flow * 1.7, p.y * 1.45 - flow * 0.8 + seed)) - 0.5;
  float bend = 0.016 * sin(p.y * 10.0 + p.x * 6.0 + flow * 2.2 + seed * 7.0);
  float x = (p.x + bend + warp * 0.095) * freq + seed * 11.3 + flow * 3.3;
  float y = p.y * 1.15 + seed * 2.7 - flow * 0.45;
  return fbm(vec2(x, y));
}

void main() {
  // screen-space coords with y growing downward (like the painted backdrop)
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  float aspect = max(uAspect, 0.2);
  float tall = 1.0 - smoothstep(0.82, 1.08, aspect);
  float gal = clamp(uGalaxy, 0.0, 1.0);
  float t = uTime;
  float flow = t * 0.052;

  // On portrait screens the whole composition lifts a touch to keep the
  // curtains well above the mountain line (~0.45–0.60).
  float gx = p.x;
  float gy = p.y + 0.044 * tall;

  // shared noise/fibre fields
  float w1 = fbm(vec2(p.x * 2.4 + 3.7 + flow * 0.35, p.y * 2.0 + 1.2 - flow * 0.22));
  float s1 = strands(vec2(gx, gy), flow, mix(12.5, 10.8, tall), 0.31);
  float s2 = s1;
#if AURORA_FINE
  s2 = strands(vec2(gx, gy), -flow * 0.72 + 0.4, 22.5, 0.73);
#endif
  float fine = vnoise(vec2(gx * 68.0 + flow * 4.0, gy * 3.2 + 1.7));
  float fine2 = vnoise(vec2(gx * 126.0 - flow * 3.0 + 5.1, gy * 4.1 + 6.3));

  float fiber = clamp(smoothstep(0.33, 0.72, s1) * (0.62 + 0.55 * fine) + 0.34 * smoothstep(0.44, 0.84, s2) + 0.16 * (fine2 - 0.5), 0.0, 1.0);
  float fiberCore = fiber * fiber;

  vec3 accum = vec3(0.0);

  // palette in linear-light terms (the composer's OutputPass ACES-maps these)
  vec3 cEmerald = vec3(0.055, 0.720, 0.340);
  vec3 cTeal    = vec3(0.080, 0.560, 0.510);
  vec3 cIce     = vec3(0.190, 0.640, 0.920);
  vec3 cViolet  = vec3(0.460, 0.300, 0.940);
  vec3 cRose    = vec3(0.840, 0.330, 0.560);
  vec3 cMint    = vec3(0.150, 0.700, 0.640);

  // widen envelopes smoothly as the galaxy comes in
  float widen = gal * 0.9;

  // ── 1 · cool back curtain (left / upper) ────────────────────────────────
  {
    float hem = 0.198 + 0.030 * sin(gx * 5.4 + 2.1) + 0.012 * sin(gx * 12.7 + 0.4 + t * 0.08);
    hem += 0.006 * sin(t * 0.15 + gx * 4.4);
    float env = smoothstep(-0.08 - 0.05 * gal, 0.10, gx) * (1.0 - smoothstep(0.42, 0.68 + 0.06 * gal, gx));
    env *= max(0.0, 0.55 + 0.45 * sin(gx * 7.2 + 1.0 + t * 0.05));
    env = mix(env, pow(max(env, 0.0001), 0.58), widen);
    float d = hem - gy;
    if (env > 0.002 && d > -0.06 && d < 0.4) {
      float body = smoothstep(-0.004, 0.006, d) * exp(-max(d, 0.0) * (5.6 + 1.4 * w1)) * env;
      float hemLine = exp(-abs(d) / 0.008) * env;
      float below = (1.0 - smoothstep(-0.004, 0.003, d)) * exp(-max(-d, 0.0) * 36.0) * env * 0.38;
      vec3 base = mix(cTeal, cIce, smoothstep(0.0, 0.12, d) * 0.8);
      vec3 galc = mix(cRose, cViolet, smoothstep(0.0, 0.16, d) * 0.8);
      galc = mix(galc, cMint, smoothstep(0.08, 0.25, d) * 0.55);
      vec3 col = mix(base, galc, gal * 0.8);
      accum += col * ((body * (0.2 + 0.9 * fiber) + hemLine * 0.24) * 0.58 + below * 0.34) * (1.0 + 0.2 * gal);
    }
  }

  // ── 2 · main emerald curtain ────────────────────────────────────────────
  {
    float hem = 0.294 + 0.044 * sin(gx * 5.0 - 0.5) + 0.017 * sin(gx * 11.2 + 1.15) + 0.005 * sin(gx * 24.0 + 0.3);
    hem += 0.007 * sin(t * 0.17 + gx * 5.6);
    float env = smoothstep(0.14 - 0.1 * gal, 0.32 - 0.02 * gal, gx) * (1.0 - smoothstep(0.92, 1.05 + 0.04 * gal, gx));
    env *= max(0.0, 0.62 + 0.38 * sin(gx * 6.3 + 0.6 + t * 0.06));
    env = mix(env, pow(max(env, 0.0001), 0.6), widen);
    float d = hem - gy;
    if (env > 0.002 && d > -0.065 && d < 0.46) {
      float body = smoothstep(-0.0035, 0.0055, d) * exp(-max(d, 0.0) * (4.6 + 1.5 * w1)) * env;
      float hemLine = exp(-abs(d) / 0.0072) * env * (0.45 + 0.55 * smoothstep(0.26, 0.74, s1));
      float below = (1.0 - smoothstep(-0.004, 0.0025, d)) * exp(-max(-d, 0.0) * 32.0) * env * 0.5;
      vec3 base = mix(cEmerald, mix(cTeal, cIce, 0.5), smoothstep(0.0, 0.14, d));
      base = mix(base, cViolet, smoothstep(0.11, 0.30, d) * 0.3);
      vec3 galc = mix(cRose, cViolet, smoothstep(0.0, 0.055, d));
      galc = mix(galc, mix(cTeal, cMint, 0.5), smoothstep(0.045, 0.24, d) * 0.72);
      vec3 col = mix(base, galc, gal * 0.84);
      float profile = body * (0.15 + 0.9 * fiber + 0.28 * fiberCore) + hemLine * 0.46 + below * 0.46;
      accum += col * profile * (1.0 + 0.28 * gal);
    }
  }

  // ── 3 · violet high layer ───────────────────────────────────────────────
  {
    float hem = 0.228 + 0.032 * sin(gx * 6.0 + 1.85) + 0.012 * sin(gx * 14.3 + 0.5 + t * 0.06);
    hem += 0.006 * sin(t * 0.13 + gx * 5.1 + 1.1);
    float env = smoothstep(0.52 - 0.06 * gal, 0.70, gx) * (1.0 - smoothstep(0.92, 1.04 + 0.04 * gal, gx));
    env *= max(0.0, 0.58 + 0.42 * sin(gx * 9.4 + 0.9 + t * 0.04));
    env = mix(env, pow(max(env, 0.0001), 0.55), widen);
    float d = hem - gy;
    if (env > 0.002 && d > -0.05 && d < 0.36) {
      float body = smoothstep(-0.0035, 0.005, d) * exp(-max(d, 0.0) * (5.4 + 1.7 * w1)) * env;
      float hemLine = exp(-abs(d) / 0.0075) * env;
      float below = (1.0 - smoothstep(-0.004, 0.0025, d)) * exp(-max(-d, 0.0) * 36.0) * env * 0.36;
      vec3 base = mix(mix(cViolet, cRose, 0.26 + 0.16 * sin(gx * 9.0 + t * 0.1)), cIce, smoothstep(0.0, 0.16, d) * 0.45);
      vec3 galc = mix(cRose, cViolet, smoothstep(0.0, 0.12, d) * 0.6);
      galc = mix(galc, cTeal, smoothstep(0.10, 0.30, d) * 0.4);
      vec3 col = mix(base, galc, gal * 0.62);
      accum += col * ((body * (0.18 + 0.88 * fiber + 0.3 * fiberCore) + hemLine * 0.34) * 0.55 + below * 0.3) * (1.0 + 0.2 * gal);
    }
  }

  // ── 4 · low echo curtain near the horizon ───────────────────────────────
  {
    float hem = 0.432 + 0.026 * sin(gx * 6.1 + 2.5) + 0.010 * sin(gx * 13.4 + 0.3);
    hem += 0.005 * sin(t * 0.12 + gx * 5.8 + 2.2);
    float env = smoothstep(0.38 - 0.12 * gal, 0.58, gx) * (1.0 - smoothstep(0.94, 1.07 + 0.04 * gal, gx));
    env *= max(0.0, 0.5 + 0.5 * sin(gx * 8.0 + 0.6 + t * 0.05));
    env = mix(env, pow(max(env, 0.0001), 0.6), widen);
    float d = hem - gy;
    if (env > 0.002 && d > -0.035 && d < 0.22) {
      float body = smoothstep(-0.003, 0.004, d) * exp(-max(d, 0.0) * (7.0 + 1.6 * w1)) * env;
      float hemLine = exp(-abs(d) / 0.0065) * env;
      vec3 col = mix(mix(cEmerald, cTeal, 0.4), mix(cRose, cViolet, 0.55), gal * 0.55);
      accum += col * (body * (0.2 + 0.85 * fiber) * 0.95 + hemLine * 0.3) * 0.42 * (1.0 + 0.15 * gal);
    }
  }

  // ── 5 · rose accents at the far left (and the far right in galaxy) ───────
  {
    float hem = 0.238 + 0.028 * sin(gx * 6.6 + 0.7) + 0.010 * sin(gx * 15.3 + 1.2);
    hem += 0.004 * sin(t * 0.14 + gx * 7.0);
    float env = 0.95 * exp(-pow((gx - 0.075 - 0.03 * gal) / 0.085, 2.0)) + (0.32 + 0.55 * gal) * exp(-pow((gx - 0.97) / (0.07 + 0.04 * gal), 2.0));
    env = mix(env, pow(max(env, 0.0001), 0.6), widen);
    float d = hem - gy;
    if (env > 0.002 && d > -0.045 && d < 0.3) {
      float body = smoothstep(-0.003, 0.005, d) * exp(-max(d, 0.0) * (6.5 + 1.5 * w1)) * env;
      float hemLine = exp(-abs(d) / 0.007) * env;
      vec3 col = mix(mix(cRose, cViolet, 0.35), mix(cViolet, cRose, 0.3), gal * 0.5);
      accum += col * (body * (0.2 + 0.86 * fiber + 0.22 * fiberCore) * 0.9 + hemLine * 0.3) * 0.45 * env * (1.0 + 0.18 * gal);
    }
  }

  // ── galaxy-only broad lilac veil over the upper sky ─────────────────────
  if (gal > 0.001) {
    float veil = exp(-pow((gy - 0.27) / 0.15, 2.0)) * smoothstep(0.04, 0.3, gx) * (1.0 - smoothstep(0.82, 1.02, gx));
    veil *= 0.55 + 0.45 * w1 * 2.0;
    vec3 vc = mix(vec3(0.56, 0.26, 0.68), vec3(0.10, 0.56, 0.58), smoothstep(0.16, 0.42, gy));
    accum += vc * max(veil, 0.0) * gal * 0.09;
    // a wide, translucent second curtain lifts everything in galaxy mode
    float hemW = 0.372 + 0.03 * sin(gx * 4.0 + 1.3 + t * 0.07) + 0.012 * sin(gx * 9.5 + 0.8);
    float dW = hemW - gy;
    float envW = smoothstep(0.05, 0.25, gx) * (1.0 - smoothstep(0.9, 1.06, gx));
    float veilW = smoothstep(-0.01, 0.03, dW) * exp(-max(dW, 0.0) * 5.0) * envW * (0.45 + 0.55 * fiber);
    accum += mix(vec3(0.60, 0.28, 0.76), vec3(0.12, 0.66, 0.62), smoothstep(0.0, 0.12, dW)) * veilW * gal * 0.12;
  }

  // slow breathing so even a calm tree view feels alive; the overall power is
  // kept modest — the painted valley carries the colour, this plane only adds
  // the moving light.
  accum *= (0.9 + 0.1 * sin(t * 0.31 + w1 * 5.0)) * 0.26;

  // ── safety masks ────────────────────────────────────────────────────────
  float topFade = smoothstep(0.0, 0.11, p.y);
  float fadeStart = mix(0.46, 0.335, tall);
  float fadeEnd = mix(0.64, 0.455, tall);
  float lowerFade = 1.0 - smoothstep(fadeStart, fadeEnd, p.y + 0.015 * sin(p.x * 6.0 + 1.0));
  float titleMask = (1.0 - smoothstep(0.24, 0.50, p.x)) * smoothstep(0.40, 0.58, p.y);
  float mask = topFade * lowerFade * mix(1.0, 0.05, titleMask);
  accum *= mask * clamp(uDim, 0.0, 1.0);

  gl_FragColor = vec4(clamp(accum, 0.0, 4.0), 1.0);
}
`;

const OVERLAY_QUALITY = {
  low: { AURORA_OCTAVES: 2, AURORA_FINE: 0 },
  balanced: { AURORA_OCTAVES: 2, AURORA_FINE: 1 },
  high: { AURORA_OCTAVES: 3, AURORA_FINE: 1 },
};

export function createAuroraOverlay(options = {}) {
  const { THREE, camera, quality = DEFAULT_QUALITY, seed = DEFAULT_SEED } = options || {};
  if (!THREE || !THREE.ShaderMaterial || !THREE.PlaneGeometry) {
    throw new TypeError('createAuroraOverlay: pass { THREE } with three.js constructors');
  }
  if (!camera) throw new TypeError('createAuroraOverlay: pass { camera }');
  let q = normalizeQuality(quality);
  const seedU = sanitizeSeed(seed);

  const geometry = new THREE.PlaneGeometry(1, 1);
  const uniforms = {
    uTime: { value: 0 },
    uAspect: { value: camera.aspect || 1.6 },
    uGalaxy: { value: 0 },
    uDim: { value: 1 },
    uSeed: { value: ((seedU % 997) + 0.5) / 997 },
  };
  const material = new THREE.ShaderMaterial({
    name: 'ValleyAuroraOverlayMaterial',
    uniforms,
    vertexShader: AURORA_VERTEX,
    fragmentShader: AURORA_FRAGMENT,
    defines: Object.assign({}, OVERLAY_QUALITY[q]),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'ValleyAuroraOverlay';
  mesh.renderOrder = -20;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = true;

  const state = {
    quality: q,
    clock: 0,
    lastTime: NaN,
    disposed: false,
    hasFirstFrame: false,
  };
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _euler = new THREE.Euler(); // reserved for non-perspective fallbacks

  function update(time, opts) {
    if (state.disposed) return;
    const o = opts || {};
    const tt = Number.isFinite(+time) ? +time : 0;
    if (!Number.isFinite(state.lastTime)) {
      state.lastTime = tt;
      if (!state.hasFirstFrame) state.clock = Math.max(0, tt % 4096);
    }
    let dt = tt - state.lastTime;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.25) dt = 0.25;
    state.lastTime = tt;
    const reduced = !!o.reduced;
    // Reduced motion: time almost stops (a very slow drift), no hard cut.
    state.clock += dt * (reduced ? 0.045 : 1);
    state.hasFirstFrame = true;

    uniforms.uTime.value = state.clock;
    const g = Number(o.galaxy);
    uniforms.uGalaxy.value = Number.isFinite(g) ? clamp(g, 0, 1) : 0;
    const d = o.dim === undefined ? 1 : Number(o.dim);
    uniforms.uDim.value = Number.isFinite(d) ? clamp(d, 0, 1) : 1;

    // Follow the camera: a big, camera-facing plane far down the view axis.
    camera.updateWorldMatrix(true, false);
    camera.matrixWorld.decompose(_pos, _quat, _scale);
    _fwd.set(0, 0, -1).applyQuaternion(_quat);
    const far = Number.isFinite(camera.far) && camera.far > 0 ? camera.far : 320;
    let dist = Math.min(220, Math.max(48, far * 0.55));
    if (dist > far * 0.88) dist = far * 0.88;
    mesh.quaternion.copy(_quat);
    mesh.position.copy(_pos).addScaledVector(_fwd, dist);

    if (camera.isPerspectiveCamera) {
      const fov = (camera.fov * Math.PI) / 180;
      const vh = 2 * Math.tan(fov * 0.5) * dist * 1.012;
      const vw = vh * (camera.aspect || 1.6);
      mesh.scale.set(vw, vh, 1);
      uniforms.uAspect.value = camera.aspect || 1.6;
    } else if (camera.isOrthographicCamera) {
      const zoom = camera.zoom || 1;
      const vw = ((camera.right - camera.left) / zoom) * 1.012;
      const vh = ((camera.top - camera.bottom) / zoom) * 1.012;
      mesh.scale.set(vw, vh, 1);
      uniforms.uAspect.value = vw / Math.max(vh, 0.0001);
    } else {
      mesh.scale.set(1, 1, 1);
      uniforms.uAspect.value = camera.aspect || 1.6;
    }
  }

  function setQuality(next) {
    if (state.disposed) return;
    const nq = normalizeQuality(next);
    if (nq === state.quality) return;
    state.quality = nq;
    material.defines = Object.assign({}, OVERLAY_QUALITY[nq]);
    material.needsUpdate = true;
  }

  function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    if (mesh.parent && typeof mesh.parent.remove === 'function') mesh.parent.remove(mesh);
    if (geometry && typeof geometry.dispose === 'function') geometry.dispose();
    if (material && typeof material.dispose === 'function') material.dispose();
  }

  return { mesh, update, setQuality, dispose };
}
