// Unit tests for js/gift-ribbon.js — pure math, generated geometry, the factory contract,
// zero-allocation update, quality switching and idempotent disposal.
// No Three.js, DOM or GPU is required: a small mock THREE mirrors the handful of r170
// classes the factory touches (Group / Mesh / BufferGeometry / BufferAttribute /
// ShaderMaterial / Color) and counts every constructor call.
import test from "node:test";
import assert from "node:assert/strict";

import {
  RIBBON_QUALITY,
  RIBBON_SPEC,
  RIBBON_TIMELINE,
  RIBBON_FACING,
  RIBBON_PALETTE,
  ribbonIntroGrow,
  ribbonIntroGlow,
  ribbonBreakAmount,
  ribbonHeightFraction,
  ribbonAngle,
  ribbonTwist,
  ribbonHalfWidth,
  ribbonRadialOffset,
  ribbonConeRadiusAt,
  ribbonCenterRadiusAt,
  ribbonPointAt,
  ribbonRadialVisibility,
  ribbonFaceAlpha,
  createGiftRibbon,
} from "../js/gift-ribbon.js";

const TREE = { base: -5, height: 11.2, radius: 4.28 };
const CAMERA_APP = [0, 2.3, 26.4];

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
  class BufferAttribute {
    constructor(array, itemSize) {
      track("BufferAttribute");
      this.array = array;
      this.itemSize = itemSize;
      this.count = array.length / itemSize;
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
      for (const c of this.children) c.parent = null;
      this.children.length = 0;
      return this;
    }
  }
  const THREE = {
    Color, BufferAttribute, BufferGeometry, ShaderMaterial, Mesh, Group,
    DoubleSide: 2, FrontSide: 0, NormalBlending: 1, AdditiveBlending: 2,
  };
  return { THREE, stats };
}

