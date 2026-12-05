// caustics.ts — the bright, wobbly net of light that sunlight makes on a sea
// floor when the surface above it moves.
//
// We draw the edges of a Voronoi pattern: 144 points on a 128 × 128 tile that
// wraps around, and a texel is on a line where it's about equally close to
// its two nearest points. The lookup is bent by gentle waves, so the lines
// curve.
//
// IT IS ALIVE, not a picture sliding about: it stays in place on the sand,
// and every point wanders round its home on a path of its own that never
// repeats (two sways at unrelated speeds per axis), and the bends deepen and
// ease, so cells swell, shrink, pinch and split all the time.
// The net is worked out a step at a time: the picture blends from step k to
// step k + 1 while step k + 2 is being worked out a few rows per frame, so
// no frame does much and nothing is baked up front.
//
// Each step stores, per texel, only how far it is from the nearest line
// (1/16 texel units, 0–255); how wide and bright a line is gets decided per
// pixel when drawing (sharper and brighter under a crest). Lines thicken
// where they meet, like the bright knots of real caustics.

/** Points per side of the tile (12 × 12 = 144 cells, one point each): small cells, a fine net. */
const N = 12;
const CELL = 128 / N;
/**
 * Morph time per step: small enough that blending two steps looks like motion
 * (the cells are small, so a step moves the lines only a fraction of a texel).
 */
const DM = 0.09;

interface Pt { hx: number; hy: number; ax: number[]; ay: number[]; fx: number[]; fy: number[]; px: number[]; py: number[] }

export class Caustics {
  /** The two steps on show: blend from `a` to `b` by `mix` (0–256). */
  a = new Uint8Array(128 * 128);
  b = new Uint8Array(128 * 128);
  mix = 0;
  private c = new Uint8Array(128 * 128);   // the step being worked out
  private clock = 0;                        // 0–1: how far from a to b
  private k = 0;                            // a's step number
  private row = 128;                        // rows of c done
  private pts: Pt[] = [];
  // this step's points, for each cell's 3 × 3 neighbours (shifted by a tile where they wrap)
  private nbX = new Float32Array(N * N * 9);
  private nbY = new Float32Array(N * N * 9);
  // this step's bends, per row / column / diagonal
  private wy = new Float32Array(128);
  private wx = new Float32Array(128);
  private wd = new Float32Array(128);
  private wa = new Float32Array(128);

