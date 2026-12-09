// main.ts (landing) — the site's front page: a living pixel sky (sky.ts,
// clouds.ts, birds.ts) with soft wind and the odd chirp (sound.ts).
//
// OPENING. The screen starts black; the sky fades in over about two seconds
// with the clouds and birds already moving. The title, ENVIROSYNTH, fades in
// over the sky; then the places to go fade in below it, one card after the
// other (places.ts). Coming back in the same visit, they come straight away.
//
// THE CARDS. SHALLOWS, UNDERGROWTH and HOMEBASE show their places live
// (preview.ts), as you left them; pointed at or focused, the card lifts and its picture
// quickens, and a little of the place's own sound slowly grows in (taste.ts). The place still to come shows drifting fog (fog.ts) and only
// wobbles when pressed.
//
// THE DIVE. Choosing a place: the other cards fade, the chosen one swells
// away, and we fall: the clouds grow and rush up past us (the near ones
// faster), the birds whip by, the wind roars, and white fog closes over
// everything. Under the fog the place is put in place on this same page (the
// click that chose it is what lets its sound start: browsers only allow sound
// to begin from a press). SHALLOWS: out of the fog we break through the last
// clouds, seen from above, their shadows on the water (seaward.ts), onto one spot of a
// wide sea that grows until the reef fills the screen. UNDERGROWTH: out of the cloud we're over
// the treetops and drop through them (canopy.ts), leaves and branches rushing
// past with the sun flickering through, the forest floor filling the gaps,
// slowing onto it. HOMEBASE: out of the cloud there's a city rooftop at dusk
// or at night (rooftop.ts), a skylight glowing in the middle of it; we fall
// through the skylight into the room and settle over the desk. The wind gives way to the place's own sound. The address
// becomes the place's page, so the browser's Back rises back up: its sound
// fades, it falls away (up through the trees for UNDERGROWTH) into fog, we
// come up through the clouds and the cards come back. The place's own Back
// button does the same. With reduced motion it's a plain crossfade through the
// fog both ways.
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
import { SPRIG, fadingLine, sprig, turn } from '../shared/ornaments';
import { Sky, lookAt, sunAt, type SkyLook } from './sky';
import { Clouds } from './clouds';
import { Birds } from './birds';
import { SkySound } from './sound';
import { buildCards } from './places';
import { deskPreview, forestPreview, reefPreview, type Preview } from './preview';
import { Canopy } from './canopy';
import { Seaward } from './seaward';
import { Rooftop } from './rooftop';
import { PALETTES, type Palette } from '../forest/palettes';
import { PALETTES as SEA_PALETTES, type Palette as SeaPalette } from '../ocean/palettes';
import { lastSea } from '../shared/shallows';
import { lastForest } from '../forest/last';
import { Fog } from './fog';
import { audioContext, unlockAudio } from '../shared/audio';
import { PlaceTaste, type MakeTaste } from './taste';
import { BAYER } from '../shared/noise';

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
  if (mode === 'there') return;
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
window.addEventListener('keydown', () => { if (mode !== 'there') wake(); });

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
muteBtn.addEventListener('click', () => {
  sound.setMuted(!sound.muted);
  if (!sound.started && !sound.muted) sound.start();
  if (sound.muted) for (const t of tastes.values()) t.stop(0.3);
  showMute();
});
showMute();

