// keybed.js — the 29-key staggered keybed (C to E, two octaves and a third).
//
// Mouse and touch both use pointer events. Each finger (pointerId) is
// tracked on its own, so chords and glissandos work, and sliding a finger
// across the keys moves the note. The note a finger started is remembered,
// so changing octave mid-press can't strand a note.
// Velocity comes from where you press: nearer the front edge = louder.

import { keyLabels } from '../input/keyboard.js';

const IS_SHARP = [false, true, false, true, false, false, true, false, true, false, true, false];

export class Keybed {
  constructor(el, { router, baseNote, count = 29 }) {
    this.el = el;
    this.router = router;
    this.baseNote = baseNote;
    this.count = count;
    this.keys = [];
    this.build();
    this.bindPointers();
    router.addEventListener('change', () => this.refresh());
  }

  build() {
    const labels = keyLabels();
    let naturals = 0;
    for (let i = 0; i < this.count; i++) if (!IS_SHARP[i % 12]) naturals++;
    this.el.style.setProperty('--naturals', naturals);
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      const sharp = IS_SHARP[i % 12];
      const k = document.createElement('div');
      k.className = 'key ' + (sharp ? 'sharp' : 'natural');
      k.dataset.i = i;
      // naturals are laid out in order; a sharp sits on the line between
      // the natural before it and the next one
      k.style.setProperty('--pos', sharp ? n : n++);
      k.innerHTML = `<span class="key-face"></span><span class="key-letter">${labels[i]}</span>`;
      this.el.appendChild(k);
      this.keys.push(k);
    }
  }

  keyAt(x, y) {
    const hit = document.elementFromPoint(x, y);
    const k = hit && hit.closest('.key');
    return k && this.el.contains(k) ? Number(k.dataset.i) : null;
  }

  velocityAt(i, y) {
    const r = this.keys[i].getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (y - r.top) / r.height));
    return 0.35 + 0.65 * f;
  }

  bindPointers() {
    const fingers = new Map(); // pointerId → { i, note }
    const src = id => 'ptr:' + id;
    const press = (id, i, y) => {
      const note = this.baseNote() + i;
      fingers.set(id, { i, note });
      this.router.on(note, this.velocityAt(i, y), src(id));
    };
    const release = id => {
      const f = fingers.get(id);
      if (!f) return;
      fingers.delete(id);
      this.router.off(f.note, src(id));
    };
    this.el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      this.el.setPointerCapture(e.pointerId);
      const i = this.keyAt(e.clientX, e.clientY);
      if (i != null) press(e.pointerId, i, e.clientY);
    });
    this.el.addEventListener('pointermove', e => {
      if (!fingers.has(e.pointerId) && !(e.buttons & 1)) return;
      const i = this.keyAt(e.clientX, e.clientY);
      const f = fingers.get(e.pointerId);
      if (f && f.i === i) return;
      release(e.pointerId);
      if (i != null && (e.buttons & 1 || e.pointerType !== 'mouse')) press(e.pointerId, i, e.clientY);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.el.addEventListener(type, e => release(e.pointerId));
    }
    this.el.addEventListener('contextmenu', e => e.preventDefault());
  }

  /** Depress keys held from any source; glow ones sounding (incl. the arp). */
  refresh(sounding = null) {
    const base = this.baseNote();
    const r = this.router;
    for (let i = 0; i < this.count; i++) {
      const note = base + i;
      const down = r.pressed.has(note);
      const held = r.sustained.has(note);
      const k = this.keys[i];
      k.classList.toggle('down', down);
      k.classList.toggle('held', held && !down);
      if (sounding) k.classList.toggle('glow', down || held || sounding.has(note));
    }
  }
}
