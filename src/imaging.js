// Image loading, colour analysis, colour ordering and particle matching.

export const sizeVariant = (url, size) =>
  url ? url.replace(/\/(\d+x\d*|originals)\//, '/' + size + '/') : url;

async function fetchBitmap(url, opts) {
  const resp = await fetch(url, { credentials: 'omit' });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const blob = await resp.blob();
  return createImageBitmap(blob, opts);
}

// Full-size image (originals first, then 736px fallback).
export async function loadFull(pin, maxDim) {
  let bmp = null;
  for (const u of [pin.url, pin.fallback, sizeVariant(pin.url, '736x')]) {
    if (!u) continue;
    try { bmp = await fetchBitmap(u); break; } catch (_) { /* try next */ }
  }
  if (!bmp) throw new Error('Could not load image');
  const big = Math.max(bmp.width, bmp.height);
  if (big > maxDim) {
    const s = maxDim / big;
    const r = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * s), resizeHeight: Math.round(bmp.height * s), resizeQuality: 'high' });
    bmp.close();
    bmp = r;
  }
  return bmp;
}

function canvas2d(w, h) {
  const c = new OffscreenCanvas(w, h);
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

// Small, heavily blurred copy for the glowing background.
export function blurredCopy(bmp) {
  const w = 160, h = Math.max(16, Math.round(160 * bmp.height / bmp.width));
  const [c, ctx] = canvas2d(w, h);
  ctx.filter = 'blur(7px) saturate(1.1)';
  ctx.drawImage(bmp, -w * 0.1, -h * 0.1, w * 1.2, h * 1.2);
  return c;
}

export function pixels(bmp, w, h) {
  const [, ctx] = canvas2d(w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

// Mean / standard deviation per RGB channel (used for colour transfer).
export function colourStats(bmp) {
  const d = pixels(bmp, 64, 64);
  const n = d.length / 4;
  const mean = [0, 0, 0], sq = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) { const v = d[i + c] / 255; mean[c] += v; sq[c] += v * v; }
  }
  const std = [0, 0, 0];
  for (let c = 0; c < 3; c++) { mean[c] /= n; std[c] = Math.sqrt(Math.max(0, sq[c] / n - mean[c] * mean[c])); }
  return { mean, std };
}

// ---- Colour science helpers ----
function srgbToLin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
export function rgbToLab(r, g, b) {
  const R = srgbToLin(r), G = srgbToLin(g), B = srgbToLin(b);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// Palette fingerprint from a thumbnail: [L, a, b, accentA, accentB].
export async function analysePin(pin) {
  const bmp = await fetchBitmap(pin.thumb || sizeVariant(pin.url, '236x'), { resizeWidth: 24, resizeHeight: 24, resizeQuality: 'medium' });
  const d = pixels(bmp, 24, 24);
  bmp.close();
  let L = 0, A = 0, B = 0, wa = 0, ac = 0, bc = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [l, a, b] = rgbToLab(d[i], d[i + 1], d[i + 2]);
    L += l; A += a; B += b; n++;
    const chroma = Math.hypot(a, b);
    const w = chroma * chroma;
    wa += w; ac += a * w; bc += b * w;
  }
  return [L / n, A / n, B / n, wa ? ac / wa : 0, wa ? bc / wa : 0].map((v) => Math.round(v * 10) / 10);
}

export function paletteFromHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const [L, a, b] = rgbToLab(n >> 16, (n >> 8) & 255, n & 255);
  return [L, a, b, a, b];
}

// Moods use the image's accent colour (its most colourful tones) for hue, and its
// average for brightness, which matches how a picture "feels" much better than the plain average.
export function moodMatch(f, mood) {
  if (!f || mood === 'all') return mood === 'all';
  const [L, a, b, aa, ab] = f;
  const C = Math.hypot(aa, ab);
  const Cm = Math.hypot(a, b);
  const h = (Math.atan2(ab, aa) * 180) / Math.PI;
  const warmHue = h > -30 && h < 105;
  switch (mood) {
    case 'warm': return C > 12 && warmHue;
    case 'cool': return C > 8 && !warmHue;
    case 'dark': return L < 42;
    case 'bright': return L > 62;
    case 'vivid': return C > 30;
    case 'muted': return C < 18 && Cm < 10;
    default: return true;
  }
}

function dist(p, q) {
  const dl = (p[0] - q[0]) * 0.7;
  return dl * dl + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 + 0.5 * ((p[3] - q[3]) ** 2 + (p[4] - q[4]) ** 2);
}

// Nearest-neighbour walk so each image is followed by the most similar colours.
export function colourOrder(items, startIndex) {
  if (items.length < 3) return items.slice();
  const left = items.slice();
  const out = [left.splice(startIndex % left.length, 1)[0]];
  while (left.length) {
    const last = out[out.length - 1].f;
    let bi = 0, bd = Infinity;
    for (let i = 0; i < left.length; i++) {
      const d = dist(last, left[i].f);
      if (d < bd) { bd = d; bi = i; }
    }
    out.push(left.splice(bi, 1)[0]);
  }
  return out;
}

export function shuffle(a) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
