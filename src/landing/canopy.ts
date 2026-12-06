// canopy.ts — the forest's canopy, for the dive into UNDERGROWTH: after the
// clouds and the fog, we drop through the trees. Leaves and branches sit at
// depths below us; as we fall (c goes 0 → 1) each one grows and rushes out
// past the edges, the nearest fastest, and the forest floor (UNDERGROWTH
// itself, zooming in underneath) shows through the gaps between them. Light
// flickers through the gaps onto the leaves. Rising back, it runs the other
// way: the leaves close in over the floor.
//
// It draws into the front canvas (over the place), in the forest's own
// colours for the palette it will open in. Outside the place (while it's
// still smaller than the screen) is the canopy's deep shade.

import { BAYER, hash, rng, vnoise } from '../shared/noise';
import { mix, type RGB } from '../shared/colour';
import type { Palette } from '../forest/palettes';

interface Leaf { x: number; y: number; z: number; a: number; s: number; tone: number; twig: boolean; len: number }

/** The floor's smallest, as a share of the screen (where the dive starts). */
const MIN_OPEN = 0.3;

const pack = (c: RGB, a = 255) => ((a << 24) | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) | 0;

export class Canopy {
  private items: Leaf[] = [];
  private W = 0;
  private H = 0;
  /** The far leaves' clumps (0–255), worked out once, in the floor's own pixels, wide enough for it at its smallest. */
  private far = new Uint8Array(0);
  private FW = 0;
  private FH = 0;

  /** Lay out the leaves for a screen of W × H art pixels. */
  resize(W: number, H: number): void {
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    const r = rng(29), F = this.focal(), out: Leaf[] = [];
    const n = Math.round(Math.min(1300, (W * H) / 28));
    for (let i = 0; i < n; i++) {
      // spread so that, seen from the start, every depth covers the whole screen (a little past it)
      const z = 0.12 + Math.pow(r(), 0.8) * 1.25, d0 = z + 0.15;
      const twig = r() < 0.035;
      out.push({
        x: (r() * 2 - 1) * ((W * 0.62) / F) * d0, y: (r() * 2 - 1) * ((H * 0.62) / F) * d0, z,
        a: r() * Math.PI, s: 0.05 + r() * 0.04, tone: r(), twig, len: twig ? 0.4 + r() * 0.5 : 0,
      });
    }
    out.sort((p, q) => q.z - p.z);   // far first
    this.items = out;
    const FW = (this.FW = Math.ceil(W / MIN_OPEN) + 4), FH = (this.FH = Math.ceil(H / MIN_OPEN) + 4);
    const far = (this.far = new Uint8Array(FW * FH));
    for (let j = 0; j < FH; j++) {
      const v = (j - FH / 2) / 4.5;
      for (let i = 0; i < FW; i++) {
        const u = (i - FW / 2) / 4.5;
        far[j * FW + i] = Math.round(255 * (vnoise(u, v, 41) * 0.62 + vnoise(u * 2.7 + 9, v * 2.7, 42) * 0.38));
      }
    }
  }
  private focal(): number { return Math.min(this.W, this.H) * 0.42; }

