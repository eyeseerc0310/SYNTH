// presets.js — built-in sounds plus your own (saved in localStorage).
//
// A preset lists only the parameters that differ from the defaults
// (params.js); everything else falls back to the default, so old presets keep
// working when new parameters are added.

import { PARAMS, fromNorm, isDiscrete, clampParam } from './params.js';
import { storage } from './store.js';
import { KITS, KIT_IDS } from './audio/drums.js';

export const CATEGORIES = ['ALL', 'PAD', 'BASS', 'LEAD', 'KEYS', 'ARP', 'FX', 'KITS', 'USER'];

export const BUILTIN = [
  { name: 'Init', category: 'KEYS', params: {} },
  {
    name: 'Cosmic Pad', category: 'PAD', params: {
      detune: 18, cutoff: 1800, resonance: 0.2, filterEnv: 0.25,
      ampA: 1.2, ampD: 1, ampS: 0.8, ampR: 2.5, filtA: 1.5, filtD: 2, filtS: 0.5, filtR: 2,
      chorus: 0.6, reverb: 0.55, reverbSize: 0.8, lfo2Depth: 0.22, lfo2Rate: 0.15, lfo2Target: 1,
      drift: 0.35, delayFb: 0.3, delayMix: 0.25,
    },
  },
  {
    name: 'Funk Bass', category: 'BASS', params: {
      osc1Shape: 3, pulseWidth: 0.35, osc1Oct: -1, osc2Oct: -1, oscMix: 0.4, sub: 0.5,
      cutoff: 380, resonance: 0.55, filterEnv: 0.65, filtA: 0.001, filtD: 0.22, filtS: 0.05, filtR: 0.1,
      ampA: 0.002, ampD: 0.3, ampS: 0.7, ampR: 0.08, voiceMode: 1, glide: 0.03, drive: 0.35,
      tape: 0.3, reverb: 0.03, keyTrack: 0.3,
    },
  },
  {
    name: 'Space Lead', category: 'LEAD', params: {
      osc2Shape: 3, osc2Oct: 1, detune: 9, oscMix: 0.35, cutoff: 2600, resonance: 0.35,
      filterEnv: 0.3, ampA: 0.01, ampS: 0.9, ampR: 0.35, voiceMode: 2, glide: 0.12,
      lfo1Depth: 0.12, lfo1Rate: 5.5, delayFb: 0.45, delayMix: 0.35, delayDiv: 7, reverb: 0.3,
    },
  },
  {
    name: 'Disco Strings', category: 'PAD', params: {
      detune: 14, cutoff: 4200, resonance: 0.1, filterEnv: 0.1,
      ampA: 0.25, ampD: 0.5, ampS: 0.85, ampR: 0.9, chorus: 0.85, chorusRate: 0.6,
      reverb: 0.35, tape: 0.2, keyTrack: 0.7,
    },
  },
  {
    name: 'Moon Drone', category: 'FX', params: {
      osc1Oct: -1, osc2Shape: 1, osc2Semi: 7, detune: 25, sub: 0.4, noise: 0.08,
      cutoff: 700, resonance: 0.6, filterEnv: 0, lfo1Target: 1, lfo1Rate: 0.07, lfo1Depth: 0.45,
      lfo2Target: 3, lfo2Shape: 0, lfo2Rate: 0.2, lfo2Depth: 0.5,
      ampA: 3, ampS: 1, ampR: 5, reverb: 0.75, reverbSize: 0.95, delayFb: 0.55, delayMix: 0.3,
      delaySync: 0, delayTime: 0.62, drift: 0.6,
    },
  },
  {
    name: 'Sunset Arp', category: 'ARP', params: {
      osc1Shape: 3, pulseWidth: 0.3, osc2Oct: 1, oscMix: 0.3, cutoff: 1500, resonance: 0.45,
      filterEnv: 0.5, filtD: 0.25, filtS: 0.1, ampA: 0.002, ampD: 0.35, ampS: 0.3, ampR: 0.3,
      arpOn: 1, arpMode: 2, arpRate: 3, arpOct: 2, arpGate: 0.45, bpm: 104,
      delayFb: 0.4, delayMix: 0.3, delayDiv: 7, reverb: 0.35, lfo2Target: 1, lfo2Rate: 0.1, lfo2Depth: 0.2,
    },
  },
  {
    name: 'Electric Keys', category: 'KEYS', params: {
      osc1Shape: 0, osc2Shape: 1, osc2Oct: 1, oscMix: 0.3, cutoff: 3200, resonance: 0.05,
      filterEnv: 0.25, ampA: 0.002, ampD: 1.4, ampS: 0.25, ampR: 0.45, tape: 0.35, chorus: 0.4,
      lfo1Target: 2, lfo1Rate: 4.5, lfo1Depth: 0.25, reverb: 0.2, velAmp: 0.8,
    },
  },
  {
    name: 'Analog Bells', category: 'KEYS', params: {
      osc1Shape: 0, osc2Shape: 0, osc2Oct: 1, osc2Semi: 7, oscMix: 0.45, detune: 3,
      cutoff: 9000, resonance: 0, filterEnv: 0, ampA: 0.001, ampD: 2.5, ampS: 0, ampR: 2.5,
      reverb: 0.45, delayFb: 0.35, delayMix: 0.25, chorus: 0.2, tape: 0.05,
    },
  },
  {
    name: 'Chip Lead', category: 'LEAD', params: {
      osc1Shape: 3, osc2Shape: 3, pulseWidth: 0.25, osc2Oct: 1, oscMix: 0.2, detune: 0,
      cutoff: 12000, resonance: 0, filterEnv: 0, ampA: 0.001, ampD: 0.1, ampS: 0.8, ampR: 0.08,
      voiceMode: 1, glide: 0.04, lfo1Depth: 0.08, lfo1Rate: 7, tape: 0,
      delayFb: 0.25, delayMix: 0.2, delayDiv: 5, drift: 0, reverb: 0.1,
    },
  },
  {
    name: 'Sub Bass', category: 'BASS', params: {
      osc1Shape: 0, osc2Shape: 1, osc1Oct: -1, osc2Oct: -1, oscMix: 0.3, sub: 0.6,
      cutoff: 900, resonance: 0.1, filterEnv: 0.1, ampA: 0.003, ampD: 0.4, ampS: 0.9, ampR: 0.12,
      voiceMode: 1, tape: 0.35, drive: 0.2, reverb: 0, drift: 0.05,
    },
  },
  {
    name: 'Wobble', category: 'BASS', params: {
      osc1Oct: -1, osc2Shape: 3, osc2Oct: -1, pulseWidth: 0.4, detune: 12, sub: 0.5,
      cutoff: 300, resonance: 0.6, filterEnv: 0.1, lfo1Target: 1, lfo1Depth: 0.55,
      lfo1Sync: 1, lfo1Div: 5, ampS: 1, ampR: 0.15, voiceMode: 1, drive: 0.5, tape: 0.45, bpm: 140,
      reverb: 0.05,
    },
  },
  {
    name: 'Sci-Fi FX', category: 'FX', params: {
      osc1Shape: 3, osc2Semi: 5, detune: 40, noise: 0.15, cutoff: 1200, resonance: 0.8,
      lfo1Shape: 4, lfo1Rate: 9, lfo1Depth: 0.45, lfo2Shape: 2, lfo2Rate: 0.7, lfo2Depth: 0.5,
      ampA: 0.05, ampS: 1, ampR: 1.5, delayFb: 0.7, delayMix: 0.4, reverb: 0.5,
    },
  },
  {
    name: 'Brass Stab', category: 'LEAD', params: {
      detune: 10, cutoff: 700, resonance: 0.2, filterEnv: 0.7,
      filtA: 0.04, filtD: 0.35, filtS: 0.45, filtR: 0.2, ampA: 0.02, ampD: 0.3, ampS: 0.8, ampR: 0.2,
      tape: 0.3, reverb: 0.25, chorus: 0.2, velFilter: 0.6,
    },
  },
  {
    name: 'Glass Pluck', category: 'KEYS', params: {
      osc1Shape: 1, osc2Shape: 3, pulseWidth: 0.15, osc2Oct: 1, oscMix: 0.35, cutoff: 1800,
      resonance: 0.5, filterEnv: 0.55, filtA: 0.001, filtD: 0.18, filtS: 0, filtR: 0.2,
      ampA: 0.001, ampD: 0.6, ampS: 0, ampR: 0.6, delayFb: 0.4, delayMix: 0.3, reverb: 0.4, chorus: 0.3,
    },
  },
  {
    name: 'Night Drive', category: 'ARP', params: {
      osc1Oct: -1, cutoff: 600, resonance: 0.5, filterEnv: 0.45, filtD: 0.15, filtS: 0.05,
      ampD: 0.2, ampS: 0.2, ampR: 0.1, arpOn: 1, arpMode: 0, arpRate: 3, arpOct: 1, arpGate: 0.6,
      bpm: 118, delayFb: 0.3, delayMix: 0.2, delayDiv: 7, tape: 0.3, reverb: 0.15,
    },
  },
];

