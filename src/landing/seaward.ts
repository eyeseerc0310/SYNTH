// seaward.ts — the dive into SHALLOWS: out of the cloud we break through a
// last layer of puffs, gulls wheeling below them, and see the reef we're
// falling to as one patch of a wide sea. As we fall (c goes 0 → 1) the puffs
// rush out past the edges and the gulls slide past underneath, their shadows
// on the water; SHALLOWS itself zooms in at the middle and the sea round it
// (in its own colours: shallow and sandy near it, deepening further out, with
// waves glinting) grows with it until the reef fills the screen. Rising back,
// it runs the other way.
//
// Like the canopy (canopy.ts), it draws into the front canvas, over the place.

import { BAYER, hash, rng, vnoise } from '../shared/noise';
import { mix, type RGB } from '../shared/colour';
import type { Palette } from '../ocean/palettes';

interface Puff { x: number; y: number; z: number; r: number; blobs: [number, number, number][] }
interface Gull { x: number; y: number; z: number; vx: number; vy: number; ph: number; s: number }

/** The reef's smallest, as a share of the screen (where the dive starts). */
const MIN_OPEN = 0.3;

const pack = (c: RGB, a = 255) => ((a << 24) | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) | 0;

export class Seaward {
  private puffs: Puff[] = [];
  private gulls: Gull[] = [];
  private W = 0;
  private H = 0;
  /** How deep the sea is round the reef (0–255), worked out once, in the reef's own pixels. */
  private depth = new Uint8Array(0);
  private FW = 0;
  private FH = 0;