  /**
   * Draw it: `c` 0 (above the trees) … 1 (through them); `open` how much of
   * the screen the forest floor fills (outside it: the canopy's shade);
   * `t` time, for the flicker.
   */
  draw(px: Int32Array, c: number, open: number, t: number, pal: Palette): void {
    const { W, H } = this, F = this.focal();
    const deep: RGB = [6, 10, 6];
    // outside the floor: the trees' far leaves, clumps of dark green growing
    // with the floor (so they're one layer with it), sun flickering on their
    // tops, and softening into the floor at its edge
    if (open < 0.995) {
      const shade = [
        pack(mix(pal.moss[0], deep, 0.7)), pack(mix(pal.fern[0], deep, 0.55)),
        pack(mix(pal.fern[1], deep, 0.5)), pack(mix(pal.fern[2], deep, 0.45)),
      ];
      const fleck = pack(mix(pal.fern[2], pal.light, 0.35));
      const hw = Math.max(1, (open * W) / 2), hh = Math.max(1, (open * H) / 2), band = 0.5 * (1 - open), round = 1 - open;
      const { far, FW, FH } = this, inv = 1 / Math.max(MIN_OPEN, open), fl = Math.floor(t * 5);
      for (let y = 0; y < H; y++) {
        const row = y * W, by = (y & 3) << 2, ey = Math.abs(y + 0.5 - H / 2) / hh;
        const fy = Math.min(FH - 1, Math.max(0, Math.floor((y + 0.5 - H / 2) * inv + FH / 2)));
        for (let x = 0; x < W; x++) {
          const ex = Math.abs(x + 0.5 - W / 2) / hw;
          const d = round * Math.sqrt(ex * ex + ey * ey) + (1 - round) * Math.max(ex, ey);
          const e = d >= 1 ? 1 : d <= 1 - band ? 0 : (d - 1 + band) / band;
          if (e <= 0) continue;
          const th = BAYER[by | (x & 3)];
          if (e * 1.25 <= th) continue;
          const fx = Math.min(FW - 1, Math.max(0, Math.floor((x + 0.5 - W / 2) * inv + FW / 2)));
          const n = far[fy * FW + fx] / 255;
          const q = Math.min(3, Math.max(0, Math.floor((n - 0.22) * 6.2 + th - 0.5)));
          px[row + x] = q === 3 && n > 0.74 && hash(fx >> 1, fy >> 1, fl) > 0.8 ? fleck : shade[q];
        }
      }
    }
    if (c >= 1) return;
    // the leaves: three greens from the forest's ferns and grass, lit where the flicker of sun falls
    const greens = [pal.fern[0], pal.grass[0], pal.fern[1], pal.grass[1], pal.fern[2], pal.grass[2]];
    const tones = greens.map(g => [pack(mix(g, deep, 0.35)), pack(g), pack(mix(g, pal.light, 0.35))]);
    const bark = [pack(pal.twig[0]), pack(pal.twig[1])];
    const fall = c * 1.45;
    for (const L of this.items) {
      const d = L.z + 0.15 - fall;
      if (d < 0.08) continue;
      // the nearest dissolve as they pass (so none ever blots out the screen)
      const thin = d < 0.2 ? (d - 0.08) / 0.12 : 1;
      const k = F / d;
      const cx = W / 2 + L.x * k, cy = H / 2 + L.y * k;
      const R = L.s * k;
      if (cx < -R * 2 - 4 || cy < -R * 2 - 4 || cx > W + R * 2 + 4 || cy > H + R * 2 + 4) continue;
      // the nearest a touch darker (above the light)
      const near = d < 0.25 ? 0 : 1;
      if (L.twig) {
        const ca = Math.cos(L.a), sa = Math.sin(L.a), len = L.len * k * 0.5, th = Math.max(1, 0.012 * k);
        const n = Math.ceil(len * 2);
        for (let i = -n; i <= n; i++) {
          const u = i / 2;
          for (let w = -th; w <= th; w += 1) {
            const x = Math.round(cx + ca * u - sa * w), y = Math.round(cy + sa * u + ca * w);
            if (x >= 0 && y >= 0 && x < W && y < H && BAYER[((y & 3) << 2) | (x & 3)] < thin) px[y * W + x] = bark[w < 0 ? 1 : 0];
          }
        }
        continue;
      }
      const ca = Math.cos(L.a), sa = Math.sin(L.a), Ry = R * 0.55;
      const g = tones[Math.floor(L.tone * tones.length)];
      // (only the box the turned leaf fills)
      const bx = Math.sqrt((R * ca) ** 2 + (Ry * sa) ** 2) + 1, byy = Math.sqrt((R * sa) ** 2 + (Ry * ca) ** 2) + 1;
      const x0 = Math.max(0, Math.floor(cx - bx)), x1 = Math.min(W - 1, Math.ceil(cx + bx));
      const y0 = Math.max(0, Math.floor(cy - byy)), y1 = Math.min(H - 1, Math.ceil(cy + byy));
      const iR = 1 / R, iRy = 1 / Ry, eu = 1 - 1.2 * iR, ev = 1.2 * iRy, rv = 0.6 * iRy, ribbed = R > 3;
      // the sun through the gaps: a pattern that moves fast across the leaves
      const sun = Math.sin(t * 9 + L.tone * 40) * 0.5 + 0.5 > 0.72 ? 1 : 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const u = (dx * ca + dy * sa) * iR, v = (-dx * sa + dy * ca) * iRy;
        const au = Math.abs(u), av = Math.abs(v);
        if (au > 1) continue;
        // a leaf: pointed at both ends
        const half = Math.sqrt(1 - u * u) * (1 - 0.25 * au);
        if (av > half || BAYER[((y & 3) << 2) | (x & 3)] >= thin) continue;
        const edge = av > half - ev || au > eu;
        const rib = av < rv && ribbed;
        let tone = v < 0 ? 2 : 1;
        if (edge || rib) tone = 0;
        else if (!near) tone = Math.max(0, tone - 1);
        else if (sun && v < 0) tone = 2;
        px[y * W + x] = g[tone];
      }
    }
    // specks of sun between the leaves, flickering
    const glint = pack(mix(pal.light, [255, 255, 255], 0.3), 150);
    const ng = Math.round((W * H) / 700);
    for (let i = 0; i < ng; i++) {
      if (Math.sin(t * 13 + i * 2.7) < 0.55) continue;
      const x = Math.floor(hash(i, Math.floor(t * 3), 5) * W), y = Math.floor(hash(i, Math.floor(t * 3), 6) * H);
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1]]) { const X = x + ox, Y = y + oy; if (X < W && Y < H && px[Y * W + X] === 0) px[Y * W + X] = glint; }
    }
  }
}
