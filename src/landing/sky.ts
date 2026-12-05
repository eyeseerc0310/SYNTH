// sky.ts — the sky behind everything: its colours through the day (following
// the visitor's clock), the sun (or moon) and its glow, faint rays of light,
// and stars at night. The colours come in a few keyframes and glide between
// them; everything is ordered-dithered to a few levels per channel so it
// reads as pixel art, like SHALLOWS.

import { BAYER, hash } from '../ocean/noise';

export type RGB = [number, number, number];

/** One time of day: the sky top to horizon, the sun, the clouds' four tones, the birds, the stars. */
export interface SkyLook {
  top: RGB; mid: RGB; low: RGB;
  sun: RGB; glow: number;          // the sun's colour and how far its glow spreads (0–1)
  cloud: [RGB, RGB, RGB, RGB];     // lit, body, shade, underside
  bird: RGB;
  stars: number;                   // 0–1
  rays: number;                    // 0–1
}

const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const look = (top: string, mid: string, low: string, sun: string, glow: number, cloud: string[], bird: string, stars: number, rays: number): SkyLook =>
  ({ top: hex(top), mid: hex(mid), low: hex(low), sun: hex(sun), glow, cloud: cloud.map(hex) as SkyLook['cloud'], bird: hex(bird), stars, rays });

const NIGHT = look('#0b1430', '#15244a', '#2a3a66', '#e8ecf4', 0.25, ['#5a6688', '#414c6e', '#2f3858', '#232a46'], '#0a0f20', 1, 0);
/** The day's keyframes, by hour. */
const KEYS: [number, SkyLook][] = [
  [0, NIGHT],
  [4.5, NIGHT],
  [6, look('#34477e', '#8a7cae', '#f1a98a', '#ffd6a6', 0.6, ['#ffdcc8', '#dcaab2', '#9e82a0', '#6c6488'], '#2a2238', 0.15, 0.4)],
  [8, look('#5b9cd4', '#90c3e6', '#dcedf0', '#fff6d8', 0.5, ['#ffffff', '#e8eef4', '#bfcde0', '#98abc4'], '#26304a', 0, 0.55)],
  [13, look('#4c91d2', '#86bfea', '#cbe7f2', '#fffbe8', 0.42, ['#ffffff', '#eef3f8', '#c6d4e2', '#a0b3ca'], '#243048', 0, 0.45)],
  [16.5, look('#5590cc', '#9cc2e0', '#e8e4cc', '#fff4c4', 0.55, ['#fffaf0', '#f0e8de', '#c8c4cc', '#9ea4ba'], '#262c40', 0, 0.6)],
  [18.2, look('#5a86c2', '#e2ae7c', '#ffd08a', '#fff0b4', 0.85, ['#fff0c8', '#f2c48e', '#c98f78', '#8c6c7a'], '#2c2030', 0, 0.85)],
  [19.6, look('#2a3a76', '#8a5a8a', '#f08e68', '#ffb070', 0.55, ['#f8b294', '#ba7890', '#70547e', '#4a3c66'], '#1a1428', 0.3, 0.3)],
  [21, NIGHT],
  [24, NIGHT],
];

const mixC = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const smooth = (k: number) => k * k * (3 - 2 * k);

/** The sky's look at an hour of the day (0–24, fractional). */
export function lookAt(hour: number): SkyLook {
  hour = ((hour % 24) + 24) % 24;
  let i = 0;
  while (KEYS[i + 1][0] <= hour && i < KEYS.length - 2) i++;
  const [h0, a] = KEYS[i], [h1, b] = KEYS[i + 1];
  const k = smooth(h1 > h0 ? (hour - h0) / (h1 - h0) : 0);
  return {
    top: mixC(a.top, b.top, k), mid: mixC(a.mid, b.mid, k), low: mixC(a.low, b.low, k), sun: mixC(a.sun, b.sun, k),
    glow: a.glow + (b.glow - a.glow) * k,
    cloud: a.cloud.map((c, n) => mixC(c, b.cloud[n], k)) as SkyLook['cloud'],
    bird: mixC(a.bird, b.bird, k), stars: a.stars + (b.stars - a.stars) * k, rays: a.rays + (b.rays - a.rays) * k,
  };
}

/** Where the sun is at an hour, as fractions of the screen (it rises on the left, sets on the right); the moon at night. */
export function sunAt(hour: number): { x: number; y: number; up: number; moon: boolean } {
  const p = (hour - 6) / 14; // 6:00 … 20:00
  if (p >= -0.05 && p <= 1.05) {
    const q = Math.min(1, Math.max(0, p));
    return { x: 0.1 + 0.8 * q, y: 0.78 - 0.62 * Math.sin(Math.PI * q), up: Math.sin(Math.PI * q), moon: false };
  }
  // the moon: high on the right in the evening, crossing to the left by dawn
  const n = (((hour - 20) % 24) + 24) % 24 / 10; // 20:00 … 6:00
  return { x: 0.85 - 0.7 * n, y: 0.5 - 0.32 * Math.sin(Math.PI * Math.min(1, n)), up: 0, moon: true };
}

