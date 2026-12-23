import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { t, getLang, setLang, applyI18n } from "./i18n.js";
import { savePhoto, loadPhotos, clearPhotos, deletePhoto } from "./store.js";
import { Music } from "./music.js";
import { HandTracker } from "./hands.js";
import { createDemoMemories } from "./demo-gallery.js";
import { createMeteorField } from "./meteor-field.js";
import { createOrnamentKit } from "./ornament-kit.js";
import { ENTRANCE, createEntranceFx } from "./entrance.js";
import { paintValleyBackdrop, createAuroraOverlay } from "./valley-sky.js";
import { createWinterFauna } from "./winter-fauna.js";
import { createGiftRibbon } from "./gift-ribbon.js";
import { createSkyFireworks } from "./sky-fireworks.js";
import { createStarSnowfall } from "./star-snowfall.js";
import { createPinchFocusState, stepPinchFocus } from "./gesture-focus.js";
import { createPhotoSwipeState, stepPhotoSwipe } from "./gesture-swipe.js";
import { buildBoughField, boughCountForTier } from "./fir-boughs.js";
import { createStarAltar } from "./star-altar.js";
import { packGiftHtml } from "./gift-export.js";
import {
  PHOTO_TITLE_MAX,
  normalizePhotoTitle,
  normalizePhotoDate,
  photoDateToInput,
  photoDateFromInput,
  createUploadPhotoMeta,
  resolveStoredPhotoMeta,
} from "./photo-meta.js";
import {
  createFilmSchedule,
  durationForPhotoCount,
  filmBeatAt,
  isShowcaseTime,
  showcasePhotoIndex,
  drawPhotoShowcase,
  FILM_FINALE_TILT_DURATION,
  finaleCameraPullbackForCount,
} from "./film-showcase.js";
import { drawFilmFinaleTitle } from "./film-finale.js";

// ─────────────────────────────────────────────────────────────
// 星愿来信 · Starlit Letters
// A memory tree made of winter light. Built on ideas and a few
// proven local-asset patterns from yzh888/starlit-memories (MIT);
// scene, tree, interface copy, wishes and export are original.
// ─────────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);
const on = (id, type, handler, options) => $(id)?.addEventListener(type, handler, options);
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const TAU = Math.PI * 2;
const params = new URLSearchParams(location.search);
// A self-contained HTML gift boots this same app with its frozen, read-only
// payload already present. The normal site never defines this global.
const GIFT = globalThis.__STARLIT_GIFT__ && typeof globalThis.__STARLIT_GIFT__ === "object" ? globalThis.__STARLIT_GIFT__ : null;
const giftMode = !!GIFT;
const giftPrefs = (GIFT && GIFT.prefs && typeof GIFT.prefs === "object") ? GIFT.prefs : {};
if (giftMode) document.body.classList.add("gift-mode");
const prefersReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = matchMedia("(pointer: coarse)").matches;
const mobileAtBoot = coarse || innerWidth < 760;

const TREE = { base: -5, height: 11.2, radius: 4.28, tiers: 9, branches: 14 };
const GALAXY_TILT = 0.44;
// v1.8.1: new uploads/albums top out at 16 photos so the flat finale stays
// readable and short. Old local albums could hold up to 24: restore/render
// them in full so nothing disappears, block adding more, and ask the user to
// take a few down before exporting a film or HTML gift (see the guards below).
const MAX_PHOTOS = 16;
const LEGACY_PHOTOS_LIMIT = 24;
const MAX_WISHES = 12;
const UPLOAD_LIMIT = 24 * 1024 * 1024;

const QUALITY = {
  high: { count: 52000, snow: 2000, sparkles: 1700, dpr: 2 },
  balanced: { count: 27000, snow: 1300, sparkles: 800, dpr: 1.4 },
  low: { count: 12500, snow: 700, sparkles: 360, dpr: 1 },
};

const COL = {
  snow: new THREE.Color("#f3f8ff"),
  ice: new THREE.Color("#b7d9f5"),
  sky: new THREE.Color("#78baf3"),
  blue: new THREE.Color("#4275e1"),
  deep: new THREE.Color("#3f54b8"),
  violet: new THREE.Color("#9d8eff"),
  gold: new THREE.Color("#ffd69b"),
  amber: new THREE.Color("#ffb96c"),
  rose: new THREE.Color("#ff7599"),
  berry: new THREE.Color("#cc4d6c"),
  champagne: new THREE.Color("#ffe7b6"),
  ruby: new THREE.Color("#ff536f"),
  cyan: new THREE.Color("#79e5ff"),
  turquoise: new THREE.Color("#3dd8c0"),
  emerald: new THREE.Color("#43dc9c"),
  orchid: new THREE.Color("#bb9bff"),
  orange: new THREE.Color("#ff9a54"),
  pineDeep: new THREE.Color("#075a38"),
  pineMid: new THREE.Color("#169b58"),
  pineLight: new THREE.Color("#5ad98a"),
};

const INTRO_TIMELINE = {
  duration: ENTRANCE.duration,
  treeStart: 2.15,
  treeEnd: 5.95,
  crownStart: 5.38,
  crownEnd: 6.3,
  giftStart: 5.95,
  giftEnd: 7.02,
  photoStart: 6.0,
  photoEnd: 7.5,
  wishStart: 6.35,
  wishEnd: 7.4,
  uiStart: 7.0,
  controlsAt: 8.15,
};

// Eight drifting stardust spirits. Click or carry one into the fir to melt
// its colour into that height of the branches. All art is our own.
const MAX_STARDUST = 8;
const STARDUST_KEY = "xw-stardust-v2";
const STARDUST_PALETTE = Object.freeze([
  { id: "silver", name: "月银", tint: "#E2EEFF", defaultY: 0.84, at: [0.20, 0.21], mobileAt: [0.065, 0.205], phase: 0.4 },
  { id: "mist", name: "雾蓝", tint: "#9BDDFF", defaultY: 0.67, at: [0.125, 0.33], mobileAt: [0.935, 0.215], phase: 1.7 },
  { id: "rose", name: "烟粉", tint: "#FFADC2", defaultY: 0.48, at: [0.245, 0.45], mobileAt: [0.065, 0.345], phase: 3.1 },
  { id: "apricot", name: "杏桃", tint: "#FFC3A0", defaultY: 0.36, at: [0.14, 0.54], mobileAt: [0.935, 0.355], phase: 4.4 },
  { id: "amber", name: "琥珀", tint: "#FFD181", defaultY: 0.27, at: [0.82, 0.21], mobileAt: [0.065, 0.485], phase: 5.6 },
  { id: "emerald", name: "翡翠", tint: "#64E8A5", defaultY: 0.18, at: [0.905, 0.31], mobileAt: [0.935, 0.495], phase: 2.3 },
  { id: "iris", name: "鸢尾", tint: "#B9A4FF", defaultY: 0.58, at: [0.79, 0.44], mobileAt: [0.065, 0.605], phase: 0.9 },
  { id: "berry", name: "莓果", tint: "#FF718E", defaultY: 0.74, at: [0.905, 0.55], mobileAt: [0.935, 0.625], phase: 3.9 },
]);
const stardustColorById = new Map(STARDUST_PALETTE.map((d) => [d.id, new THREE.Color(d.tint)]));
const stardustById = new Map(STARDUST_PALETTE.map((d) => [d.id, d]));
const stardustDrops = loadStardustDrops();
const stardustView = {
  layer: null,
  ghost: null,
  motes: [],
  hoveredId: null,
  pointer: null,
  live: false,
  hinted: false,
};
function loadStardustDrops() {
  try {
    const raw = giftMode ? (Array.isArray(GIFT.stardustDrops) ? GIFT.stardustDrops : []) : JSON.parse(localStorage.getItem(STARDUST_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((d) => d && stardustColorById.has(d.id) && Number.isFinite(d.y))
      .slice(0, MAX_STARDUST)
      .map((d) => ({ id: d.id, y: clamp(d.y, 0.06, 0.96), strength: 1, from: "saved" }));
  } catch {
    return [];
  }
}

const introInitiallyWanted = !(
  params.has("skipintro") ||
  params.has("clean") ||
  prefersReduced() ||
  (!giftMode && sessionStorage.getItem("xw-intro-seen") === "1" && !params.has("intro"))
);

let qualityMode = giftMode ? (["auto", "high", "balanced", "low"].includes(giftPrefs.quality) ? giftPrefs.quality : "auto") : (localStorage.getItem("xw-quality") || "auto");
let activeTierName = qualityMode === "auto" ? (mobileAtBoot ? "balanced" : "high") : qualityMode;
if (!QUALITY[activeTierName]) activeTierName = mobileAtBoot ? "balanced" : "high";
if (prefersReduced()) activeTierName = activeTierName === "high" ? "balanced" : activeTierName;
let activeTier = QUALITY[activeTierName];
let autoDprScale = 1;

const bootMode = giftMode ? (giftPrefs.mode === "galaxy" ? "galaxy" : "tree") : (params.get("mode") === "galaxy" ? "galaxy" : "tree");
const state = {
  mode: bootMode,
  mix: bootMode === "galaxy" ? 1 : 0,
  intro: introInitiallyWanted ? 0 : 1,
  introElapsed: introInitiallyWanted ? 0 : INTRO_TIMELINE.duration,
  forceIntro: false,
  introUiShown: !introInitiallyWanted,
  introChromeOn: introInitiallyWanted,
  introSeenMarked: !introInitiallyWanted,
  introWishReveal: 1,
  introStarted: performance.now(),
  introDuration: INTRO_TIMELINE.duration,
  focused: null,
  hovered: null,
  lastHandAt: 0,
  pointerActive: false,
  pointerStrength: 0,
  panelOpen: false,
  modalOpen: false,
  modal: null,
  film: null,
  exporting: false,
  autoRotate: (giftMode ? giftPrefs.autoRotate !== false : localStorage.getItem("xw-autorotate") !== "0") && !prefersReduced(),
  qualityNoticeShown: false,
  wishBurstAt: 0,
  filmWish: 0,
  beat: 0,
  scatterPulse: 0,
  lastModeForPulse: bootMode,
  uiClean: false,
  lastFocus: null,
};

// ─────────────────────────────────────────────────────────────
// Small utilities & deterministic randomness
// ─────────────────────────────────────────────────────────────
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gaussFrom(rng) {
  return (rng() + rng() + rng() - 1.5) / 1.5;
}
function smoothstep(x) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}
function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
function isTypingTarget(el) {
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}
function setText(el, text) {
  if (el) el.textContent = text;
}
function toast(message, placement = "") {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("toast--high", placement === "high");
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
}

// ─────────────────────────────────────────────────────────────
// Renderer & scene
// ─────────────────────────────────────────────────────────────
const canvas = $("scene");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
} catch (err) {
  const msg = "这台设备的浏览器没有启用 WebGL，3D 圣诞树无法点亮。请换用最新版 Chrome 或 Edge，并打开硬件加速。";
  const loader = $("loader");
  if (loader) {
    const p = loader.querySelector("p");
    if (p) p.textContent = msg;
    loader.classList.add("show");
  }
  throw err;
}
renderer.setClearColor("#050816", 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const photoScene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(41, innerWidth / innerHeight, 0.1, 320);

camera.position.set(0, mobileAtBoot ? 2.0 : 2.3, mobileAtBoot ? 31 : 26.4);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, mobileAtBoot ? 0.18 : 0.6, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.enablePan = false;
controls.rotateSpeed = 0.58;
controls.zoomSpeed = 0.65;
controls.minDistance = 8.5;
controls.maxDistance = 38;
controls.minPolarAngle = 0.42;
controls.maxPolarAngle = Math.PI * 0.79;
controls.autoRotate = state.autoRotate;
controls.autoRotateSpeed = 0.4;
controls.update();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.58, 0.27);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// A painted night-sky backplate, regenerated for the current aspect. It is
// intentionally restrained: the tree and the snow should stay the brightest thing.
let backdropTexture = null;
let backdropAspect = 0;
function makeBackdropTexture(aspect) {
  // v1.2 hybrid art direction: the far valley is an original 2D illustration,
  // painted once at resize into the scene background; real-time Three.js only
  // adds the moving aurora/fireworks/light layers above it.
  const c = document.createElement("canvas");
  const long = activeTierName === "low" ? 1280 : activeTierName === "balanced" ? 1536 : 1920;
  if (aspect >= 1) {
    c.width = long;
    c.height = Math.max(360, Math.round(long / aspect));
  } else {
    c.height = long;
    c.width = Math.max(360, Math.round(long * aspect));
  }
  paintValleyBackdrop(c, { quality: activeTierName, seed: 20261225 });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
function refreshBackdrop(force = false, width = innerWidth, height = innerHeight) {
  const aspect = width / height;
  if (!force && Math.abs(aspect - backdropAspect) < 0.035) return;
  backdropAspect = aspect;
  const next = makeBackdropTexture(aspect);
  scene.background = next;
  if (backdropTexture) backdropTexture.dispose();
  backdropTexture = next;
}
refreshBackdrop(true);

// Shared dot/glow textures.
function dotTexture(size = 64) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.8)");
  grad.addColorStop(0.56, "rgba(255,255,255,0.22)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const DOT_TEX = dotTexture(64);

function starPointTexture(size = 96) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.translate(size / 2, size / 2);
  let grad = g.createRadialGradient(0, 0, 0, 0, 0, size * 0.48);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.12, "rgba(255,255,255,0.95)");
  grad.addColorStop(0.34, "rgba(255,255,255,0.3)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, size * 0.48, 0, TAU);
  g.fill();
  g.globalCompositeOperation = "lighter";
  const ray = (scaleX, scaleY, alpha) => {
    g.save();
    g.scale(scaleX, scaleY);
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, size * 0.5);
    rg.addColorStop(0, `rgba(255,255,255,${alpha})`);
    rg.addColorStop(0.3, `rgba(255,246,218,${alpha * 0.7})`);
    rg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = rg;
    g.beginPath();
    g.arc(0, 0, size * 0.5, 0, TAU);
    g.fill();
    g.restore();
  };
  ray(1, 0.045, 0.9);
  ray(0.045, 1, 0.95);
  ray(0.62, 0.03, 0.46);
  ray(0.03, 0.62, 0.46);
  g.rotate(Math.PI / 4);
  ray(0.58, 0.022, 0.28);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const STAR_TEX = starPointTexture(128);
const stardustPulse = {
  sprite: new THREE.Sprite(new THREE.SpriteMaterial({
    map: STAR_TEX,
    color: 0xffffff,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    opacity: 0,
    toneMapped: false,
  })),
  age: 99,
  life: 1.1,
};
stardustPulse.sprite.visible = false;
stardustPulse.sprite.renderOrder = 5;
scene.add(stardustPulse.sprite);

// ─────────────────────────────────────────────────────────────
// Tree dust ↔ Galaxy — one GPU buffer, procedural whorled fir
// ─────────────────────────────────────────────────────────────
const particleUniforms = {
  uMix: { value: state.mix },
  uTime: { value: 0 },
  uBeat: { value: 0 },
  uScale: { value: 100 },
  uDim: { value: 1 },
  uTilt: { value: GALAXY_TILT },
  uIntro: { value: state.intro },
  uPointer: { value: new THREE.Vector3(0, 0, 0) },
  uPointerStrength: { value: 0 },
  uFlash: { value: 0 },
  uTintColor: { value: Array.from({ length: MAX_STARDUST }, () => new THREE.Color(0, 0, 0)) },
  uTintY: { value: new Float32Array(MAX_STARDUST) },
  uTintStrength: { value: new Float32Array(MAX_STARDUST) },
};

const particleMaterial = new THREE.ShaderMaterial({
  uniforms: particleUniforms,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    attribute vec3 aTree;
    attribute vec3 aGalaxy;
    attribute vec3 aColorA;
    attribute vec3 aColorB;
    attribute float aSize;
    attribute float aRand;
    attribute float aHeight;
    uniform float uMix, uTime, uBeat, uScale, uTilt, uIntro, uPointerStrength, uFlash;
    uniform vec3 uPointer;
    uniform vec3 uTintColor[8];
    uniform float uTintY[8];
    uniform float uTintStrength[8];
    varying vec3 vColor;
    varying float vAlpha;
    mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
    void main() {
      vec3 g = aGalaxy;
      float rr = length(g.xz);
      g.xz = rot(uTime * 0.235 / (1.0 + rr * 0.20)) * g.xz;
      g.yz = rot(uTilt) * g.yz;

      float d = clamp(uMix * 1.60 - aRand * 0.60, 0.0, 1.0);
      float m = d * d * (3.0 - 2.0 * d);
      vec3 p = mix(aTree, g, m);
      float wave = sin(m * 3.14159265);
      p.xz = rot(wave * (0.55 + aRand * 1.65) + wave * wave * (aRand - 0.5) * 1.35) * p.xz;
      p.xz *= 1.0 + wave * (0.11 + 0.16 * aRand);
      p.y += wave * (aRand - 0.36) * (5.0 + 2.0 * aRand) + wave * wave * 1.25;

      // Intro: the frost star climbs from the base; each branch tier wakes
      // bottom-up, its dust spiralling inward out of a loose column of light.
      float sg = clamp(uIntro * 1.34 - (aHeight * 0.80 + aRand * 0.20), 0.0, 1.0);
      float grow = sg * sg * (3.0 - 2.0 * sg);
      float seedSpin = (1.0 - grow) * (1.8 + aRand * 2.7) * (0.25 + aHeight);
      vec3 seedPos = aTree;
      seedPos.xz = rot(seedSpin) * aTree.xz * (1.22 + (1.0 - grow) * 0.25);
      seedPos.y = aTree.y - (1.0 - grow) * (1.8 + aRand * 2.4);
      p = mix(seedPos, p, grow);

      // Idle breath.
      p += 0.032 * vec3(sin(uTime * 0.82 + aRand * 47.0), cos(uTime * 0.68 + aRand * 31.0), sin(uTime * 0.6 + aRand * 26.0));

      // A small tactile surprise: near the pointer, motes lean away and return.
      float pd = length(p.xy - uPointer.xy);
      float push = smoothstep(1.45, 0.05, pd) * uPointerStrength * (1.0 - uMix * 0.86) * grow;
      p.xy += normalize(p.xy - uPointer.xy + vec2(0.0001)) * push * 0.62;
      p.z += push * 0.42;

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float tw = 0.62 + 0.38 * sin(uTime * (1.0 + aRand * 3.3) + aRand * 63.0);
      float pop = 1.0 + m * (0.10 + 0.18 * aRand) + uFlash * 0.22 * aRand;
      gl_PointSize = min(38.0, aSize * uScale * (0.80 + 0.36 * tw) * (1.0 + uBeat * 0.46 * aRand) * pop / max(1.0, -mv.z));
      gl_Position = projectionMatrix * mv;
      // Interactive stardust: each colour drop melts into a soft band of the fir.
      vec3 treeColor = aColorA;
      for (int i = 0; i < 8; i++) {
        float dy = aHeight - uTintY[i];
        float band = exp(-dy * dy * 24.0) * uTintStrength[i];
        vec3 dyed = max(treeColor * 0.78, uTintColor[i] * 0.92) + uTintColor[i] * 0.075;
        treeColor = mix(treeColor, dyed, clamp(band * 0.62, 0.0, 0.76));
      }
      vColor = mix(treeColor, aColorB, m) * (1.0 + m * 0.10 + uFlash * 0.18);
      vAlpha = (0.44 + 0.56 * tw) * (0.30 + 0.70 * grow) * smoothstep(0.0, 0.22, grow) * (1.0 + uFlash * 0.15);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uDim;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      float r = length(gl_PointCoord - 0.5);
      if (r > 0.5) discard;
      float halo = pow(smoothstep(0.5, 0.0, r), 1.7);
      float core = pow(smoothstep(0.19, 0.0, r), 2.2);
      vec3 col = vColor * (0.70 + 1.14 * core);
      gl_FragColor = vec4(col, halo * vAlpha * uDim * (0.64 + 0.36 * core));
    }
  `,
});

function writeColor(arr, offset, c, brightness = 1) {
  arr[offset] = c.r * brightness;
  arr[offset + 1] = c.g * brightness;
  arr[offset + 2] = c.b * brightness;
}

let boughField = null;

function buildParticleGeometry(count, tier = "high") {
  const rng = mulberry32(20261225 ^ count);
  // v1.3: keep the original seeded dust field untouched (same first indices and
  // colours), then append authored fir-bough needles into the SAME buffer. They
  // therefore inherit the whole morph shader: grow, scatter, swirl and return
  // with no separate rigid mesh that could ever be left behind.
  const boughCount = boughCountForTier(tier);
  boughField = buildBoughField({ count: boughCount, tree: TREE, seed: 20261225, quality: tier });
  const total = count + boughCount;
  const aTree = new Float32Array(total * 3);
  const aGalaxy = new Float32Array(total * 3);
  const aColorA = new Float32Array(total * 3);
  const aColorB = new Float32Array(total * 3);
  const aSize = new Float32Array(total);
  const aRand = new Float32Array(total);
  const aHeight = new Float32Array(total);

  const ornRng = mulberry32(710025);
  const ornaments = Array.from({ length: 68 }, (_, i) => {
    const u = 0.055 + ornRng() * 0.82;
    const a = i * 2.39996 + 0.68;
    const rr = TREE.radius * Math.pow(1 - u, 0.96) * (0.82 + 0.16 * ornRng());
    return { x: Math.cos(a) * rr, y: TREE.base + u * TREE.height, z: Math.sin(a) * rr, u };
  });
  const galaxyWarm = [COL.gold, COL.champagne, COL.amber, COL.rose, COL.snow];
  const galaxyJewel = [COL.cyan, COL.emerald, COL.turquoise, COL.orchid, COL.ruby];
  const galaxyOuter = [COL.turquoise, COL.emerald, COL.cyan, COL.blue, COL.violet, COL.berry, COL.gold];
  const galaxyHalo = [COL.orchid, COL.cyan, COL.rose, COL.gold, COL.turquoise, COL.blue];
  const baublePalette = [COL.ruby, COL.gold, COL.champagne, COL.cyan, COL.emerald, COL.orchid, COL.rose, COL.orange];
  const tmpColor = new THREE.Color();
  const pick = (arr, r) => arr[Math.max(0, Math.min(arr.length - 1, Math.floor(r * arr.length)))];

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const kindRoll = rng();
    let x = 0, y = 0, z = 0, size = 0.5;
    let color = COL.ice, bright = 0.8;

    if (kindRoll < 0.655) {
      // Whorled, drooping fir branches: jewel-green body with frost tips and tiny colour lights.
      const ti = Math.floor(rng() * TREE.tiers);
      const u = (ti + 0.075 + rng() * 0.82) / TREE.tiers;
      const tierR = TREE.radius * Math.pow(1 - u * 0.95, 0.94) * (0.95 + 0.055 * Math.sin(ti * 2.1));
      const b = Math.floor(rng() * TREE.branches);
      const ang = b * (TAU / TREE.branches) + ti * 0.61;
      const s = Math.pow(rng(), 0.62);
      const a = ang + gaussFrom(rng) * 0.115 * (0.36 + s);
      const rr = tierR * s * (0.93 + 0.1 * rng());
      x = Math.cos(a) * rr;
      z = Math.sin(a) * rr;
      y = TREE.base + u * TREE.height - 0.3 * s * s + gaussFrom(rng) * 0.055;
      size = 0.34 + rng() * 0.58 + (s > 0.84 ? rng() * 0.3 : 0);
      const cr = rng();
      const tip = s > 0.84;
      if (cr < 0.855) {
        const gr = rng();
        color = gr < 0.34 ? COL.pineDeep : gr < 0.8 ? COL.pineMid : COL.pineLight;
        bright = 0.54 + rng() * 0.44 + (tip ? 0.08 : 0);
      } else if (cr < 0.898) {
        color = COL.ice; bright = 0.50 + rng() * 0.34;
      } else if (cr < 0.926) {
        color = COL.snow; bright = 0.56 + rng() * 0.34;
      } else if (cr < 0.952) {
        color = COL.gold; bright = 0.80 + rng() * 0.28;
      } else if (cr < 0.970) {
        color = COL.cyan; bright = 0.62 + rng() * 0.28;
      } else if (cr < 0.983) {
        color = COL.ruby; bright = 0.62 + rng() * 0.28;
      } else if (cr < 0.991) {
        color = COL.emerald; bright = 0.62 + rng() * 0.28;
      } else if (cr < 0.996) {
        color = COL.orchid; bright = 0.58 + rng() * 0.26;
      } else {
        color = COL.champagne; bright = 0.82 + rng() * 0.24;
      }
    } else if (kindRoll < 0.79) {
      // Deep fir interior — keeps the body grounded in green even when the lights bloom.
      const u = 1 - Math.sqrt(rng());
      const a = rng() * TAU;
      const rr = TREE.radius * (1 - u) * (0.2 + 0.68 * Math.sqrt(rng()));
      x = Math.cos(a) * rr;
      z = Math.sin(a) * rr;
      y = TREE.base + u * TREE.height + gaussFrom(rng) * 0.06;
      size = 0.28 + rng() * 0.44;
      const gr = rng();
      color = gr < 0.42 ? COL.pineDeep : gr < 0.9 ? COL.pineMid : gr < 0.96 ? COL.pineLight : gr < 0.985 ? COL.gold : COL.ice;
      bright = 0.28 + rng() * 0.34;
    } else if (kindRoll < 0.925) {
      // Four strands of tiny lights: candle-gold, champagne, ice-cyan and berry ribbon.
      const strand = i % 4;
      const s = Math.pow(rng(), 0.9);
      const a = s * TAU * 5.75 + strand * (TAU / 4);
      const rr = TREE.radius * (1 - s) * 1.035 + 0.065;
      x = Math.cos(a) * rr + gaussFrom(rng) * 0.045;
      z = Math.sin(a) * rr + gaussFrom(rng) * 0.045;
      y = TREE.base + s * TREE.height + gaussFrom(rng) * 0.038;
      size = 0.62 + rng() * 0.70;
      if (strand === 0) { color = COL.gold; bright = 0.85 + rng() * 0.30; }
      else if (strand === 1) { color = COL.champagne; bright = 0.86 + rng() * 0.30; }
      else if (strand === 2) { color = i % 3 === 0 ? COL.cyan : COL.ice; bright = 0.68 + rng() * 0.30; }
      else { color = i % 5 === 0 ? COL.rose : COL.orange; bright = 0.76 + rng() * 0.3; }
    } else if (kindRoll < 0.976) {
      // Dense little jewel clusters — ruby, champagne, cyan, emerald, violet, orange.
      const o = ornaments[Math.floor(rng() * ornaments.length)];
      x = o.x + gaussFrom(rng) * 0.115;
      y = o.y + gaussFrom(rng) * 0.115;
      z = o.z + gaussFrom(rng) * 0.115;
      size = 0.94 + rng() * 1.14;
      color = pick(baublePalette, rng());
      bright = 0.92 + rng() * 0.52;
    } else {
      // Dotted light halo around the gift boxes.
      const a = rng() * TAU;
      const rr = 1.7 + Math.pow(rng(), 0.58) * 6.15;
      x = Math.cos(a) * rr;
      z = Math.sin(a) * rr;
      y = TREE.base - 0.31 + gaussFrom(rng) * 0.045;
      size = 0.34 + rng() * 0.5;
      const fc = rng();
      color = fc < 0.34 ? COL.gold : fc < 0.55 ? COL.cyan : fc < 0.75 ? COL.emerald : fc < 0.88 ? COL.ruby : COL.ice;
      bright = 0.46 + rng() * 0.34;
    }

    aTree[i3] = x;
    aTree[i3 + 1] = y;
    aTree[i3 + 2] = z;
    aSize[i] = size;
    aRand[i] = rng();
    aHeight[i] = clamp((y - TREE.base) / TREE.height, 0, 1.12);
    writeColor(aColorA, i3, color, bright);

    // Scatter destination: 4-arm jewel spiral + huge warm-gold haze disc + soft halo.
    const haloRoll = rng();
    if (haloRoll < 0.15) {
      const rr = 8 + rng() * 19.5;
      const az = rng() * TAU;
      const phi = Math.acos(2 * rng() - 1);
      aGalaxy[i3] = Math.cos(az) * Math.sin(phi) * rr;
      aGalaxy[i3 + 1] = Math.cos(phi) * rr * 0.5;
      aGalaxy[i3 + 2] = Math.sin(az) * Math.sin(phi) * rr;
      tmpColor.copy(pick(galaxyHalo, rng()));
      bright = 0.40 + rng() * 0.30;
    } else if (haloRoll < 0.43) {
      // A warm diffuse disc that fills the whole sky with gold dust (not just thin arms).
      const rn = Math.pow(rng(), 0.72);
      const rr = rn * 17.2;
      const az = rng() * TAU;
      aGalaxy[i3] = Math.cos(az) * rr + gaussFrom(rng) * 0.36;
      aGalaxy[i3 + 1] = gaussFrom(rng) * (1.25 - 0.5 * rn);
      aGalaxy[i3 + 2] = Math.sin(az) * rr + gaussFrom(rng) * 0.36;
      const d = clamp(rr / 17.2, 0.01, 0.99) + 0.04;
      if (d < 0.32) { tmpColor.copy(pick(galaxyWarm, rng())); bright = 0.72 + rng() * 0.34; }
      else if (d < 0.68) { tmpColor.copy(rng() < 0.62 ? pick(galaxyWarm, rng()) : pick(galaxyJewel, rng())); bright = 0.58 + rng() * 0.32; }
      else { tmpColor.copy(pick(galaxyOuter, rng())); bright = 0.44 + rng() * 0.30; }
    } else {
      const d0 = Math.pow(rng(), 0.82);
      const rr = 0.25 + d0 * 16.5;
      const arm = i % 4;
      const a = arm * (TAU / 4) + rr * 0.36 + gaussFrom(rng) * 0.33 * (1.12 - d0 * 0.55);
      aGalaxy[i3] = Math.cos(a) * rr + gaussFrom(rng) * 0.45 * d0;
      aGalaxy[i3 + 1] = gaussFrom(rng) * 0.72 * (1.1 - d0 * 0.55);
      aGalaxy[i3 + 2] = Math.sin(a) * rr + gaussFrom(rng) * 0.45 * d0;
      if (d0 < 0.1) {
        tmpColor.copy(rng() < 0.7 ? COL.snow : COL.champagne);
        bright = 0.88 + rng() * 0.30;
      } else if (d0 < 0.4) {
        const cr = rng();
        if (cr < 0.48) tmpColor.copy(pick(galaxyWarm, rng()));
        else if (cr < 0.68) tmpColor.copy(rng() < 0.55 ? COL.cyan : COL.emerald);
        else if (cr < 0.82) tmpColor.copy(COL.rose);
        else tmpColor.copy(COL.champagne);
        bright = 0.70 + rng() * 0.34;
      } else if (d0 < 0.72) {
        tmpColor.copy(rng() < 0.57 ? pick(galaxyWarm, rng()) : pick(galaxyJewel, rng()));
        bright = 0.56 + rng() * 0.32;
      } else {
        tmpColor.copy(pick(galaxyOuter, rng()));
        bright = 0.42 + rng() * 0.32;
      }
    }
    // White-gold burning core of the starfield.
    if (aGalaxy[i3] * aGalaxy[i3] + aGalaxy[i3 + 2] * aGalaxy[i3 + 2] < 8.5) {
      tmpColor.copy(rng() < 0.65 ? COL.snow : COL.champagne);
      bright = 0.94 + rng() * 0.28;
    }
    writeColor(aColorB, i3, tmpColor, bright);
  }

  // ── Authored pinnate boughs appended behind the original field ─────────────
  // Their xyz/size/phase/height are a pure deterministic function in
  // fir-boughs.js; the destination is the same warm four-arm galaxy used by the
  // crown dust so newly added branches leave with everyone else.
  const boughTmp = new THREE.Color();
  for (let j = 0; j < boughCount; j++) {
    const i = count + j;
    const i3 = i * 3;
    const j3 = j * 3;
    aTree[i3] = boughField.aTree[j3];
    aTree[i3 + 1] = boughField.aTree[j3 + 1];
    aTree[i3 + 2] = boughField.aTree[j3 + 2];
    // A touch of extra emerald light so the deep boughs remain legible behind
    // the additive lights and ornaments (the raw field stays pure/deterministic).
    aColorA[i3] = boughField.aColorA[j3] * 1.18;
    aColorA[i3 + 1] = boughField.aColorA[j3 + 1] * 1.18;
    aColorA[i3 + 2] = boughField.aColorA[j3 + 2] * 1.18;
    // Slightly larger than the raw needle samples so the pinnate silhouettes
    // read through the original 52k glow dust at hero scale.
    aSize[i] = boughField.aSize[j] * 2.55;
    aRand[i] = boughField.aRand[j];
    aHeight[i] = boughField.aHeight[j];

    let gx, gy, gz, colorB, brightB;
    const haloRoll = rng();
    if (haloRoll < 0.15) {
      const rr = 8 + rng() * 19.5;
      const az = rng() * TAU;
      const phi = Math.acos(2 * rng() - 1);
      gx = Math.cos(az) * Math.sin(phi) * rr;
      gy = Math.cos(phi) * rr * 0.5;
      gz = Math.sin(az) * Math.sin(phi) * rr;
      colorB = pick(galaxyHalo, rng());
      brightB = 0.38 + rng() * 0.30;
    } else if (haloRoll < 0.45) {
      const rn = Math.pow(rng(), 0.72);
      const rr = rn * 17.2;
      const az = rng() * TAU;
      gx = Math.cos(az) * rr + gaussFrom(rng) * 0.42;
      gy = gaussFrom(rng) * (1.25 - 0.5 * rn);
      gz = Math.sin(az) * rr + gaussFrom(rng) * 0.42;
      if (rn < 0.34) { colorB = pick(galaxyWarm, rng()); brightB = 0.76 + rng() * 0.34; }
      else if (rn < 0.7) { colorB = rng() < 0.62 ? pick(galaxyWarm, rng()) : pick(galaxyJewel, rng()); brightB = 0.58 + rng() * 0.34; }
      else { colorB = pick(galaxyOuter, rng()); brightB = 0.46 + rng() * 0.32; }
    } else {
      const d0 = Math.pow(rng(), 0.82);
      const rr = 0.25 + d0 * 16.5;
      const arm = i % 4;
      const a = arm * (TAU / 4) + rr * 0.36 + gaussFrom(rng) * 0.33 * (1.12 - d0 * 0.55);
      gx = Math.cos(a) * rr + gaussFrom(rng) * 0.48 * d0;
      gy = gaussFrom(rng) * 0.76 * (1.1 - d0 * 0.55);
      gz = Math.sin(a) * rr + gaussFrom(rng) * 0.48 * d0;
      if (d0 < 0.11) { colorB = rng() < 0.65 ? COL.champagne : pick(galaxyJewel, rng()); brightB = 0.86 + rng() * 0.3; }
      else if (d0 < 0.43) { colorB = rng() < 0.46 ? pick(galaxyWarm, rng()) : rng() < 0.66 ? pick(galaxyJewel, rng()) : COL.turquoise; brightB = 0.68 + rng() * 0.36; }
      else if (d0 < 0.74) { colorB = rng() < 0.56 ? pick(galaxyWarm, rng()) : pick(galaxyJewel, rng()); brightB = 0.55 + rng() * 0.34; }
      else { colorB = pick(galaxyOuter, rng()); brightB = 0.43 + rng() * 0.32; }
    }
    if (gx * gx + gz * gz < 8.5) {
      boughTmp.copy(rng() < 0.6 ? COL.champagne : COL.snow);
      colorB = boughTmp;
      brightB = 0.9 + rng() * 0.28;
    }
    aGalaxy[i3] = gx;
    aGalaxy[i3 + 1] = gy;
    aGalaxy[i3 + 2] = gz;
    writeColor(aColorB, i3, colorB, brightB);
  }
  boughField = { ...boughField, tier, totalCount: total, baseCount: count };

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(aTree, 3));
  geo.setAttribute("aTree", new THREE.BufferAttribute(aTree, 3));
  geo.setAttribute("aGalaxy", new THREE.BufferAttribute(aGalaxy, 3));
  geo.setAttribute("aColorA", new THREE.BufferAttribute(aColorA, 3));
  geo.setAttribute("aColorB", new THREE.BufferAttribute(aColorB, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(aSize, 1));
  geo.setAttribute("aRand", new THREE.BufferAttribute(aRand, 1));
  geo.setAttribute("aHeight", new THREE.BufferAttribute(aHeight, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 44);
  return geo;
}

let particleGeo = buildParticleGeometry(activeTier.count, activeTierName);
const particles = new THREE.Points(particleGeo, particleMaterial);
particles.frustumCulled = false;
scene.add(particles);

// ─────────────────────────────────────────────────────────────
// Second layer: four-point glints + big golden bokeh
// The first layer gives the fir its body; this layer gives both states
// their jewellery and the warm, full-screen starfield the scatter blooms into.
// ─────────────────────────────────────────────────────────────
const sparkleUniforms = {
  uMix: particleUniforms.uMix,
  uTime: particleUniforms.uTime,
  uBeat: particleUniforms.uBeat,
  uScale: particleUniforms.uScale,
  uDim: particleUniforms.uDim,
  uTilt: particleUniforms.uTilt,
  uIntro: particleUniforms.uIntro,
  uFlash: particleUniforms.uFlash,
};

const sparkleMaterial = new THREE.ShaderMaterial({
  uniforms: sparkleUniforms,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    attribute vec3 aTree;
    attribute vec3 aGalaxy;
    attribute vec3 aColorA;
    attribute vec3 aColorB;
    attribute float aSize;
    attribute float aRand;
    attribute float aKind;
    attribute float aHeight;
    uniform float uMix, uTime, uBeat, uScale, uTilt, uIntro, uFlash;
    varying vec3 vColor;
    varying float vAlpha;
    varying float vKind;
    mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
    void main() {
      vec3 g = aGalaxy;
      float rr = length(g.xz);
      g.xz = rot(uTime * (0.10 + aRand * 0.065) / (1.0 + rr * 0.07)) * g.xz;
      g.yz = rot(uTilt) * g.yz;

      float d = clamp(uMix * 1.62 - aRand * 0.62, 0.0, 1.0);
      float m = d * d * (3.0 - 2.0 * d);
      vec3 p = mix(aTree, g, m);
      float wave = sin(m * 3.14159265);
      p.xz = rot(wave * (0.36 + aRand * 1.2)) * p.xz;
      p.y += wave * (aRand - 0.36) * (3.5 + aSize * 0.22);

      float sg = clamp(uIntro * 1.34 - (aHeight * 0.80 + aRand * 0.20), 0.0, 1.0);
      float grow = sg * sg * (3.0 - 2.0 * sg);
      float spin = (1.0 - grow) * (1.8 + aRand * 2.5) * (0.25 + aHeight);
      vec3 seedPos = aTree;
      seedPos.xz = rot(spin) * aTree.xz * (1.22 + (1.0 - grow) * 0.25);
      seedPos.y = aTree.y - (1.0 - grow) * (1.8 + aRand * 2.2);
      p = mix(seedPos, p, grow);

      p += 0.03 * vec3(sin(uTime * (0.7 + aRand * 0.6) + aRand * 40.0), cos(uTime * (0.6 + aRand * 0.7) + aRand * 31.0), sin(uTime * 0.5 + aRand * 22.0));
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float tw = 0.55 + 0.45 * sin(uTime * (0.9 + aRand * 3.6) + aRand * 70.0);
      // In the tree the glints are tiny spice; only after scattering do the bokeh
      // and stars bloom to their full jewel-like, full-sky dress.
      float treePop = aKind < 0.5 ? 0.68 : 0.34;
      float treeAlpha = aKind < 0.5 ? 0.62 : 0.20;
      float galaxyPop = mix(treePop, 1.0 + m * 0.24, m) + uFlash * 0.18;
      float alphaPop = mix(treeAlpha, 1.06, m) * (1.0 + uFlash * 0.13);
      gl_PointSize = min(84.0, aSize * uScale * grow * galaxyPop * (0.82 + 0.30 * tw) / max(1.0, -mv.z));
      gl_Position = projectionMatrix * mv;
      vColor = mix(aColorA, aColorB, m) * (1.0 + m * 0.10 + uFlash * 0.18);
      vAlpha = (0.4 + 0.6 * tw) * grow * alphaPop;
      vKind = aKind;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uDim;
    varying vec3 vColor;
    varying float vAlpha;
    varying float vKind;
    void main() {
      vec2 q = gl_PointCoord - 0.5;
      float r = length(q);
      if (r > 0.5) discard;
      if (vKind < 0.5) {
        // Four-point diamond glint with a hot core.
        float core = exp(-r * r * 96.0);
        float h = exp(-abs(q.y) * 44.0) * exp(-abs(q.x) * 5.0);
        float v = exp(-abs(q.x) * 44.0) * exp(-abs(q.y) * 5.0);
        vec2 qd = vec2(q.x + q.y, q.x - q.y) * 0.7071;
        float diag = (exp(-abs(qd.y) * 58.0) * exp(-abs(qd.x) * 10.0) + exp(-abs(qd.x) * 58.0) * exp(-abs(qd.y) * 10.0)) * 0.5;
        float alpha = clamp(core * 1.1 + (h + v) * 0.80 + diag * 0.22, 0.0, 1.0);
        vec3 col = vColor * (0.86 + 1.05 * core + (h + v) * 0.50 + diag * 0.12);
        gl_FragColor = vec4(col, alpha * vAlpha * uDim);
      } else {
        // Large soft golden bokeh: translucent disc with a fine bright ring.
        float fill = smoothstep(0.5, 0.35, r);
        float ring = smoothstep(0.046, 0.010, abs(r - 0.35));
        float halo = pow(smoothstep(0.5, 0.0, r), 1.8);
        float alpha = (fill * 0.10 + ring * 0.58 + halo * 0.07) * vAlpha;
        vec3 col = vColor * (0.76 + ring * 0.56 + fill * 0.12);
        gl_FragColor = vec4(col, alpha * uDim * 0.64);
      }
    }
  `,
});

