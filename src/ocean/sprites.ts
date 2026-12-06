// sprites.ts — the reef's still things, drawn pixel by pixel: coral heads and
// rocks (built once, then stamped), and kelp (drawn fresh each frame, as it
// sways).
//
// LIGHT. Everything is lit from the top-left. A sprite is built on a small
// grid: for each pixel we work out which way the surface there faces (a
// branch is a rounded tube, a rock a lumpy dome) and give it one of four
// shades of its colour (highlight, light, mid, shadow). A few pixels are
// special: pale tips, and dark grooves (a brain coral's maze, a crack).
//
// GROWING. Each pixel also has the moment (0–1 of its growth) it appears,
// counted from the base outward with a little noise, so a coral spreads from
// a bud with a natural, uneven edge.
//
// SHADOW. What stands up casts a short shadow on the sand, down and to the
// right (away from the light).

import { fbm, hash } from '../shared/noise';
import { shade, type Palette, type RGB } from './palettes';

/** What a sprite draws onto (the scene, or a gallery plate). */
export interface Paint {
  blend(x: number, y: number, c: RGB, a: number): void;
  add(x: number, y: number, c: RGB, a: number): void;
  darken(x: number, y: number, k: number): void;
}

const TAU = Math.PI * 2;
// the light: from the top-left and above (x right, y down, z toward us)
const LX = -0.55, LY = -0.62, LZ = 0.56;

/** A pixel's shade for a surface facing (nx, ny, nz): 0 highlight, 1 light, 2 mid, 3 shadow. */
export function toneOf(nx: number, ny: number, nz: number): number {
  const i = nx * LX + ny * LY + nz * LZ;
  return i >= 0.74 ? 0 : i >= 0.48 ? 1 : i >= 0.12 ? 2 : 3;
}

export const TIP = 4;     // a pale growing tip
export const GROOVE = 5;  // a dark groove, crack or opening
const EMPTY = 255;

export interface Sprite {
  w: number; h: number;   // the grid
  cx: number; cy: number; // where the anchor (the base) is on it
  tone: Uint8Array;       // per pixel: a shade (0–3), TIP, GROOVE, or EMPTY
  birth: Float32Array;    // per pixel: the growth (0–1) at which it appears
  lift: number;           // how far its shadow falls (it stands this tall): 1–3
  // worked out when first drawn: the pixels it covers, and its shadow at the last growth drawn
  cells?: Int32Array;
  shadow?: { g: number; k: number; o: number; at: Int32Array; dark: Float32Array };
}

/** The pixels a sprite covers (as grid indices), worked out once. */
function cellsOf(s: Sprite): Int32Array {
  if (!s.cells) {
    const out: number[] = [];
    for (let k = 0; k < s.tone.length; k++) if (s.tone[k] !== EMPTY) out.push(k);
    s.cells = Int32Array.from(out);
  }
  return s.cells;
}

/**
 * A sprite's colours: four shades lit from the top-left, then a pale tip and a
 * dark groove. At night (bio → 1) the light parts are paler only a little, so
 * a coral glows softly instead of shining white.
 */
export function tones(base: RGB, bio = 0): RGB[] {
  const n = 1 - 0.6 * bio;
  return [shade(base, 0.34 * n), shade(base, 0.13 * n), base, shade(base, -0.3), shade(base, 0.55 * (1 - 0.75 * bio)), shade(base, -0.52)];
}

/** A rock's colours, from the palette's four rock shades; its cracks a little darker than its shade. */
export function rockTones(pal: Palette): RGB[] {
  return [...pal.rock, pal.rock[0], shade(pal.rock[3], -0.18)];
}

/** A grid for a sprite reaching `r` pixels from its anchor (with room for the shadow). */
function grid(r: number, lift: number): Sprite {
  const R = Math.ceil(r) + 1;
  const w = R * 2 + 1, h = R * 2 + 1;
  return { w, h, cx: R, cy: R, tone: new Uint8Array(w * h).fill(EMPTY), birth: new Float32Array(w * h).fill(9), lift };
}

/** The first pixel to appear (a bud): the anchor, if the sprite covers it. */
function bud(sp: Sprite): void {
  const k = sp.cy * sp.w + sp.cx;
  if (sp.tone[k] !== EMPTY) sp.birth[k] = 0;
}

/**
 * Its shadow on the sand: down and to the right, softer further out; and,
 * by `o` (0–1: in daylight, against the bright sand), a darker pixel all
 * round its edge, lighter on the lit top-left side. Draw every shadow before
 * any sprite. (Worked out again only when the growth has moved on a step, or
 * the light has changed by a step; a grown sprite's shadow is worked out once.)
 */
