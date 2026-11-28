// drums.ts — the drum machine: every sound is synthesised, no samples.
//
//  each hit → its own little patch → hit gain ─┐
//                                              ▼
//   kit bus:  drive → bit crush → tone (low-pass) ─┬────────────→ out
//                                                  └→ room ───────→ out
//
// HOW A HIT WORKS. Every time a pad is hit, we build a tiny patch for it
// (oscillators, noise, filters, envelopes), schedule it to start at audio
// time t and to stop when it has faded out, and then let it go. Web Audio
// nodes are cheap and one-shot, so that's the normal way to do drums.
//
// THE RECIPES, in short (the numbers come from kits.ts):
//   kick    a sine wave whose pitch starts high and drops fast (the "boom"),
//           plus a tiny burst of noise on top (the "click")
//   snare   two tones (the drum's body) + noise through a high-pass (the
//           snare wires)
//   clap    noise through a band-pass, retriggered 3× in quick succession
//           (several hands not quite together), then a short tail
//   hats    six square waves at clashing, non-musical frequencies — summed,
//           they sound metallic — through high filters; noise adds air
//   cymbal  the same metal, lower filters and a long tail
//   toms, congas  sines with a small pitch drop
//   cowbell two square waves a "wrong" interval apart through a band-pass
//   shaker  noise with a soft attack; clave, blip: short pure tones; zap: a
//           very fast pitch sweep
//
// ENVELOPES. Most sounds use: silent → quick rise → exponential fall
// (setTargetAtTime). DECAY is when it's ~35 dB down; we stop the sources a
// little later, when it's inaudible.

import type { AudioCore } from './core';
import { reverbImpulse, tanhCurve } from './dsp';
import { DRUM_NOTE, PAD_COUNT, padFor, type DrumDef, type KitBus } from './kits';
import { lengthMult, pitchMult, volumeGain, type KitStore } from './kit-store';

/** Rough loudness of each recipe, so a pad's `level` 1 means the same everywhere. */
const TYPE_GAIN: Record<DrumDef['type'], number> = {
  kick: 0.73, snare: 0.64, clap: 0.98, rim: 0.47, hat: 0.62, cymbal: 0.41, shaker: 0.39,
  tom: 0.74, cowbell: 0.39, perc: 0.55, clave: 0.27, tamb: 0.42, zap: 0.43, blip: 0.36,
};

/** Six frequency ratios with no simple relation to each other: they clash = metal. */
const METAL = [1, 1.4826, 1.8004, 2.5463, 2.6303, 3.8968];

interface Hit { pad: number; t: number; end: number; amp: GainNode; srcs: AudioScheduledSourceNode[]; choke: number }

/** A staircase curve: rounds every sample to one of 2^bits levels (lo-fi crunch). */
function crushCurve(bits: number): Float32Array<ArrayBuffer> {
  const steps = Math.pow(2, bits) / 2;
  const c = new Float32Array(4096);
  for (let i = 0; i < c.length; i++) {
    const x = (i / (c.length - 1)) * 2 - 1;
    c[i] = Math.round(x * steps) / steps;
  }
  return c;
}

export class DrumMachine {
  readonly kind = 'drums';
  private ctx: AudioContext;
  private input: GainNode;
  private driveIn: GainNode;
  private driveOut: GainNode;
  private crusher: WaveShaperNode;
  private lowpass: BiquadFilterNode;
  private roomSend: GainNode;
  private room: ConvolverNode | null = null;
  private roomSize = -1;
  private output: GainNode;
  private hits: Hit[] = [];
  private lastHit = new Float64Array(PAD_COUNT).fill(-10);
  private unsub: () => void;

  constructor(private core: AudioCore, private store: KitStore, out: AudioNode) {
    const ctx = (this.ctx = core.ctx!);
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.input = g();
    this.driveIn = g();
    const shaper = ctx.createWaveShaper();
    shaper.curve = tanhCurve();
    shaper.oversample = '2x';
    this.driveOut = g();
    this.crusher = ctx.createWaveShaper();
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.Q.value = 0.5;
    this.roomSend = g(0);
    this.output = g(0.9);
    this.input.connect(this.driveIn).connect(shaper).connect(this.driveOut).connect(this.crusher).connect(this.lowpass);
    this.lowpass.connect(this.output);
    this.lowpass.connect(this.roomSend);
    this.output.connect(out);
    this.applyBus(true);
    this.unsub = store.on(what => { if (what === 'kit') this.applyBus(); });
  }