function buildSparkleGeometry(count) {
  const rng = mulberry32(0x51a7e1 ^ count);
  const aTree = new Float32Array(count * 3);
  const aGalaxy = new Float32Array(count * 3);
  const aColorA = new Float32Array(count * 3);
  const aColorB = new Float32Array(count * 3);
  const aSize = new Float32Array(count);
  const aRand = new Float32Array(count);
  const aKind = new Float32Array(count);
  const aHeight = new Float32Array(count);
  const starColors = [COL.gold, COL.champagne, COL.snow, COL.gold, COL.champagne, COL.cyan, COL.emerald, COL.ruby, COL.rose, COL.orchid];
  const bokehTreeColors = [COL.gold, COL.champagne, COL.amber, COL.gold, COL.champagne, COL.rose, COL.cyan, COL.emerald];
  const sparkGalaxyColors = [COL.gold, COL.champagne, COL.snow, COL.gold, COL.champagne, COL.snow, COL.gold, COL.cyan, COL.emerald, COL.rose, COL.ruby, COL.orchid, COL.turquoise, COL.orange];
  const bokehGalaxyColors = [COL.gold, COL.champagne, COL.amber, COL.gold, COL.champagne, COL.gold, COL.rose, COL.cyan];
  const pick = (arr, r) => arr[Math.max(0, Math.min(arr.length - 1, Math.floor(r * arr.length)))];
  const starCount = Math.round(count * 0.72);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const isStar = i < starCount;
    const kind = isStar ? 0 : 1;
    aKind[i] = kind;

    // Tree positions sit on the outer shell (glints) or hover as warm bokeh.
    const ti = Math.floor(rng() * TREE.tiers);
    const u = (ti + 0.06 + rng() * 0.88) / TREE.tiers;
    const a = rng() * TAU + ti * 0.4;
    const shell = TREE.radius * Math.pow(1 - u * 0.95, 0.94) * (0.84 + rng() * 0.2);
    let x = Math.cos(a) * shell;
    let z = Math.sin(a) * shell;
    let y = TREE.base + u * TREE.height + gaussFrom(rng) * (isStar ? 0.17 : 0.45);
    let size, colorA, brightA;
    if (isStar) {
      x *= 1.02; z *= 1.02;
      colorA = pick(starColors, rng());
      brightA = 0.72 + rng() * 0.42;
      size = 2.4 + Math.pow(rng(), 1.4) * 5.2;
      if (rng() < 0.12) { size *= 1.42; brightA += 0.12; }
    } else {
      // In the fir, bokeh floats between the branches like soft glass bubbles.
      const rr = TREE.radius * (1 - u) * (0.45 + rng() * 0.7);
      x = Math.cos(a) * rr; z = Math.sin(a) * rr;
      y = TREE.base + u * TREE.height + gaussFrom(rng) * 0.42;
      colorA = pick(bokehTreeColors, rng());
      brightA = 0.42 + rng() * 0.3;
      size = 4.4 + rng() * 4.6;
    }
    aTree[i3] = x; aTree[i3 + 1] = y; aTree[i3 + 2] = z;
    aSize[i] = size;
    aRand[i] = rng();
    aHeight[i] = clamp((y - TREE.base) / TREE.height, 0, 1.12);
    writeColor(aColorA, i3, colorA, brightA);

    // Galaxy positions: a full-sky golden glitter field with rainbow jewel accents.
    let gx, gy, gz, colorB, brightB;
    if (isStar) {
      const drop = rng();
      if (drop < 0.58) {
        const rn = Math.pow(rng(), 0.66);
        const rr = rn * 18.8;
        const ga = rng() * TAU;
        gx = Math.cos(ga) * rr + gaussFrom(rng) * 0.65;
        gy = gaussFrom(rng) * (1.25 - 0.55 * rn);
        gz = Math.sin(ga) * rr + gaussFrom(rng) * 0.65;
      } else if (drop < 0.87) {
        const d0 = Math.pow(rng(), 0.82);
        const rr = 0.8 + d0 * 17.6;
        const arm = i % 4;
        const ga = arm * (TAU / 4) + rr * 0.36 + gaussFrom(rng) * 0.47 * (1.1 - d0 * 0.5);
        gx = Math.cos(ga) * rr + gaussFrom(rng) * 0.6;
        gy = gaussFrom(rng) * 0.85 * (1.05 - d0 * 0.45);
        gz = Math.sin(ga) * rr + gaussFrom(rng) * 0.6;
      } else {
        const rr = 7.5 + rng() * 16.0;
        const az = rng() * TAU;
        const phi = Math.acos(2 * rng() - 1);
        gx = Math.cos(az) * Math.sin(phi) * rr;
        gy = Math.cos(phi) * rr * 0.65;
        gz = Math.sin(az) * Math.sin(phi) * rr;
      }
      colorB = pick(sparkGalaxyColors, rng());
      brightB = 0.70 + rng() * 0.42;
    } else {
      const rn = Math.pow(rng(), 0.7);
      const rr = 2.3 + rn * 16.8;
      const ga = rng() * TAU;
      gx = Math.cos(ga) * rr;
      gy = gaussFrom(rng) * (1.5 - 0.45 * rn);
      gz = Math.sin(ga) * rr;
      colorB = pick(bokehGalaxyColors, rng());
      brightB = 0.56 + rng() * 0.34;
    }
    aGalaxy[i3] = gx; aGalaxy[i3 + 1] = gy; aGalaxy[i3 + 2] = gz;
    if (gx * gx + gz * gz < 9 && isStar) { tmpColor.copy(rng() < 0.65 ? COL.champagne : COL.snow); colorB = tmpColor; brightB = 0.94 + rng() * 0.26; }
    writeColor(aColorB, i3, colorB, brightB);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(aTree, 3));
  geo.setAttribute("aTree", new THREE.BufferAttribute(aTree, 3));
  geo.setAttribute("aGalaxy", new THREE.BufferAttribute(aGalaxy, 3));
  geo.setAttribute("aColorA", new THREE.BufferAttribute(aColorA, 3));
  geo.setAttribute("aColorB", new THREE.BufferAttribute(aColorB, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(aSize, 1));
  geo.setAttribute("aRand", new THREE.BufferAttribute(aRand, 1));
  geo.setAttribute("aKind", new THREE.BufferAttribute(aKind, 1));
  geo.setAttribute("aHeight", new THREE.BufferAttribute(aHeight, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 46);
  return geo;
}

let sparkleGeo = buildSparkleGeometry(activeTier.sparkles);
const sparkles = new THREE.Points(sparkleGeo, sparkleMaterial);
sparkles.frustumCulled = false;
scene.add(sparkles);

// ─────────────────────────────────────────────────────────────
// Floor, real gift boxes, star topper, lights
// ─────────────────────────────────────────────────────────────
function makeGroundTexture() {
  const s = 768;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  g.translate(s / 2, s / 2);
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.49);
  glow.addColorStop(0, "rgba(127,166,255,0.22)");
  glow.addColorStop(0.26, "rgba(76,112,215,0.14)");
  glow.addColorStop(0.58, "rgba(27,51,110,0.055)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = glow;
  g.beginPath();
  g.arc(0, 0, s * 0.49, 0, TAU);
  g.fill();
  const ring = (r, color, width, dash) => {
    g.beginPath();
    g.setLineDash(dash);
    g.strokeStyle = color;
    g.lineWidth = width;
    g.arc(0, 0, r, 0, TAU);
    g.stroke();
  };
  ring(s * 0.318, "rgba(255,222,168,0.42)", 2.0, [3, 11]);
  ring(s * 0.35, "rgba(174,213,255,0.2)", 1.2, [1, 15]);
  ring(s * 0.405, "rgba(255,227,186,0.23)", 1.1, [10, 17]);
  g.setLineDash([]);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    const r0 = s * 0.322;
    const r1 = s * (i % 3 === 0 ? 0.34 : 0.331);
    g.strokeStyle = i % 3 === 0 ? "rgba(255,222,168,0.64)" : "rgba(175,212,255,0.3)";
    g.lineWidth = i % 3 === 0 ? 2.2 : 1.3;
    g.beginPath();
    g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    g.stroke();
  }
  for (let i = 0; i < 30; i++) {
    const a = i * 2.39996;
    const rr = s * (0.2 + 0.19 * ((i * 0.618) % 1));
    g.fillStyle = "rgba(255,226,174,0.34)";
    g.beginPath();
    g.arc(Math.cos(a) * rr, Math.sin(a) * rr, 1 + (i % 3) * 0.55, 0, TAU);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}
const groundMat = new THREE.MeshBasicMaterial({
  map: makeGroundTexture(),
  transparent: true,
  opacity: 0.9,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
});
const ground = new THREE.Mesh(new THREE.PlaneGeometry(17.5, 17.5), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = TREE.base - 0.36;
scene.add(ground);

// One expanding ring marks the instant the fir lets go and blooms into stars.
const scatterWaveMat = new THREE.MeshBasicMaterial({
  color: new THREE.Color("#ffd28a").multiplyScalar(1.12),
  transparent: true,
  opacity: 0,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  toneMapped: false,
});
const scatterWave = new THREE.Mesh(new THREE.RingGeometry(0.935, 1.0, 128), scatterWaveMat);
scatterWave.rotation.x = -Math.PI / 2;
scatterWave.position.y = TREE.base - 0.17;
scatterWave.visible = false;
scene.add(scatterWave);

// Gentle studio lighting for the solid gifts and the star.
scene.add(new THREE.AmbientLight(0x9fb9e8, 0.72));
const keyLight = new THREE.DirectionalLight(0xffe8c7, 1.7);
keyLight.position.set(-4.5, 8, 8);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x6797ff, 1.15);
rimLight.position.set(5, 2, -7);
scene.add(rimLight);
const warmGlow = new THREE.PointLight(0xffbd7d, 18, 16, 2);
warmGlow.position.set(-1.2, -2.8, 4.1);
scene.add(warmGlow);

const giftGroup = new THREE.Group();
const groundY = TREE.base - 0.35;
giftGroup.position.y = groundY;
scene.add(giftGroup);

function createGift({ x, z, w, h, d, ry = 0, color, ribbonColor }) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = ry;
  const paper = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: 0.72,
    metalness: 0.06,
  });
  const ribbon = new THREE.MeshStandardMaterial({
    color: new THREE.Color(ribbonColor),
    roughness: 0.32,
    metalness: 0.52,
    emissive: new THREE.Color(ribbonColor),
    emissiveIntensity: 0.1,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paper);
  box.position.y = h / 2;
  group.add(box);
  const bandA = new THREE.Mesh(new THREE.BoxGeometry(w * 0.16, h * 1.012, d * 1.014), ribbon);
  bandA.position.y = h / 2;
  group.add(bandA);
  const bandB = new THREE.Mesh(new THREE.BoxGeometry(w * 1.014, h * 1.012, d * 0.16), ribbon);
  bandB.position.y = h / 2;
  group.add(bandB);
  for (const side of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(w * 0.14, w * 0.038, 7, 20), ribbon);
    loop.position.set(side * w * 0.135, h + w * 0.04, 0);
    loop.rotation.z = side * 0.48;
    loop.scale.y = 0.62;
    group.add(loop);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(w * 0.052, 12, 8), ribbon);
  knot.position.set(0, h + w * 0.03, 0);
  group.add(knot);
  giftGroup.add(group);
}

[
  { x: -3.8, z: 2.3, w: 1.18, h: 1.0, d: 1.0, ry: 0.2, color: "#873b53", ribbonColor: "#f4d5a0" },
  { x: -2.35, z: 3.25, w: 1.4, h: 1.28, d: 1.12, ry: -0.16, color: "#294b86", ribbonColor: "#e8c590" },
  { x: 0.2, z: 3.65, w: 0.86, h: 0.94, d: 0.86, ry: 0.34, color: "#7e3552", ribbonColor: "#f4d3a0" },
  { x: 2.72, z: 3.1, w: 1.28, h: 1.27, d: 1.12, ry: 0.1, color: "#b7485f", ribbonColor: "#f3d8a9" },
  { x: 4.22, z: 1.9, w: 0.96, h: 0.9, d: 0.96, ry: -0.34, color: "#203e76", ribbonColor: "#e9cf9f" },
  { x: 3.35, z: -0.4, w: 1.05, h: 1.1, d: 1.0, ry: 0.42, color: "#2d517f", ribbonColor: "#f1d39b" },
].forEach(createGift);

const starShape = new THREE.Shape();
for (let i = 0; i < 10; i++) {
  const r = i % 2 === 0 ? 0.63 : 0.265;
  const a = (i / 10) * TAU + Math.PI / 2;
  if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
}
const starMat = new THREE.MeshBasicMaterial({
  color: new THREE.Color("#fff1d2").multiplyScalar(1.28),
  toneMapped: false,
  transparent: true,
  opacity: 1,
  depthWrite: false,
});
const star = new THREE.Mesh(
  new THREE.ExtrudeGeometry(starShape, { depth: 0.16, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 }),
  starMat
);
star.geometry.center();
scene.add(star);
const starGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: DOT_TEX,
  color: new THREE.Color("#ffe1a8"),
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  transparent: true,
  opacity: 0.36,
  toneMapped: false,
}));
scene.add(starGlow);
const starFlare = new THREE.Sprite(new THREE.SpriteMaterial({
  map: STAR_TEX,
  color: new THREE.Color("#fff5e1"),
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  transparent: true,
  opacity: 0.62,
  toneMapped: false,
}));
scene.add(starFlare);
const STAR_TREE = new THREE.Vector3(0, TREE.base + TREE.height + 0.5, 0);
const STAR_GALAXY = new THREE.Vector3(0, 0.25, 0);

