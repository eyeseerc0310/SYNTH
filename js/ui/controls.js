// controls.js — the main screen's small design system.
//
// One style per kind of control, used everywhere:
//   card(label, …)   a section with a small uppercase label (optional switch on the right)
//   hslider(…)       label · track · value; drag anywhere on the track or tap to
//                    jump; a bubble shows the value while dragging; double-tap resets
//   segmented(…)     a row of buttons, one selected (orange)
//   onoff(…)         an on/off switch
//   stepper(…)       − value +
//   button(…)        a plain pill or icon button
// Everything is at least 44 px tall to touch, and uses pointer events, so a
// finger and a mouse behave the same. Drags use pointer capture and stop the
// event from reaching the page, so a slider drag never becomes a page swipe.

export const h = (tag, cls, html) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html != null) el.innerHTML = html;
  return el;
};

const clamp01 = v => Math.min(1, Math.max(0, v));

/** Calls onDouble when two taps land close together in time and space. */
export function doubleTap(onDouble) {
  let last = 0, lx = 0, ly = 0;
  return e => {
    const now = performance.now();
    const dbl = now - last < 320 && Math.hypot(e.clientX - lx, e.clientY - ly) < 30;
    last = dbl ? 0 : now;
    lx = e.clientX; ly = e.clientY;
    if (dbl) onDouble();
    return dbl;
  };
}

/** A section card. `right` is an optional element for the header (e.g. an on/off). */
export function card(label, children = [], { right = null, cls = '' } = {}) {
  const el = h('section', 'card ' + cls);
  const head = h('div', 'card-head', `<span class="card-label">${label}</span>`);
  if (right) head.appendChild(right.el ?? right);
  el.appendChild(head);
  for (const c of children) if (c) el.appendChild(c.el ?? c);
  return el;
}

/** Lay children out side by side in equal columns. */
export function cols(...children) {
  const el = h('div', 'cols');
  el.style.setProperty('--n', children.length);
  for (const c of children) if (c) el.appendChild(c.el ?? c);
  return el;
}

/** A plain row (children keep their own widths). */
export function row(...children) {
  const el = h('div', 'r');
  for (const c of children) if (c) el.appendChild(c.el ?? c);
  return el;
}

/**
 * Horizontal slider: label · track · value.
 * get() → 0..1, set(n), format() → text, reset() on double-tap.
 */
export function hslider({ label, get, set, format, reset, bipolar = false }) {
  const el = h('div', 'hs' + (bipolar ? ' bipolar' : ''));
  el.dataset.control = '';
  el.innerHTML = `
    <span class="hs-label">${label}</span>
    <span class="hs-track"><i class="hs-rail"></i><i class="hs-fill"></i><i class="hs-thumb"><b class="bubble"></b></i></span>
    <span class="hs-value"></span>`;
  const track = el.querySelector('.hs-track');
  const fill = el.querySelector('.hs-fill');
  const thumb = el.querySelector('.hs-thumb');
  const value = el.querySelector('.hs-value');
  const bubble = el.querySelector('.bubble');
  let drag = null;
  const fromX = x => {
    const r = track.getBoundingClientRect();
    return clamp01((x - r.left) / r.width);
  };
  const tap = doubleTap(() => { reset?.(); update(); });
  // the track and the value are the hit area; the label is left free for swipes
  const hit = e => !e.target.closest('.hs-label');
  el.addEventListener('pointerdown', e => {
    if (e.button > 0 || !hit(e)) return;
    e.stopPropagation();
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, moved: false };
    el.classList.add('dragging');
    set(fromX(e.clientX));
    update();
  });
  el.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (Math.abs(e.clientX - drag.x) > 4) drag.moved = true;
    set(fromX(e.clientX));
    update();
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.moved;
    drag = null;
    el.classList.remove('dragging');
    if (!moved && e.type === 'pointerup') tap(e);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);

  function update() {
    const n = clamp01(get());
    const text = format();
    if (bipolar) {
      fill.style.left = `${Math.min(n, 0.5) * 100}%`;
      fill.style.width = `${Math.abs(n - 0.5) * 100}%`;
    } else {
      fill.style.left = '0';
      fill.style.width = `${n * 100}%`;
    }
    thumb.style.left = `${n * 100}%`;
    if (value.textContent !== text) value.textContent = text;
    if (bubble.textContent !== text) bubble.textContent = text;
  }
  return { el, update };
}

