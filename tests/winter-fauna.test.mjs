// Static + fake-DOM tests for js/winter-fauna.js (no browser, no Three.js runtime needed).
import test from "node:test";
import assert from "node:assert/strict";
import {
  FAUNA_LIMITS,
  FAUNA_SUMMARY,
  GILT_DEER_PALETTE,
  GILT_DEER_STYLES,
  createFaunaRng,
  createWinterFauna,
  faunaFade,
  faunaPreset,
  faunaProjectionBasis,
  faunaScreenToLocal,
  faunaSlotRect,
  getFaunaSlots,
  giltDeerPose,
  giltDeerTwinkle,
  giltDetailPlan,
  normalizeFaunaQuality,
} from "../js/winter-fauna.js";

const DEER_IDS = new Set(["far", "doe", "stag", "fawn", "fawnMini", "stagMini"]);
const WIDE_ASPECTS = [1.0, 1.25, 1.6, 16 / 9, 2.0, 2.4];
const PORTRAIT_ASPECTS = [0.4, 0.44, 0.46, 0.5, 0.6, 0.8];
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

function hexLum(hex) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function hexHsv(hex) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return { s: max === 0 ? 0 : (max - min) / max, v: max };
}

test("normalizeFaunaQuality: aliases, whitespace/case and safe fallback", () => {
  for (const q of ["low", "LOW", " minimal ", "0", "potato"]) assert.equal(normalizeFaunaQuality(q), "low");
  for (const q of ["balanced", "MEDIUM", "mid", "1"]) assert.equal(normalizeFaunaQuality(q), "balanced");
  for (const q of ["high", " HIGH ", "2", "", null, undefined, "ultra", 42]) assert.equal(normalizeFaunaQuality(q), "high");
});

test("faunaPreset: wide/portrait threshold and invalid fallback", () => {
  assert.equal(faunaPreset(FAUNA_LIMITS.WIDE_MIN_ASPECT), "wide");
  assert.equal(faunaPreset(FAUNA_LIMITS.WIDE_MIN_ASPECT - 1e-6), "portrait");
  assert.equal(faunaPreset(16 / 9), "wide");
  assert.equal(faunaPreset(0.46), "portrait");
  for (const bad of [0, -1, NaN, Infinity, null, undefined, "x", 0.001]) assert.equal(faunaPreset(bad), "wide");
});

test("faunaFade: galaxy/intro/dim envelopes stay clamped and monotone", () => {
  near(faunaFade(0, 1, 1), 1);
  near(faunaFade(FAUNA_LIMITS.GALAXY_START, 1, 1), 1);
  near(faunaFade(FAUNA_LIMITS.GALAXY_END, 1, 1), 0);
  near(faunaFade(1, 1, 1), 0);
  near(faunaFade(FAUNA_LIMITS.GALAXY_START, 0, 1), FAUNA_LIMITS.INTRO_MIN_ALPHA);
  near(faunaFade(0, 0, 0.5), FAUNA_LIMITS.INTRO_MIN_ALPHA * 0.5);
  near(faunaFade(0, 1, 0.25), 0.25);
  // invalid inputs fall back to galaxy=0, intro=1, dim=1
  near(faunaFade(NaN, undefined, "nope"), 1);
  near(faunaFade(0, null, 1), FAUNA_LIMITS.INTRO_MIN_ALPHA, 1e-12);
  near(faunaFade(-5, 2, 2), 1);
  near(faunaFade("0.3", "1", "1"), faunaFade(0.3, 1, 1));

  let prev = 1;
  for (let i = 0; i <= 60; i++) {
    const g = (i / 60) * 0.8;
    const v = faunaFade(g, 1, 1);
    assert.ok(v <= prev + 1e-12 && v >= 0 && v <= 1);
    prev = v;
  }
  let prevIntro = 0;
  for (let i = 0; i <= 30; i++) {
    const v = faunaFade(0, i / 30, 1);
    assert.ok(v >= prevIntro - 1e-12 && v >= FAUNA_LIMITS.INTRO_MIN_ALPHA && v <= 1 + 1e-12);
    prevIntro = v;
  }
});

