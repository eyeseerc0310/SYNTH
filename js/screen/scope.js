// scope.js — the oscilloscope on its own small screen.
//
// Tap the scope to cycle its modes: XY · WAVE · SPECTRUM · OFF.
//
// XY — the left channel moves the beam sideways (X), the right channel moves
//   it up and down (Y), like vintage lab gear. A mono sound has L = R, which on
//   a real XY scope is only a diagonal line, so Y reads the right channel a
//   quarter-cycle (of the lowest note playing) later: a pure tone draws a
//   circle, richer waves draw loops, detune and chords make it turn and twist,
//   and silence leaves a small dot in the middle.
// WAVE — the classic trace, triggered on a rising zero-crossing so it stands
//   still instead of scrolling.
// SPECTRUM — clean bars, low notes on the left, high on the right.
//
// Clean look: one smooth, thin continuous line (a light 3-sample average,
// then thinned to a few hundred points), a soft blurred pass under one sharp
// pass, short persistence (each frame fades the last one a little), auto-gain
// that moves slowly so the figure keeps a steady size. The graticule (grid)
// lives on its own canvas underneath, so the fading never touches it.

import { midiToFreq } from '../audio/dsp.js';
import { textStrokes } from './vecfont.js';

export const SCOPE_MODES = ['xy', 'line', 'spectrum', 'off'];

/** A centred moving average of width 2w+1, read sample by sample. */
const smoother = w => arr => i => {
  let s = 0, c = 0;
  for (let k = i - w; k <= i + w; k++) if (k >= 0 && k < arr.length) { s += arr[k]; c++; }
  return c ? s / c : 0;
};
const MODE_NAMES = { xy: 'XY', line: 'WAVE', spectrum: 'SPECTRUM', off: 'OFF' };
const BEAM = '238,235,228';
const BOOT_TIME = 2.6;
const ease = k => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

export class Scope {
  constructor({ canvas, grid, label, engine, settings, lowestNote }) {
    this.canvas = canvas;
    this.gridCanvas = grid;
    this.label = label;
    this.g = canvas.getContext('2d');
    this.gg = grid.getContext('2d');
    this.engine = engine;
    this.settings = settings;
    this.lowestNote = lowestNote; // () → MIDI note or null
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.gain = 1;
    this.f0 = 220;
    this.on = false;
    this.bootStart = null;
    this.bars = new Float32Array(40);
    this.peaks = new Float32Array(40);
    this.w = 1; this.h = 1;
    this.lastFrame = 0;
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    canvas.parentElement.addEventListener('click', () => this.cycle());
    settings.addEventListener('change', e => {
      if (e.detail.key === 'scopeStyle') { this.drawGrid(); this.showLabel(); }
      if (e.detail.key === 'perfMode') this.resize();
    });
    this.resize();
    this.showLabel(true);
  }

  get mode() { return this.settings.get('scopeStyle'); }

  cycle() {
    if (!this.on || this.bootStart != null) return;
    const i = SCOPE_MODES.indexOf(this.mode);
    this.settings.set('scopeStyle', SCOPE_MODES[(i + 1) % SCOPE_MODES.length]);
  }

  showLabel(quiet = false) {
    this.label.textContent = MODE_NAMES[this.mode] ?? 'XY';
    if (quiet) return;
    this.label.classList.add('flash');
    clearTimeout(this.labelT);
    this.labelT = setTimeout(() => this.label.classList.remove('flash'), 1200);
  }

