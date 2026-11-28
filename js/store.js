// store.js — the sound parameters plus undo/redo, and a tiny observable for
// panel state (mode, octave, hold…).

import { PARAMS, clampParam, defaults } from './params.js';

export class Store {
  constructor() {
    this.p = defaults();
    this.subs = new Set();
    this.undoStack = [];
    this.redoStack = [];
    this.lastEdit = 0;
  }

  on(fn) { this.subs.add(fn); return () => this.subs.delete(fn); }
  emit(id, v) { for (const fn of this.subs) fn(id, v); }
  get(id) { return this.p[id]; }

  /**
   * Set one parameter. Edits that come close together (a knob drag, a MIDI
   * sweep) share one undo step: a snapshot is taken only after a 0.6 s pause.
   */
  set(id, v, { history = true } = {}) {
    const d = PARAMS[id];
    if (!d) return;
    v = clampParam(d, v);
    if (this.p[id] === v) return;
    if (history && !d.ui) this.checkpoint();
    this.p[id] = v;
    this.emit(id, v);
  }

  /** Set many at once (preset load). Unlisted sound params go to defaults. */
  load(values, { history = true, fill = true } = {}) {
    if (history) this.checkpoint(true);
    const base = fill ? defaults() : { ...this.p };
    for (const id in PARAMS) {
      if (PARAMS[id].ui) continue;
      const v = id in values ? clampParam(PARAMS[id], values[id]) : base[id];
      if (this.p[id] !== v) { this.p[id] = v; this.emit(id, v); }
    }
  }

  /** Sound parameters only (what a preset stores). */
  snapshot() {
    const o = {};
    for (const id in PARAMS) if (!PARAMS[id].ui) o[id] = this.p[id];
    return o;
  }

  checkpoint(force = false) {
    const now = performance.now();
    if (force || now - this.lastEdit > 600) {
      this.undoStack.push(this.snapshot());
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack.length = 0;
    }
    this.lastEdit = force ? 0 : now;
  }

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.snapshot());
    this.load(this.undoStack.pop(), { history: false, fill: false });
    this.lastEdit = 0;
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.snapshot());
    this.load(this.redoStack.pop(), { history: false, fill: false });
    this.lastEdit = 0;
    return true;
  }
}

/** Minimal observable object for panel state. */
export function observable(state) {
  const subs = new Set();
  return {
    state,
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    set(k, v) {
      if (state[k] === v) return;
      state[k] = v;
      for (const fn of subs) fn(k, v);
    },
  };
}

/** localStorage that never throws (private mode, blocked storage). */
export const storage = {
  get(key, fallback) {
    try {
      const s = localStorage.getItem(key);
      return s == null ? fallback : JSON.parse(s);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
  },
};
