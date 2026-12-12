// The sound lab's page side: plays a test phrase through HOMEBASE's synth with
// a preset (or any settings) in an OfflineAudioContext, and hands back the
// samples. See run.mjs.

import { Synth } from '../../src/home/synth';
import { SYNTH_PRESETS, type SynthSet } from '../../src/home/model';

export const SR = 48000;

/** The phrase: [MIDI note, start (s), length (s), velocity]. Low, short, a chord, a melody, very high, soft and hard. */
export const PHRASE: [number, number, number, number][] = [
  [36, 0.0, 0.8, 0.85],                                                   // a low note
  [48, 1.0, 0.22, 0.85], [51, 1.3, 0.22, 0.85], [55, 1.6, 0.22, 0.85],   // short notes
  [60, 2.0, 2.0, 0.85], [63, 2.0, 2.0, 0.85], [67, 2.0, 2.0, 0.85], [70, 2.0, 2.0, 0.85], // a chord, held
  [72, 4.6, 0.55, 0.85], [74, 5.1, 0.55, 0.85], [79, 5.6, 1.1, 0.85],    // a melody (a little legato)
  [84, 7.2, 0.6, 0.85],                                                   // very high
  [60, 8.3, 0.5, 0.35], [60, 9.0, 0.5, 1.0],                              // soft, then hard
];
export const LEN = 11;

function noiseBuf(ctx: BaseAudioContext): AudioBuffer {
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
  let s = 12345;
  for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x40000000) - 1; }
  return b;
}

/** Render the phrase (or `notes`) with a preset's name or settings: stereo samples. */
export async function render(which: string | SynthSet, notes = PHRASE, len = LEN): Promise<{ L: Float32Array; R: Float32Array }> {
  const set = typeof which === 'string' ? SYNTH_PRESETS[which] : which;
  const ctx = new OfflineAudioContext(2, Math.ceil(len * SR), SR);
  const syn = new Synth(ctx, noiseBuf(ctx), { ...set, arp: 'off' });
  syn.out.connect(ctx.destination);
  for (const [n, t, d, v] of notes) { syn.noteOn(n, 0.05 + t, v); syn.noteOff(n, 0.05 + t + d); }
  const buf = await ctx.startRendering();
  return { L: buf.getChannelData(0), R: buf.getChannelData(buf.numberOfChannels > 1 ? 1 : 0) };
}

/** Samples as base64 16-bit (for handing to node). */
export function pack(x: Float32Array): string {
  const a = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) a[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767)));
  let s = '';
  const u = new Uint8Array(a.buffer);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
export async function renderPacked(which: string | SynthSet): Promise<{ L: string; R: string; peak: number }> {
  const { L, R } = await render(which);
  let peak = 0;
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  return { L: pack(L), R: pack(R), peak };
}
export const NAMES = Object.keys(SYNTH_PRESETS);
