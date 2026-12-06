// clouds.ts — pixel cumulus in flat tones, drifting at four depths so they
// slide past each other (parallax): small far clouds and thin broken wisps
// high up, floating clouds in the middle, a big bank of cloud along the
// bottom, and the nearest clouds in front of the page.
//
// A cloud is dozens of small cumulus clumps stacked in tiers inside its
// outline (a dome with towers, rounded underneath; the bank's run off the
// bottom of the screen). Each clump has a scalloped crest in the light along
// its top, a pale body, and blue shade low down and on the side away from
// the sun. Clumps are drawn from the back (highest) to the front (lowest),
// so every clump's bright crest lies against the shaded underside of the one
// behind it: tier on tier of layered cloud. The scallops swell and settle
// slowly, and the clouds are drawn afresh in turn, so they change shape as
// they go. Clouds come in kinds: towering heaps, long low ones, small round
// puffs and plain ones, each at its own size. Clicking makes a soft puff;
// dragging blows them along a little.
//
// Each depth moves as one (its own drift, plus the parallax): its clouds sit
// on whole pixels, and draw() hands back the part of a pixel left over, so
// each depth's canvas can be slid by it and they glide rather than step.

import { rng } from '../shared/noise';
import type { RGB, SkyLook } from './sky';

export interface Layer {
  z: number; speed: number; haze: number; count: number;
  w: [number, number]; h: [number, number]; r: number;   // size, and the scale of its clumps (a scallop's radius)
  band: [number, number];                                // where its bases (or tops, for the bank) sit, as fractions of the height
  flat: boolean;                                         // floating (a rounded underside), or running off the screen (the bank)
  wisps?: number;                                        // thin streaks among them
}

/** The depths, back to front. */
export const LAYERS: Layer[] = [
  { z: 0.3, speed: 1.6, haze: 0.4, count: 5, w: [34, 62], h: [16, 26], r: 2, band: [0.16, 0.5], flat: true, wisps: 4 },
  { z: 0.55, speed: 3.2, haze: 0.12, count: 4, w: [60, 110], h: [30, 50], r: 3, band: [0.3, 0.64], flat: true },
  { z: 0.75, speed: 4.6, haze: 0.04, count: 4, w: [130, 200], h: [70, 100], r: 4, band: [0.6, 0.72], flat: false },
  { z: 1, speed: 7, haze: 0, count: 3, w: [130, 200], h: [40, 60], r: 5, band: [0.88, 0.94], flat: false },
];
/** The layers that join up into one long bank (each new cloud tucks in beside the last). */
const BANKED = (layer: number) => !LAYERS[layer].flat;
/** How far past each edge of the screen the bank always reaches (pixels): further than a new cloud overlaps the last. */
const BANK_REACH = 180;

interface Scallop { u: number; up: number; r: number; ph: number }               // across the clump (0–1), its centre's height above the base, radius
interface Clump { x: number; base: number; w: number; h: number; sc: Scallop[]; rs: number }   // x: its middle
interface Dash { x: number; y: number; n: number; tone: number }
export interface Cloud {
  layer: number; x: number; y: number; w: number; h: number;
  clumps: Clump[]; dashes: Dash[] | null;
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
  /** … and the wind the clouds feel: it follows the gust smoothly. */
  private wind = 0;
  /** How far each depth has drifted (clouds' x are from here). */
  private off = LAYERS.map(() => 0);
  private W = 0; private H = 0;
  private r = rng((Date.now() % 100000) + 1);   // a different sky each visit
  private turn = 0;
  private t = 0;
  private tones: Int32Array[] = [];   // per layer: lit, body, shade, underside (hazed toward the sky)
  private bitCol = 0;
  private lx = 1;                     // which side the light comes from (toward the sun)

