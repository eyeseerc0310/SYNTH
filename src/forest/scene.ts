// scene.ts — UNDERGROWTH's picture: the forest floor from straight above,
// and everything living on it, each part acting out its layer of the beat at
// the moment it's heard.
//
//   kick     mushroom caps bounce, the moss pulses out from them, plants lean
//   snare    beetles hop and a puff of spores pops up
//   hats     ants step forward in their lines (one step a hat); open hats
//            make the grass tips shimmer
//   perc     crickets flick, pebbles tick
//   bass     worms ripple, roots glow along their length
//   chords   flowers open and close, their colour following the chord
//   lead     the dragonfly (or a butterfly) flies the tune: higher notes
//            further up the screen; its path traces the melody
//   arp      fireflies blink in turn
//   texture  leaves drift down, dew gathers on the web, gusts sway the ferns
//   rain     each drop you hear is seen falling, and lands as it's heard: a
//            ring on a puddle, a little splash on the ground; quieter drops
//            fall between, at no particular moment; the light dims a little
//   snails   up to three crawl slowly, each in its own part of the floor,
//            head stretching out then the body sliding after it, leaving a
//            glistening trail that fades; each sings a held note and makes
//            for its height (higher notes further up the screen)
//   build / drop / breakdown   the light brightens and the bugs gather /
//            a burst of pollen and everything bounces / the light dims and
//            the bugs slow and scatter
//   fill     a ladybug runs across
//
// TIMING. Every event carries the moment it's heard. When it arrives (on the
// first frame at or after that moment) it starts its thing's clock at how
// late we already are, so a bounce is in the same place whichever frame
// first shows it. Hits have a quick attack and a smooth release.
//
// GROWTH. Nothing pops in. Plants grow and shrink back (each has its place
// in the order they come: the first mushrooms are first to push up); bugs
// walk, fly or jump in from the edges and leave the same way.

import { Ground } from './ground';
import { Paint } from './paint';
import * as S from './sprites';
import { mix, pack, type RGB } from '../shared/colour';
import { rng } from '../shared/noise';
import { POKE, RAIN_FALL, smooth, type BeatEvent, type EventType, type Layer, type Mix, type Section } from './life';
import type { Palette } from './palettes';

const TAU = Math.PI * 2;
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** A hit: up quickly, then a smooth fall. */
export const hitEnv = (age: number, rel = 0.2, att = 0.025): number => (age < 0 ? 0 : age < att ? Math.sin((age / att) * (Math.PI / 2)) : Math.exp(-(age - att) / rel));
/** A spring: out, back with a little overshoot, still. */
const springEnv = (age: number, rel = 0.28, hz = 2.4): number => (age < 0 ? 0 : age < 0.03 ? age / 0.03 : Math.exp(-(age - 0.03) / rel) * Math.cos((age - 0.03) * hz * TAU));
const FAR = 99;

export type LeadLook = 'dragonfly' | 'flute' | 'square' | 'bell';

export interface Frame {
  dt: number;        // seconds since the last frame (slows to 0 while paused)
  now: number;       // the clock the events are stamped on
  I: number;         // intensity 0–1, eased
  amt: Mix;          // how much of each layer is there (0–1), eased
  pal: Palette;
  events: BeatEvent[];
  bugs: number;      // the Bug amount setting, 0–1
  beat: number;      // one beat (s)
  lead: LeadLook;    // the lead's sound: a dragonfly for its own sound (and the square), else a butterfly
  calm: boolean;     // reduced motion: smaller moves, no flashes
}

// ---------- the things ----------
interface Mush { x: number; y: number; R: number; kind: number; rank: number; g: number; hit: number; v: number; cl: number; p: number }   // p: its note, 0 the biggest (lowest) … 1 the smallest
interface Cluster { x: number; y: number; r: number }
interface Flower { x: number; y: number; n: number; L: number; rot: number; hue: number; rank: number; g: number; open: number; col: RGB; age: number; rel: number; hit: number }
interface Fern { x: number; y: number; fronds: { a: number; L: number; bend: number }[]; rank: number; g: number; ph: number }
interface Tuft { x: number; y: number; blades: { a: number; L: number }[]; rank: number; g: number; sh: number }
interface Pebble { x: number; y: number; s: number; hit: number }
/** A worm's length (segments) and the gap between them (pixels). */
const WORM_SEGS = 26, WORM_GAP = 1.5;
interface Worm { seg: [number, number][]; a: number; ph: number; rank: number; g: number; rip: { age: number; v: number }[] }
interface Trail { pts: Float32Array; ang: Float32Array; n: number }
interface Ant { tr: number; s: number; to: number; side: number; f: number; scx: number; scy: number; sc: number; run: number; rt: number; walk: number }  // run: 0 marching, ±1 rushing off along the trail (−1: back the way it came)
const BEETLE = 0, LADY = 1, CRICKET = 2;
/** How fast an ant rushes off when there are too many (pixels a second). */
const ANT_RUSH = 70;
/** Bugs leaving head this far past the edge: beyond where they're dropped (20), so none can stop, or turn back, at the edge. */
const EXIT = 30;
interface Bug {
  kind: number; x: number; y: number; a: number; tx: number; ty: number; wait: number;
  leaving: boolean; runner: boolean;
  hop: number; hv: number; flip: number; fly: number; chirp: number;
  jump: { x0: number; y0: number; x1: number; y1: number; age: number; dur: number; h: number } | null;
}
interface Flyer { dragon: boolean; x: number; y: number; vx: number; vy: number; tx: number; ty: number; z: number; ph: number; rest: number; land: number; dir: number; leaving: boolean; trail: number[]; lay: number; beat: number }
interface Firefly { x: number; y: number; ph: number; blink: number; g: number; vx: number; vy: number }
interface Leaf { x: number; y: number; z: number; d: number; spin: number; kind: number; shape: number; L: number; age: number; fall: number }
interface Mote { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; c: RGB }
interface Ring { x: number; y: number; age: number; life: number; R: number; moss: boolean }
/** A raindrop: falling while its age is below 0 (from `h` px up, drifting `sx` across for each px down), landed after. */
interface Drop { x: number; y: number; age: number; fall: number; h: number; sx: number; v: number; big: boolean; pud: boolean; seed: number }
const SNAIL_TRAIL = 90;
interface Snail {
  x: number; y: number; a: number; rank: number; g: number;
  tx: number; ty: number; turn: number;   // where it's making for; when it picks somewhere new
  sing: number; ph: number;               // since its note last moved
  st: number;                             // its stride: the head reaches out, then the body catches up
  side: number;                           // which way it last went round something in its way
  trail: Float32Array; ti: number; tn: number; tl: number;   // the slime: x, y, time laid; the next slot; how many; since the last one
}
interface Web { x: number; y: number; R: number; spokes: number; rot: number; g: number; dew: number; dewLen: number; drip: number; sx: number; sy: number; move: number }

export interface Hit { kind: number; x: number; y: number; p?: number }

export class Scene {
  W = 0;
  H = 0;
  img!: ImageData;
  px = new Uint32Array(0);
  readonly ground = new Ground();
  private p = new Paint();
  /** Reduced motion (set by the page). */
  calm = false;
  /** How crowded it is for its size (the gallery's small floors are fuller). */
  dense = 1;
  private get area(): number { return ((this.W * this.H) / 72000) * this.dense; }

  // the layout (worked out for each size)
  private mush: Mush[] = [];
  private clusters: Cluster[] = [];
  private flowers: Flower[] = [];
  private ferns: Fern[] = [];
  private tufts: Tuft[] = [];
  private pebbles: Pebble[] = [];
  private worms: Worm[] = [];
  private trails: Trail[] = [];
  private web: Web | null = null;
  private rootGlow: { age: number; v: number }[][] = [];

  // what comes and goes
  private ants: Ant[] = [];
  private bugs: Bug[] = [];
  private flyers: Flyer[] = [];
  private flies: Firefly[] = [];        // the arp's fireflies, in a row
  private air: Firefly[] = [];          // fireflies in the air (night, Swarm)
  private leaves: Leaf[] = [];
  private motes: Mote[] = [];
  private dust: Mote[] = [];            // pollen hanging in the air at Swarm
  private rings: Ring[] = [];
  private birds: { x: number; y: number; vx: number; vy: number; age: number }[] = [];
  private drops: Drop[] = [];
  private snails: Snail[] = [];

  // the beat
  private time = 0;
  private lean = FAR; private leanV = 0;
  private drop = FAR;
  private gust = FAR;
  private chord = 0;
  private section: Section = 'groove';
  private light = 1;
  private lift = 0;
  /** The puddles: how full the hollows are (0–1), and how far the wet mud still reaches (it dries after). */
  private water = 0;
  private mud = 0;
  private flash = 0;
  private gather = 0;   // build: bugs gather (+1); breakdown: they scatter (-1)
  private slow = 1;
  private moss = 0;
  private puff = 0;
  private hatT = FAR;   // the last hat (the ants glint)
  private hatV = 0;
  private settled = false;

  resize(W: number, H: number): void {
    const oldW = this.W || W, oldH = this.H || H;
    this.W = W; this.H = H;
    this.img = new ImageData(W, H);
    this.px = new Uint32Array(this.img.data.buffer);
    this.p.bind(this.px, W, H);
    this.ground.resize(W, H);
    this.layout();
    // the bugs keep their places (stretched to the new size)
    const sx = W / oldW, sy = H / oldH;
    for (const b of this.bugs) { b.x *= sx; b.y *= sy; b.tx *= sx; b.ty *= sy; b.jump = null; }
    for (const f of this.flyers) { f.x *= sx; f.y *= sy; f.tx *= sx; f.ty *= sy; f.trail = []; }
    for (const a of this.ants) a.tr = Math.min(a.tr, this.trails.length - 1);
    for (const sn of this.snails) { sn.x *= sx; sn.y *= sy; sn.tx *= sx; sn.ty *= sy; sn.tn = 0; }
    this.leaves = []; this.motes = []; this.rings = []; this.drops = [];
    this.settled = false;
  }

