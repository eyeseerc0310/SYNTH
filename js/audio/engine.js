// engine.js — the synthesizer: voices, modulation, effects, master output.
//
//  voices → voice bus → tremolo → panner → effects → volume → limiter → safety clip → speakers
//                                                                      └→ analyser (screen)
//                                                                      └→ recorder tap
//
// Shared modulation buses (summed into every voice):
//   pitchBus  (cents): pitch bend + mod-wheel vibrato + drift wander + LFOs
//   filterBus (cents): LFOs aimed at the filter
//
// A clock (setInterval, every 25 ms) looks ~120 ms ahead and schedules
// anything that must land on time: arpeggiator steps and random LFO steps.
// Scheduling on the audio clock instead of "now" keeps timing tight even when
// the page is busy drawing.

import { Voice } from './voice.js';
import { Effects } from './effects.js';
import { LFO } from './lfo.js';
import { noiseBuffer, tanhCurve, softClipCurve, smooth } from './dsp.js';
import { MAX_VOICES } from '../config.js';

export class Engine extends EventTarget {
  constructor(store) {
    super();
    this.store = store;
    this.p = store.p;
    this.ctx = null;
    this.voices = [];
    this.monoStack = [];
    this.monoVoice = null;
    this.lastNote = null;
    this.bendRange = 2;
    this.clockFns = new Set();
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  async start() {
    if (this.ctx) { await this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    this.noiseBuf = noiseBuffer(ctx);
    this.driveCurve = tanhCurve();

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

    // --- voice bus ---
    // 0.36 leaves headroom for 8 voices; the limiter catches the rest.
    this.voiceBus = g(0.36);
    this.trem = g(1);
    this.panner = ctx.createStereoPanner();
    this.voiceBus.connect(this.trem).connect(this.panner);

    // --- effects + master ---
    this.fx = new Effects(ctx, this.p);
    this.panner.connect(this.fx.input);
    this.master = g(this.volumeGain());
    // The limiter: a compressor with a very high ratio and fast attack holds
    // peaks under −3 dB; the soft clipper after it guarantees nothing ever
    // goes past full scale, so the output never distorts harshly.
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -4;
    this.limiter.knee.value = 3;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    // The browser's compressor adds its own make-up gain; this trim takes
    // it back off so the limited level sits just under the clipper.
    this.trim = g(0.78);
    this.clip = ctx.createWaveShaper();
    this.clip.curve = softClipCurve();
    this.out = g();
    this.fx.output.connect(this.master).connect(this.limiter).connect(this.trim).connect(this.clip).connect(this.out);
    this.out.connect(ctx.destination);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.75;
    this.out.connect(this.analyser);
    // Left and right on their own, for the XY scope (a visual tap only).
    const split = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserR = ctx.createAnalyser();
    this.analyserL.fftSize = this.analyserR.fftSize = 4096; // ~85 ms of each channel
    this.bufL = new Float32Array(4096);
    this.bufR = new Float32Array(4096);
    this.bufF = new Float32Array(this.analyser.frequencyBinCount);
    this.out.connect(split);
    split.connect(this.analyserL, 0);
    split.connect(this.analyserR, 1);

    // --- LFOs ---
    this.lfos = [new LFO(this, 1), new LFO(this, 2)];
    this.updateTremolo(true);

    this.store.on(id => this.apply(id));
    this.clock = setInterval(() => this.tick(), 25);
    await ctx.resume();
  }

  // For the scope: the latest samples of each channel, and the spectrum (dB).
  readL() { this.analyserL.getFloatTimeDomainData(this.bufL); return this.bufL; }
  readR() { this.analyserR.getFloatTimeDomainData(this.bufR); return this.bufR; }
  readSpectrum() { this.analyser.getFloatFrequencyData(this.bufF); return this.bufF; }

  async suspend() {
    if (!this.ctx) return;
    this.panic();
    await this.ctx.suspend();
  }

  volumeGain() { return Math.pow(this.p.volume, 2) * 1.4; }

  tick() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const ahead = document.hidden ? 1.2 : 0.12;
    for (const l of this.lfos) l.tick(now, ahead);
    for (const fn of this.clockFns) fn(now, ahead);
    if (now > this.nextDrift) {
      this.drift.offset.setTargetAtTime((Math.random() * 2 - 1) * this.p.drift * 9, now, 0.8);
      this.nextDrift = now + 0.7 + Math.random();
    }
  }

  // ---------- notes ----------

  liveVoices() { return this.voices.filter(v => !v.dead); }

  /** Start a note. `t` may be in the future (arpeggiator). vel is 0..1. */
  noteOn(note, vel = 0.8, t = this.now) {
    if (!this.ctx) return null;
    t = Math.max(t, this.now);
    const mode = this.p.voiceMode;
    if (mode === 0) {
      const live = this.liveVoices();
      if (live.length >= MAX_VOICES) this.steal(live, t);
      const v = new Voice(this, note, vel, t, this.p.glide > 0.001 ? this.lastNote : null);
      this.voices.push(v);
      this.lastNote = note;
      this.emitNote(note, vel, t);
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
    this.emitNote(note, vel, t);
    return this.monoVoice;
  }

  noteOff(note, t = this.now) {
    if (!this.ctx) return;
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

  /** Silence everything at once (stuck-note safety net). */
  panic() {
    if (!this.ctx) return;
    const t = this.now;
    for (const v of this.voices) v.kill(t);
    this.monoStack = [];
  }

  emitNote(note, vel, t) {
    this.dispatchEvent(new CustomEvent('note', { detail: { note, vel, t } }));
  }

  // ---------- performance controls ----------

  /** Pitch bend, −1..+1 (spring back uses a slower glide). */
  setBend(v, slow = false) {
    if (!this.ctx) return;
    smooth(this.bend.offset, v * this.bendRange * 100, this.ctx, slow ? 0.12 : 0.015);
  }

  /** Mod wheel, 0..1 → vibrato depth up to ±40 cents. */
  setMod(v) {
    if (!this.ctx) return;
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
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (id === 'volume') { smooth(this.master.gain, this.volumeGain(), this.ctx, 0.03); return; }
    if (id.startsWith('lfo') || id === 'bpm') {
      for (const l of this.lfos) l.configure();
      this.updateTremolo();
    }
    this.fx.set(id);
    if (id === 'voiceMode') { this.allNotesOff(); return; }
    for (const v of this.voices) if (!v.dead) v.update(id, t);
  }

  /** Sounding notes at time t (for the screen and key glow). */
  soundingNotes(t = this.now) {
    const s = new Set();
    for (const v of this.voices) if (v.soundingAt(t)) s.add(v.note);
    return s;
  }
}
