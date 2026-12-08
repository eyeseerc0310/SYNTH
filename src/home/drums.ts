// drums.ts (HOMEBASE) — the groovebox's sixteen drum sounds, one per pad, as
// a voice system on Web Audio's own nodes.
//
// THE RULES (so a drum can never click):
// • One new voice per hit: its own sources → envelope gains → one level
//   (velocity) → its own CHOKE gain → the track. Nothing that is sounding is
//   ever reused, and a playing voice's envelope is never touched again.
// • Every envelope lands on true zero: set to 0 at the start, a short linear
//   rise, an exponential fall to 1/10 000 of its peak, then a linear 8 ms to
//   exactly 0. Every ramp is anchored with a setValueAtTime at its start.
//   The sources stop only after that, and the voice lets go of its nodes
//   once they have.
// • A voice cut short (the same drum again, a closed hat on an open one) is
//   choked: its choke gain ramps 1 → 0 over 4 ms ending exactly where the
//   new hit starts, then it stops. Which drums choke which is `CHOKES`.
// • Pitch sweeps are exponential ramps between frequencies, never below 30 Hz.
// • Drive (a soft tanh) is followed by a high-pass at 22 Hz, so it leaves no DC.
//
// Each track's Pitch, Decay and Tone knobs (0–1, the middle is its usual
// sound) shape it, its Level is the track's fader, and velocity counts as
// much as the voice's `VEL_SENS` says. The kit tunes, lengthens, brightens
// and drives the same voices differently (808, 909, DUSTY, ROOM, ELECTRO,
// TRAP, HOUSE, TECHNO, DISCO, DNB, DUB, JAZZ, PERC, CHIP, CRUSH).

import { TRACKS, type Track } from './model';

type Ctx = BaseAudioContext;
export interface Knobs { pitch: number; decay: number; tone: number }
type Wave = 'sine' | 'triangle' | 'square';
/** What the kit does to a voice: pitch (×), decay (×), the tone (0–1, the knob's plus the kit's), drive (0–1), the tonal parts' wave. */
interface Shape { pm: number; dm: number; tone: number; drive: number; wave: Wave }

const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const semis = (k: Knobs, range = 12) => Math.pow(2, ((k.pitch - 0.5) * 2 * range) / 12);
/** The lowest a drum's pitch may go (below it is felt, not heard, and only moves the speaker). */
const LOWEST = 30;
const hz = (f: number) => Math.max(LOWEST, Math.min(20000, f));

// ---------- who chokes whom, and how much velocity counts ----------
/** Hitting a drum chokes the last hit of these (the drum itself: one at a time, as on the machine). */
export const CHOKES: Partial<Record<Track, Track[]>> = {
  kick: ['kick'], boom: ['boom'], chh: ['ohh', 'chh'], ohh: ['ohh'],
  tomL: ['tomL'], tomM: ['tomM'], tomH: ['tomH'], conga: ['conga'],
};
/** How much velocity counts (0: every hit the same; 1: all of it). */
const VEL_SENS: Partial<Record<Track, number>> = { kick: 0.7, boom: 0.6, snare: 0.85, chh: 0.9, ohh: 0.9, crash: 0.6, ride: 0.8 };

