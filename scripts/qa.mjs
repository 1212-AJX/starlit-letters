// End-to-end QA for 星愿来信. Starts an installed Chrome through Playwright Core,
// walks the real UI (pointer clicks, typing, upload, reload, exports, mobile),
// writes screenshots/exports to artifacts/ and prints a JSON summary.
//
// Usage: npm start   (in another terminal)
//        node scripts/qa.mjs
//        QA_URL=http://127.0.0.1:4173 node scripts/qa.mjs
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = (process.env.QA_URL || "http://127.0.0.1:4173").replace(/\/$/, "");
const artifacts = join(root, "artifacts");
const shots = join(artifacts, "screenshots");
mkdirSync(shots, { recursive: true });
const fixture = join(root, "tests", "fixtures", "upload-snow.jpg");
const results = [];
let failures = 0;
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chromeArgs = [
  "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows", "--autoplay-policy=no-user-gesture-required",
];

const browser = await chromium.launch({ channel: "chrome", headless: true, args: chromeArgs });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
const requests = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
page.on("request", (r) => requests.push(r.url()));

await page.goto(`${base}/?skipintro=1&debug=1&qa=desktop`, { waitUntil: "load" });
await page.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await page.waitForFunction(() => window.__starlit.photos.length === 10, null, { timeout: 15000 });
await page.waitForTimeout(700);
let snapshot = await page.evaluate(() => {
  const s = window.__starlit;
  return {
    photos: s.photos.length, demos: s.photos.filter((p) => p.demo).length, wishes: s.wishes.length,
    panelClosed: document.querySelector("#panel").classList.contains("closed"),
    dockHidden: document.querySelector("#photoDock").hidden,
    toolbarButtons: [...document.querySelectorAll("#toolbar button")].map((b) => b.innerText.replace(/\s+/g, " ").trim()),
    photosReadable: s.photos.map((p) => p.caption),
    body: document.body.className,
    gpu: (() => { const gl = s.renderer.getContext(); const e = gl.getExtension("WEBGL_debug_renderer_info"); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : "unknown"; })(),
  };
});
check("10 original demo memories are mounted", snapshot.photos === 10 && snapshot.demos === 10);
check("panel starts closed so the first view stays cinematic", snapshot.panelClosed);
check("six dock actions are visible", snapshot.toolbarButtons.length === 6, snapshot.toolbarButtons.join(" / "));
check("no runtime errors after boot", errors.length === 0, errors.slice(0, 2).join(" | "));

const fps = await page.evaluate(async () => {
  window.__starlit.state.autoRotate = false;
  await new Promise((r) => setTimeout(r, 180));
  const start = performance.now(); let frames = 0;
  await new Promise((res) => { function tick() { frames++; if (performance.now() - start > 1500) res(); else requestAnimationFrame(tick); } requestAnimationFrame(tick); });
  return frames / ((performance.now() - start) / 1000);
});
check("high-quality render loop is fluid on this Chrome", fps >= 40, `${fps.toFixed(1)} fps, ${snapshot.gpu}`);
await sleep(250);
await page.screenshot({ path: join(shots, "01-hero-1440.png") });

// ── tree ↔ galaxy, including a mid-flight reversal ─────────────────────────
await page.click("#btnMorph");
await page.waitForFunction(() => window.__starlit.state.mode === "galaxy");
await page.waitForTimeout(420);
await page.screenshot({ path: join(shots, "02-morphing-mid-1440.png") });
await page.waitForTimeout(1750);
let mix = await page.evaluate(() => ({ mode: window.__starlit.state.mode, mix: window.__starlit.state.mix }));
check("the tree scatters into the galaxy", mix.mode === "galaxy" && mix.mix > 0.96, JSON.stringify(mix));
await page.screenshot({ path: join(shots, "03-galaxy-1440.png") });
await page.click("#btnMorph");
await page.waitForTimeout(520);
await page.click("#btnMorph");
await page.waitForTimeout(1600);
mix = await page.evaluate(() => ({ mode: window.__starlit.state.mode, mix: window.__starlit.state.mix }));
check("a mid-transition reversal turns cleanly back toward the galaxy", mix.mode === "galaxy" && mix.mix > 0.92, JSON.stringify(mix));
await page.click("#btnMorph");
await page.waitForFunction(() => window.__starlit.state.mode === "tree");
await page.waitForTimeout(2050);

