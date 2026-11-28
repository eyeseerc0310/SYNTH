// groove.ts — GROOVE mode: two rows of note keys, 16 step buttons, 4 bar buttons.
//
//   [ C4 C#4 D4 … B4 ]   upper octave
//   [ C3 C#3 D3 … B3 ]   lower octave        (on a drum track: the kit's pads)
//   [ 1 2 3 4 | 5 6 7 8 | 9 … 16 ]  [ bar 1 ][ bar 2 ][ bar 3 ][ bar 4 ]
//
// The keys play like the keybed (multi-touch, slide between keys). The steps
// are one bar of 16th notes; the bar buttons pick which bar the steps show
// and preview each bar's hits. (Steps and bars come alive in build step 5.)

import { h } from './dom';
import { isBlack, letterFor, noteName } from '../input/keymap';
import type { NoteSink } from './keybed';

export class Groove {
  readonly el: HTMLElement;
  readonly keys: HTMLButtonElement[] = [];
  readonly steps: HTMLButtonElement[] = [];
  readonly bars: HTMLButtonElement[] = [];
  private labels: string[] | null = null;

  onStep: ((i: number) => void) | null = null;
  onBar: ((i: number) => void) | null = null;

  constructor(private sink: NoteSink, private base: () => number) {
    this.el = h('div', 'groove');
    // upper row first (higher notes on top), each row one octave
    for (const row of [1, 0]) {
      const r = h('div', 'gkeys');
      for (let k = 0; k < 12; k++) {
        const i = row * 12 + k;
        const b = h('button', `gkey ${isBlack(k) ? 'black' : 'white'}`, '<span class="gk-name"></span><span class="gk-letter"></span>');
        b.type = 'button';
        b.dataset.i = String(i);
        r.appendChild(b);
        this.keys[i] = b;
      }
      this.el.appendChild(r);
      this.bindKeys(r);
    }
    const seqrow = h('div', 'seqrow');
    const wrap = h('div', 'steps-wrap');
    for (let g = 0; g < 4; g++) {
      const group = h('div', 'steps-group');
      for (let s = 0; s < 4; s++) {
        const i = g * 4 + s;
        const b = h('button', 'step', `<span class="step-num">${i + 1}</span>`);
        b.type = 'button';
        b.setAttribute('aria-label', `Step ${i + 1}`);
        b.addEventListener('pointerdown', e => { e.preventDefault(); b.classList.add('down'); this.onStep?.(i); });
        for (const t of ['pointerup', 'pointerleave', 'pointercancel'] as const) b.addEventListener(t, () => b.classList.remove('down'));
        group.appendChild(b);
        this.steps.push(b);
      }
      wrap.appendChild(group);
    }
    const bars = h('div', 'bars');
    for (let i = 0; i < 4; i++) {
      const b = h('button', 'bar', `<span class="bar-num">BAR ${i + 1}</span><span class="bar-mini">${'<i></i>'.repeat(16)}</span>`);
      b.type = 'button';
      b.addEventListener('click', () => this.onBar?.(i));
      bars.appendChild(b);
      this.bars.push(b);
    }
    seqrow.append(wrap, bars);
    this.el.appendChild(seqrow);
    this.label();
  }

  /** Note names on the keys, or drum names on a drum track (labels = 24 names). */
  setLabels(labels: string[] | null): void {
    this.labels = labels;
    this.label();
  }

  label(): void {
    this.keys.forEach((b, i) => {
      b.querySelector('.gk-name')!.textContent = this.labels ? (this.labels[i] ?? '') : noteName(this.base() + i);
      b.querySelector('.gk-letter')!.textContent = letterFor(i);
    });
  }

  private keyAt(x: number, y: number): number | null {
    const hit = document.elementFromPoint(x, y)?.closest('.gkey') as HTMLElement | null;
    return hit && this.el.contains(hit) ? Number(hit.dataset.i) : null;
  }

  private bindKeys(row: HTMLElement): void {
    const fingers = new Map<number, { i: number; note: number }>();
    const press = (id: number, i: number, y: number) => {
      const note = this.base() + i;
      fingers.set(id, { i, note });
      const r = this.keys[i].getBoundingClientRect();
      // nearer the bottom edge = louder, like the keybed
      this.sink.on(note, 0.45 + 0.55 * Math.min(1, Math.max(0, (y - r.top) / r.height)), `gk:${id}`);
    };
    const release = (id: number) => {
      const f = fingers.get(id);
      if (!f) return;
      fingers.delete(id);
      this.sink.off(f.note, `gk:${id}`);
    };
    row.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      row.setPointerCapture(e.pointerId);
      const i = this.keyAt(e.clientX, e.clientY);
      if (i != null) press(e.pointerId, i, e.clientY);
    });
    row.addEventListener('pointermove', e => {
      if (!fingers.has(e.pointerId)) return;
      const i = this.keyAt(e.clientX, e.clientY);
      if (fingers.get(e.pointerId)!.i === i) return;
      release(e.pointerId);
      if (i != null) press(e.pointerId, i, e.clientY);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) row.addEventListener(type, e => release(e.pointerId));
    row.addEventListener('contextmenu', e => e.preventDefault());
  }

  refresh(held: Set<number>, sounding: Set<number>): void {
    const base = this.base();
    this.keys.forEach((k, i) => {
      const n = base + i;
      k.classList.toggle('down', held.has(n));
      k.classList.toggle('lit', sounding.has(n) || held.has(n));
    });
  }
}