// ─────────────────────────────────────────────────────────────
// Snow — a fine far layer and a soft, slower near layer
// ─────────────────────────────────────────────────────────────
let snowGroup = new THREE.Group();
scene.add(snowGroup);
let snowLayers = [];
function buildSnow(total) {
  for (const layer of snowLayers) {
    snowGroup.remove(layer.points);
    layer.points.geometry.dispose();
    layer.points.material.dispose();
  }
  snowLayers = [];
  const rng = mulberry32(554411);
  const defs = [
    { count: Math.round(total * 0.73), size: 0.15, opacity: 0.58, color: "#d4e5ff", speedMin: 0.55, speedMax: 1.05, missMin: 0.04, missMax: 0.26 },
    { count: Math.round(total * 0.27), size: 0.46, opacity: 0.21, color: "#b7d3ff", speedMin: 0.32, speedMax: 0.68, missMin: 0.0, missMax: 0.15 },
  ];
  for (const def of defs) {
    const positions = new Float32Array(def.count * 3);
    const speeds = new Float32Array(def.count);
    const drift = new Float32Array(def.count);
    for (let i = 0; i < def.count; i++) {
      positions[i * 3] = (rng() - 0.5) * 58;
      positions[i * 3 + 1] = -9 + rng() * 33;
      positions[i * 3 + 2] = -20 + rng() * 34;
      speeds[i] = lerp(def.speedMin, def.speedMax, rng());
      drift[i] = rng() * TAU;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: DOT_TEX,
      color: new THREE.Color(def.color),
      size: def.size,
      transparent: true,
      opacity: def.opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    snowGroup.add(pts);
    snowLayers.push({ points: pts, speeds, drift, count: def.count });
  }
}
buildSnow(activeTier.snow);

// A long way off: two sizes/colours of tiny stars.
const farGeo = new THREE.BufferGeometry();
{
  const rng = mulberry32(110122);
  const count = 2300;
  const pos = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.randomDirection().multiplyScalar(82 + rng() * 72);
    pos.set([v.x, v.y, v.z], i * 3);
    const c = rng() < 0.1 ? COL.gold : rng() < 0.24 ? COL.ice : COL.snow;
    const k = 0.42 + rng() * 0.65;
    colors.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  farGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  farGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}
const farStars = new THREE.Points(farGeo, new THREE.PointsMaterial({
  map: DOT_TEX,
  size: 0.46,
  transparent: true,
  opacity: 0.7,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexColors: true,
  toneMapped: false,
}));
scene.add(farStars);

// ─────────────────────────────────────────────────────────────
// New jewel layers: solid ornaments, behind-the-tree meteors and the
// frost-film entrance. Each lives in its own module and shares the scene.
// ─────────────────────────────────────────────────────────────
const ornamentKit = createOrnamentKit({
  THREE,
  tree: TREE,
  seed: 20261225,
  quality: activeTierName,
});
scene.add(ornamentKit.group);

const entranceFx = createEntranceFx({
  THREE,
  tree: TREE,
  camera,
  seed: 20261225,
});
scene.add(entranceFx.group);

// The v1.3 star dust altar: a thin silver circle wakes under the comet, blooms
// into counter-orbiting dust bands, then settles into the quiet ring that
// remains at the fir's foot. It joins the same scatter/dim/reduced state as
// the rest of the winter valley.
const starAltar = createStarAltar({
  THREE,
  tree: TREE,
  quality: activeTierName,
  seed: 20261225,
});
scene.add(starAltar.group);

// Meteors are camera children, so they follow orbit and zoom like a far sky layer.
scene.add(camera);
const meteorField = createMeteorField({ THREE, camera, seed: 5078, poolSize: 8 });
camera.add(meteorField.group);

// ─────────────────────────────────────────────────────────────
// v1.2 hybrid winter valley: animated aurora over the painted backdrop,
// quiet deer and warm cabins, a real satin ribbon, fireworks and star-snow.
// ─────────────────────────────────────────────────────────────
const auroraOverlay = createAuroraOverlay({ THREE, camera, quality: activeTierName, seed: 20261225 });
scene.add(auroraOverlay.mesh);

const winterFauna = createWinterFauna({ THREE, camera, quality: activeTierName, seed: 20261225 });
camera.add(winterFauna.group);

const giftRibbon = createGiftRibbon({ THREE, tree: TREE, quality: activeTierName, seed: 20261225 });
scene.add(giftRibbon.group);

const skyFireworks = createSkyFireworks({ THREE, camera, quality: activeTierName, seed: 20261225 });
camera.add(skyFireworks.group);

const starSnowfall = createStarSnowfall({ THREE, camera, quality: activeTierName, seed: 20261225 });
camera.add(starSnowfall.group);

// A gold “memory bubble” ring that wakes up only after the tree scatters.
function makePhotoHaloTexture() {
  const s = 512;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  g.translate(s / 2, s / 2);
  let glow = g.createRadialGradient(0, 0, s * 0.25, 0, 0, s * 0.49);
  glow.addColorStop(0, "rgba(255,201,115,0)");
  glow.addColorStop(0.62, "rgba(255,197,108,0.03)");
  glow.addColorStop(0.83, "rgba(255,216,150,0.28)");
  glow.addColorStop(0.94, "rgba(255,227,174,0.08)");
  glow.addColorStop(1, "rgba(255,227,174,0)");
  g.fillStyle = glow;
  g.beginPath();
  g.arc(0, 0, s * 0.49, 0, TAU);
  g.fill();

  g.save();
  g.shadowColor = "rgba(255,207,124,0.95)";
  g.shadowBlur = 16;
  g.strokeStyle = "rgba(255,225,169,0.95)";
  g.lineWidth = 5.2;
  g.beginPath();
  g.arc(0, 0, s * 0.416, 0, TAU);
  g.stroke();
  g.restore();
  g.strokeStyle = "rgba(255,236,196,0.46)";
  g.lineWidth = 1.6;
  g.beginPath();
  g.arc(0, 0, s * 0.394, 0, TAU);
  g.stroke();
  g.strokeStyle = "rgba(255,211,139,0.30)";
  g.lineWidth = 1.1;
  g.setLineDash([2, 9]);
  g.beginPath();
  g.arc(0, 0, s * 0.445, 0, TAU);
  g.stroke();
  g.setLineDash([]);
  // small compass diamonds + four bead stars around the ring
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const rr = s * (i % 6 === 0 ? 0.416 : 0.43);
    g.save();
    g.rotate(a);
    g.translate(rr, 0);
    g.rotate(Math.PI / 4);
    const sz = i % 6 === 0 ? 5.0 : 2.0;
    g.fillStyle = i % 6 === 0 ? "rgba(255,237,198,0.94)" : "rgba(255,214,143,0.58)";
    g.fillRect(-sz / 2, -sz / 2, sz, sz);
    g.restore();
  }
  // Four warm sparkle rays at the cardinal points.
  g.strokeStyle = "rgba(255,233,188,0.78)";
  g.lineCap = "round";
  for (let k = 0; k < 4; k++) {
    g.save();
    g.rotate((k * Math.PI) / 2);
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(s * 0.416, 0);
    g.lineTo(s * 0.482, 0);
    g.stroke();
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(s * 0.416, -5);
    g.lineTo(s * 0.448, 0);
    g.lineTo(s * 0.416, 5);
    g.stroke();
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}
const PHOTO_HALO_TEX = makePhotoHaloTexture();

// ─────────────────────────────────────────────────────────────
// Photo cards — each one a real, individual memory
// ─────────────────────────────────────────────────────────────
const photos = [];
let photoSerial = 0;
const PHOTO_PLANE = new THREE.PlaneGeometry(1, 1);
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function fitCanvasText(ctx, text, maxWidth, size, fontFor, minSize = 16) {
  let fs = size;
  ctx.font = fontFor(fs);
  while (fs > minSize && ctx.measureText(text).width > maxWidth) {
    fs -= 1;
    ctx.font = fontFor(fs);
  }
  let out = text;
  if (ctx.measureText(out).width > maxWidth) {
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
    out = `${out}…`;
  }
  return { text: out, size: fs };
}

function createPolaroidCanvas(source, caption, date, index = 0) {
  const sw = source.width || 640;
  const sh = source.height || 480;
  const maxSide = 720;
  const k = maxSide / Math.max(sw, sh);
  const iw = Math.round(sw * k);
  const ih = Math.round(sh * k);
  const pad = Math.round(Math.max(iw, ih) * 0.049);
  const bottom = Math.round(Math.max(iw, ih) * 0.215);
  const c = document.createElement("canvas");
  c.width = iw + pad * 2;
  c.height = ih + pad + bottom;
  const g = c.getContext("2d");
  const paper = g.createLinearGradient(0, 0, c.width, c.height);
  paper.addColorStop(0, "#fbf7ed");
  paper.addColorStop(0.52, "#f1ebdf");
  paper.addColorStop(1, "#e6dfd2");
  g.fillStyle = paper;
  g.fillRect(0, 0, c.width, c.height);
  // Fine paper fibres.
  const rng = mulberry32(8800 + index * 111);
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `rgba(80,60,35,${0.015 + rng() * 0.025})`;
    g.fillRect(rng() * c.width, rng() * c.height, 1 + rng() * 3, 1);
  }
  // Photo with a hairline and a soft inner shadow.
  g.drawImage(source, pad, pad, iw, ih);
  g.strokeStyle = "rgba(25,20,14,0.22)";
  g.lineWidth = Math.max(1, pad * 0.06);
  g.strokeRect(pad + 0.5, pad + 0.5, iw - 1, ih - 1);
  const inner = g.createLinearGradient(0, pad, 0, pad + ih);
  inner.addColorStop(0, "rgba(255,255,255,0.11)");
  inner.addColorStop(0.15, "rgba(255,255,255,0)");
  inner.addColorStop(1, "rgba(0,0,0,0.14)");
  g.fillStyle = inner;
  g.fillRect(pad, pad, iw, ih);
  // Round pin mark.
  g.fillStyle = "rgba(201,76,100,0.24)";
  g.beginPath();
  g.arc(c.width - pad * 1.25, pad * 0.95, Math.max(2.4, pad * 0.17), 0, TAU);
  g.fill();
  g.fillStyle = "rgba(255,224,167,0.88)";
  g.beginPath();
  g.arc(c.width - pad * 1.25, pad * 0.95, Math.max(1.6, pad * 0.09), 0, TAU);
  g.fill();

  const captionText = (caption || "").trim();
  const dateText = (date || "").trim();
  g.textAlign = "center";
  g.textBaseline = "middle";
  if (captionText) {
    const hasCjk = /[\u3400-\u9fff]/.test(captionText);
    const fontFor = (fs) => hasCjk
      ? `italic 500 ${fs}px "Cormorant Garamond", "STSong", "Songti SC", "SimSun", serif`
      : `italic 600 ${fs}px "Cormorant Garamond", Georgia, serif`;
    const maxW = c.width - pad * 3.2;
    g.font = fontFor(Math.round(bottom * 0.32));
    const fitted = fitCanvasText(g, captionText, maxW, Math.round(bottom * 0.32), fontFor, Math.max(16, Math.round(bottom * 0.16)));
    g.fillStyle = "#4a4138";
    g.fillText(fitted.text, c.width / 2, ih + pad + bottom * 0.38);
  }
  if (dateText) {
    g.font = `500 ${Math.max(12, Math.round(bottom * 0.145))}px "Cormorant Garamond", Georgia, serif`;
    g.fillStyle = "rgba(89,78,66,0.62)";
    g.fillText(dateText, c.width / 2, ih + pad + bottom * 0.7);
  } else {
    // little rule when there is no date
    g.strokeStyle = "rgba(85,73,59,0.23)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(c.width * 0.37, ih + pad + bottom * 0.64);
    g.lineTo(c.width * 0.63, ih + pad + bottom * 0.64);
    g.stroke();
  }
  return c;
}

class Photo {
  constructor(source, { caption = "", date = "", defaultDate = "", id = null, demo = false, alt = "", blob = null, added = null } = {}) {
    this.id = id;
    this.demo = !!demo;
    this.caption = caption || "";
    this.date = date || "";
    this.defaultDate = defaultDate || this.date || "";
    this.alt = alt || caption || "回忆照片";
    this.source = source;
    this.blob = blob;
    this.added = added;
    this.index = photoSerial++;
    const card = createPolaroidCanvas(source, this.caption, this.date, this.index);
    this.paperCanvas = card;
    this.thumbUrl = null;
    this.aspect = card.width / card.height;
    this.texture = new THREE.CanvasTexture(card);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.material = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      side: THREE.DoubleSide,
      toneMapped: false,
      depthTest: true,
      depthWrite: true,
    });
    this.mesh = new THREE.Mesh(PHOTO_PLANE, this.material);
    this.mesh.scale.set(this.aspect, 1, 1);
    this.mesh.userData.photo = this;
    this.haloMat = new THREE.MeshBasicMaterial({
      map: PHOTO_HALO_TEX,
      color: new THREE.Color("#ffd38e"),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.halo = new THREE.Mesh(PHOTO_PLANE, this.haloMat);
    this.halo.visible = false;
    this.halo.renderOrder = -2;
    this.halo.userData.photo = this;
    this.treePos = new THREE.Vector3();
    this.galRad = 4;
    this.galAng = 0;
    this.galY = 0;
    this.baseH = 1.18;
    this.focus = 0;
    this.hover = 0;
    this.introReveal = 1;
    this.revealAt = 0;
    this.phase = this.index * 1.618;
    photoScene.add(this.halo);
    photoScene.add(this.mesh);
  }
  refreshCard() {
    const card = createPolaroidCanvas(this.source, this.caption, this.date, this.index);
    const texture = new THREE.CanvasTexture(card);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.paperCanvas = card;
    this.thumbUrl = null;
    this.aspect = card.width / card.height;
    this.material.map = texture;
    this.material.needsUpdate = true;
    this.texture.dispose();
    this.texture = texture;
  }
  dispose() {
    photoScene.remove(this.mesh);
    photoScene.remove(this.halo);
    this.texture.dispose();
    this.material.dispose();
    this.haloMat.dispose();
  }
}

const tmpV = new THREE.Vector3();
const tmpPos = new THREE.Vector3();
const tmpFwd = new THREE.Vector3();
const tmpUp = new THREE.Vector3();
const focusPos = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const GAL_C = Math.cos(GALAXY_TILT);
const GAL_S = Math.sin(GALAXY_TILT);
const scratchWish = {};

function applyGalaxyTilt(v) {
  const y = v.y * GAL_C - v.z * GAL_S;
  const z = v.y * GAL_S + v.z * GAL_C;
  v.y = y;
  v.z = z;
  return v;
}
function galaxyPhotoPos(p, time, out) {
  const a = p.galAng + (time * 0.23) / (1 + p.galRad * 0.22);
  // Orbit the flat disc first; lift the memories afterwards so their height
  // stays predictable on screen (above the calligraphy) at every disk angle.
  out.set(Math.cos(a) * p.galRad, 0, Math.sin(a) * p.galRad);
  applyGalaxyTilt(out);
  out.y += p.galY;
  return out;
}

function layoutPhotos() {
  const n = photos.length;
  const crowd = n > 16 ? 0.86 : 1;
  photos.forEach((p, k) => {
    const u = 0.115 + 0.685 * (1 - (k + 0.5) / Math.max(1, n));
    const a = k * 2.39996 + 0.55;
    const r = TREE.radius * Math.pow(1 - u, 0.94) + 0.56;
    p.treePos.set(Math.cos(a) * r, TREE.base + u * TREE.height + 0.04, Math.sin(a) * r);
    p.galRad = 4.0 + ((k * 0.6180339 + 0.27) % 1) * 5.1;
    p.galAng = k * 2.39996;
    // Cards drift above the galaxy disc, so when they orbit they never cover
    // the calligraphy at bottom-left or the toolbar.
    p.galY = 2.15 + ((k * 0.4142 + 0.2) % 1) * 1.8;
    p.baseH = (1.0 + ((k * 0.381966 + 0.23) % 1) * 0.38) * crowd;
    p.revealAt = (k * 0.6180339 + 0.19) % 1;
  });
  updatePhotoCount();
}
function updatePhotoCount() {
  const mine = photos.filter((p) => !p.demo).length;
  const label = mine ? `${mine} 张回忆` : photos.length ? `${photos.length} 张示例` : "等待回忆";
  setText($("photoCount"), label);
}

// Demo cards are original canvas paintings from js/demo-gallery.js.
let demoArtCache = null;
function getDemoMemories() {
  if (!demoArtCache) {
    try {
      demoArtCache = createDemoMemories();
    } catch (err) {
      console.warn("Could not paint the demo memories", err);
      demoArtCache = [];
    }
  }
  return demoArtCache;
}
function showDemo() {
  const list = getDemoMemories();
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    photos.push(new Photo(m.canvas, { caption: m.caption, date: m.date, demo: true, alt: m.alt }));
  }
  layoutPhotos();
}
function removeDemo() {
  for (let i = photos.length - 1; i >= 0; i--) {
    if (!photos[i].demo) continue;
    if (state.focused === photos[i]) focusPhoto(null);
    if (state.hovered === photos[i]) state.hovered = null;
    photos[i].dispose();
    photos.splice(i, 1);
  }
}
function focusPhoto(p) {
  if (state.focused === p) return;
  const was = state.focused;
  state.focused = p || null;
  const isFocused = !!state.focused;
  document.body.classList.toggle("photo-open", isFocused);
  $("vignette")?.classList.toggle("on", isFocused);
  if (isFocused && !was) playSfx("open");
  updatePhotoDock();
  controls.autoRotate = state.autoRotate && !isFocused && !state.modalOpen && !state.film?.active;
}
function closePhoto() {
  focusPhoto(null);
}
function photoAt(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(photos.map((p) => p.mesh), false);
  return hits.length ? hits[0].object.userData.photo : null;
}
function nearestPhotoAt(x, y, maxRadius = 72) {
  let best = null;
  let bestD = maxRadius;
  for (const p of photos) {
    tmpV.copy(p.mesh.position).project(camera);
    if (tmpV.z > 1) continue;
    const sx = (tmpV.x * 0.5 + 0.5) * innerWidth;
    const sy = (-tmpV.y * 0.5 + 0.5) * innerHeight;
    const d = Math.hypot(sx - x, sy - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}
let photoCycle = 0;
function focusRandom() {
  if (!photos.length) return;
  if (state.focused) {
    const i = photos.indexOf(state.focused);
    focusPhoto(photos[(i + 1) % photos.length]);
    playSfx("paper");
    return;
  }
  const pool = photos.filter((p) => !p.demo);
  const list = pool.length ? pool : photos;
  focusPhoto(list[photoCycle++ % list.length]);
}
function updatePhotoDock() {
  const dock = $("photoDock");
  if (!dock) return;
  const p = state.focused;
  if (!p) {
    dock.hidden = true;
    return;
  }
  dock.hidden = false;
  const list = photos;
  const i = list.indexOf(p);
  setText($("photoIndex"), `${String(i + 1).padStart(2, "0")} / ${String(list.length).padStart(2, "0")}`);
  const captionEl = $("photoDockCaption");
  setText(captionEl, p.caption || "未命名的回忆");
  captionEl?.classList.toggle("is-placeholder", !p.caption);
  setText($("photoDockMeta"), `${p.demo ? "示例回忆" : "我的回忆"}${p.date ? " · " + p.date : ""}`);
  const editBtn = $("photoEdit");
  if (editBtn) editBtn.hidden = giftMode || p.demo || !p.id || !p.blob;
}

function refreshPhotoPresentation(p) {
  p.refreshCard();
  if (state.focused === p) updatePhotoDock();
  const grid = $("memoryManagerGrid");
  if (!grid) return;
  for (const img of grid.querySelectorAll("img[data-photo-thumb]")) {
    if (img.dataset.photoThumb !== String(p.id ?? "")) continue;
    if (!p.thumbUrl) p.thumbUrl = p.paperCanvas.toDataURL("image/jpeg", 0.74);
    img.src = p.thumbUrl;
  }
}

async function persistPhotoMeta(p) {
  if (giftMode || p.demo || !p.id || !p.blob) return true;
  try {
    await savePhoto({
      id: p.id,
      blob: p.blob,
      caption: p.caption,
      date: p.date,
      defaultDate: p.defaultDate,
      added: p.added,
    });
    return true;
  } catch (err) {
    console.warn("Could not save the photo title and date", err);
    return false;
  }
}

async function commitPhotoMeta(p, nextMeta = {}, { savedToast = "已经记在这张照片上" } = {}) {
  if (giftMode || !p || p.demo) return false;
  const caption = nextMeta.caption === undefined ? p.caption : normalizePhotoTitle(nextMeta.caption);
  const date = nextMeta.date === undefined ? p.date : normalizePhotoDate(nextMeta.date);
  if (caption === p.caption && date === p.date) return false;
  p.caption = caption;
  p.date = date;
  refreshPhotoPresentation(p);
  const saved = await persistPhotoMeta(p);
  toast(saved ? savedToast : "修改已经生效，但浏览器没能把它保存到本地");
  return true;
}

// ─────────────────────────────────────────────────────────────
// Photo uploads (IndexedDB is local; files never leave the browser)
// ─────────────────────────────────────────────────────────────
async function toBitmap(blob) {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
async function shrinkBitmap(bitmap, max = 1600) {
  const w = bitmap.width || bitmap.naturalWidth;
  const h = bitmap.height || bitmap.naturalHeight;
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
  const blob = await new Promise((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("图片编码失败"))), "image/jpeg", 0.9);
  });
  return { canvas: c, blob };
}
async function addFiles(fileList) {
  if (giftMode) return;
  const all = [...fileList];
  const images = all.filter((f) => f.type.startsWith("image/"));
  const ignored = all.length - images.length;
  if (!images.length) {
    toast("请选择 JPG、PNG、WebP 等图片文件");
    return;
  }
  let added = 0;
  let failed = 0;
  let tooMany = 0;
  for (const file of images) {
    if (photos.filter((p) => !p.demo).length >= MAX_PHOTOS) {
      tooMany++;
      continue;
    }
    if (file.size > UPLOAD_LIMIT) {
      failed++;
      continue;
    }
    let bitmap;
    let pendingPhoto = null;
    try {
      bitmap = await toBitmap(file);
      if (!bitmap.width || !bitmap.height) throw new Error("空图片");
      const { canvas: small, blob } = await shrinkBitmap(bitmap, 1600);
      if (photos.some((p) => p.demo)) removeDemo();
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      // lastModified === 0 is a real timestamp (1970-01-01); the pure helper
      // falls back to today only when the value is not a usable number.
      const meta = createUploadPhotoMeta(file.lastModified);
      const addedAt = Date.now() + added;
      pendingPhoto = new Photo(small, {
        caption: meta.caption,
        date: meta.date,
        defaultDate: meta.defaultDate,
        id,
        alt: file.name,
        blob,
        added: addedAt,
      });
      await savePhoto({
        id,
        blob,
        caption: pendingPhoto.caption,
        date: pendingPhoto.date,
        defaultDate: pendingPhoto.defaultDate,
        added: addedAt,
      });
      photos.push(pendingPhoto);
      pendingPhoto = null;
      added++;
    } catch (err) {
      console.warn("Skipped a photo", file.name, err);
      pendingPhoto?.dispose();
      failed++;
    } finally {
      try { bitmap?.close?.(); } catch { /* bitmap may be an HTMLImageElement */ }
    }
  }
  if (demoArtCache && photos.length) {
    if (!photos.some((p) => p.demo)) demoArtCache = demoArtCache; // keep cache for clear/restore
  }
  layoutPhotos();
  if (!photos.length) showDemo();
  renderMemoryManager();
  if (added) {
    playSfx("paper");
    toast(`已挂上 ${added} 张回忆${failed ? `，${failed} 张无法读取` : ""}${tooMany ? `；最多保留 ${MAX_PHOTOS} 张` : ""}${ignored ? `，略过 ${ignored} 个非图片文件` : ""}`);
  } else if (tooMany) {
    toast(`回忆已经挂满 ${MAX_PHOTOS} 张，可先在「回忆」里取下几张`);
  } else {
    toast("这些图片没有读出来，可能是格式或文件损坏");
  }
  updatePhotoCount();
}

function giftDataUrlBlob(dataUrl) {
  const comma = String(dataUrl || "").indexOf(",");
  if (comma < 0) throw new Error("缺少照片数据");
  const header = dataUrl.slice(5, comma);
  if (!/^image\/(jpeg|png|webp);base64$/i.test(header)) throw new Error("不支持的嵌入照片类型");
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: header.split(";")[0] });
}
async function restoreGiftPhotos() {
  // The exported gift carries its memory images inside the HTML. It never
  // reads the recipient's IndexedDB and never writes to it.
  const embedded = Array.isArray(GIFT?.photos) ? GIFT.photos.slice(0, LEGACY_PHOTOS_LIMIT) : [];
  for (const item of embedded) {
    if (!item || typeof item.dataUrl !== "string") continue;
    try {
      const blob = giftDataUrlBlob(item.dataUrl);
      photos.push(new Photo(await toBitmap(blob), {
        caption: normalizePhotoTitle(item.caption ?? ""),
        date: normalizePhotoDate(item.date ?? ""),
        alt: String(item.alt ?? "").slice(0, 120),
        id: item.id == null ? null : String(item.id),
        demo: !!item.demo,
        blob: item.demo ? null : blob,
        added: Date.now(),
      }));
    } catch (err) {
      console.warn("Could not restore a photo packed in this gift", err);
    }
  }
  if (!photos.length) showDemo();
  else layoutPhotos();
}
async function restorePhotos() {
  if (giftMode) return restoreGiftPhotos();
  let rows = [];
  try {
    rows = await loadPhotos();
  } catch (err) {
    console.warn("Could not read saved photos", err);
  }
  rows = (rows || []).slice(0, LEGACY_PHOTOS_LIMIT);
  for (const row of rows) {
    try {
      const meta = resolveStoredPhotoMeta(row);
      photos.push(new Photo(await toBitmap(row.blob), {
        caption: meta.caption,
        date: meta.date,
        defaultDate: meta.defaultDate,
        id: row.id,
        blob: row.blob,
        added: row.added,
      }));
    } catch (err) {
      console.warn("Could not restore a photo", err);
    }
  }
  if (!photos.length) showDemo();
  else layoutPhotos();
  renderMemoryManager();
}
async function clearSavedPhotos() {
  try {
    await clearPhotos();
  } catch (err) {
    console.warn("Could not clear photo store", err);
  }
  closePhoto();
  for (const p of photos) p.dispose();
  photos.length = 0;
  playSfx("clear");
  showDemo();
  renderMemoryManager();
  toast("我的照片已取下，示例回忆回来了");
}

// A small private album inside the studio drawer. Captions can be rewritten
// and a single photo can be taken down without clearing the rest.
function ensureMemoryManager() {
  if ($("memoryManager")) return;
  const anchor = $("secPhotos");
  if (!anchor) return;
  const section = anchor.closest(".studio-section, section, .panel__section") || anchor.parentElement;
  if (!section) return;
  const box = document.createElement("div");
  box.id = "memoryManager";
  box.className = "xw-memory-manager";
  box.innerHTML = [
    '<div class="xw-memory-head"><p class="xw-kicker">YOUR MEMORIES</p><span id="memoryManagerCount"></span></div>',
    '<p class="empty-state" id="memoryManagerEmpty"></p>',
    '<div class="xw-memory-grid" id="memoryManagerGrid"></div>',
  ].join("");
  section.append(box);
  const grid = box.querySelector("#memoryManagerGrid");
  grid?.addEventListener("change", async (e) => {
    const titleInput = e.target.closest("[data-photo-caption]");
    if (titleInput) {
      const p = photos.find((photo) => photo.id === titleInput.dataset.photoCaption);
      if (!p || p.demo) return;
      const clean = normalizePhotoTitle(titleInput.value);
      titleInput.value = clean;
      if (p.caption === clean) return;
      await commitPhotoMeta(p, { caption: clean }, { savedToast: "标题已经记在这张照片上" });
      return;
    }
    const dateInput = e.target.closest("[data-photo-date]");
    if (!dateInput) return;
    const p = photos.find((photo) => photo.id === dateInput.dataset.photoDate);
    if (!p || p.demo) return;
    const raw = dateInput.value;
    const nextDate = photoDateFromInput(raw);
    if (raw && !nextDate) {
      dateInput.value = photoDateToInput(p.date);
      toast("这个日期超出范围了，请选择 0001 到 9999 年之间的日期");
      return;
    }
    if (p.date === nextDate) {
      dateInput.value = photoDateToInput(p.date);
      return;
    }
    await commitPhotoMeta(p, { date: nextDate }, { savedToast: "日期已经记在这张照片上" });
  });
  grid?.addEventListener("input", (e) => {
    const input = e.target.closest("[data-photo-caption]");
    if (!input) return;
    const chars = Array.from(input.value);
    if (chars.length > PHOTO_TITLE_MAX) input.value = chars.slice(0, PHOTO_TITLE_MAX).join("");
  });
  grid?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("[data-photo-caption]")) {
      e.preventDefault();
      e.target.blur();
    }
  });
  grid?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-photo-remove]");
    if (!btn) return;
    const p = photos.find((photo) => photo.id === btn.dataset.photoRemove);
    if (!p) return;
    const yes = await askConfirm({
      title: "取下这一段回忆？",
      body: `“${p.caption || p.date || "这张照片"}”会从这棵树上和本地相册里移除，其他回忆与愿望不会受影响。`,
      confirmLabel: "取下这张",
    });
    if (!yes) {
      openStudio(true);
      return;
    }
    if (state.focused === p) closePhoto();
    if (state.hovered === p) state.hovered = null;
    try {
      if (p.id) await deletePhoto(p.id);
    } catch (err) {
      console.warn("Could not delete the photo from IndexedDB", err);
      toast("已从树上取下，但本地相册的记录没有删掉");
    }
    const i = photos.indexOf(p);
    if (i >= 0) photos.splice(i, 1);
    p.dispose();
    if (!photos.length) showDemo();
    layoutPhotos();
    renderMemoryManager();
    playSfx("delete");
    toast("这一段回忆已经取下");
    openStudio(true);
  });
}
function renderMemoryManager() {
  if (giftMode) return;
  ensureMemoryManager();
  const grid = $("memoryManagerGrid");
  if (!grid) return;
  const mine = photos.filter((p) => !p.demo);
  const overBy = Math.max(0, mine.length - MAX_PHOTOS);
  setText($("memoryManagerCount"), overBy ? `${mine.length} / ${MAX_PHOTOS} · 请取下 ${overBy} 张` : `${mine.length} / ${MAX_PHOTOS}`);
  const empty = $("memoryManagerEmpty");
  if (empty) {
    empty.hidden = mine.length > 0;
    empty.textContent = "现在挂着的是示例回忆。上传自己的照片后，会替换它们；在这里还可以给每张照片改标题和日期，或单独取下。";
  }
  grid.hidden = mine.length === 0;
  grid.replaceChildren();
  mine.forEach((p, idx) => {
    const card = document.createElement("div");
    card.className = "xw-memory-card";
    const img = document.createElement("img");
    if (!p.thumbUrl) p.thumbUrl = p.paperCanvas.toDataURL("image/jpeg", 0.74);
    img.src = p.thumbUrl;
    img.alt = p.alt || p.caption || p.date || "回忆照片";
    img.dataset.photoThumb = p.id || "";
    img.loading = "lazy";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "xw-memory-caption";
    input.value = p.caption || "";
    input.placeholder = "未命名的回忆";
    input.dataset.photoCaption = p.id || "";
    input.setAttribute("aria-label", `第 ${idx + 1} 张回忆的标题`);
    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.className = "xw-memory-date";
    dateInput.value = photoDateToInput(p.date);
    dateInput.min = "0001-01-01";
    dateInput.max = "9999-12-31";
    dateInput.dataset.photoDate = p.id || "";
    dateInput.setAttribute("aria-label", `第 ${idx + 1} 张回忆的日期`);
    dateInput.title = "日期（留空则不显示）";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "xw-memory-remove";
    remove.dataset.photoRemove = p.id || "";
    remove.setAttribute("aria-label", `取下回忆：${p.caption || p.date || "照片"}`);
    remove.textContent = "取下";
    card.append(img, input, dateInput, remove);
    grid.append(card);
  });
}

