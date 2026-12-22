// tests/winter-lanterns.test.mjs — run with: node --test tests/winter-lanterns.test.mjs
//
// Pure Node tests (no browser, no GPU, no external packages). Part one imports the
// module without THREE or DOM and exercises its pure helpers. Part two drives the real
// factory against vendored Three.js r170 objects and a minimal recording 2D-canvas
// shim, checking projection/layout, sprite budget, static-base / cadenced-overlay
// behaviour, reduced-motion freeze, quality switching and complete disposal.

import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../vendor/three/three.module.js";
import createWinterLanternsDefault, {
  LANTERN_LIMITS,
  LANTERN_CANVAS,
  LANTERN_GLOW_REGIONS,
  LANTERN_OVERLAY_REGIONS,
  LANTERN_SAFE_BOUNDS,
  LANTERN_SUMMARY,
  normalizeLanternQuality,
  lanternPreset,
  lanternFade,
  lanternPulse,
  lanternProjectionBasis,
  lanternScreenToLocal,
  createLanternRng,
  deriveLanternSeed,
  getLanternSlots,
  resolveLanternSlots,
  getLanternBounds,
  isLanternSlotSafe,
  getLanternCanvasPlan,
  createWinterLanterns,
} from "../js/winter-lanterns.js";

const EPS = 1e-9;
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers — no DOM / no THREE dependencies
// ─────────────────────────────────────────────────────────────────────────────

test("module surface is complete and import-time pure (usable with a fake THREE namespace)", () => {
  assert.equal(createWinterLanternsDefault, createWinterLanterns);
  assert.equal(globalThis.document, undefined, "Node has no document during pure import");
  assert.equal(LANTERN_SUMMARY.name, "winter-lanterns");
  assert.deepEqual(LANTERN_SUMMARY.order, ["high", "balanced", "low"]);
  assert.equal(typeof lanternFade, "function");
  assert.equal(typeof lanternPulse, "function");
  assert.equal(typeof getLanternSlots, "function");
  assert.equal(typeof resolveLanternSlots, "function");
  assert.equal(typeof getLanternBounds, "function");
  assert.equal(typeof isLanternSlotSafe, "function");
  assert.equal(typeof lanternScreenToLocal, "function");
  assert.equal(typeof getLanternCanvasPlan, "function");
  assert.equal(typeof createWinterLanterns, "function");
});

test("normalizeLanternQuality folds synonyms and defaults unknown values to high", () => {
  for (const q of ["high", "HIGH", " high ", "auto", "ultra", "", null, undefined, 5, {}]) {
    assert.equal(normalizeLanternQuality(q), "high");
  }
  for (const q of ["balanced", "medium", "MID", "1", " mid "]) {
    assert.equal(normalizeLanternQuality(q), "balanced");
  }
  for (const q of ["low", "minimal", "0", "potato", " LOW "]) {
    assert.equal(normalizeLanternQuality(q), "low");
  }
});

test("lanternPreset uses a safe aspect threshold and sane fallbacks", () => {
  assert.equal(lanternPreset(1440 / 900), "wide");
  assert.equal(lanternPreset(390 / 844), "portrait");
  assert.equal(lanternPreset(LANTERN_LIMITS.WIDE_MIN_ASPECT), "wide");
  assert.equal(lanternPreset(LANTERN_LIMITS.WIDE_MIN_ASPECT - 0.001), "portrait");
  assert.equal(lanternPreset(0), "wide"); // invalid ratios fall back to the desktop 1.6 layout
  assert.equal(lanternPreset(NaN), "wide");
  assert.equal(lanternPreset(Infinity), "wide");
  assert.equal(lanternPreset(0.4), "portrait");
  assert.equal(lanternPreset(4), "wide");
});

test("lanternFade: full at rest, smoothly darkens in galaxy, brightens from dim intro, scales with dim", () => {
  assert.equal(lanternFade(0, 1, 1), 1);
  assert.equal(lanternFade(0, 1, 1), 1);
  assert.equal(lanternFade(LANTERN_LIMITS.GALAXY_START, 1, 1), 1);
  assert.equal(lanternFade(LANTERN_LIMITS.GALAXY_END, 1, 1), 0);
  assert.equal(lanternFade(1, 1, 1), 0);
  assert.equal(lanternFade(0, 1, 0), 0);
  assert.equal(lanternFade(0, 0, 1), 0, "intro=0 is fully dark so delayed cues can hide the layer");
  assert.equal(LANTERN_LIMITS.INTRO_MIN_ALPHA, 0);
  assert.equal(lanternFade(0, LANTERN_LIMITS.INTRO_MIN_ALPHA, 1), 0);
  assert.ok(near(lanternFade(0, 1, 0.5), 0.5, 1e-12));

  let prev = 2;
  for (let i = 0; i <= 40; i++) {
    const g = i / 40;
    const f = lanternFade(g, 1, 1);
    assert.ok(f >= 0 && f <= 1);
    assert.ok(f <= prev + 1e-12, "galaxy fade is monotonic non-increasing");
    prev = f;
  }
  prev = -1;
  for (let i = 0; i <= 40; i++) {
    const intro = i / 40;
    const f = lanternFade(0, intro, 1);
    assert.ok(f >= LANTERN_LIMITS.INTRO_MIN_ALPHA - 1e-12 && f <= 1 + 1e-12);
    assert.ok(f >= prev - 1e-12, "intro brighten is monotonic non-decreasing");
    prev = f;
  }
  // Intro=1 is precisely full brightness for skipintro/revisit/export integration.
  assert.ok(near(lanternFade(0, 1, 1), 1, 1e-12));
  // App integration cue: lanternIntro = clamp((introElapsed - 3.6) / 2.8, 0, 1).
  // The star-altar beats (0.7–2.9 s) and the delay boundary (3.6 s) stay fully hidden,
  // then the lanterns rise smoothly and are full by ~6.4 s (export still forces intro=1).
  const appGauge = (elapsed) => Math.min(1, Math.max(0, (elapsed - 3.6) / 2.8));
  for (const ie of [0.7, 1.8, 2.9, 3.2, 3.6]) {
    assert.equal(lanternFade(0, appGauge(ie), 1), 0, `hidden at introElapsed=${ie}`);
  }
  const g45 = lanternFade(0, appGauge(4.5), 1);
  const g52 = lanternFade(0, appGauge(5.2), 1);
  const g59 = lanternFade(0, appGauge(5.9), 1);
  assert.ok(g45 > 0 && g45 < g52 && g52 < g59 && g59 < 1, "smooth dark-to-bright ramp after 3.6 s");
  assert.equal(lanternFade(0, appGauge(6.4), 1), 1, "full brightness from ~6.4 s onward");
  assert.equal(lanternFade(0, appGauge(8.4), 1), 1, "same gauge is full at the end of the opening");
  assert.equal(lanternFade(0, 1, 1), 1, "export/skip/revisit still force intro=1");
  // Clamps and NaN handling
  assert.equal(lanternFade(9, 9, 9), 0);
  assert.equal(lanternFade(-2, -2, 1), lanternFade(0, 0, 1));
  assert.equal(lanternFade(NaN, NaN, NaN), lanternFade(0, 1, 1));
});

