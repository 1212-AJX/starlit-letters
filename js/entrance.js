// ─────────────────────────────────────────────────────────────
// 星愿来信 · Entrance VFX — 流星 → 霜晶星盘 → 螺旋光带 → 星顶绽放
//
// 独立模块：不 import three，不触碰相机 / DOM / 场景里的其它对象。
// 全部视觉由原生 Three.js ShaderMaterial + 一次创建好的 BufferGeometry /
// InstancedBufferGeometry / DataTexture 构成；update(elapsed) 只写标量与
// uniform.value，不产生任何新对象。
//
// 用法（由 app.js 接入）：
//   import { ENTRANCE, createEntranceFx } from "./entrance.js";
//   const fx = createEntranceFx({ THREE, tree: TREE, camera, seed: 20261225 });
//   scene.add(fx.group);
//   // 每帧、composer.render() 之前：
//   fx.update(secondsSinceEntranceStart);   // reset() 后从 0 重播
//   // 拆除：fx.dispose();
//
// 镜头假设：app.js 桌面机位 camera(0,2.3,26.4) → target(0,.6,0) fov 41，
// 宽屏带 -5.5% 横向 viewOffset。模块内部全部使用世界坐标，不依赖该机位，
// 但所有世界尺寸都按 1440×900 的当前构图书算过取景安全区。
// ─────────────────────────────────────────────────────────────

export const ENTRANCE = Object.freeze({
  duration: 8.4,
  cometStart: 0.15,
  cometEnd: 1.55,
  sigilStart: 1.05,
  sigilEnd: 2.65,
  spiralStart: 2.2,
  spiralEnd: 5.75,
  crownAt: 5.75,
  trailFadeEnd: 6.85,
});

