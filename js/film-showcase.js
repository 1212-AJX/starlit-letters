/**
 * 星愿来信 · 星动短片「把此刻，翻到眼前」照片高光段
 * ---------------------------------------------------------------------------
 * 纯时间线 + Canvas2D 绘制模块：零 import、零 DOM 全局、零 Three.js 依赖，
 * 可直接在浏览器 CanvasRenderingContext2D 上绘制，也可在 Node 中单测。
 *
 * 叙事（v1.8.1 星动短片；照片段在完整入场之后、散成星河之前）：
 *   0.00 ─ 8.40                 I. 星坛入场 → 成树（FILM_ENTRANCE_DURATION，完整入场，独立成段）
 *   8.40 ─ 8.40+N*slot          II. 把此刻，翻到眼前（N 张照片逐张上前，放慢；0 张时省略此段）
 *   之后                         III. 星河 3.6s → IV. 回树 1.7s → V. 愿望星（有愿望 2.35s / 无愿望 1.0s）
 *                               → VI. 片尾星河终章 5.4s
 *   总时长 = 8.4 + N * slot + 3.6 + 1.7 + wishDuration + 5.4
 *
 * 根 / app.js 接法（时间线直接由 schedule 驱动，不经过任何旧时钟映射）：
 *   import { createFilmSchedule, filmBeatAt, isShowcaseTime, drawPhotoShowcase } from "./film-showcase.js";
 *   // 录制开始时（一次）：const filmPhotos = photos.slice(0, MAX_FILM_PHOTOS);
 *   //                      const schedule = createFilmSchedule(filmPhotos.length, { hasWish });
 *   // 时间线驱动：filmBeatAt(schedule, elapsed) → "entrance" | "showcase" | "galaxy" | "return" | "wish" | "finale" | "ended"，
 *   //             各节拍起止用 schedule.phases / schedule.totalDuration（sceneMode 区分 tree / galaxy）。
 *   // drawFilmFrame(elapsed)：
 *   //   ctx.drawImage(renderer.domElement, 0, 0, w, h);
 *   //   drawOverlayBrand(ctx, w, h, portrait);               // ← 保持在 showcase 之前画
 *   //   if (isShowcaseTime(schedule, elapsed)) {
 *   //     drawPhotoShowcase(ctx, { elapsed, schedule, photos: filmPhotos, w, h, portrait, anchor, reduced: false });
 *   //   } else {
 *   //     ... 按各节拍（schedule 的 phase 边界）绘制 fadeIn + drawCoverTypography + 各章字
 *   //   }
 *   //   末尾 fadeOut 用 schedule.totalDuration 计算。
 *
 * 重要约定：
 *   - 照片段内 drawPhotoShowcase 全权负责暗幕、照片卡、caption/date、本章节字与计数；
 *     根此时跳过 drawCoverTypography 和原 chapter，不要重复调用 drawShowcaseChrome。
 *   - drawPhotoShowcase 的暗幕在顶部品牌带做了减淡以保留先画好的 drawOverlayBrand；
 *     请保持「先 drawOverlayBrand，后 drawPhotoShowcase」的顺序，别把品牌渐变盖到纸卡上。
 *   - 仅当 elapsed ∈ [showcaseStart, showcaseEnd) 且张数 > 0 时绘制；边界和 0 张照片时完全无副作用。
 */

// ─────────────────────────────────────────────────────────────────────────────
// 1. 常量
// ─────────────────────────────────────────────────────────────────────────────

/** 星坛→成树的完整入场时长（秒）；照片段从这一刻开始，是独立节拍而非额外叠加。 */
export const FILM_ENTRANCE_DURATION = 8.4;
/** 照片段之后的星河段时长（秒）。 */
export const FILM_GALAXY_DURATION = 3.6;
/** 星河散尽后回到圣诞树的时长（秒）。 */
export const FILM_RETURN_DURATION = 1.7;
/** 有愿望时，愿望星亮起的时长（秒）。 */
export const FILM_WISH_DURATION = 2.35;
/** 没有愿望时，愿望星节拍的时长（秒）。 */
export const FILM_NO_WISH_DURATION = 1.0;
/** 片尾星河终章时长（秒）。 */
export const FILM_FINALE_DURATION = 5.4;
/**
 * 终章前 2.1s，镜头从平视仰角抬到 OrbitControls 俯视极限附近；只影响终章。
 * 供 app 的相机动作使用，时间线绘制逻辑不读取它。
 */
export const FILM_FINALE_TILT_DURATION = 2.1;
/**
 * 终章镜头抬升时同步拉远的近档倍率：≤14 张照片保持预览的 1.23×，以保留整圈照片。
 * 仅供 app 的终章相机动作使用，时间线绘制逻辑不读取它。
 */
export const FILM_FINALE_PULLBACK_NEAR = 1.23;
/**
 * 终章镜头抬升时同步拉远的远档倍率：15–16 张照片轻微退到 1.25×，以保留整圈照片。
 * 仅供 app 的终章相机动作使用，时间线绘制逻辑不读取它。
 */
export const FILM_FINALE_PULLBACK_FAR = 1.25;
/** 最多展示的照片张数（v1.8.1 最终批准为 16 张；超出会被钳制到 16 张）。 */
export const MAX_FILM_PHOTOS = 16;
/** 每张照片 slot 内：进入占比 20%，停留 58%，退出 22%（合计 100%）。 */
export const SHOWCASE_ENTER_RATIO = 0.20;
export const SHOWCASE_HOLD_RATIO = 0.58;
export const SHOWCASE_EXIT_RATIO = 0.22;
/** 照片刚从树上/金环被「抽出来」时的相对大小。 */
export const SHOWCASE_START_SCALE = 0.08;
/** 照片段章节字（入场是第一章，照片段是第二章；根在此段跳过原 chapter，改由本模块绘制）。 */
export const SHOWCASE_CHAPTER = "II. 把此刻，翻到眼前";

const PI = Math.PI;
const TAU = Math.PI * 2;
const DEG = PI / 180;

// 停留时的「呼吸」量：极细微，不花哨。
const HOLD_BREATH_SCALE = 0.006;
const HOLD_SWAY_X = 0.0032;
const HOLD_SWAY_Y = 0.0042;
const HOLD_TILT_BREATH = 0.0022;

// ─────────────────────────────────────────────────────────────────────────────
// 2. 小工具（纯函数）
// ─────────────────────────────────────────────────────────────────────────────

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(t) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function easeInOutCubic(t) {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
}

function round6(v) {
  return Math.round(v * 1e6) / 1e6;
}

function round3(v) {
  return Math.round(v * 1e3) / 1e3;
}

