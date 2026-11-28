// controls.js — touch-first controls for the screen.
//
// Everything uses pointer events, so a finger, a pen and a mouse behave the
// same. Drags use pointer capture, so they keep working when the finger
// leaves the control. Controls that drag (sliders, envelope handles, lists)
// stop the event from reaching the page, so a drag on them never turns into
// a page swipe. Double-tap a slider to reset it.

export const h = (tag, cls, html) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html != null) el.innerHTML = html;
  return el;
};

const clamp01 = v => Math.min(1, Math.max(0, v));
const DOUBLE_TAP_MS = 320;

/** Calls onDouble when two taps land close together in time and space. */
export function doubleTap(onDouble) {
  let last = 0, lx = 0, ly = 0;
  return e => {
    const now = performance.now();
    const dbl = now - last < DOUBLE_TAP_MS && Math.hypot(e.clientX - lx, e.clientY - ly) < 30;
    last = dbl ? 0 : now;
    lx = e.clientX; ly = e.clientY;
    if (dbl) onDouble();
    return dbl;
  };
}

/**
 * A slider: drag anywhere on it, or tap a spot to jump there.
 * get() → 0..1, set(n), format() → text, reset() on double-tap.
 */
export function slider({ label, get, set, format, reset, bipolar = false }) {
  const el = h('div', 'ctl slider' + (bipolar ? ' bipolar' : ''));
  el.dataset.control = '';
  el.innerHTML = `
    <div class="sl-head"><span class="sl-label">${label}</span><span class="sl-value"></span></div>
    <div class="sl-track"><span class="sl-rail"></span><span class="sl-fill"></span><span class="sl-thumb"><span class="bubble"></span></span></div>`;
  const track = el.querySelector('.sl-track');
  const fill = el.querySelector('.sl-fill');
  const thumb = el.querySelector('.sl-thumb');
  const value = el.querySelector('.sl-value');
  const bubble = el.querySelector('.bubble');
  let drag = null;
  const fromX = x => {
    const r = track.getBoundingClientRect();
    return clamp01((x - r.left) / r.width);
  };
  const tap = doubleTap(() => { reset?.(); update(); });
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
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

/** An on/off pill. label can be a function of the state (e.g. On / Off). */
export function toggle({ label, get, set }) {
  const el = h('button', 'ctl toggle', '<span class="tg-dot"></span><span class="tg-label"></span>');
  el.type = 'button';
  const text = el.querySelector('.tg-label');
  el.addEventListener('click', () => { set(!get()); update(); });
  function update() {
    const on = !!get();
    text.textContent = typeof label === 'function' ? label(on) : label;
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', on);
  }
  return { el, update };
}

/** A row of big buttons; one is selected. options: [{ label, icon? }] */
export function choice({ options, get, set, cls = '' }) {
  const el = h('div', 'ctl choice ' + cls);
  el.setAttribute('role', 'radiogroup');
  const buttons = options.map((o, i) => {
    const b = h('button', 'ch-btn', o.icon ? `${o.icon}<span class="ch-label">${o.label}</span>` : o.label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', o.label);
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

/**
 * Drag-to-scroll for a list (finger or mouse), with a little momentum.
 * A mostly-sideways drag is handed to onSwipe instead (page change).
 * Rows get onTap / onLong(press).
 */
export function dragScroll(el, { onTap, onLong, onSwipe }) {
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
    e.stopPropagation();
    cancelAnimationFrame(raf);
    // capture only once it's clearly a drag, so buttons inside still click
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