test("faunaProjectionBasis / faunaScreenToLocal: zoom, lens offset and exact round-trip", () => {
  const out = [0, 0, 0, 0];
  assert.equal(faunaProjectionBasis(41, 1.6, 1, null, out), out);
  const top = Math.tan(41 * (Math.PI / 180) * 0.5);
  near(out[0], 1 / (top * 1.6));
  near(out[1], 1 / top);
  near(out[2], 0);
  near(out[3], 0);

  const zoomed = faunaProjectionBasis(41, 1.6, 2, null);
  near(zoomed[0], out[0] * 2);
  near(zoomed[1], out[1] * 2);

  // Invalid arguments clamp to safe defaults rather than producing NaN.
  const bad = faunaProjectionBasis(NaN, -1, 0, null);
  assert.ok(bad.every(Number.isFinite));
  near(bad[0], 1 / (Math.tan(41 * (Math.PI / 180) * 0.5) * 1.6));
  const clampedLow = faunaProjectionBasis(1, 1.6, 1, null);
  near(clampedLow[0], 1 / (Math.tan(5 * (Math.PI / 180) * 0.5) * 1.6));

  const view = { enabled: true, fullWidth: 1600, fullHeight: 1000, width: 1300, height: 900, offsetX: 140, offsetY: -30 };
  const b = faunaProjectionBasis(38, 1.36, 1.14, view);
  assert.ok(b.every(Number.isFinite));
  assert.notEqual(b[2], 0);
  assert.notEqual(b[3], 0);

  const cases = [
    [0.41, 0.73, 33.6, 41, 1.6, 1, null],
    [0.793, 0.754, 33.2, 41, 1.6, 1.35, view],
    [0.12, 0.33, 35.8, 55, 0.46, 0.8, null],
    [0.9, 0.2, 20, 38, 2.2, 2.1, view],
  ];
  for (const [sx, sy, depth, fov, aspect, zoom, v] of cases) {
    const p = faunaScreenToLocal(sx, sy, depth, fov, aspect, zoom, null, v);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
    near(p.z, -Math.abs(depth));
    const basis = faunaProjectionBasis(fov, aspect, zoom, v);
    const d = Math.abs(depth);
    const ndcX = (basis[0] * p.x) / d - basis[2];
    const ndcY = (basis[1] * p.y) / d - basis[3];
    near(0.5 + 0.5 * ndcX, sx, 1e-9);
    near(0.5 - 0.5 * ndcY, sy, 1e-9);
  }
  const reused = { x: 0, y: 0, z: 0 };
  assert.equal(faunaScreenToLocal(0.5, 0.5, 33, 41, 1.6, 1, reused), reused);
  near(reused.x, 0, 1e-12);
  near(reused.y, 0, 1e-12);
});

test("createFaunaRng: deterministic, seed-sensitive, uniform range", () => {
  const a = createFaunaRng(20261225);
  const b = createFaunaRng(20261225);
  const c = createFaunaRng("other-seed");
  let same = 0;
  for (let i = 0; i < 64; i++) {
    const x = a();
    const y = b();
    assert.equal(x, y);
    assert.ok(x >= 0 && x < 1);
    if (x === c()) same++;
  }
  assert.ok(same < 5);
});

test("FAUNA_SUMMARY, quality tiers and layout counts", () => {
  assert.equal(FAUNA_SUMMARY.name, "winter-fauna");
  assert.equal(FAUNA_SUMMARY.version, "1.3.0");
  assert.deepEqual(FAUNA_SUMMARY.wide.deer, [4, 3, 2]);
  assert.deepEqual(FAUNA_SUMMARY.portrait.deer, [2, 2, 2]);
  assert.deepEqual(FAUNA_SUMMARY.wide.cabins, [3, 2, 1]);
  assert.deepEqual(FAUNA_SUMMARY.portrait.cabins, [1, 1, 1]);
  assert.deepEqual(FAUNA_SUMMARY.wide.order, ["high", "balanced", "low"]);
  assert.deepEqual(FAUNA_SUMMARY.portrait.order, ["high", "balanced", "low"]);

  for (const preset of ["wide", "portrait"]) {
    const slots = getFaunaSlots(preset);
    assert.equal(new Set(slots.map((s) => s.actor)).size, slots.length, "actors must be unique per preset");
    for (let rank = 0; rank < 3; rank++) {
      const visible = slots.filter((s) => (s.rank || 0) <= rank);
      const deer = visible.filter((s) => DEER_IDS.has(s.actor)).length;
      const cabins = visible.length - deer;
      // FAUNA_SUMMARY arrays follow `order`: [high, balanced, low] → index 2 - rank.
      const qi = 2 - rank;
      assert.equal(deer, FAUNA_SUMMARY[preset].deer[qi], `${preset} deer at quality rank ${rank}`);
      assert.equal(cabins, FAUNA_SUMMARY[preset].cabins[qi], `${preset} cabins at quality rank ${rank}`);
    }
    for (const s of slots) {
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && s.x > 0 && s.x < 1 && s.y > 0 && s.y < 1);
      assert.ok(s.h > 0.02 && s.h < 0.25);
      assert.ok(s.alpha > 0.3 && s.alpha <= 1);
      assert.ok(s.depth >= FAUNA_LIMITS.MIN_DEPTH && s.depth <= FAUNA_LIMITS.MAX_DEPTH);
      assert.ok(s.depth >= FAUNA_SUMMARY.depthRange[0] && s.depth <= FAUNA_SUMMARY.depthRange[1]);
      assert.ok(s.rank == null || (s.rank >= 0 && s.rank <= 2));
    }
  }
  // getFaunaSlots returns fresh copies; unknown preset falls back to wide.
  const copy = getFaunaSlots("wide");
  copy[0].x = -999;
  assert.notEqual(getFaunaSlots("wide")[0].x, -999);
  assert.deepEqual(getFaunaSlots("anything-else"), getFaunaSlots("wide"));
});

