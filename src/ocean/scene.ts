// scene.ts — the ocean, seen from above, drawn pixel by pixel at low
// resolution (about 240 × 135) and scaled up with crisp pixels.
//
// Each frame:
//   1. the water: for every pixel, the waves bend the light (we look at the
//      sand slightly off to one side — refraction), add moving caustic lines,
//      and pick one of 9 palette colours with ordered dithering
//   2. the sea floor: shells, starfish, seagrass, coral, seaweed, kelp, crabs,
//      the Shells layer's shells and giant clam (creatures.ts), and the
//      shadows of whatever swims above
//   3. the water's life: turtles, three schools of fish, jellyfish (a
//      turtle that meets one eats it, bite by bite), bubbles
//   4. the surface: foam lines, rings from rain and bowls, sparkles
//   (a crack in the sand streams bubbles with the Bubbles layer; each pops
//   on its note with a little ring on the water)
//   (the octopus, octopus.ts, lives under a rock on the sand and now and
//   then swims to another; its ink clouds the water; at night your finger
//   leaves a trail of plankton glowing and twinkling a while behind it)
//
// WHAT HAPPENS comes from the sound: the conductor (audio.ts) decides that a
// wave breaks, a school turns, the coral lets go a stream of bubbles, a whale
// sings, lightning strikes; it schedules the sound and queues an event, and
// the picture acts each one out when its moment comes. So what you see and
// what you hear are one thing.
//
// Everything has a position and a velocity and is pushed by gentle forces
// (the current, the school, a scare), so it drifts and eases, never snaps.

import { smooth } from './tide';
import { pack, type Palette, type RGB } from './palettes';
import { POKE, type Mix, type OceanEvent } from './life';
import { Caustics } from './caustics';
import { BAYER, fbm, hash, rng } from '../shared/noise';
import { Life, swayOf, TURTLE_BITE, TURTLE_MOUTH, type Food, type LifeFrame, type Rock, type Scare, type Surface, type Turtle } from './creatures';
import { Octopus } from './octopus';
import { Eel, EEL_REACH } from './eel';
import { Rays, type Threat } from './ray';

export interface Frame {
  t: number;          // scene time, seconds
  dt: number;         // since the last frame
  I: number;          // intensity 0–1 (already smoothed)
  amt: Mix;           // how much of each layer is present, 0–1 (smoothed)
  mixWaves: number;   // the Waves slider, 0–1
  phase: number;      // the waves' phase
  swell: number;      // 0–1: how big the waves are right now
  breath: number;     // 0–1: the pads' breathing (jellyfish pulse with it)
  level: number;      // 0–1: how loud it is
  waveSpeed: number;  // 0–1
  current: number;    // 0–1: how strong the current is (it rises with the chords: the Current layer)
  pal: Palette;
  events: OceanEvent[];  // what the sound just did
  ambient: boolean;      // no sound yet: the picture makes its own small events
}

/** Three wave trains crossing at different angles; shorter ones move faster. */
const WAVES = [
  { len: 0.31, dir: 0.35, mul: 1, off: 0, w: 0.55 },
  { len: 0.17, dir: 0.95, mul: 1.37, off: 2, w: 0.3 },
  { len: 0.095, dir: -0.25, mul: 2.1, off: 4, w: 0.15 },
];

/** Line-width steps in the caustics' brightness table: 0.9 texels × 1.1^j. */
const CW = 32;

/**
 * A jellyfish. A turtle may be eating it: `bites` are the chunks gone from its
 * bell (x, y pairs: centres of circles of radius BITE_R, measured in its radius,
 * so they shrink with it as it pulses); `left` is how much of the bell is
 * left; `held` that a turtle has hold of it (it stops drifting off).
 */
interface Jelly { x: number; y: number; vx: number; vy: number; r: number; ang: number; vis: number; kick: number; flash: number; bites: number[]; left: number; held: number }
/** A shred of jellyfish, torn off by a turtle: it drifts and fades. */
interface Crumb { x: number; y: number; vx: number; vy: number; life: number; max: number }
/** A bubble rising toward us. One from the vent has a number (its pop comes with the sound's 'bloop' of the same number), a size and how long it rises. */
interface Bubble { x: number; y: number; vx: number; vy: number; life: number; max: number; id?: number; size?: number; rise?: number }
/**
 * The crack in the sand the Bubbles layer streams from (u, v: where, 0–1 on
 * the screen): `cells` are its pixels from its middle, each with how deep
 * the crack is there (2: its dark heart, 1: its edge), `rim` the sand
 * heaped up along it, lit on one side (1) and shaded on the other (−1;
 * ±0.5 a little further out), and a few pebbles by it.
 */
interface Vent { u: number; v: number; ang: number; len: number; x: number; y: number; vis: number; cells: [number, number, number][]; rim: [number, number, number][]; pebbles: [number, number][] }
interface Spark { x: number; y: number; life: number; max: number; b: number }
interface Speck { x: number; y: number; vx: number; vy: number; a: number; vis: number }
/** A ring on the water: a raindrop, a touch, a singing bowl. */
interface Ring { x: number; y: number; life: number; max: number; r: number; a: number; glow: boolean }
/** Where you stirred the water: it moves along with your finger for a moment. */
interface Stir { x: number; y: number; vx: number; vy: number; s: number }
/** A fleck of foam (or, at night, light) left in your finger's wake. */
interface Wake { x: number; y: number; vx: number; vy: number; life: number; max: number; a: number; glow: boolean }
/** A speck of plankton your finger lit up (at night): it drifts, twinkles and slowly goes dark. */
interface Glim { x: number; y: number; vx: number; vy: number; life: number; max: number; ph: number }
/** A flake of food you dropped: it floats, drifts, soaks and sinks (fades). */
interface Flake extends Food { vx: number; vy: number; life: number; max: number; ph: number }
/** How much of the waves (after Intensity) brings the manta ray: a little above the Reef's. */
const RAY_WAVES = 0.45;
interface Giant {
  kind: 'ray' | 'whale'; x0: number; y0: number; x1: number; y1: number; t0: number; dur: number; size: number; vis: number;
  /** Mantas come in a group: each one's place behind (a) and beside (b) the
   *  first, in its sizes, its own size (s) and when its wings beat (ph). */
  pod: { a: number; b: number; s: number; ph: number }[];
}

const JELLY = 8;
/** A bite out of a jellyfish: a circle of this radius (in the jellyfish's radius). */
const BITE_R = 0.7;
/** How far ahead of its mouth a turtle notices a jellyfish (pixels, past the bell's edge). */
const SEEK = 22;
/** How near (in the bell's radius) a point is to the nearest bite's centre: Infinity if none. */
const nibbled = (j: Jelly, u: number, v: number): number => {
  let m = Infinity;
  for (let k = 0; k < j.bites.length; k += 2) m = Math.min(m, Math.hypot(u - j.bites[k], v - j.bites[k + 1]));
  return m;
};
const mix3 = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/**
 * The floor layer: what lies on the sand (shells, starfish, plants, coral,
 * rocks, crabs), drawn afresh each frame with see-through pixels: straight
 * colour, its opacity in the top byte (0: nothing there). The water pass
 * shows it as it shows the sand: bent by the waves, dimmer and bluer where
 * the water is deeper, and lit by the net of sunlight.
 */
class FloorLayer implements Surface {
  W = 0;
  H = 0;
  U = 240;
  px = new Uint32Array(0);
  constructor(private under: { depthAt(x: number, y: number): number }) {}
  size(W: number, H: number, U: number): void { this.W = W; this.H = H; this.U = U; this.px = new Uint32Array(W * H); }
  clear(): void { this.px.fill(0); }
  depthAt(x: number, y: number): number { return this.under.depthAt(x, y); }
  blend(x: number, y: number, c: RGB, a: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H || !(a > 0)) return;
    const i = y * this.W + x;
    if (a >= 1) { this.px[i] = (0xff000000 | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0; return; }
    const d = this.px[i], da = d >>> 24;
    if (da === 0) { this.px[i] = (((a * 255 + 0.5) << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0; return; }
    // over what's there: the opacities add up, the colours weighted by them
    const A = a * 255, na = A + da * (1 - a), wc = A / na, wd = 1 - wc;
    const r = d & 255, g = (d >> 8) & 255, b = (d >> 16) & 255;
    this.px[i] = (((na + 0.5) << 24) | ((c[2] * wc + b * wd) << 16) | ((c[1] * wc + g * wd) << 8) | (c[0] * wc + r * wd)) >>> 0;
  }
  add(x: number, y: number, c: RGB, a: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H || !(a > 0)) return;
    const i = y * this.W + x, d = this.px[i];
    if (d >>> 24 === 0) return; // a glow only on something
    const r = Math.min(255, (d & 255) + c[0] * a), g = Math.min(255, ((d >> 8) & 255) + c[1] * a), b = Math.min(255, ((d >> 16) & 255) + c[2] * a);
    this.px[i] = ((d & 0xff000000) | (b << 16) | (g << 8) | r) >>> 0;
  }
  /** A shadow: on something, it darkens it; on bare sand, it's a see-through black. */
  darken(x: number, y: number, k: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = y * this.W + x, d = this.px[i], da = d >>> 24;
    // black over what's there at opacity 1 − k: what was there keeps k of its share
    const na = (1 - k) * 255 + da * k, m = na > 0 ? (da * k) / na : 0;
    this.px[i] = (((na + 0.5) << 24) | ((((d >> 16) & 255) * m) << 16) | ((((d >> 8) & 255) * m) << 8) | ((d & 255) * m)) >>> 0;
  }
}

export class Scene implements Surface {
  W = 0;
  H = 0;
  /** The scene's size unit: about 240 at 240 × 135, the same for any shape of window. */
  U = 240;
  img!: ImageData;
  private px!: Uint32Array;
  private floor = new FloorLayer(this);
  private sand!: Float32Array;     // 0–1 brightness of the seabed
  private depth!: Float32Array;    // 0 shallow … 1 deep
  private sw = 0;                  // how high the swell lifts the waves (last frame)
  private foamAt!: Int32Array;     // pixels with foam this frame
  private foamA!: Uint8Array;      // and how thick it is there (0–255)
  private foamN = 0;
  private colS: Float32Array[] = [];
  private colC: Float32Array[] = [];
  private rowS: Float32Array[] = [];
  private rowC: Float32Array[] = [];
  private k: { kx: number; ky: number; gx: number; gy: number }[] = [];
  private caus = new Caustics(rng(3));            // the net of light on the sand (it works itself out as it goes)
  private causLUT = new Float32Array(CW * 256);    // how bright a line is at a distance from it, for each line width
  private causMix = new Uint8Array(128 * 128);     // this frame's net (between two steps of its change)
  private causBase = 2.3;                          // the lines' half-width in texels (wider with big pixels)
  private blot = new Float32Array(128 * 128);  // soft tileable noise (breaks the foam up)
  private lace = new Uint8Array(128 * 128);    // the foam's lace: how far from a thread (0–63), and which pixels are left out
  private cu!: Int32Array;   // caustic texel per column / row (same look at every pixel size)
  private cv!: Int32Array;
  private cu2!: Int32Array;  // the second, larger net
  private cv2!: Int32Array;
  readonly life: Life;
  readonly octo = new Octopus();
  readonly eel = new Eel();
  /** The eel snapped, at x (for its sound). */
  onEelSnap?: (x: number) => void;
  readonly rays = new Rays();
  /** A stingray lifted off the sand (`lift`) or settled, at x (for its sound). */
  onRay?: (x: number, lift: boolean, vel: number) => void;
  private glims: Glim[] = [];
  private jellies: Jelly[] = [];
  private crumbs: Crumb[] = [];
  private bubbles: Bubble[] = [];
  private sparks: Spark[] = [];
  private specks: Speck[] = [];
  private rings: Ring[] = [];
  private scares: Scare[] = [];
  private stirs: Stir[] = [];
  private wakes: Wake[] = [];
  private flakes: Flake[] = [];
  private now = 0; // scene time, as of the last update
  private lastStir: { x: number; y: number; t: number; ring: number } | null = null;
  private rocks: Rock[] = [];
  private giant: Giant | null = null;
  private vent: Vent | null = null;
  private nextRay = -1;   // when the next ray may come (first set on the first update)
  private prevBreath = 0;
  private night = false;  // (as of the last update: rings glow at night)
  private rand = rng(7);
  // what the sound set going
  private flowX = 0;            // the current, px/s
  private flowY = 0;
  private gust = { x: 0, y: 0, tx: 0, ty: 0 };
  private foamBoost = 0;        // a wave just broke
  private bolts: { t0: number; v: number }[] = [];
  private flash = 0;            // lightning, 0–1+
  /** Reduced motion: softer lightning. */
  calm = false;
  private still = false;        // the light on the sand holds still (while a preview settles)

