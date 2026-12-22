// tests/meteor-field.test.mjs — run with:  node --test tests/meteor-field.test.mjs
//
// Pure Node (no browser, no GPU). Part one exercises the exported deterministic helpers
// (plan drawing, trajectory bounds, lifecycle envelope, spawn cadence). Part two drives the
// real factory against the vendored Three.js r170 data structures: instanced buffers, camera
// fov/aspect/view-offset responsiveness, reset/determinism, enabled=false, pool clamping and
// dispose. Rendering itself is covered by artifacts/meteor-preview.png.

import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../vendor/three/three.module.js";
import {
  METEOR_LIMITS, METEOR_TIERS, normalizeSeed, createRng, clampPoolSize, drawMeteorPlan,
  travelProgress, lifecycleEnvelope, meteorPose, spawnInterval, initialSpawnDelay,
  createMeteorField,
} from "../js/meteor-field.js";

const EPS = 1e-9;
const BOUND_EPS = 1e-7;
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const range = (n, fn) => { for (let i = 0; i < n; i++) fn(i); };

// ─────────────────────────────────────────────────────────────
// Pure helpers
// ─────────────────────────────────────────────────────────────

test("limits and tier table stay within the contract (life 2.2–4.5 s, far layer beyond -30, pool 4–8)", () => {
  assert.equal(METEOR_LIMITS.MIN_LIFE, 2.2);
  assert.equal(METEOR_LIMITS.MAX_LIFE, 4.5);
  assert.equal(METEOR_LIMITS.MIN_POOL, 4);
  assert.equal(METEOR_LIMITS.MAX_POOL, 8);
  assert.equal(METEOR_TIERS.length, 3);
  assert.deepEqual(METEOR_TIERS.map((t) => t.name), ["faint", "mid", "bright"]);
  for (const tier of METEOR_TIERS) {
    assert.ok(tier.life[0] >= METEOR_LIMITS.MIN_LIFE && tier.life[1] <= METEOR_LIMITS.MAX_LIFE, `${tier.name} life range`);
    assert.ok(tier.life[0] < tier.life[1]);
    assert.ok(tier.depth[0] > 30, `${tier.name} stays beyond z = -30`);
    assert.ok(tier.depth[1] <= METEOR_LIMITS.MAX_DEPTH);
    assert.ok(tier.fadeOut[0] < tier.fadeOut[1] && tier.fadeOut[1] < 0.6);
    assert.ok(tier.angle[0] < tier.angle[1] && tier.angle[1] < 45);
    assert.ok(tier.sigma[0] > 0 && tier.flareK[0] > 0 && tier.intensity[0] > 0);
  }
  // Long/strong tiers really are longer and brighter on average.
  const mid = (tier, key) => (tier[key][0] + tier[key][1]) * 0.5;
  assert.ok(mid(METEOR_TIERS[0], "span") < mid(METEOR_TIERS[1], "span"));
  assert.ok(mid(METEOR_TIERS[1], "span") < mid(METEOR_TIERS[2], "span"));
  assert.ok(mid(METEOR_TIERS[0], "intensity") < mid(METEOR_TIERS[1], "intensity"));
  assert.ok(mid(METEOR_TIERS[1], "intensity") < mid(METEOR_TIERS[2], "intensity"));
});

test("normalizeSeed accepts numbers and strings, returns non-zero uint32 and is stable", () => {
  for (const seed of [0, 1, -1, 42, 0xffffffff, 4294967296, -4294967296, 3.7, NaN, Infinity, undefined, null, "meteor", ""]) {
    const s = normalizeSeed(seed);
    assert.ok(Number.isInteger(s) && s >= 0 && s <= 0xffffffff, `uint32 for ${String(seed)}`);
    assert.notEqual(s, 0);
    assert.equal(normalizeSeed(seed), s);
  }
  assert.equal(normalizeSeed(12345), 12345);
  assert.notEqual(normalizeSeed("meteor-a"), normalizeSeed("meteor-b"));
  assert.equal(normalizeSeed(undefined), normalizeSeed(null));
});

test("createRng is deterministic, seeded and gives floats in [0,1)", () => {
  const a = createRng(123456);
  const b = createRng(123456);
  const c = createRng(123457);
  const seqA = Array.from({ length: 64 }, () => a());
  const seqB = Array.from({ length: 64 }, () => b());
  const seqC = Array.from({ length: 64 }, () => c());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  const rng = createRng("starlit-letters");
  range(5000, () => {
    const v = rng();
    assert.ok(Number.isFinite(v) && v >= 0 && v < 1);
  });
  // Rough uniformity: the mean of many draws should sit close to 0.5.
  const mean = seqA.reduce((s, v) => s + v, 0) / seqA.length;
  assert.ok(mean > 0.35 && mean < 0.65, `mean ${mean}`);
});

test("clampPoolSize keeps the reusable pool inside 4–8 instances", () => {
  assert.equal(clampPoolSize(undefined), 8);
  assert.equal(clampPoolSize(NaN), 8);
  assert.equal(clampPoolSize("nonsense"), 8);
  assert.equal(clampPoolSize(-10), 4);
  assert.equal(clampPoolSize(0), 4);
  assert.equal(clampPoolSize(1), 4);
  assert.equal(clampPoolSize(3.4), 4);
  assert.equal(clampPoolSize(4), 4);
  assert.equal(clampPoolSize(5.6), 6);
  assert.equal(clampPoolSize("7"), 7);
  assert.equal(clampPoolSize(8), 8);
  assert.equal(clampPoolSize(9), 8);
  assert.equal(clampPoolSize(1000), 8);
});

