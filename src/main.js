// Feed Dream player: feed -> colour-ordered playlist -> living image -> slow transformation -> next.
import { DEFAULTS, TRANSITIONS, SETTINGS_VERSION, BG_MODES } from './params.js';
import { Renderer } from './renderer.js';
import { Panel } from './ui.js';
import * as store from './store.js';
import {
  loadFull, blurredCopy, colourStats, analysePin, paletteFromHex, moodMatch, colourOrder, shuffle,
} from './imaging.js';

const params = new URLSearchParams(location.search);
const TEST = !store.inExtension && params.has('test');
const MANUAL = params.has('manual');

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const overlay = $('overlay');
const toastEl = $('toast');

const settings = { ...DEFAULTS };
let renderer, panel;

let pins = [];
let palettes = {};
let playlist = [];
let idx = 0;          // playlist index of the image on screen (A)
let A = null, B = null, bIndex = -1;
let loadingB = null;
let quickPending = false;
let phase = 'idle';   // 'idle' | 'morph'
let phaseT = 0;       // seconds into the idle phase
let progress = 0;     // linear 0..1 through a change
let morphDur = 90;
let style = 1, lastStyle = 0;
let autoScale = 1;
const fpsMeter = { frames: 0, since: 0, fps: 0, low: 0, high: 0 };
let time = 0;
let paused = false;
let started = false;

// ---------- small UI helpers ----------
function showOverlay(html, buttons = []) {
  overlay.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'box';
  box.innerHTML = html;
  if (buttons.length) {
    const row = document.createElement('div');
    row.className = 'buttons';
    for (const [label, fn] of buttons) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = fn;
      row.append(b);
    }
    box.append(row);
  }
  overlay.append(box);
  overlay.classList.remove('hidden');
}
const hideOverlay = () => overlay.classList.add('hidden');