function cross(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

function attrVec(attr, i) {
  return [attr.array[i * 3], attr.array[i * 3 + 1], attr.array[i * 3 + 2]];
}

// ─────────────────────────────────────────────────────────────
// 1. Constants & pure math
// ─────────────────────────────────────────────────────────────

test("quality tiers are 520 / 360 / 220 segments", () => {
  assert.equal(RIBBON_QUALITY.high, 520);
  assert.equal(RIBBON_QUALITY.balanced, 360);
  assert.equal(RIBBON_QUALITY.low, 220);
});

test("spec: 3.4 turns, cone exp .94, +.18 clearance, widths .20→.30, palette hexes", () => {
  assert.ok(RIBBON_SPEC.turns >= 3.2 && RIBBON_SPEC.turns <= 3.6);
  assert.equal(RIBBON_SPEC.turns, 3.4);
  assert.equal(RIBBON_SPEC.coneExp, 0.94);
  assert.equal(RIBBON_SPEC.clearance, 0.18);
  assert.equal(RIBBON_SPEC.top, 0.86);
  assert.equal(RIBBON_SPEC.bottom, 0.09);
  assert.equal(RIBBON_SPEC.widthTop, 0.20);
  assert.equal(RIBBON_SPEC.widthBottom, 0.30);
  assert.equal(RIBBON_PALETTE.gold, "#FFDA9B");
  assert.equal(RIBBON_PALETTE.champagne, "#FFEBC5");
  assert.equal(RIBBON_PALETTE.amber, "#E9B56D");
  assert.equal(RIBBON_PALETTE.berry, "#C94C64");
  assert.equal(RIBBON_PALETTE.frost, "#9BD9F0");
});

test("timeline: intro silent until .15, fully grown at .92, glow gone by .95 (<1); mix gone at .36", () => {
  const T = RIBBON_TIMELINE;
  assert.equal(T.introStart, 0.15);
  assert.ok(T.introFull < 1 && T.introGlowEnd < 1 && T.mixEnd <= 0.36);
  for (let i = 0; i <= 15; i++) {
    const x = i / 100;
    assert.equal(ribbonIntroGrow(x), 0, `grow(${x}) must be 0 at/below .15`);
    assert.equal(ribbonIntroGlow(x), 0, `glow(${x}) must be 0 at/below .15`);
  }
  assert.equal(ribbonIntroGrow(0.15), 0);
  assert.equal(ribbonIntroGrow(0), 0);
  assert.ok(ribbonIntroGrow(0.1501) > 0, "growth must start just after .15");
  assert.equal(ribbonIntroGrow(0.92), 1);
  assert.equal(ribbonIntroGrow(1), 1);
  assert.equal(ribbonIntroGlow(0.3), 1);
  assert.equal(ribbonIntroGlow(0.95), 0);
  assert.equal(ribbonIntroGlow(1), 0);

  let prevGrow = -1;
  let prevGlow = -1;
  for (let i = 0; i <= 1000; i++) {
    const x = i / 1000;
    const g = ribbonIntroGrow(x);
    assert.ok(g >= prevGrow - 1e-12, "grow is monotone");
    assert.ok(g >= 0 && g <= 1);
    prevGrow = g;
    if (x <= 0.5) {
      const w = ribbonIntroGlow(x);
      assert.ok(w >= prevGlow - 1e-12, "glow rises before .5");
      prevGlow = w;
    }
  }

  assert.equal(ribbonBreakAmount(0), 0);
  assert.equal(ribbonBreakAmount(0.36), 1);
  assert.equal(ribbonBreakAmount(0.6), 1);
  let prev = -1;
  for (let i = 0; i <= 100; i++) {
    const m = i / 100;
    const b = ribbonBreakAmount(m);
    assert.ok(b >= prev - 1e-12);
    assert.ok(b >= 0 && b <= 1);
    prev = b;
  }
  assert.ok(ribbonBreakAmount(0.18) > 0.3 && ribbonBreakAmount(0.18) < 0.7);
});

test("path: y spans base+H*.86 → base+H*.09; radius = cone(y) + .18 ± breathing; 3.4 turns", () => {
  const p = [0, 0, 0];
  let prevAngle = ribbonAngle(0);
  let turns = 0;
  let prevOffset = Infinity;
  for (let i = 0; i <= 1100; i++) {
    const u = i / 1100;
    ribbonPointAt(u, TREE, p);
    const yC = TREE.base + TREE.height * ribbonHeightFraction(u);
    const v = ribbonHeightFraction(u);
    assert.ok(Math.abs(p[1] - yC) < 1e-9, "y follows the linear .86→.09 ramp");
    const rr = Math.hypot(p[0], p[2]);
    const cone = ribbonConeRadiusAt(v, TREE);
    const offset = rr - cone;
    assert.ok(offset >= 0.15 && offset <= 0.21, `clearance ${offset} stays around .18`);
    assert.ok(Math.abs(offset - ribbonRadialOffset(u)) < 1e-9);
    const ang = ribbonAngle(u);
    turns += (ang - prevAngle) / (Math.PI * 2);
    prevAngle = ang;
    if (i > 0) {
      // the cone clearance never collapses going down
      assert.ok(offset > 0.14);
      prevOffset = offset;
    }
  }
  assert.ok(Math.abs(turns - 3.4) < 1e-6, `turns=${turns}`);
  assert.ok(prevOffset < 0.21);

  ribbonPointAt(0, TREE, p);
  assert.ok(Math.abs(p[1] - (TREE.base + TREE.height * 0.86)) < 1e-9);
  assert.ok(Math.abs(p[1] - 4.632) < 1e-3);
  ribbonPointAt(1, TREE, p);
  assert.ok(Math.abs(p[1] - (TREE.base + TREE.height * 0.09)) < 1e-9);
  assert.ok(Math.abs(p[1] - -3.992) < 1e-3);
  assert.ok(Math.hypot(p[0], p[2]) > 4.0, "skirt end stays well outside the tree core");

  // wide skirt is many times farther from the axis than the narrow crown
  assert.ok(ribbonCenterRadiusAt(1, TREE) > 4 * ribbonCenterRadiusAt(0, TREE));
});

test("band width tapers .20 → .30 (half .10 → .15) and stays inside the .18–.30 band", () => {
  assert.ok(Math.abs(ribbonHalfWidth(0) * 2 - 0.20) < 1e-12);
  assert.ok(Math.abs(ribbonHalfWidth(1) * 2 - 0.30) < 1e-12);
  let prev = 0;
  for (let i = 0; i <= 200; i++) {
    const w = ribbonHalfWidth(i / 200) * 2;
    assert.ok(w >= 0.18 && w <= 0.30);
    assert.ok(w >= prev - 1e-12);
    prev = w;
  }
  // gentle twist stays well under a right angle (the front face never flips)
  for (let i = 0; i <= 200; i++) {
    const tw = ribbonTwist(i / 200);
    assert.ok(Math.abs(tw) < 0.5, `twist ${tw} is gentle`);
  }
});

test("facing: radial fade 0 on the tree back, 1 on the front; back faces always 0", () => {
  assert.equal(ribbonRadialVisibility(-1), 0);
  assert.equal(ribbonRadialVisibility(RIBBON_FACING.radialLo), 0);
  assert.equal(ribbonRadialVisibility(RIBBON_FACING.radialHi), 1);
  assert.equal(ribbonRadialVisibility(1), 1);
  assert.ok(ribbonRadialVisibility(0) > 0 && ribbonRadialVisibility(0) < 1, "grazing is a smooth fade");
  let prev = -1;
  for (let i = -100; i <= 100; i++) {
    const v = ribbonRadialVisibility(i / 100);
    assert.ok(v >= prev - 1e-12);
    prev = v;
  }
  assert.equal(ribbonFaceAlpha(-1, 1, true), 0);
  assert.equal(ribbonFaceAlpha(1, 1, true), 1);
  assert.equal(ribbonFaceAlpha(1, 1, false), 0, "DoubleSide back face contributes no alpha");
  assert.equal(ribbonFaceAlpha(1, -1, true), 0, "surface turned away is hidden");
  assert.equal(ribbonFaceAlpha(0.5, 0.5, true), ribbonRadialVisibility(0.5));
  for (let i = 0; i <= 50; i++) {
    const x = i / 50;
    const a = ribbonFaceAlpha(x, 1, true);
    assert.ok(a >= 0 && a <= 1);
  }
});

// ─────────────────────────────────────────────────────────────
// 2. Generated geometry (built through the mock; same code path as real THREE)
// ─────────────────────────────────────────────────────────────

test("high geometry: 521×5 vertices, 4160 triangles, all vertices outside the cone, outward CCW winding", () => {
  const { THREE } = makeMockTHREE();
  const api = createGiftRibbon({ THREE, tree: TREE, quality: "high", seed: 20261225 });
  const mesh = api.group.children[0];
  assert.equal(mesh.name, "GiftRibbonSatin");
  const g = mesh.geometry;
  const pos = g.attributes.position.array;
  const nrm = g.attributes.aN;
  const radial = g.attributes.aRadial;
  const aU = g.attributes.aU.array;
  const aV = g.attributes.aV.array;
  const aArc = g.attributes.aArc.array;
  const aHalf = g.attributes.aHalf.array;
  const idx = g.index.array;
  const rows = 5;
  assert.equal(RIBBON_SPEC.rows, rows);
  assert.equal(pos.length / 3, (520 + 1) * rows);
  assert.equal(idx.length / 3, 520 * (rows - 1) * 2);
  assert.ok(g.attributes.aTan && g.attributes.aBin && g.attributes.aArc && g.attributes.aHalf);

  let minClear = Infinity;
  let minRadius = Infinity;
  let minNormDot = Infinity;
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const rr = Math.hypot(x, z);
    const cone = ribbonConeRadiusAt(ribbonHeightFraction(aU[i]), TREE);
    minClear = Math.min(minClear, rr - cone);
    minRadius = Math.min(minRadius, rr);
    assert.ok(y >= TREE.base + TREE.height * 0.09 - 0.2 && y <= TREE.base + TREE.height * 0.86 + 0.2);
    const nl = Math.hypot(nrm.array[i * 3], nrm.array[i * 3 + 1], nrm.array[i * 3 + 2]);
    assert.ok(Math.abs(nl - 1) < 1e-4, "normals are unit length");
    minNormDot = Math.min(minNormDot, nrm.array[i * 3] * radial.array[i * 3] + nrm.array[i * 3 + 2] * radial.array[i * 3 + 2]);
    // horizontal radial attribute
    assert.ok(Math.abs(Math.hypot(radial.array[i * 3], radial.array[i * 3 + 2]) - 1) < 1e-5);
    assert.ok(Math.abs(radial.array[i * 3 + 1]) < 1e-9);
  }
  // every vertex sits outside the branch cone; nothing goes near the trunk / centre
  assert.ok(minClear > 0.10, `min clearance above cone ${minClear}`);
  assert.ok(minRadius > 0.8, `min axis radius ${minRadius}`);

  // winding: triangle normal (CCW) must point outward (radial) and agree with the arena normals
  let worstRadial = Infinity;
  let worstNormal = Infinity;
  for (let t = 0; t < idx.length; t += 3) {
    const ia = idx[t], ib = idx[t + 1], ic = idx[t + 2];
    const tn = cross(attrVec(g.attributes.position, ia), attrVec(g.attributes.position, ib), attrVec(g.attributes.position, ic));
    const tl = Math.hypot(tn[0], tn[1], tn[2]);
    assert.ok(tl > 1e-8, "no degenerate triangles");
    const ra = attrVec(g.attributes.aRadial, ia);
    const rb = attrVec(g.attributes.aRadial, ib);
    const rc = attrVec(g.attributes.aRadial, ic);
    const rx = ra[0] + rb[0] + rc[0], rz = ra[2] + rb[2] + rc[2];
    worstRadial = Math.min(worstRadial, (tn[0] * rx + tn[2] * rz) / tl);
    const na = attrVec(g.attributes.aN, ia);
    const nb = attrVec(g.attributes.aN, ib);
    const nc = attrVec(g.attributes.aN, ic);
    const nx = na[0] + nb[0] + nc[0], ny = na[1] + nb[1] + nc[1], nz = na[2] + nb[2] + nc[2];
    worstNormal = Math.min(worstNormal, (tn[0] * nx + tn[1] * ny + tn[2] * nz) / tl / Math.hypot(nx, ny, nz));
  }
  assert.ok(worstRadial > 0.5, `all triangles face outward along the radial (worst ${worstRadial})`);
  assert.ok(worstNormal > 0.9, `triangle winding agrees with vertex normals (worst ${worstNormal})`);

  // widths at the ends measured from the actual edge vertices
  const edge0 = attrVec(g.attributes.position, 0);
  const edge1 = attrVec(g.attributes.position, 4);
  const w0 = Math.hypot(edge1[0] - edge0[0], edge1[1] - edge0[1], edge1[2] - edge0[2]);
  const lastBase = 520 * rows;
  const e20 = attrVec(g.attributes.position, lastBase);
  const e21 = attrVec(g.attributes.position, lastBase + 4);
  const w1 = Math.hypot(e21[0] - e20[0], e21[1] - e20[1], e21[2] - e20[2]);
  assert.ok(Math.abs(w0 - 0.20) < 0.01, `top width ${w0}`);
  assert.ok(Math.abs(w1 - 0.30) < 0.01, `bottom width ${w1}`);
  assert.ok(Number(aHalf[0].toFixed(3)) === 0.1 && Number(aHalf[aHalf.length - 1].toFixed(3)) === 0.15);
  // crown and hem heights: the centre row sits on the centreline up to the dome/twist bulge (< .03)
  assert.ok(Math.abs(attrVec(g.attributes.position, 2)[1] - (TREE.base + TREE.height * 0.86)) < 0.03);
  assert.ok(Math.abs(attrVec(g.attributes.position, lastBase + 2)[1] - (TREE.base + TREE.height * 0.09)) < 0.03);
  // and the cell straddles the exact crown height (edges ± ~.1 around it)
  assert.ok(Math.abs(attrVec(g.attributes.position, 0)[1] - (TREE.base + TREE.height * 0.86)) < 0.12);
  assert.ok(Math.abs(attrVec(g.attributes.position, 4)[1] - (TREE.base + TREE.height * 0.86)) < 0.12);
  // arc length attribute is monotone and spans the whole ribbon
  for (let i = 1; i < aArc.length; i++) assert.ok(aArc[i] >= aArc[i - 1] - 1e-9);
  assert.ok(aArc[aArc.length - 1] > 50 && aArc[aArc.length - 1] < 60);
  assert.equal(aArc[0], 0);
  assert.ok(Math.min(...Array.from({ length: 521 }, (_, i) => aV[i * rows])) === -1);
  // the centre row of vertices sits exactly at base+H*.86 / .09 (u endpoints)
  assert.ok(minNormDot > 0.4);
});

