// drums.js — synthesised drum kits (no samples): 808-style, Tight, Lo-fi.
//
// Every hit builds a few Web Audio nodes, plays, and lets them go:
//   kick / toms / conga — a sine whose pitch drops fast (the "thump")
//   snare  — a short tone for the body + filtered noise for the rattle
//   clap   — noise through a band-pass, in three quick bursts and a tail
//   hats / crash — six detuned square waves (a metallic cluster, as in the
//                  classic analog machines) through a high band-pass
//   rim, clave, cowbell — short pitched blips
// A kit is a set of tunings, decays and a "colour" stage: Lo-fi adds a
// coarse bit-crush and a dark filter.
//
//  hits → kit colour → filter (FILTER / RESO knobs) → effects → level → track gain
//
// Pads and MIDI drum pads send notes 36–51 (one per sound, as most pad
// controllers do); other notes wrap onto the 16 sounds.

import { Effects } from './effects.js';
import { smooth } from './dsp.js';

export const DRUM_NAMES = [
  'Kick', 'Snare', 'Clap', 'Rim',
  'Closed hat', 'Open hat', 'Shaker', 'Crash',
  'Low tom', 'Mid tom', 'High tom', 'Conga',
  'Cowbell', 'Clave', 'Boom', 'Zap',
];
export const DRUM_SHORT = ['KICK', 'SNARE', 'CLAP', 'RIM', 'C.HAT', 'O.HAT', 'SHAKE', 'CRASH', 'TOM L', 'TOM M', 'TOM H', 'CONGA', 'BELL', 'CLAVE', 'BOOM', 'ZAP'];

export const KITS = {
  '808': { name: '808 Kit', tune: 1, decay: 1.25, kick: [120, 44, 0.07], snap: 0.7, crush: 0, tone: 18000 },
  tight: { name: 'Tight Kit', tune: 1.18, decay: 0.6, kick: [170, 52, 0.045], snap: 1, crush: 0, tone: 18000 },
  lofi: { name: 'Lo-fi Kit', tune: 0.92, decay: 0.9, kick: [110, 48, 0.06], snap: 0.8, crush: 1, tone: 5200 },
};
export const KIT_IDS = Object.keys(KITS);

export const drumIndex = note => (note >= 36 && note <= 51 ? note - 36 : (((note - 48) % 16) + 16) % 16);

export class DrumMachine {
  constructor(core, store, kit, out) {
    this.core = core;
    this.ctx = core.ctx;
    this.store = store;
    this.p = store.p;
    this.kind = 'drums';
    this.kitId = KITS[kit] ? kit : '808';
    this.voices = [];               // kept for the same interface as SynthEngine
    this.hits = new Float64Array(16).fill(-1); // when each sound last started (for pad lights)
    this.live = new Set();          // sources still playing or scheduled
    this.openHat = null;
    const ctx = this.ctx;
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    this.bus = g(0.9);
    this.colorIn = g();
    this.crush = ctx.createWaveShaper();
    this.crush.curve = crushCurve(14);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.fx = new Effects(ctx, this.p);
    this.level = g(this.volumeGain());
    this.bus.connect(this.colorIn);
    this.wireColor();
    this.tone.connect(this.filter).connect(this.fx.input);
    this.fx.output.connect(this.level).connect(out);
    this.applyFilter(true);
    this.unsub = store.on(id => this.apply(id));
  }

  get kit() { return KITS[this.kitId]; }
  get ready() { return this.core.ready; }
  get now() { return this.core.now; }
  volumeGain() { return Math.pow(this.p.volume, 2) * 1.4; }

  setKit(id) {
    if (!KITS[id]) return;
    this.kitId = id;
    this.wireColor();
  }

  wireColor() {
    this.colorIn.disconnect();
    if (this.kit.crush) this.colorIn.connect(this.crush).connect(this.tone);
    else this.colorIn.connect(this.tone);
    this.tone.frequency.value = this.kit.tone;
  }