let toastTimer = 0;
function toast(text, force = false) {
  if (settings.uiHidden && !force) return;   // nothing over the picture when the controls are hidden
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

// ---------- feed ----------
const ERRORS = {
  not_logged_in: 'You don’t seem to be logged in to Pinterest in Chrome.',
  no_pins: 'Pinterest loaded, but no pins were found on your home feed.',
  collector_failed: 'Couldn’t read your home feed this time.',
  unreachable: 'Couldn\u2019t reach Pinterest. Check your internet connection.',
  not_in_extension: 'This page needs to run inside the extension.',
};

async function refreshFeed(blocking, cont = false) {
  if (blocking) showOverlay('<h1>Gathering your home feed…</h1><p>Opening Pinterest quietly in a background tab. This takes about 20 seconds the first time.</p><div class="spinner"></div>');
  else toast('Fetching the next batch of pins\u2026');
  let resp;
  try {
    resp = await store.sendMessage({ type: 'refreshFeed', max: BATCH, continue: cont, knownIds: pins.map((p) => p.id) });
  } catch (e) {
    resp = { ok: false, error: String(e.message || e) };
  }
  if (!resp || !resp.ok) {
    const msg = ERRORS[resp?.error] || ('Something went wrong: ' + (resp?.error || 'unknown error'));
    if (blocking || !pins.length) {
      return new Promise((resolve) => {
        showOverlay(`<h1>Couldn’t get your feed</h1><p>${msg}</p>`, [
          ['Log in to Pinterest', () => store.sendMessage({ type: 'openLogin' })],
          ['Try again', () => refreshFeed(true).then(resolve)],
        ]);
      });
    }
    toast('Feed refresh failed: ' + msg, true);
    return false;
  }
  const feed = await store.get('feed');
  const before = new Set(pins.map((p) => p.id));
  pins = mergePins(feed.pins, pins);
  const fresh = pins.filter((p) => !before.has(p.id)).length;
  if (!blocking && before.size) toast(fresh ? `Next batch ready: ${fresh} new pins` : 'No new pins in your feed yet');
  return true;
}

// Pins are fetched 30 at a time; the next 30 are fetched a few images before a batch runs out.
const BATCH = 30;

// Newest feed first, then older pins we already had, without duplicates.
const MAX_PINS = 600;
function mergePins(fresh, old) {
  const out = [];
  const ids = new Set();
  for (const p of [...fresh, ...old]) {
    if (ids.has(p.id)) continue;
    ids.add(p.id);
    out.push(p);
  }
  return out.slice(0, MAX_PINS);
}

// After 10 automatic refreshes, ask before fetching more. The slideshow keeps
// playing the images it already has in the meantime.
function askStillThere() {
  askingStillThere = true;
  const box = $('ask');
  box.classList.remove('hidden');
  $('askYes').onclick = () => {
    box.classList.add('hidden');
    askingStillThere = false;
    autoRefreshCount = 0;
    maybeAutoRefresh();
  };
  $('askNo').onclick = () => { box.classList.add('hidden'); };
}

// Auto-refresh: when the slideshow gets near the end of its list, quietly fetch
// a fresh batch from the home feed, so the next lap is made of images not seen yet.
const seen = new Set();
let autoRefreshing = false;
let autoRefreshCount = 0;
let askingStillThere = false;
const AUTO_REFRESH_CAP = 10;
function maybeAutoRefresh() {
  if (TEST || autoRefreshing || askingStillThere || !playlist.length) return;
  if (playlist.length - 1 - idx > 4) return;
  if (autoRefreshCount >= AUTO_REFRESH_CAP) { askStillThere(); return; }
  autoRefreshCount++;
  autoRefreshing = true;
  (async () => {
    if (await refreshFeed(false, true)) await analyseAll();
  })().finally(() => { autoRefreshing = false; });
}

async function analyseAll() {
  palettes = (await store.get('palettes')) || {};
  const missing = pins.filter((p) => !palettes[p.id]);
  let done = 0;
  const show = () => {
    if (!started) showOverlay(`<h1>Reading colours…</h1><p>${done} of ${missing.length} pins</p><div class="spinner"></div>`);
  };
  if (missing.length) show();
  const queue = missing.slice();
  const worker = async () => {
    while (queue.length) {
      const p = queue.shift();
      try { palettes[p.id] = await analysePin(p); } catch (_) { palettes[p.id] = paletteFromHex(p.color); }
      done++;
      if (done % 5 === 0) show();
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  // keep the cache from growing forever
  const keep = {};
  for (const p of pins) if (palettes[p.id] !== undefined) keep[p.id] = palettes[p.id];
  palettes = keep;
  await store.set('palettes', palettes);
}

// Mood changes take effect straight away: if the current image doesn't fit,
// it starts changing to one that does.
function applyMood() {
  const n = buildPlaylist(true);
  const label = { all: 'Everything', cool: 'Cool tones', warm: 'Warm tones', dark: 'Dark & moody', bright: 'Light & airy', vivid: 'Vivid', muted: 'Muted' }[settings.mood];
  if (settings.mood === 'all') { toast('Mood: everything'); return; }
  if (n < 4) { toast(`Only ${n} pins fit \u201c${label}\u201d, so showing everything`); return; }
  toast(`Mood: ${label} \u00b7 ${n} pins`);
  if (A && !moodMatch(palettes[A.pin.id], settings.mood)) {
    if (phase === 'idle') { quickPending = true; if (B) startMorph(Math.min(settings.morphSeconds, 15)); }
  }
}

function buildPlaylist(keepCurrent) {
  let items = pins.map((p) => ({ pin: p, f: palettes[p.id] })).filter((i) => i.f !== null || settings.mood === 'all');
  let filtered = items.filter((i) => moodMatch(i.f, settings.mood));
  const matched = filtered.length;
  // Prefer images not shown yet this session; start over once everything has been seen.
  const unseen = filtered.filter((i) => !seen.has(i.pin.id));
  if (unseen.length >= 4) filtered = unseen;
  else if (!keepCurrent) { seen.clear(); if (A) seen.add(A.pin.id); }
  if (filtered.length < 4) filtered = items;
  let ordered;
  if (settings.colourOrder) {
    const withF = filtered.filter((i) => i.f);
    const noF = filtered.filter((i) => !i.f);
    let start = Math.floor(Math.random() * Math.max(1, withF.length));
    if (keepCurrent && A) {
      const k = withF.findIndex((i) => i.pin.id === A.pin.id);
      if (k >= 0) start = k;
    }
    ordered = [...colourOrder(withF, start), ...noF];
  } else {
    ordered = shuffle(filtered);
  }
  playlist = ordered.map((i) => i.pin);
  idx = 0;
  if (keepCurrent && A) {
    const k = playlist.findIndex((p) => p.id === A.pin.id);
    if (k >= 0) idx = k;
    else { playlist.unshift(A.pin); idx = 0; }
    if (phase === 'idle') reloadB(idx + 1);
  }
  return matched;
}

// ---------- images ----------
async function makeImage(pin) {
  const gl = renderer.gl;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const maxDim = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 3072, Math.round(Math.max(screen.width, screen.height) * dpr * 1.25));
  const bmp = await loadFull(pin, maxDim);
  const bgCanvas = blurredCopy(bmp);
  const { mean, std } = colourStats(bmp);
  return {
    pin, bmp, aspect: bmp.width / bmp.height, mean, std,
    tex: renderer.texture(bmp), bg: renderer.texture(bgCanvas),
  };
}

function dispose(img) {
  if (!img) return;
  renderer.deleteTexture(img.tex);
  renderer.deleteTexture(img.bg);
  img.bmp.close();
}

const wrap = (i) => ((i % playlist.length) + playlist.length) % playlist.length;

function reloadB(target) {
  if (phase === 'morph') return;
  const token = {};
  reloadB.token = token;
  if (B) { dispose(B); B = null; }
  loadingB = (async () => {
    for (let tries = 0; tries < 8; tries++) {
      if (target >= playlist.length) {
        // Finished a lap: a new colour journey through the (refreshed) feed,
        // carrying on from the image currently on screen.
        buildPlaylist(false);
        if (A) {
          const k = playlist.findIndex((p) => p.id === A.pin.id);
          if (k >= 0) idx = k; else { playlist.unshift(A.pin); idx = 0; }
        }
        target = idx + 1;
      }
      const i = wrap(target);
      const pin = playlist[i];
      if (A && pin.id === A.pin.id && playlist.length > 1) { target++; continue; }
      try {
        const img = await makeImage(pin);
        if (reloadB.token !== token) { dispose(img); return; }
        B = img;
        bIndex = i;
        style = chooseStyle();
        if (quickPending) { quickPending = false; startMorph(Math.min(settings.morphSeconds, 15)); }
        return;
      } catch (e) {
        console.warn('Skipping pin', pin.id, e.message);
        target += target >= idx ? 1 : -1;
      }
    }
  })().finally(() => { if (reloadB.token === token) loadingB = null; });
}

function chooseStyle() {
  const pickId = settings.transitionStyle;
  if (pickId !== 'mix') return (TRANSITIONS.find((t) => t.key === pickId) || TRANSITIONS[0]).id;
  const others = TRANSITIONS.filter((t) => t.id !== lastStyle);
  return others[Math.floor(Math.random() * others.length)].id;
}

function startMorph(dur) {
  if (!B) return;
  if (settings.transitionStyle !== 'mix') style = chooseStyle();
  phase = 'morph';
  progress = 0;
  morphDur = dur;
}

// How long the current image idles / the next change takes. With Random ticked,
// anything up to the set time (with a sensible floor so nothing is jarringly quick).
let currentIdle = 30;
function pickIdle() {
  const v = settings.idleSeconds;
  if (!settings.idleRandom) return v;
  const lo = Math.min(v, Math.max(5, v * 0.1));
  return lo + Math.random() * (v - lo);
}
function pickMorph() {
  const v = settings.morphSeconds;
  if (!settings.morphRandom) return v;
  const lo = Math.min(v, Math.max(10, v * 0.25));
  return lo + Math.random() * (v - lo);
}

function finishMorph() {
  dispose(A);
  A = B;
  B = null;
  idx = bIndex;
  seen.add(A.pin.id);
  maybeAutoRefresh();
  lastStyle = style;
  phase = 'idle';
  phaseT = 0;
  progress = 0;
  currentIdle = pickIdle();
  reloadB(idx + 1);
}

// ---------- controls ----------
const actions = {
  pause() {
    paused = !paused;
    panel.setPaused(paused);
    toast(paused ? 'Paused' : 'Playing');
  },
  next() {
    if (phase === 'morph') { morphDur = Math.min(morphDur, 4 / Math.max(0.05, 1 - progress)); toast('Speeding up…'); return; }
    if (B) startMorph(Math.min(settings.morphSeconds, 15));
    else quickPending = true;
    toast('Next image');
  },
  prev() {
    if (phase === 'morph' || !playlist.length) return;
    quickPending = true;
    reloadB(idx - 1);
    toast('Previous image');
  },
  hideUi() { setUiHidden(true); },
  openPin() {
    if (!A) return;
    const id = String(A.pin.id || '');
    // Only real pins have an all-digit id. Other things in the feed (stories,
    // collections, ads) have ids that lead to Pinterest's "page not found".
    if (!/^\d+$/.test(id)) { toast('This one isn\u2019t a regular pin, so it can\u2019t be opened', true); return; }
    store.sendMessage({ type: 'openPin', url: 'https://www.pinterest.com/pin/' + id + '/' });
    toast('Opened on Pinterest');
  },
  async refresh() {
    if (await refreshFeed(false, true)) {
      await analyseAll();
      buildPlaylist(true);
    }
  },
};

async function toggleFullscreen() {
  if (typeof chrome === 'undefined' || !chrome.windows) return;
  const w = await chrome.windows.getCurrent();
  await chrome.windows.update(w.id, { state: w.state === 'fullscreen' ? 'maximized' : 'fullscreen' });
}

async function closeViewer() {
  if (typeof chrome !== 'undefined' && chrome.windows) {
    const w = await chrome.windows.getCurrent();
    chrome.windows.remove(w.id);
  } else window.close();
}

let saveTimer = 0;
function onSetting(key) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => store.set('settings', { ...settings, version: SETTINGS_VERSION }), 400);
  if (key === 'uiHidden' || key === '*') applyUi();
  if (key === 'idleSeconds' || key === 'idleRandom' || key === '*') currentIdle = pickIdle();
  if (key === 'nightOn' || key === '*') document.body.classList.toggle('night', !!settings.nightOn);
  if (key === 'sleepTimer' || key === '*') { startSleepTimer(); if (started && settings.sleepTimer !== '0') toast('Sleep timer set'); }
  if (key === 'renderScale' || key === 'autoQuality' || key === '*') { autoScale = settings.renderScale; applyScale(); }
  if (key === 'colourOrder' || key === '*') { if (started) buildPlaylist(true); }
  if (key === 'mood' && started) applyMood();
}

