// knob.js — a weighty monochrome knob with a printed scale.
//
// Drag up/down (or scroll) to turn; hold Shift for fine steps; double-click
// (or double-tap) resets; long-press or right-click opens the knob's menu.
// The pointer line shows the value: −135° (min) to +135° (max).
// The knob only reports how far it moved; the knob bank decides what that does.

const TICKS = 11;

export class Knob {
  constructor(parent, { index, accent, onTurn, onReset, onMenu, onGrab }) {
    const el = (this.el = document.createElement('div'));
    el.className = 'knob' + (accent ? ' accent' : '');
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', `Knob ${index + 1}`);
    const ticks = Array.from({ length: TICKS }, (_, i) => `<i style="--a:${-135 + (270 / (TICKS - 1)) * i}deg"></i>`).join('');
    el.innerHTML = `
      <div class="knob-scale">${ticks}</div>
      <div class="knob-body"><div class="knob-cap"><span class="knob-line"></span></div></div>
      <span class="knob-label"></span>`;
    parent.appendChild(el);
    this.cap = el.querySelector('.knob-cap');
    this.labelEl = el.querySelector('.knob-label');

    let drag = null;
    let press = null;
    let lastTap = 0;
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, y: e.clientY, last: e.clientY, moved: false };
      el.classList.add('grab');
      onGrab?.();
      press = setTimeout(() => {
        if (drag && !drag.moved) { drag = null; el.classList.remove('grab'); onMenu?.(); }
      }, 550);
    });
    el.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = drag.last - e.clientY;
      drag.last = e.clientY;
      if (!drag.moved && Math.abs(drag.y - e.clientY) < 3) return;
      drag.moved = true;
      clearTimeout(press);
      onTurn?.(dy, e.shiftKey);
    });
    const end = e => {
      clearTimeout(press);
      if (!drag || e.pointerId !== drag.id) return;
      const tapped = !drag.moved && e.type === 'pointerup';
      drag = null;
      el.classList.remove('grab');
      if (!tapped) return;
      // double tap / double click → reset
      const now = performance.now();
      if (now - lastTap < 320) { lastTap = 0; onReset?.(); } else lastTap = now;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('contextmenu', e => { e.preventDefault(); onMenu?.(); });
    el.addEventListener('wheel', e => {
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      onTurn?.(-px * 0.25, e.shiftKey);
    }, { passive: false });
  }

  render(norm, label, { learn = false } = {}) {
    this.cap.style.transform = `rotate(${-135 + norm * 270}deg)`;
    if (this.labelEl.textContent !== label) this.labelEl.textContent = label;
    this.el.setAttribute('aria-valuenow', Math.round(norm * 100));
    this.el.classList.toggle('learn', learn);
  }
}
