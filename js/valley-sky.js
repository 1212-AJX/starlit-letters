// ─────────────────────────────────────────────────────────────
// 星愿来信 · v1.3 「极光松林灯谷」 / Aurora Pine-Lantern Valley
// js/valley-sky.js — 原创程序化静态远景 + 动态极光光幕（零外链、零素材）
//
//   paintValleyBackdrop(canvas, { quality = 'high', seed = 20261225 } = {})
//     在已确定尺寸的 canvas 上一次性绘制完整不透明冬夜绘本远景（纯 Canvas2D，
//     此半区不引用 three）。横屏 / 竖屏使用各自独立的构图数据。
//
//   createAuroraOverlay({ THREE, camera, quality = 'high', seed = 20261225 } = {})
//     → { mesh, update(time, { galaxy, dim, reduced }), setQuality(q), dispose() }
//     跟随相机的远平面光幕（加法混合、depthWrite=false、depthTest=true、
//     renderOrder=-20）。只负责“会呼吸的极光薄绸”，不压标题与树身。
//
// 画面：墨夜蓝/深蓝紫夜空 → 稀疏星与银河 → 几条青绿/青蓝/紫粉极光薄绸 →
//       圆润雪丘远山（无刀削冰峰）→ 冷雾林线 → 层层冷杉林海 →
//       雪谷灯村（斜顶木屋、暖窗、教堂尖塔、炊烟、蜿蜒串灯小径）→
//       起伏雪原 → 纸雕式暗角/留白收束。
// 安全区：左下标题区压暗低对比；中央主树背后安静（无亮窗/高对比线）；
//         右侧木屋与鹿群舞台 (约 x .70-.95, y .646-.82 横屏) 留给 fauna 层；
//         右上倒计时与顶部状态栏只留余量。
// ─────────────────────────────────────────────────────────────

const TAU = Math.PI * 2;
const DEFAULT_SEED = 20261225;
const DEFAULT_QUALITY = 'high';

// 画质档：像素字段面积 + 细节数量。长边 1920/1536/1280 由调用方决定。
const QUALITY_TABLE = {
  low: {
    skyPixels: 66000, auroraPixels: 44000, snowPixels: 104000,
    fieldStars: 520, bandStars: 300, glints: 3,
    rays: 34, hems: 30, motes: 12,
    forestFar: 0.56, forestMid: 0.6, forestNear: 0.64,
    sparkles: 150, ripples: 0.5, grain: 0.5,
  },
  balanced: {
    skyPixels: 126000, auroraPixels: 86000, snowPixels: 200000,
    fieldStars: 820, bandStars: 500, glints: 6,
    rays: 82, hems: 72, motes: 30,
    forestFar: 0.8, forestMid: 0.82, forestNear: 0.84,
    sparkles: 340, ripples: 0.78, grain: 0.76,
  },
  high: {
    skyPixels: 214000, auroraPixels: 142000, snowPixels: 312000,
    fieldStars: 1180, bandStars: 760, glints: 9,
    rays: 146, hems: 112, motes: 52,
    forestFar: 1, forestMid: 1, forestNear: 1,
    sparkles: 600, ripples: 1, grain: 1,
  },
};

// ─────────────────────────────────────────────────────────────
// 0 · 基础数学 / 随机 / 画布工具（均为纯函数，可测试）
// ─────────────────────────────────────────────────────────────
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(a, b, x) {
  if (a === b) return x < a ? 0 : 1;
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
const bell2 = (x, w) => Math.exp(-(x * x) / (w * w));

export function normalizeQuality(q) {
  const k = String(q == null ? DEFAULT_QUALITY : q).trim().toLowerCase();
  return k === 'low' || k === 'balanced' || k === 'high' ? k : DEFAULT_QUALITY;
}
export function sanitizeSeed(seed) {
  const n = Number(seed);
  if (!Number.isFinite(n)) return DEFAULT_SEED >>> 0;
  return n >>> 0;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 平滑值噪声 + 分形噪声（返回 0..1）
export function makeNoise(seed) {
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
    let s = 0, a = 1, n = 0;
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

const _a4 = (a) => Math.round(clamp(a, 0, 1) * 10000) / 10000;
function css(rgb, a) {
  if (a === undefined) return `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`;
  return `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${_a4(a)})`;
}

// 软椭圆光晕（径向渐变，径向坐标在单位圆内；可用 transform 拉伸）。
// 注意：以当前 globalCompositeOperation 合成，调用方自行决定 source-over / lighter。
function softGlow(ctx, cx, cy, rx, ry, rgb, alpha, inner = 0) {
  if (!(rx > 0) || !(ry > 0) || !(alpha > 0)) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, inner, 0, 0, 1);
  g.addColorStop(0, css(rgb, alpha));
  g.addColorStop(0.34, css(rgb, alpha * 0.58));
  g.addColorStop(0.64, css(rgb, alpha * 0.22));
  g.addColorStop(0.86, css(rgb, alpha * 0.055));
  g.addColorStop(1, css(rgb, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-1.08, -1.08, 2.16, 2.16);
  ctx.restore();
}

// C1 平滑的一维曲线（分段三次 Hermite，控制点按 x 递增）
export function makeSpline(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  const tang = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    tang[i] = (b[1] - a[1]) / Math.max(1e-6, b[0] - a[0]);
  }
  return function curve(u) {
    if (u <= pts[0][0]) return pts[0][1];
    if (u >= pts[n - 1][0]) return pts[n - 1][1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid][0] <= u) lo = mid;
      else hi = mid;
    }
    const x0 = pts[lo][0], y0 = pts[lo][1], x1 = pts[hi][0], y1 = pts[hi][1];
    const h = x1 - x0;
    const t = (u - x0) / h;
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return h00 * y0 + h10 * h * tang[lo] + h01 * y1 + h11 * h * tang[hi];
  };
}

