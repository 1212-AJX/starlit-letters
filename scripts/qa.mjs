// End-to-end QA for 星愿来信. Starts an installed Chrome through Playwright Core,
// walks the real UI (pointer clicks, typing, upload, reload, exports, mobile),
// writes screenshots/exports to artifacts/ and prints a JSON summary.
//
// Usage: npm start   (in another terminal)
//        node scripts/qa.mjs
//        QA_URL=http://127.0.0.1:4173 node scripts/qa.mjs
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, statSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
    particles: s.particles.geometry.attributes.position.count,
    boughs: {
      count: s.boughField.count,
      total: s.boughField.totalCount,
      base: s.boughField.baseCount,
      tier: s.boughField.tier,
      spine: s.boughField.stats.spineCount,
      pinna: s.boughField.stats.pinnaCount,
      fork: s.boughField.stats.forkCount,
      envelopeRatioMax: s.boughField.stats.envelopeRatioMax,
    },
    sparkles: s.sparkles.geometry.attributes.position.count,
    ornaments: s.ornamentKit.counts,
    meteorParent: s.meteorField.group.parent === s.camera,
    cameraInScene: s.camera.parent === s.scene,
    hybrid: {
      aurora: s.auroraOverlay.mesh.parent === s.scene,
      fauna: s.winterFauna.group.parent === s.camera,
      ribbon: s.giftRibbon.group.parent === s.scene,
      fireworks: s.skyFireworks.group.parent === s.camera,
      starSnow: s.starSnowfall.group.parent === s.camera,
      altar: s.starAltar.group.parent === s.scene,
    },
    noLanterns: !("winterLanterns" in s) && !s.camera.children.some((c) => String(c.name || "").toLowerCase().includes("lantern")),
    altar: {
      ...s.starAltar.getState(),
      counts: s.starAltar.counts,
      gain: s.starAltar.uniforms.uGain.value,
      settleU: s.starAltar.uniforms.uSettle.value,
      liveU: s.starAltar.uniforms.uLive.value,
      rippleU: s.starAltar.uniforms.uRipple.value,
    },
    stardust: {
      count: document.querySelectorAll("#stardustLayer .stardust-mote").length,
      live: s.stardustView.live,
      hidden: document.querySelector("#stardustLayer").hidden,
    },
    gpu: (() => { const gl = s.renderer.getContext(); const e = gl.getExtension("WEBGL_debug_renderer_info"); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : "unknown"; })(),
  };
});
check("10 original demo memories are mounted", snapshot.photos === 10 && snapshot.demos === 10);
check("panel starts closed so the first view stays cinematic", snapshot.panelClosed);
check("six dock actions are visible", snapshot.toolbarButtons.length === 6, snapshot.toolbarButtons.join(" / "));
const okGuide = await page.evaluate(() => {
  const sym = document.querySelector("#i-hand-pinch");
  const li = document.querySelector('[data-i18n="gPinch"]').closest("li");
  const svg = li.querySelector("svg");
  const cs = getComputedStyle(svg);
  return { paths: sym.querySelectorAll("path").length, closedLoop: sym.querySelector("path")?.getAttribute("d")?.endsWith("Z") === true, oldDot: !!sym.querySelector("circle"), text: li.textContent.trim(), iconClass: li.querySelector(".legend__ico")?.className || "", width: cs.width, height: cs.height, stroke: cs.strokeWidth };
});
check("the pinch guide pairs a hand-shaped OK loop icon with directional wrist-slide instructions", okGuide.paths === 3 && okGuide.closedLoop && !okGuide.oldDot && okGuide.text.includes("拇指＋食指") && okGuide.text.includes("放大照片") && okGuide.text.includes("手腕左移：下一张") && okGuide.text.includes("右移：上一张") && okGuide.text.includes("松开回树") && okGuide.iconClass.includes("legend__ico--pinch") && okGuide.width === "18px" && okGuide.height === "18px", JSON.stringify(okGuide));
check(
  "jewel layers are mounted: 52k dust + 30k authored boughs, glints, glass ornaments and behind-tree meteors",
  snapshot.particles === 82000 &&
    snapshot.boughs.count === 30000 &&
    snapshot.boughs.total === 82000 &&
    snapshot.boughs.base === 52000 &&
    snapshot.boughs.tier === "high" &&
    snapshot.boughs.spine > 0 && snapshot.boughs.pinna > 0 && snapshot.boughs.fork > 0 &&
    snapshot.boughs.envelopeRatioMax <= 1.02 &&
    snapshot.sparkles === 1700 &&
    snapshot.ornaments.balls === 28 &&
    snapshot.ornaments.hearts === 12 &&
    snapshot.ornaments.bows === 8 &&
    snapshot.meteorParent &&
    snapshot.cameraInScene,
  JSON.stringify({ particles: snapshot.particles, boughs: snapshot.boughs, sparkles: snapshot.sparkles, ornaments: snapshot.ornaments, meteorParent: snapshot.meteorParent, cameraInScene: snapshot.cameraInScene }),
);
check(
  "hybrid winter layers are mounted: aurora, gilded fauna, star altar, silk ribbon, fireworks and star-snow",
  Object.values(snapshot.hybrid).every(Boolean),
  JSON.stringify(snapshot.hybrid),
);
check(
  "the quiet v1.3 star altar persists around the roots with all four particle layers awake",
  snapshot.altar.steady && snapshot.altar.visible && snapshot.altar.settleU > 0.999 && snapshot.altar.liveU < 0.001 && snapshot.altar.rippleU < 0.001 && snapshot.altar.counts.total === 12800 && snapshot.altar.gain > 0,
  JSON.stringify(snapshot.altar),
);
check("the standalone lantern layer is fully absent from the live scene", snapshot.noLanterns && !snapshot.hybrid.lanterns);
check("eight stardust spirits wake after the tree is ready", snapshot.stardust.count === 8 && snapshot.stardust.live && !snapshot.stardust.hidden, JSON.stringify(snapshot.stardust));
const stardustClearance = await page.evaluate(() => {
  const s = window.__starlit;
  const ui = ["#brand", "#titleBlock", "#toolbar", "#topbar", "#countdown"].map((sel) => ({ sel, r: document.querySelector(sel).getBoundingClientRect() })).filter((x) => x.r.width && x.r.height);
  const hits = [];
  const boxes = s.stardustView.motes.map((m) => {
    const r = m.button.getBoundingClientRect();
    const onScreen = r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    for (const { sel, r: u } of ui) {
      if (r.left < u.right - 2 && r.right > u.left + 2 && r.top < u.bottom - 2 && r.bottom > u.top + 2) hits.push(m.data.id + ":" + sel);
    }
    return { id: m.data.id, onScreen };
  });
  return { hits, offscreen: boxes.filter((b) => !b.onScreen).map((b) => b.id) };
});
check("the stardust spirits drift clear of the editorial interface", stardustClearance.hits.length === 0 && stardustClearance.offscreen.length === 0, JSON.stringify(stardustClearance));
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

// ── hand-fired firework + interactive stardust colour layers ─────────────────
const handFire = await page.evaluate(() => ({
  spawned: window.__starlit.skyFireworks.spawnedTotal,
  x: Math.round(innerWidth * 0.275),
  y: Math.round(innerHeight * 0.17),
}));
await page.mouse.click(handFire.x, handFire.y);
await page.waitForTimeout(560);
const fired = await page.evaluate(() => ({ spawned: window.__starlit.skyFireworks.spawnedTotal, active: window.__starlit.skyFireworks.activeCount }));
check("clicking open night sky sets off one firework by hand", fired.spawned > handFire.spawned && fired.active >= 1, JSON.stringify({ before: handFire, after: fired }));
await page.screenshot({ path: join(shots, "01b-sky-firework-1440.png") });

