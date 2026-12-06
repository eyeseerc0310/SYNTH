// drums.ts (HOMEBASE) — the groovebox's eight drum sounds, made from
// oscillators and noise each time they're hit (no samples). Each track's
// Pitch, Decay and Tone knobs (0–1, the middle is its usual sound) shape it.
// The noise, the hats' metal and the soft-clip curve come from UNDERGROWTH's
// bank (made once per context).

import type { Bank } from '../forest/voices';

type Ctx = BaseAudioContext;
export interface Knobs { pitch: number; decay: number; tone: number }

const semis = (k: Knobs, range = 12) => Math.pow(2, ((k.pitch - 0.5) * 2 * range) / 12);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const gain = (ctx: Ctx, v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
const filt = (ctx: Ctx, type: BiquadFilterType, f: number, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
function env(g: GainNode, t: number, peak: number, dec: number, att = 0.001): void {
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + att);
  g.gain.setTargetAtTime(0, t + att, dec / 5);
}
function noise(ctx: Ctx, bank: Bank, t: number, dur: number, buf: AudioBuffer = bank.noise): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.start(t, Math.random() * Math.max(0.01, buf.duration - 0.1));
  s.stop(t + dur);
  return s;
}

function kick(ctx: Ctx, out: AudioNode, t: number, v: number, k: Knobs, bank: Bank): void {
  const p = semis(k, 7), dec = lerp(0.12, 1.1, k.decay ** 1.3);
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(160 * p, t);
  o.frequency.exponentialRampToValueAtTime(50 * p, t + 0.055);
  o.frequency.setTargetAtTime(46 * p, t + 0.06, dec);
  const g = gain(ctx);
  env(g, t, v, dec, 0.002);
  // Tone: a click at the front and a little drive
  const drive = ctx.createWaveShaper();
  drive.curve = bank.drive;
  const pre = gain(ctx, 1 + 2 * k.tone), post = gain(ctx, 1 / (1 + 0.8 * k.tone));
  o.connect(g).connect(pre).connect(drive).connect(post).connect(out);
  o.start(t);
  o.stop(t + dec * 1.4 + 0.05);
  const n = noise(ctx, bank, t, 0.03);
  const cg = gain(ctx);
  env(cg, t, v * (0.05 + 0.4 * k.tone), 0.012, 0.0005);
  n.connect(filt(ctx, 'highpass', 2000)).connect(cg).connect(out);
}

function snare(ctx: Ctx, out: AudioNode, t: number, v: number, k: Knobs, bank: Bank): void {
  const p = semis(k), dec = lerp(0.06, 0.42, k.decay);
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(240 * p, t);
  o.frequency.exponentialRampToValueAtTime(180 * p, t + 0.04);
  const og = gain(ctx);
  env(og, t, v * 0.5 * (1.1 - k.tone * 0.6), dec * 0.5);
  o.connect(og).connect(out);
  o.start(t); o.stop(t + dec + 0.05);
  const n = noise(ctx, bank, t, dec + 0.05);
  const ng = gain(ctx);
  env(ng, t, v * 0.55, dec);
  n.connect(filt(ctx, 'bandpass', lerp(1100, 4200, k.tone) * Math.sqrt(p), 0.8)).connect(filt(ctx, 'highpass', 400)).connect(ng).connect(out);
}

function clap(ctx: Ctx, out: AudioNode, t: number, v: number, k: Knobs, bank: Bank): void {
  const p = semis(k), dec = lerp(0.08, 0.5, k.decay);
  const bp = filt(ctx, 'bandpass', lerp(800, 2400, k.tone) * p, 1.6);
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
  noise(ctx, bank, t, dec + 0.08).connect(bp).connect(g).connect(out);
}

/** A hat: the metal, high-passed. Returns its gain, so a closed hat can choke an open one. */
function hat(ctx: Ctx, out: AudioNode, t: number, v: number, k: Knobs, bank: Bank, open: boolean): GainNode {
  const p = semis(k, 6);
  const dec = open ? lerp(0.15, 1.1, k.decay) : lerp(0.02, 0.14, k.decay);
  const s = noise(ctx, bank, t, dec + 0.1, bank.metal);
  s.playbackRate.value = p;
  const g = gain(ctx);
  env(g, t, v * (open ? 0.42 : 0.5), dec);
  s.connect(filt(ctx, 'highpass', lerp(4500, 9500, k.tone))).connect(filt(ctx, 'peaking', 10000, 1)).connect(g).connect(out);
  return g;
}

function perc(ctx: Ctx, out: AudioNode, t: number, v: number, k: Knobs, bank: Bank): void {
  // a conga-ish knock: a pitched sine with a slap of noise (more slap with Tone)
  const p = semis(k), dec = lerp(0.05, 0.4, k.decay);
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(420 * p, t);
  o.frequency.exponentialRampToValueAtTime(300 * p, t + 0.03);
  const g = gain(ctx);
  env(g, t, v * 0.6, dec);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + dec + 0.05);
  const n = noise(ctx, bank, t, 0.04);
  const ng = gain(ctx);
  env(ng, t, v * 0.5 * k.tone, 0.02);
  n.connect(filt(ctx, 'bandpass', 2500 * p, 2)).connect(ng).connect(out);
}

function tom(ctx: Ctx, out: AudioNode, t: number, v: number, k: Knobs, bank: Bank): void {
  const p = semis(k), dec = lerp(0.15, 0.9, k.decay);
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(150 * p, t);
  o.frequency.exponentialRampToValueAtTime(95 * p, t + dec * 0.6);
  const g = gain(ctx);
  env(g, t, v * 0.7, dec);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + dec + 0.05);
  const n = noise(ctx, bank, t, 0.05);
  const ng = gain(ctx);
  env(ng, t, v * 0.25 * (0.3 + k.tone), 0.03);
  n.connect(filt(ctx, 'lowpass', 3000)).connect(ng).connect(out);
}

function cym(ctx: Ctx, out: AudioNode, t: number, v: number, k: Knobs, bank: Bank): void {
  const p = semis(k, 5), dec = lerp(0.5, 2.6, k.decay);
  const s = noise(ctx, bank, t, dec + 0.2, bank.metal);
  s.playbackRate.value = 0.8 * p;
  const n = noise(ctx, bank, t, dec + 0.2);
  const g = gain(ctx);
  env(g, t, v * 0.3, dec, 0.004);
  const hp = filt(ctx, 'highpass', lerp(3500, 7500, k.tone));
  s.connect(hp);
  n.connect(gain(ctx, 0.35)).connect(hp);
  hp.connect(g).connect(out);
}

export type Hit = (ctx: Ctx, out: AudioNode, t: number, v: number, k: Knobs, bank: Bank) => GainNode | void;
/** The voices, in track order (the closed and open hats share one). */
export const DRUM_VOICES: Hit[] = [
  kick, snare, clap,
  (c, o, t, v, k, b) => hat(c, o, t, v, k, b, false),
  (c, o, t, v, k, b) => hat(c, o, t, v, k, b, true),
  perc, tom, cym,
];
