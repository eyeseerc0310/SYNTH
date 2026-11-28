// kit-store.ts — a drum track's kit plus your changes to each pad, with undo.
//
// Each pad has three settings on the SOUND page:
//   pitch   −12 … +12 semitones          (0 = as the kit made it)
//   length  0 … 1, 0.5 = as made; each end is 4× shorter / longer
//   volume  0 … 1, 0.8 = as made

import { PAD_COUNT, kitByName } from './kits';

export interface PadTweak { pitch: number; length: number; volume: number }
export interface KitState { kit: string; tweaks: PadTweak[] }
export type TweakKey = keyof PadTweak;
/** 'kit' = everything may have changed; a number = that pad changed. */
export type KitListener = (what: 'kit' | number) => void;

export const TWEAK_DEFAULT: Readonly<PadTweak> = { pitch: 0, length: 0.5, volume: 0.8 };
const RANGE: Record<TweakKey, [number, number]> = { pitch: [-12, 12], length: [0, 1], volume: [0, 1] };

export const pitchMult = (t: PadTweak): number => Math.pow(2, t.pitch / 12);
export const lengthMult = (t: PadTweak): number => Math.pow(2, (t.length - 0.5) * 4);
export const volumeGain = (t: PadTweak): number => Math.pow(t.volume / 0.8, 2);

const freshTweaks = (): PadTweak[] => Array.from({ length: PAD_COUNT }, () => ({ ...TWEAK_DEFAULT }));

function clean(tweaks: Partial<PadTweak>[] | undefined): PadTweak[] {
  const out = freshTweaks();
  tweaks?.slice(0, PAD_COUNT).forEach((t, i) => {
    for (const k of Object.keys(RANGE) as TweakKey[]) {
      const v = Number(t?.[k]);
      if (Number.isFinite(v)) out[i][k] = Math.min(RANGE[k][1], Math.max(RANGE[k][0], v));
    }
  });
  return out;
}

export class KitStore {
  s: KitState = { kit: 'Init', tweaks: freshTweaks() };
  private subs = new Set<KitListener>();
  private undoStack: KitState[] = [];
  private redoStack: KitState[] = [];
  private lastEdit = 0;

  constructor(kit = '808') { this.s.kit = kitByName(kit).name; }

  get kit() { return kitByName(this.s.kit); }

  on(fn: KitListener): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private emit(what: 'kit' | number): void { for (const fn of this.subs) fn(what); }

  set(pad: number, key: TweakKey, v: number, history = true): void {
    const [lo, hi] = RANGE[key];
    v = Math.min(hi, Math.max(lo, v));
    if (key === 'pitch') v = Math.round(v);
    const t = this.s.tweaks[pad];
    if (!t || t[key] === v) return;
    if (history) this.checkpoint();
    t[key] = v;
    this.emit(pad);
  }

  /** Load a kit, with saved pad changes or fresh ones. */
  load(kit: string, tweaks?: Partial<PadTweak>[], history = true): void {
    if (history) this.checkpoint(true);
    this.s = { kit: kitByName(kit).name, tweaks: clean(tweaks) };
    this.emit('kit');
  }

  snapshot(): KitState { return { kit: this.s.kit, tweaks: this.s.tweaks.map(t => ({ ...t })) }; }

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
    this.s = prev;
    this.lastEdit = 0;
    this.emit('kit');
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.snapshot());
    this.s = next;
    this.lastEdit = 0;
    this.emit('kit');
    return true;
  }
}
