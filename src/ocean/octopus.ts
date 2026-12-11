// octopus.ts — SHALLOWS's octopus. It lives in a den under one of the bigger
// rocks out on the open sand. Turned up a little, it only peeks out (its eyes
// at the rock's edge, the tips of its arms feeling about on the sand);
// further, it pulls itself out onto the sand, arms first, squeezed small
// under the rock and filling out as it comes, its eight arms spread, each curling as it plays its note. Its colour changes with every
// chord, the new one washing out from its head to the tips of its arms (as
// a real octopus's does). On a big moment it blanches, puffs a cloud of ink,
// darts back under its rock, and a few seconds later creeps out again.
//
// It's wary of the turtles. One that comes close, it inks and darts in under
// its rock, and stays in till the turtle's gone. It won't move house with a
// turtle about, picks a way that keeps clear of them, and if one swims across
// its way anyway, it inks and makes for the nearest rock clear of it.
//
// Now and then it moves house: it swims to another of the bigger rocks,
// mantle first. Each stroke its arms open slowly and snap shut, and the snap
// is what drives it: it surges forward as they close, and slows as they
// open again. Near the new rock it stops stroking and glides on in under
// it, its arms trailing, and peeks out again from there.
//
// It's drawn onto the sea floor in parts: what's near its den before the
// rocks (so the rock covers what's under it); the rest, at home, under the
// coral (its arms reach in among it), or swimming, over everything (so it
// swims over the other rocks); its ink goes into the water above.

import { smooth } from './tide';
import { shade, type Palette, type RGB } from './palettes';
import type { Rock, Surface } from './creatures';
import { BAYER, hash } from '../shared/noise';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const mixC = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** Its colours, one for each chord of the key (round again if there are more). */
const COLS: RGB[] = [[226, 96, 60], [180, 83, 184], [240, 162, 60], [240, 106, 122], [138, 100, 224], [204, 100, 60], [232, 192, 64]];
const PALE: RGB = [236, 226, 212];
const INK: RGB = [22, 18, 34];
/** How far out it is when it reaches a new rock (before it slips under). */
const ARRIVE = 0.7;
/** How fast it goes in under the new rock (px a second): the pace it slips under at, as it gets there. */
const ENTER = 14;
/** A turtle this near (px, from its shell or head to the octopus's head) and it inks. */
const SCARE = 20;
/** Till a turtle's this far from its rock (px) it stays in. */
const CLEAR = 38;
/** How clear of the turtles (px) its way to another rock must be. */
const WIDE = 26;
/** Slow, then faster, then slow. */
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(x));

interface Blob { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number }
/** A turtle, as the octopus sees it: where, and which way it's heading. */
export interface Swimmer { x: number; y: number; a: number }
/** One thing drawn: darken (k 0), blend (1) or add (2) at a pixel. */
interface Op { k: number; x: number; y: number; c: RGB; a: number }

export class Octopus {
  /** The rocks it can live under: the bigger ones on the open sand. */
  private homes: Rock[] = [];
  private den: Rock = { u: 0.5, v: 0.5, r: 0.02 };
  /** The rock it's swimming away from (while it swims). */
  private old: Rock | null = null;
  /** It's there at all (its slider is up), 0–1. */
  private vis = 0;
  /** How far out: 0 hidden under its rock … 1 out on the sand. */
  private out = 0;
  private hide = 0;                         // seconds left hiding after an ink
  private tuck = 0;                         // seconds left tucked under a rock it's just reached
  private pale = 0;                         // startled: it blanches
  private from: RGB = COLS[0];
  private to: RGB = COLS[0];
  private wash = 9;                         // since its colour began to change
  private curl = new Float32Array(8).fill(9);   // since each arm last curled
  private curlV = new Float32Array(8);
  private t = 0;
  private blobs: Blob[] = [];
  /** Where its head is (px), and which way its arms point (its mantle is behind). */
  private hx = 0;
  private hy = 0;
  private a = 0;
  private W = 0;
  private H = 0;
  /** Coming out: how fast (0–1), so its arms reach ahead as it pulls itself out. */
  private pull = 0;
  // moving house
  private swim = false;
  private roam = rnd(35, 70);               // seconds out on the sand till it next moves
  private path: Float32Array = new Float32Array(0);   // x, y, distance along, for points along the way
  private gone = 0;                         // px along it
  private speed = 0;                        // px a second
  private stroke = 0;                       // where it is in a stroke (0–1)
  private open = 0;                         // its arms: 0 together, trailing … 1 spread wide
  private squeeze = 0;                      // its mantle squeezing as the arms snap shut (0–1)
  private gliding = false;                  // its last stroke done: gliding in
  private pose = 0;                         // 0 its pose at home … 1 swimming (eased between)
  private boost = 0;                        // seconds of hurrying (inked while swimming)
  private ops: Op[] = [];
  /** The turtles about (this frame). */
  private turtles: readonly Swimmer[] = [];
  private look = 0;                         // till it next looks along its way for turtles (s)
  private calm = 0;                         // till it can be startled into inking again (s)
  /** It inked because of a turtle (for its sound). */
  onInk?: () => void;
  /** A rock it keeps off (the eel's), if any; and till it next tries to move out, if it's there. */
  private taken: Rock | null = null;
  private evict = 0;

