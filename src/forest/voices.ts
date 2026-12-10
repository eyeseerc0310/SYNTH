// voices.ts — every sound in UNDERGROWTH, made from oscillators, filters and
// noise (no recordings). Each voice is a function that schedules one note at
// an exact time on the audio clock into a bus, and cleans up after itself.
//
// DRUMS. The kick is a sine that drops in pitch (the punch) with a click on
// top; the snare is noise through a band filter plus two tones; the clap is
// three quick bursts and a tail; hats are six detuned square waves (worked
// out once into a buffer) through a high filter; the perc is a shaker,
// a woodblock, toms tuned to the key and clicks. Four kits shape them all.
//
// PITCHED. Bass: sub (a pure low sine), pluck (a filtered saw) or acid (a
// saw through a resonant filter, with accents and slides). Chords: pads,
// stabs or soft electric keys. Lead: the dragonfly, flute, square or bell. Arp: pluck, bell
// or glass. And the forest itself: wind, birds by day, crickets at night,
// vinyl crackle, risers and reverse swells.

import type { BassSound, Kit } from './patterns';
import { loopFold, loopTail } from '../shared/dsp';

const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// ---------- the bank: buffers and curves made once per context ----------
export interface Bank { noise: AudioBuffer; metal: AudioBuffer; crackle: AudioBuffer; drive: WaveShaperNode['curve']; ceiling: WaveShaperNode['curve'] }

export function makeBank(ctx: BaseAudioContext): Bank {
  const sr = ctx.sampleRate;
  // white noise, a second long
  const noise = ctx.createBuffer(1, sr, sr);
  { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  // the hats' metal: six square waves at the classic odd ratios, summed
  const metal = ctx.createBuffer(1, Math.floor(sr * 0.8), sr);
  {
    const d = metal.getChannelData(0);
    const f = [205.3, 304.4, 369.6, 522.7, 540, 800].map(x => x * 1.65);
    const ph = f.map(() => Math.random());
    for (let i = 0; i < d.length; i++) {
      let v = 0;
      for (let j = 0; j < 6; j++) { ph[j] += f[j] / sr; v += (ph[j] % 1) < 0.5 ? 1 : -1; }
      d[i] = v / 6 + (Math.random() * 2 - 1) * 0.15;
    }
  }
  // vinyl: a soft hiss with faint dust ticks (no pops: they sound like a fault, not a record) (loops without a seam)
  const len = Math.floor(sr * 6);
  const crackle = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = loopTail(len, sr);
    let lp = 0;
    for (let i = 0; i < d.length; i++) { lp += 0.08 * ((Math.random() * 2 - 1) - lp); d[i] = lp * 0.08; }
    for (let i = 0, n = 6 * 24; i < n; i++) {
      const at = Math.floor(Math.random() * (d.length - 200));
      const amp = 0.06 * (0.3 + 0.7 * Math.random());
      const L = 6 + Math.floor(Math.random() * 30);
      for (let k = 0; k < L; k++) d[at + k] += amp * (Math.random() * 2 - 1) * Math.exp(-6 * k / L);
    }
    crackle.copyToChannel(loopFold(d, len), ch);
  }
  // a soft saturation curve (the punchy kit's drive)
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2); }
  // the master's ceiling: untouched up to 0.85, then easing into 1 (it only ever
  // meets the odd peak the limiter lets past). Its input is halved first, so it
  // covers ±2 and nothing is ever cut flat.
  const ceiling = new Float32Array(2048);
  for (let i = 0; i < ceiling.length; i++) {
    const x = ((i / 2047) * 2 - 1) * 2, a = Math.abs(x);
    const y = a <= 0.85 ? a : 0.85 + 0.15 * Math.tanh((a - 0.85) / 0.15);
    ceiling[i] = (Math.sign(x) * y) / 2;
  }
  return { noise, metal, crackle, drive: curve, ceiling };
}

// ---------- small helpers ----------
type Ctx = BaseAudioContext;
const gainAt = (ctx: Ctx, v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
const filt = (ctx: Ctx, type: BiquadFilterType, f: number, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
/** A quick attack, then an exponential fall to nothing by `dec` seconds. */
function hitEnv(g: GainNode, t: number, peak: number, dec: number, att = 0.002): void {
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + att);
  g.gain.setTargetAtTime(0, t + att, dec / 5);
}
/** Noise from the bank, from a random place in it. */
function noiseSrc(ctx: Ctx, bank: Bank, t: number, dur: number): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = bank.noise;
  s.loop = true;
  s.start(t, Math.random() * 0.8);
  s.stop(t + dur);
  return s;
}

