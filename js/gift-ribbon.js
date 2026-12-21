/**
 * gift-ribbon.js — 星愿来信 v1.2 · 永久环绕的烛金缎面礼带
 * ============================================================================
 * 一条原创的、真正有体积的 3D 缎面彩带：3.4 圈由树梢下方盘绕到树脚上方，
 * 上窄下宽、带轻微扭转与穹顶剖面；烛金/香槟缎面 + 双侧莓红滚边 + 霜蓝星雪
 * 刺绣全部在自写的 ShaderMaterial 里程序化完成（无外部图片/HDR/Canvas 贴图）。
 *
 * 用法（app.js 里由 lead 接入；模块不 import three，也不触碰相机 / DOM）：
 *
 *   import { createGiftRibbon } from "./gift-ribbon.js";
 *   const giftRibbon = createGiftRibbon({ THREE, tree: TREE, quality: activeTierName });
 *   scene.add(giftRibbon.group);
 *
 *   // renderFrame() 中、composer.render() 之前（dim 用与 particleUniforms.uDim 相同的平滑值）：
 *   giftRibbon.update(time, {
 *     intro: ribbonIntro,          // 0..1：【intro ≤ .15 全隐；.15→.92 自上而下生长；.95 起彻底静止】
 *     mix: state.mix,              // 0..1：0→.36 内破碎成金尘消散；回到 0 时逆过程重现
 *     beat: state.beat,            // 0..1.5：轻微流光 + 轻摆
 *     dim: dimNow,                 // 0..1：聚焦时衰减（例如 0.26）
 *   });
 *   // 画质切换（"high" | "balanced" | "low"）：giftRibbon.setQuality(activeTierName);
 *   // 卸载：giftRibbon.dispose();
 *
 * 推荐把入场时间线映射成：intro = clamp((introElapsed - 5.75) / 2.0, 0, 1)
 * （或等价地 clamp((state.intro * 8.4 - 5.75) / 2.0, 0, 1)；exporting 时直接传 1）。
 * 这样彩带在 entrance 的螺旋光带落地（5.75s）时才开始由上往下“织”出来，约 7.59s
 * 全部在位、7.90s 前收尾干净，与 8.4s 的入场片尾自然衔接；直接传 state.intro
 * 也满足约定（.15→.92 完成），只是起始会更早。
 *
 * 遮挡：DoubleSide 材质，但每个片元用「顶点处的径向法线(cosθ,0,sinθ) · 指向相机的
 * 视线」做 0→1 渐变（ribbonFaceAlpha），背向相机的那半圈 α→0；同时叠加
 * gl_FrontFacing 的正面判定（绶带背面 α→0）。depthTest:true / depthWrite:false /
 * NormalBlending；金尘用 AdditiveBlending + depthTest:true / depthWrite:false。
 * renderOrder：缎带 4、金尘 5（比入场光带的 7–15 低，比不透明挂饰/礼盒的 0 高）。
 * 照片在 photoScene 里最后单独 clearDepth 后绘制，与此模块无关，不会被遮挡。
 *
 * 性能：3 档质量的几何、金尘几何、uniform 与材质全部在 create 时一次建好；
 * update(time, opts) 只写标量 uniform 与 group.visible —— 不 new 任何对象、
 * 不调用 Math.random、不重建/重传几何。setQuality 只是换用预先建好的几何引用。
 * dispose() 幂等，会释放 6 个 geometry + 2 个 material 并把 group 从其父节点摘除。
 *
 * 纯数学导出（Node 里可直接单测，不依赖 Three/DOM）：
 *   RIBBON_QUALITY / RIBBON_SPEC / RIBBON_TIMELINE / RIBBON_FACING / RIBBON_PALETTE
 *   ribbonIntroGrow(x) / ribbonIntroGlow(x) / ribbonBreakAmount(mix)
 *   ribbonHeightFraction(u) / ribbonAngle(u) / ribbonTwist(u) / ribbonHalfWidth(u)
 *   ribbonRadialOffset(u) / ribbonConeRadiusAt(v, tree) / ribbonCenterRadiusAt(u, tree)
 *   ribbonPointAt(u, tree, out) / ribbonRadialVisibility(dot) / ribbonFaceAlpha(...)
 * ============================================================================
 */

export const RIBBON_QUALITY = Object.freeze({ high: 520, balanced: 360, low: 220 });

export const RIBBON_SPEC = Object.freeze({
  top: 0.86,            // 顶端：base + H * .86
  bottom: 0.09,         // 底端：base + H * .09
  turns: 3.4,           // 圈数（3.2–3.6）
  coneExp: 0.94,        // R(y) = radius * (1 - v)^0.94
  clearance: 0.18,      // 位于树锥之外 +0.18（再叠一层 ±0.025 的呼吸起伏）
  widthTop: 0.20,       // 带宽：上窄
  widthBottom: 0.30,    // 下宽
  dome: 0.22,           // 截面穹顶（真 3D 隆起，形成缎面宽高光）
  theta0: 0.35,         // 起始方位角
  rows: 5,              // 横向顶点数（-1,-.5,0,.5,1）
});

export const RIBBON_TIMELINE = Object.freeze({
  introStart: 0.15,     // intro ≤ .15 完全不出现
  introFull: 0.92,      // 到 .92 彩带已完整在位
  introGlowEnd: 0.95,   // 引入亮边与金尘在 .95 全部消失（< 1）
  mixEnd: 0.36,         // mix ≥ .36 彩带与金尘彻底消失
});

export const RIBBON_FACING = Object.freeze({
  radialLo: -0.08,      // 径向法线·视线 低于此值 → 完全隐藏（树背）
  radialHi: 0.36,       // 高于此值 → 完全显示（树前）
  sideLo: -0.14,        // 表面法线·视线（仅正面）
  sideHi: 0.08,
});

export const RIBBON_PALETTE = Object.freeze({
  gold: "#FFDA9B",
  champagne: "#FFEBC5",
  amber: "#E9B56D",
  berry: "#C94C64",
  berryDeep: "#7E2B41",
  frost: "#9BD9F0",
  frostHi: "#E8F9FF",
  ivory: "#FFF6E2",
});

const TAU = Math.PI * 2;
const DEFAULT_TREE = Object.freeze({ base: -5, height: 11.2, radius: 4.28 });
const DUST_COUNTS = Object.freeze({ high: 620, balanced: 440, low: 280 });
const EMPTY = Object.freeze({});
const ROW_V = [-1, -0.5, 0, 0.5, 1];

// ─────────────────────────────────────────────────────────────
// Pure math (no Three / DOM) — shared by the shader uniforms & tests
// ─────────────────────────────────────────────────────────────

function clamp01(x) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}
function smooth01(x) {
  const t = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}
function sstep(a, b, x) {
  return smooth01((x - a) / (b - a));
}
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

/** intro 生长进度 0..1（<.15 恒为 0，≥.92 恒为 1）。 */
export function ribbonIntroGrow(intro) {
  const x = Number.isFinite(intro) ? intro : 0;
  return smooth01((x - RIBBON_TIMELINE.introStart) / (RIBBON_TIMELINE.introFull - RIBBON_TIMELINE.introStart));
}

