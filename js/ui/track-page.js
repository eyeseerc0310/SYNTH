// track-page.js — the TRACK page: set up the selected track, and see / edit
// its loop as a grid of steps.
//
//   Setup    instrument (opens Sounds) · mute · solo · volume
//            pads scale + root (synth tracks) · loop length · quantise
//   Pattern  one bar at a time, 16 steps of 1/16; tap a cell to add or
//            remove a note; drag up/down to see more rows. Undo last pass,
//            clear the track.

import { h, card, cols, hslider, segmented, onoff, stepper, button } from './controls.js';
import { ICONS } from './icons.js';
import { BAR_CHOICES, SCALES, NOTE_NAMES } from '../seq/session.js';
import { DRUM_NAMES } from '../audio/drums.js';

const STEP = 0.25; // a 1/16 step, in beats
const SCALE_NAMES = Object.keys(SCALES);

export function trackPage(sui, { session, seq, openSounds }) {
  let view = 0; // 0 = setup, 1 = pattern
  const T = () => session.selected;
  const add = c => sui.add(c);

  // --- setup ---
  const instBtn = button('', () => openSounds(), 'inst-btn');
  sui.controls.push({ update: () => { instBtn.innerHTML = `<span class="inst-kind">${T().kind === 'drums' ? 'KIT' : 'SYNTH'}</span><span class="inst-name">${esc(T().preset?.name ?? '—')}</span>${ICONS.chevron}`; } });
  const scaleBtn = button('', () => {
    const t = T();
    t.scale = SCALE_NAMES[(SCALE_NAMES.indexOf(t.scale) + 1) % SCALE_NAMES.length];
    session.changed(); sui.refresh();
  }, 'pill small scale-btn');
  const root = add(stepper({ label: 'Root', min: 0, max: 11, get: () => T().root, set: v => { T().root = v; session.changed(); }, format: v => NOTE_NAMES[v] }));
  const padsSlot = h('div', 'r pads-slot');
  padsSlot.append(h('span', 'stp-label', 'Pads'), scaleBtn, root);
  sui.controls.push({ update: () => { scaleBtn.textContent = T().scale; padsSlot.hidden = T().kind === 'drums'; } });

  const mute = add(onoff({ label: 'Mute', get: () => T().mute, set: on => { T().mute = on; session.updateMix(); } }));
  const solo = add(onoff({ label: 'Solo', get: () => T().solo, set: on => { T().solo = on; session.updateMix(); } }));
  const vol = add(hslider({
    label: 'Volume',
    get: () => T().volume,
    set: n => { T().volume = n; session.updateMix(); },
    format: () => `${Math.round(T().volume * 100)}%`,
    reset: () => { T().volume = 0.8; session.updateMix(); },
  }));
  const setup = h('div', 'sub-view');
  const mixRow = h('div', 'r mix-row');
  mixRow.append(vol, padsSlot);
  const heads = h('div', 'r');
  heads.append(mute, solo);
  const labelled = (label, ctl) => { const r = h('div', 'r labelled'); r.append(h('span', 'stp-label', label), ctl); return r; };
  setup.append(
    card('Mix', [mixRow], { right: heads }),
    card('Loop', [cols(
      labelled('Bars', add(segmented({ options: BAR_CHOICES.map(b => ({ label: `${b}`, title: `${b} bar${b > 1 ? 's' : ''}` })), get: () => BAR_CHOICES.indexOf(T().bars), set: i => { T().bars = BAR_CHOICES[i]; T().events = T().events.filter(e => e.t < T().bars * 4); session.changed(); } }))),
      labelled('Quantise', add(segmented({ options: [{ label: 'Off', title: 'No quantise' }, { label: '1/8' }, { label: '1/16' }], get: () => session.quantise, set: i => { session.quantise = i; session.changed(); } }))),
    )]),
  );

  // --- pattern ---
  let bar = 0, barTouched = 0;
  const barCtl = stepper({ label: 'Bar', min: 0, max: 15, get: () => bar, set: v => { bar = Math.min(v, T().bars - 1); barTouched = performance.now(); }, format: v => `${v + 1}/${T().bars}` });
  const barStep = add(barCtl);
  const undo = button('Undo pass', () => sui.toast(seq.undoPass() ? 'Last pass undone' : 'Nothing to undo'), 'pill small');
  const clear = button('Clear', async () => {
    if (!T().events.length) { sui.toast('Track is empty'); return; }
    const r = await sui.sheet.open({ title: `Clear track ${T().id + 1}?`, text: 'Removes every note on this track. Undo pass brings it back.', buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'clear', label: 'Clear', danger: true }] });
    if (r?.key === 'clear') seq.clear();
  }, 'pill small');
  const grid = new PatternGrid({ session, seq, getBar: () => bar });
  const pattern = h('div', 'sub-view pattern-view');
  const bar0 = h('div', 'r pattern-bar');
  bar0.append(barStep, h('span', 'spacer'), undo, clear);
  pattern.append(bar0, grid.el);

  const switcher = add(segmented({ options: [{ label: 'Setup' }, { label: 'Pattern' }], get: () => view, set: i => { view = i; show(); }, cls: 'view-switch' }));
  const show = () => { setup.hidden = view !== 0; pattern.hidden = view !== 1; if (view === 1) grid.resize(); };
  show();
  const top = h('div', 'r track-top');
  top.append(instBtn, h('span', 'spacer'), switcher);

  let shownBar = -1;
  const frame = () => {
    const t = T();
    if (bar > t.bars - 1) bar = t.bars - 1;
    // follow the playhead unless you just picked a bar yourself
    if (seq.playing && performance.now() - barTouched > 4000) {
      const b = Math.max(0, seq.beat) % (t.bars * 4);
      bar = Math.floor(b / 4);
    }
    if (bar !== shownBar) { shownBar = bar; barCtl.update(); }
    if (view === 1 && sui.tabs[sui.tabIndex]?.id === 'track') grid.draw();
  };
  return { elements: [top, setup, pattern], frame };
}

