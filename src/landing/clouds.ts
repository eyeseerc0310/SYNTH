// clouds.ts — clouds at three depths (far, middle, near), drifting with the
// wind at speeds by depth, so they slide past each other (parallax). Each
// cloud is a small sprite: a few soft blobs with noise on top, a flatter
// bottom, dithered edges, lit from the sun's side in four tones with a
// shaded underside. The noise drifts, and one cloud is drawn afresh each
// frame in turn, so every cloud slowly changes shape. Clicking makes a
// soft puff; dragging blows them along a little.

import { BAYER, rng, vnoise } from '../ocean/noise';
import type { RGB, SkyLook } from './sky';

export interface Layer { z: number; speed: number; haze: number; w: [number, number]; h: [number, number]; count: number; band: [number, number] }

/** The depths: far clouds are small, slow and hazy; near ones big and quicker. */
export const LAYERS: Layer[] = [
  { z: 0.3, speed: 1.6, haze: 0.45, w: [22, 52], h: [8, 15], count: 11, band: [0.02, 0.8] },
  { z: 0.6, speed: 3.6, haze: 0.18, w: [40, 84], h: [14, 26], count: 7, band: [0.04, 0.88] },
  { z: 1, speed: 7, haze: 0, w: [80, 130], h: [24, 40], count: 3, band: [0, 1] },
];

interface Blob { x: number; y: number; rx: number; ry: number; ph: number }
export interface Cloud {
  layer: number; x: number; y: number; w: number; h: number;
  blobs: Blob[]; seed: number; drift: number;
  sprite: Int32Array; sw: number; sh: number;
}
interface Puff { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number }

