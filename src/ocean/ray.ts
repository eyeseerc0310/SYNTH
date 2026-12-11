// ray.ts — SHALLOWS's stingrays (the Stingray layer). A small blue-spotted
// ray lies buried in the sand: you see only a faint outline of it, its eyes
// and the holes behind them. When a turtle comes near, or your finger, or the
// octopus swimming by, it lifts off in a puff of sand (with a low whoosh),
// glides away low over the sand, its wing edges rippling, then settles
// somewhere else in another puff and shuffles itself back under. Now and then
// it moves by itself.
//
// Turned up, one glides in from the edge and buries itself; past about 60, a
// second. Turned down, they lift off and glide away off the screen.
//
// It's drawn on the water, under the kelp and everything that swims higher.

import type { Palette, RGB } from './palettes';
import type { Surface } from './creatures';
import { BAYER, hash } from '../shared/noise';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const mixC = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const light = (c: RGB, k: number): RGB => (k > 0 ? mixC(c, [255, 255, 255], k) : mixC(c, [0, 0, 0], -k));
/** Half the length of its body (px); the tail is half again as long as the body. */
const S = 6;
const TAIL = 1.5;
/** How fast it glides (px/s); frightened, it dashes off faster for a moment. */
const CRUISE = 19;
const DASH = 16;
/** How far its wings reach out to each side (in half-lengths), and where along it they reach furthest. */
const WING = 1.25;
const TIP = 0.08;
const MARGIN = 22;

/** Something it keeps clear of: where it is, and how near is too near (px). */
export interface Threat { x: number; y: number; r: number }

interface Ray {
  x: number; y: number;
  a: number;          // which way it faces
  sp: number;         // px/s
  tx: number; ty: number; // where it'll settle (or, leaving, the way off the screen)
  way: { x: number; y: number }[]; // where it'll glide by on the way (a cruise round the sea)
  swim: boolean;
  bury: number;       // 0 out … 1 under the sand
  lift: number;       // 0 on the sand … 1 gliding
  ph: number;         // the wave running down its wings
  calm: number;       // seconds till it'll flee again
  dash: number;       // seconds of dashing off left
  idle: number;       // seconds till it moves by itself
  leave: boolean;     // going off the screen (its slider went down)
  seed: number;       // its spots
  curl: number;       // which way its tail lies on the sand
}

interface Grain { x: number; y: number; vx: number; vy: number; life: number; max: number }
interface Cloud { x: number; y: number; life: number; max: number; r: number }
/** The dent it leaves in the sand where it lay, filling in. */
interface Mark { x: number; y: number; a: number; life: number; max: number }

export class Rays {
  private rays: Ray[] = [];
  /** Where one lay till lately (so another doesn't settle right back there), and when it left. */
  private recent: { x: number; y: number; t: number }[] = [];
  private now = 0;
  private grains: Grain[] = [];
  private clouds: Cloud[] = [];
  private marks: Mark[] = [];
  private W = 0;
  private H = 0;
  /** It lifted off (`lift` true) or settled, at x: for its sound. */
  onSound?: (x: number, lift: boolean, vel: number) => void;

  /** How far (px) from (x, y) to the nearest thing lying on the sand: it buries itself only where there's room. */
  clear?: (x: number, y: number) => number;

  resize(sx: number, sy: number): void {
    for (const o of [...this.rays, ...this.grains, ...this.clouds, ...this.marks, ...this.recent]) { o.x *= sx; o.y *= sy; }
    for (const r of this.rays) { r.tx *= sx; r.ty *= sy; for (const w of r.way) { w.x *= sx; w.y *= sy; } }
  }