  /** Where everything that stays put goes (the same every time for a size). */
  private layout(): void {
    const { W, H } = this, g = this.ground, r = rng(13);
    const A = this.area;
    const taken: { x: number; y: number; r: number }[] = [];
    const ok = (x: number, y: number, rr: number) => {
      if (x < 3 || y < 3 || x > W - 3 || y > H - 3) return false;
      for (const s of g.stones) if (Math.hypot(x - s.x, y - s.y) < s.r * 1.2 + rr) return false;
      if (g.dryDist(x, y) < rr + 2) return false;   // (clear of the hollows, even full)
      for (const t of taken) if (Math.hypot(x - t.x, y - t.y) < t.r + rr) return false;
      return true;
    };
    const place = (rr: number, tries = 40): [number, number] | null => {
      for (let i = 0; i < tries; i++) {
        const x = 4 + r() * (W - 8), y = 4 + r() * (H - 8);
        if (ok(x, y, rr)) { taken.push({ x, y, r: rr }); return [x, y]; }
      }
      return null;
    };
    // mushrooms in clusters, spread over the whole floor: each one goes where
    // it's furthest from the others and the edges (the best of a few tries;
    // clear of the stones and the corners' buttons), anywhere, puddles or not:
    // the floor is raised under it, so the water goes round it. A cluster
    // pushes up together, the next one after it.
    this.mush = []; this.clusters = [];
    const nc = Math.max(2, Math.round(5.5 * A));
    const spread = (rr: number): [number, number] | null => {
      let best: [number, number] | null = null, bd = -Infinity;
      for (let i = 0; i < 60; i++) {
        const x = rr + r() * (W - 2 * rr), y = rr + r() * (H - 2 * rr);
        if ((y < 20 && (x < 40 || x > W - 24)) || g.stones.some(s => Math.hypot(x - s.x, y - s.y) < s.r * 1.2 + rr)) continue;
        let d = Math.min(x, W - x, y, H - y) * 2;
        for (const c of this.clusters) d = Math.min(d, Math.hypot(x - c.x, y - c.y));
        for (const t of taken) d = Math.min(d, Math.hypot(x - t.x, y - t.y) - t.r);
        if (d > bd) { bd = d; best = [x, y]; }
      }
      if (best) taken.push({ x: best[0], y: best[1], r: rr });
      return best;
    };
    for (let c = 0; c < nc; c++) {
      const at = spread(14);
      if (!at) continue;
      const kind = c % 3, n = 2 + Math.floor(r() * 4), ci = this.clusters.length;
      this.clusters.push({ x: at[0], y: at[1], r: 9 });
      // the big one in the middle, the small ones round it (touching, not on top)
      const R0 = 7 + r() * 3.5, a0 = r() * TAU;
      for (let i = 0; i < n; i++) {
        const R = i === 0 ? R0 : 3.4 + r() * 2.6, a = a0 + i * 2.1 + r() * 0.5, d = i === 0 ? 0 : R0 + R * 0.8 + 0.5;
        this.mush.push({ x: at[0] + Math.cos(a) * d, y: at[1] + Math.sin(a) * d, R, kind, rank: (c + 0.15 + i * 0.12 + r() * 0.1) / nc, g: 0, hit: FAR, v: 0, cl: ci, p: 0 });
      }
    }
    g.keepDry(this.clusters.map(c => ({ x: c.x, y: c.y, r: 17 })));
    // each cap is a note, like a xylophone's bars: the biggest the lowest, the smallest the highest
    [...this.mush].sort((a, b) => b.R - a.R).forEach((m, i, all) => { m.p = all.length > 1 ? i / (all.length - 1) : 0.5; });
    this.mush.sort((a, b) => a.y - b.y);
    // ferns: big, few
    this.ferns = [];
    const nf = Math.max(1, Math.round(4.5 * A));
    for (let i = 0; i < nf; i++) {
      const at = place(10);
      if (!at) continue;
      const k = 6 + Math.floor(r() * 4), a0 = r() * TAU, fronds = [];
      for (let j = 0; j < k; j++) fronds.push({ a: a0 + (j / k) * TAU + (r() - 0.5) * 0.4, L: 17 + r() * 11, bend: (r() - 0.5) * 0.05 });
      this.ferns.push({ x: at[0], y: at[1], fronds, rank: (i + r() * 0.8) / nf, g: 0, ph: r() * TAU });
    }
    // flowers
    this.flowers = [];
    const nfl = Math.max(3, Math.round(16 * A));
    for (let i = 0; i < nfl; i++) {
      const at = place(4);
      if (!at) continue;
      this.flowers.push({ x: at[0], y: at[1], n: r() < 0.5 ? 5 : 6, L: 3 + Math.floor(r() * 2.2), rot: Math.floor(r() * 8), hue: r() < 0.65 ? 0 : 2, rank: r(), g: 0, open: 0.5, col: [200, 200, 200], age: FAR, rel: 0.4, hit: FAR });
    }
    // grass tufts
    this.tufts = [];
    const nt = Math.round(26 * A);
    for (let i = 0; i < nt; i++) {
      const at = place(2.5, 20);
      if (!at) continue;
      const k = 4 + Math.floor(r() * 4), blades = [];
      for (let j = 0; j < k; j++) blades.push({ a: -Math.PI / 2 + (r() - 0.5) * 2.6, L: 3 + r() * 3.5 });
      this.tufts.push({ x: at[0], y: at[1], blades, rank: r(), g: 0, sh: FAR });
    }
    // pebbles: always there (the bare floor has them)
    this.pebbles = [];
    const np = Math.round(30 * A);
    for (let i = 0; i < np; i++) {
      const at = place(1.2, 10);
      if (at) this.pebbles.push({ x: at[0], y: at[1], s: r() < 0.3 ? 2 : 1, hit: FAR });
    }
    // the web, strung between two plants (it waits for its spider)
    const wat = place(11);
    this.web = wat ? { x: wat[0], y: wat[1], R: 9 + r() * 3, spokes: 9 + Math.floor(r() * 3), rot: r() * TAU, g: this.web?.g ?? 0, dew: FAR, dewLen: 1, drip: FAR, sx: 0, sy: 0, move: 6 } : null;
    // worms: three places to come up
    const keepW = this.worms;
    this.worms = [];
    for (let i = 0; i < 3; i++) {
      const at = place(5, 20) ?? [W * (0.2 + 0.3 * i), H * 0.6];
      const a = r() * TAU, seg: [number, number][] = [];
      for (let k = 0; k < WORM_SEGS; k++) seg.push([at[0] - Math.cos(a) * k * WORM_GAP, at[1] - Math.sin(a) * k * WORM_GAP]);
      this.worms.push({ seg, a, ph: r() * TAU, rank: (i + 0.2) / 3, g: keepW[i]?.g ?? 0, rip: [] });
    }
    // two ant trails, edge to edge, a little past each edge (they come and go out of sight)
    this.trails = [];
    for (let i = 0; i < 2; i++) {
      const sideA = i === 0 ? 0 : 2;
      const P = (side: number): [number, number] => side === 0 ? [-6, H * (0.2 + 0.6 * r())] : side === 1 ? [W + 6, H * (0.2 + 0.6 * r())] : side === 2 ? [W * (0.2 + 0.6 * r()), -6] : [W * (0.2 + 0.6 * r()), H + 6];
      // (the driest of a few ways across: ants go round the puddles)
      let pts: number[] = [], wet = Infinity;
      for (let tries = 0; tries < 8 && wet > 0; tries++) {
        const [x0, y0] = P(sideA), [x2, y2] = P(sideA + 1);
        const x1 = W * (0.25 + 0.5 * r()), y1 = H * (0.25 + 0.5 * r());
        // a curve, then walked at one pixel a step
        const raw: number[] = [];
        for (let k = 0; k <= 400; k++) {
          const t = k / 400, u = 1 - t;
          raw.push(u * u * x0 + 2 * u * t * x1 + t * t * x2 + Math.sin(t * 9 + i) * 3, u * u * y0 + 2 * u * t * y1 + t * t * y2 + Math.cos(t * 7 + i) * 3);
        }
        const way: number[] = [raw[0], raw[1]];
        let lx = raw[0], ly = raw[1], w = 0;
        for (let k = 2; k < raw.length; k += 2) {
          const d = Math.hypot(raw[k] - lx, raw[k + 1] - ly);
          if (d >= 1) { lx = raw[k]; ly = raw[k + 1]; way.push(lx, ly); if (g.dryDist(lx, ly) < 2) w++; }
        }
        if (w < wet) { wet = w; pts = way; }
      }
      const n = pts.length / 2, ang = new Float32Array(n);
      for (let k = 0; k < n; k++) { const a = Math.max(0, k - 2), b = Math.min(n - 1, k + 2); ang[k] = Math.atan2(pts[b * 2 + 1] - pts[a * 2 + 1], pts[b * 2] - pts[a * 2]); }
      this.trails.push({ pts: Float32Array.from(pts), ang, n });
    }
    this.rootGlow = this.ground.roots.map(() => []);
    // the snails (made once; they keep their places when the size changes)
    if (!this.snails.length) for (let i = 0; i < 3; i++) {
      let x = 0, y = 0;
      for (let k = 0; k < 40; k++) {
        x = ((i + 0.2 + 0.6 * r()) / 3) * W; y = (0.2 + 0.6 * r()) * H;   // each in its own third
        if (g.dryDist(x, y) > 8 && !g.stones.some(s => Math.hypot(x - s.x, y - s.y) < s.r + 6)) break;
      }
      this.snails.push({ x, y, a: r() * TAU, rank: [0, 0.34, 0.67][i], g: 0, tx: x, ty: y, turn: 0, sing: FAR, ph: r() * TAU, st: r() * TAU, side: i % 2 ? 1 : -1, trail: new Float32Array(SNAIL_TRAIL * 3), ti: 0, tn: 0, tl: 0 });
    }
    // the arp's fireflies keep their row
    if (!this.flies.length) for (let i = 0; i < 8; i++) this.flies.push({ x: 0, y: 0, ph: Math.random() * TAU, blink: FAR, g: 0, vx: 0, vy: 0 });
  }

  // ---------- the beat ----------
  private ev(e: BeatEvent, f: Frame): void {
    const age = Math.max(0, f.now - e.t), motion = f.calm ? 0.4 : 1;
    const layerAmt = (L: Layer) => Math.max(0.12, f.amt[L]);
    const v = (L: Layer) => clamp(e.vel / layerAmt(L));
    switch (e.type as EventType) {
      case 'kick': {
        const k = v('kick');
        for (const m of this.mush) { m.hit = age; m.v = k * motion; }
        this.lean = age; this.leanV = k * motion * smooth(0, 0.5, f.amt.kick);
        // the moss pulses out from each cluster that's up
        for (const c of this.clusters) {
          if (!this.mush.some(m => m.cl === this.clusters.indexOf(c) && m.g > 0.4)) continue;
          this.rings.push({ x: c.x, y: c.y, age, life: 0.5, R: 16, moss: true });
        }
        break;
      }
      case 'snare': case 'clap': case 'rim': case 'ghost': {
        const k = v('snare') * (e.type === 'ghost' ? 0.35 : e.type === 'rim' ? 0.6 : 1);
        // the crack: every beetle on its feet jumps, kicking up dust; ladybugs flick their wings open
        for (const b of this.bugs) {
          if (b.kind === BEETLE && b.flip > 1.6) { b.hop = age; b.hv = k * motion; if (k > 0.5 && !f.calm) this.puffAt(b.x, b.y + 1, 3, f.pal.spore, 9, 3, 0.5); }
          else if (b.kind === LADY && b.fly < 0) { b.hop = age; b.hv = k; }
        }
        if (e.type !== 'ghost' && e.type !== 'rim') this.spores(f, k);
        break;
      }
      case 'hat':
        // each tick: the ants step together, and catch the light
        for (const a of this.ants) { a.to += 2.4; a.f++; }
        this.hatT = age; this.hatV = 0.6 * v('hats');
        break;
      case 'ohat':
        for (const a of this.ants) { a.to += 3.2; a.f++; }
        this.hatT = age; this.hatV = v('hats');
        for (const t of this.tufts) t.sh = age - (t.x / this.W) * 0.12;   // a ripple across the grass
        break;
      case 'perc': {
        if (e.idx === 1 || e.idx === 3) {
          // woodblock, click: a pebble ticks (in turn)
          if (this.pebbles.length) this.pebbles[(this.puff++ * 7) % this.pebbles.length].hit = age;
        } else {
          const cr = this.bugs.filter(b => b.kind === CRICKET && !b.jump);
          if (cr.length) this.leap(cr[this.puff++ % cr.length], 8 + 10 * v('perc'), 0.28);
          else if (this.pebbles.length) this.pebbles[(this.puff++ * 7) % this.pebbles.length].hit = age;
        }
        break;
      }
      case 'bass': {
        const k = v('bass');
        for (const w of this.worms) if (w.g > 0.05) w.rip.push({ age, v: k });
        if (this.rootGlow.length) this.rootGlow[(e.idx >>> 0) % this.rootGlow.length].push({ age, v: k });
        break;
      }
      case 'chord': {
        this.chord = e.idx;
        const k = v('chords');
        for (const fl of this.flowers) {
          fl.age = age; fl.rel = Math.max(0.12, (e.dur ?? 0.4) * 0.55); fl.open = Math.max(fl.open, 0.3 * k);
          // each chord: a breath of pollen from the open ones
          if (fl.g > 0.6 && !f.calm) this.puffAt(fl.x, fl.y, 2, f.pal.pollen, 6, 5, 1.1);
        }
        break;
      }
      case 'lead':
        for (const fy of this.flyers) {
          this.flyTo(fy, clamp(e.pitch ?? 0.5));
          fy.beat = age;
          if (!f.calm) this.puffAt(fy.x, fy.y, 3, fy.dragon ? f.pal.wing[2] : f.pal.wing[0], 5, 2, 0.7);
        }
        break;
      case 'arp': {
        const n = this.flies.filter(q => q.g > 0.3).length || 1;
        this.flies[e.idx % n].blink = age;
        break;
      }
      case 'leaf': this.dropLeaf(); break;
      case 'gust':
        this.gust = age;
        if (f.amt.texture > 0.1) { this.dropLeaf(); if (Math.random() < 0.5) this.dropLeaf(); }
        break;
      case 'fx':
        if (this.web && this.web.g > 0.3) { this.web.dew = age; this.web.dewLen = e.dur ?? 1; }
        break;
      case 'bird':
        if (f.pal.bio < 0.5) {
          const fromLeft = Math.random() < 0.5, y = rnd(0.1, 0.9) * this.H;
          this.birds.push({ x: fromLeft ? -20 : this.W + 20, y, vx: (fromLeft ? 1 : -1) * this.W / 1.3, vy: rnd(-20, 20), age });
        }
        break;
      case 'cricket': {
        const cr = this.bugs.filter(b => b.kind === CRICKET);
        if (cr.length) cr[e.idx % cr.length].chirp = age;
        break;
      }
      case 'fill':
        if (f.bugs > 0.02) this.runner();
        break;
      case 'build': this.section = 'build'; break;
      case 'breakdown': this.section = 'breakdown'; break;
      case 'groove': this.section = 'groove'; break;
      case 'drop': {
        this.section = 'drop';
        this.drop = age;
        if (!f.calm) this.flash = 0.35;
        this.burst(f);
        for (const b of this.bugs) if (b.kind === BEETLE) { b.hop = age; b.hv = motion; }
        for (const fl of this.flowers) { fl.age = age; fl.rel = 0.6; }
        for (const t of this.tufts) t.sh = age;
        break;
      }
      case 'touch': {
        const x = (e.x ?? 0.5) * this.W, y = (e.y ?? 0.5) * this.H;
        this.rings.push({ x, y, age, life: 0.7, R: 12, moss: false });
        for (const m of this.mush) if (Math.hypot(m.x - x, m.y - y) < 16) { m.hit = age; m.v = 0.8 * motion; }
        for (const fl of this.flowers) if (Math.hypot(fl.x - x, fl.y - y) < 16) fl.hit = age;
        for (const t of this.tufts) if (Math.hypot(t.x - x, t.y - y) < 18) t.sh = age;
        break;
      }
      case 'poke': this.poked(e.idx, (e.x ?? 0.5) * this.W, (e.y ?? 0.5) * this.H, age, f); break;
      case 'rain': {
        // a drop you hear: it's handed over while still falling, and lands as
        // it's heard, in a puddle (the plip; a ring spreads) or anywhere on
        // the ground (before Start there's no sound: it just falls)
        let x = rnd(4, this.W - 4), y = rnd(4, this.H - 4);
        const at = e.idx === 1 ? this.ground.waterSpot() : null;
        if (at) [x, y] = at;
        const lead = e.t - f.now;
        this.rainDrop(x, y, lead > 0.01 ? Math.min(lead, RAIN_FALL) : RAIN_FALL, RAIN_FALL, v('rain') * rnd(0.75, 1), true);
        break;
      }
      case 'snail': {
        const sn = this.snails[e.idx];
        if (!sn) break;
        sn.sing = age;
        // higher notes further up the screen (as a tap on the ground plays them)
        sn.ty = (0.86 - 0.72 * clamp(e.pitch ?? 0.5)) * this.H;
        break;
      }
    }
  }

