// params.js — one table describes every sound parameter.
//
// The engine, the knobs, the screen and the presets all read this table,
// so a parameter is added in one place. Each entry has:
//   id     — key in the store
//   label  — short name for the screen (≤ 6 characters fits best)
//   type   — 'cont' (continuous), 'int' (whole numbers) or 'list' (options)
//   min/max/def, and for 'cont' a curve: 'lin', 'exp' (musical for Hz and
//   seconds) or 'sq' (more resolution near the minimum)
//   fmt    — how the value reads on the screen
//   ui     — true for panel state (which envelope/LFO the knobs edit) that
//            is not part of a preset and not undoable

export const SHAPES = ['SINE', 'TRI', 'SAW', 'PULSE'];
export const OSC_TYPES = ['sine', 'triangle', 'sawtooth', 'pulse'];
export const FILTER_TYPES = ['LP', 'HP', 'BP'];
export const FILTER_NODE_TYPES = ['lowpass', 'highpass', 'bandpass'];
export const LFO_SHAPES = ['SINE', 'TRI', 'SAW', 'SQUARE', 'RANDOM'];
export const LFO_TARGETS = ['PITCH', 'FILTER', 'AMP', 'PAN'];
export const ARP_MODES = ['UP', 'DOWN', 'UP-DN', 'RANDOM', 'PLAYED', 'CHORD'];
export const VOICE_MODES = ['POLY', 'MONO', 'LEGATO'];
// [label, length in beats]
export const ARP_RATES = [['1/4', 1], ['1/8', 0.5], ['1/8T', 1 / 3], ['1/16', 0.25], ['1/16T', 1 / 6], ['1/32', 0.125]];
export const DIVS = [
  ['1/32', 0.125], ['1/16T', 1 / 6], ['1/16', 0.25], ['1/8T', 1 / 3], ['1/16D', 0.375],
  ['1/8', 0.5], ['1/4T', 2 / 3], ['1/8D', 0.75], ['1/4', 1], ['1/4D', 1.5], ['1/2', 2],
  ['1 BAR', 4], ['2 BAR', 8], ['4 BAR', 16],
];

// ---------- formatters ----------
const pct = v => String(Math.round(v * 100));
const signedPct = v => (v > 0.005 ? '+' : v < -0.005 ? '-' : '') + Math.round(Math.abs(v) * 100);
const signed = v => (v > 0 ? '+' : '') + v;
const hz = v => (v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'K' : Math.round(v) + 'HZ');
const lfoHz = v => (v < 1 ? v.toFixed(2) : v < 10 ? v.toFixed(1) : Math.round(v)) + 'HZ';
const secs = v => (v < 1 ? Math.round(v * 1000) + 'MS' : v.toFixed(v < 10 ? 2 : 1) + 'S');
const cents = v => Math.round(v) + 'C';

// ---------- the table ----------
export const PARAMS = {};
const add = (id, label, type, min, max, def, o = {}) => {
  PARAMS[id] = { id, label, type, min, max, def, curve: 'lin', fmt: pct, ...o };
};
const list = (id, label, options, def, o = {}) =>
  add(id, label, 'list', 0, options.length - 1, def, { options, fmt: v => options[v], ...o });
const divList = (id, label, def) =>
  list(id, label, DIVS.map(d => d[0]), def);

// Oscillators
list('osc1Shape', 'OSC1', SHAPES, 2);
list('osc2Shape', 'OSC2', SHAPES, 2);
add('osc1Oct', 'OCT1', 'int', -2, 2, 0, { fmt: signed });
add('osc2Oct', 'OCT2', 'int', -2, 2, 0, { fmt: signed });
add('osc2Semi', 'SEMI2', 'int', -12, 12, 0, { fmt: signed });
add('osc1Fine', 'FINE1', 'cont', -50, 50, 0, { fmt: v => (v > 0.5 ? '+' : '') + Math.round(v) + 'C', bipolar: true });
add('osc2Fine', 'FINE2', 'cont', -50, 50, 0, { fmt: v => (v > 0.5 ? '+' : '') + Math.round(v) + 'C', bipolar: true });
add('detune', 'DETUNE', 'cont', 0, 50, 6, { curve: 'sq', fmt: cents });
add('oscMix', 'MIX', 'cont', 0, 1, 0.5, { fmt: v => Math.round((1 - v) * 100) + ':' + Math.round(v * 100) });
add('pulseWidth', 'PW', 'cont', 0.05, 0.95, 0.5);
add('sub', 'SUB', 'cont', 0, 1, 0);
add('noise', 'NOISE', 'cont', 0, 1, 0);

// Filter
add('cutoff', 'CUTOFF', 'cont', 30, 18000, 6000, { curve: 'exp', fmt: hz });
add('resonance', 'RESO', 'cont', 0, 1, 0.15);
add('filterEnv', 'ENVAMT', 'cont', -1, 1, 0.2, { fmt: signedPct, bipolar: true });
add('drive', 'DRIVE', 'cont', 0, 1, 0.1);
list('filterType', 'TYPE', FILTER_TYPES, 0);
add('keyTrack', 'KEYTRK', 'cont', 0, 1, 0.5);
add('velFilter', 'VEL>F', 'cont', 0, 1, 0.3);

