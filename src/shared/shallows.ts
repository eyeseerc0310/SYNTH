// shallows.ts (shared) — what the front page needs to know about SHALLOWS
// without loading it: where it keeps its settings, its Reef scene (what a
// first visit starts with), and the look of the sea someone will land in,
// for the live preview on its card.

import { LAYERS, type Mix } from '../ocean/life';

/** Where SHALLOWS saves its settings. */
export const SETTINGS_KEY = 'ocean.settings.v2';

/** The Reef scene: the sea a first visit opens on. */
export const REEF = { intensity: 64, palette: 0, key: 2, pace: 55, mix: { waves: 55, music: 60, chimes: 60, fish: 100, turtle: 70, coral: 100, plants: 70, jelly: 45, whale: 25, rain: 0 } as Mix };

/**
 * The palette setting that follows the clock, like the front page's sky:
 * night until 4:30, dusk at dawn (6:00), day from 8:00 to 17:00, then dusk
 * again by 19:20 and night by 21:00, gliding between them. (It took the old
 * Cycle setting's place, so a save on Cycle comes back on Live.)
 */
export const LIVE = 3;
/** The hour on the visitor's clock (or ?hour=18.5 in the address, to look at another time). */
export function hourNow(): number {
  const h = parseFloat(new URLSearchParams(location.search).get('hour') ?? '');
  if (Number.isFinite(h)) return h;
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}
const LIVE_KEYS: [number, number][] = [[0, 2], [4.5, 2], [6, 1], [8, 0], [17, 0], [19.3, 1], [21, 2], [24, 2]];
/** Which two palettes (Day 0, Dusk 1, Night 2) an hour falls between, and how far (0–1, eased). */
export function liveAt(hour: number): { a: number; b: number; k: number } {
  hour = ((hour % 24) + 24) % 24;
  let i = 0;
  while (LIVE_KEYS[i + 1][0] <= hour && i < LIVE_KEYS.length - 2) i++;
  const [h0, a] = LIVE_KEYS[i], [h1, b] = LIVE_KEYS[i + 1];
  const x = Math.min(1, Math.max(0, (hour - h0) / (h1 - h0)));
  return { a, b, k: x * x * (3 - 2 * x) };
}
/** The nearest single palette now (where only one will do, like the front page's preview). */
export const livePalette = (): number => { const { a, b, k } = liveAt(hourNow()); return k < 0.5 ? a : b; };

/** The sea as it was last left (or the Reef the first time): everything 0–1, the palette an index. */
export interface SeaLook { intensity: number; palette: number; mix: Mix; waveSpeed: number; current: number }
export function lastSea(): SeaLook {
  const reef = (): SeaLook => ({ intensity: REEF.intensity / 100, palette: REEF.palette, mix: scale(REEF.mix, () => true), waveSpeed: 0.4, current: REEF.mix.music / 100 });
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    if (!s || typeof s !== 'object') return reef();
    const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) / 100 : d);
    const muted: string[] = Array.isArray(s.muted) ? s.muted : [];
    const heard = (L: string) => !muted.includes(L);
    const mix = Object.fromEntries(LAYERS.map(L => [L, heard(L) ? num(s.mix?.[L], REEF.mix[L] / 100) : 0])) as Mix;
    const p = typeof s.palette === 'number' ? Math.round(s.palette) : 0;
    return { intensity: num(s.intensity, 0.55), palette: p === LIVE ? livePalette() : Math.min(2, Math.max(0, p)), mix, waveSpeed: num(s.waveSpeed, 0.4), current: mix.music };
  } catch { return reef(); }
}
const scale = (m: Mix, keep: (L: string) => boolean) => Object.fromEntries(LAYERS.map(L => [L, keep(L) ? m[L] / 100 : 0])) as Mix;
