// tests/gift-export.test.mjs — run with: node --test tests/gift-export.test.mjs
//
// Pure Node (no browser, no server). Covers payload sanitizing, XSS-safe serialization,
// data-URL / base64 whitelists, template + CSS/font inlining, the real repository pack
// (with an in-memory same-origin fetch), the esbuild runtime build, Music gift hooks and
// the HandTracker embedded-runtime hook.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, unlink, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  GIFT_SCHEMA, GIFT_APP_VERSION, GIFT_RUNTIME_FILE, GIFT_DATA_SCRIPT_ID, GIFT_ASSETS_SCRIPT_ID,
  GIFT_RUNTIME_SCRIPT_ID, GIFT_HTML_FILENAME, GIFT_HTML_FILENAME_EN, GIFT_LIMITS, GIFT_MEDIA_FILES,
  GiftExportError, bytesToBase64, base64ToBytes, buildGiftPayload, sanitizeGiftPayload,
  serializeJsonForHtml, escapeInlineScript, buildGiftTemplate, composeGiftHtml, packGiftHtml,
  downloadGiftHtml, exportGiftHtml, assertGiftHtmlSelfContained, defaultGiftFilename,
} from "../js/gift-export.js";
import { Music } from "../js/music.js";
import { HandTracker } from "../js/hands.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://gift.test/";
const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+X9hRQgAAAABJRU5ErkJggg==";
const TINY_AUDIO_B64 = Buffer.from("ID3-fake-song-bytes").toString("base64");
const MIME = { ".html": "text/html", ".css": "text/css", ".woff2": "font/woff2", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".task": "application/octet-stream", ".png": "image/png" };

function makeResponse(body = "", { status = 200, contentType = "application/octet-stream" } = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8");
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (String(name).toLowerCase() === "content-type" ? contentType : null) },
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    text: async () => buf.toString("utf8"),
  };
}

// In-memory same-origin fetch over the real project directory. A request to any other
// origin is an immediate test failure: the packer must never reach a CDN.
async function makeRepoFetch() {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const parsed = new URL(url);
    if (parsed.origin !== "https://gift.test") throw new Error(`Unexpected fetch origin: ${url}`);
    const rel = decodeURIComponent(parsed.pathname).replace(/^\/+/, "");
    const target = path.resolve(ROOT, rel);
    if (!target.startsWith(ROOT + path.sep)) return makeResponse("", { status: 404 });
    try {
      const buf = await readFile(target);
      return makeResponse(buf, { contentType: MIME[path.extname(rel).toLowerCase()] || "application/octet-stream" });
    } catch (err) {
      return makeResponse("", { status: 404 });
    }
  };
  fn.calls = calls;
  return fn;
}

function makeMapFetch(files) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const parsed = new URL(url);
    assert.equal(parsed.origin, "https://gift.test", `unexpected fetch origin for ${url}`);
    const rel = decodeURIComponent(parsed.pathname).replace(/^\/+/, "");
    if (!Object.hasOwn(files, rel)) return makeResponse("Not found", { status: 404, contentType: "text/plain" });
    const entry = files[rel];
    if (entry && typeof entry === "object" && !Buffer.isBuffer(entry)) {
      if (entry.throw) throw new Error(entry.throw);
      return makeResponse(entry.body ?? "", { status: entry.status ?? 200, contentType: entry.contentType ?? "application/octet-stream" });
    }
    return makeResponse(entry, { contentType: MIME[path.extname(rel).toLowerCase()] || "application/octet-stream" });
  };
  fn.calls = calls;
  return fn;
}

function basePayload(overrides = {}) {
  return {
    schema: GIFT_SCHEMA,
    appVersion: "1.8.1",
    createdAt: "2026-12-22T12:00:00.000Z",
    lang: "zh",
    copy: { title: "星愿来信", subtitle: "冬夜微光", recipient: "小星" },
    wishes: [{ id: "wish-1", text: "愿这一年的微光，都落在你身上。", createdAt: 1766400000000, demo: false }],
    photos: [{ id: "photo-1", caption: "雪夜", date: "2026.12.24", alt: "雪夜的小屋", demo: false, dataUrl: PNG_1PX }],
    stardustDrops: [{ id: "rose", y: 0.48 }],
    prefs: { quality: "auto", autoRotate: true, volume: 0.68, mode: "tree" },
    music: { mode: "synth" },
    ...overrides,
  };
}

const DUMMY_MEDIA = { wasmLoader: "/* fake MediaPipe loader */\nvar ModuleFactory;", wasmBinary: new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 9, 8, 7]), model: new Uint8Array([1, 2, 3, 4, 5]) };
const DUMMY_RUNTIME = '/*! stub __STARLIT_GIFT_BOOT__ starlit-gift-data */\nglobalThis.__STUB_GIFT_RUNTIME__ = true;';

function miniTemplate({ app = true, head = "", body = "" } = {}) {
  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '  <meta charset="UTF-8" />',
    "  <title>旧标题 Old</title>",
    '  <link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3C/svg%3E" />',
    '  <script type="importmap">{"imports":{"three":"./vendor/three/three.module.js"}}</script>',
    head,
    "</head>",
    "<body>",
    '  <svg aria-hidden="true"><symbol id="keep-inline-symbol" viewBox="0 0 24 24"><path d="M0 0h24v24z"/></symbol></svg>',
    '  <noscript><div class="noscript">请启用 JavaScript</div></noscript>',
    body,
    app ? '  <script type="module" src="js/app.js"></script>' : "",
    "</body>",
    "</html>",
  ].join("\n");
}

function extractJsonScript(html, id) {
  const re = new RegExp(`<script id="${id}" type="application/json">([\\s\\S]*?)<\\/script>`);
  const match = re.exec(html);
  assert.ok(match, `missing JSON script #${id}`);
  return match[1];
}

function extractRuntimeScript(html) {
  const re = new RegExp(`<script id="${GIFT_RUNTIME_SCRIPT_ID}" type="module">([\\s\\S]*?)<\\/script>`);
  const match = re.exec(html);
  assert.ok(match, "missing inline runtime script");
  return match[1];
}

function maskRawText(html) {
  return html
    .replace(/(<script\b[^>]*>)[\s\S]*?(<\/script\s*>)/gi, "$1$2")
    .replace(/(<style\b[^>]*>)[\s\S]*?(<\/style\s*>)/gi, "$1$2");
}

// --------------------------------------------------------------------------- surface & payload
test("export surface, constants and default filenames", () => {
  assert.equal(GIFT_SCHEMA, "starlit-gift/1");
  assert.equal(GIFT_APP_VERSION, "1.8.1");
  assert.equal(GIFT_RUNTIME_FILE, "js/gift-runtime.bundle.js");
  assert.equal(GIFT_DATA_SCRIPT_ID, "starlit-gift-data");
  assert.equal(GIFT_ASSETS_SCRIPT_ID, "starlit-gift-assets");
  assert.equal(GIFT_RUNTIME_SCRIPT_ID, "starlit-gift-runtime");
  assert.equal(defaultGiftFilename("zh"), GIFT_HTML_FILENAME);
  assert.equal(defaultGiftFilename("en"), GIFT_HTML_FILENAME_EN);
  assert.equal(GIFT_HTML_FILENAME, "星愿来信-回忆礼物.html");
  assert.equal(GIFT_LIMITS.photos, 16);
  for (const name of ["wasmLoader", "wasmBinary", "model"]) assert.ok(GIFT_MEDIA_FILES[name]);
  for (const fn of [bytesToBase64, base64ToBytes, buildGiftPayload, sanitizeGiftPayload, serializeJsonForHtml, buildGiftTemplate, composeGiftHtml, packGiftHtml, downloadGiftHtml, exportGiftHtml, assertGiftHtmlSelfContained]) {
    assert.equal(typeof fn, "function");
  }
});