test("drawMeteorPlan covers both diagonal directions, all tiers and all palettes", () => {
  const tiers = [0, 0, 0];
  const dirs = new Map();
  const colors = new Map();
  const rng = createRng(9001);
  range(4000, () => {
    const plan = drawMeteorPlan(rng, 1.6);
    tiers[plan.tier] += 1;
    dirs.set(plan.dir, (dirs.get(plan.dir) || 0) + 1);
    colors.set(plan.color, (colors.get(plan.color) || 0) + 1);
    assert.ok(plan.tier >= 0 && plan.tier <= 2);
    assert.ok(plan.dir === 1 || plan.dir === -1);
    assert.ok(Number.isInteger(plan.color) && plan.color >= 0 && plan.color <= 3);
  });
  for (const [name, count] of [["faint", tiers[0]], ["mid", tiers[1]], ["bright", tiers[2]]]) {
    assert.ok(count > 400, `${name} appears often enough (${count})`);
  }
  assert.ok(dirs.get(1) > 1500 && dirs.get(-1) > 1500, "both flight directions are well represented");
  assert.equal(dirs.size, 2);
  assert.equal(colors.size, 4);
  // Ice dominates, gold/violet/pearl are accents.
  assert.ok(colors.get(0) > colors.get(1) && colors.get(1) > colors.get(2));
});

test("every plan stays inside the lifecycle and far-layer contract", () => {
  let checked = 0;
  for (const aspect of [0.4, 0.45, 0.6, 0.9, 1.0, 1.2, 1.6, 2.0, 2.4, 2.8, 4.0]) {
    const rng = createRng(Math.round(aspect * 10007) + 17);
    range(120, (i) => {
      const plan = drawMeteorPlan(rng, aspect);
      const tier = METEOR_TIERS[plan.tier];
      assert.ok(plan.life >= METEOR_LIMITS.MIN_LIFE - EPS && plan.life <= METEOR_LIMITS.MAX_LIFE + EPS, `life ${plan.life}`);
      assert.ok(plan.life >= tier.life[0] - EPS && plan.life <= tier.life[1] + EPS);
      assert.ok(plan.depth >= tier.depth[0] - EPS && plan.depth <= tier.depth[1] + EPS);
      assert.ok(plan.depth > 30, "camera-space z = -depth must stay below -30");
      assert.ok(plan.fadeIn > 0.05 && plan.fadeIn < 0.16);
      assert.ok(plan.fadeOut > 0.25 && plan.fadeOut < 0.5);
      assert.ok(plan.fadeIn + plan.fadeOut < 0.66, "a visible plateau exists");
      assert.ok(plan.tau > 0.3 && plan.tau < 1);
      assert.ok(plan.sigma > 0 && plan.sigma < 0.01);
      assert.ok(plan.flareK >= 6 && plan.flareK <= 9);
      assert.ok(plan.intensity > 0.5 && plan.intensity < 1.6);
      assert.ok(Math.abs(plan.roll) <= 0.26);
      assert.ok(plan.phase >= 0 && plan.phase < METEOR_LIMITS.TAU);
      assert.ok(plan.flareGain > 0.7 && plan.flareGain <= 1.0001);

      // Direction: both starting sides are possible; the flight is diagonal-down and `dx` has
      // the same sign as `dir`. dy is always downwards (normalised-screen y points up).
      assert.ok((plan.dir === 1 && plan.dx > 0) || (plan.dir === -1 && plan.dx < 0));
      assert.ok(plan.dy < 0, "trajectory descends");
      // In isotropic pixels (x is aspect-normalised) the flight stays a gentle 19°–36° below
      // horizontal on every frame shape — never a vertical fall.
      const aClamped = Math.min(2.8, Math.max(0.4, aspect));
      const visualSlope = Math.abs(plan.dy / plan.dx) / aClamped;
      assert.ok(visualSlope < 0.95, `visual slope ${visualSlope} stays gentle`);
      // On very wide frames the drop is capped by MAX_ENV_Y.
      assert.ok(Math.abs((1 + plan.tau) * plan.dy) <= METEOR_LIMITS.MAX_ENV_Y + 1e-7);
      assert.ok(Math.abs((1 + plan.tau) * plan.dx) <= METEOR_LIMITS.SAFE_X * 2 + 1e-7);
      checked += 1;
    });
  }
  assert.equal(checked, 11 * 120);
});

test("head and tapered tail remain inside the safe frame for all u in [0,1], seeds and aspects", () => {
  const aspects = [0.4, 0.45, 0.6, 0.9, 1.0, 1.2, 1.6, 2.0, 2.4, 2.8];
  let samples = 0;
  for (const aspect of aspects) {
    for (let seed = 1; seed <= 24; seed++) {
      const rng = createRng(seed * 7919 + Math.round(aspect * 1000));
      for (let k = 0; k < 18; k++) {
        const plan = drawMeteorPlan(rng, aspect);
        const pose = {};
        for (let step = 0; step <= 100; step++) {
          const u = step / 100;
          meteorPose(plan, u, pose);
          for (const [x, y, who] of [[pose.headX, pose.headY, "head"], [pose.tailX, pose.tailY, "tail"]]) {
            assert.ok(x >= -METEOR_LIMITS.SAFE_X - BOUND_EPS && x <= METEOR_LIMITS.SAFE_X + BOUND_EPS,
              `${who} x=${x} outside safe box (aspect ${aspect}, u ${u})`);
            assert.ok(y >= METEOR_LIMITS.SAFE_BOTTOM - BOUND_EPS && y <= METEOR_LIMITS.SAFE_TOP + BOUND_EPS,
              `${who} y=${y} outside safe box (aspect ${aspect}, u ${u})`);
            assert.ok(Math.abs(x) <= 1 && Math.abs(y) <= 1);
          }
          // The head leads the tail, further along the travel vector and lower on screen.
          const vx = pose.headX - pose.tailX;
          const vy = pose.headY - pose.tailY;
          assert.ok(vy < 0, "head is below the tail");
          assert.ok(Math.sign(vx) === plan.dir);
          // Tail length along the travel vector is tau × |d| and constant for the whole flight.
          const travelD = Math.hypot(plan.dx, plan.dy);
          assert.ok(near(Math.hypot(vx, vy), plan.tau * travelD, 1e-9));
          samples += 1;
        }
      }
    }
  }
  assert.ok(samples > 400000);
});

