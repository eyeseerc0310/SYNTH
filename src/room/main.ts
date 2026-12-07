// main.ts (room) — a trial front page: a room, seen from above at an angle,
// with the three places in it. The fish tank on the side table is SHALLOWS,
// the window onto the forest is UNDERGROWTH, and the desk with the gear on it
// is HOMEBASE. The name is in neon on the wall. (The old front page,
// index.html, stays as it was.)
//
// OPENING. The room fades in on a plain backdrop whose colour follows the hour,
// then the neon flickers on. The three places each light up an outline in
// turn, to show they can be chosen.
//
// POINTING. Pointing at a place (or tabbing to it) outlines it, shows its name
// and plays a little of it: the sea from the tank, birds through the window,
// a soft beat from the desk's speakers, its pads lighting with the notes. On a
// phone (nothing to point with) the names stay up, and a tap goes straight in.
//
// GOING IN. Choosing a place, we zoom into it until it fills the screen (into
// the tank's sea, out of the window, down onto the desk), and the place
// comes up out of it, its sound taking over. The address gets the place's
// name (#shallows), so the browser's Back comes back out. The place's own Back
// button does the same. With reduced motion it's a plain crossfade.

import '../landing/landing.css';
import './room.css';
import { Room, RW, RH, SPOT, TANK_W, TANK_H, type SpotId } from './scene';
import { RoomSound } from './sound';
import { lookAt, sunAt, type SkyLook } from '../landing/sky';
import { pix } from '../shared/pix';
import { lastSea } from '../shared/shallows';
import { unlockAudio } from '../shared/audio';
import { mix } from '../shared/colour';
import { PLACES } from '../landing/places';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('room');
const g = canvas.getContext('2d')!;
const body = document.body;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- the time of day ----------
const fixedHour = (() => { const h = parseFloat(new URLSearchParams(location.search).get('hour') ?? ''); return Number.isFinite(h) ? h : null; })();
const hourNow = () => { if (fixedHour !== null) return fixedHour; const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; };

const room = new Room();
const sound = new RoomSound();
const img = new ImageData(RW, RH);
const px = new Int32Array(img.data.buffer);
canvas.width = RW; canvas.height = RH;

let lk: SkyLook = lookAt(hourNow());
function relight(): void {
  const h = hourNow();
  lk = lookAt(h);
  const sun = sunAt(h);
  room.setLight({ look: lk, sun, hour: h });
  sound.day = sun.moon ? 0 : Math.min(1, sun.up * 1.6 + 0.1);
  // the backdrop: the sky's colour, deepened
  const c = mix(mix(lk.top, lk.mid, 0.3), [14, 14, 26], 0.68);
  body.style.setProperty('--r-bg', `rgb(${c.map(v => Math.round(v)).join(',')})`);
}
relight();

// ---------- size: the room at a whole number of screen pixels per art pixel, in the middle ----------
let unit = 1;            // an art pixel, in CSS pixels
const at = { x: 0, y: 0 };   // the room's top left corner, in CSS pixels
function fit(): void {
  const dpr = window.devicePixelRatio || 1;
  const top = 12;
  const dw = innerWidth * dpr, dh = (innerHeight - top - 12) * dpr;
  const s = Math.max(1, Math.floor(Math.min(dw / (RW + 8), dh / (RH + 4))));
  unit = s / dpr;
  const w = RW * unit, h = RH * unit;
  // (on whole device pixels)
  at.x = Math.round(((innerWidth - w) / 2) * dpr) / dpr;
  at.y = Math.round((top + Math.max(0, (innerHeight - top - 12 - h) / 2)) * dpr) / dpr;
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  canvas.style.left = `${at.x}px`; canvas.style.top = `${at.y}px`;
  placeTags();
}
let resizeT = 0;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = window.setTimeout(fit, 120); });