test("lanternPulse is bounded, periodic, smooth and finite", () => {
  for (let i = 0; i < 3000; i++) {
    const t = i * 0.071 + 0.013;
    const v = lanternPulse(t, 1.3, 4.6);
    assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
  }
  for (const t of [0.2, 1.7, 9.3, 123.4]) {
    assert.ok(near(lanternPulse(t + 4.6, 1.3, 4.6), lanternPulse(t, 1.3, 4.6), 1e-10));
    assert.ok(Math.abs(lanternPulse(t + 0.01, 1.3, 4.6) - lanternPulse(t, 1.3, 4.6)) < 0.04);
  }
  assert.equal(lanternPulse(NaN, NaN, NaN), lanternPulse(0, 0, LANTERN_LIMITS.BREATH_PERIOD));
  assert.ok(Number.isFinite(lanternPulse(3, 0, -99)));
});

test("createLanternRng and deriveLanternSeed are deterministic and range-safe", () => {
  const a = createLanternRng(20261225);
  const b = createLanternRng(20261225);
  const c = createLanternRng(20261226);
  const aa = Array.from({ length: 80 }, () => a());
  const bb = Array.from({ length: 80 }, () => b());
  const cc = Array.from({ length: 80 }, () => c());
  assert.deepEqual(aa, bb);
  assert.notDeepEqual(aa, cc);
  for (const v of aa) assert.ok(Number.isFinite(v) && v >= 0 && v < 1);
  assert.notEqual(createLanternRng("carriage")(), createLanternRng("hanging")());
  for (const seed of [0, 1, -1, "abc", null, undefined, 20261225]) {
    const s = deriveLanternSeed(seed, "carriage");
    assert.ok(Number.isInteger(s) && s >= 0 && s <= 0xffffffff);
    assert.equal(deriveLanternSeed(seed, "carriage"), s);
    assert.notEqual(deriveLanternSeed(seed, "carriage"), deriveLanternSeed(seed, "hanging"));
  }
});

test("projection basis matches a perspective camera, including zoom and setViewOffset", () => {
  const fov = 41, aspect = 1440 / 900, zoom = 1.27;
  const b = lanternProjectionBasis(fov, aspect, zoom, null);
  const top = Math.tan((fov * Math.PI / 180) * 0.5) / zoom;
  assert.ok(near(b[0], 1 / (top * aspect), 1e-12));
  assert.ok(near(b[1], 1 / top, 1e-12));
  assert.equal(b[2], 0);
  assert.equal(b[3], 0);

  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 320);
  camera.zoom = zoom;
  camera.setViewOffset(1440, 900, -79.2, 12, 1440, 900);
  const fromThree = lanternProjectionBasis(camera.fov, camera.aspect, camera.zoom, camera.view);
  assert.ok(Number.isFinite(fromThree[2]) && fromThree[2] !== 0);
  assert.ok(Number.isFinite(fromThree[3]) && fromThree[3] !== 0);

  for (const slot of getLanternSlots("wide")) {
    const local = lanternScreenToLocal(slot.x, slot.y, slot.depth, fov, aspect, zoom, null, camera.view);
    const d = slot.depth;
    const ndcX = (fromThree[0] * local.x) / d - fromThree[2];
    const ndcY = (fromThree[1] * local.y) / d - fromThree[3];
    assert.ok(near(ndcX, (slot.x - 0.5) * 2, 1e-12));
    assert.ok(near(ndcY, (0.5 - slot.y) * 2, 1e-12));
    assert.equal(local.z, -slot.depth);
    const reused = { x: 0, y: 0, z: 0 };
    assert.equal(lanternScreenToLocal(slot.x, slot.y, slot.depth, fov, aspect, zoom, reused, camera.view), reused);
    assert.ok(near(reused.x, local.x, 1e-12) && near(reused.y, local.y, 1e-12));
  }
  // Invalid inputs do not produce NaN or throw
  const bad = lanternProjectionBasis(NaN, 0, -1, { enabled: true }, [0, 0, 0, 0]);
  assert.ok(bad.every(Number.isFinite));
  const fallback = lanternProjectionBasis(41, 1.6, 1, null);
  assert.ok(near(bad[0], fallback[0], 1e-12));
});

