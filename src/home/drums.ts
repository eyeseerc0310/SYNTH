// drums.ts (HOMEBASE) — the groovebox's sixteen drum sounds, one per pad,
// made from oscillators and noise each time they're hit (no samples). Each
// track's Pitch, Decay and Tone knobs (0–1, the middle is its usual sound)
// shape it, and so does the kit: the same voices, tuned, lengthened,
// brightened and driven differently (808, 909, DUSTY, ROOM, ELECTRO, TRAP).
// The noise, the hats' metal and the soft-clip curve come from UNDERGROWTH's
// bank (made once per context).

import type { Bank } from '../forest/voices';
import type { Track } from './model';

type Ctx = BaseAudioContext;
export interface Knobs { pitch: number; decay: number; tone: number }
/** What the kit does to a voice: pitch (×), decay (×), the tone (0–1, the knob's plus the kit's), drive (0–1), the tonal parts' wave. */
interface Shape { pm: number; dm: number; tone: number; drive: number; wave: OscillatorType; dirt: number }

const semis = (k: Knobs, range = 12) => Math.pow(2, ((k.pitch - 0.5) * 2 * range) / 12);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const gain = (ctx: Ctx, v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
const filt = (ctx: Ctx, type: BiquadFilterType, f: number, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = Math.min(20000, f); b.Q.value = q; return b; };
/** How long a hit's sources run, in its decays (+80 ms): its envelope has eased to exactly 0 by then (see `ending`), so stopping them is silent. */
const TAIL = 1;
/** The end of a decay: at `T` the envelope (down to `v`, −43 dB) eases to exactly 0 over 20 ms, so the sources can stop there without a click. */
const END = Float32Array.from({ length: 16 }, (_, i) => 0.5 + 0.5 * Math.cos((Math.PI * i) / 15));
function ending(g: GainNode, T: number, v: number): void { g.gain.setValueCurveAtTime(END.map(x => x * v), T, 0.02); }
/** A smooth rise (half a cosine), for the low drums: their attack turns over into the decay without a corner. */
const RISE = Float32Array.from({ length: 32 }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / 31));
function envSmooth(g: GainNode, t: number, peak: number, dec: number, att: number): void {
  g.gain.setValueCurveAtTime(RISE.map(x => x * peak), t, att);
  g.gain.setTargetAtTime(0, t + att, dec / 5);
  ending(g, t + att + dec, peak * Math.exp(-5));
}
function env(g: GainNode, t: number, peak: number, dec: number, att = 0.001): void {
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + att);
  g.gain.setTargetAtTime(0, t + att, dec / 5);
  ending(g, t + att + dec, peak * Math.exp(-5));
}
/** The sources the hit being made starts (so it can be cut short when the next hit fades it out). */
let made: AudioScheduledSourceNode[] = [];
function noise(ctx: Ctx, bank: Bank, t: number, dur: number, buf: AudioBuffer = bank.noise): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  made.push(s);
  s.buffer = buf;
  s.loop = true;
  s.start(t, Math.random() * Math.max(0.01, buf.duration - 0.1));
  s.stop(t + dur);
  return s;
}
function osc(ctx: Ctx, type: OscillatorType, f: number, t: number): OscillatorNode {
  const o = ctx.createOscillator();
  made.push(o);
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  return o;
}
/** The drums' drive: tanh over ±4 (no gain of its own), so a hit driven hard rounds off and is never cut flat
 * (a shaper clamps whatever goes past its curve's ends: driven past them, the boom went square, and clicked). */
/** (what the drive's level comes back up by, so a driven drum is as loud as it was) */
const DRIVE_MAKEUP = 1.5;
const DRIVE = Float32Array.from({ length: 4096 }, (_, i) => Math.tanh(((i / 4095) * 2 - 1) * 4));
/** Into `out`, through the kit's drive (if it has any). */
function driven(ctx: Ctx, out: AudioNode, _bank: Bank, k: number): AudioNode {
  if (k < 0.02) return out;
  // (the input is a quarter, as the curve spans ±4: tanh of the signal × (1 + 4k))
  const pre = gain(ctx, (1 + 4 * k) / 4), sh = ctx.createWaveShaper(), post = gain(ctx, DRIVE_MAKEUP / (1 + 2.2 * k));
  sh.curve = DRIVE;
  pre.connect(sh).connect(post).connect(out);
  return pre;
}