test("camera occlusion on real geometry: back-half triangles get alpha 0, front-half visible, reversing camera hides them", () => {
  const { THREE } = makeMockTHREE();
  const api = createGiftRibbon({ THREE, tree: TREE, quality: "balanced" });
  const g = api.group.children[0].geometry;
  const pos = g.attributes.position;
  const radial = g.attributes.aRadial;
  const nrm = g.attributes.aN;
  const vCount = pos.count;

  function toCam(cam, i) {
    const p = attrVec(pos, i);
    const dx = cam[0] - p[0], dy = cam[1] - p[1], dz = cam[2] - p[2];
    const l = Math.hypot(dx, dy, dz);
    const rx = attrVec(radial, i);
    const nx = attrVec(nrm, i);
    return {
      radial: (rx[0] * dx + rx[1] * dy + rx[2] * dz) / l,
      surface: (nx[0] * dx + nx[1] * dy + nx[2] * dz) / l,
    };
  }

  let hidden = 0, visible = 0, partial = 0;
  for (let i = 0; i < vCount; i++) {
    const f = toCam(CAMERA_APP, i);
    const a = ribbonFaceAlpha(f.radial, f.surface, true);
    if (a <= 1e-6) hidden++;
    else if (a >= 1 - 1e-6) visible++;
    else partial++;
    if (f.radial <= RIBBON_FACING.radialLo) assert.equal(a, 0, "back of tree must be alpha 0");
  }
  assert.ok(hidden > vCount * 0.3, `hidden vertices ${hidden}/${vCount}`);
  assert.ok(visible > vCount * 0.3, `visible vertices ${visible}/${vCount}`);
  assert.ok(partial > 50, `there is a soft radial fade band (${partial} vertices)`);

  // Swing the camera 180° around the tree: vertices that were fully visible must be gone.
  const camBack = [0, 2.3, -26.4];
  let flipped = 0, checked = 0;
  for (let i = 0; i < vCount; i++) {
    const f = toCam(CAMERA_APP, i);
    if (ribbonRadialVisibility(f.radial) >= 1) {
      checked++;
      const b = toCam(camBack, i);
      if (ribbonFaceAlpha(b.radial, 1, true) <= 1e-6) flipped++;
    }
  }
  assert.ok(checked > 100);
  assert.ok(flipped > checked * 0.8, `camera behind hides the other half (${flipped}/${checked})`);
});

