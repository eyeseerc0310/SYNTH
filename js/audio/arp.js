// arp.js — the arpeggiator.
//
// Hold a chord and the arp plays its notes one at a time, in time with the
// BPM. Notes are scheduled slightly ahead on the audio clock (see the engine's
// clock), so the timing stays steady.
//
// Modes: UP, DOWN, UP-DN (bounces, without repeating the end notes), RANDOM,
// PLAYED (the order you pressed the keys). OCTS repeats the pattern 1–4
// octaves up. GATE is how long each note sounds, as a share of a step.
// LATCH keeps the pattern going after you let go; the next chord replaces it.

import { ARP_RATES, beatsToSec } from '../params.js';

export class Arp {
  constructor(engine) {
    this.e = engine;
    this.held = [];      // notes physically held, in the order pressed
    this.latched = [];   // notes kept by LATCH
    this.vel = new Map();
    this.step = 0;
    this.dir = 1;
    this.nextTime = 0;
    this.running = false;
    this.history = [];   // [{ t, index, note }] — for the screen to light blocks in time
    this.beatTimes = []; // step times that fall on a beat
    engine.clockFns.add((now, ahead) => this.tick(now, ahead));
  }

  get p() { return this.e.p; }

  /** Notes the pattern is built from. */
  pool() { return this.p.arpLatch ? this.latched : this.held; }

  noteOn(note, vel) {
    if (this.p.arpLatch && this.held.length === 0) this.latched = []; // a new chord
    if (!this.held.includes(note)) this.held.push(note);
    if (this.p.arpLatch && !this.latched.includes(note)) this.latched.push(note);
    this.vel.set(note, vel);
    if (!this.running) this.startClock();
  }

  noteOff(note) {
    this.held = this.held.filter(n => n !== note);
    if (!this.pool().length) this.stop();
  }

  /** Latch turned off: drop notes that are no longer held. */
  latchChanged() {
    if (!this.p.arpLatch) {
      this.latched = [];
      if (!this.held.length) this.stop();
    } else {
      this.latched = [...this.held];
    }
  }

  clear() {
    this.held = [];
    this.latched = [];
    this.stop();
  }

  startClock() {
    this.running = true;
    this.step = 0;
    this.dir = 1;
    this.nextTime = this.e.now + 0.01;
  }

  stop() {
    this.running = false;
  }

  stepSec() { return beatsToSec(ARP_RATES[this.p.arpRate][1], this.p.bpm); }

  /** The full pattern: pool notes ordered by mode, across the octaves. */
  sequence() {
    const pool = this.pool();
    if (!pool.length) return [];
    const base = this.p.arpMode === 4 ? [...pool] : [...pool].sort((a, b) => a - b);
    const seq = [];
    for (let o = 0; o < this.p.arpOct; o++) for (const n of base) seq.push(n + o * 12);
    if (this.p.arpMode === 1) seq.reverse();
    return seq;
  }

  nextIndex(len) {
    const mode = this.p.arpMode;
    if (len <= 1) return 0;
    if (mode === 3) return Math.floor(Math.random() * len);
    if (mode === 2) {
      // bounce: 0 1 2 3 2 1 0 1 …
      let i = this.step;
      if (i >= len) i = len - 1;
      const next = i + this.dir;
      if (next >= len || next < 0) this.dir = -this.dir;
      this.step = Math.max(0, Math.min(len - 1, i + this.dir));
      return i;
    }
    const i = this.step % len;
    this.step = (this.step + 1) % len;
    return i;
  }

  tick(now, ahead) {
    if (!this.running || !this.p.arpOn) return;
    if (this.nextTime < now - 0.2) this.nextTime = now + 0.01; // fell behind (tab asleep)
    while (this.nextTime < now + ahead) {
      const seq = this.sequence();
      if (!seq.length) { this.stop(); return; }
      const i = this.nextIndex(seq.length);
      const note = seq[i];
      const dur = this.stepSec();
      const t = this.nextTime;
      // velocity of the key this step came from (octave copies share it)
      let vel;
      for (let k = 0; k < 4 && vel == null; k++) vel = this.vel.get(note - 12 * k);
      vel ??= 0.8;
      this.e.noteOn(note, vel, t);
      this.e.noteOff(note, t + dur * Math.min(0.97, this.p.arpGate));
      this.history.push({ t, index: i, note, len: seq.length });
      if (this.history.length > 64) this.history.shift();
      this.nextTime += dur;
    }
  }

  /** The step sounding now (for the screen), or null. */
  current(now) {
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i].t <= now) return this.history[i];
    }
    return null;
  }
}