test("composition slots: two wide / one portrait, defensive copies, safe envelopes, right-edge pine bleed", () => {
  let wide = getLanternSlots("wide");
  const portrait = getLanternSlots("portrait");
  assert.equal(wide.length, 2);
  assert.equal(portrait.length, 1);
  assert.deepEqual(wide.map((s) => s.kind), ["carriage", "hanging"]);
  assert.equal(portrait[0].kind, "carriage");
  assert.equal(portrait[0].id, "carriage");
  // returns copies, never shared mutable state
  wide[0].x = 99;
  assert.notEqual(getLanternSlots("wide")[0].x, 99);
  wide = getLanternSlots("wide");
  // requested desktop slots are honoured
  const floor = getLanternSlots("wide")[0];
  const hang = getLanternSlots("wide")[1];
  assert.ok(floor.x >= 0.34 && floor.x <= 0.42);
  assert.ok(floor.y >= 0.84 && floor.y <= 0.88);
  assert.ok(floor.h >= 0.125 && floor.h <= 0.185);
  assert.ok(hang.x >= 0.9 && hang.x <= 0.94);
  assert.ok(hang.y >= 0.18 && hang.y <= 0.26);
  // desktop 1440×900 bounds and hand-derived canvas sizes/positions
  const aWide = 1440 / 900;
  for (const slot of wide) assert.equal(isLanternSlotSafe(slot, aWide), true, `${slot.id} safe on desktop`);
  const bf = getLanternBounds(floor, aWide);
  assert.ok(near(bf.width, 0.175 * (600 / 900) / aWide, 1e-12));
  assert.ok(near(bf.left, 0.362 - 0.5 * bf.width, 1e-12));
  assert.ok(near(bf.top, 0.855 - (790 / 900) * 0.175, 1e-12));
  assert.ok(near(bf.bottom, 0.8763888889, 1e-9));
  assert.ok(bf.left > 0.3 && bf.right < 0.42, "floor canvas sits left of first gift");
  assert.ok(bf.top > 0.68 && bf.bottom < 0.89, "floor canvas sits above the toolbar");
  const bh = getLanternBounds(hang, aWide);
  assert.ok(near(bh.width, 0.215 * (1200 / 900) / aWide, 1e-12));
  assert.ok(near(bh.top, 0.245 - 0.6 * 0.215, 1e-12));
  assert.ok(near(bh.bottom, 0.245 + 0.4 * 0.215, 1e-12));
  assert.ok(bh.top >= LANTERN_SAFE_BOUNDS.wide.top, "clears top HUD/countdown strip");
  assert.ok(bh.right > 1 && bh.right < 1.045, "pine bough intentionally bleeds a few px off right edge");
  assert.ok(bh.left < 0.85 && bh.left > 0.78, "lantern remains in the right-hand third");
  // portrait 390×844 bounds
  const aPhone = 390 / 844;
  assert.equal(isLanternSlotSafe(portrait[0], aPhone), true);
  assert.equal(isLanternSlotSafe(hang, aPhone), false, "hanging lantern is omitted on portrait");
  assert.equal(isLanternSlotSafe(portrait[0], 0.75), true);
  assert.equal(isLanternSlotSafe(floor, 1.1), true, "wide still safe just above aspect threshold");
  assert.equal(isLanternSlotSafe(hang, 1.1), true, "hanging still safe just above aspect threshold");
  const bp = getLanternBounds(portrait[0], aPhone);
  const topPx = bp.top * 844;
  const bottomPx = bp.bottom * 844;
  const leftPx = bp.left * 390;
  const rightPx = bp.right * 390;
  assert.ok(leftPx > 55 && rightPx < 130, "mobile snow pocket beside the lower-left polaroid, right of its frame");
  assert.ok(topPx > 495 && bottomPx < 595, "small lantern sits above the gift tops and well above the title");
  assert.ok(bottomPx < 657 - 12, "strictly above the mobile title start");
  assert.ok(bottomPx < 844 - 70, "strictly above the bottom toolbar");
  // invalid slots
  assert.equal(isLanternSlotSafe(null, aWide), false);
  assert.equal(isLanternSlotSafe({ kind: "carriage", x: NaN, y: 0.8, h: 0.1 }, aWide), false);
  assert.equal(getLanternBounds(null), null);
});

test("resolveLanternSlots edge-pins the hanging pine on 16:9 and ultrawide without changing 1440×900", () => {
  const base16 = getLanternSlots("wide");
  const r16 = resolveLanternSlots(1440 / 900);
  assert.deepEqual(r16.map((s) => s.x), base16.map((s) => s.x), "1440×900 keeps the advertised slots");
  for (const a of [16 / 9, 1920 / 1080, 21 / 9, 3440 / 1440, 32 / 9]) {
    const slots = resolveLanternSlots(a);
    assert.equal(slots.length, 2);
    const hang = slots.find((s) => s.kind === "hanging");
    const b = getLanternBounds(hang, a);
    assert.ok(b.right >= 1.003 - 1e-9, `pine canvas must reach the right viewport edge at aspect ${a}`);
    assert.ok(b.left > 0.75, "hanging lantern stays in the right-hand area");
    assert.ok(hang.x > 0.925 && hang.x <= 0.975, "only the horizontal anchor shifts");
    assert.equal(hang.y, 0.245);
    assert.equal(hang.h, 0.215);
    assert.equal(isLanternSlotSafe(hang, a), true, `resolved hanging slot remains safe at aspect ${a}`);
    assert.equal(slots[0].x, 0.362, "floor lantern never shifts");
  }
  // portrait and invalid inputs return normal copies
  assert.deepEqual(resolveLanternSlots(390 / 844), getLanternSlots("portrait"));
  assert.deepEqual(resolveLanternSlots(NaN), getLanternSlots("wide"));
  assert.deepEqual(resolveLanternSlots(0.5), getLanternSlots("portrait"));
  const r = resolveLanternSlots(16 / 9);
  r[0].x = 123;
  assert.equal(resolveLanternSlots(16 / 9)[0].x, 0.362);
});

