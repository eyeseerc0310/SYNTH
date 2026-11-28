// lfo.js — a low-frequency oscillator that wobbles another parameter.
//
// The LFO outputs a slow wave between −1 and +1. Its `out` gain scales that
// to the right units for the target and connects to it:
//   PITCH  → engine pitch bus (cents)   — vibrato, sirens
//   FILTER → engine filter bus (cents)  — wah, wobble
//   AMP    → tremolo gain               — pulsing volume
//   PAN    → stereo panner              — sound moving left/right
//
// Sine/triangle/saw/square use a real OscillatorNode (its type can change
// while it runs). RANDOM is sample-and-hold: a ConstantSource jumps to a new
// random value each cycle, scheduled by the engine's clock (tick).

import { LFO_TARGETS, DIVS, beatsToSec } from '../params.js';

const TYPES = ['sine', 'triangle', 'sawtooth', 'square'];

export class LFO {
  constructor(engine, n) {
    this.e = engine;
    this.n = n;
    const ctx = engine.ctx;
    this.osc = ctx.createOscillator();
    this.oscGain = ctx.createGain();
    this.sh = ctx.createConstantSource();
    this.sh.offset.value = 0;
    this.shGain = ctx.createGain();
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.osc.connect(this.oscGain).connect(this.out);
    this.sh.connect(this.shGain).connect(this.out);
    this.osc.start();
    this.sh.start();
    this.dest = null;
    this.nextStep = 0;
    // For the screen: we track the phase ourselves (Web Audio doesn't expose it).
    this.phase = 0;
    this.lastT = ctx.currentTime;
    this.shValue = 0;
    this.configure(true);
  }

  key(k) { return this.e.p[`lfo${this.n}${k}`]; }

  /** Cycles per second, from free Hz or the BPM-synced division. */
  rate() {
    return this.key('Sync')
      ? 1 / beatsToSec(DIVS[this.key('Div')][1], this.e.p.bpm)
      : this.key('Rate');
  }

  configure(immediate = false) {
    const ctx = this.e.ctx;
    const t = ctx.currentTime;
    const shape = this.key('Shape');
    const random = shape === 4;
    if (!random) this.osc.type = TYPES[shape];
    this.oscGain.gain.setValueAtTime(random ? 0 : 1, t);
    this.shGain.gain.setValueAtTime(random ? 1 : 0, t);
    this.osc.frequency.setTargetAtTime(this.rate(), t, immediate ? 0.001 : 0.05);

    // Route to the target.
    const target = LFO_TARGETS[this.key('Target')];
    const dest = {
      PITCH: this.e.pitchBus, FILTER: this.e.filterBus,
      AMP: this.e.trem.gain, PAN: this.e.panner.pan,
    }[target];
    if (dest !== this.dest) {
      this.out.disconnect();
      this.out.connect(dest);
      this.dest = dest;
    }
    this.target = target;
    const d = this.key('Depth');
    const scale = {
      PITCH: d * d * 1200,  // up to ±1 octave; squared for fine vibrato at low depth
      FILTER: d * 3600,     // up to ±3 octaves of filter sweep
      AMP: d * 0.5,         // tremolo; the engine lowers the base gain to match
      PAN: d,
    }[target];
    this.out.gain.setTargetAtTime(scale, t, immediate ? 0.001 : 0.03);
  }

  /** Called by the engine clock: schedules sample-and-hold steps, tracks phase. */
  tick(now, ahead) {
    const r = this.rate();
    this.phase = (this.phase + (now - this.lastT) * r) % 1;
    this.lastT = now;
    if (this.key('Shape') !== 4) return;
    if (this.nextStep < now) this.nextStep = now;
    while (this.nextStep < now + ahead) {
      this.shValue = Math.random() * 2 - 1;
      this.sh.offset.setValueAtTime(this.shValue, this.nextStep);
      this.nextStep += 1 / r;
    }
  }
}
