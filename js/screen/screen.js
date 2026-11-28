// screen.js — the display. Draws the current mode's visual on a <canvas>,
// then the parameter strip, key-press ripples, messages and scanlines.
//
// Everything is drawn in a fixed 456×166 coordinate space and scaled to the
// real pixel size (device scale × devicePixelRatio), so lines stay crisp.

import { SCREEN as COL, DEVICE_NAME } from '../config.js';
import { text, line, alpha, ease } from './draw.js';
import * as play from './modes/play.js';
import * as synth from './modes/synth.js';
import * as filter from './modes/filter.js';
import * as env from './modes/env.js';
import * as lfo from './modes/lfo.js';
import * as fx from './modes/fx.js';
import * as arp from './modes/arp.js';
import * as preset from './modes/preset.js';
import * as boot from './modes/boot.js';

const VISUALS = { play, synth, filter, env, lfo, fx, arp, preset };
export const SCREEN_W = 456;
export const SCREEN_H = 166;
const VIS_H = 118;

export class Screen {
  constructor(canvas, deps) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    Object.assign(this, deps); // store, ui, engine, arp, presets, settings, panel, recorder
    this.on = false;
    this.bootStart = null;
    this.ripples = [];
    this.msg = null;
    this.wave = new Float32Array(2048);
    this.freq = new Uint8Array(1024);
    this.level = 0;
    this.last = performance.now();
    this.frameN = 0;
    this.pixelScale = 1;
    this.resize(1);
    requestAnimationFrame(t => this.loop(t));
  }

  resize(deviceScale) {
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    this.pixelScale = Math.max(1, deviceScale * dpr);
    this.canvas.width = Math.round(SCREEN_W * this.pixelScale);
    this.canvas.height = Math.round(SCREEN_H * this.pixelScale);
    // scanlines: a 1×3 pattern drawn once
    const sc = document.createElement('canvas');
    sc.width = 1; sc.height = 3;
    const sg = sc.getContext('2d');
    sg.fillStyle = 'rgba(0,0,0,0.22)';
    sg.fillRect(0, 2, 1, 1);
    this.scan = this.g.createPattern(sc, 'repeat');
  }

  power(on) {
    this.on = on;
    this.bootStart = on ? performance.now() : null;
    this.ripples = [];
    this.msg = null;
  }

  get booting() {
    return this.bootStart != null && (performance.now() - this.bootStart) / 1000 < boot.BOOT_TIME;
  }

  /** A short message in the middle of the screen. sticky = until cleared. */
  flash(textStr, { ms = 1400, color = COL.orange, sub = '', sticky = false } = {}) {
    this.msg = { text: textStr, sub, color, until: sticky ? Infinity : performance.now() + ms };
  }
  clearFlash() { this.msg = null; }

  /** Key-press pulse: x position 0..1 along the keybed. */
  ripple(pos, vel) {
    if (this.ripples.length > 24) this.ripples.shift();
    this.ripples.push({ pos, vel, born: performance.now() });
  }

  loop(now) {
    requestAnimationFrame(t => this.loop(t));
    const perf = this.settings.get('perfMode');
    this.frameN++;
    if (perf && this.frameN % 2) return; // 30 fps in performance mode
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    try { this.draw(now, dt, perf); } catch (err) { console.error(err); }
    this.panel?.frame();
  }

  draw(now, dt, perf) {
    const g = this.g;
    const ps = this.pixelScale;
    g.setTransform(ps, 0, 0, ps, 0, 0);
    g.globalAlpha = 1;
    g.shadowBlur = 0;
    g.fillStyle = COL.bg;
    g.fillRect(0, 0, SCREEN_W, SCREEN_H);

    const e = this.engine;
    const s = {
      w: SCREEN_W, h: VIS_H, fullH: SCREEN_H, dt, t: now / 1000, col: COL,
      p: this.store.p, glow: !perf, perf, pixelScale: ps,
      ctx: e.ctx, audioT: e.now, sampleRate: e.ctx ? e.ctx.sampleRate : 48000,
      wave: this.wave, freq: this.freq, level: 0,
      voices: e.voices, sounding: e.ctx ? e.soundingNotes() : new Set(),
      newestVoice: null, lfos: e.lfos || [], arp: this.arp, presets: this.presets,
    };

    if (!this.on) {
      text(g, s, 'PRESS POWER', SCREEN_W / 2, SCREEN_H / 2 + 3, { align: 'center', color: alpha(COL.cream, 0.13 + 0.06 * Math.sin(now / 600)), size: 8, blur: 0 });
      this.overlay(g);
      return;
    }

    if (this.booting) {
      boot.draw(g, s, (now - this.bootStart) / 1000 / boot.BOOT_TIME, DEVICE_NAME);
      this.overlay(g);
      return;
    }

    // audio data for the visuals
    if (e.analyser) {
      e.analyser.getFloatTimeDomainData(this.wave);
      e.analyser.getByteFrequencyData(this.freq);
      let sum = 0;
      for (let i = 0; i < this.wave.length; i += 4) sum += this.wave[i] * this.wave[i];
      const rms = Math.sqrt(sum / (this.wave.length / 4));
      this.level += (Math.min(1, rms * 4) - this.level) * Math.min(1, dt * 10);
    }
    s.level = this.level;
    for (let i = e.voices.length - 1; i >= 0; i--) {
      if (!e.voices[i].dead) { s.newestVoice = e.voices[i]; break; }
    }

    // mode visual, clipped to its area
    const mode = this.ui.state.mode;
    g.save();
    g.beginPath(); g.rect(0, 0, SCREEN_W, VIS_H); g.clip();
    VISUALS[mode].draw(g, s);
    this.drawRipples(g, s, now);
    g.restore();

    this.drawStrip(g, s);
    this.drawMessage(g, s, now);
    this.overlay(g);
  }

  drawRipples(g, s, now) {
    this.ripples = this.ripples.filter(r => now - r.born < 700);
    for (const r of this.ripples) {
      const k = (now - r.born) / 700;
      const x = 8 + r.pos * (SCREEN_W - 16);
      const rad = 4 + ease(k) * (22 + r.vel * 26);
      line(g, s, alpha(this.accent(), (1 - k) * 0.8), 1.2, 6);
      g.beginPath(); g.arc(x, VIS_H, rad, Math.PI, Math.PI * 2); g.stroke();
      g.shadowBlur = 0;
    }
  }

  accent() {
    return COL[this.panel?.accentName() || 'orange'] || COL.orange;
  }

  drawStrip(g, s) {
    const y0 = VIS_H;
    g.fillStyle = 'rgba(244,231,204,0.05)';
    g.fillRect(0, y0, SCREEN_W, SCREEN_H - y0);
    g.fillStyle = alpha(COL.cream, 0.25);
    g.fillRect(0, y0, SCREEN_W, 1);

    // info row: preset · flags · octave · velocity · bpm
    const ui = this.ui.state;
    const p = this.store.p;
    const name = (this.presets.current?.name || 'INIT').toUpperCase();
    text(g, s, name, 4, y0 + 11, { color: COL.cream, size: 8 });
    const flags = [];
    if (ui.shift) flags.push(['SHIFT', COL.mustard]);
    if (ui.hold) flags.push(['HOLD', COL.teal]);
    if (p.arpOn) flags.push(['ARP', COL.avocado]);
    if (this.recorder?.recording) {
      const sec = Math.floor(this.recorder.seconds);
      flags.push([`REC ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, COL.red]);
    }
    let fx = 150;
    for (const [f, c] of flags) {
      g.font = '8px "Silkscreen", monospace';
      const tw = g.measureText(f).width + 6;
      g.fillStyle = c;
      g.fillRect(fx, y0 + 4, tw, 9);
      text(g, s, f, fx + 3, y0 + 11, { color: COL.bg, blur: 0 });
      fx += tw + 3;
    }
    const oct = ui.octave;
    text(g, s, `OCT ${oct > 0 ? '+' : ''}${oct}  VEL ${ui.velocity}  BPM ${p.bpm}`, SCREEN_W - 4, y0 + 11, { align: 'right', color: alpha(COL.cream, 0.75) });

    // five knob slots, in knob colours
    const slots = this.panel ? this.panel.screenSlots() : [];
    const cw = SCREEN_W / 5;
    slots.forEach((sl, i) => {
      const x = i * cw + 4;
      const c = COL[sl.color];
      if (i) { g.fillStyle = alpha(COL.cream, 0.12); g.fillRect(i * cw, y0 + 17, 1, 28); }
      if (!sl.label) { text(g, s, '-', x, y0 + 29, { color: alpha(COL.cream, 0.2) }); return; }
      g.fillStyle = c;
      g.fillRect(x, y0 + 20, 3, 3);
      text(g, s, sl.label, x + 6, y0 + 25, { color: c, size: 8, blur: 3 });
      text(g, s, sl.value, x, y0 + 41, { color: sl.active ? COL.cream : alpha(COL.cream, 0.85), size: 11, blur: sl.active ? 7 : 2 });
    });
  }

  drawMessage(g, s, now) {
    const m = this.msg;
    if (!m) return;
    if (now > m.until) { this.msg = null; return; }
    g.font = '10px "Silkscreen", monospace';
    const tw = Math.max(g.measureText(m.text).width, m.sub ? m.sub.length * 5.4 : 0) + 24;
    const bh = m.sub ? 34 : 22;
    const x = (SCREEN_W - tw) / 2, y = (VIS_H - bh) / 2;
    g.fillStyle = 'rgba(13,9,7,0.92)';
    g.fillRect(x, y, tw, bh);
    line(g, s, m.color, 1, 8);
    g.strokeRect(x + 0.5, y + 0.5, tw - 1, bh - 1);
    g.shadowBlur = 0;
    text(g, s, m.text, SCREEN_W / 2, y + 15, { align: 'center', size: 10, color: m.color });
    if (m.sub) text(g, s, m.sub, SCREEN_W / 2, y + 27, { align: 'center', size: 8, color: alpha(COL.cream, 0.75) });
  }

  overlay(g) {
    // scanlines and a soft vignette, like a small CRT/VFD window
    g.fillStyle = this.scan;
    g.fillRect(0, 0, SCREEN_W, SCREEN_H);
    const v = g.createRadialGradient(SCREEN_W / 2, SCREEN_H / 2, SCREEN_H * 0.35, SCREEN_W / 2, SCREEN_H / 2, SCREEN_W * 0.62);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.45)');
    g.fillStyle = v;
    g.fillRect(0, 0, SCREEN_W, SCREEN_H);
  }
}
