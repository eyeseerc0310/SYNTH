// store.ts — one sound's parameters, with undo / redo.
//
// Edits that come close together (a slider drag) share one undo step: a
// snapshot is taken only after a short pause.

import { PARAM_IDS, clampParam, defaults, type ParamId, type Params } from './params';

export type StoreListener = (id: ParamId | '*') => void;

export class SoundStore {
  p: Params = defaults();
  private subs = new Set<StoreListener>();
  private undoStack: Params[] = [];
  private redoStack: Params[] = [];
  private lastEdit = 0;

  on(fn: StoreListener): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private emit(id: ParamId | '*'): void { for (const fn of this.subs) fn(id); }

  set(id: ParamId, v: number, history = true): void {
    v = clampParam(id, v);
    if (this.p[id] === v) return;
    if (history) this.checkpoint();
    this.p[id] = v;
    this.emit(id);
  }

  /** Load a sound: listed values, everything else back to its default. */
  load(values: Partial<Params>, history = true): void {
    if (history) this.checkpoint(true);
    const next = defaults();
    for (const id of PARAM_IDS) if (values[id] != null) next[id] = clampParam(id, values[id]!);
    this.replace(next);
  }

  snapshot(): Params { return { ...this.p }; }

  private replace(next: Params): void {
    for (const id of PARAM_IDS) {
      if (this.p[id] !== next[id]) { this.p[id] = next[id]; this.emit(id); }
    }
    this.emit('*');
  }

  private checkpoint(force = false): void {
    const now = performance.now();
    if (force || now - this.lastEdit > 600) {
      this.undoStack.push(this.snapshot());
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack.length = 0;
    }
    this.lastEdit = force ? 0 : now;
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(this.snapshot());
    this.replace(prev);
    this.lastEdit = 0;
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.snapshot());
    this.replace(next);
    this.lastEdit = 0;
    return true;
  }
}
