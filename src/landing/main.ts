// main.ts (landing) — the site's front page: a living pixel sky (sky.ts,
// clouds.ts, birds.ts) with soft wind and the odd chirp (sound.ts).
//
// OPENING. The screen starts black; the sky fades in over about two seconds
// with the clouds and birds already moving. The title, ECOSYNTH, fades in over
// the sky, stays a moment, and fades out again; then the places to go fade
// in, one card after the other (places.ts). Coming back in the same visit,
// the cards come straight away.
//
// THE CARDS. SHALLOWS shows its sea live (preview.ts), as you left it; pointed
// at or focused, the card lifts and its sea quickens. The place still to come
// shows drifting fog (fog.ts) and only wobbles when pressed.
//
// TOUCH. Moving the mouse (or tilting a phone) shifts the cloud depths a
// little against each other. Birds veer away from the cursor. A click or
// tap on the sky makes a soft puff and scatters the birds nearby; dragging
// blows the clouds along. The first click, tap or key press starts the sound.
//
// Two canvases, both low-resolution and scaled up crisp: the sky with the far
// and middle clouds, the bank of cloud along the bottom and the birds behind
// the page's content, and the nearest clouds in front of it (they never take
// clicks).

import './landing.css';
import { pix } from '../shared/pix';
import { Sky, lookAt, sunAt, type SkyLook } from './sky';
import { Clouds } from './clouds';
import { Birds } from './birds';
import { SkySound } from './sound';
import { buildCards } from './places';
import { ReefPreview } from './preview';
import { Fog } from './fog';

// The synth that used to live here kept its settings under "orbit.*": clear them out once.
try {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k && k.startsWith('orbit.')) localStorage.removeItem(k);
  }
} catch { /* storage blocked: nothing to clear */ }

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const back = $<HTMLCanvasElement>('sky'), front = $<HTMLCanvasElement>('near');
const gb = back.getContext('2d')!, gf = front.getContext('2d')!;
const body = document.body;

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let calm = reduced.matches ? 0.4 : 1;
reduced.addEventListener('change', () => { calm = reduced.matches ? 0.4 : 1; birds.calm = calm < 1 ? 0.5 : 1; });

// ---------- the time of day ----------
// the visitor's clock, or ?hour=18.5 to look at another time
const fixedHour = (() => { const h = parseFloat(new URLSearchParams(location.search).get('hour') ?? ''); return Number.isFinite(h) ? h : null; })();
const hourNow = () => { if (fixedHour !== null) return fixedHour; const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; };
let lk: SkyLook = lookAt(hourNow());
let sun = sunAt(hourNow());

// ---------- the pieces ----------
const sky = new Sky(), clouds = new Clouds(), birds = new Birds(), sound = new SkySound();
birds.calm = calm < 1 ? 0.5 : 1;
let W = 0, H = 0;
let img!: ImageData, px!: Int32Array, imgF!: ImageData, pxF!: Int32Array;

/** About as many pixels as SHALLOWS shows at Medium, so the pixels match. */
const TARGET = 32400;
function fit(): void {
  const dpr = window.devicePixelRatio || 1;
  const dw = Math.round(window.innerWidth * dpr), dh = Math.round(window.innerHeight * dpr);
  const sd = Math.max(1, Math.round(Math.sqrt((dw * dh) / TARGET)));
  const w = Math.ceil(dw / sd), h = Math.ceil(dh / sd);
  if (w !== W || h !== H) {
    W = w; H = h;
    for (const c of [back, front]) { c.width = W; c.height = H; }
    img = new ImageData(W, H); px = new Int32Array(img.data.buffer);
    imgF = new ImageData(W, H); pxF = new Int32Array(imgF.data.buffer);
    sky.resize(W, H, lk, sun);
    clouds.resize(W, H);
    clouds.setLook(lk, sun.x);
    birds.resize(W, H);
  }
  for (const c of [back, front]) { c.style.width = `${(W * sd) / dpr}px`; c.style.height = `${(H * sd) / dpr}px`; }
}
fit();
birds.seed();
let resizeT = 0;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = window.setTimeout(fit, 120); });

// ---------- parallax, the cursor, wind ----------
const aim = { x: 0, y: 0 };      // where the view leans (−1…1), from the mouse or the tilt
const lean = { x: 0, y: 0 };     // … eased toward it
const cursor = { x: 0, y: 0, on: false };
const PAR = 5;                   // how far (in pixels) the nearest clouds shift at most
const toSky = (e: PointerEvent) => [(e.clientX / window.innerWidth) * W, (e.clientY / window.innerHeight) * H] as const;
const onPage = (e: Event) => !(e.target as HTMLElement).closest('button, a, [role="button"]');

window.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') { aim.x = (e.clientX / window.innerWidth) * 2 - 1; aim.y = (e.clientY / window.innerHeight) * 2 - 1; }
  [cursor.x, cursor.y] = toSky(e);
  cursor.on = e.pointerType === 'mouse' || e.buttons > 0;
  if (drag && e.pointerId === drag.id) {
    const now = performance.now(), dt = Math.max(0.008, (now - drag.t) / 1000);
    const vx = (cursor.x - drag.x) / dt;
    clouds.gust = Math.max(-60, Math.min(60, clouds.gust + vx * 0.08 * calm));
    drag.x = cursor.x; drag.t = now;
  }
});
document.addEventListener('pointerleave', () => { cursor.on = false; });
let drag: { id: number; x: number; t: number } | null = null;
window.addEventListener('pointerdown', e => {
  wake();
  if (!onPage(e)) return;
  const [x, y] = toSky(e);
  cursor.x = x; cursor.y = y; cursor.on = true;
  clouds.puff(x, y);
  birds.scatter(x, y);
  drag = { id: e.pointerId, x, t: performance.now() };
});
const letGo = (e: PointerEvent) => { if (drag?.id === e.pointerId) drag = null; if (e.pointerType !== 'mouse') cursor.on = false; };
window.addEventListener('pointerup', letGo);
window.addEventListener('pointercancel', letGo);
window.addEventListener('keydown', () => wake());