  /** Keep off this rock (or none): it won't pick it, and if it's living there it moves out. */
  keepOff(rock: Rock | null): void { this.taken = rock; }

  /** Its homes: the bigger rocks on the open sand (after the reef's four); it starts under the biggest. */
  layout(rocks: Rock[]): void {
    const sand = rocks.slice(4);
    this.homes = sand.filter(r => r.r >= 0.012);
    if (!this.homes.length) this.homes = sand.length ? [sand[0]] : rocks.slice(0, 1);
    let best = this.homes[0];
    for (const r of this.homes) if (r.r > best.r) best = r;
    if (best && !this.swim) this.den = best;
  }

  /** One of its arms curls (and plays); `chord` ≥ 0: the chord just changed, and its colour with it. */
  arm(i: number, chord: number, vel: number): void {
    this.curl[i & 7] = 0;
    this.curlV[i & 7] = vel;
    if (chord >= 0) {
      this.from = mixC(this.from, this.to, clamp01(this.wash / 1.2));
      this.to = COLS[chord % COLS.length];
      this.wash = 0;
    }
  }

  /** A big moment: ink, and back under the rock (or, swimming, a hurry on to the next). */
  ink(): boolean {
    if (this.vis < 0.2 || (!this.swim && this.out < 0.08)) return false;
    if (this.swim) this.boost = 3;
    else this.hide = 5.5;
    this.pale = 1;
    // the ink comes from its siphon, beside its mantle
    const bx = this.hx - Math.cos(this.a) * 3, by = this.hy - Math.sin(this.a) * 3;
    for (let i = 0; i < 30; i++) {
      const a = this.a + (Math.random() - 0.5) * 2.6, sp = 6 + Math.random() * 18;
      this.blobs.push({ x: bx, y: by, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 1, life: 0, max: 3.5 + Math.random() * 2 });
    }
    return true;
  }

  /** A turtle came too close: it inks (with its sound), not again for a few seconds. */
  private startle(): void {
    if (this.calm > 0) return;
    this.calm = 4;
    if (this.ink()) this.onInk?.();
  }

  /** How near (px) the nearest turtle's shell or head is to (x, y), with each where it'll be in `ahead` seconds. */
  private turtleGap(x: number, y: number, ahead = 0): number {
    let m = Infinity;
    for (const t of this.turtles) {
      const ca = Math.cos(t.a), sa = Math.sin(t.a), cx = t.x + ca * 6 * ahead, cy = t.y + sa * 6 * ahead;
      // its length: from its tail to the tip of its beak
      const ax = cx - ca * 9, ay = cy - sa * 9, bx = cx + ca * 12, by = cy + sa * 12;
      const k = clamp01(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / 441);
      m = Math.min(m, Math.hypot(x - ax - (bx - ax) * k, y - ay - (by - ay) * k));
    }
    return m;
  }