  /** A puff of spores (or dust) from near a beetle, a mushroom or the moss. */
  private spores(f: Frame, k: number): void {
    const beetles = this.bugs.filter(b => b.kind === BEETLE && !b.leaving);
    const caps = this.mush.filter(m => m.g > 0.5);
    let x: number, y: number;
    const i = this.puff++;
    if (beetles.length && i % 2 === 0) { const b = beetles[i % beetles.length]; x = b.x; y = b.y; }
    else if (caps.length) { const m = caps[(i * 5) % caps.length]; x = m.x; y = m.y; }
    else { x = rnd(0.2, 0.8) * this.W; y = rnd(0.2, 0.8) * this.H; }
    const n = Math.round((f.calm ? 4 : 7) * (0.5 + k));
    for (let j = 0; j < n; j++) {
      const a = Math.random() * TAU, sp = rnd(4, 14);
      this.motes.push({ x, y, z: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: rnd(4, 9), age: 0, life: rnd(0.6, 1.3), c: f.pal.spore });
    }
  }

  /** A few motes from (x, y): pollen, dust or a wing's sparkle. */
  private puffAt(x: number, y: number, n: number, c: RGB, sp: number, up: number, life = 0.8): void {
    if (this.motes.length > 260) return;
    for (let j = 0; j < n; j++) {
      const a = Math.random() * TAU, v = rnd(sp * 0.4, sp);
      this.motes.push({ x, y, z: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(up * 0.5, up), age: 0, life: rnd(life * 0.6, life), c });
    }
  }

  /** The drop: pollen bursts up from the flowers (or the middle). */
  private burst(f: Frame): void {
    const open = this.flowers.filter(fl => fl.g > 0.5);
    const n = f.calm ? 24 : 60;
    for (let j = 0; j < n; j++) {
      const src = open.length ? open[j % open.length] : { x: this.W / 2, y: this.H / 2 };
      const a = Math.random() * TAU, sp = rnd(8, f.calm ? 14 : 30);
      this.motes.push({ x: src.x, y: src.y, z: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: rnd(6, 14), age: 0, life: rnd(1.2, 2.4), c: f.pal.pollen });
    }
  }

  private dropLeaf(): void {
    // (big leaves, like those on the floor: a few at a time)
    if (this.leaves.length > 3) return;
    this.leaves.push({ x: rnd(0.1, 0.9) * this.W, y: rnd(0.1, 0.9) * this.H, z: 1, d: Math.floor(Math.random() * 16), spin: rnd(-1.6, 1.6), kind: Math.floor(Math.random() * 3), shape: Math.floor(Math.random() * 3), L: [10, 13, 16][Math.floor(Math.random() * 3)], age: 0, fall: rnd(3, 4) });
  }

  /** A ladybug runs right across (a fill). */
  private runner(): void {
    if (this.bugs.filter(b => b.runner).length > 1) return;
    const left = Math.random() < 0.5, y = rnd(0.15, 0.85) * this.H;
    const b = this.newBug(LADY, left ? -6 : this.W + 6, y);
    b.runner = true;
    b.tx = left ? this.W + EXIT : -EXIT; b.ty = y + rnd(-0.2, 0.2) * this.H;
    b.a = Math.atan2(b.ty - y, b.tx - b.x);
    this.bugs.push(b);
  }

  private newBug(kind: number, x: number, y: number): Bug {
    return { kind, x, y, a: Math.atan2(this.H / 2 - y, this.W / 2 - x), tx: x, ty: y, wait: 0, leaving: false, runner: false, hop: FAR, hv: 0, flip: FAR, fly: -1, chirp: FAR, jump: null };
  }

  /** A cricket jumps (`d` pixels, roughly the way it faces). */
  private leap(b: Bug, d: number, dur: number, toward?: [number, number]): void {
    let a = b.a + rnd(-0.7, 0.7);
    if (toward) a = Math.atan2(toward[1] - b.y, toward[0] - b.x);
    else {
      // keep in the picture, and off the water
      const nx = b.x + Math.cos(a) * d, ny = b.y + Math.sin(a) * d;
      if (nx < 6 || ny < 6 || nx > this.W - 6 || ny > this.H - 6) a = Math.atan2(this.H / 2 - b.y, this.W / 2 - b.x) + rnd(-0.5, 0.5);
    }
    b.a = a;
    b.jump = { x0: b.x, y0: b.y, x1: b.x + Math.cos(a) * d, y1: b.y + Math.sin(a) * d, age: 0, dur, h: Math.min(4, d / 4) };
  }

  private flyTo(fy: Flyer, pitch: number): void {
    fy.rest = 0;
    fy.land = -1;
    if (fy.leaving) return;
    const W = this.W;
    let tx = fy.x + fy.dir * rnd(0.07, 0.18) * W;
    if (tx < W * 0.08 || tx > W * 0.92) { fy.dir *= -1; tx = fy.x + fy.dir * rnd(0.07, 0.18) * W; }
    fy.tx = clamp(tx, W * 0.05, W * 0.95);
    fy.ty = this.H * (0.88 - 0.76 * pitch);
    if (this.gather > 0) { fy.tx += (W / 2 - fy.tx) * 0.4 * this.gather; }
  }

  private poked(kind: number, x: number, y: number, age: number, f: Frame): void {
    const near = <T extends { x: number; y: number }>(list: T[]) => list.reduce<T | null>((best, b) => (!best || Math.hypot(b.x - x, b.y - y) < Math.hypot(best.x - x, best.y - y) ? b : best), null);
    if (kind === POKE.beetle) { const b = near(this.bugs.filter(q => q.kind === BEETLE)); if (b) b.flip = age; }
    else if (kind === POKE.ladybug) { const b = near(this.bugs.filter(q => q.kind === LADY && q.fly < 0)); if (b) { b.fly = age; b.leaving = true; } }
    else if (kind === POKE.cricket) { const b = near(this.bugs.filter(q => q.kind === CRICKET)); if (b) this.leap(b, 14, 0.34); }
    else if (kind === POKE.ants) {
      for (const a of this.ants) {
        const [ax, ay] = this.antAt(a);
        const d = Math.hypot(ax - x, ay - y);
        if (d > 16) continue;
        const ang = Math.atan2(ay - y, ax - x) + rnd(-0.6, 0.6), push = (16 - d) * 0.6 + 4;
        a.scx = Math.cos(ang) * push; a.scy = Math.sin(ang) * push; a.sc = age;
      }
    } else if (kind === POKE.mushroom) {
      const m = near(this.mush.filter(q => q.g > 0.4));
      if (m) { m.hit = age; m.v = f.calm ? 0.5 : 1.4; this.spores(f, 0.8); }
    }
  }

