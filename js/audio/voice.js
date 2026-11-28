// voice.js — one playing note.
//
// Signal path of a voice:
//
//   osc1 ─ gain1 ─┐
//   osc2 ─ gain2 ─┤
//   sub  ─ gainS ─┼─ drive in → tanh shaper → drive out → filter → VCA → voice bus
//   noise─ gainN ─┘
//
// • Pitch: each oscillator's `detune` (in cents) has a static part (detune
//   spread, octave, drift) plus the engine's shared pitch bus, which carries
//   pitch bend, vibrato, drift wander and LFOs. Because AudioParams add up
//   every connection into them, one bus reaches all voices.
// • Filter: frequency = cutoff × key tracking; the filter envelope and the
//   filter LFO move the filter's `detune` (cents), so they sweep it in octaves.
// • VCA: the amp envelope moves its gain from 0 to the note's peak and back.
//
// Web Audio source nodes play once, so every note builds fresh nodes and
// throws them away when it has faded out.

import { midiToFreq, setOscShape } from './dsp.js';
import { Envelope } from './envelope.js';
import { OSC_TYPES, FILTER_NODE_TYPES } from '../params.js';

const FILTER_ENV_CENTS = 4800; // full envelope amount = 4 octaves of sweep

export class Voice {
  constructor(engine, note, vel, t, glideFrom = null) {
    this.e = engine;
    this.note = note;
    this.vel = vel;
    this.t0 = t;
    this.relT = null;   // when release starts (may be in the future)
    this.dead = false;  // stolen or finished
    const ctx = engine.ctx;
    const p = engine.p;

    // Small fixed per-voice detune when "drift" is up: no two notes are
    // exactly in tune, like an old analog synth.
    this.drift1 = (Math.random() * 2 - 1) * p.drift * 10;
    this.drift2 = (Math.random() * 2 - 1) * p.drift * 10;

    // --- sources ---
    this.o1 = ctx.createOscillator();
    this.o2 = ctx.createOscillator();
    this.sub = ctx.createOscillator();
    this.sub.type = 'square';
    this.noise = ctx.createBufferSource();
    this.noise.buffer = engine.noiseBuf;
    this.noise.loop = true;

    // --- mixer ---
    this.g1 = ctx.createGain();
    this.g2 = ctx.createGain();
    this.gSub = ctx.createGain();
    this.gNoise = ctx.createGain();

    // --- drive (pre-filter saturation) ---
    this.driveIn = ctx.createGain();
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = engine.driveCurve;
    this.driveOut = ctx.createGain();

    // --- filter + VCA ---
    this.filter = ctx.createBiquadFilter();
    this.vca = ctx.createGain();
    this.vca.gain.value = 0;

    this.o1.connect(this.g1).connect(this.driveIn);
    this.o2.connect(this.g2).connect(this.driveIn);
    this.sub.connect(this.gSub).connect(this.driveIn);
    this.noise.connect(this.gNoise).connect(this.driveIn);
    this.driveIn.connect(this.shaper).connect(this.driveOut).connect(this.filter).connect(this.vca);
    this.vca.connect(engine.voiceBus);

    // Shared modulation buses (see the comment at the top).
    for (const o of [this.o1, this.o2, this.sub]) engine.pitchBus.connect(o.detune);
    engine.filterBus.connect(this.filter.detune);

    // Static settings from the current parameters.
    for (const id of ['osc1Shape', 'osc2Shape', 'oscMix', 'sub', 'noise', 'drive', 'filterType', 'resonance']) {
      this.update(id, t, true);
    }
    this.setDetunes(t, true);
    const gliding = glideFrom != null && glideFrom !== note && p.glide >= 0.001;
    this.setPitch(note, t, !gliding, gliding ? glideFrom : null);

    // Envelopes.
    this.ampEnv = new Envelope(this.vca.gain);
    this.fltEnv = new Envelope(this.filter.detune);
    this.trigger(vel, t, true);

    // Start the sources. The noise starts at a random point in its loop so
    // notes don't share the same hiss.
    for (const o of [this.o1, this.o2, this.sub]) o.start(t);
    this.noise.start(t, Math.random() * (engine.noiseBuf.duration - 0.1));
    this.o1.onended = () => this.cleanup();
    this.started = true;
  }