  /** How clear of the turtles a way is (px), from `from` px along it (as it'll be when it gets to each bit). */
  private clearance(pts: Float32Array, from: number, speed = 40): number {
    let m = Infinity;
    for (let i = 0; i < pts.length / 3; i++) {
      const d = pts[i * 3 + 2] - from;
      if (d < 0) continue;
      m = Math.min(m, this.turtleGap(pts[i * 3], pts[i * 3 + 1], d / speed));
    }
    return m;
  }

  private rockAt(r: Rock): { x: number; y: number; r: number; face: number } {
    const x = r.u * this.W, y = r.v * this.H;
    return { x, y, r: Math.max(2, r.r * 240), face: Math.atan2(this.H / 2 - y, this.W / 2 - x) };
  }

  /**
   * Where its head is at home, `o` out: deep under its rock, then at the
   * rock's edge (its eyes peeping out), then out on the sand, facing the
   * open water.
   */
  private homeAt(o: number, den = this.den): [number, number, number] {
    const k = this.rockAt(den);
    const d = k.r * (0.1 + 0.85 * smooth(0.06, 0.24, o)) + smooth(0.25, 1, o) * (k.r * 0.1 + 3); // (all the way out, it stays close by its rock)
    return [k.x + Math.cos(k.face) * d, k.y + Math.sin(k.face) * d, k.face];
  }

  update(dt: number, amount: number, W: number, H: number, flowX: number, flowY: number, turtles: readonly Swimmer[] = []): void {
    const k = (tc: number) => 1 - Math.exp(-dt / tc);
    this.turtles = turtles;
    this.calm = Math.max(0, this.calm - dt);
    if (this.swim && this.W && (W !== this.W || H !== this.H)) this.rescale(W / this.W, H / this.H);
    this.W = W; this.H = H;
    this.t += dt;
    this.vis += ((amount > 0.01 ? 1 : 0) - this.vis) * k(1.2);
    this.hide = Math.max(0, this.hide - dt);
    this.tuck = Math.max(0, this.tuck - dt);
    this.boost = Math.max(0, this.boost - dt);
    this.pale *= Math.exp(-dt / 2);
    this.wash += dt;
    for (let i = 0; i < 8; i++) this.curl[i] += dt;
    for (const b of this.blobs) {
      b.life += dt;
      b.x += (b.vx + flowX * 0.6) * dt; b.y += (b.vy + flowY * 0.6) * dt;
      const drag = Math.exp(-dt * 1.4);
      b.vx *= drag; b.vy *= drag;
      b.r = 1 + 4.5 * Math.sqrt(b.life / b.max);
    }
    this.blobs = this.blobs.filter(b => b.life < b.max);
    // its pose: into the swimming one as it sets off; back, slowly while it slips under a new rock
    this.pose = this.swim ? Math.min(1, this.pose + dt / 0.6) : Math.max(0, this.pose - dt / (this.tuck > 0 ? 5 : 1.2));
    if (this.swim) { this.swimOn(dt); return; }
    // a turtle: too close, and it inks and darts in; once in, it stays in till the turtle's gone
    if (this.vis > 0.5 && turtles.length) {
      if (this.out > 0.2 && this.turtleGap(this.hx, this.hy) < SCARE) this.startle();
      const den = this.rockAt(this.den);
      if ((this.out < 0.2 || this.hide > 0) && this.turtleGap(den.x, den.y) < CLEAR + den.r) this.hide = Math.max(this.hide, 1.5);
    }
    // at home: it darts in, slips in gently under a rock it's just reached,
    // and creeps out in pulls
    const want = this.hide > 0 ? 0.04 : this.tuck > 0 ? 0.08 : 0.18 + 0.82 * smooth(0.05, 0.75, amount);
    const was = this.out;
    if (want < this.out) this.out += (want - this.out) * k(this.hide > 0 ? 0.25 : 1);
    else this.out += (want - this.out) * k(2.5) * (0.3 + 1.4 * Math.max(0, Math.sin(this.t * 2.2)));
    this.pull += (clamp01(((this.out - was) / Math.max(dt, 1e-3)) * 4) - this.pull) * k(0.3);
    const [x, y, face] = this.homeAt(this.out);
    this.hx = x; this.hy = y;
    let d = face - this.a; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.a += Math.max(-1.6 * dt, Math.min(1.6 * dt, d));
    // living under a rock that's taken (the eel's): out of sight, it's simply elsewhere; out, it moves house
    if (this.taken && this.den === this.taken && !this.swim) {
      const free = this.homes.filter(r => r !== this.taken);
      if (free.length && (this.vis < 0.1 || this.out < 0.05)) {
        let best = free[0];
        for (const r of free) if (r.r > best.r) best = r;
        this.den = best;
      } else if (free.length && this.hide <= 0 && this.tuck <= 0 && this.out > 0.3) {
        this.evict -= dt;
        if (this.evict <= 0) { this.evict = 3; this.leave(); }
      }
    }
    // now and then (out on the sand, nothing amiss, the slider well up) it moves house
    if (this.vis > 0.9 && this.hide <= 0 && this.tuck <= 0 && this.out > 0.7 && amount > 0.3 && this.homes.length > 1) {
      this.roam -= dt;
      if (this.roam < 0) this.leave();
    }
  }

