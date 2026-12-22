/**
 * star-altar.js — 《星愿来信》星坛入场底座 ·「星尘涟漪坛」
 * ============================================================================
 * 独立、零 import 的 Three.js 模块（factory 接收宿主的 THREE，兼容 r170 与 app 的
 * HalfFloat composer / OutputPass / 选择性 bloom，不触碰相机、DOM 或别人的对象）。
 *
 * 它不是一座石台，而是树下的一场落星仪式：
 *   · 0.25s 起，一弯银白细丝沿星坛前缘潜行（1.20s 绕成完整细环），由真实悬浮尘粒
 *     与一层极薄的光丝共同描出；彗星 1.55s 落在它的前右缘 (0.85, 3.35)。
 *   · 1.55s 触地瞬间，冲击点亮落点，三圈涟漪自落点向外漾开；每一粒星尘都在被波前
 *     扫过、或按距离/随机延迟后，沿着自己所属的环带从微微抬起、旋移的碎星中「凝」
 *     回轨道（不是散成一盘白雾，间隙与断弧全程保留；至 3.5s）。
 *   · 坛面不是同心圆：约 6.05 外径的霜银外环（绕在礼物/提灯之外，常驻也清晰可辨）、
 *     三股冰蓝辫带、紫蓝断弧、紫蓝内环、八瓣花窗/罗盘与六道向上卷起的拱尘，共处一套
 *     差速慢转里。花窗花瓣向外翻起，拱尘离地近 1m；冷蓝/淡紫/银白对比着墨夜雪地，
 *     金只留给少数菱形节点、主刻度与入场金尘。
 *   · 2.2–5.75s 冷杉自下而上醒来，坛沿先泛暖、略向内收束；一小部分烛金/香槟色的
 *     火星从外缘跃起，沿着入场螺旋（4.3 圈、R0=radius+0.95、自 base+0.22 升至星顶）
 *     贴着螺旋光头后方 0.02–0.56s 的错位一路往上接；另有更短的坛缘浮金。6.75s 前
 *     全部熄去（接螺旋的那批在 5.75s 冠闪前散尽），8.1s 时整个星坛已经
 *     与常驻态完全一致（涟漪、暖光、收束都归零，只剩克制的慢转与明灭）。
 *
 * 调用契约（在 composer.render() 之前、每帧一次）：
 * @example
 *   import { createStarAltar } from "./star-altar.js";
 *
 *   const starAltar = createStarAltar({
 *     THREE,
 *     tree: TREE,                // { base: -5, height: 11.2, radius: 4.28, ... }
 *     quality: activeTierName,   // "high" | "balanced" | "low"
 *     seed: 20261225,
 *   });
 *   scene.add(starAltar.group);  // group.name === "StarAltar"；自身定位在 y = tree.base - 0.18
 *
 *   // renderFrame(dt) 中，sceneDim / introLive / state 等沿用 app.js 现有变量：
 *   starAltar.update(
 *     introLive ? ie : 8.4,      // elapsedSeconds：仅 live 入场有意义，0..8.4
 *     time,                      // timeSeconds：持续增长的世界秒；reduced 时内部冻结为 0
 *     {
 *       steady: !introLive,      // true → 直接绘制完成态的常驻星坛（skipintro / 再访 / 导出）
 *       mix: state.mix,          // galaxy 过渡 0..1 → 约 0.04..0.48 间星坛干净散尽
 *       dim: sceneDim,           // 聚焦 0.26（默认 1）
 *       reduced: prefersReduced(), // true → 始终为完成态 + 动画时钟冻结（无旋转/闪烁）
 *       exporting: state.exporting, // true → 强制常驻完成态（明信片/短片不会只剩空底座）
 *     }
 *   );
 *
 *   // replayIntro() 中可在 entranceFx.reset() 旁调用 starAltar.reset()：
 *   // reset() 把模块恢复成创建时的初态——完成态的安静星坛（steady=true, time=0, mix=0,
 *   // dim=1）。紧接着 renderFrame 会以 steady=false、elapsed=0 开始重播，银丝在 0.25s 才
 *   // 重新出现。?skipintro / 普通再访 / 静态导出不需要 reset，只要 steady=true 即可。
 *
 *   // 画质切换（不会分配任何新对象；无效名字保持当前档）：
 *   starAltar.setQuality(activeTierName);
 *   // 卸载：幂等，摘除 group，释放全部 geometry / material（模块不创建任何纹理）：
 *   starAltar.dispose();
 *
 * 返回对象：
 *   { group, update, reset, setQuality, dispose,
 *     get quality(), get counts(), getState(), uniforms, layers, timeline, palette }
 *   counts 为 { bands, filigree, sparks, total }（当前档）；uniforms 暴露共享 uniform
 *   对象（如调 `starAltar.uniforms.uGain.value = 0.86` 做整体亮度微调；只有 uGain 供
 *   外部实时微调，其余共享 uniform 每帧由 update() 覆写）。
 *
 * 四层 / 四次 draw call（全是 transparent + AdditiveBlending + depthWrite:false +
 * depthTest:true + toneMapped:false + DoubleSide；不写深度、不做无深度叠画）：
 *   1 StarAltarVeil     renderOrder 1  柔光霜池 / 彩窗外晕 / 细丝 / 涟漪波前 shader 圆盘
 *   2 StarAltarBands    renderOrder 2  主星尘带、花窗、拱尘、漫游浮尘（Instanced 广告牌）
 *   3 StarAltarFiligree renderOrder 3  银丝、菱形节点、刻度、花脉、亮点（Instanced 广告牌）
 *   4 StarAltarSparks   renderOrder 3  入场专用金尘/香槟火星/少量冰蓝接续尘（Instanced 广告牌）
 *   全部在入场高亮层（renderOrder 7–15）与礼带/礼盒等不透明实体之下/之间，不盖住它们；
 *   entry sigil 的 renderOrder 2 与 Bands 同层，但两者均为加法且无深度写入，互不冲突。
 *
 * 画质（所有三档的几何/typed arrays 在 create 时一次建好，setQuality 只换引用）：
 *   high     12,800 = bands 10,496 + filigree 1,920 + sparks 384
 *   balanced  8,200 = bands  6,720 + filigree 1,240 + sparks 240
 *   low       4,600 = bands  3,792 + filigree   688 + sparks 120
 *   几何无贴图（textures=[]）。峰值 51,200 个顶点（四边广告牌）；实例属性约 0.91 MB(高) /
 *   0.59 MB(中) / 0.33 MB(低)，加 10 个小 geometry 外壳，无任何纹理内存。
 *
 * 共享 uniforms（api.uniforms / 每个 ShaderMaterial.uniforms 共用同一批 {value} 对象）：
 *   uTime      有效动画时钟（reduced 时恒 0）            uElapsed  live 秒（steady=8.4）
 *   uLive      1=入场重播中，0=完成态/常驻               uWake    2.2→5.95s 坛沿暖光包络
 *   uGather    4.35→7.45s 收束包络                       uSettle  5.8→8.1s 平静化进度 (steady=1)
 *   uRipple    1.55→7.9s 涟漪存在包络                    uFade    galaxy 淡出 (mix 0.04..0.48)
 *   uDim       聚焦衰减 (0..1，默认 1)                    uGain    全局亮度微调 (默认 0.92)
 *   uHit       vec2 落点局部 xz（树半径缩放后 0.85,3.35）
 *   uSilver, uIce, uIcePale, uGlacier, uLavender, uLavenderDeep, uGold, uChampagne
 *              vec3 线性空间色（new THREE.Color(hex)）
 * 仅 Veil：uVeilR, uLayoutScale。仅 Sparks：uSpiralR0, uSpiralY0, uSpiralRise, uTreeScale。
 * 它们全部由 update() 写入标量；update 零 new、不调用 Math.random、不重传几何。
 *
 * 纯数学 / 蓝图导出（Node 可直接 import，不依赖 Three 或 DOM；单测见
 * tests/star-altar.test.mjs）：
 *   ALTAR_TIMELINE, ALTAR_QUALITY, ALTAR_BREAKDOWN, ALTAR_PALETTE, ALTAR_LAYOUT, ALTAR_DEFAULT_GAIN
 *   normalizeAltarQuality(name) / altarQualityCounts(name) / altarBandAllocation(total)
 *   altarTreeMetrics(tree) / altarGalaxyFade(mix) / altarDimGain(dim)
 *   altarWhisper(t) / altarWhisperPresence(t) / altarFormation(t) / altarWake(t)
 *   altarGather(t) / altarSettle(t) / altarRipple(t) / altarPhase(elapsed)
 *   altarWhisperRadius(theta, scale) / altarRippleRadius(age, scale)
 *   createAltarBlueprint(quality, seed, tree) → { bands, filigree, sparks, ...typed arrays }
 *   createStarAltar({ THREE, tree, quality, seed }) / default export
 * ============================================================================
 */

// ─────────────────────────────────────────────────────────────
// Public constants
// ─────────────────────────────────────────────────────────────

/** Timeline aligned to entrance.js (copied, no import): comet lands 1.55, total 8.4. */
export const ALTAR_TIMELINE = Object.freeze({
  duration: 8.4,
  cometStart: 0.15,
  whisperStart: 0.25,
  sigilStart: 1.05,
  whisperFull: 1.2,
  whisperEnd: 1.52,
  cometEnd: 1.55,
  bloomStart: 1.55,
  bloomEnd: 3.5,
  wakeStart: 2.2,
  spiralStart: 2.2,
  wakePeak: 2.95,
  wakeFallStart: 4.95,
  spiralEnd: 5.75,
  crownAt: 5.75,
  sigilEnd: 2.65,
  gatherStart: 4.35,
  gatherPeak: 5.75,
  settleStart: 5.8,
  wakeEnd: 5.95,
  sparkEnd: 6.75,
  gatherEnd: 7.45,
  rippleEnd: 7.9,
  settleEnd: 8.1,
});

export const ALTAR_QUALITY = Object.freeze({ high: 12800, balanced: 8200, low: 4600 });

export const ALTAR_BREAKDOWN = Object.freeze({
  high: Object.freeze({ bands: 10496, filigree: 1920, sparks: 384, total: 12800 }),
  balanced: Object.freeze({ bands: 6720, filigree: 1240, sparks: 240, total: 8200 }),
  low: Object.freeze({ bands: 3792, filigree: 688, sparks: 120, total: 4600 }),
});

/** 冷杉墨夜蓝里的银白 / 冰蓝 / 浅紫蓝，只借一点点烛金。sRGB hex。 */
export const ALTAR_PALETTE = Object.freeze({
  silver: "#ECF4FF",
  ice: "#62C4FF",
  icePale: "#B3E5FF",
  glacier: "#4A86FF",
  lavender: "#8E9BFF",
  lavenderDeep: "#6E7BF0",
  gold: "#FFD089",
  champagne: "#FFE0AC",
});

/** Default global light gain (also exposed live as api.uniforms.uGain). */
export const ALTAR_DEFAULT_GAIN = 0.92;