  resize(W: number, H: number): void {
    const oldW = this.W, oldH = this.H;
    this.W = W; this.H = H;
    // a little change (a browser's bar showing or hiding): the clouds stay, at
    // the same heights on the screen (the bank grows to fit, at its ends)
    if (oldW && Math.abs(W / oldW - 1) < 0.2 && Math.abs(H / oldH - 1) < 0.2) {
      for (const c of this.clouds) c.y = Math.round(c.y * H / oldH);
      return;
    }
    // a new shape of screen: lay the clouds out afresh (the bank builds itself
    // in update(), once their colours are known)
    this.clouds = [];
    this.off = LAYERS.map(() => 0);
    LAYERS.forEach((L, li) => {
      if (BANKED(li)) return;
      for (let i = 0; i < L.count + (L.wisps ?? 0); i++) {
        const c = this.make(li, 0, i >= L.count);
        c.x = Math.round(this.r() * (W + 60) - 30);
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
    const c: Cloud = { layer, x, y: 0, w: 0, h: 0, clumps: [], dashes: null, sprite: new Int32Array(0), sw: 0, sh: 0, ox: 0, oy: 0 };
    if (wisp) {
      // a thin streak: a few broken lines, the top one brightest
      c.w = 24 + r() * 70; c.h = 3; c.y = Math.round(H * (0.04 + r() * 0.3));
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
    // its kind: a towering heap, a long low cloud, a small round puff, or a plain one
    // (the bank is plain or heaped, so it stays joined up)
    const roll = r();
    const kind = !L.flat ? (roll < 0.45 ? 'heap' : 'plain')
      : roll < 0.22 ? 'heap' : roll < 0.44 ? 'long' : roll < 0.62 ? 'puff' : 'plain';
    const KW = { heap: 0.85, long: 1.5, puff: 0.5, plain: 1 }[kind], KH = { heap: 1.45, long: 0.7, puff: 0.85, plain: 1 }[kind];
    // on a narrow screen the clouds are narrower (the clumps keep their size)
    const ws = Math.min(1, this.W / 200);
    const w = (L.w[0] + r() * (L.w[1] - L.w[0])) * ws * KW, h = (L.h[0] + r() * (L.h[1] - L.h[0])) * KH;
    c.w = w; c.h = h;
    c.y = H * (L.band[0] + r() * (L.band[1] - L.band[0]));
    if (L.flat) c.y -= h; // the band says where its base sits
    c.y = Math.round(c.y);
    // the clumps' size varies a little from cloud to cloud too
    const R = L.r * (kind === 'puff' ? 0.8 : 0.85 + r() * 0.35);
    // the outline: a dome with towers heaped on it (more on a heap, none on a long
    // cloud), rounded underneath
    const nT = kind === 'long' ? Math.floor(r() * 2) : kind === 'heap' ? 2 + Math.floor(r() * 2) : kind === 'puff' ? 0 : 1 + Math.floor(r() * 2);
    const towers = Array.from({ length: nT }, () => ({
      u: 0.15 + r() * 0.7, s: (kind === 'long' ? 0.06 : 0.1) + r() * 0.12, a: (kind === 'heap' ? 0.35 : kind === 'long' ? 0.15 : 0.25) + r() * 0.4,
    }));
    const dome = kind === 'puff' ? 0.75 : kind === 'long' ? 0.5 : 0.45, pw = kind === 'long' ? 0.35 : 0.7;
    const top = (u: number) => {
      // (the bank's ends stay full, so its clouds join up)
      let k = (L.flat ? 0 : 0.35) + (L.flat ? dome : 0.3) * Math.pow(Math.max(0, Math.sin(Math.PI * u)), pw);
      for (const T of towers) k += T.a * Math.exp(-(((u - T.u) / T.s) ** 2));
      return h * (1 - Math.min(1, k));
    };
    const ph = r() * 6.28;
    const bot = (u: number) => L.flat
      ? h - h * 0.3 * (1 - Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.6)) + Math.sin(u * 9 + ph) * R * 0.4
      : h + R * 4;
    // stacks of clumps across it: the first rides the outline, the rest step
    // down in tiers to the underside
    for (let x = -R; x < w + R; x += R * (2.6 + r() * 1.4)) {
      const cw0 = R * (4 + r() * 3);
      const u = Math.min(1, Math.max(0, x / w)), ty = top(u), by = bot(u);
      if (by - ty < R * 2.5) continue;
      for (let base = ty + cw0 * 0.45; base < by + R; base += R * (1.9 + r() * 0.6)) {
        const cw = R * (4 + r() * 3), ch = cw * (0.5 + r() * 0.2);
        c.clumps.push(this.clump(x + (r() - 0.5) * R * 1.5, Math.min(base, by), cw, ch, R));
      }
    }
    // (one too thin for its clumps still gets one, in the middle)
    if (!c.clumps.length) c.clumps.push(this.clump(w / 2, Math.round(h), Math.max(R * 4, w * 0.6), h * 0.8, R));
    // back to front: highest first, so each clump lies over the one behind
    c.clumps.sort((a, b) => a.base - b.base);
    return c;
  }

  /** One clump: a row of scallops along a dome, highest in the middle. */
  private clump(x: number, base: number, w: number, h: number, R: number): Clump {
    const r = this.r, rs = R * (0.8 + r() * 0.4);
    const k = Math.max(3, Math.round(w / (rs * 1.5)));
    const sc: Scallop[] = [];
    for (let i = 0; i < k; i++) {
      const u = (i + 0.3 + r() * 0.4) / k, dome = Math.pow(Math.sin(Math.PI * u), 0.7);
      const sr = rs * (0.8 + r() * 0.4) * (0.75 + 0.35 * dome);
      sc.push({ u, up: Math.max(sr * 0.5, h * (0.3 + 0.7 * dome) - sr), r: sr, ph: r() * 6.28 });
    }
    return { x, base, w, h, sc, rs };
  }

  /** Draw a cloud's sprite afresh: flat tones, hard edges. */
  private paint(c: Cloud): void {
    const T = this.tones[c.layer] ?? new Int32Array(4), t = this.t;
    if (c.dashes) {
      const sw = Math.ceil(c.w) + 1, sh = 3;
      if (c.sw !== sw) { c.sprite = new Int32Array(sw * sh); c.sw = sw; c.sh = sh; c.ox = 0; c.oy = 0; }
      c.sprite.fill(0);
      for (const d of c.dashes) for (let i = 0; i < d.n; i++) { const x = Math.round(d.x) + i; if (x < sw) c.sprite[d.y * sw + x] = T[d.tone]; }
      return;
    }
    // how far the clumps reach, and the sprite to hold them
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const k of c.clumps) {
      const m = k.rs * 1.6 + 1;
      x0 = Math.min(x0, k.x - k.w / 2 - m); x1 = Math.max(x1, k.x + k.w / 2 + m);
      y0 = Math.min(y0, k.base - k.h - m); y1 = Math.max(y1, k.base + 1);
    }
    x0 = Math.floor(x0); y0 = Math.floor(y0);
    const sw = Math.ceil(x1) - x0 + 1, sh = Math.ceil(y1) - y0 + 1;
    if (c.sw !== sw || c.sh !== sh) { c.sprite = new Int32Array(sw * sh); c.sw = sw; c.sh = sh; }
    c.ox = x0; c.oy = y0;
    const S = c.sprite;
    S.fill(0);
    const lx = this.lx, lit = T[0], body = T[1], shade = T[2], under = T[3];
    for (const k of c.clumps) {
      const left = k.x - k.w / 2 - x0, base = k.base - y0, crown = base - k.h;
      const xa = Math.max(0, Math.floor(left - k.rs * 1.5)), xb = Math.min(sw - 1, Math.ceil(left + k.w + k.rs * 1.5));
      for (let x = xa; x <= xb; x++) {
        // the column's top: the highest scallop over it
        const px = x + 0.5;
        let top = 1e9;
        for (const s of k.sc) {
          const R = s.r * (1 + 0.06 * Math.sin(t * 0.2 + s.ph));
          const dx = px - (left + s.u * k.w);
          if (dx > -R && dx < R) { const ty = base - s.up - Math.sqrt(R * R - dx * dx); if (ty < top) top = ty; }
        }
        if (top > 1e8) continue;
        // the underside rises toward the clump's ends
        const u = Math.min(1, Math.max(0, (px - left) / k.w));
        const bot = Math.min(sh - 1, base - k.h * 0.18 * (1 - Math.pow(Math.sin(Math.PI * u), 0.5)));
        // the crest is thicker on the sun's side; the far side and low down are in shade
        const toSun = (px - left - k.w / 2) * lx;
        const crest = Math.max(1, k.rs * 0.4) + (toSun > 0 ? 0.9 : 0);
        const away = toSun < -k.w * 0.22;
        for (let y = Math.max(0, Math.floor(top)); y <= bot; y++) {
          const d = y + 0.5 - top, f = (y + 0.5 - crown) / k.h;
          S[y * sw + x] = d < crest ? lit : y >= bot - 1 ? under : f < (away ? 0.22 : 0.42) ? body : shade;
        }
      }
    }
  }

  /** Move with the wind (layer speeds), wrap round, reshape one cloud. */
  update(dt: number, t: number, calm: number): void {
    const W = this.W;
    this.t = t;
    this.gust *= Math.exp(-dt / 1.6);
    this.wind += (this.gust - this.wind) * (1 - Math.exp(-dt / 0.35));
    LAYERS.forEach((L, li) => { this.off[li] += (L.speed * calm + this.wind * L.z) * dt; });
    // the bank: clouds well past either end go, and each end grows as it needs
    this.clouds = this.clouds.filter(c => {
      if (!BANKED(c.layer) || !c.sw) return true;
      const left = c.x + this.off[c.layer] + c.ox;
      return left < W + BANK_REACH + 40 && left + c.sw > -BANK_REACH - 40;
    });
    LAYERS.forEach((_, li) => { if (BANKED(li)) this.growBank(li); });
    for (const c of this.clouds) {
      if (BANKED(c.layer)) continue;
      const left = c.x + this.off[c.layer] + (c.sw ? c.ox : 0), right = left + (c.sw || c.w);
      if (left > W + 30) this.respawn(c, -1);
      else if (right < -80) this.respawn(c, 1);
      if (!c.sw) this.paint(c);
    }
    if (this.clouds.length) this.paint(this.clouds[this.turn++ % this.clouds.length]);
    for (const p of this.bits) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96; p.r += dt * 2.5; }
    this.bits = this.bits.filter(p => p.life < p.max);
  }

  /**
   * The bank is one unbroken chain of clouds reaching past both edges of the
   * screen. Where an end comes within BANK_REACH of the screen, a new cloud
   * is tucked in beside the last, out of sight, so none ever pops into view.
   */
  private growBank(layer: number): void {
    const off = this.off[layer], W = this.W;
    for (let guard = 0; guard < 24; guard++) {
      const kin = this.clouds.filter(o => o.layer === layer);
      if (!kin.length) {
        const n = this.make(layer, 0);
        n.x = Math.round(-off - n.w / 2 + this.r() * W);
        this.paint(n); this.clouds.push(n); continue;
      }
      let lo = kin[0], hi = kin[0];
      for (const o of kin) { if (o.x < lo.x) lo = o; if (o.x + o.w > hi.x + hi.w) hi = o; }
      if (lo.x + off + lo.ox > -BANK_REACH) {
        const n = this.make(layer, 0);
        n.x = Math.round(lo.x - n.w * (0.55 + this.r() * 0.2));
        this.paint(n);
        n.x = Math.min(n.x, Math.floor(-off - 8 - n.ox - n.sw));   // (never on screen yet)
        this.clouds.push(n);
      } else if (hi.x + off + hi.ox + hi.sw < W + BANK_REACH) {
        const n = this.make(layer, 0);
        n.x = Math.round(hi.x + hi.w - n.w * (0.25 + this.r() * 0.2));
        this.paint(n);
        n.x = Math.max(n.x, Math.ceil(W - off + 8 - n.ox));   // (never on screen yet)
        this.clouds.push(n);
      } else break;
    }
  }

  /** A floating cloud that has left by one side comes back by the other as a new one, out of sight. */
  private respawn(c: Cloud, side: -1 | 1): void {
    const n = this.make(c.layer, 0, !!c.dashes), off = this.off[c.layer];
    n.x = Math.round((side < 0 ? -n.w - 20 - this.r() * 40 : this.W + 20 + this.r() * 40) - off);
    // wholly past the edge (by the parallax's reach and a little more), so it drifts in
    this.paint(n);
    const M = 8;
    n.x = side < 0 ? Math.min(n.x, Math.floor(-off - M - n.ox - n.sw)) : Math.max(n.x, Math.ceil(this.W - off + M - n.ox));
    Object.assign(c, n);
  }

  /** A soft puff of cloud where you clicked. */
  puff(x: number, y: number): void {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28 + this.r() * 0.6, s = 6 + this.r() * 8;
      this.bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7, r: 1.8 + this.r() * 1.5, life: 0, max: 1.2 + this.r() * 0.8 });
    }
  }

  /**
   * Draw one depth's clouds onto the frame (offset for parallax), on whole
   * pixels; returns the part of a pixel left over, to slide its canvas by.
   * `zoom` (above 1 while diving through them) grows them from the middle of
   * the screen, the nearer ones more.
   */
  draw(px: Int32Array, layer: number, ox: number, oy: number, zoom = 1): { fx: number; fy: number } {
    const W = this.W, H = this.H, z = LAYERS[layer].z, s = 1 + (zoom - 1) * z;
    const X = this.off[layer] + ox * z, Y = oy * z, ix = Math.floor(X), iy = Math.floor(Y);
    for (const c of this.clouds) {
      if (c.layer !== layer || !c.sw) continue;
      const x0 = c.x + c.ox + ix, y0 = c.y + c.oy + iy;
      if (s === 1) {
        const xa = Math.max(0, -x0), xb = Math.min(c.sw, W - x0);
        if (xa >= xb) continue;
        for (let y = Math.max(0, -y0), ye = Math.min(c.sh, H - y0); y < ye; y++) {
          const row = (y0 + y) * W + x0, srow = y * c.sw;
          for (let x = xa; x < xb; x++) { const col = c.sprite[srow + x]; if (col !== 0) px[row + x] = col; }
        }
        continue;
      }
      // grown from the middle of the screen: each pixel on screen looks up its pixel on the sprite
      const sx = W / 2 + (x0 - W / 2) * s, sy = H / 2 + (y0 - H / 2) * s;
      const X0 = Math.max(0, Math.floor(sx)), X1 = Math.min(W, Math.ceil(sx + c.sw * s));
      const Y0 = Math.max(0, Math.floor(sy)), Y1 = Math.min(H, Math.ceil(sy + c.sh * s));
      for (let Y = Y0; Y < Y1; Y++) {
        const v = Math.floor((Y + 0.5 - sy) / s);
        if (v < 0 || v >= c.sh) continue;
        const srow = v * c.sw, row = Y * W;
        for (let X = X0; X < X1; X++) {
          const u = Math.floor((X + 0.5 - sx) / s);
          if (u < 0 || u >= c.sw) continue;
          const col = c.sprite[srow + u];
          if (col !== 0) px[row + X] = col;
        }
      }
    }
    return { fx: (X - ix) * s, fy: (Y - iy) * s };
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
