// ground.ts — the forest floor itself, seen from straight above: soil, moss,
// big fallen leaves, twigs, stones, roots, and hollows where the rain pools
// into puddles that hold the sky, with sunlight dappled through the canopy.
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

export const Mat = { Soil: 0, Leaf0: 1, Leaf1: 2, Leaf2: 3, Twig: 4, Stone: 5, Root: 6 } as const;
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
/** One dip in a hollow: where, how big, its tilt, how deep (the deepest fills first), and which hollow it's in. */
export interface Lobe { x: number; y: number; rx: number; ry: number; a: number; w: number; c: number }

/** The water: a pixel is under it where the floor's lowness (0–1) is at least the line for the water level (0 none … 1 full). */
const WATER_LOW = 0.22;
const waterLine = (level: number): number => (level <= 0 ? 2 : 1.01 - (1.01 - WATER_LOW) * Math.min(1, level));
/** The wet mud: this far below the water's line (and as far again, damp). */
const MUD = 0.1;

/** How far (in thirds of a pixel) every pixel is from the nearest pixel where `hit` is true. */
function distances(W: number, H: number, hit: (i: number) => boolean): Uint16Array {
  const n = W * H, D = new Uint16Array(n).fill(65535);
  for (let i = 0; i < n; i++) if (hit(i)) D[i] = 0;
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
  return D;
}

export class Ground {
  W = 0;
  H = 0;
  mat = new Uint8Array(0);
  shade = new Uint8Array(0);
  mossAt = new Uint8Array(0);   // a pixel becomes moss once the growth passes this (0–255)
  roots: Root[] = [];
  lobes: Lobe[] = [];
  private low = new Float32Array(0);    // how low the floor is (0–1): where the water gathers
  private glint = new Uint8Array(0);    // the sun's streak on the water there (0–255)
  private dark = new Uint8Array(0);     // the canopy's reflection there (1)
  /** On a stone: its shade (0 its dark edge, 1–3 shaded … lit, 4 a glint: the stone colours), +16 where moss grows on it. */
  private stoneT = new Uint8Array(0);
  private dryD: Uint16Array = new Uint16Array(0);    // how far each pixel is from where the water can ever reach (in thirds of a pixel)
  private wetD: Uint16Array = new Uint16Array(0);    // … and from the water now (worked out when it's asked for, for the line `wetT`)
  private wetT = NaN;
  private line = 2;                     // the water's line now (2: no water)
  private mudLine = 2;                  // the wet mud's (it dries more slowly than the water goes)
  /** Where the big stones are (things keep off them). */
  stones: { x: number; y: number; r: number }[] = [];