// ---------- the places ----------
interface PlaceHandle { begin(ctx: AudioContext): void; enter(): void; leave(): Promise<void> }
type Mount = (host: HTMLElement, opts: { embedded: boolean; onBack: () => void }) => PlaceHandle;
interface Dest {
  id: string; spot: SpotId; name: string; says: string; snd: 'sea' | 'trees' | 'beat';
  load: () => Promise<Mount>; mod: Promise<Mount> | null; handle: PlaceHandle | null;
  host: HTMLElement; btn: HTMLButtonElement; tag: HTMLElement; href: string;
}
const HOW: Record<string, { spot: SpotId; snd: Dest['snd']; load: () => Promise<Mount> }> = {
  shallows: { spot: SPOT.tank, snd: 'sea', load: () => import('../ocean/main').then(m => m.mountOcean) },
  undergrowth: { spot: SPOT.window, snd: 'trees', load: () => import('../forest/main').then(m => m.mountForest) },
  homebase: { spot: SPOT.desk, snd: 'beat', load: () => import('../home/main').then(m => m.mountHome) },
};
const spots = $('spots');
const dests: Dest[] = [];
const bySpot = new Map<number, Dest>();
for (const p of PLACES) {
  const how = HOW[p.id];
  if (!how || !p.href) continue;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'r-spot';
  btn.setAttribute('aria-label', p.says);
  const tag = document.createElement('span');
  tag.className = 'r-tag';
  tag.setAttribute('aria-hidden', 'true');
  tag.textContent = p.name;
  spots.append(btn, tag);
  const host = document.createElement('div');
  host.className = 'l-place';
  host.dataset.host = p.id;
  host.inert = true;
  document.body.append(host);
  const d: Dest = { id: p.id, spot: how.spot, name: p.name, says: p.says, snd: how.snd, load: how.load, mod: null, handle: null, host, btn, tag, href: p.href };
  dests.push(d);
  bySpot.set(how.spot, d);
  btn.addEventListener('focus', () => { focused = d.spot; });
  btn.addEventListener('blur', () => { if (focused === d.spot) focused = 0; });
  btn.addEventListener('click', () => { void dive(d); });
}
/** The names (over each place) and the buttons (on them), where the room is. */
function placeTags(): void {
  for (const d of dests) {
    const b = room.box[d.spot];
    d.btn.style.left = `${at.x + b.x0 * unit}px`; d.btn.style.top = `${at.y + b.y0 * unit}px`;
    d.btn.style.width = `${(b.x1 - b.x0) * unit}px`; d.btn.style.height = `${(b.y1 - b.y0) * unit}px`;
    // (the window's name over it; the tank's and the desk's under them, clear of the neon and the clock)
    const cx = (b.x0 + b.x1) / 2, below = d.spot !== SPOT.window, y = below ? b.y1 + 3 : b.y0 - 2;
    d.tag.style.left = `${Math.round(at.x + cx * unit)}px`; d.tag.style.top = `${Math.round(at.y + y * unit)}px`;
    d.tag.classList.toggle('below', below);
  }
}

// ---------- pointing ----------
let pointed = 0, focused = 0;
const glow: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
const spotAt = (e: PointerEvent): number => {
  const x = Math.floor((e.clientX - at.x) / unit), y = Math.floor((e.clientY - at.y) / unit);
  if (x < 0 || y < 0 || x >= RW || y >= RH) return 0;
  return room.id[y * RW + x];
};
canvas.addEventListener('pointermove', e => {
  if (mode !== 'room') return;
  pointed = e.pointerType === 'mouse' ? spotAt(e) : 0;
  canvas.classList.toggle('on-spot', pointed > 0);
});
canvas.addEventListener('pointerleave', () => { pointed = 0; canvas.classList.remove('on-spot'); });
let downAt: { x: number; y: number; s: number } | null = null;
canvas.addEventListener('pointerdown', e => { wake(); downAt = { x: e.clientX, y: e.clientY, s: spotAt(e) }; });
canvas.addEventListener('pointerup', e => {
  const s = spotAt(e);
  if (downAt && s && s === downAt.s && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 12) { const d = bySpot.get(s); if (d) void dive(d); }
  downAt = null;
});
window.addEventListener('keydown', () => { if (mode === 'room') wake(); });

/** The first click, tap or key: start the sound. */
let woken = false;
function wake(): void {
  if (woken) return;
  woken = true;
  sound.start();
}

// ---------- mute ----------
const ICON = {
  on: pix(['...X....', '..XX.X..', 'XXXX..X.', 'XXXX..X.', 'XXXX..X.', '..XX.X..', '...X....']),
  off: pix(['...X....', '..XX....', 'XXXX.X.X', 'XXXX..X.', 'XXXX.X.X', '..XX....', '...X....']),
};
const muteBtn = $<HTMLButtonElement>('mute');
function showMute(): void {
  muteBtn.innerHTML = sound.muted ? ICON.off : ICON.on;
  muteBtn.setAttribute('aria-pressed', String(sound.muted));
  muteBtn.setAttribute('aria-label', sound.muted ? 'Sound off (tap to turn on)' : 'Sound on (tap to turn off)');
  muteBtn.title = sound.muted ? 'Sound off' : 'Sound on';
}
muteBtn.addEventListener('click', () => { sound.setMuted(!sound.muted); if (!sound.started && !sound.muted) sound.start(); showMute(); });
showMute();