test("sanitizeGiftPayload: normalizes, trims and strips controls without mutating input", () => {
  const input = basePayload({
    copy: { title: "  星愿来信  ", subtitle: " 冬夜\u0000微光 ", recipient: "\t小星\n" },
    wishes: [
      { id: "wish-1", text: "  愿你\u0000被星光包围\r\n永远开心  ", createdAt: 1, demo: true },
      { id: "wish-2", text: "   ", createdAt: 2, demo: false },
    ],
    music: { mode: "synth", dataBase64: "should-be-dropped", nested: { evil: true } },
    stardustDrops: [{ id: "rose", y: 2 }, { id: "silver", y: -1 }],
    prefs: { quality: "balanced", autoRotate: false, volume: 3, mode: "galaxy" },
  });
  const before = JSON.stringify(input);
  const clean = sanitizeGiftPayload(input, { now: "2026-12-23T00:00:00.000Z" });
  assert.equal(JSON.stringify(input), before, "input payload must not be mutated");
  assert.equal(clean.schema, GIFT_SCHEMA);
  assert.equal(clean.copy.title, "星愿来信");
  assert.equal(clean.copy.subtitle, "冬夜微光");
  assert.equal(clean.copy.recipient, "小星");
  assert.deepEqual(clean.wishes, [{ id: "wish-1", text: "愿你被星光包围\n永远开心", createdAt: 1, demo: true }]);
  assert.deepEqual(clean.stardustDrops, [{ id: "rose", y: 0.96 }, { id: "silver", y: 0.06 }]);
  assert.deepEqual(clean.prefs, { quality: "balanced", autoRotate: false, volume: 1, mode: "galaxy" });
  assert.deepEqual(clean.music, { mode: "synth" });
  assert.deepEqual(clean.photos, input.photos);
  assert.deepEqual(Object.keys(clean), ["schema", "appVersion", "createdAt", "lang", "copy", "wishes", "photos", "stardustDrops", "prefs", "music"]);
});

test("sanitizeGiftPayload: drops unknown keys, bounds IDs, applies defaults and deterministic timestamps", () => {
  const now = new Date("2026-01-02T03:04:05.000Z");
  const input = basePayload({
    createdAt: undefined,
    extra: { indexedDbPhotos: ["secret"], localStorage: "not embedded" },
    wishes: [
      { id: "wish 1/<bad>", text: "A", createdAt: "not-a-date" },
      { id: "same", text: "B", createdAt: "1766400000123" },
      { id: "same", text: "C", createdAt: new Date("2026-01-01T00:00:00Z") },
    ],
    photos: [
      { id: "../../escape", caption: "x", date: "d", alt: "", demo: true, dataUrl: PNG_1PX, blob: new Blob(["not carried"]) },
      { id: null, caption: "y", date: "d", alt: "alt", demo: true, dataUrl: PNG_1PX },
    ],
  });
  const clean = sanitizeGiftPayload(input, { now });
  assert.equal(clean.createdAt, now.toISOString());
  assert.equal(clean.music.mode, "synth");
  assert.ok(!("extra" in clean));
  assert.ok(!("blob" in clean.photos[0]));
  assert.match(clean.wishes[0].id, /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
  assert.notEqual(clean.wishes[1].id, clean.wishes[2].id, "duplicate wish ids are made unique");
  assert.equal(clean.wishes[1].id, "same");
  assert.equal(clean.wishes[2].id, "same-2");
  assert.equal(clean.wishes[0].createdAt, now.getTime());
  assert.equal(clean.wishes[1].createdAt, 1766400000123);
  assert.equal(clean.wishes[2].createdAt, Date.parse("2026-01-01T00:00:00Z"));
  assert.ok(!clean.photos[0].id.includes("/"), "photo id is URL/selector safe");
  assert.match(clean.photos[0].id, /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
  assert.equal(clean.photos[1].id, null);

  assert.throws(() => sanitizeGiftPayload(basePayload({ createdAt: "definitely-not-a-date" })), (err) => err instanceof GiftExportError);
  assert.throws(() => sanitizeGiftPayload(basePayload(), { now: "nope" }), (err) => err instanceof GiftExportError && err.code === "GIFT_INVALID_OPTIONS");

  const built = buildGiftPayload({ copy: { title: "仅标题" } }, { now });
  assert.equal(built.schema, GIFT_SCHEMA);
  assert.equal(built.appVersion, GIFT_APP_VERSION);
  assert.equal(built.createdAt, now.toISOString());
  assert.equal(built.lang, "zh");
  assert.equal(built.copy.title, "仅标题");
  assert.deepEqual(built.wishes, []);
  assert.deepEqual(built.photos, []);
  assert.deepEqual(built.prefs, { quality: "auto", autoRotate: true, volume: 0.68, mode: "tree" });
  assert.deepEqual(built.music, { mode: "synth" });
  assert.equal(buildGiftPayload({ schema: "something-else" }, { now }).schema, GIFT_SCHEMA);
  assert.equal(buildGiftPayload({}, { now }).copy.title, "星愿来信");
  assert.equal(buildGiftPayload({ lang: "en" }, { now }).copy.title, "Letters of Starlight");
});

test("sanitizeGiftPayload: rejects malformed payloads, oversized fields and unsupported enums", () => {
  assert.throws(() => sanitizeGiftPayload(null), (e) => e.code === "GIFT_PAYLOAD_INVALID");
  assert.throws(() => sanitizeGiftPayload([]), (e) => e.code === "GIFT_PAYLOAD_INVALID");
  assert.throws(() => sanitizeGiftPayload({ ...basePayload(), schema: "starlit-gift/2" }), (e) => e.code === "GIFT_SCHEMA_UNSUPPORTED");
  assert.throws(() => sanitizeGiftPayload(basePayload({ lang: "fr" })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ copy: { title: 42 } })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ copy: { title: "字".repeat(GIFT_LIMITS.title + 1) } })), (e) => e.code === "GIFT_TEXT_TOO_LONG");
  assert.throws(() => sanitizeGiftPayload(basePayload({ copy: "not-an-object" })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ wishes: "nope" })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ wishes: [{ text: 123 }] })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ wishes: [{ text: "x".repeat(GIFT_LIMITS.wishText + 1) }] })), (e) => e.code === "GIFT_TEXT_TOO_LONG");
  const tooManyWishes = Array.from({ length: GIFT_LIMITS.wishes + 1 }, (_, i) => ({ id: `w${i}`, text: "wish" }));
  assert.throws(() => sanitizeGiftPayload(basePayload({ wishes: tooManyWishes })), (e) => e.code === "GIFT_TOO_MANY_WISHES");
  assert.throws(() => sanitizeGiftPayload(basePayload({ photos: "nope" })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  const tooManyPhotos = Array.from({ length: GIFT_LIMITS.photos + 1 }, (_, i) => ({ id: `p${i}`, dataUrl: PNG_1PX }));
  assert.throws(() => sanitizeGiftPayload(basePayload({ photos: tooManyPhotos })), (e) => e.code === "GIFT_TOO_MANY_PHOTOS");
  assert.doesNotThrow(() => sanitizeGiftPayload(basePayload({ photos: tooManyPhotos.slice(0, GIFT_LIMITS.photos) })), "16 photos is the allowed maximum");
  assert.throws(() => sanitizeGiftPayload(basePayload({ stardustDrops: Array.from({ length: 9 }, () => ({ id: "rose", y: 0.5 })) })), (e) => e.code === "GIFT_TOO_MANY_STARDUST");
  assert.throws(() => sanitizeGiftPayload(basePayload({ stardustDrops: [{ id: "neon", y: 0.5 }] })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ stardustDrops: [{ id: "rose", y: "0.5" }] })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ stardustDrops: [{ id: "rose", y: Number.NaN }] })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ prefs: { quality: "ultra" } })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ prefs: { autoRotate: "yes" } })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ prefs: { volume: "0.5" } })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ prefs: { volume: Number.POSITIVE_INFINITY } })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ prefs: { mode: "forest" } })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
  assert.throws(() => sanitizeGiftPayload(basePayload({ appVersion: "1.8.1\"><script>" })), (e) => e.code === "GIFT_INVALID_PAYLOAD");
});

