/**
 * ornament-kit.js — 星愿来信 / Starlit Letters
 * ---------------------------------------------------------------------------
 * 真正有体积的圣诞挂饰：玻璃彩球（带金属冠与挂环）、立体蓬松爱心（带小挂环）、
 * 带两条飘带的缎面蝴蝶结；每种造型都使用 InstancedMesh，实例色由 instanceColor
 * 提供，全部挂饰（含 additive 星点 halo）只占 6 个 draw call。
 *
 * 这个模块不 import 任何东西（包括 three），完全独立于 app.js：
 *
 *   import { createOrnamentKit } from "./ornament-kit.js";
 *
 *   const ornaments = createOrnamentKit({
 *     THREE,                                  // 必须：three r170 模块命名空间
 *     tree: { base: -5, height: 11.2, radius: 4.28, tiers: 9, branches: 14 },
 *     seed: 20261225,                         // 可选
 *     quality: "high",                        // "high" | "balanced" | "low"
 *     palette: undefined,                     // 可选，见下
 *   });
 *   scene.add(ornaments.group);
 *
 *   // 每帧在 renderFrame() 里（state.mix / state.beat / state.intro 更新之后）：
 *   ornaments.update({ time, beat: state.beat, mix: state.mix, intro: state.intro });
 *
 *   // 画质切换（等价于 app.js 的 activeTierName）：
 *   ornaments.setQuality(activeTierName);
 *
 *   // 卸载：
 *   ornaments.dispose();
 *
 * 数量（ORNAMENT_QUALITY）:  high 28 球 / 12 心 / 8 结；balanced 18 / 8 / 5；low 10 / 4 / 2。
 *
 * 挂点：按 app.js 里轮生冷杉枝层的构造公式（tierR/s/角度/下垂 0.3·s²）取枝梢表面，
 * 并做了屏幕空间布点：在 1440×900、默认镜头（fov 41，机位 (0,2.3,26.4)，看向 (0,0.6,0)）
 * 下避开当前 10 张示例拍立得、6 个礼物盒的投影与左下标题安全区（x < 43%W 且 y > 56.5%H），
 * 球体/爱心/蝴蝶结之间保留 ≥ 2px 的屏幕间隙，因此在默认视角里它们落在照片之间的空档、
 * 树缘和树梢周围，不会挡住照片中心，也不会掉进标题里。照片换了/镜头转动后不再保证。
 *
 * 材质：没有外部 HDR。用一张程序化生成的 half-float equirect 夜景环境图（暖色 key 柔光箱、
 * 冷蓝轮廓光、暖色地面反光与一把仙女灯点光）作为 envMap，three 的 WebGLCubeUVMaps 会自动
 * 把它 PMREM 化；材质本体是 MeshPhysicalMaterial（clearcoat + iridescence / sheen）+
 * 直射灯高光 + 通过 onBeforeCompile 注入的、随实例色变化的菲涅尔边缘光与微微内发光。
 * 全部色彩都来自实例色（instanceColor），基色为白色；金色冠、挂环为共享金属材质。
 *
 * 最终收敛值（lead 复测后的一轮调整，数量与避让逻辑不变）：
 *   尺寸：球径 0.18–0.34、爱心高 0.22–0.31、蝴蝶结缩放 0.325–0.41（整体比首版小约 35%）。
 *   颜色：色板先按亮度做 1.18–1.20× 线性饱和度 + 0.82–0.86 压深（红宝石=深红、金=暖金、
 *         青/翡翠/紫更浓），再叠加 0.95–1.07 的逐实例明度变化。
 *   材质：envMapIntensity 玻璃 0.60 / 爱心 0.53 / 蝴蝶结 0.52 / 金属 0.74（较首版约 −44%）；
 *         iridescence 0.14；rim/glow 玻璃 0.37/0.045、爱心 0.28/0.05、蝴蝶结 0.18/0.02（约 −40%）；
 *         程序环境里的柔光箱改小变亮，让球面大部分反射暗夜、只留少量锐利宝石高光，不泛白。
 *   halo：74 / 48 / 26（high / balanced / low），尺寸与 alpha 较首版累计降约 55%。
 *
 * 动画：update() 是 (time, beat, mix, intro) 的纯函数，不累积状态、不重建几何/材质、
 * 每帧不 new 任何对象（向量/矩阵/四元数都是闭包内复用的 scratch）。
 *   intro 0→1：每件挂饰在 0.62–0.92 内错峰出现（起点 0.62–0.855，时长 55–63ms），
 *             以实例矩阵缩放 + easeOutBack 弹入（带一点上提/摆正）。
 *   mix   0→1：0.42 内完成，e = smoothstep(mix/0.42)；挂饰一边绕树轴旋转（0.9–2.4 rad）、
 *             向树轴收拢 88% 并略带上浮，一边把矩阵缩放收到 0；mix 回落时原路可逆展开。
 *   beat      ：轻微缩放脉冲 + halo 变大变亮 + 菲涅尔边缘光稍强。
 *   time      ：挂饰轻微钟摆式摆动；halo 星点缓慢绕挂饰转动并闪烁。
 *
 * 限制：不是交互对象（没有 raycast/事件）；不向场景加灯、不依赖 renderer/composer，
 * halo 点尺寸按固定投影系数 1200（1440×900 / fov 41 时约等于真实值）换算像素，
 * 极端分辨率下会略有偏差；屏幕空间避让只对上述默认桌面机位、10 张示例拍立得与默认
 * 礼物盒布局做了调校（这些锚点/礼盒参数抄自 app.js，独立于它运行）。
 * 如需在 app 中移除，调用 dispose() 会释放几何、材质、环境贴图并清空 group。
 */

export const ORNAMENT_QUALITY = Object.freeze({
  high: Object.freeze({ balls: 28, hearts: 12, bows: 8 }),
  balanced: Object.freeze({ balls: 18, hearts: 8, bows: 5 }),
  low: Object.freeze({ balls: 10, hearts: 4, bows: 2 }),
});

/** 任务指定的宝石色板；实例上着色（不是贴图）。 */
export const ORNAMENT_PALETTE = Object.freeze({
  ruby: "#FF526B",
  gold: "#FFD58C",
  cyan: "#7BE5FF",
  emerald: "#57D59A",
  violet: "#B69BFF",
  pearl: "#FFF1D6",
});

const TAU = Math.PI * 2;
const MIX_END = 0.42;
const INTRO_FIRST = 0.62;
const INTRO_LAST = 0.855; // 最晚的“开始出现”时刻；+ 最长时长 0.063 = 0.918 < 0.92
const INTRO_SPAN = INTRO_LAST - INTRO_FIRST;
const INTRO_DUR_MIN = 0.055;
const INTRO_DUR_VAR = 0.008;
const DEFAULT_TREE = Object.freeze({ base: -5, height: 11.2, radius: 4.28, tiers: 9, branches: 14 });
const PALETTE_KEYS = ["ruby", "gold", "cyan", "emerald", "violet", "pearl"];
const BALL_WEIGHTS = [0.21, 0.19, 0.15, 0.15, 0.15, 0.15];
const BOW_SLOTS = ["gold", "ruby", "pearl", "emerald", "violet", "gold", "cyan", "gold"];
/**
 * Final-pass jewel tone: push a linear-working-space color away from its luminance by
 * `saturation` and scale it by `gain` (clamped to [0,1]). This is what turns the task's
 * bright candy hexes into deep ruby / warm gold / rich cyan / emerald / violet instance colors.
 */
function jewelTone(color, saturation, gain) {
  const r = color.r;
  const g = color.g;
  const b = color.b;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  color.r = Math.min(1, Math.max(0, (lum + (r - lum) * saturation) * gain));
  color.g = Math.min(1, Math.max(0, (lum + (g - lum) * saturation) * gain));
  color.b = Math.min(1, Math.max(0, (lum + (b - lum) * saturation) * gain));
  return color;
}
const HALO_POINT_SCALE = 1200; // 1440×900 / fov 41 桌面机位下每世界单位的像素系数
const KINDS = ["ball", "heart", "bow"];
const QUALITY_KEYS = ["high", "balanced", "low"];

// 默认参考机位（与 app.js 启动时一致），用于屏幕空间避让/布点。只做数学投影，不创建 renderer。
const REF_VIEW = Object.freeze({
  width: 1440,
  height: 900,
  fov: 41,
  eye: Object.freeze([0, 2.3, 26.4]),
  target: Object.freeze([0, 0.6, 0]),
});
// app.js 里 10 张示例回忆的拍立得（n = 10）的 u/角度/高度公式与画幅：
// 横向原图 640×480 → 卡片宽高比 ≈ 1.082；竖向 480×640 → ≈ 0.67。
const PHOTO_ASPECT_10 = Object.freeze([1.082, 0.67, 1.082, 1.082, 1.082, 0.67, 1.082, 0.67, 0.67, 1.082]);
// app.js 里的 6 个礼物盒（地面 y = base − 0.35；ry 为绕 Y 的小旋转）。
const GIFT_BOXES = Object.freeze([
  { x: -3.8, z: 2.3, w: 1.18, h: 1.0, d: 1.0, ry: 0.2 },
  { x: -2.35, z: 3.25, w: 1.4, h: 1.28, d: 1.12, ry: -0.16 },
  { x: 0.2, z: 3.65, w: 0.86, h: 0.94, d: 0.86, ry: 0.34 },
  { x: 2.72, z: 3.1, w: 1.28, h: 1.27, d: 1.12, ry: 0.1 },
  { x: 4.22, z: 1.9, w: 0.96, h: 0.9, d: 0.96, ry: -0.34 },
  { x: 3.35, z: -0.4, w: 1.05, h: 1.1, d: 1.0, ry: 0.42 },
]);
// 左下标题安全区（1440×900 参考画幅，归一化）：x < 43% W 且 y > 56.5% H。
const TITLE_SAFE = Object.freeze({ x0: 0, x1: 0.43, y0: 0.565, y1: 1 });