  /** Match both canvases to their real pixel size. */
  resize() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const perf = this.settings.get('perfMode');
    const dpr = perf ? 1 : Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, box.width);
    this.h = Math.max(1, box.height);
    this.ps = dpr;
    for (const c of [this.canvas, this.gridCanvas]) {
      c.width = Math.round(this.w * dpr);
      c.height = Math.round(this.h * dpr);
    }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.gg.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawGrid();
  }

  power(on) {
    this.on = on;
    this.g.clearRect(0, 0, this.w, this.h);
    this.bootStart = null;
    this.drawGrid();
  }

  /** Fade the trace canvas towards transparent (persistence). 1 = clear. */
  fade(amount) {
    const g = this.g;
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = `rgba(0,0,0,${amount})`;
    g.fillRect(0, 0, this.w, this.h);
    g.globalCompositeOperation = 'source-over';
  }

  /** One soft blurred pass, then one sharp line. */
  beam(path, bright = 1) {
    const g = this.g;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (!this.settings.get('perfMode')) {
      g.save();
      g.filter = 'blur(2.5px)';
      g.strokeStyle = `rgba(${BEAM},${0.45 * bright})`;
      g.lineWidth = 3;
      g.stroke(path);
      g.restore();
    }
    g.strokeStyle = `rgba(${BEAM},${0.95 * bright})`;
    g.lineWidth = 1.3;
    g.stroke(path);
  }

  dot(x, y, r = 2.2) {
    const g = this.g;
    g.fillStyle = `rgba(${BEAM},0.2)`;
    g.beginPath(); g.arc(x, y, r * 2.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = `rgba(${BEAM},1)`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  drawGrid() {
    const g = this.gg, w = this.w, h = this.h;
    g.clearRect(0, 0, w, h);
    if (!this.on || this.mode === 'off') return;
    const m = 10;
    let x0, y0, gw, gh, cols, rows;
    if (this.mode === 'xy') {
      const s = Math.min(w, h) - m * 2;
      x0 = (w - s) / 2; y0 = (h - s) / 2; gw = gh = s; cols = rows = 8;
    } else {
      x0 = m; y0 = m; gw = w - m * 2; gh = h - m * 2; cols = 10; rows = 8;
    }
    g.lineWidth = 1;
    g.strokeStyle = `rgba(${BEAM},0.07)`;
    g.beginPath();
    for (let i = 0; i <= cols; i++) { const x = Math.round(x0 + (i / cols) * gw) + 0.5; g.moveTo(x, y0); g.lineTo(x, y0 + gh); }
    for (let j = 0; j <= rows; j++) { const y = Math.round(y0 + (j / rows) * gh) + 0.5; g.moveTo(x0, y); g.lineTo(x0 + gw, y); }
    g.stroke();
    if (this.mode === 'spectrum') return;
    g.strokeStyle = `rgba(${BEAM},0.15)`;
    g.beginPath();
    const cx = Math.round(x0 + gw / 2) + 0.5, cy = Math.round(y0 + gh / 2) + 0.5;
    g.moveTo(cx, y0); g.lineTo(cx, y0 + gh); g.moveTo(x0, cy); g.lineTo(x0 + gw, cy);
    for (let x = x0; x <= x0 + gw + 0.1; x += gw / cols / 5) { g.moveTo(x, cy - 2); g.lineTo(x, cy + 2); }
    for (let y = y0; y <= y0 + gh + 0.1; y += gh / rows / 5) { g.moveTo(cx - 2, y); g.lineTo(cx + 2, y); }
    g.stroke();
  }

  frame(now) {
    if (!this.on) return;
    if (this.bootStart != null) { this.drawBoot(now); return; }
    const mode = this.mode;
    const still = this.reduced.matches;
    if (still && now - this.lastFrame < 250) return; // reduced motion: a few still frames
    this.lastFrame = now;
    if (mode === 'off' || !this.engine.analyserL) { this.fade(1); return; }
    // short persistence: fade most of the last frame away
    this.fade(still ? 1 : this.settings.get('perfMode') ? 0.6 : 0.42);
    if (mode === 'xy') this.traceXY();
    else if (mode === 'line') this.traceLine();
    else this.traceSpectrum();
  }

  /** Period of the lowest note sounding, in samples. */
  period(sr) {
    const n = this.lowestNote();
    if (n != null) this.f0 = midiToFreq(n);
    return Math.max(16, sr / this.f0);
  }

  /** Smooth gain: grows slowly, shrinks fast enough that loud hits never overflow. */
  autoGain(peak, fill = 0.82, max = 8) {
    const target = Math.min(max, fill / Math.max(peak, fill / max));
    const k = target < this.gain ? 0.25 : 0.06;
    this.gain += (target - this.gain) * k;
    return this.gain;
  }

  traceXY() {
    const L = this.engine.readL(), R = this.engine.readR();
    const n = L.length;
    const sr = this.engine.ctx.sampleRate;
    const per = this.period(sr);
    const d = Math.round(per / 4);                       // quarter-cycle for Y
    const span = Math.min(n - d - 2, Math.max(256, Math.round(per * 2.02)));
    const start = n - span;
    let peak = 0;
    for (let i = start; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i - d]));
    const cx = this.w / 2, cy = this.h / 2;
    if (peak < 0.004) { this.gain += (1 - this.gain) * 0.05; this.dot(cx, cy); return; }
    const gain = this.autoGain(peak);
    const r = (Math.min(this.w, this.h) - 24) / 2;
    const step = Math.max(1, Math.floor(span / 700));     // ≤ 700 points
    // smoothing window follows the pitch (≈ 1/28 of a cycle): it irons out
    // the fizz and ringing without rounding off the shape
    const sm = smoother(Math.max(1, Math.min(12, Math.round(per / 28))));
    const sx = sm(L), sy = sm(R);
    const path = new Path2D();
    let first = true;
    for (let i = start + 1; i < n - 1; i += step) {
      const x = sx(i);
      const y = sy(i - d);
      const px = cx + Math.max(-1.05, Math.min(1.05, x * gain)) * r;
      const py = cy - Math.max(-1.05, Math.min(1.05, y * gain)) * r;
      if (first) { path.moveTo(px, py); first = false; } else path.lineTo(px, py);
    }
    this.beam(path);
  }

  traceLine() {
    const L = this.engine.readL();
    const n = L.length;
    const per = this.period(this.engine.ctx.sampleRate);
    const span = Math.min(n / 2, Math.max(256, Math.round(per * 2)));
    // find a rising zero-crossing (with a little hysteresis) so the wave stands still
    let peak = 0;
    for (let i = n - span * 2; i < n; i++) peak = Math.max(peak, Math.abs(L[i]));
    const cy = this.h / 2;
    if (peak < 0.004) {
      const p = new Path2D(); p.moveTo(10, cy); p.lineTo(this.w - 10, cy);
      this.beam(p, 0.6);
      return;
    }
    // Trigger on a heavily smoothed copy (close to the fundamental, which has
    // one low point per cycle): find the newest cycle's lowest point, then the
    // first rising zero-crossing after it. Locking to the same spot in every
    // cycle makes the trace stand still, even with detuned or rich waves.
    const sl = smoother(Math.max(1, Math.min(12, Math.round(per / 28))))(L);
    const fund = smoother(Math.max(2, Math.round(per / 5)))(L);
    const from = n - span - 2;
    const back = Math.max(2, from - Math.round(per * 1.2));
    let lo = from, loV = Infinity;
    for (let i = from; i > back; i -= 2) { const v = fund(i); if (v < loV) { loV = v; lo = i; } }
    let trig = lo;
    for (let i = lo; i < from; i++) if (fund(i - 1) < 0 && fund(i) >= 0) { trig = i; break; }
    if (trig + span >= n - 1) trig = from;
    const gain = this.autoGain(peak, 0.8, 8);
    const amp = this.h / 2 - 14;
    const step = Math.max(1, Math.floor(span / 600));
    const path = new Path2D();
    for (let k = 0, i = trig; k < span; k += step, i += step) {
      const v = sl(i) * gain;
      const x = 10 + (k / span) * (this.w - 20);
      const y = cy - Math.max(-1.05, Math.min(1.05, v)) * amp;
      k ? path.lineTo(x, y) : path.moveTo(x, y);
    }
    this.beam(path);
  }

  traceSpectrum() {
    const f = this.engine.readSpectrum();
    const g = this.g;
    this.fade(1);
    const N = this.bars.length;
    const nyq = this.engine.ctx.sampleRate / 2;
    const bin = hz => Math.min(f.length - 1, Math.round((hz / nyq) * f.length));
    const m = 10, w = this.w - m * 2, h = this.h - m * 2;
    const bw = w / N;
    const path = new Path2D();
    for (let i = 0; i < N; i++) {
      const a = 40 * Math.pow(16000 / 40, i / N), b = 40 * Math.pow(16000 / 40, (i + 1) / N);
      let v = -140;
      for (let k = bin(a); k <= bin(b); k++) v = Math.max(v, f[k]);
      const lvl = Math.max(0, Math.min(1, (v + 90) / 80)); // −90 dB … −10 dB
      this.bars[i] += (lvl - this.bars[i]) * (lvl > this.bars[i] ? 0.5 : 0.15);
      this.peaks[i] = Math.max(this.peaks[i] - 0.006, this.bars[i]);
      const x = m + i * bw + 1.5, bh = Math.max(1, this.bars[i] * h);
      path.rect(x, m + h - bh, bw - 3, bh);
      g.fillStyle = `rgba(${BEAM},0.75)`;
      g.fillRect(x, m + h - this.peaks[i] * h - 2, bw - 3, 1.5);
    }
    g.fillStyle = `rgba(${BEAM},0.22)`;
    g.fill(path);
    g.strokeStyle = `rgba(${BEAM},0.8)`;
    g.lineWidth = 1;
    g.stroke(path);
  }

  // ---------- boot: the dot traces the device name ----------

  boot(name, onDone) {
    this.onBootDone = onDone;
    const { strokes, width, height } = textStrokes(name);
    const u = Math.min((this.w * 0.78) / width, (this.h * 0.22) / height);
    const ox = (this.w - width * u) / 2, oy = (this.h - height * u) / 2;
    this.bootStrokes = strokes.map(s => s.map(([x, y]) => [ox + x * u, oy + y * u]));
    this.bootLen = 0;
    for (const s of this.bootStrokes) for (let i = 1; i < s.length; i++) this.bootLen += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
    this.bootStart = performance.now();
  }

  drawBoot(now) {
    const t = (now - this.bootStart) / 1000;
    const reduced = this.reduced.matches;
    this.fade(reduced ? 1 : 0.25);
    if (reduced) this.traceName(Infinity);
    else if (t < 0.3) this.dot(this.w / 2, this.h / 2, 2 * ease(t / 0.3));
    else if (t < 1.8) {
      const head = this.traceName(this.bootLen * ease((t - 0.3) / 1.5));
      if (head) this.dot(head[0], head[1], 2);
    } else if (t < 2.15) this.traceName(Infinity);
    if (t > (reduced ? 1.1 : BOOT_TIME)) {
      this.bootStart = null;
      this.fade(1);
      this.drawGrid();
      this.onBootDone?.();
    }
  }

  traceName(upTo) {
    const path = new Path2D();
    let left = upTo, head = null;
    for (const s of this.bootStrokes) {
      if (left <= 0) break;
      path.moveTo(s[0][0], s[0][1]);
      head = s[0];
      for (let i = 1; i < s.length && left > 0; i++) {
        const [ax, ay] = s[i - 1], [bx, by] = s[i];
        const len = Math.hypot(bx - ax, by - ay);
        const f = Math.min(1, left / len);
        head = [ax + (bx - ax) * f, ay + (by - ay) * f];
        path.lineTo(head[0], head[1]);
        left -= len;
      }
    }
    this.beam(path);
    return head;
  }

  get booting() { return this.bootStart != null; }
}