test("wide staging: hero stag, smaller fawn, muted far/doe, depth and alpha hierarchy", () => {
  const slots = getFaunaSlots("wide");
  const byId = Object.fromEntries(slots.map((s) => [s.actor, s]));
  const { stag, fawn, doe, far } = byId;
  assert.ok(stag.h >= 0.165 && stag.h <= 0.185, `stag h=${stag.h}`);
  assert.ok(fawn.h >= 0.075 && fawn.h <= 0.09, `fawn h=${fawn.h}`);
  assert.ok(stag.h > doe.h * 2 && stag.h > fawn.h * 1.8);
  assert.ok(doe.h < 0.075 && far.h < 0.06);
  assert.ok(stag.x > 0.72 && stag.x < 0.86 && stag.y > 0.7 && stag.y < 0.82);
  assert.ok(fawn.x > stag.x + 0.1 && fawn.y > stag.y + 0.04, "fawn sits lower-right of the stag");
  assert.ok(stag.alpha > fawn.alpha && fawn.alpha > doe.alpha && doe.alpha > far.alpha);
  assert.ok(doe.alpha <= 0.65 && far.alpha <= 0.55);
  assert.ok(stag.depth < fawn.depth && fawn.depth < doe.depth && doe.depth < far.depth);
  assert.ok(far.depth < Math.min(byId.cabinA.depth, byId.cabinB.depth, byId.cabinC.depth));
  assert.ok(doe.y < stag.y, "doe stands slightly deeper (higher on screen) than the stags hooves");
  assert.ok(far.y < doe.y);
  // The fawn needs balanced detail in wide mode; far is the first actor trimmed.
  assert.equal(fawn.rank, 1);
  assert.equal(far.rank, 2);
  assert.equal(doe.rank, undefined);
});

test("portrait minis are raised just enough to read as gilded deer without losing margins", () => {
  const slots = getFaunaSlots("portrait");
  const byId = Object.fromEntries(slots.map((s) => [s.actor, s]));
  assert.ok(byId.stagMini.h >= 0.05 && byId.stagMini.h <= 0.065);
  assert.ok(byId.fawnMini.h >= 0.035 && byId.fawnMini.h <= 0.05);
  assert.ok(byId.stagMini.x > 0.85 && byId.fawnMini.x < 0.15);
  assert.ok(byId.stagMini.alpha > byId.fawnMini.alpha);
  assert.ok(byId.stagMini.depth < byId.fawnMini.depth);
});

