// main.ts (ocean) — wires the page together: the settings panel, the Start
// button, pause and fullscreen, the sleep timer, and the frame loop that keeps
// the picture in step with the sound.
//
// CLOCKS. The picture runs on "scene time". Before Start it simply follows
// the screen's clock. Once the sound runs, scene time follows the audio clock
// (audio time + offset), because that's what the sound is scheduled on: the
// swell you hear and the swell you see come from the same function of the
// same time, and every event the sound queues (a school turning, a bubble, a
// lightning flash) is acted out at its moment. Pausing eases the picture's
// speed down to a stop; resuming picks the audio clock up from wherever the
// picture stopped.

import '../styles/ocean.css';
import { OceanAudio, type OceanParams } from './audio';
import { Tide, breath, swellPeriod } from './tide';
import { EVENT_LAYER, LAYERS, LAYER_NAMES, amounts, type Layer, type Mix } from './life';
import { KEYS } from './music';
import { PALETTES, glide, type Palette, type RGB } from './palettes';
import { Scene, type Frame } from './scene';
import { choice, slider, tabs, type Slider } from './ui';
import { pix } from '../ui/pix';

// ---------- settings ----------
type PixelSize = 'chunky' | 'medium' | 'fine';
type Tab = 'mix' | 'sound' | 'look';
interface Settings {
  intensity: number; volume: number;   // 0–100
  mix: Mix;                            // each layer 0–100
  key: number;                         // index into KEYS
  pace: number; noiseTone: number; reverb: number; echo: number; // 0–100
  palette: number;                     // index into PALETTES; 3 = cycle through them
  pixel: PixelSize;
  waveSpeed: number; current: number;  // 0–100
  sleep: number;                       // minutes, 0 = off
  panelOpen: boolean;
  tab: Tab;
}
const DEFAULT_MIX: Mix = { waves: 70, music: 70, melody: 50, chimes: 55, fish: 65, coral: 60, plants: 70, jelly: 50, whale: 40, rain: 50 };
const DEFAULTS: Settings = {
  intensity: 55, volume: 80, mix: { ...DEFAULT_MIX },
  key: 0, pace: 50, noiseTone: 40, reverb: 60, echo: 35,
  palette: 0, pixel: 'medium', waveSpeed: 40, current: 50,
  sleep: 0, panelOpen: window.innerWidth >= 700, tab: 'mix',
};
const CYCLE = 3;
const SLEEPS = [0, 15, 30, 60, 90];
const KEY = 'ocean.settings.v2';

function load(): Settings {
  const s: Settings = { ...DEFAULTS, mix: { ...DEFAULT_MIX } };
  try {
    // the first version's settings carry over where they still mean the same thing
    const old = JSON.parse(localStorage.getItem('ocean.settings') ?? '{}');
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? { intensity: old.intensity, noiseTone: old.noiseTone, reverb: old.reverb, waveSpeed: old.waveSpeed, palette: old.palette, pixel: old.pixel, panelOpen: old.panelOpen };
    const num = (v: unknown, d: number, max = 100) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : d);
    for (const k of ['intensity', 'volume', 'pace', 'noiseTone', 'reverb', 'echo', 'waveSpeed', 'current'] as const) s[k] = num(saved[k], DEFAULTS[k]);
    for (const L of LAYERS) s.mix[L] = num(saved.mix?.[L], DEFAULT_MIX[L]);
    s.key = num(saved.key, 0, KEYS.length - 1);
    s.palette = num(saved.palette, 0, CYCLE);
    if (['chunky', 'medium', 'fine'].includes(saved.pixel)) s.pixel = saved.pixel;
    // (the sleep timer is for one sitting: it never comes back on by itself next time)
    if (typeof saved.panelOpen === 'boolean') s.panelOpen = saved.panelOpen;
    if (['mix', 'sound', 'look'].includes(saved.tab)) s.tab = saved.tab;
  } catch { /* private mode, or nothing saved yet */ }
  return s;
}
const s = load();
let saveT = 0;
const save = () => { clearTimeout(saveT); saveT = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }, 300); };
const mix01 = (): Mix => Object.fromEntries(LAYERS.map(L => [L, s.mix[L] / 100])) as Mix;
const params = (): OceanParams => ({
  intensity: s.intensity / 100, volume: s.volume / 100, mix: mix01(),
  noiseTone: s.noiseTone / 100, reverb: s.reverb / 100, echo: s.echo / 100,
  waveSpeed: s.waveSpeed / 100, key: s.key, pace: s.pace / 100,
});

