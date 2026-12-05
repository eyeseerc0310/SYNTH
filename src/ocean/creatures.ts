// creatures.ts — the life on the sea floor and in the water: coral, plants,
// three schools of fish, a sea turtle, crabs, starfish and shells.
//
// GROWING. Each thing has a place in a queue (its "order"). As its layer turns
// up, more of the queue comes to life, and each one grows over several
// seconds: coral spreads out from its base branch by branch, plants sprout and
// lengthen, fish swim in from the edge of the screen and join their school.
// Turn a layer down and they shrink back, or swim away.
//
// Positions are kept as fractions of the screen (plus offsets in scene units),
// so a resize or a pixel-size change keeps everything in the same place.

import { smooth } from './tide';
import { shade, type Palette, type RGB } from './palettes';
import { POKE, type Mix } from './life';

/** What the creatures draw onto. */
export interface Surface {
  W: number;
  H: number;
  U: number;
  blend(x: number, y: number, c: RGB, a: number): void;
  add(x: number, y: number, c: RGB, a: number): void;
  darken(x: number, y: number, k: number): void;
  depthAt(x: number, y: number): number;
}

export interface Rock { u: number; v: number; r: number }

export interface LifeFrame {
  t: number;
  dt: number;
  I: number;
  amt: Mix;          // how much of each layer (smoothed)
  pal: Palette;
  level: number;     // loudness 0–1
  flowX: number;     // the current, px/s
  flowY: number;
  gustX: number;     // a gust's push (0–1 each way)
  gustY: number;
  sway: number;      // how much plants sway (waves)
  waveSpeed: number;
}

export interface Scare { x: number; y: number; s: number }
/** Food on the water (flakes you dropped): the fish come for it. taken: a fish is going for it; eaten / gone: off the water. */
export interface Food { x: number; y: number; taken?: boolean; eaten?: boolean; gone?: boolean }

interface Anchor { u: number; v: number; ox: number; oy: number; x: number; y: number }
type CoralKind = 'branch' | 'brain' | 'fan' | 'table' | 'tube' | 'anemone';
interface CoralPt { dx: number; dy: number; b: number; c: number } // b: when it appears (0–1 of growth); c: 0 base, 1 light, 2 dark, 3 tip
interface Coral extends Anchor { kind: CoralKind; col: number; order: number; g: number; pts: CoralPt[]; rot: number }
type PlantKind = 'weed' | 'grass' | 'kelp';
interface Blade { dx: number; dy: number; len: number; ph: number; ang: number }
interface Plant extends Anchor { kind: PlantKind; order: number; g: number; blades: Blade[] }
interface Fish { x: number; y: number; vx: number; vy: number; ph: number; flash: number; out: boolean; col: number; prey?: Food | null }
interface School { kind: 0 | 1 | 2; max: number; start: number; fish: Fish[]; seed: number; ox: number; oy: number; dart: number; lastPluck: number; spawnT: number }
interface Turtle { x: number; y: number; a: number; ph: number; out: boolean; flee?: number; fleeA?: number }
interface Crab { home: number; x: number; y: number; dir: number; walk: number; pause: number; ph: number; vis: number; on: boolean }
interface Detail extends Anchor { kind: 'star' | 'shell'; rot: number; order: number; vis: number }

