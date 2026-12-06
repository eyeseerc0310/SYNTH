// seaward.ts — the dive into SHALLOWS: out of the fog we drop through the
// last of the clouds, seen from above (tufted cumulus, their sunlit tops
// against shaded sides, their shadows on the water), and see the reef we're
// falling to as one patch of a wide sea. As we fall (c goes 0 → 1) the
// clouds swell and rush out past the edges; SHALLOWS itself zooms in at the
// middle and the sea round it (in its own colours: shallow and sandy near
// it, deepening further out, with waves glinting) grows with it until the
// reef fills the screen. Rising back, it runs the other way.
//
// Like the canopy (canopy.ts), it draws into the front canvas, over the place.

import { BAYER, hash, rng, vnoise } from '../shared/noise';
import { mix, type RGB } from '../shared/colour';
import type { Palette } from '../ocean/palettes';

/** One tuft of a cloud: where it sits in the cloud (the cloud's radius is 1), its size, and how high it stands (0 low … 1 top). */
interface Clump { x: number; y: number; r: number; h: number }
/** A cloud: where it is (and how far below us: z), its size, its tufts (lowest first), and its slow churn. */
interface Puff { x: number; y: number; z: number; r: number; clumps: Clump[]; ph: number }

/** Toward the sun (up and to the left): lit tops face it, shade and shadows fall away from it. */
const LX = -0.6, LY = -0.8;

/** The reef's smallest, as a share of the screen (where the dive starts). */
const MIN_OPEN = 0.3;

const pack = (c: RGB, a = 255) => ((a << 24) | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) | 0;