// ---------- shared stock (made once per context) ----------
interface Stock { noise: AudioBuffer; metal: AudioBuffer }
const stocks = new WeakMap<Ctx, Stock>();
function stock(ctx: Ctx): Stock {
  let st = stocks.get(ctx);
  if (st) return st;
  const sr = ctx.sampleRate;
  let seed = 7;
  const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return (seed / 4294967296) * 2 - 1; };
  const noise = ctx.createBuffer(1, sr * 2, sr);
  { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd(); }
  // the metal: six square waves at the classic odd ratios and a little noise; its last 50 ms fade into
  // its first (equal power), so it loops without a seam
  const L = sr * 2, X = Math.round(sr * 0.05), g = new Float32Array(L + X);
  const fs = [205.3, 304.4, 369.6, 522.7, 540, 800].map(f => f * 1.65), ph = fs.map(() => 0);
  for (let i = 0; i < g.length; i++) {
    let v = 0;
    for (let j = 0; j < 6; j++) { ph[j] = (ph[j] + fs[j] / sr) % 1; v += ph[j] < 0.5 ? 1 : -1; }
    g[i] = v / 6 + rnd() * 0.15;
  }
  const metal = ctx.createBuffer(1, L, sr), m = metal.getChannelData(0);
  for (let i = 0; i < L; i++) m[i] = g[i];
  for (let i = 0; i < X; i++) { const w = (Math.PI / 2) * (i / X); m[i] = g[i] * Math.sin(w) + g[L + i] * Math.cos(w); }
  st = { noise, metal };
  stocks.set(ctx, st);
  return st;
}
/** Drive curves: a soft tanh scaled to keep its peak (× `lvl`), over an input of ±2 (the gain before it halves). */
const curves = new Map<string, Float32Array<ArrayBuffer>>();
function driveCurve(amt: number, lvl: number): Float32Array<ArrayBuffer> {
  const a = Math.round(amt * 40) / 40, key = `${a}|${Math.round(lvl * 100)}`;
  let c = curves.get(key);
  if (!c) {
    const g = 1 + 4 * a, d = Math.tanh(g), n = 1025;
    c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const u = ((i / (n - 1)) * 2 - 1) * 2; c[i] = (Math.tanh(g * u) / d) * lvl; }
    curves.set(key, c);
  }
  return c;
}

// ---------- the envelope ----------
/** Where an envelope's fall ends, as a part of its peak (−80 dB); from there it lands on 0 in `LAND`. */
const FLOOR = 1e-4, LAND = 0.008;
/** The fall's length for a decay `dec` (the time to −43 dB, as the knobs have always meant it). */
const fall = (dec: number) => dec * 1.85;
/** Rise 0 → `peak` over `att` (linear), fall to −80 dB by `att + fall(dec)`, land on exactly 0 over 8 ms. Returns when it's 0. */
function env(p: AudioParam, t: number, peak: number, att: number, dec: number): number {
  const a = t + Math.max(0.0005, att), b = a + fall(dec);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, a);
  p.setValueAtTime(peak, a);
  p.exponentialRampToValueAtTime(peak * FLOOR, b);
  p.setValueAtTime(peak * FLOOR, b);
  p.linearRampToValueAtTime(0, b + LAND);
  return b + LAND;
}
/** A frequency starting at `f0`, then exponential ramps to each [frequency, seconds after t], each anchored where the last left off. */
function sweep(p: AudioParam, t: number, f0: number, ...to: [number, number][]): void {
  // (the value itself too: a source started part-way through one of the browser's 128-sample blocks can play that block's
  // first stretch at the param's own value, not the automation's, and an oscillator's own is 440 Hz)
  p.value = hz(f0);
  p.setValueAtTime(hz(f0), t);
  let at = t, f = f0;
  for (const [next, dt] of to) {
    const end = t + dt;
    if (end <= at) continue;
    p.setValueAtTime(hz(f), at);
    p.exponentialRampToValueAtTime(hz(next), end);
    f = next; at = end;
  }
}

// ---------- a voice being built ----------
/** A drum voice: when it started and is silent, its choke gain, its sources and every node it made. */
export interface DrumVoice { start: number; end: number; choke: GainNode; src: AudioScheduledSourceNode[]; nodes: AudioNode[]; done: boolean }
let live = 0, liveNodes = 0;
/** How many drum voices are sounding (or queued) right now, and how many nodes they hold. */
export const liveDrumVoices = (): { voices: number; nodes: number } => ({ voices: live, nodes: liveNodes });

