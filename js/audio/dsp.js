// dsp.js — small building blocks shared by the audio modules.

/** MIDI note number → frequency in Hz (A4 = note 69 = 440 Hz). */
export const midiToFreq = n => 440 * Math.pow(2, (n - 69) / 12);

/**
 * A pulse wave with a given width (duty cycle), as a PeriodicWave.
 * Web Audio's built-in 'square' is fixed at 50 %, so we build the pulse from
 * its Fourier series: harmonic n has amplitude sin(nπw)/n. The browser
 * band-limits PeriodicWaves itself, so high notes don't alias.
 * Waves are cached by width (rounded to 1 %) because building one costs a
 * little and the knob sends many values.
 */
const pulseCache = new WeakMap();
export function pulseWave(ctx, width) {
  let cache = pulseCache.get(ctx);
  if (!cache) pulseCache.set(ctx, (cache = new Map()));
  const w = Math.round(width * 100) / 100;
  if (cache.has(w)) return cache.get(w);
  const N = 96;
  const real = new Float32Array(N);
  const imag = new Float32Array(N);
  for (let n = 1; n < N; n++) real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * w);
  const wave = ctx.createPeriodicWave(real, imag);
  cache.set(w, wave);
  return wave;
}

/** Point an oscillator at one of our shapes ('pulse' uses a PeriodicWave). */
export function setOscShape(osc, type, ctx, width) {
  if (type === 'pulse') osc.setPeriodicWave(pulseWave(ctx, width));
  else osc.type = type;
}

/**
 * A tanh curve for a WaveShaper: gentle, symmetric saturation (like tape or
 * an overdriven transistor stage). Louder input → more rounding of the peaks.
 */
export function tanhCurve(size = 2048) {
  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    c[i] = Math.tanh(x * 3) / Math.tanh(3);
  }
  return c;
}

/**
 * The final safety clipper: straight (untouched) up to 0.8, then curves
 * smoothly towards 1.0 and never past it. The limiter in front of it does
 * the real work; this only catches the few samples that slip through.
 */
export function softClipCurve(size = 4096) {
  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 4 - 2; // the curve spans −2…+2
    const a = Math.abs(x);
    const y = a < 0.8 ? a : 0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2);
    c[i] = Math.sign(x) * y;
  }
  return c;
}

/** A few seconds of white noise, looped by each voice's noise source. */
export function noiseBuffer(ctx, seconds = 2) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/**
 * A reverb impulse response: decaying stereo noise. Each channel gets its
 * own noise (that is what makes it sound wide), and a one-pole low-pass that
 * closes over time makes the tail darker as it fades, like a real room.
 */
const impulseCache = new WeakMap();
export function reverbImpulse(ctx, size) {
  // Tracks with the same room size share one impulse (built once).
  let cache = impulseCache.get(ctx);
  if (!cache) impulseCache.set(ctx, (cache = new Map()));
  const key = Math.round(size * 20);
  if (cache.has(key)) return cache.get(key);
  size = key / 20;
  const seconds = 0.7 + size * 5;
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 2.2 + (1 - size) * 2);
      const k = 0.9 - t * 0.75; // filter coefficient: bright → dark
      lp = lp + k * (Math.random() * 2 - 1 - lp);
      // a short fade-in avoids a click at the start of the tail
      const fadeIn = Math.min(1, i / (ctx.sampleRate * 0.004));
      d[i] = lp * env * fadeIn;
    }
  }
  cache.set(key, buf);
  return buf;
}

/**
 * Glide a parameter to a new value without clicks. setTargetAtTime moves
 * exponentially towards the target; after 3 time-constants it is 95 % there.
 */
export function smooth(param, value, ctx, time = 0.02) {
  const t = ctx.currentTime;
  param.cancelScheduledValues(t);
  param.setTargetAtTime(value, t, time / 3);
}
