// birds.ts — small flocks crossing the sky in loose V's or wandering groups,
// and now and then a single bird gliding. They come in from one side and
// leave by the other. Each bird flaps for a while, then glides; it keeps
// near its place in the flock (a spring), veers away from the cursor, and
// scatters from a click, then drifts back into place. Far birds are smaller
// and hazier and fly behind the middle clouds; near ones in front.

import { rng } from '../shared/noise';
import type { RGB } from './sky';

interface Bird { x: number; y: number; vx: number; vy: number; ox: number; oy: number; ph: number; rate: number; flap: number; glide: number; spook: number }
interface Flock { birds: Bird[]; x: number; y: number; vx: number; wander: number; ph: number; near: boolean; v: boolean; done: boolean }

// wings up, level, down (each row a string, X = a pixel); small birds 3 wide, big ones 5
const BIG = [['X...X', '.X.X.', '..X..'], ['.....', 'XXXXX', '..X..'], ['..X..', '.X.X.', 'X...X']];
const SMALL = [['X.X', '.X.'], ['...', 'XXX'], ['.X.', 'X.X']];
const cells = (f: string[]) => f.flatMap((row, y) => [...row].map((c, x) => (c === 'X' ? [x, y] : null)).filter((p): p is number[] => !!p));
const BIG_C = BIG.map(cells), SMALL_C = SMALL.map(cells);
const FRAMES = [0, 1, 2, 1]; // one wingbeat

export class Birds {
  flocks: Flock[] = [];
  private W = 0; private H = 0;
  private r = rng(33);
  private nextIn = 1.5;
  calm = 1;   // 1, or slower and fewer for reduced motion

  resize(W: number, H: number): void {
    const sx = this.W ? W / this.W : 1, sy = this.H ? H / this.H : 1;
    this.W = W; this.H = H;
    for (const f of this.flocks) { f.x *= sx; f.y *= sy; for (const b of f.birds) { b.x *= sx; b.y *= sy; } }
  }

  /** A few birds already on their way when the page opens. */
  seed(): void { this.spawn(this.W * 0.3); this.spawn(this.W * 0.75); }

  private spawn(at?: number): void {
    const r = this.r, W = this.W, H = this.H;
    const dir = r() < 0.5 ? 1 : -1, near = r() < 0.5, single = r() < 0.22;
    const n = single ? 1 : 3 + Math.floor(r() * (near ? 5 : 7));
    const v = !single && r() < 0.6; // a V, or a loose group
    const x = at ?? (dir > 0 ? -20 : W + 20), y = H * (0.08 + r() * 0.6);
    const speed = (near ? 14 : 8) * (0.8 + r() * 0.4) * (single ? 0.75 : 1);
    const birds: Bird[] = [];
    for (let i = 0; i < n; i++) {
      let ox = 0, oy = 0;
      if (v && i > 0) { const k = Math.ceil(i / 2), side = i % 2 ? 1 : -1; ox = -k * (near ? 5 : 3.5); oy = side * k * (near ? 3.5 : 2.5); }
      else if (i > 0) { ox = (r() - 0.5) * 24; oy = (r() - 0.5) * 12; }
      ox *= dir;
      birds.push({ x: x + ox, y: y + oy, vx: speed * dir, vy: 0, ox, oy, ph: r() * 4, rate: 7 + r() * 3, flap: single ? 0 : 1 + r() * 2, glide: 0, spook: 0 });
    }
    this.flocks.push({ birds, x, y, vx: speed * dir, wander: r() * 6.28, ph: r() * 6.28, near, v, done: false });
  }