  // ---------- each frame ----------
  update(f: Frame): void {
    const dt = f.dt, a = f.amt;
    this.time += dt;
    for (const e of f.events) this.ev(e, f);
    const k = (tc: number) => 1 - Math.exp(-dt / tc);
    const first = !this.settled;
    this.settled = true;
    const grow = (g: number, to: number, rate: number) => (first ? to : g + clamp(to - g, -rate * dt, rate * dt));

    // the light and the bugs' mood follow the section
    const sec = this.section;
    const lightTo = (sec === 'build' ? 1.45 : sec === 'drop' ? 1.12 : sec === 'breakdown' ? 0.62 : 1) * (1 - 0.22 * a.rain);
    this.light += (lightTo - this.light) * k(sec === 'build' ? 3 : 0.8);
    this.lift += ((sec === 'build' ? 0.05 : sec === 'breakdown' ? -0.07 : 0) - this.lift) * k(1.2);
    this.gather += ((sec === 'build' ? 1 : sec === 'breakdown' ? -1 : 0) - this.gather) * k(1.5);
    this.slow += ((sec === 'breakdown' ? 0.45 : 1) - this.slow) * k(1);
    this.flash *= Math.exp(-dt / 0.35);
    // moss spreads as the beat fills out
    const mossTo = Math.min(0.78, 0.8 * (0.15 * a.texture + 0.25 * a.chords + 0.3 * a.kick + 0.15 * a.bass + 0.05 * (a.hats + a.perc) + 0.12 * a.snare));
    this.moss = first ? mossTo : this.moss + (mossTo - this.moss) * k(2.5);

    // ages
    this.lean += dt; this.drop += dt; this.gust += dt;
    for (const m of this.mush) { m.hit += dt; m.g = grow(m.g, m.rank < a.kick ? 1 : 0, 0.35); }
    for (const fl of this.flowers) {
      fl.age += dt; fl.hit += dt;
      fl.g = grow(fl.g, fl.rank < a.chords ? 1 : 0, 0.3);
      const to = 0.5 + 0.5 * Math.max(hitEnv(fl.age, fl.rel, 0.1), 0.6 * hitEnv(fl.hit, 0.4, 0.06));
      fl.open += (to - fl.open) * k(to > fl.open ? 0.05 : 0.18);
      const want = f.pal.flower[(this.chord + fl.hue) % f.pal.flower.length];
      fl.col = first ? want : mix(fl.col, want, k(0.25));
    }
    const fernWant = a.texture * (0.35 + 0.65 * f.I) + 0.3 * a.bass;
    for (const fe of this.ferns) fe.g = grow(fe.g, fe.rank < fernWant ? 1 : 0, 0.22);
    const grassWant = Math.max(a.hats, a.texture * 0.4, a.perc * 0.6);
    for (const t of this.tufts) { t.sh += dt; t.g = grow(t.g, t.rank < grassWant ? 1 : 0, 0.5); }
    for (const pb of this.pebbles) pb.hit += dt;
    for (const rg of this.rootGlow) { for (const q of rg) q.age += dt; while (rg.length && rg[0].age > 1.2) rg.shift(); }
    if (this.web) {
      const w = this.web;
      w.g = grow(w.g, a.texture > 0.18 ? 1 : 0, 0.25);
      w.dew += dt;
      if (w.dew > w.dewLen && w.dew - dt <= w.dewLen) w.drip = 0;   // the swell lands: a drop falls
      w.drip += dt;
      // the spider waits; now and then it moves a little
      w.move -= dt * this.slow;
      if (w.move < 0) { w.move = rnd(5, 12); const ang = Math.random() * TAU, d = Math.random() < 0.5 ? 0 : rnd(2, w.R * 0.6); w.sx = Math.cos(ang) * d; w.sy = Math.sin(ang) * d; }
    }

    this.updateWater(f, first);
    this.updateWorms(f, first);
    this.updateAnts(f, first);
    this.updateBugs(f, first);
    this.updateFlyers(f, first);
    this.updateFireflies(f, first);
    this.updateSnails(f, first);
    this.updateRain(f);

    // leaves, specks, rings, birds
    for (const l of this.leaves) {
      l.age += dt;
      l.z = Math.max(0, 1 - l.age / l.fall);
      if (l.z > 0) l.d = (l.d + l.spin * dt * 2 + 16) % 16;
    }
    this.leaves = this.leaves.filter(l => l.age < l.fall + 9);
    for (const m of this.motes) {
      m.age += dt;
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      m.vx *= Math.exp(-dt * 1.6); m.vy *= Math.exp(-dt * 1.6); m.vz -= 9 * dt;
      if (m.z < 0) { m.z = 0; m.vz = 0; }
    }
    this.motes = this.motes.filter(m => m.age < m.life);
    if (this.motes.length > 400) this.motes.splice(0, this.motes.length - 400);
    const dustWant = Math.round(46 * smooth(0.78, 1, f.I) * Math.max(a.chords, a.lead) * (f.calm ? 0.5 : 1));
    while (this.dust.length < dustWant) this.dust.push({ x: rnd(0, this.W), y: rnd(0, this.H), z: rnd(0, 1), vx: rnd(-3, 3), vy: rnd(-3, 3), vz: 0, age: first ? 1 : 0, life: rnd(6, 14), c: f.pal.pollen });
    for (const d of this.dust) {
      d.age += dt;
      d.vx += Math.sin(this.time * 0.7 + d.life) * dt * 2; d.vy += Math.cos(this.time * 0.6 + d.life * 1.3) * dt * 2;
      d.x += d.vx * dt * this.slow; d.y += d.vy * dt * this.slow;
      if (d.x < -2) d.x += this.W + 4; else if (d.x > this.W + 2) d.x -= this.W + 4;
      if (d.y < -2) d.y += this.H + 4; else if (d.y > this.H + 2) d.y -= this.H + 4;
      if (d.age > d.life) { d.age = 0; d.x = rnd(0, this.W); d.y = rnd(0, this.H); }
    }
    if (this.dust.length > dustWant) {
      // the ones over the count fade out rather than vanish
      for (let i = dustWant; i < this.dust.length; i++) if (this.dust[i].age < this.dust[i].life - 1) this.dust[i].age = this.dust[i].life - 1;
      this.dust = this.dust.filter((d, i) => i < dustWant || d.age < d.life);
    }
    for (const r of this.rings) r.age += dt;
    this.rings = this.rings.filter(r => r.age < r.life);
    for (const b of this.birds) { b.age += dt; b.x += b.vx * dt; b.y += b.vy * dt; }
    this.birds = this.birds.filter(b => b.x > -40 && b.x < this.W + 40 && b.age < 4);
  }

  /**
   * The puddles fill as it rains: the harder it rains, the fuller they get,
   * and the sooner. Once the rain stops (or eases) they go down slowly, and
   * the wet mud round them dries after them.
   */
  private updateWater(f: Frame, first: boolean): void {
    const rain = f.amt.rain, want = rain > 0.005 ? Math.pow(rain, 0.8) : 0;
    if (first) this.water = this.mud = want;
    else if (want > this.water) this.water = Math.min(want, this.water + (0.012 + 0.05 * rain) * f.dt);
    else this.water = Math.max(want, this.water - 0.022 * f.dt);
    this.mud = Math.max(this.water, this.mud - 0.016 * f.dt);
    this.ground.setWater(this.water, this.mud);
  }

  /** A raindrop, `left` seconds from landing at (x, y) after falling for `fall`; `big`: one you hear. */
  private rainDrop(x: number, y: number, left: number, fall: number, v: number, big: boolean): void {
    if (this.drops.length >= 300) return;
    const sp = rnd(190, 230);   // px a second, near the ground
    this.drops.push({
      x, y, age: -left, fall, h: fall * sp, v, big, pud: this.ground.isWater(x, y), seed: Math.random(),
      sx: 0.22 + 0.08 * Math.sin(this.time * 0.21) + rnd(-0.05, 0.05),
    });
  }

  /** Raindrops: they fall and land; and smaller ones fall between those you hear, at no particular moment, more the harder it rains. */
  private updateRain(f: Frame): void {
    const dt = f.dt;
    for (const d of this.drops) d.age += dt;
    this.drops = this.drops.filter(d => d.age < (d.big ? (d.pud ? 1.2 : 1.5) : (d.pud ? 0.75 : 0.9)));
    let n = (f.calm ? 0.35 : 1) * f.amt.rain * (this.W * this.H) / 1700 * dt;
    while (n > 0) {
      if (n < 1 && Math.random() > n) break;
      n--;
      const fall = rnd(0.15, 0.24);
      this.rainDrop(rnd(0, this.W), rnd(0, this.H), fall, fall, rnd(0.25, 0.5), false);
    }
  }

  /**
   * The snails: out of their shells as the slider rises; they crawl slowly
   * toward their note's height, each in its own part of the floor and
   * keeping its distance from the others, steering round the water. They go
   * as snails do: the head stretches out ahead, then the body slides up
   * after it.
   */
  private updateSnails(f: Frame, first: boolean): void {
    const dt = f.dt, amt = f.amt.snails, m = 14;
    for (const [i, sn] of this.snails.entries()) {
      const to = sn.rank < amt - 0.005 ? 1 : 0;
      sn.g = first ? to : sn.g + clamp(to - sn.g, -0.35 * dt, 0.25 * dt);
      sn.sing += dt;
      sn.ph += dt;
      sn.tl += dt;
      if (sn.g <= 0) continue;
      // somewhere new to go now and then (across), its height from its note
      sn.turn -= dt;
      if (sn.turn < 0 || Math.abs(sn.tx - sn.x) < 4) { sn.turn = rnd(14, 26); sn.tx = ((i + rnd(0.15, 0.85)) / 3) * this.W; }
      const out = clamp((sn.g - 0.5) * 2);
      sn.st += dt * (TAU / 2.8) * out * this.slow * (f.calm ? 0.6 : 1);
      const gx0 = sn.tx - sn.x, gy0 = clamp(sn.ty, m, this.H - m) - sn.y, gl = Math.hypot(gx0, gy0) || 1;
      // slow as it nears where it's going; quick as its body catches its head up, slow as the head reaches
      const sp = 2.8 * out * this.slow * (f.calm ? 0.6 : 1) * clamp(gl / 12, 0.25, 1) * (1 - 0.85 * Math.sin(sn.st));
      let gx = gx0 / gl, gy = gy0 / gl;
      for (const o of this.snails) {
        if (o === sn || o.g < 0.3) continue;
        const dx = sn.x - o.x, dy = sn.y - o.y, d = Math.hypot(dx, dy);
        if (d > 0.01 && d < 44) { const w = 2.2 * (1 - d / 44); gx += (dx / d) * w; gy += (dy / d) * w; }
      }
      let head = Math.atan2(gy, gx);
      // keep out of the puddles and off the big stones: if the way it wants is
      // blocked a little ahead, the nearest way round that isn't (trying the
      // side it went round last time first, so it follows the edge round)
      const g = this.ground;
      const clear = (an: number) => {
        const ax = sn.x + Math.cos(an) * 12, ay = sn.y + Math.sin(an) * 12;
        return g.wetDist(ax, ay) >= 3 && !g.stones.some(s => Math.hypot(ax - s.x, ay - s.y) < s.r + 3);
      };
      if (!clear(head)) {
        search: for (let k = 1; k <= 9; k++) for (const sd of [sn.side, -sn.side]) {
          if (clear(head + sd * k * 0.35)) { head += sd * k * 0.35; sn.side = sd; break search; }
        }
      }
      let d = head - sn.a; d = Math.atan2(Math.sin(d), Math.cos(d));
      sn.a += clamp(d, -0.6 * dt, 0.6 * dt) + Math.sin(sn.ph * 0.7) * 0.05 * dt;
      // and never into the water itself (it stops, and turns, till the way is clear)
      const nx = clamp(sn.x + Math.cos(sn.a) * sp * dt, m, this.W - m), ny = clamp(sn.y + Math.sin(sn.a) * sp * dt, m, this.H - m);
      const fc = Math.cos(sn.a) * 10, fs = Math.sin(sn.a) * 10;
      if (g.wetDist(nx + fc, ny + fs) >= 1 || g.wetDist(sn.x + fc, sn.y + fs) < 1) { sn.x = nx; sn.y = ny; }
      // the slime, from its tail: a point every pixel and a half it moves
      const tx = sn.x - Math.cos(sn.a) * 8, ty = sn.y - Math.sin(sn.a) * 8;
      const li = ((sn.ti + SNAIL_TRAIL - 1) % SNAIL_TRAIL) * 3;
      if (!sn.tn || Math.hypot(tx - sn.trail[li], ty - sn.trail[li + 1]) > 1.5) {
        const k = sn.ti * 3;
        sn.trail[k] = tx; sn.trail[k + 1] = ty; sn.trail[k + 2] = this.time;
        sn.ti = (sn.ti + 1) % SNAIL_TRAIL;
        sn.tn = Math.min(SNAIL_TRAIL, sn.tn + 1);
      }
    }
  }

  private updateWorms(f: Frame, first: boolean): void {
    const dt = f.dt;
    const want = f.amt.bass;
    for (const w of this.worms) {
      const to = w.rank < want ? 1 : 0;
      w.g = first ? to : w.g + clamp(to - w.g, -0.4 * dt, 0.3 * dt);
      for (const r of w.rip) r.age += dt;
      w.rip = w.rip.filter(r => r.age < 0.9);
      if (w.g <= 0) continue;
      // it crawls, slowly, wiggling; a bass note gives it a push
      const push = w.rip.reduce((s, r) => s + hitEnv(r.age, 0.15) * r.v, 0);
      const sp = (1.2 + 12 * push) * this.slow;
      w.ph += dt;
      w.a += Math.sin(w.ph * 1.3) * 0.9 * dt;
      const [hx, hy] = w.seg[0];
      const m = 14;
      if (hx < m || hy < m || hx > this.W - m || hy > this.H - m) {
        const toC = Math.atan2(this.H / 2 - hy, this.W / 2 - hx);
        let d = toC - w.a; d = Math.atan2(Math.sin(d), Math.cos(d));
        w.a += d * Math.min(1, dt * 1.5);
      }
      w.seg[0] = [hx + Math.cos(w.a) * sp * dt, hy + Math.sin(w.a) * sp * dt];
      for (let i = 1; i < w.seg.length; i++) {
        const [px, py] = w.seg[i - 1], [qx, qy] = w.seg[i];
        const d = Math.hypot(qx - px, qy - py) || 1;
        w.seg[i] = [px + ((qx - px) / d) * WORM_GAP, py + ((qy - py) / d) * WORM_GAP];
      }
    }
  }

