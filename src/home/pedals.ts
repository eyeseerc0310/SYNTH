// pedals.ts (HOMEBASE) — the effect pedals. Each has an IN and an OUT, two or
// three knobs (0–1) and a footswitch: off, the sound goes straight through
// (a quick crossfade, no click). Everything that could run away is tamed:
// drives are levelled after their clipping, the delay's repeats are
// soft-clipped inside the loop and never reach 1, the phaser's feedback stays
// below it.

import type { PedalKind } from './model';
import { hall } from '../shared/dsp';

type Ctx = BaseAudioContext;
const g = (ctx: Ctx, v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
const flt = (ctx: Ctx, type: BiquadFilterType, f: number, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const exp = (a: number, b: number, x: number) => a * Math.pow(b / a, x);

/** A clipping curve: soft (tanh) or hard and lopsided (fuzz). */
function curve(kind: 'soft' | 'fuzz' | 'tame', n = 2048): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = kind === 'soft' ? Math.tanh(x * 3) / Math.tanh(3)
      : kind === 'tame' ? Math.tanh(x)
      : Math.max(-0.7, Math.min(0.85, Math.tanh(x * 6 + 0.15) * 0.95));
  }
  return c;
}
const RECT = (() => { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) c[i] = Math.abs((i / 1023) * 2 - 1); return c; })();

/** What the looper says about itself (for its lights). */
export interface LoopState { state: 'empty' | 'armed' | 'rec' | 'play' | 'dub'; pos: number; len: number }
/** With a beat going: how many audio frames a bar lasts. */
export interface Grid { bar: number }

export interface Pedal {
  kind: PedalKind;
  input: GainNode;
  output: GainNode;
  set(k: number[], bpm: number): void;
  setOn(on: boolean): void;
  /**
   * The looper only. `arm`: it records from the first sound that comes in
   * (whole bars long, if there's a beat (`grid`) and SNAP is on; `grid` again
   * if the beat starts, stops or changes); `close` stops recording and it
   * plays round; `dub` / `play`: overdub on and off.
   */
  looper?: { arm(grid: Grid | null): void; grid(grid: Grid | null): void; disarm(): void; close(): void; dub(): void; play(): void };
  clear?(): void;
  loop?: LoopState;
}

/** A pedal with a wet path between in and out, and a bypass round it. */
function shell(ctx: Ctx, kind: PedalKind): { p: Pedal; wetIn: GainNode; wetOut: GainNode; dry: GainNode; wet: GainNode } {
  const input = g(ctx), output = g(ctx), dry = g(ctx, 0), wet = g(ctx, 1), wetIn = g(ctx), wetOut = g(ctx);
  input.connect(dry).connect(output);
  input.connect(wetIn);
  wetOut.connect(wet).connect(output);
  const p: Pedal = {
    kind, input, output, set: () => {},
    setOn(on) {
      const t = ctx.currentTime;
      wet.gain.setTargetAtTime(on ? 1 : 0, t, 0.008);
      dry.gain.setTargetAtTime(on ? 0 : 1, t, 0.008);
    },
  };
  return { p, wetIn, wetOut, dry, wet };
}

/** The reverb's three rooms (seconds, darkness): a small spring-ish box, a room, a hall. */
export const VERB_ROOMS: [number, number][] = [[0.9, 0.2], [2.2, 0.45], [4.5, 0.6]];

