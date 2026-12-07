// drums.ts (HOMEBASE) — the groovebox's sixteen drum sounds, one per pad.
//
// Each sound is worked out sample by sample, once, into a buffer (and kept:
// the same kit and knobs play the same buffer again), and a hit just plays
// that buffer through its own level. So a hit costs the audio thread almost
// nothing, sounds the same in every browser (no envelopes scheduled on the
// audio clock), and every sound starts from silence and ends at exactly
// zero, so none can click. A drum hit again fades its last hit out over
// 12 ms (`fadeHit`), as one drum on a real machine can only sound once.
//
// Each track's Pitch, Decay and Tone knobs (0–1, the middle is its usual
// sound) shape it, and so does the kit: the same voices, tuned, lengthened,
// brightened and driven differently (808, 909, DUSTY, ROOM, ELECTRO, TRAP).

import { TRACKS, type Track } from './model';

export interface Knobs { pitch: number; decay: number; tone: number }
type Wave = 'sine' | 'triangle' | 'square';
/** What the kit does to a voice: pitch (×), decay (×), the tone (0–1, the knob's plus the kit's), drive (0–1), the tonal parts' wave. */
interface Shape { pm: number; dm: number; tone: number; drive: number; wave: Wave }

const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const semis = (k: Knobs, range = 12) => Math.pow(2, ((k.pitch - 0.5) * 2 * range) / 12);
const TAU = Math.PI * 2;

// ---------- the workbench: buffers of samples ----------
/** One sound being made: its sample rate and length (every part is the same length). */
interface Job { sr: number; n: number }
/** The length a sound needs: its attack, then its decay down past −70 dB (`dec` is where it's at −43 dB). */
const lengthFor = (sr: number, att: number, dec: number) => Math.ceil((att + dec * 1.65 + 0.012) * sr);