const KEY = 'orbit29.userPresets';

export class Presets extends EventTarget {
  constructor(store) {
    super();
    this.store = store;
    this.user = storage.get(KEY, []).filter(validPreset);
    this.category = 0;
    this.index = 0;     // index within the filtered list
    this.current = BUILTIN[0];
  }

  all() {
    return [
      ...BUILTIN.map(p => ({ ...p, builtin: true })),
      ...KIT_IDS.map(id => ({ name: KITS[id].name, category: 'KITS', kit: id, builtin: true, params: {} })),
      ...this.user.map(p => ({ ...p, category: 'USER' })),
    ];
  }

  list() {
    const c = CATEGORIES[this.category];
    const all = this.all();
    return c === 'ALL' ? all : all.filter(p => p.category === c);
  }

  select(i) {
    const l = this.list();
    if (!l.length) return;
    this.index = ((i % l.length) + l.length) % l.length;
    this.load(l[this.index]);
  }

  load(preset) {
    // With tracks, the session decides where a sound or kit goes.
    if (preset.kit && this.onKit) this.onKit(preset.kit);
    else if (this.onSound) this.onSound(preset);
    else { this.current = preset; this.store.load(migrate(preset)); }
    this.emit();
  }

  browse(step) { this.select(this.index + step); }

