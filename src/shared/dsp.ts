// dsp.ts (shared) — sounds made once, as buffers: noises that loop without a
// seam, and a generated reverb hall. (SHALLOWS and UNDERGROWTH both use them.)

/**
 * Seamless loops. We make half a second more sound than the loop needs, then
 * fold that extra tail over the start, fading one into the other. The loop's
 * last sample is followed (when it wraps) by the tail's first sample, which
 * is exactly what came next when the sound was made: no click at the seam.
 */
export const loopTail = (len: number, sr: number): Float32Array<ArrayBuffer> => new Float32Array(len + Math.floor(sr * 0.5));
export function loopFold(d: Float32Array, len: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(len);
  out.set(d.subarray(0, len));
  const fade = d.length - len;
  for (let i = 0; i < fade; i++) {
    const k = (i / fade) * (Math.PI / 2); // equal-power: the loudness doesn't dip mid-fade
    out[i] = d[i] * Math.sin(k) + d[len + i] * Math.cos(k);
  }
  return out;
}

/**
 * Noise. White = plain random. Brown = white noise "integrated" (each sample
 * drifts from the last), so it's mostly low rumble, like distant surf. Pink =
 * equal energy per octave (Paul Kellet's filter), softer than white, like spray.
 */
export function noiseBuffer(ctx: BaseAudioContext, kind: 'brown' | 'pink' | 'white', seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = loopTail(len, ctx.sampleRate);
    let last = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
    buf.copyToChannel(loopFold(d, len), ch);
  }
  return buf;
}

/** A breath between pieces of long work: the page gets to draw a frame. */
export const nextTask = () => new Promise<void>(r => setTimeout(r, 0));

/** A hall: decaying stereo noise that darkens as it fades (`dark` 0–1: how quickly). */
export function hall(ctx: BaseAudioContext, seconds: number, dark = 0.55): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      const a = 0.6 - dark * k; // the low-pass closes over time
      lp += a * ((Math.random() * 2 - 1) - lp);
      d[i] = lp * Math.pow(1 - k, 2.2) * (i < 600 ? i / 600 : 1);
    }
  }
  return buf;
}
