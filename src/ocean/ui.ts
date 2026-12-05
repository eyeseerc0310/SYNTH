// ui.ts — the panel's controls, made by hand so they behave the same with a
// mouse, a pen or a finger.
//
// WHY NOT <input type="range">? On iPhone and iPad a native slider only moves
// if your finger lands exactly on its small thumb; touch anywhere else on the
// bar and nothing happens (it felt "stuck"). These sliders answer a touch
// anywhere along the bar:
//   • mouse or pen: the value jumps to where you press, then follows the drag
//   • finger: a sideways drag moves it; an up-and-down drag scrolls the panel
//     instead (touch-action: pan-y hands vertical moves to the browser); a
//     quick tap jumps to where you tapped
//   • keyboard: arrows (Shift for steps of 10), Page Up/Down, Home/End
// Each slider can also show a second, brighter fill — how much of that layer
// you can actually hear and see right now — and a little light that blinks
// when its layer does something.

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
let uid = 0;

export interface SliderSpec {
  label: string;
  get: () => number;              // 0–100
  set: (v: number) => void;
  ends?: [string, string];        // small words under the ends
  master?: boolean;               // the big ones at the top
  compact?: boolean;              // label, bar and value on one line
  show?: (v: number) => string;   // how the value reads
  led?: string;                   // colour of the activity light (none if omitted)
  bare?: boolean;                 // just the bar (the label is only for screen readers)
  ticks?: number[];               // small marks on the bar (Intensity's stages)
}

export interface Slider {
  el: HTMLElement;
  refresh(): void;
  /** Blink the light (k: 0–1, how strongly). */
  pulse(k?: number): void;
  /** How much of it is really there now (0–1): the bright part of the bar. */
  reach(k: number): void;
}

const THUMB = 14; // px, the thumb's width: the value runs between its two half-widths

export function slider(spec: SliderSpec): Slider {
  const id = `o-s${++uid}`;
  const ticks = (spec.ticks ?? []).map(t => `<i class="o-tick" style="left:calc(${THUMB / 2 - 1}px + ${t / 100} * (100% - ${THUMB}px))"></i>`).join('');
  const barHTML = `<div class="o-slider${spec.master ? ' master' : ''}" role="slider" tabindex="0" ${spec.bare ? `aria-label="${spec.label}"` : `aria-labelledby="${id}"`} aria-valuemin="0" aria-valuemax="100">
      <div class="o-track"><div class="o-fill"></div><div class="o-reach"></div></div>${ticks}<div class="o-thumb"></div>
    </div>`;
  let row: HTMLElement;
  if (spec.bare) {
    const holder = document.createElement('div');
    holder.innerHTML = barHTML;
    row = holder.firstElementChild as HTMLElement;
  } else {
    row = document.createElement('div');
    row.className = `o-row${spec.master ? ' master' : ''}${spec.compact ? ' compact' : ''}${spec.led ? ' layer' : ''}`;
    row.innerHTML = `<span class="o-label" id="${id}">${spec.led ? `<i class="o-led" style="--led:${spec.led}"></i>` : ''}${spec.label}</span>
    ${barHTML}<span class="o-val" aria-hidden="true"></span>${spec.ends ? `<span class="o-ends"><i>${spec.ends[0]}</i><i>${spec.ends[1]}</i></span>` : ''}`;
  }
  const bar = spec.bare ? row : row.querySelector<HTMLElement>('.o-slider')!;
  const out = row.querySelector('.o-val');   // (the slider itself tells screen readers its value)
  const led = row.querySelector<HTMLElement>('.o-led');
  let shownReach = -1;
  let rest = 0.16; // the light's resting brightness

  const refresh = () => {
    const v = spec.get();
    bar.style.setProperty('--k', String(v / 100));
    bar.setAttribute('aria-valuenow', String(v));
    const text = spec.show ? spec.show(v) : String(v);
    if (out && out.textContent !== text) out.textContent = text;
    bar.setAttribute('aria-valuetext', text);
  };
  const put = (v: number) => {
    v = Math.round(clamp(v, 0, 100));
    if (v !== spec.get()) spec.set(v);
    refresh();
  };
  const fromX = (x: number) => {
    const r = bar.getBoundingClientRect();
    return ((x - r.left - THUMB / 2) / Math.max(1, r.width - THUMB)) * 100;
  };

  // --- pointer: one gesture at a time ---
  let g: { id: number; x0: number; y0: number; live: boolean } | null = null;
  const go = (e: PointerEvent) => {
    g!.live = true;
    try { bar.setPointerCapture(e.pointerId); } catch { /* the pointer already left */ }
    bar.classList.add('drag');
    put(fromX(e.clientX));
  };
  bar.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, live: false };
    if (e.pointerType !== 'touch') {
      e.preventDefault();          // no text selection; keep the focus ring for the keyboard
      bar.focus({ preventScroll: true });
      go(e);
    }
  });
  bar.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    if (g.live) { put(fromX(e.clientX)); return; }
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (Math.abs(dx) > 4 && Math.abs(dx) > Math.abs(dy)) go(e);  // a sideways drag: it's ours
    else if (Math.abs(dy) > 10) g = null;                          // up or down: the panel scrolls
  });
  const end = (e: PointerEvent, tap: boolean) => {
    if (!g || e.pointerId !== g.id) return;
    if (tap && !g.live && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 10) put(fromX(e.clientX));
    g = null;
    bar.classList.remove('drag');
  };
  bar.addEventListener('pointerup', e => end(e, true));
  bar.addEventListener('pointercancel', e => end(e, false)); // keep the value where it got to
  bar.addEventListener('contextmenu', e => e.preventDefault()); // a long press shouldn't open a menu

  // --- keyboard ---
  bar.addEventListener('keydown', e => {
    const step = e.shiftKey ? 10 : 1;
    const moves: Record<string, number> = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -10, PageUp: 10 };
    let v: number | null = null;
    if (e.key in moves) v = spec.get() + moves[e.key];
    else if (e.key === 'Home') v = 0;
    else if (e.key === 'End') v = 100;
    if (v === null) return;
    e.preventDefault();
    put(v);
  });

  refresh();
  return {
    el: row,
    refresh,
    pulse(k = 1) {
      led?.animate([{ opacity: 0.55 + 0.45 * k, transform: 'scale(1.35)' }, { opacity: rest, transform: 'scale(1)' }], { duration: 350 + 500 * k, easing: 'cubic-bezier(.2, 0, .2, 1)' });
    },
    reach(k) {
      if (Math.abs(k - shownReach) < 0.004) return;
      shownReach = k;
      bar.style.setProperty('--r', k.toFixed(3));
      rest = 0.16 + 0.34 * Math.min(1, k * 2);
      led?.style.setProperty('--rest', rest.toFixed(2));
    },
  };
}