// One button: UI shown (panel + status label) or hidden (just the picture).
const panelEl = $('panel');
let calmTimer = 0;
function applyUi() {
  const hidden = !!settings.uiHidden;
  document.body.classList.toggle('ui-hidden', hidden);
  panelEl.classList.toggle('show', !hidden);
  wake();
}
// When hidden, the cursor only appears while the mouse moves.
function wake() {
  document.body.classList.remove('calm');
  clearTimeout(calmTimer);
  calmTimer = setTimeout(() => { if (settings.uiHidden) document.body.classList.add('calm'); }, 2500);
}
function setUiHidden(h) { settings.uiHidden = h; onSetting('uiHidden'); }
// Click anywhere on the picture to bring the controls back.
// Click the picture to show or hide the controls. Waits a moment so that a
// double-click (open pin) doesn't also flicker the controls.
let clickTimer = 0;
canvas.addEventListener('click', (e) => {
  if (e.detail > 1) { clearTimeout(clickTimer); return; }
  clickTimer = setTimeout(() => setUiHidden(!settings.uiHidden), 260);
});
window.addEventListener('mousemove', wake);
canvas.addEventListener('dblclick', () => { clearTimeout(clickTimer); actions.openPin(); });

window.addEventListener('keydown', (e) => {
  const typing = e.target.tagName === 'INPUT' && e.target.type === 'text';
  if (typing) { if (e.key === 'Escape') e.target.blur(); return; }
  switch (e.key) {
    case ' ': e.preventDefault(); actions.pause(); break;
    case 'ArrowRight': actions.next(); break;
    case 'ArrowLeft': actions.prev(); break;
    case 'o': case 'O': actions.openPin(); break;
    case 'f': case 'F': toggleFullscreen(); break;
    case 'h': case 'H':
      settings.uiHidden = !settings.uiHidden;
      onSetting('uiHidden');
      break;
    case 'Escape': closeViewer(); break;
    default: break;
  }
});
function effectiveScale() { return settings.autoQuality ? Math.min(settings.renderScale, autoScale) : settings.renderScale; }
function applyScale() { if (renderer) renderer.resize(effectiveScale()); }
window.addEventListener('resize', applyScale);