test("travelProgress is an ease-out curve from 0 to 1; meteorPose clamps outside [0,1]", () => {
  assert.equal(travelProgress(0), 0);
  assert.equal(travelProgress(1), 1);
  let prev = 0;
  let prevStep = Infinity;
  for (let i = 1; i <= 1000; i++) {
    const p = travelProgress(i / 1000);
    assert.ok(p > prev, "strictly increasing");
    const step = p - prev;
    assert.ok(step <= prevStep + 1e-12, "decelerates (ease-out)");
    prev = p;
    prevStep = step;
  }
  assert.ok(travelProgress(0.35) > 0.35, "moves ahead quickly at the start");
  assert.equal(travelProgress(-3), 0);
  assert.equal(travelProgress(4), 1);
  assert.ok(travelProgress(0.999999) <= 1);

  const plan = drawMeteorPlan(createRng(5), 1.6);
  const p0 = meteorPose(plan, 0);
  assert.ok(near(p0.headX, plan.x0 + plan.tau * plan.dx, 1e-12));
  assert.ok(near(p0.tailX, plan.x0, 1e-12));
  assert.equal(p0.envelope, 0);
  const p1 = meteorPose(plan, 1);
  assert.ok(near(p1.tailX, plan.x0 + plan.dx, 1e-12));
  assert.ok(near(p1.headX, plan.x0 + (1 + plan.tau) * plan.dx, 1e-12));
  assert.equal(p1.envelope, 0);
  assert.equal(p1.progress, 1);
});

test("lifecycleEnvelope: zero at both ends, smooth fade-in, full plateau, smooth fade-out, invalid u → 0", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const plan = drawMeteorPlan(createRng(seed * 131), 1.6);
    assert.equal(lifecycleEnvelope(plan, 0), 0);
    assert.equal(lifecycleEnvelope(plan, 1), 0);
    assert.equal(lifecycleEnvelope(plan, -0.5), 0);
    assert.equal(lifecycleEnvelope(plan, 1.5), 0);
    assert.equal(lifecycleEnvelope(plan, NaN), 0);
    assert.equal(lifecycleEnvelope(plan, 0.5), 1, "middle of the life is at full strength");
    assert.equal(lifecycleEnvelope(plan, plan.fadeIn * 0.5), lifeCycleHalf(plan), "fade-in midpoint ≈ 0.5");

    let prev = 0;
    for (let i = 1; i <= Math.round(plan.fadeIn * 500); i++) {
      const e = lifecycleEnvelope(plan, (plan.fadeIn * i) / Math.round(plan.fadeIn * 500));
      assert.ok(e >= prev - EPS && e <= 1 + EPS);
      prev = e;
    }
    prev = 1.000001;
    for (let i = 0; i <= 200; i++) {
      const u = 1 - plan.fadeOut + (plan.fadeOut * i) / 200;
      const e = lifecycleEnvelope(plan, u);
      assert.ok(e <= prev + EPS && e >= -EPS, `fade-out is monotonic at u=${u}`);
      prev = e;
    }
  }
  function lifeCycleHalf(plan) {
    const t = 0.5;
    return t * t * (3 - 2 * t);
  }
});

test("spawnInterval: tree state 2–4 s, galaxy mix 1 doubles the rate, inputs clamp", () => {
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    const tree = spawnInterval(u, 0);
    assert.ok(tree >= 2 - EPS && tree <= 4 + EPS, `tree interval ${tree}`);
    assert.ok(near(spawnInterval(u, 1), tree / 2, 1e-12), "galaxy=1 is exactly twice as frequent");
    assert.ok(near(spawnInterval(u, 0.5), tree / 1.5, 1e-12));
    assert.ok(spawnInterval(u, 1) < spawnInterval(u, 0.5) && spawnInterval(u, 0.5) < tree);
    assert.ok(near(spawnInterval(u, 9), spawnInterval(u, 1)), "galaxy clamps to 1");
    assert.ok(near(spawnInterval(u, -9), tree), "galaxy clamps to 0");
    assert.ok(spawnInterval(u) === tree, "galaxy defaults to 0");
  }
  assert.equal(spawnInterval(0.5, 0), 3);
  assert.equal(spawnInterval(undefined, undefined), 3);
  assert.equal(spawnInterval(NaN, 0), 3);
  assert.ok(near(spawnInterval(-5, 0), spawnInterval(0, 0)));
  assert.ok(near(spawnInterval(5, 0), spawnInterval(1, 0)));
  const meanOf = (g) => {
    let sum = 0;
    const rng = createRng(77);
    for (let i = 0; i < 4000; i++) sum += spawnInterval(rng(), g);
    return sum / 4000;
  };
  const treeMean = meanOf(0);
  const galaxyMean = meanOf(1);
  assert.ok(treeMean > 2.9 && treeMean < 3.1, `tree mean ${treeMean}`);
  assert.ok(near(galaxyMean, treeMean / 2, 0.01), `galaxy mean ${galaxyMean}`);

  for (const u of [0, 0.3, 0.7, 1, undefined, NaN]) {
    const d = initialSpawnDelay(u);
    assert.ok(d >= 0.9 - EPS && d <= 2 + EPS, `initial delay ${d}`);
  }
});

// ─────────────────────────────────────────────────────────────
// Real factory + Three.js data structures (no WebGL context needed)
// ─────────────────────────────────────────────────────────────

function makeField({ seed = 424242, poolSize = 8, fov = 41, aspect = 1.6 } = {}) {
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 320);
  const scene = new THREE.Scene();
  scene.add(camera);
  const field = createMeteorField({ THREE, camera, seed, poolSize });
  camera.add(field.group);
  return { camera, scene, field, mesh: field.group.children[0] };
}

const ATTRS = ["aHead", "aDir", "aShape", "aColor", "aHeadColor", "aParams"];
function readAll(field) {
  const g = field.group.children[0].geometry;
  const out = {};
  for (const name of ATTRS) out[name] = Array.from(g.attributes[name].array);
  return out;
}
function intensityOf(field, i) {
  return field.group.children[0].geometry.attributes.aParams.array[i * 4];
}
function activeIntensities(field) {
  const arr = field.group.children[0].geometry.attributes.aParams.array;
  const out = [];
  for (let i = 0; i < field.poolSize; i++) out.push(arr[i * 4]);
  return out;
}