test("quality canvas plan tables are consistent with summary and per-lantern sprite budgets", () => {
  const expected = {
    high: {
      carriage: [600, 900, 220, 220, 256, 3, 10],
      hanging: [1200, 900, 200, 200, 256, 3, 10],
    },
    balanced: {
      carriage: [480, 720, 176, 176, 192, 3, 7],
      hanging: [960, 720, 160, 160, 192, 3, 7],
    },
    low: {
      carriage: [360, 540, 0, 0, 128, 2, 0],
      hanging: [720, 540, 0, 0, 128, 2, 0],
    },
  };
  for (const q of ["high", "balanced", "low"]) {
    for (const kind of ["carriage", "hanging"]) {
      const p = getLanternCanvasPlan(kind, q);
      const e = expected[q][kind];
      assert.deepEqual([p.width, p.height, p.overlay ? p.overlay.pixelWidth : 0, p.overlay ? p.overlay.pixelHeight : 0, p.glowSize, p.sprites, p.overlayFps], e, `${q}/${kind}`);
      assert.equal(p.pixels, p.width * p.height + p.glowSize * p.glowSize + (p.overlay ? p.overlay.pixelWidth * p.overlay.pixelHeight : 0));
      assert.ok(p.sprites >= 2 && p.sprites <= LANTERN_LIMITS.MAX_SPRITES_PER_LANTERN);
      assert.equal(p.overlay === null, q === "low");
      // plan overlay must align with exported logical region
      if (p.overlay) {
        const r = LANTERN_OVERLAY_REGIONS[kind];
        assert.deepEqual([p.overlay.x, p.overlay.y, p.overlay.width, p.overlay.height], [r.x, r.y, r.width, r.height]);
      }
    }
  }
  const hiFloor = getLanternCanvasPlan("carriage", "high");
  const hiHang = getLanternCanvasPlan("hanging", "high");
  const loFloor = getLanternCanvasPlan("carriage", "low");
  const loHang = getLanternCanvasPlan("hanging", "low");
  assert.ok(loFloor.pixels < hiFloor.pixels && loHang.pixels < hiHang.pixels);
  assert.equal(getLanternCanvasPlan("unknown", "ultra").width, 600);
  for (let i = 0; i < 3; i++) {
    const q = LANTERN_SUMMARY.order[i];
    assert.deepEqual([hiFloor.width, hiHang.width].length, 2);
    assert.deepEqual(LANTERN_SUMMARY.wide.sprites[i], q === "low" ? 4 : 6);
    assert.deepEqual(LANTERN_SUMMARY.portrait.sprites[i], q === "low" ? 2 : 3);
    assert.deepEqual(LANTERN_SUMMARY.canvas[q].carriage, [getLanternCanvasPlan("carriage", q).width, getLanternCanvasPlan("carriage", q).height]);
    assert.deepEqual(LANTERN_SUMMARY.canvas[q].hanging, [getLanternCanvasPlan("hanging", q).width, getLanternCanvasPlan("hanging", q).height]);
  }
  assert.equal(LANTERN_CANVAS.carriage.anchorX, 300);
  assert.equal(LANTERN_CANVAS.carriage.anchorY, 790);
  assert.equal(LANTERN_CANVAS.hanging.anchorX, 676);
  assert.equal(LANTERN_CANVAS.hanging.anchorY, 540);
  assert.equal(LANTERN_GLOW_REGIONS.carriage.size, 390);
  assert.equal(LANTERN_GLOW_REGIONS.hanging.size, 410);
});

// ─────────────────────────────────────────────────────────────────────────────
// Factory tests with recording 2D context + real vendored Three.js r170
// ─────────────────────────────────────────────────────────────────────────────

function makeFakeContext() {
  // Mirror the real Canvas2D contract for gradient stops: a non-finite offset must
  // throw here too, otherwise a nested/flat stop-shape mistake escapes Node tests.
  const gradient = {
    addColorStop(offset, color) {
      if (typeof offset !== "number" || !Number.isFinite(offset) || offset < 0 || offset > 1) {
        throw new TypeError("CanvasGradient.addColorStop: offset must be a finite number in [0,1]");
      }
      if (typeof color !== "string" || color.includes("NaN") || color.includes("undefined")) {
        throw new TypeError("CanvasGradient.addColorStop: invalid colour " + String(color));
      }
    },
  };
  const counters = { calls: 0, gradients: 0, fills: 0, strokes: 0, clears: 0 };
  const state = { depth: 0, maxDepth: 0 };
  const assertFiniteArgs = (name, args) => {
    for (let i = 0; i < args.length; i++) {
      const v = args[i];
      if (typeof v === "number" && !Number.isFinite(v)) {
        throw new TypeError(`Canvas2D.${String(name)}: non-finite numeric argument #${i} (${v})`);
      }
    }
  };
  const target = {
    canvas: null,
    createLinearGradient(...args) { assertFiniteArgs("createLinearGradient", args); counters.gradients++; counters.calls++; return gradient; },
    createRadialGradient(...args) { assertFiniteArgs("createRadialGradient", args); counters.gradients++; counters.calls++; return gradient; },
    clearRect() { counters.clears++; counters.calls++; },
    fill() { counters.fills++; counters.calls++; },
    stroke() { counters.strokes++; counters.calls++; },
    save() { state.depth++; state.maxDepth = Math.max(state.maxDepth, state.depth); counters.calls++; },
    restore() {
      state.depth--;
      if (state.depth < 0) throw new Error("Canvas2D.restore() called without a matching save()");
      counters.calls++;
    },
  };
  const ctx = new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (typeof prop === "symbol") return undefined;
      return (...args) => {
        assertFiniteArgs(prop, args);
        counters.calls++;
        if (prop === "fillRect") counters.fills++;
        return undefined;
      };
    },
    set(t, prop, value) {
      if (typeof value === "number" && !Number.isFinite(value)) {
        throw new TypeError(`Canvas2D.${String(prop)}: non-finite value (${value})`);
      }
      t[prop] = value;
      return true;
    },
  });
  return { ctx, counters, state };
}

function makeFakeDocument() {
  const records = [];
  const document = {
    createElement(tag) {
      assert.equal(String(tag).toLowerCase(), "canvas");
      const { ctx, counters, state } = makeFakeContext();
      const canvas = {
        tagName: "CANVAS", width: 0, height: 0, _record: null,
        getContext(type) { return type === "2d" ? ctx : null; },
      };
      const record = { canvas, ctx, counters, state };
      canvas._record = record;
      records.push(record);
      ctx.canvas = canvas;
      return canvas;
    },
  };
  return { document, records };
}

