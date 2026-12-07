// The pop detector's page side: renders HOMEBASE patterns through the real
// studio (drums, synth, mixer, master) in an OfflineAudioContext, and scans
// the result for clicks, clipping and DC. Run it with `npm run test:pop`.

import { Studio } from '../../src/home/engine';
import { DRUMS, SYNTH_PRESETS, newProject, emptyPattern, type Project } from '../../src/home/model';

const SR = 48000;

export interface Pattern {
  name: string;
  bpm: number;
  kit: number;
  bars: number;
  /** drum track → the steps (0–15) it plays, the same every bar */
  drums: Record<number, number[]>;
  /** the synth's first page: step → MIDI note (played with the Bass preset) */
  bass?: Record<number, number>;
  /** the bass track's decay knob (how long each note is held: 0.5 overlaps the next 16th, 0.15 lets go first) */
  bassHold?: number;
}

export interface Click { t: number; db: number; ratio: number }
export interface Result {
  name: string;
  peak: number;          // the output's highest sample
  over: number;          // samples past 1.0
  preLimiterPeakDb: number;
  dc: number;            // the mean of the whole render
  sub: number;           // the largest DC / sub-sonic swing: the output low-passed at 10 Hz (four poles), its peak
  clicks: Click[];
  onsets: number;        // how many hits and notes were scheduled
}

/** A project with nothing in it but what the pattern plays: drums into the mixer, the synth straight into the mixer too (no pedals). */
function projectFor(pt: Pattern): Project {
  const p = newProject();
  p.pats = p.pats.map(() => emptyPattern());
  p.cur = 0; p.chain = [0]; p.chainOn = false; p.swing = 0; p.bpm = pt.bpm; p.kit = pt.kit;
  p.pedals.forEach(x => (x.on = false));
  p.cables = [
    { from: 'gb.main', to: 'mx.in0', col: 0 },
    { from: 'gb.seq', to: 'syn.seq', col: 6 },
    { from: 'syn.out', to: 'mx.in1', col: 1 },
    { from: 'mx.out', to: 'spk.in', col: 2 },
  ];
  p.synth = { ...SYNTH_PRESETS.Bass };
  const pat = p.pats[0];
  for (const [tr, steps] of Object.entries(pt.drums)) for (const s of steps) pat.vel[+tr][s] = 3;
  for (const [s, n] of Object.entries(pt.bass ?? {})) { pat.vel[DRUMS][+s] = 3; pat.note[0][+s] = n; }
  p.tracks[DRUMS].decay = pt.bassHold ?? 0.5;
  return p;
}

/** Render a pattern through the studio. Channels 0–1: the output; 2–3: what reaches the speakers' input (before the limiter). */
async function render(pt: Pattern): Promise<{ out: Float32Array; pre: Float32Array; onsets: number[] }> {
  const p = projectFor(pt);
  const stepDur = 60 / pt.bpm / 4, steps = pt.bars * 16, len = Math.ceil((0.1 + steps * stepDur + 2.5) * SR);
  const ctx = new OfflineAudioContext(4, len, SR);
  const e = new Studio(p) as unknown as Record<string, any>;
  try { await e.start(ctx); } catch { /* (an offline context can't be resumed before it renders: the studio is built by then) */ }
  clearInterval(e.timer);
  // the output at full level, from the first sample (the page's volume and its fade in are the listener's)
  e.volume.gain.cancelScheduledValues(0); e.volume.gain.setValueAtTime(1, 0);
  e.volume.disconnect();
  const m = ctx.createChannelMerger(4), a = ctx.createChannelSplitter(2), b = ctx.createChannelSplitter(2);
  e.volume.connect(a); a.connect(m, 0, 0); a.connect(m, 1, 1);
  e.jacks.get('spk.in').connect(b); b.connect(m, 0, 2); b.connect(m, 1, 3);
  m.connect(ctx.destination);
  // the conductor, by hand: every step at its time on the grid
  e.events = []; e.playing = true; e.step = 0; e.patStep = 0;
  let t = 0.1;
  for (let i = 0; i < steps; i++) { e.schedule(t); t += stepDur; e.advance(); }
  e.playing = false;
  const onsets = (e.events as { t: number; k: string }[]).filter(x => x.k === 'hit' || x.k === 'note').map(x => x.t);
  const buf = await ctx.startRendering();
  return { out: buf.getChannelData(0), pre: buf.getChannelData(2), onsets };
}

/** Clicks: where the signal's second difference (how much its slope changes from one sample to the next)
 * jumps far past what the sound around it does, on both sides (so a hit that starts noisy isn't one;
 * a sound cut off, or a level that steps, is). Flags within 5 ms are one click. */