const TAU = Math.PI * 2;
const PI = Math.PI;
const sin = Math.sin;
const cos = Math.cos;

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
function sstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
function easeOutCubic(x) {
  const k = 1 - clamp01(x);
  return 1 - k * k * k;
}
function easeOutBackSoft(x) {
  // gentle overshoot used only for the sigil settle (creation-time scalars)
  const t = clamp01(x) - 1;
  return 1 + 2.1 * t * t * t + 1.1 * t * t;
}
function mulberry32(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(rng) {
  // sum of 4 uniforms → approx N(0, 1) enough for scatter
  return (rng() + rng() + rng() + rng() - 2) * 1.7320508;
}

// ─────────────────────────────────────────────────────────────
// GLSL
// ─────────────────────────────────────────────────────────────

const COMET_TRAIL_VERT = /* glsl */ `
uniform vec3 uP0;
uniform vec3 uP1;
uniform vec3 uP2;
uniform vec3 uP3;
uniform float uWidth;
attribute float aSide;
varying float vSide;
varying float vU;

vec3 bez(float t) {
  float s = 1.0 - t;
  return s * s * s * uP0 + 3.0 * s * s * t * uP1 + 3.0 * s * t * t * uP2 + t * t * t * uP3;
}
vec3 bezD(float t) {
  float s = 1.0 - t;
  return 3.0 * s * s * (uP1 - uP0) + 6.0 * s * t * (uP2 - uP1) + 3.0 * t * t * (uP3 - uP2);
}

void main() {
  float t = clamp(position.x, 0.0, 1.0);
  vec3 c = bez(t);
  vec3 d = bezD(t);
  d = d / max(length(d), 0.00001);
  vec4 cV = viewMatrix * modelMatrix * vec4(c, 1.0);
  vec3 dV = (viewMatrix * modelMatrix * vec4(d, 0.0)).xyz;
  vec2 t2 = dV.xy;
  float tl = length(t2);
  vec2 n2 = tl > 0.0001 ? vec2(-t2.y, t2.x) / tl : vec2(0.0, 1.0);
  float taper = mix(0.34, 1.0, smoothstep(0.0, 0.10, t));
  cV.xy += n2 * aSide * uWidth * taper;
  gl_Position = projectionMatrix * cV;
  vSide = aSide;
  vU = t;
}
`;

const COMET_TRAIL_FRAG = /* glsl */ `
uniform float uHead;
uniform float uTrail;
uniform float uOpacity;
uniform float uTime;
uniform vec3 uIce;
varying float vSide;
varying float vU;

void main() {
  float d = uHead - vU;
  if (d < 0.0 || d > uTrail) discard;
  float age = clamp(d / uTrail, 0.0, 1.0);
  float along = smoothstep(0.0, 0.012, d) * pow(max(0.0, 1.0 - age), 1.65);
  float x = abs(vSide);
  float core = exp(-x * x * 270.0);
  float mid = exp(-x * x * 44.0);
  float halo = exp(-x * x * 9.0) * (1.0 - x);
  float headK = exp(-d * 30.0);
  float grain = 0.80 + 0.20 * sin(vU * 733.0 + 2.2 * sin(vU * 41.0 - uTime * 1.4));
  float I = (core * 2.7 + mid * 0.50 * grain + halo * 0.17 * grain) * along * (1.0 + 1.5 * headK);
  vec3 white = vec3(1.0, 0.985, 0.955);
  vec3 col = mix(uIce, white, clamp(core * 0.72 + headK * 0.45, 0.0, 1.0));
  gl_FragColor = vec4(col * I * 1.16, uOpacity);
}
`;

const COMET_HEAD_VERT = /* glsl */ `
uniform vec3 uPos;
uniform vec3 uVel;
uniform float uSize;
varying vec2 vP;
varying vec2 vDir;

void main() {
  vec4 mv = viewMatrix * modelMatrix * vec4(uPos, 1.0);
  vec2 dir = (viewMatrix * modelMatrix * vec4(uVel, 0.0)).xy;
  float dl = length(dir);
  vDir = dl > 0.00001 ? dir / dl : vec2(1.0, 0.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
  vP = position.xy;
}
`;

const COMET_HEAD_FRAG = /* glsl */ `
uniform float uOpacity;
uniform float uTime;
uniform vec3 uIce;
varying vec2 vP;
varying vec2 vDir;

void main() {
  vec2 p = vP;
  float r = length(p);
  if (r > 1.0) discard;
  vec2 f = vec2(-vDir.y, vDir.x);
  float along = dot(p, vDir);
  float across = dot(p, f);
  // wake lags behind the motion (negative along)
  float wake = exp(-pow(across / 0.052, 2.0)) * (1.0 - smoothstep(-0.10, 0.04, along)) * exp(along * 2.4) * (1.0 - smoothstep(0.45, 1.0, -along));
  float core = exp(-r * r * 190.0) * 2.4 + exp(-r * r * 36.0) * 0.70 + exp(-r * r * 7.5) * 0.14;
  vec2 q = vec2(dot(p, vec2(0.8, 0.6)), dot(p, vec2(-0.6, 0.8)));
  float glint = (exp(-abs(q.x) * 38.0 - abs(q.y) * 7.5) + exp(-abs(q.y) * 38.0 - abs(q.x) * 7.5)) * (1.0 - smoothstep(0.55, 0.98, r));
  float pulse = 0.92 + 0.08 * sin(uTime * 27.0);
  vec3 col = vec3(1.0, 0.98, 0.95) * (core * 1.22 + glint * 1.06 + wake * 1.10) * pulse;
  col += uIce * exp(-r * r * 8.0) * 0.34;
  gl_FragColor = vec4(col, uOpacity);
}
`;

const COMET_SPARK_VERT = /* glsl */ `
attribute vec3 aOrigin;
attribute vec3 aVel;
attribute vec3 aColor;
attribute float aBirth;
attribute float aLife;
attribute float aSize;
attribute float aSeed;
uniform float uTime;
uniform float uOpacity;
varying vec2 vP;
varying vec3 vCol;
varying float vA;
varying float vTw;

void main() {
  float age = uTime - aBirth;
  float live = step(0.0, age) * (1.0 - step(aLife, age));
  float ag = max(age, 0.0);
  float k = 1.15;
  vec3 pos = aOrigin + aVel * (1.0 - exp(-k * ag)) / k;
  pos.y -= 0.42 * ag * ag;
  pos.x += sin(ag * 3.1 + aSeed * 30.0) * 0.045 * ag;
  pos.z += cos(ag * 2.3 + aSeed * 21.0) * 0.03 * ag;
  float prog = clamp(ag / aLife, 0.0, 1.0);
  float env = smoothstep(0.0, 0.055, ag) * (1.0 - smoothstep(0.50, 1.0, prog));
  float tw = 0.6 + 0.4 * sin(ag * (9.0 + aSeed * 5.0) + aSeed * 50.0);
  float sz = aSize * env * live * (0.72 + 0.46 * tw) * (1.0 - 0.42 * prog);
  vec4 mv = viewMatrix * modelMatrix * vec4(pos, 1.0);
  mv.xy += position.xy * sz * 4.0;
  gl_Position = projectionMatrix * mv;
  vP = position.xy;
  vCol = aColor;
  vTw = tw;
  vA = env * live * uOpacity;
}
`;

const SPARK_FRAG = /* glsl */ `
varying vec2 vP;
varying vec3 vCol;
varying float vA;
varying float vTw;

void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float disc = exp(-r * r * 17.0);
  float rays = (exp(-abs(vP.x) * 20.0 - abs(vP.y) * 4.5) + exp(-abs(vP.y) * 20.0 - abs(vP.x) * 4.5)) * (1.0 - smoothstep(0.72, 1.0, r));
  vec3 col = vCol * (disc * 2.1 + rays * 0.55 * vTw);
  col += vec3(1.0, 0.97, 0.92) * disc * disc * 0.65;
  gl_FragColor = vec4(col, vA);
}
`;

const SIGIL_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SIGIL_FRAG = /* glsl */ `
uniform float uReveal;
uniform float uOpacity;
uniform float uPhase;
uniform float uRip;
uniform vec2 uHit;
uniform vec3 uIce;
uniform vec3 uIcePale;
uniform vec3 uFrost;
varying vec2 vP;

const float PI = 3.141592653589793;
const float TAU = 6.283185307179586;

float ringM(float r, float R, float w, float aa) {
  return 1.0 - smoothstep(w - aa, w + aa, abs(r - R));
}
float spanM(float x, float a, float b, float aa) {
  return smoothstep(a - aa, a + aa, x) * (1.0 - smoothstep(b - aa, b + aa, x));
}
float dashM(float ang, float count, float duty) {
  float x = fract((ang + PI) / TAU * count);
  float w = max(fwidth(x), 0.0008);
  float a = 0.5 - duty * 0.5;
  float b = 0.5 + duty * 0.5;
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}

void main() {
  vec2 p = vP;
  float r = length(p);
  if (r > 0.945) discard;
  float aa = max(fwidth(r) * 1.05, 0.0011);
  float ang = atan(p.y, p.x + 0.00001);

  // 12-fold lattice. Primary snow-crystal arms on 0°, 60°, …; short rays at +30°.
  float phi30 = mod(ang + PI / 12.0, PI / 6.0) - PI / 12.0;
  float phi60 = mod(ang + PI / 6.0, PI / 3.0) - PI / 6.0;
  float phiB = mod(ang, PI / 3.0) - PI / 6.0;
  float phi15 = mod(ang + PI / 24.0, PI / 12.0) - PI / 24.0;
  float phi5 = mod(ang + PI / 72.0, PI / 36.0) - PI / 72.0;

  float s30 = r * sin(phi30);
  float s15 = r * sin(phi15);
  float s5 = r * sin(phi5);
  float isPrimary = 1.0 - smoothstep(0.20, 0.31, abs(phi60));

  float ink = 0.0;
  float hot = 0.0;

  // ── bezel: 5° minor ticks + 15° medium ticks
  float tickMinor = (1.0 - smoothstep(0.0017 - aa, 0.0017 + aa, abs(s5))) * spanM(r, 0.812, 0.832, aa);
  float tickMed = (1.0 - smoothstep(0.0030 - aa, 0.0030 + aa, abs(s15))) * spanM(r, 0.786, 0.836, aa);
  ink += tickMinor * 0.55 + tickMed * 0.9;
  hot += tickMed * 0.25;

  // ── concentric orbits
  float rOuter = ringM(r, 0.862, 0.0036, aa);
  float rHair = ringM(r, 0.886, 0.0015, aa) * 0.55 + ringM(r, 0.846, 0.0014, aa) * 0.45;
  float rDashO = ringM(r, 0.906, 0.0022, aa) * dashM(ang, 72.0, 0.46) * 0.7;
  float rMid = ringM(r, 0.744, 0.0028, aa) * dashM(ang + 0.05, 24.0, 0.72) * 0.9;
  float rOrbit = ringM(r, 0.604, 0.0018, aa) * 0.8 + ringM(r, 0.585, 0.0012, aa) * 0.45;
  float rInner = ringM(r, 0.431, 0.0026, aa) * 0.9 + ringM(r, 0.356, 0.0014, aa) * 0.5;
  float rDashI = ringM(r, 0.309, 0.0019, aa) * dashM(ang, 36.0, 0.55) * 0.75;
  float rCore = ringM(r, 0.225, 0.0029, aa) + ringM(r, 0.155, 0.0014, aa) * 0.55 + ringM(r, 0.062, 0.0021, aa) * 0.8;
  ink += rOuter + rHair + rDashO + rMid + rOrbit + rInner + rDashI + rCore;

  // ── six snow-crystal arms: stem + two feathered branch pairs
  float y60 = r * sin(phi60);
  float yAbs = abs(y60);
  float xr = r * cos(phi60);
  float spokeP = (1.0 - smoothstep(0.0033 - aa, 0.0033 + aa, yAbs)) * spanM(r, 0.17, 0.842, aa);
  float br1 = (1.0 - smoothstep(0.0030 - aa, 0.0030 + aa, abs(0.8660254 * (xr - 0.50) - 0.5 * yAbs))) * spanM(xr, 0.50, 0.557, aa);
  float br2 = (1.0 - smoothstep(0.0025 - aa, 0.0025 + aa, abs(0.8660254 * (xr - 0.67) - 0.5 * yAbs))) * spanM(xr, 0.67, 0.708, aa);
  ink += spokeP * 1.10 + br1 * 1.10 + br2 * 0.90;

  // ── six secondary short rays
  float spokeB = (1.0 - smoothstep(0.0020 - aa, 0.0020 + aa, abs(r * sin(phiB)))) * spanM(r, 0.565, 0.842, aa);
  ink += spokeB * 0.72;

  // ── 12 lozenges riding the outer bezel (6 large on crystal arms, 6 small between)
  float q = r - 0.897;
  float lozP = 1.0 - smoothstep(-aa, aa, abs(q) / 0.036 + abs(s30) / 0.0135 - 1.0);
  float lozB = 1.0 - smoothstep(-aa, aa, abs(q) / 0.024 + abs(s30) / 0.0080 - 1.0);
  float loz = lozP * isPrimary + lozB * (1.0 - isPrimary);
  ink += loz * 1.15;
  hot += loz * 0.48;

  // ── 12 beads on the mid orbit
  float beadR = mix(0.0068, 0.0100, isPrimary);
  float dd = length(vec2(r - 0.664, s30)) - beadR;
  float bead = 1.0 - smoothstep(-aa, aa, dd);
  ink += bead * 1.25;
  hot += bead * 0.50;

  // ── centre rosette: 6 broad + 6 narrow petals and a frozen pip
  float roseR = r - (0.034 + 0.112 * abs(cos(3.0 * ang)));
  float roseR2 = r - (0.026 + 0.058 * abs(sin(3.0 * ang)));
  float rose = 1.0 - smoothstep(0.0026 - aa, 0.0026 + aa, abs(roseR));
  float roseS = 1.0 - smoothstep(0.0017 - aa, 0.0017 + aa, abs(roseR2));
  ink += rose * 1.0 + roseS * 0.62;
  hot += rose * 0.22;
  float pip = 1.0 - smoothstep(-aa, aa, r - 0.026);
  ink += pip * 1.8;
  hot += pip;

  // ── radial sweep-in reveal with a luminous growing edge
  float revEdge = uReveal * 0.975;
  float reveal = 1.0 - smoothstep(revEdge - 0.035, revEdge + 0.012, r);
  float front = exp(-pow((r - revEdge) / 0.024, 2.0)) * smoothstep(0.0, 0.10, uReveal) * (1.0 - smoothstep(0.93, 1.0, uReveal));

  // ── breathing pulses: outward shimmer ring + slow angular drift
  float wave = exp(-pow((r - fract(uPhase * 0.62) * 0.94) / 0.045, 2.0));
  float shimmer = 0.86 + 0.14 * sin(ang * 4.0 - uPhase * 2.3);

  // ── impact ripple born where the comet touched the sigil
  float hd = length(p - uHit);
  float ripOn = step(0.0, uRip);
  float rip = exp(-pow((hd - uRip * 0.95) / 0.028, 2.0)) * (1.0 - smoothstep(0.50, 0.96, uRip)) * ripOn * reveal;
  float hitGlow = exp(-hd * hd * 56.0) * (1.0 - smoothstep(0.0, 0.45, uRip)) * ripOn;

  float I = ink * (0.90 + 0.34 * wave) * shimmer * reveal * 0.80;
  I += front * 1.45 * (0.35 + 0.65 * shimmer);
  I += rip * 1.65 + hitGlow * 0.95;
  I += exp(-r * r * 2.6) * 0.03 * reveal * (0.8 + 0.2 * sin(uPhase * 1.3));

  // outer orbits stay deep ice-blue; the core warms toward frost white
  vec3 col = mix(uIcePale, uIce, smoothstep(0.20, 0.88, r));
  col = mix(col, uFrost, clamp(hot * 0.75 + (1.0 - smoothstep(0.04, 0.36, r)) * 0.62, 0.0, 1.0));
  col = mix(col, uFrost, clamp(front * 1.6 + rip * 1.8 + hitGlow * 2.0, 0.0, 1.0));
  gl_FragColor = vec4(col * I, uOpacity);
}
`;

const RIBBON_VERT = /* glsl */ `
attribute vec3 aTan;
attribute float aU;
attribute float aSide;
attribute float aStrand;
attribute float aHalf;
varying float vSide;
varying float vU;
varying float vStrand;
varying float vHalf;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * wp;
  vec3 tv = (viewMatrix * modelMatrix * vec4(aTan, 0.0)).xyz;
  vec2 t2 = tv.xy;
  float tl = length(t2);
  vec2 n2 = tl > 0.0001 ? vec2(-t2.y, t2.x) / tl : vec2(0.0, 1.0);
  float taper = mix(0.32, 1.0, smoothstep(0.0, 0.028, aU));
  mv.xy += n2 * aSide * aHalf * taper;
  gl_Position = projectionMatrix * mv;
  vSide = aSide;
  vU = aU;
  vStrand = aStrand;
  vHalf = aHalf;
}
`;

const RIBBON_FRAG = /* glsl */ `
uniform sampler2D uRamp;
uniform float uHead;
uniform float uTime;
uniform float uFade;
uniform float uOpacity;
uniform vec3 uWhite;
varying float vSide;
varying float vU;
varying float vStrand;
varying float vHalf;

void main() {
  float fresh = uHead - vU;
  if (fresh < -0.003) discard;
  float alive = smoothstep(0.0, 0.005, fresh);
  // residual line dissolves from the foot upwards; identically zero at uFade = 1
  float k = (1.0 - uFade) * 1.34 - (1.0 - vU) * 0.34;
  float keep = smoothstep(0.0, 0.22, k);
  if (keep < 0.002) discard;

  float x = abs(vSide) * vHalf;         // world units off the thread's centre
  float isMain = step(vStrand, 0.5);
  float sig = mix(0.0125, 0.0170, isMain);
  float core = exp(-(x * x) / (2.0 * sig * sig));
  float glow = exp(-(x * x) / (2.0 * 0.048 * 0.048));
  float wide = exp(-(x * x) / (2.0 * 0.130 * 0.130));
  float edge = 1.0 - smoothstep(vHalf * 0.70, vHalf, x);

  vec3 base = texture2D(uRamp, vec2(clamp(vU, 0.0, 1.0), 0.5)).rgb;
  float tip = exp(-max(fresh, 0.0) * 44.0);
  float grain = 0.86 + 0.14 * sin(vU * 510.0 + 2.2 * sin(vU * 37.0 + uTime * 0.9) + vStrand * 2.1);
  float flow = 0.80 + 0.20 * sin(vU * 46.0 - uTime * 3.2 + vStrand * 1.3);
  float bead = pow(max(0.0, cos((vU * 26.0 + 0.35) * 6.2831853)), 24.0) * isMain;
  float beadGlow = bead * exp(-(x * x) / (2.0 * 0.042 * 0.042));
  float twinkle = 0.62 + 0.38 * sin(uTime * 2.8 + vU * 114.0);

  float inten = (core * 1.95 + glow * 0.24 + wide * 0.045) * flow * grain * mix(0.70, 1.0, isMain);
  inten += core * (0.16 + 1.25 * tip);
  inten += beadGlow * 0.85 * twinkle + bead * core * 0.55;
  inten += glow * 0.30 * tip;
  vec3 col = base * inten;
  col = mix(col, uWhite * inten, clamp(core * (0.12 + 0.55 * tip) + beadGlow * 0.40, 0.0, 0.86));
  gl_FragColor = vec4(col, alive * keep * edge * uOpacity);
}
`;

const DUST_VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aColor;
attribute float aU;
attribute float aSize;
attribute float aSeed;
attribute float aKind;
uniform float uHead;
uniform float uTime;
uniform float uFade;
uniform float uOpacity;
varying vec2 vP;
varying vec3 vCol;
varying float vA;
varying float vKind;
varying float vFresh;
varying float vTw;

void main() {
  float fresh = uHead - aU;
  float alive = smoothstep(0.0, 0.010, fresh);
  float age = max(fresh, 0.0);
  float freshK = exp(-age * 24.0);
  float k = (1.0 - uFade) * 1.46 - (1.0 - aU) * 0.40;
  float keep = smoothstep(0.0, 0.20, k);
  float tw = 0.55 + 0.45 * sin(uTime * (1.6 + aSeed * 2.8) + aSeed * 57.0);
  vec3 pos = aPos;
  pos.y += sin(uTime * 1.25 + aSeed * 31.0) * 0.03;
  pos.x += cos(uTime * 0.95 + aSeed * 17.0) * 0.022;
  pos.z += sin(uTime * 1.05 + aSeed * 23.0) * 0.022;
  float size = aSize * alive * keep * (0.70 + 0.62 * freshK + 0.14 * tw);
  vec4 mv = viewMatrix * modelMatrix * vec4(pos, 1.0);
  mv.xy += position.xy * size;
  gl_Position = projectionMatrix * mv;
  vP = position.xy;
  vCol = aColor;
  vFresh = freshK;
  vTw = tw;
  vKind = aKind;
  vA = alive * keep * (0.68 + 0.32 * tw) * uOpacity;
}
`;

const DUST_FRAG = /* glsl */ `
varying vec2 vP;
varying vec3 vCol;
varying float vA;
varying float vKind;
varying float vFresh;
varying float vTw;

void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float disc = exp(-r * r * 15.0);
  float rays = (exp(-abs(vP.x) * 26.0 - abs(vP.y) * 6.0) + exp(-abs(vP.y) * 26.0 - abs(vP.x) * 6.0)) * (1.0 - smoothstep(0.72, 1.0, r));
  vec3 col = vCol * (disc * 2.35 + rays * vKind * (0.62 + 0.72 * vFresh) * (0.55 + 0.45 * vTw));
  col += vec3(1.0, 0.97, 0.92) * (disc * disc * (0.42 + 0.90 * vFresh));
  gl_FragColor = vec4(col, vA);
}
`;

const STAR_HEAD_VERT = /* glsl */ `
uniform float uSize;
varying vec2 vP;
void main() {
  vec4 mv = viewMatrix * modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
  vP = position.xy;
}
`;

const STAR_HEAD_FRAG = /* glsl */ `
uniform float uSpin;
uniform float uHeat;
uniform float uOpacity;
uniform vec3 uIce;
uniform vec3 uFrost;
uniform vec3 uGold;
varying vec2 vP;

