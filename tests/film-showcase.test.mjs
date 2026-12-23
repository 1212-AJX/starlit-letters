// Run with: node --test tests/film-showcase.test.mjs
//
// Pure Node tests for js/film-showcase.js: the module is a no-import, Canvas2D-only
// timeline + renderer. Rendering is exercised through FakeContext2D, a recording
// 2D context that tracks the affine matrix so we can verify real drawImage calls,
// full-source portrait/landscape layout, caption bounds and clean state restore.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as filmShowcase from "../js/film-showcase.js";

import {
  FILM_ENTRANCE_DURATION,
  FILM_GALAXY_DURATION,
  FILM_RETURN_DURATION,
  FILM_WISH_DURATION,
  FILM_NO_WISH_DURATION,
  FILM_FINALE_DURATION,
  FILM_FINALE_TILT_DURATION,
  FILM_FINALE_PULLBACK_NEAR,
  FILM_FINALE_PULLBACK_FAR,
  MAX_FILM_PHOTOS,
  SHOWCASE_CHAPTER,
  SHOWCASE_ENTER_RATIO,
  SHOWCASE_HOLD_RATIO,
  SHOWCASE_EXIT_RATIO,
  SHOWCASE_START_SCALE,
  createFilmSchedule,
  durationForPhotoCount,
  normalizePhotoCount,
  finaleCameraPullbackForCount,
  photoSlotForCount,
  filmBeatAt,
  isShowcaseTime,
  showcasePhotoIndex,
  showcaseVeilAlpha,
  photoShowcaseState,
  resolvePhotoAspect,
  getShowcaseLayout,
  drawShowcaseChrome,
  drawPhotoShowcase,
} from "../js/film-showcase.js";

const TAU = Math.PI * 2;
const EPS = 1e-9;
const near = (a, b, eps = 1e-9, msg = "") => assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${a} ≈ ${b} (±${eps})`);
const r6 = (v) => Math.round(v * 1e6) / 1e6;

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

// ─────────────────────────────────────────────────────────────────────────────
// Fake recording 2D context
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

class FakeImage {
  constructor(width, height, name = "img") {
    this.width = width;
    this.height = height;
    this.name = name;
  }
}

const COLOR_KEYS = ["globalAlpha", "fillStyle", "strokeStyle", "lineWidth", "font", "textAlign", "textBaseline", "letterSpacing", "imageSmoothingEnabled", "imageSmoothingQuality"];

class FakeContext2D {
  constructor(width, height) {
    this.kind = "fake-2d";
    this.width = width;
    this.height = height;
    this.calls = [];
    this.stack = [];
    this.matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    this.globalAlpha = 1;
    this.fillStyle = "#000000";
    this.strokeStyle = "#000000";
    this.lineWidth = 1;
    this.font = "10px sans-serif";
    this.textAlign = "start";
    this.textBaseline = "alphabetic";
    this.letterSpacing = "0px";
    this.imageSmoothingEnabled = true;
    this.imageSmoothingQuality = "low";
    this.path = [];
  }

  save() {
    const snap = { matrix: { ...this.matrix } };
    for (const k of COLOR_KEYS) snap[k] = this[k];
    this.stack.push(snap);
    this.calls.push({ type: "save" });
  }
  restore() {
    const snap = this.stack.pop();
    if (!snap) throw new Error("FakeContext2D.restore() without save()");
    this.matrix = { ...snap.matrix };
    for (const k of COLOR_KEYS) this[k] = snap[k];
    this.calls.push({ type: "restore" });
  }
  translate(x, y) {
    const m = this.matrix;
    m.e += m.a * x + m.c * y;
    m.f += m.b * x + m.d * y;
  }
  rotate(rad) {
    const m = this.matrix;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const a = m.a * c + m.c * s;
    const b = m.b * c + m.d * s;
    const cc = m.a * -s + m.c * c;
    const d = m.b * -s + m.d * c;
    m.a = a; m.b = b; m.c = cc; m.d = d;
  }
  scale(sx, sy) {
    const m = this.matrix;
    m.a *= sx; m.b *= sx; m.c *= sy; m.d *= sy;
  }
  createLinearGradient(x0, y0, x1, y1) {
    return new FakeGradient("linear", [x0, y0, x1, y1]);
  }
  createRadialGradient(x0, y0, r0, x1, y1, r1) {
    return new FakeGradient("radial", [x0, y0, r0, x1, y1, r1]);
  }
  fillRect(x, y, w, h) {
    this.calls.push({ type: "fillRect", x, y, w, h, matrix: { ...this.matrix }, fillStyle: this.fillStyle, globalAlpha: this.globalAlpha });
  }
  strokeRect(x, y, w, h) {
    this.calls.push({ type: "strokeRect", x, y, w, h, matrix: { ...this.matrix }, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, globalAlpha: this.globalAlpha });
  }
  beginPath() {
    this.path = [];
  }
  moveTo(x, y) {
    this.path.push({ op: "moveTo", x, y });
  }
  lineTo(x, y) {
    this.path.push({ op: "lineTo", x, y });
  }
  quadraticCurveTo(cx, cy, x, y) {
    this.path.push({ op: "quadraticCurveTo", cx, cy, x, y });
  }
  arc(x, y, r, a0, a1) {
    this.path.push({ op: "arc", x, y, r, a0, a1 });
  }
  closePath() {
    this.path.push({ op: "closePath" });
  }
  fill() {
    this.calls.push({ type: "fill", path: this.path.map((p) => ({ ...p })), matrix: { ...this.matrix }, fillStyle: this.fillStyle, globalAlpha: this.globalAlpha });
  }
  stroke() {
    this.calls.push({ type: "stroke", path: this.path.map((p) => ({ ...p })), matrix: { ...this.matrix }, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, globalAlpha: this.globalAlpha });
  }
  clip() {
    this.calls.push({ type: "clip", path: this.path.map((p) => ({ ...p })), matrix: { ...this.matrix } });
  }
  drawImage(source, ...args) {
    if (!source) throw new Error("drawImage called with empty source");
    this.calls.push({
      type: "drawImage",
      source,
      args,
      matrix: { ...this.matrix },
      globalAlpha: this.globalAlpha,
      imageSmoothingQuality: this.imageSmoothingQuality,
    });
  }
  fillText(text, x, y) {
    const width = this.measureText(String(text)).width;
    const fs = fontSizeOf(this.font);
    let left = x;
    if (this.textAlign === "center") left = x - width / 2;
    else if (this.textAlign === "right" || this.textAlign === "end") left = x - width;
    let top = y - fs;
    if (this.textBaseline === "middle") top = y - fs / 2;
    else if (this.textBaseline === "alphabetic") top = y - fs * 0.8;
    const matrix = { ...this.matrix };
    const call = {
      type: "fillText",
      text: String(text),
      x,
      y,
      width,
      fontSize: fs,
      font: this.font,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
      letterSpacing: this.letterSpacing,
      fillStyle: this.fillStyle,
      globalAlpha: this.globalAlpha,
      matrix,
    };
    Object.defineProperty(call, "bbox", { value: transformRect(matrix, left, top, width, fs), enumerable: false });
    Object.defineProperty(call, "localRect", { value: { left, top, width, height: fs }, enumerable: false });
    this.calls.push(call);
  }
  measureText(text) {
    return { width: estimateTextWidth(String(text), fontSizeOf(this.font)) };
  }
  transformPoint(x, y) {
    return transformPoint(this.matrix, x, y);
  }
  callsOf(type) {
    return this.calls.filter((c) => c.type === type);
  }
}

function fontSizeOf(font) {
  const m = /(\d+(?:\.\d+)?)px/.exec(font);
  return m ? Number(m[1]) : 10;
}

// Deliberately linear in font size (as real fonts approximately are) and conservative
// for CJK / capitals / spaces so the fake cannot silently under-measure a caption.
function estimateTextWidth(text, fontSize) {
  const wide = /[\u1100-\u115f\u2e80-\u9fff\u3040-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{1f300}-\u{1faff}]/u;
  let units = 0;
  for (const ch of Array.from(text)) {
    if (wide.test(ch)) units += 1;
    else if (/\s/.test(ch)) units += 0.3;
    else if (/[A-Z]/.test(ch)) units += 0.7;
    else if (/[ilI.,'’!|]/.test(ch)) units += 0.3;
    else units += 0.54;
  }
  return units * fontSize;
}

function transformPoint(m, x, y) {
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
}

function transformRect(m, x, y, w, h) {
  const pts = [transformPoint(m, x, y), transformPoint(m, x + w, y), transformPoint(m, x + w, y + h), transformPoint(m, x, y + h)];
  return {
    points: pts,
    left: Math.min(...pts.map((p) => p.x)),
    right: Math.max(...pts.map((p) => p.x)),
    top: Math.min(...pts.map((p) => p.y)),
    bottom: Math.max(...pts.map((p) => p.y)),
    center: { x: (pts[0].x + pts[2].x) / 2, y: (pts[0].y + pts[2].y) / 2 },
  };
}

function drawImageRect(call) {
  assert.equal(call.args.length, 4, "drawImage must receive (source, dx, dy, dw, dh)");
  const [dx, dy, dw, dh] = call.args;
  return transformRect(call.matrix, dx, dy, dw, dh);
}

function rotationsFrom(m) {
  return Math.atan2(m.b, m.a);
}

function scaleFrom(m) {
  return Math.hypot(m.a, m.b);
}

const SOURCE_WIDTH = 1600;
const SOURCE_HEIGHT = 1000;
const PHOTOS = Array.from({ length: MAX_FILM_PHOTOS }, (_, i) => ({
  source: new FakeImage(SOURCE_WIDTH, SOURCE_HEIGHT, `photo-${i}`),
  caption: `第 ${i + 1} 张回忆`,
  date: `2026 · 12 · ${String((i % 28) + 1).padStart(2, "0")}`,
}));

// ─────────────────────────────────────────────────────────────────────────────
// 1. Module surface / purity
// ─────────────────────────────────────────────────────────────────────────────

test("exports: v1.8.1 timeline constants, showcase ratios and API surface", () => {
  assert.equal(FILM_ENTRANCE_DURATION, 8.4);
  assert.equal(FILM_GALAXY_DURATION, 3.6);
  assert.equal(FILM_RETURN_DURATION, 1.7);
  assert.equal(FILM_WISH_DURATION, 2.35);
  assert.equal(FILM_NO_WISH_DURATION, 1.0);
  assert.equal(FILM_FINALE_DURATION, 5.4);
  assert.equal(FILM_FINALE_TILT_DURATION, 2.1);
  assert.equal(FILM_FINALE_PULLBACK_NEAR, 1.23);
  assert.equal(FILM_FINALE_PULLBACK_FAR, 1.25);
  assert.equal(MAX_FILM_PHOTOS, 16);
  assert.equal(PHOTOS.length, MAX_FILM_PHOTOS, "photo fixture follows the exported 16-photo cap");
  assert.equal(SHOWCASE_CHAPTER, "II. 把此刻，翻到眼前");
  assert.equal(SHOWCASE_ENTER_RATIO, 0.2);
  assert.equal(SHOWCASE_HOLD_RATIO, 0.58);
  assert.equal(SHOWCASE_EXIT_RATIO, 0.22);
  assert.equal(SHOWCASE_ENTER_RATIO + SHOWCASE_HOLD_RATIO + SHOWCASE_EXIT_RATIO, 1);
  assert.ok(SHOWCASE_START_SCALE > 0 && SHOWCASE_START_SCALE < 0.2);
  assert.equal(typeof finaleCameraPullbackForCount, "function");
  assert.equal(finaleCameraPullbackForCount(), FILM_FINALE_PULLBACK_NEAR, "default 0 photos keeps the 1.23x preview pullback");
  for (const fn of [createFilmSchedule, durationForPhotoCount, normalizePhotoCount, finaleCameraPullbackForCount, photoSlotForCount, filmBeatAt, isShowcaseTime, showcasePhotoIndex, showcaseVeilAlpha, photoShowcaseState, resolvePhotoAspect, getShowcaseLayout, drawShowcaseChrome, drawPhotoShowcase]) {
    assert.equal(typeof fn, "function");
    assert.equal(typeof filmShowcase[fn.name], "function", `${fn.name} is exported by name`);
  }
  for (const removed of ["filmClock", "FILM_BASE_DURATION", "FILM_OPENING_DURATION", "FILM_FINALE_CAMERA_PULLBACK"]) {
    assert.equal(removed in filmShowcase, false, `${removed} must not be exported anymore`);
  }
});

test("legacy timeline symbols are fully removed from source and exports (no alias, no fake-compatible clock)", () => {
  const src = readFileSync(new URL("../js/film-showcase.js", import.meta.url), "utf8");
  for (const legacy of [/\bfilmClock\b/, /\bFILM_BASE_DURATION\b/, /\bFILM_OPENING_DURATION\b/, /\bLEGACY_[A-Z_]+\b/, /\bopeningDuration\b/, /\blegacyStart\b/, /\blegacyEnd\b/, /\bbaseDuration\b/, /["']opening["']/, /export\s+\{[^}]*\}\s+from\b/]) {
    assert.equal(legacy.test(src), false, `source must not contain ${legacy}`);
  }
  assert.deepEqual(Object.keys(filmShowcase).sort(), [
    "FILM_ENTRANCE_DURATION", "FILM_FINALE_DURATION", "FILM_FINALE_PULLBACK_FAR",
    "FILM_FINALE_PULLBACK_NEAR", "FILM_FINALE_TILT_DURATION", "FILM_GALAXY_DURATION",
    "FILM_NO_WISH_DURATION", "FILM_RETURN_DURATION", "FILM_WISH_DURATION", "MAX_FILM_PHOTOS",
    "SHOWCASE_CHAPTER", "SHOWCASE_ENTER_RATIO", "SHOWCASE_EXIT_RATIO", "SHOWCASE_HOLD_RATIO",
    "SHOWCASE_START_SCALE", "createFilmSchedule", "drawPhotoShowcase", "drawShowcaseChrome",
    "durationForPhotoCount", "filmBeatAt", "finaleCameraPullbackForCount", "getShowcaseLayout",
    "isShowcaseTime", "normalizePhotoCount", "photoShowcaseState", "photoSlotForCount",
    "resolvePhotoAspect", "showcasePhotoIndex", "showcaseVeilAlpha",
  ].sort(), "export surface is exactly the new contract");
});

test("module is dependency-free and deterministic: no imports, DOM/network globals or nondeterministic APIs", () => {
  const src = readFileSync(new URL("../js/film-showcase.js", import.meta.url), "utf8");
  assert.equal(/^\s*import\s/m.test(src), false, "no static imports");
  assert.equal(/^\s*export\s+\{[^}]*\}\s+from\s/m.test(src), false, "no re-exports");
  for (const forbidden of [/\bdocument\b/, /\bwindow\b/, /\bTHREE\b/, /\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bperformance\.now\b/, /\bDate\.now\b/, /\bnew Date\b/, /\bMath\.random\b/, /\bsetTimeout\b/, /\brequestAnimationFrame\b/, /\blocalStorage\b/, /\bcreateElement\b/, /getContext\s*\(/]) {
    assert.equal(forbidden.test(src), false, `module must not use ${forbidden}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Schedule
// ─────────────────────────────────────────────────────────────────────────────

test("normalizePhotoCount / photoSlotForCount: 16-photo cap, exact slot table and monotonic pace", () => {
  for (const [input, expected] of [
    [0, 0], [1, 1], [3, 3], [10, 10], [14, 14], [15, 15], [16, 16],
    [16.99, 16], [17, 16], [24, 16], [25, 16], [30, 16], [100, 16], [999, 16], [Infinity, 16],
    [2.99, 2], [15.9, 15], ["7", 7], ["18", 16], [-1, 0], [-Infinity, 0], [NaN, 0], [undefined, 0], [null, 0], ["nope", 0],
  ]) {
    assert.equal(normalizePhotoCount(input), expected, `normalizePhotoCount(${String(input)})`);
  }
  assert.equal(MAX_FILM_PHOTOS, 16);
  assert.equal(photoSlotForCount(0), 0);
  // round3(1.365 + 0.62 * exp(-n / 16)) — counts above 16 clamp to the 16-photo slot (1.593s)
  assert.deepEqual([1, 3, 10, 12, 14, 15, 16].map((n) => photoSlotForCount(n)), [1.947, 1.879, 1.697, 1.658, 1.623, 1.608, 1.593]);
  for (const over of [17, 24, 30, 100, Infinity]) {
    assert.equal(photoSlotForCount(over), 1.593, `photoSlotForCount(${String(over)}) clamps to the 16-photo slot`);
  }
  assert.equal(photoSlotForCount(15.9), 1.608, "fractional counts floor before selecting the slot");
  assert.equal(photoSlotForCount(16.99), 1.593, "fractional counts above 15 floor and clamp to 16");
  assert.equal(photoSlotForCount(-4), 0);
  assert.equal(photoSlotForCount(NaN), 0);
  let previousSlot = Infinity;
  const previousDuration = { true: 0, false: 0 };
  for (let n = 1; n <= 16; n++) {
    const s = createFilmSchedule(n);
    const slot = photoSlotForCount(n);
    assert.equal(slot, Math.round((1.365 + 0.62 * Math.exp(-n / 16)) * 1e3) / 1e3, `slot formula n=${n}`);
    assert.equal(s.slot, slot);
    assert.equal(s.showcaseStart, 8.4);
    assert.equal(s.showcaseEnd, r6(8.4 + n * slot));
    assert.equal(s.totalDuration, durationForPhotoCount(n));
    assert.equal(photoSlotForCount(n + 100), photoSlotForCount(16), "counts above 16 clamp to the 16-photo slot");
    near(s.totalDuration, 8.4 + n * slot + 3.6 + 1.7 + 2.35 + 5.4, 1e-6);
    assert.ok(slot >= 1.5, `n=${n} slot=${slot} stays relaxed (>= 1.5s)`);
    assert.ok(slot <= 1.95, `n=${n} slot=${slot} should not drag`);
    assert.ok(slot <= previousSlot, "slot shrinks (or stays) as photos are added");
    for (const hasWish of [true, false]) {
      const d = durationForPhotoCount(n, { hasWish });
      assert.equal(d, createFilmSchedule(n, { hasWish }).totalDuration, `n=${n} hasWish=${hasWish} schedule/duration agree`);
      assert.ok(d > previousDuration[hasWish], "total duration strictly grows with photo count");
      previousDuration[hasWish] = d;
    }
    previousSlot = slot;
  }
});

