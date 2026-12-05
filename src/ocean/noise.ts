// noise.ts — small, repeatable randomness: a seeded random number generator,
// a hash of grid points, smooth value noise and its fractal sum, and the 4×4
// ordered-dither thresholds that mix two palette colours in a fine pattern.

/** A repeatable random number generator (same seabed every time). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A random 0–1 for a grid point (and a seed). */
export const hash = (x: number, y: number, s: number): number => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth "value noise": random values on a grid, blended between. */
export function vnoise(x: number, y: number, s: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Value noise at several scales added up: soft, natural variation. */
export function fbm(x: number, y: number, s: number, oct = 4): number {
  let v = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) { v += vnoise(x, y, s + o * 17) * amp; norm += amp; x *= 2.03; y *= 2.03; amp *= 0.5; }
  return v / norm;
}
/** 4×4 ordered dither thresholds (0–1): mixes two palette colours in a fine pattern. */
export const BAYER = new Float32Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16));
