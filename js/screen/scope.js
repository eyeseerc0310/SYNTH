// scope.js — the XY oscilloscope behind the screen.
//
// Like vintage lab gear (and "oscilloscope music"): the left channel moves
// the beam left/right (X), the right channel moves it up/down (Y). Where the
// beam has been keeps glowing for a moment (phosphor persistence).
//
// A mono sound has L = R, which on a real XY scope is just a diagonal line.
// So Y reads the right channel a quarter-cycle later than X (of the lowest
// note sounding), which is what a classic phase-shift network does: a pure
// tone draws a circle, richer waves draw loops and figures, chords and detune
// make the figure twist and spin, and silence collapses it to a dot. When the
// chorus or reverb make the channels differ, that shows up as extra motion.
//
// Drawing: the trace goes onto an offscreen "phosphor" canvas that is faded a
// little each frame (the trail), then copied onto a black screen with a faint
// graticule (the grid printed on a scope's glass).

import { midiToFreq } from '../audio/dsp.js';
import { textStrokes } from './vecfont.js';

export const SCREEN_W = 536;
export const SCREEN_H = 360;
const TABS_H = 58;

// Where the scope draws, and how bright, for each screen state.
const VIEWS = {
  band: { x: 0, y: 0, w: SCREEN_W, h: 122, a: 1 },                  // SOUND page: big, on top
  dim: { x: 0, y: 0, w: SCREEN_W, h: SCREEN_H - TABS_H, a: 0.13 },   // behind other pages
  boot: { x: 0, y: 0, w: SCREEN_W, h: SCREEN_H, a: 1 },
};
const BEAM = '238,235,228';
const BOOT_TIME = 2.7;

const ease = k => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

