// engine.js — one synth instrument (each synth track has its own).
//
//  voices → voice bus → tremolo → panner → effects → level → track gain → core mix bus
//
// Modulation buses (summed into every voice of this instrument):
//   pitchBus  (cents): pitch bend + mod-wheel vibrato + drift wander + LFOs
//   filterBus (cents): LFOs aimed at the filter
//
// Parameters come from the track's own store, so every track keeps its own
// sound. The shared parts (master volume, limiter, scope taps, the clock)
// live in core.js.

import { Voice } from './voice.js';
import { Effects } from './effects.js';
import { LFO } from './lfo.js';
import { smooth } from './dsp.js';
import { MAX_VOICES } from '../config.js';

export class SynthEngine {
  constructor(core, store, out) {
    this.core = core;
    this.store = store;
    this.p = store.p;
    this.ctx = core.ctx;
    this.kind = 'synth';
    this.voices = [];
    this.monoStack = [];
    this.monoVoice = null;
    this.lastNote = null;
    this.bendRange = 2;
    const ctx = this.ctx;
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    this.noiseBuf = core.noiseBuf;
    this.driveCurve = core.driveCurve;

    // --- modulation buses ---
    this.pitchBus = g();
    this.filterBus = g();
    this.bend = ctx.createConstantSource();
    this.bend.offset.value = 0;
    this.bend.connect(this.pitchBus);
    this.bend.start();
    // Mod wheel = vibrato: a 5.5 Hz sine whose depth follows the wheel.
    this.vib = ctx.createOscillator();
    this.vib.frequency.value = 5.5;
    this.vibAmt = g(0);
    this.vib.connect(this.vibAmt).connect(this.pitchBus);
    this.vib.start();
    // Drift: a slow random wander of the whole instrument's tuning.
    this.drift = ctx.createConstantSource();
    this.drift.offset.value = 0;
    this.drift.connect(this.pitchBus);
    this.drift.start();
    this.nextDrift = 0;

    // --- voice bus → effects → level ---
    // 0.36 leaves headroom for 8 voices; the core's limiter catches the rest.
    this.voiceBus = g(0.36);
    this.trem = g(1);
    this.panner = ctx.createStereoPanner();
    this.voiceBus.connect(this.trem).connect(this.panner);
    this.fx = new Effects(ctx, this.p);
    this.panner.connect(this.fx.input);
    this.level = g(this.volumeGain());
    this.fx.output.connect(this.level).connect(out);

    // --- LFOs ---
    this.lfos = [new LFO(this, 1), new LFO(this, 2)];
    this.updateTremolo(true);

    this.unsub = store.on(id => this.apply(id));
    this.tickFn = (now, ahead) => this.tick(now, ahead);
    core.clockFns.add(this.tickFn);
  }

  get ready() { return this.core.ready; }
  get now() { return this.core.now; }

  volumeGain() { return Math.pow(this.p.volume, 2) * 1.4; }

  tick(now, ahead) {
    for (const l of this.lfos) l.tick(now, ahead);
    if (now > this.nextDrift) {
      this.drift.offset.setTargetAtTime((Math.random() * 2 - 1) * this.p.drift * 9, now, 0.8);
      this.nextDrift = now + 0.7 + Math.random();
    }
  }

  /** Disconnect everything (the track changed instrument). */
  dispose() {
    this.panic();
    this.unsub?.();
    this.core.clockFns.delete(this.tickFn);
    const t = this.now + 0.05;
    for (const s of [this.bend, this.vib, this.drift]) s.stop(t);
    for (const l of this.lfos) { l.osc.stop(t); l.sh.stop(t); }
    setTimeout(() => this.level.disconnect(), 200);
  }

  // ---------- notes ----------

  liveVoices() { return this.voices.filter(v => !v.dead); }

