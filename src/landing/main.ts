// main.ts (landing) — the site's front page: a living pixel sky (sky.ts,
// clouds.ts, birds.ts) with soft wind and the odd chirp (sound.ts).
//
// OPENING. The screen starts black; the sky fades in over about two seconds
// with the clouds and birds already moving. The title, ENVIROSYNTH, fades in
// over the sky; then the places to go fade in below it, one card after the
// other (places.ts). Coming back in the same visit, they come straight away.
//
// THE CARDS. SHALLOWS shows its sea live (preview.ts), as you left it; pointed
// at or focused, the card lifts and its sea quickens. The place still to come
// shows drifting fog (fog.ts) and only wobbles when pressed.
//
// THE DIVE. Choosing SHALLOWS: the other card fades, the chosen one swells
// away, and we fall: the clouds grow and rush up past us (the near ones
// faster), the birds whip by, the wind roars, and white fog closes over
// everything. Under the fog SHALLOWS is put in place on this same page (the
// click that chose it is what lets its sound start: browsers only allow sound
// to begin from a press), then the fog clears as we come down onto the reef,
// slowing to a soft landing; the wind gives way to the sea's sound. The
// address becomes ocean.html, so the browser's Back rises back up: the sea's
// sound fades, the sea falls away into fog, we come up through the clouds and
// the cards come back. SHALLOWS' own Back button does the same. With reduced
// motion it's a plain crossfade through the fog both ways.
//
// TOUCH. Moving the mouse (or tilting a phone) shifts the cloud depths a
// little against each other. Birds veer away from the cursor. A click or
// tap on the sky makes a soft puff and scatters the birds nearby; dragging
// blows the clouds along. The first click, tap or key press starts the sound.
//
// The canvases, all low-resolution and scaled up crisp. Behind the page's
// content: the sky (with the far birds), one for each depth of cloud (far,
// middle, the bank), and the near birds and click puffs. In front of it (they
// never take clicks): the nearest clouds, and the fog. Each depth's clouds are
// drawn on whole pixels and their canvas slid by the part of a pixel left
// over, so even the slowest drift is smooth.

