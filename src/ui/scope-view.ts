// scope-view.ts — the oscilloscope (the SCOPE page, and the small one in the
// top bar).
//
// XY — the left channel moves the beam sideways (X), the right channel up and
//   down (Y), like vintage lab gear. A mono sound has L = R, which on a real
//   XY scope is only a diagonal line, so Y reads the right channel a quarter
//   of a cycle (of the lowest note playing) later — what a classic phase-
//   shift network does: a pure tone draws a circle, richer waves draw loops,
//   chords and detune make the figure turn, silence leaves a dot. Stereo
//   effects (chorus) make the channels really differ, and that shows too.
// WAVEFORM — the classic trace, triggered on the same point of every cycle
//   so it stands still instead of scrolling.
// SPECTRUM — clean bars, low notes on the left.
//
// Clean look: one thin continuous line (a light pitch-aware smoothing, then
// thinned to a few hundred points), a soft blurred pass under one sharp pass,
// short persistence (each frame fades the last one), and auto-gain that moves
// slowly so the figure keeps a steady size.

import { midiToFreq } from '../audio/dsp';

export type ScopeMode = 'xy' | 'wave' | 'spectrum';
export const SCOPE_MODES: ScopeMode[] = ['xy', 'wave', 'spectrum'];
export const SCOPE_NAMES: Record<ScopeMode, string> = { xy: 'XY', wave: 'WAVEFORM', spectrum: 'SPECTRUM' };

export interface ScopeSource {
  readonly ready: boolean;
  readonly sampleRate: number;
  readL(): Float32Array;
  readR(): Float32Array;
  readSpectrum(): Float32Array;
}

const BEAM = '241,238,232';

/** A centred moving average of width 2w+1, read sample by sample. */
const smoother = (w: number) => (a: Float32Array) => (i: number) => {
  let s = 0, c = 0;
  for (let k = i - w; k <= i + w; k++) if (k >= 0 && k < a.length) { s += a[k]; c++; }
  return c ? s / c : 0;
};