  /** Start a note. `t` may be in the future (arpeggiator, sequencer). vel is 0..1. */
  noteOn(note, vel = 0.8, t = this.now) {
    t = Math.max(t, this.now);
    const mode = this.p.voiceMode;
    if (mode === 0) {
      const live = this.liveVoices();
      if (live.length >= MAX_VOICES) this.steal(live, t);
      const v = new Voice(this, note, vel, t, this.p.glide > 0.001 ? this.lastNote : null);
      this.voices.push(v);
      this.lastNote = note;
      return v;
    }
    // Mono / legato: one voice; remember held notes so letting go of one
    // returns to the one still held (last-note priority).
    this.monoStack = this.monoStack.filter(n => n !== note);
    this.monoStack.push(note);
    const v = this.monoVoice;
    if (v && !v.dead && v.relT == null) {
      v.setPitch(note, t);
      v.note = note;
      if (mode === 1) v.trigger(vel, t); // mono retriggers the envelopes, legato doesn't
    } else {
      if (v && !v.dead) v.kill(t);
      this.monoVoice = new Voice(this, note, vel, t, this.p.glide > 0.001 ? this.lastNote : null);
      this.voices.push(this.monoVoice);
    }
    this.lastNote = note;
    return this.monoVoice;
  }

  noteOff(note, t = this.now) {
    t = Math.max(t, this.now);
    if (this.p.voiceMode === 0) {
      // The newest still-held voice playing this note.
      for (let i = this.voices.length - 1; i >= 0; i--) {
        const v = this.voices[i];
        if (v.note === note && v.relT == null && !v.dead) { v.release(t); break; }
      }
      return;
    }
    this.monoStack = this.monoStack.filter(n => n !== note);
    const v = this.monoVoice;
    if (!v || v.dead || v.relT != null || v.note !== note) return;
    if (this.monoStack.length) {
      const back = this.monoStack[this.monoStack.length - 1];
      v.setPitch(back, t);
      v.note = back;
      this.lastNote = back;
    } else {
      v.release(t);
    }
  }

  /** Voice stealing: take the oldest releasing voice, else the oldest held. */
  steal(live, t) {
    const releasing = live.filter(v => v.relT != null && v.relT <= t);
    const pool = releasing.length ? releasing : live;
    let victim = pool[0];
    for (const v of pool) if ((v.relT ?? v.t0) < (victim.relT ?? victim.t0)) victim = v;
    victim.kill(t);
  }

  removeVoice(v) {
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
    if (this.monoVoice === v) this.monoVoice = null;
  }

  allNotesOff() {
    const t = this.now;
    for (const v of this.voices) v.release(t);
    this.monoStack = [];
  }

  /** Silence everything at once, including notes scheduled for later. */
  panic() {
    const t = this.now;
    for (const v of this.voices) v.kill(t);
    this.monoStack = [];
  }

  // ---------- performance controls ----------

  /** Pitch bend, −1..+1 (spring back uses a slower glide). */
  setBend(v, slow = false) {
    smooth(this.bend.offset, v * this.bendRange * 100, this.ctx, slow ? 0.12 : 0.015);
  }

  /** Mod wheel, 0..1 → vibrato depth up to ±40 cents. */
  setMod(v) {
    smooth(this.vibAmt.gain, v * v * 40, this.ctx, 0.03);
  }

  // ---------- parameter changes ----------

  updateTremolo(immediate = false) {
    // The tremolo LFO swings the gain ±depth/2, so the base sits at
    // 1 − depth/2 and the gain never goes above 1.
    let d = 0;
    for (const l of this.lfos) if (l.target === 'AMP') d += l.key('Depth') * 0.5;
    const base = Math.max(0, 1 - d);
    if (immediate) this.trem.gain.value = base;
    else smooth(this.trem.gain, base, this.ctx, 0.05);
  }

  apply(id) {
    const t = this.ctx.currentTime;
    if (id === 'volume') { smooth(this.level.gain, this.volumeGain(), this.ctx, 0.03); return; }
    if (id.startsWith('lfo') || id === 'bpm') {
      for (const l of this.lfos) l.configure();
      this.updateTremolo();
    }
    this.fx.set(id);
    if (id === 'voiceMode') { this.allNotesOff(); return; }
    for (const v of this.voices) if (!v.dead) v.update(id, t);
  }

  /** Notes sounding at time t (for the keys, pads and scope). */
  soundingNotes(t = this.now) {
    const s = new Set();
    for (const v of this.voices) if (v.soundingAt(t)) s.add(v.note);
    return s;
  }
}