test("durationForPhotoCount: exact round6 totals for hasWish true/false across 0/1/3/10/12/14/15/16", () => {
  const expected = [
    [0, 21.45, 20.1],
    [1, 23.397, 22.047],
    [3, 27.087, 25.737],
    [10, 38.42, 37.07],
    [12, 41.346, 39.996],
    [14, 44.172, 42.822],
    [15, 45.57, 44.22],
    [16, 46.938, 45.588],
  ];
  for (const [n, wish, noWish] of expected) {
    assert.equal(durationForPhotoCount(n), wish, `n=${n} default hasWish`);
    assert.equal(durationForPhotoCount(n, { hasWish: true }), wish, `n=${n} hasWish:true`);
    assert.equal(durationForPhotoCount(n, { hasWish: false }), noWish, `n=${n} hasWish:false`);
    assert.equal(createFilmSchedule(n).totalDuration, wish, `n=${n} schedule default`);
    assert.equal(createFilmSchedule(n, { hasWish: true }).totalDuration, wish);
    assert.equal(createFilmSchedule(n, { hasWish: false }).totalDuration, noWish);
    assert.equal(r6(wish - noWish), 1.35, "no-wish film is exactly 1.35s shorter");
    assert.equal(wish, r6(8.4 + n * photoSlotForCount(n) + 3.6 + 1.7 + 2.35 + 5.4), `n=${n} composed from the approved beats`);
    assert.equal(noWish, r6(8.4 + n * photoSlotForCount(n) + 3.6 + 1.7 + 1.0 + 5.4), `n=${n} no-wish composed`);
  }
  // counts clamp like everywhere else in the module: 17/24/30/100/Infinity all behave exactly like 16
  for (const over of [17, 24, 30, 100, Infinity]) {
    assert.equal(durationForPhotoCount(over), 46.938, `durationForPhotoCount(${String(over)}) uses the 16-photo wish total`);
    assert.equal(durationForPhotoCount(over, { hasWish: false }), 45.588, `durationForPhotoCount(${String(over)}, no wish) uses the 16-photo total`);
    assert.equal(durationForPhotoCount(over), durationForPhotoCount(16), `durationForPhotoCount(${String(over)}) equals 16 photos`);
    assert.equal(durationForPhotoCount(over, { hasWish: false }), durationForPhotoCount(16, { hasWish: false }));
  }
  assert.equal(durationForPhotoCount(15.9), 45.57, "fractional counts floor to 15 photos");
  assert.equal(durationForPhotoCount(16.99), 46.938, "fractional counts above 15 floor and clamp to 16 photos");
  assert.equal(durationForPhotoCount(-3), 21.45);
  assert.equal(durationForPhotoCount(-Infinity), 21.45);
  assert.equal(durationForPhotoCount(NaN), 21.45);
  // hasWish semantics: only strict false disables the wish beat; non-boolean options degrade safely
  for (const [opts, wish] of [
    [undefined, true], [{}, true], [{ hasWish: true }, true], [{ hasWish: false }, false],
    [{ hasWish: 0 }, true], [{ hasWish: null }, true], [{ hasWish: "false" }, true],
    [{ hasWish: undefined }, true], [{ hasWish: NaN }, true], [null, true], ["nope", true],
  ]) {
    const s = createFilmSchedule(4, opts);
    assert.equal(s.hasWish, wish, `options=${JSON.stringify(opts)}`);
    assert.equal(s.wishDuration, wish ? 2.35 : 1.0);
    assert.equal(s.galaxyDuration, 3.6);
    assert.equal(s.finaleDuration, 5.4);
    assert.equal(s.totalDuration, durationForPhotoCount(4, opts), `schedule matches durationForPhotoCount for options=${JSON.stringify(opts)}`);
  }
});

test("photo cap 16: schedule fields, phases, items and beats clamp 17/24/30/100/Infinity to 16 photos", () => {
  const base = createFilmSchedule(16);
  const baseNoWish = createFilmSchedule(16, { hasWish: false });
  for (const over of [17, 24, 30, 100, Infinity]) {
    for (const hasWish of [true, false]) {
      const s = createFilmSchedule(over, { hasWish });
      const expected = hasWish ? base : baseNoWish;
      assert.deepEqual(s, expected, `createFilmSchedule(${String(over)}, hasWish=${hasWish}) equals the 16-photo schedule`);
      assert.equal(s.count, 16);
      assert.equal(s.photoCount, 16);
      assert.equal(s.slot, 1.593);
      assert.equal(s.items.length, 16);
      assert.equal(s.showcaseEnd, 33.888, "showcase spans 8.4 + 16 * 1.593");
      assert.equal(s.totalDuration, hasWish ? 46.938 : 45.588);
      assert.equal(s.tailDuration, hasWish ? 13.05 : 11.7);
      assert.equal(s.items[15].index, 15);
      assert.equal(s.items[15].end, s.showcaseEnd);
      assert.equal(filmBeatAt(s, s.items[15].start), "showcase");
      assert.equal(filmBeatAt(s, s.showcaseEnd), "galaxy");
      assert.equal(filmBeatAt(s, s.finaleEnd), "ended");
    }
    assert.equal(normalizePhotoCount(over), 16);
    assert.equal(photoSlotForCount(over), base.slot);
    assert.equal(durationForPhotoCount(over), base.totalDuration);
    assert.equal(durationForPhotoCount(over, { hasWish: false }), baseNoWish.totalDuration);
    // Even with a custom slot, clamped counts still produce exactly 16 items.
    const custom = createFilmSchedule(over, { slot: 2 });
    assert.equal(custom.count, 16);
    assert.equal(custom.items.length, 16);
    assert.equal(custom.showcaseEnd, r6(8.4 + 16 * 2));
    assert.equal(custom.items[15].end, custom.showcaseEnd);
    assert.equal(custom.totalDuration, r6(8.4 + 16 * 2 + 3.6 + 1.7 + 2.35 + 5.4));
    assert.equal(custom.items[15].start, r6(8.4 + 15 * 2));
  }
  assert.equal(base.showcaseEnd, 33.888);
  assert.equal(base.totalDuration, 46.938);
  assert.equal(baseNoWish.totalDuration, 45.588);
});

test("finaleCameraPullbackForCount: 1.23x through 14 photos, 1.25x for 15–16 and larger clamped counts, safe and pure", () => {
  assert.equal(FILM_FINALE_PULLBACK_NEAR, 1.23);
  assert.equal(FILM_FINALE_PULLBACK_FAR, 1.25);
  for (const n of [0, 1, 10, 12, 14, 2.9, 14.99, -1, -16, -Infinity, NaN, undefined, null, "nope", {}, []]) {
    assert.equal(finaleCameraPullbackForCount(n), 1.23, `pullback for ${String(n)} stays at 1.23x`);
  }
  assert.equal(finaleCameraPullbackForCount(), 1.23, "omitted argument defaults to 0 photos");
  for (const n of [15, 16, 17, 24, 30, 100, Infinity, 15.9, 16.99, 24.5, "15"]) {
    assert.equal(finaleCameraPullbackForCount(n), 1.25, `pullback for ${String(n)} steps out to 1.25x`);
  }
  for (let n = 0; n <= 24; n++) {
    const expected = n >= 15 ? FILM_FINALE_PULLBACK_FAR : FILM_FINALE_PULLBACK_NEAR;
    assert.equal(finaleCameraPullbackForCount(n), expected, `n=${n} threshold`);
    assert.equal(finaleCameraPullbackForCount(n), normalizePhotoCount(n) >= 15 ? 1.25 : 1.23, `n=${n} uses normalizePhotoCount`);
  }
  // Input is never modified (a frozen object with numeric coercion is accepted and left untouched).
  const boxed = Object.freeze({ count: 15, valueOf: () => 15 });
  assert.equal(finaleCameraPullbackForCount(boxed), 1.25);
  assert.equal(boxed.count, 15);
  assert.equal(Object.isFrozen(boxed), true);
  const boxedLow = Object.freeze({ count: 14, valueOf: () => 14 });
  assert.equal(finaleCameraPullbackForCount(boxedLow), 1.23);
  assert.equal(boxedLow.count, 14);
  const scalar = 16;
  assert.equal(finaleCameraPullbackForCount(scalar), 1.25);
  assert.equal(scalar, 16);
});

test("v1.8.1 finale contract: 5.4s finale, 2.1s tilt and two-tier pullback shift only the finale by +1.8s", () => {
  assert.equal(FILM_FINALE_DURATION, 5.4);
  assert.equal(FILM_FINALE_TILT_DURATION, 2.1);
  assert.equal(FILM_FINALE_PULLBACK_NEAR, 1.23);
  assert.equal(FILM_FINALE_PULLBACK_FAR, 1.25);
  assert.equal(FILM_GALAXY_DURATION, 3.6);
  assert.ok(FILM_FINALE_TILT_DURATION > 0 && FILM_FINALE_TILT_DURATION < FILM_FINALE_DURATION, "the camera tilt finishes within the finale");
  assert.ok(Number.isFinite(FILM_FINALE_PULLBACK_NEAR) && FILM_FINALE_PULLBACK_NEAR > 1, "the near pullback keeps the full photo ring visible");
  assert.ok(Number.isFinite(FILM_FINALE_PULLBACK_FAR) && FILM_FINALE_PULLBACK_FAR > FILM_FINALE_PULLBACK_NEAR, "the far pullback steps out slightly for 15–16 photos");

  const expected = [
    [0, 21.45, 20.1],
    [1, 23.397, 22.047],
    [3, 27.087, 25.737],
    [10, 38.42, 37.07],
    [12, 41.346, 39.996],
    [14, 44.172, 42.822],
    [15, 45.57, 44.22],
    [16, 46.938, 45.588],
  ];
  for (const [n, wishTotal, noWishTotal] of expected) {
    for (const [hasWish, expectedTotal] of [[true, wishTotal], [false, noWishTotal]]) {
      const s = createFilmSchedule(n, { hasWish });
      const wishDuration = hasWish ? 2.35 : 1.0;
      const approvedFinaleStart = r6(8.4 + n * s.slot + 3.6 + 1.7 + wishDuration);
      assert.equal(s.galaxyDuration, 3.6, `n=${n} hasWish=${hasWish}: galaxy beat stays 3.6s`);
      assert.equal(s.returnDuration, 1.7);
      assert.equal(s.wishDuration, wishDuration);
      assert.equal(s.finaleStart, approvedFinaleStart, `n=${n} hasWish=${hasWish}: finale start is unchanged from the approved preview timeline`);
      assert.equal(s.finaleDuration, FILM_FINALE_DURATION);
      assert.equal(s.finaleDuration, 5.4);
      assert.equal(finaleCameraPullbackForCount(n), n >= 15 ? FILM_FINALE_PULLBACK_FAR : FILM_FINALE_PULLBACK_NEAR, `n=${n}: finale pullback tier`);
      assert.equal(s.finaleEnd, r6(approvedFinaleStart + 5.4));
      assert.equal(s.finaleEnd, expectedTotal);
      assert.equal(s.totalDuration, expectedTotal);
      assert.equal(r6(s.finaleEnd - s.finaleStart), 5.4);
      const previousTotal = r6(8.4 + n * s.slot + 3.6 + 1.7 + wishDuration + 3.6);
      assert.equal(r6(s.totalDuration - previousTotal), 1.8, `n=${n} hasWish=${hasWish}: only the finale extension moves total by +1.8s`);
      assert.equal(r6(s.finaleEnd - previousTotal), 1.8, `n=${n} hasWish=${hasWish}: finale endpoint extends by +1.8s from the old 3.6s finale`);
      assert.equal(r6(s.finaleEnd - s.finaleStart), r6(3.6 + 1.8));
      assert.deepEqual(s.phases.find((p) => p.id === "finale"), {
        id: "finale",
        start: s.finaleStart,
        end: s.finaleEnd,
        duration: 5.4,
        sceneMode: "galaxy",
      });
      assert.equal(s.phases.find((p) => p.id === "galaxy").duration, 3.6);
    }
  }
});

test("v1.8.1 schedule durations follow the approved rhythm: 3 ≈ 27.1s, 10 ≈ 38.4s, 16 ≈ 46.9s", () => {
  const s3 = createFilmSchedule(3);
  const s10 = createFilmSchedule(10);
  const s16 = createFilmSchedule(16);
  assert.equal(s3.totalDuration, 27.087);
  assert.equal(s10.totalDuration, 38.42);
  assert.equal(s16.totalDuration, 46.938);
  assert.ok(s3.totalDuration >= 27 && s3.totalDuration <= 28, `3 photos → ${s3.totalDuration}s`);
  assert.ok(s10.totalDuration >= 38 && s10.totalDuration <= 39, `10 photos → ${s10.totalDuration}s`);
  assert.ok(s16.totalDuration >= 46 && s16.totalDuration <= 47, `16 photos → ${s16.totalDuration}s`);
  assert.ok(s16.slot >= 1.5, `16 photos slot ${s16.slot}s`);
  assert.ok(s10.slot > s16.slot, "rhythm accelerates slightly for larger albums");
  assert.ok(s3.slot > s10.slot, "rhythm accelerates slightly for larger albums");
  assert.ok(s16.totalDuration > s10.totalDuration * 1.2, "16 photos are not squeezed into a 10-photo duration");
  assert.ok(s10.totalDuration > s3.totalDuration, "more photos always mean a longer film");
  for (const hasWish of [true, false]) {
    assert.ok(createFilmSchedule(3, { hasWish }).totalDuration < createFilmSchedule(10, { hasWish }).totalDuration);
    assert.ok(createFilmSchedule(10, { hasWish }).totalDuration < createFilmSchedule(16, { hasWish }).totalDuration);
    assert.equal(r6(createFilmSchedule(16, { hasWish }).totalDuration - createFilmSchedule(10, { hasWish }).totalDuration), 8.518);
  }
});

test("0 photos: 8.4s full entrance → galaxy → return → wish → finale; no showcase phase, items, pose or ctx side effects", () => {
  const s = createFilmSchedule(0);
  assert.equal(s.photoCount, 0);
  assert.equal(s.count, 0);
  assert.equal(s.slot, 0);
  assert.equal(s.hasWish, true);
  assert.equal(s.entranceStart, 0);
  assert.equal(s.entranceEnd, 8.4);
  assert.equal(s.entranceDuration, 8.4);
  assert.equal(s.showcaseStart, 8.4);
  assert.equal(s.showcaseStart, s.entranceEnd);
  assert.equal(s.showcaseEnd, 8.4);
  assert.equal(s.showcaseDuration, 0);
  assert.equal(s.galaxyStart, 8.4);
  assert.equal(s.galaxyEnd, 12);
  assert.equal(s.galaxyDuration, 3.6);
  assert.equal(s.returnStart, 12);
  assert.equal(s.returnEnd, 13.7);
  assert.equal(s.returnDuration, 1.7);
  assert.equal(s.wishStart, 13.7);
  assert.equal(s.wishEnd, 16.05);
  assert.equal(s.wishDuration, 2.35);
  assert.equal(s.finaleStart, 16.05);
  assert.equal(s.finaleEnd, 21.45);
  assert.equal(s.finaleDuration, 5.4);
  assert.equal(s.totalDuration, 21.45);
  assert.equal(s.totalDuration, durationForPhotoCount(0));
  assert.equal(s.tailDuration, 13.05);
  assert.equal(s.tailDuration, r6(s.totalDuration - s.showcaseEnd));
  assert.equal(s.enterRatio, 0.2);
  assert.equal(s.holdRatio, 0.58);
  assert.equal(s.exitRatio, 0.22);
  assert.equal(s.items.length, 0);
  assert.deepEqual(s.items, []);
  assert.deepEqual(s.phases.map((p) => [p.id, p.start, p.end, p.duration, p.sceneMode]), [
    ["entrance", 0, 8.4, 8.4, "tree"],
    ["galaxy", 8.4, 12, 3.6, "galaxy"],
    ["return", 12, 13.7, 1.7, "tree"],
    ["wish", 13.7, 16.05, 2.35, "tree"],
    ["finale", 16.05, 21.45, 5.4, "galaxy"],
  ]);
  assert.equal(s.phases.some((p) => p.id === "showcase"), false, "no zero-length showcase phase");
  for (const t of [-1, 0, 1, 8.3999, 8.4, 8.5, 12, 13.7, 16.05, 19.65, 21.449, 21.45, 25, NaN]) {
    assert.equal(isShowcaseTime(s, t), false, `isShowcaseTime t=${t}`);
    assert.equal(showcasePhotoIndex(s, t), -1, `showcasePhotoIndex t=${t}`);
    assert.equal(showcaseVeilAlpha(s, t), 0, `showcaseVeilAlpha t=${t}`);
  }
  for (const t of [0, 1.5, 8.4, 10]) {
    const pose = photoShowcaseState(s, t, 0);
    assert.equal(pose.index, -1);
    assert.equal(pose.opacity, 0);
    assert.equal(pose.phase, "idle");
  }
  assert.equal(filmBeatAt(s, -0.001), "entrance");
  assert.equal(filmBeatAt(s, 0), "entrance");
  assert.equal(filmBeatAt(s, 8.399999), "entrance");
  assert.equal(filmBeatAt(s, 8.4), "galaxy");
  assert.equal(filmBeatAt(s, 11.999999), "galaxy");
  assert.equal(filmBeatAt(s, 12), "return");
  assert.equal(filmBeatAt(s, 13.699999), "return");
  assert.equal(filmBeatAt(s, 13.7), "wish");
  assert.equal(filmBeatAt(s, 16.049999), "wish");
  assert.equal(filmBeatAt(s, 16.05), "finale");
  assert.equal(filmBeatAt(s, 19.65), "finale", "the old 3.6s finale end now sits inside the extended 5.4s finale");
  assert.equal(filmBeatAt(s, 21.449999), "finale");
  assert.equal(filmBeatAt(s, 21.45), "ended");
  assert.equal(filmBeatAt(s, 1e9), "ended");
  // no wish: only the wish beat shortens (2.35 → 1.0); total 20.1
  const nw = createFilmSchedule(0, { hasWish: false });
  assert.equal(nw.hasWish, false);
  assert.equal(nw.wishDuration, 1.0);
  assert.equal(nw.wishStart, 13.7);
  assert.equal(nw.wishEnd, 14.7);
  assert.equal(nw.finaleStart, 14.7);
  assert.equal(nw.finaleDuration, 5.4);
  assert.equal(nw.finaleEnd, 20.1);
  assert.equal(nw.totalDuration, 20.1);
  assert.equal(nw.totalDuration, durationForPhotoCount(0, { hasWish: false }));
  assert.equal(nw.tailDuration, 11.7);
  assert.deepEqual(nw.phases.map((p) => [p.id, p.start, p.end, p.duration]), [
    ["entrance", 0, 8.4, 8.4],
    ["galaxy", 8.4, 12, 3.6],
    ["return", 12, 13.7, 1.7],
    ["wish", 13.7, 14.7, 1.0],
    ["finale", 14.7, 20.1, 5.4],
  ]);
  assert.equal(filmBeatAt(nw, 14.699999), "wish");
  assert.equal(filmBeatAt(nw, 14.7), "finale");
  assert.equal(filmBeatAt(nw, 18.3), "finale", "the old no-wish 3.6s finale end is now inside the extended finale");
  assert.equal(filmBeatAt(nw, 20.099999), "finale");
  assert.equal(filmBeatAt(nw, 20.1), "ended");
  const ctx = new FakeContext2D(1920, 1080);
  for (const t of [0, 3, 8.4, 12, 16, 19.65, 21.45, 25]) {
    const res = drawPhotoShowcase(ctx, { elapsed: t, schedule: s, photos: [], w: 1920, h: 1080 });
    assert.equal(res.drawn, false, `t=${t}`);
  }
  assert.equal(ctx.calls.length, 0);
});