  constructor() {
    this.makeBlot();
    this.makeCausLUT();
    this.life = new Life(rng(23));
    this.layout();
  }

  // ---------- setting up ----------

  /** How bright a caustic line is at a distance from it (1/16 texels), for each line width. */
  private makeCausLUT(): void {
    for (let j = 0; j < CW; j++) {
      const w = 0.9 * Math.pow(1.1, j);
      for (let q = 0; q < 256; q++) this.causLUT[(j << 8) | q] = Math.pow(Math.max(0, 1 - q / 16 / w), 1.8);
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
    // the lace: thin winding threads along the contours of a finer copy of
    // the blot; per pixel, the distance to a thread (in 1/500ths) and whether
    // it's a dot left out of a thin thread (64) or always left out (128)
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const d = Math.min(63, Math.round(Math.abs(this.blot[((y * 3) & 127) << 7 | ((x * 3) & 127)] - 0.5) * 500));
        const dot = ((x * 73856093) ^ (y * 19349663)) & 7;
        this.lace[y * 128 + x] = d | (dot === 0 ? 128 : dot <= 2 ? 64 : 0);
      }
    }
  }

  /** Where the rocks are, and where everything that can live here will grow (in 0–1 units). */
  private layout(): void {
    const r = rng(11);
    this.rocks = Array.from({ length: 4 }, () => ({ u: 0.1 + r() * 0.8, v: 0.12 + r() * 0.76, r: 0.016 + r() * 0.024 }));
    // more rocks on the open sand (after the four the reef grows round): some
    // alone, and a few small clusters of pebbles; none on top of another
    const r2 = rng(12), clear = (u: number, v: number, rr: number) => this.rocks.every(k => Math.hypot(k.u - u, (k.v - v) * 0.6) > (k.r + rr) * 1.6 + 0.05);
    for (let n = 0, tries = 0; n < 5 && tries < 200; tries++) {
      const u = 0.05 + r2() * 0.9, v = 0.08 + r2() * 0.84, rr = 0.011 + r2() * 0.014;
      if (clear(u, v, rr)) { this.rocks.push({ u, v, r: rr }); n++; }
    }
    for (let n = 0, tries = 0; n < 3 && tries < 200; tries++) {
      const u = 0.08 + r2() * 0.84, v = 0.1 + r2() * 0.8;
      if (!clear(u, v, 0.03)) continue;
      const k = 2 + Math.floor(r2() * 2);
      for (let i = 0; i < k; i++) {
        const a = r2() * 6.283, d = 0.012 + r2() * 0.01;
        this.rocks.push({ u: u + Math.cos(a) * d, v: v + Math.sin(a) * d * 1.6, r: 0.006 + r2() * 0.005 });
      }
      n++;
    }
    // and two big ones: toward the top left, and low down right of the middle
    // (moved a little if another rock is in the way)
    const r3 = rng(15);
    for (const [u0, v0, rr] of [[0.13, 0.22, 0.058], [0.64, 0.8, 0.066]]) {
      for (let tries = 0; tries < 60; tries++) {
        const u = u0 + (r3() - 0.5) * 0.06 * Math.min(1, tries / 5), v = v0 + (r3() - 0.5) * 0.08 * Math.min(1, tries / 5);
        if (tries < 59 && !this.rocks.every(k => Math.hypot(k.u - u, (k.v - v) * 0.6) > (k.r + rr) * 1.25)) continue;
        this.rocks.push({ u, v, r: rr });
        break;
      }
    }
    this.life.layout(this.rocks);
    this.octo.layout(this.rocks);
    // the eel lives in the big rock the octopus doesn't start under
    const big = this.rocks.filter(k => k.r >= 0.05).sort((p, q) => p.r - q.r);
    this.eel.layout(big[0] ?? null);
    this.eel.onSnap = (x, y) => { this.scares.push({ x, y, s: 0.9 }); this.onEelSnap?.(x); };
    this.layoutVent();
    this.rays.layout(this.openSand());
    this.rays.onSound = (x, lift, vel) => this.onRay?.(x, lift, vel);
    this.jellies = Array.from({ length: JELLY }, () => ({ x: r(), y: r(), vx: 0, vy: 0, r: 3.5 + r() * 2.5, ang: r() * 6.28, vis: 0, kick: 0, flash: 0, bites: [], left: 1, held: 0 }));
    this.specks = Array.from({ length: 70 }, () => ({ x: r(), y: r(), vx: 0, vy: 0, a: 0.3 + r() * 0.4, vis: 0 }));
  }