  /** Lay it out for a screen of W × H art pixels. */
  resize(W: number, H: number): void {
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    const r = rng(53), F = this.focal();
    // the last puffs of cloud: spread so that, from the start, they cover about half the view
    const puffs: Puff[] = [];
    const n = Math.round(Math.min(44, (W * H) / 900));
    for (let i = 0; i < n; i++) {
      const z = 0.45 + Math.pow(r(), 0.9) * 0.85, d0 = z + 0.15;
      const blobs: [number, number, number][] = [];
      for (let j = 0, m = 4 + Math.floor(r() * 4); j < m; j++) blobs.push([(r() - 0.5) * 1.6, (r() - 0.5) * 0.7, 0.45 + r() * 0.55]);
      puffs.push({ x: (r() * 2 - 1) * ((W * 0.62) / F) * d0, y: (r() * 2 - 1) * ((H * 0.62) / F) * d0, z, r: 0.12 + r() * 0.12, blobs });
    }
    puffs.sort((p, q) => q.z - p.z);   // far first
    this.puffs = puffs;
    // gulls between the clouds and the sea, each on its own heading
    this.gulls = [];
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2, sp = 0.04 + r() * 0.05, z = 0.9 + r() * 0.55, d0 = z + 0.15;
      this.gulls.push({ x: (r() * 2 - 1) * ((W * 0.5) / F) * d0, y: (r() * 2 - 1) * ((H * 0.5) / F) * d0, z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7, ph: r() * 6.28, s: 0.16 + r() * 0.07 });
    }
    // the sea round the reef: shallow near it, deepening outward, in soft patches
    const FW = (this.FW = Math.ceil(W / MIN_OPEN) + 4), FH = (this.FH = Math.ceil(H / MIN_OPEN) + 4);
    const depth = (this.depth = new Uint8Array(FW * FH));
    for (let j = 0; j < FH; j++) {
      const v = (j - FH / 2) / (H / 2);
      for (let i = 0; i < FW; i++) {
        const u = (i - FW / 2) / (W / 2);
        const out = Math.max(0, Math.max(Math.abs(u), Math.abs(v)) * 0.75 + Math.hypot(u, v) * 0.25 - 0.9);
        const nz = vnoise(i / 22, j / 22, 61) * 0.65 + vnoise(i / 7 + 5, j / 7, 62) * 0.35;
        depth[j * FW + i] = Math.round(255 * Math.min(1, Math.max(0, 0.18 + out * 0.42 + (nz - 0.5) * 0.55)));
      }
    }
  }
  private focal(): number { return Math.min(this.W, this.H) * 0.42; }

  /**
   * Draw it: `c` 0 (above the last clouds) … 1 (down on the reef); `open`
   * how much of the screen the reef fills (outside it: the wider sea); `t`
   * time; `cloud` the sky's cloud colours (lit, body, shade, underside).
   */
  draw(px: Int32Array, c: number, open: number, t: number, pal: Palette, cloud: readonly RGB[]): void {
    const { W, H } = this, F = this.focal();
    const ramp = pal.ramp.map(q => pack(q));
    const foam = pack(pal.foam), glint = pack(pal.glint);
    const inv = 1 / Math.max(MIN_OPEN, open);
    // the sea outside the reef, growing with it, softening into it at its edge
    if (open < 0.995) {
      const hw = Math.max(1, (open * W) / 2), hh = Math.max(1, (open * H) / 2), band = 0.45 * (1 - open), round = 1 - open;
      const { depth, FW, FH } = this;
      for (let y = 0; y < H; y++) {
        const row = y * W, by = (y & 3) << 2, ey = Math.abs(y + 0.5 - H / 2) / hh;
        const fyf = (y + 0.5 - H / 2) * inv + FH / 2, fy = Math.min(FH - 1, Math.max(0, Math.floor(fyf)));
        for (let x = 0; x < W; x++) {
          const ex = Math.abs(x + 0.5 - W / 2) / hw;
          const d = round * Math.sqrt(ex * ex + ey * ey) + (1 - round) * Math.max(ex, ey);
          const e = d >= 1 ? 1 : d <= 1 - band ? 0 : (d - 1 + band) / band;
          if (e <= 0) continue;
          const th = BAYER[by | (x & 3)];
          if (e * 1.25 <= th) continue;
          const fxf = (x + 0.5 - W / 2) * inv + FW / 2, fx = Math.min(FW - 1, Math.max(0, Math.floor(fxf)));
          const dp = depth[fy * FW + fx] / 255;
          // deep → ramp 0, the sandy shallows by the reef → ramp 6
          const k = Math.min(6, Math.max(0, Math.floor((1 - dp) * 6.6 + th - 0.5)));
          // waves: long crests drifting across, glinting where they peak
          const wv = Math.sin(fxf * 0.19 + fyf * 0.31 - t * 1.7 + dp * 5) + 0.45 * Math.sin(fxf * 0.43 - fyf * 0.12 + t * 1.1);
          px[row + x] = wv > 1.36 && th < 0.25 && hash(fx >> 2, fy >> 2, Math.floor(t * 3)) > 0.82 ? (th < 0.1 ? glint : foam) : wv > 1.15 ? ramp[Math.min(8, k + 1)] : ramp[k];
        }
      }
    }
    if (c >= 1) return;
    const fall = c * 1.45;
    // the gulls: below the clouds (so they come up to meet us slower), each a
    // flapping chevron, its shadow on the water further down
    const gullW = pack(mix(cloud[0], [255, 255, 255], 0.6)), gullD = pack(mix(cloud[2], [120, 130, 140], 0.5)), tipC = pack([40, 44, 52]), shadow = pack([10, 30, 40], 70);
    for (const g of this.gulls) {
      const d = g.z + 0.15 - fall * 0.8;
      if (d < 0.1) continue;
      const k = F / d, gx = g.x + g.vx * t, gy = g.y + g.vy * t;
      const cx = W / 2 + gx * k, cy = H / 2 + gy * k, span = Math.max(2, g.s * k);
      const flap = Math.sin(t * 7 + g.ph);
      const fade = d < 0.25 ? (d - 0.1) / 0.15 : 1;
      // (its shadow, as if the sea were a little further below)
      const ks = F / (d + 0.45);
      this.gull(px, W / 2 + gx * ks + span * 0.6, H / 2 + gy * ks + span * 0.8, span * (ks / k), flap, g.vx, shadow, shadow, 1);
      this.gull(px, cx, cy, span, flap, g.vx, gullW, gullD, fade, tipC);
    }
    // the puffs of cloud: lit on top, shaded below, rushing out past the edges
    const lit = pack(cloud[0]), body = pack(cloud[1]), shade = pack(cloud[2]);
    for (const P of this.puffs) {
      const d = P.z + 0.15 - fall;
      if (d < 0.08) continue;
      const thin = d < 0.22 ? (d - 0.08) / 0.14 : 1;   // (the nearest dissolve as they pass)
      const k = F / d, cx = W / 2 + P.x * k, cy = H / 2 + P.y * k, R = P.r * k;
      if (cx < -R * 3 || cy < -R * 2 || cx > W + R * 3 || cy > H + R * 2) continue;
      for (const [bx, byy, br] of P.blobs) {
        const X = cx + bx * R, Y = cy + byy * R, rr = br * R, r2 = rr * rr;
        const x0 = Math.max(0, Math.floor(X - rr)), x1 = Math.min(W - 1, Math.ceil(X + rr));
        const y0 = Math.max(0, Math.floor(Y - rr)), y1 = Math.min(H - 1, Math.ceil(Y + rr));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - X, dy = y + 0.5 - Y, q = dx * dx + dy * dy;
          if (q > r2) continue;
          const th = BAYER[((y & 3) << 2) | (x & 3)];
          if (th >= thin) continue;
          const edge = q > r2 * 0.72;
          if (edge && th > 0.55) continue;   // (soft, dithered rims)
          const s = (dx + dy) / rr;           // lit from the top left
          px[y * W + x] = s < -0.55 ? lit : s > 0.45 ? shade : body;
        }
      }
    }
  }

  /** A gull from above: a chevron of wings, beating; `dir` which way it flies. */
  private gull(px: Int32Array, cx: number, cy: number, span: number, flap: number, dir: number, c: number, under: number, fade: number, tip = under): void {
    const { W, H } = this, n = Math.round(span);
    const put = (x: number, y: number, col: number) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      if (fade < 1 && BAYER[((y & 3) << 2) | (x & 3)] >= fade) return;
      px[y * W + x] = col;
    };
    const lean = dir < 0 ? -1 : 1, thick = span > 5;
    // the body: a short white stroke along its heading, a grey tail
    put(cx, cy, c); put(cx + lean, cy, c); put(cx - lean, cy, under);
    if (thick) { put(cx, cy + 1, under); put(cx + 2 * lean, cy, c); }
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      // the wing rises from the body, then bends down at the wrist; the beat lifts it
      const y = cy - (u < 0.45 ? u / 0.45 : (1 - u) / 0.55) * span * 0.3 * (0.35 + 0.65 * flap) + u * span * 0.18;
      const col = u > 0.78 ? tip : c;
      put(cx - i, y, col); put(cx + i, y, col);
      if (thick && u < 0.78) { put(cx - i, y + 1, under); put(cx + i, y + 1, under); }
    }
  }
}