// ---------- the pieces ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('sea');
const g = canvas.getContext('2d', { alpha: false })!;
const scene = new Scene();
const audio = new OceanAudio(params());
audio.set(params());
const body = document.body;
/** Something changed: the sound glides to it, and it's remembered. */
const changed = () => { audio.set(params()); save(); };

// pixel icons
const ICON = {
  back: pix(['..X', '.XX', 'XXX', '.XX', '..X']),
  pause: pix(['XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX']),
  play: pix(['X...', 'XX..', 'XXX.', 'XXXX', 'XXX.', 'XX..', 'X...']),
  full: pix(['XX...XX', 'X.....X', '.......', '.......', '.......', 'X.....X', 'XX...XX']),
  unfull: pix(['.X...X.', 'XX...XX', '.......', '.......', '.......', 'XX...XX', '.X...X.']),
  chev: pix(['X...X', '.X.X.', '..X..']),
};
$('back').innerHTML = `${ICON.back}<span>SYNTH</span>`;
document.querySelector('.o-chev')!.innerHTML = ICON.chev;

// ---------- the panel ----------
const controls = $('controls');
const refreshers: (() => void)[] = [];
const add = <C extends { el: HTMLElement; refresh(): void }>(parent: HTMLElement, c: C): C => { parent.appendChild(c.el); refreshers.push(c.refresh); return c; };
const refreshAll = () => refreshers.forEach(f => f());

// presets: a whole scene at once
interface Preset { intensity: number; palette: number; key: number; pace: number; mix: Mix }
const PRESETS: Record<string, Preset | (() => Preset)> = {
  Lagoon: { intensity: 38, palette: 0, key: 1, pace: 40, mix: { waves: 65, music: 70, melody: 45, chimes: 50, fish: 80, coral: 45, plants: 90, jelly: 20, whale: 0, rain: 0 } },
  Reef: { intensity: 64, palette: 0, key: 2, pace: 55, mix: { waves: 55, music: 60, melody: 50, chimes: 60, fish: 100, coral: 100, plants: 70, jelly: 45, whale: 25, rain: 0 } },
  Night: { intensity: 60, palette: 2, key: 0, pace: 30, mix: { waves: 45, music: 80, melody: 35, chimes: 65, fish: 45, coral: 90, plants: 55, jelly: 100, whale: 60, rain: 0 } },
  Storm: { intensity: 95, palette: 1, key: 0, pace: 60, mix: { waves: 100, music: 55, melody: 20, chimes: 45, fish: 35, coral: 50, plants: 75, jelly: 40, whale: 70, rain: 100 } },
  Shuffle: () => {
    const r = (a: number, b: number) => Math.round(a + Math.random() * (b - a));
    const m = Object.fromEntries(LAYERS.map(L => [L, Math.random() < 0.15 ? 0 : r(25, 100)])) as Mix;
    m.rain = Math.random() < 0.6 ? 0 : r(30, 90);
    return { intensity: r(35, 85), palette: r(0, 2), key: r(0, KEYS.length - 1), pace: r(20, 80), mix: m };
  },
  Clear: () => ({ intensity: s.intensity, palette: s.palette, key: s.key, pace: s.pace, mix: Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix }),
};
const presetRow = document.createElement('div');
presetRow.className = 'o-presets';
for (const [name, p] of Object.entries(PRESETS)) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = name;
  b.title = name === 'Clear' ? 'Everything at zero: just sand and rocks. Then add things back.' : `${name}: set every layer at once`;
  b.addEventListener('click', () => {
    const v = typeof p === 'function' ? p() : p;
    // a preset brings its own colours, unless you've chosen to cycle through them
    Object.assign(s, { intensity: v.intensity, palette: s.palette === CYCLE ? CYCLE : v.palette, key: v.key, pace: v.pace, mix: { ...v.mix } });
    refreshAll();
    changed();
  });
  presetRow.appendChild(b);
}
controls.appendChild(presetRow);

