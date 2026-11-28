// midi.js — USB MIDI keyboards through the Web MIDI API (Chrome, Edge, Firefox).
//
// A MIDI message is 1–3 bytes. The first (status) byte says what happened and
// on which channel (high 4 bits = type, low 4 bits = channel 0–15):
//   0x90 note on  (note, velocity; velocity 0 means note off)
//   0x80 note off (note, velocity)
//   0xB0 control change (controller number, value 0–127): CC1 mod wheel, CC64 sustain
//   0xE0 pitch bend (two 7-bit bytes → 0…16383, centre 8192)
//
// MIDI Learn: arm a knob or button, move any control, and that CC (or note)
// is mapped to it. Mappings are saved in localStorage.

import { storage } from '../store.js';

export class Midi extends EventTarget {
  constructor({ router, engine, settings }) {
    super();
    this.router = router;
    this.engine = engine;
    this.settings = settings;
    this.access = null;
    this.supported = typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess;
    this.status = this.supported ? 'idle' : 'unsupported';
    this.learn = null;  // { kind: 'knob'|'button', id }
    this.map = storage.get('orbit29.midimap', {}); // "cc:<ch>:<num>" | "note:<ch>:<num>" → target
    this.bound = new Set();
  }

  async init() {
    if (!this.supported || this.access) return;
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.status = 'ok';
    } catch {
      this.status = 'denied';
      this.emit('status');
      return;
    }
    this.access.onstatechange = e => {
      // An unplugged keyboard can't send its note-offs: release its notes.
      if (e.port.type === 'input' && e.port.state === 'disconnected') {
        this.router.releaseSource(`midi:${e.port.id}:`);
      }
      this.bind();
      this.emit('devices');
    };
    this.bind();
    this.emit('status');
    this.emit('devices');
  }

  inputs() {
    return this.access ? [...this.access.inputs.values()] : [];
  }

  /** Listen to the selected input (or all of them). */
  bind() {
    const want = this.settings.get('midiInput');
    for (const input of this.inputs()) {
      const on = want === 'all' || want === input.id;
      input.onmidimessage = on ? e => this.handle(e.data, input.id) : null;
      if (!on) this.router.releaseSource(`midi:${input.id}:`);
    }
  }

  handle(d, portId) {
    const type = d[0] & 0xf0;
    const ch = d[0] & 0x0f;
    if (type < 0x80 || type > 0xe0) return; // clock, sysex …
    const filter = this.settings.get('midiChannel'); // 0 = all
    if (filter && ch !== filter - 1) return;
    this.emit('activity');

    const isNoteOn = type === 0x90 && d[2] > 0;
    const isNoteOff = type === 0x80 || (type === 0x90 && d[2] === 0);

    // MIDI Learn: the next CC or note becomes the mapping.
    if (this.learn && (type === 0xb0 || isNoteOn)) {
      const key = `${type === 0xb0 ? 'cc' : 'note'}:${ch}:${d[1]}`;
      for (const k in this.map) if (sameTarget(this.map[k], this.learn)) delete this.map[k];
      this.map[key] = this.learn;
      storage.set('orbit29.midimap', this.map);
      this.emit('learned', { key, target: this.learn });
      this.learn = null;
      return;
    }

    if (isNoteOn || isNoteOff) {
      const mapped = this.map[`note:${ch}:${d[1]}`];
      if (mapped) { if (isNoteOn) this.emit('mapped', { target: mapped, value: 127 }); return; }
      const src = `midi:${portId}:${d[1]}`;
      if (isNoteOn) this.router.on(d[1], d[2] / 127, src);
      else this.router.off(d[1], src);
      return;
    }

    if (type === 0xe0) {
      const v = ((d[2] << 7) | d[1]) - 8192;
      this.emit('bend', { value: v / (v < 0 ? 8192 : 8191) });
      return;
    }

    if (type === 0xb0) {
      const [cc, val] = [d[1], d[2]];
      const mapped = this.map[`cc:${ch}:${cc}`];
      if (mapped) { this.emit('mapped', { target: mapped, value: val }); return; }
      if (cc === 1) this.emit('mod', { value: val / 127 });
      else if (cc === 64) this.emit('sustain', { on: val >= 64 });
      else if (cc === 120 || cc === 123) this.router.releaseSource(`midi:${portId}:`);
    }
  }

  startLearn(target) { this.learn = target; this.emit('learning', target); }
  cancelLearn() { this.learn = null; this.emit('learning', null); }
  clearMappings() { this.map = {}; storage.set('orbit29.midimap', this.map); }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}

const sameTarget = (a, b) => a.kind === b.kind && a.id === b.id;