class Voice {
  readonly v: DrumVoice;
  readonly sum: GainNode;
  constructor(readonly ctx: Ctx, out: AudioNode, readonly t: number, level: number) {
    const sum = ctx.createGain(), choke = ctx.createGain();
    sum.gain.value = level;
    sum.connect(choke).connect(out);
    this.sum = sum;
    this.v = { start: t, end: t, choke, src: [], nodes: [sum, choke], done: false };
  }
  gain(v: number): GainNode { const g = this.ctx.createGain(); g.gain.value = v; this.v.nodes.push(g); return g; }
  filt(type: BiquadFilterType, f: number, q = 0.707): BiquadFilterNode {
    const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = Math.min(20000, f); b.Q.value = q; this.v.nodes.push(b); return b;
  }
  osc(type: Wave, f0: number, ...to: [number, number][]): OscillatorNode {
    const o = this.ctx.createOscillator(); o.type = type; sweep(o.frequency, this.t, f0, ...to);
    this.v.src.push(o); this.v.nodes.push(o); return o;
  }
  /** The shared noise, from a random place (a hat or a snare is never quite the same twice), or from `at` seconds in (the same every hit, as a machine's kick tick is). */
  noise(at?: number): AudioBufferSourceNode { return this.buffer(stock(this.ctx).noise, 1, at); }
  metal(rate: number): AudioBufferSourceNode { return this.buffer(stock(this.ctx).metal, rate); }
  private offsets = new Map<AudioScheduledSourceNode, number>();
  private buffer(b: AudioBuffer, rate: number, at?: number): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate;
    this.offsets.set(s, at ?? Math.random() * (b.duration - 0.05));
    this.v.src.push(s); this.v.nodes.push(s); return s;
  }
  /** An envelope gain (see `env`). */
  env(peak: number, att: number, dec: number): GainNode {
    const g = this.gain(0);
    this.v.end = Math.max(this.v.end, env(g.gain, this.t, peak, att, dec));
    return g;
  }
  /** Soft drive (× `lvl`) with its DC blocked after it, or straight through (× `lvl`) when `amt` is next to none. */
  drive(from: AudioNode, amt: number, lvl = 1): AudioNode {
    if (amt < 0.02) { if (lvl === 1) return from; const g = this.gain(lvl); from.connect(g); return g; }
    const half = this.gain(0.5), sh = this.ctx.createWaveShaper(), hp = this.filt('highpass', 22, 0.5);
    sh.curve = driveCurve(amt, lvl);
    this.v.nodes.push(sh);
    from.connect(half).connect(sh).connect(hp);
    return hp;
  }
  /** Start every source at the hit, stop them all once every envelope is at 0 (and a little after), then let go. */
  finish(): DrumVoice {
    const v = this.v, stop = v.end + 0.02;
    let ended = 0;
    live++; liveNodes += v.nodes.length;
    for (const s of v.src) {
      const at = this.offsets.get(s);
      if (at !== undefined) (s as AudioBufferSourceNode).start(this.t, at); else s.start(this.t);
      s.stop(stop);
      s.onended = () => { if (++ended === v.src.length) release(v); };
    }
    return v;
  }
}
function release(v: DrumVoice): void {
  if (v.done) return;
  v.done = true; live--; liveNodes -= v.nodes.length;
  for (const n of v.nodes) n.disconnect();
}

/** Choke a voice so it's silent exactly at `t` (4 ms down on its own choke gain), and stop it just after. */
export function chokeVoice(v: DrumVoice, t: number): void {
  if (v.done || t >= v.end || t <= v.start) return;
  const from = Math.max(v.start, t - 0.004);
  v.choke.gain.setValueAtTime(1, from);
  v.choke.gain.linearRampToValueAtTime(0, t);
  for (const s of v.src) { try { s.stop(t + 0.01); } catch { /* ended */ } }
  v.end = t;
}
/** Drop a voice that hasn't started yet (Stop pressed while it was queued). */
export function dropVoice(v: DrumVoice, now: number): void {
  if (v.done) return;
  v.choke.gain.value = 0;
  for (const s of v.src) { try { s.stop(now); } catch { /* ended */ } }
}

// ---------- the voices ----------
type Play = (b: Voice, k: Knobs, s: Shape) => void;

