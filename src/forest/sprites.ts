// sprites.ts — the forest's little things seen from straight above, built
// once and then stamped: mushroom caps, flowers, ants, beetles, ladybugs,
// crickets, butterflies, a dragonfly, spiders and falling leaves.
//
// A sprite is a small grid of colour SLOTS (not colours): each thing names
// its slots (a cap's rim, its middle, its highlight, a spot) and the slots
// are coloured from the palette when it's stamped. So the shapes are worked
// out only once (for each size, pose and heading), and the colours still
// glide as the palette changes.
//
// LIGHT comes from the top left, so things that stand up have their bright
// side up and to the left and cast a shadow down and to the right; the
// higher something is (a cap bouncing, a beetle hopping, a butterfly), the
// further its shadow falls.

import { hash } from '../shared/noise';
import { mix, pack, shade, type RGB } from '../shared/colour';
import type { Palette } from './palettes';
import type { Paint } from './paint';
import { leafLit, leafPixel } from './ground';

const TAU = Math.PI * 2;
const EMPTY = 255;

export interface Stamp {
  w: number; h: number;
  ox: number; oy: number;   // where the sprite's centre is on its grid
  slot: Uint8Array;         // per pixel: a colour slot, or EMPTY
  cells: Int32Array;        // the pixels it covers
}

const cache = new Map<string, Stamp>();

/**
 * Build (or fetch) a stamp: `fn(u, v)` is asked about each pixel's centre,
 * measured from the sprite's centre, and answers with a slot (or -1 for
 * nothing there). `r` is how far from the centre it can reach.
 */
export function stamp(key: string, r: number, fn: (u: number, v: number) => number): Stamp {
  let s = cache.get(key);
  if (s) return s;
  const R = Math.ceil(r) + 1, w = R * 2 + 1, h = w;
  const slot = new Uint8Array(w * h).fill(EMPTY);
  const cells: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = fn(x - R, y - R);
    if (k >= 0) { slot[y * w + x] = k; cells.push(y * w + x); }
  }
  s = { w, h, ox: R, oy: R, slot, cells: Int32Array.from(cells) };
  cache.set(key, s);
  return s;
}

/** Colours for a sprite's slots: solid (packed) and, for see-through slots, how see-through. */
export interface Ink { c: Uint32Array; rgb: RGB[]; a: Float32Array }
export function ink(cols: RGB[], alpha?: number[]): Ink {
  return { c: Uint32Array.from(cols.map(pack)), rgb: cols, a: Float32Array.from(cols.map((_, i) => alpha?.[i] ?? 1)) };
}

/** Stamp it at (x, y) (its centre). `fade` < 1 lets the ground show through. */
export function put(p: Paint, s: Stamp, x: number, y: number, k: Ink, fade = 1): void {
  const x0 = Math.round(x) - s.ox, y0 = Math.round(y) - s.oy;
  const { W, H, px } = p;
  for (let n = 0; n < s.cells.length; n++) {
    const i = s.cells[n], sx = x0 + (i % s.w), sy = y0 + ((i / s.w) | 0);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
    const sl = s.slot[i], a = k.a[sl] * fade;
    if (a >= 0.999) px[sy * W + sx] = k.c[sl];
    else p.blend(sx, sy, k.rgb[sl], a);
  }
}

/** Its shadow: the same shape, darkening the ground, `d` pixels down and to the right. */
export function shadowOf(p: Paint, s: Stamp, x: number, y: number, d: number, k: number): void {
  const x0 = Math.round(x + d) - s.ox, y0 = Math.round(y + d * 0.8) - s.oy;
  for (let n = 0; n < s.cells.length; n++) {
    const i = s.cells[n];
    p.tint(x0 + (i % s.w), y0 + ((i / s.w) | 0), -k);
  }
}

/** Does the stamp cover this pixel (for taps)? */
export const covers = (s: Stamp, dx: number, dy: number): boolean => {
  const sx = Math.round(dx) + s.ox, sy = Math.round(dy) + s.oy;
  return sx >= 0 && sy >= 0 && sx < s.w && sy < s.h && s.slot[sy * s.w + sx] !== EMPTY;
};