// ─────────────────────────────────────────────────────────────
// 3. Factory contract
// ─────────────────────────────────────────────────────────────

test("factory requires THREE and exposes the documented interface", () => {
  assert.throws(() => createGiftRibbon(), /THREE/);
  assert.throws(() => createGiftRibbon({ THREE: {} }), /THREE/);
  const { THREE } = makeMockTHREE();
  const api = createGiftRibbon({ THREE, tree: TREE });
  assert.ok(api.group && typeof api.update === "function");
  assert.equal(typeof api.setQuality, "function");
  assert.equal(typeof api.dispose, "function");
  assert.equal(api.quality, "high");
  assert.deepEqual(api.counts, { segments: 520, dust: 620, rows: 5 });
  assert.equal(api.timeline, RIBBON_TIMELINE);
  assert.equal(api.group.name, "GiftRibbon");
  assert.equal(api.group.visible, true);
  assert.equal(api.group.children.length, 2);
  assert.equal(api.update.length, 2);
});

test("materials: ribbon = NormalBlending/transparent/depthTest/no depthWrite/DoubleSide; dust = Additive; render orders", () => {
  const { THREE } = makeMockTHREE();
  const api = createGiftRibbon({ THREE });
  const satin = api.group.children[0];
  const dust = api.group.children[1];
  assert.equal(satin.name, "GiftRibbonSatin");
  assert.equal(dust.name, "GiftRibbonDust");
  const m = satin.material;
  assert.equal(m.transparent, true);
  assert.equal(m.depthTest, true);
  assert.equal(m.depthWrite, false);
  assert.equal(m.side, THREE.DoubleSide);
  assert.equal(m.blending, THREE.NormalBlending);
  assert.equal(dust.material.transparent, true);
  assert.equal(dust.material.depthTest, true);
  assert.equal(dust.material.depthWrite, false);
  assert.equal(dust.material.side, THREE.DoubleSide);
  assert.equal(dust.material.blending, THREE.AdditiveBlending);
  assert.equal(satin.frustumCulled, false);
  assert.equal(dust.frustumCulled, false);
  assert.ok(satin.renderOrder < dust.renderOrder, "satin draws beneath its dust");
  assert.ok(dust.renderOrder < 7, "both draw before the entrance light layers (7–15)");
  assert.ok(satin.renderOrder > 0, "both draw after opaque ornaments / gift boxes (order 0)");

  // shader sanity: radial facing + front-face rule + the required look features are in the GLSL
  assert.match(m.vertexShader, /aRadial/);
  assert.match(m.fragmentShader, /gl_FrontFacing/);
  assert.match(m.fragmentShader, /radialVis/);
  assert.match(m.fragmentShader, /sdSnow/);
  assert.match(m.fragmentShader, /uErode/);
  assert.match(m.fragmentShader, /uDim/);
  assert.match(m.fragmentShader, /uGlow/);
  assert.match(dust.material.vertexShader, /uErode/);
  assert.match(dust.material.vertexShader, /uGlow/);

  // all uniforms exist with finite initial values
  for (const [k, u] of Object.entries(m.uniforms)) {
    if (typeof u.value === "number") assert.ok(Number.isFinite(u.value), `${k} finite`);
  }
  assert.equal(m.uniforms.uGrow.value, 1);
  assert.equal(m.uniforms.uGlow.value, 0);
  assert.equal(m.uniforms.uErode.value, 0);
  assert.equal(m.uniforms.uDim.value, 1);
  assert.equal(m.uniforms.uTime.value, 0);
  assert.equal(m.uniforms.uBeat.value, 0);
  const hex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
  assert.equal(hex(m.uniforms.uGold.value), RIBBON_PALETTE.gold);
  assert.equal(hex(m.uniforms.uBerry.value), RIBBON_PALETTE.berry);
  assert.equal(hex(m.uniforms.uFrost.value), RIBBON_PALETTE.frost);
});

