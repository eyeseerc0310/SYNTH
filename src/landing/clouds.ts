// clouds.ts — pixel cumulus in flat tones, drifting at four depths so they
// slide past each other (parallax): small far clouds and thin broken wisps
// high up, floating clouds in the middle, a big bank of cloud along the
// bottom, and the nearest clouds in front of the page.
//
// Each cloud is two or three masses at different depths: the ones behind sit
// higher and in shade, the front one is lit. A mass is a heap of round puffs
// with hard edges, domed on top and rounded underneath. A puff has a bright
// cap toward the sun, its body, and a shaded rim low down; puffs are drawn
// from the top of the heap down, so each lower puff's bright cap sits against
// the shade of the one above, which draws the scalloped rows inside the
// cloud. Puffs low in the heap or away from the sun take darker tones. The
// puffs swell and settle slowly, and one cloud is drawn afresh each frame in
// turn, so the clouds change shape as they go. Clicking makes a soft puff;
// dragging blows them along a little.

import { rng } from '../ocean/noise';
import type { RGB, SkyLook } from './sky';

export interface Layer {
  z: number; speed: number; haze: number; count: number;
  w: [number, number]; h: [number, number]; r: number;   // size, and the puffs' radius
  band: [number, number];                                // where its bases (or tops, for the bank) sit, as fractions of the height
  flat: boolean;                                         // floating (a rounded underside), or running off the screen (the bank)
  dark: number;                                          // how far into the shade its puffs start (0 lit … 1 dim)
  wisps?: number;                                        // thin streaks among them
}

/** The depths, back to front. */
export const LAYERS: Layer[] = [
  { z: 0.3, speed: 1.6, haze: 0.42, count: 5, w: [32, 60], h: [14, 24], r: 3.6, band: [0.16, 0.5], flat: true, dark: 0.1, wisps: 4 },
  { z: 0.55, speed: 3.2, haze: 0.14, count: 4, w: [60, 110], h: [30, 48], r: 6, band: [0.3, 0.64], flat: true, dark: 0 },
  { z: 0.75, speed: 4.6, haze: 0.06, count: 4, w: [120, 190], h: [60, 90], r: 8, band: [0.68, 0.78], flat: false, dark: 0.05 },
  { z: 1, speed: 7, haze: 0, count: 3, w: [130, 200], h: [44, 64], r: 10, band: [0.88, 0.94], flat: false, dark: 0 },
];
/** The layers that join up into one long bank (each new cloud tucks in beside the last). */
const BANKED = (layer: number) => !LAYERS[layer].flat;

interface Puff { x: number; y: number; r: number; ph: number; fy: number; d: number }   // fy: how low in its mass (0–1); d: how far back the mass (shade)
interface Dash { x: number; y: number; n: number; tone: number }
export interface Cloud {
  layer: number; x: number; y: number; w: number; h: number;
  puffs: Puff[]; dashes: Dash[] | null;
  sprite: Int32Array; sw: number; sh: number; ox: number; oy: number;   // the sprite, and its corner from (x, y)
}
interface Bit { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number }