  /**
   * Off to another rock: out from this one, round, and in to that one from
   * the open water; the nearer ones more often, and only by a way that keeps
   * clear of the turtles (if there's none, it waits).
   */
  private leave(): void {
    const others = this.homes.filter(r => r !== this.den && r !== this.taken);
    if (!others.length) { this.roam = 10; return; }
    const from = this.rockAt(this.den);
    const ways = others.map(r => this.plan(r, this.hx, this.hy, from.face));
    const w = others.map((r, i) => {
      if (this.clearance(ways[i], 0) < WIDE) return 0;
      const q = this.rockAt(r);
      return 1 / (40 + Math.hypot(q.x - from.x, q.y - from.y));
    });
    const sum = w.reduce((s, v) => s + v, 0);
    if (!sum) { this.roam = 4; return; }
    let pick = Math.random() * sum, i = 0;
    while (i < others.length - 1 && (pick -= w[i]) > 0) i++;
    while (!w[i]) i--; // (rounding)
    this.old = this.den;
    this.den = others[i];
    this.go(ways[i], false);
  }

  /**
   * A turtle across its way (or about to be): it makes for the nearest rock
   * it can reach keeping clear of it (inking first if the turtle's on it).
   */
  private veer(scared: boolean): void {
    if (scared) this.startle();
    const back = this.a; // its arms trail back the way it came; it's heading the other way
    let best = -1, bd = Infinity;
    const ways = this.homes.map(r => this.plan(r, this.hx, this.hy, back + Math.PI));
    this.homes.forEach((r, i) => {
      const clear = this.clearance(ways[i], 0);
      const q = this.rockAt(r), d = Math.hypot(q.x - this.hx, q.y - this.hy) + (clear < WIDE * 0.6 ? 1e4 : 0) + (r === this.taken ? 1e5 : 0); // a clear way first (never the eel's)
      if (d < bd) { bd = d; best = i; }
    });
    if (best < 0) return;
    if (this.homes[best] === this.den && !scared) return; // (its way's no worse than any)
    this.den = this.homes[best];
    this.go(ways[best], true);
  }

  /**
   * A pufferfish blew itself up at it, at (x, y): out at home, it darts in
   * under its rock and stays in a while; swimming, it makes for the nearest
   * rock that isn't back past the pufferfish, to hide there.
   */
  shy(x: number, y: number): void {
    if (this.vis < 0.5) return;
    if (!this.swim) { this.hide = Math.max(this.hide, 4); return; }
    const near = Math.hypot(x - this.hx, y - this.hy);
    let best = -1, bd = Infinity;
    this.homes.forEach((r, i) => {
      const q = this.rockAt(r);
      const d = Math.hypot(q.x - this.hx, q.y - this.hy) + (Math.hypot(q.x - x, q.y - y) < near + q.r ? 1e4 : 0) + (r === this.taken ? 1e5 : 0); // (not past it, nor the eel's)
      if (d < bd) { bd = d; best = i; }
    });
    if (best < 0) return;
    const back = this.a;
    this.den = this.homes[best];
    this.go(this.plan(this.den, this.hx, this.hy, back + Math.PI), true);
  }