test("sanitizeGiftPayload: photo data URLs are restricted to base64 JPEG/PNG/WebP bitmaps", () => {
  for (const [mime, raw] of [["jpeg", "/9j/4AAQ"], ["png", "iVBORw0KGgo="], ["webp", "UklGRg=="]]) {
    const clean = sanitizeGiftPayload(basePayload({ photos: [{ id: "p", dataUrl: `data:image/${mime};base64,${raw}` }] }));
    assert.equal(clean.photos[0].dataUrl, `data:image/${mime};base64,${raw}`);
  }
  const upper = sanitizeGiftPayload(basePayload({ photos: [{ id: "p", dataUrl: `DATA:IMAGE/PNG;BASE64,${"iVBORw0KGgo="}` }] }));
  assert.equal(upper.photos[0].dataUrl, `data:image/png;base64,iVBORw0KGgo=`);
  const invalid = [
    "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+",
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
    "data:image/png;base64,%%%%",
    "data:image/png;base64,abc",
    "data:image/png;charset=utf-8;base64,AAAA",
    "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
    "https://example.com/photo.jpg",
    "http://localhost/photo.jpg",
    "blob:https://example.com/123",
    "javascript:alert(1)",
    "",
    null,
    123,
  ];
  for (const dataUrl of invalid) {
    assert.throws(
      () => sanitizeGiftPayload(basePayload({ photos: [{ id: "p", dataUrl }] })),
      (e) => e instanceof GiftExportError && ["GIFT_IMAGE_INVALID", "GIFT_IMAGE_TYPE", "GIFT_BASE64_INVALID"].includes(e.code),
      `expected rejection for ${String(dataUrl).slice(0, 60)}`,
    );
  }
  // DOM-style canvas output is accepted (base64 PNG/JPEG with no extra parameters).
  const clean = sanitizeGiftPayload(basePayload({ photos: [{ id: "p", dataUrl: PNG_1PX }] }));
  assert.equal(clean.photos[0].dataUrl, PNG_1PX);
});

test("sanitizeGiftPayload: music base64, MIME, name and decoded size limits", () => {
  const raw = base64ToBytes(TINY_AUDIO_B64);
  const file = { mode: "file", name: "我们的歌", mime: "Audio/MPEG; codecs=mp3", dataBase64: ` ${TINY_AUDIO_B64} \n`, extra: "dropped" };
  const clean = sanitizeGiftPayload(basePayload({ music: file }));
  assert.deepEqual(clean.music, { mode: "file", name: "我们的歌", mime: "audio/mpeg", dataBase64: TINY_AUDIO_B64 });
  assert.deepEqual(base64ToBytes(clean.music.dataBase64), raw);

  const fromDataUrl = sanitizeGiftPayload(basePayload({ music: { mode: "file", name: "song", dataBase64: `data:audio/ogg;base64,${TINY_AUDIO_B64}` } }));
  assert.deepEqual(fromDataUrl.music, { mode: "file", name: "song", mime: "audio/ogg", dataBase64: TINY_AUDIO_B64 });
  const fromExt = sanitizeGiftPayload(basePayload({ music: { mode: "file", name: "track.wav", dataBase64: TINY_AUDIO_B64 } }));
  assert.equal(fromExt.music.mime, "audio/wav");
  const fallback = sanitizeGiftPayload(basePayload({ music: { mode: "file", dataBase64: TINY_AUDIO_B64 } }));
  assert.equal(fallback.music.name, "music");
  assert.equal(fallback.music.mime, "audio/mpeg");

  const invalid = [
    { mode: "radio" },
    { mode: "file" },
    { mode: "file", dataBase64: "!!!!" },
    { mode: "file", dataBase64: "A" },
    { mode: "file", dataBase64: TINY_AUDIO_B64, mime: "text/html" },
    { mode: "file", dataBase64: TINY_AUDIO_B64, mime: "application/javascript" },
    { mode: "file", dataBase64: TINY_AUDIO_B64, mime: "audio/mpeg\nX-Evil: 1" },
    { mode: "file", dataBase64: TINY_AUDIO_B64, name: "x".repeat(GIFT_LIMITS.musicName + 1) },
    { mode: "file", dataBase64: TINY_AUDIO_B64, name: 42 },
  ];
  for (const music of invalid) {
    assert.throws(() => sanitizeGiftPayload(basePayload({ music })), (e) => e instanceof GiftExportError, JSON.stringify(music).slice(0, 120));
  }
  const oversize = "A".repeat(Math.ceil((GIFT_LIMITS.musicDecodedBytes + 1) / 3) * 4);
  assert.throws(
    () => sanitizeGiftPayload(basePayload({ music: { mode: "file", mime: "audio/mpeg", dataBase64: oversize } })),
    (e) => e.code === "GIFT_MUSIC_TOO_LARGE",
  );
  assert.throws(() => sanitizeGiftPayload(basePayload({ music: "file" })), (e) => e instanceof GiftExportError);
  assert.equal(sanitizeGiftPayload(basePayload({ music: undefined })).music.mode, "synth");
});

// --------------------------------------------------------------------------- escaping & bytes
test("serializeJsonForHtml escapes HTML-significant characters and JS line separators", () => {
  const nasty = {
    title: "</script><script>alert('xss')</script><!-- --> & <b>",
    wish: "line\u2028separator\u2029paragraph",
    nested: ["</SCRIPT >", "&amp;", "]]>"],
  };
  const json = serializeJsonForHtml(nasty);
  assert.ok(!/[<>&\u2028\u2029]/.test(json), "raw < > & U+2028 U+2029 must not appear");
  assert.ok(!/<\/script|<!--/i.test(json));
  assert.deepEqual(JSON.parse(json), nasty);
  assert.equal(serializeJsonForHtml({ a: "1" }), '{"a":"1"}');
  assert.throws(() => serializeJsonForHtml(undefined), (e) => e.code === "GIFT_JSON_INVALID");
});

test("escapeInlineScript neutralizes </script and <!-- but preserves JavaScript string values", () => {
  const source = 'const a = "</script><script>bad()</script><!--"; const b = "</SCRIPT>"; const c = 1 < 2;';
  const escaped = escapeInlineScript(source);
  assert.ok(!/<\/script/i.test(escaped));
  assert.ok(!escaped.includes("<!--"));
  assert.ok(escaped.includes("1 < 2"), "ordinary less-than comparisons are untouched");
  const result = new Function(`${escaped}; return { a, b, c };`)();
  assert.equal(result.a, "</script><script>bad()</script><!--");
  assert.equal(result.b, "</SCRIPT>");
  assert.equal(result.c, true);
});

test("base64 helpers round-trip bytes and reject malformed input", () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  assert.equal(bytesToBase64(new Uint8Array([104, 105])), "aGk=");
  assert.deepEqual(base64ToBytes("aGk="), new Uint8Array([104, 105]));
  assert.deepEqual(base64ToBytes(bytesToBase64(all)), all);
  assert.deepEqual(base64ToBytes(bytesToBase64(new Uint8Array())), new Uint8Array());
  assert.equal(base64ToBytes(` ${TINY_AUDIO_B64}\n`).length, base64DecodedLengthForTest(TINY_AUDIO_B64));
  for (const bad of ["aGk", "a$==", "A", "=====", "====", null, 42, "AAAA=", "AA=A"]) {
    assert.throws(() => base64ToBytes(bad), (e) => e instanceof GiftExportError && e.code === "GIFT_BASE64_INVALID", String(bad));
  }
  assert.throws(() => bytesToBase64("not bytes"), (e) => e.code === "GIFT_BASE64_INVALID");
});

function base64DecodedLengthForTest(b64) {
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return (b64.length / 4) * 3 - pad;
}