// ---------- kits ----------
interface KitShape {
  kick: { f0: number; f1: number; drop: number; dec: number; click: number; drive: number; lp: number };
  snare: { bp: number; dec: number; tone: number; toneHz: number };
  hat: { hp: number; dec: number; level: number };
}
export const KITS: Record<Kit, KitShape> = {
  soft: { kick: { f0: 118, f1: 50, drop: 0.07, dec: 0.36, click: 0.12, drive: 0, lp: 3200 }, snare: { bp: 1500, dec: 0.16, tone: 0.55, toneHz: 180 }, hat: { hp: 6500, dec: 1, level: 0.7 } },
  punchy: { kick: { f0: 165, f1: 52, drop: 0.05, dec: 0.4, click: 0.45, drive: 1, lp: 9000 }, snare: { bp: 2100, dec: 0.17, tone: 0.45, toneHz: 200 }, hat: { hp: 8000, dec: 0.9, level: 0.85 } },
  dusty: { kick: { f0: 128, f1: 48, drop: 0.06, dec: 0.32, click: 0.25, drive: 0.5, lp: 2200 }, snare: { bp: 1300, dec: 0.14, tone: 0.5, toneHz: 170 }, hat: { hp: 5200, dec: 0.8, level: 0.6 } },
  electronic: { kick: { f0: 140, f1: 44, drop: 0.09, dec: 0.85, click: 0.18, drive: 0.35, lp: 6000 }, snare: { bp: 2600, dec: 0.22, tone: 0.35, toneHz: 230 }, hat: { hp: 9000, dec: 1.2, level: 0.8 } },
};

// ---------- drums ----------
export function kick(ctx: Ctx, out: AudioNode, t: number, vel: number, kit: Kit, bank: Bank): void {
  const k = KITS[kit].kick;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(k.f0, t);
  o.frequency.exponentialRampToValueAtTime(k.f1, t + k.drop);
  o.frequency.setTargetAtTime(k.f1 * 0.94, t + k.drop, k.dec);
  const g = gainAt(ctx);
  hitEnv(g, t, vel, k.dec, 0.003);
  const lp = filt(ctx, 'lowpass', k.lp);
  let tail: AudioNode = o.connect(g);
  if (k.drive) {
    const ws = ctx.createWaveShaper();
    ws.curve = bank.drive;
    const pre = gainAt(ctx, 1 + 1.6 * k.drive), post = gainAt(ctx, 1 / (1 + 0.5 * k.drive));
    tail = tail.connect(pre).connect(ws).connect(post);
  }
  tail.connect(lp).connect(out);
  o.start(t);
  o.stop(t + k.dec * 1.6 + 0.05);
  // the click: a tick of noise at the front
  if (k.click > 0) {
    const n = noiseSrc(ctx, bank, t, 0.03);
    const cg = gainAt(ctx);
    hitEnv(cg, t, vel * k.click * 0.6, 0.012, 0.0008);
    n.connect(filt(ctx, 'highpass', 1800)).connect(cg).connect(out);
  }
}

