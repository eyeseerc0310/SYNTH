// taste.ts (landing) — a card pointed at plays a little of its place's own
// sound, as it was left: SHALLOWS' sea, UNDERGROWTH's beat, HOMEBASE's groove.
// It grows in slowly (gently at first, then faster, then settling), stays
// quiet, and fades away when the pointer leaves; then the place's sound rests.
// Each place makes its own (tasteOcean, tasteForest, tasteHome) on the site's
// context, so there's none before the first click, tap or key press.

import type { Taste } from '../shared/audio';

/** How loud a taste gets (of the place's own level); how long it takes to grow in, and to fade away. */
const PEAK = 0.35, GROW = 3.2, FADE = 1.2;
/** Slow, then faster, then slow. */
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x);

export type MakeTaste = () => Promise<(ctx: AudioContext, out: AudioNode) => Taste>;

export class PlaceTaste {
  private out: GainNode | null = null;
  private taste: Promise<Taste | null> | null = null;
  private on = false;
  private restT = 0;
  /** The glide under way (on the audio clock). */
  private from = 0;
  private to = 0;
  private t0 = 0;
  private dur = 0;

  constructor(private make: MakeTaste) {}

  /** Pointed at: grow in (the place's sound is made the first time). */
  start(ctx: AudioContext): void {
    if (this.on) return;
    this.on = true;
    clearTimeout(this.restT);
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.gain.value = 0;
      this.out.connect(ctx.destination);
    }
    const out = this.out;
    this.taste ??= this.make().then(f => f(ctx, out)).catch(() => null);
    void this.taste.then(t => {
      if (!t || !this.on) return;
      t.play();
      this.glide(PEAK, GROW);
    });
  }

  /** Let go (or the place is chosen, or the sound turned off): fade away, then rest. */
  stop(fade = FADE): void {
    if (!this.on) return;
    this.on = false;
    if (!this.out) return;
    this.glide(0, fade);
    clearTimeout(this.restT);
    this.restT = window.setTimeout(() => { if (!this.on) void this.taste?.then(t => t?.rest()); }, fade * 1000 + 150);
  }

  /** How loud it is at `t` (on the audio clock). */
  private level(t: number): number {
    const k = this.dur > 0 ? Math.min(1, Math.max(0, (t - this.t0) / this.dur)) : 1;
    return this.from + (this.to - this.from) * ease(k);
  }

  /** From wherever it is now to `to`, over `dur` seconds, slow-fast-slow. */
  private glide(to: number, dur: number): void {
    const p = this.out!.gain, now = this.out!.context.currentTime;
    const from = this.level(now), N = 24;
    p.cancelScheduledValues(now);
    p.setValueAtTime(from, now);
    for (let i = 1; i <= N; i++) p.linearRampToValueAtTime(from + (to - from) * ease(i / N), now + (dur * i) / N);
    this.from = from; this.to = to; this.t0 = now; this.dur = dur;
  }
}