// ── tapping a polaroid opens it, arrows turn pages, Escape puts it back ─────
let photoPoint = await page.evaluate(() => {
  const s = window.__starlit; s.state.autoRotate = false;
  const p = s.photos.find((x) => x.caption === "松间一盏灯");
  const v = p.mesh.position.clone().project(s.camera);
  return { caption: p.caption, x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
});
await sleep(500);
photoPoint = await page.evaluate(() => {
  const s = window.__starlit;
  const p = s.photos.find((x) => x.caption === "松间一盏灯");
  const v = p.mesh.position.clone().project(s.camera);
  return { caption: p.caption, x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
});
await page.mouse.click(photoPoint.x, photoPoint.y);
await page.waitForTimeout(650);
let focus = await page.evaluate(() => ({ caption: window.__starlit.state.focused?.caption || null, dock: !document.querySelector("#photoDock").hidden }));
check("clicking a photo lifts it into the centre", focus.caption === "松间一盏灯" && focus.dock, JSON.stringify(focus));
await page.screenshot({ path: join(shots, "04-photo-focus-1440.png") });
await page.click("#photoNext");
await page.waitForTimeout(300);
const nextFocus = await page.evaluate(() => window.__starlit.state.focused?.caption || null);
check("the photo dock turns to the next memory", nextFocus && nextFocus !== "松间一盏灯", nextFocus || "");
await page.keyboard.press("Escape");
await page.waitForTimeout(350);
check("Escape closes the focused photo", await page.evaluate(() => window.__starlit.state.focused === null && document.querySelector("#photoDock").hidden));

// ── wish: validation, submit, star, reread, persistence ──────────────────────
await page.click("#btnWish");
await page.waitForFunction(() => document.querySelector("#wishModal").classList.contains("open"));
await page.click('#wishForm button[type="submit"]');
let emptyError = await page.locator("#wishError").innerText();
check("an empty wish explains what to do", emptyError.length > 3, emptyError);
await page.fill("#wishText", "愿这个冬天，有人替你捂热手心。");
await page.click('#wishForm button[type="submit"]');
await page.waitForFunction(() => window.__starlit.wishes.length === 2);
let wishState = await page.evaluate(() => ({ wishes: window.__starlit.wishes.length, stars: window.__starlit.wishStars.length, toast: document.querySelector("#toast").textContent }));
check("submitting a wish adds a real wish star", wishState.wishes === 2 && wishState.stars === 2, JSON.stringify(wishState));
await page.waitForTimeout(450);
await page.screenshot({ path: join(shots, "05-wish-star-1440.png") });
await page.click("#btnWish");
await page.waitForFunction(() => document.querySelector("#wishModal").classList.contains("open"));
await page.locator("#wishList [data-wish-open]").nth(1).click();
await page.waitForFunction(() => document.querySelector("#wishReaderModal").classList.contains("open"));
const reader = await page.locator("#wishReaderText").innerText();
check("a wish can be reread from the star list", reader.includes("捂热手心"), reader);
await page.keyboard.press("Escape");
await page.waitForTimeout(250);

// ── upload, caption, persistence, single delete, demo restore ────────────────
await page.setInputFiles("#inputPhotos", fixture);
await page.waitForFunction(() => window.__starlit.photos.length === 1 && !window.__starlit.photos[0].demo, null, { timeout: 15000 });
check("uploading a photo replaces the demo set", await page.evaluate(() => window.__starlit.photos.length === 1));
await page.click("#btnStudio");
await page.waitForFunction(() => !document.querySelector("#panel").classList.contains("closed"));
await page.waitForSelector("#memoryManagerGrid .xw-memory-card");
await page.fill("#memoryManagerGrid [data-photo-caption]", "一起看过的雪");
await page.press("#memoryManagerGrid [data-photo-caption]", "Enter");
await page.waitForFunction(() => window.__starlit.photos[0].caption === "一起看过的雪");
check("a memory caption can be rewritten", await page.evaluate(() => window.__starlit.photos[0].caption === "一起看过的雪"));
await page.click("#btnPanelClose");
await page.waitForTimeout(300);
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await page.waitForFunction(() => window.__starlit.photos.length === 1, null, { timeout: 15000 });
const restored = await page.evaluate(() => ({ caption: window.__starlit.photos[0].caption, demo: window.__starlit.photos[0].demo, wishes: window.__starlit.wishes.length }));
check("photo, caption and wish survive a reload", restored.caption === "一起看过的雪" && !restored.demo && restored.wishes === 2, JSON.stringify(restored));

await page.evaluate(() => { window.__starlit.state.autoRotate = false; });
await page.waitForTimeout(400);
await page.screenshot({ path: join(shots, "06-my-photo-1440.png") });
await page.click("#btnStudio");
await page.waitForFunction(() => !document.querySelector("#panel").classList.contains("closed"));
await page.click("#memoryManagerGrid [data-photo-remove]");
await page.waitForFunction(() => document.querySelector("#confirmModal").classList.contains("open"));
await page.screenshot({ path: join(shots, "07-confirm-remove-1440.png") });
await page.click("#confirmYes");
await page.waitForFunction(() => window.__starlit.photos.length === 10 && window.__starlit.photos.every((p) => p.demo), null, { timeout: 15000 });
check("a single photo can be removed and demos return", await page.evaluate(() => window.__starlit.photos.length === 10 && window.__starlit.photos.every((p) => p.demo)));
const idbRows = await page.evaluate(() => new Promise((resolve, reject) => {
  const r = indexedDB.open("starlit-letters", 1);
  r.onerror = () => reject(r.error);
  r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains("photos")) return resolve(-1); const q = db.transaction("photos", "readonly").objectStore("photos").count(); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); };
}));
check("the removed photo is gone from IndexedDB too", idbRows === 0, `rows=${idbRows}`);
await page.click("#btnPanelClose");
await page.waitForTimeout(250);

