// cables.ts (HOMEBASE) — patch cables as ropes: a string of points held at
// both ends by the jacks, pulled down by gravity and settled each frame
// (Verlet), so they droop, swing when you move them and twitch on the kick.

export interface P { x: number; y: number }

const N = 16;

export class Rope {
  pts: { x: number; y: number; px: number; py: number }[] = [];
  /** How much longer than the straight line it is (the slack). */
  slack: number;
  constructor(a: P, b: P, slack = 1.04) {
    this.slack = slack;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u + Math.sin(Math.PI * u) * 10;
      this.pts.push({ x, y, px: x, py: y });
    }
  }

  /** One step: the ends go to `a` and `b`; `kick` gives it a nudge. */
  step(dt: number, a: P, b: P, kick = 0, calm = false): void {
    const pts = this.pts;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const seg = (Math.max(12, d) * this.slack + 10) / (N - 1);
    const g = 900 * dt * dt;
    const damp = calm ? 0.8 : 0.94;
    for (let i = 1; i < N - 1; i++) {
      const q = pts[i];
      const vx = (q.x - q.px) * damp, vy = (q.y - q.py) * damp;
      q.px = q.x; q.py = q.y;
      const lift = kick * Math.sin((Math.PI * i) / (N - 1)) * (calm ? 0 : 1);
      q.x += vx;
      q.y += vy + g - lift;
    }
    pts[0].x = a.x; pts[0].y = a.y; pts[N - 1].x = b.x; pts[N - 1].y = b.y;
    for (let it = 0; it < 8; it++) {
      for (let i = 0; i < N - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1e-6;
        if (l <= seg) continue;   // (a rope only pulls, it doesn't push)
        const k = (l - seg) / l / 2;
        const fp = i === 0 ? 0 : 1, fq = i + 1 === N - 1 ? 0 : 1;
        const s = fp + fq || 1;
        p.x += dx * k * 2 * (fp / s); p.y += dy * k * 2 * (fp / s);
        q.x -= dx * k * 2 * (fq / s); q.y -= dy * k * 2 * (fq / s);
      }
    }
  }

  /** The point a fraction `u` along it. */
  at(u: number): P {
    const f = Math.max(0, Math.min(0.9999, u)) * (N - 1), i = Math.floor(f), k = f - i;
    const p = this.pts[i], q = this.pts[i + 1];
    return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
  }

  /** How near a point is to it (for clicking on it). */
  dist(x: number, y: number): number {
    let best = Infinity;
    for (let i = 0; i < N - 1; i++) {
      const p = this.pts[i], q = this.pts[i + 1];
      const dx = q.x - p.x, dy = q.y - p.y, l2 = dx * dx + dy * dy || 1e-6;
      const u = Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / l2));
      best = Math.min(best, Math.hypot(p.x + dx * u - x, p.y + dy * u - y));
    }
    return best;
  }
}