  constructor(rand: () => number) {
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        // a home near the middle of its cell, and two sways per axis that keep
        // it inside the cell (so only the 3 × 3 cells around a texel can hold
        // its two nearest points)
        const big = 0.2 + rand() * 0.08, small = 0.36 - big;  // (in cells)
        const f1 = () => 0.7 + rand() * 0.7, f2 = () => 1.8 + rand() * 1.2;  // (radians per unit of morph time)
        this.pts.push({
          hx: (i + 0.5 + (rand() - 0.5) * 0.24) * CELL, hy: (j + 0.5 + (rand() - 0.5) * 0.24) * CELL,
          ax: [big * CELL, small * CELL], ay: [big * CELL, small * CELL],
          fx: [f1(), f2()], fy: [f1(), f2()],
          px: [rand() * 6.283, rand() * 6.283], py: [rand() * 6.283, rand() * 6.283],
        });
      }
    }
    this.fill(this.a, 0, 0, 128);
    this.fill(this.b, 1, 0, 128);
  }

  /** Move on by `dm` of morph time (seconds × how lively the sea is). */
  step(dm: number): void {
    this.clock += Math.min(2, dm / DM);
    while (this.clock >= 1) {
      if (this.row < 128) this.fill(this.c, this.k + 2, this.row, 128);  // (a big jump: finish it now)
      const old = this.a;
      this.a = this.b;
      this.b = this.c;
      this.c = old;
      this.k++;
      this.clock -= 1;
      this.row = 0;
    }
    // work out the next step a little ahead of the blend
    const want = Math.min(128, Math.ceil(this.clock * 140) + 8);
    if (want > this.row) {
      this.fill(this.c, this.k + 2, this.row, want);
      this.row = want;
    }
    this.mix = (this.clock * 256) | 0;
  }

  /** Work out rows y0…y1 of step k into `out`. */
  private fill(out: Uint8Array, k: number, y0: number, y1: number): void {
    if (y0 === 0) this.setUp(k);
    const { nbX, nbY, wx, wy, wd, wa } = this;
    for (let y = y0; y < y1; y++) {
      const wyy = wy[y];
      for (let x = 0; x < 128; x++) {
        let u = x + wyy + wd[(x + y) & 127];
        let v = y + wx[x] + wa[(x - y) & 127];
        if (u < 0) u += 128; else if (u >= 128) u -= 128;
        if (v < 0) v += 128; else if (v >= 128) v -= 128;
        const base = (((v / CELL) | 0) * N + ((u / CELL) | 0)) * 9;
        let f1 = 1e9, f2 = 1e9, f3 = 1e9;
        for (let n = base; n < base + 9; n++) {
          const dx = u - nbX[n], dy = v - nbY[n];
          const d = dx * dx + dy * dy;
          if (d < f1) { f3 = f2; f2 = f1; f1 = d; }
          else if (d < f2) { f3 = f2; f2 = d; }
          else if (d < f3) f3 = d;
        }
        const r1 = Math.sqrt(f1);
        const edge = Math.sqrt(f2) - r1;       // 0 on a line
        const knot = Math.sqrt(f3) - r1;       // small where three cells meet
        const q = edge * 16 * (0.5 + 0.5 * Math.min(1, knot * 0.4));
        out[(y << 7) | x] = q > 255 ? 255 : q | 0;
      }
    }
  }

  /** Where the points and the bends are at step k. */
  private setUp(k: number): void {
    const m = k * DM;
    const px = new Float32Array(N * N), py = new Float32Array(N * N);
    this.pts.forEach((p, i) => {
      px[i] = p.hx + p.ax[0] * Math.sin(p.fx[0] * m + p.px[0]) + p.ax[1] * Math.sin(p.fx[1] * m + p.px[1]);
      py[i] = p.hy + p.ay[0] * Math.sin(p.fy[0] * m + p.py[0]) + p.ay[1] * Math.sin(p.fy[1] * m + p.py[1]);
    });
    for (let cj = 0; cj < N; cj++) {
      for (let ci = 0; ci < N; ci++) {
        let n = (cj * N + ci) * 9;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++, n++) {
            const i = ci + di, j = cj + dj;
            const w = (j + N) % N * N + (i + N) % N;
            this.nbX[n] = px[w] + (i < 0 ? -128 : i >= N ? 128 : 0);
            this.nbY[n] = py[w] + (j < 0 ? -128 : j >= N ? 128 : 0);
          }
        }
      }
    }
    // the bends: whole waves across the tile (so it still wraps). They stay
    // put and only deepen and ease, each at its own pace, so the net curls
    // in place instead of drifting.
    const T = (Math.PI * 2) / 128;
    const g1 = 1.7 + 0.6 * Math.sin(0.9 * m), g2 = 1.7 + 0.6 * Math.sin(0.7 * m + 2);
    const g3 = 0.9 + 0.4 * Math.sin(1.25 * m + 4), g4 = 0.9 + 0.4 * Math.sin(1.05 * m + 1);
    for (let i = 0; i < 128; i++) {
      this.wy[i] = g1 * Math.sin(T * 4 * i + 1.3);
      this.wx[i] = g2 * Math.sin(T * 4 * i + 0.4);
      this.wd[i] = g3 * Math.sin(T * 6 * i);
      this.wa[i] = g4 * Math.sin(T * 6 * i + 2);
    }
  }
}
