// synth.ts (HOMEBASE) — the synth beside the groovebox. Each note is a voice:
// two oscillators (their mix and detune), a sub an octave down and a little
// noise, through a filter (low, high or band pass, or a vowel, with its own
// envelope), through the amp's envelope, placed across the speakers. Then all
// the voices through a stereo chorus. One LFO for them all (on the pitch, the
// filter or the volume). Mono with glide, or up to eight notes at once.
//
// WAVE 1 can be a plain wave, or one of the bigger sources:
//   SUPER — seven saws a little apart, spread across the speakers (a supersaw)
//   PULSE — a pulse whose width sways (a saw take away itself a little later)
//   FM    — a sine whose pitch another sine moves, brightest as the note starts
//   ORGAN — nine drawbars (an organ's pipes, 16' to 1'), with percussion and key click
// or one of the sampled sounds (samples.ts): oscillator 1 is then that
// recording, played back at the note's speed (the rest of the synth works on
// it just the same).
//
// Each sound also has settings no knob shows (model.ts, TONE): how much
// chorus, how wide, how much drive, whether the filter follows the keys and
// how hard you play, the vibrato coming in late, the old-synth drift…
//
// Each note is a NEW voice (never a sounding one reused): its envelope is set
// once, at its start, and never touched again; letting go is its own release
// gain (1 → −80 dB → exactly 0), and cutting it short (mono, or too many
// notes) is its own choke gain (1 → 0 over 4 ms, ending where the new note
// starts). Mono legato glides the held voice's pitch instead of starting
// another. The sources stop only once the voice is at 0.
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
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const WAVE: Record<string, OscillatorType> = { saw: 'sawtooth', square: 'square', tri: 'triangle', sine: 'sine' };
const FT: Record<string, BiquadFilterType> = { lp: 'lowpass', hp: 'highpass', bp: 'bandpass', vowel: 'bandpass' };

/** Knob (0–1) to seconds, for envelope times. */
const secs = (k: number, lo = 0.002, hi = 4) => lo * Math.pow(hi / lo, k);

/** The supersaw's seven saws: how far each is from the note (a share of the spread) and where it sits (pan). */
const SUPER_OFF = [-1, -0.56, -0.19, 0, 0.17, 0.53, 0.94];
const SUPER_PAN = [-1, 1, -1, 0, 1, -1, 1];
/** The supersaw's spread (cents) for DETUNE. */
const superSpread = (det: number) => 3 + det * det * 55;

/** The vowels the VOWEL filter goes through as CUTOFF turns: u, o, a, e, i (three formants each, and their levels). */
const VOWELS: [number[], number[]][] = [
  [[300, 870, 2240], [1, 0.32, 0.08]],
  [[450, 800, 2830], [1, 0.5, 0.1]],
  [[730, 1090, 2440], [1, 0.62, 0.22]],
  [[530, 1840, 2480], [1, 0.42, 0.28]],
  [[270, 2290, 3010], [1, 0.3, 0.24]],
];
const VOWEL_BW = [90, 110, 160];
function vowel(k: number): [number[], number[]] {
  const x = clamp(k, 0, 1) * (VOWELS.length - 1), i = Math.min(VOWELS.length - 2, Math.floor(x)), u = x - i;
  const [Fa, Aa] = VOWELS[i], [Fb, Ab] = VOWELS[i + 1];
  return [Fa.map((f, j) => f * Math.pow(Fb[j] / f, u)), Aa.map((a, j) => a + (Ab[j] - a) * u)];
}

/** The organ's drawbars: which harmonic of half the note each is (16', 5⅓', 8', 4', 2⅔', 2', 1⅗', 1⅓', 1'). */
const BAR_HARM = [1, 3, 2, 4, 6, 8, 10, 12, 16];

type Src = OscillatorNode | AudioBufferSourceNode;
/** A source whose pitch follows the note: `semi` semitones from it, its frequency times `mul`. */
interface Pitched { node: Src; semi: number; mul: number; role: 'o1' | 'o2' | 'sub' | 'super' | 'mod' | 'perc'; i: number; drift: number }
type Kind = 'wave' | 'inst' | 'super' | 'pulse' | 'fm' | 'organ';