export type SnareKind = 'snare' | 'clap' | 'rim' | 'ghost';
export function snare(ctx: Ctx, out: AudioNode, t: number, vel: number, kit: Kit, bank: Bank, kind: SnareKind): void {
  const s = KITS[kit].snare;
  if (kind === 'rim') {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1750, t);
    o.frequency.exponentialRampToValueAtTime(1100, t + 0.02);
    const g = gainAt(ctx);
    hitEnv(g, t, vel * 0.5, 0.035, 0.0008);
    o.connect(filt(ctx, 'bandpass', 1600, 3)).connect(g).connect(out);
    o.start(t); o.stop(t + 0.08);
    const n = noiseSrc(ctx, bank, t, 0.04), ng = gainAt(ctx);
    hitEnv(ng, t, vel * 0.25, 0.02, 0.0008);
    n.connect(filt(ctx, 'highpass', 3500)).connect(ng).connect(out);
    return;
  }
  if (kind === 'clap') {
    const n = noiseSrc(ctx, bank, t, 0.4);
    const bp = filt(ctx, 'bandpass', 1150, 1.1);
    const g = gainAt(ctx);
    g.gain.setValueAtTime(0, t);
    for (const d of [0, 0.011, 0.022]) {   // three hands, nearly together
      g.gain.setValueAtTime(vel * 0.9, t + d);
      g.gain.setTargetAtTime(vel * 0.12, t + d + 0.001, 0.003);
    }
    g.gain.setValueAtTime(vel * 0.55, t + 0.033);
    g.gain.setTargetAtTime(0, t + 0.034, 0.05);
    n.connect(bp).connect(g).connect(out);
    return;
  }
  const v = kind === 'ghost' ? vel * 0.3 : vel;
  const dec = kind === 'ghost' ? s.dec * 0.55 : s.dec;
  const n = noiseSrc(ctx, bank, t, dec * 1.5 + 0.05);
  const g = gainAt(ctx);
  hitEnv(g, t, v * (1 - s.tone * 0.4), dec, 0.001);
  n.connect(filt(ctx, 'bandpass', s.bp, 0.8)).connect(filt(ctx, 'highpass', 400)).connect(g).connect(out);
  // the body: two tones that drop a little
  for (const [m, a] of [[1, 1], [1.78, 0.5]] as const) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(s.toneHz * m * 1.25, t);
    o.frequency.exponentialRampToValueAtTime(s.toneHz * m, t + 0.04);
    const og = gainAt(ctx);
    hitEnv(og, t, v * s.tone * a * 0.7, 0.09, 0.001);
    o.connect(og).connect(out);
    o.start(t); o.stop(t + 0.2);
  }
}

/** A hat. Returns its gain, so an open hat can be cut short by the next closed one. */
export function hat(ctx: Ctx, out: AudioNode, t: number, vel: number, kit: Kit, bank: Bank, open: boolean, openness: number): GainNode {
  const h = KITS[kit].hat;
  const s = ctx.createBufferSource();
  s.buffer = bank.metal;
  const dec = (open ? 0.22 + 0.35 * openness : 0.035 + 0.04 * openness) * h.dec;
  const g = gainAt(ctx);
  hitEnv(g, t, vel * h.level * (open ? 0.55 : 0.5), dec, 0.0008);
  s.connect(filt(ctx, 'highpass', h.hp)).connect(filt(ctx, 'peaking', 10000, 1)).connect(g).connect(out);
  s.start(t, Math.random() * 0.1);
  s.stop(t + dec * 1.8 + 0.02);
  return g;
}
/** Cut an open hat short (a closed hat chokes it, as on a real kit). */
export const choke = (g: GainNode, t: number) => { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.006); };

export type PercKind = 's' | 'w' | 't' | 'k';
/** Perc: shaker, woodblock, tom (pitched: `note`), click. */
export function perc(ctx: Ctx, out: AudioNode, t: number, vel: number, kind: PercKind, note: number, bank: Bank): void {
  if (kind === 's' || kind === 'k') {
    const shaker = kind === 's';
    const n = noiseSrc(ctx, bank, t, shaker ? 0.12 : 0.02);
    const g = gainAt(ctx);
    if (shaker) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.32, t + 0.012); g.gain.setTargetAtTime(0, t + 0.014, 0.022); }
    else hitEnv(g, t, vel * 0.4, 0.008, 0.0005);
    n.connect(filt(ctx, shaker ? 'bandpass' : 'highpass', shaker ? 6500 : 2800, shaker ? 1.2 : 0.7)).connect(g).connect(out);
    return;
  }
  const o = ctx.createOscillator();
  const f = hz(note);
  if (kind === 'w') {
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.04, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.015);
    const g = gainAt(ctx);
    hitEnv(g, t, vel * 0.42, 0.07, 0.0008);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + 0.15);
  } else {
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.7, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
    const g = gainAt(ctx);
    hitEnv(g, t, vel * 0.55, 0.3, 0.002);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + 0.45);
  }
}

