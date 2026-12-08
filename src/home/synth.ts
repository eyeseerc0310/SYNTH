// synth.ts (HOMEBASE) — the synth beside the groovebox. Each note is a voice:
// two oscillators (their mix and detune), a sub an octave down and a little
// noise, through a filter (low, high or band pass, with its own envelope),
// through the amp's envelope. One LFO for them all (on the pitch, the filter
// or the volume). Mono with glide, or up to eight notes at once.
//
// Each note is a NEW voice (never a sounding one reused): its envelope is set
// once, at its start, and never touched again; letting go is its own release
// gain (1 → −80 dB → exactly 0), and cutting it short (mono, or too many
// notes) is its own choke gain (1 → 0 over 4 ms, ending where the new note
// starts). Mono legato glides the held voice's pitch instead of starting
// another. The sources stop only once the voice is at 0.
//
// WAVE 1 can also be one of the sampled sounds (samples.ts): oscillator 1 is
// then that recording, played back at the note's speed (and the rest of the
// synth — the mix with oscillator 2, the filter, the envelopes, the LFO —
// works on it just the same).
//
// Notes come from the keys (mouse, touch, the computer's keyboard, MIDI),
// from the groovebox's synth track, or from the arpeggiator, which plays
// the held notes on the groovebox's own grid (see engine.ts).

import type { SynthSet } from './model';
import { notBefore, soon } from './soon';
import { Bank, isInst, type Zone } from './samples';

const MAX = 8;
/** A recording's level against an oscillator's (they're made at an RMS of 0.2; a saw is 0.58). */
const SMP = 1.6;
const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const WAVE: Record<string, OscillatorType> = { saw: 'sawtooth', square: 'square', tri: 'triangle', sine: 'sine' };
const FT: Record<string, BiquadFilterType> = { lp: 'lowpass', hp: 'highpass', bp: 'bandpass' };

/** Knob (0–1) to seconds, for envelope times. */
const secs = (k: number, lo = 0.002, hi = 4) => lo * Math.pow(hi / lo, k);

/** What sets a source's pitch, and what a frequency (Hz) is multiplied by for it: an oscillator's frequency
 * (×1), or a recording's playback rate (×1/its own pitch). */
function pitchOf(v: { zone: Zone | null; o1: AudioScheduledSourceNode }, o: OscillatorNode | AudioBufferSourceNode): [AudioParam, number] {
  return o === v.o1 && v.zone ? [(o as AudioBufferSourceNode).playbackRate, 1 / v.zone.f0] : [(o as OscillatorNode).frequency, 1];
}

interface Voice {
  note: number;
  on: number;    // when it started
  off: number;   // when its key is let go (Infinity while held)
  end: number;   // when it's silent (Infinity until it's let go or choked)
  peak: number;  // its envelope's peak (for working out where the filter's envelope is)
  o1: OscillatorNode | AudioBufferSourceNode;   // (a recording, when WAVE 1 is a sampled sound)
  zone: Zone | null;                            // that recording
  o2: OscillatorNode; sub: OscillatorNode; nz: AudioBufferSourceNode;
  g1: GainNode; g2: GainNode; gs: GainNode; gn: GainNode;
  f: BiquadFilterNode;
  amp: GainNode;     // the envelope: attack, decay to sustain (set once, at the start, never touched again)
  rel: GainNode;     // the release: 1 until the key is let go, then down to exactly 0
  choke: GainNode;   // 1, until the voice is cut short (mono, or too many notes): then 0 over 4 ms
  fRel: ConstantSourceNode | null;   // the filter's envelope going back (added to its detune) once let go
  done: boolean;
}

/** The release's fall: to 1/10 000 (−80 dB), then 8 ms down to exactly 0. */
const FLOOR = 1e-4, LAND = 0.008;

export class Synth {
  readonly out: GainNode;
  private voices: Voice[] = [];
  private lfo: OscillatorNode;
  private lfoAmp: GainNode;     // the tremolo (LFO on the volume)
  private lfoDepth: GainNode;   // what the LFO feeds the voices
  private noiseBuf: AudioBuffer;
  private s!: SynthSet;
  private lastNote = -1;
  /** For the picture: the notes sounding now. */
  readonly held = new Set<number>();
  /** The sampled sounds' recordings. */
  private bank: Bank;