import './landing.css';
import { pix } from '../shared/pix';
import { Sky, lookAt, sunAt, type SkyLook } from './sky';
import { Clouds } from './clouds';
import { Birds } from './birds';
import { SkySound } from './sound';
import { buildCards } from './places';
import { ReefPreview } from './preview';
import { Fog } from './fog';
import { unlockAudio } from '../shared/audio';
import { BAYER } from '../ocean/noise';
import type { OceanHandle } from '../ocean/main';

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
/** A canvas of its own for each depth of cloud (0–2 behind the page, 3 in front), and one for the birds and puffs. */
interface Sheet { cv: HTMLCanvasElement; g: CanvasRenderingContext2D; img: ImageData; px: Int32Array; fx: number; fy: number; blank: boolean }
const sheet = (before: HTMLElement, near = false): Sheet => {
  const cv = document.createElement('canvas');
  cv.className = `l-canvas${near ? ' l-near' : ''}`;
  cv.setAttribute('aria-hidden', 'true');
  before.before(cv);
  return { cv, g: cv.getContext('2d')!, img: new ImageData(1, 1), px: new Int32Array(1), fx: NaN, fy: NaN, blank: true };
};
const after = back.nextElementSibling as HTMLElement;
const depth = [sheet(after), sheet(after), sheet(after), sheet(front, true)];
const fxSheet = sheet(after);
let unit = 1;   // the size of an art pixel, in CSS pixels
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
    for (const d of [...depth, fxSheet]) {
      d.cv.width = W; d.cv.height = H;
      d.img = new ImageData(W, H); d.px = new Int32Array(d.img.data.buffer);
    }
    img = new ImageData(W, H); px = new Int32Array(img.data.buffer);
    imgF = new ImageData(W, H); pxF = new Int32Array(imgF.data.buffer);
    sky.resize(W, H, lk, sun);
    clouds.resize(W, H);
    clouds.setLook(lk, sun.x);
    birds.resize(W, H);
  }
  unit = sd / dpr;
  for (const c of [back, front, ...depth.map(d => d.cv), fxSheet.cv]) { c.style.width = `${W * unit}px`; c.style.height = `${H * unit}px`; }
  for (const d of depth) d.fx = NaN;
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
  if (mode !== 'sky') return;
  if (e.pointerType === 'mouse') { aim.x = (e.clientX / window.innerWidth) * 2 - 1; aim.y = (e.clientY / window.innerHeight) * 2 - 1; }
  [cursor.x, cursor.y] = toSky(e);
  cursor.on = e.pointerType === 'mouse' || e.buttons > 0;
  if (drag && e.pointerId === drag.id) {
    // (a click's little wobble isn't a drag: only once it has really moved)
    const now = performance.now(), dt = Math.max(0.016, (now - drag.t) / 1000);
    if (!drag.moving && Math.abs(cursor.x - drag.x0) > W * 0.03) drag.moving = true;
    if (drag.moving) {
      drag.v += ((cursor.x - drag.x) / dt - drag.v) * 0.3;
      clouds.gust = Math.max(-40, Math.min(40, clouds.gust + drag.v * dt * 1.5 * calm));
    }
    drag.x = cursor.x; drag.t = now;
  }
});
document.addEventListener('pointerleave', () => { cursor.on = false; });
let drag: { id: number; x0: number; x: number; t: number; v: number; moving: boolean } | null = null;
window.addEventListener('pointerdown', e => {
  if (mode === 'sea') return;
  wake();
  if (mode !== 'sky' || !onPage(e)) return;
  const [x, y] = toSky(e);
  cursor.x = x; cursor.y = y; cursor.on = true;
  clouds.puff(x, y);
  birds.scatter(x, y);
  drag = { id: e.pointerId, x0: x, x, t: performance.now(), v: 0, moving: false };
});
const letGo = (e: PointerEvent) => { if (drag?.id === e.pointerId) drag = null; if (e.pointerType !== 'mouse') cursor.on = false; };
window.addEventListener('pointerup', letGo);
window.addEventListener('pointercancel', letGo);
window.addEventListener('keydown', () => { if (mode !== 'sea') wake(); });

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
// draw a first frame, then fade the sky in; the title follows, then the cards below it
const title = $('title'), places = $('places');
// the title's plaque has a cluster of leaves at each end (the right one mirrored)
{
  const LEAVES = [
    '.....HLL.........',
    '....HLLLG........',
    '....LLLGGD.......',
    '....LLGGGD...HLL.',
    '.....GGGD...HLLLG',
    '......DD.S..LLGGD',
    '..HLL....S.LLGGD.',
    '.HLLLGG..S.GGDD..',
    'HLLLGGGDSSSDD....',
    'LLGGGDDDSSSSSSSSS',
    '.GGDD...SSS......',
    '..D....S...SLL...',
    '......S...HLLLG..',
    '..HLLGS...LLGGGD.',
    '.HLLGGD....GGDD..',
    '.LLGGD.....D.....',
    '..GGD............',
  ];
  const GREEN = { H: 'fill="#d7f59a"', L: 'fill="#8fd06a"', G: 'fill="#4f9a4a"', D: 'fill="#2d6438"', S: 'fill="#3d5a2e"' };
  const plaque = title.querySelector('.l-plaque')!;
  plaque.insertAdjacentHTML('afterbegin', `<i class="l-leaves" aria-hidden="true">${pix(LEAVES, GREEN)}</i>`);
  plaque.insertAdjacentHTML('beforeend', `<i class="l-leaves r" aria-hidden="true">${pix(LEAVES.map(r => [...r].reverse().join('')), GREEN)}</i>`);
}
const showCards = () => { title.classList.add('in'); places.classList.add('in'); places.inert = false; };
// back from SHALLOWS opened on its own page: we come up out of the fog
let risen = false, seen = false;
try {
  risen = sessionStorage.getItem('ecosynth.rise') === '1';
  sessionStorage.removeItem('ecosynth.rise');
  seen = sessionStorage.getItem('ecosynth.seen') === '1';
  sessionStorage.setItem('ecosynth.seen', '1');
} catch { /* storage blocked */ }
if (risen) body.classList.add('lit', 'instant');
else requestAnimationFrame(() => requestAnimationFrame(() => body.classList.add('lit')));
if (risen) { /* (the rise brings them) */ }
else if (seen) setTimeout(showCards, 900);
else {
  setTimeout(() => title.classList.add('in'), 1300);
  setTimeout(showCards, 3000);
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
  } else pictures.push(new Fog(canvas, place.tint));
  card.addEventListener('click', e => {
    if (place.id === 'shallows') { dive(card, e.detail === 0); return; }
    if (place.href) { location.href = place.href; return; }
    // not open yet: a little wobble (begun afresh on each press)
    card.classList.remove('wobble');
    void card.offsetWidth;
    card.classList.add('wobble');
  });
  card.addEventListener('animationend', e => { if (e.animationName === 'l-wobble') card.classList.remove('wobble'); });
}
const shallowsCard = places.querySelector<HTMLButtonElement>('[data-place="shallows"]')!;