await page.locator('.stardust-mote[data-stardust="rose"]').click();
await page.waitForTimeout(460);
const tapped = await page.evaluate(() => {
  const s = window.__starlit;
  return {
    count: s.stardustDrops.length,
    id: s.stardustDrops[0]?.id,
    strength: s.stardustDrops[0]?.strength,
    uniform: s.particleUniforms.uTintStrength.value[0],
    saved: JSON.parse(localStorage.getItem("xw-stardust-v2") || "[]"),
    resetText: document.querySelector("#btnResetStardust").textContent,
  };
});
check(
  "tapping a stardust spirit melts its colour into the fir",
  tapped.count === 1 && tapped.id === "rose" && tapped.strength > 0.25 && tapped.uniform > 0.25 && tapped.saved.length === 1 && tapped.resetText.includes("1/8"),
  JSON.stringify(tapped),
);
const mistBox = await page.locator('.stardust-mote[data-stardust="mist"]').boundingBox();
const dropTarget = await page.evaluate(() => {
  for (const [x, y] of [[720, 340], [700, 410], [760, 300], [680, 460]]) {
    const info = window.__starlit.treeDropInfoAt(x, y);
    if (info) return { x, y, u: info.u };
  }
  return null;
});
if (mistBox && dropTarget) {
  await page.mouse.move(mistBox.x + mistBox.width / 2, mistBox.y + mistBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(mistBox.x + mistBox.width / 2 + 28, mistBox.y + 12, { steps: 4 });
  await page.mouse.move(dropTarget.x, dropTarget.y, { steps: 10 });
  await page.waitForTimeout(160);
  await page.screenshot({ path: join(shots, "01c-stardust-carry-1440.png") });
  await page.mouse.up();
} else {
  await page.mouse.up().catch(() => {});
}
await page.waitForTimeout(700);
const dragged = await page.evaluate(() => {
  const s = window.__starlit;
  const last = s.stardustDrops.at(-1);
  return {
    count: s.stardustDrops.length, lastId: last?.id, lastY: last?.y, strength: last?.strength,
    strength2: s.particleUniforms.uTintStrength.value[1], ghostHidden: document.querySelector("#stardustDropGhost").hidden,
    saved: JSON.parse(localStorage.getItem("xw-stardust-v2") || "[]"), pointer: !!s.stardustView.pointer,
  };
});
check(
  "dragging a spirit into the branches adds a second, position-precise colour layer",
  !!dropTarget && dragged.count === 2 && dragged.lastId === "mist" && Math.abs(dragged.lastY - dropTarget.u) < 0.035 && dragged.strength > 0.3 && dragged.saved.length === 2 && dragged.ghostHidden && !dragged.pointer,
  JSON.stringify({ dropTarget, dragged }),
);
await page.screenshot({ path: join(shots, "01d-stardust-blended-1440.png") });
await page.click("#btnPanel");
await page.waitForFunction(() => !document.querySelector("#panel").classList.contains("closed"));
await page.locator("#btnResetStardust").scrollIntoViewIfNeeded();
await page.waitForTimeout(180);
await page.click("#btnResetStardust");
await page.waitForTimeout(260);
const resetStars = await page.evaluate(() => {
  const s = window.__starlit;
  return { count: s.stardustDrops.length, strengths: Array.from(s.particleUniforms.uTintStrength.value), saved: JSON.parse(localStorage.getItem("xw-stardust-v2") || "[]"), resetDisabled: document.querySelector("#btnResetStardust").disabled };
});
check(
  "restoring the original starlight clears every colour layer and its saved record",
  resetStars.count === 0 && resetStars.strengths.every((v) => v === 0) && resetStars.saved.length === 0 && resetStars.resetDisabled,
  JSON.stringify(resetStars),
);
await page.click("#btnPanelClose");
await page.waitForFunction(() => window.__starlit.stardustView.live && !document.querySelector("#stardustLayer").hidden);

// ── tree ↔ galaxy, including a mid-flight reversal ─────────────────────────
await page.click("#btnMorph");
await page.waitForFunction(() => window.__starlit.state.mode === "galaxy");
await page.waitForTimeout(420);
await page.screenshot({ path: join(shots, "02-morphing-mid-1440.png") });
const scatterFx = await page.evaluate(() => ({
  starSnow: window.__starlit.starSnowfall.activeCount,
  stardustHidden: document.querySelector("#stardustLayer").hidden,
  galaxies: window.__starlit.skyFireworks.activeCount,
}));
check("scattering releases the snow-crystal flurry and tucks the colour spirits away", scatterFx.starSnow > 0 && scatterFx.stardustHidden, JSON.stringify(scatterFx));
await page.waitForTimeout(1750);
let mix = await page.evaluate(() => ({ mode: window.__starlit.state.mode, mix: window.__starlit.state.mix }));
check("the tree scatters into the galaxy", mix.mode === "galaxy" && mix.mix > 0.96, JSON.stringify(mix));
const galaxyDress = await page.evaluate(() => {
  const s = window.__starlit;
  return {
    halo: s.photos[0].halo.visible,
    haloOpacity: s.photos[0].haloMat.opacity,
    haloCount: s.photos.filter((p) => p.halo.visible).length,
    ornamentVisible: s.ornamentKit.group.visible,
    altarVisible: s.starAltar.group.visible && s.starAltar.uniforms.uFade.value > 0.001,
    faunaVisible: s.winterFauna.group.visible,
    activeMeteors: s.meteorField.activeCount,
  };
});
check(
  "scatter dresses every photo in a gold memory-bubble halo and swaps ornaments for stardust",
  galaxyDress.halo && galaxyDress.haloCount === 10 && galaxyDress.haloOpacity > 0.5 && !galaxyDress.ornamentVisible,
  JSON.stringify(galaxyDress),
);
check(
  "scattering erases the altar and gilded deer cleanly with the valley",
  !galaxyDress.altarVisible && !galaxyDress.faunaVisible,
  JSON.stringify({ altarVisible: galaxyDress.altarVisible, faunaVisible: galaxyDress.faunaVisible }),
);
// A forced background meteor gives the critic a deterministic capture.
await page.evaluate(() => window.__starlit.meteorField.spawn(2));
await page.waitForTimeout(260);
const meteorCheck = await page.evaluate(() => {
  const field = window.__starlit.meteorField;
  const mesh = field.group.children[0];
  const material = mesh.material;
  return {
    active: field.activeCount,
    vertexTailBehind: /vec3 localPos = vec3\(aHead\.xy - aDir \* along \+ side \* across, aHead\.z\);/.test(material.vertexShader),
    oldForwardTailAbsent: !/aHead\.xy \+ aDir \* along/.test(material.vertexShader),
    positiveAlongIsTail: material.fragmentShader.includes("if (s > 0.0 && s < 1.0)"),
    usesAdditiveHDR: material.blending === 2 && material.toneMapped === false,
  };
});
check(
  "background meteors spawn in the far sky and live shader trails the fading tail behind its bright moving head",
  meteorCheck.active >= 1 && meteorCheck.vertexTailBehind && meteorCheck.oldForwardTailAbsent && meteorCheck.positiveAlongIsTail && meteorCheck.usesAdditiveHDR,
  JSON.stringify(meteorCheck),
);
await page.screenshot({ path: join(shots, "04-meteors-1440.png") });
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
const returned = await page.evaluate(() => {
  const s = window.__starlit;
  return {
    halos: s.photos.filter((p) => p.halo.visible).length,
    ornaments: s.ornamentKit.group.visible,
    mix: s.state.mix,
    stardustBack: s.stardustView.live && !document.querySelector("#stardustLayer").hidden,
    altarBack: s.starAltar.group.visible && s.starAltar.getState().steady && s.starAltar.uniforms.uSettle.value > 0.999,
    faunaBack: s.winterFauna.group.visible,
    oneTreeBuffer: s.particles.geometry.attributes.position.count === s.boughField.totalCount && s.boughField.count === 30000 && s.boughField.totalCount === 82000,
  };
});
check("gold halos fade, solid ornaments return and the stardust spirits come back when the fir gathers", returned.halos === 0 && returned.ornaments && returned.mix < 0.04 && returned.stardustBack, JSON.stringify(returned));
check(
  "returning regathers the altar and deer; all 30k new boughs still ride the single 82k tree buffer",
  returned.altarBack && returned.faunaBack && returned.oneTreeBuffer,
  JSON.stringify({ altarBack: returned.altarBack, faunaBack: returned.faunaBack, oneTreeBuffer: returned.oneTreeBuffer }),
);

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

// ── pinch-to-focus: a hand pinch enlarges the nearest photo, release returns it ──
const pinchChecks = [
  { name: "pinching a photo lifts it up close (>2× its tree size) with the photo dock open", ok: false, detail: "" },
  { name: "releasing the pinch settles the photo back onto the tree and ends pinch focus", ok: false, detail: "" },
  { name: "a pinch held through a manual close does not re-open until it is released and pinched again", ok: false, detail: "" },
  { name: "holding the OK pinch and sliding the wrist left switches to the next photo, which that same pinch now owns; release returns it", ok: false, detail: "" },
  { name: "one held slide flips once; after pausing still, sliding right returns to the previous photo, then release settles it back on the tree", ok: false, detail: "" },
  { name: "small wrist jitter, vertical movement and open-hand motion cannot trigger the pinch-only photo switcher", ok: false, detail: "" },
];
const pinchErrorBase = errors.length;
let pinchStage = "prepare";
try {
  // Quiesce: no focus, no overlay, auto-rotate off; wait until the camera and photos stop moving.
  const pinchReady = await page.evaluate(() => {
    const s = window.__starlit;
    s.state.autoRotate = false;
    s.focusPhoto(null);
    const probe = window.__qaPinchProbe = {
      t0: performance.now(), stillSince: performance.now(),
      x: s.camera.position.x, y: s.camera.position.y, z: s.camera.position.z,
    };
    const tick = () => {
      if (window.__qaPinchProbe !== probe) return;
      const c = s.camera.position;
      const now = performance.now();
      if (Math.hypot(c.x - probe.x, c.y - probe.y, c.z - probe.z) > 0.001) {
        probe.x = c.x; probe.y = c.y; probe.z = c.z; probe.stillSince = now;
      }
      probe.cameraStill = now - probe.stillSince >= 200;
      probe.photosSettled = s.photos.every((p) => p.focus < 0.02);
      if (now - probe.t0 < 6000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return {
      focused: s.state.focused === null,
      modalOpen: !!s.state.modalOpen || !!document.querySelector(".modal.open"),
      panelClosed: document.querySelector("#panel").classList.contains("closed") && !s.state.panelOpen,
      film: !s.state.film?.active,
      notExporting: !s.state.exporting,
      autoRotate: s.state.autoRotate === false,
      hooks: typeof s.simulateHands === "function" && "pinchFocus" in s,
    };
  });
  if (!pinchReady.hooks) throw new Error("debug hooks __starlit.simulateHands / pinchFocus are missing");
  await page.waitForFunction(() => window.__qaPinchProbe && window.__qaPinchProbe.cameraStill && window.__qaPinchProbe.photosSettled, null, { timeout: 8000 });

  pinchStage = "pick a photo clear of the interface";
  const pinchPick = await page.evaluate(() => {
    const s = window.__starlit;
    const W = innerWidth, H = innerHeight;
    const blockerEls = new Set();
    for (const q of ["#brand", "#topbar", "#countdown", "#titleBlock", "#toolbar", "#hint", "#photoDock", "#toast", "#panel", "#cam", "#loader", "#btnRec", "#recHand", "#recLabel"]) {
      const el = document.querySelector(q); if (el) blockerEls.add(el);
    }
    document.querySelectorAll("#modalRoot > *, body > .modal").forEach((el) => blockerEls.add(el));
    const blockers = [];
    for (const el of blockerEls) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05 || r.width < 2 || r.height < 2) continue;
      blockers.push({ id: el.id || el.className || el.tagName, r });
    }
    const clearance = (x, y) => {
      let best = Math.min(x, W - x, y, H - y);
      for (const { r } of blockers) {
        const dx = Math.max(r.left - x, 0, x - r.right);
        const dy = Math.max(r.top - y, 0, y - r.bottom);
        best = Math.min(best, Math.hypot(dx, dy));
      }
      return best;
    };
    const candidates = [];
    s.photos.forEach((p, index) => {
      if (!p.mesh.visible) return;
      const v = p.mesh.position.clone().project(s.camera);
      if (v.z <= -1 || v.z >= 1) return;
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      const top = document.elementFromPoint(Math.round(x), Math.round(y));
      const topChrome = !!(top && top.closest && top.closest("#brand,#topbar,#countdown,#titleBlock,#toolbar,#hint,#photoDock,#toast,#panel,#cam,#loader,#modalRoot,#btnRec,#recHand,#recLabel"));
      candidates.push({
        index, caption: p.caption, x: +x.toFixed(1), y: +y.toFixed(1), u: +(x / W).toFixed(5), v: +(y / H).toFixed(5),
        gap: +clearance(x, y).toFixed(1), focus: +p.focus.toFixed(3), top: top ? (top.id || top.tagName) : null, topChrome,
      });
    });
    candidates.sort((a, b) => b.gap - a.gap);
    const safe = candidates.filter((c) => c.gap >= 40 && c.x >= 80 && c.x <= W - 80 && c.y >= 110 && c.y <= H - 90 && !c.topChrome);
    return { best: safe[0] || null, nearest: candidates.slice(0, 5), blockers: blockers.map((b) => b.id) };
  });
  if (!pinchPick.best) throw new Error("no pinch-safe photo was found: " + JSON.stringify(pinchPick.nearest));
  const pinchIndex = pinchPick.best.index;
  const pinchPoint = { u: pinchPick.best.u, v: pinchPick.best.v };

  pinchStage = "pinch opens the photo";
  const pinchStart = await page.evaluate(({ index, u, v }) => {
    const s = window.__starlit;
    s.simulateHands([{ gesture: "pinch", x: u, y: v, pinchX: u, pinchY: v, openness: 1.9, pinch: 0.2 }]);
    return { focusedNow: s.state.focused === s.photos[index], pinchActive: s.pinchFocus.active, ownedNow: s.pinchFocus.owned === s.photos[index] };
  }, { index: pinchIndex, ...pinchPoint });
  await page.waitForFunction((i) => {
    const s = window.__starlit, p = s.photos[i];
    return s.state.focused === p && p.focus > 0.85;
  }, pinchIndex, { timeout: 5000 });
  await page.waitForFunction((i) => window.__starlit.photos[i].focus > 0.97, pinchIndex, { timeout: 2500 });
  const pinchHeld = await page.evaluate((index) => {
    const s = window.__starlit, p = s.photos[index];
    const dock = document.querySelector("#photoDock");
    return {
      caption: p.caption, focus: +p.focus.toFixed(3), multiplier: +(p.mesh.scale.y / p.baseH).toFixed(2),
      focused: s.state.focused === p, photoOpen: document.body.classList.contains("photo-open"),
      dockVisible: !!dock && !dock.hidden, dockCaption: document.querySelector("#photoDockCaption")?.textContent || "",
      pinchActive: s.pinchFocus.active === true, ownedNow: s.pinchFocus.owned === p, claimed: s.pinchFocus.claimed === true,
    };
  }, pinchIndex);
  pinchChecks[0].ok = pinchReady.focused && !pinchReady.modalOpen && pinchReady.panelClosed && pinchReady.film && pinchReady.notExporting && pinchReady.autoRotate && pinchReady.hooks &&
    pinchStart.focusedNow && pinchHeld.focused && pinchHeld.focus > 0.85 && pinchHeld.multiplier > 2 && pinchHeld.photoOpen && pinchHeld.dockVisible &&
    pinchHeld.pinchActive && pinchHeld.ownedNow && pinchHeld.claimed && errors.length === pinchErrorBase;
  pinchChecks[0].detail = JSON.stringify({ ...pinchHeld, opened: pinchStart, picked: pinchPick.best, ready: pinchReady, newErrors: errors.slice(pinchErrorBase).slice(0, 2) });
  await page.screenshot({ path: join(shots, "04b-gesture-pinch-1440.png") });

  pinchStage = "release returns the photo";
  await page.evaluate(() => window.__starlit.simulateHands([]));
  await page.waitForFunction((i) => {
    const s = window.__starlit, p = s.photos[i];
    return s.state.focused === null && p.focus < 0.08;
  }, pinchIndex, { timeout: 5000 });
  const pinchReleased = await page.evaluate((index) => {
    const s = window.__starlit, p = s.photos[index];
    const dock = document.querySelector("#photoDock");
    return {
      focus: +p.focus.toFixed(3), multiplier: +(p.mesh.scale.y / p.baseH).toFixed(2),
      focusedNull: s.state.focused === null, photoOpen: document.body.classList.contains("photo-open"),
      dockHidden: !!dock && dock.hidden, pinchActive: s.pinchFocus.active === true,
    };
  }, pinchIndex);
  pinchChecks[1].ok = pinchReleased.focusedNull && pinchReleased.focus <= 0.08 && pinchReleased.multiplier < 1.5 && !pinchReleased.photoOpen && pinchReleased.dockHidden && pinchReleased.pinchActive === false && errors.length === pinchErrorBase;
  pinchChecks[1].detail = JSON.stringify({ ...pinchReleased, newErrors: errors.slice(pinchErrorBase).slice(0, 2) });

  pinchStage = "re-pinch, then close by hand while the pinch is still held";
  const pinchAgain = await page.evaluate(({ index, u, v }) => {
    const s = window.__starlit;
    s.simulateHands([{ gesture: "pinch", x: u, y: v, pinchX: u, pinchY: v, openness: 1.9, pinch: 0.2 }]);
    return { focusedNow: s.state.focused === s.photos[index], pinchActive: s.pinchFocus.active === true };
  }, { index: pinchIndex, ...pinchPoint });
  await page.waitForFunction((i) => {
    const s = window.__starlit, p = s.photos[i];
    return s.state.focused === p && p.focus > 0.93;
  }, pinchIndex, { timeout: 5000 });
  const manualClose = await page.evaluate((index) => {
    const s = window.__starlit;
    const focusBefore = +s.photos[index].focus.toFixed(3);
    const activeBefore = s.pinchFocus.active === true;
    const ownedBefore = s.pinchFocus.owned === s.photos[index];
    const claimedBefore = s.pinchFocus.claimed === true;
    s.focusPhoto(null);
    return { focusBefore, activeBefore, ownedBefore, claimedBefore, focusedNull: s.state.focused === null, activeAfter: s.pinchFocus.active === true };
  }, pinchIndex);
  await page.waitForTimeout(200);
  const heldAgain = await page.evaluate(({ index, u, v }) => {
    const s = window.__starlit;
    s.simulateHands([{ gesture: "pinch", x: u, y: v, pinchX: u, pinchY: v, openness: 1.9, pinch: 0.2 }]);
    return { focusedNow: s.state.focused === s.photos[index], pinchActive: s.pinchFocus.active === true };
  }, { index: pinchIndex, ...pinchPoint });
  await page.waitForTimeout(250);
  const heldClosed = await page.evaluate((index) => {
    const s = window.__starlit;
    return {
      focus: +s.photos[index].focus.toFixed(3), focusedNull: s.state.focused === null,
      pinchActive: s.pinchFocus.active === true, ownedNow: s.pinchFocus.owned === s.photos[index],
      claimed: s.pinchFocus.claimed === true, photoOpen: document.body.classList.contains("photo-open"),
      dockHidden: document.querySelector("#photoDock").hidden,
    };
  }, pinchIndex);

  pinchStage = "release the held pinch, then a fresh pinch re-opens the photo";
  const release2 = await page.evaluate(({ u, v }) => {
    const s = window.__starlit;
    s.simulateHands([{ gesture: "none", x: u, y: v, pinchX: u, pinchY: v }]);
    return { focusedNull: s.state.focused === null, pinchActive: s.pinchFocus.active === true };
  }, pinchPoint);
  await page.waitForFunction((i) => window.__starlit.photos[i].focus < 0.08, pinchIndex, { timeout: 4000 });
  const freshPinch = await page.evaluate((index) => {
    const s = window.__starlit, p = s.photos[index];
    const v2 = p.mesh.position.clone().project(s.camera);
    const x = (v2.x * 0.5 + 0.5) * innerWidth, y = (-v2.y * 0.5 + 0.5) * innerHeight;
    const u = x / innerWidth, v = y / innerHeight;
    s.simulateHands([{ gesture: "pinch", x: u, y: v, pinchX: u, pinchY: v, openness: 1.9, pinch: 0.2 }]);
    return { u: +u.toFixed(4), v: +v.toFixed(4), focusedNow: s.state.focused === p, pinchActive: s.pinchFocus.active === true };
  }, pinchIndex);
  await page.waitForFunction((i) => {
    const s = window.__starlit, p = s.photos[i];
    return s.state.focused === p && p.focus > 0.55;
  }, pinchIndex, { timeout: 5000 });
  const reopened = await page.evaluate((index) => {
    const s = window.__starlit, p = s.photos[index];
    return { focus: +p.focus.toFixed(3), focusedNow: s.state.focused === p, pinchActive: s.pinchFocus.active === true };
  }, pinchIndex);
  await page.evaluate(({ u, v }) => window.__starlit.simulateHands([{ gesture: "none", x: u, y: v, pinchX: u, pinchY: v }]), freshPinch);
  await page.waitForFunction((i) => {
    const s = window.__starlit, p = s.photos[i];
    return s.state.focused === null && p.focus < 0.08;
  }, pinchIndex, { timeout: 5000 });
  await page.evaluate(() => window.__starlit.simulateHands([]));
  const pinchFinal = await page.evaluate((index) => {
    const s = window.__starlit, p = s.photos[index];
    return {
      focus: +p.focus.toFixed(3), multiplier: +(p.mesh.scale.y / p.baseH).toFixed(2),
      focusedNull: s.state.focused === null, pinchActive: s.pinchFocus.active === true,
      photoOpen: document.body.classList.contains("photo-open"), dockHidden: document.querySelector("#photoDock").hidden,
      handCursorOn: document.querySelector("#handCursor").classList.contains("on"),
      modalClosed: !s.state.modalOpen && !document.querySelector(".modal.open"),
      panelClosed: document.querySelector("#panel").classList.contains("closed") && !s.state.panelOpen,
      film: !s.state.film?.active, exporting: !s.state.exporting,
    };
  }, pinchIndex);
  pinchChecks[2].ok = pinchAgain.focusedNow === true && manualClose.focusBefore > 0.85 && manualClose.activeBefore && manualClose.ownedBefore &&
    manualClose.claimedBefore && manualClose.focusedNull && manualClose.activeAfter && heldAgain.focusedNow === false &&
    heldClosed.focusedNull && heldClosed.pinchActive && heldClosed.ownedNow && release2.focusedNull && release2.pinchActive === false &&
    freshPinch.focusedNow === true && reopened.focusedNow === true && reopened.focus >= 0.5 &&
    pinchFinal.focusedNull && pinchFinal.focus <= 0.08 && pinchFinal.pinchActive === false && !pinchFinal.photoOpen && pinchFinal.dockHidden && !pinchFinal.handCursorOn &&
    pinchFinal.modalClosed && pinchFinal.panelClosed && pinchFinal.film && pinchFinal.exporting && errors.length === pinchErrorBase;
  pinchChecks[2].detail = JSON.stringify({ pinchAgain, manualClose, heldAgain, heldClosed, release2, freshPinch, reopened, final: pinchFinal, newErrors: errors.slice(pinchErrorBase).slice(0, 2) });

  pinchStage = "hold OK pinch, jitter, lift vertically, then slide left to the next photo";
  const swipeLeft = await page.evaluate(async ({ u, v, index }) => {
    const s = window.__starlit;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const send = (x, y) => s.simulateHands([{ gesture: "pinch", x, y, pinchX: u, pinchY: v, openness: 1.9, pinch: 0.2 }]);
    const snap = () => ({
      index: s.photos.indexOf(s.state.focused), owned: s.pinchFocus.owned === s.state.focused,
      active: s.pinchFocus.active, phase: s.gestureSwipe.phase, turn: s.gestureSwipe.lastTurn,
      status: document.querySelector("#camStatus").textContent,
    });
    s.simulateHands([]); await wait(120);
    send(0.5, 0.5); const opened = s.state.focused === s.photos[index];
    await wait(220); send(0.5, 0.5); const armed = snap();
    await wait(40); send(0.51, 0.5); await wait(40); send(0.49, 0.5); const jitter = snap();
    await wait(40); send(0.5, 0.7); const vertical = snap();
    const trace = [];
    for (let i = 1; i <= 7; i++) { await wait(40); send(0.5 - 0.2 * i / 7, 0.7); trace.push(s.photos.indexOf(s.state.focused)); }
    const first = snap();
    for (let i = 1; i <= 3; i++) { await wait(40); send(0.3 - 0.06 * i, 0.7); }
    const held = snap();
    s.simulateHands([]); await wait(380);
    const released = { focusedNull: s.state.focused === null, pinchActive: s.pinchFocus.active, phase: s.gestureSwipe.phase, noticeCleared: s.swipeNotice === null };
    return { opened, armed, jitter, vertical, trace, first, held, released };
  }, { ...pinchPoint, index: pinchIndex });
  const swipeNext = (pinchIndex + 1) % 10;
  pinchChecks[3].ok = swipeLeft.opened && swipeLeft.armed.phase === "armed" && swipeLeft.armed.index === pinchIndex &&
    swipeLeft.jitter.index === pinchIndex && swipeLeft.jitter.turn === 0 && swipeLeft.vertical.index === pinchIndex &&
    swipeLeft.first.index === swipeNext && swipeLeft.first.owned && swipeLeft.first.active && swipeLeft.first.turn === 1 && swipeLeft.first.phase === "rearm" &&
    swipeLeft.held.index === swipeNext && swipeLeft.held.turn === 1 && swipeLeft.trace.filter((v) => v === swipeNext).length >= 1 &&
    swipeLeft.released.focusedNull && swipeLeft.released.pinchActive === false && swipeLeft.released.phase === "idle" && swipeLeft.released.noticeCleared && errors.length === pinchErrorBase;
  pinchChecks[3].detail = JSON.stringify({ ...swipeLeft, newErrors: errors.slice(pinchErrorBase).slice(0, 2) });

  pinchStage = "slide left again, pause to re-arm, slide right back, then release";
  const swipeBack = await page.evaluate(async ({ u, v, index }) => {
    const s = window.__starlit;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const send = (x, y) => s.simulateHands([{ gesture: "pinch", x, y, pinchX: u, pinchY: v, openness: 1.9, pinch: 0.2 }]);
    const snap = () => ({
      index: s.photos.indexOf(s.state.focused), owned: s.pinchFocus.owned === s.state.focused,
      active: s.pinchFocus.active, phase: s.gestureSwipe.phase, turn: s.gestureSwipe.lastTurn,
    });
    send(0.5, 0.5); const opened = s.state.focused === s.photos[index];
    await wait(220); send(0.5, 0.5);
    await wait(40); for (let i = 1; i <= 7; i++) { await wait(40); send(0.5 - 0.2 * i / 7, 0.5); }
    const turned = snap();
    await wait(330); send(0.3, 0.5); const rearmed = snap();
    const trace = [];
    for (let i = 1; i <= 6; i++) { await wait(40); send(0.3 + 0.18 * i / 6, 0.5); trace.push(s.photos.indexOf(s.state.focused)); }
    const returned = snap();
    s.simulateHands([]); await wait(380);
    const released = { focusedNull: s.state.focused === null, pinchActive: s.pinchFocus.active, phase: s.gestureSwipe.phase };
    return { opened, turned, rearmed, trace, returned, released };
  }, { ...pinchPoint, index: pinchIndex });
  pinchChecks[4].ok = swipeBack.opened && swipeBack.turned.index === swipeNext && swipeBack.turned.turn === 1 &&
    swipeBack.rearmed.phase === "armed" && swipeBack.rearmed.index === swipeNext &&
    swipeBack.returned.index === pinchIndex && swipeBack.returned.turn === -1 && swipeBack.returned.owned && swipeBack.returned.active && swipeBack.returned.phase === "rearm" &&
    swipeBack.trace.includes(swipeNext) && swipeBack.trace.includes(pinchIndex) &&
    swipeBack.released.focusedNull && swipeBack.released.pinchActive === false && swipeBack.released.phase === "idle" && errors.length === pinchErrorBase;
  pinchChecks[4].detail = JSON.stringify({ ...swipeBack, newErrors: errors.slice(pinchErrorBase).slice(0, 2) });

  pinchStage = "open hand and sub-threshold jitter cannot trigger switching";
  const swipeGuards = await page.evaluate(async () => {
    const s = window.__starlit;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const sendOpen = (x, y) => s.simulateHands([{ gesture: "open", x, y, pinchX: x, pinchY: y, openness: 2.1, pinch: 0.8 }]);
    s.simulateHands([]); await wait(160);
    s.focusPhoto(s.photos[0]); await wait(40);
    sendOpen(0.7, 0.5);
    for (let i = 1; i <= 7; i++) { await wait(40); sendOpen(0.7 - 0.2 * i / 7, 0.5); }
    const afterOpen = { index: s.photos.indexOf(s.state.focused), phase: s.gestureSwipe.phase, turn: s.gestureSwipe.lastTurn, pinchActive: s.pinchFocus.active };
    s.simulateHands([]); s.focusPhoto(null); s.setMode("tree"); s.state.mix = 0; await wait(250);
    return { afterOpen, focusedNull: s.state.focused === null, phaseAfter: s.gestureSwipe.phase, mode: s.state.mode };
  });
  pinchChecks[5].ok = swipeLeft.jitter.index === pinchIndex && swipeLeft.jitter.turn === 0 && swipeLeft.vertical.index === pinchIndex &&
    swipeGuards.afterOpen.index === 0 && swipeGuards.afterOpen.phase === "idle" && swipeGuards.afterOpen.turn === 0 && swipeGuards.afterOpen.pinchActive === false &&
    swipeGuards.focusedNull && swipeGuards.phaseAfter === "idle" && swipeGuards.mode === "tree" && errors.length === pinchErrorBase;
  pinchChecks[5].detail = JSON.stringify({ ...swipeGuards, newErrors: errors.slice(pinchErrorBase).slice(0, 2) });
  await page.evaluate(() => { delete window.__qaPinchProbe; });
} catch (err) {
  const message = String((err && err.message) || err).split("\n")[0].slice(0, 320);
  for (const c of pinchChecks) if (!c.detail) c.detail = "aborted while trying to " + pinchStage + ": " + message;
  await page.evaluate(() => {
    try { window.__starlit?.simulateHands?.([]); } catch {}
    try { window.__starlit?.focusPhoto?.(null); } catch {}
    delete window.__qaPinchProbe;
  }).catch(() => {});
  await page.waitForTimeout(150).catch(() => {});
}
for (const c of pinchChecks) check(c.name, c.ok, c.detail);
const diagCheck = await page.evaluate(() => {
  const d = document.querySelector("#gestureDiag");
  const wasOpen = d.open;
  d.open = true;
  d.dispatchEvent(new Event("toggle"));
  const text = document.querySelector("#gestureDiagText").textContent;
  d.open = false;
  const gd = window.__starlit.gestureDiag;
  return { defaultClosed: wasOpen === false, hasPinchFrames: gd.pinchFrames > 0, turns: gd.turns, frames: gd.frames, lines: text.split("\n").length, text: text.slice(0, 520) };
});
check("the on-device gesture diagnostics stay collapsed by default, accumulate pinch frames, and report wrist-slide turns", diagCheck.defaultClosed && diagCheck.hasPinchFrames && diagCheck.turns >= 2 && diagCheck.frames > 0 && diagCheck.lines >= 5 && diagCheck.text.includes("已翻"), JSON.stringify(diagCheck));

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

// ── upload, editable title/date (scheme A), persistence, single delete ────────
const fixtureDate = (() => {
  const d = new Date(statSync(fixture).mtimeMs);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
})();
await page.setInputFiles("#inputPhotos", fixture);
await page.waitForFunction(() => window.__starlit.photos.length === 1 && !window.__starlit.photos[0].demo, null, { timeout: 15000 });
check("uploading a photo replaces the demo set", await page.evaluate(() => window.__starlit.photos.length === 1));
const uploadDefaults = await page.evaluate(() => {
  const p = window.__starlit.photos[0];
  return { caption: p.caption, date: p.date, defaultDate: p.defaultDate };
});
check(
  "a fresh upload follows scheme A: empty title, with the file date as both the date and the reset default",
  uploadDefaults.caption === "" && uploadDefaults.date === fixtureDate && uploadDefaults.defaultDate === fixtureDate,
  JSON.stringify({ ...uploadDefaults, fixtureDate }),
);
const storedUpload = await page.evaluate(() => new Promise((resolve, reject) => {
  const req = indexedDB.open("starlit-letters", 1);
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const all = db.transaction("photos", "readonly").objectStore("photos").getAll();
    all.onerror = () => reject(all.error);
    all.onsuccess = () => resolve(all.result.map((row) => ({ caption: row.caption, date: row.date, defaultDate: row.defaultDate, hasBlob: row.blob instanceof Blob, hasAdded: Number.isFinite(row.added) })));
  };
}));
check(
  "the first IndexedDB write persists title, date, reset default and blob as separate fields",
  storedUpload.length === 1 && storedUpload[0].caption === "" && storedUpload[0].date === fixtureDate && storedUpload[0].defaultDate === fixtureDate && storedUpload[0].hasBlob && storedUpload[0].hasAdded,
  JSON.stringify({ ...storedUpload, fixtureDate }),
);
const advice = await page.locator(".upload-advice").textContent();
check("the photo panel explains the ten-photo recommendation and the new 16-photo export tradeoff", advice.includes("建议选 10 张") && advice.includes("最多 16 张") && advice.includes("全部都会展示") && advice.includes("文件越大"), advice);
await page.click("#btnStudio");
await page.waitForFunction(() => !document.querySelector("#panel").classList.contains("closed"));
await page.waitForSelector("#memoryManagerGrid .xw-memory-card");
const albumLimit = await page.locator("#memoryManagerCount").innerText();
check("the memory album shows the new 16-photo capacity", /^\s*\d+\s*\/\s*16\s*$/.test(albumLimit) && albumLimit.includes("/ 16"), albumLimit);
await page.fill("#memoryManagerGrid [data-photo-caption]", "一起看过的雪");
await page.press("#memoryManagerGrid [data-photo-caption]", "Enter");
await page.waitForFunction(() => window.__starlit.photos[0].caption === "一起看过的雪");
check("a memory caption can be rewritten", await page.evaluate(() => window.__starlit.photos[0].caption === "一起看过的雪"));
await page.fill("#memoryManagerGrid [data-photo-date]", "2025-01-02");
await page.waitForFunction(() => window.__starlit.photos[0].date === "2025.01.02");
const albumDate = await page.evaluate(() => {
  const p = window.__starlit.photos[0];
  return { caption: p.caption, date: p.date, defaultDate: p.defaultDate };
});
check(
  "the album date control edits the date independently and keeps the file-date default for restore",
  albumDate.caption === "一起看过的雪" && albumDate.date === "2025.01.02" && albumDate.defaultDate === fixtureDate,
  JSON.stringify(albumDate),
);
await page.click("#btnPanelClose");
await page.waitForTimeout(300);
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await page.waitForFunction(() => window.__starlit.photos.length === 1, null, { timeout: 15000 });
const restored = await page.evaluate(() => ({ caption: window.__starlit.photos[0].caption, date: window.__starlit.photos[0].date, defaultDate: window.__starlit.photos[0].defaultDate, demo: window.__starlit.photos[0].demo, wishes: window.__starlit.wishes.length }));
check("photo, caption and wish survive a reload", restored.caption === "一起看过的雪" && !restored.demo && restored.wishes === 2, JSON.stringify(restored));
check(
  "the edited title and date come back as two independent fields after reload",
  restored.caption === "一起看过的雪" && restored.date === "2025.01.02" && restored.defaultDate === fixtureDate,
  JSON.stringify(restored),
);