/** A seeded noise (the same each time, so a sound made again is the same sound). */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return (s / 4294967296) * 2 - 1; };
}
/** The raw stuff, made once per sample rate: 4 s of noise, and 2 s of the metal (looping without a seam). */
interface Stock { noise: Float32Array; metal: Float32Array }
const stocks = new Map<number, Stock>();
function stock(sr: number): Stock {
  let st = stocks.get(sr);
  if (st) return st;
  const r = rng(7), noise = new Float32Array(sr * 4);
  for (let i = 0; i < noise.length; i++) noise[i] = r();
  // the metal: six band-limited squares at the classic odd ratios, and a little noise; its last 50 ms
  // fade into its first (equal power), so read round and round it never jumps
  const L = sr * 2, X = Math.round(sr * 0.05), j = { sr, n: L + X }, g = new Float32Array(j.n);
  for (const f of [205.3, 304.4, 369.6, 522.7, 540, 800]) mix(g, osc(j, 'square', at(f * 1.65)), null, 1 / 6);
  for (let i = 0; i < j.n; i++) g[i] += r() * 0.15;
  const metal = g.slice(0, L);
  for (let i = 0; i < X; i++) { const w = (Math.PI / 2) * (i / X); metal[i] = g[i] * Math.sin(w) + g[L + i] * Math.cos(w); }
  st = { noise, metal };
  stocks.set(sr, st);
  return st;
}
/** Noise for one sound (from the stock, at a place of its own). */
function noise(j: Job, seed: number): Float32Array {
  const src = stock(j.sr).noise, x = new Float32Array(j.n), N = src.length;
  let at = (seed * 104729) % N;
  for (let i = 0; i < j.n; i++) { x[i] = src[at]; if (++at === N) at = 0; }
  return x;
}
/** (the softened corner a band-limited square needs at each jump) */
function blep(t: number, dt: number): number {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
/** A frequency: a function of the time, or `f` plus falling parts `[amount, time constant]` (worked out step by step: quick). */
type Hz = ((t: number) => number) | { f: number; fall?: [number, number][] };
/** An oscillator; it starts at a zero crossing (the square, at its first edge, under the attack). */
function osc(j: Job, wave: Wave, hz: Hz): Float32Array {
  const x = new Float32Array(j.n);
  const fn = typeof hz === 'function' ? hz : null;
  const base = fn ? 0 : (hz as { f: number }).f, fall = fn ? [] : ((hz as { fall?: [number, number][] }).fall ?? []);
  const amt = fall.map(([a]) => a), mul = fall.map(([, tau]) => Math.exp(-1 / (tau * j.sr)));
  let ph = 0;
  for (let i = 0; i < j.n; i++) {
    let f = base;
    if (fn) f = fn(i / j.sr);
    else for (let q = 0; q < amt.length; q++) { f += amt[q]; amt[q] *= mul[q]; }
    const dt = Math.min(0.5, f / j.sr);
    if (wave === 'sine') x[i] = Math.sin(TAU * ph);
    else if (wave === 'triangle') x[i] = 1 - 4 * Math.abs(((ph + 0.25) % 1) - 0.5);
    else x[i] = (ph < 0.5 ? 1 : -1) + blep(ph, dt) - blep((ph + 0.5) % 1, dt);
    ph += dt;
    if (ph >= 1) ph -= 1;
  }
  return x;
}
/** A frequency gliding from `f0` to `f1` (most of the way in about `tau` × 2.3). */
const glide = (f0: number, f1: number, tau: number): Hz => ({ f: f1, fall: [[f0 - f1, tau]] });
/** A steady frequency. */
const at = (f: number): Hz => ({ f });

/** An RBJ biquad, run over `x` in place. */
function biquad(j: Job, x: Float32Array, type: 'lowpass' | 'highpass' | 'bandpass', f: number, q = 0.707): Float32Array {
  const w = (TAU * Math.min(f, j.sr * 0.45)) / j.sr, cw = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0: number, b1: number, b2: number;
  if (type === 'lowpass') { b1 = 1 - cw; b0 = b2 = b1 / 2; }
  else if (type === 'highpass') { b1 = -(1 + cw); b0 = b2 = (1 + cw) / 2; }
  else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al, a1 = -2 * cw, a2 = 1 - al;
  const B0 = b0 / a0, B1 = b1 / a0, B2 = b2 / a0, A1 = a1 / a0, A2 = a2 / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i], y0 = B0 * x0 + B1 * x1 + B2 * x2 - A1 * y1 - A2 * y2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    x[i] = y0;
  }
  return x;
}
/** An envelope: a smooth rise (half a cosine) over `att`, then an even decay (−43 dB at `dec`). Peak 1. Starts at `from` seconds. */
function env(j: Job, att: number, dec: number, from = 0): Float32Array {
  const e = new Float32Array(j.n), a = Math.max(1, Math.round(att * j.sr)), s0 = Math.round(from * j.sr), k = 5 / (dec * j.sr);
  for (let m = 0; m < a && s0 + m < j.n; m++) e[s0 + m] = 0.5 - 0.5 * Math.cos((Math.PI * m) / a);
  const r = Math.exp(-k);
  for (let i = s0 + a, v = 1; i < j.n; i++, v *= r) e[i] = v;
  return e;
}
/** Soft drive, keeping the peak where it was (so a driven drum is no louder, just fuller). */
function drive(x: Float32Array, amt: number): Float32Array {
  if (amt < 0.02) return x;
  const g = 1 + 4 * amt, d = Math.tanh(g);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(g * x[i]) / d;
  return x;
}
/** `into += part × env × level`. */
function mix(into: Float32Array, part: Float32Array, e: Float32Array | null, level: number): void {
  const n = Math.min(into.length, part.length);
  if (e) for (let i = 0; i < n; i++) into[i] += part[i] * e[i] * level;
  else for (let i = 0; i < n; i++) into[i] += part[i] * level;
}
const times = (a: Float32Array, b: Float32Array) => { for (let i = 0; i < a.length; i++) a[i] *= b[i]; return a; };
/** The hats' and cymbals' metal, played `p` times as fast (read round its loop, smoothly). */
function metal(j: Job, p: number, seed: number): Float32Array {
  const m = stock(j.sr).metal, L = m.length, x = new Float32Array(j.n);
  let pos = (seed * 7919) % L;
  for (let i = 0; i < j.n; i++) {
    const i0 = Math.floor(pos), fr = pos - i0, a = m[i0], b = m[i0 + 1 === L ? 0 : i0 + 1];
    x[i] = a + (b - a) * fr;
    pos += p;
    if (pos >= L) pos -= L;
  }
  return x;
}

// ---------- the voices ----------
/** A voice: makes its sound (at full velocity) for this kit and these knobs. */
type Voice = (sr: number, k: Knobs, s: Shape) => Float32Array;

