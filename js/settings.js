// settings.js — device settings, kept in localStorage.

import { storage } from './store.js';

const DEFAULTS = {
  midiInput: 'all',   // 'all' or a MIDI input id
  midiChannel: 0,     // 0 = every channel, 1–16 = only that one
  bendRange: 2,       // semitones
  showLetters: true,  // computer-keyboard letters on the keys
  perfMode: false,    // simpler screen for slow computers
};

export class Settings extends EventTarget {
  constructor() {
    super();
    this.v = { ...DEFAULTS, ...storage.get('orbit29.settings', {}) };
  }
  get(k) { return this.v[k]; }
  set(k, val) {
    if (this.v[k] === val) return;
    this.v[k] = val;
    storage.set('orbit29.settings', this.v);
    this.dispatchEvent(new CustomEvent('change', { detail: { key: k, value: val } }));
  }
}