/** Quantise a channel to 18 levels with an ordered dither (the pixel-art gradient). */
const STEP = 255 / 17;
const q = (v: number, b: number) => { const s = Math.floor(v / STEP + b) * STEP; return s < 0 ? 0 : s > 255 ? 255 : s | 0; };
const pack = (r: number, g: number, b: number) => (0xff000000 | (b << 16) | (g << 8) | r) | 0;

/**
 * The background: built a band of rows at a time (so no frame does all of
 * it), then swapped in whole. Rays turn very slowly, so a new background
 * every few frames looks continuous.
 */
export class Sky {
  W = 0; H = 0;
  bg = new Int32Array(0);
  private next = new Int32Array(0);
  private row = 0;
  private lk!: SkyLook;
  private sun = { x: 0, y: 0, up: 0, moon: false };
  private t = 0;
  private stars: { x: number; y: number; ph: number; b: number }[] = [];

  resize(W: number, H: number, lk: SkyLook, sun: Sky['sun']): void {
    this.W = W; this.H = H;
    this.bg = new Int32Array(W * H);
    this.next = new Int32Array(W * H);
    this.stars = Array.from({ length: Math.round((W * H) / 300) }, (_, i) => ({ x: Math.floor(hash(i, 1, 7) * W), y: Math.floor(hash(i, 2, 7) * H * 0.8), ph: hash(i, 3, 7) * 6.28, b: hash(i, 4, 7) }));
    this.lk = lk; this.sun = sun; this.row = 0;
    this.build(0, H);
    this.bg.set(this.next);
  }

  /** Each frame: build the next band of the background (all of it every `frames` frames). */
  step(t: number, lk: SkyLook, sun: Sky['sun'], frames = 8): void {
    if (this.row === 0) { this.lk = lk; this.sun = sun; this.t = t; }
    const n = Math.ceil(this.H / frames);
    this.build(this.row, Math.min(this.H, this.row + n));
    this.row += n;
    if (this.row >= this.H) { this.row = 0; const s = this.bg; this.bg = this.next; this.next = s; }
  }

  private build(y0: number, y1: number): void {
    const { W, H, lk, sun, next } = this;
    const sx = sun.x * W, sy = sun.y * H, R = Math.max(W, H);
    const glowR = (0.18 + 0.45 * lk.glow) * R, rays = lk.rays * (sun.moon ? 0 : 0.5 + 0.5 * sun.up), rot = this.t * 0.01;
    const discR = sun.moon ? 3.2 : 5.2;
    for (let y = y0; y < y1; y++) {
      const v = y / (H - 1);
      // top → middle → low over the height (the low colour near the horizon)
      const base = v < 0.55 ? mixC(lk.top, lk.mid, smooth(v / 0.55)) : mixC(lk.mid, lk.low, smooth((v - 0.55) / 0.45));
      for (let x = 0; x < W; x++) {
        const dx = x - sx, dy = y - sy, d = Math.sqrt(dx * dx + dy * dy);
        let r = base[0], g = base[1], b = base[2];
        // the glow round the sun, and faint rays fanning out from it
        let k = Math.exp(-(d * d) / (glowR * glowR)) * (sun.moon ? 0.25 : 0.55 * lk.glow + 0.15);
        if (rays > 0 && d > discR) {
          const a = Math.atan2(dy, dx);
          const band = Math.max(0, Math.sin(a * 9 + rot) * Math.sin(a * 4 - rot * 1.3 + 1));
          k += band * band * rays * 0.16 * Math.exp(-d / (0.55 * R));
        }
        // the disc itself
        if (d < discR) k = 1;
        else if (d < discR + 1.2) k = Math.max(k, 0.75);
        if (k > 0) { r += (lk.sun[0] - r) * k; g += (lk.sun[1] - g) * k; b += (lk.sun[2] - b) * k; }
        const bay = BAYER[((y & 3) << 2) | (x & 3)];
        next[y * W + x] = pack(q(r, bay), q(g, bay), q(b, bay));
      }
    }
  }

  /** Stars (at night), twinkling, onto the frame (before the clouds). */
  drawStars(px: Int32Array, t: number): void {
    const a = this.lk.stars;
    if (a < 0.02) return;
    const W = this.W;
    for (const s of this.stars) {
      const tw = 0.55 + 0.45 * Math.sin(t * (1.3 + s.b * 2) + s.ph);
      const k = a * tw * (0.4 + 0.6 * s.b);
      if (k < 0.25) continue;
      const c = 150 + 105 * Math.min(1, k);
      px[s.y * W + s.x] = pack(c, c, Math.min(255, c + 10));
    }
  }

  get look(): SkyLook { return this.lk; }
  get sunNow(): Sky['sun'] { return this.sun; }
}