test("factory validates arguments and returns the fixed API surface", () => {
  assert.throws(() => createMeteorField(), TypeError);
  assert.throws(() => createMeteorField({ THREE }), TypeError);
  assert.throws(() => createMeteorField({ THREE, camera: {} }), TypeError);
  const camera = new THREE.PerspectiveCamera(41, 1.6, 0.1, 320);
  const field = createMeteorField({ THREE, camera, seed: 1 });
  for (const key of ["group", "update", "spawn", "reset", "dispose"]) assert.ok(key in field, `has ${key}`);
  assert.equal(typeof field.update, "function");
  assert.equal(typeof field.spawn, "function");
  assert.equal(typeof field.reset, "function");
  assert.equal(typeof field.dispose, "function");
  assert.equal(field.group.isGroup, true);
  assert.equal(field.group.children.length, 1);
  assert.equal(field.poolSize, 8);
  field.dispose();
});

test("scene graph & material: one instanced additive HDR mesh in camera space, no textures", () => {
  const { camera, scene, field, mesh } = makeField();
  assert.equal(camera.parent, scene);
  assert.equal(field.group.parent, camera);
  assert.equal(mesh.isMesh, true);
  const geo = mesh.geometry;
  assert.equal(geo.isInstancedBufferGeometry, true);
  assert.equal(geo.instanceCount, 8);
  assert.equal(geo.getAttribute("position").count, 4, "one reusable quad");
  assert.equal(geo.getIndex().count, 6);
  const sizes = { aHead: 3, aDir: 2, aShape: 3, aColor: 3, aHeadColor: 3, aParams: 4 };
  for (const [name, size] of Object.entries(sizes)) {
    const attr = geo.getAttribute(name);
    assert.ok(attr && attr.isInstancedBufferAttribute, `${name} is instanced`);
    assert.equal(attr.count, 8);
    assert.equal(attr.itemSize, size);
    assert.equal(attr.meshPerAttribute, 1);
    assert.equal(attr.usage, THREE.DynamicDrawUsage, `${name} is dynamic`);
  }
  assert.equal(mesh.frustumCulled, false, "positions are computed in the shader");
  assert.equal(mesh.visible, false, "nothing shows before a meteor is alive");
  assert.equal(mesh.renderOrder, -1);
  const mat = mesh.material;
  assert.equal(mat.isShaderMaterial, true);
  assert.equal(mat.transparent, true);
  assert.equal(mat.blending, THREE.AdditiveBlending);
  assert.equal(mat.depthWrite, false);
  assert.equal(mat.depthTest, true);
  assert.equal(mat.toneMapped, false);
  assert.equal(mat.side, THREE.DoubleSide);
  assert.ok(mat.uniforms.uTime && typeof mat.uniforms.uTime.value === "number");
  assert.ok(mat.vertexShader.includes("attribute vec3 aHead"));
  assert.ok(mat.vertexShader.includes("attribute vec4 aParams"));
  assert.ok(mat.fragmentShader.includes("vFlareGain"));
  const textures = Object.values(mat.uniforms).filter((u) => u.value && u.value.isTexture);
  assert.equal(textures.length, 0, "fully procedural — no texture to load or dispose");
  field.dispose();
});

test("auto cadence: first meteor inside the grace window, then 2–4 s gaps in tree state", () => {
  const { field, mesh } = makeField({ seed: 123456 });
  const dt = 1 / 50;
  let t = 0;
  const spawnTimes = [];
  let prevSpawned = 0;
  for (let frame = 0; frame < 50 * 74; frame++) {
    field.update(dt, t, { galaxy: 0, enabled: true });
    t += dt;
    if (field.spawnedTotal > prevSpawned) {
      assert.equal(field.spawnedTotal - prevSpawned, 1, "one automatic spawn per due tick");
      spawnTimes.push(t);
      prevSpawned = field.spawnedTotal;
    }
  }
  assert.ok(spawnTimes.length >= 18 && spawnTimes.length <= 40, `plausible tree count ${spawnTimes.length}`);
  assert.ok(spawnTimes[0] >= 0.9 - dt && spawnTimes[0] <= 2.0 + 2 * dt, `first spawn at ${spawnTimes[0]}`);
  for (let i = 1; i < spawnTimes.length; i++) {
    const gap = spawnTimes[i] - spawnTimes[i - 1];
    assert.ok(gap >= 2 - dt - 1e-9 && gap <= 4 + 2 * dt, `gap ${gap} at #${i}`);
  }
  const mean = (spawnTimes[spawnTimes.length - 1] - spawnTimes[0]) / (spawnTimes.length - 1);
  assert.ok(mean > 2.75 && mean < 3.25, `mean interval ${mean}`);
  assert.ok(field.activeCount >= 1);
  assert.equal(mesh.visible, true);
  // Every live meteor is in the far layer: camera-local z strictly below -30.
  const heads = mesh.geometry.attributes.aHead.array;
  const params = mesh.geometry.attributes.aParams.array;
  for (let i = 0; i < field.poolSize; i++) {
    if (params[i * 4] > 0) {
      assert.ok(heads[i * 3 + 2] <= -30, `z=${heads[i * 3 + 2]}`);
      assert.ok(heads[i * 3 + 2] >= -METEOR_LIMITS.MAX_DEPTH - 1e-4);
    }
  }
  field.dispose();
});

test("galaxy mix 0→1 roughly doubles the number of automatic meteors (and halves the gaps)", () => {
  function simulate(galaxy, seconds = 90) {
    const { field } = makeField({ seed: 20261221 });
    const dt = 1 / 50;
    let t = 0;
    const times = [];
    let prev = 0;
    for (let f = 0; f < Math.round(seconds / dt); f++) {
      field.update(dt, t, { galaxy, enabled: true });
      t += dt;
      if (field.spawnedTotal > prev) {
        times.push(t);
        prev = field.spawnedTotal;
      }
    }
    const count = field.spawnedTotal;
    field.dispose();
    return { count, times };
  }
  const tree = simulate(0);
  const galaxy = simulate(1);
  const ratio = galaxy.count / tree.count;
  assert.ok(ratio > 1.65 && ratio < 2.4, `galaxy/tree spawn ratio ${ratio} (${galaxy.count}/${tree.count})`);
  assert.ok(galaxy.count > 45 && galaxy.count < 78, `galaxy spawn count ${galaxy.count}`);
  for (let i = 1; i < galaxy.times.length; i++) {
    const gap = galaxy.times[i] - galaxy.times[i - 1];
    assert.ok(gap >= 1 - 0.0201 && gap <= 2 + 0.0401, `galaxy gap ${gap}`);
  }
  // A mid mix sits between the two extremes.
  const mid = simulate(0.5);
  assert.ok(mid.count > tree.count && mid.count < galaxy.count);
});

