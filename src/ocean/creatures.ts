// creatures.ts — the life on the sea floor and in the water: coral, plants,
// three schools of fish, a sea turtle, crabs, starfish and shells, and the
// Shells layer's shells and giant clam (they glint and glow as they ring).
//
// GROWING. Each thing has a place in a queue (its "order"). As its layer turns
// up, more of the queue comes to life, and each one grows over several
// seconds: coral spreads out from its base branch by branch, plants sprout and
// lengthen, fish swim in from the edge of the screen and join their school.
// Turn a layer down and they shrink back, or swim away.
//
// Positions are kept as fractions of the screen (plus offsets in pixels at
// the Medium pixel size), so a resize keeps everything
// in the same place. Sizes are in pixels, the same at every pixel size, so
// the reef stays in scale with the fish; things on deeper sand are a little
// smaller (they're further away).

import { smooth } from './tide';
import { shade, type Palette, type RGB } from './palettes';
import { POKE, type Mix } from './life';
import { rng } from '../shared/noise';
import {
  coralSprite, drawCrab, drawGrass, drawKelp, drawShadow, drawSprite, drawTentacles, drawWeed, rockSprite, rockTones, tones,
  type Blade, type CoralKind, type Sprite, type Sway,
} from './sprites';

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
interface Coral extends Anchor { kind: CoralKind; col: number; order: number; g: number; sp: Sprite; rot: number; k: number }
type PlantKind = 'weed' | 'grass' | 'kelp';
interface Plant extends Anchor { kind: PlantKind; order: number; g: number; blades: Blade[]; k: number }
interface Fish { x: number; y: number; vx: number; vy: number; ph: number; flash: number; out: boolean; col: number; prey?: Food | null }
interface School { kind: 0 | 1 | 2; max: number; start: number; fish: Fish[]; seed: number; ox: number; oy: number; dart: number; lastPluck: number; spawnT: number }
/**
 * A sea turtle. The scene (scene.ts) feeds it jellyfish: `food` is the bit of
 * one it'll bite next (it turns to it; once it has hold of it, it swims on
 * with it, a little slower); `bite` is the time
 * since it last snapped its head forward; `meal`, `chew` and `rest` are the
 * scene's own notes (which jellyfish, the next bite, a pause after eating).
 */
export interface Turtle {
  x: number; y: number; a: number; ph: number; out: boolean; flee?: number; fleeA?: number; surge?: number;
  food?: { x: number; y: number; gap: number; held: boolean }; bite?: number; meal?: number; chew?: number; rest?: number;
  /** Coming up for air: how high it is (0 down by the sand … 1 at the surface), till its next trip up (s), how far into this one (s). */
  up?: number; air?: number; trip?: number;
}
/** A trip up for air: rising (s), at the surface (s), sinking back (s); the breath, just after it gets there. */
const RISE = 3.6, TOP = 1.7, SINK = 4.4, BREATH = RISE + 0.15;
/** How high a turtle is `tau` s into its trip up (0–1): slow, then faster, then slow, each way. */
const upAt = (tau: number) => {
  const e = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
  return tau < RISE ? e(tau / RISE) : tau < RISE + TOP ? 1 : 1 - e((tau - RISE - TOP) / SINK);
};
/**
 * A pufferfish (the Fish layer: two past 70, a third past 90). It potters
 * about on its own, slowly, fins whirring, toward one spot and then another.
 * Touch it, or let a turtle or the octopus come too close, and it blows
 * itself up into a spiky ball (`puff` 0 → 1), floats a moment, then slowly
 * lets the water out and swims on. `hold`: how long it stays blown up;
 * `calm`: till it can be startled again; `gx`, `gy`: where it's pottering
 * to; `next`: when it picks another.
 */
export interface Puffer { x: number; y: number; a: number; ph: number; out: boolean; puff: number; hold: number; calm: number; gx: number; gy: number; next: number; run: number; runA: number }
interface Crab { home: number; x: number; y: number; dir: number; walk: number; pause: number; ph: number; vis: number; on: boolean }
interface Detail extends Anchor { kind: 'star' | 'shell'; rot: number; order: number; vis: number }
/** A shell of the Shells layer, out on the open sand: it glints when it rings. */
interface Shell extends Anchor { kind: number; col: number; flip: boolean; order: number; vis: number; glint: number }
/** The Shells layer's giant clam: it rests a little open; when it rings (the singing bowl) it opens wide and glows. */
interface Clam extends Anchor { order: number; vis: number; open: number; hold: number; glow: number }

const TAU = Math.PI * 2;
/** Offsets and sizes given in scene units (fractions of about 240 pixels) are this many pixels. */
const PX = 240;
/** The rocks the reef grows round (the first few); the rest lie on the open sand. */
const REEF = 4;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** How big a thing on the sand is drawn at depth d (0 shallow … 1 deep): deeper is further away, so smaller; in steps, so a sprite is rebuilt only when it changes. */
const sizeAt = (d: number) => Math.round((1 - 0.22 * d) * 20) / 20;

export class Life {
  coral: Coral[] = [];
  plants: Plant[] = [];
  schools: School[] = [];
  turtles: Turtle[] = [];
  puffers: Puffer[] = [];
  crabs: Crab[] = [];
  details: Detail[] = [];
  shells: Shell[] = [];
  clam: Clam | null = null;
  /** A pufferfish blew itself up by itself (at a turtle or the octopus): for its sound. */
  onPuff?: (x: number, y: number) => void;
  /** A turtle got to the surface and took a breath, at (x, y): a ring on the water, and its sound. */
  onBreath?: (x: number, y: number) => void;
  /** The wind's run along the shells: when its last note was, on which shell, which way it's going. */
  private run: { t: number; at: Shell | null; dir: number } = { t: -9, at: null, dir: 1 };
  private r: () => number;
  private rocks: Rock[] = [];
  private rockSp: Sprite[] = [];
  private rockK: number[] = [];

  constructor(rand: () => number) { this.r = rand; }

  // ---------- setting up ----------

