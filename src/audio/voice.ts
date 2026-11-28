// voice.ts — one playing note.
//
//   osc 1 ─ gain ─┐
//   osc 2 ─ gain ─┤
//   sub   ─ gain ─┼─→ filter ─→ VCA ─→ the synth's voice bus
//   noise ─ gain ─┘
//
// • Pitch: each oscillator's `detune` (cents) = its own fixed offset
//   (detune spread, semitones, a little random drift) + the synth's shared
//   pitch bus (pitch bend, LFO, slow drift). AudioParams add up everything
//   connected to them, so one bus reaches every voice.
// • Filter: frequency = cutoff × key tracking; the filter envelope and a
//   filter LFO move its `detune`, so they sweep in octaves (1200 cents each).
// • VCA: the amp envelope moves its gain from 0 to the note's peak and back.
//
// Web Audio sources play once, so every note builds fresh nodes and drops
// them when it has faded out.

import { Envelope } from './envelope';
import { midiToFreq } from './dsp';
import { WAVES, type ParamId, type Params } from './params';

const FILTER_ENV_CENTS = 4800; // a full envelope amount sweeps 4 octaves

export interface VoiceHost {
  ctx: AudioContext;
  p: Params;
  noiseBuf: AudioBuffer;
  pitchBus: GainNode;
  filterBus: GainNode;
  voiceBus: GainNode;
  removeVoice(v: Voice): void;
}

export class Voice {
  relT: number | null = null; // when the release starts (may be in the future)
  dead = false;
  pitchNote: number;
  peak = 1;
  private o1: OscillatorNode;
  private o2: OscillatorNode;
  private sub: OscillatorNode;
  private noise: AudioBufferSourceNode;
  private g1: GainNode;
  private g2: GainNode;
  private gSub: GainNode;
  private gNoise: GainNode;
  private filter: BiquadFilterNode;
  private vca: GainNode;
  private ampEnv: Envelope;
  private fltEnv: Envelope;
  private drift1: number;
  private drift2: number;
  private started = false;

  constructor(private host: VoiceHost, public note: number, public vel: number, public t0: number, glideFrom: number | null) {
    const ctx = host.ctx;
    const p = host.p;
    this.pitchNote = note;
    // No two notes exactly in tune, like old analog synths (more with DRIFT).
    this.drift1 = (Math.random() * 2 - 1) * p.drift * 8;
    this.drift2 = (Math.random() * 2 - 1) * p.drift * 8;

    this.o1 = ctx.createOscillator();
    this.o2 = ctx.createOscillator();
    this.sub = ctx.createOscillator();
    this.sub.type = 'square';
    this.noise = ctx.createBufferSource();
    this.noise.buffer = host.noiseBuf;
    this.noise.loop = true;
    this.g1 = ctx.createGain();
    this.g2 = ctx.createGain();
    this.gSub = ctx.createGain();
    this.gNoise = ctx.createGain();
    this.filter = ctx.createBiquadFilter();
    this.vca = ctx.createGain();
    this.vca.gain.value = 0;

    this.o1.connect(this.g1).connect(this.filter);
    this.o2.connect(this.g2).connect(this.filter);
    this.sub.connect(this.gSub).connect(this.filter);
    this.noise.connect(this.gNoise).connect(this.filter);
    this.filter.connect(this.vca).connect(host.voiceBus);
    for (const o of [this.o1, this.o2, this.sub]) host.pitchBus.connect(o.detune);
    host.filterBus.connect(this.filter.detune);

    for (const id of ['osc1Wave', 'osc2Wave', 'oscMix', 'sub', 'noise', 'resonance'] as ParamId[]) this.update(id, t0, true);
    this.filter.type = 'lowpass';
    this.setDetunes(t0, true);
    const gliding = glideFrom != null && glideFrom !== note && p.glide > 0.001;
    this.setPitch(note, t0, !gliding, gliding ? glideFrom : null);

    this.ampEnv = new Envelope(this.vca.gain);
    this.fltEnv = new Envelope(this.filter.detune);
    this.trigger(vel, t0, true);

    for (const o of [this.o1, this.o2, this.sub]) o.start(t0);
    this.noise.start(t0, Math.random() * (host.noiseBuf.duration - 0.1));
    this.o1.onended = () => this.cleanup();
    this.started = true;
  }

  /** (Re)start both envelopes. fresh = from silence (else from where they are). */
  trigger(vel: number, t: number, fresh = false): void {
    const p = this.host.p;
    this.vel = vel;
    // softer touches are quieter, on a curve so soft notes stay audible
    this.peak = 0.35 + 0.65 * Math.pow(vel, 1.4);
    this.ampEnv.start(t, { from: fresh ? 0 : this.ampEnv.valueAt(t), peak: this.peak, sus: this.peak * p.ampS, A: p.ampA, D: p.ampD });
    const fPeak = p.filterEnv * FILTER_ENV_CENTS * (0.6 + 0.4 * vel);
    this.fltEnv.start(t, { from: fresh ? 0 : this.fltEnv.valueAt(t), peak: fPeak, sus: fPeak * p.filtS, A: p.filtA, D: p.filtD });
    this.relT = null;
  }