// ───────────────────────────────────────────────────────────────────────────
// Small math helpers
// ───────────────────────────────────────────────────────────────────────────
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(x) {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}
function easeOutBack(t, c1) {
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normalizeTree(tree) {
  const src = tree && typeof tree === "object" ? tree : DEFAULT_TREE;
  const out = {};
  for (const k of ["base", "height", "radius", "tiers", "branches"]) {
    const v = Number(src[k]);
    out[k] = Number.isFinite(v) ? v : DEFAULT_TREE[k];
  }
  out.tiers = Math.max(2, Math.round(out.tiers));
  out.branches = Math.max(3, Math.round(out.branches));
  out.radius = Math.max(0.5, out.radius);
  out.height = Math.max(1, out.height);
  return out;
}

function normalizeQuality(q) {
  const s = typeof q === "string" ? q.toLowerCase() : "";
  if (s === "balanced" || s === "medium" || s === "mid") return "balanced";
  if (s === "low" || s === "lite") return "low";
  return "high";
}

function makeColor(THREE, value, fallback) {
  try {
    if (value !== undefined && value !== null) return new THREE.Color(value);
  } catch (err) {
    /* fall through to fallback */
  }
  return new THREE.Color(fallback);
}

/**
 * palette:
 *   undefined           → ORNAMENT_PALETTE 六色
 *   { ruby, gold, ... } → 合并到默认六色；可选 berries:[...] 给爱心、ribbon:[...] 给蝴蝶结
 *   [c1, c2, ...]       → 作为彩球色轮（至少 1 个）；爱心仍由 ruby 派生浆果色
 */
function resolvePalette(THREE, palette) {
  const raw = {};
  for (const k of PALETTE_KEYS) raw[k] = ORNAMENT_PALETTE[k];
  let ballKeys = PALETTE_KEYS.slice();
  let berries = null;
  let ribbons = null;

  if (Array.isArray(palette)) {
    const arr = palette.filter((v) => v !== undefined && v !== null);
    if (arr.length) {
      ballKeys = arr.map((_, i) => "c" + i);
      arr.forEach((v, i) => {
        raw["c" + i] = v;
      });
    }
  } else if (palette && typeof palette === "object") {
    for (const k of PALETTE_KEYS) if (palette[k] !== undefined) raw[k] = palette[k];
    if (Array.isArray(palette.berries) && palette.berries.length) berries = palette.berries;
    else if (palette.berries !== undefined) berries = [palette.berries];
    if (Array.isArray(palette.ribbon) && palette.ribbon.length) ribbons = palette.ribbon;
    else if (palette.ribbons && Array.isArray(palette.ribbons) && palette.ribbons.length) ribbons = palette.ribbons;
  }

  const colors = {};
  for (const k of Object.keys(raw)) colors[k] = makeColor(THREE, raw[k], ORNAMENT_PALETTE[PALETTE_KEYS[0]] || "#FF526B");
  const fallback = colors.ruby || colors[PALETTE_KEYS[0]] || new THREE.Color("#FF526B");

  const ballTones = ballKeys.map((key) => ({
    name: key,
    color: jewelTone(colors[key].clone(), 1.2, 0.82),
    weight: PALETTE_KEYS.indexOf(key) >= 0 ? BALL_WEIGHTS[PALETTE_KEYS.indexOf(key)] : 1 / ballKeys.length,
  }));

  // 红/莓果色：ruby 与深酒红、莓紫、亮糖粉的线性混合，保证是同一支红色系。
  let heartTones;
  if (berries) {
    heartTones = berries.map((v, i) => makeColor(THREE, v, ORNAMENT_PALETTE[PALETTE_KEYS[i % PALETTE_KEYS.length]] || "#FF526B").clone());
  } else {
    const ruby = fallback.clone();
    const wine = new THREE.Color("#4B102B");
    const berry = new THREE.Color("#C9345B");
    const sugar = new THREE.Color("#FF8E9D");
    heartTones = [
      jewelTone(ruby.clone(), 1.14, 0.86),
      jewelTone(ruby.clone().lerp(wine, 0.34), 1.14, 0.86),
      jewelTone(ruby.clone().lerp(berry, 0.46), 1.14, 0.86),
      jewelTone(ruby.clone().lerp(sugar, 0.24), 1.1, 0.85),
    ];
  }

  let bowTones;
  if (ribbons) {
    bowTones = ribbons.map((v, i) => makeColor(THREE, v, ORNAMENT_PALETTE[PALETTE_KEYS[i % PALETTE_KEYS.length]] || "#FFD58C").clone());
  } else {
    bowTones = BOW_SLOTS.map((key) => jewelTone((colors[key] || fallback).clone(), 1.18, 0.84));
  }

  return { ballTones, heartTones, bowTones, colors };
}

// ───────────────────────────────────────────────────────────────────────────
// Screen-space placement (runs once per quality tier at creation)
// ───────────────────────────────────────────────────────────────────────────

/** 把 app.js 里 10 张示例拍立得 + 6 个礼物盒投到参考镜头，得到避让矩形。 */
function buildViewPlan(THREE, tree) {
  const VW = REF_VIEW.width;
  const VH = REF_VIEW.height;
  const cam = new THREE.PerspectiveCamera(REF_VIEW.fov, VW / VH, 0.1, 320);
  cam.position.set(REF_VIEW.eye[0], REF_VIEW.eye[1], REF_VIEW.eye[2]);
  cam.lookAt(REF_VIEW.target[0], REF_VIEW.target[1], REF_VIEW.target[2]);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const fpx = (VH * 0.5) / Math.tan((REF_VIEW.fov * Math.PI) / 360);
  const vec = new THREE.Vector3();
  const project = (x, y, z, out) => {
    vec.set(x, y, z).project(cam);
    out.px = (vec.x * 0.5 + 0.5) * VW;
    out.py = (-vec.y * 0.5 + 0.5) * VH;
    const dx = x - REF_VIEW.eye[0];
    const dy = y - REF_VIEW.eye[1];
    const dz = z - REF_VIEW.eye[2];
    out.pxu = fpx / Math.sqrt(dx * dx + dy * dy + dz * dz);
    return out;
  };

  const occluders = [];
  const out = { px: 0, py: 0, pxu: 0 };

  // 10 polaroids — exactly layoutPhotos() with n = 10.
  for (let k = 0; k < 10; k++) {
    const u = 0.115 + 0.685 * (1 - (k + 0.5) / 10);
    const a = k * 2.39996 + 0.55;
    const r = tree.radius * Math.pow(1 - u, 0.94) + 0.56;
    const h = 1.0 + ((k * 0.381966 + 0.23) % 1) * 0.38;
    project(Math.cos(a) * r, tree.base + u * tree.height + 0.04, Math.sin(a) * r, out);
    const hh = out.pxu * h * 0.5;
    const hw = hh * PHOTO_ASPECT_10[k];
    occluders.push({ tag: "photo" + k, x0: out.px - hw, x1: out.px + hw, y0: out.py - hh, y1: out.py + hh });
  }

  // 6 gift boxes — project the 8 corners of a slightly padded box (ribbon loops included).
  const groundY = tree.base - 0.35;
  const gx = { px: 0, py: 0, pxu: 0 };
  for (let gi = 0; gi < GIFT_BOXES.length; gi++) {
    const g = GIFT_BOXES[gi];
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    const cs = Math.cos(g.ry);
    const sn = Math.sin(g.ry);
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = 0; sy <= 1; sy += 1) {
        for (let sz = -1; sz <= 1; sz += 2) {
          const lx = sx * g.w * 0.53;
          const lz = sz * g.d * 0.53;
          const ly = groundY + (sy ? g.h + g.w * 0.16 : 0);
          const wx = g.x + lx * cs + lz * sn;
          const wz = g.z - lx * sn + lz * cs;
          project(wx, ly, wz, gx);
          if (gx.px < x0) x0 = gx.px;
          if (gx.px > x1) x1 = gx.px;
          if (gx.py < y0) y0 = gx.py;
          if (gx.py > y1) y1 = gx.py;
        }
      }
    }
    occluders.push({ tag: "gift" + gi, x0, x1, y0, y1 });
  }

  // The reference view is symmetric in x; these NDC margins hold for any aspect ratio
  // when the default desktop camera pose is kept.
  return {
    VW,
    VH,
    project,
    occluders,
    title: { x0: TITLE_SAFE.x0 * VW, x1: TITLE_SAFE.x1 * VW, y0: TITLE_SAFE.y0 * VH, y1: TITLE_SAFE.y1 * VH },
  };
}

function rectDistance(r, x, y) {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dy = Math.max(r.y0 - y, 0, y - r.y1);
  if (dx === 0 && dy === 0) return -Math.min(x - r.x0, r.x1 - x, y - r.y0, r.y1 - y);
  return Math.hypot(dx, dy);
}

/** Gap in px between two screen footprints; a circle is {rect:false,cx,cy,r}, a rect is {rect:true,x0,x1,y0,y1}. */
function footprintGap(a, b) {
  if (!a.rect && !b.rect) {
    const dx = a.cx - b.cx;
    const dy = a.cy - b.cy;
    return Math.hypot(dx, dy) - a.r - b.r;
  }
  if (a.rect && b.rect) {
    return Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1);
  }
  const c = a.rect ? b : a;
  const r = a.rect ? a : b;
  return rectDistance(r, c.cx, c.cy) - c.r;
}