test("manual spawn uses the reusable pool, respects capacity and fills valid far-layer geometry", () => {
  const { camera, field, mesh } = makeField({ seed: 99, poolSize: 5 });
  assert.equal(field.activeCount, 0);
  assert.equal(field.spawn(0), 0);
  assert.equal(field.spawn(-3), 0);
  assert.equal(field.spawn(NaN), 0);
  assert.equal(field.activeCount, 0);
  assert.equal(field.spawn(3), 3);
  assert.equal(field.activeCount, 3);
  assert.equal(field.spawn(10), 2, "only two free slots remain");
  assert.equal(field.activeCount, 5);
  assert.equal(field.spawn(1), 0, "a full pool refuses without allocating");

  // Nothing visible before the first update: intensities are still zero.
  assert.deepEqual(activeIntensities(field), [0, 0, 0, 0, 0]);
  field.update(0.1, 0.1, { galaxy: 0, enabled: true });
  const geo = mesh.geometry;
  const head = geo.attributes.aHead.array;
  const dir = geo.attributes.aDir.array;
  const shape = geo.attributes.aShape.array;
  const params = geo.attributes.aParams.array;
  for (let i = 0; i < 5; i++) {
    assert.ok(params[i * 4] > 0, `slot ${i} intensity after a 0.1 s step`);
    assert.ok(params[i * 4] <= 1.6);
    const len = Math.hypot(dir[i * 2], dir[i * 2 + 1]);
    assert.ok(near(len, 1, 1e-6), "direction is a unit vector");
    assert.ok(shape[i * 3] > 0, "tail length");
    assert.ok(shape[i * 3 + 1] > 0 && shape[i * 3 + 2] >= shape[i * 3 + 1] * 6, "sigma & flare reach");
    assert.ok(head[i * 3 + 2] < -30 && head[i * 3 + 2] >= -METEOR_LIMITS.MAX_DEPTH - 1e-4, `z ${head[i * 3 + 2]}`);
    // Across direction is perpendicular to the flight direction and the tail points behind the head.
    assert.ok(dir[i * 2 + 1] < 0, "flight descends in camera space too (camera has no roll)");
    assert.ok(Number.isFinite(head[i * 3]) && Number.isFinite(head[i * 3 + 1]));
    // uTime uniform is tracking the caller's clock.
    assert.equal(mesh.material.uniforms.uTime.value, 0.1);
  }
  assert.equal(mesh.visible, true);
  assert.equal(camera.fov, 41);
  field.dispose();
});

test("meteor shader trails behind its moving head: positive tail distance uses -aDir", () => {
  const { camera, field, mesh } = makeField({ seed: 20261222, poolSize: 4 });
  camera.add(field.group);
  const src = mesh.material.vertexShader;
  // aDir is the head's actual travel direction, down on screen. The tail's
  // local x/along coordinate is positive for the streak, so its world offset
  // from the head must carry the opposite sign. Lock the exact placement
  // expression: the old `+ aDir * along` drew the faded tail ahead of the head.
  const placement = src.match(/vec3 localPos = vec3\(aHead\.xy ([+-]) aDir \* along \+ side \* across, aHead\.z\);/);
  assert.ok(placement, "vertex shader keeps the explicit head→tail placement expression");
  assert.equal(placement[1], "-", "tail must extend opposite the motion direction, never ahead of the head");
  assert.doesNotMatch(src, /aHead\.xy \+ aDir \* along/);
  assert.ok(mesh.material.fragmentShader.includes("if (s > 0.0 && s < 1.0)"), "positive local along is the fading tail branch");
  // The geometry contract stays intact: aDir points forward/down and the
  // bright head's leading end is ahead of the tail tip by tailLen.
  field.spawn(4);
  field.update(0.1, 0.1, { galaxy: 0, enabled: true });
  const dir = mesh.geometry.attributes.aDir.array;
  const heads = mesh.geometry.attributes.aHead.array;
  const lens = mesh.geometry.attributes.aShape.array;
  for (let i = 0; i < 4; i++) {
    const dx = dir[i * 2], dy = dir[i * 2 + 1], len = lens[i * 3];
    assert.ok(dy < 0 && len > 0);
    // In camera space +y is up: the tail tip sits above the head, i.e. behind it.
    const tailTipY = heads[i * 3 + 1] - dy * len;
    assert.ok(tailTipY > heads[i * 3 + 1], "tail tip is behind/above the descending head");
  }
  field.dispose();
});

test("projected head and tail stay inside the visible frame for many fov / aspect / viewOffset settings", () => {
  const { camera, field, mesh } = makeField({ seed: 314159, poolSize: 8 });
  const geo = mesh.geometry;
  const v = new THREE.Vector3();
  const scenarios = [
    { fov: 41, aspect: 1.6 }, { fov: 30, aspect: 1.6 }, { fov: 60, aspect: 1.6 },
    { fov: 41, aspect: 0.45 }, { fov: 41, aspect: 0.9 }, { fov: 41, aspect: 2.4 },
    { fov: 55, aspect: 0.6, offset: true }, { fov: 35, aspect: 2.0, offset: true },
    { fov: 50, aspect: 1.0, offset: true },
  ];
  for (const s of scenarios) {
    camera.fov = s.fov;
    camera.aspect = s.aspect;
    camera.clearViewOffset();
    if (s.offset) camera.setViewOffset(1440, 900, -1440 * 0.055, 0, 1440, 900);
    camera.updateProjectionMatrix();
    field.reset();
    assert.equal(field.spawn(8), 8);
    let t = 0;
    for (let f = 0; f < 6; f++) {
      field.update(1 / 60, t, { galaxy: 0, enabled: true });
      t += 1 / 60;
    }
    const head = geo.attributes.aHead.array;
    const dir = geo.attributes.aDir.array;
    const shape = geo.attributes.aShape.array;
    const params = geo.attributes.aParams.array;
    let live = 0;
    for (let i = 0; i < 8; i++) {
      if (!(params[i * 4] > 0)) continue;
      live += 1;
      const hx = head[i * 3], hy = head[i * 3 + 1], hz = head[i * 3 + 2];
      assert.ok(hz < -30);
      const tx = hx - dir[i * 2] * shape[i * 3];
      const ty = hy - dir[i * 2 + 1] * shape[i * 3];
      for (const [px, py, who] of [[hx, hy, "head"], [tx, ty, "tail"]]) {
        v.set(px, py, hz).project(camera);
        assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y), "projects to finite NDC");
        assert.ok(v.x >= -METEOR_LIMITS.SAFE_X - 2e-3 && v.x <= METEOR_LIMITS.SAFE_X + 2e-3,
          `${who}.x ${v.x} outside safe box for ${JSON.stringify(s)}`);
        assert.ok(v.y >= METEOR_LIMITS.SAFE_BOTTOM - 2e-3 && v.y <= METEOR_LIMITS.SAFE_TOP + 2e-3,
          `${who}.y ${v.y} outside safe box for ${JSON.stringify(s)}`);
        assert.ok(Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1, "inside the NDC viewport");
        assert.ok(v.z > -1 && v.z < 1, "inside near/far clip");
      }
    }
    assert.equal(live, 8, `all 8 meteors alive for ${JSON.stringify(s)}`);
  }
  field.dispose();
});