/** A kick: a sine dropping fast, a click at the front (more with Tone). */
const kick: Voice = (sr, k, s) => {
  const p = semis(k, 7) * s.pm, dec = lerp(0.12, 1.1, k.decay ** 1.3) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.002, dec) }, out = new Float32Array(j.n);
  const body = times(osc(j, 'sine', { f: 46 * p, fall: [[6 * p, dec], [118 * p, 0.022]] }), env(j, 0.002, dec));
  const amt = 0.08 + s.drive * 0.6 + s.tone * 0.2;
  mix(out, drive(body, amt), null, 1 / (1 + 1.6 * Math.max(0, amt - 0.12)));   // (driven harder, it's fuller: a little lower keeps it as loud)
  mix(out, biquad(j, noise(j, 11), 'highpass', 2000), env(j, 0.0005, 0.012), 0.05 + 0.45 * s.tone);
  return out;
};
/** The boom: a long sub that slides down (an 808's bass drum, turned up). */
const boom: Voice = (sr, k, s) => {
  const p = semis(k, 12) * s.pm, dec = lerp(0.4, 2.4, k.decay) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.006, dec) }, out = new Float32Array(j.n);
  const body = times(osc(j, 'sine', { f: 38 * p, fall: [[4 * p, dec * 0.8], [68 * p, 0.03]] }), env(j, 0.006, dec));
  // (a round sub, warmed a little so a phone's small speaker still has something to play; a dirty kit, or the Tone knob past its middle, grits it up)
  mix(out, drive(body, 0.25 + s.drive * 0.5 + Math.max(0, s.tone - 0.55) * 0.8), null, 0.95);
  return out;
};
const snare: Voice = (sr, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.06, 0.42, k.decay) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.001, dec) }, out = new Float32Array(j.n);
  mix(out, osc(j, 'triangle', glide(240 * p, 180 * p, 0.015)), env(j, 0.0008, dec * 0.5), 0.55 * (1.1 - s.tone * 0.6));
  const n = biquad(j, biquad(j, noise(j, 21), 'bandpass', lerp(1100, 4200, s.tone) * Math.sqrt(p), 0.8), 'highpass', 400);
  mix(out, drive(times(n, env(j, 0.0008, dec)), s.drive), null, 0.6);
  return out;
};
/** A rimshot: two pitched knocks and a crack, very short. */
const rim: Voice = (sr, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.015, 0.09, k.decay) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.0006, Math.max(dec, 0.01)) }, out = new Float32Array(j.n);
  const w: Wave = s.wave === 'sine' ? 'triangle' : 'square';
  const knock = new Float32Array(j.n);
  for (const f of [480, 1720]) mix(knock, osc(j, w, at(f * p)), null, 1);
  mix(out, biquad(j, knock, 'bandpass', lerp(1200, 2600, s.tone) * p, 2.5), env(j, 0.0006, dec), 0.9);
  mix(out, biquad(j, noise(j, 31), 'highpass', 3000), env(j, 0.0005, 0.01), 0.3);
  return out;
};
/** A clap: three quick slaps, then the room's tail. */
const clap: Voice = (sr, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.08, 0.5, k.decay) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.036, dec) };
  const e = new Float32Array(j.n);
  const slap = (at: number, lvl: number, tau: number) => {
    const s0 = Math.round(at * sr), a = Math.round(0.0006 * sr);
    for (let i = s0; i < j.n; i++) {
      const m = i - s0, v = (m < a ? 0.5 - 0.5 * Math.cos((Math.PI * m) / a) : Math.exp(-(m - a) / (tau * sr))) * lvl;
      if (v > e[i]) e[i] = v;
    }
  };
  for (let i = 0; i < 3; i++) slap(i * 0.011, 0.75, 0.004);
  const tail = env(j, 0.002, dec, 0.034);
  for (let i = 0; i < j.n; i++) e[i] = Math.max(e[i], tail[i] * 0.6);
  return times(biquad(j, noise(j, 41), 'bandpass', lerp(800, 2400, s.tone) * p, 1.6), e).map(v => v * 1.25);
};
/** A hat: the metal, high-passed. (A closed hat chokes the open one: see the engine.) */
function hat(open: boolean): Voice {
  return (sr, k, s) => {
    const p = semis(k, 6) * Math.sqrt(s.pm);
    const dec = (open ? lerp(0.15, 1.1, k.decay) : lerp(0.02, 0.14, k.decay)) * s.dm;
    const j = { sr, n: lengthFor(sr, 0.0005, dec) };
    const hp = lerp(4500, 9500, s.tone);
    const m = biquad(j, metal(j, p, open ? 51 : 52), 'highpass', hp, 0.9);
    const out = new Float32Array(j.n);
    mix(out, m, env(j, 0.0005, dec), open ? 0.55 : 0.65);
    return out;
  };
}
/** A shaker: noise that swells in and out, high and narrow. */
const shaker: Voice = (sr, k, s) => {
  const p = semis(k) * Math.sqrt(s.pm), dec = lerp(0.04, 0.2, k.decay) * s.dm, att = 0.012 + 0.01 * (1 - s.tone);
  const j = { sr, n: lengthFor(sr, att, dec) }, out = new Float32Array(j.n);
  mix(out, biquad(j, noise(j, 61), 'bandpass', lerp(5000, 9000, s.tone) * p, 1.4), env(j, att, dec), 0.42);
  return out;
};
/** A tom at `base` Hz: a sine bending down, a little skin noise. */
function tom(base: number, seed: number): Voice {
  return (sr, k, s) => {
    const p = semis(k) * s.pm, dec = lerp(0.15, 0.9, k.decay) * s.dm;
    const j = { sr, n: lengthFor(sr, 0.003, dec) }, out = new Float32Array(j.n);
    const f0 = base * p, f1 = base * 0.64 * p, T = dec * 0.6;
    const body = times(osc(j, s.wave === 'square' ? 'triangle' : 'sine', (t) => (t < T ? f0 * Math.pow(f1 / f0, t / T) : f1)), env(j, 0.003, dec));
    mix(out, drive(body, s.drive * 0.6), null, 0.7);
    mix(out, biquad(j, noise(j, seed), 'lowpass', 3000), env(j, 0.0008, 0.03), 0.25 * (0.3 + s.tone));
    return out;
  };
}
/** A conga: a pitched knock with a slap of noise (more slap with Tone). */
const conga: Voice = (sr, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.05, 0.4, k.decay) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.001, dec) }, out = new Float32Array(j.n);
  mix(out, osc(j, 'sine', glide(420 * p, 300 * p, 0.012)), env(j, 0.001, dec), 0.6);
  mix(out, biquad(j, noise(j, 71), 'bandpass', 2500 * p, 2), env(j, 0.0005, 0.02), 0.5 * s.tone);
  return out;
};
/** A cowbell: two squares a fifth-ish apart, through a band; a quick strike, then the ring. */
const bell: Voice = (sr, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.06, 0.6, k.decay) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.03, dec) };
  const x = new Float32Array(j.n);
  for (const f of [540, 800]) mix(x, osc(j, 'square', at(f * p)), null, 1);
  biquad(j, x, 'bandpass', lerp(1400, 3200, s.tone) * p, 1.2);
  const ring = env(j, 0.001, dec, 0.03), a = Math.round(0.001 * sr), e = new Float32Array(j.n);
  for (let i = 0; i < j.n; i++) {
    const t = i / sr, rise = i < a ? 0.5 - 0.5 * Math.cos((Math.PI * i) / a) : 1;
    e[i] = rise * (0.12 + 0.24 * Math.exp(-t / 0.012)) * (t < 0.031 ? 1 : ring[i]);
  }
  return times(x, e);
};
/** A clave: a short high wooden click. */
const clave: Voice = (sr, k, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.02, 0.12, k.decay) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.0008, dec) }, out = new Float32Array(j.n);
  mix(out, osc(j, s.wave === 'square' ? 'triangle' : 'sine', at(lerp(2000, 3000, s.tone) * p)), env(j, 0.0008, dec), 0.55);
  return out;
};
/** A crash: metal and noise, long, washing out. */
const crash: Voice = (sr, k, s) => {
  const p = semis(k, 5) * Math.sqrt(s.pm), dec = lerp(0.5, 2.6, k.decay) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.004, dec) }, out = new Float32Array(j.n);
  const x = metal(j, 0.8 * p, 81);
  mix(x, noise(j, 82), null, 0.35);
  mix(out, biquad(j, x, 'highpass', lerp(3500, 7500, s.tone)), env(j, 0.004, dec), 0.38);
  return out;
};
/** A ride: the metal pinging, with a bell in it, a long even tail. */
const ride: Voice = (sr, k, s) => {
  const p = semis(k, 5) * Math.sqrt(s.pm), dec = lerp(0.4, 1.8, k.decay) * s.dm;
  const j = { sr, n: lengthFor(sr, 0.002, dec) }, out = new Float32Array(j.n);
  mix(out, biquad(j, metal(j, 1.15 * p, 91), 'bandpass', lerp(5000, 8500, s.tone), 0.9), env(j, 0.002, dec), 0.4);
  mix(out, osc(j, 'sine', at(3520 * p)), env(j, 0.001, dec * 0.6), 0.07);
  return out;
};