function allocateTiers(n, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (w / sum) * n);
  const base = raw.map(Math.floor);
  const rem = n - base.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]);
  for (let i = 0; i < rem; i++) base[order[i][1]]++;
  return base;
}

function allocateTierList(counts, rng) {
  const list = [];
  counts.forEach((c, ti) => {
    for (let i = 0; i < c; i++) list.push(ti);
  });
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = list[i];
    list[i] = list[j];
    list[j] = t;
  }
  return list;
}

/**
 * Build one quality tier's full layout: items (balls / hearts / bows) + halos.
 * All objects created here are init-time only; update() never allocates.
 */
function buildLayout(THREE, tree, palette, seed, quality, plan) {
  const rng = mulberry32((seed ^ hashString("layout:" + quality) ^ 0x85ebca6b) >>> 0);
  const cosmetic = mulberry32((seed ^ hashString("cosmetic:" + quality) ^ 0x27d4eb2f) >>> 0);
  const counts = ORNAMENT_QUALITY[quality];
  const tiers = tree.tiers;
  const tau = TAU;
  const rr30 = tree.radius;
  const H = tree.height;
  const baseY = tree.base;
  const branchStep = tau / tree.branches;

  const wb = [];
  const wh = [];
  const ww = [];
  for (let ti = 0; ti < tiers; ti++) {
    const uM = (ti + 0.45) / tiers;
    wb.push(Math.pow(1 - uM * 0.95, 0.94) + 0.24);
    wh.push(0.55 + 0.6 * Math.pow(1 - uM, 0.7));
    ww.push(0.5 + Math.pow(1 - uM, 0.6));
  }

  const toPlace = [];
  const ballTiers = allocateTierList(allocateTiers(counts.balls, wb), rng);
  for (let i = 0; i < counts.balls; i++) {
    const roll = i % 6;
    // 最后一轮再缩小 10%：球径 0.18–0.34（大/小/中三层分布），比首版小约 35%。
    const dia = roll === 0 ? 0.30 + rng() * 0.04 : roll === 1 ? 0.18 + rng() * 0.036 : 0.23 + rng() * 0.063;
    toPlace.push({ kind: "ball", tier: ballTiers[i], dia, radius: dia * 0.5 });
  }
  const heartTiers = allocateTierList(allocateTiers(counts.hearts, wh), rng);
  for (let i = 0; i < counts.hearts; i++) {
    const h = 0.22 + ((i + 0.5) / counts.hearts) * 0.09;
    toPlace.push({ kind: "heart", tier: heartTiers[i], h });
  }
  const bowTiers = allocateTierList(allocateTiers(counts.bows, ww), rng);
  for (let i = 0; i < counts.bows; i++) {
    const bowScale = 0.325 + ((i + 0.5) / counts.bows) * 0.085;
    // NB: `bowScale` (not `s`) — the placement result below carries `s` = branch-tip fraction.
    toPlace.push({ kind: "bow", tier: bowTiers[i], bowScale });
  }

  // Bigger / rarer pieces claim their spots first.
  const orderRank = { bow: 0, heart: 1, ball: 2 };
  toPlace.sort((a, b) => orderRank[a.kind] - orderRank[b.kind] || a.tier - b.tier);

  const project = plan.project;
  const pv = { px: 0, py: 0, pxu: 0 };
  const stages = [
    { frontMin: 0.15, gapNeed: 4.2, pad: 4, anyTier: false },
    { frontMin: 0.02, gapNeed: 3.0, pad: 3, anyTier: false },
    { frontMin: 0.02, gapNeed: 3.0, pad: 3, anyTier: true },
    { frontMin: -0.25, gapNeed: 2.2, pad: 1.5, anyTier: true },
    { frontMin: -1.0, gapNeed: 1.0, pad: 0.5, anyTier: true },
  ];
  const uMin = 0.055;
  const uMax = 0.95;
  const placed = [];

  for (let ii = 0; ii < toPlace.length; ii++) {
    const it = toPlace[ii];
    const isBall = it.kind === "ball";
    const isHeart = it.kind === "heart";
    const isBow = it.kind === "bow";
    // 3D separation radius + screen footprint. Balls/hearts are circles (lateral half-extent
    // with a small padding); bows are rectangles because their loops & streamers are tall.
    it.sw = isBall ? it.radius : isHeart ? it.h * 0.5 : it.bowScale * 0.62;
    const lateral = isBall ? it.radius * 1.125 : isHeart ? it.h * 0.51 : it.bowScale * 0.58;
    const cands = [];
    const N = 560;
    for (let a = 0; a < N; a++) {
      const anyTier = a >= N * 0.55;
      const ti = anyTier ? Math.floor(rng() * tiers) : it.tier;
      const branch = Math.floor(rng() * tree.branches);
      const s = 0.72 + 0.28 * Math.pow(rng(), 0.7);
      const f = 0.06 + 0.86 * rng();
      const u = (ti + 0.075 + f * 0.82) / tiers;
      if (u < uMin || u > uMax) continue;
      const jitter = (rng() - 0.5) * 0.19;
      const ang = branch * branchStep + ti * 0.61 + jitter;
      const tierR = rr30 * Math.pow(1 - u * 0.95, 0.94) * (0.95 + 0.055 * Math.sin(ti * 2.1));
      const out = 0.035 + 0.075 * rng();
      const rad = tierR * s * (0.93 + 0.1 * rng()) + out;
      const drop = isBall ? it.radius * 0.55 : isHeart ? it.h * 0.1 : 0.02;
      const y = baseY + u * H - 0.3 * s * s - drop;
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad;
      project(x, y, z, pv);
      const rpx = pv.pxu * lateral;
      let foot;
      if (isBow) {
        const bsPx = pv.pxu * it.bowScale;
        foot = {
          rect: true,
          x0: pv.px - bsPx * 0.58,
          x1: pv.px + bsPx * 0.58,
          y0: pv.py - bsPx * 0.3,
          y1: pv.py + bsPx * 0.86,
        };
        if (foot.x0 < 16 || foot.x1 > plan.VW - 16 || foot.y0 < 146 || foot.y1 > 780) continue;
      } else {
        foot = { rect: false, cx: pv.px, cy: pv.py, r: rpx };
        if (pv.px - rpx < 16 || pv.px + rpx > plan.VW - 16) continue;
        if (pv.py - rpx < 146 || pv.py + rpx > 780) continue;
      }
      const front = z / Math.max(1e-4, Math.hypot(x, z));
      let ocClear = Infinity;
      for (let oi = 0; oi < plan.occluders.length; oi++) {
        const ob = plan.occluders[oi];
        const d = (isBow ? footprintGap(foot, { rect: true, x0: ob.x0, x1: ob.x1, y0: ob.y0, y1: ob.y1 }) : rectDistance(ob, pv.px, pv.py) - rpx) - 5;
        if (d < ocClear) ocClear = d;
      }
      if (ocClear < 0) continue;
      const titleClear = isBow
        ? footprintGap(foot, { rect: true, x0: plan.title.x0, x1: plan.title.x1, y0: plan.title.y0, y1: plan.title.y1 })
        : rectDistance(plan.title, pv.px, pv.py) - rpx;
      if (titleClear < 0) continue;
      let gapPx = Infinity;
      let gap3 = Infinity;
      for (let q = 0; q < placed.length; q++) {
        const other = placed[q];
        const dpx = footprintGap(foot, other.foot);
        if (dpx < gapPx) gapPx = dpx;
        const d3 = Math.hypot(x - other.x, y - other.y, z - other.z) - it.sw - other.sw;
        if (d3 < gap3) gap3 = d3;
      }
      cands.push({
        x,
        y,
        z,
        ang,
        s,
        u,
        tier: ti,
        px: pv.px,
        py: pv.py,
        rpx,
        foot,
        pxu: pv.pxu,
        gapPx,
        gap3,
        ocClear,
        titleClear,
        front,
        match: ti === it.tier ? 1 : 0,
      });
    }

    let best = null;
    for (let si = 0; si < stages.length && !best; si++) {
      const req = stages[si];
      let bestScore = -Infinity;
      for (let ci = 0; ci < cands.length; ci++) {
        const c = cands[ci];
        if (c.front < req.frontMin || c.gapPx < req.gapNeed || c.gap3 < 0.02 || c.ocClear < req.pad) continue;
        if (!req.anyTier && c.tier !== it.tier) continue;
        const score =
          Math.min(c.gapPx, 48) * 2.0 +
          Math.min(c.ocClear, 26) * 1.1 +
          c.front * 15 +
          c.s * 7 +
          c.match * 2.5 +
          c.titleClear * 0.15 +
          rng() * 2.2;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
    }
    if (!best) {
      // Very defensive fallback: pick the least-bad candidate (should not trigger for the
      // shipped tree/palette/qualities; verified by tools/QA).
      let fs = -Infinity;
      for (let ci = 0; ci < cands.length; ci++) {
        const c = cands[ci];
        const sc = Math.min(c.gapPx, 20) * 3 + Math.min(c.ocClear, 20) * 1.5 + c.front * 5;
        if (sc > fs) {
          fs = sc;
          best = c;
        }
      }
    }
    if (!best) continue; // no valid point at all (extremely narrow custom tree) — leave it out
    placed.push(Object.assign({}, it, best, { fallback: best.gapPx < 0 || best.ocClear < 0 }));
  }

  // ── Assign colours & per-instance animation data (cosmetic RNG only) ──────
  const ballToneSeq = [];
  {
    const n = counts.balls;
    const tones = palette.ballTones;
    const m = tones.length;
    const seq = [];
    for (let i = 0; i < Math.min(n, m); i++) seq.push(i);
    const weights = tones.map((t) => t.weight);
    let wsum = 0;
    for (let i = 0; i < weights.length; i++) wsum += weights[i];
    for (let i = seq.length; i < n; i++) {
      let r = cosmetic() * wsum;
      let pick = 0;
      for (let k = 0; k < m; k++) {
        r -= weights[k];
        if (r <= 0) {
          pick = k;
          break;
        }
      }
      seq.push(pick);
    }
    for (let i = seq.length - 1; i > 0; i--) {
      const j = Math.floor(cosmetic() * (i + 1));
      const t = seq[i];
      seq[i] = seq[j];
      seq[j] = t;
    }
    for (let i = 0; i < seq.length; i++) ballToneSeq.push(seq[i]);
  }
  const heartSeq = [];
  {
    const n = counts.hearts;
    const m = palette.heartTones.length;
    const seq = [];
    for (let i = 0; i < n; i++) seq.push(i % m);
    for (let i = seq.length - 1; i > 0; i--) {
      const j = Math.floor(cosmetic() * (i + 1));
      const t = seq[i];
      seq[i] = seq[j];
      seq[j] = t;
    }
    for (let i = 0; i < seq.length; i++) heartSeq.push(seq[i]);
  }
  const bowSeq = [];
  {
    const n = counts.bows;
    const seq = [];
    for (let i = 0; i < n; i++) seq.push(i);
    for (let i = seq.length - 1; i > 0; i--) {
      const j = Math.floor(cosmetic() * (i + 1));
      const t = seq[i];
      seq[i] = seq[j];
      seq[j] = t;
    }
    for (let i = 0; i < seq.length; i++) bowSeq.push(seq[i]);
  }

  // Intro ordering: top tiers first, slight jitter → a falling curtain of ornaments.
  const introKeys = placed.map((p) => p.y + (cosmetic() - 0.5) * 2.0);
  const introRank = placed.map((_, i) => i).sort((a, b) => introKeys[b] - introKeys[a]);
  const introStart = new Array(placed.length);
  const introDur = new Array(placed.length);
  for (let r = 0; r < introRank.length; r++) {
    const idx = introRank[r];
    const frac = introRank.length > 1 ? r / (introRank.length - 1) : 0;
    introStart[idx] = INTRO_FIRST + frac * INTRO_SPAN;
    introDur[idx] = INTRO_DUR_MIN + cosmetic() * INTRO_DUR_VAR;
  }

  const byKind = { ball: [], heart: [], bow: [] };
  const haloSpecs = [];

  for (let pi = 0; pi < placed.length; pi++) {
    const p = placed[pi];
    const localIndex = byKind[p.kind].length;
    const baseQuat = new THREE.Quaternion();
    const yaw = Math.PI * 0.5 - p.ang;

    if (p.kind === "ball") {
      const c = palette.ballTones[ballToneSeq[localIndex]].color.clone();
      c.multiplyScalar(0.95 + cosmetic() * 0.12);
      const wob = 0.985 + cosmetic() * 0.03;
      baseQuat.setFromEuler(new THREE.Euler((cosmetic() - 0.5) * 0.12, yaw, (cosmetic() - 0.5) * 0.16));
      const r = p.radius;
      const item = {
        kind: "ball",
        index: localIndex,
        color: c,
        x: p.x,
        y: p.y,
        z: p.z,
        rBase: Math.hypot(p.x, p.z),
        az: Math.atan2(p.z, p.x),
        quat: baseQuat,
        scaleX: r * wob,
        scaleY: r / wob,
        scaleZ: r * (0.985 + cosmetic() * 0.03),
        introStart: introStart[pi],
        introDur: introDur[pi],
        swirl: 0.9 + cosmetic() * 1.5,
        lift: 0.35 + cosmetic() * 1.15,
        phase: cosmetic() * TAU,
        swaySpeed: 0.55 + cosmetic() * 0.5,
        swayAmp: 0.018 + cosmetic() * 0.028,
        beatGain: 0.03 + cosmetic() * 0.025,
        px: p.px,
        py: p.py,
        radiusWorld: r,
        feather: 0,
      };
      // halo #1: soft aura, #2: four-point star
      const swayA = (cosmetic() < 0.5 ? -1 : 1) * (0.3 + cosmetic() * 0.45);
      const soft = {
        src: 0,
        shape: 0,
        owner: item,
        ox: swayA,
        oy: 0.4 + cosmetic() * 0.45,
        oz: 0.45 + cosmetic() * 0.45,
        size: 1.16 + cosmetic() * 0.49,
        alpha: 0.135 + cosmetic() * 0.064,
        phase: cosmetic(),
        speed: 0.06 + cosmetic() * 0.16,
        twSpeed: 0.7 + cosmetic() * 1.2,
      };
      {
        const l = Math.hypot(soft.ox, soft.oy, soft.oz) || 1;
        const k = (1.02 + cosmetic() * 0.26) / l;
        soft.ox *= k;
        soft.oy *= k;
        soft.oz *= k;
      }
      const star = {
        src: 0,
        shape: 1,
        owner: item,
        ox: (cosmetic() < 0.5 ? -1 : 1) * (0.45 + cosmetic() * 0.65),
        oy: (cosmetic() < 0.5 ? -1 : 1) * (0.35 + cosmetic() * 0.55),
        oz: 0.45 + cosmetic() * 0.55,
        size: 0.56 + cosmetic() * 0.3,
        alpha: 0.31 + cosmetic() * 0.12,
        phase: cosmetic(),
        speed: 0.1 + cosmetic() * 0.22,
        twSpeed: 1.1 + cosmetic() * 1.9,
      };
      {
        const l = Math.hypot(star.ox, star.oy, star.oz) || 1;
        const k = (1.06 + cosmetic() * 0.24) / l;
        star.ox *= k;
        star.oy *= k;
        star.oz *= k;
      }
      for (const h of [soft, star]) {
        const tint = c.clone().lerp(new THREE.Color("#ffffff"), h.shape ? 0.55 : 0.28);
        tint.multiplyScalar(h.shape ? 1.35 : 1.05);
        h.color = tint;
        haloSpecs.push(h);
      }
      byKind.ball.push(item);
    } else if (p.kind === "heart") {
      const c = palette.heartTones[heartSeq[localIndex] % palette.heartTones.length].clone();
      c.multiplyScalar(0.95 + cosmetic() * 0.12);
      const s = p.h * 0.5;
      baseQuat.setFromEuler(new THREE.Euler((cosmetic() - 0.5) * 0.16, yaw + (cosmetic() - 0.5) * 0.12, (cosmetic() - 0.5) * 0.2));
      const item = {
        kind: "heart",
        index: localIndex,
        color: c,
        x: p.x,
        y: p.y,
        z: p.z,
        rBase: Math.hypot(p.x, p.z),
        az: Math.atan2(p.z, p.x),
        quat: baseQuat,
        scaleX: s,
        scaleY: s,
        scaleZ: s,
        introStart: introStart[pi],
        introDur: introDur[pi],
        swirl: 0.9 + cosmetic() * 1.5,
        lift: 0.35 + cosmetic() * 1.15,
        phase: cosmetic() * TAU,
        swaySpeed: 0.65 + cosmetic() * 0.5,
        swayAmp: 0.032 + cosmetic() * 0.034,
        beatGain: 0.045 + cosmetic() * 0.03,
        px: p.px,
        py: p.py,
        radiusWorld: s,
      };
      const soft = {
        src: 1,
        shape: 0,
        owner: item,
        ox: (cosmetic() < 0.5 ? -1 : 1) * (0.45 + cosmetic() * 0.3),
        oy: 0.5 + cosmetic() * 0.35,
        oz: 0.5 + cosmetic() * 0.32,
        size: 0.71 + cosmetic() * 0.375,
        alpha: 0.135 + cosmetic() * 0.064,
        phase: cosmetic(),
        speed: 0.06 + cosmetic() * 0.15,
        twSpeed: 0.8 + cosmetic() * 1.3,
      };
      {
        const l = Math.hypot(soft.ox, soft.oy, soft.oz) || 1;
        const k = (1.25 + cosmetic() * 0.25) / l;
        soft.ox *= k;
        soft.oy *= k;
        soft.oz *= k;
      }
      {
        const tint = c.clone().lerp(new THREE.Color("#ffffff"), 0.3);
        tint.multiplyScalar(1.08);
        soft.color = tint;
        haloSpecs.push(soft);
      }
      if (localIndex % 2 === 0) {
        const star = {
          src: 1,
          shape: 1,
          owner: item,
          ox: (cosmetic() < 0.5 ? -1 : 1) * (0.55 + cosmetic() * 0.35),
          oy: (cosmetic() < 0.5 ? -1 : 1) * (0.3 + cosmetic() * 0.45),
          oz: 0.45 + cosmetic() * 0.4,
          size: 0.39 + cosmetic() * 0.19,
          alpha: 0.31 + cosmetic() * 0.105,
          phase: cosmetic(),
          speed: 0.1 + cosmetic() * 0.2,
          twSpeed: 1.2 + cosmetic() * 1.7,
        };
        {
          const l = Math.hypot(star.ox, star.oy, star.oz) || 1;
          const k = (1.28 + cosmetic() * 0.25) / l;
          star.ox *= k;
          star.oy *= k;
          star.oz *= k;
        }
        const tint = c.clone().lerp(new THREE.Color("#ffffff"), 0.6);
        tint.multiplyScalar(1.35);
        star.color = tint;
        haloSpecs.push(star);
      }
      byKind.heart.push(item);
    } else {
      const slot = palette.bowTones.length ? palette.bowTones[bowSeq[localIndex] % palette.bowTones.length].clone() : palette.colors.gold.clone();
      // satin keeps the palette hue; a touch deeper so it does not wash out under bloom.
      slot.multiplyScalar(0.99);
      const bs = p.bowScale;
      baseQuat.setFromEuler(new THREE.Euler(-0.05 + (cosmetic() - 0.5) * 0.12, yaw + (cosmetic() - 0.5) * 0.1, (cosmetic() - 0.5) * 0.2));
      const item = {
        kind: "bow",
        index: localIndex,
        color: slot,
        x: p.x,
        y: p.y,
        z: p.z,
        rBase: Math.hypot(p.x, p.z),
        az: Math.atan2(p.z, p.x),
        quat: baseQuat,
        scaleX: bs,
        scaleY: bs,
        scaleZ: bs,
        introStart: introStart[pi],
        introDur: introDur[pi],
        swirl: 0.9 + cosmetic() * 1.5,
        lift: 0.35 + cosmetic() * 1.15,
        phase: cosmetic() * TAU,
        swaySpeed: 0.75 + cosmetic() * 0.5,
        swayAmp: 0.036 + cosmetic() * 0.04,
        beatGain: 0.04 + cosmetic() * 0.03,
        px: p.px,
        py: p.py,
        radiusWorld: bs * 0.5,
      };
      byKind.bow.push(item);
    }
  }

  return { ball: { items: byKind.ball }, heart: { items: byKind.heart }, bow: { items: byKind.bow }, halos: haloSpecs };
}

// ───────────────────────────────────────────────────────────────────────────
// Geometry builders (init-time only)
// ───────────────────────────────────────────────────────────────────────────

/** Concatenate non-indexed geometries that carry position + normal. */
function mergeFlat(THREE, parts) {
  let total = 0;
  for (let i = 0; i < parts.length; i++) total += parts[i].attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  let off = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i];
    pos.set(g.attributes.position.array, off * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, off * 3);
    off += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.boundingSphere = null;
  out.computeBoundingSphere();
  return out;
}