// Frame rate meter + automatic resolution.
function measure(now) {
  if (!fpsMeter.since) fpsMeter.since = now;
  fpsMeter.frames++;
  const span = now - fpsMeter.since;
  if (span < 1000) return;
  fpsMeter.fps = (fpsMeter.frames * 1000) / span;
  fpsMeter.frames = 0;
  fpsMeter.since = now;
  if (!settings.autoQuality || document.hidden) return;
  if (fpsMeter.fps < 48) { fpsMeter.low++; fpsMeter.high = 0; } else if (fpsMeter.fps >= 57) { fpsMeter.high++; fpsMeter.low = 0; } else { fpsMeter.low = 0; fpsMeter.high = 0; }
  if (fpsMeter.low >= 2 && autoScale > 0.4) {
    autoScale = Math.max(0.4, Math.min(settings.renderScale, autoScale) * (fpsMeter.fps < 30 ? 0.75 : 0.88));
    fpsMeter.low = 0;
    applyScale();
  } else if (fpsMeter.high >= 8 && autoScale < settings.renderScale) {
    autoScale = Math.min(settings.renderScale, autoScale + 0.05);
    fpsMeter.high = 0;
    applyScale();
  }
}

// ---------- frame ----------
const smoother = (x) => x * x * x * (x * (x * 6 - 15) + 10);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function halfFor(img) {
  const aspect = renderer.w / renderer.h;
  const asp = img.aspect;
  if (settings.bgMode === 'crop') {
    const s = Math.max(aspect / asp, 1) * 0.5 * 1.02;
    return [asp * s, s];
  }
  let hy = settings.imageSize * 0.5;
  let hx = hy * asp;
  const maxX = aspect * 0.5 * Math.min(1, settings.imageSize);
  if (hx > maxX) { hx = maxX; hy = hx / asp; }
  return [hx, hy];
}

