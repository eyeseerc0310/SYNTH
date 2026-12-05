// shallows.ts (shared) — what the front page needs to know about SHALLOWS
// without loading it: where it keeps its settings, its Reef scene (what a
// first visit starts with), and the look of the sea someone will land in,
// for the live preview on its card.

import { LAYERS, type Mix } from '../ocean/life';

/** Where SHALLOWS saves its settings. */
export const SETTINGS_KEY = 'ocean.settings.v2';

/** The Reef scene: the sea a first visit opens on. */
export const REEF = { intensity: 64, palette: 0, key: 2, pace: 55, mix: { waves: 55, music: 60, melody: 50, chimes: 60, fish: 100, coral: 100, plants: 70, jelly: 45, whale: 25, rain: 0 } as Mix };

/** The palette setting that cycles through Day, Dusk and Night; and which it shows now. */
export const CYCLE = 3;
export const cyclePalette = (): number => [0, 1, 2, 1][Math.floor(Date.now() / 180_000) % 4];

/** The sea as it was last left (or the Reef the first time): everything 0–1, the palette an index. */
export interface SeaLook { intensity: number; palette: number; mix: Mix; waveSpeed: number; current: number }
export function lastSea(): SeaLook {
  const reef = (): SeaLook => ({ intensity: REEF.intensity / 100, palette: REEF.palette, mix: scale(REEF.mix, () => true), waveSpeed: 0.4, current: 0.5 });
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    if (!s || typeof s !== 'object') return reef();
    const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) / 100 : d);
    const muted: string[] = Array.isArray(s.muted) ? s.muted : [], solo: string[] = Array.isArray(s.solo) ? s.solo : [];
    const heard = (L: string) => !muted.includes(L) && (!solo.length || solo.includes(L));
    const mix = Object.fromEntries(LAYERS.map(L => [L, heard(L) ? num(s.mix?.[L], REEF.mix[L] / 100) : 0])) as Mix;
    const p = typeof s.palette === 'number' ? Math.round(s.palette) : 0;
    return { intensity: num(s.intensity, 0.55), palette: p === CYCLE ? cyclePalette() : Math.min(2, Math.max(0, p)), mix, waveSpeed: num(s.waveSpeed, 0.4), current: num(s.current, 0.5) };
  } catch { return reef(); }
}
const scale = (m: Mix, keep: (L: string) => boolean) => Object.fromEntries(LAYERS.map(L => [L, keep(L) ? m[L] / 100 : 0])) as Mix;
