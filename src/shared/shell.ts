// shell.ts (shared) — how a place's page behaves around its picture: where
// the controls panel sits, the keys, fullscreen, the clean screen, the sleep
// timer, screen-reader messages, the panel's colours, and coming and going
// inside the front page. SHALLOWS and UNDERGROWTH are both built on it; each
// brings its own picture, sound and controls.
//
// WHERE THE PANEL SITS. Narrow, or a tablet held upright: a sheet along the
// bottom with three heights (peek: just Play, Intensity and Volume; half;
// full), pulled by its handle. Otherwise a side panel, which either stays out
// (pinned) or slides away three seconds after the mouse leaves it; while it's
// away a tab on the edge brings it back (nothing else floats over the
// picture). Whatever is out of sight is also out of the Tab order (inert).

import { ICON } from './panel';
import { SPRIG, flipX, flipY, sprig } from './ornaments';
import type { RGB, UiColours } from './colour';

export type Sheet = 'peek' | 'half' | 'full';
export const SHEETS: Sheet[] = ['peek', 'half', 'full'];

/** What the shell keeps in the place's saved settings. */
export interface ShellState { sheet: Sheet; sideOpen: boolean; pinned: boolean; sleep: number }

export interface ShellOptions {
  /** Where the place's markup is (ids are looked up inside it). */
  root: HTMLElement;
  /** Shown inside the front page: it starts away (see enter / leave). */
  embedded: boolean;
  /** The body classes that are the place's own (its name first). */
  bodyClass: string;
  state: ShellState;
  save(): void;
  togglePause(): void;
  /** More keys, after Space, F, H and Escape (return true when handled). */
  keys?(e: KeyboardEvent): boolean;
  /** The panel's page scrolled or changed size (which section you're in). */
  onScroll?(): void;
}

const BODY = ['place', 'idle', 'paused', 'quiet', 'clean', 'full', 'sheet', 'side', 'side-open', 'side-away'];
const UI_VARS: [keyof UiColours, string][] = [
  ['uiLine', '--o-line'], ['uiText', '--o-text'], ['uiDim', '--o-dim'], ['uiAcc', '--o-acc'],
  ['uiInk', '--o-ink'], ['uiFill', '--o-fill'], ['uiFillDim', '--o-fill-dim'],
];
const rgb = (c: RGB) => `${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}`;

export type Shell = ReturnType<typeof makeShell>;