export function findClicks(x: Float32Array, sr = SR, k = 8, floor = 0.0003): Click[] {
  const n = x.length, d2 = new Float32Array(n);
  for (let i = 2; i < n; i++) d2[i] = x[i] - 2 * x[i - 1] + x[i - 2];
  const sq = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sq[i + 1] = sq[i] + d2[i] * d2[i];
  const W = Math.round(0.005 * sr), G = Math.round(0.0005 * sr);
  const rms = (a: number, b: number) => { a = Math.max(0, a); b = Math.min(n, b); return b > a ? Math.sqrt((sq[b] - sq[a]) / (b - a)) : 0; };
  const out: Click[] = [];
  let last = -1e9;
  for (let i = 2; i < n; i++) {
    const v = Math.abs(d2[i]);
    if (v < floor) continue;
    const around = Math.max(rms(i - W, i - G), rms(i + G, i + W));
    const ratio = v / Math.max(around, 1e-9);
    if (ratio < k) continue;
    if (i - last < 0.005 * sr) { const c = out[out.length - 1]; if (ratio > c.ratio) { c.ratio = ratio; c.db = 20 * Math.log10(v); } continue; }
    last = i;
    out.push({ t: i / sr, db: 20 * Math.log10(v), ratio });
  }
  return out;
}

function scan(name: string, out: Float32Array, pre: Float32Array, onsets: number): Result {
  let peak = 0, over = 0, sum = 0, prePeak = 0;
  for (let i = 0; i < out.length; i++) { const a = Math.abs(out[i]); peak = Math.max(peak, a); if (a > 1) over++; sum += out[i]; prePeak = Math.max(prePeak, Math.abs(pre[i])); }
  // what's below 10 Hz: two RBJ low-passes in a row (a kick's 40 Hz is ~50 dB down; a drift or offset passes)
  const lp = Float32Array.from(out);
  for (let pass = 0; pass < 2; pass++) {
    const w = (2 * Math.PI * 10) / SR, cw = Math.cos(w), al = Math.sin(w) / (2 * 0.707), a0 = 1 + al;
    const b0 = (1 - cw) / 2 / a0, b1 = (1 - cw) / a0, a1 = (-2 * cw) / a0, a2 = (1 - al) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < lp.length; i++) { const x0 = lp[i], y0 = b0 * x0 + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x0; y2 = y1; y1 = y0; lp[i] = y0; }
  }
  let sub = 0;
  for (let i = 0; i < lp.length; i++) sub = Math.max(sub, Math.abs(lp[i]));
  return { name, peak, over, preLimiterPeakDb: 20 * Math.log10(prePeak || 1e-9), dc: sum / out.length, sub, clicks: findClicks(out), onsets };
}

export async function run(pt: Pattern): Promise<Result> {
  const r = await render(pt);
  return scan(pt.name, r.out, r.pre, r.onsets.length);
}

/** The detector's own check: a sine cut off mid-cycle must show a click; the same sine faded out must not. */
export async function selfTest(): Promise<{ hardStop: number[]; faded: number[] }> {
  const one = async (fade: boolean) => {
    const ctx = new OfflineAudioContext(1, SR, SR), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 55; o.connect(g).connect(ctx.destination);
    g.gain.setValueAtTime(0, 0.1); g.gain.linearRampToValueAtTime(0.5, 0.103);
    if (fade) { g.gain.setValueAtTime(0.5, 0.5); g.gain.linearRampToValueAtTime(0, 0.51); }
    o.start(0.1); o.stop(fade ? 0.52 : 0.513);
    return findClicks((await ctx.startRendering()).getChannelData(0)).map(c => c.db);
  };
  return { hardStop: await one(false), faded: await one(true) };
}

/** For looking into a flagged click: the output's samples around time t (±ms), and the onsets near it. */
export async function around(pt: Pattern, t: number, ms = 4): Promise<{ x: number[]; pre: number[]; onsets: number[]; i0: number }> {
  const r = await render(pt), i0 = Math.round((t - ms / 1000) * SR), i1 = Math.round((t + ms / 1000) * SR);
  return { x: Array.from(r.out.subarray(i0, i1)), pre: Array.from(r.pre.subarray(i0, i1)), onsets: r.onsets.filter(o => Math.abs(o - t) < 0.2), i0 };
}

/** For looking into flags: the clicks in the output and before the master, each with how long after the last onset it falls. */
export async function where(pt: Pattern): Promise<{ out: (Click & { after: number })[]; pre: (Click & { after: number })[] }> {
  const r = await render(pt);
  const tag = (c: Click) => ({ ...c, after: c.t - Math.max(-1, ...r.onsets.filter(o => o <= c.t)) });
  return { out: findClicks(r.out).map(tag), pre: findClicks(r.pre).map(tag) };
}