function tick(dt) {
  if (phase === 'idle') {
    phaseT += dt;
    if (phaseT >= currentIdle && B) startMorph(pickMorph());
  } else {
    progress += dt / morphDur;
    if (progress >= 1) finishMorph();
  }
}

function frameState(dt = 1 / 60) {
  const s = settings;
  const mo = s.motion * 2;               // 0.5 -> 1x
  const sp = 0.25 + s.speed * 1.5;       // 0.5 -> 1x
  const morph = phase === 'morph' && B;
  const m = morph ? smoother(Math.min(1, progress)) : 0;
  const bell = Math.sin(Math.PI * m) ** 2;
  const zoom = 1 - s.driftCam * 0.06 * (0.5 + 0.5 * Math.sin(time * 0.045));
  return {
    A, B: morph ? B : null, time, m, style,
    boost: 1 + s.morphBoost * bell,
    cam: [zoom, s.driftCam * 0.03 * Math.sin(time * 0.031), s.driftCam * 0.025 * Math.cos(time * 0.037)],
    breath: [s.breathOn ? s.breathDepth * mo : 0, s.breathRate / sp],
    flow: [s.flowOn ? s.flowStrength * mo : 0, s.flowScale, s.flowSpeed * sp, s.flowSwirl],
    flowOct: Math.round(s.flowDetail),
    crawl: s.crawlOn ? [s.crawlStrength * mo, s.crawlSpeed * sp, s.crawlSwell * mo] : [0, 0, 0],
    anchor: s.anchor,
    halfA: halfFor(A), halfB: morph ? halfFor(B) : halfFor(A),
    feather: s.bgMode === 'crop' ? 0 : s.feather,
    bgMode: BG_MODES[s.bgMode] || 0,
    bgDim: s.bgDim,
    bell,
    morphWarp: s.morphWarp,
    shape: s.shapePull,
    spread: s.spread,
    harm: s.harmonize,
    fb: s.trailsOn ? s.trailAmount : 0,
    aura: s.bgMode === 'aura',
    fx: [s.ripplesOn ? mo : 0, s.vortexOn ? mo : 0, s.hazeOn ? mo : 0],
    fxSpeed: sp,
    fringe: s.fringeOn ? mo : 0,
    pulse: [s.pulseOn ? mo : 0, sp],
    dt: paused ? 0 : dt,
    fbXf: [0.3, 0.1],
    sat: s.saturation,
    glow: s.shimmerOn && !s.nightOn ? s.glow : 0,
    grain: s.shimmerOn ? s.grain * (s.nightOn ? 0.3 : 1) : 0,
    night: [s.nightOn ? 1 : 0, s.nightLevel, sleepFade(), 0],
    vignette: s.vignette,
    drift: s.driftOn ? [s.driftAmount * mo * (1 + s.morphBoost * 0.3 * bell), s.driftSpeed * sp, s.driftBands] : [0, 0, 0],
  };
}