/** intro 引入亮边/金尘的强度：.15 起快速亮起，.80→.95 收干净（1 时为 0）。 */
export function ribbonIntroGlow(intro) {
  const x = Number.isFinite(intro) ? intro : 0;
  const up = smooth01((x - RIBBON_TIMELINE.introStart) / 0.03);
  const down = 1 - smooth01((x - 0.80) / (RIBBON_TIMELINE.introGlowEnd - 0.80));
  return up * down;
}

/** mix 侵蚀量 0..1：mix=0 → 0，mix≥.36 → 1。 */
export function ribbonBreakAmount(mix) {
  const x = Number.isFinite(mix) ? mix : 0;
  return clamp01(x / RIBBON_TIMELINE.mixEnd);
}

/** 归一化高度（相对于树高）：u=0 在 .86，u=1 在 .09。 */
export function ribbonHeightFraction(u) {
  const t = clamp01(u);
  return RIBBON_SPEC.top + (RIBBON_SPEC.bottom - RIBBON_SPEC.top) * t;
}

/** 距树轴方位角（弧度）：u=0 → theta0，u=1 → theta0 + turns*2π。 */
export function ribbonAngle(u) {
  return RIBBON_SPEC.theta0 + RIBBON_SPEC.turns * TAU * clamp01(u);
}

/** 轻微自然扭转（弧度，绕切线）：约 ±.42，2–3 个慢波。 */
export function ribbonTwist(u) {
  const t = clamp01(u);
  return (
    0.29 * Math.sin(t * TAU * 1.35 + 0.7) +
    0.09 * Math.sin(t * TAU * 3.7 + 2.1) +
    0.045 * Math.sin(t * TAU * 7.9 + 0.2)
  );
}

/** 半宽（世界单位）：顶端 .10 → 底端 .15（即带宽 .20→.30）。 */
export function ribbonHalfWidth(u) {
  const t = clamp01(u);
  return 0.5 * (RIBBON_SPEC.widthTop + (RIBBON_SPEC.widthBottom - RIBBON_SPEC.widthTop) * Math.pow(t, 0.92));
}

/** 树锥之外的径向间隙：0.18 ± 0.025 的缓慢呼吸（始终 ≥ .155）。 */
export function ribbonRadialOffset(u) {
  const t = clamp01(u);
  return RIBBON_SPEC.clearance + 0.018 * Math.sin(t * TAU * 2.15 + 0.6) + 0.007 * Math.sin(t * TAU * 5.3 + 2.0);
}

/** 与 app.js 冷杉一致的树锥半径 R(v)=radius*(1-v)^0.94。 */
export function ribbonConeRadiusAt(v, tree) {
  const r = tree && Number.isFinite(tree.radius) ? tree.radius : DEFAULT_TREE.radius;
  const k = 1 - v;
  return r * Math.pow(k <= 0 ? 0 : k, RIBBON_SPEC.coneExp);
}

/** 中心线到树轴的水平半径 = 树锥半径(y(u)) + 0.18 附近的呼吸量。 */
export function ribbonCenterRadiusAt(u, tree) {
  return ribbonConeRadiusAt(ribbonHeightFraction(u), tree) + ribbonRadialOffset(u);
}

/** 中心线世界坐标；写入 out（或返回新数组）。 */
export function ribbonPointAt(u, tree, out) {
  const t = clamp01(u);
  const base = tree && Number.isFinite(tree.base) ? tree.base : DEFAULT_TREE.base;
  const height = tree && Number.isFinite(tree.height) ? tree.height : DEFAULT_TREE.height;
  const y = base + height * ribbonHeightFraction(t);
  const rr = ribbonCenterRadiusAt(t, tree);
  const a = ribbonAngle(t);
  const dst = out || [0, 0, 0];
  dst[0] = Math.cos(a) * rr;
  dst[1] = y;
  dst[2] = Math.sin(a) * rr;
  return dst;
}

/** 径向法线 · 视线 → 可见度（树前 1，树背 0，剪影处平滑过渡）。 */
export function ribbonRadialVisibility(radialDotView) {
  return sstep(RIBBON_FACING.radialLo, RIBBON_FACING.radialHi, radialDotView);
}

/**
 * 单个片元的正/背面 alpha（纯数学，与片元着色器同一公式）。
 * @param {number} radialDotView 径向法线 · 指向相机的视线
 * @param {number} [surfaceDotView] 表面正面法线 · 视线
 * @param {boolean} [isFrontFace] 是否看到缎带的正面（DoubleSide 的背面 → 0）
 */
export function ribbonFaceAlpha(radialDotView, surfaceDotView = 1, isFrontFace = true) {
  if (!isFrontFace) return 0;
  return ribbonRadialVisibility(radialDotView) * sstep(RIBBON_FACING.sideLo, RIBBON_FACING.sideHi, surfaceDotView);
}

// ─────────────────────────────────────────────────────────────
// GLSL — shared by all materials
// ─────────────────────────────────────────────────────────────

const RIBBON_VERT = /* glsl */ `
uniform float uTime;
uniform float uBeat;

attribute vec3 aN;
attribute vec3 aRadial;
attribute vec3 aTan;
attribute vec3 aBin;
attribute float aU;
attribute float aV;
attribute float aArc;
attribute float aHalf;

varying vec3 vWorldPos;
varying vec3 vN;
varying vec3 vRadial;
varying vec3 vTan;
varying vec3 vBin;
varying float vU;
varying float vV;
varying float vArc;
varying float vHalf;

void main() {
  vec3 p = position;
  // gentle breathing/sway — sub-centimetre to centimetre, never pulls the band into the fir
  float breathe = sin(aU * 8.0 + uTime * 0.85) * 0.016 + sin(aU * 21.0 - uTime * 1.15 + 1.7) * 0.006;
  breathe *= 0.55 + 0.45 * uBeat;
  float drift = cos(aU * 11.0 + uTime * 0.70 + 0.4) * 0.010 * (0.50 + 0.50 * uBeat);
  p += aRadial * breathe + aTan * drift;

  vec4 wp = modelMatrix * vec4(p, 1.0);
  mat3 m3 = mat3(modelMatrix);
  vWorldPos = wp.xyz;
  vN = normalize(m3 * aN);
  vRadial = normalize(m3 * aRadial);
  vTan = normalize(m3 * aTan);
  vBin = normalize(m3 * aBin);
  vU = aU;
  vV = aV;
  vArc = aArc;
  vHalf = aHalf;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const RIBBON_FRAG = /* glsl */ `
uniform float uTime;
uniform float uBeat;
uniform float uDim;
uniform float uGrow;
uniform float uGlow;
uniform float uErode;
uniform float uArcLen;
uniform float uSeed;
uniform vec3 uGold;
uniform vec3 uChampagne;
uniform vec3 uAmber;
uniform vec3 uBerry;
uniform vec3 uBerryDeep;
uniform vec3 uFrost;
uniform vec3 uFrostHi;
uniform vec3 uIvory;

varying vec3 vWorldPos;
varying vec3 vN;
varying vec3 vRadial;
varying vec3 vTan;
varying vec3 vBin;
varying float vU;
varying float vV;
varying float vArc;
varying float vHalf;