function withFakeDocument(fn) {
  const prev = globalThis.document;
  const fake = makeFakeDocument();
  globalThis.document = fake.document;
  try {
    return fn(fake);
  } finally {
    if (prev === undefined) delete globalThis.document; else globalThis.document = prev;
  }
}

function snapshot(api, camera, opts = {}) {
  const group = api.group;
  const out = [];
  for (const child of group.children) {
    if (!child.visible || !child.isSprite) continue;
    out.push({
      name: child.name,
      pos: [child.position.x, child.position.y, child.position.z],
      scale: [child.scale.x, child.scale.y, child.scale.z],
      center: [child.center.x, child.center.y],
      order: child.renderOrder,
      base: /-base$/.test(child.name),
      glow: /-glow$/.test(child.name),
      overlay: /-overlay$/.test(child.name),
      opacity: child.material.opacity,
      blending: child.material.blending,
    });
  }
  return { visible: group.visible, alpha: api.alpha, layout: api.layout, activeCount: api.activeCount, activeSprites: api.activeSprites, sprites: out, camera };
}

test("factory: initial state, thin white-fox THREE stub, and validation errors", () => {
  let created = 0, painted = 0;
  const fake = makeFakeDocument();
  const prev = globalThis.document;
  globalThis.document = fake.document;
  try {
    // A fake THREE namespace proves the factory only relies on the documented Sprite API.
    class Group { constructor() { this.children = []; this.parent = null; this.name = ""; this.visible = true; } add(c) { this.children.push(c); c.parent = this; } remove(c) { this.children = this.children.filter((x) => x !== c); c.parent = null; } clear() { this.children = []; } removeFromParent() { this.parent = null; } }
    class Material { constructor(o) { Object.assign(this, o); } dispose() {} }
    class SpriteMaterial extends Material {}
    class Sprite { constructor(m) { this.material = m; this.position = { set() {} }; this.scale = { set() {} }; this.center = { set() {} }; this.visible = true; this.isSprite = true; } }
    class CanvasTexture { constructor(c) { this.image = c; created++; } dispose() {} }
    const StubTHREE = {
      Group, Sprite, SpriteMaterial, CanvasTexture,
      AdditiveBlending: 2, SRGBColorSpace: "srgb", LinearMipmapLinearFilter: 1, LinearFilter: 2,
      ClampToEdgeWrapping: 1,
    };
    const camera = { aspect: 1.6, fov: 41, zoom: 1, view: null };
    const api = createWinterLanterns({ THREE: StubTHREE, camera, quality: "low" });
    assert.equal(api.group.children.length, 6);
    assert.equal(api.activeCount, 2);
    assert.equal(api.activeSprites, 4);
    assert.equal(api.quality, "low");
    assert.equal(created, 6);
    api.update(0.016, 0, { galaxy: 0, intro: 1, dim: 1 });
    assert.equal(api.group.visible, true);
    assert.ok(api.activeSprites === 4);
    // validation
    assert.throws(() => createWinterLanterns(), TypeError);
    assert.throws(() => createWinterLanterns({ THREE: {}, camera }), TypeError);
    assert.throws(() => createWinterLanterns({ THREE: StubTHREE, camera: null }), TypeError);
    assert.throws(() => createWinterLanterns({ THREE: StubTHREE }), TypeError);
    api.dispose();
  } finally {
    if (prev === undefined) delete globalThis.document; else globalThis.document = prev;
  }
});

