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

import { fbm, hash } from './noise';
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
  lift: number;           // how far its shadow falls (it stands this tall): 1 or 2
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

/** Its shadow on the sand: down and to the right, softer further out. Draw every shadow before any sprite. */
export function drawShadow(p: Paint, s: Sprite, x: number, y: number, g: number, k = 1): void {
  const { w, h, cx, cy, birth, lift } = s;
  const x0 = Math.round(x) - cx, y0 = Math.round(y) - cy;
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < w && j < h && birth[j * w + i] <= g;
  for (let j = 0; j < h + lift; j++) {
    for (let i = 0; i < w + lift; i++) {
      if (on(i, j)) continue;
      const d = on(i - 1, j - 1) ? 0.34 : lift > 1 && on(i - 2, j - 2) ? 0.2 : on(i - 1, j) || on(i, j - 1) ? 0.14 : 0;
      if (d) p.darken(x0 + i, y0 + j, 1 - d * k);
    }
  }
}

/**
 * The sprite itself, grown to `g`: each pixel in its shade; the newest growth
 * is pale. At night (glow > 0) the tips glow softly.
 */
export function drawSprite(p: Paint, s: Sprite, x: number, y: number, g: number, cols: RGB[], a = 1, glow?: RGB, glowK = 0): void {
  const { w, h, cx, cy, tone, birth } = s;
  const x0 = Math.round(x) - cx, y0 = Math.round(y) - cy;
  for (let j = 0, k = 0; j < h; j++) {
    for (let i = 0; i < w; i++, k++) {
      const b = birth[k];
      if (b > g) continue;
      const t = tone[k];
      p.blend(x0 + i, y0 + j, g < 1 && g - b < 0.05 ? cols[TIP] : cols[t], a);
      if (t === TIP && glow && glowK > 0) p.add(x0 + i, y0 + j, glow, glowK);
    }
  }
}

// ---------- coral ----------

/**
 * Branching (staghorn) coral, seen from above: three or four arms from the
 * middle, each forking twice, every tip split in a little Y. The arms are
 * rounded tubes (lit on their top-left side), thinning toward the pale tips.
 */
export function branchCoral(r: () => number, seed: number): Sprite {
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
  for (let i = 0; i < arms; i++) add(0, 0, a0 + (i / arms) * TAU + (r() - 0.5) * 0.7, 3.6 + r() * 1.6, 0, 0);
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
  sp.birth[sp.cy * sp.w + sp.cx] = 0; // the bud
  return sp;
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

export interface Strand { dx: number; dy: number; len: number; ph: number; ang: number }
/** How the water moves the plants this frame. */
export interface Sway { t: number; om: number; sway: number; flowA: number; flowK: number; gustX: number; gustY: number }

const mixRGB = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/**
 * Kelp, rising from a holdfast on the sand toward the surface: each strand a
 * stalk that sways in segments (a ripple runs up it), with wide blades on
 * alternate sides, small round floats at the blades near the top, and a
 * spray of blades where it reaches the surface. Dark and bluish at the base,
 * brighter toward the top.
 */
export function drawKelp(p: Paint, x0: number, y0: number, strands: Strand[], g: number, f: Sway, pal: Palette, a = 1): void {
  const deep = pal.ramp[2];
  const [k0, k1] = pal.kelp;
  const n = 1 - 0.45 * pal.bio; // at night the pale parts stay dim
  const stalkLo = shade(k0, -0.35), bladeHi = shade(k1, 0.3 * n), bladeLo = mixRGB(k0, k1, 0.45);
  const float = shade(k1, 0.5 * n), floatShade = shade(k0, -0.2);
  // the deeper part of the plant takes on the water's colour
  const tint = (c: RGB, u: number): RGB => mixRGB(c, deep, (1 - u) * 0.38);
  const lean = 0.65;
  for (const st of strands) {
    let x = x0 + st.dx, y = y0 + st.dy;
    const len = Math.round(st.len * g * (0.5 + 0.5 * g));
    if (len < 1) continue;
    // the holdfast
    for (const [hx, hy] of [[-1, 0], [0, 0], [1, 0], [0, 1]]) p.blend(x + hx, y + hy, tint(stalkLo, 0), a);
    const dx0 = Math.cos(st.ang) * (1 - lean) + Math.cos(f.flowA) * lean * (0.4 + f.flowK) + f.gustX;
    const dy0 = Math.sin(st.ang) * (1 - lean) + Math.sin(f.flowA) * lean * (0.4 + f.flowK) + f.gustY;
    const a0 = Math.atan2(dy0, dx0);
    for (let k = 0; k < len; k++) {
      const u = (k + 1) / len; // 0 at the sand … 1 at the surface
      const ang = a0 + f.sway * Math.sin(f.t * f.om + st.ph - k * 0.38) * (0.3 + u);
      const cx = Math.cos(ang), cy = Math.sin(ang);
      x += cx * 1.1;
      y += cy * 1.1;
      p.blend(x, y, tint(mixRGB(stalkLo, k0, u), u), a);
      if (u < 0.35) p.blend(x - cy, y + cx, tint(stalkLo, u), a); // a thicker stalk near the holdfast
      if (k % 2 === 1 && k < len - 1) {
        // a blade on alternate sides, streaming up beside the stalk: a long
        // leaf, widest in the middle, its edge toward the light paler
        const side = k % 4 === 1 ? 1 : -1;
        const ba = ang + side * 0.42;
        const bx = Math.cos(ba), by = Math.sin(ba);
        // one pixel across the blade, toward its lit edge (and the other way)
        const ex = -by * side, ey = bx * side;
        const lit = ex * LX + ey * LY > 0 ? 1 : -1;
        const [ox, oy] = Math.abs(ex) > Math.abs(ey) ? [Math.sign(ex) * lit, 0] : [0, Math.sign(ey) * lit];
        const floated = u > 0.45;
        if (floated) { // a float where the blade meets the stalk
          p.blend(x + bx, y + by, float, a);
          p.blend(x + bx - ox, y + by - oy, floatShade, a * 0.7);
        }
        const d0 = floated ? 2 : 1, bl = 3 + Math.round(2 * u);
        for (let d = 0; d < bl; d++) {
          const px = x + bx * (d0 + d), py = y + by * (d0 + d);
          p.blend(px, py, tint(d === bl - 1 ? bladeHi : k1, u), a);
          if (d > 0 && d < bl - 1) p.blend(px + ox, py + oy, tint(bladeHi, u), a);
          if (bl >= 5 && d === bl >> 1) p.blend(px - ox, py - oy, tint(bladeLo, u), a);
        }
      }
      if (k === len - 1) {
        // at the surface: a spray of blades
        for (const s of [-0.5, 0, 0.5]) {
          const ba = ang + s;
          for (let d = 1; d <= 3; d++) p.blend(x + Math.cos(ba) * d, y + Math.sin(ba) * d, d === 3 ? bladeHi : k1, a);
        }
      }
    }
  }
}