const styleName = (id) => (TRANSITIONS.find((t) => t.id === id) || {}).name || '';
let statusTimer = 0;
function updateStatus() {
  if (!panel || !A) return;
  let m;
  if (phase === 'idle') {
    const left = Math.max(0, Math.ceil(currentIdle - phaseT));
    m = {
      kind: 'idle',
      label: 'Idle animation',
      sub: !B ? 'Loading the next image\u2026'
        : settings.idleRandom ? `${styleName(style)} at a surprise moment`
        : `${styleName(style)} starts in ${left}s`,
      frac: settings.idleRandom ? 0 : Math.min(1, phaseT / currentIdle),
    };
  } else {
    m = {
      kind: 'morph',
      label: 'Transforming',
      sub: `${styleName(style)} \u00b7 ${Math.round(progress * 100)}% \u00b7 ${Math.max(0, Math.ceil((1 - progress) * morphDur))}s left`,
      frac: Math.min(1, progress),
    };
  }
  if (paused) { m.label += ' (paused)'; m.kind += ' paused'; }
  m.sub = `Image ${idx + 1} of ${playlist.length} \u00b7 ` + m.sub;
  if (sleepAt) m.sub += ` \u00b7 sleep in ${Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000))} min`;
  m.fps = fpsMeter.fps ? `${Math.round(fpsMeter.fps)} fps \u00b7 ${renderer.w}\u00d7${renderer.h}` : '';
  panel.setMode(m);
}