await page.evaluate(() => { window.__starlit.state.autoRotate = false; });
await page.waitForTimeout(400);
await page.screenshot({ path: join(shots, "06-my-photo-1440.png") });

// ── the focused-photo note dialog: prefilled, cancel, restore defaults, save ──
await page.evaluate(() => {
  const s = window.__starlit;
  window.__qaPhotoCanvasBefore = s.photos[0].paperCanvas;
  s.focusPhoto(s.photos[0]);
});
await page.waitForTimeout(800);
const dockBeforeEdit = await page.evaluate(() => {
  const s = window.__starlit;
  return {
    focused: s.state.focused === s.photos[0],
    dockHidden: document.querySelector("#photoDock").hidden,
    editHidden: document.querySelector("#photoEdit").hidden,
    caption: document.querySelector("#photoDockCaption").textContent,
    placeholder: document.querySelector("#photoDockCaption").classList.contains("is-placeholder"),
    meta: document.querySelector("#photoDockMeta").textContent,
  };
});
check(
  "a focused user photo shows its edited title and date with an edit control",
  dockBeforeEdit.focused && !dockBeforeEdit.dockHidden && !dockBeforeEdit.editHidden && dockBeforeEdit.caption === "一起看过的雪" && !dockBeforeEdit.placeholder && dockBeforeEdit.meta.includes("2025.01.02"),
  JSON.stringify(dockBeforeEdit),
);
await page.click("#photoEdit");
await page.waitForFunction(() => document.querySelector("#photoMetaModal").classList.contains("open"));
await page.waitForTimeout(350);
const dialogOpen = await page.evaluate(() => {
  const modal = document.querySelector("#photoMetaModal");
  const d = modal.querySelector(".xw-photo-meta").getBoundingClientRect();
  return {
    focused: window.__starlit.state.focused === window.__starlit.photos[0],
    dockHidden: document.querySelector("#photoDock").hidden,
    focusedId: document.activeElement?.id,
    captionValue: document.querySelector("#photoMetaCaption").value,
    dateValue: document.querySelector("#photoMetaDate").value,
    counter: document.querySelector("#photoMetaCaptionCount").textContent,
    dialog: { left: Math.round(d.left), right: Math.round(d.right), top: Math.round(d.top), bottom: Math.round(d.bottom) },
    overflowX: modal.scrollWidth > modal.clientWidth,
  };
});
check(
  "the photo dock's edit control opens a prefilled paper dialog without closing the focused photo",
  dialogOpen.focused && !dialogOpen.dockHidden && dialogOpen.focusedId === "photoMetaCaption" && dialogOpen.captionValue === "一起看过的雪" && dialogOpen.dateValue === "2025-01-02" && dialogOpen.counter === "6 / 28" && dialogOpen.dialog.left >= 0 && dialogOpen.dialog.right <= 1440 && dialogOpen.dialog.top >= 0 && dialogOpen.dialog.bottom <= 900 && !dialogOpen.overflowX,
  JSON.stringify(dialogOpen),
);
await page.screenshot({ path: join(shots, "06b-photo-meta-editor-1440.png") });
await page.evaluate(() => {
  const input = document.querySelector("#photoMetaDate");
  input.value = "10000-01-01";
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.click('#photoMetaForm button[type="submit"]');
await page.waitForTimeout(140);
const invalidDate = await page.evaluate(() => {
  const error = document.querySelector("#photoMetaError");
  return {
    modalOpen: document.querySelector("#photoMetaModal").classList.contains("open"),
    errorHidden: error.hidden,
    errorText: error.textContent,
    date: window.__starlit.photos[0].date,
    focusedId: document.activeElement?.id,
  };
});
check(
  "an out-of-range non-empty date keeps the dialog open with an inline explanation and saves nothing",
  invalidDate.modalOpen && !invalidDate.errorHidden && invalidDate.errorText.includes("0001") && invalidDate.date === "2025.01.02" && invalidDate.focusedId === "photoMetaDate",
  JSON.stringify(invalidDate),
);
await page.fill("#photoMetaCaption", "😀".repeat(29));
const emojiClamp = await page.evaluate(() => {
  const input = document.querySelector("#photoMetaCaption");
  const chars = Array.from(input.value);
  return { length: chars.length, allEmoji: chars.every((ch) => ch === "😀"), counter: document.querySelector("#photoMetaCaptionCount").textContent };
});
check(
  "the title field accepts 28 emoji code points (not 14 UTF-16 units) and clamps the 29th",
  emojiClamp.length === 28 && emojiClamp.allEmoji && emojiClamp.counter === "28 / 28",
  JSON.stringify(emojiClamp),
);
await page.fill("#photoMetaCaption", "不该保存的题字");
await page.click("#photoMetaModal [data-xw-close].btn-ghost");
await page.waitForFunction(() => !document.querySelector("#photoMetaModal").classList.contains("open"));
await page.waitForTimeout(320);
const cancelledEdit = await page.evaluate(() => ({
  caption: window.__starlit.photos[0].caption,
  date: window.__starlit.photos[0].date,
  focused: window.__starlit.state.focused === window.__starlit.photos[0],
  focusedId: document.activeElement?.id,
}));
check(
  "cancelling the note dialog discards the draft and returns to the still-focused photo",
  cancelledEdit.caption === "一起看过的雪" && cancelledEdit.date === "2025.01.02" && cancelledEdit.focused && cancelledEdit.focusedId === "photoEdit",
  JSON.stringify(cancelledEdit),
);
await page.click("#photoEdit");
await page.waitForFunction(() => document.querySelector("#photoMetaModal").classList.contains("open"));
await page.waitForTimeout(200);
await page.click("#photoMetaReset");
const resetPreview = await page.evaluate(() => ({
  caption: document.querySelector("#photoMetaCaption").value,
  date: document.querySelector("#photoMetaDate").value,
  counter: document.querySelector("#photoMetaCaptionCount").textContent,
}));
check(
  "restore defaults clears the title, puts back the file date and resets the counter before saving",
  resetPreview.caption === "" && resetPreview.date === fixtureDate.replaceAll(".", "-") && resetPreview.counter === "0 / 28",
  JSON.stringify({ ...resetPreview, fixtureDate }),
);
await page.click('#photoMetaForm button[type="submit"]');
await page.waitForFunction((d) => {
  const p = window.__starlit.photos[0];
  return p.caption === "" && p.date === d;
}, fixtureDate, { timeout: 5000 });
await page.waitForTimeout(450);
const resetSaved = await page.evaluate(() => {
  const s = window.__starlit;
  const p = s.photos[0];
  return {
    caption: p.caption,
    date: p.date,
    defaultDate: p.defaultDate,
    focused: s.state.focused === p,
    dockCaption: document.querySelector("#photoDockCaption").textContent,
    placeholder: document.querySelector("#photoDockCaption").classList.contains("is-placeholder"),
    meta: document.querySelector("#photoDockMeta").textContent,
  };
});
check(
  "saving the restored defaults leaves a clean date-only photo with the placeholder in the dock",
  resetSaved.caption === "" && resetSaved.date === fixtureDate && resetSaved.defaultDate === fixtureDate && resetSaved.focused && resetSaved.dockCaption === "未命名的回忆" && resetSaved.placeholder && resetSaved.meta.includes(fixtureDate),
  JSON.stringify(resetSaved),
);
await page.click("#photoEdit");
await page.waitForFunction(() => document.querySelector("#photoMetaModal").classList.contains("open"));
await page.waitForTimeout(200);
await page.fill("#photoMetaDate", "");
await page.click('#photoMetaForm button[type="submit"]');
await page.waitForFunction(() => window.__starlit.photos[0].date === "", null, { timeout: 5000 });
await page.waitForTimeout(350);
const clearedDate = await page.evaluate(() => {
  const p = window.__starlit.photos[0];
  return { date: p.date, defaultDate: p.defaultDate, placeholderStillAvailable: p.caption === "", dockMeta: document.querySelector("#photoDockMeta").textContent, focused: window.__starlit.state.focused === p };
});
check(
  "clearing the date hides it from the dock while keeping the restorable default",
  clearedDate.date === "" && clearedDate.defaultDate === fixtureDate && clearedDate.placeholderStillAvailable && clearedDate.focused && clearedDate.dockMeta === "我的回忆",
  JSON.stringify(clearedDate),
);
await page.click("#photoEdit");
await page.waitForFunction(() => document.querySelector("#photoMetaModal").classList.contains("open"));
await page.waitForTimeout(200);
await page.fill("#photoMetaCaption", "  雪夜里的我们  ");
await page.fill("#photoMetaDate", "2025-12-24");
const draftCounter = await page.evaluate(() => document.querySelector("#photoMetaCaptionCount").textContent);
check("the title counter follows what is being typed", draftCounter === "6 / 28", draftCounter);
await page.click('#photoMetaForm button[type="submit"]');
await page.waitForFunction(() => {
  const p = window.__starlit.photos[0];
  return p.caption === "雪夜里的我们" && p.date === "2025.12.24";
}, null, { timeout: 5000 });
await page.waitForTimeout(500);
const savedEdit = await page.evaluate(() => {
  const s = window.__starlit;
  const p = s.photos[0];
  return {
    caption: p.caption,
    date: p.date,
    defaultDate: p.defaultDate,
    focused: s.state.focused === p,
    modalOpen: s.state.modalOpen,
    dockCaption: document.querySelector("#photoDockCaption").textContent,
    dockPlaceholder: document.querySelector("#photoDockCaption").classList.contains("is-placeholder"),
    dockMeta: document.querySelector("#photoDockMeta").textContent,
    redrawn: p.paperCanvas !== window.__qaPhotoCanvasBefore && p.material.map?.image === p.paperCanvas,
    focusedId: document.activeElement?.id,
  };
});
check(
  "saving a custom title and date normalises them, redraws the polaroid and updates the dock at once",
  savedEdit.caption === "雪夜里的我们" && savedEdit.date === "2025.12.24" && savedEdit.defaultDate === fixtureDate && savedEdit.focused && !savedEdit.modalOpen && savedEdit.dockCaption === "雪夜里的我们" && !savedEdit.dockPlaceholder && savedEdit.dockMeta.includes("2025.12.24") && savedEdit.redrawn && savedEdit.focusedId === "photoEdit",
  JSON.stringify(savedEdit),
);
const gestureEditGuard = await page.evaluate(async () => {
  const s = window.__starlit;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const p = s.photos[0];
  s.simulateHands([]);
  s.focusPhoto(null);
  await wait(750);
  const projected = p.mesh.position.clone().project(s.camera);
  const u = projected.x * 0.5 + 0.5;
  const v = -projected.y * 0.5 + 0.5;
  s.simulateHands([{ gesture: "pinch", x: u, y: v, pinchX: u, pinchY: v, openness: 1.9, pinch: 0.2 }]);
  await wait(140);
  const opened = s.state.focused === p && s.pinchFocus.owned === p;
  const editBtn = document.querySelector("#photoEdit");
  editBtn.focus();
  editBtn.click();
  await wait(120);
  const dialogOpen = document.querySelector("#photoMetaModal").classList.contains("open") && s.state.modalOpen;
  s.simulateHands([]);
  await wait(180);
  const releasedUnderDialog = { focusedSame: s.state.focused === p, modalOpen: s.state.modalOpen, pinchActive: s.pinchFocus.active, dockHidden: document.querySelector("#photoDock").hidden };
  document.querySelector("#photoMetaModal [data-xw-close].btn-ghost").click();
  await wait(340);
  const afterCancel = { focusedSame: s.state.focused === p, modalOpen: s.state.modalOpen, pinchActive: s.pinchFocus.active, dockHidden: document.querySelector("#photoDock").hidden, focusedId: document.activeElement?.id };
  return { opened, dialogOpen, releasedUnderDialog, afterCancel };
});
check(
  "a gesture-owned photo stays behind the note dialog even if the hand leaves, and cancel returns focus to its edit control",
  gestureEditGuard.opened && gestureEditGuard.dialogOpen && gestureEditGuard.releasedUnderDialog.focusedSame && gestureEditGuard.releasedUnderDialog.modalOpen && gestureEditGuard.releasedUnderDialog.pinchActive === false && !gestureEditGuard.releasedUnderDialog.dockHidden && gestureEditGuard.afterCancel.focusedSame && !gestureEditGuard.afterCancel.modalOpen && gestureEditGuard.afterCancel.pinchActive === false && !gestureEditGuard.afterCancel.dockHidden && gestureEditGuard.afterCancel.focusedId === "photoEdit",
  JSON.stringify(gestureEditGuard),
);
await page.keyboard.press("Escape");
await page.waitForTimeout(350);
await page.click("#btnStudio");
await page.waitForFunction(() => !document.querySelector("#panel").classList.contains("closed"));
await page.waitForSelector("#memoryManagerGrid .xw-memory-card");
await page.waitForTimeout(350);
const syncedManager = await page.evaluate(() => {
  const grid = document.querySelector("#memoryManagerGrid");
  const cap = grid.querySelector("[data-photo-caption]");
  const date = grid.querySelector("[data-photo-date]");
  return { captionValue: cap.value, dateValue: date.value, dateType: date.type, gridOverflowX: grid.scrollWidth > grid.clientWidth };
});
check(
  "the album manager reflects a title and date saved from the dock dialog",
  syncedManager.captionValue === "雪夜里的我们" && syncedManager.dateValue === "2025-12-24" && syncedManager.dateType === "date" && !syncedManager.gridOverflowX,
  JSON.stringify(syncedManager),
);
await page.screenshot({ path: join(shots, "06c-photo-album-manager-1440.png") });
await page.click("#btnPanelClose");
await page.waitForTimeout(300);
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await page.waitForFunction(() => window.__starlit.photos.length === 1, null, { timeout: 15000 });
const persistedAfterDialog = await page.evaluate(() => {
  const p = window.__starlit.photos[0];
  return { caption: p.caption, date: p.date, defaultDate: p.defaultDate };
});
check(
  "title and date saved from the dock dialog survive another reload as independent fields",
  persistedAfterDialog.caption === "雪夜里的我们" && persistedAfterDialog.date === "2025.12.24" && persistedAfterDialog.defaultDate === fixtureDate,
  JSON.stringify(persistedAfterDialog),
);

// A gift exported while the edited photo exists really carries the new title/date offline.
const editedGiftPath = join(artifacts, "deliverables", "星愿来信-回忆礼物-已编辑.html");
mkdirSync(join(artifacts, "deliverables"), { recursive: true });
await page.click("#btnPostcard");
await page.waitForFunction(() => document.querySelector("#exportModal").classList.contains("open"));
const editedGiftDownload = page.waitForEvent("download", { timeout: 60000 });
await page.click('[data-export="gift-html"]');
await (await editedGiftDownload).saveAs(editedGiftPath);
await page.waitForFunction(() => {
  const box = document.querySelector("#exportResult");
  return box && !box.hidden && !!box.querySelector(".xw-gift-result__open");
}, null, { timeout: 10000 });
await page.keyboard.press("Escape");
await page.waitForTimeout(300);
const editedGiftContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const editedGiftPage = await editedGiftContext.newPage();
const editedGiftErrors = [];
editedGiftPage.on("pageerror", (e) => editedGiftErrors.push(e.message));
editedGiftPage.on("console", (m) => { if (m.type() === "error") editedGiftErrors.push(m.text()); });
await editedGiftPage.goto(`${pathToFileURL(editedGiftPath).href}?debug=1&skipintro=1&qa=edited-gift`, { waitUntil: "load", timeout: 30000 });
await editedGiftPage.waitForFunction(() => window.__starlit && window.__STARLIT_GIFT_BOOT__?.phase === "ready" && document.body.classList.contains("is-ready"), null, { timeout: 40000 });
const editedGiftState = await editedGiftPage.evaluate(() => {
  const s = window.__starlit;
  const p = s.photos[0];
  s.state.autoRotate = false;
  s.focusPhoto(p);
  return { count: s.photos.length, caption: p.caption, date: p.date, demo: p.demo, giftMode: document.body.classList.contains("gift-mode") };
});
await editedGiftPage.waitForTimeout(600);
const editedGiftDock = await editedGiftPage.evaluate(() => ({
  focused: window.__starlit.state.focused === window.__starlit.photos[0],
  editHidden: document.querySelector("#photoEdit").hidden,
  caption: document.querySelector("#photoDockCaption").textContent,
  meta: document.querySelector("#photoDockMeta").textContent,
}));
check(
  "a gift exported after editing carries the custom title and date, renders them read-only, and hides the editor offline",
  editedGiftState.count === 1 && !editedGiftState.demo && editedGiftState.giftMode && editedGiftState.caption === "雪夜里的我们" && editedGiftState.date === "2025.12.24" && editedGiftDock.focused && editedGiftDock.editHidden && editedGiftDock.caption === "雪夜里的我们" && editedGiftDock.meta.includes("2025.12.24") && editedGiftErrors.length === 0,
  JSON.stringify({ editedGiftState, editedGiftDock, editedGiftErrors: editedGiftErrors.slice(0, 2), bytes: statSync(editedGiftPath).size }),
);
await editedGiftPage.screenshot({ path: join(shots, "06d-edited-gift-readonly-1280.png") });
await editedGiftContext.close();

await page.click("#btnStudio");
await page.waitForFunction(() => !document.querySelector("#panel").classList.contains("closed"));
await page.waitForSelector("#memoryManagerGrid .xw-memory-card");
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
const balancedState = await page.evaluate(() => {
  const s = window.__starlit;
  return {
    points: s.particles.geometry.attributes.position.count,
    boughs: s.boughField.count,
    altar: s.starAltar.counts.total,
    faunaActors: s.winterFauna.activeCount,
  };
});
check(
  "quality change rebuilds boughs, altar and fauna together without leaving a stale high-tier layer",
  balancedState.points === 43000 && balancedState.boughs === 16000 && balancedState.altar === 8200 && balancedState.faunaActors === 5 && errors.length === 0,
  JSON.stringify({ ...balancedState, errors: errors.slice(0, 2) }),
);
await page.selectOption("#qualitySelect", "auto");
await page.waitForTimeout(350);
await page.locator("label.switch").click();
const ar = await page.evaluate(() => window.__starlit.state.autoRotate);
check("auto-rotate preference is controllable", ar === false, String(ar));
await page.locator("label.switch").click();
await page.click("#btnPanelClose");
await page.waitForTimeout(250);

// ── exports: three postcards, two star films and the gift, captured as real downloads ──
const deliver = join(artifacts, "deliverables");
mkdirSync(deliver, { recursive: true });
function pngSize(file) {
  const b = readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}
async function exportOne(selector, filename, kind, timeout = kind === "film" ? 110000 : 50000) {
  const p = page.waitForEvent("download", { timeout });
  await page.click(selector);
  const d = await p;
  const target = join(deliver, filename);
  await d.saveAs(target);
  await page.waitForFunction((k) => {
    const box = document.querySelector("#exportResult");
    return box && !box.hidden && (k === "image" ? !!box.querySelector("img") : k === "gift" ? !!box.querySelector(".xw-gift-result__open") : !!box.querySelector("video"));
  }, kind, { timeout: 10000 });
  return { target, bytes: statSync(target).size };
}
async function exportTrackedFilm(selector, filename) {
  const dl = page.waitForEvent("download", { timeout: 110000 });
  await page.click(selector);
  await page.waitForFunction(() => window.__starlit.state.film?.active === true && window.__starlit.state.film?.beat === "entrance", null, { timeout: 10000 });
  await page.waitForFunction(() => { const f = window.__starlit.state.film; return f?.active && f.beat === "entrance" && f.elapsed > 1.15; }, null, { timeout: 15000 });
  const entranceEarly = await page.evaluate(() => {
    const s = window.__starlit, f = s.state.film;
    return { beat: f.beat, elapsed: +f.elapsed.toFixed(2), introElapsed: +s.state.introElapsed.toFixed(2), introLive: s.state.intro < 1 && s.state.introElapsed < s.state.introDuration - 0.001, altarLive: s.starAltar.getState().live, altarVisible: s.starAltar.getState().visible, treeGrow: +s.particleUniforms.uIntro.value.toFixed(3), firstPhotoReveal: +s.photos[0].introReveal.toFixed(3), mode: s.state.mode, duration: f.duration, hasWish: f.hasWish };
  });
  await page.waitForFunction(() => { const f = window.__starlit.state.film; return f?.active && f.beat === "entrance" && f.elapsed > 3.6; }, null, { timeout: 20000 });
  const entranceGrow = await page.evaluate(() => {
    const s = window.__starlit, f = s.state.film;
    return { elapsed: +f.elapsed.toFixed(2), introLive: s.state.intro < 1, altarLive: s.starAltar.getState().live, treeGrow: +s.particleUniforms.uIntro.value.toFixed(3), wake: +s.starAltar.uniforms.uWake.value.toFixed(3) };
  });
  await page.waitForFunction(() => { const f = window.__starlit.state.film; return f?.active && f.beat === "showcase" && f.photoIndex >= 0; }, null, { timeout: 20000 });
  const showcase = await page.evaluate(() => {
    const s = window.__starlit, f = s.state.film, sch = f.schedule;
    return { beat: f.beat, photoIndex: f.photoIndex, count: f.photoCount, mode: s.state.mode, focusedNull: s.state.focused === null, showcaseStart: sch.showcaseStart, showcaseEnd: sch.showcaseEnd, slot: sch.slot, holdRatio: sch.holdRatio };
  });
  await page.waitForFunction(() => { const f = window.__starlit.state.film; return f?.active && f.beat === "wish" && f.elapsed > f.phaseStart + 0.25; }, null, { timeout: 70000 });
  const wishSpot = await page.evaluate(() => {
    const s = window.__starlit, f = s.state.film;
    return { beat: f.beat, elapsed: +f.elapsed.toFixed(2), wishDuration: f.schedule.wishDuration, hasWish: f.schedule.hasWish, mode: s.state.mode, filmWish: +s.state.filmWish.toFixed(3), status: document.querySelector("#filmStatus").textContent };
  });
  const sampleFinaleTilt = async (at) => {
    await page.waitForFunction((rel) => {
      const f = window.__starlit.state.film;
      return f?.active && f.beat === "finale" && f.elapsed - f.phaseStart >= rel;
    }, at, { timeout: 15000 });
    return page.evaluate(() => {
      const s = window.__starlit, f = s.state.film, cam = s.camera.position;
      // controls.target is fixed at (0, 0.6, 0) for both film orientations until export restores it.
      const dx = cam.x, dy = cam.y - 0.6, dz = cam.z;
      const radius = Math.hypot(dx, dy, dz);
      const polar = Math.acos(Math.max(-1, Math.min(1, dy / radius))) * 180 / Math.PI;
      const azimuth = Math.atan2(dx, dz) * 180 / Math.PI;
      return {
        rel: +(f.elapsed - f.phaseStart).toFixed(3),
        elapsed: +f.elapsed.toFixed(3),
        beat: f.beat,
        mode: s.state.mode,
        mix: +s.state.mix.toFixed(3),
        filmWish: +s.state.filmWish.toFixed(3),
        polar: +polar.toFixed(3),
        azimuth: +azimuth.toFixed(3),
        radius: +radius.toFixed(3),
      };
    });
  };
  const tiltEarly = await sampleFinaleTilt(0.1);
  const tiltMid = await sampleFinaleTilt(1.0);
  await page.waitForFunction(() => { const f = window.__starlit.state.film; return f?.active && f.beat === "finale" && f.elapsed > f.phaseStart + 1.8; }, null, { timeout: 25000 });
  const finale = await page.evaluate(() => {
    const s = window.__starlit, f = s.state.film;
    return { beat: f.beat, elapsed: +f.elapsed.toFixed(2), finaleStart: f.schedule.finaleStart, finaleDuration: f.schedule.finaleDuration, totalDuration: f.schedule.totalDuration, mode: s.state.mode, filmWish: s.state.filmWish, status: document.querySelector("#filmStatus").textContent };
  });
  const tiltFlat = await sampleFinaleTilt(2.15);
  const tiltHold = await sampleFinaleTilt(4.2);
  const azimuthDelta = ((((tiltHold.azimuth - tiltFlat.azimuth) % 360) + 540) % 360) - 180;
  const tilt = {
    early: tiltEarly,
    mid: tiltMid,
    flat: tiltFlat,
    hold: tiltHold,
    radiusRatio: +(tiltFlat.radius / tiltEarly.radius).toFixed(4),
    midRadiusRatio: +(tiltMid.radius / tiltEarly.radius).toFixed(4),
    polarDrift: +(tiltHold.polar - tiltFlat.polar).toFixed(3),
    azimuthDelta: +azimuthDelta.toFixed(3),
  };
  const d = await dl;
  const target = join(deliver, filename);
  await d.saveAs(target);
  await page.waitForFunction(() => {
    const box = document.querySelector("#exportResult");
    return box && !box.hidden && !!box.querySelector("video");
  }, null, { timeout: 10000 });
  const status = await page.locator("#exportStatus").innerText();
  const done = await page.locator("#exportResult .xw-export-done").innerText();
  return { target, bytes: statSync(target).size, entranceEarly, entranceGrow, showcase, wishSpot, finale, tilt, status, done };
}
function finaleTiltPasses(t, finaleDuration) {
  if (!t?.early || !t?.mid || !t?.flat || !t?.hold) return false;
  return [t.early, t.mid, t.flat, t.hold].every((p) => p.beat === "finale") &&
    t.early.rel >= 0.1 && t.early.polar > 78 && t.early.polar < 90 &&
    t.mid.rel >= 1.0 && t.mid.polar >= 48 && t.mid.polar <= 68 && t.midRadiusRatio >= 1.06 &&
    t.flat.rel >= 2.15 && t.flat.polar >= 24 && t.flat.polar <= 25 && t.radiusRatio >= 1.20 && t.radiusRatio <= 1.25 &&
    t.flat.mode === "galaxy" && t.flat.mix >= 0.98 &&
    t.hold.rel >= 4.2 && t.hold.rel < finaleDuration - 0.7 && t.hold.mode === "galaxy" && Math.abs(t.hold.filmWish) <= 0.01 &&
    Math.abs(t.polarDrift) <= 0.4 && Math.abs(t.azimuthDelta) >= 1 && Math.abs(t.azimuthDelta) <= 5;
}

// Export from galaxy mode on purpose: the landscape tree card must still be its own
// clean, composed picture (and the live galaxy state must survive the export intact).
await page.evaluate(() => { const s = window.__starlit; s.state.autoRotate = false; s.setMode("galaxy"); });
await page.waitForFunction(() => window.__starlit.state.mode === "galaxy" && window.__starlit.state.mix > 0.98, null, { timeout: 8000 });
await page.waitForTimeout(350);
await page.click("#btnPostcard");
await page.waitForFunction(() => document.querySelector("#exportModal").classList.contains("open"));
const exportCards = await page.evaluate(() => [...document.querySelectorAll("#exportModal [data-export]")].map((b) => ({ id: b.dataset.export, title: b.querySelector("b")?.textContent || "", small: b.querySelector("small")?.textContent || "" })));
const expectedExportIds = ["postcard-landscape-tree", "postcard-landscape-galaxy", "postcard-portrait", "film-landscape", "film-portrait", "gift-html"];
check(
  "the export panel offers two designed landscape postcards, the unchanged portrait card, both films and the HTML gift",
  JSON.stringify(exportCards.map((c) => c.id)) === JSON.stringify(expectedExportIds) &&
    exportCards[0].title.includes("圣诞树") && exportCards[0].small.includes("流星") && exportCards[0].small.includes("烟花") &&
    exportCards[1].title.includes("星河") &&
    exportCards[3].small.includes("含星坛入场") && exportCards[3].small.includes("38.4 秒"),
  JSON.stringify(exportCards),
);
await page.screenshot({ path: join(shots, "08-export-panel-1440.png") });
const postcardTree = await exportOne('[data-export="postcard-landscape-tree"]', "星愿来信-明信片-横版-圣诞树.png", "image");
const postcardTreeSize = pngSize(postcardTree.target);
check("landscape tree postcard downloads as a 2400×1500 PNG", postcardTree.bytes > 1500000 && postcardTreeSize.width === 2400 && postcardTreeSize.height === 1500, JSON.stringify({ bytes: postcardTree.bytes, ...postcardTreeSize }));
await page.screenshot({ path: join(shots, "09-postcard-tree-result-1440.png") });
const postcardGalaxy = await exportOne('[data-export="postcard-landscape-galaxy"]', "星愿来信-明信片-横版-星河.png", "image");
const postcardGalaxySize = pngSize(postcardGalaxy.target);
check("landscape galaxy postcard downloads as a 2400×1500 PNG", postcardGalaxy.bytes > 1500000 && postcardGalaxySize.width === 2400 && postcardGalaxySize.height === 1500, JSON.stringify({ bytes: postcardGalaxy.bytes, ...postcardGalaxySize }));
const postcardPortrait = await exportOne('[data-export="postcard-portrait"]', "星愿来信-明信片-竖版.png", "image");
const postcardPortraitSize = pngSize(postcardPortrait.target);
check("the approved portrait postcard still downloads at 1350×1688 PNG", postcardPortrait.bytes > 350000 && postcardPortraitSize.width === 1350 && postcardPortraitSize.height === 1688, JSON.stringify({ bytes: postcardPortrait.bytes, ...postcardPortraitSize }));
const postcardStateAfter = await page.evaluate(() => ({ mode: window.__starlit.state.mode, mix: +window.__starlit.state.mix.toFixed(3), scatterPulse: window.__starlit.state.scatterPulse, exporting: window.__starlit.state.exporting, activePulse: +window.__starlit.particleUniforms.uFlash.value.toFixed(3) }));
check(
  "exporting the landscape cards from galaxy mode leaves the live galaxy state intact without a scatter flash",
  postcardStateAfter.mode === "galaxy" && postcardStateAfter.mix > 0.9 && postcardStateAfter.scatterPulse < 0.01 && postcardStateAfter.activePulse < 0.01 && !postcardStateAfter.exporting,
  JSON.stringify(postcardStateAfter),
);

const filmL = await exportTrackedFilm('[data-export="film-landscape"]', "星愿来信-星动短片-横版.mp4");
check(
  "landscape starfilm records the real star-altar entrance first: the altar is live, the tree is still growing, and the 8.4s prologue precedes the photo cards",
  filmL.entranceEarly.beat === "entrance" && filmL.entranceEarly.mode === "tree" && filmL.entranceEarly.introLive && filmL.entranceEarly.altarLive && filmL.entranceEarly.altarVisible && filmL.entranceEarly.treeGrow < 0.05 &&
    filmL.entranceGrow.elapsed >= 3.5 && filmL.entranceGrow.elapsed < 8.4 && filmL.entranceGrow.introLive && filmL.entranceGrow.altarLive && filmL.entranceGrow.treeGrow > 0.05 && filmL.entranceGrow.treeGrow < 0.999 &&
    filmL.showcase.beat === "showcase" && filmL.showcase.mode === "tree" && filmL.showcase.focusedNull && filmL.showcase.photoIndex >= 0 && filmL.showcase.count === 10 && filmL.showcase.showcaseStart === 8.4 &&
    Math.abs(filmL.showcase.slot - 1.697) < 1e-9 && filmL.showcase.showcaseEnd === 25.37 && filmL.showcase.holdRatio === 0.58 &&
    filmL.wishSpot.beat === "wish" && filmL.wishSpot.hasWish && filmL.wishSpot.wishDuration === 2.35 && filmL.wishSpot.mode === "tree" && filmL.wishSpot.status.includes("星梢") &&
    filmL.finale.beat === "finale" && filmL.finale.mode === "galaxy" && filmL.finale.filmWish === 0 && filmL.finale.status.includes("星河终章") &&
    filmL.finale.finaleStart === 33.02 && filmL.finale.finaleDuration === 5.4 && filmL.finale.totalDuration === 38.42,
  JSON.stringify({ entranceEarly: filmL.entranceEarly, entranceGrow: filmL.entranceGrow, showcase: filmL.showcase, wishSpot: filmL.wishSpot, finale: filmL.finale }),
);
check(
  "landscape starfilm finale tilts to the 24.3° top-down plateau, pulls back 1.23× and keeps orbiting slowly before the fade",
  finaleTiltPasses(filmL.tilt, filmL.finale.finaleDuration),
  JSON.stringify(filmL.tilt),
);
check("landscape starfilm downloads as an MP4 with ten photos and the new 38.4s runtime", filmL.bytes > 1000000 && /38\.4 秒/.test(filmL.status) && /38\.4 秒里/.test(filmL.done) && /10 张回忆/.test(filmL.done), `${filmL.bytes} bytes · ${filmL.status} · ${filmL.done}`);
await page.screenshot({ path: join(shots, "10-starfilm-result-1440.png") });

const filmP = await exportTrackedFilm('[data-export="film-portrait"]', "星愿来信-星动短片-竖版.mp4");
check(
  "portrait starfilm follows the same new timeline: live star-altar entrance, slower photo hold, wish star and galaxy finale",
  filmP.entranceEarly.beat === "entrance" && filmP.entranceEarly.mode === "tree" && filmP.entranceEarly.introLive && filmP.entranceEarly.altarLive && filmP.entranceEarly.treeGrow < 0.05 &&
    filmP.showcase.beat === "showcase" && filmP.showcase.photoIndex >= 0 && filmP.showcase.showcaseStart === 8.4 && Math.abs(filmP.showcase.slot - 1.697) < 1e-9 && filmP.showcase.holdRatio === 0.58 &&
    filmP.wishSpot.beat === "wish" && filmP.wishSpot.wishDuration === 2.35 && filmP.wishSpot.mode === "tree" &&
    filmP.finale.beat === "finale" && filmP.finale.mode === "galaxy" && filmP.finale.filmWish === 0 &&
    filmP.finale.finaleStart === 33.02 && filmP.finale.finaleDuration === 5.4 && filmP.finale.totalDuration === 38.42,
  JSON.stringify({ entranceEarly: filmP.entranceEarly, showcase: filmP.showcase, wishSpot: filmP.wishSpot, finale: filmP.finale }),
);
check(
  "portrait starfilm finale uses the same 5.4s 24.3° plateau, 1.23× pullback and slow orbit hold",
  finaleTiltPasses(filmP.tilt, filmP.finale.finaleDuration),
  JSON.stringify(filmP.tilt),
);
check("portrait starfilm downloads as an MP4 with ten photos and the same 38.4s runtime", filmP.bytes > 500000 && /38\.4 秒/.test(filmP.status) && /38\.4 秒里/.test(filmP.done) && /10 张回忆/.test(filmP.done), `${filmP.bytes} bytes · ${filmP.status} · ${filmP.done}`);
const gift = await exportOne('[data-export="gift-html"]', "星愿来信-回忆礼物.html", "gift");
check("the self-contained HTML memory gift downloads from the keep-the-night panel", gift.bytes > 20000000, `${gift.bytes} bytes`);
await page.screenshot({ path: join(shots, "10b-gift-result-1440.png") });
await page.keyboard.press("Escape");
await page.waitForTimeout(250);
check("the export flow leaves the renderer in a live state", await page.evaluate(() => !window.__starlit.state.exporting && !window.__starlit.state.film && window.__starlit.renderer.domElement.width >= innerWidth));
check("no runtime errors across desktop interactions", errors.length === 0, errors.slice(0, 3).join(" | "));
const external = [...new Set(requests.filter((u) => !u.startsWith(base) && !u.startsWith("blob:") && !u.startsWith("data:")))];
check("no third-party network requests at runtime", external.length === 0, external.slice(0, 3).join(" | "));
// The shorter no-wish timeline is selected from the real wishes list at dialog
// open time. (The no-wish 1.0s wish beat itself is covered by the film schedule tests.)
const wishBackup = await page.evaluate(() => {
  const s = window.__starlit;
  return s.wishes.filter((w) => !w.demo).map((w) => ({ ...w }));
});
await page.evaluate(() => {
  const w = window.__starlit.wishes;
  for (let i = w.length - 1; i >= 0; i--) if (!w[i].demo) w.splice(i, 1);
});
await page.click("#btnPostcard");
await page.waitForFunction(() => document.querySelector("#exportModal").classList.contains("open"));
const noWishMeta = await page.evaluate(() => ({
  meta: document.querySelector("#exportModal [data-film-meta]")?.textContent || "",
  hasWish: window.__starlit.wishes.some((w) => !w.demo),
}));
check(
  "without any user-written wish the export panel advertises the shorter 37.1s starfilm",
  noWishMeta.hasWish === false && noWishMeta.meta.includes("37.1 秒") && noWishMeta.meta.includes("含星坛入场"),
  JSON.stringify(noWishMeta),
);
await page.keyboard.press("Escape");
await page.waitForTimeout(220);
await page.evaluate((saved) => { window.__starlit.wishes.push(...saved); }, wishBackup);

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
  points: window.__starlit.particles.geometry.attributes.position.count,
  boughs: window.__starlit.boughField.count,
  altar: window.__starlit.starAltar.getState().steady && window.__starlit.starAltar.group.visible,
}));
check("mobile hero has no horizontal overflow", mobileLayout.scrollW === mobileLayout.innerW, JSON.stringify({ w: mobileLayout.scrollW }));
check("mobile toolbar stays inside the viewport", mobileLayout.toolbar.left >= 0 && mobileLayout.toolbar.right <= 390 && mobileLayout.toolbar.bottom <= 844);
check(
  "the 390px stage keeps the balanced bough field and steady star altar",
  mobileLayout.points === 43000 && mobileLayout.boughs === 16000 && mobileLayout.altar,
  JSON.stringify({ points: mobileLayout.points, boughs: mobileLayout.boughs, altar: mobileLayout.altar }),
);
const mobileStardust = await mobile.evaluate(() => {
  const s = window.__starlit;
  const ui = ["#brand", "#titleBlock", "#toolbar", "#topbar", "#countdown"].map((sel) => ({ sel, r: document.querySelector(sel).getBoundingClientRect() })).filter((x) => x.r.width && x.r.height);
  const hits = [];
  let onScreen = 0;
  for (const m of s.stardustView.motes) {
    const r = m.button.getBoundingClientRect();
    if (r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight) onScreen++;
    for (const { sel, r: u } of ui) if (r.left < u.right - 2 && r.right > u.left + 2 && r.top < u.bottom - 2 && r.bottom > u.top + 2) hits.push(m.data.id + ":" + sel);
  }
  return { count: s.stardustView.motes.length, onScreen, hits, live: s.stardustView.live, hidden: document.querySelector("#stardustLayer").hidden };
});
check(
  "all eight stardust spirits fit the 390px screen without covering the phone UI",
  mobileStardust.count === 8 && mobileStardust.onScreen === 8 && mobileStardust.hits.length === 0 && mobileStardust.live && !mobileStardust.hidden,
  JSON.stringify(mobileStardust),
);
await mobile.screenshot({ path: join(shots, "11-hero-390.png") });