// --------------------------------------------------------------------------- template inlining
test("buildGiftTemplate inlines stylesheets, recursive url() assets and fonts into data URLs", async () => {
  const fontA = Buffer.from("wOF2-A-font-bytes");
  const fontB = Buffer.from("wOF2-B-font-bytes");
  const bg = Buffer.from([137, 80, 78, 71, 1, 2, 3, 4]);
  const cssA = [
    '@font-face { font-family: "Gift Serif"; src: url("my font.woff2") format("woff2"); }',
    "@font-face { font-family: 'Gift Serif'; font-weight: 600; src: url('again.woff2'); }",
    ".x { background: url(data:image/svg+xml,%3Csvg%3E%3C/svg%3E); }",
    '.hero { background-image: url("https://gift.test/img/hero.png"); }',
    "/* </style><script>alert('not-a-style-close')</script> */",
  ].join("\n");
  const files = {
    "fonts/test.css": { body: cssA, contentType: "text/css" },
    "fonts/my font.woff2": { body: fontA, contentType: "font/woff2" },
    "fonts/again.woff2": { body: fontB, contentType: "font/woff2" },
    "img/hero.png": { body: bg, contentType: "image/png" },
    "css/extra.css": { body: ".extra { color: white; }", contentType: "text/css" },
  };
  const fetchImpl = makeMapFetch(files);
  const template = [
    "<!DOCTYPE html><html><head>",
    '<link href="fonts/test.css" rel="stylesheet" />',
    '<link rel="stylesheet" href="./css/extra.css">',
    '<link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3C/svg%3E" />',
    '<script type="importmap">{"imports":{"three":"./vendor/three/three.module.js"}}</script>',
    '</head><body><script type="module" src="js/app.js"></script></body></html>',
  ].join("\n");
  const result = await buildGiftTemplate(template, { templateUrl: `${ORIGIN}index.html`, fetchImpl });
  const html = result.template;

  assert.ok(!/<link\b[^>]*\brel=["']?stylesheet/i.test(html));
  assert.equal((html.match(/<style\b/g) || []).length, 2);
  assert.ok(html.includes("<style data-gift-source=\"fonts/test.css\">"));
  assert.ok(html.includes('data:font/woff2;base64,' + bytesToBase64(fontA)));
  assert.ok(html.includes('data:font/woff2;base64,' + bytesToBase64(fontB)));
  assert.ok(html.includes('data:image/png;base64,' + bytesToBase64(bg)));
  assert.ok(html.includes("url(data:image/svg+xml,%3Csvg%3E%3C/svg%3E)"), "existing data: URLs are kept verbatim");
  assert.ok(html.includes("<\\/style><script>alert('not-a-style-close')</script>"), "CSS </style sequence is neutralized");
  assert.ok(!html.includes("</style><script>alert('not-a-style-close')</script>"), "CSS cannot close the style element early");
  assert.ok(html.includes('<link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3C/svg%3E" />'), "favicon data URL preserved");
  assert.ok(html.includes('<script type="importmap">'), "importmap is left for composeGiftHtml");
  assert.ok(html.includes('<script type="module" src="js/app.js"></script>'), "app entry is left for composeGiftHtml");
  assert.deepEqual(fetchImpl.calls, [
    `${ORIGIN}fonts/test.css`, `${ORIGIN}fonts/my%20font.woff2`, `${ORIGIN}fonts/again.woff2`, `${ORIGIN}img/hero.png`, `${ORIGIN}css/extra.css`,
  ]);
  assert.deepEqual(result.report.styles.map((s) => s.href), ["fonts/test.css", "./css/extra.css"]);
  assert.equal(result.report.styles[0].rawBytes, Buffer.byteLength(cssA));
  assert.equal(result.report.styles[1].rawBytes, Buffer.byteLength(".extra { color: white; }"));
  assert.deepEqual(result.report.fonts.map((f) => f.mime), ["font/woff2", "font/woff2"]);
  assert.equal(result.report.fontsSummary.count, 2);
  assert.equal(result.report.fontsSummary.rawBytes, fontA.length + fontB.length);
  assert.equal(result.report.embeddedUrls.length, 3, "two fonts + one png were fetched and embedded");
  assert.equal(result.report.css.rawBytes, Buffer.byteLength(cssA) + Buffer.byteLength(".extra { color: white; }"));
});

test("buildGiftTemplate deduplicates repeated url() assets and reports a single font", async () => {
  const font = Buffer.from("font-once");
  const files = {
    "fonts/a.css": { body: "@font-face{src:url(f.woff2)} .b{background:url('f.woff2')} .c{src:url( \"f.woff2\" )}", contentType: "text/css" },
    "fonts/f.woff2": { body: font, contentType: "font/woff2" },
  };
  const fetchImpl = makeMapFetch(files);
  const result = await buildGiftTemplate('<html><head><link rel="stylesheet" href="fonts/a.css"></head><body><script type="module" src="js/app.js"></script></body></html>', { templateUrl: `${ORIGIN}index.html`, fetchImpl });
  assert.equal(fetchImpl.calls.filter((u) => u.endsWith("fonts/f.woff2")).length, 1);
  assert.equal(result.report.fonts.length, 1);
  assert.equal(result.report.fontsSummary.rawBytes, font.length);
  const encoded = "data:font/woff2;base64," + bytesToBase64(font);
  assert.equal(result.template.split(encoded).length - 1, 3, "all three url() uses point at the inlined font");
});

test("buildGiftTemplate rejects @import, remote-invalid protocols, missing/failed fetches with GiftExportError", async () => {
  const template = '<html><head><link rel="stylesheet" href="css/a.css"></head><body><script type="module" src="js/app.js"></script></body></html>';
  const run = (files, opts = {}) => buildGiftTemplate(template, { templateUrl: `${ORIGIN}index.html`, fetchImpl: makeMapFetch(files), ...opts });
  await assert.rejects(run({ "css/a.css": { body: "  @import url('other.css'); .a{color:red}", contentType: "text/css" } }), (e) => e.code === "GIFT_CSS_IMPORT_UNSUPPORTED");
  await assert.rejects(run({ "css/a.css": { body: ".a{background:url(file:///etc/passwd)}", contentType: "text/css" } }), (e) => e.code === "GIFT_CSS_URL_INVALID");
  await assert.rejects(run({ "css/a.css": { body: ".a{background:url('ftp://example.com/x.png')}", contentType: "text/css" } }), (e) => e.code === "GIFT_CSS_URL_INVALID");
  await assert.rejects(run({}), (e) => e.code === "GIFT_FETCH_FAILED");
  await assert.rejects(run({ "css/a.css": { throw: "network down" } }), (e) => e.code === "GIFT_FETCH_FAILED" && /network down/.test(e.message));
  await assert.rejects(run({ "css/a.css": { status: 404, body: "missing" } }), (e) => e.code === "GIFT_FETCH_FAILED" && /404/.test(e.message));
  // A failed asset referenced from CSS also fails rather than leaving an external URL.
  await assert.rejects(run({ "css/a.css": { body: ".a{background:url(missing.png)}", contentType: "text/css" } }), (e) => e.code === "GIFT_FETCH_FAILED");
  // A comment containing @import does not trip the guard.
  const ok = await run({ "css/a.css": { body: "/* no @import here */ .a { background: url(data:image/png;base64,AAAA); }", contentType: "text/css" } });
  assert.ok(ok.template.includes("no @import here"));
  await assert.rejects(buildGiftTemplate("", { fetchImpl: makeMapFetch({}) }), (e) => e.code === "GIFT_TEMPLATE_INVALID");
});

// --------------------------------------------------------------------------- compose
test("composeGiftHtml: single self-contained HTML, safe payload/runtime escaping and complete report", () => {
  const evilTitle = '给</title><script>alert("title")</script> & 你的';
  const evilWish = '愿你 </script><img src=x onerror=alert(2)> 平安\n下一行 & <b>';
  const payload = basePayload({
    copy: { title: evilTitle, subtitle: "副标题 </script>", recipient: "小星" },
    wishes: [{ id: "w1", text: evilWish, createdAt: 1, demo: false }],
    music: { mode: "file", name: "我们的歌.mp3", mime: "audio/mpeg", dataBase64: TINY_AUDIO_B64 },
  });
  const runtimeSource = '/*! __STARLIT_GIFT_BOOT__ starlit-gift-data */\nconst injected = "</script><script>bad()</script><!--";\nglobalThis.__stub = injected;';
  const loader = '/* loader */ var x = "</script><!--"; var ok = a && b;';
  const now = "2026-12-23T00:00:00.000Z";
  const result = composeGiftHtml(payload, { template: miniTemplate(), runtime: runtimeSource, media: { ...DUMMY_MEDIA, wasmLoader: loader } }, { now });

  assert.equal(result.filename, GIFT_HTML_FILENAME);
  assert.equal(result.photoCount, 1);
  assert.equal(result.wishCount, 1);
  assert.equal(result.musicMode, "file");
  assert.equal(result.musicBytes, base64DecodedLengthForTest(TINY_AUDIO_B64));
  assert.equal(result.bytes, Buffer.byteLength(result.html, "utf8"));
  assert.ok(result.blob instanceof Blob);
  assert.equal(result.blob.size, result.bytes);
  assert.match(result.blob.type, /^text\/html/);
  const html = result.html;

  assert.ok(html.startsWith("<!DOCTYPE html>"));
  assert.ok(html.includes('<html lang="zh-CN">'));
  assert.ok(html.includes('<meta name="starlit-gift" content="1.8.1" />'));
  assert.ok(html.includes("<title>给&lt;/title&gt;&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt; &amp; 你的</title>"));
  assert.ok(!html.includes("<title>旧标题 Old</title>"));
  assert.ok(html.includes("keep-inline-symbol"), "inline SVG is preserved");
  assert.ok(html.includes("请启用 JavaScript"), "noscript is preserved");
  assert.ok(html.includes('rel="icon" href="data:image/svg+xml,%3Csvg%3E%3C/svg%3E"'), "favicon is preserved");
  const markup = maskRawText(html);
  assert.equal((markup.match(/<script\b/gi) || []).length, 3);
  assert.equal((html.match(/<\/script>/g) || []).length, 3, "only the three real closing script tags exist");
  assert.ok(!markup.includes("importmap"));
  assert.ok(!markup.includes("js/app.js"));
  assert.ok(markup.indexOf(`id="${GIFT_DATA_SCRIPT_ID}"`) < markup.indexOf(`id="${GIFT_ASSETS_SCRIPT_ID}"`));
  assert.ok(markup.indexOf(`id="${GIFT_ASSETS_SCRIPT_ID}"`) < markup.indexOf(`id="${GIFT_RUNTIME_SCRIPT_ID}"`));
  assert.equal(assertGiftHtmlSelfContained(html), true);

  const dataJson = extractJsonScript(html, GIFT_DATA_SCRIPT_ID);
  assert.ok(!/[<>&\u2028\u2029]/.test(dataJson));
  const parsedData = JSON.parse(dataJson);
  assert.equal(parsedData.copy.title, evilTitle);
  assert.equal(parsedData.wishes[0].text, evilWish);
  assert.equal(parsedData.photos[0].dataUrl, PNG_1PX);
  assert.deepEqual(parsedData.music, { mode: "file", name: "我们的歌.mp3", mime: "audio/mpeg", dataBase64: TINY_AUDIO_B64 });
  assert.deepEqual(parsedData, sanitizeGiftPayload(payload, { now }));

  const assetsJson = extractJsonScript(html, GIFT_ASSETS_SCRIPT_ID);
  assert.ok(!/[<>&]/.test(assetsJson));
  const assets = JSON.parse(assetsJson);
  assert.equal(assets.version, 1);
  assert.equal(assets.wasmLoader, loader);
  assert.equal(assets.wasmBinary, bytesToBase64(DUMMY_MEDIA.wasmBinary));
  assert.equal(assets.model, bytesToBase64(DUMMY_MEDIA.model));
  assert.deepEqual(assets.bytes, { wasmLoader: Buffer.byteLength(loader), wasmBinary: DUMMY_MEDIA.wasmBinary.length, model: DUMMY_MEDIA.model.length });

  const runtimeInner = extractRuntimeScript(html);
  assert.ok(!/<\/script/i.test(runtimeInner));
  assert.ok(!runtimeInner.includes("<!--"));
  assert.equal(new Function(`${runtimeInner}; return globalThis.__stub;`)(), '</script><script>bad()</script><!--');
  delete globalThis.__stub;

  assert.equal(result.report.runtimeBytes, Buffer.byteLength(runtimeSource));
  assert.equal(result.report.media.wasmLoader.bytes, Buffer.byteLength(loader));
  assert.equal(result.report.media.wasmLoader.path, GIFT_MEDIA_FILES.wasmLoader);
  assert.equal(result.report.media.wasmBinary.bytes, DUMMY_MEDIA.wasmBinary.length);
  assert.equal(result.report.media.wasmBinary.encodedBytes, bytesToBase64(DUMMY_MEDIA.wasmBinary).length);
  assert.equal(result.report.media.model.encodedBytes, bytesToBase64(DUMMY_MEDIA.model).length);
  assert.deepEqual(result.report.photos, { count: 1, decodedBytes: 70, dataUrlBytes: Buffer.byteLength(PNG_1PX) });
  assert.equal(result.report.music.mode, "file");
  assert.equal(result.report.music.base64Chars, TINY_AUDIO_B64.length);
  assert.equal(result.report.music.decodedBytes, base64DecodedLengthForTest(TINY_AUDIO_B64));
  assert.equal(result.report.wishes, 1);
  assert.equal(result.report.totalBytes, result.bytes);
  assert.equal(result.report.dataScriptBytes, Buffer.byteLength(dataJson));
  assert.equal(result.report.assetsScriptBytes, Buffer.byteLength(assetsJson));
  assert.ok(result.report.items.some((i) => i.key === "model" && i.rawBytes === DUMMY_MEDIA.model.length));
});

test("composeGiftHtml: English defaults, filename safety, empty collections and preserved inline scripts", () => {
  const payload = basePayload({
    lang: "en", copy: { title: "For You", subtitle: "", recipient: "A" }, wishes: [], photos: [], stardustDrops: [], music: { mode: "synth" },
  });
  const defaultName = composeGiftHtml(payload, { template: miniTemplate({ body: "<script>window.__classic = 1;</script>" }), runtime: DUMMY_RUNTIME, media: DUMMY_MEDIA });
  assert.equal(defaultName.filename, GIFT_HTML_FILENAME_EN);
  assert.ok(defaultName.html.includes('<html lang="en">'));
  assert.ok(defaultName.html.includes("<title>For You</title>"));
  assert.ok(defaultName.html.includes("<script>window.__classic = 1;</script>"), "non-module inline scripts in the template stay");
  assert.equal((maskRawText(defaultName.html).match(/<script\b/gi) || []).length, 4);
  assert.equal(defaultName.photoCount, 0);
  assert.equal(defaultName.wishCount, 0);
  assert.equal(defaultName.musicMode, "synth");
  assert.equal(defaultName.musicBytes, 0);
  assert.deepEqual(defaultName.report.music, { mode: "synth", decodedBytes: 0, base64Chars: 0 });

  const sanitized = composeGiftHtml(basePayload(), { template: miniTemplate({ head: '<!-- keep -->', body: "" }).replace('src="js/app.js"', 'src="./js/app.js?v=1#x"'), runtime: DUMMY_RUNTIME, media: DUMMY_MEDIA }, { filename: "folder/..\\gift:for?you" });
  assert.equal(sanitized.filename, "folder-..-gift-for-you.html");
  for (const ch of ["/", "\\", ":", "?", '"', "<", ">"]) assert.ok(!sanitized.filename.includes(ch));
  const named = composeGiftHtml(basePayload(), { template: miniTemplate(), runtime: DUMMY_RUNTIME, media: DUMMY_MEDIA }, { filename: "my-gift" });
  assert.equal(named.filename, "my-gift.html");
  const already = composeGiftHtml(basePayload(), { template: miniTemplate(), runtime: DUMMY_RUNTIME, media: DUMMY_MEDIA }, { filename: "Already.HTML" });
  assert.equal(already.filename, "Already.HTML");
  const blank = composeGiftHtml(basePayload(), { template: miniTemplate(), runtime: DUMMY_RUNTIME, media: DUMMY_MEDIA }, { filename: "   " });
  assert.equal(blank.filename, GIFT_HTML_FILENAME);
});

test("composeGiftHtml rejects non-self-contained or structurally unsupported templates and invalid packs", () => {
  const pack = (template, extra = {}) => ({ template, runtime: DUMMY_RUNTIME, media: DUMMY_MEDIA, ...extra });
  assert.throws(() => composeGiftHtml(basePayload(), null), (e) => e.code === "GIFT_PACK_INVALID");
  assert.throws(() => composeGiftHtml(basePayload(), pack("")), (e) => e.code === "GIFT_TEMPLATE_INVALID");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate({ app: false }))), (e) => e.code === "GIFT_TEMPLATE_NO_ENTRY");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate({ head: '<link rel="stylesheet" href="css/style.css">' }))), (e) => e.code === "GIFT_NOT_SELF_CONTAINED");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate({ head: "<style>.a{background:url(https://cdn.example/x.png)}</style>" }))), (e) => e.code === "GIFT_NOT_SELF_CONTAINED");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate({ head: '<style>@import url("x.css");</style>' }))), (e) => e.code === "GIFT_NOT_SELF_CONTAINED");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate({ head: '<link rel="preload" href="font.woff2" as="font">' }))), (e) => e.code === "GIFT_NOT_SELF_CONTAINED");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate({ body: '<script src="https://cdn.example/x.js"></script>' }))), (e) => e.code === "GIFT_TEMPLATE_SCRIPT");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate({ body: '<script type="module" src="js/other.js"></script>' }))), (e) => e.code === "GIFT_TEMPLATE_SCRIPT");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate({ body: '<script type="module" src="js/app.js"></script>' }))), (e) => e.code === "GIFT_TEMPLATE_SCRIPT");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate(), { runtime: "" })), (e) => e.code === "GIFT_RUNTIME_MISSING");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate(), { media: { ...DUMMY_MEDIA, wasmBinary: new Uint8Array([1, 2, 3]) } })), (e) => e.code === "GIFT_MEDIA_INVALID");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate(), { media: { ...DUMMY_MEDIA, model: new Uint8Array() } })), (e) => e.code === "GIFT_MEDIA_INVALID");
  assert.throws(() => composeGiftHtml(basePayload(), pack(miniTemplate(), { media: null })), (e) => e.code === "GIFT_MEDIA_MISSING");
});

