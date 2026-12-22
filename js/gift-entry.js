// Entry point bundled by scripts/build-gift-runtime.mjs into js/gift-runtime.bundle.js.
//
// A gift HTML carries three inline scripts, in this order:
//   <script id="starlit-gift-data"   type="application/json">  frozen payload
//   <script id="starlit-gift-assets" type="application/json">  MediaPipe loader JS + wasm + model
//   <script id="starlit-gift-runtime" type="module">           this bundle (vision + app + three)
//
// This module runs after the DOM is parsed, installs the globals the app and HandTracker
// expect, and only then imports app.js. No network, fetch, file URL or IndexedDB access is
// needed: the camera model and its wasm runtime are decoded from the HTML itself.
import * as giftVision from "../vendor/mediapipe/vision_bundle.mjs";

const DATA_SCRIPT_ID = "starlit-gift-data";
const ASSETS_SCRIPT_ID = "starlit-gift-assets";
const SUPPORTED_SCHEMA = "starlit-gift/1";

const boot = {
  phase: "starting",
  schema: SUPPORTED_SCHEMA,
  startedAt: Date.now(),
  finishedAt: 0,
  payloadReady: false,
  assetsReady: false,
  visionReady: false,
  appLoaded: false,
  error: null,
  sizes: null,
};
globalThis.__STARLIT_GIFT_BOOT__ = boot;
globalThis.__STARLIT_GIFT_VISION__ = giftVision;

function markBoot(patch) {
  Object.assign(boot, patch);
  return boot;
}

function readJsonScript(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Embedded data script #${id} is missing.`);
  const text = node.textContent || "";
  if (!text.trim()) throw new Error(`Embedded data script #${id} is empty.`);
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Embedded data script #${id} is not valid JSON: ${err && err.message ? err.message : err}`);
  }
}

function decodeBase64Strict(value, label) {
  if (typeof value !== "string") throw new Error(`${label} must be base64 text.`);
  const clean = value.replace(/\s+/g, "");
  if (!clean || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    throw new Error(`${label} is not valid base64.`);
  }
  let binary;
  try {
    binary = atob(clean);
  } catch (err) {
    throw new Error(`${label} could not be decoded.`);
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function showBootError(error) {
  const name = error && error.name ? String(error.name) : "Error";
  const message = error && error.message ? String(error.message) : String(error);
  markBoot({ phase: "error", error: { name, message }, finishedAt: Date.now() });
  try {
    document.documentElement.dataset.giftBoot = "error";
    const loaderText = document.querySelector(".loader__text");
    if (loaderText) loaderText.textContent = "这份礼物暂时无法打开 · This gift couldn't be opened";
    const loader = document.querySelector(".loader");
    if (loader) loader.setAttribute("data-gift-error", "1");
  } catch (err) {
    /* the DOM may not be available if this bundle was imported by a test harness */
  }
  console.error("[Starlit Gift] boot failed:", error);
}

async function bootGift() {
  if (typeof document === "undefined") throw new Error("The gift runtime needs a browser document.");
  document.documentElement.dataset.giftBoot = "loading";

  // 1. Frozen payload. app.js reads globalThis.__STARLIT_GIFT__ when it evaluates.
  markBoot({ phase: "payload" });
  const payload = readJsonScript(DATA_SCRIPT_ID);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Embedded gift payload is not an object.");
  if (payload.schema !== SUPPORTED_SCHEMA) throw new Error(`Unsupported gift schema: ${String(payload.schema)}`);
  globalThis.__STARLIT_GIFT__ = payload;
  markBoot({ payloadReady: true });

  // 2. MediaPipe assets. The loader JS and wasm become same-document blob URLs; the model
  //    stays a Uint8Array for baseOptions.modelAssetBuffer. The original base64 strings are
  //    dropped from the parsed object as soon as possible so they can be garbage collected.
  markBoot({ phase: "assets" });
  const assets = readJsonScript(ASSETS_SCRIPT_ID);
  if (!assets || typeof assets !== "object") throw new Error("Embedded gift assets are missing.");
  if (typeof assets.wasmLoader !== "string" || !assets.wasmLoader.trim()) throw new Error("Embedded MediaPipe loader is missing.");
  const wasmBytes = decodeBase64Strict(assets.wasmBinary, "Embedded MediaPipe wasm");
  const modelBytes = decodeBase64Strict(assets.model, "Embedded hand model");
  if (wasmBytes.byteLength < 8 || wasmBytes[0] !== 0x00 || wasmBytes[1] !== 0x61 || wasmBytes[2] !== 0x73 || wasmBytes[3] !== 0x6d) {
    throw new Error("Embedded MediaPipe wasm has an invalid header.");
  }
  if (!modelBytes.byteLength) throw new Error("Embedded hand model is empty.");
  const declared = assets.bytes && typeof assets.bytes === "object" ? assets.bytes : null;
  if (declared) {
    if (Number.isFinite(declared.wasmBinary) && declared.wasmBinary !== wasmBytes.byteLength) throw new Error("Embedded MediaPipe wasm is truncated.");
    if (Number.isFinite(declared.model) && declared.model !== modelBytes.byteLength) throw new Error("Embedded hand model is truncated.");
  }
  const loaderText = assets.wasmLoader;
  assets.wasmLoader = "";
  assets.wasmBinary = "";
  assets.model = "";

  const wasmLoaderPath = URL.createObjectURL(new Blob([loaderText], { type: "text/javascript" }));
  const wasmBinaryPath = URL.createObjectURL(new Blob([wasmBytes], { type: "application/wasm" }));
  const wasmFileset = { wasmLoaderPath, wasmBinaryPath };
  const runtime = { vision: giftVision, wasmFileset, modelBytes };
  globalThis.__STARLIT_GIFT_RUNTIME__ = runtime;
  markBoot({
    assetsReady: true,
    visionReady: true,
    sizes: {
      payloadChars: (document.getElementById(DATA_SCRIPT_ID)?.textContent || "").length,
      wasmLoaderBytes: new TextEncoder().encode(loaderText).byteLength,
      wasmBinaryBytes: wasmBytes.byteLength,
      modelBytes: modelBytes.byteLength,
    },
  });

  // 3. Boot the real app. Its static imports (three, addons, every module) are already in
  //    this bundle; dynamic import("./app.js") is inlined by esbuild behind an async wrapper.
  markBoot({ phase: "importing-app" });
  await import("./app.js");
  markBoot({ phase: "ready", appLoaded: true, finishedAt: Date.now() });
  document.documentElement.dataset.giftBoot = "ready";
}

bootGift().catch(showBootError);
