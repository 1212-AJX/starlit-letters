// Unit tests for js/fir-boughs.js — the deterministic, renderer-agnostic fir
// bough point field. No Three.js, DOM, GPU or server is involved: every check
// runs against plain typed arrays and pure helpers.
//
// Art contract covered here:
//   • three quality budgets, exact deterministic output, zero-count safety;
//   • linear-light colour families (evergreen / ice rime / candle-gold);
//   • strict cone-envelope containment and top-tier taper;
//   • layered whorls with 14-fold radiating branch structure in the bottom tier;
//   • dark inner core vs. brighter outer tips, plus multiscale radial volume.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  BOUGH_SPEC,
  normalizeBoughQuality,
  boughCountForTier,
  boughCountForQuality,
  boughEnvelopeRadius,
  srgbHexToLinear,
  buildBoughField,
} from "../js/fir-boughs.js";

const TAU = Math.PI * 2;
const TREE = { base: -5, height: 11.2, radius: 4.28, tiers: 9, branches: 14 };
const QUALITY_NAMES = ["low", "balanced", "high"];
const FIELDS = Object.fromEntries(
  QUALITY_NAMES.map((name) => [name, buildBoughField({ quality: name })]),
);
const MODULE_PATH = fileURLToPath(new URL("../js/fir-boughs.js", import.meta.url));
const SOURCE = readFileSync(MODULE_PATH, "utf8");

// ─────────────────────────────────────────────────────────────────────────────
// Analysis helpers
// ─────────────────────────────────────────────────────────────────────────────

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v) => clamp(v, 0, 1);
const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function familyOf(r, g, b) {
  if (r > g && r > b) return "gold";
  if (b > g && b > r) return "frost";
  return "pine";
}

function quantile(sorted, q) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];
}

function percentile(values, q) {
  return quantile(Array.from(values).sort((a, b) => a - b), q);
}

function dftAmplitude(bins, k) {
  let re = 0;
  let im = 0;
  for (let j = 0; j < bins.length; j++) {
    const angle = (TAU * k * j) / bins.length;
    re += bins[j] * Math.cos(angle);
    im += bins[j] * Math.sin(angle);
  }
  return Math.hypot(re, im) / bins.length;
}

function analyze(field, tree = TREE) {
  const { aTree, aColorA, aSize, aHeight, count } = field;
  const lums = new Float32Array(count);
  const qs = new Float32Array(count);
  const families = { pine: 0, frost: 0, gold: 0 };
  const fam = {};
  for (const key of ["pine", "frost", "gold"]) fam[key] = { n: 0, q: 0, lum: 0, size: 0 };
  const inner = { n: 0, lum: 0 };
  const outer = { n: 0, lum: 0 };
  const rgb = [0, 0, 0];
  let sizeSum = 0;
  let maxColor = -Infinity;
  let minColor = Infinity;
  let darkCount = 0;
  let brightCount = 0;
  const pineColors = new Set();

  for (let i = 0; i < count; i++) {
    const x = aTree[i * 3];
    const y = aTree[i * 3 + 1];
    const z = aTree[i * 3 + 2];
    const r = aColorA[i * 3];
    const g = aColorA[i * 3 + 1];
    const b = aColorA[i * 3 + 2];
    const u = clamp((y - tree.base) / tree.height, 0, 1);
    const rho = Math.hypot(x, z);
    const env = boughEnvelopeRadius(u, tree);
    const q = env > 1e-10 ? rho / env : 0;
    const l = luminance(r, g, b);
    const family = familyOf(r, g, b);

    lums[i] = l;
    qs[i] = q;
    families[family] += 1;
    fam[family].n += 1;
    fam[family].q += q;
    fam[family].lum += l;
    fam[family].size += aSize[i];
    if (q < 0.35) {
      inner.n += 1;
      inner.lum += l;
    }
    if (q >= 0.65) {
      outer.n += 1;
      outer.lum += l;
    }
    rgb[0] += r;
    rgb[1] += g;
    rgb[2] += b;
    sizeSum += aSize[i];
    maxColor = Math.max(maxColor, r, g, b);
    minColor = Math.min(minColor, r, g, b);
    if (l < 0.08) darkCount += 1;
    if (l > 0.45) brightCount += 1;
    if (family === "pine") {
      pineColors.add(`${r.toFixed(3)},${g.toFixed(3)},${b.toFixed(3)}`);
    }
  }

  for (const key of ["pine", "frost", "gold"]) {
    const f = fam[key];
    f.meanQ = f.q / f.n;
    f.meanLum = f.lum / f.n;
    f.meanSize = f.size / f.n;
  }
  const meanSize = sizeSum / count;
  let sizeVar = 0;
  for (let i = 0; i < count; i++) sizeVar += (aSize[i] - meanSize) ** 2;

  return {
    lums,
    qs,
    families,
    fam,
    inner: { n: inner.n, mean: inner.lum / inner.n },
    outer: { n: outer.n, mean: outer.lum / outer.n },
    sortedLum: Array.from(lums).sort((a, b) => a - b),
    sortedQ: Array.from(qs).sort((a, b) => a - b),
    meanRgb: [rgb[0] / count, rgb[1] / count, rgb[2] / count],
    meanSize,
    sizeSd: Math.sqrt(sizeVar / count),
    maxColor,
    minColor,
    darkFraction: darkCount / count,
    brightFraction: brightCount / count,
    pineColors,
  };
}

const ANALYSIS = Object.fromEntries(
  QUALITY_NAMES.map((name) => [name, analyze(FIELDS[name])]),
);

function assertSameArray(a, b, label) {
  assert.equal(a.constructor, b.constructor, `${label}: same typed-array kind`);
  assert.equal(a.length, b.length, `${label}: same length`);
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) assert.fail(`${label}[${i}] differs (${a[i]} vs ${b[i]})`);
  }
}

