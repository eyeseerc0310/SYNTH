// last.ts — the forest as it was last left (or the first-visit look),
// for the front page's card. Small on purpose: the front page reads it
// without loading UNDERGROWTH itself.

import { LAYERS, type Mix } from './life';
import { LIVE, LIVE_KEYS } from './palettes';
import { blendAt, hourNow } from '../shared/clock';

export const FOREST_KEY = 'forest.settings.v1';

/** Everything 0–1; the palette an index (Live becomes the nearest one now). */
export interface ForestLook { intensity: number; palette: number; mix: Mix; bpm: number; bugs: number }

/** A first visit: the Deep House Glade preset (what the page starts in). */
export const FIRST: ForestLook = {
  intensity: 0.74, palette: 1, bpm: 122, bugs: 0.6,
  mix: { kick: 0.9, snare: 0.75, hats: 0.8, perc: 0.7, bass: 0.85, chords: 0.8, lead: 0.45, arp: 0.6, texture: 0.5, rain: 0, snails: 0 },
};

export function lastForest(): ForestLook {
  try {
    const s = JSON.parse(localStorage.getItem(FOREST_KEY) ?? 'null');
    if (!s || typeof s !== 'object') return FIRST;
    const num = (v: unknown, d: number, max = 100) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) / max : d);
    const muted: string[] = Array.isArray(s.muted) ? s.muted : [];
    const heard = (L: string) => (typeof s.solo === 'string' ? s.solo === L : !muted.includes(L));
    const mix = Object.fromEntries(LAYERS.map(L => [L, heard(L) ? num(s.mix?.[L], FIRST.mix[L]) : 0])) as Mix;
    let p = typeof s.palette === 'number' ? Math.round(s.palette) : 0;
    if (p === LIVE) { const { a, b, k } = blendAt(LIVE_KEYS, hourNow()); p = k < 0.5 ? a : b; }
    else if (p === 0) p = 1;   // (Morning is no longer offered: the page shows Day)
    return { intensity: num(s.intensity, FIRST.intensity), palette: Math.min(3, Math.max(0, p)), mix, bpm: typeof s.bpm === 'number' ? Math.min(140, Math.max(70, s.bpm)) : 82, bugs: num(s.bugs, 0.6) };
  } catch { return FIRST; }
}