test("factory: installs camera-space sprites and pins anchors/bounds through projection changes", () => {
  withFakeDocument(({ records }) => {
    const camera = new THREE.PerspectiveCamera(41, 1440 / 900, 0.1, 320);
    camera.position.set(0, 2.3, 26.4);
    camera.updateMatrixWorld(true);
    const api = createWinterLanterns({ THREE, camera, quality: "high", seed: 20261225 });
    camera.add(api.group);
    assert.equal(api.group.parent, camera);
    assert.equal(api.group.name, "winter-lanterns");
    assert.equal(api.group.visible, false, "hidden until first update");
    assert.equal(api.quality, "high");
    assert.equal(api.layout, "wide");
    assert.equal(api.activeCount, 2);
    assert.equal(api.activeSprites, 6);
    assert.equal(api.group.children.length, 6);
    assert.equal(records.length, 6);
    assert.deepEqual([records[0].canvas.width, records[0].canvas.height], [600, 900]);
    assert.deepEqual([records[1].canvas.width, records[1].canvas.height], [256, 256]);
    assert.deepEqual([records[2].canvas.width, records[2].canvas.height], [220, 220]);
    assert.deepEqual([records[3].canvas.width, records[3].canvas.height], [1200, 900]);
    assert.deepEqual([records[4].canvas.width, records[4].canvas.height], [256, 256]);
    assert.deepEqual([records[5].canvas.width, records[5].canvas.height], [200, 200]);
    assert.ok(records[0].counters.calls > 1000, "carriage base artwork is painted during creation");
    assert.ok(records[3].counters.calls > 3000, "hanging base artwork is painted during creation");
    for (const idx of [1, 2, 4, 5]) assert.ok(records[idx].counters.calls > 10, "glow/overlay painted during creation");
    for (const r of records) assert.equal(r.state.depth, 0, "every paint leaves the canvas state stack balanced");

    api.update(0.016, 0.5, { galaxy: 0, intro: 1, dim: 1, reduced: false });
    assert.equal(api.group.visible, true);
    assert.ok(near(api.alpha, 1, 1e-12));
    const snap = snapshot(api, camera);
    assert.equal(snap.sprites.length, 6);
    assert.equal(snap.sprites.filter((s) => s.base).length, 2);
    assert.equal(snap.sprites.filter((s) => s.glow).length, 2);
    assert.equal(snap.sprites.filter((s) => s.overlay).length, 2);
    for (const s of snap.sprites) {
      assert.equal(s.order, s.base ? 6 : s.glow ? 7 : 8);
      assert.ok(s.opacity > 0 && s.opacity <= 1);
      if (s.base) assert.equal(s.blending, THREE.NormalBlending);
      else assert.equal(s.blending, THREE.AdditiveBlending);
    }

    const slots = getLanternSlots("wide");
    const bit = lanternProjectionBasis(camera.fov, camera.aspect, camera.zoom, camera.view);
    const bases = snap.sprites.filter((s) => s.base);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const local = lanternScreenToLocal(slot.x, slot.y, slot.depth, camera.fov, camera.aspect, camera.zoom, null, camera.view);
      const b = bases.find((s) => s.name.includes(slot.id === "bough" ? "hanging" : "carriage"));
      assert.ok(b, "base sprite exists for " + slot.id);
      assert.ok(near(b.pos[0], local.x, 1e-10) && near(b.pos[1], local.y, 1e-10) && near(b.pos[2], local.z, 1e-10));
      const worldH = (slot.h * 2 * slot.depth) / bit[1];
      const meta = LANTERN_CANVAS[slot.kind];
      assert.ok(near(b.scale[1], worldH, 1e-10));
      assert.ok(near(b.scale[0], worldH * meta.width / meta.height, 1e-10));
      assert.ok(near(b.center[0], meta.anchorX / meta.width, 1e-12));
      assert.ok(near(b.center[1], 1 - meta.anchorY / meta.height, 1e-12));
      const bounds = getLanternBounds(slot, camera.aspect);
      assert.equal(isLanternSlotSafe(slot, camera.aspect), true);
      // The screen-space anchor sits exactly at the advertised normalized slot.
      assert.ok(near((slot.x - 0.5) * 2, (bit[0] * local.x) / slot.depth - bit[2], 1e-12));
      assert.ok(near((0.5 - slot.y) * 2, (bit[1] * local.y) / slot.depth - bit[3], 1e-12));
      assert.ok(bounds.top < slot.y && bounds.bottom > slot.y);
    }

    // All sprites are decorative and hit-safe (raycast no-op).
    for (const child of api.group.children) {
      assert.equal(typeof child.raycast, "function");
      const hits = [];
      child.raycast({}, hits);
      assert.equal(hits.length, 0);
    }

    // Orbit changes are irrelevant (camera-local), zoom/view offset must keep the slot pinned.
    camera.position.set(3, 4, 30);
    camera.rotation.set(0.2, 0.4, -0.1);
    camera.updateMatrixWorld(true);
    api.update(0.016, 0.6, { galaxy: 0, intro: 1, dim: 1 });
    const afterOrbit = snapshot(api, camera).sprites.filter((s) => s.base);
    for (let i = 0; i < bases.length; i++) {
      assert.ok(near(afterOrbit[i].pos[0], bases[i].pos[0], 1e-10));
      assert.ok(near(afterOrbit[i].pos[1], bases[i].pos[1], 1e-10));
    }
    camera.zoom = 1.22;
    camera.setViewOffset(1440, 900, -79.2, 0, 1440, 900);
    camera.updateProjectionMatrix();
    api.update(0.016, 0.7, { galaxy: 0, intro: 1, dim: 1 });
    const bit2 = lanternProjectionBasis(camera.fov, camera.aspect, camera.zoom, camera.view);
    const shifted = snapshot(api, camera).sprites.filter((s) => s.base);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const local = lanternScreenToLocal(slot.x, slot.y, slot.depth, camera.fov, camera.aspect, camera.zoom, null, camera.view);
      assert.ok(near(shifted[i].pos[0], local.x, 1e-10) && near(shifted[i].pos[1], local.y, 1e-10));
      const ndcX = (bit2[0] * shifted[i].pos[0]) / slot.depth - bit2[2];
      const ndcY = (bit2[1] * shifted[i].pos[1]) / slot.depth - bit2[3];
      assert.ok(near(ndcX, (slot.x - 0.5) * 2, 1e-10));
      assert.ok(near(ndcY, (0.5 - slot.y) * 2, 1e-10));
    }

    // Portrait rotates to the single safe floor lantern; hanging sprites go invisible.
    camera.clearViewOffset();
    camera.zoom = 1;
    camera.aspect = 390 / 844;
    camera.updateProjectionMatrix();
    api.update(0.016, 0.8, { galaxy: 0, intro: 1, dim: 1 });
    assert.equal(api.layout, "portrait");
    assert.equal(api.activeCount, 1);
    assert.equal(api.activeSprites, 3);
    const psnap = snapshot(api, camera);
    assert.equal(psnap.sprites.length, 3);
    assert.ok(psnap.sprites.every((s) => s.name.includes("carriage")));
    const pslot = getLanternSlots("portrait")[0];
    const plocal = lanternScreenToLocal(pslot.x, pslot.y, pslot.depth, camera.fov, camera.aspect, camera.zoom, null, camera.view);
    const pbase = psnap.sprites.find((s) => s.base);
    assert.ok(near(pbase.pos[0], plocal.x, 1e-10) && near(pbase.pos[1], plocal.y, 1e-10));

    // Back to desktop restores both lanterns seamlessly.
    camera.aspect = 1440 / 900;
    camera.updateProjectionMatrix();
    api.update(0.016, 0.9, { galaxy: 0, intro: 1, dim: 1 });
    assert.equal(api.layout, "wide");
    assert.equal(api.activeCount, 2);
    assert.equal(api.activeSprites, 6);
    // 16:9: hanging canvas is nudged horizontally so the pine still enters from the edge.
    camera.aspect = 1920 / 1080;
    camera.updateProjectionMatrix();
    api.update(0.016, 1.0, { galaxy: 0, intro: 1, dim: 1 });
    const s169 = resolveLanternSlots(1920 / 1080).find((s) => s.kind === "hanging");
    const l169 = lanternScreenToLocal(s169.x, s169.y, s169.depth, camera.fov, camera.aspect, camera.zoom, null, camera.view);
    const hangBase = api.group.children.find((c) => c.name === "winter-lanterns-hanging-base");
    assert.ok(hangBase.visible);
    assert.ok(near(hangBase.position.x, l169.x, 1e-10) && near(hangBase.position.y, l169.y, 1e-10));
    assert.ok(getLanternBounds(s169, 1920 / 1080).right >= 1.003 - EPS);
    assert.ok(s169.x > 0.925 && s169.x < 0.96);
    api.dispose();
  });
});