export const ALTAR_LAYOUT = Object.freeze({
  groundOffset: -0.18,
  veilRadius: 6.55,
  hit: Object.freeze([0.85, 3.35]),
  rippleSpeed: 3.2,
  rippleEase: 0.18,
  bands: Object.freeze({
    outer: Object.freeze({ radius: 6.05, width: 0.11 }),
    main: Object.freeze({ radius: 4.10, width: 0.30, strandGap: 0.135, wave: 0.052 }),
    broken: Object.freeze({ radius: 3.40, width: 0.085 }),
    inner: Object.freeze({ radius: 2.56, width: 0.10 }),
    innerHair: Object.freeze({ radius: 2.24, width: 0.075 }),
    rosette: Object.freeze({ base: 0.62, tip: 1.92, halfAngle: 0.30, count: 8, phase: 0.18 }),
    arches: Object.freeze({
      radius: 4.68,
      pull: 0.28,
      rise: 0.95,
      span: 0.46,
      centers: Object.freeze([0.55, 1.58, 2.62, 3.68, 4.76, 5.82]),
    }),
    shares: Object.freeze({
      outer: 0.16,
      main: 0.28,
      broken: 0.16,
      inner: 0.12,
      rosette: 0.20,
      ambient: 0.08,
    }),
    archShareOfAmbient: 0.35,
  }),
  filigree: Object.freeze({
    whisperRadius: 3.76,
    whisperStartAngle: 1.30,
    outerNodeRadius: 6.16,
    tickRings: Object.freeze([
      Object.freeze({ radius: 5.72, omega: 0.021, majorEvery: 6, offset: 0.07, color: "silver" }),
      Object.freeze({ radius: 3.63, omega: 0.058, majorEvery: 8, offset: 0.04, color: "icePale" }),
      Object.freeze({ radius: 2.95, omega: -0.070, majorEvery: 8, offset: -0.02, color: "lavender" }),
      Object.freeze({ radius: 2.19, omega: -0.078, majorEvery: 6, offset: 0.06, color: "ice" }),
    ]),
    shares: Object.freeze({ whisper: 0.13, nodes: 0.04, ticks: 0.30, veins: 0.17, glints: 0.36 }),
  }),
  spiral: Object.freeze({
    turns: 4.3,
    theta0: 0.55,
    radiusOffset: 0.95,
    yOffset: 0.22,
    conePower: 1.08,
    bulge: 0.10,
  }),
});

// ─────────────────────────────────────────────────────────────
// Pure math (no Three / DOM) — shared by blueprint, tests and shader contract
// ─────────────────────────────────────────────────────────────