/** A kick: a sine dropping fast, a click at the front (more with Tone), driven a little. */
const kick: Play = (b, k, s) => {
  const p = semis(k, 7) * s.pm, dec = lerp(0.12, 1.1, k.decay ** 1.3) * s.dm;
  const amt = 0.08 + s.drive * 0.6 + s.tone * 0.2;
  const o = b.osc('sine', 170 * p, [52 * p, 0.05], [46 * p, 0.05 + dec]);
  // (driven harder it's fuller: a little lower keeps it as loud)
  b.drive(o.connect(b.env(1, 0.002, dec)), amt, 1 / (1 + 1.6 * Math.max(0, amt - 0.12))).connect(b.sum);
  b.noise(0.25).connect(b.filt('highpass', 2000)).connect(b.env(0.05 + 0.45 * s.tone, 0.0005, 0.012)).connect(b.sum);
};
/** The boom: a long sub that slides down (an 808's bass drum), warmed a little so a small speaker still plays it. */
const boom: Play = (b, k, s) => {
  const p = semis(k, 12) * s.pm, dec = lerp(0.4, 2.4, k.decay) * s.dm;
  const o = b.osc('sine', 110 * p, [42 * p, 0.08], [38 * p, 0.08 + dec]);
  b.drive(o.connect(b.env(1, 0.004, dec)), 0.25 + s.drive * 0.5 + Math.max(0, s.tone - 0.55) * 0.8, 0.95).connect(b.sum);
};
const snare: Play = (b, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.06, 0.42, k.decay) * s.dm;
  b.osc('triangle', 240 * p, [180 * p, 0.04]).connect(b.env(0.55 * (1.1 - s.tone * 0.6), 0.0008, dec * 0.5)).connect(b.sum);
  const n = b.noise().connect(b.filt('bandpass', lerp(1100, 4200, s.tone) * Math.sqrt(p), 0.8)).connect(b.filt('highpass', 400));
  b.drive(n.connect(b.env(0.6, 0.0008, dec)), s.drive).connect(b.sum);
};
/** A rimshot: two pitched knocks and a crack, very short. */
const rim: Play = (b, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.015, 0.09, k.decay) * s.dm;
  const bp = b.filt('bandpass', lerp(1200, 2600, s.tone) * p, 2.5), w: Wave = s.wave === 'sine' ? 'triangle' : 'square';
  for (const f of [480, 1720]) b.osc(w, f * p).connect(bp);
  bp.connect(b.env(0.7, 0.0006, dec)).connect(b.sum);
  b.noise(0.75).connect(b.filt('highpass', 3000)).connect(b.env(0.3, 0.0005, 0.01)).connect(b.sum);
};
/** A clap: three quick slaps, then the room's tail (one envelope, every ramp anchored where the last one left off). */
const clap: Play = (b, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.08, 0.5, k.decay) * s.dm, t = b.t;
  const g = b.gain(0), P = g.gain, slap = 0.94, low = 0.06, tail = 0.75;
  P.setValueAtTime(0, t);
  let v = 0;
  for (let i = 0; i < 3; i++) {
    const at = t + i * 0.011;
    P.setValueAtTime(v, at); P.linearRampToValueAtTime(slap, at + 0.0008);
    P.setValueAtTime(slap, at + 0.0008); P.exponentialRampToValueAtTime(low, at + 0.0095);
    v = low;
  }
  const a = t + 0.034, e = a + fall(dec);
  P.setValueAtTime(low, t + 0.0315); P.linearRampToValueAtTime(tail, a);
  P.setValueAtTime(tail, a); P.exponentialRampToValueAtTime(tail * FLOOR, e);
  P.setValueAtTime(tail * FLOOR, e); P.linearRampToValueAtTime(0, e + LAND);
  b.v.end = Math.max(b.v.end, e + LAND);
  b.noise().connect(b.filt('bandpass', lerp(800, 2400, s.tone) * p, 1.6)).connect(g).connect(b.sum);
};
/** A hat: the metal, high-passed. (The closed one chokes the open one: `CHOKES`.) */
function hat(open: boolean): Play {
  return (b, k, s) => {
    const p = semis(k, 6) * Math.sqrt(s.pm);
    const dec = (open ? lerp(0.15, 1.1, k.decay) : lerp(0.02, 0.14, k.decay)) * s.dm;
    b.metal(p).connect(b.filt('highpass', lerp(4500, 9500, s.tone), 0.9)).connect(b.env(open ? 0.55 : 0.65, 0.0005, dec)).connect(b.sum);
  };
}
/** A shaker: noise that swells in and out, high and narrow. */
const shaker: Play = (b, k, s) => {
  const p = semis(k) * Math.sqrt(s.pm), dec = lerp(0.04, 0.2, k.decay) * s.dm;
  b.noise().connect(b.filt('bandpass', lerp(5000, 9000, s.tone) * p, 1.4)).connect(b.env(0.42, 0.012 + 0.01 * (1 - s.tone), dec)).connect(b.sum);
};
/** A tom at `base` Hz: a sine bending down, a little skin noise. */
function tom(base: number): Play {
  return (b, k, s) => {
    const p = semis(k) * s.pm, dec = lerp(0.15, 0.9, k.decay) * s.dm;
    const o = b.osc(s.wave === 'square' ? 'triangle' : 'sine', base * p, [base * 0.64 * p, dec * 0.6]);
    b.drive(o.connect(b.env(0.7, 0.003, dec)), s.drive * 0.6).connect(b.sum);
    b.noise().connect(b.filt('lowpass', 3000)).connect(b.env(0.25 * (0.3 + s.tone), 0.0008, 0.03)).connect(b.sum);
  };
}
/** A conga: a pitched knock with a slap of noise (more slap with Tone). */
const conga: Play = (b, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.05, 0.4, k.decay) * s.dm;
  b.osc('sine', 420 * p, [300 * p, 0.03]).connect(b.env(0.6, 0.001, dec)).connect(b.sum);
  if (s.tone > 0.02) b.noise().connect(b.filt('bandpass', 2500 * p, 2)).connect(b.env(0.5 * s.tone, 0.0005, 0.02)).connect(b.sum);
};
/** A cowbell: two squares a fifth-ish apart, through a band; a quick strike, then the ring. */
const bell: Play = (b, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.06, 0.6, k.decay) * s.dm, t = b.t;
  const bp = b.filt('bandpass', lerp(1400, 3200, s.tone) * p, 1.2);
  for (const f of [540, 800]) b.osc('square', f * p).connect(bp);
  const g = b.gain(0), P = g.gain, hit = 0.36, ring = 0.14, e = t + 0.03 + fall(dec);
  P.setValueAtTime(0, t); P.linearRampToValueAtTime(hit, t + 0.001);
  P.setValueAtTime(hit, t + 0.001); P.exponentialRampToValueAtTime(ring, t + 0.03);
  P.setValueAtTime(ring, t + 0.03); P.exponentialRampToValueAtTime(ring * FLOOR, e);
  P.setValueAtTime(ring * FLOOR, e); P.linearRampToValueAtTime(0, e + LAND);
  b.v.end = Math.max(b.v.end, e + LAND);
  bp.connect(g).connect(b.sum);
};
/** A clave: a short high wooden click. */
const clave: Play = (b, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.02, 0.12, k.decay) * s.dm;
  b.osc(s.wave === 'square' ? 'triangle' : 'sine', lerp(2000, 3000, s.tone) * p).connect(b.env(0.55, 0.0008, dec)).connect(b.sum);
};
/** A crash: metal and noise, long, washing out. */
const crash: Play = (b, k, s) => {
  const p = semis(k, 5) * Math.sqrt(s.pm), dec = lerp(0.5, 2.6, k.decay) * s.dm;
  const hp = b.filt('highpass', lerp(3500, 7500, s.tone));
  b.metal(0.8 * p).connect(hp);
  b.noise().connect(b.gain(0.35)).connect(hp);
  hp.connect(b.env(0.38, 0.004, dec)).connect(b.sum);
};
/** A ride: the metal pinging, with a bell in it, a long even tail. */
const ride: Play = (b, k, s) => {
  const p = semis(k, 5) * Math.sqrt(s.pm), dec = lerp(0.4, 1.8, k.decay) * s.dm;
  b.metal(1.15 * p).connect(b.filt('bandpass', lerp(5000, 8500, s.tone), 0.9)).connect(b.env(0.4, 0.002, dec)).connect(b.sum);
  b.osc('sine', 3520 * p).connect(b.env(0.07, 0.001, dec * 0.6)).connect(b.sum);
};