  applyFilter(immediate = false) {
    const p = this.p;
    const set = (param, v) => (immediate ? (param.value = v) : smooth(param, v, this.ctx, 0.02));
    set(this.filter.frequency, p.cutoff);
    set(this.filter.Q, p.resonance * p.resonance * 14);
  }

  apply(id) {
    if (id === 'volume') smooth(this.level.gain, this.volumeGain(), this.ctx, 0.03);
    else if (id === 'cutoff' || id === 'resonance') this.applyFilter();
    else this.fx.set(id);
  }

  dispose() {
    this.panic();
    this.unsub?.();
    setTimeout(() => this.level.disconnect(), 200);
  }

  // ---------- playing ----------

  noteOn(note, vel = 0.8, t = this.now) {
    t = Math.max(t, this.now);
    const i = drumIndex(note);
    this.hits[i] = t;
    this.play(i, vel, t);
    return null;
  }
  noteOff() { /* drums are one-shots */ }
  allNotesOff() { /* nothing held */ }

  /** Stop everything, including hits scheduled for later. */
  panic() {
    const t = this.now;
    for (const s of this.live) { try { s.stop(t); } catch { /* not started */ } }
    this.live.clear();
  }

  /** Sounds hit recently, as notes 36–51 (for the pad and key lights). */
  soundingNotes(t = this.now) {
    const s = new Set();
    for (let i = 0; i < 16; i++) if (this.hits[i] >= 0 && t >= this.hits[i] && t - this.hits[i] < 0.12) s.add(36 + i);
    return s;
  }

  // ---------- the sounds ----------

  src(node, t, stopAt) {
    node.start(t);
    node.stop(stopAt);
    this.live.add(node);
    node.onended = () => this.live.delete(node);
    return node;
  }

  env(t, peak, decay, attack = 0.001) {
    const e = this.ctx.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(peak, t + attack);
    e.gain.exponentialRampToValueAtTime(0.0005, t + attack + decay);
    e.connect(this.bus);
    return e;
  }

  noise(t, dur) {
    const n = this.ctx.createBufferSource();
    n.buffer = this.core.noiseBuf;
    n.loop = true;
    n.start(t, Math.random() * 1.5);
    n.stop(t + dur);
    this.live.add(n);
    n.onended = () => this.live.delete(n);
    return n;
  }