const float S6 = 1.0471975511965976;

void main() {
  vec2 p = vP;
  float r = length(p);
  if (r > 1.0) discard;
  float ang = atan(p.y, p.x + 0.00001) + uSpin;
  float phi = mod(ang + S6 * 0.5, S6) - S6 * 0.5;
  float x = r * cos(phi);
  float ay = abs(r * sin(phi));

  // six long crystal rays
  float rayW = 0.013 + 0.026 * exp(-r * 6.5);
  float ray = exp(-pow(ay / rayW, 1.30)) * (1.0 - smoothstep(0.74, 0.99, r));

  // six shorter rays between them
  float phiB = mod(ang, S6) - S6 * 0.5;
  float ayB = abs(r * sin(phiB));
  float rayB = exp(-pow(ayB / 0.020, 1.45)) * (1.0 - smoothstep(0.26, 0.60, r)) * 0.82;

  // feathered side branches (two V pairs per arm) → frost-crystal, not a generic sparkle
  float br1 = exp(-pow(abs(0.8660254 * (x - 0.25) - 0.5 * ay) / 0.017, 1.5)) * smoothstep(0.25, 0.275, x) * (1.0 - smoothstep(0.36, 0.42, x));
  float br2 = exp(-pow(abs(0.8660254 * (x - 0.44) - 0.5 * ay) / 0.015, 1.5)) * smoothstep(0.44, 0.462, x) * (1.0 - smoothstep(0.51, 0.56, x));

  float core = exp(-r * r * 360.0) + 0.42 * exp(-r * r * 48.0) + 0.10 * exp(-r * r * 8.5);
  float halo = exp(-r * r * 8.0);

  vec3 outer = mix(uIce, uGold, uHeat * 0.8);
  vec3 col = outer * (ray * 1.12 + rayB * 0.58 + br1 * 0.88 + br2 * 0.70) * (0.82 + 0.50 * exp(-r * 4.2));
  col += uGold * halo * (0.10 + 0.28 * uHeat);
  col += uIce * halo * 0.10 * (1.0 - uHeat);
  col = mix(col, uFrost, clamp(ray * exp(-r * 5.5) * 0.65 + core * 1.8, 0.0, 1.0));
  col += uFrost * core * 1.72;
  gl_FragColor = vec4(col, uOpacity);
}
`;

const CROWN_VERT = /* glsl */ `
uniform float uSize;
varying vec2 vP;
void main() {
  vec4 mv = viewMatrix * modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
  vP = position.xy;
}
`;

const CROWN_FRAG = /* glsl */ `
uniform float uT;
uniform float uSpin;
uniform float uOpacity;
uniform vec3 uGold;
uniform vec3 uFrost;
varying vec2 vP;

