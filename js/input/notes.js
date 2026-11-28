// notes.js — one place every note goes through, whatever played it.
//
// Mouse/touch, the computer keyboard and MIDI all call on()/off() with a
// "source key" (e.g. 'kbd:KeyZ', 'ptr:3', 'midi:<id>:60'). A note sounds while
// at least one source holds it, so two sources pressing the same note can't
// leave it stuck. HOLD keeps released notes ringing until HOLD is turned off.
// When the arpeggiator is on, notes feed the arp instead of the engine.

export class NoteRouter extends EventTarget {
  constructor(engine, arp, store) {
    super();
    this.engine = engine;
    this.arp = arp;
    this.store = store;
    this.pressed = new Map();   // note → Set of source keys
    this.sustained = new Set(); // released while HOLD is on
    this.hold = false;
  }

  get arpOn() { return this.store.p.arpOn === 1; }

  on(note, vel, src) {
    if (note < 0 || note > 127) return;
    if (!this.engine.ready) { this.emit('blocked'); return; }
    const s = this.pressed.get(note);
    if (s) { s.add(src); return; }
    this.pressed.set(note, new Set([src]));
    if (this.sustained.has(note)) {
      this.sustained.delete(note);
      this.stop(note);
    }
    this.start(note, vel);
    this.emit('noteon', { note, vel });
    this.emit('change');
  }

  off(note, src) {
    const s = this.pressed.get(note);
    if (!s || !s.delete(src)) return;
    if (s.size) return;
    this.pressed.delete(note);
    if (this.hold) this.sustained.add(note);
    else this.stop(note);
    this.emit('change');
  }

  start(note, vel) {
    if (this.arpOn) this.arp.noteOn(note, vel);
    else this.engine.noteOn(note, vel);
  }

  stop(note) {
    if (this.arpOn) this.arp.noteOff(note);
    else this.engine.noteOff(note);
  }

  setHold(on) {
    this.hold = on;
    if (!on) {
      for (const n of this.sustained) this.stop(n);
      this.sustained.clear();
    }
    this.emit('change');
  }

  /** Release every note a source family holds (e.g. 'kbd:' on window blur). */
  releaseSource(prefix) {
    for (const [note, set] of [...this.pressed]) {
      for (const src of [...set]) if (src.startsWith(prefix)) this.off(note, src);
    }
  }

  /** Arp switched on/off while notes are held: hand them over. */
  arpToggled() {
    const notes = [...this.pressed.keys(), ...this.sustained];
    if (this.arpOn) {
      this.engine.allNotesOff();
      for (const n of notes) this.arp.noteOn(n, 0.8);
    } else {
      this.arp.clear();
      this.engine.allNotesOff();
      for (const n of notes) this.engine.noteOn(n, 0.8);
    }
  }

  /** Release every held note normally (e.g. before switching tracks). */
  releaseAll() {
    for (const n of [...this.pressed.keys(), ...this.sustained]) this.stop(n);
    this.pressed.clear();
    this.sustained.clear();
    this.arp.clear();
    this.emit('change');
  }

  /** Everything off, now. */
  panic() {
    this.pressed.clear();
    this.sustained.clear();
    this.arp.clear();
    this.engine.panic();
    this.emit('change');
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}