  update(dt: number, t: number, cursor: { x: number; y: number; on: boolean }): void {
    const W = this.W, H = this.H;
    this.nextIn -= dt;
    const most = this.calm < 1 ? 1 : 3;
    if (this.nextIn <= 0) { if (this.flocks.length < most) this.spawn(); this.nextIn = (6 + this.r() * 12) / this.calm; }
    for (const f of this.flocks) {
      // the flock's middle: across the sky with a slow wander up and down
      f.wander += dt * 0.25;
      f.x += f.vx * dt * this.calm;
      f.y += Math.sin(f.wander + f.ph) * 3 * dt;
      f.y = Math.max(H * 0.04, Math.min(H * 0.8, f.y));
      let out = true;
      for (const b of f.birds) {
        // back toward its place in the flock
        const tx = f.x + b.ox + Math.sin(t * 0.7 + b.ph) * 1.2, ty = f.y + b.oy + Math.cos(t * 0.5 + b.ph) * 1;
        let ax = (tx - b.x) * 1.2 - (b.vx - f.vx * this.calm) * 0.9;
        let ay = (ty - b.y) * 1.2 - b.vy * 0.9;
        // away from the cursor, smoothly
        if (cursor.on) {
          const dx = b.x - cursor.x, dy = b.y - cursor.y, d = Math.hypot(dx, dy);
          const R = f.near ? 26 : 18;
          if (d < R && d > 0.01) { const k = ((R - d) / R) * 160; ax += (dx / d) * k; ay += (dy / d) * k; b.spook = Math.max(b.spook, 0.5); }
        }
        b.vx += ax * dt; b.vy += ay * dt;
        b.x += b.vx * dt; b.y += b.vy * dt;
        b.spook = Math.max(0, b.spook - dt * 0.6);
        // flap for a while, glide for a while (faster flaps when startled)
        if (b.flap > 0) { b.flap -= dt; b.ph += dt * b.rate * (1 + b.spook * 1.5); if (b.flap <= 0) b.glide = 1 + this.r() * 2.5; }
        else { b.glide -= dt; if (b.spook > 0.3 || b.glide <= 0) b.flap = 0.8 + this.r() * 1.8; }
        if (b.x > -30 && b.x < W + 30) out = false;
      }
      // gone once the whole flock has left by the far side
      if (out && (f.vx > 0 ? f.x > W : f.x < 0)) f.done = true;
    }
    this.flocks = this.flocks.filter(f => !f.done);
  }

  /** Scatter the birds near a click. */
  scatter(x: number, y: number): void {
    for (const f of this.flocks) for (const b of f.birds) {
      const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy);
      if (d < 45) { const k = (1 - d / 45) * 70 * this.calm + 10; b.vx += (dx / (d || 1)) * k; b.vy += (dy / (d || 1)) * k - 8; b.spook = 1; b.flap = 1.5; }
    }
  }

  /** Draw the near or the far birds onto the frame (`zoom`: spread out from the middle while diving). */
  draw(px: Int32Array, near: boolean, col: RGB, sky: RGB, ox: number, oy: number, zoom = 1): void {
    const W = this.W, H = this.H;
    const c = near ? col : [col[0] + (sky[0] - col[0]) * 0.4, col[1] + (sky[1] - col[1]) * 0.4, col[2] + (sky[2] - col[2]) * 0.4];
    const packed = (0xff000000 | ((c[2] | 0) << 16) | ((c[1] | 0) << 8) | (c[0] | 0)) | 0;
    const z = near ? 0.8 : 0.45, s = 1 + (zoom - 1) * z;
    for (const f of this.flocks) {
      if (f.near !== near) continue;
      const shape = near ? BIG_C : SMALL_C, half = near ? 2 : 1;
      for (const b of f.birds) {
        const frame = b.flap > 0 ? FRAMES[Math.floor(b.ph) & 3] : 1;
        const x0 = Math.round(W / 2 + (b.x + ox * z - W / 2) * s) - half, y0 = Math.round(H / 2 + (b.y + oy * z - H / 2) * s) - 1;
        for (const [x, y] of shape[frame]) {
          const X = x0 + x, Y = y0 + y;
          if (X >= 0 && Y >= 0 && X < W && Y < H) px[Y * W + X] = packed;
        }
      }
    }
  }

  /** Where the birds are (for a chirp's side). */
  any(): { x: number } | null {
    const f = this.flocks.find(f => f.birds.some(b => b.x > 0 && b.x < this.W));
    return f ? f.birds[0] : null;
  }
}
