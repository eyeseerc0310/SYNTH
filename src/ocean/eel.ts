// eel.ts — SHALLOWS's moray eel (the Eel layer). It lives in a hole in one
// of the two big rocks (not the octopus's: the octopus keeps off its rock).
// Turned up a little, only its head shows at the mouth of the hole; further,
// it leans out, its body swaying slowly in the current. Like a real moray it
// breathes by opening and closing its mouth, slowly, and here that's in time
// with the music's breathing (and its own low note, which swells as it
// does). A fish that strays in front of it gets snapped at: the eel lunges,
// jaws wide, and the fish scatter. Touch it and it pulls back into its hole,
// then peeks out again a few seconds later.
//
// It's drawn onto the sea floor after the rocks: a dark hole in the rock's
// edge, and the eel coming out of it (what's further in is hidden in the rock).

import { shade, type Palette, type RGB } from './palettes';
import type { Rock, Surface } from './creatures';
import { hash } from '../shared/noise';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const mixC = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** How long a snap takes (s): out fast, back slower. */
const SNAP = 0.5;
/** How near (px) in front of its head a fish must be for it to snap. */
export const EEL_REACH = 11;

export class Eel {
  private rock: Rock | null = null;
  /** It's there at all (its slider is up), 0–1. */
  vis = 0;
  /** How far out of its hole (0 in … 1 all the way). */
  private out = 0;
  private shy = 0;        // seconds left tucked in (touched)
  private snapT = -1;     // seconds into a snap (−1: not snapping)
  private cool = 4;       // till it can snap again
  private look = 0;       // its head turned toward a fish (radians)
  private lookTo = 0;
  private t = rnd(0, 50);
  private W = 0;
  private H = 0;
  /** Where its head is (px), which way it faces, and how wide its mouth is (0–1), as of the last update. */
  hx = 0;
  hy = 0;
  ha = 0;
  gape = 0;
  /** It snapped at a fish, at (x, y) (for the fish to scatter, and its sound). */
  onSnap?: (x: number, y: number) => void;

  /** Its home: one of the big rocks. */
  layout(rock: Rock | null): void { this.rock = rock; }
  get home(): Rock | null { return this.rock; }

  /** The rock in pixels, and which way its hole faces (out toward the middle of the sea, a little turned). */
  private rockAt(): { x: number; y: number; r: number; face: number } {
    const k = this.rock!;
    const x = k.u * this.W, y = k.v * this.H;
    return { x, y, r: Math.max(2, k.r * 240), face: Math.atan2(this.H / 2 - y, this.W / 2 - x) - 0.45 };
  }

  /** Touched: it pulls back in, and stays in a few seconds. */
  tuck(): void { if (this.vis > 0.3) { this.shy = rnd(4, 7); this.snapT = -1; } }

  /** A fish at (x, y), in front of it and near: it snaps (if it's out, and hasn't just). True if it did. */
  snapAt(x: number, y: number): boolean {
    if (this.snapT >= 0 || this.cool > 0 || this.out < 0.45 || this.shy > 0 || this.vis < 0.8) return false;
    this.snapT = 0;
    this.cool = rnd(5, 11);
    this.lookTo = Math.max(-0.6, Math.min(0.6, Math.atan2(Math.sin(Math.atan2(y - this.hy, x - this.hx) - this.ha), Math.cos(Math.atan2(y - this.hy, x - this.hx) - this.ha))));
    return true;
  }