export class ScopeView {
  mode: ScopeMode = 'xy';
  private g: CanvasRenderingContext2D;
  private grid: HTMLCanvasElement | null;
  private gg: CanvasRenderingContext2D | null;
  private w = 1;
  private h = 1;
  private gain = 1;
  private f0 = 220;
  private bars = new Float32Array(40);
  private peaks = new Float32Array(40);
  private reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private last = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private src: ScopeSource,
    private lowest: () => number | null,
    private opts: { mini?: boolean; perf: () => boolean },
  ) {
    this.g = canvas.getContext('2d')!;
    // the big scope gets a separate canvas underneath for the grid, so the
    // fading trail never touches it
    if (!opts.mini) {
      this.grid = document.createElement('canvas');
      this.grid.className = 'scope-grid';
      canvas.before(this.grid);
      this.gg = this.grid.getContext('2d')!;
    } else {
      this.grid = null;
      this.gg = null;
    }
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width) return;
    const dpr = this.opts.perf() ? 1 : Math.min(2, devicePixelRatio || 1);
    this.w = r.width;
    this.h = r.height;
    for (const c of [this.canvas, this.grid]) {
      if (!c) continue;
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
    }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.gg?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawGrid();
  }

  setMode(m: ScopeMode): void {
    this.mode = m;
    this.drawGrid();
    this.fade(1);
  }

  clear(): void { this.fade(1); }

  private drawGrid(): void {
    const g = this.gg;
    if (!g) return;
    const { w, h } = this;
    g.clearRect(0, 0, w, h);
    const m = 12;
    let x0: number, y0: number, gw: number, gh: number, cols: number, rows: number;
    if (this.mode === 'xy') {
      const s = Math.min(w, h) - m * 2;
      x0 = (w - s) / 2; y0 = (h - s) / 2; gw = gh = s; cols = rows = 8;
    } else {
      x0 = m; y0 = m; gw = w - m * 2; gh = h - m * 2; cols = 10; rows = 6;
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

  /** Fade the trace towards transparent (the short persistence). 1 = clear. */
  private fade(amount: number): void {
    const g = this.g;
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = `rgba(0,0,0,${amount})`;
    g.fillRect(0, 0, this.w, this.h);
    g.globalCompositeOperation = 'source-over';
  }

  /** One soft blurred pass, then one sharp line. */
  private beam(path: Path2D): void {
    const g = this.g;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (!this.opts.perf()) {
      g.save();
      g.filter = this.opts.mini ? 'blur(1.5px)' : 'blur(2.5px)';
      g.strokeStyle = `rgba(${BEAM},0.45)`;
      g.lineWidth = this.opts.mini ? 2 : 3;
      g.stroke(path);
      g.restore();
    }
    g.strokeStyle = `rgba(${BEAM},0.95)`;
    g.lineWidth = this.opts.mini ? 1 : 1.3;
    g.stroke(path);
  }

  private dot(x: number, y: number, r: number): void {
    const g = this.g;
    g.fillStyle = `rgba(${BEAM},0.2)`;
    g.beginPath(); g.arc(x, y, r * 2.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = `rgba(${BEAM},1)`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  /** Period of the lowest note playing, in samples. */
  private period(): number {
    const n = this.lowest();
    if (n != null) this.f0 = midiToFreq(n);
    return Math.max(16, this.src.sampleRate / this.f0);
  }

  /** Grows slowly, shrinks fast enough that loud hits never overflow. */
  private autoGain(peak: number, fill = 0.82, max = 8): number {
    const target = Math.min(max, fill / Math.max(peak, fill / max));
    this.gain += (target - this.gain) * (target < this.gain ? 0.25 : 0.06);
    return this.gain;
  }

  draw(now: number): void {
    if (!this.src.ready) return;
    const still = this.reduced.matches;
    if ((still || (this.opts.mini && this.opts.perf())) && now - this.last < (still ? 250 : 66)) return;
    this.last = now;
    if (this.mode === 'spectrum' && !this.opts.mini) { this.spectrum(); return; }
    this.fade(still ? 1 : this.opts.perf() ? 0.6 : 0.42);
    if (this.mode === 'wave' && !this.opts.mini) this.wave();
    else this.xy();
  }

  private xy(): void {
    const L = this.src.readL(), R = this.src.readR();
    const n = L.length;
    const per = this.period();
    const d = Math.round(per / 4); // a quarter of a cycle for Y
    const span = Math.min(n - d - 2, Math.max(256, Math.round(per * 2.02)));
    const start = n - span;
    let peak = 0;
    for (let i = start; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i - d]));
    const cx = this.w / 2, cy = this.h / 2;
    if (peak < 0.004) { this.gain += (1 - this.gain) * 0.05; this.dot(cx, cy, this.opts.mini ? 1.4 : 2.2); return; }
    const gain = this.autoGain(peak);
    const r = (Math.min(this.w, this.h) - (this.opts.mini ? 8 : 26)) / 2;
    const pts = this.opts.mini || this.opts.perf() ? 240 : 700;
    const step = Math.max(1, Math.floor(span / pts));
    const sm = smoother(Math.max(1, Math.min(12, Math.round(per / 28))));
    const sx = sm(L), sy = sm(R);
    const path = new Path2D();
    let first = true;
    for (let i = start + 1; i < n - 1; i += step) {
      const px = cx + Math.max(-1.05, Math.min(1.05, sx(i) * gain)) * r;
      const py = cy - Math.max(-1.05, Math.min(1.05, sy(i - d) * gain)) * r;
      if (first) { path.moveTo(px, py); first = false; } else path.lineTo(px, py);
    }
    this.beam(path);
  }

  private wave(): void {
    const L = this.src.readL();
    const n = L.length;
    const per = this.period();
    const span = Math.min(n / 2, Math.max(256, Math.round(per * 2)));
    let peak = 0;
    for (let i = n - span * 2; i < n; i++) peak = Math.max(peak, Math.abs(L[i]));
    const cy = this.h / 2;
    if (peak < 0.004) {
      const p = new Path2D(); p.moveTo(12, cy); p.lineTo(this.w - 12, cy);
      this.beam(p);
      return;
    }
    // Trigger on a heavily smoothed copy (close to the fundamental, which has
    // one low point per cycle): the newest cycle's lowest point, then the
    // first rising zero-crossing after it — the same spot every frame.
    const sl = smoother(Math.max(1, Math.min(12, Math.round(per / 28))))(L);
    const fund = smoother(Math.max(2, Math.round(per / 5)))(L);
    const from = n - span - 2;
    const back = Math.max(2, from - Math.round(per * 1.2));
    let lo = from, loV = Infinity;
    for (let i = from; i > back; i -= 2) { const v = fund(i); if (v < loV) { loV = v; lo = i; } }
    let trig = lo;
    for (let i = lo; i < from; i++) if (fund(i - 1) < 0 && fund(i) >= 0) { trig = i; break; }
    if (trig + span >= n - 1) trig = from;
    const gain = this.autoGain(peak, 0.8);
    const amp = this.h / 2 - 16;
    const step = Math.max(1, Math.floor(span / (this.opts.perf() ? 240 : 600)));
    const path = new Path2D();
    for (let k = 0, i = trig; k < span; k += step, i += step) {
      const x = 12 + (k / span) * (this.w - 24);
      const y = cy - Math.max(-1.05, Math.min(1.05, sl(i) * gain)) * amp;
      k ? path.lineTo(x, y) : path.moveTo(x, y);
    }
    this.beam(path);
  }

  private spectrum(): void {
    const f = this.src.readSpectrum();
    const g = this.g;
    this.fade(1);
    const N = this.bars.length;
    const nyq = this.src.sampleRate / 2;
    const bin = (hz: number) => Math.min(f.length - 1, Math.round((hz / nyq) * f.length));
    const m = 12, w = this.w - m * 2, h = this.h - m * 2;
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
    g.fillStyle = `rgba(${BEAM},0.2)`;
    g.fill(path);
    g.strokeStyle = `rgba(${BEAM},0.8)`;
    g.lineWidth = 1;
    g.stroke(path);
  }
}