interface Voice {
  note: number;
  vel: number;
  on: number;    // when it started
  off: number;   // when its key is let go (Infinity while held)
  end: number;   // when it's silent (Infinity until it's let go or choked)
  peak: number;  // its envelope's peak
  kind: Kind;
  zone: Zone | null;   // the recording (a sampled sound)
  srcs: Pitched[];
  o2: OscillatorNode; sub: OscillatorNode; nz: AudioBufferSourceNode;
  g1: GainNode; g2: GainNode; gs: GainNode; gn: GainNode;
  fl: BiquadFilterNode[];   // the filter: one or two in a row, or the vowel's three side by side
  fg: GainNode[];           // (the vowel's formants' levels)
  fenv: ConstantSourceNode; // the filter's envelope (cents), into every filter's detune
  amp: GainNode;     // the envelope: attack, decay to sustain (set once, at the start, never touched again)
  rel: GainNode;     // the release: 1 until the key is let go, then down to exactly 0
  choke: GainNode;   // 1, until the voice is cut short (mono, or too many notes): then 0 over 4 ms
  fRel: ConstantSourceNode | null;   // the filter's envelope going back (added to it) once let go
  lfoIn: GainNode | null;            // where the LFO comes in (the vibrato, or the filter's sweep)
  dly: DelayNode | null; pwmG: GainNode | null;   // PULSE
  idx: GainNode | null; idxHz: GainNode | null;   // FM
  tune: number;      // the whole voice a little out (cents, with drift)
  fTune: number;     // its filter a little out too
  nodes: AudioNode[];          // everything, to let go of at the end
  stops: AudioScheduledSourceNode[];
  done: boolean;
}

/** The release's fall: to 1/10 000 (−80 dB), then 8 ms down to exactly 0. */
const FLOOR = 1e-4, LAND = 0.008;

export class Synth {
  readonly out: GainNode;
  private voices: Voice[] = [];
  private bus: GainNode;       // every voice, into the chorus
  private lfo: OscillatorNode;
  private lfoAmp: GainNode;     // the tremolo (LFO on the volume)
  private lfoDepth: GainNode;   // what the LFO feeds the voices
  private lfoTrem: GainNode;
  private pwmLfo: OscillatorNode;
  private chDry: GainNode; private chWet: GainNode; private chLfo: OscillatorNode; private chDepth: GainNode;
  private noiseBuf: AudioBuffer;
  private s!: SynthSet;
  private lastNote = -1;
  private side = 1;
  private saws: PeriodicWave[] = [];
  private organs = new Map<string, PeriodicWave>();
  /** For the picture: the notes sounding now. */
  readonly held = new Set<number>();
  /** The sampled sounds' recordings. */
  private bank: Bank;

  constructor(private ctx: BaseAudioContext, noise: AudioBuffer, s: SynthSet) {
    this.noiseBuf = noise;
    this.bank = new Bank(ctx);
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.out = g(0);
    this.lfoAmp = g(1);
    this.bus = g(1);
    // the chorus: the left a few ms late, the right a few ms late the other way round, both swaying (Juno-ish); the dry under them
    const dc = ctx.createBiquadFilter();
    dc.type = 'highpass'; dc.frequency.value = 16; dc.Q.value = 0.6;
    this.bus.connect(dc);
    this.chDry = g(1); this.chWet = g(0);
    dc.connect(this.chDry).connect(this.lfoAmp);
    const merge = ctx.createChannelMerger(2);
    this.chLfo = ctx.createOscillator();
    this.chLfo.type = 'triangle';
    this.chDepth = g(0.0017);
    this.chLfo.connect(this.chDepth);
    [0, 1].forEach(ch => {
      const d = ctx.createDelay(0.03), split = ctx.createChannelSplitter(2);
      d.delayTime.value = ch ? 0.0052 : 0.0037;
      this.chDepth.connect(ch ? g(-1) : g(1)).connect(d.delayTime);
      dc.connect(d).connect(split);
      split.connect(merge, ch, ch);
    });
    merge.connect(this.chWet).connect(this.lfoAmp);
    this.chLfo.start();
    this.lfoAmp.connect(this.out);
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'sine';
    this.lfoDepth = g(0);
    this.lfo.connect(this.lfoDepth);
    // (the tremolo: the LFO moves the volume around 1)
    this.lfoTrem = g(0);
    this.lfo.connect(this.lfoTrem).connect(this.lfoAmp.gain);
    this.lfo.start();
    // the pulse's width sways with this
    this.pwmLfo = ctx.createOscillator();
    this.pwmLfo.type = 'triangle';
    this.pwmLfo.frequency.value = 0.55;
    this.pwmLfo.start();
    this.set(s);
  }