/** The voices, in track (and pad) order. */
const VOICES: Play[] = [
  kick, boom, snare, rim, clap, hat(false), hat(true), shaker,
  tom(100), tom(145), tom(205), conga, bell, clave, crash, ride,
];

// ---------- the kits ----------
/** A kit: how it shifts each voice (in semitones, × decay, + tone), its drive, wave and dirt (a low-pass on the whole kit, 0 = none). */
interface Kit {
  pitch: number; dec: number; tone: number; drive: number; wave: Wave; dirt: number;
  v: Partial<Record<Track, { p?: number; d?: number; t?: number }>>;
}
const KIT_SETS: Kit[] = [
  // 808: long, round, the boom huge, soft hats
  { pitch: 0, dec: 1.15, tone: -0.12, drive: 0, wave: 'sine', dirt: 0, v: { kick: { d: 1.5, t: -0.15 }, boom: { d: 1.2 }, snare: { p: 1, t: -0.1 }, clap: { d: 1.2 }, bell: { d: 1.4 } } },
  // 909: punchy and bright, driven kick, sizzling hats
  { pitch: 1, dec: 0.85, tone: 0.18, drive: 0.35, wave: 'triangle', dirt: 0, v: { kick: { p: 2, d: 0.8, t: 0.2 }, snare: { p: 2, t: 0.15 }, chh: { t: 0.1 }, ride: { t: 0.15 } } },
  // DUSTY: lo-fi, lower, darker, a little crunchy (the kit's sound is low-passed)
  { pitch: -2, dec: 0.9, tone: -0.15, drive: 0.25, wave: 'sine', dirt: 4200, v: { kick: { d: 0.9 }, snare: { d: 1.1 }, chh: { d: 1.2 } } },
  // ROOM: more like real drums: lower toms, longer snare and cymbals, less click
  { pitch: -1, dec: 1.25, tone: 0, drive: 0, wave: 'sine', dirt: 9000, v: { kick: { p: -2, t: -0.25 }, snare: { d: 1.3, t: 0.1 }, tomL: { p: -3 }, tomM: { p: -2 }, tomH: { p: -1 }, crash: { d: 1.3 } } },
  // ELECTRO: short and tight, square-ish, high
  { pitch: 3, dec: 0.6, tone: 0.25, drive: 0.5, wave: 'square', dirt: 0, v: { kick: { p: -1, d: 0.9 }, boom: { d: 0.6 }, clap: { d: 0.7 } } },
  // TRAP: a very long, low boom, crisp short hats, a tight clap
  { pitch: -1, dec: 1, tone: 0.1, drive: 0.15, wave: 'sine', dirt: 0, v: { boom: { p: -3, d: 1.8 }, kick: { d: 0.7 }, chh: { d: 0.6, t: 0.2 }, clap: { d: 0.8, t: 0.15 }, snare: { p: 3, d: 0.7 } } },
  // HOUSE: a round, longer kick, a big clap, a bright open hat
  { pitch: 0, dec: 1, tone: 0.05, drive: 0.2, wave: 'sine', dirt: 0, v: { kick: { p: -1, d: 1.1, t: 0.05 }, clap: { d: 1.3, t: 0.1 }, ohh: { d: 0.75, t: 0.15 }, chh: { t: 0.1 }, snare: { d: 0.8 }, ride: { d: 1.2 } } },
  // TECHNO: low and driven, a long kick, hard metallic hats, a dark clap
  { pitch: -2, dec: 1.05, tone: -0.05, drive: 0.65, wave: 'triangle', dirt: 0, v: { kick: { p: -1, d: 1.25, t: -0.1 }, boom: { p: -2, d: 1.3 }, chh: { d: 0.8, t: 0.25 }, ohh: { d: 0.9, t: 0.2 }, clap: { d: 1.1, t: -0.1 }, rim: { t: 0.2 }, ride: { d: 1.3, t: 0.2 } } },
  // DISCO: bright and open, a short kick, long open hats, toms that sweep down
  { pitch: 1, dec: 1, tone: 0.1, drive: 0.05, wave: 'triangle', dirt: 0, v: { kick: { d: 0.75, t: 0.05 }, snare: { p: 1, d: 1.1 }, ohh: { d: 1.25, t: 0.1 }, clap: { d: 1.2 }, tomL: { p: 3, d: 1.5 }, tomM: { p: 3, d: 1.5 }, tomH: { p: 3, d: 1.4 }, bell: { d: 1.3 } } },
  // DNB: fast and tight, a high cracking snare, a short punchy kick, crisp hats
  { pitch: 2, dec: 0.7, tone: 0.2, drive: 0.2, wave: 'sine', dirt: 0, v: { kick: { p: 1, d: 0.65, t: 0.25 }, snare: { p: 5, d: 0.85, t: 0.25 }, rim: { p: 3 }, chh: { d: 0.5, t: 0.3 }, ride: { d: 0.9, t: 0.15 } } },
  // DUB: deep, dark and long, a ringing rim and snare, low toms (the kit's sound is low-passed)
  { pitch: -3, dec: 1.4, tone: -0.25, drive: 0.15, wave: 'sine', dirt: 3200, v: { kick: { p: -1, d: 1.2 }, snare: { d: 1.5, t: 0.1 }, rim: { d: 1.6, t: 0.2 }, chh: { d: 1.1 }, tomL: { p: -4, d: 1.3 }, tomM: { p: -3, d: 1.3 }, tomH: { p: -2, d: 1.3 } } },
  // JAZZ: soft and played: a small kick, a long brushy snare, a long ride, small toms tuned high
  { pitch: 1, dec: 1.05, tone: -0.2, drive: 0, wave: 'sine', dirt: 7000, v: { kick: { p: 3, d: 0.55, t: -0.3 }, boom: { d: 0.6 }, snare: { p: 2, d: 1.4, t: -0.15 }, rim: { t: -0.1 }, chh: { d: 1.1, t: -0.1 }, ohh: { d: 1.2 }, ride: { d: 1.6, t: 0.05 }, crash: { d: 1.2 }, tomL: { p: 5 }, tomM: { p: 5 }, tomH: { p: 5 } } },
  // PERC: hand drums: the toms as bongos, a slappy conga, long clave, bell and shaker, a low thump for a kick
  { pitch: 2, dec: 0.85, tone: 0.1, drive: 0, wave: 'sine', dirt: 0, v: { kick: { p: -3, d: 0.7, t: -0.2 }, rim: { p: 2 }, shaker: { d: 1.4 }, tomL: { p: 8, d: 0.55 }, tomM: { p: 8, d: 0.55 }, tomH: { p: 9, d: 0.5 }, conga: { p: 1, d: 1.3, t: 0.25 }, bell: { d: 1.25, t: 0.1 }, clave: { d: 1.4 } } },
  // CHIP: like an old games machine: very short, high, square and driven hard
  { pitch: 5, dec: 0.45, tone: 0.3, drive: 0.8, wave: 'square', dirt: 0, v: { kick: { p: -5, d: 1.2 }, boom: { p: -3, d: 0.6 }, chh: { d: 0.7 }, crash: { d: 0.6 }, ride: { d: 0.6 } } },
  // CRUSH: everything driven as hard as it goes, bright and loud
  { pitch: -1, dec: 0.95, tone: 0.3, drive: 1, wave: 'square', dirt: 0, v: { kick: { d: 1.1 }, snare: { d: 1.15, t: 0.1 }, clap: { d: 1.1 }, chh: { d: 0.8 } } },
];

/** The kit's low-pass on the whole groovebox (Hz; 0 = open). */
export const kitDirt = (kit: number): number => KIT_SETS[kit]?.dirt ?? 0;

/** Hit drum `tr` (0–15) on `out` at `t` (always a little ahead of the audio clock), as kit `kitI` plays it, at velocity `vel` (0–1). */
export function drumHit(ctx: Ctx, out: AudioNode, tr: number, kitI: number, t: number, vel: number, k: Knobs): DrumVoice {
  const kit = KIT_SETS[kitI] ?? KIT_SETS[0], id = TRACKS[tr] as Track, o = kit.v[id] ?? {};
  const s: Shape = {
    pm: Math.pow(2, (kit.pitch + (o.p ?? 0)) / 12),
    dm: kit.dec * (o.d ?? 1),
    tone: clamp(k.tone + kit.tone + (o.t ?? 0)),
    drive: kit.drive, wave: kit.wave,
  };
  const sens = VEL_SENS[id] ?? 0.8;
  const b = new Voice(ctx, out, t, 1 - sens + sens * clamp(vel));
  VOICES[tr](b, k, s);
  return b.finish();
}
