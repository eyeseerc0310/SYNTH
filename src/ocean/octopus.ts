// octopus.ts — SHALLOWS's octopus. It lives in a den under the biggest rock
// out on the open sand. Turned up a little, it only peeks out (its eyes and
// the tips of its arms); further, it comes out onto the sand, its eight arms
// spread, each curling as it plays its note. Its colour changes with every
// chord, the new one washing out from its head to the tips of its arms (as
// a real octopus's does). On a big moment it blanches, puffs a cloud of ink,
// darts back under its rock, and a few seconds later creeps out again.
//
// It's drawn onto the sea floor (under the rocks, so its den's rock covers
// it), and its ink into the water above.

import { smooth } from './tide';
import { shade, type Palette, type RGB } from './palettes';
import type { Rock, Surface } from './creatures';
import { BAYER, hash } from '../shared/noise';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mixC = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** Its colours, one for each chord of the key (round again if there are more). */
const COLS: RGB[] = [[226, 96, 60], [180, 83, 184], [240, 162, 60], [240, 106, 122], [138, 100, 224], [204, 100, 60], [232, 192, 64]];
const PALE: RGB = [236, 226, 212];
const INK: RGB = [22, 18, 34];

interface Blob { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number }

export class Octopus {
  private den: Rock = { u: 0.5, v: 0.5, r: 0.02 };
  /** It's there at all (its slider is up), 0–1. */
  private vis = 0;
  /** How far out: 0 hidden under its rock … 1 out on the sand. */
  private out = 0;
  private hide = 0;                         // seconds left hiding after an ink
  private pale = 0;                         // startled: it blanches
  private from: RGB = COLS[0];
  private to: RGB = COLS[0];
  private wash = 9;                         // since its colour began to change
  private curl = new Float32Array(8).fill(9);   // since each arm last curled
  private curlV = new Float32Array(8);
  private t = 0;
  private blobs: Blob[] = [];
  /** Where it is now (px), for the ink. */
  private hx = 0;
  private hy = 0;
  private a = 0;

  /** Its den: the biggest of the rocks on the open sand (after the reef's four). */
  layout(rocks: Rock[]): void {
    let best = rocks[4] ?? rocks[0];
    for (const r of rocks.slice(4)) if (r.r > best.r) best = r;
    if (best) this.den = best;
  }

  /** One of its arms curls (and plays); `chord` ≥ 0: the chord just changed, and its colour with it. */
  arm(i: number, chord: number, vel: number): void {
    this.curl[i & 7] = 0;
    this.curlV[i & 7] = vel;
    if (chord >= 0) {
      this.from = mixC(this.from, this.to, clamp01(this.wash / 1.2));
      this.to = COLS[chord % COLS.length];
      this.wash = 0;
    }
  }

  /** A big moment: ink, and back under the rock. */
  ink(): void {
    if (this.vis < 0.2 || this.out < 0.08) return;
    this.hide = 5.5;
    this.pale = 1;
    for (let i = 0; i < 30; i++) {
      const a = this.a + (Math.random() - 0.5) * 2.6, sp = 6 + Math.random() * 18;
      this.blobs.push({ x: this.hx, y: this.hy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 1, life: 0, max: 3.5 + Math.random() * 2 });
    }
  }

  update(dt: number, amount: number, W: number, H: number, flowX: number, flowY: number): void {
    const k = (tc: number) => 1 - Math.exp(-dt / tc);
    this.t += dt;
    this.vis += ((amount > 0.01 ? 1 : 0) - this.vis) * k(1.2);
    this.hide = Math.max(0, this.hide - dt);
    const want = this.hide > 0 ? 0.1 : 0.18 + 0.82 * smooth(0.05, 0.75, amount);
    this.out += (want - this.out) * k(want < this.out ? 0.25 : 2.5);   // it darts in, and creeps out
    this.pale *= Math.exp(-dt / 2);
    this.wash += dt;
    for (let i = 0; i < 8; i++) this.curl[i] += dt;
    for (const b of this.blobs) {
      b.life += dt;
      b.x += (b.vx + flowX * 0.6) * dt; b.y += (b.vy + flowY * 0.6) * dt;
      const drag = Math.exp(-dt * 1.4);
      b.vx *= drag; b.vy *= drag;
      b.r = 1 + 4.5 * Math.sqrt(b.life / b.max);
    }
    this.blobs = this.blobs.filter(b => b.life < b.max);
    // where it is: just inside the rock's edge when hidden, a little way out on the sand when out
    const rx = this.den.u * W, ry = this.den.v * H, rr = Math.max(2, this.den.r * 240);
    this.a = Math.atan2(H / 2 - ry, W / 2 - rx);
    const d = rr * 0.45 + this.out * (rr * 0.8 + 9);
    this.hx = rx + Math.cos(this.a) * d;
    this.hy = ry + Math.sin(this.a) * d;
  }

  /** Its colour at `s` along it (0 its head … 1 its arms' tips): the new colour washes outward. */
  private colourAt(s: number): RGB {
    let c = mixC(this.from, this.to, clamp01((this.wash - s * 0.7) / 0.35));
    if (this.pale > 0.01) c = mixC(c, PALE, this.pale * 0.85);
    return this.dusk > 0.01 ? mixC(c, this.deep, this.dusk) : c;
  }
  /** At night its colours sink toward the water's (like the coral's do). */
  private dusk = 0;
  private deep: RGB = [0, 0, 0];