test("fov / aspect / viewOffset changes mid-flight are picked up on the very next update", () => {
  const { camera, field, mesh } = makeField({ seed: 271828, poolSize: 8 });
  field.spawn(4);
  field.update(1 / 30, 0.2, { galaxy: 0, enabled: true });
  const geo = mesh.geometry;
  const snapshot = () => ({
    head: Array.from(geo.attributes.aHead.array),
    dir: Array.from(geo.attributes.aDir.array),
    shape: Array.from(geo.attributes.aShape.array),
  });
  const before = snapshot();

  // Measure on-screen tail length as a fraction of the frame width at the starting projection.
  const v = new THREE.Vector3();
  const maxTailFrac = () => {
    let best = 0;
    for (let i = 0; i < 4; i++) {
      if (!(geo.attributes.aParams.array[i * 4] > 0)) continue;
      const hx = geo.attributes.aHead.array[i * 3], hy = geo.attributes.aHead.array[i * 3 + 1], hz = geo.attributes.aHead.array[i * 3 + 2];
      v.set(hx, hy, hz).project(camera);
      const ax = v.x, ay = v.y;
      v.set(hx - geo.attributes.aDir.array[i * 2] * geo.attributes.aShape.array[i * 3],
        hy - geo.attributes.aDir.array[i * 2 + 1] * geo.attributes.aShape.array[i * 3], hz).project(camera);
      best = Math.max(best, Math.hypot((v.x - ax) * 0.5, (v.y - ay) * 0.5));
    }
    return best;
  };
  const tailWide = maxTailFrac();
  assert.ok(tailWide > 0.1 && tailWide < 0.48, `tail spans ${tailWide} of the frame width at 1.6 aspect`);

  for (const next of [{ aspect: 0.5, fov: 60 }, { aspect: 2.2, fov: 32 }]) {
    camera.aspect = next.aspect;
    camera.fov = next.fov;
    camera.clearViewOffset();
    if (next.aspect === 2.2) camera.setViewOffset(1440, 900, -1440 * 0.055, 0, 1440, 900);
    camera.updateProjectionMatrix();
    field.update(1 / 30, 0.3, { galaxy: 0, enabled: true });
    const after = snapshot();
    assert.notDeepEqual(after.head, before.head, "layout responds to the new projection without reset");
    assert.notDeepEqual(after.shape, before.shape, "tail world length/sigma adapt to the frame too");
    // Still inside the visible frame, and the tail keeps a comparable share of the frame width.
    let live = 0;
    for (let i = 0; i < 8; i++) {
      if (!(geo.attributes.aParams.array[i * 4] > 0)) continue;
      live += 1;
      const hx = geo.attributes.aHead.array[i * 3], hy = geo.attributes.aHead.array[i * 3 + 1], hz = geo.attributes.aHead.array[i * 3 + 2];
      for (const [px, py, who] of [
        [hx, hy, "head"],
        [hx - geo.attributes.aDir.array[i * 2] * geo.attributes.aShape.array[i * 3],
          hy - geo.attributes.aDir.array[i * 2 + 1] * geo.attributes.aShape.array[i * 3], "tail"],
      ]) {
        v.set(px, py, hz).project(camera);
        assert.ok(v.x >= -METEOR_LIMITS.SAFE_X - 2e-3 && v.x <= METEOR_LIMITS.SAFE_X + 2e-3, `${who}.x ${v.x} in frame`);
        assert.ok(v.y >= METEOR_LIMITS.SAFE_BOTTOM - 2e-3 && v.y <= METEOR_LIMITS.SAFE_TOP + 2e-3, `${who}.y ${v.y} in frame`);
      }
    }
    assert.equal(live, 4);
    const tailNext = maxTailFrac();
    assert.ok(tailNext > 0.06 && tailNext < 0.75, `tail spans ${tailNext} of the frame width at aspect ${next.aspect}`);
  }

  field.dispose();
});

