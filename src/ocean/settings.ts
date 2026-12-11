// settings.ts (SHALLOWS) — its saved settings: what they are, the defaults, and
// reading them back. Kept apart from main.ts so the front page can play a
// little of SHALLOWS' sound (taste.ts) without loading the whole place.

import type { OceanParams } from './audio';
import { LAYERS, type Layer, type Mix } from './life';
import { KEYS } from './music';
import { SHEETS, type Sheet } from '../shared/shell';
import { LIVE, SETTINGS_KEY } from '../shared/shallows';

export interface Settings {
  intensity: number; volume: number;   // 0–100
  mix: Mix;                            // each layer 0–100
  muted: Layer[];                      // layers you've silenced (their sliders keep their place)
  key: number;                         // index into KEYS
  pace: number; noiseTone: number; reverb: number; echo: number; // 0–100
  palette: number;                     // index into PALETTES; 3 = Live (follows the clock)
  waveSpeed: number;                   // 0–100
  sleep: number;                       // minutes, 0 = off
  sheet: Sheet;                        // phone: how far the sheet is pulled up
  sideOpen: boolean;                   // wider screens: the side panel is out
  pinned: boolean;                     // … and stays out (or hides itself when you leave it)
  scene: string;                       // the preset last picked ('' = none)
  sceneSig: string;                    // … and what it set, to tell when you've changed it since
  version: number;                     // of the saved layout, for moving old saves forward
}
const DEFAULT_MIX: Mix = { waves: 70, music: 70, chimes: 55, fish: 65, turtle: 50, coral: 60, plants: 70, jelly: 50, whale: 40, rain: 50, octopus: 0, bubbles: 0, eel: 0, ray: 0 };
const defaults = (): Settings => ({
  intensity: 55, volume: 80, mix: { ...DEFAULT_MIX }, muted: [],
  key: 0, pace: 50, noiseTone: 40, reverb: 60, echo: 35,
  palette: 0, waveSpeed: 40,
  sleep: 0, sheet: 'peek', sideOpen: window.innerWidth >= 1100, pinned: true,
  scene: '', sceneSig: '', version: 3,
});
export const SLEEPS = [0, 15, 30, 60, 90];
export const KEY = SETTINGS_KEY;

export function load(): Settings {
  const DEFAULTS = defaults();
  const s: Settings = { ...DEFAULTS, mix: { ...DEFAULT_MIX } };
  try {
    // the first version's settings carry over where they still mean the same thing
    const old = JSON.parse(localStorage.getItem('ocean.settings') ?? '{}');
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? { intensity: old.intensity, noiseTone: old.noiseTone, reverb: old.reverb, waveSpeed: old.waveSpeed, palette: old.palette, panelOpen: old.panelOpen };
    const num = (v: unknown, d: number, max = 100) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : d);
    for (const k of ['intensity', 'volume', 'pace', 'noiseTone', 'reverb', 'echo', 'waveSpeed'] as const) s[k] = num(saved[k], DEFAULTS[k]);
    for (const L of LAYERS) s.mix[L] = num(saved.mix?.[L], DEFAULT_MIX[L]);
    const layers = (v: unknown) => (Array.isArray(v) ? LAYERS.filter(L => v.includes(L)) : []);
    s.muted = layers(saved.muted);
    s.key = num(saved.key, 0, KEYS.length - 1);
    s.palette = num(saved.palette, 0, LIVE);
    // (the sleep timer is for one sitting: it never comes back on by itself next time)
    // the panel used to be one box, open or folded (saves before version 3):
    // open becomes a half-pulled sheet on a phone and an open side panel
    if (SHEETS.includes(saved.sheet)) s.sheet = saved.sheet;
    else if (typeof saved.panelOpen === 'boolean') s.sheet = saved.panelOpen ? 'half' : 'peek';
    if (typeof saved.sideOpen === 'boolean') s.sideOpen = saved.sideOpen;
    else if (typeof saved.panelOpen === 'boolean') s.sideOpen = saved.panelOpen;
    if (typeof saved.pinned === 'boolean') s.pinned = saved.pinned;
    if (typeof saved.scene === 'string' && typeof saved.sceneSig === 'string') { s.scene = saved.scene.slice(0, 24); s.sceneSig = saved.sceneSig; }
  } catch { /* private mode, or nothing saved yet */ }
  return s;
}
/** What each layer is really set to, after mute (0–1). */
export const mixOf = (s: Settings): Mix => Object.fromEntries(LAYERS.map(L => [L, s.muted.includes(L) ? 0 : s.mix[L] / 100])) as Mix;
export const paramsOf = (s: Settings): OceanParams => ({
  intensity: s.intensity / 100, volume: s.volume / 100, mix: mixOf(s),
  noiseTone: s.noiseTone / 100, reverb: s.reverb / 100, echo: s.echo / 100,
  waveSpeed: s.waveSpeed / 100, key: s.key, pace: s.pace / 100,
});