// ── audio gate ───────────────────────────────────────────────────────────────
await page.click("#btnPlay");
await page.waitForFunction(() => window.__starlit.music.playing === true);
const audioState = await page.evaluate(() => ({ playing: window.__starlit.music.playing, state: window.__starlit.music.ctx?.state, label: document.querySelector("#btnPlay").textContent.trim(), pressed: document.querySelector("#btnPlay").getAttribute("aria-pressed") }));
check("sound starts only after the button is pressed", audioState.playing && audioState.state === "running" && audioState.pressed === "true", JSON.stringify(audioState));
await page.waitForTimeout(400);
await page.click("#btnPlay");
await page.waitForFunction(() => window.__starlit.music.playing === false);
check("sound can be paused again", await page.evaluate(() => window.__starlit.music.playing === false));

// ── preferences ──────────────────────────────────────────────────────────────
await page.click("#btnPanel");
await page.waitForFunction(() => !document.querySelector("#panel").classList.contains("closed"));
await page.selectOption("#qualitySelect", "balanced");
await page.waitForTimeout(450);
check("quality change rebuilds the particle set without error", errors.length === 0, errors.slice(0, 2).join(" | "));
await page.selectOption("#qualitySelect", "auto");
await page.waitForTimeout(350);
await page.locator("label.switch").click();
const ar = await page.evaluate(() => window.__starlit.state.autoRotate);
check("auto-rotate preference is controllable", ar === false, String(ar));
await page.locator("label.switch").click();
await page.click("#btnPanelClose");
await page.waitForTimeout(250);

// ── exports: two postcards and two star films, captured as real downloads ────
const deliver = join(artifacts, "deliverables");
mkdirSync(deliver, { recursive: true });
async function exportOne(selector, filename, kind) {
  const p = page.waitForEvent("download", { timeout: 50000 });
  await page.click(selector);
  const d = await p;
  const target = join(deliver, filename);
  await d.saveAs(target);
  await page.waitForFunction((k) => {
    const box = document.querySelector("#exportResult");
    return box && !box.hidden && (k === "image" ? !!box.querySelector("img") : !!box.querySelector("video"));
  }, kind, { timeout: 10000 });
  return { target, bytes: statSync(target).size };
}
await page.click("#btnPostcard");
await page.waitForFunction(() => document.querySelector("#exportModal").classList.contains("open"));
await page.screenshot({ path: join(shots, "08-export-panel-1440.png") });
const postcardL = await exportOne('[data-export="postcard-landscape"]', "星愿来信-明信片-横版.png", "image");
check("landscape postcard downloads", postcardL.bytes > 500000, `${postcardL.bytes} bytes`);
await page.screenshot({ path: join(shots, "09-postcard-result-1440.png") });
const postcardP = await exportOne('[data-export="postcard-portrait"]', "星愿来信-明信片-竖版.png", "image");
check("portrait postcard downloads", postcardP.bytes > 350000, `${postcardP.bytes} bytes`);
const filmL = await exportOne('[data-export="film-landscape"]', "星愿来信-星动短片-横版.mp4", "video");
check("landscape starfilm downloads", filmL.bytes > 1000000, `${filmL.bytes} bytes`);
await page.screenshot({ path: join(shots, "10-starfilm-result-1440.png") });
const filmP = await exportOne('[data-export="film-portrait"]', "星愿来信-星动短片-竖版.mp4", "video");
check("portrait starfilm downloads", filmP.bytes > 500000, `${filmP.bytes} bytes`);
await page.keyboard.press("Escape");
await page.waitForTimeout(250);
check("the export flow leaves the renderer in a live state", await page.evaluate(() => !window.__starlit.state.exporting && !window.__starlit.state.film && window.__starlit.renderer.domElement.width >= innerWidth));
check("no runtime errors across desktop interactions", errors.length === 0, errors.slice(0, 3).join(" | "));
const external = [...new Set(requests.filter((u) => !u.startsWith(base) && !u.startsWith("blob:") && !u.startsWith("data:")))];
check("no third-party network requests at runtime", external.length === 0, external.slice(0, 3).join(" | "));