test("defaults: tree falls back to base -5 / height 11.2 / radius 4.28; custom tree is honoured", () => {
  const { THREE } = makeMockTHREE();
  const a = createGiftRibbon({ THREE });
  const ga = a.group.children[0].geometry;
  const pa = ga.attributes.position;
  const top = attrVec(pa, 2);
  assert.ok(Math.abs(top[1] - 4.632) < 0.03);
  const ra = Math.hypot(top[0], top[2]);
  // centre-row vertex = centreline + dome bulge (≤ dome·halfWidth ≈ .022)
  assert.ok(Math.abs(ra - (4.28 * Math.pow(0.14, 0.94) + ribbonRadialOffset(0))) < 0.04);

  const custom = { base: 0, height: 10, radius: 3 };
  const b = createGiftRibbon({ THREE, tree: custom, quality: "low" });
  const gb = b.group.children[0].geometry;
  const pb = gb.attributes.position;
  const tb = attrVec(pb, 2);
  assert.ok(Math.abs(tb[1] - 8.6) < 0.03);
  assert.ok(Math.abs(Math.hypot(tb[0], tb[2]) - (3 * Math.pow(0.14, 0.94) + ribbonRadialOffset(0))) < 0.04);
  // custom tree object is not mutated
  assert.deepEqual(custom, { base: 0, height: 10, radius: 3 });
  // low tier segment count
  assert.equal(gb.index.count / 3, 220 * 4 * 2);
  assert.equal(b.group.children[1].geometry.index.count / 3, 280 * 2);
});