export function drawShadow(p: Paint, s: Sprite, x: number, y: number, g: number, k = 1, o = 0): void {
  const { w, h, cx, cy, birth, lift } = s;
  g = g >= 1 ? 1 : Math.round(g * 30) / 30; // while it grows, the shadow keeps up in small steps
  o = Math.round(o * 10) / 10;
  const W2 = w + lift + 1; // the shadow's grid: one pixel more on the left and at the top, for the edge
  let sh = s.shadow;
  if (!sh || sh.g !== g || sh.k !== k || sh.o !== o) {
    const on = (i: number, j: number) => i >= 0 && j >= 0 && i < w && j < h && birth[j * w + i] <= g;
    const at: number[] = [], dark: number[] = [];
    for (let j = -1; j < h + lift; j++) {
      for (let i = -1; i < w + lift; i++) {
        if (on(i, j)) continue;
        // straight down-right of the sprite: darker the closer; to the side: a soft edge
        let d = 0;
        for (let q = 1; q <= lift && !d; q++) if (on(i - q, j - q)) d = lift > 2 ? 0.4 : 0.34 - (q - 1) * 0.06;
        if (!d && (on(i - 1, j) || on(i, j - 1))) d = 0.14;
        // the edge: below and right of the sprite at least this dark, above and left a little less
        if (o > 0) {
          if (on(i - 1, j) || on(i, j - 1)) d = Math.max(d, 0.32 * o);
          else if (on(i + 1, j) || on(i, j + 1)) d = Math.max(d, 0.2 * o);
        }
        if (d) { at.push((j + 1) * W2 + i + 1); dark.push(1 - d * k); }
      }
    }
    sh = s.shadow = { g, k, o, at: Int32Array.from(at), dark: Float32Array.from(dark) };
  }
  const x0 = Math.round(x) - cx - 1, y0 = Math.round(y) - cy - 1;
  for (let n = 0; n < sh.at.length; n++) {
    const a = sh.at[n], j = (a / W2) | 0;
    p.darken(x0 + a - j * W2, y0 + j, sh.dark[n]);
  }
}

/**
 * The sprite itself, grown to `g`: each pixel in its shade; the newest growth
 * is pale. At night (glow > 0) the tips glow softly.
 */
export function drawSprite(p: Paint, s: Sprite, x: number, y: number, g: number, cols: RGB[], a = 1, glow?: RGB, glowK = 0): void {
  const { w, cx, cy, tone, birth } = s;
  const x0 = Math.round(x) - cx, y0 = Math.round(y) - cy;
  const cells = cellsOf(s), glows = !!glow && glowK > 0;
  for (let n = 0; n < cells.length; n++) {
    const k = cells[n], b = birth[k];
    if (b > g) continue;
    const t = tone[k], j = (k / w) | 0, i = k - j * w;
    p.blend(x0 + i, y0 + j, g < 1 && g - b < 0.05 ? cols[TIP] : cols[t], a);
    if (t === TIP && glows) p.add(x0 + i, y0 + j, glow!, glowK);
  }
}

// ---------- coral ----------

/**
 * Branching (staghorn) coral, seen from above: three or four arms from the
 * middle, each forking twice, every tip split in a little Y. The arms are
 * rounded tubes (lit on their top-left side), thinning toward the pale tips.
 */