function assertDifferentArray(a, b, label) {
  let diff = a.length !== b.length;
  if (!diff) {
    for (let i = 0; i < a.length; i++) {
      if (!Object.is(a[i], b[i])) {
        diff = true;
        break;
      }
    }
  }
  assert.ok(diff, `${label}: expected a different seeded result`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Spec, quality helpers, sRGB → linear, purity, zero-count safety
// ─────────────────────────────────────────────────────────────────────────────

test("spec: frozen tree defaults, budget ranges and authored palette", () => {
  assert.deepEqual(BOUGH_SPEC.tree, { base: -5, height: 11.2, radius: 4.28, tiers: 9, branches: 14 });
  assert.equal(BOUGH_SPEC.seed, 20261225);
  assert.deepEqual(BOUGH_SPEC.quality, { high: 30000, balanced: 16000, low: 7200 });
  assert.ok(BOUGH_SPEC.quality.high >= 28000 && BOUGH_SPEC.quality.high <= 32000);
  assert.ok(BOUGH_SPEC.quality.balanced >= 14000 && BOUGH_SPEC.quality.balanced <= 17000);
  assert.ok(BOUGH_SPEC.quality.low >= 6000 && BOUGH_SPEC.quality.low <= 8000);
  assert.equal(Object.isFrozen(BOUGH_SPEC), true);
  assert.equal(Object.isFrozen(BOUGH_SPEC.tree), true);
  assert.equal(Object.isFrozen(BOUGH_SPEC.quality), true);
  assert.equal(Object.isFrozen(BOUGH_SPEC.shares), true);
  assert.equal(Object.isFrozen(BOUGH_SPEC.palette), true);
  assert.equal(BOUGH_SPEC.coneExp, 0.94);
  assert.equal(BOUGH_SPEC.envelopeScale, 1.02);
  const shareSum = Object.values(BOUGH_SPEC.shares).reduce((sum, v) => sum + v, 0);
  assert.ok(Math.abs(shareSum - 1) < 1e-12, "structure shares sum to one");
  for (const [key, hex] of Object.entries(BOUGH_SPEC.palette)) {
    assert.match(hex, /^#[0-9a-f]{6}$/i, `palette.${key} is a six-digit sRGB hex`);
  }
});

test("quality helpers normalize tier names, aliases and numeric budgets", () => {
  assert.equal(normalizeBoughQuality("high"), "high");
  assert.equal(normalizeBoughQuality("balanced"), "balanced");
  assert.equal(normalizeBoughQuality("low"), "low");
  assert.equal(normalizeBoughQuality(" Balanced "), "balanced");
  assert.equal(normalizeBoughQuality("MEDIUM"), "balanced");
  assert.equal(normalizeBoughQuality("mid"), "balanced");
  assert.equal(normalizeBoughQuality("lite"), "low");
  assert.equal(normalizeBoughQuality("minimal"), "low");
  assert.equal(normalizeBoughQuality("auto"), "high");
  assert.equal(normalizeBoughQuality("unknown-tier"), "high");
  assert.equal(normalizeBoughQuality(undefined), "high");
  assert.equal(normalizeBoughQuality(30000), "high");
  assert.equal(normalizeBoughQuality(16000), "balanced");
  assert.equal(normalizeBoughQuality(7200), "low");
  assert.equal(normalizeBoughQuality(500), "low");
  assert.equal(normalizeBoughQuality(99999), "high");

  assert.equal(boughCountForTier("high"), 30000);
  assert.equal(boughCountForTier("medium"), 16000);
  assert.equal(boughCountForTier("LOW"), 7200);
  assert.equal(boughCountForQuality, boughCountForTier);
  assert.equal(boughCountForQuality("balanced"), 16000);
});

test("boughEnvelopeRadius follows radius·(1−u)^0.94 and clamps outside [0,1]", () => {
  assert.equal(boughEnvelopeRadius(0), TREE.radius);
  assert.ok(Math.abs(boughEnvelopeRadius(0.5) - TREE.radius * Math.pow(0.5, 0.94)) < 1e-12);
  assert.ok(Math.abs(boughEnvelopeRadius(0.9) - TREE.radius * Math.pow(0.1, 0.94)) < 1e-12);
  assert.equal(boughEnvelopeRadius(1), 0);
  assert.equal(boughEnvelopeRadius(1.4), 0);
  assert.equal(boughEnvelopeRadius(0.5, null), TREE.radius * Math.pow(0.5, 0.94));
  assert.ok(Math.abs(boughEnvelopeRadius(0.25, { radius: 3 }) - 3 * Math.pow(0.75, 0.94)) < 1e-12);
  assert.equal(boughEnvelopeRadius(-0.4), TREE.radius);
  let previous = Infinity;
  for (let i = 0; i <= 100; i++) {
    const r = boughEnvelopeRadius(i / 100);
    assert.ok(r <= previous + 1e-12, "envelope is monotone non-increasing");
    assert.ok(r >= 0);
    previous = r;
  }
});

test("srgbHexToLinear performs real IEC sRGB decoding, not raw channel scaling", () => {
  assert.deepEqual(srgbHexToLinear("#000000"), [0, 0, 0]);
  const white = srgbHexToLinear("#ffffff");
  for (const c of white) assert.ok(Math.abs(c - 1) < 1e-12);
  const mid = srgbHexToLinear("#808080")[0];
  const expectedMid = Math.pow((128 / 255 + 0.055) / 1.055, 2.4);
  assert.ok(Math.abs(mid - expectedMid) < 1e-7);
  assert.ok(mid > 0.21 && mid < 0.22, "mid-grey decodes to ~0.216, not 0.5");

  const emerald = srgbHexToLinear("169b58"); // optional leading '#' accepted
  assert.ok(Math.abs(emerald[0] - 0.008023193) < 1e-6);
  assert.ok(Math.abs(emerald[1] - 0.32777810) < 1e-6);
  assert.ok(Math.abs(emerald[2] - 0.09758735) < 1e-6);
  assert.ok(0x9b / 255 > emerald[1] * 1.5, "linear green is much darker than sRGB green");

  const gold = srgbHexToLinear(BOUGH_SPEC.palette.gold);
  assert.ok(gold[0] > gold[1] && gold[1] > gold[2] && gold[0] === 1);
  const ice = srgbHexToLinear(BOUGH_SPEC.palette.ice);
  assert.ok(ice[2] > ice[1] && ice[1] > ice[0]);
  const out = [9, 9, 9];
  assert.equal(srgbHexToLinear("#ff0000", out), out);
  assert.deepEqual(out, [1, 0, 0]);
  for (const hex of Object.values(BOUGH_SPEC.palette)) {
    const rgb = srgbHexToLinear(hex);
    for (const c of rgb) assert.ok(Number.isFinite(c) && c >= 0 && c <= 1);
  }
  assert.throws(() => srgbHexToLinear("#fff"), Error);
  assert.throws(() => srgbHexToLinear("not-a-color"), Error);
  assert.throws(() => srgbHexToLinear("#gggggg"), Error);
  assert.throws(() => srgbHexToLinear(null), TypeError);
});

test("module is pure data: no imports, THREE, DOM, network, random clock or timers", () => {
  assert.ok(!/^\s*import\b/m.test(SOURCE), "no static imports");
  assert.ok(!/\bimport\s*\(/.test(SOURCE), "no dynamic imports");
  assert.ok(!/\brequire\s*\(/.test(SOURCE), "no CommonJS require");
  assert.ok(!/\bfrom\s+["']three\b/i.test(SOURCE), "does not import three");
  assert.ok(!/\bnew\s+THREE\b/.test(SOURCE), "does not construct THREE objects");
  assert.ok(!/\bdocument\s*\./.test(SOURCE), "no document access");
  assert.ok(!/\bwindow\s*\./.test(SOURCE), "no window access");
  assert.ok(!/\bnavigator\s*\./.test(SOURCE), "no navigator access");
  assert.ok(!/\bfetch\s*\(/.test(SOURCE), "no network access");
  assert.ok(!/\bXMLHttpRequest\b/.test(SOURCE), "no XHR");
  assert.ok(!/\bMath\.random\b/.test(SOURCE), "randomness is seeded, never Math.random");
  assert.ok(!/\bDate\.now\b|\bnew\s+Date\b|\bperformance\.now\b/.test(SOURCE), "no clock dependence");
  assert.ok(!/\bsetTimeout\b|\bsetInterval\b|\brequestAnimationFrame\b/.test(SOURCE), "no timers");
  assert.ok(SOURCE.includes("export function buildBoughField"));
  // The only exports we promise are data/math/generator entry points.
  const exported = [...SOURCE.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
  assert.deepEqual(exported.sort(), [
    "BOUGH_SPEC",
    "boughCountForQuality",
    "boughCountForTier",
    "boughEnvelopeRadius",
    "buildBoughField",
    "normalizeBoughQuality",
    "srgbHexToLinear",
  ]);
});

test("count 0 (and negative / NaN counts) return empty typed arrays and zeroed stats", () => {
  const zeros = [
    buildBoughField({ count: 0 }),
    buildBoughField({ count: -25 }),
    buildBoughField({ count: Number.NaN }),
    buildBoughField({ count: 0, quality: "low", seed: 9 }),
  ];
  for (const zero of zeros) {
    assert.equal(zero.count, 0);
    assert.equal(Object.getPrototypeOf(zero.aTree), Float32Array.prototype);
    assert.equal(Object.getPrototypeOf(zero.aColorA), Float32Array.prototype);
    assert.equal(Object.getPrototypeOf(zero.aSize), Float32Array.prototype);
    assert.equal(Object.getPrototypeOf(zero.aRand), Float32Array.prototype);
    assert.equal(Object.getPrototypeOf(zero.aHeight), Float32Array.prototype);
    for (const key of ["aTree", "aColorA", "aSize", "aRand", "aHeight"]) {
      assert.equal(zero[key].length, 0, `${key} is empty`);
    }
    const { stats } = zero;
    assert.equal(stats.count, 0);
    assert.equal(stats.crownCount, 0);
    for (const key of [
      "spineCount", "pinnaCount", "forkCount", "fillCount", "crownCount",
      "pinnaTwigCount", "forkTwigCount", "yMin", "yMax", "uMin", "uMax",
      "radiusMax", "envelopeRatioMax", "envelopeCapped", "yClamped",
      "sizeMin", "sizeMax", "meanSize", "luminanceMean", "luminanceP50",
      "luminanceP90", "luminanceP95", "luminanceMax",
    ]) {
      assert.equal(stats[key], 0, `empty stats.${key} is zero`);
    }
    assert.deepEqual(stats.tierCounts, new Array(9).fill(0));
    assert.deepEqual(stats.colorFamilies, { pine: 0, frost: 0, gold: 0 });
    assert.deepEqual(stats.meanLinearRGB, [0, 0, 0]);
    assert.equal(stats.tiers, 9);
    assert.equal(stats.branches, 14);
  }
  assert.equal(zeros[3].stats.quality, "low");
  assert.equal(zeros[3].stats.seed, 9);
});

test("omitted count uses quality budget; explicit count overrides quality", () => {
  const high = buildBoughField();
  assert.equal(high.count, BOUGH_SPEC.quality.high);
  assert.equal(high.stats.quality, "high");
  assert.equal(buildBoughField({ quality: "balanced" }).count, BOUGH_SPEC.quality.balanced);
  assert.equal(buildBoughField({ quality: "low" }).count, BOUGH_SPEC.quality.low);

  const custom = buildBoughField({ quality: "low", count: 1234.9, seed: 11 });
  assert.equal(custom.count, 1234);
  assert.equal(custom.stats.quality, "low");
  assert.equal(custom.stats.seed, 11);
  assert.equal(custom.stats.tierCounts.reduce((a, b) => a + b, 0) + custom.stats.crownCount, 1234);
  assert.equal(
    custom.stats.spineCount + custom.stats.pinnaCount + custom.stats.forkCount
      + custom.stats.fillCount + custom.stats.crownCount,
    1234,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Buffer shape, finiteness, phases, heights & cone envelope
// ─────────────────────────────────────────────────────────────────────────────

test("result shape: exact keys and flat typed buffers at each quality budget", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    assert.deepEqual(Object.keys(field).sort(), [
      "aColorA", "aHeight", "aRand", "aSize", "aTree", "count", "stats",
    ]);
    assert.equal(field.count, BOUGH_SPEC.quality[name]);
    assert.equal(field.aTree instanceof Float32Array, true);
    assert.equal(field.aColorA instanceof Float32Array, true);
    assert.equal(field.aSize instanceof Float32Array, true);
    assert.equal(field.aRand instanceof Float32Array, true);
    assert.equal(field.aHeight instanceof Float32Array, true);
    assert.equal(field.aTree.length, field.count * 3);
    assert.equal(field.aColorA.length, field.count * 3);
    assert.equal(field.aSize.length, field.count);
    assert.equal(field.aRand.length, field.count);
    assert.equal(field.aHeight.length, field.count);
    // Only the five requested typed arrays are returned; aGalaxy / aColorB and
    // the per-frame objects are the integrator's job.
    assert.equal("aGalaxy" in field, false);
    assert.equal("aColorB" in field, false);
    assert.equal(typeof field.stats, "object");
  }
});

test("all particle values are finite; sizes, phases and linear colours stay in range", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    const { aTree, aColorA, aSize, aRand, aHeight, count } = field;
    let minSize = Infinity;
    let maxSize = -Infinity;
    let minColor = Infinity;
    let maxColor = -Infinity;
    let sizeSum = 0;
    let bad = -1;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const vals = [
        aTree[i3], aTree[i3 + 1], aTree[i3 + 2],
        aColorA[i3], aColorA[i3 + 1], aColorA[i3 + 2],
        aSize[i], aRand[i], aHeight[i],
      ];
      if (vals.some((v) => !Number.isFinite(v))) {
        bad = i;
        break;
      }
      const s = aSize[i];
      if (!(s >= 0.30 && s <= 1.20)) {
        bad = i;
        break;
      }
      if (!(aRand[i] >= 0 && aRand[i] < 1)) {
        bad = i;
        break;
      }
      for (let c = 0; c < 3; c++) {
        const v = aColorA[i3 + c];
        if (!(v >= 0 && v <= 1.08)) {
          bad = i;
          break;
        }
        if (v < minColor) minColor = v;
        if (v > maxColor) maxColor = v;
      }
      if (bad >= 0) break;
      if (s < minSize) minSize = s;
      if (s > maxSize) maxSize = s;
      sizeSum += s;
    }
    assert.equal(bad, -1, `${name}: all values finite and within bounds`);
    assert.ok(minSize >= 0.30, `${name}: size floor 0.30`);
    assert.ok(maxSize <= 1.20, `${name}: size ceiling 1.20`);
    assert.ok(maxSize >= 0.86, `${name}: accent glints use a larger size`);
    assert.ok(maxSize - minSize > 0.5, `${name}: size has a meaningful range`);
    const meanSize = sizeSum / count;
    assert.ok(meanSize > 0.38 && meanSize < 0.52, `${name}: mean size stays small`);
    let varSize = 0;
    for (let i = 0; i < count; i++) varSize += (aSize[i] - meanSize) ** 2;
    assert.ok(Math.sqrt(varSize / count) > 0.06, `${name}: sizes vary particle to particle`);
    assert.ok(minColor >= 0, `${name}: linear colour never negative`);
    assert.ok(maxColor <= 1.08, `${name}: linear colour max <= 1.08`);
    assert.ok(new Set(aRand).size === count, `${name}: every aRand value is unique`);
  }
});

test("aRand is a shuffled stratified permutation: uniform, unique, uncorrelated with index", () => {
  for (const name of QUALITY_NAMES) {
    const { aRand, count: n } = FIELDS[name];
    const sorted = Array.from(aRand).sort((a, b) => a - b);
    assert.equal(new Set(aRand).size, n);
    assert.ok(sorted[0] >= 0.5 / n - 1e-7);
    assert.ok(sorted[n - 1] <= 1 - 0.5 / n + 1e-7);
    for (let k = 0; k < 20; k++) {
      const idx = Math.floor((k / 20) * n);
      assert.ok(Math.abs(sorted[idx] - (idx + 0.5) / n) < 1e-5, "exact stratified ladder");
    }
    let mean = 0;
    let lag = 0;
    for (let i = 0; i < n; i++) mean += aRand[i];
    mean /= n;
    assert.ok(Math.abs(mean - 0.5) < 0.01, "phase mean is ~.5");
    let variance = 0;
    for (let i = 0; i < n; i++) variance += (aRand[i] - mean) ** 2;
    variance /= n;
    assert.ok(Math.abs(variance - 1 / 12) < 0.005, "phase variance matches U(0,1)");
    for (let i = 0; i + 1 < n; i++) lag += (aRand[i] - mean) * (aRand[i + 1] - mean);
    const autocorr = lag / (n - 1) / variance;
    assert.ok(Math.abs(autocorr) < 0.05, "shuffle leaves no sequential phase gradient");
    // Equal decile occupancy follows from the stratified permutation.
    if (n % 10 === 0) {
      const bins = new Array(10).fill(0);
      for (let i = 0; i < n; i++) bins[Math.min(9, Math.floor(aRand[i] * 10))] += 1;
      assert.deepEqual(bins, new Array(10).fill(n / 10));
    }
  }
});

test("aHeight mirrors y; vertical bounds sit between base and topper and beside the star", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    const { aTree, aHeight, count, stats } = field;
    let minY = Infinity;
    let maxY = -Infinity;
    let maxU = -Infinity;
    let nearTop = 0;
    let above99 = 0;
    for (let i = 0; i < count; i++) {
      const y = aTree[i * 3 + 1];
      assert.ok(Number.isFinite(y) && y >= TREE.base && y <= TREE.base + TREE.height, `${name}: y inside tree bounds`);
      const expected = clamp((y - TREE.base) / TREE.height, 0, 1.12);
      assert.ok(Math.abs(aHeight[i] - expected) < 2e-6, `${name}: aHeight matches clamped y coordinate`);
      assert.ok(aHeight[i] >= 0 && aHeight[i] <= 1.12);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (aHeight[i] > maxU) maxU = aHeight[i];
      if (aHeight[i] > 0.97) nearTop += 1;
      if (aHeight[i] > 0.99) above99 += 1;
    }
    assert.ok(Math.abs(stats.yMin - minY) < 1e-4);
    assert.ok(Math.abs(stats.yMax - maxY) < 1e-4);
    assert.ok(Math.max(Math.abs(stats.uMin - Math.min(...aHeight)), Math.abs(stats.uMax - maxU)) < 1e-5);
    assert.ok(minY >= TREE.base, "never below base");
    assert.ok(minY < TREE.base + TREE.height * 0.03, "lowest skirts reach close to the floor");
    assert.ok(maxY < TREE.base + TREE.height, "never pokes through the crown star");
    assert.ok(maxY > TREE.base + TREE.height * 0.985, "crown fronds reach the top");
    assert.ok(maxU > 0.985 && maxU <= 1);
    assert.ok(nearTop > 8, `${name}: spire particles above 97% height`);
    assert.ok(above99 > 3, `${name}: topmost fronds extend past 99% height`);
  }
});

test("cone envelope: strict 1.02 clearance, multiscale radii and shrinking top tiers", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    const { aTree, aHeight, count, stats } = field;
    let maxRatio = 0;
    let maxRho = 0;
    let topBandMaxRho = 0;
    const bandMax = [0, 0, 0, 0];
    for (let i = 0; i < count; i++) {
      const x = aTree[i * 3];
      const y = aTree[i * 3 + 1];
      const z = aTree[i * 3 + 2];
      const u = clamp((y - TREE.base) / TREE.height, 0, 1);
      const env = boughEnvelopeRadius(u, TREE);
      const rho = Math.hypot(x, z);
      if (rho > env * 1.02 + 2e-4) {
        assert.fail(`${name}: particle ${i} rho ${rho} exceeds 1.02 × envelope ${env * 1.02}`);
      }
      const ratio = env > 1e-10 ? rho / env : 0;
      if (ratio > maxRatio) maxRatio = ratio;
      if (rho > maxRho) maxRho = rho;
      const band = Math.min(3, Math.floor(u * 4));
      if (rho > bandMax[band]) bandMax[band] = rho;
      if (aHeight[i] > 0.85 && rho > topBandMaxRho) topBandMaxRho = rho;
    }
    assert.ok(maxRatio <= 1.02001, `${name}: envelope ratio never above 1.02 (got ${maxRatio})`);
    assert.ok(stats.envelopeRatioMax <= 1.02001);
    assert.ok(Math.abs(stats.envelopeRatioMax - maxRatio) < 1e-3);
    assert.ok(Math.abs(stats.radiusMax - maxRho) < 1e-4);
    assert.ok(maxRho > 3.6, `${name}: outer boughs reach near the base radius`);
    assert.ok(maxRho <= TREE.radius * 1.02);
    assert.equal(stats.envelopeCapped, 0, `${name}: geometry is designed inside the envelope, not clipped`);
    // Top tiers obey the cone rather than forming a cylinder.
    assert.ok(bandMax[0] > bandMax[1], `${name}: Q0 extends wider than Q1`);
    assert.ok(bandMax[1] > bandMax[2], `${name}: Q1 extends wider than Q2`);
    assert.ok(bandMax[2] > bandMax[3], `${name}: Q2 extends wider than top Q3`);
    assert.ok(bandMax[0] > 3.4);
    assert.ok(bandMax[3] < 0.9);
    assert.ok(topBandMaxRho < 0.5 * boughEnvelopeRadius(0.85, TREE), "u > .85 stays well inside the top envelope");
  }
});

test("radial structure is multiscale: inner dark core, mid body and outer feathered tips", () => {
  for (const name of QUALITY_NAMES) {
    const m = ANALYSIS[name];
    const n = FIELDS[name].count;
    const innerFrac = m.inner.n / n;
    const outerFrac = m.outer.n / n;
    assert.ok(innerFrac > 0.10 && innerFrac < 0.25, `${name}: core fraction ${innerFrac}`);
    assert.ok(outerFrac > 0.35 && outerFrac < 0.57, `${name}: fringe fraction ${outerFrac}`);
    const midFrac = 1 - innerFrac - outerFrac;
    assert.ok(midFrac > 0.25 && midFrac < 0.55, `${name}: mid fraction ${midFrac}`);

    const p10 = quantile(m.sortedQ, 0.10);
    const p50 = quantile(m.sortedQ, 0.50);
    const p90 = quantile(m.sortedQ, 0.90);
    const p99 = quantile(m.sortedQ, 0.99);
    const maxQ = m.sortedQ[n - 1];
    assert.ok(p10 > 0.20 && p10 < 0.34, `${name}: q10=${p10}`);
    assert.ok(p50 > 0.55 && p50 < 0.68, `${name}: q50=${p50}`);
    assert.ok(p90 > 0.74 && p90 < 0.84, `${name}: q90=${p90}`);
    assert.ok(p99 > 0.83 && p99 < 0.91, `${name}: q99=${p99}`);
    assert.ok(maxQ > 0.92 && maxQ <= 1.02001, `${name}: outer tips approach the envelope`);
    assert.ok(p90 - p10 > 0.40, "radial mass spreads from deep core to outer tips");
  }
});

test("layered whorls: all tiers populated, density tapers with height and crown sits at apex", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    const { aHeight, count, stats } = field;
    assert.equal(stats.tiers, 9);
    assert.equal(stats.branches, 14);
    assert.equal(stats.primaryBranches, 126);
    assert.equal(stats.crownShoots, BOUGH_SPEC.crownShoots);
    assert.equal(stats.tierCounts.length, 9);
    assert.equal(stats.tierCounts.reduce((a, b) => a + b, 0) + stats.crownCount, count);
    assert.equal(stats.crownCount, Math.round(count * BOUGH_SPEC.crownShare));
    assert.ok(stats.crownCount > 0);
    for (let t = 0; t < 9; t++) {
      assert.ok(stats.tierCounts[t] > 0, `${name}: tier ${t} populated`);
      if (t > 0) assert.ok(stats.tierCounts[t - 1] >= stats.tierCounts[t], `${name}: upper tiers lighter`);
    }
    assert.ok(stats.tierCounts[0] > stats.tierCounts[8] * 2, `${name}: lowest tier substantially heavier than top tier`);

    const nine = new Array(9).fill(0);
    const ten = new Array(10).fill(0);
    for (let i = 0; i < count; i++) {
      nine[Math.min(8, Math.floor(aHeight[i] * 9))] += 1;
      ten[Math.min(9, Math.floor(aHeight[i] * 10))] += 1;
    }
    for (let k = 0; k < 8; k++) {
      assert.ok(nine[k] >= nine[k + 1], `${name}: 9 equal-height bands taper (${nine[k]} >= ${nine[k + 1]})`);
    }
    for (let k = 0; k < 9; k++) assert.ok(nine[k] > count * 0.05, `${name}: height band ${k} well populated`);
    for (let k = 0; k < 10; k++) assert.ok(ten[k] > count * 0.05, `${name}: decile ${k} populated (${ten[k]})`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Branch architecture, balance & 3D distribution
// ─────────────────────────────────────────────────────────────────────────────

test("bottom whorl carries a 14-fold radiating bough signature (not an isotropic cloud)", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    const m = ANALYSIS[name];
    const BINS = 56; // 4 angular bins per existing bough direction
    const hist = new Array(BINS).fill(0);
    let total = 0;
    for (let i = 0; i < field.count; i++) {
      if (field.aHeight[i] >= 0.14) continue; // bottom whorl only
      if (m.qs[i] < 0.15 || m.qs[i] >= 0.70) continue; // skip trunk dust and isolated tips
      const angle = Math.atan2(field.aTree[i * 3 + 2], field.aTree[i * 3]);
      const wrapped = ((angle % TAU) + TAU) % TAU;
      hist[Math.floor((wrapped / TAU) * BINS) % BINS] += 1;
      total += 1;
    }
    assert.ok(total > 400 && total > field.count * 0.04, `${name}: enough bottom-whorl samples (${total})`);
    const mean = total / BINS;
    const variance = hist.reduce((sum, v) => sum + (v - mean) ** 2, 0) / BINS;
    const cv = Math.sqrt(variance) / mean;
    assert.ok(cv > 0.30, `${name}: azimuthal clumping around 14 directions (CV ${cv.toFixed(2)})`);
    const h14 = dftAmplitude(hist, 14);
    const neighbours = [12, 13, 15, 16, 17].map((k) => dftAmplitude(hist, k));
    assert.ok(
      h14 > 2.0 * Math.max(...neighbours),
      `${name}: harmonic 14 (${h14.toFixed(2)}) dominates neighbours (${Math.max(...neighbours).toFixed(2)})`,
    );
    assert.ok(h14 > 1.5, `${name}: harmonic 14 is a strong periodic signal`);
  }
});

test("full azimuth coverage: every sector around the tree is populated, including the outer fringe", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    const m = ANALYSIS[name];
    const all = new Array(16).fill(0);
    const outer = new Array(16).fill(0);
    for (let i = 0; i < field.count; i++) {
      const angle = Math.atan2(field.aTree[i * 3 + 2], field.aTree[i * 3]);
      const wrapped = ((angle % TAU) + TAU) % TAU;
      const sector = Math.floor((wrapped / TAU) * 16) % 16;
      all[sector] += 1;
      if (m.qs[i] >= 0.5) outer[sector] += 1;
    }
    const allMean = field.count / 16;
    const outerTotal = outer.reduce((a, b) => a + b, 0);
    const outerMean = outerTotal / 16;
    for (let s = 0; s < 16; s++) {
      assert.ok(all[s] > allMean * 0.65, `${name}: all-particle sector ${s} populated (${all[s]})`);
      assert.ok(outer[s] > outerMean * 0.65, `${name}: outer sector ${s} populated (${outer[s]})`);
    }
    const sdAll = Math.sqrt(all.reduce((sum, v) => sum + (v - allMean) ** 2, 0) / 16);
    const sdOuter = Math.sqrt(outer.reduce((sum, v) => sum + (v - outerMean) ** 2, 0) / 16);
    assert.ok(sdAll / allMean < 0.15, `${name}: no single-sided tree facade (CV ${(sdAll / allMean).toFixed(3)})`);
    assert.ok(sdOuter / outerMean < 0.18, `${name}: outer tips wrap around (CV ${(sdOuter / outerMean).toFixed(3)})`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Colour, brightness gradient and jewellery restraint
// ─────────────────────────────────────────────────────────────────────────────

test("linear-light colour families: mostly pine, sparse ice rime, rarer candle-gold", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    const m = ANALYSIS[name];
    const n = field.count;
    assert.deepEqual(field.stats.colorFamilies, m.families);
    assert.equal(m.families.pine + m.families.frost + m.families.gold, n);

    const pineShare = m.families.pine / n;
    const frostShare = m.families.frost / n;
    const goldShare = m.families.gold / n;
    assert.ok(pineShare > 0.90 && pineShare < 0.95, `${name}: pine share ${pineShare}`);
    assert.ok(frostShare > 0.045 && frostShare < 0.075, `${name}: frost share ${frostShare}`);
    assert.ok(goldShare > 0.012 && goldShare < 0.032, `${name}: gold share ${goldShare}`);
    assert.ok(m.families.frost > m.families.gold, "ice rime is more common than candle gold");
    assert.ok(m.families.pine > 9 * (m.families.frost + m.families.gold), "accents stay a small minority");

    // Pine: green-dominant, low-to-mid linear luminance.
    assert.ok(m.fam.pine.meanLum > 0.145 && m.fam.pine.meanLum < 0.22, `${name}: pine mean luminance ${m.fam.pine.meanLum}`);
    assert.ok(m.fam.pine.meanSize > 0.38 && m.fam.pine.meanSize < 0.48);
    // Frost / gold are brighter, larger and farther out than the pine body.
    for (const accent of ["frost", "gold"]) {
      assert.ok(m.fam[accent].meanLum > 0.52, `${name}: ${accent} is luminous in linear light`);
      assert.ok(m.fam[accent].meanSize > m.fam.pine.meanSize + 0.12, `${name}: ${accent} dots are larger glints`);
      assert.ok(m.fam[accent].meanQ > m.fam.pine.meanQ + 0.03, `${name}: ${accent} sits farther out than pine`);
      assert.ok(m.fam[accent].meanSize > 0.55);
    }
    assert.ok(m.maxColor <= 1.08 && m.minColor >= 0);
    assert.ok(m.meanRgb[1] > m.meanRgb[0] * 2 && m.meanRgb[1] > m.meanRgb[2] * 1.5, "mean light is deeply green");
  }
});

test("value gradient: dark inner core, brighter outer fringe, no uniform highlight wash", () => {
  for (const name of QUALITY_NAMES) {
    const m = ANALYSIS[name];
    assert.ok(m.inner.mean < 0.16, `${name}: inner core mean luminance ${m.inner.mean}`);
    assert.ok(m.outer.mean > 0.22, `${name}: outer fringe mean luminance ${m.outer.mean}`);
    const contrast = m.outer.mean / m.inner.mean;
    assert.ok(contrast > 1.8, `${name}: fringe/core luminance contrast ${contrast.toFixed(2)}`);
    assert.ok(m.outer.n > m.inner.n * 2.2, "bright outer fringe contains more points than the dark core");

    const p05 = quantile(m.sortedLum, 0.05);
    const p50 = quantile(m.sortedLum, 0.50);
    const p95 = quantile(m.sortedLum, 0.95);
    const max = m.sortedLum[m.sortedLum.length - 1];
    assert.ok(p05 < 0.055, `${name}: p05=${p05}`);
    assert.ok(p50 > 0.11 && p50 < 0.25, `${name}: p50=${p50}`);
    assert.ok(p95 > 0.44 && p95 < 0.72, `${name}: p95=${p95}`);
    assert.ok(p95 / p50 > 2.2, `${name}: bright tips stand out from median body`);
    assert.ok(max > 0.75 && max <= 1.08, `${name}: white/gold glints peak below washout`);
    assert.ok(m.darkFraction > 0.10 && m.darkFraction < 0.23, `${name}: dark fraction ${m.darkFraction}`);
    assert.ok(m.brightFraction > 0.04 && m.brightFraction < 0.17, `${name}: bright fraction ${m.brightFraction}`);
  }
});

test("colour & size variety is real: hundreds of pine tones, graded sizes, non-trivial spread", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    const m = ANALYSIS[name];
    const { aColorA, aSize, count } = field;
    assert.ok(m.pineColors.size > 800, `${name}: distinct rounded pine linear colours (${m.pineColors.size})`);
    assert.ok(m.sizeSd > 0.06, `${name}: size standard deviation ${m.sizeSd}`);
    assert.ok(m.meanSize > 0.38 && m.meanSize < 0.52);
    const pineLums = [];
    for (let i = 0; i < count; i++) {
      if (familyOf(aColorA[i * 3], aColorA[i * 3 + 1], aColorA[i * 3 + 2]) === "pine") {
        pineLums.push(luminance(aColorA[i * 3], aColorA[i * 3 + 1], aColorA[i * 3 + 2]));
      }
    }
    pineLums.sort((a, b) => a - b);
    const p10 = quantile(pineLums, 0.10);
    const p90 = quantile(pineLums, 0.90);
    assert.ok(p90 / Math.max(p10, 1e-6) > 2.0, `${name}: pine value range p90/p10 = ${(p90 / p10).toFixed(2)}`);

    // Channels are independently varying (not a monochrome green veil).
    let rVar = 0;
    let gVar = 0;
    let bVar = 0;
    for (let i = 0; i < count; i++) {
      rVar += (aColorA[i * 3] - m.meanRgb[0]) ** 2;
      gVar += (aColorA[i * 3 + 1] - m.meanRgb[1]) ** 2;
      bVar += (aColorA[i * 3 + 2] - m.meanRgb[2]) ** 2;
    }
    assert.ok(rVar > 0 && gVar > 0 && bVar > 0);
    // Sizes are genuinely graded, not a two-value binary.
    const sizeHist = new Array(12).fill(0);
    for (let i = 0; i < count; i++) sizeHist[Math.min(11, Math.floor((aSize[i] - 0.3) / 0.05))] += 1;
    assert.ok(sizeHist.filter((v) => v > 0).length >= 7, `${name}: sizes span several 0.05 bands`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Stats, determinism, quality scaling and custom/edge trees
// ─────────────────────────────────────────────────────────────────────────────

test("stats agree with recomputation for every quality tier", () => {
  for (const name of QUALITY_NAMES) {
    const field = FIELDS[name];
    const { aTree, aColorA, aSize, aHeight, count, stats } = field;
    const m = ANALYSIS[name];
    assert.equal(stats.count, count);
    assert.equal(stats.quality, name);
    assert.equal(stats.seed, BOUGH_SPEC.seed);
    assert.equal(stats.tiers, 9);
    assert.equal(stats.branches, 14);
    assert.equal(stats.primaryBranches, 126);
    assert.equal(
      stats.spineCount + stats.pinnaCount + stats.forkCount + stats.fillCount + stats.crownCount,
      count,
    );
    assert.equal(stats.spineCount + stats.pinnaCount + stats.forkCount + stats.fillCount,
      stats.tierCounts.reduce((a, b) => a + b, 0));
    assert.equal(stats.pinnaTwigCount, 1644, `${name}: bough skeleton survives all quality budgets`);
    assert.equal(stats.forkTwigCount, stats.primaryBranches * 3, `${name}: all three terminal forks exist`);
    assert.equal(stats.crownShoots, 6);
    assert.ok(stats.pinnaTwigCount > stats.primaryBranches * 10, "multiple pinnate sprays per primary bough");
    assert.ok(stats.forkTwigCount === 378);
    assert.ok(stats.fillCount < count * 0.075, `${name}: under-fill stays restrained`);

    // Role shares follow the authored design.
    assert.ok(stats.spineCount / count > 0.10 && stats.spineCount / count < 0.16);
    assert.ok(stats.pinnaCount / count > 0.56 && stats.pinnaCount / count < 0.67);
    assert.ok(stats.forkCount / count > 0.16 && stats.forkCount / count < 0.22);
    assert.ok(stats.fillCount / count > 0.035 && stats.fillCount / count < 0.075);
    assert.ok(stats.crownCount / count > 0.01 && stats.crownCount / count < 0.02);

    assert.deepEqual(stats.colorFamilies, m.families);
    assert.ok(Math.abs(stats.meanLinearRGB[0] - m.meanRgb[0]) < 1e-6);
    assert.ok(Math.abs(stats.meanLinearRGB[1] - m.meanRgb[1]) < 1e-6);
    assert.ok(Math.abs(stats.meanLinearRGB[2] - m.meanRgb[2]) < 1e-6);
    assert.ok(Math.abs(stats.meanSize - m.meanSize) < 1e-5);
    assert.ok(Math.abs(stats.sizeMin - Math.min(...aSize)) < 1e-6);
    assert.ok(Math.abs(stats.sizeMax - Math.max(...aSize)) < 1e-6);
    assert.ok(Math.abs(stats.luminanceMean - m.lums.reduce((a, b) => a + b, 0) / count) < 1e-6);
    assert.ok(Math.abs(stats.luminanceP50 - quantile(m.sortedLum, 0.5)) < 1e-6);
    assert.ok(Math.abs(stats.luminanceP90 - quantile(m.sortedLum, 0.9)) < 1e-6);
    assert.ok(Math.abs(stats.luminanceP95 - quantile(m.sortedLum, 0.95)) < 1e-6);
    assert.ok(Math.abs(stats.luminanceMax - m.sortedLum[count - 1]) < 1e-6);
    assert.ok(stats.yClamped >= 0 && stats.yClamped < count * 0.01);
    assert.equal(stats.envelopeCapped, 0);
    assert.ok(stats.uMin >= 0 && stats.uMax <= 1);
    assert.ok(stats.uMin < 0.015 && stats.uMax > 0.985);
    for (let i = 0; i < count; i++) {
      assert.ok(Math.abs(aHeight[i] - clamp((aTree[i * 3 + 1] - TREE.base) / TREE.height, 0, 1.12)) < 2e-6);
    }
    for (const v of Object.values(stats)) {
      if (typeof v === "number") assert.ok(Number.isFinite(v));
    }
  }
});

test("determinism: identical seed/options reproduce every vector byte-for-byte; new seeds diverge", () => {
  const a = buildBoughField({ quality: "high" });
  const b = buildBoughField({ quality: "high" });
  assert.notEqual(a, b);
  assert.notEqual(a.aTree, b.aTree);
  for (const key of ["aTree", "aColorA", "aSize", "aRand", "aHeight"]) {
    assertSameArray(a[key], b[key], `high repeat.${key}`);
    assertSameArray(a[key], FIELDS.high[key], `high fixture.${key}`);
  }
  assert.deepEqual(a.stats, b.stats);
  assert.deepEqual(a.stats, FIELDS.high.stats);

  const tree = { base: -1, height: 8, radius: 3, tiers: 7, branches: 9 };
  const opts = { count: 4000, tree, seed: 12345 };
  const c = buildBoughField(opts);
  const d = buildBoughField(opts);
  for (const key of ["aTree", "aColorA", "aSize", "aRand", "aHeight"]) {
    assertSameArray(c[key], d[key], `custom repeat.${key}`);
  }
  assert.deepEqual(c.stats, d.stats);

  const e = buildBoughField({ ...opts, seed: 12346 });
  for (const key of ["aTree", "aColorA", "aSize", "aRand", "aHeight"]) {
    assertDifferentArray(c[key], e[key], `different seed.${key}`);
  }
  assert.equal(c.stats.seed, 12345);
  assert.equal(e.stats.seed, 12346);

  // Default seed equals explicit BOUGH_SPEC.seed; uint32 normalisation is stable.
  const implicit = buildBoughField({ count: 2000 });
  const explicit = buildBoughField({ count: 2000, seed: BOUGH_SPEC.seed });
  const wrapped = buildBoughField({ count: 2000, seed: BOUGH_SPEC.seed + 2 ** 32 });
  const zeroA = buildBoughField({ count: 2000, seed: 0 });
  const zeroB = buildBoughField({ count: 2000, seed: 0 });
  assertSameArray(implicit.aTree, explicit.aTree, "default seed explicit");
  assertSameArray(implicit.aColorA, wrapped.aColorA, "uint32 seed wrap");
  assertSameArray(zeroA.aTree, zeroB.aTree, "seed 0 deterministic");
  assertDifferentArray(zeroA.aTree, implicit.aTree, "seed 0 differs from default");
  assert.equal(zeroA.stats.seed, 0);
});

test("caller-owned options and tree objects are never mutated (works with frozen inputs)", () => {
  const tree = Object.freeze({ base: -2, height: 7, radius: 3, tiers: 6, branches: 10 });
  const options = Object.freeze({ count: 1800, seed: 77, tree });
  const before = JSON.stringify(options);
  const field = buildBoughField(options);
  assert.equal(JSON.stringify(options), before);
  assert.equal(JSON.stringify(tree), before.slice(before.indexOf('"tree":') + 7, -1));
  assert.equal(field.count, 1800);
  assert.equal(field.stats.tiers, 6);
  assert.equal(field.stats.branches, 10);
  assert.equal(field.stats.seed, 77);
  assert.equal(field.stats.tierCounts.reduce((a, b) => a + b, 0) + field.stats.crownCount, 1800);
});

test("quality scaling thickens every whorl while preserving the branch skeleton", () => {
  const low = FIELDS.low;
  const balanced = FIELDS.balanced;
  const high = FIELDS.high;
  assert.ok(high.count > balanced.count && balanced.count > low.count);
  for (let t = 0; t < 9; t++) {
    assert.ok(high.stats.tierCounts[t] > balanced.stats.tierCounts[t], `tier ${t}: high > balanced`);
    assert.ok(balanced.stats.tierCounts[t] > low.stats.tierCounts[t], `tier ${t}: balanced > low`);
  }
  assert.equal(high.stats.pinnaTwigCount, low.stats.pinnaTwigCount);
  assert.equal(high.stats.pinnaTwigCount, balanced.stats.pinnaTwigCount);
  assert.equal(high.stats.forkTwigCount, low.stats.forkTwigCount);
  assert.equal(high.stats.forkTwigCount, balanced.stats.forkTwigCount);
  const perTwigLow = low.stats.pinnaCount / low.stats.pinnaTwigCount;
  const perTwigBalanced = balanced.stats.pinnaCount / balanced.stats.pinnaTwigCount;
  const perTwigHigh = high.stats.pinnaCount / high.stats.pinnaTwigCount;
  assert.ok(perTwigLow > 2, `low density still feathers each spray (${perTwigLow})`);
  assert.ok(perTwigBalanced > 5, `balanced density feathers each spray (${perTwigBalanced})`);
  assert.ok(perTwigHigh > 10, `high density feathers each spray (${perTwigHigh})`);
  assert.ok(perTwigHigh > perTwigBalanced && perTwigBalanced > perTwigLow);
  for (const [name, field] of Object.entries({ low, balanced, high })) {
    assert.ok(field.stats.spineCount > 0 && field.stats.pinnaCount > 0);
    assert.ok(field.stats.forkCount > 0 && field.stats.fillCount > 0 && field.stats.crownCount > 0);
    for (let t = 0; t < 9; t++) assert.ok(field.stats.tierCounts[t] > 0, `${name}: tier ${t} exists`);
  }
});

test("custom tree dimensions: base/height/radius/tiers/branches all reshape the bounded field", () => {
  const tree = { base: -2, height: 7, radius: 3, tiers: 6, branches: 10 };
  const snapshot = JSON.stringify(tree);
  const field = buildBoughField({ count: 5000, tree, seed: 7 });
  assert.equal(JSON.stringify(tree), snapshot);
  const { aTree, aColorA, aSize, aHeight, stats, count } = field;
  assert.equal(count, 5000);
  assert.equal(stats.tiers, 6);
  assert.equal(stats.branches, 10);
  assert.equal(stats.primaryBranches, 60);
  assert.equal(stats.tierCounts.length, 6);
  assert.equal(stats.crownCount, Math.round(5000 * BOUGH_SPEC.crownShare));
  assert.equal(stats.forkTwigCount, 180);
  assert.ok(stats.pinnaTwigCount > 300);
  assert.equal(stats.tierCounts.reduce((a, b) => a + b, 0) + stats.crownCount, 5000);
  for (let t = 0; t < 6; t++) {
    assert.ok(stats.tierCounts[t] > 0, `custom tier ${t} populated`);
    if (t > 0) assert.ok(stats.tierCounts[t - 1] >= stats.tierCounts[t], "custom tiers taper upward");
  }
  assert.equal(stats.crownCount, 75);
  const boughTotal = count - stats.crownCount;
  assert.equal(stats.spineCount + stats.pinnaCount + stats.forkCount + stats.fillCount, boughTotal);
  assert.ok(stats.spineCount / boughTotal > 0.10 && stats.spineCount / boughTotal < 0.16);
  assert.ok(stats.pinnaCount / boughTotal > 0.56 && stats.pinnaCount / boughTotal < 0.67);
  assert.ok(stats.forkCount / boughTotal > 0.16 && stats.forkCount / boughTotal < 0.22);
  assert.ok(stats.fillCount / boughTotal > 0.035 && stats.fillCount / boughTotal < 0.08);
  let minY = Infinity;
  let maxY = -Infinity;
  let maxRho = 0;
  let maxRatio = 0;
  for (let i = 0; i < count; i++) {
    for (const v of [
      aTree[i * 3], aTree[i * 3 + 1], aTree[i * 3 + 2],
      aColorA[i * 3], aColorA[i * 3 + 1], aColorA[i * 3 + 2],
      aSize[i], aHeight[i],
    ]) assert.ok(Number.isFinite(v));
    const x = aTree[i * 3];
    const y = aTree[i * 3 + 1];
    const z = aTree[i * 3 + 2];
    const u = clamp((y - tree.base) / tree.height, 0, 1);
    const env = boughEnvelopeRadius(u, tree);
    const rho = Math.hypot(x, z);
    assert.ok(rho <= env * 1.02 + 2e-4, "custom envelope respected");
    assert.ok(y >= tree.base && y <= tree.base + tree.height);
    assert.ok(Math.abs(aHeight[i] - clamp((y - tree.base) / tree.height, 0, 1.12)) < 2e-5);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    maxRho = Math.max(maxRho, rho);
    maxRatio = Math.max(maxRatio, env > 1e-10 ? rho / env : 0);
  }
  assert.ok(minY >= -2 && minY < -2 + 7 * 0.03);
  assert.ok(maxY <= 5 && maxY > 4.9);
  assert.ok(maxRho > 2.3 && maxRho <= 3 * 1.02);
  assert.ok(maxRatio <= 1.02001);
  assert.ok(stats.envelopeRatioMax <= 1.02001);
  assert.equal(stats.envelopeCapped, 0);
  assert.ok(stats.uMax > 0.985 && stats.uMin < 0.04);
});

test("edge shapes (1 tier / 18 tiers), tiny counts and dense custom branches remain safe", () => {
  // Single tier, short and wide: every structural role must still appear.
  const oneTree = { base: 1, height: 4, radius: 2, tiers: 1, branches: 4 };
  const one = buildBoughField({ count: 700, tree: oneTree, seed: 1 });
  assert.equal(one.count, 700);
  assert.equal(one.stats.tierCounts.length, 1);
  assert.equal(one.stats.tierCounts[0] + one.stats.crownCount, 700);
  assert.equal(one.stats.crownCount, 11);
  assert.equal(one.stats.forkTwigCount, 12);
  assert.ok(one.stats.pinnaTwigCount > 0 && one.stats.pinnaCount > 0);
  assert.ok(one.stats.spineCount > 0 && one.stats.forkCount > 0 && one.stats.fillCount > 0);
  for (let i = 0; i < one.count; i++) {
    const x = one.aTree[i * 3];
    const y = one.aTree[i * 3 + 1];
    const z = one.aTree[i * 3 + 2];
    const u = clamp((y - oneTree.base) / oneTree.height, 0, 1);
    assert.ok(y >= 1 && y <= 5);
    assert.ok(Math.hypot(x, z) <= boughEnvelopeRadius(u, oneTree) * 1.02 + 2e-4);
    assert.ok(Number.isFinite(one.aColorA[i * 3] + one.aSize[i] + one.aRand[i] + one.aHeight[i]));
  }
  assert.ok(one.stats.envelopeRatioMax <= 1.02001);
  assert.ok(one.stats.yMax > 4.8);

  // Dense tiers shrink quickly: envelope saturation must stay a tiny minority.
  const denseTree = { base: 0, height: 10, radius: 2, tiers: 18, branches: 5 };
  const dense = buildBoughField({ count: 2500, tree: denseTree, seed: 99 });
  assert.equal(dense.count, 2500);
  assert.equal(dense.stats.tierCounts.length, 18);
  assert.equal(dense.stats.primaryBranches, 90);
  assert.equal(dense.stats.tierCounts.reduce((a, b) => a + b, 0) + dense.stats.crownCount, 2500);
  for (let t = 0; t < 18; t++) assert.ok(dense.stats.tierCounts[t] > 0, `dense tier ${t} populated`);
  assert.ok(dense.stats.envelopeCapped / dense.count < 0.05);
  assert.ok(dense.stats.envelopeRatioMax <= 1.02001);
  for (let i = 0; i < dense.count; i++) {
    const y = dense.aTree[i * 3 + 1];
    const u = clamp(y / denseTree.height, 0, 1);
    const rho = Math.hypot(dense.aTree[i * 3], dense.aTree[i * 3 + 2]);
    assert.ok(y >= 0 && y <= 10);
    assert.ok(rho <= boughEnvelopeRadius(u, denseTree) * 1.02 + 2e-4);
    for (const v of [dense.aColorA[i * 3], dense.aColorA[i * 3 + 1], dense.aColorA[i * 3 + 2], dense.aSize[i], dense.aRand[i], dense.aHeight[i]]) {
      assert.ok(Number.isFinite(v));
    }
  }

  // A miniature tree scales its twig floors with radius instead of clipping
  // a full-size spray onto a 10 cm cone.
  const miniTree = { base: 0, height: 1, radius: 0.1, tiers: 1, branches: 1 };
  const mini = buildBoughField({ count: 600, tree: miniTree, seed: 3 });
  assert.equal(mini.count, 600);
  assert.equal(mini.stats.tierCounts.length, 1);
  assert.equal(mini.stats.tierCounts[0] + mini.stats.crownCount, 600);
  assert.ok(mini.stats.envelopeCapped / mini.count < 0.1);
  assert.ok(mini.stats.envelopeRatioMax <= 1.02001);
  for (let i = 0; i < mini.count; i++) {
    const y = mini.aTree[i * 3 + 1];
    const u = clamp(y / miniTree.height, 0, 1);
    const rho = Math.hypot(mini.aTree[i * 3], mini.aTree[i * 3 + 2]);
    assert.ok(y >= 0 && y <= 1);
    assert.ok(rho <= boughEnvelopeRadius(u, miniTree) * 1.02 + 2e-4);
    for (const v of [mini.aTree[i * 3], mini.aTree[i * 3 + 2], mini.aColorA[i * 3], mini.aColorA[i * 3 + 1], mini.aColorA[i * 3 + 2], mini.aSize[i], mini.aRand[i], mini.aHeight[i]]) {
      assert.ok(Number.isFinite(v));
    }
  }

  // Arbitrary tiny explicit counts never produce NaN/Infinity or wrong lengths.
  for (const n of [1, 2, 3, 5, 19, 20, 126, 127]) {
    const f = buildBoughField({ count: n, seed: 5 });
    assert.equal(f.count, n);
    assert.equal(f.aTree.length, n * 3);
    assert.equal(f.aColorA.length, n * 3);
    assert.equal(f.aSize.length, n);
    assert.equal(f.aRand.length, n);
    assert.equal(f.aHeight.length, n);
    assert.equal(f.stats.spineCount + f.stats.pinnaCount + f.stats.forkCount + f.stats.fillCount + f.stats.crownCount, n);
    assert.equal(f.stats.tierCounts.reduce((a, b) => a + b, 0) + f.stats.crownCount, n);
    for (const arr of [f.aTree, f.aColorA, f.aSize, f.aRand, f.aHeight]) {
      for (const v of arr) assert.ok(Number.isFinite(v), `count=${n}: finite values`);
    }
    for (const v of f.aSize) assert.ok(v >= 0.30 && v <= 1.20);
    for (const v of f.aRand) assert.ok(v >= 0 && v < 1);
    for (let i = 0; i < f.aColorA.length; i++) assert.ok(f.aColorA[i] >= 0);
  }
});