test("faunaSlotRect: wide & portrait canvases stay inside safe screen margins at all tested aspects", () => {
  assert.equal(faunaSlotRect(null, 1.6), null);
  assert.equal(faunaSlotRect({ actor: "missing", x: 0.5, y: 0.5, h: 0.1 }, 1.6), null);
  const wide = getFaunaSlots("wide");
  for (const aspect of WIDE_ASPECTS) {
    for (const s of wide) {
      const r = faunaSlotRect(s, aspect);
      assert.ok(r && r.left < r.right && r.top < r.bottom);
      near(r.right - r.left, r.width);
      near(r.bottom - r.top, r.height);
      assert.ok(r.left >= 0.015, `wide ${s.actor} left ${r.left} @${aspect}`);
      assert.ok(r.right <= 0.985, `wide ${s.actor} right ${r.right} @${aspect}`);
      assert.ok(r.top >= 0.02, `wide ${s.actor} top ${r.top} @${aspect}`);
      assert.ok(r.bottom <= 0.875, `wide ${s.actor} bottom ${r.bottom} @${aspect}`);
      if (DEER_IDS.has(s.actor)) {
        assert.ok(r.left >= 0.55, `${s.actor} must stay clear of the title area, left=${r.left} @${aspect}`);
        assert.ok(r.top >= 0.56, `${s.actor} must stay clear of the title area, top=${r.top} @${aspect}`);
      }
    }
  }
  // Above-the-toolbar check for the forward fawn at the reference 16:10 and 16:9 sizes.
  for (const aspect of [1.6, 16 / 9]) {
    const fawn = wide.find((s) => s.actor === "fawn");
    assert.ok(fawnaBottom(wide, aspect) <= 0.84);
    assert.ok(faunaSlotRect(fawn, aspect).right <= 0.98);
  }
  function fawnaBottom(slots, aspect) {
    return faunaSlotRect(slots.find((s) => s.actor === "fawn"), aspect).bottom;
  }

  const portrait = getFaunaSlots("portrait");
  for (const aspect of PORTRAIT_ASPECTS) {
    for (const s of portrait) {
      const r = faunaSlotRect(s, aspect);
      assert.ok(r.left >= (DEER_IDS.has(s.actor) ? 0.02 : 0.01), `portrait ${s.actor} left ${r.left} @${aspect}`);
      assert.ok(r.right <= (DEER_IDS.has(s.actor) ? 0.965 : 0.99), `portrait ${s.actor} right ${r.right} @${aspect}`);
      assert.ok(r.top >= 0.02, `portrait ${s.actor} top ${r.top} @${aspect}`);
      assert.ok(r.bottom <= 0.72, `portrait ${s.actor} bottom ${r.bottom} @${aspect}`);
    }
  }
  // Invalid aspect falls back to 1.6, yielding the same rect as an explicit 1.6 call.
  const sample = wide.find((s) => s.actor === "stag");
  assert.deepEqual(faunaSlotRect(sample, 0), faunaSlotRect(sample, 1.6));
});