export function branchCoral(r: () => number, seed: number, k = 1): Sprite {
  interface Seg { x0: number; y0: number; dx: number; dy: number; len: number; r0: number; r1: number; d0: number; tip: boolean }
  const segs: Seg[] = [];
  const RAD = [1.55, 1.1, 0.72, 0.5];
  const add = (x: number, y: number, a: number, len: number, depth: number, d0: number) => {
    const dx = Math.cos(a), dy = Math.sin(a);
    segs.push({ x0: x, y0: y, dx, dy, len, r0: RAD[depth], r1: RAD[Math.min(3, depth + 1)], d0, tip: depth === 3 });
    const x1 = x + dx * len, y1 = y + dy * len;
    if (depth < 2) {
      const spread = 0.4 + r() * 0.28;
      add(x1, y1, a - spread, len * (0.66 + r() * 0.12), depth + 1, d0 + len);
      add(x1, y1, a + spread * (0.8 + r() * 0.4), len * (0.66 + r() * 0.12), depth + 1, d0 + len);
    } else if (depth === 2) {
      for (const side of [-1, 1]) add(x1, y1, a + side * (0.5 + r() * 0.2), 1.3 + r() * 0.5, 3, d0 + len); // the forked tip
    }
  };
  const arms = 3 + Math.floor(r() * 2), a0 = r() * TAU;
  for (let i = 0; i < arms; i++) add(0, 0, a0 + (i / arms) * TAU + (r() - 0.5) * 0.7, (3.6 + r() * 1.6) * k, 0, 0);
  const reach = Math.max(...segs.map(s => Math.hypot(s.x0 + s.dx * s.len, s.y0 + s.dy * s.len)));
  const maxD = Math.max(...segs.map(s => s.d0 + s.len));
  const sp = grid(reach + 1, 2);
  for (let j = 0; j < sp.h; j++) {
    for (let i = 0; i < sp.w; i++) {
      const px = i - sp.cx, py = j - sp.cy;
      let best: Seg | null = null, bq = 1, bt = 0, bx = 0, by = 0;
      for (const s of segs) {
        const t = Math.max(0, Math.min(s.len, (px - s.x0) * s.dx + (py - s.y0) * s.dy));
        const ox = px - (s.x0 + s.dx * t), oy = py - (s.y0 + s.dy * t);
        const rad = s.r0 + (s.r1 - s.r0) * (t / s.len);
        const q = Math.hypot(ox, oy) / rad;
        if (q <= 1 && q < bq) { bq = q; best = s; bt = t; bx = ox; by = oy; }
      }
      if (!best) continue;
      const k = j * sp.w + i;
      // a rounded tube: the surface faces out from its middle line, and up
      const m = Math.hypot(bx, by) || 1;
      const nx = (bx / m) * bq, ny = (by / m) * bq, nz = Math.sqrt(Math.max(0, 1 - bq * bq));
      sp.tone[k] = best.tip || (best.r1 === RAD[3] && bt > best.len * 0.75) ? TIP : toneOf(nx, ny, nz);
      sp.birth[k] = Math.min(1, ((best.d0 + bt) / maxD) * 0.9 + hash(i, j, seed) * 0.1);
    }
  }
  bud(sp);
  return sp;
}

/**
 * Brain coral: a low dome, lit from the top-left, its surface folded into a
 * maze of winding grooves. It grows outward from the middle.
 */
export function brainCoral(r: () => number, R: number, seed: number): Sprite {
  const sp = grid(R * 1.15, 2);
  const ph = [r() * TAU, r() * TAU], rot = r() * TAU, cr = Math.cos(rot), sr = Math.sin(rot);
  const radius = (a: number) => R * (1 + 0.08 * Math.sin(3 * a + ph[0]) + 0.05 * Math.sin(5 * a + ph[1]));
  for (let j = 0; j < sp.h; j++) {
    for (let i = 0; i < sp.w; i++) {
      const px = i - sp.cx, py = j - sp.cy;
      const rad = radius(Math.atan2(py, px)) + (hash(i, j, seed) - 0.5) * 0.6;
      const q = Math.hypot(px, py) / rad;
      if (q > 1) continue;
      const k = j * sp.w + i;
      const nx = (px / rad) * 0.92, ny = (py / rad) * 0.92;
      sp.tone[k] = toneOf(nx, ny, Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)));
      // the maze: stripes about three pixels apart, bent by noise into winding valleys
      const u = px * cr + py * sr;
      const w = u * 0.4 + fbm(i * 0.3, j * 0.3, seed, 2) * 3.4;
      if (q < 0.88 && w - Math.floor(w) < 0.34) sp.tone[k] = GROOVE;
      sp.birth[k] = Math.min(1, q * 0.88 + hash(i, j, seed + 1) * 0.12);
    }
  }
  bud(sp);
  return sp;
}

/**
 * Sea fan: flat and lacy, ribs spreading from a short stem and joined by
 * rings, with the sand showing through the holes; the growing rim is pale.
 */
export function fanCoral(r: () => number, len: number, seed: number): Sprite {
  const sp = grid(len + 1, 1);
  const a0 = r() * TAU, span = 0.8 + r() * 0.15, ribs = 6;
  for (let j = 0; j < sp.h; j++) {
    for (let i = 0; i < sp.w; i++) {
      const px = i - sp.cx, py = j - sp.cy, rad = Math.hypot(px, py);
      const da = Math.atan2(Math.sin(Math.atan2(py, px) - a0), Math.cos(Math.atan2(py, px) - a0));
      const edge = len * (0.92 + 0.08 * Math.cos(da * 3)) + (hash(i, j, seed) - 0.5) * 0.8;
      if (rad > edge || Math.abs(da) > span + 0.12) continue;
      const k = j * sp.w + i;
      // nearest rib, as a distance in pixels across it
      const ra = Math.round(((da + span) / (2 * span)) * (ribs - 1)), ribA = -span + (ra / (ribs - 1)) * 2 * span;
      const onRib = rad * Math.abs(Math.sin(da - ribA)) < 0.55 && Math.abs(da) <= span + 0.05;
      const ring = rad / 3.2, onRing = Math.abs(ring - Math.round(ring)) * 3.2 < 0.5 && Math.round(ring) > 0 && hash(i, j, seed + 2) > 0.12;
      const stem = rad < 1.6;
      if (!onRib && !onRing && !stem) continue;
      sp.tone[k] = stem ? 3 : rad > edge - 1.1 ? TIP : onRib ? (da < 0 ? 1 : 2) : 2;
      sp.birth[k] = Math.min(1, (rad / len) * 0.9 + hash(i, j, seed + 1) * 0.1);
    }
  }
  bud(sp);
  return sp;
}