// the two that are always there
const STAGES = ['CALM', 'SWELL', 'GLOW', 'STORM'];
const stageOf = (v: number) => STAGES[v < 20 ? 0 : v < 50 ? 1 : v < 80 ? 2 : 3];
add(controls, slider({ label: 'Intensity', master: true, get: () => s.intensity, set: v => { s.intensity = v; changed(); }, show: v => `${v} · ${stageOf(v)}` }));
add(controls, slider({ label: 'Volume', compact: true, get: () => s.volume, set: v => { s.volume = v; changed(); } }));

const tabBar = tabs<Tab>([{ value: 'mix', text: 'Mix' }, { value: 'sound', text: 'Sound' }, { value: 'look', text: 'Look' }], () => s.tab, v => { s.tab = v; save(); });
controls.appendChild(tabBar.bar);
for (const pane of Object.values(tabBar.panes)) controls.appendChild(pane);
refreshers.push(tabBar.refresh);

// MIX: one slider per layer, each with a light that blinks when the layer plays
const LED: Record<Layer, string> = {
  waves: '#9fe3ff', music: '#c9a7ff', melody: '#ffd27a', chimes: '#fff3b0', fish: '#ff9a5a',
  coral: '#ff7a8a', plants: '#7fd17a', jelly: '#f7a9c6', whale: '#8fb7ff', rain: '#d4e8ff',
};
const layerSliders = {} as Record<Layer, Slider>;
for (const L of LAYERS) {
  layerSliders[L] = add(tabBar.panes.mix, slider({ label: LAYER_NAMES[L], compact: true, led: LED[L], get: () => s.mix[L], set: v => { s.mix[L] = v; changed(); } }));
}
const mixHint = document.createElement('p');
mixHint.className = 'o-hint-row';
mixHint.textContent = 'Bright part = what you hear now. Intensity brings each layer in.';
tabBar.panes.mix.appendChild(mixHint);

// SOUND
const sound = tabBar.panes.sound;
add(sound, choice('Key', KEYS.map((k, i) => ({ value: i, text: k.name })), () => s.key, v => { s.key = v; changed(); }));
add(sound, slider({ label: 'Chord pace', ends: ['slow', 'quick'], get: () => s.pace, set: v => { s.pace = v; changed(); } }));
add(sound, slider({ label: 'Noise tone', ends: ['dark', 'bright'], get: () => s.noiseTone, set: v => { s.noiseTone = v; changed(); } }));
add(sound, slider({ label: 'Reverb', get: () => s.reverb, set: v => { s.reverb = v; changed(); } }));
add(sound, slider({ label: 'Echo', get: () => s.echo, set: v => { s.echo = v; changed(); } }));
const sleepRow = add(sound, choice('Sleep', SLEEPS.map(m => ({ value: m, text: m ? String(m) : 'Off' })), () => s.sleep, v => {
  s.sleep = v;
  armSleep();
  save();
  announce(v ? `Sleep timer: ${v} minutes` : 'Sleep timer off');
}));

// LOOK
const look = tabBar.panes.look;
add(look, choice('Palette', [...PALETTES.map((p, i) => ({ value: i, text: p.name })), { value: CYCLE, text: 'Cycle' }], () => s.palette, v => { s.palette = v; save(); }));
add(look, choice<PixelSize>('Pixel size', [{ value: 'chunky', text: 'Chunky' }, { value: 'medium', text: 'Medium' }, { value: 'fine', text: 'Fine' }],
  () => s.pixel, v => { if (v !== s.pixel) { s.pixel = v; fit(true); save(); } }));
add(look, slider({ label: 'Wave speed', ends: ['slow', 'fast'], get: () => s.waveSpeed, set: v => { s.waveSpeed = v; changed(); } }));
add(look, slider({ label: 'Current', ends: ['still', 'strong'], get: () => s.current, set: v => { s.current = v; save(); } }));