const TAU = Math.PI * 2;
const PI = Math.PI;
const DEFAULT_TREE = Object.freeze({ base: -5, height: 11.2, radius: 4.28 });
const TIER_NAMES = Object.freeze(["high", "balanced", "low"]);
const TIER_SALT = Object.freeze({ high: 0x1a2b, balanced: 0x3c4d, low: 0x5e6f });
const LAYER_SALT = Object.freeze({ bands: 0x1b873593, filigree: 0x85ebca6b, sparks: 0xc2b2ae35 });
const DEFAULT_SEED = 20261225;
const EMPTY_OPTIONS = Object.freeze({ steady: true });
const RESET_OPTIONS = Object.freeze({ steady: true, mix: 0, dim: 1 });

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}
function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
function fract(x) {
  return x - Math.floor(x);
}
function smooth01(t) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}
function sstep(a, b, x) {
  return smooth01((x - a) / (b - a));
}
function timeValue(t) {
  return Number.isFinite(t) && t > 0 ? t : 0;
}
function durationValue(t) {
  const x = timeValue(t);
  return x > ALTAR_TIMELINE.duration ? ALTAR_TIMELINE.duration : x;
}
function mulberry32(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Approximately N(0,1) using four uniforms (same recipe as entrance.js, deterministic). */
function bell(rng) {
  return (rng() + rng() + rng() + rng() - 2) * 1.7320508075688772;
}
function angularDistance(a, b) {
  let d = Math.abs(a - b) % TAU;
  return d > PI ? TAU - d : d;
}
function inAngularGaps(theta, gaps) {
  for (let i = 0; i < gaps.length; i++) {
    if (angularDistance(theta, gaps[i][0]) < gaps[i][1]) return true;
  }
  return false;
}
function sampleTheta(rng, gaps, bridgeProb) {
  let theta = rng() * TAU;
  if (inAngularGaps(theta, gaps) && rng() > bridgeProb) {
    for (let k = 0; k < 6; k++) {
      theta = rng() * TAU;
      if (!inAngularGaps(theta, gaps)) break;
    }
  }
  return theta;
}
function hexToLinear(hex) {
  const h = String(hex).replace("#", "");
  const f = (v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return [
    f(parseInt(h.slice(0, 2), 16)),
    f(parseInt(h.slice(2, 4), 16)),
    f(parseInt(h.slice(4, 6), 16)),
  ];
}

/** Sanitises a tier name; unknown names fall back to "high". */
export function normalizeAltarQuality(name) {
  return name === "balanced" || name === "low" || name === "high" ? name : "high";
}

/** Returns a fresh copy of the breakdown for a tier (unknown → high). */
export function altarQualityCounts(name) {
  const b = ALTAR_BREAKDOWN[normalizeAltarQuality(name)];
  return { bands: b.bands, filigree: b.filigree, sparks: b.sparks, total: b.total };
}

/** World anchors derived from the app's TREE; groundY is ENTRANCE's GROUND_Y = base - 0.18. */
export function altarTreeMetrics(tree) {
  const src = tree || {};
  const base = Number.isFinite(src.base) ? src.base : DEFAULT_TREE.base;
  const height = Number.isFinite(src.height) && src.height > 0 ? src.height : DEFAULT_TREE.height;
  const radius = Number.isFinite(src.radius) && src.radius > 0 ? src.radius : DEFAULT_TREE.radius;
  const scale = clamp(radius / DEFAULT_TREE.radius, 0.7, 1.35);
  return {
    base,
    height,
    radius,
    groundY: base + ALTAR_LAYOUT.groundOffset,
    scale,
    crownY: base + height + 0.5,
    hitX: ALTAR_LAYOUT.hit[0] * scale,
    hitZ: ALTAR_LAYOUT.hit[1] * scale,
    spiralR0: radius + ALTAR_LAYOUT.spiral.radiusOffset,
    spiralY0: ALTAR_LAYOUT.spiral.yOffset - ALTAR_LAYOUT.groundOffset, // local y above altar plane
    spiralRise: (height + 0.68) - (ALTAR_LAYOUT.spiral.yOffset - ALTAR_LAYOUT.groundOffset),
  };
}

/** Galaxy erosion: 1 below mix=.04, 0 at/above .48, smooth and strictly decreasing in between. */
export function altarGalaxyFade(mix) {
  const x = Number.isFinite(mix) ? mix : 0;
  return 1 - sstep(0.04, 0.48, x);
}

/** Focus dimming curve matching the shaders: pow(clamp(dim,0,1), 1.2). */
export function altarDimGain(dim) {
  const x = Number.isFinite(dim) ? dim : 1;
  return Math.pow(clamp01(x), 1.2);
}

/** 0.25→1.20s: how much of the opening silver ring has been traced (0..1). */
export function altarWhisper(t) {
  return sstep(ALTAR_TIMELINE.whisperStart, ALTAR_TIMELINE.whisperFull, timeValue(t));
}

/** Visible envelope of the opening silver ring: rises at .25s, gone by 1.52s. */
export function altarWhisperPresence(t) {
  const x = timeValue(t);
  return (
    sstep(ALTAR_TIMELINE.whisperStart, ALTAR_TIMELINE.whisperStart + 0.07, x) *
    (1 - sstep(ALTAR_TIMELINE.whisperFull - 0.02, ALTAR_TIMELINE.whisperEnd, x))
  );
}

/** Global particle bloom progress 1.55→3.50s (particles stagger inside this window). */
export function altarFormation(t) {
  return sstep(ALTAR_TIMELINE.bloomStart, ALTAR_TIMELINE.bloomEnd, timeValue(t));
}

/** Warm wake at the rim while the fir wakes: 0 before 2.2, plateau 2.95–4.95, 0 at 5.95. */
export function altarWake(t) {
  const x = timeValue(t);
  return (
    sstep(ALTAR_TIMELINE.wakeStart, ALTAR_TIMELINE.wakePeak, x) *
    (1 - sstep(ALTAR_TIMELINE.wakeFallStart, ALTAR_TIMELINE.wakeEnd, x))
  );
}

/** Late inward gathering envelope: 4.35→5.75 rise, holds to 5.8, fades out by 7.45. */
export function altarGather(t) {
  const x = timeValue(t);
  const peak = ALTAR_TIMELINE.gatherPeak;
  return sstep(ALTAR_TIMELINE.gatherStart, peak, x) * (1 - sstep(peak + 0.05, ALTAR_TIMELINE.gatherEnd, x));
}

/** Calming progress 5.8→8.1s (steady/reduced are 1). */
export function altarSettle(t) {
  return sstep(ALTAR_TIMELINE.settleStart, ALTAR_TIMELINE.settleEnd, timeValue(t));
}

/** Ripple presence envelope: rises across the 1.55s touchdown, fades 5.8→7.9s to zero. */
export function altarRipple(t) {
  const x = timeValue(t);
  return (
    sstep(ALTAR_TIMELINE.cometEnd - 0.012, ALTAR_TIMELINE.cometEnd + 0.02, x) *
    (1 - sstep(ALTAR_TIMELINE.settleStart, ALTAR_TIMELINE.rippleEnd, x))
  );
}

/**
 * All scalar envelopes at an elapsed time. Returns a fresh object (for tests/debug only;
 * update() writes the individual scalars directly so it never allocates).
 */
export function altarPhase(elapsed) {
  const t = durationValue(elapsed);
  return {
    elapsed: t,
    whisper: altarWhisper(t),
    whisperPresence: altarWhisperPresence(t),
    formation: altarFormation(t),
    wake: altarWake(t),
    gather: altarGather(t),
    settle: altarSettle(t),
    ripple: altarRipple(t),
  };
}

/** Wavy silver whisper ring radius in design units (scale 1 = 4.28 world radius tree). */
export function altarWhisperRadius(theta, scale = 1) {
  const a = Number.isFinite(theta) ? theta : 0;
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return (ALTAR_LAYOUT.filigree.whisperRadius + 0.026 * Math.sin(3 * a + 0.8) + 0.010 * Math.sin(5 * a - 0.4)) * s;
}

/** Expanding ripple wavefront radius (matches veil fragment shader; scale = tree radius scale). */
export function altarRippleRadius(age, scale = 1) {
  const a = Number.isFinite(age) && age > 0 ? age : 0;
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return ALTAR_LAYOUT.rippleSpeed * (a + ALTAR_LAYOUT.rippleEase * Math.sqrt(a)) * s;
}

/** Exact integer allocation of bands for any particle total (shares in ALTAR_LAYOUT.bands). */
export function altarBandAllocation(total) {
  const t = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const sh = ALTAR_LAYOUT.bands.shares;
  const outer = Math.round(t * sh.outer);
  const main = Math.round(t * sh.main);
  const broken = Math.round(t * sh.broken);
  const inner = Math.round(t * sh.inner);
  const rosette = Math.round(t * sh.rosette);
  return { outer, main, broken, inner, rosette, ambient: t - outer - main - broken - inner - rosette };
}

// ─────────────────────────────────────────────────────────────
// Deterministic blueprint (creation-time typed arrays only; no Three needed)
// ─────────────────────────────────────────────────────────────

const LINEAR_COLORS = {};
for (const key of Object.keys(ALTAR_PALETTE)) LINEAR_COLORS[key] = hexToLinear(ALTAR_PALETTE[key]);

const COLOR_MIX = Object.freeze({
  outer: [["silver", 0.42], ["icePale", 0.28], ["ice", 0.24], ["champagne", 0.06]],
  main: [["ice", 0.50], ["icePale", 0.16], ["glacier", 0.08], ["silver", 0.12], ["lavender", 0.11], ["gold", 0.03]],
  broken: [["lavender", 0.40], ["glacier", 0.08], ["ice", 0.24], ["silver", 0.16], ["icePale", 0.12]],
  inner: [["lavender", 0.48], ["lavenderDeep", 0.22], ["ice", 0.14], ["silver", 0.12], ["gold", 0.04]],
  rosette: [["silver", 0.26], ["icePale", 0.22], ["lavender", 0.30], ["ice", 0.18], ["gold", 0.04]],
  ambient: [["lavender", 0.32], ["glacier", 0.10], ["icePale", 0.22], ["silver", 0.15], ["ice", 0.19], ["champagne", 0.02]],
  arch: [["lavender", 0.30], ["icePale", 0.24], ["silver", 0.22], ["ice", 0.22], ["champagne", 0.02]],
  whisper: [["silver", 0.72], ["icePale", 0.22], ["ice", 0.06]],
  node: [["silver", 0.36], ["icePale", 0.26], ["ice", 0.16], ["lavender", 0.15], ["champagne", 0.07]],
  vein: [["icePale", 0.32], ["silver", 0.26], ["lavender", 0.31], ["ice", 0.08], ["gold", 0.03]],
  glint: [["silver", 0.34], ["icePale", 0.22], ["ice", 0.17], ["lavender", 0.17], ["champagne", 0.07], ["glacier", 0.03]],
});

const OUTER_GAPS = Object.freeze([[0.72, 0.14], [2.35, 0.17], [3.75, 0.10], [5.35, 0.15]]);
const MAIN_GAPS = Object.freeze([[0.18, 0.10], [2.22, 0.12], [4.35, 0.09]]);
const BROKEN_ARCS = Object.freeze([
  [0.18, 0.95], [1.30, 1.92], [2.18, 2.72], [3.08, 3.88],
  [4.15, 4.62], [4.95, 5.60], [5.80, 6.02],
]);
const INNER_GAPS = Object.freeze(
  Array.from({ length: 8 }, (_, k) => [
    ALTAR_LAYOUT.bands.rosette.phase + (k + 0.5) * TAU / 8,
    0.095,
  ])
);

function pickColor(rng, spec) {
  let r = rng();
  for (let i = 0; i < spec.length; i++) {
    r -= spec[i][1];
    if (r <= 0) return LINEAR_COLORS[spec[i][0]];
  }
  return LINEAR_COLORS[spec[spec.length - 1][0]];
}

function makeLayerArrays(count) {
  return {
    count,
    anchor: new Float32Array(count * 3),
    color: new Float32Array(count * 3),
    look: new Float32Array(count * 4),
    orbit: new Float32Array(count * 4),
    cue: new Float32Array(count * 4),
  };
}

/**
 * Layer writer. All inputs are design units (scale=1, world radius 4.28 tree); the writer
 * scales lengths/radii/radial-drift by metrics.scale and bakes local coordinates + ripple
 * delay + bloom cue, so the shader needs no per-particle CPU update.
 */
function createLayerWriter(layer, rng, metrics) {
  const rs = metrics.scale;
  let idx = 0;
  return {
    add(rNorm, theta, yNorm, col, sizeBase, bright, kind, omega, bobBase, driftBase, flags, cueOverride, cueBoost) {
      if (idx >= layer.count) return;
      const rr = Math.max(0, rNorm) * rs;
      const px = Math.cos(theta) * rr;
      const pz = Math.sin(theta) * rr;
      const py = Math.max(0, yNorm) * rs;
      const dx = px - metrics.hitX;
      const dz = pz - metrics.hitZ;
      const dist = Math.sqrt(dx * dx + dz * dz);
      const o3 = idx * 3;
      const o4 = idx * 4;
      layer.anchor[o3] = px;
      layer.anchor[o3 + 1] = py;
      layer.anchor[o3 + 2] = pz;
      layer.color[o3] = col[0];
      layer.color[o3 + 1] = col[1];
      layer.color[o3 + 2] = col[2];
      layer.look[o4] = sizeBase * rs;
      layer.look[o4 + 1] = bright;
      layer.look[o4 + 2] = kind;
      layer.look[o4 + 3] = rng();
      layer.orbit[o4] = omega;
      layer.orbit[o4 + 1] = bobBase * rs;
      layer.orbit[o4 + 2] = rng();
      layer.orbit[o4 + 3] = driftBase * rs;
      let cue = cueOverride == null
        ? clamp01(0.04 + 1.08 * (dist / (10.4 * rs)) + 0.12 * rng())
        : cueOverride;
      cue = clamp01(cue + (cueBoost || 0));
      const delay = Math.max(0, dist / (ALTAR_LAYOUT.rippleSpeed * rs) + (rng() - 0.5) * 0.08);
      layer.cue[o4] = cue;
      layer.cue[o4 + 1] = delay;
      layer.cue[o4 + 2] = clamp01(rr / (6.35 * rs));
      layer.cue[o4 + 3] = flags ? 1 : 0;
      idx++;
    },
    finish(label) {
      if (idx !== layer.count) {
        throw new Error(`star-altar blueprint: ${label} wrote ${idx}/${layer.count} particles`);
      }
    },
  };
}

function buildBandLayer(count, rng, metrics) {
  const layer = makeLayerArrays(count);
  const w = createLayerWriter(layer, rng, metrics);
  const alloc = altarBandAllocation(count);
  const L = ALTAR_LAYOUT.bands;
  const P = L.rosette;
  const A = L.arches;

  // A · signature outer silver-ice rim at r≈6.05 (wraps outside the gift/lantern cluster).
  // Four confident broken arcs, slightly lifted, cool silver/icePale with rare champagne.
  for (let i = 0; i < alloc.outer; i++) {
    const theta = sampleTheta(rng, OUTER_GAPS, 0.035);
    const bridge = inAngularGaps(theta, OUTER_GAPS);
    const wave = Math.sin(3 * theta + 0.7);
    const r = L.outer.radius + 0.026 * wave + 0.014 * Math.sin(5 * theta - 0.4) + bell(rng) * 0.030;
    const y = 0.060 + 0.032 * wave + 0.020 * rng();
    const roll = rng();
    let kind = 0;
    let size = lerp(0.024, 0.043, rng());
    let bright = lerp(0.18, 0.34, rng());
    if (roll < 0.075) {
      kind = 1;
      size = lerp(0.052, 0.090, rng());
      bright = lerp(0.54, 0.88, rng());
    } else if (roll < 0.165) {
      kind = 3;
      size = lerp(0.032, 0.052, rng());
      bright = lerp(0.28, 0.46, rng());
    }
    if (bridge) bright *= 0.55;
    w.add(
      r, theta, y, pickColor(rng, COLOR_MIX.outer), size, bright, kind,
      0.020 + (rng() - 0.5) * 0.005, lerp(0.016, 0.032, rng()), lerp(0.012, 0.026, rng())
    );
  }

  // B · main ice-blue belt: three thin braided currents + a soft envelope, three real gaps
  for (let i = 0; i < alloc.main; i++) {
    const theta = sampleTheta(rng, MAIN_GAPS, 0.10);
    const bridge = inAngularGaps(theta, MAIN_GAPS);
    const braid = rng() < 0.74;
    let dr;
    if (braid) {
      const strand = Math.floor(rng() * 3);
      dr = (strand - 1) * L.main.strandGap + L.main.wave * Math.sin(3 * theta + strand * 2.1 + 0.3) + bell(rng) * 0.032;
    } else {
      dr = clamp(bell(rng) * 0.15, -0.27, 0.27);
    }
    const r = L.main.radius + dr;
    const y = 0.022 + 0.022 * Math.sin(2 * theta + 0.6) + 0.016 * rng() + 0.012 * Math.abs(dr);
    const roll = rng();
    let kind = 0;
    let size = lerp(0.020, 0.036, rng());
    let bright = lerp(0.10, 0.22, rng());
    if (roll < 0.045) {
      kind = 1;
      size = lerp(0.046, 0.084, rng());
      bright = lerp(0.50, 0.84, rng());
    } else if (roll < 0.12) {
      kind = 3;
      size = lerp(0.028, 0.048, rng());
      bright = lerp(0.24, 0.40, rng());
    }
    if (bridge) bright *= 0.58;
    w.add(
      r, theta, y, pickColor(rng, COLOR_MIX.main), size, bright, kind,
      -(0.034 + rng() * 0.009), lerp(0.016, 0.034, rng()), lerp(0.012, 0.034, rng())
    );
  }

  // C · broken lavender arcs: seven unequal arcs with crisp caps and little bridge dust
  for (let i = 0; i < alloc.broken; i++) {
    let theta;
    let bridge = false;
    let cap = false;
    if (rng() < 0.95) {
      const arc = BROKEN_ARCS[Math.floor(rng() * BROKEN_ARCS.length)];
      theta = lerp(arc[0], arc[1], rng());
      cap = Math.min(theta - arc[0], arc[1] - theta) < 0.035;
    } else {
      theta = rng() * TAU;
      bridge = true;
    }
    const r = L.broken.radius + 0.028 * Math.sin(5 * theta + 0.4) + bell(rng) * 0.038;
    const y = 0.020 + 0.018 * rng();
    let kind = 0;
    let size = lerp(0.020, 0.036, rng());
    let bright = lerp(0.11, 0.24, rng());
    if (cap ? rng() < 0.36 : rng() < 0.06) {
      kind = 1;
      size = lerp(0.046, 0.082, rng());
      bright = lerp(0.50, 0.82, rng());
    } else if (rng() < 0.20) {
      kind = 3;
      size = lerp(0.028, 0.048, rng());
      bright = lerp(0.24, 0.40, rng());
    }
    if (bridge) bright *= 0.50;
    w.add(
      r, theta, y, pickColor(rng, COLOR_MIX.broken), size, bright, kind,
      0.056 + (rng() - 0.5) * 0.006, lerp(0.015, 0.032, rng()), lerp(0.010, 0.024, rng())
    );
  }

  // D · lavender inner ring + a faster pale hair orbit; eight gaps aligned to petal valleys
  for (let i = 0; i < alloc.inner; i++) {
    const hair = rng() < 0.24;
    const theta = sampleTheta(rng, INNER_GAPS, 0.04);
    const bridge = inAngularGaps(theta, INNER_GAPS);
    const baseR = hair ? L.innerHair.radius : L.inner.radius;
    const r = baseR + (hair ? 0.018 : 0.034) * Math.sin(4 * theta - 0.5) + bell(rng) * (hair ? 0.022 : 0.038);
    const y = 0.018 + 0.018 * rng() + (hair ? 0.008 : 0);
    const roll = rng();
    let kind = 0;
    let size = lerp(0.019, 0.034, rng());
    let bright = lerp(0.11, 0.24, rng());
    if (roll < 0.04) {
      kind = 1;
      size = lerp(0.044, 0.076, rng());
      bright = lerp(0.46, 0.78, rng());
    } else if (roll < 0.12) {
      kind = 3;
      size = lerp(0.026, 0.044, rng());
      bright = lerp(0.22, 0.36, rng());
    }
    if (bridge) bright *= 0.55;
    if (hair) bright *= 0.89;
    w.add(
      r, theta, y, pickColor(rng, COLOR_MIX.inner), size, bright, kind,
      (hair ? -0.084 : -0.074) + (rng() - 0.5) * 0.006,
      lerp(0.016, 0.030, rng()), lerp(0.010, 0.022, rng())
    );
  }

  // E · eight-petal rose window / compass: lifted petal outlines, quiet fill, needles, seeds
  for (let i = 0; i < alloc.rosette; i++) {
    const roll = rng();
    if (roll < 0.53) {
      // pointed petal loop: rBase -> rTip, angular half-width swells at mid-petal
      const k = Math.floor(rng() * P.count);
      const side = rng() < 0.5 ? -1 : 1;
      const u = rng();
      const wHalf = Math.pow(Math.max(0, Math.sin(PI * u)), 0.82) * P.halfAngle;
      const theta = P.phase + k * TAU / P.count + side * wHalf + bell(rng) * 0.006;
      const r = P.base + (P.tip - P.base) * u + bell(rng) * 0.012;
      const y = 0.032 + 0.14 * u + 0.08 * Math.sin(PI * u) + 0.01 * rng();
      const q = rng();
      let kind = 0;
      let size = lerp(0.020, 0.036, rng());
      let bright = lerp(0.11, 0.24, rng());
      if (q < 0.085) {
        kind = 1;
        size = lerp(0.044, 0.078, rng());
        bright = lerp(0.46, 0.80, rng());
      } else if (q < 0.24) {
        kind = 3;
        size = lerp(0.026, 0.044, rng());
        bright = lerp(0.23, 0.36, rng());
      }
      w.add(r, theta, y, pickColor(rng, COLOR_MIX.rosette), size, bright, kind, 0.044 + (rng() - 0.5) * 0.002, 0.018, 0.010);
    } else if (roll < 0.74) {
      // quiet fill inside the petals (kept thin and dim so the outline reads)
      const k = Math.floor(rng() * P.count);
      const side = rng() < 0.5 ? -1 : 1;
      const u = rng();
      const frac = Math.sqrt(rng()) * 0.86;
      const theta = P.phase + k * TAU / P.count + side * Math.pow(Math.max(0, Math.sin(PI * u)), 0.82) * P.halfAngle * frac;
      const r = P.base + (P.tip - P.base) * u + bell(rng) * 0.02;
      const y = 0.022 + 0.06 * u + 0.04 * Math.sin(PI * u) + 0.01 * rng();
      w.add(r, theta, y, pickColor(rng, COLOR_MIX.rosette), lerp(0.017, 0.030, rng()), lerp(0.065, 0.16, rng()), 0, 0.044 + (rng() - 0.5) * 0.002, 0.016, 0.008);
    } else if (roll < 0.90) {
      // compass needles between petals: outer short rays + inner stamen rays
      const k = Math.floor(rng() * P.count);
      const innerRay = rng() < 0.42;
      const r = innerRay ? 0.32 + Math.pow(rng(), 0.8) * 0.48 : 2.00 + rng() * 0.44;
      const theta = P.phase + (k + 0.5) * TAU / P.count + bell(rng) * 0.007;
      const y = 0.018 + 0.022 * rng() + (innerRay ? 0 : 0.015);
      const streak = rng() < 0.22;
      w.add(
        r, theta, y, pickColor(rng, COLOR_MIX.inner),
        streak ? lerp(0.026, 0.042, rng()) : lerp(0.019, 0.032, rng()),
        streak ? lerp(0.22, 0.36, rng()) : lerp(0.12, 0.24, rng()),
        streak ? 3 : 0, 0.044 + (rng() - 0.5) * 0.002, 0.015, 0.008
      );
    } else {
      // bright seeds gathered near the flower heart
      const theta = rng() * TAU;
      const r = (0.10 + Math.pow(rng(), 0.72) * 0.52) * (0.82 + 0.18 * Math.abs(Math.cos(4 * theta + P.phase * 4)));
      const glint = rng() < 0.25;
      w.add(
        r, theta, 0.012 + 0.024 * rng(), pickColor(rng, COLOR_MIX.rosette),
        glint ? lerp(0.040, 0.066, rng()) : lerp(0.017, 0.032, rng()),
        glint ? lerp(0.44, 0.72, rng()) : lerp(0.15, 0.30, rng()),
        glint ? 1 : 0, 0.044, 0.014, 0.006
      );
    }
  }

  // F · volumetric dust: six rising crown arches + a restrained scatter of floating motes.
  // Floating dust is deliberately sparse and kept near the ring system so dark gaps stay dark.
  const nArch = Math.round(alloc.ambient * L.archShareOfAmbient);
  const perArch = Math.max(1, Math.ceil(nArch / A.centers.length));
  for (let i = 0; i < nArch; i++) {
    const k = i % A.centers.length;
    const u = clamp((Math.floor(i / A.centers.length) + rng()) / perArch, 0, 1);
    const theta = A.centers[k] + (u - 0.5) * A.span + bell(rng) * 0.014;
    const r = A.radius - A.pull * Math.sin(PI * u) + bell(rng) * 0.045;
    const y = 0.035 + A.rise * Math.pow(Math.max(0, Math.sin(PI * u)), 1.35) + (rng() - 0.5) * 0.04;
    const roll = rng();
    let kind = 0;
    let size = lerp(0.022, 0.042, rng());
    let bright = lerp(0.11, 0.23, rng());
    if (roll < 0.08) {
      kind = 1;
      size = lerp(0.040, 0.070, rng());
      bright = lerp(0.40, 0.68, rng());
    } else if (roll < 0.19) {
      kind = 3;
      size = lerp(0.026, 0.042, rng());
      bright = lerp(0.20, 0.34, rng());
    }
    w.add(
      r, theta, y, pickColor(rng, COLOR_MIX.arch), size, bright, kind,
      0.022 + (rng() - 0.5) * 0.003, lerp(0.020, 0.045, rng()), lerp(0.012, 0.030, rng()), 0, undefined, 0.03
    );
  }
  const nFloat = alloc.ambient - nArch;
  for (let i = 0; i < nFloat; i++) {
    const theta = rng() * TAU;
    const r = Math.sqrt(lerp(1.60 * 1.60, 6.28 * 6.28, rng()));
    const high = Math.pow(rng(), 1.6);
    const y = 0.05 + high * 0.90;
    const roll = rng();
    let kind = 0;
    let size;
    let bright;
    if (roll < 0.70) {
      size = lerp(0.022, 0.044, rng());
      bright = lerp(0.070, 0.16, rng()) * (1.0 - 0.30 * high);
    } else if (roll < 0.90) {
      size = lerp(0.060, 0.115, rng());
      bright = lerp(0.022, 0.055, rng());
    } else if (roll < 0.96) {
      kind = 1;
      size = lerp(0.040, 0.072, rng());
      bright = lerp(0.32, 0.58, rng());
    } else {
      kind = 3;
      size = lerp(0.026, 0.042, rng());
      bright = lerp(0.14, 0.25, rng());
    }
    w.add(
      r, theta, y, pickColor(rng, COLOR_MIX.ambient), size, bright, kind,
      (rng() < 0.5 ? -1 : 1) * lerp(0.018, 0.045, rng()),
      lerp(0.05, 0.15, rng()), lerp(0.03, 0.10, rng()), 0, undefined, 0.10
    );
  }

  w.finish("bands");
  return layer;
}

function buildFiligreeLayer(count, rng, metrics) {
  const layer = makeLayerArrays(count);
  const w = createLayerWriter(layer, rng, metrics);
  const F = ALTAR_LAYOUT.filigree;
  const L = ALTAR_LAYOUT.bands;
  const P = L.rosette;
  const sh = F.shares;
  const cW = Math.round(count * sh.whisper);
  const cN = Math.round(count * sh.nodes);
  const cT = Math.round(count * sh.ticks);
  const cV = Math.round(count * sh.veins);
  const cG = count - cW - cN - cT - cV;

  // 1 · opening silver whisper ring (two interleaved tracks riding the wavy hairline)
  for (let i = 0; i < cW; i++) {
    const track = i % 2;
    const theta = (i / cW) * TAU + (track ? 0.011 : 0);
    const r = altarWhisperRadius(theta, 1) + (track ? 0.024 : -0.024) + bell(rng) * 0.010;
    const roll = rng();
    let kind = 0;
    let size = lerp(0.028, 0.048, rng());
    let bright = lerp(0.34, 0.56, rng());
    if (i % 43 === 0) {
      kind = 2;
      size = lerp(0.062, 0.084, rng());
      bright = 0.86;
    } else if (roll < 0.22) {
      kind = 1;
      size = lerp(0.050, 0.080, rng());
      bright = lerp(0.52, 0.76, rng());
    }
    if (track) bright *= 0.80;
    w.add(
      r, theta, 0.018 + 0.018 * Math.sin(2 * theta + track), pickColor(rng, COLOR_MIX.whisper),
      size, bright, kind, 0.022 + (rng() - 0.5) * 0.002, 0.010 + 0.012 * rng(), 0.006 + 0.008 * rng(),
      1, 0.015 + 0.065 * rng(), 0
    );
  }

  // 2 · cut-diamond nodes: outer bezel, petal tips, inner ring, arc caps, valleys, heart
  const nodeSlots = [];
  const pushSlots = (limit, makeSlot) => {
    for (let j = 0; j < limit && nodeSlots.length < cN; j++) nodeSlots.push(makeSlot(j));
  };
  pushSlots(24, (j) => {
    const theta = j / 24 * TAU;
    const major = j % 3 === 0; // eight compass stations: 0, 45, 90 ... 315 degrees
    return {
      theta,
      r: F.outerNodeRadius + 0.014 * Math.cos(4 * theta),
      y: 0.085 + 0.024 * Math.sin(3 * theta + 0.7),
      omega: 0.020,
      size: major ? 0.102 : 0.074,
      major,
    };
  });
  pushSlots(8, (j) => {
    const theta = P.phase + j * TAU / 8;
    return { theta, r: P.tip + 0.03, y: 0.235, omega: 0.044, size: 0.086, major: true, nodeOffset: 0.10 };
  });
  pushSlots(8, (j) => ({
    theta: P.phase + (j + 0.5) * TAU / 8, r: L.innerHair.radius + 0.015, y: 0.032, omega: -0.08, size: 0.066, major: false,
  }));
  pushSlots(12, (j) => ({
    theta: j / 12 * TAU + 0.26, r: L.broken.radius + 0.025, y: 0.036, omega: 0.056, size: 0.064, major: j % 3 === 0,
  }));
  pushSlots(8, (j) => ({
    theta: P.phase + (j + 0.5) * TAU / 8, r: L.rosette.base + 0.035, y: 0.024, omega: 0.044, size: 0.054, major: false,
  }));
  pushSlots(4, (j) => ({
    theta: P.phase + j * TAU / 4, r: 0.36, y: 0.026, omega: 0.044, size: 0.052, major: false, nodeOffset: 0.05,
  }));
  const extraNodes = Math.max(1, cN - nodeSlots.length);
  pushSlots(cN - nodeSlots.length, (j) => ({
    theta: j / extraNodes * TAU + 0.43, r: F.outerNodeRadius - 0.055, y: 0.070, omega: 0.020, size: 0.046, major: false,
  }));
  for (let j = 0; j < nodeSlots.length; j++) {
    const s = nodeSlots[j];
    const useWarm = j === 6 || j === 18 || j === 36 || j === 61; // only a handful of candle-gold stations
    const col = useWarm ? LINEAR_COLORS.champagne : pickColor(rng, COLOR_MIX.node);
    const kind = s.size < 0.052 ? 1 : 2;
    const lowerDelay = s.nodeOffset != null;
    w.add(
      s.r + bell(rng) * 0.008, s.theta, s.y, col, s.size, s.major ? 1.0 : 0.82, kind,
      s.omega, 0.012, 0.006, 0, lowerDelay ? 0.02 + rng() * 0.12 : undefined, 0
    );
  }

  // 3 · graduation ticks: four hair-fine radial scales, majors every 6th/8th mark
  for (let i = 0; i < cT; i++) {
    const ring = i % F.tickRings.length;
    const def = F.tickRings[ring];
    const local = Math.floor(i / F.tickRings.length);
    const onRing = Math.ceil((cT - ring) / F.tickRings.length);
    const major = local % def.majorEvery === 0;
    const theta = ((local + 0.5) / onRing) * TAU + def.offset;
    const r = def.radius + (major ? 0.020 : 0) + 0.010 * Math.sin(2 * theta + ring * 1.3);
    const warm = major && ring < 2 && Math.floor(local / def.majorEvery) % 4 === 1;
    const col = warm ? LINEAR_COLORS.champagne : (major ? LINEAR_COLORS.silver : LINEAR_COLORS[def.color]);
    w.add(
      r, theta, 0.022 + 0.008 * ring + 0.006 * rng(), col,
      major ? lerp(0.078, 0.104, rng()) : lerp(0.038, 0.056, rng()),
      major ? lerp(0.68, 0.88, rng()) : lerp(0.34, 0.52, rng()),
      4, def.omega, 0.008, 0.004, 0, undefined, 0.04
    );
  }

  // 4 · luminous petal veins: central rays + radial dashes stitching each petal
  const perVein = Math.max(1, Math.ceil(cV / P.count));
  for (let i = 0; i < cV; i++) {
    const k = i % P.count;
    const j = Math.floor(i / P.count);
    const cu = clamp((j + 0.5 + (rng() - 0.5) * 0.4) / perVein, 0.03, 0.97);
    const theta = P.phase + k * TAU / P.count + ((i % 3) - 1) * 0.021 * Math.sin(PI * cu) + bell(rng) * 0.004;
    const r = 0.68 + 1.17 * cu + 0.02 * Math.sin(cu * PI * 3 + k) + bell(rng) * 0.01;
    const y = 0.045 + 0.16 * cu + 0.085 * Math.sin(PI * cu) + 0.008 * rng();
    const roll = rng();
    let kind;
    let size;
    let bright;
    if (roll < 0.28) {
      kind = 4;
      size = lerp(0.036, 0.062, rng());
      bright = lerp(0.36, 0.60, rng());
    } else if (roll < 0.52) {
      kind = 1;
      size = lerp(0.042, 0.072, rng());
      bright = lerp(0.48, 0.78, rng());
    } else {
      kind = 0;
      size = lerp(0.020, 0.036, rng());
      bright = lerp(0.15, 0.28, rng());
    }
    w.add(r, theta, y, pickColor(rng, COLOR_MIX.vein), size, bright, kind, 0.044 + (rng() - 0.5) * 0.003, 0.016, 0.008, 0, undefined, 0.03);
  }

  // 5 · orbital glints / tiny diamonds / bright soft motes across all structures
  const ORBIT_WEIGHTS = [0.26, 0.22, 0.12, 0.08, 0.12, 0.20]; // outer, main, broken, inner, rosette, float
  const sampleOrbit = () => {
    let pick = rng();
    let which = 0;
    for (let j = 0; j < ORBIT_WEIGHTS.length; j++) {
      pick -= ORBIT_WEIGHTS[j];
      if (pick <= 0) { which = j; break; }
      which = j;
    }
    if (which === 0) {
      const theta = sampleTheta(rng, OUTER_GAPS, 0.12);
      return {
        r: L.outer.radius + 0.030 * Math.sin(3 * theta + 0.7) + bell(rng) * 0.04,
        theta, y: 0.065 + 0.032 * Math.sin(3 * theta + 0.7) + 0.03 * rng(), omega: 0.020,
      };
    }
    if (which === 1) {
      const theta = sampleTheta(rng, MAIN_GAPS, 0.22);
      return { r: L.main.radius + clamp(bell(rng) * 0.16, -0.28, 0.28), theta, y: 0.04 + 0.035 * rng(), omega: -0.036 };
    }
    if (which === 2) {
      const arc = BROKEN_ARCS[Math.floor(rng() * BROKEN_ARCS.length)];
      const theta = lerp(arc[0], arc[1], rng());
      return { r: L.broken.radius + bell(rng) * 0.045, theta, y: 0.035 + 0.03 * rng(), omega: 0.056 };
    }
    if (which === 3) {
      return { r: L.inner.radius + bell(rng) * 0.045, theta: rng() * TAU, y: 0.032 + 0.03 * rng(), omega: -0.076 };
    }
    if (which === 4) {
      const k = Math.floor(rng() * P.count);
      const u = rng();
      const side = rng() < 0.5 ? -1 : 1;
      const theta = P.phase + k * TAU / P.count + side * P.halfAngle * Math.pow(Math.max(0, Math.sin(PI * u)), 0.82) * rng() * 0.9;
      const r = P.base + 1.30 * u;
      return { r, theta, y: 0.05 + 0.15 * u + 0.07 * Math.sin(PI * u), omega: 0.044 };
    }
    return {
      r: Math.sqrt(lerp(2.1 * 2.1, 6.26 * 6.26, rng())),
      theta: rng() * TAU,
      y: 0.08 + Math.pow(rng(), 1.5) * 0.72,
      omega: (rng() < 0.5 ? -1 : 1) * 0.032,
    };
  };
  for (let i = 0; i < cG; i++) {
    const o = sampleOrbit();
    const roll = rng();
    let kind = 1;
    let size = lerp(0.044, 0.086, rng());
    let bright = lerp(0.50, 0.86, rng());
    if (roll >= 0.80) {
      kind = 0;
      size = lerp(0.052, 0.096, rng());
      bright = lerp(0.15, 0.27, rng());
    } else if (roll >= 0.60) {
      kind = 2;
      size = lerp(0.042, 0.072, rng());
      bright = lerp(0.62, 0.94, rng());
    }
    w.add(
      o.r, o.theta, o.y, pickColor(rng, COLOR_MIX.glint), size, bright, kind,
      o.omega + (rng() - 0.5) * 0.004, lerp(0.016, 0.036, rng()), lerp(0.008, 0.022, rng()), 0, undefined, 0.02
    );
  }

  w.finish("filigree");
  return layer;
}

function buildSparkLayer(count, rng, metrics) {
  const launch = new Float32Array(count * 4);
  const form = new Float32Array(count * 4);
  const drift = new Float32Array(count * 4);
  const SP = ALTAR_LAYOUT.spiral;
  const headSpan = ALTAR_TIMELINE.spiralEnd - ALTAR_TIMELINE.spiralStart; // 3.55s (matches entrance.js)
  // Inverse of entrance.js's spiral head easing hu = .5 - .5 cos(π p): when does the head reach hu?
  const headTimeAt = (hu) => ALTAR_TIMELINE.spiralStart + headSpan * Math.acos(clamp(1 - 2 * hu, -1, 1)) / PI;
  const joinOffset = 0.042; // seconds after spiralStart at which the head first crosses hu≈.055
  for (let i = 0; i < count; i++) {
    const o4 = i * 4;
    const roll = rng();
    let mode;
    let colorKind;
    let birth;
    let life;
    let theta0;
    let lane;
    let startR;
    let size;
    let driftX;
    let huEnd;
    let startY;
    if (roll < 0.46) {
      // gold spiral rider — leaves the rim and rides just behind the entrance spiral head
      mode = 0;
      const cr = rng();
      colorKind = cr < 0.67 ? 0 : cr < 0.90 ? 1 : 3;
      const lag = 0.02 + rng() * 0.52; // trail 0.02–0.54 s behind the head's hu(t)
      lane = rng() * 2 - 1;
      theta0 = SP.theta0 + lane * 0.55;
      startR = 4.72 + rng() * 0.38;
      startY = 0.06 + rng() * 0.08;
      driftX = lag;
      huEnd = 0.66 + Math.pow(rng(), 0.72) * 0.28; // .66–.94; all gone before the 5.75s crown
      birth = ALTAR_TIMELINE.spiralStart + joinOffset + lag;
      life = Math.max(1.5, headTimeAt(huEnd) + lag - birth);
      size = cr < 0.67 ? lerp(0.046, 0.082, rng()) : lerp(0.038, 0.065, rng());
    } else if (roll < 0.84) {
      // rim flyer — short, curling golden leap over the outer ring
      mode = 1;
      colorKind = rng() < 0.75 ? 0 : 1;
      birth = 2.20 + rng() * 2.55;
      life = 1.0 + rng() * 0.85;
      theta0 = rng() * TAU;
      lane = rng() * 2 - 1;
      startR = 4.58 + rng() * 0.45;
      startY = 0.05 + rng() * 0.10;
      driftX = 0.55 + rng() * 1.2; // rise (norm)
      huEnd = 0;
      size = lerp(0.034, 0.068, rng());
    } else {
      // pale ice dust trails follow the same head-synced spiral, mixing into the ribbon's blue
      mode = 2;
      colorKind = 2;
      const lag = 0.06 + rng() * 0.50;
      lane = rng() * 2 - 1;
      theta0 = SP.theta0 + lane * 0.62;
      startR = 4.78 + rng() * 0.34;
      startY = 0.07 + rng() * 0.11;
      driftX = lag;
      huEnd = 0.62 + Math.pow(rng(), 0.80) * 0.30; // .62–.92
      birth = ALTAR_TIMELINE.spiralStart + joinOffset + lag;
      life = Math.max(1.5, headTimeAt(huEnd) + lag - birth);
      size = lerp(0.030, 0.050, rng());
    }
    launch[o4] = birth;
    launch[o4 + 1] = life;
    launch[o4 + 2] = theta0;
    launch[o4 + 3] = lane;
    form[o4] = startR;
    form[o4 + 1] = size;
    form[o4 + 2] = colorKind;
    form[o4 + 3] = mode;
    drift[o4] = driftX;
    drift[o4 + 1] = rng();
    drift[o4 + 2] = huEnd;
    drift[o4 + 3] = startY;
  }
  return { count, launch, form, drift };
}

/**
 * Pure deterministic blueprint generator for one quality tier. No THREE/DOM required.
 * All typed arrays are freshly allocated once per call. Callers can inspect anchors
 * (local world coordinates, y above altar plane) and attributes without a GPU.
 *
 * @param {"high"|"balanced"|"low"} [quality="high"]
 * @param {number} [seed=20261225]
 * @param {{base?:number,height?:number,radius?:number}} [tree]
 */
export function createAltarBlueprint(quality = "high", seed = DEFAULT_SEED, tree = null) {
  const tier = normalizeAltarQuality(quality);
  const counts = ALTAR_BREAKDOWN[tier];
  const baseSeed = (Number.isFinite(seed) ? seed : DEFAULT_SEED) >>> 0;
  const tSeed = (baseSeed ^ TIER_SALT[tier]) >>> 0;
  const metrics = altarTreeMetrics(tree);
  const bandsRng = mulberry32((tSeed ^ LAYER_SALT.bands) >>> 0);
  const filigreeRng = mulberry32((tSeed ^ LAYER_SALT.filigree) >>> 0);
  const sparksRng = mulberry32((tSeed ^ LAYER_SALT.sparks) >>> 0);
  return {
    quality: tier,
    seed: baseSeed,
    counts: { bands: counts.bands, filigree: counts.filigree, sparks: counts.sparks, total: counts.total },
    tree: metrics,
    hit: Object.freeze({ x: metrics.hitX, z: metrics.hitZ }),
    allocations: {
      bands: altarBandAllocation(counts.bands),
      filigree: (() => {
        const F = counts.filigree;
        const sh = ALTAR_LAYOUT.filigree.shares;
        const whisper = Math.round(F * sh.whisper);
        const nodes = Math.round(F * sh.nodes);
        const ticks = Math.round(F * sh.ticks);
        const veins = Math.round(F * sh.veins);
        return { whisper, nodes, ticks, veins, glints: F - whisper - nodes - ticks - veins };
      })(),
    },
    bands: buildBandLayer(counts.bands, bandsRng, metrics),
    filigree: buildFiligreeLayer(counts.filigree, filigreeRng, metrics),
    sparks: buildSparkLayer(counts.sparks, sparksRng, metrics),
  };
}

// ─────────────────────────────────────────────────────────────
// GLSL — all effects are analytic / GPU-driven; no textures, no CPU particle loops
// ─────────────────────────────────────────────────────────────

const VEIL_VERT = /* glsl */ `
varying vec2 vP;

void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const VEIL_FRAG = /* glsl */ `
uniform float uTime;
uniform float uElapsed;
uniform float uLive;
uniform float uWake;
uniform float uGather;
uniform float uRipple;
uniform float uFade;
uniform float uDim;
uniform float uGain;
uniform float uVeilR;
uniform float uLayoutScale;
uniform vec2 uHit;
uniform vec3 uSilver;
uniform vec3 uIce;
uniform vec3 uIcePale;
uniform vec3 uGlacier;
uniform vec3 uLavender;

varying vec2 vP;

const float TAU = 6.28318530718;
const float WHISPER_START = 1.30;
float sq(float x) { return x * x; }

void main() {
  vec2 q = vP * uVeilR;
  float rn = length(vP);
  if (rn > 0.9985) discard;

  float r = length(q);
  float ang = atan(q.y, q.x + 0.00001);
  float live = uLive;
  float t = uElapsed;
  float edgeFade = 1.0 - smoothstep(0.83, 1.0, rn);
  float arch = live > 0.5 ? smoothstep(1.55, 2.45, t) : 1.0;

  // -- soft glacial underglow: an uneven, breathing pool of blue / lavender frost
  float pool = exp(-rn * rn * 2.9);
  float innerPool = exp(-rn * rn * 10.5);
  float petalFlow = 0.55 + 0.45 * sin(ang * 8.0 + 1.1 * sin(rn * 5.2 - uTime * 0.07) + 0.45);
  float caustic = 0.5 + 0.5 * sin(rn * 35.0 - uTime * 0.18 + 2.0 * sin(ang * 5.0 + uTime * 0.045));
  float weave = 0.5 + 0.5 * sin(ang * 4.0 - rn * 13.0 + uTime * 0.06);
  float veil = pool * (0.036 + 0.016 * caustic * (0.85 + 0.15 * weave));
  veil += pow(max(pool, 0.0001), 1.45) * 0.018 * petalFlow * (0.72 + 0.28 * sin(ang * 3.0 + 0.7));
  veil += innerPool * 0.026;

  vec3 hazeCol = mix(uLavender * 0.72, uIce * 0.85, smoothstep(0.12, 0.80, rn) * (0.68 + 0.32 * sin(ang * 3.0 + 0.5)));
  hazeCol = mix(hazeCol, uIcePale * 0.90, innerPool * 0.28);
  hazeCol = mix(hazeCol, uGlacier * 0.80, (1.0 - smoothstep(0.18, 0.65, rn)) * 0.50);
  vec3 col = hazeCol * veil * arch * (1.0 + 0.32 * uWake + 0.24 * uGather);

  // -- opening silver whisper ring (0.25-1.20s draw-on, fades 1.18-1.52s)
  float whGrow = smoothstep(0.25, 1.20, t);
  float whEnv = live * smoothstep(0.25, 0.34, t) * (1.0 - smoothstep(1.18, 1.52, t));
  float rW = (3.76 + 0.026 * sin(3.0 * ang + 0.8) + 0.010 * sin(5.0 * ang - 0.4)) * uLayoutScale;
  float cw = fract((WHISPER_START - ang) / TAU + 1.0);
  float whArc = 1.0 - smoothstep(whGrow - 0.014, whGrow + 0.006, cw);
  float dRing = (r - rW) / uLayoutScale;
  float line = exp(-sq(dRing / 0.017));
  float halo = exp(-sq(dRing / 0.080));
  float headWave = (whGrow - cw) / 0.032;
  float head = exp(-headWave * headWave) * (1.0 - smoothstep(0.93, 1.0, whGrow));
  float whI = whEnv * edgeFade * (line * (0.30 * whArc + 0.95 * head) + halo * (0.040 * whArc + 0.24 * head));
  col += mix(uSilver, uIcePale, 0.22) * whI;

  // -- impact ripples from the comet touchdown (front-right quarter)
  float age = t - 1.55;
  if (live > 0.5 && age > 0.0 && uRipple > 0.0005) {
    vec2 dv = q - uHit;
    float d = length(dv);
    float w0 = 3.2 * (age + 0.18 * sqrt(max(age, 0.001))) * uLayoutScale;
    float wd0 = (0.115 + 0.032 * age) * uLayoutScale;
    float q0 = (d - w0) / wd0;
    float r0 = exp(-q0 * q0) * exp(-age * 0.74);
    float q0b = (d - (w0 - 0.34 * uLayoutScale)) / (wd0 * 1.65);
    float r0b = exp(-q0b * q0b) * exp(-age * 0.92) * 0.34;
    float wamp = r0 + r0b;
    float a1 = age - 0.24;
    if (a1 > 0.0) {
      float w1 = 3.2 * (a1 + 0.18 * sqrt(max(a1, 0.001))) * uLayoutScale;
      float wd1 = (0.13 + 0.038 * a1) * uLayoutScale;
      float q1 = (d - w1) / wd1;
      wamp += 0.56 * exp(-q1 * q1) * exp(-a1 * 1.02);
    }
    float a2 = age - 0.46;
    if (a2 > 0.0) {
      float w2 = 3.2 * (a2 + 0.18 * sqrt(max(a2, 0.001))) * uLayoutScale;
      float wd2 = (0.15 + 0.044 * a2) * uLayoutScale;
      float q2 = (d - w2) / wd2;
      wamp += 0.34 * exp(-q2 * q2) * exp(-a2 * 1.16);
    }
    float dv2 = dot(dv, dv);
    float hitGlow = exp(-dv2 * (1.25 / (uLayoutScale * uLayoutScale))) * exp(-age * 3.2);
    float inside = (1.0 - smoothstep(0.0, 1.0, d / max(w0, 0.12))) * exp(-age * 1.55);
    float rip = uRipple * edgeFade;
    col += (uIcePale * 0.50 + uIce * 0.80 + uSilver * 0.20) * wamp * 0.36 * rip;
    col += (uSilver * 0.58 + uGlacier * 0.50) * hitGlow * 0.62 * rip;
    col += uIce * inside * 0.16 * rip;
    col += hazeCol * wamp * 0.11 * rip;
  }

  col *= uGain * uFade * pow(clamp(uDim, 0.0, 1.0), 1.2);
  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

const PARTICLE_VERT = /* glsl */ `
uniform float uTime;
uniform float uElapsed;
uniform float uLive;
uniform float uWake;
uniform float uGather;
uniform float uSettle;
uniform float uRipple;
uniform float uFade;
uniform float uDim;
uniform float uGain;
uniform vec3 uSilver;
uniform vec3 uGold;

attribute vec3 aAnchor;
attribute vec3 aColor;
attribute vec4 aLook;   // x: size(half extent), y: brightness, z: shape kind, w: twinkle seed
attribute vec4 aOrbit;  // x: angular speed, y: bob amplitude, z: seed, w: radial drift amplitude
attribute vec4 aCue;    // x: formation cue, y: ripple delay, z: radial norm, w: whisper flag

varying vec2 vQ;
varying vec3 vColor;
varying float vAlpha;
varying float vKind;

const float TAU = 6.28318530718;
const float WHISPER_START = 1.30;
float sq(float x) { return x * x; }

void main() {
  vec2 corner = position.xy;
  float clock = uTime;
  float t = uElapsed;
  float live = uLive;
  float twSeed = aLook.w;
  float seed = aOrbit.z;
  float phase = seed * TAU;

  float theta0 = atan(aAnchor.z, aAnchor.x + 0.00001);
  float r0 = length(aAnchor.xz);
  float radialNorm = aCue.z;

  // -- steady orbital pose + slow breathe / float
  float ang = theta0 + aOrbit.x * clock;
  float breathe = 1.0 + 0.0045 * sin(clock * (0.24 + 0.18 * seed) + phase)
    + 0.0025 * twSeed * sin(clock * (0.15 + 0.08 * twSeed) + phase * 1.7);
  float rad = r0 * breathe + aOrbit.w * sin(clock * (0.21 + 0.19 * seed) + phase * 1.73);
  float y = aAnchor.y + aOrbit.y * sin(clock * (0.46 + 0.30 * seed) + phase * 1.31);
  // late-phase gather: only active during the live intro (uGather=0 in steady)
  rad *= 1.0 - 0.032 * uGather * (0.30 + radialNorm);
  y += uGather * 0.065 * (0.35 + 0.65 * twSeed);

  // -- staggered condensation from a lifted, swirling dust cloud (1.55-3.46s)
  float cue = clamp(aCue.x, 0.0, 1.0);
  float formStart = 1.55 + cue * 1.08;
  float formSpan = 0.58 + 0.25 * fract(seed * 7.31 + 0.17);
  float form = live > 0.5 ? smoothstep(formStart, formStart + formSpan, t) : 1.0;

  // -- opening whisper filigree: these motes hold their ring until the comet lands
  float isWhisper = step(0.5, aCue.w);
  float preWhisper = isWhisper * live * (1.0 - smoothstep(1.44, 1.55, t));
  float dispForm = max(form, preWhisper);
  float fInv = 1.0 - dispForm;
  // Condensation keeps every mote on its own band: a short coherent swirl-in plus a small
  // radial settle, so gaps / arc silhouettes stay crisp throughout the bloom.
  ang += (0.34 + (twSeed - 0.5) * 0.15) * fInv * fInv + 0.06 * fInv;
  rad *= 1.0 + (0.024 + 0.034 * fract(seed * 13.7)) * fInv * (0.65 + 0.35 * radialNorm);
  y += fInv * (0.14 + 0.48 * fract(seed * 23.3)) * (0.45 + 0.55 * radialNorm)
    + fInv * fInv * 0.10 * (0.30 + radialNorm);

  // -- ripple arrives per particle after a distance-dependent delay
  float hitAge = t - 1.55 - aCue.y;
  float hitArrive = live > 0.5 ? smoothstep(-0.12, 0.025, hitAge) : 0.0;
  float hitDecay = exp(-max(hitAge, 0.0) * 1.95) * uRipple;
  float impact = hitArrive * hitDecay;
  rad += impact * 0.048 * (0.4 + twSeed);
  y += impact * (0.085 + 0.11 * seed) * (1.0 - 0.35 * radialNorm);

  vec2 xz = vec2(cos(ang), sin(ang)) * rad;
  vec3 localPos = vec3(xz.x, y, xz.y);

  // -- visibility & light envelopes
  float whGrow = smoothstep(0.25, 1.20, t);
  float cw = fract((WHISPER_START - theta0) / TAU + 1.0);
  float whReveal = 1.0 - smoothstep(whGrow - 0.012, whGrow + 0.006, cw);
  float whHead = exp(-sq((whGrow - cw) / 0.035)) * (1.0 - smoothstep(0.93, 1.0, whGrow));
  float whEnv = live * smoothstep(0.25, 0.32, t) * (1.0 - smoothstep(1.18, 1.52, t));
  float whisperA = isWhisper * whEnv * whReveal * (0.58 + 1.45 * whHead);
  float whisperDisplay = isWhisper * live * preWhisper * whEnv * whReveal;

  float formLook = max(form, whisperDisplay);
  float normalAlpha = live > 0.5 ? smoothstep(0.04, 0.45, formLook) : 1.0;
  float alphaVis = max(normalAlpha, whisperA);

  float settle = clamp(uSettle, 0.0, 1.0);
  float twAmp = mix(0.32, 0.16, settle);
  float tw = 1.0 - 0.5 * twAmp + 0.5 * twAmp * sin(clock * (0.65 + seed * 1.9) + phase * 3.1);
  float glint = step(0.5, aLook.z) * (1.0 - step(1.5, aLook.z));
  float tw2 = 0.5 + 0.5 * sin(clock * (1.15 + twSeed * 2.3) + phase * 5.7);
  tw = mix(tw, 0.55 + 0.45 * tw2, glint * 0.60);

  float energy = 1.0 + uWake * (0.16 + 0.14 * radialNorm) - uGather * 0.15 * radialNorm + impact * 0.95;
  float alpha = aLook.y * tw * alphaVis * energy;

  vec3 col = aColor;
  // keep ice / lavender hue during condensation; only a touch of pale silver at the whisper head
  col = mix(col, vec3(0.92, 0.96, 1.0), clamp(0.06 * fInv * live + 0.15 * whisperDisplay, 0.0, 0.35));
  col = mix(col, uSilver, clamp(impact * 0.24 + whisperA * 0.16, 0.0, 0.45));
  col = mix(col, uGold, clamp(uWake * 0.20 * smoothstep(0.78, 0.98, radialNorm) * (0.45 + seed) + impact * 0.05, 0.0, 0.45));
  col *= 1.0 + 0.16 * uWake + 0.34 * impact + 0.16 * whisperA;

  float presence = uFade * pow(clamp(uDim, 0.0, 1.0), 1.2) * uGain;
  float vA = clamp(alpha * presence, 0.0, 2.2);
  vAlpha = vA;
  vColor = col;
  vKind = aLook.z;
  vQ = corner;

  if (vA < 0.0012) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float sizeScale = live > 0.5 ? mix(0.28, 1.0, smoothstep(0.05, 0.68, formLook)) : 1.0;
  sizeScale *= 1.0 + 0.14 * exp(-max(hitAge, 0.0) * 2.4) * step(0.0, hitAge) * live * uRipple;
  float size = aLook.x * sizeScale * (1.0 - 0.06 * uGather)
    * mix(0.88, 1.0, tw) * (1.0 - 0.04 * settle);

  float kind = aLook.z;
  vec2 rv = (viewMatrix * vec4(cos(ang), 0.0, sin(ang), 0.0)).xy;
  float rl = length(rv);
  vec2 rad2 = rl > 0.0001 ? rv / rl : vec2(1.0, 0.0);
  vec2 tan2 = vec2(-rad2.y, rad2.x);

  vec4 mv = viewMatrix * modelMatrix * vec4(localPos, 1.0);
  if (kind > 3.5) {
    // radial tick / petal dash
    mv.xy += (rad2 * (corner.x * 1.85) + tan2 * (corner.y * 0.40)) * size;
  } else if (kind > 2.5) {
    // tangent-aligned dust streak
    mv.xy += (tan2 * (corner.x * 2.20) + rad2 * (corner.y * 0.56)) * size;
  } else if (kind > 1.5) {
    // cut-diamond lozenge, long axis along ring tangent
    mv.xy += (tan2 * (corner.x * 1.12) + rad2 * (corner.y * 0.94)) * size;
  } else {
    // camera-facing soft mote or four-point glint
    mv.xy += corner * size;
  }
  gl_Position = projectionMatrix * mv;
}
`;

const PARTICLE_FRAG = /* glsl */ `
uniform vec3 uSilver;

varying vec2 vQ;
varying vec3 vColor;
varying float vAlpha;
varying float vKind;

void main() {
  vec2 q = vQ;
  float kind = vKind;
  float r2 = dot(q, q);
  float shape = 0.0;
  vec3 col = vColor;

  if (kind > 3.5) {
    // graduation tick / radial petal dash: a slender cut needle
    float d = abs(q.x) * 0.95 + abs(q.y) * 0.52;
    float bar = 1.0 - smoothstep(0.72, 0.98, d);
    float core = exp(-(q.x * q.x * 7.0 + q.y * q.y * 22.0));
    shape = bar * (0.60 + 0.40 * core) + core * 0.35;
    col = mix(col, uSilver, 0.22);
    col *= 1.0 + 0.50 * core;
  } else if (kind > 2.5) {
    // flowing grain: tapered comet-like streak aligned to the tangent
    float along = q.x;
    float tap = smoothstep(-1.0, -0.72, along) * (1.0 - smoothstep(0.36, 1.0, along));
    float rib = exp(-q.y * q.y * 15.0);
    float head = exp(-(along - 0.35) * (along - 0.35) * 10.0 - q.y * q.y * 5.0);
    shape = (rib * tap * 0.72 + head * 0.58) * (1.0 - smoothstep(0.82, 1.0, abs(along)));
    col = mix(col, vec3(0.92, 0.965, 1.0), 0.14 + 0.20 * head);
  } else if (kind > 1.5) {
    // cut-diamond lozenge / compass node
    float d = abs(q.x) + abs(q.y);
    float body = 1.0 - smoothstep(0.62, 0.82, d);
    float rim = (1.0 - smoothstep(0.0, 0.08, abs(d - 0.69))) * (1.0 - smoothstep(0.70, 0.95, length(q)));
    float core = exp(-(q.x * q.x * 12.0 + q.y * q.y * 12.0));
    float halo = exp(-d * d * 4.2) * 0.24;
    shape = body * (0.42 + 0.58 * core) + rim * 0.28 + halo;
    col = mix(col, uSilver, clamp(core * 0.60 + 0.12, 0.0, 1.0));
    col *= 0.94 + 0.64 * core + 0.30 * rim;
  } else if (kind > 0.5) {
    // four-point glint with a hot core
    if (max(abs(q.x), abs(q.y)) > 1.0) discard;
    float core = exp(-r2 * 26.0);
    float hx = exp(-abs(q.y) * 21.0) * exp(-abs(q.x) * 3.2);
    float vy = exp(-abs(q.x) * 21.0) * exp(-abs(q.y) * 3.2);
    float edge = 1.0 - smoothstep(0.72, 1.0, max(abs(q.x), abs(q.y)));
    shape = clamp(core * 1.45 + (hx + vy) * 0.72, 0.0, 1.6) * edge;
    col = mix(col, vec3(0.96, 0.975, 1.0), clamp(core * 0.70 + 0.14, 0.0, 1.0));
    col *= 1.04 + 0.42 * core + 0.28 * (hx + vy);
  } else {
    // soft silver / ice mote: denser droplet core inside a wide gentle halo
    if (r2 > 1.0) discard;
    float soft = exp(-r2 * 6.3);
    float core = exp(-r2 * 22.0);
    float edge = 1.0 - smoothstep(0.56, 1.0, sqrt(r2));
    shape = (soft * 0.58 + core * 0.60) * edge;
    col = mix(col, vec3(0.94, 0.975, 1.0), core * 0.20);
    col *= 0.92 + 0.45 * core;
  }

  float a = shape * vAlpha;
  if (a < 0.0015) discard;
  gl_FragColor = vec4(col, min(a, 1.0));
}
`;

const SPARK_VERT = /* glsl */ `
uniform float uElapsed;
uniform float uLive;
uniform float uFade;
uniform float uDim;
uniform float uGain;
uniform vec3 uGold;
uniform vec3 uChampagne;
uniform vec3 uIce;
uniform float uSpiralR0;
uniform float uSpiralY0;
uniform float uSpiralRise;
uniform float uTreeScale;

attribute vec4 aLaunch; // x: birth, y: life, z: start angle, w: lane (-1..1)
attribute vec4 aForm;   // x: start radius(norm), y: size(norm), z: color kind, w: mode (0 spiral gold, 1 rim flyer, 2 spiral ice)
attribute vec4 aDrift;  // x: spiral lag seconds OR flyer rise(norm), y: seed, z: spiral end hu, w: start y(norm)

varying vec2 vQ;
varying vec3 vColor;
varying float vAlpha;
varying float vKind;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

void main() {
  vec2 corner = position.xy;
  float birth = aLaunch.x;
  float life = aLaunch.y;
  float age = uElapsed - birth;
  if (uLive < 0.5 || age <= 0.0 || age >= life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float t = uElapsed;
  float mode = aForm.w;
  float lane = aLaunch.w;
  float seed = aDrift.y;
  float th0 = aLaunch.z;
  float p = 0.0;
  vec3 pos;

  if (mode < 1.5) {
    // spiral rider: starts on the altar rim, then locks onto the very same spiral head as
    // entrance.js (hu = .5-.5cos(pi * p), 4.3 turns, R0=radius+.95, y base+.22 to crown),
    // trailing 0.02-0.56 s behind the moving light, with a small lane-dependent swirl.
    float lag = aDrift.x;
    float huJoin = 0.055 + lane * 0.008;
    float huEnd = max(aDrift.z, huJoin + 0.05);
    float headP = clamp((t - lag - 2.2) / 3.55, 0.0, 1.0);
    float huHead = 0.5 - 0.5 * cos(PI * headP);
    float hu = clamp(huHead, huJoin, huEnd);
    p = clamp((hu - huJoin) / max(huEnd - huJoin, 0.001), 0.0, 1.0);
    vec3 start = vec3(cos(th0) * aForm.x * uTreeScale, aDrift.w * uTreeScale, sin(th0) * aForm.x * uTreeScale);
    float th = 0.55 + hu * 4.30 * TAU + lane * 0.16 * (1.0 - hu);
    float rr = uSpiralR0 * pow(max(0.0, 1.0 - hu), 1.08) * (1.0 + 0.10 * sin(PI * hu)) + lane * 0.16 * (1.0 - 0.35 * hu);
    vec3 sp = vec3(cos(th) * rr, uSpiralY0 + hu * uSpiralRise, sin(th) * rr);
    sp.y += 0.07 * sin(p * 10.0 + seed * 21.0) * (1.0 - p * 0.5) * uTreeScale;
    sp.xz += vec2(cos(th + 1.57), sin(th + 1.57)) * 0.10 * sin(p * 8.0 + seed * 13.0) * (1.0 - 0.25 * p) * uTreeScale;
    float join = smoothstep(0.0, 0.14, p);
    vec3 startArc = start + vec3(0.0, 0.18 * sin(join * PI) * uTreeScale, 0.0);
    pos = mix(startArc, sp, join);
  } else {
    // rim flyer: a short curling upward leap over the outer ring
    p = clamp(age / max(life, 0.001), 0.0, 1.0);
    float th = th0 + lane * 0.62 * p + 0.22 * sin(p * PI * 1.3 + seed * 9.0) * p;
    float rr = (aForm.x + lane * 0.26 * p * p + 0.13 * sin(p * PI + seed * 6.0)) * uTreeScale;
    float yy = (aDrift.w + aDrift.x * pow(p, 1.15) + 0.06 * sin(p * TAU + seed * 9.0) * p) * uTreeScale;
    pos = vec3(cos(th) * rr, max(0.03, yy), sin(th) * rr);
  }

  float env = smoothstep(0.0, 0.075, p) * (1.0 - smoothstep(0.64, 1.0, p));
  float alive = 1.0 - smoothstep(6.30, 6.70, t);
  float tw = 0.64 + 0.36 * sin(t * (11.0 + seed * 12.0) + seed * 57.0);
  float colorSel = aForm.z;
  vec3 col = uGold;
  float kind = 0.0;
  float alphaMul = 0.70;
  if (colorSel > 2.5) {
    col = mix(uGold, uChampagne, 0.45); kind = 1.0; alphaMul = 0.78;
  } else if (colorSel > 1.5) {
    col = uIce; kind = 0.0; alphaMul = 0.55;
  } else if (colorSel > 0.5) {
    col = uChampagne; kind = 1.0; alphaMul = 0.82;
  }
  float presence = uFade * pow(clamp(uDim, 0.0, 1.0), 1.2) * uGain;
  float vA = clamp(env * alive * tw * alphaMul * presence, 0.0, 1.5);
  vQ = corner;
  vColor = col * (1.0 + 0.40 * (1.0 - p));
  vAlpha = vA;
  vKind = kind;
  if (vA < 0.0012) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float size = aForm.y * uTreeScale * mix(0.64, 1.0, env) * (0.70 + 0.32 * tw) * (1.0 - 0.22 * p);
  vec4 mv = viewMatrix * modelMatrix * vec4(pos, 1.0);
  mv.xy += corner * size;
  gl_Position = projectionMatrix * mv;
}
`;

const SPARK_FRAG = /* glsl */ `
varying vec2 vQ;
varying vec3 vColor;
varying float vAlpha;
varying float vKind;

void main() {
  vec2 q = vQ;
  float shape = 0.0;
  vec3 col = vColor;
  if (vKind > 0.5) {
    if (max(abs(q.x), abs(q.y)) > 1.0) discard;
    float r2 = dot(q, q);
    float core = exp(-r2 * 28.0);
    float hx = exp(-abs(q.y) * 23.0) * exp(-abs(q.x) * 4.0);
    float vy = exp(-abs(q.x) * 23.0) * exp(-abs(q.y) * 4.0);
    float edge = 1.0 - smoothstep(0.72, 1.0, max(abs(q.x), abs(q.y)));
    shape = (core * 1.5 + (hx + vy) * 0.75) * edge;
    col = mix(col, vec3(1.0, 0.96, 0.86), clamp(core * 0.85 + 0.2, 0.0, 1.0));
    col *= 1.05 + 0.60 * core + 0.35 * (hx + vy);
  } else {
    float r2 = dot(q, q);
    if (r2 > 1.0) discard;
    float soft = exp(-r2 * 4.2);
    float core = exp(-r2 * 15.0);
    float edge = 1.0 - smoothstep(0.68, 1.0, sqrt(r2));
    shape = (soft * 0.72 + core * 0.50) * edge;
    col = mix(col, vec3(1.0, 0.96, 0.88), core * 0.45);
    col *= 0.90 + 0.65 * core;
  }
  float a = shape * vAlpha;
  if (a < 0.0015) discard;
  gl_FragColor = vec4(col, min(a, 1.0));
}
`;

// ─────────────────────────────────────────────────────────────
// Factory — Three.js scene objects (all geometry / tiers pre-built in create)
// ─────────────────────────────────────────────────────────────

const CORNERS = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);

function makeQuadGeometry(THREE, basePos, attributes, count) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(basePos, 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < attributes.length; i++) {
    const a = attributes[i];
    g.setAttribute(a.name, new THREE.InstancedBufferAttribute(a.array, a.size));
  }
  g.instanceCount = count;
  return g;
}

function makeVeilGeometry(THREE, segments) {
  const SEG = segments;
  const pos = new Float32Array((SEG + 2) * 3);
  // centre (index 0); rim 1..SEG; duplicated first rim (SEG+1) for a clean fan
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * TAU;
    const o = (i + 1) * 3;
    pos[o] = Math.cos(a);
    pos[o + 1] = 0;
    pos[o + 2] = Math.sin(a);
  }
  const idx = new Uint16Array(SEG * 3);
  for (let i = 0; i < SEG; i++) {
    idx[i * 3] = 0;
    idx[i * 3 + 1] = i + 1;
    idx[i * 3 + 2] = i + 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

const PARTICLE_ATTRS = Object.freeze([
  Object.freeze(["aAnchor", "anchor", 3]),
  Object.freeze(["aColor", "color", 3]),
  Object.freeze(["aLook", "look", 4]),
  Object.freeze(["aOrbit", "orbit", 4]),
  Object.freeze(["aCue", "cue", 4]),
]);
const SPARK_ATTRS = Object.freeze([
  Object.freeze(["aLaunch", "launch", 4]),
  Object.freeze(["aForm", "form", 4]),
  Object.freeze(["aDrift", "drift", 4]),
]);

/**
 * Create the Star Altar for the app's scene. The caller adds `group` to the scene
 * and calls `update(...)` before composer.render(). See module header for the full
 * contract, uniforms and timeline.
 *
 * @param {object} options
 * @param {object} options.THREE 宿主 Three.js 命名空间（r170；不 import）
 * @param {{base?:number,height?:number,radius?:number}} [options.tree]
 * @param {"high"|"balanced"|"low"} [options.quality="high"]
 * @param {number} [options.seed=20261225]
 * @returns {{
 *   group: object, update: Function, reset: Function, setQuality: Function, dispose: Function,
 *   quality: string, counts: {bands:number, filigree:number, sparks:number, total:number},
 *   getState: Function, uniforms: object, layers: object, timeline: object, palette: object
 * }}
 */
export function createStarAltar(options) {
  const opt = options || {};
  const THREE = opt.THREE;
  const required = [
    "Group", "Mesh", "ShaderMaterial", "BufferGeometry", "InstancedBufferGeometry",
    "BufferAttribute", "InstancedBufferAttribute", "Color", "Vector2",
  ];
  let missing = null;
  for (let i = 0; i < required.length; i++) {
    if (!THREE || !THREE[required[i]]) { missing = required[i]; break; }
  }
  if (missing) {
    throw new Error("createStarAltar: pass the app's THREE namespace (THREE." + missing + " is required)");
  }
  if (THREE.AdditiveBlending == null || THREE.DoubleSide == null) {
    throw new Error("createStarAltar: THREE.AdditiveBlending / THREE.DoubleSide constants are required");
  }

  const seed = Number.isFinite(opt.seed) ? opt.seed >>> 0 : DEFAULT_SEED;
  const treeInput = opt.tree || null;
  let activeTier = normalizeAltarQuality(opt.quality);

  // One blueprint per tier, all built up-front (deterministic, plain typed arrays).
  const blueprints = {};
  for (let i = 0; i < TIER_NAMES.length; i++) {
    const tier = TIER_NAMES[i];
    blueprints[tier] = createAltarBlueprint(tier, seed, treeInput);
  }
  const metrics = blueprints.high.tree;
  const rs = metrics.scale;

  // ── shared uniforms (same {value} objects are referenced by every material)
  const sharedU = {
    uTime: { value: 0 },
    uElapsed: { value: ALTAR_TIMELINE.duration },
    uLive: { value: 0 },
    uWake: { value: 0 },
    uGather: { value: 0 },
    uSettle: { value: 1 },
    uRipple: { value: 0 },
    uFade: { value: 1 },
    uDim: { value: 1 },
    uGain: { value: ALTAR_DEFAULT_GAIN },
    uHit: { value: new THREE.Vector2(metrics.hitX, metrics.hitZ) },
    uSilver: { value: new THREE.Color(ALTAR_PALETTE.silver) },
    uIce: { value: new THREE.Color(ALTAR_PALETTE.ice) },
    uIcePale: { value: new THREE.Color(ALTAR_PALETTE.icePale) },
    uGlacier: { value: new THREE.Color(ALTAR_PALETTE.glacier) },
    uLavender: { value: new THREE.Color(ALTAR_PALETTE.lavender) },
    uLavenderDeep: { value: new THREE.Color(ALTAR_PALETTE.lavenderDeep) },
    uGold: { value: new THREE.Color(ALTAR_PALETTE.gold) },
    uChampagne: { value: new THREE.Color(ALTAR_PALETTE.champagne) },
  };
  const veilExtraU = {
    uVeilR: { value: ALTAR_LAYOUT.veilRadius * rs },
    uLayoutScale: { value: rs },
  };
  const sparkExtraU = {
    uSpiralR0: { value: metrics.spiralR0 },
    uSpiralY0: { value: metrics.spiralY0 },
    uSpiralRise: { value: metrics.spiralRise },
    uTreeScale: { value: rs },
  };
  function combineUniforms(extra) {
    const out = {};
    for (const k in sharedU) out[k] = sharedU[k];
    if (extra) for (const k in extra) out[k] = extra[k];
    return out;
  }
  const particleUniforms = combineUniforms(null);
  const veilUniforms = combineUniforms(veilExtraU);
  const sparkUniforms = combineUniforms(sparkExtraU);

  const materials = [];
  function makeMaterial(uniforms, vertexShader, fragmentShader) {
    const m = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    materials.push(m);
    return m;
  }
  const veilMat = makeMaterial(veilUniforms, VEIL_VERT, VEIL_FRAG);
  const particleMat = makeMaterial(particleUniforms, PARTICLE_VERT, PARTICLE_FRAG);
  const sparkMat = makeMaterial(sparkUniforms, SPARK_VERT, SPARK_FRAG);

  // ── geometries: veil + three pre-built instanced tiers for each particle layer
  const veilGeo = makeVeilGeometry(THREE, 72);
  const geometries = { veil: veilGeo };
  for (let i = 0; i < TIER_NAMES.length; i++) {
    const tier = TIER_NAMES[i];
    const bp = blueprints[tier];
    const gBands = makeQuadGeometry(
      THREE, CORNERS,
      PARTICLE_ATTRS.map((a) => ({ name: a[0], array: bp.bands[a[1]], size: a[2] })),
      bp.bands.count
    );
    const gFiligree = makeQuadGeometry(
      THREE, CORNERS,
      PARTICLE_ATTRS.map((a) => ({ name: a[0], array: bp.filigree[a[1]], size: a[2] })),
      bp.filigree.count
    );
    const gSparks = makeQuadGeometry(
      THREE, CORNERS,
      SPARK_ATTRS.map((a) => ({ name: a[0], array: bp.sparks[a[1]], size: a[2] })),
      bp.sparks.count
    );
    geometries[tier] = { bands: gBands, filigree: gFiligree, sparks: gSparks };
  }

  const group = new THREE.Group();
  group.name = "StarAltar";
  group.position.set(0, metrics.groundY, 0);

  const veil = new THREE.Mesh(veilGeo, veilMat);
  veil.name = "StarAltarVeil";
  veil.renderOrder = 1;
  veil.frustumCulled = false;
  const bands = new THREE.Mesh(geometries[activeTier].bands, particleMat);
  bands.name = "StarAltarBands";
  bands.renderOrder = 2;
  bands.frustumCulled = false;
  const filigree = new THREE.Mesh(geometries[activeTier].filigree, particleMat);
  filigree.name = "StarAltarFiligree";
  filigree.renderOrder = 3;
  filigree.frustumCulled = false;
  const sparks = new THREE.Mesh(geometries[activeTier].sparks, sparkMat);
  sparks.name = "StarAltarSparks";
  sparks.renderOrder = 3;
  sparks.frustumCulled = false;
  sparks.visible = false;
  group.add(veil, bands, filigree, sparks);

  let disposed = false;
  const current = {
    elapsed: ALTAR_TIMELINE.duration, time: 0, steady: true, live: false, reduced: false,
    exporting: false, mix: 0, dim: 1, fade: 1, presence: 1, visible: true,
  };

  /**
   * @param {number} elapsedSeconds live entrance clock 0..8.4 (ignored when steady)
   * @param {number} [timeSeconds=0] continuous world clock; frozen at 0 for reduced
   * @param {{steady?:boolean, mix?:number, dim?:number, reduced?:boolean, exporting?:boolean}} [options]
   */
  function update(elapsedSeconds, timeSeconds, options) {
    if (disposed) return;
    const o = options || EMPTY_OPTIONS;
    const reduced = !!o.reduced;
    const exporting = !!o.exporting;
    const wantSteady = o.steady === undefined ? true : !!o.steady;
    const live = !(wantSteady || reduced || exporting);
    const rawElapsed = timeValue(elapsedSeconds);
    const t = live ? Math.min(rawElapsed, ALTAR_TIMELINE.duration) : ALTAR_TIMELINE.duration;
    const clock = reduced ? 0 : timeValue(timeSeconds);
    const mixVal = clamp01(Number.isFinite(o.mix) ? o.mix : 0);
    const fade = altarGalaxyFade(mixVal);
    const dimVal = Number.isFinite(o.dim) ? clamp01(o.dim) : 1;
    const presence = fade * altarDimGain(dimVal);

    sharedU.uTime.value = clock;
    sharedU.uElapsed.value = t;
    sharedU.uLive.value = live ? 1 : 0;
    sharedU.uWake.value = live ? altarWake(t) : 0;
    sharedU.uGather.value = live ? altarGather(t) : 0;
    sharedU.uSettle.value = live ? altarSettle(t) : 1;
    sharedU.uRipple.value = live ? altarRipple(t) : 0;
    sharedU.uFade.value = fade;
    sharedU.uDim.value = dimVal;

    const show = presence > 0.002 && (live ? t >= ALTAR_TIMELINE.whisperStart : true);
    group.visible = show;
    veil.visible = show;
    bands.visible = show;
    filigree.visible = show;
    sparks.visible = show && live && t >= ALTAR_TIMELINE.wakeStart && t < ALTAR_TIMELINE.sparkEnd;

    current.elapsed = t;
    current.time = clock;
    current.steady = !live;
    current.live = live;
    current.reduced = reduced;
    current.exporting = exporting;
    current.mix = mixVal;
    current.dim = dimVal;
    current.fade = fade;
    current.presence = presence;
    current.visible = show;
  }

  /** Restore the creation-time state: quiet completed altar, clock 0, mix 0, dim 1. */
  function reset() {
    if (disposed) return;
    update(0, 0, RESET_OPTIONS);
  }

  /** Swap to a pre-built tier without allocating; invalid names keep the current tier. */
  function setQuality(name) {
    if (disposed) return activeTier;
    if (name !== "high" && name !== "balanced" && name !== "low") return activeTier;
    if (name === activeTier) return activeTier;
    activeTier = name;
    const tg = geometries[activeTier];
    bands.geometry = tg.bands;
    filigree.geometry = tg.filigree;
    sparks.geometry = tg.sparks;
    return activeTier;
  }

  /** Idempotent: unlink from parent, clear children, dispose all geometries & materials. */
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (group.parent && group.parent.remove) group.parent.remove(group);
    while (group.children.length) group.remove(group.children[0]);
    for (const key in geometries) {
      const entry = geometries[key];
      if (key === "veil") entry.dispose();
      else { entry.bands.dispose(); entry.filigree.dispose(); entry.sparks.dispose(); }
    }
    for (let i = 0; i < materials.length; i++) materials[i].dispose();
    group.visible = false;
    current.visible = false;
    current.presence = 0;
  }

  /** Debug snapshot (allocates a small object; never call inside the frame loop). */
  function getState() {
    return {
      quality: activeTier,
      elapsed: current.elapsed,
      time: current.time,
      steady: current.steady,
      live: current.live,
      reduced: current.reduced,
      exporting: current.exporting,
      mix: current.mix,
      dim: current.dim,
      fade: current.fade,
      presence: current.presence,
      visible: current.visible,
    };
  }

  const uniforms = combineUniforms(veilExtraU);
  for (const k in sparkExtraU) uniforms[k] = sparkExtraU[k];

  // Seed the steady completed pose immediately (so ?skipintro / first frame is never blank).
  update(0, 0, RESET_OPTIONS);

  return {
    group,
    update,
    reset,
    setQuality,
    dispose,
    get quality() { return activeTier; },
    get counts() { return ALTAR_BREAKDOWN[activeTier]; },
    getState,
    uniforms,
    layers: { veil, bands, filigree, sparks },
    timeline: ALTAR_TIMELINE,
    palette: ALTAR_PALETTE,
  };
}

export default createStarAltar;