// ---------- bass ----------
export function bass(ctx: Ctx, out: AudioNode, t: number, dur: number, note: number, vel: number, sound: BassSound, tone: number, from?: number, accent = false): void {
  const f = hz(note);
  const end = t + dur;
  const g = gainAt(ctx);
  const glide = (o: OscillatorNode, m = 1) => {
    if (from !== undefined) { o.frequency.setValueAtTime(hz(from) * m, t); o.frequency.exponentialRampToValueAtTime(f * m, t + 0.07); }
    else o.frequency.setValueAtTime(f * m, t);
  };
  if (sound === 'sub') {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator();
    o2.type = 'triangle';
    glide(o); glide(o2);
    const g2 = gainAt(ctx, 0.18);
    o.connect(g); o2.connect(g2).connect(g);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.9, t + 0.008);
    g.gain.setTargetAtTime(vel * 0.7, t + 0.01, 0.2);
    g.gain.setTargetAtTime(0, end, 0.04);
    g.connect(filt(ctx, 'lowpass', 420)).connect(out);
    for (const x of [o, o2]) { x.start(t); x.stop(end + 0.3); }
    return;
  }
  const o = ctx.createOscillator(), o2 = ctx.createOscillator();
  o.type = 'sawtooth';
  o2.type = sound === 'acid' ? 'square' : 'sawtooth';
  glide(o); glide(o2, sound === 'acid' ? 1 : 1.006);
  const lp = filt(ctx, 'lowpass', 200, sound === 'acid' ? 13 : 2.2);
  const top = sound === 'acid' ? (accent ? 3200 : 1600) * (0.5 + tone) : 1900 * (0.4 + tone);
  lp.frequency.setValueAtTime(sound === 'acid' ? 260 : 180, t);
  lp.frequency.linearRampToValueAtTime(top, t + 0.006);
  lp.frequency.setTargetAtTime(sound === 'acid' ? 300 : 220, t + 0.008, sound === 'acid' ? (accent ? 0.09 : 0.05) : 0.07);
  const mixA = gainAt(ctx, 0.5), mixB = gainAt(ctx, sound === 'acid' ? 0.15 : 0.5);
  o.connect(mixA).connect(lp); o2.connect(mixB).connect(lp);
  lp.connect(g).connect(out);
  const pk = vel * (sound === 'acid' ? (accent ? 0.5 : 0.36) : 0.55);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(pk, t + 0.004);
  g.gain.setTargetAtTime(pk * (sound === 'acid' ? 0.8 : 0.45), t + 0.006, 0.12);
  g.gain.setTargetAtTime(0, end, 0.02);
  for (const x of [o, o2]) { x.start(t); x.stop(end + 0.15); }
}

// ---------- chords ----------
/** A pad: two slightly detuned saws a note, through a soft filter; slow in, slow out. */
export function pad(ctx: Ctx, out: AudioNode, t: number, dur: number, notes: number[], vel: number, tone: number, reverse = false): void {
  const lp = filt(ctx, 'lowpass', 700 + 2200 * tone, 0.5);
  const g = gainAt(ctx);
  const pk = vel * 0.32 / Math.sqrt(notes.length);
  if (reverse) {
    // a reverse swell: rising from nothing to a peak at the end, then gone
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(pk * 1.3, t + dur);
    g.gain.setTargetAtTime(0, t + dur, 0.015);
    lp.frequency.setValueAtTime(400, t);
    lp.frequency.exponentialRampToValueAtTime(1500 + 3000 * tone, t + dur);
  } else {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(pk, t + Math.min(0.5, dur * 0.3));
    g.gain.setTargetAtTime(0, t + dur, 0.35);
  }
  lp.connect(g).connect(out);
  for (const n of notes) for (const d of [-7, 7]) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = hz(n);
    o.detune.value = d + (Math.random() - 0.5) * 4;
    o.connect(lp);
    o.start(t);
    o.stop(t + dur + (reverse ? 0.1 : 1.8));
  }
}

/** A stab: short and bright, the filter snapping shut. */
export function stab(ctx: Ctx, out: AudioNode, t: number, notes: number[], vel: number, tone: number, len = 0.22): void {
  const lp = filt(ctx, 'lowpass', 400, 1.5);
  lp.frequency.setValueAtTime(600, t);
  lp.frequency.linearRampToValueAtTime(1500 + 3500 * tone, t + 0.005);
  lp.frequency.setTargetAtTime(500, t + 0.006, len / 3);
  const g = gainAt(ctx);
  hitEnv(g, t, vel * 0.3 / Math.sqrt(notes.length), len, 0.004);
  lp.connect(g).connect(out);
  for (const n of notes) for (const [type, d] of [['sawtooth', -5], ['square', 5]] as const) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz(n);
    o.detune.value = d;
    o.connect(lp);
    o.start(t);
    o.stop(t + len * 1.6 + 0.05);
  }
}