function toFlat(THREE, geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

/**
 * A swept satin ribbon: a superellipse cross-section swept along a Catmull-Rom curve.
 * Width axis stays near the XY plane, thickness along Z; `twist(t)` rolls it for highlights.
 * Returns a non-indexed geometry with smooth normals, auto-corrected to face outward.
 */
function buildRibbon(THREE, points, opts) {
  const S = opts.segments || 40;
  const R = opts.radial || 12;
  const superN = opts.superN || 2.6;
  const widthFn = opts.widthFn || (() => opts.width);
  const thickFn = opts.thicknessFn || (() => opts.thickness);
  const twistFn = opts.twist || (() => 0);
  const notch = opts.notch || 0;

  const pts = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal", 0.5);
  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  const Z = new THREE.Vector3(0, 0, 1);
  const W0 = new THREE.Vector3();
  const B0 = new THREE.Vector3();
  const W = new THREE.Vector3();
  const B = new THREE.Vector3();
  const centers = [];
  const pos = [];

  for (let i = 0; i <= S; i++) {
    const t = i / S;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T).normalize();
    W0.crossVectors(T, Z);
    if (W0.lengthSq() < 1e-8) W0.set(0, 1, 0);
    W0.normalize();
    B0.crossVectors(T, W0).normalize();
    const th = twistFn(t);
    const c = Math.cos(th);
    const s = Math.sin(th);
    W.copy(W0).multiplyScalar(c).addScaledVector(B0, s);
    B.copy(B0).multiplyScalar(c).addScaledVector(W0, -s);
    const aw = widthFn(t) * 0.5;
    const bt = thickFn(t) * 0.5;
    centers.push({ x: P.x, y: P.y, z: P.z, tx: T.x, ty: T.y, tz: T.z });
    for (let j = 0; j < R; j++) {
      const a = (j / R) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ux = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / superN) * aw;
      const vy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / superN) * bt;
      let x = P.x + W.x * ux + B.x * vy;
      let y = P.y + W.y * ux + B.y * vy;
      let z = P.z + W.z * ux + B.z * vy;
      if (notch && i === S) {
        // swallow-tail cut: the centre line of the last ring is pulled back along the tangent
        const k = notch * (1 - Math.pow(Math.abs(ca), 0.7));
        x -= T.x * k;
        y -= T.y * k;
        z -= T.z * k;
      }
      pos.push(x, y, z);
    }
  }

  const idx = [];
  for (let i = 0; i < S; i++) {
    for (let j = 0; j < R; j++) {
      const j2 = (j + 1) % R;
      const a = i * R + j;
      const b = i * R + j2;
      const c = (i + 1) * R + j;
      const e = (i + 1) * R + j2;
      idx.push(a, b, c, b, e, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  // Make sure the normals point away from the centreline; flip all triangles if not.
  {
    const nrm = geo.attributes.normal;
    let sign = 0;
    for (let i = 1; i < S; i += Math.max(1, Math.floor(S / 6))) {
      const c0 = centers[i];
      for (let j = 0; j < R; j += Math.max(1, Math.floor(R / 4))) {
        const v = i * R + j;
        const ox = pos[v * 3] - c0.x;
        const oy = pos[v * 3 + 1] - c0.y;
        const oz = pos[v * 3 + 2] - c0.z;
        sign += ox * nrm.getX(v) + oy * nrm.getY(v) + oz * nrm.getZ(v);
      }
    }
    if (sign < 0) {
      for (let t = 0; t < idx.length; t += 3) {
        const b = idx[t + 1];
        idx[t + 1] = idx[t + 2];
        idx[t + 2] = b;
      }
      geo.setIndex(idx);
      geo.computeVertexNormals();
    }
  }

  const flat = geo.toNonIndexed();
  flat.computeBoundingSphere();
  geo.dispose();
  return flat;
}

function buildBowGeometry(THREE) {
  const rightLoop = [
    [0.030, 0.040, 0.000],
    [0.105, 0.155, 0.070],
    [0.260, 0.248, 0.105],
    [0.420, 0.215, 0.070],
    [0.515, 0.112, -0.010],
    [0.448, 0.012, -0.075],
    [0.280, -0.022, -0.045],
    [0.085, -0.028, 0.005],
  ];
  const leftLoop = rightLoop.map((p) => [-p[0], p[1] * 0.97 + 0.004, p[2]]);
  const loopOpts = (sign) => ({
    segments: 46,
    radial: 12,
    widthFn: (t) => 0.060 + 0.11 * Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.7),
    thickness: 0.034,
    twist: (t) => sign * 0.55 * Math.sin(Math.PI * t),
    superN: 2.7,
  });
  const rightTail = [
    [0.020, -0.040, 0.020],
    [0.085, -0.180, 0.075],
    [0.150, -0.350, 0.080],
    [0.205, -0.520, 0.060],
    [0.300, -0.665, 0.032],
    [0.385, -0.800, 0.016],
  ];
  const leftTail = [
    [-0.020, -0.040, 0.020],
    [-0.075, -0.175, 0.070],
    [-0.135, -0.320, 0.080],
    [-0.165, -0.470, 0.065],
    [-0.265, -0.600, 0.040],
    [-0.325, -0.735, 0.020],
  ];
  const tailOpts = (twistDir) => ({
    segments: 40,
    radial: 12,
    widthFn: (t) => 0.085 + 0.085 * Math.pow(t, 0.8),
    thicknessFn: (t) => 0.036 - 0.014 * t,
    twist: (t) => twistDir * (0.32 * Math.sin(t * 3.6) - 0.16),
    notch: 0.075,
    superN: 2.8,
  });

  const gLoopR = buildRibbon(THREE, rightLoop, loopOpts(1));
  const gLoopL = buildRibbon(THREE, leftLoop, loopOpts(-1));
  const gTailR = buildRibbon(THREE, rightTail, tailOpts(1));
  const gTailL = buildRibbon(THREE, leftTail, tailOpts(-1));

  const knot = new THREE.SphereGeometry(0.105, 20, 14);
  knot.scale(0.95, 1.12, 0.82);
  knot.translate(0, 0.004, 0.036);
  const gKnot = toFlat(THREE, knot);
  // a small wrap band across the knot (reads as the tied centre ribbon)
  const band = new THREE.TorusGeometry(0.088, 0.034, 8, 18);
  band.scale(1.0, 1.18, 0.9);
  band.rotateY(Math.PI * 0.5);
  band.translate(0.002, 0.002, 0.04);
  const gBand = toFlat(THREE, band);

  const merged = mergeFlat(THREE, [gLoopR, gLoopL, gTailR, gTailL, gKnot, gBand]);
  // Preview/debug convenience: world-space-ish reference bounds in local bow space.
  merged.userData.ornamentKind = "bow";
  [gLoopR, gLoopL, gTailR, gTailL, gKnot, gBand, knot, band].forEach((g) => g.dispose());
  return merged;
}

/**
 * Puffed 3D heart built from the classic heart curve as concentric lofted rings.
 * Front & back share the equator ring → smooth pillowed normals. Local bounds x,y ∈ [-1,1].
 */
function buildHeartGeometry(THREE) {
  const N = 64;
  const R = 14;
  const bulge = 0.36;
  const cy = -0.13;
  const rawX = new Float32Array(N);
  const rawY = new Float32Array(N);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let j = 0; j < N; j++) {
    const t = (j / N) * TAU;
    const s = Math.sin(t);
    rawX[j] = 16 * s * s * s;
    rawY[j] = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    if (rawY[j] < minY) minY = rawY[j];
    if (rawY[j] > maxY) maxY = rawY[j];
  }
  const midY = (minY + maxY) / 2;
  const halfY = (maxY - minY) / 2;
  // CCW outline viewed from +Z (reverse the t order → starts near notch's left side).
  const ox = new Float32Array(N);
  const oy = new Float32Array(N);
  for (let j = 0; j < N; j++) {
    const src = N - 1 - j;
    ox[j] = rawX[src] / 16;
    oy[j] = (rawY[src] - midY) / halfY;
  }
  const notchY = (rawY[0] - midY) / halfY;

  const pos = [];
  // centre front
  pos.push(0, cy, bulge);
  const ringSrc = (s, z) => {
    for (let j = 0; j < N; j++) {
      pos.push(ox[j] * s, cy + (oy[j] - cy) * s, z);
    }
  };
  // front rings m = 1..R-1 (ring 0 in list)
  for (let m = 1; m < R; m++) {
    const a = (m / R) * (Math.PI / 2);
    ringSrc(Math.sin(a), bulge * Math.cos(a));
  }
  // equator (shared) → list index R-1
  ringSrc(1, 0);
  // back rings m = R-1..1 → list index R..2R-2
  for (let m = R - 1; m >= 1; m--) {
    const a = (m / R) * (Math.PI / 2);
    ringSrc(Math.sin(a), -bulge * Math.cos(a));
  }
  // centre back
  pos.push(0, cy, -bulge);

  const ringStart = (r) => 1 + r * N;
  const eqIndex = R - 1; // ring list index of equator
  const lastRing = 2 * R - 3; // last ring list index (back m=1)
  const backCenter = 1 + (2 * R - 2) * N;
  const idx = [];
  // front centre fan → list ring 0
  for (let j = 0; j < N; j++) {
    const j2 = (j + 1) % N;
    idx.push(0, ringStart(0) + j, ringStart(0) + j2);
  }
  // front rings: pairs r → r+1 for r = 0..R-2
  for (let r = 0; r <= R - 2; r++) {
    const a0 = ringStart(r);
    const b0 = ringStart(r + 1);
    for (let j = 0; j < N; j++) {
      const j2 = (j + 1) % N;
      const a = a0 + j;
      const b = b0 + j;
      const c = b0 + j2;
      const d = a0 + j2;
      idx.push(a, b, c, a, c, d);
    }
  }
  // back rings: equator(r=R-1) → ... → lastRing(R..2R-3), winding reversed
  for (let r = eqIndex; r <= lastRing - 1; r++) {
    const a0 = ringStart(r);
    const b0 = ringStart(r + 1);
    for (let j = 0; j < N; j++) {
      const j2 = (j + 1) % N;
      const a = a0 + j;
      const b = b0 + j;
      const c = b0 + j2;
      const d = a0 + j2;
      idx.push(a, c, b, a, d, c);
    }
  }
  // back centre fan (reversed)
  const lb = ringStart(lastRing);
  for (let j = 0; j < N; j++) {
    const j2 = (j + 1) % N;
    idx.push(backCenter, lb + j2, lb + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return { geometry: geo, notchY, bulge };
}

function buildHeartBailGeometry(THREE, notchY) {
  const ring = new THREE.TorusGeometry(0.14, 0.04, 8, 24);
  ring.translate(0, notchY + 0.145, 0);
  const collar = new THREE.CylinderGeometry(0.07, 0.105, 0.13, 16, 1, false);
  collar.translate(0, notchY - 0.035, 0);
  const a = toFlat(THREE, ring);
  const b = toFlat(THREE, collar);
  const out = mergeFlat(THREE, [a, b]);
  ring.dispose();
  collar.dispose();
  a.dispose();
  b.dispose();
  return out;
}

function buildBallGeometry(THREE) {
  const geo = new THREE.SphereGeometry(1, 44, 30);
  geo.scale(1, 0.97, 1);
  geo.computeBoundingSphere();
  return geo;
}

function buildBallCapGeometry(THREE) {
  const rim = new THREE.TorusGeometry(0.205, 0.038, 8, 28);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, 0.955, 0);
  const crown = new THREE.CylinderGeometry(0.16, 0.235, 0.21, 22, 1, false);
  crown.translate(0, 1.06, 0);
  const collar = new THREE.CylinderGeometry(0.1, 0.15, 0.08, 18, 1, false);
  collar.translate(0, 1.19, 0);
  const hoop = new THREE.TorusGeometry(0.082, 0.027, 8, 22);
  hoop.translate(0, 1.30, 0);
  const parts = [rim, crown, collar, hoop].map((g) => toFlat(THREE, g));
  const out = mergeFlat(THREE, parts);
  [rim, crown, collar, hoop, ...parts].forEach((g) => g.dispose());
  return out;
}

// ───────────────────────────────────────────────────────────────────────────
// Procedural environment (no external HDR)
// ───────────────────────────────────────────────────────────────────────────

/**
 * A small half-float equirect night studio: warm key softbox up-left-front, cool blue rim
 * from back-right, a low warm bounce, a cool zenith, plus a handful of tiny fairy lights
 * that turn into crisp specular pinpoints on the glass. Used through material.envMap —
 * three converts it to a PMREM cube-UV map automatically on first use.
 */
function buildEnvironmentTexture(THREE, seed) {
  const W = 256;
  const H = 128;
  const data = new Uint16Array(W * H * 4);
  const toHalf = THREE.DataUtils.toHalfFloat;
  const rng = mulberry32((seed ^ 0x5eedf00d) >>> 0);
  const blobs = [];
  const dirFrom = (azDeg, elDeg) => {
    const az = (azDeg * Math.PI) / 180;
    const el = (elDeg * Math.PI) / 180;
    const ce = Math.cos(el);
    return [Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce];
  };
  const addBlob = (azDeg, elDeg, sigmaDeg, r, g, b, gain) => {
    const d = dirFrom(azDeg, elDeg);
    const sig = (sigmaDeg * Math.PI) / 180;
    blobs.push({ x: d[0], y: d[1], z: d[2], sig, cut: sig * 3.2, r: r * gain, g: g * gain, b: b * gain });
  };

  // The softboxes are deliberately SMALL and bright (jewel glints) instead of broad pale
  // washes: most of a sphere reflects the dark night gradient, which keeps the instance
  // colour (ruby / gold / cyan / emerald / violet) saturated after ACES + bloom.
  // warm key — same direction as keyLight (-4.5, 8, 8)
  addBlob(-29.4, 41.1, 6.0, 1.0, 0.83, 0.6, 15.0);
  addBlob(-46, 27, 3.4, 1.0, 0.9, 0.76, 6.5);
  // cool blue rim — matches rimLight (5, 2, -7)
  addBlob(144.5, 13.1, 6.5, 0.32, 0.52, 1.0, 9.0);
  addBlob(202, 24, 9, 0.22, 0.36, 0.9, 2.4);
  // low warm bounce — warmGlow (-1.2, -2.8, 4.1)
  addBlob(-16.3, -33.2, 10, 1.0, 0.58, 0.34, 2.4);
  // cool zenith, a dim front fill and two tight side accents
  addBlob(6, 82, 12, 0.62, 0.76, 1.0, 3.2);
  addBlob(12, 8, 26, 0.22, 0.33, 0.62, 0.9);
  addBlob(-72, 22, 7, 0.45, 0.36, 0.8, 3.0);
  addBlob(78, 28, 7, 0.3, 0.55, 0.7, 3.2);
  // warm strip behind the crown for silhouette separation
  addBlob(184, 46, 9, 1.0, 0.62, 0.36, 4.2);

  // fairy-light pinpoints scattered over the upper hemisphere
  const fairyTint = [
    [1.0, 0.82, 0.55],
    [1.0, 0.55, 0.62],
    [0.55, 0.78, 1.0],
    [0.7, 1.0, 0.88],
    [0.8, 0.66, 1.0],
    [1.0, 0.94, 0.82],
  ];
  for (let i = 0; i < 30; i++) {
    const az = rng() * 360 - 180;
    const el = -4 + Math.pow(rng(), 0.8) * 82;
    const sig = 1.1 + rng() * 1.7;
    const tint = fairyTint[Math.floor(rng() * fairyTint.length)];
    const gain = 2.4 + rng() * 6.4;
    addBlob(az, el, sig, tint[0], tint[1], tint[2], gain);
  }

  const skyLow = [0.007, 0.01, 0.022];
  const skyHorizon = [0.03, 0.052, 0.12];
  const skyZenith = [0.012, 0.02, 0.055];

  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const theta = (v - 0.5) * Math.PI;
    const cy = Math.sin(theta);
    const ct = Math.cos(theta);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const phi = (u - 0.5) * TAU;
      const dx = Math.cos(phi) * ct;
      const dz = Math.sin(phi) * ct;
      // soft night gradient
      const h1 = smoothstep((cy + 0.25) / 0.6);
      const h2 = smoothstep((cy - 0.12) / 0.75);
      let r = lerp(lerp(skyLow[0], skyHorizon[0], h1), skyZenith[0], h2);
      let g = lerp(lerp(skyLow[1], skyHorizon[1], h1), skyZenith[1], h2);
      let b = lerp(lerp(skyLow[2], skyHorizon[2], h1), skyZenith[2], h2);
      for (let k = 0; k < blobs.length; k++) {
        const bl = blobs[k];
        const dot = dx * bl.x + cy * bl.y + dz * bl.z;
        if (dot < 0.2) continue;
        const ang = Math.acos(dot > 1 ? 1 : dot);
        if (ang > bl.cut) continue;
        const q = ang / bl.sig;
        const w = Math.exp(-q * q);
        r += bl.r * w;
        g += bl.g * w;
        b += bl.b * w;
      }
      const o = (y * W + x) * 4;
      data[o] = toHalf(Math.min(r, 48));
      data[o + 1] = toHalf(Math.min(g, 48));
      data[o + 2] = toHalf(Math.min(b, 48));
      data[o + 3] = toHalf(1);
    }
  }

  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.name = "OrnamentProceduralNightStudio";
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