  resize(W: number, H: number, seed = 7): void {
    this.W = W; this.H = H;
    const n = W * H;
    this.mat = new Uint8Array(n);
    this.shade = new Uint8Array(n);
    this.mossAt = new Uint8Array(n);
    this.stoneT = new Uint8Array(n);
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
    // hollows, where the rain pools: a few low spots, each one to three soft
    // dips side by side (so as the water rises, the puddles in them grow and
    // run together), now and then partly off the floor at an edge. The floor's
    // lowness is a smooth field over them, with a little noise so the water's
    // edge is never a plain oval; the deepest dips fill first. The water (and
    // the wet mud round it) is drawn from the field and the water level each
    // frame: see setWater.
    this.lobes = [];
    const ra = rng(seed * 7 + 3);
    const F = new Float32Array(n);
    const nc = W * H > 50000 ? 4 : 3;
    const centres: { x: number; y: number; r: number }[] = [];
    for (let k = 0, tries = 0; k < nc && tries < 80; tries++) {
      const edge = k === nc - 1 && ra() < 0.7;   // (one often lies partly off the floor)
      const rx = 17 + ra() * 8, ry = 10.5 + ra() * 5.5;
      let cx = W * (0.15 + 0.7 * ra()), cy = H * (0.18 + 0.64 * ra());
      if (edge) { const side = Math.floor(ra() * 4); if (side === 0) cx = rx * 0.3; else if (side === 1) cx = W - rx * 0.3; else if (side === 2) cy = ry * 0.3; else cy = H - ry * 0.3; }
      const R = (rx + ry) * 1.3;   // (about how far its water reaches, full)
      if (centres.some(c => Math.hypot(c.x - cx, c.y - cy) < (c.r + R) * 1.15)) continue;
      centres.push({ x: cx, y: cy, r: R });
      // its dips: the deepest first, the others beside it, close enough to
      // join it as it fills (each dip a few soft bumps, so no edge is a plain oval)
      const nd = 2 + Math.floor(ra() * 2), a0 = ra() * TAU, tilt = (ra() - 0.5) * 0.9;
      for (let j = 0; j < nd; j++) {
        const a = a0 + j * (TAU / nd) + (ra() - 0.5) * 0.9, d = j === 0 ? 0 : 1.55 + ra() * 0.3;   // (apart when low, joined when full)
        const s = j === 0 ? 1 : 0.6 + ra() * 0.3;
        const dx = cx + Math.cos(a) * rx * d, dy = cy + Math.sin(a) * ry * d, da = tilt + (ra() - 0.5) * 0.8, w = j === 0 ? 1 : 0.72 + ra() * 0.16;
        this.lobes.push({ x: dx, y: dy, rx: rx * s, ry: ry * s, a: da, w, c: k });
        for (let q = 0; q < 2; q++) {
          const b = ra() * TAU;
          this.lobes.push({ x: dx + Math.cos(b) * rx * s * 0.5, y: dy + Math.sin(b) * ry * s * 0.5, rx: rx * s * (0.4 + ra() * 0.2), ry: ry * s * (0.4 + ra() * 0.2), a: ra() * TAU, w: w * (0.3 + ra() * 0.2), c: k });
        }
      }
      k++;
    }
    for (const l of this.lobes) {
      const ca = Math.cos(l.a), sa = Math.sin(l.a), Rr = Math.max(l.rx, l.ry) * 2.2;
      for (let y = Math.max(0, Math.floor(l.y - Rr)); y <= Math.min(H - 1, l.y + Rr); y++) for (let x = Math.max(0, Math.floor(l.x - Rr)); x <= Math.min(W - 1, l.x + Rr); x++) {
        const dx0 = x + 0.5 - l.x, dy0 = y + 0.5 - l.y, dx = (dx0 * ca + dy0 * sa) / l.rx, dy = (-dx0 * sa + dy0 * ca) / l.ry;
        F[y * W + x] += l.w * Math.exp(-(dx * dx + dy * dy) * 1.9);
      }
    }
    let top = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (F[i] < 0.01) { F[i] = 0; continue; }
      F[i] += ((fbm(x / 10, y / 10, 21, 3) - 0.5) * 0.38 + (fbm(x / 3.5, y / 3.5, 31, 2) - 0.5) * 0.08) * Math.min(1, F[i] * 4);
      top = Math.max(top, F[i]);
    }
    for (let i = 0; i < n; i++) F[i] = Math.max(0, F[i] / (top || 1));
    this.low = F;
    // on the water: a sunlit streak across each pool (from the top left) and the canopy's dark reflection in patches
    this.glint = new Uint8Array(n);
    this.dark = new Uint8Array(n);
    const pools = centres.map((_, k) => {
      const ls = this.lobes.filter(l => l.c === k);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const l of ls) { x0 = Math.min(x0, l.x - l.rx); y0 = Math.min(y0, l.y - l.ry); x1 = Math.max(x1, l.x + l.rx); y1 = Math.max(y1, l.y + l.ry); }
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, e: Math.max(8, (x1 - x0) / 2) };
    });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (F[i] < WATER_LOW - MUD) continue;
      let best = 0, bd = Infinity;
      pools.forEach((q, k) => { const d = Math.hypot(x - q.x, y - q.y); if (d < bd) { bd = d; best = k; } });
      const q = pools[best], u = ((x - q.x) * 0.7 - (y - q.y) * 0.7) / q.e;
      this.glint[i] = Math.max(0, 1 - Math.abs(u + 0.15) * 7) * 255;
      this.dark[i] = fbm(x / 6 + 3, y / 6, 77, 2) > 0.62 ? 1 : 0;
      this.mossAt[i] = Math.max(this.mossAt[i], 90);   // (moss comes late to the hollows)
    }
    // how far every pixel is from where the water can reach (so what stays put keeps clear of it)
    this.dryD = distances(W, H, i => F[i] >= WATER_LOW - MUD);
    this.wetT = NaN;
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
      // (never in or touching a hollow)
      if (this.dryDist(x0, y0) < L * 1.3 + 3) continue;
      k++;
      const m = (Mat.Leaf0 + ((r() * 3) | 0)) as Mat, base = 0.47 + r() * 0.18;
      const ca = Math.cos(a), sa = Math.sin(a), R = L * 1.3 + 1;
      for (let y = Math.floor(y0 - R); y <= y0 + R; y++) for (let x = Math.floor(x0 - R); x <= x0 + R; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const dx = x + 0.5 - x0, dy = y + 0.5 - y0, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
        const tone = leafPixel(u, v, L, kind);
        if (tone < 0 || this.low[y * W + x] >= WATER_LOW - MUD) continue;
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
    // a few big stones, lit from the top left (see stone)
    this.stones = [];
    // (big ones, and smaller ones lying beside them)
    const ns = Math.max(3, Math.round((W * H) / 9000) + Math.round(r() * 2));
    for (let k = 0, tries = 0; k < ns && tries < ns * 8; tries++) {
      const near = k > 0 && r() < 0.4 ? this.stones[Math.floor(r() * this.stones.length)] : null;
      const rr = near ? 2.5 + r() * 2.5 : 4 + r() * 6;
      const x0 = near ? near.x + (r() - 0.5) * 2 * (near.r * 1.2 + rr + 1) : W * (0.08 + 0.84 * r());
      const y0 = near ? near.y + (r() < 0.5 ? -1 : 1) * (near.r + rr * 0.8) : H * (0.1 + 0.8 * r());
      if (x0 < 3 || y0 < 3 || x0 > W - 3 || y0 > H - 3) continue;
      if (this.dryDist(x0, y0) < rr * 1.2 + 2 || this.stones.some(o => Math.hypot(o.x - x0, o.y - y0) < (o.r + rr) * 0.9)) continue;
      const st = { x: x0, y: y0, r: rr };
      this.stones.push(st);
      this.stone(st, k, r);
      k++;
    }
  }

  /**
   * One stone, drawn into the floor like the sea's rocks: a lumpy dome, a
   * little wider than it is tall, shaded in flat bands by which way each bit
   * of it faces the light (with patches a shade lighter or darker), a crack
   * or two, a dark edge on its shaded side; moss on top of most of them
   * (it comes as the moss spreads); and on the ground, a dark rim where it
   * sits and its shadow falling down to the right.
   */
  private stone(s: { x: number; y: number; r: number }, k: number, r: () => number): void {
    const { W, H } = this;
    const rx = s.r * 1.2, ry = s.r, ph = [r() * TAU, r() * TAU, r() * TAU];
    const rad = (a: number) => 1 + 0.1 * Math.sin(2 * a + ph[0]) + 0.08 * Math.sin(3 * a + ph[1]) + 0.05 * Math.sin(5 * a + ph[2]);
    const R = Math.ceil(rx * 1.2) + 4, N = 2 * R + 1, X0 = Math.floor(s.x) - R, Y0 = Math.floor(s.y) - R;
    const hgt = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const dx = (X0 + i + 0.5 - s.x) / rx, dy = (Y0 + j + 0.5 - s.y) / ry;
      const q = Math.hypot(dx, dy) / rad(Math.atan2(dy, dx));
      if (q < 1) hgt[j * N + i] = Math.pow(1 - q * q, 0.45) * (0.85 + 0.3 * fbm((X0 + i) * 0.35, (Y0 + j) * 0.35, 60 + k, 2));
    }
    const at = (i: number, j: number) => (i < 0 || j < 0 || i >= N || j >= N ? 0 : hgt[j * N + i]);
    const tone = new Int8Array(N * N).fill(-1);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (!hgt[j * N + i]) continue;
      // which way it faces (from the slope round it): 3 lit … 1 shaded (a grey stone on the dark floor); its dark edge on the shaded side
      const gx = (at(i + 1, j) - at(i - 1, j)) * s.r * 0.55, gy = (at(i, j + 1) - at(i, j - 1)) * s.r * 0.55;
      const n = Math.hypot(gx, gy, 1), l = (-gx * -0.55 - gy * -0.62 + 0.56) / n;
      let t = l >= 0.6 ? 3 : l >= 0.15 ? 2 : 1;
      const m = fbm((X0 + i) * 0.5, (Y0 + j) * 0.5, 63 + k, 2);
      if (l >= 0.3 && l < 0.75) t = m > 0.62 ? 3 : m < 0.38 ? 2 : t; // (patches a shade lighter or darker)
      if (!at(i + 1, j) || !at(i, j + 1) || !at(i + 1, j + 1)) t = 0;
      tone[j * N + i] = t;
    }
    // cracks: thin wandering lines in from the edge, the far lip catching the light
    for (let c = 0, nc = s.r > 5 ? 1 + Math.floor(r() * 2) : r() < 0.5 ? 1 : 0; c < nc; c++) {
      const a = r() * TAU;
      let x = Math.cos(a) * rx * rad(a) * 0.9, y = Math.sin(a) * ry * rad(a) * 0.9, dir = a + Math.PI + (r() - 0.5) * 0.7;
      for (let q = 0, len = Math.round(s.r * (0.5 + r() * 0.3)) * 2; q < len; q++) {
        const i = Math.round(s.x + x) - X0, j = Math.round(s.y + y) - Y0, kk = j * N + i;
        if (i < 1 || j < 1 || i >= N - 1 || j >= N - 1 || tone[kk] < 0) { if (q > 2) break; }
        else if (tone[kk] > 0) {
          tone[kk] = 0;
          const below = kk + N + 1;
          if (tone[below] > 1) tone[below] = 3;
        }
        dir += (r() - 0.5) * 0.5;
        x += Math.cos(dir) * 0.5; y += Math.sin(dir) * 0.5;
      }
    }
    // a glint here and there where it faces the light
    const mossy = r() < 0.75 ? 0.35 + r() * 0.45 : 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const kk = j * N + i, x = X0 + i, y = Y0 + j;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const p = y * W + x, t = tone[kk];
      if (t >= 0) {
        this.mat[p] = Mat.Stone;
        this.shade[p] = 128;
        let st = t === 3 && hgt[kk] > 0.55 && hash(x, y, 70 + k) > 0.82 ? 4 : t;
        // moss on top: patches over the upper, lit part (not on its edge or in a crack)
        const mm = fbm(x / 2.2, y / 2.2, 50 + k, 2);
        if (mossy && t > 0 && hgt[kk] > 0.3 && mm > 1 - mossy * 0.75 + (j - R) / (ry * 4)) { st |= 16; this.mossAt[p] = 40 + Math.min(200, (1 - mm) * 260); }
        else this.mossAt[p] = 255;
        this.stoneT[p] = st;
      } else {
        // the ground round it: a dark rim where it sits, and its shadow down to the right
        const inside = (ii: number, jj: number) => at(ii, jj) > 0;
        if (inside(i - 2, j - 2) || inside(i - 1, j - 2) || inside(i - 2, j - 1) || inside(i - 1, j - 1)) this.shade[p] *= 0.55;
        else if (inside(i - 1, j) || inside(i + 1, j) || inside(i, j - 1) || inside(i, j + 1)) this.shade[p] *= 0.75;
      }
    }
  }

  /**
   * Colour the ground into `px`. `moss` 0–1: how far the moss has spread.
   * `light` scales the sun (a build brightens, a breakdown dims) and `lift`
   * raises or lowers it all a little.
   */
  render(px: Uint32Array, pal: Palette, moss: number, light: number, t: number, lift = 0): void {
    const { W, H, mat, shade, mossAt, low, glint, dark, stoneT } = this;
    const deep: RGB = [0, 0, 0];
    // each ramp with a deep-shade step below and a sunlit step above
    const ext = (ramp: RGB[]) => {
      const lo = mix(ramp[0], deep, 0.35 + 0.4 * pal.dark), hi = mix(ramp[ramp.length - 1], pal.light, 0.3);
      return Uint32Array.from([lo, ...ramp, hi].map(pack));
    };
    const ramps: Uint32Array[] = [
      ext(pal.soil), ext(pal.litter[0]), ext(pal.litter[1]), ext(pal.litter[2]),
      ext(pal.twig), ext(pal.stone), ext(pal.root),
    ];
    const mossR = ext(pal.moss), skyR = ext(pal.sky), soilR = ramps[Mat.Soil], stoneR = ramps[Mat.Stone];
    const line = this.line, wet = this.mudLine - MUD, damp = this.mudLine - 2 * MUD;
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
        // the canopy's light, two layers of it over each other
        const L = (CANOPY[cy1 | ((x + ox1) & 127)] + CANOPY[cy2 | ((((x * 3) >> 2) + ox2) & 127)]) * 0.5;
        if (m === Mat.Stone) {
          // a stone: its own flat shades (no dither), a shade lighter or darker in the brightest and darkest light
          const st = stoneT[i] & 15;
          if (st === 0) { px[i] = stoneR[0]; continue; }
          const lt = (L - 0.5) * sun * 0.8 + lift, q = st + (lt > 0.16 ? 1 : lt < -0.18 ? -1 : 0);
          px[i] = stoneT[i] & 16 && mossAt[i] < mossMark ? mossR[Math.max(1, Math.min(5, q + 1))] : stoneR[Math.max(1, Math.min(5, q))];
          continue;
        }
        let ramp = ramps[m];
        let v = shade[i] / 255;
        const lo = low[i];
        if (lo >= line && m !== Mat.Twig) {
          // the water: the mud showing through at its very edge, a shallow band, then the sky deepening toward the middle
          const e = lo - line;
          ramp = skyR;
          if (e < 0.025) v = 0.12;
          else {
            const depth = Math.min(1, e * 2.5);
            v = 0.62 - 0.22 * depth + 0.3 * (glint[i] / 255) * (0.6 + 0.4 * depth) - 0.22 * dark[i];
            if (e < 0.06 && (x + y) % 3 === 0) v -= 0.08;
          }
          v += sky * v;
        } else if (lo >= damp && m === Mat.Soil) {
          // round it, wet mud (dark, no moss), and a damp ring past that
          if (lo >= wet) { ramp = soilR; v = Math.min(v, 0.13 + (lo < wet + MUD * 0.4 ? 0.1 : 0) + v * 0.08); }
          else {
            if (mossAt[i] < mossMark) { ramp = mossR; v = 0.2 + v * 0.55 + Math.min(0.2, (mossMark - mossAt[i]) / 500); }
            v *= 0.8;
          }
        } else if (m === Mat.Soil && mossAt[i] < mossMark) { ramp = mossR; v = 0.2 + v * 0.55 + Math.min(0.2, (mossMark - mossAt[i]) / 500); }
        v = 0.1 + lift + v * 0.72 + (L - 0.5) * sun * 0.8;
        const n = ramp.length - 1;
        let k = Math.floor(v * n + BAYER[by | (x & 3)] - 0.5 + 0.5);
        if (k < 0) k = 0; else if (k > n) k = n;
        px[i] = ramp[k];
      }
    }
  }

  /**
   * How much water is in the hollows (0 none … 1 full), and how far the wet
   * mud reaches (`mud`, at least the water: it dries more slowly than the
   * water goes).
   */
  setWater(level: number, mud: number): void {
    this.line = waterLine(level);
    this.mudLine = waterLine(Math.max(level, mud));
  }

  /**
   * Keep these spots dry: the floor under each (a circle of radius r) is
   * raised, easing back down over a few pixels round it, so the rain's water
   * goes round what stands there (an island when a puddle fills round it).
   */
  keepDry(spots: { x: number; y: number; r: number }[]): void {
    const { W, H, low } = this;
    if (!low.length) return;
    for (const s of spots) {
      const R = s.r + 6;
      for (let y = Math.max(0, Math.floor(s.y - R)); y <= Math.min(H - 1, s.y + R); y++) for (let x = Math.max(0, Math.floor(s.x - R)); x <= Math.min(W - 1, s.x + R); x++) {
        const d = Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y);
        if (d > R) continue;
        const k = d <= s.r ? 1 : 1 - (d - s.r) / 6, e = k * k * (3 - 2 * k);
        low[y * W + x] *= 1 - e;
      }
    }
    this.dryD = distances(W, H, i => low[i] >= WATER_LOW - MUD);
    this.wetT = NaN;
  }

  /** How far (in pixels) this point is from the water now. */
  wetDist(x: number, y: number): number {
    const { W, H } = this;
    if (this.line > 1.5 || !this.low.length) return Infinity;
    if (!(Math.abs(this.line - this.wetT) < 0.004)) {
      const line = this.line, low = this.low;
      this.wetD = distances(W, H, i => low[i] >= line);
      this.wetT = line;
    }
    const xi = Math.min(W - 1, Math.max(0, x | 0)), yi = Math.min(H - 1, Math.max(0, y | 0));
    return this.wetD[yi * W + xi] / 3;
  }

  /** How far (in pixels) this point is from where the water can ever reach (for what stays put). */
  dryDist(x: number, y: number): number {
    const { W, H } = this;
    if (!this.dryD.length) return Infinity;
    const xi = Math.min(W - 1, Math.max(0, x | 0)), yi = Math.min(H - 1, Math.max(0, y | 0));
    return this.dryD[yi * W + xi] / 3;
  }

  /** Is this pixel under the water now? */
  isWater(x: number, y: number): boolean {
    x |= 0; y |= 0;
    return x >= 0 && y >= 0 && x < this.W && y < this.H && this.low[y * this.W + x] >= this.line;
  }

  /** A spot on the water now (null if there's none). */
  waterSpot(): [number, number] | null {
    if (this.line > 1.5) return null;
    for (let k = 0; k < 24; k++) {
      const l = this.lobes[Math.floor(Math.random() * this.lobes.length)];
      const an = Math.random() * TAU, rr = Math.sqrt(Math.random()) * 0.9;
      const x = l.x + Math.cos(an) * l.rx * rr, y = l.y + Math.sin(an) * l.ry * rr;
      if (this.isWater(x, y) && x > 2 && y > 2 && x < this.W - 2 && y < this.H - 2) return [x, y];
    }
    return null;
  }

  /** Is this pixel moss now (for the moss's pulse on the kick)? */
  isMoss(x: number, y: number, moss: number): boolean {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return false;
    const i = y * this.W + x;
    return this.mat[i] === Mat.Soil && this.mossAt[i] < moss * 255;
  }
}
