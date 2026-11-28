// settings.js — device settings, kept in localStorage.

import { storage } from './store.js';
import { DEFAULT_KNOBS, KNOB_FUNCS } from './knobfuncs.js';

const DEFAULTS = {
  midiInput: 'all',     // 'all' or a MIDI input id
  midiChannel: 0,       // 0 = every channel, 1–16 = only that one
  bendRange: 2,         // semitones
  showLetters: true,    // computer-keyboard letters on the keys
  perfMode: false,      // simpler screen for slow computers
  scopeStyle: 'xy',     // 'xy' | 'line' | 'spectrum' | 'off'
  knobs: DEFAULT_KNOBS, // the job of each of the 5 knobs
};

export class Settings extends EventTarget {
  constructor() {
    super();
    this.v = { ...DEFAULTS, ...storage.get('orbit29.settings', {}) };
    // a saved assignment must still name real functions
    if (!Array.isArray(this.v.knobs) || this.v.knobs.length !== 5 || !this.v.knobs.every(k => KNOB_FUNCS[k])) {
      this.v.knobs = [...DEFAULT_KNOBS];
    }
    if (!['xy', 'line', 'spectrum', 'off'].includes(this.v.scopeStyle)) this.v.scopeStyle = 'xy';
  }
  get(k) { return this.v[k]; }
  set(k, val) {
    if (this.v[k] === val) return;
    this.v[k] = val;
    storage.set('orbit29.settings', this.v);
    this.dispatchEvent(new CustomEvent('change', { detail: { key: k, value: val } }));
  }
}
