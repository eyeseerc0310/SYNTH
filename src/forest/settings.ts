// settings.ts (UNDERGROWTH) — its saved settings: what they are, the defaults,
// reading them back, and the presets' part in them. Kept apart from main.ts so
// the front page can play a little of its beat (taste.ts) without loading the
// whole place.

import type { BeatParams } from './audio';
import { LAYERS, type Layer, type Mix } from './life';
import { KEYS, MOODS } from './music';
import { STYLES, type BassSound, type Kit, type StyleId } from './patterns';
import type { ArpSound, LeadSound } from './voices';
import { LIVE, type Palette } from './palettes';
import { SHEETS, type Sheet } from '../shared/shell';
import { FOREST_KEY } from './last';

export interface Settings {
  intensity: number; volume: number;            // 0–100
  mix: Mix;                                     // each layer 0–100
  muted: Layer[];
  solo: Layer | null;
  style: StyleId; bpm: number; swing: number;   // bpm 70–140, swing 0–100
  kit: Kit; bassSound: BassSound; busy: number; auto: boolean;
  key: number; mood: number; lead: LeadSound; arp: ArpSound;
  reverb: number; delay: number; tone: number;  // 0–100
  palette: number;                              // index into PALETTES; LIVE follows the clock
  bugs: number;                                 // 0–100
  motion: number;                               // 0 as the device says, 1 gentle, 2 full
  sleep: number;
  sheet: Sheet; sideOpen: boolean; pinned: boolean;
  scene: string; sceneSig: string;
  version: number;
}
const DEFAULT_MIX: Mix = { kick: 80, snare: 70, hats: 70, perc: 65, bass: 80, chords: 80, lead: 55, arp: 60, texture: 75, rain: 0, snails: 0 };
const defaults = (): Settings => ({
  intensity: 58, volume: 75, mix: { ...DEFAULT_MIX }, muted: [], solo: null,
  style: 'lofi', bpm: STYLES.lofi.bpm, swing: STYLES.lofi.swing, kit: STYLES.lofi.kit, bassSound: STYLES.lofi.bass, busy: 45, auto: true,
  key: 0, mood: 1, lead: 'dragonfly', arp: 'pluck', reverb: 45, delay: 30, tone: 40,
  palette: 1, bugs: 60, motion: 0, sleep: 0,
  sheet: 'peek', sideOpen: window.innerWidth >= 1100, pinned: true,
  scene: '', sceneSig: '', version: 2,
});
export const STYLE_IDS = Object.keys(STYLES) as StyleId[];
// (kit, bass, lead, arp, chords, swing, busyness and tone aren't in the panel:
// the style and the presets set them)
const KITS: Kit[] = ['soft', 'punchy', 'dusty', 'electronic'];
const BASSES: BassSound[] = ['sub', 'pluck', 'acid'];
const LEADS: LeadSound[] = ['dragonfly', 'flute', 'square', 'bell'];
const ARPS: ArpSound[] = ['pluck', 'bell', 'glass'];
export const SLEEPS = [0, 15, 30, 60, 90];

