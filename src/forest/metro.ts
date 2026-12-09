// metro.ts — a silent beat for the picture when there's no sound: before
// Start, and in the front page's little preview. It makes the same kinds of
// events the conductor does (a kick on each beat, hats on the eighths, a
// chord each bar…), so the forest bounces gently in time with nothing
// playing. Its patterns repeat every few bars; that's fine for a preview.

import type { BeatEvent, Mix } from './life';
import { hash } from '../shared/noise';

export class Metro {
  private next = -1;
  private step = 0;
  constructor(public bpm = 92) {}

  /** The events from the last call up to `now` (seconds, on any steady clock). */
  run(now: number, amt: Mix, out: BeatEvent[] = []): BeatEvent[] {
    const sd = 60 / this.bpm / 4;
    if (this.next < 0 || now - this.next > 1) this.next = now;   // first time, or after a long gap
    while (this.next <= now) {
      const t = this.next, s = this.step % 16, bar = Math.floor(this.step / 16);
      const r = hash(this.step, 3, 7);
      const ev = (type: BeatEvent['type'], vel: number, idx = s, extra: Partial<BeatEvent> = {}) => out.push({ t, type, vel, idx, ...extra });
      if (amt.kick > 0.02 && (s % 4 === 0 || (s === 10 && bar % 2))) ev('kick', 0.8 * amt.kick);
      if (amt.snare > 0.02 && (s === 4 || s === 12)) ev('snare', 0.8 * amt.snare);
      if (amt.hats > 0.02 && s % 2 === 0) ev(s % 4 === 2 && r < 0.3 ? 'ohat' : 'hat', 0.6 * amt.hats);
      if (amt.perc > 0.02 && s % 4 === 3 && r < 0.6) ev('perc', 0.6 * amt.perc, r < 0.3 ? 2 : 1);
      if (amt.bass > 0.02 && (s === 0 || s === 7 || s === 10)) ev('bass', 0.7 * amt.bass, 36 + (bar % 4) * 2, { dur: sd * 3 });
      if (amt.chords > 0.02 && s === 0) ev('chord', amt.chords, bar % 4, { dur: sd * 16 });
      if (amt.arp > 0.02 && s % 2 === 0) ev('arp', 0.7 * amt.arp, (s / 2) % 5);
      if (amt.lead > 0.02 && s % 8 === 0 && r < 0.7) ev('lead', amt.lead, 72, { pitch: hash(bar, s, 11) });
      if (amt.texture > 0.02 && bar % 4 === 2 && s === 6) ev('leaf', 0.7);
      if (amt.texture > 0.02 && bar % 8 === 0 && s === 0 && bar > 0) ev('gust', 1);
      if ((amt.snare > 0.02 || amt.perc > 0.02) && bar % 4 === 3 && s === 12) ev('fill', 1);
      if (amt.texture > 0.02 && bar % 4 === 1 && s === 0) ev('fx', 0.7, 0, { dur: sd * 8 });
      if (amt.rain > 0.02 && hash(this.step % 32, 5, 9) < Math.pow(amt.rain, 0.8) * (0.15 + 0.95 * (s % 4 === 0 ? 1 : s % 2 ? 0.35 : 0.62))) ev('rain', 0.7 * amt.rain, hash(this.step % 32, 6, 2) < 0.4 ? 1 : 0);
      if (amt.snails > 0.02 && s === 0 && bar % 2 === 0) for (let i = 0; i < 3; i++) ev('snail', amt.snails, i, { pitch: hash(bar >> 1, i, 4), dur: 0.9 });
      this.next += sd;
      this.step++;
    }
    return out;
  }
}