  setCategory(step) {
    this.category = (this.category + step + CATEGORIES.length) % CATEGORIES.length;
    this.index = 0;
    const l = this.list();
    if (l.length) this.load(l[0]); else this.emit();
  }

  isUser(p = this.current) { return p && !p.builtin && this.user.some(u => u.name === p.name); }

  save(name) {
    name = cleanName(name);
    if (!name) return null;
    const preset = { name, category: 'USER', v: 2, params: this.store.snapshot() };
    const i = this.user.findIndex(u => u.name === name);
    if (i >= 0) this.user[i] = preset; else this.user.push(preset);
    this.persist();
    this.category = CATEGORIES.indexOf('USER');
    this.index = this.list().findIndex(p => p.name === name);
    this.current = { ...preset };
    this.emit();
    return preset;
  }

  rename(newName) {
    newName = cleanName(newName);
    if (!newName || !this.isUser()) return false;
    const u = this.user.find(p => p.name === this.current.name);
    u.name = newName;
    this.current = { ...this.current, name: newName };
    this.persist();
    this.index = Math.max(0, this.list().findIndex(p => p.name === newName));
    this.emit();
    return true;
  }

  remove() {
    if (!this.isUser()) return false;
    this.user = this.user.filter(p => p.name !== this.current.name);
    this.persist();
    // the sound stays on the track; it just no longer has a saved name
    this.current = { name: 'Untitled', params: this.store.snapshot(), category: 'USER' };
    this.index = 0;
    this.emit();
    return true;
  }