const panel = $('panel');
const head = $('panel-head');
const panelBody = $('panel-body');
function showPanel(): void {
  panel.classList.toggle('closed', !s.panelOpen);
  head.setAttribute('aria-expanded', String(s.panelOpen));
  panelBody.inert = !s.panelOpen;   // folded away: out of the Tab order and hidden from screen readers
}
head.addEventListener('click', () => { s.panelOpen = !s.panelOpen; showPanel(); save(); });
showPanel();

// ---------- size: a low-resolution canvas, scaled up by a whole number ----------
// We count in device pixels so every art pixel is exactly sd × sd real pixels
// (crisp on any screen). The pixel-size setting picks about how many art
// pixels fill the window; medium is about 240 × 135.
const TARGET: Record<PixelSize, number> = { chunky: 14000, medium: 32400, fine: 72000 };
function fit(fade = false): void {
  const dpr = window.devicePixelRatio || 1;
  const dw = Math.round(window.innerWidth * dpr), dh = Math.round(window.innerHeight * dpr);
  const sd = Math.max(1, Math.round(Math.sqrt((dw * dh) / TARGET[s.pixel])));
  const W = Math.ceil(dw / sd), H = Math.ceil(dh / sd);
  if (W !== scene.W || H !== scene.H) {
    if (fade && scene.W) ghost();
    scene.resize(W, H);
    canvas.width = W;
    canvas.height = H;
    draw(0);
  }
  canvas.style.width = `${(W * sd) / dpr}px`;
  canvas.style.height = `${(H * sd) / dpr}px`;
}
/** A copy of the old picture laid on top, fading out (pixel size changes glide). */
function ghost(): void {
  const c = canvas.cloneNode() as HTMLCanvasElement;
  c.removeAttribute('id');
  c.className = 'o-ghost';
  c.getContext('2d')!.drawImage(canvas, 0, 0);
  canvas.after(c);
  requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add('gone')));
  setTimeout(() => c.remove(), 900);
}
let resizeT = 0;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = window.setTimeout(() => fit(), 120); });

// ---------- telling screen readers what changed ----------
const announcer = $('announce');
let announceT = 0;
function announce(text: string): void {
  // cleared first, so the same words twice in a row are still read
  announcer.textContent = '';
  clearTimeout(announceT);
  announceT = window.setTimeout(() => { announcer.textContent = text; }, 60);
}

// ---------- start, pause ----------
let started = false;
let paused = false;
const startScreen = $('start-screen');
const pauseBtn = $('pause');

async function start(): Promise<void> {
  if (started) return;
  started = true;
  body.classList.remove('idle');
  startScreen.classList.add('gone');
  setTimeout(() => { startScreen.hidden = true; }, 1300);
  armSleep();
  await audio.start(vt);
  showPause();
}
function togglePause(): void {
  if (!started) { start(); return; }
  paused = !paused;
  announce(paused ? 'Paused' : 'Playing');
  if (paused) audio.pause();
  else {
    // carry on from wherever the picture came to rest
    if (audio.ctx) audio.offset = vt - audio.ctx.currentTime;
    audio.resume();
  }
  showPause();
}
function showPause(): void {
  body.classList.toggle('paused', paused);
  pauseBtn.innerHTML = paused ? ICON.play : ICON.pause;
  pauseBtn.setAttribute('aria-label', paused ? 'Play (space)' : 'Pause (space)');
  pauseBtn.title = paused ? 'Play (space)' : 'Pause (space)';
}
$('start').addEventListener('click', () => start());
canvas.addEventListener('click', () => { if (!started) start(); });
pauseBtn.addEventListener('click', () => togglePause());
showPause();

// Leaving: fade the sound out first, then go.
const back = $<HTMLAnchorElement>('back');
back.addEventListener('click', e => {
  if (!audio.running) return;
  e.preventDefault();
  paused = true;
  showPause();
  audio.pause().then(() => { location.href = back.href; });
});
// Coming back with the browser's back button: stay quiet until asked.
window.addEventListener('pagehide', () => { if (audio.running) { paused = true; audio.pause(); showPause(); } });