  /**
   * Somewhere to settle, anywhere on the open sand: room for it, away from
   * the other rays and from where one lay lately. For `r` on the move: not
   * too near where it is; and if something frightened it (`from`), away from
   * that (never toward it or past it). A few dozen places tried, the best
   * kept; if none will do (a crowded sea), the rules loosen.
   */
  private pick(r: Ray | null, from: { x: number; y: number } | null): { x: number; y: number } {
    const { W, H } = this, mx = Math.max(14, W * 0.06), y0 = Math.max(14, H * 0.1), y1 = H * 0.86; // (clear of the edges, the back button and the bottom bar)
    const others = this.rays.filter(q => q !== r && !q.leave);
    const trip0 = rnd(70, 170);
    let best: { x: number; y: number } | null = null, bestS = -Infinity;
    for (const strict of [true, false]) {
      for (let tries = 0; tries < 90; tries++) {
        const x = mx + Math.random() * Math.max(1, W - 2 * mx), y = y0 + Math.random() * Math.max(1, y1 - y0);
        const room = this.clear ? this.clear(x, y) : 99;
        const crowd = Math.min(999, ...others.map(q => Math.min(Math.hypot(q.tx - x, q.ty - y), Math.hypot(q.x - x, q.y - y))));
        const old = Math.min(999, ...this.recent.map(m => Math.hypot(m.x - x, m.y - y)));
        if (strict && (room < 9 || crowd < 36 || old < 30)) continue;
        let s = Math.min(room, 20) * 0.6 + Math.min(crowd, 90) * 0.2 + Math.min(old, 60) * 0.3 + rnd(0, 14);
        if (r) {
          const trip = Math.hypot(x - r.x, y - r.y);
          if (strict && trip < 45) continue;
          if (from) {
            const dFrom = Math.hypot(x - from.x, y - from.y), dNow = Math.hypot(r.x - from.x, r.y - from.y);
            if (strict && dFrom < dNow + 20) continue;
            s += Math.min(dFrom, 130) * 0.5 - Math.abs(trip - 95) * 0.45; // (well away, but not right across the sea)
          } else s -= Math.abs(trip - trip0) * 0.3;
        }
        if (s > bestS) { bestS = s; best = { x, y }; }
      }
      if (best) break;
    }
    return best ?? { x: W / 2, y: H / 2 };
  }

  /** The nearest way off the screen from (x, y). */
  private edge(x: number, y: number): { x: number; y: number } {
    const { W, H } = this, m = MARGIN;
    const opts = [{ x: -m, y, d: x }, { x: W + m, y, d: W - x }, { x, y: -m, d: y }, { x, y: H + m, d: H - y }];
    return opts.reduce((p, q) => (q.d < p.d ? q : p));
  }

  /** Off it goes: to a patch of sand well away from `from` (if anything frightened it), or to the screen's edge. */
  private go(r: Ray, from: { x: number; y: number } | null, vel: number): void {
    if (!r.swim) {
      this.puff(r.x, r.y, vel);
      if (r.bury > 0.5) this.marks.push({ x: r.x, y: r.y, a: r.a, life: 0, max: 7 });
      this.recent.push({ x: r.x, y: r.y, t: this.now });
      this.onSound?.(r.x, true, vel);
    }
    r.swim = true;
    r.sp = Math.max(r.sp, from ? 12 : 4);    // (frightened, it's off at once)
    if (from) r.dash = 1.1;
    r.calm = 4;
    r.way = [];
    if (r.leave) { const e = this.edge(r.x, r.y); r.tx = e.x; r.ty = e.y; return; }
    const p = this.pick(r, from);
    r.tx = p.x; r.ty = p.y;
    // moving by itself, it often takes the long way: a cruise out over the sea first, curving round
    if (!from && Math.random() < 0.55) {
      const { W, H } = this, mx = (r.x + p.x) / 2, my = (r.y + p.y) / 2, d = Math.hypot(p.x - r.x, p.y - r.y) || 1;
      const off = (Math.random() < 0.5 ? -1 : 1) * rnd(0.35, 0.8) * Math.max(50, d);
      r.way.push({ x: Math.max(16, Math.min(W - 16, mx - ((p.y - r.y) / d) * off)), y: Math.max(16, Math.min(H - 16, my + ((p.x - r.x) / d) * off)) });
    }
  }