// ---------- the opening ----------
// draw a first frame, then fade the sky in; the title follows, then the cards below it
const title = $('title'), places = $('places');
// the title's plaque: leaves round two of its corners (top left, and the same
// sprig turned about at the bottom right), and a line out each side that
// breaks into dots as it goes
{
  const plaque = title.querySelector('.l-plaque')!;
  const line = fadingLine();
  plaque.insertAdjacentHTML('beforeend',
    `<i class="l-rule l" aria-hidden="true">${line}</i><i class="l-rule r" aria-hidden="true">${line}</i>` +
    `<i class="l-leaves tl" aria-hidden="true">${sprig()}</i><i class="l-leaves br" aria-hidden="true">${sprig(turn(SPRIG))}</i>`);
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
const previews: Preview[] = [];
/** A place put in place on this page (SHALLOWS, UNDERGROWTH): both answer the same way. */
interface PlaceHandle { begin(ctx: AudioContext): void; enter(): void; leave(): Promise<void> }
type Mount = (host: HTMLElement, opts: { embedded: boolean; onBack: () => void }) => PlaceHandle;
/** A place you can dive down to: its page, its code (fetched once), and the layer it's put in on this page. */
interface Dest {
  id: string; href: string; card: HTMLButtonElement; host: HTMLElement;
  load: () => Promise<Mount>;
  /** After the clouds: onto a wide sea (SHALLOWS), down through the trees (UNDERGROWTH), or through a rooftop's skylight (HOMEBASE). */
  way: Way;
  mod: Promise<Mount> | null;
  handle: PlaceHandle | null;
}
type Way = 'sea' | 'trees' | 'roof';
const HOW: Record<string, { load: () => Promise<Mount>; taste: MakeTaste; way: Way }> = {
  shallows: { load: () => import('../ocean/main').then(m => m.mountOcean), taste: () => import('../ocean/taste').then(m => m.tasteOcean), way: 'sea' },
  undergrowth: { load: () => import('../forest/main').then(m => m.mountForest), taste: () => import('../forest/taste').then(m => m.tasteForest), way: 'trees' },
  homebase: { load: () => import('../home/main').then(m => m.mountHome), taste: () => import('../home/taste').then(m => m.tasteHome), way: 'roof' },
};
/** Each place's card, pointed at (or focused from the keyboard), plays a little of its sound (taste.ts). */
const tastes = new Map<string, PlaceTaste>();
/** The site's context, if a taste may play now: the sound is on, and we're up in the sky. */
const tasteCtx = (): AudioContext | null => {
  const c = audioContext();
  return c && sound.started && !sound.muted && mode === 'sky' ? c : null;
};
const dests = new Map<string, Dest>();
/**
 * POINTING AT A CARD. A card is pointed at while the mouse (or a pen) is
 * over it: it lifts, its picture quickens, its taste grows in. That's kept
 * by where the pointer last moved, not by the browser saying it left: an
 * iPad hides its pointer after a moment's stillness and then calls that
 * leaving, though nothing has moved. So a card stays pointed at till the
 * pointer is seen somewhere else, or (on a computer) leaves the window.
 */
interface Pointable { card: HTMLElement; fast?: (on: boolean) => void; taste?: PlaceTaste }
const pointables = new Map<Element, Pointable>();
let pointed: Pointable | null = null;
const point = (p: Pointable | null): void => {
  if (p === pointed) return;
  if (pointed) { pointed.card.classList.remove('on'); pointed.fast?.(false); pointed.taste?.stop(); }
  pointed = p;
  if (p) { p.card.classList.add('on'); p.fast?.(true); const c = tasteCtx(); if (c) p.taste?.start(c); }
};
const iPadLike = navigator.maxTouchPoints > 0 && /Macintosh|iPad/.test(navigator.userAgent);
const pointedAt = (e: PointerEvent) => {
  if (mode !== 'sky' || e.pointerType === 'touch') return;   // (a finger never points: a tap goes straight in)
  if (e.clientX < 0 || e.clientY < 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) return;   // (a hidden pointer, "nowhere")
  const el = (e.target as Element | null)?.closest?.('.l-card');
  point(el ? pointables.get(el) ?? null : null);
};
window.addEventListener('pointermove', pointedAt);
window.addEventListener('pointerover', pointedAt);
window.addEventListener('pointerout', e => { if (!e.relatedTarget && !iPadLike && e.pointerType !== 'touch' && mode === 'sky') point(null); });
for (const { place, card, canvas } of buildCards(places)) {
  const pt: Pointable = { card };
  pointables.set(card, pt);
  if (place.picture === 'fog') pictures.push(new Fog(canvas, place.tint));
  else {
    const p = place.picture === 'reef' ? reefPreview(canvas) : place.picture === 'desk' ? deskPreview(canvas) : forestPreview(canvas);
    previews.push(p);
    pt.fast = on => { p.fast = on; };
    card.addEventListener('focus', () => { p.fast = true; });
    card.addEventListener('blur', () => { p.fast = pointed === pt; });
  }
  const how = HOW[place.id];
  if (how && place.href) {
    const host = document.createElement('div');
    host.className = 'l-place';
    host.dataset.host = place.id;
    host.inert = true;
    front.before(host);
    dests.set(place.id, { id: place.id, href: place.href, card, host, load: how.load, way: how.way, mod: null, handle: null });
    const taste = new PlaceTaste(how.taste);
    tastes.set(place.id, taste);
    pt.taste = taste;
    card.addEventListener('focus', () => { const c = tasteCtx(); if (c && card.matches(':focus-visible')) taste.start(c); });
    card.addEventListener('blur', () => { if (pointed !== pt) taste.stop(); });
  }
  card.addEventListener('click', e => {
    const d = dests.get(place.id);
    if (d) { void dive(d, e.detail === 0); return; }
    if (place.href) { location.href = place.href; return; }
    // not open yet: a little wobble (begun afresh on each press)
    card.classList.remove('wobble');
    void card.offsetWidth;
    card.classList.add('wobble');
  });
  card.addEventListener('animationend', e => { if (e.animationName === 'l-wobble') card.classList.remove('wobble'); });
}
/** The cards' live pictures rest while a place is showing (or the tab is hidden). */
let previewsAway = false;
const restPreviews = (away: boolean) => { previewsAway = away; for (const p of previews) p.pause(away || document.hidden); };

// ---------- the dive, and rising back ----------
type Mode = 'sky' | 'diving' | 'there' | 'rising';
let mode: Mode = 'sky';
/** The place we're at (or diving to, or rising from). */
let at: Dest | null = null;
/** Where the browser's history says we should be: a place's id, or null for the sky (Back and Forward can change it mid-way). */
let want: string | null = null;
const wanted = () => want;   // (read afresh after a wait: Back may have changed it)
/** How far down through the clouds (0–1), how much white fog covers the screen (0–1), and how far down through the trees (0–1). */
const cam = { k: 0, fog: 0, c: 1 };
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
const canopy = new Canopy();
let canopyPal: Palette = PALETTES[0];
const seaward = new Seaward();
const rooftop = new Rooftop();
let seaPal: SeaPalette = SEA_PALETTES[0];

// Each place lives in its own part of the site; it's fetched once the cards are
// up (so it's ready by the time anyone chooses it), and put in place under the fog.
const load = (d: Dest): Promise<Mount> => {
  if (!d.mod) { d.mod = d.load(); d.mod.catch(() => { d.mod = null; }); }
  return d.mod;
};
/** A place's bar and panel stay out of sight until we've landed, then fade in. */
const PLACE_UI = '.o-bar, .o-panel, .o-edge, .hb-nav';

async function dive(d: Dest, byKey: boolean, fromHistory = false): Promise<void> {
  if (mode !== 'sky') return;
  mode = 'diving';
  for (const t of tastes.values()) t.stop();
  at = d;
  want = d.id;
  // the press that chose it unlocks the sound (this has to happen now, inside it)
  const ctx = unlockAudio();
  if (!sound.started) sound.start();
  const mod = load(d);
  if (!fromHistory) history.pushState({ place: d.id }, '', d.href);
  const still = reduced.matches;
  body.classList.add('leaving');
  d.card.classList.add('chosen');
  places.inert = true;
  if (still) tween('fog', 1, 0.6, inOut);
  else {
    tween('k', 1, 1.7, inCubic);
    tween('fog', 1, 0.9, inOut, 0.75);
  }
  const ready = mod.catch(() => null);
  await wait(still ? 0.65 : 1.7);
  // under the fog: the place put in place, its sound starting as the wind dies away
  const mount = await ready;
  if (!mount) { location.href = d.href; return; }   // couldn't fetch it: go the plain way
  const host = d.host;
  host.classList.add('on', 'arriving');
  if (!d.handle) {
    d.handle = mount(host, { embedded: true, onBack: () => { if (history.state?.place) history.back(); else void rise(); } });
    d.handle.enter();
    d.handle.begin(ctx);
  } else d.handle.enter();
  sound.setLevel(0, 0.6);
  restPreviews(true);
  // UNDERGROWTH: out of the cloud, the treetops; down through them (the floor
  // showing through the gaps and filling the screen), slowing onto the floor
  // (SHALLOWS: through the last clouds, onto one spot of a wide sea)
  const trees = !still;
  if (trees) {
    if (d.way === 'trees') { canopyPal = PALETTES[lastForest().palette]; canopy.resize(W, H); }
    else if (d.way === 'roof') rooftop.resize(W, H);
    else { seaPal = SEA_PALETTES[lastSea().palette]; seaward.resize(W, H); }
    cam.c = 0;
    tween('c', 1, d.way === 'roof' ? 2.5 : 2.1, outCubic);
  }
  const zoom = still
    ? host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out', fill: 'both' })
    : host.animate([
      { transform: 'scale(.3)' },
      { transform: 'scale(.5)', offset: 0.35 },
      { transform: 'scale(1.016)', offset: 0.86 },
      { transform: 'scale(1)' },
    ], { duration: d.way === 'roof' ? 2500 : 2100, easing: 'cubic-bezier(.33, .7, .3, 1)', fill: 'both' });
  // (SHALLOWS: the fog clears at once, so the last clouds are there to pass)
  tween('fog', 0, still ? 0.6 : d.way === 'trees' ? 0.55 : 0.35, outCubic, 0.1);
  await zoom.finished.catch(() => {});
  // landed: the sky rests underneath
  host.classList.remove('arriving');
  for (const el of host.querySelectorAll<HTMLElement>(PLACE_UI)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' });
  mode = 'there';
  cam.k = 0; cam.fog = 0; cam.c = 1; tweens = [];
  gf.clearRect(0, 0, W, H);
  body.classList.add('away');
  body.classList.remove('leaving');
  d.card.classList.remove('chosen');
  point(null);
  places.classList.remove('in');
  title.classList.remove('in');
  main.inert = true;
  muteBtn.inert = true;
  if (byKey) host.querySelector<HTMLElement>('#back')?.focus();
  if (wanted() !== d.id) void rise();
}

async function rise(): Promise<void> {
  if (mode === 'diving') { want = null; return; }   // (rises once it has landed)
  if (mode !== 'there' && !(mode === 'sky' && risen)) return;
  const fromPage = mode === 'sky';                  // back from a place's own page: only the second half
  risen = false;
  const d = at;
  mode = 'rising';
  want = null;
  const still = reduced.matches;
  const byKey = !!d && d.host.contains(document.activeElement) && document.activeElement !== document.body;
  body.classList.remove('away');
  main.inert = false;
  muteBtn.inert = false;
  if (!fromPage && d?.handle) {
    // the place's sound fades and it falls away (its bar and panel go first):
    // under the trees, up through them as they close in over the floor; then the fog
    const host = d.host;
    const trees = !still;
    host.classList.add('arriving');
    cam.k = still ? 0 : 1; cam.fog = 0; cam.c = 1;
    loop();
    sound.setLevel(1, 0.5);
    const leaving = d.handle.leave();
    const dur = trees ? 1.9 : 1.25;
    const fall = still
      ? host.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 700, fill: 'both' })
      : host.animate([{ transform: 'scale(1)' }, { transform: 'scale(.45)' }], { duration: dur * 1000, easing: trees ? 'cubic-bezier(.45, 0, .7, .6)' : 'cubic-bezier(.55, 0, .8, .45)', fill: 'both' });
    // (up through the trees: lifting off slowly, then they rush past and close in below)
    if (trees) tween('c', 0, dur - 0.1, x => x * x);
    tween('fog', 1, still ? 0.6 : trees ? 0.7 : 0.9, inOut, still ? 0 : trees ? 1.15 : 0.35);
    await Promise.all([fall.finished.catch(() => {}), leaving, wait(still ? 0.65 : dur)]);
    for (const a of host.getAnimations()) a.cancel();
    host.classList.remove('on');
    cam.c = 1;
    restPreviews(false);
  } else {
    cam.k = still ? 0 : 1; cam.fog = 1;
    loop();
  }
  // up through the clouds, out of the fog; the cards come back
  if (!still) tween('k', 0, 1.9, outCubic);
  tween('fog', 0, still ? 0.6 : 1.3, outCubic, 0.15);
  await wait(still ? 0.4 : 0.9);
  showCards();
  if (byKey && d) d.card.focus();
  await wait(still ? 0.3 : 1.0);
  mode = 'sky';
  at = null;
  const next = wanted();
  if (next && dests.has(next)) void dive(dests.get(next)!, false, true);
}