  /** A random sound that is still musical: some parameters are kept in safe ranges. */
  randomise() {
    const v = {};
    const skip = new Set(['volume', 'bpm', 'arpOn', 'voiceMode', 'arpLatch']);
    for (const id in PARAMS) {
      const d = PARAMS[id];
      if (d.ui || skip.has(id)) continue;
      v[id] = isDiscrete(d)
        ? d.min + Math.floor(Math.random() * (d.max - d.min + 1))
        : fromNorm(d, Math.random());
    }
    Object.assign(v, {
      cutoff: fromNorm(PARAMS.cutoff, 0.4 + Math.random() * 0.5),
      resonance: Math.random() * 0.7,
      ampA: fromNorm(PARAMS.ampA, Math.random() * 0.5),
      ampS: 0.3 + Math.random() * 0.7,
      ampR: fromNorm(PARAMS.ampR, Math.random() * 0.6),
      osc1Oct: Math.floor(Math.random() * 2) - 1, osc2Oct: Math.floor(Math.random() * 3) - 1,
      osc2Semi: [0, 0, 0, 7, 5, 12, -12][Math.floor(Math.random() * 7)],
      noise: Math.random() * 0.25, delayFb: Math.random() * 0.6, reverb: Math.random() * 0.5,
      lfo1Depth: Math.random() * 0.4, lfo2Depth: Math.random() * 0.4, glide: 0,
      volume: this.store.p.volume, bpm: this.store.p.bpm,
    });
    this.store.load(v);
    this.current = { name: 'Random', params: v };
    this.emit();
  }

  /** JSON export: the current sound plus all user presets. */
  exportJSON() {
    return JSON.stringify({
      format: 'orbit29-presets', version: 1,
      current: { name: this.current?.name || 'Sound', params: this.store.snapshot() },
      presets: this.user,
    }, null, 2);
  }

  /** Import a file made by exportJSON (or a single preset / a list). Returns count. */
  importJSON(text) {
    const data = JSON.parse(text);
    let list = [];
    if (Array.isArray(data)) list = data;
    else if (Array.isArray(data.presets)) list = data.presets;
    else if (data.params) list = [data];
    let n = 0;
    for (const raw of list) {
      if (!validPreset(raw)) continue;
      const params = {};
      for (const id in raw.params) if (PARAMS[id] && !PARAMS[id].ui) params[id] = clampParam(PARAMS[id], raw.params[id]);
      const name = cleanName(raw.name) || 'Imported';
      const i = this.user.findIndex(u => u.name === name);
      const preset = { name, category: 'USER', v: raw.v, params };
      if (i >= 0) this.user[i] = preset; else this.user.push(preset);
      n++;
    }
    if (!n && data.current && validPreset(data.current)) {
      this.store.load(data.current.params);
      return 1;
    }
    this.persist();
    this.emit();
    return n;
  }

  persist() { storage.set(KEY, this.user); }
  emit() { this.dispatchEvent(new Event('change')); }
}

const validPreset = p => p && typeof p.name === 'string' && p.params && typeof p.params === 'object';

/**
 * Presets saved before version 2 used "delay feedback 0 = delay off".
 * Now the delay's MIX switches it off, so translate the old meaning.
 */
export function migrate(preset) {
  const params = { ...preset.params };
  if ((preset.v ?? 1) < 2 && (params.delayFb ?? 0) < 0.001) params.delayMix = 0;
  return params;
}
const cleanName = s => String(s || '').replace(/[^\w\s\-.'!&]/g, '').trim().slice(0, 16);