type Voice = (ctx: Ctx, out: AudioNode, t: number, v: number, k: Knobs, bank: Bank, s: Shape) => GainNode | void;

/** A kick: a sine dropping fast, a click at the front (more with Tone). */
const kick: Voice = (ctx, out, t, v, k, bank, s) => {
  const p = semis(k, 7) * s.pm, dec = lerp(0.12, 1.1, k.decay ** 1.3) * s.dm;
  const o = osc(ctx, 'sine', 170 * p, t);
  o.frequency.exponentialRampToValueAtTime(52 * p, t + 0.05);
  o.frequency.setTargetAtTime(46 * p, t + 0.06, dec);
  const g = gain(ctx);
  env(g, t, v, dec, 0.002);
  o.connect(g).connect(driven(ctx, out, bank, 0.08 + s.drive * 0.6 + s.tone * 0.2));
  o.start(t); o.stop(t + TAIL * dec + 0.08);
  const cg = gain(ctx);
  env(cg, t, v * (0.05 + 0.45 * s.tone), 0.012, 0.0005);
  noise(ctx, bank, t, 0.03).connect(filt(ctx, 'highpass', 2000)).connect(cg).connect(out);
};

/** The boom: a long sub that slides down (an 808's bass drum, turned up). */
const boom: Voice = (ctx, out, t, v, k, bank, s) => {
  const p = semis(k, 12) * s.pm, dec = lerp(0.4, 2.4, k.decay) * s.dm;
  const o = osc(ctx, 'sine', 110 * p, t);
  o.frequency.exponentialRampToValueAtTime(42 * p, t + 0.08);
  o.frequency.setTargetAtTime(38 * p, t + 0.1, dec * 0.8);
  const g = gain(ctx);
  envSmooth(g, t, v * 0.9, dec, 0.006);
  // (a round, clean sub: only a dirty kit, or the Tone knob past its middle, grits it up; driven hard it went square, and every hit on top of the last one clicked)
  o.connect(g).connect(driven(ctx, out, bank, s.drive * 0.5 + Math.max(0, s.tone - 0.55) * 0.8));
  o.start(t); o.stop(t + TAIL * dec + 0.08);
};

const snare: Voice = (ctx, out, t, v, k, bank, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.06, 0.42, k.decay) * s.dm;
  const o = osc(ctx, 'triangle', 240 * p, t);
  o.frequency.exponentialRampToValueAtTime(180 * p, t + 0.04);
  const og = gain(ctx);
  env(og, t, v * 0.5 * (1.1 - s.tone * 0.6), dec * 0.5);
  o.connect(og).connect(out);
  o.start(t); o.stop(t + TAIL * dec + 0.08);
  const ng = gain(ctx);
  env(ng, t, v * 0.55, dec);
  noise(ctx, bank, t, TAIL * dec + 0.08).connect(filt(ctx, 'bandpass', lerp(1100, 4200, s.tone) * Math.sqrt(p), 0.8)).connect(filt(ctx, 'highpass', 400)).connect(ng).connect(driven(ctx, out, bank, s.drive));
};

/** A rimshot: two pitched knocks and a crack, very short. */
const rim: Voice = (ctx, out, t, v, k, bank, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.015, 0.09, k.decay) * s.dm;
  const bp = filt(ctx, 'bandpass', lerp(1200, 2600, s.tone) * p, 2.5);
  const g = gain(ctx);
  env(g, t, v * 0.9, dec);
  for (const f of [480, 1720]) { const o = osc(ctx, s.wave === 'sine' ? 'triangle' : 'square', f * p, t); o.connect(bp); o.start(t); o.stop(t + TAIL * dec + 0.08); }
  bp.connect(g).connect(out);
  const ng = gain(ctx);
  env(ng, t, v * 0.3, 0.01);
  noise(ctx, bank, t, 0.03).connect(filt(ctx, 'highpass', 3000)).connect(ng).connect(out);
};

const clap: Voice = (ctx, out, t, v, k, bank, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.08, 0.5, k.decay) * s.dm;
  const bp = filt(ctx, 'bandpass', lerp(800, 2400, s.tone) * p, 1.6);
  const g = gain(ctx);
  // three quick slaps, then the room's tail
  g.gain.setValueAtTime(0, t);
  for (let i = 0; i < 3; i++) {
    const at = t + i * 0.011;
    g.gain.setValueAtTime(v * 0.75, at);
    g.gain.setTargetAtTime(v * 0.1, at + 0.001, 0.003);
  }
  g.gain.setValueAtTime(v * 0.6, t + 0.034);
  g.gain.setTargetAtTime(0, t + 0.035, dec / 5);
  ending(g, t + 0.035 + dec, v * 0.6 * Math.exp(-5));
  noise(ctx, bank, t, TAIL * dec + 0.08).connect(bp).connect(g).connect(out);
};

