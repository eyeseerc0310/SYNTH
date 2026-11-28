// dsp.ts — small building blocks shared by the audio code.

/** MIDI note number → frequency in Hz. A4 = note 69 = 440 Hz; each semitone ×2^(1/12). */
export const midiToFreq = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

/**
 * A tanh curve for a WaveShaper: smooth, symmetric saturation (like tape or
 * an overdriven amp). Its slope at zero is ~3, i.e. it amplifies quiet
 * signals 3×, so whoever uses it divides that back out (unity for quiet
 * sounds; only the peaks get rounded).
 */
export function tanhCurve(size = 2048): Float32Array<ArrayBuffer> {
  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    c[i] = Math.tanh(x * 3) / Math.tanh(3);
  }
  return c;
}

/**
 * The final safety clipper: untouched up to 0.8, then curving smoothly
 * towards 1.0 and never past it. The limiter before it does the real work.
 */
export function softClipCurve(size = 4096): Float32Array<ArrayBuffer> {
  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 4 - 2;
    const a = Math.abs(x);
    c[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2));
  }
  return c;
}

/** A couple of seconds of white noise for voices to loop. */
export function noiseBuffer(ctx: BaseAudioContext, seconds = 2): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/**
 * A reverb impulse response: decaying stereo noise. Each channel gets its own
 * noise (that's what sounds wide), and a low-pass that closes over time makes
 * the tail darker as it fades, like a real room. Impulses are cached by size,
 * so sounds with the same room share one.
 */
const impulses = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();
export function reverbImpulse(ctx: BaseAudioContext, size: number): AudioBuffer {
  let cache = impulses.get(ctx);
  if (!cache) impulses.set(ctx, (cache = new Map()));
  const key = Math.round(size * 20);
  const hit = cache.get(key);
  if (hit) return hit;
  size = key / 20;
  const len = Math.floor(ctx.sampleRate * (0.6 + size * 4.5));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 2.4 + (1 - size) * 2);
      lp += (0.9 - t * 0.75) * (Math.random() * 2 - 1 - lp);
      d[i] = lp * env * Math.min(1, i / (ctx.sampleRate * 0.004));
    }
  }
  cache.set(key, buf);
  return buf;
}

/**
 * Glide an AudioParam to a value without clicks. setTargetAtTime moves
 * exponentially; after 3 time-constants it's 95 % of the way there.
 */
export function glideTo(param: AudioParam, value: number, ctx: BaseAudioContext, time = 0.02): void {
  const t = ctx.currentTime;
  param.cancelScheduledValues(t);
  param.setTargetAtTime(value, t, time / 3);
}