// ---------- the dive, and rising back ----------
type Mode = 'sky' | 'diving' | 'sea' | 'rising';
let mode: Mode = 'sky';
/** Where the browser's history says we should be (Back and Forward can change it mid-way). */
let want: 'sky' | 'sea' = 'sky';
const wanted = () => want;   // (read afresh after a wait: Back may have changed it)
/** How far down through the clouds (0–1), and how much white fog covers the screen (0–1). */
const cam = { k: 0, fog: 0 };
interface Tween { key: keyof typeof cam; to: number; dur: number; ease: (x: number) => number; t: number; from: number }
let tweens: Tween[] = [];
function tween(key: keyof typeof cam, to: number, dur: number, ease: (x: number) => number, delay = 0): void {
  tweens = tweens.filter(w => w.key !== key);
  tweens.push({ key, to, dur, ease, t: -delay, from: NaN });
}
const inCubic = (x: number) => x * x * x, outCubic = (x: number) => 1 - (1 - x) ** 3;
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const wait = (s: number) => new Promise<void>(r => setTimeout(r, s * 1000));
const main = document.querySelector<HTMLElement>('.l-main')!;

// SHALLOWS lives in its own part of the site; it's fetched once the cards are up
// (so it's ready by the time anyone chooses it), and put in place under the fog.
type OceanModule = typeof import('../ocean/main');
let oceanMod: Promise<OceanModule> | null = null;
const loadOcean = () => (oceanMod ??= import('../ocean/main'));
let ocean: OceanHandle | null = null;
const host = document.createElement('div');
host.className = 'l-ocean';
host.inert = true;
front.before(host);
/** SHALLOWS' bar and panel stay out of sight until we've landed, then fade in. */
const OCEAN_UI = '.o-bar, .o-panel, .o-edge';