const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export class Life {
  coral: Coral[] = [];
  plants: Plant[] = [];
  schools: School[] = [];
  turtles: Turtle[] = [];
  crabs: Crab[] = [];
  details: Detail[] = [];
  private r: () => number;
  private rocks: Rock[] = [];

  constructor(rand: () => number) { this.r = rand; }

  // ---------- setting up ----------

  layout(rocks: Rock[]): void {
    const r = this.r;
    this.rocks = rocks;
    // coral: reefs around the rocks first (spreading to every rock in turn), then patches on the sand
    const kinds: CoralKind[] = ['branch', 'brain', 'fan', 'table', 'tube', 'anemone', 'branch', 'brain', 'fan', 'tube', 'branch', 'anemone'];
    const kind = (i: number) => kinds[(i * 5 + Math.floor(r() * 3)) % kinds.length];
    const spots: { u: number; v: number; ox: number; oy: number }[] = [];
    for (let ring = 0; ring < 5; ring++) {
      for (const rock of rocks) {
        const a = r() * TAU, d = rock.r * (0.5 + ring * 0.28 + r() * 0.4);
        spots.push({ u: rock.u, v: rock.v, ox: Math.cos(a) * d, oy: Math.sin(a) * d });
      }
    }
    for (let p = 0; p < 4; p++) {
      const pu = 0.08 + r() * 0.84, pv = 0.1 + r() * 0.8;
      for (let k = 0; k < 3; k++) spots.push({ u: pu, v: pv, ox: (r() - 0.5) * 0.06, oy: (r() - 0.5) * 0.05 });
    }
    this.coral = spots.map((sp, i) => {
      const kd = kind(i);
      return { kind: kd, col: Math.floor(r() * 5), order: (i + r() * 0.8) / spots.length, g: 0, rot: r() * TAU, pts: this.shape(kd), ...sp, x: 0, y: 0 };
    });
    // plants: seagrass meadows first, then seaweed by the rocks, then tall kelp
    this.plants = [];
    for (let i = 0; i < 16; i++) {
      const blades = Array.from({ length: 12 + Math.floor(r() * 13) }, () => ({ dx: (r() - 0.5) * 14, dy: (r() - 0.5) * 10, len: 3 + r() * 4, ph: r() * TAU, ang: r() * TAU }));
      this.plants.push({ kind: 'grass', order: r() * 0.45, g: 0, blades, u: 0.05 + r() * 0.9, v: 0.06 + r() * 0.88, ox: 0, oy: 0, x: 0, y: 0 });
    }
    for (let i = 0; i < 16; i++) {
      const rock = rocks[i % rocks.length];
      const loose = i >= 10;
      const a = r() * TAU;
      const blades = Array.from({ length: 3 + Math.floor(r() * 4) }, (_, k) => ({ dx: k - 1.5, dy: k % 2, len: 7 + r() * 8, ph: r() * TAU, ang: r() * TAU }));
      this.plants.push({ kind: 'weed', order: 0.12 + r() * 0.6, g: 0, blades, u: loose ? r() : rock.u, v: loose ? r() : rock.v, ox: loose ? 0 : Math.cos(a) * rock.r * 1.5, oy: loose ? 0 : Math.sin(a) * rock.r * 1.6, x: 0, y: 0 });
    }
    for (let i = 0; i < 8; i++) {
      const blades = Array.from({ length: 2 + Math.floor(r() * 3) }, (_, k) => ({ dx: k * 2 - 2, dy: (k % 2) * 2, len: 16 + r() * 16, ph: r() * TAU, ang: r() * TAU }));
      this.plants.push({ kind: 'kelp', order: 0.45 + r() * 0.55, g: 0, blades, u: 0.08 + r() * 0.84, v: 0.08 + r() * 0.84, ox: 0, oy: 0, x: 0, y: 0 });
    }
    this.plants.sort((a, b) => a.order - b.order);
    this.plants.forEach((p, i) => { p.order = i / this.plants.length; });
    this.schools = [
      { kind: 0, max: 34, start: 0, fish: [], seed: 1, ox: 0, oy: 0, dart: 0, lastPluck: -9, spawnT: 0 },
      { kind: 1, max: 12, start: 0.28, fish: [], seed: 2.7, ox: 0, oy: 0, dart: 0, lastPluck: -9, spawnT: 0 },
      { kind: 2, max: 40, start: 0.5, fish: [], seed: 4.4, ox: 0, oy: 0, dart: 0, lastPluck: -9, spawnT: 0 },
    ];
    this.crabs = Array.from({ length: 3 }, (_, i) => ({ home: i % rocks.length, x: 0, y: 0, dir: 1, walk: 0, pause: 1, ph: 0, vis: 0, on: false }));
    this.details = [
      ...Array.from({ length: 4 }, () => ({ kind: 'star' as const, rot: r(), order: r(), vis: 0, u: 0.06 + r() * 0.88, v: 0.08 + r() * 0.84, ox: 0, oy: 0, x: 0, y: 0 })),
      ...Array.from({ length: 9 }, () => ({ kind: 'shell' as const, rot: r(), order: r(), vis: 0, u: r(), v: r(), ox: 0, oy: 0, x: 0, y: 0 })),
    ];
  }

  /** A coral head's pixels, each with the moment (0–1 of its growth) it appears. */
  private shape(kind: CoralKind): CoralPt[] {
    const r = this.r;
    const pts: CoralPt[] = [];
    const seen = new Set<string>();
    const put = (dx: number, dy: number, b: number, c: number) => {
      const k = `${Math.round(dx)},${Math.round(dy)}`;
      if (seen.has(k)) return;
      seen.add(k);
      pts.push({ dx: Math.round(dx), dy: Math.round(dy), b: clamp01(b), c });
    };
    if (kind === 'branch') {
      // staghorn: a trunk that forks, and forks again
      const segs: [number, number, number, number, number, number][] = []; // x, y, angle, length, depth, distance so far
      const grow = (x: number, y: number, a: number, len: number, depth: number, dist: number) => {
        segs.push([x, y, a, len, depth, dist]);
        const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
        if (depth < 3) {
          grow(ex, ey, a - 0.45 - r() * 0.3, len * (0.62 + r() * 0.15), depth + 1, dist + len);
          grow(ex, ey, a + 0.45 + r() * 0.3, len * (0.62 + r() * 0.15), depth + 1, dist + len);
        }
      };
      const a0 = r() * TAU;
      grow(0, 0, a0, 6 + r() * 3, 0, 0);
      grow(0, 0, a0 + Math.PI + (r() - 0.5), 4.5 + r() * 2.5, 1, 0);
      const maxD = Math.max(...segs.map(s => s[5] + s[3]));
      for (const [x, y, a, len, depth, dist] of segs) {
        for (let k = 0; k <= len; k += 0.6) {
          const px = x + Math.cos(a) * k, py = y + Math.sin(a) * k;
          const tip = depth === 3 && k > len - 1;
          put(px, py, (dist + k) / maxD, tip ? 3 : depth === 0 ? 2 : k / len > 0.5 ? 1 : 0);
          if (depth < 2) put(px - Math.sin(a), py + Math.cos(a), (dist + k) / maxD, depth === 0 ? 2 : 0); // thicker near the base
        }
      }
    } else if (kind === 'brain') {
      const R = 4.5 + r() * 2.5;
      for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) {
        const d = Math.hypot(dx, dy * 1.1);
        if (d > R + Math.sin(Math.atan2(dy, dx) * 3) * 0.5) continue;
        const maze = Math.sin(dx * 1.9 + Math.sin(dy * 1.4) * 2.2) > 0.2;
        put(dx, dy, d / R, d > R - 1 ? 2 : maze ? 1 : 0);
      }
    } else if (kind === 'fan') {
      // sea fan: ribs spreading from a base, joined by a lattice
      const a0 = r() * TAU, n = 9, len = 10 + r() * 4;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / (n - 1) - 0.5) * 1.7;
        for (let k = 0; k <= len; k += 0.6) put(Math.cos(a) * k, Math.sin(a) * k, k / len, k > len - 1 ? 3 : 0);
      }
      for (const rad of [3.5, 6.5, 9, len - 0.5]) {
        for (let a = a0 - 0.85; a <= a0 + 0.85; a += 0.5 / rad) put(Math.cos(a) * rad, Math.sin(a) * rad, rad / len, 1);
      }
    } else if (kind === 'table') {
      const rx = 6.5 + r() * 2.5, ry = 4.5 + r() * 2, rot = r() * TAU;
      for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
        const u = dx * Math.cos(rot) + dy * Math.sin(rot), v = -dx * Math.sin(rot) + dy * Math.cos(rot);
        const d = Math.hypot(u / rx, v / ry);
        if (d > 1) continue;
        const ray = Math.abs(Math.sin(Math.atan2(v, u) * 5)) < 0.25;
        put(dx, dy, d, d > 0.82 ? 2 : ray ? 1 : 0);
      }
    } else if (kind === 'tube') {
      const n = 4 + Math.floor(r() * 4);
      for (let i = 0; i < n; i++) {
        const cx = (r() - 0.5) * 10, cy = (r() - 0.5) * 8, rr = 1.6 + r() * 0.8;
        for (let a = 0; a < TAU; a += 0.4) put(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, i / n, a < Math.PI ? 1 : 0);
        put(cx, cy, i / n + 0.05, 2);
        put(cx + 1, cy, i / n + 0.05, 2);
      }
    } else {
      // anemone: just its foot here; the tentacles are drawn live (they sway)
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(dx, dy, 0, dx || dy ? 0 : 2);
    }
    return pts;
  }

  /** New size: turn every anchor into pixels, and move swimmers with the screen. */
  resize(s: Surface, sx: number, sy: number): void {
    const place = (a: Anchor) => { a.x = a.u * s.W + a.ox * s.U; a.y = a.v * s.H + a.oy * s.U; };
    this.coral.forEach(place);
    this.plants.forEach(place);
    this.details.forEach(place);
    for (const sc of this.schools) for (const f of sc.fish) { f.x *= sx; f.y *= sy; }
    for (const t of this.turtles) { t.x *= sx; t.y *= sy; }
    for (const c of this.crabs) { c.x *= sx; c.y *= sy; }
  }

  // ---------- reacting ----------

  /** A school turns (and plays its notes): it heads somewhere new, a fish flashes. */
  pluck(school: number, vel: number, t: number, W: number, H: number): void {
    const sc = this.schools[school];
    if (!sc || !sc.fish.length) return;
    if (t - sc.lastPluck > 0.6) {
      sc.ox = (this.r() - 0.5) * W * 0.6;
      sc.oy = (this.r() - 0.5) * H * 0.6;
      sc.dart = 1;
    }
    sc.lastPluck = t;
    const f = sc.fish[Math.floor(this.r() * sc.fish.length)];
    f.flash = Math.max(f.flash, 0.5 + vel * 0.5);
  }

  /**
   * The creatures you could be touching at (x, y): each is offered with its
   * kind, which one it is, where it is and its size (the scene keeps the nearest).
   */
  hits(offer: (kind: number, who: number, x: number, y: number, size: number) => void): void {
    this.coral.forEach((c, i) => { if (c.g > 0.4) offer(POKE.coral, i, c.x, c.y, 4); });
    this.turtles.forEach((t, i) => { if (!t.out) offer(POKE.turtle, i, t.x, t.y, 6); });
    this.crabs.forEach((c, i) => { if (c.on && c.vis > 0.5) offer(POKE.crab, i, c.x, c.y, 3); });
    this.details.forEach((d, i) => { if (d.vis > 0.5) offer(POKE.star, i, d.x, d.y, 2); });
    this.schools.forEach((sc, i) => { for (const p of sc.fish) if (!p.out) offer(POKE.fish, i, p.x, p.y, 1); });
  }

  /** A crab or a turtle you touched hurries away from (x, y). */
  poke(kind: number, who: number, x: number, y: number): void {
    if (kind === POKE.crab) {
      const c = this.crabs[who];
      if (!c) return;
      c.dir = Math.sign(c.x - x) || 1;
      c.walk = 1 + this.r() * 0.6;
      c.pause = 0;
    } else if (kind === POKE.turtle) {
      const t = this.turtles[who];
      if (!t) return;
      t.fleeA = Math.atan2(t.y - y, t.x - x);
      t.flee = 1;
    }
  }

  /**
   * A fish goes for a flake: of the flakes near (x, y) that nobody's after,
   * the one with a free fish closest to it. That fish flashes and darts to
   * it, and takes it when it gets there (the flake is then marked eaten).
   * False if there's no flake or no fish.
   */
  eat(food: Food[], x: number, y: number): boolean {
    let bd = Infinity, who = null as Fish | null, what = null as Food | null;
    for (const near of [70, Infinity]) {
      for (const q of food) {
        if (q.taken || q.gone || Math.hypot(q.x - x, q.y - y) > near) continue;
        for (const sc of this.schools) for (const p of sc.fish) {
          if (p.out || p.prey) continue;
          const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
          if (d < bd) { bd = d; who = p; what = q; }
        }
      }
      if (who) break;
    }
    if (!who || !what) return false;
    who.flash = Math.max(who.flash, 0.8);
    who.prey = what;
    what.taken = true;
    return true;
  }

  /** Where a grown coral head is (bubbles rise from it), or null. */
  coralSpot(idx: number): { x: number; y: number } | null {
    const grown = this.coral.filter(c => c.g > 0.3);
    if (!grown.length) return null;
    const c = grown[idx % grown.length];
    return { x: c.x + (this.r() - 0.5) * 4, y: c.y + (this.r() - 0.5) * 4 };
  }

  /** A random grown plant (ambient bubbles before the sound starts), or null. */
  plantSpot(): { x: number; y: number } | null {
    const grown = this.plants.filter(p => p.g > 0.4);
    if (!grown.length) return null;
    const p = grown[Math.floor(this.r() * grown.length)];
    return { x: p.x, y: p.y };
  }

  // ---------- moving ----------

  update(f: LifeFrame, s: Surface, scares: Scare[], food: Food[] = []): void {
    const dt = Math.min(0.1, f.dt);
    const { W, H } = s;
    const r = this.r;
    const ease = (v: number, to: number, tc: number) => v + (to - v) * (1 - Math.exp(-dt / tc));
    const approach = (v: number, to: number, up: number, down: number) => (to > v ? Math.min(to, v + up * dt) : Math.max(to, v - down * dt));

    // coral and plants grow toward their share of the layer
    for (const c of this.coral) c.g = approach(c.g, clamp01((f.amt.coral * 1.15 - c.order) / 0.15), 0.1, 0.22);
    for (const p of this.plants) p.g = approach(p.g, clamp01((f.amt.plants * 1.15 - p.order) / 0.15), 0.16, 0.25);
    const life = Math.max(f.amt.coral, f.amt.plants);
    for (const d of this.details) d.vis = ease(d.vis, life * 1.2 > d.order + 0.1 ? 1 : 0, 2);

    // fish: each school wants a number of fish; newcomers swim in from the edge
    for (const sc of this.schools) {
      const want = Math.round(Math.pow(clamp01((f.amt.fish - sc.start) / (1 - sc.start)), 0.9) * sc.max);
      const here = sc.fish.filter(p => !p.out);
      sc.spawnT -= dt;
      if (here.length < want && sc.spawnT <= 0) {
        sc.spawnT = 0.12 + r() * 0.2;
        sc.fish.push(this.newcomer(sc, W, H));
      } else if (here.length > want && sc.spawnT <= 0) {
        sc.spawnT = 0.15;
        // the fish nearest an edge leaves first
        let best = here[0], bd = 1e9;
        for (const p of here) { const d = Math.min(p.x, W - p.x, p.y, H - p.y); if (d < bd) { bd = d; best = p; } }
        best.out = true;
      }
      this.moveSchool(sc, f, W, H, scares, food, dt);
    }

    // a sea turtle (or two) when the fish layer is high
    const turtles = (f.amt.fish > 0.6 ? 1 : 0) + (f.amt.fish > 0.92 ? 1 : 0);
    const staying = this.turtles.filter(t => !t.out);
    if (staying.length < turtles) this.turtles.push(this.newTurtle(W, H));
    else for (const t of staying.slice(turtles)) t.out = true;
    for (const t of this.turtles) {
      t.ph += dt * (t.out ? 3 : 1.4);
      t.a += Math.sin(f.t * 0.13 + t.ph * 0.1) * 0.12 * dt;
      if (t.out) { // leaving: turn toward the nearest edge and hurry
        const ex = t.x < W / 2 ? -1 : 1, ey = t.y < H / 2 ? -1 : 1;
        const want = Math.min(t.x, W - t.x) < Math.min(t.y, H - t.y) ? (ex < 0 ? Math.PI : 0) : ey < 0 ? -Math.PI / 2 : Math.PI / 2;
        t.a += Math.atan2(Math.sin(want - t.a), Math.cos(want - t.a)) * Math.min(1, dt * 1.5);
      }
      if (t.flee && t.fleeA !== undefined) { // touched: it turns away and paddles off, then calms down
        t.a += Math.atan2(Math.sin(t.fleeA - t.a), Math.cos(t.fleeA - t.a)) * Math.min(1, dt * 2 * t.flee);
        t.flee *= Math.exp(-dt / 2.5);
        if (t.flee < 0.05) t.flee = 0;
      }
      const sp = (5 + 2 * Math.max(0, Math.sin(t.ph))) * (t.out ? 3 : 1) * (1 + (t.flee ?? 0) * 1.5); // pushes with each stroke
      t.x += (Math.cos(t.a) * sp + f.flowX * 0.3) * dt;
      t.y += (Math.sin(t.a) * sp + f.flowY * 0.3) * dt;
      const m = 14;
      if (t.x < -m || t.x > W + m || t.y < -m || t.y > H + m) {
        if (t.out) t.x = NaN; // gone
        else Object.assign(t, this.newTurtle(W, H), { ph: t.ph });
      }
    }
    this.turtles = this.turtles.filter(t => !Number.isNaN(t.x));

    // crabs: scuttle sideways by their rocks, pause, scuttle again
    const crabs = (f.amt.coral > 0.35 ? 1 : 0) + (f.amt.coral > 0.6 ? 1 : 0) + (f.amt.coral > 0.85 ? 1 : 0);
    this.crabs.forEach((c, i) => {
      const on = i < crabs;
      if (on && !c.on) {
        const rock = this.rocks[c.home];
        const a = r() * TAU;
        c.x = rock.u * W + Math.cos(a) * rock.r * s.U * 1.2;
        c.y = rock.v * H + Math.sin(a) * rock.r * s.U * 1.2;
      }
      c.on = on;
      c.vis = ease(c.vis, on ? 1 : 0, 0.8);
      if (c.walk > 0) {
        c.walk -= dt;
        c.x += c.dir * 6 * dt;
        c.ph += dt * 14;
        if (c.walk <= 0) c.pause = 1 + r() * 3.5;
      } else {
        c.pause -= dt;
        if (c.pause <= 0) {
          c.walk = 0.4 + r() * 0.9;
          const rock = this.rocks[c.home];
          const home = rock.u * W;
          c.dir = Math.abs(c.x - home) > rock.r * s.U * 2.5 ? Math.sign(home - c.x) : r() < 0.5 ? -1 : 1;
        }
      }
    });
  }

  private newcomer(sc: School, W: number, H: number): Fish {
    const r = this.r;
    // join from the edge nearest the school (or any edge, if it's the first fish)
    const here = sc.fish.filter(p => !p.out);
    let side = Math.floor(r() * 4), along = r();
    if (here.length && r() < 0.75) {
      const mx = here.reduce((a, p) => a + p.x, 0) / here.length, my = here.reduce((a, p) => a + p.y, 0) / here.length;
      const d = [mx, W - mx, my, H - my];
      side = d.indexOf(Math.min(...d));
      along = Math.max(0, Math.min(1, (side < 2 ? my / H : mx / W) + (r() - 0.5) * 0.3));
    }
    const x = side === 0 ? -6 : side === 1 ? W + 6 : along * W;
    const y = side === 2 ? -6 : side === 3 ? H + 6 : along * H;
    const sp = 14;
    const a = Math.atan2(H / 2 - y, W / 2 - x) + (r() - 0.5) * 0.6;
    return { x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, ph: r() * TAU, flash: 0, out: false, col: r() < 0.7 ? 0 : 1 };
  }

  private newTurtle(W: number, H: number): Turtle {
    const r = this.r;
    const left = r() < 0.5;
    return { x: left ? -12 : W + 12, y: H * (0.2 + r() * 0.6), a: (left ? 0 : Math.PI) + (r() - 0.5) * 0.6, ph: r() * TAU, out: false };
  }

  /** Boids (simplified): steer toward the school's goal, its middle and its heading; keep a little apart. */
  private moveSchool(sc: School, f: LifeFrame, W: number, H: number, scares: Scare[], food: Food[], dt: number): void {
    const k = sc.kind;
    const t = f.t;
    sc.ox *= Math.exp(-dt / 8);
    sc.oy *= Math.exp(-dt / 8);
    sc.dart *= Math.exp(-dt * 1.2);
    let tx = W * (0.5 + 0.33 * Math.sin(t * (0.05 + 0.02 * k) + sc.seed)) + sc.ox;
    let ty = H * (0.5 + 0.3 * Math.sin(t * (0.043 + 0.017 * k) + sc.seed * 2)) + sc.oy;
    let mx = 0, my = 0, mvx = 0, mvy = 0, n = 0;
    for (const p of sc.fish) if (!p.out) { mx += p.x; my += p.y; mvx += p.vx; mvy += p.vy; n++; }
    if (n) { mx /= n; my /= n; mvx /= n; mvy /= n; }
    // food in the water: the school hurries to the flake nearest it
    if (n && food.length) {
      let best = food[0], bd = Infinity;
      for (const q of food) { const d = (q.x - mx) ** 2 + (q.y - my) ** 2; if (d < bd) { bd = d; best = q; } }
      tx += (best.x - tx) * 0.85;
      ty += (best.y - ty) * 0.85;
      sc.dart = Math.max(sc.dart, 0.6);
    }
    const sep = [7, 9, 4.5][k], sep2 = sep * sep;
    const [vmax, vmin] = [[16 + 10 * f.I, 4], [11 + 6 * f.I, 3], [24 + 10 * f.I, 8]][k];
    const tight = [0.3, 0.25, 0.5][k];
    for (const p of sc.fish) {
      p.flash *= Math.exp(-dt * 3);
      let ax: number, ay: number;
      if (p.out) {
        // leaving: away from the middle of the school, toward the nearest edge
        const ex = p.x < W / 2 ? -40 : W + 40, ey = p.y < H / 2 ? -40 : H + 40;
        const toX = Math.min(p.x, W - p.x) < Math.min(p.y, H - p.y);
        ax = toX ? (ex - p.x) * 0.5 : 0;
        ay = toX ? 0 : (ey - p.y) * 0.5;
      } else {
        ax = (tx - p.x) * 0.22 + (mx - p.x) * tight + (mvx - p.vx) * 0.8;
        ay = (ty - p.y) * 0.22 + (my - p.y) * tight + (mvy - p.vy) * 0.8;
        ax += Math.sin(t * 1.3 + p.ph * 3) * 6;
        ay += Math.cos(t * 1.1 + p.ph * 2) * 6;
        for (const q of sc.fish) {
          if (q === p) continue;
          const dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
          if (d2 < sep2 && d2 > 0.01) { ax += (dx / d2) * sep * 12; ay += (dy / d2) * sep * 12; }
        }
      }
      ax += f.flowX * 0.3;
      ay += f.flowY * 0.3;
      // …each fish noses in to a flake close by, and one that's going for a flake darts to it and takes it
      let lunge = 0;
      if (p.prey && (p.prey.gone || p.out)) p.prey = null;
      if (p.prey) {
        const q = p.prey, dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
        if (d < 2.5) { q.eaten = q.gone = true; p.prey = null; }
        else { ax += (dx / d) * 220; ay += (dy / d) * 220; lunge = 1; }
      } else if (!p.out) for (const q of food) {
        const dx = q.x - p.x, dy = q.y - p.y;
        if (dx * dx + dy * dy < 900) { ax += dx * 1.2; ay += dy * 1.2; break; }
      }
      let fright = 0;
      for (const s of scares) {
        const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy) || 1;
        if (d < 60) { const kk = s.s * (1 - d / 60) * 260; ax += (dx / d) * kk; ay += (dy / d) * kk; fright = Math.max(fright, s.s); }
      }
      p.vx += ax * dt;
      p.vy += ay * dt;
      const sp = Math.hypot(p.vx, p.vy), max = vmax * (1 + sc.dart * 0.8) + 60 * fright + 50 * lunge + (p.out ? 15 : 0);
      if (sp > max) { p.vx *= max / sp; p.vy *= max / sp; }
      else if (sp < vmin && sp > 0) { p.vx *= vmin / sp; p.vy *= vmin / sp; }
      p.vx *= 1 - 0.4 * dt;
      p.vy *= 1 - 0.4 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.ph += dt * (5 + sp * 0.5);
    }
    sc.fish = sc.fish.filter(p => !(p.out && (p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20)));
  }

  // ---------- drawing ----------

  /** On the sea floor: shells, starfish, plants, coral, crabs. */
  drawFloor(s: Surface, f: LifeFrame): void {
    const pal = f.pal;
    for (const d of this.details) {
      if (d.vis < 0.03) continue;
      const dim = (1 - s.depthAt(d.x, d.y) * 0.6) * d.vis;
      if (d.kind === 'shell') { s.blend(d.x, d.y, pal.ramp[8], 0.7 * dim); s.blend(d.x + 1, d.y, pal.ramp[7], 0.5 * dim); continue; }
      const arms = d.rot < 0.5 ? [[0, -2], [-2, 0], [2, 0], [-1, 2], [1, 2]] : [[0, 2], [-2, 0], [2, 0], [-1, -2], [1, -2]];
      s.blend(d.x, d.y, pal.star, dim);
      for (const [ax, ay] of arms) { s.blend(d.x + ax, d.y + ay, pal.star, 0.85 * dim); s.blend(d.x + ax / 2, d.y + ay / 2, pal.star, dim); }
    }
    this.drawPlants(s, f, 'grass');
    this.drawCoral(s, f);
    this.drawPlants(s, f, 'weed');
    this.drawPlants(s, f, 'kelp');
    for (const c of this.crabs) {
      if (c.vis < 0.03) continue;
      const a = c.vis, walk = c.walk > 0 ? Math.sin(c.ph) : 0;
      const col = pal.crab, light = shade(col, 0.35), dark = shade(col, -0.45);
      for (const dx of [-1, 0, 1]) s.blend(c.x + dx, c.y, col, a);
      s.blend(c.x - 1, c.y - 1, dark, a); s.blend(c.x + 1, c.y - 1, dark, a);        // eyes
      s.blend(c.x - 2, c.y - 1, light, a); s.blend(c.x + 2, c.y - 1, light, a);      // claws
      s.blend(c.x - 2, c.y + (walk > 0 ? 1 : 0), dark, a * 0.8);                    // legs
      s.blend(c.x + 2, c.y + (walk > 0 ? 0 : 1), dark, a * 0.8);
    }
  }

  private drawCoral(s: Surface, f: LifeFrame): void {
    const pal = f.pal;
    const bio = pal.bio;
    for (const c of this.coral) {
      if (c.g < 0.01) continue;
      const base = pal.coral[c.col];
      const cols = [base, shade(base, 0.3), shade(base, -0.35), shade(base, 0.55)];
      const dim = 1 - s.depthAt(c.x, c.y) * 0.45;
      for (const p of c.pts) if (p.b <= c.g) s.darken(c.x + p.dx + 1, c.y + p.dy + 1, 0.72); // its shadow
      for (const p of c.pts) {
        if (p.b > c.g) continue;
        const fresh = c.g - p.b < 0.08 && c.g < 1; // the newest growth is pale
        s.blend(c.x + p.dx, c.y + p.dy, fresh ? cols[3] : cols[p.c], 0.95 * dim);
        if (p.c === 3 && bio > 0.2) s.add(c.x + p.dx, c.y + p.dy, pal.glow, 0.35 * bio * (0.4 + f.level));
      }
      if (c.kind === 'anemone') {
        // tentacles wave in the water
        const n = 11, len = 5 * c.g;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + c.rot + Math.sin(f.t * 1.3 + i) * 0.3 + f.gustX * 0.4;
          for (let k = 1; k <= len; k++) {
            const bend = Math.sin(f.t * 1.8 + i * 0.7 - k * 0.6) * 0.25;
            const x = c.x + Math.cos(a + bend) * (1 + k), y = c.y + Math.sin(a + bend) * (1 + k);
            const tip = k > len - 1;
            s.blend(x, y, tip ? cols[3] : cols[k % 2 ? 0 : 1], 0.9 * dim);
            if (tip && bio > 0.2) s.add(x, y, pal.glow, 0.4 * bio * (0.4 + f.level));
          }
        }
      }
    }
  }

  private drawPlants(s: Surface, f: LifeFrame, kind: PlantKind): void {
    const pal = f.pal;
    const om = 0.7 + 1.3 * f.waveSpeed;
    const flowA = Math.atan2(f.flowY, f.flowX);
    const flowK = Math.min(1, Math.hypot(f.flowX, f.flowY) / 20);
    for (const p of this.plants) {
      if (p.kind !== kind || p.g < 0.01) continue;
      const dim = 1 - s.depthAt(p.x, p.y) * 0.4;
      for (const b of p.blades) {
        let x = p.x + b.dx, y = p.y + b.dy;
        const len = Math.round(b.len * p.g * (kind === 'grass' ? 1 : 0.5 + 0.5 * p.g));
        // the way this strand leans: its own direction, the current, and any gust
        const lean = kind === 'kelp' ? 0.65 : kind === 'weed' ? 0.5 : 0.35;
        const dx0 = Math.cos(b.ang) * (1 - lean) + Math.cos(flowA) * lean * (0.4 + flowK) + f.gustX;
        const dy0 = Math.sin(b.ang) * (1 - lean) + Math.sin(flowA) * lean * (0.4 + flowK) + f.gustY;
        const a0 = Math.atan2(dy0, dx0);
        for (let k = 0; k < len; k++) {
          // each segment waves a little later than the one before: a ripple runs up the strand
          const a = a0 + f.sway * (kind === 'grass' ? 0.6 : 1) * Math.sin(f.t * om + b.ph - k * 0.38) * (0.3 + k / Math.max(1, len));
          x += Math.cos(a) * 1.1;
          y += Math.sin(a) * 1.1;
          if (kind === 'grass') s.blend(x, y, pal.grass[k >= len - 1 ? 1 : 0], 0.85 * dim);
          else if (kind === 'weed') s.blend(x, y, pal.weed[(k + b.ph * 3) % 3 < 1 ? 1 : 0], 0.9 * dim);
          else {
            s.blend(x, y, pal.kelp[0], 0.92 * dim);
            if (k < len * 0.6) s.blend(x + Math.sin(a) * 0.9, y - Math.cos(a) * 0.9, shade(pal.kelp[0], -0.25), 0.8 * dim); // a thicker stalk near the holdfast
            if (k % 2 === 1) { // a leaf on alternate sides, leaning back along the stalk
              const side = k % 4 === 1 ? 1 : -1;
              for (const d of [1.2, 2.3]) s.blend(x - Math.sin(a) * side * d - Math.cos(a) * (d - 1), y + Math.cos(a) * side * d - Math.sin(a) * (d - 1), pal.kelp[1], 0.85 * dim);
            }
            if (k === len - 1) s.blend(x + Math.cos(a), y + Math.sin(a), shade(pal.kelp[1], 0.3), 0.9 * dim);
          }
        }
      }
    }
  }

  /** Shadows on the sand of everything swimming (drawn before the swimmers). */
  drawShadows(s: Surface): void {
    for (const sc of this.schools) {
      const k = sc.kind === 1 ? 0.74 : 0.8;
      for (const p of sc.fish) {
        const sp = Math.hypot(p.vx, p.vy) || 1, dx = p.vx / sp, dy = p.vy / sp;
        const n = sc.kind === 1 ? [-2, -1, 0, 1, 2] : sc.kind === 2 ? [0, 1] : [-1, 0, 1];
        for (const o of n) s.darken(p.x + dx * o + 2, p.y + dy * o + 3, k);
      }
    }
    for (const t of this.turtles) {
      for (let dy = -6; dy <= 6; dy++) for (let dx = -8; dx <= 8; dx++) if ((dx / 7) ** 2 + (dy / 5.5) ** 2 <= 1) s.darken(t.x + dx + 4, t.y + dy + 6, 0.8);
    }
  }

  /** The swimmers: three schools of fish and the turtles. */
  drawSwimmers(s: Surface, f: LifeFrame): void {
    const pal = f.pal;
    const lift = Math.min(1, 0.1 + f.level * 0.9) * 0.45; // louder → brighter
    const lit = (c: RGB, k: number): RGB => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k];
    for (const t of this.turtles) this.drawTurtle(s, t, pal);
    for (const sc of this.schools) {
      for (const p of sc.fish) {
        const sp = Math.hypot(p.vx, p.vy) || 1, dx = p.vx / sp, dy = p.vy / sp;
        const wag = Math.sin(p.ph);
        const L = lift + p.flash * 0.5;
        const at = (o: number, side: number) => [p.x + dx * o - dy * side, p.y + dy * o + dx * side] as const;
        if (sc.kind === 0) {
          const base = pal.fish[p.col];
          const cols = [lit(pal.fish[2], L), lit(base, L), base, shade(base, -0.25)];
          ([[2, 0], [1, 0], [0, 0], [-1, wag * 0.4], [-2, wag]] as const).forEach(([o, side], i) => { const [x, y] = at(o, side); s.blend(x, y, cols[Math.min(3, i)], 1); });
        } else if (sc.kind === 1) {
          const [body, belly, tail] = pal.tang;
          const B = lit(body, L * 0.6);
          for (const [o, side, c] of [[2, 0, belly], [1, -0.7, B], [1, 0.7, B], [1, 0, B], [0, -0.9, B], [0, 0, lit(belly, L)], [0, 0.9, B], [-1, -0.6, B], [-1, 0.6, B], [-1, 0, B], [-2, 0, shade(body, -0.2)]] as [number, number, RGB][]) {
            const [x, y] = at(o, side);
            s.blend(x, y, c, 1);
          }
          for (const side of [-0.8, 0.8]) { const [x, y] = at(-3, side + wag * 0.7); s.blend(x, y, tail, 1); }
        } else {
          // silver: the whole school shimmers as it turns
          const shimmer = 0.5 + 0.5 * Math.sin(Math.atan2(dy, dx) * 3 + f.t * 2 + p.ph * 0.2);
          const c = lit(mixRGB(mixRGB(pal.ramp[1], pal.silver, 0.18), pal.silver, shimmer * shimmer * shimmer), L * 0.4);
          for (const [o, side] of [[1, 0], [0, 0], [-1, wag * 0.5]] as const) { const [x, y] = at(o, side); s.blend(x, y, c, 0.95); }
        }
        if (pal.bio > 0.3) s.add(p.x, p.y, pal.glow, 0.22 * pal.bio * (0.3 + f.level + p.flash));
      }
    }
  }

  private drawTurtle(s: Surface, t: Turtle, pal: Palette): void {
    const ca = Math.cos(t.a), sa = Math.sin(t.a);
    const [shell, skin] = pal.turtle;
    const rim = shade(shell, -0.45), plate = shade(shell, 0.28), skinD = shade(skin, -0.32);
    const stroke = Math.sin(t.ph); // the front flippers row: forward, then sweep back
    // first decide each pixel's colour in a small grid, then draw it with a dark outline
    const R = 12, N = R * 2 + 1;
    const x0 = Math.floor(t.x) - R, y0 = Math.floor(t.y) - R;
    const grid: (RGB | null)[] = new Array(N * N).fill(null);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const dx = x0 + i + 0.5 - t.x, dy = y0 + j + 0.5 - t.y;
        const u = dx * ca + dy * sa, v = -dx * sa + dy * ca; // u: along the body (head at +), v: across
        let c: RGB | null = null;
        // the shell: plates down the middle and along each side, a dark rim
        const d = (u / 6) ** 2 + (v / 4.6) ** 2;
        if (d <= 1) {
          const mid = Math.abs(v) < 1.6;
          const band = mid ? Math.floor((u + 7) / 2.6) : Math.floor((u + 7) / 3 + (v > 0 ? 0.5 : 0));
          c = d > 0.72 ? rim : band % 2 ? plate : shell;
        } else if (((u - 7.4) / 2.3) ** 2 + (v / 1.75) ** 2 <= 1) {
          c = u > 8.2 && Math.abs(v) > 0.6 ? skinD : skin; // the head (darker eyes)
        } else {
          for (const side of [-1, 1]) {
            // front flipper: a long tapering paddle from the shoulder
            const phi = side * (Math.PI / 2 + 0.35 - 0.55 * stroke);
            const fu = u - 2.6, fv = v - side * 3;
            const al = fu * Math.cos(phi) + fv * Math.sin(phi), ac = -fu * Math.sin(phi) + fv * Math.cos(phi);
            if (al >= 0 && al <= 7 && Math.abs(ac) <= 1.9 * (1 - al / 9)) { c = al > 5 ? skinD : skin; break; }
            // back flipper
            if ((u + 5.2) ** 2 + (v - side * 3.2) ** 2 <= 2.8) { c = skinD; break; }
          }
          if (!c && (u + 6.8) ** 2 + v * v <= 1) c = skinD; // a little tail
        }
        grid[j * N + i] = c;
      }
    }
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const c = grid[j * N + i];
        if (c) { s.blend(x0 + i, y0 + j, c, 1); continue; }
        const near = (i > 0 && grid[j * N + i - 1]) || (i < N - 1 && grid[j * N + i + 1]) || (j > 0 && grid[(j - 1) * N + i]) || (j < N - 1 && grid[(j + 1) * N + i]);
        if (near) s.darken(x0 + i, y0 + j, 0.55);
      }
    }
  }
}

function mixRGB(a: RGB, b: RGB, k: number): RGB {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** How strongly the plants sway: with the waves and the intensity. */
export const swayOf = (I: number, swell: number): number => 0.15 + 0.25 * I + 0.3 * smooth(0.8, 1, I) + 0.15 * swell;
