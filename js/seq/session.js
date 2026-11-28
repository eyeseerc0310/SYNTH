// session.js — the 8 tracks, their instruments, and what's selected.
//
// Each track has:
//   kind     'synth' or 'drums'
//   store    its own sound parameters (a Store), so every track has its own sound
//   preset   the sound it was loaded from (name for the screen), or kit id
//   bars     loop length: 1, 2, 4, 8 or 16 bars
//   events   recorded notes: { t (beats from loop start), note, vel, dur (beats) }
//   volume, mute, solo, scale + root (what the pads play on a synth track)
//   inst     the playing instrument (SynthEngine or DrumMachine), once the
//            audio has started
//
// `active` is a stand-in store that always points at the selected track, so
// the screen, the knobs and the presets work on "the current track" without
// knowing about tracks. Switching tracks sends '*' to its listeners ("refresh
// everything").
//
// The session saves itself to localStorage as you work, and can be turned
// into a "song" (JSON) and back.

import { Store, storage } from '../store.js';
import { PARAMS, clampParam } from '../params.js';
import { SynthEngine } from '../audio/engine.js';
import { DrumMachine, KITS } from '../audio/drums.js';
import { BUILTIN, migrate } from '../presets.js';

export const BAR_CHOICES = [1, 2, 4, 8, 16];
export const SCALES = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  'Pent. maj': [0, 2, 4, 7, 9],
  'Pent. min': [0, 3, 5, 7, 10],
  Blues: [0, 3, 5, 6, 7, 10],
  Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Bus settings for a drum track (it uses the same knobs: FILTER, RESO, SPACE, DRIVE).
const DRUM_SOUND = { cutoff: 18000, resonance: 0, tape: 0.12, drive: 0, chorus: 0, delayMix: 0, delayFb: 0.3, reverb: 0.08, reverbSize: 0.3, volume: 0.8 };

const DEFAULT_TRACKS = [
  { kind: 'synth', preset: 'Init', bars: 2 },
  { kind: 'drums', kit: '808', bars: 1 },
  { kind: 'synth', preset: 'Funk Bass', bars: 2 },
  { kind: 'synth', preset: 'Electric Keys', bars: 4 },
  { kind: 'synth', preset: 'Cosmic Pad', bars: 4 },
  { kind: 'synth', preset: 'Space Lead', bars: 2 },
  { kind: 'synth', preset: 'Glass Pluck', bars: 1 },
  { kind: 'drums', kit: 'lofi', bars: 1 },
];

const KEY = 'orbit29.session';

export class Session extends EventTarget {
  constructor(core) {
    super();
    this.core = core;
    this.bpm = 110;
    this.sel = 0;
    this.metro = false;
    this.countIn = true;
    this.quantise = 2;   // 0 off, 1 = 1/8, 2 = 1/16
    this.tracks = DEFAULT_TRACKS.map((d, i) => this.makeTrack(i, d));
    this.active = activeStore(this);
    const saved = storage.get(KEY, null);
    if (saved) { try { this.restore(saved, false); } catch { /* start fresh */ } }
  }

  get selected() { return this.tracks[this.sel]; }

  makeTrack(i, d) {
    const store = new Store();
    const t = {
      id: i, kind: d.kind, store, bars: d.bars ?? 1, events: d.events ?? [],
      volume: d.volume ?? 0.8, mute: !!d.mute, solo: !!d.solo,
      scale: d.scale ?? 'Minor', root: d.root ?? 0,
      kit: d.kit ?? '808', preset: null, inst: null, gain: null, passes: [], lastHit: 0,
    };
    if (t.kind === 'drums') {
      store.load(d.params ?? DRUM_SOUND, { history: false });
      t.preset = { name: KITS[t.kit].name, kit: t.kit, builtin: true, category: 'KITS' };
    } else {
      const b = BUILTIN.find(p => p.name === d.preset);
      const params = d.params ?? (b ? migrate(b) : {});
      store.load(params, { history: false });
      t.preset = b && !d.params ? { ...b, builtin: true } : { name: d.preset ?? 'Init', params, builtin: !!b, category: d.category ?? 'USER' };
    }
    store.set('bpm', this.bpm ?? 110, { history: false });
    return t;
  }

  // ---------- audio ----------

  /** Build every track's instrument (after the audio has started). */
  build() {
    for (const t of this.tracks) this.buildTrack(t);
    this.updateMix();
  }

  buildTrack(t) {
    const ctx = this.core.ctx;
    if (!ctx) return;
    if (!t.gain) { t.gain = ctx.createGain(); t.gain.connect(this.core.mix); }
    t.inst?.dispose();
    t.inst = t.kind === 'drums'
      ? new DrumMachine(this.core, t.store, t.kit, t.gain)
      : new SynthEngine(this.core, t.store, t.gain);
  }

  /** Mute / solo / volume → each track's gain. */
  updateMix() {
    const anySolo = this.tracks.some(t => t.solo);
    for (const t of this.tracks) {
      if (!t.gain) continue;
      const on = anySolo ? t.solo : !t.mute;
      const v = on ? Math.pow(t.volume, 2) * 1.25 : 0;
      t.gain.gain.setTargetAtTime(v, this.core.now, 0.02);
    }
    this.changed();
  }

  audible(t) {
    const anySolo = this.tracks.some(x => x.solo);
    return anySolo ? t.solo : !t.mute;
  }

  // ---------- selection & instruments ----------

  select(i) {
    if (i === this.sel || !this.tracks[i]) return;
    this.dispatchEvent(new Event('beforeselect'));
    this.sel = i;
    this.active.emit('*');
    this.dispatchEvent(new Event('select'));
    this.changed();
  }

