// envelope.ts — ADSR envelopes scheduled on AudioParams.
//
// An envelope is the shape a note follows over time:
//   Attack  — rise from where it is to the peak, in A seconds (a straight line)
//   Decay   — fall from the peak towards the sustain level
//   Sustain — the level held while the key is down
//   Release — fall back to rest after the key is let go
//
// Decay and release use setTargetAtTime, an exponential curve that sounds
// natural. Its "time constant" is the time to cover 63 % of the way; using
// D/4 means the stage is ~98 % done after D seconds.
//
// We also keep a plain copy of the schedule, so we can work out the value at
// any moment (valueAt). That lets a release start exactly from wherever the
// envelope is — even when it's scheduled in the future (by the sequencer or
// the arpeggiator) — in every browser.

interface Stage { t0: number; from: number; peak: number; sus: number; A: number; D: number; tr?: number; rFrom?: number; R?: number }

export class Envelope {
  private stage: Stage | null = null;
  constructor(private param: AudioParam, private rest = 0) {}

  start(t: number, o: { from: number; peak: number; sus: number; A: number; D: number }): void {
    const p = this.param;
    p.cancelScheduledValues(t);
    p.setValueAtTime(o.from, t);
    p.linearRampToValueAtTime(o.peak, t + o.A);
    p.setTargetAtTime(o.sus, t + o.A, Math.max(0.001, o.D / 4));
    this.stage = { t0: t, ...o };
  }

  valueAt(t: number): number {
    const s = this.stage;
    if (!s) return this.rest;
    if (s.tr != null && t >= s.tr) return this.rest + (s.rFrom! - this.rest) * Math.exp(-(t - s.tr) / Math.max(0.001, s.R! / 4));
    if (t <= s.t0) return s.from;
    if (t < s.t0 + s.A) return s.from + (s.peak - s.from) * ((t - s.t0) / s.A);
    return s.sus + (s.peak - s.sus) * Math.exp(-(t - s.t0 - s.A) / Math.max(0.001, s.D / 4));
  }

  /** Let go: fall from the current value to rest over R seconds. */
  release(t: number, R: number): void {
    if (!this.stage) return;
    const v = this.valueAt(t);
    const p = this.param;
    p.cancelScheduledValues(t);
    p.setValueAtTime(v, t);
    p.setTargetAtTime(this.rest, t, Math.max(0.001, R / 4));
    this.stage = { ...this.stage, tr: t, rFrom: v, R };
  }

  /** A ~10 ms fade (voice stealing, stop): quick, but no click. */
  quickStop(t: number): void {
    const v = this.valueAt(t);
    const p = this.param;
    p.cancelScheduledValues(t);
    p.setValueAtTime(v, t);
    p.linearRampToValueAtTime(this.rest, t + 0.012);
    this.stage = { ...(this.stage ?? { t0: t, from: v, peak: v, sus: v, A: 0, D: 0 }), tr: t, rFrom: v, R: 0.012 };
  }
}
