// Pure-helper contract tests for js/valley-sky.js (「极光松林灯谷」).
// No DOM / WebGL / ImageData required — run with: node --test tests/valley-sky.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLayout,
  catmullSample,
  createAuroraOverlay,
  deerFade,
  fourierFit,
  layoutQuietWeight,
  makeNoise,
  makeSpline,
  mulberry32,
  normalizeQuality,
  regionMasks,
  sanitizeSeed,
} from "../js/valley-sky.js";

const TAU = Math.PI * 2;
const WIDE_1440 = 1440 / 900;
const WIDE_16_9 = 16 / 9;
const WIDE_2400 = 2400 / 1500;
const TALL_390 = 390 / 844;
const TALL_1350 = 1350 / 1688;
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || "near"}: ${a} vs ${b} (±${eps})`);

test("quality names normalise to the three supported tiers (default high)", () => {
  assert.equal(normalizeQuality("low"), "low");
  assert.equal(normalizeQuality(" balanced "), "balanced");
  assert.equal(normalizeQuality("HIGH"), "high");
  for (const bad of [undefined, null, "", "ultra", 42, {}]) assert.equal(normalizeQuality(bad), "high");
});

test("seed sanitising is unsigned, deterministic and finite", () => {
  assert.equal(sanitizeSeed(undefined), 20261225);
  assert.equal(sanitizeSeed("not-a-number"), 20261225);
  assert.equal(sanitizeSeed(NaN), 20261225);
  assert.equal(sanitizeSeed(Infinity), 20261225);
  assert.equal(sanitizeSeed(7.9), 7);
  assert.equal(sanitizeSeed(-1), 0xffffffff);
  assert.equal(sanitizeSeed(0x1_0000_0005), 5);
});

test("mulberry32 and value-noise are repeatable per seed and diverge across seeds", () => {
  const a = mulberry32(20261225);
  const b = mulberry32(20261225);
  const c = mulberry32(20261226);
  const sa = Array.from({ length: 24 }, () => a());
  const sb = Array.from({ length: 24 }, () => b());
  const sc = Array.from({ length: 24 }, () => c());
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
  for (const v of sa) assert.ok(v >= 0 && v < 1);

  const n1 = makeNoise(20261225);
  const n2 = makeNoise(20261225);
  const n3 = makeNoise(99);
  let maxDiff = 0;
  let differs = 0;
  for (let i = 0; i < 40; i++) {
    const x = i * 0.37 + 1.2, y = i * 0.19 + 4.4;
    const v1 = n1.fbm(x, y, 3), v2 = n2.fbm(x, y, 3), v3 = n3.fbm(x, y, 3);
    assert.ok(v1 >= 0 && v1 <= 1);
    maxDiff = Math.max(maxDiff, Math.abs(v1 - v2));
    if (Math.abs(v1 - v3) > 1e-6) differs++;
  }
  assert.equal(maxDiff, 0);
  assert.ok(differs > 30);
});

test("spline passes through its knots and stays finite between them", () => {
  const pts = [[0, 0.5], [0.25, 0.2], [0.5, 0.45], [0.75, 0.3], [1, 0.6]];
  const fn = makeSpline(pts);
  for (const [x, y] of pts) near(fn(x), y, 1e-9, "knot");
  for (let i = 0; i <= 100; i++) {
    const v = fn(i / 100);
    assert.ok(Number.isFinite(v));
    assert.ok(v > 0.15 && v < 0.65);
  }
  assert.equal(fn(-3), 0.5);
  assert.equal(fn(9), 0.6);

  const samples = catmullSample([[0, 0], [0.5, 0.4], [1, 0]], 8);
  assert.equal(samples.length, 17);
  assert.deepEqual(samples[0], [0, 0]);
  assert.deepEqual(samples[8], [0.5, 0.4]);
  assert.deepEqual(samples[16], [1, 0]);
});

test("layout switches to the independent tall composition below aspect 0.84", () => {
  for (const aspect of [WIDE_1440, WIDE_16_9, WIDE_2400, 0.84, 1.0]) {
    const L = buildLayout(aspect);
    assert.equal(L.tall, false, `aspect ${aspect} should be wide`);
    assert.equal(L.zones.title.x1 <= 0.43, true);
    assert.ok(L.zones.title.y0 >= 0.60);
  }
  for (const aspect of [TALL_390, TALL_1350, 0.82, 0.5]) {
    const L = buildLayout(aspect);
    assert.equal(L.tall, true, `aspect ${aspect} should be tall`);
    assert.ok(L.zones.title.y0 >= 0.82, "tall title sits in the lower band");
    assert.equal(L.zones.title.x1 > 0.6, true);
  }
  // invalid aspect falls back to a sane wide layout
  assert.equal(buildLayout(NaN).tall, false);
  assert.equal(buildLayout(-2).tall, false);
});

test("snowline targets: wide ≈0.70, tall ≈0.60 (average and extremes)", () => {
  for (const aspect of [WIDE_1440, WIDE_16_9, WIDE_2400]) {
    const L = buildLayout(aspect);
    let sum = 0, lo = 1, hi = 0;
    for (let i = 0; i < 200; i++) {
      const v = L.snowTop((i + 0.5) / 200);
      sum += v; lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    const mean = sum / 200;
    assert.ok(mean > 0.685 && mean < 0.712, `wide snow mean ${mean}`);
    assert.ok(lo > 0.66 && hi < 0.73, `wide snow range ${lo}..${hi}`);
  }
  for (const aspect of [TALL_390, TALL_1350]) {
    const L = buildLayout(aspect);
    let sum = 0, lo = 1, hi = 0;
    for (let i = 0; i < 200; i++) {
      const v = L.snowTop((i + 0.5) / 200);
      sum += v; lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    const mean = sum / 200;
    assert.ok(mean > 0.594 && mean < 0.606, `tall snow mean ${mean}`);
    assert.ok(lo > 0.588 && hi < 0.612, `tall snow range ${lo}..${hi}`);
  }
});

test("wide and tall layouts are truly independent (no stretched reuse)", () => {
  const W = buildLayout(WIDE_1440);
  const T = buildLayout(TALL_390);
  assert.notDeepEqual(W.zones, T.zones);
  assert.notEqual(W.curtains[1].hem(0.3), T.curtains[1].hem(0.3));
  assert.notEqual(W.chalets, T.chalets);
  assert.notEqual(W.leftHill(0.15), T.leftHill(0.15));
  assert.ok(Math.abs(W.leftHill(0.15) - T.leftHill(0.15)) > 0.02);
  // Both share the exact same composition family (far hill / left / right / church), but with own numbers.
  for (const L of [W, T]) {
    for (const k of ["farRidge", "farHill", "leftHill", "rightHill", "snowTop"]) {
      for (const u of [-0.02, 0.1, 0.3, 0.5, 0.7, 0.9, 1.02]) assert.ok(Number.isFinite(L[k](u)), `${k}(${u})`);
    }
    assert.ok(L.chalets.length >= 4);
    assert.ok(L.paths.length >= 1 && L.paths[0].pts.length >= 6);
  }
});

test("quiet weights: title darkest, then countdown, bay half-quiet, open sky almost untouched", () => {
  for (const aspect of [WIDE_1440, TALL_390]) {
    const L = buildLayout(aspect);
    const z = L.zones;
    const open = layoutQuietWeight(L, 0.93, 0.35);
    const title = layoutQuietWeight(L, (z.title.x0 + z.title.x1) / 2, (z.title.y0 + z.title.y1) / 2);
    const bay = layoutQuietWeight(L, (z.bay.x0 + z.bay.x1) / 2, z.bay.y0 + 0.12);
    const cnt = layoutQuietWeight(L, (z.countdown.x0 + z.countdown.x1) / 2, z.countdown.y1 * 0.5);
    assert.ok(open > 0.85, `open ${open}`);
    assert.ok(title <= 0.1, `title ${title}`);
    assert.ok(bay >= 0.35 && bay <= 0.65, `bay ${bay}`);
    assert.ok(cnt <= 0.55, `countdown ${cnt}`);
    assert.ok(title < bay && bay < open);
    // masks are finite probabilities
    for (const [u, v] of [[-0.2, 0.2], [0.5, 0.5], [1.3, 0.99], [0.02, 0.7]]) {
      const m = regionMasks(L, u, v);
      for (const k of Object.keys(m)) {
        assert.ok(Number.isFinite(m[k]) && m[k] >= 0 && m[k] <= 1, `mask ${k}`);
      }
    }
    // quiet weight must always be clamped into [0.05, 1]
    for (let i = 0; i < 100; i++) {
      const q = layoutQuietWeight(L, (i * 0.618) % 1, (i * 0.377) % 1);
      assert.ok(q >= 0.05 && q <= 1);
    }
  }
});

test("static village stays off the reserved stage and out of the title / hero bay", () => {
  const W = buildLayout(WIDE_1440);
  const stageW = W.zones.stage;
  assert.ok(Math.abs(stageW.x0 - 0.70) < 0.02 && Math.abs(stageW.x1 - 0.95) < 0.02, "wide fauna stage x .70-.95");
  for (const c of W.chalets) {
    assert.ok(c.y < stageW.y0, `wide chalet ${c.x} base ${c.y} must sit above the fauna stage (${stageW.y0})`);
    assert.ok(c.x > W.zones.bay.x1, "wide chalets live right of the central tree bay");
    assert.ok(c.s > 0.014 && c.s < 0.028, "wide static chalets are small / mid-distance");
    const inTitle = c.x > W.zones.title.x0 && c.x < W.zones.title.x1 && c.y > W.zones.title.y0 && c.y < W.zones.title.y1;
    assert.equal(inTitle, false);
  }
  assert.ok(W.church.y < stageW.y0);
  assert.ok(W.farHuts.every((h) => h.y < W.zones.title.y0 || h.x > W.zones.title.x1));

  const T = buildLayout(TALL_390);
  const stageT = T.zones.stage;
  for (const c of T.chalets) {
    const inStage = c.x > stageT.x0 && c.x < stageT.x1 && c.y > stageT.y0 && c.y < stageT.y1;
    assert.equal(inStage, false, `tall chalet ${c.x},${c.y} must avoid the 3D mini cabin / stag stage`);
  }
  const inStageT = T.church.x > stageT.x0 && T.church.x < stageT.x1 && T.church.y > stageT.y0 && T.church.y < stageT.y1;
  assert.equal(inStageT, false);
  // Tall has warm lights on BOTH sides of the future 3D tree (left farmstead + right hamlet).
  assert.ok(T.chalets.some((c) => c.x < 0.2), "tall left-side lamp homestead");
  assert.ok(T.chalets.some((c) => c.x > 0.65 && c.x < 0.92), "tall right-side hamlet");
});

test("lantern paths wind through safe bands and stay outside the title / stage centre", () => {
  const W = buildLayout(WIDE_1440);
  for (const p of W.paths) {
    const pts = catmullSample(p.pts.map(([x, y]) => [x, y]), 10);
    for (const [u, v] of pts) {
      assert.ok(Number.isFinite(u) && Number.isFinite(v));
      assert.ok(u >= 0.665 && u <= 1.005, `wide path x ${u}`);
      assert.ok(v >= W.zones.title.y0 - 0.02 && v <= 0.685, `wide path y ${v}`);
      const inTitle = u > W.zones.title.x0 && u < W.zones.title.x1 && v > W.zones.title.y0 && v < W.zones.title.y1;
      assert.equal(inTitle, false, "wide lantern path never enters title corner");
    }
  }
  // the tiny church-step path starts at the church square; the winding lane sits on the lower-left shoulder
  const approach = catmullSample(W.paths.find((p) => p.name === "approach").pts.map(([x, y]) => [x, y]), 8);
  assert.ok(Math.hypot(approach[0][0] - W.church.x, approach[0][1] - (W.church.y + 0.006)) < 0.02);
  const main = catmullSample(W.paths[0].pts.map(([x, y]) => [x, y]), 8);
  assert.ok(main[main.length - 1][0] < 0.752, "lower-left lane finishes before the stag box");
  assert.ok(W.paths[0].dot0 > W.paths[0].dot1, "lanterns shrink with distance");
  let minX = 1, maxX = 0;
  for (const [u] of main) { minX = Math.min(minX, u); maxX = Math.max(maxX, u); }
  assert.ok(maxX - minX > 0.055, "the path visibly winds across the shoulder");

  const T = buildLayout(TALL_390);
  for (const p of T.paths) {
    const pts = catmullSample(p.pts.map(([x, y]) => [x, y]), 10);
    for (const [u, v] of pts) {
      assert.ok(u > 0.72 && u < 0.90, `tall path x ${u} stays in the visible right strip, left of the 3D mini cabin`);
      assert.ok(v > T.snowTop(u) - 0.002 && v < 0.69, `tall path y ${v} below village, above title`);
      assert.ok(v < T.zones.title.y0, "tall lantern path never reaches the title band");
    }
  }
  const tallMain = catmullSample(T.paths[0].pts.map(([x, y]) => [x, y]), 8);
  assert.ok(Math.hypot(tallMain[0][0] - T.church.x, tallMain[0][1] - (T.church.y + 0.004)) < 0.02);
});

test("wide lantern paths are completely clear of the foreground stag / doe / fawn silhouette boxes", () => {
  const W = buildLayout(WIDE_1440);
  const stag = { x0: 0.758, x1: 0.82, y0: 0.58, y1: 0.77 };
  const doe = { x0: 0.85, x1: 0.885, y0: 0.70, y1: 0.745 };
  const fawn = { x0: 0.92, x1: 0.95, y0: 0.755, y1: 0.835 };
  const inside = (z, u, v) => u > z.x0 && u < z.x1 && v > z.y0 && v < z.y1;
  assert.equal(W.paths.length, 3);
  assert.deepEqual(W.paths.map((p) => p.name), ["village", "approach", "ridge"]);
  for (const p of W.paths) {
    const pts = catmullSample(p.pts.map(([x, y]) => [x, y]), 12);
    for (const [u, v] of pts) {
      assert.equal(inside(stag, u, v), false, `path ${p.name} enters the stag net (${u}, ${v})`);
      assert.equal(inside(doe, u, v), false, `path ${p.name} enters the doe net (${u}, ${v})`);
      assert.equal(inside(fawn, u, v), false, `path ${p.name} enters the fawn net (${u}, ${v})`);
    }
  }
  // main path: clearly readable winding lane strictly left of the stag box (ends before x=.758)
  const main = W.paths[0];
  const pts = catmullSample(main.pts.map(([x, y]) => [x, y]), 12);
  assert.ok(pts.every(([u]) => u <= 0.752), "main lantern lane ends with margin left of stag box x=.758");
  let arc = 0;
  for (let i = 1; i < pts.length; i++) arc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  assert.ok(arc > 0.09, `lane has real winding length (${arc})`);
  assert.ok(pts.some(([u, v]) => v > 0.645) && pts.some(([u, v]) => v < 0.625), "lane descends / hooks visibly");
  assert.ok(main.dot0 <= 0.0024, "lanterns are small and calm");
  // tiny church-step lights reappear only at x >= .832 (inside the right-hand gap of the deer zone)
  const approach = W.paths.find((p) => p.name === "approach");
  assert.ok(approach.pts.every(([u]) => u >= 0.832), "approach lights start right of stag box x=.822 + margin");
  assert.ok(approach.halo < main.halo && approach.dot0 < main.dot0, "approach lights are dimmer and smaller");
  // far-right path is small, quiet, and outside the original deer zone
  const secondary = W.paths[2];
  assert.ok(secondary.pts.every(([u]) => u >= 0.968));
  assert.ok(secondary.halo < main.halo && secondary.dot0 < main.dot0);
  // warm light / snow sparkle weight is hard-zero inside the stag box
  for (const [u, v] of [[0.76, 0.60], [0.78, 0.66], [0.80, 0.62], [0.81, 0.75], [0.79, 0.70]]) {
    assert.equal(deerFade(W, u, v, 0.74), 0, `deerFade must be zero inside stag box at ${u},${v}`);
  }
  assert.ok(deerFade(W, 0.72, 0.66, 0.74) > 0.9, "left shoulder lane stays warm");
  assert.ok(deerFade(W, 0.9, 0.7, 0.74) < 0.4, "broad deer zone stays dim");
  // the tall layout also publishes a deer-safe box for its mini stag sprite
  const T = buildLayout(TALL_390);
  assert.ok(T.zones.deer.x0 >= 0.88 && T.zones.deer.x1 <= 0.98);
  assert.ok(T.zones.stag && T.zones.stag.x0 >= 0.89);
});

test("aurora curtains are concentrated ribbons, not full-screen neon; all hems stay out of the header", () => {
  for (const aspect of [WIDE_1440, TALL_390]) {
    const L = buildLayout(aspect);
    assert.equal(L.curtains.length, 5);
    const names = L.curtains.map((c) => c.name).join(",");
    assert.equal(names, "veil,main,violet,rose,echo");
    const [fade0, fade1] = L.auroraFade;
    assert.ok(fade0 > 0 && fade1 > fade0 && fade1 <= 0.16);
    for (const c of L.curtains) {
      for (let i = 0; i <= 120; i++) {
        const u = 0.05 + (0.9 * i) / 120;
        const env = c.env(u), hem = c.hem(u);
        assert.ok(Number.isFinite(env) && env >= 0 && env <= 1, `${c.name} env at ${u}`);
        assert.ok(Number.isFinite(hem) && hem > fade1, `${c.name} hem ${hem} must sit below the top fade ${fade1}`);
        assert.ok(c.strength > 0 && c.strength <= 1, "strength normalised");
      }
      // edge fade exists: envelopes at the frame edge are weaker than at their ribbon peaks
      assert.ok(c.env(0) <= 0.6 && c.env(1) <= 0.6, `${c.name} edge fade`);
    }
    const main = L.curtains.find((c) => c.name === "main");
    let loud = 0, sum = 0;
    for (let i = 0; i < 400; i++) {
      const e = main.env((i + 0.5) / 400);
      sum += e;
      if (e > 0.65) loud++;
    }
    assert.ok(loud / 400 <= 0.5, `main ribbon only strong on part of the width (${loud / 400})`);
    assert.ok(sum / 400 <= 0.68, `mean envelope modest (${sum / 400})`);
    assert.ok(main.env(0.54) < main.env(0.78), "center bay is quieter than the right ribbon");
    // three named ribbons + echo have distinct decay (no uniform wash)
    const decays = new Set(L.curtains.map((c) => c.decay));
    assert.ok(decays.size >= 3);
  }
});

test("Fourier hems used by the live shader stay close to the painted curtains in the visible interior", () => {
  for (const aspect of [WIDE_1440, TALL_390]) {
    const L = buildLayout(aspect);
    for (const c of L.curtains) {
      const K = 7;
      const co = fourierFit(c.hem, K);
      assert.equal(co.length, 1 + 2 * K);
      let maxErr = 0;
      for (let i = 0; i < 240; i++) {
        const u = 0.05 + (0.9 * (i + 0.5)) / 240;
        let y = co[0];
        for (let k = 1; k <= K; k++) y += co[2 * k - 1] * Math.sin(TAU * k * u) + co[2 * k] * Math.cos(TAU * k * u);
        maxErr = Math.max(maxErr, Math.abs(y - c.hem(u)));
      }
      assert.ok(maxErr < 0.02, `${c.name} @${aspect}: fit error ${maxErr}`);
    }
  }
});

// A tiny structural stand-in for three.js — enough to exercise the overlay API without WebGL/DOM.
function makeMockTHREE() {
  class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
    applyQuaternion() { return this; }
  }
  class Quat {
    constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
    copy(q) { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
  }
  class Geometry { constructor(w, h) { this.w = w; this.h = h; this.disposed = 0; } dispose() { this.disposed++; } }
  class Material {
    constructor(opts) { Object.assign(this, opts); this.needsUpdate = 0; this.disposed = 0; }
    dispose() { this.disposed++; }
  }
  class Mesh {
    constructor(geometry, material) {
      this.geometry = geometry; this.material = material; this.parent = null;
      this.position = new Vec3(); this.quaternion = new Quat(); this.scale = new Vec3(1, 1, 1);
    }
  }
  return {
    Vector3: Vec3, Quaternion: Quat, Euler: class {},
    PlaneGeometry: Geometry, ShaderMaterial: Material, Mesh,
    AdditiveBlending: 2, DoubleSide: 2,
  };
}

function makeMockCamera(aspect = 1.6) {
  return {
    aspect, fov: 41, far: 320, near: 0.1, isPerspectiveCamera: true,
    _pos: { x: 0, y: 2.3, z: 26.4 },
    _quat: { x: 0, y: 0, z: 0, w: 1 },
    matrixWorld: {
      decompose(pos, quat, scale) { pos.copy(this.owner._pos); quat.copy(this.owner._quat); scale.set(1, 1, 1); },
    },
    updateWorldMatrix() { this._updated = (this._updated || 0) + 1; },
  };
}

test("createAuroraOverlay keeps its public API and behaves without WebGL", () => {
  assert.throws(() => createAuroraOverlay({}), /THREE/);
  assert.throws(() => createAuroraOverlay({ THREE: makeMockTHREE() }), /camera/);

  const THREE = makeMockTHREE();
  const camera = makeMockCamera(1.6);
  camera.matrixWorld.owner = camera;
  const fs = [];
  const origUpdate = Object.getOwnPropertyDescriptor(camera, "updateWorldMatrix");
  assert.ok(origUpdate || camera.updateWorldMatrix);
  const ov = createAuroraOverlay({ THREE, camera, quality: "high", seed: 20261225 });
  assert.deepEqual(Object.keys(ov).sort(), ["dispose", "mesh", "setQuality", "update"]);
  assert.equal(ov.mesh.name, "ValleyAuroraOverlay");
  assert.equal(ov.mesh.renderOrder, -20);
  const mat = ov.mesh.material;
  assert.equal(mat.transparent, true);
  assert.equal(mat.blending, THREE.AdditiveBlending);
  assert.equal(mat.depthTest, true);
  assert.equal(mat.depthWrite, false);
  assert.equal(mat.fog, false);
  assert.equal(mat.defines.AURORA_OCTAVES, 3);
  assert.equal(mat.defines.AURORA_FINE, 1);
  assert.match(mat.fragmentShader, /float hemMain\(float x, float tallV\)/);
  assert.match(mat.fragmentShader, /float hemVeil\(float x, float tallV\)/);
  assert.match(mat.fragmentShader, /float hemViolet\(float x, float tallV\)/);
  assert.match(mat.fragmentShader, /uniform float uDim;/);
  assert.doesNotMatch(mat.fragmentShader, /NaN|Infinity|undefined/);
  // Braces are balanced (cheap sanity check before handing to a real GLSL compiler).
  assert.equal((mat.fragmentShader.match(/\{/g) || []).length, (mat.fragmentShader.match(/\}/g) || []).length);

  ov.update(1.0, { galaxy: 0.25, dim: 0.8, reduced: false });
  assert.equal(camera._updated, 1);
  assert.equal(mat.uniforms.uGalaxy.value, 0.25);
  assert.ok(Math.abs(mat.uniforms.uDim.value - 0.8) < 1e-12);
  assert.equal(mat.uniforms.uAspect.value, 1.6);
  assert.equal(mat.uniforms.uTime.value, 1.0);
  assert.ok(ov.mesh.scale.x > ov.mesh.scale.y, "plane follows viewport aspect");
  assert.ok(ov.mesh.scale.y > 10 && ov.mesh.scale.x > 10);
  // placed far in front of the camera along -z (camera at z 26.4, looking at -z)
  assert.ok(ov.mesh.position.z < camera._pos.z - 48);
  // clamped inputs
  ov.update(1.2, { galaxy: 7, dim: -2 });
  assert.equal(mat.uniforms.uGalaxy.value, 1);
  assert.equal(mat.uniforms.uDim.value, 0);
  // time advances, large gaps are capped at 0.25s
  const before = mat.uniforms.uTime.value;
  ov.update(100, { galaxy: 0, dim: 1 });
  assert.ok(Math.abs(mat.uniforms.uTime.value - before - 0.25) < 1e-9);
  // reduced motion: only a slow drift (dt * 0.045)
  ov.update(100.2, { reduced: true });
  assert.ok(mat.uniforms.uTime.value - before - 0.25 < 0.25 * 0.05);
  // setQuality swaps defines and flags recompilation; unknown names fall back to high
  ov.setQuality("low");
  assert.equal(mat.defines.AURORA_OCTAVES, 2);
  assert.equal(mat.defines.AURORA_FINE, 0);
  assert.ok(mat.needsUpdate >= 1);
  ov.setQuality("balanced");
  assert.equal(mat.defines.AURORA_FINE, 1);
  ov.setQuality("garbage");
  assert.equal(mat.defines.AURORA_OCTAVES, 3);
  // dispose detaches + disposes once; later calls are no-ops
  const parent = { remove(m) { this.removed = m; } };
  ov.mesh.parent = parent;
  ov.dispose();
  assert.equal(parent.removed, ov.mesh);
  assert.equal(ov.mesh.geometry.disposed, 1);
  assert.equal(mat.disposed, 1);
  ov.dispose();
  ov.update(200, {});
  assert.equal(mat.disposed, 1);
});

test("overlay compiles a separate shader (meta) and updates tuned hem constants with defaults", () => {
  const THREE = makeMockTHREE();
  const camera = makeMockCamera(390 / 844);
  camera.matrixWorld.owner = camera;
  const ov = createAuroraOverlay({ THREE, camera });
  const src = ov.mesh.material.fragmentShader;
  assert.match(src, /float wide = [-0-9.]+/);
  assert.match(src, /float tall = [-0-9.]+/);
  assert.match(src, /mix\(wide, tall, tallV\)/);
  ov.update(0.5, {});
  assert.ok(Math.abs(ov.mesh.material.uniforms.uAspect.value - 390 / 844) < 1e-9);
  assert.ok(ov.mesh.scale.y > ov.mesh.scale.x, "portrait plane is taller than wide");
});