  /** Its way to a rock (x, y, distance along, at points along it): from (sx, sy) heading `dir`, in from the open water. */
  private plan(to: Rock, sx: number, sy: number, dir: number): Float32Array {
    const [ex, ey, eFace] = this.homeAt(ARRIVE, to);
    const sFace = dir;
    const len = Math.hypot(ex - sx, ey - sy);
    // a curve: out from the old rock the way it faced, in to the new one from the way it faces
    const p1x = sx + Math.cos(sFace) * len * 0.4, p1y = sy + Math.sin(sFace) * len * 0.4;
    const p2x = ex + Math.cos(eFace) * len * 0.4, p2y = ey + Math.sin(eFace) * len * 0.4;
    const N = 40, pts = new Float32Array((N + 1) * 3);
    let dist = 0;
    for (let i = 0; i <= N; i++) {
      const u = i / N, v = 1 - u;
      const x = v * v * v * sx + 3 * v * v * u * p1x + 3 * v * u * u * p2x + u * u * u * ex;
      const y = v * v * v * sy + 3 * v * v * u * p1y + 3 * v * u * u * p2y + u * u * u * ey;
      if (i) dist += Math.hypot(x - pts[(i - 1) * 3], y - pts[(i - 1) * 3 + 1]);
      pts[i * 3] = x; pts[i * 3 + 1] = y; pts[i * 3 + 2] = dist;
    }
    return pts;
  }

  /** Off it goes along a way (already swimming: on from where it is, at the pace it's going). */
  private go(pts: Float32Array, on: boolean): void {
    this.path = pts;
    this.gone = 0;
    if (!on) { this.speed = 0; this.stroke = 0; }
    this.gliding = false;
    this.look = 0.25;
    this.swim = true;
  }

  /** The window changed size while it swims: its way there, stretched to fit (as far along it as it was). */
  private rescale(sx: number, sy: number): void {
    const pts = this.path, n = pts.length / 3, was = pts[(n - 1) * 3 + 2] || 1;
    let dist = 0;
    for (let i = 0; i < n; i++) {
      pts[i * 3] *= sx; pts[i * 3 + 1] *= sy;
      if (i) dist += Math.hypot(pts[i * 3] - pts[(i - 1) * 3], pts[i * 3 + 1] - pts[(i - 1) * 3 + 1]);
      pts[i * 3 + 2] = dist;
    }
    this.gone *= dist / was;
  }

