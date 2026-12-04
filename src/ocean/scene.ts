// scene.ts — the ocean, seen from above, drawn pixel by pixel at low
// resolution (about 240 × 135) and scaled up with crisp pixels.
//
// Each frame:
//   1. the water: for every pixel, the waves bend the light (we look at the
//      sand slightly off to one side — refraction), add moving caustic lines,
//      and pick one of 9 palette colours with ordered dithering
//   2. things on the sand: seaweed, starfish, shells, shadows, a passing giant
//   3. things in the water: fish, jellyfish, bubbles, specks
//   4. things on the surface: foam lines, rain rings, glints, sparkles
//
// Everything has a position and a velocity and is pushed by gentle forces
// (the current, the school, a scare), so it drifts and eases, never snaps.

import { smooth, type ChimeEvent } from './audio';
import { pack, type Palette, type RGB } from './palettes';

export interface Frame {
  t: number;          // scene time, seconds
  dt: number;         // since the last frame
  I: number;          // intensity 0–1 (already smoothed)
  phase: number;      // the waves' phase
  swell: number;      // 0–1: how big the waves are right now
  breath: number;     // 0–1: the pads' breathing (jellyfish pulse with it)
  level: number;      // 0–1: how loud it is
  waveSpeed: number;  // 0–1
  pal: Palette;
  chimes: ChimeEvent[];  // chimes that just rang
  chord: boolean;        // a new chord just began
}

// ---------- small helpers ----------

/** A repeatable random number generator (same seabed every time). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (x: number, y: number, s: number): number => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth "value noise": random values on a grid, blended between. */
function vnoise(x: number, y: number, s: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, s: number, oct = 4): number {
  let v = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) { v += vnoise(x, y, s + o * 17) * amp; norm += amp; x *= 2.03; y *= 2.03; amp *= 0.5; }
  return v / norm;
}
/** 4×4 ordered dither thresholds (0–1): mixes two palette colours in a fine pattern. */
const BAYER = new Float32Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16));

/** Three wave trains crossing at different angles; shorter ones move faster. */
const WAVES = [
  { len: 0.31, dir: 0.35, mul: 1, off: 0, w: 0.55 },
  { len: 0.17, dir: 0.95, mul: 1.37, off: 2, w: 0.3 },
  { len: 0.095, dir: -0.25, mul: 2.1, off: 4, w: 0.15 },
];

interface Fish { x: number; y: number; vx: number; vy: number; ph: number; col: number; th: number; vis: number }
interface Jelly { x: number; y: number; vx: number; vy: number; r: number; ang: number; th: number; vis: number; kick: number; flash: number }
// a clump of seaweed: anchored at (u·W, v·H) plus an offset (ox, oy)·W; px/py in pixels
interface Weed { u: number; v: number; ox: number; oy: number; px: number; py: number; n: number; ang: number; len: number; ph: number; th: number }
interface Bubble { x: number; y: number; vx: number; vy: number; life: number; max: number }
interface Spark { x: number; y: number; life: number; max: number; b: number }
interface Speck { x: number; y: number; vx: number; vy: number; a: number; vis: number }
interface Ring { x: number; y: number; life: number; max: number }
interface Scare { x: number; y: number; s: number }
interface Giant { kind: 'ray' | 'whale'; x0: number; y0: number; x1: number; y1: number; t0: number; dur: number; size: number }
interface Detail { u: number; v: number; kind: 'star' | 'shell'; rot: number }

const FISH = 18, JELLY = 6;

export class Scene {
  W = 0;
  H = 0;
  /** The scene's size unit: about 240 at 240 × 135, the same for any shape of window. */
  U = 240;
  private causW = 0;
  img!: ImageData;
  private px!: Uint32Array;
  private sand!: Float32Array;     // 0–1 brightness of the seabed
  private depth!: Float32Array;    // 0 shallow … 1 deep
  private crest!: Float32Array;    // wave height per pixel (for sparkles)
  private foamAt!: Int32Array;     // pixels with foam this frame
  private foamN = 0;
  private colS: Float32Array[] = [];
  private colC: Float32Array[] = [];
  private rowS: Float32Array[] = [];
  private rowC: Float32Array[] = [];
  private k: { kx: number; ky: number; gx: number; gy: number }[] = [];
  private caus = new Float32Array(128 * 128);
  private blot = new Float32Array(128 * 128);  // soft tileable noise (breaks the foam up)
  private cu!: Int32Array;   // caustic texel per column / row (same look at every pixel size)
  private cv!: Int32Array;
  private cu2!: Int32Array;  // the second, larger net
  private cv2!: Int32Array;
  private fish: Fish[] = [];
  private jellies: Jelly[] = [];
  private weeds: Weed[] = [];
  private bubbles: Bubble[] = [];
  private sparks: Spark[] = [];
  private specks: Speck[] = [];
  private rings: Ring[] = [];
  private scares: Scare[] = [];
  private details: Detail[] = [];
  private rocks: { u: number; v: number; r: number }[] = [];
  private giant: Giant | null = null;
  private nextGiant = 25;
  private prevBreath = 0;
  private rand = rng(7);

  constructor() {
    this.makeBlot();
    this.layout();
  }

  // ---------- setting up ----------

