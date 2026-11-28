// knobfuncs.js — what a panel knob can do. Each knob has ONE fixed job,
// chosen from this list (long-press a knob → Assign).
//
// Every function exposes the same small interface, so the knobs, the screen
// overlay and MIDI Learn don't need to know what's behind it:
//   get(p)        → 0..1, the knob position
//   set(store, n) → apply a 0..1 position
//   show(p)       → the big number on the screen overlay
//   reset(store)  → back to the default (double-click)
// Most functions drive one parameter. SPACE and DRIVE are "macros" that move
// two parameters together (SPACE: reverb + delay mix; DRIVE: tape + filter drive), nudging both by the same amount so a preset's own
// balance between them is kept.

import { PARAMS, toNorm, fromNorm } from './params.js';

const clamp01 = v => Math.min(1, Math.max(0, v));
const pct = n => String(Math.round(n * 100));

const param = (id, label, name) => ({
  label, name,
  get: p => toNorm(PARAMS[id], p[id]),
  set: (store, n) => store.set(id, fromNorm(PARAMS[id], n)),
  show: p => PARAMS[id].fmt(p[id]),
  reset: store => store.set(id, PARAMS[id].def),
});

/** A macro over two 0..1 amounts read/written through accessors. */
const pair = (label, name, a, b) => ({
  label, name,
  get: p => (a.get(p) + b.get(p)) / 2,
  set(store, n) {
    const p = store.p;
    const va = a.get(p), vb = b.get(p);
    const d = n - (va + vb) / 2;
    a.set(store, clamp01(va + d));
    b.set(store, clamp01(vb + d));
  },
  show(p) { return pct(this.get(p)); },
  reset(store) { a.set(store, a.def); b.set(store, b.def); },
});
const amount = id => ({
  get: p => toNorm(PARAMS[id], p[id]),
  set: (store, n) => store.set(id, fromNorm(PARAMS[id], n)),
  def: toNorm(PARAMS[id], PARAMS[id].def),
});

// The master volume lives outside any one track's sound; main.js connects it.
export const master = { get: () => 0.8, set: () => {} };

export const KNOB_FUNCS = {
  filter: param('cutoff', 'FILTER', 'Brightness'),
  reso: param('resonance', 'RESO', 'Resonance'),
  space: pair('SPACE', 'Space', amount('reverb'), amount('delayMix')),
  drive: pair('DRIVE', 'Warmth', amount('tape'), amount('drive')),
  volume: {
    label: 'VOLUME', name: 'Volume',
    get: () => master.get(),
    set: (store, n) => master.set(clamp01(n)),
    show: () => pct(master.get()),
    reset: () => master.set(0.8),
  },
  attack: param('ampA', 'ATTACK', 'Fade in'),
  release: param('ampR', 'RELEASE', 'Fade out'),
  thick: param('detune', 'THICK', 'Thickness'),
  wobble: param('lfo1Depth', 'WOBBLE', 'Wobble'),
  speed: param('lfo1Rate', 'SPEED', 'Wobble speed'),
  chorus: param('chorus', 'CHORUS', 'Chorus'),
  glide: param('glide', 'GLIDE', 'Glide'),
  tempo: param('bpm', 'TEMPO', 'Tempo'),
};

export const DEFAULT_KNOBS = ['filter', 'reso', 'space', 'drive', 'volume'];