  get now(): number { return this.core.now; }

  /** Set the kit's shared colour (drive, crunch, tone, room). */
  private applyBus(immediate = false): void {
    const b: KitBus = this.store.kit.bus;
    const t = this.ctx.currentTime;
    const to = (p: AudioParam, v: number) => {
      if (immediate) p.value = v;
      else { p.cancelScheduledValues(t); p.setTargetAtTime(v, t, 0.02); }
    };
    // Same trick as the synth's drive: push harder into the tanh curve, then
    // divide its 3× small-signal gain back out — quiet stays the same, peaks
    // get squashed (punch and grit, not just volume). With no drive a full
    // hit only reaches ~0.1 of the curve, where it's almost a straight line,
    // so soft and hard hits keep their difference.
    const pre = 0.1 + b.drive * 1.2;
    to(this.driveIn.gain, pre);
    to(this.driveOut.gain, (1 + b.drive * 1.5) / (pre * 3));
    this.crusher.curve = b.crush > 0 ? crushCurve(b.crush) : null; // null = pass through
    to(this.lowpass.frequency, b.tone);
    to(this.roomSend.gain, b.room * 0.7);
    if (b.room > 0 && Math.abs(b.size - this.roomSize) > 0.01) {
      // a new room: build it and swap (only when the kit changes)
      const conv = this.ctx.createConvolver();
      conv.buffer = reverbImpulse(this.ctx, b.size);
      this.roomSend.connect(conv).connect(this.output);
      const old = this.room;
      if (old) setTimeout(() => { try { this.roomSend.disconnect(old); old.disconnect(); } catch { /* gone */ } }, 300);
      this.room = conv;
      this.roomSize = b.size;
    }
  }

  // ---------- playing ----------

  noteOn(note: number, vel = 0.8, t = this.now): void { this.hit(padFor(note), vel, t); }
  noteOff(_note?: number, _t?: number): void { /* drums are one-shots: letting go changes nothing */ }
  allOff(): void { /* nothing is held */ }
  tempoChanged(): void { /* no synced effects */ }
  lowest(): number | null { return null; }

  /** Pads hit in the last ~140 ms (lights), as their notes. */
  sounding(now = this.now): Set<number> {
    const s = new Set<number>();
    this.lastHit.forEach((t, pad) => { if (t <= now && now < t + 0.14) s.add(DRUM_NOTE + pad); });
    return s;
  }

  /** Hit a pad at audio time t (vel 0..1). */
  hit(pad: number, vel: number, t = this.now): void {
    const ctx = this.ctx;
    t = Math.max(t, ctx.currentTime);
    const def = this.store.kit.pads[pad];
    const tw = this.store.s.tweaks[pad];
    if (!def || !tw) return;

    // a closed hat cuts off a ringing open hat (same choke group)
    if (def.choke) {
      for (const h of this.hits) {
        if (h.choke === def.choke && h.t < t && h.end > t) {
          h.amp.gain.setTargetAtTime(0, t, 0.006);
          h.end = Math.min(h.end, t + 0.05);
          for (const s of h.srcs) s.stop(h.end);
        }
      }
    }
    // too many at once (a very fast roll): drop the oldest
    if (this.hits.length > 48) this.kill(this.hits[0], t);

    // velocity: soft hits are quieter (a gentle curve, so soft still speaks)
    const level = TYPE_GAIN[def.type] * (def.level ?? 1) * volumeGain(tw) * (0.25 + 0.75 * Math.pow(vel, 1.4));
    const amp = ctx.createGain();
    amp.gain.value = level;
    amp.connect(this.input);
    const v = new Patch(ctx, this.core.noiseBuf, amp, t);
    build(v, def, def.f * pitchMult(tw), def.decay * lengthMult(tw));
    const end = v.end + 0.02;
    for (const s of v.srcs) s.stop(end);
    const h: Hit = { pad, t, end, amp, srcs: v.srcs, choke: def.choke ?? 0 };
    // when the patch has finished, unplug it so it can be garbage-collected
    v.srcs[0].onended = () => {
      amp.disconnect();
      const i = this.hits.indexOf(h);
      if (i >= 0) this.hits.splice(i, 1);
    };
    this.hits.push(h);
    this.lastHit[pad] = t;
  }