  /** A puff of sand at (x, y): a cloud spreading out, and grains thrown up that settle. */
  private puff(x: number, y: number, vel: number): void {
    this.clouds.push({ x, y, life: 0, max: 1.6 + vel * 1.0, r: S * (1.8 + 0.8 * vel) });
    const n = Math.round(12 + 14 * vel);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, d = S * rnd(0.6, 1.1), v = rnd(5, 14) * (0.5 + 0.5 * vel);
      this.grains.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.9, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: rnd(0.7, 1.6) });
    }
  }

  /**
   * `amount`: the slider (0–1). `threats`: what makes one that's on the sand
   * lift off (a turtle, a touch, the octopus swimming by).
   */
  update(dt: number, amount: number, W: number, H: number, threats: Threat[], flowX: number, flowY: number): void {
    const k = (tc: number) => 1 - Math.exp(-dt / tc);
    this.W = W; this.H = H;
    if (W < 40 || H < 40) return;
    this.now += dt;
    this.recent = this.recent.filter(m => this.now - m.t < 25);
    // as many as the slider asks: one comes in from the nearest edge to somewhere on the open sand; one too many leaves
    const want = amount > 0.6 ? 2 : amount > 0.04 ? 1 : 0;
    const here = this.rays.filter(r => !r.leave);
    if (here.length < want) {
      const p = this.pick(null, null), e = this.edge(p.x, p.y);
      this.rays.push({ x: e.x, y: e.y, a: Math.atan2(p.y - e.y, p.x - e.x), sp: CRUISE, tx: p.x, ty: p.y, way: [], swim: true, bury: 0, lift: 1,
        ph: rnd(0, 6), calm: 2, dash: 0, idle: rnd(20, 45), leave: false, seed: Math.floor(rnd(1, 999)), curl: rnd(-1, 1) });
    } else if (here.length > want) {
      const r = here[here.length - 1];
      r.leave = true;
      this.go(r, null, 0.6);
    }

    for (const r of this.rays) {
      r.calm = Math.max(0, r.calm - dt);
      r.dash = Math.max(0, r.dash - dt);
      if (!r.swim) {
        // on the sand: it shuffles itself under, and waits
        r.bury += (1 - r.bury) * k(0.9);
        r.lift += (0 - r.lift) * k(0.25);
        r.sp = 0;
        r.idle -= dt;
        const t = r.calm > 0 ? undefined : threats.find(q => Math.hypot(q.x - r.x, q.y - r.y) < q.r);
        if (t) this.go(r, t, 1);
        else if (r.idle <= 0) { r.idle = rnd(25, 60); this.go(r, null, 0.55); }
        continue;
      }
      // gliding: up off the sand, turning toward where it's going (by way of any place on its cruise), slowing as it gets there
      r.bury += (0 - r.bury) * k(0.12);
      if (r.way.length && Math.hypot(r.way[0].x - r.x, r.way[0].y - r.y) < 12) r.way.shift();
      const goal = r.way[0] ?? { x: r.tx, y: r.ty }, cruising = r.way.length > 0;
      const dx = goal.x - r.x, dy = goal.y - r.y, d = Math.hypot(dx, dy);
      let turn = Math.atan2(dy, dx) - r.a;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      r.a += Math.max(-dt * 2.6, Math.min(dt * 2.6, turn));
      const facing = Math.max(0, Math.cos(turn));          // (it turns before it sets off properly)
      const want = Math.min(CRUISE + DASH * Math.min(1, r.dash / 0.5), r.leave || cruising ? 99 : d * 0.8 + 1);
      r.sp += (want * (0.35 + 0.65 * facing) - r.sp) * k(r.dash > 0 ? 0.25 : 0.6);
      r.lift += ((r.leave || cruising || d > 12 ? 1 : d / 12) - r.lift) * k(0.35);
      r.x += Math.cos(r.a) * r.sp * dt + flowX * 0.08 * dt;
      r.y += Math.sin(r.a) * r.sp * dt + flowY * 0.08 * dt;
      r.ph += dt * (2.4 + r.sp * 0.16);
      if (!r.leave && !cruising && d < 1.5 && r.sp < 4) {
        // there: it settles in a puff of sand, and shuffles under
        r.swim = false;
        r.x = r.tx; r.y = r.ty;
        r.calm = 3;
        r.idle = rnd(25, 60);
        r.curl = rnd(-1, 1);
        this.puff(r.x, r.y, 0.6);
        this.onSound?.(r.x, false, 0.8);
      }
    }
    this.rays = this.rays.filter(r => !(r.leave && (r.x < -MARGIN * 1.5 || r.y < -MARGIN * 1.5 || r.x > W + MARGIN * 1.5 || r.y > H + MARGIN * 1.5)));

    for (const g of this.grains) {
      g.life += dt;
      const drag = Math.exp(-dt * 3);
      g.vx = g.vx * drag + flowX * 0.1 * (1 - drag);
      g.vy = g.vy * drag + flowY * 0.1 * (1 - drag);
      g.x += g.vx * dt; g.y += g.vy * dt;
    }
    this.grains = this.grains.filter(g => g.life < g.max);
    for (const c of this.clouds) { c.life += dt; c.x += flowX * 0.06 * dt; c.y += flowY * 0.06 * dt; }
    this.clouds = this.clouds.filter(c => c.life < c.max);
    for (const m of this.marks) m.life += dt;
    this.marks = this.marks.filter(m => m.life < m.max);
  }

  /**
   * Its outline, seen from above: u along it (head at +), v out to the side,
   * both in half-lengths. A rounded diamond, wider than long, its wings
   * reaching furthest a little ahead of its middle; two small
   * fins at the back; a long tail that tapers. When it swims a wave runs down
   * the edges of its wings. Returns how far inside (px), and which part.
   */
  private static shape(u: number, v: number, r: Ray): { m: number; part: 0 | 1 | 2 } {
    const av = Math.abs(v);
    let m = -9, part: 0 | 1 | 2 = 0;
    if (u > -1 && u < 1) {
      const side = (q: number, p: number) => WING * Math.pow(Math.max(0, 1 - Math.pow(q, p)), 1 / p);
      let w = u > TIP ? side((u - TIP) / (1 - TIP), 1.75) : side((TIP - u) / (1 + TIP), 1.55);
      w += 0.09 * r.lift * Math.sin(r.ph - 2.6 * u) * (w / WING);
      m = (w - av) * S;
    }
    // the little fins behind
    const pf = (0.17 - Math.hypot(u + 0.95, av - 0.2)) * S;
    if (pf > m) { m = pf; part = 1; }
    // the tail: its root thick, tapering to a point; lying a little curled on the sand, swaying as it swims
    const s = -0.92 - u;
    if (s > 0 && s < TAIL) {
      const off = r.curl * 0.12 * s * s * (1 - r.lift) + 0.14 * s * Math.sin(r.ph * 0.8 - 2.4 * s) * r.lift;
      const tw = Math.max(0.5 / S, 0.15 * (1 - s / TAIL));
      const tm = (tw - Math.abs(v - off)) * S;
      if (tm > m) { m = tm; part = 2; }
    }
    return { m, part };
  }

  draw(s: Surface, pal: Palette): void {
    const [back, spot, dark] = pal.ray;
    const sand = pal.ramp[7], sand2 = pal.ramp[8];
    const night = pal.bio > 0.5;
    // where one lay: a shallow dent in the sand, its shape, filling in
    for (const mk of this.marks) {
      const fade = 1 - mk.life / mk.max, ca = Math.cos(mk.a), sa = Math.sin(mk.a), R = Math.ceil(S * WING) + 1;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const u = (dx * ca + dy * sa) / S, v = (-dx * sa + dy * ca) / S;
        const q = (u / 0.95) ** 2 + (v / (WING * 0.85)) ** 2;
        if (q > 1) continue;
        const x = Math.floor(mk.x) + dx, y = Math.floor(mk.y) + dy;
        if (BAYER[((y & 3) << 2) | (x & 3)] < fade * 1.2) s.darken(x, y, 1 - (q > 0.6 ? 0.12 : 0.07) * fade);
      }
    }
    for (const r of this.rays) {
      const ca = Math.cos(r.a), sa = Math.sin(r.a);
      const R = Math.ceil(S * Math.max(WING + 0.15, 1 + TAIL + 0.3)) + 1;
      const cx = Math.floor(r.x), cy = Math.floor(r.y);
      const at = (px: number, py: number) => {
        const dx = px + 0.5 - r.x, dy = py + 0.5 - r.y;
        return Rays.shape((dx * ca + dy * sa) / S, (-dx * sa + dy * ca) / S, r);
      };
      // its shadow, gliding: further off the higher it is
      if (r.lift > 0.05) {
        // (just above the sand: close under it, soft at its edge)
        const ox = Math.round(1 + 2.5 * r.lift), oy = Math.round(2 + 3 * r.lift);
        for (let py = cy - R; py <= cy + R; py++) for (let px = cx - R; px <= cx + R; px++) {
          const q = at(px, py);
          if (q.m <= 0 || q.part === 2) continue;
          if (q.m > 1.2) s.darken(px + ox, py + oy, 1 - 0.17 * r.lift);
          else if (((px + py) & 1) === 0) s.darken(px + ox, py + oy, 1 - 0.12 * r.lift);
        }
      }
      const b = r.bury;
      for (let py = cy - R; py <= cy + R; py++) {
        for (let px = cx - R; px <= cx + R; px++) {
          const q = at(px, py);
          if (q.m <= 0) continue;
          const rim = at(px - 1, py).m <= 0 || at(px + 1, py).m <= 0 || at(px, py - 1).m <= 0 || at(px, py + 1).m <= 0;
          const dx = px + 0.5 - r.x, dy = py + 0.5 - r.y;
          const u = (dx * ca + dy * sa) / S, v = (-dx * sa + dy * ca) / S;
          if (q.part === 2) {
            // the tail: dark, paler at its root; under the sand, just a faint line
            const tip = Math.min(1, (-0.92 - u) / TAIL);
            const c = rim ? mixC(dark, [0, 0, 0], 0.25) : mixC(mixC(back, dark, 0.55), dark, tip);
            s.blend(px, py, c, (1 - 0.72 * b) * (rim ? 1 : 0.95));
            continue;
          }
          // the back: lit from the top left, a little paler down the middle; when it swims, the wave on its wings catches the light
          const lit = -(dx + dy) / (S * 1.6) * 0.16 + (Math.abs(v) < 0.42 && u > -0.7 && u < 0.7 ? 0.05 : 0)
            + 0.1 * r.lift * Math.sin(r.ph - 2.6 * u) * Math.min(1, Math.abs(v) * 1.4);
          let c = light(back, lit);
          if (q.part === 1) c = light(back, -0.12);
          // blue spots, small and apart, going where it goes (none on its edge): one in some of the cells of a grid on its back
          let sp = false;
          if (!rim && q.m > 1.1 && q.part === 0) {
            const gx = u * S / 2.6 + 20, gy = v * S / 2.6 + 20, ix = Math.floor(gx), iy = Math.floor(gy);
            sp = hash(ix, iy, r.seed) > 0.4 && Math.hypot(gx - ix - (0.25 + 0.5 * hash(ix, iy, r.seed + 1)), gy - iy - (0.25 + 0.5 * hash(ix, iy, r.seed + 2))) * 2.6 < 0.62;
          }
          if (sp) c = night ? mixC(spot, [255, 255, 255], 0.15) : spot;
          if (rim) {
            // its edge: dark when it's out; under the sand, a faint, broken line in the sand
            s.blend(px, py, mixC(c, dark, 0.6), 1 - 0.8 * b);
            if (b > 0.05 && hash(px, py, 31 + r.seed) > 0.3) s.darken(px, py, 1 - 0.13 * b);
            continue;
          }
          s.blend(px, py, c, (1 - 0.86 * b) * (sp ? 1 - 0.12 * b : 1));
          // sand lying on it
          if (b > 0.3 && hash(px, py, 77 + r.seed) < 0.3 * b) s.blend(px, py, sand, 0.5 * b);
        }
      }
      // its eyes, and the holes behind them: they stay out of the sand
      const dot = (u: number, v: number) => [Math.floor(r.x + (u * ca - v * sa) * S), Math.floor(r.y + (u * sa + v * ca) * S)] as const;
      for (const side of [-1, 1]) {
        const [ex, ey] = dot(0.4, 0.3 * side);
        s.blend(ex, ey, mixC(dark, [0, 0, 0], 0.45), 1);
        const [lx, ly] = dot(0.4 + 0.9 / S, 0.3 * side);   // the bump of the eye, catching the light
        if (lx !== ex || ly !== ey) s.blend(lx, ly, light(back, 0.22), 0.8 - 0.3 * b);
        const [hx, hy] = dot(0.4 - 1.2 / S, 0.34 * side);
        if (hx !== ex || hy !== ey) s.blend(hx, hy, mixC(dark, back, 0.25), 0.85 - 0.25 * b);
      }
    }
    // the puffs of sand: a cloud spreading and thinning, over the sand and the ray, and grains settling out of it
    for (const c of this.clouds) {
      const e = c.life / c.max, R = c.r * (0.6 + 0.6 * Math.sqrt(e)), Rc = Math.ceil(R);
      const fade = Math.min(1, c.life * 8) * (1 - e) * (1 - e);
      const cx = Math.floor(c.x), cy = Math.floor(c.y);
      for (let dy = -Rc; dy <= Rc; dy++) for (let dx = -Rc; dx <= Rc; dx++) {
        const d2 = (dx * dx + dy * dy) / (R * R);
        if (d2 > 1) continue;
        const a = fade * (1 - d2);
        const x = cx + dx, y = cy + dy;
        if (BAYER[((y & 3) << 2) | (x & 3)] < a * 1.4) s.blend(x, y, sand2, 0.6 * a + 0.2);
      }
    }
    for (const g of this.grains) {
      const a = Math.min(1, g.life * 10) * (1 - g.life / g.max);
      s.blend(g.x, g.y, g.life < g.max * 0.4 ? sand2 : sand, 0.85 * a);
    }
  }

  /** What they're doing (for tests). */
  get state(): { x: number; y: number; swim: boolean; bury: number; leave: boolean; tx: number; ty: number }[] {
    return this.rays.map(r => ({ x: Math.round(r.x), y: Math.round(r.y), swim: r.swim, bury: +r.bury.toFixed(2), leave: r.leave, tx: Math.round(r.tx), ty: Math.round(r.ty) }));
  }
  /** For tests: the first one moves now. */
  goNow(): void { const r = this.rays.find(q => !q.swim && !q.leave); if (r) this.go(r, null, 0.6); }
}