test("setQuality swaps pre-built geometry tiers and arc uniform, no allocations", () => {
  const { THREE, stats } = makeMockTHREE();
  const api = createGiftRibbon({ THREE, quality: "high" });
  const satin = api.group.children[0];
  const dust = api.group.children[1];
  const createdAfterBuild = stats.created;
  const geoHigh = satin.geometry;
  const dustHigh = dust.geometry;
  const uArc = satin.material.uniforms.uArcLen;

  assert.equal(api.setQuality("low"), "low");
  assert.equal(api.quality, "low");
  assert.notEqual(satin.geometry, geoHigh);
  assert.notEqual(dust.geometry, dustHigh);
  assert.equal(satin.geometry.index.count / 3, 220 * 4 * 2);
  assert.equal(dust.geometry.index.count / 3, 280 * 2);
  assert.deepEqual(api.counts, { segments: 220, dust: 280, rows: 5 });
  assert.ok(Number.isFinite(uArc.value) && uArc.value > 50);
  assert.equal(dust.material.uniforms.uArcLen, uArc);

  assert.equal(api.setQuality("balanced"), "balanced");
  assert.equal(satin.geometry.index.count / 3, 360 * 4 * 2);
  assert.equal(dust.geometry.index.count / 3, 440 * 2);
  assert.equal(api.setQuality("nonsense"), "balanced", "invalid names keep the current tier");
  assert.equal(api.setQuality(undefined), "balanced");
  assert.equal(api.setQuality("high"), "high");
  assert.equal(satin.geometry, geoHigh);
  assert.equal(dust.geometry, dustHigh);
  assert.equal(stats.created, createdAfterBuild, "switching quality must not allocate");
});

