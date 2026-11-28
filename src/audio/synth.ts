// synth.ts — one synth instrument (later, each synth track gets its own).
//
//  voices → voice bus → tremolo → effects → level → out
//
// Shared by all of this synth's voices:
//   pitch bus  (cents): pitch bend + slow drift + the LFO when aimed at pitch
//   filter bus (cents): the LFO when aimed at the filter
//
// POLYPHONY: up to 8 notes at once. When a 9th arrives we "steal" a voice:
// the oldest one already fading out, or else the oldest one held, which
// fades in ~10 ms so there is no click.
// MONO: one voice; a new key glides there (with GLIDE), and letting go of a
// key returns to the one still held (last-note priority).
//
// THE LFO ("wobble") is a slow wave between −1 and +1. Its `out` gain scales
// it to the target's units and connects to the target:
//   pitch  → the pitch bus (cents): vibrato
//   filter → the filter bus (cents): wah / wobble
//   volume → the tremolo gain: pulsing
// Sine/triangle/square use an OscillatorNode; "random" is sample & hold:
// a ConstantSource that jumps to a new random value every cycle, scheduled
// ahead on the audio clock like everything else.

import type { AudioCore } from './core';
import { Effects } from './effects';
import { glideTo } from './dsp';
import { LFO_SHAPES, LFO_TARGETS, type ParamId, type Params } from './params';
import type { SoundStore } from './store';
import { Voice, type VoiceHost } from './voice';

const MAX_VOICES = 8;

export class Synth implements VoiceHost {
  readonly kind = 'synth';
  readonly ctx: AudioContext;
  readonly p: Params;
  readonly noiseBuf: AudioBuffer;
  readonly pitchBus: GainNode;
  readonly filterBus: GainNode;
  readonly voiceBus: GainNode;
  voices: Voice[] = [];
  bendRange = 2; // semitones
  private monoStack: number[] = [];
  private monoVoice: Voice | null = null;
  private lastNote: number | null = null;
  private bend: ConstantSourceNode;
  private drift: ConstantSourceNode;
  private nextDrift = 0;
  private trem: GainNode;
  private fx: Effects;
  private level: GainNode;
  private lfoOsc: OscillatorNode;
  private lfoSH: ConstantSourceNode;
  private lfoOscGain: GainNode;
  private lfoSHGain: GainNode;
  private lfoOut: GainNode;
  private lfoDest: AudioNode | AudioParam | null = null;
  private nextStep = 0;
  private unsub: () => void;
  private tickFn: (now: number, ahead: number) => void;

  constructor(private core: AudioCore, store: SoundStore, out: AudioNode, bpm: () => number) {
    const ctx = (this.ctx = core.ctx!);
    this.p = store.p;
    this.noiseBuf = core.noiseBuf;
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    this.pitchBus = g();
    this.filterBus = g();
    this.bend = ctx.createConstantSource();
    this.bend.offset.value = 0;
    this.bend.connect(this.pitchBus);
    this.bend.start();
    this.drift = ctx.createConstantSource();
    this.drift.offset.value = 0;
    this.drift.connect(this.pitchBus);
    this.drift.start();

    // 0.35 leaves headroom for 8 voices; the core's limiter catches the rest
    this.voiceBus = g(0.35);
    this.trem = g(1);
    this.fx = new Effects(ctx, this.p, bpm);
    this.level = g(this.levelGain());
    this.voiceBus.connect(this.trem).connect(this.fx.input);
    this.fx.output.connect(this.level).connect(out);

    // LFO
    this.lfoOsc = ctx.createOscillator();
    this.lfoSH = ctx.createConstantSource();
    this.lfoSH.offset.value = 0;
    this.lfoOscGain = g(1);
    this.lfoSHGain = g(0);
    this.lfoOut = g(0);
    this.lfoOsc.connect(this.lfoOscGain).connect(this.lfoOut);
    this.lfoSH.connect(this.lfoSHGain).connect(this.lfoOut);
    this.lfoOsc.start();
    this.lfoSH.start();
    this.configureLfo(true);

    this.unsub = store.on(id => this.apply(id));
    this.tickFn = (now, ahead) => this.tick(now, ahead);
    core.clockFns.add(this.tickFn);
  }

  get now(): number { return this.core.now; }
  private levelGain(): number { return Math.pow(this.p.level, 2) * 1.4; }

  /** Called by the core's clock: random LFO steps and the drift wander. */
  private tick(now: number, ahead: number): void {
    if (this.p.lfoShape === 3) {
      const step = 1 / this.p.lfoRate;
      if (this.nextStep < now) this.nextStep = now;
      while (this.nextStep < now + ahead) {
        this.lfoSH.offset.setValueAtTime(Math.random() * 2 - 1, this.nextStep);
        this.nextStep += step;
      }
    }
    if (now > this.nextDrift) {
      this.drift.offset.setTargetAtTime((Math.random() * 2 - 1) * this.p.drift * 8, now, 0.8);
      this.nextDrift = now + 0.7 + Math.random();
    }
  }