/** The voices, in track (and pad) order. */
const VOICES: Voice[] = [
  kick, boom, snare, rim, clap, hat(false), hat(true), shaker,
  tom(100, 101), tom(145, 102), tom(205, 103), conga, bell, clave, crash, ride,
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
];

/** The kit's low-pass on the whole groovebox (Hz; 0 = open). */
export const kitDirt = (kit: number): number => KIT_SETS[kit]?.dirt ?? 0;

// ---------- the made sounds ----------
/** (the knobs, to 1/64: closer than a turn can tell apart) */
const q = (v: number) => Math.round(clamp(v) * 64);
const made = new Map<string, AudioBuffer>();
/** The buffer for drum `tr` in kit `kitI` with these knobs (made now if it hasn't been). */
function sound(ctx: BaseAudioContext, tr: number, kitI: number, k: Knobs): AudioBuffer {
  const sr = ctx.sampleRate, key = `${sr}|${kitI}|${tr}|${q(k.pitch)}|${q(k.decay)}|${q(k.tone)}`;
  const have = made.get(key);
  if (have) { made.delete(key); made.set(key, have); return have; }   // (the most recently used, last)
  const kit = KIT_SETS[kitI] ?? KIT_SETS[0], id = TRACKS[tr] as Track, o = kit.v[id] ?? {};
  const kq: Knobs = { pitch: q(k.pitch) / 64, decay: q(k.decay) / 64, tone: q(k.tone) / 64 };
  const s: Shape = {
    pm: Math.pow(2, (kit.pitch + (o.p ?? 0)) / 12),
    dm: kit.dec * (o.d ?? 1),
    tone: clamp(kq.tone + kit.tone + (o.t ?? 0)),
    drive: kit.drive, wave: kit.wave,
  };
  const x = VOICES[tr](sr, kq, s);
  // the end: what's left (below −70 dB) eases to exactly zero over the last 10 ms
  const f = Math.min(x.length, Math.round(0.01 * sr));
  for (let i = 0; i < f; i++) x[x.length - f + i] *= 0.5 + 0.5 * Math.cos((Math.PI * (i + 1)) / f);
  // and none is ever past full level (a ringing rimshot, tuned to its band, can be)
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  if (peak > 0.95) for (let i = 0; i < x.length; i++) x[i] *= 0.95 / peak;
  const b = ctx.createBuffer(1, x.length, sr);
  b.getChannelData(0).set(x);
  made.set(key, b);
  if (made.size > 160) made.delete(made.keys().next().value!);
  return b;
}
/** Make the kit's sounds ahead of time (on start, and when the kit changes), so the first hits don't have to:
 * one at a time, between frames, so the page (and the clock) never waits long. A hit that comes first makes its own. */