// ─────────────────────────────────────────────────────────────
// Wishes → real stars around the tree top
// ─────────────────────────────────────────────────────────────
const WISH_KEY = "xw-wishes-v1";
const DEFAULT_WISHES = [{
  id: "demo-wish",
  text: "愿这一年的微光，都落在你身上。",
  createdAt: Date.now(),
  demo: true,
}];
let wishes = loadWishes();
let recentWishId = null;
let wishGroup = null;
let wishStars = [];
let wishLineGeo = null;
let wishLine = null;
let wishStarTexture = null;

function loadWishes() {
  try {
    if (giftMode) {
      const embedded = Array.isArray(GIFT.wishes) ? GIFT.wishes : [];
      const clean = embedded
        .filter((w) => w && typeof w.text === "string" && w.text.trim())
        .slice(0, MAX_WISHES)
        .map((w, i) => ({
          id: String(w.id || `gift-wish-${i}`),
          text: w.text.trim().slice(0, 60),
          createdAt: Number(w.createdAt) || Date.now(),
          demo: !!w.demo,
        }));
      return clean.length ? clean : DEFAULT_WISHES.map((w) => ({ ...w }));
    }
    const raw = localStorage.getItem(WISH_KEY);
    if (!raw) return DEFAULT_WISHES.map((w) => ({ ...w }));
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) throw new Error("bad wishes");
    const clean = arr
      .filter((w) => w && typeof w.text === "string" && w.text.trim())
      .slice(0, MAX_WISHES)
      .map((w, i) => ({
        id: String(w.id || `wish-${Date.now()}-${i}`),
        text: w.text.trim().slice(0, 60),
        createdAt: Number(w.createdAt) || Date.now(),
        demo: !!w.demo,
      }));
    return clean.length ? clean : DEFAULT_WISHES.map((w) => ({ ...w }));
  } catch {
    return DEFAULT_WISHES.map((w) => ({ ...w }));
  }
}
function saveWishes() {
  if (giftMode) return;
  try {
    localStorage.setItem(WISH_KEY, JSON.stringify(wishes));
  } catch {
    toast("愿望已经挂上，但浏览器不允许本地保存；关闭页面前记得先保存明信片");
  }
}
function setupWishScene() {
  wishStarTexture = starPointTexture(96);
  wishGroup = new THREE.Group();
  scene.add(wishGroup);
  wishLineGeo = new THREE.BufferGeometry();
  wishLineGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAX_WISHES * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  wishLine = new THREE.LineSegments(wishLineGeo, new THREE.LineBasicMaterial({
    color: new THREE.Color("#ffdfae"),
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  }));
  wishLine.frustumCulled = false;
  scene.add(wishLine);
  rebuildWishStars();
}
function rebuildWishStars() {
  if (!wishGroup) return;
  for (const ws of wishStars) {
    wishGroup.remove(ws.sprite);
    ws.sprite.material.dispose();
  }
  wishStars = [];
  const colors = ["#ffe1a6", "#ff8fae", "#a9dcff", "#ffc88f"];
  wishes.forEach((w, i) => {
    const mat = new THREE.SpriteMaterial({
      map: wishStarTexture,
      color: new THREE.Color(colors[i % colors.length]),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(mat);
    const angle = i * 2.39996 + 0.7;
    const rr = 1.68 + (i % 4) * 0.3 + 0.18 * Math.sin(i * 1.6);
    const ws = {
      data: w,
      sprite,
      tree: new THREE.Vector3(Math.cos(angle) * rr, 3.38 + ((i * 0.618) % 1) * 2.48, Math.sin(angle) * rr * 0.8 + 0.42),
      galRad: 3.3 + (i % 5) * 0.62,
      galAng: i * 2.39996 + 0.5,
      galY: ((i % 3) - 1) * 0.42,
      phase: i * 1.72,
      baseScale: 0.5 + (i % 3) * 0.12,
      appear: w.id === recentWishId ? 0 : 1,
      burst: w.id === recentWishId ? 1 : 0,
    };
    sprite.userData.wish = w;
    wishGroup.add(sprite);
    wishStars.push(ws);
  });
  wishLineGeo.setDrawRange(0, wishes.length * 2);
  renderWishList();
}
function wishAt(x, y) {
  let best = null;
  let bestD = 26;
  for (const ws of wishStars) {
    tmpV.copy(ws.sprite.position).project(camera);
    if (tmpV.z > 1) continue;
    const sx = (tmpV.x * 0.5 + 0.5) * innerWidth;
    const sy = (-tmpV.y * 0.5 + 0.5) * innerHeight;
    const d = Math.hypot(sx - x, sy - y);
    if (d < bestD) {
      bestD = d;
      best = ws;
    }
  }
  return best;
}
function topStarAt(x, y) {
  tmpV.copy(star.position).project(camera);
  if (tmpV.z > 1) return false;
  const sx = (tmpV.x * 0.5 + 0.5) * innerWidth;
  const sy = (-tmpV.y * 0.5 + 0.5) * innerHeight;
  return Math.hypot(sx - x, sy - y) < 46;
}
function updateWishVisuals(time, dt, m) {
  if (!wishStars.length) {
    if (wishLine) wishLine.visible = false;
    return;
  }
  const wr = state.introWishReveal ?? 1;
  if (wishLine) {
    wishLine.visible = wr > 0.01;
    wishLine.material.opacity = 0.24 * wr;
  }
  const lpos = wishLineGeo.attributes.position.array;
  for (let i = 0; i < wishStars.length; i++) {
    const ws = wishStars[i];
    ws.appear = Math.min(1, ws.appear + dt * 1.5);
    ws.burst = Math.max(0, ws.burst - dt * 0.75);
    const ea = easeOutBack(clamp(ws.appear, 0, 1));
    const bob = Math.sin(time * 1.25 + ws.phase) * 0.085 * (1 - m * 0.3);
    tmpPos.copy(ws.tree);
    tmpPos.y += bob;
    const a = ws.galAng + (time * 0.24) / (1 + ws.galRad * 0.2);
    tmpV.set(Math.cos(a) * ws.galRad, ws.galY + Math.sin(time * 0.7 + ws.phase) * 0.11, Math.sin(a) * ws.galRad);
    applyGalaxyTilt(tmpV);
    tmpPos.lerp(tmpV, m);
    ws.sprite.position.copy(tmpPos);
    const beat = state.beat * 0.22 + ws.burst * 0.7 + state.filmWish * 0.45;
    const sc = ws.baseScale * Math.max(0.01, ea) * (1 + beat + Math.sin(time * 2.1 + ws.phase) * 0.05) * Math.max(0.002, wr);
    ws.sprite.scale.setScalar(sc);
    ws.sprite.material.opacity = (0.65 + 0.3 * Math.min(1, ea)) * wr;
    const j = i * 6;
    lpos[j] = star.position.x;
    lpos[j + 1] = star.position.y;
    lpos[j + 2] = star.position.z;
    lpos[j + 3] = ws.sprite.position.x;
    lpos[j + 4] = ws.sprite.position.y;
    lpos[j + 5] = ws.sprite.position.z;
  }
  wishLineGeo.attributes.position.needsUpdate = true;
}

function openWishReader(id) {
  const w = wishes.find((x) => x.id === id);
  if (!w) return;
  setText($("wishReaderText"), w.text);
  const d = new Date(w.createdAt);
  const date = Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
  setText($("wishReaderMeta"), `${w.demo ? "第一颗示例愿星" : "第 " + String(Math.max(1, wishes.filter((x) => !x.demo).indexOf(w) + 1)).padStart(2, "0") + " 颗愿星"}${date ? " · " + date : ""}`);
  openOverlay($("wishReaderModal"), ".modal__close");
}
function renderWishList() {
  const list = $("wishList");
  if (!list) return;
  list.replaceChildren();
  setText($("wishEmpty"), wishes.length ? "" : "还没有愿望星。写下第一句吧。");
  for (const w of wishes) {
    const li = document.createElement("li");
    li.className = "wish-item";
    const star = document.createElement("span");
    star.className = "wish-item__star";
    star.setAttribute("aria-hidden", "true");
    star.textContent = "✦";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "wish-item__open";
    open.dataset.wishOpen = w.id;
    open.textContent = w.text;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "wish-item__delete";
    del.dataset.wishDelete = w.id;
    del.setAttribute("aria-label", `取下愿望：${w.text}`);
    del.textContent = "取下";
    li.append(star, open, del);
    list.append(li);
  }
  setText($("wishCountLabel"), wishes.length ? `${wishes.length} 颗愿星亮着` : "");
}
function removeWish(id) {
  if (giftMode) return;
  const i = wishes.findIndex((w) => w.id === id);
  if (i < 0) return;
  wishes.splice(i, 1);
  if (recentWishId === id) recentWishId = null;
  saveWishes();
  rebuildWishStars();
  playSfx("clear");
  toast("这颗愿望星已经轻轻取下");
}
function submitWish() {
  if (giftMode) return;
  const field = $("wishText");
  const err = $("wishError");
  if (!field) return;
  const text = field.value.replace(/\s+/g, " ").trim();
  if (!text) {
    setText(err, "先写下一句愿望，再把它挂到树上。");
    field.focus();
    return;
  }
  if (wishes.length >= MAX_WISHES) {
    setText(err, `树梢最多挂 ${MAX_WISHES} 颗愿星，请先取下一条旧愿望。`);
    return;
  }
  setText(err, "");
  const wish = { id: `wish-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text: text.slice(0, 60), createdAt: Date.now() };
  wishes.push(wish);
  recentWishId = wish.id;
  saveWishes();
  rebuildWishStars();
  state.wishBurstAt = performance.now();
  field.value = "";
  updateWishCounter();
  hideOverlay();
  playSfx("wish");
  toast("愿望已经挂上星梢");
  if (state.mode === "tree") {
    setMode("tree");
  }
}
function updateWishCounter() {
  const field = $("wishText");
  const c = $("wishCounter");
  if (field && c) c.textContent = `${[...field.value].length} / 60`;
}

// ─────────────────────────────────────────────────────────────
// Overlay manager + dynamically owned components
// ─────────────────────────────────────────────────────────────
function injectDynamicUi() {
  if ($("xwModals")) return;
  const host = document.createElement("div");
  host.id = "xwModals";
  host.innerHTML = [
    '<div class="modal" id="wishModal" aria-hidden="true">',
    '  <div class="modal__scrim" data-xw-close></div>',
    '  <div class="modal__dialog paper-card xw-wish-dialog" role="dialog" aria-modal="true" aria-labelledby="wishTitle" tabindex="-1">',
    '    <button class="modal__close" type="button" data-xw-close aria-label="关闭许愿">×</button>',
    '    <p class="modal__eyebrow">MAKE A WISH · 12 / 25</p>',
    '    <h2 class="modal__title" id="wishTitle">把愿望，挂上星梢</h2>',
    '    <p class="modal__lead">写下一句想留住的话。它会变成树梢的一颗新星，也会陪你散进星河。</p>',
    '    <form id="wishForm" novalidate>',
    '      <label class="field__label" for="wishText">你的愿望</label>',
    '      <textarea class="textarea" id="wishText" name="wish" rows="3" maxlength="60" placeholder="愿明年的我们，都比今年更勇敢一点。"></textarea>',
    '      <div class="xw-field-foot"><span class="form-error" id="wishError" role="alert"></span><span id="wishCounter">0 / 60</span></div>',
    '      <div class="modal__actions"><button class="btn-ghost" type="button" data-xw-close>先想想</button><button class="btn-primary" type="submit">挂到树上 <span aria-hidden="true">✦</span></button></div>',
    '    </form>',
    '    <div class="xw-wish-existing">',
    '      <div class="xw-wish-head"><p class="xw-kicker">已经点亮的愿望</p><span id="wishCountLabel"></span></div>',
    '      <p class="empty-state" id="wishEmpty"></p>',
    '      <ul class="xw-wish-list" id="wishList"></ul>',
    '    </div>',
    '  </div>',
    '</div>',
    '<div class="modal" id="wishReaderModal" aria-hidden="true">',
    '  <div class="modal__scrim" data-xw-close></div>',
    '  <div class="modal__dialog paper-card xw-wish-reader" role="dialog" aria-modal="true" aria-labelledby="wishReaderTitle" tabindex="-1">',
    '    <button class="modal__close" type="button" data-xw-close aria-label="关闭愿望卡">×</button>',
    '    <p class="modal__eyebrow" id="wishReaderTitle">A WISH UPON A STAR</p>',
    '    <div class="xw-wish-reader__star" aria-hidden="true"><i></i></div>',
    '    <blockquote id="wishReaderText"></blockquote>',
    '    <p class="xw-wish-reader__meta" id="wishReaderMeta"></p>',
    '    <div class="modal__actions modal__actions--center"><button class="btn-primary" type="button" data-xw-close>收好这颗星</button></div>',
    '  </div>',
    '</div>',
    '<div class="modal" id="exportModal" aria-hidden="true">',
    '  <div class="modal__scrim" data-xw-close></div>',
    '  <div class="modal__dialog paper-card xw-export-dialog" role="dialog" aria-modal="true" aria-labelledby="exportTitle" tabindex="-1">',
    '    <button class="modal__close" type="button" data-xw-close aria-label="关闭保存面板">×</button>',
    '    <p class="modal__eyebrow">KEEP THE NIGHT</p>',
    '    <h2 class="modal__title" id="exportTitle">把这一晚，寄给想念的人</h2>',
    '    <p class="modal__lead">明信片有两款横版成品卡——圣诞树与星河——以及保留原设计的竖版；星动短片从星坛亮起、圣诞树成形开始，让每张回忆放慢脚步来到眼前，最后在星河与大标题里收住。HTML 回忆页把这一整夜装进一个可离线分享的文件。</p>',
    '    <div class="xw-export-grid">',
    '      <button class="xw-export-card" type="button" data-export="postcard-landscape-tree"><span class="xw-export-card__mark">A</span><b>明信片 · 横版 · 圣诞树</b><small>2400 × 1500 · PNG · 金色流星与烟花</small></button>',
    '      <button class="xw-export-card" type="button" data-export="postcard-landscape-galaxy"><span class="xw-export-card__mark">B</span><b>明信片 · 横版 · 星河</b><small>2400 × 1500 · PNG · 星河与回忆星泡</small></button>',
    '      <button class="xw-export-card" type="button" data-export="postcard-portrait"><span class="xw-export-card__mark">C</span><b>明信片 · 竖版</b><small>1350 × 1688 · PNG · 经典竖构图</small></button>',
    '      <button class="xw-export-card" type="button" data-export="film-landscape"><span class="xw-export-card__mark">D</span><b>星动短片 · 横版</b><small data-film-meta>全部回忆逐张入镜 · 1080p · 带配乐</small></button>',
    '      <button class="xw-export-card" type="button" data-export="film-portrait"><span class="xw-export-card__mark">E</span><b>星动短片 · 竖版</b><small data-film-meta>全部回忆逐张入镜 · 1080p · 带配乐</small></button>',
    '      <button class="xw-export-card xw-export-card--gift" type="button" data-export="gift-html"><span class="xw-export-card__mark">✦</span><b>HTML · 回忆礼物页</b><small>单个离线文件 · 只读回忆与手势 · 保留音乐和场景偏好</small></button>',
    '    </div>',
    '    <div class="xw-export-progress" id="exportProgress" hidden><div class="xw-export-bar"><i id="exportBar"></i></div><p id="exportStatus" role="status" aria-live="polite"></p></div>',
    '    <div class="xw-export-result" id="exportResult" hidden></div>',
    '    <p class="xw-export-foot">一切都在你的浏览器里完成。照片、愿望与音乐不会上传到任何服务器。</p>',
    '  </div>',
    '</div>',
    '<div class="modal" id="confirmModal" aria-hidden="true">',
    '  <div class="modal__scrim" data-xw-close></div>',
    '  <div class="modal__dialog paper-card xw-confirm" role="dialog" aria-modal="true" aria-labelledby="confirmTitle" tabindex="-1">',
    '    <button class="modal__close" type="button" data-xw-close aria-label="取消">×</button>',
    '    <p class="modal__eyebrow">A SMALL PAUSE</p>',
    '    <h2 class="modal__title" id="confirmTitle">确认</h2>',
    '    <p class="modal__lead" id="confirmBody"></p>',
    '    <div class="modal__actions"><button class="btn-ghost" type="button" data-xw-close>取消</button><button class="btn-danger" type="button" id="confirmYes">确认</button></div>',
    '  </div>',
    '</div>',
    '<div class="modal" id="photoMetaModal" aria-hidden="true">',
    '  <div class="modal__scrim" data-xw-close></div>',
    '  <div class="modal__dialog paper-card xw-photo-meta" role="dialog" aria-modal="true" aria-labelledby="photoMetaTitle" tabindex="-1">',
    '    <button class="modal__close" type="button" data-xw-close aria-label="关闭照片信息编辑">×</button>',
    '    <p class="modal__eyebrow">A NOTE FOR THIS MEMORY</p>',
    '    <h2 class="modal__title" id="photoMetaTitle">给这张回忆，题一行字</h2>',
    '    <p class="modal__lead">标题和日期会留在拍立得、放大照片、星动短片和回忆礼物里，只保存在这台设备上。</p>',
    '    <form id="photoMetaForm" novalidate>',
    '      <div class="field xw-photo-meta__field">',
    '        <label class="field__label" for="photoMetaCaption">标题</label>',
    '        <input class="input xw-photo-meta__input" id="photoMetaCaption" name="caption" type="text" autocomplete="off" placeholder="未命名的回忆" aria-describedby="photoMetaCaptionHint">',
    '        <div class="xw-photo-meta__hint"><span id="photoMetaCaptionHint">留空时只显示日期，不会用日期当标题。</span><span id="photoMetaCaptionCount" aria-live="polite">0 / 28</span></div>',
    '      </div>',
    '      <div class="field xw-photo-meta__field">',
    '        <label class="field__label" for="photoMetaDate">日期</label>',
    '        <input class="input xw-photo-meta__input xw-photo-meta__date" id="photoMetaDate" name="date" type="date" min="0001-01-01" max="9999-12-31" aria-describedby="photoMetaDateHint photoMetaError">',
    '        <p class="xw-photo-meta__hint" id="photoMetaDateHint">默认取文件日期，读不到就用上传当天；清空则不显示日期。</p>',
    '      </div>',
    '      <p class="form-error xw-photo-meta__error" id="photoMetaError" role="alert" hidden></p>',
    '      <button class="xw-photo-meta__reset" type="button" id="photoMetaReset">恢复默认标题与日期</button>',
    '      <div class="modal__actions">',
    '        <button class="btn-ghost" type="button" data-xw-close>取消</button>',
    '        <button class="btn-primary" type="submit">收好修改</button>',
    '      </div>',
    '    </form>',
    '  </div>',
    '</div>',
  ].join("\n");
  document.body.append(host);

  const photoDock = document.createElement("div");
  photoDock.id = "photoDock";
  photoDock.className = "photo-dock";
  photoDock.hidden = true;
  photoDock.innerHTML = [
    '<div class="photo-dock__copy">',
    '  <span class="photo-dock__index" id="photoIndex"></span>',
    '  <span class="photo-dock__meta" id="photoDockMeta"></span>',
    '  <p class="photo-dock__caption" id="photoDockCaption"></p>',
    '</div>',
    '<div class="photo-dock__actions">',
    '  <button type="button" class="photo-dock__nav" id="photoPrev" aria-label="上一张回忆">‹</button>',
    '  <button type="button" class="photo-dock__nav" id="photoNext" aria-label="下一张回忆">›</button>',
    '  <button type="button" class="photo-dock__edit" id="photoEdit" aria-label="编辑标题和日期" title="编辑标题和日期">',
    '    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l4.2-1 10-10a2.2 2.2 0 0 0-3.1-3.1l-10 10L4 20Z"/><path d="M13.8 7.2l3 3"/></svg>',
    '    <span>编辑</span>',
    '  </button>',
    '  <button type="button" class="photo-dock__close" id="photoClose">收好</button>',
    '</div>',
  ].join("\n");
  document.body.append(photoDock);

  const introSkip = document.createElement("button");
  introSkip.type = "button";
  introSkip.id = "introSkip";
  introSkip.className = "intro-skip";
  introSkip.textContent = "跳过开场";
  introSkip.setAttribute("aria-label", "跳过入场动画");
  introSkip.hidden = true;
  document.body.append(introSkip);
}

// ─────────────────────────────────────────────────────────────
// Interactive stardust — eight drifting colour spirits around the fir.
// Tap to let one melt into its natural tier, or carry it into any tier.
// ─────────────────────────────────────────────────────────────
const stardustProject = new THREE.Vector3();
const stardustPulseWhite = new THREE.Color(1, 1, 1);
function hexRgbTriplet(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}
function ensureStardustUi() {
  if (stardustView.layer) return;
  const layer = document.createElement("div");
  layer.id = "stardustLayer";
  layer.className = "stardust-layer";
  layer.hidden = true;
  layer.setAttribute("role", "group");
  layer.setAttribute("aria-label", "可融入树身的星屑光色");
  const spark = '<svg class="stardust-mote__spark" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C13.2 7.7 16.3 10.8 24 12C16.3 13.2 13.2 16.3 12 24C10.8 16.3 7.7 13.2 0 12C7.7 10.8 10.8 7.7 12 0Z" fill="currentColor"/></svg>';
  for (const data of STARDUST_PALETTE) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "stardust-mote";
    btn.dataset.stardust = data.id;
    btn.style.setProperty("--tint", data.tint);
    btn.style.setProperty("--tint-rgb", hexRgbTriplet(data.tint));
    btn.setAttribute("aria-label", `${data.name}星屑：点按融进树身，或拖到树上喜欢的高度`);
    btn.innerHTML = [
      '<span class="stardust-mote__halo" aria-hidden="true"></span>',
      '<span class="stardust-mote__orbit" aria-hidden="true"></span>',
      '<span class="stardust-mote__core" aria-hidden="true"></span>',
      spark,
      '<span class="stardust-mote__satellite" aria-hidden="true"></span>',
      `<span class="stardust-mote__label" aria-hidden="true">${data.name}</span>`,
    ].join("");
    layer.append(btn);
    const mote = { data, button: btn, x: 0, y: 0, phase: data.phase, pace: 1 };
    stardustView.motes.push(mote);
    btn.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "mouse" && !stardustView.pointer) setStardustHover(data.id);
    });
    btn.addEventListener("pointerleave", () => {
      if (stardustView.hoveredId === data.id && !(stardustView.pointer && stardustView.pointer.data.id === data.id)) setStardustHover(null);
    });
    btn.addEventListener("focus", () => { if (btn.matches(":focus-visible") || stardustView.live) setStardustHover(data.id); });
    btn.addEventListener("blur", () => {
      if (stardustView.hoveredId === data.id && !(stardustView.pointer && stardustView.pointer.data.id === data.id)) setStardustHover(null);
    });
    btn.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (!stardustView.live || stardustView.pointer) return;
      e.preventDefault();
      stardustView.pointer = {
        id: e.pointerId,
        data,
        button: btn,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: false,
        over: null,
      };
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      btn.classList.add("is-pressing");
      setStardustHover(data.id);
    });
    btn.addEventListener("pointermove", (e) => {
      const p = stardustView.pointer;
      if (!p || p.id !== e.pointerId) return;
      p.x = e.clientX;
      p.y = e.clientY;
      if (!p.moved && Math.hypot(p.x - p.startX, p.y - p.startY) > 6) {
        p.moved = true;
        p.button.classList.add("is-dragging");
        layer.classList.add("is-dragging");
      }
      if (p.moved) {
        p.over = treeDropInfoAt(p.x, p.y);
        p.button.classList.toggle("is-over-tree", !!p.over);
        showStardustGhost(p.over, data);
      }
    });
    btn.addEventListener("pointerup", (e) => {
      const p = stardustView.pointer;
      if (!p || p.id !== e.pointerId) return;
      const moved = p.moved;
      const info = moved ? treeDropInfoAt(e.clientX, e.clientY) : null;
      const { data: picked } = p;
      endStardustPointer();
      if (!moved) quickAddStardust(picked.id);
      else if (info) addStardustDrop(picked.id, info.u, "drag");
    });
    btn.addEventListener("pointercancel", () => { if (stardustView.pointer?.button === btn) endStardustPointer(); });
    btn.addEventListener("lostpointercapture", () => { if (stardustView.pointer?.button === btn) endStardustPointer(); });
    btn.addEventListener("click", (e) => {
      // Pointer taps are completed on pointerup; detail === 0 is keyboard activation.
      if (e.detail === 0) quickAddStardust(data.id);
    });
  }
  const ghost = document.createElement("div");
  ghost.id = "stardustDropGhost";
  ghost.className = "stardust-drop-ghost";
  ghost.hidden = true;
  ghost.setAttribute("aria-hidden", "true");
  document.body.append(layer, ghost);
  stardustView.layer = layer;
  stardustView.ghost = ghost;
}
function setStardustHover(id) {
  if (stardustView.hoveredId === id) return;
  stardustView.hoveredId = id;
  for (const mote of stardustView.motes) mote.button.classList.toggle("is-hovered", mote.data.id === id);
}
function showStardustGhost(info, data) {
  const ghost = stardustView.ghost;
  if (!ghost) return;
  if (!info) {
    ghost.hidden = true;
    return;
  }
  ghost.hidden = false;
  ghost.style.setProperty("--tint", data.tint);
  ghost.style.setProperty("--tint-rgb", hexRgbTriplet(data.tint));
  ghost.style.left = `${info.centerX.toFixed(1)}px`;
  ghost.style.top = `${info.screenY.toFixed(1)}px`;
  ghost.style.width = `${Math.max(18, info.right - info.left).toFixed(1)}px`;
}
function endStardustPointer() {
  const p = stardustView.pointer;
  if (p) {
    p.button.classList.remove("is-pressing", "is-dragging", "is-over-tree");
    try { p.button.hasPointerCapture?.(p.id) && p.button.releasePointerCapture(p.id); } catch { /* ignore */ }
  }
  stardustView.pointer = null;
  stardustView.layer?.classList.remove("is-dragging");
  if (stardustView.ghost) stardustView.ghost.hidden = true;
  for (const mote of stardustView.motes) mote.button.classList.remove("is-over-tree");
  if (document.activeElement?.classList?.contains("stardust-mote")) setStardustHover(document.activeElement.dataset.stardust || null);
  else setStardustHover(null);
}
function projectStardustPoint(x, y, z, out) {
  out.set(x, y, z).project(camera);
  return out;
}
function treeDropInfoAt(clientX, clientY) {
  const top = projectStardustPoint(0, TREE.base + TREE.height + 0.5, 0, stardustProject);
  const topX = (top.x * 0.5 + 0.5) * innerWidth;
  const topY = (-top.y * 0.5 + 0.5) * innerHeight;
  const base = projectStardustPoint(0, TREE.base, 0, stardustProject);
  const baseY = (-base.y * 0.5 + 0.5) * innerHeight;
  if (clientY < topY - 8 || clientY > baseY + 34) return null;
  const u = clamp((baseY - clientY) / Math.max(1, baseY - topY), 0.03, 0.97);
  const yWorld = TREE.base + u * TREE.height;
  const r = TREE.radius * Math.pow(1 - u * 0.95, 0.94) * 1.04 + 0.18;
  const left = projectStardustPoint(-r, yWorld, 0, stardustProject);
  const lx = (left.x * 0.5 + 0.5) * innerWidth;
  const right = projectStardustPoint(r, yWorld, 0, stardustProject);
  const rx = (right.x * 0.5 + 0.5) * innerWidth;
  const pad = innerWidth <= 760 ? 30 : 24;
  if (clientX < Math.min(lx, rx) - pad || clientX > Math.max(lx, rx) + pad) return null;
  return {
    u: clamp(u, 0.06, 0.95),
    topY,
    baseY,
    screenY: clientY,
    centerX: (lx + rx) * 0.5,
    left: Math.min(lx, rx),
    right: Math.max(lx, rx),
  };
}
function saveStardustDrops() {
  try {
    localStorage.setItem(STARDUST_KEY, JSON.stringify(stardustDrops.map((d) => ({ id: d.id, y: Number(d.y.toFixed(3)) }))));
  } catch { /* private mode — colour layers still live for this visit */ }
}
function applyStardustUniforms() {
  const colors = particleUniforms.uTintColor.value;
  const ys = particleUniforms.uTintY.value;
  const strengths = particleUniforms.uTintStrength.value;
  for (let i = 0; i < MAX_STARDUST; i++) {
    const d = stardustDrops[i];
    if (d) {
      colors[i].copy(stardustColorById.get(d.id));
      ys[i] = d.y;
      strengths[i] = d.strength;
    } else {
      colors[i].setRGB(0, 0, 0);
      ys[i] = 0;
      strengths[i] = 0;
    }
  }
}
function triggerStardustPulse(def, y) {
  const sp = stardustPulse.sprite;
  const angle = stardustDrops.length * 2.39996 + 0.4;
  const r = TREE.radius * Math.pow(1 - clamp(y, 0.02, 0.98), 0.94) * 0.92;
  sp.position.set(Math.cos(angle) * r, TREE.base + clamp(y, 0.02, 0.98) * TREE.height, Math.sin(angle) * r * 0.92 + 0.26);
  sp.material.color.copy(stardustColorById.get(def.id)).lerp(stardustPulseWhite, 0.28);
  sp.material.opacity = 0.9;
  sp.scale.setScalar(1.1);
  sp.visible = true;
  stardustPulse.age = 0;
}
function updateStardustPulse(dt) {
  const sp = stardustPulse.sprite;
  if (!sp.visible) return;
  stardustPulse.age += dt;
  const k = clamp(stardustPulse.age / stardustPulse.life, 0, 1);
  sp.scale.setScalar(1.1 + k * 5.2);
  sp.material.opacity = Math.pow(1 - k, 1.7) * 0.86;
  if (k >= 1) sp.visible = false;
}
function updateStardustResetUi() {
  const b = $("btnResetStardust");
  if (!b) return;
  b.disabled = stardustDrops.length === 0;
  b.textContent = stardustDrops.length ? `恢复原本星光 · ${stardustDrops.length}/${MAX_STARDUST}` : "恢复原本星光";
}
function addStardustDrop(id, y, source = "tap") {
  const def = stardustById.get(id);
  if (!def) return false;
  if (stardustDrops.length >= MAX_STARDUST) {
    toast("已经有八缕星色融进树身；到「设置」里恢复原本星光，再揉新的颜色。", "high");
    return false;
  }
  const drop = { id, y: clamp(Number(y) || def.defaultY, 0.06, 0.95), strength: 0, from: source };
  stardustDrops.push(drop);
  saveStardustDrops();
  applyStardustUniforms();
  triggerStardustPulse(def, drop.y);
  updateStardustResetUi();
  playSfx("chime");
  toast(`「${def.name}」的星屑，已揉进树身。`, "high");
  return true;
}
function quickAddStardust(id) {
  const def = stardustById.get(id);
  if (!def) return false;
  if (!stardustView.live) return false;
  return addStardustDrop(id, def.defaultY, "tap");
}
function resetStardust() {
  if (!stardustDrops.length) return;
  stardustDrops.length = 0;
  saveStardustDrops();
  applyStardustUniforms();
  updateStardustResetUi();
  playSfx("clear");
  toast("树光回到了最初的颜色。", "high");
}
function stardustAvailableNow() {
  return (
    state.intro >= 1 &&
    !state.exporting &&
    !state.film?.active &&
    !state.focused &&
    !state.modalOpen &&
    !state.panelOpen &&
    !state.uiClean &&
    state.mode === "tree" &&
    state.mix < 0.08
  );
}
function updateStardust(dt, time) {
  // Colour layers keep dissolving into the fir even while the picker is hidden.
  let dirty = false;
  for (const d of stardustDrops) {
    if (d.strength < 1) {
      d.strength = Math.min(1, d.strength + dt * 0.9);
      dirty = true;
    }
  }
  if (dirty || stardustView.lastStrengthDirty) {
    const strengths = particleUniforms.uTintStrength.value;
    for (let i = 0; i < MAX_STARDUST; i++) strengths[i] = stardustDrops[i]?.strength || 0;
  }
  const stillAnimating = stardustDrops.some((d) => d.strength < 1);
  stardustView.lastStrengthDirty = stillAnimating;
  updateStardustPulse(dt);
  const live = stardustAvailableNow();
  if (live !== stardustView.live) {
    stardustView.live = live;
    const layer = stardustView.layer;
    if (layer) layer.hidden = !live;
    if (!live) {
      if (stardustView.pointer) endStardustPointer();
      setStardustHover(null);
      if (stardustView.ghost) stardustView.ghost.hidden = true;
    } else if (!stardustView.hinted) {
      stardustView.hinted = true;
      let shown = "1";
      try { shown = sessionStorage.getItem("xw-stardust-hint") || ""; } catch { /* ignore */ }
      if (!shown) {
        try { sessionStorage.setItem("xw-stardust-hint", "1"); } catch { /* ignore */ }
        setTimeout(() => {
          if (stardustView.live && !state.modalOpen) toast("树旁的星屑会发光——点按，或拖到树上，把它的颜色留在今晚。", "high");
        }, 850);
      }
    }
  }
  if (!live) return;
  const narrow = innerWidth <= 760;
  const still = prefersReduced();
  for (let i = 0; i < stardustView.motes.length; i++) {
    const mote = stardustView.motes[i];
    const id = mote.data.id;
    const active = stardustView.hoveredId === id || (stardustView.pointer && stardustView.pointer.data.id === id);
    const targetPace = active ? 0.17 : 1;
    mote.pace += (targetPace - mote.pace) * Math.min(1, dt * 4.5);
    mote.phase += dt * mote.pace;
    const base = narrow ? mote.data.mobileAt : mote.data.at;
    let nx = base[0];
    let ny = base[1];
    let scale = 1;
    if (!still) {
      nx += Math.sin(mote.phase * 0.42 + i * 1.7) * (narrow ? 0.007 : 0.017) + Math.sin(mote.phase * 0.83 + i) * (narrow ? 0.003 : 0.006);
      ny += Math.cos(mote.phase * 0.36 + i * 1.3) * (narrow ? 0.016 : 0.024);
      scale = 0.92 + 0.075 * Math.sin(mote.phase * 1.15 + i);
    }
    const p = stardustView.pointer;
    if (p && p.data.id === id && p.moved) {
      nx = p.x / innerWidth;
      ny = p.y / innerHeight;
      scale = 1.1;
    } else if (active) {
      scale = still ? 1.06 : 1.16;
    }
    const x = nx * innerWidth;
    const y = ny * innerHeight;
    mote.x = x;
    mote.y = y;
    mote.button.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
  }
}

let overlayState = { current: null, lastFocus: null };
// The photo whose title/date is being edited in the paper dialog (null when closed).
let photoMetaEdit = null;
function hideOverlay(restoreFocus = true) {
  const m = overlayState.current;
  if (!m) return;
  m.classList.remove("open");
  m.setAttribute("aria-hidden", "true");
  overlayState.current = null;
  state.modal = null;
  state.modalOpen = false;
  document.body.classList.remove("modal-open");
  if (!state.film?.active) controls.enabled = true;
  const last = overlayState.lastFocus;
  overlayState.lastFocus = null;
  if (restoreFocus && last && document.contains(last)) {
    requestAnimationFrame(() => last.focus?.({ preventScroll: true }));
  }
  if (m.id === "confirmModal" && confirmState.resolve) {
    const resolve = confirmState.resolve;
    confirmState.resolve = null;
    resolve(false);
  }
  if (m.id === "photoMetaModal") photoMetaEdit = null;
  if (m.id === "filmModal") m.remove();
  setTimeout(() => {
    if (!m.classList.contains("open")) m.hidden = true;
  }, 220);
}
function openOverlay(modal, initialFocus = null, { keepPhoto = false } = {}) {
  if (!modal) return;
  if (overlayState.current && overlayState.current !== modal) {
    overlayState.current.classList.remove("open");
    overlayState.current.setAttribute("aria-hidden", "true");
  }
  if (!overlayState.current) overlayState.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  overlayState.current = modal;
  state.modal = modal;
  state.modalOpen = true;
  if (!keepPhoto) closePhoto();
  if (state.panelOpen) setPanelOpen(false);
  controls.enabled = false;
  modal.hidden = false;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");
  requestAnimationFrame(() => {
    let target = typeof initialFocus === "string" ? modal.querySelector(initialFocus) : initialFocus;
    if (!target) target = modal.querySelector("textarea, input, button.btn-primary, button, .modal__dialog");
    target?.focus?.({ preventScroll: true });
  });
}
function focusTrap(e) {
  if (e.key !== "Tab" || !overlayState.current) return;
  const root = overlayState.current;
  const focusables = [...root.querySelectorAll('a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

// confirm modal is used for photo removal
const confirmState = { resolve: null };
function askConfirm({ title = "确认", body = "", confirmLabel = "确认" }) {
  return new Promise((resolve) => {
    if (confirmState.resolve) confirmState.resolve(false);
    confirmState.resolve = resolve;
    const modal = $("confirmModal");
    setText($("confirmTitle"), title);
    setText($("confirmBody"), body);
    setText($("confirmYes"), confirmLabel);
    openOverlay(modal, "#confirmYes");
  });
}

function updatePhotoMetaCounter() {
  const input = $("photoMetaCaption");
  const counter = $("photoMetaCaptionCount");
  if (!input || !counter) return;
  const length = [...normalizePhotoTitle(input.value)].length;
  counter.textContent = `${length} / ${PHOTO_TITLE_MAX}`;
  counter.classList.toggle("is-full", length >= PHOTO_TITLE_MAX);
}

function fitPhotoMetaTitleInput() {
  const input = $("photoMetaCaption");
  if (!input) return;
  const chars = Array.from(input.value);
  if (chars.length > PHOTO_TITLE_MAX) input.value = chars.slice(0, PHOTO_TITLE_MAX).join("");
  updatePhotoMetaCounter();
}

function setPhotoMetaError(message = "") {
  const error = $("photoMetaError");
  if (!error) return;
  error.textContent = message;
  error.hidden = !message;
}

function openPhotoMetaDialog(p) {
  if (giftMode || !p || p.demo || !p.id || !p.blob || state.film?.active || state.exporting) return;
  const modal = $("photoMetaModal");
  if (!modal) return;
  photoMetaEdit = p;
  $("photoMetaCaption").value = p.caption || "";
  $("photoMetaDate").value = photoDateToInput(p.date);
  setPhotoMetaError("");
  updatePhotoMetaCounter();
  openOverlay(modal, "#photoMetaCaption", { keepPhoto: true });
}

function resetPhotoMetaDialog() {
  const p = photoMetaEdit;
  if (!p) return;
  $("photoMetaCaption").value = "";
  $("photoMetaDate").value = photoDateToInput(p.defaultDate || p.date || "");
  setPhotoMetaError("");
  updatePhotoMetaCounter();
  $("photoMetaCaption")?.focus({ preventScroll: true });
}

function submitPhotoMetaDialog() {
  const p = photoMetaEdit;
  if (!p || giftMode || p.demo || !photos.includes(p)) {
    hideOverlay();
    return;
  }
  const caption = normalizePhotoTitle($("photoMetaCaption")?.value || "");
  const rawDate = $("photoMetaDate")?.value || "";
  const date = rawDate ? photoDateFromInput(rawDate) : "";
  if (rawDate && !date) {
    setPhotoMetaError("这个日期超出范围了，请选择 0001 到 9999 年之间的日期。");
    $("photoMetaDate")?.focus();
    return;
  }
  setPhotoMetaError("");
  hideOverlay();
  commitPhotoMeta(p, { caption, date }, { savedToast: "标题和日期已经收好" }).then((changed) => {
    if (changed) renderMemoryManager();
  });
}

function bindDynamicUi() {
  const host = $("xwModals");
  host?.addEventListener("click", (e) => {
    const closer = e.target.closest("[data-xw-close]");
    if (closer) {
      if (overlayState.current?.id === "confirmModal" && closersIsCancel(closer)) {
        const r = confirmState.resolve;
        confirmState.resolve = null;
        hideOverlay();
        r?.(false);
      } else hideOverlay();
      return;
    }
    const wishDel = e.target.closest("[data-wish-delete]");
    if (wishDel) {
      if (giftMode) return;
      const id = wishDel.dataset.wishDelete;
      const now = performance.now();
      if (wishDel.dataset.confirm === "1" && now - Number(wishDel.dataset.at || 0) < 3200) {
        removeWish(id);
      } else {
        wishDel.dataset.confirm = "1";
        wishDel.dataset.at = String(now);
        wishDel.textContent = "再点确认";
        wishDel.classList.add("is-armed");
        setTimeout(() => {
          if (wishDel.isConnected) {
            wishDel.dataset.confirm = "";
            wishDel.textContent = "取下";
            wishDel.classList.remove("is-armed");
          }
        }, 3400);
      }
      return;
    }
    const wishOpen = e.target.closest("[data-wish-open]");
    if (wishOpen) {
      openWishReader(wishOpen.dataset.wishOpen);
      return;
    }
    const exp = e.target.closest("[data-export]");
    if (exp) {
      if (exp.disabled) return;
      handleExportChoice(exp.dataset.export);
    }
  });
  on("wishForm", "submit", (e) => {
    e.preventDefault();
    submitWish();
  });
  on("wishText", "input", () => {
    setText($("wishError"), "");
    updateWishCounter();
  });
  on("confirmYes", "click", () => {
    const r = confirmState.resolve;
    confirmState.resolve = null;
    hideOverlay();
    r?.(true);
  });
  $("confirmModal")?.addEventListener("cancel", () => {});
  on("photoPrev", "click", () => {
    if (!state.focused || !photos.length) return;
    const i = photos.indexOf(state.focused);
    focusPhoto(photos[(i - 1 + photos.length) % photos.length]);
    playSfx("paper");
  });
  on("photoNext", "click", () => {
    if (!state.focused || !photos.length) return;
    const i = photos.indexOf(state.focused);
    focusPhoto(photos[(i + 1) % photos.length]);
    playSfx("paper");
  });
  on("photoClose", "click", closePhoto);
  on("photoEdit", "click", () => {
    if (state.focused) openPhotoMetaDialog(state.focused);
  });
  on("photoMetaForm", "submit", (e) => {
    e.preventDefault();
    submitPhotoMetaDialog();
  });
  on("photoMetaCaption", "input", fitPhotoMetaTitleInput);
  on("photoMetaDate", "input", () => setPhotoMetaError(""));
  on("photoMetaReset", "click", resetPhotoMetaDialog);
  // focus ring for dynamic dialogs + backdrop click
  host?.querySelectorAll(".modal").forEach((m) => {
    m.addEventListener("transitionend", () => {
      if (!m.classList.contains("open")) m.hidden = true;
    });
  });
  setInterval(() => updateCountdown(), 1000);
}
function closersIsCancel(el) {
  return el.matches(".modal__close, [data-xw-close].btn-ghost");
}

// ─────────────────────────────────────────────────────────────
// Audio hooks & transport
// ─────────────────────────────────────────────────────────────
const music = new Music();
function playSfx(kind) {
  if (!music.playing) return;
  try { music.playSfx?.(kind); } catch (err) { console.warn("SFX unavailable", err); }
}
function refreshMusicUi() {
  const btn = $("btnPlay");
  if (btn) {
    btn.classList.toggle("active", !!music.playing);
    btn.setAttribute("aria-pressed", String(!!music.playing));
    btn.setAttribute("aria-label", music.playing ? "暂停声音" : "打开声音");
    // the icon is drawn in CSS; keep the label short enough for the pill dock.
    if (btn.dataset.labelLocked !== "1") btn.textContent = music.playing ? "暂停" : "声音";
  }
  setText($("trackName"), music.mode === "file" ? music.trackName : t("builtinTrack"));
}
async function toggleSound() {
  try {
    await music.toggle();
    refreshMusicUi();
    if (music.playing) {
      music.setMood?.(state.mix > 0.55 ? "galaxy" : "winter");
      if (music.mode !== "file") music.playSfx?.("open");
    }
  } catch (err) {
    console.error(err);
    toast("声音没有成功开启，请再点一次或检查浏览器是否允许音频播放");
  }
}

// ─────────────────────────────────────────────────────────────
// Hand gestures (camera is opt-in; mouse and keyboard always work)
// ─────────────────────────────────────────────────────────────
const hs = {
  gesture: "none",
  count: 0,
  stable: "none",
  lastX: null,
  lastY: null,
  cursor: null,
  pinchFocus: createPinchFocusState(),
  gestureSwipe: createPhotoSwipeState(),
  swipeNotice: null,
  diag: {
    startedAt: 0, frames: 0, handFrames: 0, lostFrames: 0,
    rawPinchFrames: 0, pinchFrames: 0, transitions: 0, pinchDrops: 0, turns: 0,
    lastGesture: null, lastRaw: null, lastState: null, lastRenderAt: 0,
    last: null,
  },
};
let tracker = null;
let cameraBusy = false;

function setHandStatus(text) {
  setText($("camStatus"), text);
}
function resetGestureDiag() {
  hs.diag = {
    startedAt: performance.now(), frames: 0, handFrames: 0, lostFrames: 0,
    rawPinchFrames: 0, pinchFrames: 0, transitions: 0, pinchDrops: 0, turns: 0,
    lastGesture: null, lastRaw: null, lastState: null, lastRenderAt: 0,
    last: null, lastLost: true,
  };
  setText($("gestureDiagText"), t("gestureDiagIdle"));
}
function noteGestureDiagLost(now) {
  const d = hs.diag;
  d.frames++;
  d.lostFrames++;
  if (d.last && !d.lastLost) {
    if (hs.pinchFocus.active) d.pinchDrops++;
    d.lastLost = true;
  }
  renderGestureDiag(now);
}
function recordGestureDiag(h, g, now) {
  const d = hs.diag;
  d.frames++;
  d.handFrames++;
  const raw = h.rawGesture || "—";
  const state = h.state || "—";
  d.lastLost = false;
  if (raw === "pinch") d.rawPinchFrames++;
  if (g === "pinch") d.pinchFrames++;
  if (d.lastGesture !== null && d.lastGesture !== g) d.transitions++;
  if (d.lastGesture === "pinch" && g !== "pinch" && hs.pinchFocus.active) d.pinchDrops++;
  d.lastGesture = g;
  d.lastRaw = raw;
  d.lastState = state;
  d.last = {
    gesture: g, raw, state,
    pinch: Number.isFinite(h.rawPinch) ? h.rawPinch : h.pinch,
    openness: Number.isFinite(h.rawOpenness) ? h.rawOpenness : h.openness,
    supportReach: h.supportReach,
    extendedSupport: h.extendedSupport,
  };
  renderGestureDiag(now);
}
function renderGestureDiag(now, force = false) {
  const details = $("gestureDiag");
  const out = $("gestureDiagText");
  if (!details || !out || (!details.open && !force)) return;
  const d = hs.diag;
  if (!force && now - d.lastRenderAt < 140) return;
  d.lastRenderAt = now;
  if (!d.last) {
    out.textContent = d.lostFrames
      ? `未检测到手 · 采样 ${d.frames} 帧 · 未检测 ${d.lostFrames} 帧\n请将整只 OK 手放进画面，保持光线照到手掌。`
      : t("gestureDiagIdle");
    return;
  }
  const f = (v, n = 2) => Number.isFinite(v) ? v.toFixed(n) : "—";
  const sw = hs.gestureSwipe;
  out.textContent = [
    `采样 ${d.frames} 帧 · 有手 ${d.handFrames} · 未检测 ${d.lostFrames} · 原始/稳定捏住帧 ${d.rawPinchFrames}/${d.pinchFrames}`,
    `手势 ${d.last.gesture} · raw ${d.last.raw} · gate ${d.last.state} · 切换 ${d.transitions} 次 · 捏住时掉锁 ${d.pinchDrops} 次`,
    `捏距 ${f(d.last.pinch)} · 四指平均伸展 ${f(d.last.openness)} · 支援三指均值 ${f(d.last.supportReach)} · 伸直 ${Number.isFinite(d.last.extendedSupport) ? d.last.extendedSupport : "—"}/3`,
    `滑动 ${sw.phase} · dx ${f(sw.dx)} dy ${f(sw.dy)} · 已翻 ${d.turns} 次`,
    `提示：${$("camStatus")?.textContent?.trim() || "—"}`,
  ].join("\n");
}

// Pinch → enlarge, like the reference's "pull one photo up close" (upstream
// starlit-memories called focusPhoto(best) directly from grabAt). The pure
// gesture-focus state machine owns pinch-session semantics; this adapter only
// performs the app side effects: open the shared focus view, close it on
// release or hand loss, and never close a photo the user switched to by hand.
function canPinchFocusNow() {
  return state.intro >= 1 && !state.exporting && !state.film?.active && !state.modalOpen && !overlayState.current;
}
function pinchCandidateAt(x, y) {
  // More forgiving than the previous 110px/12% reach: 128px on desktop, at
  // least 72px on a phone, so a pinch does not need pixel-perfect aim.
  return nearestPhotoAt(x, y, Math.max(72, Math.min(128, innerWidth * 0.12)));
}
function settlePinchFocus(gesture) {
  const step = stepPinchFocus(hs.pinchFocus, {
    gesture,
    focused: state.focused || null,
    candidate: null,
    canAcquire: false,
  });
  hs.pinchFocus = step.state;
  // While a dialog is open (for example the title/date note) the photo behind it
  // must stay in place. Keep updating the gesture session, but don't let the hand
  // closing or leaving pull the focused photo out from under the dialog.
  if (!state.modalOpen) {
    if (step.close !== null && state.focused === step.close) {
      focusPhoto(null);
      playSfx("paper");
    }
  }
  return step;
}
function handlePinchFocus(gesture, x, y) {
  const before = hs.pinchFocus;
  const canAcquire = canPinchFocusNow();
  let candidate = null;
  if (gesture === "pinch" && canAcquire && !before.claimed && !before.owned && !state.focused) {
    candidate = pinchCandidateAt(x, y);
  }
  const step = stepPinchFocus(before, {
    gesture,
    focused: state.focused || null,
    candidate,
    canAcquire,
  });
  hs.pinchFocus = step.state;
  if (!state.modalOpen) {
    if (step.close !== null && state.focused === step.close) {
      focusPhoto(null);
      playSfx("paper");
    }
    if (step.open !== null && photos.includes(step.open)) {
      focusPhoto(step.open);
    }
  }
  return step;
}
function onHands(hands) {
  const cursor = $("handCursor");
  if (!hands.length) {
    settlePinchFocus("none");
    hs.cursor = null;
    hs.gesture = "none";
    hs.lastX = hs.lastY = null;
    hs.gestureSwipe = createPhotoSwipeState();
    hs.swipeNotice = null;
    noteGestureDiagLost(performance.now());
    cursor?.classList.remove("on", "pinch");
    if (tracker?.running) setHandStatus("把掌心交给镜头，试试握拳或捏住照片");
    return;
  }
  state.lastHandAt = performance.now();
  const pinchHand = hands.find((h) => h.gesture === "pinch");
  const h = pinchHand || hands[0];
  const cx = clamp((pinchHand ? h.pinchX : h.x) * innerWidth, 0, innerWidth);
  const cy = clamp((pinchHand ? h.pinchY : h.y) * innerHeight, 0, innerHeight);
  hs.cursor = { x: cx, y: cy, pinch: !!pinchHand };
  if (cursor) {
    cursor.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
    cursor.classList.add("on");
    cursor.classList.toggle("pinch", !!pinchHand);
  }
  const g = h.gesture || "none";
  hs.gesture = g;
  const focusStep = handlePinchFocus(g, cx, cy);
  const now = performance.now();
  // Conservative swipe: only while the OK pinch is still held on an enlarged
  // photo. Prefer the filtered wrist landmark for deliberate wrist travel;
  // debug streams without it fall back to the palm centre. Always pass y so
  // vertical movement cannot masquerade as a horizontal stroke.
  const hasWrist = Number.isFinite(h.wristX) && Number.isFinite(h.wristY);
  const swipeStep = stepPhotoSwipe(hs.gestureSwipe, {
    active: g === "pinch" && !!state.focused && photos.length > 1 && canPinchFocusNow(),
    x: clamp(h.x, 0, 1),
    y: clamp(h.y, 0, 1),
    ...(hasWrist ? { wristX: clamp(h.wristX, 0, 1), wristY: clamp(h.wristY, 0, 1) } : {}),
    t: now,
  });
  hs.gestureSwipe = swipeStep.state;
  if (swipeStep.turn !== 0 && state.focused) {
    const old = state.focused;
    const i = photos.indexOf(old);
    if (i >= 0) {
      const next = photos[(i + (swipeStep.turn > 0 ? 1 : photos.length - 1)) % photos.length];
      // Keep ownership on the photo actually displayed: releasing after a flip
      // returns the new memory, not the one that was on screen before the swipe.
      focusPhoto(next);
      if (hs.pinchFocus.owned === old) hs.pinchFocus = { ...hs.pinchFocus, owned: next };
      hs.swipeNotice = { turn: swipeStep.turn, at: now };
      hs.diag.turns++;
      playSfx("paper");
    }
  }
  if (g !== "pinch") hs.swipeNotice = null;
  if (g === "fist") setMode("tree");
  else if (g === "open") setMode("galaxy");
  if (g === "open" && hs.cursor && !focusStep.close) {
    if (hs.lastX !== null) {
      const dx = h.x - hs.lastX;
      const dy = h.y - hs.lastY;
      if (Math.abs(dx) > 0.003) orbitBy(-dx * 3.8, 0);
      if (Math.abs(dy) > 0.004) orbitBy(0, -dy * 1.3);
    }
  }
  hs.lastX = h.x;
  hs.lastY = h.y;
  const names = { fist: "握拳 · 聚成树", open: "张开 · 星河并转动", none: "手放松" };
  let status = names[g] || names.none;
  if (g === "pinch") {
    const pf = hs.pinchFocus;
    const noticeFresh = hs.swipeNotice && now - hs.swipeNotice.at < 900;
    if (state.focused && noticeFresh) {
      status = hs.swipeNotice.turn > 0 ? "已翻到下一张 · 继续左右移手腕，松开回树上" : "已翻到上一张 · 继续左右移手腕，松开回树上";
    } else if (state.focused && hs.gestureSwipe.phase === "rearm") {
      status = "手腕稍停一下，再左右滑动换照片，松开回树上";
    } else if (state.focused) {
      status = "捏住成圈 · 左右移动手腕翻照片，松开回树上";
    } else if (pf.active) status = "捏住成圈 · 对准一张照片";
    else status = "捏住成圈 · 放大一张照片";
  }
  setHandStatus(status);
  recordGestureDiag(h, g, now);
}
async function toggleCamera() {
  const btn = $("btnCam");
  if (tracker?.running) {
    tracker.stop();
    tracker = null;
    settlePinchFocus("none");
    hs.gestureSwipe = createPhotoSwipeState();
    hs.swipeNotice = null;
    $("cam")?.setAttribute("hidden", "");
    document.body.classList.remove("camera-on");
    $("handCursor")?.classList.remove("on", "pinch");
    if (btn) {
      btn.textContent = "开启手势";
      btn.classList.remove("active");
      btn.setAttribute("aria-pressed", "false");
    }
    setHandStatus("");
    return;
  }
  if (cameraBusy) return;
  cameraBusy = true;
  if (btn) btn.disabled = true;
  setHandStatus("正在本地加载手势模型…");
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("此浏览器不支持摄像头");
    resetGestureDiag();
    tracker = new HandTracker($("camVideo"), $("camOverlay"), onHands);
    await tracker.start();
    $("cam")?.removeAttribute("hidden");
    document.body.classList.add("camera-on");
    if (btn) {
      btn.textContent = "关闭手势";
      btn.classList.add("active");
      btn.setAttribute("aria-pressed", "true");
    }
    setHandStatus("已就绪 · 握拳聚树，张开散星河，捏住成圈左右移可翻照片");
  } catch (err) {
    console.error(err);
    tracker?.stop?.();
    tracker = null;
    $("cam")?.setAttribute("hidden", "");
    document.body.classList.remove("camera-on");
    const message = err?.name === "NotAllowedError" ? "没有拿到摄像头权限；鼠标与触屏照常可以玩" : `手势暂时没有打开：${err?.message || err?.name || "未知原因"}`;
    setHandStatus(message);
    toast(message);
  } finally {
    cameraBusy = false;
    if (btn) btn.disabled = false;
  }
}

function orbitBy(dTheta, dPhi) {
  const off = camera.position.clone().sub(controls.target);
  const sph = new THREE.Spherical().setFromVector3(off);
  sph.theta += dTheta;
  sph.phi = clamp(sph.phi + dPhi, controls.minPolarAngle, controls.maxPolarAngle);
  off.setFromSpherical(sph);
  camera.position.copy(controls.target).add(off);
}

// ─────────────────────────────────────────────────────────────
// Message copy, countdown, settings & panel
// ─────────────────────────────────────────────────────────────
const COPY = {
  title: "Merry Christmas",
  subtitle: "把这一年的光，都挂在树上",
  recipient: "亲爱的你",
};
function safeSetText(el, value, max) {
  if (!el) return;
  const v = [...String(value ?? "")].slice(0, max).join("").replace(/\r?\n/g, " ").trim();
  el.textContent = v;
  return v;
}
function setupInlineText() {
  const pairs = [
    ["title", "xw-title", COPY.title, 34],
    ["subtitle", "xw-subtitle", COPY.subtitle, 64],
    ["recipient", "xw-recipient", COPY.recipient, 24],
  ];
  for (const [id, key, fallback, max] of pairs) {
    const el = $(id);
    if (!el) continue;
    if (giftMode) {
      const frozen = GIFT.copy && typeof GIFT.copy[id] === "string" ? GIFT.copy[id] : "";
      safeSetText(el, frozen || fallback, max);
      el.removeAttribute("contenteditable");
      el.removeAttribute("spellcheck");
      el.removeAttribute("role");
      el.removeAttribute("aria-label");
      continue;
    }
    el.textContent = localStorage.getItem(key) || fallback;
    el.setAttribute("contenteditable", "plaintext-only");
    el.setAttribute("spellcheck", "false");
    el.setAttribute("role", "textbox");
    el.setAttribute("aria-label", id === "title" ? "圣诞主标题，可编辑" : id === "subtitle" ? "副标题，可编辑" : "收件人，可编辑");
    let before = el.textContent;
    el.addEventListener("focus", () => { before = el.textContent; });
    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); el.blur(); }
      if (e.key === "Escape") { el.textContent = before; el.blur(); }
    });
    el.addEventListener("paste", (e) => {
      e.preventDefault();
      const text = (e.clipboardData?.getData("text/plain") || "").replace(/\r?\n/g, " ");
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      sel.deleteFromDocument();
      sel.getRangeAt(0).insertNode(document.createTextNode(text));
      sel.collapseToEnd();
    });
    el.addEventListener("blur", () => {
      const v = safeSetText(el, el.textContent, max);
      if (!v) {
        el.textContent = fallback;
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, el.textContent);
      }
    });
  }
}
function currentCopy() {
  return {
    title: ($("title")?.textContent || "").trim() || COPY.title,
    subtitle: ($("subtitle")?.textContent || "").trim() || COPY.subtitle,
    recipient: ($("recipient")?.textContent || "").trim() || COPY.recipient,
  };
}
function updateCountdown() {
  const now = new Date();
  const year = now.getFullYear();
  const date = new Date(year, 11, 25, 0, 0, 0);
  let diff = date.getTime() - now.getTime();
  const isChristmas = diff <= 0 && now.getMonth() === 11 && now.getDate() === 25;
  if (diff < 0) diff = 0;
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff / 3600000) % 24);
  const minutes = Math.floor((diff / 60000) % 60);
  const seconds = Math.floor((diff / 1000) % 60);
  const fmt = (v) => String(v).padStart(2, "0");
  setText($("cdDays"), fmt(days));
  setText($("cdHours"), fmt(hours));
  setText($("cdMinutes"), fmt(minutes));
  setText($("cdSeconds"), fmt(seconds));
  const box = $("countdown");
  if (box) {
    box.classList.toggle("is-christmas", isChristmas || (now.getMonth() === 11 && now.getDate() === 25));
    box.dataset.phase = isChristmas ? "christmas" : "waiting";
  }
  setText($("countdownLabel"), isChristmas ? "圣诞快乐 · 今夜有星" : "距离圣诞");
}
function updateAutoRotateUi() {
  controls.autoRotate = state.autoRotate && !state.focused && !state.modalOpen && !state.film?.active && state.intro >= 1;
  const el = $("autoRotateToggle");
  if (el) el.checked = state.autoRotate;
}
function setPanelOpen(open) {
  const panel = $("panel");
  if (!panel) return;
  state.panelOpen = !!open;
  panel.classList.toggle("closed", !open);
  panel.classList.toggle("open", !!open);
  const scrim = document.querySelector(".drawer-scrim");
  if (scrim) {
    scrim.hidden = !open;
    scrim.classList.toggle("open", !!open);
  }
  const btn = $("btnPanel");
  if (btn) btn.setAttribute("aria-expanded", String(!!open));
  document.body.classList.toggle("panel-open", !!open);
  if (open) $("toast")?.classList.remove("show");
  for (const id of ["btnPanel", "btnStudio"]) $(id)?.classList.toggle("is-active", !!open && id === "btnPanel");
}
function togglePanel() {
  setPanelOpen(!state.panelOpen);
}
function openStudio(focusMemory = true) {
  setPanelOpen(true);
  if (focusMemory) {
    requestAnimationFrame(() => {
      const target = document.querySelector("#panel [data-section='memories'], #panel #memorySection, #panel #inputPhotos");
      target?.scrollIntoView({ block: "nearest", behavior: prefersReduced() ? "auto" : "smooth" });
    });
  }
}
function initSettingsUi() {
  const q = $("qualitySelect");
  if (q) {
    q.value = qualityMode;
    q.addEventListener("change", () => {
      qualityMode = q.value;
      localStorage.setItem("xw-quality", qualityMode);
      applyQuality(qualityMode);
      toast(`画质已切换：${{ auto: "自动", high: "高清", balanced: "均衡", low: "轻量" }[qualityMode] || qualityMode}`);
    });
  }
  const v = $("volumeRange");
  const initialVolume = clamp((Number(localStorage.getItem("xw-volume") ?? 68) || 68) / 100, 0, 1);
  if (v) {
    v.value = String(Math.round(initialVolume * 100));
    v.addEventListener("input", () => {
      const volume = clamp(Number(v.value) / 100, 0, 1);
      music.setVolume?.(volume);
      localStorage.setItem("xw-volume", String(Math.round(volume * 100)));
    });
  }
  const ar = $("autoRotateToggle");
  ar?.addEventListener("change", () => {
    state.autoRotate = !!ar.checked;
    localStorage.setItem("xw-autorotate", state.autoRotate ? "1" : "0");
    updateAutoRotateUi();
  });
  const prefs = document.querySelector('[data-section="experience"]');
  if (prefs) {
    const replay = document.createElement("button");
    replay.type = "button";
    replay.id = "btnReplayIntro";
    replay.className = "btn wide intro-replay";
    replay.textContent = "重播入场动画";
    prefs.append(replay);
    replay.addEventListener("click", replayIntro);
    const resetStars = document.createElement("button");
    resetStars.type = "button";
    resetStars.id = "btnResetStardust";
    resetStars.className = "btn wide intro-replay stardust-reset";
    resetStars.textContent = "恢复原本星光";
    resetStars.disabled = stardustDrops.length === 0;
    prefs.append(resetStars);
    resetStars.addEventListener("click", resetStardust);
    updateStardustResetUi();
  }
  $("introSkip")?.addEventListener("click", skipIntroNow);
  updateAutoRotateUi();
}
function syncIntroUi(introLive, elapsed) {
  const shouldReveal = !introLive || elapsed >= INTRO_TIMELINE.uiStart;
  if (state.introChromeOn !== introLive) {
    state.introChromeOn = introLive;
    document.body.classList.toggle("intro-active", introLive);
    document.body.classList.toggle("skip-intro", !introLive);
    if (!introLive) document.body.classList.remove("intro-waiting");
  }
  if (state.introUiShown !== shouldReveal) {
    state.introUiShown = shouldReveal;
    document.body.classList.toggle("intro-waiting", introLive && !shouldReveal);
    document.body.classList.toggle("intro-revealed", shouldReveal);
  }
  const skipNow = introLive && elapsed > 0.85 && elapsed < INTRO_TIMELINE.uiStart - 0.05;
  const b = $("introSkip");
  if (b && b.hidden === skipNow) b.hidden = !skipNow;
}
function skipIntroNow() {
  if (state.exporting || state.film?.active || state.intro >= 1) return;
  state.intro = 1;
  state.forceIntro = false;
  state.introElapsed = state.introDuration;
  state.introWishReveal = 1;
  state.introSeenMarked = true;
  try { sessionStorage.setItem("xw-intro-seen", "1"); } catch { /* private mode */ }
  document.body.classList.remove("intro-active", "intro-waiting");
  document.body.classList.add("intro-revealed", "skip-intro");
  state.introChromeOn = false;
  state.introUiShown = true;
  const b = $("introSkip");
  if (b) b.hidden = true;
  if (entranceFx) entranceFx.update(999);
}
function replayIntro() {
  if (state.exporting || state.film?.active || !entranceFx) return;
  if (prefersReduced()) {
    toast("已开启“减弱动态效果”，入场动画保持关闭。");
    return;
  }
  setPanelOpen(false);
  if (overlayState.current) hideOverlay(false);
  if (state.focused) focusPhoto(null);
  state.mode = "tree";
  state.mix = 0;
  state.lastModeForPulse = "tree";
  state.scatterPulse = 0;
  state.intro = 0;
  state.introElapsed = 0;
  state.forceIntro = true;
  state.introSeenMarked = false;
  state.introChromeOn = true;
  state.introUiShown = false;
  document.body.classList.add("intro-active", "intro-waiting");
  document.body.classList.remove("intro-revealed", "skip-intro");
  document.body.classList.remove("ui-hidden");
  state.uiClean = false;
  $("btnHide")?.setAttribute("aria-pressed", "false");
  updateModeUi();
  entranceFx?.reset?.();
  starAltar?.reset?.();
  state.wishBurstAt = 0;
  if (particleUniforms.uFlash) particleUniforms.uFlash.value = 0;
}
function applyQuality(mode) {
  activeTierName = mode === "auto" ? (coarse || innerWidth < 760 ? "balanced" : "high") : mode;
  if (!QUALITY[activeTierName]) activeTierName = "high";
  if (prefersReduced() && activeTierName === "high") activeTierName = "balanced";
  activeTier = QUALITY[activeTierName];
  autoDprScale = 1;
  const oldGeo = particles.geometry;
  particles.geometry = buildParticleGeometry(activeTier.count, activeTierName);
  oldGeo.dispose();
  const oldSparkleGeo = sparkles.geometry;
  sparkles.geometry = buildSparkleGeometry(activeTier.sparkles);
  oldSparkleGeo.dispose();
  ornamentKit?.setQuality?.(activeTierName);
  starAltar?.setQuality?.(activeTierName);
  auroraOverlay?.setQuality?.(activeTierName);
  winterFauna?.setQuality?.(activeTierName);
  giftRibbon?.setQuality?.(activeTierName);
  skyFireworks?.setQuality?.(activeTierName);
  starSnowfall?.setQuality?.(activeTierName);
  buildSnow(activeTier.snow);
  applyRendererMetrics(innerWidth, innerHeight);
  refreshBackdrop(true);
}


// ─────────────────────────────────────────────────────────────
// Render dimensions & export helpers
// ─────────────────────────────────────────────────────────────
function applyRendererMetrics(w, h, dprOverride = null) {
  const dpr = dprOverride ?? (Math.min(window.devicePixelRatio || 1, activeTier.dpr) * autoDprScale);
  camera.aspect = w / h;
  camera.clearViewOffset();
  if (w / h > 1.08 && !state.exporting) camera.setViewOffset(w, h, -w * 0.055, 0, w, h);
  else camera.updateProjectionMatrix();
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio?.(dpr);
  composer.setSize(w, h);
  const bufferH = h * dpr;
  particleUniforms.uScale.value = (0.064 * bufferH) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}
function resize() {
  if (state.exporting || state.film?.active) return;
  applyRendererMetrics(innerWidth, innerHeight);
  refreshBackdrop();
  if (innerWidth < 720 && !state.panelOpen) setPanelOpen(false);
}
addEventListener("resize", resize);


function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
function canvasToBlob(canvas, type = "image/png", quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("这张图太大了，浏览器没能编码"))), type, quality);
  });
}
function makeFilename(prefix, ext) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  return `${prefix}-${stamp}.${ext}`;
}
function wrapCanvasText(ctx, text, maxWidth, maxLines = 2) {
  const chars = [...text];
  const lines = [];
  let line = "";
  for (const ch of chars) {
    if (ch === "\n" || ctx.measureText(line + ch).width > maxWidth) {
      if (line) lines.push(line);
      line = ch === "\n" ? "" : ch;
      if (lines.length === maxLines) break;
    } else line += ch;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.join("").length < chars.filter((c) => c !== "\n").length) {
    while (lines.length && ctx.measureText(lines[lines.length - 1] + "…").width > maxWidth) {
      const arr = [...lines[lines.length - 1]];
      arr.pop();
      lines[lines.length - 1] = arr.join("");
    }
    if (lines.length) lines[lines.length - 1] += "…";
  }
  return lines;
}
function drawStarMark(ctx, x, y, r, color = "#ffe1a6") {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rr = i % 2 === 0 ? r : r * 0.25;
    const a = (i / 8) * TAU - Math.PI / 2;
    ctx[i ? "lineTo" : "moveTo"](Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 0.32;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.05, 0, TAU);
  ctx.fill();
  ctx.restore();
}
function drawOverlayBrand(ctx, w, h, portrait) {
  const c = ctx.createLinearGradient(0, 0, 0, h * 0.19);
  c.addColorStop(0, "rgba(3,6,15,0.55)");
  c.addColorStop(1, "rgba(3,6,15,0)");
  ctx.fillStyle = c;
  ctx.fillRect(0, 0, w, h * 0.19);
  const margin = Math.round(Math.min(w, h) * 0.056);
  const size = Math.round(Math.min(w, h) * 0.023);
  drawStarMark(ctx, margin + size * 0.44, margin + size * 0.5, size * 0.4);
  ctx.fillStyle = "rgba(247,243,235,0.92)";
  ctx.font = `500 ${size}px "Cormorant Garamond", "STSong", "Songti SC", "SimSun", serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("星愿来信", margin + size * 1.25, margin + size * 0.52);
  ctx.fillStyle = "rgba(239,234,223,0.45)";
  ctx.font = `500 ${Math.max(10, Math.round(size * 0.6))}px "Cormorant Garamond", Georgia, serif`;
  ctx.textAlign = "right";
  ctx.fillText(portrait ? "25 · DEC · " + new Date().getFullYear() : "A LETTER WRITTEN IN STARLIGHT   /   25 · DEC · " + new Date().getFullYear(), w - margin, margin + size * 0.55);
}
function drawCoverTypography(ctx, w, h, { portrait = false, fadeWish = 1 } = {}) {
  const copy = currentCopy();
  const toLine = `致 ${copy.recipient}`;
  const small = Math.min(w, h);
  const margin = Math.round(small * (portrait ? 0.075 : 0.058));
  const bottom = Math.round(h * (portrait ? 0.065 : 0.065));
  // readability gradient
  if (portrait) {
    const g = ctx.createLinearGradient(0, h * 0.54, 0, h);
    g.addColorStop(0, "rgba(4,8,20,0)");
    g.addColorStop(0.44, "rgba(4,8,20,0.55)");
    g.addColorStop(1, "rgba(4,8,20,0.9)");
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.48, w, h * 0.52);
  } else {
    const g = ctx.createLinearGradient(0, h * 0.38, 0, h);
    g.addColorStop(0, "rgba(4,8,20,0)");
    g.addColorStop(0.55, "rgba(4,8,20,0.56)");
    g.addColorStop(1, "rgba(4,8,20,0.82)");
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.3, w, h * 0.7);
    const hg = ctx.createLinearGradient(0, 0, w * 0.56, 0);
    hg.addColorStop(0, "rgba(4,8,20,0.52)");
    hg.addColorStop(1, "rgba(4,8,20,0)");
    ctx.fillStyle = hg;
    ctx.fillRect(0, 0, w * 0.56, h);
  }
  ctx.save();
  ctx.textBaseline = "alphabetic";
  if (portrait) {
    ctx.textAlign = "center";
    // A quiet salutation in the dark sky above the crown: it never competes
    // with the jewel lights of the fir, and reads like the opening of a letter.
    ctx.font = `500 ${Math.round(small * 0.031)}px "Cormorant Garamond", "STSong", "Songti SC", "SimSun", serif`;
    ctx.fillStyle = "rgba(255,225,175,0.9)";
    ctx.letterSpacing = "0.08em";
    ctx.fillText(toLine, w / 2, small * 0.15);
    ctx.letterSpacing = "0px";
    let scriptSize = Math.round(w * 0.185);
    ctx.font = `400 ${scriptSize}px "Great Vibes", cursive`;
    const title = fitCanvasText(ctx, copy.title, w - margin * 2, scriptSize, (fs) => `400 ${fs}px "Great Vibes", cursive`, 38);
    const titleBaseline = h - bottom - small * 0.205;
    ctx.fillStyle = "#f7f2e8";
    ctx.shadowColor = "rgba(255,223,173,0.28)";
    ctx.shadowBlur = title.size * 0.12;
    ctx.fillText(title.text, w / 2, titleBaseline);
    ctx.shadowBlur = 0;
    ctx.font = `400 ${Math.round(small * 0.029)}px "Cormorant Garamond", "STSong", "Songti SC", "Microsoft YaHei", serif`;
    ctx.fillStyle = "rgba(236,240,249,0.78)";
    const subLines = wrapCanvasText(ctx, copy.subtitle, w - margin * 2, 2);
    subLines.forEach((line, i) => ctx.fillText(line, w / 2, h - bottom - small * 0.012 + i * small * 0.038));
    const wish = latestUserWish();
    if (wish && fadeWish > 0) {
      ctx.globalAlpha = fadeWish;
      ctx.font = `italic 500 ${Math.round(small * 0.026)}px "Cormorant Garamond", "STSong", "Songti SC", serif`;
      ctx.fillStyle = "rgba(255,225,182,0.8)";
      ctx.fillText(`“${wish.text}”`, w / 2, h - bottom - small * 0.06);
      ctx.globalAlpha = 1;
    }
  } else {
    const leftX = margin;
    const titleSize = Math.round(h * 0.135);
    const baseY = h - bottom - small * 0.075;
    ctx.textAlign = "left";
    ctx.font = `500 ${Math.round(small * 0.024)}px "Cormorant Garamond", "STSong", "Songti SC", "SimSun", serif`;
    ctx.fillStyle = "rgba(255,225,175,0.86)";
    ctx.letterSpacing = "0.09em";
    ctx.fillText(toLine, leftX + small * 0.012, baseY - titleSize * 1.37);
    ctx.letterSpacing = "0px";
    const fitted = fitCanvasText(ctx, copy.title, w * 0.52, titleSize, (fs) => `400 ${fs}px "Great Vibes", cursive`, 48);
    ctx.fillStyle = "#f8f2e7";
    ctx.shadowColor = "rgba(255,221,166,0.28)";
    ctx.shadowBlur = fitted.size * 0.13;
    ctx.fillText(fitted.text, leftX, baseY - titleSize * 0.25);
    ctx.shadowBlur = 0;
    ctx.font = `400 ${Math.round(small * 0.026)}px "Cormorant Garamond", "STSong", "Songti SC", "Microsoft YaHei", serif`;
    ctx.fillStyle = "rgba(232,239,249,0.77)";
    ctx.fillText(copy.subtitle, leftX + small * 0.012, baseY + small * 0.035);
    const wish = latestUserWish();
    if (wish && fadeWish > 0) {
      ctx.globalAlpha = fadeWish;
      ctx.font = `italic 500 ${Math.round(small * 0.026)}px "Cormorant Garamond", "STSong", "Songti SC", serif`;
      ctx.fillStyle = "rgba(255,227,186,0.82)";
      const lines = wrapCanvasText(ctx, `“${wish.text}”`, w * 0.4, 2);
      lines.forEach((line, i) => ctx.fillText(line, leftX + small * 0.012, baseY + small * 0.09 + i * small * 0.04));
      ctx.globalAlpha = 1;
    }
    // A small editorial star-line linking title and wish.
    ctx.strokeStyle = "rgba(255,224,172,0.34)";
    ctx.lineWidth = Math.max(1, small * 0.0013);
    ctx.beginPath();
    ctx.moveTo(leftX + small * 0.012, baseY + small * 0.011);
    ctx.lineTo(leftX + small * 0.145, baseY + small * 0.011);
    ctx.stroke();
  }
  ctx.restore();
}
function latestUserWish() {
  return [...wishes].reverse().find((w) => !w.demo) || null;
}

// The recipient's gift keeps the stage, gesture controls, music, viewing and
// experience preferences. Only creation/management affordances are removed;
// the action guards above enforce the same boundary for keyboard shortcuts.
function applyGiftModeUi() {
  if (!giftMode) return;
  document.body.classList.add("gift-mode");
  $("inputPhotos")?.closest(".upload-zone")?.remove();
  document.querySelector(".upload-advice")?.remove();
  $("btnClear")?.remove();
  document.querySelector('label[for="inputMusic"]')?.remove();
  $("btnWish")?.remove();
  $("btnPostcard")?.remove();
  document.querySelector('[data-section="export"]')?.remove();
  document.querySelectorAll(".dock-rule").forEach((el) => el.remove());
  const note = document.querySelector('[data-section="memories"] .note');
  if (note) {
    note.textContent = t("giftPhotoNote");
    note.dataset.i18n = "giftPhotoNote";
  }
  const studio = $("btnStudio");
  if (studio) {
    studio.title = getLang() === "en" ? "View memories" : "翻看回忆";
    studio.setAttribute("aria-label", studio.title);
  }
}

// Render the live page into an arbitrary aspect ratio for export, then put
// everything back exactly as it was. The main view is shifted with a camera
// view offset (not a moved orbit pivot), so the tree can sit right of the
// calligraphy while orbiting around its own trunk.
function withExportView(w, h, fn, { recenter = false } = {}) {
  const prevDpr = renderer.getPixelRatio();
  const prevMixTarget = state.mode;
  const prevMix = state.mix;
  const prevIntro = state.intro;
  const prevZoom = camera.zoom;
  state.exporting = true;
  controls.enabled = false;
  closePhoto();
  camera.aspect = w / h;
  camera.clearViewOffset();
  if (!recenter) {
    camera.setViewOffset(w, h, -w * 0.045, 0, w, h);
  } else {
    // 9:16 / 4:5 postcards need a wider view than the desktop hero: pull the
    // lens back a little so cards and the outer tree branches stay in frame.
    camera.zoom = Math.min(prevZoom, 0.82);
    camera.updateProjectionMatrix();
  }
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  composer.setPixelRatio?.(1);
  composer.setSize(w, h);
  particleUniforms.uScale.value = (0.064 * h) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  refreshBackdrop(true, w, h);
  const restore = () => {
    try { fn.restore?.(); } catch (err) { console.warn(err); }
    state.mode = prevMixTarget;
    state.mix = prevMix;
    state.intro = prevIntro;
    camera.zoom = prevZoom;
    camera.updateProjectionMatrix();
    state.exporting = false;
    controls.enabled = !state.modalOpen;
    applyRendererMetrics(innerWidth, innerHeight, prevDpr);
    refreshBackdrop(true);
    updatePhotoDock();
  };
  return { restore };
}

async function exportPostcard(variant = "portrait") {
  await document.fonts?.ready?.catch(() => {});
  const portrait = variant === "portrait";
  const galaxyCard = variant === "landscape-galaxy";
  const w = portrait ? 1350 : 2400;
  const h = portrait ? 1688 : 1500;
  // Landscape postcards are composed, not lucky snapshots of wherever the live
  // orbit happened to be: pin the camera, reset transition flashes and stage the
  // fireworks/meteors ourselves. The portrait keeps its approved composition.
  const prevCameraPos = camera.position.clone();
  const prevTarget = controls.target.clone();
  const prevZoom = camera.zoom;
  const prevLastMode = state.lastModeForPulse;
  const prevScatterPulse = state.scatterPulse;
  const prevFilmWish = state.filmWish;
  const prevWishBurstAt = state.wishBurstAt;
  const prevDim = particleUniforms.uDim.value;
  if (!portrait) {
    if (galaxyCard) {
      camera.position.set(0, 2.3, 25.2);
      controls.target.set(0, 0.65, 0);
      camera.zoom = 1;
    } else {
      camera.position.set(0, 2.0, 22.1);
      controls.target.set(0, 0.95, 0);
      camera.zoom = 1;
    }
    camera.updateProjectionMatrix();
    camera.lookAt(controls.target);
  }
  const view = withExportView(w, h, {}, { recenter: portrait });
  try {
    state.filmWish = 0;
    state.wishBurstAt = 0;
    state.scatterPulse = 0;
    if (particleUniforms.uFlash) particleUniforms.uFlash.value = 0;
    particleUniforms.uDim.value = 1;
    for (const p of photos) { p.focus = 0; p.hover = 0; }
    if (portrait) {
      // The approved portrait postcard: tree-state snapshot, same composition as before.
      state.mode = "tree";
      state.mix = 0;
      state.lastModeForPulse = "tree";
      renderFrame(0, true);
    } else if (!galaxyCard) {
      state.mode = "tree";
      state.mix = 0;
      state.lastModeForPulse = "tree";
      skyFireworks?.reset?.();
      skyFireworks?.launchPreview?.(0.80, 0.25, { style: "willow", age: 1.62, power: 1.0 });
      skyFireworks?.launchPreview?.(0.17, 0.24, { style: "chrysanthemum", age: 1.5, power: 0.86 });
      meteorField?.reset?.();
      // Two authored meteors: a bright gold streak crossing the upper-left sky
      // and a quieter violet one in the upper-right, kept clear of the bursts.
      meteorField?.spawnPreview?.({ x0: -0.72, y0: 0.72, dx: 0.86, dy: -0.2, tau: 0.2, life: 1.75, age: 0.92, tier: 2, depth: 35, sigma: 0.0068, flareK: 8.0, intensity: 1.3, color: 1, flareGain: 0.9, roll: 0.05, phase: 0.4 });
      meteorField?.spawnPreview?.({ x0: 0.82, y0: 0.84, dx: -0.6, dy: -0.14, tau: 0.24, life: 1.6, age: 0.72, tier: 1, depth: 40, sigma: 0.0048, flareK: 7.2, intensity: 1.05, color: 2, flareGain: 0.85, roll: -0.08, phase: 1.2 });
      renderFrame(0, true);
    } else {
      state.mode = "galaxy";
      state.mix = 1;
      state.lastModeForPulse = "galaxy";
      skyFireworks?.reset?.();
      meteorField?.reset?.();
      renderFrame(0, true);
    }
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const g = out.getContext("2d");
    g.drawImage(renderer.domElement, 0, 0, w, h);
    drawOverlayBrand(g, w, h, portrait);
    drawCoverTypography(g, w, h, { portrait, fadeWish: 1 });
    // hairline frame
    g.strokeStyle = "rgba(255,232,195,0.2)";
    g.lineWidth = portrait ? 1.5 : 2;
    g.strokeRect(Math.round(w * 0.026), Math.round(w * 0.026), w - Math.round(w * 0.052), h - Math.round(w * 0.052));
    const blob = await canvasToBlob(out, "image/png");
    const filename = portrait
      ? makeFilename("星愿来信-明信片-竖版", "png")
      : galaxyCard
        ? makeFilename("星愿来信-明信片-横版-星河", "png")
        : makeFilename("星愿来信-明信片-横版-圣诞树", "png");
    return { blob, width: w, height: h, filename, variant };
  } finally {
    try {
      skyFireworks?.reset?.();
      meteorField?.reset?.();
    } catch { /* transient preview pools are disposable */ }
    view.restore();
    if (!portrait) {
      camera.position.copy(prevCameraPos);
      controls.target.copy(prevTarget);
      camera.zoom = prevZoom;
      camera.updateProjectionMatrix();
      camera.lookAt(controls.target);
    }
    state.lastModeForPulse = prevLastMode;
    state.scatterPulse = prevScatterPulse;
    state.filmWish = prevFilmWish;
    state.wishBurstAt = prevWishBurstAt;
    particleUniforms.uDim.value = prevDim;
    if (particleUniforms.uFlash) particleUniforms.uFlash.value = prevScatterPulse;
    for (const p of photos) { p.focus = 0; p.hover = 0; }
    renderFrame(0, true);
  }
}

// ─────────────────────────────────────────────────────────────
// v1.4 gift payload — the recipient gets a frozen, self-contained copy
// ─────────────────────────────────────────────────────────────
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("无法读取媒体文件"));
    reader.readAsDataURL(blob);
  });
}
async function giftPhotoDataUrl(photo) {
  if (!photo) throw new Error("照片不存在");
  // Uploaded photos already keep their compact JPEG blob (max 1600px).
  if (photo.blob instanceof Blob) return blobToDataUrl(photo.blob.type ? photo.blob : new Blob([photo.blob], { type: "image/jpeg" }));
  const source = photo.source;
  if (source && typeof source.toDataURL === "function") return source.toDataURL("image/jpeg", 0.9);
  const sw = source?.width || source?.naturalWidth || 640;
  const sh = source?.height || source?.naturalHeight || 480;
  const k = Math.min(1, 1600 / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(sw * k));
  c.height = Math.max(1, Math.round(sh * k));
  c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.9);
}
async function collectGiftPayload(onProgress = null) {
  if (giftMode) throw new Error("回忆礼物页是只读的，不能再寄出一次");
  if (photos.length > MAX_PHOTOS) {
    throw new Error(`现在有 ${photos.length} 张回忆，超过 ${MAX_PHOTOS} 张上限；请先在「回忆」里取下 ${photos.length - MAX_PHOTOS} 张，再导出 HTML 礼物`);
  }
  // Commit a caption that is still focused in the album before snapshotting.
  if (document.activeElement && typeof document.activeElement.blur === "function") document.activeElement.blur();
  const snapshotPhotos = photos.slice(0, MAX_PHOTOS);
  const frozenPhotos = [];
  for (let i = 0; i < snapshotPhotos.length; i++) {
    const p = snapshotPhotos[i];
    onProgress?.(24 + Math.round((i / Math.max(1, snapshotPhotos.length)) * 38), `正在封存第 ${i + 1} / ${snapshotPhotos.length} 张回忆…`);
    frozenPhotos.push({
      id: p.id == null ? null : String(p.id),
      caption: normalizePhotoTitle(p.caption || ""),
      date: normalizePhotoDate(p.date || ""),
      alt: String(p.alt || p.caption || "回忆照片").slice(0, 120),
      demo: !!p.demo,
      dataUrl: await giftPhotoDataUrl(p),
    });
  }
  const musicSnapshot = { mode: "synth" };
  if (music.mode === "file" && (music.fileBlob instanceof Blob || music.objectUrl)) {
    onProgress?.(68, "正在把这首属于你的音乐装进礼物…");
    const blob = music.fileBlob instanceof Blob ? music.fileBlob : await (await fetch(music.objectUrl)).blob();
    const dataUrl = await blobToDataUrl(blob);
    musicSnapshot.mode = "file";
    musicSnapshot.dataBase64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    musicSnapshot.mime = blob.type || "audio/mpeg";
    musicSnapshot.name = String(music.trackName || blob.name || "my music").replace(/\.[^.]+$/, "");
  }
  return {
    schema: "starlit-gift/1",
    appVersion: "1.8.1",
    createdAt: new Date().toISOString(),
    lang: getLang() === "en" ? "en" : "zh",
    copy: currentCopy(),
    wishes: wishes.slice(0, MAX_WISHES).map((w) => ({ id: String(w.id), text: String(w.text).slice(0, 60), createdAt: Number(w.createdAt) || Date.now(), demo: !!w.demo })),
    photos: frozenPhotos,
    stardustDrops: stardustDrops.map((d) => ({ id: d.id, y: Number(d.y.toFixed(3)) })),
    prefs: {
      quality: qualityMode,
      autoRotate: !!state.autoRotate,
      volume: clamp((Number($("volumeRange")?.value ?? 68) || 68) / 100, 0, 1),
      mode: state.mode === "galaxy" ? "galaxy" : "tree",
    },
    music: musicSnapshot,
  };
}