/** A pedal (`rooms`: the reverb's, if they were made ahead). */
export function makePedal(ctx: Ctx, kind: PedalKind, worklets: boolean, rooms?: ConvolverNode[]): Pedal {
  const { p, wetIn, wetOut } = shell(ctx, kind);
  const at = (param: AudioParam, v: number, tc = 0.03) => param.setTargetAtTime(v, ctx.currentTime, tc);

  if (kind === 'drive' || kind === 'fuzz') {
    const fuzz = kind === 'fuzz';
    const pre = g(ctx), ws = ctx.createWaveShaper(), tone = flt(ctx, 'lowpass', 3000), lvl = g(ctx);
    ws.curve = curve(fuzz ? 'fuzz' : 'soft');
    ws.oversample = '2x';
    const hp = flt(ctx, 'highpass', fuzz ? 60 : 90);
    wetIn.connect(hp).connect(pre).connect(ws).connect(tone).connect(lvl).connect(wetOut);
    p.set = k => {
      const drive = fuzz ? exp(4, 60, k[0]) : exp(1.2, 16, k[0]);
      at(pre.gain, drive);
      at(tone.frequency, exp(fuzz ? 600 : 900, 9000, k[1]));
      // (levelled: the clipped sound sits about as loud as the clean one at noon)
      at(lvl.gain, (fuzz ? 0.22 : 0.42) * exp(0.25, 2.2, k[2]) / Math.sqrt(Math.max(1, drive / 3)));
    };
  } else if (kind === 'crush') {
    const mix = g(ctx), dryIn = g(ctx);
    wetIn.connect(dryIn).connect(wetOut);
    if (worklets) {
      const w = new AudioWorkletNode(ctx, 'hb-crush', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      wetIn.connect(w).connect(flt(ctx, 'lowpass', 9000)).connect(mix).connect(wetOut);
      p.set = k => {
        at(w.parameters.get('bits')!, lerp(12, 2, k[0]));
        at(w.parameters.get('hold')!, Math.round(exp(1, 40, k[1])), 0.001);
        at(mix.gain, k[2] * 0.9); at(dryIn.gain, 1 - k[2]);
      };
    } else {
      // (no worklets: a stepped waveshaper does the bits)
      const ws = ctx.createWaveShaper();
      wetIn.connect(ws).connect(mix).connect(wetOut);
      let last = -1;
      p.set = k => {
        const bits = Math.round(lerp(12, 2, k[0]));
        if (bits !== last) {
          last = bits;
          const q = Math.pow(2, bits - 1), c = new Float32Array(4096);
          for (let i = 0; i < c.length; i++) c[i] = Math.round(((i / 4095) * 2 - 1) * q) / q;
          ws.curve = c;
        }
        at(mix.gain, k[2] * 0.9); at(dryIn.gain, 1 - k[2]);
      };
    }
  } else if (kind === 'wah') {
    // an envelope follower: the sound's level (rectified, smoothed) opens the filter
    const bp = flt(ctx, 'bandpass', 400, 4), rect = ctx.createWaveShaper(), smooth = flt(ctx, 'lowpass', 12), sens = g(ctx, 2000), lvl = g(ctx, 1.6);
    rect.curve = RECT;
    wetIn.connect(bp).connect(lvl).connect(wetOut);
    wetIn.connect(rect).connect(smooth).connect(sens).connect(bp.frequency);
    p.set = k => {
      at(sens.gain, exp(400, 9000, k[0]));
      at(bp.Q, lerp(1.5, 12, k[1]));
      at(bp.frequency, exp(200, 1400, k[2]));
      at(lvl.gain, 1.2 + k[1] * 0.4);
    };
  } else if (kind === 'chorus') {
    const mix = g(ctx), dryIn = g(ctx, 1);
    const lfo = ctx.createOscillator();
    lfo.start();
    const merge = ctx.createChannelMerger(2);
    const depths: GainNode[] = [];
    [0, 1].forEach(ch => {
      const d = ctx.createDelay(0.05);
      d.delayTime.value = 0.012 + ch * 0.004;
      const dg = g(ctx, 0.003);
      const inv = g(ctx, ch ? -1 : 1);
      lfo.connect(inv).connect(dg).connect(d.delayTime);
      depths.push(dg);
      wetIn.connect(d).connect(merge, 0, ch);
    });
    merge.connect(mix).connect(wetOut);
    wetIn.connect(dryIn).connect(wetOut);
    p.set = k => {
      at(lfo.frequency, exp(0.1, 6, k[0]));
      for (const d of depths) at(d.gain, lerp(0.0005, 0.007, k[1]));
      at(mix.gain, k[2] * 0.9); at(dryIn.gain, 1 - k[2] * 0.5);
    };
  } else if (kind === 'phaser') {
    const stages = [0, 1, 2, 3].map(() => flt(ctx, 'allpass', 800, 0.6));
    const lfo = ctx.createOscillator(), depth = g(ctx, 600), fb = g(ctx, 0.3), mixer = g(ctx, 0.5), dryIn = g(ctx, 0.5);
    lfo.start();
    let node: AudioNode = wetIn;
    for (const s of stages) { node.connect(s); node = s; lfo.connect(depth).connect(s.frequency); }
    node.connect(mixer).connect(wetOut);
    node.connect(fb).connect(stages[0]);
    wetIn.connect(dryIn).connect(wetOut);
    p.set = k => {
      at(lfo.frequency, exp(0.05, 5, k[0]));
      at(depth.gain, lerp(100, 900, k[1]));
      for (const s of stages) at(s.frequency, 300 + 500 * k[1]);
      at(fb.gain, lerp(0, 0.75, k[2]));
    };
  } else if (kind === 'trem') {
    // the beat's own pulse: the rate is a note length (half, quarter, eighth, triplet, sixteenth)
    const vca = g(ctx, 1), lfo = ctx.createOscillator(), shape = ctx.createWaveShaper(), depth = g(ctx, 0.5);
    lfo.start();
    lfo.connect(shape).connect(depth).connect(vca.gain);
    wetIn.connect(vca).connect(wetOut);
    let lastShape = -1;
    p.set = (k, bpm) => {
      const RATES = [0.5, 1, 2, 3, 4];
      const r = RATES[Math.min(4, Math.floor(k[1] * 5))];
      at(lfo.frequency, (bpm / 60) * r, 0.01);
      const sq = Math.round(k[2] * 8);
      if (sq !== lastShape) {
        lastShape = sq;
        const c = new Float32Array(512), hard = 1 + sq * 2;
        for (let i = 0; i < 512; i++) { const x = (i / 511) * 2 - 1; c[i] = Math.tanh(x * hard) / Math.tanh(hard); }
        shape.curve = c;
      }
      at(depth.gain, k[0] * 0.5);
      at(vca.gain, 1 - k[0] * 0.5);
    };
  } else if (kind === 'delay') {
    // repeats on the beat (a sixteenth up to a half note), each darker; soft-clipped in the loop, so it can't run away
    const d = ctx.createDelay(4), fb = g(ctx, 0.4), tone = flt(ctx, 'lowpass', 3000), tame = ctx.createWaveShaper(), wetG = g(ctx, 0.55), dryIn = g(ctx, 1);
    tame.curve = curve('tame');
    wetIn.connect(dryIn).connect(wetOut);
    wetIn.connect(d);
    d.connect(tone).connect(tame).connect(fb).connect(d);
    tone.connect(wetG).connect(wetOut);
    p.set = (k, bpm) => {
      const NOTES = [0.25, 0.5, 0.75, 1, 1.5, 2];
      const beats = NOTES[Math.min(5, Math.floor(k[0] * 6))];
      at(d.delayTime, (60 / bpm) * beats, 0.05);
      at(fb.gain, lerp(0, 0.82, k[1]));
      at(tone.frequency, exp(700, 9000, k[2]));
    };
  } else if (kind === 'verb') {
    // three rooms made once (a small spring-ish box, a room, a hall); Size picks between them
    const convs = rooms ?? VERB_ROOMS.map(([s, d]) => { const c = ctx.createConvolver(); c.buffer = hall(ctx, s, d); return c; });
    const sizes = convs.map(() => g(ctx, 0));
    const tone = flt(ctx, 'lowpass', 5000), wetG = g(ctx, 0.4), dryIn = g(ctx, 1), pre = flt(ctx, 'highpass', 200);
    wetIn.connect(dryIn).connect(wetOut);
    wetIn.connect(pre);
    convs.forEach((c, i) => pre.connect(c).connect(sizes[i]).connect(tone));
    tone.connect(wetG).connect(wetOut);
    p.set = k => {
      const x = k[1] * 2;
      sizes.forEach((s, i) => at(s.gain, Math.max(0, 1 - Math.abs(x - i)), 0.08));
      at(tone.frequency, exp(1200, 12000, k[2]));
      at(wetG.gain, k[0] * 1.1);
      at(dryIn.gain, 1 - k[0] * 0.45);
    };
  } else if (kind === 'comp') {
    const c = ctx.createDynamicsCompressor(), lvl = g(ctx);
    c.knee.value = 6;
    wetIn.connect(c).connect(lvl).connect(wetOut);
    p.set = k => {
      at(c.threshold, lerp(-6, -42, k[0]));
      at(c.ratio, lerp(2, 12, k[0]));
      at(c.attack, exp(0.001, 0.08, k[1]));
      c.release.value = 0.2;
      at(lvl.gain, exp(0.4, 2, k[2]) / (1 + k[0] * 0.6));
    };
  } else if (kind === 'loop') {
    // the dry sound always goes through; the loop plays on top of it
    wetIn.connect(wetOut);
    const lvl = g(ctx, 0.8);
    p.loop = { state: 'empty', pos: 0, len: 0 };
    if (worklets) {
      const w = new AudioWorkletNode(ctx, 'hb-loop', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      wetIn.connect(w).connect(lvl).connect(wetOut);
      // (what it says about itself counts once it has heard the last thing asked of it)
      let seq = 0;
      w.port.onmessage = e => { const d = e.data as LoopState & { seq: number }; if (d.seq >= seq) p.loop = { state: d.state, pos: d.pos, len: d.len }; };
      let snap = true;   // SNAP: with a beat going, the loop is whole bars long
      p.set = k => { at(lvl.gain, k[0]); snap = k[1] >= 0.25; };
      const say = (cmd: string, state?: LoopState['state'], extra: Record<string, unknown> = {}) => {
        w.port.postMessage({ cmd, seq: ++seq, ...extra });
        if (state) p.loop = { ...p.loop!, state };
      };
      p.looper = {
        arm: grid => say('arm', 'armed', { bar: snap && grid ? grid.bar : 0 }),
        grid: grid => say('grid', undefined, { bar: snap && grid ? grid.bar : 0 }),
        disarm: () => say('disarm', 'empty'),
        close: () => say('close'),
        dub: () => say('dub', 'dub'),
        play: () => say('play', 'play'),
      };
      p.clear = () => { w.port.postMessage({ cmd: 'clear', seq: ++seq }); p.loop = { state: 'empty', pos: 0, len: 0 }; };
    } else p.set = k => { at(lvl.gain, k[0]); };
    // (its footswitch records; the pedal is always in)
    p.setOn = () => {};
  }
  return p;
}