  /** Set the oscillator frequencies for a note, gliding if GLIDE is up. */
  setPitch(note: number, t: number, immediate = false, from: number | null = null): void {
    const p = this.host.p;
    this.pitchNote = note;
    const freqs = (n: number) => {
      const f = midiToFreq(n);
      return [f, f * Math.pow(2, p.osc2Oct), f / 2];
    };
    const to = freqs(note);
    const start = from != null ? freqs(from) : null;
    const glide = !immediate && p.glide >= 0.001;
    [this.o1.frequency, this.o2.frequency, this.sub.frequency].forEach((param, i) => {
      if (start) {
        param.setValueAtTime(start[i], t);
        if (glide) param.setTargetAtTime(to[i], t, p.glide / 3);
        else param.setValueAtTime(to[i], t);
        return;
      }
      param.cancelScheduledValues(t);
      if (glide) param.setTargetAtTime(to[i], t, p.glide / 3);
      else param.setValueAtTime(to[i], t);
    });
    this.setCutoff(t, immediate || !this.started);
  }

  /** Key tracking: the filter follows the note (1 = exactly, 0 = fixed). */
  setCutoff(t: number, immediate = false): void {
    const p = this.host.p;
    const f = Math.min(20000, p.cutoff * Math.pow(2, ((this.pitchNote - 60) / 12) * p.keyTrack));
    const fr = this.filter.frequency;
    fr.cancelScheduledValues(t);
    if (immediate) fr.setValueAtTime(f, t);
    else fr.setTargetAtTime(f, t, 0.012);
  }

  setDetunes(t: number, immediate = false): void {
    const p = this.host.p;
    const vals: [AudioParam, number][] = [
      [this.o1.detune, -p.detune / 2 + this.drift1],
      [this.o2.detune, p.detune / 2 + this.drift2 + p.osc2Semi * 100],
      [this.sub.detune, this.drift1],
    ];
    for (const [param, v] of vals) {
      param.cancelScheduledValues(t);
      if (immediate) param.setValueAtTime(v, t);
      else param.setTargetAtTime(v, t, 0.01);
    }
  }

  /** Apply a parameter change to this playing voice. */
  update(id: ParamId, t: number, immediate = false): void {
    const p = this.host.p;
    const set = (param: AudioParam, v: number) => {
      if (immediate) param.setValueAtTime(v, t);
      else { param.cancelScheduledValues(t); param.setTargetAtTime(v, t, 0.012); }
    };
    switch (id) {
      case 'osc1Wave': this.o1.type = WAVES[p.osc1Wave]; break;
      case 'osc2Wave': this.o2.type = WAVES[p.osc2Wave]; break;
      case 'oscMix':
        // equal-power crossfade: the level stays even through the middle
        set(this.g1.gain, Math.cos(p.oscMix * Math.PI / 2) * 0.6);
        set(this.g2.gain, Math.sin(p.oscMix * Math.PI / 2) * 0.6);
        break;
      case 'sub': set(this.gSub.gain, p.sub * 0.5); break;
      case 'noise': set(this.gNoise.gain, p.noise * p.noise * 0.45); break;
      case 'resonance':
        // Q of a low-pass is its resonant peak in dB; squared so the top of
        // the range is where it gets wild
        set(this.filter.Q, p.resonance * p.resonance * 20);
        break;
      case 'cutoff': case 'keyTrack': this.setCutoff(t, immediate); break;
      case 'osc2Oct': this.setPitch(this.pitchNote, t, true); break;
      case 'detune': case 'osc2Semi': this.setDetunes(t); break;
    }
  }

  /** Key released: start both release stages, then stop the sources. */
  release(t: number): void {
    if (this.relT != null || this.dead) return;
    const p = this.host.p;
    t = Math.max(t, this.t0);
    this.relT = t;
    this.ampEnv.release(t, p.ampR);
    this.fltEnv.release(t, p.filtR);
    this.stopAt(t + p.ampR * 1.6 + 0.08);
  }

  /** Voice stealing / stop: fade out in ~10 ms. */
  kill(t: number): void {
    if (this.dead) return;
    this.dead = true;
    if (this.relT == null) this.relT = t;
    this.ampEnv.quickStop(t);
    this.stopAt(t + 0.02);
  }

  private stopAt(t: number): void {
    for (const o of [this.o1, this.o2, this.sub, this.noise]) {
      try { o.stop(t); } catch { /* already stopped */ }
    }
  }

  private cleanup(): void {
    this.dead = true;
    try {
      for (const o of [this.o1, this.o2, this.sub]) this.host.pitchBus.disconnect(o.detune);
      this.host.filterBus.disconnect(this.filter.detune);
    } catch { /* already gone */ }
    this.vca.disconnect();
    this.host.removeVoice(this);
  }

  /** Is the note sounding at time t (for the key lights and the scope)? */
  soundingAt(t: number): boolean {
    return !this.dead && t >= this.t0 && (this.relT == null || t < this.relT);
  }
}