// ───────────────────────────────────────────────────────────────────────────
// Shaders
// ───────────────────────────────────────────────────────────────────────────

/**
 * Inject a view-dependent fresnel rim + a gentle inner glow, tinted by the instance color
 * (vColor exists because the mesh carries instanceColor), into a lit physical material.
 */
function addJewelGlow(material, uniforms, cacheKey) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOrnRim = uniforms.rim;
    shader.uniforms.uOrnGlow = uniforms.glow;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uOrnRim;\nuniform float uOrnGlow;")
      .replace(
        "#include <lights_fragment_end>",
        [
          "#include <lights_fragment_end>",
          "{",
          "  float ornNdV = clamp( dot( normalize( normal ), normalize( vViewPosition ) ), 0.0, 1.0 );",
          "  float ornFres = pow( 1.0 - ornNdV, 2.7 );",
          "  totalEmissiveRadiance += vColor.rgb * ( uOrnRim * ornFres + uOrnGlow );",
          "}",
        ].join("\n")
      );
  };
  material.customProgramCacheKey = () => cacheKey;
  material.needsUpdate = true;
}

const HALO_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  attribute float aKind;
  uniform float uPointScale;
  varying vec3 vHaloColor;
  varying float vHaloAlpha;
  varying float vHaloKind;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = clamp( aSize * uPointScale / max( 0.25, -mvPosition.z ), 1.0, 112.0 );
    vHaloColor = aColor;
    vHaloAlpha = aAlpha;
    vHaloKind = aKind;
  }
