// envelope.js — ADSR envelopes scheduled on AudioParams.
//
// An envelope is the shape a note's loudness (or filter) follows:
//   Attack  — rise from the start value to the peak, in A seconds (straight line)
//   Decay   — fall from the peak towards the sustain level
//   Sustain — the level held while the key is down
//   Release — fall back to rest after the key is let go
//
// Decay and release use setTargetAtTime, an exponential curve that sounds
// natural. Its "time constant" is the time to cover 63 % of the way; we use
// D/4 so the stage is ~98 % done after D seconds.
//
// We also keep a plain JS copy of the schedule, so we can work out the value
// at any moment (valueAt). That lets a release start exactly from wherever the
// envelope is, even when scheduled in the future (the arpeggiator does that),
// in every browser — no reliance on cancelAndHoldAtTime.

export class Envelope {
  constructor(param) {
    this.param = param;
    this.rest = 0;
    this.stage = null; // { t0, from, peak, sus, A, D } and, after release, { tr, rFrom, R }
  }

  /** Start (or restart) the envelope at time t. */
  start(t, { from, peak, sus, A, D, rest = 0 }) {
    this.rest = rest;
    const p = this.param;
    p.cancelScheduledValues(t);
    p.setValueAtTime(from, t);
    p.linearRampToValueAtTime(peak, t + A);
    p.setTargetAtTime(sus, t + A, Math.max(0.001, D / 4));
    this.stage = { t0: t, from, peak, sus, A, D };
  }

  /** The envelope's value at time t (from our copy of the schedule). */
  valueAt(t) {
    const s = this.stage;
    if (!s) return this.rest;
    if (s.tr != null && t >= s.tr) {
      return this.rest + (s.rFrom - this.rest) * Math.exp(-(t - s.tr) / Math.max(0.001, s.R / 4));
    }
    if (t <= s.t0) return s.from;
    if (t < s.t0 + s.A) return s.from + (s.peak - s.from) * ((t - s.t0) / s.A);
    return s.sus + (s.peak - s.sus) * Math.exp(-(t - s.t0 - s.A) / Math.max(0.001, s.D / 4));
  }

  /** Let go: fall from the current value to rest over R seconds. */
  release(t, R) {
    if (!this.stage) return;
    const v = this.valueAt(t);
    const p = this.param;
    p.cancelScheduledValues(t);
    p.setValueAtTime(v, t);
    p.setTargetAtTime(this.rest, t, Math.max(0.001, R / 4));
    this.stage = { ...this.stage, tr: t, rFrom: v, R };
  }

  /** Change the sustain level of a held note smoothly. */
  setSustain(t, sus) {
    const s = this.stage;
    if (!s || s.tr != null || t < s.t0 + s.A) return;
    const v = this.valueAt(t);
    this.param.cancelScheduledValues(t);
    this.param.setValueAtTime(v, t);
    this.param.setTargetAtTime(sus, t, 0.03);
    // Re-base our copy: from now on it decays from v towards the new level.
    this.stage = { t0: t, from: v, peak: v, sus, A: 0, D: 0.12 };
  }

  /** Very short fade to rest (voice stealing): ~10 ms, no click. */
  quickStop(t) {
    const v = this.valueAt(t);
    const p = this.param;
    p.cancelScheduledValues(t);
    p.setValueAtTime(v, t);
    p.linearRampToValueAtTime(this.rest, t + 0.012);
    this.stage = { ...(this.stage || {}), tr: t, rFrom: v, R: 0.012 };
  }
}
