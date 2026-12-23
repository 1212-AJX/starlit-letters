/**
 * 《星愿来信》星动短片结尾 · 纯 Canvas2D 大标题
 * ---------------------------------------------------------------------------
 * 契约：
 *   - 只在 ctx 上画一条调用方标题（默认 "Merry Christmas"）；不画品牌、副标题、
 *     愿望语、章节字、底板、边框或按钮。整个模块只有一次 fillText。
 *   - 零依赖、零副作用：不读 DOM、不依赖字体加载、不修改 options；所有 ctx
 *     状态修改都在成对的 save/restore 内完成，不污染调用方画布状态。
 *   - progress ∈ [0,1] 直接作为淡入透明度：0 不画，1 完整显示；越界向外
 *     clamp，±Infinity 按越界处理，NaN/非数字回退 1（默认完整显示）。
 *     不读取时钟、不使用随机数，也不保留跨调用状态。
 *
 * 安全区（shortSide = min(w, h)）：
 *   - 横版：左对齐，x = 0.058 × shortSide；nominal = 0.135 × h；基线沿用原
 *     片头横版大标题的位置（0.25 × nominal、0.075 × shortSide 与 0.065 × h
 *     共同留出底部呼吸边距）。不再给副标题和愿望语留行。
 *   - 竖版：水平居中于 w/2；nominal = 0.185 × w（异常宽画布再按 h 收顶）；
 *     基线沿用原片头竖版大标题的位置（底部 0.205 × shortSide + 0.065 × h）。
 *   - 左右安全距 = shortSide ×（横版 0.058 / 竖版 0.075），可用宽度
 *     maxWidth = w - 2 × 安全距。先用 ctx.measureText 在 Great Vibes 400 中
 *     自动缩小字号，下限为 nominal 的 28%（不少于 16px，极小画布不超过
 *     nominal）；到下限仍超宽才按字素簇截断并加 "…"，保留尽量长的前缀。
 *     metrics.width 即最终文字的 measureText 宽度（含省略号后）。
 *   - 另加一层可选的、透明度不高于 0.20 的底部渐变压暗，只为托住星河上的
 *     可读性，不是底板或色块；ctx 不支持渐变时自动跳过。
 *
 * 返回 metrics：
 *   { drawn, text, fontSize, font, x, y, width, align, truncated }
 *   - x/y 是最终基线锚点；left 时 left = x，center 时中心 = x。
 *   - 未绘制（坏 ctx / 尺寸 / 标题 / progress ≤ 0 等）返回 drawn:false、零值、
 *     font:""、原文字（已去首尾空白；非字符串为 ""）与当前构图对应的 align，
 *     所有字段类型保持一致；空/全空白或非字符串标题不触碰 ctx。
 */

const DEFAULT_TITLE = "Merry Christmas";
const TITLE_COLOR = "#f8f2e7";
const GLOW_COLOR = "rgba(255,221,166,0.28)";
const GLOW_BLUR_RATIO = 0.13;
const ELLIPSIS = "…";

const LANDSCAPE_MARGIN_RATIO = 0.058;
const LANDSCAPE_NOMINAL_RATIO = 0.135;
const PORTRAIT_MARGIN_RATIO = 0.075;
const PORTRAIT_NOMINAL_RATIO = 0.185;
const PORTRAIT_NOMINAL_MAX_HEIGHT_RATIO = 0.26;
const BOTTOM_MARGIN_RATIO = 0.065;
const BOTTOM_CLEARANCE_RATIO = 0.03;
const MIN_FONT_RATIO = 0.28;
const MIN_FONT_FLOOR = 16;

const SCRIM_TOP_RATIO = 0.62;
const SCRIM_STOPS = [
  [0, "rgba(4,8,20,0)"],
  [0.55, "rgba(4,8,20,0.07)"],
  [1, "rgba(4,8,20,0.2)"],
];

function fontFor(size) {
  return `400 ${size}px "Great Vibes", cursive`;
}