/** Soft electric keys: a sine with a little bell on top, a slow wobble (the tape's). */
export function keys(ctx: Ctx, out: AudioNode, t: number, notes: number[], vel: number, tone: number, len = 1.6): void {
  const g = gainAt(ctx);
  hitEnv(g, t, vel * 0.34 / Math.sqrt(notes.length), len, 0.006);
  const lp = filt(ctx, 'lowpass', 1400 + 2800 * tone, 0.4);
  lp.connect(g).connect(out);
  const wow = (Math.random() - 0.5) * 10;
  for (const n of notes) {
    const o = ctx.createOscillator();
    o.frequency.value = hz(n);
    o.detune.value = wow;
    o.connect(lp);
    const b = ctx.createOscillator(), bg = gainAt(ctx);
    b.frequency.value = hz(n) * 4;
    hitEnv(bg, t, 0.12, 0.25, 0.002);
    b.connect(bg).connect(lp);
    for (const x of [o, b]) { x.start(t); x.stop(t + len * 1.2 + 0.1); }
  }
}

// ---------- lead and arp ----------
export type LeadSound = 'dragonfly' | 'flute' | 'square' | 'bell';
export type ArpSound = 'pluck' | 'bell' | 'glass';

/** The lead's note; `from` (a note) slides into it from there. */
export function lead(ctx: Ctx, out: AudioNode, t: number, dur: number, note: number, vel: number, sound: LeadSound, tone: number, bank: Bank, from: number | null = null): void {
  const f = hz(note);
  const g = gainAt(ctx);
  const end = t + dur;
  if (sound === 'dragonfly') {
    // the dragonfly: a soft, round whistle. A triangle, a sine a hair sharp
    // beside it (so it shimmers) and a faint octave above, bright as it sets
    // off and mellowing as it holds. It scoops up into each note (or slides
    // in from the last one, when it darts), and a slow vibrato comes in on the
    // long ones. Every part of it is the note itself, so it's always in key.
    const slide = from !== null ? Math.min(0.06, dur * 0.4) : 0.025;
    const f0 = from !== null ? hz(from) : f * Math.pow(2, -0.25 / 12);
    const pk = vel * 0.16;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(pk, t + (from !== null ? 0.012 : 0.018));
    g.gain.setTargetAtTime(pk * 0.8, t + 0.03, 0.3);
    g.gain.setTargetAtTime(0, end, 0.06);
    const lp = filt(ctx, 'lowpass', 1, 0.5);
    lp.frequency.setValueAtTime(Math.min(12000, f * 5 + 2400 * tone), t);
    lp.frequency.setTargetAtTime(f * 2.5 + 1200 * tone, t + 0.02, 0.2);
    const vib = ctx.createOscillator(), vg = gainAt(ctx);
    vib.frequency.value = 5;
    vg.gain.setValueAtTime(0, t);
    if (dur > 0.45) { vg.gain.setValueAtTime(0, t + 0.3); vg.gain.linearRampToValueAtTime(0.005, t + Math.min(dur, 0.75)); }
    vib.connect(vg);
    const oscs: OscillatorNode[] = [vib];
    for (const [type, k, lvl, cents] of [['triangle', 1, 1, 0], ['sine', 1, 0.6, 7], ['sine', 2, 0.1, 0]] as const) {
      const o = ctx.createOscillator(), og = gainAt(ctx), depth = gainAt(ctx);
      o.type = type;
      o.detune.value = cents;
      o.frequency.setValueAtTime(f0 * k, t);
      o.frequency.exponentialRampToValueAtTime(f * k, t + slide);
      og.gain.value = lvl;
      depth.gain.value = f * k;                   // the vibrato, as a share of the note
      vg.connect(depth).connect(o.frequency);
      o.connect(og).connect(lp);
      oscs.push(o);
    }
    lp.connect(g).connect(out);
    for (const o of oscs) { o.start(t); o.stop(end + 0.5); }
    return;
  }
  if (sound === 'bell') {
    // a bell whose overtones are the note's own (its octave, the fifth above
    // that, two octaves), so every bit of it is in the key: bright as it's
    // struck, the upper ones dying first; it rings for its note and dies away
    // as the note ends, never on over the next one
    const ring = Math.min(1.4, Math.max(0.35, dur * 1.2));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.2, t + 0.002);
    g.gain.setTargetAtTime(0, t + 0.002, ring / 4);
    g.gain.setTargetAtTime(0, t + dur, 0.06);
    const oscs: OscillatorNode[] = [];
    for (const [k, lvl, tc] of [[1, 1, 9], [2, 0.38, ring / 7], [3, 0.16, 0.12], [4, 0.14, 0.05]] as const) {
      const o = ctx.createOscillator(), pg = gainAt(ctx);
      o.frequency.value = f * k;
      pg.gain.setValueAtTime(lvl, t);
      pg.gain.setTargetAtTime(0, t, tc);
      o.connect(pg).connect(g);
      oscs.push(o);
    }
    g.connect(out);
    for (const o of oscs) { o.start(t); o.stop(t + dur + 0.5); }
    return;
  }
  const o = ctx.createOscillator();
  o.type = sound === 'square' ? 'square' : 'triangle';
  o.frequency.value = f;
  // vibrato that comes in after a moment
  const lfo = ctx.createOscillator(), lg = gainAt(ctx);
  lfo.frequency.value = 5.2;
  lg.gain.setValueAtTime(0, t);
  lg.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.4, dur));
  lfo.connect(lg).connect(o.frequency);
  const lp = filt(ctx, 'lowpass', sound === 'square' ? 1200 + 2600 * tone : 2400 + 2400 * tone, 0.6);
  const pk = vel * (sound === 'square' ? 0.12 : 0.24);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(pk, t + (sound === 'flute' ? 0.05 : 0.012));
  g.gain.setTargetAtTime(pk * 0.8, t + 0.06, 0.2);
  g.gain.setTargetAtTime(0, end, 0.07);
  o.connect(lp).connect(g).connect(out);
  if (sound === 'flute') {
    // breath: a little noise at the note's own height
    const n = noiseSrc(ctx, bank, t, dur + 0.3), ng = gainAt(ctx);
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(vel * 0.05, t + 0.03);
    ng.gain.setTargetAtTime(vel * 0.015, t + 0.05, 0.08);
    ng.gain.setTargetAtTime(0, end, 0.05);
    n.connect(filt(ctx, 'bandpass', f * 2, 3)).connect(ng).connect(out);
  }
  for (const x of [o, lfo]) { x.start(t); x.stop(end + 0.5); }
}