// ── small deterministic helpers ──────────────────────────────
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
// signed snow-crystal field, >0 inside. 6-fold wedge fold; side branches leave at 30°
// so the mirrored fold completes the classic chevron crystal.
float sdSnow(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);
  a = abs(mod(a + 0.5235988, 1.0471976) - 0.5235988);
  vec2 q = r * vec2(cos(a), sin(a));
  float w = 0.098;
  float d = sdSeg(q, vec2(0.0, 0.0), vec2(0.935, 0.0)) - w;
  d = min(d, sdSeg(q, vec2(0.455, 0.0), vec2(0.725, 0.156)) - w * 0.78);
  d = min(d, sdSeg(q, vec2(0.715, 0.0), vec2(0.885, 0.098)) - w * 0.68);
  d = min(d, sdSeg(q, vec2(0.215, 0.0), vec2(0.365, 0.0866)) - w * 0.70);
  d = min(d, length(q - vec2(0.952, 0.0)) - 0.078);
  return -d;
}
// astroid four-point star: >0 inside
float sdStar4(vec2 p) {
  vec2 q = abs(p);
  return 1.0 - pow(q.x, 0.58) - pow(q.y, 0.58);
}

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 Ng = normalize(vN);
  vec3 T = normalize(vTan);
  vec3 Bg = normalize(vBin);

  // ── radial front/back occlusion (radial normal · view) + front-face rule ──
  float nv = dot(Ng, V);
  float radialF = dot(normalize(vRadial), V);
  float radialVis = smoothstep(${RIBBON_FACING.radialLo.toFixed(3)}, ${RIBBON_FACING.radialHi.toFixed(3)}, radialF);
  float sideVis = gl_FrontFacing ? smoothstep(${RIBBON_FACING.sideLo.toFixed(3)}, ${RIBBON_FACING.sideHi.toFixed(3)}, nv) : 0.0;
  float facing = radialVis * sideVis;
  if (facing < 0.003) discard;

  // ── per-pixel world footprint for procedural AA ──
  float pxA = fwidth(vArc);
  float pxV = fwidth(vV) * vHalf;
  float px = max(max(pxA, pxV), 0.0006);
  float vCross = vV * vHalf;

  // ── intro: arc-length leading edge that grows from the crown down to the hem ──
  float headArc = uGrow * (uArcLen + 0.45);
  float wob = 0.045 * sin(vV * 5.0 + vArc * 0.9) + 0.020 * sin(vV * 13.0 - vArc * 2.1 + 1.3);
  float alive = 1.0 - smoothstep(headArc - 0.16, headArc, vArc + wob);
  alive *= clamp(uGrow * 300.0, 0.0, 1.0);
  if (alive < 0.003) discard;

  // ── breakup mask (mix → .36): ragged holes + glowing embers ──
  float em = uErode;
  float nA = vnoise(vec2(vArc * 1.45, vCross * 7.5) + vec2(uSeed * 1.7, uSeed * 0.3));
  float nB = vnoise(vec2(vArc * 4.2 + 7.1, vCross * 19.0) + vec2(uSeed * 3.1, 2.0));
  float nField = nA * 0.64 + nB * 0.36 + 0.004 - 0.06 * em * smoothstep(0.50, 0.95, vU);
  float kCut = em * 1.24;
  float keep = smoothstep(kCut - 0.16, kCut, nField);
  float rimDissolve = keep * (1.0 - smoothstep(kCut, kCut + 0.10, nField)) * smoothstep(0.0, 0.035, em);
  if (keep < 0.003) discard;

  // ── fabric frame: soft folds tilt the shading normal (not the topology) ──
  float s = vArc;
  float c = vCross;
  float wr1 = sin(s * 2.25 + 1.9 * sin(s * 0.70 + 0.5) + c * 5.5);
  float wr2 = sin(s * 7.40 + c * 13.0 + 1.1 * sin(s * 1.30 + 0.7));
  vec3 N = normalize(Ng + T * (0.085 * wr1 + 0.040 * wr2) + Bg * (0.045 * wr2 + 0.030 * wr1));

  // ── woven twill: macro floats + micro threads, both faded before they alias ──
  float phM = c * 96.0 + s * 43.0 + 1.4 * sin(s * 1.7);
  float aaM = clamp(1.5 - fwidth(phM) * 0.95, 0.0, 1.0);
  float weaveM = sin(phM);
  float phF = c * 372.0 + s * 168.0;
  float aaF = clamp(1.5 - fwidth(phF) * 0.95, 0.0, 1.0);
  float weaveF = sin(phF + 1.0);
  float grain = weaveM * aaM * 0.78 + weaveF * aaF * 0.42;

  // ── dyed satin: candle-gold ↔ champagne with deeper amber pools ──
  float tone = 0.5 + 0.5 * sin(s * 0.330 + 0.9 * sin(s * 0.115 + 1.1) + 0.6);
  vec3 base = mix(uGold, uChampagne, 0.32 * smoothstep(0.28, 0.92, tone));
  float pool = smoothstep(0.28, 0.95, 0.5 + 0.5 * sin(s * 0.205 - c * 6.0 + 2.4));
  base = mix(base, uAmber, pool * 0.42);
  // the lower edge / away-from-key side pools into amber gold
  float lowEdge = smoothstep(0.30, -0.92, vV);
  base = mix(base, uAmber, lowEdge * 0.40);
  base *= 1.0 + grain * 0.075;
  base *= 1.0 - 0.08 * abs(vV);

  // ── cloth lighting (matches the scene's warm top-key + cool back rim) ──
  vec3 Lk = normalize(vec3(-0.36, 0.64, 0.66));
  vec3 Lr = normalize(vec3(0.55, 0.20, -0.78));
  vec3 Hk = normalize(Lk + V);
  float ndl = dot(N, Lk);
  float wrap = clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
  float ndl2 = clamp(dot(N, Lr) * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = base * (vec3(0.085, 0.070, 0.085) + vec3(0.57, 0.37, 0.16) * (0.62 * wrap * wrap + 0.25 * wrap));
  col += base * vec3(0.16, 0.24, 0.50) * (0.070 * ndl2 * ndl2);

  // ── satin specular: broad silk sheen + travelling anisotropic streak ──
  float ndh = clamp(dot(N, Hk), 0.0, 1.0);
  float skew = 0.30 * sin(s * 0.82 + 0.6) + 0.15 * sin(s * 2.30 + 1.9)
             + 0.10 * uBeat * sin(uTime * 2.6 + s * 0.9);
  vec3 Tsk = normalize(T + Bg * skew + N * (0.10 * wr2));
  float th = dot(Tsk, Hk);
  float sinTH = sqrt(max(0.0, 1.0 - th * th));
  float silkBroad = pow(sinTH, 10.0);
  float silkSharp = pow(sinTH, 108.0);
  float roundSpec = pow(ndh, 34.0);
  float specBoost = 1.0 + 0.55 * uBeat + 0.10 * uBeat * sin(uTime * 3.0 + s * 1.2);
  // honey-gold silk (not white): after ACES this keeps its warmth; only a hairline peak turns ivory
  vec3 sheenCol = mix(uGold, uAmber, 0.30);
  col += sheenCol * silkSharp * 0.46 * specBoost * (0.80 + 0.20 * weaveM * aaM);
  col += uGold * silkBroad * 0.040 * specBoost;
  col += uChampagne * roundSpec * 0.022 * specBoost;
  col += uIvory * pow(sinTH, 380.0) * 0.12 * specBoost;
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
  col += uChampagne * fres * (0.045 + 0.03 * (wr1 * 0.5 + 0.5));
  // rolled selvedge: a narrow satin light-line just inside the piping, strongest where the cloth faces the key
  float selvedgeD = (abs(vV) - 0.775) / 0.085;
  float selvedge = exp(-selvedgeD * selvedgeD);
  col += uChampagne * selvedge * (0.035 + 0.055 * wrap * wrap) * (0.75 + 0.25 * wr1);

  // sparse gold "slubs" that catch the light for a breath: tiny twinkling flecks in the satin
  {
    vec2 gp = vec2(vArc * 1.7, vCross * 15.0);
    vec2 gi = floor(gp);
    float gh = hash21(gi + uSeed * 0.37);
    vec2 gf = fract(gp) - 0.5 - (vec2(hash21(gi + 3.1), hash21(gi + 7.7)) - 0.5) * 0.55;
    float gl = 1.0 - smoothstep(0.02, 0.13, length(gf));
    float gtw = 0.55 + 0.45 * sin(uTime * (1.4 + 2.8 * gh) + gh * 53.0);
    col += uIvory * gl * step(0.895, gh) * gtw * (0.65 + 0.35 * aaM) * 0.95;
  }

  // ── berry piping (both sides + end hems): twisted silk cord with cord sheen ──
  float pipeW = 0.185 * vHalf;
  float dS = (1.0 - abs(vV)) * vHalf;
  float dE = min(vArc, uArcLen - vArc);
  float dp = min(dS, dE) - pipeW;                     // <0 inside piping, >0 on satin
  float pm = 1.0 - smoothstep(-px, px, dp);
  {
    float ct = clamp(1.0 + dp / pipeW, 0.0, 1.0);     // 0 outer edge → 1 inner seam
    float hcord = sqrt(max(0.0, 1.0 - (2.0 * ct - 1.0) * (2.0 * ct - 1.0)));
    vec3 pc = mix(uBerryDeep, uBerry, 0.15 + 0.85 * hcord) * (0.70 + 0.40 * wrap);
    float cph = vArc * 132.0 + ct * 11.0 + dE * 40.0;
    float ca = clamp(1.4 - fwidth(cph) * 0.8, 0.0, 1.0);
    pc *= 0.90 + 0.18 * sin(cph) * ca;
    float cspec = pow(sinTH, 70.0) * 0.24 + pow(max(dot(N, Hk), 0.0), 24.0) * 0.08;
    pc += mix(uBerry, uChampagne, 0.45) * cspec * (0.50 + 0.50 * hcord);
    // a dark hairline where the piping meets the satin (gives the cord a raised seam)
    pc *= 1.0 - 0.30 * smoothstep(0.80, 1.0, ct);
    col = mix(col, pc, pm);
  }
  // shadow crease on the satin right beside the seam
  col *= 1.0 - 0.26 * (1.0 - smoothstep(0.0, px * 2.4, abs(dp))) * (1.0 - pm);
  // a hairline of champagne couching thread just inside the piping
  {
    float seamW = max(0.004, px * 0.9);
    float seamD = (dp - 0.006) / seamW;
    float seam = exp(-seamD * seamD) * (1.0 - pm);
    col += uChampagne * seam * 0.10;
  }

  // ── frost-blue embroidery: snow crystals & little stars, faintly glinting ──
  float emb = 0.0;
  float embSoft = 0.0;
  float embThread = 0.0;
  {
    float period = 0.50;
    float ci = floor(vArc / period);
    float cc = (ci + 0.5) * period;
    vec2 lp = vec2(vArc - cc, vCross) / vHalf;
    float h1 = hash21(vec2(ci * 1.13 + 3.7, uSeed));
    float h2 = hash21(vec2(ci * 1.71 + 9.1, uSeed + 5.3));
    float h3 = hash21(vec2(ci * 0.93 + 17.3, uSeed + 11.9));
    float h4 = hash21(vec2(ci * 2.37 + 41.7, uSeed + 7.7));
    if (h1 < 0.95) {
      float type = fract(h1 * 7.13 + h2 * 3.17);
      float rot = (h4 - 0.5) * 0.85;
      float cs = cos(rot);
      float sn = sin(rot);
      if (type < 0.54) {
        // six-fold snow crystal, scaled to the local band width
        float R = 0.48 + 0.16 * h3;
        vec2 q0 = lp - vec2((h2 - 0.5) * 0.26, (h3 - 0.5) * 0.20);
        vec2 q = vec2(cs * q0.x + sn * q0.y, -sn * q0.x + cs * q0.y) / R;
        float aa = px / (R * vHalf);
        float d = sdSnow(q);
        emb = smoothstep(-aa, aa, d);
        embSoft = smoothstep(-aa * 3.0, aa * 1.5, d);
      } else if (type < 0.80) {
        // four-point star
        float R = 0.30 + 0.13 * h3;
        vec2 q0 = lp - vec2((h2 - 0.5) * 0.44, (h3 - 0.5) * 0.80);
        vec2 q = vec2(cs * q0.x + sn * q0.y, -sn * q0.x + cs * q0.y) / R;
        float aa = px / (R * vHalf);
        float d = sdStar4(q);
        emb = smoothstep(-aa * 1.5, aa * 1.5, d);
        embSoft = smoothstep(-aa * 4.0, aa * 2.0, d);
      } else if (type < 0.94) {
        // tiny eight-point frost star (long + short diagonal rays)
        float R = 0.25 + 0.10 * h3;
        vec2 q0 = lp - vec2((h2 - 0.5) * 0.40, (h3 - 0.5) * 0.84);
        vec2 q = vec2(cs * q0.x + sn * q0.y, -sn * q0.x + cs * q0.y) / R;
        vec2 qr = vec2(q.x + q.y, q.x - q.y) * 0.70710678;
        float d = max(sdStar4(q), sdStar4(qr * 1.62));
        float aa = px / (R * vHalf);
        emb = smoothstep(-aa * 1.6, aa * 1.6, d);
        embSoft = smoothstep(-aa * 4.0, aa * 2.2, d);
      } else {
        // little seed sparkle tucked toward the piping
        float R = 0.18 + 0.07 * h3;
        float side = h4 < 0.5 ? -1.0 : 1.0;
        vec2 q0 = lp - vec2((h2 - 0.5) * 0.46, side * (0.42 + 0.10 * h3));
        vec2 q = q0 / R;
        float aa = px / (R * vHalf);
        float d = sdStar4(q);
        emb = smoothstep(-aa * 1.5, aa * 1.5, d);
        embSoft = smoothstep(-aa * 4.0, aa * 2.2, d);
      }
      // one frost "French knot" per cell, tucked low on the band — adds sparkle at 1440
      {
        vec2 kp = lp - vec2((h2 - 0.5) * 0.95, (h4 < 0.5 ? 1.0 : -1.0) * (0.62 + 0.06 * h3));
        float kr = 0.085;
        float kd = length(kp);
        float aa = px / vHalf;
        float knot = 1.0 - smoothstep(kr - aa, kr + aa, kd);
        emb = max(emb, knot);
        embSoft = max(embSoft, 1.0 - smoothstep(kr * 0.6 - aa * 2.0, kr + aa * 2.0, kd));
      }
    }
    // thread stitches & a slow "now you see me" glint per motif
    float tph = vArc * 610.0 + vCross * 830.0 + ci * 2.1;
    float tFade = clamp(1.25 - fwidth(tph) * 0.85, 0.0, 1.0);
    embThread = 0.5 + 0.5 * sin(tph) * tFade;
  }
  float eShim = 0.55 + 0.45 * (0.5 + 0.5 * sin(uTime * 0.95 + floor(vArc / 0.50) * 2.73 + vArc * 0.37));
  float embA = clamp(emb * eShim, 0.0, 1.0);
  if (embA > 0.001) {
    // raised thread shadow just outside the stitch, then the frost-blue floss
    col *= 1.0 - 0.20 * clamp(embSoft - emb, 0.0, 1.0) * eShim;
    vec3 embCol = mix(uFrost * vec3(0.36, 0.58, 0.96), uFrost * 0.92, 0.22 + 0.50 * embThread);
    embCol = mix(embCol, uFrostHi, clamp(0.05 + 0.14 * embThread + 0.16 * silkSharp, 0.0, 1.0) * 0.48);
    embCol += uFrostHi * (pow(max(dot(N, Hk), 0.0), 22.0) * 0.06 + 0.012 * eShim);
    col = mix(col, embCol, embA * 0.94);
    col += uFrost * emb * 0.05 * eShim;
  }

  // ── intro leading edge: a soft candle-ivory ribbon of light ──
  float tipD = (vArc + wob - (headArc - 0.07)) / 0.085;
  float tipK = exp(-tipD * tipD) * uGlow;
  col = mix(col, uIvory * 1.10, clamp(tipK * 0.90, 0.0, 1.0));
  col += uChampagne * tipK * 0.65;

  // ── breakup embers along the dissolving edge ──
  col = mix(col, uIvory, clamp(rimDissolve * 0.60, 0.0, 1.0));
  col += (uChampagne * 0.60 + uGold * 0.40) * rimDissolve * 0.42;

  // ── silhouette anti-aliasing, timeline & dim ──
  float eAA = max(px / vHalf, 0.0001);
  float edgeAA = 1.0 - smoothstep(1.0 - eAA * 1.7, 1.0, abs(vV));
  float dimGain = pow(clamp(uDim, 0.0, 1.0), 1.35);
  float alpha = facing * edgeAA * alive * keep * dimGain;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, min(alpha, 1.0));
}
`;

const DUST_VERT = /* glsl */ `
uniform float uTime;
uniform float uBeat;
uniform float uDim;
uniform float uGrow;
uniform float uGlow;
uniform float uErode;
uniform float uArcLen;