// a phone's tilt leans the view too (iPhone asks first, on the first tap)
let tiltBase: { b: number; g: number } | null = null;
function onTilt(e: DeviceOrientationEvent): void {
  if (e.beta === null || e.gamma === null) return;
  tiltBase ??= { b: e.beta, g: e.gamma };
  aim.x = Math.max(-1, Math.min(1, (e.gamma - tiltBase.g) / 25));
  aim.y = Math.max(-1, Math.min(1, (e.beta - tiltBase.b) / 25));
}
type AskTilt = { requestPermission?: () => Promise<'granted' | 'denied'> };
const askTilt = (DeviceOrientationEvent as unknown as AskTilt).requestPermission;
if (!askTilt) window.addEventListener('deviceorientation', onTilt);

/** The first click, tap or key: start the sound, and (on iPhone) ask for the tilt. */
let woken = false;
function wake(): void {
  if (woken) return;
  woken = true;
  sound.start();
  if (askTilt) askTilt().then(s => { if (s === 'granted') window.addEventListener('deviceorientation', onTilt); }).catch(() => { /* no tilt */ });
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
// draw a first frame, then fade the sky in; the title follows, then leaves
const title = $('title'), places = $('places');
requestAnimationFrame(() => requestAnimationFrame(() => body.classList.add('lit')));
const showCards = () => { places.classList.add('in'); places.inert = false; };
let seen = false;
try { seen = sessionStorage.getItem('ecosynth.seen') === '1'; sessionStorage.setItem('ecosynth.seen', '1'); } catch { /* storage blocked */ }
if (seen) { title.hidden = true; setTimeout(showCards, 900); }
else {
  setTimeout(() => title.classList.add('in'), 1300);
  setTimeout(() => title.classList.add('out'), 4800);
  setTimeout(() => { showCards(); }, 5700);
  setTimeout(() => { title.hidden = true; }, 6600);
}

// ---------- the cards ----------
const pictures: { tick(dt: number): void }[] = [];
let reef: ReefPreview | null = null;
for (const { place, card, canvas } of buildCards(places)) {
  if (place.picture === 'reef') {
    const p = (reef = new ReefPreview(canvas));
    const quick = (on: boolean) => () => { p.fast = on; };
    card.addEventListener('pointerenter', quick(true));
    card.addEventListener('pointerleave', quick(false));
    card.addEventListener('focus', quick(true));
    card.addEventListener('blur', quick(false));
  } else pictures.push(new Fog(canvas));
  card.addEventListener('click', () => {
    if (place.href) { go(place.href); return; }
    // not open yet: a little wobble (begun afresh on each press)
    card.classList.remove('wobble');
    void card.offsetWidth;
    card.classList.add('wobble');
  });
  card.addEventListener('animationend', e => { if (e.animationName === 'l-wobble') card.classList.remove('wobble'); });
}
/** Go to a place. (For now an ordinary page change; the dive comes next.) */
function go(href: string): void { location.href = href; }

// ---------- the frame ----------
let t = 0, last = performance.now(), lookT = 0;
function draw(dt: number): void {
  t += dt;
  // the time of day moves on (checked every couple of seconds)
  lookT -= dt;
  if (lookT <= 0) {
    lookT = 2;
    const h = hourNow();
    lk = lookAt(h); sun = sunAt(h);
    clouds.setLook(lk, sun.x);
  }
  const k = 1 - Math.exp(-dt * 2.5);
  const tx = calm < 1 ? 0 : aim.x, ty = calm < 1 ? 0 : aim.y;
  lean.x += (tx - lean.x) * k; lean.y += (ty - lean.y) * k;
  const ox = -lean.x * PAR, oy = -lean.y * PAR * 0.6;

  for (const p of pictures) p.tick(dt);
  clouds.update(dt, t, calm);
  birds.update(dt, t, cursor);
  sky.step(t, lk, sun);

  px.set(sky.bg);
  sky.drawStars(px, t);
  clouds.draw(px, 0, ox, oy);
  birds.draw(px, false, lk.bird, lk.mid, ox, oy);
  clouds.draw(px, 1, ox, oy);
  clouds.draw(px, 2, ox, oy);
  clouds.drawPuffs(px);
  birds.draw(px, true, lk.bird, lk.mid, ox, oy);
  gb.putImageData(img, 0, 0);

  pxF.fill(0);
  clouds.draw(pxF, 3, ox, oy);
  gf.putImageData(imgF, 0, 0);

  const b = birds.any();
  sound.update(t, clouds.gust, b ? (b.x / W) * 2 - 1 : null);
}

// up to 60 frames a second; in a background tab the browser stops this loop
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = (now - last) / 1000;
  if (dt < 1 / 62) return;
  last = now;
  draw(Math.min(dt, 0.1));
}
draw(0);
requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => { sound.hidden(document.hidden); reef?.pause(document.hidden); last = performance.now(); });

// for testing from the browser console
Object.assign(window, { sky: { sky, clouds, birds, sound, pictures, reef, get W() { return W; }, get H() { return H; }, draw } });