  /** `breath`: the music's slow breathing (0–1): its mouth opens and closes with it. */
  update(dt: number, amount: number, W: number, H: number, breath: number, flowX: number, flowY: number): void {
    const k = (tc: number) => 1 - Math.exp(-dt / tc);
    this.W = W; this.H = H; this.t += dt;
    this.vis += ((amount > 0.01 && this.rock ? 1 : 0) - this.vis) * k(1);
    this.shy = Math.max(0, this.shy - dt);
    this.cool = Math.max(0, this.cool - dt);
    // a little turned up, just its head at the hole; further, it leans right out
    const want = this.shy > 0 ? 0 : this.vis * (0.3 + 0.7 * clamp01((amount - 0.05) / 0.55));
    this.out += (want - this.out) * k(want < this.out ? 0.3 : 2.2);
    // it looks about, now and then, and turns toward what it's snapping at
    if (this.snapT < 0 && Math.random() < dt * 0.25) this.lookTo = rnd(-0.35, 0.35);
    this.look += (this.lookTo - this.look) * k(this.snapT >= 0 ? 0.06 : 0.8);
    let lunge = 0;
    if (this.snapT >= 0) {
      const was = this.snapT;
      this.snapT += dt;
      const q = this.snapT / SNAP;
      lunge = q < 0.25 ? q / 0.25 : 1 - (q - 0.25) / 0.75;
      if (was < SNAP * 0.25 && this.snapT >= SNAP * 0.25) this.onSnap?.(this.hx, this.hy);
      if (this.snapT >= SNAP) { this.snapT = -1; this.lookTo = 0; }
    }
    // its mouth: slowly with the music's breath; wide on the way out of a snap, shut as it bites
    const g0 = 0.15 + 0.85 * breath;
    this.gape = this.snapT >= 0 ? (this.snapT < SNAP * 0.22 ? 1 : 0) : g0 * clamp01(this.out * 2);
    if (!this.rock) return;
    const s = this.shape(lunge, flowX, flowY);
    const n = s.length - 1;
    this.hx = s[n][0]; this.hy = s[n][1];
    this.ha = Math.atan2(s[n][1] - s[n - 1][1], s[n][0] - s[n - 1][0]);
    this.lunge = lunge;
    this.flowX = flowX; this.flowY = flowY;
  }
  private lunge = 0;
  private flowX = 0;
  private flowY = 0;

  /** Its spine, from deep in the hole to the tip of its snout: points every half pixel. */
  private shape(lunge: number, flowX: number, flowY: number): [number, number][] {
    const k = this.rockAt();
    const ca = Math.cos(k.face), sa = Math.sin(k.face);
    const inner = k.r * 0.45;                          // from where in the rock (behind the hole)
    const reach = 2 + 15 * this.out + 7 * lunge;       // how far out of the hole its snout is
    const len = k.r * 0.95 - inner + reach;
    const drift = (-flowX * sa + flowY * ca) * 0.06;   // the current leans it a little
    const pts: [number, number][] = [];
    for (let s = 0; s <= len; s += 0.5) {
      const o = Math.max(0, s - (k.r * 0.95 - inner));           // how far out of the hole this point is
      const w = o / Math.max(1, reach);
      // a slow sway travelling up its body, more toward its head; its head turned toward what it's after
      const lat = (1.4 + 0.8 * this.out) * w * w * Math.sin(o * 0.32 - this.t * 1.3) * (1 - 0.7 * lunge)
        + this.look * o * o * 0.06 + drift * o * w;
      const d = inner + s;
      pts.push([k.x + ca * d - sa * lat, k.y + sa * d + ca * lat]);
    }
    return pts;
  }