async function dive(card: HTMLElement, byKey: boolean, fromHistory = false): Promise<void> {
  if (mode !== 'sky') return;
  mode = 'diving';
  want = 'sea';
  // the press that chose SHALLOWS unlocks the sound (this has to happen now, inside it)
  const ctx = unlockAudio();
  if (!sound.started) sound.start();
  const mod = loadOcean();
  if (!fromHistory) history.pushState({ place: 'shallows' }, '', './ocean.html');
  const still = reduced.matches;
  body.classList.add('leaving');
  card.classList.add('chosen');
  places.inert = true;
  if (still) tween('fog', 1, 0.6, inOut);
  else {
    tween('k', 1, 1.7, inCubic);
    tween('fog', 1, 0.9, inOut, 0.75);
  }
  const ready = mod.catch(() => null);
  await wait(still ? 0.65 : 1.7);
  // under the fog: SHALLOWS in place, its sound starting as the wind dies away
  const m = await ready;
  if (!m) { location.href = './ocean.html'; return; }   // couldn't fetch it: go the plain way
  host.classList.add('on', 'arriving');
  if (!ocean) {
    ocean = m.mountOcean(host, { embedded: true, onBack: () => { if (history.state?.place) history.back(); else void rise(); } });
    ocean.enter();
    ocean.begin(ctx);
  } else ocean.enter();
  sound.setLevel(0, 0.6);
  reef?.pause(true);
  const zoom = still
    ? host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out', fill: 'both' })
    : host.animate([
      { transform: 'scale(.3)', opacity: 1 },
      { transform: 'scale(.62)', opacity: 1, offset: 0.3 },
      { transform: 'scale(1.016)', offset: 0.84 },
      { transform: 'scale(1)', opacity: 1 },
    ], { duration: 2000, easing: 'cubic-bezier(.33, .7, .3, 1)', fill: 'both' });
  tween('fog', 0, still ? 0.6 : 1.4, outCubic, 0.1);
  await zoom.finished.catch(() => {});
  // landed: the sky rests underneath
  host.classList.remove('arriving');
  for (const el of host.querySelectorAll<HTMLElement>(OCEAN_UI)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' });
  mode = 'sea';
  cam.k = 0; cam.fog = 0; tweens = [];
  body.classList.add('at-sea');
  body.classList.remove('leaving');
  card.classList.remove('chosen');
  places.classList.remove('in');
  title.classList.remove('in');
  main.inert = true;
  muteBtn.inert = true;
  if (byKey) host.querySelector<HTMLElement>('#back')?.focus();
  if (wanted() === 'sky') void rise();
}

async function rise(): Promise<void> {
  if (mode === 'diving') { want = 'sky'; return; }   // (rises once it has landed)
  if (mode !== 'sea' && !(mode === 'sky' && risen)) return;
  const fromPage = mode === 'sky';                   // back from SHALLOWS' own page: only the second half
  mode = 'rising';
  want = 'sky';
  const still = reduced.matches;
  const byKey = !!host.contains(document.activeElement) && document.activeElement !== document.body;
  body.classList.remove('at-sea');
  main.inert = false;
  muteBtn.inert = false;
  if (!fromPage && ocean) {
    // the sea's sound fades and the sea falls away into the fog (its bar and panel go first)
    host.classList.add('arriving');
    cam.k = still ? 0 : 1; cam.fog = 0;
    loop();
    sound.setLevel(1, 0.5);
    const leaving = ocean.leave();
    const fall = still
      ? host.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 700, fill: 'both' })
      : host.animate([{ transform: 'scale(1)' }, { transform: 'scale(.45)' }], { duration: 1250, easing: 'cubic-bezier(.55, 0, .8, .45)', fill: 'both' });
    tween('fog', 1, still ? 0.6 : 0.9, inOut, still ? 0 : 0.35);
    await Promise.all([fall.finished.catch(() => {}), leaving, wait(still ? 0.65 : 1.25)]);
    for (const a of host.getAnimations()) a.cancel();
    host.classList.remove('on');
    reef?.pause(false);
  } else {
    cam.k = still ? 0 : 1; cam.fog = 1;
    loop();
  }
  // up through the clouds, out of the fog; the cards come back
  if (!still) tween('k', 0, 1.9, outCubic);
  tween('fog', 0, still ? 0.6 : 1.3, outCubic, 0.15);
  await wait(still ? 0.4 : 0.9);
  showCards();
  if (byKey) shallowsCard.focus();
  await wait(still ? 0.3 : 1.0);
  mode = 'sky';
  if (wanted() === 'sea') void dive(shallowsCard, false, true);
}