  private configureLfo(immediate = false): void {
    const p = this.p;
    const t = this.ctx.currentTime;
    const random = p.lfoShape === 3;
    if (!random) this.lfoOsc.type = LFO_SHAPES[p.lfoShape] as OscillatorType;
    this.lfoOscGain.gain.setValueAtTime(random ? 0 : 1, t);
    this.lfoSHGain.gain.setValueAtTime(random ? 1 : 0, t);
    this.lfoOsc.frequency.setTargetAtTime(p.lfoRate, t, immediate ? 0.001 : 0.05);
    const target = LFO_TARGETS[p.lfoTarget];
    const dest = target === 'pitch' ? this.pitchBus : target === 'filter' ? this.filterBus : this.trem.gain;
    if (dest !== this.lfoDest) {
      this.lfoOut.disconnect();
      this.lfoOut.connect(dest as AudioNode & AudioParam);
      this.lfoDest = dest;
    }
    const d = p.lfoDepth;
    const scale = target === 'pitch' ? d * d * 600 : target === 'filter' ? d * 3600 : d * 0.5;
    this.lfoOut.gain.setTargetAtTime(scale, t, immediate ? 0.001 : 0.03);
    // tremolo swings ±depth/2 around 1 − depth/2, so it never goes above 1
    const base = target === 'volume' ? 1 - d * 0.5 : 1;
    if (immediate) this.trem.gain.value = base;
    else glideTo(this.trem.gain, base, this.ctx, 0.05);
  }

  private apply(id: ParamId | '*'): void {
    if (id === '*') return;
    const t = this.ctx.currentTime;
    if (id === 'level') { glideTo(this.level.gain, this.levelGain(), this.ctx, 0.03); return; }
    if (id.startsWith('lfo')) { this.configureLfo(); return; }
    if (id === 'mono') { this.allOff(); return; }
    this.fx.set(id);
    for (const v of this.voices) if (!v.dead) v.update(id, t);
  }

  /** The tempo changed: synced delays follow. */
  tempoChanged(): void { this.fx.set('bpm'); }

  // ---------- notes ----------

  /** Start a note now or at audio time t (vel 0..1). */
  noteOn(note: number, vel = 0.8, t = this.now): void {
    t = Math.max(t, this.now);
    const glideFrom = this.p.glide > 0.001 ? this.lastNote : null;
    if (!this.p.mono) {
      const live = this.voices.filter(v => !v.dead);
      if (live.length >= MAX_VOICES) this.steal(live, t);
      this.voices.push(new Voice(this, note, vel, t, glideFrom));
      this.lastNote = note;
      return;
    }
    this.monoStack = this.monoStack.filter(n => n !== note);
    this.monoStack.push(note);
    const v = this.monoVoice;
    if (v && !v.dead && v.relT == null) {
      v.setPitch(note, t);
      v.note = note;
      v.trigger(vel, t);
    } else {
      if (v && !v.dead) v.kill(t);
      this.monoVoice = new Voice(this, note, vel, t, glideFrom);
      this.voices.push(this.monoVoice);
    }
    this.lastNote = note;
  }

  noteOff(note: number, t = this.now): void {
    t = Math.max(t, this.now);
    if (!this.p.mono) {
      // the newest still-held voice playing this note
      for (let i = this.voices.length - 1; i >= 0; i--) {
        const v = this.voices[i];
        if (v.note === note && v.relT == null && !v.dead) { v.release(t); break; }
      }
      return;
    }
    this.monoStack = this.monoStack.filter(n => n !== note);
    const v = this.monoVoice;
    if (!v || v.dead || v.relT != null || v.note !== note) return;
    const back = this.monoStack.at(-1);
    if (back != null) { v.setPitch(back, t); v.note = back; this.lastNote = back; }
    else v.release(t);
  }

  private steal(live: Voice[], t: number): void {
    const releasing = live.filter(v => v.relT != null && v.relT <= t);
    const pool = releasing.length ? releasing : live;
    let victim = pool[0];
    for (const v of pool) if ((v.relT ?? v.t0) < (victim.relT ?? victim.t0)) victim = v;
    victim.kill(t);
  }

  removeVoice(v: Voice): void {
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
    if (this.monoVoice === v) this.monoVoice = null;
  }

  /** Release everything normally. */
  allOff(): void {
    const t = this.now;
    for (const v of this.voices) v.release(t);
    this.monoStack = [];
  }

  /** Silence everything now, including notes scheduled for later. */
  panic(): void {
    const t = this.now;
    for (const v of this.voices) v.kill(t);
    this.monoStack = [];
  }

  /** Pitch bend, −1..+1. Springing back uses a slower glide. */
  setBend(v: number, slow = false): void {
    glideTo(this.bend.offset, v * this.bendRange * 100, this.ctx, slow ? 0.12 : 0.015);
  }

  /** Notes sounding at time t (for the key lights). */
  sounding(t = this.now): Set<number> {
    const s = new Set<number>();
    for (const v of this.voices) if (v.soundingAt(t)) s.add(v.note);
    return s;
  }

  /** The lowest note playing (the scope tunes its XY view to it). */
  lowest(): number | null {
    let low: number | null = null;
    for (const v of this.voices) if (!v.dead && (low == null || v.pitchNote < low)) low = v.pitchNote;
    return low;
  }

  dispose(): void {
    this.panic();
    this.unsub();
    this.core.clockFns.delete(this.tickFn);
    const t = this.now + 0.05;
    for (const s of [this.bend, this.drift, this.lfoOsc, this.lfoSH]) s.stop(t);
    setTimeout(() => this.level.disconnect(), 200);
  }
}
