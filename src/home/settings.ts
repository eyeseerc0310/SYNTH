// settings.ts (HOMEBASE) — its saved settings and the project, read back.
// Kept apart from main.ts so the front page can play a little of its beat
// (taste.ts) without loading the whole place.

import { GEN_STYLES, checkProject, newProject, type GenStyle, type Project } from './model';
import { LIVE } from './palettes';
import { HOME_KEY } from './last';
import { SHEETS, type Sheet } from '../shared/shell';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface Settings { volume: number; muted: boolean; light: number; lampOn: boolean; metronome: boolean; style: GenStyle; wild: number; sleep: number; sheet: Sheet; sideOpen: boolean; pinned: boolean; seen: boolean }
const DEFAULTS: Settings = { volume: 75, muted: false, light: LIVE, lampOn: true, metronome: false, style: 'lofi', wild: 35, sleep: 0, sheet: 'peek', sideOpen: false, pinned: false, seen: false };
/** The settings and the project, as they were left (a new project the first time). */
export function load(): { s: Settings; p: Project } {
  const s: Settings = { ...DEFAULTS };
  let p: Project = newProject();
  try {
    const saved = JSON.parse(localStorage.getItem(HOME_KEY) ?? 'null');
    if (saved) {
      p = checkProject(saved.project);
      const o = saved as Partial<Settings>;
      const n = (v: unknown, d: number, hi = 100) => (typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 0, hi) : d);
      s.volume = n(o.volume, s.volume); s.wild = n(o.wild, s.wild);
      s.light = n(o.light, s.light, LIVE);
      s.lampOn = o.lampOn !== false; s.metronome = o.metronome === true; s.muted = o.muted === true; s.seen = o.seen === true;
      s.style = GEN_STYLES.some(g => g.id === o.style) ? o.style! : s.style;
      if (SHEETS.includes(o.sheet as Sheet)) s.sheet = o.sheet as Sheet;
      if (typeof o.sideOpen === 'boolean') s.sideOpen = o.sideOpen;
      if (typeof o.pinned === 'boolean') s.pinned = o.pinned;
    }
  } catch { /* nothing saved yet */ }
  return { s, p };
}
