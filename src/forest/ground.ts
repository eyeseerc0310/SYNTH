// ground.ts — the forest floor itself, seen from straight above: soil, moss,
// big fallen leaves, twigs, stones, roots and puddles that hold the sky, with
// sunlight dappled through the canopy, swaying gently.
//
// It's worked out once for each size: every pixel gets a material and a
// shade (and how soon moss reaches it). Each frame the pixels are coloured
// from the palette's short ramps, with the dappled light added and an
// ordered dither between ramp steps, so the colours glide with the palette
// and the light moves, but nothing is drawn twice. Moss spreads as the
// forest grows: a pixel turns to moss once the growth passes its own mark.

import { BAYER, fbm, hash, rng } from '../shared/noise';
import { mix } from '../shared/colour';
import { pack, type Palette, type RGB } from './palettes';

export const Mat = { Soil: 0, Leaf0: 1, Leaf1: 2, Leaf2: 3, Twig: 4, Stone: 5, Root: 6, Puddle: 7 } as const;
type Mat = (typeof Mat)[keyof typeof Mat];

/** Value noise that wraps every P cells (so the canopy tile has no seam). */
function pnoise(x: number, y: number, s: number, P: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const w = (a: number) => ((a % P) + P) % P;
  const a = hash(w(ix), w(iy), s), b = hash(w(ix + 1), w(iy), s), c = hash(w(ix), w(iy + 1), s), d = hash(w(ix + 1), w(iy + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** The canopy's light: a 128 × 128 tile of soft sun spots (0 shade … 1 sun), wrapping. */
const CANOPY = (() => {
  const T = new Float32Array(128 * 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    let v = 0, amp = 0.55, P = 8, norm = 0;
    for (let o = 0; o < 3; o++) { v += pnoise((x / 128) * P, (y / 128) * P, 91 + o * 13, P) * amp; norm += amp; amp *= 0.5; P *= 2; }
    v /= norm;
    const k = Math.min(1, Math.max(0, (v - 0.47) / 0.16));   // soft-edged spots of sun
    T[y * 128 + x] = k * k * (3 - 2 * k);
  }
  return T;
})();

// ---------- fallen leaves ----------
// Real leaves, at the size they'd be next to an ant: a beech (oval, pointed),
// an oak (lobed) and a chestnut (long and toothed), each with its stem, a
// midrib and side veins slanting to the tip.
export const LEAF_KINDS = 3;
const LEAF_W = [0.44, 0.5, 0.3];
/**
 * One pixel of a leaf lying along +u (its base at u = −L, its tip at +L):
 * −1 not the leaf, 0 its stem or a vein, 1 the leaf, 2 its edge.
 */
export function leafPixel(u: number, v: number, L: number, kind: number): number {
  const t = u / L, av = Math.abs(v);
  if (t < -1) return t > -1.28 && av < 0.75 ? 0 : -1;   // the stem
  if (t > 1) return -1;
  let f: number;
  if (kind === 2) f = Math.pow(1 - t * t, 0.85) * (1 - 0.12 * (((t + 1) * L * 0.42) % 1));   // long, its edge toothed
  else {
    f = Math.pow(1 - t, 0.8) * Math.pow(1 + t, 0.55) * 0.98;                                // oval, pointed at the tip
    if (kind === 1) f *= 0.64 + 0.36 * Math.pow(0.5 + 0.5 * Math.cos(Math.PI * 4.6 * (t + 1)), 0.7);   // lobed
  }
  const half = LEAF_W[kind] * L * f;
  if (av > half) return -1;
  if (av > half - 1) return 2;
  if (av < 0.6 && t < 0.88) return 0;                    // the midrib
  if (L >= 8 && av > 1.2) {                             // the side veins, slanting toward the tip
    const sp = L / (kind === 2 ? 6 : 4.2);
    const q = (u - av * (kind === 1 ? 0.6 : 0.85) + L) / sp;
    if (q > 0.6 && Math.abs(q - Math.round(q)) * sp < 0.55) return 0;
  }
  return 1;
}
/** Is this side of a leaf (lying at angle `a`) turned to the light (from the top left)? */
export const leafLit = (v: number, a: number): boolean => v * (Math.sin(a) - Math.cos(a)) > 0;

export interface Root { pts: [number, number][]; len: number }
export interface Puddle { x: number; y: number; rx: number; ry: number }

export class Ground {
  W = 0;
  H = 0;
  mat = new Uint8Array(0);
  shade = new Uint8Array(0);
  mossAt = new Uint8Array(0);   // a pixel becomes moss once the growth passes this (0–255)
  roots: Root[] = [];
  puddles: Puddle[] = [];
  /** Where the big stones are (things keep off them). */
  stones: { x: number; y: number; r: number }[] = [];

  resize(W: number, H: number, seed = 7): void {
    this.W = W; this.H = H;
    const n = W * H;
    this.mat = new Uint8Array(n);
    this.shade = new Uint8Array(n);
    this.mossAt = new Uint8Array(n);
    const r = rng(seed);
    // soil and where moss will grow (low, soft patches first)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const s = fbm(x / 9, y / 9, 3, 3) * 0.7 + hash(x, y, 5) * 0.3;
      this.shade[i] = Math.min(255, Math.max(0, s * 255));
      const m = fbm(x / 34, y / 34, 11, 4) * 0.8 + fbm(x / 6, y / 6, 12, 2) * 0.2;
      this.mossAt[i] = Math.min(255, Math.max(0, (m - 0.25) * 2 * 255));
    }
    const set = (x: number, y: number, m: Mat, s: number) => {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = y * W + x;
      this.mat[i] = m;
      this.shade[i] = Math.min(255, Math.max(0, s * 255));
      this.mossAt[i] = 255;
    };
    // puddles: one or two, holding the sky
    this.puddles = [];
    const np = W * H > 50000 ? 2 : 1;
    for (let k = 0; k < np; k++) {
      const p = { x: W * (0.15 + 0.7 * r()), y: H * (0.2 + 0.6 * r()), rx: 9 + r() * 10, ry: 6 + r() * 6 };
      this.puddles.push(p);
      for (let y = Math.floor(p.y - p.ry - 3); y <= p.y + p.ry + 3; y++) for (let x = Math.floor(p.x - p.rx - 3); x <= p.x + p.rx + 3; x++) {
        const dx = (x - p.x) / p.rx, dy = (y - p.y) / p.ry, d = Math.sqrt(dx * dx + dy * dy) + (fbm(x / 4, y / 4, 21 + k, 2) - 0.5) * 0.5;
        if (d < 1) set(x, y, Mat.Puddle, 0.3 + 0.5 * (1 - d) + ((x + y) % 7 === 0 ? 0.1 : 0));
        else if (d < 1.25 && x >= 0 && y >= 0 && x < W && y < H) { const i = y * W + x; this.shade[i] = this.shade[i] * 0.55; this.mossAt[i] = Math.min(this.mossAt[i], 40); }
      }
    }
    // roots: wandering from the edges, a pixel or two thick
    this.roots = [];
    const nr = 3 + Math.round(r() * 2);
    for (let k = 0; k < nr; k++) {
      const side = Math.floor(r() * 4);
      let x = side === 0 ? 0 : side === 1 ? W - 1 : r() * W, y = side === 2 ? 0 : side === 3 ? H - 1 : r() * H;
      let a = Math.atan2(H / 2 - y, W / 2 - x) + (r() - 0.5) * 1.2;
      const pts: [number, number][] = [[x, y]];
      const steps = Math.floor(30 + r() * 50);
      for (let i = 0; i < steps; i++) {
        a += (r() - 0.5) * 0.5;
        x += Math.cos(a) * 2; y += Math.sin(a) * 2;
        pts.push([x, y]);
        const thick = i < steps * 0.5;
        set(x, y, Mat.Root, 0.4 + 0.3 * r());
        if (thick) set(x + 1, y, Mat.Root, 0.2);
        set(x - Math.cos(a), y - Math.sin(a), Mat.Root, 0.35);
      }
      this.roots.push({ pts, len: pts.length });
    }
    // fallen leaves: a scattering of big ones (a beech leaf is a dozen ants
    // long), more where the moss comes last, some overlapping; each casts a
    // little shadow on what's under it. (Twigs fall on top of them.)
    const lid = new Uint8Array(n);   // which leaf covers each pixel (1, 2, …; later ones on top)
    const nl = Math.max(2, Math.min(36, Math.round((W * H) / 3800)));
    for (let k = 0, tries = 0; k < nl && tries < nl * 12; tries++) {
      const x0 = r() * W, y0 = r() * H, i0 = Math.min(H - 1, y0 | 0) * W + Math.min(W - 1, x0 | 0);
      if (this.mat[i0] === Mat.Puddle || r() > 0.25 + 0.75 * this.mossAt[i0] / 255) continue;
      k++;
      const a = r() * Math.PI * 2, kind = (r() * LEAF_KINDS) | 0, L = 11 + r() * 13;
      const m = (Mat.Leaf0 + ((r() * 3) | 0)) as Mat, base = 0.47 + r() * 0.18;
      const ca = Math.cos(a), sa = Math.sin(a), R = L * 1.3 + 1;
      for (let y = Math.floor(y0 - R); y <= y0 + R; y++) for (let x = Math.floor(x0 - R); x <= x0 + R; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const dx = x + 0.5 - x0, dy = y + 0.5 - y0, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
        const tone = leafPixel(u, v, L, kind);
        if (tone < 0 || this.mat[y * W + x] === Mat.Puddle) continue;
        const lit = leafLit(v, a);
        // a little lighter toward the tip, the odd darker blotch where it's rotting
        let sh = base + 0.05 * (u / L) - (fbm(x / 5, y / 5, 60 + k, 2) > 0.66 ? 0.13 : 0);
        sh += tone === 0 ? -0.27 : tone === 2 ? (lit ? 0.24 : -0.22) : lit ? 0.1 : -0.06;
        set(x, y, m, sh);
        lid[y * W + x] = k;
      }
    }
    for (let y = H - 1; y >= 2; y--) for (let x = W - 1; x >= 2; x--) {
      const i = y * W + x, me = lid[i];
      if (lid[i - W - 1] > me) this.shade[i] *= 0.6;
      else if (lid[i - 2 * W - 2] > me) this.shade[i] *= 0.82;
    }
    // twigs: thin, with a fork or two
    const nt = Math.round((W * H) / 9000) + 3;
    for (let k = 0; k < nt; k++) {
      const x0 = r() * W, y0 = r() * H, a = r() * Math.PI, L = 7 + r() * 16;
      for (let i = 0; i < L; i++) set(x0 + Math.cos(a) * i, y0 + Math.sin(a) * i, Mat.Twig, i % 5 === 0 ? 0.2 : 0.6 + 0.2 * r());
      const f = 0.3 + r() * 0.4, b = a + (r() < 0.5 ? 0.6 : -0.6);
      for (let i = 0; i < L * 0.4; i++) set(x0 + Math.cos(a) * L * f + Math.cos(b) * i, y0 + Math.sin(a) * L * f + Math.sin(b) * i, Mat.Twig, 0.5);
    }
    // a few big stones, lit from the top left
    this.stones = [];
    const ns = 2 + Math.round(r() * 2);
    for (let k = 0; k < ns; k++) {
      const s = { x: W * (0.08 + 0.84 * r()), y: H * (0.1 + 0.8 * r()), r: 4 + r() * 6 };
      this.stones.push(s);
      for (let y = Math.floor(s.y - s.r); y <= s.y + s.r; y++) for (let x = Math.floor(s.x - s.r * 1.2); x <= s.x + s.r * 1.2; x++) {
        const dx = (x - s.x) / (s.r * 1.2), dy = (y - s.y) / s.r, d = Math.sqrt(dx * dx + dy * dy) + (fbm(x / 3, y / 3, 41 + k, 2) - 0.5) * 0.3;
        if (d < 1) set(x, y, Mat.Stone, 0.55 - 0.45 * (dx + dy) * 0.6 - d * 0.25 + hash(x, y, 9) * 0.1);
        else if (d < 1.2) { const xx = x + 1, yy = y + 1; if (xx < W && yy < H) this.shade[yy * W + xx] *= 0.6; }
      }
    }
  }

  /**
   * Colour the ground into `px`. `moss` 0–1: how far the moss has spread.
   * `light` scales the sun (a build brightens, a breakdown dims) and `lift`
   * raises or lowers it all a little; `ox`, `oy` are the canopy's sway (in
   * pixels).
   */
  render(px: Uint32Array, pal: Palette, moss: number, light: number, ox: number, oy: number, t: number, lift = 0): void {
    const { W, H, mat, shade, mossAt } = this;
    const deep: RGB = [0, 0, 0];
    // each ramp with a deep-shade step below and a sunlit step above
    const ext = (ramp: RGB[]) => {
      const lo = mix(ramp[0], deep, 0.35 + 0.4 * pal.dark), hi = mix(ramp[ramp.length - 1], pal.light, 0.3);
      return Uint32Array.from([lo, ...ramp, hi].map(pack));
    };
    const ramps: Uint32Array[] = [
      ext(pal.soil), ext(pal.litter[0]), ext(pal.litter[1]), ext(pal.litter[2]),
      ext(pal.twig), ext(pal.stone), ext(pal.root), ext(pal.sky),
    ];
    const mossR = ext(pal.moss);
    const mossMark = moss * 255;
    const sun = pal.sun * light;
    const ox1 = Math.round(ox), oy1 = Math.round(oy), ox2 = Math.round(-ox * 0.6 + 40), oy2 = Math.round(oy * 0.7 + 17);
    const sky = 0.15 * Math.sin(t * 0.4);
    for (let y = 0; y < H; y++) {
      const row = y * W, by = (y & 3) << 2;
      const cy1 = ((y + oy1) & 127) << 7, cy2 = ((((y * 3) >> 2) + oy2) & 127) << 7;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        const m = mat[i];
        let ramp = ramps[m];
        let v = shade[i] / 255;
        if (m === Mat.Soil && mossAt[i] < mossMark) { ramp = mossR; v = 0.2 + v * 0.55 + Math.min(0.2, (mossMark - mossAt[i]) / 500); }
        else if (m === Mat.Puddle) v += sky * v;
        // the canopy's light, two layers of it drifting against each other
        const L = (CANOPY[cy1 | ((x + ox1) & 127)] + CANOPY[cy2 | ((((x * 3) >> 2) + ox2) & 127)]) * 0.5;
        v = 0.1 + lift + v * 0.72 + (L - 0.5) * sun * 0.8;
        const n = ramp.length - 1;
        let k = Math.floor(v * n + BAYER[by | (x & 3)] - 0.5 + 0.5);
        if (k < 0) k = 0; else if (k > n) k = n;
        px[i] = ramp[k];
      }
    }
  }

  /** Is this pixel moss now (for the moss's pulse on the kick)? */
  isMoss(x: number, y: number, moss: number): boolean {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return false;
    const i = y * this.W + x;
    return this.mat[i] === Mat.Soil && this.mossAt[i] < moss * 255;
  }
}
