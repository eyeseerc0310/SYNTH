// params.ts — every synth parameter, described once.
//
// The engine, the screen and the presets all read this table. Each entry has
// a range, a default, and a curve for the sliders:
//   lin — even steps
//   exp — musical for frequencies and times (each slider step is a ratio)
//   sq  — finer control near the bottom
// Entries with `options` are choices (stored as an index); `int` means whole
// numbers. The SOUND page shows only a few of these; presets set the rest.

export type Curve = 'lin' | 'exp' | 'sq';
export interface ParamDef {
  min: number;
  max: number;
  def: number;
  curve?: Curve;
  int?: boolean;
  options?: readonly string[];
}

export const WAVES = ['sine', 'triangle', 'sawtooth', 'square'] as const;
export const LFO_SHAPES = ['sine', 'triangle', 'square', 'random'] as const;
export const LFO_TARGETS = ['pitch', 'filter', 'volume'] as const;
export const DELAY_DIVS = [['1/16', 0.25], ['1/8', 0.5], ['1/8D', 0.75], ['1/4', 1]] as const;
export const ARP_MODES = ['Up', 'Down', 'Bounce', 'Random'] as const;
export const ARP_RATES = [['1/4', 1], ['1/8', 0.5], ['1/16', 0.25], ['1/32', 0.125]] as const;

const opt = (options: readonly string[], def: number): ParamDef => ({ min: 0, max: options.length - 1, def, int: true, options });

export const DEFS = {
  // oscillators
  osc1Wave: opt(WAVES, 2),
  osc2Wave: opt(WAVES, 2),
  osc2Oct: { min: -2, max: 2, def: 0, int: true },
  osc2Semi: { min: -12, max: 12, def: 0, int: true },
  detune: { min: 0, max: 50, def: 8, curve: 'sq' },        // cents between the two oscillators
  oscMix: { min: 0, max: 1, def: 0.5 },
  sub: { min: 0, max: 1, def: 0 },
  noise: { min: 0, max: 1, def: 0 },
  // filter
  cutoff: { min: 40, max: 18000, def: 5000, curve: 'exp' },
  resonance: { min: 0, max: 1, def: 0.15 },
  filterEnv: { min: -1, max: 1, def: 0.25 },
  keyTrack: { min: 0, max: 1, def: 0.4 },
  // envelopes (seconds)
  ampA: { min: 0.001, max: 5, def: 0.005, curve: 'exp' },
  ampD: { min: 0.005, max: 5, def: 0.4, curve: 'exp' },
  ampS: { min: 0, max: 1, def: 0.85 },
  ampR: { min: 0.005, max: 8, def: 0.3, curve: 'exp' },
  filtA: { min: 0.001, max: 5, def: 0.005, curve: 'exp' },
  filtD: { min: 0.005, max: 5, def: 0.5, curve: 'exp' },
  filtS: { min: 0, max: 1, def: 0.3 },
  filtR: { min: 0.005, max: 8, def: 0.4, curve: 'exp' },
  // LFO ("wobble")
  lfoRate: { min: 0.05, max: 20, def: 4, curve: 'exp' },
  lfoDepth: { min: 0, max: 1, def: 0 },
  lfoShape: opt(LFO_SHAPES, 0),
  lfoTarget: opt(LFO_TARGETS, 1),
  // playing
  glide: { min: 0, max: 1, def: 0, curve: 'sq' },
  drift: { min: 0, max: 1, def: 0.2 },
  mono: opt(['poly', 'mono'], 0),
  // effects
  drive: { min: 0, max: 1, def: 0.1 },
  chorus: { min: 0, max: 1, def: 0.15 },
  delayMix: { min: 0, max: 1, def: 0 },
  delayFb: { min: 0, max: 0.9, def: 0.35 },
  delayDiv: opt(DELAY_DIVS.map(d => d[0]), 2),
  reverb: { min: 0, max: 1, def: 0.18 },
  reverbSize: { min: 0, max: 1, def: 0.5 },
  // arpeggiator
  arpOn: opt(['off', 'on'], 0),
  arpMode: opt(ARP_MODES, 0),
  arpRate: opt(ARP_RATES.map(r => r[0]), 2),
  arpOct: { min: 1, max: 3, def: 1, int: true },
  arpGate: { min: 0.1, max: 1, def: 0.6 },
  // output
  level: { min: 0, max: 1, def: 0.8 },
} satisfies Record<string, ParamDef>;

export type ParamId = keyof typeof DEFS;
export type Params = Record<ParamId, number>;
export const PARAM_IDS = Object.keys(DEFS) as ParamId[];

export function defaults(): Params {
  const p = {} as Params;
  for (const id of PARAM_IDS) p[id] = DEFS[id].def;
  return p;
}

export function clampParam(id: ParamId, v: number): number {
  const d: ParamDef = DEFS[id];
  if (!Number.isFinite(v)) return d.def;
  v = Math.min(d.max, Math.max(d.min, v));
  return d.int ? Math.round(v) : v;
}

/** value → 0..1 (slider position) */
export function toNorm(id: ParamId, v: number): number {
  const d: ParamDef = DEFS[id];
  if (d.curve === 'exp') return Math.log(v / d.min) / Math.log(d.max / d.min);
  const n = (v - d.min) / (d.max - d.min);
  return d.curve === 'sq' ? Math.sqrt(Math.max(0, n)) : n;
}

/** 0..1 (slider position) → value */
export function fromNorm(id: ParamId, n: number): number {
  const d: ParamDef = DEFS[id];
  n = Math.min(1, Math.max(0, n));
  let v: number;
  if (d.curve === 'exp') v = d.min * Math.pow(d.max / d.min, n);
  else if (d.curve === 'sq') v = d.min + (d.max - d.min) * n * n;
  else v = d.min + (d.max - d.min) * n;
  return clampParam(id, v);
}

// ---------- how values read on screen ----------
export const fmtHz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} kHz` : `${Math.round(v)} Hz`);
export const fmtTime = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(s < 10 ? 2 : 1)} s`);
export const fmtPct = (v: number) => `${Math.round(v * 100)}%`;