test("gilded palette: warm metallic hierarchy, authentic berry family, no cold-blue deer", () => {
  assert.equal(GILT_DEER_PALETTE.berry, "#C94C64");
  const required = ["champagne", "lightGold", "roseGold", "antiqueGold", "bronze", "deepBronze", "warmAmber", "darkAmber", "warmWhite", "candle", "berry", "berryLight", "berryDark", "berryDeep", "eye", "eyeIris"];
  const metallic = ["champagne", "lightGold", "roseGold", "antiqueGold", "bronze", "deepBronze", "warmAmber", "warmWhite", "candle"];
  for (const [id, style] of Object.entries(GILT_DEER_STYLES)) {
    assert.equal(style.id, id);
    for (const key of required) {
      assert.match(style.palette[key], /^#[0-9a-f]{6}$/i, `${id}.${key}`);
      assert.ok(Number.isFinite(hexLum(style.palette[key])));
    }
    for (const key of metallic) {
      const c = style.palette[key].slice(1);
      const r = parseInt(c.slice(0, 2), 16);
      const g = parseInt(c.slice(2, 4), 16);
      const b = parseInt(c.slice(4, 6), 16);
      assert.ok(r >= g - 2 && g >= b - 2, `${id}.${key} should be warm gold/amber, got ${style.palette[key]}`);
    }
    const p = style.palette;
    assert.ok(hexLum(p.berryLight) > hexLum(p.berry) && hexLum(p.berry) > hexLum(p.berryDark) && hexLum(p.berryDark) > hexLum(p.berryDeep));
    assert.ok(hexHsv(p.berry).s > 0.45);
  }
  assert.equal(GILT_DEER_STYLES.stag.palette.berry, "#C94C64");
  assert.equal(GILT_DEER_STYLES.fawn.palette.berry, "#C94C64");
  assert.equal(GILT_DEER_STYLES.stag.ribbon.type, "bow");
  assert.equal(GILT_DEER_STYLES.fawn.ribbon.type, "bow");
  assert.equal(GILT_DEER_STYLES.doe.ribbon.type, "band");
  assert.equal(GILT_DEER_STYLES.far.ribbon.type, "none");
  for (const id of ["stag", "fawn", "doe", "far"]) {
    assert.ok(GILT_DEER_STYLES[id].ribbon.scale >= 0 && GILT_DEER_STYLES[id].ribbon.scale <= 1.05);
  }
  assert.ok(GILT_DEER_STYLES.stag.ribbon.scale > GILT_DEER_STYLES.fawn.ribbon.scale);
  assert.ok(GILT_DEER_STYLES.stag.antlerScale > 0);
  for (const id of ["fawn", "doe", "far"]) assert.equal(GILT_DEER_STYLES[id].antlerScale, 0);
  assert.equal(GILT_DEER_STYLES.stag.facing, 1);
  assert.equal(GILT_DEER_STYLES.fawn.facing, 1);
  assert.equal(GILT_DEER_STYLES.far.facing, -1);
  assert.ok(GILT_DEER_STYLES.fawn.sx < 0.8 && GILT_DEER_STYLES.fawn.headTilt > GILT_DEER_STYLES.stag.headTilt);
  assert.ok(GILT_DEER_STYLES.far.lineAlpha < GILT_DEER_STYLES.doe.lineAlpha && GILT_DEER_STYLES.doe.lineAlpha < GILT_DEER_STYLES.stag.lineAlpha);
  assert.ok(GILT_DEER_STYLES.far.fillAlpha < GILT_DEER_STYLES.stag.fillAlpha);
  // Far/doe use cooler, less saturated champagne than the hero stag.
  assert.ok(hexHsv(GILT_DEER_STYLES.far.palette.champagne).s < hexHsv(GILT_DEER_STYLES.stag.palette.champagne).s);
  assert.ok(hexLum(GILT_DEER_STYLES.far.palette.lightGold) < hexLum(GILT_DEER_STYLES.stag.palette.lightGold));
});

test("giltDetailPlan: tiered simplification, bolder minis, deterministic clamps", () => {
  const high = giltDetailPlan(1, 1);
  const balanced = giltDetailPlan(0.82, 1);
  const low = giltDetailPlan(0.58, 1);
  assert.equal(high.level, 2);
  assert.equal(balanced.level, 1);
  assert.equal(low.level, 0);
  assert.equal(giltDetailPlan(0.9, 1).level, 2);
  assert.equal(giltDetailPlan(0.899, 1).level, 1);
  assert.equal(giltDetailPlan(0.62, 1).level, 1);
  assert.equal(giltDetailPlan(0.619, 1).level, 0);
  assert.equal(giltDetailPlan(0.58, 1).level, 0);
  assert.equal(giltDetailPlan(0, 1).level, 0);
  assert.ok(high.lineMul < balanced.lineMul && balanced.lineMul < low.lineMul, "lower quality uses bolder wires");
  const miniLow = giltDetailPlan(0.64 * 0.58, 1.7);
  const miniHigh = giltDetailPlan(0.64, 1.7);
  assert.equal(miniLow.level, 0);
  assert.equal(miniHigh.level, 1);
  assert.ok(miniLow.lineMul > miniHigh.lineMul);
  assert.ok(miniLow.lampScale > high.lampScale && high.lampScale > 1);
  assert.equal(miniLow.bold, 1.7);
  // Invalid / extreme values clamp safely.
  const fallback = giltDetailPlan(NaN, undefined);
  assert.equal(fallback.detail, 1);
  assert.equal(fallback.bold, 1);
  assert.equal(fallback.level, 2);
  assert.equal(giltDetailPlan(9, 99).bold, 3);
  assert.equal(giltDetailPlan(-4, -3).detail, 0);
  assert.equal(giltDetailPlan(0, 0).bold, 1);
  for (const p of [high, balanced, low, miniLow, miniHigh, fallback, giltDetailPlan(9, 99), giltDetailPlan(-4, -3)]) {
    for (const v of [p.detail, p.bold, p.lineMul, p.lampScale]) assert.ok(Number.isFinite(v));
    assert.ok(p.lineMul > 0 && p.lampScale > 0);
  }
});

test("giltDeerTwinkle: slow, bounded, deterministic and safe", () => {
  assert.ok(Math.abs(giltDeerTwinkle(NaN, 0) - 0.86) < 1e-12);
  assert.equal(giltDeerTwinkle(NaN, 3), giltDeerTwinkle(0, 3));
  assert.ok(Math.abs(giltDeerTwinkle(0.25, NaN) - (0.86 + 0.14 * Math.sin(0.25 * Math.PI * 2))) < 1e-12);
  for (const phase of [0, 0.13, 0.5, 0.91, 2.7, -0.4]) {
    let mx = -Infinity;
    let mn = Infinity;
    let prev = giltDeerTwinkle(phase, 0);
    for (let i = 1; i <= 120; i++) {
      const v = giltDeerTwinkle(phase, i * 0.1);
      assert.ok(v >= 0.72 - 1e-12 && v <= 1 + 1e-12);
      assert.ok(Math.abs(v - prev) < 0.02, "twinkle never jumps in one 0.1s canvas step");
      mx = Math.max(mx, v);
      mn = Math.min(mn, v);
      prev = v;
    }
    assert.ok(mx > 0.995 && mn < 0.725, "each phase actually breathes across the cycle");
  }
});

test("giltDeerPose: calm t=0, slow look/graze/ear/blink windows, periodic", () => {
  for (const id of ["stag", "fawn", "doe", "far"]) {
    const cfg = GILT_DEER_STYLES[id].pose;
    const p0 = giltDeerPose(id, 0);
    for (const key of ["graze", "look", "earFlick", "tail", "blink", "nibble"]) near(p0[key], 0, 1e-12);
    for (const v of Object.values(p0)) assert.ok(Number.isFinite(v));
    let maxLook = 0, maxGraze = 0, maxEar = 0, maxBlink = 0, minBreath = 1, maxBreath = -1, maxTail = 0;
    const steps = 240;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * cfg.period * 2;
      const p = giltDeerPose(id, t);
      for (const v of Object.values(p)) assert.ok(Number.isFinite(v));
      assert.ok(p.graze >= 0 && p.graze <= cfg.grazeAmt + 1e-9);
      assert.ok(p.look >= 0 && p.look <= cfg.lookAmt + 1e-9);
      assert.ok(p.tail >= 0 && p.tail <= 1 + 1e-9);
      assert.ok(p.blink >= 0 && p.blink <= 1 + 1e-9);
      assert.ok(p.breath >= -1 - 1e-9 && p.breath <= 1 + 1e-9);
      assert.ok(Math.abs(p.nibble) <= 0.026 * cfg.grazeAmt + 1e-9);
      maxLook = Math.max(maxLook, p.look);
      maxGraze = Math.max(maxGraze, p.graze);
      maxEar = Math.max(maxEar, Math.abs(p.earFlick));
      maxBlink = Math.max(maxBlink, p.blink);
      minBreath = Math.min(minBreath, p.breath);
      maxBreath = Math.max(maxBreath, p.breath);
      maxTail = Math.max(maxTail, p.tail);
    }
    assert.ok(maxLook > cfg.lookAmt * 0.95, `${id} should look around`);
    assert.ok(maxGraze > cfg.grazeAmt * 0.95, `${id} should lower its head occasionally`);
    assert.ok(maxEar > 0.25, `${id} should flick an ear`);
    assert.ok(maxBlink > 0.95, `${id} should blink`);
    assert.ok(maxTail > 0.95, `${id} should sway its tail`);
    assert.ok(minBreath < -0.99 && maxBreath > 0.99, `${id} should breathe`);
    // Two full cycles apart has identical window envelopes, including ear parity;
    // breath and sway run on their own independent clocks.
    const a = giltDeerPose(id, 3.7);
    const b = giltDeerPose(id, 3.7 + cfg.period * 2);
    for (const key of ["graze", "look", "earFlick", "tail", "nibble", "blink"]) near(a[key], b[key], 1e-9);
    assert.equal(b.cyc, a.cyc + 2);
  }
  const stag0 = giltDeerPose("stag", 0);
  assert.deepEqual(giltDeerPose("missing-style", 0), stag0);
  assert.deepEqual(giltDeerPose("stag", NaN), stag0);
  // Stag and fawn breathe on different clocks (keeps the family from pulsing in sync).
  assert.notEqual(GILT_DEER_STYLES.stag.pose.period, GILT_DEER_STYLES.fawn.pose.period);
  assert.notEqual(GILT_DEER_STYLES.stag.pose.breathPhase, GILT_DEER_STYLES.fawn.pose.breathPhase);
});