/**
 * Table coral: a flat plate on a short stalk, standing off the sand, so its
 * shadow falls further. Fine ridges run out from the middle; the edge toward
 * the light is lit, the far edge in shade, and the growing rim is pale.
 */
export function tableCoral(r: () => number, R: number, seed: number): Sprite {
  const sp = grid(R * 1.1, 3);
  const ry = 0.78 + r() * 0.15, rot = r() * TAU, cr = Math.cos(rot), sr = Math.sin(rot), ph = r() * TAU;
  for (let j = 0; j < sp.h; j++) {
    for (let i = 0; i < sp.w; i++) {
      const px = i - sp.cx, py = j - sp.cy;
      const u = px * cr + py * sr, v = -px * sr + py * cr;
      const a = Math.atan2(py, px);
      const d = Math.hypot(u / R, v / (R * ry)) * (1 + 0.06 * Math.sin(4 * a + ph)) + (hash(i, j, seed) - 0.5) * 0.08;
      if (d > 1) continue;
      const k = j * sp.w + i;
      const facing = (px * LX + py * LY) / (Math.hypot(px, py) || 1);
      // the top: fine branchlets radiating from the middle, light ridges with darker gaps between
      const rib = Math.sin(a * 9 + ph + d * 2.2);
      let t = d < 0.18 ? 1 : rib > 0.45 ? 0 : rib < -0.35 ? 2 : 1;
      // the rim: lit toward the light, the far edge in shade (its underside shows), pale growing tips all round
      if (d > 0.78 && facing < -0.25) t = 3;
      else if (d > 0.82 && facing > 0.3) t = 0;
      if (d > 0.9 && hash(i, j, seed + 3) > 0.45) t = TIP;
      sp.tone[k] = t;
      sp.birth[k] = Math.min(1, d * 0.9 + hash(i, j, seed + 1) * 0.1);
    }
  }
  bud(sp);
  return sp;
}

/**
 * Tube coral: a cluster of upright tubes, each a round wall lit on its
 * top-left with a dark round opening. They come up one after another.
 */
export function tubeCoral(r: () => number, R: number, seed: number): Sprite {
  const tubes: { x: number; y: number; rr: number }[] = [];
  const n = 4 + Math.floor(r() * 3);
  for (let tries = 0; tubes.length < n && tries < 200; tries++) {
    const a = r() * TAU, d = tubes.length ? r() * R : 0, rr = 1.4 + r() * 0.8;
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    if (tubes.every(t => Math.hypot(t.x - x, t.y - y) > t.rr + rr + 0.6)) tubes.push({ x, y, rr });
  }
  const sp = grid(R + 3, 2);
  for (let j = 0; j < sp.h; j++) {
    for (let i = 0; i < sp.w; i++) {
      const px = i - sp.cx, py = j - sp.cy;
      for (let t = 0; t < tubes.length; t++) {
        const tb = tubes[t], dx = px - tb.x, dy = py - tb.y, d = Math.hypot(dx, dy);
        if (d > tb.rr + 0.5) continue;
        const k = j * sp.w + i, q = Math.min(1, d / (tb.rr + 0.5));
        const open = d < tb.rr * 0.55;
        sp.tone[k] = open ? GROOVE : toneOf((dx / (d || 1)) * q * 0.85, (dy / (d || 1)) * q * 0.85, 0.55);
        sp.birth[k] = Math.min(1, (t / tubes.length) * 0.75 + (open ? 0.2 : q * 0.12) + hash(i, j, seed) * 0.05);
        break;
      }
    }
  }
  bud(sp);
  return sp;
}