// ---------- the opening ----------
fit();
let seen = false;
try { seen = sessionStorage.getItem('ecosynth.room') === '1'; sessionStorage.setItem('ecosynth.room', '1'); } catch { /* storage blocked */ }
requestAnimationFrame(() => requestAnimationFrame(() => body.classList.add('lit')));
setTimeout(() => { spots.classList.add('in'); spots.inert = false; }, seen ? 600 : 1800);
/** When each place's outline lights up once, in turn (seconds from the start). */
const hintAt = seen ? Infinity : 2.6;
/** The neon: off, then (once the room is in) it flickers on and stays on. Coming back in the same visit, it's on. */
const neonAt = seen ? -1 : 1.3;
const FLICKER = [[0, 0.07], [0.19, 0.24], [0.5, 0.58], [0.66, Infinity]];
function neonLevel(t: number): number {
  const u = t - neonAt;
  if (u < 0) return 0;
  if (reduced.matches) return Math.min(1, u / 0.8);
  return FLICKER.some(([a, b]) => u >= a && u < b) ? 1 : 0.12 * Math.max(0, 1 - u);
}
// (a #place in the address, from a reload: just the room)
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

// ---------- the tank's sea (the card's worker, as SHALLOWS was last left) ----------
let seaWorker: Worker | null = null;
try {
  seaWorker = new Worker(new URL('../landing/reef.worker.ts', import.meta.url), { type: 'module' });
  const sw = TANK_W * 3, sh = TANK_H * 3;
  seaWorker.onmessage = (e: MessageEvent<{ px: Uint8ClampedArray }>) => room.setSea(e.data.px, sw, sh);
  seaWorker.postMessage({ type: 'start', w: sw, h: sh, sea: lastSea() });
} catch { /* no workers: plain water */ }
const restSea = (on: boolean) => seaWorker?.postMessage({ type: 'pause', on });

// ---------- going in, and coming back out ----------
type Mode = 'room' | 'diving' | 'there' | 'rising';
let mode: Mode = 'room';
let here: Dest | null = null;
/** Where the browser's history says we should be: a place's id, or null for the room (Back and Forward can change it mid-way). */
let want: string | null = null;
const wait = (s: number) => new Promise<void>(r => setTimeout(r, s * 1000));
const load = (d: Dest): Promise<Mount> => {
  if (!d.mod) { d.mod = d.load(); d.mod.catch(() => { d.mod = null; }); }
  return d.mod;
};
const PLACE_UI = '.o-bar, .o-panel, .o-edge, .hb-nav';
/** How the room moves to put a place in the middle of the screen and fill it. */
function zoomTo(d: Dest): { k: number; tx: number; ty: number } {
  const f = room.focus(d.spot);
  const fw = (f.x1 - f.x0) * unit, fh = (f.y1 - f.y0) * unit;
  const cx = at.x + ((f.x0 + f.x1) / 2) * unit, cy = at.y + ((f.y0 + f.y1) / 2) * unit;
  const k = Math.min(24, Math.max(innerWidth / fw, innerHeight / fh) * 1.08);
  // (the canvas turns about its top left corner: move it so the place's middle lands in the screen's)
  return { k, tx: innerWidth / 2 - (cx - at.x) * k - at.x, ty: innerHeight / 2 - (cy - at.y) * k - at.y };
}

async function dive(d: Dest, fromHistory = false): Promise<void> {
  if (mode !== 'room') return;
  mode = 'diving';
  here = d;
  want = d.id;
  const ctx = unlockAudio();
  if (!sound.started) sound.start();
  const mod = load(d);
  if (!fromHistory) history.pushState({ place: d.id }, '', `#${d.id}`);
  body.classList.add('leaving');
  spots.inert = true;
  sound.point(d.snd);
  sound.setLevel(0, 0.5);
  const still = reduced.matches;
  const z = zoomTo(d);
  const zoom = still
    ? canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: 'ease-in', fill: 'forwards' })
    : canvas.animate([{ transform: 'none' }, { transform: `translate(${z.tx}px, ${z.ty}px) scale(${z.k})` }], { duration: 1500, easing: 'cubic-bezier(.6, 0, .35, 1)', fill: 'forwards' });
  const mount = await mod.catch(() => null);
  if (!mount) { location.href = d.href; return; }
  await wait(still ? 0.3 : 1.0);
  // the place comes up out of it
  const host = d.host;
  host.classList.add('on', 'arriving');
  if (!d.handle) {
    d.handle = mount(host, { embedded: true, onBack: () => { if (history.state?.place) history.back(); else void rise(); } });
    d.handle.enter();
    d.handle.begin(ctx);
  } else d.handle.enter();
  restSea(true);
  const show = host.animate(still ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'scale(1.06)' }, { opacity: 1, transform: 'none' }],
    { duration: still ? 600 : 900, easing: 'cubic-bezier(.3, .6, .3, 1)', fill: 'both' });
  await Promise.all([show.finished.catch(() => {}), zoom.finished.catch(() => {})]);
  host.classList.remove('arriving');
  for (const el of host.querySelectorAll<HTMLElement>(PLACE_UI)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' });
  mode = 'there';
  body.classList.add('away');
  body.classList.remove('leaving');
  muteBtn.inert = true;
  host.inert = false;
  if (want !== d.id) void rise();
}

