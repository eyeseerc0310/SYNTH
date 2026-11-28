// presets.ts — the built-in synth sounds.
//
// A preset lists only what differs from the defaults (params.ts), so presets
// stay short and keep working when new parameters are added.

import type { Params } from './params';

export const CATEGORIES = ['Bass', 'Lead', 'Pad', 'Keys', 'Pluck', 'Arp', 'FX'] as const;
export type Category = (typeof CATEGORIES)[number] | 'User';

export interface Preset { name: string; category: Category; params: Partial<Params> }

export const PRESETS: Preset[] = [
  // ---------- Bass ----------
  { name: 'Sub Floor', category: 'Bass', params: {
    osc1Wave: 0, osc2Wave: 1, oscMix: 0.3, sub: 0.6, cutoff: 700, resonance: 0.05, filterEnv: 0.1, keyTrack: 0.2,
    ampA: 0.003, ampD: 0.4, ampS: 0.9, ampR: 0.12, mono: 1, glide: 0.03, drive: 0.25, chorus: 0, reverb: 0, drift: 0.05 } },
  { name: 'Rubber Bass', category: 'Bass', params: {
    osc1Wave: 3, detune: 6, oscMix: 0.45, sub: 0.45, cutoff: 340, resonance: 0.55, filterEnv: 0.62,
    filtA: 0.001, filtD: 0.22, filtS: 0.05, filtR: 0.1, ampA: 0.002, ampD: 0.3, ampS: 0.7, ampR: 0.08,
    mono: 1, glide: 0.02, drive: 0.35, chorus: 0, reverb: 0.02 } },
  { name: 'Acid Line', category: 'Bass', params: {
    osc2Wave: 3, oscMix: 0.25, cutoff: 260, resonance: 0.8, filterEnv: 0.75, filtD: 0.18, filtS: 0.02,
    ampD: 0.25, ampS: 0.6, ampR: 0.06, mono: 1, glide: 0.06, drive: 0.45, chorus: 0, delayMix: 0.15, delayFb: 0.3, reverb: 0.05 } },
  { name: 'Wobble Bass', category: 'Bass', params: {
    osc2Wave: 3, detune: 12, oscMix: 0.35, sub: 0.5, cutoff: 380, resonance: 0.55, filterEnv: 0.1,
    lfoTarget: 1, lfoDepth: 0.55, lfoRate: 3, ampS: 1, ampR: 0.12, mono: 1, drive: 0.5, chorus: 0, reverb: 0.03 } },

  // ---------- Lead ----------
  { name: 'Space Lead', category: 'Lead', params: {
    osc2Wave: 3, osc2Oct: 1, detune: 9, oscMix: 0.3, cutoff: 2600, resonance: 0.35, filterEnv: 0.3,
    ampA: 0.01, ampS: 0.9, ampR: 0.35, mono: 1, glide: 0.1, lfoTarget: 0, lfoDepth: 0.14, lfoRate: 5.5,
    delayMix: 0.35, delayFb: 0.45, delayDiv: 2, reverb: 0.3 } },
  { name: 'Chip Lead', category: 'Lead', params: {
    osc1Wave: 3, osc2Wave: 3, osc2Oct: 1, oscMix: 0.2, detune: 0, cutoff: 12000, resonance: 0, filterEnv: 0,
    ampA: 0.001, ampD: 0.1, ampS: 0.8, ampR: 0.08, mono: 1, glide: 0.04, lfoTarget: 0, lfoDepth: 0.1, lfoRate: 7,
    chorus: 0, delayMix: 0.2, delayFb: 0.25, delayDiv: 1, drift: 0, reverb: 0.1 } },
  { name: 'Saw Lead', category: 'Lead', params: {
    detune: 14, cutoff: 3800, resonance: 0.25, filterEnv: 0.2, ampA: 0.005, ampS: 0.85, ampR: 0.25,
    mono: 1, glide: 0.05, drive: 0.3, chorus: 0.3, delayMix: 0.25, delayFb: 0.35, reverb: 0.2 } },
  { name: 'Soft Whistle', category: 'Lead', params: {
    osc1Wave: 0, osc2Wave: 1, osc2Oct: 1, oscMix: 0.2, noise: 0.06, cutoff: 6000, filterEnv: 0,
    ampA: 0.06, ampS: 0.9, ampR: 0.4, mono: 1, glide: 0.12, lfoTarget: 0, lfoDepth: 0.12, lfoRate: 5,
    reverb: 0.35, delayMix: 0.2 } },

  // ---------- Pad ----------
  { name: 'Cosmic Pad', category: 'Pad', params: {
    detune: 18, cutoff: 1800, resonance: 0.2, filterEnv: 0.25, ampA: 1.2, ampD: 1, ampS: 0.8, ampR: 2.5,
    filtA: 1.5, filtD: 2, filtS: 0.5, filtR: 2, chorus: 0.6, reverb: 0.55, reverbSize: 0.8,
    lfoTarget: 1, lfoDepth: 0.2, lfoRate: 0.15, drift: 0.35, delayMix: 0.2, delayFb: 0.3 } },
  { name: 'Velvet Strings', category: 'Pad', params: {
    detune: 14, cutoff: 4200, resonance: 0.1, filterEnv: 0.1, keyTrack: 0.7, ampA: 0.3, ampD: 0.5, ampS: 0.85, ampR: 0.9,
    chorus: 0.85, reverb: 0.35, drive: 0.15 } },
  { name: 'Glass Pad', category: 'Pad', params: {
    osc1Wave: 1, osc2Wave: 3, osc2Oct: 1, oscMix: 0.4, detune: 7, cutoff: 2600, resonance: 0.3, filterEnv: 0.2,
    ampA: 0.8, ampS: 0.9, ampR: 2, filtA: 1, chorus: 0.5, reverb: 0.6, reverbSize: 0.9,
    lfoTarget: 0, lfoDepth: 0.06, lfoRate: 0.3 } },
  { name: 'Moon Drone', category: 'Pad', params: {
    osc2Wave: 1, osc2Semi: 7, detune: 25, sub: 0.4, noise: 0.08, cutoff: 700, resonance: 0.6, filterEnv: 0,
    lfoTarget: 1, lfoDepth: 0.45, lfoRate: 0.07, ampA: 3, ampS: 1, ampR: 5, reverb: 0.75, reverbSize: 0.95,
    delayMix: 0.3, delayFb: 0.55, drift: 0.6 } },

  // ---------- Keys ----------
  { name: 'Init', category: 'Keys', params: {} },
  { name: 'Electric Keys', category: 'Keys', params: {
    osc1Wave: 0, osc2Wave: 1, osc2Oct: 1, oscMix: 0.3, cutoff: 3200, resonance: 0.05, filterEnv: 0.25,
    ampA: 0.002, ampD: 1.4, ampS: 0.25, ampR: 0.45, drive: 0.35, chorus: 0.4,
    lfoTarget: 2, lfoDepth: 0.25, lfoRate: 4.5, reverb: 0.2 } },
  { name: 'Analog Bells', category: 'Keys', params: {
    osc1Wave: 0, osc2Wave: 0, osc2Oct: 1, osc2Semi: 7, oscMix: 0.45, detune: 3, cutoff: 9000, resonance: 0, filterEnv: 0,
    ampA: 0.001, ampD: 2.5, ampS: 0, ampR: 2.5, reverb: 0.45, delayMix: 0.25, delayFb: 0.35, chorus: 0.2, drive: 0.05 } },
  { name: 'Warm Organ', category: 'Keys', params: {
    osc1Wave: 3, osc2Wave: 0, osc2Oct: 1, oscMix: 0.5, sub: 0.3, detune: 2, cutoff: 4500, resonance: 0, filterEnv: 0,
    ampA: 0.01, ampD: 0.1, ampS: 1, ampR: 0.08, lfoTarget: 0, lfoDepth: 0.07, lfoRate: 6, chorus: 0.55, drive: 0.2, reverb: 0.2 } },
  { name: 'Brass Stab', category: 'Keys', params: {
    detune: 10, cutoff: 700, resonance: 0.2, filterEnv: 0.7, filtA: 0.04, filtD: 0.35, filtS: 0.45, filtR: 0.2,
    ampA: 0.02, ampD: 0.3, ampS: 0.8, ampR: 0.2, drive: 0.3, reverb: 0.25, chorus: 0.2 } },

  // ---------- Pluck ----------
  { name: 'Glass Pluck', category: 'Pluck', params: {
    osc1Wave: 1, osc2Wave: 3, osc2Oct: 1, oscMix: 0.35, cutoff: 1800, resonance: 0.5, filterEnv: 0.55,
    filtA: 0.001, filtD: 0.18, filtS: 0, filtR: 0.2, ampA: 0.001, ampD: 0.6, ampS: 0, ampR: 0.6,
    delayMix: 0.3, delayFb: 0.4, reverb: 0.4, chorus: 0.3 } },
  { name: 'Harp Pluck', category: 'Pluck', params: {
    osc1Wave: 1, oscMix: 0.3, cutoff: 2400, resonance: 0.3, filterEnv: 0.45, filtD: 0.3, filtS: 0,
    ampA: 0.001, ampD: 1.2, ampS: 0, ampR: 1, reverb: 0.45, chorus: 0.2 } },
  { name: 'Wood Marimba', category: 'Pluck', params: {
    osc1Wave: 0, osc2Wave: 0, osc2Oct: 2, oscMix: 0.15, cutoff: 5000, resonance: 0, filterEnv: 0,
    ampA: 0.001, ampD: 0.35, ampS: 0, ampR: 0.3, chorus: 0, reverb: 0.25 } },

  // ---------- Arp ----------
  { name: 'Sunset Arp', category: 'Arp', params: {
    osc1Wave: 3, osc2Oct: 1, oscMix: 0.3, cutoff: 1500, resonance: 0.45, filterEnv: 0.5, filtD: 0.25, filtS: 0.1,
    ampA: 0.002, ampD: 0.35, ampS: 0.3, ampR: 0.3, arpOn: 1, arpMode: 2, arpRate: 2, arpOct: 2, arpGate: 0.45,
    delayMix: 0.3, delayFb: 0.4, reverb: 0.35, lfoTarget: 1, lfoDepth: 0.2, lfoRate: 0.1 } },
  { name: 'Night Drive', category: 'Arp', params: {
    osc2Oct: -1, oscMix: 0.4, cutoff: 600, resonance: 0.5, filterEnv: 0.45, filtD: 0.15, filtS: 0.05,
    ampD: 0.2, ampS: 0.2, ampR: 0.1, arpOn: 1, arpMode: 0, arpRate: 2, arpOct: 1, arpGate: 0.6,
    delayMix: 0.2, delayFb: 0.3, drive: 0.3, reverb: 0.15 } },
  { name: 'Crystal Run', category: 'Arp', params: {
    osc1Wave: 1, osc2Wave: 0, osc2Oct: 2, oscMix: 0.3, cutoff: 7000, resonance: 0.1, filterEnv: 0.1,
    ampA: 0.001, ampD: 0.3, ampS: 0, ampR: 0.3, arpOn: 1, arpMode: 0, arpRate: 3, arpOct: 3, arpGate: 0.5,
    reverb: 0.4, delayMix: 0.25, delayFb: 0.4 } },

  // ---------- FX ----------
  { name: 'Sci-Fi Sweep', category: 'FX', params: {
    osc1Wave: 3, osc2Semi: 5, detune: 40, noise: 0.15, cutoff: 1200, resonance: 0.8,
    lfoTarget: 0, lfoShape: 3, lfoDepth: 0.45, lfoRate: 9, ampA: 0.05, ampS: 1, ampR: 1.5,
    delayMix: 0.4, delayFb: 0.7, reverb: 0.5, level: 0.66 } },
  { name: 'Laser', category: 'FX', params: {
    osc1Wave: 3, osc2Wave: 3, cutoff: 900, resonance: 0.6, filterEnv: 0.9, filtD: 0.15, filtS: 0,
    ampD: 0.25, ampS: 0, ampR: 0.1, mono: 1, glide: 0.25, lfoTarget: 0, lfoShape: 2, lfoDepth: 0.5, lfoRate: 12,
    delayMix: 0.35, delayFb: 0.5, reverb: 0.3 } },
];

/** A short phrase to hear a sound right after loading it (notes, length in s). */
export function previewFor(category: Category): { notes: number[]; dur: number; stagger: number } {
  switch (category) {
    case 'Bass': return { notes: [36], dur: 0.55, stagger: 0 };
    case 'Lead': return { notes: [67], dur: 0.6, stagger: 0 };
    case 'Pad': return { notes: [60, 64, 67, 71], dur: 1.4, stagger: 0 };
    case 'Pluck': return { notes: [60, 64, 67, 72], dur: 0.25, stagger: 0.12 };
    case 'Arp': return { notes: [60, 64, 67], dur: 1.2, stagger: 0 };
    case 'FX': return { notes: [60], dur: 1, stagger: 0 };
    default: return { notes: [60, 64, 67], dur: 0.7, stagger: 0 };
  }
}