/** The step grid, drawn on a canvas (fast with many cells). */
class PatternGrid {
  constructor({ session, seq, getBar }) {
    this.session = session;
    this.seq = seq;
    this.getBar = getBar;
    this.el = h('div', 'pattern');
    this.el.dataset.control = '';
    this.canvas = h('canvas');
    this.el.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d');
    this.scroll = 0;
    this.rowH = 26;
    this.labelW = 78;
    new ResizeObserver(() => this.resize()).observe(this.el);
    this.bind();
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  /** The rows: drum sounds, or pitches (high at the top). */
  lanes() {
    const t = this.session.selected;
    if (t.kind === 'drums') return DRUM_NAMES.map((name, i) => ({ note: 36 + i, label: name }));
    let lo = 48 + t.root, hi = lo + 24;
    for (const e of t.events) { lo = Math.min(lo, e.note); hi = Math.max(hi, e.note); }
    const scale = SCALES[t.scale] ?? SCALES.Minor;
    const out = [];
    for (let n = hi; n >= lo; n--) out.push({ note: n, label: `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`, inScale: scale.includes(((n - t.root) % 12 + 12) % 12), c: n % 12 === 0 });
    return out;
  }

  geometry() {
    const lanes = this.lanes();
    const colW = (this.w - this.labelW) / 16;
    const maxScroll = Math.max(0, lanes.length * this.rowH - this.h);
    this.scroll = Math.min(maxScroll, Math.max(0, this.scroll));
    return { lanes, colW, maxScroll };
  }

  draw() {
    if (!this.w) return;
    const g = this.g, w = this.w, hgt = this.h;
    const t = this.session.selected;
    const { lanes, colW } = this.geometry();
    const bar = this.getBar();
    const rowH = this.rowH;
    g.clearRect(0, 0, w, hgt);
    g.font = '11px "IBM Plex Mono", monospace';
    g.textBaseline = 'middle';
    // rows
    lanes.forEach((ln, r) => {
      const y = r * rowH - this.scroll;
      if (y > hgt || y + rowH < 0) return;
      g.fillStyle = ln.inScale === false ? '#080808' : (r % 2 ? '#0e0e0e' : '#111110');
      g.fillRect(this.labelW, y, w - this.labelW, rowH - 1);
      g.fillStyle = ln.c ? '#c9c6bf' : '#6f6d68';
      g.fillText(ln.label, 6, y + rowH / 2);
    });
    // beat lines
    for (let c = 0; c <= 16; c++) {
      g.fillStyle = c % 4 === 0 ? '#2e2e2d' : '#1a1a19';
      g.fillRect(Math.round(this.labelW + c * colW), 0, 1, hgt);
    }
    // playhead
    if (this.seq.playing && this.seq.beat >= 0) {
      const b = this.seq.beat % (t.bars * 4);
      if (Math.floor(b / 4) === bar) {
        const c = Math.floor((b % 4) / STEP);
        g.fillStyle = 'rgba(255,90,31,0.12)';
        g.fillRect(this.labelW + c * colW, 0, colW, hgt);
      }
    }
    // notes
    const index = new Map(lanes.map((ln, i) => [ln.note, i]));
    for (const e of t.events) {
      if (e.t < bar * 4 - 1e-6 || e.t >= bar * 4 + 4 - 1e-6) continue;
      const r = index.get(e.note);
      if (r == null) continue;
      const c = (e.t - bar * 4) / STEP;
      const span = Math.max(0.6, Math.min(16 - c, e.dur / STEP));
      const x = this.labelW + c * colW + 2, y = r * rowH - this.scroll + 3;
      g.fillStyle = '#EEEBE4';
      g.fillRect(x, y, Math.max(4, span * colW - 4), rowH - 7);
    }
    // a hairline at the top when there are more rows above
    if (this.scroll > 0) { g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(this.labelW, 0, w - this.labelW, 1); }
  }

  bind() {
    let d = null;
    const el = this.el;
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      d = { id: e.pointerId, x: e.clientX, y: e.clientY, scroll: this.scroll, moved: false };
    });
    el.addEventListener('pointermove', e => {
      if (!d || e.pointerId !== d.id) return;
      if (Math.abs(e.clientY - d.y) > 6) d.moved = true;
      if (d.moved) { this.scroll = d.scroll - (e.clientY - d.y); this.draw(); }
    });
    const end = e => {
      if (!d || e.pointerId !== d.id) return;
      const tap = !d.moved && e.type === 'pointerup' && Math.abs(e.clientX - d.x) < 8;
      d = null;
      if (!tap) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top + this.scroll;
      const { lanes, colW } = this.geometry();
      if (x < this.labelW) return;
      const c = Math.floor((x - this.labelW) / colW);
      const row = Math.floor(y / this.rowH);
      const ln = lanes[row];
      if (!ln || c < 0 || c > 15) return;
      const t = this.session.selected;
      const added = this.seq.toggleStep(t, this.getBar() * 4 + c * STEP, STEP, ln.note);
      // let you hear what you added
      if (added && t.inst) { t.inst.noteOn(ln.note, 0.8); t.inst.noteOff(ln.note, this.session.core.now + 0.2); }
      this.draw();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', e => { e.preventDefault(); this.scroll += e.deltaY; this.draw(); }, { passive: false });
  }
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