  constructor(private ctx: BaseAudioContext, noise: AudioBuffer, s: SynthSet) {
    this.noiseBuf = noise;
    this.bank = new Bank(ctx);
    this.out = ctx.createGain();
    this.lfoAmp = ctx.createGain();
    this.lfoAmp.connect(this.out);
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'sine';
    this.lfoDepth = ctx.createGain();
    this.lfo.connect(this.lfoDepth);
    // (the tremolo: the LFO moves the volume around 1)
    this.lfoTrem = ctx.createGain();
    this.lfoTrem.gain.value = 0;
    this.lfo.connect(this.lfoTrem).connect(this.lfoAmp.gain);
    this.lfo.start();
    this.set(s);
  }
  private lfoTrem: GainNode;

  set(s: SynthSet): void {
    this.s = { ...s };
    if (isInst(s.w1)) this.bank.prepare(s.w1);
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0.32 * s.level, t, 0.03);
    this.lfo.frequency.setTargetAtTime(0.1 * Math.pow(120, s.lfoRate), t, 0.05);
    // pitch: up to a semitone and a half each way; filter: up to three octaves; amp: up to fully off
    const depth = s.lfoDepth * s.lfoDepth;
    this.lfoDepth.gain.setTargetAtTime(s.lfoTarget === 'pitch' ? depth * 150 : s.lfoTarget === 'filter' ? depth * 3600 : 0, t, 0.05);
    this.lfoTrem.gain.setTargetAtTime(s.lfoTarget === 'amp' ? depth * 0.5 : 0, t, 0.05);
    this.lfoAmp.gain.setTargetAtTime(s.lfoTarget === 'amp' ? 1 - depth * 0.5 : 1, t, 0.05);
    for (const v of this.voices) this.shape(v, t);
  }

  /** The parts of a sounding voice that follow the knobs as they turn. */
  private shape(v: Voice, t: number): void {
    const s = this.s;
    const tc = 0.03;
    // (a voice keeps what it started as: a recording stays one, an oscillator takes the new wave)
    if (!v.zone && WAVE[s.w1]) (v.o1 as OscillatorNode).type = WAVE[s.w1];
    v.o2.type = WAVE[s.w2];
    v.o2.detune.setTargetAtTime(s.det * s.det * 1200 * 0.6 + 7, t, tc);   // from a slight chorus up to a seventh or so (for bells)
    v.o1.detune.setTargetAtTime(v.zone ? 0 : -7 * (1 - s.det), t, tc);
    // (with a recording, MIX goes from it alone to oscillator 2 alone; with two oscillators, neither quite goes)
    v.g1.gain.setTargetAtTime(v.zone ? SMP * (1 - s.mix) : 0.5 * (1 - s.mix) + 0.1, t, tc);
    v.g2.gain.setTargetAtTime(v.zone ? 0.6 * s.mix : 0.5 * s.mix + 0.1, t, tc);
    v.gs.gain.setTargetAtTime(0.5 * s.sub, t, tc);
    v.gn.gain.setTargetAtTime(0.35 * s.noise * s.noise, t, tc);
    v.f.type = FT[s.ftype];
    v.f.frequency.setTargetAtTime(this.cutoff(), t, tc);
    v.f.Q.setTargetAtTime(0.5 + s.res * s.res * 18, t, tc);
  }
  private cutoff(): number { return 30 * Math.pow(2, this.s.cut * 9.4); }

  /** A note starts at `t` on the audio clock (a little ahead of it). */
  noteOn(note: number, t: number, vel = 0.85): void {
    const s = this.s, ctx = this.ctx;
    t = notBefore(ctx, t);   // (never sooner than the browser's next buffer: see soon.ts)
    const glideFrom = this.lastNote;
    if (s.mono) {
      // the voice sounding at t, if any
      const v = this.voices.filter(x => !x.done && x.on <= t && x.end > t).pop();
      if (v && v.off > t) {
        // legato (its key is still down at t): the same voice glides to the new note, its envelope untouched
        this.glide(v, note, t);
        if (v.off !== Infinity) this.unrelease(v, t);
        this.held.delete(v.note);
        v.note = note;
        this.held.add(note);
        this.lastNote = note;
        return;
      }
      // let go but still ringing: it's choked out as the new note starts (a fresh voice: nothing is reset)
      if (v) this.chokeAt(v, t);
    } else {
      const live = this.voices.filter(x => !x.done && x.end > t && x.on <= t);
      if (live.length >= MAX) this.chokeAt(live[0], t);
    }
    this.voice(note, t, vel, s.mono && s.glide > 0.01 && glideFrom > 0 ? glideFrom : note);
    this.held.add(note);
    this.lastNote = note;
  }

  /** A new voice for `note` at `t` (starting from `from`'s pitch and gliding, when mono with glide). */
  private voice(note: number, t: number, vel: number, from: number): void {
    const s = this.s, ctx = this.ctx;
    const g = (val = 0) => { const n = ctx.createGain(); n.gain.value = val; return n; };
    const zone = isInst(s.w1) ? this.bank.zone(s.w1, note) : null;
    let o1: OscillatorNode | AudioBufferSourceNode;
    if (zone) {
      const b = ctx.createBufferSource();
      b.buffer = zone.buf;
      if (zone.loop) { b.loop = true; b.loopStart = zone.loopStart; b.loopEnd = zone.loopEnd; }
      o1 = b;
    } else o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator(), sub = ctx.createOscillator();
    sub.type = 'square';
    const nz = ctx.createBufferSource();
    nz.buffer = this.noiseBuf; nz.loop = true;
    const f = ctx.createBiquadFilter();
    const peak = 0.25 + 0.75 * vel;
    const v: Voice = {
      note, on: t, off: Infinity, end: Infinity, peak, o1, zone, o2, sub, nz, g1: g(), g2: g(), gs: g(), gn: g(), f,
      amp: g(0), rel: g(1), choke: g(1), fRel: null, done: false,
    };
    for (const [o, n] of [[o1, note], [o2, note], [sub, note - 12]] as [OscillatorNode | AudioBufferSourceNode, number][]) {
      // (its own value too: a voice started part-way through one of the browser's 128-sample blocks can play that first
      // stretch at the param's own value, not the automation's — for an oscillator, 440 Hz)
      const [P, k] = pitchOf(v, o);
      P.value = hz(from + n - note) * k;
      P.setValueAtTime(hz(from + n - note) * k, t);
      if (from !== note) P.setTargetAtTime(hz(n) * k, t, 0.005 + s.glide * s.glide * 0.35);
    }
    o1.connect(v.g1).connect(f); o2.connect(v.g2).connect(f); sub.connect(v.gs).connect(f); nz.connect(v.gn).connect(f);
    f.connect(v.amp).connect(v.rel).connect(v.choke).connect(this.lfoAmp);
    // the LFO: on the oscillators' pitch, or on the filter (in cents, so it sweeps evenly)
    if (s.lfoTarget === 'pitch') { this.lfoDepth.connect(o1.detune); this.lfoDepth.connect(o2.detune); }
    else if (s.lfoTarget === 'filter') this.lfoDepth.connect(f.detune);
    this.shape(v, t);
    v.f.frequency.value = this.cutoff();
    v.f.frequency.setValueAtTime(this.cutoff(), t);
    // the amp's envelope, all of it now: 0 at the start, a linear rise, then down to the sustain (anchored at the peak)
    const a = secs(s.a, 0.002, 3), d = secs(s.d, 0.01, 3);
    v.amp.gain.setValueAtTime(0, t);
    v.amp.gain.linearRampToValueAtTime(peak, t + a);
    v.amp.gain.setValueAtTime(peak, t + a);
    v.amp.gain.setTargetAtTime(peak * s.s, t + a, d / 4);
    // the filter's envelope, as a sweep of its detune (cents): env 0.5 = none
    const amt = (s.env - 0.5) * 2 * 6000, fa = secs(s.fa, 0.002, 3), fd = secs(s.fd, 0.01, 3);
    v.f.detune.setValueAtTime(0, t);
    v.f.detune.linearRampToValueAtTime(amt, t + fa);
    v.f.detune.setValueAtTime(amt, t + fa);
    v.f.detune.setTargetAtTime(amt * s.fs, t + fa, fd / 4);
    for (const o of [o1, o2, sub]) o.start(t);
    nz.start(t, Math.random());
    // (no stop yet: it plays until its key is let go, or it's choked)
    this.cleanup(v);
    this.voices.push(v);
  }

  /** Mono legato: the voice slides to `note` from `t` (or jumps, with no glide). */
  private glide(v: Voice, note: number, t: number): void {
    const g = this.s.glide, tc = 0.005 + g * g * 0.35;
    for (const [o, n] of [[v.o1, note], [v.o2, note], [v.sub, note - 12]] as [OscillatorNode | AudioBufferSourceNode, number][]) {
      const [P, k] = pitchOf(v, o);
      P.cancelScheduledValues(t);
      if (g > 0.01) P.setTargetAtTime(hz(n) * k, t, tc);
      else P.setValueAtTime(hz(n) * k, t);
    }
  }

  /** A note lets go (at time t). */
  noteOff(note: number, t: number): void {
    t = notBefore(this.ctx, t);
    for (const v of this.voices) {
      if (v.done || v.note !== note || v.off !== Infinity || v.on > t) continue;
      this.release(v, t);
    }
    this.held.delete(note);
  }

  /** Let a voice go at `t`: its own release gain falls from 1 to exactly 0 (the envelope is left as it was), then it stops. */
  private release(v: Voice, t: number): void {
    const s = this.s, r = secs(s.r, 0.01, 5) * 2.3, P = v.rel.gain;
    P.setValueAtTime(1, t);
    P.exponentialRampToValueAtTime(FLOOR, t + r);
    P.setValueAtTime(FLOOR, t + r);
    P.linearRampToValueAtTime(0, t + r + LAND);
    // the filter's envelope goes back to where it started, from wherever it is at t
    const amt = (s.env - 0.5) * 2 * 6000;
    if (Math.abs(amt) > 1) {
      const fa = secs(s.fa, 0.002, 3), fd = secs(s.fd, 0.01, 3), dt = t - v.on;
      const at = dt < fa ? (amt * dt) / fa : amt * s.fs + (amt - amt * s.fs) * Math.exp(-(dt - fa) / (fd / 4));
      const c = this.ctx.createConstantSource();
      c.offset.value = 0;
      c.offset.setValueAtTime(0, t);
      c.offset.setTargetAtTime(-at, t, secs(s.fr, 0.01, 5) / 4);
      c.connect(v.f.detune);
      c.start(t);
      v.fRel = c;
    }
    v.off = t;
    v.end = t + r + LAND;
    this.stopAt(v, v.end + 0.02);
  }

  /** Mono legato onto a voice whose key was due to be let go later: it isn't (the next note's own let-go decides). */
  private unrelease(v: Voice, t: number): void {
    v.rel.gain.cancelScheduledValues(t);   // (every one of its events is at its let-go, after t: it stays at 1)
    if (v.fRel) { try { v.fRel.stop(t); } catch { /* */ } v.fRel.disconnect(); v.fRel = null; }
    v.off = Infinity; v.end = Infinity;
    this.stopAt(v, t + 3600);   // (replaced by the next let-go's)
  }

  /** Cut a voice off so it's silent exactly at `t`: its choke gain, 1 → 0 over 4 ms; then it stops. */
  private chokeAt(v: Voice, t: number): void {
    if (v.done || v.end <= t) return;
    const from = Math.max(v.on, t - 0.004);
    v.choke.gain.setValueAtTime(1, from);
    v.choke.gain.linearRampToValueAtTime(0, t);
    if (v.off === Infinity) v.off = t;
    this.held.delete(v.note);
    v.end = t;
    this.stopAt(v, t + 0.01);
  }

  /** Everything off now (stop, panic). */
  allOff(): void {
    const t = soon(this.ctx);
    for (const v of this.voices) if (!v.done && v.off === Infinity && v.on <= t) this.release(v, t);
    this.held.clear();
  }

  /** Silence every note queued to start after `t` (the sequencer's, on Stop): they never sound. */
  cancelFrom(t: number): void {
    for (const v of this.voices) if (!v.done && v.on > t) { v.choke.gain.value = 0; v.end = t; this.stopAt(v, t); }
  }

  private stopAt(v: Voice, at: number): void {
    for (const o of [v.o1, v.o2, v.sub, v.nz]) { try { o.stop(at); } catch { /* already */ } }
    if (v.fRel) { try { v.fRel.stop(at); } catch { /* */ } }
  }
  /** Once it has stopped, the voice lets go of its nodes. */
  private cleanup(v: Voice): void {
    // (on the sub's end: a recording that plays once can end on its own, before the voice is let go)
    v.sub.onended = () => {
      v.done = true;
      this.voices = this.voices.filter(x => x !== v);
      for (const n of [v.g1, v.g2, v.gs, v.gn, v.f, v.amp, v.rel, v.choke, v.o1, v.o2, v.sub, v.nz]) n.disconnect();
      if (v.fRel) v.fRel.disconnect();
      try { this.lfoDepth.disconnect(v.o1.detune); } catch { /* not joined */ }
      try { this.lfoDepth.disconnect(v.o2.detune); } catch { /* not joined */ }
      try { this.lfoDepth.disconnect(v.f.detune); } catch { /* not joined */ }
    };
  }
  /** How many voices exist (sounding or queued). */
  get liveVoices(): number { return this.voices.length; }
}
