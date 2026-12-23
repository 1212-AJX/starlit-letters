// js/gift-export.js — turn the frozen v1.4 gift payload into ONE offline HTML file.
//
// This module is imported by js/app.js in the browser. It also imports cleanly in Node:
// there is no top-level DOM access, so every pure helper below can be unit-tested with
// `node --test`. The browser entry point is packGiftHtml(payload, options).
//
// A packed gift HTML contains, in this order at the old app module-script position:
//   <script id="starlit-gift-data"    type="application/json"> payload
//   <script id="starlit-gift-assets"  type="application/json"> MediaPipe loader JS + wasm + model
//   <script id="starlit-gift-runtime" type="module"> bundled vision + app + three
// Stylesheet links (and their fonts) become inline <style> blocks. Nothing is fetched
// when the gift is opened, including from file://.

export const GIFT_SCHEMA = "starlit-gift/1";
export const GIFT_APP_VERSION = "1.8.1";
export const GIFT_RUNTIME_FILE = "js/gift-runtime.bundle.js";
export const GIFT_ENTRY_FILE = "js/gift-entry.js";
export const GIFT_DATA_SCRIPT_ID = "starlit-gift-data";
export const GIFT_ASSETS_SCRIPT_ID = "starlit-gift-assets";
export const GIFT_RUNTIME_SCRIPT_ID = "starlit-gift-runtime";
export const GIFT_HTML_FILENAME = "星愿来信-回忆礼物.html";
export const GIFT_HTML_FILENAME_EN = "Starlit-Letters-Memory-Gift.html";

// MediaPipe SIMD build only. Modern Chrome / Edge / Safari support wasm SIMD; embedding the
// no-SIMD fallback as well would add ~12.5 MB of base64 for very old browsers.
export const GIFT_MEDIA_FILES = Object.freeze({
  wasmLoader: "vendor/mediapipe/wasm/vision_wasm_internal.js",
  wasmBinary: "vendor/mediapipe/wasm/vision_wasm_internal.wasm",
  model: "models/hand_landmarker.task",
});

export const GIFT_STARDUST_IDS = Object.freeze(["silver", "mist", "rose", "apricot", "amber", "emerald", "iris", "berry"]);
export const GIFT_QUALITY_VALUES = Object.freeze(["auto", "high", "balanced", "low"]);
export const GIFT_MUSIC_MODES = Object.freeze(["synth", "file"]);

// Keep these in sync with MAX_PHOTOS (16 since v1.8.1) / MAX_WISHES / MAX_STARDUST
// in app.js. Limits are deliberately explicit: the exporter throws a readable
// GiftExportError instead of silently dropping a memory or producing an HTML
// with an unbounded payload. Reading an older frozen gift is separate: app.js
// restores up to the legacy 24-photo cap from already-exported HTML files.
export const GIFT_LIMITS = Object.freeze({
  photos: 16,
  wishes: 12,
  stardustDrops: 8,
  title: 120,
  subtitle: 300,
  recipient: 80,
  wishText: 280,
  caption: 160,
  date: 40,
  alt: 240,
  musicName: 200,
  photoDataUrlChars: 8 * 1024 * 1024,
  photosTotalDataUrlChars: 64 * 1024 * 1024,
  musicDecodedBytes: 24 * 1024 * 1024,
});