// Back and Forward
window.addEventListener('popstate', () => {
  const p = history.state?.place;
  want = typeof p === 'string' && dests.has(p) ? p : null;
  if (mode === 'there' && want !== at?.id) void rise();
  else if (want && mode === 'sky') void dive(dests.get(want)!, false, true);
});
// once the cards are up, fetch the places in the background (one after the other)
setTimeout(() => {
  const idle = (window as Window & { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback ?? setTimeout;
  const all = [...dests.values()];
  const next = (i: number) => { if (i < all.length) idle(() => { void load(all[i]).catch(() => {}).finally(() => next(i + 1)); }); };
  next(0);
  idle(() => { canopy.resize(W, H); seaward.resize(W, H); rooftop.resize(W, H); });   // (the trees' far leaves and the sea, worked out ahead)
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

  // while a place is showing, it and the fog (or the trees) round it hide the sky
  // completely: the sky rests (keeping its last picture) and only what's in front is drawn
  const placeOn = !!at && mode !== 'sky' && at.host.classList.contains('on');
  // (and its canvases are put away, so the browser needn't keep layering them in)
  const deep = placeOn && !reduced.matches;
  if (deep !== body.classList.contains('deep')) body.classList.toggle('deep', deep);
  if (!placeOn) {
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
  // (once a place is showing, the near clouds are gone: only the fog is left over it)
  if (!placeOn) paintDepth(3, ox, dy, zoom);
  else if (!depth[3].blank) { depth[3].g.clearRect(0, 0, W, H); depth[3].blank = true; }

  pxF.fill(0);
  // while the place is smaller than the screen (zooming in or away), we see it
  // only through an opening: in the cloud (SHALLOWS), or in the trees (UNDERGROWTH)
  let open = 1;
  if (placeOn) open = at!.host.getBoundingClientRect().width / innerWidth;
  if (placeOn && !reduced.matches && (cam.c < 1 || open < 0.995)) {
    if (at!.way === 'trees') canopy.draw(pxF, cam.c, open, t, canopyPal);
    else if (at!.way === 'roof') rooftop.draw(pxF, cam.c, open, t, lk.cloud);
    else seaward.draw(pxF, cam.c, open, t, seaPal, lk.cloud);
    if (cam.fog > 0.001) drawFog(cam.fog);
  } else if (cam.fog > 0.001 || open < 0.995) drawFog(cam.fog, open);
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
// and while a place is showing it rests
let looping = false;
function frame(now: number): void {
  if (mode === 'there') { looping = false; return; }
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
// a hidden tab: the sky's sound and the cards' pictures stop (a place minds its own)
document.addEventListener('visibilitychange', () => {
  if (mode === 'there') return;
  sound.hidden(document.hidden);
  restPreviews(previewsAway);
  last = performance.now();
});

// for testing from the browser console
Object.assign(window, { sky: { sky, clouds, birds, sound, pictures, previews, tastes, cam, canopy, seaward, rooftop, dests, get mode() { return mode; }, get at() { return at?.id ?? null; }, get ocean() { return dests.get('shallows')?.handle ?? null; }, get forest() { return dests.get('undergrowth')?.handle ?? null; }, get home() { return dests.get('homebase')?.handle ?? null; }, get W() { return W; }, get H() { return H; }, draw } });