// ---------- sleep timer ----------
// Fades to black over the last minute, then stops drawing and lets the
// computer sleep. A click or key press wakes it and restarts the timer.
let sleepAt = 0;
let asleep = false;
const FADE_MS = 60000;
function startSleepTimer() {
  const secs = parseFloat(settings.sleepTimer) || 0;
  sleepAt = secs ? Date.now() + secs * 1000 : 0;
}
function sleepFade() {
  if (!sleepAt) return 1;
  const left = sleepAt - Date.now();
  return Math.min(1, Math.max(0, left / FADE_MS));
}
function goToSleep() {
  asleep = true;
  document.body.classList.add('asleep');
  if (typeof chrome !== 'undefined' && chrome.power) chrome.power.releaseKeepAwake();
}
function wakeUp() {
  if (!asleep) return false;
  asleep = false;
  document.body.classList.remove('asleep');
  if (typeof chrome !== 'undefined' && chrome.power) chrome.power.requestKeepAwake('display');
  startSleepTimer();
  document.body.classList.toggle('night', !!settings.nightOn);
  startSleepTimer();
  last = 0;
  requestAnimationFrame(frame);
  return true;
}
window.addEventListener('keydown', (e) => { if (wakeUp()) e.stopImmediatePropagation(); }, true);
window.addEventListener('pointerdown', (e) => { if (wakeUp()) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);

let last = 0;
function frame(now) {
  if (asleep) return;
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
  last = now;
  if (sleepAt && Date.now() >= sleepAt) {
    if (A) renderer.draw(frameState(dt));   // one last, fully black frame
    goToSleep();
    return;
  }
  if (!paused) { time += dt; tick(dt); }
  if (A) renderer.draw(frameState(dt));
  measure(now);
  if (now - statusTimer > 250) { statusTimer = now; updateStatus(); }
  if (!MANUAL) requestAnimationFrame(frame);
}

// ---------- start ----------
async function main() {
  const saved = (await store.get('settings')) || {};
  // v7 onward: keep everything Ben has set and only add new settings' defaults.
  if (saved.version >= 7) Object.assign(settings, DEFAULTS, saved);
  else Object.assign(settings, DEFAULTS);
  settings.version = SETTINGS_VERSION;
  currentIdle = pickIdle();
  try {
    renderer = new Renderer(canvas);
  } catch (e) {
    showOverlay(`<h1>Graphics problem</h1><p>${e.message}</p>`);
    throw e;
  }
  autoScale = settings.renderScale;
  applyScale();
  if (renderer.software) {
    await new Promise((resolve) => showOverlay(
      '<h1>Chrome isn\u2019t using your graphics card</h1><p>It\u2019s drawing graphics in software, which makes this very slow. To fix it: Chrome Settings \u2192 System \u2192 turn on <b>Use graphics acceleration when available</b>, then relaunch Chrome.</p><p style="font-size:12px">Detected: ' + renderer.gpuName + '</p>',
      [['Continue anyway', resolve]]));
  }
  panel = new Panel($('panel'), settings, { onChange: onSetting, actions });
  await panel.init();

  if (typeof chrome !== 'undefined' && chrome.power) chrome.power.requestKeepAwake('display');

  if (TEST) {
    pins = (await (await fetch('test/feed.json')).json()).pins;
  } else {
    const feed = await store.get('feed');
    if (feed && feed.pins && feed.pins.length) {
      pins = feed.pins;
      if (feed.collectorVersion !== 3) setTimeout(() => actions.refresh(), 3000);
    } else {
      await refreshFeed(true);
    }
  }
  await analyseAll();
  buildPlaylist(false);

  showOverlay('<h1>Loading first image…</h1><div class="spinner"></div>');
  for (let tries = 0; tries < 10 && !A; tries++) {
    try { A = await makeImage(playlist[idx]); } catch (e) { idx = wrap(idx + 1); }
  }
  if (!A) {
    showOverlay('<h1>Couldn’t load any images</h1><p>Your feed was found, but the images wouldn’t load. Try Refresh feed.</p>', [['Refresh feed', () => location.reload()]]);
    return;
  }
  hideOverlay();
  seen.add(A.pin.id);
  started = true;
  reloadB(idx + 1);
  applyUi();
  requestAnimationFrame(frame);

  // Quietly refresh an old feed in the background.
  const checkStale = async () => {
    if (TEST) return;
    const feed = await store.get('feed');
    if (!feed || Date.now() - feed.fetchedAt > settings.refreshHours * 3600e3) await actions.refresh();
  };
  setTimeout(checkStale, 15000);
  setInterval(checkStale, 20 * 60e3);
}

// Hooks for automated testing.
window.__fd = {
  step(dt) { time += dt; tick(dt); renderer.draw(frameState(Math.min(dt, 0.1))); },
  draw() { renderer.draw(frameState()); },
  state: () => ({ phase, progress, phaseT, style, idx, hasB: !!B, playlist: playlist.length, time }),
  setStyle(s) { style = s; },
  aspect: () => (A ? A.aspect : 0),
  next: () => actions.next(),
  ask: () => askStillThere(),
  sleepIn: (ms) => { sleepAt = Date.now() + ms; },
  fps: () => fpsMeter.fps, scale: () => [renderer.w, renderer.h],
  startMorph: (d) => startMorph(d),
  settings,
  set: (k, v) => panel.set(k, v),
};

main();
