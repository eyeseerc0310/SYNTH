// ground.ts — the forest floor itself, seen from straight above: soil, moss,
// big fallen leaves, twigs, stones, roots and puddles that hold the sky, with
// sunlight dappled through the canopy.
//
// It's worked out once for each size: every pixel gets a material and a
// shade (and how soon moss reaches it). Each frame the pixels are coloured
// from the palette's short ramps, with the dappled light added and an
// ordered dither between ramp steps, so the colours glide with the palette
// but nothing is drawn twice. The dappled light holds still, so the floor
// does too. Moss spreads as the forest grows: a pixel turns to moss once the
// growth passes its own mark.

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

const TAU = Math.PI * 2;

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
  private wetD = new Uint16Array(0);   // how far each pixel is from the water (in thirds of a pixel)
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
    // puddles, lying in hollows and holding the sky, spread the way rain
    // pools on a forest floor: a body of a few lobes run together, with arms
    // reaching out along the ruts (one long, some forking) and narrowing to a
    // point. One or two lie out in the open and a few more run in from the
    // edges. Each has a rim of wet mud, a shallow band where the mud shows
    // through, the sky deepening toward the middle, a sunlit streak across it
    // and the canopy's dark reflection in patches
    this.puddles = [];
    const ra = rng(seed * 7 + 3);   // (their arms and the ones at the edges: the rest of the floor stays as it was)
    const F = new Float32Array(n);
    let bx0 = 0, by0 = 0, bx1 = 0, by1 = 0;   // the box this puddle's field covers
    // add a soft lobe (rotated by ca, sa) of weight w to the field
    const splat = (lx: number, ly: number, rx: number, ry: number, ca: number, sa: number, w: number) => {
      const R = Math.max(rx, ry) * 2.3;
      const x0 = Math.max(0, Math.floor(lx - R)), x1 = Math.min(W - 1, Math.ceil(lx + R));
      const y0 = Math.max(0, Math.floor(ly - R)), y1 = Math.min(H - 1, Math.ceil(ly + R));
      if (x0 > x1 || y0 > y1) return;
      bx0 = Math.min(bx0, x0); by0 = Math.min(by0, y0); bx1 = Math.max(bx1, x1); by1 = Math.max(by1, y1);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx0 = x + 0.5 - lx, dy0 = y + 0.5 - ly, dx = (dx0 * ca + dy0 * sa) / rx, dy = (-dx0 * sa + dy0 * ca) / ry;
        F[y * W + x] += w * Math.exp(-(dx * dx + dy * dy) * 1.9);
      }
    };
    // an arm: a run of small lobes along a wandering line, its water about
    // `h` deep, narrowing from r0 to a point (and now and then a finger off it)
    const arm = (x: number, y: number, a: number, len: number, r0: number, h: number, fork: boolean) => {
      const s = 1.2, steps = Math.max(2, Math.ceil(len / s));
      let bend = (ra() - 0.5) * 0.06;   // (it curves one way, then the other)
      for (let i = 0; i <= steps; i++) {
        const u = i / steps, rr = 1.5 + (r0 - 1.5) * Math.pow(1 - u, 0.75), hh = h * (1 - 0.25 * u);
        splat(x, y, rr, rr, 1, 0, (hh * s) / (rr * 1.286));
        if (fork && r0 > 3 && u > 0.25 && u < 0.7 && ra() < 0.035) {
          arm(x, y, a + (ra() < 0.5 ? -1 : 1) * (0.6 + ra() * 0.7), len * (1 - u) * (0.35 + ra() * 0.3), rr * 0.8, hh * 0.95, false);
        }
        bend = (bend + (ra() - 0.5) * 0.035) * 0.97;
        a += bend + (ra() - 0.5) * 0.12;
        x += Math.cos(a) * s; y += Math.sin(a) * s;
      }
    };
    const pour = (k: number, cx: number, cy: number, lobes: { x: number; y: number; rx: number; ry: number }[], tilt: number, ex: number, ey: number, arms: { a: number; len: number }[]) => {
      F.fill(0); bx0 = W; by0 = H; bx1 = -1; by1 = -1;
      const ca = Math.cos(tilt), sa = Math.sin(tilt);
      for (const l of lobes) splat(l.x, l.y, l.rx, l.ry, ca, sa, 1);
      const r0 = Math.min(ex, ey) * 0.42;
      for (const m of arms) arm(cx + Math.cos(m.a) * ex * 0.45, cy + Math.sin(m.a) * ey * 0.45, m.a, m.len, r0 * (0.75 + ra() * 0.35), 0.95, true);
      for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
        const i = y * W + x;
        if (this.mat[i] === Mat.Puddle) continue;   // (where two run together)
        const f = F[i] + (fbm(x / 8, y / 8, 21 + k, 3) - 0.5) * 0.24 + (fbm(x / 3, y / 3, 31 + k, 2) - 0.5) * 0.06;
        if (f >= 0.5) {
          const depth = Math.min(1, (f - 0.5) * 2.2);
          // light streak: a band across the water, from the sun at the top left
          const u = ((x - cx) * 0.7 - (y - cy) * 0.7) / ex;
          const streak = Math.max(0, 1 - Math.abs(u + 0.15) * 7) * (0.6 + 0.4 * depth);
          const dark = fbm(x / 6 + 3, y / 6, 77 + k, 2) > 0.62 ? 0.22 : 0;
          let v = f < 0.56 ? 0.12 : 0.62 - 0.22 * depth + 0.3 * streak - dark;
          if (f >= 0.56 && f < 0.62 && (x + y) % 3 === 0) v -= 0.08;   // the shallows' edge
          set(x, y, Mat.Puddle, v);
        } else if (f >= 0.3) {
          // wet mud round it: dark, no moss
          this.mat[i] = Mat.Soil;
          this.shade[i] = Math.min(this.shade[i], (0.08 + (f < 0.4 ? 0.12 : 0)) * 255 + hash(x, y, 13) * 20);
          this.mossAt[i] = 255;
        } else if (f >= 0.2) { this.shade[i] *= 0.75; this.mossAt[i] = Math.max(this.mossAt[i], 140); }
      }
      this.puddles.push({ x: cx, y: cy, rx: ex, ry: ey });
    };
    // a body of lobes round (cx, cy), about rx0 × ry0
    const body = (rand: () => number, cx: number, cy: number, rx0: number, ry0: number, nl: number, a0: number) => {
      const lobes = [{ x: cx, y: cy, rx: rx0, ry: ry0 }];
      for (let j = 0; j < nl; j++) {
        const a = a0 + (j / nl) * TAU + (rand() - 0.5) * 0.9, d = 0.6 + rand() * 0.35;
        lobes.push({ x: cx + Math.cos(a) * rx0 * d, y: cy + Math.sin(a) * ry0 * d, rx: rx0 * (0.4 + rand() * 0.3), ry: ry0 * (0.45 + rand() * 0.35) });
      }
      let ex = 0, ey = 0;
      for (const l of lobes) { ex = Math.max(ex, Math.abs(l.x - cx) + l.rx); ey = Math.max(ey, Math.abs(l.y - cy) + l.ry); }
      return { lobes, ex, ey };
    };
    // arms all round, one of them long
    const reach = (n: number, R: number, toward: number | null) => {
      const out: { a: number; len: number }[] = [];
      const long = Math.floor(ra() * n), a0 = ra() * TAU;
      for (let j = 0; j < n; j++) {
        const a = toward === null ? a0 + (j / n) * TAU + (ra() - 0.5) * 0.8 : toward + (j / Math.max(1, n - 1) - 0.5) * 2.6 + (ra() - 0.5) * 0.5;
        out.push({ a, len: R * (j === long ? 1.8 + ra() * 0.7 : 0.5 + ra() * 0.6) });
      }
      return out;
    };
    // out in the open (where they always lay)
    const np = W * H > 50000 ? 2 : 1;
    const spots: { x: number; y: number; rx: number; ry: number }[] = [];
    for (let k = 0; k < np; k++) {
      let cx = 0, cy = 0;
      for (let tries = 0; tries < 12; tries++) {   // (well apart from the other)
        cx = W * (0.18 + 0.64 * r()); cy = H * (0.2 + 0.6 * r());
        if (spots.every(q => Math.hypot((cx - q.x) / (q.rx + 30), (cy - q.y) / (q.ry + 22)) > 1)) break;
      }
      const rx0 = 15 + r() * 8, ry0 = 9 + r() * 5, tilt = (r() - 0.5) * 0.8;
      const b = body(r, cx, cy, rx0, ry0, 3 + Math.floor(r() * 3), r() * TAU);
      spots.push({ x: cx, y: cy, rx: b.ex, ry: b.ey });
      const g = 1.2;   // (grown a little)
      const lobes = b.lobes.map(l => ({ x: cx + (l.x - cx) * g, y: cy + (l.y - cy) * g, rx: l.rx * g, ry: l.ry * g }));
      pour(k, cx, cy, lobes, tilt, b.ex * g, b.ey * g, reach(3 + Math.floor(ra() * 2), (rx0 + ry0) * 0.6, null));
    }
    // and running in from the edges, partly off the floor
    const ne = W * H > 50000 ? 3 : 1;
    for (let k = 0, tries = 0; k < ne && tries < 60; tries++) {
      const side = Math.floor(ra() * 4), t = ra();   // (a corner now and then)
      const rx0 = 22 + ra() * 10, ry0 = 14 + ra() * 7;
      const cx = side === 0 ? -rx0 * 0.4 : side === 1 ? W + rx0 * 0.4 : W * t;
      const cy = side === 2 ? -ry0 * 0.4 : side === 3 ? H + ry0 * 0.4 : H * t;
      if (this.puddles.some(q => Math.hypot((cx - q.x) / (q.rx + rx0 + 50), (cy - q.y) / (q.ry + ry0 + 40)) < 1)) continue;
      const b = body(ra, cx, cy, rx0, ry0, 4 + Math.floor(ra() * 2), ra() * TAU);
      const inward = Math.atan2(H / 2 - cy, W / 2 - cx);
      pour(np + k, cx, cy, b.lobes, (ra() - 0.5) * 0.8, b.ex, b.ey, reach(2 + Math.floor(ra() * 2), (rx0 + ry0) * 0.55, inward));
      k++;
    }
    // how far every pixel is from the water (so things can keep off it)
    const D = new Uint16Array(n).fill(65535);
    for (let i = 0; i < n; i++) if (this.mat[i] === Mat.Puddle) D[i] = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let d = D[i];
      if (x > 0) d = Math.min(d, D[i - 1] + 3);
      if (y > 0) {
        d = Math.min(d, D[i - W] + 3);
        if (x > 0) d = Math.min(d, D[i - W - 1] + 4);
        if (x < W - 1) d = Math.min(d, D[i - W + 1] + 4);
      }
      D[i] = d;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let d = D[i];
      if (x < W - 1) d = Math.min(d, D[i + 1] + 3);
      if (y < H - 1) {
        d = Math.min(d, D[i + W] + 3);
        if (x < W - 1) d = Math.min(d, D[i + W + 1] + 4);
        if (x > 0) d = Math.min(d, D[i + W - 1] + 4);
      }
      D[i] = d;
    }
    this.wetD = D;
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
      if (r() > 0.25 + 0.75 * this.mossAt[i0] / 255) continue;
      const a = r() * Math.PI * 2, kind = (r() * LEAF_KINDS) | 0, L = 11 + r() * 13;
      // (never in or touching a puddle)
      if (this.wetDist(x0, y0) < L * 1.3 + 3) continue;
      k++;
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
    // (big ones, and smaller ones lying beside them)
    const ns = Math.max(3, Math.round((W * H) / 9000) + Math.round(r() * 2));
    for (let k = 0, tries = 0; k < ns && tries < ns * 8; tries++) {
      const near = k > 0 && r() < 0.4 ? this.stones[Math.floor(r() * this.stones.length)] : null;
      const rr = near ? 2.5 + r() * 2.5 : 4 + r() * 6;
      const x0 = near ? near.x + (r() - 0.5) * 2 * (near.r * 1.2 + rr + 1) : W * (0.08 + 0.84 * r());
      const y0 = near ? near.y + (r() < 0.5 ? -1 : 1) * (near.r + rr * 0.8) : H * (0.1 + 0.8 * r());
      if (x0 < 3 || y0 < 3 || x0 > W - 3 || y0 > H - 3) continue;
      const i0 = (y0 | 0) * W + (x0 | 0);
      if (this.mat[i0] === Mat.Puddle || this.stones.some(o => Math.hypot(o.x - x0, o.y - y0) < (o.r + rr) * 0.9)) continue;
      const s = { x: x0, y: y0, r: rr };
      this.stones.push(s);
      for (let y = Math.floor(s.y - s.r); y <= s.y + s.r; y++) for (let x = Math.floor(s.x - s.r * 1.2); x <= s.x + s.r * 1.2; x++) {
        const dx = (x - s.x) / (s.r * 1.2), dy = (y - s.y) / s.r, d = Math.sqrt(dx * dx + dy * dy) + (fbm(x / 3, y / 3, 41 + k, 2) - 0.5) * 0.3;
        if (d < 1) set(x, y, Mat.Stone, 0.55 - 0.45 * (dx + dy) * 0.6 - d * 0.25 + hash(x, y, 9) * 0.1);
        else if (d < 1.2) { const xx = x + 1, yy = y + 1; if (xx < W && yy < H) this.shade[yy * W + xx] *= 0.6; }
      }
      k++;
    }
  }

  /**
   * Colour the ground into `px`. `moss` 0–1: how far the moss has spread.
   * `light` scales the sun (a build brightens, a breakdown dims) and `lift`
   * raises or lowers it all a little.
   */
  render(px: Uint32Array, pal: Palette, moss: number, light: number, t: number, lift = 0): void {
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
    const ox1 = 0, oy1 = 0, ox2 = 40, oy2 = 17;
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
        // the canopy's light, two layers of it over each other
        const L = (CANOPY[cy1 | ((x + ox1) & 127)] + CANOPY[cy2 | ((((x * 3) >> 2) + ox2) & 127)]) * 0.5;
        v = 0.1 + lift + v * 0.72 + (L - 0.5) * sun * 0.8;
        const n = ramp.length - 1;
        let k = Math.floor(v * n + BAYER[by | (x & 3)] - 0.5 + 0.5);
        if (k < 0) k = 0; else if (k > n) k = n;
        px[i] = ramp[k];
      }
    }
  }

  /** How far (in pixels) this point is from the nearest puddle. */
  wetDist(x: number, y: number): number {
    const { W, H } = this;
    if (!this.wetD.length) return Infinity;
    const xi = Math.min(W - 1, Math.max(0, x | 0)), yi = Math.min(H - 1, Math.max(0, y | 0));
    return this.wetD[yi * W + xi] / 3;
  }

  /** Is this pixel in a puddle? */
  isWater(x: number, y: number): boolean {
    x |= 0; y |= 0;
    return x >= 0 && y >= 0 && x < this.W && y < this.H && this.mat[y * this.W + x] === Mat.Puddle;
  }

  /** Is this pixel moss now (for the moss's pulse on the kick)? */
  isMoss(x: number, y: number, moss: number): boolean {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return false;
    const i = y * this.W + x;
    return this.mat[i] === Mat.Soil && this.mossAt[i] < moss * 255;
  }
}