  /** The hole in its rock, then the eel coming out of it. */
  draw(s: Surface, pal: Palette): void {
    if (this.vis < 0.02 || !this.rock) return;
    const k = this.rockAt();
    const ca = Math.cos(k.face), sa = Math.sin(k.face);
    const hx = k.x + ca * k.r * 0.8, hy = k.y + sa * k.r * 0.8; // the hole, at the rock's edge
    // the hole: a dark opening, darkest in the middle (it's always there: it's the rock's)
    for (let j = -4; j <= 4; j++) {
      for (let i = -4; i <= 4; i++) {
        const u = i * ca + j * sa, v = -i * sa + j * ca;          // u: out of the rock, v: across
        const q = (u / 2.3) ** 2 + (v / 3.6) ** 2;
        if (q <= 1) s.darken(hx + i, hy + j, 0.35 + 0.35 * q);
      }
    }
    const A = this.vis;
    if (this.out < 0.02 && A < 0.5) return;
    const pts = this.shape(this.lunge, this.flowX, this.flowY);
    const n = pts.length - 1;
    if (n < 2) return;
    const [body, spot] = pal.eel;
    const lit = shade(body, 0.2), dim = shade(body, -0.25), belly = mixC(body, [236, 228, 170], 0.35);
    const eyeW: RGB = [236, 226, 150], eyeP: RGB = shade(spot, -0.5), mouth: RGB = shade(spot, -0.3), inside: RGB = [120, 40, 46];
    const S = n * 0.5;                                  // its length along the spine
    const radius = (s: number) => {
      const fromTip = S - s;
      if (fromTip < 4.5) return 1.3 + 1.6 * Math.sqrt(fromTip / 4.5); // the head, rounding to a blunt snout
      return 2.9 + 0.25 * Math.sin(s * 0.7);                           // the body (a little uneven)
    };
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 = Math.floor(x0 - 4); y0 = Math.floor(y0 - 4); x1 = Math.ceil(x1 + 4); y1 = Math.ceil(y1 + 4);
    const Wd = x1 - x0 + 1, Hd = y1 - y0 + 1;
    const grid: (RGB | null)[] = new Array(Wd * Hd).fill(null);
    const inRock = (x: number, y: number) => {
      const dx = x - k.x, dy = y - k.y;
      if (Math.hypot(dx, dy) >= k.r * 0.86) return false;
      const u = (x - hx) * ca + (y - hy) * sa, v = -(x - hx) * sa + (y - hy) * ca;
      return !((u / 2.6) ** 2 + (v / 3.6) ** 2 <= 1 && u > -1.5); // (in the hole's mouth it shows)
    };
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        if (inRock(px, py)) continue;
        let bi = 0, bd = 1e9;
        for (let i = 0; i <= n; i += 1) {
          const d = (pts[i][0] - px) ** 2 + (pts[i][1] - py) ** 2;
          if (d < bd) { bd = d; bi = i; }
        }
        const sAt = bi * 0.5, r = radius(sAt);
        if (bd > r * r) continue;
        // which side of its spine (− left, + right), and how far across (0 middle … 1 edge)
        const a = bi < n ? bi : n - 1;
        const tx = pts[a + 1][0] - pts[a][0], ty = pts[a + 1][1] - pts[a][1], tl = Math.hypot(tx, ty) || 1;
        const side = ((px - pts[bi][0]) * -ty + (py - pts[bi][1]) * tx) / tl;
        const across = Math.min(1, Math.abs(side) / r);
        const fromTip = S - sAt;
        let c: RGB;
        // lit from the top left: the side toward it is lighter, the far side darker; a pale edge low on its sides
        const toLight = (-ty * -0.6 + tx * -0.8) / tl * Math.sign(side || 1);
        c = across > 0.78 ? (toLight > 0 ? belly : dim) : toLight > 0.3 && across > 0.35 ? lit : body;
        // mottled: dark blotches all over (fewer on its head), going where it goes
        const m = hash(Math.floor(sAt * 0.8), Math.floor((side + 6) * 0.85), 71);
        if (m > (fromTip < 4 ? 0.78 : 0.55) && across < 0.9) c = mixC(c, spot, 0.7);
        // its head: eyes up on top, a long mouth along the snout (open as it breathes)
        if (fromTip < 4.6) {
          const ex = fromTip - 2.6, ey = Math.abs(side) - 1.05;
          if (ex * ex + ey * ey < 0.55) c = ex > 0.05 ? eyeW : eyeP;
          const g = this.gape;
          if (fromTip < 3.4 && Math.abs(side) < 0.25 + g * 0.9 * (1 - fromTip / 3.4) + 0.15) c = g > 0.45 && Math.abs(side) < g * 0.7 * (1 - fromTip / 3.4) ? inside : mouth;
        }
        grid[(y - y0) * Wd + (x - x0)] = c;
      }
    }
    for (let y = 0; y < Hd; y++) {
      for (let x = 0; x < Wd; x++) {
        const c = grid[y * Wd + x];
        if (c) { s.blend(x0 + x, y0 + y, c, A); continue; }
        if (inRock(x0 + x + 0.5, y0 + y + 0.5)) continue;
        const near = (x > 0 && grid[y * Wd + x - 1]) || (x < Wd - 1 && grid[y * Wd + x + 1]) || (y > 0 && grid[(y - 1) * Wd + x]) || (y < Hd - 1 && grid[(y + 1) * Wd + x]);
        if (near) s.darken(x0 + x, y0 + y, 1 - 0.45 * A);
      }
    }
    if (pal.bio > 0.3 && this.gape > 0.5) s.add(this.hx, this.hy, pal.glow, 0.08 * pal.bio);
  }

  /** What it's doing (for tests). */
  get state(): { vis: number; out: number; shy: number; snapping: boolean; x: number; y: number; gape: number } {
    return { vis: +this.vis.toFixed(2), out: +this.out.toFixed(2), shy: +this.shy.toFixed(1), snapping: this.snapT >= 0, x: Math.round(this.hx), y: Math.round(this.hy), gape: +this.gape.toFixed(2) };
  }
}