// ─────────────────────────────────────────────────────────────
// Starfilm (real WebGL frames + original score). The original ten-second
// story stays intact; every current memory now takes its own bow in front.
// ─────────────────────────────────────────────────────────────
const FILM_DURATION = 10;
let filmSequence = null;
function pickFilmMime() {
  const options = [
    ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "mp4"],
    ["video/mp4", "mp4"],
    ["video/webm;codecs=vp9,opus", "webm"],
    ["video/webm;codecs=vp8,opus", "webm"],
    ["video/webm", "webm"],
  ];
  return options.find(([m]) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
}
function setExportStatus(message, progress = null) {
  setText($("exportStatus"), message);
  const wrap = $("exportProgress");
  const bar = $("exportBar");
  if (wrap) wrap.hidden = !message;
  if (bar && progress !== null) bar.style.width = `${clamp(progress, 0, 100)}%`;
  const modal = $("exportModal");
  if (modal) modal.setAttribute("aria-busy", message ? "true" : "false");
}
function setExportBusy(busy) {
  document.querySelectorAll("#exportModal [data-export]").forEach((btn) => { btn.disabled = busy; });
}
function resetExportResult() {
  const box = $("exportResult");
  if (!box) return;
  for (const url of exportUrls) URL.revokeObjectURL(url);
  exportUrls.length = 0;
  box.replaceChildren();
  box.hidden = true;
}
let exportUrls = [];
function showExportPreview(kind, blob, meta = {}) {
  const box = $("exportResult");
  if (!box) return;
  resetExportResult();
  const url = URL.createObjectURL(blob);
  exportUrls.push(url);
  box.hidden = false;
  if (kind === "image") {
    const img = document.createElement("img");
    img.src = url;
    img.alt = "导出的明信片预览";
    img.className = "xw-export-preview-img";
    box.append(img);
  } else {
    const video = document.createElement("video");
    video.src = url;
    video.controls = true;
    video.loop = true;
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.preload = "auto";
    video.className = "xw-export-preview-video";
    video.setAttribute("aria-label", "导出的星动短片预览");
    video.addEventListener("canplay", () => video.play?.().catch(() => {}), { once: true });
    box.append(video);
  }
  const note = document.createElement("p");
  note.className = "xw-export-done";
  note.textContent = kind === "image"
    ? "明信片已经保存到下载文件夹，也可以在上方长按保存。"
    : `短片已经保存到下载文件夹。${filmSeconds(meta.duration || FILM_DURATION)} 秒里，有你的 ${meta.photoCount ?? 0} 张回忆。`;
  box.append(note);
}
function filmSeconds(seconds) {
  const n = Number(seconds) || 0;
  return Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1);
}
function showGiftExportPreview(result) {
  const box = $("exportResult");
  if (!box) return;
  resetExportResult();
  const url = URL.createObjectURL(result.blob);
  exportUrls.push(url);
  box.hidden = false;
  const card = document.createElement("div");
  card.className = "xw-gift-result";
  const seal = document.createElement("span");
  seal.className = "xw-gift-result__seal";
  seal.setAttribute("aria-hidden", "true");
  seal.textContent = "✦";
  const copy = document.createElement("div");
  copy.className = "xw-gift-result__copy";
  const title = document.createElement("b");
  title.textContent = "这一夜的礼物，已经封存好了";
  const meta = document.createElement("small");
  const mb = (result.bytes / (1024 * 1024)).toFixed(1);
  meta.textContent = `${result.photoCount} 张回忆 · ${result.musicMode === "file" ? "内置你选的音乐" : "原创配乐与音效"} · 单个 HTML · ${mb} MB`;
  const open = document.createElement("a");
  open.href = url;
  open.download = result.filename;
  open.className = "xw-gift-result__open";
  open.textContent = "在新窗口预览这份礼物";
  copy.append(title, meta, open);
  card.append(seal, copy);
  box.append(card);
  const note = document.createElement("p");
  note.className = "xw-export-done";
  note.textContent = "文件已保存到下载文件夹。它包含这份礼物里的照片、文字、愿望与音乐，可以离线打开；请只分享给想念的人。";
  box.append(note);
}
async function handleExportChoice(choice) {
  if (giftMode) return;
  if (state.exporting) return;
  resetExportResult();
  setExportBusy(true);
  const isGift = choice === "gift-html";
  const isFilm = choice.startsWith("film-");
  const portrait = choice.endsWith("portrait");
  try {
    if (isGift) {
      setExportStatus("正在把回忆装进一个离线礼物页…", 6);
      const payload = await collectGiftPayload((progress, message) => setExportStatus(message, progress));
      const result = await packGiftHtml(payload, {
        onProgress: (info) => {
          if (typeof info === "number") setExportStatus("正在把星光、字体与音乐封进礼物…", info);
          else if (info && typeof info === "object") setExportStatus(info.message || "正在把星光、字体与音乐封进礼物…", Number.isFinite(info.percent) ? info.percent : null);
        },
      });
      setExportStatus("", null);
      downloadBlob(result.blob, result.filename);
      showGiftExportPreview(result);
    } else if (isFilm) {
      await exportFilm(portrait ? "portrait" : "landscape");
    } else {
      const variant = choice === "postcard-landscape-galaxy" ? "landscape-galaxy" : choice === "postcard-landscape-tree" ? "landscape-tree" : "portrait";
      setExportStatus("正在铺开信纸 · 绘制高清明信片…", 20);
      const res = await exportPostcard(variant);
      setExportStatus("", null);
      downloadBlob(res.blob, res.filename);
      showExportPreview("image", res.blob);
    }
  } catch (err) {
    console.error(err);
    setExportStatus(`没有成功：${err?.message || "请再试一次"}`, null);
    toast("导出没有成功，请查看说明或换用电脑版 Chrome / Edge");
  } finally {
    setExportBusy(false);
  }
}