test("schedule integrity for 1/3/10/16 photos: six contiguous phases, fixed tail beats and seamless items", () => {
  const SCHEDULE_NUMERIC_KEYS = ["photoCount", "count", "slot", "entranceStart", "entranceEnd", "entranceDuration", "showcaseStart", "showcaseEnd", "showcaseDuration", "galaxyStart", "galaxyEnd", "galaxyDuration", "returnStart", "returnEnd", "returnDuration", "wishStart", "wishEnd", "wishDuration", "finaleStart", "finaleEnd", "finaleDuration", "totalDuration", "tailDuration", "enterRatio", "holdRatio", "exitRatio"];
  for (const n of [1, 3, 10, 16]) {
    const s = createFilmSchedule(n);
    assert.equal(s.count, n);
    assert.equal(s.photoCount, n);
    assert.equal(s.hasWish, true);
    assert.equal(s.items.length, n);
    for (const key of SCHEDULE_NUMERIC_KEYS) assert.ok(Number.isFinite(s[key]), `schedule.${key} finite (n=${n})`);
    // fixed beats: full 8.4s entrance, then the fixed 3.6 / 1.7 / 2.35 / 5.4 tail
    assert.equal(s.entranceStart, 0);
    assert.equal(s.entranceEnd, 8.4);
    assert.equal(s.entranceDuration, 8.4);
    assert.equal(s.showcaseStart, 8.4);
    assert.equal(s.showcaseStart, s.entranceEnd);
    assert.equal(s.showcaseEnd, r6(8.4 + n * s.slot));
    assert.equal(s.showcaseDuration, r6(s.showcaseEnd - s.showcaseStart));
    assert.equal(s.galaxyStart, s.showcaseEnd);
    assert.equal(s.galaxyEnd, r6(s.galaxyStart + 3.6));
    assert.equal(s.galaxyDuration, 3.6);
    assert.equal(s.returnStart, s.galaxyEnd);
    assert.equal(s.returnEnd, r6(s.returnStart + 1.7));
    assert.equal(s.returnDuration, 1.7);
    assert.equal(s.wishStart, s.returnEnd);
    assert.equal(s.wishEnd, r6(s.wishStart + 2.35));
    assert.equal(s.wishDuration, 2.35);
    assert.equal(s.finaleStart, s.wishEnd);
    assert.equal(s.finaleEnd, r6(s.finaleStart + 5.4));
    assert.equal(s.finaleDuration, 5.4);
    assert.equal(s.totalDuration, s.finaleEnd);
    assert.equal(s.totalDuration, durationForPhotoCount(n));
    assert.equal(s.totalDuration, r6(8.4 + n * s.slot + 3.6 + 1.7 + 2.35 + 5.4));
    assert.equal(s.tailDuration, r6(s.totalDuration - s.showcaseEnd));
    assert.equal(s.tailDuration, 13.05);
    near(s.showcaseEnd, s.showcaseStart + n * s.slot, 1e-9);
    assert.equal(s.enterRatio, 0.2);
    assert.equal(s.holdRatio, 0.58);
    assert.equal(s.exitRatio, 0.22);
    assert.equal(s.enterRatio + s.holdRatio + s.exitRatio, 1);

    // phases: entrance → showcase → galaxy → return → wish → finale, contiguous from 0 to totalDuration
    assert.deepEqual(s.phases.map((p) => p.id), ["entrance", "showcase", "galaxy", "return", "wish", "finale"]);
    assert.deepEqual(s.phases.map((p) => p.sceneMode), ["tree", "tree", "galaxy", "tree", "tree", "galaxy"]);
    assert.equal(s.phases[0].start, 0);
    assert.equal(s.phases[0].end, 8.4);
    assert.equal(s.phases[s.phases.length - 1].end, s.totalDuration);
    for (let i = 0; i < s.phases.length; i++) {
      const p = s.phases[i];
      assert.ok(p.end > p.start, `${p.id} positive duration`);
      assert.equal(p.duration, r6(p.end - p.start), `${p.id} duration = end - start`);
      near(p.duration, p.end - p.start, 1e-12);
      if (i > 0) assert.equal(p.start, s.phases[i - 1].end, "phases touch without gap/overlap");
      for (const key of ["start", "end", "duration"]) assert.ok(Number.isFinite(p[key]), `phase ${p.id}.${key} finite`);
      for (const key of ["id", "start", "end", "duration", "sceneMode"]) assert.equal(key in p, true, `phase ${p.id} has ${key}`);
    }
    const byId = Object.fromEntries(s.phases.map((p) => [p.id, p]));
    for (const id of ["entrance", "showcase", "galaxy", "return", "wish", "finale"]) {
      assert.equal(byId[id].start, s[`${id}Start`], `${id}.start mirrors schedule.${id}Start`);
      assert.equal(byId[id].end, s[`${id}End`], `${id}.end mirrors schedule.${id}End`);
      assert.equal(byId[id].duration, s[`${id}Duration`], `${id}.duration mirrors schedule.${id}Duration`);
    }
    near(byId.entrance.duration, 8.4, 1e-9);
    near(byId.galaxy.duration, 3.6, 1e-9);
    near(byId.return.duration, 1.7, 1e-9);
    near(byId.wish.duration, 2.35, 1e-9);
    near(byId.finale.duration, 5.4, 1e-9);
    assert.equal(byId.entrance.sceneMode, "tree");
    assert.equal(byId.showcase.sceneMode, "tree");
    assert.equal(byId.galaxy.sceneMode, "galaxy");
    assert.equal(byId.return.sceneMode, "tree");
    assert.equal(byId.wish.sceneMode, "tree");
    assert.equal(byId.finale.sceneMode, "galaxy");

    // items: contiguous, exactly inside the showcase, last end === showcaseEnd
    assert.equal(s.items[0].start, s.showcaseStart);
    assert.equal(s.items[n - 1].end, s.showcaseEnd, "last photo ends exactly at showcaseEnd");
    let previousEnd = s.showcaseStart;
    for (let i = 0; i < n; i++) {
      const it = s.items[i];
      assert.equal(it.index, i);
      assert.equal(it.start, previousEnd, "item starts exactly where the previous one ended");
      assert.ok(it.end > it.start);
      assert.ok(it.start >= s.showcaseStart && it.end <= s.showcaseEnd, "item stays inside the showcase window");
      near(it.span, it.end - it.start, 1e-12);
      near(it.end - it.start, s.slot, 1e-3);
      assert.equal(it.enterRatio, 0.2);
      assert.equal(it.holdRatio, 0.58);
      assert.equal(it.exitRatio, 0.22);
      near(it.enterDuration, it.span * 0.2, 1e-12);
      near(it.holdDuration, it.span * 0.58, 1e-12);
      near(it.exitDuration, it.span * 0.22, 1e-12);
      near(it.enterDuration / it.span, 0.2, 1e-12);
      near(it.holdDuration / it.span, 0.58, 1e-12);
      near(it.exitDuration / it.span, 0.22, 1e-12);
      near(it.enterEnd, it.start + it.enterDuration, 1e-12);
      near(it.enterEnd, it.start + it.span * 0.2, 1e-12);
      near(it.exitStart, it.end - it.exitDuration, 1e-12);
      near(it.exitStart, it.end - it.span * 0.22, 1e-12);
      near(it.exitStart - it.enterEnd, it.holdDuration, 1e-12);
      near(it.enterDuration + it.holdDuration + it.exitDuration, it.span, 1e-12);
      assert.ok(it.start < it.enterEnd && it.enterEnd < it.exitStart && it.exitStart < it.end);
      for (const key of ["start", "end", "span", "enterEnd", "exitStart", "enterDuration", "holdDuration", "exitDuration", "enterRatio", "holdRatio", "exitRatio"]) {
        assert.ok(Number.isFinite(it[key]), `items[${i}].${key} finite`);
      }
      previousEnd = it.end;
    }
    assert.equal(previousEnd, s.showcaseEnd);
    // Every slot still gives a substantial hold: ≥ 0.92s even at 16 photos, ~0.98s at 10 photos.
    const minHold = Math.min(...s.items.map((it) => it.holdDuration));
    assert.ok(minHold >= 0.87, `min hold ${minHold}s`);
    assert.ok(s.items.every((it) => it.holdDuration <= 1.2), "hold never swells past the relaxed slot");
    assert.ok(s.items.every((it) => it.enterDuration >= 0.3 && it.exitDuration >= 0.33), "enter/exit remain visible in full");
  }
  const s16 = createFilmSchedule(16);
  assert.ok(s16.items[15].holdDuration >= 0.92, "16 photos keep a relaxed hold");
  near(s16.items[15].holdDuration, 1.593 * 0.58, 1e-9);
  near(createFilmSchedule(10).items[0].holdDuration, 1.697 * 0.58, 1e-9);
});

test("createFilmSchedule options: custom slot / ratios / hasWish affect only the intended fields", () => {
  const base5 = createFilmSchedule(5);
  const a = createFilmSchedule(5, { slot: 2 });
  assert.equal(a.slot, 2);
  assert.equal(a.showcaseStart, 8.4);
  assert.equal(a.showcaseEnd, 18.4);
  assert.equal(a.showcaseDuration, 10);
  assert.equal(a.totalDuration, 31.45, "8.4 + 5*2 + 3.6 + 1.7 + 2.35 + 5.4");
  assert.equal(a.tailDuration, 13.05);
  assert.equal(a.totalDuration, r6(a.showcaseEnd + a.tailDuration));
  assert.equal(a.items.length, 5);
  assert.equal(a.items[0].start, 8.4);
  assert.equal(a.items[4].end, a.showcaseEnd);
  assert.equal(r6(a.items[4].end - a.items[0].start), 10);
  for (let i = 1; i < 5; i++) assert.equal(a.items[i].start, a.items[i - 1].end);
  for (const it of a.items) {
    near(it.span, 2, 1e-9);
    near(it.enterDuration, 0.4, 1e-9);
    near(it.holdDuration, 1.16, 1e-9);
    near(it.exitDuration, 0.44, 1e-9);
  }
  for (const key of ["photoCount", "count", "hasWish", "entranceStart", "entranceEnd", "entranceDuration", "showcaseStart", "galaxyDuration", "returnDuration", "wishDuration", "finaleDuration", "enterRatio", "holdRatio", "exitRatio"]) {
    assert.deepEqual(a[key], base5[key], `slot override leaves ${key} unchanged`);
  }
  assert.equal(a.galaxyStart, a.showcaseEnd);
  assert.equal(a.galaxyEnd, r6(a.galaxyStart + 3.6));
  assert.equal(a.wishStart, r6(a.showcaseEnd + 3.6 + 1.7));
  assert.equal(a.finaleEnd, a.totalDuration);

  // hasWish:false shortens only the wish beat (2.35 → 1.0), shifting finale and total by 1.35s
  const base4 = createFilmSchedule(4);
  const b = createFilmSchedule(4, { hasWish: false });
  assert.equal(b.hasWish, false);
  assert.equal(b.wishDuration, 1.0);
  assert.equal(b.totalDuration, durationForPhotoCount(4, { hasWish: false }));
  assert.equal(b.totalDuration, r6(base4.totalDuration - 1.35));
  assert.equal(b.tailDuration, 11.7);
  assert.equal(b.tailDuration, r6(base4.tailDuration - 1.35));
  assert.equal(b.wishEnd, r6(b.wishStart + 1.0));
  assert.equal(b.finaleStart, b.wishEnd);
  assert.equal(b.finaleDuration, 5.4);
  assert.equal(b.finaleEnd, b.totalDuration);
  for (const key of ["photoCount", "count", "slot", "showcaseStart", "showcaseEnd", "showcaseDuration", "entranceStart", "entranceEnd", "entranceDuration", "galaxyStart", "galaxyEnd", "galaxyDuration", "returnStart", "returnEnd", "returnDuration", "wishStart", "finaleDuration", "enterRatio", "holdRatio", "exitRatio"]) {
    assert.deepEqual(b[key], base4[key], `hasWish:false leaves ${key} unchanged`);
  }
  assert.deepEqual(b.items, base4.items, "photo timing is unaffected by hasWish");
  assert.deepEqual(b.phases.map((p) => p.id), base4.phases.map((p) => p.id));
  for (const id of ["entrance", "showcase", "galaxy", "return"]) {
    assert.deepEqual(b.phases.find((p) => p.id === id), base4.phases.find((p) => p.id === id), `${id} phase unchanged`);
  }
  const wishB = b.phases.find((p) => p.id === "wish");
  const wishA = base4.phases.find((p) => p.id === "wish");
  assert.equal(wishB.start, wishA.start);
  assert.equal(wishB.duration, 1.0);
  near(wishA.duration - wishB.duration, 1.35, 1e-9);
  const finaleB = b.phases.find((p) => p.id === "finale");
  const finaleA = base4.phases.find((p) => p.id === "finale");
  assert.equal(finaleB.duration, 5.4);
  assert.equal(finaleB.duration, finaleA.duration);
  near(finaleA.start - finaleB.start, 1.35, 1e-9);
  assert.equal(finaleB.end, b.totalDuration);
  assert.equal(b.totalDuration, r6(8.4 + 4 * b.slot + 3.6 + 1.7 + 1.0 + 5.4));

  // custom enter/exit ratios reshape only item timing; phases and total stay put
  const base6 = createFilmSchedule(6);
  const c = createFilmSchedule(6, { enterRatio: 0.3, exitRatio: 0.2 });
  assert.equal(c.enterRatio, 0.3);
  assert.equal(c.exitRatio, 0.2);
  assert.equal(c.holdRatio, 0.5);
  assert.equal(c.totalDuration, base6.totalDuration);
  assert.deepEqual(c.phases, base6.phases, "ratio overrides do not move phase boundaries");
  for (const it of c.items) {
    assert.equal(it.enterRatio, 0.3);
    assert.equal(it.exitRatio, 0.2);
    assert.equal(it.holdRatio, 0.5);
    near(it.enterDuration / it.span, 0.3, 1e-9);
    near(it.holdDuration / it.span, 0.5, 1e-9);
    near(it.exitDuration / it.span, 0.2, 1e-9);
    near(it.enterEnd, it.start + it.span * 0.3, 1e-12);
    near(it.exitStart, it.end - it.span * 0.2, 1e-12);
  }
  // ratios just inside the <0.95 guard are honored; hold stays positive and ordered
  const edge = createFilmSchedule(3, { enterRatio: 0.9, exitRatio: 0.04 });
  near(edge.holdRatio, 0.06, 1e-12);
  for (const it of edge.items) {
    near(it.enterDuration / it.span, 0.9, 1e-9);
    near(it.holdDuration / it.span, 0.06, 1e-9);
    near(it.exitDuration / it.span, 0.04, 1e-9);
    assert.ok(it.start < it.enterEnd && it.enterEnd < it.exitStart && it.exitStart < it.end);
  }
  // overriding just one valid ratio pairs it with the default for the other
  const onlyEnter = createFilmSchedule(4, { enterRatio: 0.3 });
  assert.equal(onlyEnter.enterRatio, 0.3);
  assert.equal(onlyEnter.exitRatio, 0.22);
  assert.equal(onlyEnter.holdRatio, 0.48);
  const onlyExit = createFilmSchedule(4, { exitRatio: 0.2 });
  assert.equal(onlyExit.enterRatio, 0.2);
  assert.equal(onlyExit.exitRatio, 0.2);
  assert.equal(onlyExit.holdRatio, 0.6);
  // a non-finite ratio falls back to its own default, and the guard is re-checked on the resulting pair
  const nanEnter = createFilmSchedule(4, { enterRatio: NaN, exitRatio: 0.2 });
  assert.equal(nanEnter.enterRatio, 0.2);
  assert.equal(nanEnter.exitRatio, 0.2);
  assert.equal(nanEnter.holdRatio, 0.6);
  const nanExit = createFilmSchedule(4, { enterRatio: 0.3, exitRatio: NaN });
  assert.equal(nanExit.enterRatio, 0.3);
  assert.equal(nanExit.exitRatio, 0.22);
  assert.equal(nanExit.holdRatio, 0.48);
  // high-precision custom ratios keep hold = 1 - enter - exit exactly (no 6-decimal snapping)
  const fineEnter = 0.1234567;
  const fineExit = 0.2234567;
  const fine = createFilmSchedule(4, { enterRatio: fineEnter, exitRatio: fineExit });
  assert.equal(fine.holdRatio, 1 - fineEnter - fineExit);
  for (const it of fine.items) {
    assert.equal(it.holdRatio, fine.holdRatio);
    near(it.enterDuration / it.span, fineEnter, 1e-12);
    near(it.holdDuration / it.span, 1 - fineEnter - fineExit, 1e-12);
    near(it.exitDuration / it.span, fineExit, 1e-12);
  }
  // a sum >= 0.95 or either ratio non-positive falls back BOTH ratios to the defaults
  for (const partial of [{ enterRatio: 0.3, exitRatio: 0.65 }, { enterRatio: 0.65, exitRatio: 0.3 }, { enterRatio: 0.94, exitRatio: 0.01 }, { enterRatio: 0.96, exitRatio: 0.2 }, { enterRatio: 0, exitRatio: 0.2 }, { enterRatio: 0.2, exitRatio: -0.1 }]) {
    const s = createFilmSchedule(4, partial);
    assert.equal(s.enterRatio, 0.2, `fallback enter for ${JSON.stringify(partial)}`);
    assert.equal(s.holdRatio, 0.58, `fallback hold for ${JSON.stringify(partial)}`);
    assert.equal(s.exitRatio, 0.22, `fallback exit for ${JSON.stringify(partial)}`);
  }
  // zero photos: slot is always 0, even with a custom slot, and no showcase phase/items exist
  const zeroCustom = createFilmSchedule(0, { slot: 2 });
  assert.equal(zeroCustom.slot, 0);
  assert.equal(zeroCustom.showcaseStart, 8.4);
  assert.equal(zeroCustom.showcaseEnd, 8.4);
  assert.equal(zeroCustom.showcaseDuration, 0);
  assert.equal(zeroCustom.totalDuration, 21.45);
  assert.equal(zeroCustom.items.length, 0);
  assert.deepEqual(zeroCustom.phases.map((p) => p.id), ["entrance", "galaxy", "return", "wish", "finale"]);

  // Invalid / legacy overrides fall back to the defaults instead of producing NaNs.
  for (const bad of [
    { slot: 0 }, { slot: -1 }, { slot: NaN }, { slot: Infinity }, { slot: -Infinity }, { slot: "2" },
    { slot: Number.MAX_VALUE }, { slot: 1e306 }, { slot: 1e308 },
    { baseDuration: 5 }, { baseDuration: 12 }, { baseDuration: NaN }, { openingDuration: 2 },
    { enterRatio: 0.7, exitRatio: 0.3 }, { enterRatio: 0.95, exitRatio: 0 }, { enterRatio: 0, exitRatio: 0.2 },
    { enterRatio: -1, exitRatio: 0.2 }, { enterRatio: 0.2, exitRatio: Infinity }, { enterRatio: NaN, exitRatio: Infinity },
    { enterRatio: "0.3", exitRatio: "0.2" }, null, undefined, "nope", 42, [],
  ]) {
    const before = bad && typeof bad === "object" ? JSON.stringify(bad) : null;
    const s = createFilmSchedule(9, bad);
    assert.equal(s.totalDuration, durationForPhotoCount(9), `bad options total ${JSON.stringify(bad)}`);
    assert.equal(s.slot, photoSlotForCount(9));
    assert.equal(s.hasWish, true);
    assert.equal(s.wishDuration, 2.35);
    assert.equal(s.enterRatio, 0.2);
    assert.equal(s.holdRatio, 0.58);
    assert.equal(s.exitRatio, 0.22);
    assert.equal(s.galaxyDuration, 3.6);
    assert.equal(s.returnDuration, 1.7);
    assert.equal(s.finaleDuration, 5.4);
    assert.equal(s.showcaseStart, 8.4);
    assert.ok(Number.isFinite(s.totalDuration));
    if (before !== null) assert.equal(JSON.stringify(bad), before, "options object is not mutated");
  }
});