  set(s: SynthSet): void {
    this.s = { ...s };
    if (isInst(s.w1)) this.bank.prepare(s.w1);
    const t = this.ctx.currentTime;
    // (nearly 2× a mono synth's 0.32: a note in the middle comes out of each speaker at 1/√2, and room for the quieter sounds' LEVEL)
    this.out.gain.setTargetAtTime(0.57 * s.level, t, 0.03);
    this.lfo.frequency.setTargetAtTime(0.1 * Math.pow(120, s.lfoRate), t, 0.05);
    // pitch: up to a semitone and a half each way; filter: up to three octaves; amp: up to fully off
    const depth = s.lfoDepth * s.lfoDepth;
    this.lfoDepth.gain.setTargetAtTime(s.lfoTarget === 'pitch' ? depth * 150 : s.lfoTarget === 'filter' ? depth * 3600 : 0, t, 0.05);
    this.lfoTrem.gain.setTargetAtTime(s.lfoTarget === 'amp' ? depth * 0.5 : 0, t, 0.05);
    this.lfoAmp.gain.setTargetAtTime(s.lfoTarget === 'amp' ? 1 - depth * 0.5 : 1, t, 0.05);
    // the chorus: from a slow swirl (0.3 Hz, deep) to a spinning speaker (6.5 Hz, shallow)
    this.chLfo.frequency.setTargetAtTime(0.3 * Math.pow(6.5 / 0.3, s.chr), t, 0.3);
    this.chDepth.gain.setTargetAtTime(0.0019 * (1 - 0.75 * s.chr), t, 0.1);
    this.chWet.gain.setTargetAtTime(0.8 * s.cho, t, 0.05);
    this.chDry.gain.setTargetAtTime(1 - 0.35 * s.cho, t, 0.05);
    for (const v of this.voices) this.shape(v, t);
  }

  private kindOf(w: string): Kind {
    return isInst(w) ? 'inst' : w === 'super' || w === 'pulse' || w === 'fm' || w === 'organ' ? w : 'wave';
  }

  /** A saw starting part-way round (each of the supersaw's starts somewhere else, as on the real thing). */
  private saw(i: number): PeriodicWave {
    if (!this.saws[i]) {
      const K = 512, re = new Float32Array(K + 1), im = new Float32Array(K + 1), ph = (i * 2.399963 + 0.7) % (2 * Math.PI);
      for (let k = 1; k <= K; k++) { const b = 2 / (Math.PI * k); re[k] = b * Math.sin(k * ph); im[k] = b * Math.cos(k * ph); }
      this.saws[i] = this.ctx.createPeriodicWave(re, im, { disableNormalization: true });
    }
    return this.saws[i];
  }
  /** The organ's wave for a drawbar setting (played at half the note: the 16' is its first harmonic). */
  private organ(bars: string): PeriodicWave {
    let w = this.organs.get(bars);
    if (!w) {
      const re = new Float32Array(17), im = new Float32Array(17);
      for (let i = 0; i < 9; i++) { const l = +bars[i] || 0; if (l) im[BAR_HARM[i]] += Math.pow(10, (-3 * (8 - l)) / 20); }
      w = this.ctx.createPeriodicWave(re, im);
      this.organs.set(bars, w);
    }
    return w;
  }

