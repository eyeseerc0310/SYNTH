// controls.ts — the screen's controls, one style each.
//
//   tile(label, value, …)   a card with a small label and the current value
//   slider(…)               drag anywhere or tap to jump; double-tap resets;
//                           a bubble shows the value while dragging
//   choice(…)               a row of big buttons, one selected (orange)
//   toggle(…)               an on/off switch
// All use pointer events with pointer capture, so a finger, a pen and a mouse
// behave the same and a drag keeps working when it leaves the control.

import { button, clamp, h } from './dom';

export interface Control { el: HTMLElement; update(): void }

/** Calls fn when two taps land close together in time and space. */
export function doubleTap(fn: () => void): (e: PointerEvent) => void {
  let last = 0, lx = 0, ly = 0;
  return e => {
    const now = performance.now();
    const dbl = now - last < 320 && Math.hypot(e.clientX - lx, e.clientY - ly) < 30;
    last = dbl ? 0 : now;
    lx = e.clientX; ly = e.clientY;
    if (dbl) fn();
  };
}

export function slider(o: { get(): number; set(n: number): void; format(): string; reset(): void; label: string }): Control {
  const el = h('div', 'slider', '<i class="rail"></i><i class="fill"></i><i class="thumb"><b class="bubble"></b></i>');
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', o.label);
  el.tabIndex = 0;
  const fill = el.querySelector<HTMLElement>('.fill')!;
  const thumb = el.querySelector<HTMLElement>('.thumb')!;
  const bubble = el.querySelector<HTMLElement>('.bubble')!;
  const tap = doubleTap(() => { o.reset(); update(); });
  let drag: { id: number; x: number; moved: boolean } | null = null;
  const fromX = (x: number) => {
    const r = el.getBoundingClientRect();
    return clamp((x - r.left) / r.width);
  };
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    el.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, moved: false };
    el.classList.add('drag');
    o.set(fromX(e.clientX));
    update();
  });
  el.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (Math.abs(e.clientX - drag.x) > 4) drag.moved = true;
    o.set(fromX(e.clientX));
    update();
  });
  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.moved;
    drag = null;
    el.classList.remove('drag');
    if (!moved && e.type === 'pointerup') tap(e);
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(t, end);
  el.addEventListener('keydown', e => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.02 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.02 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    o.set(clamp(o.get() + step));
    update();
  });
  function update(): void {
    const n = clamp(o.get());
    fill.style.width = `calc(${n * 100}% + 4px)`;
    thumb.style.left = `${n * 100}%`;
    const text = o.format();
    if (bubble.textContent !== text) bubble.textContent = text;
    el.setAttribute('aria-valuetext', text);
  }
  return { el, update };
}

export function choice(o: { options: { label: string; icon?: string }[]; get(): number; set(i: number): void; cls?: string }): Control {
  const el = h('div', `choice ${o.cls ?? ''}`);
  el.setAttribute('role', 'radiogroup');
  const buttons = o.options.map((opt, i) => {
    const b = button('', opt.icon ? `${opt.icon}<span class="sr">${opt.label}</span>` : opt.label, () => { o.set(i); update(); }, opt.label);
    b.setAttribute('role', 'radio');
    el.appendChild(b);
    return b;
  });
  function update(): void {
    const v = o.get();
    buttons.forEach((b, i) => { b.classList.toggle('on', i === v); b.setAttribute('aria-checked', String(i === v)); });
  }
  return { el, update };
}

/** A switch. `states` = [text when off, text when on] replaces the fixed label. */
export function toggle(o: { label: string; states?: [string, string]; get(): boolean; set(on: boolean): void }): Control {
  const el = button('toggle', `<span class="sw"></span><span>${o.label}</span>`, () => { o.set(!o.get()); update(); }, o.label);
  el.setAttribute('role', 'switch');
  const text = el.lastElementChild as HTMLElement;
  function update(): void {
    const on = o.get();
    el.classList.toggle('on', on);
    el.setAttribute('aria-checked', String(on));
    if (o.states) text.textContent = o.states[on ? 1 : 0];
  }
  return { el, update };
}

/** A card: small label + live value on top, controls below. */
export function tile(label: string, value: (() => string) | null, ...children: HTMLElement[]): Control {
  const el = h('section', 'tile');
  const head = h('div', 'tile-head', `<span class="tile-label">${label}</span>`);
  const val = h('span', 'tile-value');
  if (value) head.appendChild(val);
  el.append(head, ...children);
  return { el, update: () => { if (value) { const t = value(); if (val.textContent !== t) val.textContent = t; } } };
}
