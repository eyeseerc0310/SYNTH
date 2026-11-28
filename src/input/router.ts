// router.ts — every note goes through here, whatever played it.
//
// The keybed, the GROOVE keys, the computer keyboard and MIDI all call
// on()/off() with a "source" (e.g. 'key:3' for finger 3, 'kbd:KeyA',
// 'midi:<port>:60'). A note sounds while at least one source holds it, so
// two sources on the same note can't leave it stuck, and a whole source
// family can be let go at once (window blur, unplugged keyboard).
// SUSTAIN (the MIDI pedal) keeps released notes ringing until it's lifted.
// With the arp on, notes feed the arpeggiator instead of the synth.
// The target is whatever the selected track plays (a synth or a drum kit).

import type { Arp } from '../audio/arp';
import type { NoteSink } from '../ui/keybed';

export interface Target {
  ready: boolean;
  arpOn(): boolean;
  arp(): Arp;
  noteOn(note: number, vel: number): void;
  noteOff(note: number): void;
}

export class NoteRouter implements NoteSink {
  readonly pressed = new Map<number, Set<string>>();
  readonly sustained = new Set<number>();
  private sustain = false;
  onBlocked: (() => void) | null = null;
  onNote: ((note: number, vel: number) => void) | null = null;

  constructor(private target: Target) {}

  private get arp(): Arp { return this.target.arp(); }

  on(note: number, vel: number, src: string): void {
    if (note < 0 || note > 127) return;
    if (!this.target.ready) { this.onBlocked?.(); return; }
    const s = this.pressed.get(note);
    if (s) { s.add(src); return; }
    this.pressed.set(note, new Set([src]));
    if (this.sustained.delete(note)) this.stop(note); // re-striking a pedalled note
    this.start(note, vel);
    this.onNote?.(note, vel);
  }

  off(note: number, src: string): void {
    const s = this.pressed.get(note);
    if (!s || !s.delete(src) || s.size) return;
    this.pressed.delete(note);
    if (this.sustain) this.sustained.add(note);
    else this.stop(note);
  }

  private start(note: number, vel: number): void {
    if (this.target.arpOn()) this.arp.noteOn(note, vel);
    else this.target.noteOn(note, vel);
  }

  private stop(note: number): void {
    if (this.target.arpOn()) this.arp.noteOff(note);
    else this.target.noteOff(note);
  }

  setSustain(on: boolean): void {
    this.sustain = on;
    if (!on) {
      for (const n of this.sustained) this.stop(n);
      this.sustained.clear();
    }
  }

  /** Let go of every note held by a source family (e.g. 'kbd:'). */
  releaseSource(prefix: string): void {
    for (const [note, set] of [...this.pressed]) {
      for (const src of [...set]) if (src.startsWith(prefix)) this.off(note, src);
    }
  }

  /** The arp was switched while notes are held: hand them over. */
  arpToggled(): void {
    const notes = [...this.pressed.keys(), ...this.sustained];
    if (this.target.arpOn()) {
      for (const n of notes) { this.target.noteOff(n); this.arp.noteOn(n, 0.8); }
    } else {
      this.arp.clear();
      for (const n of notes) this.target.noteOn(n, 0.8);
    }
  }

  /** Release everything normally. */
  releaseAll(): void {
    for (const n of [...this.pressed.keys(), ...this.sustained]) this.stop(n);
    this.pressed.clear();
    this.sustained.clear();
    this.arp.clear();
  }

  held(): Set<number> { return new Set([...this.pressed.keys(), ...this.sustained]); }
}
