// synth.ts (HOMEBASE) — the synth beside the groovebox. Each note is a voice:
// two oscillators (their mix and detune), a sub an octave down and a little
// noise, through a filter (low, high or band pass, with its own envelope),
// through the amp's envelope. One LFO for them all (on the pitch, the filter
// or the volume). Mono with glide, or up to eight notes at once; voices are
// reused (the oldest) when more are wanted.
//
// Notes come from the keys (mouse, touch, the computer's keyboard, MIDI),
// from the groovebox's synth track, or from the arpeggiator, which plays
// the held notes on the groovebox's own grid (see engine.ts).

import type { SynthSet } from './model';

const MAX = 8;
const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const WAVE: Record<string, OscillatorType> = { saw: 'sawtooth', square: 'square', tri: 'triangle', sine: 'sine' };
const FT: Record<string, BiquadFilterType> = { lp: 'lowpass', hp: 'highpass', bp: 'bandpass' };

/** Knob (0–1) to seconds, for envelope times. */
const secs = (k: number, lo = 0.002, hi = 4) => lo * Math.pow(hi / lo, k);

interface Voice {
  note: number; on: number; off: number;   // when it started and (once let go) when it ends
  o1: OscillatorNode; o2: OscillatorNode; sub: OscillatorNode; nz: AudioBufferSourceNode;
  g1: GainNode; g2: GainNode; gs: GainNode; gn: GainNode;
  f: BiquadFilterNode; amp: GainNode;
  lfoP: GainNode; lfoF: GainNode;
}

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

  constructor(private ctx: BaseAudioContext, noise: AudioBuffer, s: SynthSet) {
    this.noiseBuf = noise;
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
    v.o1.type = WAVE[s.w1];
    v.o2.type = WAVE[s.w2];
    v.o2.detune.setTargetAtTime(s.det * s.det * 1200 * 0.6 + 7, t, tc);   // from a slight chorus up to a seventh or so (for bells)
    v.o1.detune.setTargetAtTime(-7 * (1 - s.det), t, tc);
    v.g1.gain.setTargetAtTime(0.5 * (1 - s.mix) + 0.1, t, tc);
    v.g2.gain.setTargetAtTime(0.5 * s.mix + 0.1, t, tc);
    v.gs.gain.setTargetAtTime(0.5 * s.sub, t, tc);
    v.gn.gain.setTargetAtTime(0.35 * s.noise * s.noise, t, tc);
    v.f.type = FT[s.ftype];
    v.f.frequency.setTargetAtTime(this.cutoff(), t, tc);
    v.f.Q.setTargetAtTime(0.5 + s.res * s.res * 18, t, tc);
  }
  private cutoff(): number { return 30 * Math.pow(2, this.s.cut * 9.4); }

  /** A note starts (at time t on the audio clock). */
  noteOn(note: number, t: number, vel = 0.85): void {
    const s = this.s, ctx = this.ctx;
    t = Math.max(t, ctx.currentTime);
    let v: Voice | undefined;
    const glideFrom = this.lastNote;
    if (s.mono) {
      v = this.voices.find(x => x.off === Infinity) ?? this.voices[this.voices.length - 1];
      if (v && v.off !== Infinity && v.off < t) v = undefined;   // (that one has ended)
    }
    if (v) {
      // mono, legato: the voice slides to the new note (or jumps, with no glide)
      const g = s.glide;
      for (const o of [v.o1, v.o2]) {
        o.frequency.cancelScheduledValues(t);
        if (g > 0.01) o.frequency.setTargetAtTime(hz(note), t, 0.005 + g * g * 0.35);
        else o.frequency.setValueAtTime(hz(note), t);
      }
      v.sub.frequency.cancelScheduledValues(t);
      if (g > 0.01) v.sub.frequency.setTargetAtTime(hz(note - 12), t, 0.005 + g * g * 0.35);
      else v.sub.frequency.setValueAtTime(hz(note - 12), t);
      if (v.off !== Infinity) this.attack(v, t, vel);   // (let go, but still ringing: start it again)
      this.held.delete(v.note);
      v.note = note; v.off = Infinity; v.on = t;
      this.held.add(note);
      this.lastNote = note;
      return;
    }
    // a new voice (the oldest makes way when there are too many)
    const live = this.voices.filter(x => x.off > t);
    if (live.length >= (s.mono ? 1 : MAX)) this.kill(live[0], t);
    const g = (val = 0) => { const n = ctx.createGain(); n.gain.value = val; return n; };
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), sub = ctx.createOscillator();
    sub.type = 'square';
    const nz = ctx.createBufferSource();
    nz.buffer = this.noiseBuf; nz.loop = true;
    const f = ctx.createBiquadFilter();
    const nv: Voice = { note, on: t, off: Infinity, o1, o2, sub, nz, g1: g(), g2: g(), gs: g(), gn: g(), f, amp: g(), lfoP: g(1), lfoF: g(1) };
    const from = s.glide > 0.01 && glideFrom > 0 && s.mono ? glideFrom : note;
    for (const [o, n] of [[o1, note], [o2, note], [sub, note - 12]] as [OscillatorNode, number][]) {
      o.frequency.setValueAtTime(hz(from + n - note), t);
      if (from !== note) o.frequency.setTargetAtTime(hz(n), t, 0.005 + s.glide * s.glide * 0.35);
    }
    o1.connect(nv.g1).connect(f); o2.connect(nv.g2).connect(f); sub.connect(nv.gs).connect(f); nz.connect(nv.gn).connect(f);
    f.connect(nv.amp).connect(this.lfoAmp);
    // the LFO: on the oscillators' pitch, or on the filter (in cents, so it sweeps evenly)
    if (s.lfoTarget === 'pitch') { this.lfoDepth.connect(o1.detune); this.lfoDepth.connect(o2.detune); }
    else if (s.lfoTarget === 'filter') this.lfoDepth.connect(f.detune);
    this.shape(nv, t);
    // (straight away: the shape is set on the voice's first moment)
    nv.f.frequency.setValueAtTime(this.cutoff(), t);
    this.attack(nv, t, vel);
    for (const o of [o1, o2, sub]) o.start(t);
    nz.start(t, Math.random());
    this.voices.push(nv);
    this.held.add(note);
    this.lastNote = note;
  }

  private attack(v: Voice, t: number, vel: number): void {
    const s = this.s;
    const a = secs(s.a, 0.002, 3), d = secs(s.d, 0.01, 3), peak = 0.25 + 0.75 * vel;
    v.amp.gain.cancelScheduledValues(t);
    v.amp.gain.setValueAtTime(v.amp.gain.value > 0.0001 && t <= this.ctx.currentTime + 0.01 ? v.amp.gain.value : 0, t);
    v.amp.gain.linearRampToValueAtTime(peak, t + a);
    v.amp.gain.setTargetAtTime(peak * s.s, t + a, d / 4);
    // the filter's envelope, as a sweep of its detune (cents): env 0.5 = none
    const amt = (s.env - 0.5) * 2 * 6000;
    const fa = secs(s.fa, 0.002, 3), fd = secs(s.fd, 0.01, 3);
    v.f.detune.cancelScheduledValues(t);
    v.f.detune.setValueAtTime(0, t);
    v.f.detune.linearRampToValueAtTime(amt, t + fa);
    v.f.detune.setTargetAtTime(amt * s.fs, t + fa, fd / 4);
  }

  /** A note lets go (at time t). */
  noteOff(note: number, t: number): void {
    t = Math.max(t, this.ctx.currentTime);
    for (const v of this.voices) {
      if (v.note !== note || v.off !== Infinity || v.on > t) continue;
      const r = secs(this.s.r, 0.01, 5), fr = secs(this.s.fr, 0.01, 5);
      v.amp.gain.cancelScheduledValues(t);
      v.amp.gain.setTargetAtTime(0, t, r / 4);
      v.f.detune.cancelScheduledValues(t);
      v.f.detune.setTargetAtTime(0, t, fr / 4);
      v.off = t + r * 1.5 + 0.05;
      this.stopAt(v, v.off);
    }
    this.held.delete(note);
  }

  /** Everything off now (stop, panic). */
  allOff(): void {
    const t = this.ctx.currentTime;
    for (const v of this.voices) if (v.off === Infinity) this.noteOff(v.note, t);
    this.held.clear();
  }

  /** Silence every note queued to start after `t` (the sequencer's, on Stop). */
  cancelFrom(t: number): void {
    for (const v of this.voices) if (v.on > t) this.kill(v, t);
  }

  private kill(v: Voice, t: number): void {
    v.amp.gain.cancelScheduledValues(t);
    v.amp.gain.setTargetAtTime(0, t, 0.004);
    v.off = t + 0.03;
    this.held.delete(v.note);
    this.stopAt(v, v.off);
  }
  private stopAt(v: Voice, at: number): void {
    for (const o of [v.o1, v.o2, v.sub, v.nz]) { try { o.stop(at); } catch { /* already */ } }
    v.o1.onended = () => {
      this.voices = this.voices.filter(x => x !== v);
      for (const n of [v.g1, v.g2, v.gs, v.gn, v.f, v.amp]) n.disconnect();
      try { this.lfoDepth.disconnect(v.o1.detune); } catch { /* not joined */ }
      try { this.lfoDepth.disconnect(v.o2.detune); } catch { /* not joined */ }
      try { this.lfoDepth.disconnect(v.f.detune); } catch { /* not joined */ }
    };
  }
}