// 均匀 Catmull-Rom 采样（控制点二维数组，任意单位）
export function catmullSample(points, steps = 10) {
  const n = points.length;
  if (n < 2) return points.slice();
  const out = [];
  const gp = (i) => points[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    const p0 = gp(i - 1), p1 = gp(i), p2 = gp(i + 1), p3 = gp(i + 2);
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(points[n - 1].slice());
  return out;
}

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// 在给定 ctx 上按曲线 fn(u) 画出闭合的“山丘到画面底部”形状并填充。
function fillBelow(ctx, W, H, fn, bottomPx, fill, u0 = -0.04, u1 = 1.04, stepPx = 4) {
  const n = Math.max(16, Math.round(((u1 - u0) * W) / stepPx));
  ctx.beginPath();
  ctx.moveTo(u0 * W, bottomPx);
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    ctx.lineTo(u * W, fn(u) * H);
  }
  ctx.lineTo(u1 * W, bottomPx);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function traceCurve(ctx, W, H, fn, u0, u1, stepPx = 4, offsetY = 0) {
  const n = Math.max(8, Math.round(((u1 - u0) * W) / stepPx));
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    const x = u * W, y = fn(u) * H + offsetY;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

// 水平渐变（alpha 分段），用于山脊描边 / 边缘雾化
function hGrad(ctx, W, stops) {
  const g = ctx.createLinearGradient(0, 0, W, 0);
  for (const s of stops) g.addColorStop(clamp(s[0], 0, 1), css(s[1], s[2]));
  return g;
}

// ─────────────────────────────────────────────────────────────
// 1 · 构图数据（横屏 / 竖屏各自独立）
// ─────────────────────────────────────────────────────────────
const WIDE_RIDGES = {
  farRidge: [[-0.04, 0.560], [0.04, 0.548], [0.12, 0.532], [0.20, 0.546], [0.28, 0.537], [0.36, 0.556], [0.45, 0.566], [0.54, 0.573], [0.62, 0.567], [0.70, 0.557], [0.76, 0.538], [0.825, 0.512], [0.885, 0.494], [0.935, 0.506], [0.975, 0.527], [1.04, 0.520]],
  farHill: [[-0.04, 0.600], [0.05, 0.584], [0.14, 0.574], [0.23, 0.586], [0.32, 0.600], [0.40, 0.612], [0.48, 0.622], [0.56, 0.624], [0.64, 0.612], [0.71, 0.598], [0.77, 0.588], [0.84, 0.574], [0.91, 0.580], [0.99, 0.590], [1.04, 0.588]],
  leftHill: [[-0.04, 0.646], [0.05, 0.622], [0.13, 0.614], [0.21, 0.622], [0.28, 0.636], [0.35, 0.648], [0.43, 0.660], [0.52, 0.670], [0.60, 0.674], [0.69, 0.676]],
  rightHill: [[0.58, 0.678], [0.625, 0.665], [0.675, 0.652], [0.725, 0.638], [0.77, 0.622], [0.815, 0.604], [0.86, 0.591], [0.905, 0.588], [0.948, 0.593], [0.985, 0.601], [1.04, 0.596]],
};
const TALL_RIDGES = {
  farRidge: [[-0.04, 0.520], [0.06, 0.506], [0.15, 0.498], [0.24, 0.508], [0.34, 0.520], [0.44, 0.516], [0.54, 0.524], [0.64, 0.516], [0.73, 0.502], [0.82, 0.486], [0.91, 0.494], [1.04, 0.504]],
  farHill: [[-0.04, 0.556], [0.05, 0.544], [0.14, 0.538], [0.22, 0.548], [0.31, 0.566], [0.40, 0.582], [0.50, 0.588], [0.60, 0.586], [0.68, 0.578], [0.74, 0.566], [0.80, 0.552], [0.87, 0.545], [0.94, 0.552], [1.04, 0.558]],
  leftHill: [[-0.04, 0.592], [0.04, 0.576], [0.12, 0.568], [0.20, 0.576], [0.28, 0.59], [0.36, 0.6], [0.46, 0.606]],
  rightHill: [[0.58, 0.602], [0.64, 0.594], [0.70, 0.582], [0.75, 0.57], [0.80, 0.56], [0.85, 0.556], [0.90, 0.56], [0.96, 0.568], [1.04, 0.572]],
};

const WIDE_CHALETS = [
  { x: 0.797, y: 0.6100, s: 0.0186, style: 'B', glow: 0.76, smoke: false, variant: 1, chim: 'R', quiet: 1 },
  { x: 0.912, y: 0.5945, s: 0.0218, style: 'A', glow: 0.92, smoke: true, variant: 0, chim: 'R' },
  { x: 0.948, y: 0.6008, s: 0.0182, style: 'B', glow: 0.74, smoke: false, variant: 0, chim: 'L' },
  { x: 0.766, y: 0.6280, s: 0.0198, style: 'A', glow: 0.84, smoke: true, variant: 1, chim: 'L', quiet: 1 },
];
const WIDE_CHURCH = { x: 0.862, y: 0.5978, s: 0.0160, nave: 'left', dim: 1 };
const WIDE_FAR_HUTS = [
  { x: 0.735, y: 0.5855, s: 0.0112, glow: 0.46 },
  { x: 0.754, y: 0.5885, s: 0.0124, glow: 0.52 },
  { x: 0.088, y: 0.5900, s: 0.0110, glow: 0.4 },
  { x: 0.976, y: 0.6078, s: 0.0115, glow: 0.46 },
];

const TALL_CHALETS = [
  { x: 0.744, y: 0.5965, s: 0.0250, style: 'B', glow: 0.86, smoke: false, variant: 1, chim: 'L', dim: 1 },
  { x: 0.858, y: 0.5955, s: 0.0275, style: 'A', glow: 0.95, smoke: true, variant: 0, chim: 'L', dim: 1 },
  { x: 0.889, y: 0.6005, s: 0.0185, style: 'B', glow: 0.78, smoke: false, variant: 2, chim: 'R', dim: 1, quiet: 0.7 },
  { x: 0.166, y: 0.5940, s: 0.0235, style: 'A', glow: 0.64, smoke: true, variant: 1, chim: 'R', dim: 0.62 },
  { x: 0.086, y: 0.5945, s: 0.0190, style: 'A', glow: 0.74, smoke: true, variant: 0, chim: 'R', dim: 0.84 },
];
const TALL_CHURCH = { x: 0.808, y: 0.5998, s: 0.0152, nave: 'none', dim: 1 };
const TALL_FAR_HUTS = [{ x: 0.966, y: 0.5775, s: 0.0112, glow: 0.34 }];

const WIDE_PATHS = [
  {
    name: 'village', width: 0.0072, width1: 0.0050, lantern: 0.0108, dot0: 0.00205, dot1: 0.0014,
    tint: 0.045, halo: 0.045, glow: 0.64,
    pts: [[0.674, 0.642], [0.686, 0.648], [0.700, 0.650], [0.713, 0.646], [0.725, 0.640], [0.735, 0.633], [0.740, 0.625], [0.735, 0.618], [0.726, 0.617], [0.719, 0.621]],
  },
  {
    // 教堂门口仅留一小段极暗的远灯；x .822-.832 之间完全断开，绝不进入雄鹿净空
    name: 'approach', width: 0.0066, width1: 0.0044, lantern: 0.0118, dot0: 0.0018, dot1: 0.0013,
    tint: 0.026, halo: 0.026, glow: 0.50,
    pts: [[0.862, 0.6035], [0.858, 0.607], [0.853, 0.6095], [0.847, 0.612], [0.842, 0.615], [0.838, 0.618]],
  },
  {
    name: 'ridge', width: 0.0078, width1: 0.0048, lantern: 0.0112, dot0: 0.0020, dot1: 0.0013,
    tint: 0.036, halo: 0.028, glow: 0.52, dimZone: 'deer', dim: 0.45,
    pts: [[0.968, 0.612], [0.974, 0.622], [0.984, 0.631], [0.978, 0.641], [0.986, 0.650], [1.004, 0.655]],
  },
];
const TALL_PATHS = [
  {
    name: 'village', width: 0.0090, width1: 0.0054, lantern: 0.0100, dot0: 0.0025, dot1: 0.00145,
    tint: 0.10, halo: 0.115, glow: 0.76, dimZone: 'deer', dim: 0.55,
    pts: [[0.808, 0.603], [0.797, 0.608], [0.779, 0.614], [0.759, 0.620], [0.742, 0.628], [0.752, 0.637], [0.772, 0.642], [0.793, 0.647], [0.815, 0.654], [0.836, 0.66], [0.857, 0.664], [0.877, 0.665]],
  },
];

// 横屏静音区（归一化坐标）。用于星星/雪粒/山脊高光的权重与单测断言。
function makeZones(tall) {
  return tall
    ? {
        title: { x0: 0.03, x1: 0.84, y0: 0.82, y1: 0.92 },
        bay: { x0: 0.19, x1: 0.81, y0: 0.11, y1: 0.80 },
        stage: { x0: 0.90, x1: 0.975, y0: 0.59, y1: 0.68 },
        deer: { x0: 0.885, x1: 0.975, y0: 0.60, y1: 0.72 },
        stag: { x0: 0.895, x1: 0.97, y0: 0.62, y1: 0.675 },
        doe: { x0: 0.895, x1: 0.97, y0: 0.675, y1: 0.70 },
        fawn: { x0: 0.895, x1: 0.97, y0: 0.70, y1: 0.71 },
        header: { x0: 0, x1: 1, y0: 0, y1: 0.115 },
        countdown: { x0: 0.55, x1: 0.995, y0: 0, y1: 0.12 },
      }
    : {
        title: { x0: 0.03, x1: 0.42, y0: 0.60, y1: 0.84 },
        bay: { x0: 0.385, x1: 0.69, y0: 0.08, y1: 0.86 },
        stage: { x0: 0.70, x1: 0.95, y0: 0.646, y1: 0.82 },
        deer: { x0: 0.755, x1: 0.964, y0: 0.575, y1: 0.845 },
        stag: { x0: 0.755, x1: 0.822, y0: 0.578, y1: 0.772 },
        doe: { x0: 0.846, x1: 0.888, y0: 0.698, y1: 0.748 },
        fawn: { x0: 0.918, x1: 0.953, y0: 0.753, y1: 0.838 },
        header: { x0: 0, x1: 1, y0: 0, y1: 0.10 },
        countdown: { x0: 0.78, x1: 0.995, y0: 0, y1: 0.115 },
      };
}

function buildCurtains(tall) {
  const s0 = (u) => smoothstep(-0.045, 0.045, u) * (1 - smoothstep(0.955, 1.045, u));
  if (tall) {
    const mainHem = makeSpline([[-0.06, 0.268], [0.02, 0.252], [0.09, 0.224], [0.16, 0.200], [0.23, 0.194], [0.30, 0.212], [0.38, 0.236], [0.46, 0.244], [0.54, 0.236], [0.62, 0.222], [0.70, 0.202], [0.78, 0.182], [0.86, 0.178], [0.94, 0.192], [1.06, 0.214]]);
    const backHem = makeSpline([[-0.06, 0.206], [0.06, 0.188], [0.16, 0.168], [0.26, 0.170], [0.36, 0.186], [0.46, 0.206], [0.56, 0.214], [0.64, 0.202], [0.72, 0.184], [0.80, 0.166], [0.88, 0.156], [0.96, 0.166], [1.06, 0.182]]);
    const echoHem = makeSpline([[-0.06, 0.372], [0.10, 0.360], [0.25, 0.368], [0.42, 0.390], [0.60, 0.386], [0.78, 0.366], [0.92, 0.358], [1.06, 0.368]]);
    return [
      { name: 'veil', hem: backHem, env: (u) => clamp(s0(u) * (0.12 + 0.78 * bell2(u - 0.13, 0.075) + 0.80 * bell2(u - 0.83, 0.085) + 0.22 * bell2(u - 0.45, 0.07)), 0, 1), decay: 0.058, strength: 0.58, freq: 13.5, colHem: [82, 224, 226], colTop: [72, 136, 214] },
      { name: 'main', hem: mainHem, env: (u) => clamp(s0(u) * (0.22 + 0.88 * bell2(u - 0.105, 0.085) + 0.84 * bell2(u - 0.87, 0.10) + 0.28 * bell2(u - 0.49, 0.08)), 0, 1), decay: 0.076, strength: 0.95, freq: 11.5, colHem: [96, 240, 196], colTop: [54, 166, 196] },
      { name: 'violet', hem: (u) => 0.180 + 0.018 * Math.sin(u * 10.0 + 1.3) + 0.007 * Math.sin(u * 22.0 + 0.4), env: (u) => clamp(s0(u) * (0.66 * bell2(u - 0.2, 0.062) + 0.6 * bell2(u - 0.7, 0.065)), 0, 1), decay: 0.042, strength: 0.42, freq: 15.0, colHem: [170, 134, 238], colTop: [92, 96, 204] },
      { name: 'rose', hem: (u) => 0.228 + 0.012 * Math.sin(u * 13.0 + 0.7) + 0.006 * Math.sin(u * 27.0 + 1.1), env: (u) => clamp(0.36 * bell2(u - 0.045, 0.045) + 0.24 * bell2(u - 0.965, 0.04), 0, 1), decay: 0.038, strength: 0.3, freq: 17.0, colHem: [228, 150, 192], colTop: [138, 98, 190] },
      { name: 'echo', hem: echoHem, env: (u) => clamp(0.68 * (0.95 * bell2(u - 0.09, 0.11) + 0.9 * bell2(u - 0.91, 0.1) + 0.34 * bell2(u - 0.5, 0.15)), 0, 1), decay: 0.042, strength: 0.4, freq: 13.5, colHem: [78, 214, 190], colTop: [52, 128, 170] },
    ];
  }
  const mainHem = makeSpline([[-0.05, 0.386], [0.03, 0.371], [0.10, 0.343], [0.18, 0.312], [0.26, 0.292], [0.34, 0.300], [0.42, 0.324], [0.50, 0.330], [0.58, 0.310], [0.66, 0.286], [0.74, 0.262], [0.82, 0.244], [0.90, 0.236], [0.98, 0.246], [1.05, 0.262]]);
  const backHem = makeSpline([[-0.05, 0.300], [0.05, 0.278], [0.14, 0.248], [0.24, 0.226], [0.34, 0.238], [0.44, 0.260], [0.54, 0.270], [0.64, 0.252], [0.72, 0.224], [0.80, 0.192], [0.88, 0.174], [0.96, 0.180], [1.05, 0.196]]);
  const echoHem = makeSpline([[-0.05, 0.452], [0.10, 0.446], [0.25, 0.458], [0.45, 0.464], [0.65, 0.456], [0.82, 0.448], [0.95, 0.452], [1.05, 0.460]]);
  return [
    { name: 'veil', hem: backHem, env: (u) => clamp(s0(u) * (0.16 + 0.74 * bell2(u - 0.105, 0.09) + 0.86 * bell2(u - 0.765, 0.13) + 0.25 * bell2(u - 0.44, 0.08)), 0, 1), decay: 0.064, strength: 0.6, freq: 14.5, colHem: [82, 224, 226], colTop: [72, 136, 214] },
    { name: 'main', hem: mainHem, env: (u) => clamp(s0(u) * (0.24 + 0.86 * bell2(u - 0.16, 0.115) + 0.80 * bell2(u - 0.78, 0.135) + 0.25 * bell2(u - 0.47, 0.09)), 0, 1), decay: 0.084, strength: 0.95, freq: 13.0, colHem: [98, 242, 196], colTop: [54, 164, 196] },
    { name: 'violet', hem: (u) => 0.246 + 0.02 * Math.sin(u * 10.6 + 1.3) + 0.008 * Math.sin(u * 23.0 + 0.4) + 0.02 * (u - 0.6), env: (u) => clamp(s0(u) * (0.72 * bell2(u - 0.625, 0.07) + 0.36 * bell2(u - 0.905, 0.055)), 0, 1), decay: 0.052, strength: 0.46, freq: 16.0, colHem: [168, 132, 238], colTop: [90, 94, 202] },
    { name: 'rose', hem: (u) => 0.338 + 0.014 * Math.sin(u * 13.0 + 0.7) + 0.007 * Math.sin(u * 27.0 + 1.1), env: (u) => clamp(0.34 * bell2(u - 0.068, 0.05) + 0.18 * bell2(u - 0.975, 0.04), 0, 1), decay: 0.04, strength: 0.32, freq: 17.0, colHem: [228, 150, 190], colTop: [136, 96, 188] },
    { name: 'echo', hem: echoHem, env: (u) => clamp(0.52 * (bell2(u - 0.31, 0.13) + 0.62 * bell2(u - 0.90, 0.085)), 0, 1), decay: 0.036, strength: 0.28, freq: 13.5, colHem: [82, 202, 168], colTop: [52, 124, 156] },
  ];
}

export function buildLayout(aspect) {
  const a = Number.isFinite(aspect) && aspect > 0.01 ? aspect : 1.6;
  const tall = a < 0.84;
  const src = tall ? TALL_RIDGES : WIDE_RIDGES;
  const horizon = tall ? 0.6 : 0.699;
  const farRidge = makeSpline(src.farRidge);
  const farHill = makeSpline(src.farHill);
  const leftHill = makeSpline(src.leftHill);
  const rightHill = makeSpline(src.rightHill);
  const snowTop = tall
    ? (u) => 0.600 + 0.0038 * Math.sin(u * 6.2 + 0.9) + 0.0018 * Math.sin(u * 13.0 + 2.1) - 0.0035 * bell2(u - 0.86, 0.12)
    : (u) => 0.699 + 0.0065 * Math.sin(u * 4.6 + 0.6) + 0.0028 * Math.sin(u * 11.2 + 1.9) - 0.018 * bell2(u - 0.82, 0.15) + 0.004 * bell2(u - 0.28, 0.12);
  const gal = tall
    ? { y0: 0.018, slope: 0.37, amp: 0.026, freq: 4.0, phase: 0.35, width: 0.064 }
    : { y0: 0.006, slope: 0.42, amp: 0.035, freq: 4.5, phase: 0.30, width: 0.072 };
  const galaxyY = (u) => gal.y0 + gal.slope * u + gal.amp * Math.sin(u * gal.freq + gal.phase);
  const zones = makeZones(tall);
  return {
    aspect: a, tall, horizon, farRidge, farHill, leftHill, rightHill, snowTop, gal, galaxyY, zones,
    curtains: buildCurtains(tall),
    auroraFade: tall ? [0.062, 0.142] : [0.05, 0.118],
    chalets: tall ? TALL_CHALETS : WIDE_CHALETS,
    church: tall ? TALL_CHURCH : WIDE_CHURCH,
    farHuts: tall ? TALL_FAR_HUTS : WIDE_FAR_HUTS,
    paths: tall ? TALL_PATHS : WIDE_PATHS,
  };
}

function rectSoft(u, v, r, fx, fy) {
  return smoothstep(r.x0 - fx, r.x0 + fx, u) * (1 - smoothstep(r.x1 - fx, r.x1 + fx, u)) *
    smoothstep(r.y0 - fy, r.y0 + fy, v) * (1 - smoothstep(r.y1 - fy, r.y1 + fy, v));
}

// 区域遮罩（0..1）：标题 / 中央树湾 / 舞台 / 倒计时
export function regionMasks(L, u, v) {
  const z = L.zones;
  const bayCx = (z.bay.x0 + z.bay.x1) * 0.5;
  const bayCw = (z.bay.x1 - z.bay.x0) * 0.38;
  const bay = bell2(u - bayCx, bayCw) * smoothstep(z.bay.y0 - 0.05, z.bay.y0 + 0.06, v) * (1 - smoothstep(z.bay.y1 - 0.06, z.bay.y1 + 0.03, v));
  return {
    title: rectSoft(u, v, z.title, 0.045, 0.035),
    bay,
    stage: rectSoft(u, v, z.stage, 0.025, 0.018),
    countdown: rectSoft(u, v, z.countdown, 0.035, 0.025),
  };
}

// 前景鹿的安全区衰减：暖光 / 雪面反光 / 灯尘在这一带明显退让
export function deerFade(L, u, v, amount = 0.72) {
  const broad = 1 - amount * rectSoft(u, v, L.zones.deer, 0.018, 0.022);
  const stag = L.zones.stag ? 1 - rectSoft(u, v, L.zones.stag, 0.004, 0.004) : 1;
  return broad * stag;
}

// 前景鹿（stag / doe / fawn）硬性净空：粒子、林间远灯、光晕一律不落入
function deerKeepOut(L, u, v, pad = 0) {
  const z = L.zones;
  let k = z.stag ? rectSoft(u, v, z.stag, pad, pad) : 0;
  for (const key of ['doe', 'fawn']) {
    if (z[key]) k = Math.max(k, rectSoft(u, v, z[key], pad, pad));
  }
  return k;
}

// 装饰细节（星星、雪晶、波光、高光）的“安静权重”：标题区≈0.05、中央树湾≈0.5、倒计时≈0.45
export function layoutQuietWeight(L, u, v) {
  const m = regionMasks(L, u, v);
  return clamp(1 - 0.92 * m.title - 0.5 * m.bay - 0.55 * m.countdown, 0.05, 1);
}

// 星星单独再对标题/树湾/倒计时减光
function starFalloff(u, v, L) {
  const z = L.zones;
  const title = rectSoft(u, v, z.title, 0.06, 0.05);
  const bayCx = (z.bay.x0 + z.bay.x1) * 0.5;
  const bay = bell2(u - bayCx, (z.bay.x1 - z.bay.x0) * 0.34) * smoothstep(0.1, 0.2, v) * (1 - smoothstep(0.55, 0.72, v));
  const count = rectSoft(u, v, z.countdown, 0.04, 0.025);
  return clamp(1 - 0.92 * title - 0.55 * bay - 0.55 * count, 0.03, 1);
}
function centerPocket(u, v) {
  return 1 - 0.34 * bell2(u - 0.54, 0.14);
}

// ─────────────────────────────────────────────────────────────
// 2 · 夜空底色 + 精炼银河（低分辨率 ImageData，平滑放大）
// ─────────────────────────────────────────────────────────────
function buildSkyField(doc, fw, fh, L, seed) {
  const c = allocCanvas(doc, fw, fh);
  const g = c.getContext('2d');
  const img = g.createImageData(fw, fh);
  const data = img.data;
  const { fbm } = makeNoise(seed ^ 0x3c6ef372);
  const { horizon, gal } = L;

  for (let j = 0; j < fh; j++) {
    const v = (j + 0.5) / fh;
    const row = j * fw * 4;
    for (let i = 0; i < fw; i++) {
      const u = (i + 0.5) / fw;
      const idx = row + i * 4;

      // 墨夜蓝 → 靛紫 → 地平线青蓝
      let r, gr, bl;
      if (v < 0.30) {
        const t = smoothstep(0, 0.30, v);
        r = lerp(6, 9, t); gr = lerp(9, 17, t); bl = lerp(26, 46, t);
      } else if (v < 0.50) {
        const t = smoothstep(0.30, 0.50, v);
        r = lerp(9, 15, t); gr = lerp(17, 36, t); bl = lerp(46, 76, t);
      } else {
        const t = smoothstep(0.50, horizon + 0.03, v);
        r = lerp(15, 28, t); gr = lerp(36, 64, t); bl = lerp(76, 90, t);
      }
      const topDark = 1 - 0.2 * smoothstep(0.22, 0.0, v);
      r *= topDark; gr *= topDark; bl *= topDark;

      // 大尺度气辉：左上一点紫、右上一点蓝、右中青绿
      const violet = bell2(u - 0.13, 0.30) * bell2(v - 0.13, 0.20);
      r += violet * 14; gr += violet * 7; bl += violet * 25;
      const blue = bell2(u - 0.86, 0.24) * bell2(v - 0.12, 0.20);
      r += blue * 3; gr += blue * 7; bl += blue * 19;
      const teal = bell2(u - 0.68, 0.32) * bell2(v - 0.47, 0.13);
      r += teal * 2; gr += teal * 15; bl += teal * 17;
      const horizonHaze = bell2(v - (horizon - 0.022), 0.048) * (0.42 + 0.58 * bell2(u - 0.72, 0.36));
      r += horizonHaze * 10; gr += horizonHaze * 25; bl += horizonHaze * 28;

      // 银河：更细、更克制的冷蓝/淡紫/零星象牙色尘埃带
      const yc = L.galaxyY(u);
      const spread = gal.width * (0.82 + 0.3 * Math.sin(u * 4.9 + 1.0));
      const warp = fbm(u * 2.7 + 1.9, v * 3.9 + 0.7, 3) - 0.5;
      const tt = (v - yc) / spread + warp * 0.56;
      const envX = 0.2 + 0.95 * bell2(u - 0.15, 0.24) + 0.58 * bell2(u - 0.72, 0.24);
      const bayK = 1 - 0.5 * bell2(u - 0.54, 0.11) * bell2(v - 0.29, 0.16);
      const lowK = 1 - smoothstep(horizon - 0.13, horizon - 0.015, v);
      const env = Math.exp(-tt * tt * 1.15) * envX * bayK * lowK;
      if (env > 0.014) {
        const flow = fbm(u * 3.1 + tt * 1.5 + 3.7, v * 4.4 - tt * 1.1, 3) - 0.5;
        const gas = fbm(u * 8.3 + 2.8 * flow + tt * 2.3, v * 6.0 + 2.4 * flow + tt * 1.5, 4);
        const fine = fbm(u * 27.0 + tt * 5.0, v * 46.0 - tt * 2.0, 2);
        const laneT = tt + 0.24 * Math.sin(u * 8.3 + 0.9) + 0.42 * (fbm(u * 4.1 + 5.0, v * 4.8 + 2.0, 3) - 0.5);
        const lane = Math.exp(-(laneT * laneT) / 0.07) * (0.3 + 0.7 * fbm(u * 15.0, v * 21.0, 2));
        const dustAtten = 1 - 0.8 * lane;
        const core = Math.exp(-tt * tt * 3.0);
        const warm = smoothstep(0.36, 0.76, fbm(u * 2.3 + 8.0, v * 3.0 + 1.2, 2)) * (0.42 + 0.58 * core);
        const glow = env * (0.13 + 0.85 * gas * gas + 0.3 * fine * gas) * dustAtten;
        const halo = env * 0.2 * dustAtten;
        const kk = clamp(core * 0.85 + warm * 0.25, 0, 1);
        let cr = lerp(38, 106, kk);
        let cg = lerp(80, 95, kk);
        let cb = lerp(142, 196, kk);
        const roseMix = clamp(core * warm * 0.85, 0, 1);
        cr = lerp(cr, 190, roseMix); cg = lerp(cg, 112, roseMix); cb = lerp(cb, 164, roseMix);
        const ivory = clamp((gas - 0.57) * 2.2, 0, 1) * core * 0.38;
        cr += ivory * 46; cg += ivory * 42; cb += ivory * 32;
        const amt = halo * 0.36 + glow * 0.58;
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
// 3 · 静态极光薄绸（透明底 + 加法颜色；只集中在几条绸带上）
// ─────────────────────────────────────────────────────────────
function buildAuroraField(doc, aw, ah, L, seed, curtains) {
  const c = allocCanvas(doc, aw, ah);
  const g = c.getContext('2d');
  const img = g.createImageData(aw, ah);
  const data = img.data;
  const { fbm } = makeNoise(seed ^ 0x1f83d9ab);
  const cols = aw;
  const hems = curtains.map((cur) => {
    const a = new Float32Array(cols), e = new Float32Array(cols);
    for (let i = 0; i < cols; i++) {
      const u = (i + 0.5) / cols;
      a[i] = cur.hem(u);
      e[i] = clamp(cur.env(u), 0, 1);
    }
    return { hem: a, env: e };
  });
  const pockets = new Float32Array(cols);
  for (let i = 0; i < cols; i++) pockets[i] = centerPocket((i + 0.5) / cols);
  const fade = L.auroraFade;
  const bounceY = L.horizon - 0.058;
  const bounceCx = L.tall ? 0.86 : 0.82;

  for (let j = 0; j < ah; j++) {
    const v = (j + 0.5) / ah;
    const topK = smoothstep(fade[0], fade[1], v);
    const bounce = v > L.horizon - 0.15 && v < L.horizon + 0.01
      ? bell2(v - bounceY, 0.042) * (0.28 + 0.72 * bell2(v * 0 + 0.5, 1)) : 0;
    if (topK <= 0.002 && bounce <= 0) continue;
    for (let i = 0; i < cols; i++) {
      const u = (i + 0.5) / cols;
      let ar = 0, ag = 0, ab = 0;
      if (topK > 0.002) {
        // 竖向光纤维（x 快变、y 慢变）
        const w1 = fbm(u * 2.9 + 2.1, v * 2.2 + 0.6, 2) - 0.5;
        const bend = 0.02 * Math.sin(v * 8.0 + u * 5.0 + 0.7);
        const sx = (u + bend + w1 * 0.085 + 1) * 17.0;
        const sy = v * 1.15 + 3.3;
        const s1 = fbm(sx, sy, 4);
        const s2 = fbm(sx * 2.35 + 11.4, sy * 1.5 + 1.9, 2);
        const fibre = clamp(smoothstep(0.36, 0.7, s1) * (0.5 + 0.72 * s2), 0, 1);
        const fibreCore = fibre * fibre;
        const pocket = pockets[i];
        for (let k = 0; k < curtains.length; k++) {
          const cur = curtains[k];
          const env = hems[k].env[i];
          if (env < 0.012) continue;
          const d = hems[k].hem[i] - v;
          if (d < -0.04 || d > 0.34) continue;
          const lower = smoothstep(-0.002, 0.005, d);
          const dd = d > 0 ? d : 0;
          const fadeUp = Math.exp(-dd / cur.decay);
          const body = lower * fadeUp * (0.1 + 1.02 * fibre + 0.44 * fibreCore);
          const hemLine = Math.exp(-Math.abs(d) / 0.0086) * (0.22 + 0.5 * smoothstep(0.3, 0.76, s1));
          const below = d < 0 ? Math.exp(d / 0.024) * 0.34 * (0.5 + 0.5 * fibre) : 0;
          const haze = Math.exp(-dd * 2.0) * 0.12;
          const strength = cur.strength * env * pocket * 0.9;
          const topMix = clamp(smoothstep(0.0, 0.26, d) * 0.82 + fibre * 0.18, 0, 1);
          const ch = cur.colHem, ct = cur.colTop;
          const cr = lerp(ch[0], ct[0], topMix), cg = lerp(ch[1], ct[1], topMix), cb = lerp(ch[2], ct[2], topMix);
          const amt = strength * (body * 0.94 + hemLine * 0.62 + below * 0.4 + haze) * topK;
          ar += cr * amt; ag += cg * amt; ab += cb * amt;
        }
      }
      if (bounce > 0) {
        const bb = bounce * (0.2 + 0.8 * bell2(u - bounceCx, 0.26));
        ar += bb * 4; ag += bb * 18; ab += bb * 16;
      }
      const idx = (j * cols + i) * 4;
      data[idx] = ar > 255 ? 255 : ar;
      data[idx + 1] = ag > 255 ? 255 : ag;
      data[idx + 2] = ab > 255 ? 255 : ab;
      data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

function pickAuroraU(rng, env) {
  for (let t = 0; t < 16; t++) {
    const u = rng();
    if (rng() * 0.96 <= env(u)) return u;
  }
  return 0.6;
}

// 全分辨率极光细节：丝缕竖纹 / 断续的亮下缘 / 少量光尘
function drawAuroraDetails(ctx, W, H, L, q, seed, curtains, px) {
  const rng = mulberry32(seed ^ 0x77aa55ee);
  const minY = (L.auroraFade[0] + 0.014) * H;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  for (let k = 0; k < q.rays; k++) {
    const cur = curtains[Math.floor(rng() * curtains.length)];
    const u = pickAuroraU(rng, cur.env);
    const env = cur.env(u);
    if (env < 0.07) continue;
    const hy = cur.hem(u) * H;
    let len = (0.04 + 0.13 * Math.pow(rng(), 1.4)) * H * (L.tall ? 0.74 : 1);
    len = Math.min(len, hy - minY);
    if (len < 0.02 * H) continue;
    const x = u * W + (rng() - 0.5) * 1.4 * px;
    const sway = (rng() - 0.5) * 0.012 * W;
    const a = (0.035 + 0.1 * rng()) * env * cur.strength;
    const g = ctx.createLinearGradient(0, hy + 1.5 * px, 0, hy - len);
    const ch = cur.colHem, ct = cur.colTop;
    g.addColorStop(0, css(ch, a * 1.25));
    g.addColorStop(0.3, css([lerp(ch[0], ct[0], 0.45), lerp(ch[1], ct[1], 0.45), lerp(ch[2], ct[2], 0.45)], a));
    g.addColorStop(1, css(ct, 0));
    ctx.strokeStyle = g;
    ctx.lineWidth = (0.42 + rng() * 0.88) * px + 0.2;
    ctx.beginPath();
    ctx.moveTo(x, hy + 1.2 * px);
    ctx.quadraticCurveTo(x + sway * 0.35, hy - len * 0.5, x + sway, hy - len);
    ctx.stroke();
  }

  for (let k = 0; k < q.hems; k++) {
    const cur = curtains[Math.floor(rng() * curtains.length)];
    const u0 = pickAuroraU(rng, cur.env);
    const env0 = cur.env(u0);
    const du = (0.012 + 0.05 * rng()) * (L.tall ? 0.72 : 1);
    const u1 = Math.min(1.02, u0 + du);
    const env1 = cur.env(u1);
    const strength = Math.min(env0, env1) * cur.strength * (0.6 + 0.4 * rng());
    if (strength < 0.06) continue;
    const x0 = u0 * W, x1 = u1 * W;
    const ym = cur.hem((u0 + u1) * 0.5) * H;
    if (ym < L.auroraFade[1] * H) continue;
    const ch = cur.colHem;
    const lift = 0.34;
    const lr = [ch[0] + (255 - ch[0]) * lift, ch[1] + (255 - ch[1]) * lift, ch[2] + (255 - ch[2]) * lift];
    for (let pass = 0; pass < 2; pass++) {
      const wide = pass === 0;
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      const aa = wide ? 0.04 * strength : 0.115 * strength;
      const col = wide ? ch : lr;
      g.addColorStop(0, css(col, 0));
      g.addColorStop(0.45, css(col, aa));
      g.addColorStop(1, css(col, 0));
      ctx.strokeStyle = g;
      ctx.lineWidth = (wide ? 3.0 + rng() * 3.2 : 0.55 + rng() * 0.72) * px;
      ctx.beginPath();
      ctx.moveTo(x0, cur.hem(u0) * H);
      ctx.quadraticCurveTo(cur.hem((u0 + u1) * 0.5) * H, ym - (wide ? 1.2 : 0.35) * px, x1, cur.hem(u1) * H);
      ctx.stroke();
    }
  }

  for (let k = 0; k < q.motes; k++) {
    const cur = curtains[Math.floor(rng() * curtains.length)];
    const u = pickAuroraU(rng, cur.env);
    const env = cur.env(u);
    if (env < 0.12) continue;
    const above = Math.pow(rng(), 2.0) * 0.1;
    const v = cur.hem(u) - above - 0.004;
    if (v < L.auroraFade[1] + 0.005) continue;
    const ch = cur.colHem;
    const a = (0.1 + 0.26 * rng()) * env * cur.strength;
    const s = (0.55 + rng() * 1.1) * px + 0.25;
    ctx.fillStyle = css([Math.min(255, ch[0] + 22), Math.min(255, ch[1] + 22), Math.min(255, ch[2] + 22)], a);
    ctx.fillRect(u * W, v * H, s, s);
  }
  ctx.restore();
}

// 少量星云光斑（紫 / 蓝 / 玫），只作银河的轻补色，不铺满天空
function drawNebulaKnots(ctx, W, H, L, q, seed) {
  const rng = mulberry32(seed ^ 0x6a09e667);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const anchors = L.tall
    ? [
        [0.10, 0.070, 0.12, 0.034, 128, 88, 194, 0.11],
        [0.26, 0.118, 0.10, 0.030, 82, 102, 186, 0.075],
        [0.74, 0.085, 0.11, 0.030, 126, 86, 184, 0.075],
        [0.93, 0.155, 0.09, 0.028, 74, 132, 166, 0.065],
      ]
    : [
        [0.10, 0.086, 0.12, 0.062, 128, 88, 194, 0.11],
        [0.25, 0.145, 0.10, 0.048, 82, 102, 186, 0.075],
        [0.41, 0.188, 0.08, 0.040, 70, 108, 168, 0.05],
        [0.72, 0.255, 0.10, 0.042, 82, 134, 178, 0.055],
        [0.93, 0.095, 0.09, 0.05, 126, 86, 180, 0.06],
      ];
  const base = L.tall ? 4 : 5;
  const count = Math.max(2, Math.round(base * (q.grain > 0.6 ? 1 : 0.7)));
  for (let k = 0; k < count; k++) {
    const a = anchors[k % anchors.length];
    const jx = (rng() - 0.5) * 0.018;
    const jy = (rng() - 0.5) * 0.012;
    softGlow(ctx, (a[0] + jx) * W, (a[1] + jy) * H, a[2] * W * (0.85 + rng() * 0.3), a[3] * H * (0.85 + rng() * 0.3), [a[4], a[5], a[6]], a[7] * (0.74 + rng() * 0.26));
  }
  ctx.restore();
}

function drawSparkle(ctx, x, y, r, rgb, alpha, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 1;
  const hg = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
  hg.addColorStop(0, `rgba(255,255,255,${_a4(Math.min(1, alpha * 1.3))})`);
  hg.addColorStop(0.22, css(rgb, alpha * 0.82));
  hg.addColorStop(0.6, css(rgb, alpha * 0.2));
  hg.addColorStop(1, css(rgb, 0));
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.5, 0, TAU);
  ctx.fill();
  const armW = Math.max(0.5, r * 0.07);
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.rotate(k * (Math.PI / 2));
    const len = k % 2 === 0 ? r : r * 0.52;
    const ag = ctx.createLinearGradient(0, 0, 0, -len);
    ag.addColorStop(0, `rgba(255,255,255,${_a4(Math.min(1, alpha * 1.25))})`);
    ag.addColorStop(0.34, css(rgb, alpha * 0.6));
    ag.addColorStop(1, css(rgb, 0));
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

// 精炼星空：小粒尘埃多、大星芒少；标题/树湾/倒计时自动减光
function drawStars(ctx, W, H, L, q, seed, px) {
  const rng = mulberry32(seed ^ 0x1a2b3c4d);
  const areaK = Math.pow(clamp((W * H) / (1440 * 900), 0.16, 4.2), 0.68);
  const nField = Math.round(q.fieldStars * areaK);
  const nBand = Math.round(q.bandStars * areaK);
  const skyMax = L.horizon - 0.004;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (let i = 0; i < nField; i++) {
    const x = rng();
    const y = Math.pow(rng(), 0.92) * skyMax;
    const fall = starFalloff(x, y, L);
    if (fall < 0.04) continue;
    const lum = (0.035 + 0.5 * Math.pow(rng(), 3.8)) * fall;
    if (lum < 0.02) continue;
    const size = (0.32 + Math.pow(rng(), 5.5) * 0.88) * px + 0.18;
    const kind = rng();
    const rr = kind > 0.93 ? 255 : kind > 0.85 ? 200 : kind > 0.42 ? 190 : 232;
    const gg = kind > 0.93 ? 222 : kind > 0.85 ? 186 : kind > 0.42 ? 220 : 240;
    const bb = kind > 0.93 ? 174 : kind > 0.85 ? 255 : kind > 0.42 ? 250 : 250;
    ctx.globalAlpha = clamp(lum, 0, 1);
    ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
    const xw = x * W, yw = y * H;
    if (size < 1.0 * px + 0.2) ctx.fillRect(xw, yw, size, size);
    else { ctx.beginPath(); ctx.arc(xw, yw, size * 0.56, 0, TAU); ctx.fill(); }
    if (lum > 0.3 && rng() < 0.14) {
      const sr = (2.0 + 3.2 * Math.pow(rng(), 2.2)) * px;
      softGlow(ctx, xw, yw, sr, sr, [rr, gg, bb], lum * 0.55);
    }
  }

  for (let i = 0; i < nBand; i++) {
    const x = rng();
    const bw = (L.gal ? L.gal.width : 0.065) * (0.62 + 0.5 * rng());
    const y = L.galaxyY(x) + (rng() + rng() + rng() - 1.5) * bw * 1.15;
    if (y < 0.006 || y > skyMax) continue;
    const fall = starFalloff(x, y, L);
    if (fall < 0.04) continue;
    const lum = (0.04 + 0.46 * Math.pow(rng(), 3.2)) * fall;
    const size = (0.3 + Math.pow(rng(), 5.5) * 0.78) * px + 0.16;
    const k = rng();
    ctx.fillStyle = k > 0.9 ? 'rgb(255,226,196)' : k > 0.78 ? 'rgb(208,188,255)' : k > 0.36 ? 'rgb(186,216,250)' : 'rgb(236,242,250)';
    ctx.globalAlpha = clamp(lum, 0, 1);
    ctx.fillRect(x * W, y * H, size, size);
    if (rng() < 0.016) {
      const sr = (2.0 + 3.2 * rng()) * px;
      softGlow(ctx, x * W, y * H, sr, sr, k > 0.86 ? [204, 182, 255] : k > 0.7 ? [255, 224, 186] : [166, 214, 250], clamp(lum * 1.25 + 0.04, 0, 1) * 0.7);
    }
  }

  const glintTarget = Math.max(1, Math.round(q.glints * Math.pow(areaK, 0.5)));
  let placed = 0, guard = 0;
  while (placed < glintTarget && guard++ < glintTarget * 40) {
    const onBand = rng() < 0.6;
    const x = rng();
    const y = onBand
      ? L.galaxyY(x) + (rng() + rng() - 1) * (L.gal ? L.gal.width : 0.065) * 1.1
      : (0.06 + 0.44 * rng()) * (L.horizon - 0.06);
    if (y < 0.035 || y > skyMax - 0.04) continue;
    const fall = starFalloff(x, y, L);
    if (fall < 0.34) continue;
    const r = (4.4 + 6.2 * Math.pow(rng(), 1.8)) * px;
    const alpha = (0.2 + 0.24 * rng()) * fall;
    const warm = rng() < 0.24;
    const rgb = warm ? [255, 222, 178] : rng() < 0.22 ? [208, 188, 255] : [184, 226, 252];
    drawSparkle(ctx, x * W, y * H, r, rgb, alpha, (rng() - 0.5) * 0.5);
    placed++;
  }
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// 4 · 纸雕式雪丘、远山与林线
// ─────────────────────────────────────────────────────────────
function drawFarRidge(ctx, W, H, L, seed, px) {
  const fn = L.farRidge;
  const tall = L.tall;
  const yTop = (tall ? 0.455 : 0.445) * H;
  const yBot = (L.horizon + 0.05) * H;
  const g = ctx.createLinearGradient(0, yTop, 0, yBot);
  g.addColorStop(0, css([88, 116, 154]));
  g.addColorStop(0.42, css([48, 77, 118]));
  g.addColorStop(1, css([27, 52, 88]));
  fillBelow(ctx, W, H, fn, yBot, g);

  // 月光下圆润的雪坡受光 / 背光（无棱角冰峰）
  ctx.save();
  const glows = tall ? [
    [0.17, 0.526, 0.10, 0.014, [128, 158, 196], 0.15],
    [0.84, 0.518, 0.105, 0.015, [140, 170, 206], 0.16],
    [0.55, 0.54, 0.10, 0.011, [104, 140, 178], 0.08],
    [0.09, 0.54, 0.065, 0.009, [16, 36, 68], 0.2],
    [0.70, 0.545, 0.06, 0.009, [16, 36, 68], 0.18],
  ] : [
    [0.885, 0.521, 0.09, 0.02, [148, 178, 214], 0.18],
    [0.77, 0.543, 0.072, 0.015, [122, 156, 194], 0.11],
    [0.17, 0.546, 0.088, 0.015, [122, 152, 192], 0.11],
    [0.33, 0.553, 0.062, 0.011, [112, 146, 184], 0.075],
    [0.82, 0.552, 0.062, 0.015, [18, 38, 72], 0.2],
    [0.11, 0.566, 0.082, 0.012, [18, 40, 72], 0.16],
  ];
  for (const gl of glows) softGlow(ctx, gl[0] * W, gl[1] * H, gl[2] * W, gl[3] * H, gl[4], gl[5]);
  ctx.restore();

  // 雪丘褶皱：几道顺着坡势的柔和受光 / 背光
  ctx.save();
  ctx.lineCap = 'round';
  const folds = tall ? [
    [0.83, 0.522, 0.06, 0.012, 1.4, [198, 222, 244], 0.16],
    [0.875, 0.524, 0.07, 0.013, 1.6, [18, 38, 72], 0.22],
    [0.13, 0.536, 0.07, 0.011, 1.5, [192, 216, 240], 0.12],
  ] : [
    [0.86, 0.505, 0.075, 0.018, 2.6, [206, 228, 248], 0.2],
    [0.875, 0.524, 0.09, 0.02, 2.2, [18, 38, 72], 0.24],
    [0.78, 0.548, 0.10, 0.02, 2.0, [180, 208, 234], 0.11],
    [0.165, 0.549, 0.09, 0.014, 2.0, [186, 212, 236], 0.1],
    [0.36, 0.562, 0.08, 0.014, 1.8, [20, 42, 78], 0.18],
  ];
  for (const f of folds) {
    const x0 = f[0] * W, y0 = f[1] * H;
    const x1 = (f[0] - f[2] * 0.55) * W, y1 = (f[1] + f[3]) * H;
    const x2 = (f[0] - f[2]) * W, y2 = (f[1] + f[3] * 2.8) * H;
    const lg = ctx.createLinearGradient(x0, y0, x2, y2);
    lg.addColorStop(0, css(f[5], f[6]));
    lg.addColorStop(1, css(f[5], 0));
    ctx.strokeStyle = lg;
    ctx.lineWidth = f[4] * px;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x1, y1, x2, y2);
    ctx.stroke();
  }
  ctx.restore();

  // 山脊冷光勾边（远山要淡、要软，不做刀削高光）
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hGrad(ctx, W, tall
    ? [[0, [150, 184, 218], 0.1], [0.35, [160, 190, 222], 0.22], [0.72, [186, 212, 236], 0.4], [0.86, [194, 220, 242], 0.52], [1, [158, 190, 222], 0.3]]
    : [[0, [150, 182, 216], 0.1], [0.28, [160, 190, 222], 0.24], [0.66, [168, 198, 228], 0.34], [0.82, [194, 220, 242], 0.56], [0.93, [186, 212, 236], 0.42], [1, [148, 180, 214], 0.2]]);
  ctx.lineWidth = 1.35 * px;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  traceCurve(ctx, W, H, fn, -0.03, 1.03, 3, -0.5 * px);
  ctx.stroke();
  ctx.globalAlpha = 0.3;
  ctx.lineWidth = 5 * px;
  ctx.stroke();
  ctx.restore();
}

// 冷杉远树剪影（一个路径批量填充，省性能）
function appendFarFir(ctx, x, y, h, wr) {
  const w = h * wr;
  ctx.moveTo(x - w, y);
  ctx.lineTo(x - w * 0.36, y - h * 0.30);
  ctx.lineTo(x - w * 0.76, y - h * 0.24);
  ctx.lineTo(x - w * 0.30, y - h * 0.56);
  ctx.lineTo(x - w * 0.52, y - h * 0.50);
  ctx.lineTo(x - w * 0.08, y - h * 0.80);
  ctx.lineTo(x - w * 0.16, y - h * 0.76);
  ctx.lineTo(x, y - h);
  ctx.lineTo(x + w * 0.16, y - h * 0.76);
  ctx.lineTo(x + w * 0.08, y - h * 0.80);
  ctx.lineTo(x + w * 0.52, y - h * 0.50);
  ctx.lineTo(x + w * 0.30, y - h * 0.56);
  ctx.lineTo(x + w * 0.76, y - h * 0.24);
  ctx.lineTo(x + w * 0.36, y - h * 0.30);
  ctx.lineTo(x + w, y);
  ctx.closePath();
}

function drawFarFirBatch(ctx, trees, W, H, fill) {
  if (!trees || !trees.length) return;
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (const t of trees) appendFarFir(ctx, t.x * W, t.y * H, t.h * H, t.wr);
  ctx.fill();
  ctx.restore();
}

// 细节冷杉：多层下垂枝盘、微不对称、受光侧有雪檐
function drawSpruce(ctx, x, baseY, h, o) {
  const rng = o.rng || mulberry32(7);
  const halfW = o.halfW || h * (o.wr || 0.2);
  const tiers = Math.max(3, Math.round(o.tiers || 6));
  const lean = o.lean || 0;
  const topY = baseY - h;
  const topX = x + lean;
  // 树干
  ctx.fillStyle = css(o.trunk || [8, 21, 32], 0.95);
  ctx.beginPath();
  ctx.moveTo(x - halfW * 0.085, baseY + 1.5);
  ctx.lineTo(x + halfW * 0.085, baseY + 1.5);
  ctx.lineTo(topX + halfW * 0.035, baseY - h * 0.3);
  ctx.lineTo(topX - halfW * 0.035, baseY - h * 0.3);
  ctx.closePath();
  ctx.fill();
  const mid = o.mid || [
    Math.round((o.top[0] + o.bottom[0]) * 0.5),
    Math.round((o.top[1] + o.bottom[1]) * 0.5),
    Math.round((o.top[2] + o.bottom[2]) * 0.5),
  ];
  const grad = ctx.createLinearGradient(0, topY, 0, baseY);
  grad.addColorStop(0, css(o.top));
  grad.addColorStop(0.55, css(mid));
  grad.addColorStop(1, css(o.bottom));
  ctx.fillStyle = grad;
  const snow = o.snow || 0;
  const snowRgb = o.snowRgb || [140, 178, 205];
  const side = o.snowSide || 1;
  for (let k = tiers - 1; k >= 0; k--) {
    const f = (k + 0.55) / tiers;
    const tipY = topY + h * 0.8 * (k / tiers) - (k === 0 ? h * 0.012 : 0);
    const botY = topY + h * 0.8 * ((k + 1) / tiers) + h * (0.128 + 0.062 * ((k + 1) / tiers));
    const cx = lerp(topX, x, f);
    const w = halfW * Math.pow((k + 1.0) / (tiers + 0.05), 0.94) * (0.9 + 0.2 * rng());
    const shift = (rng() - 0.5) * w * 0.14;
    const droop = h * (0.012 + 0.012 * rng());
    const tipX = cx + shift * 0.3;
    const cR = [tipX + w * 0.36, tipY + (botY - tipY) * 0.56];
    const eR = [tipX + w + shift, botY - droop];
    const cL = [tipX - w * 0.36, tipY + (botY - tipY) * 0.56];
    const eL = [tipX - w + shift, botY - droop];
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo(cR[0], cR[1], eR[0], eR[1]);
    ctx.quadraticCurveTo(tipX + w * 0.56 + shift, botY - droop * 0.1, tipX + shift * 0.5, botY - h * 0.012);
    ctx.quadraticCurveTo(tipX - w * 0.56 + shift, botY - droop * 0.1, eL[0], eL[1]);
    ctx.quadraticCurveTo(cL[0], cL[1], tipX, tipY);
    ctx.closePath();
    ctx.fill();
    if (snow > 0 && k >= 1) {
      const tt0 = 0.4 + 0.08 * rng(), tt1 = 0.92;
      const cA = side > 0 ? cR : cL, eA = side > 0 ? eR : eL;
      const qx = (t) => (1 - t) * (1 - t) * tipX + 2 * (1 - t) * t * cA[0] + t * t * eA[0];
      const qy = (t) => (1 - t) * (1 - t) * tipY + 2 * (1 - t) * t * cA[1] + t * t * eA[1];
      const a = [qx(tt0), qy(tt0)], b = [qx(tt1), qy(tt1)];
      const sg = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
      const sa = snow * (0.44 + 0.2 * (k / tiers));
      sg.addColorStop(0, css(snowRgb, 0));
      sg.addColorStop(0.35, css(snowRgb, sa));
      sg.addColorStop(1, css(snowRgb, sa * 0.78));
      ctx.strokeStyle = sg;
      ctx.lineWidth = Math.max(0.55, h * (0.011 + 0.003 * rng()));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
      if (rng() < 0.5) {
        const tx = qx(0.95), ty = qy(0.95);
        ctx.fillStyle = css(snowRgb, snow * 0.6);
        ctx.beginPath();
        ctx.ellipse(tx + side * w * 0.025, ty - h * 0.004, Math.max(0.5, w * 0.07), Math.max(0.45, h * 0.009), 0.2 * side, 0, TAU);
        ctx.fill();
      }
      if (k < tiers - 2 && rng() < 0.45) {
        const cB = -side > 0 ? cR : cL, eB = -side > 0 ? eR : eL;
        const t0 = 0.55 + 0.1 * rng();
        const qx2 = (t) => (1 - t) * (1 - t) * tipX + 2 * (1 - t) * t * cB[0] + t * t * eB[0];
        const qy2 = (t) => (1 - t) * (1 - t) * tipY + 2 * (1 - t) * t * cB[1] + t * t * eB[1];
        ctx.strokeStyle = css(snowRgb, snow * 0.2);
        ctx.lineWidth = Math.max(0.5, h * 0.007);
        ctx.beginPath();
        ctx.moveTo(qx2(t0), qy2(t0));
        ctx.lineTo(qx2(0.84), qy2(0.84));
        ctx.stroke();
      }
    }
  }
}

function drawFarHill(ctx, W, H, L, q, seed, px) {
  const fn = L.farHill;
  const tall = L.tall, aspect = L.aspect;
  const yBot = (L.horizon + 0.03) * H;
  const g = ctx.createLinearGradient(0, (tall ? 0.548 : 0.56) * H, 0, yBot);
  g.addColorStop(0, css([30, 68, 92]));
  g.addColorStop(0.45, css([20, 50, 76]));
  g.addColorStop(1, css([13, 34, 58]));
  fillBelow(ctx, W, H, fn, yBot, g);

  ctx.save();
  const glows = tall ? [
    [0.84, 0.562, 0.10, 0.01, [76, 116, 146], 0.13],
    [0.16, 0.554, 0.10, 0.009, [66, 106, 136], 0.11],
    [0.49, 0.588, 0.12, 0.01, [40, 78, 108], 0.1],
  ] : [
    [0.83, 0.578, 0.11, 0.014, [76, 118, 146], 0.14],
    [0.18, 0.582, 0.11, 0.014, [66, 106, 136], 0.11],
    [0.49, 0.612, 0.12, 0.012, [40, 80, 110], 0.1],
    [0.94, 0.588, 0.07, 0.012, [26, 60, 90], 0.14],
  ];
  for (const gl of glows) softGlow(ctx, gl[0] * W, gl[1] * H, gl[2] * W, gl[3] * H, gl[4], gl[5]);
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hGrad(ctx, W, [[0, [136, 172, 198], 0.06], [0.25, [132, 170, 196], 0.16], [0.55, [138, 176, 202], 0.14], [0.8, [152, 188, 212], 0.22], [1, [132, 170, 196], 0.12]]);
  ctx.lineWidth = 1.05 * px;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  traceCurve(ctx, W, H, fn, -0.03, 1.03, 3, -0.4 * px);
  ctx.stroke();
  ctx.restore();

  const rng = mulberry32(seed ^ 0x0f1e2d3c);
  const count = Math.round((tall ? 170 : 250) * q.forestFar * (0.8 + 0.2 * Math.min(1.8, aspect)));
  const back = [], front = [];
  for (let i = 0; i < count; i++) {
    const u = -0.02 + rng() * 1.03;
    const clump = clamp(0.42 + 0.58 * (0.5 + 0.5 * Math.sin(u * (tall ? 16 : 19) + 0.8)) * (0.65 + 0.35 * Math.sin(u * 43 + 1.7)), 0, 1);
    const base = fn(u) + 0.003 + rng() * 0.010;
    const h = (tall ? 0.02 : 0.014) + Math.pow(rng(), 1.7) * (tall ? 0.032 : 0.034);
    const wr = 0.19 + rng() * 0.08;
    const pick = rng();
    if (pick > clump) continue;
    (pick < clump * 0.42 ? back : front).push({ x: u, y: base, h, wr });
  }
  drawFarFirBatch(ctx, back, W, H, css([30, 68, 90], 0.86));
  drawFarFirBatch(ctx, front, W, H, css([14, 42, 62], 0.94));

  // 较近的一排（稍高，压出第二层林线）
  const front2 = [];
  const count2 = Math.round((tall ? 64 : 96) * q.forestFar);
  for (let i = 0; i < count2; i++) {
    const u = -0.02 + rng() * 1.04;
    const clump = clamp(0.34 + 0.66 * (0.5 + 0.5 * Math.sin(u * (tall ? 12 : 15) + 2.1)) * (0.6 + 0.4 * Math.sin(u * 37 + 0.4)), 0, 1);
    const base = fn(u) + 0.008 + rng() * 0.012;
    const h = (tall ? 0.024 : 0.02) + Math.pow(rng(), 1.6) * (tall ? 0.034 : 0.036);
    const wr = 0.18 + rng() * 0.08;
    const pick = rng();
    if (pick > clump) continue;
    front2.push({ x: u, y: base, h, wr });
  }
  drawFarFirBatch(ctx, front2, W, H, css([10, 34, 54], 0.95));
}

function drawLeftHill(ctx, W, H, L, q, seed, px) {
  const fn = L.leftHill;
  const tall = L.tall, aspect = L.aspect;
  const yBot = (L.horizon + 0.035) * H;
  const g = ctx.createLinearGradient(0, (tall ? 0.572 : 0.612) * H, 0, yBot);
  g.addColorStop(0, css([29, 64, 88]));
  g.addColorStop(0.42, css([17, 46, 70]));
  g.addColorStop(1, css([9, 28, 50]));
  fillBelow(ctx, W, H, fn, yBot, g);

  ctx.save();
  const glows = tall ? [
    [0.13, 0.598, 0.08, 0.01, [90, 124, 152], 0.14],
    [0.025, 0.60, 0.05, 0.011, [6, 20, 38], 0.22],
    [0.34, 0.602, 0.07, 0.008, [70, 106, 134], 0.1],
  ] : [
    [0.16, 0.637, 0.085, 0.013, [88, 122, 150], 0.14],
    [0.26, 0.654, 0.08, 0.012, [6, 20, 38], 0.22],
    [0.46, 0.67, 0.10, 0.01, [52, 92, 120], 0.1],
    [0.055, 0.64, 0.04, 0.015, [6, 20, 38], 0.18],
  ];
  for (const gl of glows) softGlow(ctx, gl[0] * W, gl[1] * H, gl[2] * W, gl[3] * H, gl[4], gl[5]);
  ctx.restore();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hGrad(ctx, W, [[0, [132, 170, 198], 0.1], [0.22, [142, 178, 204], 0.2], [0.5, [128, 164, 192], 0.12], [0.72, [92, 136, 164], 0.05], [1, [80, 120, 150], 0]]);
  ctx.lineWidth = 1.15 * px;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  traceCurve(ctx, W, H, fn, -0.03, tall ? 0.62 : 0.72, 3, -0.4 * px);
  ctx.stroke();
  ctx.restore();

  const rng = mulberry32(seed ^ 0x2a9f13c7);
  const df = (u) => 0.3 + 0.7 * clamp(bell2(u - 0.055, 0.075) + 0.75 * bell2(u - 0.17, 0.085) + 0.6 * bell2(u - 0.30, 0.055) + 0.4 * bell2(u - 0.40, 0.05) + 0.34 * bell2(u - 0.57, 0.055), 0, 1);
  const maxU = tall ? 0.56 : 0.70;
  const back = [], front = [];
  const nFar = Math.round((tall ? 100 : 165) * q.forestMid);
  for (let i = 0; i < nFar; i++) {
    const u = -0.015 + rng() * (maxU + 0.02);
    const d = df(u);
    const base = fn(u) + 0.002 + rng() * 0.010;
    const h = (tall ? 0.018 : 0.018) + Math.pow(rng(), 1.6) * (tall ? 0.032 : 0.040);
    const wr = 0.18 + rng() * 0.08;
    const pick = rng();
    if (pick > d) continue;
    (rng() < 0.45 ? back : front).push({ x: u, y: base, h, wr });
  }
  drawFarFirBatch(ctx, back, W, H, css([26, 62, 82], 0.9));
  drawFarFirBatch(ctx, front, W, H, css([10, 36, 54], 0.95));

  const front2 = [];
  const nF2 = Math.round((tall ? 60 : 100) * q.forestMid);
  for (let i = 0; i < nF2; i++) {
    const u = -0.015 + rng() * (maxU + 0.01);
    const d = df(u);
    const base = fn(u) + 0.008 + rng() * 0.030;
    const h = (tall ? 0.024 : 0.022) + Math.pow(rng(), 1.55) * (tall ? 0.042 : 0.044);
    const wr = 0.185 + rng() * 0.075;
    const pick = rng();
    if (pick > d * 0.9) continue;
    if (base > L.snowTop(u) - 0.004) continue;
    front2.push({ x: u, y: base, h, wr });
  }
  drawFarFirBatch(ctx, front2, W, H, css([7, 29, 46], 0.95));

  // 细节冷杉（中景，蓝绿偏暗，顶部有雪缘）
  const trees = [];
  const nMid = Math.round((tall ? 26 : 42) * q.forestMid);
  for (let i = 0; i < nMid; i++) {
    const u = -0.02 + rng() * (maxU + 0.02);
    const d = df(u);
    const base = fn(u) + 0.008 + rng() * 0.034;
    const h = (tall ? 0.034 : 0.03) + Math.pow(rng(), 1.55) * (tall ? 0.054 : 0.058);
    const wr = 0.19 + rng() * 0.075;
    const tiers = 4 + (rng() < 0.55 ? 1 : 0) + (rng() < 0.35 ? 1 : 0);
    const leanF = (rng() - 0.5) * 0.05;
    const tone = rng();
    const pick = rng();
    if (pick > d) continue;
    if (base > L.snowTop(u) - 0.004) continue;
    if (!tall && u > 0.362 && u < 0.46) continue;
    trees.push({ u, base, h, wr, tiers: Math.round(tiers * (0.72 + 0.28 * q.forestMid)) || 4, leanF, tone });
  }
  trees.sort((a, b) => a.base - b.base);
  for (const t of trees) {
    const hpx = t.h * H;
    const top = t.tone > 0.5 ? [19, 52, 68] : [16, 46, 62];
    const bot = t.tone > 0.5 ? [6, 24, 38] : [5, 21, 34];
    drawSpruce(ctx, t.u * W, t.base * H, hpx, {
      halfW: hpx * t.wr, tiers: t.tiers, rng, top, mid: [12, 36, 52], bottom: bot,
      snow: 0.2 + 0.22 * rng(), snowRgb: [136, 176, 204], snowSide: t.tone > 0.35 ? 1 : -1, lean: t.leanF * hpx, px,
    });
  }
}

function chaletOverlap(L, u, baseV) {
  const aspect = L.aspect;
  for (const c of L.chalets) {
    const halfW = (c.s * 1.34) / aspect;
    if (Math.abs(u - c.x) < halfW + 0.006 && baseV > c.y - 0.065 && baseV < c.y + 0.014) return true;
  }
  const ch = L.church;
  const span = (ch.s * (ch.nave === 'none' ? 1.15 : 2.9)) / aspect;
  if (Math.abs(u - ch.x) < span && baseV > ch.y - 0.095 && baseV < ch.y + 0.014) return true;
  return false;
}

function drawRightHill(ctx, W, H, L, q, seed, px) {
  const fn = L.rightHill;
  const tall = L.tall;
  const yBot = (L.horizon + 0.035) * H;
  const g = ctx.createLinearGradient(0, (tall ? 0.558 : 0.575) * H, 0, yBot);
  g.addColorStop(0, css([56, 88, 118]));
  g.addColorStop(0.26, css([31, 64, 92]));
  g.addColorStop(0.62, css([20, 48, 76]));
  g.addColorStop(1, css([12, 32, 56]));
  fillBelow(ctx, W, H, fn, yBot, g);

  ctx.save();
  const glows = tall ? [
    [0.72, 0.59, 0.055, 0.014, [98, 132, 160], 0.16],
    [0.93, 0.588, 0.075, 0.012, [86, 122, 152], 0.13],
    [0.79, 0.598, 0.06, 0.01, [8, 24, 44], 0.2],
    [0.83, 0.586, 0.075, 0.022, [255, 160, 88], 0.07],
  ] : [
    [0.746, 0.627, 0.075, 0.022, [118, 152, 180], 0.17],
    [0.84, 0.648, 0.10, 0.022, [82, 118, 144], 0.13],
    [0.79, 0.64, 0.065, 0.018, [8, 24, 44], 0.2],
    [0.88, 0.612, 0.10, 0.038, [255, 160, 88], 0.085],
    [0.985, 0.628, 0.06, 0.022, [92, 128, 158], 0.1],
  ];
  for (const gl of glows) softGlow(ctx, gl[0] * W, gl[1] * H, gl[2] * W, gl[3] * H, gl[4], gl[5]);
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hGrad(ctx, W, tall
    ? [[0, [120, 156, 186], 0], [0.3, [156, 186, 212], 0.2], [0.62, [190, 214, 236], 0.34], [0.85, [206, 226, 244], 0.42], [1, [170, 198, 224], 0.25]]
    : [[0, [120, 154, 184], 0], [0.3, [148, 180, 208], 0.16], [0.62, [184, 210, 234], 0.34], [0.82, [202, 224, 242], 0.5], [0.94, [190, 216, 238], 0.36], [1, [156, 188, 214], 0.2]]);
  ctx.lineWidth = 1.3 * px;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  traceCurve(ctx, W, H, fn, tall ? 0.58 : 0.59, 1.03, 3, -0.5 * px);
  ctx.stroke();
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 5 * px;
  ctx.stroke();
  ctx.restore();
  // 第二道内收的雪线，给山坡一点纸雕层叠感
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hGrad(ctx, W, [[0, [120, 156, 186], 0], [0.5, [156, 188, 214], 0.12], [1, [110, 148, 178], 0.04]]);
  ctx.lineWidth = 1.0 * px;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  traceCurve(ctx, W, H, fn, 0.60, 1.03, 4, (tall ? 0.009 : 0.014) * H);
  ctx.stroke();
  ctx.restore();

  const rng = mulberry32(seed ^ 0x3b71f2a5);
  const dr = (u) => tall
    ? clamp(0.32 + 0.6 * bell2(u - 0.67, 0.06) + 0.48 * bell2(u - 0.90, 0.03) + 0.5 * bell2(u - 0.975, 0.04) + 0.25 * bell2(u - 0.795, 0.05), 0, 1)
    : clamp(0.36 + 0.68 * bell2(u - 0.64, 0.055) + 0.56 * bell2(u - 0.70, 0.035) + 0.48 * bell2(u - 0.985, 0.035) + 0.22 * bell2(u - 0.76, 0.05) + 0.18 * bell2(u - 0.648, 0.04), 0, 1);
  const back = [], front = [];
  const nFar = Math.round((tall ? 90 : 165) * q.forestMid);
  for (let i = 0; i < nFar; i++) {
    const u = tall ? 0.59 + rng() * 0.46 : 0.60 + rng() * 0.44;
    const d = dr(u);
    const base = fn(u) + 0.002 + rng() * 0.011;
    const h = (tall ? 0.018 : 0.018) + Math.pow(rng(), 1.6) * (tall ? 0.03 : 0.04);
    const wr = 0.185 + rng() * 0.08;
    const pick = rng();
    if (pick > d) continue;
    (pick < d * 0.48 ? back : front).push({ x: u, y: base, h, wr });
  }
  drawFarFirBatch(ctx, back, W, H, css([25, 60, 82], 0.86));
  drawFarFirBatch(ctx, front, W, H, css([11, 38, 58], 0.94));

  const nearer = [];
  const nB2 = Math.round((tall ? 46 : 72) * q.forestMid);
  for (let i = 0; i < nB2; i++) {
    const u = 0.60 + rng() * 0.43;
    const d = dr(u);
    const base = fn(u) + 0.006 + rng() * 0.024;
    const h = 0.021 + Math.pow(rng(), 1.5) * 0.032;
    const wr = 0.19 + rng() * 0.075;
    const pick = rng();
    if (pick > d * 0.9) continue;
    if (base > fn(u) + 0.02 && u > 0.72 && u < 0.97) continue;
    if (chaletOverlap(L, u, base)) continue;
    nearer.push({ x: u, y: base, h, wr });
  }
  drawFarFirBatch(ctx, nearer, W, H, css([8, 32, 50], 0.95));

  // 细节中景树（村庄后方 / 两侧）
  const trees = [];
  const nMid = Math.round((tall ? 22 : 36) * q.forestMid);
  for (let i = 0; i < nMid; i++) {
    const u = 0.60 + rng() * 0.43;
    const d = dr(u);
    const base = fn(u) + 0.006 + rng() * 0.03;
    const h = (tall ? 0.03 : 0.028) + Math.pow(rng(), 1.55) * (tall ? 0.048 : 0.054);
    const wr = 0.185 + rng() * 0.07;
    const tiers = 4 + (rng() < 0.55 ? 1 : 0) + (rng() < 0.35 ? 1 : 0);
    const tone = rng();
    const leanF = (rng() - 0.5) * 0.05;
    const pick = rng();
    if (pick > d) continue;
    if (chaletOverlap(L, u, base)) continue;
    if (base > L.snowTop(u) + 0.002) continue;
    trees.push({ u, base, h, wr, tiers: Math.round(tiers * (0.72 + 0.28 * q.forestMid)) || 4, tone, leanF });
  }
  trees.sort((a, b) => a.base - b.base);
  for (const t of trees) {
    const hpx = t.h * H;
    const top = t.tone > 0.5 ? [21, 56, 72] : [18, 50, 66];
    const bot = t.tone > 0.5 ? [7, 27, 43] : [6, 25, 40];
    drawSpruce(ctx, t.u * W, t.base * H, hpx, {
      halfW: hpx * t.wr, tiers: t.tiers, rng, top, mid: [13, 40, 56], bottom: bot,
      snow: 0.22 + 0.22 * rng(), snowRgb: [146, 182, 208], snowSide: t.tone > 0.42 ? 1 : -1, lean: t.leanF * hpx, px,
    });
  }
}

// ─────────────────────────────────────────────────────────────
// 5 · 雪原底色与起伏雪面
// ─────────────────────────────────────────────────────────────
function buildSnowField(doc, fw, fh, L, seed) {
  const c = allocCanvas(doc, fw, fh);
  const g = c.getContext('2d');
  const img = g.createImageData(fw, fh);
  const data = img.data;
  const { noise, fbm } = makeNoise(seed ^ 0x5be0cd19);
  const { tall, aspect } = L;
  const snowCols = new Float32Array(fw);
  let minSnow = 1;
  for (let i = 0; i < fw; i++) {
    const s = L.snowTop((i + 0.5) / fw);
    snowCols[i] = s;
    if (s < minSnow) minSnow = s;
  }
  const jStart = Math.max(0, Math.floor((minSnow - 0.012) * fh));
  for (let j = jStart; j < fh; j++) {
    const v = (j + 0.5) / fh;
    const row = j * fw * 4;
    for (let i = 0; i < fw; i++) {
      const u = (i + 0.5) / fw;
      const sy = snowCols[i];
      const df = v - sy;
      if (df < -0.002) continue;
      const cov = smoothstep(-0.0016, 0.0016, df);
      const dd = df > 0 ? df : 0;
      const t = clamp(dd / Math.max(0.001, 0.995 - sy), 0, 1);
      const persp = 1 / (0.095 + 0.905 * t);
      const wx = (u - 0.52) * aspect * persp * 0.72;
      const wz = persp * 1.65;
      const sw = 0.42 * Math.sin(wz * 0.62 + 0.85 * Math.sin(wx * 0.95 + 0.4) + 0.3 * Math.sin(wx * 2.1));
      const nA = fbm(wx * 0.46 + sw + 2.1, wz * 0.34 + 0.15, 3);
      const nB = fbm(wx * 0.46 + sw + 2.24, wz * 0.34 + 0.06, 3);
      const litS = clamp(0.5 + (nA - nB) * 3.7, 0, 1);
      const nRip = fbm(wx * 1.3 + 0.35 * Math.sin(wz * 1.5) + 4.2, wz * 1.75 + 0.5, 2);
      const nFin = noise(wx * 4.6 + 1.7, wz * 5.8 + 4.8);
      const depth = Math.pow(t, 0.58);
      let sr = lerp(56, 9, depth), sg = lerp(101, 27, depth), sb = lerp(124, 60, depth);
      const kk = litS - 0.5;
      const amp = lerp(24, 44, depth);
      sr += kk * amp; sg += kk * amp * 1.04; sb += kk * amp * 1.12;
      const rip = (nRip - 0.5) * lerp(6, 15, depth);
      sr += rip; sg += rip * 1.04; sb += rip * 1.12;
      const fin = (nFin - 0.5) * lerp(2.4, 6, depth);
      sr += fin; sg += fin; sb += fin * 1.05;
      // 极光映在雪线上的冷光（右半更强）
      const sheen = bell2(df - 0.012, 0.018) * (0.28 + 0.72 * bell2(u - 0.72, 0.28));
      sr += sheen * 5; sg += sheen * 15; sb += sheen * 19;
      // 村灯映在雪坡上的暖调（后面还会叠柔和光池）
      let warm;
      if (tall) {
        warm = bell2(u - 0.795, 0.07) * bell2(v - 0.607, 0.02) * 0.36
          + bell2(u - 0.858, 0.055) * bell2(v - 0.602, 0.018) * 0.42
          + bell2(u - 0.744, 0.045) * bell2(v - 0.602, 0.016) * 0.3
          + bell2(u - 0.808, 0.035) * bell2(v - 0.61, 0.016) * 0.34
          + bell2(u - 0.90, 0.035) * bell2(v - 0.628, 0.022) * 0.26
          + bell2(u - 0.166, 0.035) * bell2(v - 0.603, 0.016) * 0.26
          + bell2(u - 0.086, 0.036) * bell2(v - 0.606, 0.017) * 0.3
          + bell2(u - 0.074, 0.04) * bell2(v - 0.63, 0.02) * 0.14;
      } else {
        warm = smoothstep(0.71, 0.78, u) * (1 - smoothstep(0.952, 0.992, u)) * bell2(v - (sy + 0.011), 0.019) * 0.22
          + bell2(u - 0.862, 0.058) * bell2(v - 0.674, 0.024) * 0.52
          + bell2(u - 0.805, 0.054) * bell2(v - 0.658, 0.022) * 0.42
          + bell2(u - 0.766, 0.038) * bell2(v - 0.647, 0.018) * 0.28
          + bell2(u - 0.912, 0.038) * bell2(v - 0.618, 0.018) * 0.26;
      }
      warm *= deerFade(L, u, v, 0.86);
      warm *= 0.5 + 0.5 * clamp(0.5 + (nRip - 0.5) * 2.4 + (nFin - 0.5) * 0.8, 0, 1);
      sr += warm * 104; sg += warm * 56; sb += warm * 16;
      // 中央树湾稍冷稍深一点
      const bay = bell2(u - 0.54, tall ? 0.2 : 0.13) * (tall ? 0.68 : 0.45);
      sr *= 1 - 0.14 * bay; sg *= 1 - 0.09 * bay; sb *= 1 - 0.04 * bay;
      sr = sr < 0 ? 0 : sr > 255 ? 255 : sr;
      sg = sg < 0 ? 0 : sg > 255 ? 255 : sg;
      sb = sb < 0 ? 0 : sb > 255 ? 255 : sb;
      const idx = row + i * 4;
      data[idx] = sr; data[idx + 1] = sg; data[idx + 2] = sb; data[idx + 3] = cov * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

function drawSnowDetails(ctx, W, H, L, q, seed, px) {
  const rng = mulberry32(seed ^ 0x2f7a4d19);
  const tall = L.tall;
  const drifts = tall ? [
    { pts: [[-0.04, 0.632], [0.18, 0.626], [0.42, 0.636], [0.64, 0.630], [0.86, 0.622], [1.04, 0.626]], depth: 0.026, hi: 0.08, mid: 0.06, lo: 0.16, crest: 0.26 },
    { pts: [[-0.04, 0.706], [0.20, 0.690], [0.44, 0.708], [0.68, 0.692], [0.86, 0.680], [1.04, 0.684]], depth: 0.052, hi: 0.1, mid: 0.08, lo: 0.22, crest: 0.34 },
    { pts: [[0.14, 0.792], [0.36, 0.772], [0.58, 0.790], [0.78, 0.768], [1.04, 0.760]], depth: 0.075, hi: 0.09, mid: 0.06, lo: 0.26, crest: 0.24 },
    { pts: [[-0.04, 0.89], [0.2, 0.87], [0.46, 0.894], [0.72, 0.872], [1.04, 0.88]], depth: 0.075, hi: 0.06, mid: 0.04, lo: 0.3, crest: 0.14 },
  ] : [
    { pts: [[-0.04, 0.724], [0.12, 0.720], [0.28, 0.732], [0.46, 0.728], [0.64, 0.720], [0.80, 0.712], [0.92, 0.706], [1.04, 0.710]], depth: 0.03, hi: 0.1, mid: 0.07, lo: 0.2, crest: 0.34 },
    { pts: [[0.22, 0.790], [0.36, 0.774], [0.50, 0.778], [0.64, 0.764], [0.78, 0.746], [0.90, 0.732], [1.04, 0.730]], depth: 0.055, hi: 0.13, mid: 0.09, lo: 0.27, crest: 0.86 },
    { pts: [[-0.04, 0.872], [0.14, 0.862], [0.32, 0.878], [0.52, 0.866], [0.72, 0.844], [0.88, 0.822], [1.04, 0.812]], depth: 0.075, hi: 0.15, mid: 0.09, lo: 0.3, crest: 0.72 },
    { pts: [[-0.04, 0.964], [0.2, 0.946], [0.44, 0.962], [0.66, 0.944], [0.86, 0.922], [1.04, 0.930]], depth: 0.065, hi: 0.08, mid: 0.05, lo: 0.32, crest: 0.26 },
  ];
  const count = Math.min(drifts.length, q.grain > 0.9 ? 4 : q.grain > 0.7 ? 4 : 3);
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  for (let k = 0; k < count; k++) {
    const dr = drifts[k];
    const curve = makeSpline(dr.pts);
    const N = 46;
    const topPx = dr.depth * H;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const u = -0.04 + (1.08 * i) / N;
      const x = u * W, y = curve(u) * H;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = N; i >= 0; i--) {
      const u = -0.04 + (1.08 * i) / N;
      ctx.lineTo(u * W, curve(u) * H + topPx);
    }
    ctx.closePath();
    const gy = curve(0.55) * H;
    const gg = ctx.createLinearGradient(0, gy - topPx * 0.12, 0, gy + topPx * 0.95);
    gg.addColorStop(0, css([158, 196, 224], dr.hi));
    gg.addColorStop(0.26, css([78, 122, 154], dr.mid));
    gg.addColorStop(0.72, css([7, 19, 38], dr.lo));
    gg.addColorStop(1, 'rgba(5,14,30,0)');
    ctx.fillStyle = gg;
    ctx.fill();

    // 断续雪脊高光：标题区 / 树湾自动压暗
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let s = 0; s < 2; s++) {
      const cu = 0.1 + rng() * 0.84;
      const cw = layoutQuietWeight(L, cu, curve(cu));
      if (cw < 0.22) continue;
      const wSeg = 0.06 + rng() * 0.115;
      const u0 = clamp(cu - wSeg, -0.01, 1.02), u1 = clamp(cu + wSeg, 0.02, 1.04);
      const strength = dr.crest * (0.055 + 0.07 * rng()) * cw;
      const lg = ctx.createLinearGradient(u0 * W, 0, u1 * W, 0);
      lg.addColorStop(0, css([192, 224, 244], 0));
      lg.addColorStop(0.42, css([192, 224, 244], strength));
      lg.addColorStop(0.66, css([218, 236, 248], strength * 0.85));
      lg.addColorStop(1, css([176, 210, 232], 0));
      ctx.strokeStyle = lg;
      ctx.lineWidth = (0.85 + rng() * 0.85 + k * 0.18) * px;
      ctx.beginPath();
      traceCurve(ctx, W, H, curve, u0, u1, 4, -1.3 * px);
      ctx.stroke();
      ctx.lineWidth = (4.2 + rng() * 4.4) * px;
      ctx.strokeStyle = css([110, 168, 202], strength * 0.34);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();

  // 雪面气氛光：冷月/极光在远处的薄光，暖灯在右侧舞台的余温
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  if (tall) {
    softGlow(ctx, 0.80 * W, 0.643 * H, 0.20 * W, 0.022 * H, [110, 178, 214], 0.08);
    softGlow(ctx, 0.80 * W, 0.614 * H, 0.058 * W, 0.014 * H, [255, 152, 70], 0.055);
    softGlow(ctx, 0.862 * W, 0.618 * H, 0.025 * W, 0.014 * H, [255, 150, 68], 0.05);
    softGlow(ctx, 0.086 * W, 0.609 * H, 0.038 * W, 0.015 * H, [255, 152, 70], 0.05);
    softGlow(ctx, 0.20 * W, 0.63 * H, 0.2 * W, 0.022 * H, [92, 160, 196], 0.06);
  } else {
    softGlow(ctx, 0.73 * W, 0.741 * H, 0.26 * W, 0.022 * H, [110, 184, 226], 0.10);
    softGlow(ctx, 0.60 * W, 0.735 * H, 0.14 * W, 0.016 * H, [104, 190, 196], 0.05);
    // 暖光池全部避开雄鹿净空：左侧小径旁 / 村庄右侧高处 / 极右舞台边缘
    softGlow(ctx, 0.722 * W, 0.661 * H, 0.031 * W, 0.018 * H, [255, 148, 66], 0.085);
    softGlow(ctx, 0.848 * W, 0.666 * H, 0.018 * W, 0.017 * H, [255, 148, 66], 0.04);
    softGlow(ctx, 0.904 * W, 0.673 * H, 0.030 * W, 0.018 * H, [255, 148, 66], 0.028);
  }
  ctx.restore();

  // 暖光里的雪面起伏：先铺几片柔和的冷影，再用碎金细纹把光“揉”进雪里
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  const shadeCount = tall ? 7 : 13;
  for (let k = 0; k < shadeCount; k++) {
    const u = tall ? 0.74 + rng() * 0.17 : 0.735 + rng() * 0.225;
    const v = L.snowTop(u) + (tall ? 0.012 : 0.012) + rng() * (tall ? 0.035 : 0.038);
    const w = (tall ? 0.03 : 0.028) + rng() * (tall ? 0.035 : 0.05);
    const h = (0.003 + rng() * 0.004) * (tall ? 1 : 1);
    softGlow(ctx, u * W, v * H, w * W, h * H, [24, 42, 82], 0.12 + rng() * 0.08);
  }
  ctx.restore();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const warmDabs = tall ? 9 : 22;
  for (let k = 0; k < warmDabs; k++) {
    const leftSide = k < Math.ceil(warmDabs * (tall ? 0.5 : 0.46));
    const u = tall ? 0.735 + rng() * 0.18 : leftSide ? 0.692 + rng() * 0.042 : 0.856 + rng() * 0.1;
    let v = L.snowTop(u) + 0.008 + rng() * (tall ? 0.04 : leftSide ? 0.026 : 0.03);
    if (v > (tall ? 0.655 : 0.724)) v = L.snowTop(u) + 0.012 + rng() * (tall ? 0.025 : 0.018);
    const len = ((tall ? 0.035 : leftSide ? 0.016 : 0.022) + rng() * (tall ? 0.055 : leftSide ? 0.018 : 0.03)) * (0.8 + 0.2 * px);
    const rise = -(0.8 + rng() * 1.8) * px;
    const a = (0.075 + rng() * 0.1) * (tall ? 0.8 : 1) * (0.65 + 0.35 * Math.min(1.3, q.ripples)) * deerFade(L, u, v, 0.78);
    // 任何暖色雪纹都不得伸入鹿的净空（含 doe / fawn）
    if (a < 0.004 || deerKeepOut(L, u, v, 0.026) > 0.02) continue;
    const x0 = (u - len * 0.5) * W, x1 = (u + len * 0.5) * W;
    const y0 = v * H;
    const lg = ctx.createLinearGradient(x0, 0, x1, 0);
    lg.addColorStop(0, css([255, 196, 126], 0));
    lg.addColorStop(0.45, css([255, 200, 134], a));
    lg.addColorStop(0.68, css([255, 218, 158], a * 0.8));
    lg.addColorStop(1, css([255, 196, 126], 0));
    ctx.strokeStyle = lg;
    ctx.lineWidth = (0.65 + rng() * 0.8) * px + 0.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(u * W, y0 + rise * 1.5, x1, y0 + rise);
    ctx.stroke();
  }
  ctx.restore();

  // 风吹雪纹
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const areaK = Math.pow(clamp((W * H) / (1440 * 900), 0.2, 3.5), 0.65);
  const rippleN = Math.round((tall ? 44 : 92) * q.ripples * areaK);
  for (let k = 0; k < rippleN; k++) {
    const u = rng();
    const t = Math.pow(rng(), 1.55);
    const v = L.snowTop(u) + 0.012 + t * (0.988 - L.snowTop(u));
    const qw = layoutQuietWeight(L, u, v);
    const zone = regionMasks(L, u, v);
    const len = (0.016 + 0.13 * t + rng() * 0.04) * (tall ? 0.58 : 1) * (0.7 + 0.3 * qw);
    // 雄鹿身后的雪面保持安静：雪纹要么完全避开其净空，要么不与净空横向相交
    const stag = L.zones.stag;
    if (v > stag.y0 - 0.008 && v < stag.y1 + 0.008 && u + len * 0.5 > stag.x0 && u - len * 0.5 < stag.x1) continue;
    const x0 = (u - len * 0.5) * W, x1 = (u + len * 0.5) * W;
    const y0 = v * H;
    const rise = -(1.0 + 3.0 * t + rng() * 1.4) * px;
    const deerSoft = 1 - 0.62 * rectSoft(u, v, L.zones.deer, 0.018, 0.022);
    const alpha = (0.036 + 0.105 * rng()) * (0.25 + 0.75 * qw) * (0.42 + 0.58 * t) * (0.4 + 0.6 * deerSoft);
    const warmK = (!tall
      ? clamp(bell2(u - 0.815, 0.1) * bell2(v - 0.675, 0.03) + bell2(u - 0.90, 0.06) * bell2(v - 0.672, 0.026) * 0.75 + bell2(u - 0.768, 0.045) * bell2(v - 0.65, 0.02) * 0.7, 0, 1)
      : clamp(bell2(u - 0.79, 0.06) * bell2(v - 0.607, 0.014) + bell2(u - 0.875, 0.055) * bell2(v - 0.604, 0.012) * 0.8, 0, 1)) * deerFade(L, u, v, 0.85);
    const cr = Math.round(lerp(158, 255, warmK));
    const cg = Math.round(lerp(200, 210, warmK));
    const cb = Math.round(lerp(228, 158, warmK));
    const lg = ctx.createLinearGradient(x0, 0, x1, 0);
    lg.addColorStop(0, css([cr, cg, cb], 0));
    lg.addColorStop(0.46, css([cr, cg, cb], alpha));
    lg.addColorStop(1, css([cr, cg, cb], 0));
    ctx.strokeStyle = lg;
    ctx.lineWidth = (0.55 + rng() * 0.75 + t * 0.6) * px;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(u * W, (y0 + y0 + rise) * 0.5 - (0.8 + t * 1.4) * px, x1, y0 + rise);
    ctx.stroke();
  }
  ctx.restore();

  // 雪晶 / 碎光
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const sparkN = Math.round(q.sparkles * Math.pow(clamp((W * H) / (1440 * 900), 0.2, 3.5), 0.6));
  for (let k = 0; k < sparkN; k++) {
    const u = rng();
    const v = L.horizon + 0.008 + Math.pow(rng(), 0.82) * (0.995 - L.horizon);
    if (v < L.snowTop(u) + 0.004) continue;
    // 鹿（stag / doe / fawn）轮廓区不放任何雪晶或碎光
    if (deerKeepOut(L, u, v, 0.004) > 0.02) continue;
    const qw = layoutQuietWeight(L, u, v);
    const pick = rng();
    if (pick > 0.12 + 0.88 * qw) continue;
    const depthK = smoothstep(L.horizon + 0.01, 0.95, v);
    const warmK = (tall
      ? bell2(u - 0.795, 0.065) * bell2(v - 0.61, 0.016) + bell2(u - 0.875, 0.055) * bell2(v - 0.604, 0.014) * 0.8
      : bell2(u - 0.815, 0.085) * bell2(v - 0.675, 0.028) + bell2(u - 0.905, 0.06) * bell2(v - 0.671, 0.026) * 0.8) * deerFade(L, u, v, 0.85);
    const isWarm = rng() < 0.13 + 0.72 * clamp(warmK, 0, 1);
    const size = (0.5 + Math.pow(rng(), 4.2) * 1.6) * px * (0.7 + 0.55 * depthK) + 0.2;
    const a = (0.08 + 0.55 * Math.pow(rng(), 2.4)) * (0.25 + 0.75 * qw) * (0.55 + 0.6 * depthK);
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.fillStyle = isWarm ? 'rgb(255,220,168)' : rng() < 0.3 ? 'rgb(206,234,250)' : 'rgb(160,210,244)';
    const xw = u * W, yw = v * H;
    if (size < 1.2 * px) ctx.fillRect(xw, yw, size, size);
    else { ctx.beginPath(); ctx.arc(xw, yw, size * 0.5, 0, TAU); ctx.fill(); }
    if (a > 0.3 && rng() < 0.16) {
      ctx.globalAlpha = 1;
      const sr = (2.6 + 3.0 * rng()) * px;
      softGlow(ctx, xw, yw, sr, sr, isWarm ? [255, 214, 160] : [160, 208, 244], a * 0.8);
    }
  }
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// 6 · 雪谷灯村：木屋 / 教堂 / 炊烟 / 串灯小径
// ─────────────────────────────────────────────────────────────
function drawWindowRect(ctx, cx, cy, w, h, o) {
  const glow = o.glow == null ? 1 : o.glow;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  softGlow(ctx, cx, cy, w * 2.15, h * 1.95, [255, 176, 90], 0.26 * glow);
  ctx.restore();
  ctx.save();
  roundRectPath(ctx, cx - w / 2, cy - h / 2, w, h, Math.min(w, h) * 0.15);
  const g = ctx.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
  g.addColorStop(0, '#FFF0C2');
  g.addColorStop(0.48, '#FFD98D');
  g.addColorStop(1, '#F5A855');
  ctx.fillStyle = g;
  ctx.fill();
  if (o.core !== 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    softGlow(ctx, cx, cy + h * 0.04, w * 0.7, h * 0.72, [255, 240, 186], 0.46 * (o.core == null ? glow : o.core));
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(54, 30, 30, 0.8)';
  ctx.lineWidth = Math.max(0.7, w * 0.11);
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.46);
  ctx.lineTo(cx, cy + h * 0.46);
  ctx.moveTo(cx - w * 0.46, cy);
  ctx.lineTo(cx + w * 0.46, cy);
  ctx.stroke();
  roundRectPath(ctx, cx - w / 2, cy - h / 2, w, h, Math.min(w, h) * 0.15);
  ctx.strokeStyle = 'rgba(44, 25, 26, 0.72)';
  ctx.lineWidth = Math.max(0.65, w * 0.095);
  ctx.stroke();
  ctx.restore();
}

function drawArchedWindow(ctx, cx, cy, w, h, o) {
  const glow = o.glow == null ? 1 : o.glow;
  const top = cy - h / 2, bot = cy + h / 2;
  const r = w / 2;
  const archY = top + r;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  softGlow(ctx, cx, cy, w * 2.25, h * 1.65, [255, 174, 88], 0.3 * glow);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - r, bot);
  ctx.lineTo(cx - r, archY);
  ctx.arc(cx, archY, r, Math.PI, 0, false);
  ctx.lineTo(cx + r, bot);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, top, 0, bot);
  if (o.dim) {
    g.addColorStop(0, '#F4D392');
    g.addColorStop(0.55, '#E6AC67');
    g.addColorStop(1, '#B56D48');
  } else {
    g.addColorStop(0, '#FFF2C8');
    g.addColorStop(0.55, '#FFD186');
    g.addColorStop(1, '#F0A14F');
  }
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  softGlow(ctx, cx, cy + h * 0.06, w * 0.68, h * 0.55, [255, 240, 190], 0.4 * glow);
  ctx.restore();
  ctx.strokeStyle = 'rgba(56, 32, 32, 0.78)';
  ctx.lineWidth = Math.max(0.65, w * 0.12);
  ctx.beginPath();
  ctx.moveTo(cx, top + w * 0.14);
  ctx.lineTo(cx, bot - h * 0.04);
  ctx.moveTo(cx - r * 0.9, cy + h * 0.06);
  ctx.lineTo(cx + r * 0.9, cy + h * 0.06);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(46, 27, 30, 0.72)';
  ctx.lineWidth = Math.max(0.6, w * 0.1);
  ctx.stroke();
  ctx.restore();
}

function drawSmoke(ctx, x, y, s, seedRng, k) {
  const puffs = 6;
  ctx.save();
  for (let i = 0; i < puffs; i++) {
    const t = i / (puffs - 1);
    const px = x + s * (0.08 + 0.64 * t + 0.16 * Math.sin(t * 5.2 + 0.7 + seedRng() * 0.35));
    const py = y - s * (0.12 + 1.62 * t);
    const rx = s * (0.17 + 0.62 * t);
    const ry = rx * (0.72 + 0.12 * Math.sin(t * 7.0 + 1.0));
    const a = k * 0.18 * (1 - t * 0.82);
    softGlow(ctx, px, py, rx, ry, [172, 188, 204], a);
  }
  ctx.restore();
}

function drawChalet(ctx, W, H, c, px, rng) {
  const x = c.x * W, baseY = c.y * H, s = c.s * H;
  const glow = (c.glow == null ? 1 : c.glow) * (c.dim == null ? 1 : c.dim);
  // quiet：位于前景鹿净空内的木屋保留屋身与暖窗，但撤掉大光晕 / 暖光池，避免吞没鹿的轮廓
  const lightK = glow * (1 - 0.84 * (c.quiet || 0));
  const wallH = s * 0.56;
  const wallTop = baseY - wallH;

  // 0 · 屋后的暖色光晕与雪地光池
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  softGlow(ctx, x + s * 0.04, baseY + s * 0.10, s * 2.7, s * 0.62, [255, 166, 86], 0.24 * lightK);
  softGlow(ctx, x, baseY - s * 0.32, s * 1.55, s * 1.12, [255, 172, 92], 0.19 * lightK);
  ctx.restore();

  const wallGrad = ctx.createLinearGradient(0, wallTop - s * 0.25, 0, baseY + s * 0.05);
  wallGrad.addColorStop(0, css([88, 63, 56]));
  wallGrad.addColorStop(0.5, css([56, 41, 44]));
  wallGrad.addColorStop(1, css([27, 24, 36]));

  let stack = null;

  if (c.style === 'B') {
    // ── 长檐侧面屋：一整片厚雪斜顶 + 2~3 扇暖窗 ───────────────
    const w = s * 1.28, hw = w * 0.5;
    const ridgeY = wallTop - s * 0.45, eaveY = wallTop + s * 0.04, ov = s * 0.075;
    ctx.fillStyle = wallGrad;
    ctx.fillRect(x - hw, wallTop, w, wallH);
    ctx.fillStyle = 'rgba(18, 14, 24, 0.42)';
    ctx.fillRect(x - hw, wallTop, w, wallH * 0.07);
    ctx.fillRect(x - hw, baseY - wallH * 0.14, w, wallH * 0.14);
    ctx.fillRect(x - hw, wallTop, s * 0.055, wallH);
    ctx.fillRect(x + hw - s * 0.055, wallTop, s * 0.055, wallH);
    // 烟囱（先画烟囱，后面屋顶雪板压住根部）
    const cdir = c.chim === 'L' ? -1 : 1;
    const cx = x + cdir * s * 0.24;
    const stackW = s * 0.095, stackTop = ridgeY - s * 0.13;
    const cg = ctx.createLinearGradient(cx - stackW / 2, 0, cx + stackW / 2, 0);
    cg.addColorStop(0, css([33, 29, 42]));
    cg.addColorStop(0.65, css([58, 45, 46]));
    cg.addColorStop(1, css([92, 64, 52]));
    ctx.fillStyle = cg;
    ctx.fillRect(cx - stackW / 2, stackTop, stackW, eaveY - stackTop);
    // 厚雪屋顶板
    const rw = hw * 0.7;
    ctx.beginPath();
    ctx.moveTo(x - rw, ridgeY + s * 0.03);
    ctx.quadraticCurveTo(x - rw * 0.5, ridgeY - s * 0.002, x, ridgeY - s * 0.002);
    ctx.quadraticCurveTo(x + rw * 0.5, ridgeY - s * 0.002, x + rw, ridgeY + s * 0.03);
    ctx.lineTo(x + hw + ov, eaveY + s * 0.03);
    ctx.quadraticCurveTo(x + hw + ov * 1.12, eaveY + s * 0.11, x + hw + ov * 0.5, eaveY + s * 0.125);
    ctx.lineTo(x - hw - ov * 0.5, eaveY + s * 0.125);
    ctx.quadraticCurveTo(x - hw - ov * 1.12, eaveY + s * 0.11, x - hw - ov, eaveY + s * 0.03);
    ctx.closePath();
    const rg = ctx.createLinearGradient(0, ridgeY - s * 0.03, 0, eaveY + s * 0.14);
    rg.addColorStop(0, css([226, 238, 247]));
    rg.addColorStop(0.32, css([184, 207, 228]));
    rg.addColorStop(0.72, css([126, 155, 190]));
    rg.addColorStop(1, css([88, 118, 156]));
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(244, 250, 255, 0.56)';
    ctx.lineWidth = Math.max(0.75, s * 0.036);
    ctx.beginPath();
    ctx.moveTo(x - rw * 0.92, ridgeY + s * 0.03);
    ctx.quadraticCurveTo(x - rw * 0.45, ridgeY + s * 0.008, x, ridgeY + s * 0.008);
    ctx.quadraticCurveTo(x + rw * 0.45, ridgeY + s * 0.008, x + rw * 0.92, ridgeY + s * 0.03);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(64, 92, 132, 0.2)';
    ctx.lineWidth = Math.max(0.7, s * 0.04);
    ctx.beginPath();
    ctx.moveTo(x - hw * 0.72, ridgeY + s * 0.16);
    ctx.quadraticCurveTo(x - hw * 0.2, ridgeY + s * 0.115, x + hw * 0.38, ridgeY + s * 0.19);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - hw * 0.25, ridgeY + s * 0.26);
    ctx.quadraticCurveTo(x + hw * 0.22, ridgeY + s * 0.22, x + hw * 0.78, ridgeY + s * 0.29);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(238, 247, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(x - hw * 0.6, ridgeY + s * 0.105);
    ctx.quadraticCurveTo(x - hw * 0.12, ridgeY + s * 0.075, x + hw * 0.32, ridgeY + s * 0.13);
    ctx.stroke();
    ctx.restore();
    // 烟囱雪帽
    ctx.fillStyle = css([226, 238, 248]);
    ctx.beginPath();
    ctx.ellipse(cx, stackTop + s * 0.012, stackW * 0.72, s * 0.04, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 196, 128, 0.45)';
    ctx.beginPath();
    ctx.ellipse(cx + stackW * 0.2, stackTop + s * 0.035, stackW * 0.42, s * 0.022, 0, 0, TAU);
    ctx.fill();
    stack = { cx, top: stackTop, s };
    // 暖窗
    const wy = wallTop + wallH * 0.5;
    const ww = s * 0.185, wh = wallH * 0.44;
    const pos = [x - w * 0.315, x + w * 0.02, x + w * 0.335];
    const v = c.variant % 3;
    if (v === 1) {
      roundRectPath(ctx, x - s * 0.085, baseY - wallH * 0.74, s * 0.17, wallH * 0.74, s * 0.07);
      const dg = ctx.createLinearGradient(0, baseY - wallH * 0.74, 0, baseY);
      dg.addColorStop(0, '#5B3B32');
      dg.addColorStop(1, '#231B27');
      ctx.fillStyle = dg;
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 214, 142, 0.9)';
      ctx.beginPath();
      ctx.arc(x + s * 0.05, baseY - wallH * 0.34, Math.max(0.6, s * 0.022), 0, TAU);
      ctx.fill();
    }
    for (let k = 0; k < 3; k++) {
      if (k === 1 && v === 1) continue;
      if (v === 0 && k === 2) continue;
      drawWindowRect(ctx, pos[k], wy, ww, wh, { glow: lightK * (k === 2 ? 0.88 : 1), core: lightK });
    }
  } else {
    // ── 正面山墙屋：两片厚雪屋面 + 阁楼圆窗 ────────────────
    const hw = s * 0.5, roofH = s * 0.44, ov = s * 0.13;
    const ridgeY = wallTop - roofH, eaveY = wallTop + s * 0.03;
    ctx.beginPath();
    ctx.moveTo(x - hw, baseY);
    ctx.lineTo(x - hw, wallTop);
    ctx.lineTo(x, ridgeY + s * 0.065);
    ctx.lineTo(x + hw, wallTop);
    ctx.lineTo(x + hw, baseY);
    ctx.closePath();
    ctx.fillStyle = wallGrad;
    ctx.fill();
    ctx.fillStyle = 'rgba(14, 14, 26, 0.24)';
    ctx.fillRect(x + hw - s * 0.065, wallTop, s * 0.065, wallH);
    ctx.fillStyle = 'rgba(18, 14, 24, 0.46)';
    ctx.fillRect(x - hw, wallTop - s * 0.012, s, s * 0.035);
    ctx.fillRect(x - hw, wallTop, s * 0.055, wallH);
    ctx.fillRect(x + hw - s * 0.055, wallTop, s * 0.055, wallH);
    // 烟囱
    const cdir = c.chim === 'L' ? -1 : 1;
    const ccx = x + cdir * s * 0.2;
    const stackW = s * 0.085;
    const slope = (ccx - x) / (hw + ov);
    const roofYat = lerp(ridgeY, eaveY + s * 0.035, slope);
    const stackTop = roofYat - s * 0.19;
    const cg = ctx.createLinearGradient(ccx - stackW / 2, 0, ccx + stackW / 2, 0);
    cg.addColorStop(0, css([32, 28, 42]));
    cg.addColorStop(0.7, css([60, 46, 46]));
    cg.addColorStop(1, css([94, 66, 52]));
    ctx.fillStyle = cg;
    ctx.fillRect(ccx - stackW / 2, stackTop, stackW, roofYat - stackTop + s * 0.12);
    // 两片雪屋面
    for (const dir of [-1, 1]) {
      const tipX = x + dir * (hw + ov), tipY = eaveY + s * 0.035;
      ctx.beginPath();
      ctx.moveTo(x, ridgeY - s * 0.03);
      ctx.quadraticCurveTo(x + dir * s * 0.26, ridgeY + roofH * 0.28, tipX, tipY);
      ctx.quadraticCurveTo(tipX + dir * s * 0.032, tipY + s * 0.055, tipX - dir * ov * 0.55, tipY + s * 0.092);
      ctx.quadraticCurveTo(x + dir * hw * 0.5, ridgeY + roofH * 0.54, x, ridgeY + s * 0.095);
      ctx.closePath();
      const rg = ctx.createLinearGradient(0, ridgeY - s * 0.04, 0, tipY + s * 0.1);
      if (dir > 0) {
        rg.addColorStop(0, css([234, 243, 250]));
        rg.addColorStop(0.36, css([198, 218, 236]));
        rg.addColorStop(1, css([132, 160, 194]));
      } else {
        rg.addColorStop(0, css([194, 214, 234]));
        rg.addColorStop(0.36, css([148, 174, 204]));
        rg.addColorStop(1, css([92, 122, 160]));
      }
      ctx.fillStyle = rg;
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(236, 245, 252, 0.86)';
    ctx.beginPath();
    ctx.ellipse(x, ridgeY - s * 0.012, s * 0.075, s * 0.03, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(222, 236, 248, 0.72)';
    ctx.beginPath();
    ctx.ellipse(x - hw - ov * 0.78, eaveY + s * 0.055, s * 0.075, s * 0.05, -0.3, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + hw + ov * 0.78, eaveY + s * 0.055, s * 0.075, s * 0.05, 0.3, 0, TAU);
    ctx.fill();
    // 烟囱雪帽
    ctx.fillStyle = css([232, 242, 250]);
    ctx.beginPath();
    ctx.ellipse(ccx, stackTop + s * 0.012, stackW * 0.72, s * 0.035, 0, 0, TAU);
    ctx.fill();
    stack = { cx: ccx, top: stackTop, s };
    // 阁楼圆窗
    const v = c.variant % 3;
    const ay = wallTop - roofH * 0.3;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, ay, s * 0.078, 0, TAU);
    const ag = ctx.createRadialGradient(x - s * 0.015, ay - s * 0.02, s * 0.008, x, ay, s * 0.08);
    ag.addColorStop(0, '#FFF1C8');
    ag.addColorStop(0.6, '#FFD58A');
    ag.addColorStop(1, '#F3A855');
    ctx.fillStyle = ag;
    ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    softGlow(ctx, x, ay, s * 0.24, s * 0.22, [255, 180, 96], 0.28 * lightK);
    ctx.restore();
    ctx.strokeStyle = 'rgba(50, 28, 28, 0.76)';
    ctx.lineWidth = Math.max(0.65, s * 0.03);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, ay - s * 0.07);
    ctx.lineTo(x, ay + s * 0.07);
    ctx.moveTo(x - s * 0.07, ay);
    ctx.lineTo(x + s * 0.07, ay);
    ctx.lineWidth = Math.max(0.55, s * 0.022);
    ctx.stroke();
    ctx.restore();
    // 墙窗与门
    const wy = wallTop + wallH * 0.46;
    const ww = s * 0.175, wh = wallH * 0.42;
    if (v === 1) {
      const by = baseY - wallH * 0.76;
      roundRectPath(ctx, x - s * 0.085, by, s * 0.17, baseY - by, s * 0.065);
      const dg = ctx.createLinearGradient(0, by, 0, baseY);
      dg.addColorStop(0, '#674336');
      dg.addColorStop(1, '#291E29');
      ctx.fillStyle = dg;
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 214, 142, 0.9)';
      ctx.beginPath();
      ctx.arc(x + s * 0.045, baseY - wallH * 0.34, Math.max(0.6, s * 0.022), 0, TAU);
      ctx.fill();
      drawWindowRect(ctx, x - s * 0.285, wy, ww, wh, { glow: lightK, core: lightK });
      drawWindowRect(ctx, x + s * 0.285, wy, ww, wh, { glow: lightK * 0.94, core: lightK });
    } else {
      drawWindowRect(ctx, x - s * 0.255, wy, ww, wh, { glow: lightK, core: lightK });
      drawWindowRect(ctx, x + s * 0.255, wy, ww, wh, { glow: lightK * 0.94, core: lightK });
      if (v === 2) {
        roundRectPath(ctx, x - s * 0.07, baseY - wallH * 0.6, s * 0.14, wallH * 0.6, s * 0.05);
        ctx.fillStyle = '#3C2A2D';
        ctx.fill();
      } else {
        drawWindowRect(ctx, x, wallTop + wallH * 0.34, s * 0.07, wallH * 0.2, { glow: lightK * 0.8, core: lightK * 0.7 });
      }
    }
  }

  // 8 · 屋脚积雪与暖光
  ctx.save();
  const fb = ctx.createLinearGradient(0, baseY - s * 0.12, 0, baseY + s * 0.2);
  fb.addColorStop(0, css([214, 232, 246], 0.88));
  fb.addColorStop(0.45, css([142, 176, 208], 0.68));
  fb.addColorStop(1, css([84, 116, 158], 0));
  ctx.fillStyle = fb;
  const bankW = c.style === 'B' ? s * 0.92 : s * 0.78;
  ctx.beginPath();
  ctx.moveTo(x - bankW, baseY + s * 0.075);
  ctx.quadraticCurveTo(x - bankW * 0.52, baseY - s * 0.135, x - bankW * 0.06, baseY - s * 0.065);
  ctx.quadraticCurveTo(x + bankW * 0.48, baseY - s * 0.13, x + bankW, baseY + s * 0.075);
  ctx.quadraticCurveTo(x, baseY + s * 0.215, x - bankW, baseY + s * 0.075);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  softGlow(ctx, x, baseY - wallH * 0.44, s * 0.98, s * 0.78, [255, 184, 96], 0.15 * lightK);
  softGlow(ctx, x + s * 0.04, baseY + s * 0.06, s * 0.82, s * 0.22, [255, 190, 110], 0.28 * lightK);
  ctx.restore();

  if (c.smoke && stack) {
    drawSmoke(ctx, stack.cx, stack.top - s * 0.04, s, rng, 0.72 * (c.dim == null ? 1 : c.dim) * (0.65 + 0.35 * glow));
  }
}

function drawChurch(ctx, W, H, ch, px) {
  const x = ch.x * W, baseY = ch.y * H, s = ch.s * H;
  const dim = ch.dim == null ? 1 : ch.dim;
  // 大范围温柔光晕
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  softGlow(ctx, x, baseY - s * 2.0, s * 5.2, s * 4.4, [255, 170, 88], 0.14 * dim);
  softGlow(ctx, x + s * 0.1, baseY + s * 0.12, s * 4.4, s * 1.0, [255, 170, 88], 0.2 * dim);
  ctx.restore();

  if (ch.nave !== 'none') {
  const dirNave = ch.nave === 'right' ? 1 : -1;
  // ── 中殿（侧面屋）──
  const nw = s * 2.35, nh = s * 1.36;
  const nx = x + dirNave * (s * 0.62 + nw * 0.44);
  const nHw = nw * 0.5;
  const nWallTop = baseY - nh;
  const ng = ctx.createLinearGradient(0, nWallTop, 0, baseY);
  ng.addColorStop(0, css([80, 61, 58]));
  ng.addColorStop(0.55, css([53, 42, 48]));
  ng.addColorStop(1, css([27, 25, 39]));
  ctx.fillStyle = ng;
  ctx.fillRect(nx - nHw, nWallTop, nw, nh);
  ctx.fillStyle = 'rgba(18, 14, 24, 0.36)';
  ctx.fillRect(nx - nHw, nWallTop, nw, s * 0.08);
  ctx.fillRect(nx - nHw, baseY - nh * 0.15, nw, nh * 0.15);
  // 中殿雪屋顶（脊线在上、檐口在下）
  const ridge = nWallTop - s * 0.95, eave = nWallTop + s * 0.04, ov = s * 0.16;
  ctx.beginPath();
  ctx.moveTo(nx - nHw * 0.68, ridge + s * 0.03);
  ctx.quadraticCurveTo(nx, ridge - s * 0.05, nx + nHw * 0.68, ridge + s * 0.03);
  ctx.lineTo(nx + nHw + ov, eave + s * 0.03);
  ctx.quadraticCurveTo(nx + nHw + ov * 1.08, eave + s * 0.15, nx + nHw + ov * 0.5, eave + s * 0.16);
  ctx.lineTo(nx - nHw - ov * 0.5, eave + s * 0.16);
  ctx.quadraticCurveTo(nx - nHw - ov * 1.08, eave + s * 0.15, nx - nHw - ov, eave + s * 0.03);
  ctx.closePath();
  const nrg = ctx.createLinearGradient(0, ridge - s * 0.04, 0, eave + s * 0.17);
  nrg.addColorStop(0, css([204, 222, 238]));
  nrg.addColorStop(0.5, css([140, 166, 196]));
  nrg.addColorStop(1, css([86, 114, 152]));
  ctx.fillStyle = nrg;
  ctx.fill();
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(238, 246, 255, 0.44)';
  ctx.lineWidth = Math.max(0.8, s * 0.075);
  ctx.beginPath();
  ctx.moveTo(nx - nHw * 0.6, ridge + s * 0.035);
  ctx.quadraticCurveTo(nx, ridge - s * 0.035, nx + nHw * 0.6, ridge + s * 0.035);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(58, 84, 124, 0.22)';
  ctx.lineWidth = Math.max(0.7, s * 0.07);
  ctx.beginPath();
  ctx.moveTo(nx - nHw * 0.42, ridge + s * 0.35);
  ctx.quadraticCurveTo(nx + nHw * 0.12, ridge + s * 0.24, nx + nHw * 0.5, ridge + s * 0.42);
  ctx.stroke();
  ctx.restore();
  // 中殿拱窗
  for (const k of [-0.34, 0.34]) {
    drawArchedWindow(ctx, nx + nHw * k * 1.05, nWallTop + nh * 0.5, s * 0.36, s * 0.8, { glow: 0.86 * dim });
  }
  }

  // ── 钟塔 ──
  const th = s * 3.05, tw = s;
  const twTop = baseY - th;
  const tg = ctx.createLinearGradient(x - tw * 0.5, 0, x + tw * 0.5, 0);
  tg.addColorStop(0, css([46, 37, 47]));
  tg.addColorStop(0.55, css([82, 62, 58]));
  tg.addColorStop(1, css([52, 39, 48]));
  ctx.fillStyle = tg;
  ctx.fillRect(x - tw * 0.5, twTop, tw, th);
  ctx.fillStyle = 'rgba(238, 164, 98, 0.24)';
  ctx.fillRect(x + tw * 0.5 - s * 0.09, twTop, s * 0.09, th);
  ctx.fillStyle = 'rgba(18, 16, 28, 0.26)';
  ctx.fillRect(x - tw * 0.5, twTop + th * 0.58, tw, s * 0.09);
  ctx.fillRect(x - tw * 0.5, twTop + th * 0.97, tw, s * 0.07);

  // 尖塔（深青蓝板岩 + 雪线）
  const spH = s * 2.42, spBase = twTop + s * 0.06, peakY = spBase - spH;
  const sg = ctx.createLinearGradient(x - tw * 0.8, spBase, x + tw * 0.8, peakY);
  sg.addColorStop(0, css([52, 72, 104]));
  sg.addColorStop(0.6, css([28, 44, 74]));
  sg.addColorStop(1, css([18, 30, 58]));
  ctx.beginPath();
  ctx.moveTo(x, peakY);
  ctx.lineTo(x + tw * 0.84, spBase);
  ctx.quadraticCurveTo(x, spBase + s * 0.14, x - tw * 0.84, spBase);
  ctx.closePath();
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(212, 230, 246, 0.7)';
  ctx.lineWidth = Math.max(0.9, s * 0.085);
  ctx.beginPath();
  ctx.moveTo(x - s * 0.035, peakY + spH * 0.15);
  ctx.quadraticCurveTo(x - tw * 0.27, spBase - spH * 0.32, x - tw * 0.75, spBase - s * 0.035);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 194, 120, 0.34)';
  ctx.lineWidth = Math.max(0.65, s * 0.05);
  ctx.beginPath();
  ctx.moveTo(x + s * 0.04, peakY + spH * 0.2);
  ctx.lineTo(x + tw * 0.68, spBase - s * 0.035);
  ctx.stroke();
  ctx.restore();
  // 塔基一圈积雪
  ctx.strokeStyle = 'rgba(214, 230, 244, 0.78)';
  ctx.lineWidth = Math.max(0.85, s * 0.085);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - tw * 0.8, spBase + s * 0.004);
  ctx.quadraticCurveTo(x, spBase + s * 0.12, x + tw * 0.8, spBase + s * 0.004);
  ctx.stroke();
  // 塔顶金十字 / 风标
  ctx.strokeStyle = 'rgba(255, 220, 154, 0.9)';
  ctx.lineWidth = Math.max(0.85, s * 0.085);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, peakY + s * 0.02);
  ctx.lineTo(x, peakY - s * 0.44);
  ctx.moveTo(x - s * 0.14, peakY - s * 0.28);
  ctx.lineTo(x + s * 0.14, peakY - s * 0.28);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 238, 188, 0.95)';
  ctx.beginPath();
  ctx.arc(x, peakY - s * 0.44, Math.max(0.7, s * 0.075), 0, TAU);
  ctx.fill();

  // 钟楼窗与门
  drawArchedWindow(ctx, x, twTop + s * 0.7, s * 0.44, s * 0.84, { glow: 0.96 * dim });
  drawArchedWindow(ctx, x, twTop + th * 0.63, s * 0.34, s * 0.72, { glow: 0.7 * dim, dim: true });
  roundRectPath(ctx, x - s * 0.22, baseY - s * 0.62, s * 0.44, s * 0.62, s * 0.2);
  ctx.fillStyle = 'rgba(24, 18, 26, 0.88)';
  ctx.fill();
  // 塔脚雪堆
  ctx.save();
  const fg = ctx.createLinearGradient(0, baseY - s * 0.14, 0, baseY + s * 0.2);
  fg.addColorStop(0, css([216, 232, 246], 0.9));
  fg.addColorStop(0.5, css([140, 174, 206], 0.66));
  fg.addColorStop(1, css([84, 116, 158], 0));
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(x - s * 1.45, baseY + s * 0.08);
  ctx.quadraticCurveTo(x - s * 0.8, baseY - s * 0.15, x - s * 0.1, baseY - s * 0.06);
  ctx.quadraticCurveTo(x + s * 0.7, baseY - s * 0.14, x + s * 1.5, baseY + s * 0.08);
  ctx.quadraticCurveTo(x, baseY + s * 0.24, x - s * 1.45, baseY + s * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFarHut(ctx, W, H, h, rng) {
  const x = h.x * W, y = h.y * H, s = h.s * H, g = h.glow == null ? 0.6 : h.glow;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  softGlow(ctx, x, y - s * 0.32, s * 3.0, s * 2.3, [255, 170, 88], 0.22 * g);
  softGlow(ctx, x, y + s * 0.12, s * 3.4, s * 0.8, [255, 168, 86], 0.2 * g);
  ctx.restore();
  // 墙
  ctx.fillStyle = css([27, 27, 42], 0.96);
  ctx.fillRect(x - s * 0.4, y - s * 0.5, s * 0.8, s * 0.5);
  // 雪屋顶
  ctx.beginPath();
  ctx.moveTo(x - s * 0.52, y - s * 0.44);
  ctx.lineTo(x, y - s * 0.98);
  ctx.lineTo(x + s * 0.52, y - s * 0.44);
  ctx.closePath();
  const rg = ctx.createLinearGradient(0, y - s, 0, y - s * 0.4);
  rg.addColorStop(0, css([214, 228, 242]));
  rg.addColorStop(1, css([112, 142, 176]));
  ctx.fillStyle = rg;
  ctx.fill();
  // 暖窗一点
  ctx.fillStyle = 'rgba(255, 216, 145, 0.95)';
  ctx.fillRect(x - s * 0.14, y - s * 0.37, s * 0.28, s * 0.23);
  if (rng() < 0.55) {
    ctx.fillRect(x + s * 0.22, y - s * 0.34, s * 0.14, s * 0.18);
  }
}

// 串灯小径：暖色雪径带 + 两侧交错的小灯与光晕
function drawLanternPath(ctx, W, H, L, path, seed, px) {
  const rng = mulberry32(seed ^ 0xa11ce001);
  const ctrl = path.pts.map((p) => (p.x !== undefined ? [p.x * W, p.y * H] : [p[0] * W, p[1] * H]));
  const smooth = catmullSample(ctrl, 12);
  const cum = [0];
  let total = 0;
  for (let i = 1; i < smooth.length; i++) {
    total += Math.hypot(smooth[i][0] - smooth[i - 1][0], smooth[i][1] - smooth[i - 1][1]);
    cum.push(total);
  }
  if (!(total > 1)) return;
  const at = (d) => {
    d = clamp(d, 0, total);
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= d) lo = mid;
      else hi = mid;
    }
    const seg = cum[hi] - cum[lo] || 1;
    const t = (d - cum[lo]) / seg;
    return [lerp(smooth[lo][0], smooth[hi][0], t), lerp(smooth[lo][1], smooth[hi][1], t)];
  };
  const N = Math.max(18, Math.min(150, Math.round(total / Math.max(3, 5 * px))));
  const samples = [];
  for (let i = 0; i <= N; i++) {
    const d = (i / N) * total;
    const p = at(d);
    const a = at(Math.max(0, d - 3 * px)), b = at(Math.min(total, d + 3 * px));
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    samples.push({ x: p[0], y: p[1], tx, ty, t: i / N });
  }
  const wAt = (t) => lerp(path.width * 0.5 * H, path.width1 * 0.5 * H, t);
  const sideEdge = (s, side, extra) => {
    const w = wAt(s.t) + extra;
    return [s.x + s.ty * w * side, s.y - s.tx * w * side];
  };
  // 前景鹿的轮廓区：串灯与暖光显著退让，只在坡上留一串很轻的小灯
  const zone = path.dimZone ? L.zones[path.dimZone] : null;
  const zoneK = (x, y) => (zone ? 1 - (path.dim == null ? 0.6 : path.dim) * rectSoft(x / W, y / H, zone, 0.02, 0.022) : 1);
  for (const s of samples) s.g = zoneK(s.x, s.y);
  ctx.save();
  // 雪径主体：逐段填充，使进入鹿区后自然变淡，而不是一条等亮的金色烟雾带
  ctx.fillStyle = css([228, 184, 130], path.tint);
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i], b = samples[i + 1];
    const g = (a.g + b.g) * 0.5;
    ctx.globalAlpha = 0.3 + 0.7 * g;
    const l0 = sideEdge(a, 1, 0), l1 = sideEdge(b, 1, 0);
    const r1 = sideEdge(b, -1, 0), r0 = sideEdge(a, -1, 0);
    ctx.beginPath();
    ctx.moveTo(l0[0], l0[1]);
    ctx.lineTo(l1[0], l1[1]);
    ctx.lineTo(r1[0], r1[1]);
    ctx.lineTo(r0[0], r0[1]);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // 两侧雪沿
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    samples.forEach((s, i) => {
      const q = sideEdge(s, side, 0.7 * px);
      if (i === 0) ctx.moveTo(q[0], q[1]);
      else ctx.lineTo(q[0], q[1]);
    });
    ctx.strokeStyle = css([190, 216, 238], 0.14 * (0.7 + 0.3 * path.glow));
    ctx.lineWidth = Math.max(0.8, 1.05 * px);
    ctx.stroke();
  }
  ctx.restore();
  // 路面暖光：逐段按让鹿系数衰减
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = css(pass === 0 ? [255, 168, 88] : [255, 204, 136], path.halo * (pass === 0 ? 1.08 : 0.46));
    ctx.lineWidth = path.width * H * (pass === 0 ? 1.08 : 0.38);
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i], b = samples[i + 1];
      ctx.globalAlpha = (a.g + b.g) * 0.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  // 小灯
  const spacingPx = Math.max(11 * px, path.lantern * H);
  const nL = Math.max(5, Math.round(total / spacingPx));
  for (let k = 0; k < nL; k++) {
    const d = clamp(((k + 0.5) / nL) * total + (rng() - 0.5) * spacingPx * 0.18, 0, total);
    const p = at(d);
    const a = at(Math.max(0, d - 3)), b = at(Math.min(total, d + 3));
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    const t = d / total;
    const side = k % 2 === 0 ? 1 : -1;
    const w = wAt(t) * (0.74 + 0.14 * rng());
    const lx = p[0] + (-ty) * w * side + (rng() - 0.5) * px;
    const ly = p[1] + tx * w * side - (rng() - 0.5) * px * 0.8;
    const g = zoneK(lx, ly);
    const haloK = 0.18 + 0.82 * g;
    const r = lerp(path.dot0 * H, path.dot1 * H, Math.pow(t, 0.8)) * (0.85 + 0.3 * rng()) * (0.66 + 0.34 * g);
    softGlow(ctx, lx, ly, r * 5.8, r * 5.8, [255, 166, 82], 0.28 * (0.6 + 0.4 * path.glow) * haloK);
    softGlow(ctx, lx, ly, r * 2.1, r * 2.1, [255, 222, 160], 0.46 * (0.3 + 0.7 * g));
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.42 + 0.46 * g;
    ctx.fillStyle = 'rgb(255, 238, 198)';
    ctx.beginPath();
    ctx.arc(lx, ly, Math.max(0.7, r * (0.52 + 0.12 * g)), 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (g > 0.72 && r > 1.5 && t < 0.8) {
      ctx.strokeStyle = 'rgba(22, 20, 32, 0.72)';
      ctx.lineWidth = Math.max(0.65, r * 0.26);
      ctx.beginPath();
      ctx.moveTo(lx, ly + r * 0.45);
      ctx.lineTo(lx - tx * 0.3, ly + r * 2.15);
      ctx.stroke();
    }
    // 路面/雪面的一点反光
    ctx.globalCompositeOperation = 'lighter';
    softGlow(ctx, p[0] + (rng() - 0.5) * w * 0.6, p[1] + (rng() - 0.5) * w * 0.5 + r * 0.5, r * 1.9, r * 1.1, [255, 196, 120], 0.2 * g * g);
  }
  ctx.restore();
  ctx.restore();
}

// 村灯在雪坡上的小块柔光：全部避开前景鹿（stag / doe / fawn）的净空
function drawWarmPools(ctx, W, H, L, seed) {
  const rng = mulberry32(seed ^ 0x0e11a6e5);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const pools = L.tall ? [
    [0.744, 0.606, 0.050, 0.014, [255, 152, 68], 0.13],
    [0.808, 0.613, 0.050, 0.016, [255, 150, 68], 0.13],
    [0.858, 0.606, 0.048, 0.014, [255, 158, 74], 0.125],
    [0.166, 0.607, 0.036, 0.014, [255, 164, 82], 0.065],
    [0.086, 0.607, 0.036, 0.014, [255, 158, 74], 0.08],
  ] : [
    [0.868, 0.625, 0.032, 0.016, [255, 150, 66], 0.12],
    [0.912, 0.614, 0.038, 0.016, [255, 156, 72], 0.115],
    [0.722, 0.652, 0.030, 0.016, [255, 150, 68], 0.09],
    [0.857, 0.660, 0.022, 0.018, [255, 146, 62], 0.06],
    [0.905, 0.667, 0.032, 0.020, [255, 148, 66], 0.055],
    [0.952, 0.676, 0.024, 0.016, [255, 152, 70], 0.048],
  ];
  for (const p of pools) {
    const fade = deerFade(L, p[0], p[1], 0.74);
    softGlow(ctx, p[0] * W, p[1] * H, p[2] * W * (0.94 + 0.12 * rng()), p[3] * H * (0.92 + 0.16 * rng()), p[4], p[5] * fade);
  }
  ctx.restore();
}

// 雪线附近的小冷杉丛（暗色、清晰，中心树湾留白）
function drawSnowlineClusters(ctx, W, H, L, q, seed, px) {
  const rng = mulberry32(seed ^ 0x51f15e01);
  const tall = L.tall;
  const clumps = tall ? [
    { x: 0.024, dy: 0.010, h0: 0.046, h1: 0.076, n: 3, sp: 0.018, tone: 0.9 },
    { x: 0.142, dy: 0.006, h0: 0.036, h1: 0.062, n: 4, sp: 0.026, tone: 0.85 },
    { x: 0.198, dy: 0.008, h0: 0.028, h1: 0.052, n: 3, sp: 0.02, tone: 0.8 },
    { x: 0.268, dy: 0.008, h0: 0.025, h1: 0.044, n: 3, sp: 0.016, tone: 0.74 },
    { x: 0.333, dy: 0.006, h0: 0.02, h1: 0.035, n: 2, sp: 0.012, tone: 0.62 },
    { x: 0.648, dy: 0.006, h0: 0.02, h1: 0.032, n: 2, sp: 0.014, tone: 0.6 },
    { x: 0.716, dy: 0.006, h0: 0.024, h1: 0.04, n: 3, sp: 0.018, tone: 0.72 },
    { x: 0.964, dy: 0.014, h0: 0.03, h1: 0.05, n: 4, sp: 0.016, tone: 0.88 },
  ] : [
    { x: 0.022, dy: 0.010, h0: 0.034, h1: 0.058, n: 3, sp: 0.022, tone: 0.86 },
    { x: 0.265, dy: 0.008, h0: 0.032, h1: 0.054, n: 4, sp: 0.03, tone: 0.82 },
    { x: 0.345, dy: 0.006, h0: 0.024, h1: 0.04, n: 3, sp: 0.018, tone: 0.7 },
    { x: 0.640, dy: 0.004, h0: 0.016, h1: 0.025, n: 3, sp: 0.018, tone: 0.56 },
    { x: 0.664, dy: 0.004, h0: 0.022, h1: 0.036, n: 3, sp: 0.02, tone: 0.7 },
    { x: 0.737, dy: 0.006, h0: 0.022, h1: 0.038, n: 3, sp: 0.008, tone: 0.78 },
    { x: 0.955, dy: 0.012, h0: 0.028, h1: 0.05, n: 4, sp: 0.02, tone: 0.86 },
    { x: 0.992, dy: 0.026, h0: 0.032, h1: 0.052, n: 2, sp: 0.012, tone: 0.88 },
  ];
  const trees = [];
  for (const cl of clumps) {
    const n = Math.max(1, Math.round(cl.n * (0.7 + 0.3 * q.forestNear)));
    for (let j = 0; j < n; j++) {
      const u = clamp(cl.x + (rng() * 2 - 1) * cl.sp, 0.004, 0.996);
      if (!tall && u > 0.392 && u < 0.625) continue;
      const base = L.snowTop(u) + cl.dy + (rng() - 0.5) * 0.007;
      if (chaletOverlap(L, u, base)) continue;
      const h = lerp(cl.h0, cl.h1, Math.pow(rng(), 1.15)) * (0.74 + 0.26 * q.forestNear);
      const wr = (tall ? 0.165 : 0.195) + rng() * (tall ? 0.045 : 0.065);
      const tone = clamp(cl.tone - 0.25 + rng() * 0.2, 0.25, 1);
      const tiers = 4 + (rng() < 0.55 ? 1 : 0) + (rng() < 0.28 ? 1 : 0);
      const leanF = (rng() - 0.5) * 0.05;
      trees.push({ u, base, h, wr, tone, tiers: Math.round(tiers * (0.74 + 0.26 * q.forestNear)) || 4, leanF });
    }
  }
  trees.sort((a, b) => a.base - b.base);
  for (const t of trees) {
    const hpx = t.h * H;
    const top = [Math.round(lerp(10, 21, t.tone)), Math.round(lerp(34, 54, t.tone)), Math.round(lerp(46, 70, t.tone))];
    const bot = [Math.round(lerp(4, 7, t.tone)), Math.round(lerp(19, 26, t.tone)), Math.round(lerp(31, 42, t.tone))];
    drawSpruce(ctx, t.u * W, t.base * H, hpx, {
      halfW: hpx * t.wr, tiers: t.tiers, rng, top, mid: [Math.round(lerp(7, 14, t.tone)), Math.round(lerp(26, 40, t.tone)), Math.round(lerp(38, 55, t.tone))], bottom: bot,
      snow: 0.26 + 0.2 * rng(), snowRgb: [142, 180, 208], snowSide: rng() < 0.62 ? 1 : -1, lean: t.leanF * hpx, px,
    });
  }
}

// 前景画框冷杉（极暗墨绿蓝，只压在左右边缘）
function drawNearForest(ctx, W, H, L, seed, px) {
  const rng = mulberry32(seed ^ 0x7ea4f001);
  const tall = L.tall;
  const specs = tall ? [
    { x: 0.016, y: 0.654, h: 0.092, wr: 0.15, tiers: 8 },
    { x: 0.040, y: 0.641, h: 0.05, wr: 0.195, tiers: 6 },
    { x: 0.986, y: 0.66, h: 0.094, wr: 0.15, tiers: 8 },
    { x: 0.966, y: 0.641, h: 0.042, wr: 0.19, tiers: 5 },
  ] : [
    { x: 0.012, y: 0.744, h: 0.142, wr: 0.15, tiers: 8 },
    { x: 0.036, y: 0.73, h: 0.084, wr: 0.185, tiers: 6 },
    { x: 0.982, y: 0.762, h: 0.156, wr: 0.142, tiers: 8 },
    { x: 0.958, y: 0.744, h: 0.074, wr: 0.18, tiers: 6 },
  ];
  for (const sp of specs) {
    const hpx = sp.h * H;
    drawSpruce(ctx, sp.x * W, sp.y * H, hpx, {
      halfW: hpx * sp.wr, tiers: sp.tiers, rng,
      top: [13, 40, 52], mid: [8, 29, 41], bottom: [3, 17, 28], trunk: [6, 18, 27],
      snow: 0.34, snowRgb: [132, 172, 202], snowSide: rng() < 0.5 ? 1 : -1, lean: (rng() - 0.5) * 0.03 * hpx, px,
    });
  }
}

function drawMist(ctx, W, H, L, seed, layer) {
  const sets = L.tall ? {
    far: [[0.12, 0.547, 0.16, 0.012, [88, 136, 164], 0.12], [0.5, 0.562, 0.2, 0.012, [72, 120, 150], 0.09], [0.85, 0.548, 0.18, 0.012, [96, 148, 176], 0.12]],
    mid: [[0.16, 0.584, 0.17, 0.01, [88, 132, 160], 0.1], [0.5, 0.6, 0.18, 0.009, [64, 108, 140], 0.08], [0.84, 0.578, 0.13, 0.01, [104, 150, 176], 0.11]],
    valley: [[0.16, 0.597, 0.16, 0.01, [104, 152, 178], 0.11], [0.45, 0.602, 0.2, 0.009, [94, 142, 170], 0.11], [0.76, 0.598, 0.15, 0.01, [104, 150, 176], 0.1], [0.92, 0.594, 0.1, 0.011, [140, 168, 186], 0.085]],
  } : {
    far: [[0.16, 0.565, 0.24, 0.016, [84, 132, 162], 0.12], [0.5, 0.578, 0.25, 0.014, [74, 122, 152], 0.09], [0.83, 0.558, 0.23, 0.016, [96, 148, 176], 0.12], [0.95, 0.582, 0.1, 0.012, [110, 158, 184], 0.1]],
    mid: [[0.2, 0.604, 0.22, 0.014, [92, 136, 164], 0.1], [0.45, 0.624, 0.22, 0.012, [64, 108, 140], 0.08], [0.72, 0.605, 0.16, 0.014, [82, 126, 156], 0.09], [0.9, 0.598, 0.14, 0.013, [104, 150, 176], 0.1]],
    valley: [[0.18, 0.682, 0.2, 0.018, [104, 152, 178], 0.105], [0.42, 0.692, 0.22, 0.014, [94, 142, 170], 0.11], [0.62, 0.69, 0.18, 0.016, [88, 140, 168], 0.105], [0.78, 0.674, 0.16, 0.02, [126, 162, 184], 0.09], [0.94, 0.674, 0.12, 0.018, [140, 166, 180], 0.075]],
  };
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const b of sets[layer]) softGlow(ctx, b[0] * W, b[1] * H, b[2] * W, b[3] * H, b[4], b[5]);
  ctx.restore();
}

// 林间远处的一点暖灯（藏在树线里的未画出的邻居）
function drawWoodlandLights(ctx, W, H, L, seed, px) {
  const rng = mulberry32(seed ^ 0xf1e1d00d);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = L.tall ? 9 : 17;
  for (let i = 0; i < n; i++) {
    const u = L.tall ? 0.675 + rng() * 0.3 : 0.705 + rng() * 0.285;
    const v = L.tall ? 0.552 + rng() * 0.03 : 0.565 + rng() * 0.052;
    if (deerKeepOut(L, u, v, 0.012) > 0.02) continue;
    const r = (0.85 + rng() * 0.8) * px * 1.1;
    const a = (0.22 + rng() * 0.4) * (L.tall ? 0.72 : 1);
    softGlow(ctx, u * W, v * H, r * 5.5, r * 5.5, [255, 172, 88], a * 0.55);
    ctx.fillStyle = `rgba(255, 228, 166, ${_a4(Math.min(1, a * 1.3))})`;
    ctx.beginPath();
    ctx.arc(u * W, v * H, r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// 7 · 收束调色：标题区 / 树湾 / 倒计时压暗，暗角与纸面颗粒
// ─────────────────────────────────────────────────────────────
function drawGrade(ctx, W, H, L, q, seed, px) {
  const rng = mulberry32(seed ^ 0x70f3a1c7);
  const tall = L.tall;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  // 底部工具栏方向的墨色沉降
  const bot = ctx.createLinearGradient(0, H * (tall ? 0.79 : 0.875), 0, H);
  bot.addColorStop(0, 'rgba(3, 6, 15, 0)');
  bot.addColorStop(tall ? 0.42 : 0.55, tall ? 'rgba(3, 6, 15, 0.28)' : 'rgba(3, 6, 15, 0.22)');
  bot.addColorStop(1, tall ? 'rgba(2, 5, 12, 0.76)' : 'rgba(2, 5, 12, 0.64)');
  ctx.fillStyle = bot;
  ctx.fillRect(0, H * (tall ? 0.79 : 0.875), W, H * (tall ? 0.21 : 0.125));

  if (tall) {
    softGlow(ctx, 0.42 * W, 0.925 * H, 0.7 * W, 0.14 * H, [3, 6, 16], 0.62);
    softGlow(ctx, 0.06 * W, 0.905 * H, 0.36 * W, 0.14 * H, [3, 6, 16], 0.5);
    softGlow(ctx, 0.5 * W, 0.86 * H, 0.56 * W, 0.075 * H, [3, 6, 16], 0.24);
    softGlow(ctx, 0.06 * W, 0.86 * H, 0.3 * W, 0.06 * H, [3, 6, 16], 0.22);
  } else {
    softGlow(ctx, 0.085 * W, 0.84 * H, 0.5 * W, 0.3 * H, [3, 6, 16], 0.8);
    softGlow(ctx, 0.075 * W, 0.67 * H, 0.38 * W, 0.18 * H, [3, 6, 16], 0.5);
    softGlow(ctx, 0.26 * W, 0.965 * H, 0.55 * W, 0.16 * H, [3, 6, 16], 0.4);
  }
  // 中央树湾：多一口气的深墨，让树灯更亮
  softGlow(ctx, (tall ? 0.5 : 0.54) * W, 0.43 * H, (tall ? 0.3 : 0.205) * W, (tall ? 0.26 : 0.32) * H, [3, 7, 19], tall ? 0.16 : 0.24);
  // 顶部状态栏与右上倒计时
  softGlow(ctx, 0.5 * W, 0.012 * H, 0.58 * W, 0.075 * H, [3, 6, 18], 0.45);
  softGlow(ctx, (tall ? 0.82 : 0.905) * W, 0.055 * H, (tall ? 0.22 : 0.16) * W, 0.065 * H, [3, 6, 18], 0.28);
  const top = ctx.createLinearGradient(0, 0, 0, H * (tall ? 0.11 : 0.09));
  top.addColorStop(0, 'rgba(2, 5, 14, 0.42)');
  top.addColorStop(1, 'rgba(2, 5, 14, 0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, H * (tall ? 0.11 : 0.09));
  // 镜头暗角
  const cx = 0.53 * W, cy = 0.46 * H;
  const inner = Math.min(W, H) * 0.36;
  const outer = Math.hypot(W * 0.62, H * 0.62);
  const vg = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
  vg.addColorStop(0, 'rgba(2, 5, 12, 0)');
  vg.addColorStop(0.62, 'rgba(2, 5, 12, 0.1)');
  vg.addColorStop(0.85, 'rgba(2, 5, 12, 0.34)');
  vg.addColorStop(1, 'rgba(1, 3, 9, 0.62)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // 纸面颗粒：避免大片渐变断层，也不给标题区添噪
  ctx.save();
  const grainK = q.grain;
  const areaK = Math.pow(clamp((W * H) / (1440 * 900), 0.2, 3.2), 0.72);
  const lightN = Math.round(4000 * grainK * areaK);
  for (let i = 0; i < lightN; i++) {
    const x = rng() * W, y = rng() * H;
    const qw = layoutQuietWeight(L, x / W, y / H);
    ctx.fillStyle = rng() < 0.26 ? 'rgba(206,226,250,1)' : 'rgba(255,255,255,1)';
    ctx.globalAlpha = (0.01 + rng() * 0.02) * (0.35 + 0.65 * qw);
    const s = rng() < 0.86 ? 1 : 1.6;
    ctx.fillRect(x, y, s, s);
  }
  const darkN = Math.round(1400 * grainK * areaK);
  for (let i = 0; i < darkN; i++) {
    ctx.fillStyle = 'rgba(2, 5, 12, 1)';
    ctx.globalAlpha = 0.018 + rng() * 0.032;
    ctx.fillRect(rng() * W, rng() * H, 1, 1);
  }
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// paintValleyBackdrop — 公开 API（Canvas2D only）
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
  // 极端长宽比只限制低分辨率光场的分配（最终仍平滑放大铺满整张画布）
  const fieldAspect = clamp(aspect, 0.25, 3.6);
  const doc = canvas.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) throw new Error('paintValleyBackdrop: unable to create offscreen canvases');
  const curtains = L.curtains;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#060a18';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1 · 夜空底色 + 精炼银河
  {
    const fw = Math.max(96, Math.round(Math.sqrt(q.skyPixels * fieldAspect)));
    const fh = Math.max(96, Math.round(fw / fieldAspect));
    ctx.drawImage(buildSkyField(doc, fw, fh, L, seed), 0, 0, W, H);
  }

  // 2 · 静态极光薄绸（低分辨率加法光场）
  {
    const aw = Math.max(96, Math.round(Math.sqrt(q.auroraPixels * fieldAspect)));
    const ah = Math.max(96, Math.round(aw / fieldAspect));
    const field = buildAuroraField(doc, aw, ah, L, seed, curtains);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(field, 0, 0, W, H);
    ctx.restore();
  }

  // 3 · 极光细丝 / 星云光斑 / 星空
  drawNebulaKnots(ctx, W, H, L, q, seed);
  drawAuroraDetails(ctx, W, H, L, q, seed, curtains, px);
  drawStars(ctx, W, H, L, q, seed, px);

  // 4 · 圆润远山 → 雾带 → 远林线丘
  drawFarRidge(ctx, W, H, L, seed, px);
  drawMist(ctx, W, H, L, seed, 'far');
  drawFarHill(ctx, W, H, L, q, seed, px);
  drawMist(ctx, W, H, L, seed, 'mid');

  // 5 · 左林丘 + 右灯村山坡（先铺地形、林线、背景冷杉）
  drawLeftHill(ctx, W, H, L, q, seed, px);
  drawRightHill(ctx, W, H, L, q, seed, px);

  // 6 · 雪原底色（低分辨率起伏光场，盖住山脚形成雪线）
  {
    const sw = Math.max(120, Math.round(Math.sqrt(q.snowPixels * fieldAspect)));
    const sh = Math.max(120, Math.round(sw / fieldAspect));
    ctx.drawImage(buildSnowField(doc, sw, sh, L, seed), 0, 0, W, H);
  }
  drawMist(ctx, W, H, L, seed, 'valley');

  // 7 · 雪面起伏、风吹雪纹、雪晶
  drawSnowDetails(ctx, W, H, L, q, seed, px);

  // 8 · 村灯在雪坡与舞台上的暖光底，以及藏在林间的远处小灯
  drawWarmPools(ctx, W, H, L, seed);
  drawWoodlandLights(ctx, W, H, L, seed, px);

  // 9 · 雪线近景冷杉丛（在木屋与小径之后铺好两侧林带）
  drawSnowlineClusters(ctx, W, H, L, q, seed, px);

  // 10 · 雪谷灯村：远村剪影 → 教堂 → 雪顶木屋（按基线由远到近）
  for (const h of L.farHuts) drawFarHut(ctx, W, H, h, mulberry32(seed ^ 0xfaf00001));
  drawChurch(ctx, W, H, L.church, px);
  const chaletRng = mulberry32(seed ^ 0xc4a1e701);
  for (const c of L.chalets.slice().sort((a, b) => a.y - b.y)) drawChalet(ctx, W, H, c, px, chaletRng);

  // 11 · 蜿蜒灯火小径
  for (const path of L.paths) drawLanternPath(ctx, W, H, L, path, seed ^ 0x51a7e001, px);

  // 12 · 前景画框冷杉 + 轻微前景暖色浮光
  drawNearForest(ctx, W, H, L, seed, px);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  if (!L.tall) softGlow(ctx, 0.985 * W, 0.69 * H, 0.035 * W, 0.04 * H, [255, 186, 116], 0.08);
  ctx.restore();

  // 13 · 最终调色与纸面颗粒
  drawGrade(ctx, W, H, L, q, seed, px);

  ctx.restore();
  return canvas;
}

// ─────────────────────────────────────────────────────────────
// 8 · 动态极光光幕（Three.js ShaderMaterial）
//   把静态薄绸的 hem 曲线做傅里叶拟合后烘进 GLSL，使动态光与静态画
//   对齐成同一组会流动的绸带，而不是再随机铺一层霓虹。
// ─────────────────────────────────────────────────────────────
export function fourierFit(fn, K = 5, samples = 96) {
  const n = 1 + 2 * K;
  const A = new Float64Array(n * n);
  const b = new Float64Array(n);
  const basis = new Float64Array(n);
  for (let s = 0; s < samples; s++) {
    const u = (s + 0.5) / samples;
    basis[0] = 1;
    for (let k = 1; k <= K; k++) {
      basis[2 * k - 1] = Math.sin(TAU * k * u);
      basis[2 * k] = Math.cos(TAU * k * u);
    }
    const y = fn(u);
    for (let i = 0; i < n; i++) {
      b[i] += basis[i] * y;
      for (let j = 0; j < n; j++) A[i * n + j] += basis[i] * basis[j];
    }
  }
  // 高斯消元（带部分主元）
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r * n + col]) > Math.abs(A[piv * n + col])) piv = r;
    if (piv !== col) {
      for (let j = 0; j < n; j++) {
        const tmp = A[col * n + j]; A[col * n + j] = A[piv * n + j]; A[piv * n + j] = tmp;
      }
      const tb = b[col]; b[col] = b[piv]; b[piv] = tb;
    }
    const d = A[col * n + col] || 1e-12;
    for (let j = col; j < n; j++) A[col * n + j] /= d;
    b[col] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r * n + col];
      if (!f) continue;
      for (let j = col; j < n; j++) A[r * n + j] -= f * A[col * n + j];
      b[r] -= f * b[col];
    }
  }
  return Array.from(b);
}