const pack = (c: RGB) => (0xff000000 | ((c[2] | 0) << 16) | ((c[1] | 0) << 8) | (c[0] | 0)) | 0;
const mixC = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export class Clouds {
  clouds: Cloud[] = [];
  puffs: Puff[] = [];
  /** Extra wind from dragging (pixels a second at the nearest depth); it dies away. */
  gust = 0;
  private W = 0; private H = 0;
  private r = rng(21);
  private turn = 0;
  private tones: Int32Array[] = [];   // per layer: lit, body, shade, underside (hazed toward the sky)
  private puffCol = 0;
  private lx = 0.8;                   // which side the light comes from (toward the sun)

  resize(W: number, H: number): void {
    const sx = this.W ? W / this.W : 1, sy = this.H ? H / this.H : 1;
    this.W = W; this.H = H;
    if (!this.clouds.length) {
      LAYERS.forEach((L, li) => { for (let i = 0; i < L.count; i++) this.clouds.push(this.make(li, this.r() * (W + 60) - 30)); });
    } else for (const c of this.clouds) { c.x *= sx; c.y *= sy; }
  }

  /** The colours for this look (the light from the sun's side). Call when the sky changes. */
  setLook(lk: SkyLook, sunX: number): void {
    this.lx = sunX < 0.5 ? -0.8 : 0.8;
    this.tones = LAYERS.map(L => Int32Array.from(lk.cloud.map(c => pack(mixC(c, lk.mid, L.haze)))));
    this.puffCol = pack(lk.cloud[0]);
  }

  private make(layer: number, x: number): Cloud {
    const L = LAYERS[layer], r = this.r;
    const w = L.w[0] + r() * (L.w[1] - L.w[0]), h = L.h[0] + r() * (L.h[1] - L.h[0]);
    // the near clouds keep to the top and bottom of the screen, mostly; the
    // odd one drifts a little way over the middle
    let v = L.band[0] + r() * (L.band[1] - L.band[0]);
    if (layer === 2) v = r() < 0.5 ? 0.02 + r() * 0.16 : 0.84 + r() * 0.14;
    // cumulus: a row of round puffs along a flat base, bigger and higher in
    // the middle, and a few smaller ones heaped on top
    const n = 4 + Math.floor(r() * 4), blobs: Blob[] = [];
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, mid = Math.sin(u * Math.PI);
      const ry = h * (0.28 + 0.3 * mid) * (0.85 + r() * 0.3);
      const rx = Math.max(w * 0.8 / n, Math.min(w * 0.3, ry * (1.15 + r() * 0.35))); // neighbours overlap: one cloud, not a row of beads
      blobs.push({ x: w * (0.1 + 0.8 * u) + (r() - 0.5) * 3, y: h * 0.86 - ry * 0.75, rx, ry, ph: r() * 6.28 });
    }
    for (let i = 0, m = 1 + Math.floor(r() * 3); i < m; i++) {
      const ry = h * (0.2 + r() * 0.16);
      blobs.push({ x: w * (0.3 + r() * 0.4), y: h * (0.32 + r() * 0.12), rx: ry * (1.1 + r() * 0.3), ry, ph: r() * 6.28 });
    }
    const c: Cloud = { layer, x, y: v * this.H, w, h, blobs, seed: Math.floor(r() * 1e5), drift: r() * 100, sprite: new Int32Array(0), sw: 0, sh: 0 };
    return c;
  }

  /** How thick the cloud is at (x, y) on its sprite: soft blobs, noise, a flatter bottom. */
  private density(c: Cloud, x: number, y: number, t: number): number {
    let d = 0;
    for (const b of c.blobs) {
      const bx = b.x + Math.sin(t * 0.05 + b.ph) * 1.5, by = b.y + Math.cos(t * 0.04 + b.ph) * 0.6;
      const q = ((x - bx) / b.rx) ** 2 + ((y - by) / b.ry) ** 2;
      if (q < 1) d += (1 - q) * (1 - q);
    }
    if (d <= 0) return 0;
    const n = vnoise(x * 0.16 + c.drift, y * 0.26, c.seed) * 0.6 + vnoise(x * 0.4 + c.drift * 1.7, y * 0.6, c.seed + 3) * 0.4;
    d += (n - 0.5) * 0.55;
    const floor = c.h * 0.86; // cumulus: flat underneath
    if (y > floor) d *= Math.max(0, 1 - (y - floor) / 2.2);
    return d;
  }

  /** Draw a cloud's sprite afresh: dithered edge, four tones from the light. */
  private paint(c: Cloud, t: number): void {
    const sw = Math.ceil(c.w) + 2, sh = Math.ceil(c.h) + 2;
    if (c.sw !== sw || c.sh !== sh) { c.sprite = new Int32Array(sw * sh); c.sw = sw; c.sh = sh; }
    const T = this.tones[c.layer] ?? new Int32Array(4);
    const D = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) D[y * sw + x] = this.density(c, x - 1, y - 1, t);
    // which pixels are cloud (a dithered edge), and each column's top and bottom
    const on = new Uint8Array(sw * sh), top = new Int16Array(sw).fill(-1), bot = new Int16Array(sw);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      if (D[y * sw + x] >= 0.32 + (BAYER[((y & 3) << 2) | (x & 3)] - 0.5) * 0.2) { on[y * sw + x] = 1; if (top[x] < 0) top[x] = y; bot[x] = y; }
    }
    // shaded down each column like a round puff: a bright lit top, the body,
    // then the shaded underside; brighter on the sun's side, and where the
    // puff's edge faces the light
    const lx = this.lx > 0 ? 1 : -1;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x;
        if (!on[i]) { c.sprite[i] = 0; continue; }
        const bay = BAYER[((y & 3) << 2) | (x & 3)];
        const span = Math.max(3, bot[x] - top[x] + 1), fy = (y - top[x]) / span;
        const side = ((x / sw) - 0.5) * lx;                                // −0.5 away from the sun … 0.5 toward it
        const rim = (x + lx >= 0 && x + lx < sw && !on[i + lx]) ? 0.25 : 0; // an edge facing the sun
        let L = 1.05 - fy * 1.25 + side * 0.45 + rim;
        if (y >= bot[x] - 1 && fy > 0.5) L -= 0.3;                         // the underside
        const k = Math.max(0, Math.min(3, Math.floor((1 - L) * 3 + bay * 0.85)));
        c.sprite[i] = T[k];
      }
    }
  }

  /** Move with the wind (layer speeds), wrap round, reshape one cloud. */
  update(dt: number, t: number, calm: number): void {
    const W = this.W;
    this.gust *= Math.exp(-dt / 1.6);
    for (const c of this.clouds) {
      const L = LAYERS[c.layer];
      c.x += (L.speed * calm + this.gust * L.z) * dt;
      c.drift += dt * 0.12 * calm;
      if (c.x > W + 40) Object.assign(c, this.make(c.layer, -c.w - 30 - this.r() * 30), { sw: 0 });
      else if (c.x < -c.w - 80) Object.assign(c, this.make(c.layer, W + 20 + this.r() * 30), { sw: 0 });
      if (!c.sw) this.paint(c, t);
    }
    if (this.clouds.length) this.paint(this.clouds[this.turn++ % this.clouds.length], t);
    for (const p of this.puffs) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96; p.r += dt * 3; }
    this.puffs = this.puffs.filter(p => p.life < p.max);
  }

  /** A soft puff of cloud where you clicked. */
  puff(x: number, y: number): void {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28 + this.r() * 0.6, s = 6 + this.r() * 8;
      this.puffs.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7, r: 1.5 + this.r() * 1.5, life: 0, max: 1.3 + this.r() * 0.8 });
    }
  }

  /** Draw one depth's clouds onto the frame (offset for parallax). */
  draw(px: Int32Array, layer: number, ox: number, oy: number): void {
    const W = this.W, H = this.H;
    for (const c of this.clouds) {
      if (c.layer !== layer || !c.sw) continue;
      const x0 = Math.round(c.x + ox * LAYERS[layer].z) - 1, y0 = Math.round(c.y + oy * LAYERS[layer].z) - 1;
      for (let y = 0; y < c.sh; y++) {
        const py = y0 + y;
        if (py < 0 || py >= H) continue;
        const row = py * W, srow = y * c.sw;
        for (let x = 0; x < c.sw; x++) {
          const col = c.sprite[srow + x];
          if (col === 0) continue;
          const pxx = x0 + x;
          if (pxx >= 0 && pxx < W) px[row + pxx] = col;
        }
      }
    }
  }

  /** The puffs (over the far and middle clouds). */
  drawPuffs(px: Int32Array): void {
    const W = this.W, H = this.H, col = this.puffCol;
    for (const p of this.puffs) {
      const fade = 1 - p.life / p.max, R = p.r, a = fade * fade;
      for (let y = Math.floor(p.y - R); y <= p.y + R; y++) {
        if (y < 0 || y >= H) continue;
        for (let x = Math.floor(p.x - R); x <= p.x + R; x++) {
          if (x < 0 || x >= W) continue;
          const q = ((x - p.x) ** 2 + (y - p.y) ** 2) / (R * R);
          if (q < 1 && (1 - q) * a * 1.6 > BAYER[((y & 3) << 2) | (x & 3)]) px[y * W + x] = col;
        }
      }
    }
  }
}