let warming = 0;
export function warmKit(ctx: BaseAudioContext, kitI: number, knobs: Knobs[]): void {
  const job = ++warming, ks = knobs.map(k => ({ pitch: k.pitch, decay: k.decay, tone: k.tone }));
  let tr = 0;
  const next = () => {
    if (job !== warming || tr >= VOICES.length) return;
    if (ks[tr]) sound(ctx, tr, kitI, ks[tr]);
    tr++;
    setTimeout(next, 0);
  };
  setTimeout(next, 0);
}

// ---------- hits ----------
/** A hit: its sound playing, through its own level (its velocity). */
export interface Hit { g: GainNode; src: AudioBufferSourceNode; v: number }
/** Hit drum `tr` (0–15) on `out` at `t`, as kit `kit` plays it. */
export function drumHit(ctx: BaseAudioContext, out: AudioNode, tr: number, kitI: number, t: number, v: number, k: Knobs): Hit {
  const src = ctx.createBufferSource();
  src.buffer = sound(ctx, tr, kitI, k);
  const g = ctx.createGain();
  g.gain.value = v;
  src.connect(g).connect(out);
  src.start(t);
  src.onended = () => g.disconnect();
  return { g, src, v };
}
/** Fade a hit out from `t` over 12 ms (a straight ramp: the same in every browser), then stop it. */
export function fadeHit(h: Hit, t: number): void {
  h.g.gain.setValueAtTime(h.v, t);
  h.g.gain.linearRampToValueAtTime(0, t + 0.012);
  try { h.src.stop(t + 0.014); } catch { /* ended */ }
}