/**
 * A mushroom cap struck like a marimba bar: its note, with the note two
 * octaves up ringing briefly over it and a soft knock as the mallet lands.
 * Low ones ring longer. (Every part of it is the note, so it's always in key.)
 */
export function mallet(ctx: Ctx, out: AudioNode, t: number, note: number, vel: number, bank: Bank): void {
  const f = hz(note), ring = Math.min(1.2, Math.max(0.35, 180 / f + 0.2));
  const g = gainAt(ctx);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel * 0.2, t + 0.003);
  g.gain.setTargetAtTime(0, t + 0.003, ring / 4.5);
  const oscs: OscillatorNode[] = [];
  for (const [k, lvl, tc] of [[1, 1, 9], [4, 0.3, 0.035], [2, 0.12, 0.09]] as const) {
    const o = ctx.createOscillator(), pg = gainAt(ctx);
    o.frequency.value = f * k;
    pg.gain.setValueAtTime(lvl, t);
    pg.gain.setTargetAtTime(0, t, tc);
    o.connect(pg).connect(g);
    oscs.push(o);
  }
  // the mallet: a tick of soft noise
  const n = noiseSrc(ctx, bank, t, 0.03), ng = gainAt(ctx);
  hitEnv(ng, t, vel * 0.05, 0.012, 0.001);
  n.connect(filt(ctx, 'bandpass', Math.min(6000, f * 3), 1.2)).connect(ng).connect(out);
  g.connect(out);
  for (const o of oscs) { o.start(t); o.stop(t + ring + 0.3); }
}