  private kill(h: Hit, t: number): void {
    h.amp.gain.cancelScheduledValues(t);
    h.amp.gain.setTargetAtTime(0, t, 0.004);
    h.end = Math.min(h.end, t + 0.03);
    for (const s of h.srcs) s.stop(h.end);
    const i = this.hits.indexOf(h);
    if (i >= 0) this.hits.splice(i, 1);
  }

  /** Silence everything now, including hits scheduled for later. */
  panic(): void {
    const t = this.now;
    for (const h of [...this.hits]) this.kill(h, t);
  }

  dispose(): void {
    this.panic();
    this.unsub();
    setTimeout(() => this.output.disconnect(), 200);
  }
}

// ---------- building blocks for one hit ----------

/** Helpers that create nodes for one hit, all starting at time t. */
class Patch {
  srcs: AudioScheduledSourceNode[] = [];
  end: number;
  constructor(readonly ctx: AudioContext, private noiseBuf: AudioBuffer, readonly out: AudioNode, readonly t: number) {
    this.end = t;
  }

  osc(type: OscillatorType, f: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, this.t);
    o.start(this.t);
    this.srcs.push(o);
    return o;
  }

  /** Looping white noise from a random point (so no two hits are identical). */
  noise(): AudioBufferSourceNode {
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    n.loop = true;
    n.start(this.t, Math.random() * (this.noiseBuf.duration - 0.2));
    this.srcs.push(n);
    return n;
  }

  filter(type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = Math.min(f, this.ctx.sampleRate * 0.45);
    b.Q.value = q;
    return b;
  }

  /**
   * An envelope: silent → peak in `attack` s → falls exponentially; `decay`
   * is when it's about 35 dB down (time constant decay/4). Returns the gain.
   */
  env(peak: number, attack: number, decay: number, at = this.t): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.setTargetAtTime(0, at + attack, decay / 4);
    g.connect(this.out);
    this.end = Math.max(this.end, at + attack + decay * 1.6);
    return g;
  }

  /** Pitch drop: start at f × sweep, glide down to f (time constant `bend`). */
  sweep(o: OscillatorNode, f: number, sweep: number, bend: number): void {
    o.frequency.setValueAtTime(f * sweep, this.t);
    o.frequency.setTargetAtTime(f, this.t, bend);
  }

  /** Six detuned square waves summed: the metallic core of hats and cymbals. */
  metal(f: number): GainNode {
    const sum = this.ctx.createGain();
    sum.gain.value = 1 / METAL.length;
    for (const r of METAL) this.osc('square', f * r).connect(sum);
    return sum;
  }
}