// Back and Forward
window.addEventListener('popstate', () => {
  want = history.state?.place ? 'sea' : 'sky';
  if (want === 'sky' && mode === 'sea') void rise();
  else if (want === 'sea' && mode === 'sky') void dive(shallowsCard, false, true);
});
// once the cards are up, fetch SHALLOWS in the background
setTimeout(() => {
  const idle = (window as Window & { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback;
  (idle ?? setTimeout)(() => { void loadOcean().catch(() => { oceanMod = null; }); });
}, 7000);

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
  // the dive (or the rise): the clouds grow and slide up past us, and the fog
  for (const w of tweens) {
    w.t += dt;
    if (w.t < 0) continue;
    if (Number.isNaN(w.from)) w.from = cam[w.key];
    const p = Math.min(1, w.t / w.dur);
    cam[w.key] = w.from + (w.to - w.from) * w.ease(p);
  }
  tweens = tweens.filter(w => w.t < w.dur);
  const dy = oy - cam.k * H * 2.4, zoom = 1 + cam.k * 1.8;

  for (const p of pictures) p.tick(dt);
  clouds.update(dt, t, calm);
  birds.update(dt, t, cursor);
  sky.step(t, lk, sun);

  // while SHALLOWS is showing, it and the fog round it hide the sky completely:
  // the sky rests (keeping its last picture) and only the fog is drawn over the sea
  const seaOn = mode !== 'sky' && host.classList.contains('on');
  // (and its canvases are put away, so the browser needn't keep layering them in)
  const deep = seaOn && !reduced.matches;
  if (deep !== body.classList.contains('deep')) body.classList.toggle('deep', deep);
  if (!seaOn) {
    px.set(sky.bg);
    sky.drawStars(px, t);
    birds.draw(px, false, lk.bird, lk.mid, ox, dy, zoom);
    gb.putImageData(img, 0, 0);
    for (let i = 0; i < 3; i++) paintDepth(i, ox, dy, zoom);
    fxSheet.px.fill(0);
    clouds.drawPuffs(fxSheet.px);
    birds.draw(fxSheet.px, true, lk.bird, lk.mid, ox, dy, zoom);
    fxSheet.g.putImageData(fxSheet.img, 0, 0);
  }
  // (once SHALLOWS is showing, the near clouds are gone: only the fog is left over it)
  if (!seaOn) paintDepth(3, ox, dy, zoom);
  else if (!depth[3].blank) { depth[3].g.clearRect(0, 0, W, H); depth[3].blank = true; }

  pxF.fill(0);
  // while SHALLOWS is smaller than the screen (zooming in or away), the fog
  // stays thick all round it: we see it only through an opening in the cloud
  let open = 1;
  if (seaOn) open = host.getBoundingClientRect().width / innerWidth;
  if (cam.fog > 0.001 || open < 0.995) drawFog(cam.fog, open);
  gf.putImageData(imgF, 0, 0);

  const b = birds.any();
  sound.update(t, clouds.gust, b ? (b.x / W) * 2 - 1 : null, mode === 'diving' || mode === 'rising' ? Math.sin(Math.PI * Math.min(1, cam.k)) : 0);
}

/** One depth of cloud onto its canvas, and the canvas slid by the part of a pixel left over. */
function paintDepth(i: number, ox: number, oy: number, zoom: number): void {
  const d = depth[i];
  d.px.fill(0);
  const { fx, fy } = clouds.draw(d.px, i, ox, oy, zoom);
  d.g.putImageData(d.img, 0, 0);
  d.blank = false;
  // (only touch the style when it moves by a device pixel or more)
  const q = 1 / (window.devicePixelRatio || 1);
  const tx = Math.round((fx * unit) / q) * q, ty = Math.round((fy * unit) / q) * q;
  if (tx !== d.fx || ty !== d.fy) { d.fx = tx; d.fy = ty; d.cv.style.transform = `translate(${tx}px, ${ty}px)`; }
}

/**
 * White fog over everything, thickening in an ordered dither (two tones, the
 * thick part whitest). `open` < 1: SHALLOWS fills only that much of the
 * screen, so the fog is thick outside it and thins towards the middle, in an
 * opening that's round while small and squares up as it fills the screen.
 */
function drawFog(f: number, open = 1): void {
  const c = lk.cloud[0], m = lk.cloud[1];
  const pack = (r: number, g: number, b: number) => (0xff000000 | (b << 16) | (g << 8) | r) | 0;
  const thick = pack((c[0] + 255) >> 1, (c[1] + 255) >> 1, (c[2] + 255) >> 1), thin = pack(m[0] | 0, m[1] | 0, m[2] | 0);
  const hole = open < 0.995;
  const hw = Math.max(1, open * W / 2), hh = Math.max(1, open * H / 2);
  const band = 0.55 * (1 - open), round = 1 - open;
  for (let y = 0; y < H; y++) {
    const row = y * W, by = (y & 3) << 2;
    const ey = Math.abs(y + 0.5 - H / 2) / hh;
    for (let x = 0; x < W; x++) {
      let g = f;
      if (hole) {
        const ex = Math.abs(x + 0.5 - W / 2) / hw;
        const d = round * Math.sqrt(ex * ex + ey * ey) + (1 - round) * Math.max(ex, ey);
        const e = d >= 1 ? 1 : d <= 1 - band ? 0 : (d - 1 + band) / band;
        if (e > g) g = e;
        if (g <= 0) continue;
      }
      const th = BAYER[by | (x & 3)];
      if (g * 1.25 - 0.3 > th) pxF[row + x] = thick;
      else if (g * 1.25 > th) pxF[row + x] = thin;
    }
  }
}

// up to 60 frames a second; in a background tab the browser stops this loop,
// and while SHALLOWS is showing it rests
let looping = false;
function frame(now: number): void {
  if (mode === 'sea') { looping = false; return; }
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
if (risen) { cam.fog = 1; cam.k = reduced.matches ? 0 : 1; }
draw(0);
loop();
if (risen) void rise();
// a hidden tab: the sky's sound and the card's sea stop (SHALLOWS minds its own)
document.addEventListener('visibilitychange', () => {
  if (mode === 'sea') return;
  sound.hidden(document.hidden);
  reef?.pause(document.hidden);
  last = performance.now();
});

// for testing from the browser console
Object.assign(window, { sky: { sky, clouds, birds, sound, pictures, reef, cam, get mode() { return mode; }, get ocean() { return ocean; }, get W() { return W; }, get H() { return H; }, draw } });