export function arp(ctx: Ctx, out: AudioNode, t: number, note: number, vel: number, sound: ArpSound, tone: number): void {
  const f = hz(note);
  const g = gainAt(ctx);
  if (sound === 'pluck') {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const lp = filt(ctx, 'lowpass', 300, 3);
    lp.frequency.setValueAtTime(900 + 3500 * tone, t);
    lp.frequency.setTargetAtTime(300, t + 0.002, 0.05);
    hitEnv(g, t, vel * 0.18, 0.22, 0.002);
    o.connect(lp).connect(g).connect(out);
    o.start(t); o.stop(t + 0.4);
  } else if (sound === 'bell') {
    const c = ctx.createOscillator(), m = ctx.createOscillator(), mg = gainAt(ctx);
    c.frequency.value = f;
    m.frequency.value = f * 2;
    mg.gain.setValueAtTime(f * 1.6, t);
    mg.gain.setTargetAtTime(0, t, 0.08);
    m.connect(mg).connect(c.frequency);
    hitEnv(g, t, vel * 0.16, 0.5, 0.002);
    c.connect(g).connect(out);
    for (const x of [c, m]) { x.start(t); x.stop(t + 0.8); }
  } else {
    // glass: a soft, round blink of a note (an octave's shimmer on top that
    // fades at once), its attack eased so it never pokes out
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = gainAt(ctx);
    o.frequency.value = f;
    o2.frequency.value = f * 2;
    g2.gain.setValueAtTime(0.18, t);
    g2.gain.setTargetAtTime(0, t, 0.04);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.11, t + 0.012);
    g.gain.setTargetAtTime(0, t + 0.02, 0.16);
    const lp = filt(ctx, 'lowpass', 1800 + 2200 * tone, 0.5);
    o.connect(g); o2.connect(g2).connect(g);
    g.connect(lp).connect(out);
    for (const x of [o, o2]) { x.start(t); x.stop(t + 1); }
  }
}

// ---------- the forest ----------
/** A bird: a few quick whistles that swoop, on notes of the key. */
export function bird(ctx: Ctx, out: AudioNode, t: number, notes: number[], step: number, vel: number): void {
  notes.forEach((n, i) => {
    const at = t + i * step;
    const o = ctx.createOscillator(), g = gainAt(ctx);
    const f = hz(n);
    o.frequency.setValueAtTime(f * 0.86, at);
    o.frequency.exponentialRampToValueAtTime(f * 1.08, at + step * 0.35);
    o.frequency.exponentialRampToValueAtTime(f, at + step * 0.7);
    hitEnv(g, at, vel * 0.07, step * 0.8, 0.006);
    o.connect(g).connect(out);
    o.start(at); o.stop(at + step + 0.1);
  });
}
/** A cricket: a quick burst of chirps, high and buzzing, on the beat. */
export function cricket(ctx: Ctx, out: AudioNode, t: number, note: number, vel: number, pulses = 3, gap = 0.045): void {
  // each pulse a soft trill: a sine, its level wavering smoothly (the trill
  // goes through its own gain, inside the pulse's envelope, so it never clicks)
  const f = hz(note);
  for (let i = 0; i < pulses; i++) {
    const at = t + i * gap;
    const o = ctx.createOscillator(), am = ctx.createOscillator(), amg = gainAt(ctx, 0.35), trill = gainAt(ctx, 0.65), g = gainAt(ctx);
    o.frequency.value = f;
    am.frequency.value = 42;
    am.connect(amg).connect(trill.gain);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vel * 0.02, at + 0.006);
    g.gain.setTargetAtTime(0, at + 0.014, 0.008);
    o.connect(trill).connect(g).connect(out);
    for (const x of [o, am]) { x.start(at); x.stop(at + 0.07); }
  }
}
/** A riser: noise swept up through a band filter, growing over `dur` seconds. */
export function riser(ctx: Ctx, out: AudioNode, t: number, dur: number, vel: number, bank: Bank): void {
  const n = noiseSrc(ctx, bank, t, dur + 0.1);
  const bp = filt(ctx, 'bandpass', 300, 2.5);
  bp.frequency.setValueAtTime(300, t);
  bp.frequency.exponentialRampToValueAtTime(7000, t + dur);
  const g = gainAt(ctx);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vel * 0.22, t + dur);
  g.gain.setTargetAtTime(0, t + dur, 0.02);
  n.connect(bp).connect(g).connect(out);
}
/** A crash of noise as a drop lands. */
export function crash(ctx: Ctx, out: AudioNode, t: number, vel: number, bank: Bank): void {
  const s = ctx.createBufferSource();
  s.buffer = bank.metal;
  const g = gainAt(ctx);
  hitEnv(g, t, vel * 0.35, 0.9, 0.002);   // (gone before the metal runs out, a second in)
  s.connect(filt(ctx, 'highpass', 3500)).connect(g).connect(out);
  s.playbackRate.value = 0.8;
  s.start(t); s.stop(t + 0.8 / 0.8);
  const n = noiseSrc(ctx, bank, t, 2), ng = gainAt(ctx);
  hitEnv(ng, t, vel * 0.18, 1.8, 0.002);
  n.connect(filt(ctx, 'highpass', 5000)).connect(ng).connect(out);
}
/** A rustle of leaves: a soft, brief shush. */
export function rustle(ctx: Ctx, out: AudioNode, t: number, vel: number, bank: Bank): void {
  const n = noiseSrc(ctx, bank, t, 0.5), g = gainAt(ctx);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel * 0.08, t + 0.08);
  g.gain.setTargetAtTime(0, t + 0.1, 0.09);
  n.connect(filt(ctx, 'bandpass', 3200, 0.9)).connect(g).connect(out);
}