// phone: upload, focus, edit title & date; dock and modal fit inside 390×844
await mobile.setInputFiles("#inputPhotos", fixture);
await mobile.waitForFunction(() => window.__starlit.photos.length === 1 && !window.__starlit.photos[0].demo, null, { timeout: 15000 });
await mobile.waitForTimeout(500);
await mobile.evaluate(() => { const s = window.__starlit; s.state.autoRotate = false; s.focusPhoto(s.photos[0]); });
await mobile.waitForTimeout(800);
const mobileDock = await mobile.evaluate(() => {
  const box = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
  const cap = document.querySelector("#photoDockCaption");
  const meta = document.querySelector("#photoDockMeta");
  return {
    scrollW: document.documentElement.scrollWidth,
    dock: box("#photoDock"), edit: box("#photoEdit"), close: box("#photoClose"), prev: box("#photoPrev"), next: box("#photoNext"),
    editHidden: document.querySelector("#photoEdit").hidden,
    caption: cap.textContent, captionPlaceholder: cap.classList.contains("is-placeholder"), captionClipped: cap.scrollWidth > cap.clientWidth,
    meta: meta.textContent, metaDisplay: getComputedStyle(meta).display, metaVisible: meta.getBoundingClientRect().width > 0,
  };
});
check(
  "on a 390px phone the focused photo dock exposes the edit control, keeps its title readable and still shows the date",
  mobileDock.scrollW === 390 && mobileDock.dock.left >= 0 && mobileDock.dock.right <= 390 && mobileDock.dock.bottom <= 844 && !mobileDock.editHidden && mobileDock.edit.left >= 0 && mobileDock.edit.right <= 390 && mobileDock.caption === "未命名的回忆" && mobileDock.captionPlaceholder && !mobileDock.captionClipped && mobileDock.metaDisplay !== "none" && mobileDock.metaVisible && mobileDock.meta.includes(fixtureDate),
  JSON.stringify(mobileDock),
);
await mobile.screenshot({ path: join(shots, "11b-photo-dock-390.png") });
await mobile.click("#photoEdit");
await mobile.waitForFunction(() => document.querySelector("#photoMetaModal").classList.contains("open"));
await mobile.waitForTimeout(350);
const mobileDialog = await mobile.evaluate(() => {
  const box = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
  return { scrollW: document.documentElement.scrollWidth, dialog: box(".xw-photo-meta"), title: box("#photoMetaTitle"), caption: box("#photoMetaCaption"), date: box("#photoMetaDate"), reset: box("#photoMetaReset"), submit: box('#photoMetaForm button[type="submit"]'), focusedId: document.activeElement?.id, captionValue: document.querySelector("#photoMetaCaption").value, dateValue: document.querySelector("#photoMetaDate").value };
});
check(
  "the title & date editor fits inside a 390px phone with its fields, restore link and save control reachable",
  mobileDialog.scrollW === 390 && mobileDialog.focusedId === "photoMetaCaption" && mobileDialog.captionValue === "" && mobileDialog.dateValue === fixtureDate.replaceAll(".", "-") && ["dialog", "title", "caption", "date", "reset", "submit"].every((k) => mobileDialog[k].left >= 0 && mobileDialog[k].right <= 390 && mobileDialog[k].top >= 0 && mobileDialog[k].bottom <= 844),
  JSON.stringify(mobileDialog),
);
await mobile.screenshot({ path: join(shots, "11c-photo-meta-editor-390.png") });
await mobile.fill("#photoMetaCaption", "掌心里的雪");
await mobile.fill("#photoMetaDate", "2025-12-25");
await mobile.click('#photoMetaForm button[type="submit"]');
await mobile.waitForFunction(() => { const p = window.__starlit.photos[0]; return p.caption === "掌心里的雪" && p.date === "2025.12.25"; }, null, { timeout: 5000 });
await mobile.waitForTimeout(500);
const mobileEdited = await mobile.evaluate(() => {
  const s = window.__starlit; const p = s.photos[0];
  return { caption: p.caption, date: p.date, focused: s.state.focused === p, dockCaption: document.querySelector("#photoDockCaption").textContent, dockMeta: document.querySelector("#photoDockMeta").textContent, captionClipped: document.querySelector("#photoDockCaption").scrollWidth > document.querySelector("#photoDockCaption").clientWidth, scrollW: document.documentElement.scrollWidth };
});
check(
  "saving from the phone editor updates the focused photo and its dock without horizontal overflow",
  mobileEdited.caption === "掌心里的雪" && mobileEdited.date === "2025.12.25" && mobileEdited.focused && mobileEdited.dockCaption === "掌心里的雪" && mobileEdited.dockMeta.includes("2025.12.25") && !mobileEdited.captionClipped && mobileEdited.scrollW === 390,
  JSON.stringify(mobileEdited),
);
await mobile.screenshot({ path: join(shots, "11d-photo-meta-saved-390.png") });
await mobile.keyboard.press("Escape");
await mobile.waitForTimeout(350);
await mobile.click("#btnStudio");
await mobile.waitForFunction(() => !document.querySelector("#panel").classList.contains("closed"));
await mobile.waitForTimeout(450);
const sheet = await mobile.evaluate(() => { const p = document.querySelector("#panel").getBoundingClientRect(); return { top: p.top, bottom: p.bottom, left: p.left, right: p.right, scrollW: document.documentElement.scrollWidth }; });
check("mobile studio opens as a contained bottom sheet", sheet.top >= 0 && sheet.bottom <= 844 && sheet.left >= 0 && sheet.right <= 390 && sheet.scrollW === 390, JSON.stringify({ top: Math.round(sheet.top), bottom: Math.round(sheet.bottom) }));
const mobileAlbum = await mobile.evaluate(() => {
  const grid = document.querySelector("#memoryManagerGrid");
  const cap = grid.querySelector("[data-photo-caption]");
  const date = grid.querySelector("[data-photo-date]");
  return { gridOverflowX: grid.scrollWidth > grid.clientWidth, cap: cap.value, date: date.value, dateType: date.type, scrollW: document.documentElement.scrollWidth };
});
check(
  "the phone album sheet shows the saved title and date inputs without overflowing its grid",
  mobileAlbum.cap === "掌心里的雪" && mobileAlbum.date === "2025-12-25" && mobileAlbum.dateType === "date" && !mobileAlbum.gridOverflowX && mobileAlbum.scrollW === 390,
  JSON.stringify(mobileAlbum),
);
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

