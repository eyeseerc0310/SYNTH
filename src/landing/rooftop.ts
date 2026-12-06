// rooftop.ts — the way down to HOMEBASE: out of the cloud (a last few puffs
// rushing past) there's a flat city rooftop below, at dusk or at night: tar
// and gravel, an air-conditioning unit with its fan turning, vents, a water
// tank, a string of warm lights along the parapet and the streets far below.
// In the middle of it a skylight glows, and through it is the room with the
// desk. As we fall (c goes 0 → 1) the roof grows and rushes out past the
// edges; the skylight's frame, lit from inside, grows with the room (`open`)
// until we drop through it onto the desk. Rising back, it runs the other way.
//
// Like the canopy (canopy.ts) and the sea (seaward.ts), it draws into the
// front canvas, over the place. The skylight is the place's own edge: inside
// it nothing is drawn, so the desk shows through.

import { BAYER, hash, rng, vnoise } from '../shared/noise';
import { mix, type RGB } from '../shared/colour';
import { hourNow } from '../shared/clock';

interface Puff { x: number; y: number; z: number; r: number; blobs: [number, number, number][] }
interface Look { roof: RGB; tar: RGB; wall: RGB; below: RGB; window: RGB; glow: RGB; metal: RGB; bulb: RGB }

/** The room's smallest, as a share of the screen (where the dive starts). */
const MIN_OPEN = 0.3;
const FRAME = 0.1;   // the skylight's frame, as a share of its half-width

const pack = (c: RGB, a = 255) => ((a << 24) | (Math.round(Math.min(255, Math.max(0, c[2]))) << 16) | (Math.round(Math.min(255, Math.max(0, c[1]))) << 8) | Math.round(Math.min(255, Math.max(0, c[0])))) | 0;

const NIGHT: Look = { roof: [50, 52, 66], tar: [36, 38, 50], wall: [72, 74, 90], below: [12, 14, 26], window: [255, 196, 112], glow: [255, 184, 104], metal: [118, 124, 140], bulb: [255, 214, 140] };
const DUSK: Look = { roof: [108, 86, 96], tar: [84, 66, 80], wall: [136, 108, 112], below: [44, 36, 58], window: [255, 200, 120], glow: [255, 176, 96], metal: [160, 150, 160], bulb: [255, 220, 150] };

export class Rooftop {
  private puffs: Puff[] = [];
  private W = 0;
  private H = 0;
  look: Look = NIGHT;

  private tex = new Int32Array(0);   // the roof, worked out once in its own pixels (0: the skylight's opening)
  private TW = 0;
  private TH = 0;
  private baked: Look | null = null;

  /** Lay it out for a screen of W × H art pixels (and choose dusk or night by the clock). */
  resize(W: number, H: number): void {
    const h = hourNow();
    this.look = h >= 16 && h < 20.5 ? DUSK : NIGHT;
    if (W === this.W && H === this.H && this.baked === this.look) return;
    const same = W === this.W && H === this.H;
    this.W = W; this.H = H;
    this.bakeRoof();
    if (same) return;
    const r = rng(71), F = this.focal();
    const puffs: Puff[] = [];
    const n = Math.round(Math.min(30, (W * H) / 1300));
    for (let i = 0; i < n; i++) {
      const z = 0.45 + Math.pow(r(), 0.9) * 0.8, d0 = z + 0.15;
      const blobs: [number, number, number][] = [];
      for (let j = 0, m = 4 + Math.floor(r() * 4); j < m; j++) blobs.push([(r() - 0.5) * 1.6, (r() - 0.5) * 0.7, 0.45 + r() * 0.55]);
      puffs.push({ x: (r() * 2 - 1) * ((W * 0.62) / F) * d0, y: (r() * 2 - 1) * ((H * 0.62) / F) * d0, z, r: 0.12 + r() * 0.12, blobs });
    }
    puffs.sort((p, q) => q.z - p.z);
    this.puffs = puffs;
  }
  private focal(): number { return Math.min(this.W, this.H) * 0.42; }