  layout(rocks: Rock[]): void {
    const r = this.r;
    this.rocks = rocks;
    // each rock drawn once, about as wide as it was in the sand at the Medium pixel size (sized for its depth in resize)
    this.rockSp = rocks.map((rk, i) => rockSprite(rng(100 + i), Math.max(2, rk.r * 240), 100 + i));
    this.rockK = rocks.map(() => 1);
    // coral: reefs around the rocks first (spreading to every rock in turn), then patches on the sand
    const kinds: CoralKind[] = ['branch', 'brain', 'fan', 'table', 'tube', 'anemone', 'branch', 'brain', 'fan', 'tube', 'branch', 'anemone'];
    const kind = (i: number) => kinds[(i * 5 + Math.floor(r() * 3)) % kinds.length];
    const spots: { u: number; v: number; ox: number; oy: number }[] = [];
    for (let ring = 0; ring < 5; ring++) {
      for (const rock of rocks.slice(0, REEF)) {
        const a = r() * TAU, d = rock.r * (0.9 + ring * 0.3 + r() * 0.4);
        spots.push({ u: rock.u, v: rock.v, ox: Math.cos(a) * d, oy: Math.sin(a) * d });
      }
    }
    for (let p = 0; p < 4; p++) {
      const pu = 0.08 + r() * 0.84, pv = 0.1 + r() * 0.8;
      for (let k = 0; k < 3; k++) spots.push({ u: pu, v: pv, ox: (r() - 0.5) * 0.06, oy: (r() - 0.5) * 0.05 });
    }
    this.coral = spots.map((sp, i) => {
      const kd = kind(i);
      return { kind: kd, col: Math.floor(r() * 5), order: (i + r() * 0.8) / spots.length, g: 0, rot: r() * TAU, sp: coralSprite(kd, rng(500 + i)), k: 1, ...sp, x: 0, y: 0 };
    });
    // plants: seagrass meadows first, then seaweed by the rocks, then tall kelp
    this.plants = [];
    for (let i = 0; i < 16; i++) {
      // a full clump: blades crowd toward the middle
      const blades = Array.from({ length: 20 + Math.floor(r() * 14) }, () => {
        const a = r() * TAU, d = Math.sqrt(r()) * 6;
        return { dx: Math.cos(a) * d * 1.3, dy: Math.sin(a) * d, len: 3 + r() * 4, ph: r() * TAU, ang: r() * TAU };
      });
      this.plants.push({ kind: 'grass', order: r() * 0.45, g: 0, blades, k: 1, u: 0.05 + r() * 0.9, v: 0.06 + r() * 0.88, ox: 0, oy: 0, x: 0, y: 0 });
    }
    for (let i = 0; i < 16; i++) {
      const rock = rocks[i % Math.min(rocks.length, REEF + 5)]; // by the reef and the bigger rocks, not the pebbles
      const loose = i >= 10;
      const a = r() * TAU;
      const blades = Array.from({ length: 3 + Math.floor(r() * 4) }, (_, k) => ({ dx: k - 1.5, dy: k % 2, len: 7 + r() * 8, ph: r() * TAU, ang: r() * TAU }));
      this.plants.push({ kind: 'weed', order: 0.12 + r() * 0.6, g: 0, blades, k: 1, u: loose ? r() : rock.u, v: loose ? r() : rock.v, ox: loose ? 0 : Math.cos(a) * rock.r * 1.5, oy: loose ? 0 : Math.sin(a) * rock.r * 1.6, x: 0, y: 0 });
    }
    for (let i = 0; i < 8; i++) {
      const blades = Array.from({ length: 2 + Math.floor(r() * 3) }, (_, k) => ({ dx: k * 2 - 2, dy: (k % 2) * 2, len: 16 + r() * 16, ph: r() * TAU, ang: r() * TAU }));
      this.plants.push({ kind: 'kelp', order: 0.45 + r() * 0.55, g: 0, blades, k: 1, u: 0.08 + r() * 0.84, v: 0.08 + r() * 0.84, ox: 0, oy: 0, x: 0, y: 0 });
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
    this.layoutShells(rocks);
  }

  /**
   * The Shells layer: a giant clam out on the open sand, and seven shells,
   * clear of the rocks, the coral and each other. (Its own random numbers,
   * so the rest of the sea is as it was.)
   */
  private layoutShells(rocks: Rock[]): void {
    const r = rng(900);
    // (distances in screen widths: a height is about 0.56 of one; coral reaches about 2.5 rock-widths from a reef rock)
    const coral = this.coral.map(c => ({ u: c.u + c.ox, v: c.v + c.oy / 0.56 }));
    const clear = (u: number, v: number, m: number) =>
      rocks.every((rk, i) => Math.hypot(u - rk.u, (v - rk.v) * 0.56) > rk.r * (i < REEF ? 2.6 : 1.6) + m) &&
      coral.every(c => Math.hypot(u - c.u, (v - c.v) * 0.56) > 0.03 + m);
    this.clam = null;
    for (let k = 0; k < 60 && !this.clam; k++) {
      const u = 0.14 + r() * 0.72, v = 0.2 + r() * 0.6;
      if (clear(u, v, 0.045)) this.clam = { u, v, ox: 0, oy: 0, x: 0, y: 0, order: 0.12, vis: 0, open: 0.35, hold: 0, glow: 0 };
    }
    const cl = this.clam;
    this.shells = [];
    for (let i = 0; i < 7; i++) {
      let u = 0, v = 0;
      for (let k = 0; k < 60; k++) {
        u = 0.07 + r() * 0.86; v = 0.12 + r() * 0.76;
        const far = (x: number, y: number, m: number) => Math.hypot(u - x, (v - y) * 0.56) > m;
        if (clear(u, v, 0.02) && (!cl || far(cl.u, cl.v, 0.08)) && this.shells.every(s => far(s.u, s.v, 0.07))) break;
      }
      this.shells.push({ u, v, ox: 0, oy: 0, x: 0, y: 0, kind: i % SHELL_SP.length, col: Math.floor(r() * 4), flip: r() < 0.5, order: (i + 0.2 + r() * 0.6) / 7, vis: 0, glint: 0 });
    }
  }

  /**
   * New size: turn every anchor into pixels, and move swimmers with the
   * screen. The seabed is new too, so each thing on it is sized for its depth
   * (its sprite rebuilt, the same shape, if that changed).
   */
  resize(s: Surface, sx: number, sy: number): void {
    const place = (a: Anchor) => { a.x = a.u * s.W + a.ox * PX; a.y = a.v * s.H + a.oy * PX; };
    this.coral.forEach(place);
    this.plants.forEach(place);
    this.details.forEach(place);
    this.shells.forEach(place);
    if (this.clam) place(this.clam);
    this.coral.forEach((c, i) => {
      const k = sizeAt(s.depthAt(c.x, c.y));
      if (k !== c.k) { c.k = k; c.sp = coralSprite(c.kind, rng(500 + i), k); }
    });
    for (const p of this.plants) p.k = sizeAt(s.depthAt(p.x, p.y));
    this.rocks.forEach((rk, i) => {
      const k = sizeAt(s.depthAt(rk.u * s.W, rk.v * s.H));
      if (k !== this.rockK[i]) { this.rockK[i] = k; this.rockSp[i] = rockSprite(rng(100 + i), Math.max(2, rk.r * 240 * k), 100 + i); }
    });
    for (const sc of this.schools) for (const f of sc.fish) { f.x *= sx; f.y *= sy; }
    for (const t of this.turtles) { t.x *= sx; t.y *= sy; }
    for (const p of this.puffers) { p.x *= sx; p.y *= sy; p.gx *= sx; p.gy *= sy; }
    for (const c of this.crabs) { c.x *= sx; c.y *= sy; }
  }

  // ---------- reacting ----------

  /**
   * A shell rings, at screen x: the shell nearest it glints (now and then the
   * next nearest, so it isn't always the same one). `run`: a note of the wind
   * through them, which steps along from shell to shell, turning back at the
   * last. Where the shell is, or null when none is showing.
   */
  ring(x: number, vel: number, run: boolean, t: number): { x: number; y: number } | null {
    const seen = this.shells.filter(s => s.vis > 0.5);
    if (!seen.length) return null;
    let s: Shell;
    const prev = this.run.at;
    if (run && prev && t - this.run.t < 0.9 && seen.includes(prev)) {
      const by = seen.slice().sort((a, b) => a.x - b.x), at = by.indexOf(prev);
      if (at + this.run.dir < 0 || at + this.run.dir >= by.length) this.run.dir *= -1;
      s = by[Math.max(0, Math.min(by.length - 1, at + this.run.dir))];
    } else {
      const by = seen.slice().sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x));
      s = by[by.length > 1 && Math.random() < 0.35 ? 1 : 0];
      // (a run heads the way there are more shells to go)
      const right = seen.filter(o => o.x > s.x).length;
      this.run.dir = right * 2 >= seen.length - 1 ? 1 : -1;
    }
    s.glint = Math.max(s.glint, run ? 0.35 + 0.5 * vel : 0.6 + 0.4 * vel);
    this.run.t = t; this.run.at = s;
    return { x: s.x, y: s.y };
  }

  /** The singing bowl: the giant clam opens wide and glows. Where it is, or null when it isn't showing. */
  bowl(vel: number): { x: number; y: number } | null {
    const c = this.clam;
    if (!c || c.vis < 0.5) return null;
    c.hold = 2.6;
    c.glow = Math.max(c.glow, 0.5 + 0.5 * vel);
    return { x: c.x, y: c.y };
  }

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
    this.turtles.forEach((t, i) => { if (!t.out) offer(POKE.turtle, i, t.x, t.y, 7); });
    this.puffers.forEach((p, i) => { if (!p.out) offer(POKE.puffer, i, p.x, p.y, 5 + 3 * p.puff); });
    this.crabs.forEach((c, i) => { if (c.on && c.vis > 0.5) offer(POKE.crab, i, c.x, c.y, 3); });
    this.details.forEach((d, i) => { if (d.vis > 0.5) offer(POKE.star, i, d.x, d.y, 2); });
    this.schools.forEach((sc, i) => { for (const p of sc.fish) if (!p.out) offer(POKE.fish, i, p.x, p.y, 1); });
  }

  /** A turtle calls (the Turtles layer's notes): it paddles a little faster for a few strokes. */
  call(idx: number, vel: number): void {
    const here = this.turtles.filter(t => !t.out);
    const t = here[idx % Math.max(1, here.length)];
    if (t) t.surge = Math.min(1.2, (t.surge ?? 0) + 0.6 + 0.4 * vel);
  }

  /** A crab or a turtle you touched hurries away from (x, y); a pufferfish blows itself up. */
  poke(kind: number, who: number, x: number, y: number): void {
    if (kind === POKE.puffer) {
      const p = this.puffers[who];
      if (p) { p.hold = 2.2 + this.r() * 0.8; p.calm = 5; }
    } else if (kind === POKE.crab) {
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
    // the Shells layer: shells come (and go) with it; a glint fades fast; the clam closes back to resting slowly
    const sh = f.amt.chimes;
    for (const s of this.shells) { s.vis = ease(s.vis, sh * 1.15 > s.order + 0.05 ? 1 : 0, 1.2); s.glint *= Math.exp(-dt / 0.35); }
    if (this.clam) {
      const c = this.clam;
      c.vis = ease(c.vis, sh * 1.15 > c.order + 0.05 ? 1 : 0, 1.2);
      c.hold = Math.max(0, c.hold - dt);
      c.open = approach(c.open, c.hold > 0 ? 1 : 0.35, 1.8, 0.3);
      c.glow *= Math.exp(-dt / 1.6);
    }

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

    // sea turtles: one, two or three with the Turtles layer
    const turtles = (f.amt.turtle > 0.04 ? 1 : 0) + (f.amt.turtle > 0.4 ? 1 : 0) + (f.amt.turtle > 0.75 ? 1 : 0);
    const staying = this.turtles.filter(t => !t.out);
    if (staying.length < turtles) this.turtles.push(this.newTurtle(W, H));
    else for (const t of staying.slice(turtles)) t.out = true;
    for (const t of this.turtles) {
      const surge = t.surge ?? 0;   // calling: a few quicker strokes
      const eat = t.food && !t.out && !t.flee ? t.food : undefined; // going for a jellyfish, or eating one as it swims
      // now and then it comes up for air: it rises toward the surface (bigger, brighter, its shadow falling
      // further behind), takes a breath, and sinks back down (not while it's eating, leaving or scared)
      t.air = (t.air ?? 20 + r() * 30) - dt;
      if (t.trip === undefined && t.air <= 0 && !t.out && !t.flee && !t.food && t.meal === undefined) t.trip = 0;
      if (t.trip !== undefined) {
        const was = t.trip;
        t.trip += dt;
        if (was < BREATH && t.trip >= BREATH) this.onBreath?.(t.x + Math.cos(t.a) * TURTLE_MOUTH * 1.3, t.y + Math.sin(t.a) * TURTLE_MOUTH * 1.3); // (at its head)
        if (t.trip >= RISE + TOP + SINK) { t.trip = undefined; t.air = 45 + r() * 45; }
      }
      t.up = t.trip === undefined ? 0 : upAt(t.trip);
      const climb = t.trip !== undefined && t.trip < RISE ? Math.sin(Math.PI * t.trip / RISE) : 0; // (it strokes harder on the way up)
      t.ph += dt * (t.out ? 3 : 1.4 + 2 * surge + 1.2 * climb);
      if (surge) { t.surge = surge * Math.exp(-dt / 1.8); if (t.surge < 0.03) t.surge = 0; }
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
      let hold = 1;
      if (eat && !eat.held) { // it turns to the jellyfish, easing off a little as it gets there to take it
        const want = Math.atan2(eat.y - t.y, eat.x - t.x), off = Math.atan2(Math.sin(want - t.a), Math.cos(want - t.a));
        t.a += off * Math.min(1, dt * 1.8);
        hold = Math.max(0.3, Math.cos(off)) * (eat.gap < 8 ? 0.8 : 1);
      } else if (eat) hold = 0.8; // eating it as it swims
      const sp = (5 + 2 * Math.max(0, Math.sin(t.ph))) * (t.out ? 3 : 1) * (1 + (t.flee ?? 0) * 1.5 + surge * 0.9) * hold; // pushes with each stroke
      t.x += (Math.cos(t.a) * sp + f.flowX * 0.3) * dt;
      t.y += (Math.sin(t.a) * sp + f.flowY * 0.3) * dt;
      const m = 14;
      if (t.x < -m || t.x > W + m || t.y < -m || t.y > H + m) {
        if (t.out) t.x = NaN; // gone
        else Object.assign(t, this.newTurtle(W, H), { ph: t.ph });
      }
    }
    this.turtles = this.turtles.filter(t => !Number.isNaN(t.x));

    // pufferfish: two past 70 on the Fish layer, a third past 90
    const puffers = (f.amt.fish > 0.7 ? 2 : 0) + (f.amt.fish > 0.9 ? 1 : 0);
    const pStay = this.puffers.filter(p => !p.out);
    if (pStay.length < puffers) this.puffers.push(this.newPuffer(W, H, f.t));
    else for (const p of pStay.slice(puffers)) p.out = true;
    for (const p of this.puffers) {
      // blown up: it swells fast (with its "bwoop"), holds a moment, then lets the water out slowly
      p.calm = Math.max(0, p.calm - dt);
      if (p.hold > 0) { p.puff = Math.min(1, p.puff + dt / 0.38); if (p.puff >= 1) p.hold -= dt; }
      else p.puff = Math.max(0, p.puff - dt * 0.22);
      // startled, like the fish (a touch on the water, a stir, a shell's bell nearby): it darts off away from it
      let sx = 0, sy = 0;
      for (const q of scares) {
        const dx = p.x - q.x, dy = p.y - q.y, d = Math.hypot(dx, dy) || 1;
        if (d < 60) { const kk = q.s * (1 - d / 60); sx += (dx / d) * kk; sy += (dy / d) * kk; }
      }
      const scared = Math.hypot(sx, sy);
      if (scared > 0.03 && !p.out) {
        p.runA = Math.atan2(sy, sx);
        p.run = Math.max(p.run, Math.min(1, scared * 3));
        // and makes for somewhere well away from it
        p.gx = Math.max(W * 0.08, Math.min(W * 0.92, p.x + Math.cos(p.runA) * 70));
        p.gy = Math.max(H * 0.1, Math.min(H * 0.9, p.y + Math.sin(p.runA) * 70));
        p.next = f.t + 4 + r() * 3;
      }
      p.run *= Math.exp(-dt / 1);
      if (p.run < 0.02) p.run = 0;
      p.ph += dt * (9 + 5 * p.puff + 22 * p.run); // the fins whir (faster, keeping its place, when it's a ball; flat out when it's running)
      if (p.out) { // leaving: toward the nearest edge
        p.gx = p.x < W / 2 ? -40 : W + 40;
        p.gy = p.y;
      } else if (f.t > p.next || Math.hypot(p.gx - p.x, p.gy - p.y) < 6) { // somewhere else to potter to
        p.gx = W * (0.15 + 0.7 * r()); p.gy = H * (0.2 + 0.6 * r());
        p.next = f.t + 5 + r() * 7;
      }
      const want = Math.atan2(p.gy - p.y, p.gx - p.x);
      const aim = p.run > 0.1 ? p.runA : want;
      p.a += Math.atan2(Math.sin(aim - p.a), Math.cos(aim - p.a)) * Math.min(1, dt * (2.2 + 9 * p.run)) * (1 - 0.8 * p.puff);
      // it swims in little spurts, a push from its tail every so often, then a glide
      const kick = Math.max(0, Math.sin(p.ph * 0.3));
      const sp = (8 + 9 * kick * kick + 30 * p.run) * (p.out ? 2 : 1) * (1 - 0.92 * p.puff);
      const dart = 18 * p.run * p.run * (1 - 0.92 * p.puff); // (a first shove away, before it's turned)
      p.x += (Math.cos(p.a) * sp + Math.cos(p.runA) * dart + f.flowX * (0.08 + 0.3 * p.puff)) * dt;
      p.y += (Math.sin(p.a) * sp + Math.sin(p.runA) * dart + f.flowY * (0.08 + 0.3 * p.puff)) * dt;
      const m = 16;
      if (p.x < -m || p.x > W + m || p.y < -m || p.y > H + m) {
        if (p.out) p.x = NaN; // gone
        else Object.assign(p, this.newPuffer(W, H, f.t));
      }
    }
    this.puffers = this.puffers.filter(p => !Number.isNaN(p.x));
    // the pufferfish keep a little apart
    for (let i = 0; i < this.puffers.length; i++) for (let j = i + 1; j < this.puffers.length; j++) {
      const p = this.puffers[i], q = this.puffers[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < 22) { const push = (22 - d) * 0.5 * Math.min(1, dt * 2); p.x -= dx / d * push; p.y -= dy / d * push; q.x += dx / d * push; q.y += dy / d * push; }
    }
    // … and puff up at a turtle that comes too close (it turns away and paddles off)
    for (const p of this.puffers) {
      if (p.out || p.calm > 0 || p.hold > 0) continue;
      this.turtles.forEach((t, i) => {
        if (t.out || p.calm > 0 || (t.up ?? 0) > 0.5 || turtleGap(t, p.x, p.y) > 15 + 3 * p.puff) return;
        this.startle(p);
        this.poke(POKE.turtle, i, p.x, p.y);
      });
    }

    // crabs: scuttle sideways by their rocks, pause, scuttle again
    const crabs = (f.amt.coral > 0.35 ? 1 : 0) + (f.amt.coral > 0.6 ? 1 : 0) + (f.amt.coral > 0.85 ? 1 : 0);
    this.crabs.forEach((c, i) => {
      const on = i < crabs;
      if (on && !c.on) {
        const rock = this.rocks[c.home];
        const a = r() * TAU;
        c.x = rock.u * W + Math.cos(a) * rock.r * PX * 1.2;
        c.y = rock.v * H + Math.sin(a) * rock.r * PX * 1.2;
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
          c.dir = Math.abs(c.x - home) > rock.r * PX * 2.5 ? Math.sign(home - c.x) : r() < 0.5 ? -1 : 1;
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

  /** Something came too close to a pufferfish: it blows itself up (with its sound), and won't again for a few seconds. */
  startle(p: Puffer): void {
    p.hold = 2.2 + this.r() * 0.8;
    p.calm = 6;
    this.onPuff?.(p.x, p.y);
  }

  private newPuffer(W: number, H: number, t: number): Puffer {
    const r = this.r;
    const left = r() < 0.5, y = H * (0.25 + r() * 0.5);
    return { x: left ? -12 : W + 12, y, a: left ? 0 : Math.PI, ph: r() * TAU, out: false, puff: 0, hold: 0, calm: 0, gx: W * (0.25 + r() * 0.5), gy: H * (0.25 + r() * 0.5), next: t + 6 + r() * 8, run: 0, runA: 0 };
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

  /**
   * On the sea floor: shells, starfish, seagrass, seaweed, coral, rocks,
   * crabs, each with a short contact shadow. The scene draws this into its
   * floor layer, which the water then shows bent by the waves, dimmer and
   * bluer where it's deeper, as it shows the sand.
   */
  drawFloor(s: Surface, f: LifeFrame, beforeCoral?: () => void): void {
    const pal = f.pal;
    for (const d of this.details) {
      if (d.vis < 0.03) continue;
      const a = d.vis;
      if (d.kind === 'shell') {
        s.darken(d.x, d.y + 1, 1 - 0.2 * a); s.darken(d.x + 1, d.y + 1, 1 - 0.2 * a);
        s.blend(d.x, d.y, pal.ramp[8], 0.7 * a); s.blend(d.x + 1, d.y, pal.ramp[7], 0.5 * a);
        continue;
      }
      const arms = d.rot < 0.5 ? STAR_UP : STAR_DOWN;
      s.darken(d.x + 1, d.y + 1, 1 - 0.2 * a);
      for (const [ax, ay] of arms) { s.darken(d.x + ax + 1, d.y + ay + 1, 1 - 0.18 * a); s.darken(d.x + ax / 2 + 1, d.y + ay / 2 + 1, 1 - 0.2 * a); }
      s.blend(d.x, d.y, pal.star, a);
      for (const [ax, ay] of arms) { s.blend(d.x + ax, d.y + ay, pal.star, 0.85 * a); s.blend(d.x + ax / 2, d.y + ay / 2, pal.star, a); }
    }
    this.drawPlants(s, f, 'grass');
    this.drawPlants(s, f, 'weed'); // seaweed among the coral, under it
    const cols = rockTones(pal), edge = 1 - pal.bio; // in daylight, a darker edge against the bright sand
    this.rocks.forEach((rk, i) => drawShadow(s, this.rockSp[i], rk.u * s.W, rk.v * s.H, 1, 1, edge));
    this.drawShells(s, pal);
    beforeCoral?.(); // (the octopus at home: its arms reach in under the coral)
    this.drawCoral(s, f);
    this.drawClam(s, pal);
    // the rocks on top: the coral grows up around them
    this.rocks.forEach((rk, i) => drawSprite(s, this.rockSp[i], rk.u * s.W, rk.v * s.H, 1, cols));
    for (const c of this.crabs) if (c.vis >= 0.03) drawCrab(s, c.x, c.y, pal.crab, c.walk > 0 ? Math.sin(c.ph) : 0, c.vis);
  }

  /** The Shells layer's shells, each a few pixels with a short shadow, brightening as they glint. */
  private drawShells(s: Surface, pal: Palette): void {
    for (const sh of this.shells) {
      if (sh.vis < 0.03) continue;
      const sp = SHELL_SP[sh.kind], a = sh.vis, w = sp[0].length, h = sp.length;
      const base = shellColour(pal, sh.col), g = Math.min(0.85, sh.glint);
      const cols: Record<string, RGB> = {
        a: mixRGB(shade(base, 0.35), pal.glint, g), b: mixRGB(shade(base, -0.08), pal.glint, g * 0.8),
        c: mixRGB(shade(base, -0.3), pal.glint, g * 0.6), o: mixRGB(shade(base, -0.45), pal.glint, g * 0.3),
      };
      const x0 = Math.round(sh.x - w / 2), y0 = Math.round(sh.y - h / 2);
      const at = (cx: number) => (sh.flip ? w - 1 - cx : cx);
      for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) if (sp[cy][cx] !== '.') s.darken(x0 + at(cx) + 1, y0 + cy + 1, 1 - 0.22 * a);
      for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
        const ch = sp[cy][cx];
        if (ch !== '.') s.blend(x0 + at(cx), y0 + cy, cols[ch], a);
      }
    }
  }

  /**
   * The giant clam from above: two ribbed halves meeting in a zigzag, and
   * between them its mantle (blue, spotted), a thin line at rest, a wide band
   * when it opens to ring.
   */
  private drawClam(s: Surface, pal: Palette): void {
    const c = this.clam;
    if (!c || c.vis < 0.03) return;
    const a = c.vis, A = 7.5, B = 4.5, cx = Math.round(c.x), cy = Math.round(c.y);
    const shell = mixRGB(pal.rock[0], pal.ramp[8], 0.3), lit = shade(shell, 0.25), mid = shade(shell, -0.1), dark = shade(shell, -0.45);
    const mantle = mixRGB(pal.tang[0], pal.glow, 0.2 + 0.4 * c.glow), spot = mixRGB(pal.glow, pal.tang[1], 0.3);
    const inside = (dx: number, dy: number) => (dx / A) ** 2 + (dy / B) ** 2 <= 1;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -8; dx <= 8; dx++) if (inside(dx, dy)) s.darken(cx + dx + 1, cy + dy + 1, 1 - 0.25 * a);
    for (let dy = -5; dy <= 5; dy++) for (let dx = -8; dx <= 8; dx++) {
      if (!inside(dx, dy)) continue;
      // the opening narrows to the ends; the lips interlock (a zigzag along it)
      const m = c.open * 1.7 * Math.sqrt(Math.max(0, 1 - (dx / A) ** 2)), z = ((dx + 8) >> 1) & 1 ? 0.5 : -0.5, d = Math.abs(dy - z);
      const edge = !(inside(dx - 1, dy) && inside(dx + 1, dy) && inside(dx, dy - 1) && inside(dx, dy + 1));
      let col: RGB;
      if (edge) col = dark;                                                           // the rim
      else if (d < m) col = (dx * 3 + dy * 5) % 5 === 0 ? spot : mantle;              // the mantle
      else if (d < m + 1) col = dark;                                                 // the lips
      else if ((dx + 8) % 3 === 0) col = mid;                                         // the ribs
      else col = dy < z ? lit : shade(shell, 0.05);                                   // (lit on the upper half)
      s.blend(cx + dx, cy + dy, col, a);
    }
  }

  /**
   * Over the water: a shell's glint (a twinkle, bigger the harder it rang),
   * and the clam's glow when it rings (softly at night all the time).
   */
  drawGlints(s: Surface, f: LifeFrame): void {
    const pal = f.pal, gc = mixRGB(pal.glint, pal.glow, pal.bio);
    for (const sh of this.shells) {
      const g = sh.glint * sh.vis;
      if (g < 0.05) continue;
      const x = Math.round(sh.x), y = Math.round(sh.y) - 1;
      s.add(x, y, gc, g);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) s.add(x + dx, y + dy, gc, g * 0.6);
      if (g > 0.45) for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) s.add(x + dx, y + dy, gc, (g - 0.45) * 0.8);
    }
    const c = this.clam;
    if (!c) return;
    const g = c.vis * (c.glow + pal.bio * 0.2 * c.open);
    if (g < 0.03) return;
    const cx = Math.round(c.x), cy = Math.round(c.y), R = 11;
    for (let dy = -7; dy <= 7; dy++) for (let dx = -R; dx <= R; dx++) {
      const d = Math.hypot(dx, dy * 1.6) / R;
      if (d < 1) s.add(cx + dx, cy + dy, pal.glow, g * 0.45 * (1 - d) ** 2);
    }
  }

  /** Where the reef is (rocks and coral, grown or not) in pixels at this size, and how far around it reaches. */
  reefAt(W: number, H: number): { x: number; y: number; r: number }[] {
    return [
      ...this.rocks.map(rk => ({ x: rk.u * W, y: rk.v * H, r: rk.r * PX * 2.2 })),
      ...this.coral.map(c => ({ x: c.u * W + c.ox * PX, y: c.v * H + c.oy * PX, r: 9 })),
    ];
  }

  /** Kelp, rising from the sand toward the surface (drawn over the water: its blades are near the top). */
  drawKelp(s: Surface, f: LifeFrame): void { this.drawPlants(s, f, 'kelp'); }

  /**
   * The coral: each head lit from the top-left in four shades, grown as far
   * as it has got (the newest growth pale), with a short shadow; every
   * shadow goes down first so none falls on a neighbour. At night the tips
   * glow softly, a little more when the music is louder.
   */
  private drawCoral(s: Surface, f: LifeFrame): void {
    const pal = f.pal, glowK = 0.12 * pal.bio * (0.5 + f.level);
    const edge = 1 - pal.bio; // in daylight, a darker edge against the bright sand
    for (const c of this.coral) if (c.g >= 0.01) drawShadow(s, c.sp, c.x, c.y, c.g, 1, edge);
    const T = pal.coral.map(c => tones(c, pal.bio));
    for (const c of this.coral) {
      if (c.g < 0.01) continue;
      const cols = T[c.col];
      drawSprite(s, c.sp, c.x, c.y, c.g, cols, 1, pal.glow, glowK);
      if (c.kind === 'anemone') drawTentacles(s, c.x, c.y, c.g * c.k, f.t, c.rot, f.gustX, cols, 1, pal.glow, glowK);
    }
  }

  /**
   * One kind of plant: seagrass clumps, seaweed or kelp, dark at the base and
   * light at the tips, swaying in segments with the waves, the current and
   * any gust (sprites.ts).
   */
  private drawPlants(s: Surface, f: LifeFrame, kind: PlantKind): void {
    const sway: Sway = {
      t: f.t, om: 0.7 + 1.3 * f.waveSpeed, sway: f.sway, gustX: f.gustX, gustY: f.gustY,
      flowA: Math.atan2(f.flowY, f.flowX), flowK: Math.min(1, Math.hypot(f.flowX, f.flowY) / 20),
    };
    const draw = kind === 'grass' ? drawGrass : kind === 'weed' ? drawWeed : drawKelp;
    for (const p of this.plants) if (p.kind === kind && p.g >= 0.01) draw(s, p.x, p.y, p.blades, p.g, sway, f.pal, 1, p.k);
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
    // a pufferfish's round shadow, near it (it swims low)
    for (const p of this.puffers) {
      const R = 4.2 + 2.6 * p.puff, cx = p.x + 2, cy = p.y + 3;
      for (let dy = -Math.ceil(R); dy <= R; dy++) for (let dx = -Math.ceil(R); dx <= R; dx++) if (dx * dx + dy * dy <= R * R) s.darken(cx + dx, cy + dy, 0.84);
    }
    // a turtle swims well above the sand: its shadow falls further off, and
    // softer, where the sand is deeper; the shape of its shell and flippers, turned with it
    // (up near the surface, further off still, and fainter and softer)
    for (const t of this.turtles) {
      const d = s.depthAt(t.x, t.y), ca = Math.cos(t.a), sa = Math.sin(t.a), up = t.up ?? 0;
      const cx = Math.round(t.x + 3 + 4 * d + 11 * up), cy = Math.round(t.y + 4 + 6 * d + 15 * up);
      const soft = Math.min(0.9, 0.18 + 0.22 * d + 0.4 * up); // the width of the soft edge, as a share of the shape
      const sz = TURTLE * (1 + 0.12 * up), dark = 0.8 + 0.05 * d + 0.1 * up, M = 16;
      for (let dy = -M; dy <= M; dy++) {
        for (let dx = -M; dx <= M; dx++) {
          const u = (dx * ca + dy * sa) / sz, v = (-dx * sa + dy * ca) / sz;
          const q = Math.min((u / 7.5) ** 2 + (v / 5.4) ** 2, ((u - 1.5) / 3.2) ** 2 + (v / 8.6) ** 2);
          if (q > 1) continue;
          if (q < 1 - soft) s.darken(cx + dx, cy + dy, dark);
          else if (((cx + dx + cy + dy) & 1) === 0) s.darken(cx + dx, cy + dy, Math.min(0.94, dark + 0.08)); // the soft edge, dithered
        }
      }
    }
  }

  /** The swimmers: three schools of fish and the turtles. */
  drawSwimmers(s: Surface, f: LifeFrame): void {
    const pal = f.pal;
    const lift = Math.min(1, 0.1 + f.level * 0.9) * 0.45; // louder → brighter
    const lit = (c: RGB, k: number): RGB => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k];
    for (const p of this.puffers) this.drawPuffer(s, p, pal);
    for (const t of this.turtles) if ((t.up ?? 0) <= 0.3) this.drawTurtle(s, t, pal);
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

  /**
   * A pufferfish from above: a chubby body, widest behind its head, with big
   * bulging eyes standing out at its sides, its pale belly showing round its
   * edge, dark spots over its back, tiny spines, a small beak, little fins
   * whirring behind its eyes and a fan of a tail. Blown up, it's a round
   * ball: the spots spread out and the spines stand out all round. Lit from
   * the top left, a dark outline all round.
   */
  private drawPuffer(s: Surface, p: Puffer, pal: Palette): void {
    const ca = Math.cos(p.a), sa = Math.sin(p.a), k = p.puff;
    const [body, dark] = pal.puffer;
    const lit = shade(body, 0.22), dim = shade(body, -0.22), belly = mixRGB(body, [255, 250, 232], 0.6 - 0.25 * pal.bio);
    const spot = mixRGB(body, dark, 0.75), fin = mixRGB(body, belly, 0.4), finD = shade(body, -0.1), eyeW = mixRGB(belly, [255, 255, 250], 0.6), eyeP = shade(dark, -0.6), eyeR = shade(dark, -0.2);
    const L = 6 + 1.2 * k, B = 4.4 + 2.8 * k;  // half its length and its width (a ball when blown up)
    const ER = 1.9;                            // its eyes' radius (a dark ring round a white with a big pupil)
    const eu = L * (0.36 - 0.06 * k), ev = B * 0.8; // where they are
    const R = 15, N = R * 2 + 1;
    const x0 = Math.floor(p.x) - R, y0 = Math.floor(p.y) - R;
    const grid: (RGB | null)[] = new Array(N * N).fill(null);
    const kick = Math.max(0, Math.sin(p.ph * 0.3)); // (its push: the tail beats harder through it)
    const whir = Math.sin(p.ph), sway = (1 - k) * Math.sin(p.ph * 0.6) * (0.25 + 0.6 * kick);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const dx = x0 + i + 0.5 - p.x, dy = y0 + j + 0.5 - p.y;
        const u = dx * ca + dy * sa, v = -dx * sa + dy * ca; // u: along it (head at +), v: across
        let c: RGB | null = null;
        // the body: rounded in front, tapering behind (round all over when blown up)
        const taper = u < 0 ? 1 - (1 - k) * 0.42 * Math.min(1, -u / L) ** 1.4 : 1;
        const q = (u / L) ** 2 + (v / (B * taper)) ** 2;
        // the eyes: big and bulging, out at its sides, looking forward
        const ed = Math.hypot(u - eu, Math.abs(v) - ev);
        if (ed <= ER) c = ed > ER - 0.55 ? eyeR : ed <= 0.85 && u - eu > -0.3 ? eyeP : eyeW;
        else if (q <= 1) {
          if (q > 0.72 - 0.12 * k) c = belly;  // its pale belly, showing round its edge
          else {
            const hl = -(dx * 0.6 + dy * 0.8) / (B + 1);
            c = hl > 0.45 ? lit : hl < -0.45 ? dim : body;
            // spots on its back (they spread as it swells)
            const su = (u + 20) / (1.9 + 1.1 * k), sv = (v + 20) / (1.9 + 1.1 * k);
            const fu = su - Math.round(su), fv = sv - Math.round(sv) - (Math.round(su) % 2 ? 0.5 : 0);
            if (fu * fu + (fv - Math.round(fv)) ** 2 < 0.07 && u < L * 0.55) c = spot;
          }
          // its beak: a small pale snout at the front
          if (u > L - 1.2 && Math.abs(v) < 1.1) c = Math.abs(v) < 0.4 && u > L - 0.6 ? dark : belly;
        } else {
          const rr = Math.hypot(u / L, v / (B * taper));
          // the tail: a fan behind, swinging a little
          const tu = u + L * 0.92, tv = v - sway * (-tu);
          if (tu < 0 && tu > -3.4 + k && Math.abs(tv) <= 0.7 - tu * 0.55) c = Math.abs(tv) < 0.5 && tu < -1.5 ? finD : fin;
          // the side fins, whirring, just behind the eyes
          else for (const side of [-1, 1]) {
            const fu = u - (eu - 2.4), fv = v - side * (B * taper + 0.6);
            if (fu > -1.4 + 0.9 * whir * side && fu < 0.7 && Math.abs(fv) < 1.3) { c = fin; break; }
          }
          // spines: tiny prickles at rest, standing right out when it's blown up
          if (!c) {
            const ang = Math.atan2(v / (B * taper), u / L), sp = ((ang / TAU) * 22 % 1 + 1) % 1;
            const on = Math.abs(sp - 0.5) > 0.38;
            const reach = 0.3 + 0.12 * k * k;    // how far they stand out (in its size)
            if (on && rr < 1 + reach && (k > 0.25 || u < L * 0.2)) c = rr > 1 + reach * 0.55 ? belly : dim;
          }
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
    if (pal.bio > 0.3) s.add(p.x, p.y, pal.glow, 0.15 * pal.bio);
  }

  /**
   * A sea turtle from above: a teardrop shell of plates (scutes) with dark
   * seams, a lighter middle to each and a ridged rim, lit from the top left;
   * a head with eyes and a beak that sways as it swims; long curved front
   * flippers that row (pale on the leading edge, darker at the tips); small
   * back flippers that kick out of time with them; a dark outline all round.
   */
  /** The turtles up near the surface (drawn over everything else in the water: they're nearer us). */
  drawHigh(s: Surface, pal: Palette): void {
    for (const t of this.turtles) if ((t.up ?? 0) > 0.3) this.drawTurtle(s, t, pal);
  }

  private drawTurtle(s: Surface, t: Turtle, pal: Palette): void {
    const ca = Math.cos(t.a), sa = Math.sin(t.a);
    const up = t.up ?? 0, TS = TURTLE * (1 + 0.45 * up); // nearer the surface, nearer us: bigger
    const sun = 0.1 * up * (1 - 0.6 * pal.bio);           // … and in brighter light
    const [shell, skin] = pal.turtle;
    const seam = shade(shell, -0.5), plate = shade(shell, 0.3), rimC = shade(shell, 0.12), rimSeam = shade(shell, -0.28);
    const skinL = shade(skin, 0.3), skinD = shade(skin, -0.35);
    const stroke = Math.sin(t.ph);          // the front flippers: forward, then the long sweep back
    const kick = Math.sin(t.ph + 2.2);      // the back ones, out of time
    const bob = 0.4 * Math.sin(t.ph * 0.5); // the head sways a little
    const bite = t.bite ?? 1, lunge = bite < TURTLE_BITE ? Math.sin(Math.PI * bite / TURTLE_BITE) : 0; // a bite: the head snaps forward and back
    const reach = 1.5 * lunge, gape = lunge > 0.25 && bite < TURTLE_BITE * 0.45; // (the beak open on the way out)
    // the scutes' centres: three down the middle, two each side
    const SC: [number, number][] = [[2.8, 0], [-0.5, 0], [-3.8, 0]];
    for (const side of [-1, 1]) for (const u of [1.2, -2.3]) SC.push([u, side * 3.3]);
    const R = Math.ceil(19 * TS / TURTLE), N = R * 2 + 1;
    const x0 = Math.floor(t.x) - R, y0 = Math.floor(t.y) - R;
    const grid: (RGB | null)[] = new Array(N * N).fill(null);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const dx = x0 + i + 0.5 - t.x, dy = y0 + j + 0.5 - t.y;
        const u = (dx * ca + dy * sa) / TS, v = (-dx * sa + dy * ca) / TS; // u: along the body (head at +), v: across
        let c: RGB | null = null;
        // the shell: rounder in front, drawn out to a point behind
        const su = (u - 0.4) / (u > 0.4 ? 5.4 : 7.6), sv = v / 5.1;
        const r = Math.sqrt(su * su + sv * sv);
        if (r <= 1) {
          if (r > 0.8) {
            // the rim: a ring of small plates
            const ang = Math.atan2(sv, su) * (13 / (2 * Math.PI));
            c = ang - Math.floor(ang) < 0.16 ? rimSeam : rimC;
          } else {
            let d1 = 1e9, d2 = 1e9;
            for (const [cu, cv] of SC) {
              const d = Math.hypot(u - cu, (v - cv) * 0.9);
              if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
            }
            c = d2 - d1 < 0.5 ? seam : d1 < 1.1 ? plate : shell;
          }
          // the dome catches the light on its upper left and falls off below right
          const hl = -(dx * 0.6 + dy * 0.8) / (6 * TS / TURTLE);
          if (hl > 0.4 && c !== seam) c = shade(c, 0.14);
          else if (hl < -0.45) c = shade(c, -0.14);
        } else {
          // the head, on a short neck, swaying
          const hu = u - 7.6 - reach, hv = v - bob;
          if ((hu / 2.8) ** 2 + (hv / 2.1) ** 2 <= 1 || (u > 5 && u < 6.6 + reach && Math.abs(hv) < 1.5)) {
            c = gape && hu > 1.9 && Math.abs(hv) < 0.55 ? seam               // the open beak
              : hu > 2 ? skin                                                // the beak
              : hu > 0.2 && hu < 1.4 && Math.abs(hv) > 0.85 ? seam           // the eyes
              : hu < -1.6 ? skin : skinL;                                    // the neck, the paler head
          } else {
            for (const side of [-1, 1]) {
              // a front flipper: a long blade from the shoulder, curving back as it goes
              const phi = side * (Math.PI / 2 + 0.2 - 0.65 * stroke);
              const fu = u - 3.3, fv = v - side * 4.1;
              const al = fu * Math.cos(phi) + fv * Math.sin(phi);
              let ac = -fu * Math.sin(phi) + fv * Math.cos(phi);
              ac += side * 0.045 * al * al;                                   // (the sweep back)
              const w = 1.9 * (1 - al / 10.5);
              if (al >= 0 && al <= 9 && Math.abs(ac) <= w) {
                const lead = -side * ac > w * 0.35;                           // the leading edge, toward the head
                c = al > 6.8 ? skinD : lead ? skinL : skin;
                break;
              }
              // a back flipper: a short paddle
              const bphi = side * (Math.PI / 2 + 0.85 + 0.35 * kick);
              const bu = u + 5, bv = v - side * 3.1;
              const bl = bu * Math.cos(bphi) + bv * Math.sin(bphi), bc = -bu * Math.sin(bphi) + bv * Math.cos(bphi);
              if (bl >= 0 && bl <= 3.6 && Math.abs(bc) <= 1.35 * (1 - bl / 5.5)) { c = bl > 2.4 ? skinD : skin; break; }
            }
            if (!c && (u + 7.9) ** 2 + v * v <= 0.9) c = skinD;               // the little tail
          }
        }
        grid[j * N + i] = c;
      }
    }
    const outline = 0.55 - 0.08 * up; // (crisper, nearer us)
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const c = grid[j * N + i];
        if (c) { s.blend(x0 + i, y0 + j, sun > 0 ? mixRGB(c, SUNLIT, sun) : c, 1); continue; }
        const near = (i > 0 && grid[j * N + i - 1]) || (i < N - 1 && grid[j * N + i + 1]) || (j > 0 && grid[(j - 1) * N + i]) || (j < N - 1 && grid[(j + 1) * N + i]);
        if (near) s.darken(x0 + i, y0 + j, outline);
      }
    }
  }
}