// ---------- sleep timer: the sound fades over the last few minutes, then pauses ----------
// A plain timer (not the frame loop), so it keeps counting with the screen off.
let sleepEnd = 0;
let fadeNow = 1;
function armSleep(): void {
  sleepEnd = s.sleep && started ? Date.now() + s.sleep * 60_000 : 0;
  sleepTick();
}
function setFade(f: number): void {
  if (Math.abs(f - fadeNow) < 0.005) return;
  fadeNow = f;
  audio.setFade(f);
}
function sleepTick(): void {
  if (!sleepEnd) { setFade(1); sleepRow.note(''); return; }
  const left = (sleepEnd - Date.now()) / 1000;
  setFade(Math.min(1, Math.max(0, left / Math.min(180, s.sleep * 15))));
  sleepRow.note(left > 0 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : '');
  if (left <= 0) {
    sleepEnd = 0;
    s.sleep = 0;
    sleepRow.refresh();
    save();
    if (!paused) togglePause();
    announce('Sleep timer finished');
    setTimeout(() => setFade(1), 600); // full volume again next time you press play
  }
}
setInterval(sleepTick, 1000);

// ---------- fullscreen ----------
type FsDoc = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };
const fsDoc = document as FsDoc;
const fsEl = document.documentElement as FsEl;
const canFull = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen);
const fullBtn = $('full');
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
  fullBtn.innerHTML = isFull() ? ICON.unfull : ICON.full;
  body.classList.toggle('full', isFull());
  wake();
}
fullBtn.hidden = !canFull;
fullBtn.addEventListener('click', toggleFull);
document.addEventListener('fullscreenchange', showFull);
document.addEventListener('webkitfullscreenchange', showFull);
showFull();

// In fullscreen the controls fade away after a few quiet seconds; any movement brings them back.
let quietT = 0;
function wake(): void {
  body.classList.remove('quiet');
  clearTimeout(quietT);
  if (isFull()) quietT = window.setTimeout(() => body.classList.add('quiet'), 4000);
}
window.addEventListener('pointermove', wake, { passive: true });
window.addEventListener('pointerdown', wake, { passive: true });
document.addEventListener('focusin', wake);   // a key that moves the focus brings the controls back too

// ---------- keys ----------
// Space plays and pauses, unless the focus is on something Space already
// presses (a button, a link, a choice, a tab): then it does that.
const PRESSABLE = 'button, a, [role="radio"], [role="tab"], input, select, textarea';
window.addEventListener('keydown', e => {
  wake();
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const onPressable = e.target instanceof Element && !!e.target.closest(PRESSABLE);
  if (e.code === 'Space' && !onPressable) {
    e.preventDefault();   // no page scroll
    if (!e.repeat) togglePause();
  } else if (e.code === 'KeyF' && !e.repeat && !(e.target instanceof Element && e.target.closest('input, textarea'))) {
    toggleFull();
  }
});
// A button clicked with a mouse or finger lets go of the focus afterwards,
// so Space goes back to play/pause (a keyboard press keeps it, as it should).
document.addEventListener('click', e => {
  const b = e.target instanceof Element ? e.target.closest('button') : null;
  if (b && e.detail > 0) b.blur();
});

// Reduced motion: the lightning glows more softly still.
const calmMQ = matchMedia('(prefers-reduced-motion: reduce)');
const calmNow = () => { scene.calm = calmMQ.matches; };
calmMQ.addEventListener?.('change', calmNow);
calmNow();

// ---------- the frame loop ----------
let vt = performance.now() / 1000;   // scene time
let speed = 1;                       // the picture's speed (eases to 0 when paused)
let iS = s.intensity / 100;          // intensity, eased
let wsS = s.waveSpeed / 100;
let curS = s.current / 100;
const mixS = mix01();                // the layer sliders, eased
let amt = amounts(iS, mixS);
let lvl = 0;                         // loudness, eased
let pal = PALETTES[s.palette === CYCLE ? 0 : s.palette];
let last = performance.now();

/** Cycle: day → dusk → night → dusk → day…, three minutes each. */
const paletteNow = () => (s.palette === CYCLE ? [0, 1, 2, 1][Math.floor(Date.now() / 180_000) % 4] : s.palette);