// Envelopes
add('ampA', 'ATTACK', 'cont', 0.001, 8, 0.005, { curve: 'exp', fmt: secs });
add('ampD', 'DECAY', 'cont', 0.005, 8, 0.3, { curve: 'exp', fmt: secs });
add('ampS', 'SUSTN', 'cont', 0, 1, 0.85);
add('ampR', 'RELEAS', 'cont', 0.005, 10, 0.25, { curve: 'exp', fmt: secs });
add('filtA', 'ATTACK', 'cont', 0.001, 8, 0.005, { curve: 'exp', fmt: secs });
add('filtD', 'DECAY', 'cont', 0.005, 8, 0.4, { curve: 'exp', fmt: secs });
add('filtS', 'SUSTN', 'cont', 0, 1, 0.4);
add('filtR', 'RELEAS', 'cont', 0.005, 10, 0.3, { curve: 'exp', fmt: secs });
add('velAmp', 'VEL>A', 'cont', 0, 1, 0.6);
list('envSel', 'EDIT', ['AMP', 'FILTER'], 0, { ui: true });

// LFOs
for (const n of [1, 2]) {
  add(`lfo${n}Rate`, 'RATE', 'cont', 0.05, 20, n === 1 ? 5 : 0.5, { curve: 'exp', fmt: lfoHz });
  divList(`lfo${n}Div`, 'RATE', n === 1 ? 8 : 11);
  add(`lfo${n}Depth`, 'DEPTH', 'cont', 0, 1, 0);
  list(`lfo${n}Shape`, 'SHAPE', LFO_SHAPES, n === 1 ? 0 : 1);
  list(`lfo${n}Target`, 'TARGET', LFO_TARGETS, n === 1 ? 0 : 1);
  list(`lfo${n}Sync`, 'SYNC', ['FREE', 'BPM'], 0);
}
list('lfoSel', 'LFO', ['1', '2'], 0, { ui: true });

// Effects
add('tape', 'DRIVE', 'cont', 0, 1, 0.15);
add('chorus', 'CHORUS', 'cont', 0, 1, 0);
add('chorusRate', 'CH.RATE', 'cont', 0.05, 3, 0.5, { curve: 'exp', fmt: lfoHz });
add('delayTime', 'TIME', 'cont', 0.02, 1.5, 0.35, { curve: 'exp', fmt: secs });
divList('delayDiv', 'TIME', 7);
list('delaySync', 'D.SYNC', ['FREE', 'BPM'], 1);
add('delayFb', 'FEEDBK', 'cont', 0, 0.95, 0, { fmt: v => pct(v / 0.95) });
add('delayMix', 'D.MIX', 'cont', 0, 1, 0); // 0 = delay off
add('reverb', 'REVERB', 'cont', 0, 1, 0.15);
add('reverbSize', 'SIZE', 'cont', 0, 1, 0.5);

// Arpeggiator
list('arpOn', 'ARP', ['OFF', 'ON'], 0);
list('arpMode', 'MODE', ARP_MODES, 0);
list('arpRate', 'RATE', ARP_RATES.map(r => r[0]), 3);
add('arpOct', 'OCTS', 'int', 1, 4, 1, { fmt: String });
add('arpGate', 'GATE', 'cont', 0.05, 1, 0.5);
add('arpSwing', 'SWING', 'cont', 0, 1, 0);
add('bpm', 'BPM', 'int', 40, 240, 110, { fmt: String });
list('arpLatch', 'LATCH', ['OFF', 'ON'], 0);

// Play / voice
add('volume', 'VOLUME', 'cont', 0, 1, 0.75);
add('glide', 'GLIDE', 'cont', 0, 2, 0, { curve: 'sq', fmt: v => (v < 0.001 ? 'OFF' : secs(v)) });
add('drift', 'DRIFT', 'cont', 0, 1, 0.15);
list('voiceMode', 'VOICE', VOICE_MODES, 0);

// ---------- helpers ----------
export function defaults() {
  const o = {};
  for (const id in PARAMS) o[id] = PARAMS[id].def;
  return o;
}

export const isDiscrete = d => d.type !== 'cont';

export function clampParam(d, v) {
  if (typeof v !== 'number' || Number.isNaN(v)) return d.def;
  v = Math.min(d.max, Math.max(d.min, v));
  return isDiscrete(d) ? Math.round(v) : v;
}

/** value → 0..1 position on the knob */
export function toNorm(d, v) {
  if (d.curve === 'exp') return Math.log(v / d.min) / Math.log(d.max / d.min);
  const n = (v - d.min) / (d.max - d.min);
  return d.curve === 'sq' ? Math.sqrt(Math.max(0, n)) : n;
}

/** 0..1 position on the knob → value */
export function fromNorm(d, n) {
  n = Math.min(1, Math.max(0, n));
  let v;
  if (d.curve === 'exp') v = d.min * Math.pow(d.max / d.min, n);
  else if (d.curve === 'sq') v = d.min + (d.max - d.min) * n * n;
  else v = d.min + (d.max - d.min) * n;
  return clampParam(d, v);
}

export const formatParam = (id, v) => PARAMS[id].fmt(v);

/** Beats → seconds at a tempo */
export const beatsToSec = (beats, bpm) => (beats * 60) / bpm;