test("update: zero allocations, no Math.random, clamps inputs, drives visibility & uniforms", () => {
  const { THREE, stats } = makeMockTHREE();
  const api = createGiftRibbon({ THREE, quality: "balanced" });
  const satin = api.group.children[0];
  const U = satin.material.uniforms;
  const createdAfterBuild = stats.created;

  const realRandom = Math.random;
  Math.random = () => { throw new Error("update() must not call Math.random"); };
  try {
    const frozen = Object.freeze({ intro: 0.5, mix: 0.12, beat: 0.7, dim: 0.8 });
    for (let i = 0; i < 240; i++) {
      const t = i * 0.037;
      api.update(t, frozen);
      assert.equal(U.uTime.value, t);
      assert.ok(Math.abs(U.uBeat.value - 0.7) < 1e-12);
      assert.ok(Math.abs(U.uDim.value - 0.8) < 1e-12);
      assert.ok(Math.abs(U.uGrow.value - ribbonIntroGrow(0.5)) < 1e-12);
      assert.ok(Math.abs(U.uGlow.value - ribbonIntroGlow(0.5)) < 1e-12);
      assert.ok(Math.abs(U.uErode.value - ribbonBreakAmount(0.12)) < 1e-12);
    }
    // no-opts form must be supported without allocating option defaults
    api.update(1.25);
    assert.equal(U.uGrow.value, 1);
    assert.equal(U.uGlow.value, 0);
    assert.equal(U.uErode.value, 0);
    assert.equal(U.uDim.value, 1);
    assert.equal(U.uBeat.value, 0);
    assert.equal(api.group.visible, true);

    // defaults when only some fields are passed
    api.update(2, { intro: 1, mix: 0 });
    assert.equal(U.uDim.value, 1);
    assert.equal(U.uBeat.value, 0);
    // NaN / negative / oversized inputs are sanitised
    api.update(NaN, { intro: NaN, mix: NaN, beat: NaN, dim: NaN });
    assert.equal(U.uTime.value, 0);
    assert.equal(U.uGrow.value, 1);
    assert.equal(U.uErode.value, 0);
    assert.equal(U.uDim.value, 1);
    api.update(-5, { intro: 2, mix: -3, beat: 9, dim: 9 });
    assert.equal(U.uTime.value, 0);
    assert.equal(U.uGrow.value, 1);
    assert.equal(U.uErode.value, 0);
    assert.equal(U.uBeat.value, 1.5);
    assert.equal(U.uDim.value, 1);

    // visibility windows
    api.update(0, { intro: 0.10 });
    assert.equal(api.group.visible, false, "intro ≤ .15 hidden");
    api.update(0, { intro: 0.15 });
    assert.equal(api.group.visible, false);
    api.update(0, { intro: 0.2 });
    assert.equal(api.group.visible, true);
    api.update(0, { intro: 0.5, mix: 0.35 });
    assert.equal(api.group.visible, true);
    api.update(0, { intro: 0.5, mix: 0.36 });
    assert.equal(api.group.visible, false, "mix ≥ .36 gone");
    api.update(0, { intro: 0.5, mix: 0.36 + 1e-9 });
    assert.equal(api.group.visible, false);
    api.update(0, { intro: 0.5, mix: 0.0 });
    assert.equal(api.group.visible, true, "returning to the tree restores the ribbon");
    api.update(0, { intro: 1, mix: 0, dim: 0 });
    assert.equal(api.group.visible, false);
    api.update(0, { intro: 1, mix: 0, dim: 0.26 });
    assert.equal(api.group.visible, true, "dim attenuates but does not hide");

    // quality changes inside the same loop don't allocate either
    api.setQuality("low");
    api.update(3, frozen);
    assert.equal(stats.created, createdAfterBuild, "no THREE objects may be constructed after create()");
  } finally {
    Math.random = realRandom;
  }
});

