// Settings panel, built from the parameter list.
import { PARAMS, SECTIONS, DEFAULTS, BUILTIN_PRESETS } from './params.js';
import * as store from './store.js';

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k in attrs) {
    if (k === 'class') e.className = attrs[k];
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]);
    else e.setAttribute(k, attrs[k]);
  }
  for (const kid of kids) if (kid != null) e.append(kid);
  return e;
};

export function formatDuration(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const parts = [];
  if (h) parts.push(h + 'h');
  if (m) parts.push(m + 'm');
  if (s || !parts.length) parts.push(s + 's');
  return parts.join(' ');
}

// Accepts "45", "45s", "2m", "2:30", "1h 30m", "1.5h".
export function parseDuration(text) {
  const t = String(text).trim().toLowerCase();
  if (!t) return 0;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(parseFloat(t));
  const colon = t.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (colon) return colon[3] != null ? +colon[1] * 3600 + +colon[2] * 60 + +colon[3] : +colon[1] * 60 + +colon[2];
  let total = 0, found = false;
  for (const [, n, u] of t.matchAll(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?|s|sec|secs|seconds?)/g)) {
    found = true;
    total += parseFloat(n) * (u[0] === 'h' ? 3600 : u[0] === 'm' ? 60 : 1);
  }
  return found ? Math.round(total) : 0;
}

function niceSeconds(x) {
  const step = x < 60 ? 1 : x < 300 ? 5 : x < 1800 ? 30 : 60;
  return Math.round(x / step) * step;
}

function fmt(p, v) {
  if (p.type !== 'range') return '';
  const dec = p.step >= 1 ? 0 : p.step >= 0.1 ? 1 : 2;
  return Number(v).toFixed(dec) + (p.unit || '');
}

export class Panel {
  constructor(root, settings, { onChange, actions }) {
    this.root = root;
    this.s = settings;
    this.onChange = onChange;
    this.actions = actions;
    this.controls = {};
    this.userPresets = {};
    this.build();
  }

  async init() {
    this.userPresets = (await store.get('presets')) || {};
    this.fillPresets();
  }

  build() {
    const r = this.root;
    r.innerHTML = '';
    this.modeDot = el('span', { class: 'dot' });
    this.modeLabel = el('span', { class: 'label' }, 'Starting…');
    this.modeSub = el('div', { class: 'sub' }, '');
    this.modeFill = el('div', { class: 'fill' });
    this.modeFps = el('span', { class: 'fps' });
    this.modeCard = el('div', { class: 'modecard' },
      el('div', { class: 'line' }, this.modeDot, this.modeLabel, this.modeFps), this.modeSub, el('div', { class: 'track' }, this.modeFill));
    const btn = (label, title, fn) => el('button', { title, onclick: fn }, label);
    this.pauseBtn = btn('Pause', 'Pause / resume (Space)', () => this.actions.pause());
    const bar = el('div', { class: 'bar' },
      btn('←', 'Previous image (←)', () => this.actions.prev()),
      this.pauseBtn,
      btn('→', 'Next image now (→)', () => this.actions.next()),
      btn('Open pin', 'Open this pin on Pinterest (O, or double-click)', () => this.actions.openPin()),
      btn('Refresh feed', 'Fetch a fresh copy of your home feed', () => this.actions.refresh()),
    );

    this.presetSel = el('select', { title: 'Presets', onchange: () => this.applyPreset(this.presetSel.value) });
    this.saveRow = el('div', { class: 'saverow hidden' });
    const nameIn = el('input', { type: 'text', placeholder: 'Preset name', maxlength: '40' });
    this.saveRow.append(nameIn,
      btn('Save', 'Save current settings', async () => {
        const name = nameIn.value.trim();
        if (!name) return;
        this.userPresets[name] = { ...this.s };
        await store.set('presets', this.userPresets);
        this.fillPresets(name);
        this.saveRow.classList.add('hidden');
        nameIn.value = '';
      }),
      btn('Cancel', '', () => this.saveRow.classList.add('hidden')));
    const presets = el('div', { class: 'presets' },
      this.presetSel,
      btn('Save as…', 'Save the current settings as a preset', () => { this.saveRow.classList.toggle('hidden'); nameIn.focus(); }),
      btn('Reset', 'Back to the default settings', () => this.applyPreset('builtin:Default')),
    );

    this.hintEl = el('div', { class: 'hint' }, 'Hover over any setting to see what it does.');
    const body = el('div', { class: 'body' });
    for (const sec of SECTIONS) {
      const openState = JSON.parse(localStorage.getItem('fd_open_sections') || '{}');
      const box = el('details', { class: 'section' }, el('summary', { class: 'stitle' }, sec.title));
      if (openState[sec.id] !== false) box.open = true;
      box.addEventListener('toggle', () => {
        const st = JSON.parse(localStorage.getItem('fd_open_sections') || '{}');
        st[sec.id] = box.open;
        localStorage.setItem('fd_open_sections', JSON.stringify(st));
      });
      for (const p of PARAMS.filter((x) => x.basic && x.section === sec.id)) box.append(this.row(p, true));
      body.append(box);
    }
    this.closeBtn = el('button', { class: 'close', type: 'button', title: 'Hide controls (H). Click anywhere on the picture to bring them back.', onclick: () => this.actions.hideUi() }, '\u00d7');
    r.append(el('div', { class: 'head' }, this.closeBtn, el('div', { class: 'title' }, 'Feed Dream'), this.modeCard, bar, presets, this.saveRow), body, this.hintEl);
    this.syncGroups();
  }