test("createFilmSchedule purity: deterministic, independent results, frozen options and frozen schedules", () => {
  const frozenOpts = Object.freeze({ slot: 1.75, enterRatio: 0.25, exitRatio: 0.25, hasWish: false });
  const s1 = createFilmSchedule(3, frozenOpts);
  const s2 = createFilmSchedule(3, frozenOpts);
  assert.deepEqual(s1, s2, "same inputs → identical schedule");
  assert.equal(s1.totalDuration, r6(8.4 + 3 * 1.75 + 3.6 + 1.7 + 1.0 + 5.4));
  assert.equal(s1.totalDuration, 25.35);
  assert.equal(s1.showcaseEnd, 13.65);
  assert.equal(s1.holdRatio, 0.5);
  assert.equal(s1.hasWish, false);
  assert.notEqual(s1.phases, s2.phases, "each call owns fresh arrays");
  assert.notEqual(s1.items, s2.items);
  // mutating a returned schedule never leaks into later calls
  s1.phases[0].end = 999;
  s1.items[0].start = -5;
  s1.enterRatio = 0.9;
  assert.deepEqual(s2, createFilmSchedule(3, frozenOpts), "later calls are unaffected by caller mutations");
  // deep-frozen schedule: every query works without trying to mutate it
  const frozen = deepFreeze(createFilmSchedule(3, frozenOpts));
  const snapshot = JSON.stringify(frozen);
  for (const t of [-1, 0, 8.4, 10, 13.65, 20, frozen.totalDuration, Infinity, NaN, undefined]) {
    assert.equal(typeof filmBeatAt(frozen, t), "string");
    assert.equal(typeof isShowcaseTime(frozen, t), "boolean");
    assert.equal(typeof showcasePhotoIndex(frozen, t), "number");
    assert.equal(typeof showcaseVeilAlpha(frozen, t), "number");
    assert.equal(typeof photoShowcaseState(frozen, t, 1).scale, "number");
  }
  const ctx = new FakeContext2D(1920, 1080);
  const hold = frozen.items[1].enterEnd + frozen.items[1].holdDuration * 0.5;
  drawPhotoShowcase(ctx, { elapsed: hold, schedule: frozen, photos: PHOTOS.slice(0, 3), w: 1920, h: 1080, portrait: false });
  assert.ok(ctx.callsOf("drawImage").length === 1);
  assert.equal(JSON.stringify(frozen), snapshot, "queries and drawing never mutate the schedule");
});

test("filmBeatAt: six-beat boundaries [start,end), ended / negative / NaN / extreme / invalid schedules", () => {
  const s = createFilmSchedule(10);
  assert.equal(s.showcaseStart, 8.4);
  assert.equal(s.showcaseEnd, 25.37);
  assert.equal(s.galaxyEnd, 28.97);
  assert.equal(s.returnEnd, 30.67);
  assert.equal(s.wishEnd, 33.02);
  assert.equal(s.finaleStart, 33.02);
  assert.equal(s.finaleEnd, 38.42);
  // entrance: the complete 8.4s tree-forming entrance
  for (const t of [-100, -1, -1e-9, 0, 0.8, 4.2, 8.399999]) assert.equal(filmBeatAt(s, t), "entrance", `t=${t}`);
  assert.equal(filmBeatAt(s, s.showcaseStart - 1e-9), "entrance");
  assert.equal(filmBeatAt(s, 8.4), "showcase", "showcase starts exactly at 8.4");
  // showcase spans [8.4, 8.4 + 10*slot); every item boundary stays in showcase
  for (const it of s.items) {
    assert.equal(filmBeatAt(s, it.start), "showcase", `item ${it.index} start`);
    assert.equal(filmBeatAt(s, it.enterEnd), "showcase");
    assert.equal(filmBeatAt(s, it.exitStart), "showcase");
    assert.equal(filmBeatAt(s, it.end - 1e-7), "showcase", `item ${it.index} end-ε`);
    assert.equal(filmBeatAt(s, it.end), it.index < s.count - 1 ? "showcase" : "galaxy", `item ${it.index} end is a clean handoff`);
  }
  const g = s.galaxyStart;
  assert.equal(filmBeatAt(s, g - 1e-7), "showcase");
  assert.equal(filmBeatAt(s, g), "galaxy");
  assert.equal(filmBeatAt(s, g + 3.599999), "galaxy");
  const r = s.returnStart;
  assert.equal(r, r6(g + 3.6));
  assert.equal(filmBeatAt(s, r), "return");
  assert.equal(filmBeatAt(s, r + 1.699999), "return");
  const w = s.wishStart;
  assert.equal(w, r6(r + 1.7));
  assert.equal(filmBeatAt(s, w), "wish");
  assert.equal(filmBeatAt(s, w + 2.349999), "wish");
  const f = s.finaleStart;
  assert.equal(f, r6(w + 2.35));
  assert.equal(filmBeatAt(s, f), "finale");
  assert.equal(filmBeatAt(s, f + 3.6), "finale", "the old 3.6s finale endpoint remains inside the extended finale");
  assert.equal(filmBeatAt(s, f + 5.399999), "finale");
  assert.equal(filmBeatAt(s, f + 5.4), "ended");
  assert.equal(filmBeatAt(s, 36.62), "finale", "the old 36.62s ended time is now inside the 10-photo finale");
  assert.equal(filmBeatAt(s, s.totalDuration - 1e-6), "finale");
  assert.equal(filmBeatAt(s, s.totalDuration), "ended");
  assert.equal(filmBeatAt(s, s.totalDuration + 1e-6), "ended");
  assert.equal(filmBeatAt(s, 1e9), "ended");
  assert.equal(filmBeatAt(s, Infinity), "ended");
  // matches every phase's own start boundary, midpoint and end-ε
  assert.deepEqual(s.phases.map((p) => p.id), ["entrance", "showcase", "galaxy", "return", "wish", "finale"]);
  for (const p of s.phases) {
    assert.equal(filmBeatAt(s, p.start), p.id, `phase ${p.id} start`);
    assert.equal(filmBeatAt(s, p.start + p.duration / 2), p.id, `phase ${p.id} midpoint`);
    assert.equal(filmBeatAt(s, p.end - 1e-6), p.id, `phase ${p.id} end-ε`);
  }
  // no-wish film: wish lasts 1.0s and finale starts 1.35s earlier than the wish film
  const nw = createFilmSchedule(10, { hasWish: false });
  assert.equal(nw.finaleStart, 31.67);
  assert.equal(r6(s.finaleStart - nw.finaleStart), 1.35);
  assert.equal(nw.finaleDuration, 5.4);
  assert.equal(nw.finaleEnd, 37.07);
  assert.equal(nw.totalDuration, 37.07);
  assert.equal(filmBeatAt(nw, nw.wishStart), "wish");
  assert.equal(filmBeatAt(nw, nw.wishStart + 0.999999), "wish");
  assert.equal(filmBeatAt(nw, nw.wishStart + 1.0), "finale");
  assert.equal(filmBeatAt(s, nw.wishStart + 1.0), "wish", "the wish film is still inside its 2.35s wish beat");
  assert.equal(filmBeatAt(nw, 35.27), "finale", "the old 35.27s no-wish total is now inside the extended finale");
  assert.equal(filmBeatAt(nw, nw.finaleStart + 5.399999), "finale");
  assert.equal(filmBeatAt(nw, nw.finaleStart + 5.4), "ended");
  assert.equal(filmBeatAt(s, nw.totalDuration), "finale", "the wish film is still in its finale while the no-wish film has ended");
  // 0 photos: showcase beat is skipped entirely
  const z = createFilmSchedule(0);
  assert.equal(filmBeatAt(z, 8.399999), "entrance");
  assert.equal(filmBeatAt(z, 8.4), "galaxy");
  assert.equal(filmBeatAt(z, 12), "return");
  assert.equal(filmBeatAt(z, 13.7), "wish");
  assert.equal(filmBeatAt(z, 16.05), "finale");
  assert.equal(filmBeatAt(z, 19.65), "finale", "the old 19.65s zero-photo total is now inside the extended finale");
  assert.equal(filmBeatAt(z, 21.449999), "finale");
  assert.equal(filmBeatAt(z, 21.45), "ended");
  assert.equal(z.phases.some((p) => p.id === "showcase"), false);
  // [start, end) for isShowcaseTime and boundaries of the showcase window
  assert.equal(isShowcaseTime(s, s.showcaseStart - 1e-9), false);
  assert.equal(isShowcaseTime(s, s.showcaseStart), true);
  assert.equal(isShowcaseTime(s, s.showcaseEnd - 1e-9), true);
  assert.equal(isShowcaseTime(s, s.showcaseEnd), false);
  assert.equal(isShowcaseTime(s, 0), false);
  assert.equal(isShowcaseTime(s, 4.2), false, "the 8.4s entrance is not showcase time");
  // non-numeric / hostile elapsed degrades to the first beat, never throws
  for (const bad of [NaN, undefined, null, "nope", {}, [], -Infinity]) assert.equal(filmBeatAt(s, bad), "entrance", `elapsed=${String(bad)}`);
  // invalid schedules degrade to the first beat id
  for (const bad of [null, undefined, {}, { phases: null }, { phases: [] }, { totalDuration: 10, phases: "nope" }, 42, "nope"]) {
    assert.equal(filmBeatAt(bad, 5), "entrance");
    assert.equal(filmBeatAt(bad, 1e9), "entrance");
  }
});

