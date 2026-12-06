// last.ts — the forest as it was last left (or Lo-fi Moss the first time),
// for the front page's card. Small on purpose: the front page reads it
// without loading UNDERGROWTH itself.

import { LAYERS, type Mix } from './life';
import { LIVE, LIVE_KEYS } from './palettes';
import { blendAt, hourNow } from '../shared/clock';

export const FOREST_KEY = 'forest.settings.v1';

/** Everything 0–1; the palette an index (Live becomes the nearest one now). */
export interface ForestLook { intensity: number; palette: number; mix: Mix; bpm: number; bugs: number }

export const MOSS: ForestLook = {
  intensity: 0.58, palette: 0, bpm: 82, bugs: 0.6,
  mix: { kick: 0.8, snare: 0.75, hats: 0.7, perc: 0.6, bass: 0.8, chords: 0.85, lead: 0.55, arp: 0.55, texture: 0.8 },
};

export function lastForest(): ForestLook {
  try {
    const s = JSON.parse(localStorage.getItem(FOREST_KEY) ?? 'null');
    if (!s || typeof s !== 'object') return MOSS;
    const num = (v: unknown, d: number, max = 100) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) / max : d);
    const muted: string[] = Array.isArray(s.muted) ? s.muted : [];
    const heard = (L: string) => (typeof s.solo === 'string' ? s.solo === L : !muted.includes(L));
    const mix = Object.fromEntries(LAYERS.map(L => [L, heard(L) ? num(s.mix?.[L], MOSS.mix[L]) : 0])) as Mix;
    let p = typeof s.palette === 'number' ? Math.round(s.palette) : 0;
    if (p === LIVE) { const { a, b, k } = blendAt(LIVE_KEYS, hourNow()); p = k < 0.5 ? a : b; }
    return { intensity: num(s.intensity, MOSS.intensity), palette: Math.min(3, Math.max(0, p)), mix, bpm: typeof s.bpm === 'number' ? Math.min(140, Math.max(70, s.bpm)) : 82, bugs: num(s.bugs, 0.6) };
  } catch { return MOSS; }
}