  row(p, basic) {
    if (p.type === 'choice') return this.choiceRow(p);
    if (p.type === 'duration') return this.durationRow(p);
    let input;
    const val = el('span', { class: 'val' });
    if (p.type === 'range') {
      input = el('input', { type: 'range', min: p.min, max: p.max, step: p.step });
      input.addEventListener('input', () => this.set(p.key, parseFloat(input.value)));
    } else if (p.type === 'toggle') {
      input = el('input', { type: 'checkbox' });
      input.addEventListener('change', () => this.set(p.key, input.checked));
    } else {
      input = el('select', {}, ...p.options.map(([v, label]) => el('option', { value: v }, label)));
      input.addEventListener('change', () => this.set(p.key, input.value));
    }
    const label = el('label', {}, p.label.trim());
    const row = el('div', { class: 'row ' + p.type + (p.group && !basic ? ' sub' : '') + (p.small ? ' small' : ''), 'data-group': p.group || '' }, label, input, val);
    this.hover(row, p);
    this.controls[p.key] = { input, val, p, row };
    this.updateControl(p.key);
    return row;
  }

  hover(row, p) {
    row.addEventListener('mouseenter', () => { this.hintEl.textContent = p.hint || ''; });
  }

  // One-of-several picker, each option with a plain-English description.
  choiceRow(p) {
    const buttons = {};
    const list = el('div', { class: 'choices' });
    for (const [v, title, desc] of p.choices) {
      const b = el('button', { class: 'choice', type: 'button', onclick: () => this.set(p.key, v) },
        el('span', { class: 'ctitle' }, title), el('span', { class: 'cdesc' }, desc));
      b.addEventListener('mouseenter', () => { this.hintEl.textContent = title + ': ' + desc; });
      buttons[v] = b;
      list.append(b);
    }
    const row = el('div', { class: 'row choice-row' }, p.label ? el('label', {}, p.label) : null, list);
    this.controls[p.key] = { p, row, buttons };
    this.updateControl(p.key);
    return row;
  }