/** A hat: the metal, high-passed. Returns its gain, so a closed hat can choke an open one. */
function hat(open: boolean): Voice {
  return (ctx, out, t, v, k, bank, s) => {
    const p = semis(k, 6) * Math.sqrt(s.pm);
    const dec = (open ? lerp(0.15, 1.1, k.decay) : lerp(0.02, 0.14, k.decay)) * s.dm;
    const src = noise(ctx, bank, t, TAIL * dec + 0.08, bank.metal);
    src.playbackRate.value = p;
    const g = gain(ctx);
    env(g, t, v * (open ? 0.42 : 0.5), dec);
    src.connect(filt(ctx, 'highpass', lerp(4500, 9500, s.tone))).connect(filt(ctx, 'peaking', 10000, 1)).connect(g).connect(out);
    return g;
  };
}

/** A shaker: noise that swells in and out, high and narrow. */
const shaker: Voice = (ctx, out, t, v, k, bank, s) => {
  const p = semis(k) * Math.sqrt(s.pm), dec = lerp(0.04, 0.2, k.decay) * s.dm;
  const g = gain(ctx);
  env(g, t, v * 0.42, dec, 0.012 + 0.01 * (1 - s.tone));
  noise(ctx, bank, t, TAIL * dec + 0.08).connect(filt(ctx, 'bandpass', lerp(5000, 9000, s.tone) * p, 1.4)).connect(g).connect(out);
};

/** A tom at `base` Hz: a sine bending down, a little skin noise. */
function tom(base: number): Voice {
  return (ctx, out, t, v, k, bank, s) => {
    const p = semis(k) * s.pm, dec = lerp(0.15, 0.9, k.decay) * s.dm;
    const o = osc(ctx, s.wave === 'square' ? 'triangle' : 'sine', base * p, t);
    o.frequency.exponentialRampToValueAtTime(base * 0.64 * p, t + dec * 0.6);
    const g = gain(ctx);
    envSmooth(g, t, v * 0.7, dec, 0.003);
    o.connect(g).connect(driven(ctx, out, bank, s.drive * 0.6));
    o.start(t); o.stop(t + TAIL * dec + 0.08);
    const ng = gain(ctx);
    env(ng, t, v * 0.25 * (0.3 + s.tone), 0.03);
    noise(ctx, bank, t, 0.05).connect(filt(ctx, 'lowpass', 3000)).connect(ng).connect(out);
  };
}

/** A conga: a pitched knock with a slap of noise (more slap with Tone). */
const conga: Voice = (ctx, out, t, v, k, bank, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.05, 0.4, k.decay) * s.dm;
  const o = osc(ctx, 'sine', 420 * p, t);
  o.frequency.exponentialRampToValueAtTime(300 * p, t + 0.03);
  const g = gain(ctx);
  env(g, t, v * 0.6, dec);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + TAIL * dec + 0.08);
  const ng = gain(ctx);
  env(ng, t, v * 0.5 * s.tone, 0.02);
  noise(ctx, bank, t, 0.04).connect(filt(ctx, 'bandpass', 2500 * p, 2)).connect(ng).connect(out);
};

/** A cowbell: two square waves a fifth-ish apart, through a band. */
const bell: Voice = (ctx, out, t, v, k, _bank, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.06, 0.6, k.decay) * s.dm;
  const bp = filt(ctx, 'bandpass', lerp(1400, 3200, s.tone) * p, 1.2);
  const g = gain(ctx);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(v * 0.36, t + 0.001);
  g.gain.setTargetAtTime(v * 0.12, t + 0.001, 0.012);
  g.gain.setTargetAtTime(0, t + 0.03, dec / 5);
  ending(g, t + 0.03 + dec, v * 0.14 * Math.exp(-5));
  for (const f of [540, 800]) { const o = osc(ctx, 'square', f * p, t); o.connect(bp); o.start(t); o.stop(t + TAIL * dec + 0.08); }
  bp.connect(g).connect(out);
};