// ── Fake DOM / fake THREE integration: exercises every painter & the public API ──

function makeFakeCtx() {
  const gradient = { addColorStop() {} };
  const state = { calls: 0 };
  return new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => gradient;
      if (prop === "measureText") return (s) => ({ width: String(s).length * 8 });
      if (prop === "getLineDash") return () => [];
      return (...args) => { target.calls++; return undefined; };
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
}

function makeFakeTHREE() {
  class Vec {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    setScalar(v) { return this.set(v, v, v); }
  }
  class Group {
    constructor() { this.children = []; this.parent = null; this.name = ""; this.visible = true; }
    add(o) { this.children.push(o); o.parent = this; return this; }
    remove(o) { const i = this.children.indexOf(o); if (i >= 0) { this.children.splice(i, 1); o.parent = null; } return this; }
    clear() { for (const c of this.children) c.parent = null; this.children.length = 0; return this; }
    removeFromParent() { if (this.parent) this.parent.remove(this); return this; }
  }
  class Sprite extends Group {
    constructor(material) {
      super();
      this.material = material;
      this.position = new Vec();
      this.scale = new Vec(1, 1, 1);
      this.center = { x: 0.5, y: 0.5, set(x, y) { this.x = x; this.y = y; return this; } };
    }
    updateMatrix() {}
    raycast() {}
  }
  class CanvasTexture {
    constructor(canvas) { this.canvas = canvas; this.disposed = 0; this.name = ""; }
    dispose() { this.disposed++; }
  }
  class SpriteMaterial {
    constructor(opts = {}) { Object.assign(this, opts); this.disposed = 0; }
    dispose() { this.disposed++; }
  }
  return {
    Group, Sprite, CanvasTexture, SpriteMaterial,
    SRGBColorSpace: "srgb", LinearMipmapLinearFilter: 1009, LinearFilter: 1006, ClampToEdgeWrapping: 1001,
  };
}