test("factory: fade, dim, intro, galaxy, overlay cadence, static base, reduced freeze", () => {
  withFakeDocument(({ records }) => {
    const camera = new THREE.PerspectiveCamera(41, 1440 / 900, 0.1, 320);
    const api = createWinterLanterns({ THREE, camera, quality: "high", seed: 7 });
    camera.add(api.group);
    const baseCtxs = [records[0], records[3]];
    const overlayCtxs = [records[2], records[5]];
    const glowCtxs = [records[1], records[4]];
    const creationCalls = {
      base: baseCtxs.map((r) => r.counters.calls),
      overlay: overlayCtxs.map((r) => r.counters.calls),
      glow: glowCtxs.map((r) => r.counters.calls),
    };

    // Intro=0 is fully hidden (the app delays this gauge until ~3.6 s); intro=1 is full.
    api.update(0.016, 0, { galaxy: 0, intro: 0, dim: 1 });
    assert.equal(api.alpha, 0);
    assert.equal(api.group.visible, false, "no lantern outline can peek during the star-altar cue");
    const base0 = api.group.children.find((c) => c.name === "winter-lanterns-carriage-base");
    assert.equal(base0.material.opacity, 0);
    // A mid-intro gauge is visible and strictly dimmer than intro=1.
    api.update(0.016, 0.008, { galaxy: 0, intro: 0.45, dim: 1, reduced: false });
    assert.equal(api.group.visible, true);
    assert.ok(api.alpha > 0 && api.alpha < 1);

    api.update(0.016, 0.016, { galaxy: 0, intro: 1, dim: 1, reduced: false });
    assert.ok(near(api.alpha, 1, 1e-12));
    const baseCallsAfterInit = baseCtxs.map((r) => r.counters.calls);
    const overlayCallsAfterInit = overlayCtxs.map((r) => r.counters.calls);
    const glowCallsAfterInit = glowCtxs.map((r) => r.counters.calls);

    // 45 frames at 60 Hz: big base canvases and glow textures are never repainted; tiny
    // overlays are repainted only at their capped cadence (10 fps here).
    const glowOpacitySamples = [];
    for (let i = 0; i < 45; i++) {
      api.update(1 / 60, 0.1 + i / 60, { galaxy: 0, intro: 1, dim: 1, reduced: false });
      const glow = api.group.children.find((c) => c.name === "winter-lanterns-carriage-glow");
      glowOpacitySamples.push(glow.material.opacity);
      assert.ok(glow.material.opacity > 0.2 && glow.material.opacity < 0.75, "very gentle local glow, no full-screen flash");
    }
    for (let i = 0; i < 2; i++) {
      assert.equal(baseCtxs[i].counters.calls, baseCallsAfterInit[i], "static base must not repaint during updates");
      assert.equal(glowCtxs[i].counters.calls, glowCallsAfterInit[i], "glow texture is static; only opacity/scale breathe");
      const overlayDelta = overlayCtxs[i].counters.calls - overlayCallsAfterInit[i];
      assert.ok(overlayDelta > 0, "tiny overlay repaints on its cadence");
      // at most ceil(0.75s * 10fps) + 2 repaint bursts, each burst uses finite calls
      assert.ok(overlayDelta < overlayCtxs[i].counters.strokes + 1 || overlayDelta < 25000, "overlay work is bounded");
    }
    assert.ok(overlayCtxs[0].counters.calls > creationCalls.overlay[0]);
    assert.ok(Math.max(...glowOpacitySamples) - Math.min(...glowOpacitySamples) > 0.005, "glow breathing has a subtle visible range");
    assert.ok(Math.max(...glowOpacitySamples) - Math.min(...glowOpacitySamples) < 0.2, "glow breathing stays restrained");

    // dim scales every lantern opacity by the same factor
    api.update(0.016, 2, { galaxy: 0, intro: 1, dim: 0.5, reduced: false });
    assert.ok(near(api.alpha, 0.5, 1e-12));
    const dimmed = snapshot(api, camera);
    assert.ok(dimmed.sprites.filter((s) => s.base).every((s) => s.opacity <= 0.5 + 1e-9));
    // galaxy fades out and returns
    api.update(0.016, 2.1, { galaxy: 0.3, intro: 1, dim: 1, reduced: false });
    assert.ok(api.alpha > 0 && api.alpha < 1);
    api.update(0.016, 2.2, { galaxy: 0.52, intro: 1, dim: 1, reduced: false });
    assert.equal(api.alpha, 0);
    assert.equal(api.group.visible, false);
    api.update(0.016, 2.3, { galaxy: 0, intro: 1, dim: 1, reduced: false });
    assert.equal(api.group.visible, true);

    // reduced=true: fully frozen; only the first reduced frame repaints overlay to t=0.
    api.update(0.016, 3, { galaxy: 0, intro: 1, dim: 1, reduced: true });
    const frozen1 = JSON.stringify(snapshot(api, camera).sprites);
    const overlayCallsFrozen = overlayCtxs.map((r) => r.counters.calls);
    const baseCallsFrozen = baseCtxs.map((r) => r.counters.calls);
    api.update(0.08, 9.7, { galaxy: 0, intro: 1, dim: 1, reduced: true });
    api.update(0.03, 44.1, { galaxy: 0, intro: 1, dim: 1, reduced: true, ignored: 1 });
    const frozen2 = JSON.stringify(snapshot(api, camera).sprites);
    assert.equal(frozen2, frozen1, "no flame/glint/glow change while reduced");
    for (let i = 0; i < 2; i++) {
      assert.equal(overlayCtxs[i].counters.calls, overlayCallsFrozen[i], "no overlay redraw while reduced");
      assert.equal(baseCtxs[i].counters.calls, baseCallsFrozen[i]);
      assert.equal(glowCtxs[i].counters.calls, creationCalls.glow[i]);
    }
    // Leaving reduced resumes gently from t=0 with overlays repainted.
    api.update(1 / 60, 50, { galaxy: 0, intro: 1, dim: 1, reduced: false });
    assert.ok(overlayCtxs[0].counters.calls > overlayCallsFrozen[0]);
    api.dispose();
  });
});

