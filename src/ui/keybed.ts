// keybed.ts — the piano keybed (KEYS mode): 29 keys, C to E, staggered.
//
// Pointer events cover mouse, pen and touch. Each finger (pointerId) is
// tracked on its own, so chords and slides work, and the note a finger
// started is remembered — changing octave mid-press can't strand a note.
// Velocity comes from where you press: nearer the front edge is louder.
// On a drum track each key is a pad (labelled), repeating after 16 keys.

import { h } from './dom';
import { isBlack, letterFor } from '../input/keymap';

export interface NoteSink {
  on(note: number, vel: number, src: string): void;
  off(note: number, src: string): void;
}

export class Keybed {
  readonly el: HTMLElement;
  private keys: HTMLElement[] = [];

  constructor(private sink: NoteSink, private base: () => number, count = 29) {
    this.el = h('div', 'keys-mode keybed-wrap');
    const bed = h('div', 'keybed');
    this.el.appendChild(bed);
    let naturals = 0;
    for (let i = 0; i < count; i++) if (!isBlack(i)) naturals++;
    bed.style.setProperty('--naturals', String(naturals));
    let pos = 0;
    for (let i = 0; i < count; i++) {
      const black = isBlack(i);
      const k = h('div', `key ${black ? 'black' : 'white'}`);
      k.dataset.i = String(i);
      // a white key takes the next slot; a black key sits on the line before it
      k.style.setProperty('--pos', String(black ? pos : pos++));
      k.innerHTML = `<span class="key-glow"></span><span class="key-drum"></span><span class="key-letter">${letterFor(i)}</span>${i % 12 === 0 ? '<span class="key-c"></span>' : ''}`;
      bed.appendChild(k);
      this.keys.push(k);
    }
    this.bind(bed);
    this.label();
  }

  /** Mark each C with its octave (C3, C4 …). */
  label(): void {
    this.keys.forEach((k, i) => {
      const c = k.querySelector('.key-c');
      if (c) c.textContent = `C${Math.floor((this.base() + i) / 12) - 1}`;
    });
  }

  /** Drum names on the keys (a drum track), or null for notes. */
  setDrums(names: string[] | null): void {
    this.el.classList.toggle('drums', !!names);
    this.keys.forEach((k, i) => { k.querySelector('.key-drum')!.textContent = names ? names[i % names.length] : ''; });
    this.label();
  }

  private keyAt(x: number, y: number): number | null {
    const hit = document.elementFromPoint(x, y)?.closest('.key') as HTMLElement | null;
    return hit && this.el.contains(hit) ? Number(hit.dataset.i) : null;
  }

  private velocityAt(i: number, y: number): number {
    const r = this.keys[i].getBoundingClientRect();
    return 0.4 + 0.6 * Math.min(1, Math.max(0, (y - r.top) / r.height));
  }

  private bind(bed: HTMLElement): void {
    const fingers = new Map<number, { i: number; note: number }>();
    const src = (id: number) => `key:${id}`;
    const press = (id: number, i: number, y: number) => {
      const note = this.base() + i;
      fingers.set(id, { i, note });
      this.sink.on(note, this.velocityAt(i, y), src(id));
    };
    const release = (id: number) => {
      const f = fingers.get(id);
      if (!f) return;
      fingers.delete(id);
      this.sink.off(f.note, src(id));
    };
    bed.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      bed.setPointerCapture(e.pointerId);
      const i = this.keyAt(e.clientX, e.clientY);
      if (i != null) press(e.pointerId, i, e.clientY);
    });
    bed.addEventListener('pointermove', e => {
      if (!fingers.has(e.pointerId)) return;
      const i = this.keyAt(e.clientX, e.clientY);
      if (fingers.get(e.pointerId)!.i === i) return;
      release(e.pointerId);
      if (i != null) press(e.pointerId, i, e.clientY);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      bed.addEventListener(type, e => release(e.pointerId));
    }
    bed.addEventListener('contextmenu', e => e.preventDefault());
  }

  /** Show which keys are held (pressed in) and which are sounding (glow). */
  refresh(held: Set<number>, sounding: Set<number>): void {
    const base = this.base();
    this.keys.forEach((k, i) => {
      const n = base + i;
      k.classList.toggle('down', held.has(n));
      k.classList.toggle('lit', sounding.has(n) || held.has(n));
    });
  }
}