// ---------- rain and snails ----------
/**
 * A raindrop: a soft tick of bright noise (a hat's quiet cousin), each one
 * a little different in pitch and length; one landing in a puddle also
 * gives a tiny rising "plip" on a note of the chord (`plip`, MIDI).
 */
export function drop(ctx: Ctx, out: AudioNode, t: number, vel: number, bank: Bank, plip: number | null): void {
  const n = noiseSrc(ctx, bank, t, 0.14), g = gainAt(ctx);
  hitEnv(g, t, vel * 0.32, 0.03 + Math.random() * 0.035, 0.0015);
  n.connect(filt(ctx, 'bandpass', 2600 + Math.random() * 3800, 1.3)).connect(filt(ctx, 'highpass', 1400)).connect(g).connect(out);
  if (plip === null) return;
  // the bubble a drop leaves rings, its pitch rising as it closes
  const o = ctx.createOscillator(), og = gainAt(ctx), f = hz(plip);
  o.frequency.setValueAtTime(f * 0.72, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.035);
  og.gain.setValueAtTime(0, t);
  og.gain.linearRampToValueAtTime(vel * 0.045, t + 0.005);
  og.gain.setTargetAtTime(0, t + 0.008, 0.028);
  o.connect(og).connect(out);
  o.start(t); o.stop(t + 0.3);
}

/** A snail's note: it holds, and glides slowly to a new one. */
export interface Hum {
  /** Glide to `note` from `t`, taking about `glide` seconds. */
  to(note: number, t: number, glide: number): void;
  /** Fade in (1) or out (0) from `t`. */
  level(v: number, t: number, tc: number): void;
}
/**
 * A snail's voice: a soft, hollow held note (two triangles a hair apart,
 * an octave of sine beneath, all through a gentle filter), with a slow
 * vibrato and a slower breath in its level. It's always running; its level
 * says whether it's heard.
 */
export function hum(ctx: Ctx, out: AudioNode, note: number, tone: number): Hum {
  const f = hz(note);
  const lp = filt(ctx, 'lowpass', 900 + 1500 * tone, 0.5);
  const g = gainAt(ctx), breath = gainAt(ctx, 1);
  const vib = ctx.createOscillator(), vibD = gainAt(ctx, 5);
  vib.frequency.value = 4.2 + Math.random() * 1.2;
  vib.connect(vibD);
  const sway = ctx.createOscillator(), swayD = gainAt(ctx, 0.14);
  sway.frequency.value = 0.17 + Math.random() * 0.12;
  sway.connect(swayD).connect(breath.gain);
  const oscs: OscillatorNode[] = [];
  for (const [type, mul, det, lv] of [['triangle', 1, -5, 0.5], ['triangle', 1, 5, 0.5], ['sine', 0.5, 0, 0.45]] as const) {
    const o = ctx.createOscillator(), og = gainAt(ctx, lv);
    o.type = type;
    o.frequency.value = f * mul;
    o.detune.value = det;
    vibD.connect(o.detune);
    o.connect(og).connect(lp);
    oscs.push(o);
  }
  lp.connect(breath).connect(g).connect(out);
  const t0 = ctx.currentTime;
  for (const x of [...oscs, vib, sway]) x.start(t0);
  return {
    to(n, t, glide) {
      const fq = hz(n);
      oscs.forEach((o, i) => o.frequency.setTargetAtTime(fq * (i === 2 ? 0.5 : 1), t, glide / 3));
    },
    level(v, t, tc) { g.gain.setTargetAtTime(v * 0.04, t, tc); },
  };
}