attribute vec3 aOrigin;
attribute vec3 aColor;
attribute vec2 aCorner;
attribute vec4 aSeed;
attribute vec3 aParam;      // x: arc at birth (world), y: world size, z: kind (0 mote / 1 glint)

varying vec2 vQ;
varying vec3 vCol;
varying float vAlpha;
varying float vKind;

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

void main() {
  float arc = aParam.x;
  float size = aParam.y;
  float kind = aParam.z;
  vec4 sd = aSeed;

  float alphaM = 0.0;
  float alphaI = 0.0;
  vec3 posM = aOrigin;
  vec3 posI = aOrigin;
  vec3 rd = normalize(vec3(aOrigin.x, 0.0, aOrigin.z) + vec3(0.0001, 0.0, 0.0001));
  vec3 tg = normalize(vec3(-aOrigin.z, 0.0, aOrigin.x) + vec3(0.0, 0.0, 0.0001));

  // ── scatter dust: born in sequence as the ribbon erodes (uErode 0→1 over mix 0→.36) ──
  if (uErode > 0.0005) {
    float birth = 0.03 + 0.62 * sd.x;
    float p = clamp((uErode - birth) / max(0.05, 0.985 - birth), 0.0, 1.0);
    alphaM = smoothstep(0.0, 0.10, p) * pow(1.0 - p, 1.45);
    float pr = pow(p, 0.72);
    float swirl = (sd.y - 0.5) * 5.0 * p + sd.z * 6.2831853;
    vec3 drift = tg * (sin(swirl) * (0.35 + 0.75 * sd.z) * pr + (sd.y - 0.5) * 0.9 * pr)
               + rd * ((0.25 + 1.15 * sd.w) * pr + 0.10 * sin(swirl * 2.1 + uTime * 1.6))
               + vec3(0.0, 1.0, 0.0) * (0.15 + (0.35 + 0.85 * sd.y) * pr + 0.28 * sin(uTime * 1.7 + sd.x * 31.0) * pr);
    drift.y -= 0.22 * pr * pr * (0.4 + sd.z);
    posM = aOrigin + drift;
  }

  // ── intro sparkle: short-lived gold dust shed by the growing leading edge ──
  float headArc = uGrow * (uArcLen + 0.45);
  float d = headArc - arc;
  float dg = d + (sd.x - 0.5) * 0.30;
  if (dg > 0.0 && uGlow > 0.0005) {
    alphaI = smoothstep(0.0, 0.10, dg) * exp(-dg * 2.1) * uGlow * 0.85;
    float pr = 1.0 - exp(-dg * 2.4);
    posI = aOrigin + rd * ((0.06 + 0.26 * sd.y) * pr) + tg * ((sd.z - 0.5) * 0.50 * pr)
         + vec3(0.0, 1.0, 0.0) * ((0.04 + 0.28 * sd.w) * pr + 0.02 * sin(uTime * 2.0 + sd.x * 20.0));
  }

  float alpha = alphaM + alphaI;
  vec3 pos = alphaM > 0.0001 ? posM : posI;
  if (alphaM > 0.0001 && alphaI > 0.0001) pos = mix(posM, posI, alphaI / alpha);

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vec3 V = normalize(cameraPosition - wp.xyz);
  vec3 rw = normalize(vec3(wp.x, 0.0, wp.z) + vec3(0.0001, 0.0, 0.0001));
  float facing = smoothstep(-0.30, 0.26, dot(rw, V));

  float tw = 0.72 + 0.28 * sin(uTime * (1.6 + 3.2 * sd.w) + sd.y * 37.0);
  float sz = size * (0.72 + 0.45 * tw) * mix(0.72, 1.0, smoothstep(0.0, 0.25, alpha));
  vec4 mv = viewMatrix * wp;
  float spin = uTime * (0.35 + 0.55 * sd.z) + sd.w * 6.2831853;
  mv.xy += rot2(spin) * (aCorner * sz);

  vQ = aCorner;
  vCol = aColor;
  vKind = kind;
  vAlpha = alpha * tw * facing * pow(clamp(uDim, 0.0, 1.0), 1.35);

  if (vAlpha <= 0.0015) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  } else {
    gl_Position = projectionMatrix * mv;
  }
}
`;

const DUST_FRAG = /* glsl */ `
uniform float uBeat;
varying vec2 vQ;
varying vec3 vCol;
varying float vAlpha;
varying float vKind;