function applyFilmTimeline(elapsed) {
  const f = filmSequence;
  if (!f) return;
  const schedule = f.schedule;
  const beat = filmBeatAt(schedule, elapsed);
  if (beat === "entrance") {
    // The actual star-altar → fir entrance plays here; controls stay still.
    state.mode = "tree";
    controls.autoRotateSpeed = 0.48;
    state.filmWish = 0;
  } else if (beat === "galaxy") {
    state.mode = "galaxy";
    controls.autoRotateSpeed = 0.28;
    state.filmWish = 0;
    if (!f.sfxMorph) { f.sfxMorph = true; music.playSfx?.("morph"); }
  } else if (beat === "return") {
    state.mode = "tree";
    controls.autoRotateSpeed = 0.46;
    const rampStart = schedule.wishStart - Math.min(0.55, schedule.wishDuration * 0.55);
    state.filmWish = smoothstep(clamp((elapsed - rampStart) / Math.max(0.05, schedule.wishStart - rampStart), 0, 1));
    if (!f.sfxBack && elapsed >= schedule.returnStart + 0.4) { f.sfxBack = true; music.playSfx?.("wish"); }
  } else if (beat === "wish") {
    state.mode = "tree";
    controls.autoRotateSpeed = 0.48;
    state.filmWish = 0.36 + Math.sin((elapsed - schedule.wishStart) * 2.2) * 0.22;
  } else if (beat === "finale" || beat === "ended") {
    // Final camera move: slowly scatter/turn into the full galaxy page while the
    // finale title rises; no wish/return beat is shown after this point.
    state.mode = "galaxy";
    controls.autoRotateSpeed = 0.30;
    state.filmWish = 0;
    if (!f.sfxFinaleMorph) { f.sfxFinaleMorph = true; music.playSfx?.("morph"); }
    // v1.8.1: only the final scatter tilts the view. The first scatter stays as
    // the low, horizontal galaxy ribbon; here the camera rises from that same
    // low orbit to the top-down limit of the interactive page's OrbitControls,
    // turning the ribbon into a flat, face-on swirl. Pull back slightly while
    // rising so the whole ring of orbiting photos stays inside the frame.
    if (!Number.isFinite(f.finalePhiStart)) {
      f.finalePhiStart = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)).phi;
      f.finaleRadiusStart = camera.position.distanceTo(controls.target);
    }
    const tiltT = smoothstep(clamp((elapsed - schedule.finaleStart) / FILM_FINALE_TILT_DURATION, 0, 1));
    const orbitOff = camera.position.clone().sub(controls.target);
    const orbitSph = new THREE.Spherical().setFromVector3(orbitOff);
    orbitSph.phi = lerp(f.finalePhiStart, controls.minPolarAngle + 0.004, tiltT);
    const pullback = finaleCameraPullbackForCount(f.photos.length);
    orbitSph.radius = lerp(f.finaleRadiusStart, f.finaleRadiusStart * pullback, tiltT);
    orbitOff.setFromSpherical(orbitSph);
    camera.position.copy(controls.target).add(orbitOff);
  } else {
    // Showcase: the tree holds calmly behind each memory card.
    state.mode = "tree";
    controls.autoRotateSpeed = 0.48;
    state.filmWish = 0;
  }
}
function drawFilmFrame(elapsed) {
  const f = filmSequence;
  if (!f) return;
  const { ctx, canvas: target, w, h, portrait } = f;
  const schedule = f.schedule;
  const beat = filmBeatAt(schedule, elapsed);
  const copy = currentCopy();
  ctx.drawImage(renderer.domElement, 0, 0, w, h);
  if (beat === "finale" || beat === "ended") {
    // Closing shot: only galaxy + orbiting photos + the big title. No toolbar,
    // brand, subtitle, wish line or chapter labels.
    const progress = smoothstep(clamp((elapsed - schedule.finaleStart) / 1.15, 0, 1));
    drawFilmFinaleTitle(ctx, { w, h, portrait, title: copy.title || "Merry Christmas", progress });
  } else {
    // During the entrance the typography waits until the tree has woken, just
    // like the live first-visit film; it is already present for the later beats.
    const overlayIn = beat === "entrance" ? smoothstep(clamp((elapsed - 6.75) / 1.05, 0, 1)) : 1;
    if (overlayIn > 0.002) {
      ctx.save();
      ctx.globalAlpha = overlayIn;
      drawOverlayBrand(ctx, w, h, portrait);
      ctx.restore();
    }
    if (isShowcaseTime(schedule, elapsed)) {
      // Each memory takes a bow in front of the still-lit tree. The module paints
      // the veil, warm paper card, caption, chapter title and x / y counter.
      let anchor;
      const index = showcasePhotoIndex(schedule, elapsed);
      const sourcePhoto = f.photos[index];
      if (sourcePhoto?.mesh) {
        tmpV.setFromMatrixPosition(sourcePhoto.mesh.matrixWorld).project(camera);
        if (Number.isFinite(tmpV.x) && Number.isFinite(tmpV.y) && tmpV.z < 1) {
          anchor = { x: (tmpV.x * 0.5 + 0.5) * w, y: (-tmpV.y * 0.5 + 0.5) * h };
        }
      }
      drawPhotoShowcase(ctx, { elapsed, schedule, photos: f.photos, w, h, portrait, anchor, reduced: false });
    } else if (overlayIn > 0.002) {
      const showWish = schedule.hasWish && (beat === "return" || beat === "wish");
      const fadeWish = showWish ? smoothstep(clamp((elapsed - (schedule.wishStart - 0.35)) / 0.7, 0, 1)) : 0;
      ctx.save();
      ctx.globalAlpha = overlayIn;
      drawCoverTypography(ctx, w, h, { portrait, fadeWish });
      ctx.restore();
      // quiet chapter line; a film, not a screen recording. The finale has none.
      const withPhotos = schedule.count > 0;
      const galaxyChapter = `${withPhotos ? "III" : "II"}.  散作星河`;
      const wishChapter = `${withPhotos ? "IV" : "III"}.  把愿望挂上星梢`;
      let chapter = "";
      if (beat === "entrance") chapter = "I.  雪落成树";
      else if (beat === "galaxy") chapter = galaxyChapter;
      else if ((beat === "return" || beat === "wish") && schedule.hasWish) chapter = wishChapter;
      if (chapter) {
        ctx.save();
        ctx.globalAlpha = overlayIn;
        ctx.textAlign = portrait ? "center" : "right";
        ctx.fillStyle = "rgba(237,236,231,0.45)";
        ctx.font = `500 ${Math.round(Math.min(w, h) * 0.0165)}px "Cormorant Garamond", Georgia, serif`;
        ctx.letterSpacing = "0.13em";
        ctx.fillText(chapter, portrait ? w / 2 : w - w * 0.057, portrait ? h * 0.055 : h - Math.min(w, h) * 0.046);
        ctx.letterSpacing = "0px";
        ctx.restore();
      }
    }
  }
  // a gorgeous, unhurried fade from and to the midnight backdrop
  const fadeOut = 1 - smoothstep((elapsed - (schedule.totalDuration - 0.7)) / 0.7);
  if (fadeOut < 1) {
    ctx.fillStyle = `rgba(4,7,18,${(1 - fadeOut) * 0.9})`;
    ctx.fillRect(0, 0, w, h);
  }
}
function setupFilmProgressModal(schedule = createFilmSchedule(0)) {
  if ($("filmModal")) $("filmModal").remove();
  const totalSec = Math.ceil(schedule.totalDuration);
  const modal = document.createElement("div");
  modal.className = "modal open film-progress-modal";
  modal.id = "filmModal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", "正在制作星动短片");
  modal.innerHTML = [
    '<div class="xw-film-panel">',
    '  <div class="xw-film-stars" aria-hidden="true"><i></i><i></i><i></i></div>',
    '  <p class="xw-kicker">MAKING A LITTLE STARFILM</p>',
    '  <h2>正在让星光流动</h2>',
    `  <p id="filmStatus">第 1 / ${totalSec} 秒 · 星坛亮起，圣诞树正在醒来</p>`,
    '  <div class="xw-export-bar"><i id="filmBar"></i></div>',
    `  <small>请保持这个页面在前台，大约需要 ${totalSec} 秒。${schedule.count} 张回忆会逐张飞到眼前，短片会包含原创配乐。</small>`,
    '</div>',
  ].join("\n");
  document.body.append(modal);
  return modal;
}
function updateFilmProgress(elapsed) {
  const schedule = filmSequence?.schedule || createFilmSchedule(0);
  const totalSec = Math.ceil(schedule.totalDuration);
  const beat = filmBeatAt(schedule, elapsed);
  if (state.film) {
    state.film.beat = beat;
    state.film.elapsed = elapsed;
    state.film.phaseStart = schedule.phases?.find((phase) => phase.id === beat)?.start ?? 0;
    state.film.photoIndex = beat === "showcase" ? showcasePhotoIndex(schedule, elapsed) : -1;
  }
  let text = "星坛亮起，圣诞树正在醒来";
  if (beat === "showcase") {
    const index = showcasePhotoIndex(schedule, elapsed);
    text = `第 ${index + 1} / ${schedule.count} 张回忆 · 翻到眼前`;
  } else if (beat === "galaxy") text = "把整棵树散成星河";
  else if (beat === "return") text = "让星光慢慢回到枝头";
  else if (beat === "wish") text = schedule.hasWish ? "把愿望挂上星梢" : "树顶的星光亮起";
  else if (beat === "finale" || beat === "ended") text = "星河终章，留住这一夜";
  setText($("filmStatus"), `第 ${Math.min(totalSec, Math.floor(elapsed) + 1)} / ${totalSec} 秒 · ${text}`);
  const bar = $("filmBar");
  if (bar) bar.style.width = `${clamp(elapsed / schedule.totalDuration, 0, 1) * 100}%`;
}

