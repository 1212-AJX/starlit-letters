// Unit tests for js/star-altar.js — pure timeline/blueprint math plus the Three factory contract.
// No Three.js, DOM, GPU or network is required: a small mock mirrors the handful of r170 classes
// the factory touches and counts every constructor call (so zero-allocation updates are asserted).
//
// Run with: node --test tests/star-altar.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ENTRANCE } from "../js/entrance.js";
import createStarAltarDefault, {
  ALTAR_TIMELINE,
  ALTAR_QUALITY,
  ALTAR_BREAKDOWN,
  ALTAR_PALETTE,
  ALTAR_LAYOUT,
  ALTAR_DEFAULT_GAIN,
  normalizeAltarQuality,
  altarQualityCounts,
  altarBandAllocation,
  altarTreeMetrics,
  altarGalaxyFade,
  altarDimGain,
  altarWhisper,
  altarWhisperPresence,
  altarFormation,
  altarWake,
  altarGather,
  altarSettle,
  altarRipple,
  altarPhase,
  altarWhisperRadius,
  altarRippleRadius,
  createAltarBlueprint,
  createStarAltar,
} from "../js/star-altar.js";

const TREE = Object.freeze({ base: -5, height: 11.2, radius: 4.28 });
const TIERS = ["high", "balanced", "low"];
const MODULE_URL = new URL("../js/star-altar.js", import.meta.url);
const MODULE_SRC = readFileSync(MODULE_URL, "utf8");

// ─────────────────────────────────────────────────────────────
// Minimal mock THREE (tracks every constructor; no rendering)
// ─────────────────────────────────────────────────────────────

function makeMockTHREE() {
  const stats = { created: 0, byType: {} };
  const track = (name) => {
    stats.created++;
    stats.byType[name] = (stats.byType[name] || 0) + 1;
  };

  class Color {
    constructor(c) {
      track("Color");
      if (typeof c === "string") {
        const h = c.replace("#", "");
        this.r = parseInt(h.slice(0, 2), 16) / 255;
        this.g = parseInt(h.slice(2, 4), 16) / 255;
        this.b = parseInt(h.slice(4, 6), 16) / 255;
      } else {
        this.r = 0; this.g = 0; this.b = 0;
      }
    }
  }
  class Vector2 {
    constructor(x = 0, y = 0) { track("Vector2"); this.x = x; this.y = y; }
    set(x, y) { this.x = x; this.y = y; return this; }
  }
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { track("Vector3"); this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  }
  class BufferAttribute {
    constructor(array, itemSize) {
      track("BufferAttribute");
      this.array = array;
      this.itemSize = itemSize;
      this.count = array.length / itemSize;
      this.isBufferAttribute = true;
    }
  }
  class InstancedBufferAttribute {
    constructor(array, itemSize) {
      track("InstancedBufferAttribute");
      this.array = array;
      this.itemSize = itemSize;
      this.count = array.length / itemSize;
      this.isInstancedBufferAttribute = true;
    }
  }
  class BufferGeometry {
    constructor() {
      track("BufferGeometry");
      this.attributes = {};
      this.index = null;
      this.disposed = false;
      this.disposeCalls = 0;
    }
    setAttribute(name, attr) { this.attributes[name] = attr; return this; }
    setIndex(v) { this.index = v; return this; }
    dispose() { this.disposed = true; this.disposeCalls++; }
  }
  class InstancedBufferGeometry extends BufferGeometry {
    constructor() {
      super();
      track("InstancedBufferGeometry");
      this.instanceCount = Infinity;
    }
  }
  class ShaderMaterial {
    constructor(params) {
      track("ShaderMaterial");
      Object.assign(this, params || {});
      this.disposed = false;
      this.disposeCalls = 0;
    }
    dispose() { this.disposed = true; this.disposeCalls++; }
  }
  class Mesh {
    constructor(geometry, material) {
      track("Mesh");
      this.geometry = geometry;
      this.material = material;
      this.frustumCulled = true;
      this.renderOrder = 0;
      this.name = "";
      this.visible = true;
      this.parent = null;
    }
  }
  class Group {
    constructor() {
      track("Group");
      this.children = [];
      this.parent = null;
      this.visible = true;
      this.name = "";
      this.position = new Vector3();
    }
    add(...objs) {
      for (const o of objs) {
        if (o.parent) o.parent.remove(o);
        o.parent = this;
        this.children.push(o);
      }
      return this;
    }
    remove(o) {
      const i = this.children.indexOf(o);
      if (i >= 0) { this.children.splice(i, 1); o.parent = null; }
      return this;
    }
    clear() {
      while (this.children.length) this.remove(this.children[0]);
      return this;
    }
  }

  const THREE = {
    Color, Vector2, Vector3,
    BufferAttribute, InstancedBufferAttribute, BufferGeometry, InstancedBufferGeometry,
    ShaderMaterial, Mesh, Group,
    AdditiveBlending: 2, NormalBlending: 1, DoubleSide: 2, FrontSide: 0,
  };
  return { THREE, stats };
}

function assertClose(actual, expected, eps, msg) {
  assert.ok(Math.abs(actual - expected) <= eps, `${msg || "value"}: ${actual} vs ${expected} (±${eps})`);
}

function forEachFloat(array, cb) {
  for (let i = 0; i < array.length; i++) cb(array[i], i);
}

function assertFiniteArray(array, label, lo = -Infinity, hi = Infinity, inclusiveLo = true) {
  assert.ok(ArrayBuffer.isView(array), `${label} is a typed array`);
  for (let i = 0; i < array.length; i++) {
    const v = array[i];
    assert.ok(Number.isFinite(v), `${label}[${i}] finite (got ${v})`);
    assert.ok(inclusiveLo ? v >= lo : v > lo, `${label}[${i}] >= ${lo} (got ${v})`);
    assert.ok(v <= hi, `${label}[${i}] <= ${hi} (got ${v})`);
  }
}

// ─────────────────────────────────────────────────────────────
// 1. Constants, contract & timeline pure math
// ─────────────────────────────────────────────────────────────