const float S6 = 1.0471975511965976;

void main() {
  vec2 p = vP;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x + 0.00001);
  float t = max(uT, 0.0);

  float burst = exp(-t * 2.5);
  vec3 col = vec3(0.0);

  // 1) compact hot core — tight, so bloom never turns into a white blob
  float core = exp(-r * r * 560.0) * 1.7 + exp(-r * r * 76.0) * 0.52 + exp(-r * r * 12.0) * 0.15;
  col += (uFrost * 0.42 + uGold * 0.78) * core * (0.55 + 0.85 * burst);

  // 2) six-fold star flare (slowly turning) + six shorter rays
  float aa = a + uSpin;
  float phi = abs(mod(aa + S6 * 0.5, S6) - S6 * 0.5);
  float rayW = mix(0.030, 0.0125, smoothstep(0.0, 0.6, t));
  float ray6 = exp(-pow(phi / rayW, 1.28)) * exp(-r * 1.95) * (1.0 - smoothstep(0.68, 0.985, r));
  float aab = aa + S6 * 0.5;
  float phib = abs(mod(aab + S6 * 0.5, S6) - S6 * 0.5);
  float rayB = exp(-pow(phib / 0.026, 1.5)) * exp(-r * 3.6) * (1.0 - smoothstep(0.32, 0.64, r));
  float starEnv = exp(-t * 1.05);
  col += mix(uGold, uFrost, 0.30) * (ray6 * 0.90 + rayB * 0.48) * starEnv * (0.40 + 0.78 * burst);

  // 3) brief anisotropic glint (long horizontal + short vertical)
  float glintEnv = exp(-t * 2.6);
  float hline = exp(-abs(p.y) * 78.0) * exp(-abs(p.x) * 2.9) * (1.0 - smoothstep(0.70, 0.99, abs(p.x)));
  float vline = exp(-abs(p.x) * 78.0) * exp(-abs(p.y) * 4.6) * (1.0 - smoothstep(0.44, 0.70, abs(p.y)));
  col += uFrost * hline * 0.95 * glintEnv;
  col += uGold * vline * 0.42 * glintEnv;

  // 4) two golden halo rings — crisp, expanding, fading fast
  float tA = clamp(t / 0.95, 0.0, 1.0);
  float eA = 1.0 - pow(1.0 - tA, 3.0);
  float rA = 0.085 + 0.63 * eA;
  float wA = mix(0.024, 0.0065, eA);
  float ringA = exp(-pow((r - rA) / wA, 2.0)) * (1.0 - smoothstep(0.44, 1.0, tA)) * smoothstep(0.0, 0.035, t);
  float tB = clamp((t - 0.13) / 0.85, 0.0, 1.0);
  float eB = 1.0 - pow(1.0 - tB, 3.0);
  float rB = 0.060 + 0.43 * eB;
  float wB = mix(0.020, 0.0065, eB);
  float ringB = exp(-pow((r - rB) / wB, 2.0)) * (1.0 - smoothstep(0.40, 1.0, tB)) * smoothstep(0.13, 0.17, t);
  col += uGold * ringA * 1.45;
  col += mix(uGold, uFrost, 0.35) * ringB * 0.62;

  // 5) fine radial spark streaks travelling outward for a beat
  float tS = clamp(t / 0.62, 0.0, 1.0);
  float eS = 1.0 - pow(1.0 - tS, 2.0);
  float rS = 0.07 + 0.50 * eS;
  float streak = pow(max(0.0, cos(a * 18.0 + 0.7)), 54.0) * exp(-pow((r - rS) / 0.085, 2.0)) * (1.0 - tS) * smoothstep(0.0, 0.035, t);
  col += mix(uGold, uFrost, 0.22) * streak * 0.85;

  // 6) restrained amber afterglow
  col += uGold * exp(-t * 0.85) * exp(-r * r * 9.0) * 0.09;

  gl_FragColor = vec4(col, uOpacity);
}
`;

const CROWN_SPARK_VERT = /* glsl */ `
attribute vec3 aDir;
attribute vec3 aColor;
attribute float aSpeed;
attribute float aSize;
attribute float aSeed;
attribute float aKind;
attribute float aDelay;
attribute float aLife;
attribute float aDrag;
attribute float aGrav;
uniform float uAge;
uniform float uTime;
uniform vec3 uOrigin;
uniform float uOpacity;
varying vec2 vP;
varying vec3 vCol;
varying float vA;
varying float vKind;
varying float vFresh;
varying float vTw;