  /** The octopus, on the sea floor (drawn before the rocks: its den's rock covers what's inside). */
  draw(s: Surface, pal: Palette): void {
    if (this.vis < 0.02) return;
    this.dusk = 0.45 * pal.bio;
    this.deep = pal.ramp[2];
    const A = this.vis, o = this.out, t = this.t;
    const ca = Math.cos(this.a), sa = Math.sin(this.a);
    const hx = this.hx, hy = this.hy;
    const pts: [number, number, RGB][] = [];
    const glows: [number, number, number][] = [];
    // the arms: from round the front of its head, spread like a fan, thick
    // at the root and tapering, each swaying, its tip curling outward (and
    // tight as it plays)
    for (let i = 0; i < 8; i++) {
      const fan = (-1 + (2 * i) / 7) * 1.9;
      const L = (3 + 8.5 * o) * (0.85 + 0.3 * hash(i, 3, 17));
      const side = i < 4 ? -1 : 1;
      const play = Math.exp(-this.curl[i] / 0.7) * Math.min(1, this.curl[i] / 0.06) * (0.5 + this.curlV[i]);
      const idle = 0.7 * Math.sin(t * 0.8 + i * 1.9) + 0.3 * Math.sin(t * 1.7 + i);
      let x = hx + Math.cos(this.a + fan) * 2, y = hy + Math.sin(this.a + fan) * 2;
      const N = 12;
      for (let j = 0; j <= N; j++) {
        const u = j / N;
        const th = this.a + fan * (1 + 0.1 * u) + idle * 0.6 * u + side * (1.6 * o + 5 * play) * u * u;
        x += Math.cos(th) * (L / N); y += Math.sin(th) * (L / N);
        const c = this.colourAt(0.2 + 0.8 * u);
        pts.push([x, y, u > 0.7 ? shade(c, 0.2) : c]);
        const w = u < 0.3 ? 1 : u < 0.6 ? 0.6 : 0;   // thicker near the head
        if (w) { const nx = -Math.sin(th), ny = Math.cos(th); pts.push([x + nx * w, y + ny * w, shade(c, -0.15)], [x - nx * w, y - ny * w, shade(c, 0.12)]); }
        if (play > 0.15 && pal.bio > 0.3) glows.push([x, y, 0.35 * play * pal.bio * A]);
      }
    }
    // the mantle (behind the head, toward its rock): an egg, lit from the top left, mottled
    const mx = hx - ca * 4, my = hy - sa * 4;
    const body = this.colourAt(0);
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const px = Math.floor(mx) + dx, py = Math.floor(my) + dy;
      const qx = px + 0.5 - mx, qy = py + 0.5 - my;
      const along = qx * ca + qy * sa, across = -qx * sa + qy * ca;
      const e = (along / (along < 0 ? 5 : 3.4)) ** 2 + (across / 3.7) ** 2;
      if (e > 1) continue;
      const lit = -(qx + qy) / 5;
      let c = lit > 0.35 ? shade(body, 0.28) : lit < -0.4 || e > 0.75 ? shade(body, -0.25) : body;
      if (hash(px, py, 41) < 0.18) c = shade(c, -0.18);
      pts.push([px, py, c]);
    }
    // the head between, and its eyes either side, looking out
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) pts.push([hx + dx, hy + dy, this.colourAt(0.1)]);
    const eyes: [number, number][] = [-1, 1].map(sd => [hx - sa * 2 * sd - ca * 0.6, hy + ca * 2 * sd - sa * 0.6]);
    // its shadow on the sand, a dark edge all round, then it
    for (const [x, y] of pts) s.darken(x + 1, y + 1, 1 - 0.22 * A);
    const edge = shade(body, -0.55);
    for (const [x, y] of pts) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) s.blend(x + dx, y + dy, edge, 0.85 * A);
    for (const [x, y, c] of pts) s.blend(x, y, c, A);
    for (const [x, y] of eyes) { s.blend(x, y, PALE, A); s.blend(x + ca, y + sa, [30, 24, 20], A); }
    for (const [x, y, k] of glows) s.add(x, y, pal.glow, k);
  }

  /** Its ink, in the water: a dark cloud of dithered puffs, spreading and thinning. */
  drawInk(s: Surface): void {
    for (const b of this.blobs) {
      const fade = (1 - b.life / b.max) * Math.min(1, b.life * 6), R = Math.ceil(b.r);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > b.r * b.r) continue;
        const x = Math.floor(b.x) + dx, y = Math.floor(b.y) + dy;
        const a = fade * (1 - d2 / (b.r * b.r + 1));
        if (BAYER[((y & 3) << 2) | (x & 3)] < a * 1.2) s.blend(x, y, INK, 0.5 * a);
      }
    }
  }

  /** How many things it's doing (for tests). */
  get state(): { vis: number; out: number; hide: number; ink: number; x: number; y: number } {
    return { vis: +this.vis.toFixed(2), out: +this.out.toFixed(2), hide: +this.hide.toFixed(1), ink: this.blobs.length, x: Math.round(this.hx), y: Math.round(this.hy) };
  }
}
