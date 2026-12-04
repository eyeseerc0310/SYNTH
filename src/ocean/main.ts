// main.ts (ocean) — wires the page together: the settings panel, the Start
// button, pause and fullscreen, and the frame loop that keeps the picture in
// step with the sound.
//
// CLOCKS. The picture runs on "scene time". Before Start it simply follows
// the screen's clock. Once the sound runs, scene time follows the audio clock
// (audio time + offset), because that's what the sound is scheduled on: the
// swell you hear and the swell you see come from the same function of the
// same time. Pausing eases the picture's speed down to a stop; resuming picks
// the audio clock up from wherever the picture stopped.

import '../styles/ocean.css';
import { OceanAudio, Tide, breath, swellPeriod, type OceanParams } from './audio';
import { PALETTES, glide } from './palettes';
import { Scene } from './scene';
import { pix } from '../ui/pix';

// ---------- settings ----------
type PixelSize = 'chunky' | 'medium' | 'fine';
interface Settings {
  intensity: number; noiseVol: number; noiseTone: number; musicVol: number;
  chimeFreq: number; waveSpeed: number; reverb: number;  // all 0–100
  palette: number;   // index into PALETTES
  pixel: PixelSize;
  panelOpen: boolean;
}
const DEFAULTS: Settings = {
  intensity: 55, noiseVol: 70, noiseTone: 40, musicVol: 70, chimeFreq: 50, waveSpeed: 40, reverb: 60,
  palette: 0, pixel: 'medium', panelOpen: window.innerWidth >= 700,
};
const KEY = 'ocean.settings';
function load(): Settings {
  try {
    const s = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } as Settings;
    s.palette = Math.min(PALETTES.length - 1, Math.max(0, Math.round(Number(s.palette)) || 0));
    if (!['chunky', 'medium', 'fine'].includes(s.pixel)) s.pixel = 'medium';
    return s;
  } catch { return { ...DEFAULTS }; }
}
const s = load();
let saveT = 0;
const save = () => { clearTimeout(saveT); saveT = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }, 300); };
const params = (): OceanParams => ({
  intensity: s.intensity / 100, noiseVol: s.noiseVol / 100, noiseTone: s.noiseTone / 100,
  musicVol: s.musicVol / 100, chimeFreq: s.chimeFreq / 100, waveSpeed: s.waveSpeed / 100, reverb: s.reverb / 100,
});

// ---------- the pieces ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('sea');
const g = canvas.getContext('2d', { alpha: false })!;
const scene = new Scene();
const audio = new OceanAudio(params());
audio.set(params());
const body = document.body;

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
const STAGES = ['CALM', 'SWELL', 'GLOW', 'STORM'];
const stageOf = (v: number) => STAGES[v < 20 ? 0 : v < 50 ? 1 : v < 80 ? 2 : 3];
type SliderKey = 'intensity' | 'noiseVol' | 'noiseTone' | 'musicVol' | 'chimeFreq' | 'waveSpeed' | 'reverb';
const SLIDERS: { key: SliderKey; label: string; ends?: [string, string] }[] = [
  { key: 'intensity', label: 'Intensity' },
  { key: 'noiseVol', label: 'Noise volume' },
  { key: 'noiseTone', label: 'Noise tone', ends: ['dark', 'bright'] },
  { key: 'musicVol', label: 'Music volume' },
  { key: 'chimeFreq', label: 'Chimes', ends: ['rare', 'often'] },
  { key: 'waveSpeed', label: 'Wave speed', ends: ['slow', 'fast'] },
  { key: 'reverb', label: 'Reverb' },
];
const controls = $('controls');
const refreshers: (() => void)[] = [];