  /**
   * Swimming, mantle first. A stroke: its arms open slowly (dragging, so it
   * slows), snap shut (the push: it surges forward), and stay together a
   * moment as it glides. The push is only as strong as it's lined up with
   * the way it's going (so setting off, it turns, then shoots away). Near
   * the new rock it finishes its stroke and glides on in.
   */
  private swimOn(dt: number): void {
    // turtles: one right on it, and it inks and makes for the nearest rock clear
    // of it; one about to cross its way, and it quietly makes for another
    if (this.turtles.length && this.vis > 0.5) {
      const left = this.path[this.path.length - 1] - this.gone;
      if (this.turtleGap(this.hx, this.hy) < SCARE && this.calm <= 0) this.veer(true);
      else if ((this.look -= dt) <= 0) {
        this.look = 0.25;
        if (left > 20 && this.clearance(this.path, this.gone) < WIDE * 0.7) this.veer(false);
      }
    }
    const pts = this.path, N = pts.length / 3 - 1, len = pts[N * 3 + 2];
    const prev = this.stroke;
    this.stroke = (this.stroke + dt / (this.boost > 0 ? 0.62 : 0.85)) % 1;
    if (this.stroke < prev) this.gliding = len - this.gone < 75;
    const s = this.stroke;
    const opening = this.gliding ? 0 : s < 0.55 ? ease(s / 0.55) : s < 0.72 ? 1 - ease((s - 0.55) / 0.17) : 0;
    const closing = Math.max(0, this.open - opening) / Math.max(dt, 1e-3);
    this.open = opening;
    this.squeeze += (Math.min(1, closing / 7) - this.squeeze) * (1 - Math.exp(-dt / 0.08));
    let d = 0;   // how far it has yet to turn to the way it's going (worked out below, from last frame's)
    {
      let i = 0;
      while (i < N - 1 && pts[(i + 1) * 3 + 2] < this.gone) i++;
      const back = Math.atan2(pts[i * 3 + 1] - pts[(i + 1) * 3 + 1], pts[i * 3] - pts[(i + 1) * 3]);
      d = Math.atan2(Math.sin(back - this.a), Math.cos(back - this.a));
    }
    const lined = Math.pow(Math.max(0, Math.cos(d)), 2);
    this.speed += (55 * closing * lined * (this.boost > 0 ? 1.4 : 1) - (0.6 + 1.4 * this.open) * this.speed) * dt;
    // gliding in, it slows smoothly to the pace it goes on in under the rock at (no stop at the door)
    this.speed = Math.min(this.speed, ENTER + 2.2 * (len - this.gone));
    if (this.gliding) this.speed = Math.max(this.speed, ENTER);
    this.gone = Math.min(len, this.gone + this.speed * dt);
    let i = 0;
    while (i < N - 1 && pts[(i + 1) * 3 + 2] < this.gone) i++;
    const seg = Math.max(1e-6, pts[(i + 1) * 3 + 2] - pts[i * 3 + 2]), u = clamp01((this.gone - pts[i * 3 + 2]) / seg);
    this.hx = pts[i * 3] + (pts[(i + 1) * 3] - pts[i * 3]) * u;
    this.hy = pts[i * 3 + 1] + (pts[(i + 1) * 3 + 1] - pts[i * 3 + 1]) * u;
    // mantle first: its arms point back the way it came; it turns to that, not at once
    const back = Math.atan2(pts[i * 3 + 1] - pts[(i + 1) * 3 + 1], pts[i * 3] - pts[(i + 1) * 3]);
    d = Math.atan2(Math.sin(back - this.a), Math.cos(back - this.a));
    this.a += Math.max(-3.5 * dt, Math.min(3.5 * dt, d));
    this.out = 1;
    this.pull = 0;
    if (this.gone >= len - 0.01) {
      // there: it slips straight on in under the rock (as fast as it came), arms trailing after it
      this.swim = false;
      this.old = null;
      this.out = ARRIVE;
      this.tuck = this.boost > 0 ? 5 : 2.6;
      this.roam = rnd(45, 100);
    }
  }

  /** Its colour at `s` along it (0 its head … 1 its arms' tips): the new colour washes outward. */
  private colourAt(s: number): RGB {
    let c = mixC(this.from, this.to, clamp01((this.wash - s * 0.7) / 0.35));
    if (this.pale > 0.01) c = mixC(c, PALE, this.pale * 0.85);
    return this.dusk > 0.01 ? mixC(c, this.deep, this.dusk) : c;
  }
  /** At night its colours sink toward the water's (like the coral's do). */
  private dusk = 0;
  private deep: RGB = [0, 0, 0];

  /** Near its den (or the one it's leaving): drawn before the rocks, so the rock covers it. */
  private under(x: number, y: number): boolean {
    for (const r of this.old ? [this.den, this.old] : [this.den]) {
      const k = this.rockAt(r);
      if (Math.hypot(x + 0.5 - k.x, y + 0.5 - k.y) < k.r * 1.35 + 1) return true;
    }
    return false;
  }

  /**
   * The octopus, on the sea floor: 'den' draws what's near its den (before
   * the rocks; it works out the frame), 'sand' the rest while it's at home
   * (before the coral), 'top' the rest while it swims (after the rocks).
   */
  draw(s: Surface, pal: Palette, layer: 'den' | 'sand' | 'top'): void {
    if (this.vis < 0.02) return;
    if (layer === 'den') this.shape(pal);
    else if ((layer === 'top') !== this.swim) return; // (at home it's under the coral; swimming, over it all)
    const den = layer === 'den';
    for (const op of this.ops) {
      if (this.under(op.x, op.y) !== den) continue;
      if (op.k === 0) s.darken(op.x, op.y, op.a);
      else if (op.k === 1) s.blend(op.x, op.y, op.c, op.a);
      else s.add(op.x, op.y, op.c, op.a);
    }
  }

