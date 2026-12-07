// cables.ts (HOMEBASE) — patch cables as ropes: a string of points held at
// both ends by the jacks, pulled down by gravity and settled each frame
// (Verlet), so they droop, swing when you move them and twitch on the kick.
//
// PINS. A cable can be clipped to the desk at points of your choosing (its
// pins): it then runs jack → pin → pin → jack, each stretch between them a
// rope of its own that sags in the same way. Every stretch has N points, the
// points where they meet (the ends and the pins) held still.

export interface P { x: number; y: number }
type Pt = { x: number; y: number; px: number; py: number };

const N = 16;
const S = N - 1;   // (the points in a stretch, less the one it shares with the next)

/** Points spaced evenly along a line through `poly` (n of them, the first and last its ends). */
function resample(poly: P[], n: number): Pt[] {
  const len: number[] = [0];
  for (let i = 1; i < poly.length; i++) len.push(len[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y));
  const total = len[len.length - 1] || 1e-6, out: Pt[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const want = (total * k) / (n - 1);
    while (j < poly.length - 2 && len[j + 1] < want) j++;
    const seg = len[j + 1] - len[j] || 1e-6, u = Math.max(0, Math.min(1, (want - len[j]) / seg));
    const x = poly[j].x + (poly[j + 1].x - poly[j].x) * u, y = poly[j].y + (poly[j + 1].y - poly[j].y) * u;
    out.push({ x, y, px: x, py: y });
  }
  return out;
}

export class Rope {
  pts: Pt[] = [];
  /** Where it's clipped to the desk, in order from its out end (art px). */
  pins: P[] = [];
  /** How much longer than the straight line it is (the slack). */
  slack: number;
  constructor(a: P, b: P, slack = 1.02, pins: P[] = []) {
    this.slack = slack;
    this.layout(a, b, pins);
  }

  /** Lay it out afresh: hanging from each held point to the next, through these pins. */
  layout(a: P, b: P, pins: P[]): void {
    this.pins = pins.map(q => ({ x: q.x, y: q.y }));
    const held = [a, ...this.pins, b];
    this.pts = [];
    for (let s = 0; s < held.length - 1; s++) {
      const p = held[s], q = held[s + 1];
      for (let i = s ? 1 : 0; i < N; i++) {
        const u = i / S;
        const x = p.x + (q.x - p.x) * u, y = p.y + (q.y - p.y) * u + Math.sin(Math.PI * u) * 10;
        this.pts.push({ x, y, px: x, py: y });
      }
    }
  }

  /** A new pin at point `f` along it (an index into pts, with its fraction), where it lies now: it keeps its shape. */
  insertPin(f: number, at: P): number {
    const s = Math.min(this.pins.length, Math.floor(f / S));
    const a = s * S, b = a + S;
    const cut = Math.max(a + 0.01, Math.min(b - 0.01, f)), ci = Math.floor(cut), ck = cut - ci;
    const mid = { x: this.pts[ci].x + (this.pts[ci + 1].x - this.pts[ci].x) * ck, y: this.pts[ci].y + (this.pts[ci + 1].y - this.pts[ci].y) * ck };
    const left = [...this.pts.slice(a, ci + 1), mid], right = [mid, ...this.pts.slice(ci + 1, b + 1)];
    const l = resample(left, N), r = resample(right, N);
    l[S] = r[0] = { x: at.x, y: at.y, px: at.x, py: at.y };
    this.pts.splice(a, N, ...l, ...r.slice(1));
    this.pins.splice(s, 0, { x: at.x, y: at.y });
    return s;
  }

  /** Take pin `i` out: the stretches either side of it become one (as they lie). */
  removePin(i: number): void {
    const a = i * S, b = a + 2 * S;
    const joined = resample(this.pts.slice(a, b + 1), N);
    this.pts.splice(a, 2 * S + 1, ...joined);
    this.pins.splice(i, 1);
  }

  /** One step: the ends go to `a` and `b` (the pins stay where they are); `kick` gives it a nudge. */
  step(dt: number, a: P, b: P, kick = 0, calm = false): void {
    const pts = this.pts, last = pts.length - 1;
    const held = [a, ...this.pins, b];
    const seg: number[] = [];
    for (let s = 0; s < held.length - 1; s++) {
      const d = Math.hypot(held[s + 1].x - held[s].x, held[s + 1].y - held[s].y);
      seg.push((Math.max(12, d) * this.slack + 6) / S);
    }
    const g = 900 * dt * dt;
    const damp = calm ? 0.8 : 0.94;
    for (let i = 1; i < last; i++) {
      if (i % S === 0) continue;
      const q = pts[i];
      const vx = (q.x - q.px) * damp, vy = (q.y - q.py) * damp;
      q.px = q.x; q.py = q.y;
      const lift = kick * Math.sin((Math.PI * (i % S)) / S) * (calm ? 0 : 1);
      q.x += vx;
      q.y += vy + g - lift;
    }
    held.forEach((h, s) => { const q = pts[s * S]; q.x = q.px = h.x; q.y = q.py = h.y; });
    for (let it = 0; it < 8; it++) {
      for (let i = 0; i < last; i++) {
        const p = pts[i], q = pts[i + 1];
        const L = seg[Math.floor(i / S)];
        const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1e-6;
        if (l <= L) continue;   // (a rope only pulls, it doesn't push)
        const k = (l - L) / l / 2;
        const fp = i % S === 0 ? 0 : 1, fq = (i + 1) % S === 0 ? 0 : 1;
        const s = fp + fq || 1;
        p.x += dx * k * 2 * (fp / s); p.y += dy * k * 2 * (fp / s);
        q.x -= dx * k * 2 * (fq / s); q.y -= dy * k * 2 * (fq / s);
      }
    }
  }

  /** The point a fraction `u` along it. */
  at(u: number): P {
    const f = Math.max(0, Math.min(0.9999, u)) * (this.pts.length - 1), i = Math.floor(f), k = f - i;
    const p = this.pts[i], q = this.pts[i + 1];
    return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
  }

  /** How near a point is to it, and where along it that nearest point is (an index into pts, with its fraction). */
  nearest(x: number, y: number): { d: number; f: number } {
    let best = Infinity, f = 0;
    for (let i = 0; i < this.pts.length - 1; i++) {
      const p = this.pts[i], q = this.pts[i + 1];
      const dx = q.x - p.x, dy = q.y - p.y, l2 = dx * dx + dy * dy || 1e-6;
      const u = Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / l2));
      const d = Math.hypot(p.x + dx * u - x, p.y + dy * u - y);
      if (d < best) { best = d; f = i + u; }
    }
    return { d: best, f };
  }
  /** How near a point is to it (for clicking on it). */
  dist(x: number, y: number): number { return this.nearest(x, y).d; }
  /** The pin within `r` of a point (−1 none). */
  pinAt(x: number, y: number, r: number): number {
    let best = -1, bd = r;
    this.pins.forEach((q, i) => { const d = Math.hypot(q.x - x, q.y - y); if (d <= bd) { bd = d; best = i; } });
    return best;
  }
}