function fourierExprGLSL(coeffs) {
  let s = '';
  for (let i = 0; i < coeffs.length; i++) {
    const c = coeffs[i];
    let term;
    if (i === 0) term = `${c < 0 ? '-' : ''}${Math.abs(c).toFixed(6)}`;
    else {
      const k = Math.ceil(i / 2);
      const fn = i % 2 === 1 ? 'sin' : 'cos';
      term = `${c < 0 ? ' - ' : ' + '}${Math.abs(c).toFixed(6)} * ${fn}(x * ${(TAU * k).toFixed(6)})`;
    }
    s += term;
  }
  return s;
}

function buildHemGLSL(name, wideCurtain, tallCurtain, K = 7) {
  const cw = fourierFit(wideCurtain.hem, K);
  const ct = fourierFit(tallCurtain.hem, K);
  return `float ${name}(float x, float tallV) {\n  float wide = ${fourierExprGLSL(cw)};\n  float tall = ${fourierExprGLSL(ct)};\n  return mix(wide, tall, tallV);\n}\n`;
}

const AURORA_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

function buildAuroraFragment() {
  const Lw = buildLayout(1.6);
  const Lt = buildLayout(0.5);
  const byName = (L, name) => L.curtains.find((c) => c.name === name);
  const hems = buildHemGLSL('hemMain', byName(Lw, 'main'), byName(Lt, 'main'))
    + buildHemGLSL('hemVeil', byName(Lw, 'veil'), byName(Lt, 'veil'))
    + buildHemGLSL('hemViolet', byName(Lw, 'violet'), byName(Lt, 'violet'));
  return `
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

// 无 sin 哈希，稳定跨驱动；uSeed 只做很小的相位扰动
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

// 与静态画面同一条下缘曲线（傅里叶拟合）
${hems}

float strands(vec2 p, float flow, float freq, float seed) {
  float warp = fbm(vec2(p.x * 2.3 + seed * 3.1 + flow * 1.7, p.y * 1.45 - flow * 0.8 + seed)) - 0.5;
  float bend = 0.014 * sin(p.y * 10.0 + p.x * 6.0 + flow * 2.2 + seed * 7.0);
  float x = (p.x + bend + warp * 0.07) * freq + seed * 11.3 + flow * 3.0;
  float y = p.y * 1.15 + seed * 2.7 - flow * 0.45;
  return fbm(vec2(x, y));
}

float gauss(float x, float c, float w) {
  float d = (x - c) / w;
  return exp(-d * d);
}

float envMain(float x, float tallV) {
  float edge = smoothstep(-0.045, 0.045, x) * (1.0 - smoothstep(0.955, 1.045, x));
  float w = 0.24 + 0.86 * gauss(x, 0.16, 0.115) + 0.80 * gauss(x, 0.78, 0.135) + 0.25 * gauss(x, 0.47, 0.09);
  float t = 0.22 + 0.88 * gauss(x, 0.105, 0.085) + 0.84 * gauss(x, 0.87, 0.10) + 0.28 * gauss(x, 0.49, 0.08);
  return clamp(mix(w, t, tallV), 0.0, 1.0) * edge;
}

float envVeil(float x, float tallV) {
  float edge = smoothstep(-0.045, 0.045, x) * (1.0 - smoothstep(0.955, 1.045, x));
  float w = 0.16 + 0.74 * gauss(x, 0.105, 0.09) + 0.86 * gauss(x, 0.765, 0.13) + 0.25 * gauss(x, 0.44, 0.08);
  float t = 0.12 + 0.78 * gauss(x, 0.13, 0.075) + 0.80 * gauss(x, 0.83, 0.085) + 0.22 * gauss(x, 0.45, 0.07);
  return clamp(mix(w, t, tallV), 0.0, 1.0) * edge;
}

float envViolet(float x, float tallV) {
  float edge = smoothstep(-0.045, 0.045, x) * (1.0 - smoothstep(0.955, 1.045, x));
  float w = 0.72 * gauss(x, 0.625, 0.07) + 0.36 * gauss(x, 0.905, 0.055);
  float t = 0.66 * gauss(x, 0.20, 0.062) + 0.60 * gauss(x, 0.70, 0.065);
  return clamp(mix(w, t, tallV), 0.0, 1.0) * edge;
}

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  float aspect = max(uAspect, 0.2);
  float tallV = 1.0 - smoothstep(0.82, 1.08, aspect);
  float gal = clamp(uGalaxy, 0.0, 1.0);
  float t = uTime;
  float flow = t * 0.046;
  float gx = p.x;
  float gy = p.y;

  float w1 = fbm(vec2(p.x * 2.4 + 3.7 + flow * 0.35, p.y * 2.0 + 1.2 - flow * 0.22));
  float s1 = strands(vec2(gx, gy), flow, mix(14.0, 12.5, tallV), 0.31);
  float s2 = s1;
#if AURORA_FINE
  s2 = strands(vec2(gx, gy), -flow * 0.72 + 0.4, 24.0, 0.73);
#endif
  float fine = vnoise(vec2(gx * 76.0 + flow * 4.0, gy * 3.2 + 1.7));
  float fine2 = vnoise(vec2(gx * 136.0 - flow * 3.0 + 5.1, gy * 4.1 + 6.3));
  float fiber = clamp(smoothstep(0.34, 0.72, s1) * (0.60 + 0.55 * fine) + 0.30 * smoothstep(0.45, 0.84, s2) + 0.14 * (fine2 - 0.5), 0.0, 1.0);
  float fiberCore = fiber * fiber;

  vec3 cTurq   = vec3(0.065, 0.74, 0.46);
  vec3 cAqua   = vec3(0.075, 0.56, 0.68);
  vec3 cTeal   = vec3(0.045, 0.46, 0.52);
  vec3 cIce    = vec3(0.16, 0.50, 0.90);
  vec3 cViolet = vec3(0.42, 0.26, 0.92);
  vec3 cRose   = vec3(0.82, 0.30, 0.56);
  vec3 cMint   = vec3(0.13, 0.67, 0.60);
  vec3 accum = vec3(0.0);
  float widen = gal * 0.72;

  // 1 · 主青绿薄绸
  {
    float env = envMain(gx, tallV);
    env *= 0.80 + 0.20 * sin(gx * 17.0 + 0.7 + t * 0.05);
    env = mix(env, pow(max(env, 0.0001), 0.55), widen);
    float hem = hemMain(gx, tallV) + 0.0055 * sin(t * 0.15 + gx * 5.4) + 0.0025 * sin(t * 0.09 + gx * 11.7 + 1.0);
    float d = hem - gy;
    if (env > 0.003 && d > -0.06 && d < 0.42) {
      float body = smoothstep(-0.004, 0.006, d) * exp(-max(d, 0.0) * (mix(14.5, 12.5, tallV) + 1.6 * w1)) * env;
      float hemLine = exp(-abs(d) / 0.0068) * env * (0.45 + 0.55 * smoothstep(0.28, 0.74, s1));
      float below = (1.0 - smoothstep(-0.005, 0.003, d)) * exp(-max(-d, 0.0) * 34.0) * env * 0.42;
      vec3 base = mix(cTurq, mix(cTeal, cAqua, 0.55), smoothstep(0.0, 0.14, d));
      base = mix(base, cViolet, smoothstep(0.12, 0.30, d) * 0.22);
      vec3 galc = mix(cRose, cViolet, smoothstep(0.0, 0.055, d));
      galc = mix(galc, mix(cAqua, cMint, 0.5), smoothstep(0.05, 0.25, d) * 0.70);
      vec3 col = mix(base, galc, gal * 0.82);
      float profile = body * (0.16 + 0.86 * fiber + 0.24 * fiberCore) + hemLine * 0.40 + below * 0.42;
      accum += col * profile * (1.0 + 0.24 * gal);
    }
  }

  // 2 · 上方青蓝薄纱
  {
    float env = envVeil(gx, tallV);
    env *= 0.80 + 0.20 * sin(gx * 13.0 + 2.1 + t * 0.04);
    env = mix(env, pow(max(env, 0.0001), 0.56), widen);
    float hem = hemVeil(gx, tallV) + 0.005 * sin(t * 0.13 + gx * 4.8 + 1.4) + 0.002 * sin(t * 0.08 + gx * 10.3);
    float d = hem - gy;
    if (env > 0.003 && d > -0.05 && d < 0.36) {
      float body = smoothstep(-0.0035, 0.0055, d) * exp(-max(d, 0.0) * (mix(16.5, 15.0, tallV) + 1.5 * w1)) * env;
      float hemLine = exp(-abs(d) / 0.0072) * env * (0.42 + 0.58 * smoothstep(0.3, 0.76, s1));
      float below = (1.0 - smoothstep(-0.004, 0.0025, d)) * exp(-max(-d, 0.0) * 36.0) * env * 0.36;
      vec3 base = mix(mix(cTeal, cAqua, 0.70), cIce, smoothstep(0.0, 0.14, d) * 0.74);
      base = mix(base, cMint, smoothstep(0.12, 0.30, d) * 0.26);
      vec3 galc = mix(cViolet, cRose, 0.32);
      galc = mix(galc, cAqua, smoothstep(0.06, 0.26, d) * 0.62);
      vec3 col = mix(base, galc, gal * 0.68);
      float profile = body * (0.15 + 0.86 * fiber + 0.22 * fiberCore) + hemLine * 0.36 + below * 0.36;
      accum += col * profile * 0.52 * (1.0 + 0.22 * gal);
    }
  }

  // 3 · 紫罗兰小束
  {
    float env = envViolet(gx, tallV);
    env *= 0.78 + 0.22 * sin(gx * 21.0 + 0.4 + t * 0.05);
    env = mix(env, pow(max(env, 0.0001), 0.58), widen);
    float hem = hemViolet(gx, tallV) + 0.004 * sin(t * 0.12 + gx * 6.1 + 0.8);
    float d = hem - gy;
    if (env > 0.003 && d > -0.045 && d < 0.3) {
      float body = smoothstep(-0.003, 0.005, d) * exp(-max(d, 0.0) * (18.0 + 1.4 * w1)) * env;
      float hemLine = exp(-abs(d) / 0.007) * env;
      float below = (1.0 - smoothstep(-0.004, 0.0025, d)) * exp(-max(-d, 0.0) * 38.0) * env * 0.3;
      vec3 base = mix(cViolet, cRose, 0.26 + 0.12 * sin(gx * 9.0 + t * 0.08));
      base = mix(base, cIce, smoothstep(0.0, 0.16, d) * 0.42);
      vec3 col = mix(base, mix(cRose, cViolet, 0.5), gal * 0.4);
      float profile = body * (0.18 + 0.84 * fiber + 0.22 * fiberCore) + hemLine * 0.32 + below * 0.3;
      accum += col * profile * 0.36 * (1.0 + 0.2 * gal);
    }
  }

  // 4 · 贴近林线的低回光（很淡，不抢树湾）
  {
    float hem = mix(0.452, 0.410, tallV) + 0.014 * sin(gx * 7.1 + 1.0) + 0.006 * sin(gx * 17.3 + 0.3) + 0.004 * sin(t * 0.1 + gx * 5.0);
    float envW = 0.48 * (gauss(gx, 0.31, 0.13) + 0.6 * gauss(gx, 0.9, 0.085));
    float envT = 0.46 * (0.55 * gauss(gx, 0.2, 0.12) + 0.65 * gauss(gx, 0.9, 0.09));
    float env = mix(envW, envT, tallV);
    env = mix(env, pow(max(env, 0.0001), 0.6), widen);
    float d = hem - gy;
    if (env > 0.003 && d > -0.035 && d < 0.2) {
      float body = smoothstep(-0.003, 0.004, d) * exp(-max(d, 0.0) * 26.0) * env;
      float hemLine = exp(-abs(d) / 0.006) * env;
      vec3 col = mix(mix(cTeal, cMint, 0.5), cViolet, gal * 0.42);
      accum += col * (body * (0.2 + 0.8 * fiber) + hemLine * 0.25) * 0.20 * (1.0 + 0.15 * gal);
    }
  }

  // 5 · 星河模式：只在上方薄薄加一层紫青纱
  if (gal > 0.001) {
    float veilY = mix(0.33, 0.26, tallV);
    float veil = gauss(gy, veilY, mix(0.14, 0.12, tallV)) * smoothstep(0.04, 0.28, gx) * (1.0 - smoothstep(0.84, 1.02, gx));
    veil *= 0.5 + 0.5 * w1 * 2.0;
    vec3 vc = mix(vec3(0.52, 0.25, 0.66), vec3(0.08, 0.52, 0.58), smoothstep(0.16, 0.38, gy));
    accum += vc * max(veil, 0.0) * gal * 0.075;
  }

  // 整体呼吸：幅度克制，动的只是薄绸上的流光
  accum *= (0.9 + 0.1 * sin(t * 0.31 + w1 * 5.0)) * 0.24;

  // 安全遮罩：顶部状态栏 / 倒计时、左下标题区、中央树湾、下方山林
  float topFade = smoothstep(0.028, 0.118, p.y);
  float fadeStart = mix(0.40, 0.295, tallV);
  float fadeEnd = mix(0.54, 0.395, tallV);
  float lowerFade = 1.0 - smoothstep(fadeStart, fadeEnd, p.y + 0.012 * sin(p.x * 6.0 + 1.0));
  float titleMask = (1.0 - smoothstep(0.24, 0.50, p.x)) * smoothstep(0.42, 0.58, p.y);
  float bay = gauss(p.x, 0.54, 0.14) * smoothstep(0.10, 0.24, p.y);
  float countdown = smoothstep(0.72, 0.84, p.x) * (1.0 - smoothstep(0.085, 0.16, p.y));
  float mask = topFade * lowerFade * mix(1.0, 0.04, titleMask);
  mask *= (1.0 - 0.35 * bay) * (1.0 - 0.45 * countdown);
  accum *= mask * clamp(uDim, 0.0, 1.0);

  gl_FragColor = vec4(clamp(accum, 0.0, 4.0), 1.0);
}
`;
}

const AURORA_FRAGMENT = buildAuroraFragment();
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
  const q = normalizeQuality(quality);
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
    // 减少动态：时间近似定格，只留极慢的漂移，不硬切
    state.clock += dt * (reduced ? 0.045 : 1);
    state.hasFirstFrame = true;

    uniforms.uTime.value = state.clock;
    const g = Number(o.galaxy);
    uniforms.uGalaxy.value = Number.isFinite(g) ? clamp(g, 0, 1) : 0;
    const d = o.dim === undefined ? 1 : Number(o.dim);
    uniforms.uDim.value = Number.isFinite(d) ? clamp(d, 0, 1) : 1;

    // 跟随相机：在视线正前方放一张覆盖整个视野的远平面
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