test("dispose: idempotent, unlinks from its parent, disposes 6 geometries + 2 materials, then no-ops", () => {
  const { THREE, stats } = makeMockTHREE();
  const api = createGiftRibbon({ THREE, quality: "high" });
  const parent = new THREE.Group();
  parent.add(api.group);
  assert.equal(parent.children.length, 1);
  const satin = api.group.children[0];
  const dust = api.group.children[1];
  const geos = [satin.geometry, dust.geometry];
  // add the tiers that are not mounted to check every pre-built tier is released
  api.setQuality("balanced");
  geos.push(satin.geometry, dust.geometry);
  api.setQuality("low");
  geos.push(satin.geometry, dust.geometry);
  api.setQuality("high");
  const mats = [satin.material, dust.material];
  for (const g of geos) assert.equal(g.disposed, false);
  for (const m of mats) assert.equal(m.disposed, false);

  // One set of the six distinct geometries exists per factory call.
  assert.equal(new Set(geos).size, 6);

  api.dispose();
  assert.equal(parent.children.length, 0, "group is removed from its scene parent");
  assert.equal(api.group.visible, false);
  assert.equal(api.group.children.length, 0, "group is cleared");
  for (const g of geos) assert.equal(g.disposed, true, "every tier geometry is disposed");
  for (const m of mats) assert.equal(m.disposed, true, "both materials are disposed");
  for (const g of geos) assert.equal(g.disposeCalls, 1);

  api.dispose();
  api.dispose();
  for (const g of geos) assert.equal(g.disposeCalls, 1, "double dispose is a no-op");
  for (const m of mats) assert.equal(m.disposeCalls, 1);

  const before = stats.created;
  api.update(10, { intro: 0.5, mix: 0.1, beat: 0.4, dim: 0.5 });
  assert.equal(stats.created, before, "update after dispose does nothing");
  assert.equal(api.quality, "high");
  assert.equal(api.setQuality("low"), "high", "setQuality after dispose is a no-op");
  assert.equal(stats.created, before);
});

test("two factories do not share mutable state (independent uniforms & dispose)", () => {
  const { THREE } = makeMockTHREE();
  const a = createGiftRibbon({ THREE });
  const b = createGiftRibbon({ THREE });
  a.update(5, { intro: 0.4, mix: 0.2, beat: 0.9, dim: 0.3 });
  const ub = b.group.children[0].material.uniforms;
  assert.equal(ub.uTime.value, 0);
  assert.equal(ub.uGrow.value, 1);
  assert.equal(ub.uErode.value, 0);
  assert.equal(ub.uDim.value, 1);
  assert.notEqual(a.group.children[0].material, b.group.children[0].material);
  assert.notEqual(a.group.children[0].geometry, b.group.children[0].geometry);
  a.dispose();
  b.update(1, {});
  assert.equal(b.group.visible, true);
  b.dispose();
});

test("deterministic dust: same seed → identical buffers; seed changes the pattern", () => {
  const { THREE } = makeMockTHREE();
  const a = createGiftRibbon({ THREE, seed: 20261225, quality: "low" });
  const b = createGiftRibbon({ THREE, seed: 20261225, quality: "low" });
  const c = createGiftRibbon({ THREE, seed: 7, quality: "low" });
  const da = a.group.children[1].geometry;
  const db = b.group.children[1].geometry;
  const dc = c.group.children[1].geometry;
  for (const name of ["aOrigin", "aSeed", "aColor", "aParam"]) {
    assert.deepEqual(Array.from(da.attributes[name].array), Array.from(db.attributes[name].array), `${name} deterministic`);
  }
  assert.notDeepEqual(Array.from(da.attributes.aSeed.array), Array.from(dc.attributes.aSeed.array));
  // dust origins live on/near the band surfaces (within half-width + dome of the centreline)
  let worst = 0;
  const count = da.attributes.aOrigin.count;
  const pos = da.attributes.aOrigin.array;
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const uGuess = (0.86 - (y - TREE.base) / TREE.height) / (0.86 - 0.09);
    const rExpected = ribbonCenterRadiusAt(uGuess, TREE);
    worst = Math.max(worst, Math.abs(Math.hypot(x, z) - rExpected));
  }
  assert.ok(worst < 0.12, `dust sits on the ribbon surface (worst radius delta ${worst})`);
});