/** The light near the surface (a turtle coming up for air is washed toward it). */
const SUNLIT: RGB = [255, 252, 236];

/** How near (px) a turtle's body (from its tail to the tip of its beak) is to (x, y). */
function turtleGap(t: Turtle, x: number, y: number): number {
  const ca = Math.cos(t.a), sa = Math.sin(t.a);
  const ax = t.x - ca * 9, ay = t.y - sa * 9, bx = t.x + ca * 12, by = t.y + sa * 12;
  const k = clamp01(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / 441);
  return Math.hypot(x - ax - (bx - ax) * k, y - ay - (by - ay) * k);
}

const STAR_UP = [[0, -2], [-2, 0], [2, 0], [-1, 2], [1, 2]] as const, STAR_DOWN = [[0, 2], [-2, 0], [2, 0], [-1, -2], [1, -2]] as const;

/** How big a turtle is drawn (its shape is laid out at 1). */
const TURTLE = 1.1;
/** How far a turtle's mouth is from its middle, in pixels (at the beak). */
export const TURTLE_MOUTH = 10.2 * TURTLE;
/** How long a bite takes: the head snaps forward and back (seconds). */
export const TURTLE_BITE = 0.34;

/** The shells from above, a few pixels each ('a' lit, 'b' the shell, 'c' in shade, 'o' the outline): a scallop (its ribs fanning from the hinge), a conch, a spiral, a cockle. */
const SHELL_SP = [
  ['.ooooo.', 'oababao', 'oababao', '.oabao.', '..obo..', '.ooooo.'],
  ['.....oo', '....oao', '..ooabo', '.oaabbo', 'oabbbo.', 'obcbo..', '.ooo...'],
  ['.oooo..', 'oaaaao.', 'oaoooao', 'oaocbao', 'oaobbo.', '.oaao..', '..oo...'],
  ['..ooo..', '.oabao.', 'oababao', 'oababao', '.oabao.', '.oocoo.', '..ooo..'],
];
/** A shell's colour: cream, or the pale sand touched with one of the coral's pinks, oranges or lilacs. */
function shellColour(pal: Palette, k: number): RGB {
  const sand = pal.ramp[8];
  return k === 0 ? sand : mixRGB(sand, pal.coral[[4, 1, 2][k - 1]], 0.42);
}

function mixRGB(a: RGB, b: RGB, k: number): RGB {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** How strongly the plants sway: with the waves and the intensity. */
export const swayOf = (I: number, swell: number): number => 0.15 + 0.25 * I + 0.3 * smooth(0.8, 1, I) + 0.15 * swell;