  private antAt(a: Ant): [number, number, number] {
    const t = this.trails[a.tr], i = clamp(Math.floor(a.s), 0, t.n - 1);
    const ang = t.ang[i];
    const sc = a.sc < 0.25 ? Math.sin((a.sc / 0.25) * (Math.PI / 2)) : Math.max(0, 1 - (a.sc - 0.25) / 1.6) ** 2;
    return [t.pts[i * 2] - Math.sin(ang) * a.side + a.scx * sc, t.pts[i * 2 + 1] + Math.cos(ang) * a.side + a.scy * sc, ang];
  }

  private updateAnts(f: Frame, first: boolean): void {
    const dt = f.dt;
    if (!this.trails.length) return;
    const per = Math.round(15 * f.amt.hats * f.bugs * 1.6 * Math.sqrt(this.area));
    for (let tr = 0; tr < this.trails.length; tr++) {
      const t = this.trails[tr];
      const mine = this.ants.filter(q => q.tr === tr && !q.run);
      if (first && mine.length < per) {
        for (let i = mine.length; i < per; i++) this.ants.push({ tr, s: t.n * ((i + 0.5) / per), to: 0, side: rnd(-0.7, 0.7), f: i, scx: 0, scy: 0, sc: FAR, run: 0, rt: 0, walk: 0 });
        for (const q of this.ants) q.to = q.s;
        continue;
      }
      const surplus = mine.length - per;
      // a new ant comes in at the start, once there's room behind the last
      if (surplus < 0 && !mine.some(q => q.s < 5)) this.ants.push({ tr, s: 0, to: 0, side: rnd(-0.7, 0.7), f: 0, scx: 0, scy: 0, sc: FAR, run: 0, rt: 0, walk: 0 });
      // too many: the ones nearest an end rush off that way (turning back, if the start is nearer)
      if (surplus > 0) {
        const end = (q: Ant) => Math.min(q.s, t.n - 1 - q.s);
        for (const q of [...mine].sort((a, b) => end(a) - end(b)).slice(0, surplus)) q.run = q.s < (t.n - 1) / 2 ? -1 : 1;
      }
      for (const q of mine) {
        if (q.run) continue;
        q.s += (q.to - q.s) * (1 - Math.exp(-dt / 0.035));
        q.sc += dt;
      }
    }
    for (const q of this.ants) {
      if (!q.run) continue;
      // a scurry: quick to get going, legs going all the way
      q.rt += dt;
      const go = ANT_RUSH * Math.min(1, q.rt / 0.25) * dt;
      q.s += q.run * go; q.to = q.s; q.sc += dt;
      q.walk += go;
      while (q.walk >= 2.4) { q.walk -= 2.4; q.f++; }
    }
    // at an end of the trail: a marching one goes round again (out of sight); one rushing off is gone
    this.ants = this.ants.filter(q => {
      const t = this.trails[q.tr];
      if (q.run) return q.s > 0 && q.s < t.n - 1;
      if (q.s < t.n - 1) return true;
      q.s -= t.n - 1; q.to -= t.n - 1;
      return true;
    });
  }

  private updateBugs(f: Frame, first: boolean): void {
    const dt = f.dt, { W, H } = this, A = this.area, bk = f.bugs * 1.6;
    const want = [
      Math.round(3.4 * f.amt.snare * bk * A),
      Math.round(2.2 * f.amt.snare * bk * A),
      Math.round(4.2 * f.amt.perc * bk * A),
    ];
    const edge = (): [number, number] => {
      const s = Math.floor(Math.random() * 4);
      return s === 0 ? [-5, rnd(0.1, 0.9) * H] : s === 1 ? [W + 5, rnd(0.1, 0.9) * H] : s === 2 ? [rnd(0.1, 0.9) * W, -5] : [rnd(0.1, 0.9) * W, H + 5];
    };
    const inside = (): [number, number] => {
      for (let k = 0; ; k++) {   // (not in a puddle)
        let x = rnd(0.08, 0.92) * W, y = rnd(0.08, 0.92) * H;
        const g = this.gather;
        if (g > 0) { x += (W / 2 - x) * 0.6 * g; y += (H / 2 - y) * 0.6 * g; }
        else if (g < 0) { const ax = x - W / 2, ay = y - H / 2, d = Math.hypot(ax, ay) || 1; x = clamp(x + (ax / d) * 30 * -g, 6, W - 6); y = clamp(y + (ay / d) * 30 * -g, 6, H - 6); }
        x = clamp(x, 4, W - 4); y = clamp(y, 4, H - 4);
        if (k >= 8 || this.ground.wetDist(x, y) >= 3) return [x, y];
      }
    };
    for (let kind = 0; kind < 3; kind++) {
      const here = this.bugs.filter(b => b.kind === kind && !b.leaving && !b.runner);
      if (here.length < want[kind]) {
        if (first) for (let i = here.length; i < want[kind]; i++) { const [x, y] = inside(); const b = this.newBug(kind, x, y); b.a = Math.random() * TAU; b.wait = rnd(0, 2); this.bugs.push(b); }
        else if (Math.random() < dt * 1.2) {
          // walk (or jump) in from an edge
          const [x, y] = edge(), b = this.newBug(kind, x, y);
          const [tx, ty] = inside();
          b.tx = tx; b.ty = ty; b.a = Math.atan2(ty - y, tx - x);
          this.bugs.push(b);
          if (kind === CRICKET) this.leap(b, 12, 0.3, [tx, ty]);
        }
      } else if (here.length > want[kind]) {
        // the newest leave first, by the nearest edge
        const b = here[here.length - 1];
        b.leaving = true;
        const ex = b.x < W / 2 ? -EXIT : W + EXIT, ey = b.y < H / 2 ? -EXIT : H + EXIT;
        if (Math.abs(ex - b.x) < Math.abs(ey - b.y)) { b.tx = ex; b.ty = b.y; } else { b.tx = b.x; b.ty = ey; }
        b.wait = 0;
      }
    }
    for (const b of this.bugs) {
      b.hop += dt; b.flip += dt; b.chirp += dt;
      if (b.fly >= 0) {
        // a ladybug flying off: up toward us, faster and faster
        b.fly += dt;
        const sp = 20 + 90 * b.fly;
        b.x += Math.cos(b.a) * sp * dt; b.y += Math.sin(b.a) * sp * dt;
        continue;
      }
      if (b.jump) {
        const j = b.jump;
        j.age += dt;
        const u = clamp(j.age / j.dur), e = u * u * (3 - 2 * u);
        b.x = j.x0 + (j.x1 - j.x0) * e; b.y = j.y0 + (j.y1 - j.y0) * e;
        if (u >= 1) b.jump = null;
        continue;
      }
      if (b.flip < 1.6) continue;   // on its back, legs going
      if (b.wait > 0) { b.wait -= dt * this.slow; continue; }
      const dx = b.tx - b.x, dy = b.ty - b.y, d = Math.hypot(dx, dy);
      const speed = b.runner ? W / 1.5 : b.leaving ? (b.kind === BEETLE ? 14 : 28) : (b.kind === BEETLE ? 2.6 : b.kind === LADY ? 11 : 0) * this.slow;   // (leaving, they hurry)
      if (b.kind === CRICKET) {
        // crickets don't walk: they jump. In, hop after hop to their spot; out,
        // in quick long hops; and once home, a little one now and then
        if (b.leaving) { if (Math.random() < dt * 6) this.leap(b, 20, 0.3, [b.tx, b.ty]); }
        else if (d > 8) { if (Math.random() < dt * 4) this.leap(b, Math.min(14, d), 0.3, [b.tx, b.ty]); }
        else {
          b.tx = b.x; b.ty = b.y;   // (home is where it is)
          if (Math.random() < dt * 0.05 * this.slow) this.leap(b, 6, 0.25);
        }
        continue;
      }
      if (d < 1.5) {
        if (b.leaving || b.runner) continue;
        [b.tx, b.ty] = b.kind === LADY ? [clamp(b.x + rnd(-24, 24), 4, W - 4), clamp(b.y + rnd(-24, 24), 4, H - 4)] : inside();
        b.wait = b.kind === BEETLE ? rnd(1, 4) : rnd(0.3, 1.3);
        continue;
      }
      let turn = Math.atan2(dy, dx) - b.a;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      const maxTurn = (b.kind === LADY ? 5 : 1.4) * dt;
      b.a += clamp(turn, -maxTurn, maxTurn);
      const go = Math.min(d, speed * dt) * (Math.abs(turn) > 1.2 && !b.runner ? 0.3 : 1);
      b.x += Math.cos(b.a) * go; b.y += Math.sin(b.a) * go;
    }
    this.bugs = this.bugs.filter(b => b.x > -20 && b.y > -20 && b.x < W + 20 && b.y < H + 20 && !(b.fly > 2.5));
  }

  private updateFlyers(f: Frame, first: boolean): void {
    const dt = f.dt, { W, H } = this;
    const wantDragon = f.lead === 'dragonfly' || f.lead === 'square';
    const want = f.amt.lead > 0.05 && f.bugs > 0.02;
    for (const fy of this.flyers) if (!want || fy.dragon !== wantDragon) {
      if (!fy.leaving) { fy.leaving = true; fy.land = -1; fy.tx = fy.x < W / 2 ? -30 : W + 30; fy.ty = fy.y - H * 0.3; }
    }
    if (want && !this.flyers.some(q => !q.leaving)) {
      const left = Math.random() < 0.5;
      const x = first ? W * 0.4 : left ? -10 : W + 10, y = first ? H * 0.4 : rnd(0.2, 0.6) * H;
      this.flyers.push({ dragon: wantDragon, x, y, vx: 0, vy: 0, tx: W * rnd(0.3, 0.7), ty: H * rnd(0.3, 0.6), z: 1, ph: 0, rest: 0, land: -1, dir: left ? 1 : -1, leaving: false, trail: [], lay: 0, beat: FAR });
    }
    for (const fy of this.flyers) {
      fy.rest += dt;
      // resting (no tune for a while): it lands on an open flower
      if (!fy.leaving && fy.land < 0 && fy.rest > f.beat * 6) {
        let best = -1, bd = 1e9;
        this.flowers.forEach((fl, i) => { if (fl.g > 0.6) { const d = Math.hypot(fl.x - fy.x, fl.y - fy.y); if (d < bd) { bd = d; best = i; } } });
        if (best >= 0) { fy.land = best; fy.tx = this.flowers[best].x; fy.ty = this.flowers[best].y - 1; }
        else fy.rest = 0;
      }
      if (fy.land >= 0 && this.flowers[fy.land]?.g < 0.4) { fy.land = -1; fy.rest = 0; }
      const landed = fy.land >= 0 && Math.hypot(fy.tx - fy.x, fy.ty - fy.y) < 1.5;
      fy.z += ((landed ? 0.12 : 1) - fy.z) * (1 - Math.exp(-dt / 0.25));
      // a soft spring toward where it's going (the dragonfly's is quick and stiff)
      const K = fy.dragon ? 60 : 7, C = fy.dragon ? 14 : 4.2;
      const flutter = fy.dragon ? 0 : (1 - (landed ? 1 : 0)) * 14;
      fy.vx += ((fy.tx - fy.x) * K - fy.vx * C + Math.sin(this.time * 7.3 + fy.dir) * flutter) * dt;
      fy.vy += ((fy.ty - fy.y) * K - fy.vy * C + Math.cos(this.time * 5.9) * flutter) * dt;
      fy.x += fy.vx * dt * (fy.dragon ? 1 : this.slow * 0.5 + 0.5);
      fy.y += fy.vy * dt * (fy.dragon ? 1 : this.slow * 0.5 + 0.5);
      if (landed) { fy.vx *= 0.8; fy.vy *= 0.8; }
      fy.beat += dt;
      // (a note: a few hard wingbeats)
      fy.ph += dt * ((landed ? 1.2 : fy.dragon ? 30 : 11) + 22 * hitEnv(fy.beat, 0.3, 0.01));
      // its path, a dotted line that fades
      fy.lay += dt;
      if (!landed && fy.lay > 0.04) { fy.lay = 0; fy.trail.push(fy.x, fy.y, 0); }
      for (let i = 2; i < fy.trail.length; i += 3) fy.trail[i] += dt;
      while (fy.trail.length && fy.trail[2] > 1.6) fy.trail.splice(0, 3);
    }
    this.flyers = this.flyers.filter(fy => !(fy.leaving && (fy.x < -25 || fy.x > W + 25 || fy.y < -25)));
  }