  /** Put a synth preset on the selected track. */
  loadSound(preset) {
    const t = this.selected;
    if (t.kind !== 'synth') {
      t.kind = 'synth';
      this.buildTrack(t);
      this.updateMix();
    }
    t.store.load(migrate(preset));
    t.store.set('bpm', this.bpm, { history: false });
    t.preset = preset;
    this.active.emit('*');
    this.changed();
  }

  /** Put a drum kit on the selected track. */
  loadKit(kitId) {
    const t = this.selected;
    t.kit = kitId;
    t.preset = { name: KITS[kitId].name, kit: kitId, builtin: true, category: 'KITS' };
    if (t.kind !== 'drums') {
      t.kind = 'drums';
      t.store.load(DRUM_SOUND, { history: false });
      t.store.set('bpm', this.bpm, { history: false });
      this.buildTrack(t);
      this.updateMix();
    } else {
      t.inst?.setKit(kitId);
    }
    this.active.emit('*');
    this.changed();
  }

  setBpm(v) {
    this.bpm = Math.round(Math.min(240, Math.max(40, v)));
    // every track's LFO sync / delay sync / arp follow the session tempo
    for (const t of this.tracks) t.store.set('bpm', this.bpm, { history: false });
    this.dispatchEvent(new Event('bpm'));
    this.changed();
  }

  // ---------- saving ----------

  serialize() {
    return {
      format: 'orbit29-song', version: 1,
      bpm: this.bpm, metro: this.metro, countIn: this.countIn, quantise: this.quantise, selected: this.sel,
      tracks: this.tracks.map(t => ({
        kind: t.kind, preset: t.preset?.name, category: t.preset?.category, kit: t.kit,
        params: t.store.snapshot(), bars: t.bars, volume: t.volume, mute: t.mute, solo: t.solo,
        scale: t.scale, root: t.root,
        events: t.events.map(e => ({ t: +e.t.toFixed(4), note: e.note, vel: +e.vel.toFixed(3), dur: +e.dur.toFixed(4) })),
      })),
    };
  }

  /** Load a song (or the autosaved session). */
  restore(data, rebuild = true) {
    if (!data || !Array.isArray(data.tracks)) throw new Error('not a song');
    this.bpm = Math.round(Math.min(240, Math.max(40, data.bpm ?? 110)));
    this.metro = !!data.metro;
    this.countIn = data.countIn ?? true;
    this.quantise = [0, 1, 2].includes(data.quantise) ? data.quantise : 2;
    const old = this.tracks;
    this.tracks = Array.from({ length: 8 }, (_, i) => {
      const d = data.tracks[i] ?? DEFAULT_TRACKS[i];
      const kit = KITS[d.kit] ? d.kit : '808';
      const params = {};
      for (const id in d.params ?? {}) if (PARAMS[id] && !PARAMS[id].ui) params[id] = clampParam(PARAMS[id], d.params[id]);
      const t = this.makeTrack(i, {
        kind: d.kind === 'drums' ? 'drums' : 'synth', preset: d.preset, category: d.category, kit,
        params: d.params ? { ...params, ...(d.kind === 'drums' ? {} : {}) } : undefined,
        bars: BAR_CHOICES.includes(d.bars) ? d.bars : 1, volume: d.volume, mute: d.mute, solo: d.solo,
        scale: SCALES[d.scale] ? d.scale : 'Minor', root: Number.isInteger(d.root) ? d.root : 0,
        events: (d.events ?? []).filter(e => Number.isFinite(e.t) && Number.isFinite(e.note)).map(e => ({
          t: Math.max(0, e.t), note: Math.round(e.note), vel: Math.min(1, Math.max(0.05, e.vel ?? 0.8)), dur: Math.max(0.02, e.dur ?? 0.25),
        })),
      });
      if (d.params && d.kind !== 'drums') t.preset = { name: d.preset ?? 'Sound', params, builtin: false, category: d.category ?? 'USER' };
      return t;
    });
    this.sel = Math.min(7, Math.max(0, data.selected ?? 0));
    if (rebuild && this.core.ctx) {
      for (const t of old) { t.inst?.dispose(); t.gain?.disconnect(); }
      this.build();
    }
    this.active.emit('*');
    this.dispatchEvent(new Event('select'));
    this.changed();
  }

  /** Start again: default tracks, nothing recorded. */
  reset() {
    this.restore({ bpm: 110, tracks: DEFAULT_TRACKS });
  }

  /** Something changed: tell the screen, and autosave a moment later. */
  changed() {
    this.dispatchEvent(new Event('change'));
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => storage.set(KEY, this.serialize()), 800);
  }
}

/** A store-shaped object that always talks to the selected track's store. */
function activeStore(session) {
  const subs = new Set();
  const forward = track => track.store.on((id, v) => { if (session.selected === track) for (const fn of subs) fn(id, v); });
  const hooked = new WeakSet();
  const hook = () => { for (const t of session.tracks) if (!hooked.has(t.store)) { hooked.add(t.store); forward(t); } };
  return {
    get p() { hook(); return session.selected.store.p; },
    get undoStack() { return session.selected.store.undoStack; },
    get redoStack() { return session.selected.store.redoStack; },
    on(fn) { hook(); subs.add(fn); return () => subs.delete(fn); },
    emit(id) { hook(); for (const fn of subs) fn(id); },
    set: (id, v, o) => session.selected.store.set(id, v, o),
    load: (values, o) => session.selected.store.load(values, o),
    snapshot: () => session.selected.store.snapshot(),
    undo: () => session.selected.store.undo(),
    redo: () => session.selected.store.redo(),
    checkpoint: f => session.selected.store.checkpoint(f),
  };
}