  // Duration: log-scale slider (fine control for short times, reaches an hour),
  // a value you can type into ("90", "2m", "1h 30m"), and quick preset chips.
  durationRow(p) {
    const lo = Math.log(p.min), hi = Math.log(p.max);
    const toPos = (sec) => Math.round(((Math.log(sec) - lo) / (hi - lo)) * 1000);
    const fromPos = (pos) => niceSeconds(Math.exp(lo + (pos / 1000) * (hi - lo)));
    const slider = el('input', { type: 'range', min: 0, max: 1000, step: 1 });
    slider.addEventListener('input', () => this.set(p.key, fromPos(+slider.value)));
    const text = el('input', { type: 'text', class: 'dur' });
    const commit = () => {
      const v = parseDuration(text.value);
      if (v) this.set(p.key, Math.min(p.max, Math.max(p.min, v)));
      else this.updateControl(p.key);
    };
    text.addEventListener('change', commit);
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); text.blur(); } });
    const chips = el('div', { class: 'chips' }, ...p.presets.map((sec) =>
      el('button', { type: 'button', class: 'chip', onclick: () => this.set(p.key, sec) }, formatDuration(sec))));
    const label = el('label', {}, p.label);
    const row = el('div', { class: 'row duration' }, label, text, slider, chips);
    this.hover(row, p);
    this.controls[p.key] = { p, row, slider, text, chips, toPos, label };
    this.updateControl(p.key);
    return row;
  }

  updateControl(key) {
    const c = this.controls[key];
    if (!c) return;
    const v = this.s[key];
    if (c.p.type === 'choice') {
      for (const k in c.buttons) c.buttons[k].classList.toggle('on', k === v);
      return;
    }
    if (c.p.type === 'duration') {
      c.slider.value = c.toPos(v);
      if (document.activeElement !== c.text) c.text.value = formatDuration(v);
      [...c.chips.children].forEach((ch, i) => ch.classList.toggle('on', c.p.presets[i] === v));
      return;
    }
    if (c.p.type === 'toggle') c.input.checked = !!v;
    else c.input.value = v;
    c.val.textContent = fmt(c.p, v);
  }

  syncGroups() {
    for (const k in this.controls) {
      const c = this.controls[k];
      if (c.p.randomKey) c.label.textContent = this.s[c.p.randomKey] ? c.p.randomLabel : c.p.label;
      if (!c.p.group) continue;
      c.row.classList.toggle(c.p.hideWhenOff ? 'gone' : 'off', !this.s[c.p.group]);
    }
  }

  set(key, v) {
    this.s[key] = v;
    this.updateControl(key);
    this.syncGroups();
    this.onChange(key);
  }

  setAll(values) {
    Object.assign(this.s, DEFAULTS, values);
    for (const k in this.controls) this.updateControl(k);
    this.syncGroups();
    this.onChange('*');
  }

  fillPresets(select) {
    const sel = this.presetSel;
    sel.innerHTML = '';
    sel.append(el('option', { value: '', disabled: '', selected: '' }, 'Presets…'));
    const g1 = el('optgroup', { label: 'Built in' });
    for (const n in BUILTIN_PRESETS) g1.append(el('option', { value: 'builtin:' + n }, n));
    sel.append(g1);
    const names = Object.keys(this.userPresets);
    if (names.length) {
      const g2 = el('optgroup', { label: 'Yours' });
      for (const n of names) g2.append(el('option', { value: n }, n));
      sel.append(g2);
    }
    if (select) sel.value = select;
  }

  applyPreset(name) {
    if (!name) return;
    const values = name.startsWith('builtin:') ? BUILTIN_PRESETS[name.slice(8)] : this.userPresets[name];
    if (!values) return;
    // Keep feed/performance settings when switching looks.
    const keep = {};
    for (const p of PARAMS) if (p.section === 'feed' || p.section === 'performance') keep[p.key] = this.s[p.key];
    this.setAll({ ...values, ...keep });
  }

  randomise() {
    const v = { ...this.s };
    for (const p of PARAMS) {
      if (p.section === 'feed' || p.section === 'performance' || p.section === 'timing' && p.key !== 'morphBoost') continue;
      if (p.type === 'range') {
        const [lo, hi] = p.rand || [p.min, p.max];
        const raw = lo + Math.random() * (hi - lo);
        v[p.key] = Math.round(raw / p.step) * p.step;
      } else if (p.type === 'toggle' && p.section === 'idle') {
        v[p.key] = Math.random() < 0.75;
      }
    }
    v.breathOn = true; v.flowOn = true;
    this.setAll(v);
  }

  setMode(m) {
    this.modeCard.className = 'modecard ' + m.kind;
    this.modeLabel.textContent = m.label;
    this.modeSub.textContent = m.sub;
    this.modeFps.textContent = m.fps || '';
    this.modeFill.style.width = (m.frac * 100).toFixed(1) + '%';
  }
  setPaused(p) { this.pauseBtn.textContent = p ? 'Play' : 'Pause'; }
}