test("lifecycle through the field: invisible before, peaks, then returns to zero inside 2.2–4.5 s", () => {
  const { field } = makeField({ seed: 5150, poolSize: 8 });
  assert.equal(field.spawn(1), 1);
  assert.equal(intensityOf(field, 0), 0, "no flash on the spawn frame");
  const dt = 1 / 60;
  let t = 0;
  let first = -1;
  let last = -1;
  let peak = 0;
  let peakT = 0;
  let wasVisible = false;
  let finishedAt = -1;
  const frames = Math.round(5.2 / dt);
  for (let f = 0; f < frames; f++) {
    field.update(dt, t, { galaxy: 0, enabled: true });
    t += dt;
    const I = intensityOf(field, 0);
    assert.ok(Number.isFinite(I) && I >= 0);
    if (I > 0.0005) {
      if (first < 0) first = t;
      last = t;
      wasVisible = true;
      if (I > peak) { peak = I; peakT = t; }
    } else if (wasVisible && finishedAt < 0) {
      finishedAt = t;
      break;
    }
  }
  assert.ok(peak > 0.35, `peak brightness of a single meteor was ${peak}`);
  assert.ok(peakT > 0.05);
  assert.ok(last - first > 2.0 && last - first <= 4.5, `visible window ${last - first}s`);
  assert.ok(t >= 2.2 - dt, "did not die early");
  assert.ok(finishedAt > 2.2 - 2 * dt && finishedAt < 4.5 + 2 * dt, `slot went dark at ${finishedAt}s`);
  // Peak should happen after the fade-in and before the fade-out: inspect the intermediate curve.
  assert.ok(first < peakT && peakT < last);
  // Once dark it stays dark (slot 0 is not reused for another 7 automatic spawns).
  for (let f = 0; f < 20; f++) {
    field.update(dt, t, { galaxy: 0, enabled: true });
    t += dt;
    assert.ok(intensityOf(field, 0) <= 0.0005, "stays dark after its fade-out");
  }
  field.dispose();
});

test("update handles bad dt values and clamps huge dt to MAX_STEP without NaN", () => {
  const a = makeField({ seed: 8080 });
  const b = makeField({ seed: 8080 });
  for (const x of [a, b]) { x.field.spawn(2); }
  a.field.update(100, 0.5, { galaxy: 0, enabled: true });
  b.field.update(METEOR_LIMITS.MAX_STEP, 0.5, { galaxy: 0, enabled: true });
  assert.deepEqual(readAll(a.field), readAll(b.field), "huge dt clamps to MAX_STEP");
  for (const bad of [NaN, -1, -Infinity, "oops", undefined, Infinity]) {
    a.field.update(bad, 0.6, { galaxy: 0, enabled: true });
  }
  const arrays = readAll(a.field);
  for (const [name, values] of Object.entries(arrays)) {
    assert.ok(values.every((n) => Number.isFinite(n)), `${name} stays finite after bad dt`);
  }
  // dt = 0 with malformed projection should still not throw / produce NaN.
  a.camera.projectionMatrixInverse = new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  a.field.update(0.016, 0.7, { galaxy: 0, enabled: true });
  assert.equal(a.mesh.visible, false, "malformed projection hides the field instead of drawing garbage");
  for (const values of Object.values(readAll(a.field))) assert.ok(values.every((n) => Number.isFinite(n)));
  a.field.dispose(); b.field.dispose();
});

test("reset(): clears buffers + state, restores the seed stream and reuses the same GPU objects", () => {
  const a = makeField({ seed: 777, poolSize: 8 });
  const geo = a.mesh.geometry;
  const mat = a.mesh.material;
  const arrays = Object.fromEntries(ATTRS.map((n) => [n, geo.attributes[n].array]));
  assert.equal(a.field.spawn(3), 3);
  for (let f = 0; f < 40; f++) a.field.update(1 / 60, f / 60, { galaxy: 0.3, enabled: true });
  const firstRun = readAll(a.field);
  const firstCount = a.field.activeCount;
  const firstSpawned = a.field.spawnedTotal;
  assert.ok(firstCount >= 3 && firstSpawned >= 3);

  a.field.reset();
  assert.equal(a.field.activeCount, 0);
  assert.equal(a.field.spawnedTotal, 0);
  assert.equal(a.mesh.visible, false);
  for (const n of ATTRS) assert.ok(geo.attributes[n].array.every((v) => v === 0), `${n} cleared`);
  assert.equal(a.mesh.geometry, geo, "geometry reused");
  assert.equal(a.mesh.material, mat, "material reused");
  for (const n of ATTRS) assert.equal(geo.attributes[n].array, arrays[n], `${n} buffer reused`);
  assert.equal(a.mesh.material.uniforms.uTime.value, 0);

  assert.equal(a.field.spawn(3), 3);
  for (let f = 0; f < 40; f++) a.field.update(1 / 60, f / 60, { galaxy: 0.3, enabled: true });
  assert.deepEqual(readAll(a.field), firstRun, "same seed + same steps reproduce the exact buffers");
  assert.equal(a.field.activeCount, firstCount);
  assert.equal(a.field.spawnedTotal, firstSpawned);

  // After a reset the automatic schedule restarts as well.
  a.field.reset();
  let t = 0;
  for (let f = 0; f < 140; f++) { a.field.update(1 / 60, t, { galaxy: 0, enabled: true }); t += 1 / 60; }
  assert.ok(a.field.spawnedTotal >= 1 && a.field.activeCount >= 1, "auto spawn resumes after reset");
  a.field.dispose();
});

test("two fields with the same seed stay deterministic; different seeds diverge", () => {
  const a = makeField({ seed: "winter-letter", poolSize: 6 });
  const b = makeField({ seed: "winter-letter", poolSize: 6 });
  const c = makeField({ seed: "winter-letter!", poolSize: 6 });
  for (const f of [a, b, c]) {
    f.field.spawn(4);
    for (let i = 0; i < 30; i++) f.field.update(1 / 30, i / 30, { galaxy: 0.4, enabled: true });
  }
  assert.deepEqual(readAll(a.field), readAll(b.field));
  assert.notDeepEqual(readAll(a.field), readAll(c.field));
  a.field.dispose(); b.field.dispose(); c.field.dispose();
});

test("enabled=false hides immediately, freezes spawning and recovers cleanly; enabled=true is the default", () => {
  const { field, mesh } = makeField({ seed: 606, poolSize: 8 });
  const dt = 1 / 60;
  let t = 0;
  for (let i = 0; i < 180; i++) { field.update(dt, t); t += dt; } // options omitted → enabled, galaxy 0
  assert.ok(field.activeCount >= 1, "defaults to enabled=true");
  assert.equal(mesh.visible, true);
  const spawnedBefore = field.spawnedTotal;

  field.update(dt, t, { galaxy: 0, enabled: false });
  t += dt;
  assert.equal(field.activeCount, 0);
  assert.equal(mesh.visible, false);
  assert.ok(activeIntensities(field).every((v) => v === 0), "all intensities zeroed when disabled");
  for (let i = 0; i < 600; i++) { field.update(dt, t, { galaxy: 0, enabled: false }); t += dt; }
  assert.equal(field.spawnedTotal, spawnedBefore, "no spawning while disabled");
  assert.equal(field.activeCount, 0);

  // come back: nothing pops on the first frames, then the shower resumes
  field.update(dt, t, { galaxy: 0, enabled: true });
  assert.equal(field.activeCount, 0, "no instant pop on the frame it is re-enabled");
  assert.equal(mesh.visible, false);
  for (let i = 0; i < 180; i++) { field.update(dt, t, { galaxy: 0, enabled: true }); t += dt; }
  assert.ok(field.spawnedTotal > spawnedBefore && field.activeCount >= 1, "resumes after the grace delay");
  assert.equal(mesh.visible, true);

  // explicit enabled: 0 / null also disables
  field.update(dt, t, { galaxy: 0, enabled: 0 });
  assert.equal(field.activeCount, 0);
  assert.equal(mesh.visible, false);
  field.dispose();
});

