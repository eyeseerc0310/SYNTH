// knob.js — a chunky endless-encoder knob with an LED ring.
//
// Drag up/down (or scroll) to turn; hold Shift for fine steps; double-click
// resets; right-click or long-press starts MIDI Learn; a click without moving
// "presses" the knob (used by actions in PRESET mode).
// The cap spins freely like an endless encoder; the LED ring shows the value.
// The knob only reports pixels moved; the panel decides what that means.

const DOTS = 15;
const ARC = 270; // degrees covered by the LED ring

export class Knob {
  constructor(parent, { index, color, onTurn, onReset, onPress, onLearn, onGrab }) {
    this.angle = 0;
    const el = (this.el = document.createElement('div'));
    el.className = 'knob';
    el.style.setProperty('--cap', `var(--${color})`);
    el.style.setProperty('--glow', `var(--${color}-glow)`);
    el.setAttribute('role', 'slider');
    el.setAttribute('tabindex', '-1');
    el.setAttribute('aria-label', `Knob ${index + 1}`);
    const dots = Array.from({ length: DOTS }, (_, i) => {
      const a = -ARC / 2 + (ARC / (DOTS - 1)) * i;
      return `<i style="--a:${a}deg"></i>`;
    }).join('');
    el.innerHTML = `
      <div class="ring">${dots}</div>
      <div class="knob-skirt"><div class="knob-cap"><span class="knob-tick"></span></div></div>
      <span class="knob-num">${index + 1}</span>`;
    parent.appendChild(el);
    this.dots = [...el.querySelectorAll('.ring i')];
    this.cap = el.querySelector('.knob-cap');

    let start = null;
    let longPress = null;
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      start = { y: e.clientY, last: e.clientY, moved: false, id: e.pointerId };
      el.classList.add('grab');
      onGrab?.();
      if (e.pointerType !== 'mouse') {
        longPress = setTimeout(() => {
          if (start && !start.moved) { start = null; el.classList.remove('grab'); onLearn?.(); }
        }, 650);
      }
    });
    el.addEventListener('pointermove', e => {
      if (!start || e.pointerId !== start.id) return;
      const dy = start.last - e.clientY;
      start.last = e.clientY;
      if (!start.moved && Math.abs(start.y - e.clientY) < 3) return;
      start.moved = true;
      clearTimeout(longPress);
      this.spin(dy);
      onTurn?.(dy, e.shiftKey);
    });
    const end = e => {
      if (!start || e.pointerId !== start.id) return;
      clearTimeout(longPress);
      const clicked = !start.moved && e.type === 'pointerup';
      start = null;
      el.classList.remove('grab');
      if (clicked) onPress?.();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('dblclick', e => { e.preventDefault(); onReset?.(); });
    el.addEventListener('contextmenu', e => { e.preventDefault(); onLearn?.(); });
    el.addEventListener('wheel', e => {
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const dy = -px * 0.25;
      this.spin(dy);
      onTurn?.(dy, e.shiftKey);
    }, { passive: false });
  }

  spin(dy) {
    this.angle += dy * 1.6;
    this.cap.style.transform = `rotate(${this.angle}deg)`;
  }

  /**
   * Show a value. norm is 0..1 (or null when the knob does nothing);
   * bipolar params light from the centre; discrete ones light a single dot.
   */
  render({ norm, bipolar = false, single = false, learn = false, action = false }) {
    const off = norm == null;
    this.el.classList.toggle('idle', off && !action);
    this.el.classList.toggle('learn', learn);
    this.el.classList.toggle('action', action);
    const lit = off ? -1 : norm * (DOTS - 1);
    const mid = (DOTS - 1) / 2;
    this.dots.forEach((d, i) => {
      let on;
      if (off) on = action && i === Math.round(mid);
      else if (single) on = Math.round(lit) === i;
      else if (bipolar) on = (i >= mid && i <= lit + 0.5) || (i <= mid && i >= lit - 0.5);
      else on = i <= lit + 0.5 && !(norm === 0 && i > 0);
      d.classList.toggle('on', on);
    });
  }
}