  private updateFireflies(f: Frame, first: boolean): void {
    const dt = f.dt, { W, H } = this, t = this.time;
    const n = Math.round(8 * Math.min(1, f.amt.arp * 1.3));
    this.flies.forEach((q, i) => {
      q.blink += dt;
      const to = i < n ? 1 : 0;
      q.g = first ? to : q.g + clamp(to - q.g, -0.5 * dt, 0.7 * dt);
      // a loose row across the middle, drifting; a build draws it together
      const g = this.gather;
      let ax = W * (0.12 + 0.76 * (i / 7)), ay = H * (0.48 + 0.2 * Math.sin(i * 0.85 + t * 0.07));
      if (g > 0) { ax += (W / 2 - ax) * 0.45 * g; ay += (H / 2 - ay) * 0.45 * g; }
      else if (g < 0) { ax += (ax - W / 2) * 0.2 * -g; ay += (ay - H / 2) * 0.4 * -g; }
      const tx = ax + Math.sin(t * 0.5 + q.ph) * 7, ty = ay + Math.cos(t * 0.43 + q.ph * 1.3) * 6;
      if (first || q.g <= 0.01) { q.x = tx; q.y = ty; } else { q.x += (tx - q.x) * (1 - Math.exp(-dt / 0.8)); q.y += (ty - q.y) * (1 - Math.exp(-dt / 0.8)); }
    });
    // fireflies in the air: at night with the forest's sounds, and at Swarm
    const airWant = Math.round(16 * Math.max(smooth(0.8, 1, f.I) * Math.max(f.amt.arp, f.amt.texture) * 0.8, f.pal.bio * f.amt.texture * 0.7) * Math.min(1, f.bugs * 1.6));
    while (this.air.length < airWant) this.air.push({ x: rnd(0, W), y: rnd(0, H), ph: Math.random() * TAU, blink: rnd(0, 3), g: first ? 1 : 0, vx: rnd(-4, 4), vy: rnd(-4, 4) });
    this.air.forEach((q, i) => {
      q.blink += dt;
      if (q.blink > 2.5 && Math.random() < dt * 0.5) q.blink = 0;
      q.g = clamp(q.g + (i < airWant ? 0.4 : -0.4) * dt);
      q.vx += Math.sin(t * 0.8 + q.ph) * dt * 4; q.vy += Math.cos(t * 0.7 + q.ph * 1.7) * dt * 4;
      q.vx *= Math.exp(-dt * 0.4); q.vy *= Math.exp(-dt * 0.4);
      q.x += q.vx * dt * this.slow; q.y += q.vy * dt * this.slow;
      if (q.x < -4) q.x += W + 8; else if (q.x > W + 4) q.x -= W + 8;
      if (q.y < -4) q.y += H + 8; else if (q.y > H + 4) q.y -= H + 8;
    });
    this.air = this.air.filter((q, i) => i < airWant || q.g > 0);
  }

  // ---------- drawing ----------
  render(f: Frame): void {
    const { p } = this, pal = f.pal, t = this.time, motion = f.calm ? 0.4 : 1;
    const gustE = this.gust < 3.5 ? Math.sin((Math.PI * this.gust) / 3.5) : 0;
    this.ground.render(this.px, pal, this.moss, this.light + this.flash, t, this.lift);

    // the roots glow along their length with each bass note
    const glowC = mix(pal.glow, pal.light, 0.4 * (1 - pal.bio));
    this.ground.roots.forEach((rt, ri) => {
      const list = this.rootGlow[ri];
      if (!list?.length) return;
      let base = 0;
      for (const q of list) base = Math.max(base, hitEnv(q.age, 0.35) * q.v);
      for (let i = 0; i < rt.pts.length; i++) {
        let a = base * 0.22;
        for (const q of list) { const head = (q.age / 0.7) * rt.pts.length, d = head - i; if (d >= 0 && d < 10) a += (1 - d / 10) * 0.6 * q.v * Math.exp(-q.age / 0.9); }
        if (a > 0.02) p.blend(rt.pts[i][0], rt.pts[i][1], glowC, a * (0.6 + 0.4 * pal.bio));
      }
    });

    // the moss's pulse: a ring running out from each cluster, lighting the moss it crosses
    const mossLit = pal.moss[pal.moss.length - 1];
    for (const r of this.rings) {
      if (!r.moss) continue;
      const u = r.age / r.life, R = 2 + r.R * Math.sqrt(u), a = (1 - u) * 0.6 * motion + 0.1;
      const n = Math.ceil(R * 6.3);
      for (let i = 0; i < n; i++) {
        const x = r.x + Math.cos((i / n) * TAU) * R, y = r.y + Math.sin((i / n) * TAU) * R;
        if (this.ground.isMoss(x, y, this.moss)) p.blend(x, y, mossLit, a);
      }
    }

    // pebbles (they tick with the perc)
    const st = pal.stone;
    const pc = [pack(st[1]), pack(st[2]), pack(st[3])];
    for (const pb of this.pebbles) {
      const h = hitEnv(pb.hit, 0.12) * motion;
      const y = pb.y - (h > 0.5 ? 1 : 0);
      if (h > 0.05) p.tint(pb.x + 1, pb.y + 1, -0.3);
      p.put(pb.x, y, pc[1]);
      if (pb.s > 1) { p.put(pb.x + 1, y, pc[0]); p.put(pb.x, y + 1, pc[0]); p.put(pb.x + 1, y + 1, pc[0]); }
      if (h > 0.05) p.blend(pb.x, y, pal.light, h);
      else if (pb.s > 1) p.put(pb.x, y, pc[2]);
    }

    this.drawRings(f);
    this.drawWorms(f);
    this.drawGrass(f, gustE);
    this.drawAnts(f);
    this.drawSnails(f);
    this.drawBugs(f, false);
    this.drawFlowers(f);
    this.drawFerns(f, gustE);
    this.drawMushrooms(f);
    this.drawWeb(f);
    this.drawBugs(f, true);   // what's off the ground (a ladybug flying, a cricket mid-jump)

    // leaves coming down: big and high first (their shadow far off), then lying on the ground
    for (const l of this.leaves) {
      const sw = Math.sin(l.age * 1.8) * 7 * l.z * motion;
      const s = S.leaf(Math.round(l.d) % 16, l.L, l.shape), ink = S.leafInk(pal, l.kind);
      const fade = l.age > l.fall + 6 ? 1 - (l.age - l.fall - 6) / 3 : 1;
      if (l.z > 0.02) S.shadowOf(p, s, l.x, l.y, 1 + l.z * 12, 0.22 * (1 - l.z * 0.5));
      S.put(p, s, l.x + sw - l.z * 3, l.y - l.z * 4, ink, Math.min(1, fade) * Math.min(1, l.age * 3));
    }

    this.drawSplashes(f);
    this.drawFlyers(f);
    this.drawFireflies(f);

    // specks in the air: spores, pollen
    for (const m of this.motes) {
      const a = (1 - m.age / m.life) * 0.9;
      if (m.z > 1) p.tint(m.x + m.z * 0.6, m.y + m.z * 0.5, -0.12 * a);
      p.blend(m.x - m.z * 0.2, m.y - m.z * 0.4, m.c, a);
      if (pal.bio > 0.3) p.glow(m.x, m.y - m.z * 0.4, 2.5, m.c, a * pal.bio * 0.3);
    }
    for (const d of this.dust) {
      const a = Math.min(1, d.age, d.life - d.age) * 0.65;
      if (a > 0) p.blend(d.x, d.y, pal.pollen, a * (0.6 + 0.4 * Math.sin(this.time * 2 + d.life)));
    }
    // taps: a ring
    for (const r of this.rings) {
      if (r.moss) continue;
      const u = r.age / r.life, R = 1 + r.R * Math.sqrt(u), a = (1 - u) * 0.7;
      const n = Math.ceil(R * 6.3);
      for (let i = 0; i < n; i++) p.blend(r.x + Math.cos((i / n) * TAU) * R, r.y + Math.sin((i / n) * TAU) * R, pal.light, a);
    }
    // a bird's shadow, flying over
    for (const b of this.birds) {
      const flap = Math.sin(b.age * 14) * 0.5 + 0.5;
      p.shadow(b.x, b.y, 2.5, 1.6, 0.16);
      for (let i = 1; i <= 6; i++) for (const sd of [-1, 1]) p.tint(b.x - i * 0.6 * Math.sign(b.vx), b.y + sd * i * (0.5 + 0.6 * flap), -0.16);
    }
  }

  /**
   * Rain on the puddles: a ring spreading from each drop (and a smaller one
   * after it), kept to the water; its far side catches the light, its near
   * side is in shadow, as a ripple's are.
   */
  private drawRings(f: Frame): void {
    const { p } = this, pal = f.pal, c = mix(pal.sky[1], pal.light, 0.5), g = this.ground;
    for (const s of this.drops) {
      if (!s.pud || s.age < 0) continue;
      const u = s.age / (s.big ? 1.2 : 0.75), k = s.big ? 0.6 + 0.4 * s.v : 0.45;
      if (s.age < 0.08) { p.blend(s.x, s.y, c, 0.9 * k); p.tint(s.x + 1, s.y + 1, -0.3 * k); }
      const rings = s.big ? [[1 + 8 * Math.sqrt(u) * k, 1], [Math.max(0, 5 * Math.sqrt(Math.max(0, u - 0.14)) * k), 0.6]] : [[1 + 4.5 * Math.sqrt(u), 0.7]];
      for (const [R, a] of rings) {
        if (R < 0.8) continue;
        const al = Math.pow(1 - u, 1.4) * a * k, n = Math.ceil(R * 6.3);
        for (let i = 0; i < n; i++) {
          const an = (i / n) * TAU, x = s.x + Math.cos(an) * R, y = s.y + Math.sin(an) * R * 0.8;
          if (!g.isWater(x, y)) continue;
          if (Math.cos(an) + Math.sin(an) < 0) p.blend(x, y, [255, 255, 255], al * 0.85);
          else p.tint(x, y, -0.5 * al);
        }
      }
    }
  }