/** A heading in 16 steps (sprites turn in 16ths of a circle). */
export const dir16 = (a: number): number => (((Math.round((a / TAU) * 16) % 16) + 16) % 16);
const rot = (d: number, u: number, v: number): [number, number] => {
  const a = (d / 16) * TAU, c = Math.cos(a), s = Math.sin(a);
  return [u * c + v * s, -u * s + v * c];   // into the thing's own frame: +x forward
};
const ell = (u: number, v: number, cx: number, cy: number, rx: number, ry: number) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1;
const lightAt = (nx: number, ny: number, nz: number) => -0.55 * nx - 0.62 * ny + 0.56 * nz;

// ---------- mushrooms ----------
/**
 * A mushroom cap from above, radius R: 0 its shaded rim, 1 the cap,
 * 2 its lit side, 3 a spot (fly agarics and puffballs), 4 the gills' shadow
 * (a cap still opening shows a dark edge). Kinds: 0 red with spots,
 * 1 brown with a dark middle, 2 pale with a few spots.
 */
export function cap(kind: number, R: number): Stamp {
  R = Math.max(1, Math.round(R));
  return stamp(`cap${kind}:${R}`, R, (u, v) => {
    const d = Math.hypot(u, v) / (R + 0.35);
    if (d > 1) return -1;
    if (R === 1) return u + v < 0 ? 2 : 1;
    const nz = Math.sqrt(Math.max(0, 1 - d * d));
    const l = lightAt(u / (R + 0.35), v / (R + 0.35), nz);
    if (kind === 1 && Math.hypot(u + 0.3, v + 0.3) < R * 0.3) return 0;
    if ((kind === 0 || kind === 2) && R >= 3) {
      // spots, fixed for each size
      const n = kind === 0 ? 3 + R : 2 + (R >> 1);
      for (let i = 0; i < n; i++) {
        const a = hash(i, R, 31 + kind) * TAU, rr = (0.25 + 0.6 * hash(i, R, 37)) * R;
        if (Math.hypot(u - Math.cos(a) * rr, v - Math.sin(a) * rr) < (R >= 5 ? Math.max(0.9, R * 0.15) : 0.6)) return 3;
      }
    }
    if (d > 0.84) return l > 0.1 ? 1 : 0;
    return l > 0.62 ? 2 : l > 0.05 ? 1 : 0;
  });
}
export const capInk = (pal: Palette, kind: number, glow = 0): Ink => {
  const c = pal.cap[kind];
  const g = (x: RGB) => (glow > 0 ? mix(x, pal.glow, glow) : x);
  return ink([g(c[0]), g(c[1]), g(c[2]), g(pal.spot)]);
};

// ---------- flowers ----------
/**
 * A flower from above: `n` petals, each `L` pixels past the middle (0: a bud),
 * turned by `r` (0–7). Slots: 0 the petals' base, 1 petal, 2 the petal's lit
 * tip, 3 the middle, 4 the middle's shade.
 */
export function flower(n: number, L: number, r: number, eye = 1.2): Stamp {
  L = Math.max(0, Math.round(L * 2) / 2);
  return stamp(`fl${n}:${L}:${r}:${eye}`, L + eye + 1, (u, v) => {
    const d = Math.hypot(u, v);
    if (L < 1) {
      // a bud: a closed knot of petal, its tip lit
      if (d > eye + L + 0.4) return -1;
      return u + v < -0.5 ? 2 : d < 0.7 ? 0 : 1;
    }
    if (d <= eye) return u + v > 0.6 ? 4 : 3;
    const a = Math.atan2(v, u) + (r / 8) * (TAU / n);
    const q = (((a / TAU) * n) % 1 + 1) % 1 - 0.5;    // across the petal: -0.5 … 0.5
    const reach = eye + L * Math.pow(Math.cos(q * Math.PI), 0.55);
    if (d > reach + 0.3) return -1;
    if (Math.abs(q) > 0.44 && d < eye + L * 0.6) return 0;   // the gap between petals, near the middle
    return d > reach - 1 ? 2 : d < eye + 1 ? 0 : 1;
  });
}
export const flowerInk = (pal: Palette, petal: RGB): Ink =>
  ink([shade(petal, -0.34), petal, mix(petal, [255, 255, 255], 0.35), pal.eye, shade(pal.eye, -0.35)]);