  /**
   * Where the bubble vent is: a crack out on the open sand, toward the middle
   * of the screen (clear of the side panel), away from the rocks, the reef,
   * the kelp and the Shells layer's clam and shells. Its own random numbers,
   * so the rest of the sea is as it was.
   */
  private layoutVent(): void {
    const r = rng(14);
    const things = this.sandThings();
    let best = { u: 0.4, v: 0.5 }, bestD = -1;
    for (let k = 0; k < 80; k++) {
      const u = 0.22 + r() * 0.4, v = 0.3 + r() * 0.4;
      const d = Math.min(...things.map(t => Math.hypot(u - t.u, (v - t.v) * 0.56) - t.m));
      if (d > bestD) { bestD = d; best = { u, v }; }
      if (d > 0) break; // (else the clearest spot tried)
    }
    // the crack: a jagged line, widest in its middle; the sand heaped along it
    const ang = r() * Math.PI, len = 13 + r() * 4;
    const cells = new Map<string, [number, number, number]>();
    for (let s = -len / 2; s <= len / 2; s += 0.5) {
      const off = (Math.sin(s * 0.9 + 1.3) + Math.sin(s * 2.3)) * 0.55;
      const cx = Math.cos(ang) * s - Math.sin(ang) * off, cy = Math.sin(ang) * s + Math.cos(ang) * off;
      const wide = Math.abs(s) < len * 0.32;
      for (const [dx, dy] of wide ? [[0, 0], [0.6, 0.6], [-0.6, 0.6], [0.6, -0.6]] : [[0, 0]]) {
        const x = Math.round(cx + dx), y = Math.round(cy + dy), key = x + ',' + y;
        const deep = wide && dx === 0 ? 2 : 1;
        const was = cells.get(key);
        if (!was || was[2] < deep) cells.set(key, [x, y, deep]);
      }
    }
    const rim = new Map<string, [number, number, number]>();
    for (const ring of [1, 2]) {
      for (const [x, y] of [...(ring === 1 ? cells : rim).values()]) {
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1]]) {
          const key = x + dx + ',' + (y + dy);
          if (cells.has(key) || rim.has(key)) continue;
          rim.set(key, [x + dx, y + dy, (dx + dy < 0 ? 1 : -1) / ring]); // (lit from the top left)
        }
      }
    }
    // a few pebbles by it, near its ends
    const pebbles: [number, number][] = [];
    for (let i = 0; i < 4; i++) {
      const s = (i % 2 ? 1 : -1) * len * (0.45 + r() * 0.2), o = (r() < 0.5 ? -1 : 1) * (3 + r() * 2);
      pebbles.push([Math.round(Math.cos(ang) * s - Math.sin(ang) * o), Math.round(Math.sin(ang) * s + Math.cos(ang) * o)]);
    }
    this.vent = { ...best, ang, len, x: 0, y: 0, vis: 0, cells: [...cells.values()], rim: [...rim.values()], pebbles };
  }

  /** What lies on the sand, and how much room each wants (in screen widths: a height is about 0.56 of one). */
  private sandThings(): { u: number; v: number; m: number }[] {
    const lf = this.life;
    return [
      ...this.rocks.map((k, i) => ({ u: k.u, v: k.v, m: k.r * (i < 4 ? 2.6 : 1.6) + 0.05 })),
      ...lf.coral.map(c => ({ u: c.u + c.ox, v: c.v + c.oy / 0.56, m: 0.05 })),
      ...lf.plants.filter(p => p.kind === 'kelp').map(p => ({ u: p.u, v: p.v, m: 0.06 })),
      ...lf.shells.map(s => ({ u: s.u, v: s.v, m: 0.04 })),
      ...(lf.clam ? [{ u: lf.clam.u, v: lf.clam.v, m: 0.07 }] : []),
    ];
  }

  /**
   * Patches of open sand for the stingrays to bury themselves in: clear of
   * everything on the sand (the vent too) and of each other. Their own random
   * numbers, so the rest of the sea is as it was.
   */
  private openSand(): { u: number; v: number }[] {
    const r = rng(16), vt = this.vent;
    const things = [...this.sandThings(), ...(vt ? [{ u: vt.u, v: vt.v, m: 0.06 }] : [])];
    const out: { u: number; v: number }[] = [];
    for (let k = 0; k < 400 && out.length < 14; k++) {
      const u = 0.08 + r() * 0.84, v = 0.14 + r() * 0.72;
      if (things.every(t => Math.hypot(u - t.u, (v - t.v) * 0.56) - t.m > 0.035) && out.every(p => Math.hypot(u - p.u, (v - p.v) * 0.56) > 0.09)) out.push({ u, v });
    }
    return out;
  }

  /** New size (the window changed): rebuild the seabed, keep the creatures where they were. */
  resize(W: number, H: number): void {
    const sx = this.W ? W / this.W : W, sy = this.H ? H / this.H : H;
    for (const o of [...this.jellies, ...this.specks]) { o.x *= sx; o.y *= sy; }
    for (const o of [...this.bubbles, ...this.sparks, ...this.rings, ...this.scares, ...this.stirs, ...this.wakes, ...this.flakes, ...this.glims, ...this.crumbs]) { o.x *= sx; o.y *= sy; }
    if (this.lastStir) { this.lastStir.x *= sx; this.lastStir.y *= sy; }
    if (this.W) this.rays.resize(sx, sy);
    if (this.giant) { const g = this.giant; g.x0 *= sx; g.x1 *= sx; g.y0 *= sy; g.y1 *= sy; g.size *= Math.sqrt(sx * sy); }
    const first = !this.W;
    this.W = W;
    this.H = H;
    const U = (this.U = (Math.sqrt(W * H) * 4) / 3);
    this.img = new ImageData(W, H);
    this.px = new Uint32Array(this.img.data.buffer);
    this.sand = new Float32Array(W * H);
    this.depth = new Float32Array(W * H);
    this.foamAt = new Int32Array(W * H);
    this.foamA = new Uint8Array(W * H);
    // caustic texels per pixel; the lines are a pixel or two wide (at Medium),
    // and with big pixels a little wider in texels so none slip between them
    const cs = 240 / U;
    this.causBase = 1.9 * Math.max(1, cs);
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
    if (this.vent) { this.vent.x = Math.round(this.vent.u * W); this.vent.y = Math.round(this.vent.v * H); }
    this.floor.size(W, H, U);
    this.life.resize(this, first ? 1 : sx, first ? 1 : sy); // after the seabed: things on it are sized for its depth
  }

  /** The sand: soft noise, ripples, grains; and how deep it is (shallower over the rocks). */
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
          const dist = Math.hypot(dx, dy) / r.r;
          if (dist < 2) d -= 0.12 * (2 - dist) / 2; // rocks are shallow
        }
        this.sand[y * W + x] = s;
        this.depth[y * W + x] = Math.min(1, Math.max(0, d));
      }
    }
    // the sand under and around the reef is a little darker (shaded and grown
    // over), so the reef stands out against it in daylight
    const near = new Float32Array(W * H);
    for (const sp of this.life.reefAt(W, H)) {
      const R = sp.r;
      for (let y = Math.max(0, Math.floor(sp.y - R)); y <= Math.min(H - 1, sp.y + R); y++) {
        for (let x = Math.max(0, Math.floor(sp.x - R)); x <= Math.min(W - 1, sp.x + R); x++) {
          const q = ((x - sp.x) ** 2 + (y - sp.y) ** 2) / (R * R);
          if (q < 1 && 1 - q > near[y * W + x]) near[y * W + x] = 1 - q;
        }
      }
    }
    for (let i = 0; i < W * H; i++) this.sand[i] *= 1 - 0.1 * near[i] * (2 - near[i]);
  }

  /** The waves' height at a pixel as last drawn (for sparkles on the crests). */
  private crestAt(x: number, y: number): number {
    let h = 0;
    for (let n = 0; n < 3; n++) h += WAVES[n].w * (this.colS[n][x] * this.rowC[n][y] + this.colC[n][x] * this.rowS[n][y]);
    return h * this.sw;
  }

  /** How deep the water is at a pixel (0 shallow … 1 deep). */
  depthAt(x: number, y: number): number {
    const xi = Math.max(0, Math.min(this.W - 1, Math.floor(x))), yi = Math.max(0, Math.min(this.H - 1, Math.floor(y)));
    return this.depth[yi * this.W + xi];
  }

  // ---------- moving ----------

  /** Storminess: the top of the intensity, as far as the waves are up. */
  private storm(f: Frame): number { return smooth(0.8, 1, f.I) * f.mixWaves; }

  /**
   * For a preview: let everything grow and swim in for a while. The light on
   * the sand holds still meanwhile; working it out is most of the cost.
   */
  settle(f: Frame, seconds: number): void {
    this.still = true;
    for (let t = 0; t < seconds; t += 0.1) this.update({ ...f, t: f.t + t, dt: 0.1 });
    this.still = false;
  }

  update(f: Frame): void {
    const { W, H } = this;
    const dt = Math.min(0.1, f.dt);
    const I = f.I, a = f.amt;
    const storm = this.storm(f);
    this.night = f.pal.bio > 0.5;
    const area = (W * H) / 32400;
    const r = this.rand;
    const ease = (v: number, to: number, tc: number) => v + (to - v) * (1 - Math.exp(-dt / tc));
    // the current slowly turns; stronger as intensity rises
    const ca = f.t * 0.03 + Math.sin(f.t * 0.05) * 1.2;
    const cs = (2 + 7 * I + 8 * storm) * (0.15 + 1.7 * f.current);
    this.flowX = Math.cos(ca) * cs;
    this.flowY = Math.sin(ca) * cs;
    // the light on the sand churns faster with faster, bigger, stormier waves
    const wv = 0.25 + 0.75 * f.mixWaves;
    if (!this.still) this.caus.step(dt * (0.6 + 1.0 * f.waveSpeed) * (0.75 + 0.45 * I + 0.3 * storm) * (0.4 + 0.6 * wv) * (0.85 + 0.3 * f.swell));

    for (const e of f.events) this.react(e, f);

    // before the sound starts, the coral breathes out a bubble now and then by itself
    if (f.ambient && r() < (a.coral * 1.2 + a.plants * 0.25) * area * dt) {
      const at = this.life.coralSpot(Math.floor(r() * 16)) ?? this.life.plantSpot();
      if (at) this.bubble(at.x, at.y);
    }

    // a gust leans everything over, then lets go
    const g = this.gust;
    g.tx *= Math.exp(-dt / 1.8);
    g.ty *= Math.exp(-dt / 1.8);
    g.x = ease(g.x, g.tx, 0.35);
    g.y = ease(g.y, g.ty, 0.35);
    this.foamBoost *= Math.exp(-dt / 1.2);
    // lightning: a soft swell of light that fades, never a sharp flash
    // (someone may be asleep); calmer still with reduced motion
    this.flash = 0;
    for (const b of this.bolts) {
      const a = f.t - b.t0;
      if (a >= 0) this.flash += b.v * (1 - Math.exp(-a / 0.18)) * Math.exp(-a / 1.2);
    }
    if (this.calm) this.flash *= 0.5;
    this.bolts = this.bolts.filter(b => f.t < b.t0 + 6);

    for (const s of this.scares) s.s *= Math.exp(-dt * 1.6);
    this.scares = this.scares.filter(s => s.s > 0.04);
    // where you stirred, the water carries things along with your finger for a moment
    for (const s of this.stirs) s.s *= Math.exp(-dt * 2.5);
    this.stirs = this.stirs.filter(s => s.s > 0.03);
    const carry = (o: { x: number; y: number; vx: number; vy: number }, k: number) => {
      for (const s of this.stirs) {
        const dx = o.x - s.x, dy = o.y - s.y, d2 = dx * dx + dy * dy;
        if (d2 >= 1600) continue;
        const w = Math.min(1, s.s * (1 - Math.sqrt(d2) / 40) * k * dt);
        o.vx += (s.vx - o.vx) * w;
        o.vy += (s.vy - o.vy) * w;
      }
    };

    // specks: drifting bits in the water (none in a still sea)
    const nSpecks = Math.min(this.specks.length, Math.round(62 * I * (0.4 + 0.6 * f.mixWaves) * Math.min(1.4, area)));
    this.specks.forEach((p, i) => {
      p.vis = ease(p.vis, i < nSpecks ? 1 : 0, 2);
      p.vx = ease(p.vx, this.flowX * 0.6 + g.x * 14 + Math.sin(f.t * 0.3 + i) * 1.5, 1.5);
      p.vy = ease(p.vy, this.flowY * 0.6 + g.y * 14 + Math.cos(f.t * 0.27 + i * 1.7) * 1.5, 1.5);
      carry(p, 8);
      p.x = (p.x + p.vx * dt + W) % W;
      p.y = (p.y + p.vy * dt + H) % H;
    });

    // coral, plants, fish, turtles, crabs
    // food: flakes drift with the water, then soak and sink
    for (const k of this.flakes) {
      k.life += dt;
      k.vx = ease(k.vx, this.flowX * 0.5 + g.x * 8, 1.2);
      k.vy = ease(k.vy, this.flowY * 0.5 + g.y * 8, 1.2);
      carry(k, 8);
      k.x += k.vx * dt; k.y += k.vy * dt;
    }
    for (const k of this.flakes) if (k.life >= k.max) k.gone = true;
    this.life.update(this.lifeFrame(f), this, this.scares, this.flakes);
    this.octo.update(dt, a.octopus, W, H, this.flowX, this.flowY, this.life.turtles.filter(t => (t.up ?? 0) < 0.5)); // (one up for air is no bother)
    // the eel: it breathes with the music, and snaps at a fish that strays in front of it
    this.eel.update(dt, a.eel, W, H, f.breath, this.flowX, this.flowY);
    this.octo.keepOff(this.eel.vis > 0.3 ? this.eel.home : null);
    const ee = this.eel.state;
    if (ee.out > 0.45 && !ee.snapping) {
      const ca = Math.cos(this.eel.ha), sa = Math.sin(this.eel.ha);
      search: for (const sc of this.life.schools) for (const p of sc.fish) {
        if (p.out) continue;
        const dx = p.x - this.eel.hx, dy = p.y - this.eel.hy, d = Math.hypot(dx, dy);
        if (d < EEL_REACH && dx * ca + dy * sa > 0.3 * d && this.eel.snapAt(p.x, p.y)) break search;
      }
    }
    const os = this.octo.state;
    // the stingrays: a turtle coming near, your touch, or the octopus swimming by, and they lift off the sand
    const threats: Threat[] = [
      ...this.life.turtles.filter(t => (t.up ?? 0) < 0.5).map(t => ({ x: t.x, y: t.y, r: 20 })),
      ...this.scares.filter(q => q.s > 0.25).map(q => ({ x: q.x, y: q.y, r: 14 + 18 * Math.min(1, q.s) })),
      ...(os.vis > 0.5 && os.swim ? [{ x: os.x, y: os.y, r: 22 }] : []),
    ];
    this.rays.update(dt, a.ray, W, H, threats, this.flowX, this.flowY);
    // a pufferfish puffs up at the octopus coming too close (out on the sand, or swimming by), and it goes back to hide
    if (os.vis > 0.5 && (os.swim || os.out > 0.3)) {
      for (const p of this.life.puffers) {
        if (p.out || p.calm > 0 || p.hold > 0 || Math.hypot(p.x - os.x, p.y - os.y) > 14 + 3 * p.puff) continue;
        this.life.startle(p);
        this.octo.shy(p.x, p.y);
      }
    }
    // the plankton your finger lit: carried along a moment, then drifting with the current
    for (const p of this.glims) {
      p.life += dt;
      p.vx = ease(p.vx, this.flowX * 0.4, 1.5);
      p.vy = ease(p.vy, this.flowY * 0.4, 1.5);
      carry(p, 4);
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    this.glims = this.glims.filter(p => p.life < p.max);
    for (const k of this.flakes) if (k.eaten) this.rings.push({ x: k.x, y: k.y, life: 0, max: 0.6, r: 2.5, a: 0.3, glow: f.pal.bio > 0.5 });
    this.flakes = this.flakes.filter(k => !k.gone);

    // jellyfish: as many as the layer asks; they drift, and push off when they contract (with the pads)
    const nJ = a.jelly > 0.03 ? Math.ceil(a.jelly * JELLY) : 0;
    const dBreath = (f.breath - this.prevBreath) / Math.max(dt, 1e-3);
    this.prevBreath = f.breath;
    this.jellies.forEach((j, i) => {
      j.vis = ease(j.vis, i < nJ ? 1 : 0, 2.5);
      j.kick *= Math.exp(-dt * 1.4);
      j.flash *= Math.exp(-dt * 2);
      j.ang += Math.sin(f.t * 0.2 + j.r) * 0.25 * dt;
      const thrust = Math.max(0, dBreath) * 5 + j.kick * 6;
      j.vx += (Math.cos(j.ang) * thrust + this.flowX * 0.25 + g.x * 4 - j.vx * 0.6) * dt;
      j.vy += (Math.sin(j.ang) * thrust + this.flowY * 0.25 + g.y * 4 - j.vy * 0.6) * dt;
      if (j.held > 0) { // a turtle has hold of it: it goes where the turtle takes it (feed, below)
        j.held = Math.max(0, j.held - dt / 0.3);
        if (j.held > 0.5) return;
      }
      carry(j, 1.5);
      j.x += j.vx * dt; j.y += j.vy * dt;
      const m = j.r + 12;
      if (j.x < -m) j.x += W + 2 * m; else if (j.x > W + m) j.x -= W + 2 * m;
      if (j.y < -m) j.y += H + 2 * m; else if (j.y > H + m) j.y -= H + 2 * m;
    });
    this.feed(dt);
    for (const c of this.crumbs) {
      c.life += dt;
      c.vx = ease(c.vx, this.flowX * 0.3, 0.8);
      c.vy = ease(c.vy, this.flowY * 0.3, 0.8);
      c.x += c.vx * dt; c.y += c.vy * dt;
    }
    this.crumbs = this.crumbs.filter(c => c.life < c.max);

    // the vent opens with the Bubbles layer (and closes again without it)
    if (this.vent) this.vent.vis = ease(this.vent.vis, smooth(0.005, 0.12, a.bubbles), 1.2);

    // bubbles rise toward us, drift with the current, and pop
    for (const b of this.bubbles) {
      b.life += dt;
      b.vx = ease(b.vx, this.flowX * 0.8 + g.x * 10 + Math.sin(b.life * 3 + b.max) * 2, 0.8);
      b.vy = ease(b.vy, this.flowY * 0.8 + g.y * 10 - 1, 0.8);
      carry(b, 8);
      b.x += b.vx * dt; b.y += b.vy * dt;
    }
    this.bubbles = this.bubbles.filter(b => b.life < b.max + 0.15).slice(-120);

    // sparkles: bioluminescence on the wave crests (storm, or night)
    const sRate = (storm * 45 + f.pal.bio * smooth(0.25, 0.6, I) * 14 * f.mixWaves) * area;
    let want = sRate * dt;
    while (want > 0) {
      if (r() < want) {
        for (let k = 0; k < 3; k++) {
          const x = Math.floor(r() * W), y = Math.floor(r() * H);
          if (this.crestAt(x, y) > 0.3) { this.sparks.push({ x, y, life: 0, max: 0.4 + r() * 0.9, b: 0.5 + r() * 0.5 + f.level }); break; }
        }
      }
      want -= 1;
    }
    for (const s of this.sparks) { s.life += dt; s.x += this.flowX * 0.3 * dt; s.y += this.flowY * 0.3 * dt; }
    this.sparks = this.sparks.filter(s => s.life < s.max).slice(-260);

    // rain rings on the surface
    let drops = Math.pow(a.rain, 1.5) * 40 * area * dt; // a few first drops, then a downpour
    while (drops > 0) {
      if (r() < drops) this.rings.push({ x: r() * W, y: r() * H, life: 0, max: 0.45 + r() * 0.3, r: 4, a: 0.55, glow: false });
      drops -= 1;
    }
    for (const ring of this.rings) ring.life += dt;
    this.rings = this.rings.filter(ring => ring.life < ring.max);
    for (const w of this.wakes) { w.life += dt; w.vx *= Math.exp(-dt * 2); w.vy *= Math.exp(-dt * 2); w.x += w.vx * dt; w.y += w.vy * dt; }
    this.wakes = this.wakes.filter(w => w.life < w.max).slice(-400);

    // With the waves turned up, a manta ray glides by now and then, at no set
    // time: every few minutes just above RAY_WAVES, more often as they rise.
    // Turned up from below, the first comes within a minute or so; turned
    // down, it fades into the deep. (The whales come with their songs.)
    // (the ray's times are truly random: different every visit)
    if (this.nextRay < 0) this.nextRay = f.t + 25 + Math.random() * 60;
    const rayOn = a.waves > RAY_WAVES, more = Math.min(1, Math.max(0, (a.waves - RAY_WAVES) / (1 - RAY_WAVES)));
    if (!this.giant && rayOn && f.t > this.nextRay) this.startGiant('ray', f.t);
    if (this.giant) {
      const on = this.giant.kind === 'ray' ? a.waves > RAY_WAVES * 0.6 : a.whale > 0.02;
      this.giant.vis = ease(this.giant.vis, on ? 1 : 0, 1.2);
    }
    this.now = f.t;
    if (this.giant && (f.t > this.giant.t0 + this.giant.dur || this.giant.vis < 0.02)) {
      this.giant = null;
      this.nextRay = f.t + (60 + Math.random() * 120) * (1.3 - 0.5 * more);
    }
    if (!rayOn && this.nextRay < f.t + 20) this.nextRay = f.t + 20 + Math.random() * 40;
  }

  private lifeFrame(f: Frame): LifeFrame {
    return {
      t: f.t, dt: f.dt, I: f.I, amt: f.amt, pal: f.pal, level: f.level,
      flowX: this.flowX, flowY: this.flowY, gustX: this.gust.x, gustY: this.gust.y,
      sway: swayOf(f.I, f.swell) * (0.4 + 0.6 * f.mixWaves), waveSpeed: f.waveSpeed,
    };
  }

  /** Act out one thing the sound did. */
  private react(e: OceanEvent, f: Frame): void {
    const { W, H } = this;
    const r = this.rand;
    const x = W * (0.5 + e.pan * 0.42);
    switch (e.type) {
      case 'wave': // more foam on the crests for a moment
        this.foamBoost = Math.max(this.foamBoost, e.vel);
        break;
      case 'chord': // the jellyfish push off together
        for (const j of this.jellies) j.kick = Math.max(j.kick, 0.8);
        break;
      case 'melody': { // the coral sings: a bubble rises from a coral head on each note
        const at = this.life.coralSpot(e.idx) ?? { x: this.rocks[e.idx % 4].u * W, y: this.rocks[e.idx % 4].v * H };
        this.bubble(at.x, at.y);
        if (e.vel > 0.8) this.bubble(at.x + (r() - 0.5) * 3, at.y + (r() - 0.5) * 3);
        break;
      }
      case 'chime': // the Shells layer
        if (e.idx === 1) { // a singing bowl: the giant clam opens and glows, a wide, slow ring of light spreads from it; the jellyfish glow
          const at = this.life.bowl(e.vel) ?? { x, y: H * (0.3 + r() * 0.4) };
          this.rings.push({ x: at.x, y: at.y, life: 0, max: 3.2, r: 20, a: 0.35, glow: true });
          for (const j of this.jellies) j.flash = Math.min(1.5, j.flash + 0.5);
        } else { // a shell glints: a bell (a burst of light from it; fish dart away) or the wind (a few points, from shell to shell)
          const at = this.life.ring(x, e.vel, e.idx === 2, f.t) ?? { x, y: H * (0.2 + r() * 0.6) };
          const n = e.idx === 2 ? 2 + Math.floor(e.vel * 4) : 10 + e.vel * 14;
          if (e.idx === 0) { this.scares.push({ x: at.x, y: at.y, s: e.vel }); for (const j of this.jellies) j.flash = Math.min(1.5, j.flash + e.vel); }
          for (let i = 0; i < n; i++) {
            const a = r() * Math.PI * 2, d = 2 + r() * (e.idx === 2 ? 5 : 10 * e.vel);
            this.sparks.push({ x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d, life: 0, max: 0.5 + r() * 0.9, b: 0.6 + e.vel * 0.6 });
          }
        }
        break;
      case 'pluck': // a school turns on its notes
        this.life.pluck(e.idx, e.vel, f.t, W, H);
        break;
      case 'touch': { // you touched the water: a ring spreads from your finger (glowing at night), and the fish nearby dart off
        const tx = (e.x ?? 0.5) * W, ty = (e.y ?? 0.5) * H;
        this.rings.push({ x: tx, y: ty, life: 0, max: 2.6, r: 12 + e.vel * 10, a: 0.3 + e.vel * 0.35, glow: f.pal.bio > 0.5 });
        this.scares.push({ x: tx, y: ty, s: 0.35 + e.vel * 0.4 });
        break;
      }
      case 'stir': { // you stirred the water: it swirls along with your finger, the plants lean that way, foam trails behind and the fish keep clear
        const sx = (e.x ?? 0.5) * W, sy = (e.y ?? 0.5) * H, dx = e.dx ?? 0, dy = e.dy ?? 0;
        const v = 25 + e.vel * 45; // px a second
        this.stirs.push({ x: sx, y: sy, vx: dx * v, vy: dy * v, s: 0.4 + e.vel * 0.6 });
        this.scares.push({ x: sx, y: sy, s: 0.1 + e.vel * 0.25 });
        this.gust.tx += (dx * e.vel * 0.7 - this.gust.tx) * 0.25;
        this.gust.ty += (dy * e.vel * 0.35 - this.gust.ty) * 0.25;
        // the wake: flecks all along the stroke since the last one, spreading a little to each side
        const glow = f.pal.bio > 0.5, last = this.lastStir;
        const fx = last && f.t - last.t < 0.25 ? last.x : sx, fy = last && f.t - last.t < 0.25 ? last.y : sy;
        const n = Math.min(24, 1 + Math.round(Math.hypot(sx - fx, sy - fy) / 1.5));
        for (let i = 0; i < n; i++) {
          const k = (i + r()) / n, side = (r() < 0.5 ? -1 : 1) * (2 + r() * 6);
          this.wakes.push({
            x: fx + (sx - fx) * k, y: fy + (sy - fy) * k,
            vx: dx * v * 0.25 - dy * side, vy: dy * v * 0.25 + dx * side,
            life: 0, max: 0.9 + r() * 1.3, a: 0.3 + e.vel * 0.4, glow,
          });
        }
        // at night it lights up the plankton: specks that stay glowing a while, twinkling, behind your finger
        if (f.pal.bio > 0.3) {
          const m = Math.round((2 + e.vel * 6) * Math.min(1, n / 3 + 0.4));
          for (let i = 0; i < m && this.glims.length < 400; i++) {
            const k = r(), side = (r() - 0.5) * 7;
            this.glims.push({ x: fx + (sx - fx) * k - dy * side, y: fy + (sy - fy) * k + dx * side, vx: dx * v * 0.15, vy: dy * v * 0.15, life: 0, max: 3 + r() * 5, ph: r() * 6.3 });
          }
        }
        if (!last || f.t - last.ring > 0.3) { // and now and then a small ring
          this.rings.push({ x: sx, y: sy, life: 0, max: 1.4, r: 4 + e.vel * 4, a: 0.2 + e.vel * 0.2, glow });
          this.lastStir = { x: sx, y: sy, t: f.t, ring: f.t };
        } else this.lastStir = { x: sx, y: sy, t: f.t, ring: last.ring };
        break;
      }
      case 'feed': { // a pinch of food lands where your finger is: a few flakes and a tiny ring
        const fx = (e.x ?? 0.5) * W, fy = (e.y ?? 0.5) * H;
        for (let i = 0; i < e.idx; i++) {
          const a = r() * Math.PI * 2, sp = 3 + r() * 6;
          this.flakes.push({ x: fx + Math.cos(a) * 2, y: fy + Math.sin(a) * 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 10 + r() * 5, ph: r() * 6 });
        }
        for (const k of this.flakes.slice(0, Math.max(0, this.flakes.length - 80))) k.gone = true; // too many: the oldest sink
        this.rings.push({ x: fx, y: fy, life: 0, max: 0.9, r: 3, a: 0.25, glow: f.pal.bio > 0.5 });
        break;
      }
      case 'nibble': // a fish flashes and darts for a flake (it's taken with a tiny ripple when the fish gets there)
        this.life.eat(this.flakes, (e.x ?? 0.5) * W, (e.y ?? 0.5) * H);
        break;
      case 'poke': { // you touched a creature, and it answers
        const px = (e.x ?? 0.5) * W, py = (e.y ?? 0.5) * H, who = e.who ?? 0;
        if (e.idx === POKE.jelly) { const j = this.jellies[who]; if (j) { j.flash = Math.min(1.5, j.flash + 1); j.kick = 1; } }
        else if (e.idx === POKE.coral) this.bubble(px + (r() - 0.5) * 4, py + (r() - 0.5) * 4); // a bubble on each note
        else if (e.idx === POKE.crab || e.idx === POKE.turtle || e.idx === POKE.puffer) this.life.poke(e.idx, who, px, py);
        else if (e.idx === POKE.star) {
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            this.sparks.push({ x: px + Math.cos(a) * 3, y: py + Math.sin(a) * 3, life: 0, max: 0.6 + r() * 0.5, b: 0.7 });
          }
        } else if (e.idx === POKE.fish) this.scares.push({ x: px, y: py, s: 0.5 });
        else if (e.idx === POKE.giant) for (let i = 0; i < 5; i++) this.bubble(px + (r() - 0.5) * 8, py + (r() - 0.5) * 8);
        else if (e.idx === POKE.eel) this.eel.tuck(); // it pulls back into its hole
        break;
      }
      case 'gust':
        this.gust.tx = e.pan * e.vel;
        this.gust.ty = (r() - 0.5) * 0.5 * e.vel;
        break;
      case 'jelly': { // one jellyfish glows on its note
        const vis = this.jellies.filter(j => j.vis > 0.3);
        const j = vis[e.idx % Math.max(1, vis.length)];
        if (j) { j.flash = Math.min(1.6, j.flash + 0.6 + e.vel * 0.6); j.kick = Math.max(j.kick, 0.5); }
        break;
      }
      case 'turtle': // a turtle calls, and paddles faster for a moment
        this.life.call(e.idx, e.vel);
        break;
      case 'whale':
        if (!this.giant || this.giant.kind === 'ray') this.startGiant('whale', f.t, e.pan);
        break;
      case 'arm': // the octopus curls an arm on its note (and on a new chord, changes colour)
        this.octo.arm(e.idx, e.who ?? -1, e.vel);
        break;
      case 'ink': { // a big moment: the octopus inks and darts back under its rock; a few bubbles go up
        this.octo.ink();
        const at = this.octo.state;
        for (let i = 0; i < 3; i++) this.bubble(at.x + (r() - 0.5) * 6, at.y + (r() - 0.5) * 6);
        break;
      }
      case 'vent': { // a bubble leaves the crack in the sand (from somewhere along it); the low notes are the big ones
        const v = this.vent;
        if (!v) break;
        const s = (r() - 0.5) * v.len * 0.7, rise = e.dur ?? 2;
        const size = 0.75 + 0.6 * Math.max(0, Math.min(1, (93 - e.note) / 23));
        this.bubbles.push({ x: v.x + Math.cos(v.ang) * s, y: v.y + Math.sin(v.ang) * s, vx: 0, vy: 0, life: Math.max(0, f.t - e.t), max: rise + 0.5, id: e.idx, size, rise });
        break;
      }
      case 'bloop': { // … and pops on its note, with a little ring on the water
        const b = this.bubbles.find(b => b.id === e.idx);
        if (b && b.life < b.max) {
          b.max = b.life;
          this.rings.push({ x: b.x, y: b.y, life: 0, max: 0.8, r: 2.5 * (b.size ?? 1), a: 0.22, glow: f.pal.bio > 0.5 });
        }
        break;
      }
      case 'thunder': // lightning: the sky glows, and again more faintly; everything startles
        this.bolts.push({ t0: e.t, v: e.vel }, { t0: e.t + 0.45 + r() * 0.3, v: e.vel * 0.45 });
        for (let s = 0; s < 3; s++) this.life.pluck(s, 0.6, f.t, W, H);
        for (const j of this.jellies) j.kick = 1;
        break;
    }
  }

  /**
   * Sea turtles eat jellyfish. A jellyfish that drifts close in front of a
   * turtle: the turtle turns to it and takes hold of it with its beak, and
   * swims on with it (a little slower), taking three quick bites as it goes:
   * a chunk from the side at its mouth, then it pulls the rest back in and
   * bites again, and the third bite is the rest. Then it rests a little, and a
   * new jellyfish drifts in from the edge.
   */
  private feed(dt: number): void {
    const r = this.rand, snap = TURTLE_BITE * 0.45; // (the chunk comes away as the beak closes)
    for (const t of this.life.turtles) {
      if (t.bite !== undefined) { t.bite += dt; if (t.bite >= TURTLE_BITE) t.bite = undefined; }
      t.rest = Math.max(0, (t.rest ?? 0) - dt);
      const ca = Math.cos(t.a), sa = Math.sin(t.a);
      const mx = t.x + ca * TURTLE_MOUTH, my = t.y + sa * TURTLE_MOUTH;
      let j = t.meal !== undefined ? this.jellies[t.meal] : undefined;
      // it lets go if it's touched, leaves, the jellyfish fades (the layer turned down), or they drift apart
      if (j && (t.out || t.flee || j.vis < 0.6 || Math.hypot(j.x - mx, j.y - my) > j.r + SEEK + 8)) { j = t.meal = undefined; t.food = undefined; }
      if (!j && !t.out && !t.flee && !t.rest && t.trip === undefined) { // one close in front of it? (not while it's up for air)
        let best = -1, bd = Infinity;
        this.jellies.forEach((q, i) => {
          if (q.vis < 0.9 || q.held > 0.2) return;
          const d = Math.hypot(q.x - mx, q.y - my) - q.r, dx = q.x - t.x, dy = q.y - t.y;
          if (d < SEEK && (dx * ca + dy * sa) > 0.35 * Math.hypot(dx, dy) && d < bd) { bd = d; best = i; }
        });
        if (best >= 0) { t.meal = best; j = this.jellies[best]; }
      }
      if (!j) { t.food = undefined; continue; }
      const p = this.nearest(j, mx, my);
      let held = t.food?.held ?? false;
      if (!held && p.d < 2.5 && Math.cos(Math.atan2(p.y - t.y, p.x - t.x) - t.a) > 0.8) { held = true; t.chew = 0.12; } // it takes hold
      t.food = { x: p.x, y: p.y, gap: p.d, held };
      if (!held) continue;
      // it carries the jellyfish along at its mouth (and pulls what's left back in after each bite)
      j.held = 1;
      const k = 1 - Math.exp(-dt / 0.1);
      const tx = mx + ca * 1.2 + (j.x - p.x), ty = my + sa * 1.2 + (j.y - p.y);
      const nx = j.x + (tx - j.x) * k, ny = j.y + (ty - j.y) * k;
      j.vx = (nx - j.x) / Math.max(dt, 1e-3); j.vy = (ny - j.y) / Math.max(dt, 1e-3);
      j.x = nx; j.y = ny;
      t.chew = (t.chew ?? 0) - dt;
      if (t.chew <= 0 && t.bite === undefined) { t.bite = 0; t.chew = 0.5 + r() * 0.15; }
      if (t.bite === undefined || t.bite < snap || t.bite - dt >= snap) continue;
      if (j.bites.length >= 4) { // the third bite: the rest of it (the last shreds drift off)
        this.shred(j, 10);
        this.refill(j);
        t.food = t.meal = undefined;
        t.rest = 4 + r() * 4;
        continue;
      }
      this.chomp(j, p.x, p.y, mx, my, t);
    }
  }

  /** The nearest bit of a jellyfish's bell that's still there, to (x, y); and how much of it is left. */
  private nearest(j: Jelly, x: number, y: number): { x: number; y: number; d: number } {
    const R = Math.ceil(j.r);
    let bx = j.x, by = j.y, bd = Infinity, n = 0, all = 0;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > j.r * j.r) continue;
        all++;
        if (nibbled(j, dx / j.r, dy / j.r) < BITE_R) continue;
        n++;
        const d = Math.hypot(j.x + dx - x, j.y + dy - y);
        if (d < bd) { bd = d; bx = j.x + dx; by = j.y + dy; }
      }
    }
    j.left = n / Math.max(1, all);
    return { x: bx, y: by, d: bd };
  }

  /** A turtle bites a chunk out of a jellyfish, where (px, py) is the bit nearest its mouth (mx, my). */
  private chomp(j: Jelly, px: number, py: number, mx: number, my: number, t: Turtle): void {
    const r = this.rand;
    const a = Math.atan2(my - py, mx - px) + (r() - 0.5) * 0.5; // toward the mouth, give or take
    // a mouthful, about a third of it: from the nearest bit, into the bell (away
    // from the mouth, or toward the bulk of what's left), as near a third as it can
    const R = Math.ceil(j.r), pu = (px - j.x) / j.r, pv = (py - j.y) / j.r;
    const left: [number, number][] = [];
    let cu = 0, cv = 0, all = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy > j.r * j.r) continue;
      all++;
      const x = dx / j.r, y = dy / j.r;
      if (nibbled(j, x, y) >= BITE_R) { left.push([x, y]); cu += x; cv += y; }
    }
    cu /= Math.max(1, left.length); cv /= Math.max(1, left.length);
    const toBulk = Math.atan2(cv - pv, cu - pu);
    let bu = pu, bv = pv, miss = Infinity;
    for (const dir of [a + Math.PI, toBulk]) {
      for (const deep of [0.12, 0.24, 0.36, 0.5, 0.64]) {
        const u = pu + Math.cos(dir) * deep, v = pv + Math.sin(dir) * deep;
        let n = 0;
        for (const [x, y] of left) if (Math.hypot(x - u, y - v) < BITE_R) n++;
        if (Math.abs(n - all / 3) < miss) { miss = Math.abs(n - all / 3); bu = u; bv = v; }
      }
    }
    j.bites.push(bu, bv);
    j.kick = Math.max(j.kick, 0.5); // it flinches
    j.flash = Math.min(1.5, j.flash + 0.3);
    for (let i = 0; i < 3; i++) { // shreds spill from the bite
      const s = (t.a + Math.PI) + (r() - 0.5) * 2.4, w = 2 + r() * 3;
      this.crumbs.push({ x: px + (r() - 0.5) * 2, y: py + (r() - 0.5) * 2, vx: Math.cos(s) * w, vy: Math.sin(s) * w, life: 0, max: 0.5 + r() * 0.6 });
    }
    this.nearest(j, mx, my); // (how much is left)
  }

  /** What's left of a jellyfish comes apart into shreds (at most n). */
  private shred(j: Jelly, n: number): void {
    const r = this.rand, R = Math.ceil(j.r);
    for (let dy = -R; dy <= R && n > 0; dy++) {
      for (let dx = -R; dx <= R && n > 0; dx++) {
        if (dx * dx + dy * dy > j.r * j.r || nibbled(j, dx / j.r, dy / j.r) < BITE_R) continue;
        const s = r() * Math.PI * 2, w = 1 + r() * 3;
        this.crumbs.push({ x: j.x + dx, y: j.y + dy, vx: Math.cos(s) * w, vy: Math.sin(s) * w, life: 0, max: 0.6 + r() * 0.8 });
        n--;
      }
    }
  }

  /** A new jellyfish, just off the edge, drifting in (from upstream when the water's moving). */
  private refill(j: Jelly): void {
    const r = this.rand, { W, H } = this;
    let side = Math.floor(r() * 4); // 0 left, 1 right, 2 top, 3 bottom
    if (Math.hypot(this.flowX, this.flowY) > 1.5) side = Math.abs(this.flowX) > Math.abs(this.flowY) ? (this.flowX > 0 ? 0 : 1) : (this.flowY > 0 ? 2 : 3);
    j.r = 3.5 + r() * 2.5;
    const m = j.r + 2;
    j.x = side === 0 ? -m : side === 1 ? W + m : W * (0.15 + 0.7 * r());
    j.y = side === 2 ? -m : side === 3 ? H + m : H * (0.15 + 0.7 * r());
    j.ang = [0, Math.PI, Math.PI / 2, -Math.PI / 2][side] + (r() - 0.5) * 0.8;
    j.vx = Math.cos(j.ang) * 6; j.vy = Math.sin(j.ang) * 6;
    j.kick = 0.8; j.flash = 0; j.vis = 1;
    j.bites = []; j.left = 1; j.held = 0;
  }

  private bubble(x: number, y: number): void {
    const r = this.rand;
    this.bubbles.push({ x: x + (r() - 0.5) * 3, y: y + (r() - 0.5) * 3, vx: 0, vy: 0, life: 0, max: 2.5 + r() * 3 });
  }

  /** A turtle breathing at the surface, at (x, y): a little spray, and the water rings out from it (a wide ring and a quick small one). */
  breathRing(x: number, y: number): void {
    const glow = this.night, r = this.rand;
    this.rings.push({ x, y, life: 0, max: 2.8, r: 17, a: 0.85, glow });
    this.rings.push({ x, y, life: 0, max: 1.3, r: 8, a: 0.8, glow });
    for (let i = 0; i < 7; i++) {
      const a = r() * Math.PI * 2, d = 1 + r() * 5;
      this.sparks.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, life: 0, max: 0.35 + r() * 0.5, b: 0.6 + r() * 0.4 });
    }
  }

  /**
   * The creature you'd be touching at (u, v) (0–1 on the screen): the one
   * whose edge is nearest, within r sea pixels; the giant only if nothing
   * else is there. Null for open water.
   */
  hit(u: number, v: number, r: number): { kind: number; who: number; x: number; y: number } | null {
    const x = u * this.W, y = v * this.H;
    let best: { kind: number; who: number; x: number; y: number } | null = null, bd = r;
    const offer = (kind: number, who: number, cx: number, cy: number, size: number) => {
      const d = Math.hypot(cx - x, cy - y) - size;
      if (d < bd) { bd = d; best = { kind, who, x: cx, y: cy }; }
    };
    this.jellies.forEach((j, i) => { if (j.vis > 0.5) offer(POKE.jelly, i, j.x, j.y, j.r); });
    this.life.hits(offer);
    const ee = this.eel.state;
    if (this.eel.vis > 0.5 && ee.out > 0.2) offer(POKE.eel, 0, this.eel.hx, this.eel.hy, 4);
    if (!best && this.giant && this.giant.vis > 0.5) {
      const g = this.giantAt(this.giant, this.now);
      if (g.k > 0.1 && g.k < 0.9 && Math.hypot(g.x - x, g.y - y) < this.giant.size) best = { kind: POKE.giant, who: 0, x: g.x, y: g.y };
    }
    return best;
  }

  private startGiant(kind: 'ray' | 'whale', t: number, pan = 0): void {
    const { W, H } = this;
    const r = this.rand;
    const side = pan ? Math.sign(pan) : r() < 0.5 ? -1 : 1;
    const size = this.U * (kind === 'ray' ? 0.1 : 0.17);
    // mantas: one to four, the rest strung out behind and to either side of the first
    const pod = [{ a: 0, b: 0, s: 1, ph: 0 }];
    if (kind === 'ray') {
      const n = [1, 2, 2, 3, 3, 4][Math.floor(r() * 6)];
      for (let i = 1; i < n; i++) {
        const side = i % 2 ? 1 : -1;
        pod.push({ a: -1.5 * Math.ceil(i / 2) - r() * 0.8, b: side * (1.5 + r() * 0.9) * Math.ceil(i / 2) * 0.8, s: 0.75 + r() * 0.2, ph: 0.9 + r() * 4 });
      }
    }
    const reach = Math.max(...pod.map(p => Math.hypot(p.a, p.b)));
    const m = size * (1.8 + reach);
    this.giant = { kind, size, pod, t0: t, dur: kind === 'whale' ? 34 + r() * 10 : 28 + r() * 10, x0: side < 0 ? -m : W + m, x1: side < 0 ? W + m : -m, y0: H * (0.25 + r() * 0.5), y1: H * (0.25 + r() * 0.5), vis: 1 };
  }

  // ---------- drawing ----------

  render(f: Frame): void {
    const lf = this.lifeFrame(f);
    this.floor.clear();
    this.octo.draw(this.floor, f.pal, 'den');   // near its den: under the rocks
    this.drawVent(f.pal);
    this.life.drawFloor(this.floor, lf, () => this.octo.draw(this.floor, f.pal, 'sand')); // at home, the rest: under the coral
    this.eel.draw(this.floor, f.pal);           // the eel, out of its hole in the rock
    this.octo.draw(this.floor, f.pal, 'top');   // swimming, the rest: over the other rocks
    this.water(f);
    this.rays.draw(this, f.pal);                // the stingrays, low over the sand (or in it)
    this.life.drawKelp(this, lf);
    if (this.giant) this.drawGiant(f);
    this.shadows();
    this.life.drawSwimmers(this, lf);
    this.creatures(f);
    this.life.drawHigh(this, f.pal);            // a turtle up for air, over the rest
    this.octo.drawInk(this);
    this.surface(f);
    this.life.drawGlints(this, lf);
  }

  /** The per-pixel pass: refraction, caustics, light, dithered palette colour, what lies on the sand, foam. */
  private water(f: Frame): void {
    const { W, H, px, sand, depth, causLUT: LUT, blot, lace, foamAt, foamA, cu, cv, cu2, cv2 } = this;
    const floor = this.floor.px;
    const pal = f.pal;
    const [DR, DG, DB] = pal.ramp[2]; // deep water's colour: things deeper down take on more of it
    const ramp = Uint32Array.from(pal.ramp.map(pack));
    const top = ramp.length - 1;
    const I = f.I, storm = this.storm(f);
    const wv = 0.25 + 0.75 * f.mixWaves;                  // the Waves slider calms or stirs the surface
    const sw = (this.sw = (0.6 + 0.8 * f.swell) * wv);    // the swell lifts every wave
    const scale = this.U / 240;
    // how far the waves bend the view of the sand, in pixels
    const refr = (0.5 + 1.8 * I + 1.4 * storm) * (0.75 + 0.5 * f.swell) * scale * wv;
    // light and shade on the waves: height (crests are lighter) and slope (facing the sun)
    const crestK = (0.035 + 0.06 * I + 0.04 * storm) * sw;
    const slopeK = (0.025 + 0.05 * I + 0.05 * storm) * sw;
    const causAmt = pal.caustics * 0.42 * (1 - 0.6 * storm) * (1 - 0.4 * f.amt.rain) * (0.7 + 0.3 * wv);
    const flash = Math.min(1, this.flash);
    const light = pal.light * (1 - 0.28 * storm) * (1 - 0.15 * f.amt.rain) * (1 + 0.6 * flash);
    const lift = 0.12 * flash;                            // lightning lifts even the darkest water
    const murk = 0.3 * storm;                             // a storm stirs up the water
    // foam: thin, broken lines on the crests of the long waves (from ~20 up); a breaking wave adds more
    const foamAmt = Math.min(1, (smooth(0.15, 0.5, I) * 0.75 + storm * 0.5 + 0.3 * this.foamBoost * smooth(0.05, 0.3, I)) * f.mixWaves);
    // a crest line's half-width in pixels → how close to 1 its sine must be
    const half = (px: number, len: number) => 1 - Math.cos((2 * Math.PI * px) / (len * this.U));
    const swl = 0.35 + 0.9 * f.swell;
    const band0 = foamAmt > 0.01 ? half((0.8 + 1.8 * foamAmt) * swl * scale, WAVES[0].len) : -1;
    const band1 = storm > 0.01 ? half(1.1 * storm * swl * scale, WAVES[1].len) : -1;  // in a storm the middle waves break too
    // a quick test first: a pixel can only be near a (bent) crest if its wave is this high
    // (the bend moves a crest at most 0.5 / 0.45 radians; a little to spare)
    const near0 = band0 > 0 ? Math.cos(Math.acos(1 - band0 * 1.6) + 0.55) : 2;
    const near1 = band0 > 0 && band1 > 0 ? Math.cos(Math.acos(1 - band1 * 1.6) + 0.5) : 2;
    const gaps = 0.6 - 0.6 * foamAmt;    // calmer water: more broken, shorter patches
    const glint = pal.caustics > 0.3 && I < 0.85 && f.mixWaves > 0.1;
    const slot = Math.floor(f.t * 6);
    // the foam's texture travels with the long waves' crests (they move phase / k along their heading)
    const kw = this.k[0], kk = kw.kx * kw.kx + kw.ky * kw.ky;
    const ph0 = f.phase * WAVES[0].mul + WAVES[0].off;
    const fdx = (1024 - (((kw.kx / kk) * ph0) % 1024)) | 0, fdy = (1024 - (((kw.ky / kk) * ph0) % 1024)) | 0;
    // Caustics stay where they are on the sand and change shape by themselves
    // (see caustics.ts); the waves only bend them, as they bend the sand.
    // (the two steps blended once per frame here, so each pixel reads one texel per net)
    const CA = this.caus.a, CB = this.caus.b, fb = this.caus.mix, fa = 256 - fb, CM = this.causMix;
    for (let t = 0; t < CM.length; t++) CM[t] = (CA[t] * fa + CB[t] * fb) >> 8;
    // under a crest the light is gathered: lines brighter and sharper; in a trough, wider and dimmer
    const fk = (0.4 + 0.4 * f.swell) * wv;
    const rowA = new Int32Array(8), rowB = new Int32Array(8);
    for (let q = 0; q < 8; q++) {
      const w = this.causBase * (1.45 - 0.8 * ((q + 0.5) / 8));
      const j = (w: number) => Math.max(0, Math.min(CW - 1, Math.round(Math.log(w / 0.9) / Math.log(1.1)))) << 8;
      rowA[q] = j(w);
      rowB[q] = j(w * 0.72);
    }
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
      const v1 = cv[y], v2 = cv2[y];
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
        // caustics: the net, bent by the waves, blended from one step of its
        // change to the next; and a fainter, bigger copy of it turned on its
        // side (it reads as a second net), so the light flares where they cross
        const i1 = ((v1 + oy) & 127) << 7 | ((cu[x] + ox) & 127);
        const i2 = ((cu2[x] + ox) & 127) << 7 | ((v2 + oy) & 127);
        const q1 = CM[i1], q2 = CM[i2];
        let fo = 0.5 + (0.5 * s0 + 0.35 * s1 + 0.2 * s2) * fk;
        if (fo < 0) fo = 0; else if (fo > 0.999) fo = 0.999;
        const fq = (fo * 8) | 0;
        const a1 = LUT[rowA[fq] | q1], a2 = LUT[rowB[fq] | q2];
        // the light: gathered under the crests passing over, faint in the troughs, and fading out in deep water
        const sh = 1 - d;
        const c = (a1 + 0.4 * a2) * (0.45 + 1.2 * fo * fo) * Math.min(1, sh * 2);
        let L = sand[j] * (1 - d * 0.5) + c * causAmt + h * crestK + (gx * 0.55 - gy * 0.83) * slopeK;
        L = (L + (0.36 - L) * murk) * light + lift;
        const bay = BAYER[by | (x & 3)];
        let k = (L * top + bay) | 0;
        if (k < 0) k = 0; else if (k > top) k = top;
        let col = ramp[k];
        const fl = floor[j];
        if (fl !== 0) {
          // something on the sand, seen through the same bend: dimmer and
          // bluer deeper down, brighter where the net of light falls on it
          const m = d * 0.3, lt = (1 - d * 0.22) * (1 + c * causAmt * 0.7);
          let r = ((fl & 255) * (1 - m) + DR * m) * lt, g = (((fl >> 8) & 255) * (1 - m) + DG * m) * lt, b = (((fl >> 16) & 255) * (1 - m) + DB * m) * lt;
          if (r > 255) r = 255;
          if (g > 255) g = 255;
          if (b > 255) b = 255;
          const fa = fl >>> 24;
          if (fa < 255) {
            const t = fa / 255;
            r = (col & 255) + (r - (col & 255)) * t;
            g = ((col >> 8) & 255) + (g - ((col >> 8) & 255)) * t;
            b = ((col >> 16) & 255) + (b - ((col >> 16) & 255)) * t;
          }
          col = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        } else if (glint && gx * 0.55 - gy * 0.83 > 1.0 && ((x * 73856093) ^ (y * 19349663) ^ (slot * 83492791)) % 29 === 0) {
          col = ramp[top]; // a glint of sun on a slope facing us (day and dusk)
        }
        px[i] = col;
        // foam: thin lines along the crests of the long waves. We bend the
        // crest by the other waves (sin(a + d) = sin a·cos d + cos a·sin d, with
        // small-angle shortcuts) so the lines curve, and the blot noise makes
        // them thicker, thinner, or broken.
        if (s0 > near0 || s1 > near1) {
          const d0 = 0.32 * s1 + 0.18 * s2, q0 = d0 * d0;
          const e0 = 1 - (s0 * (1 - q0 * 0.5) + c0 * d0 * (1 - q0 / 6));
          const d1 = 0.3 * s2 + 0.15 * s0, q1 = d1 * d1;
          const e1 = band1 > 0 ? 1 - (s1 * (1 - q1 * 0.5) + c1 * d1 * (1 - q1 / 6)) : 9;
          if (e0 < band0 * 1.6 || e1 < band1 * 1.6) {
            // where the foam is: short patches along the crest (low blot noise, moving with the wave)
            const ti = ((y + fdy) & 127) << 7 | ((x + fdx) & 127);
            const cb = blot[ti];
            const bw = cb * 1.9 - gaps;
            // lacy: thin, winding threads (the lace), thicker where the foam is fresh;
            // dotted: some of each thread's pixels left out (fixed to the texture, so the dots travel with it)
            const lc = bw > 0 ? lace[ti] : 255, ld = lc & 63;
            if (lc < 128 && ld < 8 + (52 + 50 * storm) * bw) {
              const r0 = e0 / band0, r1 = e1 / band1, e = r0 < r1 ? r0 : r1;
              // each crest breaks now and then and its foam thins and fades as it travels on
              // (a crest's life runs on with how far it has come, from a start of its own)
              let fresh = 0.6;
              if (r0 <= r1) {
                const a = kw.kx * x + kw.ky * y, n = Math.round((a - ph0 - 1.5708) / 6.2832);
                let life = a * 0.0955 + (((n * 2654435761) >>> 0) & 1023) / 1024 + cb * 0.35;
                life -= Math.floor(life);
                fresh = (life < 0.08 ? life / 0.08 : 1) * (1 - life) * (1 - life);
                if (fresh < 0.6 * storm) fresh = 0.6 * storm; // in a storm every crest is breaking
              }
              const dens = bw * fresh * (1.15 - 0.45 * e);
              if (dens > 0.03 && e < 0.4 + 1.6 * dens && ld < 8 + (45 + 45 * storm) * dens && (lc < 64 || dens > 0.6)) {
                foamA[foamN] = dens > 0.4 ? 255 : 160 + dens * 240;
                foamAt[foamN++] = i;
              }
            }
          }
        }
      }
    }
    this.foamN = foamN;
  }

  // ---- pixel plotting (creatures.ts draws through these too) ----
  blend(x: number, y: number, c: RGB, a: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H || !(a > 0)) return;
    const i = y * this.W + x;
    if (a >= 1) { this.px[i] = (0xff000000 | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0; return; }
    const d = this.px[i];
    const r = d & 255, g = (d >> 8) & 255, b = (d >> 16) & 255;
    this.px[i] = (0xff000000 | ((b + (c[2] - b) * a) << 16) | ((g + (c[1] - g) * a) << 8) | (r + (c[0] - r) * a)) >>> 0;
  }
  add(x: number, y: number, c: RGB, a: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H || !(a > 0)) return;
    const i = y * this.W + x, d = this.px[i];
    const r = Math.min(255, (d & 255) + c[0] * a), g = Math.min(255, ((d >> 8) & 255) + c[1] * a), b = Math.min(255, ((d >> 16) & 255) + c[2] * a);
    this.px[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  }
  darken(x: number, y: number, k: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = y * this.W + x, d = this.px[i];
    this.px[i] = (0xff000000 | (((((d >> 16) & 255) * k) | 0) << 16) | (((((d >> 8) & 255) * k) | 0) << 8) | (((d & 255) * k) | 0)) >>> 0;
  }

  /** Shadows on the sand of what swims above (deeper things cast softer, further shadows). */
  private shadows(): void {
    this.life.drawShadows(this);
    for (const j of this.jellies) {
      if (j.vis < 0.05) continue;
      const r = j.r + 1, bit = j.bites.length > 0;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r && !(bit && nibbled(j, dx / r, dy / r) < BITE_R)) this.darken(j.x + dx + 3, j.y + dy + 5, 1 - 0.12 * j.vis);
    }
  }

  /** The giant (ray or whale) as a soft, dithered shadow gliding under everything. */
  /** Where the giant is at time t, and how far through its pass (0–1). */
  private giantAt(g: Giant, t: number): { x: number; y: number; k: number } {
    const k = Math.min(1, Math.max(0, (t - g.t0) / g.dur));
    const e = k * k * (3 - 2 * k); // ease in and out
    return { x: g.x0 + (g.x1 - g.x0) * e, y: g.y0 + (g.y1 - g.y0) * e + Math.sin(k * Math.PI * 2) * g.size * 0.15, k };
  }

  private drawGiant(f: Frame): void {
    const g = this.giant!;
    const { x, y, k } = this.giantAt(g, f.t);
    const fade = Math.min(1, k * 5, (1 - k) * 5) * 0.9 * g.vis;
    let hx = g.x1 - g.x0, hy = g.y1 - g.y0;
    const hl = Math.hypot(hx, hy) || 1;
    hx /= hl; hy /= hl;
    if (g.kind === 'ray') {
      for (const p of g.pod) {
        const S = g.size * p.s, b = p.b + 0.25 * Math.sin(f.t * 0.23 + p.ph);   // (each drifts a little in and out)
        const mx = x + (hx * p.a - hy * b) * g.size, my = y + (hy * p.a + hx * b) * g.size;
        const R = Math.ceil(S * 1.9);
        this.drawRay(mx, my, hx, hy, S, f.t * 1.4 + p.ph, fade, Math.max(0, Math.floor(mx - R)), Math.min(this.W - 1, Math.ceil(mx + R)), Math.max(0, Math.floor(my - R)), Math.min(this.H - 1, Math.ceil(my + R)));
      }
      return;
    }
    const S = g.size, R = Math.ceil(S * 1.6);
    const flap = Math.sin(f.t * 1.1);
    const x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(this.W - 1, Math.ceil(x + R));
    const y0 = Math.max(0, Math.floor(y - R)), y1 = Math.min(this.H - 1, Math.ceil(y + R));
    const edge = 1.6 / S; // soft edge, about 1.6 pixels
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const dx = px - x, dy = py - y;
        const u = (dx * hx + dy * hy) / S;             // along the body (head at +)
        const v = Math.abs(-dx * hy + dy * hx) / S;    // out to the side
        const m = Scene.whale(u, v, flap);
        if (m <= 0) continue;
        if (m < edge && m / edge < BAYER[((py & 3) << 2) | (px & 3)]) continue;
        this.darken(px, py, 1 - 0.4 * fade);
      }
    }
  }

  /** The manta's shadow: a clean shape, the water's own blue-green over the sand
   *  (not grey), with a paler pixel all round its edge. `beat` is the wings'
   *  phase (radians). */
  private drawRay(x: number, y: number, hx: number, hy: number, S: number, beat: number, fade: number, x0: number, x1: number, y0: number, y1: number): void {
    const tail = 0.5 / S;   // the tail: about one pixel wide, whatever the size
    const kr = 1 - 0.42 * fade, kg = 1 - 0.3 * fade, kb = 1 - 0.18 * fade;   // the core
    const er = 1 - 0.22 * fade, eg = 1 - 0.15 * fade, eb = 1 - 0.09 * fade;  // the edge
    const inside = (px: number, py: number) => {
      const dx = px - x, dy = py - y;
      return Scene.ray((dx * hx + dy * hy) / S, (-dx * hy + dy * hx) / S, beat, tail) > 0;
    };
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        if (!inside(px + 0.5, py + 0.5)) continue;
        // on the edge if a neighbour is outside
        const rim = !inside(px - 0.5, py + 0.5) || !inside(px + 1.5, py + 0.5) || !inside(px + 0.5, py - 0.5) || !inside(px + 0.5, py + 1.5);
        const i = py * this.W + px, d = this.px[i];
        const r = rim ? er : kr, gg = rim ? eg : kg, b = rim ? eb : kb;
        this.px[i] = (0xff000000 | ((((d & 255) * r) | 0)) | (((((d >> 8) & 255) * gg) | 0) << 8) | (((((d >> 16) & 255) * b) | 0) << 16)) >>> 0;
      }
    }
  }

  /** A manta seen from above: two horns curling in at the head, broad wings
   *  swept back to pointed tips, the trailing edge curving in to the body,
   *  small fins behind and a long, thin tail that sways. u along the body
   *  (head at +), v out to the side (signed), both in half spans. The wings
   *  beat: seen from above the span narrows as they rise and fall, and the
   *  tips trail behind. >0 inside. */
  private static ray(u: number, v: number, beat: number, tail: number): number {
    const flap = Math.sin(beat);
    let w = Math.abs(v);
    let m = -1;
    if (u < -0.6) {
      // the tail sways, a wave running down it
      const s = -0.6 - u;
      if (s > 1.1) return -1;
      m = tail - Math.abs(v - 0.07 * s * Math.sin(beat - 2.6 * s));
      if (s < 0.12) m = Math.max(m, 0.06 - 0.4 * s - w);   // its root
    }
    // horns, curling in at the tips
    if (u > 0.5 && u < 0.78) {
      const h = (u - 0.5) / 0.28;
      m = Math.max(m, Math.min(0.78 - u, 0.036 - Math.abs(w - (0.13 - 0.05 * h * h))));
    }
    const span = 0.9 + 0.1 * Math.cos(beat);   // widest with the wings level
    w /= span;
    if (w > 1) return m;
    u += 0.1 * flap * w * w;                     // the tips trail the beat
    const front = w < 0.1 ? 0.56 : 0.56 - 0.79 * Math.pow((w - 0.1) / 0.9, 1.3);   // the head, then the leading edge to the tip
    const back = w < 0.2 ? -0.66 + 0.1 * Math.max(0, w - 0.1) / 0.1               // the body and its little fins
      : -0.56 + 0.33 * Math.pow((w - 0.2) / 0.8, 0.8);                              // the trailing edge, curving out to the tip
    return Math.max(m, Math.min(front - u, u - back, 1 - w));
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

  /** In the water: specks, jellyfish, bubbles. */
  private creatures(f: Frame): void {
    const pal = f.pal;
    const glowBoost = f.level;
    // specks
    for (const p of this.specks) {
      if (p.vis < 0.02) continue;
      if (pal.bio > 0.3) this.add(p.x, p.y, pal.glow, p.a * p.vis * pal.bio * (0.4 + glowBoost));
      else this.blend(p.x, p.y, pal.speck, p.a * p.vis * 0.7);
    }
    // jellyfish: translucent bells that pulse with the pads and glow with the music
    for (const j of this.jellies) {
      if (j.vis < 0.03) continue;
      const contract = 0.6 * f.breath + 0.5 * j.kick;
      const r = j.r * (1 - 0.2 * Math.min(1, contract));
      const glow = Math.min(1.6, 0.3 + f.level * 1.5 + j.flash);
      const R = Math.ceil(r);
      // trailing tentacles, opposite to where it's heading (none where a turtle bit them off)
      const back = Math.atan2(-j.vy, -j.vx) || j.ang + Math.PI;
      const bit = j.bites.length > 0;
      for (let t = 0; t < 4; t++) {
        const a = back + (t - 1.5) * 0.32;
        if (bit && nibbled(j, Math.cos(a) * 0.9, Math.sin(a) * 0.9) < BITE_R) continue;
        for (let s = 1; s <= 7; s++) {
          const wob = Math.sin(f.t * 2.6 + s * 0.7 + t * 1.3) * 0.8;
          this.blend(j.x + Math.cos(a) * (r + s) - Math.sin(a) * wob, j.y + Math.sin(a) * (r + s) + Math.cos(a) * wob, pal.jelly, 0.32 * (1 - s / 8) * j.vis);
        }
      }
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const d2 = dx * dx + dy * dy;
          if (d2 > r * r) continue;
          const q = bit ? nibbled(j, dx / r, dy / r) : Infinity;
          if (q < BITE_R) continue;                       // bitten away
          const torn = q < BITE_R + 1.1 / r;              // the torn edge of a bite
          const rim = d2 > (r - 1.2) * (r - 1.2);
          this.blend(j.x + dx, j.y + dy, pal.jelly, (rim ? 0.7 : torn ? 0.55 : 0.28 + 0.15 * glow) * j.vis);
          if (pal.bio > 0.2) this.add(j.x + dx, j.y + dy, pal.glow, 0.12 * glow * pal.bio * j.vis);
        }
      }
      if (!bit || nibbled(j, 0, 0) >= BITE_R) this.blend(j.x, j.y, pal.foam, 0.35 * glow * j.vis);
      if (pal.bio > 0.2 || j.flash > 0.3) {
        const H2 = R + 3;
        const k = 0.08 * glow * Math.max(pal.bio, j.flash * 0.5) * j.vis * j.left;
        for (let dy = -H2; dy <= H2; dy++) for (let dx = -H2; dx <= H2; dx++) {
          const d2 = dx * dx + dy * dy;
          if (d2 > r * r && d2 <= H2 * H2 && BAYER[((Math.floor(j.y + dy) & 3) << 2) | (Math.floor(j.x + dx) & 3)] < 0.5) this.add(j.x + dx, j.y + dy, pal.glow, k);
        }
      }
    }
    // shreds of jellyfish a turtle tore off, drifting and fading
    for (const c of this.crumbs) {
      const k = 1 - c.life / c.max;
      this.blend(c.x, c.y, pal.jelly, 0.6 * k);
      if (pal.bio > 0.2) this.add(c.x, c.y, pal.glow, 0.25 * k * pal.bio);
    }
    // bubbles: they grow as they rise toward us, then pop
    for (const b of this.bubbles) {
      const sz = b.size ?? 1;
      if (b.life >= b.max) { // pop
        const d = Math.round(2 * sz);
        for (const [dx, dy] of [[-d, 0], [d, 0], [0, -d], [0, d]]) this.blend(b.x + dx, b.y + dy, pal.bubble, 0.5);
        continue;
      }
      const k = Math.min(1, b.life / (b.rise ?? b.max));
      const r = (0.4 + k * 1.8) * sz;
      if (r < 1) { this.blend(b.x, b.y, pal.bubble, 0.55); continue; }
      const n = Math.ceil(r * 6);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; this.blend(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, pal.bubble, 0.6); }
      this.blend(b.x - r * 0.4, b.y - r * 0.4, [255, 255, 255], 0.7);
    }
  }

  /** The bubble vent: a dark crack in the sand, the sand heaped along it (lit on one side, shaded on the other). */
  private drawVent(pal: Palette): void {
    const v = this.vent;
    if (!v || v.vis < 0.02) return;
    const a = v.vis, fl = this.floor;
    for (const [dx, dy, side] of v.rim) {
      if (side > 0) fl.blend(v.x + dx, v.y + dy, pal.ramp[8], 0.4 * side * a);
      else fl.darken(v.x + dx, v.y + dy, 1 + 0.26 * side * a);
    }
    for (const [dx, dy, deep] of v.cells) fl.darken(v.x + dx, v.y + dy, 1 - (deep === 2 ? 0.75 : 0.5) * a);
    for (const [dx, dy] of v.pebbles) {
      fl.darken(v.x + dx + 1, v.y + dy + 1, 1 - 0.3 * a);
      fl.blend(v.x + dx, v.y + dy, pal.rock[1], a);
      fl.blend(v.x + dx + 1, v.y + dy, pal.rock[2], a);
    }
  }

  private surface(f: Frame): void {
    const pal = f.pal;
    // foam goes on top of everything under the surface: white by day, at
    // night a dim cyan glow (the water's lightest colour, touched with glow)
    const night: RGB = mix3(pal.ramp[8], pal.glow, 0.3);
    const fc = mix3(pal.foam, night, pal.bio), fa = (1 - 0.4 * pal.bio) / 255;
    const { px, foamAt, foamA } = this;
    for (let n = 0; n < this.foamN; n++) {
      const i = foamAt[n], d = px[i], a = foamA[n] * fa;
      const r = d & 255, g = (d >> 8) & 255, b = (d >> 16) & 255;
      px[i] = (0xff000000 | ((b + (fc[2] - b) * a) << 16) | ((g + (fc[1] - g) * a) << 8) | (r + (fc[0] - r) * a)) >>> 0;
    }
    // rings: raindrops, touches, singing bowls
    for (const g of this.rings) {
      const k = g.life / g.max;
      const e = 1 - (1 - k) * (1 - k); // fast, then slowing
      const r = 0.5 + e * g.r, n = Math.max(4, Math.ceil(r * 6));
      const a = g.a * (1 - k) * Math.min(1, g.life * 8);
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        if (g.glow) this.add(g.x + Math.cos(t) * r, g.y + Math.sin(t) * r, pal.glow, a);
        else this.blend(g.x + Math.cos(t) * r, g.y + Math.sin(t) * r, pal.foam, a);
      }
    }
    // food floating on the water (with a faint shadow), fading as it soaks
    for (const k of this.flakes) {
      const a = Math.min(1, k.life * 4) * Math.min(1, (k.max - k.life) / 3) * (0.8 + 0.2 * Math.sin(k.life * 3 + k.ph));
      this.blend(k.x + 1, k.y + 1, pal.ramp[2], a * 0.3);
      this.blend(k.x, k.y, pal.star, a * 0.9);
    }
    // your finger's wake: flecks of foam, or of light at night
    for (const w of this.wakes) {
      const k = w.life / w.max, a = w.a * (1 - k) * Math.min(1, w.life * 10);
      if (w.glow) { this.add(w.x, w.y, pal.glow, a); continue; }
      this.blend(w.x + 1, w.y + 1, pal.ramp[3], a * 0.35); // its shadow on the sand, so it shows on pale water too
      this.blend(w.x, w.y, pal.foam, a);
    }
    // the plankton you lit: each speck glows, twinkles now and then, and fades
    for (const p of this.glims) {
      const k = p.life / p.max, fade = Math.pow(1 - k, 1.3) * Math.min(1, p.life * 5) * pal.bio;
      const tw = Math.pow(Math.max(0, Math.sin(p.life * 2.6 + p.ph)), 6);
      const a = fade * (0.45 + 0.55 * tw);
      this.add(p.x, p.y, pal.glow, a);
      if (tw > 0.5 && fade > 0.3) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) this.add(p.x + dx, p.y + dy, pal.glow, a * 0.45);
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