void main() {
  float r = length(vQ);
  float shape = 0.0;
  vec3 c = vCol;
  if (vKind > 0.5) {
    // four-point gold glint
    vec2 q = vQ;
    float core = exp(-dot(q, q) * 24.0);
    float hx = exp(-abs(q.y) * 19.0) * exp(-abs(q.x) * 3.2);
    float vy = exp(-abs(q.x) * 19.0) * exp(-abs(q.y) * 3.2);
    shape = clamp(core * 1.3 + (hx + vy) * 0.72, 0.0, 1.0);
    c = c * (0.85 + 1.15 * core) + vec3(1.0, 0.95, 0.86) * (core * 0.55);
  } else {
    // soft round mote
    float g = exp(-r * r * 5.0);
    shape = g * (1.0 - smoothstep(0.72, 1.0, r));
    c = c * (0.78 + 0.55 * g);
  }
  shape *= 1.0 - smoothstep(0.86, 1.0, r);
  float a = shape * vAlpha * (0.85 + 0.35 * uBeat);
  if (a < 0.002) discard;
  gl_FragColor = vec4(c, min(a, 1.0));
}
`;

// ─────────────────────────────────────────────────────────────
// Geometry builders (creation-time only)
// ─────────────────────────────────────────────────────────────

const TMP_P0 = [0, 0, 0];
const TMP_P1 = [0, 0, 0];

/** Local ribbon frame at u: centre, unit T / B' / N' (B', N' twist with u), radial, half-width. */
function frameAt(u, tree, out) {
  const uu = clamp01(u);
  ribbonPointAt(uu, tree, out.c);
  const e = 1e-4;
  const ua = Math.max(0, uu - e);
  const ub = Math.min(1, uu + e);
  ribbonPointAt(ua, tree, TMP_P0);
  ribbonPointAt(ub, tree, TMP_P1);
  const inv = 1 / (ub - ua || 1);
  let tx = (TMP_P1[0] - TMP_P0[0]) * inv;
  let ty = (TMP_P1[1] - TMP_P0[1]) * inv;
  let tz = (TMP_P1[2] - TMP_P0[2]) * inv;
  let l = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
  tx /= l; ty /= l; tz /= l;

  const th = ribbonAngle(uu);
  const rx = Math.cos(th);
  const rz = Math.sin(th);
  // B0 = normalize(T × R) — lies in the cone's tangent plane, pointing up-slope
  let bx = ty * rz;
  let by = tz * rx - tx * rz;
  let bz = -ty * rx;
  l = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
  bx /= l; by /= l; bz /= l;
  // N0 = B0 × T — outward, radial-facing
  let nx = by * tz - bz * ty;
  let ny = bz * tx - bx * tz;
  let nz = bx * ty - by * tx;

  const tw = ribbonTwist(uu);
  const cs = Math.cos(tw);
  const sn = Math.sin(tw);
  // twist the cross-section around the tangent: B' = B0 c + N0 s, N' = N0 c - B0 s
  const Bx = bx * cs + nx * sn;
  const By = by * cs + ny * sn;
  const Bz = bz * cs + nz * sn;
  const Nx = nx * cs - bx * sn;
  const Ny = ny * cs - by * sn;
  const Nz = nz * cs - bz * sn;

  out.T[0] = tx; out.T[1] = ty; out.T[2] = tz;
  out.B[0] = Bx; out.B[1] = By; out.B[2] = Bz;
  out.N[0] = Nx; out.N[1] = Ny; out.N[2] = Nz;
  out.rad[0] = rx; out.rad[1] = 0; out.rad[2] = rz;
  out.half = ribbonHalfWidth(uu);
  return out;
}

function makeFrameScratch() {
  return {
    c: new Float64Array(3),
    T: new Float64Array(3),
    B: new Float64Array(3),
    N: new Float64Array(3),
    rad: new Float64Array(3),
    half: 0,
  };
}

/** Build one ribbon strip for a given segment count (rows fixed at 5). */
function buildRibbonGeometry(THREE, tree, segs) {
  const ROWS = ROW_V.length;
  const NA = segs + 1;
  const VN = NA * ROWS;
  const pos = new Float32Array(VN * 3);
  const nrm = new Float32Array(VN * 3);
  const rad = new Float32Array(VN * 3);
  const tan = new Float32Array(VN * 3);
  const bin = new Float32Array(VN * 3);
  const aU = new Float32Array(VN);
  const aV = new Float32Array(VN);
  const aArc = new Float32Array(VN);
  const aHalf = new Float32Array(VN);

  // centreline + cumulative arc length
  const cen = new Float64Array(NA * 3);
  const arc = new Float64Array(NA);
  const p = [0, 0, 0];
  for (let i = 0; i < NA; i++) {
    const u = i / segs;
    ribbonPointAt(u, tree, p);
    cen[i * 3] = p[0];
    cen[i * 3 + 1] = p[1];
    cen[i * 3 + 2] = p[2];
    if (i > 0) {
      const dx = cen[i * 3] - cen[i * 3 - 3];
      const dy = cen[i * 3 + 1] - cen[i * 3 - 2];
      const dz = cen[i * 3 + 2] - cen[i * 3 - 1];
      arc[i] = arc[i - 1] + Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
  }
  const totalArc = arc[segs];
  const dome = RIBBON_SPEC.dome;

  for (let i = 0; i < NA; i++) {
    const u = i / segs;
    // tangent from neighbouring centreline samples (one-sided at the ends)
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(segs, i + 1);
    let tx = cen[i1 * 3] - cen[i0 * 3];
    let ty = cen[i1 * 3 + 1] - cen[i0 * 3 + 1];
    let tz = cen[i1 * 3 + 2] - cen[i0 * 3 + 2];
    let l = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
    tx /= l; ty /= l; tz /= l;

    const th = ribbonAngle(u);
    const rx = Math.cos(th);
    const rz = Math.sin(th);
    // B0 = normalize(T × R), N0 = B0 × T (outward)
    let bx = ty * rz;
    let by = tz * rx - tx * rz;
    let bz = -ty * rx;
    l = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
    bx /= l; by /= l; bz /= l;
    const nx0 = by * tz - bz * ty;
    const ny0 = bz * tx - bx * tz;
    const nz0 = bx * ty - by * tx;

    const tw = ribbonTwist(u);
    const cs = Math.cos(tw);
    const sn = Math.sin(tw);
    const Bx = bx * cs + nx0 * sn;
    const By = by * cs + ny0 * sn;
    const Bz = bz * cs + nz0 * sn;
    const Nx = nx0 * cs - bx * sn;
    const Ny = ny0 * cs - by * sn;
    const Nz = nz0 * cs - bz * sn;

    const hw = ribbonHalfWidth(u);
    const cx = cen[i * 3];
    const cy = cen[i * 3 + 1];
    const cz = cen[i * 3 + 2];

    for (let j = 0; j < ROWS; j++) {
      const v = ROW_V[j];
      const vIndex = i * ROWS + j;
      const s = v * hw;
      const domeOff = dome * hw * (1 - v * v);
      const o3 = vIndex * 3;
      pos[o3] = cx + Bx * s + Nx * domeOff;
      pos[o3 + 1] = cy + By * s + Ny * domeOff;
      pos[o3 + 2] = cz + Bz * s + Nz * domeOff;

      // convex dome normal: N' + 2·dome·v·B'  (unit)
      let nnx = Nx + 2 * dome * v * Bx;
      let nny = Ny + 2 * dome * v * By;
      let nnz = Nz + 2 * dome * v * Bz;
      const nl = Math.sqrt(nnx * nnx + nny * nny + nnz * nnz) || 1;
      nrm[o3] = nnx / nl; nrm[o3 + 1] = nny / nl; nrm[o3 + 2] = nnz / nl;

      rad[o3] = rx; rad[o3 + 1] = 0; rad[o3 + 2] = rz;
      tan[o3] = tx; tan[o3 + 1] = ty; tan[o3 + 2] = tz;
      bin[o3] = Bx; bin[o3 + 1] = By; bin[o3 + 2] = Bz;

      aU[vIndex] = u;
      aV[vIndex] = v;
      aArc[vIndex] = arc[i];
      aHalf[vIndex] = hw;
    }
  }

  // winding: cross(C-A, B-A) = B' × T = N' (outward, CCW from outside)
  const idx = new Uint32Array(segs * (ROWS - 1) * 6);
  let k = 0;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < ROWS - 1; j++) {
      const a = i * ROWS + j;
      const b = (i + 1) * ROWS + j;
      const c = i * ROWS + j + 1;
      const d = (i + 1) * ROWS + j + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b;
      idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aN", new THREE.BufferAttribute(nrm, 3));
  g.setAttribute("aRadial", new THREE.BufferAttribute(rad, 3));
  g.setAttribute("aTan", new THREE.BufferAttribute(tan, 3));
  g.setAttribute("aBin", new THREE.BufferAttribute(bin, 3));
  g.setAttribute("aU", new THREE.BufferAttribute(aU, 1));
  g.setAttribute("aV", new THREE.BufferAttribute(aV, 1));
  g.setAttribute("aArc", new THREE.BufferAttribute(aArc, 1));
  g.setAttribute("aHalf", new THREE.BufferAttribute(aHalf, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return { geometry: g, arcLength: totalArc, triangles: segs * (ROWS - 1) * 2 };
}

/** Build the pooled gold-dust billboards for one quality tier (one draw call). */
function buildDustGeometry(THREE, tree, count, rng) {
  const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];
  const V = count * 4;
  const origin = new Float32Array(V * 3);
  const color = new Float32Array(V * 3);
  const corner = new Float32Array(V * 2);
  const seed = new Float32Array(V * 4);
  const param = new Float32Array(V * 3);
  const idx = new Uint32Array(count * 6);

  // arc-length LUT so dust is evenly spread along the ribbon
  const LUT = 192;
  const lutArc = new Float64Array(LUT + 1);
  const lutU = new Float64Array(LUT + 1);
  const pts = new Float64Array((LUT + 1) * 3);
  const p = [0, 0, 0];
  let total = 0;
  for (let i = 0; i <= LUT; i++) {
    const u = i / LUT;
    ribbonPointAt(u, tree, p);
    pts[i * 3] = p[0]; pts[i * 3 + 1] = p[1]; pts[i * 3 + 2] = p[2];
    if (i > 0) {
      const dx = pts[i * 3] - pts[i * 3 - 3];
      const dy = pts[i * 3 + 1] - pts[i * 3 - 2];
      const dz = pts[i * 3 + 2] - pts[i * 3 - 1];
      total += Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    lutArc[i] = total;
    lutU[i] = u;
  }

  const warmHex = ["#FFDA9B", "#FFEBC5", "#FFF2D6", "#E9B56D", "#FFD08A", "#FFE3B0"];
  const coolHex = ["#9BD9F0", "#CFEFFF", "#E8F9FF"];
  const warm = warmHex.map((h) => new THREE.Color(h));
  const cool = coolHex.map((h) => new THREE.Color(h));

  const frame = makeFrameScratch();
  const dome = RIBBON_SPEC.dome;
  for (let i = 0; i < count; i++) {
    // stratified over arc length → same density on the narrow crown and the wide skirt
    const target = ((i + rng()) / count) * total;
    let lo = 0;
    let hi = LUT;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (lutArc[mid] <= target) lo = mid; else hi = mid;
    }
    const span = Math.max(1e-9, lutArc[hi] - lutArc[lo]);
    const f = (target - lutArc[lo]) / span;
    const u = lutU[lo] + (lutU[hi] - lutU[lo]) * f;

    frameAt(u, tree, frame);
    const hw = frame.half;
    const v = rng() * 2 - 1;
    const s = v * hw;
    const domeOff = dome * hw * (1 - v * v);
    const ox = frame.c[0] + frame.B[0] * s + frame.N[0] * domeOff;
    const oy = frame.c[1] + frame.B[1] * s + frame.N[1] * domeOff;
    const oz = frame.c[2] + frame.B[2] * s + frame.N[2] * domeOff;

    const kind = rng() < 0.32 ? 1 : 0;
    const size = kind ? 0.075 + rng() * 0.085 : 0.026 + rng() * 0.042;
    const coolChance = rng();
    const c = coolChance < 0.20
      ? cool[Math.floor(rng() * cool.length)]
      : warm[Math.floor(rng() * warm.length)];
    const s0 = rng(), s1 = rng(), s2 = rng(), s3 = rng();

    const base = i * 4;
    for (let k = 0; k < 4; k++) {
      const vi = base + k;
      origin[vi * 3] = ox; origin[vi * 3 + 1] = oy; origin[vi * 3 + 2] = oz;
      color[vi * 3] = c.r; color[vi * 3 + 1] = c.g; color[vi * 3 + 2] = c.b;
      corner[vi * 2] = CORNERS[k * 2];
      corner[vi * 2 + 1] = CORNERS[k * 2 + 1];
      seed[vi * 4] = s0; seed[vi * 4 + 1] = s1; seed[vi * 4 + 2] = s2; seed[vi * 4 + 3] = s3;
      param[vi * 3] = lutArc[lo] + span * f;  // world arc length at birth
      param[vi * 3 + 1] = size;
      param[vi * 3 + 2] = kind;
    }
    const o = i * 6;
    idx[o] = base; idx[o + 1] = base + 1; idx[o + 2] = base + 2;
    idx[o + 3] = base; idx[o + 4] = base + 2; idx[o + 5] = base + 3;
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(origin.slice(), 3)); // unused placeholder for three's draw count
  g.setAttribute("aOrigin", new THREE.BufferAttribute(origin, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
  g.setAttribute("aCorner", new THREE.BufferAttribute(corner, 2));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  g.setAttribute("aParam", new THREE.BufferAttribute(param, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// ─────────────────────────────────────────────────────────────
// Factory
// ─────────────────────────────────────────────────────────────

function normalizeQuality(q, fallback) {
  return q === "high" || q === "balanced" || q === "low" ? q : fallback;
}

/**
 * Create the permanent satin gift ribbon.
 *
 * @param {object} [options]
 * @param {object} options.THREE  required — the app's THREE namespace (r170 module namespace)
 * @param {{base?:number,height?:number,radius?:number}} [options.tree]
 * @param {"high"|"balanced"|"low"} [options.quality="high"]
 * @param {number} [options.seed=20261225]
 * @returns {{group:object, update:Function, setQuality:Function, dispose:Function,
 *            quality:string, counts:object, timeline:object}}
 */
export function createGiftRibbon(options) {
  const opt = options || EMPTY;
  const THREE = opt.THREE;
  if (
    !THREE ||
    typeof THREE.BufferGeometry !== "function" ||
    typeof THREE.ShaderMaterial !== "function" ||
    typeof THREE.Group !== "function" ||
    typeof THREE.Mesh !== "function" ||
    typeof THREE.BufferAttribute !== "function" ||
    typeof THREE.Color !== "function"
  ) {
    throw new Error("createGiftRibbon: pass the app's THREE namespace (THREE is required)");
  }
  const tIn = opt.tree || EMPTY;
  const tree = {
    base: Number.isFinite(tIn.base) ? tIn.base : DEFAULT_TREE.base,
    height: Number.isFinite(tIn.height) ? tIn.height : DEFAULT_TREE.height,
    radius: Number.isFinite(tIn.radius) ? tIn.radius : DEFAULT_TREE.radius,
  };
  const seedNum = Number.isFinite(opt.seed) ? opt.seed : 20261225;
  const seed = seedNum >>> 0;
  const rng = mulberry32(seed);
  let currentQuality = normalizeQuality(opt.quality, "high");
  let disposed = false;

  // ── pre-create all geometries for every quality tier ──
  const geoms = {};
  const dustGeoms = {};
  const arcs = {};
  const allGeos = [];
  for (let qi = 0; qi < 3; qi++) {
    const qn = qi === 0 ? "high" : qi === 1 ? "balanced" : "low";
    const built = buildRibbonGeometry(THREE, tree, RIBBON_QUALITY[qn]);
    geoms[qn] = built.geometry;
    arcs[qn] = built.arcLength;
    dustGeoms[qn] = buildDustGeometry(THREE, tree, DUST_COUNTS[qn], rng);
  }
  allGeos.push(geoms.high, geoms.balanced, geoms.low, dustGeoms.high, dustGeoms.balanced, dustGeoms.low);

  // ── pre-create uniforms (shared scalar objects between ribbon & dust) ──
  const U = {
    uTime: { value: 0 },
    uBeat: { value: 0 },
    uDim: { value: 1 },
    uGrow: { value: 1 },
    uGlow: { value: 0 },
    uErode: { value: 0 },
  };
  const arcU = { value: arcs[currentQuality] };
  const ribbonU = {
    uTime: U.uTime,
    uBeat: U.uBeat,
    uDim: U.uDim,
    uGrow: U.uGrow,
    uGlow: U.uGlow,
    uErode: U.uErode,
    uArcLen: arcU,
    uSeed: { value: ((seed % 1009) * 0.173 + 0.37) % 97 },
    uGold: { value: new THREE.Color(RIBBON_PALETTE.gold) },
    uChampagne: { value: new THREE.Color(RIBBON_PALETTE.champagne) },
    uAmber: { value: new THREE.Color(RIBBON_PALETTE.amber) },
    uBerry: { value: new THREE.Color(RIBBON_PALETTE.berry) },
    uBerryDeep: { value: new THREE.Color(RIBBON_PALETTE.berryDeep) },
    uFrost: { value: new THREE.Color(RIBBON_PALETTE.frost) },
    uFrostHi: { value: new THREE.Color(RIBBON_PALETTE.frostHi) },
    uIvory: { value: new THREE.Color(RIBBON_PALETTE.ivory) },
  };
  const dustU = {
    uTime: U.uTime,
    uBeat: U.uBeat,
    uDim: U.uDim,
    uGrow: U.uGrow,
    uGlow: U.uGlow,
    uErode: U.uErode,
    uArcLen: arcU,
  };

  // ── materials ──
  const ribbonMat = new THREE.ShaderMaterial({
    uniforms: ribbonU,
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    toneMapped: false,
  });
  const dustMat = new THREE.ShaderMaterial({
    uniforms: dustU,
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  // ── scene objects ──
  const group = new THREE.Group();
  group.name = "GiftRibbon";
  const ribbonMesh = new THREE.Mesh(geoms[currentQuality], ribbonMat);
  ribbonMesh.name = "GiftRibbonSatin";
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 4;
  group.add(ribbonMesh);
  const dustMesh = new THREE.Mesh(dustGeoms[currentQuality], dustMat);
  dustMesh.name = "GiftRibbonDust";
  dustMesh.frustumCulled = false;
  dustMesh.renderOrder = 5;
  group.add(dustMesh);
  group.visible = true;

  /**
   * update(time, {intro, mix, beat, dim}) — pure scalar writes, zero allocations.
   * All fields are optional (defaults: intro=1, mix=0, beat=0, dim=1).
   */
  function update(time, opts) {
    if (disposed) return;
    const o = opts || EMPTY;
    const tv = Number(time);
    const tm = Number.isFinite(tv) && tv > 0 ? tv : 0;
    let iv = o.intro === undefined ? 1 : Number(o.intro);
    let mv = o.mix === undefined ? 0 : Number(o.mix);
    let bv = o.beat === undefined ? 0 : Number(o.beat);
    let dv = o.dim === undefined ? 1 : Number(o.dim);
    if (!Number.isFinite(iv)) iv = 1;
    if (!Number.isFinite(mv)) mv = 0;
    if (!Number.isFinite(bv)) bv = 0;
    if (!Number.isFinite(dv)) dv = 1;
    iv = clamp01(iv);
    mv = clamp01(mv);
    bv = bv < 0 ? 0 : bv > 1.5 ? 1.5 : bv;
    dv = clamp01(dv);

    U.uTime.value = tm;
    U.uBeat.value = bv;
    U.uDim.value = dv;
    const grow = ribbonIntroGrow(iv);
    U.uGrow.value = grow;
    U.uGlow.value = ribbonIntroGlow(iv);
    const erode = ribbonBreakAmount(mv);
    U.uErode.value = erode;
    group.visible = grow > 0.0005 && erode < 0.9995 && dv > 0.002;
  }

  /** Switch to a pre-built geometry tier — no geometry rebuild, no allocations. */
  function setQuality(q) {
    if (disposed) return currentQuality;
    const next = normalizeQuality(q, currentQuality);
    if (next === currentQuality) return currentQuality;
    currentQuality = next;
    ribbonMesh.geometry = geoms[next];
    dustMesh.geometry = dustGeoms[next];
    arcU.value = arcs[next];
    return currentQuality;
  }

  /** Idempotent teardown: unlink from the scene, dispose geometries + materials. */
  function dispose() {
    if (disposed) return;
    disposed = true;
    group.visible = false;
    if (group.parent && typeof group.parent.remove === "function") group.parent.remove(group);
    for (let i = 0; i < allGeos.length; i++) allGeos[i].dispose();
    ribbonMat.dispose();
    dustMat.dispose();
    allGeos.length = 0;
    if (typeof group.clear === "function") group.clear();
    else while (group.children.length) group.remove(group.children[0]);
  }

  return {
    group,
    update,
    setQuality,
    dispose,
    get quality() {
      return currentQuality;
    },
    get counts() {
      return { segments: RIBBON_QUALITY[currentQuality], dust: DUST_COUNTS[currentQuality], rows: ROW_V.length };
    },
    timeline: RIBBON_TIMELINE,
  };
}

export default createGiftRibbon;
