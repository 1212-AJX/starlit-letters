/**
 * Starlit Memories · 冬夜拾光 — original demo gallery.
 *
 * createDemoMemories() returns ten hand-painted winter keepsakes, each drawn
 * from scratch with Canvas2D. There are no images, fonts, network requests or
 * third-party libraries involved: every sky, bough, snowflake, glow and grain
 * is generated locally and synchronously, so the canvases are ready the moment
 * the function returns. All randomness is seeded, so every visit paints the
 * same ten pictures.
 *
 *   import { createDemoMemories } from "./demo-gallery.js";
 *   const memories = createDemoMemories();
 *   // [{ canvas, caption, date, alt }, ...] — canvas: HTMLCanvasElement (640×480 or 480×640)
 */

const TAU = Math.PI * 2;

/* ====================================================================== *
 *  Palette — frost blue, snow white, candle gold, berry red, ink night.
 * ====================================================================== */
const C = {
  ink0: "#040916", ink1: "#081327", ink2: "#10223e", ink3: "#1b3554", ink4: "#2a4e70",
  frost0: "#c2e0f7", frost1: "#8fbfe4", frost2: "#5f93ba", frost3: "#3b678c",
  snow: "#f7fbff", snowBlue: "#cfe2f2", snowShade: "#7c9fbe",
  gold0: "#fff0c9", gold1: "#ffd085", gold2: "#f0a44c", gold3: "#b96b31",
  berry0: "#f06a76", berry1: "#c73852", berry2: "#99223e", berry3: "#65152d",
  pine0: "#061521", pine1: "#0d2637", pine2: "#18404f", pine3: "#2e6070",
};

/* ====================================================================== *
 *  Small utilities: seeded randomness, colour handling, canvas layers.
 * ====================================================================== */
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rr = (rng, a, b) => a + (b - a) * rng();
const pick = (rng, arr) => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];

const _rgb = new Map();
function rgbOf(hex) {
  let c = _rgb.get(hex);
  if (!c) {
    let h = String(hex).replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    _rgb.set(hex, c);
  }
  return c;
}
function rgba(hex, a) {
  const [r, g, b] = rgbOf(hex);
  return `rgba(${r},${g},${b},${clamp(a).toFixed(4)})`;
}
function mix(hexA, hexB, t) {
  const a = rgbOf(hexA), b = rgbOf(hexB);
  return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
}

function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
function layer(w, h) {
  const c = makeCanvas(w, h);
  return { c, g: c.getContext("2d") };
}
function lgrad(g, x0, y0, x1, y1, stops) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) gr.addColorStop(clamp(o), c);
  return gr;
}
function rgrad(g, x, y, r0, r1, stops) {
  const gr = g.createRadialGradient(x, y, r0, x, y, r1);
  for (const [o, c] of stops) gr.addColorStop(clamp(o), c);
  return gr;
}
function rrPath(g, x, y, w, h, r) {
  const q = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  g.beginPath();
  g.moveTo(x + q, y);
  g.lineTo(x + w - q, y);
  g.quadraticCurveTo(x + w, y, x + w, y + q);
  g.lineTo(x + w, y + h - q);
  g.quadraticCurveTo(x + w, y + h, x + w - q, y + h);
  g.lineTo(x + q, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - q);
  g.lineTo(x, y + q);
  g.quadraticCurveTo(x, y, x + q, y);
  g.closePath();
}

/**
 * Draw something on a transparent twin of the target canvas and composite it
 * back. blur > 0 downsamples the twin and stretches it home again — a real
 * optical blur that works in every Canvas2D implementation (no ctx.filter).
 */
function layerBlit(ctx, blur, draw, alpha = 1, op = "source-over") {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const l = layer(w, h);
  draw(l.g, l.c);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = op;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (blur > 0.4) {
    const k = Math.min(20, Math.max(2, blur / 1.3));
    const tw = Math.max(1, Math.round(w / k)), th = Math.max(1, Math.round(h / k));
    const small = layer(tw, th);
    small.g.imageSmoothingEnabled = true;
    small.g.imageSmoothingQuality = "high";
    small.g.drawImage(l.c, 0, 0, tw, th);
    ctx.drawImage(small.c, 0, 0, w, h);
  } else {
    ctx.drawImage(l.c, 0, 0);
  }
  ctx.restore();
}

/* ====================================================================== *
 *  Light, atmosphere & snow.
 * ====================================================================== */
function glow(g, x, y, r, hex, a = 0.6, mode = "screen", squash = 1) {
  g.save();
  g.globalCompositeOperation = mode;
  g.translate(x, y);
  g.scale(1, squash);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
  gr.addColorStop(0, rgba(hex, a));
  gr.addColorStop(0.22, rgba(hex, a * 0.72));
  gr.addColorStop(0.5, rgba(hex, a * 0.3));
  gr.addColorStop(0.8, rgba(hex, a * 0.07));
  gr.addColorStop(1, rgba(hex, 0));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.fill();
  g.restore();
}

function bokehDisc(g, x, y, r, hex, a = 0.35) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, rgba(hex, a * 0.52));
  gr.addColorStop(0.55, rgba(hex, a * 0.48));
  gr.addColorStop(0.82, rgba(hex, a * 0.78));
  gr.addColorStop(0.93, rgba(hex, a));
  gr.addColorStop(1, rgba(hex, 0));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function sparkle(g, x, y, len, hex = "#f4f8ff", a = 0.8) {
  g.save();
  g.globalCompositeOperation = "screen";
  g.lineCap = "round";
  for (const [dx, dy, k] of [[1, 0, 1], [0, 1, 0.72]]) {
    g.strokeStyle = lgrad(g, x - dx * len, y - dy * len, x + dx * len, y + dy * len, [
      [0, rgba(hex, 0)], [0.5, rgba(hex, a)], [1, rgba(hex, 0)],
    ]);
    g.lineWidth = Math.max(0.7, len * 0.075 * k);
    g.beginPath();
    g.moveTo(x - dx * len, y - dy * len);
    g.lineTo(x + dx * len, y + dy * len);
    g.stroke();
  }
  glow(g, x, y, len * 0.65, hex, a * 0.6, "screen");
  g.restore();
}

function starfield(g, rng, { x0 = 0, y0 = 0, x1 = 640, y1 = 480, count = 120, big = 7, alpha = 1, maxR = 1.5, warm = 0.22 } = {}) {
  g.save();
  for (let i = 0; i < count; i++) {
    const x = rr(rng, x0, x1), y = rr(rng, y0, y1);
    const r = 0.3 + Math.pow(rng(), 3.2) * maxR;
    const t = rng();
    const col = t < 0.62 ? "#f3f8ff" : t < 0.62 + warm ? "#ffe9c2" : "#bcd9f5";
    const a = alpha * (0.25 + Math.pow(rng(), 1.5) * 0.68);
    g.fillStyle = rgba(col, a);
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    if (r > maxR * 0.66) {
      glow(g, x, y, 7 + r * 6, col, a * 0.3, "screen");
      if (big > 0 && r > maxR * 0.86) {
        sparkle(g, x, y, 3.5 + rng() * 5, col, a * 0.65);
        big--;
      }
    }
  }
  g.restore();
}

/** Soft snow crystals: tiny crisp specks mixed with larger out-of-focus discs. */
function snowfall(g, rng, o = {}) {
  const {
    count = 120, x0 = 0, y0 = 0, x1 = g.canvas.width, y1 = g.canvas.height,
    rMin = 0.35, rMax = 1.9, alpha = 0.85, tint = "#eef6ff", wind = 0, soft = 1,
  } = o;
  g.save();
  g.lineCap = "round";
  for (let i = 0; i < count; i++) {
    const x = rr(rng, x0, x1), y = rr(rng, y0, y1);
    const r = rMin + (rMax - rMin) * Math.pow(rng(), 2.5);
    const a = alpha * (0.32 + rng() * 0.62);
    const big = (r - rMin) / (rMax - rMin);
    if (big > 0.45 && soft > 0) {
      const rad = r * 1.65;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, rgba(tint, a * 0.95));
      gr.addColorStop(0.38, rgba(tint, a * 0.8));
      gr.addColorStop(0.72, rgba(tint, a * 0.22));
      gr.addColorStop(1, rgba(tint, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, rad, 0, TAU);
      g.fill();
    } else {
      g.fillStyle = rgba(tint, a);
      g.beginPath();
      g.arc(x, y, Math.max(0.3, r), 0, TAU);
      g.fill();
      if (wind) {
        g.strokeStyle = rgba(tint, a * 0.4);
        g.lineWidth = Math.max(0.5, r * 0.8);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + wind * r * 2.4, y + r * 1.6);
        g.stroke();
      }
    }
  }
  g.restore();
}

/** Big near-lens bokeh flakes (drawn on a separate pass so they float in front). */
function bokehFlakes(g, rng, { count = 10, x0 = 0, y0 = 0, x1 = g.canvas.width, y1 = g.canvas.height, rMin = 4, rMax = 11, alpha = 0.3, tint = "#e8f3ff" } = {}) {
  layerBlit(g, 2.6, (gg) => {
    for (let i = 0; i < count; i++) {
      const x = rr(rng, x0, x1), y = rr(rng, y0, y1), r = rr(rng, rMin, rMax);
      const a = alpha * rr(rng, 0.55, 1);
      const gr = gg.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, rgba(tint, a * 0.42));
      gr.addColorStop(0.62, rgba(tint, a * 0.34));
      gr.addColorStop(0.88, rgba(tint, a * 0.62));
      gr.addColorStop(1, rgba(tint, 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.arc(x, y, r, 0, TAU);
      gg.fill();
    }
  }, 1, "screen");
}

/** Low, drifting veils of mist / cloud. */
function mist(g, rng, o = {}) {
  const {
    x0 = 0, x1 = g.canvas.width, y0 = 100, y1 = 160, count = 8,
    rxMin = 70, rxMax = 170, ryMin = 5, ryMax = 14, color = "#9bbddc",
    alpha = 0.2, blur = 9, mode = "screen", tilt = 0.08,
  } = o;
  layerBlit(g, blur, (gg) => {
    for (let i = 0; i < count; i++) {
      const cx = rr(rng, x0, x1), cy = rr(rng, y0, y1), rx = rr(rng, rxMin, rxMax), ry = rr(rng, ryMin, ryMax);
      const a = alpha * rr(rng, 0.45, 1);
      gg.save();
      gg.translate(cx, cy);
      gg.rotate(rr(rng, -tilt, tilt));
      gg.scale(1, ry / rx);
      const gr = gg.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, rgba(color, a));
      gr.addColorStop(0.45, rgba(color, a * 0.55));
      gr.addColorStop(1, rgba(color, 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.arc(0, 0, rx, 0, TAU);
      gg.fill();
      gg.restore();
    }
  }, 1, mode);
}

function crescent(g, x, y, r, dx, dy, color = "#fff3d6", alpha = 1) {
  layerBlit(g, 0.6, (gg) => {
    gg.fillStyle = rgba(color, alpha);
    gg.beginPath();
    gg.arc(x, y, r, 0, TAU);
    gg.fill();
    gg.globalCompositeOperation = "destination-out";
    gg.beginPath();
    gg.arc(x + dx, y + dy, r * 1.0, 0, TAU);
    gg.fill();
  }, 1, "source-over");
}

/** Pale, out-of-focus specks lying on snow. */
function snowGlints(g, rng, { x0, y0, x1, y1, count = 60, alpha = 0.55, hex = "#f5fbff" }) {
  g.save();
  for (let i = 0; i < count; i++) {
    const x = rr(rng, x0, x1), y = rr(rng, y0, y1);
    const a = alpha * rr(rng, 0.25, 0.9);
    g.fillStyle = rgba(hex, a);
    g.beginPath();
    g.arc(x, y, rr(rng, 0.35, 1.15), 0, TAU);
    g.fill();
    if (rng() < 0.14) sparkle(g, x, y, rr(rng, 2.2, 4.6), hex, a * 0.8);
  }
  g.restore();
}

/* ====================================================================== *
 *  Distant mountains.
 * ====================================================================== */
function mountainRange(g, rng, o = {}) {
  const {
    x0 = 0, x1 = 640, baseY = 320, height = 80, peaks = 4, jag = 0.3,
    top = "#213c5c", bottom = "#10233f", snowCol = C.snowBlue, snow = 0.5,
    lightSide = -1, bottomPad = 130,
  } = o;
  const span = (x1 - x0) / peaks;
  const nodes = [{ x: x0, y: baseY }];
  for (let i = 0; i < peaks; i++) {
    const sx = x0 + span * i;
    nodes.push({
      x: sx + span * (0.2 + rng() * 0.28),
      y: baseY - height * (0.5 + rng() * 0.5) * (i === 0 || i === peaks - 1 ? 0.82 : 1),
      peak: true,
    });
    nodes.push({ x: sx + span * (0.74 + rng() * 0.18), y: baseY - height * (0.06 + rng() * 0.16) });
  }
  nodes.push({ x: x1 + 4, y: baseY });
  const pts = [];
  const sd = rng() * 50;
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const steps = Math.max(4, Math.round((b.x - a.x) / 4));
    for (let k = 0; k < steps; k++) {
      const u = k / steps;
      const x = lerp(a.x, b.x, u);
      let y = lerp(a.y, b.y, u);
      y -= Math.sin(u * Math.PI) * (a.peak || b.peak ? height * 0.055 : 0);
      y += (Math.sin(x * 0.21 + sd) * 0.5 + Math.sin(x * 0.47 + sd * 2.3) * 0.25 + Math.sin(x * 1.3 + sd) * 0.12) * height * jag * 0.16 * Math.sin(u * Math.PI);
      pts.push([x, y]);
    }
  }
  pts.push([nodes[nodes.length - 1].x, nodes[nodes.length - 1].y]);

  g.save();
  g.beginPath();
  g.moveTo(x0, baseY + bottomPad);
  for (const [x, y] of pts) g.lineTo(x, y);
  g.lineTo(x1 + 4, baseY + bottomPad);
  g.closePath();
  g.fillStyle = lgrad(g, 0, baseY - height, 0, baseY + bottomPad * 0.5, [
    [0, top], [0.55, mix(top, bottom, 0.55)], [1, bottom],
  ]);
  g.fill();
  g.save();
  g.clip();
  for (let i = 3; i < pts.length - 3; i++) {
    const [px, py] = pts[i];
    const prom = Math.min(pts[i - 3][1], pts[i + 3][1]) - py;
    if (prom > 1.8 && py < baseY - height * 0.16 && py <= pts[i - 1][1] && py <= pts[i + 1][1]) {
      const len = (baseY - py) * (0.5 + rng() * 0.35) + 16;
      for (const s of [-1, 1]) {
        const wgt = s === lightSide ? 1 : 0.62;
        g.beginPath();
        g.moveTo(px, py);
        g.quadraticCurveTo(px + s * height * 0.09, py + len * 0.32, px + s * height * (0.14 + rng() * 0.1), py + len * (0.72 + rng() * 0.32));
        g.quadraticCurveTo(px + s * height * 0.05, py + len * 0.38, px + s * 3, py);
        g.closePath();
        g.fillStyle = lgrad(g, px, py, px + s * height * 0.15, py + len, [
          [0, rgba(snowCol, snow * 0.86 * wgt)],
          [0.5, rgba(snowCol, snow * 0.42 * wgt)],
          [1, rgba(snowCol, 0)],
        ]);
        g.fill();
      }
    }
  }
  g.restore();
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.strokeStyle = rgba(snowCol, snow * 0.5);
  g.lineWidth = 1.1;
  g.stroke();
  g.restore();
  return pts;
}

/* ====================================================================== *
 *  Pines: tiered snow-laden spruces + close-up boughs + holly accents.
 * ====================================================================== */
function pineTier(g, s, w, yA, th, t, rng, h, o) {
  const { dark, mid, lit, snowCol, snow, rimSide, needles } = o;
  const ct = 0.55 * w, cy0 = yA - th * 0.06, px1 = w, py1 = yA + th * 0.72;

  g.beginPath();
  g.moveTo(0, yA - th * 0.12);
  g.quadraticCurveTo(s * ct, cy0, s * px1, py1);
  g.quadraticCurveTo(s * w * 1.04, yA + th * 0.88, s * w * 0.95, yA + th);
  const m = 4 + (t < 0.5 ? 1 : 0);
  for (let j = 1; j <= m; j++) {
    const u = j / (m + 0.4);
    const nx = s * w * (1 - u * 0.88);
    const ny = yA + th * (0.8 - u * 0.32);
    const dx = s * w * (1 - ((j + 0.3) / (m + 0.55)) * 0.9);
    const dy = yA + th * (1 - (j - 1) * 0.115);
    g.quadraticCurveTo(nx, ny, dx, dy);
  }
  g.quadraticCurveTo(s * w * 0.12, yA + th * 0.66, 0, yA + th * 0.4);
  g.closePath();

  const base = g.createLinearGradient(0, 0, s * w, 0);
  base.addColorStop(0, mix(dark, mid, 0.16));
  base.addColorStop(0.55, mid);
  base.addColorStop(1, s === rimSide ? mix(mid, lit, 0.55) : mix(dark, mid, 0.72));
  g.fillStyle = base;
  g.fill();

  g.save();
  g.clip();
  const ys = yA - th * 0.16, ye = yA + th * 1.08;
  const sh = g.createLinearGradient(0, ys, 0, ye);
  sh.addColorStop(0, rgba(C.ink0, 0.02));
  sh.addColorStop(0.55, rgba(C.ink0, 0.2));
  sh.addColorStop(1, rgba(C.ink0, 0.52));
  g.fillStyle = sh;
  const xa = Math.min(0, s * w * 1.08) - 2, xb = Math.max(0, s * w * 1.08) + 2;
  g.fillRect(xa, ys, xb - xa, ye - ys);
  if (s === rimSide && needles > 0.05 && h > 80) {
    g.lineCap = "round";
    const cnt = Math.round(4 + 5 * needles);
    for (let i = 0; i < cnt; i++) {
      const u = 0.5 + rng() * 0.48;
      const bx = s * w * u, by = yA + th * (0.16 + 0.7 * Math.pow(u, 1.3));
      const len = h * (0.012 + rng() * 0.014);
      g.strokeStyle = rgba(rng() < 0.5 ? C.frost1 : C.frost0, 0.22 + rng() * 0.25);
      g.lineWidth = Math.max(0.7, h * 0.0035);
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx + s * len * (0.4 + rng() * 0.6), by + len * (0.25 + rng() * 0.4));
      g.stroke();
    }
  }
  g.restore();

  const qp = (u) => {
    const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
    return [s * (b * ct + c * px1), a * (yA - th * 0.12) + b * cy0 + c * py1];
  };

  if (needles > 0.05 && h > 55) {
    g.lineCap = "round";
    const cnt = Math.max(4, Math.round((5 + 7 * (1 - t)) * needles));
    for (let i = 0; i < cnt; i++) {
      const u = 0.3 + rng() * 0.68;
      const [bx, by] = qp(u);
      const len = h * (0.011 + rng() * 0.013) * (0.8 + 0.5 * (1 - t));
      const pc = rng();
      const col = pc < 0.45 ? C.pine2 : pc < 0.72 ? C.frost2 : pc < 0.9 ? C.frost3 : C.frost1;
      g.strokeStyle = rgba(col, 0.45 + rng() * 0.32);
      g.lineWidth = Math.max(0.8, h * (0.0032 + rng() * 0.002));
      g.beginPath();
      g.moveTo(bx - s * len * 0.25, by - len * 0.15);
      g.lineTo(bx + s * len * (0.45 + rng() * 0.7), by + len * (0.25 + rng() * 0.8));
      g.stroke();
    }
  }

  if (snow > 0.02) {
    for (let j = 1; j <= m; j++) {
      if (rng() < 0.3) {
        const ux = s * w * (1 - ((j + 0.3) / (m + 0.55)) * 0.9);
        const uy = yA + th * (1 - (j - 1) * 0.115) - th * 0.03;
        g.fillStyle = rgba(snowCol, 0.56 * snow);
        g.beginPath();
        g.ellipse(ux, uy, Math.max(1, w * 0.026), Math.max(0.7, th * 0.032), s * 0.3, 0, TAU);
        g.fill();
      }
    }
    const N = 10 + Math.round(4 * snow);
    const us = 0.1 + rng() * 0.03, ue = 0.985;
    const top = [], bot = [];
    const ph = rng() * 9;
    for (let i = 0; i <= N; i++) {
      const u = lerp(us, ue, i / N);
      const [sx, sy] = qp(u);
      const env = Math.pow(Math.sin(clamp((u - us) / (ue - us)) * Math.PI * 0.94 + 0.16), 0.7);
      // gently correlated thickness, so the snow reads as one soft blanket
      const jitter = 0.86 + 0.17 * Math.sin(i * 1.32 + ph) + 0.1 * (rng() - 0.5);
      const thick = (h * 0.008 + th * 0.15) * env * jitter * (0.45 + 0.55 * snow);
      top.push([sx + s * thick * 0.1, sy - thick * 0.95]);
      bot.push([sx - s * thick * 0.12, sy + thick * 0.45]);
    }
    g.beginPath();
    g.moveTo(top[0][0], top[0][1]);
    for (let i = 1; i <= N; i++) g.lineTo(top[i][0], top[i][1]);
    for (let i = N; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1]);
    g.closePath();
    g.fillStyle = lgrad(g, 0, yA - th * 0.16, 0, yA + th * 0.75, [
      [0, rgba(snowCol, 0.98 * snow)],
      [0.55, rgba("#e1effc", 0.95 * snow)],
      [1, rgba("#9abfdf", 0.88 * snow)],
    ]);
    g.fill();
    const clump = 2 + Math.round(2 * snow);
    for (let i = 0; i < clump; i++) {
      const u = 0.22 + rng() * 0.68;
      const [sx, sy] = qp(u);
      const rx = th * (0.07 + rng() * 0.06), ry = rx * (0.45 + rng() * 0.2);
      g.fillStyle = rgba(snowCol, 0.95 * snow);
      g.beginPath();
      g.ellipse(sx, sy - th * 0.16 - ry * 0.5, rx, ry, s * 0.28, 0, TAU);
      g.fill();
    }
  }
}

function drawPine(g, x, groundY, h, rng, o = {}) {
  const {
    dark = C.pine0, mid = C.pine1, lit = C.pine3, snowCol = C.snow, snow = 0.8,
    rimSide = -1, alpha = 1, tiers = 0, needles = 1, trunk = true, lean = 0,
  } = o;
  const n = tiers || Math.max(5, Math.min(13, Math.round(h / 20)));
  g.save();
  g.translate(x, groundY);
  g.rotate(lean);
  g.globalAlpha *= alpha;
  if (trunk) {
    const tw = Math.max(1.4, h * 0.02);
    const tg = g.createLinearGradient(-tw, 0, tw, 0);
    tg.addColorStop(0, "#3a2b2c");
    tg.addColorStop(0.5, "#2a2129");
    tg.addColorStop(1, "#0b1420");
    g.fillStyle = tg;
    g.beginPath();
    g.moveTo(-tw * 0.85, 2);
    g.quadraticCurveTo(-tw * 0.6, -h * 0.08, -tw * 0.4, -h * 0.24);
    g.lineTo(tw * 0.4, -h * 0.24);
    g.quadraticCurveTo(tw * 0.6, -h * 0.08, tw * 0.85, 2);
    g.closePath();
    g.fill();
  }
  const to = { dark, mid, lit, snowCol, snow, rimSide, needles };
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? 0 : k / (n - 1);
    const yA = -h * (0.14 + 0.77 * t);
    const th = h * (0.205 - 0.095 * t) * (0.92 + rng() * 0.16);
    const wBase = h * (0.335 * Math.pow(1 - t, 0.95) + 0.028);
    for (const s of [-1, 1]) {
      pineTier(g, s, wBase * (0.88 + rng() * 0.2), yA, th, t, rng, h, to);
    }
  }
  // the snowy spire
  const tipW = Math.max(1.2, h * 0.02);
  g.beginPath();
  g.moveTo(-tipW, -h * 0.9);
  g.quadraticCurveTo(-h * 0.006, -h * 0.96, 0, -h);
  g.quadraticCurveTo(h * 0.006, -h * 0.96, tipW, -h * 0.9);
  g.closePath();
  g.fillStyle = dark;
  g.fill();
  g.strokeStyle = rgba(snowCol, 0.9 * snow);
  g.lineWidth = Math.max(1, h * 0.007);
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-h * 0.012, -h * 0.925);
  g.quadraticCurveTo(0, -h * 0.975, 0, -h);
  g.stroke();
  g.restore();
}

/** One lush, imperfect fir bough, used for framing and garlands. */
function bough(g, rng, x, y, ang, len, o = {}) {
  const {
    tones = [C.pine0, C.pine1, C.pine2, C.pine3], snow = 0.7, snowCol = C.snow,
    needleScale = 0.13, density = 1, twigs = 1, alpha = 1, width = 1, droop = 0.16,
  } = o;
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.globalAlpha *= alpha;
  g.lineCap = "round";
  g.lineJoin = "round";
  const sag = len * (droop + rng() * 0.08);
  const stem = (t) => {
    const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
    return [b * len * 0.52 + c * len, b * len * 0.015 + c * sag];
  };
  const stemTan = (t) => {
    const dx = 2 * (1 - t) * len * 0.52 + 2 * t * len * 0.48;
    const dy = 2 * (1 - t) * len * 0.015 + 2 * t * (sag - len * 0.015);
    return Math.atan2(dy, dx);
  };
  const needleAlong = (pf, tf, t0, t1, nlBase) => {
    const count = Math.max(2, Math.round(((t1 - t0) * len * density) / 1.7));
    for (let i = 0; i <= count; i++) {
      const t = lerp(t0, t1, i / count);
      const [px, py] = pf(t);
      const ta = tf(t);
      const f = 0.6 + 0.4 * Math.sin(Math.min(1, t * 1.12) * Math.PI * 0.9 + 0.2);
      for (const side of [-1, 1]) {
        for (let q = 0; q < 2; q++) {
          const na = ta + side * (0.48 + q * 0.32 + (rng() - 0.5) * 0.25);
          const nl = nlBase * f * (0.7 + rng() * 0.55);
          const el = rng();
          let col;
          if (el < 0.4) col = tones[0];
          else if (el < 0.72) col = tones[1];
          else if (el < 0.91) col = tones[2];
          else col = tones[3];
          g.strokeStyle = rgba(col, el < 0.4 ? 0.92 : 0.82);
          g.lineWidth = Math.max(0.8, (1.3 - 0.5 * t) * width * (0.75 + rng() * 0.55));
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl);
          g.stroke();
        }
      }
    }
  };
  // woody stem
  g.strokeStyle = rgba("#1b222b", 0.92);
  g.lineWidth = Math.max(1.2, len * 0.016 * width);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.52, len * 0.015, len, sag);
  g.stroke();
  // side twigs
  if (twigs > 0) {
    const nt = Math.max(2, Math.min(5, Math.round((len / 55) * twigs)));
    for (let k = 0; k < nt; k++) {
      const t = 0.18 + (0.68 * (k + 0.35 + rng() * 0.3)) / nt;
      const [sx, sy] = stem(t);
      const ta = stemTan(t);
      for (const side of [-1, 1]) {
        const a = ta + side * (0.55 + rng() * 0.24);
        const tl = len * (0.24 + rng() * 0.16) * (1 - 0.45 * t);
        const ex = sx + Math.cos(a) * tl, ey = sy + Math.sin(a) * tl + tl * 0.1;
        const cx = sx + Math.cos(a) * tl * 0.55, cy = sy + Math.sin(a) * tl * 0.55 + tl * 0.015;
        const pf = (u) => {
          const aa = (1 - u) * (1 - u), bb = 2 * (1 - u) * u, cc = u * u;
          return [aa * sx + bb * cx + cc * ex, aa * sy + bb * cy + cc * ey];
        };
        const tf = (u) => {
          const dx = 2 * (1 - u) * (cx - sx) + 2 * u * (ex - cx);
          const dy = 2 * (1 - u) * (cy - sy) + 2 * u * (ey - cy);
          return Math.atan2(dy, dx);
        };
        g.strokeStyle = rgba("#1b222b", 0.85);
        g.lineWidth = Math.max(0.8, len * 0.007 * width);
        g.beginPath();
        g.moveTo(sx, sy);
        g.quadraticCurveTo(cx, cy, ex, ey);
        g.stroke();
        needleAlong(pf, tf, 0.06, 1, tl * needleScale * 1.1);
      }
    }
  }
  needleAlong(stem, stemTan, 0.03, 1, len * needleScale);

  // heaped snow on the upper side (offset along world-up, mapped to local axes)
  if (snow > 0.02) {
    const ux = -Math.sin(ang), uy = -Math.cos(ang);
    const nL = Math.max(4, Math.round(len / 27));
    const lumps = [];
    for (let i = 0; i < nL; i++) {
      const t = 0.1 + (0.82 * (i + 0.2 + rng() * 0.6)) / nL;
      // leave occasional dark gaps so the snow reads as clumps resting on needles
      if (Math.sin(t * 15.5 + 0.9) < -0.2 && i > 0 && i < nL - 1) continue;
      const [px, py] = stem(t);
      const hw = len * (0.018 + 0.026 * Math.sin(Math.min(1, t * 1.08) * Math.PI * 0.9 + 0.12)) * (0.72 + rng() * 0.42) * snow;
      lumps.push([px, py, hw, t, 0.024 + rng() * 0.02]);
    }
    for (let pass = 0; pass < 2; pass++) {
      for (const [px, py, hw, t, dtt] of lumps) {
        const [qx, qy] = stem(Math.min(1, t + dtt));
        const off = pass === 0 ? hw * 0.24 : -hw * 0.34;
        g.lineCap = "round";
        g.strokeStyle = pass === 0 ? rgba("#345d80", 0.62 * Math.min(1, snow)) : rgba(snowCol, 0.95 * Math.min(1, snow));
        g.lineWidth = hw * (pass === 0 ? 1.5 : 1.18);
        g.beginPath();
        g.moveTo(px + ux * off, py + uy * off);
        g.quadraticCurveTo((px + qx) / 2 + ux * (off - hw * 0.42), (py + qy) / 2 + uy * (off - hw * 0.42), qx + ux * (off + hw * 0.12), qy + uy * (off + hw * 0.12));
        g.stroke();
      }
    }
    // frosted needle tips poking through the powder
    const pokes = Math.max(4, Math.round(len / 26));
    for (let i = 0; i < pokes; i++) {
      const t = 0.14 + rng() * 0.78;
      const [px, py] = stem(t);
      const ta = stemTan(t);
      const side = rng() < 0.5 ? -1 : 1;
      const a = ta + side * (0.55 + rng() * 0.55);
      const nl = len * (0.035 + rng() * 0.038);
      g.strokeStyle = rgba(rng() < 0.55 ? tones[2] : tones[3], 0.78);
      g.lineWidth = Math.max(0.9, width);
      g.beginPath();
      g.moveTo(px + ux * 2, py + uy * 2);
      g.lineTo(px + ux * 2 + Math.cos(a) * nl, py + uy * 2 + Math.sin(a) * nl);
      g.stroke();
    }
  }
  g.restore();
}

function hollyLeaf(g, len, wid, ang) {
  g.save();
  g.rotate(ang);
  g.beginPath();
  g.moveTo(0, 0);
  const N = 26;
  for (let i = 1; i <= N; i++) {
    const u = i / N;
    g.lineTo(len * u, -wid * Math.pow(Math.sin(Math.PI * u), 0.72) * (0.86 + 0.14 * Math.cos(u * Math.PI * 7)));
  }
  for (let i = N - 1; i >= 1; i--) {
    const u = i / N;
    g.lineTo(len * u, wid * Math.pow(Math.sin(Math.PI * u), 0.72) * (0.86 + 0.14 * Math.cos(u * Math.PI * 7)));
  }
  g.closePath();
  g.fillStyle = lgrad(g, 0, 0, len, 0, [[0, "#081e2b"], [0.5, "#143c49"], [1, "#27616b"]]);
  g.fill();
  g.fillStyle = lgrad(g, 0, -wid, 0, 0, [[0, rgba(C.frost1, 0.36)], [1, rgba(C.frost1, 0)]]);
  g.fill();
  g.strokeStyle = rgba("#a9cfe3", 0.42);
  g.lineWidth = Math.max(0.8, len * 0.012);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.5, -wid * 0.12, len * 0.98, 0);
  g.stroke();
  g.lineWidth = Math.max(0.6, len * 0.006);
  g.strokeStyle = rgba("#a9cfe3", 0.24);
  for (let k = 1; k <= 4; k++) {
    const u = k / 5;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(len * u * 0.96, -wid * 0.03);
      g.lineTo(len * (u + 0.13), -s * wid * 0.72 * Math.sin(Math.PI * (u + 0.1)));
      g.stroke();
    }
  }
  g.restore();
}

function berry(g, x, y, r) {
  g.fillStyle = rgba(C.ink0, 0.45);
  g.beginPath();
  g.ellipse(x + r * 0.14, y + r * 0.3, r * 0.95, r * 0.88, 0, 0, TAU);
  g.fill();
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r * 1.05);
  gr.addColorStop(0, "#ffb6aa");
  gr.addColorStop(0.22, C.berry0);
  gr.addColorStop(0.62, C.berry1);
  gr.addColorStop(0.9, C.berry2);
  gr.addColorStop(1, "#4b0e22");
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.fillStyle = rgba("#fff2e8", 0.72);
  g.beginPath();
  g.ellipse(x - r * 0.35, y - r * 0.4, r * 0.22, r * 0.13, -0.5, 0, TAU);
  g.fill();
}

function holly(g, rng, x, y, len, ang, o = {}) {
  const { alpha = 1, snow = 0 } = o;
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.globalAlpha *= alpha;
  g.strokeStyle = "#232d2b";
  g.lineWidth = Math.max(1.5, len * 0.025);
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.3, len * 0.04, len * 0.56, len * 0.02);
  g.stroke();
  const leafDefs = [[0.12, -0.62, 0.95], [0.18, 0.52, 0.92], [0.38, -0.35, 0.72], [0.42, 0.34, 0.7], [0.6, 0.02, 0.58]];
  for (const [t, a, sc] of leafDefs) {
    g.save();
    g.translate(len * t, 0);
    hollyLeaf(g, len * sc, len * 0.19 * sc, a + (rng() - 0.5) * 0.12);
    g.restore();
  }
  const nb = 3 + Math.floor(rng() * 2);
  for (let i = 0; i < nb; i++) {
    berry(g, len * (0.24 + (i % 2) * 0.12 + rng() * 0.04), len * (-0.13 + i * 0.09), len * (0.07 + rng() * 0.016));
  }
  if (snow > 0) {
    g.fillStyle = rgba(C.snow, 0.88 * snow);
    g.beginPath();
    g.ellipse(len * 0.32, -len * 0.24, len * 0.2, len * 0.045, -0.5, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(len * 0.62, -len * 0.1, len * 0.12, len * 0.035, -0.15, 0, TAU);
    g.fill();
  }
  g.restore();
}

/* ====================================================================== *
 *  A little warm window (reused inside cabins, snow globes, distant houses).
 * ====================================================================== */
function litWindow(g, x, y, w, h, o = {}) {
  const {
    cols = 2, rows = 2, frame = "#271a22", frameW = 3,
    edge = "#e29246", mid = "#ffc873", core = "#fff0c2", inside = null,
  } = o;
  g.save();
  g.fillStyle = frame;
  g.fillRect(x - frameW, y - frameW, w + frameW * 2, h + frameW * 2);
  g.fillStyle = lgrad(g, x, y, x, y + h, [[0, core], [0.42, mid], [1, edge]]);
  g.fillRect(x, y, w, h);
  if (inside) {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    inside(g, x, y, w, h);
    g.restore();
  }
  g.fillStyle = lgrad(g, x, y, x, y + h, [
    [0, rgba(C.ink0, 0.22)], [0.22, rgba(C.ink0, 0)], [0.8, rgba(C.ink0, 0)], [1, rgba(C.berry2, 0.22)],
  ]);
  g.fillRect(x, y, w, h);
  g.fillStyle = frame;
  for (let c = 1; c < cols; c++) g.fillRect(x + (w / cols) * c - 1.2, y, 2.4, h);
  for (let r = 1; r < rows; r++) g.fillRect(x, y + (h / rows) * r - 1.2, w, 2.4);
  g.strokeStyle = rgba("#1a1018", 0.85);
  g.lineWidth = 1.2;
  g.strokeRect(x - frameW + 0.5, y - frameW + 0.5, w + frameW * 2 - 1, h + frameW * 2 - 1);
  g.strokeStyle = rgba(C.gold1, 0.3);
  g.lineWidth = 1;
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  g.restore();
}

/* ====================================================================== *
 *  Finishing pass: paper tooth, photographic grain and a soft vignette.
 * ====================================================================== */
function paperTooth(g, rng, { alpha = 0.07, cell = 2 } = {}) {
  const w = g.canvas.width, h = g.canvas.height;
  const sw = Math.ceil(w / cell), sh = Math.ceil(h / cell);
  const c = makeCanvas(sw, sh);
  const cg = c.getContext("2d");
  const img = cg.createImageData(sw, sh);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 104 + Math.floor(rng() * 52);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  cg.putImageData(img, 0, 0);
  g.save();
  g.globalAlpha = alpha;
  g.globalCompositeOperation = "overlay";
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(c, 0, 0, w, h);
  g.restore();
}

function finish(canvas, rng, o = {}) {
  const { vignette = 0.62, grain = 0.036, tint = [1, 1, 1], cx = 0.5, cy = 0.5, bloom = 0.05 } = o;
  const g = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const ox = w * cx, oy = h * cy, hx = w * 0.5, hy = h * 0.5;
  const [tr, tg, tb] = tint;
  for (let y = 0, i = 0; y < h; y++) {
    const dy = (y - oy) / hy;
    for (let x = 0; x < w; x++, i += 4) {
      const dx = (x - ox) / hx;
      const r = Math.sqrt(dx * dx + dy * dy) / 1.41421356;
      const q = clamp((r - 0.33) / 0.73);
      const vig = 1 - vignette * q * q * (3 - 2 * q);
      const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      const gm = grain * 255 * (0.7 + 0.55 * (1 - Math.abs(lum - 0.42) * 1.7));
      const n = (rng() + rng() + rng() - 1.5) * 1.55 * gm;
      d[i] = clamp(d[i] * vig * tr + n + 0.5, 0, 255);
      d[i + 1] = clamp(d[i + 1] * vig * tg + n + 0.5, 0, 255);
      d[i + 2] = clamp(d[i + 2] * vig * tb + n * 1.04 + 0.5, 0, 255);
    }
  }
  g.putImageData(img, 0, 0);
  if (bloom > 0) {
    // a breath of diffusion over the whole frame, like film behind glass
    layerBlit(g, 16, (gg) => {
      gg.drawImage(canvas, 0, 0);
    }, bloom, "screen");
  }
}

/* ====================================================================== *
 *  01 · 松间一盏灯 — a snowbound cabin among pines, windows full of gold.
 * ====================================================================== */
function sceneCabin(g, w, h, rng) {
  // ---------- night sky
  g.fillStyle = lgrad(g, 0, 0, 0, 330, [
    [0, "#030711"], [0.38, "#081327"], [0.7, "#163151"], [0.9, "#34597d"], [1, "#466b8d"],
  ]);
  g.fillRect(0, 0, w, 350);
  glow(g, 330, 300, 330, "#5079a2", 0.36, "screen", 0.36);
  starfield(g, rng, { x0: 0, y0: 0, x1: w, y1: 240, count: 150, big: 9, alpha: 0.9, maxR: 1.5 });

  glow(g, 488, 62, 92, "#bbd6f5", 0.3, "screen");
  glow(g, 488, 62, 36, "#e6efff", 0.32, "screen");
  crescent(g, 488, 62, 19, -9, 5, "#fff2d8", 0.95);
  mist(g, rng, { y0: 58, y1: 168, count: 7, rxMin: 70, rxMax: 150, ryMin: 5, ryMax: 14, color: "#8eb4d6", alpha: 0.16, blur: 8 });

  // ---------- far ridge & its haze
  mountainRange(g, rng, {
    x0: -10, x1: 655, baseY: 306, height: 88, peaks: 5, jag: 0.5,
    top: "#294a6e", bottom: "#122842", snowCol: C.snowBlue, snow: 0.42,
  });
  g.fillStyle = lgrad(g, 0, 250, 0, 320, [
    [0, rgba("#345d82", 0)], [0.7, rgba("#3c6387", 0.3)], [1, rgba("#527a9d", 0.52)],
  ]);
  g.fillRect(0, 250, w, 72);

  // ---------- snowfield base
  g.fillStyle = lgrad(g, 0, 306, 0, h, [
    [0, "#91b0d0"], [0.14, "#7394b8"], [0.36, "#4c6e94"], [0.66, "#294869"], [0.86, "#173250"], [1, "#0e233c"],
  ]);
  g.fillRect(0, 306, w, h - 306);

  // ---------- far forest, softened by falling snow
  layerBlit(g, 1.4, (gg) => {
    const r2 = prng(0x51c0);
    for (let i = 0; i < 44; i++) {
      const x = -8 + i * 15 + rr(r2, -6, 6);
      const hh = rr(r2, 32, 68) * (0.85 + 0.25 * Math.sin(x * 0.02));
      drawPine(gg, x, rr(r2, 306, 320), hh, r2, {
        dark: "#1a3652", mid: "#214561", lit: "#6289aa", snowCol: "#aac8e2", snow: 0.55,
        needles: 0, tiers: 6, alpha: 0.82, trunk: false,
      });
    }
  }, 0.92);
  g.fillStyle = lgrad(g, 0, 300, 0, 360, [
    [0, rgba("#7198bd", 0)], [0.45, rgba("#7b9fc3", 0.3)], [1, rgba("#7198bd", 0)],
  ]);
  g.fillRect(0, 300, w, 60);

  // ---------- rolling snow beyond the cabin
  layerBlit(g, 0, (gg) => {
    for (let i = 0; i < 9; i++) {
      const x = rr(rng, -40, 680), y = rr(rng, 330, 368), rx = rr(rng, 70, 170), ry = rr(rng, 10, 26);
      const gr = gg.createLinearGradient(0, y - ry, 0, y + ry);
      gr.addColorStop(0, rgba("#86a9cd", 0.5));
      gr.addColorStop(0.5, rgba("#3f6188", 0.42));
      gr.addColorStop(1, rgba("#152d4a", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, 0, 0, TAU);
      gg.fill();
    }
  });

  // ---------- middle-distance pines framing the clearing
  const midPines = [
    [28, 384, 250, -1, 1], [86, 372, 190, -1, 0.85], [138, 366, 152, -1, 0.75], [184, 356, 116, -1, 0.65],
    [228, 348, 84, -1, 0.55], [616, 386, 252, 1, 1], [566, 372, 198, 1, 0.85], [528, 358, 128, 1, 0.7],
    [494, 346, 82, 1, 0.55],
  ];
  for (const [x, gy, hh, rim, dz] of midPines) {
    drawPine(g, x, gy, hh, rng, {
      dark: "#05131f", mid: "#0b2436", lit: "#3e6f8f", snowCol: "#e6f1fc", snow: 0.88, rimSide: rim, needles: dz,
    });
  }
  layerBlit(g, 1.6, (gg) => {
    for (const [x, gy] of midPines) {
      const gr = gg.createRadialGradient(x, gy, 0, x, gy, 46);
      gr.addColorStop(0, rgba("#aac9e6", 0.5));
      gr.addColorStop(1, rgba("#aac9e6", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.ellipse(x, gy + 4, 46, 14, 0, 0, TAU);
      gg.fill();
    }
  });

  // ---------- the cabin, built from back to front
  // side wall in cool shadow
  g.beginPath();
  g.moveTo(462, 252);
  g.lineTo(514, 234);
  g.lineTo(514, 322);
  g.lineTo(462, 344);
  g.closePath();
  g.fillStyle = lgrad(g, 462, 250, 514, 336, [[0, "#22344a"], [0.6, "#172638"], [1, "#0e1a2a"]]);
  g.fill();
  g.save();
  g.clip();
  for (let yy = 258; yy < 342; yy += 11) {
    g.strokeStyle = rgba("#060d18", 0.55);
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(458, yy + 3);
    g.lineTo(518, yy - 15);
    g.stroke();
    g.strokeStyle = rgba("#4c6c88", 0.14);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(458, yy + 5);
    g.lineTo(518, yy - 13);
    g.stroke();
  }
  g.restore();
  // receding snowy roof plane
  g.beginPath();
  g.moveTo(372, 178);
  g.lineTo(424, 160);
  g.lineTo(524, 229);
  g.lineTo(470, 252);
  g.closePath();
  g.fillStyle = lgrad(g, 376, 165, 512, 250, [[0, "#b7d2ea"], [0.45, "#6f96b9"], [1, "#355a7c"]]);
  g.fill();
  g.strokeStyle = rgba("#e8f4ff", 0.42);
  g.lineWidth = 2.2;
  g.beginPath();
  g.moveTo(424, 160);
  g.lineTo(524, 229);
  g.stroke();

  // front wall with gable
  g.beginPath();
  g.moveTo(300, 342);
  g.lineTo(300, 252);
  g.lineTo(374, 190);
  g.lineTo(462, 252);
  g.lineTo(462, 342);
  g.closePath();
  g.fillStyle = lgrad(g, 300, 200, 462, 346, [[0, "#3d2d30"], [0.45, "#2b242b"], [0.78, "#1d1c27"], [1, "#111522"]]);
  g.fill();
  g.save();
  g.clip();
  for (let yy = 247; yy < 345; yy += 10) {
    g.strokeStyle = rgba("#0b0c15", 0.6);
    g.lineWidth = 1.7;
    g.beginPath();
    g.moveTo(298, yy);
    g.lineTo(464, yy);
    g.stroke();
    g.strokeStyle = rgba("#86614c", 0.18);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(298, yy + 2);
    g.lineTo(464, yy + 2);
    g.stroke();
  }
  g.fillStyle = rgrad(g, 376, 288, 10, 142, [[0, rgba("#ffb35c", 0.3)], [0.5, rgba("#e28e49", 0.12)], [1, rgba("#ffb35c", 0)]]);
  g.fillRect(296, 190, 172, 160);
  g.strokeStyle = rgba("#0b0c15", 0.4);
  g.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) {
    const y = 208 + i * 8;
    g.beginPath();
    g.moveTo(340 - i * 8, y);
    g.lineTo(408 + i * 8, y);
    g.stroke();
  }
  g.restore();
  g.fillStyle = "#1c1820";
  g.fillRect(298, 250, 5, 94);
  g.fillRect(458, 250, 5, 94);
  // stone footing
  g.fillStyle = lgrad(g, 0, 334, 0, 348, [[0, "#3c4656"], [1, "#1a2434"]]);
  g.fillRect(298, 336, 216, 10);
  for (let i = 0; i < 8; i++) {
    g.strokeStyle = rgba("#0b1320", 0.55);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(304 + i * 27, 337);
    g.lineTo(304 + i * 27, 345);
    g.stroke();
  }

  // chimney, set into the roof
  g.fillStyle = lgrad(g, 414, 0, 446, 0, [[0, "#63616b"], [0.45, "#3b3f50"], [1, "#1b2233"]]);
  g.beginPath();
  g.moveTo(413, 228);
  g.lineTo(416, 137);
  g.lineTo(443, 135);
  g.lineTo(446, 224);
  g.closePath();
  g.fill();
  g.save();
  g.clip();
  for (let r = 0; r < 7; r++) {
    const yy = 139 + r * 12;
    g.strokeStyle = rgba("#0e1422", 0.55);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(410, yy);
    g.lineTo(450, yy - 1.5);
    g.stroke();
    for (let c = 0; c < 3; c++) {
      const bx = 416 + c * 10 + (r % 2) * 5;
      g.beginPath();
      g.moveTo(bx, yy);
      g.lineTo(bx, yy + 12);
      g.stroke();
    }
  }
  g.restore();
  g.fillStyle = lgrad(g, 0, 127, 0, 146, [[0, "#ffffff"], [1, "#aac9e3"]]);
  g.beginPath();
  g.ellipse(430, 136, 18, 7.5, -0.05, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(427, 131, 12, 5, -0.1, 0, TAU);
  g.fill();

  // ---- thick snow on the front roof
  layerBlit(g, 0, (gg) => {
    for (const s of [-1, 1]) {
      const ax = 372, ay = 174, bx = s < 0 ? 280 : 468, by = 252;
      gg.beginPath();
      gg.moveTo(ax - s * 6, ay - 6);
      gg.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 - 16, bx + s * 10, by - 6);
      gg.quadraticCurveTo(bx + s * 18, by + 6, bx + s * 6, by + 12);
      gg.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + 16, ax + s * 8, ay + 13);
      gg.closePath();
      const gr = gg.createLinearGradient(ax, ay - 10, bx, by + 10);
      gr.addColorStop(0, "#f6faff");
      gr.addColorStop(0.45, "#c6deef");
      gr.addColorStop(1, "#7ba0c2");
      gg.fillStyle = gr;
      gg.fill();
    }
    const r3 = prng(0xabc);
    for (let i = 0; i < 16; i++) {
      const u = 0.1 + r3() * 0.82;
      const s = r3() < 0.5 ? -1 : 1;
      const xx = lerp(372, s < 0 ? 278 : 472, u) + rr(r3, -5, 5);
      const yy = 174 + (252 - 174) * u * 0.92 - 11 - rr(r3, 0, 7) * Math.sin(u * Math.PI);
      gg.fillStyle = rgba("#f1f9ff", 0.8);
      gg.beginPath();
      gg.ellipse(xx, yy, rr(r3, 5, 11), rr(r3, 3, 6), s * 0.42, 0, TAU);
      gg.fill();
    }
    gg.strokeStyle = rgba("#13263b", 0.55);
    gg.lineWidth = 5;
    gg.lineCap = "round";
    gg.beginPath();
    gg.moveTo(390, 199);
    gg.lineTo(464, 259);
    gg.stroke();
    gg.beginPath();
    gg.moveTo(360, 197);
    gg.lineTo(287, 258);
    gg.stroke();
  });

  // icicles below the eaves
  for (let i = 0; i < 16; i++) {
    const s = i < 8 ? -1 : 1, k = i % 8;
    const x = s < 0 ? lerp(288, 354, k / 8) : lerp(390, 460, k / 8);
    const y = s < 0 ? 268 - k * 0.8 : 264 + k * 1.0;
    const len = 6 + rng() * 15;
    g.fillStyle = lgrad(g, 0, y, 0, y + len, [[0, rgba("#f2f9ff", 0.9)], [1, rgba("#a9cbe8", 0.22)]]);
    g.beginPath();
    g.moveTo(x - 1.8, y);
    g.lineTo(x + 1.8, y);
    g.lineTo(x + 0.3, y + len);
    g.closePath();
    g.fill();
  }

  // warm windows
  litWindow(g, 321, 266, 45, 44, {
    inside: (g2) => {
      g2.fillStyle = rgba("#9a542c", 0.6);
      g2.beginPath();
      g2.moveTo(338, 288);
      g2.lineTo(348, 291);
      g2.lineTo(354, 310);
      g2.lineTo(330, 310);
      g2.closePath();
      g2.fill();
      const r4 = prng(0x77);
      for (let i = 0; i < 8; i++) {
        g2.fillStyle = rgba(i % 2 ? C.berry0 : C.gold0, 0.92);
        g2.beginPath();
        g2.arc(332 + r4() * 22, 292 + r4() * 16, 1.4, 0, TAU);
        g2.fill();
      }
      g2.fillStyle = rgba("#a0693e", 0.5);
      g2.beginPath();
      g2.ellipse(344, 311, 5, 7, 0, 0, TAU);
      g2.fill();
    },
  });
  litWindow(g, 407, 268, 40, 42, {
    inside: (g2) => {
      // a cat on the sill, watching the snow
      g2.fillStyle = rgba("#6d3926", 0.8);
      g2.beginPath();
      g2.ellipse(428, 301, 8.5, 10.5, 0, 0, TAU);
      g2.fill();
      g2.beginPath();
      g2.arc(427, 288, 6.2, 0, TAU);
      g2.fill();
      g2.beginPath();
      g2.moveTo(422, 285);
      g2.lineTo(422.5, 278.5);
      g2.lineTo(427, 283);
      g2.closePath();
      g2.fill();
      g2.beginPath();
      g2.moveTo(431, 284);
      g2.lineTo(434, 278.5);
      g2.lineTo(433, 286);
      g2.closePath();
      g2.fill();
      g2.strokeStyle = rgba("#6d3926", 0.8);
      g2.lineWidth = 3.1;
      g2.lineCap = "round";
      g2.beginPath();
      g2.moveTo(436, 307);
      g2.quadraticCurveTo(445, 306, 440, 294);
      g2.stroke();
    },
  });

  // door, transom & wreath
  g.fillStyle = lgrad(g, 0, 286, 0, 343, [[0, "#3a2527"], [1, "#1d1822"]]);
  g.fillRect(366, 286, 28, 56);
  g.strokeStyle = rgba("#0a0c15", 0.7);
  g.lineWidth = 1.2;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo(366 + i * 7, 286);
    g.lineTo(366 + i * 7, 342);
    g.stroke();
  }
  g.strokeStyle = rgba("#d39b5e", 0.38);
  g.lineWidth = 1.4;
  g.strokeRect(366.5, 286.5, 27, 55.5);
  g.fillStyle = lgrad(g, 0, 277, 0, 285, [[0, "#ffe7ac"], [1, "#ec9f4e"]]);
  g.fillRect(369, 277, 22, 7);
  g.fillStyle = "#251b22";
  g.fillRect(379, 277, 2.2, 7);
  g.fillRect(368, 276, 24, 2);
  g.fillStyle = rgba(C.gold1, 0.9);
  g.beginPath();
  g.arc(389, 316, 1.8, 0, TAU);
  g.fill();
  g.save();
  g.translate(380, 300);
  g.strokeStyle = "#0e2c2a";
  g.lineWidth = 7;
  g.beginPath();
  g.arc(0, 0, 11, 0, TAU);
  g.stroke();
  g.strokeStyle = "#1f4a40";
  g.lineWidth = 3.2;
  g.beginPath();
  g.arc(0, 0, 11, 0, TAU);
  g.stroke();
  const r5 = prng(0x19);
  for (let i = 0; i < 24; i++) {
    const a = r5() * TAU, rd = 8.4 + r5() * 4.6;
    g.strokeStyle = rgba(r5() < 0.5 ? "#3c6c5a" : "#6f9a7f", 0.8);
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(Math.cos(a) * rd, Math.sin(a) * rd);
    g.lineTo(Math.cos(a + 0.55) * rd * 1.5, Math.sin(a + 0.55) * rd * 1.5);
    g.stroke();
  }
  for (let i = 0; i < 5; i++) {
    const a = i * 1.3 + 0.4;
    berry(g, Math.cos(a) * 10.4, Math.sin(a) * 10.4, 1.9);
  }
  g.fillStyle = C.berry1;
  g.beginPath();
  g.moveTo(0, 11);
  g.quadraticCurveTo(-8, 3, -9, 10);
  g.quadraticCurveTo(-7, 16, 0, 12);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(0, 11);
  g.quadraticCurveTo(8, 3, 9, 10);
  g.quadraticCurveTo(7, 16, 0, 12);
  g.closePath();
  g.fill();
  g.fillStyle = C.berry0;
  g.beginPath();
  g.arc(0, 11, 2.2, 0, TAU);
  g.fill();
  g.restore();

  // a little berry-red sled leaning against the wall
  g.save();
  g.translate(326, 341);
  g.rotate(-0.18);
  g.strokeStyle = C.berry2;
  g.lineWidth = 2.6;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(1, -30, 12, -32);
  g.quadraticCurveTo(21, -32, 21, -23);
  g.stroke();
  g.strokeStyle = C.berry1;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(5, -3);
  g.quadraticCurveTo(6, -28, 14, -29);
  g.quadraticCurveTo(19, -29, 19, -24);
  g.stroke();
  g.strokeStyle = "#6a3a2e";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(2, -26);
  g.lineTo(27, -27);
  g.stroke();
  g.strokeStyle = rgba(C.berry0, 0.8);
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(3, -28);
  g.lineTo(26, -29);
  g.stroke();
  g.fillStyle = rgba(C.snow, 0.92);
  g.beginPath();
  g.ellipse(15, -31, 12, 3.2, -0.04, 0, TAU);
  g.fill();
  g.restore();

  // ---------- window glow spilling into the night
  layerBlit(g, 6, (gg) => {
    for (const [x, y, r, a] of [[343, 286, 54, 0.7], [427, 288, 52, 0.7], [380, 302, 36, 0.55]]) {
      const gr = gg.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, rgba("#ffd284", a));
      gr.addColorStop(0.4, rgba("#ffbd66", a * 0.42));
      gr.addColorStop(1, rgba("#ffbd66", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.arc(x, y, r, 0, TAU);
      gg.fill();
    }
  }, 0.85, "screen");
  glow(g, 376, 292, 168, "#ffb65e", 0.3, "screen", 0.62);

  // ---------- snow drifted against the cabin & warm pools of light
  layerBlit(g, 1.2, (gg) => {
    const gr = gg.createLinearGradient(0, 324, 0, 400);
    gr.addColorStop(0, rgba("#b9d4eb", 0.86));
    gr.addColorStop(0.35, rgba("#7d9fc3", 0.72));
    gr.addColorStop(0.72, rgba("#385a80", 0.46));
    gr.addColorStop(1, rgba("#2b4a6c", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.moveTo(196, 356);
    gg.bezierCurveTo(258, 336, 318, 346, 368, 350);
    gg.bezierCurveTo(430, 340, 512, 338, 572, 356);
    gg.bezierCurveTo(532, 378, 470, 388, 402, 384);
    gg.bezierCurveTo(332, 394, 258, 380, 196, 356);
    gg.closePath();
    gg.fill();
    // luminous rim along the drift
    gg.strokeStyle = rgba("#dcecff", 0.4);
    gg.lineWidth = 2;
    gg.beginPath();
    gg.moveTo(206, 355);
    gg.bezierCurveTo(264, 338, 318, 348, 368, 352);
    gg.bezierCurveTo(430, 343, 508, 340, 562, 354);
    gg.stroke();
  });
  // warm light falling from windows onto the trodden path
  layerBlit(g, 3, (gg) => {
    gg.beginPath();
    gg.moveTo(370, 342);
    gg.quadraticCurveTo(366, 390, 342, 480);
    gg.lineTo(470, 480);
    gg.quadraticCurveTo(410, 398, 396, 342);
    gg.closePath();
    gg.fillStyle = lgrad(gg, 0, 342, 0, 480, [
      [0, rgba("#ffe0a3", 0.6)], [0.36, rgba("#efc389", 0.34)], [0.78, rgba("#c6a68d", 0.16)], [1, rgba("#9ab3ca", 0.12)],
    ]);
    gg.fill();
    for (const [x, y, rx, ry] of [[339, 356, 64, 14], [427, 356, 58, 13], [380, 350, 40, 11]]) {
      const gr = gg.createRadialGradient(x, y, 0, x, y, rx);
      gr.addColorStop(0, rgba("#ffd38a", 0.5));
      gr.addColorStop(1, rgba("#ffd38a", 0));
      gg.save();
      gg.translate(x, y);
      gg.scale(1, ry / rx);
      gg.translate(-x, -y);
      gg.fillStyle = gr;
      gg.beginPath();
      gg.arc(x, y, rx, 0, TAU);
      gg.fill();
      gg.restore();
    }
  }, 0.9, "screen");

  // footprints winding from the door toward us
  g.save();
  for (let i = 0; i < 13; i++) {
    const t = 0.1 + i * 0.065;
    const cx = (1 - t) * (1 - t) * 382 + 2 * (1 - t) * t * 368 + t * t * 404;
    const cy = (1 - t) * (1 - t) * 346 + 2 * (1 - t) * t * 398 + t * t * 478;
    const side = i % 2 ? -1 : 1;
    const rx = 2.4 + t * 4.4, ry = 1.1 + t * 1.7;
    g.save();
    g.translate(cx + side * (4 + t * 10), cy);
    g.rotate(0.25 + side * 0.3);
    g.fillStyle = rgba("#223c5c", 0.5);
    g.beginPath();
    g.ellipse(0, 0, rx, ry, 0, 0, TAU);
    g.fill();
    g.fillStyle = rgba("#ffe2ad", 0.25);
    g.beginPath();
    g.ellipse(rx * 0.2, ry * 0.9, rx * 0.75, ry * 0.5, 0, 0, TAU);
    g.fill();
    g.restore();
  }
  g.restore();

  // ---------- chimney smoke, a soft ribbon lost in the sky
  layerBlit(g, 5, (gg) => {
    const r6 = prng(0x501);
    for (let i = 0; i < 28; i++) {
      const t = i / 27;
      const x = 431 - t * t * 84 + Math.sin(t * 7) * 9 + rr(r6, -4, 4);
      const y = 128 - t * 96 - t * t * 20 + rr(r6, -4, 4);
      const rad = 7 + t * 24;
      const gr = gg.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, rgba("#9db9d3", 0.3 * (1 - t * 0.72)));
      gr.addColorStop(1, rgba("#9db9d3", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.arc(x, y, rad, 0, TAU);
      gg.fill();
    }
  }, 0.85, "screen");

  // ---------- foreground snowbank
  g.fillStyle = lgrad(g, 0, 392, 0, h, [[0, "#1b3958"], [0.4, "#112a46"], [1, "#091a30"]]);
  g.beginPath();
  g.moveTo(0, 420);
  g.bezierCurveTo(110, 396, 180, 414, 260, 430);
  g.bezierCurveTo(360, 452, 440, 432, 520, 418);
  g.bezierCurveTo(576, 408, 612, 414, w, 406);
  g.lineTo(w, h);
  g.lineTo(0, h);
  g.closePath();
  g.fill();
  layerBlit(g, 2.4, (gg) => {
    const gr = gg.createLinearGradient(0, 404, 0, 478);
    gr.addColorStop(0, rgba("#b7d4ef", 0.38));
    gr.addColorStop(0.25, rgba("#7fa3c8", 0.2));
    gr.addColorStop(1, rgba("#3b5f85", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.moveTo(0, 420);
    gg.bezierCurveTo(110, 396, 180, 414, 260, 430);
    gg.bezierCurveTo(360, 452, 440, 432, 520, 418);
    gg.bezierCurveTo(576, 408, 612, 414, w, 406);
    gg.lineTo(w, 444);
    gg.bezierCurveTo(530, 460, 430, 476, 300, 462);
    gg.bezierCurveTo(160, 448, 70, 452, 0, 456);
    gg.closePath();
    gg.fill();
  }, 0.9, "screen");
  snowGlints(g, rng, { x0: 10, x1: 630, y0: 420, y1: 472, count: 46, alpha: 0.5 });

  // snowy shrubs at the edges of the clearing
  layerBlit(g, 2.2, (gg) => {
    bough(gg, rng, 168, 392, -0.55, 90, { tones: ["#061521", "#0b2232", "#1a4051", "#3d6d86"], snow: 0.85, snowCol: "#edf6ff", needleScale: 0.14, width: 1.15 });
    bough(gg, rng, 134, 398, -0.25, 76, { tones: ["#061521", "#0b2232", "#1a4051", "#3d6d86"], snow: 0.7, snowCol: "#edf6ff", needleScale: 0.14, width: 1.1 });
  }, 0.95);

  // ---------- snow in the air: far specks, mid flakes, soft bokeh
  snowfall(g, rng, { count: 150, x0: -10, y0: -10, x1: w + 10, y1: 420, rMin: 0.3, rMax: 1.05, alpha: 0.62, tint: "#e9f3ff" });
  snowfall(g, rng, { count: 44, x0: 280, y0: 220, x1: 480, y1: 380, rMin: 0.7, rMax: 1.9, alpha: 0.5, tint: "#ffe4b7" });
  snowfall(g, rng, { count: 46, x0: 0, y0: 0, x1: w, y1: 470, rMin: 0.9, rMax: 2.7, alpha: 0.8, tint: "#f2f8ff", wind: 1.4 });
  bokehFlakes(g, rng, { count: 12, x0: 0, y0: 0, x1: w, y1: h, rMin: 4, rMax: 12, alpha: 0.34, tint: "#e7f2ff" });

  // ---------- nearest pine boughs, out of focus, framing the scene
  layerBlit(g, 1.4, (gg) => {
    const dark = ["#020c16", "#051724", "#0b2536", "#1d4258"];
    bough(gg, rng, -14, 14, 0.5, 214, { tones: dark, snow: 0.66, snowCol: "#eef7ff", needleScale: 0.125, width: 1.45, twigs: 1.1, alpha: 0.98 });
    bough(gg, rng, -10, 82, 0.36, 146, { tones: dark, snow: 0.52, snowCol: "#e4f0fb", needleScale: 0.125, width: 1.2, alpha: 0.95 });
    bough(gg, rng, 656, 26, 2.64, 162, { tones: dark, snow: 0.6, snowCol: "#eaf4ff", needleScale: 0.125, width: 1.25, alpha: 0.96 });
    bough(gg, rng, 652, 92, 2.42, 104, { tones: dark, snow: 0.46, snowCol: "#e0edfa", needleScale: 0.125, width: 1.1, alpha: 0.9 });
  }, 0.97);
  layerBlit(g, 1.2, (gg) => {
    holly(gg, rng, 468, 486, 86, -0.28, { snow: 0.55 });
  }, 0.98);
  snowGlints(g, rng, { x0: 420, x1: 620, y0: 432, y1: 478, count: 18, alpha: 0.5 });

  // ---------- finishing: painterly tooth, a little halation, film grain
  paperTooth(g, rng, { alpha: 0.065, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.68, grain: 0.032, tint: [1.005, 0.995, 1.02], cy: 0.52, bloom: 0.045 });
}

/* helper: the main canvas is stored on the context so scenes can hand it to finish() */
function canvasOf(g) {
  return g.canvas;
}

/* A small crested visitor for the moonlit pine. */
function cardinal(g, x, y, s = 1) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  // tail feathers
  g.save();
  g.translate(9, 3);
  g.rotate(0.42);
  for (let i = 0; i < 3; i++) {
    g.save();
    g.rotate(-0.14 + i * 0.15);
    g.fillStyle = lgrad(g, 0, 0, 26, 4, [[0, C.berry2], [1, "#4f1226"]]);
    g.beginPath();
    g.moveTo(0, -2.2);
    g.quadraticCurveTo(14, -4, 27 - i * 3, 3 + i * 2);
    g.quadraticCurveTo(15, 4, 0, 3);
    g.closePath();
    g.fill();
    g.restore();
  }
  g.restore();
  // round body
  const bg = g.createRadialGradient(-5, -8, 2, 1, 0, 20);
  bg.addColorStop(0, "#ff7c80");
  bg.addColorStop(0.35, "#e0475c");
  bg.addColorStop(0.72, "#ad233e");
  bg.addColorStop(1, "#65152c");
  g.fillStyle = bg;
  g.beginPath();
  g.ellipse(0, 0, 16, 12.5, -0.12, 0, TAU);
  g.fill();
  // wing
  g.fillStyle = lgrad(g, -4, -3, 13, 10, [[0, "#b12c47"], [1, "#6f172f"]]);
  g.beginPath();
  g.moveTo(-4, -3);
  g.quadraticCurveTo(8, -4, 15, 5);
  g.quadraticCurveTo(6, 11, -3, 6);
  g.closePath();
  g.fill();
  g.strokeStyle = rgba("#4e1024", 0.6);
  g.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.moveTo(1 + i * 3, 0);
    g.quadraticCurveTo(5 + i * 3, 4, 10 + i * 2, 6);
    g.stroke();
  }
  // head
  const hg = g.createRadialGradient(-12, -19, 1, -10, -14, 10);
  hg.addColorStop(0, "#ff8a86");
  hg.addColorStop(0.5, "#dc4056");
  hg.addColorStop(1, "#8e1f3a");
  g.fillStyle = hg;
  g.beginPath();
  g.arc(-10, -14, 7.8, 0, TAU);
  g.fill();
  // crest
  g.fillStyle = "#c73852";
  g.beginPath();
  g.moveTo(-15, -19);
  g.quadraticCurveTo(-13, -30, -4, -31);
  g.quadraticCurveTo(-8, -24, -4, -19);
  g.closePath();
  g.fill();
  g.fillStyle = rgba("#f06a76", 0.7);
  g.beginPath();
  g.moveTo(-14, -20);
  g.quadraticCurveTo(-12, -27, -6, -29);
  g.quadraticCurveTo(-9, -24, -6, -20);
  g.closePath();
  g.fill();
  // dark little mask & beak
  g.fillStyle = rgba("#2b1420", 0.3);
  g.beginPath();
  g.ellipse(-17, -13, 2.6, 3.4, 0.25, 0, TAU);
  g.fill();
  g.fillStyle = "#e9a75a";
  g.beginPath();
  g.moveTo(-17, -15);
  g.lineTo(-25, -12.5);
  g.lineTo(-17, -10.6);
  g.closePath();
  g.fill();
  g.fillStyle = rgba("#7d4a26", 0.8);
  g.beginPath();
  g.moveTo(-17, -12.7);
  g.lineTo(-24, -12.5);
  g.lineTo(-17, -11.2);
  g.closePath();
  g.fill();
  // eye
  g.fillStyle = "#12111a";
  g.beginPath();
  g.arc(-13.6, -15.2, 1.55, 0, TAU);
  g.fill();
  g.fillStyle = rgba("#fff4ea", 0.92);
  g.beginPath();
  g.arc(-14.1, -15.8, 0.55, 0, TAU);
  g.fill();
  // feet, gripping the branch
  g.strokeStyle = "#3a2a28";
  g.lineWidth = 1.4;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-3, 11);
  g.lineTo(-3, 17);
  g.moveTo(4, 11);
  g.lineTo(4, 17);
  g.stroke();
  g.restore();
}

/* ====================================================================== *
 *  02 · 松间月色 — a full moon, an ice halo, and a cardinal keeping watch.
 * ====================================================================== */
function sceneMoon(g, w, h, rng) {
  const mx = 240, my = 158, mr = 51;
  // ---------- deep winter sky
  g.fillStyle = lgrad(g, 0, 0, 0, 470, [
    [0, "#02060f"], [0.25, "#061024"], [0.55, "#0e2542"], [0.8, "#204264"], [1, "#41668a"],
  ]);
  g.fillRect(0, 0, w, h);
  mist(g, rng, { x0: 0, x1: w, y0: 20, y1: 270, count: 9, rxMin: 80, rxMax: 180, ryMin: 14, ryMax: 36, color: "#4b79a5", alpha: 0.14, blur: 12 });
  starfield(g, rng, { x0: 0, y0: 0, x1: w, y1: 360, count: 200, big: 12, alpha: 0.95, maxR: 1.7 });

  // ---------- lunar glow and the 22° ice halo
  glow(g, mx, my, 318, "#7fa9d8", 0.26, "screen");
  glow(g, mx, my, 178, "#b3d1f0", 0.28, "screen");
  glow(g, mx, my, 86, "#fff0ce", 0.33, "screen");
  layerBlit(g, 4.5, (gg) => {
    gg.strokeStyle = rgba("#b8d8f6", 0.34);
    gg.lineWidth = 10;
    gg.beginPath();
    gg.arc(mx, my, 134, 0, TAU);
    gg.stroke();
    gg.strokeStyle = rgba("#e8d9bd", 0.2);
    gg.lineWidth = 3;
    gg.beginPath();
    gg.arc(mx, my, 124, 0, TAU);
    gg.stroke();
    for (const s of [-1, 1]) {
      gg.fillStyle = rgba("#dceeff", 0.34);
      gg.beginPath();
      gg.ellipse(mx + s * 134, my, 15, 26, 0, 0, TAU);
      gg.fill();
    }
  }, 0.9, "screen");

  // the moon herself, soft maria and a shaded limb
  layerBlit(g, 0, (gg) => {
    gg.save();
    gg.beginPath();
    gg.arc(mx, my, mr, 0, TAU);
    gg.clip();
    gg.fillStyle = rgrad(gg, mx - 16, my - 18, 4, mr * 1.08, [
      [0, "#fffdf4"], [0.5, "#fbf0d9"], [0.84, "#ead6b5"], [1, "#d1bd9c"],
    ]);
    gg.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    const cr = prng(0x30a);
    for (let i = 0; i < 11; i++) {
      const a = cr() * TAU, rd = cr() * mr * 0.74;
      const rx = rr(cr, 8, 20), ry = rx * rr(cr, 0.5, 0.9);
      const x = mx + Math.cos(a) * rd, y = my + Math.sin(a) * rd;
      const cg = gg.createRadialGradient(x, y, 0, x, y, rx);
      cg.addColorStop(0, rgba("#95949c", rr(cr, 0.14, 0.26)));
      cg.addColorStop(1, rgba("#95949c", 0));
      gg.fillStyle = cg;
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, rr(cr, -0.8, 0.8), 0, TAU);
      gg.fill();
    }
    gg.fillStyle = rgrad(gg, mx - 14, my - 16, mr * 0.55, mr * 1.04, [[0, rgba("#65748d", 0)], [1, rgba("#65748d", 0.34)]]);
    gg.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    gg.restore();
    gg.strokeStyle = rgba("#fff6e3", 0.55);
    gg.lineWidth = 1.4;
    gg.beginPath();
    gg.arc(mx, my, mr - 0.8, -2.7, -0.7);
    gg.stroke();
  });
  // thin cloud wisp drifting over the lower limb
  mist(g, rng, { x0: 120, x1: 390, y0: 196, y1: 232, count: 5, rxMin: 60, rxMax: 120, ryMin: 6, ryMax: 12, color: "#7da2c6", alpha: 0.24, blur: 5 });
  mist(g, rng, { x0: 90, x1: 390, y0: 286, y1: 322, count: 4, rxMin: 70, rxMax: 130, ryMin: 5, ryMax: 10, color: "#7198bc", alpha: 0.18, blur: 6 });

  // ---------- distant snow ridge
  mountainRange(g, rng, {
    x0: -10, x1: 494, baseY: 436, height: 64, peaks: 4, jag: 0.45,
    top: "#3d6084", bottom: "#17314e", snowCol: "#c2dcf3", snow: 0.42, lightSide: -1,
  });
  g.fillStyle = lgrad(g, 0, 380, 0, 462, [
    [0, rgba("#3f658c", 0)], [0.72, rgba("#4d7399", 0.3)], [1, rgba("#7092b4", 0.6)],
  ]);
  g.fillRect(0, 380, w, 84);

  // ---------- snow field
  g.fillStyle = lgrad(g, 0, 450, 0, h, [
    [0, "#a9c2dc"], [0.12, "#88a6c5"], [0.32, "#5d7fa3"], [0.58, "#35567b"], [0.82, "#1d3a5c"], [1, "#102744"],
  ]);
  g.fillRect(0, 454, w, h - 454);

  // far forest, softened by distance
  layerBlit(g, 1.3, (gg) => {
    const r2 = prng(0x77aa);
    for (let i = 0; i < 34; i++) {
      const x = -8 + i * 15 + rr(r2, -5, 5);
      const hh = rr(r2, 30, 76) * (0.88 + 0.2 * Math.sin(x * 0.035 + 1));
      drawPine(gg, x, rr(r2, 450, 466), hh, r2, {
        dark: "#1f3e5c", mid: "#2b4e6e", lit: "#769cbe", snowCol: "#c7dff4", snow: 0.58,
        needles: 0, tiers: 6, trunk: false, alpha: 0.88,
      });
    }
  });
  g.fillStyle = lgrad(g, 0, 442, 0, 486, [[0, rgba("#7b9dbf", 0)], [0.5, rgba("#8eaccd", 0.34)], [1, rgba("#7b9dbf", 0)]]);
  g.fillRect(0, 442, w, 46);

  // mid-ground pines; the clearing in the middle lets the moon path through
  const midPines = [
    [22, 508, 182, 1, 0.7], [72, 498, 156, 1, 0.65], [112, 500, 170, 1, 0.7], [152, 482, 108, 1, 0.55],
    [182, 468, 66, 1, 0.4], [326, 466, 64, -1, 0.4], [352, 478, 100, -1, 0.55], [386, 496, 154, -1, 0.7],
    [430, 502, 196, -1, 0.75], [468, 502, 190, -1, 0.7],
  ];
  for (const [x, gy, hh, rim, dz] of midPines) {
    drawPine(g, x, gy, hh, rng, {
      dark: "#04131f", mid: "#0a2235", lit: "#37617f", snowCol: "#e2effb", snow: 0.86, rimSide: rim, needles: dz,
    });
  }
  // long blue shadows pooling from the mid-ground trees
  layerBlit(g, 3.5, (gg) => {
    for (const [x, gy, hh] of midPines) {
      const len = hh * 0.75;
      const gr = gg.createLinearGradient(x, gy, x, gy + len);
      gr.addColorStop(0, rgba("#0d2642", 0.46));
      gr.addColorStop(1, rgba("#0d2642", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.moveTo(x - hh * 0.17, gy);
      gg.lineTo(x + hh * 0.17, gy);
      gg.lineTo(x + hh * 0.12, gy + len);
      gg.lineTo(x - hh * 0.12, gy + len);
      gg.closePath();
      gg.fill();
    }
  });

  // tiny distant cabin with one amber window
  g.save();
  g.translate(248, 470);
  g.fillStyle = "#0c1d30";
  g.fillRect(0, -17, 30, 18);
  g.beginPath();
  g.moveTo(-4, -16);
  g.lineTo(15, -29);
  g.lineTo(34, -16);
  g.closePath();
  g.fillStyle = "#132b44";
  g.fill();
  g.strokeStyle = rgba("#cfe5f8", 0.85);
  g.lineWidth = 3;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-3, -18);
  g.lineTo(15, -30);
  g.lineTo(33, -18);
  g.stroke();
  g.fillStyle = "#172232";
  g.fillRect(19, -35, 6, 12);
  g.fillStyle = rgba("#eaf4ff", 0.82);
  g.beginPath();
  g.ellipse(22, -35, 5, 2.2, 0, 0, TAU);
  g.fill();
  litWindow(g, 11, -12, 9, 8, { cols: 1, rows: 1, frameW: 1.2, edge: "#e59040", mid: "#ffc66c", core: "#fff0bf" });
  g.restore();
  layerBlit(g, 5, (gg) => {
    const gr = gg.createRadialGradient(264, 462, 0, 264, 462, 24);
    gr.addColorStop(0, rgba("#ffcb78", 0.7));
    gr.addColorStop(1, rgba("#ffcb78", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.arc(264, 462, 24, 0, TAU);
    gg.fill();
  }, 0.85, "screen");
  glow(g, 264, 466, 42, "#ffc26e", 0.5, "screen", 0.42);
  // its thread of chimney smoke
  layerBlit(g, 4, (gg) => {
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const x = 270 - t * 15 + Math.sin(t * 6) * 3, y = 435 - t * 35;
      const gr = gg.createRadialGradient(x, y, 0, x, y, 3 + t * 7);
      gr.addColorStop(0, rgba("#a9c3dd", 0.32 * (1 - t * 0.7)));
      gr.addColorStop(1, rgba("#a9c3dd", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.arc(x, y, 3 + t * 7, 0, TAU);
      gg.fill();
    }
  }, 0.8, "screen");

  // ---------- the moon's path across the snow
  layerBlit(g, 3, (gg) => {
    gg.beginPath();
    gg.moveTo(222, 464);
    gg.quadraticCurveTo(212, 540, 172, 646);
    gg.lineTo(322, 646);
    gg.quadraticCurveTo(282, 548, 268, 464);
    gg.closePath();
    gg.fillStyle = lgrad(gg, 0, 464, 0, 640, [
      [0, rgba("#d9eafc", 0.5)], [0.3, rgba("#bcd8f1", 0.32)], [0.68, rgba("#a8c8e6", 0.2)], [1, rgba("#b5d0eb", 0.1)],
    ]);
    gg.fill();
  }, 0.9, "screen");
  // little ripples of light on the snow path
  const shimmer = prng(0x5151);
  const shim = [];
  for (let i = 0; i < 58; i++) {
    const t = shimmer();
    const y = lerp(470, 632, t);
    const spread = lerp(10, 68, Math.pow(t, 1.25));
    shim.push([246 + rr(shimmer, -spread, spread), y, rr(shimmer, 2.5, 7 + t * 12), rr(shimmer, 0.55, 1.3 + t * 0.5), rr(shimmer, -0.08, 0.08), rr(shimmer, 0.16, 0.44)]);
  }
  layerBlit(g, 0.8, (gg) => {
    for (const [x, y, rx, ry, rot, a] of shim) {
      gg.fillStyle = rgba("#e2f0ff", a);
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, rot, 0, TAU);
      gg.fill();
    }
  }, 1, "screen");
  snowGlints(g, rng, { x0: 172, x1: 322, y0: 472, y1: 632, count: 42, alpha: 0.74 });

  // ---------- towering foreground pines, dressed in snow
  layerBlit(g, 0.9, (gg) => {
    drawPine(gg, 102, 574, 286, rng, { dark: "#04131f", mid: "#0a2235", lit: "#3f6f8e", snowCol: "#ecf6ff", snow: 0.93, rimSide: 1, needles: 0.9 });
    drawPine(gg, 390, 580, 268, rng, { dark: "#04131f", mid: "#0a2235", lit: "#3f6f8e", snowCol: "#ecf6ff", snow: 0.92, rimSide: -1, needles: 0.9 });
  });
  drawPine(g, 42, 640, 562, rng, { dark: "#020e19", mid: "#071c2d", lit: "#3f6d8b", snowCol: "#eff8ff", snow: 0.95, rimSide: 1, needles: 1 });
  drawPine(g, 446, 656, 596, rng, { dark: "#020e19", mid: "#071c2d", lit: "#3f6d8b", snowCol: "#eef7ff", snow: 0.95, rimSide: -1, needles: 1 });

  // a branch from the right-hand pine, with a cardinal keeping watch
  bough(g, rng, 386, 344, 3.02, 86, {
    tones: ["#020d18", "#061a2a", "#11374b", "#4c7b98"], snow: 0.55, snowCol: "#eaf4ff", needleScale: 0.135, width: 1.25,
  });
  cardinal(g, 330, 334, 1.06);
  bough(g, rng, 300, 338, 2.92, 32, {
    tones: ["#020d18", "#061a2a", "#11374b", "#5b88a4"], snow: 0.45, snowCol: "#eaf4ff", needleScale: 0.12, width: 1.05, twigs: 0,
  });

  // ---------- foreground snowbank
  g.fillStyle = lgrad(g, 0, 560, 0, h, [[0, "#2c5077"], [0.35, "#1a3859"], [0.72, "#0e2542"], [1, "#081a31"]]);
  g.beginPath();
  g.moveTo(0, 592);
  g.bezierCurveTo(80, 566, 150, 588, 232, 604);
  g.bezierCurveTo(300, 618, 370, 590, 440, 574);
  g.bezierCurveTo(458, 570, 470, 572, 480, 568);
  g.lineTo(480, h);
  g.lineTo(0, h);
  g.closePath();
  g.fill();
  layerBlit(g, 2.2, (gg) => {
    const gr = gg.createLinearGradient(0, 566, 0, 640);
    gr.addColorStop(0, rgba("#c6dff5", 0.42));
    gr.addColorStop(0.26, rgba("#86a9ca", 0.2));
    gr.addColorStop(1, rgba("#3a5e85", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.moveTo(0, 592);
    gg.bezierCurveTo(80, 566, 150, 588, 232, 604);
    gg.bezierCurveTo(300, 618, 370, 590, 440, 574);
    gg.bezierCurveTo(458, 570, 470, 572, 480, 568);
    gg.lineTo(480, 610);
    gg.bezierCurveTo(398, 622, 300, 648, 200, 634);
    gg.bezierCurveTo(120, 622, 60, 612, 0, 628);
    gg.closePath();
    gg.fill();
  }, 0.95, "screen");
  snowGlints(g, rng, { x0: 12, x1: 468, y0: 582, y1: 636, count: 36, alpha: 0.62 });

  // holly in the near corner, crisp and cold
  holly(g, rng, 8, 616, 104, -0.62, { snow: 0.75 });
  holly(g, rng, 34, 640, 90, -0.28, { snow: 0.55, alpha: 0.95 });

  // ---------- falling snow
  snowfall(g, rng, { count: 150, x0: -8, y0: 0, x1: w + 8, y1: 590, rMin: 0.25, rMax: 0.95, alpha: 0.55, tint: "#eaf3ff" });
  snowfall(g, rng, { count: 34, x0: 0, y0: 20, x1: w, y1: 630, rMin: 0.7, rMax: 2.05, alpha: 0.7, tint: "#f3f8ff", wind: 0.7 });
  bokehFlakes(g, rng, { count: 10, x0: 0, y0: 0, x1: w, y1: h, rMin: 5, rMax: 13, alpha: 0.28, tint: "#e8f2ff" });

  paperTooth(g, rng, { alpha: 0.06, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.72, grain: 0.036, tint: [0.995, 1.0, 1.02], cy: 0.48, bloom: 0.055 });
}

/* ====================================================================== *
 *  03 · 热可可的夜 — cocoa, marshmallows and a snowflake cookie by the fire.
 * ====================================================================== */
function sceneCocoa(g, w, h, rng) {
  // ---------- the warm dark room
  g.fillStyle = lgrad(g, 0, 0, 0, h, [
    [0, "#080913"], [0.35, "#130e1c"], [0.72, "#21141e"], [1, "#120c15"],
  ]);
  g.fillRect(0, 0, w, h);
  // dusky wallpaper stripes
  g.save();
  for (let x = 8; x < w; x += 34) {
    g.fillStyle = rgba("#2d3d55", 0.07);
    g.fillRect(x, 0, 12, 354);
  }
  g.restore();

  // ---------- out-of-focus hearth (left) and snowy window (right)
  layerBlit(g, 2.4, (gg) => {
    // hearth wall
    gg.fillStyle = lgrad(gg, 26, 0, 286, 0, [[0, "#34262d"], [1, "#1b1520"]]);
    gg.fillRect(24, 60, 266, 314);
    const rb = prng(0xb21c);
    for (let row = 0; row < 18; row++) {
      const yy = 68 + row * 17;
      gg.strokeStyle = rgba("#0b0a12", 0.44);
      gg.lineWidth = 1.3;
      gg.beginPath();
      gg.moveTo(24, yy);
      gg.lineTo(290, yy);
      gg.stroke();
      for (let c = 0; c < 6; c++) {
        const bx = 26 + c * 48 + (row % 2) * 24 + rr(rb, -3, 3);
        gg.beginPath();
        gg.moveTo(bx, yy);
        gg.lineTo(bx, yy + 17);
        gg.stroke();
      }
      if (rb() < 0.4) {
        gg.fillStyle = rgba(rb() < 0.5 ? "#633f3a" : "#3a2a34", rr(rb, 0.12, 0.24));
        gg.fillRect(28 + rr(rb, 0, 225), yy + 2, rr(rb, 18, 36), 12);
      }
    }
    // firebox arch
    gg.beginPath();
    gg.moveTo(74, 372);
    gg.lineTo(74, 252);
    gg.quadraticCurveTo(74, 191, 154, 190);
    gg.quadraticCurveTo(234, 191, 234, 252);
    gg.lineTo(234, 372);
    gg.closePath();
    gg.fillStyle = lgrad(gg, 0, 195, 0, 370, [[0, "#130c12"], [0.55, "#31150f"], [1, "#52210f"]]);
    gg.fill();
    gg.strokeStyle = rgba("#6b4c40", 0.65);
    gg.lineWidth = 7;
    gg.stroke();
    // hearth stone
    gg.fillStyle = lgrad(gg, 0, 362, 0, 384, [[0, "#5e4a45"], [0.4, "#3a2c2f"], [1, "#1a141c"]]);
    gg.beginPath();
    gg.moveTo(48, 380);
    gg.lineTo(54, 364);
    gg.lineTo(258, 364);
    gg.lineTo(274, 380);
    gg.lineTo(274, 392);
    gg.lineTo(48, 392);
    gg.closePath();
    gg.fill();
    // logs
    gg.lineCap = "round";
    for (const [x1, y1, x2, y2, wd, c1, c2] of [
      [102, 346, 208, 352, 16, "#5a3729", "#211017"], [122, 358, 196, 344, 14, "#4b2c24", "#1d0e14"],
      [92, 358, 150, 350, 12, "#4e2f25", "#1b0c12"],
    ]) {
      gg.strokeStyle = lgrad(gg, 0, y1 - 9, 0, y1 + 9, [[0, c1], [1, c2]]);
      gg.lineWidth = wd;
      gg.beginPath();
      gg.moveTo(x1, y1);
      gg.lineTo(x2, y2);
      gg.stroke();
    }
    // embers
    for (let i = 0; i < 16; i++) {
      const x = rr(rb, 100, 208), y = rr(rb, 348, 368);
      const er = rr(rb, 1.2, 3.4);
      const eg = gg.createRadialGradient(x, y, 0, x, y, er * 3.2);
      eg.addColorStop(0, rgba("#fff0b4", 0.95));
      eg.addColorStop(0.4, rgba("#ff9a3a", 0.6));
      eg.addColorStop(1, rgba("#ff6d2c", 0));
      gg.fillStyle = eg;
      gg.beginPath();
      gg.arc(x, y, er * 3.2, 0, TAU);
      gg.fill();
    }
    // flames: three nested sets of curled tongues
    const tongue = (x, y, fw, fh, sway, c0, c1, a) => {
      gg.save();
      gg.globalCompositeOperation = "lighter";
      const gr = gg.createLinearGradient(0, y, 0, y - fh);
      gr.addColorStop(0, rgba(c0, a));
      gr.addColorStop(0.5, rgba(c1, a * 0.92));
      gr.addColorStop(1, rgba(c1, 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.moveTo(x - fw * 0.5, y);
      gg.bezierCurveTo(x - fw * 0.8, y - fh * 0.32, x - fw * 0.12 + sway * 0.35, y - fh * 0.62, x + sway, y - fh);
      gg.bezierCurveTo(x + fw * 0.35 + sway * 0.45, y - fh * 0.58, x + fw * 0.8, y - fh * 0.3, x + fw * 0.5, y);
      gg.closePath();
      gg.fill();
      gg.restore();
    };
    tongue(154, 352, 76, 150, -10, "#e26d2d", "#ffa341", 0.78);
    tongue(122, 350, 56, 108, -18, "#e2682c", "#ffa441", 0.72);
    tongue(188, 352, 58, 114, 16, "#e26a2e", "#ffad4c", 0.72);
    tongue(152, 348, 48, 122, 6, "#ff9a37", "#ffd27a", 0.85);
    tongue(132, 350, 34, 76, -8, "#ffae42", "#ffe7a0", 0.86);
    tongue(174, 350, 36, 82, 8, "#ffb044", "#ffeba8", 0.86);
    tongue(152, 348, 24, 62, 4, "#ffe19b", "#fff5d6", 0.92);
    // two charred logs resting in front of the blaze
    for (const [x1, y1, x2, y2, wd] of [[96, 356, 160, 368, 12], [162, 362, 216, 348, 11]]) {
      gg.strokeStyle = lgrad(gg, 0, Math.min(y1, y2) - 8, 0, Math.max(y1, y2) + 8, [[0, "#6b3b28"], [0.45, "#3a1e1b"], [1, "#140b10"]]);
      gg.lineWidth = wd;
      gg.beginPath();
      gg.moveTo(x1, y1);
      gg.lineTo(x2, y2);
      gg.stroke();
      gg.strokeStyle = rgba("#ffb765", 0.52);
      gg.lineWidth = 1.6;
      gg.beginPath();
      gg.moveTo(x1 + 2, y1 - wd * 0.34);
      gg.lineTo(x2 - 2, y2 - wd * 0.34);
      gg.stroke();
      gg.strokeStyle = rgba("#ffdda2", 0.45);
      gg.lineWidth = 1.2;
      gg.beginPath();
      gg.moveTo(x1 + 8, y1 - wd * 0.12);
      gg.lineTo(x1 + 22, y1 - wd * 0.08);
      gg.stroke();
    }
    // sparks
    for (let i = 0; i < 14; i++) {
      const x = rr(rb, 108, 206), y = rr(rb, 206, 310), r = rr(rb, 0.8, 2);
      gg.fillStyle = rgba(rb() < 0.4 ? "#fff2c3" : "#ffb65e", rr(rb, 0.4, 0.9));
      gg.beginPath();
      gg.arc(x, y, r, 0, TAU);
      gg.fill();
    }
    // wooden mantel
    gg.fillStyle = lgrad(gg, 0, 156, 0, 184, [[0, "#835638"], [0.35, "#6a4431"], [0.8, "#3c2527"], [1, "#21151d"]]);
    gg.fillRect(6, 158, 304, 24);
    gg.fillStyle = rgba("#f5c58c", 0.28);
    gg.fillRect(8, 159, 300, 2.2);
    gg.fillStyle = rgba("#08070d", 0.4);
    gg.fillRect(14, 182, 288, 7);
    // mantel candles
    for (const [cx, top] of [[36, 108], [274, 120]]) {
      gg.fillStyle = lgrad(gg, cx - 9, 0, cx + 9, 0, [[0, "#b6874c"], [0.55, "#7e522e"], [1, "#3d2722"]]);
      gg.beginPath();
      gg.moveTo(cx - 11, 159);
      gg.quadraticCurveTo(cx - 6, 146, cx - 4, 142);
      gg.lineTo(cx + 4, 142);
      gg.quadraticCurveTo(cx + 6, 146, cx + 11, 159);
      gg.closePath();
      gg.fill();
      gg.fillStyle = lgrad(gg, cx - 6, 0, cx + 6, 0, [[0, "#fff0cb"], [0.6, "#ecd2a3"], [1, "#a9886c"]]);
      gg.fillRect(cx - 6, top, 12, 144 - top + 1);
      // melting wax droplets
      gg.fillStyle = rgba("#fff3d5", 0.7);
      gg.beginPath();
      gg.ellipse(cx - 2, top + 12, 1.7, 4.2, 0, 0, TAU);
      gg.fill();
      const fg = gg.createRadialGradient(cx, top - 8, 0, cx, top - 8, 24);
      fg.addColorStop(0, rgba("#fff1b5", 0.95));
      fg.addColorStop(0.3, rgba("#ffc45d", 0.55));
      fg.addColorStop(1, rgba("#ffb04a", 0));
      gg.fillStyle = fg;
      gg.beginPath();
      gg.arc(cx, top - 8, 24, 0, TAU);
      gg.fill();
      gg.fillStyle = "#ffe9a6";
      gg.beginPath();
      gg.moveTo(cx, top - 22);
      gg.quadraticCurveTo(cx + 6, top - 9, cx, top - 1);
      gg.quadraticCurveTo(cx - 6, top - 9, cx, top - 22);
      gg.fill();
    }
    // evergreen swag across the mantel with berry beads and fairy lights
    const sw = prng(0x5a6);
    for (let i = 0; i < 46; i++) {
      const t = i / 45;
      const x = 14 + t * 288;
      const y = 158 + Math.sin(t * Math.PI) * 16 + rr(sw, -8, 9);
      gg.fillStyle = rgba(pick(sw, ["#0c2a2a", "#123a35", "#1d4c42", "#2e6354"]), rr(sw, 0.7, 0.95));
      gg.save();
      gg.translate(x, y);
      gg.rotate(rr(sw, -1, 1));
      gg.beginPath();
      gg.ellipse(0, 0, rr(sw, 9, 16), rr(sw, 3, 5.5), 0, 0, TAU);
      gg.fill();
      gg.restore();
    }
    for (let i = 0; i < 10; i++) {
      const t = (i + 0.5) / 10;
      const x = 22 + t * 274, y = 163 + Math.sin(t * Math.PI) * 16 + rr(sw, -5, 6);
      gg.fillStyle = rgba(sw() < 0.72 ? "#ffe6a8" : "#ff8a94", rr(sw, 0.6, 0.95));
      gg.beginPath();
      gg.arc(x, y, rr(sw, 2.2, 3.6), 0, TAU);
      gg.fill();
    }
    for (let i = 0; i < 8; i++) {
      const t = (i + 0.3) / 8;
      berry(gg, 16 + t * 280, 164 + Math.sin(t * Math.PI) * 15 + rr(sw, 3, 7), rr(sw, 2.5, 3.6));
    }
    // ---- snowy window, right
    gg.fillStyle = "#17121d";
    gg.fillRect(470, 16, 174, 226);
    gg.fillStyle = lgrad(gg, 0, 30, 0, 228, [[0, "#0a1a32"], [0.5, "#1d3e60"], [0.82, "#496e93"], [1, "#86a4c2"]]);
    gg.fillRect(482, 30, 150, 198);
    // far snow bank, little rooftops and a street lamp
    gg.fillStyle = "#a9c4de";
    gg.beginPath();
    gg.moveTo(482, 192);
    gg.bezierCurveTo(518, 172, 570, 184, 632, 162);
    gg.lineTo(632, 228);
    gg.lineTo(482, 228);
    gg.closePath();
    gg.fill();
    gg.fillStyle = "#102741";
    gg.beginPath();
    gg.moveTo(496, 192);
    gg.lineTo(534, 170);
    gg.lineTo(566, 192);
    gg.closePath();
    gg.fill();
    gg.fillStyle = rgba("#edf5ff", 0.85);
    gg.beginPath();
    gg.moveTo(496, 190);
    gg.lineTo(534, 168);
    gg.lineTo(568, 190);
    gg.lineWidth = 4;
    gg.strokeStyle = rgba("#eaf4ff", 0.85);
    gg.stroke();
    gg.fillStyle = "#ffd389";
    gg.fillRect(524, 182, 9, 8);
    const lg = gg.createRadialGradient(598, 158, 0, 598, 158, 38);
    lg.addColorStop(0, rgba("#ffe5ac", 0.95));
    lg.addColorStop(0.3, rgba("#ffd083", 0.5));
    lg.addColorStop(1, rgba("#ffd083", 0));
    gg.fillStyle = lg;
    gg.beginPath();
    gg.arc(598, 158, 38, 0, TAU);
    gg.fill();
    gg.fillStyle = "#ffdf99";
    gg.beginPath();
    gg.arc(598, 158, 4, 0, TAU);
    gg.fill();
    // window snowflakes, big & soft
    for (let i = 0; i < 16; i++) {
      const x = rr(sw, 486, 628), y = rr(sw, 35, 215), r = rr(sw, 1.5, 5);
      gg.fillStyle = rgba("#eaf4ff", rr(sw, 0.25, 0.65));
      gg.beginPath();
      gg.arc(x, y, r, 0, TAU);
      gg.fill();
    }
    // mullions
    gg.fillStyle = "#17121d";
    gg.fillRect(482, 123, 150, 7);
    gg.fillRect(551, 30, 7, 198);
    gg.strokeStyle = "#0d0c15";
    gg.lineWidth = 5;
    gg.strokeRect(482, 30, 150, 198);
    gg.strokeStyle = rgba("#ffd18c", 0.2);
    gg.lineWidth = 1.4;
    gg.strokeRect(484.5, 32.5, 145, 193);
    // frost creeping up the lower corners of the pane
    for (const [fx, fy] of [[484, 226], [630, 226]]) {
      const fg2 = gg.createRadialGradient(fx, fy, 2, fx, fy, 66);
      fg2.addColorStop(0, rgba("#e6f2ff", 0.55));
      fg2.addColorStop(0.5, rgba("#cfe4f8", 0.22));
      fg2.addColorStop(1, rgba("#cfe4f8", 0));
      gg.fillStyle = fg2;
      gg.beginPath();
      gg.arc(fx, fy, 66, 0, TAU);
      gg.fill();
    }
    // berry velvet curtains
    const drape = (x0, x1, y0, y1) => {
      const dr = prng(0xd4a9 + x0);
      gg.beginPath();
      gg.moveTo(x0, y0);
      gg.lineTo(x1, y0);
      gg.bezierCurveTo(x1 - 2, lerp(y0, y1, 0.35), x1 + rr(dr, -2, 7), lerp(y0, y1, 0.75), x1 - rr(dr, 2, 12), y1);
      gg.lineTo(x0 + rr(dr, 0, 8), y1);
      gg.bezierCurveTo(x0 + rr(dr, -4, 6), lerp(y0, y1, 0.7), x0 + rr(dr, -5, 3), lerp(y0, y1, 0.3), x0, y0);
      gg.closePath();
      gg.fillStyle = lgrad(gg, x0, 0, x1, 0, [[0, "#3e0d1f"], [0.3, "#8b223b"], [0.52, "#6a1830"], [0.76, "#a9324b"], [1, "#3c0c1e"]]);
      gg.fill();
      for (let i = 0; i < 5; i++) {
        const fx = lerp(x0 + 6, x1 - 5, i / 4);
        gg.strokeStyle = rgba(i % 2 ? "#ff9a95" : "#260916", i % 2 ? 0.16 : 0.42);
        gg.lineWidth = rr(dr, 2, 4.5);
        gg.beginPath();
        gg.moveTo(fx, y0 + 6);
        gg.bezierCurveTo(fx + rr(dr, -5, 5), lerp(y0, y1, 0.34), fx + rr(dr, -6, 6), lerp(y0, y1, 0.68), fx + rr(dr, -4, 4), y1 - 3);
        gg.stroke();
      }
    };
    drape(454, 498, 6, 302);
    drape(608, 650, 6, 302);
    // pelmet across the top
    gg.beginPath();
    gg.moveTo(446, 2);
    gg.lineTo(650, 2);
    gg.lineTo(650, 30);
    gg.quadraticCurveTo(592, 52, 548, 32);
    gg.quadraticCurveTo(500, 48, 446, 26);
    gg.closePath();
    gg.fillStyle = lgrad(gg, 0, 2, 0, 50, [[0, "#7c1d36"], [0.6, "#581426"], [1, "#2b0b19"]]);
    gg.fill();
    gg.strokeStyle = rgba("#ffbf8f", 0.35);
    gg.lineWidth = 2.4;
    gg.beginPath();
    gg.moveTo(448, 28);
    gg.quadraticCurveTo(500, 49, 548, 33);
    gg.quadraticCurveTo(592, 53, 648, 31);
    gg.stroke();
  });

  // ---------- firelight, window coolth and floating bokeh
  glow(g, 154, 322, 300, "#ff9a45", 0.44, "screen", 0.78);
  glow(g, 154, 330, 132, "#ffd087", 0.4, "screen", 0.84);
  glow(g, 154, 300, 84, "#fff0bd", 0.22, "screen");
  g.save();
  g.globalCompositeOperation = "screen";
  g.fillStyle = lgrad(g, 0, 0, 420, 0, [[0, rgba("#ffab5e", 0.2)], [0.5, rgba("#ffab5e", 0.06)], [1, rgba("#ffab5e", 0)]]);
  g.fillRect(0, 0, 640, 360);
  g.fillStyle = lgrad(g, 640, 0, 380, 0, [[0, rgba("#77aee0", 0.14)], [1, rgba("#77aee0", 0)]]);
  g.fillRect(360, 0, 280, 360);
  g.restore();
  glow(g, 552, 128, 150, "#78aee0", 0.2, "screen", 0.9);
  // fairy lights strung across the top of the room
  layerBlit(g, 4.5, (gg) => {
    gg.save();
    gg.globalCompositeOperation = "lighter";
    const pts = [[12, 34, 6, "#ffd58a"], [72, 62, 5, "#ffd58a"], [128, 78, 7, "#ffe3ab"], [184, 70, 5, "#ff9a9e"],
      [242, 48, 6, "#ffd58a"], [314, 30, 4.5, "#a8d3f6"], [372, 26, 5.5, "#ffd58a"], [430, 38, 6, "#ffc36f"],
      [486, 60, 5, "#ffd58a"], [546, 96, 6, "#ffb0a2"], [600, 78, 4.5, "#ffd58a"], [36, 122, 4, "#ffd58a"], [416, 118, 4, "#ffd58a"]];
    for (const [x, y, r, col] of pts) {
      bokehDisc(gg, x, y, r * 3.2, col, 0.36);
      gg.fillStyle = rgba("#fff5df", 0.85);
      gg.beginPath();
      gg.arc(x, y, r * 0.45, 0, TAU);
      gg.fill();
    }
    gg.restore();
  }, 0.9, "screen");
  // a low, soft dust of gold over the hearth side
  layerBlit(g, 5, (gg) => {
    const r2 = prng(0x6661);
    gg.save();
    gg.globalCompositeOperation = "lighter";
    for (let i = 0; i < 18; i++) {
      const x = rr(r2, 10, 330), y = rr(r2, 60, 340), r = rr(r2, 5, 14);
      bokehDisc(gg, x, y, r, r2() < 0.8 ? "#ffc27a" : "#f4dcb3", rr(r2, 0.08, 0.24));
    }
    gg.restore();
  }, 0.8, "screen");

  // ---------- the wooden table
  g.fillStyle = lgrad(g, 0, 348, 0, h, [[0, "#4c3028"], [0.2, "#3a2422"], [0.55, "#26171c"], [1, "#130d15"]]);
  g.fillRect(0, 350, w, h - 350);
  g.save();
  g.beginPath();
  g.rect(0, 350, w, h - 350);
  g.clip();
  const wr = prng(0x77b1);
  // plank seams
  for (const yy of [378, 420, 462]) {
    g.strokeStyle = rgba("#0c080d", 0.5);
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(0, yy);
    g.lineTo(w, yy - 2);
    g.stroke();
    g.strokeStyle = rgba("#c18b62", 0.12);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, yy + 1.5);
    g.lineTo(w, yy - 0.5);
    g.stroke();
  }
  // flowing grain
  for (let i = 0; i < 46; i++) {
    const y0 = rr(wr, 352, 480), amp = rr(wr, 0.6, 3), ph = rr(wr, 0, 9), xx = rr(wr, -80, 560);
    const len = rr(wr, 90, 330);
    g.strokeStyle = rgba(wr() < 0.5 ? "#0f0a11" : "#bc8a65", rr(wr, 0.06, 0.16));
    g.lineWidth = rr(wr, 0.6, 1.5);
    g.beginPath();
    g.moveTo(xx, y0);
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      g.lineTo(xx + t * len, y0 + Math.sin(t * 5.2 + ph) * amp + t * 3);
    }
    g.stroke();
  }
  g.fillStyle = rgrad(g, 330, 402, 20, 240, [[0, rgba("#ffb469", 0.24)], [0.5, rgba("#ff9e50", 0.1)], [1, rgba("#ff9e50", 0)]]);
  g.fillRect(90, 352, 480, 128);
  g.restore();

  // soft contact shadows on the table
  layerBlit(g, 3.4, (gg) => {
    gg.fillStyle = rgba("#08060b", 0.6);
    gg.beginPath();
    gg.ellipse(354, 402, 105, 28, 0, 0, TAU);
    gg.fill();
    gg.beginPath();
    gg.ellipse(532, 444, 92, 25, 0, 0, TAU);
    gg.fill();
    gg.fillStyle = rgba("#08060b", 0.45);
    gg.beginPath();
    gg.ellipse(258, 442, 58, 14, 0, 0, TAU);
    gg.fill();
  });

  // ---------- folded berry knit throw, left foreground
  g.save();
  const blanket = () => {
    g.beginPath();
    g.moveTo(-10, 482);
    g.lineTo(-10, 394);
    g.bezierCurveTo(42, 368, 112, 372, 156, 392);
    g.bezierCurveTo(186, 406, 208, 432, 224, 482);
    g.closePath();
  };
  blanket();
  g.fillStyle = lgrad(g, 0, 368, 165, 482, [[0, "#c34a5c"], [0.3, "#98273f"], [0.68, "#64172e"], [1, "#3a0c1d"]]);
  g.fill();
  g.save();
  blanket();
  g.clip();
  // broad firelit shoulder
  g.fillStyle = lgrad(g, -10, 370, 200, 440, [[0, rgba("#ffb986", 0.42)], [0.45, rgba("#ff8a7a", 0.13)], [1, rgba("#ff8a7a", 0)]]);
  g.fillRect(-10, 350, 250, 140);
  // chunky knit stitches
  for (let row = 0; row < 12; row++) {
    const baseY = 372 + row * 10.5;
    for (let x = -12 + (row % 2) * 5; x < 236; x += 11) {
      const yy = baseY + x * 0.075 + Math.sin(x * 0.03 + row) * 2.2;
      g.strokeStyle = rgba("#ffcfc4", 0.2);
      g.lineWidth = 1.6;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x - 3.6, yy - 4);
      g.lineTo(x, yy + 3.4);
      g.lineTo(x + 3.6, yy - 4);
      g.stroke();
      g.strokeStyle = rgba("#2b0817", 0.36);
      g.lineWidth = 1.1;
      g.beginPath();
      g.moveTo(x - 4.6, yy - 2.6);
      g.lineTo(x - 0.9, yy + 4.4);
      g.stroke();
    }
  }
  // cream band with little berry diamonds
  g.strokeStyle = rgba("#ffe2c4", 0.88);
  g.lineWidth = 10;
  g.lineCap = "butt";
  g.beginPath();
  g.moveTo(-12, 421);
  g.quadraticCurveTo(80, 432, 226, 456);
  g.stroke();
  g.strokeStyle = rgba("#ffe2c4", 0.7);
  g.lineWidth = 2;
  for (const off of [-6.6, 6.6]) {
    g.beginPath();
    g.moveTo(-12, 421 + off);
    g.quadraticCurveTo(80, 432 + off, 226, 456 + off);
    g.stroke();
  }
  for (let x = -2; x < 224; x += 20) {
    const yy = 421 + x * 0.074 + 3.4;
    g.save();
    g.translate(x, yy);
    g.rotate(0.08);
    g.fillStyle = rgba("#9b2841", 0.82);
    g.beginPath();
    g.moveTo(0, -4.2);
    g.lineTo(4.4, 0);
    g.lineTo(0, 4.2);
    g.lineTo(-4.4, 0);
    g.closePath();
    g.fill();
    g.restore();
  }
  g.restore();
  // rolled top edge catches the firelight
  g.strokeStyle = rgba("#ffc0ad", 0.5);
  g.lineWidth = 3.5;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-8, 397);
  g.bezierCurveTo(40, 372, 110, 375, 154, 394);
  g.stroke();
  g.strokeStyle = rgba("#2b0817", 0.35);
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-8, 402);
  g.bezierCurveTo(42, 377, 110, 380, 152, 399);
  g.stroke();
  // fringe along the right fold
  for (let i = 0; i < 15; i++) {
    const t = i / 14;
    const fx = lerp(196, 224, t) + 2, fy = lerp(424, 478, t);
    g.strokeStyle = rgba(i % 3 === 0 ? "#ffdcc2" : "#b24357", 0.82);
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(fx, fy);
    g.quadraticCurveTo(fx + 9, fy + 3, fx + 15 + (i % 3) * 2, fy + 10);
    g.stroke();
  }
  g.restore();

  // ---------- wooden coaster under the mug
  g.save();
  g.fillStyle = lgrad(g, 0, 380, 0, 418, [[0, "#7a5038"], [0.5, "#4c2e27"], [1, "#201320"]]);
  g.beginPath();
  g.ellipse(353, 399, 93, 25, 0, 0, TAU);
  g.fill();
  g.fillStyle = lgrad(g, 280, 0, 430, 0, [[0, "#80563c"], [0.5, "#57372c"], [1, "#2e1e27"]]);
  g.beginPath();
  g.ellipse(353, 394, 93, 23, 0, 0, TAU);
  g.fill();
  g.strokeStyle = rgba("#eab58a", 0.26);
  g.lineWidth = 1.6;
  g.beginPath();
  g.ellipse(353, 393, 86, 20, 0, 0, TAU);
  g.stroke();
  g.strokeStyle = rgba("#1a0e13", 0.45);
  g.lineWidth = 1.2;
  g.beginPath();
  g.ellipse(353, 395, 66, 15, 0, 0, TAU);
  g.stroke();
  g.restore();

  // ---------- the stoneware mug, handle first
  const mugHandleGrad = lgrad(g, 404, 0, 474, 0, [[0, "#f6ddb7"], [0.45, "#d7c9c1"], [0.78, "#a7b7c8"], [1, "#738da9"]]);
  g.save();
  g.lineCap = "round";
  g.strokeStyle = rgba("#120b12", 0.55);
  g.lineWidth = 23;
  g.beginPath();
  g.moveTo(408, 286);
  g.bezierCurveTo(468, 270, 480, 340, 404, 350);
  g.stroke();
  g.strokeStyle = mugHandleGrad;
  g.lineWidth = 18;
  g.beginPath();
  g.moveTo(408, 286);
  g.bezierCurveTo(468, 270, 480, 340, 404, 350);
  g.stroke();
  g.strokeStyle = rgba("#fff5e0", 0.42);
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(416, 281);
  g.bezierCurveTo(462, 274, 470, 318, 446, 338);
  g.stroke();
  g.strokeStyle = rgba("#3f5d7c", 0.32);
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(448, 284);
  g.bezierCurveTo(479, 303, 470, 345, 420, 354);
  g.stroke();
  g.restore();

  // body silhouette
  const mugBody = () => {
    g.beginPath();
    g.moveTo(286, 252);
    g.bezierCurveTo(288, 300, 295, 362, 305, 388);
    g.quadraticCurveTo(310, 398, 324, 397);
    g.lineTo(380, 397);
    g.quadraticCurveTo(394, 398, 399, 388);
    g.bezierCurveTo(409, 362, 416, 300, 418, 252);
    g.closePath();
  };
  g.save();
  mugBody();
  g.fillStyle = lgrad(g, 286, 0, 418, 0, [[0, "#ffe1b4"], [0.22, "#f6ddc0"], [0.52, "#dacbc5"], [0.78, "#a9b8c9"], [1, "#7f99b4"]]);
  g.fill();
  g.save();
  mugBody();
  g.clip();
  // top to bottom modelling
  g.fillStyle = lgrad(g, 0, 252, 0, 398, [[0, rgba("#fff5e0", 0.28)], [0.28, rgba("#fff5e0", 0)], [0.74, rgba("#40232e", 0.14)], [1, rgba("#150b15", 0.42)]]);
  g.fillRect(280, 248, 145, 156);
  // right rim cool bounce
  g.fillStyle = lgrad(g, 360, 0, 420, 0, [[0, rgba("#48698c", 0)], [1, rgba("#48698c", 0.3)]]);
  g.fillRect(360, 250, 64, 150);
  // stoneware speckles on the cream glaze
  const spk = prng(0x5be7);
  for (let i = 0; i < 70; i++) {
    const x = rr(spk, 292, 412), y = rr(spk, 262, 326);
    g.fillStyle = rgba(spk() < 0.5 ? "#8e7060" : "#fff8ea", rr(spk, 0.12, 0.36));
    g.beginPath();
    g.arc(x, y, rr(spk, 0.4, 1.25), 0, TAU);
    g.fill();
  }
  // the hand-dipped berry glaze: an uneven tide line across the lower third
  const tide = (x) => 334 + Math.sin(x * 0.055 + 0.5) * 5 + Math.sin(x * 0.13) * 2.4 + (x - 350) * 0.02;
  g.beginPath();
  g.moveTo(282, 400);
  g.lineTo(282, tide(282));
  for (let x = 286; x <= 422; x += 6) g.lineTo(x, tide(x));
  g.lineTo(422, 400);
  g.closePath();
  g.fillStyle = lgrad(g, 286, 0, 418, 0, [[0, "#d85a63"], [0.22, "#bf3e52"], [0.55, "#9c2740"], [0.82, "#791a33"], [1, "#4d1127"]]);
  g.fill();
  // glaze highlight on the tide line
  g.strokeStyle = rgba("#ffd7c4", 0.48);
  g.lineWidth = 2.4;
  g.lineCap = "round";
  g.beginPath();
  for (let x = 290; x <= 414; x += 6) {
    const yy = tide(x) + 1.6;
    x === 290 ? g.moveTo(x, yy) : g.lineTo(x, yy);
  }
  g.stroke();
  // little cream snowflakes and dots printed on the berry dip
  const printFlake = (fx, fy, fr, a) => {
    g.save();
    g.translate(fx, fy);
    g.strokeStyle = rgba("#ffe4d0", a);
    g.fillStyle = rgba("#ffe4d0", a);
    g.lineCap = "round";
    for (let k = 0; k < 6; k++) {
      g.save();
      g.rotate((k * Math.PI) / 3);
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -fr);
      g.stroke();
      g.lineWidth = 1.1;
      for (const t of [0.55, 0.8]) {
        g.beginPath();
        g.moveTo(0, -fr * t);
        g.lineTo(fr * 0.28, -fr * (t + 0.22));
        g.moveTo(0, -fr * t);
        g.lineTo(-fr * 0.28, -fr * (t + 0.22));
        g.stroke();
      }
      g.restore();
    }
    g.beginPath();
    g.arc(0, 0, fr * 0.2, 0, TAU);
    g.fill();
    g.restore();
  };
  printFlake(326, 369, 10, 0.8);
  printFlake(380, 371, 12, 0.82);
  for (let i = 0; i < 12; i++) {
    const xx = 309 + (i % 6) * 15 + (i > 5 ? 7 : 0), yy = i > 5 ? 387 : 349 + Math.sin(xx * 0.08) * 2;
    g.fillStyle = rgba("#ffe4d0", 0.66);
    g.beginPath();
    g.arc(xx, yy, 1.35, 0, TAU);
    g.fill();
  }
  // soft vertical sheen along the left shoulder
  g.fillStyle = lgrad(g, 294, 0, 326, 0, [[0, rgba("#fff4df", 0.34)], [1, rgba("#fff4df", 0)]]);
  g.beginPath();
  g.ellipse(306, 290, 11, 52, 0.08, 0, TAU);
  g.fill();
  g.restore();
  // thin dark contour for definition, then soft occlusion at the foot
  g.strokeStyle = rgba("#1a0f16", 0.55);
  g.lineWidth = 1.4;
  mugBody();
  g.stroke();
  g.fillStyle = lgrad(g, 0, 380, 0, 399, [[0, rgba("#110a11", 0)], [1, rgba("#110a11", 0.46)]]);
  g.beginPath();
  g.ellipse(352, 395, 48, 8, 0, 0, Math.PI);
  g.fill();
  g.restore();

  // ---------- rim, cocoa and marshmallows
  g.save();
  // outer ceramic rim
  g.beginPath();
  g.ellipse(352, 252, 66, 18, 0, 0, TAU);
  g.fillStyle = lgrad(g, 286, 0, 418, 0, [[0, "#fff3d8"], [0.35, "#f0dcc2"], [0.7, "#c7c5c9"], [1, "#8da5be"]]);
  g.fill();
  g.strokeStyle = rgba("#22131a", 0.5);
  g.lineWidth = 1.3;
  g.stroke();
  // inner wall sliver
  g.beginPath();
  g.ellipse(352, 253.4, 60.5, 15.6, 0, 0, TAU);
  g.fillStyle = lgrad(g, 0, 238, 0, 270, [[0, "#4c3b3c"], [0.5, "#7c5b4a"], [1, "#a17a5e"]]);
  g.fill();
  // the cocoa itself
  g.beginPath();
  g.ellipse(352, 254, 58, 14, 0, 0, TAU);
  g.fillStyle = rgrad(g, 342, 250, 2, 66, [[0, "#8d4d2c"], [0.4, "#65311b"], [0.78, "#3a1811"], [1, "#220d0c"]]);
  g.fill();
  g.strokeStyle = rgba("#160909", 0.6);
  g.lineWidth = 1.4;
  g.stroke();
  // glossy swirls on the surface
  g.save();
  g.beginPath();
  g.ellipse(352, 254, 58, 14, 0, 0, TAU);
  g.clip();
  g.lineCap = "round";
  g.strokeStyle = rgba("#d99b63", 0.28);
  g.lineWidth = 2.2;
  g.beginPath();
  g.ellipse(346, 255, 42, 8.6, 0.03, 0.3, 2.2);
  g.stroke();
  g.strokeStyle = rgba("#ffdca9", 0.17);
  g.lineWidth = 1.4;
  g.beginPath();
  g.ellipse(350, 251, 49, 10.4, -0.02, 2.9, 5.2);
  g.stroke();
  for (let i = 0; i < 7; i++) {
    const a = rr(spk, 0, TAU), rd = rr(spk, 0.55, 0.94);
    g.strokeStyle = rgba("#e8b487", 0.36);
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(352 + Math.cos(a) * 58 * rd, 254 + Math.sin(a) * 14 * rd, rr(spk, 2, 4.2), rr(spk, 0.8, 1.6), rr(spk, -0.3, 0.3), 0, TAU);
    g.stroke();
  }
  g.restore();

  // marshmallows
  const marsh = (mx, my, mw, mh, rot, dust) => {
    g.save();
    g.translate(mx, my);
    g.rotate(rot);
    g.fillStyle = rgba("#190a09", 0.4);
    g.beginPath();
    g.ellipse(1.5, mh * 0.4, mw * 0.56, mh * 0.36, 0, 0, TAU);
    g.fill();
    rrPath(g, -mw / 2, -mh / 2, mw, mh, mh * 0.32);
    g.fillStyle = lgrad(g, 0, -mh / 2, 0, mh / 2, [[0, "#fffdf7"], [0.45, "#fff2dd"], [1, "#dcbda1"]]);
    g.fill();
    g.fillStyle = lgrad(g, -mw / 2, 0, mw / 2, 0, [[0, rgba("#ffd28e", 0.33)], [0.42, rgba("#ffffff", 0)], [1, rgba("#7697ba", 0.3)]]);
    g.fill();
    g.fillStyle = rgba("#ffffff", 0.55);
    rrPath(g, -mw * 0.34, -mh * 0.36, mw * 0.64, mh * 0.24, mh * 0.11);
    g.fill();
    g.strokeStyle = rgba("#a3775e", 0.3);
    g.lineWidth = 1;
    rrPath(g, -mw / 2 + 0.5, -mh / 2 + 0.5, mw - 1, mh - 1, mh * 0.31);
    g.stroke();
    if (dust) {
      const dd = prng(0xdc0a);
      for (let i = 0; i < 16; i++) {
        g.fillStyle = rgba(dd() < 0.6 ? "#74422a" : "#fff8eb", rr(dd, 0.28, 0.6));
        g.beginPath();
        g.arc(rr(dd, -mw * 0.4, mw * 0.4), rr(dd, -mh * 0.4, mh * 0.15), rr(dd, 0.5, 1.3), 0, TAU);
        g.fill();
      }
    }
    g.restore();
  };
  marsh(333, 247, 31, 20, -0.14, false);
  marsh(365, 244, 29, 19.5, 0.17, true);
  marsh(350, 255, 27, 17.5, 0.03, false);
  marsh(381, 254, 16, 12, -0.1, false);

  // the front lip of the rim slides over the cocoa
  g.lineCap = "round";
  g.strokeStyle = lgrad(g, 288, 0, 416, 0, [[0, "#fff2d8"], [0.5, "#e5d4bd"], [1, "#91a7bf"]]);
  g.lineWidth = 5;
  g.beginPath();
  g.ellipse(352, 252, 61.4, 15.6, 0, 0.12 * Math.PI, 0.88 * Math.PI);
  g.stroke();
  g.strokeStyle = rgba("#fff8ea", 0.72);
  g.lineWidth = 1.6;
  g.beginPath();
  g.ellipse(352, 252, 64.6, 17, 0, 1.06 * Math.PI, 1.55 * Math.PI);
  g.stroke();
  g.restore();

  // a cinnamon stick leaning in the mug, and a star anise on the rim
  g.save();
  g.translate(401, 236);
  g.rotate(-0.52);
  g.fillStyle = rgba("#120a0c", 0.4);
  rrPath(g, -6 + 3, -34 + 4, 13, 62, 5);
  g.fill();
  rrPath(g, -6, -34, 13, 62, 5);
  g.fillStyle = lgrad(g, -6, 0, 6, 0, [[0, "#a56943"], [0.45, "#7c482e"], [1, "#3a1d17"]]);
  g.fill();
  g.strokeStyle = rgba("#2c140f", 0.6);
  g.lineWidth = 1.2;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.moveTo(-2.5 + i * 2.6, -30);
    g.quadraticCurveTo(-1 + i * 2.6, 0, -2.5 + i * 2.6, 25);
    g.stroke();
  }
  g.strokeStyle = rgba("#f0b27a", 0.36);
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(-4.4, -30);
  g.quadraticCurveTo(-4, -5, -4.4, 15);
  g.stroke();
  g.fillStyle = "#3a1e18";
  g.beginPath();
  g.ellipse(0, -33, 6, 2.6, 0, 0, TAU);
  g.fill();
  g.strokeStyle = rgba("#d49662", 0.6);
  g.lineWidth = 1.1;
  g.beginPath();
  g.ellipse(0, -33, 3.4, 1.35, 0, 0, TAU);
  g.stroke();
  g.restore();
  // star anise resting on the back rim
  g.save();
  g.translate(424, 255);
  g.rotate(0.3);
  for (let k = 0; k < 8; k++) {
    g.save();
    g.rotate((k * TAU) / 8);
    g.fillStyle = lgrad(g, 0, 0, 0, -12, [[0, "#5e3b2c"], [1, "#2a1618"]]);
    g.beginPath();
    g.moveTo(-2.7, -1.5);
    g.quadraticCurveTo(-4.6, -7, 0, -12.5);
    g.quadraticCurveTo(4.2, -7, 2.7, -1.5);
    g.closePath();
    g.fill();
    g.fillStyle = rgba("#e8b475", 0.5);
    g.beginPath();
    g.ellipse(0, -8, 1.4, 2.5, 0, 0, TAU);
    g.fill();
    g.restore();
  }
  g.fillStyle = "#3c211b";
  g.beginPath();
  g.arc(0, 0, 4.3, 0, TAU);
  g.fill();
  g.fillStyle = rgba("#e8b475", 0.5);
  g.beginPath();
  g.arc(-1.1, -1.2, 1.3, 0, TAU);
  g.fill();
  g.restore();

  // ---------- steam: a soft warm plume with a few slow curling ribbons
  layerBlit(g, 9.5, (gg) => {
    gg.save();
    gg.globalCompositeOperation = "screen";
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const x = 350 - t * 20 + Math.sin(t * 5.6 + 0.5) * 14;
      const y = 228 - t * 132;
      const rx = 30 + t * 30, ry = 22 + t * 22;
      gg.save();
      gg.translate(x, y);
      gg.scale(1, ry / rx);
      const g2 = gg.createRadialGradient(0, 0, 0, 0, 0, rx);
      g2.addColorStop(0, rgba("#ffe5c5", 0.22 * (1 - t * 0.45)));
      g2.addColorStop(0.55, rgba("#ffe5c5", 0.1 * (1 - t * 0.4)));
      g2.addColorStop(1, rgba("#ffe5c5", 0));
      gg.fillStyle = g2;
      gg.beginPath();
      gg.arc(0, 0, rx, 0, TAU);
      gg.fill();
      gg.restore();
    }
    gg.restore();
  }, 0.95, "screen");
  layerBlit(g, 5.2, (gg) => {
    gg.save();
    gg.globalCompositeOperation = "screen";
    gg.lineCap = "round";
    const strands = [
      { pts: [[332, 238], [316, 206], [336, 176], [316, 142], [330, 110], [322, 82]], w: 17 },
      { pts: [[352, 234], [368, 202], [344, 172], [362, 136], [346, 106], [354, 74]], w: 19 },
      { pts: [[374, 238], [390, 208], [366, 180], [386, 150], [368, 120], [378, 94]], w: 14 },
    ];
    for (const { pts, w: ww } of strands) {
      const gs = gg.createLinearGradient(0, 236, 0, 80);
      gs.addColorStop(0, rgba("#ffe3c0", 0));
      gs.addColorStop(0.1, rgba("#ffe3c0", 0.4));
      gs.addColorStop(0.5, rgba("#ffe9cf", 0.26));
      gs.addColorStop(1, rgba("#ffe9cf", 0));
      for (let pass = 0; pass < 2; pass++) {
        gg.strokeStyle = gs;
        gg.lineWidth = pass === 0 ? ww : ww * 0.48;
        gg.globalAlpha = pass === 0 ? 0.42 : 0.62;
        gg.beginPath();
        gg.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
          gg.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
        }
        gg.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
        gg.stroke();
      }
    }
    gg.restore();
  }, 0.95, "screen");

  // ---------- snowflake cookies on a saucer
  const plate = (px, py) => {
    g.save();
    g.fillStyle = lgrad(g, 0, py - 26, 0, py + 26, [[0, "#b7bed0"], [0.45, "#7c7f97"], [1, "#3b3b55"]]);
    g.beginPath();
    g.ellipse(px, py + 5, 80, 24, 0, 0, TAU);
    g.fill();
    g.fillStyle = lgrad(g, px - 80, 0, px + 80, 0, [[0, "#f6e5ce"], [0.42, "#e4d1be"], [0.75, "#abb7c8"], [1, "#7f93ac"]]);
    g.beginPath();
    g.ellipse(px, py, 80, 24, 0, 0, TAU);
    g.fill();
    g.strokeStyle = rgba("#fff6e6", 0.62);
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(px, py, 76, 22, 0, 1.08 * Math.PI, 1.94 * Math.PI);
    g.stroke();
    g.fillStyle = rgba("#6e7d97", 0.3);
    g.beginPath();
    g.ellipse(px, py + 1.5, 55, 15.5, 0, 0, TAU);
    g.fill();
    g.strokeStyle = rgba("#c13d53", 0.78);
    g.lineWidth = 2.4;
    g.beginPath();
    g.ellipse(px, py, 68, 19, 0, 0.06 * Math.PI, 0.94 * Math.PI);
    g.stroke();
    g.strokeStyle = rgba("#fff2d6", 0.42);
    g.lineWidth = 1.1;
    g.beginPath();
    g.ellipse(px, py, 65, 17.6, 0, 0.08 * Math.PI, 0.92 * Math.PI);
    g.stroke();
    g.restore();
  };
  plate(534, 432);

  const cookie = (cx, cy, r, rot, kind, seed) => {
    const rc = prng(seed);
    g.save();
    g.translate(cx, cy);
    g.rotate(rot);
    g.fillStyle = rgba("#1b0d0e", 0.45);
    g.beginPath();
    g.ellipse(2, r * 0.26, r * 1.02, r * 0.85, 0, 0, TAU);
    g.fill();
    g.beginPath();
    const N = 26;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * TAU;
      const rad = r * (1 + 0.04 * Math.sin(a * 6 + 0.5) + 0.02 * Math.sin(a * 13));
      const x = Math.cos(a) * rad, y = Math.sin(a) * rad * 0.9;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
    g.fillStyle = rgrad(g, -r * 0.32, -r * 0.38, r * 0.1, r * 1.2, [[0, "#e8ae72"], [0.42, "#c38049"], [0.8, "#95552f"], [1, "#68351f"]]);
    g.fill();
    g.strokeStyle = rgba("#4a2316", 0.6);
    g.lineWidth = 1.4;
    g.stroke();
    for (let i = 0; i < 16; i++) {
      const a = rc() * TAU, rd = Math.sqrt(rc()) * r * 0.82;
      g.fillStyle = rgba(rc() < 0.5 ? "#713b22" : "#f2c795", rr(rc, 0.16, 0.34));
      g.beginPath();
      g.arc(Math.cos(a) * rd, Math.sin(a) * rd * 0.88, rr(rc, 0.6, 1.6), 0, TAU);
      g.fill();
    }
    g.strokeStyle = rgba("#fff2dc", 0.95);
    g.lineCap = "round";
    g.lineJoin = "round";
    if (kind === 0) {
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + 0.14;
        g.lineWidth = 3.1;
        g.beginPath();
        g.moveTo(Math.cos(a) * r * 0.14, Math.sin(a) * r * 0.125);
        g.lineTo(Math.cos(a) * r * 0.64, Math.sin(a) * r * 0.575);
        g.stroke();
        for (const tt of [0.4, 0.56]) {
          g.lineWidth = 2.2;
          const bx = Math.cos(a) * r * tt, by = Math.sin(a) * r * 0.9 * tt;
          for (const s of [-1, 1]) {
            const aa = a + s * 0.95;
            g.beginPath();
            g.moveTo(bx, by);
            g.lineTo(bx + Math.cos(aa) * r * 0.17, by + Math.sin(aa) * r * 0.15);
            g.stroke();
          }
        }
      }
      g.fillStyle = rgba("#fff2dc", 0.96);
      g.beginPath();
      g.arc(0, 0, r * 0.09, 0, TAU);
      g.fill();
    } else if (kind === 1) {
      g.lineWidth = 3;
      g.beginPath();
      for (let i = 0; i <= 10; i++) {
        const xx = lerp(-r * 0.6, r * 0.6, i / 10);
        const yy = (i % 2 ? -1 : 1) * r * 0.28 - r * 0.02;
        i ? g.lineTo(xx, yy) : g.moveTo(xx, yy);
      }
      g.stroke();
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(-r * 0.36, r * 0.3);
      g.quadraticCurveTo(0, r * 0.46, r * 0.38, r * 0.24);
      g.stroke();
    } else {
      g.fillStyle = rgba("#fff2dc", 0.96);
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 ? r * 0.17 : r * 0.42;
        const x = Math.cos(a) * rad, y = Math.sin(a) * rad * 0.9;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.closePath();
      g.fill();
      for (let k = 0; k < 5; k++) {
        const a = (k * TAU) / 5 + 0.35;
        g.beginPath();
        g.arc(Math.cos(a) * r * 0.64, Math.sin(a) * r * 0.55, r * 0.06, 0, TAU);
        g.fill();
      }
    }
    g.restore();
  };
  cookie(556, 419, 25, 0.1, 0, 0xc001);
  cookie(514, 418, 23, -0.16, 2, 0xc002);
  cookie(533, 432, 24, 0.05, 1, 0xc003);
  // crumbs and a dusting of icing sugar on the saucer
  for (let i = 0; i < 20; i++) {
    const a = rr(rng, 0, TAU), rd = rr(rng, 0.2, 0.95);
    g.fillStyle = rgba(rng() < 0.35 ? "#fff0d7" : "#9a5c35", rr(rng, 0.3, 0.7));
    g.beginPath();
    g.arc(534 + Math.cos(a) * 66 * rd, 433 + Math.sin(a) * 19 * rd, rr(rng, 0.6, 1.8), 0, TAU);
    g.fill();
  }

  // ---------- cinnamon sticks & star anise on the tabletop
  const stick = (x, y, len, wd, rot) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.fillStyle = rgba("#0b070b", 0.45);
    rrPath(g, -len / 2 + 2, -wd / 2 + 4, len, wd, wd * 0.35);
    g.fill();
    rrPath(g, -len / 2, -wd / 2, len, wd, wd * 0.35);
    g.fillStyle = lgrad(g, 0, -wd / 2, 0, wd / 2, [[0, "#b5784b"], [0.4, "#8b5433"], [0.8, "#58301f"], [1, "#351a17"]]);
    g.fill();
    g.strokeStyle = rgba("#2a130d", 0.55);
    g.lineWidth = 1.1;
    for (let i = 0; i < 3; i++) {
      const yy = -wd * 0.25 + i * wd * 0.25;
      g.beginPath();
      g.moveTo(-len * 0.42, yy);
      g.quadraticCurveTo(0, yy + 1.4, len * 0.4, yy - 0.5);
      g.stroke();
    }
    g.strokeStyle = rgba("#f3b980", 0.4);
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(-len * 0.42, -wd * 0.36);
    g.quadraticCurveTo(0, -wd * 0.42, len * 0.4, -wd * 0.32);
    g.stroke();
    // rolled ends
    g.fillStyle = "#2b1513";
    g.beginPath();
    g.ellipse(len / 2 - 1.5, 0, wd * 0.3, wd * 0.46, 0, 0, TAU);
    g.fill();
    g.strokeStyle = rgba("#e0a16d", 0.7);
    g.lineWidth = 1.1;
    g.beginPath();
    g.ellipse(len / 2 - 1.5, 0, wd * 0.16, wd * 0.26, 0, 0, TAU);
    g.stroke();
    g.restore();
  };
  stick(250, 434, 66, 10, 0.28);
  stick(264, 448, 60, 9, 0.5);
  stick(238, 449, 52, 8.5, -0.12);
  // star anise on the table
  g.save();
  g.translate(298, 445);
  g.rotate(-0.25);
  g.fillStyle = rgba("#0b070b", 0.4);
  g.beginPath();
  g.ellipse(2, 3, 15, 11, 0, 0, TAU);
  g.fill();
  for (let k = 0; k < 8; k++) {
    g.save();
    g.rotate((k * TAU) / 8 + 0.2);
    g.fillStyle = lgrad(g, 0, 0, 0, -17, [[0, "#7a4e35"], [0.5, "#543124"], [1, "#2a1618"]]);
    g.beginPath();
    g.moveTo(-3.1, -1);
    g.quadraticCurveTo(-5.3, -9, 0, -17);
    g.quadraticCurveTo(4.7, -9, 3.1, -1);
    g.closePath();
    g.fill();
    g.fillStyle = rgba("#f0bd7e", 0.52);
    g.beginPath();
    g.ellipse(0.6, -10.5, 1.7, 3.3, 0.1, 0, TAU);
    g.fill();
    g.restore();
  }
  g.fillStyle = "#3d221c";
  g.beginPath();
  g.arc(0, 0, 5.4, 0, TAU);
  g.fill();
  g.fillStyle = rgba("#f0bd7e", 0.55);
  g.beginPath();
  g.arc(-1.4, -1.5, 1.6, 0, TAU);
  g.fill();
  g.restore();

  // a final kiss of warm light on the whole table
  glow(g, 330, 390, 210, "#ffb565", 0.16, "screen", 0.42);
  // cool glint from the window along the mug's right shoulder
  glow(g, 420, 300, 85, "#8dbfe8", 0.15, "screen", 0.7);

  // ---------- ambient motes & finishing
  layerBlit(g, 2.4, (gg) => {
    const dm = prng(0xd057);
    for (let i = 0; i < 26; i++) {
      const x = rr(dm, 20, 620), y = rr(dm, 40, 440), r = rr(dm, 0.7, 2.2);
      gg.fillStyle = rgba(dm() < 0.75 ? "#ffd08d" : "#cfe5ff", rr(dm, 0.14, 0.42));
      gg.beginPath();
      gg.arc(x, y, r, 0, TAU);
      gg.fill();
    }
  }, 0.8, "screen");

  paperTooth(g, rng, { alpha: 0.07, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.72, grain: 0.038, tint: [1.03, 1.0, 0.965], cy: 0.5, bloom: 0.055 });
}

/* Crystalline fern tracing across a cold windowpane. */
function frostFern(g, rng, x, y, ang, len, depth = 4, alpha = 0.5) {
  g.save();
  g.lineCap = "round";
  const steps = 9;
  let px = x, py = y, a = ang;
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    const nx = px + Math.cos(a) * (len / steps);
    const ny = py + Math.sin(a) * (len / steps);
    g.strokeStyle = rgba("#d9edff", alpha * (1 - t * 0.5));
    g.lineWidth = Math.max(0.6, (depth + 1) * 0.48 * (1 - t * 0.5));
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(nx, ny);
    g.stroke();
    if (depth > 0 && i > 0 && i % 2 === 0) {
      for (const s of [-1, 1]) {
        frostFern(g, rng, nx, ny, a + s * (0.9 + rng() * 0.2), len * 0.34 * (1 - t * 0.46), depth - 1, alpha * 0.72);
      }
    }
    px = nx;
    py = ny;
    a += (rng() - 0.5) * 0.13;
  }
  g.restore();
}

/* A bare winter tree, drawn one bifurcating branch at a time. */
function bareTree(g, rng, x, baseY, h, color = "#0c1b2d", alpha = 1) {
  g.save();
  g.lineCap = "round";
  g.strokeStyle = color;
  g.globalAlpha *= alpha;
  const branch = (px, py, ang, len, wd, d) => {
    const mx = px + Math.cos(ang + 0.1) * len * 0.52, my = py + Math.sin(ang + 0.1) * len * 0.52;
    const nx = px + Math.cos(ang) * len, ny = py + Math.sin(ang) * len;
    g.lineWidth = Math.max(0.55, wd);
    g.beginPath();
    g.moveTo(px, py);
    g.quadraticCurveTo(mx, my, nx, ny);
    g.stroke();
    if (d <= 0) return;
    const n = 2 + (rng() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      branch(nx, ny, ang + rr(rng, -0.72, 0.72) + (i === 0 ? -0.22 : 0.22), len * rr(rng, 0.6, 0.8), wd * 0.64, d - 1);
    }
  };
  branch(x, baseY, -Math.PI / 2 + rr(rng, -0.07, 0.07), h * 0.4, Math.max(1.6, h * 0.046), 4);
  g.restore();
}

/* ====================================================================== *
 *  04 · 初雪来敲门 — candlelight inside, the first snow arriving outside.
 * ====================================================================== */
function sceneWindow(g, w, h, rng) {
  // ---------- dark room wall around the window
  g.fillStyle = lgrad(g, 0, 0, 0, h, [[0, "#090b16"], [0.45, "#13121f"], [0.8, "#1d131d"], [1, "#130e17"]]);
  g.fillRect(0, 0, w, h);
  // faint wallpaper motif
  const wp = prng(0x77aa1);
  for (let y = 14; y < 470; y += 34) {
    for (let x = 10 + ((y / 34) % 2) * 17; x < w; x += 34) {
      g.fillStyle = rgba("#39506c", wp() < 0.5 ? 0.06 : 0.035);
      g.beginPath();
      g.moveTo(x, y - 5);
      g.lineTo(x + 4, y);
      g.lineTo(x, y + 5);
      g.lineTo(x - 4, y);
      g.closePath();
      g.fill();
    }
  }
  glow(g, 150, 330, 280, "#ffb66a", 0.2, "screen", 0.82);

  const fx0 = 62, fy0 = 20, fx1 = 578, fy1 = 360, gx0 = 92, gy0 = 46, gx1 = 548, gy1 = 348;
  // ---------- outer wooden casing
  g.fillStyle = lgrad(g, 0, fy0, 0, fy1, [[0, "#332128"], [0.45, "#211821"], [1, "#120f19"]]);
  rrPath(g, fx0, fy0, fx1 - fx0, fy1 - fy0, 5);
  g.fill();
  g.strokeStyle = rgba("#b5815e", 0.38);
  g.lineWidth = 2;
  rrPath(g, fx0 + 2.5, fy0 + 2.5, fx1 - fx0 - 5, fy1 - fy0 - 5, 4);
  g.stroke();
  g.strokeStyle = rgba("#04060c", 0.65);
  g.lineWidth = 2.4;
  rrPath(g, fx0, fy0, fx1 - fx0, fy1 - fy0, 5);
  g.stroke();
  // casing corner ornaments
  for (const [cx, cy] of [[fx0 + 15, fy0 + 15], [fx1 - 15, fy0 + 15], [fx0 + 15, fy1 - 15], [fx1 - 15, fy1 - 15]]) {
    g.strokeStyle = rgba("#d3a173", 0.3);
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(cx, cy, 5, 0, TAU);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, 1.5, 0, TAU);
    g.stroke();
  }
  // dark reveal behind the glass
  g.fillStyle = "#050a15";
  g.fillRect(gx0 - 8, gy0 - 8, gx1 - gx0 + 16, gy1 - gy0 + 16);

  // ---------- everything seen through the pane
  g.save();
  g.beginPath();
  g.rect(gx0, gy0, gx1 - gx0, gy1 - gy0);
  g.clip();

  // dusk sky
  g.fillStyle = lgrad(g, 0, gy0, 0, gy1, [[0, "#061027"], [0.36, "#102a4e"], [0.64, "#2b5177"], [0.86, "#6987a6"], [1, "#9bb3c8"]]);
  g.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
  glow(g, 462, 282, 225, "#efad6e", 0.34, "screen", 0.4);
  glow(g, 270, 256, 170, "#7198bf", 0.3, "screen", 0.42);
  starfield(g, prng(0x44a1), { x0: gx0, y0: gy0, x1: gx1, y1: gy0 + 130, count: 44, big: 3, alpha: 0.62, maxR: 1.3 });
  // slow evening clouds
  layerBlit(g, 7, (gg) => {
    const rc = prng(0x91c0);
    for (let i = 0; i < 8; i++) {
      const x = rr(rc, gx0, gx1), y = rr(rc, 76, 178), rx = rr(rc, 60, 140), ry = rr(rc, 8, 18);
      gg.save();
      gg.translate(x, y);
      gg.scale(1, ry / rx);
      const cg = gg.createRadialGradient(0, 0, 0, 0, 0, rx);
      cg.addColorStop(0, rgba(rc() < 0.5 ? "#86a7c8" : "#c9a98f", rr(rc, 0.12, 0.24)));
      cg.addColorStop(1, rgba("#86a7c8", 0));
      gg.fillStyle = cg;
      gg.beginPath();
      gg.arc(0, 0, rx, 0, TAU);
      gg.fill();
      gg.restore();
    }
  }, 0.9, "screen");

  // far ridge
  mountainRange(g, prng(0x2231), {
    x0: gx0 - 6, x1: gx1 + 6, baseY: 300, height: 52, peaks: 4, jag: 0.35, bottomPad: 70,
    top: "#3d6184", bottom: "#254767", snowCol: "#c8dff3", snow: 0.42, lightSide: 1,
  });
  g.fillStyle = lgrad(g, 0, 268, 0, 320, [[0, rgba("#7c9fbe", 0)], [0.7, rgba("#97b3cc", 0.36)], [1, rgba("#b6cbdc", 0.55)]]);
  g.fillRect(gx0, 268, gx1 - gx0, 60);

  // ---------- snow-covered roofs of the little town
  const snowRow = lgrad(g, 0, 282, 0, gy1, [[0, "#c3d9ec"], [0.3, "#9bbad6"], [0.62, "#7092b3"], [1, "#45698b"]]);
  g.fillStyle = snowRow;
  g.beginPath();
  g.moveTo(gx0, 301);
  g.bezierCurveTo(170, 288, 250, 296, 320, 294);
  g.bezierCurveTo(390, 291, 452, 286, gx1, 291);
  g.lineTo(gx1, gy1);
  g.lineTo(gx0, gy1);
  g.closePath();
  g.fill();

  // bare trees behind the roofs
  bareTree(g, prng(0x7ee1), 122, 314, 116, "#0f2136", 0.92);
  bareTree(g, prng(0x7ee2), 506, 310, 92, "#12263d", 0.86);
  bareTree(g, prng(0x7ee3), 306, 300, 58, "#1e3b58", 0.62);

  // a row of small houses with thick white roofs
  const house = (hx, by, hw, hh, rh, wins, wall = "#1a2d46") => {
    g.fillStyle = lgrad(g, hx, by - hh, hx + hw, by, [[0, mix(wall, "#3e5975", 0.3)], [1, wall]]);
    g.fillRect(hx, by - hh, hw, hh);
    // faint plank lines
    g.strokeStyle = rgba("#0b1729", 0.38);
    g.lineWidth = 1;
    for (let yy = by - hh + 5; yy < by; yy += 5) {
      g.beginPath();
      g.moveTo(hx + 1, yy);
      g.lineTo(hx + hw - 1, yy);
      g.stroke();
    }
    // snow-laden gable
    g.beginPath();
    g.moveTo(hx - 6, by - hh + 2);
    g.quadraticCurveTo(hx + hw * 0.1, by - hh - rh * 0.3, hx + hw * 0.5, by - hh - rh);
    g.quadraticCurveTo(hx + hw * 0.9, by - hh - rh * 0.3, hx + hw + 6, by - hh + 2);
    g.quadraticCurveTo(hx + hw * 0.8, by - hh + 5, hx + hw * 0.5, by - hh - rh * 0.55);
    g.quadraticCurveTo(hx + hw * 0.2, by - hh + 5, hx - 6, by - hh + 2);
    g.closePath();
    g.fillStyle = lgrad(g, hx, by - hh - rh, hx + hw, by - hh + 4, [[0, "#eef6ff"], [0.55, "#c4dcef"], [1, "#86a8c8"]]);
    g.fill();
    // chimney with snow cap
    const chx = hx + hw * 0.67;
    g.fillStyle = "#1c3049";
    g.fillRect(chx, by - hh - rh * 0.74, hw * 0.13, rh * 0.68);
    g.fillStyle = "#e8f2fc";
    g.beginPath();
    g.ellipse(chx + hw * 0.065, by - hh - rh * 0.76, hw * 0.095, 2.6, 0, 0, TAU);
    g.fill();
    // windows: [u, v, lit]
    for (const [u, v, lit, ww, wh] of wins) {
      const wx = hx + hw * u, wy = by - hh * v;
      if (lit) {
        litWindow(g, wx, wy, ww, wh, { cols: 1, rows: 1, frameW: 1.4, core: "#fff0c1", mid: "#ffcb77", edge: "#e3964b" });
      } else {
        g.fillStyle = "#0c1c30";
        g.fillRect(wx - 1.4, wy - 1.4, ww + 2.8, wh + 2.8);
        g.fillStyle = "#1e3d5b";
        g.fillRect(wx, wy, ww, wh);
        g.strokeStyle = rgba("#b8d2e9", 0.22);
        g.lineWidth = 0.9;
        g.beginPath();
        g.moveTo(wx, wy + wh * 0.5);
        g.lineTo(wx + ww * 0.7, wy);
        g.stroke();
      }
    }
    // drift gathered at the wall
    g.fillStyle = rgba("#d9e9f8", 0.82);
    g.beginPath();
    g.ellipse(hx + hw * 0.5, by + 1.5, hw * 0.58, 4.2, 0, 0, TAU);
    g.fill();
  };
  house(98, 314, 52, 32, 25, [[0.2, 0.56, true, 8, 9], [0.59, 0.52, false, 8, 9]]);
  house(158, 310, 48, 28, 23, [[0.24, 0.58, false, 8, 8], [0.62, 0.54, true, 8, 8]]);
  house(214, 306, 54, 33, 26, [[0.18, 0.55, true, 8, 9], [0.52, 0.5, true, 8, 9], [0.78, 0.6, false, 7, 8]]);
  house(472, 310, 50, 30, 24, [[0.24, 0.56, true, 8, 9], [0.62, 0.48, true, 8, 9]]);
  house(526, 305, 42, 26, 21, [[0.26, 0.58, false, 7, 8], [0.62, 0.52, true, 7, 8]]);
  house(388, 302, 38, 23, 18, [[0.26, 0.6, true, 6.5, 7], [0.62, 0.5, false, 6.5, 7]], "#213954");
  house(296, 300, 34, 20, 16, [[0.28, 0.58, true, 6, 6.5]], "#223c58");

  // ---------- the lane, trodden through the snow
  g.fillStyle = lgrad(g, 0, 302, 0, gy1, [[0, rgba("#557999", 0.2)], [0.22, rgba("#4f7395", 0.64)], [0.7, rgba("#365b7e", 0.78)], [1, rgba("#244969", 0.86)]]);
  g.beginPath();
  g.moveTo(410, 304);
  g.quadraticCurveTo(360, 318, 262, 352);
  g.lineTo(402, 352);
  g.quadraticCurveTo(412, 326, 434, 304);
  g.closePath();
  g.fill();
  // low snow banks along the lane
  layerBlit(g, 2.4, (gg) => {
    for (const [x, y, rx, ry, a] of [[246, 332, 78, 10, 0.42], [462, 316, 58, 7, 0.38], [270, 344, 120, 9, 0.3], [478, 342, 84, 12, 0.35], [148, 325, 64, 7, 0.34]]) {
      gg.fillStyle = rgba("#e0eefb", a);
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, 0, 0, TAU);
      gg.fill();
    }
  }, 0.9, "screen");

  // ---------- footprints from the lane toward our door
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    const x = lerp(356, 286, t) + (i % 2 ? 5 : -5) * (1 - t * 0.3);
    const y = lerp(310, 344, t);
    g.fillStyle = rgba("#223f5e", 0.45 - t * 0.12);
    g.beginPath();
    g.ellipse(x, y, 2.2 + t * 2, 1 + t * 0.7, -0.3, 0, TAU);
    g.fill();
  }

  // ---------- the street lamp
  layerBlit(g, 6, (gg) => {
    const lg = gg.createRadialGradient(424, 166, 0, 424, 166, 160);
    lg.addColorStop(0, rgba("#ffe2a1", 0.78));
    lg.addColorStop(0.22, rgba("#ffc978", 0.44));
    lg.addColorStop(0.58, rgba("#ffb463", 0.14));
    lg.addColorStop(1, rgba("#ffb463", 0));
    gg.fillStyle = lg;
    gg.beginPath();
    gg.arc(424, 166, 160, 0, TAU);
    gg.fill();
  }, 0.95, "screen");
  glow(g, 424, 168, 74, "#ffd188", 0.66, "screen");
  // halo ring
  g.strokeStyle = rgba("#ffe3a7", 0.14);
  g.lineWidth = 2;
  g.beginPath();
  g.arc(424, 166, 42, 0, TAU);
  g.stroke();
  // pole
  g.strokeStyle = "#0c1728";
  g.lineWidth = 5.4;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(424, 186);
  g.lineTo(424, 326);
  g.stroke();
  g.strokeStyle = rgba("#7b9cbb", 0.42);
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(426, 190);
  g.lineTo(426, 324);
  g.stroke();
  // fluted base
  g.fillStyle = lgrad(g, 416, 0, 432, 0, [[0, "#233b58"], [0.5, "#13253a"], [1, "#081424"]]);
  g.beginPath();
  g.moveTo(416, 328);
  g.quadraticCurveTo(419, 316, 421, 311);
  g.lineTo(427, 311);
  g.quadraticCurveTo(429, 316, 432, 328);
  g.closePath();
  g.fill();
  g.fillStyle = rgba("#d7ebfb", 0.82);
  g.beginPath();
  g.ellipse(424, 329, 16, 4, 0, 0, TAU);
  g.fill();
  // lantern: crown, glass, cage
  g.fillStyle = "#0d192a";
  g.beginPath();
  g.moveTo(405, 148);
  g.lineTo(424, 136);
  g.lineTo(443, 148);
  g.closePath();
  g.fill();
  g.fillStyle = rgba("#eef7ff", 0.9);
  g.beginPath();
  g.moveTo(407, 146.5);
  g.lineTo(424, 136.5);
  g.lineTo(441, 146.5);
  g.quadraticCurveTo(424, 142.5, 407, 146.5);
  g.closePath();
  g.fill();
  g.fillStyle = "#0d192a";
  g.fillRect(422, 129, 4, 8);
  g.beginPath();
  g.arc(424, 127, 3, 0, TAU);
  g.fill();
  // glass housing
  g.beginPath();
  g.moveTo(408, 149);
  g.lineTo(440, 149);
  g.lineTo(434, 181);
  g.lineTo(414, 181);
  g.closePath();
  g.fillStyle = lgrad(g, 408, 0, 440, 0, [[0, "#ffda92"], [0.5, "#fff2c6"], [1, "#ffc56f"]]);
  g.fill();
  // bright heart of the lamp
  g.fillStyle = rgrad(g, 424, 165, 1, 20, [[0, rgba("#fffdf0", 1)], [0.4, rgba("#fff0b8", 0.8)], [1, rgba("#ffc66a", 0)]]);
  g.fillRect(406, 146, 38, 40);
  // cage bars
  g.strokeStyle = rgba("#1a2535", 0.86);
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(424, 149);
  g.lineTo(424, 181);
  g.moveTo(408, 149);
  g.lineTo(440, 149);
  g.moveTo(414, 181);
  g.lineTo(434, 181);
  g.stroke();
  g.strokeStyle = rgba("#ffcb7d", 0.5);
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(416, 151);
  g.lineTo(420, 180);
  g.moveTo(432, 151);
  g.lineTo(428, 180);
  g.stroke();
  // warm pool on the snow
  layerBlit(g, 3, (gg) => {
    gg.save();
    gg.translate(424, 324);
    gg.scale(1, 0.22);
    const pg = gg.createRadialGradient(0, 0, 0, 0, 0, 84);
    pg.addColorStop(0, rgba("#ffd58d", 0.6));
    pg.addColorStop(0.5, rgba("#ffc476", 0.26));
    pg.addColorStop(1, rgba("#ffc476", 0));
    gg.fillStyle = pg;
    gg.beginPath();
    gg.arc(0, 0, 84, 0, TAU);
    gg.fill();
    gg.restore();
  }, 0.95, "screen");

  // thin falling snow in the lane's light
  snowfall(g, rng, { count: 80, x0: gx0, y0: gy0, x1: gx1, y1: gy1, rMin: 0.25, rMax: 0.85, alpha: 0.6, tint: "#e6f1ff" });
  snowfall(g, rng, { count: 26, x0: 320, y0: 130, x1: 520, y1: 346, rMin: 0.6, rMax: 1.7, alpha: 0.72, tint: "#fff1d2" });
  snowfall(g, rng, { count: 30, x0: gx0, y0: gy0, x1: gx1, y1: gy1, rMin: 0.9, rMax: 2.4, alpha: 0.75, tint: "#f6faff", wind: 1.2 });

  // ---------- someone walking home in a berry-red coat
  g.save();
  g.translate(336, 331);
  layerBlit(g, 1.6, (gg) => {
    gg.fillStyle = rgba("#183351", 0.5);
    gg.beginPath();
    gg.ellipse(3, 2, 14, 4.2, 0, 0, TAU);
    gg.fill();
  });
  // legs
  g.strokeStyle = "#111a2a";
  g.lineWidth = 3.3;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-3.4, -11);
  g.lineTo(-4.6, 0);
  g.moveTo(3.4, -11);
  g.lineTo(5.2, -0.6);
  g.stroke();
  // boots
  g.fillStyle = "#1f1a24";
  g.beginPath();
  g.ellipse(-6, 0.4, 4.6, 2, 0, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(6.6, -0.3, 4.8, 2, 0, 0, TAU);
  g.fill();
  // long coat
  g.fillStyle = lgrad(g, -9, -31, 10, -8, [[0, "#f16b70"], [0.35, "#d14259"], [0.75, "#a12842"], [1, "#6f1930"]]);
  g.beginPath();
  g.moveTo(-7.5, -29);
  g.quadraticCurveTo(-10.5, -18, -9, -8);
  g.lineTo(9.5, -8);
  g.quadraticCurveTo(10, -19, 7, -29);
  g.closePath();
  g.fill();
  g.strokeStyle = rgba("#ffbcae", 0.45);
  g.lineWidth = 1.3;
  g.beginPath();
  g.moveTo(-5.2, -27);
  g.quadraticCurveTo(-7, -19, -6.2, -10);
  g.stroke();
  // cream scarf with trailing end
  g.fillStyle = "#f4d09a";
  g.beginPath();
  g.ellipse(0, -29.4, 8.2, 3.4, 0, 0, TAU);
  g.fill();
  g.beginPath();
  g.moveTo(4.5, -29);
  g.quadraticCurveTo(11, -24, 13, -15);
  g.lineTo(9.5, -14);
  g.quadraticCurveTo(8, -22, 2.5, -26);
  g.closePath();
  g.fill();
  // basket in hand
  g.strokeStyle = "#5b3a2c";
  g.lineWidth = 1.6;
  g.beginPath();
  g.arc(12, -15, 5.2, Math.PI, TAU);
  g.stroke();
  rrPath(g, 6.2, -15, 11.6, 8.5, 2.4);
  g.fillStyle = lgrad(g, 6, -15, 18, -6, [[0, "#a5724b"], [1, "#573226"]]);
  g.fill();
  g.fillStyle = rgba("#eddab9", 0.9);
  g.beginPath();
  g.ellipse(11.5, -15.4, 5.2, 2, 0, 0, TAU);
  g.fill();
  berry(g, 13, -16, 1.8);
  // head, rosy cheek & cream hat
  g.fillStyle = "#edc4a7";
  g.beginPath();
  g.arc(0, -36, 5.1, 0, TAU);
  g.fill();
  g.fillStyle = rgba("#e27f77", 0.5);
  g.beginPath();
  g.arc(-2.6, -34.8, 1.4, 0, TAU);
  g.fill();
  g.fillStyle = "#f7eee2";
  g.beginPath();
  g.arc(0, -39, 5.8, Math.PI, TAU);
  g.fill();
  g.fillRect(-6.2, -39.4, 12.4, 2.6);
  g.beginPath();
  g.arc(0, -44, 2.4, 0, TAU);
  g.fill();
  g.restore();

  // ---------- frost, condensation & glass reflections
  layerBlit(g, 3.5, (gg) => {
    for (const [fx, fy, fr] of [[gx0, gy1, 150], [gx1, gy0, 115], [gx0, gy0, 76], [gx1, gy1, 92]]) {
      const fg = gg.createRadialGradient(fx, fy, 4, fx, fy, fr);
      fg.addColorStop(0, rgba("#e8f3ff", 0.5));
      fg.addColorStop(0.42, rgba("#c8e0f6", 0.2));
      fg.addColorStop(1, rgba("#c8e0f6", 0));
      gg.fillStyle = fg;
      gg.beginPath();
      gg.arc(fx, fy, fr, 0, TAU);
      gg.fill();
    }
  }, 1, "screen");
  // ice ferns growing from the corners
  layerBlit(g, 0.5, (gg) => {
    const fr = prng(0xf005);
    frostFern(gg, fr, gx0 + 2, gy1 - 2, -0.52, 128, 4, 0.56);
    frostFern(gg, fr, gx0 + 2, gy1 - 48, -0.14, 78, 3, 0.4);
    frostFern(gg, fr, gx0 + 56, gy1 - 2, -1.05, 68, 3, 0.42);
    frostFern(gg, fr, gx1 - 2, gy0 + 2, 2.56, 112, 4, 0.5);
    frostFern(gg, fr, gx1 - 2, gy0 + 46, 2.94, 68, 3, 0.36);
    frostFern(gg, fr, gx1 - 54, gy0 + 2, 2.08, 64, 3, 0.4);
    frostFern(gg, fr, gx0 + 2, gy0 + 108, 0.32, 62, 3, 0.32);
    frostFern(gg, fr, gx1 - 2, gy1 - 128, -2.86, 60, 3, 0.3);
  }, 0.92, "screen");
  // condensation beads sliding down the warm side
  for (let i = 0; i < 24; i++) {
    const dx = rr(rng, gx0 + 8, gx1 - 8), dy = rr(rng, gy1 - 86, gy1 - 5);
    const rr0 = rr(rng, 1, 3.4) * (0.6 + (dy - (gy1 - 86)) / 100);
    g.fillStyle = rgba("#dbeaf8", rr(rng, 0.1, 0.24));
    g.beginPath();
    g.ellipse(dx, dy, rr0, rr0 * 1.35, 0, 0, TAU);
    g.fill();
    g.fillStyle = rgba("#ffffff", 0.4);
    g.beginPath();
    g.arc(dx - rr0 * 0.3, dy - rr0 * 0.4, rr0 * 0.35, 0, TAU);
    g.fill();
    if (rng() < 0.3) {
      g.strokeStyle = rgba("#dbeaf8", 0.14);
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(dx, dy - rr0);
      g.lineTo(dx - 0.6, dy - rr0 - rr(rng, 9, 24));
      g.stroke();
    }
  }
  // reflections of the room in the glass
  layerBlit(g, 5, (gg) => {
    for (const [cx, wd, a] of [[178, 32, 0.055], [224, 11, 0.05], [452, 44, 0.045]]) {
      gg.save();
      gg.translate(cx, gy0);
      gg.rotate(0.42);
      gg.fillStyle = rgba("#f3f9ff", a);
      gg.fillRect(0, -120, wd, 700);
      gg.restore();
    }
    const ggold = gg.createRadialGradient(268, 300, 0, 268, 300, 30);
    ggold.addColorStop(0, rgba("#ffd089", 0.22));
    ggold.addColorStop(1, rgba("#ffd089", 0));
    gg.fillStyle = ggold;
    gg.beginPath();
    gg.arc(268, 300, 30, 0, TAU);
    gg.fill();
  }, 1, "screen");
  // inner shadow all round the glass
  g.strokeStyle = "rgba(3,7,14,0.5)";
  g.lineWidth = 10;
  g.strokeRect(gx0 - 1, gy0 - 1, gx1 - gx0 + 2, gy1 - gy0 + 2);
  g.restore();

  // ---------- mullions & sash bars
  layerBlit(g, 1.6, (gg) => {
    gg.fillStyle = rgba("#04070e", 0.55);
    gg.fillRect(244, gy0, 12, gy1 - gy0);
    gg.fillRect(395, gy0, 12, gy1 - gy0);
    gg.fillRect(gx0, 191, gx1 - gx0, 11);
  }, 1, "source-over");
  for (const bx of [244, 396]) {
    g.fillStyle = lgrad(g, bx - 5, 0, bx + 5, 0, [[0, "#4e3530"], [0.22, "#2c1e25"], [0.7, "#1c141e"], [1, "#0b0c15"]]);
    g.fillRect(bx - 5, gy0, 10, gy1 - gy0);
    g.strokeStyle = rgba("#d4a17b", 0.34);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(bx - 4, gy0);
    g.lineTo(bx - 4, gy1);
    g.stroke();
    g.strokeStyle = rgba("#91b6d6", 0.28);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(bx + 4, gy0);
    g.lineTo(bx + 4, gy1);
    g.stroke();
    g.fillStyle = "rgba(4,6,12,0.35)";
    g.fillRect(bx + 5, gy0, 2.2, gy1 - gy0);
  }
  g.fillStyle = lgrad(g, 0, 193, 0, 204, [[0, "#4e3530"], [0.25, "#2c1e25"], [0.72, "#1c141e"], [1, "#0b0c15"]]);
  g.fillRect(gx0, 193, gx1 - gx0, 10);
  g.strokeStyle = rgba("#d4a17b", 0.34);
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(gx0, 194);
  g.lineTo(gx1, 194);
  g.stroke();
  g.strokeStyle = rgba("#91b6d6", 0.25);
  g.beginPath();
  g.moveTo(gx0, 202);
  g.lineTo(gx1, 202);
  g.stroke();
  // brass sash latch
  g.fillStyle = "#7a603d";
  rrPath(g, 310, 195, 22, 7, 3);
  g.fill();
  g.fillStyle = rgba("#ffe0a3", 0.6);
  g.fillRect(312, 196, 16, 1.6);
  // frame inner lip
  g.strokeStyle = "#1d141d";
  g.lineWidth = 8;
  g.strokeRect(gx0 - 4, gy0 - 4, gx1 - gx0 + 8, gy1 - gy0 + 8);
  g.strokeStyle = rgba("#e3b386", 0.28);
  g.lineWidth = 1.4;
  g.strokeRect(gx0 + 0.5, gy0 + 0.5, gx1 - gx0 - 1, gy1 - gy0 - 1);

  // ---------- deep window sill catching the candlelight
  g.save();
  g.beginPath();
  g.moveTo(70, 358);
  g.lineTo(570, 358);
  g.lineTo(608, 400);
  g.lineTo(32, 400);
  g.closePath();
  g.fillStyle = lgrad(g, 32, 0, 608, 0, [[0, "#c18d66"], [0.22, "#946a4e"], [0.5, "#6b493c"], [0.8, "#4b3338"], [1, "#32242d"]]);
  g.fill();
  g.save();
  g.clip();
  // wood grain across the sill top
  const sg = prng(0x5111);
  for (let i = 0; i < 16; i++) {
    const yy = rr(sg, 360, 398);
    g.strokeStyle = rgba(sg() < 0.5 ? "#2a191d" : "#f2c196", rr(sg, 0.08, 0.2));
    g.lineWidth = rr(sg, 0.7, 1.5);
    g.beginPath();
    g.moveTo(40, yy);
    g.bezierCurveTo(200, yy + rr(sg, -3, 3), 430, yy + rr(sg, -3, 3), 600, yy + rr(sg, -2, 2));
    g.stroke();
  }
  g.fillStyle = rgrad(g, 152, 376, 8, 230, [[0, rgba("#ffcb88", 0.38)], [0.5, rgba("#ffb56a", 0.15)], [1, rgba("#ffb56a", 0)]]);
  g.fillRect(0, 356, 640, 46);
  g.fillStyle = lgrad(g, 500, 0, 610, 0, [[0, rgba("#759fc8", 0)], [1, rgba("#759fc8", 0.22)]]);
  g.fillRect(450, 356, 180, 46);
  g.restore();
  // front fascia of the sill
  g.fillStyle = lgrad(g, 0, 400, 0, 434, [[0, "#4c3132"], [0.45, "#342428"], [1, "#17121c"]]);
  g.fillRect(32, 400, 576, 33);
  g.strokeStyle = rgba("#f4c195", 0.4);
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(32, 400.8);
  g.lineTo(608, 400.8);
  g.stroke();
  g.strokeStyle = rgba("#0a0810", 0.62);
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(32, 433);
  g.lineTo(609, 433);
  g.stroke();
  g.strokeStyle = rgba("#c79a7a", 0.16);
  g.lineWidth = 1;
  for (const yy of [411, 422]) {
    g.beginPath();
    g.moveTo(38, yy);
    g.lineTo(602, yy);
    g.stroke();
  }
  g.restore();
  g.fillStyle = lgrad(g, 0, 434, 0, 480, [[0, rgba("#04060d", 0.68)], [1, rgba("#04060d", 0)]]);
  g.fillRect(0, 434, w, 46);

  // ---------- a candle in a glass jar, left on the sill
  layerBlit(g, 4, (gg) => {
    const cg = gg.createRadialGradient(148, 336, 2, 148, 336, 210);
    cg.addColorStop(0, rgba("#ffd18a", 0.56));
    cg.addColorStop(0.3, rgba("#ffb96c", 0.26));
    cg.addColorStop(0.66, rgba("#ffab58", 0.08));
    cg.addColorStop(1, rgba("#ffab58", 0));
    gg.fillStyle = cg;
    gg.beginPath();
    gg.arc(148, 336, 210, 0, TAU);
    gg.fill();
  }, 0.9, "screen");
  g.save();
  // shadow on the sill
  g.fillStyle = rgba("#150a10", 0.5);
  g.beginPath();
  g.ellipse(156, 390, 40, 8, 0, 0, TAU);
  g.fill();
  const jx = 148, jw = 50, jt = 322, jb = 387;
  // wax column inside
  rrPath(g, jx - jw / 2 + 3.5, jt + 2, jw - 7, jb - jt - 5, 7);
  g.fillStyle = lgrad(g, jx - jw / 2, 0, jx + jw / 2, 0, [[0, "#fff3d5"], [0.4, "#f6d8a8"], [0.78, "#d3a26c"], [1, "#9e724e"]]);
  g.fill();
  // melted lip
  g.fillStyle = "#fff3d7";
  g.beginPath();
  g.ellipse(jx, jt + 11, 18.5, 4.8, 0, 0, TAU);
  g.fill();
  g.fillStyle = rgba("#e8bf89", 0.85);
  g.beginPath();
  g.ellipse(jx, jt + 12.4, 16.5, 4.2, 0, 0, TAU);
  g.fill();
  g.fillStyle = "#fff6e0";
  g.beginPath();
  g.ellipse(jx, jt + 11.4, 15, 3.4, 0, 0, TAU);
  g.fill();
  // wax drips on the glass
  g.fillStyle = rgba("#fff1d0", 0.82);
  g.beginPath();
  g.moveTo(jx - 14, jt + 12);
  g.quadraticCurveTo(jx - 17, jt + 25, jx - 13.5, jt + 29);
  g.quadraticCurveTo(jx - 10, jt + 24, jx - 9, jt + 13);
  g.closePath();
  g.fill();
  // glass jar overlay
  rrPath(g, jx - jw / 2, jt, jw, jb - jt, 10);
  g.fillStyle = lgrad(g, jx - jw / 2, 0, jx + jw / 2, 0, [[0, rgba("#ffe8bd", 0.28)], [0.35, rgba("#fff0d0", 0.08)], [0.76, rgba("#c6d1db", 0.16)], [1, rgba("#9ab1c9", 0.28)]]);
  g.fill();
  g.strokeStyle = rgba("#fff3db", 0.42);
  g.lineWidth = 1.5;
  rrPath(g, jx - jw / 2, jt, jw, jb - jt, 10);
  g.stroke();
  // glass highlights
  g.lineCap = "round";
  g.strokeStyle = rgba("#fffaef", 0.64);
  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(jx - 18.5, jt + 18);
  g.quadraticCurveTo(jx - 22.5, jt + 33, jx - 20, jt + 50);
  g.stroke();
  g.strokeStyle = rgba("#fff4dd", 0.32);
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(jx - 15, jt + 14);
  g.quadraticCurveTo(jx - 17.3, jt + 22, jx - 15.5, jt + 29);
  g.stroke();
  g.strokeStyle = rgba("#8eaac5", 0.55);
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(jx + 20, jt + 20);
  g.lineTo(jx + 20, jt + 54);
  g.stroke();
  // rim of the jar
  g.strokeStyle = rgba("#fff1d4", 0.6);
  g.lineWidth = 2.2;
  g.beginPath();
  g.ellipse(jx, jt, jw / 2, 5, 0, 0, TAU);
  g.stroke();
  g.fillStyle = rgba("#ffeac2", 0.24);
  g.beginPath();
  g.ellipse(jx, jt, jw / 2, 5, 0, 0, TAU);
  g.fill();
  // wick & flame
  g.strokeStyle = "#2f1d18";
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(jx, jt + 10);
  g.lineTo(jx + 0.4, jt + 3);
  g.stroke();
  g.save();
  g.globalCompositeOperation = "lighter";
  // flame halo
  const fgl = g.createRadialGradient(jx, jt - 6, 0, jx, jt - 6, 44);
  fgl.addColorStop(0, rgba("#ffe7a4", 0.66));
  fgl.addColorStop(0.3, rgba("#ffc66e", 0.28));
  fgl.addColorStop(1, rgba("#ffb45a", 0));
  g.fillStyle = fgl;
  g.beginPath();
  g.arc(jx, jt - 6, 44, 0, TAU);
  g.fill();
  // teardrop of flame
  g.beginPath();
  g.moveTo(jx, jt - 25);
  g.bezierCurveTo(jx + 10, jt - 11, jx + 8, jt - 1, jx, jt + 1);
  g.bezierCurveTo(jx - 8, jt - 1, jx - 10, jt - 11, jx, jt - 25);
  g.closePath();
  g.fillStyle = lgrad(g, 0, jt - 25, 0, jt + 1, [[0, "#ffd27c"], [0.42, "#ffc15d"], [1, "#f2923c"]]);
  g.fill();
  g.beginPath();
  g.moveTo(jx, jt - 17);
  g.bezierCurveTo(jx + 5, jt - 8, jx + 4.4, jt - 1.4, jx, jt - 0.4);
  g.bezierCurveTo(jx - 4.4, jt - 1.4, jx - 5, jt - 8, jx, jt - 17);
  g.closePath();
  g.fillStyle = "#fff2c2";
  g.fill();
  g.fillStyle = "rgba(255,253,237,0.95)";
  g.beginPath();
  g.ellipse(jx, jt - 4, 2.5, 4.2, 0, 0, TAU);
  g.fill();
  g.restore();
  g.restore();

  // ---------- an envelope with a berry wax seal
  g.save();
  g.translate(408, 382);
  g.rotate(-0.045);
  g.fillStyle = rgba("#100910", 0.48);
  g.beginPath();
  g.ellipse(2, 12, 48, 12, 0, 0, TAU);
  g.fill();
  g.beginPath();
  g.moveTo(-42, -8);
  g.lineTo(36, -16);
  g.lineTo(48, 4);
  g.lineTo(-32, 13);
  g.closePath();
  g.fillStyle = lgrad(g, -42, -16, 48, 13, [[0, "#f9e9ce"], [0.5, "#dcc6ad"], [0.82, "#b7b3b5"], [1, "#8fa4ba"]]);
  g.fill();
  g.strokeStyle = rgba("#6e5548", 0.55);
  g.lineWidth = 1.2;
  g.stroke();
  g.strokeStyle = rgba("#8d7060", 0.7);
  g.lineWidth = 1.3;
  g.beginPath();
  g.moveTo(-42, -8);
  g.lineTo(1, 4);
  g.lineTo(36, -16);
  g.stroke();
  g.strokeStyle = rgba("#9a7e66", 0.45);
  g.lineWidth = 1.1;
  g.beginPath();
  g.moveTo(-32, 13);
  g.lineTo(-3, 1.8);
  g.moveTo(48, 4);
  g.lineTo(8, 4.2);
  g.stroke();
  // wax seal
  g.fillStyle = "#70152b";
  g.beginPath();
  g.arc(4, 4.2, 10.6, 0, TAU);
  g.fill();
  g.fillStyle = rgrad(g, 0, 0, 1, 11, [[0, "#ee6971"], [0.5, "#bd2d48"], [1, "#7d1831"]]);
  g.beginPath();
  g.arc(3.4, 3.2, 8.7, 0, TAU);
  g.fill();
  g.strokeStyle = rgba("#ffd0bc", 0.6);
  g.lineWidth = 1.2;
  for (let k = 0; k < 3; k++) {
    g.save();
    g.translate(3.4, 3.2);
    g.rotate((k * Math.PI) / 3);
    g.beginPath();
    g.moveTo(0, -5);
    g.lineTo(0, 5);
    g.stroke();
    g.restore();
  }
  g.restore();

  // ---------- pine sprigs, holly & a gold bauble on the sill's right
  g.save();
  bough(g, rng, 593, 388, 3.3, 104, {
    tones: ["#041a21", "#0b2d31", "#1a4744", "#3d6f6f"], snow: 0.55, snowCol: "#eef8ff", needleScale: 0.12, width: 1.15, droop: 0.1,
  });
  g.fillStyle = rgba("#100910", 0.42);
  g.beginPath();
  g.ellipse(540, 394, 22, 5.5, 0, 0, TAU);
  g.fill();
  g.restore();
  holly(g, rng, 585, 396, 60, 2.95, { snow: 0.45 });
  // bauble
  g.save();
  g.fillStyle = rgba("#0e080e", 0.48);
  g.beginPath();
  g.ellipse(540, 392, 19, 5.5, 0, 0, TAU);
  g.fill();
  g.fillStyle = rgrad(g, 533, 372, 2, 23, [[0, "#fff4ca"], [0.22, "#ffd784"], [0.55, "#dc9a48"], [0.82, "#99602e"], [1, "#4d2c25"]]);
  g.beginPath();
  g.arc(540, 379, 16.5, 0, TAU);
  g.fill();
  g.strokeStyle = rgba("#5b8fb7", 0.5);
  g.lineWidth = 2;
  g.beginPath();
  g.arc(540, 379, 15, 0.25, 1.15);
  g.stroke();
  // embossed stars & a little ribbon
  const ob = prng(0x0ba1);
  for (let i = 0; i < 9; i++) {
    const a = ob() * TAU, rd = rr(ob, 3, 12);
    g.fillStyle = rgba(i % 3 === 0 ? "#8a243c" : "#fff0b5", 0.78);
    g.beginPath();
    g.arc(540 + Math.cos(a) * rd, 379 + Math.sin(a) * rd * 0.95, rr(ob, 0.8, 1.5), 0, TAU);
    g.fill();
  }
  g.fillStyle = rgba("#fff8e7", 0.8);
  g.beginPath();
  g.ellipse(534.5, 372.5, 4.8, 3, -0.5, 0, TAU);
  g.fill();
  // cap & loop
  g.fillStyle = lgrad(g, 532, 0, 548, 0, [[0, "#f3d18e"], [0.5, "#a67c45"], [1, "#573a2b"]]);
  rrPath(g, 533, 357, 14, 7, 2.2);
  g.fill();
  g.strokeStyle = "#8c6a3e";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(540, 355, 4.5, 0.2, Math.PI - 0.2 + 0.6);
  g.stroke();
  g.restore();

  // ---------- berry velvet curtains with golden tie-backs
  const curtain = (s) => {
    g.save();
    const innerTop = s < 0 ? 112 : 528;
    const waist = s < 0 ? 70 : 570;
    const innerBot = s < 0 ? 140 : 500;
    const outer = s < 0 ? -24 : 664;
    const body = () => {
      g.beginPath();
      g.moveTo(outer, -10);
      g.lineTo(innerTop, -10);
      g.bezierCurveTo(s < 0 ? 102 : 538, 80, waist + s * -6, 190, waist, 252);
      g.bezierCurveTo(waist + s * -2, 330, s < 0 ? 110 : 530, 410, innerBot, 492);
      g.lineTo(outer, 492);
      g.closePath();
    };
    body();
    g.fillStyle = s < 0
      ? lgrad(g, -24, 0, 128, 0, [[0, "#250917"], [0.3, "#501226"], [0.62, "#7f1e37"], [0.86, "#b23c51"], [1, "#d05a65"]])
      : lgrad(g, 512, 0, 664, 0, [[0, "#d05a65"], [0.14, "#b23c51"], [0.38, "#7f1e37"], [0.7, "#501226"], [1, "#250917"]]);
    g.fill();
    g.save();
    body();
    g.clip();
    const rc = prng(s < 0 ? 0xc01 : 0xc02);
    // deep folds
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const tx = lerp(s < 0 ? -4 : 644, s < 0 ? 100 : 540, t);
      const wx = lerp(s < 0 ? -6 : 646, s < 0 ? 68 : 574, t);
      const bx = lerp(s < 0 ? -4 : 644, s < 0 ? 130 : 512, t);
      const darkFold = i % 2 === 0;
      g.strokeStyle = rgba(darkFold ? "#1f0613" : "#ffb9a5", darkFold ? 0.3 : 0.15);
      g.lineWidth = rr(rc, 5, 12);
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(tx, -8);
      g.bezierCurveTo(lerp(tx, wx, 0.8), 88, wx, 186, wx, 252);
      g.bezierCurveTo(wx, 322, lerp(wx, bx, 0.72), 406, bx, 492);
      g.stroke();
    }
    // soft sheen down the light-facing edge
    g.fillStyle = lgrad(g, s < 0 ? 30 : 510, 0, s < 0 ? 116 : 640, 0, [[0, rgba("#ffd0ae", 0)], [0.82, rgba("#ffd0ae", s < 0 ? 0.2 : 0)], [1, rgba("#ffd0ae", s < 0 ? 0.26 : 0.1)]]);
    g.fillRect(s < 0 ? 0 : 500, -10, 150, 510);
    g.restore();
    // golden tie-back rope
    const tie = (x0, y0, x1, y1, cx, cy) => {
      g.lineCap = "round";
      g.strokeStyle = rgba("#3a2018", 0.5);
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo(cx, cy, x1, y1);
      g.stroke();
      g.strokeStyle = lgrad(g, Math.min(x0, x1), 0, Math.max(x0, x1), 0, [[0, "#8c5f32"], [0.4, "#f3d18b"], [0.7, "#d5a35d"], [1, "#8f6032"]]);
      g.lineWidth = 8;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo(cx, cy, x1, y1);
      g.stroke();
      g.strokeStyle = rgba("#fff1c5", 0.5);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x0 + 4, y0 - 2);
      g.quadraticCurveTo(cx, cy - 3, x1 - 4, y1 - 2);
      g.stroke();
      // tassel
      const tx = x1 - s * 2, ty = y1 + 5;
      g.strokeStyle = "#c19554";
      g.lineWidth = 3.6;
      g.beginPath();
      g.moveTo(tx, ty);
      g.quadraticCurveTo(tx + s * 3, ty + 24, tx + s * 1, ty + 40);
      g.stroke();
      g.fillStyle = lgrad(g, tx - 8, 0, tx + 8, 0, [[0, "#956530"], [0.5, "#f4d590"], [1, "#8c5d2f"]]);
      g.beginPath();
      g.ellipse(tx + s, ty + 42, 7, 5.5, 0, 0, TAU);
      g.fill();
      g.fillStyle = "#e4bc7c";
      g.beginPath();
      g.moveTo(tx - 7 + s, ty + 44);
      g.lineTo(tx + 8 + s, ty + 44);
      g.lineTo(tx + 11 + s, ty + 78);
      g.lineTo(tx - 10 + s, ty + 78);
      g.closePath();
      g.fill();
      g.strokeStyle = rgba("#7e5329", 0.55);
      g.lineWidth = 1.1;
      for (let k = 0; k < 6; k++) {
        g.beginPath();
        g.moveTo(tx - 6 + k * 2.7 + s, ty + 47);
        g.lineTo(tx - 8 + k * 3.6 + s, ty + 78);
        g.stroke();
      }
    };
    if (s < 0) tie(-8, 259, 71, 258, 34, 286);
    else tie(648, 259, 569, 258, 606, 286);
    g.restore();
  };
  curtain(-1);
  curtain(1);

  // ---------- finish: warm candle bloom over the cool pane
  glow(g, 148, 318, 250, "#ffb86d", 0.2, "screen", 0.82);
  glow(g, 148, 320, 62, "#ffe2a7", 0.32, "screen", 0.95);
  // a breath of cool window light on the right shoulder of the sill
  glow(g, 500, 360, 160, "#86b4dd", 0.13, "screen", 0.5);

  paperTooth(g, rng, { alpha: 0.065, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.66, grain: 0.035, tint: [1.015, 1.0, 0.995], cy: 0.5, bloom: 0.05 });
}

/* ====================================================================== *
 *  05 · 炉边挂袜时 — four hand-knitted stockings above a roaring hearth.
 * ====================================================================== */
const STOCK_PAL = {
  cable: { body: ["#db5562", "#b3354e", "#7f1e37", "#491025"], cuff: ["#fff5e3", "#edd8bd", "#b7a298"], patch: "#5c142b" },
  fairisle: { body: ["#f6e8d1", "#dcc7a8", "#b29e92", "#7e8594"], cuff: ["#d05a64", "#a72f48", "#68172f"], patch: "#a42c46" },
  snow: { body: ["#b6d8ee", "#83b4d5", "#5588ae", "#315575"], cuff: ["#fff6e8", "#eedbc2", "#b5a69d"], patch: "#f0e5d4" },
  stars: { body: ["#365a7b", "#24425f", "#172f4b", "#0c1d34"], cuff: ["#d25a65", "#ad3049", "#64152c"], patch: "#d5a45a" },
};

function drawStocking(g, rng, { x, topY = 216, s = 0.92, toe = 1, rot = 0, kind = "cable", charm = "star" }) {
  const pal = STOCK_PAL[kind];
  g.save();
  g.translate(x, topY);
  g.rotate(rot);
  g.scale(s, s);
  // brass peg & hanging loop
  g.fillStyle = "#17121d";
  g.beginPath();
  g.arc(0, -7, 3.5, 0, TAU);
  g.fill();
  g.fillStyle = "#d5a662";
  g.beginPath();
  g.arc(-0.8, -8, 1.5, 0, TAU);
  g.fill();
  g.strokeStyle = rgba("#b98b54", 0.92);
  g.lineWidth = 3;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-5, -8);
  g.quadraticCurveTo(0, -17, 5, -8);
  g.stroke();

  g.save();
  if (toe < 0) g.scale(-1, 1);
  const body = () => {
    g.beginPath();
    g.moveTo(-31, 20);
    g.lineTo(-33, 92);
    g.bezierCurveTo(-35, 110, -55, 120, -58, 142);
    g.bezierCurveTo(-61, 164, -42, 174, -18, 173);
    g.lineTo(34, 172);
    g.bezierCurveTo(58, 172, 85, 168, 97, 152);
    g.bezierCurveTo(105, 140, 101, 122, 87, 114);
    g.bezierCurveTo(75, 107, 58, 108, 42, 112);
    g.bezierCurveTo(36, 112, 33, 102, 33, 92);
    g.lineTo(32, 20);
    g.closePath();
  };
  // soft contact shadow on the fireplace
  g.save();
  g.shadowColor = "rgba(2,5,12,0.62)";
  g.shadowBlur = 12;
  g.shadowOffsetX = 4;
  g.shadowOffsetY = 6;
  body();
  g.fillStyle = "#080912";
  g.fill();
  g.restore();

  body();
  g.fillStyle = lgrad(g, -58, 0, 104, 0, [[0, pal.body[0]], [0.34, pal.body[1]], [0.74, pal.body[2]], [1, pal.body[3]]]);
  g.fill();
  g.save();
  body();
  g.clip();
  // shadow cast by the cuff
  g.fillStyle = lgrad(g, 0, 24, 0, 92, [[0, rgba("#050811", 0.42)], [0.4, rgba("#050811", 0.1)], [1, rgba("#050811", 0)]]);
  g.fillRect(-70, 22, 190, 72);
  // fine knit ribs
  for (let xx = -54; xx < 102; xx += 5.5) {
    g.strokeStyle = rgba(xx % 11 < 5.5 ? "#ffffff" : "#05060f", xx % 11 < 5.5 ? 0.055 : 0.1);
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(xx, 24);
    g.quadraticCurveTo(xx + 7, 100, xx + 10, 172);
    g.stroke();
  }

  if (kind === "cable") {
    g.fillStyle = rgba("#ffe5ce", 0.84);
    for (let xx = -26; xx <= 26; xx += 8.5) {
      g.beginPath();
      g.arc(xx, 41, 1.7, 0, TAU);
      g.fill();
    }
    for (const bx of [-17, 2, 21]) {
      for (const ph of [0, Math.PI]) {
        g.strokeStyle = rgba("#ffb3a5", 0.3);
        g.lineWidth = 2.6;
        g.beginPath();
        for (let yy = 50; yy <= 160; yy += 3) {
          const xx = bx + Math.sin(yy * 0.19 + ph) * 4.3;
          yy === 50 ? g.moveTo(xx, yy) : g.lineTo(xx, yy);
        }
        g.stroke();
        g.strokeStyle = rgba("#390b1c", 0.26);
        g.lineWidth = 1.5;
        g.beginPath();
        for (let yy = 52; yy <= 160; yy += 3) {
          const xx = bx + 1.6 + Math.sin(yy * 0.19 + ph) * 4.3;
          yy === 52 ? g.moveTo(xx, yy) : g.lineTo(xx, yy);
        }
        g.stroke();
      }
    }
    g.fillStyle = rgba(pal.patch, 0.62);
    g.beginPath();
    g.ellipse(-39, 146, 26, 25, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(75, 142, 35, 30, 0, 0, TAU);
    g.fill();
    g.strokeStyle = rgba("#ffb5a4", 0.24);
    g.lineWidth = 1.8;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.ellipse(-39, 146, 9 + k * 5, 25, 0, -0.9, 0.9);
      g.stroke();
      g.beginPath();
      g.ellipse(75, 142, 10 + k * 6, 30, 0, 2.2, 4.1);
      g.stroke();
    }
  } else if (kind === "fairisle") {
    g.fillStyle = rgba("#a62d46", 0.88);
    g.fillRect(-40, 46, 84, 5);
    g.fillStyle = rgba("#3f688a", 0.82);
    g.fillRect(-40, 53, 84, 2.2);
    g.strokeStyle = rgba("#a62d46", 0.9);
    g.lineWidth = 2.6;
    g.lineJoin = "miter";
    g.beginPath();
    for (let i = 0; i <= 10; i++) {
      const xx = -33 + i * 7.2, yy = 71 + (i % 2 ? -6 : 5);
      i ? g.lineTo(xx, yy) : g.moveTo(xx, yy);
    }
    g.stroke();
    for (let i = 0; i < 5; i++) {
      const dx = -30 + i * 15, dy = 96;
      g.fillStyle = rgba("#a62d46", 0.86);
      g.beginPath();
      g.moveTo(dx, dy - 8);
      g.lineTo(dx + 5.5, dy);
      g.lineTo(dx, dy + 8);
      g.lineTo(dx - 5.5, dy);
      g.closePath();
      g.fill();
      g.fillStyle = rgba("#ffdc98", 0.9);
      g.beginPath();
      g.arc(dx, dy, 1.6, 0, TAU);
      g.fill();
    }
    g.fillStyle = rgba("#a62d46", 0.84);
    g.fillRect(-40, 112, 84, 3.2);
    g.fillStyle = rgba("#3f688a", 0.82);
    g.fillRect(-40, 117, 84, 2.2);
    g.fillStyle = rgba("#a62d46", 0.84);
    g.fillRect(-40, 122, 84, 3.2);
    for (let i = 0; i < 16; i++) {
      g.fillStyle = rgba(i % 3 === 0 ? "#a62d46" : "#497899", 0.68);
      g.beginPath();
      g.arc(6 + rr(rng, 8, 82), 145 + rr(rng, -16, 16), 1.6, 0, TAU);
      g.fill();
    }
    g.fillStyle = rgba(pal.patch, 0.85);
    g.beginPath();
    g.ellipse(-41, 148, 24, 26, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(79, 144, 34, 30, 0, 0, TAU);
    g.fill();
    g.fillStyle = rgba("#3b2a2a", 0.22);
    g.fillRect(-40, 24, 84, 7);
  } else if (kind === "snow") {
    const sf = (sx, sy, sr, a) => {
      g.save();
      g.translate(sx, sy);
      g.strokeStyle = rgba("#fff7e8", a);
      g.fillStyle = rgba("#fff7e8", a);
      g.lineCap = "round";
      for (let k = 0; k < 6; k++) {
        g.save();
        g.rotate((k * Math.PI) / 3);
        g.lineWidth = Math.max(1.2, sr * 0.16);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(0, -sr);
        g.stroke();
        g.lineWidth = Math.max(0.9, sr * 0.11);
        for (const tt of [0.55, 0.8]) {
          g.beginPath();
          g.moveTo(0, -sr * tt);
          g.lineTo(sr * 0.28, -sr * (tt + 0.22));
          g.moveTo(0, -sr * tt);
          g.lineTo(-sr * 0.28, -sr * (tt + 0.22));
          g.stroke();
        }
        g.restore();
      }
      g.beginPath();
      g.arc(0, 0, sr * 0.18, 0, TAU);
      g.fill();
      g.restore();
    };
    sf(2, 74, 14, 0.88);
    sf(-15, 122, 9, 0.74);
    sf(24, 118, 8, 0.74);
    sf(-16, 42, 5, 0.62);
    sf(22, 42, 5, 0.62);
    for (let i = 0; i < 12; i++) {
      g.fillStyle = rgba("#fff7e8", rr(rng, 0.35, 0.7));
      g.beginPath();
      g.arc(rr(rng, -28, 32), rr(rng, 50, 138), rr(rng, 1, 1.9), 0, TAU);
      g.fill();
    }
    g.fillStyle = rgba(pal.patch, 0.92);
    g.beginPath();
    g.ellipse(-39, 147, 25, 25, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(78, 143, 35, 31, 0, 0, TAU);
    g.fill();
    g.strokeStyle = rgba("#b9a999", 0.4);
    g.lineWidth = 1.6;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.ellipse(-39, 147, 8 + k * 5.5, 24, 0, -0.9, 0.9);
      g.stroke();
      g.beginPath();
      g.ellipse(78, 143, 10 + k * 6.6, 30, 0, 2.2, 4.1);
      g.stroke();
    }
    for (let i = 0; i < 10; i++) {
      g.fillStyle = rgba(i % 2 ? "#9e283f" : "#4a7798", 0.6);
      g.beginPath();
      g.arc(64 + rr(rng, 0, 34), 140 + rr(rng, -18, 16), 1.4, 0, TAU);
      g.fill();
    }
  } else {
    // ink-blue stocking embroidered with candle-gold stars
    const star = (sx, sy, sr, rot2, col, a) => {
      g.save();
      g.translate(sx, sy);
      g.rotate(rot2);
      g.fillStyle = rgba(col, a);
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const aa = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 ? sr * 0.42 : sr;
        const xx = Math.cos(aa) * rad, yy = Math.sin(aa) * rad;
        i ? g.lineTo(xx, yy) : g.moveTo(xx, yy);
      }
      g.closePath();
      g.fill();
      g.restore();
    };
    star(2, 70, 14, 0.15, "#ffdc95", 0.95);
    star(-17, 101, 8, -0.2, "#ffdc95", 0.88);
    star(22, 105, 9, 0.3, "#ffdc95", 0.88);
    star(0, 131, 6, 0.1, "#ffe6b1", 0.75);
    star(-24, 58, 4.5, 0.2, "#ffe6b1", 0.65);
    star(25, 56, 4.5, -0.2, "#ffe6b1", 0.65);
    for (let i = 0; i < 14; i++) {
      g.fillStyle = rgba("#ffe9b6", rr(rng, 0.35, 0.75));
      g.beginPath();
      g.arc(rr(rng, -26, 30), rr(rng, 44, 140), rr(rng, 0.8, 1.6), 0, TAU);
      g.fill();
    }
    // gold-stitched heel and toe
    g.fillStyle = rgba(pal.patch, 0.86);
    g.beginPath();
    g.ellipse(-42, 148, 23, 24, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(82, 144, 32, 29, 0, 0, TAU);
    g.fill();
    g.strokeStyle = rgba("#8f6b3c", 0.5);
    g.lineWidth = 1.6;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.ellipse(-42, 148, 8 + k * 5.5, 23, 0, -0.9, 0.9);
      g.stroke();
      g.beginPath();
      g.ellipse(82, 144, 9 + k * 6.4, 28, 0, 2.2, 4.1);
      g.stroke();
    }
  }

  // firelight rising from the foot, cool shadow at the margin
  g.save();
  g.globalCompositeOperation = "screen";
  g.fillStyle = lgrad(g, 0, 96, 0, 176, [[0, rgba("#ffb96a", 0)], [0.62, rgba("#ffb96a", 0.14)], [1, rgba("#ffc77d", 0.34)]]);
  g.fillRect(-70, 96, 190, 84);
  g.restore();
  g.fillStyle = lgrad(g, 0, 0, 0, 176, [[0, rgba("#07101f", 0.16)], [0.25, rgba("#07101f", 0)], [0.72, rgba("#07101f", 0)], [1, rgba("#07101f", 0.24)]]);
  g.fillRect(-70, 0, 190, 180);
  g.restore();

  body();
  g.strokeStyle = rgba("#170b15", 0.62);
  g.lineWidth = 1.6;
  g.lineJoin = "round";
  g.stroke();
  g.restore(); // mirror

  // chunky ribbed cuff
  g.fillStyle = lgrad(g, 0, 25, 0, 42, [[0, rgba("#04060e", 0.45)], [1, rgba("#04060e", 0)]]);
  g.fillRect(-36, 25, 72, 17);
  rrPath(g, -42, -2, 84, 28, 7);
  g.fillStyle = lgrad(g, -42, 0, 42, 0, [[0, pal.cuff[0]], [0.4, pal.cuff[1]], [0.8, pal.cuff[1]], [1, pal.cuff[2]]]);
  g.fill();
  g.save();
  rrPath(g, -42, -2, 84, 28, 7);
  g.clip();
  for (let xx = -40; xx < 42; xx += 5) {
    g.strokeStyle = rgba(xx % 10 < 5 ? "#ffffff" : "#1b0f17", 0.14);
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(xx, -2);
    g.lineTo(xx + 1.5, 26);
    g.stroke();
  }
  g.fillStyle = lgrad(g, 0, -2, 0, 12, [[0, rgba("#fff9e8", 0.38)], [1, rgba("#fff9e8", 0)]]);
  g.fillRect(-44, -4, 88, 16);
  g.fillStyle = lgrad(g, 0, 16, 0, 27, [[0, rgba("#0a0712", 0)], [1, rgba("#0a0712", 0.36)]]);
  g.fillRect(-44, 16, 88, 12);
  g.restore();
  g.strokeStyle = rgba("#130b14", 0.55);
  g.lineWidth = 1.4;
  rrPath(g, -42, -2, 84, 28, 7);
  g.stroke();
  g.strokeStyle = rgba("#fff3df", 0.35);
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(-36, 0.2);
  g.lineTo(34, 0.2);
  g.stroke();

  // little hand-lettered tag charm (no lettering, just a symbol)
  g.save();
  g.strokeStyle = rgba("#ecd8b6", 0.85);
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(24, 25);
  g.quadraticCurveTo(30, 34, 27, 44);
  g.stroke();
  g.translate(28 + toe * 1, 55);
  g.rotate(0.16 - 0.06 * toe);
  g.fillStyle = rgba("#0a0810", 0.42);
  rrPath(g, -8, -8, 18, 24, 3);
  g.fill();
  rrPath(g, -10, -12, 20, 24, 3);
  g.fillStyle = lgrad(g, -10, -12, 10, 12, [[0, "#fbefd8"], [1, "#c8b198"]]);
  g.fill();
  g.strokeStyle = rgba("#6e5648", 0.6);
  g.lineWidth = 1;
  g.stroke();
  g.fillStyle = "#3b2a2c";
  g.beginPath();
  g.arc(0, -8, 1.5, 0, TAU);
  g.fill();
  g.fillStyle = kind === "stars" ? "#8d243c" : kind === "fairisle" ? "#a52c45" : kind === "snow" ? "#3a6a8d" : "#a52d46";
  if (charm === "star") {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 ? 2.2 : 5.4;
      const xx = Math.cos(a) * rad, yy = 3 + Math.sin(a) * rad;
      i ? g.lineTo(xx, yy) : g.moveTo(xx, yy);
    }
    g.closePath();
    g.fill();
  } else if (charm === "heart") {
    g.beginPath();
    g.moveTo(0, 7);
    g.bezierCurveTo(-8, 0, -5, -4.5, 0, -0.5);
    g.bezierCurveTo(5, -4.5, 8, 0, 0, 7);
    g.fill();
  } else if (charm === "tree") {
    g.beginPath();
    g.moveTo(-4.6, -1);
    g.lineTo(0, -6.2);
    g.lineTo(4.6, -1);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(-5.8, 3.4);
    g.lineTo(0, -3);
    g.lineTo(5.8, 3.4);
    g.closePath();
    g.fill();
    g.fillRect(-1.2, 3, 2.4, 3.4);
  } else {
    g.beginPath();
    g.arc(0.8, 2, 5.2, 0.5, 5.2);
    g.bezierCurveTo(1.4, 6.4, -5.4, 4.8, -4.2, 0.6);
    g.arc(-1.6, 1.4, 4.2, 2.2, 4.5);
    g.fill();
    g.beginPath();
    g.arc(5, -3.5, 1.2, 0, TAU);
    g.fill();
  }
  g.restore();
  g.restore();
}

function sceneStockings(g, w, h, rng) {
  // ---------- night-dark brick chimney breast
  g.fillStyle = lgrad(g, 0, 0, 0, h, [[0, "#080a14"], [0.5, "#12101b"], [1, "#0b0a13"]]);
  g.fillRect(0, 0, w, h);
  const rb = prng(0xb21c);
  const bcols = ["#281f29", "#2e222b", "#35262d", "#231d28", "#2b232f", "#3a272e", "#1f1b27"];
  for (let row = 0, yy = -6; yy < 454; yy += 22, row++) {
    const off = row % 2 ? -23 : 0;
    for (let xx = off - 46 + rr(rb, -3, 3); xx < w + 20; xx += 46) {
      g.fillStyle = pick(rb, bcols);
      rrPath(g, xx + 1, yy + 1, 44, 20, 2.5);
      g.fill();
      g.fillStyle = rgba("#c39c95", rr(rb, 0.025, 0.08));
      g.fillRect(xx + 4, yy + 2.2, 38, 1.3);
      g.fillStyle = rgba("#04060d", rr(rb, 0.12, 0.3));
      g.fillRect(xx + 4, yy + 17.8, 38, 1.8);
      if (rb() < 0.28) {
        g.fillStyle = rgba("#0d0b15", 0.2);
        g.fillRect(xx + rr(rb, 5, 24), yy + 5, rr(rb, 6, 18), rr(rb, 4, 9));
      }
    }
  }
  // room darkness & edges
  g.fillStyle = lgrad(g, 0, 0, 0, 240, [[0, rgba("#03060e", 0.74)], [1, rgba("#03060e", 0)]]);
  g.fillRect(0, 0, w, 240);
  g.fillStyle = lgrad(g, 0, 0, 170, 0, [[0, rgba("#03050c", 0.56)], [1, rgba("#03050c", 0)]]);
  g.fillRect(0, 0, 170, 456);
  g.fillStyle = lgrad(g, w, 0, w - 170, 0, [[0, rgba("#03050c", 0.56)], [1, rgba("#03050c", 0)]]);
  g.fillRect(w - 170, 0, 170, 456);

  // ---------- stone arch & the firebox
  const openPath = () => {
    g.beginPath();
    g.moveTo(150, 452);
    g.lineTo(150, 352);
    g.bezierCurveTo(150, 292, 228, 252, 320, 252);
    g.bezierCurveTo(412, 252, 490, 292, 490, 352);
    g.lineTo(490, 452);
    g.closePath();
  };
  // soot stain above the arch
  layerBlit(g, 9, (gg) => {
    const sg = gg.createRadialGradient(320, 270, 10, 320, 270, 185);
    sg.addColorStop(0, rgba("#05070d", 0.62));
    sg.addColorStop(0.6, rgba("#05070d", 0.25));
    sg.addColorStop(1, rgba("#05070d", 0));
    gg.fillStyle = sg;
    gg.beginPath();
    gg.ellipse(320, 280, 185, 104, 0, 0, TAU);
    gg.fill();
  });
  // stone band tracing the arch
  const arch = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, u = 1 - t;
    arch.push([
      u * u * u * 150 + 3 * u * u * t * 150 + 3 * u * t * t * 228 + t * t * t * 320,
      u * u * u * 352 + 3 * u * u * t * 292 + 3 * u * t * t * 252 + t * t * t * 252,
    ]);
  }
  for (let i = 1; i <= 24; i++) {
    const t = i / 24, u = 1 - t;
    arch.push([
      u * u * u * 320 + 3 * u * u * t * 412 + 3 * u * t * t * 490 + t * t * t * 490,
      u * u * u * 252 + 3 * u * u * t * 252 + 3 * u * t * t * 292 + t * t * t * 352,
    ]);
  }
  const an = arch.map(([x, y], i) => {
    const a = arch[Math.max(0, i - 1)], b = arch[Math.min(arch.length - 1, i + 1)];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const l = Math.hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    if (nx * (x - 320) + ny * (y - 390) > 0) {
      nx = -nx;
      ny = -ny;
    }
    return [nx, ny];
  });
  const outer = arch.map(([x, y], i) => [x + an[i][0] * 22, y + an[i][1] * 22]);
  const inner = arch.map(([x, y], i) => [x - an[i][0] * 5, y - an[i][1] * 5]);
  g.beginPath();
  outer.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  for (let i = inner.length - 1; i >= 0; i--) g.lineTo(inner[i][0], inner[i][1]);
  g.closePath();
  g.fillStyle = lgrad(g, 130, 0, 510, 0, [[0, "#57505d"], [0.3, "#4a3d47"], [0.55, "#5c4750"], [0.8, "#43333e"], [1, "#302834"]]);
  g.fill();
  // stone joints along the arch
  g.strokeStyle = rgba("#0d0b15", 0.62);
  g.lineWidth = 2.2;
  for (let i = 2; i < arch.length - 1; i += 3) {
    g.beginPath();
    g.moveTo(inner[i][0], inner[i][1]);
    g.lineTo(outer[i][0], outer[i][1]);
    g.stroke();
  }
  g.strokeStyle = rgba("#d8b9a4", 0.25);
  g.lineWidth = 1.6;
  g.beginPath();
  outer.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
  // keystone at the crown
  g.beginPath();
  g.moveTo(293, 250);
  g.lineTo(300, 222);
  g.lineTo(340, 222);
  g.lineTo(347, 250);
  g.closePath();
  g.fillStyle = lgrad(g, 0, 222, 0, 252, [[0, "#7c6470"], [0.55, "#55414d"], [1, "#382d3b"]]);
  g.fill();
  g.strokeStyle = rgba("#0d0b15", 0.6);
  g.lineWidth = 2;
  g.stroke();
  g.strokeStyle = rgba("#ffd3a4", 0.3);
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(302, 225);
  g.lineTo(310, 225);
  g.stroke();
  // stone jambs
  for (const s of [-1, 1]) {
    const jx = s < 0 ? 120 : 486;
    g.fillStyle = lgrad(g, jx, 0, jx + 34, 0, s < 0 ? [[0, "#3a3442"], [0.5, "#564955"], [1, "#423540"]] : [[0, "#423540"], [0.5, "#3b303c"], [1, "#2a2432"]]);
    g.fillRect(jx, 350, 34, 102);
    for (let k = 0; k < 4; k++) {
      const yy = 350 + k * 26;
      g.fillStyle = rgba("#e3bf9e", k % 2 ? 0.12 : 0.2);
      g.fillRect(jx + 2, yy + 1, 30, 1.6);
      g.fillStyle = rgba("#0a0913", 0.55);
      g.fillRect(jx + 2, yy + 24.5, 30, 1.8);
    }
    g.fillStyle = rgba("#ffbf7d", 0.12);
    g.fillRect(s < 0 ? jx + 27 : jx, 350, 7, 102);
  }
  // stone hearth slab
  g.beginPath();
  g.moveTo(94, 450);
  g.lineTo(546, 450);
  g.lineTo(578, 482);
  g.lineTo(60, 482);
  g.closePath();
  g.fillStyle = lgrad(g, 0, 450, 0, 482, [[0, "#75626a"], [0.4, "#4a3e4a"], [1, "#241f2c"]]);
  g.fill();
  g.strokeStyle = rgba("#f2caa1", 0.3);
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(94, 451.5);
  g.lineTo(546, 451.5);
  g.stroke();
  g.strokeStyle = rgba("#07060e", 0.5);
  g.lineWidth = 1.5;
  for (const xx of [190, 320, 450]) {
    g.beginPath();
    g.moveTo(xx, 450);
    g.lineTo(xx + (xx - 320) * 0.12, 482);
    g.stroke();
  }

  // ---------- the living fire
  g.save();
  openPath();
  g.clip();
  g.fillStyle = lgrad(g, 0, 252, 0, 452, [[0, "#0b0911"], [0.46, "#21100f"], [0.8, "#48190f"], [1, "#7c2d13"]]);
  g.fillRect(140, 248, 360, 210);
  // soot-dark edges of the firebox
  g.fillStyle = lgrad(g, 150, 0, 250, 0, [[0, rgba("#04060c", 0.72)], [1, rgba("#04060c", 0)]]);
  g.fillRect(150, 250, 100, 202);
  g.fillStyle = lgrad(g, 490, 0, 390, 0, [[0, rgba("#04060c", 0.72)], [1, rgba("#04060c", 0)]]);
  g.fillRect(390, 250, 100, 202);
  // firebrick hints in the back wall
  for (let row = 0; row < 5; row++) {
    for (let c = 0; c < 7; c++) {
      const bx = 160 + c * 46 + (row % 2) * 23, by = 294 + row * 25;
      g.fillStyle = rgba(row < 2 ? "#090810" : "#43190f", rr(rb, 0.18, 0.36));
      rrPath(g, bx, by, 40, 20, 3);
      g.fill();
    }
  }
  // ember bed
  g.save();
  g.globalCompositeOperation = "lighter";
  const eb = g.createRadialGradient(320, 438, 6, 320, 436, 156);
  eb.addColorStop(0, rgba("#ffe2a0", 0.95));
  eb.addColorStop(0.32, rgba("#ffae51", 0.72));
  eb.addColorStop(0.68, rgba("#e45e27", 0.3));
  eb.addColorStop(1, rgba("#e45e27", 0));
  g.save();
  g.translate(320, 438);
  g.scale(1, 0.28);
  g.fillStyle = eb;
  g.beginPath();
  g.arc(0, 0, 156, 0, TAU);
  g.fill();
  g.restore();
  g.restore();
  // iron andirons
  for (const ax of [246, 394]) {
    g.strokeStyle = "#0c0b13";
    g.lineWidth = 5.5;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(ax, 444);
    g.lineTo(ax, 388);
    g.stroke();
    g.fillStyle = "#0f0d16";
    g.beginPath();
    g.arc(ax, 385, 6.5, 0, TAU);
    g.fill();
    g.strokeStyle = rgba("#ffb463", 0.55);
    g.lineWidth = 1.4;
    g.beginPath();
    g.arc(ax - 1.4, 384, 5, 3.4, 4.2);
    g.stroke();
  }
  // bark logs
  const log = (x1, y1, x2, y2, wd) => {
    g.lineCap = "round";
    g.strokeStyle = lgrad(g, 0, Math.min(y1, y2) - wd * 0.6, 0, Math.max(y1, y2) + wd * 0.6, [[0, "#7a432a"], [0.35, "#4e2a20"], [0.75, "#2a161b"], [1, "#120c12"]]);
    g.lineWidth = wd;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
    g.strokeStyle = rgba("#ffb25e", 0.58);
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x1 + 4, y1 - wd * 0.32);
    g.lineTo(x2 - 3, y2 - wd * 0.32);
    g.stroke();
    g.strokeStyle = rgba("#160c12", 0.6);
    g.lineWidth = 1.3;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.moveTo(lerp(x1, x2, 0.15 + k * 0.2), lerp(y1, y2, 0.15 + k * 0.2) - wd * 0.1);
      g.lineTo(lerp(x1, x2, 0.25 + k * 0.2), lerp(y1, y2, 0.25 + k * 0.2) + wd * 0.12);
      g.stroke();
    }
    // glowing end rings
    g.fillStyle = "#221016";
    g.beginPath();
    g.ellipse(x2, y2, wd * 0.26, wd * 0.5, 0, 0, TAU);
    g.fill();
    g.strokeStyle = rgba("#ffb25e", 0.68);
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(x2, y2, wd * 0.13, wd * 0.28, 0, 0, TAU);
    g.stroke();
  };
  log(236, 428, 326, 436, 18);
  log(308, 438, 406, 424, 18);
  log(272, 412, 368, 420, 16);

  // flames
  const tongue = (x, y, fw, fh, sway, c0, c1, a) => {
    g.save();
    g.globalCompositeOperation = "lighter";
    const gr = g.createLinearGradient(0, y, 0, y - fh);
    gr.addColorStop(0, rgba(c0, a));
    gr.addColorStop(0.46, rgba(c1, a * 0.92));
    gr.addColorStop(1, rgba(c1, 0));
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(x - fw * 0.5, y);
    g.bezierCurveTo(x - fw * 0.76, y - fh * 0.3, x - fw * 0.1 + sway * 0.36, y - fh * 0.6, x + sway, y - fh);
    g.bezierCurveTo(x + fw * 0.34 + sway * 0.46, y - fh * 0.58, x + fw * 0.78, y - fh * 0.3, x + fw * 0.5, y);
    g.closePath();
    g.fill();
    g.restore();
  };
  tongue(246, 432, 52, 122, -14, "#c94723", "#ff8a34", 0.68);
  tongue(396, 432, 54, 126, 15, "#c94723", "#ff9037", 0.68);
  tongue(272, 434, 60, 138, -10, "#d64e25", "#ff9635", 0.72);
  tongue(370, 434, 60, 142, 10, "#d64e25", "#ff9635", 0.72);
  tongue(296, 436, 64, 162, -5, "#e25a29", "#ffa23e", 0.74);
  tongue(346, 436, 64, 166, 6, "#e25a29", "#ffa23e", 0.74);
  tongue(322, 438, 70, 186, 3, "#e6612b", "#ffae4a", 0.76);
  tongue(308, 436, 46, 118, -5, "#ff9736", "#ffc85d", 0.84);
  tongue(346, 436, 46, 120, 6, "#ff9c39", "#ffc85d", 0.84);
  tongue(322, 436, 52, 136, -2, "#ffac42", "#ffd678", 0.88);
  tongue(314, 438, 32, 86, -3, "#ffd27a", "#ffeaa5", 0.93);
  tongue(334, 438, 32, 90, 3, "#ffd57f", "#ffeca8", 0.93);
  tongue(323, 438, 22, 62, 1, "#ffeba6", "#fff8db", 0.95);
  // two charred logs in front, so the flames sit in a real grate
  log(230, 443, 318, 431, 16);
  log(320, 439, 414, 435, 16);
  // sparks
  const spk = prng(0x5fa1);
  g.save();
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 34; i++) {
    const x = rr(spk, 230, 412), y = rr(spk, 252, 420), r = rr(spk, 0.7, 2.2);
    g.fillStyle = rgba(spk() < 0.4 ? "#fff3c1" : "#ffbd62", rr(spk, 0.4, 0.95));
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }
  g.restore();
  g.restore(); // opening clip

  // firelight bloom
  layerBlit(g, 9, (gg) => {
    const fg = gg.createRadialGradient(320, 394, 10, 320, 394, 280);
    fg.addColorStop(0, rgba("#ffad55", 0.66));
    fg.addColorStop(0.3, rgba("#ff9b44", 0.32));
    fg.addColorStop(0.64, rgba("#ff8b3a", 0.1));
    fg.addColorStop(1, rgba("#ff8b3a", 0));
    gg.fillStyle = fg;
    gg.beginPath();
    gg.arc(320, 394, 280, 0, TAU);
    gg.fill();
  }, 0.9, "screen");
  glow(g, 320, 398, 150, "#ffd28a", 0.32, "screen", 0.86);
  glow(g, 320, 360, 70, "#ffe9ba", 0.24, "screen", 0.8);

  // ---------- the carved mantel
  g.save();
  // shadow beneath
  g.fillStyle = rgba("#03050c", 0.55);
  g.fillRect(36, 212, 568, 12);
  // top highlight
  g.fillStyle = lgrad(g, 0, 176, 0, 190, [[0, "#9a6a47"], [0.5, "#7e553c"], [1, "#5d3e31"]]);
  g.fillRect(18, 176, 604, 14);
  // front face
  g.fillStyle = lgrad(g, 0, 190, 0, 214, [[0, "#80563b"], [0.38, "#603f30"], [0.8, "#38252a"], [1, "#231722"]]);
  g.fillRect(18, 190, 604, 24);
  g.strokeStyle = rgba("#ffd1a0", 0.42);
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(20, 190.5);
  g.lineTo(620, 190.5);
  g.stroke();
  g.strokeStyle = rgba("#100c15", 0.55);
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(20, 213);
  g.lineTo(620, 213);
  g.stroke();
  // carved groove & lozenges along the frieze
  g.strokeStyle = rgba("#b98a64", 0.25);
  g.lineWidth = 1.2;
  for (const yy of [197.5, 205.5]) {
    g.beginPath();
    g.moveTo(28, yy);
    g.lineTo(612, yy);
    g.stroke();
  }
  for (let x = 48; x < 606; x += 32) {
    g.save();
    g.translate(x, 201.5);
    g.rotate(Math.PI / 4);
    g.strokeStyle = rgba("#e3b586", 0.24);
    g.strokeRect(-3, -3, 6, 6);
    g.restore();
  }
  // carved corbels near the ends
  for (const s of [-1, 1]) {
    const bx = s < 0 ? 30 : 610;
    g.beginPath();
    g.moveTo(bx, 214);
    g.lineTo(bx - s * 40, 214);
    g.bezierCurveTo(bx - s * 34, 230, bx - s * 22, 238, bx - s * 8, 244);
    g.quadraticCurveTo(bx, 250, bx + s * 2, 260);
    g.lineTo(bx + s * 6, 214);
    g.closePath();
    g.fillStyle = lgrad(g, bx, 0, bx - s * 44, 0, [[0, "#1c141e"], [0.6, "#4b3330"], [1, "#6f4d39"]]);
    g.fill();
    g.strokeStyle = rgba("#e5b98e", 0.28);
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(bx - s * 34, 220);
    g.quadraticCurveTo(bx - s * 22, 232, bx - s * 6, 236);
    g.stroke();
  }
  g.restore();

  // ---------- mantel candles, pinecones & sprigs
  const taper = (cx, by, hh) => {
    // brass candlestick
    g.fillStyle = lgrad(g, cx - 16, 0, cx + 16, 0, [[0, "#6e4d2d"], [0.35, "#e0b36d"], [0.62, "#a97b43"], [1, "#493226"]]);
    g.beginPath();
    g.ellipse(cx, by, 18, 5.5, 0, 0, TAU);
    g.fill();
    g.fillRect(cx - 4.5, by - 28, 9, 28);
    g.beginPath();
    g.moveTo(cx - 9, by - 28);
    g.lineTo(cx - 12, by - 36);
    g.lineTo(cx + 12, by - 36);
    g.lineTo(cx + 9, by - 28);
    g.closePath();
    g.fill();
    g.fillStyle = rgba("#fff0c4", 0.55);
    g.fillRect(cx - 2.2, by - 26, 1.8, 22);
    // candle
    g.fillStyle = lgrad(g, cx - 6, 0, cx + 6, 0, [[0, "#fff3d6"], [0.5, "#f0d9b2"], [1, "#a98c79"]]);
    g.fillRect(cx - 6, by - 36 - hh, 12, hh);
    g.fillStyle = rgba("#fff7e3", 0.8);
    g.beginPath();
    g.ellipse(cx - 2, by - 36 - hh + 6, 1.6, 4, 0, 0, TAU);
    g.fill();
    // wick & flame
    g.strokeStyle = "#2c1a16";
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(cx, by - 36 - hh);
    g.lineTo(cx + 0.4, by - 39 - hh);
    g.stroke();
    const fy = by - 52 - hh;
    g.save();
    g.globalCompositeOperation = "lighter";
    const fgl = g.createRadialGradient(cx, fy, 0, cx, fy, 46);
    fgl.addColorStop(0, rgba("#ffe6a3", 0.62));
    fgl.addColorStop(0.32, rgba("#ffc168", 0.24));
    fgl.addColorStop(1, rgba("#ffb45a", 0));
    g.fillStyle = fgl;
    g.beginPath();
    g.arc(cx, fy, 46, 0, TAU);
    g.fill();
    g.beginPath();
    g.moveTo(cx, fy - 19);
    g.bezierCurveTo(cx + 8, fy - 8, cx + 6.5, fy + 1, cx, fy + 5);
    g.bezierCurveTo(cx - 6.5, fy + 1, cx - 8, fy - 8, cx, fy - 19);
    g.closePath();
    g.fillStyle = lgrad(g, 0, fy - 19, 0, fy + 5, [[0, "#ffd27c"], [0.45, "#ffbf5c"], [1, "#ef8e39"]]);
    g.fill();
    g.beginPath();
    g.moveTo(cx, fy - 11);
    g.bezierCurveTo(cx + 4, fy - 4, cx + 3.5, fy + 2, cx, fy + 4);
    g.bezierCurveTo(cx - 3.5, fy + 2, cx - 4, fy - 4, cx, fy - 11);
    g.closePath();
    g.fillStyle = "#fff2c4";
    g.fill();
    g.restore();
  };
  taper(58, 176, 40);
  taper(582, 176, 38);

  const pinecone = (cx, cy, sc, rot) => {
    g.save();
    g.translate(cx, cy);
    g.rotate(rot);
    g.scale(sc, sc);
    g.fillStyle = rgba("#0b080e", 0.42);
    g.beginPath();
    g.ellipse(2, 15, 15, 5, 0, 0, TAU);
    g.fill();
    g.fillStyle = lgrad(g, -14, 0, 14, 0, [[0, "#8b5a39"], [0.45, "#5e3a2a"], [1, "#2a1b21"]]);
    g.beginPath();
    g.ellipse(0, 0, 14, 19, 0, 0, TAU);
    g.fill();
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 4 - (r > 2 ? 1 : 0); c++) {
        const px = -9 + c * 6.2 + (r % 2) * 2.4, py = -13 + r * 6.2;
        g.fillStyle = rgba(r % 2 ? "#c18a5c" : "#966441", 0.78);
        g.beginPath();
        g.ellipse(px, py, 3.6, 4.8, 0.2 * (c - 1.5), 0, TAU);
        g.fill();
        g.strokeStyle = rgba("#2e1a1b", 0.55);
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(px - 2.4, py + 3.4);
        g.quadraticCurveTo(px, py + 5.8, px + 2.6, py + 3.2);
        g.stroke();
      }
    }
    g.fillStyle = rgba("#f5eee2", 0.86);
    g.beginPath();
    g.ellipse(-2, -12.5, 10, 4.6, -0.12, 0, TAU);
    g.fill();
    g.restore();
  };
  pinecone(112, 162, 0.92, -0.2);
  pinecone(136, 166, 0.72, 0.28);
  pinecone(526, 164, 0.86, 0.22);
  pinecone(503, 167, 0.66, -0.3);
  holly(g, rng, 146, 178, 48, -0.25, { snow: 0.7 });
  holly(g, rng, 480, 178, 46, 3.3, { snow: 0.65 });

  // ---------- fairy lights strung above the mantel
  const wire = (p0, p1, p2, n, seed) => {
    g.strokeStyle = rgba("#060911", 0.9);
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(p0[0], p0[1]);
    g.quadraticCurveTo(p1[0], p1[1], p2[0], p2[1]);
    g.stroke();
    const ww = prng(seed);
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1), u = 1 - t;
      const x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0];
      const y = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1] + 4;
      const col = ["#ffd58a", "#ffd58a", "#ff9ca0", "#ffd58a", "#a9d3f6"][i % 5];
      g.fillStyle = "#15121d";
      g.fillRect(x - 2.4, y - 5, 4.8, 4);
      g.save();
      g.globalCompositeOperation = "lighter";
      const gr = g.createRadialGradient(x, y + 3, 0, x, y + 3, 23);
      gr.addColorStop(0, rgba(col, 0.58));
      gr.addColorStop(0.4, rgba(col, 0.2));
      gr.addColorStop(1, rgba(col, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y + 3, 23, 0, TAU);
      g.fill();
      g.fillStyle = rgba(col, 0.95);
      g.beginPath();
      g.ellipse(x, y + 3, 3, 4.3, 0, 0, TAU);
      g.fill();
      g.fillStyle = rgba("#fff9e8", 0.92);
      g.beginPath();
      g.ellipse(x - 0.7, y + 2.1, 1.3, 2.1, 0, 0, TAU);
      g.fill();
      g.restore();
      ww();
    }
  };
  wire([14, 22], [108, 92], [212, 42], 7, 0x11);
  wire([428, 42], [532, 92], [626, 22], 7, 0x12);

  // ---------- the evergreen wreath with a berry bow
  (function wreath(cx, cy) {
    const rw = prng(0x77ea);
    g.save();
    g.shadowColor = "rgba(2,4,10,0.62)";
    g.shadowBlur = 14;
    g.shadowOffsetY = 6;
    g.strokeStyle = "#0c2625";
    g.lineWidth = 30;
    g.beginPath();
    g.arc(cx, cy, 46, 0, TAU);
    g.stroke();
    g.restore();
    for (let i = 0; i < 360; i++) {
      const a = rw() * TAU;
      const rad = 31 + rw() * 28;
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      const col = pick(rw, ["#0a2625", "#11352f", "#1b483b", "#2a5e4c", "#3d755f", "#18423f", "#0f2c2b"]);
      const dir = a + Math.PI / 2 + rr(rw, -0.9, 0.9);
      const len = rr(rw, 6, 13);
      g.strokeStyle = rgba(col, rr(rw, 0.75, 0.95));
      g.lineWidth = rr(rw, 1.4, 2.8);
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + Math.cos(dir) * len, py + Math.sin(dir) * len);
      g.stroke();
      if (rw() < 0.38) {
        for (const s of [-1, 1]) {
          const d2 = dir + s * rr(rw, 0.5, 0.9);
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px + Math.cos(d2) * len * 0.8, py + Math.sin(d2) * len * 0.8);
          g.stroke();
        }
      }
    }
    // powdering of snow, mostly on the top arc
    for (let i = 0; i < 34; i++) {
      const a = rr(rw, -Math.PI * 1.05, Math.PI * 0.05);
      const rad = 38 + rw() * 22;
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      g.fillStyle = rgba("#f1f8ff", rr(rw, 0.5, 0.86));
      g.beginPath();
      g.ellipse(px, py, rr(rw, 2.5, 5.5), rr(rw, 1.4, 2.8), rr(rw, -0.5, 0.5), 0, TAU);
      g.fill();
    }
    // berry clusters and tiny warm lights
    for (const a of [-2.55, -1.15, -0.25, 0.55, 2.2]) {
      for (let k = 0; k < 3; k++) {
        const rad = 43 + rw() * 13, aa = a + rr(rw, -0.16, 0.16);
        berry(g, cx + Math.cos(aa) * rad, cy + Math.sin(aa) * rad, rr(rw, 3, 4.3));
      }
    }
    for (let i = 0; i < 10; i++) {
      const a = rr(rw, 0, TAU), rad = 34 + rr(rw, 0, 22);
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      g.save();
      g.globalCompositeOperation = "lighter";
      const gr = g.createRadialGradient(px, py, 0, px, py, 12);
      gr.addColorStop(0, rgba("#ffd58a", 0.5));
      gr.addColorStop(1, rgba("#ffd58a", 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(px, py, 12, 0, TAU);
      g.fill();
      g.fillStyle = rgba("#fff4d8", 0.86);
      g.beginPath();
      g.arc(px, py, 1.7, 0, TAU);
      g.fill();
      g.restore();
    }
    // big berry bow at the bottom
    const by = cy + 50;
    g.save();
    g.translate(cx, by);
    g.fillStyle = rgba("#120812", 0.5);
    g.beginPath();
    g.ellipse(2, 14, 34, 12, 0, 0, TAU);
    g.fill();
    const loop = (s) => {
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(s * 30, -30, s * 58, -12, s * 46, 8);
      g.bezierCurveTo(s * 36, 22, s * 12, 16, 0, 4);
      g.closePath();
      g.fillStyle = lgrad(g, 0, -24, s * 48, 22, [[0, "#ee6871"], [0.4, "#c13952"], [0.78, "#8d1e37"], [1, "#5d142a"]]);
      g.fill();
      g.strokeStyle = rgba("#4a0f23", 0.6);
      g.lineWidth = 2;
      g.stroke();
      g.strokeStyle = rgba("#ffc5b4", 0.42);
      g.lineWidth = 2.4;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(s * 7, -2);
      g.bezierCurveTo(s * 25, -19, s * 42, -12, s * 37, 2);
      g.stroke();
      g.strokeStyle = rgba("#541127", 0.45);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(s * 6, 3);
      g.quadraticCurveTo(s * 24, 7, s * 33, 7);
      g.stroke();
    };
    // tails first
    const tail = (s, len, wid) => {
      g.beginPath();
      g.moveTo(0, 4);
      g.bezierCurveTo(s * 8, len * 0.3, s * 16, len * 0.66, s * 22, len);
      g.lineTo(s * (22 - wid), len - 6);
      g.lineTo(s * (22 - wid * 1.8), len);
      g.lineTo(s * (22 - wid * 2.8), len - 6);
      g.bezierCurveTo(s * 10, len * 0.62, s * 3, len * 0.34, -s * 2, 6);
      g.closePath();
      g.fillStyle = lgrad(g, 0, 0, s * 22, len, [[0, "#b2334c"], [0.5, "#8d2038"], [1, "#55132a"]]);
      g.fill();
      g.strokeStyle = rgba("#44101f", 0.6);
      g.lineWidth = 1.5;
      g.stroke();
      g.strokeStyle = rgba("#ffc2b1", 0.3);
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(s * 2, 8);
      g.quadraticCurveTo(s * 9, len * 0.4, s * 16, len - 10);
      g.stroke();
    };
    tail(-1, 64, 5.5);
    tail(1, 58, 5.5);
    loop(-1);
    loop(1);
    // knot
    g.fillStyle = lgrad(g, -9, -9, 9, 10, [[0, "#ff7d7d"], [0.45, "#ce4159"], [1, "#821b34"]]);
    rrPath(g, -9, -8, 18, 19, 6);
    g.fill();
    g.strokeStyle = rgba("#4a0f23", 0.65);
    g.lineWidth = 1.6;
    g.stroke();
    g.fillStyle = rgba("#ffd7c0", 0.36);
    g.beginPath();
    g.ellipse(-3, -3, 3.4, 4.4, -0.4, 0, TAU);
    g.fill();
    g.restore();
  })(320, 92);

  // ---------- the stockings
  drawStocking(g, rng, { x: 172, topY: 215, s: 0.86, toe: -1, rot: -0.035, kind: "cable", charm: "star" });
  drawStocking(g, rng, { x: 271, topY: 214, s: 0.87, toe: 1, rot: 0.025, kind: "fairisle", charm: "heart" });
  drawStocking(g, rng, { x: 372, topY: 216, s: 0.86, toe: -1, rot: -0.02, kind: "snow", charm: "tree" });
  drawStocking(g, rng, { x: 471, topY: 214, s: 0.87, toe: 1, rot: 0.035, kind: "stars", charm: "moon" });

  // ---------- warm rising motes & final bloom
  layerBlit(g, 2.6, (gg) => {
    const mt = prng(0x3a1b);
    gg.save();
    gg.globalCompositeOperation = "lighter";
    for (let i = 0; i < 26; i++) {
      const x = rr(mt, 190, 450), y = rr(mt, 240, 420), r = rr(mt, 0.7, 2.2);
      gg.fillStyle = rgba(mt() < 0.7 ? "#ffd28a" : "#fff0c2", rr(mt, 0.24, 0.7));
      gg.beginPath();
      gg.arc(x, y, r, 0, TAU);
      gg.fill();
    }
    gg.restore();
  }, 0.9, "screen");
  // a broad amber wash that seats the room in firelight
  g.save();
  g.globalCompositeOperation = "screen";
  g.fillStyle = lgrad(g, 0, 470, 0, 250, [[0, rgba("#ff9f4d", 0.2)], [0.5, rgba("#ff9f4d", 0.08)], [1, rgba("#ff9f4d", 0)]]);
  g.fillRect(0, 240, w, 240);
  g.restore();

  paperTooth(g, rng, { alpha: 0.065, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.7, grain: 0.037, tint: [1.03, 1.0, 0.97], cy: 0.52, bloom: 0.055 });
}

/* ====================================================================== *
 *  06 · 归途有灯 — a lantern in the park, a mitten left in the snow.
 * ====================================================================== */
function sceneLamp(g, w, h, rng) {
  const LX = 236;
  // ---------- blue-hour sky
  g.fillStyle = lgrad(g, 0, 0, 0, 420, [[0, "#020711"], [0.35, "#071731"], [0.68, "#112d4d"], [0.9, "#274b70"], [1, "#406588"]]);
  g.fillRect(0, 0, w, 430);
  glow(g, 250, 394, 300, "#4f7aa5", 0.36, "screen", 0.35);
  starfield(g, rng, { x0: 0, y0: 0, x1: w, y1: 240, count: 160, big: 9, alpha: 0.9, maxR: 1.6 });
  mist(g, rng, { x0: 0, x1: w, y0: 40, y1: 260, count: 8, rxMin: 70, rxMax: 150, ryMin: 8, ryMax: 20, color: "#5b83aa", alpha: 0.16, blur: 10 });

  // ---------- the sleeping town, far behind the trees (soft focus)
  layerBlit(g, 4.2, (gg) => {
    const rb = prng(0x6b01);
    // low skyline
    for (let i = 0; i < 8; i++) {
      const bw = rr(rb, 40, 72), bh = rr(rb, 34, 78), bx = i * 62 - 18 + rr(rb, -8, 8), by = 404 - bh;
      gg.fillStyle = rgba(pick(rb, ["#13273e", "#162d46", "#0f2137"]), 0.95);
      gg.fillRect(bx, by, bw, bh + 20);
      // snowy roof line
      gg.fillStyle = rgba("#b9d2e8", 0.28);
      gg.fillRect(bx, by, bw, 3.5);
      for (let k = 0; k < 5; k++) {
        if (rb() < 0.55) {
          gg.fillStyle = rgba(rb() < 0.7 ? "#ffd086" : "#ffe3ae", rr(rb, 0.4, 0.75));
          gg.fillRect(bx + rr(rb, 5, bw - 11), by + rr(rb, 9, bh - 12), rr(rb, 5, 9), rr(rb, 6, 10));
        }
      }
    }
    // far trees & bokeh lamps
    for (const [x, gy, hh] of [[34, 430, 140], [86, 434, 200], [140, 428, 120], [390, 428, 156], [436, 432, 210], [470, 430, 150]]) {
      drawPine(gg, x, gy, hh, rb, { dark: "#0a1c2e", mid: "#11283e", lit: "#3b6484", snowCol: "#c2dbf0", snow: 0.55, needles: 0.4, tiers: 8, alpha: 0.94 });
    }
    bareTree(gg, rb, 356, 430, 170, "#0e2135", 0.88);
    for (const [x, y, r, col, a] of [[58, 376, 15, "#ffd38c", 0.7], [82, 386, 9, "#ffe2ab", 0.55], [128, 378, 18, "#ffc777", 0.6], [342, 384, 11, "#ffd18a", 0.62],
      [382, 376, 22, "#ffbf71", 0.56], [420, 390, 9, "#ffd48f", 0.6], [456, 372, 13, "#ff9a9e", 0.42], [174, 390, 7, "#a8cff0", 0.4]]) {
      bokehDisc(gg, x, y, r, col, a);
    }
  });
  // ---------- snow-covered park; its far edge melts into the town mist
  g.fillStyle = lgrad(g, 0, 400, 0, h, [[0, "#8dafd0"], [0.12, "#6e91b4"], [0.3, "#52759a"], [0.52, "#34577b"], [0.72, "#1d3d5f"], [0.9, "#102946"], [1, "#0a1f3a"]]);
  g.beginPath();
  g.moveTo(0, 402);
  g.bezierCurveTo(80, 397, 140, 405, 220, 400);
  g.bezierCurveTo(310, 395, 390, 406, 480, 399);
  g.lineTo(480, h);
  g.lineTo(0, h);
  g.closePath();
  g.fill();
  layerBlit(g, 6, (gg) => {
    const hz = gg.createLinearGradient(0, 376, 0, 434);
    hz.addColorStop(0, rgba("#6c90b4", 0));
    hz.addColorStop(0.48, rgba("#91b0cc", 0.6));
    hz.addColorStop(1, rgba("#86a7c4", 0));
    gg.fillStyle = hz;
    gg.fillRect(0, 376, w, 58);
  }, 0.9, "screen");
  // rolling drifts & blue hollows
  layerBlit(g, 0, (gg) => {
    const rd = prng(0xd2a1);
    for (let i = 0; i < 11; i++) {
      const x = rr(rd, -40, 520), y = rr(rd, 432, 560), rx = rr(rd, 70, 170), ry = rr(rd, 10, 24);
      const gr = gg.createLinearGradient(0, y - ry, 0, y + ry);
      gr.addColorStop(0, rgba("#b5d0e9", rr(rd, 0.14, 0.3)));
      gr.addColorStop(0.55, rgba("#3c6085", 0.22));
      gr.addColorStop(1, rgba("#152f4d", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, rr(rd, -0.1, 0.1), 0, TAU);
      gg.fill();
    }
  });
  // tree shadows stretching from the skyline
  layerBlit(g, 4.5, (gg) => {
    for (const [x, y, rx, ry, a] of [[80, 446, 48, 60, 0.35], [138, 440, 34, 44, 0.28], [432, 442, 34, 40, 0.3], [392, 446, 42, 46, 0.24]]) {
      gg.fillStyle = rgba("#0c2540", a);
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, 0.1, 0, TAU);
      gg.fill();
    }
  });
  snowGlints(g, rng, { x0: 6, x1: 474, y0: 440, y1: 590, count: 46, alpha: 0.46 });

  // the lamp's light pooling on the snow (painted before the ironwork, so the
  // pedestal stays crisp in front of its own glow)
  layerBlit(g, 3, (gg) => {
    gg.save();
    gg.translate(LX, 588);
    gg.scale(1, 0.25);
    const pg = gg.createRadialGradient(0, 0, 0, 0, 0, 186);
    pg.addColorStop(0, rgba("#ffe2a8", 0.82));
    pg.addColorStop(0.26, rgba("#ffcf85", 0.52));
    pg.addColorStop(0.62, rgba("#ffb567", 0.2));
    pg.addColorStop(1, rgba("#ffb567", 0));
    gg.fillStyle = pg;
    gg.beginPath();
    gg.arc(0, 0, 190, 0, TAU);
    gg.fill();
    gg.restore();
  }, 0.95, "screen");
  // deep banks of night away from the lamplight
  g.save();
  g.fillStyle = lgrad(g, 0, 0, 132, 0, [[0, rgba("#06172a", 0.56)], [1, rgba("#06172a", 0)]]);
  g.fillRect(0, 410, 132, 210);
  g.fillStyle = lgrad(g, 480, 0, 352, 0, [[0, rgba("#06172a", 0.5)], [1, rgba("#06172a", 0)]]);
  g.fillRect(350, 430, 130, 190);
  g.restore();

  // ---------- park bench, wearing a cap of snow
  layerBlit(g, 3.5, (gg) => {
    gg.fillStyle = rgba("#061525", 0.56);
    gg.beginPath();
    gg.ellipse(390, 570, 88, 15, 0, 0, TAU);
    gg.fill();
  });
  g.save();
  // iron frame legs
  for (const lx of [326, 448]) {
    g.strokeStyle = "#0a1523";
    g.lineWidth = 7;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(lx, 536);
    g.lineTo(lx, 572);
    g.stroke();
    g.strokeStyle = rgba("#79a3c6", 0.35);
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(lx - 2, 540);
    g.lineTo(lx - 2, 566);
    g.stroke();
    g.fillStyle = "#0b1726";
    g.beginPath();
    g.ellipse(lx, 573, 9, 4, 0, 0, TAU);
    g.fill();
  }
  // backrest slats
  for (let i = 0; i < 3; i++) {
    const sy = 476 + i * 15;
    g.fillStyle = lgrad(g, 0, sy, 0, sy + 11, [[0, "#345670"], [0.5, "#223e58"], [1, "#122a42"]]);
    g.beginPath();
    g.moveTo(326 + i * 2, sy + 2);
    g.lineTo(448 - i * 1, sy - 4);
    g.lineTo(449 - i * 1, sy + 7);
    g.lineTo(327 + i * 2, sy + 13);
    g.closePath();
    g.fill();
    g.strokeStyle = rgba("#88b2d2", 0.25);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(328 + i * 2, sy + 2.5);
    g.lineTo(447 - i, sy - 3);
    g.stroke();
    // snow piled on top of the backrest
    g.strokeStyle = lgrad(g, 326, 0, 449, 0, [[0, "#edf6ff"], [0.55, "#d3e6f8"], [1, "#93b4d0"]]);
    g.lineWidth = 8.5 - i * 0.5;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(332 + i * 2, sy - 2);
    g.quadraticCurveTo(390, sy - 10 - i, 444 - i, sy - 6);
    g.stroke();
  }
  // seat slats
  for (let i = 0; i < 2; i++) {
    const sy = 520 + i * 14;
    g.fillStyle = lgrad(g, 0, sy, 0, sy + 3, [[0, "#f0f8ff"], [0.5, "#dbeaf9"], [1, "#b4cee5"]]);
    rrPath(g, 314 - i * 3, sy - 5, 148 + i * 6, 11, 5);
    g.fill();
    g.fillStyle = lgrad(g, 0, sy + 5, 0, sy + 17, [[0, "#31536e"], [0.55, "#1e3a55"], [1, "#10263d"]]);
    rrPath(g, 314 - i * 3, sy + 4, 148 + i * 6, 16 - i * 2, 4);
    g.fill();
    g.strokeStyle = rgba("#8bb4d4", 0.35);
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(318 - i * 3, sy + 5);
    g.lineTo(458 + i * 3, sy + 5);
    g.stroke();
  }
  // a little drift settling against the bench legs
  layerBlit(g, 2, (gg) => {
    gg.fillStyle = rgba("#d3e6f8", 0.3);
    gg.beginPath();
    gg.ellipse(390, 570, 62, 7, 0, 0, TAU);
    gg.fill();
  }, 0.9, "screen");
  g.restore();

  // ---------- the lamp's long shadow on the snow (before the light itself)
  layerBlit(g, 5, (gg) => {
    const sh = gg.createLinearGradient(LX, 588, LX + 150, 640);
    sh.addColorStop(0, rgba("#081b31", 0.6));
    sh.addColorStop(0.55, rgba("#0b2139", 0.3));
    sh.addColorStop(1, rgba("#0b2139", 0));
    gg.fillStyle = sh;
    gg.beginPath();
    gg.moveTo(LX - 16, 584);
    gg.lineTo(LX + 22, 584);
    gg.lineTo(LX + 190, 640);
    gg.lineTo(LX + 40, 640);
    gg.closePath();
    gg.fill();
  });

  // ---------- the cast-iron lamp post
  const iron = (x0, x1) => lgrad(g, x0, 0, x1, 0, [[0, "#355877"], [0.18, "#172d45"], [0.55, "#0d1c2f"], [0.85, "#071321"], [1, "#0d2034"]]);
  g.save();
  // pedestal
  g.beginPath();
  g.moveTo(198, 596);
  g.lineTo(207, 578);
  g.lineTo(218, 569);
  g.lineTo(221, 546);
  g.lineTo(251, 546);
  g.lineTo(254, 569);
  g.lineTo(265, 578);
  g.lineTo(274, 596);
  g.closePath();
  g.fillStyle = iron(198, 274);
  g.fill();
  g.strokeStyle = rgba("#7ea9cc", 0.28);
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(203, 592);
  g.lineTo(212, 576);
  g.lineTo(222, 567);
  g.stroke();
  // warm firelight catching the right of the pedestal
  g.fillStyle = lgrad(g, 262, 0, 226, 0, [[0, rgba("#ffbf72", 0.3)], [1, rgba("#ffbf72", 0)]]);
  g.beginPath();
  g.moveTo(236, 546);
  g.lineTo(254, 566);
  g.lineTo(266, 577);
  g.lineTo(274, 596);
  g.lineTo(240, 596);
  g.closePath();
  g.fill();
  // pedestal bands
  g.fillStyle = "#0d1d30";
  rrPath(g, 214, 586, 48, 8, 3);
  g.fill();
  g.fillStyle = rgba("#a7c9e4", 0.28);
  g.fillRect(217, 587, 20, 1.4);
  g.fillStyle = rgba("#f4f9ff", 0.86);
  g.beginPath();
  g.ellipse(236, 547, 21, 6, 0, 0, TAU);
  g.fill();
  // fluted shaft
  g.beginPath();
  g.moveTo(229, 548);
  g.lineTo(232, 344);
  g.lineTo(242, 344);
  g.lineTo(245, 548);
  g.closePath();
  g.fillStyle = lgrad(g, 229, 0, 245, 0, [[0, "#2e4f6e"], [0.25, "#182f49"], [0.6, "#0d1e32"], [1, "#071321"]]);
  g.fill();
  g.strokeStyle = rgba("#a6c9e6", 0.3);
  g.lineWidth = 1.1;
  for (const fx of [233.2, 235.5, 238.2, 240.6]) {
    g.beginPath();
    g.moveTo(fx, 542);
    g.lineTo(fx + (fx - 236) * 0.2, 352);
    g.stroke();
  }
  // warm underlight from the lantern on the pole
  g.fillStyle = lgrad(g, 0, 340, 0, 480, [[0, rgba("#ffd491", 0.5)], [0.45, rgba("#ffbf72", 0.14)], [1, rgba("#ffbf72", 0)]]);
  g.fillRect(230, 340, 16, 140);
  // ornamental collars
  for (const [cy, cw] of [[430, 15], [506, 17], [344, 16]]) {
    g.fillStyle = iron(236 - cw, 236 + cw);
    rrPath(g, 236 - cw, cy - 4, cw * 2, 8, 3.5);
    g.fill();
    g.strokeStyle = rgba("#b7d4eb", 0.35);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(236 - cw + 3, cy - 2.6);
    g.lineTo(236 - 3, cy - 2.6);
    g.stroke();
    g.beginPath();
    g.moveTo(240, cy - 2.6);
    g.lineTo(236 + cw - 3, cy - 2.6);
    g.stroke();
  }
  // white cap of snow on the lowest collar
  g.fillStyle = rgba("#f1f8ff", 0.9);
  g.beginPath();
  g.ellipse(237, 503.5, 13, 3.4, 0, 0, TAU);
  g.fill();

  // scrolling bracket just under the lantern
  g.strokeStyle = "#0b1a2c";
  g.lineWidth = 3.2;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(232, 232);
  g.bezierCurveTo(204, 222, 198, 244, 214, 250);
  g.bezierCurveTo(222, 253, 226, 246, 224, 241);
  g.stroke();
  g.beginPath();
  g.moveTo(240, 232);
  g.bezierCurveTo(268, 222, 274, 244, 258, 250);
  g.bezierCurveTo(250, 253, 246, 246, 248, 241);
  g.stroke();
  g.strokeStyle = rgba("#8eb8d9", 0.32);
  g.lineWidth = 1.1;
  g.beginPath();
  g.moveTo(229, 229);
  g.bezierCurveTo(206, 222, 201, 240, 213, 246);
  g.stroke();

  // cup & base of lantern
  g.fillStyle = iron(210, 262);
  g.beginPath();
  g.moveTo(221, 199);
  g.lineTo(228, 186);
  g.lineTo(244, 186);
  g.lineTo(251, 199);
  g.closePath();
  g.fill();
  g.fillStyle = "#0b1a2b";
  g.fillRect(218, 197, 36, 5);
  // roof
  g.beginPath();
  g.moveTo(202, 140);
  g.quadraticCurveTo(224, 126, 236, 110);
  g.quadraticCurveTo(248, 126, 270, 140);
  g.lineTo(262, 148);
  g.lineTo(210, 148);
  g.closePath();
  g.fillStyle = iron(202, 270);
  g.fill();
  g.strokeStyle = rgba("#a8cce9", 0.36);
  g.lineWidth = 1.3;
  g.beginPath();
  g.moveTo(205, 140);
  g.quadraticCurveTo(225, 127, 236, 112);
  g.stroke();
  // finial
  g.fillStyle = "#0b1a2b";
  g.fillRect(233.5, 99, 5, 14);
  g.beginPath();
  g.arc(236, 98, 5.5, 0, TAU);
  g.fill();
  g.beginPath();
  g.moveTo(236, 78);
  g.lineTo(240, 94);
  g.lineTo(232, 94);
  g.closePath();
  g.fill();
  // glass housing
  g.beginPath();
  g.moveTo(209, 148);
  g.lineTo(263, 148);
  g.lineTo(252, 188);
  g.lineTo(220, 188);
  g.closePath();
  g.fillStyle = lgrad(g, 209, 0, 263, 0, [[0, "#ffcb80"], [0.24, "#ffe4a9"], [0.5, "#fff9e4"], [0.76, "#ffe4a9"], [1, "#ffc272"]]);
  g.fill();
  g.fillStyle = rgrad(g, 236, 166, 2, 40, [[0, rgba("#fffef4", 1)], [0.4, rgba("#fff2c4", 0.85)], [1, rgba("#ffd183", 0)]]);
  g.fillRect(206, 146, 60, 44);
  // cage
  g.strokeStyle = "rgba(24,30,40,0.82)";
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(209, 148);
  g.lineTo(220, 188);
  g.moveTo(263, 148);
  g.lineTo(252, 188);
  g.moveTo(226, 148);
  g.lineTo(229, 188);
  g.moveTo(246, 148);
  g.lineTo(243, 188);
  g.moveTo(236, 148);
  g.lineTo(236, 188);
  g.stroke();
  g.strokeStyle = rgba("#8a5a2e", 0.55);
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(211, 158);
  g.lineTo(261, 158);
  g.moveTo(217, 180);
  g.lineTo(255, 180);
  g.stroke();
  g.strokeStyle = rgba("#fff7df", 0.6);
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(209, 148);
  g.lineTo(263, 148);
  g.stroke();
  // snow on the roof
  g.fillStyle = lgrad(g, 0, 116, 0, 148, [[0, "#ffffff"], [0.55, "#d3e8f9"], [1, "#8aafd0"]]);
  g.beginPath();
  g.moveTo(203, 139);
  g.quadraticCurveTo(223, 129, 233, 114);
  g.quadraticCurveTo(236, 110, 240, 116);
  g.quadraticCurveTo(249, 129, 270, 139);
  g.quadraticCurveTo(256, 134, 239, 121);
  g.quadraticCurveTo(222, 133, 203, 139);
  g.closePath();
  g.fill();
  g.beginPath();
  g.ellipse(234, 116, 7, 5, -0.5, 0, TAU);
  g.fill();
  g.fillStyle = "#f4faff";
  g.beginPath();
  g.ellipse(236, 80, 4.8, 4.5, 0, 0, TAU);
  g.fill();
  // icicles under the eaves
  for (let i = 0; i < 6; i++) {
    const ix = 210 + i * 10, len = 5 + rng() * 9;
    g.fillStyle = lgrad(g, 0, 148, 0, 148 + len, [[0, rgba("#f4fbff", 0.9)], [1, rgba("#a5c8e5", 0.2)]]);
    g.beginPath();
    g.moveTo(ix - 1.6, 148);
    g.lineTo(ix + 1.6, 148);
    g.lineTo(ix, 148 + len);
    g.closePath();
    g.fill();
  }
  // a berry-red ribbon tied around the pole, its tails lifting in the wind
  g.save();
  g.translate(229, 398);
  g.fillStyle = C.berry1;
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(-18, -24, -40, -16, -36, -2);
  g.bezierCurveTo(-33, 10, -12, 8, 0, 2);
  g.closePath();
  g.fill();
  g.fillStyle = lgrad(g, -40, -20, -2, 6, [[0, "#f17c81"], [0.5, "#c73852"], [1, "#7d1b34"]]);
  g.fill();
  g.beginPath();
  g.moveTo(2, 1);
  g.bezierCurveTo(18, -4, 26, 12, 20, 22);
  g.bezierCurveTo(12, 24, 4, 12, 0, 5);
  g.closePath();
  g.fillStyle = lgrad(g, 0, 0, 24, 22, [[0, "#e25b68"], [0.6, "#b4344d"], [1, "#731b31"]]);
  g.fill();
  // tails
  g.beginPath();
  g.moveTo(0, 3);
  g.bezierCurveTo(-8, 20, -22, 34, -30, 46);
  g.lineTo(-20, 44);
  g.lineTo(-16, 52);
  g.bezierCurveTo(-6, 36, 2, 18, 4, 5);
  g.closePath();
  g.fillStyle = lgrad(g, 0, 4, -28, 52, [[0, "#cf4157"], [1, "#7d1c35"]]);
  g.fill();
  g.beginPath();
  g.moveTo(3, 4);
  g.bezierCurveTo(6, 22, 4, 36, 2, 50);
  g.lineTo(9, 44);
  g.lineTo(15, 50);
  g.bezierCurveTo(14, 34, 12, 16, 7, 4);
  g.closePath();
  g.fillStyle = lgrad(g, 4, 4, 15, 50, [[0, "#d2475b"], [1, "#811e37"]]);
  g.fill();
  g.fillStyle = "#871d35";
  rrPath(g, -4, -2, 11, 9, 3);
  g.fill();
  g.restore();
  g.restore();

  // ---------- the lamp's glow: halo & volumetric cone
  layerBlit(g, 8, (gg) => {
    const hg = gg.createRadialGradient(LX, 168, 4, LX, 168, 190);
    hg.addColorStop(0, rgba("#ffe4a6", 0.78));
    hg.addColorStop(0.24, rgba("#ffd085", 0.44));
    hg.addColorStop(0.58, rgba("#ffbf6d", 0.14));
    hg.addColorStop(1, rgba("#ffbf6d", 0));
    gg.fillStyle = hg;
    gg.beginPath();
    gg.arc(LX, 168, 190, 0, TAU);
    gg.fill();
  }, 0.95, "screen");
  glow(g, LX, 166, 290, "#ffbd6f", 0.2, "screen");
  // volumetric cone spilling to the snow
  layerBlit(g, 7, (gg) => {
    gg.beginPath();
    gg.moveTo(216, 194);
    gg.lineTo(256, 194);
    gg.lineTo(424, 610);
    gg.lineTo(48, 610);
    gg.closePath();
    gg.fillStyle = lgrad(gg, 0, 194, 0, 610, [[0, rgba("#ffe0a1", 0.42)], [0.25, rgba("#ffd086", 0.3)], [0.62, rgba("#ffc377", 0.18)], [1, rgba("#ffc377", 0.09)]]);
    gg.fill();
    // brighter inner shaft
    gg.beginPath();
    gg.moveTo(224, 194);
    gg.lineTo(248, 194);
    gg.lineTo(334, 610);
    gg.lineTo(140, 610);
    gg.closePath();
    gg.fillStyle = lgrad(gg, 0, 194, 0, 610, [[0, rgba("#fff0c5", 0.3)], [0.55, rgba("#ffe0a1", 0.12)], [1, rgba("#ffe0a1", 0.04)]]);
    gg.fill();
  }, 0.95, "screen");
  // a little lens star at the heart of the lantern
  sparkle(g, LX, 166, 46, "#fff0c6", 0.46);
  sparkle(g, LX, 166, 20, "#fffbea", 0.8);

  // footprints coming down the lane, turning toward the warmth
  for (let i = 0; i < 15; i++) {
    const t = i / 14;
    const x = lerp(352, 262, t) + Math.sin(t * 5) * 10 + (i % 2 ? 6 : -6) * (1 - t * 0.6);
    const y = lerp(632, 552, t);
    const sc = lerp(1.2, 0.55, t);
    g.save();
    g.translate(x, y);
    g.rotate(0.3 + (i % 2 ? 0.2 : -0.2));
    g.fillStyle = rgba("#163150", 0.42);
    g.beginPath();
    g.ellipse(0, 0, 8 * sc, 3.4 * sc, 0, 0, TAU);
    g.fill();
    g.fillStyle = rgba("#ffe3ae", 0.26);
    g.beginPath();
    g.ellipse(1 * sc, 2.2 * sc, 5.6 * sc, 1.5 * sc, 0, 0, TAU);
    g.fill();
    g.restore();
  }

  // ---------- nearest snowbank
  g.fillStyle = lgrad(g, 0, 566, 0, 604, [[0, "#c3dbf0"], [0.45, "#7a9fc2"], [1, "#1e405f"]]);
  g.beginPath();
  g.moveTo(-10, 602);
  g.bezierCurveTo(68, 574, 148, 590, 220, 601);
  g.bezierCurveTo(278, 611, 330, 612, 384, 604);
  g.bezierCurveTo(424, 596, 456, 590, 496, 594);
  g.lineTo(496, 600);
  g.bezierCurveTo(420, 616, 354, 624, 286, 622);
  g.bezierCurveTo(190, 624, 84, 616, -10, 612);
  g.closePath();
  g.fill();
  g.save();
  g.globalCompositeOperation = "screen";
  g.fillStyle = lgrad(g, 0, 598, 0, 612, [[0, rgba("#fff1cf", 0.34)], [0.6, rgba("#ffe3b0", 0.14)], [1, rgba("#ffd9a0", 0)]]);
  g.fillRect(40, 596, 420, 18);
  g.restore();
  // foreground snow
  g.fillStyle = lgrad(g, 0, 616, 0, h, [[0, "#193653"], [0.4, "#102742"], [1, "#08192e"]]);
  g.beginPath();
  g.moveTo(-10, 618);
  g.bezierCurveTo(90, 604, 200, 622, 292, 624);
  g.bezierCurveTo(372, 626, 440, 612, 494, 608);
  g.lineTo(494, h + 6);
  g.lineTo(-10, h + 6);
  g.closePath();
  g.fill();
  layerBlit(g, 2.4, (gg) => {
    const fg = gg.createLinearGradient(0, 612, 0, 640);
    fg.addColorStop(0, rgba("#c3ddf3", 0.38));
    fg.addColorStop(0.4, rgba("#7c9fc1", 0.16));
    fg.addColorStop(1, rgba("#416383", 0));
    gg.fillStyle = fg;
    gg.fillRect(0, 612, w, 28);
  }, 0.9, "screen");
  snowGlints(g, rng, { x0: 10, x1: 470, y0: 614, y1: 636, count: 28, alpha: 0.55 });

  // ---------- a berry-red mitten, dropped on the way home
  g.save();
  g.translate(116, 604);
  g.rotate(0.42);
  g.scale(1.08, 1.08);
  g.fillStyle = rgba("#081828", 0.55);
  g.beginPath();
  g.ellipse(3, 10, 35, 10, 0.12, 0, TAU);
  g.fill();
  // wrist cuff first (behind the hand)
  g.save();
  // thumb
  g.fillStyle = lgrad(g, -30, -12, -8, 8, [[0, "#e56873"], [0.5, "#b9364f"], [1, "#7c1c34"]]);
  g.beginPath();
  g.ellipse(-23, 2, 9, 14.5, 0.45, 0, TAU);
  g.fill();
  // palm & fingers
  const mg = g.createLinearGradient(-24, -32, 24, 12);
  mg.addColorStop(0, "#f17b82");
  mg.addColorStop(0.35, "#d1445a");
  mg.addColorStop(0.75, "#a12a44");
  mg.addColorStop(1, "#6d1830");
  g.fillStyle = mg;
  g.beginPath();
  g.moveTo(-22, 0);
  g.bezierCurveTo(-27, -12, -22, -27, -8, -32);
  g.bezierCurveTo(6, -37, 21, -26, 22, -10);
  g.bezierCurveTo(23, 2, 14, 11, 2, 13);
  g.bezierCurveTo(-10, 15, -19, 11, -22, 0);
  g.closePath();
  g.fill();
  // knit ribbing on the mitten
  g.save();
  g.beginPath();
  g.moveTo(-22, 0);
  g.bezierCurveTo(-27, -12, -22, -27, -8, -32);
  g.bezierCurveTo(6, -37, 21, -26, 22, -10);
  g.bezierCurveTo(23, 2, 14, 11, 2, 13);
  g.bezierCurveTo(-10, 15, -19, 11, -22, 0);
  g.closePath();
  g.clip();
  for (let xx = -24; xx < 24; xx += 4.4) {
    g.strokeStyle = rgba(xx % 8.8 < 4.4 ? "#ffd0c2" : "#3e0c1d", xx % 8.8 < 4.4 ? 0.2 : 0.25);
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(xx, -36);
    g.lineTo(xx + 3, 16);
    g.stroke();
  }
  // a cream snowflake motif on the back of the hand
  g.strokeStyle = rgba("#fff0dd", 0.9);
  g.lineCap = "round";
  for (let k = 0; k < 6; k++) {
    g.save();
    g.translate(1, -12);
    g.rotate((k * Math.PI) / 3);
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -10);
    g.stroke();
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, -6);
    g.lineTo(3.4, -9.5);
    g.moveTo(0, -6);
    g.lineTo(-3.4, -9.5);
    g.stroke();
    g.restore();
  }
  // snow resting on top of the mitten
  g.fillStyle = rgba("#eef7ff", 0.86);
  g.beginPath();
  g.ellipse(-2, -31, 17, 4.2, 0.2, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(14, -24, 9, 3.6, 0.75, 0, TAU);
  g.fill();
  g.restore();
  // cream cuff
  rrPath(g, -29, 7, 52, 19, 7);
  g.fillStyle = lgrad(g, -29, 0, 23, 0, [[0, "#fff4e2"], [0.5, "#ead4b7"], [1, "#9d8d89"]]);
  g.fill();
  g.save();
  rrPath(g, -29, 7, 52, 19, 7);
  g.clip();
  for (let xx = -28; xx < 26; xx += 5) {
    g.strokeStyle = rgba("#ffffff", 0.2);
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(xx, 6);
    g.lineTo(xx + 1.5, 27);
    g.stroke();
    g.strokeStyle = rgba("#5d453b", 0.22);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(xx + 2.2, 6);
    g.lineTo(xx + 3.6, 27);
    g.stroke();
  }
  g.fillStyle = lgrad(g, 0, 16, 0, 27, [[0, rgba("#140a10", 0)], [1, rgba("#140a10", 0.38)]]);
  g.fillRect(-30, 16, 56, 12);
  g.restore();
  g.strokeStyle = rgba("#2c1620", 0.55);
  g.lineWidth = 1.5;
  rrPath(g, -29, 7, 52, 19, 7);
  g.stroke();
  g.restore();
  g.restore();

  // small snowy sprigs at the bottom right
  layerBlit(g, 1.6, (gg) => {
    bough(gg, rng, 486, 636, 3.56, 90, { tones: ["#020c16", "#061927", "#0c2c3c", "#3a6a84"], snow: 0.7, snowCol: "#eaf4ff", needleScale: 0.125, width: 1.25, alpha: 0.95 });
    bough(gg, rng, 464, 650, 2.95, 62, { tones: ["#020c16", "#061927", "#0c2c3c", "#3a6a84"], snow: 0.55, snowCol: "#eaf4ff", needleScale: 0.125, width: 1.15, alpha: 0.9 });
  }, 0.96);

  // ---------- snow in the air: a few flakes caught in the lamplight
  snowfall(g, rng, { count: 150, x0: -10, y0: -10, x1: w + 10, y1: 590, rMin: 0.28, rMax: 1.0, alpha: 0.6, tint: "#e6f1ff" });
  layerBlit(g, 3, (gg) => {
    const rl = prng(0x1a3b);
    gg.save();
    gg.globalCompositeOperation = "lighter";
    for (let i = 0; i < 42; i++) {
      const t = rl();
      const y = lerp(200, 590, t);
      const spread = lerp(18, 118, t);
      const x = LX + rr(rl, -spread, spread);
      const r = rr(rl, 0.8, 2.4) * (0.7 + t * 0.5);
      gg.fillStyle = rgba(rl() < 0.5 ? "#fff0c3" : "#ffe3a4", rr(rl, 0.36, 0.86));
      gg.beginPath();
      gg.arc(x, y, r, 0, TAU);
      gg.fill();
    }
    gg.restore();
  }, 0.9, "screen");
  snowfall(g, rng, { count: 34, x0: 0, y0: 10, x1: w, y1: 625, rMin: 0.8, rMax: 2.2, alpha: 0.74, tint: "#f1f7ff", wind: 1.0 });
  bokehFlakes(g, rng, { count: 10, x0: 0, y0: 0, x1: w, y1: h, rMin: 4, rMax: 11, alpha: 0.28, tint: "#e8f2ff" });

  paperTooth(g, rng, { alpha: 0.06, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.72, grain: 0.036, tint: [0.998, 1.0, 1.025], cy: 0.5, bloom: 0.055 });
}

/* ====================================================================== *
 *  07 · 星河落在湖心 — long star trails wheeling over a frozen lake.
 * ====================================================================== */
function sceneStarLake(g, w, h, rng) {
  const HORIZON = 282;
  const px = 462, py = 58; // pole star, up in the right-hand sky

  // ---------- paint the sky (trails + stars) on its own canvas so it can be
  // mirrored into the ice later
  const sky = layer(w, 288);
  const sg = sky.g;
  sg.fillStyle = lgrad(sg, 0, 0, 0, 288, [[0, "#02050f"], [0.32, "#06132b"], [0.66, "#0e2949"], [0.9, "#24496e"], [1, "#3f6589"]]);
  sg.fillRect(0, 0, w, 288);
  glow(sg, 290, 284, 280, "#5c8bb6", 0.3, "screen", 0.36);
  glow(sg, 150, 150, 230, "#3b6b9a", 0.18, "screen", 0.65);
  // young stars, still points
  starfield(sg, prng(0x57a0), { x0: 0, y0: 0, x1: w, y1: 256, count: 180, big: 9, alpha: 0.9, maxR: 1.45 });
  // the wheeling trails
  const tr = prng(0x57a1);
  const brightTrails = [];
  sg.save();
  sg.lineCap = "round";
  sg.beginPath();
  sg.rect(0, 0, w, 278);
  sg.clip();
  for (let i = 0; i < 250; i++) {
    const r = 7 + Math.pow(tr(), 0.62) * 560;
    const a0 = tr() * TAU;
    const span = 0.28 + tr() * 0.98;
    const wd = 0.55 + Math.pow(tr(), 2.2) * 1.75;
    const cc = tr();
    const col = cc < 0.56 ? "#f2f7ff" : cc < 0.8 ? "#a9d0f2" : cc < 0.93 ? "#ffe4b2" : "#f0a2aa";
    const al = 0.18 + Math.pow(tr(), 1.4) * 0.56;
    sg.strokeStyle = rgba(col, al);
    sg.lineWidth = wd;
    if (tr() < 0.3) {
      const gap = 0.07 + tr() * 0.13;
      sg.beginPath();
      sg.arc(px, py, r, a0, a0 + span * 0.42);
      sg.stroke();
      sg.beginPath();
      sg.arc(px, py, r, a0 + span * 0.42 + gap, a0 + span);
      sg.stroke();
    } else {
      sg.beginPath();
      sg.arc(px, py, r, a0, a0 + span);
      sg.stroke();
    }
    if (wd > 1.45 && al > 0.48) brightTrails.push([r, a0, span, wd, col, al]);
  }
  sg.restore();
  // bloom on the brightest arcs
  layerBlit(sg, 3.2, (gg) => {
    gg.save();
    gg.lineCap = "round";
    gg.beginPath();
    gg.rect(0, 0, w, 278);
    gg.clip();
    for (const [r, a0, span, wd, col, al] of brightTrails) {
      gg.strokeStyle = rgba(col, al * 0.9);
      gg.lineWidth = wd * 2.2;
      gg.beginPath();
      gg.arc(px, py, r, a0, a0 + span);
      gg.stroke();
    }
    gg.restore();
  }, 0.42, "screen");
  // faint high haze drifting over the trails
  mist(sg, prng(0x57a2), { x0: 0, x1: w, y0: 30, y1: 238, count: 7, rxMin: 70, rxMax: 160, ryMin: 8, ryMax: 20, color: "#668eb4", alpha: 0.12, blur: 11 });
  // pole star, pinned at the heart of the circles
  sg.save();
  sg.globalCompositeOperation = "screen";
  glow(sg, px, py, 32, "#d8e9ff", 0.5, "screen");
  sparkle(sg, px, py, 14, "#f6faff", 0.9);
  sg.fillStyle = "#ffffff";
  sg.beginPath();
  sg.arc(px, py, 2.5, 0, TAU);
  sg.fill();
  sg.restore();
  // a single meteor slipping down the upper left
  sg.save();
  sg.globalCompositeOperation = "screen";
  sg.strokeStyle = lgrad(sg, 74, 40, 152, 96, [[0, rgba("#e8f4ff", 0)], [0.82, rgba("#f4f9ff", 0.84)], [1, rgba("#ffffff", 0)]]);
  sg.lineWidth = 1.7;
  sg.lineCap = "round";
  sg.beginPath();
  sg.moveTo(74, 40);
  sg.lineTo(152, 96);
  sg.stroke();
  glow(sg, 130, 82, 15, "#d8ecff", 0.34, "screen");
  sg.restore();

  // ---------- the sky itself
  g.drawImage(sky.c, 0, 0);

  // ---------- far snow range on the horizon
  mountainRange(g, prng(0x57a3), {
    x0: -10, x1: 658, baseY: HORIZON + 2, height: 62, peaks: 5, jag: 0.55, bottomPad: 40,
    top: "#2c4c70", bottom: "#132b47", snowCol: "#c7e0f5", snow: 0.42, lightSide: 1,
  });
  g.fillStyle = lgrad(g, 0, 234, 0, 292, [[0, rgba("#527ca4", 0)], [0.62, rgba("#5b84a9", 0.28)], [1, rgba("#7c9dbb", 0.52)]]);
  g.fillRect(0, 234, w, 58);

  // ---------- the frozen lake
  g.fillStyle = lgrad(g, 0, HORIZON, 0, h, [[0, "#6e93b7"], [0.1, "#486e95"], [0.34, "#274b70"], [0.66, "#143453"], [1, "#091d36"]]);
  g.fillRect(0, HORIZON, w, h - HORIZON);
  // mirror the whole sky in the ice, blurred and dimmed toward the bottom
  g.save();
  g.beginPath();
  g.rect(0, HORIZON, w, h - HORIZON);
  g.clip();
  layerBlit(g, 1.15, (gg) => {
    gg.save();
    gg.translate(0, HORIZON + 5 + 278 * 0.66);
    gg.scale(1, -0.66);
    gg.drawImage(sky.c, 0, 0);
    gg.restore();
    // feather the reflection out toward the near shore
    gg.globalCompositeOperation = "destination-out";
    gg.fillStyle = lgrad(gg, 0, HORIZON, 0, 472, [[0, rgba("#000000", 0)], [0.25, rgba("#000000", 0.1)], [0.62, rgba("#000000", 0.48)], [1, rgba("#000000", 0.9)]]);
    gg.fillRect(0, HORIZON, w, 198);
  }, 0.9, "screen");
  // glassy blue veil over the reflection
  g.fillStyle = lgrad(g, 0, HORIZON, 0, h, [[0, rgba("#163554", 0.1)], [0.3, rgba("#143252", 0.28)], [0.7, rgba("#0c2542", 0.5)], [1, rgba("#071a32", 0.65)]]);
  g.fillRect(0, HORIZON, w, h - HORIZON);
  // broken vertical reflection of the far shore & trees
  layerBlit(g, 3.2, (gg) => {
    for (const [x, ww, hh, a] of [[20, 66, 42, 0.55], [92, 52, 34, 0.48], [160, 38, 26, 0.4], [260, 30, 20, 0.3], [342, 34, 24, 0.34], [536, 54, 36, 0.46], [606, 64, 42, 0.52]]) {
      const gr = gg.createLinearGradient(0, HORIZON, 0, HORIZON + hh);
      gr.addColorStop(0, rgba("#081829", a));
      gr.addColorStop(1, rgba("#081829", 0));
      gg.fillStyle = gr;
      gg.fillRect(x - ww / 2, HORIZON, ww, hh);
    }
  });
  g.fillStyle = lgrad(g, 0, HORIZON, 0, HORIZON + 26, [[0, rgba("#051326", 0.6)], [1, rgba("#051326", 0)]]);
  g.fillRect(0, HORIZON, w, 26);

  // ---------- snowy spruce shoreline
  layerBlit(g, 0.7, (gg) => {
    const rf = prng(0x57a4);
    const spots = [
      [-4, 14, 42], [22, 12, 56], [48, 16, 46], [72, 10, 66], [98, 14, 50], [122, 12, 78], [148, 15, 54], [172, 12, 46], [196, 14, 36],
      [452, 14, 34], [474, 12, 46], [500, 14, 58], [526, 12, 46], [550, 15, 70], [578, 12, 58], [602, 14, 78], [628, 12, 64], [652, 14, 58],
    ];
    for (const [x, dy, hh] of spots) {
      drawPine(gg, x, HORIZON + dy, hh, rf, {
        dark: "#071a2b", mid: "#0e2b40", lit: "#3a6887", snowCol: "#c7e0f5", snow: 0.66, rimSide: x < 320 ? 1 : -1,
        needles: 0.35, tiers: 7, trunk: false,
      });
    }
  });
  // a small warm cabin on the distant bank
  g.save();
  g.translate(228, 286);
  g.fillStyle = "#0a1b2c";
  g.fillRect(0, -15, 26, 16);
  g.beginPath();
  g.moveTo(-4, -14);
  g.lineTo(13, -25);
  g.lineTo(30, -14);
  g.closePath();
  g.fillStyle = "#143049";
  g.fill();
  g.strokeStyle = rgba("#d4e8fa", 0.82);
  g.lineWidth = 2.6;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-3, -15.5);
  g.lineTo(13, -26);
  g.lineTo(29, -15.5);
  g.stroke();
  g.fillStyle = "#111f31";
  g.fillRect(16, -31, 5, 11);
  g.fillStyle = rgba("#eef6ff", 0.8);
  g.beginPath();
  g.ellipse(18.5, -31, 4, 1.8, 0, 0, TAU);
  g.fill();
  litWindow(g, 9, -11, 8, 7.5, { cols: 1, rows: 1, frameW: 1.1, edge: "#e08e42", mid: "#ffc66c", core: "#fff0bd" });
  g.restore();
  layerBlit(g, 4.4, (gg) => {
    const gr = gg.createRadialGradient(246, 279, 0, 246, 279, 26);
    gr.addColorStop(0, rgba("#ffcb7a", 0.72));
    gr.addColorStop(1, rgba("#ffcb7a", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.arc(246, 279, 26, 0, TAU);
    gg.fill();
  }, 0.92, "screen");
  // its amber reflection, broken on the ice
  layerBlit(g, 2.2, (gg) => {
    for (let i = 0; i < 8; i++) {
      gg.fillStyle = rgba("#ffc477", 0.5 - i * 0.05);
      gg.beginPath();
      gg.ellipse(246 + Math.sin(i * 1.7) * 3.2, 292 + i * 5.2, 4.6 - i * 0.3, 1.3, 0, 0, TAU);
      gg.fill();
    }
  }, 0.9, "screen");

  // ---------- wind-polished snow on the ice
  layerBlit(g, 5, (gg) => {
    const rs = prng(0x57a5);
    for (let i = 0; i < 13; i++) {
      const x = rr(rs, 10, 630), y = rr(rs, 314, 458), rx = rr(rs, 40, 150), ry = rr(rs, 5, 14);
      gg.fillStyle = rgba("#c5def5", rr(rs, 0.05, 0.13));
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, rr(rs, -0.05, 0.05), 0, TAU);
      gg.fill();
    }
  }, 1, "screen");
  // fine ice cracks, catching the starlight
  const crack = (x, y, ang, len, depth, seed) => {
    const rc = prng(seed);
    let cx = x, cy = y, a = ang;
    g.save();
    g.lineCap = "round";
    g.lineJoin = "round";
    const steps = Math.max(4, Math.round(len / 8));
    g.beginPath();
    g.moveTo(cx, cy);
    for (let i = 0; i < steps; i++) {
      a += rr(rc, -0.42, 0.42);
      cx += Math.cos(a) * (len / steps);
      cy += Math.sin(a) * (len / steps) * 0.56;
      if (rc() < 0.18) {
        g.lineTo(cx + rr(rc, -3, 3), cy + rr(rc, -2, 2));
      }
      g.lineTo(cx, cy);
    }
    g.strokeStyle = rgba("#020b1a", 0.28);
    g.lineWidth = 2.6;
    g.save();
    g.translate(0.8, 1.4);
    g.stroke();
    g.restore();
    g.strokeStyle = rgba("#cfe8fc", 0.3 + depth * 0.04);
    g.lineWidth = 1.25;
    g.stroke();
    if (depth > 0) {
      for (let k = 0; k < 2; k++) {
        const t = rr(rc, 0.25, 0.85);
        const bx = x + (cx - x) * t, by = y + (cy - y) * t;
        crack(bx, by, a + (k ? 0.8 : -0.75) + rr(rc, -0.2, 0.2), len * rr(rc, 0.3, 0.48), depth - 1, seed * 7 + k + 13);
      }
    }
    g.restore();
  };
  crack(70, 446, -0.26, 200, 2, 0xc01);
  crack(636, 374, 2.82, 175, 2, 0xc02);
  crack(348, 480, -1.12, 112, 1, 0xc03);
  crack(190, 340, 0.25, 92, 1, 0xc04);
  // snow dusting & stardust glints on the stronger ice
  snowGlints(g, rng, { x0: 20, x1: 620, y0: 300, y1: 430, count: 40, alpha: 0.46, hex: "#dcefff" });

  // tiny lamps / stars sparkling in the ice
  layerBlit(g, 1.6, (gg) => {
    const rg = prng(0x57a6);
    gg.save();
    gg.globalCompositeOperation = "lighter";
    for (let i = 0; i < 24; i++) {
      const x = rr(rg, 16, 624), y = rr(rg, 294, 438);
      const r = rr(rg, 0.8, 2.2);
      gg.fillStyle = rgba(rg() < 0.6 ? "#d5eaff" : "#ffe7b5", rr(rg, 0.3, 0.75));
      gg.beginPath();
      gg.arc(x, y, r, 0, TAU);
      gg.fill();
      if (r > 1.7) sparkle(gg, x, y, 4.6, "#e5f2ff", 0.6);
    }
    gg.restore();
  }, 0.9, "screen");

  // ---------- foreground snowbank
  g.fillStyle = lgrad(g, 0, 436, 0, h, [[0, "#25496b"], [0.3, "#183859"], [0.68, "#0d2644"], [1, "#071931"]]);
  g.beginPath();
  g.moveTo(0, 452);
  g.bezierCurveTo(72, 432, 140, 440, 206, 448);
  g.bezierCurveTo(280, 458, 330, 470, 402, 466);
  g.bezierCurveTo(476, 462, 546, 442, 612, 438);
  g.bezierCurveTo(626, 437, 634, 438, 640, 436);
  g.lineTo(640, h);
  g.lineTo(0, h);
  g.closePath();
  g.fill();
  layerBlit(g, 2.2, (gg) => {
    const gr = gg.createLinearGradient(0, 432, 0, 478);
    gr.addColorStop(0, rgba("#c5dff4", 0.46));
    gr.addColorStop(0.3, rgba("#82a6c8", 0.2));
    gr.addColorStop(1, rgba("#355b82", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.moveTo(0, 452);
    gg.bezierCurveTo(72, 432, 140, 440, 206, 448);
    gg.bezierCurveTo(280, 458, 330, 470, 402, 466);
    gg.bezierCurveTo(476, 462, 546, 442, 612, 438);
    gg.bezierCurveTo(626, 437, 634, 438, 640, 436);
    gg.lineTo(640, 474);
    gg.bezierCurveTo(540, 486, 456, 486, 384, 486);
    gg.bezierCurveTo(256, 480, 120, 490, 0, 488);
    gg.closePath();
    gg.fill();
  }, 0.9, "screen");
  snowGlints(g, rng, { x0: 10, x1: 630, y0: 446, y1: 474, count: 42, alpha: 0.62 });

  // a little snow-covered rock & drift at the left of the lake
  layerBlit(g, 1.4, (gg) => {
    const gr = gg.createLinearGradient(0, 380, 0, 410);
    gr.addColorStop(0, rgba("#c9e2f6", 0.85));
    gr.addColorStop(0.55, rgba("#6387aa", 0.6));
    gr.addColorStop(1, rgba("#1b3b5c", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.ellipse(104, 398, 58, 14, -0.06, 0, TAU);
    gg.fill();
    gg.fillStyle = rgba("#244868", 0.5);
    gg.beginPath();
    gg.ellipse(122, 400, 22, 5.5, 0.04, 0, TAU);
    gg.fill();
  });

  // ---------- a berry-red storm lantern waiting on the ice
  const LX = 494, LY = 426;
  layerBlit(g, 4, (gg) => {
    gg.save();
    gg.translate(LX, LY + 1);
    gg.scale(1, 0.25);
    const lg = gg.createRadialGradient(0, 0, 0, 0, 0, 96);
    lg.addColorStop(0, rgba("#ffd58d", 0.72));
    lg.addColorStop(0.32, rgba("#ffc271", 0.36));
    lg.addColorStop(1, rgba("#ffb463", 0));
    gg.fillStyle = lg;
    gg.beginPath();
    gg.arc(0, 0, 96, 0, TAU);
    gg.fill();
    gg.restore();
  }, 0.95, "screen");
  layerBlit(g, 5, (gg) => {
    const hg = gg.createRadialGradient(LX, LY - 20, 1, LX, LY - 20, 62);
    hg.addColorStop(0, rgba("#ffe3a3", 0.78));
    hg.addColorStop(0.3, rgba("#ffc372", 0.34));
    hg.addColorStop(1, rgba("#ffb463", 0));
    gg.fillStyle = hg;
    gg.beginPath();
    gg.arc(LX, LY - 20, 62, 0, TAU);
    gg.fill();
  }, 0.9, "screen");
  // its reflection in the ice
  layerBlit(g, 2.4, (gg) => {
    for (let i = 0; i < 11; i++) {
      gg.fillStyle = rgba("#ffc87a", 0.46 - i * 0.033);
      gg.beginPath();
      gg.ellipse(LX + Math.sin(i * 1.3) * 2.6, LY + 9 + i * 4.5, 7.4 - i * 0.48, 1.5, 0, 0, TAU);
      gg.fill();
    }
  }, 0.9, "screen");
  g.save();
  g.translate(LX, LY);
  // contact shadow
  g.fillStyle = rgba("#071629", 0.62);
  g.beginPath();
  g.ellipse(0, 2, 25, 7, 0, 0, TAU);
  g.fill();
  // base
  g.fillStyle = lgrad(g, -20, 0, 20, 0, [[0, "#f07075"], [0.38, "#c73852"], [0.78, "#8a1d36"], [1, "#581228"]]);
  g.beginPath();
  g.moveTo(-19, 0);
  g.lineTo(-17, -8);
  g.lineTo(17, -8);
  g.lineTo(19, 0);
  g.closePath();
  g.fill();
  g.fillStyle = rgba("#ffd2b6", 0.42);
  g.beginPath();
  g.ellipse(-5, -3, 9, 1.8, 0, 0, TAU);
  g.fill();
  g.fillStyle = "#6a152b";
  rrPath(g, -16, -13, 32, 6, 2.4);
  g.fill();
  // glass globe
  g.beginPath();
  g.moveTo(-13, -13);
  g.bezierCurveTo(-22, -22, -19, -36, -11, -41);
  g.lineTo(11, -41);
  g.bezierCurveTo(19, -36, 22, -22, 13, -13);
  g.closePath();
  g.fillStyle = lgrad(g, -16, 0, 16, 0, [[0, "#ffd489"], [0.28, "#fff0bd"], [0.52, "#fffbe7"], [0.78, "#ffe3a0"], [1, "#ffc06d"]]);
  g.fill();
  g.fillStyle = rgrad(g, 0, -26, 1, 21, [[0, rgba("#fffef4", 0.98)], [0.45, rgba("#fff0bd", 0.7)], [1, rgba("#ffc776", 0)]]);
  g.fill();
  // flame
  g.beginPath();
  g.moveTo(0, -35);
  g.bezierCurveTo(5.4, -28, 5, -19.5, 0, -17.6);
  g.bezierCurveTo(-5, -19.5, -5.4, -28, 0, -35);
  g.closePath();
  g.fillStyle = "#fff6d4";
  g.fill();
  g.fillStyle = rgba("#ffcf73", 0.9);
  g.beginPath();
  g.ellipse(0, -22, 2, 4.4, 0, 0, TAU);
  g.fill();
  // cage wires
  g.strokeStyle = rgba("#4a1525", 0.86);
  g.lineWidth = 2;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-12, -41);
  g.quadraticCurveTo(-17, -27, -13, -13);
  g.moveTo(12, -41);
  g.quadraticCurveTo(17, -27, 13, -13);
  g.stroke();
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(-17, -27);
  g.lineTo(17, -27);
  g.stroke();
  // red cap
  g.fillStyle = lgrad(g, -17, 0, 17, 0, [[0, "#f17176"], [0.4, "#c83952"], [0.8, "#8c1e37"], [1, "#5a1229"]]);
  g.beginPath();
  g.moveTo(-17, -41);
  g.quadraticCurveTo(-14, -49, -5, -50);
  g.lineTo(5, -50);
  g.quadraticCurveTo(14, -49, 17, -41);
  g.closePath();
  g.fill();
  g.fillStyle = rgba("#ffd2b6", 0.42);
  g.beginPath();
  g.ellipse(-5, -45, 7, 1.6, -0.25, 0, TAU);
  g.fill();
  // little snow cap
  g.fillStyle = rgba("#f1f8ff", 0.92);
  g.beginPath();
  g.ellipse(-2, -50.5, 10, 3.4, -0.06, 0, TAU);
  g.fill();
  // handle
  g.strokeStyle = "#8a1e37";
  g.lineWidth = 2.3;
  g.beginPath();
  g.arc(0, -50, 13, Math.PI * 1.08, Math.PI * 1.92);
  g.stroke();
  g.strokeStyle = rgba("#ffc9b1", 0.4);
  g.lineWidth = 1;
  g.beginPath();
  g.arc(0, -50, 13, Math.PI * 1.15, Math.PI * 1.55);
  g.stroke();
  // brass latch
  g.fillStyle = "#e2b36d";
  g.fillRect(-2.4, -14.5, 4.8, 5);
  g.restore();
  sparkle(g, LX, LY - 25, 18, "#fff2c5", 0.55);

  // ---------- near pine boughs framing the bottom corners
  layerBlit(g, 1.6, (gg) => {
    const dark = ["#020d18", "#051827", "#0a273b", "#2e5975"];
    bough(gg, rng, -12, 478, -0.28, 158, { tones: dark, snow: 0.7, snowCol: "#e8f3ff", needleScale: 0.125, width: 1.4, twigs: 1.1, alpha: 0.97 });
    bough(gg, rng, -16, 420, 0.06, 90, { tones: dark, snow: 0.55, snowCol: "#dfeefc", needleScale: 0.12, width: 1.15, alpha: 0.94 });
    bough(gg, rng, 654, 500, 3.36, 116, { tones: dark, snow: 0.6, snowCol: "#e8f3ff", needleScale: 0.125, width: 1.25, alpha: 0.96 });
  }, 0.97);

  // a few drifting ice crystals in the air
  snowfall(g, rng, { count: 26, x0: 0, y0: 20, x1: w, y1: 470, rMin: 0.35, rMax: 1.35, alpha: 0.46, tint: "#e9f4ff" });
  bokehFlakes(g, rng, { count: 5, x0: 0, y0: 60, x1: w, y1: 450, rMin: 4, rMax: 8, alpha: 0.22, tint: "#e3f1ff" });

  paperTooth(g, rng, { alpha: 0.06, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.72, grain: 0.04, tint: [0.996, 1.0, 1.03], cy: 0.5, bloom: 0.055 });
}

/* ====================================================================== *
 *  08 · 予你一夜星 — a frost-blue gift tied with a berry satin bow.
 * ====================================================================== */
function sceneGift(g, w, h, rng) {
  // ---------- ink-blue room with out-of-focus lights
  g.fillStyle = lgrad(g, 0, 0, 0, h, [[0, "#060b19"], [0.35, "#0b1830"], [0.7, "#122840"], [1, "#0a172b"]]);
  g.fillRect(0, 0, w, h);
  layerBlit(g, 7, (gg) => {
    const rb = prng(0x81f7);
    // soft pine mass, left
    for (let i = 0; i < 16; i++) {
      const x = rr(rb, -30, 180), y = rr(rb, 40, 330);
      gg.fillStyle = rgba("#0c2a3c", rr(rb, 0.16, 0.32));
      gg.beginPath();
      gg.ellipse(x, y, rr(rb, 40, 90), rr(rb, 26, 58), 0, 0, TAU);
      gg.fill();
    }
    // blurred cold window, right
    gg.fillStyle = rgba("#3d6a92", 0.42);
    rrPath(gg, 322, 20, 136, 210, 6);
    gg.fill();
    gg.fillStyle = rgba("#0b1a2f", 0.86);
    gg.fillRect(386, 20, 11, 210);
    gg.fillRect(322, 118, 136, 9);
    gg.strokeStyle = rgba("#8db7d9", 0.24);
    gg.lineWidth = 5;
    gg.strokeRect(325, 23, 130, 204);
    for (let i = 0; i < 16; i++) {
      gg.fillStyle = rgba("#d9ecfc", rr(rb, 0.22, 0.6));
      gg.beginPath();
      gg.arc(rr(rb, 328, 448), rr(rb, 28, 218), rr(rb, 2, 5), 0, TAU);
      gg.fill();
    }
  }, 0.95, "screen");
  layerBlit(g, 5.5, (gg) => {
    const rb = prng(0x81f8);
    const cols = ["#ffd58a", "#ffd58a", "#ffe5ad", "#ff9fa2", "#a8d2f4", "#ffc26e"];
    gg.save();
    gg.globalCompositeOperation = "lighter";
    for (let i = 0; i < 32; i++) {
      const x = rr(rb, -10, 480), y = rr(rb, 20, 370), r = rr(rb, 7, 24);
      bokehDisc(gg, x, y, r, pick(rb, cols), rr(rb, 0.22, 0.52));
      if (r > 16) {
        gg.fillStyle = rgba("#fff6e2", 0.5);
        gg.beginPath();
        gg.arc(x, y, r * 0.2, 0, TAU);
        gg.fill();
      }
    }
    gg.restore();
  }, 0.95, "screen");
  glow(g, 70, 380, 250, "#ffb766", 0.24, "screen", 0.9);
  glow(g, 400, 160, 220, "#6da2d1", 0.18, "screen", 0.9);

  // ---------- the velvet-draped table
  g.fillStyle = lgrad(g, 0, 456, 0, h, [[0, "#254565"], [0.2, "#183350"], [0.56, "#0f243d"], [1, "#07172c"]]);
  g.beginPath();
  g.moveTo(0, 474);
  g.quadraticCurveTo(240, 452, 480, 468);
  g.lineTo(480, h);
  g.lineTo(0, h);
  g.closePath();
  g.fill();
  layerBlit(g, 5.5, (gg) => {
    const rf = prng(0x81f9);
    for (let i = 0; i < 11; i++) {
      const x = rr(rf, -20, 500), y = rr(rf, 500, 630), rx = rr(rf, 60, 170), ry = rr(rf, 12, 34);
      gg.save();
      gg.translate(x, y);
      gg.rotate(rr(rf, -0.25, 0.25));
      gg.scale(1, ry / rx);
      const gr = gg.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, rgba(rf() < 0.55 ? "#6f9bc0" : "#030b18", rr(rf, 0.12, 0.26)));
      gr.addColorStop(1, rgba("#6f9bc0", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.arc(0, 0, rx, 0, TAU);
      gg.fill();
      gg.restore();
    }
  });
  // warm wash on the table from the candle
  glow(g, 70, 450, 200, "#ffbb70", 0.2, "screen", 0.42);

  // ---------- blurred candle, left at the back
  layerBlit(g, 1.7, (gg) => {
    gg.save();
    gg.globalCompositeOperation = "lighter";
    const cg = gg.createRadialGradient(60, 352, 1, 60, 352, 132);
    cg.addColorStop(0, rgba("#ffe2a2", 0.7));
    cg.addColorStop(0.26, rgba("#ffc374", 0.32));
    cg.addColorStop(0.66, rgba("#ffb25d", 0.08));
    cg.addColorStop(1, rgba("#ffb25d", 0));
    gg.fillStyle = cg;
    gg.beginPath();
    gg.arc(60, 352, 132, 0, TAU);
    gg.fill();
    gg.restore();
    // brass holder
    gg.fillStyle = lgrad(gg, 32, 0, 90, 0, [[0, "#7e5a33"], [0.4, "#e7bb76"], [0.62, "#aa7b42"], [1, "#4b3124"]]);
    gg.beginPath();
    gg.ellipse(60, 444, 27, 8, 0, 0, TAU);
    gg.fill();
    gg.beginPath();
    gg.moveTo(48, 440);
    gg.quadraticCurveTo(52, 426, 55, 422);
    gg.lineTo(65, 422);
    gg.quadraticCurveTo(68, 426, 72, 440);
    gg.closePath();
    gg.fill();
    gg.beginPath();
    gg.moveTo(53, 422);
    gg.quadraticCurveTo(46, 414, 42, 404);
    gg.lineTo(32, 400);
    gg.lineTo(34, 394);
    gg.lineTo(86, 394);
    gg.lineTo(88, 400);
    gg.lineTo(78, 404);
    gg.quadraticCurveTo(74, 414, 67, 422);
    gg.closePath();
    gg.fill();
    // the candle
    gg.fillStyle = lgrad(gg, 45, 0, 75, 0, [[0, "#fff4d8"], [0.5, "#f0d8b1"], [1, "#a88e7d"]]);
    gg.fillRect(47, 346, 26, 50);
    gg.fillStyle = rgba("#fff7e2", 0.8);
    gg.beginPath();
    gg.ellipse(55, 352, 3.6, 9, 0, 0, TAU);
    gg.fill();
    gg.fillStyle = "#fff1cf";
    gg.beginPath();
    gg.ellipse(60, 346, 13, 4, 0, 0, TAU);
    gg.fill();
    gg.strokeStyle = "#291813";
    gg.lineWidth = 2;
    gg.beginPath();
    gg.moveTo(60, 345);
    gg.lineTo(60, 337);
    gg.stroke();
    // flame
    gg.beginPath();
    gg.moveTo(60, 308);
    gg.bezierCurveTo(72, 326, 71, 341, 60, 343);
    gg.bezierCurveTo(49, 341, 48, 326, 60, 308);
    gg.closePath();
    gg.fillStyle = lgrad(gg, 0, 308, 0, 344, [[0, "#ffd07b"], [0.45, "#ffbe5e"], [1, "#ef8e3a"]]);
    gg.fill();
    gg.beginPath();
    gg.moveTo(60, 321);
    gg.bezierCurveTo(67, 331, 66, 340, 60, 342);
    gg.bezierCurveTo(54, 340, 53, 331, 60, 321);
    gg.closePath();
    gg.fillStyle = "#fff3c8";
    gg.fill();
    gg.fillStyle = rgba("#fffdf1", 0.95);
    gg.beginPath();
    gg.ellipse(60, 336, 3, 5, 0, 0, TAU);
    gg.fill();
  }, 0.95, "screen");

  // ---------- a smaller parcel, a little out of focus, back right
  layerBlit(g, 1.2, (gg) => {
    const bx = 320, by = 390, bw = 118, bh = 78, dx = 22, dy = -18;
    gg.fillStyle = rgba("#04101f", 0.55);
    gg.beginPath();
    gg.ellipse(bx + bw / 2 + 8, by + bh + 3, bw * 0.62, 12, 0, 0, TAU);
    gg.fill();
    // side
    gg.beginPath();
    gg.moveTo(bx + bw, by);
    gg.lineTo(bx + bw + dx, by + dy);
    gg.lineTo(bx + bw + dx, by + bh + dy);
    gg.lineTo(bx + bw, by + bh);
    gg.closePath();
    gg.fillStyle = lgrad(gg, bx + bw, by, bx + bw + dx, by + bh + dy, [[0, "#b78b68"], [0.5, "#8b684e"], [1, "#4d423f"]]);
    gg.fill();
    // front (warm cream paper)
    gg.fillStyle = lgrad(gg, bx, by, bx + bw, by + bh, [[0, "#f3e2c5"], [0.45, "#d6bfa2"], [0.82, "#a9948e"], [1, "#7b7f8e"]]);
    gg.fillRect(bx, by, bw, bh);
    // top
    gg.beginPath();
    gg.moveTo(bx, by);
    gg.lineTo(bx + bw, by);
    gg.lineTo(bx + bw + dx, by + dy);
    gg.lineTo(bx + dx, by + dy);
    gg.closePath();
    gg.fillStyle = lgrad(gg, bx, by + dy, bx + bw, by, [[0, "#fff3dc"], [0.6, "#dfc9aa"], [1, "#ab9a96"]]);
    gg.fill();
    // little gold dots
    const rp = prng(0x9191);
    for (let i = 0; i < 30; i++) {
      gg.fillStyle = rgba(rp() < 0.5 ? "#c99a5a" : "#fff5df", rr(rp, 0.3, 0.65));
      gg.beginPath();
      gg.arc(bx + rr(rp, 6, bw - 6), by + rr(rp, 6, bh - 6), rr(rp, 1, 2.2), 0, TAU);
      gg.fill();
    }
    // berry ribbon
    gg.fillStyle = lgrad(gg, bx + 58, 0, bx + 78, 0, [[0, "#8e1d37"], [0.4, "#d54a60"], [0.62, "#f18286"], [1, "#7a1830"]]);
    gg.fillRect(bx + 58, by, 20, bh);
    gg.fillStyle = lgrad(gg, 0, by + 30, 0, by + 46, [[0, "#bf344e"], [0.4, "#e3616e"], [1, "#8a1e37"]]);
    gg.fillRect(bx, by + 30, bw, 16);
    gg.beginPath();
    gg.moveTo(bx + 58, by);
    gg.lineTo(bx + 78, by);
    gg.lineTo(bx + 78 + dx, by + dy);
    gg.lineTo(bx + 58 + dx, by + dy);
    gg.closePath();
    gg.fillStyle = "#cf455b";
    gg.fill();
    // small bow
    gg.fillStyle = "#c03952";
    gg.beginPath();
    gg.ellipse(bx + 57, by - 12, 20, 11, -0.4, 0, TAU);
    gg.fill();
    gg.beginPath();
    gg.ellipse(bx + 87, by - 14, 22, 12, 0.35, 0, TAU);
    gg.fill();
    gg.fillStyle = "#ef7a80";
    gg.beginPath();
    gg.ellipse(bx + 71, by - 11, 8, 9, 0, 0, TAU);
    gg.fill();
    gg.fillStyle = "#75162e";
    gg.beginPath();
    gg.ellipse(bx + 58, by - 13, 10, 5, -0.4, 0, TAU);
    gg.fill();
    gg.beginPath();
    gg.ellipse(bx + 88, by - 15, 11, 5.5, 0.35, 0, TAU);
    gg.fill();
  }, 0.95, "source-over");

  // ======================================================================
  //  THE GIFT  (crisp, hero of the frame)
  // ======================================================================
  const DT = 58, DYY = -46;
  const topPath = () => {
    g.beginPath();
    g.moveTo(98, 318);
    g.lineTo(342, 318);
    g.lineTo(342 + DT, 318 + DYY);
    g.lineTo(98 + DT, 318 + DYY);
    g.closePath();
  };
  const sideBody = () => {
    g.beginPath();
    g.moveTo(334, 350);
    g.lineTo(392, 304);
    g.lineTo(392, 480);
    g.lineTo(334, 526);
    g.closePath();
  };
  const sideLid = () => {
    g.beginPath();
    g.moveTo(342, 318);
    g.lineTo(400, 272);
    g.lineTo(400, 304);
    g.lineTo(342, 350);
    g.closePath();
  };

  // long soft shadow & tight contact shadow
  layerBlit(g, 7, (gg) => {
    gg.fillStyle = rgba("#020812", 0.74);
    gg.beginPath();
    gg.ellipse(260, 537, 182, 29, 0, 0, TAU);
    gg.fill();
    gg.beginPath();
    gg.ellipse(384, 502, 66, 19, 0, 0, TAU);
    gg.fill();
  });

  // ---- box body: side, then front
  sideBody();
  g.fillStyle = lgrad(g, 334, 350, 392, 490, [[0, "#315b7f"], [0.45, "#214666"], [1, "#112c47"]]);
  g.fill();
  g.fillStyle = lgrad(g, 334, 0, 398, 0, [[0, rgba("#04101f", 0.35)], [0.3, rgba("#04101f", 0)], [1, rgba("#4a7ca2", 0.22)]]);
  sideBody();
  g.fill();
  // front
  g.fillStyle = lgrad(g, 106, 350, 334, 526, [[0, "#93bfdd"], [0.32, "#6a9cbf"], [0.7, "#47799e"], [1, "#2c5679"]]);
  g.fillRect(106, 350, 228, 176);
  // bottom & side inner shadows
  g.fillStyle = lgrad(g, 0, 482, 0, 526, [[0, rgba("#081d35", 0)], [1, rgba("#081d35", 0.34)]]);
  g.fillRect(106, 482, 228, 44);
  g.fillStyle = lgrad(g, 106, 0, 176, 0, [[0, rgba("#ffd89f", 0.28)], [0.55, rgba("#ffd89f", 0.08)], [1, rgba("#ffd89f", 0)]]);
  g.fillRect(106, 350, 72, 176);
  g.fillStyle = lgrad(g, 334, 0, 256, 0, [[0, rgba("#07182c", 0.32)], [1, rgba("#07182c", 0)]]);
  g.fillRect(256, 350, 78, 176);

  // ---- lid: side, top, front
  sideLid();
  g.fillStyle = lgrad(g, 342, 300, 400, 280, [[0, "#396689"], [1, "#1c3e5d"]]);
  g.fill();
  topPath();
  g.fillStyle = lgrad(g, 156, 272, 400, 318, [[0, "#c0e0f4"], [0.34, "#93bfdd"], [0.72, "#6997ba"], [1, "#4c7a9e"]]);
  g.fill();
  g.fillStyle = rgrad(g, 210, 292, 10, 220, [[0, rgba("#e9f6ff", 0.28)], [0.6, rgba("#e9f6ff", 0)], [1, rgba("#0b2541", 0.25)]]);
  topPath();
  g.fill();
  g.fillStyle = lgrad(g, 98, 318, 342, 350, [[0, "#b4d7ee"], [0.28, "#88b5d5"], [0.66, "#5f8fb3"], [1, "#3e6a8e"]]);
  g.fillRect(98, 318, 244, 32);
  // lid lip shadow on the body
  g.fillStyle = lgrad(g, 0, 350, 0, 374, [[0, rgba("#041326", 0.5)], [0.4, rgba("#041326", 0.16)], [1, rgba("#041326", 0)]]);
  g.fillRect(106, 350, 228, 26);
  // bright edges
  g.strokeStyle = rgba("#e0f0fc", 0.5);
  g.lineWidth = 1.4;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(100, 318);
  g.lineTo(342, 318);
  g.moveTo(98, 318);
  g.lineTo(156, 272);
  g.lineTo(400, 272);
  g.stroke();
  g.strokeStyle = rgba("#0a1c32", 0.5);
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(106, 350);
  g.lineTo(334, 350);
  g.lineTo(334, 526);
  g.moveTo(334, 350);
  g.lineTo(392, 304);
  g.lineTo(392, 480);
  g.stroke();
  g.strokeStyle = rgba("#e0f0fc", 0.24);
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(106.5, 350.5);
  g.lineTo(106.5, 525.5);
  g.stroke();

  // ---- pattern: candle-gold stars and cream snow-dots on the wrapped paper
  const star4 = (x, y, r, rot, col, a) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.fillStyle = rgba(col, a);
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI) / 4;
      const rad = k % 2 ? r * 0.3 : r;
      k ? g.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad) : g.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    }
    g.closePath();
    g.fill();
    g.restore();
  };
  const sprinkle = (clipFn, seed, n, x0, y0, x1, y1, sMin, sMax, alpha, gold = "#ffe1a0", dot = "#fff4df") => {
    const rs = prng(seed);
    g.save();
    clipFn();
    g.clip();
    for (let i = 0; i < n; i++) {
      const x = rr(rs, x0, x1), y = rr(rs, y0, y1), s = rr(rs, sMin, sMax);
      const kind = i % 3;
      if (kind === 0) star4(x, y, s, rs() * 1.4, gold, alpha * rr(rs, 0.65, 1));
      else if (kind === 1) {
        g.fillStyle = rgba(dot, alpha * rr(rs, 0.45, 0.8));
        g.beginPath();
        g.arc(x, y, s * 0.3, 0, TAU);
        g.fill();
      } else {
        g.strokeStyle = rgba(dot, alpha * rr(rs, 0.45, 0.78));
        g.lineWidth = 1.1;
        g.beginPath();
        g.moveTo(x - s * 0.55, y);
        g.lineTo(x + s * 0.55, y);
        g.moveTo(x, y - s * 0.55);
        g.lineTo(x, y + s * 0.55);
        g.stroke();
      }
    }
    g.restore();
  };
  sprinkle(() => { g.beginPath(); g.rect(106, 350, 228, 176); }, 0x9101, 34, 108, 356, 332, 524, 2.6, 6.2, 0.86);
  sprinkle(sideBody, 0x9102, 12, 335, 306, 392, 512, 2, 4.2, 0.5);
  sprinkle(topPath, 0x9103, 30, 154, 276, 396, 316, 2.5, 5.6, 0.86);
  sprinkle(() => { g.beginPath(); g.rect(98, 318, 244, 32); }, 0x9104, 12, 100, 322, 340, 346, 2, 4.6, 0.74);
  sprinkle(() => sideLid(), 0x9105, 5, 344, 276, 398, 330, 1.8, 3.6, 0.45);
  // faint dotted lines along the front's lower edge
  g.fillStyle = rgba("#fff1d3", 0.5);
  for (let x = 114; x < 330; x += 13) {
    g.beginPath();
    g.arc(x, 516, 1.25, 0, TAU);
    g.fill();
  }

  // ---- the berry satin ribbon
  const satinV = (x0, x1) => lgrad(g, x0, 0, x1, 0, [[0, "#7a1730"], [0.15, "#c03a53"], [0.35, "#f08387"], [0.48, "#dd5668"], [0.68, "#aa2944"], [0.88, "#7c1932"], [1, "#560f26"]]);
  // horizontal band wrapping the side
  g.beginPath();
  g.moveTo(334, 424);
  g.lineTo(392, 378);
  g.lineTo(392, 412);
  g.lineTo(334, 458);
  g.closePath();
  g.fillStyle = lgrad(g, 334, 424, 392, 380, [[0, "#bb3550"], [0.34, "#e46774"], [0.6, "#a92b46"], [1, "#6e162e"]]);
  g.fill();
  // horizontal band across the front
  g.fillStyle = lgrad(g, 0, 424, 0, 458, [[0, "#da5064"], [0.2, "#f38a8d"], [0.42, "#cd4059"], [0.74, "#9e2640"], [1, "#6e162e"]]);
  g.fillRect(106, 424, 228, 34);
  // ... and on the top face, at about 45% depth
  const t0 = 0.43, t1 = 0.58;
  g.beginPath();
  g.moveTo(98 + t0 * DT, 318 + t0 * DYY);
  g.lineTo(342 + t0 * DT, 318 + t0 * DYY);
  g.lineTo(342 + t1 * DT, 318 + t1 * DYY);
  g.lineTo(98 + t1 * DT, 318 + t1 * DYY);
  g.closePath();
  g.fillStyle = lgrad(g, 0, 318 + t0 * DYY, 0, 318 + t1 * DYY, [[0, "#e66a77"], [0.4, "#f59697"], [0.7, "#cd425a"], [1, "#a52b45"]]);
  g.fill();
  // vertical band over the front (lid included)
  g.fillStyle = satinV(202, 238);
  g.fillRect(202, 318, 36, 208);
  // vertical band over the top, continuing to the back edge
  g.beginPath();
  g.moveTo(202, 318);
  g.lineTo(238, 318);
  g.lineTo(296, 272);
  g.lineTo(260, 272);
  g.closePath();
  g.fillStyle = lgrad(g, 202, 318, 296, 272, [[0, "#dd5265"], [0.22, "#f38d90"], [0.46, "#d0465c"], [0.7, "#e26673"], [0.88, "#b4344e"], [1, "#911f3a"]]);
  g.fill();
  // sheen & edge lines on the ribbon
  g.save();
  g.lineCap = "round";
  g.strokeStyle = rgba("#ffd5c7", 0.36);
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(204, 356);
  g.lineTo(204, 520);
  g.moveTo(208, 322);
  g.lineTo(262, 276);
  g.moveTo(267, 278);
  g.lineTo(276, 278);
  g.moveTo(110, 428);
  g.lineTo(330, 428);
  g.stroke();
  g.strokeStyle = rgba("#4c0e22", 0.5);
  g.lineWidth = 1.7;
  g.beginPath();
  g.moveTo(238, 318);
  g.lineTo(238, 526);
  g.moveTo(106, 457.4);
  g.lineTo(334, 457.4);
  g.moveTo(238, 318);
  g.lineTo(296, 272);
  g.stroke();
  g.strokeStyle = rgba("#ffe4d7", 0.28);
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(198, 514);
  g.lineTo(318, 514);
  g.stroke();
  // a few soft fabric wrinkles across the vertical band
  for (const yy of [384, 438, 488]) {
    g.strokeStyle = rgba("#68142b", 0.3);
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(204, yy);
    g.quadraticCurveTo(220, yy + 5, 236, yy - 3);
    g.stroke();
    g.strokeStyle = rgba("#ffc6bd", 0.26);
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(206, yy + 3);
    g.quadraticCurveTo(220, yy + 8, 234, yy);
    g.stroke();
  }
  g.restore();

  // ---- a little evergreen sprig & a gold bauble tucked on top
  bough(g, rng, 342, 288, 3.62, 116, {
    tones: ["#041b21", "#0a2f2e", "#164842", "#3d7168"], snow: 0.46, snowCol: "#eef8ff",
    needleScale: 0.12, width: 1.15, droop: 0.08, twigs: 1,
  });
  g.save();
  g.fillStyle = rgba("#07152a", 0.45);
  g.beginPath();
  g.ellipse(372, 308, 21, 6.5, 0, 0, TAU);
  g.fill();
  g.fillStyle = rgrad(g, 364, 287, 1, 21, [[0, "#fff5cc"], [0.24, "#ffd78a"], [0.58, "#e1a34d"], [0.84, "#a06a32"], [1, "#523125"]]);
  g.beginPath();
  g.arc(371, 294, 14.5, 0, TAU);
  g.fill();
  g.strokeStyle = rgba("#dcecfc", 0.5);
  g.lineWidth = 2.2;
  g.beginPath();
  g.arc(371, 294, 13, 0.3, 1.1);
  g.stroke();
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + 0.3, rd = 4 + (i % 3) * 3;
    g.fillStyle = rgba(i % 2 ? "#fff0b5" : "#8a243c", 0.8);
    g.beginPath();
    g.arc(371 + Math.cos(a) * rd, 294 + Math.sin(a) * rd, 1.2, 0, TAU);
    g.fill();
  }
  g.fillStyle = rgba("#fff9e7", 0.86);
  g.beginPath();
  g.ellipse(365.5, 287.5, 4.4, 2.8, -0.5, 0, TAU);
  g.fill();
  g.fillStyle = lgrad(g, 363, 0, 379, 0, [[0, "#f3d18e"], [0.5, "#a67c45"], [1, "#573a2b"]]);
  rrPath(g, 363, 274.5, 15, 6.5, 2.2);
  g.fill();
  g.strokeStyle = "#8c6a3e";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(370.5, 272, 4.4, 0.25, 3.1);
  g.stroke();
  g.restore();
  holly(g, rng, 153, 304, 52, 2.6, { snow: 0.5 });

  // ---- the big satin bow
  g.save();
  g.translate(250, 290);
  g.fillStyle = rgba("#06132a", 0.34);
  g.beginPath();
  g.ellipse(4, 26, 96, 20, 0.03, 0, TAU);
  g.fill();

  // -- tails
  const tailL = () => {
    g.beginPath();
    g.moveTo(-4, 8);
    g.bezierCurveTo(-24, 27, -44, 35, -62, 48);
    g.lineTo(-86, 74);
    g.lineTo(-64, 68);
    g.lineTo(-58, 82);
    g.bezierCurveTo(-46, 56, -24, 38, 4, 14);
    g.closePath();
  };
  const tailR = () => {
    g.beginPath();
    g.moveTo(6, 8);
    g.bezierCurveTo(26, 26, 46, 31, 62, 44);
    g.lineTo(86, 68);
    g.lineTo(66, 65);
    g.lineTo(62, 80);
    g.bezierCurveTo(48, 55, 28, 38, 2, 14);
    g.closePath();
  };
  tailL();
  g.fillStyle = lgrad(g, -86, 48, 2, 16, [[0, "#a12742"], [0.35, "#d0455b"], [0.62, "#ef7c82"], [0.82, "#bd3751"], [1, "#8c1e38"]]);
  g.fill();
  g.strokeStyle = rgba("#5a1026", 0.55);
  g.lineWidth = 1.6;
  g.stroke();
  tailR();
  g.fillStyle = lgrad(g, 4, 12, 88, 68, [[0, "#c23a53"], [0.36, "#e86c78"], [0.62, "#f18a8d"], [0.82, "#b7354f"], [1, "#75172e"]]);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba("#ffc8bb", 0.42);
  g.lineWidth = 2.4;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-12, 20);
  g.bezierCurveTo(-26, 32, -42, 40, -56, 51);
  g.moveTo(12, 20);
  g.bezierCurveTo(28, 33, 42, 36, 58, 48);
  g.stroke();
  g.strokeStyle = rgba("#5b1026", 0.36);
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(-6, 22);
  g.bezierCurveTo(-22, 34, -40, 44, -56, 56);
  g.moveTo(8, 22);
  g.bezierCurveTo(26, 36, 42, 42, 60, 55);
  g.stroke();

  // -- loops: drop shadow, outer satin, inner hollows, sheen, creases
  const loopL = () => {
    g.beginPath();
    g.moveTo(-2, 0);
    g.bezierCurveTo(-25, -36, -72, -66, -99, -46);
    g.bezierCurveTo(-123, -28, -112, 8, -82, 20);
    g.bezierCurveTo(-52, 32, -22, 22, -2, 7);
    g.closePath();
  };
  const loopR = () => {
    g.beginPath();
    g.moveTo(4, 0);
    g.bezierCurveTo(28, -40, 82, -68, 108, -44);
    g.bezierCurveTo(132, -22, 114, 12, 86, 22);
    g.bezierCurveTo(54, 34, 24, 24, 4, 7);
    g.closePath();
  };
  g.save();
  g.shadowColor = "rgba(5,10,24,0.45)";
  g.shadowBlur = 10;
  g.shadowOffsetY = 6;
  loopL();
  g.fillStyle = lgrad(g, -112, -44, -4, 22, [[0, "#9a243f"], [0.22, "#d1465d"], [0.42, "#f08588"], [0.58, "#e3606f"], [0.78, "#b6354f"], [1, "#7f1b34"]]);
  g.fill();
  g.restore();
  g.save();
  g.shadowColor = "rgba(5,10,24,0.45)";
  g.shadowBlur = 10;
  g.shadowOffsetY = 6;
  loopR();
  g.fillStyle = lgrad(g, 0, -46, 118, 24, [[0, "#c23a53"], [0.24, "#ee7b82"], [0.42, "#d74e62"], [0.62, "#f09293"], [0.8, "#bd3a54"], [1, "#7c1a33"]]);
  g.fill();
  g.restore();
  g.strokeStyle = rgba("#5b1026", 0.55);
  g.lineWidth = 1.7;
  loopL();
  g.stroke();
  loopR();
  g.stroke();
  // inner hollows of the loops
  g.beginPath();
  g.moveTo(-22, 0);
  g.bezierCurveTo(-42, -24, -78, -36, -92, -20);
  g.bezierCurveTo(-102, -4, -78, 10, -36, 8);
  g.closePath();
  g.fillStyle = lgrad(g, -94, -24, -24, 8, [[0, "#7e1a33"], [0.5, "#5a1228"], [1, "#94233d"]]);
  g.fill();
  g.beginPath();
  g.moveTo(26, 0);
  g.bezierCurveTo(48, -26, 86, -38, 100, -22);
  g.bezierCurveTo(110, -4, 84, 12, 40, 8);
  g.closePath();
  g.fillStyle = lgrad(g, 28, 4, 102, -30, [[0, "#8a1e38"], [0.45, "#5c1329"], [1, "#861e36"]]);
  g.fill();
  // sheen along the outer arcs
  g.lineCap = "round";
  g.strokeStyle = rgba("#ffd3c6", 0.62);
  g.lineWidth = 4.6;
  g.beginPath();
  g.moveTo(-22, -20);
  g.bezierCurveTo(-42, -42, -76, -54, -96, -38);
  g.stroke();
  g.strokeStyle = rgba("#fff0e6", 0.55);
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(-26, -24);
  g.bezierCurveTo(-46, -45, -76, -56, -96, -41);
  g.stroke();
  g.strokeStyle = rgba("#ffd3c6", 0.6);
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(34, -26);
  g.bezierCurveTo(54, -46, 86, -56, 104, -38);
  g.stroke();
  g.strokeStyle = rgba("#fff0e6", 0.48);
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(39, -30);
  g.bezierCurveTo(58, -49, 86, -57, 102, -42);
  g.stroke();
  // lower lip glow
  g.strokeStyle = rgba("#ffb3ad", 0.32);
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(-96, -20);
  g.bezierCurveTo(-92, -4, -72, 8, -44, 13);
  g.moveTo(102, -18);
  g.bezierCurveTo(100, -2, 80, 11, 48, 15);
  g.stroke();
  // deep creases gathering at the knot
  g.strokeStyle = rgba("#5c1026", 0.5);
  g.lineWidth = 2.4;
  for (const [ex, ey] of [[-52, -18], [-70, -6], [-48, 8], [56, -20], [74, -8], [52, 9]]) {
    g.beginPath();
    g.moveTo(Math.sign(ex) * 8, 0);
    g.quadraticCurveTo(ex * 0.55, ey * 0.75, ex, ey);
    g.stroke();
  }
  // knot
  g.fillStyle = rgba("#43101f", 0.4);
  rrPath(g, -10, -8, 28, 32, 10);
  g.fill();
  rrPath(g, -13, -15, 28, 32, 10);
  g.fillStyle = lgrad(g, -13, -15, 15, 17, [[0, "#ff9c99"], [0.28, "#e46370"], [0.58, "#bf3851"], [0.84, "#861b34"], [1, "#5d1229"]]);
  g.fill();
  g.strokeStyle = rgba("#521026", 0.6);
  g.lineWidth = 1.6;
  g.stroke();
  g.strokeStyle = rgba("#ffe1d4", 0.46);
  g.lineWidth = 2.2;
  g.beginPath();
  g.moveTo(-8, -9);
  g.quadraticCurveTo(0, -13, 8, -9);
  g.stroke();
  g.restore();

  // ---- a little hand-stamped tag hanging from the bow
  g.save();
  g.strokeStyle = rgba("#f4dfbd", 0.9);
  g.lineWidth = 1.7;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(264, 302);
  g.bezierCurveTo(284, 312, 294, 330, 294, 348);
  g.stroke();
  g.translate(303, 371);
  g.rotate(0.17);
  g.fillStyle = rgba("#061126", 0.45);
  rrPath(g, -14, -18, 34, 46, 4);
  g.fill();
  rrPath(g, -18, -24, 36, 46, 4);
  g.fillStyle = lgrad(g, -18, -24, 18, 22, [[0, "#fff4e0"], [0.55, "#e9d1b3"], [1, "#b9a190"]]);
  g.fill();
  g.strokeStyle = rgba("#6e5648", 0.62);
  g.lineWidth = 1.2;
  g.stroke();
  g.fillStyle = "#3a2627";
  g.beginPath();
  g.arc(0, -17, 2.2, 0, TAU);
  g.fill();
  star4(0, 1, 11, 0.1, "#a52b45", 0.94);
  star4(0, 1, 5.2, 0.3, "#ffe4b0", 0.95);
  g.fillStyle = rgba("#a52b45", 0.86);
  g.beginPath();
  g.arc(-9, 13, 1.4, 0, TAU);
  g.arc(9, 13, 1.4, 0, TAU);
  g.arc(0, 17, 1.4, 0, TAU);
  g.fill();
  g.restore();

  // ---- a dusting of snow on the top & bow
  g.save();
  topPath();
  g.clip();
  const sn = prng(0x5a0f);
  for (let i = 0; i < 46; i++) {
    const x = rr(sn, 150, 396), y = rr(sn, 274, 316);
    g.fillStyle = rgba("#f8fcff", rr(sn, 0.3, 0.76));
    g.beginPath();
    g.arc(x, y, rr(sn, 0.5, 1.8), 0, TAU);
    g.fill();
  }
  g.restore();
  g.fillStyle = rgba("#f4faff", 0.86);
  g.beginPath();
  g.ellipse(190, 262, 28, 4.5, -0.13, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(322, 258, 23, 4.2, 0.16, 0, TAU);
  g.fill();
  g.fillStyle = rgba("#f4faff", 0.72);
  g.beginPath();
  g.ellipse(212, 250, 13, 3.2, -0.2, 0, TAU);
  g.fill();

  // warm light catching the left of the gift, cool sky-light from above-right
  glow(g, 96, 390, 210, "#ffbd70", 0.16, "screen", 0.9);
  glow(g, 360, 300, 150, "#a4d3f2", 0.12, "screen", 0.8);

  // ---------- foreground: a loose curl of ribbon, holly & a pine sprig
  g.save();
  g.lineCap = "round";
  g.strokeStyle = rgba("#2a0a17", 0.5);
  g.lineWidth = 23;
  g.beginPath();
  g.moveTo(154, 535);
  g.bezierCurveTo(116, 560, 114, 586, 78, 590);
  g.bezierCurveTo(48, 594, 36, 612, 52, 632);
  g.stroke();
  g.strokeStyle = lgrad(g, 40, 530, 150, 640, [[0, "#8f1e38"], [0.3, "#d2485e"], [0.55, "#f08387"], [0.78, "#b93650"], [1, "#7a1831"]]);
  g.lineWidth = 19;
  g.beginPath();
  g.moveTo(154, 533);
  g.bezierCurveTo(116, 558, 114, 584, 78, 588);
  g.bezierCurveTo(48, 592, 36, 610, 52, 630);
  g.stroke();
  g.strokeStyle = rgba("#ffd0c5", 0.46);
  g.lineWidth = 3.4;
  g.beginPath();
  g.moveTo(150, 528);
  g.bezierCurveTo(113, 553, 112, 580, 77, 584);
  g.bezierCurveTo(48, 588, 36, 605, 48, 623);
  g.stroke();
  g.strokeStyle = rgba("#640f27", 0.4);
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(152, 540);
  g.bezierCurveTo(120, 565, 118, 592, 82, 596);
  g.stroke();
  g.restore();

  layerBlit(g, 1.1, (gg) => {
    bough(gg, rng, 504, 638, 3.5, 148, {
      tones: ["#02101a", "#051a28", "#0d2c3d", "#35627e"], snow: 0.62, snowCol: "#eaf4ff",
      needleScale: 0.125, width: 1.4, alpha: 0.97, twigs: 1.1,
    });
    bough(gg, rng, 492, 660, 2.96, 92, {
      tones: ["#02101a", "#051a28", "#0d2c3d", "#35627e"], snow: 0.48, snowCol: "#e4f1fd",
      needleScale: 0.12, width: 1.2, alpha: 0.94,
    });
  }, 0.98);
  holly(g, rng, 392, 646, 94, -0.82, { snow: 0.55 });

  // tiny sequins & snowdust on the velvet
  const sf = prng(0x5e0d);
  for (let i = 0; i < 40; i++) {
    const x = rr(sf, 14, 466), y = rr(sf, 548, 634);
    g.fillStyle = rgba(sf() < 0.55 ? "#f5faff" : "#ffe0a2", rr(sf, 0.22, 0.7));
    g.beginPath();
    g.arc(x, y, rr(sf, 0.5, 1.7), 0, TAU);
    g.fill();
  }
  snowGlints(g, rng, { x0: 12, x1: 380, y0: 548, y1: 636, count: 16, alpha: 0.46 });
  // out-of-focus near flakes drifting in front
  bokehFlakes(g, rng, { count: 9, x0: 0, y0: 0, x1: w, y1: h, rMin: 4, rMax: 10, alpha: 0.24, tint: "#f3e9db" });

  paperTooth(g, rng, { alpha: 0.07, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.72, grain: 0.037, tint: [1.02, 1.0, 0.985], cy: 0.5, bloom: 0.055 });
}

/* ====================================================================== *
 *  09 · 掌心里的雪 — a snow globe holding a tiny, lamplit hamlet.
 * ====================================================================== */
function sceneGlobe(g, w, h, rng) {
  // ---------- warm dark room
  g.fillStyle = lgrad(g, 0, 0, 0, h, [[0, "#080a16"], [0.35, "#13111e"], [0.72, "#21141e"], [1, "#130d16"]]);
  g.fillRect(0, 0, w, h);
  // blurred background: a cold window, a pine, and lots of bokeh
  layerBlit(g, 6.5, (gg) => {
    const rb = prng(0x9001);
    gg.fillStyle = rgba("#3b6a93", 0.42);
    rrPath(gg, 12, 16, 148, 208, 8);
    gg.fill();
    gg.fillStyle = rgba("#0c1a2e", 0.85);
    gg.fillRect(80, 16, 9, 208);
    gg.fillRect(12, 112, 148, 8);
    gg.strokeStyle = rgba("#9cc5e3", 0.24);
    gg.lineWidth = 5;
    gg.strokeRect(15, 19, 142, 202);
    for (let i = 0; i < 18; i++) {
      gg.fillStyle = rgba("#e2f1ff", rr(rb, 0.25, 0.6));
      gg.beginPath();
      gg.arc(rr(rb, 20, 152), rr(rb, 24, 216), rr(rb, 2, 5.5), 0, TAU);
      gg.fill();
    }
    for (let i = 0; i < 16; i++) {
      const x = rr(rb, 330, 510), y = rr(rb, 60, 430);
      gg.fillStyle = rgba("#0b2832", rr(rb, 0.22, 0.4));
      gg.beginPath();
      gg.ellipse(x, y, rr(rb, 44, 94), rr(rb, 28, 60), 0, 0, TAU);
      gg.fill();
    }
  }, 0.95, "screen");
  layerBlit(g, 5.5, (gg) => {
    const rb = prng(0x9002);
    const cols = ["#ffd58a", "#ffd58a", "#ffe5ad", "#ff9fa2", "#a8d2f4", "#ffc26e"];
    gg.save();
    gg.globalCompositeOperation = "lighter";
    for (let i = 0; i < 34; i++) {
      const x = rr(rb, -10, 480), y = rr(rb, 20, 450), r = rr(rb, 6, 24);
      bokehDisc(gg, x, y, r, pick(rb, cols), rr(rb, 0.2, 0.5));
    }
    gg.restore();
  }, 0.95, "screen");
  glow(g, 62, 388, 230, "#ffb766", 0.24, "screen", 0.88);
  glow(g, 150, 140, 200, "#6da2d1", 0.16, "screen", 0.85);

  // ---------- blurred candle on the left
  layerBlit(g, 2.2, (gg) => {
    gg.save();
    gg.globalCompositeOperation = "lighter";
    const cg = gg.createRadialGradient(48, 374, 1, 48, 374, 120);
    cg.addColorStop(0, rgba("#ffe2a2", 0.62));
    cg.addColorStop(0.3, rgba("#ffc374", 0.26));
    cg.addColorStop(1, rgba("#ffb25d", 0));
    gg.fillStyle = cg;
    gg.beginPath();
    gg.arc(48, 374, 120, 0, TAU);
    gg.fill();
    gg.restore();
    gg.fillStyle = lgrad(gg, 22, 0, 74, 0, [[0, "#7e5a33"], [0.4, "#e7bb76"], [0.62, "#aa7b42"], [1, "#4b3124"]]);
    gg.beginPath();
    gg.ellipse(48, 478, 24, 7, 0, 0, TAU);
    gg.fill();
    gg.beginPath();
    gg.moveTo(38, 474);
    gg.quadraticCurveTo(42, 460, 44, 456);
    gg.lineTo(52, 456);
    gg.quadraticCurveTo(54, 460, 58, 474);
    gg.closePath();
    gg.fill();
    gg.beginPath();
    gg.moveTo(43, 456);
    gg.quadraticCurveTo(38, 448, 34, 442);
    gg.lineTo(28, 438);
    gg.lineTo(30, 432);
    gg.lineTo(66, 432);
    gg.lineTo(68, 438);
    gg.lineTo(62, 442);
    gg.quadraticCurveTo(58, 448, 53, 456);
    gg.closePath();
    gg.fill();
    gg.fillStyle = lgrad(gg, 36, 0, 60, 0, [[0, "#fff4d8"], [0.5, "#f0d8b1"], [1, "#a88e7d"]]);
    gg.fillRect(38, 384, 20, 50);
    gg.fillStyle = "#fff1cf";
    gg.beginPath();
    gg.ellipse(48, 384, 10, 3.2, 0, 0, TAU);
    gg.fill();
    gg.strokeStyle = "#291813";
    gg.lineWidth = 1.8;
    gg.beginPath();
    gg.moveTo(48, 383);
    gg.lineTo(48, 376);
    gg.stroke();
    gg.beginPath();
    gg.moveTo(48, 350);
    gg.bezierCurveTo(58, 365, 57, 378, 48, 380);
    gg.bezierCurveTo(39, 378, 38, 365, 48, 350);
    gg.closePath();
    gg.fillStyle = lgrad(gg, 0, 350, 0, 381, [[0, "#ffd07b"], [0.45, "#ffbe5e"], [1, "#ef8e3a"]]);
    gg.fill();
    gg.beginPath();
    gg.moveTo(48, 361);
    gg.bezierCurveTo(54, 369, 53, 377, 48, 379);
    gg.bezierCurveTo(43, 377, 42, 369, 48, 361);
    gg.closePath();
    gg.fillStyle = "#fff3c8";
    gg.fill();
  }, 0.95, "screen");

  // ---------- wooden table
  g.fillStyle = lgrad(g, 0, 486, 0, h, [[0, "#4c3129"], [0.2, "#3b2522"], [0.55, "#26181b"], [1, "#130d15"]]);
  g.fillRect(0, 490, w, h - 490);
  const rw = prng(0x9005);
  for (let i = 0; i < 40; i++) {
    const y0 = rr(rw, 494, 638), amp = rr(rw, 0.8, 3), ph = rr(rw, 0, 9), xx = rr(rw, -60, 420), len = rr(rw, 90, 260);
    g.strokeStyle = rgba(rw() < 0.55 ? "#10090f" : "#c18e67", rr(rw, 0.06, 0.15));
    g.lineWidth = rr(rw, 0.7, 1.6);
    g.beginPath();
    g.moveTo(xx, y0);
    for (let k = 1; k <= 4; k++) g.lineTo(xx + (k / 4) * len, y0 + Math.sin((k / 4) * 4.6 + ph) * amp);
    g.stroke();
  }
  g.fillStyle = rgrad(g, 236, 512, 20, 250, [[0, rgba("#ffb469", 0.2)], [0.5, rgba("#ff9f55", 0.09)], [1, rgba("#ff9f55", 0)]]);
  g.fillRect(60, 490, 380, 150);

  // soft shadow of the globe & base on the table
  layerBlit(g, 7, (gg) => {
    gg.fillStyle = rgba("#07050b", 0.72);
    gg.beginPath();
    gg.ellipse(242, 534, 142, 22, 0, 0, TAU);
    gg.fill();
  });

  // ======================================================================
  //  THE SNOW GLOBE
  // ======================================================================
  const GX = 234, GY = 270, R = 148;

  // ---------- the miniature world inside the glass
  g.save();
  g.beginPath();
  g.arc(GX, GY, R, 0, TAU);
  g.clip();
  glow(g, GX, GY, 230, "#7fb2dd", 0.2, "screen");
  // dusk sky
  g.fillStyle = lgrad(g, 0, GY - R, 0, 356, [[0, "#041026"], [0.34, "#0c284b"], [0.64, "#234d73"], [0.86, "#5b7f9f"], [1, "#8aa8c1"]]);
  g.fillRect(GX - R, GY - R, R * 2, 260);
  glow(g, 214, 344, 150, "#f4c37a", 0.26, "screen", 0.6);
  starfield(g, prng(0x9003), { x0: GX - R, y0: GY - R, x1: GX + R, y1: GY + 6, count: 58, big: 4, alpha: 0.84, maxR: 1.3 });
  // a small moon
  glow(g, 318, 186, 42, "#c9def7", 0.32, "screen");
  glow(g, 318, 186, 20, "#f3f6ff", 0.3, "screen");
  g.fillStyle = "#fcf3dc";
  g.beginPath();
  g.arc(318, 186, 13.5, 0, TAU);
  g.fill();
  g.fillStyle = rgba("#c9bda6", 0.35);
  g.beginPath();
  g.ellipse(313, 183, 4.5, 3.2, -0.4, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(322, 191, 3.5, 2.6, 0.3, 0, TAU);
  g.fill();
  // far ridge
  mountainRange(g, prng(0x9004), {
    x0: GX - R - 4, x1: GX + R + 4, baseY: 345, height: 56, peaks: 4, jag: 0.5, bottomPad: 60,
    top: "#345a7e", bottom: "#163654", snowCol: "#c6e0f5", snow: 0.46, lightSide: -1,
  });
  g.fillStyle = lgrad(g, 0, 312, 0, 352, [[0, rgba("#7fa3c4", 0)], [0.7, rgba("#8eb0cc", 0.32)], [1, rgba("#b6cfe3", 0.5)]]);
  g.fillRect(GX - R, 312, R * 2, 44);
  // snow field
  g.fillStyle = lgrad(g, 0, 340, 0, GY + R, [[0, "#c8dff2"], [0.16, "#9fbfda"], [0.46, "#7196b7"], [0.76, "#45698c"], [1, "#25486b"]]);
  g.beginPath();
  g.moveTo(GX - R, 346);
  g.bezierCurveTo(148, 337, 210, 349, 250, 345);
  g.bezierCurveTo(302, 340, 344, 337, GX + R, 343);
  g.lineTo(GX + R, GY + R);
  g.lineTo(GX - R, GY + R);
  g.closePath();
  g.fill();

  // far little spruces, hazed
  layerBlit(g, 1.1, (gg) => {
    const rf = prng(0x9006);
    for (const [x, gy, hh] of [[122, 350, 28], [144, 348, 22], [248, 347, 24], [318, 350, 32], [338, 352, 42], [108, 360, 40], [356, 360, 46]]) {
      drawPine(gg, x, gy, hh, rf, { dark: "#163752", mid: "#1e4562", lit: "#5d89ab", snowCol: "#cfe5f8", snow: 0.64, needles: 0.3, tiers: 6, trunk: false });
    }
  });

  // ---- the lamplit cottage
  g.save();
  // path from the door down the hill
  g.beginPath();
  g.moveTo(205, 352);
  g.bezierCurveTo(200, 372, 224, 392, 260, 430);
  g.lineTo(300, 430);
  g.bezierCurveTo(256, 390, 226, 370, 224, 352);
  g.closePath();
  g.fillStyle = lgrad(g, 0, 352, 0, 430, [[0, rgba("#ffe1a9", 0.52)], [0.4, rgba("#e6c9a5", 0.3)], [1, rgba("#a9c7e1", 0.2)]]);
  g.fill();
  // glow around the house
  layerBlit(g, 5, (gg) => {
    const hg = gg.createRadialGradient(203, 328, 2, 203, 328, 66);
    hg.addColorStop(0, rgba("#ffd48c", 0.6));
    hg.addColorStop(0.4, rgba("#ffbe6c", 0.24));
    hg.addColorStop(1, rgba("#ffbe6c", 0));
    gg.fillStyle = hg;
    gg.beginPath();
    gg.arc(203, 328, 66, 0, TAU);
    gg.fill();
  }, 0.95, "screen");
  // walls
  g.fillStyle = lgrad(g, 170, 316, 236, 348, [[0, "#4b3a3e"], [0.45, "#32292f"], [1, "#1a1c2d"]]);
  g.fillRect(170, 318, 64, 31);
  // logs
  g.strokeStyle = rgba("#0e0c15", 0.5);
  g.lineWidth = 1.1;
  for (let yy = 323; yy < 348; yy += 5) {
    g.beginPath();
    g.moveTo(171, yy);
    g.lineTo(233, yy);
    g.stroke();
  }
  // gable
  g.fillStyle = "#2d252d";
  g.beginPath();
  g.moveTo(162, 320);
  g.lineTo(202, 291);
  g.lineTo(242, 320);
  g.closePath();
  g.fill();
  // snowy roof
  g.save();
  g.lineCap = "round";
  g.lineJoin = "round";
  g.strokeStyle = rgba("#0d1f33", 0.6);
  g.lineWidth = 11;
  g.beginPath();
  g.moveTo(158, 321);
  g.lineTo(202, 289);
  g.lineTo(246, 321);
  g.stroke();
  g.strokeStyle = lgrad(g, 158, 289, 246, 321, [[0, "#f0f8ff"], [0.5, "#cfe4f6"], [1, "#89accd"]]);
  g.lineWidth = 8.5;
  g.beginPath();
  g.moveTo(158, 318);
  g.lineTo(202, 286);
  g.lineTo(246, 318);
  g.stroke();
  g.fillStyle = rgba("#f4faff", 0.92);
  g.beginPath();
  g.ellipse(185, 305, 13, 5, -0.55, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(224, 307, 13, 5, 0.55, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(202, 287, 9, 5, 0, 0, TAU);
  g.fill();
  g.restore();
  // chimney & smoke
  g.fillStyle = lgrad(g, 212, 0, 224, 0, [[0, "#6b6470"], [0.5, "#3b3c4d"], [1, "#1d2234"]]);
  g.fillRect(213, 280, 10, 19);
  g.fillStyle = "#eef7ff";
  g.beginPath();
  g.ellipse(218, 280, 7.5, 3.2, 0, 0, TAU);
  g.fill();
  layerBlit(g, 2.2, (gg) => {
    const rs = prng(0x9007);
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      const x = 218 - t * 20 + Math.sin(t * 7) * 4, y = 274 - t * 46;
      const gr = gg.createRadialGradient(x, y, 0, x, y, 4 + t * 10);
      gr.addColorStop(0, rgba("#b5c7da", 0.36 * (1 - t * 0.7)));
      gr.addColorStop(1, rgba("#b5c7da", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.arc(x, y, 4 + t * 10, 0, TAU);
      gg.fill();
    }
  }, 0.9, "screen");
  // warm windows, a door & a wreath
  litWindow(g, 178, 326, 19, 14, { cols: 2, rows: 1, frameW: 1.5, core: "#fff4cd", mid: "#ffd07c", edge: "#e69a4a" });
  litWindow(g, 216, 326, 11, 12, { cols: 1, rows: 1, frameW: 1.5, core: "#fff4cd", mid: "#ffd07c", edge: "#e69a4a" });
  g.fillStyle = "#221923";
  g.fillRect(202, 327, 10, 22);
  g.fillStyle = rgba("#e4b168", 0.9);
  g.beginPath();
  g.arc(209.5, 338, 0.9, 0, TAU);
  g.fill();
  g.fillStyle = C.berry1;
  g.beginPath();
  g.arc(207, 333, 2.2, 0, TAU);
  g.fill();
  // round attic window
  g.fillStyle = "#ffdd93";
  g.beginPath();
  g.arc(202, 307, 4.2, 0, TAU);
  g.fill();
  g.strokeStyle = "#2a1c24";
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(202, 303);
  g.lineTo(202, 311);
  g.moveTo(198, 307);
  g.lineTo(206, 307);
  g.stroke();
  g.restore();

  // ---- mid-ground snowy spruces
  layerBlit(g, 0.4, (gg) => {
    drawPine(gg, 294, 374, 108, rng, { dark: "#03141f", mid: "#0a2638", lit: "#3c6b87", snowCol: "#eef8ff", snow: 0.94, rimSide: -1, needles: 0.9 });
    drawPine(gg, 140, 370, 76, rng, { dark: "#03141f", mid: "#0a2638", lit: "#3c6b87", snowCol: "#eef8ff", snow: 0.92, rimSide: 1, needles: 0.8 });
    drawPine(gg, 119, 356, 46, rng, { dark: "#051a26", mid: "#0c2b3b", lit: "#42718c", snowCol: "#e9f4ff", snow: 0.88, rimSide: 1, needles: 0.5 });
    drawPine(gg, 322, 360, 52, rng, { dark: "#051a26", mid: "#0c2b3b", lit: "#42718c", snowCol: "#e9f4ff", snow: 0.88, rimSide: -1, needles: 0.5 });
  });

  // ---- a little snowman keeping watch
  g.save();
  g.translate(254, 374);
  g.fillStyle = rgba("#173453", 0.4);
  g.beginPath();
  g.ellipse(1, 0, 15, 3.8, 0, 0, TAU);
  g.fill();
  const snowball = (x, y, r) => {
    g.fillStyle = rgrad(g, x - r * 0.35, y - r * 0.4, r * 0.1, r * 1.15, [[0, "#ffffff"], [0.5, "#e7f2fc"], [0.82, "#aecbe4"], [1, "#6d93b4"]]);
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  };
  snowball(1, -10, 11.5);
  snowball(0, -23, 8.6);
  snowball(0, -33.5, 6.2);
  // stick arms
  g.strokeStyle = "#3a2a28";
  g.lineWidth = 1.3;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-7, -24);
  g.lineTo(-19, -31);
  g.moveTo(-16, -29);
  g.lineTo(-18, -35);
  g.moveTo(7, -24);
  g.lineTo(18, -29);
  g.stroke();
  // berry scarf
  g.strokeStyle = C.berry1;
  g.lineWidth = 3.4;
  g.beginPath();
  g.moveTo(-6, -28.5);
  g.quadraticCurveTo(0, -25.5, 6, -28.5);
  g.stroke();
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(4, -27.5);
  g.lineTo(7, -19);
  g.stroke();
  // hat
  g.fillStyle = "#1b2333";
  g.beginPath();
  g.ellipse(0, -38.2, 6.6, 1.8, 0, 0, TAU);
  g.fill();
  g.fillRect(-4, -45, 8, 7.4);
  g.fillStyle = rgba("#d05a65", 0.9);
  g.fillRect(-4, -41, 8, 1.6);
  // face
  g.fillStyle = "#18202d";
  g.beginPath();
  g.arc(-2.2, -35, 0.8, 0, TAU);
  g.arc(2.2, -35, 0.8, 0, TAU);
  g.fill();
  g.fillStyle = "#e8a14c";
  g.beginPath();
  g.moveTo(0, -33.5);
  g.lineTo(-7, -32);
  g.lineTo(0, -31.2);
  g.closePath();
  g.fill();
  g.fillStyle = rgba("#1c2635", 0.8);
  for (const dy of [-26, -22.5, -19]) {
    g.beginPath();
    g.arc(0.5, dy, 0.9, 0, TAU);
    g.fill();
  }
  g.restore();

  // ---- foreground snow drift inside the globe
  g.fillStyle = lgrad(g, 0, 380, 0, GY + R, [[0, "#bfdbf1"], [0.36, "#7da3c4"], [0.76, "#3e6488"], [1, "#274a6c"]]);
  g.beginPath();
  g.moveTo(GX - R, 398);
  g.bezierCurveTo(140, 380, 186, 392, 230, 398);
  g.bezierCurveTo(282, 406, 320, 380, GX + R, 376);
  g.lineTo(GX + R, GY + R);
  g.lineTo(GX - R, GY + R);
  g.closePath();
  g.fill();
  layerBlit(g, 1.6, (gg) => {
    const gr = gg.createLinearGradient(0, 376, 0, 420);
    gr.addColorStop(0, rgba("#eef7ff", 0.36));
    gr.addColorStop(0.5, rgba("#9fc2df", 0.14));
    gr.addColorStop(1, rgba("#4d779c", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.moveTo(GX - R, 398);
    gg.bezierCurveTo(140, 380, 186, 392, 230, 398);
    gg.bezierCurveTo(282, 406, 320, 380, GX + R, 376);
    gg.lineTo(GX + R, 400);
    gg.bezierCurveTo(300, 412, 200, 420, GX - R, 416);
    gg.closePath();
    gg.fill();
  }, 0.9, "screen");

  // tiny footprints along the path
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const x = lerp(213, 273, t) + (i % 2 ? 5 : -5) * (0.5 + t * 0.4);
    const y = lerp(356, 414, t);
    g.fillStyle = rgba("#254566", 0.5);
    g.beginPath();
    g.ellipse(x, y, 1.8 + t * 2.4, 0.8 + t * 0.8, 0.3, 0, TAU);
    g.fill();
  }
  snowGlints(g, rng, { x0: 106, x1: 366, y0: 360, y1: 410, count: 42, alpha: 0.8, hex: "#fff8e8" });

  // ---- snow whirling inside the globe
  const sw = prng(0x9008);
  for (let i = 0; i < 95; i++) {
    const x = rr(sw, GX - R + 6, GX + R - 6), y = rr(sw, GY - R + 12, GY + R - 34);
    const r = 0.5 + Math.pow(sw(), 2.4) * 2.1;
    g.fillStyle = rgba(sw() < 0.25 ? "#fff1d5" : "#f5fbff", rr(sw, 0.34, 0.94));
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }
  // a few veils of drifting powder
  for (const [x, y, rx0, ry0, a, rot] of [[176, 300, 58, 13, 0.1, -0.35], [272, 334, 46, 11, 0.08, -0.2], [218, 390, 64, 10, 0.1, 0.08]]) {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.scale(1, ry0 / rx0);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx0);
    gr.addColorStop(0, rgba("#f4fbff", a));
    gr.addColorStop(1, rgba("#f4fbff", 0));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, rx0, 0, TAU);
    g.fill();
    g.restore();
  }

  // ---- the glass itself: shading, reflected window, sheen & rim
  g.fillStyle = rgrad(g, 196, 220, 30, R * 1.27, [[0, rgba("#05142c", 0)], [0.6, rgba("#05142c", 0.04)], [0.85, rgba("#04132a", 0.26)], [1, rgba("#031026", 0.62)]]);
  g.fillRect(GX - R, GY - R, R * 2, R * 2);
  // interior rim light, top-left
  g.strokeStyle = lgrad(g, GX - R, GY - R, GX + R, GY + R, [[0, rgba("#e6f4ff", 0.62)], [0.42, rgba("#add3ee", 0.1)], [1, rgba("#94bad9", 0.02)]]);
  g.lineWidth = 6.5;
  g.beginPath();
  g.arc(GX, GY, R - 5.5, 0, TAU);
  g.stroke();
  // the window, mirrored on the curve of the glass
  g.save();
  g.translate(GX - 66, GY - 88);
  g.rotate(-0.36);
  g.fillStyle = lgrad(g, -24, 0, 26, 0, [[0, rgba("#f0f9ff", 0.4)], [0.55, rgba("#cae6fc", 0.17)], [1, rgba("#cae6fc", 0.03)]]);
  rrPath(g, -25, -36, 50, 72, 11);
  g.fill();
  g.fillStyle = rgba("#f4fbff", 0.22);
  rrPath(g, 33, -25, 11, 50, 5);
  g.fill();
  g.fillStyle = rgba("#0a1c35", 0.5);
  g.fillRect(-25, -4.5, 50, 4.5);
  g.fillRect(-3.5, -36, 4, 72);
  g.restore();
  // small hot spot
  g.fillStyle = rgba("#ffffff", 0.6);
  g.beginPath();
  g.ellipse(GX - 76, GY - 66, 9.5, 4.4, -0.66, 0, TAU);
  g.fill();
  // lower-right reflected sweep
  g.strokeStyle = lgrad(g, GX, GY + 40, GX + 130, GY + 80, [[0, rgba("#cfe9ff", 0)], [0.5, rgba("#cfe9ff", 0.3)], [1, rgba("#cfe9ff", 0)]]);
  g.lineWidth = 8;
  g.beginPath();
  g.arc(GX, GY, R - 17, 0.42, 1.36);
  g.stroke();
  g.strokeStyle = rgba("#e8f5ff", 0.26);
  g.lineWidth = 2.4;
  g.beginPath();
  g.arc(GX, GY, R - 24, 0.55, 1.0);
  g.stroke();
  // sparkles on the glass
  sparkle(g, GX - 94, GY + 34, 8, "#e9f6ff", 0.6);
  sparkle(g, GX + 82, GY - 86, 6.5, "#e9f6ff", 0.5);
  g.restore(); // end of circular clip

  // crisp rim
  g.strokeStyle = rgba("#d9edfc", 0.42);
  g.lineWidth = 2.2;
  g.beginPath();
  g.arc(GX, GY, R - 1, 0, TAU);
  g.stroke();
  g.strokeStyle = rgba("#06142b", 0.45);
  g.lineWidth = 3;
  g.beginPath();
  g.arc(GX, GY, R + 2.2, 0, TAU);
  g.stroke();

  // ---------- turned walnut base with brass collars
  const basePath = () => {
    g.beginPath();
    g.moveTo(150, 402);
    g.bezierCurveTo(152, 422, 166, 430, 168, 444);
    g.bezierCurveTo(170, 456, 128, 466, 122, 490);
    g.bezierCurveTo(118, 502, 112, 508, 108, 518);
    g.bezierCurveTo(104, 534, 364, 534, 360, 518);
    g.bezierCurveTo(356, 508, 350, 502, 346, 490);
    g.bezierCurveTo(340, 466, 300, 456, 302, 444);
    g.bezierCurveTo(304, 430, 318, 422, 320, 402);
    g.closePath();
  };
  basePath();
  g.fillStyle = lgrad(g, 108, 0, 360, 0, [[0, "#5b3827"], [0.2, "#a56c43"], [0.4, "#78492f"], [0.64, "#3c2628"], [0.84, "#211922"], [1, "#100e19"]]);
  g.fill();
  g.save();
  basePath();
  g.clip();
  // turned-groove rings following the curve
  for (const [cy, rx0, ry0, dark] of [[438, 67, 11, 0.42], [458, 82, 14, 0.38], [480, 101, 17, 0.36], [492, 110, 19, 0.3]]) {
    g.strokeStyle = rgba("#180d12", dark);
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(235, cy, rx0, ry0, 0, 0.06, Math.PI - 0.06);
    g.stroke();
    g.strokeStyle = rgba("#ffd29a", 0.3);
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(235, cy + 3.2, rx0, ry0, 0, 0.08, Math.PI - 0.08);
    g.stroke();
  }
  // warm fire glint, cool glass light
  g.fillStyle = lgrad(g, 0, 430, 0, 532, [[0, rgba("#07111f", 0.15)], [1, rgba("#07111f", 0.46)]]);
  g.fillRect(100, 420, 270, 118);
  g.fillStyle = rgrad(g, 152, 466, 4, 72, [[0, rgba("#ffd495", 0.34)], [1, rgba("#ffd495", 0)]]);
  g.fillRect(106, 420, 110, 114);
  g.fillStyle = rgrad(g, 336, 478, 2, 66, [[0, rgba("#7baed9", 0.26)], [1, rgba("#7baed9", 0)]]);
  g.fillRect(272, 420, 90, 114);
  // a ring of little brass beads
  for (let i = 0; i < 17; i++) {
    const a = 0.16 + (i / 16) * (Math.PI - 0.32);
    const bx = 235 + Math.cos(a) * 96, by = 478 + Math.sin(a) * 16.5;
    g.fillStyle = rgrad(g, bx - 1.2, by - 1.2, 0.2, 3.4, [[0, "#ffe4a8"], [0.5, "#c3914d"], [1, "#6d4a2a"]]);
    g.beginPath();
    g.arc(bx, by, 2.7, 0, TAU);
    g.fill();
  }
  // brass band at the foot
  g.strokeStyle = lgrad(g, 108, 0, 360, 0, [[0, "#75522c"], [0.2, "#f0c679"], [0.45, "#c19049"], [0.7, "#7c572f"], [0.9, "#46302a"], [1, "#2a1b21"]]);
  g.lineWidth = 13;
  g.beginPath();
  g.ellipse(234, 508, 113, 20, 0, 0.06, Math.PI - 0.06);
  g.stroke();
  g.strokeStyle = rgba("#fff2c9", 0.6);
  g.lineWidth = 1.8;
  g.beginPath();
  g.ellipse(233, 506, 113, 19.4, 0, 0.08, Math.PI * 0.55);
  g.stroke();
  g.strokeStyle = rgba("#2c1c19", 0.5);
  g.lineWidth = 1.8;
  g.beginPath();
  g.ellipse(234, 514, 117, 20.5, 0, 0.05, Math.PI - 0.05);
  g.stroke();
  g.restore();
  g.strokeStyle = rgba("#170d12", 0.62);
  g.lineWidth = 1.7;
  basePath();
  g.stroke();

  // front collar hugging the base of the glass
  g.save();
  g.lineCap = "round";
  g.strokeStyle = rgba("#1c1218", 0.62);
  g.lineWidth = 15;
  g.beginPath();
  g.ellipse(234, 409, 88, 20, 0, 0.04, Math.PI - 0.04);
  g.stroke();
  g.strokeStyle = lgrad(g, 146, 0, 322, 0, [[0, "#6f4d2b"], [0.24, "#efc279"], [0.48, "#c19048"], [0.72, "#77512e"], [1, "#37272a"]]);
  g.lineWidth = 11.5;
  g.beginPath();
  g.ellipse(234, 407, 88, 20, 0, 0.04, Math.PI - 0.04);
  g.stroke();
  g.strokeStyle = rgba("#fff1c5", 0.58);
  g.lineWidth = 2;
  g.beginPath();
  g.ellipse(232, 405, 88, 19.4, 0, 0.1, Math.PI * 0.52);
  g.stroke();
  g.restore();

  // a berry ribbon tied around the neck, with a small bow
  g.save();
  g.lineCap = "round";
  g.strokeStyle = rgba("#300b18", 0.55);
  g.lineWidth = 12;
  g.beginPath();
  g.ellipse(234, 441, 70, 13, 0, 0.07, Math.PI - 0.07);
  g.stroke();
  g.strokeStyle = lgrad(g, 164, 0, 304, 0, [[0, "#70152c"], [0.25, "#c23a53"], [0.5, "#ee7c80"], [0.75, "#a92b46"], [1, "#591127"]]);
  g.lineWidth = 9;
  g.beginPath();
  g.ellipse(234, 440, 70, 13, 0, 0.07, Math.PI - 0.07);
  g.stroke();
  g.strokeStyle = rgba("#ffd1c5", 0.4);
  g.lineWidth = 1.6;
  g.beginPath();
  g.ellipse(234, 438, 69, 12, 0, 0.12, Math.PI * 0.5);
  g.stroke();
  // bow, left of centre
  g.translate(196, 452);
  g.fillStyle = rgba("#1a0b12", 0.42);
  g.beginPath();
  g.ellipse(4, 16, 36, 12, 0.05, 0, TAU);
  g.fill();
  const bloop = (s) => {
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(s * 22, -28, s * 52, -22, s * 44, -4);
    g.bezierCurveTo(s * 38, 12, s * 14, 10, 0, 4);
    g.closePath();
    g.fillStyle = lgrad(g, 0, -22, s * 46, 10, [[0, "#b23650"], [0.35, "#ee777e"], [0.65, "#d1445b"], [1, "#841b34"]]);
    g.fill();
    g.strokeStyle = rgba("#4c0e22", 0.6);
    g.lineWidth = 1.5;
    g.stroke();
    g.strokeStyle = rgba("#ffd2c5", 0.55);
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(s * 8, -4);
    g.bezierCurveTo(s * 20, -18, s * 34, -16, s * 36, -5);
    g.stroke();
  };
  // tails
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(0, 4);
    g.bezierCurveTo(s * 8, 20, s * 18, 30, s * 22, 46);
    g.lineTo(s * 12, 42);
    g.lineTo(s * 8, 52);
    g.bezierCurveTo(s * 4, 34, -s * 2, 22, -s * 4, 5);
    g.closePath();
    g.fillStyle = lgrad(g, 0, 4, s * 20, 48, [[0, "#b0344d"], [1, "#67142c"]]);
    g.fill();
  }
  bloop(-1);
  bloop(1);
  g.fillStyle = lgrad(g, -9, -8, 9, 10, [[0, "#ff9997"], [0.4, "#d74d62"], [1, "#7d1a32"]]);
  rrPath(g, -9, -8, 18, 17, 6);
  g.fill();
  g.strokeStyle = rgba("#4c0e22", 0.6);
  g.lineWidth = 1.5;
  g.stroke();
  g.restore();

  // light thrown by the candle & the cold kiss of the glass
  glow(g, 62, 390, 220, "#ffb766", 0.14, "screen", 0.9);
  layerBlit(g, 4, (gg) => {
    const mr = prng(0x9009);
    for (let i = 0; i < 36; i++) {
      gg.fillStyle = rgba(mr() < 0.5 ? "#ffd28c" : "#c7e4fa", rr(mr, 0.14, 0.44));
      gg.beginPath();
      gg.arc(rr(mr, 20, 460), rr(mr, 50, 470), rr(mr, 0.8, 2.2), 0, TAU);
      gg.fill();
    }
  }, 0.85, "screen");

  // ---------- foreground: folded berry knit & a little evergreen
  g.save();
  const cloth = () => {
    g.beginPath();
    g.moveTo(-10, 652);
    g.lineTo(-10, 574);
    g.bezierCurveTo(36, 548, 104, 552, 146, 574);
    g.bezierCurveTo(170, 588, 188, 616, 196, 652);
    g.closePath();
  };
  cloth();
  g.fillStyle = lgrad(g, 0, 548, 130, 650, [[0, "#b84558"], [0.32, "#8f243d"], [0.7, "#5c152c"], [1, "#380c1e"]]);
  g.fill();
  g.save();
  cloth();
  g.clip();
  g.fillStyle = lgrad(g, -10, 550, 170, 620, [[0, rgba("#ffbf93", 0.34)], [0.5, rgba("#ff8a7a", 0.1)], [1, rgba("#ff8a7a", 0)]]);
  g.fillRect(-10, 540, 220, 120);
  for (let row = 0; row < 10; row++) {
    const by = 554 + row * 11;
    for (let x = -12 + (row % 2) * 5; x < 210; x += 11) {
      const yy = by + x * 0.085 + Math.sin(x * 0.035 + row) * 2;
      g.strokeStyle = rgba("#ffcfc4", 0.2);
      g.lineWidth = 1.6;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x - 3.6, yy - 4);
      g.lineTo(x, yy + 3.4);
      g.lineTo(x + 3.6, yy - 4);
      g.stroke();
      g.strokeStyle = rgba("#2b0817", 0.34);
      g.lineWidth = 1.1;
      g.beginPath();
      g.moveTo(x - 4.6, yy - 2.6);
      g.lineTo(x - 0.9, yy + 4.4);
      g.stroke();
    }
  }
  g.strokeStyle = rgba("#ffe2c4", 0.86);
  g.lineWidth = 9;
  g.lineCap = "butt";
  g.beginPath();
  g.moveTo(-12, 612);
  g.quadraticCurveTo(76, 620, 212, 642);
  g.stroke();
  for (let x = -2; x < 200; x += 20) {
    const yy = 612 + x * 0.083 + 4;
    g.save();
    g.translate(x, yy);
    g.rotate(0.08);
    g.fillStyle = rgba("#9b2841", 0.82);
    g.beginPath();
    g.moveTo(0, -3.8);
    g.lineTo(4, 0);
    g.lineTo(0, 3.8);
    g.lineTo(-4, 0);
    g.closePath();
    g.fill();
    g.restore();
  }
  g.restore();
  g.strokeStyle = rgba("#ffc0ad", 0.46);
  g.lineWidth = 3.2;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-8, 577);
  g.bezierCurveTo(34, 552, 102, 555, 144, 576);
  g.stroke();
  g.restore();

  layerBlit(g, 1.2, (gg) => {
    bough(gg, rng, 502, 638, 3.55, 138, { tones: ["#02101a", "#051a28", "#0d2c3d", "#35627e"], snow: 0.62, snowCol: "#eaf4ff", needleScale: 0.125, width: 1.35, alpha: 0.97, twigs: 1.1 });
    bough(gg, rng, 490, 656, 2.98, 86, { tones: ["#02101a", "#051a28", "#0d2c3d", "#35627e"], snow: 0.46, snowCol: "#e4f1fd", needleScale: 0.12, width: 1.15, alpha: 0.94 });
  }, 0.98);
  holly(g, rng, 400, 642, 88, -0.84, { snow: 0.55 });

  // specks of snow glitter on the table, bokeh motes in the air
  snowGlints(g, rng, { x0: 16, x1: 460, y0: 540, y1: 634, count: 30, alpha: 0.5 });
  // glassy caustic under the globe
  layerBlit(g, 4, (gg) => {
    gg.save();
    gg.translate(236, 538);
    gg.scale(1, 0.22);
    const cg = gg.createRadialGradient(0, 0, 20, 0, 0, 150);
    cg.addColorStop(0, rgba("#9ec9ed", 0.3));
    cg.addColorStop(0.5, rgba("#a3c7e7", 0.12));
    cg.addColorStop(1, rgba("#a3c7e7", 0));
    gg.fillStyle = cg;
    gg.beginPath();
    gg.arc(0, 0, 150, 0, TAU);
    gg.fill();
    gg.restore();
  }, 0.9, "screen");
  bokehFlakes(g, rng, { count: 8, x0: 0, y0: 0, x1: w, y1: h, rMin: 4, rMax: 10, alpha: 0.22, tint: "#eef0ea" });

  paperTooth(g, rng, { alpha: 0.07, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.72, grain: 0.037, tint: [1.018, 1.0, 0.988], cy: 0.5, bloom: 0.055 });
}

/* ====================================================================== *
 *  10 · 极光落满山谷 — an aurora curtain, a frozen river, one lit window.
 * ====================================================================== */
function auroraRibbon(ctx, rng, o = {}) {
  const {
    x0 = -20, x1 = 660, baseY = 210, amp = 26, freq = 0.018, phase = 0, thick = 140, amp2 = 0.36,
    cols = ["#62e8b8", "#62dfd0", "#6bcdf1", "#8db4ff", "#a8a7ff"], alpha = 0.6, step = 1.8,
  } = o;
  const bump = (x) => baseY + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 2.3 + phase * 2.1 + 1.0) * amp * amp2;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let x = x0; x <= x1; x += step) {
    const t = clamp((x - x0) / (x1 - x0));
    const win = Math.pow(Math.sin(Math.PI * t), 0.55);
    const yb = bump(x);
    const fold = 0.55 + 0.45 * Math.sin(x * freq * 3.4 + phase * 1.6 + 0.5);
    const ray = Math.pow(0.5 + 0.5 * Math.sin(x * 0.17 + phase * 1.3) * Math.sin(x * 0.043 + phase), 1.5);
    const L = thick * (0.52 + 0.48 * fold) * (0.72 + 0.4 * rng()) * win * (0.7 + 0.5 * ray) + 4;
    const a = alpha * win * (0.3 + 0.55 * ray + 0.2 * rng());
    if (a <= 0.012) continue;
    const cTop = cols[cols.length - 1];
    const cMid = cols[Math.min(cols.length - 1, 1 + Math.floor(t * (cols.length - 2) + rng() * 0.8))];
    const cBot = cols[0];
    const gr = ctx.createLinearGradient(x, yb - L, x, yb + 5);
    gr.addColorStop(0, rgba(cTop, 0));
    gr.addColorStop(0.22, rgba(cTop, a * 0.36));
    gr.addColorStop(0.56, rgba(cMid, a * 0.72));
    gr.addColorStop(0.86, rgba(cBot, a * 0.98));
    gr.addColorStop(1, rgba(cBot, a * 0.22));
    ctx.fillStyle = gr;
    ctx.fillRect(x - step * 0.5, yb - L, step * 1.55, L + 6);
  }
  // the lower hem of the curtain, bright as a blade of light
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [lw, al] of [[11, 0.1], [4.5, 0.17], [1.6, 0.22]]) {
    ctx.strokeStyle = rgba(cols[0], Math.min(0.95, alpha * al * 1.9));
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 4) {
      const yy = bump(x);
      x === x0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function sceneAurora(g, w, h, rng) {
  // ---------- sky with wheeling aurora curtains
  const sky = layer(w, 338);
  const sg = sky.g;
  sg.fillStyle = lgrad(sg, 0, 0, 0, 338, [[0, "#020712"], [0.3, "#06142b"], [0.58, "#0d2745"], [0.84, "#1e4160"], [1, "#456b8d"]]);
  sg.fillRect(0, 0, w, 338);
  glow(sg, 320, 330, 330, "#3d7092", 0.3, "screen", 0.34);
  starfield(sg, prng(0xa001), { x0: 0, y0: 0, x1: w, y1: 286, count: 250, big: 12, alpha: 0.92, maxR: 1.65 });
  // faint milky way sweeping behind the lights
  layerBlit(sg, 12, (gg) => {
    gg.save();
    gg.translate(168, 166);
    gg.rotate(-0.56);
    gg.scale(1, 0.3);
    const gr = gg.createRadialGradient(0, 0, 0, 0, 0, 240);
    gr.addColorStop(0, rgba("#5f88b8", 0.22));
    gr.addColorStop(0.6, rgba("#5f88b8", 0.08));
    gr.addColorStop(1, rgba("#5f88b8", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.arc(0, 0, 240, 0, TAU);
    gg.fill();
    gg.restore();
  }, 0.9, "screen");

  const au = layer(w, 338);
  const ag = au.g;
  auroraRibbon(ag, prng(0xa011), {
    x0: -20, x1: 660, baseY: 232, amp: 22, freq: 0.0155, phase: 0.4, thick: 134, amp2: 0.4,
    cols: ["#4dd3c2", "#5fcde0", "#6eb3e6", "#8ba5e0"], alpha: 0.44, step: 2.6,
  });
  auroraRibbon(ag, prng(0xa012), {
    x0: -20, x1: 660, baseY: 206, amp: 30, freq: 0.018, phase: 1.3, thick: 170, amp2: 0.36,
    cols: ["#62e8b8", "#62dfd0", "#6bcdf1", "#8db4ff", "#a8a7ff"], alpha: 0.62, step: 1.8,
  });
  auroraRibbon(ag, prng(0xa013), {
    x0: 120, x1: 620, baseY: 154, amp: 20, freq: 0.026, phase: 2.4, thick: 96, amp2: 0.3,
    cols: ["#80dcc6", "#7fd0f2", "#9db4ff", "#c1a6ff"], alpha: 0.44, step: 2.0,
  });
  // crown rays rising out of the main curtain
  layerBlit(ag, 5, (gg) => {
    gg.save();
    gg.globalCompositeOperation = "lighter";
    const rb = prng(0xa014);
    for (let i = 0; i < 10; i++) {
      const x = rr(rb, 60, 590), wd = rr(rb, 10, 28), hh = rr(rb, 110, 210);
      const gr = gg.createLinearGradient(x, 210, x, 210 - hh);
      gr.addColorStop(0, rgba(i % 3 === 0 ? "#9fc4ff" : "#75e8cf", 0.22));
      gr.addColorStop(0.5, rgba(i % 3 === 0 ? "#9fc4ff" : "#75e8cf", 0.08));
      gr.addColorStop(1, rgba("#9fc4ff", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.moveTo(x - wd * 0.4, 230);
      gg.quadraticCurveTo(x - wd * 0.2, 170, x - wd * 0.1, 230 - hh);
      gg.quadraticCurveTo(x + wd * 0.3, 170, x + wd, 230);
      gg.closePath();
      gg.fill();
    }
    gg.restore();
  });
  // bloom, then the crisp rays on top of it
  layerBlit(sg, 9, (gg) => {
    gg.drawImage(au.c, 0, 0);
  }, 0.95, "screen");
  sg.save();
  sg.globalCompositeOperation = "lighter";
  sg.globalAlpha = 0.8;
  sg.drawImage(au.c, 0, 0);
  sg.restore();
  // the lights pooling on the horizon sky
  layerBlit(sg, 11, (gg) => {
    const gr = gg.createLinearGradient(0, 246, 0, 338);
    gr.addColorStop(0, rgba("#58c9c8", 0));
    gr.addColorStop(0.66, rgba("#4faebf", 0.22));
    gr.addColorStop(1, rgba("#7ab0cc", 0.36));
    gg.fillStyle = gr;
    gg.fillRect(0, 246, w, 92);
  }, 0.9, "screen");
  g.drawImage(sky.c, 0, 0);

  // ---------- far mountain wall
  mountainRange(g, prng(0xa021), {
    x0: -10, x1: 650, baseY: 310, height: 94, peaks: 5, jag: 0.55, bottomPad: 90,
    top: "#294b6d", bottom: "#132c47", snowCol: "#bcdcf3", snow: 0.44, lightSide: -1,
  });
  g.fillStyle = lgrad(g, 0, 260, 0, 334, [[0, rgba("#568b9e", 0)], [0.55, rgba("#4c7c9b", 0.2)], [1, rgba("#6e98b4", 0.44)]]);
  g.fillRect(0, 260, w, 74);

  // ---------- the valley floor
  g.fillStyle = lgrad(g, 0, 304, 0, h, [[0, "#7c9fbe"], [0.12, "#587d9e"], [0.3, "#3c6183"], [0.55, "#254869"], [0.8, "#122f4c"], [1, "#0a2038"]]);
  g.beginPath();
  g.moveTo(0, 314);
  g.bezierCurveTo(120, 302, 240, 320, 330, 310);
  g.bezierCurveTo(430, 300, 540, 318, 640, 308);
  g.lineTo(640, h);
  g.lineTo(0, h);
  g.closePath();
  g.fill();

  // near shoulders of the valley
  mountainRange(g, prng(0xa022), {
    x0: -30, x1: 286, baseY: 356, height: 114, peaks: 2, jag: 0.5, bottomPad: 130,
    top: "#1d3e5d", bottom: "#0b2036", snowCol: "#a9d1ed", snow: 0.38, lightSide: 1,
  });
  mountainRange(g, prng(0xa023), {
    x0: 392, x1: 670, baseY: 360, height: 122, peaks: 2, jag: 0.5, bottomPad: 130,
    top: "#1e4161", bottom: "#0b2138", snowCol: "#acd3ec", snow: 0.4, lightSide: -1,
  });
  // the aurora's green breath washing over the snow shoulders
  layerBlit(g, 9, (gg) => {
    const gr = gg.createLinearGradient(0, 250, 0, 420);
    gr.addColorStop(0, rgba("#58d9c7", 0.16));
    gr.addColorStop(0.6, rgba("#58d9c7", 0.07));
    gr.addColorStop(1, rgba("#58d9c7", 0));
    gg.fillStyle = gr;
    gg.fillRect(0, 250, w, 170);
  }, 0.9, "screen");
  // rolling drifts across the valley floor
  layerBlit(g, 0, (gg) => {
    const rd = prng(0xa024);
    for (let i = 0; i < 10; i++) {
      const x = rr(rd, 60, 600), y = rr(rd, 340, 432), rx = rr(rd, 52, 140), ry = rr(rd, 8, 19);
      const gr = gg.createLinearGradient(0, y - ry, 0, y + ry);
      gr.addColorStop(0, rgba("#9bc0dc", rr(rd, 0.14, 0.28)));
      gr.addColorStop(0.55, rgba("#315679", 0.22));
      gr.addColorStop(1, rgba("#102b47", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, rr(rd, -0.08, 0.08), 0, TAU);
      gg.fill();
    }
  });

  // ---------- mid-valley spruces
  for (const [x, gy, hh, rim] of [[126, 398, 64, 1], [158, 386, 46, 1], [190, 396, 58, 1], [226, 376, 38, 1],
    [414, 380, 36, -1], [444, 392, 50, -1], [480, 386, 44, -1], [510, 398, 66, -1], [546, 388, 48, -1]]) {
    drawPine(g, x, gy, hh, rng, {
      dark: "#051a27", mid: "#0e2d3e", lit: "#3f7e85", snowCol: "#e5f4fb", snow: 0.86, rimSide: rim, needles: 0.6,
    });
  }

  // ---------- the frozen river catching the whole sky
  const rpts = [[327, 336, 3], [312, 351, 6], [322, 367, 11], [302, 385, 16], [308, 403, 22], [336, 423, 30], [380, 443, 40], [436, 463, 52], [500, 480, 64], [552, 494, 74]];
  const cr = (p0, p1, p2, p3, t) => {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  };
  const riverSamples = [];
  for (let i = 0; i < rpts.length - 1; i++) {
    const p0 = rpts[Math.max(0, i - 1)], p1 = rpts[i], p2 = rpts[i + 1], p3 = rpts[Math.min(rpts.length - 1, i + 2)];
    for (let k = 0; k < 5; k++) {
      const t = k / 5;
      riverSamples.push([cr(p0[0], p1[0], p2[0], p3[0], t), cr(p0[1], p1[1], p2[1], p3[1], t), cr(p0[2], p1[2], p2[2], p3[2], t)]);
    }
  }
  riverSamples.push(rpts[rpts.length - 1]);
  const riverPath = () => {
    g.beginPath();
    riverSamples.forEach(([x, y, wd], i) => (i ? g.lineTo(x - wd, y) : g.moveTo(x - wd, y)));
    for (let i = riverSamples.length - 1; i >= 0; i--) {
      const [x, y, wd] = riverSamples[i];
      g.lineTo(x + wd, y);
    }
    g.closePath();
  };
  riverPath();
  g.fillStyle = lgrad(g, 0, 336, 0, 492, [[0, "#7ca6c7"], [0.16, "#426e90"], [0.4, "#214b6c"], [0.7, "#11314e"], [1, "#081e35"]]);
  g.fill();
  g.save();
  riverPath();
  g.clip();
  // mirrored aurora
  layerBlit(g, 3, (gg) => {
    gg.save();
    gg.globalCompositeOperation = "lighter";
    const ar = prng(0xa031);
    for (let i = 0; i < 24; i++) {
      const y = rr(ar, 344, 466), x = rr(ar, 258, 524), rx = rr(ar, 24, 86), ry = rr(ar, 2, 5.6);
      gg.fillStyle = rgba(pick(ar, ["#5fe0c7", "#6bcfe9", "#88b8f4", "#a3b4ff"]), rr(ar, 0.12, 0.34));
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, rr(ar, -0.1, 0.1), 0, TAU);
      gg.fill();
    }
    gg.restore();
  }, 0.95, "screen");
  // amber reflection from the cottage window
  layerBlit(g, 2.4, (gg) => {
    for (let i = 0; i < 8; i++) {
      gg.fillStyle = rgba("#ffce80", 0.48 - i * 0.048);
      gg.beginPath();
      gg.ellipse(333 + Math.sin(i * 1.4) * 3, 360 + i * 5, 4.3 - i * 0.34, 1.3, 0, 0, TAU);
      gg.fill();
    }
  }, 0.9, "screen");
  // thin ice & snow floes
  layerBlit(g, 2.2, (gg) => {
    const ai = prng(0xa032);
    for (let i = 0; i < 14; i++) {
      const y = rr(ai, 362, 470), x = rr(ai, 272, 500), rx = rr(ai, 10, 32) * (0.5 + (y - 340) / 200), ry = rr(ai, 1.6, 4.4);
      gg.fillStyle = rgba(ai() < 0.65 ? "#b4d8ef" : "#e2f3fe", rr(ai, 0.2, 0.46));
      gg.beginPath();
      gg.ellipse(x, y, rx, ry, rr(ai, -0.12, 0.12), 0, TAU);
      gg.fill();
    }
  }, 0.9, "screen");
  g.restore();
  // bright snow-lined banks
  g.save();
  g.lineCap = "round";
  for (const s of [-1, 1]) {
    g.strokeStyle = rgba("#cfe8f8", 0.28);
    g.lineWidth = 2;
    g.beginPath();
    riverSamples.forEach(([x, y, wd], i) => (i ? g.lineTo(x + s * wd, y) : g.moveTo(x + s * wd, y)));
    g.stroke();
  }
  g.restore();
  snowGlints(g, rng, { x0: 180, x1: 520, y0: 352, y1: 456, count: 34, alpha: 0.56, hex: "#d8f1fa" });

  // ---------- the little cottage with one candle-gold window
  g.save();
  g.translate(352, 364);
  // ground shadow / snow collar
  g.fillStyle = rgba("#0a2035", 0.5);
  g.beginPath();
  g.ellipse(15, 2, 27, 5, 0, 0, TAU);
  g.fill();
  g.fillStyle = "#0d2235";
  g.fillRect(0, -19, 34, 20);
  g.fillStyle = "#142e48";
  g.beginPath();
  g.moveTo(-6, -18);
  g.lineTo(17, -34);
  g.lineTo(40, -18);
  g.closePath();
  g.fill();
  // snowy roof
  g.lineCap = "round";
  g.lineJoin = "round";
  g.strokeStyle = rgba("#07182b", 0.55);
  g.lineWidth = 8.5;
  g.beginPath();
  g.moveTo(-5, -17);
  g.lineTo(17, -32);
  g.lineTo(39, -17);
  g.stroke();
  g.strokeStyle = lgrad(g, -5, -32, 39, -17, [[0, "#f2f9ff"], [0.55, "#c7dff2"], [1, "#7fa5c7"]]);
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(-5, -18.6);
  g.lineTo(17, -33.6);
  g.lineTo(39, -18.6);
  g.stroke();
  // a little berry-red door & chimney, snow-capped
  g.fillStyle = C.berry1;
  g.fillRect(15, -13, 7, 13);
  g.fillStyle = "#73322d";
  g.fillRect(26, -40, 6, 12);
  g.fillStyle = "#eef7ff";
  g.beginPath();
  g.ellipse(29, -40.5, 5, 2.2, 0, 0, TAU);
  g.fill();
  // berries in the eave
  berry(g, 4, -12, 1.9);
  berry(g, 30, -12, 1.7);
  g.restore();
  layerBlit(g, 5, (gg) => {
    const hg = gg.createRadialGradient(361, 356, 1, 361, 356, 40);
    hg.addColorStop(0, rgba("#ffd48c", 0.72));
    hg.addColorStop(0.35, rgba("#ffc06f", 0.3));
    hg.addColorStop(1, rgba("#ffc06f", 0));
    gg.fillStyle = hg;
    gg.beginPath();
    gg.arc(361, 356, 40, 0, TAU);
    gg.fill();
  }, 0.95, "screen");
  litWindow(g, 356, 353, 6.2, 6, { cols: 1, rows: 1, frameW: 1.2, core: "#fff4cc", mid: "#ffd17f", edge: "#e59a4a" });
  glow(g, 360, 358, 30, "#ffbe6c", 0.4, "screen", 0.75);
  // thin thread of smoke
  layerBlit(g, 3.6, (gg) => {
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const x = 382 - t * 22 + Math.sin(t * 6.5) * 4, y = 322 - t * 48;
      const gr = gg.createRadialGradient(x, y, 0, x, y, 3 + t * 8);
      gr.addColorStop(0, rgba("#b5c8db", 0.32 * (1 - t * 0.7)));
      gr.addColorStop(1, rgba("#b5c8db", 0));
      gg.fillStyle = gr;
      gg.beginPath();
      gg.arc(x, y, 3 + t * 8, 0, TAU);
      gg.fill();
    }
  }, 0.9, "screen");

  // ---------- foreground snowbanks & tall snowy spruces
  g.fillStyle = lgrad(g, 0, 438, 0, h, [[0, "#234667"], [0.3, "#173653"], [0.68, "#0d2741"], [1, "#081c34"]]);
  g.beginPath();
  g.moveTo(0, 452);
  g.bezierCurveTo(80, 432, 150, 444, 226, 452);
  g.bezierCurveTo(292, 460, 344, 472, 420, 468);
  g.bezierCurveTo(502, 464, 560, 446, 640, 440);
  g.lineTo(640, h + 12);
  g.lineTo(0, h + 12);
  g.closePath();
  g.fill();
  layerBlit(g, 2.2, (gg) => {
    const gr = gg.createLinearGradient(0, 432, 0, 482);
    gr.addColorStop(0, rgba("#c0deef", 0.4));
    gr.addColorStop(0.3, rgba("#7ca6c4", 0.18));
    gr.addColorStop(1, rgba("#335c7d", 0));
    gg.fillStyle = gr;
    gg.beginPath();
    gg.moveTo(0, 452);
    gg.bezierCurveTo(80, 432, 150, 444, 226, 452);
    gg.bezierCurveTo(292, 460, 344, 472, 420, 468);
    gg.bezierCurveTo(502, 464, 560, 446, 640, 440);
    gg.lineTo(640, 474);
    gg.bezierCurveTo(530, 488, 432, 490, 350, 486);
    gg.bezierCurveTo(220, 482, 112, 490, 0, 486);
    gg.closePath();
    gg.fill();
  }, 0.9, "screen");
  snowGlints(g, rng, { x0: 10, x1: 630, y0: 446, y1: 474, count: 36, alpha: 0.6, hex: "#d7f1f7" });

  // flanking pines, rim-lit by the aurora
  drawPine(g, 32, 492, 214, rng, { dark: "#031521", mid: "#092434", lit: "#3d7c83", snowCol: "#e3f4fb", snow: 0.93, rimSide: 1, needles: 0.9 });
  drawPine(g, 84, 476, 130, rng, { dark: "#041725", mid: "#0b2738", lit: "#3d7c83", snowCol: "#e3f4fb", snow: 0.9, rimSide: 1, needles: 0.75 });
  drawPine(g, 610, 498, 236, rng, { dark: "#031521", mid: "#092434", lit: "#3d7c83", snowCol: "#e3f4fb", snow: 0.93, rimSide: -1, needles: 0.9 });
  drawPine(g, 556, 480, 138, rng, { dark: "#041725", mid: "#0b2738", lit: "#3d7c83", snowCol: "#e3f4fb", snow: 0.9, rimSide: -1, needles: 0.75 });

  // nearest boughs, out of focus
  layerBlit(g, 1.5, (gg) => {
    const dark = ["#020e19", "#051826", "#0b283b", "#2f6674"];
    bough(gg, rng, -12, 486, -0.2, 138, { tones: dark, snow: 0.64, snowCol: "#e7f5fc", needleScale: 0.125, width: 1.35, alpha: 0.97 });
    bough(gg, rng, -14, 514, 0.34, 92, { tones: dark, snow: 0.5, snowCol: "#ddeffb", needleScale: 0.12, width: 1.15, alpha: 0.93 });
    bough(gg, rng, 654, 492, 3.34, 122, { tones: dark, snow: 0.58, snowCol: "#e7f5fc", needleScale: 0.125, width: 1.25, alpha: 0.96 });
  }, 0.97);
  holly(g, rng, 440, 486, 66, -0.4, { snow: 0.45 });

  // ---------- a few drifting crystals & stars in the air
  snowfall(g, rng, { count: 46, x0: 0, y0: 20, x1: w, y1: 470, rMin: 0.3, rMax: 1.15, alpha: 0.5, tint: "#e4f7fa" });
  snowfall(g, rng, { count: 14, x0: 80, x1: 560, y0: 60, rMin: 0.6, rMax: 1.6, y1: 470, alpha: 0.56, tint: "#d8f5ee", wind: 0.6 });
  bokehFlakes(g, rng, { count: 6, x0: 0, y0: 40, x1: w, y1: 460, rMin: 4, rMax: 9, alpha: 0.22, tint: "#d9f3ff" });
  // a low breath of aurora-lit mist at the foot of the valley
  mist(g, rng, { x0: 120, x1: 520, y0: 344, y1: 384, count: 6, rxMin: 60, rxMax: 130, ryMin: 6, ryMax: 14, color: "#71b9c0", alpha: 0.16, blur: 8 });

  paperTooth(g, rng, { alpha: 0.06, cell: 2 });
  finish(canvasOf(g), rng, { vignette: 0.68, grain: 0.036, tint: [0.99, 1.01, 1.035], cy: 0.5, bloom: 0.06 });
}

/* ====================================================================== *
 *  Gallery manifest + public API
 * ====================================================================== */
const GALLERY = [
  {
    id: "cabin-light",
    width: 640, height: 480, seed: 0x0c0a1, draw: sceneCabin, paper: true,
    caption: "松间一盏灯",
    date: "2026.12.23",
    alt: "雪夜松林间，一栋木屋的窗户透出暖黄灯光。",
  },
  {
    id: "moon-pines",
    width: 480, height: 640, seed: 0x0c0a2, draw: sceneMoon,
    caption: "松间月色",
    date: "2026.12.21",
    alt: "满月悬在覆雪的松林上空，月光晕开一圈霜蓝光轮。",
  },
  {
    id: "hot-cocoa",
    width: 640, height: 480, seed: 0x0c0a3, draw: sceneCocoa,
    caption: "热可可的夜",
    date: "2026.12.17",
    alt: "炉火旁摆着一杯冒着热气的热可可，杯中浮着棉花糖。",
  },
  {
    id: "first-snow-window",
    width: 640, height: 480, seed: 0x0c0a4, draw: sceneWindow,
    caption: "初雪来敲门",
    date: "2026.12.01",
    alt: "从温暖的屋内透过结霜的窗，看窗外初雪落在街灯上。",
  },
  {
    id: "stockings-hearth",
    width: 640, height: 480, seed: 0x0c0a5, draw: sceneStockings,
    caption: "炉边挂袜时",
    date: "2026.12.19",
    alt: "壁炉上方的松枝花环下，挂着四只颜色各异的针织圣诞袜。",
  },
  {
    id: "lamp-home",
    width: 480, height: 640, seed: 0x0c0a6, draw: sceneLamp,
    caption: "归途有灯",
    date: "2026.12.09",
    alt: "雪地里的铁艺路灯洒下暖黄光晕，照亮落雪的小路、长椅和一只红手套。",
  },
  {
    id: "star-trail-lake",
    width: 640, height: 480, seed: 0x0c0a7, draw: sceneStarLake,
    caption: "星河落在湖心",
    date: "2026.12.14",
    alt: "星轨围绕北极星旋转，倒映在结冰的湖面上，岸边亮着一盏小红灯笼。",
  },
  {
    id: "ribbon-gift",
    width: 480, height: 640, seed: 0x0c0a8, draw: sceneGift,
    caption: "予你一夜星",
    date: "2026.12.05",
    alt: "烛光下，系着莓红丝带与松枝的霜蓝礼物盒静候开启。",
  },
  {
    id: "snow-globe",
    width: 480, height: 640, seed: 0x0c0a9, draw: sceneGlobe,
    caption: "掌心里的雪",
    date: "2026.12.12",
    alt: "掌心的玻璃雪球里，小小的木屋、松树与雪人落着永不融化的雪。",
  },
  {
    id: "aurora-valley",
    width: 640, height: 480, seed: 0x0c0a10, draw: sceneAurora,
    caption: "极光落满山谷",
    date: "2026.12.24",
    alt: "极光如帘幕垂落在雪山与松林之上，谷底小屋亮着一扇暖窗，冰河倒映着微光。",
  },
];

/**
 * The pristine painted masters are kept aside so that calling the function a
 * second time (e.g. when the demo set is rebuilt) only costs ten quick canvas
 * copies. Callers always receive fresh canvases and fresh objects, so they may
 * draw on them, upload them as textures or dispose them freely.
 */
let _masters = null;

function paintGallery() {
  return GALLERY.map((item) => {
    const canvas = makeCanvas(item.width, item.height);
    const g = canvas.getContext("2d", { alpha: false });
    if (!g) throw new Error("Canvas2D is not available in this browser.");
    const rng = prng(item.seed);
    g.save();
    item.draw(g, item.width, item.height, rng);
    g.restore();
    return { canvas, caption: item.caption, date: item.date, alt: item.alt };
  });
}

/**
 * Paint the whole gallery synchronously and return the finished memories.
 * No DOM, network or font loading is awaited: the canvases are complete when
 * the function returns.
 * @returns {{canvas: HTMLCanvasElement, caption: string, date: string, alt: string}[]}
 */
export function createDemoMemories() {
  if (!_masters) _masters = paintGallery();
  return _masters.map((m) => {
    const canvas = makeCanvas(m.canvas.width, m.canvas.height);
    const g = canvas.getContext("2d", { alpha: false });
    if (!g) throw new Error("Canvas2D is not available in this browser.");
    g.drawImage(m.canvas, 0, 0);
    return { canvas, caption: m.caption, date: m.date, alt: m.alt };
  });
}

export default createDemoMemories;