// ── legacy local rows (pre-v1.7) migrate on boot; explicit empty dates stay empty ──
const legacyContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const legacyPage = await legacyContext.newPage();
const legacyErrors = [];
legacyPage.on("pageerror", (e) => legacyErrors.push(e.message));
legacyPage.on("console", (m) => { if (m.type() === "error") legacyErrors.push(m.text()); });
await legacyPage.goto(`${base}/?skipintro=1&debug=1&qa=legacy`, { waitUntil: "load" });
await legacyPage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await legacyPage.waitForFunction(() => window.__starlit.photos.length === 10);
const fixtureBase64 = readFileSync(fixture).toString("base64");
await legacyPage.evaluate(async (b64) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: "image/jpeg" });
  await new Promise((resolve, reject) => {
    const req = indexedDB.open("starlit-letters", 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("photos", "readwrite");
      const store = tx.objectStore("photos");
      store.put({ id: "legacy-auto", blob, caption: "2024.05.06", added: new Date(2024, 4, 7, 12).getTime() });
      store.put({ id: "legacy-custom", blob, caption: "旧日的雪", added: new Date(2024, 1, 3, 12).getTime() });
      store.put({ id: "new-cleared", blob, caption: "只留标题", date: "", defaultDate: "2024.06.01", added: new Date(2024, 5, 2, 12).getTime() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("transaction aborted"));
    };
  });
}, fixtureBase64);
await legacyPage.reload({ waitUntil: "load" });
await legacyPage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await legacyPage.waitForFunction(() => window.__starlit.photos.length === 3, null, { timeout: 15000 });
const migratedRows = () => legacyPage.evaluate(() => window.__starlit.photos.map((p) => ({ id: p.id, caption: p.caption, date: p.date, defaultDate: p.defaultDate })));
const migratedOnce = await migratedRows();
const expectedMigrated = [
  { id: "legacy-custom", caption: "旧日的雪", date: "2024.02.03", defaultDate: "2024.02.03" },
  { id: "legacy-auto", caption: "", date: "2024.05.06", defaultDate: "2024.05.06" },
  { id: "new-cleared", caption: "只留标题", date: "", defaultDate: "2024.06.01" },
];
check(
  "legacy IndexedDB rows migrate on boot: auto-date titles split, custom titles keep an upload-date fallback, explicit empty dates stay hidden",
  JSON.stringify(migratedOnce) === JSON.stringify(expectedMigrated) && legacyErrors.length === 0,
  JSON.stringify({ migratedOnce, legacyErrors: legacyErrors.slice(0, 2) }),
);
await legacyPage.reload({ waitUntil: "load" });
await legacyPage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await legacyPage.waitForFunction(() => window.__starlit.photos.length === 3, null, { timeout: 15000 });
const migratedTwice = await migratedRows();
check(
  "the legacy migration is idempotent across a second reload",
  JSON.stringify(migratedTwice) === JSON.stringify(expectedMigrated) && legacyErrors.length === 0,
  JSON.stringify({ migratedTwice, legacyErrors: legacyErrors.slice(0, 2) }),
);
await legacyContext.close();