  /** The parts of a sounding voice that follow the knobs as they turn. */
  private shape(v: Voice, t: number): void {
    const s = this.s;
    const tc = 0.03;
    // (a voice keeps what it started as; a plain wave takes the new wave)
    if (v.kind === 'wave' && WAVE[s.w1]) (v.srcs[0].node as OscillatorNode).type = WAVE[s.w1];
    v.o2.type = WAVE[s.w2];
    const spread = superSpread(s.det);
    for (const p of v.srcs) {
      let c = v.tune + p.drift;
      if (p.role === 'o1' && (v.kind === 'wave' || v.kind === 'pulse')) c += -7 * (1 - s.det);
      else if (p.role === 'super') c += SUPER_OFF[p.i] * spread;
      else if (p.role === 'o2') c += s.det * s.det * 1200 * 0.6 + 7;   // from a slight chorus up to a seventh or so (for bells)
      p.node.detune.setTargetAtTime(c, t, tc);
    }
    // (with a recording, MIX goes from it alone to oscillator 2 alone; with two oscillators, neither quite goes)
    const one = 0.5 * (1 - s.mix) + 0.1;
    const g1 = v.kind === 'inst' ? SMP * (1 - s.mix) : v.kind === 'super' ? one * 0.5 : v.kind === 'pulse' ? one * 0.62 : v.kind === 'fm' ? one * 0.85 : v.kind === 'organ' ? one * 1.05 : one;
    v.g1.gain.setTargetAtTime(g1, t, tc);
    v.g2.gain.setTargetAtTime(v.kind === 'inst' ? 0.6 * s.mix : 0.5 * s.mix + 0.1, t, tc);
    v.gs.gain.setTargetAtTime(0.5 * s.sub, t, tc);
    v.gn.gain.setTargetAtTime(0.35 * s.noise * s.noise, t, tc);
    if (v.fg.length) {
      // the vowel: CUTOFF picks it, RESO narrows its formants
      const [F, A] = vowel(s.cut), narrow = 1.7 - 1.3 * s.res;
      v.fl.forEach((f, i) => {
        f.frequency.setTargetAtTime(F[i] * Math.pow(2, v.fTune / 1200), t, tc);
        f.Q.setTargetAtTime(F[i] / (VOWEL_BW[i] * narrow), t, tc);
        v.fg[i].gain.setTargetAtTime(A[i] * (2.2 + 1.2 * s.res), t, tc);
      });
    } else {
      const fc = this.cutoffFor(v);
      v.fl.forEach((f, i) => {
        f.type = FT[s.ftype] === 'bandpass' && s.ftype === 'vowel' ? 'lowpass' : FT[s.ftype];
        f.frequency.setTargetAtTime(fc, t, tc);
        // (two in a row: the first plain, the second with the resonance; so 24 dB with no RESO is flat up to the cutoff)
        const q = 0.5 + s.res * s.res * 18;
        f.Q.setTargetAtTime(v.fl.length === 2 ? (i === 0 ? 0.54 : Math.max(1.31, q)) : q, t, tc);
      });
    }
    if (v.dly && v.pwmG) {
      const f = hz(v.note), w = clamp(s.pw, 0.04, 0.5);
      v.dly.delayTime.setTargetAtTime(w / f, t, tc);
      v.pwmG.gain.setTargetAtTime((s.pwm * Math.min(w - 0.03, 0.97 - w) * 0.9) / f, t, tc);
    }
  }
  /** The filter's cutoff for a voice: the knob, following the keys and how hard it was played. */
  private cutoffFor(v: Voice): number {
    const s = this.s, base = 30 * Math.pow(2, s.cut * 9.4);
    return clamp(base * Math.pow(2, (s.kt * (v.note - 60)) / 12 + s.vf * 3 * (v.vel - 0.75) + v.fTune / 1200), 20, this.ctx.sampleRate * 0.45);
  }

  /** A note starts at `t` on the audio clock (a little ahead of it). */
  noteOn(note: number, t: number, vel = 0.85): void {
    const s = this.s;
    t = notBefore(this.ctx, t);   // (never sooner than the browser's next buffer: see soon.ts)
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
        this.shape(v, t);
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
    this.voice(note, t, clamp(vel, 0, 1), s.mono && s.glide > 0.01 && glideFrom > 0 ? glideFrom : note);
    this.held.add(note);
    this.lastNote = note;
  }