/** Build a pad's sound into the patch. f = frequency, d = decay (after your tweaks). */
function build(p: Patch, def: DrumDef, f: number, d: number): void {
  const tone = def.tone ?? 0.5;
  const noise = def.noise ?? 0;
  const t = p.t;
  switch (def.type) {
    case 'kick': {
      const o = p.osc('sine', f);
      p.sweep(o, f, def.sweep ?? 3, def.bend ?? 0.03);
      o.connect(p.env(1, 0.0015, d));
      // the click: a few ms of bright noise
      if (tone > 0) p.noise().connect(p.filter('highpass', 1500 + tone * 3500)).connect(p.env(0.25 + tone * 0.45, 0.0005, 0.012));
      break;
    }
    case 'snare': {
      // body: two tones (a drum skin rings at several frequencies)
      const bodyLvl = 1 - noise * 0.55;
      for (const m of [1, 1.62]) {
        const o = p.osc('triangle', f * m);
        p.sweep(o, f * m, 1.25, 0.015);
        o.connect(p.env(bodyLvl * (m === 1 ? 0.8 : 0.45), 0.001, d * 0.45));
      }
      // wires: high-passed noise, a bit longer
      p.noise().connect(p.filter('highpass', 900 + tone * 2400)).connect(p.filter('lowpass', 5000 + tone * 9000))
        .connect(p.env(0.3 + noise * 0.7, 0.001, d));
      break;
    }
    case 'clap': {
      const g = p.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      // three quick slaps, then the tail
      for (let k = 0; k < 3; k++) {
        const tk = t + k * 0.0105;
        g.gain.setValueAtTime(1.6, tk);
        g.gain.setTargetAtTime(0.1, tk + 0.0005, 0.0035);
      }
      const tail = t + 0.032;
      g.gain.setValueAtTime(1.4, tail);
      g.gain.setTargetAtTime(0, tail, d / 4);
      p.noise().connect(p.filter('bandpass', f, 1 + tone * 1.2)).connect(p.filter('highpass', 500)).connect(g).connect(p.out);
      p.end = tail + d * 1.6;
      break;
    }
    case 'rim': {
      const hp = p.filter('highpass', 300);
      p.osc('triangle', f).connect(hp);
      p.osc('sine', f * 2.75).connect(hp);
      hp.connect(p.env(0.9, 0.0005, d));
      p.noise().connect(p.filter('highpass', 2500)).connect(p.env(0.2 + tone * 0.4, 0.0003, 0.006));
      break;
    }
    case 'hat': {
      const metal = p.metal(f);
      const bp = p.filter('bandpass', 7000 + tone * 4000, 0.8);
      metal.connect(bp).connect(p.filter('highpass', 5500 + tone * 2500)).connect(p.env(3 * (1 - noise * 0.6), 0.0008, d));
      if (noise > 0) p.noise().connect(p.filter('highpass', 6000 + tone * 3000)).connect(p.env(noise * 0.6, 0.0008, d));
      break;
    }
    case 'cymbal': {
      const metal = p.metal(f);
      metal.connect(p.filter('bandpass', 4000 + tone * 5000, 0.6)).connect(p.filter('highpass', 3000 + tone * 3000))
        .connect(p.env(2.6 * (1 - noise * 0.5), 0.002, d));
      p.noise().connect(p.filter('highpass', 5000 + tone * 3000)).connect(p.env(0.15 + noise * 0.5, 0.002, d * 0.8));
      break;
    }
    case 'shaker': {
      p.noise().connect(p.filter('bandpass', f, 1.2)).connect(p.filter('highpass', f * 0.6)).connect(p.env(1.1, 0.008 + (1 - tone) * 0.01, d));
      break;
    }
    case 'tom': {
      const o = p.osc('sine', f);
      p.sweep(o, f, def.sweep ?? 1.5, def.bend ?? 0.04);
      o.connect(p.env(1, 0.001, d));
      if (noise > 0) p.noise().connect(p.filter('lowpass', f * 8)).connect(p.env(noise * 1.2, 0.0005, 0.04));
      break;
    }
    case 'cowbell': {
      const bp = p.filter('bandpass', f * (1.6 + tone * 2), 1.5);
      p.osc('square', f).connect(bp);
      p.osc('square', f * 1.48).connect(bp);
      // a sharp drop, then a ringing tail
      const g = p.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(1.3, t + 0.001);
      g.gain.setTargetAtTime(0.45, t + 0.001, 0.012);
      g.gain.setTargetAtTime(0, t + 0.04, d / 4);
      bp.connect(g).connect(p.out);
      p.end = t + 0.04 + d * 1.6;
      break;
    }
    case 'perc': {
      const o = p.osc('sine', f);
      p.sweep(o, f, def.sweep ?? 1.2, def.bend ?? 0.02);
      o.connect(p.env(1, 0.001, d));
      if (noise > 0) p.noise().connect(p.filter('bandpass', f * 4, 2)).connect(p.env(noise, 0.0005, 0.03));
      break;
    }
    case 'clave': {
      p.osc('triangle', f).connect(p.filter('bandpass', f, 4)).connect(p.env(2.2, 0.0005, d));
      break;
    }
    case 'zap': {
      const o = p.osc('sine', f);
      p.sweep(o, f, def.sweep ?? 15, def.bend ?? 0.02);
      o.connect(p.env(1, 0.001, d));
      break;
    }
    case 'tamb': {
      const metal = p.metal(f * 0.06);
      metal.connect(p.filter('highpass', 6000)).connect(p.env(1.6, 0.003, d));
      p.noise().connect(p.filter('bandpass', f, 0.9)).connect(p.env(0.7, 0.003, d * 0.8));
      break;
    }
    case 'blip': {
      p.osc('sine', f).connect(p.env(0.8, 0.002, d));
      p.osc('sine', f * 2).connect(p.env(0.2, 0.002, d * 0.5));
      break;
    }
  }
}