export class GiftExportError extends Error {
  constructor(message, code = "GIFT_EXPORT_ERROR", details = undefined) {
    super(message);
    this.name = "GiftExportError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

function fail(message, code = "GIFT_INVALID_PAYLOAD", details = undefined) {
  throw new GiftExportError(message, code, details);
}

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const BASE64_BODY_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const MIME_BY_EXTENSION = Object.freeze({
  woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf", eot: "application/vnd.ms-fontobject",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  gif: "image/gif", avif: "image/avif", ico: "image/x-icon", css: "text/css", js: "text/javascript",
  mjs: "text/javascript", json: "application/json", task: "application/octet-stream", wasm: "application/wasm",
});
const AUDIO_MIME_BY_EXTENSION = Object.freeze({
  mp3: "audio/mpeg", mpga: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg",
  m4a: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac", flac: "audio/flac", webm: "audio/webm", opus: "audio/ogg",
});

// --------------------------------------------------------------------------- basics
export function bytesToBase64(bytes) {
  const view = bytes instanceof Uint8Array
    ? bytes
    : bytes instanceof ArrayBuffer
      ? new Uint8Array(bytes)
      : ArrayBuffer.isView(bytes)
        ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : null;
  if (!view) fail("Expected bytes (Uint8Array, ArrayBuffer or typed array).", "GIFT_BASE64_INVALID");
  if (typeof Buffer !== "undefined") return Buffer.from(view.buffer, view.byteOffset, view.byteLength).toString("base64");
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode.apply(null, view.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function cleanBase64(value, label = "base64") {
  if (typeof value !== "string") fail(`${label} must be a base64 string.`, "GIFT_BASE64_INVALID");
  const clean = value.replace(/\s+/g, "");
  // Linear-time validation: a repeated {4} group over a 30 MB music string overflows the
  // regexp stack on some engines. Length + a single character-class pass is enough here.
  // (Empty base64 is a valid empty byte string for the helpers; payload validators
  // separately reject empty photos/music.)
  if (clean === "") return "";
  if (clean.length % 4 !== 0 || !BASE64_BODY_RE.test(clean)) fail(`${label} is not valid base64.`, "GIFT_BASE64_INVALID");
  return clean;
}

export function base64ToBytes(value) {
  const clean = cleanBase64(value);
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(clean, "base64"));
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64DecodedLength(clean) {
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return (clean.length / 4) * 3 - padding;
}

function utf8Bytes(text) {
  return new TextEncoder().encode(text);
}

function byteLength(text) {
  return utf8Bytes(text).byteLength;
}

function resolveNow(value) {
  if (value === undefined || value === null) return new Date();
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) fail("options.now must be a valid date.", "GIFT_INVALID_OPTIONS");
  return date;
}

function cleanText(value, label, maxLength, { fallback = "" } = {}) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string") fail(`${label} must be a string.`);
  let text = value.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS, "").trim();
  if (text.length > maxLength) fail(`${label} is too long (${text.length} > ${maxLength} characters).`, "GIFT_TEXT_TOO_LONG");
  return text;
}

function uniqueId(raw, prefix, index, taken) {
  let base = typeof raw === "string" ? raw.trim() : "";
  if (!ID_RE.test(base)) {
    const cleaned = base.replace(/[^A-Za-z0-9_.:-]/g, "-").replace(/^[^A-Za-z0-9]+/, "").slice(0, 64);
    base = cleaned || `${prefix}-${index + 1}`;
  }
  let id = base;
  let suffix = 2;
  while (taken.has(id)) {
    id = `${base.slice(0, 72)}-${suffix++}`;
  }
  taken.add(id);
  return id;
}

function toEpochMs(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.getTime();
  if (typeof value === "string" && value.trim()) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return Math.trunc(numeric);
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/**
 * Escape any value as JSON that is safe inside a raw-text <script> element. `<`, `>`, `&`
 * and the JS line separators U+2028/U+2029 are written as JSON \u escapes, so neither a
 * user title/wish containing "</script>" nor a loader-script string can break the HTML.
 */
export function serializeJsonForHtml(value) {
  const json = JSON.stringify(value);
  if (typeof json !== "string") fail("Value cannot be serialized to JSON.", "GIFT_JSON_INVALID");
  return json.replace(/[<>&\u2028\u2029]/g, (ch) => (
    ch === "<" ? "\\u003c" : ch === ">" ? "\\u003e" : ch === "&" ? "\\u0026" : ch === "\u2028" ? "\\u2028" : "\\u2029"
  ));
}

function escapeHtmlText(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

// Keep the code as a JavaScript string while preventing an HTML parser from ending the
// inline module early or entering the legacy "escaped script data" state. Inside JS
// strings/templates `<\/script` and `<\!--` decode to the original characters.
export function escapeInlineScript(code) {
  return String(code).replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

function neutralizeStyleText(css) {
  return String(css).replace(/<\/style/gi, "<\\/style");
}

function stripCssComments(css) {
  return String(css).replace(/\/\*[\s\S]*?\*\//g, "");
}

// --------------------------------------------------------------------------- payload
function normalizeImageDataUrl(value, index) {
  const label = `photos[${index}].dataUrl`;
  if (typeof value !== "string" || !value.trim()) {
    fail(`${label} must be a bitmap data URL (JPEG, PNG or WebP).`, "GIFT_IMAGE_INVALID");
  }
  const dataUrl = value.trim();
  if (dataUrl.length > GIFT_LIMITS.photoDataUrlChars) {
    fail(`${label} is too large (${dataUrl.length} > ${GIFT_LIMITS.photoDataUrlChars} characters).`, "GIFT_PHOTO_TOO_LARGE");
  }
  // Only base64-encoded raster bitmaps. SVG, HTML, GIF, remote URLs and charset tricks are
  // rejected; a canvas.toDataURL("image/jpeg" | "image/png" | "image/webp") is accepted.
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl);
  if (!match) {
    fail(`${label} must be data:image/(jpeg|png|webp);base64,... (no SVG, remote URL or extra parameters).`, "GIFT_IMAGE_TYPE");
  }
  const mime = match[1].toLowerCase();
  const clean = cleanBase64(match[2], label);
  return `data:image/${mime};base64,${clean}`;
}

function normalizeGiftMusic(raw) {
  if (raw === undefined || raw === null) return { mode: "synth" };
  if (!isPlainObject(raw)) fail("music must be an object.");
  if (raw.mode === "synth") return { mode: "synth" };
  if (raw.mode !== "file") fail("music.mode must be 'synth' or 'file'.");
  if (typeof raw.dataBase64 !== "string") fail("music.dataBase64 must be a base64 string for file music.");
  let data = raw.dataBase64.trim();
  let embeddedMime = "";
  const dataUrl = /^data:(audio\/[a-z0-9][a-z0-9.+-]*);base64,/i.exec(data);
  if (dataUrl) {
    embeddedMime = dataUrl[1].toLowerCase();
    data = data.slice(dataUrl[0].length);
  }
  const clean = cleanBase64(data, "music.dataBase64");
  const decodedBytes = base64DecodedLength(clean);
  if (decodedBytes <= 0) fail("music.dataBase64 is empty.");
  if (decodedBytes > GIFT_LIMITS.musicDecodedBytes) {
    fail(`music is too large (${decodedBytes} > ${GIFT_LIMITS.musicDecodedBytes} bytes once decoded).`, "GIFT_MUSIC_TOO_LARGE");
  }
  const name = cleanText(raw.name, "music.name", GIFT_LIMITS.musicName, { fallback: "music" }) || "music";
  let mime;
  if (raw.mime !== undefined && raw.mime !== null && raw.mime !== "") {
    if (typeof raw.mime !== "string") fail("music.mime must be a string.");
    mime = raw.mime.trim().toLowerCase().split(";")[0].trim();
  } else {
    const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
    mime = embeddedMime || AUDIO_MIME_BY_EXTENSION[ext] || "audio/mpeg";
  }
  if (!/^audio\/[a-z0-9][a-z0-9!#$&^_.+-]{0,50}$/.test(mime)) {
    fail(`Unsupported music MIME type: ${mime || "(empty)"}. Only audio/* is allowed.`);
  }
  return { mode: "file", name, mime, dataBase64: clean };
}

/**
 * Validate, bound and normalize an existing gift payload. The returned object is a fresh
 * plain object containing ONLY schema fields (unknown properties are discarded); all
 * strings are length-bounded and control-character cleaned, IDs are constrained, images
 * are restricted to base64 JPEG/PNG/WebP, and music base64 has a decoded byte budget.
 */
export function sanitizeGiftPayload(payload, options = {}) {
  if (!isPlainObject(payload)) fail("Gift payload must be a plain object.", "GIFT_PAYLOAD_INVALID");
  if (payload.schema !== GIFT_SCHEMA) {
    fail(`Unsupported gift schema: ${String(payload.schema)} (expected ${GIFT_SCHEMA}).`, "GIFT_SCHEMA_UNSUPPORTED");
  }
  const now = resolveNow(options.now);
  const nowMs = now.getTime();

  const lang = payload.lang === undefined || payload.lang === null || payload.lang === "" ? "zh" : payload.lang;
  if (lang !== "zh" && lang !== "en") fail("lang must be 'zh' or 'en'.");

  const version = payload.appVersion === undefined || payload.appVersion === null || payload.appVersion === ""
    ? GIFT_APP_VERSION : payload.appVersion;
  if (typeof version !== "string" || !/^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$/.test(version)) {
    fail("appVersion must be a short version string such as 1.4.0.");
  }

  let createdAt;
  if (payload.createdAt === undefined || payload.createdAt === null || payload.createdAt === "") {
    createdAt = now.toISOString();
  } else {
    const parsed = payload.createdAt instanceof Date ? payload.createdAt : new Date(payload.createdAt);
    if (Number.isNaN(parsed.getTime())) fail("createdAt must be an ISO date string.");
    createdAt = parsed.toISOString();
  }

  const copyIn = payload.copy === undefined || payload.copy === null ? {} : payload.copy;
  if (!isPlainObject(copyIn)) fail("copy must be an object.");
  const defaultTitle = lang === "en" ? "Letters of Starlight" : "星愿来信";
  const title = cleanText(copyIn.title, "copy.title", GIFT_LIMITS.title, { fallback: defaultTitle }) || defaultTitle;
  const copy = {
    title,
    subtitle: cleanText(copyIn.subtitle, "copy.subtitle", GIFT_LIMITS.subtitle),
    recipient: cleanText(copyIn.recipient, "copy.recipient", GIFT_LIMITS.recipient),
  };

  const wishesIn = payload.wishes === undefined || payload.wishes === null ? [] : payload.wishes;
  if (!Array.isArray(wishesIn)) fail("wishes must be an array.");
  if (wishesIn.length > GIFT_LIMITS.wishes) {
    fail(`Too many wishes (${wishesIn.length}; at most ${GIFT_LIMITS.wishes}).`, "GIFT_TOO_MANY_WISHES");
  }
  const takenWishIds = new Set();
  const wishes = [];
  for (let i = 0; i < wishesIn.length; i++) {
    const item = wishesIn[i];
    if (!isPlainObject(item)) fail(`wishes[${i}] must be an object.`);
    const text = cleanText(item.text, `wishes[${i}].text`, GIFT_LIMITS.wishText);
    if (!text) continue;
    wishes.push({
      id: uniqueId(item.id, "wish", i, takenWishIds),
      text,
      createdAt: toEpochMs(item.createdAt, nowMs),
      demo: item.demo === true,
    });
  }

  const photosIn = payload.photos === undefined || payload.photos === null ? [] : payload.photos;
  if (!Array.isArray(photosIn)) fail("photos must be an array.");
  if (photosIn.length > GIFT_LIMITS.photos) {
    fail(`Too many photos (${photosIn.length}; at most ${GIFT_LIMITS.photos}).`, "GIFT_TOO_MANY_PHOTOS");
  }
  const takenPhotoIds = new Set();
  const photos = [];
  let photoChars = 0;
  let photoDecodedBytes = 0;
  for (let i = 0; i < photosIn.length; i++) {
    const item = photosIn[i];
    if (!isPlainObject(item)) fail(`photos[${i}] must be an object.`);
    const dataUrl = normalizeImageDataUrl(item.dataUrl, i);
    photoChars += dataUrl.length;
    if (photoChars > GIFT_LIMITS.photosTotalDataUrlChars) {
      fail(`Photos are too large in total (${photoChars} > ${GIFT_LIMITS.photosTotalDataUrlChars} data URL characters).`, "GIFT_PHOTOS_TOO_LARGE");
    }
    photoDecodedBytes += base64DecodedLength(dataUrl.slice(dataUrl.indexOf(",") + 1));
    const caption = cleanText(item.caption, `photos[${i}].caption`, GIFT_LIMITS.caption);
    const alt = cleanText(item.alt, `photos[${i}].alt`, GIFT_LIMITS.alt, { fallback: caption || "回忆照片" });
    const id = item.id === undefined || item.id === null || item.id === "" ? null : uniqueId(item.id, "photo", i, takenPhotoIds);
    photos.push({
      id,
      caption,
      date: cleanText(item.date, `photos[${i}].date`, GIFT_LIMITS.date),
      alt,
      demo: item.demo === true,
      dataUrl,
    });
  }

  const dropsIn = payload.stardustDrops === undefined || payload.stardustDrops === null ? [] : payload.stardustDrops;
  if (!Array.isArray(dropsIn)) fail("stardustDrops must be an array.");
  if (dropsIn.length > GIFT_LIMITS.stardustDrops) {
    fail(`Too many stardustDrops (${dropsIn.length}; at most ${GIFT_LIMITS.stardustDrops}).`, "GIFT_TOO_MANY_STARDUST");
  }
  const stardustDrops = dropsIn.map((drop, i) => {
    if (!isPlainObject(drop)) fail(`stardustDrops[${i}] must be an object.`);
    if (!GIFT_STARDUST_IDS.includes(drop.id)) fail(`stardustDrops[${i}].id is not a known stardust colour.`);
    const y = typeof drop.y === "number" ? drop.y : Number.NaN;
    if (!Number.isFinite(y)) fail(`stardustDrops[${i}].y must be a finite number.`);
    // Same range app.js uses when it restores saved stardust.
    return { id: drop.id, y: Math.min(0.96, Math.max(0.06, y)) };
  });

  const prefsIn = payload.prefs === undefined || payload.prefs === null ? {} : payload.prefs;
  if (!isPlainObject(prefsIn)) fail("prefs must be an object.");
  const quality = prefsIn.quality === undefined || prefsIn.quality === null ? "auto" : prefsIn.quality;
  if (!GIFT_QUALITY_VALUES.includes(quality)) fail("prefs.quality must be one of auto, high, balanced, low.");
  let autoRotate = true;
  if (prefsIn.autoRotate !== undefined && prefsIn.autoRotate !== null) {
    if (typeof prefsIn.autoRotate !== "boolean") fail("prefs.autoRotate must be a boolean.");
    autoRotate = prefsIn.autoRotate;
  }
  let volume = 0.68;
  if (prefsIn.volume !== undefined && prefsIn.volume !== null) {
    if (typeof prefsIn.volume !== "number" || !Number.isFinite(prefsIn.volume)) fail("prefs.volume must be a finite number between 0 and 1.");
    volume = Math.min(1, Math.max(0, prefsIn.volume));
  }
  const mode = prefsIn.mode === undefined || prefsIn.mode === null ? "tree" : prefsIn.mode;
  if (mode !== "tree" && mode !== "galaxy") fail("prefs.mode must be 'tree' or 'galaxy'.");
  const prefs = { quality, autoRotate, volume, mode };

  const music = normalizeGiftMusic(payload.music);

  return {
    schema: GIFT_SCHEMA,
    appVersion: version,
    createdAt,
    lang,
    copy,
    wishes,
    photos,
    stardustDrops,
    prefs,
    music,
  };
}

/**
 * Normalize a loosely-built payload (the shape returned by app.js collectGiftPayload) into
 * a complete, sanitized payload. Missing metadata gets schema/version/timestamps/defaults.
 */
export function buildGiftPayload(input = {}, options = {}) {
  if (!isPlainObject(input)) fail("Gift payload input must be a plain object.", "GIFT_PAYLOAD_INVALID");
  const now = resolveNow(options.now);
  const candidate = {
    ...input,
    schema: GIFT_SCHEMA,
    appVersion: input.appVersion === undefined || input.appVersion === null || input.appVersion === "" ? GIFT_APP_VERSION : input.appVersion,
    createdAt: input.createdAt === undefined || input.createdAt === null || input.createdAt === "" ? now.toISOString() : input.createdAt,
  };
  return sanitizeGiftPayload(candidate, { now });
}

// --------------------------------------------------------------------------- HTML escaping
function decodeHtmlEntities(value) {
  return String(value)
    .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}

function parseAttributes(attrText) {
  const attrs = {};
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = re.exec(attrText))) {
    const name = match[1].toLowerCase();
    attrs[name] = decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

function parseTagAttributes(tag) {
  const match = /^<\s*[^\s/>]+([\s\S]*?)\/?\s*>$/.exec(tag);
  return parseAttributes(match ? match[1] : tag);
}

function hasRelToken(rel, token) {
  return String(rel || "").toLowerCase().split(/\s+/).includes(token);
}

// --------------------------------------------------------------------------- CSS / template inlining
function mimeForUrl(url, fallbackContentType = "") {
  let ext = "";
  try {
    const pathname = new URL(url).pathname;
    const base = pathname.slice(pathname.lastIndexOf("/") + 1);
    const dot = base.lastIndexOf(".");
    if (dot >= 0) ext = base.slice(dot + 1).toLowerCase();
  } catch (err) {
    /* fall through to the response content type */
  }
  if (MIME_BY_EXTENSION[ext]) return MIME_BY_EXTENSION[ext];
  const contentType = String(fallbackContentType || "").split(";")[0].trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(contentType)) return contentType;
  return "application/octet-stream";
}

async function loadResource(url, fetchImpl, cache) {
  if (typeof fetchImpl !== "function") {
    fail("Gift export needs fetch() to read the site assets. Pass options.fetchImpl in Node.", "GIFT_NO_FETCH");
  }
  if (cache.has(url)) return cache.get(url);
  const promise = (async () => {
    let response;
    try {
      response = await fetchImpl(url);
    } catch (err) {
      throw new GiftExportError(`Could not load ${url}: ${err?.message || err}`, "GIFT_FETCH_FAILED", { url });
    }
    if (!response || response.ok === false) {
      fail(`Could not load ${url} (HTTP ${response?.status ?? "?"}).`, "GIFT_FETCH_FAILED", { url, status: response?.status });
    }
    let bytes;
    if (typeof response.arrayBuffer === "function") bytes = new Uint8Array(await response.arrayBuffer());
    else if (typeof response.text === "function") bytes = utf8Bytes(await response.text());
    else fail(`The response for ${url} cannot be read.`, "GIFT_FETCH_FAILED");
    const contentType = typeof response.headers?.get === "function" ? String(response.headers.get("content-type") || "") : "";
    return { bytes, contentType };
  })();
  cache.set(url, promise);
  promise.catch(() => { if (cache.get(url) === promise) cache.delete(url); });
  return promise;
}

function moduleRootUrl() {
  return new URL("../", import.meta.url).href;
}

function resolveTemplateUrls(options = {}) {
  const moduleRoot = moduleRootUrl();
  const rootInput = options.rootUrl ? new URL(options.rootUrl, moduleRoot).href : moduleRoot;
  const rootUrl = rootInput.endsWith("/") ? rootInput : `${rootInput}/`;
  const templateUrl = options.templateUrl ? new URL(options.templateUrl, rootUrl).href : new URL("index.html", rootUrl).href;
  return { rootUrl, templateUrl };
}

/**
 * Inline every `<link rel="stylesheet">` in a template, resolving url(...) references
 * (fonts/images) recursively relative to the stylesheet URL into data: URLs. Keeps all
 * other markup, including the app module script/importmap, for composeGiftHtml() to
 * transform. Async / browser + Node with options.fetchImpl.
 */
export async function buildGiftTemplate(template, options = {}) {
  if (typeof template !== "string" || !template.trim()) fail("Template HTML must be a non-empty string.", "GIFT_TEMPLATE_INVALID");
  const { rootUrl, templateUrl } = resolveTemplateUrls(options);
  const fetchImpl = options.fetchImpl || (typeof globalThis.fetch === "function" ? (url) => globalThis.fetch(url) : null);
  const cache = options.cache instanceof Map ? options.cache : new Map();
  const embeddedAssets = [];
  const embeddedByUrl = new Map();
  const styles = [];

  async function inlineCss(cssText, cssUrl) {
    const noComments = stripCssComments(cssText);
    if (/(^|[;{}])\s*@import\b/im.test(noComments)) {
      fail(`CSS @import is not supported in a self-contained gift (${cssUrl}). Inline it in index.html.`, "GIFT_CSS_IMPORT_UNSUPPORTED");
    }
    const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;
    const pieces = [];
    let last = 0;
    let match;
    while ((match = urlRe.exec(cssText))) {
      pieces.push(cssText.slice(last, match.index));
      const raw = String(match[1] ?? match[2] ?? match[3] ?? "").trim();
      if (raw && !/^(?:data:|blob:|about:|#)/i.test(raw)) {
        let assetUrl;
        try {
          assetUrl = new URL(raw, cssUrl);
        } catch (err) {
          fail(`Invalid CSS url(${raw}) in ${cssUrl}.`, "GIFT_CSS_URL_INVALID");
        }
        if (assetUrl.protocol !== "http:" && assetUrl.protocol !== "https:") {
          fail(`Unsupported CSS resource URL protocol in ${cssUrl}: ${raw}`, "GIFT_CSS_URL_INVALID");
        }
        let asset = embeddedByUrl.get(assetUrl.href);
        if (!asset) {
          const resource = await loadResource(assetUrl.href, fetchImpl, cache);
          const mime = mimeForUrl(assetUrl.href, resource.contentType);
          const base64 = bytesToBase64(resource.bytes);
          asset = {
            url: assetUrl.href,
            mime,
            rawBytes: resource.bytes.byteLength,
            dataUrlChars: `data:${mime};base64,`.length + base64.length,
            dataUrl: `data:${mime};base64,${base64}`,
          };
          embeddedByUrl.set(assetUrl.href, asset);
          embeddedAssets.push({ url: asset.url, mime: asset.mime, rawBytes: asset.rawBytes, dataUrlChars: asset.dataUrlChars });
        }
        pieces.push(`url("${asset.dataUrl}")`);
      } else {
        pieces.push(match[0]);
      }
      last = urlRe.lastIndex;
    }
    pieces.push(cssText.slice(last));
    return pieces.join("");
  }

  const linkRe = /<link\b[^>]*>/gi;
  const replacements = new Map();
  for (const match of template.matchAll(linkRe)) {
    const tag = match[0];
    const attrs = parseTagAttributes(tag);
    if (!hasRelToken(attrs.rel, "stylesheet") || !attrs.href) continue;
    if (/^data:/i.test(attrs.href)) continue;
    if (replacements.has(tag)) continue;
    let cssUrl;
    try { cssUrl = new URL(attrs.href, templateUrl).href; } catch (err) { fail(`Invalid stylesheet href: ${attrs.href}`, "GIFT_CSS_URL_INVALID"); }
    const resource = await loadResource(cssUrl, fetchImpl, cache);
    const rawCss = new TextDecoder().decode(resource.bytes);
    const inlinedCss = await inlineCss(rawCss, cssUrl);
    const styleText = neutralizeStyleText(inlinedCss);
    replacements.set(tag, `<style data-gift-source="${escapeHtmlText(attrs.href)}">\n${styleText}\n</style>`);
    styles.push({ href: attrs.href, url: cssUrl, rawBytes: resource.bytes.byteLength, inlineBytes: byteLength(styleText) });
  }
  const html = template.replace(linkRe, (tag) => (replacements.has(tag) ? replacements.get(tag) : tag));
  const leftoverLink = [...html.matchAll(linkRe)].some((m) => hasRelToken(parseTagAttributes(m[0]).rel, "stylesheet"));
  if (leftoverLink) fail("A stylesheet link could not be inlined.", "GIFT_CSS_INLINE_FAILED");

  const fonts = embeddedAssets.filter((a) => /^font\//i.test(a.mime) || a.mime === "application/vnd.ms-fontobject");
  return {
    template: html,
    report: {
      templateBytes: byteLength(template),
      inlinedBytes: byteLength(html),
      styles,
      fonts,
      embeddedUrls: embeddedAssets,
      css: {
        rawBytes: styles.reduce((sum, s) => sum + s.rawBytes, 0),
        inlineBytes: styles.reduce((sum, s) => sum + s.inlineBytes, 0),
      },
      fontsSummary: {
        count: fonts.length,
        rawBytes: fonts.reduce((sum, f) => sum + f.rawBytes, 0),
        dataUrlChars: fonts.reduce((sum, f) => sum + f.dataUrlChars, 0),
      },
    },
  };
}

// --------------------------------------------------------------------------- media + compose
function toUint8Array(value, label) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (typeof value === "string") return base64ToBytes(value);
  fail(`${label} must be a Uint8Array, ArrayBuffer or base64 string.`, "GIFT_MEDIA_INVALID");
}

/**
 * Normalize the MediaPipe pack. Input shape:
 *   { wasmLoader: string(JS source) | Uint8Array, wasmBinary: Uint8Array|base64, model: Uint8Array|base64 }
 */
export function normalizeGiftMedia(media) {
  if (!isPlainObject(media)) fail("Gift media is missing: expected { wasmLoader, wasmBinary, model }.", "GIFT_MEDIA_MISSING");
  let wasmLoader;
  if (typeof media.wasmLoader === "string") wasmLoader = media.wasmLoader;
  else if (media.wasmLoader instanceof Uint8Array || media.wasmLoader instanceof ArrayBuffer || ArrayBuffer.isView(media.wasmLoader)) {
    wasmLoader = new TextDecoder().decode(toUint8Array(media.wasmLoader, "wasmLoader"));
  } else fail("media.wasmLoader must be JavaScript source text or bytes.", "GIFT_MEDIA_INVALID");
  if (!wasmLoader.trim()) fail("media.wasmLoader is empty.", "GIFT_MEDIA_INVALID");
  const wasmBinary = toUint8Array(media.wasmBinary, "media.wasmBinary");
  const model = toUint8Array(media.model, "media.model");
  if (wasmBinary.byteLength < 8 || wasmBinary[0] !== 0x00 || wasmBinary[1] !== 0x61 || wasmBinary[2] !== 0x73 || wasmBinary[3] !== 0x6d) {
    fail("media.wasmBinary is not a WebAssembly binary.", "GIFT_MEDIA_INVALID");
  }
  if (!model.byteLength) fail("media.model is empty.", "GIFT_MEDIA_INVALID");
  return { wasmLoader, wasmBinary, model };
}

export function defaultGiftFilename(lang = "zh") {
  return lang === "en" ? GIFT_HTML_FILENAME_EN : GIFT_HTML_FILENAME;
}

function safeGiftFilename(filename, lang = "zh") {
  const fallback = defaultGiftFilename(lang);
  if (typeof filename !== "string" || !filename.trim()) return fallback;
  let name = filename.replace(/[\\/:*?"<>|\u0000-\u001F\u007F]/g, "-").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  if (!name) return fallback;
  if (!/\.html?$/i.test(name)) name += ".html";
  if (name.length > 180) {
    const ext = name.toLowerCase().endsWith(".html") ? ".html" : ".htm";
    name = name.slice(0, 180 - ext.length) + ext;
  }
  return name;
}

function isAppEntrySrc(src) {
  const cleaned = String(src || "").trim().split(/[?#]/)[0].replaceAll("\\", "/").replace(/^\.\//, "");
  return cleaned === "js/app.js" || cleaned.endsWith("/js/app.js");
}

function transformTemplate(template, config) {
  const { normalized, payloadJson, assetsJson, runtimeBlock } = config;
  const SLOT = "<!--STARLIT_GIFT_RUNTIME_SLOT-->";
  let html = template.replace(/[ \t]*<meta\b[^>]*\bname\s*=\s*["']starlit-gift["'][^>]*>\r?\n?/gi, "");

  let appScriptCount = 0;
  let importMapCount = 0;
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (whole, attrText) => {
    const attrs = parseAttributes(attrText);
    const type = String(attrs.type || "").toLowerCase();
    if (type === "importmap") {
      importMapCount += 1;
      return "";
    }
    if (attrs.src) {
      if (type === "module" && isAppEntrySrc(attrs.src)) {
        appScriptCount += 1;
        if (appScriptCount > 1) fail("Template contains more than one app module script.", "GIFT_TEMPLATE_SCRIPT");
        return SLOT;
      }
      fail(`Template contains an unsupported external script (${attrs.src}). Only the bundled js/app.js module can be external in the clean template.`, "GIFT_TEMPLATE_SCRIPT");
    }
    return whole;
  });
  if (appScriptCount !== 1) {
    fail('Template must contain exactly one <script type="module" src="js/app.js"></script> entry.', "GIFT_TEMPLATE_NO_ENTRY");
  }

  // <html lang> + <title> reflect the frozen gift copy, never the live site state.
  const langTag = normalized.lang === "en" ? "en" : "zh-CN";
  html = html.replace(/<html\b([^>]*)>/i, (whole, attrs) => {
    if (/(\s)lang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i.test(attrs)) {
      return `<html${attrs.replace(/(\s)lang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `$1lang="${langTag}"`)}>`;
    }
    return `<html${attrs} lang="${langTag}">`;
  });
  const titleTag = `<title>${escapeHtmlText(normalized.copy.title)}</title>`;
  if (/<title\b[^>]*>[\s\S]*?<\/title\s*>/i.test(html)) {
    html = html.replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/i, () => titleTag);
  } else if (/<head\b[^>]*>/i.test(html)) {
    html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n  ${titleTag}`);
  }

  // Mark the HTML as a packed gift and record the frozen app version. Attribute-escape it.
  const giftMeta = `  <meta name="starlit-gift" content="${escapeHtmlText(normalized.appVersion)}" />\n`;
  if (/<head\b[^>]*>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${giftMeta}`);
  else html = `${giftMeta}${html}`;

  html = html.replace(SLOT, () => runtimeBlock);
  return { html, appScriptCount, importMapCount };
}

function scanStyleBlocksForExternals(html) {
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;
  let match;
  while ((match = styleRe.exec(html))) {
    const css = stripCssComments(match[1]);
    if (/(^|[;{}])\s*@import\b/im.test(css)) return "an inline <style> still contains @import";
    const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;
    let u;
    while ((u = urlRe.exec(css))) {
      const raw = String(u[1] ?? u[2] ?? u[3] ?? "").trim();
      if (raw && !/^(?:data:|#)/i.test(raw)) return `an inline <style> still references an external url(${raw.slice(0, 80)})`;
    }
  }
  return null;
}

/**
 * Assert that a packed HTML has no resource that would trigger a network/file fetch when
 * opened offline. Throws GiftExportError with the first offending reason.
 */
export function assertGiftHtmlSelfContained(html) {
  if (typeof html !== "string" || !html.trim()) fail("Packed HTML is empty.", "GIFT_HTML_EMPTY");
  // Tag checks must ignore JavaScript/CSS source text inside raw-text elements: the bundled
  // exporter itself contains strings such as '<script src="...">' in its error messages.
  const markupOnly = html
    .replace(/(<script\b[^>]*>)[\s\S]*?(<\/script\s*>)/gi, "$1$2")
    .replace(/(<style\b[^>]*>)[\s\S]*?(<\/style\s*>)/gi, "$1$2");
  const scriptRe = /<script\b([^>]*)>/gi;
  let match;
  while ((match = scriptRe.exec(markupOnly))) {
    const attrs = parseAttributes(match[1]);
    if (attrs.src) fail(`External script remains in packed HTML: ${attrs.src}`, "GIFT_NOT_SELF_CONTAINED");
    if (String(attrs.type || "").toLowerCase() === "importmap") fail("Import map remains in packed HTML.", "GIFT_NOT_SELF_CONTAINED");
  }
  const linkRe = /<link\b([^>]*)>/gi;
  while ((match = linkRe.exec(markupOnly))) {
    const attrs = parseAttributes(match[1]);
    for (const token of ["stylesheet", "preload", "modulepreload", "prefetch", "preconnect", "dns-prefetch"]) {
      if (hasRelToken(attrs.rel, token)) fail(`A <link rel="${token}"> remains in packed HTML (${attrs.href || "no href"}).`, "GIFT_NOT_SELF_CONTAINED");
    }
    if (attrs.href && /^(?:https?:)?\/\//i.test(attrs.href.trim())) fail(`An external <link href> remains in packed HTML: ${attrs.href}`, "GIFT_NOT_SELF_CONTAINED");
  }
  const styleProblem = scanStyleBlocksForExternals(html);
  if (styleProblem) fail(`Not self-contained: ${styleProblem}. Run buildGiftTemplate()/packGiftHtml().`, "GIFT_NOT_SELF_CONTAINED");
  const remoteTag = /<(?:img|video|audio|source|track|iframe|embed|object)\b[^>]*\b(?:src|data)\s*=\s*["'](?:https?:)?\/\//i.exec(markupOnly);
  if (remoteTag) fail("A media tag still references a remote URL in packed HTML.", "GIFT_NOT_SELF_CONTAINED");
  if (/<script\b[^>]*\btype\s*=\s*["']?importmap\b/i.test(markupOnly)) fail("Import map remains in packed HTML.", "GIFT_NOT_SELF_CONTAINED");
  return true;
}

/**
 * Pure(ish) synchronous composer: takes a sanitized-or-raw payload and a pre-loaded pack
 *   pack = { template, runtime, media: { wasmLoader, wasmBinary, model } }
 * and returns { html, blob, filename, bytes, photoCount, wishCount, musicMode, musicBytes,
 * report }. `template` must already have its stylesheets inlined (buildGiftTemplate).
 */
export function composeGiftHtml(payload, pack, options = {}) {
  if (!isPlainObject(pack)) fail("composeGiftHtml expects a pack object: { template, runtime, media }.", "GIFT_PACK_INVALID");
  const now = resolveNow(options.now);
  const normalized = sanitizeGiftPayload(payload, { now });
  const template = pack.template;
  if (typeof template !== "string" || !template.trim()) fail("pack.template must be an HTML string (use buildGiftTemplate first).", "GIFT_TEMPLATE_INVALID");
  let runtime;
  if (typeof pack.runtime === "string") runtime = pack.runtime;
  else if (pack.runtime instanceof Uint8Array || pack.runtime instanceof ArrayBuffer || ArrayBuffer.isView(pack.runtime)) {
    runtime = new TextDecoder().decode(toUint8Array(pack.runtime, "pack.runtime"));
  } else fail("pack.runtime must be the bundled JavaScript source.", "GIFT_RUNTIME_MISSING");
  if (!runtime.trim()) fail("The gift runtime bundle is empty. Run node scripts/build-gift-runtime.mjs.", "GIFT_RUNTIME_MISSING");
  const media = normalizeGiftMedia(pack.media);

  // Assets payload: the loader JS is text (JSON-escaped in the HTML); wasm and model are
  // base64 inside JSON so no huge base64 literal is parsed as JavaScript.
  const wasmBinaryBase64 = bytesToBase64(media.wasmBinary);
  const modelBase64 = bytesToBase64(media.model);
  const loaderBytes = byteLength(media.wasmLoader);
  const assets = {
    version: 1,
    wasmLoader: media.wasmLoader,
    wasmBinary: wasmBinaryBase64,
    model: modelBase64,
    bytes: { wasmLoader: loaderBytes, wasmBinary: media.wasmBinary.byteLength, model: media.model.byteLength },
  };
  const payloadJson = serializeJsonForHtml(normalized);
  const assetsJson = serializeJsonForHtml(assets);
  const escapedRuntime = escapeInlineScript(runtime);
  const runtimeBlock = [
    `<script id="${GIFT_DATA_SCRIPT_ID}" type="application/json">${payloadJson}</script>`,
    `<script id="${GIFT_ASSETS_SCRIPT_ID}" type="application/json">${assetsJson}</script>`,
    `<script id="${GIFT_RUNTIME_SCRIPT_ID}" type="module">${escapedRuntime}</script>`,
  ].join("\n  ");

  const { html: packedTemplate } = transformTemplate(template, { normalized, payloadJson, assetsJson, runtimeBlock });
  assertGiftHtmlSelfContained(packedTemplate);

  const filename = safeGiftFilename(options.filename, normalized.lang);
  const bytes = byteLength(packedTemplate);
  const blob = new Blob([packedTemplate], { type: "text/html;charset=utf-8" });

  const photoDataUrlBytes = normalized.photos.reduce((sum, p) => sum + byteLength(p.dataUrl), 0);
  const photoDecodedBytes = normalized.photos.reduce((sum, p) => sum + base64DecodedLength(p.dataUrl.slice(p.dataUrl.indexOf(",") + 1)), 0);
  const musicBytes = normalized.music.mode === "file" ? base64DecodedLength(normalized.music.dataBase64) : 0;
  const musicBase64Chars = normalized.music.mode === "file" ? normalized.music.dataBase64.length : 0;
  const dataScriptBytes = byteLength(payloadJson);
  const assetsScriptBytes = byteLength(assetsJson);
  const loaderJsonBytes = byteLength(serializeJsonForHtml(media.wasmLoader));

  const mediaReport = {
    wasmLoader: { path: GIFT_MEDIA_FILES.wasmLoader, bytes: loaderBytes, encodedBytes: loaderJsonBytes },
    wasmBinary: { path: GIFT_MEDIA_FILES.wasmBinary, bytes: media.wasmBinary.byteLength, encodedBytes: wasmBinaryBase64.length },
    model: { path: GIFT_MEDIA_FILES.model, bytes: media.model.byteLength, encodedBytes: modelBase64.length },
  };
  const items = [
    { key: "runtime", rawBytes: byteLength(runtime) },
    { key: "wasmLoader", rawBytes: loaderBytes, encodedBytes: loaderJsonBytes },
    { key: "wasmBinary", rawBytes: media.wasmBinary.byteLength, encodedBytes: wasmBinaryBase64.length },
    { key: "model", rawBytes: media.model.byteLength, encodedBytes: modelBase64.length },
    { key: "photos", count: normalized.photos.length, rawBytes: photoDecodedBytes, encodedBytes: photoDataUrlBytes },
    { key: "music", rawBytes: musicBytes, encodedBytes: musicBase64Chars },
    { key: "payloadJson", rawBytes: dataScriptBytes },
    { key: "assetsJson", rawBytes: assetsScriptBytes },
  ];
  const report = {
    schema: normalized.schema,
    appVersion: normalized.appVersion,
    lang: normalized.lang,
    filename,
    totalBytes: bytes,
    runtimeBytes: byteLength(runtime),
    dataScriptBytes,
    assetsScriptBytes,
    media: mediaReport,
    photos: { count: normalized.photos.length, decodedBytes: photoDecodedBytes, dataUrlBytes: photoDataUrlBytes },
    music: normalized.music.mode === "file"
      ? { mode: "file", name: normalized.music.name, mime: normalized.music.mime, decodedBytes: musicBytes, base64Chars: musicBase64Chars }
      : { mode: "synth", decodedBytes: 0, base64Chars: 0 },
    wishes: normalized.wishes.length,
    items,
  };

  return {
    html: packedTemplate,
    blob,
    filename,
    bytes,
    photoCount: normalized.photos.length,
    wishCount: normalized.wishes.length,
    musicMode: normalized.music.mode,
    musicBytes,
    report,
  };
}

// --------------------------------------------------------------------------- browser packer
function resolvePackUrls(options = {}) {
  const moduleRoot = moduleRootUrl();
  const rootInput = options.rootUrl ? new URL(options.rootUrl, moduleRoot).href : moduleRoot;
  const rootUrl = rootInput.endsWith("/") ? rootInput : `${rootInput}/`;
  const templateUrl = options.templateUrl ? new URL(options.templateUrl, rootUrl).href : new URL("index.html", rootUrl).href;
  return {
    rootUrl,
    templateUrl,
    runtimeUrl: new URL(GIFT_RUNTIME_FILE, rootUrl).href,
    wasmLoaderUrl: new URL(GIFT_MEDIA_FILES.wasmLoader, rootUrl).href,
    wasmBinaryUrl: new URL(GIFT_MEDIA_FILES.wasmBinary, rootUrl).href,
    modelUrl: new URL(GIFT_MEDIA_FILES.model, rootUrl).href,
  };
}

function asSourceText(value, label) {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return new TextDecoder().decode(toUint8Array(value, label));
  }
  fail(`${label} must be JavaScript text or bytes.`, "GIFT_RUNTIME_INVALID");
}

function reportProgress(onProgress, percent, stage, message, extra = {}) {
  if (typeof onProgress !== "function") return;
  try {
    onProgress({ percent: Math.round(Math.max(0, Math.min(100, percent))), stage, message, ...extra });
  } catch (err) {
    /* a progress UI callback must never abort the export */
  }
}

/**
 * Gather template + styles/fonts + runtime + MediaPipe assets from the current site and
 * return a packed single-file gift. All reads are same-origin fetches; nothing is requested
 * from a CDN. Node tests can inject fetchImpl/template/runtime/readRuntime/assets.
 *
 * Options:
 *   filename    – optional download name; default 星愿来信-回忆礼物.html (en: Starlit-Letters-Memory-Gift.html)
 *   fetchImpl   – (url) => Promise<Response> (default globalThis.fetch)
 *   template    – clean index.html string (otherwise fetched from index.html)
 *   templateUrl – URL used to resolve stylesheet/url() hrefs
 *   rootUrl     – site root directory URL for index.html/runtime/MediaPipe assets
 *   runtime     – pre-read runtime bundle source
 *   readRuntime – async (url) => source (alternative to fetching the bundle)
 *   assets      – pre-loaded { wasmLoader, wasmBinary, model } bypassing the MediaPipe fetches
 *   now         – Date/number/ISO string used for default createdAt (tests)
 *   onProgress  – ({ percent, stage, message }) => void
 */
export async function packGiftHtml(payload, options = {}) {
  const onProgress = options.onProgress;
  const now = resolveNow(options.now);
  // Validate before doing any network work: bad payloads fail fast with a useful message.
  const normalized = sanitizeGiftPayload(payload, { now });
  const urls = resolvePackUrls(options);
  const fetchImpl = options.fetchImpl || (typeof globalThis.fetch === "function" ? (url) => globalThis.fetch(url) : null);
  const cache = new Map();
  const load = (url) => loadResource(url, fetchImpl, cache);

  reportProgress(onProgress, 4, "template", "正在读取页面模板…");
  let rawTemplate;
  if (options.template !== undefined) {
    if (typeof options.template !== "string" || !options.template.trim()) fail("options.template must be a non-empty HTML string.", "GIFT_TEMPLATE_INVALID");
    rawTemplate = options.template;
  } else {
    rawTemplate = new TextDecoder().decode((await load(urls.templateUrl)).bytes);
  }

  reportProgress(onProgress, 12, "styles", "正在内联样式与字体…");
  const templateResult = await buildGiftTemplate(rawTemplate, { templateUrl: urls.templateUrl, rootUrl: urls.rootUrl, fetchImpl, cache });
  reportProgress(onProgress, 30, "styles", "正在准备离线运行时…");

  let runtimeText;
  if (typeof options.readRuntime === "function") {
    runtimeText = asSourceText(await options.readRuntime(urls.runtimeUrl), "Runtime bundle");
  } else if (options.runtime !== undefined) {
    runtimeText = asSourceText(options.runtime, "options.runtime");
  } else {
    runtimeText = new TextDecoder().decode((await load(urls.runtimeUrl)).bytes);
  }
  if (!runtimeText.trim()) fail("The gift runtime bundle is empty. Run node scripts/build-gift-runtime.mjs.", "GIFT_RUNTIME_MISSING");
  if (!runtimeText.includes("__STARLIT_GIFT_BOOT__") || !runtimeText.includes(GIFT_DATA_SCRIPT_ID)) {
    fail("The gift runtime bundle is missing or stale. Run: node scripts/build-gift-runtime.mjs", "GIFT_RUNTIME_INVALID");
  }
  reportProgress(onProgress, 38, "runtime", "正在封装手势模型…");

  let rawMedia;
  if (options.assets !== undefined) {
    rawMedia = options.assets;
  } else {
    const [loaderRes, wasmRes, modelRes] = await Promise.all([load(urls.wasmLoaderUrl), load(urls.wasmBinaryUrl), load(urls.modelUrl)]);
    rawMedia = {
      wasmLoader: new TextDecoder().decode(loaderRes.bytes),
      wasmBinary: wasmRes.bytes,
      model: modelRes.bytes,
    };
    reportProgress(onProgress, 78, "assets", "正在封装手势模型…");
  }
  const media = normalizeGiftMedia(rawMedia);
  reportProgress(onProgress, 90, "compose", "正在生成离线 HTML…");

  const result = composeGiftHtml(normalized, { template: templateResult.template, runtime: runtimeText, media }, { filename: options.filename, now });
  // Merge the template/style/font report into the final size report.
  Object.assign(result.report, {
    template: {
      rawBytes: templateResult.report.templateBytes,
      inlinedBytes: templateResult.report.inlinedBytes,
      styleCount: templateResult.report.styles.length,
    },
    styles: templateResult.report.styles,
    fonts: templateResult.report.fonts,
    embeddedUrls: templateResult.report.embeddedUrls,
    css: templateResult.report.css,
    fontsSummary: templateResult.report.fontsSummary,
  });
  reportProgress(onProgress, 100, "done", "礼物页已封装完成", { bytes: result.bytes, photoCount: result.photoCount });
  return result;
}

function triggerBrowserDownload(blob, filename) {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  (document.body || document.documentElement).append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch (err) { /* already gone */ } }, 4000);
  return true;
}

/**
 * packGiftHtml + trigger a browser download. Call as downloadGiftHtml(payload, onProgress)
 * or downloadGiftHtml(payload, { onProgress, download: false, filename, ...packOptions }).
 * The returned object is the same as packGiftHtml's (including blob + filename, so callers
 * can use their own downloadBlob instead by passing download:false or calling packGiftHtml).
 */
export async function downloadGiftHtml(payload, onProgressOrOptions, maybeOptions) {
  let options;
  if (typeof onProgressOrOptions === "function") options = { ...(maybeOptions || {}), onProgress: onProgressOrOptions };
  else options = { ...(onProgressOrOptions || {}) };
  const result = await packGiftHtml(payload, options);
  if (options.download !== false) triggerBrowserDownload(result.blob, result.filename);
  return result;
}

export async function exportGiftHtml(payload, options = {}) {
  return downloadGiftHtml(payload, options);
}
