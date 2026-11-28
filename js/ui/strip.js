// strip.js — horizontal touch strips for pitch bend and modulation.
//
// BEND is −1…+1 and springs back to the centre when you let go.
// MOD is 0…1 and stays where you leave it.

export class Strip {
  constructor(el, { bipolar, spring, onChange }) {
    this.el = el;
    this.bipolar = bipolar;
    this.spring = spring;
    this.onChange = onChange;
    this.value = 0;
    this.thumb = el.querySelector('.strip-thumb');
    this.fill = el.querySelector('.strip-fill');
    let id = null;
    const fromX = x => {
      const r = el.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (x - r.left) / r.width)); // 0 left … 1 right
      return bipolar ? f * 2 - 1 : f;
    };
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      id = e.pointerId;
      el.setPointerCapture(id);
      el.classList.add('touch');
      this.set(fromX(e.clientX), true);
    });
    el.addEventListener('pointermove', e => { if (e.pointerId === id) this.set(fromX(e.clientX), true); });
    const end = e => {
      if (e.pointerId !== id) return;
      id = null;
      el.classList.remove('touch');
      if (spring) this.set(0, true, true);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    this.render();
  }

  set(v, notify = false, slow = false) {
    this.value = v;
    this.el.classList.toggle('springing', slow);
    this.render();
    if (notify) this.onChange?.(v, slow);
  }

  render() {
    const pos = this.bipolar ? (this.value + 1) / 2 : this.value; // 0..1 from the left
    this.thumb.style.left = `${pos * 100}%`;
    const a = this.bipolar ? Math.min(0.5, pos) : 0;
    const b = this.bipolar ? Math.max(0.5, pos) : pos;
    this.fill.style.left = `${a * 100}%`;
    this.fill.style.width = `${(b - a) * 100}%`;
  }
}