async function exportFilm(orientation = "landscape") {
  if (photos.length > MAX_PHOTOS) {
    throw new Error(`现在有 ${photos.length} 张回忆，超过 ${MAX_PHOTOS} 张上限；请先在「回忆」里取下 ${photos.length - MAX_PHOTOS} 张，再导出短片`);
  }
  const mime = pickFilmMime();
  if (!mime || !HTMLCanvasElement.prototype.captureStream || !window.MediaRecorder) {
    throw new Error("这个浏览器不能录制短片；明信片仍可保存，推荐用最新版 Chrome 或 Edge");
  }
  const portrait = orientation === "portrait";
  const w = portrait ? 1080 : 1920;
  const h = portrait ? 1920 : 1080;
  const filmPhotos = photos.slice(0, MAX_PHOTOS);
  const hasWish = !!latestUserWish();
  const schedule = createFilmSchedule(filmPhotos.length, { hasWish });
  const prevMode = state.mode;
  const prevMix = state.mix;
  const prevAuto = state.autoRotate;
  const prevCameraPos = camera.position.clone();
  const prevTarget = controls.target.clone();
  const prevZoom = camera.zoom;
  const prevLastMode = state.lastModeForPulse;
  const prevScatterPulse = state.scatterPulse;
  const prevFilmWish = state.filmWish;
  const prevWishBurstAt = state.wishBurstAt;
  const prevDim = particleUniforms.uDim.value;
  const savedGalRad = portrait ? photos.map((p) => p.galRad) : null;
  const canvasOut = document.createElement("canvas");
  canvasOut.width = w;
  canvasOut.height = h;
  const ctx = canvasOut.getContext("2d");
  // Deterministic cinematic start pose for both film orientations; restored on exit.
  camera.position.set(0, 2.3, 26.4);
  controls.target.set(0, 0.6, 0);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  camera.lookAt(controls.target);
  const view = withExportView(w, h, {}, { recenter: portrait });
  if (portrait) {
    // A narrower stage for vertical film: keep every memory card inside the frame.
    photos.forEach((p) => { p.galRad *= 0.56; });
  }
  state.mode = "tree";
  state.mix = 0;
  state.lastModeForPulse = "tree";
  state.scatterPulse = 0;
  state.filmWish = 0;
  state.wishBurstAt = 0;
  if (particleUniforms.uFlash) particleUniforms.uFlash.value = 0;
  particleUniforms.uDim.value = 1;
  for (const p of photos) { p.focus = 0; p.hover = 0; }
  try { skyFireworks?.reset?.(); meteorField?.reset?.(); } catch { /* fresh film pools */ }
  state.film = { active: true, orientation, w, h, photoCount: filmPhotos.length, duration: schedule.totalDuration, hasWish, schedule };
  controls.autoRotate = true;
  controls.enabled = false;
  const progressModal = setupFilmProgressModal(schedule);
  document.body.classList.add("filming");
  const exportMod = $("exportModal");
  if (exportMod) {
    exportMod.classList.remove("open");
    exportMod.setAttribute("aria-hidden", "true");
  }
  overlayState.current = null;
  state.modalOpen = false;
  state.modal = null;

  return await new Promise((resolve, reject) => {
    let recorder = null;
    let stream = null;
    const chunks = [];
    let finished = false;
    let settled = false;

    function restoreAfterFilm() {
      filmSequence = null;
      state.film = null;
      document.body.classList.remove("filming");
      progressModal?.remove();
      // Only end our private capture tracks. The audio track belongs to the
      // shared Music.recordDest and must stay live for the next export.
      for (const track of stream?.getVideoTracks?.() || []) {
        try { track.stop(); } catch { /* already ended */ }
      }
      if (savedGalRad) photos.forEach((p, i) => { p.galRad = savedGalRad[i]; });
      view.restore();
      camera.position.copy(prevCameraPos);
      controls.target.copy(prevTarget);
      camera.zoom = prevZoom;
      camera.updateProjectionMatrix();
      camera.lookAt(controls.target);
      state.lastModeForPulse = prevLastMode;
      state.scatterPulse = prevScatterPulse;
      state.filmWish = prevFilmWish;
      state.wishBurstAt = prevWishBurstAt;
      particleUniforms.uDim.value = prevDim;
      if (particleUniforms.uFlash) particleUniforms.uFlash.value = prevScatterPulse;
      for (const p of photos) { p.focus = 0; p.hover = 0; }
      state.mode = prevMode;
      state.mix = prevMix;
      state.autoRotate = prevAuto;
      closePhoto();
      const ex = $("exportModal");
      if (ex) {
        ex.hidden = false;
        ex.classList.add("open");
        ex.setAttribute("aria-hidden", "false");
        overlayState.current = ex;
        state.modal = ex;
        state.modalOpen = true;
        document.body.classList.add("modal-open");
        controls.enabled = false;
        controls.autoRotate = false;
      }
      updateAutoRotateUi();
      renderFrame(0, true);
    }

    function fail(err) {
      if (settled) return;
      settled = true;
      try {
        if (recorder && recorder.state !== "inactive") recorder.stop();
      } catch { /* already stopped */ }
      restoreAfterFilm();
      setExportStatus(`短片没有成功：${err?.message || err || "未知原因"}`, null);
      reject(err instanceof Error ? err : new Error(String(err || "短片录制失败")));
    }

    function succeed() {
      if (settled) return;
      try {
        if (!chunks.length) throw new Error("录制没有产生画面");
        const blob = new Blob(chunks, { type: mime[0].split(";")[0] });
        restoreAfterFilm();
        downloadBlob(blob, makeFilename(portrait ? "星愿来信-星动短片-竖版" : "星愿来信-星动短片-横版", mime[1]));
        showExportPreview("video", blob, { duration: schedule.totalDuration, photoCount: filmPhotos.length });
        setExportStatus(`${mime[1] === "mp4" ? "MP4" : "WebM"} · ${filmSeconds(schedule.totalDuration)} 秒 · ${w} × ${h} · 已保存，可预览`, null);
        openOverlay($("exportModal"), "#exportResult video, .modal__close");
        settled = true;
        resolve({ blob, width: w, height: h, ext: mime[1], duration: schedule.totalDuration, photoCount: filmPhotos.length });
      } catch (err) {
        fail(err);
      }
    }

    (async () => {
      try {
        await music.playBuiltin?.();
        music.setMood?.("winter");
        refreshMusicUi();
        stream = new MediaStream([
          ...canvasOut.captureStream(30).getVideoTracks(),
          ...(music.recordDest?.stream?.getAudioTracks?.() || []),
        ]);
        recorder = new MediaRecorder(stream, {
          mimeType: mime[0],
          videoBitsPerSecond: 11_000_000,
          audioBitsPerSecond: 160_000,
        });
        recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
        recorder.onerror = (ev) => fail(ev.error || new Error("录制器报错"));
        recorder.onstop = succeed;
        filmSequence = {
          start: performance.now(),
          ctx,
          canvas: canvasOut,
          w,
          h,
          portrait,
          schedule,
          photos: filmPhotos,
          sfxMorph: false,
          sfxBack: false,
          sfxFinaleMorph: false,
        };
        recorder.start(200);
        state.film.hook = () => {
          if (settled || finished || !filmSequence) return;
          const elapsed = (performance.now() - filmSequence.start) / 1000;
          updateFilmProgress(elapsed);
          if (elapsed >= filmSequence.schedule.totalDuration) {
            finished = true;
            if (recorder.state !== "inactive") recorder.stop();
            else succeed();
          }
        };
        // Ignore any promise returned by a synchronous MediaRecorder mock.
      } catch (err) {
        fail(err);
      }
    })();
  });
}

// ─────────────────────────────────────────────────────────────
// Mode, pointer, UI wiring
// ─────────────────────────────────────────────────────────────
function setMode(mode, fromUser = true) {
  mode = mode === "galaxy" ? "galaxy" : "tree";
  if (state.mode !== mode) {
    if (fromUser) playSfx("morph");
    state.mode = mode;
  }
  updateModeUi();
}
function toggleMode() {
  if (state.focused) closePhoto();
  setMode(state.mode === "tree" ? "galaxy" : "tree");
}
function updateModeUi() {
  const galaxy = state.mode === "galaxy";
  document.body.dataset.scene = galaxy ? "galaxy" : "tree";
  $("btnTree")?.classList.toggle("active", !galaxy);
  $("btnGalaxy")?.classList.toggle("active", galaxy);
  const morph = $("btnMorph");
  if (morph) {
    morph.classList.toggle("active", galaxy);
    morph.setAttribute("aria-pressed", String(galaxy));
    const label = morph.querySelector("[data-morph-label]");
    const text = galaxy ? "聚成树" : "散成星河";
    if (label) label.textContent = text;
    else if (!morph.children.length) morph.textContent = text;
    morph.setAttribute("aria-label", galaxy ? "把星河聚成圣诞树" : "把圣诞树散成星河");
  }
  $("btnTree") && setText($("btnTree"), t("tree"));
  $("btnGalaxy") && setText($("btnGalaxy"), t("galaxy"));
}

let activePointers = new Set();
let downInfo = null;
let lastHoverAt = 0;
const pointerPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const pointerRay = new THREE.Raycaster();
const pointerWorldTarget = new THREE.Vector3(0, 0, 0);