// ── mobile, a different real page in the same browser ────────────────────────
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const mobileErrors = [];
mobile.on("pageerror", (e) => mobileErrors.push(e.message));
mobile.on("console", (m) => { if (m.type() === "error") mobileErrors.push(m.text()); });
await mobile.goto(`${base}/?skipintro=1&debug=1&qa=mobile`, { waitUntil: "load" });
await mobile.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await mobile.waitForFunction(() => window.__starlit.photos.length === 10);
await mobile.waitForTimeout(650);
let mobileLayout = await mobile.evaluate(() => ({
  scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
  toolbar: document.querySelector("#toolbar").getBoundingClientRect().toJSON(),
  title: document.querySelector("#titleBlock").getBoundingClientRect().toJSON(),
  panelClosed: document.querySelector("#panel").classList.contains("closed"),
}));
check("mobile hero has no horizontal overflow", mobileLayout.scrollW === mobileLayout.innerW, JSON.stringify({ w: mobileLayout.scrollW }));
check("mobile toolbar stays inside the viewport", mobileLayout.toolbar.left >= 0 && mobileLayout.toolbar.right <= 390 && mobileLayout.toolbar.bottom <= 844);
await mobile.screenshot({ path: join(shots, "11-hero-390.png") });
await mobile.click("#btnStudio");
await mobile.waitForFunction(() => !document.querySelector("#panel").classList.contains("closed"));
await mobile.waitForTimeout(450);
const sheet = await mobile.evaluate(() => { const p = document.querySelector("#panel").getBoundingClientRect(); return { top: p.top, bottom: p.bottom, left: p.left, right: p.right, scrollW: document.documentElement.scrollWidth }; });
check("mobile studio opens as a contained bottom sheet", sheet.top >= 0 && sheet.bottom <= 844 && sheet.left >= 0 && sheet.right <= 390 && sheet.scrollW === 390, JSON.stringify({ top: Math.round(sheet.top), bottom: Math.round(sheet.bottom) }));
await mobile.screenshot({ path: join(shots, "12-studio-390.png") });
await mobile.click("#btnPanelClose");
await mobile.waitForTimeout(320);
await mobile.click("#btnWish");
await mobile.waitForFunction(() => document.querySelector("#wishModal").classList.contains("open"));
await mobile.waitForTimeout(250);
const wishBox = await mobile.locator(".xw-wish-dialog").boundingBox();
check("wish dialog fits on a phone", wishBox && wishBox.x >= 0 && wishBox.x + wishBox.width <= 390 && wishBox.y >= 0 && wishBox.y + wishBox.height <= 844, JSON.stringify(wishBox));
await mobile.screenshot({ path: join(shots, "13-wish-390.png") });
await mobile.keyboard.press("Escape");
await mobile.waitForTimeout(200);
await mobile.click("#btnPostcard");
await mobile.waitForFunction(() => document.querySelector("#exportModal").classList.contains("open"));
await mobile.waitForTimeout(250);
const expBox = await mobile.locator(".xw-export-dialog").boundingBox();
check("export dialog fits on a phone", expBox && expBox.x >= 0 && expBox.x + expBox.width <= 390 && expBox.y >= 0 && expBox.y + expBox.height <= 844, JSON.stringify(expBox));
await mobile.screenshot({ path: join(shots, "14-export-390.png") });
await mobile.keyboard.press("Escape");
check("no runtime errors on mobile", mobileErrors.length === 0, mobileErrors.slice(0, 2).join(" | "));
await mobile.close();