test("assertGiftHtmlSelfContained catches external resources but ignores script source text", () => {
  assert.equal(assertGiftHtmlSelfContained('<html><head><style>.a{background:url(data:image/png;base64,AAAA)}</style></head><body><img src="data:image/png;base64,AAAA"><script>const s = "<script src=x>";</script></body></html>'), true);
  const bad = [
    '<html><head><script src="https://cdn.example/x.js"></script></head></html>',
    '<html><head><link rel="stylesheet" href="css/style.css"></head></html>',
    '<html><head><script type="importmap">{}</script></head></html>',
    '<html><head><link rel="preload" href="font.woff2" as="font"></head></html>',
    '<html><head><style>.a{background:url("https://cdn.example/x.png")}</style></head></html>',
    '<html><head><style>@import "x.css";</style></head></html>',
    '<html><body><img src="https://cdn.example/x.png"></body></html>',
    '<html><body><video src="//cdn.example/x.mp4"></video></body></html>',
  ];
  for (const html of bad) {
    assert.throws(() => assertGiftHtmlSelfContained(html), (e) => e.code === "GIFT_NOT_SELF_CONTAINED", html);
  }
});

// --------------------------------------------------------------------------- real pack + build
test("esbuild runtime bundle builds via scripts/build-gift-runtime.mjs, is deterministic and contains no external imports", async () => {
  const build = JSON.parse(execFileSync(process.execPath, ["scripts/build-gift-runtime.mjs", "--json"], { cwd: ROOT, encoding: "utf8", timeout: 120000 }));
  assert.equal(build.format, "esm");
  assert.equal(build.externalImports, 0);
  assert.equal(build.dynamicImports, 0);
  assert.equal(build.outfile, GIFT_RUNTIME_FILE);
  assert.ok(build.bytes > 1_000_000, `unexpectedly small runtime: ${build.bytes}`);
  const bundle = await readFile(path.join(ROOT, GIFT_RUNTIME_FILE), "utf8");
  assert.equal(Buffer.byteLength(bundle, "utf8"), build.bytes);
  assert.equal(createHash("sha256").update(bundle, "utf8").digest("hex"), build.sha256);
  assert.ok(bundle.includes("__STARLIT_GIFT_BOOT__"));
  assert.ok(bundle.includes("__STARLIT_GIFT_VISION__"));
  assert.ok(bundle.includes(GIFT_DATA_SCRIPT_ID));
  assert.ok(!bundle.includes("vision_bundle.mjs"), "hands.js legacy dynamic-import fallback is tree-shaken");
  assert.ok(!/\bimport\s*\(/.test(bundle), "no dynamic import survives in the runtime bundle");
  assert.ok(!/\bfrom\s*["']three/.test(bundle), "three is bundled, not left as a bare import");
  const check = JSON.parse(execFileSync(process.execPath, ["scripts/build-gift-runtime.mjs", "--check", "--json"], { cwd: ROOT, encoding: "utf8", timeout: 120000 }));
  assert.equal(check.upToDate, true);
  assert.equal(check.sha256, build.sha256);
});

test("packGiftHtml: real template/CSS/fonts/MediaPipe/runtime from the repo into one offline HTML", async () => {
  const fetchImpl = await makeRepoFetch();
  const now = "2026-12-23T00:00:00.000Z";
  const payload = basePayload({
    copy: { title: "给亲爱的你</title><script>alert(1)</script>", subtitle: "愿星光替我说晚安", recipient: "小星" },
    wishes: [
      { id: "wish-a", text: "愿你被星光温柔包围 </script><img src=x onerror=alert(2)>", createdAt: 1766400000000, demo: false },
      { id: null, text: "demo wish", createdAt: 1766400000001, demo: true },
    ],
    photos: [
      { id: "photo-a", caption: "雪夜小屋", date: "2026.12.24", alt: "雪夜里亮着暖窗的小屋", demo: false, dataUrl: PNG_1PX },
      { id: null, caption: "示例回忆", date: "2026.12.25", alt: "示例", demo: true, dataUrl: PNG_1PX },
    ],
    music: { mode: "file", name: "我们的歌", mime: "audio/mpeg", dataBase64: TINY_AUDIO_B64 },
  });
  const progress = [];
  const result = await packGiftHtml(payload, {
    rootUrl: ORIGIN,
    fetchImpl,
    now,
    onProgress: (event) => progress.push(event),
  });

  // Every fetch is same-origin and each URL is fetched once (styles/fonts/runtime/media cache).
  assert.ok(fetchImpl.calls.length >= 13);
  assert.ok(fetchImpl.calls.every((url) => url.startsWith(ORIGIN)));
  assert.equal(new Set(fetchImpl.calls).size, fetchImpl.calls.length, "no duplicate asset fetches");
  for (const required of [
    `${ORIGIN}index.html`, `${ORIGIN}fonts/fonts.css`, `${ORIGIN}css/style.css`, `${ORIGIN}css/ui.css`, `${ORIGIN}css/extras.css`,
    `${ORIGIN}fonts/GreatVibes-400.woff2`, `${ORIGIN}js/gift-runtime.bundle.js`,
    `${ORIGIN}${GIFT_MEDIA_FILES.wasmLoader}`, `${ORIGIN}${GIFT_MEDIA_FILES.wasmBinary}`, `${ORIGIN}${GIFT_MEDIA_FILES.model}`,
  ]) {
    assert.ok(fetchImpl.calls.includes(required), `expected fetch ${required}`);
  }

  const report = result.report;
  assert.equal(result.filename, GIFT_HTML_FILENAME);
  assert.equal(result.photoCount, 2);
  assert.equal(result.wishCount, 2);
  assert.equal(result.musicMode, "file");
  assert.equal(result.musicBytes, base64DecodedLengthForTest(TINY_AUDIO_B64));
  assert.equal(result.bytes, Buffer.byteLength(result.html, "utf8"));
  assert.equal(result.bytes, result.blob.size);
  assert.equal(report.totalBytes, result.bytes);
  assert.equal(report.schema, GIFT_SCHEMA);
  assert.equal(report.appVersion, "1.8.1");
  assert.equal(report.lang, "zh");
  assert.ok(result.bytes > 24_000_000, `packed HTML unexpectedly small: ${result.bytes}`);

  const runtimeSize = (await stat(path.join(ROOT, GIFT_RUNTIME_FILE))).size;
  const wasmLoaderSize = (await stat(path.join(ROOT, GIFT_MEDIA_FILES.wasmLoader))).size;
  const wasmSize = (await stat(path.join(ROOT, GIFT_MEDIA_FILES.wasmBinary))).size;
  const modelSize = (await stat(path.join(ROOT, GIFT_MEDIA_FILES.model))).size;
  assert.equal(report.runtimeBytes, runtimeSize);
  assert.equal(report.media.wasmLoader.bytes, wasmLoaderSize);
  assert.equal(report.media.wasmBinary.bytes, wasmSize);
  assert.equal(report.media.model.bytes, modelSize);
  assert.equal(report.media.wasmBinary.encodedBytes, Math.ceil(wasmSize / 3) * 4);
  assert.equal(report.media.model.encodedBytes, Math.ceil(modelSize / 3) * 4);

  const cssHrefs = ["fonts/fonts.css", "css/style.css", "css/ui.css", "css/extras.css"];
  for (const href of cssHrefs) assert.ok(report.styles.some((s) => s.href === href), `missing style report for ${href}`);
  assert.ok(report.styles.length >= cssHrefs.length);
  assert.ok(report.fonts.length >= 4);
  for (const font of ["CormorantGaramond-500i.woff2", "CormorantGaramond-500.woff2", "CormorantGaramond-600.woff2", "GreatVibes-400.woff2"]) {
    assert.ok(report.fonts.some((f) => f.url.endsWith(`/fonts/${font}`)), `missing embedded font ${font}`);
  }
  assert.equal(report.fontsSummary.count, report.fonts.length);
  assert.equal(report.fontsSummary.rawBytes, report.fonts.reduce((n, f) => n + f.rawBytes, 0));
  assert.equal(report.css.rawBytes, report.styles.reduce((n, s) => n + s.rawBytes, 0));
  assert.equal(report.css.inlineBytes, report.styles.reduce((n, s) => n + s.inlineBytes, 0));
  assert.equal(report.photos.count, 2);
  assert.equal(report.photos.dataUrlBytes, Buffer.byteLength(PNG_1PX) * 2);
  assert.equal(report.music.mode, "file");
  assert.equal(report.music.name, "我们的歌");
  assert.equal(report.music.mime, "audio/mpeg");
  assert.equal(report.music.base64Chars, TINY_AUDIO_B64.length);

  // Structure and self-containment of the real HTML.
  const html = result.html;
  assert.ok(html.startsWith("<!DOCTYPE html>"));
  assert.ok(html.includes('<meta name="starlit-gift" content="1.8.1" />'));
  assert.ok(html.includes('id="i-star4"'), "original inline SVG symbol set is preserved");
  assert.ok(html.includes("<noscript>"), "noscript fallback is preserved");
  assert.ok(html.includes('rel="icon" href="data:image/svg+xml,'), "data URL favicon is preserved");
  const markup = maskRawText(html);
  assert.ok(!/<script\b[^>]*\bsrc=/i.test(markup));
  assert.ok(!/<script\b[^>]*\btype\s*=\s*["']?importmap/i.test(markup));
  assert.ok(!/<link\b[^>]*\brel\s*=\s*["']?stylesheet/i.test(markup));
  assert.ok(!/<link\b[^>]*\brel\s*=\s*["']?(?:preload|modulepreload|prefetch|preconnect|dns-prefetch)/i.test(markup));
  assert.equal((markup.match(/<script\b/gi) || []).length, 3, "only data, assets and runtime scripts remain");
  assert.equal((html.match(/<\/script>/g) || []).length, 3, "no payload/runtime text closes a script early");
  assert.ok((markup.match(/<style\b/gi) || []).length >= report.styles.length);
  assert.ok(/<style data-gift-source="fonts\/fonts\.css">/.test(html));
  assert.ok(/<style data-gift-source="css\/style\.css">/.test(html));
  assert.equal(assertGiftHtmlSelfContained(html), true);

  // JSON data scripts round-trip and contain no active markup.
  const dataText = extractJsonScript(html, GIFT_DATA_SCRIPT_ID);
  assert.ok(!/[<>&\u2028\u2029]/.test(dataText));
  const data = JSON.parse(dataText);
  assert.deepEqual(data, sanitizeGiftPayload(payload, { now }));
  assert.equal(data.copy.title, "给亲爱的你</title><script>alert(1)</script>");
  assert.equal(data.wishes[0].text, "愿你被星光温柔包围 </script><img src=x onerror=alert(2)>");
  assert.ok(!html.includes("</title><script>alert(1)</script>"), "title payload cannot break out of <title>");
  assert.ok(!html.includes("<img src=x onerror=alert(2)>"), "wish payload never appears as raw HTML");
  const assetsText = extractJsonScript(html, GIFT_ASSETS_SCRIPT_ID);
  assert.ok(!/[<>&]/.test(assetsText));
  const assets = JSON.parse(assetsText);
  assert.equal(assets.bytes.wasmLoader, wasmLoaderSize);
  assert.equal(assets.bytes.wasmBinary, wasmSize);
  assert.equal(assets.bytes.model, modelSize);
  assert.equal(base64ToBytes(assets.wasmBinary).length, wasmSize);
  assert.equal(base64ToBytes(assets.model).length, modelSize);
  assert.ok(assets.wasmLoader.includes("ModuleFactory"));

  // The inlined runtime is syntactically valid ESM (top-level await allowed).
  const runtimeInner = extractRuntimeScript(html);
  assert.ok(!/<\/script/i.test(runtimeInner));
  assert.ok(!runtimeInner.includes("<!--"));
  const tmp = path.join(os.tmpdir(), `starlit-gift-runtime-check-${process.pid}.mjs`);
  await writeFile(tmp, runtimeInner, "utf8");
  try {
    execFileSync(process.execPath, ["--check", tmp], { stdio: "pipe", timeout: 60000 });
  } finally {
    await unlink(tmp).catch(() => {});
  }

  // Progress is monotonic and delivered as { percent, stage, message } objects.
  assert.ok(progress.length >= 6);
  for (const event of progress) {
    assert.equal(typeof event.percent, "number");
    assert.equal(typeof event.stage, "string");
    assert.equal(typeof event.message, "string");
    assert.ok(event.message.length > 0);
  }
  for (let i = 1; i < progress.length; i++) assert.ok(progress[i].percent >= progress[i - 1].percent, "progress must not go backwards");
  assert.equal(progress.at(-1).percent, 100);
  assert.equal(progress.at(-1).stage, "done");
});

test("packGiftHtml supports injected template/runtime/media, readRuntime and a throwing progress callback", async () => {
  const fetchCalls = [];
  const fetchImpl = async (url) => { fetchCalls.push(url); throw new Error("should not fetch when every input is injected"); };
  const runtime = '/*! __STARLIT_GIFT_BOOT__ starlit-gift-data */\nconst greeting = "injected";';
  const resultA = await packGiftHtml(basePayload({ photos: [], wishes: [], music: { mode: "synth" } }), {
    template: miniTemplate(), runtime, assets: DUMMY_MEDIA, fetchImpl, filename: "注入测试",
    onProgress: () => { throw new Error("progress UI exploded"); },
  });
  assert.equal(fetchCalls.length, 0);
  assert.equal(resultA.filename, "注入测试.html");
  assert.ok(resultA.html.includes('const greeting = "injected";'));
  assert.equal(resultA.photoCount, 0);
  assert.equal(resultA.report.template.styleCount, 0);
  assert.deepEqual(resultA.report.styles, []);
  assert.deepEqual(resultA.report.fonts, []);
  assert.equal(resultA.report.css.rawBytes, 0);

  let readUrl = null;
  const resultB = await packGiftHtml(basePayload({ photos: [], wishes: [] }), {
    template: miniTemplate(),
    readRuntime: async (url) => { readUrl = url; return Buffer.from(runtime, "utf8"); },
    assets: DUMMY_MEDIA,
    fetchImpl,
    rootUrl: ORIGIN,
  });
  assert.equal(readUrl, `${ORIGIN}js/gift-runtime.bundle.js`);
  assert.equal(fetchCalls.length, 0);
  assert.ok(resultB.html.includes('const greeting = "injected";'));
  assert.equal(resultB.report.runtimeBytes, Buffer.byteLength(runtime));

  // Runtime sanity check catches an unbuilt/wrong script before it reaches the browser.
  await assert.rejects(
    packGiftHtml(basePayload(), { template: miniTemplate(), runtime: "globalThis.__notTheGiftRuntime__ = 1;", assets: DUMMY_MEDIA, fetchImpl }),
    (e) => e.code === "GIFT_RUNTIME_INVALID",
  );
  await assert.rejects(
    packGiftHtml(basePayload(), { template: miniTemplate(), runtime, assets: { ...DUMMY_MEDIA, wasmBinary: new Uint8Array([1, 2, 3]) }, fetchImpl }),
    (e) => e.code === "GIFT_MEDIA_INVALID",
  );
  const viaDownload = await downloadGiftHtml(basePayload({ photos: [], wishes: [] }), {
    template: miniTemplate(), runtime, assets: DUMMY_MEDIA, fetchImpl, download: false, filename: "no-download.html",
  });
  assert.equal(viaDownload.filename, "no-download.html");
  const viaExport = await exportGiftHtml(basePayload({ photos: [], wishes: [] }), {
    template: miniTemplate(), runtime, assets: DUMMY_MEDIA, fetchImpl, download: false,
  });
  assert.equal(viaExport.filename, GIFT_HTML_FILENAME);
});

// --------------------------------------------------------------------------- hooks
test("Music.prepareGiftFile keeps the embedded file lazy, preserves it while paused and clears on release/dispose", async () => {
  const m = new Music();
  assert.equal(m.fileBlob, null);
  assert.equal(m.fileName, "");
  assert.equal(m.fileMime, "");
  assert.equal(await m.prepareGiftFile(null), false);

  const bytes = Uint8Array.from([1, 2, 3, 4]);
  const blob = new Blob([bytes], { type: "audio/mpeg" });
  assert.equal(await m.prepareGiftFile(blob, "我们的歌.mp3"), true);
  assert.equal(m.mode, "file");
  assert.equal(m.playing, false);
  assert.equal(m.ctx, null, "preparing must not create an AudioContext before a gesture");
  assert.equal(m.audioEl, null);
  assert.equal(m.objectUrl, null);
  assert.ok(m.fileBlob instanceof Blob);
  assert.equal(m.fileMime, "audio/mpeg");
  assert.equal(m.fileName, "我们的歌.mp3");
  assert.equal(m.trackName, "我们的歌");
  assert.equal(m.fileBlob.type, "audio/mpeg");

  // Pause/stop bookkeeping for a prepared file must never forget the source upload.
  m.pauseFile();
  m.stopSynth();
  assert.equal(m.mode, "file");
  assert.equal(m.fileBlob, m.fileBlob);
  assert.equal(m.fileName, "我们的歌.mp3");

  // First toggle from a prepared state is the user gesture: it delegates to playFile().
  const oldPlayFile = m.playFile;
  let passed = null;
  m.playFile = async (file) => { passed = file; return true; };
  try {
    assert.equal(await m.toggle(), true);
  } finally {
    m.playFile = oldPlayFile;
  }
  assert.equal(passed, m.fileBlob);

  m.releaseFile();
  assert.equal(m.fileBlob, null);
  assert.equal(m.fileName, "");
  assert.equal(m.fileMime, "");
  assert.equal(m.trackName, "");
  assert.equal(m.mode, null);
  assert.equal(m.playing, false);

  await m.prepareGiftFile(new Blob([bytes], { type: "audio/wav" }), "short.wav");
  assert.equal(m.fileMime, "audio/wav");
  assert.equal(m.trackName, "short");
  m.dispose();
  assert.equal(m.fileBlob, null);
  assert.equal(m.fileName, "");
  assert.equal(m.fileMime, "");
  assert.equal(m.mode, null);
  assert.equal(m.trackName, "");
});

test("HandTracker.start uses the embedded vision/wasm/model without any dynamic import or fetch", async () => {
  const savedRuntime = globalThis.__STARLIT_GIFT_RUNTIME__;
  const savedRaf = globalThis.requestAnimationFrame;
  const savedCaf = globalThis.cancelAnimationFrame;
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const makeOverlay = () => ({ width: 0, height: 0, getContext: () => ({ clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}, strokeStyle: "", fillStyle: "", lineWidth: 0 }) });
  const makeVideo = () => ({ srcObject: null, videoWidth: 640, videoHeight: 480, readyState: 2, currentTime: 1, play: async () => {}, pause() {} });
  try {
    globalThis.requestAnimationFrame = () => 7;
    globalThis.cancelAnimationFrame = () => {};

    // GPU path.
    {
      let stopped = 0;
      const calls = [];
      const closes = [];
      const stream = { getTracks: () => [{ stop() { stopped += 1; } }] };
      Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
      const runtime = {
        vision: {
          FilesetResolver: {},
          HandLandmarker: {
            createFromOptions: async (files, options) => {
              calls.push({ files, options });
              return { close() { closes.push(1); }, detectForVideo() { return { landmarks: [] }; } };
            },
          },
        },
        wasmFileset: { wasmLoaderPath: "blob:gift-loader", wasmBinaryPath: "blob:gift-wasm" },
        modelBytes: new Uint8Array([1, 2, 3, 4]),
      };
      globalThis.__STARLIT_GIFT_RUNTIME__ = runtime;
      const video = makeVideo();
      const overlay = makeOverlay();
      const frames = [];
      const tracker = new HandTracker(video, overlay, (hands) => frames.push(hands));
      await tracker.start();
      assert.equal(tracker.running, true);
      assert.equal(tracker.landmarker !== null, true);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].files, runtime.wasmFileset, "embedded wasmFileset is passed directly to createFromOptions");
      assert.equal(calls[0].options.baseOptions.modelAssetBuffer, runtime.modelBytes);
      assert.equal(calls[0].options.baseOptions.delegate, "GPU");
      assert.ok(!("modelAssetPath" in calls[0].options.baseOptions));
      assert.equal(calls[0].options.runningMode, "VIDEO");
      assert.equal(calls[0].options.numHands, 1);
      assert.equal(calls[0].options.minHandDetectionConfidence, 0.55);
      assert.equal(calls[0].options.minHandPresenceConfidence, 0.5);
      assert.equal(calls[0].options.minTrackingConfidence, 0.5);
      assert.equal(video.srcObject, stream);
      assert.equal(overlay.width, 640);
      assert.equal(overlay.height, 480);
      assert.deepEqual(frames[0], []);
      tracker.stop();
      assert.equal(tracker.running, false);
      assert.equal(stopped, 1);
      assert.equal(closes.length, 1);
      assert.equal(video.srcObject, null);
    }

    // GPU failure falls back to CPU with the same embedded files/model buffer.
    {
      const calls = [];
      const closes = [];
      const stream = { getTracks: () => [{ stop() {} }] };
      Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
      const runtime = {
        vision: {
          FilesetResolver: {},
          HandLandmarker: {
            createFromOptions: async (files, options) => {
              calls.push({ files, options });
              if (options.baseOptions.delegate === "GPU") throw new Error("GPU delegate unavailable");
              return { close() { closes.push(1); }, detectForVideo() { return { landmarks: [] }; } };
            },
          },
        },
        wasmFileset: { wasmLoaderPath: "blob:gift-loader", wasmBinaryPath: "blob:gift-wasm" },
        modelBytes: new Uint8Array([9, 8, 7]),
      };
      globalThis.__STARLIT_GIFT_RUNTIME__ = runtime;
      const tracker = new HandTracker(makeVideo(), makeOverlay(), () => {});
      await tracker.start();
      assert.deepEqual(calls.map((c) => c.options.baseOptions.delegate), ["GPU", "CPU"]);
      for (const call of calls) {
        assert.equal(call.files, runtime.wasmFileset);
        assert.equal(call.options.baseOptions.modelAssetBuffer, runtime.modelBytes);
      }
      tracker.stop();
      assert.equal(closes.length, 1);
    }
  } finally {
    trackerCleanup();
    if (savedRuntime === undefined) delete globalThis.__STARLIT_GIFT_RUNTIME__; else globalThis.__STARLIT_GIFT_RUNTIME__ = savedRuntime;
    if (savedRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = savedRaf;
    if (savedCaf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = savedCaf;
    if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator); else delete globalThis.navigator;
  }
  function trackerCleanup() {
    // Trackers are stopped inside each block; nothing else to release here.
  }
});