function installFakeDOM(t) {
  const canvases = [];
  const prev = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      const c = {
        tag, width: 0, height: 0, _ctx: null,
        getContext(kind) {
          if (kind !== "2d") return null;
          if (!this._ctx) { this._ctx = makeFakeCtx(); this._ctx.canvas = this; }
          return this._ctx;
        },
      };
      canvases.push(c);
      return c;
    },
  };
  t.after(() => {
    if (prev === undefined) delete globalThis.document; else globalThis.document = prev;
  });
  return canvases;
}

test("createWinterFauna: public API, layout presets, quality tiers, fade, reduced latch and dispose", (t) => {
  const THREE = makeFakeTHREE();
  const visibleNames = (fauna) => fauna.group.children.filter((c) => c.visible).map((c) => c.name.replace("winter-fauna-", "")).sort();

  assert.throws(() => createWinterFauna({ camera: {} }), TypeError);
  assert.throws(() => createWinterFauna({ THREE, camera: null }), TypeError);
  assert.throws(() => createWinterFauna(), TypeError);

  const canvases = installFakeDOM(t);
  const camera = { fov: 41, aspect: 1.6, zoom: 1, view: null };
  const fauna = createWinterFauna({ THREE, camera, quality: "high", seed: 20261225 });

  assert.equal(fauna.group.name, "winter-fauna");
  assert.equal(fauna.group.visible, false, "hidden until first update");
  assert.equal(fauna.group.children.length, 10, "4 deer + 3 cabins + 2 minis + 1 mini cabin");
  assert.equal(fauna.activeCount, 0);
  assert.equal(canvases.length, 10);
  assert.ok(canvases.every((c) => c.width >= 8 && c.height >= 8));
  // High-DPI canvases for the hero stag / fawn, still sane texture sizes.
  const byName = Object.fromEntries(fauna.group.children.map((s) => [s.name.replace("winter-fauna-", ""), s]));
  assert.deepEqual([byName.stag.material.map.canvas.width, byName.stag.material.map.canvas.height], [620, 835]);
  assert.deepEqual([byName.fawn.material.map.canvas.width, byName.fawn.material.map.canvas.height], [420, 500]);
  assert.deepEqual([byName.stagMini.material.map.canvas.width, byName.stagMini.material.map.canvas.height], [372, 501]);
  assert.equal(byName.stag.material.map.colorSpace, "srgb");
  assert.equal(byName.stag.material.transparent, true);
  assert.equal(byName.stag.material.depthWrite, false);
  assert.equal(byName.stag.material.depthTest, true);
  near(byName.stag.center.x, 308 / 496);
  near(byName.stag.center.y, 1 - 636 / 668);
  // Every initial paint (including both cabin variants) must have touched its 2D context.
  for (const s of fauna.group.children) {
    assert.ok(s.material.map.canvas._ctx.calls > 20, `${s.name} should be painted eagerly`);
  }

  fauna.update(0.016, 0.016, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  assert.equal(fauna.layout, "wide");
  assert.equal(fauna.activeCount, 7);
  assert.equal(fauna.group.visible, true);
  near(fauna.alpha, 1);
  assert.deepEqual(visibleNames(fauna), ["cabinA", "cabinB", "cabinC", "doe", "far", "fawn", "stag"]);
  assert.equal(byName.stag.visible, true);
  near(byName.stag.material.opacity, 0.97);
  near(byName.far.material.opacity, 0.46);
  // Sprite stays camera-space: z = -depth for the active slots.
  near(byName.stag.position.z, -33.2);
  near(byName.fawn.position.z, -33.55);

  fauna.setQuality("balanced");
  fauna.update(0.016, 0.032, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  assert.equal(fauna.quality, "balanced");
  assert.equal(fauna.activeCount, 5);
  assert.deepEqual(visibleNames(fauna), ["cabinA", "cabinB", "doe", "fawn", "stag"]);

  fauna.setQuality("low");
  fauna.update(0.016, 0.048, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  assert.equal(fauna.quality, "low");
  assert.equal(fauna.activeCount, 3);
  assert.deepEqual(visibleNames(fauna), ["cabinA", "doe", "stag"]);
  near(byName.stag.material.opacity, 0.97);

  fauna.setQuality("potato");
  assert.equal(fauna.quality, "low", "alias normalisation is shared with setQuality");
  fauna.setQuality("nonsense");
  assert.equal(fauna.quality, "high");
  fauna.update(0.016, 0.064, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  assert.equal(fauna.activeCount, 7);

  // Portrait switches actor set, anchors and layout family.
  camera.aspect = 0.46;
  fauna.update(0.016, 0.08, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  assert.equal(fauna.layout, "portrait");
  assert.equal(fauna.activeCount, 3);
  assert.deepEqual(visibleNames(fauna), ["cabinAMini", "fawnMini", "stagMini"]);
  near(byName.stagMini.center.x, 308 / 496);
  near(byName.fawnMini.center.x, 202 / 336);
  assert.equal(byName.stag.visible, false);
  // Invalid aspect falls back to 1.6 → wide.
  camera.aspect = 0;
  fauna.update(0.016, 0.096, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  assert.equal(fauna.layout, "wide");
  camera.aspect = 1.6;
  fauna.update(0.016, 0.112, { galaxy: 0, intro: 1, dim: 1, reduced: false });

  // Fade: dim scales opacity, intro fades from 0.14, galaxy hides at 0.55.
  fauna.update(0.016, 0.128, { galaxy: 0, intro: 1, dim: 0.5, reduced: false });
  near(fauna.alpha, 0.5);
  near(byName.stag.material.opacity, 0.485);
  fauna.update(0.016, 0.144, { galaxy: 0, intro: 0, dim: 1, reduced: false });
  near(fauna.alpha, FAUNA_LIMITS.INTRO_MIN_ALPHA);
  fauna.update(0.016, 0.16, { galaxy: 0.22, intro: 1, dim: 1, reduced: false });
  assert.ok(fauna.alpha > 0.2 && fauna.alpha < 0.98);
  assert.equal(fauna.group.visible, true);
  fauna.update(0.016, 0.176, { galaxy: 0.55, intro: 1, dim: 1, reduced: false });
  assert.equal(fauna.alpha, 0);
  assert.equal(fauna.group.visible, false);
  fauna.update(0.016, 0.192, undefined);
  assert.equal(fauna.group.visible, true, "missing opts works and restores visibility");

  // reduced=true latches: entering redraws once at t=0, further reduced calls do no redraws.
  fauna.update(0.016, 11, { galaxy: 0, intro: 1, dim: 1, reduced: true });
  const callsAfterReduced = canvases.reduce((sum, c) => sum + c._ctx.calls, 0);
  for (let i = 0; i < 8; i++) fauna.update(0.016, 12 + i, { galaxy: 0, intro: 1, dim: 1, reduced: true });
  assert.equal(canvases.reduce((sum, c) => sum + c._ctx.calls, 0), callsAfterReduced, "reduced=true must not keep repainting");
  assert.equal(fauna.group.visible, true);
  // Leaving reduced resumes animation and repaints active actors.
  fauna.update(0.016, 20, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  assert.ok(canvases.reduce((sum, c) => sum + c._ctx.calls, 0) > callsAfterReduced, "animation resumes after reduced");

  // Long dt is clamped; time wraps safely and update stays finite.
  fauna.update(99, 21, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  for (let i = 0; i < 12; i++) fauna.update(0.1, 22 + i, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  assert.equal(fauna.activeCount, 7);

  // Dispose unparents from camera, disposes GPU resources, and becomes a no-op.
  const cameraGroup = new THREE.Group();
  cameraGroup.add(fauna.group);
  fauna.dispose();
  assert.equal(fauna.group.parent, null);
  assert.equal(fauna.group.children.length, 0);
  assert.equal(fauna.activeCount, 0);
  assert.equal(fauna.group.visible, false);
  for (const s of Object.values(byName)) {
    assert.equal(s.material.map.disposed, 1);
    assert.equal(s.material.disposed, 1);
    assert.equal(s.material.map.canvas.width, 0);
  }
  const afterDispose = canvases.reduce((sum, c) => sum + c._ctx.calls, 0);
  fauna.update(0.016, 30, { galaxy: 0, intro: 1, dim: 1, reduced: false });
  fauna.setQuality("balanced");
  fauna.dispose();
  assert.equal(canvases.reduce((sum, c) => sum + c._ctx.calls, 0), afterDispose, "no redraw after dispose");
});