  /** A new voice for `note` at `t` (starting from `from`'s pitch and gliding, when mono with glide). */
  private voice(note: number, t: number, vel: number, from: number): void {
    const s = this.s, ctx = this.ctx;
    const nodes: AudioNode[] = [], stops: AudioScheduledSourceNode[] = [];
    const g = (val = 0) => { const n = ctx.createGain(); n.gain.value = val; nodes.push(n); return n; };
    const osc = (type: OscillatorType | PeriodicWave) => {
      const o = ctx.createOscillator();
      if (type instanceof PeriodicWave) o.setPeriodicWave(type); else o.type = type;
      nodes.push(o); stops.push(o); return o;
    };
    const R = () => Math.random() * 2 - 1;
    const kind = this.kindOf(s.w1);
    const zone = kind === 'inst' ? this.bank.zone(s.w1 as Parameters<Bank['zone']>[0], note) : null;
    const srcs: Pitched[] = [];
    const add = <T extends Src>(node: T, role: Pitched['role'], semi = 0, mul = 1, i = 0): T => { srcs.push({ node, role, semi, mul, i, drift: s.drift * 7 * R() }); return node; };
    const g1 = g(), g2 = g(), gs = g(), gn = g(), pre = g(1);
    let dly: DelayNode | null = null, pwmG: GainNode | null = null, idx: GainNode | null = null, idxHz: GainNode | null = null;
    const peak = 1 - s.va + s.va * vel;

    // oscillator 1 (or what WAVE 1 is)
    if (kind === 'inst' && zone) {
      const b = ctx.createBufferSource();
      b.buffer = zone.buf;
      if (zone.loop) { b.loop = true; b.loopStart = zone.loopStart; b.loopEnd = zone.loopEnd; }
      nodes.push(b); stops.push(b);
      add(b, 'o1', 0, 1 / zone.f0).connect(g1);
    } else if (kind === 'super') {
      // (each saw to the left or the right, the middle one to both: two sides, not seven panners)
      const gL = g(1), gR = g(1), m = ctx.createChannelMerger(2);
      nodes.push(m);
      gL.connect(m, 0, 0); gR.connect(m, 0, 1); m.connect(g1);
      for (let i = 0; i < 7; i++) {
        const o = add(osc(this.saw(i)), 'super', 0, 1, i);
        if (SUPER_PAN[i] <= 0) o.connect(gL);
        if (SUPER_PAN[i] >= 0) o.connect(gR);
      }
    } else if (kind === 'pulse') {
      // a saw, take away the same saw a width later: a pulse that wide (the width swaying with the PWM)
      const o = add(osc('sawtooth'), 'o1');
      dly = ctx.createDelay(0.1); nodes.push(dly);
      const inv = g(-1);
      pwmG = g(0);
      this.pwmLfo.connect(pwmG).connect(dly.delayTime);
      dly.delayTime.value = clamp(s.pw, 0.04, 0.5) / hz(from);
      o.connect(g1); o.connect(dly).connect(inv).connect(g1);
    } else if (kind === 'fm') {
      // a sine, its pitch moved by another (at fmr times it); how far is its own envelope, harder notes and lower notes further
      const c = add(osc('sine'), 'o1'), m = add(osc('sine'), 'mod', 0, s.fmr);
      idx = g(0); idxHz = g(hz(from) * s.fmr);
      m.connect(idx).connect(idxHz).connect(c.frequency);
      c.connect(g1);
      const I0 = s.fmi * (0.3 + 0.7 * Math.pow(vel, 1.4)) * clamp(Math.pow(2, -(note - 60) / 30), 0.45, 1.6);
      idx.gain.setValueAtTime(I0, t);
      idx.gain.setTargetAtTime(I0 * s.fms, t, secs(s.fmd, 0.02, 4) / 3);
      if (s.tine > 0) {
        // the tine: another sine, moved hard by one 14 times higher (less, high up, to stay clear of the top), both dying away fast
        const r = [14, 11, 7, 5, 3].find(k => (k + 2) * hz(note) < this.ctx.sampleRate * 0.42) ?? 2;
        const c2 = add(osc('sine'), 'perc'), m2 = add(osc('sine'), 'mod', 0, r), i2 = g(0), i2Hz = g(hz(note) * r), tg = g(0);
        m2.connect(i2).connect(i2Hz).connect(c2.frequency);
        c2.connect(tg).connect(pre);
        i2.gain.setValueAtTime(1.8 * (0.4 + 0.6 * vel), t);
        i2.gain.setTargetAtTime(0, t, 0.025);
        tg.gain.setValueAtTime(0.6 * s.tine * (0.25 + 0.75 * vel * vel), t);
        tg.gain.setTargetAtTime(0, t, 0.16);
      }
    } else if (kind === 'organ') {
      add(osc(this.organ(s.bars)), 'o1', 0, 0.5).connect(g1);
      if (s.perc > 0) {
        // the percussion: the third harmonic, a quick ping on each note
        const pg = g(0);
        add(osc('sine'), 'perc', 0, 3).connect(pg).connect(pre);
        pg.gain.setValueAtTime(0.45 * s.perc, t);
        pg.gain.setTargetAtTime(0, t, 0.09);
      }
    } else add(osc(WAVE[s.w1] ?? 'sawtooth'), 'o1');
    if (kind === 'wave') srcs[0].node.connect(g1);
    const o2 = add(osc(WAVE[s.w2]), 'o2') as OscillatorNode;
    const sub = add(osc('square'), 'sub', -12) as OscillatorNode;
    const nz = ctx.createBufferSource();
    nz.buffer = this.noiseBuf; nz.loop = true;
    nodes.push(nz); stops.push(nz);
    o2.connect(g2).connect(pre); sub.connect(gs).connect(pre); nz.connect(gn).connect(pre); g1.connect(pre);

    // drive, into the filter
    let into: AudioNode = pre;
    if (s.drv > 0.01) {
      const k = 1 + s.drv * 14, sh = ctx.createWaveShaper(), curve = new Float32Array(1025), bias = 0.12 * s.drv;
      for (let i = 0; i < curve.length; i++) { const x = (i / 512 - 1) * 1.5; curve[i] = (Math.tanh(k * (x + bias)) - Math.tanh(k * bias)) / Math.tanh(k * 1.2); }
      sh.curve = curve; sh.oversample = '2x';
      const gIn = g(0.66), gOut = g(1.15 / (1 + s.drv * 0.6));
      nodes.push(sh);
      pre.connect(gIn).connect(sh).connect(gOut);
      into = gOut;
    }
    // the filter: one, two in a row (24 dB), or the vowel's three side by side
    const fl: BiquadFilterNode[] = [], fg: GainNode[] = [], amp = g(0);
    const bq = () => { const f = ctx.createBiquadFilter(); nodes.push(f); fl.push(f); return f; };
    if (s.ftype === 'vowel') {
      for (let i = 0; i < 3; i++) { const f = bq(), fgi = g(0); f.type = 'bandpass'; fg.push(fgi); into.connect(f).connect(fgi).connect(amp); }
    } else if (s.slope === 24) into.connect(bq()).connect(bq()).connect(amp);
    else into.connect(bq()).connect(amp);
    const fenv = ctx.createConstantSource();
    nodes.push(fenv); stops.push(fenv);
    for (const f of fl) fenv.connect(f.detune);
    const rel = g(1), choke = g(1), pan = ctx.createStereoPanner();
    nodes.push(pan);
    // across the speakers: low notes to one side, high to the other, and each new note a little to the other side
    this.side = -this.side;
    pan.pan.value = clamp(s.wid * (0.55 * clamp((note - 62) / 24, -1, 1) + 0.3 * this.side), -1, 1);
    amp.connect(rel).connect(choke).connect(pan).connect(this.bus);

    const v: Voice = {
      note, vel, on: t, off: Infinity, end: Infinity, peak, kind, zone, srcs, o2, sub, nz, g1, g2, gs, gn, fl, fg, fenv,
      amp, rel, choke, fRel: null, lfoIn: null, dly, pwmG, idx, idxHz,
      tune: s.drift * 4 * R(), fTune: s.drift * 120 * R(), nodes, stops, done: false,
    };
    // the click as the key goes down (an organ's contacts, an electric piano's hammer)
    if (s.click > 0) {
      const cf = ctx.createBiquadFilter(), cg = g(0);
      cf.type = 'bandpass'; cf.frequency.value = 2400; cf.Q.value = 0.7;
      nodes.push(cf);
      nz.connect(cf).connect(cg).connect(amp);
      cg.gain.setValueAtTime(0, t);
      cg.gain.linearRampToValueAtTime(1.6 * s.click, t + 0.0012);
      cg.gain.setTargetAtTime(0, t + 0.0012, 0.004);
    }
    // the LFO: on the pitch (coming in after `vd`), or on the filter (in cents, so it sweeps evenly)
    if (s.lfoTarget === 'pitch') {
      const vib = g(1);
      if (s.vd > 0.01) { const d = secs(s.vd, 0.05, 2.5); vib.gain.setValueAtTime(0, t); vib.gain.setValueAtTime(0, t + d); vib.gain.linearRampToValueAtTime(1, t + d + 0.6); }
      this.lfoDepth.connect(vib);
      for (const p of srcs) vib.connect(p.node.detune);
      v.lfoIn = vib;
    } else if (s.lfoTarget === 'filter') {
      const lf = g(1);
      this.lfoDepth.connect(lf);
      for (const f of fl) lf.connect(f.detune);
      v.lfoIn = lf;
    }
    // pitch: from `from`'s, gliding to the note's
    for (const p of srcs) {
      // (its own value too: a voice started part-way through one of the browser's 128-sample blocks can play that first
      // stretch at the param's own value, not the automation's — for an oscillator, 440 Hz)
      const P = this.pitchParam(p), a = hz(from + p.semi) * p.mul;
      P.value = a;
      P.setValueAtTime(a, t);
      if (from !== note) P.setTargetAtTime(hz(note + p.semi) * p.mul, t, 0.005 + s.glide * s.glide * 0.35);
    }
    if (idxHz && from !== note) idxHz.gain.setTargetAtTime(hz(note) * s.fmr, t, 0.005 + s.glide * s.glide * 0.35);
    this.shape(v, t);
    for (const f of fl) { if (!fg.length) { const fc = this.cutoffFor(v); f.frequency.value = fc; f.frequency.setValueAtTime(fc, t); } }
    // the amp's envelope, all of it now: 0 at the start, a linear rise, then down to the sustain (anchored at the peak)
    const a = secs(s.a, 0.002, 3), d = secs(s.d, 0.01, 3);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + a);
    amp.gain.setValueAtTime(peak, t + a);
    amp.gain.setTargetAtTime(peak * s.s, t + a, d / 4);
    // the filter's envelope (cents): env 0.5 = none
    const amt = (s.env - 0.5) * 2 * 6000, fa = secs(s.fa, 0.002, 3), fd = secs(s.fd, 0.01, 3);
    fenv.offset.value = 0;
    fenv.offset.setValueAtTime(0, t);
    fenv.offset.linearRampToValueAtTime(amt, t + fa);
    fenv.offset.setValueAtTime(amt, t + fa);
    fenv.offset.setTargetAtTime(amt * s.fs, t + fa, fd / 4);
    for (const o of stops) if (o !== nz) o.start(t);
    nz.start(t, Math.random());
    // (no stop yet: it plays until its key is let go, or it's choked)
    this.cleanup(v);
    this.voices.push(v);
  }

  private pitchParam(p: Pitched): AudioParam {
    return p.node instanceof AudioBufferSourceNode ? p.node.playbackRate : (p.node as OscillatorNode).frequency;
  }

  /** Mono legato: the voice slides to `note` from `t` (or jumps, with no glide). */
  private glide(v: Voice, note: number, t: number): void {
    const gl = this.s.glide, tc = 0.005 + gl * gl * 0.35;
    const to = (P: AudioParam, val: number) => { P.cancelScheduledValues(t); if (gl > 0.01) P.setTargetAtTime(val, t, tc); else P.setValueAtTime(val, t); };
    for (const p of v.srcs) to(this.pitchParam(p), hz(note + p.semi) * p.mul);
    if (v.idxHz) to(v.idxHz.gain, hz(note) * this.s.fmr);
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
      c.connect(v.fenv.offset);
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
    for (const o of v.stops) { try { o.stop(at); } catch { /* already */ } }
    if (v.fRel) { try { v.fRel.stop(at); } catch { /* */ } }
  }
  /** Once it has stopped, the voice lets go of its nodes. */
  private cleanup(v: Voice): void {
    // (on the sub's end: a recording that plays once can end on its own, before the voice is let go)
    v.sub.onended = () => {
      v.done = true;
      this.voices = this.voices.filter(x => x !== v);
      for (const n of v.nodes) n.disconnect();
      if (v.fRel) v.fRel.disconnect();
      if (v.lfoIn) { try { this.lfoDepth.disconnect(v.lfoIn); } catch { /* not joined */ } }
      if (v.pwmG) { try { this.pwmLfo.disconnect(v.pwmG); } catch { /* not joined */ } }
    };
  }
  /** How many voices exist (sounding or queued). */
  get liveVoices(): number { return this.voices.length; }
}
