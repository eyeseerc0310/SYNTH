// scene.ts (room) — the room on the trial front page, drawn the way pixel
// artists draw rooms: from above at an angle (isometric: every line along a
// wall or the floor runs two pixels across for one down), cut away like a
// doll's house, floating on a plain backdrop.
//
// WHAT'S IN IT. A wooden floor with a rug. Along the left wall a long, low
// side table (records in its cubbies) with a fish tank on it (SHALLOWS: what
// you see through its glass is the real sea, live, from the card worker) and
// a record player; over it, the name in neon on the wall. On the right wall a
// window onto the forest (UNDERGROWTH: the sky, the sun or the moon and the
// trees follow the visitor's clock), and against it the desk with the gear on
// it (HOMEBASE: speakers, the groovebox with its pads, the synth, a mug and
// the lava lamp), a chair, a big plant in the corner and a clock that tells
// the time.
//
// TWO LAYERS, like HOMEBASE. What never moves is drawn once (each pixel's
// colour, which of the three places it belongs to, what it's made of and
// where it is in the room) and lit: the room's light for the hour, the sun
// (or moon) through the window in a patch on the floor with the window's
// cross in it, the glow by the window, the lava lamp's warm pool and the
// pads' glow. The light is stepped into levels with an ordered dither between
// them, so it falls in flat bands. Each frame starts from that picture and
// draws what moves: the neon, the view out of the window, the tank's sea and
// its bubbles, the wax in the lava lamp, the pads, the clock's hands, the
// turning record, and the outline round the place you're pointing at.

import { BAYER, fbm, hash } from '../shared/noise';
import { mix, type RGB } from '../shared/colour';
import { text } from '../home/font';
import type { SkyLook } from '../landing/sky';

/** The room's size, in art pixels (it's drawn into the middle of the screen at a whole-number scale). */
export const RW = 256, RH = 232;
/** The floor's size along each side, the walls' height, the floor's thickness and the walls'. */
const D = 120, HW = 92, SLAB = 6, WALL = 5;
/** Where the back corner of the floor is, on the room's picture. */
const OX = 128, OY = 100;

/** The three places: which pixels are each (0: none). */
export const SPOT = { none: 0, tank: 1, window: 2, desk: 3 } as const;
export type SpotId = 1 | 2 | 3;

// what a pixel is made of (for the light)
const M_NONE = 0, M_SOLID = 1, M_WALL = 2, M_GLOW = 3, M_GLASS = 4, M_SEA = 5, M_PAD = 6, M_WAX = 7, M_FLOOR = 8;

// ---------- the side table along the left wall (from near the front corner almost to the plant) ----------
const CAB = { y0: 24, y1: 114, x1: 16, z: 20 };
/** Its front: doors, cubbies of records, doors, records (where each part starts along it). */
const CAB_PARTS = [24, 46.5, 69, 91.5, 114];
// ---------- the fish tank on it (SHALLOWS) ----------
const TANK = { x0: 2, x1: 14, y0: 32, y1: 80, z0: CAB.z, z1: CAB.z + 30 };
/** Where the water is (above the gravel, under the lid's gap). */
const TANK_WZ0 = TANK.z0 + 5, TANK_WZ1 = TANK.z1 - 6;
/** The sea's picture through the tank's front glass (art pixels). */
export const TANK_W = TANK.y1 - TANK.y0, TANK_H = TANK_WZ1 - TANK_WZ0;
// ---------- the record player, and the name in neon on the wall over them ----------
const REC = { x: 8, y: 101, r: 5.5 };
const NEON = { y1: 112, z: 77, col: [255, 76, 168] as RGB, core: [255, 178, 218] as RGB };
// ---------- the window (on the right wall) ----------
const W_X0 = 22, W_X1 = 58, W_Z0 = 36, W_Z1 = 80;
const W_MX = (W_X0 + W_X1) / 2, W_MZ = 64;   // the cross: one bar up the middle, one across
// ---------- the desk (against the right wall) ----------
const DK_X0 = 64, DK_X1 = 118, DK_Y1 = 26, DK_Z = 29;
const LAVA = { x: 114, y: 5, z: DK_Z };
const GB_PADS = { x: 77, y: 3 };   // the groovebox's 4 × 4 pads, 3 apart
// ---------- the clock (on the right wall, over the desk) ----------
const CLOCK = { x: 92, z: 70, r: 7 };

const TRACK: RGB[] = [[240, 120, 80], [240, 200, 90], [250, 150, 190], [110, 190, 240], [150, 230, 170], [180, 140, 240], [255, 170, 100], [140, 220, 200]];
const WOOD: RGB = [158, 106, 66], WOOD_DK: RGB = [118, 76, 48];
const GB_BODY: RGB = [54, 56, 63], SYN_BODY: RGB = [224, 214, 192], SYN_CHEEK: RGB = [118, 70, 40], SPK: RGB = [44, 42, 46];
const WALL_L: RGB = [202, 178, 156], WALL_R: RGB = [186, 160, 140], CAP: RGB = [238, 228, 210], SECTION: RGB = [150, 132, 120];

const pk = (r: number, g: number, b: number) => (0xff000000 | (Math.min(255, Math.max(0, b | 0)) << 16) | (Math.min(255, Math.max(0, g | 0)) << 8) | Math.min(255, Math.max(0, r | 0))) | 0;
const dk = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const lt = (c: RGB, k: number): RGB => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k];
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

type Pt = [number, number];
/** Where a point in the room lands on the picture. */
const P = (X: number, Y: number, Z = 0): Pt => [OX + X - Y, OY + (X + Y) / 2 - Z];
type Shader = (X: number, Y: number, Z: number, x: number, y: number) => RGB | null;

/** The hour's light, worked out from the sky's look. */
export interface RoomLight {
  look: SkyLook;
  sun: { x: number; y: number; up: number; moon: boolean };
  hour: number;
}

export class Room {
  // the still picture's pieces, one per pixel of the room
  private col = new Float32Array(RW * RH * 3);
  private mat = new Uint8Array(RW * RH);
  readonly id = new Uint8Array(RW * RH);
  private wx = new Float32Array(RW * RH);
  private wy = new Float32Array(RW * RH);
  private wz = new Float32Array(RW * RH);
  /** The light on each pixel (r, g, b multipliers, stepped). */
  private lit = new Float32Array(RW * RH * 3);
  /** The lit still picture. */
  readonly still = new Int32Array(RW * RH);
  /** Each place's outline (the pixels just outside it), and its box on the picture. */
  readonly outline: Record<SpotId, number[]> = { 1: [], 2: [], 3: [] };
  readonly box: Record<SpotId, { x0: number; y0: number; x1: number; y1: number }> = { 1: { x0: 0, y0: 0, x1: 0, y1: 0 }, 2: { x0: 0, y0: 0, x1: 0, y1: 0 }, 3: { x0: 0, y0: 0, x1: 0, y1: 0 } };
  // what moves: the window's glass, the tank's sea, the pads, the lava lamp's glass, the record, the neon
  private glass: number[] = [];
  private glassBox = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private seaPx: { i: number; c: number; r: number }[] = [];
  private seaBox = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private tube: number[] = [];
  private halo: number[] = [];
  private neonGlow: { i: number; w: number }[] = [];
  /** How brightly the neon is lit (0 off … 1). */
  neon = 1;
  private pads: number[][] = [];
  private lavaGlass: number[] = [];
  private recordPx: number[] = [];
  private light!: RoomLight;
  private lava = 0;
  private padT = 0;
  private padFlash = new Float32Array(16);
  private step = -1;

