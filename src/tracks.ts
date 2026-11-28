// tracks.ts — the 8 tracks. Each is a synth or a drum kit with its own sound.
//
// A track keeps both a synth sound and a kit, and its KIND says which one
// plays (so changing a track's type later can't lose either). The instrument
// itself — the Web Audio nodes — is only built when it's first needed, so
// tracks you don't use cost nothing.
//
//   track: instrument → channel (its own level; mute/solo/meters come with
//          the mixer) → the core's mix bus

import { Arp } from './audio/arp';
import type { AudioCore } from './audio/core';
import { DrumMachine } from './audio/drums';
import { KitStore, type PadTweak } from './audio/kit-store';
import { PRESETS, type Category } from './audio/presets';
import type { Params } from './audio/params';
import { SoundStore } from './audio/store';
import { Synth } from './audio/synth';

export type TrackKind = 'synth' | 'drums';
export type Instrument = Synth | DrumMachine;
export type SoundCategory = Category | 'User';

export interface TrackData {
  kind: TrackKind;
  synth: { name: string; category: SoundCategory; params: Partial<Params> };
  kit: { name: string; kit: string; tweaks?: PadTweak[] };
}

/** A new song's tracks: drums first, then a band to play with. */
const TEMPLATE: [TrackKind, string][] = [
  ['drums', '808'],
  ['synth', 'Rubber Bass'],
  ['synth', 'Electric Keys'],
  ['synth', 'Cosmic Pad'],
  ['synth', 'Space Lead'],
  ['synth', 'Sunset Arp'],
  ['drums', 'Electro'],
  ['synth', 'Sci-Fi Sweep'],
];

export function defaultTrack(i: number): TrackData {
  const [kind, name] = TEMPLATE[i];
  const preset = PRESETS.find(p => p.name === (kind === 'synth' ? name : 'Init')) ?? PRESETS[0];
  const kit = kind === 'drums' ? name : '808';
  return {
    kind,
    synth: { name: preset.name, category: preset.category, params: { ...preset.params } },
    kit: { name: kit, kit },
  };
}

export class Track {
  kind: TrackKind;
  readonly sound = new SoundStore();
  soundName = 'Init';
  soundCategory: SoundCategory = 'Keys';
  readonly kit = new KitStore();
  kitName = '808';
  instrument: Instrument | null = null;
  readonly arp: Arp;
  private channel: GainNode | null = null;

  constructor(readonly index: number, data: TrackData, private core: AudioCore, private bpm: () => number) {
    this.kind = data.kind;
    this.load(data);
    // each synth track has its own arpeggiator, playing that track's synth
    this.arp = new Arp({
      get now() { return core.now; },
      params: () => this.sound.p,
      bpm,
      noteOn: (n, v, t) => { if (this.instrument instanceof Synth) this.instrument.noteOn(n, v, t); },
      noteOff: (n, t) => { if (this.instrument instanceof Synth) this.instrument.noteOff(n, t); },
    }, core.clockFns);
  }

  get drums(): boolean { return this.kind === 'drums'; }
  /** The name shown in the top bar. */
  get name(): string { return this.drums ? this.kitName : this.soundName; }

  load(d: TrackData): void {
    this.kind = d.kind === 'drums' ? 'drums' : 'synth';
    this.sound.load(d.synth?.params ?? {}, false);
    this.soundName = d.synth?.name ?? 'Init';
    this.soundCategory = d.synth?.category ?? 'Keys';
    this.kit.load(d.kit?.kit ?? '808', d.kit?.tweaks, false);
    this.kitName = d.kit?.name ?? this.kit.s.kit;
  }

  data(): TrackData {
    const k = this.kit.snapshot();
    return {
      kind: this.kind,
      synth: { name: this.soundName, category: this.soundCategory, params: this.sound.snapshot() },
      kit: { name: this.kitName, kit: k.kit, tweaks: k.tweaks },
    };
  }

  /** Build the instrument if it isn't there yet (needs the audio running). */
  ensure(): Instrument | null {
    if (!this.core.ready) return null;
    const ctx = this.core.ctx!;
    if (!this.channel) {
      this.channel = ctx.createGain();
      this.channel.connect(this.core.mix);
    }
    const want = this.drums ? DrumMachine : Synth;
    if (!(this.instrument instanceof want)) {
      this.instrument?.dispose();
      this.instrument = this.drums
        ? new DrumMachine(this.core, this.kit, this.channel)
        : new Synth(this.core, this.sound, this.channel, this.bpm);
    }
    return this.instrument;
  }
}