export class Seaward {
  private puffs: Puff[] = [];
  private mark = new Uint8Array(0);   // (the sea darkened once per pixel under the clouds' shadows)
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
    // the last clouds: spread so that, from the start, they cover about half the view
    const puffs: Puff[] = [];
    // round the middle at every height (the ones near the middle stay in view
    // longest as we fall, so there are always clouds to pass through), fewer out wide
    const n = Math.round(Math.min(24, 14 + (W * H) / 4000));
    for (let i = 0; i < n; i++) {
      const rho = 0.06 + 0.5 * Math.pow(r(), 0.75), a = i * 2.39996 + r() * 0.8;
      const u = Math.cos(a) * rho * 2, v = Math.sin(a) * rho * 2;
      const z = 0.5 + r() * 0.8, d0 = z + 0.15;
      // tufts heaped in a lumpy oval: big and high in the middle, small and low round the edge
      const clumps: Clump[] = [];
      const stretch = 1 + r() * 0.7, turn = r() * Math.PI;
      const ct = Math.cos(turn), st = Math.sin(turn);
      for (let j = 0, m = 40 + Math.floor(r() * 24); j < m; j++) {
        const d = Math.sqrt(r()) * 0.8, a = r() * Math.PI * 2;
        const lx = Math.cos(a) * d * stretch, ly = Math.sin(a) * d;
        clumps.push({ x: (lx * ct - ly * st) / stretch, y: (lx * st + ly * ct) / stretch, r: (0.15 + r() * 0.12) * (1.2 - 0.5 * d), h: 1 - d / 0.8 + (r() - 0.5) * 0.3 });
      }
      clumps.sort((p, q) => p.h - q.h);
      puffs.push({ x: u * ((W * 0.5) / F) * d0, y: v * ((H * 0.5) / F) * d0, z, r: 0.14 + r() * 0.14, clumps, ph: r() * 6.28 });
    }
    puffs.sort((p, q) => q.z - p.z);   // far first
    this.puffs = puffs;
    this.mark = new Uint8Array(W * H);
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
    const fall = c * 1.45, drift = t * 0.012;
    // the clouds' shadows on the water, further below them and away from the sun
    const mark = this.mark;
    mark.fill(0);
    const shadow = pack([8, 28, 40], 48);
    for (const P of this.puffs) {
      const d = P.z + 0.15 - fall;
      if (d < 0.08) continue;
      const thin = d < 0.12 ? (d - 0.08) / 0.04 : 1;
      const k = F / (d + 0.5), R = P.r * k;
      const cx = W / 2 + (P.x + drift) * k - LX * R * 0.7, cy = H / 2 + P.y * k - LY * R * 0.7;
      if (cx < -R * 2 || cy < -R * 2 || cx > W + R * 2 || cy > H + R * 2) continue;
      for (const C of P.clumps) {
        const X = cx + C.x * R, Y = cy + C.y * R, rr = C.r * R * 1.05, r2 = rr * rr;
        const x0 = Math.max(0, Math.floor(X - rr)), x1 = Math.min(W - 1, Math.ceil(X + rr));
        const y0 = Math.max(0, Math.floor(Y - rr)), y1 = Math.min(H - 1, Math.ceil(Y + rr));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const i = y * W + x;
          if (mark[i]) continue;
          const dx = x + 0.5 - X, dy = y + 0.5 - Y;
          if (dx * dx + dy * dy > r2 || BAYER[((y & 3) << 2) | (x & 3)] >= thin * 0.9) continue;
          mark[i] = 1;
          const v = px[i];
          // on the sea, a darker blue; over the reef (nothing drawn here), a soft see-through dark
          px[i] = (v >>> 24) === 255 ? ((0xff000000 | ((((v >> 16) & 255) * 0.74) << 16) | ((((v >> 8) & 255) * 0.74) << 8) | ((v & 255) * 0.74)) | 0) : shadow;
        }
      }
    }
    // the clouds: each tuft lit along its sunward rim and shaded on its far side,
    // the higher tufts over the lower, so they heap up into cumulus
    const lit = pack(cloud[0]), body = pack(cloud[1]), shade = pack(cloud[2]), under = pack(cloud[3] ?? mix(cloud[2], [60, 70, 90], 0.3));
    const tone = [lit, body, shade, under];
    for (const P of this.puffs) {
      const d = P.z + 0.15 - fall;
      if (d < 0.08) continue;
      const thin = d < 0.12 ? (d - 0.08) / 0.04 : 1;   // (the nearest dissolve as they pass)
      const k = F / d, R = P.r * k;
      const cx = W / 2 + (P.x + drift) * k, cy = H / 2 + P.y * k;
      if (cx < -R * 2 || cy < -R * 2 || cx > W + R * 2 || cy > H + R * 2) continue;
      const churn = Math.sin(t * 0.6 + P.ph) * 0.04;
      for (let j = 0; j < P.clumps.length; j++) {
        const C = P.clumps[j];
        const low = C.h < 0.22 ? 1 : 0;
        const X = cx + C.x * R, Y = cy + C.y * R, rr = C.r * R * (1 + churn * ((j & 1) * 2 - 1)), r2 = rr * rr;
        if (rr < 0.7) continue;
        const x0 = Math.max(0, Math.floor(X - rr)), x1 = Math.min(W - 1, Math.ceil(X + rr));
        const y0 = Math.max(0, Math.floor(Y - rr)), y1 = Math.min(H - 1, Math.ceil(Y + rr));
        // the lit rim: outside a circle nudged away from the sun; the shade: outside one nudged toward it
        const lxc = X - LX * rr * 0.32, lyc = Y - LY * rr * 0.32, sxc = X + LX * rr * 0.3, syc = Y + LY * rr * 0.3;
        const rl = rr * 0.9, rs = rr * 0.92;
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const fx = x + 0.5, fy = y + 0.5, dx = fx - X, dy = fy - Y, q = dx * dx + dy * dy;
          if (q > r2) continue;
          const th = BAYER[((y & 3) << 2) | (x & 3)];
          if (th >= thin) continue;
          if (low && q > r2 * 0.7 && th > 0.5) continue;   // (soft, broken edges low down)
          const isLit = C.h > 0.2 && (fx - lxc) ** 2 + (fy - lyc) ** 2 > rl * rl;
          const isShade = !isLit && (fx - sxc) ** 2 + (fy - syc) ** 2 > rs * rs;
          px[y * W + x] = tone[Math.min(3, (isLit ? 0 : isShade ? 2 : 1) + low)];
        }
      }
    }
  }
}