void main() {
  float age = uAge - aDelay;
  float live = step(0.0, age) * (1.0 - step(aLife, age));
  float ag = max(age, 0.0);
  float e = 1.0 - exp(-aDrag * ag);
  vec3 pos = uOrigin + aDir * (aSpeed * e / aDrag);
  pos.y -= aGrav * ag * ag;
  pos.x += sin(ag * 2.4 + aSeed * 31.0) * 0.055 * ag;
  pos.z += cos(ag * 2.0 + aSeed * 19.0) * 0.045 * ag;
  float k = clamp(ag / aLife, 0.0, 1.0);
  float env = smoothstep(0.0, 0.045, ag) * (1.0 - smoothstep(0.40, 1.0, k));
  float tw = 0.55 + 0.45 * sin(uTime * (3.0 + aSeed * 3.2) + aSeed * 70.0);
  float size = aSize * (0.70 + 0.46 * tw) * (1.0 - 0.42 * k) * env * live;
  vec4 mv = viewMatrix * modelMatrix * vec4(pos, 1.0);
  mv.xy += position.xy * size;
  gl_Position = projectionMatrix * mv;
  vP = position.xy;
  vCol = aColor;
  vKind = aKind;
  vFresh = 0.75;
  vTw = tw;
  vA = env * live * (0.55 + 0.45 * tw) * uOpacity;
}
`;

// ─────────────────────────────────────────────────────────────
// Factory
// ─────────────────────────────────────────────────────────────

export function createEntranceFx(options) {
  const opt = options || {};
  const THREE = opt.THREE;
  if (!THREE || !THREE.ShaderMaterial || !THREE.InstancedBufferGeometry) {
    throw new Error("createEntranceFx: pass the app's THREE namespace (THREE is required)");
  }
  const t = opt.tree || {};
  const base = Number.isFinite(t.base) ? t.base : -5;
  const height = Number.isFinite(t.height) ? t.height : 11.2;
  const radius = Number.isFinite(t.radius) ? t.radius : 4.28;
  const seed = Number.isFinite(opt.seed) ? opt.seed : 20261225;
  const rng = mulberry32(seed);

  // ── timeline constants ────────────────────────────────────
  const T_DURATION = ENTRANCE.duration;
  const T_COMET_START = ENTRANCE.cometStart;
  const T_COMET_END = ENTRANCE.cometEnd;
  const T_COMET_SPAN = T_COMET_END - T_COMET_START;
  const T_SIGIL_START = ENTRANCE.sigilStart;
  const T_SIGIL_END = ENTRANCE.sigilEnd;
  const T_SPIRAL_START = ENTRANCE.spiralStart;
  const T_SPIRAL_END = ENTRANCE.spiralEnd;
  const T_SPIRAL_SPAN = T_SPIRAL_END - T_SPIRAL_START;
  const T_CROWN = ENTRANCE.crownAt;
  const T_TRAIL_FADE_END = ENTRANCE.trailFadeEnd;

  // ── world anchors (read from the app's own geometry conventions) ──
  const GROUND_Y = base - 0.18;             // "略高于地面": ground plane is base-0.36, gifts base-0.35
  const CROWN_Y = base + height + 0.5;      // STAR_TREE.y in app.js = 6.7
  const RSCALE = radius / 4.28;

  const SIG_HALF = 6.0 * Math.max(0.85, Math.min(1.15, RSCALE)); // sigil plane half size (world)
  const SIG_SIZE = SIG_HALF * 2;
  const SIG_ROT0 = 0.35;

  const SP_TURNS = 4.3;
  const SP_TH0 = 0.55;
  const SP_R0 = radius + 0.95;              // 5.23 → clears the tree's 4.28 cone all the way up
  const SP_Y0 = base + 0.22;
  const SP_RISE = CROWN_Y - SP_Y0;          // ends exactly at the crown star (0, 6.7, 0)
  const SP_TWISTS = 9.5;

  // comet ends on the sigil plane, in its front-right quarter so the impact is readable
  const HIT_X = 0.85 * RSCALE;
  const HIT_Z = 3.35 * RSCALE;
  const HIT_Y = GROUND_Y + 0.05;
  const COMET_P0 = [-12.2, base + 12.4, -2.5];
  const COMET_P1 = [-5.6, base + 12.8, -1.0];
  const COMET_P2 = [3.6 * RSCALE, base + 8.6, 1.8];
  const COMET_P3 = [HIT_X, HIT_Y, HIT_Z];

  // ── palette: ice / frost / candle gold only ───────────────
  const col = (hex) => new THREE.Color(hex);
  const P = {
    iceDeep: col("#4fc2ff"),
    ice: col("#86dcff"),
    icePale: col("#c2efff"),
    frost: col("#f1faff"),
    white: col("#fffaf2"),
    gold: col("#ffd08a"),
    goldDeep: col("#ffbf72"),
    goldPale: col("#ffe6bd"),
  };
  const V3_ICE = new THREE.Vector3(P.ice.r, P.ice.g, P.ice.b);
  const V3_ICE_DEEP = new THREE.Vector3(P.iceDeep.r, P.iceDeep.g, P.iceDeep.b);
  const V3_ICE_PALE = new THREE.Vector3(P.icePale.r, P.icePale.g, P.icePale.b);
  const V3_FROST = new THREE.Vector3(P.frost.r, P.frost.g, P.frost.b);
  const V3_WHITE = new THREE.Vector3(P.white.r, P.white.g, P.white.b);
  const V3_GOLD = new THREE.Vector3(P.gold.r, P.gold.g, P.gold.b);

  // ── colour ramp (one 64×1 DataTexture shared by ribbon + stardust) ──
  const RAMP_N = 64;
  const RAMP_STOPS = [
    [0.0, "#3fb9ff"],
    [0.13, "#6bd3ff"],
    [0.28, "#a9e7ff"],
    [0.40, "#e0f4ff"],
    [0.50, "#ffe0ad"],
    [0.60, "#ffc76e"],
    [0.72, "#ffd48c"],
    [0.86, "#ffe6bd"],
    [1.0, "#fffaf2"],
  ].map((s) => [s[0], col(s[1])]);
  const rampData = new Uint8Array(RAMP_N * 4);
  const scratchColor = new THREE.Color();
  for (let i = 0; i < RAMP_N; i++) {
    const u = i / (RAMP_N - 1);
    let k = 0;
    while (k < RAMP_STOPS.length - 2 && u > RAMP_STOPS[k + 1][0]) k++;
    const a = RAMP_STOPS[k];
    const b = RAMP_STOPS[k + 1];
    const f = clamp01((u - a[0]) / Math.max(1e-6, b[0] - a[0]));
    scratchColor.copy(a[1]).lerp(b[1], f);
    rampData[i * 4] = Math.round(clamp01(scratchColor.r) * 255);
    rampData[i * 4 + 1] = Math.round(clamp01(scratchColor.g) * 255);
    rampData[i * 4 + 2] = Math.round(clamp01(scratchColor.b) * 255);
    rampData[i * 4 + 3] = 255;
  }
  function rampRGB(u, out) {
    const f = clamp01(u) * (RAMP_STOPS.length - 1);
    const i0 = Math.min(RAMP_STOPS.length - 2, Math.floor(f));
    const k = f - i0;
    const a = RAMP_STOPS[i0][1];
    const b = RAMP_STOPS[i0 + 1][1];
    out[0] = a.r + (b.r - a.r) * k;
    out[1] = a.g + (b.g - a.g) * k;
    out[2] = a.b + (b.b - a.b) * k;
    return out;
  }
  const rampTex = new THREE.DataTexture(rampData, RAMP_N, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  rampTex.minFilter = THREE.LinearFilter;
  rampTex.magFilter = THREE.LinearFilter;
  rampTex.wrapS = THREE.ClampToEdgeWrapping;
  rampTex.wrapT = THREE.ClampToEdgeWrapping;
  rampTex.generateMipmaps = false;
  rampTex.needsUpdate = true;

  // ── bookkeeping ──────────────────────────────────────────
  const geos = [];
  const mats = [];
  const texs = [rampTex];
  let disposed = false;
  const group = new THREE.Group();
  group.name = "EntranceFx";
  group.visible = false;

  function shaderMat(vs, fs, uniforms, o) {
    const m = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: vs,
      fragmentShader: fs,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: !o || o.depthTest !== false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    mats.push(m);
    return m;
  }
  function reg(mesh, order) {
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.matrixAutoUpdate = true;
    group.add(mesh);
    return mesh;
  }
  function quadBase() {
    // [-1,1]² billboard corners: attributes position + uv
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0,
    ]), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    geos.push(g);
    return g;
  }
  function instancedQuad(names, data, count) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0,
    ]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    for (let i = 0; i < names.length; i++) {
      const d = data[i];
      const attr = new THREE.InstancedBufferAttribute(d.array, d.size);
      g.setAttribute(names[i], attr);
    }
    g.instanceCount = count;
    geos.push(g);
    return g;
  }

  // ─────────────────────────────────────────────────────────
  // 1) COMET — curved ribbon trail (analytic Bézier in the vertex shader)
  // ─────────────────────────────────────────────────────────
  const P0 = new THREE.Vector3(COMET_P0[0], COMET_P0[1], COMET_P0[2]);
  const P1 = new THREE.Vector3(COMET_P1[0], COMET_P1[1], COMET_P1[2]);
  const P2 = new THREE.Vector3(COMET_P2[0], COMET_P2[1], COMET_P2[2]);
  const P3 = new THREE.Vector3(COMET_P3[0], COMET_P3[1], COMET_P3[2]);

  const cometTrailU = {
    uP0: { value: P0 }, uP1: { value: P1 }, uP2: { value: P2 }, uP3: { value: P3 },
    uWidth: { value: 0.42 },
    uHead: { value: 0 }, uTrail: { value: 0.46 }, uOpacity: { value: 0 }, uTime: { value: 0 },
    uIce: { value: V3_ICE },
  };
  const cometTrail = (() => {
    const SEGS = 96;
    const pos = new Float32Array((SEGS + 1) * 2 * 3);
    const side = new Float32Array((SEGS + 1) * 2);
    const idx = [];
    for (let i = 0; i <= SEGS; i++) {
      const u = i / SEGS;
      pos[i * 6] = u; pos[i * 6 + 3] = u;
      side[i * 2] = -1; side[i * 2 + 1] = 1;
      if (i < SEGS) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    geos.push(g);
    const m = shaderMat(COMET_TRAIL_VERT, COMET_TRAIL_FRAG, cometTrailU);
    return reg(new THREE.Mesh(g, m), 6);
  })();

  // ─────────────────────────────────────────────────────────
  // 2) COMET HEAD — billboard star glint with motion-aligned wake
  // ─────────────────────────────────────────────────────────
  const cometHeadU = {
    uPos: { value: new THREE.Vector3() },
    uVel: { value: new THREE.Vector3(1, 0, 0) },
    uSize: { value: 0.92 },
    uOpacity: { value: 0 }, uTime: { value: 0 },
    uIce: { value: V3_ICE },
  };
  const cometHead = reg(new THREE.Mesh(quadBase(), shaderMat(COMET_HEAD_VERT, COMET_HEAD_FRAG, cometHeadU, { depthTest: false })), 10);

  // ─────────────────────────────────────────────────────────
  // 3) COMET SHED SPARKS — pooled instanced glints (birth/fade on GPU)
  // ─────────────────────────────────────────────────────────
  function bezierAt(s, out) {
    const om = 1 - s;
    const b0 = om * om * om, b1 = 3 * om * om * s, b2 = 3 * om * s * s, b3 = s * s * s;
    out[0] = b0 * COMET_P0[0] + b1 * COMET_P1[0] + b2 * COMET_P2[0] + b3 * COMET_P3[0];
    out[1] = b0 * COMET_P0[1] + b1 * COMET_P1[1] + b2 * COMET_P2[1] + b3 * COMET_P3[1];
    out[2] = b0 * COMET_P0[2] + b1 * COMET_P1[2] + b2 * COMET_P2[2] + b3 * COMET_P3[2];
    return out;
  }
  function cometEasedToParam(s) {
    // inverse of 0.5 - 0.5 cos(π p): p = acos(1 - 2s) / π
    return Math.acos(1 - 2 * clamp01(s)) / PI;
  }
  const COMET_SHED = 24;
  const COMET_IMPACT = 8;
  const COMET_SPARKS = COMET_SHED + COMET_IMPACT;
  const cometSparkU = { uTime: { value: 0 }, uOpacity: { value: 1 } };
  let cometSparkEnd = T_COMET_END + 0.6;
  const cometSparks = (() => {
    const origin = new Float32Array(COMET_SPARKS * 3);
    const vel = new Float32Array(COMET_SPARKS * 3);
    const color = new Float32Array(COMET_SPARKS * 3);
    const birth = new Float32Array(COMET_SPARKS);
    const life = new Float32Array(COMET_SPARKS);
    const size = new Float32Array(COMET_SPARKS);
    const sd = new Float32Array(COMET_SPARKS);
    const tmp = [0, 0, 0];
    const pick = () => {
      const r = rng();
      return r < 0.5 ? P.ice : r < 0.8 ? P.frost : P.gold;
    };
    for (let i = 0; i < COMET_SPARKS; i++) {
      const impact = i >= COMET_SHED;
      const s = impact ? 1 : 0.16 + rng() * 0.83;
      bezierAt(s, tmp);
      const jx = (rng() - 0.5) * 0.18, jy = (rng() - 0.5) * 0.14, jz = (rng() - 0.5) * 0.18;
      origin[i * 3] = tmp[0] + jx;
      origin[i * 3 + 1] = tmp[1] + jy;
      origin[i * 3 + 2] = tmp[2] + jz;
      if (impact) {
        vel[i * 3] = (rng() - 0.5) * 2.4;
        vel[i * 3 + 1] = 0.55 + rng() * 1.55;
        vel[i * 3 + 2] = (rng() - 0.5) * 1.5;
        birth[i] = T_COMET_END - 0.01 + rng() * 0.03;
        life[i] = 0.48 + rng() * 0.42;
        size[i] = 0.028 + rng() * 0.026;
      } else {
        vel[i * 3] = (rng() - 0.5) * 1.9 + 0.18;
        vel[i * 3 + 1] = (rng() - 0.30) * 1.15;
        vel[i * 3 + 2] = (rng() - 0.5) * 1.10;
        birth[i] = T_COMET_START + cometEasedToParam(s) * T_COMET_SPAN + 0.01;
        life[i] = 0.55 + rng() * 0.55;
        size[i] = 0.017 + rng() * 0.028;
      }
      const c = pick();
      color[i * 3] = c.r; color[i * 3 + 1] = c.g; color[i * 3 + 2] = c.b;
      sd[i] = rng() * 100;
      const end = birth[i] + life[i];
      if (end > cometSparkEnd) cometSparkEnd = end;
    }
    cometSparkEnd += 0.06;
    const g = instancedQuad(
      ["aOrigin", "aVel", "aColor", "aBirth", "aLife", "aSize", "aSeed"],
      [
        { array: origin, size: 3 }, { array: vel, size: 3 }, { array: color, size: 3 },
        { array: birth, size: 1 }, { array: life, size: 1 }, { array: size, size: 1 }, { array: sd, size: 1 },
      ],
      COMET_SPARKS
    );
    const m = shaderMat(COMET_SPARK_VERT, SPARK_FRAG, cometSparkU, { depthTest: false });
    return reg(new THREE.Mesh(g, m), 9);
  })();

  // ─────────────────────────────────────────────────────────
  // 4) FROST-CRYSTAL SIGIL — one procedural XZ plane, polar SDF drawn in-shader
  // ─────────────────────────────────────────────────────────
  const sigilU = {
    uReveal: { value: 0 }, uOpacity: { value: 0 }, uPhase: { value: 0 }, uRip: { value: -1 },
    uHit: { value: new THREE.Vector2(0, 0) },
    uIce: { value: V3_ICE_DEEP }, uIcePale: { value: V3_ICE_PALE }, uFrost: { value: V3_FROST },
  };
  const sigil = (() => {
    const g = new THREE.PlaneGeometry(SIG_SIZE, SIG_SIZE, 1, 1);
    g.rotateX(-PI / 2);
    geos.push(g);
    const m = shaderMat(SIGIL_VERT, SIGIL_FRAG, sigilU, { depthTest: true });
    const mesh = reg(new THREE.Mesh(g, m), 2);
    mesh.position.set(0, GROUND_Y, 0);
    mesh.rotation.y = SIG_ROT0;
    return mesh;
  })();

  // ─────────────────────────────────────────────────────────
  // 5) SPIRAL RIBBON — two braided additive ribbons, pre-sampled tube path
  // ─────────────────────────────────────────────────────────
  const RIB_SEGS = 600;
  const RIB_HALF = [0.25, 0.18];
  const ribbonU = {
    uRamp: { value: rampTex },
    uHead: { value: 0 }, uTime: { value: 0 }, uFade: { value: 0 }, uOpacity: { value: 1 },
    uWhite: { value: V3_WHITE },
  };
  const ribbon = (() => {
    const NA = RIB_SEGS + 1;
    const sp = [new Float32Array(NA * 3), new Float32Array(NA * 3)];
    for (let k = 0; k < 2; k++) {
      const sgn = k === 0 ? 1 : -1;
      for (let i = 0; i < NA; i++) {
        const u = i / RIB_SEGS;
        const th = SP_TH0 + u * SP_TURNS * TAU;
        const rr = SP_R0 * Math.pow(1 - u, 1.08) * (1 + 0.10 * sin(PI * u));
        const nx = cos(th), nz = sin(th);
        const rho = 0.115 + 0.085 * sin(PI * u);
        const ph = u * SP_TWISTS * TAU + 0.55;
        const oc = rho * cos(ph) * sgn;
        const oy = rho * sin(ph) * sgn;
        const j = i * 3;
        sp[k][j] = nx * rr + nx * oc;
        sp[k][j + 1] = SP_Y0 + u * SP_RISE + oy;
        sp[k][j + 2] = nz * rr + nz * oc;
      }
    }
    const V = 2 * NA * 2;
    const pos = new Float32Array(V * 3);
    const tan = new Float32Array(V * 3);
    const aU = new Float32Array(V);
    const aSide = new Float32Array(V);
    const aStrand = new Float32Array(V);
    const aHalf = new Float32Array(V);
    const idx = new Uint16Array(2 * (NA - 1) * 6);
    let ii = 0;
    for (let k = 0; k < 2; k++) {
      const p = sp[k];
      for (let i = 0; i < NA; i++) {
        const j = i * 3;
        const ia = Math.max(0, i - 1) * 3;
        const ib = Math.min(NA - 1, i + 1) * 3;
        let tx = p[ib] - p[ia], ty = p[ib + 1] - p[ia + 1], tz = p[ib + 2] - p[ia + 2];
        const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
        tx /= tl; ty /= tl; tz /= tl;
        for (let s = 0; s < 2; s++) {
          const v = k * NA * 2 + i * 2 + s;
          pos[v * 3] = p[j]; pos[v * 3 + 1] = p[j + 1]; pos[v * 3 + 2] = p[j + 2];
          tan[v * 3] = tx; tan[v * 3 + 1] = ty; tan[v * 3 + 2] = tz;
          aU[v] = i / RIB_SEGS;
          aSide[v] = s === 0 ? -1 : 1;
          aStrand[v] = k;
          aHalf[v] = RIB_HALF[k];
        }
        if (i < RIB_SEGS) {
          const a = k * NA * 2 + i * 2;
          idx[ii++] = a; idx[ii++] = a + 1; idx[ii++] = a + 2;
          idx[ii++] = a + 1; idx[ii++] = a + 3; idx[ii++] = a + 2;
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aTan", new THREE.BufferAttribute(tan, 3));
    g.setAttribute("aU", new THREE.BufferAttribute(aU, 1));
    g.setAttribute("aSide", new THREE.BufferAttribute(aSide, 1));
    g.setAttribute("aStrand", new THREE.BufferAttribute(aStrand, 1));
    g.setAttribute("aHalf", new THREE.BufferAttribute(aHalf, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    geos.push(g);
    const m = shaderMat(RIBBON_VERT, RIBBON_FRAG, ribbonU);
    return reg(new THREE.Mesh(g, m), 7);
  })();

  // ─────────────────────────────────────────────────────────
  // 6) STARDUST — instanced motes + four-point glints riding the spiral
  // ─────────────────────────────────────────────────────────
  const DUST_COUNT = 380;
  const dustU = {
    uHead: { value: 0 }, uTime: { value: 0 }, uFade: { value: 0 }, uOpacity: { value: 1 },
  };
  const spiralDust = (() => {
    const aPos = new Float32Array(DUST_COUNT * 3);
    const aColor = new Float32Array(DUST_COUNT * 3);
    const aU = new Float32Array(DUST_COUNT);
    const aSize = new Float32Array(DUST_COUNT);
    const aSeed = new Float32Array(DUST_COUNT);
    const aKind = new Float32Array(DUST_COUNT);
    const rgb = [0, 0, 0];
    for (let i = 0; i < DUST_COUNT; i++) {
      const u = clamp01((i + rng() * 0.92) / DUST_COUNT);
      const th = SP_TH0 + u * SP_TURNS * TAU;
      const rr = SP_R0 * Math.pow(1 - u, 1.08) * (1 + 0.10 * sin(PI * u));
      const nx = cos(th), nz = sin(th);
      const tx = -sin(th), tz = cos(th);
      const spread = rng() < 0.14 ? 1.95 : 1.0;
      const orad = gauss(rng) * 0.190 * spread;
      const oy = gauss(rng) * 0.150 * spread;
      const ot = (rng() - 0.5) * 0.24 * spread;
      const cy = SP_Y0 + u * SP_RISE;
      aPos[i * 3] = nx * rr + nx * orad + tx * ot;
      aPos[i * 3 + 1] = cy + oy;
      aPos[i * 3 + 2] = nz * rr + nz * orad + tz * ot;
      aU[i] = u;
      const r = rng();
      if (r < 0.20) {
        aSize[i] = 0.085 + rng() * 0.115;
        aKind[i] = 1.0;
      } else {
        aSize[i] = 0.034 + Math.pow(rng(), 2.0) * 0.085;
        aKind[i] = 0.82;
      }
      aSeed[i] = rng();
      rampRGB(clamp01(u + (rng() - 0.5) * 0.08), rgb);
      if (rng() < 0.25) {
        rgb[0] += (V3_WHITE.x - rgb[0]) * 0.5;
        rgb[1] += (V3_WHITE.y - rgb[1]) * 0.5;
        rgb[2] += (V3_WHITE.z - rgb[2]) * 0.5;
      }
      aColor[i * 3] = rgb[0]; aColor[i * 3 + 1] = rgb[1]; aColor[i * 3 + 2] = rgb[2];
    }
    const g = instancedQuad(
      ["aPos", "aColor", "aU", "aSize", "aSeed", "aKind"],
      [
        { array: aPos, size: 3 }, { array: aColor, size: 3 }, { array: aU, size: 1 },
        { array: aSize, size: 1 }, { array: aSeed, size: 1 }, { array: aKind, size: 1 },
      ],
      DUST_COUNT
    );
    const m = shaderMat(DUST_VERT, DUST_FRAG, dustU, { depthTest: true });
    return reg(new THREE.Mesh(g, m), 8);
  })();

  // ─────────────────────────────────────────────────────────
  // 7) SIX-RAY FROST-STAR HEAD — the flying light that leads the spiral
  // ─────────────────────────────────────────────────────────
  const starHeadU = {
    uSize: { value: 1.02 },
    uSpin: { value: 0 }, uHeat: { value: 0 }, uOpacity: { value: 0 },
    uIce: { value: V3_ICE }, uFrost: { value: V3_FROST }, uGold: { value: V3_GOLD },
  };
  const spiralHead = reg(new THREE.Mesh(quadBase(), shaderMat(STAR_HEAD_VERT, STAR_HEAD_FRAG, starHeadU, { depthTest: false })), 12);
  spiralHead.position.set(0, SP_Y0, 0);

  // ─────────────────────────────────────────────────────────
  // 8) CROWN BLOOM — one restrained billboard: star flare + two gold rings + glint
  // ─────────────────────────────────────────────────────────
  const crownU = {
    uSize: { value: 2.6 },
    uT: { value: 0 }, uSpin: { value: 0 }, uOpacity: { value: 0 },
    uGold: { value: V3_GOLD }, uFrost: { value: V3_FROST },
  };
  const crownFlare = reg(new THREE.Mesh(quadBase(), shaderMat(CROWN_VERT, CROWN_FRAG, crownU, { depthTest: false })), 14);
  crownFlare.position.set(0, CROWN_Y, 0);

  // ─────────────────────────────────────────────────────────
  // 9) CROWN EMBERS — radial burst + slow falling gold dust (pooled in GPU)
  // ─────────────────────────────────────────────────────────
  const CROWN_BURST = 96;
  const CROWN_FALL = 42;
  const CROWN_SPARKS = CROWN_BURST + CROWN_FALL;
  const crownSparkU = {
    uAge: { value: -1 }, uTime: { value: 0 }, uOpacity: { value: 1 },
    uOrigin: { value: new THREE.Vector3(0, CROWN_Y, 0) },
  };
  let crownSparkEnd = T_CROWN + 1.6;
  const crownSparks = (() => {
    const aDir = new Float32Array(CROWN_SPARKS * 3);
    const aColor = new Float32Array(CROWN_SPARKS * 3);
    const aSpeed = new Float32Array(CROWN_SPARKS);
    const aSize = new Float32Array(CROWN_SPARKS);
    const aSeed = new Float32Array(CROWN_SPARKS);
    const aKind = new Float32Array(CROWN_SPARKS);
    const aDelay = new Float32Array(CROWN_SPARKS);
    const aLife = new Float32Array(CROWN_SPARKS);
    const aDrag = new Float32Array(CROWN_SPARKS);
    const aGrav = new Float32Array(CROWN_SPARKS);
    for (let i = 0; i < CROWN_SPARKS; i++) {
      const fall = i >= CROWN_BURST;
      let dx, dy, dz;
      if (fall) {
        const a = rng() * TAU;
        dx = cos(a) * 0.55;
        dy = 0.08 + rng() * 0.55;
        dz = sin(a) * 0.30;
        const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        dx /= dl; dy /= dl; dz /= dl;
        aSpeed[i] = 0.30 + rng() * 0.55;
        aSize[i] = 0.038 + Math.pow(rng(), 1.6) * 0.075;
        aKind[i] = rng() < 0.30 ? 1.0 : 0.78;
        aDelay[i] = 0.12 + rng() * 0.22;
        aLife[i] = 1.40 + rng() * 0.72;
        aDrag[i] = 0.9 + rng() * 0.7;
        aGrav[i] = 0.22 + rng() * 0.26;
      } else {
        const a = rng() * TAU;
        const ry = (rng() - 0.5) * 0.9;
        dx = cos(a); dy = ry + 0.10; dz = sin(a) * 0.6;
        const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        dx /= dl; dy /= dl; dz /= dl;
        aSpeed[i] = 1.3 + Math.pow(rng(), 1.4) * 3.2;
        aSize[i] = 0.040 + Math.pow(rng(), 1.7) * 0.120;
        aKind[i] = rng() < 0.28 ? 1.0 : 0.78;
        aDelay[i] = rng() * 0.085;
        aLife[i] = 0.70 + rng() * 0.92;
        aDrag[i] = 2.0 + rng() * 1.3;
        aGrav[i] = 0.22 + rng() * 0.38;
      }
      aDir[i * 3] = dx; aDir[i * 3 + 1] = dy; aDir[i * 3 + 2] = dz;
      const goldK = rng();
      scratchColor.copy(goldK < 0.55 ? P.gold : goldK < 0.82 ? P.goldPale : P.frost);
      aColor[i * 3] = scratchColor.r; aColor[i * 3 + 1] = scratchColor.g; aColor[i * 3 + 2] = scratchColor.b;
      aSeed[i] = rng();
      const end = T_CROWN + aDelay[i] + aLife[i];
      if (end > crownSparkEnd) crownSparkEnd = end;
    }
    crownSparkEnd = Math.min(T_DURATION - 0.03, crownSparkEnd + 0.05);
    const g = instancedQuad(
      ["aDir", "aColor", "aSpeed", "aSize", "aSeed", "aKind", "aDelay", "aLife", "aDrag", "aGrav"],
      [
        { array: aDir, size: 3 }, { array: aColor, size: 3 }, { array: aSpeed, size: 1 },
        { array: aSize, size: 1 }, { array: aSeed, size: 1 }, { array: aKind, size: 1 },
        { array: aDelay, size: 1 }, { array: aLife, size: 1 }, { array: aDrag, size: 1 },
        { array: aGrav, size: 1 },
      ],
      CROWN_SPARKS
    );
    const m = shaderMat(CROWN_SPARK_VERT, SPARK_FRAG, crownSparkU, { depthTest: true });
    return reg(new THREE.Mesh(g, m), 15);
  })();

  // ── visibility helpers ───────────────────────────────────
  function hideLayers() {
    cometTrail.visible = false;
    cometHead.visible = false;
    cometSparks.visible = false;
    sigil.visible = false;
    ribbon.visible = false;
    spiralDust.visible = false;
    spiralHead.visible = false;
    crownFlare.visible = false;
    crownSparks.visible = false;
  }
  hideLayers();

  // ─────────────────────────────────────────────────────────
  // update(elapsed) — pure function of elapsed seconds; zero allocations
  // ─────────────────────────────────────────────────────────
  function update(elapsed) {
    if (disposed) return;
    const tm = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    if (tm < T_COMET_START || tm >= T_DURATION) {
      group.visible = false;
      hideLayers();
      return;
    }
    group.visible = true;

    // ── 1 · comet (0.15 → 1.55 s)
    let cp = (tm - T_COMET_START) / T_COMET_SPAN;
    cp = cp < 0 ? 0 : cp > 1 ? 1 : cp;
    const cs = 0.5 - 0.5 * cos(PI * cp);
    const om = 1 - cs;
    const q0 = om * om * om, q1 = 3 * om * om * cs, q2 = 3 * om * cs * cs, q3 = cs * cs * cs;
    const bx = q0 * COMET_P0[0] + q1 * COMET_P1[0] + q2 * COMET_P2[0] + q3 * COMET_P3[0];
    const by = q0 * COMET_P0[1] + q1 * COMET_P1[1] + q2 * COMET_P2[1] + q3 * COMET_P3[1];
    const bz = q0 * COMET_P0[2] + q1 * COMET_P1[2] + q2 * COMET_P2[2] + q3 * COMET_P3[2];
    const d0 = 3 * om * om, d1 = 6 * om * cs, d2 = 3 * cs * cs;

    const trailOn = tm <= T_COMET_END + 0.36;
    cometTrail.visible = trailOn;
    if (trailOn) {
      cometTrailU.uHead.value = cs;
      cometTrailU.uOpacity.value = sstep(T_COMET_START, T_COMET_START + 0.06, tm) * (1 - sstep(T_COMET_END, T_COMET_END + 0.34, tm));
      cometTrailU.uTime.value = tm;
    }
    const headOn = tm < T_COMET_END + 0.16;
    cometHead.visible = headOn;
    if (headOn) {
      cometHeadU.uPos.value.set(bx, by, bz);
      cometHeadU.uVel.value.set(
        d0 * (COMET_P1[0] - COMET_P0[0]) + d1 * (COMET_P2[0] - COMET_P1[0]) + d2 * (COMET_P3[0] - COMET_P2[0]),
        d0 * (COMET_P1[1] - COMET_P0[1]) + d1 * (COMET_P2[1] - COMET_P1[1]) + d2 * (COMET_P3[1] - COMET_P2[1]),
        d0 * (COMET_P1[2] - COMET_P0[2]) + d1 * (COMET_P2[2] - COMET_P1[2]) + d2 * (COMET_P3[2] - COMET_P2[2])
      );
      cometHeadU.uOpacity.value = sstep(T_COMET_START, T_COMET_START + 0.07, tm) * (1 - sstep(T_COMET_END + 0.005, T_COMET_END + 0.15, tm));
      cometHeadU.uTime.value = tm;
    }
    cometSparks.visible = tm <= cometSparkEnd;
    cometSparkU.uTime.value = tm;

    // ── 2 · frost-crystal sigil (1.05 → 2.65 s)
    const sigilOn = tm >= T_SIGIL_START && tm < T_SIGIL_END;
    sigil.visible = sigilOn;
    if (sigilOn) {
      const grow = easeOutCubic(clamp01((tm - T_SIGIL_START) / 0.80));
      const settle = clamp01((tm - T_SIGIL_START - 0.80) / 0.55);
      const sc = 0.56 + 0.44 * grow + 0.012 * sin(PI * settle);
      sigil.scale.set(sc, 1, sc);
      const ry = SIG_ROT0 + 0.62 * easeOutCubic(clamp01((tm - T_SIGIL_START) / 1.60));
      sigil.rotation.y = ry;
      sigilU.uReveal.value = grow;
      sigilU.uPhase.value = tm - T_SIGIL_START;
      sigilU.uOpacity.value = sstep(T_SIGIL_START, T_SIGIL_START + 0.12, tm) * (1 - sstep(T_SIGIL_END - 0.48, T_SIGIL_END, tm));
      if (tm < T_COMET_END) {
        sigilU.uRip.value = -1;
      } else {
        sigilU.uRip.value = clamp01((tm - T_COMET_END) / 0.62);
        const cr = cos(ry), sr = sin(ry);
        sigilU.uHit.value.set((HIT_X * cr - HIT_Z * sr) / SIG_HALF, -(HIT_X * sr + HIT_Z * cr) / SIG_HALF);
      }
    }

    // ── 3 · spiral light (2.2 → 5.75 s) + residual fade (→ 6.85 s)
    let stp = (tm - T_SPIRAL_START) / T_SPIRAL_SPAN;
    stp = stp < 0 ? 0 : stp > 1 ? 1 : stp;
    const hu = 0.5 - 0.5 * cos(PI * stp);
    const loopOn = tm >= T_SPIRAL_START && tm < T_SPIRAL_END;
    spiralHead.visible = loopOn;
    if (loopOn) {
      const th = SP_TH0 + hu * SP_TURNS * TAU;
      const rr = SP_R0 * Math.pow(1 - hu, 1.08) * (1 + 0.10 * sin(PI * hu));
      spiralHead.position.set(cos(th) * rr, SP_Y0 + hu * SP_RISE, sin(th) * rr);
      starHeadU.uSpin.value = 0.35 + (tm - T_SPIRAL_START) * 1.35;
      starHeadU.uHeat.value = sstep(0.50, 0.99, hu);
      starHeadU.uOpacity.value = sstep(T_SPIRAL_START, T_SPIRAL_START + 0.10, tm);
      starHeadU.uSize.value = 1.02 + 0.05 * sin(tm * 15.0);
    }
    const fadeP = clamp01((tm - (T_SPIRAL_END + 0.06)) / (T_TRAIL_FADE_END - 0.03 - (T_SPIRAL_END + 0.06)));
    const ribOn = tm > T_SPIRAL_START && tm < T_TRAIL_FADE_END && hu > 0.0001;
    ribbon.visible = ribOn;
    spiralDust.visible = ribOn;
    if (ribOn) {
      ribbonU.uHead.value = hu;
      ribbonU.uFade.value = fadeP;
      ribbonU.uTime.value = tm;
      dustU.uHead.value = hu;
      dustU.uFade.value = fadeP;
      dustU.uTime.value = tm;
    }

    // ── 4 · crown bloom (5.75 s → settling, last embers before 8.4 s)
    const ct = tm - T_CROWN;
    const crownOn = ct >= 0 && ct < 1.9;
    crownFlare.visible = crownOn;
    if (crownOn) {
      crownU.uT.value = ct;
      crownU.uSpin.value = 0.36 + ct * 0.26;
      crownU.uOpacity.value = 1 - sstep(1.25, 1.85, ct);
    }
    const cspOn = ct >= 0 && tm < crownSparkEnd;
    crownSparks.visible = cspOn;
    if (cspOn) {
      crownSparkU.uAge.value = ct;
      crownSparkU.uTime.value = tm;
    }
  }

  function reset() {
    if (disposed) return;
    // everything is derived from elapsed, so a rewind is just "apply t = 0"
    update(0);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (group.parent) group.parent.remove(group);
    for (let i = 0; i < geos.length; i++) geos[i].dispose();
    for (let i = 0; i < mats.length; i++) mats[i].dispose();
    for (let i = 0; i < texs.length; i++) texs[i].dispose();
    geos.length = 0;
    mats.length = 0;
    texs.length = 0;
    group.clear();
    hideLayers();
    group.visible = false;
  }

  return { group, update, reset, dispose };
}

export default createEntranceFx;