  constructor() { this.build(); }

  // ---------- drawing the still picture ----------
  private put(x: number, y: number, c: RGB, id: number, m: number, X: number, Y: number, Z: number): void {
    if (x < 0 || y < 0 || x >= RW || y >= RH) return;
    const i = y * RW + x;
    this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2];
    this.id[i] = id; this.mat[i] = m;
    this.wx[i] = X; this.wy[i] = Y; this.wz[i] = Z;
  }

  /**
   * Fill a flat, convex shape on the picture (each pixel whose middle is
   * inside). `toW` turns a pixel's middle into where it is in the room.
   */
  private fill(pts: Pt[], toW: (x: number, y: number) => [number, number, number], sh: Shader, id: number, m: number): void {
    let y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(RH - 1, Math.ceil(y1)); y++) {
      const yc = y + 0.5;
      let xl = Infinity, xr = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) {
          const x = a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
          xl = Math.min(xl, x); xr = Math.max(xr, x);
        }
      }
      if (xl > xr) continue;
      for (let x = Math.ceil(xl - 0.5); x < Math.ceil(xr - 0.5); x++) {
        const [X, Y, Z] = toW(x + 0.5, yc);
        const c = sh(X, Y, Z, x, y);
        if (c) this.put(x, y, c, id, m, X, Y, Z);
      }
    }
  }

  // which point of a flat face a pixel shows: the top of something at height Z, a face looking your way along Y or X, the walls
  private static top = (Z: number) => (x: number, y: number): [number, number, number] => { const dx = x - OX, dy = y - OY; return [dx / 2 + dy + Z, dy + Z - dx / 2, Z]; };
  private static faceY = (Y: number) => (x: number, y: number): [number, number, number] => { const X = x - OX + Y; return [X, Y, (X + Y) / 2 - (y - OY)]; };
  private static faceX = (X: number) => (x: number, y: number): [number, number, number] => { const Y = X - (x - OX); return [X, Y, (X + Y) / 2 - (y - OY)]; };

  /** A box: its top, its face toward you on the left (+Y) and on the right (+X), each a shade of `c` (or its own shader). */
  private box3(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: RGB, id = 0, o: { top?: Shader; left?: Shader; right?: Shader; m?: number; edge?: boolean } = {}): void {
    const m = o.m ?? M_SOLID;
    const cl = dk(c, 0.8), cr = dk(c, 0.64), ct = c, hi = lt(c, 0.22);
    const edge = o.edge !== false;
    this.fill([P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)], Room.faceY(y1), o.left ?? (() => cl), id, m);
    this.fill([P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0), P(x1, y0, z0)], Room.faceX(x1), o.right ?? (() => cr), id, m);
    this.fill([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], Room.top(z1), (X, Y, Z, x, y) => {
      const t = o.top ? o.top(X, Y, Z, x, y) : ct;
      // (a lighter line along the top's two front edges)
      if (t && edge && (x1 - X < 0.9 || y1 - Y < 0.9)) return lt(t, 0.18);
      return t ?? null;
    }, id, m);
    void hi;
  }

  private build(): void {
    const F = Room;
    // ---------- the floor ----------
    // boards along X, six wide, their ends staggered; a rug in the middle
    const rug = { x0: 34, x1: 82, y0: 42, y1: 94 };
    this.fill([P(0, 0), P(D, 0), P(D, D), P(0, D)], F.top(0), (X, Y) => {
      if (X >= rug.x0 && X < rug.x1 && Y >= rug.y0 && Y < rug.y1) return this.rugAt(X - rug.x0, Y - rug.y0, rug.x1 - rug.x0, rug.y1 - rug.y0);
      const row = Math.floor(Y / 6), off = hash(row, 1, 3) * 40;
      const seam = Y - row * 6 < 0.75 || ((X + off) % 40) < 0.75;
      const tone = 0.9 + hash(row, Math.floor((X + off) / 40), 4) * 0.14 + (fbm(X / 14, Y / 2.2, 6, 2) - 0.5) * 0.1;
      return seam ? dk(WOOD, 0.62) : dk([186, 128, 82], tone);
    }, 0, M_FLOOR);
    // ---------- the walls ----------
    // left: plain paint, a skirting board (the neon and the side table go on it)
    this.fill([P(0, 0, 0), P(0, 0, HW), P(0, D, HW), P(0, D, 0)], (x, y) => { const Y = OX - x; return [0, Y, Y / 2 - (y - OY)]; }, (_X, Y, Z) => {
      if (Z < 4) return Z > 3.2 ? lt(WOOD, 0.1) : dk(WOOD, 0.9);
      return dk(WALL_L, 0.97 + (hash(Math.floor(Y), Math.floor(Z), 8) - 0.5) * 0.05);
    }, 0, M_WALL);
    // right: the same, darker (it's turned from the light); the window in it
    this.fill([P(0, 0, 0), P(D, 0, 0), P(D, 0, HW), P(0, 0, HW)], (x, y) => { const X = x - OX; return [X, 0, X / 2 - (y - OY)]; }, (X, _Y, Z) => {
      if (Z < 4) return Z > 3.2 ? lt(WOOD, 0.05) : dk(WOOD, 0.8);
      return dk(WALL_R, 0.97 + (hash(Math.floor(X), Math.floor(Z), 9) - 0.5) * 0.05);
    }, 0, M_WALL);
    // the cut edges: the walls' tops, their ends, the floor's thickness
    this.fill([P(-WALL, -WALL, HW), P(0, -WALL, HW), P(0, D, HW), P(-WALL, D, HW)], F.top(HW), () => CAP, 0, M_SOLID);
    this.fill([P(0, -WALL, HW), P(D, -WALL, HW), P(D, 0, HW), P(0, 0, HW)], F.top(HW), () => CAP, 0, M_SOLID);
    this.fill([P(-WALL, D, HW), P(0, D, HW), P(0, D, -SLAB), P(-WALL, D, -SLAB)], F.faceY(D), (_X, _Y, Z) => Z < 0 ? dk(SECTION, 0.7) : SECTION, 0, M_SOLID);
    this.fill([P(D, -WALL, HW), P(D, 0, HW), P(D, 0, -SLAB), P(D, -WALL, -SLAB)], F.faceX(D), (_X, _Y, Z) => Z < 0 ? dk(SECTION, 0.55) : dk(SECTION, 0.82), 0, M_SOLID);
    this.fill([P(0, D, 0), P(D, D, 0), P(D, D, -SLAB), P(0, D, -SLAB)], F.faceY(D), (_X, _Y, Z) => Z > -1 ? dk(WOOD, 0.75) : dk(SECTION, 0.7), 0, M_SOLID);
    this.fill([P(D, 0, 0), P(D, D, 0), P(D, D, -SLAB), P(D, 0, -SLAB)], F.faceX(D), (_X, _Y, Z) => Z > -1 ? dk(WOOD, 0.6) : dk(SECTION, 0.55), 0, M_SOLID);

    this.buildNeon();
    this.buildWindow();
    this.buildClock();
    this.buildCabinet();
    this.buildTank();
    this.buildPlant();
    this.buildDesk();
    this.buildChair();

    // (things drawn later may have covered some of what moves: keep what still shows)
    this.glass = this.glass.filter(i => this.mat[i] === M_GLASS);
    this.lavaGlass = this.lavaGlass.filter(i => this.mat[i] === M_WAX);
    this.pads = this.pads.map(p => p.filter(i => this.mat[i] === M_PAD));
    this.recordPx = this.recordPx.filter(i => this.wz[i] === CAB.z + 2 && this.mat[i] === M_SOLID);
    this.seaPx = this.seaPx.filter(p => this.mat[p.i] === M_SEA);
    // each place's box, and its outline (the pixels round it that aren't it)
    for (const s of [1, 2, 3] as SpotId[]) {
      const b = { x0: RW, y0: RH, x1: 0, y1: 0 }, ring: number[] = [];
      for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
        const i = y * RW + x;
        if (this.id[i] === s) { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x + 1); b.y1 = Math.max(b.y1, y + 1); continue; }
        if ((x > 0 && this.id[i - 1] === s) || (x < RW - 1 && this.id[i + 1] === s) || (y > 0 && this.id[i - RW] === s) || (y < RH - 1 && this.id[i + RW] === s)) ring.push(i);
      }
      this.box[s] = b; this.outline[s] = ring;
    }
  }

  /** The rug: a border of two stripes, then a field of diamonds. */
  private rugAt(u: number, v: number, w: number, h: number): RGB {
    const e = Math.min(u, v, w - 1 - u, h - 1 - v);
    if (e < 1) return [214, 196, 160];                 // the fringe
    if (e < 3) return [168, 74, 56];
    if (e < 4) return [226, 206, 168];
    if (e < 6) return [52, 84, 96];
    const cu = (u - w / 2) / 1, cv = (v - h / 2);
    const d = Math.abs(cu) + Math.abs(cv);
    if (d < 3) return [226, 206, 168];
    if (d < 5) return [168, 74, 56];
    if ((Math.floor((u + v) / 4) + Math.floor((u - v + 100) / 4)) % 2 === 0) return [62, 98, 108];
    return [52, 84, 96];
  }

  private buildNeon(): void {
    // the name, in tubes: the 3 × 5 letters at twice the size, each lit square a
    // point of the tube joined to its neighbours (so the strokes are one pixel)
    const on = new Set<string>();
    let cols = 0;
    text((c, r) => { on.add(`${c},${r}`); cols = Math.max(cols, c + 1); }, 0, 0, 'ENVIROSYNTH');
    const pts: Pt[] = [];
    for (const k of on) {
      const [c, r] = k.split(',').map(Number);
      pts.push([2 * c, 2 * r]);
      if (on.has(`${c + 1},${r}`)) pts.push([2 * c + 1, 2 * r]);
      if (on.has(`${c},${r + 1}`)) pts.push([2 * c, 2 * r + 1]);
      if (on.has(`${c + 1},${r + 1}`) && !on.has(`${c + 1},${r}`) && !on.has(`${c},${r + 1}`)) pts.push([2 * c + 1, 2 * r + 1]);
      if (on.has(`${c - 1},${r + 1}`) && !on.has(`${c - 1},${r}`) && !on.has(`${c},${r + 1}`)) pts.push([2 * c - 1, 2 * r + 1]);
    }
    // (the V, drawn by hand: from the little letters it reads as a U)
    const vx = 2 * 4 * 2;
    for (let k = pts.length - 1; k >= 0; k--) if (pts[k][0] >= vx && pts[k][0] <= vx + 4) pts.splice(k, 1);
    for (const [c, r] of [[0, 0], [0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [1, 6], [2, 7], [2, 8], [3, 6], [3, 5], [3, 4], [4, 3], [4, 2], [4, 1], [4, 0]]) pts.push([vx + c, r]);
    // on the wall: it rises a pixel every two to the right, like the wall
    const ox = OX - NEON.y1, oy = OY + NEON.y1 / 2 - NEON.z;
    const tube = new Set<number>();
    for (const [c, r] of pts) {
      const x = ox + c, y = oy + r - (c >> 1);
      if (x >= 0 && y >= 0 && x < RW && y < RH) tube.add(y * RW + x);
    }
    this.tube = [...tube];
    // the tubes' coloured haze (round them), and the glow on the wall (wider, stepped)
    const halo = new Set<number>();
    for (const i of tube) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dy * RW + dx;
      if (!tube.has(j)) halo.add(j);
    }
    this.halo = [...halo];
    let x0 = RW, x1 = 0, y0 = RH, y1 = 0;
    for (const i of tube) { const x = i % RW, y = (i / RW) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const R = 10, tl = this.tube.map(i => [i % RW, (i / RW) | 0]);
    for (let y = y0 - R; y <= y1 + R; y++) for (let x = x0 - R; x <= x1 + R; x++) {
      const i = y * RW + x;
      if (x < 0 || y < 0 || x >= RW || y >= RH || tube.has(i) || halo.has(i) || this.mat[i] !== M_WALL) continue;
      let d = Infinity;
      for (const [tx, ty] of tl) d = Math.min(d, Math.hypot(tx - x, ty - y));
      if (d > R) continue;
      const w = Math.floor(((1 - d / R) ** 2 * 0.55) * 8 + BAYER[((y & 3) << 2) | (x & 3)]) / 8;
      if (w > 0) this.neonGlow.push({ i, w });
    }
  }

  private buildWindow(): void {
    const F = Room;
    const wall = F.faceY(0);
    // the frame and the glass (the cross across it; the glass is drawn each frame)
    this.fill([P(W_X0 - 2, 0, W_Z1 + 2), P(W_X1 + 2, 0, W_Z1 + 2), P(W_X1 + 2, 0, W_Z0 - 2), P(W_X0 - 2, 0, W_Z0 - 2)], (x, y) => { const X = x - OX; return [X, 0, X / 2 - (y - OY)]; }, (X, _Y, Z) => {
      const frame: RGB = [236, 232, 222];
      if (X < W_X0 || X >= W_X1 || Z < W_Z0 || Z >= W_Z1) return X < W_X0 - 1 || Z >= W_Z1 + 1 ? frame : dk(frame, 0.82);
      if (Math.abs(X - W_MX) < 1 || Math.abs(Z - W_MZ) < 0.9) return Math.abs(X - W_MX) < 1 && X < W_MX ? frame : dk(frame, 0.9);
      return [0, 0, 0];
    }, SPOT.window, M_SOLID);
    void wall;
    // mark the glass
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
      const i = y * RW + x;
      if (this.id[i] !== SPOT.window) continue;
      const X = x + 0.5 - OX, Z = X / 2 - (y + 0.5 - OY);
      if (X >= W_X0 && X < W_X1 && Z >= W_Z0 && Z < W_Z1 && !(Math.abs(X - W_MX) < 1 || Math.abs(Z - W_MZ) < 0.9)) {
        this.mat[i] = M_GLASS; this.glass.push(i);
      }
    }
    const gb = { x0: RW, y0: RH, x1: 0, y1: 0 };
    for (const i of this.glass) { const x = i % RW, y = (i / RW) | 0; gb.x0 = Math.min(gb.x0, x); gb.y0 = Math.min(gb.y0, y); gb.x1 = Math.max(gb.x1, x + 1); gb.y1 = Math.max(gb.y1, y + 1); }
    this.glassBox = gb;
    // the sill, and a little cactus on it
    this.box3(W_X0 - 4, 0, W_Z0 - 4, W_X1 + 4, 5, W_Z0 - 2, [236, 232, 222], SPOT.window);
    this.box3(W_X1 - 9, 1, W_Z0 - 2, W_X1 - 5, 4, W_Z0 + 1, [184, 96, 62], SPOT.window);
    this.box3(W_X1 - 8, 1.5, W_Z0 + 1, W_X1 - 6, 3.5, W_Z0 + 7, [92, 150, 84], SPOT.window, { edge: false });
    // the curtains either side, hanging in folds from a rod
    this.box3(W_X0 - 12, 0, W_Z1 + 5, W_X1 + 12, 1.5, W_Z1 + 6, [92, 70, 52], SPOT.window, { edge: false });
    for (const [c0, c1] of [[W_X0 - 11, W_X0 - 3], [W_X1 + 3, W_X1 + 11]]) {
      this.fill([P(c0, 1, W_Z1 + 5), P(c1, 1, W_Z1 + 5), P(c1, 1, W_Z0 - 6), P(c0, 1, W_Z0 - 6)], F.faceY(1), (X, _Y, Z) => {
        const fold = Math.sin((X - c0) * 1.6) * 0.5 + 0.5;
        const base: RGB = [196, 112, 84];
        return Z < W_Z0 - 4 ? dk(base, 0.75) : dk(base, 0.78 + 0.24 * fold);
      }, SPOT.window, M_SOLID);
    }
  }

  private buildClock(): void {
    // a round clock on the right wall (its hands are drawn each frame)
    const { x: cx, z: cz, r } = CLOCK;
    this.fill([P(cx - r - 1, 0, cz + r + 1), P(cx + r + 1, 0, cz + r + 1), P(cx + r + 1, 0, cz - r - 1), P(cx - r - 1, 0, cz - r - 1)], (x, y) => { const X = x - OX; return [X, 0, X / 2 - (y - OY)]; }, (X, _Y, Z) => {
      const d = Math.hypot(X - cx, Z - cz);
      if (d > r + 0.6) return null;
      if (d > r - 0.6) return [52, 46, 44];
      // twelve ticks
      const a = Math.atan2(Z - cz, X - cx), k = ((a / (Math.PI * 2)) * 12 + 12.5) % 1;
      if (d > r - 2 && Math.abs(k - 0.5) < 0.12) return [92, 84, 80];
      return [244, 238, 224];
    }, 0, M_SOLID);
  }

  private buildCabinet(): void {
    // a long, low side table along the left wall: doors and cubbies of records along its front, a plinth
    const { y0, y1, x1, z } = CAB, body: RGB = [140, 92, 58];
    const SPINES: RGB[] = [[214, 168, 72], [88, 132, 170], [196, 90, 78], [230, 222, 200], [70, 70, 76], [120, 170, 110], [226, 130, 70], [150, 110, 170]];
    this.box3(0, y0, 0, x1, y1, z, body, 0, {
      top: (X, Y) => dk([160, 108, 68], 0.95 + (fbm(Y / 12, X / 1.5, 3, 2) - 0.5) * 0.12),
      left: (_X, _Y, Z) => (Z < 2 ? dk(WOOD_DK, 0.6) : dk(body, 0.8)),
      right: (_X, Y, Z) => {
        if (Z < 2) return dk(WOOD_DK, 0.55);                                  // the plinth
        const part = CAB_PARTS.findIndex((b, k) => Y >= b && Y < CAB_PARTS[k + 1]);
        const a = CAB_PARTS[part], b = CAB_PARTS[part + 1];
        if (Y - a < 0.7 || b - Y < 0.7 || Z > z - 0.8) return dk(body, 0.56);   // the frame between the parts
        const records = part % 2 === 1;
        if (!records) {
          // a door: a panel inside a frame, a small brass knob by the middle
          if (Y - a < 2 || b - Y < 2 || Z < 3.5 || Z > z - 2.5) return dk(body, 0.7);
          if (Math.abs(Z - 12) < 0.8 && Math.abs(Y - (part === 0 ? b - 3.5 : a + 3.5)) < 0.8) return [222, 190, 110];
          return dk(body, 0.64);
        }
        // a cubby of records standing in a row, their spines facing out
        if (Y - a < 1.6 || b - Y < 1.6 || Z < 3 || Z > z - 1.6) return [52, 36, 28];
        const k = Math.floor(Y * 1.1), top = z - 3 - hash(k, 2, 11) * 3;
        if (Z > top || hash(k, 3, 11) < 0.1) return [52, 36, 28];
        const sc = SPINES[Math.floor(hash(k, 1, 11) * SPINES.length)];
        return (Y * 1.1) % 1 < 0.2 ? dk(sc, 0.7) : dk(sc, 0.72);
      },
    });
    // the record player: a box, the platter (the record turns, drawn each frame), the arm
    const r0 = REC;
    this.box3(2, r0.y - 7, z, 14, r0.y + 7, z + 2, [70, 60, 58]);
    this.fill([P(2, r0.y - 7, z + 2), P(14, r0.y - 7, z + 2), P(14, r0.y + 7, z + 2), P(2, r0.y + 7, z + 2)], Room.top(z + 2), (X, Y) => {
      const d = Math.hypot(X - r0.x, Y - r0.y);
      if (d < 1.1) return [214, 90, 70];
      if (d < r0.r) return [26, 24, 28];
      return null;
    }, 0, M_SOLID);
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
      const i = y * RW + x;
      if (this.mat[i] !== M_SOLID || this.wz[i] !== z + 2) continue;
      const d = Math.hypot(this.wx[i] - r0.x, this.wy[i] - r0.y);
      if (d >= 1.6 && d < r0.r - 0.6) this.recordPx.push(i);
    }
    this.box3(12, r0.y + 3, z + 2, 13, r0.y + 4, z + 4, [190, 190, 196], 0, { edge: false });
    // a few records lying in a pile between the player and the tank
    ([[88, 132, 170], [230, 222, 200], [214, 168, 72]] as RGB[]).forEach((c, k) => this.box3(3 + k * 0.6, 83 + k * 0.4, z + k * 0.8, 13 + k * 0.6, 92 + k * 0.4, z + (k + 1) * 0.8, c, 0, { edge: false }));
  }

  private buildTank(): void {
    // a fish tank: a dark stand, the glass (the sea seen through its front, live;
    // gravel at the bottom, an air gap under the lid), the lid with its light
    const { x0, x1, y0, y1, z0, z1 } = TANK, id = SPOT.tank;
    const water = (Z: number, deep: RGB): RGB => {
      if (Z < z0 + 5) return dk([196, 176, 130], 0.8 + 0.2 * ((Math.floor(Z * 3) % 2)));   // gravel
      if (Z > TANK_WZ1 + 1) return [196, 216, 220];                                         // glass above the water
      if (Z > TANK_WZ1) return [176, 226, 232];                                             // the water's edge
      return mix(deep, [60, 140, 160], (Z - z0) / (z1 - z0));
    };
    this.box3(x0, y0, z0, x1, y1, z0 + 2, [40, 40, 46], id);
    this.box3(x0, y0, z0 + 2, x1, y1, z1 - 2, [90, 150, 170], id, {
      left: (X, _Y, Z) => (X > x1 - 0.8 || X < x0 + 0.8 ? [60, 66, 72] : dk(water(Z, [30, 80, 104]), 0.82)),
      right: (_X, Y, Z) => {
        if (Y < y0 + 0.8 || Y > y1 - 0.8) return [60, 66, 72];   // the corners
        if (Z >= TANK_WZ0 && Z < TANK_WZ1) return [40, 100, 120];  // the sea (painted live)
        return water(Z, [30, 80, 104]);
      },
    });
    this.box3(x0 - 0.5, y0 - 0.5, z1 - 2, x1 + 0.5, y1 + 0.5, z1, [46, 48, 54], id, {
      top: (X) => (Math.abs(X - (x0 + x1) / 2) < 1.2 ? [150, 160, 170] : [52, 54, 60]),
    });
    // the front glass's sea: which picture pixel each screen pixel shows
    const sb = { x0: RW, y0: RH, x1: 0, y1: 0 };
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
      const i = y * RW + x;
      if (this.id[i] !== id || this.wx[i] !== x1) continue;
      const Y = this.wy[i], Z = this.wz[i];
      if (Y < y0 + 0.8 || Y > y1 - 0.8 || Z < TANK_WZ0 || Z >= TANK_WZ1) continue;
      this.mat[i] = M_SEA;
      this.seaPx.push({ i, c: Math.min(TANK_W - 1, Math.floor(y1 - Y)), r: Math.min(TANK_H - 1, Math.floor(TANK_WZ1 - Z)) });
      sb.x0 = Math.min(sb.x0, x); sb.y0 = Math.min(sb.y0, y); sb.x1 = Math.max(sb.x1, x + 1); sb.y1 = Math.max(sb.y1, y + 1);
    }
    this.seaBox = sb;
  }

  private buildPlant(): void {
    // a big plant in the corner: a pot, and leaves fanning up and out (drawn flat, nearest last)
    this.box3(5, 5, 0, 17, 17, 12, [176, 92, 60], 0, { top: () => [70, 50, 40] });
    this.box3(4, 4, 10, 18, 18, 13, [190, 104, 70]);
    const [px, py] = P(11, 11, 13);
    const leaves = [
      { a: -2.3, l: 22 }, { a: -1.9, l: 28 }, { a: -1.5, l: 31 }, { a: -1.15, l: 27 }, { a: -0.8, l: 22 },
      { a: -2.65, l: 17 }, { a: -0.45, l: 17 }, { a: -1.7, l: 20 }, { a: -1.3, l: 21 },
    ];
    leaves.forEach((lf, k) => {
      const ca = Math.cos(lf.a), sa = Math.sin(lf.a);
      const tipX = px + ca * lf.l, tipY = py + sa * lf.l;
      const g = [[54, 112, 62], [70, 136, 72], [90, 158, 84]] as RGB[];
      // the stem
      for (let s = 0; s < lf.l * 0.45; s++) this.put(Math.round(px + ca * s), Math.round(py + sa * s), [70, 110, 60], 0, M_SOLID, 11, 11, 13 + s);
      // the leaf: a long oval from halfway up the stem to the tip, lit on its upper side
      const cx = (px + ca * lf.l * 0.45 + tipX) / 2, cy = (py + sa * lf.l * 0.45 + tipY) / 2;
      const L = lf.l * 0.3, Wd = 3.2 + (k % 3) * 0.5;
      for (let y = Math.floor(cy - L - 2); y <= cy + L + 2; y++) for (let x = Math.floor(cx - L - 2); x <= cx + L + 2; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
        const e = (u / L) ** 2 + (v / Wd) ** 2;
        if (e > 1) continue;
        const c = e > 0.7 ? g[0] : Math.abs(v) < 0.5 ? lt(g[2], 0.2) : v < 0 ? g[2] : g[1];
        this.put(x, y, c, 0, M_SOLID, 11, 11, 30);
      }
    });
  }

  private buildDesk(): void {
    const id = SPOT.desk, z = DK_Z;
    // pedals on the floor under it (behind its legs and drawers)
    this.box3(72, 9, 0, 94, 16, 1.2, [40, 40, 44], id);
    ([[214, 64, 58], [236, 190, 60], [80, 180, 90]] as RGB[]).forEach((c, k) => this.box3(73.5 + k * 7, 10, 1.2, 78.5 + k * 7, 15, 3, c, id));
    // legs, a drawer unit on the right, the top
    this.box3(DK_X0 + 1, DK_Y1 - 3, 0, DK_X0 + 3, DK_Y1 - 1, z - 3, WOOD_DK, id);
    this.box3(DK_X1 - 16, 1, 0, DK_X1 - 1, DK_Y1 - 1, z - 3, WOOD, id, {
      left: (_X, _Y, Z) => (Math.abs(Z - 9) < 0.6 || Math.abs(Z - 17) < 0.6 ? dk(WOOD, 0.55) : Math.abs(Z - 13) < 0.7 || Math.abs(Z - 21) < 0.7 || Math.abs(Z - 5) < 0.7 ? lt(dk(WOOD, 0.8), 0.25) : dk(WOOD, 0.8)),
    });
    this.box3(DK_X0, 0, z - 3, DK_X1, DK_Y1, z, WOOD, id, { top: (X, Y) => dk([170, 116, 74], 0.94 + (fbm(X / 10, Y / 1.5, 2, 2) - 0.5) * 0.12) });
    // the left speaker, the groovebox, a mug, the right speaker, the lava lamp
    const speaker = (x0: number) => this.box3(x0, 2, z, x0 + 7, 9, z + 12, SPK, id, {
      left: (X, _Y, Z) => {
        const d = Math.hypot(X - (x0 + 3.5), (Z - (z + 4.5)) * 1.1), t = Math.hypot(X - (x0 + 3.5), Z - (z + 9.5));
        if (d < 2.6) return d < 1 ? [90, 88, 92] : [24, 22, 26];
        if (d < 3.2) return [76, 74, 80];
        if (t < 1.1) return [120, 118, 126];
        return dk(SPK, 0.85);
      },
    });
    speaker(DK_X0 + 2);
    this.box3(75, 2, z, 95, 15, z + 3, GB_BODY, id, {
      top: (X, Y) => {
        if (X >= 89 && X < 94 && Y >= 3 && Y < 7) return [26, 30, 28];              // its screen
        if (X >= 89 && X < 94 && Y >= 8 && Y < 14 && (Math.round(X) + Math.round(Y)) % 3 === 0) return [24, 24, 28];   // knobs
        return lt(GB_BODY, 0.06);
      },
    });
    this.box3(98, 4, z, 101, 8, z + 4, [228, 222, 210], id, { top: () => [92, 60, 40] });
    speaker(103);
    // the lava lamp: a dark base, the glass (its wax drawn each frame), a cap
    this.box3(LAVA.x - 2, LAVA.y - 2, z, LAVA.x + 2, LAVA.y + 2, z + 4, [64, 58, 62], id);
    const [lx, ly] = P(LAVA.x, LAVA.y, z + 4);
    for (let r = 0; r < 12; r++) {
      const half = r < 2 ? 1.5 : r < 9 ? 2.5 : 2;
      for (let c = -Math.ceil(half); c < Math.ceil(half); c++) {
        if (Math.abs(c + 0.5) > half) continue;
        const x = Math.round(lx) + c, y = Math.round(ly) - 1 - r;
        this.put(x, y, [220, 90, 60], id, M_WAX, LAVA.x, LAVA.y, z + 5 + r);
        this.lavaGlass.push(y * RW + x);
      }
    }
    this.box3(LAVA.x - 1, LAVA.y - 1, z + 16, LAVA.x + 1, LAVA.y + 1, z + 18, [64, 58, 62], id, { edge: false });
    // the synth along the front: wooden cheeks, a cream body, its keys
    this.box3(70, 15, z, 110, 25, z + 3, SYN_BODY, id, {
      top: (X, Y) => {
        if (Y < 18.5) {
          if (X > 74 && X < 80 && Y > 16 && Y < 18) return [40, 46, 44];   // its little screen
          if (X > 82 && X < 106 && Math.round(X) % 3 === 0 && Y > 16 && Y < 18) return [40, 38, 42];   // knobs
          return SYN_BODY;
        }
        if (X < 72.5 || X > 107.5) return SYN_BODY;
        // white keys two wide; black keys between some of them, shorter
        const k = Math.floor((X - 72.5) / 2 + 0.25), pos = (X - 72.5) / 2 + 0.25 - k, n = k % 7;
        const black = Y < 21.5 && pos < 0.5 && n !== 0 && n !== 3;
        if (black) return [34, 32, 36];
        return Y > 24 ? [214, 208, 196] : [246, 242, 232];
      },
    });
    this.box3(68, 14, z, 70, 26, z + 4, SYN_CHEEK, id);
    this.box3(110, 14, z, 112, 26, z + 4, SYN_CHEEK, id);
    // the pads (lit each frame)
    for (let k = 0; k < 16; k++) this.pads.push([]);
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
      const i = y * RW + x;
      if (this.id[i] !== id || this.wz[i] !== z + 3) continue;
      const X = this.wx[i], Y = this.wy[i];
      const pu = (X - GB_PADS.x) / 3, pv = (Y - GB_PADS.y) / 3;
      if (pu < 0 || pv < 0 || pu >= 4 || pv >= 4) continue;
      if (pu % 1 > 0.72 || pv % 1 > 0.72) continue;
      this.pads[Math.floor(pv) * 4 + Math.floor(pu)].push(i);
      this.mat[i] = M_PAD;
    }
  }

  private buildChair(): void {
    // an office chair, pulled out a little: its feet, the post, the seat, the back
    const c: RGB = [56, 92, 98], base: RGB = [44, 44, 48];
    this.box3(84, 36, 0, 98, 37.5, 1.5, base);
    this.box3(90, 30, 0, 91.5, 44, 1.5, base);
    this.box3(90, 36, 1.5, 91.5, 37.5, 13, [150, 150, 158], 0, { edge: false });
    this.box3(84, 30, 13, 98, 42, 16, c);
    this.box3(85, 40, 16, 97, 42, 27, c, 0, { left: (X, _Y, Z) => (Z > 25.5 || X < 85.8 || X > 96.2 ? dk(c, 0.7) : dk(c, 0.85)) });
  }

  // ---------- light ----------
  /** Light the still picture for the hour. */
  setLight(L: RoomLight): void {
    this.light = L;
    const { look, sun } = L;
    const day = sun.moon ? 0 : clamp(sun.up * 1.6 + 0.1);
    const night = clamp(look.stars);
    // the room's own light: cool and dim at night, warm by day; brighter as the sky is
    const sky = (look.low[0] + look.low[1] + look.low[2]) / 765;
    const amb: RGB = [0.34 + 0.58 * day + 0.1 * sky, 0.36 + 0.55 * day + 0.08 * sky, 0.52 + 0.4 * day + 0.04 * sky];
    // the sun's (or moon's) patch: from the window, angled with the hour
    const beamK = sun.moon ? 0.22 * night : 0.75 * day;
    const beamC: RGB = sun.moon ? [0.6, 0.7, 1] : mix([1, 0.96, 0.86], [look.sun[0] / 255, look.sun[1] / 255 * 0.92, look.sun[2] / 255 * 0.8], 0.5);
    const drift = (sun.x - 0.5) * 1.1, steep = 0.35 + 0.9 * (sun.moon ? 0.5 : sun.up);
    const lavaK = 0.18 + 0.5 * night, padK = 0.05 + 0.25 * night, tankK = 0.06 + 0.3 * night;
    const winX = (W_X0 + W_X1) / 2, winZ = (W_Z0 + W_Z1) / 2;
    const Q = 10;   // light levels per unit
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
      const i = y * RW + x, m = this.mat[i];
      if (m === M_NONE) { this.still[i] = 0; continue; }
      const X = this.wx[i], Y = this.wy[i], Z = this.wz[i];
      let r = amb[0], g = amb[1], b = amb[2];
      // (the right wall, turned from the light, a little darker; the floor's front edge too)
      if (m === M_WALL && Y < 0.5) { r *= 0.92; g *= 0.92; b *= 0.94; }
      // the patch of light: follow the light back to the window; is it in the glass (not behind the cross)?
      if (beamK > 0 && Y > 0.5 && m !== M_GLASS) {
        const t = Y, wxp = X - drift * t, wzp = Z + steep * t;
        if (wxp >= W_X0 && wxp < W_X1 && wzp >= W_Z0 && wzp < W_Z1 && Math.abs(wxp - W_MX) > 1.1 && Math.abs(wzp - W_MZ) > 1) {
          const k = beamK * (m === M_FLOOR ? 1 : 0.7);
          r += beamC[0] * k; g += beamC[1] * k; b += beamC[2] * k;
        }
      }
      // the window's glow on the walls round it
      if (m === M_WALL || m === M_SOLID) {
        const dw = Math.hypot(X - winX, Y * 1.4, (Z - winZ) * 0.8);
        const f = Math.max(0, 1 - dw / 60) ** 2 * (0.3 * day + 0.08 * night);
        r += f * 0.9; g += f * 0.95; b += f;
      }
      // the lava lamp's warm pool, and the pads' glow
      const dl = Math.hypot(X - LAVA.x, Y - LAVA.y, (Z - LAVA.z - 8) * 1.2);
      if (dl < 46) { const f = lavaK * (1 - dl / 46) ** 2; r += f; g += 0.42 * f; b += 0.3 * f; }
      const dt = Math.hypot(X - (TANK.x0 + TANK.x1) / 2, (Y - (TANK.y0 + TANK.y1) / 2) * 0.7, Z - TANK.z0 - 15);
      if (dt < 44) { const f = tankK * (1 - dt / 44) ** 2; r += 0.35 * f; g += 0.8 * f; b += f; }
      const dp = Math.hypot(X - 83, Y - 8, Z - DK_Z - 3);
      if (dp < 22) { const f = padK * (1 - dp / 22) ** 2; r += 0.7 * f; g += 0.55 * f; b += f; }
      // stepped into levels, with a dither between them
      const th = BAYER[((y & 3) << 2) | (x & 3)];
      r = Math.floor(r * Q + th) / Q; g = Math.floor(g * Q + th) / Q; b = Math.floor(b * Q + th) / Q;
      this.lit[i * 3] = r; this.lit[i * 3 + 1] = g; this.lit[i * 3 + 2] = b;
      if (m === M_GLASS || m === M_PAD || m === M_WAX || m === M_GLOW) { this.still[i] = 0; continue; }
      // (the tank's own light keeps its water bright at night)
      if (m === M_SEA) { this.lit[i * 3] = Math.max(r, 0.8); this.lit[i * 3 + 1] = Math.max(g, 0.85); this.lit[i * 3 + 2] = Math.max(b, 0.9); }
      this.still[i] = pk(this.col[i * 3] * r, this.col[i * 3 + 1] * g, this.col[i * 3 + 2] * b);
    }
    this.paintSea();
  }

  // ---------- the tank's sea ----------
  private sea: Uint8ClampedArray | null = null;
  private seaW = 0;
  private seaH = 0;
  /** A new picture of the sea (from the card's worker), shrunk onto the tank's front glass. */
  setSea(px: Uint8ClampedArray, w: number, h: number): void {
    this.sea = px; this.seaW = w; this.seaH = h;
    this.paintSea();
  }
  private paintSea(): void {
    if (!this.light) return;
    const s = this.sea, sw = this.seaW, sh = this.seaH;
    for (const { i, c, r } of this.seaPx) {
      let R = 40, G = 100, B = 120;
      if (s) {
        // each pixel: the average of the sea's pixels under it, seen through a little water
        const x0 = Math.floor((c / TANK_W) * sw), x1 = Math.max(x0 + 1, Math.floor(((c + 1) / TANK_W) * sw));
        const y0 = Math.floor((r / TANK_H) * sh), y1 = Math.max(y0 + 1, Math.floor(((r + 1) / TANK_H) * sh));
        R = G = B = 0;
        let n = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const j = (y * sw + x) * 4; R += s[j]; G += s[j + 1]; B += s[j + 2]; n++; }
        R = R / n * 0.85 + 40 * 0.15; G = G / n * 0.85 + 120 * 0.15; B = B / n * 0.85 + 140 * 0.15;
      }
      this.still[i] = pk(R * this.lit[i * 3], G * this.lit[i * 3 + 1], B * this.lit[i * 3 + 2]);
    }
  }

  // ---------- each frame ----------
  /**
   * Draw the room into `out` (a screen-sized buffer `ow` wide) with its top
   * left corner at (ox, oy): the still picture, then what moves. `hover`: the
   * place pointed at (its outline, `glow` 0–1); `beat` 0–1 how lively the
   * pads are.
   */
  draw(out: Int32Array, ow: number, oh: number, ox: number, oy: number, t: number, dt: number, hover: { id: number; k: number }[], beat: number, calm: boolean): void {
    const st = this.still;
    // the still picture (its empty pixels show the backdrop already there)
    for (let y = 0; y < RH; y++) {
      const sy = y + oy;
      if (sy < 0 || sy >= oh) continue;
      const row = sy * ow + ox, srow = y * RW;
      for (let x = 0; x < RW; x++) {
        const v = st[srow + x];
        if (v !== 0) out[row + x] = v;
      }
    }
    const at = (i: number) => { const x = i % RW, y = (i / RW) | 0; return (y + oy) * ow + x + ox; };
    this.drawNeon(out, at);
    this.drawWindow(out, at, t, dt, calm);
    // the tank's bubbles, rising up one end of the front glass
    for (let k = 0; k < 4; k++) {
      const u = ((t * (calm ? 0.12 : 0.3) + k * 0.25) % 1), Z = TANK_WZ0 + u * (TANK_WZ1 - TANK_WZ0 - 0.5), Y = TANK.y1 - 4 + Math.sin(u * 9 + k) * 0.6;
      const [x, y] = P(TANK.x1, Y, Z);
      const xi = Math.floor(x), yi = Math.floor(y);
      if (this.mat[yi * RW + xi] === M_SEA) out[at(yi * RW + xi)] = pk(206, 240, 246);
    }
    // the lava lamp's wax: blobs rising and falling in the glow
    this.lava += dt * (calm ? 0.12 : 0.3);
    const [lx, ly] = P(LAVA.x, LAVA.y, DK_Z + 4);
    for (const i of this.lavaGlass) {
      const x = i % RW, y = (i / RW) | 0;
      const h = (Math.round(ly) - 1 - y) / 12;   // 0 bottom … 1 top
      let wax = h < 0.12 ? 1 : 0;
      for (let b = 0; b < 3; b++) {
        const by = 0.5 + 0.42 * Math.sin(this.lava * (0.6 + b * 0.23) + b * 2.1), bx = Math.round(lx) - 0.5 + Math.sin(this.lava * 0.8 + b) * 0.6;
        if (Math.hypot((x + 0.5 - bx) * 1.1, (h - by) * 12) < 1.7 + b * 0.2) wax = 1;
      }
      const glow = 0.85 + 0.15 * Math.sin(this.lava * 3);
      out[at(i)] = wax ? pk(255 * glow, 140 * glow, 70 * glow) : pk(200 * glow, 60 * glow, 70 * glow);
    }
    // the pads: a slow pattern of their own (while the beat isn't playing them)
    if (beat < 0.5) {
      this.padT += dt * (calm ? 0.5 : 1);
      const st16 = Math.floor(this.padT * 2.2);
      if (st16 !== this.step) {
        this.step = st16;
        const hits = [0, 5, 10, 15, 2, 7, 8, 13, 4, 11];
        this.padFlash[hits[st16 % hits.length]] = 1;
      }
    }
    for (let k = 0; k < 16; k++) {
      this.padFlash[k] = Math.max(0, this.padFlash[k] - dt * 2.2);
      const c = TRACK[k % TRACK.length], f = Math.max(0.42, this.padFlash[k]);
      const v = pk(c[0] * f + 30 * (1 - f), c[1] * f + 32 * (1 - f), c[2] * f + 38 * (1 - f));
      for (const i of this.pads[k]) out[at(i)] = v;
    }
    // the record turns: a pale glint going round
    const ga = t * (calm ? 1.2 : 3.4);
    for (const i of this.recordPx) {
      const a = Math.atan2(this.wy[i] - REC.y, this.wx[i] - REC.x);
      const d = Math.abs(((a - ga) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
      if (d < 0.35) out[at(i)] = pk(70, 68, 76);
    }
    this.drawClock(out, at);
    // the outline round the place pointed at
    for (const h of hover) {
      if (h.k <= 0.01) continue;
      const ring = this.outline[h.id as SpotId];
      if (!ring) continue;
      const c = mix([255, 214, 140], [255, 248, 226], 0.5);
      for (const i of ring) {
        const j = at(i), o = out[j];
        const r = o & 255, g = (o >> 8) & 255, b = (o >> 16) & 255;
        out[j] = pk(r + (c[0] - r) * h.k, g + (c[1] - g) * h.k, b + (c[2] - b) * h.k);
      }
    }
  }

  /** The name in neon: the glow on the wall, the haze round the tubes, the tubes (unlit glass when it's off). */
  private drawNeon(out: Int32Array, at: (i: number) => number): void {
    const n = this.neon, c = NEON.col, core = NEON.core;
    if (n > 0.01) {
      for (const { i, w } of this.neonGlow) {
        const j = at(i), o = out[j], k = w * n;
        out[j] = pk((o & 255) + c[0] * k, ((o >> 8) & 255) + c[1] * k, ((o >> 16) & 255) + c[2] * k);
      }
      for (const i of this.halo) {
        const j = at(i), o = out[j], k = 0.55 * n;
        const r = o & 255, g = (o >> 8) & 255, b = (o >> 16) & 255;
        out[j] = pk(r + (c[0] - r) * k, g + (c[1] - g) * k, b + (c[2] - b) * k);
      }
    }
    const off: RGB = [176, 150, 164];
    const v = pk(off[0] + (core[0] - off[0]) * n, off[1] + (core[1] - off[1]) * n, off[2] + (core[2] - off[2]) * n);
    for (const i of this.tube) out[at(i)] = v;
  }

  /** A pad lights (for a note of the beat). */
  hit(k: number): void { this.padFlash[k & 15] = 1; }

  /** Where to zoom to, going into each place (on the picture). */
  focus(id: SpotId): { x0: number; y0: number; x1: number; y1: number } {
    if (id === SPOT.window) return this.glassBox;
    if (id === SPOT.tank) return this.seaBox;
    const a = P(DK_X0, DK_Y1, DK_Z), b = P(DK_X1, 0, DK_Z), c = P(DK_X0, 0, DK_Z + 12), d = P(DK_X1, DK_Y1, DK_Z);
    return { x0: a[0], y0: c[1], x1: b[0], y1: d[1] };
  }

  /** The clock's hands, at the visitor's time. */
  private drawClock(out: Int32Array, at: (i: number) => number): void {
    const h = this.light?.hour ?? 12;
    const hand = (a: number, len: number, c: number) => {
      for (let s = 0; s <= len; s += 0.5) {
        const X = CLOCK.x + Math.sin(a) * s, Z = CLOCK.z + Math.cos(a) * s;
        const [x, y] = P(X, 0, Z);
        const xi = Math.floor(x), yi = Math.floor(y);
        if (xi >= 0 && yi >= 0 && xi < RW && yi < RH) out[at(yi * RW + xi)] = c;
      }
    };
    hand(((h % 12) / 12) * Math.PI * 2, CLOCK.r * 0.5, pk(40, 36, 38));
    hand(((h % 1)) * Math.PI * 2, CLOCK.r * 0.8, pk(40, 36, 38));
  }

  /** Out of the window: the sky for the hour, the sun or the moon, clouds, hills, the forest, now and then a bird. */
  private birdT = 4;
  private bird = { x: 0, y: 0, v: 0, on: false };
  private drawWindow(out: Int32Array, at: (i: number) => number, t: number, dt: number, calm: boolean): void {
    const L = this.light;
    if (!L) return;
    const { look, sun } = L;
    const b = this.glassBox, w = b.x1 - b.x0, h = b.y1 - b.y0;
    const night = clamp(look.stars), day = sun.moon ? 0 : clamp(sun.up * 1.6 + 0.1);
    const horizon = 0.62;
    const sunX = 0.15 + 0.7 * sun.x, sunY = 0.12 + 0.45 * (1 - (sun.moon ? 0.7 : sun.up));
    // a bird crosses now and then (in the day)
    this.birdT -= calm ? 0 : dt;
    if (this.birdT < 0 && !this.bird.on && day > 0.3) { this.bird = { x: -0.1, y: 0.18 + Math.random() * 0.25, v: 0.12 + Math.random() * 0.08, on: true }; }
    if (this.bird.on) { this.bird.x += this.bird.v * dt; if (this.bird.x > 1.1) { this.bird.on = false; this.birdT = 6 + Math.random() * 10; } }
    const treeDark = mix(mix([46, 92, 60], [74, 120, 70], day), [14, 26, 30], night * 0.85);
    const treeFar = mix(mix(look.low, [70, 110, 90], 0.55), [24, 36, 50], night * 0.7);
    const hill = mix(mix(look.low, [96, 130, 110], 0.5), [30, 40, 60], night * 0.6);
    for (const i of this.glass) {
      const x = i % RW, y = (i / RW) | 0;
      const u = (x - b.x0 + 0.5) / w, v = (y - b.y0 + 0.5) / h;
      // the sky: top to the horizon, in bands with a checker seam
      const bands = 7, bv = v / horizon * bands, bi = Math.floor(bv) + (bv % 1 > 0.8 && (x + y) & 1 ? 1 : 0);
      const sv = clamp((bi + 0.5) / bands);
      let c: RGB = sv < 0.55 ? mix(look.top, look.mid, sv / 0.55) : mix(look.mid, look.low, (sv - 0.55) / 0.45);
      // the sun or the moon, with a ring of glow
      const ds = Math.hypot((u - sunX) * w, (v - sunY) * h);
      if (ds < (sun.moon ? 2.6 : 3.4)) c = sun.moon ? [236, 238, 246] : lt(look.sun, 0.3);
      else if (ds < 6.5) c = mix(c, look.sun, sun.moon ? 0.12 : 0.3);
      // stars
      if (night > 0.3 && hash(x, y, 31) > 0.985 && Math.sin(t * 1.7 + hash(x, y, 32) * 9) > -0.2) c = mix(c, [240, 240, 255], night);
      // a cloud or two, drifting very slowly
      const cu = u * 2.2 + t * 0.006, cl = fbm(cu * 3, v * 5, 44, 3);
      if (v < horizon - 0.1 && cl > 0.6 - 0.1 * (1 - v)) c = mix(c, look.cloud[cl > 0.66 ? 0 : 1], 0.85);
      // the bird
      if (this.bird.on) {
        const bx = (u - this.bird.x) * w, by = (v - this.bird.y) * h, flap = Math.sin(t * 9) > 0 ? 1 : 0;
        if ((Math.abs(bx) < 1.6 && Math.abs(by + Math.abs(bx) * 0.5 * (flap ? 1 : -0.4)) < 0.5)) c = look.bird;
      }
      // far hills, then the forest's edge: a far row of treetops and a near one
      const hillY = horizon - 0.06 * Math.sin(u * 4 + 1) - 0.04;
      if (v > hillY) c = hill;
      const far = horizon + 0.02 - 0.07 * Math.abs(Math.sin(u * 23)) - 0.03 * hash(Math.floor(u * 12), 0, 5);
      if (v > far) c = treeFar;
      const nearTop = horizon + 0.1 - 0.16 * Math.pow(Math.abs(Math.sin(u * 13 + 0.6)), 0.6) - 0.05 * hash(Math.floor(u * 7), 1, 6);
      if (v > nearTop) {
        const lit = (Math.sin(u * 13 + 0.6) > 0 ? 1 : 0) && v < nearTop + 0.06;
        c = lit ? lt(treeDark, 0.15 * day) : treeDark;
        if (hash(x, y, 7) > 0.92) c = dk(c, 0.85);
      }
      // a faint glint on the glass
      const gl = (x - b.x0) - (y - b.y0) * 0.9;
      if (gl > w * 0.62 && gl < w * 0.62 + 2) c = lt(c, 0.12);
      out[at(i)] = pk(c[0], c[1], c[2]);
    }
  }
}