function isPositiveFinite(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function normalizeProgress(value) {
  if (typeof value !== "number" || Number.isNaN(value)) return 1;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/** 设置临时字体并读取真实测量宽度；无效结果抛给外层统一安全返回。 */
function measureTextWidth(ctx, font, text) {
  ctx.font = font;
  const measured = ctx.measureText(text);
  const width = measured && typeof measured.width === "number" ? measured.width : NaN;
  if (!Number.isFinite(width) || width < 0) throw new Error("Invalid measured title width");
  return width;
}

/** 按字素簇切分，避免截断时拆坏中文、emoji 或代理对；旧环境回退到码点。 */
function splitGraphemes(text) {
  if (typeof Intl !== "undefined" && Intl && typeof Intl.Segmenter === "function") {
    try {
      const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
      const units = [];
      for (const part of segmenter.segment(text)) units.push(part.segment);
      if (units.length > 0) return units;
    } catch {
      // 忽略分段器异常，改用 Array.from。
    }
  }
  return Array.from(text);
}

/** 极克制的底部渐变压暗（可选增强）；失败时静默跳过，不影响大标题。 */
function drawReadabilityScrim(ctx, w, h) {
  if (typeof ctx.createLinearGradient !== "function" || typeof ctx.fillRect !== "function") return;
  try {
    const top = h * SCRIM_TOP_RATIO;
    const gradient = ctx.createLinearGradient(0, top, 0, h);
    if (!gradient || typeof gradient.addColorStop !== "function") return;
    for (const [offset, color] of SCRIM_STOPS) gradient.addColorStop(offset, color);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, top, w, h - top);
  } catch {
    // ctx 不支持渐变或拒绝绘制时跳过压暗；标题仍会继续绘制。
  }
}

/**
 * 在星河画面上绘制结尾大标题，并返回实际排版 metrics。
 *
 * @param {CanvasRenderingContext2D|any} ctx 2D 绘制上下文（支持 save/restore/measureText/fillText）
 * @param {{ w?: number, h?: number, portrait?: boolean, title?: string, progress?: number }} [options]
 * @returns {{ drawn: boolean, text: string, fontSize: number, font: string,
 *             x: number, y: number, width: number, align: "left"|"center", truncated: boolean }}
 */
export function drawFilmFinaleTitle(ctx, options = {}) {
  let align = "left";
  let text = "";
  let saved = false;
  let result = null;

  const fail = () => ({
    drawn: false,
    text,
    fontSize: 0,
    font: "",
    x: 0,
    y: 0,
    width: 0,
    align,
    truncated: false,
  });

  try {
    const opts =
      options !== null && (typeof options === "object" || typeof options === "function") ? options : {};
    const portrait = opts.portrait === true;
    align = portrait ? "center" : "left";

    // 标题语义：缺省/undefined 用默认标题；其它非字符串不画；空或全空白不画。
    const rawTitle = opts.title;
    if (rawTitle !== undefined && typeof rawTitle !== "string") return fail();
    text = rawTitle === undefined ? DEFAULT_TITLE : rawTitle.trim();
    if (text.length === 0) return fail();

    const w = opts.w;
    const h = opts.h;
    if (!isPositiveFinite(w) || !isPositiveFinite(h)) return fail();

    const fade = normalizeProgress(opts.progress);
    if (fade <= 0) return fail();

    // 坏 ctx 在触碰任何属性前安全退出；渐变/路径能力不是必需项。
    if (ctx === null || ctx === undefined || (typeof ctx !== "object" && typeof ctx !== "function")) {
      return fail();
    }
    for (const method of ["save", "restore", "measureText", "fillText"]) {
      if (typeof ctx[method] !== "function") return fail();
    }

    const shortSide = Math.min(w, h);
    const bottom = Math.round(h * BOTTOM_MARGIN_RATIO);
    let margin;
    let nominal;
    let referenceGap;

    if (portrait) {
      margin = Math.round(shortSide * PORTRAIT_MARGIN_RATIO);
      nominal = Math.min(
        Math.round(w * PORTRAIT_NOMINAL_RATIO),
        Math.round(h * PORTRAIT_NOMINAL_MAX_HEIGHT_RATIO),
      );
      referenceGap = bottom + shortSide * 0.205;
    } else {
      margin = Math.round(shortSide * LANDSCAPE_MARGIN_RATIO);
      nominal = Math.round(h * LANDSCAPE_NOMINAL_RATIO);
      referenceGap = bottom + shortSide * 0.075 + nominal * 0.25;
    }

    const maxWidth = w - margin * 2;
    if (!(nominal >= 1) || !(maxWidth > 0)) return fail();

    // 常规比例沿用原片头基线；超窄长画布至少给整行字高留位，极小画布不让基线出屏。
    const gap = Math.max(referenceGap, nominal + h * BOTTOM_CLEARANCE_RATIO);
    const baseline = Math.max(h - gap, nominal);
    if (!Number.isFinite(baseline) || baseline <= 0) return fail();

    const minSize = Math.min(
      nominal,
      Math.max(MIN_FONT_FLOOR, Math.round(nominal * MIN_FONT_RATIO)),
    );
    const x = portrait ? w / 2 : margin;

    // 测量也会改 ctx.font，因此同样放进 save/restore，任何失败分支都不留状态。
    ctx.save();
    saved = true;
    ctx.globalAlpha = fade;

    let fontSize = nominal;
    let output = text;
    let truncated = false;
    let width = measureTextWidth(ctx, fontFor(fontSize), text);

    if (width > maxWidth) {
      const minWidth = measureTextWidth(ctx, fontFor(minSize), text);
      if (minWidth <= maxWidth) {
        // 字号是整数像素：在 [minSize, nominal - 1] 中二分查找能完整放下的最大字号。
        let lo = minSize;
        let hi = nominal - 1;
        let bestSize = minSize;
        let bestWidth = minWidth;
        while (lo <= hi) {
          const mid = lo + Math.floor((hi - lo) / 2);
          const midWidth = measureTextWidth(ctx, fontFor(mid), text);
          if (midWidth <= maxWidth) {
            bestSize = mid;
            bestWidth = midWidth;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        fontSize = bestSize;
        width = bestWidth;
      } else {
        // 到达可读下限仍放不下：保留最大可容纳的完整字素前缀，再补一个省略号。
        fontSize = minSize;
        truncated = true;
        const font = fontFor(minSize);
        let bestWidth = measureTextWidth(ctx, font, ELLIPSIS);
        if (bestWidth > maxWidth) return fail();

        const units = splitGraphemes(text);
        let lo = 0;
        let hi = units.length - 1;
        let bestText = ELLIPSIS;
        while (lo <= hi) {
          const mid = lo + Math.floor((hi - lo) / 2);
          const prefix = units.slice(0, mid).join("").trimEnd();
          const candidate = prefix + ELLIPSIS;
          const candidateWidth = measureTextWidth(ctx, font, candidate);
          if (candidateWidth <= maxWidth) {
            bestText = candidate;
            bestWidth = candidateWidth;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        output = bestText;
        width = bestWidth;
      }
    }

    const finalFont = fontFor(fontSize);
    // 用最终字体与最终文字重测一次，metrics.width 与实际 fillText 的宽度完全一致。
    width = measureTextWidth(ctx, finalFont, output);
    if (width > maxWidth) return fail();

    drawReadabilityScrim(ctx, w, h);

    ctx.globalAlpha = fade;
    ctx.font = finalFont;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = TITLE_COLOR;
    ctx.shadowColor = GLOW_COLOR;
    ctx.shadowBlur = fontSize * GLOW_BLUR_RATIO;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillText(output, x, baseline);
    ctx.shadowBlur = 0;

    result = {
      drawn: true,
      text: output,
      fontSize,
      font: finalFont,
      x,
      y: baseline,
      width,
      align,
      truncated,
    };
  } catch {
    result = null;
  } finally {
    if (saved) {
      try {
        ctx.restore();
      } catch {
        // 坏 ctx 的 restore 异常也不外泄；正常 ctx 会在这里还原全部 2D 状态。
      }
    }
  }

  return result || fail();
}