test("module is standalone (no imports) and exports the documented API", () => {
  assert.equal(/^\s*import[\s{]/m.test(MODULE_SRC), false, "js/star-altar.js must not import anything");
  assert.equal(/^\s*export\s+.*\s+from\s+["']/m.test(MODULE_SRC), false, "no re-exports from internal modules");
  assert.equal(typeof createStarAltar, "function");
  assert.equal(createStarAltarDefault, createStarAltar);
  for (const fn of [
    normalizeAltarQuality, altarQualityCounts, altarBandAllocation, altarTreeMetrics,
    altarGalaxyFade, altarDimGain, altarWhisper, altarWhisperPresence, altarFormation,
    altarWake, altarGather, altarSettle, altarRipple, altarPhase,
    altarWhisperRadius, altarRippleRadius, createAltarBlueprint, createStarAltar,
  ]) assert.equal(typeof fn, "function");
});

test("timeline mirrors the app entrance (comet 1.55, crown 5.75, total 8.4)", () => {
  assert.equal(ALTAR_TIMELINE.duration, 8.4);
  assert.equal(ENTRANCE.duration, 8.4);
  assert.equal(ALTAR_TIMELINE.cometStart, ENTRANCE.cometStart);
  assert.equal(ALTAR_TIMELINE.cometEnd, ENTRANCE.cometEnd);
  assert.equal(ALTAR_TIMELINE.sigilStart, ENTRANCE.sigilStart);
  assert.equal(ALTAR_TIMELINE.sigilEnd, ENTRANCE.sigilEnd);
  assert.equal(ALTAR_TIMELINE.spiralStart, ENTRANCE.spiralStart);
  assert.equal(ALTAR_TIMELINE.spiralEnd, ENTRANCE.spiralEnd);
  assert.equal(ALTAR_TIMELINE.crownAt, ENTRANCE.crownAt);
  assert.equal(ALTAR_TIMELINE.cometEnd, 1.55);
  const T = ALTAR_TIMELINE;
  assert.ok(T.whisperStart < T.whisperFull && T.whisperFull < T.whisperEnd && T.whisperEnd < T.cometEnd);
  assert.equal(T.bloomStart, T.cometEnd);
  assert.ok(T.bloomStart < T.bloomEnd && T.bloomEnd <= 3.5);
  assert.equal(T.wakeStart, T.spiralStart);
  assert.ok(T.wakeStart < T.wakePeak && T.wakePeak < T.wakeFallStart && T.wakeFallStart < T.wakeEnd);
  assert.ok(T.gatherStart < T.gatherPeak && T.gatherPeak < T.gatherEnd);
  assert.ok(T.settleStart < T.sparkEnd && T.sparkEnd < T.rippleEnd && T.rippleEnd < T.settleEnd);
  assert.ok(T.settleEnd < T.duration, "calm pose is reached before the 8.4s cutover");
  assert.ok(T.wakeEnd <= T.settleEnd && T.gatherEnd <= T.settleEnd);
});

test("quality tiers: 12800 / 8200 / 4600, breakdowns sum, decreasing with sensible shares", () => {
  assert.deepEqual({ ...ALTAR_QUALITY }, { high: 12800, balanced: 8200, low: 4600 });
  let prev = Infinity;
  for (const tier of TIERS) {
    const b = ALTAR_BREAKDOWN[tier];
    assert.equal(b.bands + b.filigree + b.sparks, b.total, `${tier} sums`);
    assert.equal(b.total, ALTAR_QUALITY[tier], `${tier} matches quality table`);
    assert.ok(b.total < prev, "quality totals strictly descend");
    prev = b.total;
    assert.ok(b.bands > b.total * 0.78, "bands dominate");
    assert.ok(b.sparks < b.total * 0.05, "gold sparks stay a minority");
    assert.ok(b.sparks > b.total * 0.02, "but there are enough sparks to read");
    assert.ok(b.filigree > b.total * 0.1, "filigree is a real layer");
    const copy = altarQualityCounts(tier);
    assert.deepEqual(copy, { bands: b.bands, filigree: b.filigree, sparks: b.sparks, total: b.total });
    assert.notEqual(copy, b, "counts helper returns a fresh object");
  }
  assert.ok(ALTAR_QUALITY.high >= 8000 && ALTAR_QUALITY.high <= 18000, "high tier inside requested 8k–18k");
  assert.equal(normalizeAltarQuality("low"), "low");
  assert.equal(normalizeAltarQuality("HIGH"), "high");
  assert.equal(normalizeAltarQuality(null), "high");
  assert.deepEqual(altarQualityCounts("nonsense"), { ...ALTAR_BREAKDOWN.high });
});

test("layout constants: five distinct band radii, rosette, arches, ground offset, palette", () => {
  const B = ALTAR_LAYOUT.bands;
  const radii = [B.outer.radius, B.main.radius, B.broken.radius, B.inner.radius, B.innerHair.radius];
  assert.equal(new Set(radii).size, radii.length);
  assert.ok(B.outer.radius > B.main.radius && B.main.radius > B.broken.radius && B.broken.radius > B.inner.radius);
  assert.equal(B.rosette.count, 8);
  assert.ok(B.rosette.tip > B.rosette.base && B.rosette.tip < B.inner.radius);
  assert.ok(B.arches.centers.length === 6 && B.arches.rise > 0.5);
  assert.equal(ALTAR_LAYOUT.groundOffset, -0.18);
  assert.equal(B.outer.radius, 6.05, "signature rim wraps outside the gift/lantern cluster");
  assert.ok(ALTAR_LAYOUT.veilRadius > B.outer.radius + 0.3, "veil covers the outer rim");
  assert.ok(ALTAR_LAYOUT.filigree.outerNodeRadius > B.outer.radius, "outer diamonds ride the signature rim");
  assert.ok(ALTAR_LAYOUT.filigree.tickRings[0].radius > 5.5, "outer graduation scale sits outside the gifts");
  assert.equal(ALTAR_LAYOUT.filigree.whisperStartAngle, 1.3);
  assertClose(ALTAR_DEFAULT_GAIN, 0.92, 1e-12, "default gain sits in the requested 0.8–0.95 range");
  for (const [name, hex] of Object.entries(ALTAR_PALETTE)) {
    assert.match(hex, /^#[0-9A-F]{6}$/, `${name} is uppercase sRGB hex`);
  }
  const m = altarTreeMetrics(TREE);
  assert.equal(m.base, -5);
  assert.equal(m.height, 11.2);
  assert.equal(m.radius, 4.28);
  assert.equal(m.scale, 1);
  assertClose(m.groundY, -5.18, 1e-12, "groundY = base - .18");
  assertClose(m.hitX, 0.85, 1e-12);
  assertClose(m.hitZ, 3.35, 1e-12);
  assertClose(m.spiralR0, 5.23, 1e-12);
  assertClose(m.spiralY0, 0.40, 1e-12, "spiral origin is 0.40 above the altar plane");
  assertClose(m.spiralRise, 11.48, 1e-12, "spiral climbs from .40 to crown local height 11.68");
  assertClose(m.crownY, 6.7, 1e-12);
  const d = altarTreeMetrics();
  assert.deepEqual(d, m, "missing tree uses the app TREE defaults");
});

test("timeline envelopes: boundaries, monotonicity, ranges and 8.1s/8.4s steady equivalence", () => {
  const T = ALTAR_TIMELINE;
  // whisper-grow
  assert.equal(altarWhisper(0), 0);
  assert.equal(altarWhisper(T.whisperStart), 0);
  assert.ok(altarWhisper(T.whisperStart + 0.001) > 0);
  assert.equal(altarWhisper(T.whisperFull), 1);
  assert.equal(altarWhisper(5), 1);
  let prev = -1;
  for (let i = 0; i <= 840; i++) {
    const t = i / 100;
    const w = altarWhisper(t);
    assert.ok(w >= prev - 1e-12, `whisper monotone at ${t}`);
    prev = w;
  }
  // whisper visible envelope
  assert.equal(altarWhisperPresence(0), 0);
  assert.equal(altarWhisperPresence(T.whisperStart), 0);
  assert.ok(altarWhisperPresence(0.6) > 0.9);
  assert.equal(altarWhisperPresence(T.whisperEnd), 0);
  assert.equal(altarWhisperPresence(T.cometEnd), 0);
  let maxPresence = 0;
  for (let i = 0; i <= 840; i++) maxPresence = Math.max(maxPresence, altarWhisperPresence(i / 100));
  assert.ok(maxPresence > 0.999, "opening ring reaches full brightness");
  // formation
  assert.equal(altarFormation(0), 0);
  assert.equal(altarFormation(T.bloomStart), 0);
  assert.ok(altarFormation(T.bloomStart + 0.001) > 0);
  assert.equal(altarFormation(T.bloomEnd), 1);
  assert.equal(altarFormation(8.4), 1);
  prev = -1;
  for (let i = 0; i <= 840; i++) {
    const f = altarFormation(i / 100);
    assert.ok(f >= prev - 1e-12 && f >= 0 && f <= 1);
    prev = f;
  }
  // wake: silent before 2.2, plateau at peak, zero from wakeEnd onward
  assert.equal(altarWake(0), 0);
  assert.equal(altarWake(T.wakeStart), 0);
  assert.ok(altarWake(T.wakePeak) > 0.999);
  assert.ok(altarWake(T.wakePeak - 0.2) > 0 && altarWake(T.wakePeak - 0.2) < 1);
  assert.ok(altarWake(3.7) > 0.999);
  assert.equal(altarWake(T.wakeEnd), 0);
  assert.equal(altarWake(8.4), 0);
  // gather
  assert.equal(altarGather(0), 0);
  assert.equal(altarGather(T.gatherStart), 0);
  assert.ok(altarGather(T.gatherPeak) > 0.999);
  assert.ok(altarGather((T.gatherStart + T.gatherPeak) / 2) > 0.1);
  assert.equal(altarGather(T.gatherEnd), 0);
  assert.equal(altarGather(8.4), 0);
  // settle: monotone 0→1, complete by settleEnd
  assert.equal(altarSettle(T.settleStart - 0.01), 0);
  assert.equal(altarSettle(T.settleStart), 0);
  assert.equal(altarSettle(T.settleEnd), 1);
  prev = -1;
  for (let i = 0; i <= 840; i++) {
    const s = altarSettle(i / 100);
    assert.ok(s >= prev - 1e-12 && s >= 0 && s <= 1);
    prev = s;
  }
  // ripple presence: off before touchdown, rises through 1.55, decays to zero by rippleEnd
  assert.equal(altarRipple(0), 0);
  assert.equal(altarRipple(T.cometEnd - 0.02), 0);
  assert.ok(altarRipple(T.cometEnd) > 0 && altarRipple(T.cometEnd) < 1);
  assert.ok(altarRipple(T.cometEnd + 0.05) > 0.9);
  assert.ok(altarRipple(T.cometEnd + 0.4) > 0.99);
  assert.equal(altarRipple(T.rippleEnd), 0);
  assert.equal(altarRipple(8.4), 0);
  let prevRipple = Infinity;
  for (let i = 580; i <= 840; i++) {
    const r = altarRipple(i / 100);
    assert.ok(r <= prevRipple + 1e-12, "ripple presence decays monotonically after settleStart");
    prevRipple = r;
  }
  // full timeline: finite, within [0,1], and at 8.1s already identical to steady
  for (let i = 0; i <= 840; i++) {
    const phase = altarPhase(i / 100);
    for (const key of ["whisper", "whisperPresence", "formation", "wake", "gather", "settle", "ripple"]) {
      assert.ok(Number.isFinite(phase[key]) && phase[key] >= 0 && phase[key] <= 1, `phase ${key} at ${i / 100}`);
    }
  }
  for (const tt of [8.1, 8.25, 8.4]) {
    const p = altarPhase(tt);
    assert.equal(p.whisperPresence, 0, `no opening whisper left at ${tt}`);
    assert.equal(p.formation, 1, `all motes formed at ${tt}`);
    assert.equal(p.wake, 0, `wake glow gone at ${tt}`);
    assert.equal(p.gather, 0, `gather gone at ${tt}`);
    assert.equal(p.settle, 1, `calmed at ${tt}`);
    assert.equal(p.ripple, 0, `impact ripple gone at ${tt}`);
  }
  // sanitisation
  for (const bad of [NaN, Infinity, -Infinity, -3, undefined, null, "x"]) {
    for (const fn of [altarWhisper, altarWhisperPresence, altarFormation, altarWake, altarGather, altarSettle, altarRipple]) {
      const v = fn(bad);
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `${fn.name}(${String(bad)}) sanitised`);
    }
  }
  assert.equal(altarWhisper(1e6), 1);
  assert.equal(altarFormation(1e6), 1);
  assert.equal(altarSettle(1e6), 1);
  assert.equal(altarPhase(NaN).elapsed, 0);
  assert.equal(altarPhase(-9).elapsed, 0);
  assert.equal(altarPhase(99).elapsed, 8.4);
  assert.equal(altarPhase(99).settle, 1);
  assert.equal(altarPhase(99).ripple, 0);
});

test("galaxy fade: 1 ≤ .04, 0 ≥ .48, strictly decreasing, NaN-safe; dim curve is pow(...,1.2)", () => {
  assert.equal(altarGalaxyFade(0), 1);
  assert.equal(altarGalaxyFade(0.04), 1);
  assert.equal(altarGalaxyFade(-1), 1);
  assert.equal(altarGalaxyFade(0.48), 0);
  assert.equal(altarGalaxyFade(0.7), 0);
  assert.equal(altarGalaxyFade(1), 0);
  assert.equal(altarGalaxyFade(9), 0);
  assert.equal(altarGalaxyFade(NaN), 1);
  let prev = Infinity;
  for (let i = 0; i <= 1000; i++) {
    const mix = i / 1000;
    const f = altarGalaxyFade(mix);
    assert.ok(f <= prev + 1e-12 && f >= 0 && f <= 1);
    prev = f;
  }
  for (let i = 40; i < 480; i++) {
    assert.ok(altarGalaxyFade((i + 1) / 1000) < altarGalaxyFade(i / 1000), "strictly decreasing inside .04..48");
    assert.ok(altarGalaxyFade((i + 1) / 1000) < 1 && altarGalaxyFade(i / 1000) > 0, "interior fade values");
  }
  const mid = altarGalaxyFade(0.26);
  assert.ok(mid > 0.15 && mid < 0.85, `mid fade ${mid}`);
  assert.equal(altarGalaxyFade(0.47) > 0, true, "just before .48 a trace remains");
  assert.equal(altarDimGain(0), 0);
  assert.equal(altarDimGain(1), 1);
  assert.equal(altarDimGain(NaN), 1);
  assert.equal(altarDimGain(-2), 0);
  assert.equal(altarDimGain(3), 1);
  assertClose(altarDimGain(0.26), Math.pow(0.26, 1.2), 1e-12);
  let prevD = 0;
  for (let i = 0; i <= 100; i++) {
    const d = altarDimGain(i / 100);
    assert.ok(d >= prevD - 1e-12);
    prevD = d;
  }
});

test("geometry helper math: whisper ring is wavy/periodic, ripple front expansion matches the shader", () => {
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const r = altarWhisperRadius(a);
    assert.ok(Number.isFinite(r) && r > 3.71 && r < 3.81);
    assertClose(altarWhisperRadius(a + Math.PI * 2), r, 1e-12, "2π periodic");
    assertClose(altarWhisperRadius(a, 2), r * 2, 1e-12, "scales linearly");
    assertClose(altarWhisperRadius(a, -2), altarWhisperRadius(a, 1), 1e-12, "bad scale falls back to 1");
  }
  assert.ok(Number.isFinite(altarWhisperRadius(NaN)));
  assert.equal(altarRippleRadius(0), 0);
  assert.equal(altarRippleRadius(-5), 0);
  assert.equal(altarRippleRadius(NaN), 0);
  assertClose(altarRippleRadius(1), 3.2 * 1.18, 1e-12);
  assertClose(altarRippleRadius(1, 1.25), 3.2 * 1.18 * 1.25, 1e-12);
  let prev = -1;
  for (let i = 0; i <= 400; i++) {
    const r = altarRippleRadius(i / 100);
    assert.ok(r >= prev - 1e-12, "ripple radius non-decreasing");
    prev = r;
  }
  assert.ok(altarRippleRadius(2.3) > 7, "ripple crosses the full altar within the intro");
});

test("band allocation always sums exactly; observed shares are close to the declared mix", () => {
  const all = altarBandAllocation(0);
  assert.deepEqual(all, { outer: 0, main: 0, broken: 0, inner: 0, rosette: 0, ambient: 0 });
  assert.deepEqual(altarBandAllocation(NaN), all);
  for (const tier of TIERS) {
    const total = ALTAR_BREAKDOWN[tier].bands;
    const a = altarBandAllocation(total);
    const sum = a.outer + a.main + a.broken + a.inner + a.rosette + a.ambient;
    assert.equal(sum, total, `${tier} allocation sums`);
    for (const key of Object.keys(ALTAR_LAYOUT.bands.shares)) {
      assert.ok(a[key] > 0, `${tier}/${key} non-empty`);
      assert.ok(Math.abs(a[key] / total - ALTAR_LAYOUT.bands.shares[key]) <= 0.002, `${tier}/${key} share`);
    }
  }
});

// ─────────────────────────────────────────────────────────────
// 2. Deterministic blueprint
// ─────────────────────────────────────────────────────────────

test("blueprint: three tiers have exact counts, typed arrays, finite bounded values and 3D lift", () => {
  const realRandom = Math.random;
  Math.random = () => { throw new Error("blueprint must never call Math.random"); };
  try {
    for (const tier of TIERS) {
      const bp = createAltarBlueprint(tier, 20261225, TREE);
      const c = ALTAR_BREAKDOWN[tier];
      assert.equal(bp.quality, tier);
      assert.deepEqual(bp.counts, { ...c });
      assert.equal(bp.tree.groundY, -5.18);
      assert.equal(bp.hit.x, 0.85);
      assert.equal(bp.hit.z, 3.35);
      for (const name of ["bands", "filigree"]) {
        const layer = bp[name];
        assert.equal(layer.count, c[name], `${tier}/${name} count`);
        assert.ok(layer.anchor instanceof Float32Array && layer.anchor.length === c[name] * 3);
        assert.ok(layer.color instanceof Float32Array && layer.color.length === c[name] * 3);
        assert.ok(layer.look instanceof Float32Array && layer.look.length === c[name] * 4);
        assert.ok(layer.orbit instanceof Float32Array && layer.orbit.length === c[name] * 4);
        assert.ok(layer.cue instanceof Float32Array && layer.cue.length === c[name] * 4);
        assertFiniteArray(layer.anchor, `${tier}/${name}.anchor`);
        assertFiniteArray(layer.color, `${tier}/${name}.color`, 0, 1);
        assertFiniteArray(layer.look, `${tier}/${name}.look`);
        assertFiniteArray(layer.orbit, `${tier}/${name}.orbit`);
        assertFiniteArray(layer.cue, `${tier}/${name}.cue`);
        for (let i = 0; i < layer.count; i++) {
          const o3 = i * 3, o4 = i * 4;
          const x = layer.anchor[o3], y = layer.anchor[o3 + 1], z = layer.anchor[o3 + 2];
          const r = Math.hypot(x, z);
          assert.ok(r > 0.05 && r <= 6.55, `${tier}/${name}[${i}] local radius ${r}`);
          assert.ok(y >= 0 && y <= 1.10, `${tier}/${name}[${i}] local height ${y}`);
          assert.ok(layer.look[o4] > 0.01 && layer.look[o4] < 0.25, `${tier}/${name}[${i}] size`);
          assert.ok(layer.look[o4 + 1] > 0 && layer.look[o4 + 1] <= 1, `${tier}/${name}[${i}] brightness`);
          const kind = layer.look[o4 + 2];
          assert.ok(kind === 0 || kind === 1 || kind === 2 || kind === 3 || kind === 4, `shape kind ${kind}`);
          assert.ok(layer.look[o4 + 3] >= 0 && layer.look[o4 + 3] <= 1, "twinkle seed range");
          assert.ok(Number.isFinite(layer.orbit[o4]) && Math.abs(layer.orbit[o4]) < 0.12, "angular speed small & signed");
          assert.ok(layer.orbit[o4 + 1] >= 0 && layer.orbit[o4 + 1] <= 0.25, "bob amplitude");
          assert.ok(layer.orbit[o4 + 2] >= 0 && layer.orbit[o4 + 2] <= 1, "orbit seed");
          assert.ok(layer.orbit[o4 + 3] >= 0 && layer.orbit[o4 + 3] <= 0.2, "radial drift");
          assert.ok(layer.cue[o4] >= 0 && layer.cue[o4] <= 1, "formation cue");
          assert.ok(layer.cue[o4 + 1] >= 0 && layer.cue[o4 + 1] < 3.3, "ripple delay");
          assert.ok(layer.cue[o4 + 2] >= 0 && layer.cue[o4 + 2] <= 1, "radial norm");
          assert.ok(layer.cue[o4 + 3] === 0 || layer.cue[o4 + 3] === 1, "whisper flag");
        }
      }
      const sp = bp.sparks;
      assert.equal(sp.count, c.sparks);
      for (const k of ["launch", "form", "drift"]) {
        assert.ok(sp[k] instanceof Float32Array && sp[k].length === c.sparks * 4);
        assertFiniteArray(sp[k], `${tier}/sparks.${k}`);
      }
      for (let i = 0; i < sp.count; i++) {
        const o = i * 4;
        const birth = sp.launch[o], life = sp.launch[o + 1];
        const mode = sp.form[o + 3];
        assert.ok(birth >= 2.2 && birth < 5.25, "spark born during the tree wake window");
        assert.ok(life > 1.0 && life < 3.6, "spark lifetime bounded");
        assert.ok(birth + life < ALTAR_TIMELINE.sparkEnd, `spark ends ${birth + life} before sparkEnd`);
        if (mode === 1) {
          assert.ok(birth >= 2.2 && birth <= 4.76, "rim flyer birth window");
          assert.ok(life >= 1.0 && life <= 1.86, "rim flyer life");
          assert.ok(birth + life < ALTAR_TIMELINE.sparkEnd, "rim flyer gone by 6.75s");
        } else {
          assert.ok(birth >= 2.25 && birth <= 2.82, "spiral rider queued while the spiral head leaves the rim");
          assert.ok(life >= 1.9 && life <= 3.0, "spiral rider lifetime");
          assert.ok(sp.drift[o] >= 0.0 && sp.drift[o] <= 0.6, "spiral lag behind the entrance head");
          assert.ok(sp.drift[o + 2] >= 0.6 && sp.drift[o + 2] <= 0.95, "spiral end height hu");
          assert.ok(birth + life < ALTAR_TIMELINE.spiralEnd, "spiral riders dissolve before the 5.75s crown flash");
        }
        assert.ok(sp.launch[o + 3] >= -1 && sp.launch[o + 3] <= 1, "lane");
        assert.ok(sp.form[o] > 4.4 && sp.form[o] < 5.2, "spawn radius near outer rim");
        assert.ok(sp.form[o + 1] > 0.02 && sp.form[o + 1] < 0.095, "spark size");
        assert.ok([0, 1, 2, 3].includes(sp.form[o + 2]), "spark colour kind");
        assert.ok([0, 1, 2].includes(sp.form[o + 3]), "spark mode");
        assert.ok(sp.drift[o + 1] >= 0 && sp.drift[o + 1] <= 1, "spark seed");
      }
      // 3D: there are lifted petals/arches/motes, not just a flat polar grid
      let lifted = 0, maxY = 0;
      for (let i = 0; i < bp.bands.count; i++) {
        const y = bp.bands.anchor[i * 3 + 1];
        if (y > 0.45) lifted++;
        if (y > maxY) maxY = y;
      }
      assert.ok(lifted > c.bands * 0.03, `${tier}: lifted 3D dust ${lifted}`);
      assert.ok(maxY > 0.95, `${tier}: crown arches / floating motes rise above 0.95`);
    }
  } finally {
    Math.random = realRandom;
  }
});

test("blueprint layout diversity: five bands, rosette, arches, whisper ring and rare warm dust", () => {
  const bp = createAltarBlueprint("high", 20261225, TREE);
  const L = ALTAR_LAYOUT.bands;
  const A = bp.bands.anchor;
  const look = bp.bands.look;
  const cue = bp.bands.cue;
  const n = bp.bands.count;
  let outer = 0, main = 0, broken = 0, inner = 0, flower = 0, arches = 0, lifted = 0;
  const colors = { warm: 0 };
  for (let i = 0; i < n; i++) {
    const x = A[i * 3], y = A[i * 3 + 1], z = A[i * 3 + 2];
    const r = Math.hypot(x, z);
    if (r >= 5.75 && r <= 6.30 && y < 0.20) outer++;
    if (r >= 3.78 && r <= 4.45 && y < 0.22) main++;
    if (r >= 3.20 && r <= 3.58 && y < 0.16) broken++;
    if (r >= 2.08 && r <= 2.82 && y < 0.16) inner++;
    if (r <= 2.02) flower++;
    if (y > 0.42) lifted++;
    if (r >= 4.0 && r <= 5.05 && y > 0.16) arches++;
    if (A.length && bp.bands.color[i * 3] > 0.45 && bp.bands.color[i * 3 + 2] < 0.7) colors.warm++;
  }
  assert.ok(outer > 1100, `outer signature-rim particles ${outer}`);
  assert.ok(main > 1300, `main belt particles ${main}`);
  assert.ok(broken > 700, `broken arcs particles ${broken}`);
  assert.ok(inner > 450, `inner ring particles ${inner}`);
  assert.ok(flower > 800, `rosette particles ${flower}`);
  assert.ok(arches > 120, `crown arches particles ${arches}`);
  assert.ok(lifted > 0.03 * n, `3D lifted particles ${lifted}`);
  assert.ok(colors.warm > 150 && colors.warm < 1200, `warm-tinted dust is present but rare (${colors.warm})`);

  // the outer signature rim has four confident dark gaps (almost no bridging dust in them)
  const outerGaps = [[0.72, 0.14], [2.35, 0.17], [3.75, 0.10], [5.35, 0.15]];
  let outerInGap = 0, outerOnArc = 0;
  for (let i = 0; i < n; i++) {
    const y = A[i * 3 + 1], r = Math.hypot(A[i * 3], A[i * 3 + 2]);
    if (r < 5.82 || y > 0.17) continue;
    const th = Math.atan2(A[i * 3 + 2], A[i * 3]);
    const inGap = outerGaps.some(([center, half]) => {
      const dd = Math.abs(((th - center + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI);
      return dd < half;
    });
    if (inGap) outerInGap++; else outerOnArc++;
  }
  assert.ok(outerOnArc > 1200 && outerInGap < outerOnArc * 0.04, `outer rim gaps stay dark (${outerInGap} bridge vs ${outerOnArc} on arc)`);

  // main belt is broad: particles spread across several radial offsets, not one hairline
  let wideLeft = 0, wideRight = 0;
  for (let i = 0; i < n; i++) {
    const r = Math.hypot(A[i * 3], A[i * 3 + 2]);
    if (A[i * 3 + 1] < 0.2 && r > 3.8 && r < 4.45) {
      if (r < L.main.radius - 0.08) wideLeft++;
      if (r > L.main.radius + 0.08) wideRight++;
    }
  }
  assert.ok(wideLeft > 150 && wideRight > 150, `wide braided main belt (${wideLeft}/${wideRight})`);

  // whisper filigree flagged particles sit on the wavy silver orbit and there are enough
  const F = bp.filigree;
  let whisper = 0, glints = 0, nodes = 0, ticks = 0;
  for (let i = 0; i < F.count; i++) {
    if (F.cue[i * 4 + 3] === 1) {
      whisper++;
      const r = Math.hypot(F.anchor[i * 3], F.anchor[i * 3 + 2]);
      assert.ok(Math.abs(r - 3.76) < 0.085, `whisper particle radius ${r}`);
    }
    const k = F.look[i * 4 + 2];
    if (k === 1) glints++;
    if (k === 2) nodes++;
    if (k === 4) ticks++;
  }
  assert.equal(whisper, bp.allocations.filigree.whisper);
  assert.ok(whisper > 200 && glints > 250 && nodes > 50 && ticks > 400, `filigree mix ${whisper}/${glints}/${nodes}/${ticks}`);
  assert.ok(F.cue[0 * 4 + 0] < 0.12, "whisper motes are queued to re-form first after impact");

  // sparks: all three modes present, gold dominates, ice is a small accent
  const S = bp.sparks;
  const modes = [0, 0, 0], colorKinds = [0, 0, 0, 0];
  for (let i = 0; i < S.count; i++) {
    modes[S.form[i * 4 + 3]]++;
    colorKinds[S.form[i * 4 + 2]]++;
  }
  assert.ok(modes[0] > S.count * 0.35 && modes[1] > S.count * 0.25 && modes[2] > S.count * 0.08, `spark modes ${modes}`);
  const goldTotal = colorKinds[0] + colorKinds[1] + colorKinds[3];
  assert.ok(goldTotal > colorKinds[2], "warm spark kinds outnumber ice blue trails");
});

test("blueprint determinism: same seed identical buffers, another seed differs; custom tree scales anchors", () => {
  for (const tier of TIERS) {
    const a = createAltarBlueprint(tier, 20261225, TREE);
    const b = createAltarBlueprint(tier, 20261225, TREE);
    const c = createAltarBlueprint(tier, 7, TREE);
    for (const layerName of ["bands", "filigree"]) {
      for (const key of ["anchor", "color", "look", "orbit", "cue"]) {
        assert.deepEqual(a[layerName][key], b[layerName][key], `${tier}/${layerName}.${key} deterministic`);
      }
      assert.notDeepEqual(a[layerName].anchor, c[layerName].anchor, `${tier}/${layerName} changes with seed`);
    }
    for (const key of ["launch", "form", "drift"]) {
      assert.deepEqual(a.sparks[key], b.sparks[key], `${tier}/sparks.${key} deterministic`);
      assert.notDeepEqual(a.sparks[key], c.sparks[key], `${tier}/sparks.${key} changes with seed`);
    }
  }
  const custom = { base: 0, height: 10, radius: 3 };
  const bp = createAltarBlueprint("low", 42, custom);
  const rs = 3 / 4.28;
  assertClose(bp.tree.groundY, -0.18, 1e-12);
  assertClose(bp.tree.scale, rs, 1e-12);
  assertClose(bp.hit.x, 0.85 * rs, 1e-12);
  assertClose(bp.hit.z, 3.35 * rs, 1e-12);
  assert.deepEqual(custom, { base: 0, height: 10, radius: 3 }, "input tree is not mutated");
  let maxR = 0;
  for (let i = 0; i < bp.bands.count; i++) maxR = Math.max(maxR, Math.hypot(bp.bands.anchor[i * 3], bp.bands.anchor[i * 3 + 2]));
  assert.ok(maxR > 4.0 && maxR < 6.55 * rs, `custom tree anchors scale with radius (${maxR})`);
  const invalid = createAltarBlueprint("ultra", 20261225, TREE);
  assert.equal(invalid.quality, "high");
  assert.deepEqual(invalid.counts, { ...ALTAR_BREAKDOWN.high });
});

// ─────────────────────────────────────────────────────────────
// 3. Factory contract, shading resources & zero-alloc lifecycle
// ─────────────────────────────────────────────────────────────

test("factory requires THREE and exposes the documented API; no Math.random on create", () => {
  assert.throws(() => createStarAltar(), /THREE/);
  assert.throws(() => createStarAltar({ THREE: {} }), /THREE/);
  const { THREE: partial } = makeMockTHREE();
  delete partial.ShaderMaterial;
  assert.throws(() => createStarAltar({ THREE: partial }), /THREE/);

  const { THREE, stats } = makeMockTHREE();
  const realRandom = Math.random;
  let api;
  Math.random = () => { throw new Error("createStarAltar must not call Math.random"); };
  try {
    api = createStarAltar({ THREE, tree: TREE, quality: "high", seed: 20261225 });
  } finally {
    Math.random = realRandom;
  }
  assert.ok(api.group);
  for (const k of ["update", "reset", "setQuality", "dispose", "getState"]) assert.equal(typeof api[k], "function");
  assert.equal(api.quality, "high");
  assert.deepEqual(api.counts, { ...ALTAR_BREAKDOWN.high });
  assert.equal(api.timeline, ALTAR_TIMELINE);
  assert.equal(api.palette, ALTAR_PALETTE);
  assert.equal(api.group.name, "StarAltar");
  assertClose(api.group.position.x, 0, 1e-12);
  assertClose(api.group.position.y, -5.18, 1e-12);
  assertClose(api.group.position.z, 0, 1e-12);
  assert.equal(api.group.visible, true);
  assert.equal(api.group.children.length, 4);
  assert.ok(stats.byType.Group >= 1 && stats.byType.Mesh === 4 && stats.byType.ShaderMaterial === 3);

  // custom tree places the group at tree.base - .18; seed arg is accepted
  const api2 = createStarAltar({ THREE, tree: { base: 1.5, height: 9, radius: 3.6 }, quality: "low", seed: 7 });
  assertClose(api2.group.position.y, 1.32, 1e-12);
  assert.equal(api2.quality, "low");
  assert.deepEqual(api2.counts, { ...ALTAR_BREAKDOWN.low });
  assert.notDeepEqual(
    api2.layers.bands.geometry.attributes.aAnchor.array,
    api.layers.bands.geometry.attributes.aAnchor.array,
    "different tier/seed/tree data"
  );
});

test("four layers have correct names, orders, material flags, instancing and render budget", () => {
  const { THREE } = makeMockTHREE();
  const api = createStarAltar({ THREE, tree: TREE, quality: "balanced" });
  const [veil, bands, filigree, sparks] = api.group.children;
  assert.deepEqual([veil.name, bands.name, filigree.name, sparks.name], [
    "StarAltarVeil", "StarAltarBands", "StarAltarFiligree", "StarAltarSparks",
  ]);
  assert.deepEqual([veil.renderOrder, bands.renderOrder, filigree.renderOrder, sparks.renderOrder], [1, 2, 3, 3]);
  for (const mesh of [veil, bands, filigree, sparks]) {
    assert.equal(mesh.frustumCulled, false, `${mesh.name} no frustum pop`);
    assert.ok(mesh.renderOrder >= 1 && mesh.renderOrder <= 3, "orders in the requested 1–3 band");
    const m = mesh.material;
    assert.equal(m.transparent, true);
    assert.equal(m.blending, THREE.AdditiveBlending);
    assert.equal(m.depthWrite, false);
    assert.equal(m.depthTest, true);
    assert.equal(m.toneMapped, false);
    assert.equal(m.side, THREE.DoubleSide);
    assert.equal(typeof m.vertexShader, "string");
    assert.equal(typeof m.fragmentShader, "string");
  }
  assert.notEqual(veil.material, bands.material);
  assert.equal(bands.material, filigree.material, "bands + filigree share one particle material");
  assert.notEqual(bands.material, sparks.material);
  assert.equal(new Set([veil.material, bands.material, sparks.material]).size, 3);

  assert.equal(veil.geometry.isInstancedBufferGeometry, undefined, "veil is a fan BufferGeometry");
  assert.ok(veil.geometry.attributes.position.count >= 64, "smooth veil fan");
  for (const mesh of [bands, filigree, sparks]) {
    assert.ok(mesh.geometry.attributes.position, `${mesh.name} quad corners`);
    assert.equal(mesh.geometry.attributes.position.count, 4);
    assert.equal(mesh.geometry.index.length, 6);
    assert.equal(mesh.geometry.instanceCount > 100, true, `${mesh.name} instanceCount`);
  }
  assert.equal(bands.geometry.instanceCount, ALTAR_BREAKDOWN.balanced.bands);
  assert.equal(filigree.geometry.instanceCount, ALTAR_BREAKDOWN.balanced.filigree);
  assert.equal(sparks.geometry.instanceCount, ALTAR_BREAKDOWN.balanced.sparks);
  const expectedParticleAttrs = ["position", "aAnchor", "aColor", "aLook", "aOrbit", "aCue"];
  for (const mesh of [bands, filigree]) {
    assert.deepEqual(Object.keys(mesh.geometry.attributes).sort(), expectedParticleAttrs.sort());
  }
  assert.deepEqual(Object.keys(sparks.geometry.attributes).sort(), ["position", "aLaunch", "aForm", "aDrift"].sort());
  assert.deepEqual(Object.keys(api.layers).sort(), ["bands", "filigree", "sparks", "veil"].sort());
  assert.equal(api.layers.veil, veil);
  assert.equal(api.layers.bands, bands);
  assert.equal(api.layers.filigree, filigree);
  assert.equal(api.layers.sparks, sparks);
  // budget: 4 draw meshes, no textures, 4 calls
  assert.equal(api.group.children.length, 4);
});

test("shaders declare only uniforms/attributes that exist; initial steady uniforms are valid", () => {
  const { THREE } = makeMockTHREE();
  const api = createStarAltar({ THREE, tree: TREE, quality: "high" });
  const [veil, bands, filigree, sparks] = api.group.children;
  const materials = [veil.material, bands.material, filigree.material, sparks.material];
  const meshes = [veil, bands, filigree, sparks];

  for (let i = 0; i < materials.length; i++) {
    const m = materials[i];
    const src = `${m.vertexShader}\n${m.fragmentShader}`;
    assert.equal(/[^\x00-\x7F]/.test(src), false, `${meshes[i].name}: GLSL source must stay ASCII-only (WebGL)`);
    const declared = new Set();
    for (const match of src.matchAll(/\buniform\s+(?:float|int|vec[234]|mat[234])\s+([A-Za-z_]\w*)\s*;/g)) {
      declared.add(match[1]);
    }
    assert.ok(declared.size >= 5, `${meshes[i].name} declares uniforms`);
    for (const name of declared) {
      assert.ok(Object.prototype.hasOwnProperty.call(m.uniforms, name), `${meshes[i].name}: uniform ${name} supplied`);
    }
    for (const match of src.matchAll(/\battribute\s+(?:float|vec[234])\s+([A-Za-z_]\w*)\s*;/g)) {
      assert.ok(meshes[i].geometry.attributes[match[1]], `${meshes[i].name}: attribute ${match[1]} supplied`);
    }
    for (const [name, uniform] of Object.entries(m.uniforms)) {
      const v = uniform.value;
      if (typeof v === "number") assert.ok(Number.isFinite(v), `${meshes[i].name}/${name} finite number`);
      else if (v && typeof v === "object") {
        for (const k of ["x", "y", "z", "r", "g", "b"]) {
          if (k in v) assert.ok(Number.isFinite(v[k]), `${meshes[i].name}/${name}.${k} finite`);
        }
      }
    }
  }

  // key uniforms exist and are seeded to the completed steady pose
  const U = api.uniforms;
  for (const name of [
    "uTime", "uElapsed", "uLive", "uWake", "uGather", "uSettle", "uRipple", "uFade", "uDim",
    "uGain", "uHit", "uSilver", "uIce", "uIcePale", "uGlacier", "uLavender", "uLavenderDeep",
    "uGold", "uChampagne", "uVeilR", "uLayoutScale", "uSpiralR0", "uSpiralY0", "uSpiralRise", "uTreeScale",
  ]) assert.ok(U[name] && U[name].value != null, `api.uniforms.${name}`);
  assert.equal(U.uTime, bands.material.uniforms.uTime, "shared uniform object identity");
  assert.equal(U.uFade, veil.material.uniforms.uFade);
  assert.equal(U.uHit, sparks.material.uniforms.uHit);
  assert.equal(U.uTime.value, 0);
  assert.equal(U.uElapsed.value, 8.4);
  assert.equal(U.uLive.value, 0);
  assert.equal(U.uWake.value, 0);
  assert.equal(U.uGather.value, 0);
  assert.equal(U.uSettle.value, 1);
  assert.equal(U.uRipple.value, 0);
  assert.equal(U.uFade.value, 1);
  assert.equal(U.uDim.value, 1);
  assert.equal(U.uGain.value, ALTAR_DEFAULT_GAIN);
  assertClose(U.uHit.value.x, 0.85, 1e-12);
  assertClose(U.uHit.value.y, 3.35, 1e-12);
  assertClose(U.uVeilR.value, ALTAR_LAYOUT.veilRadius, 1e-12);
  assertClose(U.uLayoutScale.value, 1, 1e-12);
  assertClose(U.uSpiralR0.value, 5.23, 1e-12);
  assertClose(U.uSpiralY0.value, 0.40, 1e-12);
  assertClose(U.uSpiralRise.value, 11.48, 1e-12);
  assertClose(U.uSilver.value.r, parseInt(ALTAR_PALETTE.silver.slice(1, 3), 16) / 255, 1e-12);
  assertClose(U.uGold.value.r, 1, 1e-12);
  assertClose(U.uIce.value.b, 1, 1e-12);

  const veils = veil.material.fragmentShader;
  for (const token of ["uVeilR", "uLayoutScale", "uHit", "smoothstep(0.25, 1.20, t)", "WHISPER_START", "uRipple"]) {
    assert.ok(veils.includes(token), `veil shader has ${token}`);
  }
  const pv = bands.material.vertexShader;
  const pf = bands.material.fragmentShader;
  for (const token of ["aOrbit", "aCue", "uElapsed", "uLive", "uSettle", "uRipple", "uWake", "uGather", "uFade", "uDim", "uGain", "uSilver", "uGold"]) {
    assert.ok(pv.includes(token), `particle vertex shader has ${token}`);
  }
  for (const token of ["four-point", "cut-diamond", "graduation tick", "vKind", "uSilver"]) {
    assert.ok(pf.includes(token), `particle fragment shader has ${token}`);
  }
  const sv = sparks.material.vertexShader;
  for (const token of ["uSpiralR0", "uSpiralY0", "uSpiralRise", "uTreeScale", "aLaunch", "aForm", "aDrift", "uElapsed", "uLive"]) {
    assert.ok(sv.includes(token), `spark vertex shader has ${token}`);
  }
  // all shaders avoid fragile normalize(0) and unsupported derivative reliance
  for (const m of materials) {
    assert.equal(/\bnormalize\s*\(/.test(m.vertexShader + m.fragmentShader), false, "no unguarded normalize()");
  }
});

test("update: skipintro/steady pose, live intro windows, preview-reel reset and 8.1s seamless handoff", () => {
  const { THREE } = makeMockTHREE();
  const api = createStarAltar({ THREE, tree: TREE, quality: "high" });
  const U = api.uniforms;
  const { veil, bands, filigree, sparks } = api.layers;
  const init = api.getState();
  assert.deepEqual(init, {
    quality: "high", elapsed: 8.4, time: 0, steady: true, live: false, reduced: false,
    exporting: false, mix: 0, dim: 1, fade: 1, presence: 1, visible: true,
  });
  assert.equal(api.group.visible, true);
  assert.equal(veil.visible && bands.visible && filigree.visible, true);
  assert.equal(sparks.visible, false, "no wake sparks in steady state");

  // live intro t=0: nothing yet; opening whisper ring starts at 0.25s
  api.update(0, 10, { steady: false, mix: 0, dim: 1, reduced: false, exporting: false });
  assert.equal(U.uTime.value, 10);
  assert.equal(U.uElapsed.value, 0);
  assert.equal(U.uLive.value, 1);
  assert.equal(U.uSettle.value, 0);
  assert.equal(U.uRipple.value, 0);
  assert.equal(U.uWake.value, 0);
  assert.equal(U.uGather.value, 0);
  assert.equal(api.group.visible, false, "before .25s only the floor glows; altar stays hidden");
  assert.equal(sparks.visible, false);
  assert.equal(api.getState().live, true);
  assert.equal(api.getState().steady, false);

  api.update(0.1, 10.1, { steady: false, mix: 0, dim: 1 });
  assert.equal(api.group.visible, false);
  api.update(ALTAR_TIMELINE.whisperStart - 0.001, 10.2, { steady: false, mix: 0, dim: 1 });
  assert.equal(api.group.visible, false);
  api.update(ALTAR_TIMELINE.whisperStart, 10.3, { steady: false, mix: 0, dim: 1 });
  assert.equal(api.group.visible, true, "at .25s the whisper prelude takes over");
  assert.equal(U.uElapsed.value, 0.25);
  assert.equal(U.uLive.value, 1);

  // wake window: ripple, sparks and gather are live-driven
  api.update(3.0, 30, { steady: false, mix: 0, dim: 1 });
  assert.ok(U.uWake.value > 0, "rim wakes at 3s");
  assert.ok(U.uRipple.value > 0.9, "impact ripple is active at 3s");
  assert.equal(U.uGather.value, 0, "gather starts at 4.35s");
  assert.equal(U.uSettle.value, 0, "calm phase starts at 5.8s");
  assert.equal(sparks.visible, true, "gold sparks draw during the wake");
  assert.equal(api.group.visible, true);
  api.update(5.7, 40, { steady: false, mix: 0, dim: 1 });
  assert.ok(U.uGather.value > 0.5);
  assert.ok(U.uWake.value > 0);
  assert.equal(sparks.visible, true);
  api.update(ALTAR_TIMELINE.sparkEnd, 41, { steady: false, mix: 0, dim: 1 });
  assert.equal(sparks.visible, false, "sparks are gone by 7.6s");
  assert.equal(api.group.visible, true);

  // 8.1s (live) vs steady at 8.4s: everything the shaders use is already identical except live/time markers
  api.update(8.1, 50, { steady: false, mix: 0, dim: 1, reduced: false, exporting: false });
  assert.equal(U.uLive.value, 1);
  assert.equal(U.uElapsed.value, 8.1);
  assert.equal(U.uTime.value, 50);
  assert.equal(U.uSettle.value, 1);
  assert.equal(U.uRipple.value, 0);
  assert.equal(U.uWake.value, 0);
  assert.equal(U.uGather.value, 0);
  assert.equal(sparks.visible, false);
  assert.equal(api.group.visible, true);
  const liveSnapshot = snapshotUniforms(U);
  api.update(8.4, 50, { steady: true, mix: 0, dim: 1, reduced: false, exporting: false });
  const steadySnapshot = snapshotUniforms(U);
  for (const key of Object.keys(steadySnapshot)) {
    if (key === "uLive" || key === "uElapsed") continue;
    assert.deepEqual(steadySnapshot[key], liveSnapshot[key], `handoff uniform ${key} stays continuous`);
  }
  assert.equal(U.uLive.value, 0);
  assert.equal(U.uElapsed.value, 8.4);
  assert.equal(U.uTime.value, 50, "clock keeps running through the handoff (no rotational pop)");
  assert.equal(api.group.visible, true);
  assert.equal(api.getState().steady, true);
  assert.equal(api.getState().live, false);
  // and the same holds just before the app's switch threshold (8.39999s)
  api.update(8.39999, 60, { steady: false, mix: 0, dim: 1 });
  const nearEnd = snapshotUniforms(U);
  api.update(8.4, 60, { steady: true, mix: 0, dim: 1 });
  const steady60 = snapshotUniforms(U);
  for (const key of Object.keys(steady60)) {
    if (key === "uLive" || key === "uElapsed") continue;
    assert.deepEqual(steady60[key], nearEnd[key], `near-end continuity (${key})`);
  }

  // skipintro / revisit: steady=true with elapsed=0 or progress time shows completed altar immediately
  api.update(0, 0, { steady: true, mix: 0, dim: 1 });
  assert.equal(U.uLive.value, 0);
  assert.equal(U.uElapsed.value, 8.4);
  assert.equal(U.uSettle.value, 1);
  assert.equal(U.uWake.value, 0);
  assert.equal(U.uRipple.value, 0);
  assert.equal(U.uGather.value, 0);
  assert.equal(U.uTime.value, 0);
  assert.equal(api.group.visible, true, "skipintro directly shows completed ring");
  assert.equal(sparks.visible, false);
  api.update(2.0, 99, { steady: true, mix: 0, dim: 1 });
  assert.equal(U.uTime.value, 99, "steady receives the running world clock");
  assert.equal(U.uElapsed.value, 8.4);
  assert.equal(api.group.visible, true);
  // omitted options default to steady=true, as a manual caller would expect
  api.update(1.2, 7.7);
  assert.equal(U.uLive.value, 0);
  assert.equal(U.uElapsed.value, 8.4);
  assert.equal(U.uTime.value, 7.7);
  assert.equal(api.group.visible, true);
});

function snapshotUniforms(U) {
  const out = {};
  for (const [key, u] of Object.entries(U)) {
    const v = u.value;
    if (typeof v === "number") out[key] = v;
    else if (v && typeof v === "object") {
      const copy = {};
      for (const k of ["x", "y", "z", "r", "g", "b"]) if (k in v) copy[k] = v[k];
      out[key] = copy;
    }
  }
  return out;
}

test("update: galaxy fade erodes cleanly and restores; dim attenuates; exporting/reduced force steady", () => {
  const { THREE } = makeMockTHREE();
  const api = createStarAltar({ THREE, tree: TREE, quality: "balanced" });
  const U = api.uniforms;
  const base = { steady: true, dim: 1 };

  // galaxy fade: monotonically less visible, fully hidden at ≥ .48, restored when mix returns to 0
  let prevFade = Infinity;
  for (const mix of [0, 0.04, 0.12, 0.20, 0.26, 0.34, 0.42, 0.48, 0.65, 1]) {
    api.update(8.4, 12, { ...base, mix });
    const expected = altarGalaxyFade(mix);
    assertClose(U.uFade.value, expected, 1e-12, `uFade at mix ${mix}`);
    assert.ok(U.uFade.value <= prevFade + 1e-12);
    prevFade = U.uFade.value;
    if (mix >= 0.48) {
      assert.equal(U.uFade.value, 0);
      assert.equal(api.group.visible, false, `hidden in galaxy at mix ${mix}`);
      assert.equal(api.layers.veil.visible, false);
      assert.equal(api.layers.sparks.visible, false);
    } else {
      assert.ok(U.uFade.value > 0);
      assert.equal(api.group.visible, true, `visible at mix ${mix}`);
    }
  }
  api.update(8.4, 13, { ...base, mix: 0 });
  assert.equal(U.uFade.value, 1);
  assert.equal(api.group.visible, true);
  assert.equal(api.layers.veil.visible && api.layers.bands.visible && api.layers.filigree.visible, true, "restored after mix returns to 0");
  assert.equal(U.uFade.value, 1);

  // focus dim: multiplies intensity, still visible at .26; zero hides; NaN defaults to 1; clamps
  api.update(8.4, 13, { steady: true, mix: 0, dim: 0.26 });
  assertClose(U.uDim.value, 0.26, 1e-12);
  assert.equal(api.group.visible, true, "dim .26 attenuates but keeps the ring");
  assertClose(api.getState().presence, altarDimGain(0.26), 1e-12);
  api.update(8.4, 13, { steady: true, mix: 0, dim: 0 });
  assert.equal(U.uDim.value, 0);
  assert.equal(api.group.visible, false, "dim 0 fully dark");
  api.update(8.4, 13, { steady: true, mix: 0, dim: NaN });
  assert.equal(U.uDim.value, 1);
  assert.equal(api.group.visible, true);
  api.update(8.4, 13, { steady: true, mix: 0, dim: 9 });
  assert.equal(U.uDim.value, 1);
  api.update(8.4, 13, { steady: true, mix: 0, dim: -3 });
  assert.equal(U.uDim.value, 0);
  assert.equal(api.group.visible, false);

  // exporting: even if steady=false is passed, show the completed altar; clock continues
  api.update(0.4, 31.25, { steady: false, exporting: true, mix: 0, dim: 1, reduced: false });
  assert.equal(U.uLive.value, 0, "exporting forces steady pose");
  assert.equal(U.uElapsed.value, 8.4);
  assert.equal(U.uTime.value, 31.25);
  assert.equal(U.uSettle.value, 1);
  assert.equal(api.group.visible, true, "postcard/short film still contain the permanent star ring");
  assert.equal(api.getState().exporting, true);
  assert.equal(api.getState().live, false);
  assert.equal(api.layers.sparks.visible, false);

  // reduced: completed pose + frozen animation clock, regardless of elapsed/steady/time
  for (const steady of [false, true]) {
    api.update(0.5, 88.8, { steady, reduced: true, mix: 0, dim: 1, exporting: false });
    assert.equal(U.uLive.value, 0);
    assert.equal(U.uElapsed.value, 8.4);
    assert.equal(U.uTime.value, 0, "clock frozen → no rotation and no twinkle");
    assert.equal(U.uSettle.value, 1);
    assert.equal(U.uRipple.value, 0);
    assert.equal(U.uWake.value, 0);
    assert.equal(U.uGather.value, 0);
    assert.equal(api.group.visible, true);
    assert.equal(api.getState().reduced, true);
    assert.equal(api.getState().live, false);
  }
  // reduced also freezes while steady: updating with a new time must not move uTime
  api.update(0, 999, { steady: true, reduced: true, mix: 0, dim: 1 });
  assert.equal(U.uTime.value, 0);
  assert.equal(U.uLive.value, 0);
  // ...and with reduced off the clock is live again
  api.update(0, 12.5, { steady: true, reduced: false, mix: 0, dim: 1 });
  assert.equal(U.uTime.value, 12.5);

  // invalid/oversized inputs sanitised in live mode too
  api.update(NaN, NaN, { steady: false, mix: NaN, dim: NaN, reduced: false, exporting: false });
  assert.equal(U.uElapsed.value, 0);
  assert.equal(U.uTime.value, 0);
  assert.equal(U.uFade.value, 1);
  assert.equal(U.uDim.value, 1);
  assert.equal(U.uLive.value, 1);
  assert.equal(api.group.visible, false);
  api.update(-4, -9, { steady: false, mix: -5, dim: 99, reduced: false, exporting: false });
  assert.equal(U.uElapsed.value, 0);
  assert.equal(U.uTime.value, 0);
  assert.equal(U.uFade.value, 1);
  assert.equal(U.uDim.value, 1);
  api.update(999, 999, { steady: false, mix: 0, dim: 1 });
  assert.equal(U.uElapsed.value, 8.4);
  assert.equal(U.uTime.value, 999);
  assert.equal(U.uLive.value, 1);
  assert.equal(U.uSettle.value, 1);
  assert.equal(U.uRipple.value, 0);
  assert.equal(U.uWake.value, 0);
  assert.equal(U.uGather.value, 0);
  assert.equal(api.group.visible, true, "live elapsed beyond 8.4 clamps to completed pose");
  assert.equal(api.layers.sparks.visible, false);
});

test("reset(): returns to creation state from any live/steady state, repeatably, keeps quality/gain", () => {
  const { THREE } = makeMockTHREE();
  const api = createStarAltar({ THREE, tree: TREE, quality: "high" });
  const U = api.uniforms;
  const initState = api.getState();
  const initUniforms = snapshotUniforms(U);

  api.update(3.3, 42, { steady: false, mix: 0.2, dim: 0.6, reduced: false, exporting: false });
  assert.equal(U.uLive.value, 1);
  api.reset();
  assert.deepEqual(api.getState(), initState);
  assert.deepEqual(snapshotUniforms(U), initUniforms);
  assert.equal(api.group.visible, true, "reset lands on the calm completed altar");
  assert.equal(U.uLive.value, 0);
  assert.equal(U.uElapsed.value, 8.4);
  assert.equal(U.uTime.value, 0);
  assert.equal(U.uFade.value, 1);
  assert.equal(U.uDim.value, 1);

  // simulate replayIntro: reset, then run live from t=0 again, then reset again
  api.update(0, 100, { steady: false, mix: 0, dim: 1 });
  assert.equal(U.uLive.value, 1);
  assert.equal(api.group.visible, false);
  api.update(2.6, 102, { steady: false, mix: 0, dim: 1 });
  assert.equal(U.uLive.value, 1);
  assert.equal(api.group.visible, true);
  assert.ok(U.uRipple.value > 0);
  api.update(8.4, 108, { steady: true, mix: 0, dim: 1 });
  assert.equal(api.getState().steady, true);
  api.reset();
  assert.deepEqual(api.getState(), initState);
  api.reset();
  assert.deepEqual(api.getState(), initState);

  // reset keeps selected quality and the live-tunable uGain
  api.setQuality("low");
  U.uGain.value = 1.2;
  api.update(4, 9, { steady: false, mix: 0, dim: 0.5 });
  api.reset();
  assert.equal(api.quality, "low");
  assert.equal(U.uGain.value, 1.2, "tuning gain is preserved");
  assert.equal(U.uDim.value, 1, "visual state is reset");
  assert.equal(api.getState().quality, "low");
});

test("setQuality swaps pre-built tier geometries without allocation and ignores invalid names", () => {
  const { THREE, stats } = makeMockTHREE();
  const api = createStarAltar({ THREE, tree: TREE, quality: "high" });
  const layers = api.layers;
  const highGeo = {
    veil: layers.veil.geometry,
    bands: layers.bands.geometry,
    filigree: layers.filigree.geometry,
    sparks: layers.sparks.geometry,
  };
  const materialRefs = [layers.veil.material, layers.bands.material, layers.filigree.material, layers.sparks.material];
  const created = stats.created;

  assert.equal(api.setQuality("low"), "low");
  assert.equal(api.quality, "low");
  assert.deepEqual(api.counts, { ...ALTAR_BREAKDOWN.low });
  assert.equal(layers.veil.geometry, highGeo.veil, "veil geometry is tier-independent");
  assert.notEqual(layers.bands.geometry, highGeo.bands);
  assert.notEqual(layers.filigree.geometry, highGeo.filigree);
  assert.notEqual(layers.sparks.geometry, highGeo.sparks);
  assert.equal(layers.bands.geometry.instanceCount, ALTAR_BREAKDOWN.low.bands);
  assert.equal(layers.filigree.geometry.instanceCount, ALTAR_BREAKDOWN.low.filigree);
  assert.equal(layers.sparks.geometry.instanceCount, ALTAR_BREAKDOWN.low.sparks);
  assert.equal(layers.bands.geometry.attributes.aAnchor.array.length, ALTAR_BREAKDOWN.low.bands * 3);
  assert.deepEqual([layers.veil.material, layers.bands.material, layers.filigree.material, layers.sparks.material], materialRefs);
  assert.equal(stats.created, created, "tier switch must not allocate");

  assert.equal(api.setQuality("balanced"), "balanced");
  assert.equal(api.quality, "balanced");
  assert.equal(layers.bands.geometry.instanceCount, ALTAR_BREAKDOWN.balanced.bands);
  assert.equal(layers.filigree.geometry.instanceCount, ALTAR_BREAKDOWN.balanced.filigree);
  assert.equal(layers.sparks.geometry.instanceCount, ALTAR_BREAKDOWN.balanced.sparks);
  assert.deepEqual(api.counts, { ...ALTAR_BREAKDOWN.balanced });
  assert.notEqual(layers.bands.geometry, highGeo.bands);
  assert.equal(stats.created, created);

  for (const bad of ["ultra", "HIGH", "", null, undefined, 2]) {
    assert.equal(api.setQuality(bad), "balanced", `invalid tier ${String(bad)} keeps balanced`);
    assert.equal(api.quality, "balanced");
  }
  assert.equal(api.setQuality("high"), "high");
  assert.equal(api.quality, "high");
  assert.equal(layers.bands.geometry, highGeo.bands, "pre-built high geometry restored");
  assert.equal(layers.filigree.geometry, highGeo.filigree);
  assert.equal(layers.sparks.geometry, highGeo.sparks);
  assert.equal(stats.created, created);
  assert.equal(api.group.children.length, 4, "no meshes were added or removed");
});

test("update: zero allocations, no Math.random, frozen options accepted; quality switching inside loop", () => {
  const { THREE, stats } = makeMockTHREE();
  const api = createStarAltar({ THREE, tree: TREE, quality: "high" });
  const U = api.uniforms;
  const created = stats.created;
  const geoBefore = [api.layers.bands.geometry, api.layers.filigree.geometry, api.layers.sparks.geometry];
  const attrsBefore = geoBefore.map((g) => g.attributes.aAnchor ? g.attributes.aAnchor.array : g.attributes.aLaunch.array);
  const frozenOpts = [
    Object.freeze({ steady: false, mix: 0, dim: 1, reduced: false, exporting: false }),
    Object.freeze({ steady: true, mix: 0, dim: 1, reduced: false, exporting: false }),
    Object.freeze({ steady: false, mix: 0.3, dim: 0.26, reduced: false, exporting: true }),
    Object.freeze({ steady: false, mix: 0, dim: 1, reduced: true, exporting: false }),
    Object.freeze({ steady: false, mix: 1, dim: 0.7, reduced: false, exporting: false }),
  ];
  const realRandom = Math.random;
  Math.random = () => { throw new Error("update() must not call Math.random"); };
  try {
    for (let i = 0; i < 480; i++) {
      const t = (i % 90) * 0.1;
      const time = i * 0.37;
      const o = frozenOpts[i % frozenOpts.length];
      api.update(t, time, o);
      if (i % 40 === 0) api.setQuality(i % 80 === 0 ? "balanced" : "high");
      assert.ok(Number.isFinite(U.uTime.value));
      assert.ok(Number.isFinite(U.uElapsed.value));
      assert.ok(Number.isFinite(U.uFade.value));
      assert.ok(Number.isFinite(U.uDim.value));
    }
    // no argument / partial options forms
    api.update(1.2);
    api.update(1.2, 2.3, {});
    api.update(1.2, 2.3, { steady: false });
    api.update(1.2, 2.3, { steady: false, mix: 0.1 });
    assert.equal(stats.created, created, "no THREE objects constructed after create()");
    assert.equal(api.group.children.length, 4);
    assert.equal(api.layers.bands.geometry, geoBefore[0], "high geometry restored");
    assert.equal(api.layers.bands.geometry.attributes.aAnchor.array, attrsBefore[0], "buffer arrays are never rebuilt");
  } finally {
    Math.random = realRandom;
  }
});

test("dispose: idempotent, unlinks parent, clears children, disposes every tier geometry and all 3 materials", () => {
  const { THREE, stats } = makeMockTHREE();
  const api = createStarAltar({ THREE, tree: TREE, quality: "high" });
  const parent = new THREE.Group();
  parent.add(api.group);
  assert.equal(parent.children.length, 1);
  const allGeos = new Set();
  const allMats = new Set();
  const tiers = {};
  for (const tier of ["high", "balanced", "low"]) {
    api.setQuality(tier);
    tiers[tier] = {
      bands: api.layers.bands.geometry,
      filigree: api.layers.filigree.geometry,
      sparks: api.layers.sparks.geometry,
    };
    allGeos.add(tiers[tier].bands);
    allGeos.add(tiers[tier].filigree);
    allGeos.add(tiers[tier].sparks);
  }
  const veilGeo = api.layers.veil.geometry;
  allGeos.add(veilGeo);
  allMats.add(api.layers.veil.material);
  allMats.add(api.layers.bands.material);
  allMats.add(api.layers.sparks.material);
  assert.equal(allGeos.size, 10, "veil + 3 tiers × 3 particle layers");
  assert.equal(allMats.size, 3, "veil, shared particle, sparks");
  for (const g of allGeos) assert.equal(g.disposed, false);
  for (const m of allMats) assert.equal(m.disposed, false);
  api.setQuality("balanced"); // active balanced, other tiers exist only via prebuilt geometry
  const before = stats.created;

  api.dispose();
  assert.equal(parent.children.length, 0, "group unlinked from scene parent");
  assert.equal(api.group.parent, null);
  assert.equal(api.group.children.length, 0, "group cleared");
  assert.equal(api.group.visible, false);
  assert.equal(api.getState().visible, false);
  for (const g of allGeos) {
    assert.equal(g.disposed, true, "geometry disposed (including unmounted tiers)");
    assert.equal(g.disposeCalls, 1);
  }
  for (const m of allMats) {
    assert.equal(m.disposed, true, "material disposed");
    assert.equal(m.disposeCalls, 1);
  }
  // no textures were created; shader-only module
  assert.equal(stats.byType.Texture || 0, 0);
  assert.equal(stats.byType.DataTexture || 0, 0);
  assert.equal(stats.byType.CanvasTexture || 0, 0);

  // repeated dispose and post-dispose lifecycle calls are safe no-ops
  api.dispose();
  api.dispose();
  for (const g of allGeos) assert.equal(g.disposeCalls, 1);
  for (const m of allMats) assert.equal(m.disposeCalls, 1);
  api.update(3.0, 12, { steady: false, mix: 0, dim: 1 });
  api.reset();
  assert.equal(api.setQuality("low"), "balanced", "setQuality after dispose keeps the last tier");
  assert.equal(api.quality, "balanced");
  assert.equal(api.group.visible, false, "disposed module cannot be revived by update");
  assert.equal(stats.created, before, "no allocation after dispose");
});

test("two factories are independent (uniform objects, geometries, parent/dispose)", () => {
  const { THREE } = makeMockTHREE();
  const a = createStarAltar({ THREE, tree: TREE, quality: "balanced" });
  const b = createStarAltar({ THREE, tree: TREE, quality: "balanced" });
  assert.notEqual(a.group, b.group);
  assert.notEqual(a.uniforms.uTime, b.uniforms.uTime);
  assert.notEqual(a.layers.bands.geometry, b.layers.bands.geometry);
  assert.notEqual(a.layers.bands.material, b.layers.bands.material);
  a.update(2.7, 33, { steady: false, mix: 0.1, dim: 0.4 });
  assert.equal(b.uniforms.uTime.value, 0);
  assert.equal(b.uniforms.uLive.value, 0);
  assert.equal(b.uniforms.uDim.value, 1);
  assert.equal(b.group.visible, true);
  const parentA = new THREE.Group();
  parentA.add(a.group);
  a.dispose();
  assert.equal(parentA.children.length, 0);
  assert.equal(b.group.visible, true);
  assert.equal(b.layers.bands.geometry.disposed, false);
  b.update(2.7, 33, { steady: false, mix: 0.1, dim: 0.4 });
  assert.equal(b.uniforms.uLive.value, 1);
  assert.equal(b.group.visible, true);
  b.dispose();
});

test("shader numeric safety: no unguarded sqrt/pow of possibly negative values, finite initial state", () => {
  const { THREE } = makeMockTHREE();
  const api = createStarAltar({ THREE, tree: TREE });
  for (const name of ["veil", "bands", "filigree", "sparks"]) {
    const m = api.layers[name].material;
    const src = `${m.vertexShader}\n${m.fragmentShader}`;
    // We never use raw derivative extensions (fwidth / dFdx) or textures.
    assert.equal(/\b(fwidth|dFdx|dFdy)\s*\(/.test(src), false, `${name}: no derivative dependence`);
    assert.equal(/\btexture(?:2D|Cube)?\s*\(/.test(src), false, `${name}: procedural / texture-free`);
    // All square roots are wrapped in max(..., 0.001) style guards or taken on non-negative expressions.
    for (const match of src.matchAll(/sqrt\s*\(([^()]*)\)/g)) {
      const arg = match[1];
      assert.ok(/max\s*\(/.test(arg) || /^r2|^dot|^\(?q\b/.test(arg) || !/[a-zA-Z_]/.test(arg),
        `${name}: guarded sqrt(${arg})`);
    }
  }
  // driving update with an exhaustive grid never yields NaN in any numeric uniform
  const U = api.uniforms;
  for (const steady of [false, true]) {
    for (let i = 0; i <= 84; i++) {
      api.update(i / 10, i * 0.73, { steady, mix: 0, dim: 1, reduced: false, exporting: false });
      for (const [k, u] of Object.entries(U)) {
        const v = u.value;
        if (typeof v === "number") assert.ok(Number.isFinite(v), `${k} finite at t=${i / 10} steady=${steady}`);
        else if (v && typeof v === "object" && "x" in v) {
          assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y), `${k} vector finite`);
        }
      }
    }
  }
});
