// tide.ts — the shared clockwork: the waves' phase, how big the swell is,
// and the pads' breathing. The sound schedules from these and the picture
// draws from the same functions of the same time, so they stay in step.

/** 0 below a, 1 above b, smooth in between. */
export const smooth = (a: number, b: number, x: number): number => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** How long one swell takes (seconds), from wave speed and storminess. */
export const swellPeriod = (waveSpeed: number, intensity: number): number =>
  (14 - 9 * waveSpeed) * (1 - 0.35 * smooth(0.8, 1, intensity));

/**
 * The waves' phase over time. The speed can change at any moment without the
 * waves jumping: each change starts a new straight segment of phase.
 */
export class Tide {
  private segs: { t0: number; p0: number; rate: number }[] = [{ t0: 0, p0: 0, rate: 0.6 }];
  rate = 0.6;
  target = 0.6;

  phase(t: number): number {
    for (let i = this.segs.length - 1; i >= 0; i--) {
      const s = this.segs[i];
      if (s.t0 <= t || i === 0) return s.p0 + s.rate * (t - s.t0);
    }
    return 0;
  }

  /** Ease the speed toward `target`, the change taking effect at time t. */
  step(t: number, dt: number): void {
    const r = this.rate + (this.target - this.rate) * (1 - Math.exp(-dt / 1.5));
    if (Math.abs(r - this.rate) < 1e-5) return;
    this.segs.push({ t0: t, p0: this.phase(t), rate: r });
    this.rate = r;
    // keep the last few seconds' worth
    while (this.segs.length > 2 && this.segs[1].t0 < t - 12) this.segs.shift();
  }

  /** How big the waves are right now: 0 (lull) … 1 (a big set). Irregular, never repeating exactly. */
  swell(t: number): number {
    const p = this.phase(t);
    const a = 0.5 + 0.5 * Math.sin(p);
    const b = 0.5 + 0.5 * Math.sin(p * 0.618 + 1.3);
    return 0.65 * Math.pow(a, 1.5) + 0.35 * b;
  }
}

/** The pads breathe: a slow 0 → 1 → 0 every 6 s (jellyfish pulse with it). */
export const breath = (t: number): number => 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / 6);