// The controls take their colours from the sea: as the palette glides, so do
// they. Only what changed is written (most frames, nothing).
const UI_VARS: [keyof Palette, string][] = [
  ['uiLine', '--o-line'], ['uiText', '--o-text'], ['uiDim', '--o-dim'], ['uiAcc', '--o-acc'],
  ['uiInk', '--o-ink'], ['uiFill', '--o-fill'], ['uiFillDim', '--o-fill-dim'],
];
const uiShown: Record<string, string> = {};
const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
const rgb = (c: RGB) => `${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}`;
function uiColours(p: Palette): void {
  const root = document.documentElement.style;
  const put = (name: string, v: string) => { if (uiShown[name] !== v) { uiShown[name] = v; root.setProperty(name, v); } };
  const bg = rgb(p.uiBg);
  put('--o-bg', bg);
  for (const [key, name] of UI_VARS) put(name, `rgb(${rgb(p[key] as RGB)})`);
  if (themeMeta && themeMeta.content !== `rgb(${bg})`) themeMeta.content = `rgb(${bg})`;
}
uiColours(pal);

function draw(dt: number): void {
  const tide = audio.tide;
  const k = (tc: number) => 1 - Math.exp(-dt / tc);
  speed += ((paused ? 0 : 1) - speed) * k(0.35);
  if (audio.ctx && audio.running) {
    // follow the audio clock (gently, so nothing jumps)
    vt += dt * speed;
    vt += (audio.sceneTime() - vt) * k(0.4);
  } else {
    vt += Math.min(dt, 0.1) * speed;
    if (!audio.ctx) tide.step(vt, Math.min(dt, 0.1)); // no sound yet: the picture keeps the tide
  }
  iS += (s.intensity / 100 - iS) * k(1.5);
  wsS += (s.waveSpeed / 100 - wsS) * k(1);
  curS += (s.current / 100 - curS) * k(1.5);
  for (const L of LAYERS) mixS[L] += (s.mix[L] / 100 - mixS[L]) * k(0.8);
  amt = amounts(iS, mixS);
  pal = glide(pal, PALETTES[paletteNow()], k(s.palette === CYCLE ? 15 : 0.8));
  uiColours(pal);
  const target = audio.level();
  lvl += (target - lvl) * k(target > lvl ? 0.08 : 0.5);
  // what the sound just did: the picture acts it out, the panel's lights blink
  const events = audio.ctx ? audio.takeEvents(vt) : [];
  for (const e of events) layerSliders[EVENT_LAYER[e.type]].pulse(e.vel);
  for (const L of LAYERS) layerSliders[L].reach(amt[L]);
  const f: Frame = {
    t: vt, dt: dt * speed, I: iS, amt, mixWaves: mixS.waves,
    phase: tide.phase(vt), swell: tide.swell(vt), breath: breath(vt),
    level: lvl, waveSpeed: wsS, current: curS, pal, events, ambient: !audio.ctx,
  };
  scene.update(f);
  scene.render(f);
  g.putImageData(scene.img, 0, 0);
}

// 30 frames a second is plenty for slow water (and half the work of 60).
// When the page is paused and still, a few frames a second keep palette
// changes gliding. In a background tab the browser stops this loop entirely.
function frame(now: number): void {
  requestAnimationFrame(frame);
  const gap = paused && speed < 0.002 ? 1 / 8 : 1 / 30;
  const dt = (now - last) / 1000;
  if (dt < gap - 0.004) return;
  last = now;
  draw(Math.min(dt, 1));
}

fit();
requestAnimationFrame(frame);

// for testing from the browser console
Object.assign(window, {
  ocean: {
    audio, scene, settings: s, start, togglePause, fit, refreshAll, changed, Scene, Tide, PALETTES, breath, swellPeriod, amounts,
    get vt() { return vt; }, get level() { return lvl; }, get amt() { return amt; }, get paused() { return paused; },
    sleepIn(sec: number) { s.sleep = 15; sleepRow.refresh(); sleepEnd = Date.now() + sec * 1000; sleepTick(); },
  },
});