// ---------- ants ----------
/**
 * An ant, about 5 px long: a 2 × 2 abdomen, a waist, a thorax and a head,
 * set out along its heading pixel by pixel (turning such a small shape by
 * sampling it smudges it). Slots: 0 body, 1 its sheen, 2 legs (see-through).
 * `f` is the step: the legs swap sides each step.
 */
export function ant(d: number, f: number): Stamp {
  const key = `ant${d}:${f & 1}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const a = (d / 16) * TAU, c = Math.cos(a), sn = Math.sin(a);
  const px = new Map<string, number>();
  const dot = (u: number, v: number, k: number) => {
    const x = Math.round(u * c - v * sn), y = Math.round(u * sn + v * c), id = `${x},${y}`;
    if (!px.has(id) || k < (px.get(id) ?? 9)) px.set(id, k);
  };
  // the abdomen: two by two, its top-left pixel catching the light
  for (const [u, v] of [[-2.2, -0.5], [-2.2, 0.5], [-1.4, -0.5], [-1.4, 0.5]]) dot(u, v, 0);
  dot(0, 0, 0); dot(1.2, 0, 0); dot(2.3, 0, 0);
  const side = f & 1 ? 1 : -1;
  dot(0.6, side * 1.4, 2); dot(-0.4, -side * 1.4, 2); dot(1.6, -side * 1.2, 2);
  const R = 4, w = R * 2 + 1;
  const slot = new Uint8Array(w * w).fill(EMPTY), cells: number[] = [];
  for (const [id, k] of px) {
    const [x, y] = id.split(',').map(Number);
    slot[(y + R) * w + x + R] = k;
  }
  // the sheen: the abdomen pixel furthest up and to the left
  let best = -1, bs = 1e9;
  for (let i = 0; i < slot.length; i++) if (slot[i] === 0) { const x = (i % w) - R, y = Math.floor(i / w) - R, sc = x + y; if (sc < bs && Math.hypot(x + 1.8 * c, y + 1.8 * sn) < 1.2) { bs = sc; best = i; } }
  if (best >= 0) slot[best] = 1;
  for (let i = 0; i < slot.length; i++) if (slot[i] !== EMPTY) cells.push(i);
  const st: Stamp = { w, h: w, ox: R, oy: R, slot, cells: Int32Array.from(cells) };
  cache.set(key, st);
  return st;
}
export const antInk = (pal: Palette): Ink => ink([pal.ant, mix(pal.ant, pal.light, 0.45), pal.ant], [1, 1, 0.55]);

// ---------- beetles ----------
/**
 * A beetle (7 × 5): 0 shell's shade, 1 shell, 2 its sheen, 3 head and legs.
 * Flipped (`up`), its underside and kicking legs.
 */
export function beetle(d: number, up: boolean, f = 0, z = 0): Stamp {
  const sc = 1 + 0.2 * z;
  return stamp(`bt${d}:${up ? 1 : 0}:${f & 1}:${z}`, 5 * sc, (u0, v0) => {
    const [u, v] = rot(d, u0 / sc, v0 / sc);
    if (up) {
      if (ell(u, v, -0.3, 0, 3.1, 2.2)) return Math.abs(v) < 0.6 ? 3 : 0;
      for (const lx of [-1.5, 0, 1.5]) {
        const k = (f + (lx > 0 ? 1 : 0)) & 1;
        if (Math.abs(u - lx - (k ? 0.5 : -0.5)) < 0.5 && Math.abs(Math.abs(v) - 3) < 0.6) return 3;
      }
      return -1;
    }
    if (ell(u, v, -0.4, 0, 3.2, 2.3)) {
      if (Math.abs(v) < 0.45 && u < 1.8) return 0;              // where the wing cases meet
      const nz = Math.sqrt(Math.max(0, 1 - ((u + 0.4) / 3.2) ** 2 - (v / 2.3) ** 2));
      const [wx, wy] = rot(-d, (u + 0.4) / 3.2, v / 2.3);      // its surface, back in the picture's frame
      const l = lightAt(wx, wy, nz);
      return l > 0.6 ? 2 : l > 0.05 ? 1 : 0;
    }
    if (ell(u, v, 3.1, 0, 0.9, 1.1)) return 3;                 // the head
    for (const lx of [-1.6, -0.1, 1.4]) if (Math.abs(u - lx) < 0.5 && Math.abs(Math.abs(v) - 2.7) < 0.5) return 3;
    return -1;
  });
}
export const beetleInk = (pal: Palette): Ink => ink([pal.beetle[0], pal.beetle[1], pal.beetle[2], pal.ant]);

// ---------- ladybugs ----------
/** A ladybug (5 × 5): 0 red, 1 black (spots, head), 2 a glint, 3 its wings when they're out (see-through). */
export function ladybug(d: number, open: boolean, z = 0): Stamp {
  const sc = 1.2 + 0.25 * z;
  return stamp(`lb${d}:${open ? 1 : 0}:${z}`, 6 * sc, (u0, v0) => {
    const [u, v] = rot(d, u0 / sc, v0 / sc);
    if (ell(u, v, 2, 0, 0.9, 1.4)) return 1;
    if (open) {
      if (ell(u, v, -0.6, -2.3, 1.6, 1.4) || ell(u, v, -0.6, 2.3, 1.6, 1.4)) return 0;    // the shell halves, lifted
      if (ell(u, v, -2.2, -1.8, 2.6, 1.4) || ell(u, v, -2.2, 1.8, 2.6, 1.4)) return 3;   // the wings
      if (ell(u, v, -0.2, 0, 1.9, 0.9)) return 1;
      return -1;
    }
    if (!ell(u, v, -0.3, 0, 2.5, 2.3)) return -1;
    if (Math.abs(v) < 0.35 && u < 1.3) return 1;
    for (const [sx, sy] of [[0.6, 1.1], [0.6, -1.1], [-1.2, 1.2], [-1.2, -1.2]]) if (Math.hypot(u - sx, v - sy) < 0.6) return 1;
    const [wx, wy] = rot(-d, u, v);
    return wx < -0.6 && wy < -0.6 && wx + wy > -2.6 ? 2 : 0;
  });
}
export const ladyInk = (pal: Palette): Ink => ink([pal.lady[0], pal.lady[1], mix(pal.lady[0], [255, 255, 255], 0.6), pal.web], [1, 1, 1, 0.45]);

// ---------- crickets ----------
/** A cricket (8 long): 0 its shade, 1 its back, 2 legs and feelers. `jump`: its legs pushed out behind. */
export function cricket(d: number, jump: boolean, z = 0): Stamp {
  const sc = 1 + 0.2 * z;
  return stamp(`cr${d}:${jump ? 1 : 0}:${z}`, 7 * sc, (u0, v0) => {
    const [u, v] = rot(d, u0 / sc, v0 / sc);
    if (ell(u, v, 0, 0, 3.4, 1.15)) return v < -0.2 ? 1 : 0;
    if (ell(u, v, 3.6, 0, 0.8, 0.9)) return 0;
    // the big back legs: folded beside the body, or kicked out behind
    if (jump) { if (Math.abs(v) > 0.8 && Math.abs(v) < 2 && u < -2.5 && u > -6) return 2; }
    else if (Math.abs(Math.abs(v) - 1.6) < 0.5 && u > -3 && u < 1) return 2;
    // feelers, long and thin, swept back a little
    if (u > 4.2 && u < 7 && Math.abs(Math.abs(v) - (u - 4.2) * 0.45) < 0.4) return 2;
    return -1;
  });
}
export const cricketInk = (pal: Palette): Ink => ink([pal.cricket[0], pal.cricket[1], shade(pal.cricket[0], -0.4)]);

// ---------- butterflies and the dragonfly ----------
/**
 * A butterfly from above, wings `f` (0 open … 3 shut, side on). Slots:
 * 0 wing, 1 its pale markings, 2 body, 3 the wings' dark edge.
 */
export function butterfly(d: number, f: number): Stamp {
  const open = [1, 0.7, 0.38, 0.12][f & 3], sc = 1.3;
  return stamp(`bf${d}:${f & 3}`, 6 * sc, (u0, v0) => {
    const [u, v] = rot(d, u0 / sc, v0 / sc);
    if (Math.abs(v) < 0.55 && u > -2.6 && u < 2.4) return 2;
    const av = Math.abs(v) / open;
    // fore wings (bigger, forward) and hind wings
    const fore = ell(u, av, 0.8, 2.3, 1.9, 2.3), hind = ell(u, av, -1.4, 1.8, 1.5, 1.7);
    if (!fore && !hind) return -1;
    if (open < 0.3) return 3;
    if (ell(u, av, 1.4, 3.2, 0.7, 0.7)) return 1;
    const edge = fore ? !ell(u, av, 0.8, 2.3, 1.2, 1.6) : !ell(u, av, -1.4, 1.8, 0.9, 1.1);
    return edge ? 3 : 0;
  });
}
export const butterflyInk = (pal: Palette, c: RGB = pal.wing[0]): Ink => ink([c, pal.wing[1], pal.ant, shade(c, -0.45)]);

/** The dragonfly (11 long): 0 body, 1 its glint, 2 wings (see-through), 3 eyes. */
export function dragonfly(d: number, f: number): Stamp {
  return stamp(`df${d}:${f & 1}`, 7, (u0, v0) => {
    const [u, v] = rot(d, u0, v0);
    if (ell(u, v, 3.6, 0, 1, 1.3)) return 3;
    if (Math.abs(v) < 0.6 && u > -6.5 && u < 3) return u > 0 && v < 0 ? 1 : 0;
    const sweep = f & 1 ? 0.5 : -0.3;
    if (ell(u, Math.abs(v), 1.4 + sweep * 0.5, 3.2, 1, 3) || ell(u, Math.abs(v), -0.8 - sweep * 0.5, 3, 0.9, 2.8)) return 2;
    return -1;
  });
}
export const dragonInk = (pal: Palette): Ink => ink([pal.wing[2], mix(pal.wing[2], [255, 255, 255], 0.55), mix(pal.web, pal.wing[2], 0.2), shade(pal.wing[2], -0.5)], [1, 1, 0.38, 1]);

// ---------- the spider ----------
/** A small spider (it waits): 0 body, 1 its markings, 2 legs. */
export function spider(f: number): Stamp {
  return stamp(`sp${f & 1}`, 5, (u, v) => {
    if (ell(u, v, 0, 1, 1.6, 1.8)) return Math.abs(u) < 0.5 && v > 0.6 && v < 2 ? 1 : 0;
    if (ell(u, v, 0, -1.3, 1, 0.9)) return 0;
    for (let i = 0; i < 4; i++) {
      const a = (-0.95 + i * 0.6) + (f & 1 ? 0.08 : 0), L = i === 0 || i === 3 ? 4 : 3.4;
      for (const sx of [-1, 1]) {
        const dx = sx * Math.cos(a), dy = Math.sin(a);
        const tt = u * sx * Math.cos(a) + (v + 1.1) * dy;
        if (tt > 1 && tt < L && Math.abs(-(u) * dy * sx + (v + 1.1) * dx * sx) < 0.42) return 2;
      }
    }
    return -1;
  });
}
export const spiderInk = (pal: Palette): Ink => ink([pal.ant, mix(pal.cap[2][2], pal.ant, 0.3), shade(pal.ant, 0.18)]);

// ---------- falling leaves ----------
/** A falling leaf, the same as those lying on the floor (`kind` beech, oak or chestnut), `L` long,
 *  turned to `d`: 0 its veins and shaded edge, 1 leaf, 2 its lit half, 3 the lit edge. */
export function leaf(d: number, L: number, kind: number): Stamp {
  L = Math.max(4, Math.round(L));
  const a = (d / 16) * TAU;
  return stamp(`lf${d}:${L}:${kind}`, L * 1.3 + 1, (u0, v0) => {
    const [u, v] = rot(d, u0, v0);
    const k = leafPixel(u, v, L, kind);
    if (k < 0) return -1;
    if (k === 0) return 0;
    const lit = leafLit(v, a);
    return k === 2 ? (lit ? 3 : 0) : lit ? 2 : 1;
  });
}
export const leafInk = (pal: Palette, kind: number): Ink => {
  const c = pal.litter[kind % pal.litter.length];
  return ink([c[0], c[1], c[2], mix(c[2], pal.light, 0.3)]);
};