export class Scope {
  constructor(canvas, { engine, settings }) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.engine = engine;
    this.settings = settings;
    this.ph = document.createElement('canvas');
    this.pg = this.ph.getContext('2d');
    this.L = new Float32Array(2048);
    this.R = new Float32Array(2048);
    this.gain = 1;
    this.f0 = 220;
    this.on = false;
    this.bootStart = null;
    this.onBootDone = null;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.cur = { ...VIEWS.band };
    this.from = { ...VIEWS.band };
    this.to = VIEWS.band;
    this.viewT = 0;
    this.lastStill = 0;
    this.deviceScale = 1;
    this.resize(1);
  }

  /** Match the canvas to its real pixel size (device scale × screen DPR). */
  resize(deviceScale = this.deviceScale) {
    this.deviceScale = deviceScale;
    const perf = this.settings.get('perfMode');
    const dpr = window.devicePixelRatio || 1;
    // Performance mode: lower resolution and no glow pass.
    const ps = perf ? Math.min(1, deviceScale) * 0.75 : Math.min(2, Math.max(1, deviceScale * dpr));
    this.ps = ps;
    for (const c of [this.canvas, this.ph]) {
      c.width = Math.round(SCREEN_W * ps);
      c.height = Math.round(SCREEN_H * ps);
    }
    this.g.setTransform(ps, 0, 0, ps, 0, 0);
    this.pg.setTransform(ps, 0, 0, ps, 0, 0);
  }

  /** 'band' (SOUND page) or 'dim' (behind controls); slides over ~180 ms. */
  setView(name) {
    const to = VIEWS[name];
    if (this.to === to) return;
    this.from = { ...this.cur };
    this.to = to;
    this.viewT = performance.now();
  }

  power(on) {
    this.on = on;
    this.pg.clearRect(0, 0, SCREEN_W, SCREEN_H);
    this.bootStart = on ? performance.now() : null;
  }

  get booting() { return this.bootStart != null; }

  frame(now) {
    const g = this.g;
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#050505';
    g.fillRect(0, 0, SCREEN_W, SCREEN_H);
    if (!this.on) return;

    if (this.bootStart != null) {
      this.drawBoot(now);
      return;
    }

    // ease the view rectangle between states
    const k = this.reduced.matches ? 1 : Math.min(1, (now - this.viewT) / 180);
    const e = ease(k);
    for (const key of ['x', 'y', 'w', 'h', 'a']) this.cur[key] = this.from[key] + (this.to[key] - this.from[key]) * e;
    const v = this.cur;

    const style = this.settings.get('scopeStyle');
    if (style === 'off') return;

    // Reduced motion: no trail, and only a few still frames a second.
    const still = this.reduced.matches;
    if (still && now - this.lastStill < 250) { this.composite(v, style); return; }
    this.lastStill = now;

    this.fade(still ? 1 : this.settings.get('perfMode') ? 0.5 : 0.3);
    if (this.engine.analyserL) {
      this.engine.analyserL.getFloatTimeDomainData(this.L);
      this.engine.analyserR.getFloatTimeDomainData(this.R);
      if (style === 'line') this.traceLine(v);
      else this.traceXY(v);
    }
    this.composite(v, style);
  }

  /** Dim what's on the phosphor (the trail). 1 = clear completely. */
  fade(amount) {
    const pg = this.pg;
    pg.globalCompositeOperation = 'destination-out';
    pg.fillStyle = `rgba(0,0,0,${amount})`;
    pg.fillRect(0, 0, SCREEN_W, SCREEN_H);
    pg.globalCompositeOperation = 'lighter';
  }

  /** Draw a path twice: a wide faint pass (the glow) and a thin bright one. */
  beam(path, bright = 1) {
    const pg = this.pg;
    pg.lineJoin = 'round';
    pg.lineCap = 'round';
    if (!this.settings.get('perfMode')) {
      pg.strokeStyle = `rgba(${BEAM},${0.1 * bright})`;
      pg.lineWidth = 4.5;
      pg.stroke(path);
    }
    pg.strokeStyle = `rgba(${BEAM},${0.85 * bright})`;
    pg.lineWidth = 1.25;
    pg.stroke(path);
  }

  dot(x, y, r = 1.8, bright = 1) {
    const pg = this.pg;
    pg.fillStyle = `rgba(${BEAM},${0.18 * bright})`;
    pg.beginPath(); pg.arc(x, y, r * 2.6, 0, Math.PI * 2); pg.fill();
    pg.fillStyle = `rgba(${BEAM},${bright})`;
    pg.beginPath(); pg.arc(x, y, r, 0, Math.PI * 2); pg.fill();
  }

  /** Lowest sounding note → the quarter-cycle delay for Y. */
  updatePitch() {
    const e = this.engine;
    let low = Infinity;
    for (const v of e.voices) if (v.soundingAt(e.now) || (!v.dead && v.relT != null)) low = Math.min(low, v.pitchNote ?? v.note);
    if (low !== Infinity) this.f0 = midiToFreq(low) * Math.pow(2, e.p.osc1Oct);
  }

  traceXY(v) {
    this.updatePitch();
    const sr = this.engine.ctx.sampleRate;
    const L = this.L, R = this.R, n = L.length;
    const d = Math.max(1, Math.min(900, Math.round(sr / (4 * this.f0))));
    const start = Math.max(d, n - 1400);
    let peak = 0;
    for (let i = start; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i - d]));
    // auto-gain, capped so near-silence stays a dot in the middle
    const target = Math.min(5, 0.9 / Math.max(peak, 0.9 / 5));
    this.gain += (target - this.gain) * 0.12;
    const r = (Math.min(v.w, v.h) - 16) / 2;
    const cx = v.x + v.w / 2, cy = v.y + v.h / 2;
    const lim = r * 1.08;
    const clampv = q => Math.max(-lim, Math.min(lim, q));
    if (peak < 0.004) { this.dot(cx, cy, 1.6, 0.9); return; }
    const path = new Path2D();
    for (let i = start; i < n; i++) {
      const x = cx + clampv(L[i] * this.gain * r);
      const y = cy - clampv(R[i - d] * this.gain * r);
      i === start ? path.moveTo(x, y) : path.lineTo(x, y);
    }
    this.beam(path);
  }

  traceLine(v) {
    const L = this.L, n = L.length;
    let start = 0;
    for (let i = 1; i < n / 2; i++) if (L[i - 1] < 0 && L[i] >= 0) { start = i; break; }
    const span = Math.min(n - start, 1024);
    let peak = 0;
    for (let i = start; i < start + span; i++) peak = Math.max(peak, Math.abs(L[i]));
    const target = Math.min(5, 0.9 / Math.max(peak, 0.9 / 5));
    this.gain += (target - this.gain) * 0.12;
    const cy = v.y + v.h / 2, amp = v.h / 2 - 10;
    const x0 = v.x + 12, w = v.w - 24;
    const path = new Path2D();
    for (let i = 0; i < span; i++) {
      const x = x0 + (i / (span - 1)) * w;
      const y = cy - Math.max(-1.05, Math.min(1.05, L[start + i] * this.gain)) * amp;
      i ? path.lineTo(x, y) : path.moveTo(x, y);
    }
    this.beam(path);
  }

  /** Graticule + phosphor onto the screen. */
  composite(v, style) {
    const g = this.g;
    g.globalAlpha = v.a;
    this.graticule(v, style);
    g.drawImage(this.ph, 0, 0, SCREEN_W, SCREEN_H);
    g.globalAlpha = 1;
  }

  graticule(v, style) {
    const g = this.g;
    g.lineWidth = 1;
    let x0, y0, w, h, cols, rows;
    if (style === 'line') {
      x0 = v.x + 12; y0 = v.y + 8; w = v.w - 24; h = v.h - 16; cols = 10; rows = 4;
    } else {
      const s = Math.min(v.w, v.h) - 16;
      x0 = v.x + (v.w - s) / 2; y0 = v.y + (v.h - s) / 2; w = h = s; cols = rows = 8;
    }
    g.strokeStyle = `rgba(${BEAM},0.07)`;
    g.beginPath();
    for (let i = 0; i <= cols; i++) { const x = Math.round(x0 + (i / cols) * w) + 0.5; g.moveTo(x, y0); g.lineTo(x, y0 + h); }
    for (let j = 0; j <= rows; j++) { const y = Math.round(y0 + (j / rows) * h) + 0.5; g.moveTo(x0, y); g.lineTo(x0 + w, y); }
    g.stroke();
    // centre axes with minor ticks, a little brighter
    g.strokeStyle = `rgba(${BEAM},0.14)`;
    g.beginPath();
    const cx = Math.round(x0 + w / 2) + 0.5, cy = Math.round(y0 + h / 2) + 0.5;
    g.moveTo(cx, y0); g.lineTo(cx, y0 + h); g.moveTo(x0, cy); g.lineTo(x0 + w, cy);
    const step = w / cols / 5;
    for (let x = x0; x <= x0 + w + 0.1; x += step) { g.moveTo(x, cy - 2); g.lineTo(x, cy + 2); }
    const stepY = h / rows / 5;
    for (let y = y0; y <= y0 + h + 0.1; y += stepY) { g.moveTo(cx - 2, y); g.lineTo(cx + 2, y); }
    g.stroke();
  }

  // ---------- boot: the dot traces the device name ----------

  boot(name, onDone) {
    this.bootName = name;
    this.onBootDone = onDone;
    const { strokes, width, height } = textStrokes(name);
    const u = Math.min((SCREEN_W * 0.72) / width, (SCREEN_H * 0.2) / height);
    const ox = (SCREEN_W - width * u) / 2, oy = (SCREEN_H - height * u) / 2;
    this.bootStrokes = strokes.map(s => s.map(([x, y]) => [ox + x * u, oy + y * u]));
    this.bootLen = 0;
    for (const s of this.bootStrokes) for (let i = 1; i < s.length; i++) this.bootLen += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
    this.bootStart = performance.now();
  }

  drawBoot(now) {
    const t = (now - this.bootStart) / 1000;
    const reduced = this.reduced.matches;
    const total = reduced ? 1.2 : BOOT_TIME;
    const cx = SCREEN_W / 2, cy = SCREEN_H / 2;
    this.fade(reduced ? 1 : 0.2);
    if (reduced) {
      this.traceName(Infinity);
    } else if (t < 0.35) {
      this.dot(cx, cy, 1.8, ease(t / 0.35));                       // the dot appears
    } else if (t < 1.85) {
      const head = this.traceName(this.bootLen * ease((t - 0.35) / 1.5)); // and writes the name
      if (head) this.dot(head[0], head[1], 2, 1);
    } else if (t < 2.2) {
      this.traceName(Infinity);                                     // holds it
    }                                                               // then lets it fade
    this.composite(VIEWS.boot, 'boot');
    if (t > total) {
      this.bootStart = null;
      this.pg.clearRect(0, 0, SCREEN_W, SCREEN_H);
      this.onBootDone?.();
    }
  }

  /** Draw the name's strokes up to a length along the path; returns the beam head. */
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
    this.beam(path, 1);
    return head;
  }
}