canvas.addEventListener("pointerdown", (e) => {
  if (state.intro < 1 && !state.exporting && !state.film?.active) return;
  activePointers.add(e.pointerId);
  if (activePointers.size === 1) downInfo = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
  else downInfo = null;
  canvas.classList.add("is-dragging");
});
canvas.addEventListener("pointerup", (e) => {
  const wasOne = activePointers.size === 1;
  activePointers.delete(e.pointerId);
  canvas.classList.remove("is-dragging");
  if (downInfo && wasOne && e.pointerId === downInfo.id) {
    const moved = Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y);
    const dt = performance.now() - downInfo.t;
    downInfo = null;
    if (moved < 7 && dt < 450) handleClick(e.clientX, e.clientY);
  }
});
canvas.addEventListener("pointercancel", (e) => { activePointers.delete(e.pointerId); downInfo = null; canvas.classList.remove("is-dragging"); });
canvas.addEventListener("pointerleave", () => { state.pointerActive = false; state.hovered = null; canvas.style.cursor = ""; });
canvas.addEventListener("pointermove", (e) => {
  if (state.exporting || state.film?.active || (state.intro < 1 && !state.film?.active)) return;
  state.pointerActive = true;
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  pointerRay.setFromCamera(ndc, camera);
  pointerRay.ray.intersectPlane(pointerPlane, pointerWorldTarget);
  particleUniforms.uPointer.value.copy(pointerWorldTarget);
  if (activePointers.size) {
    state.hovered = null;
    canvas.style.cursor = "grabbing";
    return;
  }
  const now = performance.now();
  if (now - lastHoverAt > 40) {
    lastHoverAt = now;
    const p = photoAt(e.clientX, e.clientY);
    state.hovered = p || null;
    canvas.style.cursor = p ? "pointer" : state.focused ? "zoom-out" : "grab";
  }
});
canvas.addEventListener("pointerenter", () => { if (state.intro >= 1 || state.exporting) state.pointerActive = true; });
canvas.addEventListener("dblclick", (e) => {
  if (state.film?.active || (state.intro < 1 && !state.exporting)) return;
  if (!photoAt(e.clientX, e.clientY) && !wishAt(e.clientX, e.clientY)) toggleMode();
});
function handleClick(x, y) {
  if (state.film?.active || (state.intro < 1 && !state.exporting)) return;
  const p = photoAt(x, y);
  if (p) {
    focusPhoto(state.focused === p ? null : p);
    return;
  }
  if (state.focused) {
    focusPhoto(null);
    return;
  }
  const wishHit = wishAt(x, y);
  if (wishHit) {
    playSfx("open");
    openWishReader(wishHit.data.id);
    return;
  }
  if (topStarAt(x, y)) {
    openWishDialog();
    return;
  }
  // Clicking an open patch of night sky sets off one small firework by hand.
  if (state.mode === "tree" && state.intro >= 1 && !state.exporting && !treeDropInfoAt(x, y)) {
    if (skyFireworks?.launchAt?.(x, y)) playSfx("chime");
  }
}
function toggleFullscreen() {
  try {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.();
  } catch { toast("浏览器没有允许全屏"); }
}
function toggleUiClean() {
  state.uiClean = !state.uiClean;
  document.body.classList.toggle("ui-hidden", state.uiClean);
  if (state.uiClean) setPanelOpen(false);
}
function openPostcardDialog() {
  if (giftMode) return;
  resetExportResult();
  setExportStatus("", null);
  const modal = $("exportModal");
  const filmSupported = !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && pickFilmMime());
  const overflow = Math.max(0, photos.length - MAX_PHOTOS);
  document.querySelectorAll('#exportModal [data-export^="film-"]').forEach((b) => {
    b.disabled = !filmSupported || overflow > 0;
    b.title = overflow > 0
      ? `现有 ${photos.length} 张回忆，超过 ${MAX_PHOTOS} 张上限，请先在「回忆」里取下 ${overflow} 张`
      : filmSupported ? "" : "当前浏览器不支持录制，请用最新版 Chrome / Edge";
  });
  const giftBtn = modal?.querySelector('[data-export="gift-html"]');
  if (giftBtn) {
    giftBtn.disabled = overflow > 0;
    giftBtn.title = overflow > 0 ? `现有 ${photos.length} 张回忆，超过 ${MAX_PHOTOS} 张上限，请先取下 ${overflow} 张再导出离线礼物` : "";
  }
  const filmCount = Math.min(photos.length, MAX_PHOTOS);
  const filmTotal = durationForPhotoCount(filmCount, { hasWish: !!latestUserWish() });
  const filmMeta = overflow > 0
    ? `现有 ${photos.length} 张回忆 · 超过 ${MAX_PHOTOS} 张上限，请先取下 ${overflow} 张再导出`
    : `${filmCount} 张回忆逐张入镜 · 含星坛入场 · 约 ${filmSeconds(filmTotal)} 秒 · 1080p`;
  document.querySelectorAll("#exportModal [data-film-meta]").forEach((el) => { el.textContent = filmMeta; });
  const foot = modal?.querySelector(".xw-export-foot");
  if (foot) foot.textContent = overflow > 0
    ? `现在有 ${photos.length} 张回忆，超过 ${MAX_PHOTOS} 张上限；请先在「回忆」里取下 ${overflow} 张，再导出星动短片或 HTML 礼物。高清明信片仍可正常导出。`
    : filmSupported
      ? `高清明信片、${filmCount} 张回忆短片与离线 HTML 都在本机生成；短片录制约需 ${filmSeconds(filmTotal)} 秒，请保持页面在前台。`
      : "高清明信片与离线 HTML 可用；星动短片需要 Chrome / Edge 的录制能力，当前浏览器暂不支持。";
  openOverlay(modal, '[data-export="postcard-landscape-tree"]');
}
function openWishDialog() {
  if (giftMode) {
    if (wishes.length) openWishReader(wishes[wishes.length - 1].id);
    return;
  }
  setText($("wishError"), "");
  $("wishText").value = "";
  updateWishCounter();
  renderWishList();
  openOverlay($("wishModal"), "#wishText");
}
async function confirmClearPhotos() {
  if (giftMode) return;
  const mine = photos.filter((p) => !p.demo).length;
  if (!mine) {
    toast("目前展示的是示例回忆；上传自己的照片后会替换它们");
    return;
  }
  const yes = await askConfirm({
    title: "把回忆先收起来？",
    body: `会从这台设备上移除你挂上的 ${mine} 张照片，示例回忆会回来。这个动作不能撤销。`,
    confirmLabel: "取下我的照片",
  });
  if (yes) await clearSavedPhotos();
}
function setupStaticUiBindings() {
  on("btnMorph", "click", toggleMode);
  on("btnWish", "click", openWishDialog);
  on("btnPostcard", "click", openPostcardDialog);
  on("btnStudio", "click", () => openStudio(true));
  on("btnPanel", "click", togglePanel);
  on("btnPanelClose", "click", () => setPanelOpen(false));
  document.querySelector(".drawer-scrim")?.addEventListener("click", () => setPanelOpen(false));
  on("btnTree", "click", () => setMode("tree"));
  on("btnGalaxy", "click", () => setMode("galaxy"));
  on("btnHide", "click", toggleUiClean);
  on("btnFull", "click", toggleFullscreen);
  on("btnPlay", "click", toggleSound);
  on("btnRandom", "click", focusRandom);
  on("btnBack", "click", closePhoto);
  on("btnClear", "click", confirmClearPhotos);
  on("btnCam", "click", toggleCamera);
  on("gestureDiag", "toggle", () => {
    if ($("gestureDiag")?.open) renderGestureDiag(performance.now(), true);
  });
  on("btnRec", "click", openPostcardDialog);
  on("inputPhotos", "change", async (e) => {
    await addFiles(e.target.files);
    e.target.value = "";
  });
  on("inputMusic", "change", async (e) => {
    if (giftMode) return;
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      await music.playFile(f);
      refreshMusicUi();
      music.setVolume?.(clamp((Number($("volumeRange")?.value ?? 68) || 68) / 100, 0, 1));
      toast(`正在播放你的音乐：${music.trackName || f.name}`);
    } catch (err) {
      console.error(err);
      toast("这段音乐没有成功播放，请换一个 MP3 / WAV 文件试试");
    }
    e.target.value = "";
  });
  on("btnLang", "click", () => {
    setLang(getLang() === "zh" ? "en" : "zh");
    refreshLangUi();
  });
  // Photo and wish click targets are on the canvas. The DOM controls are inert
  // overlays except their own buttons; make sure a click there never rotates.
  document.querySelectorAll(".title-block, .brandbar, .dock-wrap").forEach((el) => {
    el.addEventListener("pointerdown", (e) => { if (e.target === el) e.stopPropagation(); });
  });
  // Drop photos into the page.
  addEventListener("dragover", (e) => {
    if (state.film?.active || (state.intro < 1 && !state.exporting)) return;
    e.preventDefault();
    document.body.classList.add("is-dragover");
  });
  addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) document.body.classList.remove("is-dragover");
  });
  addEventListener("drop", (e) => {
    e.preventDefault();
    document.body.classList.remove("is-dragover");
    if (giftMode) return;
    if (state.film?.active || (state.intro < 1 && !state.exporting)) return;
    if (e.dataTransfer?.files?.length) {
      addFiles(e.dataTransfer.files);
      openStudio(true);
    }
  });
  addEventListener("keydown", (e) => {
    if (state.film?.active) return;
    if (state.intro < 1 && !state.exporting) {
      if (e.key === "Escape" && state.introElapsed > 0.85) skipIntroNow();
      return;
    }
    if (e.key === "Escape") {
      if (overlayState.current) {
        if (overlayState.current.id === "confirmModal") {
          const r = confirmState.resolve;
          confirmState.resolve = null;
          hideOverlay();
          r?.(false);
        } else hideOverlay();
      } else if (state.focused) closePhoto();
      else if (state.panelOpen) setPanelOpen(false);
      return;
    }
    if (overlayState.current) {
      focusTrap(e);
      return;
    }
    if (isTypingTarget(document.activeElement)) return;
    if (e.code === "Space" && !e.target.closest?.("button, a")) {
      e.preventDefault();
      toggleMode();
    } else if (e.key === "h" || e.key === "H") {
      toggleUiClean();
    } else if (e.key === "f" || e.key === "F") {
      toggleFullscreen();
    } else if (e.key === "w" || e.key === "W") {
      openWishDialog();
    } else if (e.key === "m" || e.key === "M") {
      toggleSound();
    } else if (e.key === "ArrowLeft" && state.focused && photos.length) {
      const i = photos.indexOf(state.focused);
      focusPhoto(photos[(i - 1 + photos.length) % photos.length]);
    } else if (e.key === "ArrowRight" && state.focused && photos.length) {
      const i = photos.indexOf(state.focused);
      focusPhoto(photos[(i + 1) % photos.length]);
    }
  });
  // Clicking a scrim via the host dismisses open overlays.
  $("xwModals")?.addEventListener("pointerdown", (e) => {
    if (e.target.matches(".modal__scrim")) {
      if (overlayState.current?.id === "confirmModal") {
        const r = confirmState.resolve;
        confirmState.resolve = null;
        hideOverlay();
        r?.(false);
      } else hideOverlay();
    }
  });
}

function refreshLangUi() {
  applyI18n();
  const langBtn = $("btnLang");
  if (langBtn) {
    langBtn.textContent = getLang() === "zh" ? "EN" : "中";
    langBtn.setAttribute("aria-label", getLang() === "zh" ? "Switch to English" : "切换到中文");
  }
  refreshMusicUi();
  updateModeUi();
  if (tracker?.running) {
    const btn = $("btnCam");
    if (btn) btn.textContent = "关闭手势";
    setHandStatus("已就绪 · 握拳聚树，张开散成星河");
  } else if ($("btnCam")) {
    $("btnCam").textContent = "开启手势";
  }
}

// ─────────────────────────────────────────────────────────────
// Animation loop
// ─────────────────────────────────────────────────────────────
const clock = new THREE.Clock();
let elapsedTime = 0;
let firstFrame = true;
let perfWindow = [];
let perfLastCheck = 0;
let lastUiBeat = -1;

function renderFrame(dt, force = false) {
  const time = (elapsedTime += dt);

  // ── First-visit film: frost comet → sigil → spiral → fir wakes → UI ──
  // The recorded film reuses that same entrance as its 8.4s opening (it is part
  // of the film's composed timeline, not a live first-visit state); postcards
  // and the film after the entrance still force the completed scene.
  const filmNow = state.film?.active && filmSequence ? Math.max(0, (performance.now() - filmSequence.start) / 1000) : null;
  const filmIntroLive = filmNow !== null && filmNow < state.introDuration - 0.001;
  let introLive;
  if (filmNow !== null) {
    if (filmIntroLive) {
      state.intro = clamp(filmNow / state.introDuration, 0, 1);
      state.introElapsed = Math.min(filmNow, state.introDuration);
    } else {
      state.intro = 1;
      state.introElapsed = state.introDuration;
    }
    introLive = filmIntroLive;
  } else {
    const introMandated = state.forceIntro || params.has("intro");
    const introBlocked = state.exporting || prefersReduced() || params.has("skipintro") || params.has("clean") || (!introMandated && sessionStorage.getItem("xw-intro-seen") === "1");
    if (introBlocked) {
      state.intro = 1;
      if (!state.exporting) state.forceIntro = false;
    } else if (state.intro < 1) {
      state.intro = clamp(state.intro + dt / state.introDuration, 0, 1);
    }
    state.introElapsed = state.exporting ? state.introDuration : state.intro * state.introDuration;
    if (state.intro >= 1 && !state.exporting) {
      state.forceIntro = false;
      if (!state.introSeenMarked) {
        state.introSeenMarked = true;
        try { sessionStorage.setItem("xw-intro-seen", "1"); } catch { /* private mode */ }
      }
    }
    introLive = !state.exporting && state.intro < 0.999999;
  }
  const ie = state.introElapsed;
  const treeGrow = introLive ? smoothstep(clamp((ie - INTRO_TIMELINE.treeStart) / (INTRO_TIMELINE.treeEnd - INTRO_TIMELINE.treeStart), 0, 1)) : 1;
  const crownReveal = introLive ? smoothstep(clamp((ie - INTRO_TIMELINE.crownStart) / (INTRO_TIMELINE.crownEnd - INTRO_TIMELINE.crownStart), 0, 1)) : 1;
  const giftIntro = introLive ? smoothstep(clamp((ie - INTRO_TIMELINE.giftStart) / (INTRO_TIMELINE.giftEnd - INTRO_TIMELINE.giftStart), 0, 1)) : 1;
  const groundReveal = introLive ? smoothstep(clamp((ie - 0.95) / 1.15, 0, 1)) : 1;
  const wishReveal = introLive ? smoothstep(clamp((ie - INTRO_TIMELINE.wishStart) / (INTRO_TIMELINE.wishEnd - INTRO_TIMELINE.wishStart), 0, 1)) : 1;
  state.introWishReveal = wishReveal;

  const targetMix = state.mode === "galaxy" ? 1 : 0;
  const transitDuration = prefersReduced() ? 0.5 : state.exporting ? 1.45 : 1.85;
  const step = dt / transitDuration;
  state.mix += clamp(targetMix - state.mix, -step, step);
  const m = smoothstep(state.mix);
  state.beat += ((music.level?.() || 0) - state.beat) * Math.min(1, dt * 9);
  music.setMood?.(state.filmWish > 0.18 ? "wish" : m > 0.55 ? "galaxy" : "winter");

  // One synchronized flash + shockwave whenever tree ↔ galaxy begins, whichever
  // input (button, gesture or film timeline) asked for it.
  if (state.mode !== state.lastModeForPulse) {
    state.lastModeForPulse = state.mode;
    state.scatterPulse = 1;
    if (state.mode === "galaxy") starSnowfall?.triggerBurst?.();
  }
  if (dt > 0) state.scatterPulse = Math.max(0, state.scatterPulse - dt / 1.15);
  const scatterPulse = state.scatterPulse;

  particleUniforms.uMix.value = state.mix;
  particleUniforms.uTime.value = time;
  particleUniforms.uBeat.value = state.beat;
  particleUniforms.uIntro.value = treeGrow;
  particleUniforms.uFlash.value = scatterPulse;
  const dimTarget = state.focused ? 0.26 : 1;
  particleUniforms.uDim.value += (dimTarget - particleUniforms.uDim.value) * Math.min(1, dt * 5);
  const wantPointer = state.pointerActive && !state.focused && !state.exporting && !introLive ? 1 : 0;
  state.pointerStrength += (wantPointer - state.pointerStrength) * Math.min(1, dt * 5);
  particleUniforms.uPointerStrength.value = state.pointerStrength;

  // optional gentle automatic quality relief
  if (dt > 0 && !state.exporting && !state.film?.active) {
    perfWindow.push(dt);
    const now = performance.now();
    if (perfWindow.length > 100) perfWindow.shift();
    if (now - perfLastCheck > 1500 && perfWindow.length > 45) {
      perfLastCheck = now;
      const avg = perfWindow.reduce((a, b) => a + b, 0) / perfWindow.length;
      if (qualityMode === "auto" && avg > 0.032 && autoDprScale > 0.66) {
        autoDprScale = Math.max(0.65, autoDprScale - 0.12);
        applyRendererMetrics(innerWidth, innerHeight);
        perfWindow = [];
      }
    }
  }

  // top star is revealed by the crown flash, then travels to the galaxy's core
  star.position.lerpVectors(STAR_TREE, STAR_GALAXY, m);
  star.rotation.y = time * 0.7;
  const burst = Math.max(0, 1 - (performance.now() - state.wishBurstAt) / 1400);
  const starPulse = 0.22 * state.beat + 0.24 * burst + 0.3 * state.filmWish + 0.16 * scatterPulse;
  const starScale = crownReveal * (1 + m * 0.55 + starPulse);
  star.scale.setScalar(Math.max(0.001, starScale));
  star.visible = crownReveal > 0.005;
  starMat.opacity = crownReveal;
  starGlow.position.copy(star.position);
  starGlow.scale.setScalar(Math.max(0.001, crownReveal * (1.55 + m * 2.3 + starPulse * 1.6 + Math.sin(time * 2.0) * 0.1)));
  starFlare.position.copy(star.position);
  const flare = Math.max(0.001, crownReveal * (2.5 + m * 2.0 + starPulse * 1.4 + Math.sin(time * 1.35) * 0.12));
  starFlare.scale.set(flare, flare, 1);
  starFlare.material.rotation = Math.sin(time * 0.38) * 0.075;
  starGlow.material.opacity = (0.34 + m * 0.14 + starPulse * 0.14) * crownReveal;
  starFlare.material.opacity = (0.62 + 0.1 * m) * crownReveal;

  groundMat.opacity = (0.88 - m * 0.52) * groundReveal;
  ground.visible = groundReveal > 0.002;
  ground.rotation.z = time * 0.015;

  // One golden shockwave rings outward from the roots on every scatter.
  if (scatterPulse > 0.001) {
    const gone = 1 - scatterPulse;
    scatterWave.visible = true;
    scatterWave.scale.setScalar(2.7 + (1 - Math.pow(1 - gone, 2.2)) * 10.4);
    scatterWaveMat.opacity = Math.pow(scatterPulse, 1.6) * 0.56;
  } else {
    scatterWave.visible = false;
    scatterWaveMat.opacity = 0;
  }

  const giftVisibility = smoothstep(clamp(m * 4.2, 0, 1));
  const giftFactor = Math.max(0.001, (1 - giftVisibility) * giftIntro);
  giftGroup.scale.setScalar(giftFactor);
  giftGroup.visible = giftFactor > 0.002;
  warmGlow.intensity = 18 * (1 - giftVisibility) * giftIntro + 3 * giftIntro;
  bloom.strength = 0.44 + state.beat * 0.12 + starPulse * 0.20 + scatterPulse * 0.20 - m * 0.02;
  bloom.threshold = 0.43;

  // Snow: slower and wider in the galaxy, a little brisker while the tree swirls.
  for (const layer of snowLayers) {
    const attr = layer.points.geometry.attributes.position;
    const arr = attr.array;
    for (let i = 0; i < layer.count; i++) {
      const j = i * 3;
      const d = layer.drift[i];
      arr[j] += (Math.sin(time * 0.35 + d) * 0.055 + state.mix * 0.14 + scatterPulse * 0.82 * Math.sin(d * 2.1)) * dt;
      arr[j + 1] -= layer.speeds[i] * dt * (1 + state.mix * 0.55 - scatterPulse * 0.32);
      arr[j + 2] += (Math.cos(time * 0.27 + d) * 0.025 + scatterPulse * 0.46 * Math.cos(d * 1.7)) * dt;
      if (arr[j + 1] < -9.5) {
        arr[j + 1] = 22 + (i % 11) * 0.25;
        arr[j] = Math.sin(d * 17.3) * 29;
      }
      if (arr[j] > 31) arr[j] = -31;
    }
    attr.needsUpdate = true;
  }

  // Update animated lights.
  keyLight.intensity = 1.7 + state.beat * 0.25;

  if (ornamentKit) {
    const ornamentIntro = introLive ? clamp((ie - 5.25) / 2.1, 0, 1) : 1;
    ornamentKit.update({ time, beat: state.beat, mix: state.mix, intro: ornamentIntro });
  }
  // Background shooting stars: sparse while the tree rests, richer while the galaxy glows.
  if (meteorField) meteorField.update(dt, time, { galaxy: m, enabled: !introLive && (!prefersReduced() || !!state.exporting) });
  // First-visit effects (comet, frost sigil, spiral ribbon, crown flash).
  if (entranceFx) entranceFx.update(introLive ? ie : 999);
  // ── v1.2 life around the tree: painted valley aurora, wildlife/cabins,
  // the permanent silk ribbon, fireworks and star-snow emblems.
  const sceneDim = particleUniforms.uDim.value;
  const reducedNow = prefersReduced() && !(state.film?.active);
  starAltar?.update(introLive ? ie : ENTRANCE.duration, time, {
    steady: !introLive,
    mix: state.mix,
    dim: sceneDim,
    reduced: reducedNow,
    exporting: state.exporting && !introLive,
  });
  auroraOverlay?.update(time, { galaxy: m, dim: sceneDim, reduced: reducedNow });
  winterFauna?.update(dt, time, { galaxy: state.mix, intro: state.intro, dim: sceneDim, reduced: reducedNow });
  const ribbonIntro = introLive ? clamp((ie - 5.75) / 2.0, 0, 1) : 1;
  giftRibbon?.update(time, { intro: ribbonIntro, mix: state.mix, beat: state.beat, dim: sceneDim });
  const fireworksOn = (!introLive || ie >= 6.35) && !state.focused;
  skyFireworks?.update(dt, time, { tree: 1 - m, galaxy: m, enabled: fireworksOn, reduced: reducedNow, dim: sceneDim });
  starSnowfall?.update(dt, time, { mix: m, dim: sceneDim, reduced: reducedNow });

  updatePhotos(time, dt, m);
  updateWishVisuals(time, dt, m);
  updateWishField(time);
  updateStardust(dt, time);
  if (state.film?.hook) state.film.hook();
  if (!state.film?.active) syncIntroUi(introLive, ie);

  // Orbit controls: pause while the intro plays, looking at a memory, or steering by hand.
  const handSteering = performance.now() - state.lastHandAt < 2400;
  if (!state.exporting || state.film?.active) {
    if (state.film?.active) {
      controls.autoRotate = !introLive;
      controls.enabled = false;
      controls.update(dt);
    } else if (introLive) {
      controls.autoRotate = false;
      controls.enabled = false;
    } else {
      controls.autoRotate = state.autoRotate && !state.focused && !state.modalOpen && !handSteering;
      controls.autoRotateSpeed = state.mode === "galaxy" ? 0.3 : 0.4;
      controls.enabled = !state.modalOpen;
      controls.update(dt);
    }
  }

  composer.render();
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.render(photoScene, camera);
  renderer.autoClear = true;

  if (state.film?.hook) drawFilmFrame((performance.now() - (filmSequence?.start || performance.now())) / 1000);

  if (firstFrame) {
    firstFrame = false;
    document.body.classList.add("is-ready");
    $("loader")?.classList.add("done");
    setTimeout(() => { $("loader")?.setAttribute("aria-hidden", "true"); }, 1000);
  }
}


function updateWishField(time) {
  // A small burst when a new wish is hung, plus a gentle pulsing crown.
  const since = performance.now() - state.wishBurstAt;
  if (since < 1500) {
    const k = clamp(1 - since / 1500, 0, 1);
    starGlow.scale.multiplyScalar(1 + k * 0.25);
    starFlare.scale.multiplyScalar(1 + k * 0.12);
  }
  // starPulse from local rate beat is already applied above; rotating wish line
  // is a no-op because its geometry is refreshed every frame.
  void time;
}

function frame() {
  try {
    const raw = clock.getDelta();
    const dt = Math.min(raw, 0.055);
    const active = !document.hidden;
    if (active) {
      if (state.film?.active && filmSequence) applyFilmTimeline((performance.now() - filmSequence.start) / 1000);
      renderFrame(dt, false);
    }
  } catch (err) {
    const now = performance.now();
    if (!frame.lastReport || now - frame.lastReport > 2000) {
      console.error("[星愿来信] frame error", err);
      frame.lastReport = now;
    }
  } finally {
    requestAnimationFrame(frame);
  }
}

function updatePhotos(time, dt, m) {
  const visH = 2 * 6.1 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  tmpFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
  tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
  focusPos.copy(camera.position).addScaledVector(tmpFwd, 6.1).addScaledVector(tmpUp, visH * 0.035);
  const introNow = state.introElapsed;
  const introLive = introNow < state.introDuration - 0.001;
  for (const p of photos) {
    const targetFocus = state.focused === p ? 1 : 0;
    p.focus += (targetFocus - p.focus) * (1 - Math.exp(-dt * (targetFocus ? 7.5 : 8.8)));
    const targetHover = state.hovered === p && !state.focused ? 1 : 0;
    p.hover += (targetHover - p.hover) * (1 - Math.exp(-dt * 9));
    galaxyPhotoPos(p, time, tmpV);
    tmpPos.copy(p.treePos).lerp(tmpV, m);
    tmpPos.y += Math.sin(time * 1.08 + p.phase) * 0.06;
    tmpPos.lerp(focusPos, smoothstep(p.focus));
    p.mesh.position.copy(tmpPos);
    let reveal = 1;
    if (introLive) {
      const start = INTRO_TIMELINE.photoStart + p.revealAt * 1.08;
      reveal = smoothstep(clamp((introNow - start) / 0.56, 0, 1));
    }
    p.introReveal = reveal;
    const baseH = p.baseH * (1 + p.hover * 0.085);
    const focusH = Math.min(visH * 0.64, (visH * 0.8 * camera.aspect) / p.aspect);
    const h = lerp(baseH, focusH, smoothstep(p.focus));
    const shownH = Math.max(0.002, h * Math.max(0.002, reveal));
    p.mesh.visible = reveal > 0.002;
    p.mesh.scale.set(p.aspect * shownH, shownH, 1);
    p.mesh.quaternion.copy(camera.quaternion);
    const tilt = Math.sin(time * 0.8 + p.phase) * 0.05 * (1 - p.focus) + p.hover * Math.sin(time * 2.8 + p.phase) * 0.014;
    tmpQ.setFromAxisAngle(Z_AXIS, tilt);
    p.mesh.quaternion.multiply(tmpQ);
    p.mesh.renderOrder = p.focus > 0.02 ? 10 : 0;
    p.material.depthTest = p.focus < 0.02;
    // Galaxy-only golden medallion: each polaroid becomes a memory bubble.
    const haloIn = smoothstep(clamp((m - 0.10) / 0.55, 0, 1)) * reveal * (1 - smoothstep(clamp(p.focus * 5, 0, 1)));
    if (haloIn > 0.008) {
      const hs = Math.max(p.aspect, 1) * h * 1.48;
      p.halo.visible = true;
      p.halo.position.copy(tmpPos);
      p.halo.scale.set(hs, hs, 1);
      p.halo.quaternion.copy(camera.quaternion);
      tmpQ2.setFromAxisAngle(Z_AXIS, time * 0.16 + p.phase);
      p.halo.quaternion.multiply(tmpQ2);
      p.haloMat.opacity = haloIn * (0.86 + 0.12 * Math.sin(time * 1.3 + p.phase));
    } else {
      p.halo.visible = false;
    }
  }
}

// ─────────────────────────────────────────────────────────────
// Boot
// ─────────────────────────────────────────────────────────────
if (giftMode) setLang(GIFT.lang === "en" ? "en" : "zh");
applyGiftModeUi();
applyI18n();
injectDynamicUi();
ensureStardustUi();
applyStardustUniforms();
bindDynamicUi();
setupInlineText();
setupWishScene();
setupStaticUiBindings();
initSettingsUi();
setPanelOpen(false);
updateCountdown();
document.body.classList.toggle("ui-hidden", params.has("clean"));
state.uiClean = params.has("clean");
if (params.has("clean")) $("btnHide")?.setAttribute("aria-pressed", "true");
if (state.intro >= 1) {
  document.body.classList.add("skip-intro", "intro-revealed");
} else {
  document.body.classList.add("intro-active", "intro-waiting");
}
// Volume preference is restored before the first click.
const savedVolume = giftMode
  ? clamp(Number.isFinite(Number(giftPrefs.volume)) ? Number(giftPrefs.volume) : 0.68, 0, 1)
  : clamp((Number(localStorage.getItem("xw-volume") ?? 68) || 68) / 100, 0, 1);
music.setVolume?.(savedVolume);
$("volumeRange") && ($("volumeRange").value = String(Math.round(savedVolume * 100)));
if (giftMode && GIFT.music?.mode === "file" && typeof GIFT.music.dataBase64 === "string" && typeof music.prepareGiftFile === "function") {
  try {
    const binary = atob(GIFT.music.dataBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const trackBlob = new Blob([bytes], { type: GIFT.music.mime || "audio/mpeg" });
    await music.prepareGiftFile(trackBlob, GIFT.music.name || "music");
  } catch (err) {
    console.warn("Could not prepare the music packed in this gift", err);
  }
}
if (!giftMode && getLang() === "en" && !localStorage.getItem("sm-lang")) {
  // The page is authored in Chinese and has its own editorial voice; keep `zh`
  // on first visit regardless of the browser locale so the copy is intentional.
  setLang("zh");
}
refreshLangUi();
refreshMusicUi();
applyRendererMetrics(innerWidth, innerHeight);
refreshBackdrop();
resize();

let bootError = null;
try {
  await document.fonts?.ready?.catch(() => {});
  await restorePhotos();
  if (!photos.length) showDemo();
  layoutPhotos();
  updateModeUi();
  if (state.mode === "galaxy") state.mix = 1;
  document.body.classList.add("booted");
} catch (err) {
  bootError = err;
  console.error(err);
  toast("回忆没有全部恢复，仍可以继续使用");
  if (!photos.length) showDemo();
}
if (bootError && !photos.length) layoutPhotos();

// Warm up assets that the intro needs, then start painting.
renderFrame(0, true);
requestAnimationFrame(frame);

// A tiny read-only debug surface for QA, disabled in normal UI flow.
if (params.has("debug")) {
  window.__starlit = {
    state,
    photos,
    wishes,
    setMode,
    exportPostcard,
    get renderer() { return renderer; },
    get scene() { return scene; },
    get camera() { return camera; },
    get bloom() { return bloom; },
    get music() { return music; },
    get wishStars() { return wishStars; },
    get tracker() { return tracker; },
    get pinchFocus() { return hs.pinchFocus; },
    get gestureSwipe() { return hs.gestureSwipe; },
    get swipeNotice() { return hs.swipeNotice; },
    get gestureDiag() { return hs.diag; },
    get handGesture() { return { gesture: hs.gesture, cursor: hs.cursor }; },
    simulateHands(hands) { onHands(Array.isArray(hands) ? hands : []); },
    particles,
    sparkles,
    ornamentKit,
    entranceFx,
    starAltar,
    meteorField,
    auroraOverlay,
    winterFauna,
    giftRibbon,
    skyFireworks,
    starSnowfall,
    get boughField() { return boughField; },
    stardustDrops,
    stardustView,
    particleUniforms,
    addStardustDrop,
    quickAddStardust,
    resetStardust,
    treeDropInfoAt,
    INTRO_TIMELINE,
    skipIntroNow,
    replayIntro,
    focusPhoto,
    openWishDialog,
  };
}