/** An anemone's foot and mouth (its tentacles are drawn live, as they sway). */
export function anemoneDisc(): Sprite {
  const sp = grid(2, 1);
  for (let j = 0; j < sp.h; j++) {
    for (let i = 0; i < sp.w; i++) {
      const px = i - sp.cx, py = j - sp.cy, d = Math.hypot(px, py);
      if (d > 1.6) continue;
      const k = j * sp.w + i;
      sp.tone[k] = d < 0.5 ? GROOVE : px + py < 0 ? 1 : 2;
      sp.birth[k] = d < 0.5 ? 0.3 : 0;
    }
  }
  return sp;
}

/**
 * An anemone's tentacles: an outer ring of long ones and an inner ring of
 * short ones, each waving on its own beat, the side toward the light paler,
 * the tips pale (and at night softly glowing), with a little shadow.
 */
export function drawTentacles(p: Paint, x: number, y: number, g: number, t: number, rot: number, gust: number, cols: RGB[], a = 1, glow?: RGB, glowK = 0): void {
  x = Math.round(x); y = Math.round(y);
  const rings: [number, number, number][] = [[12, 4.2, 0], [8, 2.4, 0.4]]; // count, length, angle offset
  const pts: [number, number, number][] = [];
  for (const [n, L, off] of rings) {
    const len = L * g;
    for (let i = 0; i < n; i++) {
      const an = ((i + off) / n) * TAU + rot + Math.sin(t * 1.3 + i) * 0.3 + gust * 0.4;
      for (let k = 1; k <= len; k++) {
        const bend = Math.sin(t * 1.8 + i * 0.7 - k * 0.6) * 0.3;
        const px = x + Math.cos(an + bend) * (1.2 + k), py = y + Math.sin(an + bend) * (1.2 + k);
        const lit = Math.cos(an) * LX + Math.sin(an) * LY;
        pts.push([px, py, k > len - 1 ? TIP : L < 3 ? 0 : lit > 0.2 ? 1 : 2]);
      }
    }
  }
  for (const [px, py] of pts) p.darken(px + 1, py + 1, 0.86);
  for (const [px, py, c] of pts) {
    p.blend(px, py, cols[c], a);
    if (c === TIP && glow && glowK > 0) p.add(px, py, glow, glowK);
  }
}

export type CoralKind = 'branch' | 'brain' | 'fan' | 'table' | 'tube' | 'anemone';

/** A coral head of a kind, its size and shape varying a little from head to head. */
export function coralSprite(kind: CoralKind, r: () => number, k = 1): Sprite {
  const seed = Math.floor(r() * 1e6);
  switch (kind) {
    case 'branch': return branchCoral(r, seed, k);
    case 'brain': return brainCoral(r, (5 + r() * 1.6) * k, seed);
    case 'fan': return fanCoral(r, (10 + r() * 2.5) * k, seed);
    case 'table': return tableCoral(r, (6.5 + r() * 1.6) * k, seed);
    case 'tube': return tubeCoral(r, (3.5 + r() * 1.2) * k, seed);
    default: return anemoneDisc();
  }
}

// ---------- rocks ----------

/**
 * A rock on the sand: a lumpy dome with an irregular outline, its top-left
 * edge catching the light, its far side in shade, the surface mottled, and a
 * few cracks running in from the edge.
 */