  filt(type, freq, q = 0.7) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  /** A sine (or other) tone whose pitch falls from f0 to f1. */
  drop(t, f0, f1, fall, decay, peak, type = 'sine') {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + fall);
    o.connect(this.env(t, peak, decay));
    this.src(o, t, t + decay + 0.05);
  }

  /** Six detuned squares: the metallic cluster behind hats and cymbals. */
  metal(t, decay, peak, hp = 7000) {
    const ctx = this.ctx;
    const e = this.env(t, peak, decay);
    const band = this.filt('bandpass', 10000 * this.kit.tune, 0.8);
    const high = this.filt('highpass', hp);
    band.connect(high).connect(e);
    for (const r of [2, 3, 4.16, 5.43, 6.79, 8.21]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 40 * r * this.kit.tune;
      o.connect(band);
      this.src(o, t, t + decay + 0.05);
    }
    return e;
  }

  play(i, vel, t) {
    const k = this.kit;
    const v = 0.25 + 0.75 * vel;
    const d = k.decay;
    const tn = k.tune;
    switch (i) {
      case 0: { // kick
        const [f0, f1, fall] = k.kick;
        this.drop(t, f0, f1, fall, 0.42 * d, 1.1 * v);
        const click = this.noise(t, 0.012);
        click.connect(this.filt('highpass', 2500)).connect(this.env(t, 0.25 * v * k.snap, 0.008));
        break;
      }
      case 1: { // snare
        this.drop(t, 240 * tn, 170 * tn, 0.05, 0.1 * d, 0.55 * v, 'triangle');
        const n = this.noise(t, 0.3 * d);
        n.connect(this.filt('highpass', 1200)).connect(this.filt('bandpass', 3200, 0.6)).connect(this.env(t, 0.8 * v, 0.18 * d));
        break;
      }
      case 2: { // clap: three quick bursts and a tail
        const bp = this.filt('bandpass', 1150 * tn, 1.4);
        const n = this.noise(t, 0.4);
        n.connect(bp);
        const e = this.ctx.createGain();
        e.gain.setValueAtTime(0, t);
        for (const o of [0, 0.011, 0.022]) {
          e.gain.setValueAtTime(0.9 * v, t + o);
          e.gain.exponentialRampToValueAtTime(0.06, t + o + 0.009);
        }
        e.gain.setValueAtTime(0.7 * v, t + 0.033);
        e.gain.exponentialRampToValueAtTime(0.0005, t + 0.033 + 0.2 * d);
        bp.connect(e).connect(this.bus);
        break;
      }
      case 3: { // rim
        this.drop(t, 1700 * tn, 1600 * tn, 0.01, 0.03, 0.45 * v, 'triangle');
        this.drop(t, 460 * tn, 440 * tn, 0.01, 0.04, 0.35 * v, 'sine');
        break;
      }
      case 4: { // closed hat — chokes the open hat, like a real one
        if (this.openHat) { const g = this.openHat.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, 0.008); this.openHat = null; }
        this.metal(t, 0.045 * Math.max(0.8, d * 0.8), 0.55 * v);
        break;
      }
      case 5: // open hat
        this.openHat = this.metal(t, 0.38 * d, 0.45 * v);
        break;
      case 6: { // shaker
        const n = this.noise(t, 0.15);
        n.connect(this.filt('bandpass', 6500, 1.5)).connect(this.env(t, 0.5 * v, 0.07 * d, 0.012));
        break;
      }
      case 7: { // crash
        this.metal(t, 1.4 * d, 0.32 * v, 5000);
        const n = this.noise(t, 1.6 * d);
        n.connect(this.filt('highpass', 6000)).connect(this.env(t, 0.25 * v, 1.2 * d));
        break;
      }
      case 8: this.drop(t, 130 * tn, 82 * tn, 0.18, 0.38 * d, 0.85 * v); break;   // low tom
      case 9: this.drop(t, 180 * tn, 118 * tn, 0.16, 0.32 * d, 0.8 * v); break;   // mid tom
      case 10: this.drop(t, 250 * tn, 170 * tn, 0.14, 0.28 * d, 0.75 * v); break; // high tom
      case 11: this.drop(t, 360 * tn, 300 * tn, 0.04, 0.17 * d, 0.7 * v); break;  // conga
      case 12: { // cowbell: two squares through a band-pass
        const e = this.env(t, 0.38 * v, 0.28 * d);
        const bp = this.filt('bandpass', 2600, 1.2);
        bp.connect(e);
        for (const f of [540, 800]) {
          const o = this.ctx.createOscillator();
          o.type = 'square';
          o.frequency.value = f * tn;
          o.connect(bp);
          this.src(o, t, t + 0.35 * d);
        }
        break;
      }
      case 13: this.drop(t, 2500 * tn, 2400 * tn, 0.01, 0.05, 0.5 * v); break;   // clave
      case 14: { // boom: a long sub kick, gently driven
        this.drop(t, 80, 38, 0.25, 1.3 * d, 1.1 * v);
        break;
      }
      case 15: this.drop(t, 2200 * tn, 70, 0.16, 0.2 * d, 0.55 * v, 'triangle'); break; // zap
    }
  }
}

/** A staircase curve: a coarse bit-crush for the Lo-fi kit. */
function crushCurve(steps) {
  const n = 4096, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.round(x * steps) / steps;
  }
  return c;
}