  /** (Re)start both envelopes. `fresh` = first trigger (start from silence). */
  trigger(vel, t, fresh = false) {
    const p = this.e.p;
    this.vel = vel;
    // Velocity sensitivity: at 0 every note has the same level; at 1 the
    // level follows how hard you play (curved, so soft notes stay audible).
    const ampPeak = (1 - p.velAmp) + p.velAmp * Math.pow(vel, 1.3);
    this.peak = ampPeak;
    this.ampEnv.start(t, {
      from: fresh ? 0 : this.ampEnv.valueAt(t),
      peak: ampPeak, sus: ampPeak * p.ampS, A: p.ampA, D: p.ampD,
    });
    const fScale = (1 - p.velFilter) + p.velFilter * vel;
    const fPeak = p.filterEnv * FILTER_ENV_CENTS * fScale;
    this.fltEnv.start(t, {
      from: fresh ? 0 : this.fltEnv.valueAt(t),
      peak: fPeak, sus: fPeak * p.filtS, A: p.filtA, D: p.filtD,
    });
    this.relT = null;
  }

  /** Set the oscillator frequencies for a note (gliding if glide is on). */
  setPitch(note, t, immediate = false, from = null) {
    const p = this.e.p;
    this.pitchNote = note;
    const freqs = n => {
      const f = midiToFreq(n);
      return [f * Math.pow(2, p.osc1Oct), f * Math.pow(2, p.osc2Oct), f * Math.pow(2, p.osc1Oct - 1)];
    };
    const to = freqs(note);
    const start = from != null ? freqs(from) : null;
    const glide = !immediate && p.glide >= 0.001;
    [this.o1.frequency, this.o2.frequency, this.sub.frequency].forEach((param, i) => {
      if (start) {
        // New note gliding in from the previous one.
        param.setValueAtTime(start[i], t);
        if (glide) param.setTargetAtTime(to[i], t, p.glide / 3);
        else param.setValueAtTime(to[i], t);
        return;
      }
      param.cancelScheduledValues(t);
      if (glide) param.setTargetAtTime(to[i], t, p.glide / 3);
      else param.setValueAtTime(to[i], t);
    });
    // Key tracking: the cutoff follows the note (1 = exactly, 0 = fixed).
    this.setCutoff(t, immediate || !this.started);
  }

  setCutoff(t, immediate = false) {
    const p = this.e.p;
    const track = Math.pow(2, ((this.pitchNote - 60) / 12) * p.keyTrack);
    const f = Math.min(20000, p.cutoff * track);
    const fr = this.filter.frequency;
    fr.cancelScheduledValues(t);
    if (immediate) fr.setValueAtTime(f, t);
    else fr.setTargetAtTime(f, t, 0.012);
  }

  setDetunes(t, immediate = false) {
    const p = this.e.p;
    const vals = [
      [this.o1.detune, -p.detune / 2 + this.drift1 + p.osc1Fine],
      [this.o2.detune, p.detune / 2 + this.drift2 + p.osc2Semi * 100 + p.osc2Fine],
      [this.sub.detune, this.drift1 + p.osc1Fine],
    ];
    for (const [param, v] of vals) {
      param.cancelScheduledValues(t);
      if (immediate) param.setValueAtTime(v, t);
      else param.setTargetAtTime(v, t, 0.01);
    }
  }