export function rockSprite(r: () => number, R: number, seed: number): Sprite {
  const sp = grid(R * 1.3, 2);
  const ph = [r() * TAU, r() * TAU, r() * TAU];
  const radius = (a: number) => R * (1 + 0.1 * Math.sin(2 * a + ph[0]) + 0.09 * Math.sin(3 * a + ph[1]) + 0.06 * Math.sin(5 * a + ph[2]));
  // a height for every pixel (0 outside): a dome, flattened on top
  const H = new Float32Array(sp.w * sp.h);
  for (let j = 0; j < sp.h; j++) {
    for (let i = 0; i < sp.w; i++) {
      const px = i - sp.cx, py = j - sp.cy;
      const q = Math.hypot(px, py) / (radius(Math.atan2(py, px)) + (hash(i, j, seed) - 0.5) * 0.9);
      if (q < 1) H[j * sp.w + i] = Math.pow(1 - q * q, 0.45) * (0.85 + 0.3 * fbm(i * 0.35, j * 0.35, seed, 2));
    }
  }
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= sp.w || j >= sp.h ? 0 : H[j * sp.w + i]);
  for (let j = 0; j < sp.h; j++) {
    for (let i = 0; i < sp.w; i++) {
      const k = j * sp.w + i;
      if (!H[k]) continue;
      // which way it faces, from the slope of the height around it
      const gx = (at(i + 1, j) - at(i - 1, j)) * R * 0.55, gy = (at(i, j + 1) - at(i, j - 1)) * R * 0.55;
      const n = Math.hypot(gx, gy, 1);
      let t = toneOf(-gx / n, -gy / n, 1 / n);
      // mottling: patches a shade lighter or darker (never on the lit rim or in the shade)
      const m = fbm(i * 0.5, j * 0.5, seed + 3, 2);
      if (t === 1 || t === 2) t = Math.max(1, Math.min(2, t + (m > 0.6 ? -1 : m < 0.4 ? 1 : 0)));
      sp.tone[k] = t;
      sp.birth[k] = 0;
    }
  }
  // cracks: thin wandering lines in from the edge, one pixel at a time
  const cracks = 1 + Math.floor(r() * 2);
  for (let c = 0; c < cracks; c++) {
    const a = r() * TAU;
    let x = Math.cos(a) * radius(a) * 0.9, y = Math.sin(a) * radius(a) * 0.9;
    let dir = a + Math.PI + (r() - 0.5) * 0.7, last = -1;
    for (let s = 0, n = Math.round(R * (0.5 + r() * 0.3)) * 2; s < n; s++) {
      const i = Math.round(x) + sp.cx, j = Math.round(y) + sp.cy, k = j * sp.w + i;
      if (k !== last) {
        if (sp.tone[k] === EMPTY) { if (s > 2) break; } else {
          sp.tone[k] = GROOVE;
          const below = k + sp.w + 1; // the crack's far lip catches the light
          if (sp.tone[below] !== EMPTY && sp.tone[below] !== GROOVE && sp.tone[below] > 1) sp.tone[below] = 1;
        }
        last = k;
      }
      dir += (r() - 0.5) * 0.5;
      x += Math.cos(dir) * 0.5; y += Math.sin(dir) * 0.5;
    }
  }
  return sp;
}

// ---------- kelp ----------

/** How the water moves the plants this frame. */
export interface Sway { t: number; om: number; sway: number; flowA: number; flowK: number; gustX: number; gustY: number }

const mixRGB = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

// ---------- swaying in segments ----------
//
// A strand is walked a pixel at a time from its base. Each segment bends a
// little off the strand's lean by an angle that follows a sine running up the
// strand (so a ripple travels along it). The sine is stepped by rotation, and
// the bend's cos/sin come from short series (the bend stays under ~1.2 rad),
// so a segment costs no trig calls.

/** How far along the ripple each segment is. */
const RIP = 0.38, RC = Math.cos(RIP), RS = Math.sin(RIP);
/** Shades of one colour from the water's colour at the base (u 0) to itself (u 1), in LUT steps. */
const LUT = 15;

/** The lean of a strand as a unit vector: its own way, with the current and with any gust. */
function leanOf(b: Blade, f: Sway, lean: number, out: number[]): void {
  const dx = Math.cos(b.ang) * (1 - lean) + Math.cos(f.flowA) * lean * (0.4 + f.flowK) + f.gustX;
  const dy = Math.sin(b.ang) * (1 - lean) + Math.sin(f.flowA) * lean * (0.4 + f.flowK) + f.gustY;
  const m = Math.hypot(dx, dy) || 1;
  out[0] = dx / m; out[1] = dy / m;
}

/**
 * Walks one strand: calls seg(x, y, cx, cy, k, u) at each of its len segments,
 * (cx, cy) the segment's direction, u 0 at the base … 1 at the tip.
 */
function walk(x: number, y: number, len: number, lx: number, ly: number, amp: number, ph: number,
  seg: (x: number, y: number, cx: number, cy: number, k: number, u: number) => void): void {
  let s = Math.sin(ph), c = Math.cos(ph);
  for (let k = 0; k < len; k++) {
    const u = (k + 1) / len;
    const e = amp * s * (0.3 + u), e2 = e * e;
    const ce = 1 - e2 * (0.5 - e2 * (1 / 24 - e2 / 720)), se = e * (1 - e2 * (1 / 6 - e2 / 120));
    const cx = lx * ce - ly * se, cy = ly * ce + lx * se;
    x += cx * 1.1; y += cy * 1.1;
    seg(x, y, cx, cy, k, u);
    const s2 = s * RC - c * RS; c = c * RC + s * RS; s = s2;
  }
}

/** A colour in LUT+1 steps, from mixed toward the water (by k at u 0) to itself at u 1. */
function ramp(c: RGB, deep: RGB, k: number): RGB[] {
  const out: RGB[] = [];
  for (let q = 0; q <= LUT; q++) out.push(mixRGB(c, deep, (1 - q / LUT) * k));
  return out;
}

const L = [0, 0];

/**
 * Kelp, rising from a holdfast on the sand toward the surface: each strand a
 * stalk that sways in segments (a ripple runs up it), with wide blades on
 * alternate sides, small round floats at the blades near the top, and a
 * spray of blades where it reaches the surface. Dark and bluish at the base,
 * brighter toward the top.
 */