function positiveFinite(v) {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

/** 数字时间归一：NaN / undefined / null → 0；±Infinity 保留方向。 */
function timeValue(elapsed) {
  if (typeof elapsed === "number" && !Number.isNaN(elapsed)) return elapsed;
  const n = Number(elapsed);
  return Number.isNaN(n) ? 0 : n;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash01(n) {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. 时间线
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 归一化照片张数：向下取整，限制在 [0, 16]；无效值（NaN / 负数 / undefined）→ 0；+Infinity → 16。
 * @param {number} value
 * @returns {number}
 */
export function normalizePhotoCount(value) {
  const n = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(n) || n <= 0) return 0;
  if (!Number.isFinite(n)) return MAX_FILM_PHOTOS; // +Infinity → 16
  return Math.min(MAX_FILM_PHOTOS, Math.floor(n));
}

/**
 * 终章抬起镜头时同步拉远的倍率：照片数先经 normalizePhotoCount 钳制，
 * ≤14 张保持预览的 1.23×；15–16 张（含被钳到 16 的更大数）轻微退到 1.25×。
 * 只用于终章抬起镜头的同步拉远，不改变预览倍率或任何节拍时长。
 * @param {number} [photoCount=0]
 * @returns {number}
 */
export function finaleCameraPullbackForCount(photoCount = 0) {
  return normalizePhotoCount(photoCount) >= 15 ? FILM_FINALE_PULLBACK_FAR : FILM_FINALE_PULLBACK_NEAR;
}

/**
 * 每张照片的 slot 时长（秒）：1.365 + 0.62 * exp(-n / 16)，四舍五入到毫秒。
 * n 先经 normalizePhotoCount：向下取整并钳制在 [0, 16]，0 张 → 0，超过 16 张（含 +Infinity）按 16 张算。
 * n=1 → 1.947；n=3 → 1.879；n=10 → 1.697；n=12 → 1.658；n=16 → 1.593。
 * 相比上一版公式整体 +0.55s，照片逐张上前更从容；张数越多节奏仍略快，16 张时每张约 1.59s。
 * @param {number} photoCount
 * @returns {number}
 */
export function photoSlotForCount(photoCount) {
  const n = normalizePhotoCount(photoCount);
  if (n === 0) return 0;
  return round3(1.365 + 0.62 * Math.exp(-n / 16));
}

function wishDurationFor(hasWish) {
  return hasWish ? FILM_WISH_DURATION : FILM_NO_WISH_DURATION;
}

/**
 * 默认节奏下 N 张照片的成片总时长（秒），精确到微秒：
 *   FILM_ENTRANCE_DURATION + N * slot(N) + FILM_GALAXY_DURATION + FILM_RETURN_DURATION
 *   + (hasWish ? FILM_WISH_DURATION : FILM_NO_WISH_DURATION) + FILM_FINALE_DURATION
 * 有愿望（默认）：n=0/1/3/10/12/14/16 → 21.45 / 23.397 / 27.087 / 38.42 / 41.346 / 44.172 / 46.938。
 * 无愿望（hasWish:false）：n=0/1/3/10/12/14/16 → 20.1 / 22.047 / 25.737 / 37.07 / 39.996 / 42.822 / 45.588。
 * 照片数经 normalizePhotoCount 钳制，超过 16 张（含 +Infinity）一律按 16 张计算。
 * @param {number} photoCount
 * @param {{hasWish?: boolean}} [options] 仅 options.hasWish === false 时按无愿望计算。
 * @returns {number}
 */
export function durationForPhotoCount(photoCount, options = {}) {
  const n = normalizePhotoCount(photoCount);
  const opts = options && typeof options === "object" ? options : {};
  const hasWish = opts.hasWish !== false;
  return round6(
    FILM_ENTRANCE_DURATION
      + n * photoSlotForCount(n)
      + FILM_GALAXY_DURATION
      + FILM_RETURN_DURATION
      + wishDurationFor(hasWish)
      + FILM_FINALE_DURATION,
  );
}

/**
 * 创建整部短片的纯数据时间线：entrance →（可选 showcase）→ galaxy → return → wish → finale。
 * 无状态、可重复调用、不修改入参、可复用于 scrub。
 *
 * @param {number} photoCount 实际要展示的照片张数（≤16，超出或 +Infinity 会被钳制到 16）
 * @param {object} [options]
 * @param {number} [options.slot]       自定义单张 slot 秒数（须为正有限数且不让时间线溢出，否则使用 photoSlotForCount）
 * @param {number} [options.enterRatio] 进入占比（默认 0.20，须 > 0）
 * @param {number} [options.exitRatio]  退出占比（默认 0.22，须 > 0，且 enter + exit < 0.95；
 *                                      不满足时两者一起回退默认值）；holdRatio = 1 - enter - exit（默认 0.58）
 * @param {boolean} [options.hasWish]   仅严格等于 false 时按无愿望（wish 1.0s）；其余（含非布尔值）按有愿望（wish 2.35s）
 * @returns {{
 *   photoCount:number, count:number, slot:number, hasWish:boolean,
 *   entranceStart:number, entranceEnd:number, entranceDuration:number,
 *   showcaseStart:number, showcaseEnd:number, showcaseDuration:number,
 *   galaxyStart:number, galaxyEnd:number, galaxyDuration:number,
 *   returnStart:number, returnEnd:number, returnDuration:number,
 *   wishStart:number, wishEnd:number, wishDuration:number,
 *   finaleStart:number, finaleEnd:number, finaleDuration:number,
 *   totalDuration:number, tailDuration:number,
 *   enterRatio:number, holdRatio:number, exitRatio:number,
 *   phases:Array<{id:string,start:number,end:number,duration:number,sceneMode:string}>,
 *   items:Array<{index:number,start:number,end:number,span:number,enterEnd:number,exitStart:number,enterDuration:number,holdDuration:number,exitDuration:number,enterRatio:number,holdRatio:number,exitRatio:number}>
 * }}
 */
export function createFilmSchedule(photoCount = 0, options = {}) {
  const count = normalizePhotoCount(photoCount);
  const opts = options && typeof options === "object" ? options : {};
  let enterRatio = Number.isFinite(opts.enterRatio) ? Number(opts.enterRatio) : SHOWCASE_ENTER_RATIO;
  let exitRatio = Number.isFinite(opts.exitRatio) ? Number(opts.exitRatio) : SHOWCASE_EXIT_RATIO;
  if (!(enterRatio > 0 && exitRatio > 0 && enterRatio + exitRatio < 0.95)) {
    enterRatio = SHOWCASE_ENTER_RATIO;
    exitRatio = SHOWCASE_EXIT_RATIO;
  }
  // 只抹掉 1 - 0.2 - 0.22 = 0.5800000000000001 这类浮点尾差，让默认值严格等于 0.58；
  // 自定义的高精度比例仍严格保持 hold = 1 - enter - exit。
  const rawHold = 1 - enterRatio - exitRatio;
  const snappedHold = round6(rawHold);
  const holdRatio = Math.abs(rawHold - snappedHold) < 1e-12 ? snappedHold : rawHold;
  const hasWish = opts.hasWish !== false;
  const wishDuration = wishDurationFor(hasWish);
  let slot = Number.isFinite(opts.slot) && opts.slot > 0 ? Number(opts.slot) : photoSlotForCount(count);
  if (count === 0) slot = 0;
  if (count > 0) {
    // 极端大的有限 slot 会让 round6 / 累加溢出成 Infinity；无法得到全有限时间线时回退默认节奏。
    const edge = round6(FILM_ENTRANCE_DURATION + count * slot);
    const last = round6(edge + FILM_GALAXY_DURATION + FILM_RETURN_DURATION + wishDuration + FILM_FINALE_DURATION);
    if (!Number.isFinite(edge) || !Number.isFinite(last)) slot = photoSlotForCount(count);
  }

  // 六个叙事节拍首尾相接；照片段只占 [8.4, 8.4 + N*slot)，之后是固定的尾声结构。
  const entranceStart = 0;
  const entranceEnd = FILM_ENTRANCE_DURATION;
  const entranceDuration = entranceEnd - entranceStart;
  const showcaseStart = entranceEnd;
  const showcaseEnd = round6(showcaseStart + count * slot);
  const showcaseDuration = round6(showcaseEnd - showcaseStart);
  const galaxyStart = showcaseEnd;
  const galaxyEnd = round6(galaxyStart + FILM_GALAXY_DURATION);
  const returnStart = galaxyEnd;
  const returnEnd = round6(returnStart + FILM_RETURN_DURATION);
  const wishStart = returnEnd;
  const wishEnd = round6(wishStart + wishDuration);
  const finaleStart = wishEnd;
  const finaleEnd = round6(finaleStart + FILM_FINALE_DURATION);
  const totalDuration = finaleEnd;
  const tailDuration = round6(totalDuration - showcaseEnd);

  /** @type {Array<any>} */
  const items = [];
  for (let i = 0; i < count; i++) {
    const start = i === 0 ? showcaseStart : items[i - 1].end;
    const end = i === count - 1 ? showcaseEnd : round6(showcaseStart + (i + 1) * slot);
    const span = end - start;
    const enterEnd = start + span * enterRatio;
    const exitStart = end - span * exitRatio;
    items.push({
      index: i,
      start,
      end,
      span,
      enterEnd,
      exitStart,
      enterDuration: enterEnd - start,
      holdDuration: exitStart - enterEnd,
      exitDuration: end - exitStart,
      enterRatio,
      holdRatio,
      exitRatio,
    });
  }

  /** @type {Array<any>} */
  const phases = [
    { id: "entrance", start: entranceStart, end: entranceEnd, duration: round6(entranceDuration), sceneMode: "tree" },
  ];
  if (count > 0) {
    phases.push({ id: "showcase", start: showcaseStart, end: showcaseEnd, duration: showcaseDuration, sceneMode: "tree" });
  }
  phases.push(
    { id: "galaxy", start: galaxyStart, end: galaxyEnd, duration: round6(galaxyEnd - galaxyStart), sceneMode: "galaxy" },
    { id: "return", start: returnStart, end: returnEnd, duration: round6(returnEnd - returnStart), sceneMode: "tree" },
    { id: "wish", start: wishStart, end: wishEnd, duration: round6(wishEnd - wishStart), sceneMode: "tree" },
    { id: "finale", start: finaleStart, end: finaleEnd, duration: round6(finaleEnd - finaleStart), sceneMode: "galaxy" },
  );

  return {
    photoCount: count,
    count,
    slot,
    hasWish,
    entranceStart,
    entranceEnd,
    entranceDuration,
    showcaseStart,
    showcaseEnd,
    showcaseDuration,
    galaxyStart,
    galaxyEnd,
    galaxyDuration: FILM_GALAXY_DURATION,
    returnStart,
    returnEnd,
    returnDuration: FILM_RETURN_DURATION,
    wishStart,
    wishEnd,
    wishDuration,
    finaleStart,
    finaleEnd,
    finaleDuration: FILM_FINALE_DURATION,
    totalDuration,
    tailDuration,
    enterRatio,
    holdRatio,
    exitRatio,
    phases,
    items,
  };
}

/**
 * 当前所属叙事节拍 id：'entrance' | 'showcase' | 'galaxy' | 'return' | 'wish' | 'finale' | 'ended'。
 * 判定区间为 [start, end)：节拍边界整点归属于新节拍；elapsed ≥ totalDuration → 'ended'；
 * 负数 / NaN / 无效 schedule → 首节拍 'entrance'。0 张照片时不会出现 'showcase'。
 * @param {object} schedule createFilmSchedule 的返回值
 * @param {number} elapsed 秒（可 scrub）
 * @returns {string}
 */
export function filmBeatAt(schedule, elapsed) {
  if (!schedule || !Array.isArray(schedule.phases) || schedule.phases.length === 0) return "entrance";
  const t = timeValue(elapsed);
  if (Number.isFinite(schedule.totalDuration) && t >= schedule.totalDuration) return "ended";
  if (t < 0) return schedule.phases[0]?.id || "entrance";
  for (let i = 0; i < schedule.phases.length; i++) {
    const p = schedule.phases[i];
    if (t >= p.start && t < p.end) return p.id;
  }
  return "ended";
}

/**
 * elapsed 是否位于照片展示段（左闭右开 [showcaseStart, showcaseEnd)）。0 张恒 false。
 * @param {object} schedule
 * @param {number} elapsed
 * @returns {boolean}
 */
export function isShowcaseTime(schedule, elapsed) {
  if (!schedule || !(schedule.count > 0)) return false;
  const t = timeValue(elapsed);
  return t >= schedule.showcaseStart && t < schedule.showcaseEnd;
}

/**
 * 当前时刻的主照片索引（0 起）。不在照片段 / 0 张照片时返回 -1。
 * items 首尾相接无边缝，因此任意时刻至多一张处于 enter/hold/exit，交接干净无重叠。
 * @param {object} schedule
 * @param {number} elapsed
 * @returns {number}
 */
export function showcasePhotoIndex(schedule, elapsed) {
  const t = timeValue(elapsed);
  if (!isShowcaseTime(schedule, t)) return -1;
  if (Array.isArray(schedule.items) && schedule.items.length === schedule.count) {
    // Use the authoritative item boundaries (not a floating division) so exact
    // handoff times always return the next photo.
    for (let i = 0; i < schedule.items.length; i++) {
      if (t < schedule.items[i].end) return i;
    }
    return schedule.count - 1;
  }
  const slot = schedule.slot;
  if (!(slot > 0)) return -1;
  let idx = Math.floor((t - schedule.showcaseStart) / slot);
  if (idx < 0) idx = 0;
  if (idx >= schedule.count) idx = schedule.count - 1;
  return idx;
}

/**
 * 照片段暗幕 / 章节字的全局包络 0..1：照片段外为 0，在首张 enter 时长内升到 1，
 * 末尾最后一张 exit 时长内平滑回 0（因此每个 hold 都完全不透明，真实照片颜色不被蒙版改变）。
 * @param {object} schedule
 * @param {number} elapsed
 * @returns {number}
 */
export function showcaseVeilAlpha(schedule, elapsed) {
  const t = timeValue(elapsed);
  if (!schedule || !(schedule.count > 0) || !Array.isArray(schedule.items) || !schedule.items.length) return 0;
  if (t < schedule.showcaseStart || t >= schedule.showcaseEnd) return 0;
  const first = schedule.items[0];
  const last = schedule.items[schedule.items.length - 1];
  const ramp = Math.max(1e-4, Math.min(0.32, first.enterDuration, last.exitDuration));
  const a = smoothstep01((t - schedule.showcaseStart) / ramp);
  const b = smoothstep01((schedule.showcaseEnd - t) / ramp);
  return a * b;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. 姿态数学（每张照片的编排；零分配：可传入 out 复用对象）
// ─────────────────────────────────────────────────────────────────────────────

// 8 组轻微变化的编排：[倾角°, 起始旋向°, 上浮弧高(×min(w,h)), 侧向弯弧(×min(w,h))]
const VARIATION_TABLE = [
  [-1.45, 10.5, 0.034, -0.010],
  [1.20, -9.0, 0.026, 0.012],
  [-1.05, -8.0, 0.030, -0.008],
  [1.65, 11.5, 0.038, 0.014],
  [-1.30, 9.0, 0.024, 0.010],
  [1.10, -10.0, 0.032, -0.012],
  [-1.70, -9.5, 0.028, 0.008],
  [1.40, 10.0, 0.036, -0.010],
].map(([tiltDeg, twistDeg, arc, bow]) => Object.freeze({ tilt: tiltDeg * DEG, twist: twistDeg * DEG, arc, bow }));

function variationFor(index) {
  const n = Number.isFinite(index) ? Math.floor(index) : 0;
  const i = ((n % VARIATION_TABLE.length) + VARIATION_TABLE.length) % VARIATION_TABLE.length;
  return VARIATION_TABLE[i];
}

function setNeutralPose(out, index, tilt, twist, arc, bow) {
  out.index = index;
  out.phase = "idle";
  out.u = 0;
  out.enterT = 0;
  out.exitT = 0;
  out.travel = 0;
  out.scale = SHOWCASE_START_SCALE;
  out.opacity = 0;
  out.rotation = tilt + twist;
  out.tilt = tilt;
  out.twist = twist;
  out.driftX = 0;
  out.driftY = 0;
  out.arc = arc;
  out.bow = bow;
  out.glow = 0;
  return out;
}

/**
 * 计算第 index 张照片在 elapsed 时刻的姿态（纯数学，不读全局状态）。
 * 传入 out 可复用对象做到每帧零分配；返回值就是 out。
 *
 * 阶段：idle（未到 start）→ enter [start, enterEnd) → hold [enterEnd, exitStart)
 *       → exit [exitStart, end) → done（elapsed ≥ end）。
 *
 * 字段：
 *   index, phase, u                本地进度（idle 0 / done 1）
 *   enterT, exitT                  线性进入 / 退出进度（各自阶段内 0..1）
 *   travel                         缓动后的位置进度：0=停在来处(anchor)，1=到达前景 hero 位
 *                                  （enter/exit 都用 easeInOutCubic：先小卡离枝、后滑入前景，不瞬移）
 *   scale                          相对前景卡尺寸的倍率：START_SCALE → 1（hold 内微呼吸 ±0.6%）→ START_SCALE
 *   opacity                        0..1；hold 恒为 1；enter 前 38% 就升到 1（小卡离枝即清晰），exit 后 58% 淡出
 *   rotation                       弧度：hero 倾角 + 旋向余量；到达后 = tilt（hold 内 ±0.0022 呼吸）
 *   tilt, twist, arc, bow          该张的静态编排参数（弧度 / ×min(w,h)）
 *   driftX, driftY                 相对直线路径的偏移（×min(w,h)）：飞行弧线 + hold 微幅摇摆
 *   glow                           飞行星屑能量 0..1（enter/exit 的 sin 包络；hold/idle/done 为 0）
 *
 * 绘制坐标：x = anchor.x + (hero.x - anchor.x) * travel + driftX * min(w,h)
 *           y = anchor.y + (hero.y - anchor.y) * travel + driftY * min(w,h)
 * 终点（done）travel=0、rotation=tilt+twist、scale=START_SCALE、opacity=0，精确回到来处。
 *
 * @param {object} schedule createFilmSchedule 的返回值
 * @param {number} elapsed 秒（可 scrub）
 * @param {number} index 照片索引
 * @param {object} [out] 可复用对象
 * @returns {object}
 */
export function photoShowcaseState(schedule, elapsed, index, out) {
  const s = out || {};
  const items = schedule && Array.isArray(schedule.items) ? schedule.items : null;
  const n = Number.isFinite(index) ? Math.floor(index) : -1;
  const item = items && n >= 0 && n < items.length ? items[n] : null;
  if (!item) {
    setNeutralPose(s, -1, 0, 0, 0, 0);
    return s;
  }
  const v = variationFor(n);
  const tilt = v.tilt;
  const twist = v.twist;
  const arc = v.arc;
  const bow = v.bow;
  const t = timeValue(elapsed);
  if (!(t >= item.start)) {
    return setNeutralPose(s, n, tilt, twist, arc, bow);
  }

  if (t >= item.end) {
    setNeutralPose(s, n, tilt, twist, arc, bow);
    s.phase = "done";
    s.u = 1;
    s.enterT = 1;
    s.exitT = 1;
    return s;
  }

  const span = item.end - item.start;
  s.index = n;
  s.u = clamp01((t - item.start) / span);
  s.tilt = tilt;
  s.twist = twist;
  s.arc = arc;
  s.bow = bow;

  if (t < item.enterEnd) {
    const p = clamp01((t - item.start) / item.enterDuration);
    // 先让观众看见「枝头的一张小卡」被星芒托起，再顺滑地放大滑到眼前：
    // easeOutCubic 会在头两帧就冲成半透明大卡，因此这里用两端柔和的三次缓动。
    const travel = easeInOutCubic(p);
    const arcSin = Math.sin(PI * travel);
    s.phase = "enter";
    s.enterT = p;
    s.exitT = 0;
    s.travel = travel;
    s.scale = SHOWCASE_START_SCALE + (1 - SHOWCASE_START_SCALE) * travel;
    s.opacity = smoothstep01(p / 0.38);
    s.rotation = tilt + twist * (1 - travel);
    s.driftX = arcSin === 0 ? 0 : bow * arcSin;
    s.driftY = arcSin === 0 ? 0 : -arc * arcSin;
    s.glow = p === 0 ? 0 : Math.sin(PI * p);
    return s;
  }

  if (t < item.exitStart) {
    const h = clamp01((t - item.enterEnd) / item.holdDuration);
    const sinH = Math.sin(PI * h);
    s.phase = "hold";
    s.enterT = 1;
    s.exitT = 0;
    s.travel = 1;
    s.scale = 1 + HOLD_BREATH_SCALE * sinH;
    s.opacity = 1;
    s.rotation = tilt + HOLD_TILT_BREATH * sinH * (tilt < 0 ? -1 : 1);
    s.driftX = h === 0 ? 0 : HOLD_SWAY_X * Math.sin(TAU * h);
    s.driftY = sinH === 0 ? 0 : -HOLD_SWAY_Y * sinH;
    s.glow = 0;
    return s;
  }

  const q = clamp01((t - item.exitStart) / item.exitDuration);
  const travel = 1 - easeInOutCubic(q);
  const arcSin = Math.sin(PI * travel);
  s.phase = "exit";
  s.enterT = 1;
  s.exitT = q;
  s.travel = travel;
  s.scale = SHOWCASE_START_SCALE + (1 - SHOWCASE_START_SCALE) * travel;
  s.opacity = 1 - smoothstep01((q - 0.42) / 0.58);
  s.rotation = tilt + twist * (1 - travel);
  s.driftX = arcSin === 0 ? 0 : bow * arcSin;
  s.driftY = arcSin === 0 ? 0 : -arc * arcSin;
  s.glow = q === 0 ? 0 : Math.sin(PI * q);
  return s;
}

/**
 * 飞行路径上的点（用于绘制星屑拖尾）：从 anchor 到 hero，随 v∈[0,1] 沿弧线移动。
 * @param {{x:number,y:number}} anchor
 * @param {{x:number,y:number}} hero
 * @param {number} small
 * @param {number} v
 * @param {number} bow
 * @param {number} arc
 * @returns {{x:number,y:number}}
 */
function flightPoint(anchor, hero, small, v, bow, arc) {
  const s = Math.sin(PI * clamp01(v));
  return {
    x: anchor.x + (hero.x - anchor.x) * v + bow * s * small,
    y: anchor.y + (hero.y - anchor.y) * v - arc * s * small,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. 排版 / 字体 / caption 适配（纯测量；ctx 可为空，此时用保守估算）
// ─────────────────────────────────────────────────────────────────────────────

const WIDE_CHAR_RE = /[\u1100-\u115f\u2e80-\u303f\u3040-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{1f300}-\u{1faff}]/u;
const CJK_RE = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;

const SERIF_STACK = '"Cormorant Garamond", "STSong", "Songti SC", "SimSun", "Noto Serif SC", serif';
const DATE_STACK = '"Cormorant Garamond", "STSong", "Songti SC", "SimSun", Georgia, serif';
const LATIN_STACK = '"Cormorant Garamond", Georgia, "Times New Roman", serif';

function captionFont(hasCjk, fs) {
  return hasCjk
    ? `italic 500 ${fs}px ${SERIF_STACK}`
    : `italic 600 ${fs}px ${LATIN_STACK}`;
}

function dateFont(fs) {
  return `500 ${fs}px ${DATE_STACK}`;
}

function chapterFont(fs) {
  return `500 ${fs}px ${SERIF_STACK}`;
}

function counterFont(fs) {
  return `500 ${fs}px ${DATE_STACK}`;
}

function labelFont(fs) {
  return `500 ${fs}px ${LATIN_STACK}`;
}

function normalizeText(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\s+/g, " ").trim();
}

function estimateTextWidth(text, fontSize) {
  let units = 0;
  for (const ch of Array.from(text)) {
    if (WIDE_CHAR_RE.test(ch)) units += 1;
    else if (/\s/.test(ch)) units += 0.28;
    else if (/[A-Z]/.test(ch)) units += 0.68;
    else if (/[ilI.,'’!|]/.test(ch)) units += 0.3;
    else units += 0.52;
  }
  return units * fontSize;
}

function measureWith(ctx, text, font, fontSize) {
  if (ctx && typeof ctx.measureText === "function") {
    ctx.font = font;
    const m = ctx.measureText(text);
    const w = m && typeof m.width === "number" ? m.width : NaN;
    if (Number.isFinite(w)) return w;
  }
  return estimateTextWidth(text, fontSize);
}

/**
 * 解析照片原始长宽比（宽/高）。优先 photo.width/height，其次 source 的尺寸
 * （videoWidth/naturalWidth/width），再次 photo.aspect，最后回退 4:3。
 * @param {object} photo
 * @param {number} [override]
 * @returns {number}
 */
export function resolvePhotoAspect(photo, override) {
  if (positiveFinite(override)) return override;
  if (!photo || typeof photo !== "object") return 4 / 3;
  const w = positiveFinite(photo.width);
  const h = positiveFinite(photo.height);
  if (w && h) return w / h;
  const src = photo.source;
  if (src && typeof src === "object") {
    const pairs = [
      [src.videoWidth, src.videoHeight],
      [src.naturalWidth, src.naturalHeight],
      [src.width, src.height],
    ];
    for (let i = 0; i < pairs.length; i++) {
      const sw = positiveFinite(pairs[i][0]);
      const sh = positiveFinite(pairs[i][1]);
      if (sw && sh) return sw / sh;
    }
  }
  if (positiveFinite(photo.aspect)) return photo.aspect;
  return 4 / 3;
}

/** 把 caption 切成可换行的 token：CJK/全角/emoji 逐字，拉丁单词成块，空白记在 space 标记上。 */
function tokenizeCaption(text) {
  const out = [];
  let word = "";
  const flush = (space) => {
    if (word) {
      out.push({ text: word, space });
      word = "";
    }
  };
  for (const ch of Array.from(text)) {
    if (/\s/.test(ch)) {
      if (word) flush(true);
      else if (out.length) out[out.length - 1].space = true;
    } else if (WIDE_CHAR_RE.test(ch)) {
      flush(false);
      out.push({ text: ch, space: false });
    } else {
      word += ch;
    }
  }
  if (word) out.push({ text: word, space: false });
  return out;
}

/**
 * 用缓存的 token 宽度（已按 fs/nominal 线性缩放）做贪心换行。
 * 返回全行；若某 token 单独就超过 maxWidth，则标记 overflow，由字号选择淘汰该字号。
 */
function wrapScaled(tokens, widths, scale, maxWidth, spaceWidth) {
  const lines = [];
  let line = "";
  let lineW = 0;
  let pendingSpace = 0;
  let overflow = false;
  for (let i = 0; i < tokens.length; i++) {
    const w = widths[i] * scale;
    if (w > maxWidth + 0.05) overflow = true;
    let sep = line ? pendingSpace : 0;
    if (line && lineW + sep + w > maxWidth + 0.05) {
      lines.push(line);
      line = "";
      lineW = 0;
      sep = 0;
    }
    if (!line) {
      line = tokens[i].text;
      lineW = w;
    } else {
      line += (sep > 0 ? " " : "") + tokens[i].text;
      lineW += sep + w;
    }
    pendingSpace = tokens[i].space ? spaceWidth : 0;
  }
  if (line) lines.push(line);
  return { lines, overflow };
}

function ellipsizeLine(ctx, line, maxWidth, font, fontSize) {
  if (measureWith(ctx, line, font, fontSize) <= maxWidth + 0.05) return line;
  const chars = Array.from(line);
  while (chars.length > 0) {
    chars.pop();
    const candidate = `${chars.join("").trimEnd()}…`;
    if (measureWith(ctx, candidate, font, fontSize) <= maxWidth + 0.05) return candidate;
  }
  return measureWith(ctx, "…", font, fontSize) <= maxWidth + 0.05 ? "…" : "";
}

/** 强制以省略号收尾（用于还有后文被整行丢弃的最后一行）：先腾出省略号的位置。 */
function forceEllipsis(ctx, line, maxWidth, font, fontSize) {
  const ell = "…";
  if (measureWith(ctx, ell, font, fontSize) > maxWidth + 0.05) return "";
  if (measureWith(ctx, line + ell, font, fontSize) <= maxWidth + 0.05) return line + ell;
  const chars = Array.from(line);
  while (chars.length > 0) {
    chars.pop();
    const candidate = `${chars.join("").trimEnd()}${ell}`;
    if (measureWith(ctx, candidate, font, fontSize) <= maxWidth + 0.05) return candidate;
  }
  return ell;
}

/**
 * caption 适配：在 [minSize, nominalSize] 内从大到小选能放进 maxLines 行的最大字号；
 * 仍放不下则用最小字号截断并加省略号。每行实际宽度 ≤ maxWidth。
 */
function fitCaption(ctx, text, maxWidth, nominalSize, minSize, maxLines) {
  if (!text) {
    return {
      lines: [],
      widths: [],
      fontSize: nominalSize,
      lineHeight: Math.round(nominalSize * 1.24),
      font: captionFont(false, nominalSize),
      truncated: false,
    };
  }
  const hasCjk = CJK_RE.test(text);
  const fontFor = (fs) => captionFont(hasCjk, fs);
  const nominalFont = fontFor(nominalSize);
  const raw = tokenizeCaption(text);
  /** @type {Array<{text:string,space:boolean}>} */
  const tokens = [];
  for (let i = 0; i < raw.length; i++) {
    const tk = raw[i];
    const wNom = measureWith(ctx, tk.text, nominalFont, nominalSize);
    const chars = Array.from(tk.text);
    if (chars.length > 1 && wNom * (minSize / nominalSize) > maxWidth + 0.05) {
      // 超长无空格单词 / 长串：按字符拆成可换行 token，最后一个字符继承空格标记。
      for (let c = 0; c < chars.length; c++) {
        tokens.push({ text: chars[c], space: c === chars.length - 1 ? tk.space : false });
      }
    } else {
      tokens.push({ text: tk.text, space: tk.space });
    }
  }
  const widthsNom = tokens.map((tk) => measureWith(ctx, tk.text, nominalFont, nominalSize));
  const spaceNom = measureWith(ctx, " ", nominalFont, nominalSize);

  let chosenSize = -1;
  let chosen = null;
  for (let fs = nominalSize; fs >= minSize; fs--) {
    const k = fs / nominalSize;
    const lay = wrapScaled(tokens, widthsNom, k, maxWidth, spaceNom * k);
    if (!lay.overflow && lay.lines.length <= maxLines) {
      chosenSize = fs;
      chosen = lay;
      break;
    }
  }
  let truncated = false;
  if (chosenSize < 0) {
    chosenSize = minSize;
    const k = minSize / nominalSize;
    const lay = wrapScaled(tokens, widthsNom, k, maxWidth, spaceNom * k);
    let lines = lay.lines;
    if (lines.length > maxLines) {
      truncated = true;
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = forceEllipsis(ctx, lines[maxLines - 1], maxWidth, fontFor(minSize), minSize);
    }
    chosen = { lines, overflow: false };
  }
  const font = fontFor(chosenSize);
  const lines = chosen.lines.slice();
  const widths = lines.map((line) => measureWith(ctx, line, font, chosenSize));
  // 真实字体与线性缩放可能有极小误差：实测超宽的行安全截断。
  for (let i = 0; i < lines.length; i++) {
    if (widths[i] > maxWidth + 0.05) {
      lines[i] = ellipsizeLine(ctx, lines[i], maxWidth, font, chosenSize);
      widths[i] = measureWith(ctx, lines[i], font, chosenSize);
      truncated = true;
    }
  }
  return {
    lines,
    widths,
    fontSize: chosenSize,
    lineHeight: Math.round(chosenSize * 1.24),
    font,
    truncated,
  };
}

function fitDate(ctx, text, maxWidth, nominalSize, minSize) {
  if (!text) {
    return {
      text: "",
      fontSize: nominalSize,
      lineHeight: Math.round(nominalSize * 1.28),
      font: dateFont(nominalSize),
      truncated: false,
    };
  }
  let fs = nominalSize;
  while (fs > minSize && measureWith(ctx, text, dateFont(fs), fs) > maxWidth + 0.05) fs--;
  let display = text;
  let truncated = false;
  if (measureWith(ctx, text, dateFont(fs), fs) > maxWidth + 0.05) {
    truncated = true;
    display = ellipsizeLine(ctx, text, maxWidth, dateFont(fs), fs);
  }
  return {
    text: display,
    fontSize: fs,
    lineHeight: Math.round(fs * 1.28),
    font: dateFont(fs),
    truncated,
  };
}

/**
 * 计算照片卡在「前景 hero 位」的完整排版（未旋转时以卡中心为原点的局部坐标 + 画布坐标）。
 * 自动按画布横竖、照片原始长宽比 contain（绝不裁切）、caption 行数/字号与微倾角求解，
 * 并迭代收缩以保证旋转后的卡完全落进安全舞台内。
 *
 * 返回：
 *   hero {x,y,rotation,width,height}；card/image {x,y,width,height,left,top,right,bottom}（局部 / 画布）
 *   caption {text,lines,widths,fontSize,lineHeight,font,color,maxWidth,truncated,y[]}
 *   date {text,fontSize,lineHeight,font,y|null,truncated}；ruleY / sealY（局部 y）
 *   bounds（旋转后 AABB 画布坐标）；safe（安全舞台）
 *
 * @param {object} options {ctx?, w, h, portrait?, photo?, aspect?, caption?, date?, index?, tilt?}
 */
export function getShowcaseLayout(options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const w = positiveFinite(opts.w) || 1920;
  const h = positiveFinite(opts.h) || 1080;
  const small = Math.min(w, h);
  const portrait = typeof opts.portrait === "boolean" ? opts.portrait : h > w;
  const photo = opts.photo && typeof opts.photo === "object" ? opts.photo : null;
  const aspect = resolvePhotoAspect(photo, opts.aspect);
  const rawIndex = Number(opts.index);
  const index = Number.isFinite(rawIndex) ? Math.floor(rawIndex) : 0;
  const v = variationFor(index);
  const tilt = Number.isFinite(opts.tilt) ? Number(opts.tilt) : v.tilt;
  const captionText = normalizeText(opts.caption !== undefined ? opts.caption : photo?.caption);
  const dateText = normalizeText(opts.date !== undefined ? opts.date : photo?.date);
  const ctx = opts.ctx && typeof opts.ctx.measureText === "function" ? opts.ctx : null;

  const pad = Math.max(8, Math.round(small * 0.036));
  const topPad = pad;
  const captionNominal = Math.round(clamp(small * 0.0465, 16, 54));
  const captionMin = Math.round(clamp(small * 0.021, 12, 23));
  const dateNominal = Math.round(clamp(small * 0.0265, 11, 32));
  const dateMin = Math.round(clamp(small * 0.015, 9, 18));
  const gapAfterImage = Math.round(small * 0.023);
  const gapCaptionDate = Math.round(small * 0.006);
  const bottomPad = Math.round(small * 0.036);
  const ruleGapTop = Math.round(small * 0.008);
  const ruleHeight = Math.round(small * 0.010);
  const sealGapTop = Math.round(small * 0.036);
  const sealDiameter = Math.round(small * 0.016);
  const maxImageW = w * (portrait ? 0.79 : 0.58);
  const maxImageH = h * (portrait ? 0.555 : 0.635);
  const heroX = w * 0.5;
  const zone = portrait
    ? { top: h * 0.10, right: w * 0.948, bottom: h * 0.858, left: w * 0.052 }
    : { top: h * 0.06, right: w * 0.948, bottom: h * 0.917, left: w * 0.052 };
  const heroY = (zone.top + zone.bottom) * 0.5;
  const cosT = Math.abs(Math.cos(tilt));
  const sinT = Math.abs(Math.sin(tilt));

  let iw;
  let ih;
  if (aspect >= maxImageW / maxImageH) {
    iw = maxImageW;
    ih = iw / aspect;
  } else {
    ih = maxImageH;
    iw = ih * aspect;
  }

  const maxCaptionInner = Math.min(maxImageW, small * 0.32);
  /** @type {any} */
  let layout = null;

  for (let iter = 0; iter < 12; iter++) {
    const textInner = captionText ? Math.max(iw, maxCaptionInner) : iw;
    const textMaxW = Math.max(1, textInner - 2);
    const cf = fitCaption(ctx, captionText, textMaxW, captionNominal, captionMin, 2);
    const df = fitDate(ctx, dateText, textMaxW, dateNominal, dateMin);
    const lines = cf.lines;
    const hasCap = lines.length > 0;
    const hasDate = df.text.length > 0;
    let chin = 0;
    const capY = [];
    let dateY = null;
    let ruleY = null;
    let sealY = null;
    if (hasCap) {
      let y = ih + gapAfterImage;
      for (let i = 0; i < lines.length; i++) {
        capY.push(y + cf.lineHeight * 0.5);
        y += cf.lineHeight;
      }
      if (hasDate) {
        y += gapCaptionDate;
        dateY = y + df.lineHeight * 0.5;
        y += df.lineHeight + bottomPad;
        chin = y - ih;
      } else {
        y += ruleGapTop + ruleHeight * 0.5;
        ruleY = y;
        y += ruleHeight * 0.5 + bottomPad;
        chin = y - ih;
      }
    } else if (hasDate) {
      let y = ih + sealGapTop;
      dateY = y + df.lineHeight * 0.5;
      y += df.lineHeight + bottomPad;
      chin = y - ih;
    } else {
      let y = ih + sealGapTop;
      sealY = y + sealDiameter * 0.5;
      y += sealDiameter + bottomPad;
      chin = y - ih;
    }

    const cw = textInner + pad * 2;
    const ch = topPad + ih + chin;
    const bboxW = cw * cosT + ch * sinT;
    const bboxH = cw * sinT + ch * cosT;
    const fitW = Math.min((heroX - zone.left) / (bboxW * 0.5), (zone.right - heroX) / (bboxW * 0.5));
    const fitH = Math.min((heroY - zone.top) / (bboxH * 0.5), (zone.bottom - heroY) / (bboxH * 0.5));
    const factor = Math.min(1, fitW, fitH);
    const imageY = -ch * 0.5 + topPad;
    const radius = Math.max(4, small * 0.0065);

    layout = {
      w,
      h,
      portrait,
      small,
      aspect,
      index,
      tilt,
      pad,
      topPad,
      hero: { x: heroX, y: heroY, rotation: tilt, width: cw, height: ch },
      card: {
        x: -cw * 0.5,
        y: -ch * 0.5,
        width: cw,
        height: ch,
        radius,
        left: heroX - cw * 0.5,
        top: heroY - ch * 0.5,
        right: heroX + cw * 0.5,
        bottom: heroY + ch * 0.5,
      },
      image: {
        x: -iw * 0.5,
        y: imageY,
        width: iw,
        height: ih,
        left: heroX - iw * 0.5,
        top: heroY + imageY,
        right: heroX + iw * 0.5,
        bottom: heroY + imageY + ih,
      },
      caption: {
        text: captionText,
        lines,
        widths: cf.widths,
        fontSize: cf.fontSize,
        minFontSize: captionMin,
        nominalFontSize: captionNominal,
        lineHeight: cf.lineHeight,
        font: cf.font,
        color: "#493b2d",
        maxWidth: textMaxW,
        truncated: cf.truncated,
        y: capY.map((yy) => imageY + yy),
      },
      date: {
        text: df.text,
        raw: dateText,
        font: df.font,
        fontSize: df.fontSize,
        lineHeight: df.lineHeight,
        y: dateY === null ? null : imageY + dateY,
        truncated: df.truncated,
      },
      ruleY: ruleY === null ? null : imageY + ruleY,
      sealY: sealY === null ? null : imageY + sealY,
      chinHeight: chin,
      textInnerWidth: textInner,
      safe: { ...zone },
      bounds: {
        left: heroX - bboxW * 0.5,
        right: heroX + bboxW * 0.5,
        top: heroY - bboxH * 0.5,
        bottom: heroY + bboxH * 0.5,
        width: bboxW,
        height: bboxH,
      },
    };

    if (factor >= 0.9994) break;
    const shrink = Math.max(0.5, factor * 0.998);
    iw *= shrink;
    ih *= shrink;
  }
  return layout;
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Canvas2D 绘制基础
// ─────────────────────────────────────────────────────────────────────────────

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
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

function starPath(ctx, cx, cy, outer, inner, points) {
  const step = PI / points;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rr = i % 2 === 0 ? outer : inner;
    const a = -PI / 2 + i * step;
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawSparkle(ctx, x, y, r, color) {
  if (!(r > 0.05)) return;
  ctx.fillStyle = color;
  starPath(ctx, x, y, r, r * 0.17, 4);
  ctx.fill();
}

function drawGlowDot(ctx, x, y, radius, color) {
  if (!(radius > 0.05)) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function resolveAnchor(options, w, h, portrait) {
  const cands = [options.anchor, options.origin];
  const src = options.source;
  if (src && typeof src === "object" && typeof src.x === "number" && typeof src.y === "number") cands.push(src);
  for (let i = 0; i < cands.length; i++) {
    const a = cands[i];
    if (a && typeof a === "object" && Number.isFinite(a.x) && Number.isFinite(a.y)) {
      return { x: a.x, y: a.y };
    }
  }
  return portrait
    ? { x: w * 0.5, y: h * 0.55 }
    : { x: w * 0.66, y: h * 0.54 };
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. 照片段绘制：暗幕 → 星屑 → 暖光 → 象牙纸卡 → caption/date → 章节字
// ─────────────────────────────────────────────────────────────────────────────

function paintVeil(ctx, env, w, h, portrait, small, heroX, heroY, elapsed, reduced) {
  ctx.save();
  ctx.globalAlpha = env;
  const protect = h * (portrait ? 0.07 : 0.102);
  const p = clamp(protect / h, 0.05, 0.16);
  // 夜色底幕：顶部品牌带减淡，留出 brand 的呼吸位；中下部压暗让照片成为绝对主角。
  const wash = ctx.createLinearGradient(0, 0, 0, h);
  wash.addColorStop(0, "rgba(3,6,16,0.05)");
  wash.addColorStop(p * 0.45, "rgba(3,6,16,0.13)");
  wash.addColorStop(p, "rgba(3,6,16,0.20)");
  wash.addColorStop(Math.min(0.5, p + 0.085), "rgba(3,6,16,0.56)");
  wash.addColorStop(0.56, "rgba(4,7,19,0.60)");
  wash.addColorStop(1, "rgba(2,4,12,0.70)");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);

  // 径向暗角：焦点围绕前景照片位置，四角更深。
  const vr = Math.max(w, h) * 0.70;
  const vg = ctx.createRadialGradient(heroX, heroY, vr * 0.58, heroX, heroY, vr);
  vg.addColorStop(0, "rgba(1,3,10,0)");
  vg.addColorStop(0.55, "rgba(1,3,10,0.11)");
  vg.addColorStop(1, "rgba(1,3,10,0.36)");
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  // 底部压暗，让章节字与计数清晰。
  const bottom = ctx.createLinearGradient(0, h * 0.56, 0, h);
  bottom.addColorStop(0, "rgba(1,3,9,0)");
  bottom.addColorStop(1, "rgba(1,3,9,0.26)");
  ctx.fillStyle = bottom;
  ctx.fillRect(0, h * 0.56, w, h * 0.44);

  // 照片身后的一团暖金光晕（像被回忆的灯轻轻照亮）。
  const hr = Math.max(w, h) * (portrait ? 0.37 : 0.32);
  const halo = ctx.createRadialGradient(heroX, heroY, small * 0.02, heroX, heroY, hr);
  halo.addColorStop(0, "rgba(255,203,137,0.17)");
  halo.addColorStop(0.42, "rgba(255,186,120,0.075)");
  halo.addColorStop(1, "rgba(255,170,100,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(heroX - hr, heroY - hr, hr * 2, hr * 2);

  if (!reduced) {
    // 缓慢上浮的星尘：位置是 elapsed 的确定函数，可任意 scrub。
    const count = portrait ? 28 : 34;
    for (let k = 0; k < count; k++) {
      const sx = hash01(k * 4 + 1);
      const sy = hash01(k * 4 + 2);
      const sz = hash01(k * 4 + 3);
      const sw = hash01(k * 4 + 4);
      let px = sx * w + Math.sin(elapsed * (0.22 + sw * 0.22) + k * 1.3) * small * 0.018 + elapsed * (sw - 0.5) * 6;
      let py = sy * h - elapsed * (3 + sz * 5);
      px = ((px % w) + w) % w;
      py = ((py % h) + h) % h;
      const tw = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(elapsed * (0.9 + sw * 1.4) + k * 1.7));
      const radius = small * (0.0012 + sz * 0.0022);
      const alpha = (0.10 + sz * 0.22) * tw;
      drawGlowDot(ctx, px, py, radius, `rgba(255,224,170,${alpha})`);
      if (k % 6 === 0) {
        drawSparkle(ctx, px, py, Math.max(1.8, radius * 4.6), `rgba(255,232,188,${alpha * 0.95})`);
      }
    }
  }
  ctx.restore();
}

function paintFlight(ctx, reduced, w, h, small, elapsed, index, pose, anchor, hero) {
  if (reduced || pose.glow <= 0.01) return;
  ctx.save();
  const callerAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;
  ctx.globalAlpha = callerAlpha * pose.opacity;
  const glow = pose.glow;
  // 来处的一枚星芒：照片像被这一点光「抽」出来，又落回这里。
  const ar = small * (0.055 + 0.075 * glow);
  const flare = ctx.createRadialGradient(anchor.x, anchor.y, 0, anchor.x, anchor.y, ar);
  flare.addColorStop(0, `rgba(255,224,166,${0.52 * glow})`);
  flare.addColorStop(0.4, `rgba(255,194,118,${0.22 * glow})`);
  flare.addColorStop(1, "rgba(255,180,100,0)");
  ctx.fillStyle = flare;
  ctx.beginPath();
  ctx.arc(anchor.x, anchor.y, ar, 0, TAU);
  ctx.fill();
  drawSparkle(ctx, anchor.x, anchor.y, small * (0.012 + 0.022 * glow), `rgba(255,238,204,${0.78 * glow})`);

  // 沿同一条弧线拖出的几粒金屑（在照片卡下方绘制，不会遮住照片）。
  const dots = 6;
  for (let j = 1; j <= dots; j++) {
    const v = pose.travel * (1 - j * 0.095) - 0.012;
    if (v <= 0.03) continue;
    const pt = flightPoint(anchor, hero, small, v, pose.bow, pose.arc);
    const side = Math.sin(elapsed * 2.1 + j * 1.9 + index * 0.8) * small * (0.006 + 0.007 * j);
    const dx = pt.x + side;
    const dy = pt.y - small * 0.010 * j + Math.cos(elapsed * 1.7 + j) * small * 0.008;
    const life = 1 - j / (dots + 1);
    const rr = Math.max(0.6, small * (0.0036 - j * 0.00028) * (0.7 + 0.5 * glow));
    drawGlowDot(ctx, dx, dy, rr, `rgba(255,218,158,${0.62 * glow * life})`);
    if (j % 2 === 1) {
      drawSparkle(ctx, dx, dy, Math.max(1.5, rr * 3.4), `rgba(255,234,194,${0.6 * glow * life})`);
    }
  }
  ctx.restore();
}

function paintPaperFibres(ctx, cw, ch, inset, rng) {
  // 纸纹在照片绘制之前画（会被照片盖住，只露出纸边），绝不叠在真实照片上改变颜色。
  // 采样范围收进圆角半径以内，所以无需 clip()，也不会在圆角外漏出纤维。
  const x0 = -cw * 0.5 + inset;
  const y0 = -ch * 0.5 + inset;
  const spanX = Math.max(1, cw - inset * 2);
  const spanY = Math.max(1, ch - inset * 2);
  const maxFiber = Math.max(8, cw * 0.024);
  const fiberSpanX = Math.max(1, spanX - (3 + maxFiber));
  for (let i = 0; i < 40; i++) {
    const x = x0 + rng() * fiberSpanX;
    const y = y0 + rng() * spanY;
    const len = 3 + rng() * maxFiber;
    const pick = rng();
    ctx.fillStyle = pick < 0.5
      ? "rgba(112,88,60,0.045)"
      : pick < 0.78
        ? "rgba(112,88,60,0.028)"
        : "rgba(255,255,255,0.15)";
    ctx.fillRect(x, y, len, 1 + (rng() < 0.22 ? 0.8 : 0));
  }
  for (let i = 0; i < 54; i++) {
    const x = x0 + rng() * spanX;
    const y = y0 + rng() * spanY;
    ctx.fillStyle = rng() < 0.6 ? "rgba(100,79,54,0.05)" : "rgba(255,255,255,0.12)";
    ctx.fillRect(x, y, 1 + rng() * 1.3, 1 + rng() * 0.8);
  }
}

// 卡片四周的星芒位置：全部在纸卡边界之外，不会遮住照片/面部/文字。
const OUTER_SPARKLES = [
  { fx: -0.565, fy: -0.42, r: 0.016, ph: 0.2 },
  { fx: 0.55, fy: -0.47, r: 0.011, ph: 1.5 },
  { fx: 0.585, fy: 0.3, r: 0.008, ph: 2.4 },
  { fx: -0.56, fy: 0.37, r: 0.0065, ph: 3.3 },
  { fx: 0.29, fy: -0.545, r: 0.006, ph: 4.5 },
  { fx: -0.3, fy: 0.555, r: 0.0055, ph: 5.1 },
];

/**
 * 绘制照片高光段（暗幕 + 当前唯一主照片 + 章节/计数 chrome）。
 * 照片段之外、无照片、ctx 无效时安全返回 {drawn:false} 且不触碰 ctx。
 *
 * @param {CanvasRenderingContext2D} ctx 画布 2D 上下文（基准变换须为单位矩阵）
 * @param {object} options
 * @param {number} options.elapsed 成片 elapsed（秒）
 * @param {object} options.schedule createFilmSchedule 返回的时间线
 * @param {Array<{source:CanvasImageSource,caption?:string,date?:string,width?:number,height?:number,aspect?:number}>} [options.photos]
 *        全部照片（推荐）。提供时由模块按 elapsed 选出当前唯一主照片，按索引取图；
 *        若有 schedule.count 张则与 schedule 一一对应。
 * @param {object} [options.photo] 仅传单张时使用（配合 index；index 缺省时取当前主索引）
 * @param {number} [options.index] 单张模式下的照片索引；通常传 showcasePhotoIndex(schedule, elapsed)
 * @param {number} [options.w=1920] 画布像素宽
 * @param {number} [options.h=1080] 画布像素高
 * @param {boolean} [options.portrait] 默认 h > w
 * @param {{x:number,y:number}} [options.anchor] 照片飞出的像素坐标（树/金环位置）
 * @param {{x:number,y:number}} [options.origin] anchor 的别名
 * @param {{x:number,y:number}} [options.source] anchor 的别名（仅当含数字 x/y 时；不用于照片源）
 * @param {boolean} [options.reduced=false] 减少星尘/拖尾/外部星芒（氛围静帧；时间线不变）
 * @param {string} [options.chapter] 覆盖章节字（默认 SHOWCASE_CHAPTER）
 * @returns {{drawn:boolean,index:number,phase:string,envelope:number,pose:object|null,layout:object|null}}
 */
export function drawPhotoShowcase(ctx, options = {}) {
  const result = { drawn: false, index: -1, phase: "idle", envelope: 0, pose: null, layout: null };
  if (!ctx || typeof ctx.drawImage !== "function" || typeof ctx.fillRect !== "function") return result;
  const opts = options && typeof options === "object" ? options : {};
  const { schedule, photos, photo } = opts;
  const elapsed = timeValue(opts.elapsed);
  if (!schedule || !(schedule.count > 0) || !isShowcaseTime(schedule, elapsed)) return result;
  const env = showcaseVeilAlpha(schedule, elapsed);
  const active = showcasePhotoIndex(schedule, elapsed);
  result.envelope = env;
  if (active < 0) return result;

  const w = positiveFinite(opts.w) || 1920;
  const h = positiveFinite(opts.h) || 1080;
  const small = Math.min(w, h);
  const portrait = typeof opts.portrait === "boolean" ? opts.portrait : h > w;
  const reduced = !!opts.reduced;

  let index = active;
  let chosen = null;
  if (Array.isArray(photos) && photos.length) {
    chosen = photos[active] || null;
    if (!chosen && Number.isInteger(opts.index) && photos[opts.index]) {
      index = opts.index;
      chosen = photos[index];
    }
  } else if (photo) {
    if (Number.isInteger(opts.index)) index = opts.index;
    chosen = photo;
  } else if (Array.isArray(photos)) {
    chosen = photos[active] || null;
  }

  const pose = photoShowcaseState(schedule, elapsed, index);
  result.index = index;
  result.phase = pose.phase;
  result.pose = pose;
  const envBase = clamp01(env);
  if (envBase <= 0.0005) {
    result.phase = pose.phase;
    return result;
  }

  const baseAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;
  // 先做与照片无关的暗幕：即使照片源尚未就绪，背景也保持一致。
  ctx.save();
  const zoneCenter = portrait ? h * 0.479 : h * 0.4885;
  paintVeil(ctx, envBase, w, h, portrait, small, w * 0.5, zoneCenter, elapsed, reduced);
  ctx.restore();

  const source = chosen && chosen.source;
  if (source && pose.opacity > 0.002 && pose.scale > 0.003) {
    // Typography measurement sets ctx.font; keep that transient and restore the
    // caller's context before painting, so our saved snapshots start clean.
    ctx.save();
    const lay = getShowcaseLayout({ ctx, w, h, portrait, photo: chosen, index, tilt: pose.tilt });
    ctx.restore();
    const { card, image, caption, date } = lay;
    const cw = card.width;
    const ch = card.height;
    const rad = card.radius;
    const heroPos = { x: lay.hero.x, y: lay.hero.y };
    const anchor = resolveAnchor(opts, w, h, portrait);

    // 飞行星屑与锚点星芒（照片卡下方）。
    paintFlight(ctx, reduced, w, h, small, elapsed, index, pose, anchor, heroPos);

    // 前景主照片卡：位置、旋转、缩放全部来自 pose。
    const px = anchor.x + (heroPos.x - anchor.x) * pose.travel + pose.driftX * small;
    const py = anchor.y + (heroPos.y - anchor.y) * pose.travel + pose.driftY * small;

    ctx.save();
    // 卡片只乘自身的 pose.opacity（不再叠乘暗幕包络）：第一帧就能看见小卡从树上亮起，
    // 暗幕/章节则独立淡入；每个 hold 的 globalAlpha 仍严格为 1（照片原始颜色）。
    ctx.globalAlpha = baseAlpha * pose.opacity;

    // 卡片随身暖光（世界坐标，画在卡下面）。
    const haloR = Math.max(lay.card.width, lay.card.height) * 0.78;
    const halo = ctx.createRadialGradient(px, py, small * 0.03, px, py, haloR);
    halo.addColorStop(0, "rgba(255,198,132,0.16)");
    halo.addColorStop(0.55, "rgba(255,184,116,0.065)");
    halo.addColorStop(1, "rgba(255,170,100,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(px - haloR, py - haloR, haloR * 2, haloR * 2);

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(pose.rotation);
    ctx.scale(pose.scale, pose.scale);

    // 环境软阴影（椭圆径向渐变，在纸卡之下）。
    ctx.save();
    ctx.translate(0, ch * 0.062);
    ctx.scale(1, 0.42);
    const sr = Math.max(cw, ch) * 0.74;
    const ambient = ctx.createRadialGradient(0, 0, sr * 0.22, 0, 0, sr);
    ambient.addColorStop(0, "rgba(0,2,10,0.54)");
    ambient.addColorStop(0.56, "rgba(0,2,10,0.25)");
    ambient.addColorStop(1, "rgba(0,2,10,0)");
    ctx.fillStyle = ambient;
    ctx.beginPath();
    ctx.arc(0, 0, sr, 0, TAU);
    ctx.fill();
    ctx.restore();

    // 纸卡轮廓阴影：向外扩几圈 + 向下错位，柔和不生硬。
    ctx.fillStyle = "rgba(0,2,10,0.17)";
    roundedRectPath(ctx, -cw * 0.5 - small * 0.012, -ch * 0.5 + ch * 0.022 - small * 0.008, cw + small * 0.024, ch + small * 0.018, rad + small * 0.01);
    ctx.fill();
    ctx.fillStyle = "rgba(0,2,10,0.22)";
    roundedRectPath(ctx, -cw * 0.5 - small * 0.004, -ch * 0.5 + ch * 0.02, cw + small * 0.008, ch, rad + small * 0.004);
    ctx.fill();
    ctx.fillStyle = "rgba(0,2,10,0.34)";
    roundedRectPath(ctx, -cw * 0.5 + 1, -ch * 0.5 + ch * 0.014, cw - 2, ch, rad);
    ctx.fill();

    // 象牙纸卡本体。
    const paper = ctx.createLinearGradient(-cw * 0.5, -ch * 0.5, cw * 0.62, ch * 0.55);
    paper.addColorStop(0, "#fffdf7");
    paper.addColorStop(0.46, "#f8f2e6");
    paper.addColorStop(1, "#ece2d1");
    ctx.fillStyle = paper;
    roundedRectPath(ctx, card.x, card.y, cw, ch, rad);
    ctx.fill();

    // 纸纹、细纤维与斜向柔光（只作用于露出的纸边；照片随后原色覆盖）。
    // 不使用 clip()：纤维采样区收进圆角内，柔光直接用圆角矩形路径填充。
    const rng = mulberry32((0x51ed270b ^ Math.imul(index + 17, 0x9e3779b1)) >>> 0);
    paintPaperFibres(ctx, cw, ch, rad + 3, rng);
    const sheen = ctx.createLinearGradient(-cw * 0.5, -ch * 0.5, cw * 0.5, ch * 0.5);
    sheen.addColorStop(0, "rgba(255,255,255,0.22)");
    sheen.addColorStop(0.3, "rgba(255,255,255,0.035)");
    sheen.addColorStop(0.62, "rgba(255,255,255,0)");
    sheen.addColorStop(1, "rgba(150,112,68,0.06)");
    ctx.fillStyle = sheen;
    roundedRectPath(ctx, card.x, card.y, cw, ch, rad);
    ctx.fill();

    // 纸边：外侧高光细线 + 内侧暖灰压线，做出微浮雕的纸感。
    ctx.lineWidth = Math.max(1.2, small * 0.0016);
    ctx.strokeStyle = "rgba(255,253,246,0.92)";
    roundedRectPath(ctx, card.x + ctx.lineWidth * 0.5, card.y + ctx.lineWidth * 0.5, cw - ctx.lineWidth, ch - ctx.lineWidth, rad);
    ctx.stroke();
    ctx.lineWidth = Math.max(1, small * 0.0012);
    ctx.strokeStyle = "rgba(102,80,52,0.20)";
    roundedRectPath(ctx, card.x + 1.4, card.y + 1.4, cw - 2.8, ch - 2.8, Math.max(1, rad - 1));
    ctx.stroke();

    // 右上纸边的金色八角星芒小图钉：完全落在上纸边留白内，且先于照片绘制，
    // 让光晕不叠到真实照片上（照片随后以原始像素颜色覆盖其区域）。
    const sx = cw * 0.5 - lay.pad * 0.92;
    const sy = -ch * 0.5 + lay.topPad * 0.52;
    const sr2 = Math.max(4, lay.pad * 0.29);
    const pinGlowR = sr2 * 2.8;
    const pinGlow = ctx.createRadialGradient(sx, sy, 0, sx, sy, pinGlowR);
    pinGlow.addColorStop(0, "rgba(255,216,150,0.34)");
    pinGlow.addColorStop(1, "rgba(255,204,130,0)");
    ctx.fillStyle = pinGlow;
    ctx.beginPath();
    ctx.arc(sx, sy, pinGlowR, 0, TAU);
    ctx.fill();
    const pinGrad = ctx.createLinearGradient(sx - sr2, sy - sr2, sx + sr2, sy + sr2);
    pinGrad.addColorStop(0, "#fff0c3");
    pinGrad.addColorStop(0.46, "#e7ba70");
    pinGrad.addColorStop(1, "#b47c3a");
    ctx.fillStyle = pinGrad;
    starPath(ctx, sx, sy, sr2, sr2 * 0.36, 8);
    ctx.fill();
    drawGlowDot(ctx, sx - sr2 * 0.14, sy - sr2 * 0.16, Math.max(0.7, sr2 * 0.17), "rgba(255,250,232,0.8)");

    // 照片：原图完整 contain 绘制，不裁切、不套滤镜、不叠色、不加任何水印。
    // 照片一旦画下，之后不再有任何填充/渐变覆盖它（只有照片外沿的一圈细描边）。
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, image.x, image.y, image.width, image.height);
    ctx.restore();
    const hair = Math.max(1, small * 0.0012);
    ctx.strokeStyle = "rgba(54,40,24,0.32)";
    ctx.lineWidth = hair;
    ctx.strokeRect(image.x - hair * 0.5, image.y - hair * 0.5, image.width + hair, image.height + hair);

    // 手写感 caption 与日期（缩放还小时不画文字，避免无意义的压缩噪点）。
    const textVisible = pose.scale >= 0.34;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (textVisible) {
      if (caption.lines.length) {
        ctx.fillStyle = caption.color;
        ctx.font = caption.font;
        for (let i = 0; i < caption.lines.length; i++) {
          ctx.fillText(caption.lines[i], 0, caption.y[i]);
        }
      }
      if (date.y !== null) {
        ctx.fillStyle = "rgba(96,77,57,0.76)";
        ctx.font = date.font;
        ctx.letterSpacing = "0.12em";
        ctx.fillText(date.text, 0, date.y);
        ctx.letterSpacing = "0px";
      }
    }

    // caption 无日期时的小分隔线；caption/date 都没有时的金色小星印记。
    if (lay.ruleY !== null) {
      const ry = lay.ruleY;
      const half = Math.max(18, image.width * 0.085);
      ctx.strokeStyle = "rgba(103,83,58,0.30)";
      ctx.lineWidth = Math.max(1, small * 0.0012);
      ctx.beginPath();
      ctx.moveTo(-half - 13, ry);
      ctx.lineTo(-13, ry);
      ctx.moveTo(13, ry);
      ctx.lineTo(half + 13, ry);
      ctx.stroke();
      drawSparkle(ctx, 0, ry, Math.max(3.4, small * 0.0048), "rgba(184,138,76,0.9)");
    } else if (lay.sealY !== null) {
      const sy2 = lay.sealY;
      const g = ctx.createLinearGradient(-8, sy2 - 8, 8, sy2 + 8);
      g.addColorStop(0, "#ecc982");
      g.addColorStop(1, "#b98242");
      ctx.fillStyle = g;
      const rr = Math.max(4, small * 0.0075);
      starPath(ctx, 0, sy2, rr, rr * 0.34, 8);
      ctx.fill();
      ctx.strokeStyle = "rgba(103,83,58,0.26)";
      ctx.lineWidth = Math.max(1, small * 0.0011);
      ctx.beginPath();
      ctx.moveTo(-rr * 3.4, sy2);
      ctx.lineTo(-rr * 1.7, sy2);
      ctx.moveTo(rr * 1.7, sy2);
      ctx.lineTo(rr * 3.4, sy2);
      ctx.stroke();
    }

    // 纸卡外侧的细小金色星芒（都在卡外，随 elapsed 微闪，不遮挡照片）。
    if (!reduced && pose.scale >= 0.3) {
      for (let k = 0; k < OUTER_SPARKLES.length; k++) {
        const sp = OUTER_SPARKLES[k];
        const tw = 0.5 + 0.5 * Math.sin(elapsed * 2.1 + sp.ph + index * 0.73);
        const alpha = (0.26 + 0.42 * tw) * (0.55 + 0.45 * pose.travel);
        drawSparkle(ctx, sp.fx * cw, sp.fy * ch, small * sp.r * (0.82 + 0.3 * tw), `rgba(255,229,178,${alpha})`);
      }
    }

    ctx.restore();
    ctx.restore();
    result.drawn = true;
    result.layout = lay;
  }

  drawShowcaseChrome(ctx, {
    elapsed,
    schedule,
    w,
    h,
    portrait,
    chapter: opts.chapter,
    _envelope: envBase,
  });
  return result;
}

/**
 * 仅绘制照片段的章节字与计数（「II. 把此刻，翻到眼前」+「03 / 10」）。
 * drawPhotoShowcase 内部已调用它；根无需再调（除非要单独做不透明层合成）。
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} options {elapsed, schedule, w, h, portrait?, chapter?}
 * @returns {boolean} 是否实际绘制
 */
export function drawShowcaseChrome(ctx, options = {}) {
  if (!ctx || typeof ctx.fillText !== "function" || typeof ctx.measureText !== "function") return false;
  const opts = options && typeof options === "object" ? options : {};
  const { schedule } = opts;
  const elapsed = timeValue(opts.elapsed);
  const env = Number.isFinite(opts._envelope) ? clamp01(opts._envelope) : showcaseVeilAlpha(schedule, elapsed);
  if (!(env > 0.0005)) return false;
  const index = showcasePhotoIndex(schedule, elapsed);
  if (index < 0) return false;
  const w = positiveFinite(opts.w) || 1920;
  const h = positiveFinite(opts.h) || 1080;
  const small = Math.min(w, h);
  const portrait = typeof opts.portrait === "boolean" ? opts.portrait : h > w;
  const chapter = normalizeText(opts.chapter) || SHOWCASE_CHAPTER;
  const count = schedule.count;
  const pad2 = (v) => String(v).padStart(2, "0");
  const counter = `${pad2(index + 1)} / ${pad2(count)}`;
  const baseAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;

  ctx.save();
  ctx.globalAlpha = baseAlpha * env;
  ctx.textBaseline = "middle";
  ctx.letterSpacing = "0px";

  const drawChapterGroup = (centerX, y, size, color, starColor) => {
    ctx.font = chapterFont(size);
    ctx.letterSpacing = "0px";
    const plainW = ctx.measureText(chapter).width;
    const tracking = size * 0.07;
    const nChars = Array.from(chapter).length;
    const inkW = plainW + tracking * Math.max(0, nChars - 1);
    const starR = size * 0.34;
    const gap = size * 0.72;
    const groupW = starR * 2 + gap + inkW;
    const left = centerX - groupW * 0.5;
    drawSparkle(ctx, left + starR, y, starR, starColor);
    ctx.fillStyle = color;
    ctx.textAlign = "left";
    ctx.letterSpacing = `${tracking.toFixed(2)}px`;
    ctx.fillText(chapter, left + starR * 2 + gap, y + 0.5);
    ctx.letterSpacing = "0px";
  };

  if (portrait) {
    const chapterSize = Math.round(clamp(small * 0.0245, 16, 34));
    const counterSize = Math.round(clamp(small * 0.029, 15, 36));
    const yChapter = Math.round(h - small * 0.172);
    const yCounter = Math.round(h - small * 0.116);
    drawChapterGroup(w * 0.5, yChapter, chapterSize, "rgba(244,239,228,0.88)", "rgba(255,222,164,0.92)");
    ctx.font = counterFont(counterSize);
    ctx.letterSpacing = "0px";
    const plainW = ctx.measureText(counter).width;
    const tr = counterSize * 0.18;
    const inkW = plainW + tr * Math.max(0, counter.length - 1);
    ctx.fillStyle = "rgba(255,222,164,0.94)";
    ctx.textAlign = "center";
    ctx.letterSpacing = `${tr.toFixed(2)}px`;
    ctx.fillText(counter, w * 0.5, yCounter);
    ctx.letterSpacing = "0px";
    const gap = small * 0.030;
    const len = small * 0.062;
    ctx.strokeStyle = "rgba(255,222,166,0.32)";
    ctx.lineWidth = Math.max(1, small * 0.0012);
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - inkW * 0.5 - gap, yCounter);
    ctx.lineTo(w * 0.5 - inkW * 0.5 - gap - len, yCounter);
    ctx.moveTo(w * 0.5 + inkW * 0.5 + gap, yCounter);
    ctx.lineTo(w * 0.5 + inkW * 0.5 + gap + len, yCounter);
    ctx.stroke();
  } else {
    const chapterSize = Math.round(clamp(small * 0.0225, 14, 29));
    const counterSize = Math.round(clamp(small * 0.028, 14, 34));
    const labelSize = Math.round(clamp(small * 0.0132, 9, 17));
    const marginX = Math.round(w * 0.058);
    const yRow = Math.round(h - small * 0.046);
    drawChapterGroup(w * 0.5, yRow, chapterSize, "rgba(244,239,228,0.86)", "rgba(255,222,164,0.9)");

    ctx.font = counterFont(counterSize);
    ctx.fillStyle = "rgba(255,222,164,0.94)";
    ctx.textAlign = "left";
    ctx.letterSpacing = "0.13em";
    ctx.fillText(counter, marginX, yRow);
    ctx.letterSpacing = "0px";

    ctx.font = labelFont(labelSize);
    ctx.fillStyle = "rgba(235,228,214,0.44)";
    ctx.textAlign = "right";
    ctx.letterSpacing = "0.22em";
    ctx.fillText("A MOMENT, HELD IN LIGHT", w - marginX, yRow);
    ctx.letterSpacing = "0px";
  }
  ctx.restore();
  return true;
}
