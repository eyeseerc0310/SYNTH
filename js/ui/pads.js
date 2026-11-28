// pads.js — 16 big pads in a 4 × 4 grid (PADS mode).
//
// On a drum track each pad is one drum sound (notes 36–51, bottom-left
// first, like most pad controllers). On a synth track the pads play the
// notes of the track's scale, from its root upwards. How hard a pad is hit
// comes from where you touch it: nearer the top is louder.
// Pads light up when you hit them and when a loop plays them back.

import { DRUM_SHORT } from '../audio/drums.js';
import { SCALES, NOTE_NAMES } from '../seq/session.js';

export class Pads {
  constructor(el, { router, session, octave }) {
    this.el = el;
    this.router = router;
    this.session = session;
    this.octave = octave; // () → the keybed's octave shift
    this.pads = [];
    // grid rows top to bottom: 12–15, 8–11, 4–7, 0–3
    for (let row = 3; row >= 0; row--) {
      for (let col = 0; col < 4; col++) {
        const i = row * 4 + col;
        const p = document.createElement('div');
        p.className = 'pad';
        p.dataset.i = i;
        p.innerHTML = '<span class="pad-name"></span><span class="pad-num"></span>';
        el.appendChild(p);
        this.pads[i] = p;
      }
    }
    this.bind();
    this.label();
  }

  /** The note pad i plays on the selected track. */
  noteFor(i) {
    const t = this.session.selected;
    if (t.kind === 'drums') return 36 + i;
    const sc = SCALES[t.scale] ?? SCALES.Minor;
    const oct = Math.floor(i / sc.length);
    return 48 + 12 * this.octave() + t.root + sc[i % sc.length] + 12 * oct;
  }

  label() {
    const drums = this.session.selected.kind === 'drums';
    this.el.classList.toggle('drums', drums);
    this.pads.forEach((p, i) => {
      const n = this.noteFor(i);
      p.querySelector('.pad-name').textContent = drums ? DRUM_SHORT[i] : `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
      p.querySelector('.pad-num').textContent = String(i + 1).padStart(2, '0');
    });
  }

  bind() {
    const fingers = new Map(); // pointerId → { i, note }
    const at = (x, y) => {
      const hit = document.elementFromPoint(x, y)?.closest('.pad');
      return hit && this.el.contains(hit) ? Number(hit.dataset.i) : null;
    };
    const vel = (i, y) => {
      const r = this.pads[i].getBoundingClientRect();
      return 0.35 + 0.65 * (1 - Math.min(1, Math.max(0, (y - r.top) / r.height)));
    };
    const press = (id, i, y) => {
      const note = this.noteFor(i);
      fingers.set(id, { i, note });
      this.pads[i].classList.add('down');
      this.router.on(note, vel(i, y), 'pad:' + id);
    };
    const release = id => {
      const f = fingers.get(id);
      if (!f) return;
      fingers.delete(id);
      if (![...fingers.values()].some(o => o.i === f.i)) this.pads[f.i].classList.remove('down');
      this.router.off(f.note, 'pad:' + id);
    };
    this.el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      this.el.setPointerCapture(e.pointerId);
      const i = at(e.clientX, e.clientY);
      if (i != null) press(e.pointerId, i, e.clientY);
    });
    this.el.addEventListener('pointermove', e => {
      if (!fingers.has(e.pointerId)) return;
      const i = at(e.clientX, e.clientY);
      if (i === fingers.get(e.pointerId).i) return;
      release(e.pointerId);
      if (i != null) press(e.pointerId, i, e.clientY);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.el.addEventListener(type, e => release(e.pointerId));
    this.el.addEventListener('contextmenu', e => e.preventDefault());
  }

  /** Every frame: light pads that are sounding (live or played back). */
  frame(sounding) {
    this.pads.forEach((p, i) => p.classList.toggle('lit', sounding.has(this.noteFor(i))));
  }
}