// ── first-visit intro: plays once, then is skipped within the session ────────
const introContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const introPage = await introContext.newPage();
const introErrors = [];
introPage.on("pageerror", (e) => introErrors.push(e.message));
await introPage.goto(`${base}/?debug=1&intro=1&qa=intro`, { waitUntil: "load" });
await introPage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await introPage.waitForTimeout(650);
const early = await introPage.evaluate(() => ({ intro: window.__starlit.state.intro, seen: sessionStorage.getItem("xw-intro-seen") }));
check("first visit begins with the stardust intro", early.intro > 0.08 && early.intro < 0.95, JSON.stringify(early));
await introPage.screenshot({ path: join(shots, "15-intro-mid-1440.png") });
await introPage.waitForFunction(() => window.__starlit.state.intro >= 1, null, { timeout: 7000 });
check("intro completes and marks the visit", await introPage.evaluate(() => sessionStorage.getItem("xw-intro-seen") === "1"));
await introPage.goto(`${base}/?debug=1&qa=intro-revisit`, { waitUntil: "load" });
await introPage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
const revisit = await introPage.evaluate(() => ({ intro: window.__starlit.state.intro, skipClass: document.body.classList.contains("skip-intro") }));
check("repeat visit in the same session skips the intro", revisit.intro === 1 && revisit.skipClass, JSON.stringify(revisit));
check("no runtime errors during the intro", introErrors.length === 0, introErrors.join(" | "));
await introContext.close();

// ── camera permission / model lifecycle with a fake camera (no hands) ────────
const camBrowser = await chromium.launch({
  channel: "chrome", headless: true,
  args: [...chromeArgs, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});
const camPage = await camBrowser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const camErrors = [];
camPage.on("pageerror", (e) => camErrors.push(e.message));
camPage.on("console", (m) => { if (m.type() === "error") camErrors.push(m.text()); });
await camPage.goto(`${base}/?skipintro=1&debug=1&qa=camera`, { waitUntil: "load" });
await camPage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await camPage.click("#btnPanel");
await camPage.locator("#btnCam").scrollIntoViewIfNeeded();
await camPage.click("#btnCam");
await camPage.waitForFunction(() => document.querySelector("#camStatus").textContent.includes("已就绪"), null, { timeout: 30000 });
const camOn = await camPage.evaluate(() => { const t = window.__starlit.tracker; return { running: !!t?.running, videoW: document.querySelector("#camVideo").videoWidth, status: document.querySelector("#camStatus").textContent, label: document.querySelector("#btnCam").textContent.trim(), hidden: document.querySelector("#cam").hidden }; });
check("camera opt-in loads the local gesture model and preview", camOn.running && camOn.videoW > 0 && !camOn.hidden, JSON.stringify(camOn));
await camPage.screenshot({ path: join(shots, "16-camera-fake-1440.png") });
await camPage.click("#btnCam");
await camPage.waitForFunction(() => window.__starlit.tracker === null, null, { timeout: 10000 });
const camOff = await camPage.evaluate(() => ({ hidden: document.querySelector("#cam").hidden, label: document.querySelector("#btnCam").textContent.trim(), cursorOn: document.querySelector("#handCursor").classList.contains("on") }));
check("turning gestures off releases the camera and cleans the tracker", camOff.hidden && !camOff.cursorOn, JSON.stringify(camOff));
check("camera lifecycle produces no runtime errors", camErrors.length === 0, camErrors.slice(0, 2).join(" | "));
await camBrowser.close();

await browser.close();
const report = {
  generatedAt: new Date().toISOString(),
  url: base,
  chrome: "installed Chrome (Playwright Core)",
  fps: Number(fps.toFixed(1)),
  results,
  passed: results.length - failures,
  failed: failures,
  errors,
  mobileErrors,
  introErrors,
  camErrors,
  artifacts: { screenshots: shots, downloads: join(artifacts, "deliverables") },
};
writeFileSync(join(artifacts, "qa-report.json"), JSON.stringify(report, null, 2));
console.log(`\n${report.passed}/${results.length} checks passed` + (failures ? ` — ${failures} FAILED` : ""));
if (failures) process.exitCode = 1;
