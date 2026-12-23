// Run with: node --test tests/film-finale.test.mjs
//
// Pure Node tests for js/film-finale.js.
// The module is a no-import, Canvas2D-only finale title renderer. Rendering is
// exercised through FakeContext2D, a recording 2D context that snapshots all
// touched state, parses the font string, and measures text with a simple
// "code points × fontSize × factor" model (Great Vibes is never loaded in Node).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as finaleModule from "../js/film-finale.js";
import { drawFilmFinaleTitle } from "../js/film-finale.js";

const EPS = 1e-9;
const DEFAULT_TITLE = "Merry Christmas";
const WIDTH_FACTOR = 0.56;
const TITLE_COLOR = "#f8f2e7";
const GLOW_COLOR = "rgba(255,221,166,0.28)";
const ALLOWED_CALLS = new Set(["save", "restore", "fillRect", "fillText"]);

function near(actual, expected, eps = 1e-6, label = "") {
  assert.ok(Number.isFinite(actual), `${label}: expected a finite value, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= eps, `${label}: expected ${actual} ≈ ${expected} (±${eps})`);
}

function fontSizeOf(font) {
  const match = /(\d+(?:\.\d+)?)px/.exec(String(font));
  return match ? Number(match[1]) : NaN;
}

function textWidthFor(text, fontSize, factor = WIDTH_FACTOR) {
  return Array.from(String(text)).length * fontSize * factor;
}

// ─────────────────────────────────────────────────────────────────────────────
// Recording fake 2D context
// ─────────────────────────────────────────────────────────────────────────────

class FakeGradient {
  constructor(kind, args) {
    this.kind = kind;
    this.args = args;
    this.stops = [];
  }
  addColorStop(offset, color) {
    this.stops.push({ offset, color });
  }
}

const STATE_KEYS = [
  "globalAlpha",
  "fillStyle",
  "strokeStyle",
  "lineWidth",
  "font",
  "textAlign",
  "textBaseline",
  "letterSpacing",
  "shadowBlur",
  "shadowColor",
  "shadowOffsetX",
  "shadowOffsetY",
  "imageSmoothingEnabled",
  "imageSmoothingQuality",
];

const FORBIDDEN_OPS = [
  "beginPath",
  "closePath",
  "moveTo",
  "lineTo",
  "arc",
  "rect",
  "roundRect",
  "fill",
  "stroke",
  "clip",
  "strokeRect",
  "strokeText",
  "clearRect",
  "drawImage",
  "translate",
  "rotate",
  "scale",
  "setTransform",
  "resetTransform",
];

class FakeContext2D {
  constructor(widthFactor = WIDTH_FACTOR) {
    this.widthFactor = widthFactor;
    this.calls = [];
    this.stack = [];
    this.globalAlpha = 1;
    this.fillStyle = "#000000";
    this.strokeStyle = "#000000";
    this.lineWidth = 1;
    this.font = "10px sans-serif";
    this.textAlign = "start";
    this.textBaseline = "alphabetic";
    this.letterSpacing = "0px";
    this.shadowBlur = 0;
    this.shadowColor = "rgba(0, 0, 0, 0)";
    this.shadowOffsetX = 0;
    this.shadowOffsetY = 0;
    this.imageSmoothingEnabled = true;
    this.imageSmoothingQuality = "low";
  }

  snapshotState() {
    const snapshot = {};
    for (const key of STATE_KEYS) snapshot[key] = this[key];
    return snapshot;
  }

  save() {
    this.stack.push(this.snapshotState());
    this.calls.push({ type: "save", stackDepth: this.stack.length });
  }

  restore() {
    if (this.stack.length === 0) throw new Error("FakeContext2D.restore() without save()");
    const snapshot = this.stack.pop();
    for (const key of STATE_KEYS) this[key] = snapshot[key];
    this.calls.push({ type: "restore", stackDepth: this.stack.length });
  }

  createLinearGradient(x0, y0, x1, y1) {
    return new FakeGradient("linear", [x0, y0, x1, y1]);
  }

  createRadialGradient(x0, y0, r0, x1, y1, r1) {
    return new FakeGradient("radial", [x0, y0, r0, x1, y1, r1]);
  }

  measureText(text) {
    return { width: textWidthFor(String(text), fontSizeOf(this.font), this.widthFactor) };
  }

  fillRect(x, y, w, h) {
    this.calls.push({
      type: "fillRect",
      x,
      y,
      w,
      h,
      fillStyle: this.fillStyle,
      globalAlpha: this.globalAlpha,
      shadowBlur: this.shadowBlur,
      stackDepth: this.stack.length,
    });
  }

  fillText(text, x, y) {
    const content = String(text);
    const fontSize = fontSizeOf(this.font);
    this.calls.push({
      type: "fillText",
      text: content,
      x,
      y,
      width: textWidthFor(content, fontSize, this.widthFactor),
      fontSize,
      font: this.font,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
      fillStyle: this.fillStyle,
      shadowBlur: this.shadowBlur,
      shadowColor: this.shadowColor,
      shadowOffsetX: this.shadowOffsetX,
      shadowOffsetY: this.shadowOffsetY,
      globalAlpha: this.globalAlpha,
      letterSpacing: this.letterSpacing,
      stackDepth: this.stack.length,
    });
  }

  callsOf(type) {
    return this.calls.filter((call) => call.type === type);
  }
}

// 任何几何、路径、按钮/卡片类绘制或文本描边调用都会被记录，供断言“不存在”。
for (const name of FORBIDDEN_OPS) {
  FakeContext2D.prototype[name] = function recordForbiddenCall(...args) {
    this.calls.push({ type: name, args, stackDepth: this.stack.length });
  };
}

function alphaOfColor(color) {
  const match = /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)$/.exec(String(color));
  assert.ok(match, `expected an rgba() color, got ${String(color)}`);
  const alpha = Number(match[1]);
  assert.ok(Number.isFinite(alpha), `alpha must be finite in ${color}`);
  return alpha;
}

function layoutOf(options) {
  const { w, h } = options;
  const portrait = options.portrait === true;
  const shortSide = Math.min(w, h);
  const margin = Math.round(shortSide * (portrait ? 0.075 : 0.058));
  const nominal = portrait
    ? Math.min(Math.round(w * 0.185), Math.round(h * 0.26))
    : Math.round(h * 0.135);
  const minFontSize = Math.min(nominal, Math.max(16, Math.round(nominal * 0.28)));
  return { margin, nominal, minFontSize, maxWidth: w - margin * 2 };
}

function assertNotDrawn(metrics, expected = {}) {
  assert.ok(metrics && typeof metrics === "object");
  assert.equal(metrics.drawn, false);
  assert.equal(metrics.truncated, false);
  assert.equal(metrics.fontSize, 0);
  assert.equal(metrics.font, "");
  assert.equal(metrics.x, 0);
  assert.equal(metrics.y, 0);
  assert.equal(metrics.width, 0);
  assert.equal(typeof metrics.text, "string");
  assert.ok(metrics.align === "left" || metrics.align === "center");
  if ("text" in expected) assert.equal(metrics.text, expected.text);
  if ("align" in expected) assert.equal(metrics.align, expected.align);
}

/** 校验可选的渐变压暗：至多一次 fillRect、纯渐变、只在底部、alpha 极低、起于全透明。 */
function assertSubtleScrim(ctx, w, h) {
  const rects = ctx.callsOf("fillRect");
  assert.ok(rects.length <= 1, "at most one optional gradient scrim");
  for (const rect of rects) {
    assert.equal(rect.fillStyle && rect.fillStyle.kind, "linear", "scrim must use createLinearGradient");
    assert.deepEqual(rect.fillStyle.args, [0, rect.fillStyle.args[1], 0, h], "scrim gradient is vertical");
    assert.ok(rect.x >= -EPS && rect.x + rect.w <= w + EPS, "scrim stays inside horizontal bounds");
    assert.ok(rect.y >= h * 0.55 - EPS && rect.y + rect.h <= h + EPS, "scrim only dims the bottom part");
    assert.ok(rect.y + rect.h > rect.y, "scrim has positive height");
    assert.ok(rect.globalAlpha > 0 && rect.globalAlpha <= 1, "scrim follows fade progress");
    assert.ok(rect.stackDepth >= 1, "scrim drawn inside save/restore");
    const stops = rect.fillStyle.stops;
    assert.ok(stops.length >= 2, "scrim gradient has at least two stops");
    assert.equal(stops[0].offset, 0);
    assert.equal(stops[stops.length - 1].offset, 1);
    let previousOffset = -Infinity;
    let maximumAlpha = 0;
    for (const stop of stops) {
      assert.ok(stop.offset >= 0 && stop.offset <= 1, "stop offsets in [0,1]");
      assert.ok(stop.offset > previousOffset, "stop offsets increase");
      previousOffset = stop.offset;
      const alpha = alphaOfColor(stop.color);
      assert.ok(alpha >= 0 && alpha <= 0.25 + EPS, "every scrim stop stays low alpha");
      maximumAlpha = Math.max(maximumAlpha, alpha);
    }
    assert.equal(alphaOfColor(stops[0].color), 0, "scrim starts fully transparent (no top seam)");
    assert.ok(maximumAlpha > 0, "scrim is actually visible but restrained");
    assert.ok(rect.globalAlpha * maximumAlpha <= 0.25 + EPS, "effective scrim opacity is subtle");
    assert.ok(rect.fillStyle.args[1] >= h * 0.55 - EPS, "scrim gradient starts in the lower frame");
  }
  return rects[0] || null;
}

/**
 * 成功的绘制必须满足：一次 fillText、度量与调用一致、只使用允许的绘制原语、
 * 左右不越安全边界、基线在下半屏且整行字仍在屏内并留有底部呼吸空间。
 */
function assertDrawn(ctx, options, metrics) {
  const { w, h } = options;
  const portrait = options.portrait === true;
  const align = portrait ? "center" : "left";
  const layout = layoutOf(options);

  assert.ok(metrics && typeof metrics === "object");
  assert.equal(metrics.drawn, true);
  assert.equal(typeof metrics.text, "string");
  assert.ok(metrics.text.length > 0);
  assert.equal(metrics.align, align);
  assert.equal(typeof metrics.truncated, "boolean");
  assert.equal(typeof metrics.fontSize, "number");
  assert.ok(Number.isInteger(metrics.fontSize) && metrics.fontSize >= 1, "fontSize is a positive integer");
  assert.equal(metrics.font, `400 ${metrics.fontSize}px "Great Vibes", cursive`);
  for (const key of ["x", "y", "width"]) {
    assert.equal(typeof metrics[key], "number", `${key} is a number`);
    assert.ok(Number.isFinite(metrics[key]), `${key} is finite`);
  }

  assert.ok(metrics.width >= 0 && metrics.width <= layout.maxWidth + 1e-7, `width ${metrics.width} <= maxWidth ${layout.maxWidth}`);
  near(metrics.width, textWidthFor(metrics.text, metrics.fontSize, ctx.widthFactor), 1e-7, "metrics.width is the real measured width");

  const left = align === "left" ? metrics.x : metrics.x - metrics.width / 2;
  const right = align === "left" ? metrics.x + metrics.width : metrics.x + metrics.width / 2;
  assert.ok(left >= layout.margin - 1e-7, `left edge ${left} respects safe margin ${layout.margin}`);
  assert.ok(right <= w - layout.margin + 1e-7, `right edge ${right} respects safe boundary ${w - layout.margin}`);
  if (align === "left") {
    assert.ok(metrics.x >= layout.margin - 1e-7, "left anchor is not inset past the safe margin");
    assert.equal(metrics.x, layout.margin, "landscape uses the left safe margin as anchor");
  } else {
    near(metrics.x, w / 2, EPS, "portrait anchor is horizontally centered");
  }

  assert.ok(metrics.y > h / 2, `baseline ${metrics.y} is in the lower half of ${h}`);
  assert.ok(metrics.y - metrics.fontSize >= -1e-7, "em box top stays inside the frame");
  assert.ok(metrics.y + metrics.fontSize <= h + 1e-7, "em box bottom stays inside the frame");
  assert.ok(h - metrics.y >= h * 0.08 - 1e-7, "baseline keeps at least 8% of h below it");
  assert.ok(h - metrics.y >= metrics.fontSize * 0.6 - 1e-7, "baseline keeps at least 0.6em of bottom breathing room");

  assert.equal(ctx.stack.length, 0, "save/restore stack is empty after drawing");
  const saves = ctx.callsOf("save").length;
  const restores = ctx.callsOf("restore").length;
  assert.ok(saves >= 1, "drawing happens inside save/restore");
  assert.equal(saves, restores, "save/restore calls are balanced");

  const texts = ctx.callsOf("fillText");
  assert.equal(texts.length, 1, "the finale draws exactly one fillText");
  const call = texts[0];
  assert.ok(call.stackDepth >= 1, "title is drawn inside save/restore");
  assert.equal(call.text, metrics.text, "fillText draws exactly metrics.text");
  assert.equal(call.x, metrics.x, "fillText x equals metrics.x");
  assert.equal(call.y, metrics.y, "fillText y equals metrics.y");
  near(call.width, metrics.width, 1e-7, "fillText advance width equals metrics.width");
  assert.equal(call.font, metrics.font, "fillText font equals metrics.font");
  assert.equal(call.fontSize, metrics.fontSize);
  assert.equal(call.textAlign, metrics.align);
  assert.equal(call.textBaseline, "alphabetic");
  assert.equal(call.fillStyle, TITLE_COLOR);
  assert.equal(call.shadowColor, GLOW_COLOR);
  near(call.shadowBlur, metrics.fontSize * 0.13, 1e-7, "shadowBlur ≈ fontSize × 0.13");
  assert.ok(call.shadowBlur > 0);
  assert.equal(call.shadowOffsetX, 0);
  assert.equal(call.shadowOffsetY, 0);
  assert.ok(call.globalAlpha > 0 && call.globalAlpha <= 1, "title alpha is in (0,1]");

  for (const recorded of ctx.calls) {
    assert.ok(ALLOWED_CALLS.has(recorded.type), `unexpected ctx operation: ${recorded.type}`);
  }
  return { ...layout, call, left, right };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Module surface / purity
// ─────────────────────────────────────────────────────────────────────────────

test("导出面与源码纯度：仅导出 drawFilmFinaleTitle，零 import / DOM / THREE / 随机时间依赖", () => {
  assert.deepEqual(Object.keys(finaleModule), ["drawFilmFinaleTitle"]);
  assert.equal(typeof drawFilmFinaleTitle, "function");

  const src = readFileSync(new URL("../js/film-finale.js", import.meta.url), "utf8");
  assert.equal(/^\s*import\b/m.test(src), false, "no static imports");
  assert.equal(/^\s*export\s+\{[^}]*\}\s+from\s/m.test(src), false, "no re-exports");
  assert.equal(/\bimport\s*\(/.test(src), false, "no dynamic imports");
  assert.equal((src.match(/^export\s+/gm) || []).length, 1, "exactly one export declaration");
  assert.ok(/^export function drawFilmFinaleTitle\b/m.test(src), "exports the title function");
  const forbidden = [
    /\bdocument\b/,
    /\bwindow\b/,
    /\bTHREE\b/,
    /\bMath\.random\b/,
    /\bDate\b/,
    /\bperformance\b/,
    /\bfetch\s*\(/,
    /\bsetTimeout\b/,
    /\brequestAnimationFrame\b/,
    /\blocalStorage\b/,
    /\bgetContext\s*\(/,
    /\bcreateElement\b/,
  ];
  for (const pattern of forbidden) {
    assert.equal(pattern.test(src), false, `module must not contain ${pattern}`);
  }
  assert.equal((src.match(/\.fillText\s*\(/g) || []).length, 1, "only one .fillText call in the whole module");
  for (const pattern of [/\.strokeText\s*\(/, /\.roundRect\s*\(/, /\.beginPath\s*\(/, /\.stroke\s*\(/, /\.arc\s*\(/]) {
    assert.equal(pattern.test(src), false, `module must not contain ${pattern}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Default titles: landscape + portrait
// ─────────────────────────────────────────────────────────────────────────────

test("横版默认标题：1920×1080 左对齐 146px Great Vibes，一条标题，左下留白", () => {
  const options = { w: 1920, h: 1080 };
  const ctx = new FakeContext2D();
  const metrics = drawFilmFinaleTitle(ctx, options);
  const result = assertDrawn(ctx, options, metrics);

  assert.equal(metrics.text, DEFAULT_TITLE);
  assert.equal(metrics.align, "left");
  assert.equal(metrics.fontSize, 146);
  assert.equal(metrics.fontSize, result.nominal, "default title fits at the nominal landscape size");
  assert.ok(metrics.fontSize >= options.h * 0.09, "nominal title is at least 9% of height");
  assert.equal(metrics.truncated, false);
  assert.equal(result.call.textAlign, "left");
  assert.equal(metrics.x, result.margin);
  assert.equal(metrics.x, 63);
  near(metrics.width, textWidthFor(DEFAULT_TITLE, 146), 1e-7, "default measured width");
  assert.ok(result.right <= options.w - result.margin + 1e-7);
  assert.ok(metrics.y > options.h * 0.55, "baseline sits in the lower part of the frame");
  assert.ok(options.h - metrics.y >= options.h * 0.12, "baseline has at least 12% of h breathing below");
  assert.ok(options.h - metrics.y - metrics.fontSize >= 0, "bottom safe gap remains below the em box");
  assertSubtleScrim(ctx, options.w, options.h);
});

test("竖版默认标题：1080×1920 居中，自动收进安全宽度，基线偏低且不贴底", () => {
  const options = { w: 1080, h: 1920, portrait: true };
  const ctx = new FakeContext2D();
  const metrics = drawFilmFinaleTitle(ctx, options);
  const result = assertDrawn(ctx, options, metrics);

  assert.equal(metrics.text, DEFAULT_TITLE);
  assert.equal(metrics.align, "center");
  assert.equal(result.call.textAlign, "center");
  near(metrics.x, options.w / 2, EPS, "centered on w/2");
  assert.equal(metrics.fontSize, 109);
  assert.equal(
    metrics.fontSize,
    Math.floor(result.maxWidth / (Array.from(DEFAULT_TITLE).length * WIDTH_FACTOR)),
    "uses the largest integer size that fits the safe width",
  );
  assert.ok(metrics.fontSize >= options.w * 0.09, "still a large title on the portrait frame");
  assert.ok(metrics.fontSize < result.nominal, "the longer default phrase shrinks instead of overflowing");
  assert.equal(metrics.truncated, false);
  assert.ok(metrics.y > options.h * 0.75, "baseline sits low in the portrait frame");
  assert.ok(metrics.y < options.h * 0.9, "baseline is not pressed to the bottom");
  assert.ok(options.h - metrics.y >= options.h * 0.14, "baseline has at least 14% of h breathing below");
  assert.ok(result.left >= result.margin - 1e-7);
  assert.ok(result.right <= options.w - result.margin + 1e-7);
  const scrim = assertSubtleScrim(ctx, options.w, options.h);
  assert.ok(scrim, "full progress includes the optional subtle scrim");
  near(scrim.globalAlpha, 1, EPS, "scrim full progress alpha");
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. One title only / typography / custom copy
// ─────────────────────────────────────────────────────────────────────────────

test("只画大标题：fillText 严格一次，无品牌/副标题/愿望语/章节/工具栏，也无控件几何", () => {
  const cases = [
    { w: 1920, h: 1080, portrait: false, title: DEFAULT_TITLE },
    { w: 1920, h: 1080, portrait: false, title: "我们的小圣诞" },
    { w: 1080, h: 1920, portrait: true, title: DEFAULT_TITLE },
    { w: 1080, h: 1920, portrait: true, title: "To Our Little Star" },
    { w: 2560, h: 1440, portrait: false, title: "Home for Christmas" },
  ];
  for (const item of cases) {
    const options = { ...item, progress: 1 };
    const ctx = new FakeContext2D();
    const metrics = drawFilmFinaleTitle(ctx, options);
    assertDrawn(ctx, options, metrics);

    const texts = ctx.callsOf("fillText");
    assert.equal(texts.length, 1);
    assert.equal(texts[0].text, item.title, "the only fillText is the caller's title");
    assert.equal(metrics.text, item.title);
    const kinds = [...new Set(ctx.calls.map((call) => call.type))].sort();
    assert.deepEqual(
      kinds,
      ["fillRect", "fillText", "restore", "save"],
      "only one fillText, one optional gradient fillRect and paired save/restore are used",
    );
    for (const forbidden of FORBIDDEN_OPS) {
      assert.equal(ctx.callsOf(forbidden).length, 0, `no ${forbidden} calls`);
    }
    assertSubtleScrim(ctx, options.w, options.h);
  }
});

test("短文本保持 nominal 大字号：横版 146px、竖版 200px，完整显示不省略", () => {
  for (const portrait of [false, true]) {
    const w = portrait ? 1080 : 1920;
    const h = portrait ? 1920 : 1080;
    const nominal = portrait ? 200 : 146;
    for (const title of ["Hi", "星愿", "圣诞快乐"]) {
      const options = { w, h, portrait, title };
      const ctx = new FakeContext2D();
      const metrics = drawFilmFinaleTitle(ctx, options);
      assertDrawn(ctx, options, metrics);
      assert.equal(metrics.text, title);
      assert.equal(metrics.truncated, false);
      assert.equal(metrics.fontSize, nominal, "short title keeps nominal font size");
      near(metrics.width, textWidthFor(title, nominal), 1e-7, "short title measured width");
      assert.ok(metrics.width <= layoutOf(options).maxWidth);
    }
  }
});

test("用户自定义标题：中英文原文进入 fillText 与 metrics，不写死默认标题", () => {
  const cases = [
    { title: "我们的小圣诞", w: 1920, h: 1080, portrait: false },
    { title: "圣诞快乐，星愿成真", w: 1080, h: 1920, portrait: true },
    { title: "Our First Christmas", w: 1920, h: 1080, portrait: false },
    { title: "A Winter's Wish", w: 1080, h: 1920, portrait: true },
    { title: "星愿", w: 900, h: 1600, portrait: true },
  ];
  for (const item of cases) {
    const options = { ...item };
    const ctx = new FakeContext2D();
    const metrics = drawFilmFinaleTitle(ctx, options);
    assertDrawn(ctx, options, metrics);
    assert.equal(metrics.text, item.title);
    assert.equal(ctx.callsOf("fillText")[0].text, item.title);
    assert.equal(metrics.truncated, false, "fixture title fits after shrinking without ellipsis");
    assert.ok(metrics.fontSize <= layoutOf(options).nominal);
    if (item.title !== DEFAULT_TITLE) assert.notEqual(metrics.text, DEFAULT_TITLE);
    assertSubtleScrim(ctx, options.w, options.h);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Fitting: shrink first, ellipsis only at the lower bound
// ─────────────────────────────────────────────────────────────────────────────

test("长标题先自动缩小字号并保留全文；选择了能放下的最大整数字号", () => {
  const cases = [
    { w: 1920, h: 1080, portrait: false, title: "Wishing You a Very Merry Christmas" },
    { w: 1080, h: 1920, portrait: true, title: "Our First Christmas" },
  ];
  for (const item of cases) {
    const options = { ...item };
    const ctx = new FakeContext2D();
    const metrics = drawFilmFinaleTitle(ctx, options);
    const result = assertDrawn(ctx, options, metrics);
    const expected = Math.floor(result.maxWidth / textWidthFor(item.title, 1));

    assert.ok(expected > result.minFontSize, "fixture requires shrinking, not truncation");
    assert.ok(expected < result.nominal, "fixture must actually shrink from nominal");
    assert.equal(metrics.fontSize, expected);
    assert.ok(metrics.fontSize > result.minFontSize);
    assert.equal(metrics.text, item.title, "full caller text is kept when shrinking is enough");
    assert.equal(metrics.truncated, false);
    near(metrics.width, textWidthFor(item.title, metrics.fontSize), 1e-7, "shrunk width");
    assert.ok(
      metrics.width + textWidthFor(item.title, 1) > result.maxWidth,
      "the next larger 1px size would overflow; the largest fitting size was chosen",
    );
    assert.ok(result.right <= options.w - result.margin + 1e-7);
  }
});

test("超长标题缩到下限后以省略号截断，保留最长可容纳字素且不溢出", () => {
  const cases = [
    { w: 1920, h: 1080, portrait: false, title: "Merry Christmas ".repeat(20).trim() },
    { w: 1080, h: 1920, portrait: true, title: "A Christmas Wish ".repeat(30).trim() },
    { w: 1920, h: 1080, portrait: false, title: "星愿成真✨ ".repeat(80).trim() },
    { w: 1080, h: 1920, portrait: true, title: "星愿成真".repeat(100) },
  ];
  for (const item of cases) {
    const options = { ...item };
    const ctx = new FakeContext2D();
    const metrics = drawFilmFinaleTitle(ctx, options);
    const result = assertDrawn(ctx, options, metrics);

    assert.equal(metrics.fontSize, result.minFontSize, "truncation happens only at the lower bound");
    assert.equal(metrics.truncated, true);
    assert.equal(metrics.text, ctx.callsOf("fillText")[0].text);
    assert.ok(metrics.text.endsWith("…"), "truncated text ends with an ellipsis");
    assert.notEqual(metrics.text, item.title);
    assert.ok(metrics.text.length > 1, "keeps a readable prefix before the ellipsis");
    assert.equal(metrics.text.isWellFormed(), true, "never leaves a lone surrogate");
    assert.ok(metrics.width > 0 && metrics.width <= result.maxWidth + 1e-7);
    assert.ok(result.right <= options.w - result.margin + 1e-7);
    near(metrics.width, textWidthFor(metrics.text, metrics.fontSize, ctx.widthFactor), 1e-7, "ellipsized width is measured after adding …");
    assert.ok(
      metrics.width + WIDTH_FACTOR * metrics.fontSize > result.maxWidth - 1e-7,
      "one more grapheme with the ellipsis would overflow: the longest fitting prefix is kept",
    );
    assertSubtleScrim(ctx, options.w, options.h);
  }
});

test("标题长度扫描：从短到超长都不溢出，字号随标题增长不回升，只有下限时才省略", () => {
  const shapes = [
    { w: 1920, h: 1080, portrait: false },
    { w: 1080, h: 1920, portrait: true },
    { w: 900, h: 1600, portrait: true },
    { w: 390, h: 844, portrait: true },
  ];
  const lengths = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 45, 60, 90, 140, 240, 400];
  for (const shape of shapes) {
    const layout = layoutOf(shape);
    let previousFontSize = Infinity;
    for (const length of lengths) {
      const title = "A".repeat(length);
      const options = { ...shape, title };
      const ctx = new FakeContext2D();
      const metrics = drawFilmFinaleTitle(ctx, options);
      const result = assertDrawn(ctx, options, metrics);

      assert.ok(metrics.fontSize >= result.minFontSize, "font never shrinks below lower bound");
      assert.ok(metrics.fontSize <= result.nominal, "font never grows beyond nominal");
      assert.ok(metrics.fontSize <= previousFontSize, "font size is non-increasing as the title grows");
      previousFontSize = metrics.fontSize;
      if (metrics.truncated) {
        assert.equal(metrics.fontSize, result.minFontSize);
        assert.ok(metrics.text.endsWith("…"));
        assert.equal(metrics.text, title.slice(0, metrics.text.length - 1) + "…");
      } else {
        assert.equal(metrics.text, title);
      }
      assertSubtleScrim(ctx, shape.w, shape.h);
    }
    const shortMetrics = drawFilmFinaleTitle(new FakeContext2D(), { ...shape, title: "A" });
    assert.equal(shortMetrics.fontSize, layout.nominal, "shortest title keeps nominal size");
    assert.equal(shortMetrics.truncated, false);
    const longMetrics = drawFilmFinaleTitle(new FakeContext2D(), { ...shape, title: "A".repeat(400) });
    assert.equal(longMetrics.truncated, true, "longest title is ellipsized at the lower bound");
    assert.equal(longMetrics.fontSize, layout.minFontSize);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Progress fade + determinism
// ─────────────────────────────────────────────────────────────────────────────

test("progress 淡入：0 不画，0.5 半透明，1 完整；可见时排版 metrics 不变", () => {
  const base = { w: 1920, h: 1080, portrait: false, title: "星愿成真" };
  const ctx0 = new FakeContext2D();
  const m0 = drawFilmFinaleTitle(ctx0, { ...base, progress: 0 });
  assertNotDrawn(m0, { text: "星愿成真", align: "left" });
  assert.equal(ctx0.calls.length, 0, "progress 0 returns before touching ctx");

  const ctxHalf = new FakeContext2D();
  const mHalf = drawFilmFinaleTitle(ctxHalf, { ...base, progress: 0.5 });
  const rHalf = assertDrawn(ctxHalf, { ...base, progress: 0.5 }, mHalf);
  near(rHalf.call.globalAlpha, 0.5, EPS, "title alpha directly follows progress");
  assert.ok(rHalf.call.globalAlpha > 0 && rHalf.call.globalAlpha < 1, "0.5 is partial, not opaque");
  const scrimHalf = assertSubtleScrim(ctxHalf, base.w, base.h);
  near(scrimHalf.globalAlpha, 0.5, EPS, "scrim fades together with the title");

  const ctxFull = new FakeContext2D();
  const mFull = drawFilmFinaleTitle(ctxFull, { ...base, progress: 1 });
  const rFull = assertDrawn(ctxFull, { ...base, progress: 1 }, mFull);
  assert.equal(rFull.call.globalAlpha, 1, "progress 1 is fully opaque");
  const scrimFull = assertSubtleScrim(ctxFull, base.w, base.h);
  near(scrimFull.globalAlpha, 1, EPS, "scrim full progress alpha");
  assert.deepEqual(mHalf, mFull, "fade does not move or resize the title");

  const ctxDefault = new FakeContext2D();
  const mDefault = drawFilmFinaleTitle(ctxDefault, base);
  assert.deepEqual(mDefault, mFull, "progress defaults to 1 (complete)");
  assert.equal(ctxDefault.callsOf("fillText")[0].globalAlpha, 1);
  near(assertSubtleScrim(ctxDefault, base.w, base.h).globalAlpha, 1, EPS);
});

test("progress 边界：>1、±Infinity、负数、NaN/非数字都不抛，alpha 安全", () => {
  const base = { w: 1080, h: 1920, portrait: true, title: DEFAULT_TITLE };
  const drawWith = (progress) => {
    const ctx = new FakeContext2D();
    const metrics = drawFilmFinaleTitle(ctx, { ...base, progress });
    return { ctx, metrics };
  };
  const full = drawWith(1);
  assertDrawn(full.ctx, { ...base, progress: 1 }, full.metrics);
  assert.equal(full.ctx.callsOf("fillText")[0].globalAlpha, 1);

  for (const progress of [1.0001, 1.5, 42, Infinity]) {
    const { ctx, metrics } = drawWith(progress);
    const result = assertDrawn(ctx, { ...base, progress }, metrics);
    assert.equal(result.call.globalAlpha, 1, `progress ${progress} clamps to 1`);
    assert.deepEqual(metrics, full.metrics, `progress ${progress} yields full metrics`);
  }
  for (const progress of [0, -0, -0.001, -3, -Infinity]) {
    const { ctx, metrics } = drawWith(progress);
    assertNotDrawn(metrics, { text: DEFAULT_TITLE, align: "center" });
    assert.equal(ctx.callsOf("fillText").length, 0, `progress ${progress} draws no text`);
    assert.equal(ctx.callsOf("fillRect").length, 0, `progress ${progress} draws no scrim`);
    assert.equal(ctx.callsOf("save").length, 0, `progress ${progress} does not touch ctx`);
  }
  for (const progress of [NaN, undefined, null, "0.5", true, {}]) {
    const label = typeof progress === "object" && progress !== null ? "object" : String(progress);
    const { ctx, metrics } = drawWith(progress);
    const result = assertDrawn(ctx, { ...base, progress }, metrics);
    assert.equal(result.call.globalAlpha, 1, `invalid progress ${label} falls back to complete`);
    assert.deepEqual(metrics, full.metrics, `invalid progress ${label} yields full metrics`);
  }
  for (const progress of [0.001, 0.25, 0.5, 0.999]) {
    const { ctx, metrics } = drawWith(progress);
    const result = assertDrawn(ctx, { ...base, progress }, metrics);
    near(result.call.globalAlpha, progress, EPS, `alpha tracks progress ${progress}`);
    assert.ok(result.call.globalAlpha > 0 && result.call.globalAlpha < 1);
  }
});

test("确定性：同一输入重复调用，metrics、标题绘制、淡入与样式完全一致", () => {
  const cases = [
    { w: 1920, h: 1080, title: DEFAULT_TITLE, progress: 0.6 },
    { w: 1080, h: 1920, portrait: true, title: "Wish ".repeat(120).trim(), progress: 1 },
    { w: 900, h: 1600, portrait: true, title: "圣诞快乐，愿星河替我拥抱你", progress: 0.35 },
  ];
  for (const item of cases) {
    const frozenOptions = Object.freeze({ ...item });
    const ctxA = new FakeContext2D();
    const first = drawFilmFinaleTitle(ctxA, frozenOptions);
    const second = drawFilmFinaleTitle(ctxA, frozenOptions);
    assert.deepEqual(first, second, "same input twice gives identical metrics");
    const textsA = ctxA.callsOf("fillText");
    assert.equal(textsA.length, 2);
    assert.deepEqual(textsA[0], textsA[1], "same fillText record on repeated calls");
    const rectsA = ctxA.callsOf("fillRect");
    assert.equal(rectsA.length, 2);
    assert.deepEqual(rectsA[0], rectsA[1], "same scrim record on repeated calls");
    assert.equal(ctxA.stack.length, 0);
    assert.equal(ctxA.callsOf("save").length, 2);
    assert.equal(ctxA.callsOf("restore").length, 2);

    const ctxB = new FakeContext2D();
    const third = drawFilmFinaleTitle(ctxB, frozenOptions);
    assert.deepEqual(third, first, "a fresh context gets identical metrics");
    assert.deepEqual(ctxB.callsOf("fillText")[0], textsA[0], "a fresh context gets identical draw record");
    assert.deepEqual(ctxB.snapshotState(), ctxA.snapshotState());
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Orientation / size matrix + tiny frames
// ─────────────────────────────────────────────────────────────────────────────

test("构图与尺寸扫描：横竖切换、桌面/手机/方形/超宽超窄都留在安全区，基线在下半屏", () => {
  const cases = [
    { w: 1920, h: 1080, portrait: false },
    { w: 2560, h: 1440, portrait: false },
    { w: 1280, h: 720, portrait: false },
    { w: 1024, h: 768, portrait: false },
    { w: 844, h: 390, portrait: false },
    { w: 1080, h: 1920, portrait: true },
    { w: 900, h: 1600, portrait: true },
    { w: 720, h: 1280, portrait: true },
    { w: 390, h: 844, portrait: true },
    { w: 640, h: 640, portrait: false },
    { w: 640, h: 640, portrait: true },
    { w: 1920, h: 1080, portrait: true },
    { w: 1080, h: 1920, portrait: false },
    { w: 2560, h: 1440, portrait: true },
    { w: 300, h: 1600, portrait: false },
    { w: 2400, h: 600, portrait: true },
  ];
  for (const dims of cases) {
    const options = { ...dims };
    const ctx = new FakeContext2D();
    const metrics = drawFilmFinaleTitle(ctx, options);
    const result = assertDrawn(ctx, options, metrics);
    const label = `${dims.w}×${dims.h} ${dims.portrait ? "portrait" : "landscape"}`;

    if (metrics.truncated) {
      assert.equal(metrics.fontSize, result.minFontSize, `${label}: ellipsis only at the lower bound`);
      assert.ok(metrics.text.endsWith("…"), `${label}: truncated default title ends with ellipsis`);
      assert.ok(metrics.text.length > 1, `${label}: keeps a readable prefix`);
    } else {
      assert.equal(metrics.text, DEFAULT_TITLE, label);
    }
    assert.equal(metrics.align, dims.portrait ? "center" : "left", label);
    assert.ok(metrics.fontSize <= result.nominal, `${label}: never above nominal`);
    assert.ok(metrics.fontSize >= result.minFontSize, `${label}: never below lower bound`);
    assert.ok(metrics.fontSize >= Math.min(result.nominal, 16), `${label}: remains readable`);
    assertSubtleScrim(ctx, dims.w, dims.h);
  }
});

test("极小/临界画布：4×4、10×10 等不抛异常，成功时仍不溢出且 save/restore 配对", () => {
  const cases = [
    { w: 1, h: 1, portrait: false },
    { w: 2, h: 2, portrait: true },
    { w: 4, h: 4, portrait: false },
    { w: 4, h: 5, portrait: true },
    { w: 10, h: 10, portrait: false },
    { w: 10, h: 10, portrait: true },
    { w: 100, h: 20, portrait: true },
    { w: 30, h: 20, portrait: false },
  ];
  for (const dims of cases) {
    const options = { ...dims };
    const ctx = new FakeContext2D();
    let metrics;
    assert.doesNotThrow(() => {
      metrics = drawFilmFinaleTitle(ctx, options);
    }, `${dims.w}×${dims.h} ${dims.portrait ? "portrait" : "landscape"}`);
    if (metrics.drawn) {
      assertDrawn(ctx, options, metrics);
      assertSubtleScrim(ctx, dims.w, dims.h);
    } else {
      assertNotDrawn(metrics);
      assert.equal(ctx.callsOf("fillText").length, 0);
      assert.equal(ctx.calls.length, 0, "no ctx touched when the canvas is too small to draw");
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Bad ctx / bad options / frozen inputs and state restoration
// ─────────────────────────────────────────────────────────────────────────────

test("坏 ctx：null、缺必需方法、save 抛错都安全返回 drawn:false；fillText 抛错仍 restore", () => {
  const options = { w: 1920, h: 1080, title: "Wish" };
  const badContexts = [
    null,
    undefined,
    0,
    42,
    "ctx",
    true,
    {},
    { save() {} },
    { save() {}, restore() {} },
    { save() {}, restore() {}, fillText() {} },
    { save() {}, restore() {}, measureText() { return { width: 1 }; } },
    {
      save() {
        throw new Error("save failed");
      },
      restore() {
        throw new Error("must not restore after failed save");
      },
      measureText() {
        return { width: 1 };
      },
      fillText() {
        throw new Error("must not draw");
      },
    },
  ];
  badContexts.forEach((bad, index) => {
    let metrics;
    assert.doesNotThrow(() => {
      metrics = drawFilmFinaleTitle(bad, options);
    }, `bad ctx #${index}`);
    assertNotDrawn(metrics, { text: "Wish", align: "left" });
  });

  let fillCalls = 0;
  let restoreCalls = 0;
  const throwingFill = {
    save() {},
    restore() {
      restoreCalls += 1;
    },
    measureText() {
      return { width: 100 };
    },
    fillText() {
      fillCalls += 1;
      throw new Error("fill failed");
    },
  };
  let metrics;
  assert.doesNotThrow(() => {
    metrics = drawFilmFinaleTitle(throwingFill, options);
  });
  assertNotDrawn(metrics, { text: "Wish", align: "left" });
  assert.equal(fillCalls, 1);
  assert.equal(restoreCalls, 1, "restore still runs when fillText throws");
});

test("坏 measureText / 非有限宽度：不抛且不画，save/restore 仍配对并还原调用方状态", () => {
  const badReturns = [
    () => ({ width: NaN }),
    () => ({ width: Infinity }),
    () => ({ width: -Infinity }),
    () => ({ width: -1 }),
    () => ({ width: "wide" }),
    () => ({ width: undefined }),
    () => ({}),
    () => null,
    () => undefined,
    () => 0,
  ];
  for (const returnValue of badReturns) {
    const ctx = new FakeContext2D();
    Object.assign(ctx, {
      globalAlpha: 0.37,
      fillStyle: "#123456",
      font: "italic 31px Georgia",
      textAlign: "right",
      textBaseline: "middle",
      shadowBlur: 8,
      shadowColor: "rgba(1,2,3,0.4)",
      shadowOffsetX: 3,
      shadowOffsetY: -4,
      letterSpacing: "2px",
    });
    ctx.measureText = () => returnValue();
    const before = ctx.snapshotState();
    let metrics;
    assert.doesNotThrow(() => {
      metrics = drawFilmFinaleTitle(ctx, { w: 1920, h: 1080, title: "Wish", progress: 0.7 });
    });
    assertNotDrawn(metrics, { text: "Wish", align: "left" });
    assert.equal(ctx.callsOf("fillText").length, 0);
    assert.equal(ctx.callsOf("fillRect").length, 0);
    assert.equal(ctx.stack.length, 0, "stack unwound after bad measurement");
    assert.equal(ctx.callsOf("save").length, 1);
    assert.equal(ctx.callsOf("restore").length, 1);
    assert.deepEqual(ctx.snapshotState(), before, "font/align/shadow/alpha etc. restored after measurement failure");
  }

  const ctx = new FakeContext2D();
  ctx.measureText = () => {
    throw new Error("measure failed");
  };
  const before = ctx.snapshotState();
  let metrics;
  assert.doesNotThrow(() => {
    metrics = drawFilmFinaleTitle(ctx, { w: 1920, h: 1080, title: "Wish" });
  });
  assertNotDrawn(metrics, { text: "Wish", align: "left" });
  assert.deepEqual(ctx.snapshotState(), before);
  assert.equal(ctx.callsOf("restore").length, 1);
  assert.equal(ctx.callsOf("fillText").length, 0);
});

test("坏尺寸与坏 options：缺 w/h、非正/非有限/非数字尺寸安全返回，不触碰 ctx", () => {
  const cases = [
    undefined,
    null,
    42,
    "bad",
    true,
    [],
    () => {},
    {},
    { title: "Wish" },
    { w: 1920, title: "Wish" },
    { h: 1080, title: "Wish" },
    { w: 0, h: 1080, title: "Wish" },
    { w: 1920, h: 0, title: "Wish" },
    { w: -1920, h: 1080, title: "Wish" },
    { w: 1920, h: -1, title: "Wish" },
    { w: NaN, h: 1080, title: "Wish" },
    { w: 1920, h: NaN, title: "Wish" },
    { w: Infinity, h: 1080, title: "Wish" },
    { w: 1920, h: -Infinity, title: "Wish" },
    { w: "1920", h: 1080, title: "Wish" },
    { w: 1920, h: "1080", title: "Wish" },
    { w: null, h: 1080, title: "Wish" },
    { w: 1920, h: undefined, title: "Wish" },
    { w: true, h: 1080, title: "Wish" },
  ];
  for (const bad of cases) {
    const ctx = new FakeContext2D();
    const before = ctx.snapshotState();
    let metrics;
    assert.doesNotThrow(() => {
      metrics = drawFilmFinaleTitle(ctx, bad);
    }, `bad options: ${String(bad)}`);
    assertNotDrawn(metrics);
    assert.equal(ctx.calls.length, 0, `no drawing calls for ${String(bad)}`);
    assert.deepEqual(ctx.snapshotState(), before, `ctx state untouched for ${String(bad)}`);
  }
  const ctx = new FakeContext2D();
  const metrics = drawFilmFinaleTitle(ctx, { w: 0, h: 1080, portrait: true, title: "Wish" });
  assertNotDrawn(metrics, { text: "Wish", align: "center" });
});

test("含抛错 getter 的坏 options：安全返回，不抛异常、不绘制、不触碰 ctx", () => {
  for (const property of ["w", "h", "portrait", "title", "progress"]) {
    const options = { w: 1920, h: 1080, portrait: false, title: "Wish", progress: 1 };
    Object.defineProperty(options, property, {
      get() {
        throw new Error(`${property} exploded`);
      },
      enumerable: true,
    });
    const ctx = new FakeContext2D();
    let metrics;
    assert.doesNotThrow(() => {
      metrics = drawFilmFinaleTitle(ctx, options);
    }, `${property} getter throws`);
    assert.equal(metrics.drawn, false);
    assert.equal(metrics.fontSize, 0);
    assert.equal(metrics.width, 0);
    assert.equal(metrics.truncated, false);
    assert.equal(typeof metrics.text, "string");
    assert.ok(metrics.align === "left" || metrics.align === "center");
    assert.equal(ctx.calls.length, 0, `no ctx touched when ${property} getter throws`);
  }

  const hostileTitle = {
    toString() {
      throw new Error("must not stringify a non-string title");
    },
  };
  const ctx = new FakeContext2D();
  let metrics;
  assert.doesNotThrow(() => {
    metrics = drawFilmFinaleTitle(ctx, { w: 1920, h: 1080, title: hostileTitle });
  });
  assertNotDrawn(metrics, { text: "", align: "left" });
  assert.equal(ctx.calls.length, 0);
});

test("空/全空白/非字符串标题：fillText 0 次、drawn:false、ctx 完全未被触碰", () => {
  const badTitles = ["", "   ", "\t\n\r", "\u00a0\u3000", null, 0, 123, true, false, {}, [], () => {}, Symbol("title")];
  for (const title of badTitles) {
    for (const portrait of [false, true]) {
      const options = { w: 1920, h: 1080, portrait, title };
      const ctx = new FakeContext2D();
      const before = ctx.snapshotState();
      let metrics;
      assert.doesNotThrow(() => {
        metrics = drawFilmFinaleTitle(ctx, options);
      });
      assertNotDrawn(metrics, { align: portrait ? "center" : "left" });
      assert.equal(metrics.text, "", "non-drawn non-string/blank titles return a consistent empty string");
      assert.equal(ctx.callsOf("fillText").length, 0);
      assert.equal(ctx.calls.length, 0);
      assert.deepEqual(ctx.snapshotState(), before);
    }
  }
  // title 未传或显式为 undefined 时使用默认标题（仍要求有效 w/h）。
  for (const options of [{ w: 1920, h: 1080 }, { w: 1920, h: 1080, title: undefined }]) {
    const ctx = new FakeContext2D();
    const metrics = drawFilmFinaleTitle(ctx, options);
    assertDrawn(ctx, options, metrics);
    assert.equal(metrics.text, DEFAULT_TITLE);
  }
});

test("冻结入参不被修改；调用方自定义 2D 状态在绘制后完整还原，save/restore 配对", () => {
  const options = Object.freeze({ w: 1920, h: 1080, portrait: false, title: "Frozen Wish", progress: 0.6 });
  const original = { ...options };
  const ctx = new FakeContext2D();
  Object.assign(ctx, {
    globalAlpha: 0.42,
    fillStyle: "#123456",
    strokeStyle: "#654321",
    lineWidth: 3,
    font: "italic 700 31px Georgia",
    textAlign: "right",
    textBaseline: "middle",
    letterSpacing: "2px",
    shadowBlur: 9.5,
    shadowColor: "rgba(1,2,3,0.4)",
    shadowOffsetX: 7,
    shadowOffsetY: -3,
    imageSmoothingEnabled: false,
    imageSmoothingQuality: "high",
  });
  const before = ctx.snapshotState();
  let metrics;
  assert.doesNotThrow(() => {
    metrics = drawFilmFinaleTitle(ctx, options);
  });
  assert.equal(metrics.drawn, true);
  assert.deepEqual({ ...options }, original, "frozen options values unchanged");
  assert.equal(Object.isFrozen(options), true);
  assert.deepEqual(ctx.snapshotState(), before, "globalAlpha/font/align/baseline/shadow/letterSpacing etc. restored");
  assert.equal(ctx.stack.length, 0);
  assert.equal(ctx.callsOf("save").length, 1);
  assert.equal(ctx.callsOf("restore").length, 1);

  const call = ctx.callsOf("fillText")[0];
  near(call.globalAlpha, 0.6, EPS, "title uses requested fade, not caller's previous alpha");
  assert.equal(call.font, '400 146px "Great Vibes", cursive');
  assert.equal(call.textAlign, "left");
  assert.equal(call.textBaseline, "alphabetic");
  assert.equal(call.fillStyle, TITLE_COLOR);
  assert.equal(call.shadowColor, GLOW_COLOR);
  assert.equal(call.shadowOffsetX, 0);
  assert.equal(call.shadowOffsetY, 0);
  assert.equal(call.letterSpacing, "2px", "module does not touch letterSpacing");
  assert.ok(call.stackDepth >= 1);
  for (const rect of ctx.callsOf("fillRect")) {
    assert.ok(rect.stackDepth >= 1, "scrim is drawn inside save/restore");
  }
});

test("可选压暗是渐进增强：无渐变/渐变抛错时仍只画标题并还原状态", () => {
  const options = { w: 1920, h: 1080, title: "星愿成真" };
  for (const mode of ["missing", "gradientThrows", "stopsThrow"]) {
    const ctx = new FakeContext2D();
    if (mode === "missing") {
      ctx.createLinearGradient = undefined;
      ctx.fillRect = undefined;
    } else if (mode === "gradientThrows") {
      ctx.createLinearGradient = () => {
        throw new Error("no gradient support");
      };
    } else {
      ctx.createLinearGradient = () => ({
        addColorStop() {
          throw new Error("no gradient stops support");
        },
      });
    }
    ctx.globalAlpha = 0.63;
    ctx.fillStyle = "#112233";
    ctx.font = "20px Georgia";
    const before = ctx.snapshotState();
    let metrics;
    assert.doesNotThrow(() => {
      metrics = drawFilmFinaleTitle(ctx, options);
    }, mode);
    assert.equal(metrics.drawn, true, mode);
    assert.equal(metrics.text, "星愿成真", mode);
    assert.equal(ctx.callsOf("fillText").length, 1, mode);
    assert.equal(ctx.callsOf("fillText")[0].text, "星愿成真", mode);
    assert.equal(ctx.callsOf("fillRect").length, 0, mode);
    assert.equal(ctx.stack.length, 0, mode);
    assert.equal(ctx.callsOf("save").length, 1, mode);
    assert.equal(ctx.callsOf("restore").length, 1, mode);
    assert.deepEqual(ctx.snapshotState(), before, `caller state restored in ${mode}`);
  }
});