/** Segmented buttons. options: [{ label, icon?, title? }] */
export function segmented({ options, get, set, cls = '' }) {
  const el = h('div', 'seg ' + cls);
  el.setAttribute('role', 'radiogroup');
  const buttons = options.map((o, i) => {
    const b = h('button', 'seg-btn', o.icon ? `${o.icon}<span class="sr">${o.label}</span>` : o.label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.title = o.title ?? o.label;
    b.addEventListener('click', () => { set(i); update(); });
    el.appendChild(b);
    return b;
  });
  function update() {
    const v = get();
    buttons.forEach((b, i) => {
      b.classList.toggle('on', i === v);
      b.setAttribute('aria-checked', i === v);
    });
  }
  return { el, update };
}

/** On/off switch (a little track and knob), optionally with a text label. */
export function onoff({ get, set, label = '', title = '' }) {
  const el = h('button', 'sw', `${label ? `<span class="sw-label">${label}</span>` : ''}<span class="sw-track"><span class="sw-knob"></span></span>`);
  el.type = 'button';
  el.setAttribute('role', 'switch');
  if (title || label) el.setAttribute('aria-label', title || label);
  el.addEventListener('click', e => { e.stopPropagation(); set(!get()); update(); });
  function update() {
    const on = !!get();
    el.classList.toggle('on', on);
    el.setAttribute('aria-checked', on);
  }
  return { el, update };
}

/** − value + */
export function stepper({ get, set, min, max, format = String, label = '' }) {
  const el = h('div', 'stp');
  if (label) el.appendChild(h('span', 'stp-label', label));
  const minus = h('button', 'stp-btn', '−'); minus.type = 'button'; minus.setAttribute('aria-label', `${label} down`);
  const val = h('span', 'stp-val');
  const plus = h('button', 'stp-btn', '+'); plus.type = 'button'; plus.setAttribute('aria-label', `${label} up`);
  minus.addEventListener('click', () => { set(Math.max(min, get() - 1)); update(); });
  plus.addEventListener('click', () => { set(Math.min(max, get() + 1)); update(); });
  el.append(minus, val, plus);
  function update() {
    const v = get();
    val.textContent = format(v);
    minus.disabled = v <= min;
    plus.disabled = v >= max;
  }
  return { el, update };
}

/** A pill or icon button. */
export function button(label, onClick, cls = '') {
  const b = h('button', 'btn ' + cls, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/**
 * Drag-to-scroll for a list (finger or mouse), with a little momentum.
 * A mostly-sideways drag is handed to onSwipe instead (page change).
 * Rows marked [data-row] get onTap / onLong(press).
 */
export function dragScroll(el, { onTap, onLong, onSwipe } = {}) {
  el.dataset.control = '';
  let d = null;
  let vel = 0, raf = 0;
  const glide = () => {
    vel *= 0.94;
    el.scrollTop -= vel;
    if (Math.abs(vel) > 0.3) raf = requestAnimationFrame(glide);
  };
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    // controls inside the list (sliders) handle themselves
    if (e.target.closest('.hs')) return;
    e.stopPropagation();
    cancelAnimationFrame(raf);
    const row = e.target.closest('[data-row]');
    d = { id: e.pointerId, x: e.clientX, y: e.clientY, top: el.scrollTop, lastY: e.clientY, lastT: performance.now(), mode: null, row };
    vel = 0;
    if (row) row.classList.add('pressed');
    d.long = setTimeout(() => {
      if (d && !d.mode && row) { d.mode = 'long'; row.classList.remove('pressed'); onLong?.(row); }
    }, 520);
  });
  el.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.mode && Math.hypot(dx, dy) > 8) {
      d.mode = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'swipe' : 'scroll';
      // capture only once it's clearly a drag, so buttons inside still click
      try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      clearTimeout(d.long);
      d.row?.classList.remove('pressed');
    }
    if (d.mode === 'scroll') {
      el.scrollTop = d.top - dy;
      const now = performance.now();
      vel = ((e.clientY - d.lastY) / Math.max(1, now - d.lastT)) * 16;
      d.lastY = e.clientY; d.lastT = now;
    }
  });
  const end = e => {
    if (!d || e.pointerId !== d.id) return;
    clearTimeout(d.long);
    d.row?.classList.remove('pressed');
    const dx = e.clientX - d.x;
    if (d.mode === 'scroll' && Math.abs(vel) > 1) raf = requestAnimationFrame(glide);
    else if (d.mode === 'swipe' && Math.abs(dx) > 50) onSwipe?.(dx < 0 ? 1 : -1);
    else if (!d.mode && e.type === 'pointerup' && d.row) onTap?.(d.row);
    d = null;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