// ── first-visit film: meteor → frost sigil → spiral ribbon → fir → UI ───────
const introContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const introPage = await introContext.newPage();
const introErrors = [];
introPage.on("pageerror", (e) => introErrors.push(e.message));
introPage.on("console", (m) => { if (m.type() === "error") introErrors.push(m.text()); });
await introPage.goto(`${base}/?debug=1&intro=1&qa=intro`, { waitUntil: "load" });
await introPage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await introPage.waitForFunction(() => window.__starlit.state.introElapsed >= 0.95, null, { timeout: 15000 });
const early = await introPage.evaluate(() => {
  const s = window.__starlit;
  return {
    elapsed: s.state.introElapsed, intro: s.state.intro,
    seen: sessionStorage.getItem("xw-intro-seen"),
    waiting: document.body.classList.contains("intro-waiting"),
    brandVisibility: getComputedStyle(document.querySelector("#brand")).visibility,
    skipVisible: !document.querySelector("#introSkip").hidden,
    photosVisible: s.photos.filter((p) => p.mesh.visible).length,
    activeMeteors: s.meteorField.activeCount,
    treeGrown: s.particles.material.uniforms.uIntro.value,
    altar: s.starAltar.getState(),
    altarFx: { live: s.starAltar.uniforms.uLive.value, ripple: s.starAltar.uniforms.uRipple.value, wake: s.starAltar.uniforms.uWake.value, gather: s.starAltar.uniforms.uGather.value, settle: s.starAltar.uniforms.uSettle.value, fade: s.starAltar.uniforms.uFade.value },
  };
});
check(
  "first visit opens on a frost comet with the editorial UI still waiting",
  early.elapsed > 0.5 && early.elapsed < 2.5 && early.waiting && early.brandVisibility === "hidden" && early.skipVisible && early.treeGrown < 0.02,
  JSON.stringify(early),
);
await introPage.screenshot({ path: join(shots, "15-intro-comet-1440.png") });
check(
  "the opening is a live silver star-altar ritual",
  early.altar.live && !early.altar.steady && early.altar.visible && early.altarFx.live > 0.999 && early.altarFx.settle < 0.05 && early.altarFx.ripple < 0.05 && early.altarFx.wake < 0.05,
  JSON.stringify({ altar: { live: early.altar.live, steady: early.altar.steady, fx: early.altarFx, visible: early.altar.visible } }),
);
const altarSpectrum = [];
for (const [at, name] of [[1.62, "15-intro-sigil-1440.png"], [2.35, "15-intro-altar-bloom-1440.png"], [3.55, "15-intro-altar-ripples-1440.png"], [4.25, "15-intro-spiral-1440.png"], [5.0, "15-intro-boughs-1440.png"], [6.15, "15-intro-crown-1440.png"], [7.35, "15-intro-reveal-1440.png"]]) {
  await introPage.waitForFunction((threshold) => window.__starlit.state.introElapsed >= threshold, at, { timeout: 20000 });
  const phase = await introPage.evaluate(() => {
    const s = window.__starlit;
    return { at: +s.state.introElapsed.toFixed(2), live: s.starAltar.getState().live, ripple: +s.starAltar.uniforms.uRipple.value.toFixed(3), wake: +s.starAltar.uniforms.uWake.value.toFixed(3), gather: +s.starAltar.uniforms.uGather.value.toFixed(3), settle: +s.starAltar.uniforms.uSettle.value.toFixed(3), points: s.particles.geometry.attributes.position.count, boughs: s.boughField.count };
  });
  altarSpectrum.push(phase);
  await introPage.screenshot({ path: join(shots, name) });
}
check(
  "the star altar rises, gathers gold dust and settles toward its steady hand-off during the film",
  altarSpectrum.every((p) => p.live && p.points === 82000 && p.boughs === 30000) &&
    altarSpectrum[1].ripple > 0.95 && altarSpectrum[1].settle < 0.05 && altarSpectrum[2].wake > 0.2 &&
    altarSpectrum[4].gather > 0.02 &&
    altarSpectrum.at(-1).settle > 0.5,
  JSON.stringify(altarSpectrum),
);
const reveal = await introPage.evaluate(() => ({
  elapsed: window.__starlit.state.introElapsed,
  intro: window.__starlit.state.intro,
  revealed: document.body.classList.contains("intro-revealed"),
  brandVisibility: getComputedStyle(document.querySelector("#brand")).visibility,
  titleOpacity: Number(getComputedStyle(document.querySelector("#titleBlock")).opacity),
  photos: window.__starlit.photos.filter((p) => p.mesh.visible).length,
}));
check(
  "title and toolbar wake only after the crown has lit the tree",
  reveal.revealed && reveal.intro < 1 && reveal.brandVisibility === "visible" && reveal.photos === 10,
  JSON.stringify(reveal),
);
await introPage.waitForFunction(() => window.__starlit.state.intro >= 1, null, { timeout: 12000 });
const finished = await introPage.evaluate(() => ({
  intro: window.__starlit.state.intro,
  seen: sessionStorage.getItem("xw-intro-seen"),
  skipClass: document.body.classList.contains("skip-intro"),
  active: document.body.classList.contains("intro-active"),
  altarSteady: window.__starlit.starAltar.getState().steady && window.__starlit.starAltar.group.visible && window.__starlit.starAltar.uniforms.uSettle.value > 0.999 && window.__starlit.starAltar.uniforms.uRipple.value < 0.001,
}));
check("the frost film completes cleanly, settles the star altar and marks the visit", finished.intro === 1 && finished.seen === "1" && finished.skipClass && !finished.active && finished.altarSteady, JSON.stringify(finished));
await introPage.evaluate(() => window.__starlit.replayIntro());
await introPage.waitForFunction(() => window.__starlit.state.introElapsed >= 0.95, null, { timeout: 5000 });
const replaying = await introPage.evaluate(() => ({
  intro: window.__starlit.state.intro, elapsed: window.__starlit.state.introElapsed,
  waiting: document.body.classList.contains("intro-waiting"), skipVisible: !document.querySelector("#introSkip").hidden,
  altarRestarted: window.__starlit.starAltar.getState().live && !window.__starlit.starAltar.getState().steady && window.__starlit.starAltar.uniforms.uLive.value > 0.999 && window.__starlit.starAltar.uniforms.uSettle.value < 0.05 && window.__starlit.starAltar.getState().elapsed < 1.5,
}));
check("the Experience setting can replay the film, including the silver circle waking again", replaying.intro < 0.3 && replaying.waiting && replaying.skipVisible && replaying.altarRestarted, JSON.stringify(replaying));
await introPage.click("#introSkip");
await introPage.waitForFunction(() => window.__starlit.state.intro >= 1 && !document.body.classList.contains("intro-waiting"), null, { timeout: 3000 });
await introPage.waitForFunction(() => {
  const s = window.__starlit;
  return s.starAltar.getState().steady && s.starAltar.uniforms.uSettle.value > 0.999;
}, null, { timeout: 2500 });
const skipped = await introPage.evaluate(() => ({
  intro: window.__starlit.state.intro,
  brandVisibility: getComputedStyle(document.querySelector("#brand")).visibility,
  skipHidden: document.querySelector("#introSkip").hidden,
  altarSteady: window.__starlit.starAltar.getState().steady && window.__starlit.starAltar.group.visible && window.__starlit.starAltar.uniforms.uSettle.value > 0.999 && window.__starlit.starAltar.uniforms.uLive.value < 0.001,
}));
check("skip returns the full interface immediately, with the star altar settled", skipped.intro === 1 && skipped.brandVisibility === "visible" && skipped.skipHidden && skipped.altarSteady, JSON.stringify(skipped));
await introPage.goto(`${base}/?debug=1&qa=intro-revisit`, { waitUntil: "load" });
await introPage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
const revisit = await introPage.evaluate(() => ({ intro: window.__starlit.state.intro, skipClass: document.body.classList.contains("skip-intro") }));
check("repeat visit in the same session skips the intro", revisit.intro === 1 && revisit.skipClass, JSON.stringify(revisit));
check("no runtime errors during the intro", introErrors.length === 0, introErrors.join(" | "));
await introContext.close();