export function makeShell(o: ShellOptions) {
  const s = o.state;
  const body = document.body;
  /** Showing (inside the front page it can be away). Keys and the like only act while it is. */
  let active = !o.embedded;
  const on = <E extends Event>(t: EventTarget, type: string, fn: (e: E) => void, opt?: AddEventListenerOptions) =>
    t.addEventListener(type, e => { if (active) fn(e as E); }, opt);
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => o.root.querySelector(`#${id}`) as T;

  const canvas = $<HTMLCanvasElement>('pic');
  const panel = $('panel');
  const panelBody = $('panel-body');
  const grab = $<HTMLButtonElement>('grab');
  const pinBtn = $('pin');
  const edge = $('edge');
  const miniSlot = $('mini-panel');
  $('back').innerHTML = `${ICON.back}<span>BACK</span>`;
  pinBtn.innerHTML = ICON.pin;
  $('hide').innerHTML = ICON.hide;
  // leafy sprigs on three of the panel's corners (just for looks)
  {
    const corners: [string, string[]][] = [['tl', SPRIG], ['bl', flipY(SPRIG)], ['br', flipX(flipY(SPRIG))]];
    panel.insertAdjacentHTML('beforeend', corners.map(([c, r]) => `<i class="o-sprig ${c}" aria-hidden="true">${sprig(r)}</i>`).join(''));
  }

  // ---------- telling screen readers what changed ----------
  const announcer = $('announce');
  let announceT = 0;
  function announce(text: string): void {
    // cleared first, so the same words twice in a row are still read
    announcer.textContent = '';
    clearTimeout(announceT);
    announceT = window.setTimeout(() => { announcer.textContent = text; }, 60);
  }

  // ---------- where the panel sits ----------
  const sheetMQ = matchMedia('(max-width: 699px), (orientation: portrait) and (max-width: 1100px)');
  let mode: 'sheet' | 'side' = 'side';
  let clean = false;   // H: the clean screen (see below); only Play, Intensity and Volume come back when you move

  function sheetHeights(): Record<Sheet, number> {
    const H = window.innerHeight;
    const peek = Math.round(2 + miniSlot.offsetTop + miniSlot.offsetHeight + parseFloat(getComputedStyle(panel).paddingBottom));
    const most = Math.max(peek, Math.round(H * 0.92));
    return { peek, half: Math.min(most, Math.max(peek + 160, Math.round(H * 0.56))), full: Math.min(most, Math.max(peek + 240, Math.round(H * 0.88))) };
  }
  function layout(): void {
    mode = sheetMQ.matches ? 'sheet' : 'side';
    const away = mode === 'side' && (!s.sideOpen || clean);
    body.classList.toggle('sheet', mode === 'sheet');
    body.classList.toggle('side', mode === 'side');
    body.classList.toggle('side-open', mode === 'side' && s.sideOpen && !clean);
    body.classList.toggle('side-away', away);
    panel.classList.toggle('away', away);
    panel.inert = away;
    edge.inert = !away;
    if (mode === 'sheet') {
      panel.style.height = `${sheetHeights()[clean ? 'peek' : s.sheet]}px`;
      panelBody.inert = clean || s.sheet === 'peek';
      grab.setAttribute('aria-expanded', String(s.sheet !== 'peek'));
      grab.setAttribute('aria-label', s.sheet === 'full' ? 'Fewer controls' : 'More controls');
    } else {
      panel.style.height = '';
      panelBody.inert = false;
    }
    pinBtn.setAttribute('aria-pressed', String(s.pinned));
    const pinText = s.pinned ? 'Pinned: the panel stays open' : 'Not pinned: the panel hides when you leave it';
    pinBtn.setAttribute('aria-label', pinText);
    pinBtn.title = pinText;
  }
  /** Keep the focus somewhere you can see when its place folds away. */
  function rescueFocus(to: HTMLElement): void {
    const a = document.activeElement;
    if (a instanceof HTMLElement && a !== to && (a.closest('[inert]') || (panel.contains(a) && panel.inert))) to.focus({ preventScroll: true });
  }
  function setSheet(v: Sheet): void {
    s.sheet = v;
    layout();
    o.save();
    if (v === 'peek') rescueFocus(grab);
  }
  function setSide(open: boolean): void {
    clearTimeout(awayT);
    if (s.sideOpen === open) return;
    s.sideOpen = open;
    layout();
    o.save();
    if (!open) rescueFocus(edge);
  }

  // the sheet's handle: tap to go up a step (from the top, back down), drag to any height
  let drag: { id: number; y0: number; h0: number; y: number; t: number; v: number; moved: boolean } | null = null;
  let draggedAt = -1e9;
  const unClean = () => { if (clean) { s.sheet = 'peek'; setClean(false); } };
  grab.addEventListener('pointerdown', e => {
    unClean();
    if (mode !== 'sheet' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { id: e.pointerId, y0: e.clientY, h0: panel.getBoundingClientRect().height, y: e.clientY, t: e.timeStamp, v: 0, moved: false };
    try { grab.setPointerCapture(e.pointerId); } catch { /* already gone */ }
  });
  grab.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.y0;
    if (!drag.moved) {
      if (Math.abs(dy) < 6) return;
      drag.moved = true;
      panel.classList.add('dragging');
    }
    const H = sheetHeights();
    panel.style.height = `${Math.max(H.peek, Math.min(H.full, drag.h0 - dy))}px`;
    const dt = Math.max(1, e.timeStamp - drag.t);
    drag.v = 0.6 * drag.v + 0.4 * ((e.clientY - drag.y) / dt);   // px per ms, downward
    drag.y = e.clientY;
    drag.t = e.timeStamp;
  });
  const letGo = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    draggedAt = performance.now();   // (so the click that follows a drag doesn't also step the sheet)
    panel.classList.remove('dragging');
    // settle at the nearest height, carried on a little by a flick
    const v = e.timeStamp - d.t > 90 ? 0 : d.v;
    const aim = panel.getBoundingClientRect().height - v * 200;
    const H = sheetHeights();
    setSheet(SHEETS.reduce((a, b) => (Math.abs(H[b] - aim) < Math.abs(H[a] - aim) ? b : a)));
  };
  grab.addEventListener('pointerup', letGo);
  grab.addEventListener('pointercancel', letGo);
  grab.addEventListener('click', () => {
    unClean();
    if (performance.now() - draggedAt < 300) return;
    setSheet(s.sheet === 'peek' ? 'half' : s.sheet === 'half' ? 'full' : 'peek');
  });
  grab.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') unClean();
    const i = SHEETS.indexOf(s.sheet);
    const j = e.key === 'ArrowUp' ? Math.min(2, i + 1) : e.key === 'ArrowDown' ? Math.max(0, i - 1) : -1;
    if (j < 0) return;
    e.preventDefault();
    setSheet(SHEETS[j]);
  });

  // the side panel: pin, hide, and the ways back
  let awayT = 0;
  const autoHides = () => mode === 'side' && s.sideOpen && !s.pinned;
  pinBtn.addEventListener('click', () => { s.pinned = !s.pinned; layout(); o.save(); });
  $('hide').addEventListener('click', () => setSide(false));
  const bringBack = (e: MouseEvent) => {
    setClean(false);
    setSide(true);
    if (e.detail === 0) pinBtn.focus();   // from the keyboard: carry on inside the panel
  };
  edge.addEventListener('click', bringBack);   // (only a click: hovering over it doesn't open the panel)
  panel.addEventListener('pointerenter', () => clearTimeout(awayT));
  panel.addEventListener('pointerleave', e => {
    if (e.pointerType !== 'mouse' || !autoHides()) return;
    clearTimeout(awayT);
    awayT = window.setTimeout(() => {
      // not while it's being used from the keyboard
      if (autoHides() && !panel.matches(':hover') && !panel.querySelector(':focus-visible')) setSide(false);
    }, 3000);
  });
  // a click or a touch on the picture puts it away (unless it's pinned)
  canvas.addEventListener('pointerdown', () => { if (autoHides()) setSide(false); });

  // The panel's own scrollbar, in the frame's style (the browser's is hidden):
  // a cream thumb on a thin line; drag it, or tap the line to jump there.
  {
    const inner = $('controls');
    const bar = document.createElement('div');
    bar.className = 'o-scroll';
    bar.setAttribute('aria-hidden', 'true');   // (the panel scrolls with a finger, the wheel and the keyboard as before)
    bar.innerHTML = '<i class="o-scroll-thumb"></i>';
    panelBody.appendChild(bar);
    const thumb = bar.firstElementChild as HTMLElement;
    let raf = 0, th = 0, room = 0;
    const place = () => {
      raf = 0;
      o.onScroll?.();
      const H = inner.clientHeight, S = inner.scrollHeight, show = S > H + 1;
      if (bar.hidden === show) bar.hidden = !show;
      if (!show) return;
      const T = bar.clientHeight;
      th = Math.max(32, Math.round((T * H) / S / 2) * 2);   // (whole art pixels)
      room = Math.max(1, T - th);
      const y = Math.round((room * inner.scrollTop) / (S - H) / 2) * 2;
      thumb.style.height = `${th}px`;
      thumb.style.transform = `translateY(${y}px)`;
    };
    const soon = () => { if (!raf) raf = requestAnimationFrame(place); };
    inner.addEventListener('scroll', soon, { passive: true });
    const ro = new ResizeObserver(soon);
    ro.observe(inner);
    // (the sections' heights change as things load; they're added after the shell is made)
    new MutationObserver(() => { for (const c of inner.children) ro.observe(c); soon(); }).observe(inner, { childList: true });
    let grip: { id: number; y0: number; top0: number } | null = null;
    bar.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const r = thumb.getBoundingClientRect();
      const span = inner.scrollHeight - inner.clientHeight;
      if (e.clientY < r.top || e.clientY > r.bottom) {
        // on the line: the thumb's middle comes to where you pressed
        const br = bar.getBoundingClientRect();
        inner.scrollTop = ((e.clientY - br.top - th / 2) / room) * span;
      }
      grip = { id: e.pointerId, y0: e.clientY, top0: inner.scrollTop };
      bar.classList.add('drag');
      try { bar.setPointerCapture(e.pointerId); } catch { /* gone */ }
    });
    bar.addEventListener('pointermove', e => {
      if (!grip || e.pointerId !== grip.id) return;
      inner.scrollTop = grip.top0 + ((e.clientY - grip.y0) / room) * (inner.scrollHeight - inner.clientHeight);
    });
    const ungrip = (e: PointerEvent) => { if (grip && e.pointerId === grip.id) { grip = null; bar.classList.remove('drag'); } };
    bar.addEventListener('pointerup', ungrip);
    bar.addEventListener('pointercancel', ungrip);
    soon();
  }

  sheetMQ.addEventListener?.('change', layout);

  // ---------- fullscreen ----------
  type FsDoc = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
  type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };
  const fsDoc = document as FsDoc;
  const fsEl = document.documentElement as FsEl;
  const canFull = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen);
  const fullBtns = [$('full'), $('full-panel')];   // the top bar's (on a phone) and the side panel's
  const isFull = () => !!(fsDoc.fullscreenElement || fsDoc.webkitFullscreenElement);
  function toggleFull(): void {
    if (!canFull) return;
    if (isFull()) {
      if (fsDoc.exitFullscreen) fsDoc.exitFullscreen().catch(() => {});
      else fsDoc.webkitExitFullscreen?.();
    } else if (fsEl.requestFullscreen) fsEl.requestFullscreen().catch(() => {});
    else fsEl.webkitRequestFullscreen?.();
  }
  function showFull(): void {
    for (const b of fullBtns) b.innerHTML = isFull() ? ICON.unfull : ICON.full;
    body.classList.toggle('full', isFull());
    wake();
  }
  for (const b of fullBtns) {
    b.hidden = !canFull;
    b.addEventListener('click', toggleFull);
  }
  on(document, 'fullscreenchange', showFull);
  on(document, 'webkitfullscreenchange', showFull);

  // In fullscreen the controls fade away after a few quiet seconds; any movement brings them back.
  let quietT = 0;
  function wake(): void {
    body.classList.remove('quiet');
    clearTimeout(quietT);
    if (isFull() || clean) quietT = window.setTimeout(() => body.classList.add('quiet'), clean ? 3000 : 4000);
  }

  // ---------- clean screen (H) ----------
  // Everything steps aside. A move, a tap or a key brings back just the small
  // things (the top bar, the edge tab, and on a phone the sheet's Play,
  // Intensity and Volume), which fade again after a few quiet seconds. H again, or opening the panel, ends it.
  function setClean(v: boolean): void {
    if (clean === v) return;
    clean = v;
    body.classList.toggle('clean', v);
    layout();
    announce(v ? 'Controls hidden. Press H to bring them back.' : 'Controls back');
    if (v) {
      const a = document.activeElement;
      if (a instanceof HTMLElement && a.closest('[inert]')) a.blur();
      clearTimeout(quietT);
      body.classList.add('quiet');
    } else wake();
  }
  on(window, 'pointermove', wake, { passive: true });
  on(window, 'pointerdown', wake, { passive: true });
  on(document, 'focusin', wake);   // a key that moves the focus brings the controls back too

  // ---------- keys ----------
  // Space plays and pauses, unless the focus is on something Space already
  // presses (a button, a link, a choice, a tab): then it does that.
  const PRESSABLE = 'button, a, [role="radio"], [role="tab"], input, select, textarea';
  const typing = (e: Event) => e.target instanceof Element && !!e.target.closest('input, textarea');
  on<KeyboardEvent>(window, 'keydown', e => {
    wake();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const onPressable = e.target instanceof Element && !!e.target.closest(PRESSABLE);
    if (e.code === 'Space' && !onPressable) {
      e.preventDefault();   // no page scroll
      if (!e.repeat) o.togglePause();
    } else if (e.code === 'KeyF' && !e.repeat && !typing(e)) {
      toggleFull();
    } else if (e.code === 'KeyH' && !e.repeat && !typing(e)) {
      setClean(!clean);
    } else if (e.key === 'Escape' && panel.contains(document.activeElement)) {
      // Escape from inside the controls puts them away
      if (mode === 'sheet' && s.sheet !== 'peek') { setSheet('peek'); grab.focus(); }
      else if (mode === 'side' && s.sideOpen) { setSide(false); edge.focus(); }
    } else if (!typing(e)) o.keys?.(e);
  });
  // A button clicked with a mouse or finger lets go of the focus afterwards,
  // so Space goes back to play/pause (a keyboard press keeps it, as it should).
  on<MouseEvent>(document, 'click', e => {
    const b = e.target instanceof Element ? e.target.closest('button') : null;
    if (b && e.detail > 0 && o.root.contains(b)) b.blur();
  });

  // ---------- the controls' colours ----------
  // They come from the picture's palette: as it glides, so do they. Only what
  // changed is written (most frames, nothing).
  const uiShown: Record<string, string> = {};
  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  function colours(p: UiColours): void {
    const root = document.documentElement.style;
    const put = (name: string, v: string) => { if (uiShown[name] !== v) { uiShown[name] = v; root.setProperty(name, v); } };
    const bg = rgb(p.uiBg);
    put('--o-bg', bg);
    for (const [key, name] of UI_VARS) put(name, `rgb(${rgb(p[key])})`);
    if (themeMeta && themeMeta.content !== `rgb(${bg})`) themeMeta.content = `rgb(${bg})`;
  }

  // ---------- sleep timer: the sound fades over the last few minutes, then pauses ----------
  // A plain timer (not the frame loop), so it keeps counting with the screen off.
  interface Sleeper { started(): boolean; paused(): boolean; fade(f: number): void; note(text: string): void; refresh(): void }
  let sleeper: Sleeper | null = null;
  let sleepEnd = 0, fadeNow = 1;
  function setFade(f: number): void {
    if (Math.abs(f - fadeNow) < 0.005) return;
    fadeNow = f;
    sleeper?.fade(f);
  }
  function armSleep(): void {
    sleepEnd = s.sleep && sleeper?.started() ? Date.now() + s.sleep * 60_000 : 0;
    sleepTick();
  }
  function sleepTick(): void {
    if (!sleeper) return;
    if (!sleepEnd) { setFade(1); sleeper.note(''); return; }
    const left = (sleepEnd - Date.now()) / 1000;
    setFade(Math.min(1, Math.max(0, left / Math.min(180, s.sleep * 15))));
    const clock = left > 0 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : '';
    sleeper.note(clock);
    if (left <= 0) {
      sleepEnd = 0;
      s.sleep = 0;
      sleeper.refresh();
      o.save();
      if (!sleeper.paused()) o.togglePause();
      announce('Sleep timer finished');
      setTimeout(() => setFade(1), 600); // full volume again next time you press play
    }
  }
  setInterval(sleepTick, 1000);

  // ---------- inside the front page: arriving and leaving ----------
  // The place's classes on <body> and its colours on the page are only there
  // while it's showing; the front page's title and theme colour come back.
  const classes = [o.bodyClass, ...BODY];
  let stashed: string[] = [o.bodyClass, 'place'];
  let away = { title: document.title, theme: themeMeta?.content ?? '' };
  if (o.embedded) {
    stashed = [o.bodyClass, 'place', ...BODY.filter(c => c !== 'place' && c !== 'idle' && body.classList.contains(c))];
    for (const c of classes) body.classList.remove(c);
    o.root.inert = true;
  }

  layout();
  document.fonts?.ready.then(layout);
  showFull();

  return {
    $, on, canvas, announce, layout, setSheet, setSide, setClean, wake, toggleFull, colours,
    get active() { return active; },
    get clean() { return clean; },
    get mode() { return mode; },
    /** The sleep timer's hooks into the place (once its pieces exist). */
    sleep(hooks: Sleeper) { sleeper = hooks; sleepTick(); },
    armSleep,
    sleepIn(sec: number) { s.sleep = 15; sleeper?.refresh(); sleepEnd = Date.now() + sec * 1000; sleepTick(); },
    /** Arrive (inside the front page): the place's classes, title and colours. */
    enter(title: string, p: UiColours) {
      active = true;
      o.root.inert = false;
      away = { title: document.title, theme: themeMeta?.content ?? '' };
      document.title = title;
      for (const c of stashed) body.classList.add(c);
      for (const k of Object.keys(uiShown)) delete uiShown[k];
      colours(p);
      layout();
    },
    /** Leave: everything of the place's is put away until the next arrival. */
    leave() {
      active = false;
      o.root.inert = true;
      stashed = classes.filter(c => body.classList.contains(c));
      for (const c of classes) body.classList.remove(c);
      const root = document.documentElement.style;
      for (const name of ['--o-bg', ...UI_VARS.map(([, n]) => n)]) root.removeProperty(name);
      for (const k of Object.keys(uiShown)) delete uiShown[k];
      document.title = away.title;
      if (themeMeta) themeMeta.content = away.theme;
    },
  };
}

/**
 * The picture's size: a low-resolution canvas, scaled up by a whole number.
 * We count in device pixels so every art pixel is exactly sd × sd real pixels
 * (crisp on any screen), with about `target` art pixels filling the window.
 */
export function fitPixels(canvas: HTMLCanvasElement, target: number, resized: (W: number, H: number) => void): void {
  const dpr = window.devicePixelRatio || 1;
  const dw = Math.round(window.innerWidth * dpr), dh = Math.round(window.innerHeight * dpr);
  const sd = Math.max(1, Math.round(Math.sqrt((dw * dh) / target)));
  const W = Math.ceil(dw / sd), H = Math.ceil(dh / sd);
  if (W !== canvas.width || H !== canvas.height || !canvas.dataset.fitted) {
    canvas.dataset.fitted = '1';
    canvas.width = W;
    canvas.height = H;
    resized(W, H);
  }
  canvas.style.width = `${(W * sd) / dpr}px`;
  canvas.style.height = `${(H * sd) / dpr}px`;
}