  /** Works out what to draw this frame. */
  private shape(pal: Palette): void {
    this.dusk = 0.45 * pal.bio;
    this.deep = pal.ramp[2];
    const A = this.vis, o = this.out, t = this.t;
    const ca = Math.cos(this.a), sa = Math.sin(this.a);
    const hx = this.hx, hy = this.hy;
    const pts: [number, number, RGB][] = [];
    const glows: [number, number, number][] = [];
    const reach = Math.pow(smooth(0.03, 0.45, o), 0.8), spread = smooth(0.25, 1, o);
    // squeezed small under its rock (an octopus fits through any gap bigger than its beak), filling out as it comes
    const pose = this.pose, sz = (0.5 + 0.5 * smooth(0.12, 0.6, o)) * (1 - pose) + pose;
    // the arms: from round the front of its head, thick at the root and
    // tapering. At home they spread like a fan, each swaying, its tip
    // curling outward (tight as it plays), stretching out further as it
    // pulls itself out. Swimming, they open wide (tips curling out, like an
    // umbrella) and snap shut behind it, a wave running down them as it
    // glides. Between the two it eases from one pose to the other.
    const fanW = (1.3 + 0.9 * spread) * (1 - pose) + (0.12 + 1.15 * this.open) * pose;
    const wave = this.gone * 0.35;
    for (let i = 0; i < 8; i++) {
      const fan = (-1 + (2 * i) / 7) * fanW;
      const LH = (2.5 + 9 * reach) * (0.75 + 0.25 * sz) + 2.5 * this.pull * Math.max(0, Math.sin(t * 2.2 + i)), LS = 13.5 * (1 - 0.3 * this.open);
      const L = (LH * (1 - pose) + LS * pose) * (0.85 + 0.3 * hash(i, 3, 17));
      const side = i < 4 ? -1 : 1;
      const play = Math.exp(-this.curl[i] / 0.7) * Math.min(1, this.curl[i] / 0.06) * (0.5 + this.curlV[i]);
      const idle = 0.7 * Math.sin(t * 0.8 + i * 1.9) + 0.3 * Math.sin(t * 1.7 + i);
      let x = hx + Math.cos(this.a + fan) * 2.2 * sz, y = hy + Math.sin(this.a + fan) * 2.2 * sz;
      const N = 12;
      for (let j = 0; j <= N; j++) {
        const u = j / N;
        const bendH = idle * 0.6 * u + side * (1.6 * o + 5 * play) * u * u;
        const bendS = side * (1.1 * this.open + 0.6 * play) * u * u + 0.25 * Math.sin(wave - u * 5 + i * 0.8) * u * (1 - this.open);
        const bend = bendH * (1 - pose) + bendS * pose;
        const th = this.a + fan * (1 + 0.1 * u) + bend;
        x += Math.cos(th) * (L / N); y += Math.sin(th) * (L / N);
        const c = this.colourAt(0.2 + 0.8 * u);
        pts.push([x, y, u > 0.7 ? shade(c, 0.2) : c]);
        const w = (u < 0.25 ? 1.3 : u < 0.5 ? 0.9 : u < 0.7 ? 0.5 : 0) * Math.max(0.6, sz);   // thick at the root, tapering
        if (w) { const nx = -Math.sin(th), ny = Math.cos(th); pts.push([x + nx * w, y + ny * w, shade(c, -0.15)], [x - nx * w, y - ny * w, shade(c, 0.12)]); }
        if (play > 0.15 && pal.bio > 0.3) glows.push([x, y, 0.35 * play * pal.bio * A]);
      }
    }
    // the web between the arms' roots, round the front of its head (no gaps there)
    const web = shade(this.colourAt(0.15), -0.06), wr = (2.4 + 1.4 * reach) * sz, wx = hx + ca * 1.2 * sz, wy = hy + sa * 1.2 * sz;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const px = Math.floor(wx) + dx, py = Math.floor(wy) + dy;
      if (Math.hypot(px + 0.5 - wx, py + 0.5 - wy) < wr) pts.push([px, py, web]);
    }
    // the mantle (behind the head): a rounded sac, tapering to the back,
    // breathing; lit from the top left, a glint on it, mottled
    // (swimming: drawn out long as it goes fast, squeezed as it pushes the water out)
    const breathe = (1 + 0.05 * Math.sin(t * 1.7)) * (1 - 0.1 * this.squeeze * pose);
    const long = 1 + 0.15 * pose * Math.min(1, this.speed / 60);
    const mx = hx - ca * 4.6 * sz, my = hy - sa * 4.6 * sz;
    const body = this.colourAt(0);
    for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) {
      const px = Math.floor(mx) + dx, py = Math.floor(my) + dy;
      const qx = px + 0.5 - mx, qy = py + 0.5 - my;
      const along = qx * ca + qy * sa, across = -qx * sa + qy * ca;
      const back = Math.max(0, -along) / (6 * sz);
      const e = (along / ((along < 0 ? 6 * long : 3.4) * breathe * sz)) ** 2 + (across / (4.2 * breathe * sz * (1 - 0.3 * back * back))) ** 2;
      if (e > 1) continue;
      const lit = -(qx + qy) / 6.5 + 0.15 * (1 - e);
      let c = lit > 0.45 ? shade(body, 0.32) : lit > 0.15 ? shade(body, 0.14) : lit < -0.45 || e > 0.8 ? shade(body, -0.24) : body;
      if (hash(px, py, 41) < 0.15 && e < 0.8) c = shade(c, -0.14);
      pts.push([px, py, c]);
    }
    // the head, and its eyes on top of it either side, raised, looking out over its arms
    const head = this.colourAt(0.08);
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const px = Math.floor(hx) + dx, py = Math.floor(hy) + dy;
      if (Math.hypot(px + 0.5 - hx, py + 0.5 - hy) < Math.max(1.5, 2.7 * sz)) pts.push([px, py, head]);
    }
    const eo = Math.max(1.2, 1.9 * sz), eyes = [-1, 1].map(sd => [Math.floor(hx - sa * eo * sd - ca * 0.8 * sz), Math.floor(hy + ca * eo * sd - sa * 0.8 * sz)]);
    const lx = Math.round(ca), ly = Math.round(sa);   // its pupils: the next pixel along the way it looks
    // its shadow on the sand, a dark edge all round, then it
    const ops: Op[] = [];
    for (const [x, y] of pts) ops.push({ k: 0, x: Math.floor(x + 1), y: Math.floor(y + 1), c: INK, a: 1 - 0.22 * A });
    const edge = shade(body, -0.55);
    for (const [x, y] of pts) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) ops.push({ k: 1, x: Math.floor(x + dx), y: Math.floor(y + dy), c: edge, a: 0.85 * A });
    for (const [x, y, c] of pts) ops.push({ k: 1, x: Math.floor(x), y: Math.floor(y), c, a: A });
    for (const [x, y] of eyes) {
      ops.push({ k: 1, x: x - lx, y: y - ly, c: shade(head, 0.25), a: A });
      ops.push({ k: 1, x, y, c: PALE, a: A });
      ops.push({ k: 1, x: x + lx, y: y + ly, c: [30, 24, 20], a: A });
    }
    for (const [x, y, g] of glows) ops.push({ k: 2, x: Math.floor(x), y: Math.floor(y), c: pal.glow, a: g });
    this.ops = ops;
  }

  /** Its ink, in the water: a dark cloud of dithered puffs, spreading and thinning. */
  drawInk(s: Surface): void {
    for (const b of this.blobs) {
      const fade = (1 - b.life / b.max) * Math.min(1, b.life * 6), R = Math.ceil(b.r);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > b.r * b.r) continue;
        const x = Math.floor(b.x) + dx, y = Math.floor(b.y) + dy;
        const a = fade * (1 - d2 / (b.r * b.r + 1));
        if (BAYER[((y & 3) << 2) | (x & 3)] < a * 1.2) s.blend(x, y, INK, 0.5 * a);
      }
    }
  }

  /** What it's doing (for tests). */
  get state(): { vis: number; out: number; hide: number; ink: number; x: number; y: number; swim: boolean; roam: number } {
    return { vis: +this.vis.toFixed(2), out: +this.out.toFixed(2), hide: +this.hide.toFixed(1), ink: this.blobs.length, x: Math.round(this.hx), y: Math.round(this.hy), swim: this.swim, roam: +this.roam.toFixed(1) };
  }
  /** For tests: move house now. */
  goNow(): void { if (!this.swim && this.homes.length > 1) this.roam = 0; }
}