/**
 * A row of choices, one of them on (key, palette, pixel size…). It behaves
 * like a set of radio buttons: one Tab stop, the arrow keys move the choice.
 * `note` shows a small extra (the sleep countdown); it isn't read out as it
 * changes.
 */
export function choice<T extends string | number>(
  label: string,
  options: { value: T; text: string }[],
  get: () => T,
  set: (v: T) => void,
): { el: HTMLElement; refresh(): void; note(text: string): void } {
  const row = document.createElement('div');
  row.className = 'o-row';
  row.innerHTML = `<span class="o-label">${label}</span><span class="o-val"></span><div class="o-seg" role="radiogroup" aria-label="${label}"></div>`;
  const seg = row.querySelector('.o-seg')!;
  const out = row.querySelector('.o-val')!;
  const pick = (i: number) => { set(options[i].value); refresh(); };
  const buttons = options.map((o, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = o.text;
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => pick(i));
    seg.appendChild(b);
    return b;
  });
  seg.addEventListener('keydown', e => {
    const k = (e as KeyboardEvent).key;
    const i = options.findIndex(o => o.value === get());
    const n = options.length;
    const j = k === 'ArrowRight' || k === 'ArrowDown' ? (i + 1) % n : k === 'ArrowLeft' || k === 'ArrowUp' ? (i - 1 + n) % n : k === 'Home' ? 0 : k === 'End' ? n - 1 : -1;
    if (j < 0) return;
    e.preventDefault();
    pick(j);
    buttons[j].focus();
  });
  const refresh = () => {
    const at = Math.max(0, options.findIndex(o => o.value === get()));
    buttons.forEach((b, i) => {
      b.classList.toggle('on', i === at);
      b.setAttribute('aria-checked', String(i === at));
      b.tabIndex = i === at ? 0 : -1;
    });
  };
  refresh();
  return { el: row, refresh, note: (text: string) => { if (out.textContent !== text) out.textContent = text; } };
}

/** Tabs: a row of buttons, each showing one pane. With icons, only the open tab shows its name. */
export function tabs<T extends string>(names: { value: T; text: string; icon?: string }[], get: () => T, set: (v: T) => void): { bar: HTMLElement; panes: Record<T, HTMLElement>; refresh(): void } {
  const bar = document.createElement('div');
  bar.className = 'o-tabs';
  bar.setAttribute('role', 'tablist');
  const panes = {} as Record<T, HTMLElement>;
  const buttons = names.map(n => {
    const b = document.createElement('button');
    b.type = 'button';
    if (n.icon) {
      b.innerHTML = `${n.icon}<span class="o-tab-name">${n.text}</span>`;
      b.setAttribute('aria-label', n.text);
      b.title = n.text;
    } else b.textContent = n.text;
    b.id = `o-tab-${n.value}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', `o-pane-${n.value}`);
    b.addEventListener('click', () => { set(n.value); refresh(); });
    bar.appendChild(b);
    const pane = document.createElement('div');
    pane.className = 'o-pane';
    pane.id = `o-pane-${n.value}`;
    pane.setAttribute('role', 'tabpanel');
    pane.setAttribute('aria-labelledby', b.id);
    panes[n.value] = pane;
    return b;
  });
  const refresh = () => names.forEach((n, i) => {
    const on = n.value === get();
    buttons[i].classList.toggle('on', on);
    buttons[i].setAttribute('aria-selected', String(on));
    buttons[i].tabIndex = on ? 0 : -1;
    panes[n.value].hidden = !on;
  });
  // arrow keys move between tabs
  bar.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = names.findIndex(n => n.value === get());
    const j = (i + (e.key === 'ArrowRight' ? 1 : -1) + names.length) % names.length;
    set(names[j].value);
    refresh();
    buttons[j].focus();
  });
  refresh();
  return { bar, panes, refresh };
}