`;

const HALO_FRAGMENT = /* glsl */ `
  varying vec3 vHaloColor;
  varying float vHaloAlpha;
  varying float vHaloKind;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float r = length( q ) * 2.0;
    if ( r > 1.0 ) discard;
    float halo = pow( max( 0.0, 1.0 - r ), 3.2 );
    float core = pow( max( 0.0, 1.0 - r * 3.4 ), 2.0 );
    float ax = abs( q.x );
    float ay = abs( q.y );
    float rayH = max( 0.0, 1.0 - ay * 30.0 ) * pow( max( 0.0, 1.0 - ax * 2.0 ), 2.6 );
    float rayV = max( 0.0, 1.0 - ax * 30.0 ) * pow( max( 0.0, 1.0 - ay * 2.0 ), 2.6 );
    float d1 = abs( q.x - q.y ) * 0.7071;
    float d2 = abs( q.x + q.y ) * 0.7071;
    float diag = max( 0.0, 1.0 - d1 * 44.0 ) * pow( max( 0.0, 1.0 - d2 * 2.8 ), 2.6 )
               + max( 0.0, 1.0 - d2 * 44.0 ) * pow( max( 0.0, 1.0 - d1 * 2.8 ), 2.6 );
    float star = ( rayH + rayV ) + diag * 0.36 + core * 0.85;
    float soft = halo * 0.9 + core * 0.6;
    float shape = mix( soft, star, step( 0.5, vHaloKind ) );
    vec3 col = vHaloColor * ( 0.8 + 0.55 * shape ) + vec3( 1.0, 0.95, 0.88 ) * core * 0.5;
    gl_FragColor = vec4( col * shape * 1.2, vHaloAlpha );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ───────────────────────────────────────────────────────────────────────────