export function load(): Settings {
  const DEFAULTS = defaults();
  const s: Settings = { ...DEFAULTS, mix: { ...DEFAULT_MIX } };
  try {
    const saved = JSON.parse(localStorage.getItem(FOREST_KEY) ?? 'null');
    if (!saved) return s;
    const num = (v: unknown, d: number, max = 100, min = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d);
    const one = <T>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
    for (const k of ['intensity', 'volume', 'swing', 'busy', 'reverb', 'delay', 'tone', 'bugs'] as const) s[k] = num(saved[k], DEFAULTS[k]);
    for (const L of LAYERS) s.mix[L] = num(saved.mix?.[L], DEFAULT_MIX[L]);
    s.muted = Array.isArray(saved.muted) ? LAYERS.filter(L => saved.muted.includes(L)) : [];
    s.solo = one(saved.solo, LAYERS, null as Layer | null);
    s.style = one(saved.style, STYLE_IDS, DEFAULTS.style);
    s.bpm = num(saved.bpm, STYLES[s.style].bpm, 140, 70);
    s.kit = one(saved.kit, KITS, STYLES[s.style].kit);
    s.bassSound = one(saved.bassSound, BASSES, STYLES[s.style].bass);
    s.key = num(saved.key, 0, KEYS.length - 1);
    s.mood = num(saved.mood, 1, MOODS.length - 1);
    s.lead = saved.version >= 2 ? one(saved.lead, LEADS, 'dragonfly') : 'dragonfly';   // (before version 2, every lead becomes the dragonfly's own sound)
    s.arp = one(saved.arp, ARPS, 'pluck');
    s.palette = num(saved.palette, DEFAULTS.palette, LIVE);
    if (s.palette === 0) s.palette = 1;   // (Morning is no longer offered: Day)
    if (SHEETS.includes(saved.sheet)) s.sheet = saved.sheet;
    if (typeof saved.sideOpen === 'boolean') s.sideOpen = saved.sideOpen;
    if (typeof saved.pinned === 'boolean') s.pinned = saved.pinned;
    if (typeof saved.scene === 'string' && typeof saved.sceneSig === 'string') { s.scene = saved.scene.slice(0, 24); s.sceneSig = saved.sceneSig; }
  } catch { /* private mode, or nothing saved yet */ }
  return s;
}

// presets: one tap sets everything
export interface Preset {
  title: string; style: StyleId; intensity: number; palette: number; key: number; mood: number;
  lead: LeadSound; arp: ArpSound; reverb: number; delay: number; tone: number; busy: number; mix: Mix;
  bpm?: number; swing?: number; kit?: Kit; bassSound?: BassSound;
}
export const M = (kick: number, snare: number, hats: number, perc: number, bass: number, chords: number, lead: number, arp: number, texture: number, rain = 0, snails = 0): Mix => ({ kick, snare, hats, perc, bass, chords, lead, arp, texture, rain, snails });
/** What a first visit opens on. */
export const GLADE: Preset = { title: 'Deep House Glade', style: 'house', intensity: 74, palette: 1, key: 1, mood: 0, lead: 'dragonfly', arp: 'pluck', reverb: 40, delay: 35, tone: 58, busy: 55, mix: M(90, 75, 80, 70, 85, 80, 45, 60, 50) };
/** A preset into the settings (it's the whole scene: everything in it is heard). */
export function setPreset(s: Settings, v: Preset): void {
  const st = STYLES[v.style];
  Object.assign(s, {
    style: v.style, intensity: v.intensity, key: v.key, mood: v.mood, lead: v.lead, arp: v.arp,
    reverb: v.reverb, delay: v.delay, tone: v.tone, busy: v.busy, mix: { ...v.mix },
    bpm: v.bpm ?? st.bpm, swing: v.swing ?? st.swing, kit: v.kit ?? st.kit, bassSound: v.bassSound ?? st.bass,
    palette: s.palette === LIVE ? LIVE : v.palette,
  });
  s.muted = []; s.solo = null;
}
/** What each layer is really set to, after mute and solo (0–1). */
export const mixOf = (s: Settings): Mix => Object.fromEntries(LAYERS.map(L => [L, (s.solo ? s.solo === L : !s.muted.includes(L)) ? s.mix[L] / 100 : 0])) as Mix;
export const nightOf = (p: Palette) => (p.bio > 0.6 ? 1 : 0);
export const paramsOf = (s: Settings, mix: Mix, night: number): BeatParams => ({
  intensity: s.intensity / 100, volume: s.volume / 100, mix,
  style: s.style, bpm: s.bpm, swing: s.swing / 100, kit: s.kit, bassSound: s.bassSound, busy: s.busy / 100, auto: s.auto,
  key: s.key, mood: s.mood, lead: s.lead, arp: s.arp, reverb: s.reverb / 100, delay: s.delay / 100, tone: s.tone / 100,
  night,
});