  /**
   * The rain: each drop falling (a short streak, slanting with the wind, its
   * lower end brightest) to the very spot it lands; there a dark wet spot on
   * the ground, and a few droplets thrown up and out that fall back (no two
   * splashes alike), or on a puddle a few pale ones (its ring is drawn with
   * the water).
   */
  private drawSplashes(f: Frame): void {
    const { p } = this, pal = f.pal, c = mix(pal.sky[1], pal.light, 0.3), cs = mix(pal.sky[1], pal.light, 0.6);
    const rr = (d: Drop, k: number) => { const q = Math.sin(d.seed * 9301 + k * 49297) * 233280; return q - Math.floor(q); };
    for (const d of this.drops) {
      if (d.age < 0) continue;
      const k = d.big ? 0.55 + 0.45 * d.v : 0.5;
      // the wet spot, a few pixels, darker where it's wetter; it dries
      if (!d.pud) {
        const life = d.big ? 1.5 : 0.9, wet = -(d.big ? 0.4 : 0.24) * Math.pow(1 - d.age / life, 1.2) * k;
        p.tint(d.x, d.y, wet);
        const m = d.big ? 3 + Math.floor(rr(d, 1) * 3) : 1 + Math.floor(rr(d, 1) * 2);
        for (let j = 0; j < m; j++) { const an = rr(d, 2 + j) * TAU; p.tint(d.x + Math.round(Math.cos(an) * 1.3), d.y + Math.round(Math.sin(an) * 1.3), wet * 0.65); }
      }
      // the moment it lands: a bright point, flattening out
      if (d.age < 0.06) {
        p.blend(d.x, d.y, cs, 0.95 * k);
        if (d.big) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) p.blend(d.x + dx, d.y + dy, cs, 0.55 * k);
      }
      // droplets thrown up and out (each with its shadow below it), falling back
      const T = d.big ? 0.34 : 0.24;
      if (d.age < T) {
        const u = d.age / T, n = d.big ? 3 + Math.floor(rr(d, 7) * 3) : rr(d, 7) < 0.6 ? 1 : 0;
        for (let j = 0; j < n; j++) {
          const an = rr(d, 10 + j) * TAU, D = (d.big ? 2.5 + 3.5 * rr(d, 20 + j) : 1.5 + rr(d, 20 + j)) * (0.7 + 0.5 * d.v);
          const up = (d.big ? 2 + 2.5 * rr(d, 30 + j) : 1.3) * 4 * u * (1 - u);
          const gx = d.x + Math.cos(an) * D * u, gy = d.y + Math.sin(an) * D * u * 0.75;
          if (!d.pud && up > 0.7) p.tint(gx, gy, -0.12 * k);
          p.blend(gx, gy - up, cs, (1 - 0.55 * u) * 0.95 * k);
        }
      }
    }
    // the falling drops, on top of everything
    for (const d of this.drops) {
      if (d.age >= 0) continue;
      const z = -d.age / d.fall, x = d.x + d.sx * d.h * z, y = d.y - d.h * z;
      const L = d.big ? 4.5 + 2 * d.v : 2.5 + 2 * d.v, n = Math.hypot(d.sx, 1);
      const a = (d.big ? 0.5 + 0.2 * d.v : 0.32) * Math.min(1, (1 - z) * 6 + 0.25);
      p.lineA(x, y, x + (d.sx / n) * L, y - L / n, c, a);
      p.blend(x, y, c, Math.min(1, a + 0.25));
    }
  }

  /** The snails: the glistening trail, fading; the foot (stretching out ahead, then catching up), the eye stalks, and the shell with its spiral. */
  private drawSnails(f: Frame): void {
    const { p } = this, pal = f.pal, t = this.time;
    const sheen = mix(pal.web, pal.light, 0.3);
    const body = mix(pal.stone[2], pal.soil[4], 0.45), bodyD = mix(body, pal.soil[1], 0.5), bodyL = mix(body, pal.light, 0.4);
    const cB = pack(body), cD = pack(bodyD), cL = pack(bodyL);
    const sh = pal.cap[1];
    this.snails.forEach((sn, i) => {
      // the slime: a glistening line (a little wider in the middle of it), fading away over half a minute, a glint here and there
      let lx = 0, ly = 0, la = 0;
      for (let k = 0; k < sn.tn; k++) {
        const j = ((sn.ti - 1 - k + SNAIL_TRAIL) % SNAIL_TRAIL) * 3;
        const x = sn.trail[j], y = sn.trail[j + 1], age = t - sn.trail[j + 2];
        const a = 0.42 * Math.pow(Math.max(0, 1 - age / 30), 1.3) * Math.min(1, age / 1.5 + 0.4);
        if (k && a > 0.01 && la > 0.01 && Math.hypot(x - lx, y - ly) < 4) {
          p.lineA(lx, ly, x, y, sheen, a);
          const n = Math.hypot(x - lx, y - ly) || 1;
          p.lineA(lx - (y - ly) / n, ly + (x - lx) / n, x - (y - ly) / n, y + (x - lx) / n, sheen, a * 0.5);
          if (Math.sin(x * 2.1 + y * 1.3 + t * 0.7) > 0.93) p.blend(x, y, pal.light, a * 1.6);
        }
        lx = x; ly = y; la = a;
      }
      if (sn.g <= 0.01) return;
      const out = clamp((sn.g - 0.5) * 2), fade = clamp(sn.g * 2);
      const c = Math.cos(sn.a), s = Math.sin(sn.a);
      const sing = hitEnv(sn.sing, 1.6, 0.25);
      // the foot: out of the shell as it comes out (thin at the tail, round at the head); its head
      // stretches out ahead (and thins) and draws back as the body slides up after it
      if (out > 0.02) {
        const reach = 0.5 - 0.5 * Math.cos(sn.st), L = 9.5 * out, E = 3.2 * reach * out;
        p.shadow(sn.x + 1.2 + c * E * 0.5, sn.y + 1.6 + s * E * 0.5, 2 + (L + E / 2) * 0.6, 3, 0.12);
        const r = (u: number) => 2.7 * (u < 0 ? 1 + u * 0.66 : (1 - 0.3 * u * u) * (1 - 0.16 * reach * u));
        const at = (u: number) => (u < 0 ? u * L : u * (L + E));
        for (let u = -1; u <= 1.001; u += 0.1) { const d = at(u); p.disc(sn.x + c * d, sn.y + s * d, r(u) + 0.55, cD); }
        for (let u = -1; u <= 1.001; u += 0.1) {
          const d = at(u), wave = ((d - sn.st * 1.6) % 4 + 4) % 4 < 1.3;
          p.disc(sn.x + c * d, sn.y + s * d, r(u), wave ? cL : cB);
        }
        // the eye stalks: up as the head reaches, and a little more when its note moves; swaying
        const hx = sn.x + c * (L + E + 1.2), hy = sn.y + s * (L + E + 1.2), len = (3.2 + 1.3 * reach + 1.2 * sing) * out;
        for (const sd of [-0.42, 0.42]) {
          const an = sn.a + sd + 0.12 * Math.sin(t * 1.3 + i + sd * 4);
          const ex = hx + Math.cos(an) * len, ey = hy + Math.sin(an) * len;
          p.line(hx, hy, ex, ey, cD);
          p.put(ex, ey, cL);
        }
      }
      // the shell: shaded from the top left, its spiral groove
      const R = 5.6, cx = sn.x - c * 2, cy = sn.y - s * 2 - 0.8 * out;
      p.shadow(cx + 1.3, cy + 1.6, R + 0.4, R * 0.85, 0.2 * fade);
      for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy);
        if (d > R) continue;
        const q = d / R;
        let th = Math.atan2(dy, dx) - sn.a; th = ((th % TAU) + TAU) % TAU;
        let groove = false;
        for (let k = 0; k < 3; k++) if (Math.abs(q - (th / TAU + k) / 2.2) < 0.08) groove = true;
        const lit = -(dx + dy) / (R * 1.5) + 0.35 - 0.3 * q * q;
        let col = q > 0.86 ? sh[0] : lit > 0.3 ? sh[2] : lit > -0.1 ? sh[1] : sh[0];
        if (groove) col = mix(sh[0], pal.soil[0], 0.35);
        p.blend(x, y, col, fade);
      }
    });
  }

  private drawWorms(f: Frame): void {
    const { p } = this, pal = f.pal;
    const c0 = pack(pal.worm[0]), c1 = pack(pal.worm[1]), hi = pack(mix(pal.worm[1], pal.light, 0.45)), hole = pack(pal.soil[0]);
    for (const w of this.worms) {
      if (w.g <= 0.02) continue;
      const n = w.seg.length, vis = Math.max(1, Math.round(n * w.g));
      // a fat body, thickest a third of the way back, the saddle (clitellum)
      // a darker band; the light catches its top-left; a ripple swells it
      const rad = (i: number) => {
        const u = i / (n - 1);
        let b = 0;
        for (const r of w.rip) { const pos = (r.age / 0.45) * n; b += r.v * Math.exp(-((i - pos) ** 2) / 4) * (1 - r.age / 0.9); }
        return (0.9 + 0.95 * Math.sin(Math.PI * Math.min(1, u * 1.1 + 0.08))) * (1 + Math.min(0.8, b * 0.6));
      };
      if (vis < n) { const [x, y] = w.seg[vis]; p.disc(x, y, 1.6, hole); }
      for (let i = vis - 1; i >= 0; i -= 3) { const [x, y] = w.seg[i]; p.shadow(x + 1.2, y + 1.4, rad(i) + 0.8, rad(i) + 0.8, 0.16); }
      for (let i = vis - 1; i >= 0; i--) {
        const [x, y] = w.seg[i], R = rad(i);
        const band = i >= Math.round(n * 0.22) && i <= Math.round(n * 0.32);
        p.disc(x, y, R, band || (i + Math.round(w.ph * 3)) % 3 === 0 ? c0 : c1);
      }
      for (let i = 0; i < vis; i++) {
        const [x, y] = w.seg[i], R = rad(i);
        if (R > 1.1 && i % 2 === 0) p.put(x - R * 0.45, y - R * 0.45, hi);
      }
    }
  }

  private drawGrass(f: Frame, gustE: number): void {
    const { p } = this, pal = f.pal, motion = f.calm ? 0.4 : 1;
    const lean = springEnv(this.lean) * this.leanV;
    const lx = 0.8 * lean * 1.6, ly = 0.6 * lean * 1.6;
    const g0 = pack(pal.grass[0]), g1 = pack(pal.grass[1]), g2 = pack(pal.grass[2]);
    for (const t of this.tufts) {
      if (t.g <= 0.02) continue;
      const sh = hitEnv(t.sh, 0.25, 0.03);
      const sway = Math.sin(this.time * 1.1 + t.x * 0.1) * 0.5 * motion + gustE * 1.6 * motion;
      for (const b of t.blades) {
        const L = b.L * t.g;
        const tx = t.x + Math.cos(b.a) * L + (lx + sway) * (L / 6), ty = t.y + Math.sin(b.a) * L + ly * (L / 6);
        const n = Math.max(1, Math.round(L));
        for (let i = 1; i <= n; i++) { const u = i / n; p.tint(t.x + (tx - t.x) * u + 1, t.y + (ty - t.y) * u + 1, -0.25); }
        for (let i = 0; i <= n; i++) {
          const u = i / n, x = t.x + (tx - t.x) * u, y = t.y + (ty - t.y) * u;
          p.put(x, y, u < 0.3 ? g0 : u < 0.75 ? g1 : g2);
        }
        if (sh > 0.03) p.blend(tx, ty, pal.light, sh * 0.9);
      }
    }
  }

  private drawAnts(f: Frame): void {
    const ink = S.antInk(f.pal), glint = hitEnv(this.hatT, 0.09, 0.005) * this.hatV * 0.8;
    for (const a of this.ants) {
      const [x, y, ang] = this.antAt(a);
      const sc = a.sc < 2 ? a.sc : FAR;
      const d = S.dir16(sc < 1.8 && (a.scx || a.scy) ? Math.atan2(a.scy, a.scx) : a.run < 0 ? ang + Math.PI : ang);
      S.put(this.p, S.ant(d, a.f), x, y, ink);
      if (glint > 0.04) this.p.blend(x, y, f.pal.light, glint);
    }
  }

  private drawBugs(f: Frame, aloft: boolean): void {
    const { p } = this, pal = f.pal;
    const inks = [S.beetleInk(pal), S.ladyInk(pal), S.cricketInk(pal)];
    for (const b of this.bugs) {
      const up = b.fly >= 0 || !!b.jump;
      if (up !== aloft) continue;
      const d = S.dir16(b.a);
      if (b.kind === BEETLE) {
        const flipped = b.flip < 1.6;
        const hop = hitEnv(b.hop, 0.16, 0.04) * b.hv;
        const s = S.beetle(d, flipped, Math.floor(this.time * 10), hop > 0.5 ? 2 : hop > 0.2 ? 1 : 0);
        S.shadowOf(p, s, b.x, b.y, 1 + hop * 5, 0.3);
        S.put(p, s, b.x, b.y - hop * 4, inks[0]);
      } else if (b.kind === LADY) {
        const z = b.fly >= 0 ? Math.min(2, Math.floor(b.fly * 3)) : 0;
        const flick = b.fly < 0 && hitEnv(b.hop, 0.2, 0.02) * b.hv > 0.3;   // (a snare: wings flicked open)
        const s = S.ladybug(d, flick || (b.fly >= 0 && b.fly > 0.08), z);
        S.shadowOf(p, s, b.x, b.y, 1 + (b.fly >= 0 ? b.fly * 14 : 0), 0.28);
        S.put(p, s, b.x, b.y, inks[1], b.fly > 1.6 ? Math.max(0, 1 - (b.fly - 1.6)) : 1);
      } else {
        let h = 0;
        if (b.jump) { const u = clamp(b.jump.age / b.jump.dur); h = Math.sin(Math.PI * u) * b.jump.h; }
        const ch = b.chirp < 0.25 ? (Math.floor(b.chirp * 40) & 1) : 0;
        const s = S.cricket(d, !!b.jump, h > 1.2 ? 2 : h > 0.5 ? 1 : 0);
        S.shadowOf(p, s, b.x, b.y, 1 + h * 2.5, 0.28);
        S.put(p, s, b.x + ch, b.y - h * 1.5, inks[2]);
      }
    }
  }

  private drawFlowers(f: Frame): void {
    const { p } = this, pal = f.pal;
    const lean = springEnv(this.lean) * this.leanV;
    const leafC = pack(pal.grass[1]), leafD = pack(pal.grass[0]);
    for (const fl of this.flowers) {
      if (fl.g <= 0.02) continue;
      // its leaves first, then the flower
      for (let i = 0; i < 3; i++) {
        const a = fl.rot + i * 2.1, L = 2 + fl.g * 2;
        for (let k = 1; k <= L; k++) p.put(fl.x + Math.cos(a) * k, fl.y + Math.sin(a) * k, k === 1 ? leafD : leafC);
      }
      const x = fl.x + lean * 0.8, y = fl.y + lean * 0.6;
      const s = fl.g < 0.45 ? S.flower(fl.n, 0, fl.rot, 0.4 + fl.g * 2.2) : S.flower(fl.n, fl.L * fl.open * Math.min(1, (fl.g - 0.45) * 2.4), fl.rot, 1.5);
      S.shadowOf(p, s, x, y, 1.2, 0.22);
      S.put(p, s, x, y, S.flowerInk(pal, fl.col));
      if (pal.bio > 0.3) p.glow(x, y, 4, fl.col, 0.18 * pal.bio * fl.open);
      const bloom = hitEnv(fl.age, fl.rel + 0.15, 0.04) * Math.min(1, fl.g * 1.5);
      if (bloom > 0.05) p.glow(x, y, 6, fl.col, 0.28 * bloom);
    }
  }

  private drawFerns(f: Frame, gustE: number): void {
    const { p } = this, pal = f.pal, motion = f.calm ? 0.4 : 1;
    const lean = springEnv(this.lean) * this.leanV;
    const c0 = pack(pal.fern[0]), c1 = pack(pal.fern[1]), c2 = pack(pal.fern[2]);
    for (const fe of this.ferns) {
      if (fe.g <= 0.02) continue;
      const sway = (Math.sin(this.time * 0.6 + fe.ph) * 0.05 + gustE * 0.22 * Math.sin(this.time * 3.2 + fe.ph)) * motion;
      for (const fr of fe.fronds) {
        // the frond uncurls as the fern grows: its tip is a curl until it's fully open
        const L = fr.L * (0.25 + 0.75 * fe.g);
        const curl = (1 - fe.g) * 3.2;
        let a = fr.a + sway, x = fe.x, y = fe.y;
        const n = Math.round(L);
        for (let i = 0; i < n; i++) {
          const u = i / n;
          a += fr.bend + (u > 0.55 ? curl * (u - 0.55) * 0.9 : 0);
          const sh = (lean * 0.9 + gustE * 0.4 * motion) * u;
          x += Math.cos(a); y += Math.sin(a);
          const X = x + sh, Y = y + sh * 0.7;
          p.tint(X + 2, Y + 2, -0.28);
          p.put(X, Y, c1);
          // leaflets on both sides, shorter toward the tip
          const w = Math.round((1 - u) * 4.6 * Math.min(1, fe.g * 1.4));
          if (w > 0 && i % 2 === 0 && i > 0) {
            const nx = -Math.sin(a), ny = Math.cos(a);
            for (let k = 1; k <= w; k++) {
              const ex = Math.cos(a) * k * 0.4, ey = Math.sin(a) * k * 0.4;
              p.tint(X + nx * k + ex + 2, Y + ny * k + ey + 2, -0.22);
              p.tint(X - nx * k + ex + 2, Y - ny * k + ey + 2, -0.22);
              p.put(X + nx * k + ex, Y + ny * k + ey, c2);
              p.put(X - nx * k + ex, Y - ny * k + ey, k === w ? c1 : c2);
            }
          }
        }
      }
      p.put(fe.x, fe.y, c0);
    }
  }

  private drawMushrooms(f: Frame): void {
    const { p } = this, pal = f.pal;
    const drop = hitEnv(this.drop, 0.3, 0.03) * (f.calm ? 0.4 : 1);
    for (const m of this.mush) {
      if (m.g <= 0.02) continue;
      const b = Math.min(1.4, hitEnv(m.hit, 0.18, 0.025) * m.v + drop);
      const R = m.R * (0.25 + 0.75 * m.g) * (1 + 0.2 * b);
      const s = S.cap(m.kind, R);
      if (pal.bio > 0.25) p.glow(m.x, m.y, R * 2.6 + 2, pal.glow, pal.bio * (0.1 + 0.3 * b) * m.g);
      S.shadowOf(p, s, m.x, m.y, 0.8 + m.g * 1.2 + b * 2.2, 0.3);
      S.put(p, s, m.x - b * 0.5, m.y - b * 0.8, S.capInk(pal, m.kind, pal.bio * (0.12 + 0.35 * b)), Math.min(1, m.g * 3));
    }
  }

  private drawWeb(f: Frame): void {
    const w = this.web;
    if (!w || w.g <= 0.02) return;
    const { p } = this, pal = f.pal;
    const a = 0.32 * w.g;
    const pt = (k: number, r: number): [number, number] => { const ang = w.rot + (k / w.spokes) * TAU; return [w.x + Math.cos(ang) * r, w.y + Math.sin(ang) * r]; };
    // spokes, then the spiral (spun from the middle out as it grows)
    for (let k = 0; k < w.spokes; k++) { const [x, y] = pt(k, w.R * Math.min(1, w.g * 1.5)); p.lineA(w.x, w.y, x, y, pal.web, a); }
    const rings = Math.floor(5 * w.g);
    for (let j = 1; j <= rings; j++) {
      const r = w.R * (0.22 + 0.16 * j);
      for (let k = 0; k < w.spokes; k++) { const [x0, y0] = pt(k, r), [x1, y1] = pt(k + 1, r); p.lineA(x0, y0, x1, y1, pal.web, a * 0.8); }
    }
    // dew: it gathers through a swell, then a drop falls when it lands
    const dew = w.dew < w.dewLen ? w.dew / w.dewLen : w.dew < w.dewLen + 1.5 ? 1 - (w.dew - w.dewLen) / 1.5 : 0;
    if (dew > 0.02) for (let k = 0; k < w.spokes; k++) for (let j = 2; j <= rings; j += 2) {
      const [x, y] = pt(k + 0.5 * (j & 1), w.R * (0.22 + 0.16 * j));
      p.blend(x, y, pal.light, dew * 0.85 * w.g);
    }
    if (w.drip < 0.6) { const [x, y] = pt(w.spokes >> 1, w.R * (0.9 + w.drip * 1.5)); p.blend(x, y, pal.web, (1 - w.drip / 0.6) * 0.9); }
    // the spider, waiting
    const s = S.spider(Math.floor(this.time * 0.5));
    S.put(p, s, w.x + w.sx, w.y + w.sy, S.spiderInk(pal), Math.min(1, (w.g - 0.5) * 3));
  }

  private drawFlyers(f: Frame): void {
    const { p } = this, pal = f.pal;
    for (const fy of this.flyers) {
      // the path it flew: the tune, drawn
      const tc = fy.dragon ? pal.wing[2] : pal.wing[1];
      for (let i = 0; i < fy.trail.length; i += 6) p.blend(fy.trail[i], fy.trail[i + 1], tc, (1 - fy.trail[i + 2] / 1.6) * 0.5);
      const heading = Math.atan2(fy.vy, fy.vx);
      const landed = fy.z < 0.3;
      const d = S.dir16(landed ? -Math.PI / 2 : Math.hypot(fy.vx, fy.vy) > 2 ? heading : -Math.PI / 2);
      let s: S.Stamp, ink: S.Ink;
      if (fy.dragon) { s = S.dragonfly(d, Math.floor(fy.ph)); ink = S.dragonInk(pal); }
      else {
        const seq = landed ? [0, 0, 1, 2, 1, 0] : [0, 1, 2, 3, 2, 1];
        s = S.butterfly(d, seq[Math.floor(fy.ph) % 6]);
        ink = S.butterflyInk(pal);
      }
      S.shadowOf(p, s, fy.x, fy.y, 1 + fy.z * 7, 0.18);
      S.put(p, s, fy.x, fy.y, ink);
    }
  }

  private drawFireflies(f: Frame): void {
    const { p } = this, pal = f.pal, bio = pal.bio;
    const body = pack(pal.ant), tail = pack(pal.glow);
    const one = (q: Firefly, b: number) => {
      if (q.g <= 0.02) return;
      const r = 3.5 + 5 * bio;
      const glow = (b * (0.8 + 0.2 * bio) + 0.08 * bio) * q.g;
      p.glow(q.x, q.y, r, pal.glow, glow);
      if (q.g > 0.5) { p.put(q.x, q.y, body); if (b > 0.25) p.put(q.x + 1, q.y, tail); }
      if (b > 0.4) p.blend(q.x + 1, q.y, [255, 255, 255], (b - 0.4) * 0.8);
      if (b > 0.6 && q.g > 0.5) for (const [dx, dy] of [[2, 0], [0, -1], [0, 1], [3, 0]]) p.blend(q.x + dx, q.y + dy, pal.glow, (b - 0.6) * 1.2);   // a sparkle
    };
    for (const q of this.flies) one(q, hitEnv(q.blink, 0.32, 0.02));
    for (const q of this.air) one(q, q.blink < 1.2 ? Math.sin((q.blink / 1.2) * Math.PI) : 0);
  }

  // ---------- taps ----------
  /** What's under a tap at (u, v) (0–1), within `r` pixels. */
  hit(u: number, v: number, r: number): Hit | null {
    const x = u * this.W, y = v * this.H;
    let best: Hit | null = null, bd = r;
    const consider = (kind: number, qx: number, qy: number, reach = 0, p?: number) => {
      const d = Math.hypot(qx - x, qy - y) - reach;
      if (d < bd) { bd = d; best = { kind, x: qx, y: qy, p }; }
    };
    for (const b of this.bugs) if (b.fly < 0) consider(b.kind === BEETLE ? POKE.beetle : b.kind === LADY ? POKE.ladybug : POKE.cricket, b.x, b.y, 1);
    for (const a of this.ants) { const [ax, ay] = this.antAt(a); consider(POKE.ants, ax, ay); }
    if (!best) for (const m of this.mush) if (m.g > 0.4) consider(POKE.mushroom, m.x, m.y, m.R * m.g, m.p);
    return best;
  }

  /** How many of each thing there are now (for tests and the gallery). */
  census(): Record<string, number> {
    const up = (l: { g: number }[]) => l.filter(q => q.g > 0.5).length;
    return {
      mushrooms: up(this.mush), flowers: up(this.flowers), ferns: up(this.ferns), grass: up(this.tufts), worms: up(this.worms),
      ants: this.ants.length, beetles: this.bugs.filter(b => b.kind === BEETLE).length, ladybugs: this.bugs.filter(b => b.kind === LADY).length,
      crickets: this.bugs.filter(b => b.kind === CRICKET).length, flyers: this.flyers.length, fireflies: up(this.flies) + up(this.air),
      moss: Math.round(this.moss * 100), web: this.web && this.web.g > 0.5 ? 1 : 0,
      snails: up(this.snails), splashes: this.drops.filter(d => d.age >= 0).length, streaks: this.drops.filter(d => d.age < 0).length,
    };
  }
}