  /**
   * Draw it: `c` 0 (above the last clouds) … 1 (in the room); `open` how much
   * of the screen the room fills (the skylight's opening); `t` time; `cloud`
   * the sky's cloud colours (lit, body, shade).
   */
  draw(px: Int32Array, c: number, open: number, t: number, cloud: readonly RGB[]): void {
    const { W, H } = this, L = this.look;
    if (open < 0.995) this.roofDraw(px, Math.max(0.05, open), t, L);
    if (c >= 1) return;
    // the last puffs of cloud, in the evening's colours, rushing out past the edges
    const F = this.focal(), fall = c * 1.45;
    const lit = pack(mix(cloud[0], L.below, 0.25)), body = pack(mix(cloud[1], L.below, 0.3)), shade = pack(mix(cloud[2], L.below, 0.35));
    for (const P of this.puffs) {
      const d = P.z + 0.15 - fall;
      if (d < 0.08) continue;
      const thin = d < 0.22 ? (d - 0.08) / 0.14 : 1;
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
          if (q > r2 * 0.72 && th > 0.55) continue;
          px[y * W + x] = dy < -rr * 0.35 ? lit : dy > rr * 0.35 ? shade : body;
        }
      }
    }
  }

  /** The roof's sizes, in roof units (the skylight's half-width is 1). */
  private dims() {
    const hv = this.H / this.W;
    return { hv, RU: 0.86 / MIN_OPEN, RV: (0.86 * hv) / MIN_OPEN, PAR: 0.09, s0: (MIN_OPEN * this.W) / 2 };
  }

  /** The roof round the skylight, seen from where the dive starts, at one texel a screen pixel there. */
  private bakeRoof(): void {
    const { W, H } = this, L = this.look;
    this.baked = L;
    const TW = (this.TW = Math.ceil(W / MIN_OPEN) + 4), TH = (this.TH = Math.ceil(H / MIN_OPEN) + 4);
    const tex = (this.tex = new Int32Array(TW * TH));
    const { hv, RU, RV, PAR, s0 } = this.dims();
    const glowC = L.glow;
    for (let j = 0; j < TH; j++) {
      const v = (j + 0.5 - TH / 2) / s0, by = (j & 3) << 2;
      for (let i = 0; i < TW; i++) {
        const u = (i + 0.5 - TW / 2) / s0;
        const au = Math.abs(u), av = Math.abs(v);
        const r = Math.max(au, av / hv);          // 1 at the skylight's edge
        if (r < 1) continue;                      // (the room shows through)
        const th = BAYER[by | (i & 3)];
        let col: RGB;
        if (r < 1 + FRAME) {
          // the skylight's frame: lit from inside on its inner lip, a metal rim
          const f = (r - 1) / FRAME;
          col = f < 0.35 ? mix(L.metal, glowC, 0.55 - f) : f < 0.8 ? L.metal : mix(L.metal, L.tar, 0.5);
        } else if (au > RU + PAR || av > RV + PAR) {
          // far below: the streets, dark, with windows and streetlights
          const gx = Math.floor(u * 9), gy = Math.floor(v * 9), hsh = hash(gx, gy, 33);
          col = L.below;
          if (hsh > 0.9 && (u * 9 - gx) > 0.3 && (v * 9 - gy) > 0.3) col = mix(L.below, L.window, hash(gx, gy, 34) > 0.5 ? 0.7 : 0.35);
          else if (Math.abs(((u * 2.2) % 1 + 1) % 1 - 0.5) < 0.04 || Math.abs(((v * 2.2) % 1 + 1) % 1 - 0.5) < 0.04) col = mix(L.below, L.window, 0.12);
        } else if (au > RU || av > RV) {
          // the parapet round the roof's edge, with a string of warm lights along it
          col = L.wall;
          const along = au > RU ? v : u, edge = au > RU ? au - RU : av - RV;
          const k = along * 4.5, bi = Math.round(k);
          if (Math.abs(k - bi) < 0.09 && Math.abs(edge - PAR * 0.5) < PAR * 0.32) col = mix(L.wall, L.bulb, hash(bi, 0, 7) > 0.3 ? 1 : 0.55);
          else if (Math.abs(edge - PAR * 0.5) < PAR * 0.06) col = mix(L.wall, [20, 20, 24], 0.6);
        } else {
          // the roof: gravel on tar, patched, lit warm near the skylight
          const n = vnoise(u * 1.6, v * 1.6, 81);
          col = n > 0.62 ? L.tar : L.roof;
          const g = hash(Math.floor(u * 22), Math.floor(v * 22), 82);
          if (g > 0.86) col = mix(col, [200, 200, 210], 0.12);
          else if (g < 0.1) col = mix(col, [0, 0, 0], 0.18);
          col = this.things(u, v, RU, RV, col, L);
          // the glow from the room below, falling off from the frame
          const lg = Math.exp(-(r - 1 - FRAME) * 2.4) * 0.5;
          const q = Math.min(1, lg * 1.3 + (th - 0.5) * 0.25);
          if (q > 0.08) col = mix(col, mix(col, glowC, 0.8), Math.round(q * 4) / 4);
          // (the parapet's shadow along its inner side)
          if (RU - au < 0.12 || RV - av < 0.12) col = mix(col, [0, 0, 0], 0.22);
        }
        tex[j * TW + i] = pack(col);
      }
    }
  }

  /** The roof, `open` the skylight's width as a share of the screen: the baked roof, grown, and the fan turning. */
  private roofDraw(px: Int32Array, open: number, t: number, L: Look): void {
    const { W, H, tex, TW, TH } = this;
    const k = MIN_OPEN / open;                  // texels a screen pixel
    const cols = new Int32Array(W);
    for (let x = 0; x < W; x++) cols[x] = Math.min(TW - 1, Math.max(0, Math.floor((x + 0.5 - W / 2) * k + TW / 2)));
    for (let y = 0; y < H; y++) {
      const ty = Math.min(TH - 1, Math.max(0, Math.floor((y + 0.5 - H / 2) * k + TH / 2))) * TW, row = y * W;
      for (let x = 0; x < W; x++) {
        const c = tex[ty + cols[x]];
        if (c !== 0) px[row + x] = c;
      }
    }
    // the air-conditioner's fan, turning
    const { RU, RV } = this.dims(), s = (open * W) / 2;
    const ax = RU * 0.58, ay = -RV * 0.42, ah = 0.46, fu = ax - 0.62 * 0.38, fr = ah * 0.78;
    const cx = W / 2 + fu * s, cy = H / 2 + ay * s, R = fr * s;
    if (cx + R < 0 || cy + R < 0 || cx - R > W || cy - R > H) return;
    const blade = pack(mix(L.metal, [18, 18, 22], 0.35)), gap = pack([18, 18, 22]), hub = pack(L.metal), fan = t * 9;
    for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(H, Math.ceil(cy + R)); y++) for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(W, Math.ceil(cx + R)); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy);
      if (d >= R) continue;
      px[y * W + x] = d < R * 0.15 ? hub : Math.sin((Math.atan2(dy, dx) + fan) * 3) > 0.2 ? blade : gap;
    }
  }

  /** What stands on the roof (in roof units, placed by the roof's own size). */
  private things(u: number, v: number, RU: number, RV: number, col: RGB, L: Look): RGB {
    const dark: RGB = [18, 18, 22];
    // the air-conditioning unit: a box with a fan turning in a round grille
    const ax = RU * 0.58, ay = -RV * 0.42, aw = 0.62, ah = 0.46;
    if (Math.abs(u - ax) < aw && Math.abs(v - ay) < ah) {
      const fx = u - (ax - aw * 0.38), fy = v - ay, fr = Math.hypot(fx, fy);
      if (fr < ah * 0.78) return dark;   // (the fan: drawn turning, over this)
      const edge = Math.abs(u - ax) > aw - 0.06 || Math.abs(v - ay) > ah - 0.06;
      if (Math.abs(u - (ax + aw * 0.5)) < aw * 0.4 && Math.abs(((v - ay) * 14) % 2) < 0.5) return mix(L.metal, dark, 0.3);
      return edge ? mix(L.metal, dark, 0.4) : L.metal;
    }
    if (Math.abs(u - ax) < aw + 0.1 && v - ay > ah && v - ay < ah + 0.18) return mix(col, dark, 0.45);   // (its shadow)
    // the water tank: a big round lid on legs, its shadow beside it
    const tx = -RU * 0.62, ty = RV * 0.38, tr = 0.7;
    const td = Math.hypot(u - tx, v - ty);
    if (td < tr) {
      if (td > tr - 0.07) return mix(L.wall, dark, 0.3);
      const ring = Math.abs(((td * 5) % 1) - 0.5) < 0.06;
      return ring ? mix(L.wall, dark, 0.2) : mix(L.wall, [255, 255, 255], 0.06);
    }
    if (Math.hypot(u - tx - 0.18, v - ty - 0.2) < tr) col = mix(col, dark, 0.45);
    // vents: little round caps
    for (let i = 0; i < 4; i++) {
      const vx = (hash(i, 1, 90) * 2 - 1) * RU * 0.8, vy = (hash(i, 2, 90) * 2 - 1) * RV * 0.8;
      if (Math.hypot(vx, vy / (RV / RU)) < 1.6) continue;   // (none next to the skylight)
      const d = Math.hypot(u - vx, v - vy);
      if (d < 0.17) return d < 0.08 ? dark : L.metal;
      if (Math.hypot(u - vx - 0.06, v - vy - 0.08) < 0.17) return mix(col, dark, 0.4);
    }
    // a chair and a little table by the skylight: someone sits up here on warm evenings
    const cx = -RU * 0.2, cy = -RV * 0.55;
    if (Math.abs(u - cx) < 0.22 && Math.abs(v - cy) < 0.2) return Math.abs(((u - cx) * 10) % 1.2) < 0.5 ? [150, 92, 60] : [110, 66, 44];
    const td2 = Math.hypot(u - cx - 0.5, v - cy);
    if (td2 < 0.15) return td2 < 0.04 ? L.bulb : [92, 60, 44];
    return col;
  }
}