test("showcasePhotoIndex and showcaseVeilAlpha: clean handoff and full-opacity holds", () => {
  const s = createFilmSchedule(10);
  assert.equal(s.showcaseStart, 8.4);
  assert.equal(s.showcaseEnd, 25.37);
  assert.equal(showcasePhotoIndex(s, s.showcaseStart - 0.01), -1);
  assert.equal(showcasePhotoIndex(s, s.showcaseStart), 0);
  for (let i = 0; i < 10; i++) {
    const it = s.items[i];
    assert.equal(showcasePhotoIndex(s, it.start), i);
    assert.equal(showcasePhotoIndex(s, it.end - 1e-7), i);
    assert.equal(showcasePhotoIndex(s, it.enterEnd), i);
    assert.equal(showcasePhotoIndex(s, it.exitStart), i);
    if (i < 9) assert.equal(showcasePhotoIndex(s, it.end), i + 1);
  }
  assert.equal(showcasePhotoIndex(s, s.showcaseEnd), -1);
  assert.equal(showcasePhotoIndex(s, s.showcaseEnd + 3), -1);
  assert.equal(showcasePhotoIndex(s, NaN), -1);
  // envelope
  assert.equal(showcaseVeilAlpha(s, 0), 0);
  assert.equal(showcaseVeilAlpha(s, s.showcaseStart), 0);
  assert.equal(showcaseVeilAlpha(s, s.showcaseStart - 0.01), 0);
  assert.equal(showcaseVeilAlpha(s, s.showcaseEnd), 0);
  assert.equal(showcaseVeilAlpha(s, s.showcaseEnd + 1), 0);
  near(showcaseVeilAlpha(s, s.showcaseStart + s.items[0].enterDuration), 1, 1e-9);
  near(showcaseVeilAlpha(s, s.showcaseStart + s.slot * 5), 1, 1e-12);
  near(showcaseVeilAlpha(s, s.items[9].exitStart), 1, 1e-9);
  for (const it of s.items) {
    near(showcaseVeilAlpha(s, it.enterEnd + 1e-7), 1, 1e-6, "envelope complete before first hold");
    near(showcaseVeilAlpha(s, it.exitStart), 1, 1e-9, "envelope still complete at last exit start");
  }
  // monotone ramp in/out, never out of [0,1]
  let prev = 0;
  for (let k = 0; k <= 20; k++) {
    const a = showcaseVeilAlpha(s, s.showcaseStart + (s.items[0].enterDuration * k) / 20);
    assert.ok(a >= prev - 1e-12 && a >= 0 && a <= 1);
    prev = a;
  }
  prev = 1.000001;
  const last = s.items[9];
  for (let k = 0; k <= 20; k++) {
    const t = k === 20 ? s.showcaseEnd - 1e-7 : last.exitStart + (last.exitDuration * k) / 20;
    const a = showcaseVeilAlpha(s, t);
    assert.ok(a <= prev + 1e-9, "fades monotonically out toward showcaseEnd");
    assert.ok(a >= 0 && a <= 1);
    prev = a;
  }
  assert.ok(prev < 0.05, "envelope has faded almost completely before showcaseEnd");
  const s16 = createFilmSchedule(16);
  near(showcaseVeilAlpha(s16, s16.showcaseStart + s16.items[0].enterDuration), 1, 1e-9);
  near(showcaseVeilAlpha(s16, s16.items[15].exitStart), 1, 1e-9);
  for (const t of [0, 4.2, 8.4, 8.5, 12, 19.65]) assert.equal(showcaseVeilAlpha(createFilmSchedule(0), t), 0);
  // window boundaries follow schedule fields rather than baked-in constants: a custom slot moves the handoff
  const custom = createFilmSchedule(3, { slot: 2.5 });
  assert.equal(custom.showcaseStart, 8.4);
  assert.equal(custom.showcaseEnd, 15.9);
  assert.equal(showcasePhotoIndex(custom, 8.3999), -1);
  assert.equal(showcasePhotoIndex(custom, 8.4), 0);
  assert.equal(showcasePhotoIndex(custom, 10.8999), 0);
  assert.equal(showcasePhotoIndex(custom, 10.9), 1);
  assert.equal(showcasePhotoIndex(custom, 13.4), 2);
  assert.equal(showcasePhotoIndex(custom, 15.9), -1);
  assert.equal(isShowcaseTime(custom, 15.9), false);
  assert.equal(showcaseVeilAlpha(custom, 8.4), 0);
  near(showcaseVeilAlpha(custom, 8.4 + custom.items[0].enterDuration), 1, 1e-9);
  near(showcaseVeilAlpha(custom, custom.showcaseEnd - custom.items[2].exitDuration), 1, 1e-9);
  assert.equal(showcaseVeilAlpha(custom, 15.9), 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Pose math
// ─────────────────────────────────────────────────────────────────────────────

const POSE_NUMERIC_KEYS = ["index", "u", "enterT", "exitT", "travel", "scale", "opacity", "rotation", "tilt", "twist", "driftX", "driftY", "arc", "bow", "glow"];

function assertPoseFinite(pose, label) {
  for (const key of ["u", "enterT", "exitT", "travel", "scale", "opacity", "rotation", "tilt", "twist", "driftX", "driftY", "arc", "bow", "glow"]) {
    assert.ok(Number.isFinite(pose[key]), `${label}: ${key}=${pose[key]} must be finite`);
  }
  assert.ok(pose.opacity >= 0 && pose.opacity <= 1, `${label}: opacity in [0,1]`);
  assert.ok(pose.scale > 0 && pose.scale < 1.02, `${label}: scale sane (${pose.scale})`);
  assert.ok(["idle", "enter", "hold", "exit", "done"].includes(pose.phase), `${label}: phase ${pose.phase}`);
}

test("photoShowcaseState: idle → enter → hold → exit → done, monotone and finite for every item", () => {
  const s = createFilmSchedule(10);
  for (const it of s.items) {
    const i = it.index;
    // idle before the slot
    let p = photoShowcaseState(s, it.start - 0.001, i);
    assertPoseFinite(p, `idle ${i}`);
    assert.equal(p.phase, "idle");
    assert.equal(p.index, i);
    assert.equal(p.opacity, 0);
    assert.equal(p.travel, 0);
    assert.equal(p.scale, SHOWCASE_START_SCALE);
    assert.equal(p.enterT, 0);
    assert.equal(p.exitT, 0);
    assert.equal(p.u, 0);
    near(p.rotation, p.tilt + p.twist, 1e-12);
    assert.equal(p.driftX, 0);
    assert.equal(p.driftY, 0);
    assert.equal(p.glow, 0);
    // exact start: entering from zero opacity at the start pose
    p = photoShowcaseState(s, it.start, i);
    assert.equal(p.phase, "enter");
    assert.equal(p.opacity, 0);
    assert.equal(p.travel, 0);
    near(p.scale, SHOWCASE_START_SCALE, 1e-12);
    near(p.rotation, p.tilt + p.twist, 1e-12);
    // enter: scale/travel/opacity nondecreasing, ends at hero pose
    let prevScale = 0, prevTravel = -1, prevOpacity = -1;
    for (let k = 0; k <= 60; k++) {
      const t = it.start + (it.enterDuration * k) / 61;
      p = photoShowcaseState(s, t, i);
      assertPoseFinite(p, `enter ${i} ${k}`);
      assert.equal(p.phase, "enter");
      assert.ok(p.scale >= prevScale - 1e-12, "enter scale nondecreasing");
      assert.ok(p.travel >= prevTravel - 1e-12, "enter travel nondecreasing");
      assert.ok(p.opacity >= prevOpacity - 1e-12, "enter opacity nondecreasing");
      assert.ok(p.opacity <= 1);
      assert.ok(p.scale <= 1 + 1e-12);
      assert.ok(p.glow >= -1e-12 && p.glow <= 1 + 1e-12);
      near(p.u, (t - it.start) / it.span, 1e-9);
      near(p.scale, SHOWCASE_START_SCALE + (1 - SHOWCASE_START_SCALE) * p.travel, 1e-12);
      prevScale = p.scale; prevTravel = p.travel; prevOpacity = p.opacity;
    }
    p = photoShowcaseState(s, it.enterEnd - 1e-8, i);
    assert.equal(p.phase, "enter");
    near(p.travel, 1, 1e-6);
    near(p.scale, 1, 1e-6);
    near(p.opacity, 1, 1e-9);
    near(p.rotation, p.tilt, 1e-5);
    near(p.glow, 0, 1e-6);
    // exact hold start
    p = photoShowcaseState(s, it.enterEnd, i);
    assert.equal(p.phase, "hold");
    assert.equal(p.enterT, 1);
    assert.equal(p.exitT, 0);
    assert.equal(p.travel, 1);
    assert.equal(p.opacity, 1);
    near(p.scale, 1, 1e-12);
    near(p.rotation, p.tilt, 1e-12);
    assert.equal(p.driftX, 0);
    assert.equal(p.driftY, 0);
    assert.equal(p.glow, 0);
    assert.ok(Math.abs(p.tilt) < 0.031, "hero tilt stays subtle");
    assert.ok(Math.abs(p.twist) < 0.22, "intro twist stays subtle, no wild spinning");
    // hold: opacity 1, travel 1, feather-light breathing bounded around the hero pose
    let maxScale = 0, minScale = Infinity, minDy = 0, maxDy = 0, minDx = 0, maxDx = 0;
    for (let k = 0; k <= 40; k++) {
      const t = it.enterEnd + (it.holdDuration * k) / 41;
      p = photoShowcaseState(s, t, i);
      assertPoseFinite(p, `hold ${i} ${k}`);
      assert.equal(p.phase, "hold");
      assert.equal(p.opacity, 1);
      assert.equal(p.travel, 1);
      assert.equal(p.enterT, 1);
      assert.equal(p.exitT, 0);
      assert.equal(p.glow, 0);
      assert.ok(p.scale >= 1 - 1e-12 && p.scale <= 1.0061, "hold scale within tiny breath");
      assert.ok(Math.abs(p.driftX) <= 0.0033);
      assert.ok(p.driftY <= 1e-12 && p.driftY >= -0.0043);
      assert.ok(Math.abs(p.rotation - p.tilt) <= 0.0023);
      maxScale = Math.max(maxScale, p.scale); minScale = Math.min(minScale, p.scale);
      minDy = Math.min(minDy, p.driftY); maxDy = Math.max(maxDy, p.driftY);
      minDx = Math.min(minDx, p.driftX); maxDx = Math.max(maxDx, p.driftX);
    }
    assert.ok(maxScale > 1.005, "hold contains a subtle breath peak");
    assert.ok(minScale < 1.0002, "breath returns to rest within the hold");
    assert.ok(minDy < -0.004 && maxDy > -0.0001, "hold rises a few pixels and returns");
    assert.ok(minDx < -0.002 && maxDx > 0.002, "hold sways gently sideways");
    // just before exit start → same pose as hold end
    p = photoShowcaseState(s, it.exitStart - 1e-8, i);
    assert.equal(p.phase, "hold");
    near(p.scale, 1, 1e-5);
    near(p.rotation, p.tilt, 1e-5);
    near(p.driftX, 0, 1e-5);
    near(p.driftY, 0, 1e-5);
    // exact exit start
    p = photoShowcaseState(s, it.exitStart, i);
    assert.equal(p.phase, "exit");
    assert.equal(p.exitT, 0);
    assert.equal(p.enterT, 1);
    assert.equal(p.travel, 1);
    assert.equal(p.opacity, 1);
    near(p.scale, 1, 1e-12);
    near(p.rotation, p.tilt, 1e-12);
    assert.equal(p.glow, 0);
    // exit: scale/travel/opacity nonincreasing back to the start pose
    prevScale = Infinity; prevTravel = Infinity; prevOpacity = Infinity;
    let prevExitT = -1;
    for (let k = 0; k <= 60; k++) {
      const t = it.exitStart + (it.exitDuration * k) / 61;
      p = photoShowcaseState(s, t, i);
      assertPoseFinite(p, `exit ${i} ${k}`);
      assert.equal(p.phase, "exit");
      assert.ok(p.scale <= prevScale + 1e-12, "exit scale nonincreasing");
      assert.ok(p.travel <= prevTravel + 1e-12, "exit travel nonincreasing");
      assert.ok(p.opacity <= prevOpacity + 1e-12, "exit opacity nonincreasing");
      assert.ok(p.exitT >= prevExitT - 1e-12 && p.exitT <= 1);
      near(p.scale, SHOWCASE_START_SCALE + (1 - SHOWCASE_START_SCALE) * p.travel, 1e-12);
      prevScale = p.scale; prevTravel = p.travel; prevOpacity = p.opacity; prevExitT = p.exitT;
    }
    p = photoShowcaseState(s, it.end - 1e-8, i);
    assert.equal(p.phase, "exit");
    near(p.travel, 0, 1e-6);
    near(p.scale, SHOWCASE_START_SCALE, 1e-6);
    near(p.rotation, p.tilt + p.twist, 1e-5);
    near(p.opacity, 0, 1e-7);
    near(p.glow, 0, 1e-5);
    // exact end = done, identical resting values to idle except opacity/phase/progress
    p = photoShowcaseState(s, it.end, i);
    assertPoseFinite(p, `done ${i}`);
    assert.equal(p.phase, "done");
    assert.equal(p.opacity, 0);
    assert.equal(p.travel, 0);
    assert.equal(p.enterT, 1);
    assert.equal(p.exitT, 1);
    assert.equal(p.u, 1);
    near(p.scale, SHOWCASE_START_SCALE, 1e-12);
    near(p.rotation, p.tilt + p.twist, 1e-12);
    assert.equal(p.driftX, 0);
    assert.equal(p.driftY, 0);
    assert.equal(p.glow, 0);
    const after = photoShowcaseState(s, it.end + 2.5, i);
    assert.equal(after.phase, "done");
    assert.equal(after.opacity, 0);
  }
});

test("photoShowcaseState: at most one active photo at any instant (clean handoff, no cross-fade overlap)", () => {
  const s = createFilmSchedule(16);
  const steps = 16 * 11;
  for (let k = 0; k <= steps; k++) {
    const t = s.showcaseStart + ((s.showcaseEnd - s.showcaseStart) * k) / steps;
    let active = 0;
    for (let i = 0; i < s.count; i++) {
      const p = photoShowcaseState(s, t, i);
      assertPoseFinite(p, `grid ${t} ${i}`);
      if (p.phase === "enter" || p.phase === "hold" || p.phase === "exit") active++;
      if (p.phase === "idle" || p.phase === "done") assert.equal(p.opacity, 0);
      if (p.phase === "hold") assert.equal(p.opacity, 1);
    }
    assert.ok(active <= 1, `t=${t} has ${active} active photos`);
    const current = showcasePhotoIndex(s, t);
    if (current >= 0) {
      const p = photoShowcaseState(s, t, current);
      assert.ok(p.phase === "enter" || p.phase === "hold" || p.phase === "exit");
    }
    if (k > 0 && k < steps) assert.equal(active, 1, "no empty hole inside the showcase");
  }
  // every handoff boundary: previous done, next enter at zero opacity
  for (let i = 0; i < s.count - 1; i++) {
    const boundary = s.items[i].end;
    assert.equal(s.items[i + 1].start, boundary);
    const prev = photoShowcaseState(s, boundary, i);
    const next = photoShowcaseState(s, boundary, i + 1);
    assert.equal(prev.phase, "done");
    assert.equal(prev.opacity, 0);
    assert.equal(next.phase, "enter");
    assert.equal(next.opacity, 0);
  }
});

test("photoShowcaseState: variation across indices is subtle and deliberate, not copy-paste", () => {
  const s = createFilmSchedule(16);
  const tilts = [];
  const twists = [];
  const arcs = [];
  const bows = [];
  for (let i = 0; i < 16; i++) {
    const it = s.items[i];
    const p = photoShowcaseState(s, it.enterEnd + it.holdDuration * 0.5, i);
    assert.ok(Math.abs(p.tilt) > 0.015 && Math.abs(p.tilt) <= 0.03, "tilt between ~0.9° and 1.7°");
    assert.ok(Math.abs(p.twist) > 0.13 && Math.abs(p.twist) <= 0.21, "intro twist between ~8° and 12°");
    assert.ok(p.arc > 0.02 && p.arc < 0.04);
    assert.ok(Math.abs(p.bow) > 0.005 && Math.abs(p.bow) <= 0.015);
    tilts.push(p.tilt); twists.push(p.twist); arcs.push(p.arc); bows.push(p.bow);
  }
  assert.ok(new Set(tilts.map((v) => v.toFixed(5))).size >= 7, "at least 7 distinct tilts across 16 photos");
  assert.ok(new Set(arcs.map((v) => v.toFixed(5))).size >= 6, "varying lift distance");
  assert.ok(new Set(bows.map((v) => v.toFixed(5))).size >= 6, "varying lateral bow");
  assert.ok(twists.some((v) => v > 0) && twists.some((v) => v < 0), "both twist directions occur");
  assert.ok(tilts.some((v) => v > 0) && tilts.some((v) => v < 0), "both tilt directions occur");
  assert.notEqual(tilts[0], tilts[1]);
  assert.equal(tilts[0], tilts[8], "palette repeats intentionally after 8 photos");
  // travel is curved: mid-flight lateral/vertical offsets are non-zero along different arcs
  const p0 = photoShowcaseState(s, s.items[0].start + s.items[0].enterDuration * 0.3, 0);
  const p1 = photoShowcaseState(s, s.items[1].start + s.items[1].enterDuration * 0.3, 1);
  assert.ok(Math.abs(p0.driftX - p1.driftX) + Math.abs(p0.driftY - p1.driftY) > 1e-4);
  assert.ok(p0.driftY < 0, "enter arc lifts upward");
  assert.notEqual(p0.rotation, p1.rotation);
});

test("enter choreography: the card turns opaque while still small at the anchor, then glides into the hero pose (no early ghost)", () => {
  const s = createFilmSchedule(10);
  for (const i of [0, 1, 4, 9]) {
    const it = s.items[i];
    const before = photoShowcaseState(s, it.start + it.enterDuration * 0.14, i);
    assert.ok(before.travel < 0.03, `t=${before.travel} stays at the anchor at 14% enter`);
    assert.ok(before.scale < SHOWCASE_START_SCALE + 0.015, "still a small card near the tree at 14% enter");
    assert.ok(before.opacity > 0.1 && before.opacity < 0.6, "card is already visible while tiny");
    // Find the first sample where the card is fully opaque.
    let opaqueAt = null;
    for (let k = 0; k <= 100; k++) {
      const p = k / 100;
      const pose = photoShowcaseState(s, it.start + it.enterDuration * p, i);
      if (pose.opacity >= 0.999) {
        opaqueAt = { p, pose };
        break;
      }
    }
    assert.ok(opaqueAt, "opacity reaches 1 during enter");
    assert.ok(opaqueAt.p <= 0.4, `opaque by ${opaqueAt.p} of enter`);
    assert.ok(opaqueAt.pose.travel < 0.33, "when it first becomes fully opaque it is still near the origin, not a giant ghost at center");
    assert.ok(opaqueAt.pose.scale < 0.36, "fully opaque while still a small card");
    const mid = photoShowcaseState(s, it.start + it.enterDuration * 0.5, i);
    near(mid.travel, 0.5, 1e-9, "symmetric ease-in-out reaches half travel at half enter time");
    near(mid.scale, SHOWCASE_START_SCALE + (1 - SHOWCASE_START_SCALE) * 0.5, 1e-9);
    // It is nearly settled for the last frames before hold, so the hold does not feel like a jump-cut arrival.
    const late = photoShowcaseState(s, it.start + it.enterDuration * 0.8, i);
    assert.ok(late.travel > 0.95 && late.scale > 0.94);
    // glow peaks during the flight at the anchor/trail, and is zero at rest in hold
    const glowPeak = photoShowcaseState(s, it.start + it.enterDuration * 0.5, i).glow;
    assert.ok(glowPeak > 0.99);
    assert.equal(photoShowcaseState(s, it.enterEnd, i).glow, 0);
  }
});

test("photoShowcaseState: out reuse, determinism, invalid index and hostile elapsed", () => {
  const s = createFilmSchedule(10);
  const it = s.items[3];
  const t = it.enterEnd + it.holdDuration * 0.25;
  const out = {};
  const ret = photoShowcaseState(s, t, 3, out);
  assert.strictEqual(ret, out, "out object is reused, zero-allocation friendly");
  assert.deepEqual(Object.keys(out).sort(), ["arc", "bow", "driftX", "driftY", "enterT", "exitT", "glow", "index", "opacity", "phase", "rotation", "scale", "tilt", "travel", "twist", "u"].sort());
  const first = { ...out };
  photoShowcaseState(s, it.start + it.enterDuration * 0.4, 7, out);
  assert.equal(out.index, 7);
  photoShowcaseState(s, t, 3, out);
  assert.deepEqual(out, first, "refilling out gives identical results");
  const other = {};
  photoShowcaseState(s, it.start + it.enterDuration * 0.4, 7, other);
  assert.equal(other.index, 7);
  assert.notEqual(other, out);
  // scrub order independence
  const a = photoShowcaseState(s, t, 3);
  photoShowcaseState(s, s.totalDuration - 0.1, 9);
  const b = photoShowcaseState(s, t, 3);
  assert.deepEqual(a, b);
  // invalid indices never return non-finite numbers or opacity
  for (const badIndex of [-1, 10, 99, NaN, undefined, -Infinity, Infinity, "x"]) {
    const p = photoShowcaseState(s, t, badIndex);
    assertPoseFinite(p, `bad index ${String(badIndex)}`);
    assert.equal(p.index, -1);
    assert.equal(p.opacity, 0);
    assert.equal(p.phase, "idle");
  }
  // hostile elapsed values stay finite
  for (const badT of [NaN, undefined, null, "nope", -Infinity]) {
    const p = photoShowcaseState(s, badT, 0);
    assertPoseFinite(p, `hostile t ${String(badT)}`);
    assert.equal(p.phase, "idle");
    assert.equal(p.opacity, 0);
  }
  const inf = photoShowcaseState(s, Infinity, 0);
  assert.equal(inf.phase, "done");
  assert.equal(inf.opacity, 0);
  // malformed schedules behave like no photos
  for (const bad of [null, undefined, {}, { items: [] }]) {
    const p = photoShowcaseState(bad, 5, 0);
    assertPoseFinite(p, "bad schedule");
    assert.equal(p.opacity, 0);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Layout / typography
// ─────────────────────────────────────────────────────────────────────────────

const CAPTION_28 = "雪落在圣诞树上的那一夜我们把整个冬天轻轻折进这封信里珍藏"; // 28 CJK code points
const CAPTION_LONG_CJK = "雪落在圣诞树上的那一夜我们把整个冬天轻轻折进这封信里又怕星光太慢所以托风先捎去一句想念愿你往后的每一个清晨都有温柔的光落在肩上"; // > 50 code points
const CAPTION_LONG_LATIN = "Merry Christmas, my dearest friend — may every star remember your name and every winter morning bring you a little light.";
const CAPTION_LONG_WORD = "SupercalifragilisticexpialidociousAntidisestablishmentarianismFloccinaucinihilipilification";

test("resolvePhotoAspect: explicit override, photo dims, source dims, aspect fallback and 4:3 default", () => {
  assert.equal(resolvePhotoAspect(null), 4 / 3);
  assert.equal(resolvePhotoAspect({}), 4 / 3);
  assert.equal(resolvePhotoAspect({ source: new FakeImage(800, 600) }), 4 / 3);
  assert.equal(resolvePhotoAspect({ source: new FakeImage(1080, 1920) }), 1080 / 1920);
  assert.equal(resolvePhotoAspect({ source: { videoWidth: 1200, videoHeight: 900 } }), 4 / 3);
  assert.equal(resolvePhotoAspect({ source: { naturalWidth: 900, naturalHeight: 1200 } }), 0.75);
  assert.equal(resolvePhotoAspect({ width: 1000, height: 500, source: new FakeImage(10, 10) }), 2);
  assert.equal(resolvePhotoAspect({ aspect: 0.667, source: new FakeImage(0, 0) }), 0.667);
  assert.equal(resolvePhotoAspect({ aspect: 0.5, width: 400, height: 200 }), 2, "explicit photo dims beat stored aspect");
  assert.equal(resolvePhotoAspect({ source: new FakeImage(800, 600) }, 1.5), 1.5, "override wins");
  assert.equal(resolvePhotoAspect({ source: new FakeImage(800, 600) }, -1), 4 / 3, "invalid override ignored");
  assert.ok(Number.isFinite(resolvePhotoAspect({ width: NaN, height: 0, aspect: -3 })));
  assert.equal(Array.from(CAPTION_28).length, 28, "fixture check");
});

function openLayout(overrides = {}) {
  const w = overrides.w ?? 1920;
  const h = overrides.h ?? 1080;
  const portrait = overrides.portrait ?? h > w;
  const ctx = overrides.ctx ?? new FakeContext2D(w, h);
  return getShowcaseLayout({ ctx, w, h, portrait, ...overrides });
}

test("getShowcaseLayout: 1080p hero sizes are truly prominent in both orientations", () => {
  const land43 = openLayout({ w: 1920, h: 1080, aspect: 4 / 3, caption: "愿这一刻永远明亮", date: "2026 · 12 · 25" });
  assert.equal(land43.portrait, false);
  assert.ok(land43.image.height / 1080 >= 0.6, `landscape 4:3 photo height ${land43.image.height / 1080}`);
  assert.ok(land43.image.height / 1080 <= 0.66);
  assert.ok(land43.card.width / 1920 >= 0.50, `landscape 4:3 card width ${land43.card.width / 1920}`);
  assert.ok(land43.image.width / 1920 >= 0.45);
  near(land43.image.width / land43.image.height, 4 / 3, 0.002);
  const land169 = openLayout({ w: 1920, h: 1080, aspect: 16 / 9, caption: "冬夜", date: "2026" });
  assert.ok(land169.image.width / 1920 >= 0.54, "landscape 16:9 uses the wide stage");
  assert.ok(land169.card.width / 1920 >= 0.56);

  const port34 = openLayout({ w: 1080, h: 1920, aspect: 3 / 4, caption: "愿这一刻永远明亮", date: "2026 · 12 · 25" });
  assert.equal(port34.portrait, true);
  assert.ok(port34.image.height / 1920 >= 0.52, `portrait 3:4 photo height ${port34.image.height / 1920}`);
  assert.ok(port34.image.width / 1080 >= 0.7, `portrait 3:4 photo width ${port34.image.width / 1080}`);
  near(port34.image.width / port34.image.height, 0.75, 0.002);
  const port43 = openLayout({ w: 1080, h: 1920, aspect: 4 / 3, caption: "愿这一刻永远明亮", date: "2026 · 12 · 25" });
  assert.ok(port43.image.width / 1080 >= 0.75, `portrait 4:3 photo width ${port43.image.width / 1080}`);
  assert.ok(port43.card.width / 1080 >= 0.82);
  const port916 = openLayout({ w: 1080, h: 1920, aspect: 9 / 16, caption: "愿这一刻永远明亮", date: "2026 · 12 · 25" });
  assert.ok(port916.image.height / 1920 >= 0.52);
  assert.ok(port916.image.width / 1080 >= 0.5, "9:16 stays a confident portrait, not a tiny strip");
});

test("getShowcaseLayout: arbitrary aspect ratios are contained fully, centered and safely inside the stage", () => {
  const aspects = [9 / 16, 0.5, 0.75, 1, 4 / 3, 1.5, 16 / 9, 3, 0.2, 4];
  const captions = ["", "冬夜", CAPTION_28, CAPTION_LONG_CJK, CAPTION_LONG_LATIN, CAPTION_LONG_WORD];
  const dates = ["", "2026 · 12 · 25"];
  for (const [w, h, portrait] of [[1920, 1080, false], [1080, 1920, true]]) {
    for (const aspect of aspects) {
      for (let ci = 0; ci < captions.length; ci++) {
        const caption = captions[ci];
        const date = dates[(ci + Math.round(aspect * 10)) % dates.length];
        const ctx = new FakeContext2D(w, h);
        const lay = getShowcaseLayout({ ctx, w, h, portrait, aspect, caption, date, index: ci });
        const tag = `${w}x${h} aspect=${aspect.toFixed(3)} cap#${ci}`;
        // bounds inside the stage and inside the canvas with air
        assert.ok(lay.bounds.left >= lay.safe.left - 0.65, `${tag} left ${lay.bounds.left} ≥ ${lay.safe.left}`);
        assert.ok(lay.bounds.right <= lay.safe.right + 0.65, `${tag} right ${lay.bounds.right} ≤ ${lay.safe.right}`);
        assert.ok(lay.bounds.top >= lay.safe.top - 0.65, `${tag} top ${lay.bounds.top} ≥ ${lay.safe.top}`);
        assert.ok(lay.bounds.bottom <= lay.safe.bottom + 0.65, `${tag} bottom ${lay.bounds.bottom} ≤ ${lay.safe.bottom}`);
        assert.ok(lay.bounds.left > 0 && lay.bounds.right < w && lay.bounds.top > 0 && lay.bounds.bottom < h, `${tag} all corners on canvas`);
        // full contain, no crop: image aspect equals raw aspect, centered horizontally
        near(lay.image.width / lay.image.height, aspect, Math.max(1e-9, aspect * 1e-6), `${tag} image aspect`);
        near(lay.image.left + lay.image.width / 2, lay.hero.x, 1e-9, `${tag} image centered`);
        near(lay.image.x, -lay.image.width / 2, 1e-9);
        // card encloses the image plus paper padding, including room for the caption
        assert.ok(lay.card.width >= lay.image.width + 2 * lay.pad - 1e-9, `${tag} card wider than image`);
        assert.ok(lay.card.height >= lay.image.height + lay.pad + lay.chinHeight - 1e-9);
        near(lay.card.height, lay.topPad + lay.image.height + lay.chinHeight, 1e-9);
        near(lay.image.top, lay.card.top + lay.pad, 1e-9);
        assert.ok(lay.card.height > lay.image.height * 1.1, "classic polaroid chin exists");
        // caption
        assert.ok(lay.caption.lines.length <= 2, `${tag} at most 2 caption lines`);
        assert.equal(lay.caption.fontSize >= lay.caption.minFontSize, true);
        assert.ok(lay.caption.fontSize <= lay.caption.nominalFontSize);
        if (!caption) {
          assert.equal(lay.caption.lines.length, 0);
          assert.equal(lay.caption.text, "");
          assert.ok(lay.caption.y.length === 0);
        } else {
          assert.ok(lay.caption.lines.length >= 1);
          assert.equal(lay.caption.lines.join(" ").replace(/\s+/g, " ").length > 0, true);
          for (let li = 0; li < lay.caption.lines.length; li++) {
            const line = lay.caption.lines[li];
            ctx.font = lay.caption.font;
            const measured = ctx.measureText(line).width;
            assert.ok(measured <= lay.caption.maxWidth + 0.06, `${tag} line ${li} measured ${measured} ≤ ${lay.caption.maxWidth}`);
            assert.ok(measured <= lay.card.width - 2 * lay.pad - 1 + 0.1, `${tag} caption stays inside paper edges`);
            near(lay.caption.widths[li], measured, 0.06, `${tag} reported widths`);
            assert.ok(lay.caption.y[li] - lay.caption.lineHeight / 2 >= lay.image.y + lay.image.height - 1e-6, `${tag} caption below photo`);
            assert.ok(lay.caption.y[li] + lay.caption.lineHeight / 2 <= lay.card.y + lay.card.height + 1e-6, `${tag} caption inside card`);
          }
          // truncation, when it happens, must be an explicit ellipsis on the final line
          if (lay.caption.truncated) assert.ok(lay.caption.lines[lay.caption.lines.length - 1].endsWith("…"));
        }
        // date
        if (!date) {
          assert.equal(lay.date.y, null);
          assert.equal(lay.date.text, "");
        } else {
          assert.ok(lay.date.y !== null);
          assert.ok(lay.date.text.length > 0);
          assert.ok(lay.date.y - lay.date.lineHeight / 2 >= lay.image.y + lay.image.height - 1e-6, `${tag} date below photo`);
          assert.ok(lay.date.y + lay.date.lineHeight / 2 <= lay.card.y + lay.card.height + 1e-6, `${tag} date inside card`);
          assert.ok(ctx.measureText(lay.date.text).width);
          const dfont = lay.date.font;
          ctx.font = dfont;
          const dw = ctx.measureText(lay.date.text).width;
          assert.ok(dw <= lay.caption.maxWidth + 0.06, `${tag} date fits width`);
        }
        // ornament placement
        if (lay.caption.lines.length && !date) {
          assert.ok(lay.ruleY !== null);
          const ruleAbs = lay.hero.y + lay.ruleY;
          assert.ok(ruleAbs > lay.image.bottom && ruleAbs < lay.card.bottom);
        }
        if (!lay.caption.lines.length && !date) {
          assert.ok(lay.sealY !== null);
          const sealAbs = lay.hero.y + lay.sealY;
          assert.ok(sealAbs > lay.image.bottom && sealAbs < lay.card.bottom);
        }
        // numeric safety
        for (const v of [lay.hero.x, lay.hero.y, lay.hero.width, lay.hero.height, lay.card.width, lay.card.height, lay.image.width, lay.image.height, lay.bounds.width, lay.bounds.height]) assert.ok(Number.isFinite(v));
      }
    }
  }
});

test("getShowcaseLayout: max 28-char caption fits a normal 4:3 card un-truncated; long captions shrink/wrap without overflow", () => {
  for (const [w, h, portrait] of [[1920, 1080, false], [1080, 1920, true]]) {
    const ctx = new FakeContext2D(w, h);
    const ok = getShowcaseLayout({ ctx, w, h, portrait, aspect: 4 / 3, caption: CAPTION_28, date: "2026 · 12 · 25" });
    assert.equal(ok.caption.truncated, false, "28 CJK characters fit in two lines with readable size");
    assert.equal(ok.caption.fontSize, ok.caption.nominalFontSize, "normal captions keep nominal size");
    assert.ok(ok.caption.fontSize >= 40, "caption ~50px at 1080p for legibility");
    assert.ok(ok.caption.lines.join("").replace(/\s+/g, "") === CAPTION_28, "full caption text is shown");
    // pure Latin / mixed scripts keep the same safety.
    const latin = getShowcaseLayout({ ctx, w, h, portrait, aspect: 4 / 3, caption: "Merry Christmas, my dearest friend", date: "" });
    assert.equal(latin.caption.truncated, false);
    assert.match(latin.caption.font, /italic/);
    assert.match(latin.caption.font, /Cormorant Garamond/);
    assert.match(ok.caption.font, /italic/);
    assert.match(ok.caption.font, /Cormorant Garamond/);
    assert.match(ok.caption.font, /(STSong|Songti SC|SimSun)/);
    assert.match(ok.date.font, /Cormorant Garamond/);
    assert.doesNotMatch(ok.date.font, /italic/);

    const tooLong = getShowcaseLayout({ ctx, w, h, portrait, aspect: 4 / 3, caption: CAPTION_LONG_CJK, date: "2026 · 12 · 25" });
    assert.ok(tooLong.caption.lines.length <= 2);
    assert.ok(tooLong.caption.fontSize >= tooLong.caption.minFontSize);
    assert.ok(tooLong.caption.fontSize < ok.caption.fontSize || tooLong.caption.truncated, "long caption either shrinks or truncates");
    for (const line of tooLong.caption.lines) {
      ctx.font = tooLong.caption.font;
      assert.ok(ctx.measureText(line).width <= tooLong.caption.maxWidth + 0.06);
    }
    const huge = getShowcaseLayout({ ctx, w, h, portrait, aspect: 4 / 3, caption: CAPTION_LONG_CJK + CAPTION_LONG_CJK, date: "2026 · 12 · 25" });
    assert.ok(huge.caption.truncated, "far over-limit caption is explicitly ellipsized");
    assert.ok(huge.caption.lines[1].endsWith("…"));
    assert.ok(huge.caption.fontSize >= huge.caption.minFontSize);
    for (const line of huge.caption.lines) {
      ctx.font = huge.caption.font;
      assert.ok(ctx.measureText(line).width <= huge.caption.maxWidth + 0.06);
    }

    const shortWord = getShowcaseLayout({ ctx, w, h, portrait, aspect: 4 / 3, caption: CAPTION_LONG_WORD, date: "" });
    assert.ok(shortWord.caption.lines.length <= 2);
    for (const line of shortWord.caption.lines) {
      ctx.font = shortWord.caption.font;
      assert.ok(ctx.measureText(line).width <= shortWord.caption.maxWidth + 0.06);
    }
    const word = getShowcaseLayout({ ctx, w, h, portrait, aspect: 4 / 3, caption: CAPTION_LONG_WORD.repeat(4), date: "" });
    assert.ok(word.caption.lines.length <= 2);
    assert.ok(word.caption.truncated && word.caption.lines[word.caption.lines.length - 1].endsWith("…"));
    for (const line of word.caption.lines) {
      ctx.font = word.caption.font;
      assert.ok(ctx.measureText(line).width <= word.caption.maxWidth + 0.06, "unbroken long word never exceeds caption width");
      assert.equal(line.includes("\n"), false);
    }
  }
});

test("getShowcaseLayout: tall photos shrink the caption; omitted caption/date remove their space; no empty lines", () => {
  const ctx = new FakeContext2D(1920, 1080);
  const wide = getShowcaseLayout({ ctx, w: 1920, h: 1080, aspect: 4 / 3, caption: CAPTION_28, date: "2026", index: 1 });
  const tall = getShowcaseLayout({ ctx, w: 1920, h: 1080, aspect: 9 / 16, caption: CAPTION_28, date: "2026", index: 1 });
  assert.ok(tall.caption.fontSize < wide.caption.fontSize, "narrow card reduces caption size before overflowing");
  assert.ok(tall.caption.fontSize >= tall.caption.minFontSize);
  assert.equal(tall.caption.truncated, false);
  ctx.font = tall.caption.font;
  for (const line of tall.caption.lines) assert.ok(ctx.measureText(line).width <= tall.caption.maxWidth + 0.06);

  const neither = getShowcaseLayout({ ctx, w: 1920, h: 1080, aspect: 4 / 3, caption: "   ", date: "  ", index: 2 });
  const capOnly = getShowcaseLayout({ ctx, w: 1920, h: 1080, aspect: 4 / 3, caption: "冬日", date: "", index: 2 });
  const capDate = getShowcaseLayout({ ctx, w: 1920, h: 1080, aspect: 4 / 3, caption: "冬日", date: "2026 · 12 · 25", index: 2 });
  const twoLines = getShowcaseLayout({ ctx, w: 1920, h: 1080, aspect: 4 / 3, caption: CAPTION_28, date: "", index: 2 });
  assert.equal(neither.caption.lines.length, 0);
  assert.equal(neither.date.y, null);
  assert.ok(neither.sealY !== null && neither.ruleY === null);
  assert.equal(capOnly.date.y, null);
  assert.equal(capOnly.caption.lines.length, 1);
  assert.ok(capOnly.ruleY !== null && capOnly.sealY === null);
  assert.ok(capOnly.chinHeight < capDate.chinHeight, "date adds chin height");
  assert.ok(neither.chinHeight < capOnly.chinHeight, "empty caption leaves no blank line");
  assert.ok(twoLines.caption.lines.length === 2);
  assert.ok(twoLines.chinHeight > capOnly.chinHeight, "two caption lines reserve more room than one");
  assert.ok(capDate.card.height > capOnly.card.height);
  // caption options override photo text; photo text used when options omit them
  const photo = { width: 1000, height: 1000, caption: "照片里的字", date: "2025" };
  const fromPhoto = getShowcaseLayout({ ctx, w: 1920, h: 1080, photo, index: 4 });
  assert.equal(fromPhoto.caption.lines.join(""), "照片里的字");
  assert.equal(fromPhoto.date.text, "2025");
  const overridden = getShowcaseLayout({ ctx, w: 1920, h: 1080, photo, index: 4, caption: "", date: "" });
  assert.equal(overridden.caption.lines.length, 0);
  assert.equal(overridden.date.y, null);
  // no ctx: deterministic conservative fallback still lays out safely
  const noCtx = getShowcaseLayout({ w: 1080, h: 1920, aspect: 3 / 4, caption: CAPTION_LONG_LATIN, date: "2026 · 12 · 25", index: 5 });
  assert.ok(noCtx.caption.lines.length <= 2);
  assert.ok(noCtx.bounds.top >= noCtx.safe.top - 0.65 && noCtx.bounds.bottom <= noCtx.safe.bottom + 0.65);
  assert.ok(noCtx.caption.widths.every((x) => x <= noCtx.caption.maxWidth + 0.06));
});

test("getShowcaseLayout: caption line metrics scale with fake font and dates shrink when long", () => {
  const ctx = new FakeContext2D(1920, 1080);
  const s = getShowcaseLayout({ ctx, w: 1920, h: 1080, aspect: 4 / 3, caption: "短句", date: "这是一个特别特别长的日期字符串用来验证日期不会冲出卡片边缘溢出".repeat(2), index: 0 });
  assert.ok(s.date.truncated || s.date.fontSize < 29);
  for (const line of s.caption.lines) assert.ok(ctx.measureText(line).width > 0);
});

test("getShowcaseLayout robustness sweep: all 8 tilt variants stay inside the stage for extreme aspects and captions", () => {
  const aspects = [9 / 16, 1, 4 / 3, 16 / 9, 3, 0.2];
  const captions = [CAPTION_28, CAPTION_LONG_CJK, CAPTION_LONG_LATIN, CAPTION_LONG_WORD.repeat(4)];
  for (const [w, h, portrait] of [[1920, 1080, false], [1080, 1920, true]]) {
    const ctx = new FakeContext2D(w, h);
    for (let index = 0; index < 8; index++) {
      for (const aspect of aspects) {
        for (let ci = 0; ci < captions.length; ci++) {
          const lay = getShowcaseLayout({ ctx, w, h, portrait, aspect, caption: captions[ci], date: ci % 2 ? "2026 · 12 · 25" : "", index });
          const tag = `${w}x${h} idx=${index} aspect=${aspect} cap#${ci}`;
          assert.ok(lay.bounds.left >= lay.safe.left - 0.65 && lay.bounds.right <= lay.safe.right + 0.65, `${tag}: horizontal bounds`);
          assert.ok(lay.bounds.top >= lay.safe.top - 0.65 && lay.bounds.bottom <= lay.safe.bottom + 0.65, `${tag}: vertical bounds`);
          assert.ok(lay.caption.lines.length <= 2 && lay.caption.fontSize >= lay.caption.minFontSize);
          for (const line of lay.caption.lines) {
            ctx.font = lay.caption.font;
            assert.ok(ctx.measureText(line).width <= lay.caption.maxWidth + 0.06, `${tag}: line width`);
          }
          assert.ok(Number.isFinite(lay.bounds.width) && Number.isFinite(lay.bounds.height));
        }
      }
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Canvas2D rendering (fake recording context)
// ─────────────────────────────────────────────────────────────────────────────

function renderAt(schedule, photos, elapsed, extras = {}) {
  const w = extras.w ?? 1920;
  const h = extras.h ?? 1080;
  const portrait = extras.portrait ?? h > w;
  const ctx = new FakeContext2D(w, h);
  const result = drawPhotoShowcase(ctx, { elapsed, schedule, photos, w, h, portrait, ...extras });
  return { ctx, result, w, h, portrait };
}

test("drawPhotoShowcase: no ctx side effects outside the showcase window or with zero photos", () => {
  for (const [w, h] of [[1920, 1080], [1080, 1920]]) {
    const s = createFilmSchedule(10);
    assert.equal(s.showcaseStart, 8.4);
    assert.equal(s.showcaseEnd, 25.37);
    for (const t of [-1, 0, 1.5, 4.2, 8.3999, s.showcaseStart - 1e-6, s.showcaseEnd, s.showcaseEnd + 0.01, s.showcaseEnd + 4, s.returnStart, s.wishStart, s.totalDuration, s.totalDuration + 2, NaN]) {
      const ctx = new FakeContext2D(w, h);
      const res = drawPhotoShowcase(ctx, { elapsed: t, schedule: s, photos: PHOTOS, w, h, portrait: h > w, anchor: { x: 800, y: 500 } });
      assert.equal(res.drawn, false, `t=${String(t)} outside window`);
      assert.equal(res.index, -1, `t=${String(t)} reports no active photo outside the window`);
      assert.equal(ctx.calls.length, 0, `t=${String(t)} must not touch ctx`);
      assert.equal(ctx.stack.length, 0);
    }
    // the complete 8.4s entrance is never overlaid with photos, including at the old 2.35s assumption
    for (const t of [2.35, 4.2, 6, 8, 8.39]) {
      const ctx = new FakeContext2D(w, h);
      const res = drawPhotoShowcase(ctx, { elapsed: t, schedule: s, photos: PHOTOS, w, h, portrait: h > w, anchor: { x: 800, y: 500 } });
      assert.equal(res.drawn, false, `entrance t=${t} must not draw a photo`);
      assert.equal(res.index, -1);
      assert.equal(res.layout, null);
      assert.equal(ctx.calls.length, 0, `entrance t=${t} must not touch ctx`);
    }
    // exact showcase start: the active index is 0 but the veil envelope is still 0, so nothing is painted yet
    const atStartCtx = new FakeContext2D(w, h);
    const atStart = drawPhotoShowcase(atStartCtx, { elapsed: s.showcaseStart, schedule: s, photos: PHOTOS, w, h, portrait: h > w, anchor: { x: 800, y: 500 } });
    assert.equal(atStart.drawn, false);
    assert.equal(atStart.index, 0);
    assert.equal(atStart.phase, "enter");
    assert.equal(atStart.envelope, 0);
    assert.equal(atStartCtx.calls.length, 0);
    const zero = createFilmSchedule(0);
    for (const t of [0, 2.35, 4.2, 8.4, 8.5, 10, 12, 16.05, 19.65, 25]) {
      const ctx = new FakeContext2D(w, h);
      const res = drawPhotoShowcase(ctx, { elapsed: t, schedule: zero, photos: PHOTOS, w, h, portrait: h > w });
      assert.equal(res.drawn, false, `zero photos t=${t}`);
      assert.equal(ctx.calls.length, 0);
    }
    // missing ctx / malformed options never throw
    assert.equal(drawPhotoShowcase(null, { elapsed: 3, schedule: s, photos: PHOTOS }).drawn, false);
    assert.equal(drawPhotoShowcase({}, { elapsed: 3, schedule: s, photos: PHOTOS }).drawn, false);
    assert.equal(drawPhotoShowcase(new FakeContext2D(w, h), undefined).drawn, false);
  }
});

test("drawPhotoShowcase hold frame: draws the real source once, large, un-cropped and color-accurate in landscape", () => {
  const s = createFilmSchedule(10);
  const t = s.items[0].enterEnd + s.items[0].holdDuration * 0.5;
  assert.ok(t - s.items[0].enterEnd > 0.05 && t < s.items[0].exitStart - 0.05, "sample is safely inside hold");
  const anchor = { x: 1320, y: 520 };
  const { ctx, result, w, h } = renderAt(s, PHOTOS, t, { anchor, w: 1920, h: 1080, portrait: false });
  assert.equal(result.drawn, true);
  assert.equal(result.index, 0);
  assert.equal(result.phase, "hold");
  near(result.envelope, 1, 1e-12);
  assert.equal(ctx.stack.length, 0, "save/restore balanced");
  const calls = ctx.calls.filter((c) => ["save", "restore"].includes(c.type) === false);
  assert.ok(calls.length > 10, "a real frame is painted");
  // one and only one photo draw per frame (no double exposure, no intermediate canvas)
  const images = ctx.callsOf("drawImage");
  assert.equal(images.length, 1, "exactly one drawImage = one hero photo");
  const img = images[0];
  assert.strictEqual(img.source, PHOTOS[0].source, "original source object is passed through");
  assert.equal(img.args.length, 4);
  near(img.globalAlpha, 1, 1e-9, "hold uses opaque photo → accurate real colors");
  assert.equal(img.imageSmoothingQuality, "high");
  const rect = drawImageRect(img);
  const lay = result.layout;
  assert.ok(lay && lay.image.width > 800 && lay.image.height > 600, "4:3 photo at 1080p is large");
  near(img.args[2], lay.image.width, 1e-6);
  near(img.args[3], lay.image.height, 1e-6);
  near(img.args[2] / img.args[3], SOURCE_WIDTH / SOURCE_HEIGHT, 1e-6, "photo fully contained with true aspect");
  for (const corner of rect.points) {
    assert.ok(corner.x > w * 0.05 && corner.x < w * 0.95, `photo corner x=${corner.x} inside frame`);
    assert.ok(corner.y > h * 0.08 && corner.y < h * 0.92, `photo corner y=${corner.y} inside frame`);
  }
  // hold midpoint is the peak of the feather-light breath: compare against the pose, not exactly 1.
  const poseAt = photoShowcaseState(s, t, 0);
  near(scaleFrom(img.matrix), poseAt.scale, 1e-6);
  assert.ok(poseAt.scale > 1 && poseAt.scale <= 1.0061, "hold breath is tiny and controlled");
  // NO transform/clip/filter tricks are applied to the photo: only one image call and the
  // recorded 5-arg destination rect preserves the source aspect. No other drawImage comes from text etc.
  // caption and date drawn with paper ink and serif stacks, inside the paper bounds.
  const texts = ctx.callsOf("fillText");
  const captionCalls = texts.filter((c) => PHOTOS[0].caption.includes(c.text));
  assert.ok(captionCalls.length >= 1);
  for (const c of captionCalls) {
    assert.match(c.font, /italic/);
    assert.match(c.font, /Cormorant Garamond/);
    assert.ok(c.width <= lay.caption.maxWidth + 0.06);
    assert.ok(c.localRect.left >= -lay.card.width / 2 + lay.pad, "caption ink starts inside paper");
    assert.ok(c.localRect.left + c.localRect.width <= lay.card.width / 2 - lay.pad + 0.001, "caption ink ends inside paper");
    assert.ok(c.globalAlpha > 0.99);
  }
  const dateCalls = texts.filter((c) => c.text === PHOTOS[0].date);
  assert.equal(dateCalls.length, 1);
  assert.match(dateCalls[0].font, /Cormorant Garamond/);
  assert.equal(dateCalls[0].letterSpacing, "0.12em");
  // all text left the context with default letterSpacing
  assert.equal(ctx.letterSpacing, "0px");
});

test("drawPhotoShowcase applies pose mathematically to the photo transform (anchor, travel, scale, rotation)", () => {
  const s = createFilmSchedule(10);
  const it = s.items[3];
  for (const [pFrac, label] of [[0.1, "early enter"], [0.4, "mid enter"], [0.75, "late enter"]]) {
    const t = it.start + it.enterDuration * pFrac;
    const pose = photoShowcaseState(s, t, 3);
    const anchor = { x: 1400, y: 500 };
    const { ctx, result, w, h } = renderAt(s, PHOTOS.slice(0, 10), t, { w: 1920, h: 1080, portrait: false, anchor });
    assert.equal(result.drawn, true, label);
    assert.equal(result.index, 3);
    assert.equal(result.phase, "enter");
    const lay = result.layout;
    const images = ctx.callsOf("drawImage");
    assert.equal(images.length, 1);
    const img = images[0];
    assert.strictEqual(img.source, PHOTOS[3].source);
    drawImageRect(img);
    const ex = anchor.x + (lay.hero.x - anchor.x) * pose.travel + pose.driftX * Math.min(w, h);
    const ey = anchor.y + (lay.hero.y - anchor.y) * pose.travel + pose.driftY * Math.min(w, h);
    // matrix.e/f is the card's local origin (card center) after translate/rotate/scale
    near(img.matrix.e, ex, 1e-5, `${label} card center x`);
    near(img.matrix.f, ey, 1e-5, `${label} card center y`);
    near(scaleFrom(img.matrix), pose.scale, 1e-6, `${label} scale`);
    near(rotationsFrom(img.matrix), pose.rotation, 1e-9, `${label} rotation`);
    near(img.globalAlpha, pose.opacity, 1e-9, "envelope complete at sample times");
    assert.ok(pose.scale < 1 && pose.scale > SHOWCASE_START_SCALE, `${label} is in-flight`);
    assert.ok(pose.travel < 1);
    // distance to anchor shrinks during enter
    const d = Math.hypot(img.matrix.e - anchor.x, img.matrix.f - anchor.y);
    assert.ok(d < Math.hypot(lay.hero.x - anchor.x, lay.hero.y - anchor.y));
    // in-flight outer bounds still inside canvas (even with twist + scale)
    const topLeft = transformPoint(img.matrix, lay.card.x, lay.card.y);
    const botRight = transformPoint(img.matrix, lay.card.x + lay.card.width, lay.card.y + lay.card.height);
    assert.ok(topLeft.x > 0 && topLeft.y > 0 && botRight.x < w && botRight.y < h, `${label} card on canvas`);
  }
  // exit mirrors enter: returns toward the same anchor, shrinks and fades
  for (const qFrac of [0.2, 0.5, 0.8]) {
    const t = it.exitStart + it.exitDuration * qFrac;
    const pose = photoShowcaseState(s, t, 3);
    const anchor = { x: 300, y: 240 };
    const { ctx, result, w, h } = renderAt(s, PHOTOS.slice(0, 10), t, { w: 1920, h: 1080, portrait: false, anchor });
    assert.equal(result.phase, "exit");
    const lay = result.layout;
    const img = ctx.callsOf("drawImage")[0];
    assert.ok(img, "still drawn while exiting");
    drawImageRect(img);
    const ex = anchor.x + (lay.hero.x - anchor.x) * pose.travel + pose.driftX * Math.min(w, h);
    const ey = anchor.y + (lay.hero.y - anchor.y) * pose.travel + pose.driftY * Math.min(w, h);
    near(img.matrix.e, ex, 1e-5, `exit ${qFrac} card center x`);
    near(img.matrix.f, ey, 1e-5, `exit ${qFrac} card center y`);
    near(scaleFrom(img.matrix), pose.scale, 1e-6);
    near(rotationsFrom(img.matrix), pose.rotation, 1e-9);
    near(img.globalAlpha, pose.opacity, 1e-9);
    assert.ok(pose.scale < 1 && pose.travel < 1);
    assert.ok(Math.hypot(img.matrix.e - anchor.x, img.matrix.f - anchor.y) < Math.hypot(lay.hero.x - anchor.x, lay.hero.y - anchor.y));
  }
  // anchor aliases all behave the same; default stays relative to the frame
  const tMid = s.items[0].start + s.items[0].enterDuration * 0.45;
  const anchor = { x: 1210, y: 430 };
  const a = renderAt(s, PHOTOS, tMid, { anchor, w: 1920, h: 1080, portrait: false });
  const b = renderAt(s, PHOTOS, tMid, { origin: anchor, w: 1920, h: 1080, portrait: false });
  const c = renderAt(s, PHOTOS, tMid, { source: anchor, w: 1920, h: 1080, portrait: false });
  for (const other of [b, c]) {
    const ma = a.ctx.callsOf("drawImage")[0].matrix;
    const mb = other.ctx.callsOf("drawImage")[0].matrix;
    near(ma.e, mb.e, 1e-9);
    near(ma.f, mb.f, 1e-9);
  }
  const def = renderAt(s, PHOTOS, tMid, { w: 1920, h: 1080, portrait: false });
  const md = def.ctx.callsOf("drawImage")[0].matrix;
  assert.ok(md.e > 0 && md.e < 1920 && md.f > 0 && md.f < 1080);
  // default landscape anchor is on the tree side, default portrait anchor is centred
  const defP = renderAt(s, PHOTOS, tMid, { w: 1080, h: 1920, portrait: true });
  const mp = defP.ctx.callsOf("drawImage")[0].matrix;
  const poseP = photoShowcaseState(s, tMid, 0);
  const layP = getShowcaseLayout({ ctx: defP.ctx, w: 1080, h: 1920, portrait: true, photo: PHOTOS[0], index: 0, tilt: poseP.tilt });
  near(mp.e, 540 + (layP.hero.x - 540) * poseP.travel + poseP.driftX * 1080, 1e-4);
});

test("drawPhotoShowcase: dense scrub over the whole showcase never draws two photos or misses an active frame", () => {
  const s = createFilmSchedule(10);
  const N = 10;
  for (let k = 0; k < 260; k++) {
    const t = s.showcaseStart + ((s.showcaseEnd - s.showcaseStart) * k) / 260;
    const { ctx, result } = renderAt(s, PHOTOS.slice(0, N), t, { w: 1920, h: 1080, portrait: false, anchor: { x: 1300, y: 520 } });
    const images = ctx.callsOf("drawImage");
    assert.ok(images.length <= 1, `t=${t.toFixed(3)} drew ${images.length} photos`);
    const active = showcasePhotoIndex(s, t);
    assert.ok(active >= 0 && active < N);
    const pose = photoShowcaseState(s, t, active);
    if (pose.opacity > 0.002) {
      assert.equal(images.length, 1, `t=${t.toFixed(3)} active opacity=${pose.opacity} should draw one photo`);
      assert.strictEqual(images[0].source, PHOTOS[active].source, `t=${t.toFixed(3)} draws the active index`);
      assert.equal(result.index, active);
    } else {
      assert.equal(images.length, 0, `t=${t.toFixed(3)} zero opacity means no drawImage`);
    }
    assert.equal(ctx.stack.length, 0, "balanced save/restore on every frame");
    assert.equal(ctx.globalAlpha, 1);
    assert.equal(ctx.letterSpacing, "0px");
  }
});

test("drawPhotoShowcase: portrait (1080×1920) hero fits with margins, shows chrome, and keeps captions inside the paper", () => {
  const portraitPhotos = [
    { source: new FakeImage(1800, 2400, "portrait34"), caption: "雪落在圣诞树上的那一夜我们把整个冬天轻轻折进这封信里", date: "2026 · 12 · 25" },
    { source: new FakeImage(2400, 1800, "landscape43"), caption: "冬夜很长，幸好有你们在", date: "2026 · 12 · 25" },
  ];
  const s = createFilmSchedule(2);
  for (let i = 0; i < 2; i++) {
    const it = s.items[i];
    const t = it.enterEnd + it.holdDuration * 0.5;
    const { ctx, result, w, h } = renderAt(s, portraitPhotos, t, { w: 1080, h: 1920, portrait: true, anchor: { x: 540, y: 1040 } });
    assert.equal(result.drawn, true);
    const lay = result.layout;
    assert.equal(lay.portrait, true);
    const images = ctx.callsOf("drawImage");
    assert.equal(images.length, 1);
    assert.strictEqual(images[0].source, portraitPhotos[i].source);
    const rect = drawImageRect(images[0]);
    for (const corner of rect.points) {
      assert.ok(corner.x >= 20 && corner.x <= w - 20, `portrait photo corner x=${corner.x.toFixed(1)} has margin`);
      assert.ok(corner.y >= 30 && corner.y <= h - 30, `portrait photo corner y=${corner.y.toFixed(1)} has margin`);
    }
    const rawAspect = portraitPhotos[i].source.width / portraitPhotos[i].source.height;
    near(images[0].args[2] / images[0].args[3], rawAspect, 1e-6, "portrait draw keeps raw aspect");
    if (i === 0) assert.ok(images[0].args[3] / h >= 0.52, "3:4 portrait photo is large in vertical film");
    else assert.ok(images[0].args[2] / w >= 0.75, "4:3 photo is large in vertical film");
    // paper card (rotated) stays in frame with margin — check via its local corners through the photo matrix (same transform)
    const m = images[0].matrix;
    const paper = transformRect(m, lay.card.x, lay.card.y, lay.card.width, lay.card.height);
    for (const corner of paper.points) {
      assert.ok(corner.x >= 8 && corner.x <= w - 8, `paper corner x=${corner.x.toFixed(1)} inside vertical frame`);
      assert.ok(corner.y >= 8 && corner.y <= h - 8, `paper corner y=${corner.y.toFixed(1)} inside vertical frame`);
    }
    // chrome: chapter + counter, centred near the bottom, below the card
    const texts = ctx.callsOf("fillText");
    const counter = texts.find((c) => c.text === `0${i + 1} / 02`);
    assert.ok(counter, "portrait counter present");
    const chapter = texts.find((c) => c.text === SHOWCASE_CHAPTER);
    assert.ok(chapter, "portrait chapter present");
    assert.ok(chapter.width > 200);
    assert.ok(chapter.fontSize >= 22, "chapter legible at 1080p");
    for (const c of [counter, chapter]) {
      assert.ok(c.bbox.left > 30 && c.bbox.right < w - 30, "chrome inside horizontal margins");
      assert.ok(c.bbox.top > paper.bottom, "chrome sits below paper card");
      assert.ok(c.bbox.bottom < h - 20, "chrome above frame bottom");
    }
    assert.ok(counter.bbox.top > chapter.bbox.bottom, "portrait counter below chapter");
    assert.ok(Math.abs((counter.bbox.left + counter.bbox.right) / 2 - w / 2) < 12, "portrait counter centered");
    // captions inside the card horizontally
    const captionCalls = texts.filter((c) => portraitPhotos[i].caption.includes(c.text) && c.text !== SHOWCASE_CHAPTER);
    assert.ok(captionCalls.length >= 1);
    for (const c of captionCalls) {
      assert.ok(c.width <= lay.caption.maxWidth + 0.06);
      assert.ok(c.localRect.left >= -lay.card.width / 2 + lay.pad - 0.001);
      assert.ok(c.localRect.left + c.localRect.width <= lay.card.width / 2 - lay.pad + 0.001);
    }
  }
});

test("drawPhotoShowcase landscape chrome: chapter, two-digit counter and label sit below the card without overlapping", () => {
  const s = createFilmSchedule(10);
  const t = s.items[2].enterEnd + s.items[2].holdDuration * 0.5;
  const { ctx, result, w, h } = renderAt(s, PHOTOS, t, { w: 1920, h: 1080, portrait: false });
  assert.equal(result.index, 2);
  const texts = ctx.callsOf("fillText");
  const counter = texts.find((c) => c.text === "03 / 10");
  const chapter = texts.find((c) => c.text === SHOWCASE_CHAPTER);
  const label = texts.find((c) => c.text === "A MOMENT, HELD IN LIGHT");
  assert.ok(counter && chapter && label, "landscape chrome has counter, chapter, quiet label");
  assert.match(chapter.font, /(STSong|Songti SC|SimSun)/);
  assert.match(chapter.font, /Cormorant Garamond/);
  assert.match(counter.font, /Cormorant Garamond/);
  assert.ok(chapter.fontSize >= 20, "chapter is readable at 1080p");
  // compute the paper AABB from the transformed photo matrix (same card transform)
  const m = ctx.callsOf("drawImage")[0].matrix;
  const lay = result.layout;
  const paper = transformRect(m, lay.card.x, lay.card.y, lay.card.width, lay.card.height);
  for (const c of [counter, chapter, label]) {
    assert.ok(c.bbox.top > paper.bottom + 4, `${c.text} sits below the card (chrome top ${c.bbox.top.toFixed(1)} vs card bottom ${paper.bottom.toFixed(1)})`);
    assert.ok(c.bbox.left > 60 && c.bbox.right < w - 60, "chrome keeps outer margin");
    assert.ok(c.bbox.bottom < h - 10);
  }
  assert.ok(counter.bbox.left < chapter.bbox.left && chapter.bbox.right < label.bbox.left, "left counter / center chapter / right label do not collide");
  assert.ok(Math.abs((chapter.bbox.left + chapter.bbox.right) / 2 - w / 2) < 40, "chapter is centered as a group");
  near(counter.bbox.left, Math.round(w * 0.058), 2, "counter starts at editorial margin");
  near(label.bbox.right, w - Math.round(w * 0.058), 12, "label is right aligned to margin (tracking accounts for last gap)");
  // drawShowcaseChrome is exported and standalone; a second manual call would duplicate — check it works on its own
  const ctx2 = new FakeContext2D(w, h);
  const ok = drawShowcaseChrome(ctx2, { elapsed: t, schedule: s, w, h, portrait: false });
  assert.equal(ok, true);
  assert.equal(ctx2.stack.length, 0);
  assert.ok(ctx2.callsOf("fillText").some((c) => c.text === "03 / 10"));
  // outside the window, standalone chrome is a no-op
  const ctx3 = new FakeContext2D(w, h);
  assert.equal(drawShowcaseChrome(ctx3, { elapsed: s.showcaseEnd, schedule: s, w, h, portrait: false }), false);
  assert.equal(ctx3.calls.length, 0);
  // counter advances with elapsed
  const last = renderAt(s, PHOTOS, s.items[9].enterEnd + s.items[9].holdDuration * 0.3, { w: 1920, h: 1080, portrait: false });
  assert.ok(last.ctx.callsOf("fillText").some((c) => c.text === "10 / 10"));
});

test("drawPhotoShowcase: missing photo/source degrades gracefully (veil+chrome, no throw); single-photo mode honors index", () => {
  const s = createFilmSchedule(3);
  const t1 = s.items[1].enterEnd + s.items[1].holdDuration * 0.3;
  // photo without a source: no drawImage but still safe and chrome present
  const t0 = s.items[0].enterEnd + s.items[0].holdDuration * 0.3;
  const noSrc = renderAt(s, [{ caption: "无图" }, PHOTOS[0], PHOTOS[1]], t0, { w: 1920, h: 1080, portrait: false });
  assert.equal(noSrc.result.drawn, false);
  assert.equal(noSrc.ctx.callsOf("drawImage").length, 0);
  assert.ok(noSrc.ctx.callsOf("fillText").some((c) => c.text === "01 / 03"));
  assert.equal(noSrc.ctx.stack.length, 0);
  // insufficient photos array: no throw, still no double draw, chrome keeps timeline
  const short = renderAt(s, [PHOTOS[0]], t1, { w: 1920, h: 1080, portrait: false });
  assert.equal(short.result.drawn, false);
  assert.equal(short.ctx.stack.length, 0);
  // single photo mode: photo + index who is in hold
  const idx = showcasePhotoIndex(s, t1);
  assert.equal(idx, 1);
  const single = renderAt(s, undefined, t1, { photo: PHOTOS[1], index: idx, w: 1920, h: 1080, portrait: false });
  assert.equal(single.result.drawn, true);
  assert.equal(single.result.index, 1);
  assert.strictEqual(single.ctx.callsOf("drawImage")[0].source, PHOTOS[1].source);
  // single photo mode without index uses the schedule's active index
  const singleAuto = renderAt(s, undefined, t1, { photo: PHOTOS[1], w: 1920, h: 1080, portrait: false });
  assert.equal(singleAuto.result.index, 1);
  assert.equal(singleAuto.result.drawn, true);
  // mismatched index at another photo's hold → that index is done, nothing drawn (documents contract)
  const mismatch = renderAt(s, undefined, t1, { photo: PHOTOS[1], index: 0, w: 1920, h: 1080, portrait: false });
  assert.equal(mismatch.result.drawn, false);
  assert.equal(mismatch.ctx.callsOf("drawImage").length, 0);
  assert.equal(mismatch.ctx.stack.length, 0);
});

test("drawPhotoShowcase: no caption/date draws no empty strings and no date text; omitted fields work with real-ish photos", () => {
  const s = createFilmSchedule(1);
  const t = s.items[0].enterEnd + s.items[0].holdDuration * 0.4;
  const photo = { source: new FakeImage(1200, 1200, "square"), caption: "", date: "" };
  const { ctx, result } = renderAt(s, [photo], t, { w: 1920, h: 1080, portrait: false });
  assert.equal(result.drawn, true);
  assert.equal(result.layout.caption.lines.length, 0);
  assert.equal(result.layout.date.y, null);
  const texts = ctx.callsOf("fillText");
  assert.equal(texts.some((c) => c.text.trim() === ""), false, "never draws empty caption/date lines");
  assert.ok(texts.some((c) => c.text === "01 / 01"));
  assert.ok(texts.some((c) => c.text === SHOWCASE_CHAPTER));
  // only chrome text exists (3 calls in landscape), no caption/date/rule text
  assert.equal(texts.some((c) => c.text === "03 / 10" || /2026/.test(c.text)), false);
  assert.equal(ctx.callsOf("drawImage").length, 1);
  assert.ok(Array.from(ctx.callsOf("fillText")).every((c) => c.text.length > 0));
});

test("drawPhotoShowcase: long captions in live render stay inside the paper at both orientations", () => {
  const s = createFilmSchedule(1);
  const t = s.items[0].enterEnd + s.items[0].holdDuration * 0.4;
  for (const [w, h, portrait] of [[1920, 1080, false], [1080, 1920, true]]) {
    for (const [aspect, caption] of [[4 / 3, CAPTION_LONG_CJK], [4 / 3, CAPTION_LONG_LATIN], [9 / 16, CAPTION_28], [9 / 16, CAPTION_LONG_WORD], [3 / 1, CAPTION_LONG_CJK], [1 / 4, CAPTION_LONG_CJK]]) {
      const photo = { source: new FakeImage(Math.round(aspect * 1000), 1000), caption, date: "2026 · 12 · 25" };
      const { ctx, result } = renderAt(s, [photo], t, { w, h, portrait });
      assert.equal(result.drawn, true);
      const lay = result.layout;
      const texts = ctx.callsOf("fillText");
      const capCalls = texts.filter((c) => caption.includes(c.text) && c.text !== SHOWCASE_CHAPTER);
      assert.ok(capCalls.length >= 1 && capCalls.length <= 2, "at most two caption lines are drawn");
      assert.equal(capCalls.some((c) => c.text.includes("\n")), false);
      for (const c of capCalls) {
        assert.ok(c.width <= lay.caption.maxWidth + 0.06, `caption width ${c.width} ≤ ${lay.caption.maxWidth}`);
        assert.ok(c.width <= lay.card.width - 2 * lay.pad - 1 + 0.1, "caption ink within paper");
        assert.ok(c.localRect.left >= -lay.card.width / 2 + lay.pad - 0.001);
        assert.ok(c.localRect.left + c.localRect.width <= lay.card.width / 2 - lay.pad + 0.001);
        // caption must be below the photo rectangle (never over a face)
        assert.ok(c.localRect.top + 1 >= lay.image.y + lay.image.height - lay.caption.lineHeight * 0.3, "caption below the photo");
      }
      assert.ok(ctx.callsOf("drawImage").length === 1);
      assert.equal(ctx.stack.length, 0);
    }
  }
});

test("drawPhotoShowcase: reduced mode keeps the hero photo/veil/chrome but drops dust, trail and outer sparkles", () => {
  const s = createFilmSchedule(3);
  const t = s.items[0].start + s.items[0].enterDuration * 0.45;
  const full = renderAt(s, PHOTOS.slice(0, 3), t, { w: 1920, h: 1080, portrait: false, anchor: { x: 1300, y: 520 } });
  const calm = renderAt(s, PHOTOS.slice(0, 3), t, { w: 1920, h: 1080, portrait: false, anchor: { x: 1300, y: 520 }, reduced: true });
  assert.equal(calm.result.drawn, true);
  assert.strictEqual(calm.ctx.callsOf("drawImage")[0].source, PHOTOS[0].source);
  assert.ok(calm.ctx.calls.length < full.ctx.calls.length, "reduced frame has fewer decorative drawing calls");
  assert.ok(full.ctx.calls.filter((c) => c.type === "fill" && c.path.length <= 2 && c.path[0]?.op === "arc").length > 0, "full mode has glowing dust/flare circles");
  const fullMid = renderAt(s, PHOTOS.slice(0, 3), s.items[0].enterEnd + s.items[0].holdDuration * 0.4, { w: 1920, h: 1080, portrait: false });
  const calmMid = renderAt(s, PHOTOS.slice(0, 3), s.items[0].enterEnd + s.items[0].holdDuration * 0.4, { w: 1920, h: 1080, portrait: false, reduced: true });
  assert.ok(calmMid.ctx.calls.length < fullMid.ctx.calls.length, "reduced hold has no drifting dust/outer glints");
  assert.equal(calmMid.ctx.stack.length, 0);
  assert.ok(calmMid.ctx.callsOf("fillText").some((c) => c.text === SHOWCASE_CHAPTER));
});

test("drawPhotoShowcase: caller's ctx state is fully restored and entry/exit are scrubbable and deterministic", () => {
  const s = createFilmSchedule(4);
  const times = [s.items[0].start + s.items[0].enterDuration * 0.35, s.items[1].enterEnd + s.items[1].holdDuration * 0.3, s.showcaseEnd - 0.01];
  for (const tm of times) {
    const ctx = new FakeContext2D(1920, 1080);
    ctx.globalAlpha = 0.8;
    ctx.font = "17px Arial";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.letterSpacing = "3px";
    ctx.fillStyle = "#123456";
    ctx.strokeStyle = "#654321";
    ctx.lineWidth = 7;
    ctx.imageSmoothingEnabled = false;
    ctx.imageSmoothingQuality = "low";
    ctx.translate(0.0001, 0.0001);
    const before = { ...ctx.matrix };
    const res = drawPhotoShowcase(ctx, { elapsed: tm, schedule: s, photos: PHOTOS.slice(0, 4), w: 1920, h: 1080, portrait: false, anchor: { x: 1200, y: 500 } });
    assert.equal(ctx.stack.length, 0, "no leaked save()");
    assert.deepEqual({ ...ctx.matrix }, before, "caller transform untouched");
    assert.equal(ctx.globalAlpha, 0.8);
    assert.equal(ctx.font, "17px Arial");
    assert.equal(ctx.textAlign, "left");
    assert.equal(ctx.textBaseline, "alphabetic");
    assert.equal(ctx.letterSpacing, "3px");
    assert.equal(ctx.fillStyle, "#123456");
    assert.equal(ctx.strokeStyle, "#654321");
    assert.equal(ctx.lineWidth, 7);
    assert.equal(ctx.imageSmoothingEnabled, false);
    assert.equal(ctx.imageSmoothingQuality, "low");
    if (res.drawn) {
      const img = ctx.callsOf("drawImage")[0];
      assert.ok(img.globalAlpha <= 0.8 + 1e-9, "original globalAlpha caps the whole photo");
    }
    // determinism / scrub-order independence
    const ctxA = new FakeContext2D(1920, 1080);
    drawPhotoShowcase(ctxA, { elapsed: tm, schedule: s, photos: PHOTOS.slice(0, 4), w: 1920, h: 1080, portrait: false, anchor: { x: 1200, y: 500 } });
    const other = new FakeContext2D(1920, 1080);
    drawPhotoShowcase(other, { elapsed: s.showcaseStart + 0.2, schedule: s, photos: PHOTOS.slice(0, 4), w: 1920, h: 1080, portrait: false });
    const ctxB = new FakeContext2D(1920, 1080);
    drawPhotoShowcase(ctxB, { elapsed: tm, schedule: s, photos: PHOTOS.slice(0, 4), w: 1920, h: 1080, portrait: false, anchor: { x: 1200, y: 500 } });
    assert.deepEqual(ctxA.calls, ctxB.calls, "same elapsed → same draw calls (scrubbable)");
  }
});

test("drawPhotoShowcase: photo layer stays beneath all overlays; warm paper/shadows exist; only authorized 2D calls happen", () => {
  const s = createFilmSchedule(2);
  const t = s.items[0].enterEnd + s.items[0].holdDuration * 0.4;
  const { ctx, result } = renderAt(s, PHOTOS.slice(0, 2), t, { w: 1920, h: 1080, portrait: false });
  const types = new Set(ctx.calls.map((c) => c.type));
  const allowed = new Set(["save", "restore", "fillRect", "strokeRect", "beginPath", "moveTo", "lineTo", "quadraticCurveTo", "arc", "closePath", "fill", "stroke", "clip", "drawImage", "fillText"]);
  for (const type of types) assert.ok(allowed.has(type), `unexpected 2D call: ${type}`);
  const imgIdx = ctx.calls.findIndex((c) => c.type === "drawImage");
  assert.ok(imgIdx > 20, "veil, shadow and paper are painted before the photograph");
  // after the photo, only border strokes / star pin shapes / text / outer sparkles — no full-canvas fillRect
  const after = ctx.calls.slice(imgIdx + 1);
  assert.equal(after.some((c) => c.type === "fillRect"), false, "nothing tints or covers the photo after it is drawn");
  assert.equal(after.filter((c) => c.type === "drawImage").length, 0, "no second image drawn over the photo");
  // all gradients are well-formed with valid stops
  const grads = ctx.calls.filter((c) => c.fillStyle instanceof FakeGradient).map((c) => c.fillStyle);
  assert.ok(grads.length >= 5);
  for (const g of grads) {
    assert.ok(g.stops.length >= 2, "gradient has at least two stops");
    for (const st of g.stops) assert.ok(Number.isFinite(st.offset) && st.offset >= 0 && st.offset <= 1);
  }
  // dim veil covers the full canvas before the card and is gentle at the top brand band
  const veil = ctx.calls.find((c) => c.type === "fillRect" && c.w === 1920 && c.h === 1080);
  assert.ok(veil && veil.fillStyle instanceof FakeGradient);
  const first = veil.fillStyle.stops[0].color;
  assert.match(first, /rgba\(3,6,16,0\.0[0-9]+\)/, "brand band protection keeps top wash light");
  // warm paper gradient & text colors
  const fills = ctx.calls.filter((c) => c.type === "fill" && typeof c.fillStyle === "string");
  assert.ok(fills.length > 0);
  const paperGrad = ctx.calls.find((c) => c.type === "fill" && c.fillStyle instanceof FakeGradient && c.fillStyle.stops.some((st) => st.color === "#fffdf7"));
  assert.ok(paperGrad, "warm ivory paper gradient is painted");
  assert.equal(result.phase, "hold");
});

test("drawPhotoShowcase: all photos use full source, dates optional, captions with flags/emoji stay finite", () => {
  const s = createFilmSchedule(4);
  const photos = [
    { source: new FakeImage(2400, 1350, "wide"), caption: "🎄 Merry Christmas & 新年快乐", date: "25 Dec 2026" },
    { source: new FakeImage(900, 1600, "tall"), caption: "Only a caption, no date" },
    { source: new FakeImage(500, 500, "sq"), date: "2026" },
    { source: new FakeImage(1800, 1200, "regular"), caption: "Long caption ".repeat(4).trim(), date: "" },
  ];
  for (let i = 0; i < 4; i++) {
    const it = s.items[i];
    const t = it.enterEnd + it.holdDuration * 0.3;
    const { ctx, result } = renderAt(s, photos, t, { w: i % 2 === 0 ? 1920 : 1080, h: i % 2 === 0 ? 1080 : 1920, portrait: i % 2 === 1 });
    assert.equal(result.drawn, true, `photo ${i}`);
    const images = ctx.callsOf("drawImage");
    assert.equal(images.length, 1);
    assert.strictEqual(images[0].source, photos[i].source);
    const rawW = photos[i].source.width;
    const rawH = photos[i].source.height;
    near(images[0].args[2] / images[0].args[3], rawW / rawH, 1e-6, "draw args match source aspect for every photo");
    const texts = ctx.callsOf("fillText");
    assert.equal(texts.some((c) => c.text.trim() === ""), false, "no empty lines are drawn");
    for (const c of texts) {
      assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.width));
      assert.ok(c.bbox.left >= 0 && c.bbox.right <= (i % 2 === 0 ? 1920 : 1080), "all text stays on canvas horizontally");
    }
    assert.equal(ctx.stack.length, 0);
  }
});
