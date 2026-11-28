// arp.ts — the arpeggiator.
//
// Hold a chord and the arp plays its notes one at a time, in time with the
// tempo. Patterns: Up, Down, Bounce (up then down, without repeating the end
// notes) and Random. OCTAVES repeats the pattern higher up; GATE is how long
// each note sounds, as a share of a step.
//
// Like everything timed, it schedules each step slightly ahead on the audio
// clock (see core.ts), so the rhythm stays steady while the page draws.
// The first step waits ~30 ms after the first key, so a chord played as
// separate key presses is gathered before it starts.

import { ARP_RATES, type Params } from './params';

export interface ArpTarget {
  now: number;
  params(): Params;
  bpm(): number;
  noteOn(note: number, vel: number, t: number): void;
  noteOff(note: number, t: number): void;
}

export class Arp {
  private held: number[] = [];          // in the order they were pressed
  private vel = new Map<number, number>();
  private step = 0;
  private dir = 1;
  private nextTime = 0;
  private kick = 0;
  running = false;
  /** What played when (for the screen): [{ t, note }] */
  history: { t: number; note: number }[] = [];

  constructor(private target: ArpTarget, clockFns: Set<(now: number, ahead: number) => void>) {
    clockFns.add((now, ahead) => this.tick(now, ahead));
  }

  noteOn(note: number, vel: number): void {
    if (!this.held.includes(note)) this.held.push(note);
    this.vel.set(note, vel);
    if (!this.running) {
      this.running = true;
      this.step = 0;
      this.dir = 1;
      this.nextTime = this.target.now + 0.03;
      clearTimeout(this.kick);
      this.kick = window.setTimeout(() => this.tick(this.target.now, 0.12), 20);
    }
  }

  noteOff(note: number): void {
    this.held = this.held.filter(n => n !== note);
    if (!this.held.length) this.running = false;
  }

  clear(): void {
    this.held = [];
    this.running = false;
  }

  /** The notes in pattern order, across the octaves. */
  private sequence(p: Params): number[] {
    const base = [...this.held].sort((a, b) => a - b);
    const seq: number[] = [];
    for (let o = 0; o < p.arpOct; o++) for (const n of base) seq.push(n + 12 * o);
    if (p.arpMode === 1) seq.reverse();
    return seq;
  }

  private nextIndex(len: number, mode: number): number {
    if (len <= 1) return 0;
    if (mode === 3) return Math.floor(Math.random() * len);
    if (mode === 2) {
      // bounce: 0 1 2 3 2 1 0 1 …
      const i = Math.min(this.step, len - 1);
      if (i + this.dir >= len || i + this.dir < 0) this.dir = -this.dir;
      this.step = i + this.dir;
      return i;
    }
    const i = this.step % len;
    this.step = (this.step + 1) % len;
    return i;
  }

  private tick(now: number, ahead: number): void {
    const p = this.target.params();
    if (!this.running || !p.arpOn) return;
    // never schedule in the past (just started, or the tab was asleep)
    if (this.nextTime < now) this.nextTime = now + 0.005;
    while (this.nextTime < now + ahead) {
      const seq = this.sequence(p);
      if (!seq.length) { this.running = false; return; }
      const note = seq[this.nextIndex(seq.length, p.arpMode)];
      const dur = (ARP_RATES[p.arpRate][1] * 60) / this.target.bpm();
      const t = this.nextTime;
      let v: number | undefined;
      for (let k = 0; k < 4 && v == null; k++) v = this.vel.get(note - 12 * k);
      this.target.noteOn(note, v ?? 0.8, t);
      this.target.noteOff(note, t + dur * Math.min(0.95, p.arpGate));
      this.history.push({ t, note });
      if (this.history.length > 32) this.history.shift();
      this.nextTime += dur;
    }
  }
}