  /** Caustics: the bright, wobbly net of lines sunlight makes on a sea
   * floor. We draw the edges of a Voronoi pattern (points scattered on a
   * 128 × 128 tile; a texel is bright where it's about equally close to its two
   * nearest points), and bend the lookup with gentle waves so the lines curve.
   * Every bend repeats every 128 texels, so the tile still wraps seamlessly. */
  private makeCaustics(lineW: number): void {
    const r = rng(3);
    const N = 6, cell = 128 / N;
    const pts: [number, number][] = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) pts.push([(i + 0.15 + r() * 0.7) * cell, (j + 0.15 + r() * 0.7) * cell]);
    const T = (Math.PI * 2) / 128;
    const wrap = (d: number) => ((d % 128) + 192) % 128 - 64;
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const u = x + 3.2 * Math.sin(T * 2 * y + 1.3) + 1.6 * Math.sin(T * 3 * (x + y));
        const v = y + 3.2 * Math.sin(T * 2 * x + 0.4) + 1.6 * Math.sin(T * 3 * (x - y) + 2);
        let f1 = 1e9, f2 = 1e9;
        for (const [px, py] of pts) {
          const d = Math.hypot(wrap(u - px), wrap(v - py));
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
        this.caus[y * 128 + x] = Math.pow(Math.max(0, 1 - (f2 - f1) / lineW), 1.8);
      }
    }
  }

  /** The blot texture: soft value noise on a grid that wraps around (it breaks the foam up). */
  private makeBlot(): void {
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        let n = 0, amp = 0.6, norm = 0;
        for (let o = 0, g = 8; o < 3; o++, g *= 2) {
          const fx = (x / 128) * g, fy = (y / 128) * g;
          const ix = Math.floor(fx), iy = Math.floor(fy);
          const tx = fx - ix, ty = fy - iy;
          const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
          const at = (a: number, b: number) => hash(a % g, b % g, 40 + o);
          const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
          const bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
          n += (top + (bot - top) * sy) * amp; norm += amp; amp *= 0.5;
        }
        this.blot[y * 128 + x] = n / norm;
      }
    }
  }

  /** Where the rocks, seaweed, starfish and creatures start (in 0–1 units). */
  private layout(): void {
    const r = rng(11);
    this.rocks = Array.from({ length: 4 }, () => ({ u: 0.1 + r() * 0.8, v: 0.12 + r() * 0.76, r: 0.016 + r() * 0.024 }));
    this.details = [
      ...Array.from({ length: 3 }, () => ({ u: 0.06 + r() * 0.88, v: 0.08 + r() * 0.84, kind: 'star' as const, rot: r() })),
      ...Array.from({ length: 7 }, () => ({ u: r(), v: r(), kind: 'shell' as const, rot: r() })),
    ];
    // seaweed grows around the rocks, plus a few loose clumps
    this.weeds = [];
    for (const rock of this.rocks) {
      for (let i = 0; i < 2; i++) {
        const a = r() * Math.PI * 2;
        this.weeds.push({ u: rock.u, v: rock.v, ox: Math.cos(a) * rock.r * 1.4, oy: Math.sin(a) * rock.r * 1.6, px: 0, py: 0, n: 3 + Math.floor(r() * 3), ang: r() * Math.PI * 2, len: 6 + r() * 6, ph: r() * 6, th: r() });
      }
    }
    for (let i = 0; i < 4; i++) this.weeds.push({ u: r(), v: r(), ox: 0, oy: 0, px: 0, py: 0, n: 2 + Math.floor(r() * 3), ang: r() * Math.PI * 2, len: 5 + r() * 5, ph: r() * 6, th: r() });
    // creatures (positions in 0–1, turned into pixels by resize)
    this.fish = Array.from({ length: FISH }, (_, i) => ({ x: 0.3 + r() * 0.4, y: 0.3 + r() * 0.4, vx: r() - 0.5, vy: r() - 0.5, ph: r() * 6, col: i % 4 === 3 ? 1 : 0, th: 0.2 + (0.28 * i) / FISH, vis: 0 }));
    this.jellies = Array.from({ length: JELLY }, (_, i) => ({ x: r(), y: r(), vx: 0, vy: 0, r: 3.5 + r() * 2.5, ang: r() * 6.28, th: 0.5 + (0.28 * i) / JELLY, vis: 0, kick: 0, flash: 0 }));
    this.specks = Array.from({ length: 70 }, () => ({ x: r(), y: r(), vx: 0, vy: 0, a: 0.3 + r() * 0.4, vis: 0 }));
  }

  /** New size (window or pixel size changed): rebuild the seabed, keep the creatures where they were. */
  resize(W: number, H: number): void {
    const sx = this.W ? W / this.W : W, sy = this.H ? H / this.H : H;
    for (const o of [...this.fish, ...this.jellies, ...this.specks]) { o.x *= sx; o.y *= sy; }
    for (const o of [...this.bubbles, ...this.sparks, ...this.rings, ...this.scares]) { o.x *= sx; o.y *= sy; }
    if (this.giant) { const g = this.giant; g.x0 *= sx; g.x1 *= sx; g.y0 *= sy; g.y1 *= sy; g.size *= Math.sqrt(sx * sy); }
    this.W = W;
    this.H = H;
    const U = (this.U = (Math.sqrt(W * H) * 4) / 3);
    this.img = new ImageData(W, H);
    this.px = new Uint32Array(this.img.data.buffer);
    this.sand = new Float32Array(W * H);
    this.depth = new Float32Array(W * H);
    this.crest = new Float32Array(W * H);
    this.foamAt = new Int32Array(W * H);
    for (const w of this.weeds) { w.px = w.u * W + w.ox * U; w.py = w.v * H + w.oy * U; }
    // caustic texels per pixel; with big pixels, draw the net's lines thicker so none slip between them
    const cs = 240 / U;
    const lineW = 2.3 * Math.max(1, cs);
    if (lineW !== this.causW) { this.causW = lineW; this.makeCaustics(lineW); }
    this.cu = Int32Array.from({ length: W }, (_, x) => Math.round(x * cs));
    this.cv = Int32Array.from({ length: H }, (_, y) => Math.round(y * cs));
    this.cu2 = Int32Array.from({ length: W }, (_, x) => Math.round(x * cs * 0.72));
    this.cv2 = Int32Array.from({ length: H }, (_, y) => Math.round(y * cs * 0.72));
    // per-column halves of each wave's sine (the per-row halves change every frame)
    this.k = WAVES.map(w => {
      const k = (2 * Math.PI) / (w.len * U);
      const k0 = (2 * Math.PI) / (WAVES[0].len * U);
      return { kx: k * Math.cos(w.dir), ky: k * Math.sin(w.dir), gx: w.w * (k / k0) * Math.cos(w.dir), gy: w.w * (k / k0) * Math.sin(w.dir) };
    });
    this.colS = this.k.map(k => Float32Array.from({ length: W }, (_, x) => Math.sin(k.kx * x)));
    this.colC = this.k.map(k => Float32Array.from({ length: W }, (_, x) => Math.cos(k.kx * x)));
    this.rowS = this.k.map(() => new Float32Array(H));
    this.rowC = this.k.map(() => new Float32Array(H));
    this.buildSeabed();
  }

  /** The sand: soft noise, ripples, grains, a few rocks; and how deep it is. */
  private buildSeabed(): void {
    const { W, H } = this;
    const S = 1 / this.U; // work in scene units so every pixel size shows the same place
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const u = x * S, v = y * S;
        const n = fbm(u * 9, v * 9, 1, 4);
        const ripple = Math.pow(0.5 + 0.5 * Math.sin((u * 0.82 + v * 0.57) * 130 + fbm(u * 5, v * 5, 2, 2) * 7), 3);
        const grain = hash(x, y, 5) - 0.5;
        let s = 0.7 + (n - 0.5) * 0.45 + ripple * 0.09 + grain * 0.06;
        let d = 0.2 + (fbm(u * 2.2, v * 2.2, 3, 3) - 0.5) * 1.3 + u * 0.2 + v * 0.16;
        for (const r of this.rocks) {
          const dx = u - r.u * W * S, dy = v - r.v * H * S;
          const dist = Math.hypot(dx, dy) / r.r + (fbm(u * 30, v * 30, 4, 2) - 0.5) * 0.6;
          if (dist < 1) { // rock: lumpy, lit from the top-left
            const lit = Math.max(-1, Math.min(1, -(dx + dy) / r.r));
            s = 0.3 + fbm(u * 60, v * 60, 6, 2) * 0.28 + lit * 0.09 + (1 - dist) * 0.06 + grain * 0.06;
          }
          else if (dist < 1.3 && dx + dy > 0) s *= 0.8; // its shadow on the sand
          if (dist < 2) d -= 0.12 * (2 - dist) / 2; // rocks are shallow
        }
        this.sand[y * W + x] = s;
        this.depth[y * W + x] = Math.min(1, Math.max(0, d));
      }
    }
  }

  // ---------- moving ----------

  update(f: Frame): void {
    const { W, H } = this;
    const dt = Math.min(0.1, f.dt);
    const I = f.I;
    const storm = smooth(0.8, 1, I);
    const area = (W * H) / 32400;
    const r = this.rand;
    // the current slowly turns; stronger as intensity rises
    const ca = f.t * 0.03 + Math.sin(f.t * 0.05) * 1.2;
    const cs = 2 + 7 * I + 8 * storm;
    const cx = Math.cos(ca) * cs, cy = Math.sin(ca) * cs;
    const ease = (v: number, to: number, tc: number) => v + (to - v) * (1 - Math.exp(-dt / tc));

    // chimes: fish scatter away, sparkles burst, jellyfish flash
    for (const c of f.chimes) {
      const x = W * (0.5 + c.pan * 0.42), y = H * (0.2 + r() * 0.6);
      this.scares.push({ x, y, s: c.vel });
      for (let i = 0; i < 10 + c.vel * 14; i++) {
        const a = r() * Math.PI * 2, d = 2 + r() * 10 * c.vel;
        this.sparks.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, life: 0, max: 0.5 + r() * 0.9, b: 0.6 + c.vel * 0.6 });
      }
      for (const j of this.jellies) j.flash = Math.min(1.5, j.flash + c.vel);
    }
    for (const s of this.scares) s.s *= Math.exp(-dt * 1.6);
    this.scares = this.scares.filter(s => s.s > 0.04);

    // specks: drifting bits in the water
    const nSpecks = Math.min(this.specks.length, Math.round((12 + 50 * I) * Math.min(1.4, area)));
    this.specks.forEach((p, i) => {
      p.vis = ease(p.vis, i < nSpecks ? 1 : 0, 2);
      p.vx = ease(p.vx, cx * 0.6 + Math.sin(f.t * 0.3 + i) * 1.5, 1.5);
      p.vy = ease(p.vy, cy * 0.6 + Math.cos(f.t * 0.27 + i * 1.7) * 1.5, 1.5);
      p.x = (p.x + p.vx * dt + W) % W;
      p.y = (p.y + p.vy * dt + H) % H;
    });

    // fish: a school (boids, simplified) following a slowly wandering point
    const tx = W * (0.5 + 0.32 * Math.sin(f.t * 0.071 + 1)), ty = H * (0.5 + 0.3 * Math.sin(f.t * 0.053 + 2));
    let mx = 0, my = 0, mvx = 0, mvy = 0, n = 0;
    for (const p of this.fish) {
      p.vis = ease(p.vis, I > p.th ? 1 : 0, 1.6);
      if (p.vis > 0.02) { mx += p.x; my += p.y; mvx += p.vx; mvy += p.vy; n++; }
    }
    if (n) { mx /= n; my /= n; mvx /= n; mvy /= n; }
    for (const p of this.fish) {
      let ax = (tx - p.x) * 0.25 + (mx - p.x) * 0.3 + (mvx - p.vx) * 0.8 + cx * 0.3;
      let ay = (ty - p.y) * 0.25 + (my - p.y) * 0.3 + (mvy - p.vy) * 0.8 + cy * 0.3;
      ax += Math.sin(f.t * 1.3 + p.ph * 3) * 6;
      ay += Math.cos(f.t * 1.1 + p.ph * 2) * 6;
      for (const q of this.fish) {
        if (q === p) continue;
        const dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
        if (d2 < 100 && d2 > 0.01) { ax += (dx / d2) * 90; ay += (dy / d2) * 90; }
      }
      let fright = 0;
      for (const s of this.scares) {
        const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy) || 1;
        if (d < 60) { const k = s.s * (1 - d / 60) * 260; ax += (dx / d) * k; ay += (dy / d) * k; fright = Math.max(fright, s.s); }
      }
      p.vx += ax * dt; p.vy += ay * dt;
      const sp = Math.hypot(p.vx, p.vy), max = 18 + 10 * I + 60 * fright, min = 4;
      if (sp > max) { p.vx *= max / sp; p.vy *= max / sp; }
      else if (sp < min && sp > 0) { p.vx *= min / sp; p.vy *= min / sp; }
      p.vx *= 1 - 0.4 * dt; p.vy *= 1 - 0.4 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.ph += dt * (5 + sp * 0.5);
    }

    // jellyfish: drift, and push off when they contract (in time with the pads)
    const dBreath = (f.breath - this.prevBreath) / Math.max(dt, 1e-3);
    this.prevBreath = f.breath;
    for (const j of this.jellies) {
      j.vis = ease(j.vis, I > j.th ? 1 : 0, 2.5);
      if (f.chord) j.kick = 1;
      j.kick *= Math.exp(-dt * 1.4);
      j.flash *= Math.exp(-dt * 2);
      j.ang += Math.sin(f.t * 0.2 + j.r) * 0.25 * dt;
      const thrust = Math.max(0, dBreath) * 5 + j.kick * 6;
      j.vx += (Math.cos(j.ang) * thrust + cx * 0.25 - j.vx * 0.6) * dt;
      j.vy += (Math.sin(j.ang) * thrust + cy * 0.25 - j.vy * 0.6) * dt;
      j.x += j.vx * dt; j.y += j.vy * dt;
      const m = j.r + 12;
      if (j.x < -m) j.x += W + 2 * m; else if (j.x > W + m) j.x -= W + 2 * m;
      if (j.y < -m) j.y += H + 2 * m; else if (j.y > H + m) j.y -= H + 2 * m;
    }

    // bubbles rise from the rocks and seaweed (from intensity ~50)
    const bRate = smooth(0.5, 0.8, I) * (2.5 + 6 * storm) * area;
    if (r() < bRate * dt) {
      const w = this.weeds[Math.floor(r() * this.weeds.length)];
      this.bubbles.push({ x: w.px + (r() - 0.5) * 4, y: w.py + (r() - 0.5) * 4, vx: 0, vy: 0, life: 0, max: 2.5 + r() * 3 });
    }
    for (const b of this.bubbles) {
      b.life += dt;
      b.vx = ease(b.vx, cx * 0.8 + Math.sin(b.life * 3 + b.max) * 2, 0.8);
      b.vy = ease(b.vy, cy * 0.8 - 1, 0.8);
      b.x += b.vx * dt; b.y += b.vy * dt;
    }
    this.bubbles = this.bubbles.filter(b => b.life < b.max + 0.15).slice(-80);

    // sparkles: bioluminescence on the wave crests (storm, or night)
    const sRate = (smooth(0.8, 1, I) * 45 + f.pal.bio * smooth(0.25, 0.6, I) * 14) * area;
    let want = sRate * dt;
    while (want > 0) {
      if (r() < want) {
        for (let k = 0; k < 3; k++) {
          const x = Math.floor(r() * W), y = Math.floor(r() * H);
          if (this.crest[y * W + x] > 0.3) { this.sparks.push({ x, y, life: 0, max: 0.4 + r() * 0.9, b: 0.5 + r() * 0.5 + f.level }); break; }
        }
      }
      want -= 1;
    }
    for (const s of this.sparks) { s.life += dt; s.x += cx * 0.3 * dt; s.y += cy * 0.3 * dt; }
    this.sparks = this.sparks.filter(s => s.life < s.max).slice(-260);

    // rain rings in a storm
    if (r() < storm * 14 * area * dt) this.rings.push({ x: r() * W, y: r() * H, life: 0, max: 0.45 + r() * 0.3 });
    for (const g of this.rings) g.life += dt;
    this.rings = this.rings.filter(g => g.life < g.max);

    // a giant shadow passes underneath, now and then, near 100
    if (!this.giant && storm > 0.4 && f.t > this.nextGiant) {
      const side = r() < 0.5 ? -1 : 1;
      const kind = r() < 0.5 ? 'ray' : 'whale';
      const size = this.U * (kind === 'ray' ? 0.2 : 0.17);
      const m = size * 1.7;
      this.giant = { kind, size, t0: f.t, dur: 26 + r() * 10, x0: side < 0 ? -m : W + m, x1: side < 0 ? W + m : -m, y0: H * (0.25 + r() * 0.5), y1: H * (0.25 + r() * 0.5) };
    }
    if (this.giant && f.t > this.giant.t0 + this.giant.dur) { this.giant = null; this.nextGiant = f.t + 40 + r() * 40; }
    if (storm < 0.05 && f.t > this.nextGiant - 30) this.nextGiant = f.t + 15;
  }

  // ---------- drawing ----------

  render(f: Frame): void {
    this.water(f);
    this.seabedThings(f);
    this.creatures(f);
    this.surface(f);
  }

  /** The per-pixel pass: refraction, caustics, light, dithered palette colour, foam. */
  private water(f: Frame): void {
    const { W, H, px, sand, depth, crest, caus, blot, foamAt, cu, cv, cu2, cv2 } = this;
    const pal = f.pal;
    const ramp = Uint32Array.from(pal.ramp.map(pack));
    const top = ramp.length - 1;
    const I = f.I, storm = smooth(0.8, 1, I);
    const sw = 0.6 + 0.8 * f.swell;                       // the swell lifts every wave
    const scale = this.U / 240;
    // how far the waves bend the view of the sand, in pixels
    const refr = (0.5 + 1.8 * I + 1.4 * storm) * (0.75 + 0.5 * f.swell) * scale;
    // light and shade on the waves: height (crests are lighter) and slope (facing the sun)
    const crestK = (0.035 + 0.06 * I + 0.04 * storm) * sw;
    const slopeK = (0.025 + 0.05 * I + 0.05 * storm) * sw;
    const causAmt = pal.caustics * 0.42 * (1 - 0.6 * storm);
    const light = pal.light * (1 - 0.28 * storm);
    const murk = 0.3 * storm;                             // a storm stirs up the water
    // foam: thin, broken lines on the crests of the long waves (from ~20 up)
    const foamAmt = smooth(0.2, 0.5, I) * 0.5 + storm * 0.5;
    // a crest line's half-width in pixels → how close to 1 its sine must be
    const half = (px: number, len: number) => 1 - Math.cos((2 * Math.PI * px) / (len * this.U));
    const lift = 0.35 + 0.9 * f.swell;
    const band0 = foamAmt > 0.01 ? half((0.5 + 1.6 * foamAmt) * lift * scale, WAVES[0].len) : -1;
    const band1 = storm > 0.01 ? half(1.1 * storm * lift * scale, WAVES[1].len) : -1;  // in a storm the middle waves break too
    const gaps = 0.95 - 0.6 * foamAmt;    // calmer water: more broken lines
    const glint = pal.caustics > 0.3 && I < 0.85;
    const slot = Math.floor(f.t * 6);
    const spd = 0.6 + 0.8 * f.waveSpeed;
    const c1x = Math.floor(f.t * 3.1 * spd), c1y = Math.floor(f.t * 1.7 * spd);
    const c2x = Math.floor(-f.t * 2.3 * spd), c2y = Math.floor(f.t * 2.9 * spd);
    const [k0, k1, k2] = this.k;
    const [S0, S1, S2] = this.colS, [C0, C1, C2] = this.colC;
    const [RS0, RS1, RS2] = this.rowS, [RC0, RC1, RC2] = this.rowC;
    // this frame's per-row halves of each wave
    WAVES.forEach((w, i) => {
      const ph = f.phase * w.mul + w.off;
      for (let y = 0; y < H; y++) { const a = this.k[i].ky * y - ph; this.rowS[i][y] = Math.sin(a); this.rowC[i][y] = Math.cos(a); }
    });
    const w0 = WAVES[0].w, w1 = WAVES[1].w, w2 = WAVES[2].w;
    let foamN = 0;
    for (let y = 0; y < H; y++) {
      const ys0 = RS0[y], yc0 = RC0[y], ys1 = RS1[y], yc1 = RC1[y], ys2 = RS2[y], yc2 = RC2[y];
      const by = (y & 3) << 2;
      const v1 = cv[y] + c1y, v2 = cv2[y] + c2y;
      let i = y * W;
      for (let x = 0; x < W; x++, i++) {
        // sin(a+b) and cos(a+b) from the column and row halves
        const s0 = S0[x] * yc0 + C0[x] * ys0, c0 = C0[x] * yc0 - S0[x] * ys0;
        const s1 = S1[x] * yc1 + C1[x] * ys1, c1 = C1[x] * yc1 - S1[x] * ys1;
        const s2 = S2[x] * yc2 + C2[x] * ys2, c2 = C2[x] * yc2 - S2[x] * ys2;
        const h = w0 * s0 + w1 * s1 + w2 * s2;                 // wave height, −1…1
        const gx = k0.gx * c0 + k1.gx * c1 + k2.gx * c2;        // its slope
        const gy = k0.gy * c0 + k1.gy * c1 + k2.gy * c2;
        // refraction: the slope of the surface bends where we see the sand
        const ox = ((gx * refr + 64.5) | 0) - 64, oy = ((gy * refr + 64.5) | 0) - 64;
        let sx = x + ox, sy = y + oy;
        if (sx < 0) sx = 0; else if (sx >= W) sx = W - 1;
        if (sy < 0) sy = 0; else if (sy >= H) sy = H - 1;
        const j = sy * W + sx;
        const d = depth[j];
        // caustics: two nets of light, drifting differently and bent by the waves
        const a1 = caus[((v1 + oy * 2) & 127) << 7 | ((cu[x] + c1x + ox * 2) & 127)];
        const a2 = caus[((v2 - ox) & 127) << 7 | ((cu2[x] + c2x + oy) & 127)];
        const c = a1 > a2 ? a1 : a2;
        let L = sand[j] * (1 - d * 0.5) + c * causAmt * (1 - d * 0.6) + h * crestK + (gx * 0.55 - gy * 0.83) * slopeK;
        L = (L + (0.36 - L) * murk) * light;
        const bay = BAYER[by | (x & 3)];
        let k = (L * top + bay) | 0;
        if (k < 0) k = 0; else if (k > top) k = top;
        let col = ramp[k];
        // a glint of sun on a slope facing us (day and dusk)
        if (glint && gx * 0.55 - gy * 0.83 > 1.0 && ((x * 73856093) ^ (y * 19349663) ^ (slot * 83492791)) % 29 === 0) col = ramp[top];
        px[i] = col;
        crest[i] = h * sw;
        // foam: thin lines along the crests of the long waves. We bend the
        // crest by the other waves (sin(a + d) = sin a·cos d + cos a·sin d, with
        // small-angle shortcuts) so the lines curve, and the blot noise makes
        // them thicker, thinner, or broken.
        if (band0 > 0) {
          const d0 = 0.32 * s1 + 0.18 * s2, q0 = d0 * d0;
          const e0 = 1 - (s0 * (1 - q0 * 0.5) + c0 * d0 * (1 - q0 / 6));
          const d1 = 0.3 * s2 + 0.15 * s0, q1 = d1 * d1;
          const e1 = band1 > 0 ? 1 - (s1 * (1 - q1 * 0.5) + c1 * d1 * (1 - q1 / 6)) : 9;
          if (e0 < band0 * 2.2 || e1 < band1 * 2.2) {
            const bw = blot[((y + (c2y >> 1)) & 127) << 7 | ((x - (c1x >> 1)) & 127)] * 1.9 - gaps;
            if (bw > 0) {
              const e = Math.min(e0 / band0, e1 / band1);
              if (e < bw * bw || (e < bw * bw * 2.2 && bay < 0.3)) foamAt[foamN++] = i;
            }
          }
        }
      }
    }
    this.foamN = foamN;
  }

  // ---- pixel plotting ----
  private blend(x: number, y: number, c: RGB, a: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H || a <= 0) return;
    if (a > 1) a = 1;
    const i = y * this.W + x, d = this.px[i];
    const r = d & 255, g = (d >> 8) & 255, b = (d >> 16) & 255;
    this.px[i] = (0xff000000 | ((b + (c[2] - b) * a) << 16) | ((g + (c[1] - g) * a) << 8) | (r + (c[0] - r) * a)) >>> 0;
  }
  private add(x: number, y: number, c: RGB, a: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H || a <= 0) return;
    const i = y * this.W + x, d = this.px[i];
    const r = Math.min(255, (d & 255) + c[0] * a), g = Math.min(255, ((d >> 8) & 255) + c[1] * a), b = Math.min(255, ((d >> 16) & 255) + c[2] * a);
    this.px[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  }
  private darken(x: number, y: number, k: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = y * this.W + x, d = this.px[i];
    this.px[i] = (0xff000000 | (((((d >> 16) & 255) * k) | 0) << 16) | (((((d >> 8) & 255) * k) | 0) << 8) | (((d & 255) * k) | 0)) >>> 0;
  }

  private seabedThings(f: Frame): void {
    const { W, H } = this;
    const pal = f.pal, I = f.I, storm = smooth(0.8, 1, I);
    // starfish and shells
    for (const d of this.details) {
      const x = Math.floor(d.u * W), y = Math.floor(d.v * H);
      const dim = 1 - this.depth[Math.min(H - 1, y) * W + Math.min(W - 1, x)] * 0.6;
      if (d.kind === 'shell') { this.blend(x, y, pal.ramp[8], 0.7 * dim); this.blend(x + 1, y, pal.ramp[7], 0.5 * dim); continue; }
      const arms = d.rot < 0.5 ? [[0, -2], [-2, 0], [2, 0], [-1, 2], [1, 2]] : [[0, 2], [-2, 0], [2, 0], [-1, -2], [1, -2]];
      this.blend(x, y, pal.star, dim);
      for (const [ax, ay] of arms) { this.blend(x + ax, y + ay, pal.star, 0.85 * dim); this.blend(x + ax / 2, y + ay / 2, pal.star, dim); }
    }
    // seaweed: strands that stream with the current and sway with the waves
    const grow = smooth(0.48, 0.78, I);
    if (grow > 0.01) {
      const curA = f.t * 0.03 + Math.sin(f.t * 0.05) * 1.2;
      const sway = 0.18 + 0.3 * I + 0.35 * storm;
      const om = 0.7 + 1.3 * f.waveSpeed;
      for (const w of this.weeds) {
        const g = Math.min(1, grow * 1.4 - w.th * 0.4);
        if (g <= 0) continue;
        const bx = w.px, by = w.py;
        for (let s = 0; s < w.n; s++) {
          let x = bx + s - w.n / 2, y = by + (s % 2);
          const base = w.ang + (s - w.n / 2) * 0.5;
          const len = Math.round(w.len * g);
          for (let k = 0; k < len; k++) {
            // each segment leans toward the current and waves a little later than the one before
            const a = base * 0.55 + curA * 0.45 + sway * Math.sin(f.t * om + w.ph + s * 0.7 - k * 0.38);
            x += Math.cos(a) * 1.15; y += Math.sin(a) * 1.15;
            this.blend(x, y, pal.weed[(k + s) % 3 === 0 ? 1 : 0], 0.9 * g);
          }
        }
      }
    }
    // shadows of what swims above (deeper things cast softer, further shadows)
    for (const p of this.fish) if (p.vis > 0.05) this.fishShape(p, 2, 3, null, 1 - 0.22 * p.vis);
    for (const j of this.jellies) {
      if (j.vis < 0.05) continue;
      const r = j.r + 1;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) this.darken(j.x + dx + 3, j.y + dy + 5, 1 - 0.12 * j.vis);
    }
    if (this.giant) this.drawGiant(f);
  }

  /** The giant (ray or whale) as a soft, dithered shadow gliding under everything. */
  private drawGiant(f: Frame): void {
    const g = this.giant!;
    const k = Math.min(1, Math.max(0, (f.t - g.t0) / g.dur));
    const e = k * k * (3 - 2 * k); // ease in and out
    const fade = Math.min(1, k * 5, (1 - k) * 5) * (0.35 + 0.65 * smooth(0.8, 1, f.I));
    const x = g.x0 + (g.x1 - g.x0) * e, y = g.y0 + (g.y1 - g.y0) * e + Math.sin(k * Math.PI * 2) * g.size * 0.15;
    let hx = g.x1 - g.x0, hy = g.y1 - g.y0;
    const hl = Math.hypot(hx, hy) || 1;
    hx /= hl; hy /= hl;
    const S = g.size, R = Math.ceil(S * 1.6);
    const flap = Math.sin(f.t * (g.kind === 'ray' ? 0.8 : 1.1));
    const x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(this.W - 1, Math.ceil(x + R));
    const y0 = Math.max(0, Math.floor(y - R)), y1 = Math.min(this.H - 1, Math.ceil(y + R));
    const edge = 1.6 / S; // soft edge, about 1.6 pixels
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const dx = px - x, dy = py - y;
        const u = (dx * hx + dy * hy) / S;             // along the body (head at +)
        const v = Math.abs(-dx * hy + dy * hx) / S;    // out to the side
        const m = g.kind === 'ray' ? Scene.ray(u, v, flap) : Scene.whale(u, v, flap);
        if (m <= 0) continue;
        if (m < edge && m / edge < BAYER[((py & 3) << 2) | (px & 3)]) continue;
        this.darken(px, py, 1 - 0.4 * fade);
      }
    }
  }

  /** Manta ray seen from above: wide swept wings, a thin tail. >0 inside. */
  private static ray(u: number, v: number, flap: number): number {
    u += flap * 0.1 * v * v;                       // the wingtips rise and fall
    if (v <= 1) {
      const front = 0.42 - 0.5 * Math.pow(v, 1.35);  // leading edge sweeps back to the tip
      const back = -0.42 + 0.38 * Math.pow(v, 0.7);  // trailing edge
      const m = Math.min(front - u, u - back, 1 - v);
      if (m > 0) return m;
    }
    if (u < -0.3 && u > -1.35) return 0.022 - v;   // the tail
    return -1;
  }

  /** Whale seen from above: a long body, two long flippers, a tail fluke. >0 inside. */
  private static whale(u: number, v: number, flap: number): number {
    let m = -1;
    if (u > -1 && u < 1) m = 0.19 * Math.sqrt(1 - u * u) * (u > 0 ? 1 : 1 + 0.5 * u) - v;      // body
    if (u > -1.22 && u <= -0.9) m = Math.max(m, 0.045 - v);                                       // tail stock
    const fl = Math.max(0, v - 0.1);
    if (fl < 0.48) m = Math.max(m, 0.07 * (1 - fl / 0.48) - Math.abs(u - (0.4 - 0.65 * fl)));  // flippers, swept back
    const span = 0.36 * (0.85 + 0.15 * flap);
    if (v < span) m = Math.max(m, 0.055 - Math.abs(u - (-1.2 - 0.22 * (v / span) ** 2)));    // fluke
    return m;
  }

  /** A little fish: head, body, a wagging tail (or its shadow when col is null). */
  private fishShape(p: Fish, ox: number, oy: number, col: RGB[] | null, shade: number): void {
    const sp = Math.hypot(p.vx, p.vy) || 1;
    const dx = p.vx / sp, dy = p.vy / sp;
    const wag = Math.sin(p.ph) * 0.9;
    const pts: [number, number][] = [[1.6, 0], [0.6, 0], [-0.4, 0], [-1.6, wag]];
    pts.forEach(([o, side], k) => {
      const x = p.x + dx * o - dy * side + ox, y = p.y + dy * o + dx * side + oy;
      if (!col) this.darken(x, y, shade);
      else this.blend(x, y, col[k], shade);
    });
  }

  private creatures(f: Frame): void {
    const pal = f.pal;
    const glowBoost = f.level;
    // specks
    for (const p of this.specks) {
      if (p.vis < 0.02) continue;
      if (pal.bio > 0.3) this.add(p.x, p.y, pal.glow, p.a * p.vis * pal.bio * (0.4 + glowBoost));
      else this.blend(p.x, p.y, pal.speck, p.a * p.vis * 0.7);
    }
    // fish: warm accents that brighten when it's loud
    for (const p of this.fish) {
      if (p.vis < 0.03) continue;
      const base = pal.fish[p.col], head = pal.fish[2];
      const lift = Math.min(1, 0.1 + glowBoost * 0.9) * 0.45;  // louder → brighter
      const lit = (c: RGB): RGB => [c[0] + (255 - c[0]) * lift, c[1] + (255 - c[1]) * lift, c[2] + (255 - c[2]) * lift];
      const dark: RGB = [base[0] * 0.75, base[1] * 0.75, base[2] * 0.75];
      this.fishShape(p, 0, 0, [lit(head), lit(base), base, dark], p.vis);
      if (pal.bio > 0.3) this.add(p.x, p.y, pal.glow, 0.25 * pal.bio * p.vis * (0.3 + glowBoost));
    }
    // jellyfish: translucent bells that pulse with the pads and glow with the music
    for (const j of this.jellies) {
      if (j.vis < 0.03) continue;
      const contract = 0.6 * f.breath + 0.5 * j.kick;
      const r = j.r * (1 - 0.2 * Math.min(1, contract));
      const glow = Math.min(1.6, 0.3 + f.level * 1.5 + j.flash);
      const R = Math.ceil(r);
      // trailing tentacles, opposite to where it's heading
      const back = Math.atan2(-j.vy, -j.vx) || j.ang + Math.PI;
      for (let t = 0; t < 4; t++) {
        const a = back + (t - 1.5) * 0.32;
        for (let s = 1; s <= 7; s++) {
          const wob = Math.sin(f.t * 2.6 + s * 0.7 + t * 1.3) * 0.8;
          this.blend(j.x + Math.cos(a) * (r + s) - Math.sin(a) * wob, j.y + Math.sin(a) * (r + s) + Math.cos(a) * wob, pal.jelly, 0.32 * (1 - s / 8) * j.vis);
        }
      }
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const d2 = dx * dx + dy * dy;
          if (d2 > r * r) continue;
          const rim = d2 > (r - 1.2) * (r - 1.2);
          this.blend(j.x + dx, j.y + dy, pal.jelly, (rim ? 0.7 : 0.28 + 0.15 * glow) * j.vis);
          if (pal.bio > 0.2) this.add(j.x + dx, j.y + dy, pal.glow, 0.12 * glow * pal.bio * j.vis);
        }
      }
      this.blend(j.x, j.y, pal.foam, 0.35 * glow * j.vis);
      if (pal.bio > 0.2) {
        const H2 = R + 3;
        for (let dy = -H2; dy <= H2; dy++) for (let dx = -H2; dx <= H2; dx++) {
          const d2 = dx * dx + dy * dy;
          if (d2 > r * r && d2 <= H2 * H2 && BAYER[(((j.y + dy) & 3) << 2) | ((j.x + dx) & 3)] < 0.5) this.add(j.x + dx, j.y + dy, pal.glow, 0.08 * glow * pal.bio * j.vis);
        }
      }
    }
    // bubbles: they grow as they rise toward us, then pop
    for (const b of this.bubbles) {
      const k = b.life / b.max;
      if (k >= 1) { // pop
        for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) this.blend(b.x + dx, b.y + dy, pal.bubble, 0.5);
        continue;
      }
      const r = 0.4 + k * 1.8;
      if (r < 1) { this.blend(b.x, b.y, pal.bubble, 0.55); continue; }
      const n = Math.ceil(r * 6);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; this.blend(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, pal.bubble, 0.6); }
      this.blend(b.x - r * 0.4, b.y - r * 0.4, [255, 255, 255], 0.7);
    }
  }

  private surface(f: Frame): void {
    const pal = f.pal;
    // foam goes on top of everything under the surface
    const fc: RGB = [pal.foam[0] + (pal.glow[0] - pal.foam[0]) * pal.bio * 0.5, pal.foam[1] + (pal.glow[1] - pal.foam[1]) * pal.bio * 0.5, pal.foam[2] + (pal.glow[2] - pal.foam[2]) * pal.bio * 0.5];
    const foam = pack(fc);
    for (let i = 0; i < this.foamN; i++) this.px[this.foamAt[i]] = foam;
    // rain rings
    for (const g of this.rings) {
      const k = g.life / g.max, r = 0.5 + k * 3.5, n = Math.max(4, Math.ceil(r * 6));
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; this.blend(g.x + Math.cos(a) * r, g.y + Math.sin(a) * r, pal.foam, 0.55 * (1 - k)); }
    }
    // sparkles: flickering points of light
    for (const s of this.sparks) {
      const k = s.life / s.max;
      const a = Math.sin(k * Math.PI) * s.b * (0.7 + 0.3 * Math.sin(s.life * 40 + s.x));
      this.add(s.x, s.y, pal.glow, a);
      if (a > 0.6) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) this.add(s.x + dx, s.y + dy, pal.glow, (a - 0.6) * 0.8);
    }
  }
}