for (const d of SLIDERS) {
  const row = document.createElement('label');
  row.className = `o-row${d.key === 'intensity' ? ' master' : ''}`;
  row.innerHTML = `<span class="o-label">${d.label}</span><output></output>
    <input class="o-range" type="range" min="0" max="100" step="1">
    ${d.ends ? `<span class="o-ends"><i>${d.ends[0]}</i><i>${d.ends[1]}</i></span>` : ''}`;
  const input = row.querySelector('input')!;
  const out = row.querySelector('output')!;
  const show = () => {
    const v = s[d.key];
    input.value = String(v);
    input.style.setProperty('--v', `${v}%`);
    out.textContent = d.key === 'intensity' ? `${v} · ${stageOf(v)}` : String(v);
  };
  input.addEventListener('input', () => {
    s[d.key] = Number(input.value);
    show();
    audio.set(params());   // the sound glides to the new value
    save();
  });
  refreshers.push(show);
  controls.appendChild(row);
}

function choice<T extends string | number>(label: string, options: { value: T; text: string }[], get: () => T, set: (v: T) => void): void {
  const row = document.createElement('div');
  row.className = 'o-row';
  row.innerHTML = `<span class="o-label">${label}</span><div class="o-seg" role="radiogroup" aria-label="${label}"></div>`;
  const seg = row.querySelector('.o-seg')!;
  const buttons = options.map(o => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = o.text;
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => { set(o.value); save(); refresh(); });
    seg.appendChild(b);
    return b;
  });
  const refresh = () => buttons.forEach((b, i) => {
    const on = options[i].value === get();
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
  refreshers.push(refresh);
  controls.appendChild(row);
}
choice('Palette', PALETTES.map((p, i) => ({ value: i, text: p.name })), () => s.palette, v => { s.palette = v; });
choice<PixelSize>('Pixel size', [{ value: 'chunky', text: 'Chunky' }, { value: 'medium', text: 'Medium' }, { value: 'fine', text: 'Fine' }],
  () => s.pixel, v => { if (v !== s.pixel) { s.pixel = v; fit(true); } });
refreshers.forEach(f => f());

const panel = $('panel');
const head = $('panel-head');
function showPanel(): void {
  panel.classList.toggle('closed', !s.panelOpen);
  head.setAttribute('aria-expanded', String(s.panelOpen));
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
  await audio.start(vt);
  showPause();
}
function togglePause(): void {
  if (!started) { start(); return; }
  paused = !paused;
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

// ---------- keys ----------
window.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'Space') {
    e.preventDefault();   // no page scroll, no button press
    if (!e.repeat) togglePause();
  } else if (e.code === 'KeyF' && !e.repeat) {
    toggleFull();
  } else return;
  wake();
});
// a focused button would also "click" on Space's release
window.addEventListener('keyup', e => { if (e.code === 'Space') e.preventDefault(); });

// ---------- the frame loop ----------
let vt = performance.now() / 1000;   // scene time
let speed = 1;                       // the picture's speed (eases to 0 when paused)
let iS = s.intensity / 100;          // intensity, eased
let wsS = s.waveSpeed / 100;
let lvl = 0;                         // loudness, eased
let pal = PALETTES[s.palette];
let last = performance.now();
let prevT = vt;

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
  pal = glide(pal, PALETTES[s.palette], k(0.8));
  const target = audio.level();
  lvl += (target - lvl) * k(target > lvl ? 0.08 : 0.5);
  const chimes = audio.ctx ? audio.takeChimes(vt).filter(c => vt - c.t < 1) : [];
  const chord = audio.chordTimes.some(t => t > prevT && t <= vt);
  prevT = vt;
  const f = {
    t: vt, dt: dt * speed, I: iS, phase: tide.phase(vt), swell: tide.swell(vt), breath: breath(vt),
    level: lvl, waveSpeed: wsS, pal, chimes, chord,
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
Object.assign(window, { ocean: { audio, scene, settings: s, start, togglePause, fit, Scene, Tide, PALETTES, breath, swellPeriod, get vt() { return vt; }, get level() { return lvl; } } });