export function drawKelp(p: Paint, x0: number, y0: number, strands: Blade[], g: number, f: Sway, pal: Palette, a = 1): void {
  const deep = pal.ramp[2];
  const [k0, k1] = pal.kelp;
  const n = 1 - 0.45 * pal.bio; // at night the pale parts stay dim
  const stalkLo = shade(k0, -0.35), bladeHi = shade(k1, 0.3 * n), bladeLo = mixRGB(k0, k1, 0.45);
  const float = shade(k1, 0.5 * n), floatShade = shade(k0, -0.2);
  // the deeper part of the plant takes on the water's colour
  const stalk: RGB[] = [], T = 0.38;
  for (let q = 0; q <= LUT; q++) stalk.push(mixRGB(mixRGB(stalkLo, k0, q / LUT), deep, (1 - q / LUT) * T));
  const thick = ramp(stalkLo, deep, T), blade = ramp(k1, deep, T), hi = ramp(bladeHi, deep, T), lo = ramp(bladeLo, deep, T);
  const amp = f.sway;
  for (const st of strands) {
    const x = x0 + st.dx, y = y0 + st.dy;
    const len = Math.round(st.len * g * (0.5 + 0.5 * g));
    if (len < 1) continue;
    // the holdfast
    const h = thick[0];
    p.blend(x - 1, y, h, a); p.blend(x, y, h, a); p.blend(x + 1, y, h, a); p.blend(x, y + 1, h, a);
    leanOf(st, f, 0.65, L);
    walk(x, y, len, L[0], L[1], amp, f.t * f.om + st.ph, (x, y, cx, cy, k, u) => {
      const q = Math.round(u * LUT);
      p.blend(x, y, stalk[q], a);
      if (u < 0.35) p.blend(x - cy, y + cx, thick[q], a); // a thicker stalk near the holdfast
      if (k % 2 === 1 && k < len - 1) {
        // a blade on alternate sides, streaming up beside the stalk: a long
        // leaf, widest in the middle, its edge toward the light paler
        const side = k % 4 === 1 ? 1 : -1, cb = 0.9131, sb = 0.4078 * side; // ±0.42 rad off the stalk
        const bx = cx * cb - cy * sb, by = cy * cb + cx * sb;
        // one pixel across the blade, toward its lit edge (and the other way)
        const ex = -by * side, ey = bx * side;
        const lit = ex * LX + ey * LY > 0 ? 1 : -1;
        const horiz = Math.abs(ex) > Math.abs(ey);
        const ox = horiz ? (ex > 0 ? lit : -lit) : 0, oy = horiz ? 0 : (ey > 0 ? lit : -lit);
        const floated = u > 0.45;
        if (floated) { // a float where the blade meets the stalk
          p.blend(x + bx, y + by, float, a);
          p.blend(x + bx - ox, y + by - oy, floatShade, a * 0.7);
        }
        const d0 = floated ? 2 : 1, bl = 3 + Math.round(2 * u);
        for (let d = 0; d < bl; d++) {
          const px = x + bx * (d0 + d), py = y + by * (d0 + d);
          p.blend(px, py, d === bl - 1 ? hi[q] : blade[q], a);
          if (d > 0 && d < bl - 1) p.blend(px + ox, py + oy, hi[q], a);
          if (bl >= 5 && d === bl >> 1) p.blend(px - ox, py - oy, lo[q], a);
        }
      }
      if (k === len - 1) {
        // at the surface: a spray of blades (straight on, and ±0.5 rad)
        for (let s = -1; s <= 1; s++) {
          const ss = 0.4794 * s, cs = s === 0 ? 1 : 0.8776;
          const bx = cx * cs - cy * ss, by = cy * cs + cx * ss;
          for (let d = 1; d <= 3; d++) p.blend(x + bx * d, y + by * d, d === 3 ? bladeHi : k1, a);
        }
      }
    });
  }
}

// ---------- seagrass and seaweed ----------

/** A blade or frond of a clump: where it starts from the clump's middle, how long, its beat and its lean. */
export interface Blade { dx: number; dy: number; len: number; ph: number; ang: number }

/**
 * A clump of seagrass: many short blades, dark and bluish at the base, green
 * up the middle, pale at the tips, so the clump reads as rising toward us.
 * The blades in the middle are thicker at the base.
 */