async function rise(): Promise<void> {
  if (mode === 'diving') { want = null; return; }
  if (mode !== 'there' || !here) return;
  const d = here;
  mode = 'rising';
  want = null;
  const still = reduced.matches;
  const host = d.host;
  host.inert = true;
  host.classList.add('arriving');
  body.classList.remove('away');
  muteBtn.inert = false;
  loop();
  const leaving = d.handle?.leave() ?? Promise.resolve();
  sound.point(null);
  sound.setLevel(1, 0.6);
  restSea(false);
  const z = zoomTo(d);
  const hide = host.animate([{ opacity: 1 }, { opacity: 0 }], { duration: still ? 500 : 700, easing: 'ease-in', fill: 'forwards' });
  const zoom = still
    ? canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: 'ease-out', fill: 'forwards' })
    : canvas.animate([{ transform: `translate(${z.tx}px, ${z.ty}px) scale(${z.k})` }, { transform: 'none' }], { duration: 1400, easing: 'cubic-bezier(.65, 0, .4, 1)', fill: 'forwards' });
  await hide.finished.catch(() => {});
  host.classList.remove('on', 'arriving');
  for (const a of host.getAnimations()) a.cancel();
  await Promise.all([zoom.finished.catch(() => {}), leaving]);
  for (const a of canvas.getAnimations()) a.cancel();
  spots.inert = false;
  mode = 'room';
  here = null;
  if (want) { const n = dests.find(q => q.id === want); if (n) void dive(n, true); }
}

// Back and Forward
window.addEventListener('popstate', () => {
  const p = history.state?.place;
  want = typeof p === 'string' && dests.some(q => q.id === p) ? p : null;
  if (mode === 'there' && want !== here?.id) void rise();
  else if (want && mode === 'room') void dive(dests.find(q => q.id === want)!, true);
});
// fetch the places in the background, once the room is up (one after the other)
setTimeout(() => {
  const idle = (window as Window & { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback ?? setTimeout;
  const next = (i: number) => { if (i < dests.length) idle(() => { void load(dests[i]).catch(() => {}).finally(() => next(i + 1)); }); };
  next(0);
}, 5000);

// ---------- the frame ----------
let t = 0, last = performance.now(), lightT = 20;
function draw(dt: number): void {
  t += dt;
  lightT -= dt;
  if (lightT <= 0) { lightT = 20; relight(); }
  // each place's outline: up while it's pointed at (or focused), and once in turn at the start
  const on = mode === 'room' ? (pointed || focused) : mode === 'diving' && here ? here.spot : 0;
  for (const d of dests) {
    const want = on === d.spot ? 1 : 0;
    glow[d.spot] += (want - glow[d.spot]) * (1 - Math.exp(-dt * (want ? 12 : 5)));
    d.tag.classList.toggle('on', mode === 'room' && on === d.spot);
  }
  if (mode === 'room') sound.point(on ? bySpot.get(on)!.snd : null);
  const hint = (s: number) => { const u = t - hintAt - (s - 1) * 0.35; return u > 0 && u < 0.9 ? Math.sin((u / 0.9) * Math.PI) * 0.7 : 0; };
  const hover = dests.map(d => ({ id: d.spot, k: Math.max(glow[d.spot] * 0.9, hint(d.spot)) }));
  // the pads light with the beat you hear (while the desk is pointed at)
  const beat = on === SPOT.desk && sound.started && !sound.muted ? 1 : 0;
  for (const k of sound.takeSteps()) room.hit(k + Math.floor(Math.random() * 3) * 4);
  sound.update(t);
  room.neon = neonLevel(t);
  px.fill(0);
  room.draw(px, RW, RH, 0, 0, t, dt, hover, beat, reduced.matches);
  g.putImageData(img, 0, 0);
}

let looping = false;
function frame(now: number): void {
  if (mode === 'there' || document.hidden) { looping = false; return; }
  requestAnimationFrame(frame);
  const dt = (now - last) / 1000;
  if (dt < 1 / 62) return;
  last = now;
  draw(Math.min(dt, 0.1));
}
function loop(): void {
  if (looping) return;
  looping = true;
  last = performance.now();
  requestAnimationFrame(frame);
}
draw(0);
loop();
document.addEventListener('visibilitychange', () => {
  if (mode === 'there') return;
  sound.hidden(document.hidden);
  restSea(document.hidden);
  if (!document.hidden) loop();
});

// for testing from the browser console
Object.assign(window, { room: { room, sound, dests, get mode() { return mode; }, get at() { return here?.id ?? null; }, dive: (id: string) => { const d = dests.find(q => q.id === id); if (d) void dive(d); }, draw } });