/** A clave: a short high wooden click. */
const clave: Voice = (ctx, out, t, v, k, _bank, s) => {
  const p = semis(k) * s.pm, dec = lerp(0.02, 0.12, k.decay) * s.dm;
  const o = osc(ctx, s.wave === 'square' ? 'triangle' : 'sine', lerp(2000, 3000, s.tone) * p, t);
  const g = gain(ctx);
  env(g, t, v * 0.55, dec);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + TAIL * dec + 0.08);
};

/** A crash: metal and noise, long, washing out. */
const crash: Voice = (ctx, out, t, v, k, bank, s) => {
  const p = semis(k, 5) * Math.sqrt(s.pm), dec = lerp(0.5, 2.6, k.decay) * s.dm;
  const src = noise(ctx, bank, t, TAIL * dec + 0.08, bank.metal);
  src.playbackRate.value = 0.8 * p;
  const g = gain(ctx);
  env(g, t, v * 0.3, dec, 0.004);
  const hp = filt(ctx, 'highpass', lerp(3500, 7500, s.tone));
  src.connect(hp);
  noise(ctx, bank, t, TAIL * dec + 0.08).connect(gain(ctx, 0.35)).connect(hp);
  hp.connect(g).connect(out);
};

/** A ride: the metal pinging, with a bell in it, a long even tail. */
const ride: Voice = (ctx, out, t, v, k, bank, s) => {
  const p = semis(k, 5) * Math.sqrt(s.pm), dec = lerp(0.4, 1.8, k.decay) * s.dm;
  const src = noise(ctx, bank, t, TAIL * dec + 0.08, bank.metal);
  src.playbackRate.value = 1.15 * p;
  const g = gain(ctx);
  env(g, t, v * 0.34, dec, 0.002);
  src.connect(filt(ctx, 'bandpass', lerp(5000, 8500, s.tone), 0.9)).connect(g).connect(out);
  // the ping
  const o = osc(ctx, 'sine', 3520 * p, t);
  const pg = gain(ctx);
  env(pg, t, v * 0.07, dec * 0.6);
  o.connect(pg).connect(out);
  o.start(t); o.stop(t + TAIL * dec + 0.08);
};

/** The voices, in track (and pad) order. */
const VOICES: Voice[] = [
  kick, boom, snare, rim, clap, hat(false), hat(true), shaker,
  tom(100), tom(145), tom(205), conga, bell, clave, crash, ride,
];

// ---------- the kits ----------
/** A kit: how it shifts each voice (in semitones, × decay, + tone), its drive, wave and dirt (a low-pass on the whole kit, 0 = none). */
interface Kit {
  pitch: number; dec: number; tone: number; drive: number; wave: OscillatorType; dirt: number;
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

/** A hit: its own gain (at 1), and its sources, so the next hit can fade it out and stop them. */
export interface Hit { g: GainNode; src: AudioScheduledSourceNode[] }
/** Fade a hit out from `t` (a 12 ms smooth curve, no click), and stop its sources just after: a hit faded out costs nothing more. */
export function fadeHit(h: Hit, t: number): void {
  try { h.g.gain.setValueCurveAtTime(FADE, t, 0.012); } catch { h.g.gain.setTargetAtTime(0, t, 0.004); }
  for (const s of h.src) { try { s.stop(t + 0.016); } catch { /* not started */ } }
}
/** Hit drum `tr` (0–15) on `out` at `t`, as kit `kit` plays it. */
export function drumHit(ctx: Ctx, out: AudioNode, tr: number, kitI: number, t: number, v: number, k: Knobs, bank: Bank, id: Track): Hit {
  const kit = KIT_SETS[kitI] ?? KIT_SETS[0];
  const o = kit.v[id] ?? {};
  const s: Shape = {
    pm: Math.pow(2, (kit.pitch + (o.p ?? 0)) / 12),
    dm: kit.dec * (o.d ?? 1),
    tone: clamp(k.tone + kit.tone + (o.t ?? 0)),
    drive: kit.drive, wave: kit.wave, dirt: kit.dirt,
  };
  const vca = gain(ctx, 1);
  vca.connect(out);
  made = [];
  VOICES[tr](ctx, vca, t, v, k, bank, s);
  const src = made;
  made = [];
  return { g: vca, src };
}
/** A smooth fade from 1 to 0 (a raised cosine): a hit faded out this way ends without a click. */
export const FADE = Float32Array.from({ length: 64 }, (_, i) => 0.5 + 0.5 * Math.cos((Math.PI * i) / 63));
