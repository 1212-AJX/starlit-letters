// Records a real, unpaused walkthrough of 星愿来信 for the README / demo film.
// It uses the actual page and pointer interactions in an installed Chrome,
// then Playwright writes the raw WebM into artifacts/demo-raw.webm.
// Audio is added afterwards from the app's own original score (see README).
//
// Usage: npm start (in another terminal), then: node scripts/record-demo.mjs
import { chromium } from "playwright-core";
import { mkdirSync, copyFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.QA_URL || "http://127.0.0.1:4173";
const rawDir = join(root, "artifacts", "video-raw");
rmSync(rawDir, { recursive: true, force: true });
mkdirSync(rawDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({
  channel: "chrome", headless: true,
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1,
  recordVideo: { dir: rawDir, size: { width: 1440, height: 900 } },
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

await page.goto(`${base}/?debug=1&demo=1`, { waitUntil: "load" });
await page.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await page.waitForFunction(() => window.__starlit.photos.length === 10, null, { timeout: 15000 });
// 1 — Let the stardust intro finish and linger on the hero.
await sleep(4300);

// 2 — Move the pointer over the tree; it parts a little constellation of dust.
for (let k = 0; k < 36; k++) {
  const a = (k / 36) * Math.PI * 2;
  await page.mouse.move(820 + Math.cos(a) * 120, 390 + Math.sin(a) * 150, { steps: 2 });
  await sleep(38);
}
await page.mouse.move(1100, 520);
await page.evaluate(() => { window.__starlit.state.autoRotate = false; });
await sleep(750);

// 3 — Open a memory. It lifts out of the tree into a large polaroid.
let point = await page.evaluate(() => {
  const s = window.__starlit; const p = s.photos.find((x) => x.caption === "松间一盏灯");
  const v = p.mesh.position.clone().project(s.camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
});
await page.mouse.move(point.x, point.y, { steps: 10 });
await sleep(350);
point = await page.evaluate(() => {
  const s = window.__starlit; const p = s.photos.find((x) => x.caption === "松间一盏灯");
  const v = p.mesh.position.clone().project(s.camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
});
await page.mouse.click(point.x, point.y);
await sleep(2300);
await page.click("#photoNext");
await sleep(1500);
await page.keyboard.press("Escape");
await sleep(1100);

// 4 — Tree into galaxy, let the memory cards orbit, then gather the fir again.
await page.click("#btnMorph");
await sleep(3900);
await page.mouse.move(940, 370, { steps: 14 });
await sleep(1700);
await page.click("#btnMorph");
await sleep(3300);

// 5 — Write a wish with real per-character typing, then hang it on the crown.
await page.click("#btnWish");
await page.waitForFunction(() => document.querySelector("#wishModal").classList.contains("open"));
await sleep(750);
await page.locator("#wishText").pressSequentially("愿这个冬天，有人替你捂热手心。", { delay: 80 });
await sleep(500);
await page.click('#wishForm button[type="submit"]');
await sleep(2500);

// 6 — Open the atelier drawer, scroll through the memories, and close it.
await page.click("#btnStudio");
await sleep(1300);
await page.locator("#panel .panel__body").evaluate((el) => el.scrollBy({ top: 250, behavior: "smooth" }));
await sleep(1700);
await page.click("#btnPanelClose");
await sleep(900);

// 7 — Show that the sound button starts the original score, and preview the postcard export.
await page.click("#btnPlay");
await sleep(1000);
await page.click("#btnPostcard");
await page.waitForFunction(() => document.querySelector("#exportModal").classList.contains("open"));
await sleep(850);
const dl = page.waitForEvent("download", { timeout: 20000 }).catch(() => null);
await page.click('[data-export="postcard-portrait"]');
await dl;
await sleep(1300);
await page.locator("#exportResult").scrollIntoViewIfNeeded();
await sleep(2100);
await page.keyboard.press("Escape");
await sleep(300);

// 8 — Return to the open hero for a calm last hold.
await page.mouse.move(900, 480, { steps: 15 });
await sleep(2500);
await page.screenshot({ path: join(root, "artifacts", "screenshots", "17-demo-end-1440.png") });
const errorsAtEnd = [...errors];
await context.close();
await browser.close();
const rawTarget = join(root, "artifacts", "demo-raw.webm");
const recorded = readdirSync(rawDir).filter((name) => name.endsWith(".webm"));
if (!recorded.length) throw new Error("No demo video was written; check Playwright video support.");
copyFileSync(join(rawDir, recorded[0]), rawTarget);
if (!existsSync(rawTarget)) throw new Error("No demo video was copied to artifacts/demo-raw.webm.");
console.log(JSON.stringify({ raw: rawTarget, errors: errorsAtEnd, note: "Recorded at 1440×900 by Playwright; add audio with FFmpeg against the app's own original score." }, null, 2));