test("factory: setQuality resizes/repaints once, trims low-tier sprites, dispose releases everything", () => {
  withFakeDocument(({ records }) => {
    const camera = new THREE.PerspectiveCamera(41, 1440 / 900, 0.1, 320);
    const api = createWinterLanterns({ THREE, camera, quality: "high", seed: 20261225 });
    camera.add(api.group);
    api.update(0.016, 0.1, { galaxy: 0, intro: 1, dim: 1 });
    assert.equal(api.activeSprites, 6);

    // high → low: resized once, overlays hidden, no per-frame overlay texture work
    api.setQuality("low");
    assert.equal(api.quality, "low");
    assert.equal(api.activeCount, 2);
    assert.equal(api.activeSprites, 4);
    assert.deepEqual([records[0].canvas.width, records[0].canvas.height], [360, 540]);
    assert.deepEqual([records[1].canvas.width, records[1].canvas.height], [128, 128]);
    assert.deepEqual([records[3].canvas.width, records[3].canvas.height], [720, 540]);
    assert.deepEqual([records[4].canvas.width, records[4].canvas.height], [128, 128]);
    const lowOverlayCalls = records[2].counters.calls + records[5].counters.calls;
    const lowBaseCalls = records[0].counters.calls;
    let lowSnapshot;
    for (let i = 0; i < 24; i++) {
      api.update(1 / 30, i / 30, { galaxy: 0, intro: 1, dim: 1 });
    }
    lowSnapshot = snapshot(api, camera);
    assert.equal(lowSnapshot.sprites.length, 4);
    assert.equal(lowSnapshot.sprites.filter((s) => s.overlay).length, 0);
    assert.equal(lowSnapshot.sprites.filter((s) => s.base).length, 2);
    assert.equal(lowSnapshot.sprites.filter((s) => s.glow).length, 2);
    assert.equal(records[2].counters.calls + records[5].counters.calls, lowOverlayCalls, "low tier never redraws overlays");
    assert.equal(records[0].counters.calls, lowBaseCalls);

    // same quality is a no-op
    api.setQuality("low");
    assert.equal(records[0].counters.calls, lowBaseCalls);

    // low → balanced: both lanterns + overlays return; cadence drops to 7 fps
    api.setQuality("balanced");
    assert.equal(api.quality, "balanced");
    assert.equal(api.activeSprites, 6);
    assert.deepEqual([records[0].canvas.width, records[0].canvas.height], [480, 720]);
    assert.deepEqual([records[1].canvas.width, records[1].canvas.height], [192, 192]);
    assert.deepEqual([records[2].canvas.width, records[2].canvas.height], [176, 176]);
    assert.deepEqual([records[3].canvas.width, records[3].canvas.height], [960, 720]);
    assert.deepEqual([records[4].canvas.width, records[4].canvas.height], [192, 192]);
    assert.deepEqual([records[5].canvas.width, records[5].canvas.height], [160, 160]);
    api.update(0.016, 2, { galaxy: 0, intro: 1, dim: 1 });
    assert.equal(snapshot(api, camera).sprites.length, 6);

    // unknown quality folds to high
    api.setQuality("nonsense");
    assert.equal(api.quality, "high");
    assert.equal(api.activeSprites, 6);
    assert.deepEqual([records[0].canvas.width, records[0].canvas.height], [600, 900]);
    assert.deepEqual([records[3].canvas.width, records[3].canvas.height], [1200, 900]);
    api.update(0.016, 3, { galaxy: 0, intro: 1, dim: 1 });

    // dispose: every canvas texture + material disposed, canvases zeroed, group detached.
    const group = api.group;
    const allSprites = group.children.slice();
    let textureDisposals = 0;
    let materialDisposals = 0;
    const seenTextures = new Set();
    const seenMaterials = new Set();
    for (const child of allSprites) {
      const mat = child.material;
      const tex = mat.map;
      assert.ok(tex && !seenTextures.has(tex));
      seenTextures.add(tex);
      seenMaterials.add(mat);
      tex.addEventListener("dispose", () => { textureDisposals++; });
      mat.addEventListener("dispose", () => { materialDisposals++; });
    }
    assert.equal(seenTextures.size, 6);
    assert.equal(seenMaterials.size, 6);
    api.dispose();
    assert.equal(textureDisposals, 6);
    assert.equal(materialDisposals, 6);
    assert.equal(group.parent, null);
    assert.equal(group.children.length, 0);
    assert.equal(group.visible, false);
    assert.equal(camera.children.includes(group), false);
    assert.equal(api.activeCount, 0);
    assert.equal(api.activeSprites, 0);
    for (const r of records) {
      assert.equal(r.canvas.width, 0);
      assert.equal(r.canvas.height, 0);
    }
    for (const sp of allSprites) assert.equal(sp.visible, false);
    // idempotent + safe after disposal
    const callsAfter = records.reduce((sum, r) => sum + r.counters.calls, 0);
    assert.doesNotThrow(() => api.dispose());
    assert.doesNotThrow(() => api.update(0.016, 5, { galaxy: 0, intro: 1, dim: 1 }));
    assert.doesNotThrow(() => api.setQuality("low"));
    assert.equal(records.reduce((sum, r) => sum + r.counters.calls, 0), callsAfter);
  });
});
