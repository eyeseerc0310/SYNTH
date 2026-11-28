// midi.ts — USB MIDI keyboards through the Web MIDI API (Chrome, Edge).
//
// A MIDI message is 1–3 bytes. The first ("status") byte says what happened
// and on which channel: high 4 bits = type, low 4 bits = channel.
//   0x90 note on  (note, velocity — velocity 0 means note off)
//   0x80 note off (note, velocity)
//   0xB0 control change (number, value 0–127): CC64 = sustain pedal
//   0xE0 pitch bend: two 7-bit bytes → 0…16383, centre 8192

import { local } from '../state';
import type { NoteRouter } from './router';

export type MidiStatus = 'idle' | 'ok' | 'unsupported' | 'denied';

export class Midi extends EventTarget {
  status: MidiStatus;
  private access: MIDIAccess | null = null;
  device: string = local.get('orbit.midiDevice', 'all');
  onBend: ((v: number) => void) | null = null;
  onSustain: ((on: boolean) => void) | null = null;
  onActivity: (() => void) | null = null;

  constructor(private router: NoteRouter) {
    super();
    this.status = 'requestMIDIAccess' in navigator ? 'idle' : 'unsupported';
  }

  get supported(): boolean { return this.status !== 'unsupported'; }

  async init(): Promise<void> {
    if (this.status !== 'idle') return;
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.status = 'ok';
    } catch {
      this.status = 'denied';
      this.emit();
      return;
    }
    this.access.onstatechange = e => {
      const port = (e as MIDIConnectionEvent).port;
      // an unplugged keyboard can't send its note-offs: let its notes go
      if (port && port.type === 'input' && port.state === 'disconnected') this.router.releaseSource(`midi:${port.id}:`);
      this.bind();
      this.emit();
    };
    this.bind();
    this.emit();
  }

  inputs(): MIDIInput[] { return this.access ? [...this.access.inputs.values()] : []; }

  /** Pick a device by id, or 'all'. */
  select(id: string): void {
    this.device = id;
    local.set('orbit.midiDevice', id);
    this.bind();
    this.emit();
  }

  private bind(): void {
    for (const input of this.inputs()) {
      const on = this.device === 'all' || this.device === input.id;
      input.onmidimessage = on ? e => this.handle(e.data!, input.id) : null;
      if (!on) this.router.releaseSource(`midi:${input.id}:`);
    }
  }

  private handle(d: Uint8Array, port: string): void {
    const type = d[0] & 0xf0;
    if (type < 0x80 || type > 0xe0) return; // clock, sysex …
    this.onActivity?.();
    const src = `midi:${port}:${d[1]}`;
    if (type === 0x90 && d[2] > 0) this.router.on(d[1], d[2] / 127, src);
    else if (type === 0x80 || type === 0x90) this.router.off(d[1], src);
    else if (type === 0xe0) {
      const v = ((d[2] << 7) | d[1]) - 8192;
      this.onBend?.(v / (v < 0 ? 8192 : 8191));
    } else if (type === 0xb0) {
      if (d[1] === 64) this.onSustain?.(d[2] >= 64);
      else if (d[1] === 120 || d[1] === 123) this.router.releaseSource(`midi:${port}:`); // all notes off
    }
  }

  private emit(): void { this.dispatchEvent(new Event('change')); }
}