// ── the same film on a phone: glass controls stay inside the viewport ─────────
const phoneIntro = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const phonePage = await phoneIntro.newPage();
const phoneErrors = [];
phonePage.on("pageerror", (e) => phoneErrors.push(e.message));
await phonePage.goto(`${base}/?debug=1&intro=1&qa=mobile-intro`, { waitUntil: "load" });
await phonePage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await phonePage.waitForFunction(() => window.__starlit.state.introElapsed >= 3.2, null, { timeout: 15000 });
const phoneIntroState = await phonePage.evaluate(() => {
  const skip = document.querySelector("#introSkip").getBoundingClientRect();
  const s = window.__starlit;
  return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, skip: { left: skip.left, right: skip.right, top: skip.top, bottom: skip.bottom }, intro: s.state.intro, altarLive: s.starAltar.getState().live && s.starAltar.group.visible, points: s.particles.geometry.attributes.position.count };
});
check(
  "mobile intro has no overflow, a live star altar and its skip control reachable",
  phoneIntroState.scrollW === phoneIntroState.innerW && phoneIntroState.skip.left >= 0 && phoneIntroState.skip.right <= 390 && phoneIntroState.skip.top >= 0 && phoneIntroState.skip.bottom <= 844 && phoneIntroState.intro < 1 && phoneIntroState.altarLive && phoneIntroState.points === 43000,
  JSON.stringify(phoneIntroState),
);
await phonePage.screenshot({ path: join(shots, "15-intro-mobile-spiral-390.png") });
await phonePage.keyboard.press("Escape");
await phonePage.waitForFunction(() => window.__starlit.state.intro >= 1, null, { timeout: 3000 });
await phonePage.waitForTimeout(650);
await phonePage.screenshot({ path: join(shots, "15-hero-mobile-final-390.png") });
check("mobile intro can be skipped without runtime errors", phoneErrors.length === 0, phoneErrors.join(" | "));
await phoneIntro.close();