const pack = (c: RGB) => (0xff000000 | ((c[2] | 0) << 16) | ((c[1] | 0) << 8) | (c[0] | 0)) | 0;
const mixC = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export class Clouds {
  clouds: Cloud[] = [];
  bits: Bit[] = [];
  /** Extra wind from dragging (pixels a second at the nearest depth); it dies away. */
  gust = 0;
  private W = 0; private H = 0;
  private r = rng(21);
  private turn = 0;
  private t = 0;
  private tones: Int32Array[] = [];   // per layer: lit, body, shade, underside (hazed toward the sky)
  private bitCol = 0;
  private lx = 1;                     // which side the light comes from (toward the sun)

  resize(W: number, H: number): void {
    const first = !this.W;
    this.W = W; this.H = H;
    // a new shape of screen: lay the clouds out afresh (their heights depend on it)
    if (!first) this.clouds = [];
    LAYERS.forEach((L, li) => {
      const n = L.count + (L.wisps ?? 0);
      let x = -20 - this.r() * 30;
      for (let i = 0; i < n; i++) {
        const c = this.make(li, 0, i >= L.count);
        if (BANKED(li)) { c.x = x; x += c.w * (0.55 + this.r() * 0.2); }
        else c.x = this.r() * (W + 60) - 30;
        this.clouds.push(c);
      }
    });
  }

  /** The colours for this look (the light from the sun's side). Call when the sky changes. */
  setLook(lk: SkyLook, sunX: number): void {
    const lx = sunX < 0.5 ? -1 : 1;
    if (lx !== this.lx) { this.lx = lx; for (const c of this.clouds) c.sw = 0; }
    this.tones = LAYERS.map(L => Int32Array.from(lk.cloud.map(c => pack(mixC(c, lk.mid, L.haze)))));
    this.bitCol = pack(lk.cloud[0]);
  }

  private make(layer: number, x: number, wisp = false): Cloud {
    const L = LAYERS[layer], r = this.r, H = this.H;
    const c: Cloud = { layer, x, y: 0, w: 0, h: 0, puffs: [], dashes: null, sprite: new Int32Array(0), sw: 0, sh: 0, ox: 0, oy: 0 };
    if (wisp) {
      // a thin streak: a few broken lines, the top one brightest
      c.w = 30 + r() * 50; c.h = 3; c.y = H * (0.04 + r() * 0.3);
      c.dashes = [];
      for (let row = 0; row < 3; row++) {
        let px = row * (2 + r() * 6);
        const end = c.w * (1 - row * 0.2);
        while (px < end) {
          const n = 2 + Math.floor(r() * (row ? 8 : 16));
          c.dashes.push({ x: px, y: row, n, tone: row === 0 ? 0 : 1 });
          px += n + 1 + Math.floor(r() * 5);
        }
      }
      return c;
    }
    // on a narrow screen the clouds are narrower (the puffs keep their size)
    const ws = Math.min(1, this.W / 200);
    const w = (L.w[0] + r() * (L.w[1] - L.w[0])) * ws, h = L.h[0] + r() * (L.h[1] - L.h[0]);
    c.w = w; c.h = h;
    c.y = H * (L.band[0] + r() * (L.band[1] - L.band[0]));
    if (L.flat) c.y -= h; // the band says where its base sits
    const R = L.r;
    // the masses, back to front: those behind sit higher, narrower and in shade
    const n = 1 + (r() < 0.85 ? 1 : 0) + (layer > 0 && r() < 0.5 ? 1 : 0);
    for (let m = 0; m < n; m++) {
      const front = m === n - 1;
      // the front mass spans the middle; those behind lean to one end or the
      // other and rise above it, their undersides hidden behind it
      const mw = front ? w * (0.75 + r() * 0.25) : w * (0.5 + r() * 0.25);
      const mx = front ? (w - mw) * (0.35 + r() * 0.3) : (w - mw) * (m % 2 ? 0.6 + r() * 0.4 : r() * 0.4);
      const mh = h * (front ? 0.55 + r() * 0.2 : 0.75 + r() * 0.25);
      const mb = h - (n - 1 - m) * h * (0.1 + r() * 0.08);     // where its underside is lowest
      const d = (n - 1 - m) * 0.9;
      this.mass(c, mx, mw, mb, mh, d, R);
    }
    return c;
  }

  /**
   * One mass of a cloud: puffs filling a dome with a tower or two on top and
   * a rounded underside (lowest in the middle, rising to the ends), sorted
   * top first so each lower puff overlaps the one above. The bank's masses
   * run off the bottom of the screen instead.
   */
  private mass(c: Cloud, x0: number, w: number, base: number, h: number, d: number, R: number): void {
    const r = this.r, float = LAYERS[c.layer].flat;
    const towers = Array.from({ length: 1 + Math.floor(r() * 2) }, () => ({ u: 0.2 + r() * 0.6, s: 0.1 + r() * 0.12, a: 0.25 + r() * 0.35 }));
    const top = (u: number) => {
      let k = 0.5 * Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.7);
      for (const T of towers) k += T.a * Math.exp(-(((u - T.u) / T.s) ** 2));
      return base - h * Math.min(1, k);
    };
    const ph = r() * 6.28;
    const bot = (u: number) => float
      ? base - h * 0.3 * (1 - Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.6)) + Math.sin(u * 9 + ph) * R * 0.25
      : base + R * 2;
    const puffs: Puff[] = [];
    for (let y = base - h; y < base + R * 2; y += R * 1.05) {
      for (let x = R * 0.3 + r() * R * 0.5; x < w - R * 0.3; x += R * (1.05 + r() * 0.45)) {
        const u = x / w, ty = top(u), by = bot(u);
        if (by - ty < R * 0.8) continue;
        const pr = R * (0.75 + r() * 0.5) * (y < ty + R ? 1 : 1.12);
        const py = Math.max(y, ty + pr * 0.85) + (r() - 0.5) * R * 0.35;
        if (py > by - pr * 0.55) continue;
        puffs.push({ x: x0 + x + (r() - 0.5) * R * 0.4, y: py, r: pr, ph: r() * 6.28, fy: Math.max(0, (py - ty) / Math.max(R, by - ty)), d });
      }
    }
    if (float) for (let x = R * 0.8; x < w - R * 0.8; x += R * (1.1 + r() * 0.4)) {
      const u = x / w, ty = top(u), by = bot(u);
      if (by - ty < R * 1.6) continue;
      const pr = R * (0.7 + r() * 0.35);
      puffs.push({ x: x0 + x, y: by - pr * 0.6, r: pr, ph: r() * 6.28, fy: 1, d });
    }
    puffs.sort((a, b) => a.y - b.y);
    c.puffs.push(...puffs);
  }

  /** Draw a cloud's sprite afresh: flat tones, hard edges. */
  private paint(c: Cloud): void {
    const L = LAYERS[c.layer], T = this.tones[c.layer] ?? new Int32Array(4), t = this.t;
    if (c.dashes) {
      const sw = Math.ceil(c.w) + 1, sh = 3;
      if (c.sw !== sw) { c.sprite = new Int32Array(sw * sh); c.sw = sw; c.sh = sh; c.ox = 0; c.oy = 0; }
      c.sprite.fill(0);
      for (const d of c.dashes) for (let i = 0; i < d.n; i++) { const x = Math.round(d.x) + i; if (x < sw) c.sprite[d.y * sw + x] = T[d.tone]; }
      return;
    }
    // how far the puffs reach (they swell a little), and the sprite to hold them
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of c.puffs) { const R = p.r * 1.08 + 1; x0 = Math.min(x0, p.x - R); y0 = Math.min(y0, p.y - R); x1 = Math.max(x1, p.x + R); y1 = Math.max(y1, p.y + R); }
    x0 = Math.floor(x0); y0 = Math.floor(y0);
    const sw = Math.ceil(x1) - x0 + 1, sh = Math.ceil(y1) - y0 + 1;
    if (c.sw !== sw || c.sh !== sh) { c.sprite = new Int32Array(sw * sh); c.sw = sw; c.sh = sh; }
    c.ox = x0; c.oy = y0;
    const S = c.sprite;
    S.fill(0);
    const lx = this.lx;
    for (const p of c.puffs) {
      const R = p.r * (1 + 0.07 * Math.sin(t * 0.18 + p.ph));
      const cx = p.x - x0 + Math.sin(t * 0.07 + p.ph) * 0.6, cy = p.y - y0;
      // its shade: low in the heap and away from the sun is darker
      // (and a mass further back is in shade)
      const side = (p.x / c.w - 0.5) * lx;
      const s = Math.max(0, Math.min(2, Math.floor(L.dark * 1.6 + p.fy * 1.3 - side * 0.8 + 0.1 + p.d)));
      const cap = T[s], body = T[Math.min(3, s + 1)], rim = T[Math.min(3, s + (s ? 2 : 1))];
      // two tones, mostly (a darker rim only low in the heap): the body sits a
      // little up and sunward, the cap more so
      const bx = cx + lx * R * 0.1, by = cy - R * 0.2, bR = R * 0.84;
      const kx = cx + lx * R * 0.28, ky = cy - R * 0.42, kR = R * 0.62;
      const ya = Math.max(0, Math.floor(cy - R)), yb = Math.min(sh - 1, Math.ceil(cy + R));
      const xa = Math.max(0, Math.floor(cx - R)), xb = Math.min(sw - 1, Math.ceil(cx + R));
      for (let y = ya; y <= yb; y++) {
        const dy = y + 0.5 - cy, row = y * sw;
        for (let x = xa; x <= xb; x++) {
          const dx = x + 0.5 - cx;
          if (dx * dx + dy * dy > R * R) continue;
          const ex = x + 0.5 - kx, ey = y + 0.5 - ky;
          if (ex * ex + ey * ey < kR * kR) { S[row + x] = cap; continue; }
          const fx = x + 0.5 - bx, gy = y + 0.5 - by;
          S[row + x] = fx * fx + gy * gy < bR * bR ? body : rim;
        }
      }
    }
  }

  /** Move with the wind (layer speeds), wrap round, reshape one cloud. */
  update(dt: number, t: number, calm: number): void {
    const W = this.W;
    this.t = t;
    this.gust *= Math.exp(-dt / 1.6);
    for (const c of this.clouds) {
      const L = LAYERS[c.layer];
      c.x += (L.speed * calm * (c.dashes ? 1.3 : 1) + this.gust * L.z) * dt;
      const left = c.x + (c.sw ? c.ox : 0), right = left + (c.sw || c.w);
      if (left > W + 30) this.respawn(c, -1);
      else if (right < -80) this.respawn(c, 1);
      if (!c.sw) this.paint(c);
    }
    if (this.clouds.length) this.paint(this.clouds[this.turn++ % this.clouds.length]);
    for (const p of this.bits) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96; p.r += dt * 2.5; }
    this.bits = this.bits.filter(p => p.life < p.max);
  }

  /** A cloud that has left by one side comes back in by the other as a new one. */
  private respawn(c: Cloud, side: -1 | 1): void {
    const n = this.make(c.layer, 0, !!c.dashes);
    if (BANKED(c.layer)) {
      // tuck in beside the cloud at that end of the bank, so the bank has no gaps
      const kin = this.clouds.filter(o => o !== c && o.layer === c.layer);
      if (side < 0) n.x = Math.min(this.W, ...kin.map(o => o.x)) - n.w * (0.55 + this.r() * 0.2);
      else n.x = Math.max(0, ...kin.map(o => o.x + o.w)) - n.w * (0.25 + this.r() * 0.2);
    } else n.x = side < 0 ? -n.w - 20 - this.r() * 40 : this.W + 20 + this.r() * 40;
    Object.assign(c, n);
  }

  /** A soft puff of cloud where you clicked. */
  puff(x: number, y: number): void {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28 + this.r() * 0.6, s = 6 + this.r() * 8;
      this.bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7, r: 1.8 + this.r() * 1.5, life: 0, max: 1.2 + this.r() * 0.8 });
    }
  }

  /** Draw one depth's clouds onto the frame (offset for parallax). */
  draw(px: Int32Array, layer: number, ox: number, oy: number): void {
    const W = this.W, H = this.H, z = LAYERS[layer].z;
    for (const c of this.clouds) {
      if (c.layer !== layer || !c.sw) continue;
      const x0 = Math.round(c.x + c.ox + ox * z), y0 = Math.round(c.y + c.oy + oy * z);
      const xa = Math.max(0, -x0), xb = Math.min(c.sw, W - x0);
      if (xa >= xb) continue;
      for (let y = Math.max(0, -y0), ye = Math.min(c.sh, H - y0); y < ye; y++) {
        const row = (y0 + y) * W + x0, srow = y * c.sw;
        for (let x = xa; x < xb; x++) { const col = c.sprite[srow + x]; if (col !== 0) px[row + x] = col; }
      }
    }
  }

  /** The click puffs: small round bits that shrink away. */
  drawPuffs(px: Int32Array): void {
    const W = this.W, H = this.H, col = this.bitCol;
    for (const p of this.bits) {
      const R = p.r * (1 - p.life / p.max);
      if (R < 0.6) continue;
      for (let y = Math.floor(p.y - R); y <= p.y + R; y++) {
        if (y < 0 || y >= H) continue;
        for (let x = Math.floor(p.x - R); x <= p.x + R; x++) {
          if (x < 0 || x >= W) continue;
          if ((x + 0.5 - p.x) ** 2 + (y + 0.5 - p.y) ** 2 < R * R) px[y * W + x] = col;
        }
      }
    }
  }
}