  /** Apply a parameter change to this playing voice. */
  update(id, t, immediate = false) {
    const p = this.e.p;
    const ctx = this.e.ctx;
    const set = (param, v) => {
      if (immediate) param.setValueAtTime(v, t);
      else { param.cancelScheduledValues(t); param.setTargetAtTime(v, t, 0.012); }
    };
    switch (id) {
      case 'osc1Shape': setOscShape(this.o1, OSC_TYPES[p.osc1Shape], ctx, p.pulseWidth); break;
      case 'osc2Shape': setOscShape(this.o2, OSC_TYPES[p.osc2Shape], ctx, p.pulseWidth); break;
      case 'pulseWidth':
        if (p.osc1Shape === 3) setOscShape(this.o1, 'pulse', ctx, p.pulseWidth);
        if (p.osc2Shape === 3) setOscShape(this.o2, 'pulse', ctx, p.pulseWidth);
        break;
      case 'oscMix':
        // Equal-power crossfade: the level stays even through the middle.
        set(this.g1.gain, Math.cos(p.oscMix * Math.PI / 2) * 0.7);
        set(this.g2.gain, Math.sin(p.oscMix * Math.PI / 2) * 0.7);
        break;
      case 'sub': set(this.gSub.gain, p.sub * 0.55); break;
      case 'noise': set(this.gNoise.gain, p.noise * p.noise * 0.5); break;
      case 'drive':
        // More gain into the tanh curve = more saturation. The curve itself
        // amplifies quiet signals ~3× (its slope at zero), so the output gain
        // divides that back out: quiet parts stay the same level, loud peaks
        // get rounded off. A little make-up keeps it feeling as loud.
        set(this.driveIn.gain, 0.3 + p.drive * 2.5);
        set(this.driveOut.gain, (1 + p.drive * 0.5) / ((0.3 + p.drive * 2.5) * 3));
        break;
      case 'filterType': this.filter.type = FILTER_NODE_TYPES[p.filterType]; this.update('resonance', t, immediate); break;
      case 'resonance': {
        // For low/high-pass, Q is the resonant peak in dB; for band-pass it's
        // the (linear) sharpness. Squared so the top of the knob is the wild part.
        const r = p.resonance;
        set(this.filter.Q, p.filterType === 2 ? 0.7 + r * r * 14 : r * r * 22);
        break;
      }
      case 'cutoff': case 'keyTrack': this.setCutoff(t, immediate); break;
      case 'osc1Oct': case 'osc2Oct': this.setPitch(this.pitchNote, t, true); break;
      case 'detune': case 'osc2Semi': case 'osc1Fine': case 'osc2Fine': this.setDetunes(t); break;
      case 'ampS': this.ampEnv.setSustain(t, this.peak * p.ampS); break;
    }
  }

  /** Key released: start both release stages, then stop the sources. */
  release(t) {
    if (this.relT != null || this.dead) return;
    const p = this.e.p;
    t = Math.max(t, this.t0);
    this.relT = t;
    this.ampEnv.release(t, p.ampR);
    this.fltEnv.release(t, p.filtR);
    this.stopAt(t + p.ampR * 1.6 + 0.08);
  }

  /** Voice stealing: fade out in ~10 ms so the slot can be reused. */
  kill(t) {
    if (this.dead) return;
    this.dead = true;
    if (this.relT == null) this.relT = t;
    this.ampEnv.quickStop(t);
    this.stopAt(t + 0.02);
  }

  stopAt(t) {
    for (const o of [this.o1, this.o2, this.sub, this.noise]) {
      try { o.stop(t); } catch { /* already stopped */ }
    }
  }

  /** The note has gone silent: unhook everything so it can be collected. */
  cleanup() {
    this.dead = true;
    const e = this.e;
    try {
      for (const o of [this.o1, this.o2, this.sub]) e.pitchBus.disconnect(o.detune);
      e.filterBus.disconnect(this.filter.detune);
    } catch { /* ignore */ }
    this.vca.disconnect();
    e.removeVoice(this);
  }

  /** Is the note still sounding (at time t) — for screen and key glow. */
  soundingAt(t) {
    return !this.dead && t >= this.t0 && (this.relT == null || t < this.relT);
  }
}