// ── reduced motion: a complete static altar / deer pose, no film ──────────────
const calmContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
const calmPage = await calmContext.newPage();
const calmErrors = [];
calmPage.on("pageerror", (e) => calmErrors.push(e.message));
calmPage.on("console", (m) => { if (m.type() === "error") calmErrors.push(m.text()); });
await calmPage.goto(`${base}/?debug=1&qa=reduced`, { waitUntil: "load" });
await calmPage.waitForFunction(() => window.__starlit && document.body.classList.contains("is-ready"));
await calmPage.waitForTimeout(450);
const calm = await calmPage.evaluate(() => {
  const s = window.__starlit;
  return {
    intro: s.state.intro,
    altar: { ...s.starAltar.getState(), settleU: s.starAltar.uniforms.uSettle.value, liveU: s.starAltar.uniforms.uLive.value },
    altarVisible: s.starAltar.group.visible,
    fauna: s.winterFauna.group.visible,
    points: s.particles.geometry.attributes.position.count,
    boughs: s.boughField.count,
  };
});
check(
  "reduced motion skips the film but still shows a complete frozen star altar, gilded deer and full boughs",
  calm.intro === 1 && calm.altar.steady && calm.altar.reduced && calm.altar.quality === "balanced" && calm.altar.settleU > 0.999 && calm.altar.liveU < 0.001 && calm.altarVisible && calm.fauna && calm.points === 43000 && calm.boughs === 16000,
  JSON.stringify(calm),
);
await calmPage.screenshot({ path: join(shots, "17-reduced-motion-1440.png") });
check("reduced-motion scene builds without runtime errors", calmErrors.length === 0, calmErrors.join(" | "));
await calmContext.close();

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

// ── the exported memory gift, opened straight from disk (file://), offline ────
const giftErrors = [];
const giftExternal = [];
const giftPage = await camBrowser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
giftPage.on("pageerror", (e) => giftErrors.push("pageerror: " + e.message));
giftPage.on("console", (m) => { if (m.type() === "error") giftErrors.push("console: " + m.text()); });
giftPage.on("request", (r) => { if (!/^(file:|data:|blob:|about:)/.test(r.url())) giftExternal.push(r.url()); });
await giftPage.goto(`${pathToFileURL(gift.target).href}?debug=1&skipintro=1&qa=gift`, { waitUntil: "load", timeout: 30000 });
await giftPage.waitForFunction(() => window.__starlit && window.__STARLIT_GIFT_BOOT__?.phase === "ready" && document.body.classList.contains("is-ready"), null, { timeout: 40000 });
await giftPage.waitForTimeout(500);
const giftBoot = await giftPage.evaluate(() => ({ phase: window.__STARLIT_GIFT_BOOT__.phase, schema: window.__STARLIT_GIFT_BOOT__.schema, error: window.__STARLIT_GIFT_BOOT__.error, appLoaded: window.__STARLIT_GIFT_BOOT__.appLoaded, visionReady: window.__STARLIT_GIFT_BOOT__.visionReady, photos: window.__starlit.photos.length, demons: window.__starlit.photos.filter((p) => p.demo).length, giftClass: document.body.classList.contains("gift-mode") }));
check("the exported HTML memory gift boots straight from disk with its photos and embedded gesture runtime", giftBoot.phase === "ready" && !giftBoot.error && giftBoot.appLoaded && giftBoot.visionReady && giftBoot.photos === 10 && giftBoot.giftClass, JSON.stringify(giftBoot));
if (!(await giftPage.evaluate(() => document.querySelector("#panel").classList.contains("open")))) await giftPage.click("#btnPanel");
await giftPage.waitForTimeout(350);
const giftSurface = await giftPage.evaluate(() => {
  const visible = (sel) => { const e = document.querySelector(sel); return !!e && !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length); };
  const absent = (sel) => !document.querySelector(sel);
  return {
    removed: absent(".upload-zone") && absent("#inputPhotos") && absent("#btnClear") && absent("#btnWish") && absent("#btnPostcard") && absent('label[for="inputMusic"]') && absent('[data-section="export"]'),
    modalHidden: !visible("#exportModal") && !visible("#wishModal"),
    kept: visible("#btnRandom") && visible("#btnBack") && visible("#btnStudio") && visible("#btnPanel") && visible("#btnPlay") && visible("#btnTree") && visible("#qualitySelect") && visible("#autoRotateToggle") && visible("#btnCam"),
    editables: document.querySelectorAll("[contenteditable]").length,
    note: document.querySelector("#secPhotos")?.closest("section")?.querySelector(".note")?.textContent || "",
  };
});
check("the HTML gift is read-only: upload, new-wish, editing and export controls vanish while viewing, music and settings remain", giftSurface.removed && giftSurface.modalHidden && giftSurface.kept && giftSurface.editables === 0 && /只读/.test(giftSurface.note), JSON.stringify(giftSurface));
const giftReview = await giftPage.evaluate(async () => {
  const s = window.__starlit;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  s.focusPhoto(s.photos[0]); await wait(650);
  const opened = { focused: s.state.focused === s.photos[0], dock: !document.querySelector("#photoDock").hidden, caption: document.querySelector("#photoDockCaption").textContent, date: s.photos[0].date, editHidden: document.querySelector("#photoEdit").hidden };
  document.querySelector("#photoEdit").click(); await wait(120);
  const editorBlocked = !document.querySelector("#photoMetaModal").classList.contains("open") && s.photos[0].caption === opened.caption && s.photos[0].date === opened.date;
  document.querySelector("#photoNext").click(); await wait(800);
  const next = s.photos.indexOf(s.state.focused);
  document.querySelector("#photoClose").click(); await wait(800);
  const closed = s.state.focused === null;
  const before = s.wishes.length; const beforeSnapshot = s.wishes.map((w) => w.text).join("|");
  s.openWishDialog(); await wait(250);
  const readerOpen = document.querySelector("#wishReaderModal").classList.contains("open");
  const readerText = document.querySelector("#wishReaderText").textContent;
  document.querySelector("#wishForm")?.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  const readOnly = s.wishes.length === before && s.wishes.map((w) => w.text).join("|") === beforeSnapshot;
  document.querySelector("#wishReaderModal [data-xw-close]")?.click(); await wait(200);
  return { opened, editorBlocked, next, closed, readerOpen, readerText, readOnly };
});
await giftPage.evaluate(() => { document.querySelector("#wishReaderModal.open [data-xw-close]")?.click(); });
await giftPage.waitForTimeout(250);
if (!(await giftPage.evaluate(() => document.querySelector("#panel").classList.contains("open")))) await giftPage.click("#btnPanel");
await giftPage.waitForTimeout(300);
await giftPage.click("#btnRandom"); await giftPage.waitForTimeout(1000);
const randomFocused = await giftPage.evaluate(() => !!window.__starlit.state.focused);
await giftPage.click("#btnBack"); await giftPage.waitForTimeout(800);
const randomBack = await giftPage.evaluate(() => window.__starlit.state.focused === null);
check("the recipient can still pull out a photo, flip to the next, put it back and read existing wishes without changing them", giftReview.opened.focused && giftReview.opened.dock && giftReview.next === 1 && giftReview.closed && randomFocused && randomBack && giftReview.readerOpen && giftReview.readerText.length > 0 && giftReview.readOnly, JSON.stringify({ ...giftReview, randomFocused, randomBack }));
check(
  "the offline gift restores a photo's title and date as two separate fields",
  giftReview.opened.caption === "松间一盏灯" && giftReview.opened.date === "2026.12.23",
  JSON.stringify({ caption: giftReview.opened.caption, date: giftReview.opened.date }),
);
check(
  "the read-only gift hides the title/date editor on a focused photo and refuses to open it even when invoked",
  giftReview.opened.editHidden === true && giftReview.editorBlocked === true,
  JSON.stringify({ editHidden: giftReview.opened.editHidden, editorBlocked: giftReview.editorBlocked }),
);
await giftPage.evaluate(() => { document.querySelector("#wishReaderModal.open [data-xw-close]")?.click(); if (!document.querySelector("#panel").classList.contains("open")) document.querySelector("#btnPanel").click(); });
await giftPage.waitForTimeout(250);
await giftPage.click("#btnPlay");
await giftPage.waitForFunction(() => window.__starlit.music.playing, null, { timeout: 10000 });
const giftMusic = await giftPage.evaluate(() => ({ playing: window.__starlit.music.playing, mode: window.__starlit.music.mode, ctx: window.__starlit.music.ctx?.state, track: document.querySelector("#trackName").textContent }));
check("the embedded original music box and sound effects play in the offline HTML gift", giftMusic.playing && giftMusic.mode === "synth" && giftMusic.ctx === "running" && giftMusic.track.length > 0, JSON.stringify(giftMusic));
await giftPage.click("#btnPlay"); await giftPage.waitForTimeout(200);
await giftPage.locator("#btnCam").scrollIntoViewIfNeeded();
await giftPage.click("#btnCam");
await giftPage.waitForFunction(() => window.__starlit.tracker?.running && document.querySelector("#camStatus").textContent.includes("已就绪"), null, { timeout: 40000 });
const giftCam = await giftPage.evaluate(() => ({ running: !!window.__starlit.tracker?.running, videoW: document.querySelector("#camVideo").videoWidth, status: document.querySelector("#camStatus").textContent, embedded: !!window.__STARLIT_GIFT_RUNTIME__?.wasmFileset?.wasmBinaryPath?.startsWith("blob:") }));
check("the offline gift loads its embedded gesture model and camera only after the recipient opts in", giftCam.running && giftCam.videoW > 0 && giftCam.embedded, JSON.stringify(giftCam));
await giftPage.locator("#btnCam").scrollIntoViewIfNeeded();
await giftPage.click("#btnCam");
await giftPage.waitForFunction(() => window.__starlit.tracker === null, null, { timeout: 10000 });
await giftPage.screenshot({ path: join(shots, "18-gift-offline-1440.png") });
check("the complete file:// gift journey makes zero external requests and no runtime errors", giftExternal.length === 0 && giftErrors.length === 0, JSON.stringify({ external: giftExternal.slice(0, 2), errors: giftErrors.slice(0, 2) }));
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
  calmErrors,
  camErrors,
  giftErrors,
  artifacts: { screenshots: shots, downloads: join(artifacts, "deliverables") },
};
writeFileSync(join(artifacts, "qa-report.json"), JSON.stringify(report, null, 2));
console.log(`\n${report.passed}/${results.length} checks passed` + (failures ? ` — ${failures} FAILED` : ""));
if (failures) process.exitCode = 1;