// Public factory
// ───────────────────────────────────────────────────────────────────────────

/**
 * @param {object} options
 * @param {object} options.THREE    three.js namespace (r170+)
 * @param {{base:number,height:number,radius:number,tiers:number,branches:number}} [options.tree]
 * @param {number} [options.seed=20261225]
 * @param {"high"|"balanced"|"low"} [options.quality="high"]
 * @param {object|Array} [options.palette]
 * @returns {{ group: object, update: Function, setQuality: Function, dispose: Function,
 *             readonly quality: string, readonly counts: {balls:number,hearts:number,bows:number,halos:number} }}
 */
export function createOrnamentKit(options = {}) {
  const THREE = options && options.THREE;
  if (!THREE || !THREE.InstancedMesh || !THREE.MeshPhysicalMaterial) {
    throw new Error("createOrnamentKit: please pass { THREE } (three.js r170 module namespace)");
  }
  const tree = normalizeTree(options.tree);
  const seed = Number.isFinite(Number(options.seed)) ? Number(options.seed) >>> 0 : 20261225;
  const palette = resolvePalette(THREE, options.palette);
  let currentQuality = normalizeQuality(options.quality === undefined ? "high" : options.quality);

  // ── init-time resources ────────────────────────────────────────────────
  const envMap = buildEnvironmentTexture(THREE, seed);
  const plan = buildViewPlan(THREE, tree);
  const layouts = {};
  for (let qi = 0; qi < QUALITY_KEYS.length; qi++) {
    const q = QUALITY_KEYS[qi];
    layouts[q] = buildLayout(THREE, tree, palette, seed, q, plan);
  }
  layouts.high = layouts.high || layouts.balanced;
  let maxHalos = 0;
  for (const q of QUALITY_KEYS) maxHalos = Math.max(maxHalos, layouts[q].halos.length);

  const ballGeo = buildBallGeometry(THREE);
  const ballCapGeo = buildBallCapGeometry(THREE);
  const heartBuilt = buildHeartGeometry(THREE);
  const heartGeo = heartBuilt.geometry;
  const heartBailGeo = buildHeartBailGeometry(THREE, heartBuilt.notchY);
  const bowGeo = buildBowGeometry(THREE);

  // ── materials ──────────────────────────────────────────────────────────
  const glassUniforms = { rim: { value: 0.37 }, glow: { value: 0.045 } };
  const heartUniforms = { rim: { value: 0.28 }, glow: { value: 0.05 } };
  const bowUniforms = { rim: { value: 0.18 }, glow: { value: 0.02 } };
  const RIM_BASE = { glass: 0.37, heart: 0.28, bow: 0.18 };

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.07,
    metalness: 0.0,
    ior: 1.48,
    specularIntensity: 0.6,
    specularColor: 0xffffff,
    envMap,
    envMapIntensity: 0.6,
    clearcoat: 0.66,
    clearcoatRoughness: 0.045,
    iridescence: 0.14,
    iridescenceIOR: 1.32,
    iridescenceThicknessRange: [120, 420],
  });
  addJewelGlow(glassMat, glassUniforms, "starlit-ornament-glass-v1");

  const heartMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.19,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.53,
    specularIntensity: 0.62,
    clearcoat: 0.68,
    clearcoatRoughness: 0.055,
    sheen: 0.12,
    sheenColor: new THREE.Color("#ff94a6"),
    sheenRoughness: 0.32,
  });
  addJewelGlow(heartMat, heartUniforms, "starlit-ornament-heart-v1");

  const bowMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.33,
    metalness: 0.06,
    envMap,
    envMapIntensity: 0.52,
    specularIntensity: 0.62,
    clearcoat: 0.34,
    clearcoatRoughness: 0.2,
    sheen: 0.12,
    sheenColor: new THREE.Color("#ffdcb4"),
    sheenRoughness: 0.42,
    side: THREE.DoubleSide,
  });
  addJewelGlow(bowMat, bowUniforms, "starlit-ornament-bow-v1");

  const goldMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#edc386"),
    metalness: 0.92,
    roughness: 0.26,
    envMap,
    envMapIntensity: 0.74,
    emissive: new THREE.Color("#3a2812"),
    emissiveIntensity: 0.35,
  });

  // ── instanced meshes ───────────────────────────────────────────────────
  const group = new THREE.Group();
  group.name = "OrnamentKit";

  const MAX = { ball: ORNAMENT_QUALITY.high.balls, heart: ORNAMENT_QUALITY.high.hearts, bow: ORNAMENT_QUALITY.high.bows };
  const makeInstanced = (geo, mat, count, name, kind) => {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.name = name;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.userData.ornamentKind = kind;
    return m;
  };
  const ballMesh = makeInstanced(ballGeo, glassMat, MAX.ball, "Ornaments:GlassBaubles", "ball");
  const ballCapMesh = makeInstanced(ballCapGeo, goldMat, MAX.ball, "Ornaments:BaubleCaps", "ball");
  const heartMesh = makeInstanced(heartGeo, heartMat, MAX.heart, "Ornaments:Hearts", "heart");
  const heartBailMesh = makeInstanced(heartBailGeo, goldMat, MAX.heart, "Ornaments:HeartBails", "heart");
  const bowMesh = makeInstanced(bowGeo, bowMat, MAX.bow, "Ornaments:Bows", "bow");
  const kindMeshes = [ballMesh, heartMesh, bowMesh];
  const sharedMeshes = [[ballCapMesh], [heartBailMesh], []];

  // Create instanceColor buffers up-front (so USE_INSTANCING_COLOR is compiled in).
  const white = new THREE.Color(1, 1, 1);
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < kindMeshes[k].count; i++) kindMeshes[k].setColorAt(i, white);
  }

  // ── halo points ────────────────────────────────────────────────────────
  const haloGeo = new THREE.BufferGeometry();
  const haloPos = new THREE.BufferAttribute(new Float32Array(maxHalos * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const haloSize = new THREE.BufferAttribute(new Float32Array(maxHalos), 1).setUsage(THREE.DynamicDrawUsage);
  const haloAlpha = new THREE.BufferAttribute(new Float32Array(maxHalos), 1).setUsage(THREE.DynamicDrawUsage);
  const haloColor = new THREE.BufferAttribute(new Float32Array(maxHalos * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const haloKind = new THREE.BufferAttribute(new Float32Array(maxHalos), 1).setUsage(THREE.DynamicDrawUsage);
  haloGeo.setAttribute("position", haloPos);
  haloGeo.setAttribute("aSize", haloSize);
  haloGeo.setAttribute("aAlpha", haloAlpha);
  haloGeo.setAttribute("aColor", haloColor);
  haloGeo.setAttribute("aKind", haloKind);
  haloGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, tree.base + tree.height * 0.5, 0), tree.radius + tree.height);
  const haloMat = new THREE.ShaderMaterial({
    uniforms: { uPointScale: { value: HALO_POINT_SCALE } },
    vertexShader: HALO_VERTEX,
    fragmentShader: HALO_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const haloPoints = new THREE.Points(haloGeo, haloMat);
  haloPoints.name = "Ornaments:Halos";
  haloPoints.frustumCulled = false;
  haloPoints.renderOrder = 2;

  group.add(ballMesh, ballCapMesh, heartMesh, heartBailMesh, bowMesh, haloPoints);

  // ── scratch objects (no per-frame allocation) ──────────────────────────
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const outQuat = new THREE.Quaternion();
  const tmpMat = new THREE.Matrix4();
  const AXIS_Z = new THREE.Vector3(0, 0, 1);

  // ── state ──────────────────────────────────────────────────────────────
  let disposed = false;
  let active = null;
  let activeHaloCount = 0;
  let lastTime = 0;
  let lastBeat = 0;
  let lastMix = 0;
  let lastIntro = 1;

  function writeInstanceColors(layout) {
    for (let k = 0; k < 3; k++) {
      const items = layout[KINDS[k]].items;
      const mesh = kindMeshes[k];
      for (let i = 0; i < items.length; i++) mesh.setColorAt(i, items[i].color);
      mesh.count = items.length;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      // sibling gold parts share the same instance matrices & count
      const sibs = sharedMeshes[k];
      for (let s = 0; s < sibs.length; s++) sibs[s].count = items.length;
    }
  }

  function writeHaloStatic(layout) {
    const halos = layout.halos;
    activeHaloCount = halos.length;
    const cArr = haloColor.array;
    const kArr = haloKind.array;
    for (let i = 0; i < halos.length; i++) {
      const h = halos[i];
      cArr[i * 3] = h.color.r;
      cArr[i * 3 + 1] = h.color.g;
      cArr[i * 3 + 2] = h.color.b;
      kArr[i] = h.shape;
    }
    haloColor.needsUpdate = true;
    haloKind.needsUpdate = true;
    haloGeo.setDrawRange(0, halos.length);
  }

  function applyCurrent() {
    if (disposed || !active) return;
    const unclamped = lastMix / MIX_END;
    const cc = unclamped <= 0 ? 0 : unclamped >= 1 ? 1 : unclamped;
    const e = cc * cc * (3 - 2 * cc); // collapse ≈ smoothstep(mix / 0.42)
    const intro = lastIntro;
    const time = lastTime;
    const beat = lastBeat;
    const visible = e < 1 && intro > INTRO_FIRST;
    group.visible = visible;

    // shared rim glow breathes a touch with the music
    glassUniforms.rim.value = RIM_BASE.glass * (1 + 0.22 * beat);
    heartUniforms.rim.value = RIM_BASE.heart * (1 + 0.24 * beat);
    bowUniforms.rim.value = RIM_BASE.bow * (1 + 0.2 * beat);

    // Note: we keep writing matrices even when group.visible is false, so every hidden
    // ornament always has a zero-scale matrix (no stale state, fully "matrix driven").
    const invE = 1 - e;
    const radiusK = 1 - 0.88 * e;

    // ── ornaments ──
    for (let k = 0; k < 3; k++) {
      const items = active[KINDS[k]].items;
      const mesh = kindMeshes[k];
      const arr = mesh.instanceMatrix.array;
      const sibs = sharedMeshes[k];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        let tl = (intro - it.introStart) / it.introDur;
        tl = tl <= 0 ? 0 : tl >= 1 ? 1 : tl;
        const gi = tl <= 0 ? 0 : tl >= 1 ? 1 : easeOutBack(tl, 1.15);
        const grow = gi * invE;
        const ang = it.az + it.swirl * e;
        const rad = it.rBase * radiusK;
        tmpPos.set(Math.cos(ang) * rad, it.y + it.lift * e, Math.sin(ang) * rad);
        const sway = Math.sin(time * it.swaySpeed + it.phase) * it.swayAmp * invE;
        tmpQuat.setFromAxisAngle(AXIS_Z, sway);
        outQuat.copy(it.quat).multiply(tmpQuat);
        const sc = grow * (1 + beat * it.beatGain);
        tmpScale.set(it.scaleX * sc, it.scaleY * sc, it.scaleZ * sc);
        tmpMat.compose(tmpPos, outQuat, tmpScale);
        tmpMat.toArray(arr, i * 16);
      }
      mesh.instanceMatrix.needsUpdate = true;
      for (let s = 0; s < sibs.length; s++) {
        const target = sibs[s].instanceMatrix.array;
        for (let j = 0; j < arr.length; j++) target[j] = arr[j];
        sibs[s].instanceMatrix.needsUpdate = true;
      }
    }

    // ── halos follow their owner's animated instance matrix ──
    const halos = active.halos;
    const hp = haloPos.array;
    const hs = haloSize.array;
    const ha = haloAlpha.array;
    const ballArr = ballMesh.instanceMatrix.array;
    const heartArr = heartMesh.instanceMatrix.array;
    for (let i = 0; i < activeHaloCount; i++) {
      const h = halos[i];
      const it = h.owner;
      const arr = h.src === 0 ? ballArr : heartArr;
      const o = it.index * 16;
      const rot = h.phase * 2.1 + time * h.speed;
      const cr = Math.cos(rot);
      const sr = Math.sin(rot);
      const ox = h.ox * cr - h.oz * sr;
      const oy = h.oy;
      const oz = h.ox * sr + h.oz * cr;
      hp[i * 3] = arr[o] * ox + arr[o + 4] * oy + arr[o + 8] * oz + arr[o + 12];
      hp[i * 3 + 1] = arr[o + 1] * ox + arr[o + 5] * oy + arr[o + 9] * oz + arr[o + 13];
      hp[i * 3 + 2] = arr[o + 2] * ox + arr[o + 6] * oy + arr[o + 10] * oz + arr[o + 14];
      const curScale = Math.sqrt(arr[o] * arr[o] + arr[o + 1] * arr[o + 1] + arr[o + 2] * arr[o + 2]);
      let tl = (intro - it.introStart) / it.introDur;
      tl = tl <= 0 ? 0 : tl >= 1 ? 1 : tl;
      const vis = smoothstep(tl) * invE;
      const tw = 0.7 + 0.3 * Math.sin(time * h.twSpeed + h.phase * 29.0);
      hs[i] = h.size * curScale * (1 + beat * 0.3) * (0.86 + 0.14 * tw);
      ha[i] = h.alpha * vis * tw * (1 + beat * 0.2);
    }
    haloPos.needsUpdate = true;
    haloSize.needsUpdate = true;
    haloAlpha.needsUpdate = true;
  }

  function setQuality(q) {
    if (disposed) return currentQuality;
    const next = normalizeQuality(q === undefined ? currentQuality : q);
    if (next === currentQuality && active) return currentQuality;
    currentQuality = next;
    active = layouts[next];
    writeInstanceColors(active);
    writeHaloStatic(active);
    applyCurrent();
    return currentQuality;
  }

  const DEFAULT_STATE = Object.freeze({ time: 0, beat: 0, mix: 0, intro: 1 });

  /**
   * @param {{time?:number, beat?:number, mix?:number, intro?:number}} [state]
   * All fields optional. `mix` is the raw app state.mix (0 tree → 1 galaxy); the kit
   * gathers and fades out fully by mix 0.42 and reverses the same path on the way back.
   */
  function update(state) {
    if (disposed) return;
    const s = state || DEFAULT_STATE;
    const tv = Number(s.time);
    const bv = Number(s.beat);
    const mv = Number(s.mix);
    const iv = s.intro === undefined || s.intro === null ? 1 : Number(s.intro);
    lastTime = Number.isFinite(tv) ? tv : 0;
    lastBeat = Number.isFinite(bv) ? clamp(bv, 0, 1.5) : 0;
    lastMix = Number.isFinite(mv) ? clamp01(mv) : 0;
    lastIntro = Number.isFinite(iv) ? clamp01(iv) : 1;
    applyCurrent();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    group.visible = false;
    // remove children
    for (let i = group.children.length - 1; i >= 0; i--) group.remove(group.children[i]);
    const geos = [ballGeo, ballCapGeo, heartGeo, heartBailGeo, bowGeo, haloGeo];
    for (let i = 0; i < geos.length; i++) geos[i].dispose();
    const mats = [glassMat, heartMat, bowMat, goldMat, haloMat];
    for (let i = 0; i < mats.length; i++) mats[i].dispose();
    envMap.dispose();
    active = null;
    activeHaloCount = 0;
  }

  // Initial state = intro 1, mix 0, time 0 → everything displayed in its resting pose
  // even if the caller never invokes update().
  setQuality(currentQuality);

  return {
    group,
    update,
    setQuality,
    dispose,
    get quality() {
      return currentQuality;
    },
    get counts() {
      const c = ORNAMENT_QUALITY[currentQuality];
      const halos = layouts[currentQuality] ? layouts[currentQuality].halos.length : 0;
      return { balls: c.balls, hearts: c.hearts, bows: c.bows, halos };
    },
  };
}

export default createOrnamentKit;