export function drawGrass(p: Paint, x0: number, y0: number, blades: Blade[], g: number, f: Sway, pal: Palette, a = 1, sc = 1): void {
  const [g0, g1] = pal.grass, deep = pal.ramp[2], n = 1 - 0.45 * pal.bio;
  const steps = [mixRGB(shade(g0, -0.32), deep, 0.3), mixRGB(g0, deep, 0.1), g0, mixRGB(g0, g1, 0.55), g1, shade(g1, 0.22 * n)];
  const amp = f.sway * 0.6, ph0 = f.t * f.om;
  for (const b of blades) {
    const x = x0 + b.dx * sc, y = y0 + b.dy * sc;
    const len = Math.round(b.len * g * sc);
    if (len < 1) continue;
    const inner = Math.abs(b.dx) < 3 && Math.abs(b.dy) < 2.5, tip = len > 2 ? len - 1 : -1;
    leanOf(b, f, 0.35, L);
    p.blend(x, y, steps[0], a);
    walk(x, y, len, L[0], L[1], amp, ph0 + b.ph, (x, y, _cx, _cy, k, u) => {
      p.blend(x, y, steps[Math.min(5, Math.round(u * 4) + (k === tip ? 1 : 0))], a);
      if (inner && k === 0) p.blend(x + 1, y, steps[1], a); // thicker at the base
    });
  }
}

/**
 * Seaweed by the rocks: a few fronds, each a ribbon two pixels wide at the
 * base with small leaflets on alternate sides, dark at the base, light at the
 * tip, swaying in segments.
 */
export function drawWeed(p: Paint, x0: number, y0: number, blades: Blade[], g: number, f: Sway, pal: Palette, a = 1, sc = 1): void {
  const [w0, w1] = pal.weed, deep = pal.ramp[2], n = 1 - 0.45 * pal.bio;
  const lo = mixRGB(shade(w0, -0.18), deep, 0.25), tip = shade(w1, 0.3 * n);
  // along the frond: lo → w0 by u 0.3, then → w1; the ribbon's edge lo → w0; a leaflet halfway to the tip
  const body: RGB[] = [], edge: RGB[] = [], leaf: RGB[] = [];
  for (let q = 0; q <= LUT; q++) {
    const u = q / LUT, c = u < 0.3 ? mixRGB(lo, w0, u / 0.3) : mixRGB(w0, w1, (u - 0.3) / 0.7);
    body.push(c); edge.push(mixRGB(lo, w0, u)); leaf.push(mixRGB(c, tip, 0.5));
  }
  for (const b of blades) {
    const x = x0 + b.dx * sc, y = y0 + b.dy * sc;
    const len = Math.round(b.len * g * (0.5 + 0.5 * g) * sc);
    if (len < 1) continue;
    leanOf(b, f, 0.5, L);
    p.blend(x, y, lo, a);
    walk(x, y, len, L[0], L[1], f.sway, f.t * f.om + b.ph, (x, y, cx, cy, k, u) => {
      const q = Math.round(u * LUT);
      p.blend(x, y, k === len - 1 ? tip : body[q], a);
      if (u < 0.4) p.blend(x - cy, y + cx, edge[q], a); // a wider ribbon near the base
      if (k % 3 === 2 && k < len - 1) { // a leaflet
        const side = (k / 3) % 2 < 1 ? 1 : -1;
        p.blend(x - cy * side * 1.2 + cx * 0.6, y + cx * side * 1.2 + cy * 0.6, leaf[q], a);
      }
    });
  }
}

// ---------- crabs ----------

/**
 * A crab, seen from above: a rounded shell lit on top, eyes on stalks, two
 * claws held forward, and legs that step as it walks; with a contact shadow.
 * (side: which way it faces; 1 down the screen.)
 */
export function drawCrab(p: Paint, x: number, y: number, col: RGB, step: number, a = 1): void {
  x = Math.round(x); y = Math.round(y);
  const lit = shade(col, 0.32), dark = shade(col, -0.35), ink = shade(col, -0.62), claw = shade(col, 0.15);
  const up = step > 0 ? 1 : 0;
  const px: [number, number, RGB][] = [
    [-1, 0, lit], [0, 0, lit], [1, 0, col], [-1, 1, col], [0, 1, dark], [1, 1, dark], // the shell
    [-1, -1, ink], [1, -1, ink],                                                        // eyes
    [-2, -1, claw], [-3, -2, lit], [2, -1, claw], [3, -2, lit],                          // claws
    [-2, 1 - up, dark], [-3, 1 + up, dark], [2, up, dark], [3, 2 - up, dark],             // legs
  ];
  for (const [dx, dy] of px) p.darken(x + dx + 1, y + dy + 1, 0.78);
  for (const [dx, dy, c] of px) p.blend(x + dx, y + dy, c, a);
}