test("fixed buffers: thousands of updates recycle identical typed arrays / attributes with finite data", () => {
  const { field, mesh } = makeField({ seed: 13579, poolSize: 8 });
  const geo = mesh.geometry;
  const refs = {
    geometry: geo, material: mesh.material, index: geo.getIndex(),
    position: geo.getAttribute("position"),
    attrs: Object.fromEntries(ATTRS.map((n) => [n, geo.attributes[n]])),
    arrays: Object.fromEntries(ATTRS.map((n) => [n, geo.attributes[n].array])),
  };
  const dt = 1 / 60;
  let maxActive = 0;
  let spawned = 0;
  for (let f = 0; f < 60 * 80; f++) {
    field.update(dt, (f * dt) % 1000, { galaxy: f > 2400 ? 0.6 : 0.1, enabled: true });
    maxActive = Math.max(maxActive, field.activeCount);
    spawned = field.spawnedTotal;
  }
  assert.ok(spawned > 25, `kept spawning across 80 s (${spawned})`);
  assert.ok(maxActive >= 1 && maxActive <= 8);
  assert.equal(geo, refs.geometry);
  assert.equal(mesh.material, refs.material);
  assert.equal(geo.getIndex(), refs.index);
  assert.equal(geo.getAttribute("position"), refs.position);
  for (const n of ATTRS) {
    assert.equal(geo.attributes[n], refs.attrs[n], `${n} attribute object reused`);
    assert.equal(geo.attributes[n].array, refs.arrays[n], `${n} buffer reused`);
    assert.ok(geo.attributes[n].array.every((v) => Number.isFinite(v)), `${n} finite`);
  }
  assert.equal(geo.instanceCount, 8);
  assert.equal(geo.getAttribute("position").array.length, 12, "static quad untouched");
  field.dispose();
});

test("dispose(): releases geometry + material once, detaches, and makes later calls harmless", () => {
  const { camera, field, mesh } = makeField({ seed: 24680, poolSize: 7 });
  let geoDisposed = 0;
  let matDisposed = 0;
  mesh.geometry.addEventListener("dispose", () => { geoDisposed += 1; });
  mesh.material.addEventListener("dispose", () => { matDisposed += 1; });
  field.spawn(7);
  for (let i = 0; i < 20; i++) field.update(1 / 60, i / 60, { galaxy: 0.5, enabled: true });
  assert.equal(field.poolSize, 7);
  assert.equal(mesh.geometry.instanceCount, 7);
  field.dispose();
  assert.equal(geoDisposed, 1);
  assert.equal(matDisposed, 1);
  assert.equal(field.group.children.length, 0, "mesh removed from the group");
  assert.equal(field.group.parent, null, "group detached from the camera");
  assert.equal(mesh.visible, false);
  assert.equal(field.activeCount, 0);
  const after = field.spawnedTotal;
  // idempotent + inert afterwards
  field.dispose();
  field.reset();
  assert.equal(field.spawn(3), 0);
  field.update(0.016, 1, { galaxy: 1, enabled: true });
  field.update(0.016, 1, { galaxy: 1, enabled: false });
  assert.equal(geoDisposed, 1);
  assert.equal(matDisposed, 1);
  assert.equal(field.spawnedTotal, after);
  assert.equal(field.activeCount, 0);
  assert.equal(camera.children.includes(field.group), false);
  field.dispose();
  assert.equal(geoDisposed, 1);
});

test("poolSize is clamped to 4–8 for real fields (default 8) and never overflows", () => {
  for (const [input, expected] of [[undefined, 8], [1, 4], [4, 4], [6, 6], [8, 8], [50, 8], [NaN, 8]]) {
    const camera = new THREE.PerspectiveCamera(41, 1.6, 0.1, 320);
    const field = createMeteorField({ THREE, camera, seed: 10, poolSize: input });
    camera.add(field.group);
    const mesh = field.group.children[0];
    assert.equal(field.poolSize, expected, `poolSize ${String(input)}`);
    assert.equal(mesh.geometry.instanceCount, expected);
    for (const n of ATTRS) assert.equal(mesh.geometry.attributes[n].count, expected);
    assert.equal(field.spawn(100), expected);
    assert.equal(field.activeCount, expected);
    assert.equal(field.spawn(1), 0);
    // Manual spawning never produces out-of-range values.
    field.update(0.1, 0.1, { enabled: true });
    const params = mesh.geometry.attributes.aParams.array;
    let visible = 0;
    for (let i = 0; i < expected; i++) if (params[i * 4] > 0) visible += 1;
    assert.ok(visible >= 1);
    field.dispose();
  }
});

test("directional distribution in real geometry: both left→right and right→left appear with downward tails", () => {
  const { field, mesh } = makeField({ seed: 987654, poolSize: 8 });
  const dir = mesh.geometry.attributes.aDir.array;
  const seen = new Set();
  for (let round = 0; round < 40; round++) {
    field.reset();
    field.spawn(8);
    field.update(0.1, round, { galaxy: 0, enabled: true });
    for (let i = 0; i < 8; i++) {
      assert.ok(dir[i * 2 + 1] < 0, "screen-down direction after camera-space mapping");
      seen.add(Math.sign(dir[i * 2]));
    }
  }
  assert.deepEqual([...seen].sort(), [-1, 1]);
  field.dispose();
});
