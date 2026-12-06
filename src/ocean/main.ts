// main.ts (ocean) — wires SHALLOWS together: the settings panel, the Start
// button, pause and fullscreen, the sleep timer, and the frame loop that keeps
// the picture in step with the sound. mountOcean puts it in place, either as
// its own page (page.ts) or inside the front page, which dives down to it and
// rises back (it then comes and goes: enter / leave; while it's away its
// keys, its colours and its frame loop rest).
//
// CLOCKS. The picture runs on "scene time". Before Start it simply follows
// the screen's clock. Once the sound runs, scene time follows the audio clock
// (audio time + offset), because that's what the sound is scheduled on: the
// swell you hear and the swell you see come from the same function of the
// same time, and every event the sound queues (a school turning, a bubble, a
// lightning flash) is acted out at its moment. Pausing eases the picture's
// speed down to a stop; resuming picks the audio clock up from wherever the
// picture stopped.

import '../shared/pixel.css';
import '../shared/place.css';
import { OceanAudio, type OceanParams } from './audio';
import { Tide, breath, swellPeriod } from './tide';
import { LAYERS, LAYER_NAMES, amounts, layerOf, type Layer, type Mix } from './life';
import { KEYS } from './music';
import { PALETTES, glide, type Palette } from './palettes';
import { Scene, type Frame } from './scene';
import { choice, sections, slider } from '../shared/ui';
import { paintPreviews, type Look } from './previews';
import { ICON, layerRows, makeMini, rule, tile, type Mini } from '../shared/panel';
import { SHEETS, fitPixels, makeShell, type Sheet } from '../shared/shell';
import { LIVE, REEF, SETTINGS_KEY, hourNow, liveAt } from '../shared/shallows';
import { OCEAN_HTML } from './markup';

/** How SHALLOWS is being shown. */
export interface MountOptions {
  /** Shown inside the front page: no start card (the click on its card was the start). */
  embedded?: boolean;
  /** The Back button (inside the front page: rise back up to the sky). */
  onBack?: () => void;
}
/** Inside the front page, SHALLOWS comes and goes. */
export interface OceanHandle {
  /** The first arrival: start the sound on the site's (already unlocked) context. */
  begin(ctx: AudioContext): void;
  /** Arrive (again): the picture runs, the keys and colours are SHALLOWS'. */
  enter(): void;
  /** Leave: the sound fades away, then everything rests until the next arrival. */
  leave(): Promise<void>;
}

/** Put SHALLOWS in place inside `host` and set it going. */
export function mountOcean(host: HTMLElement, opts: MountOptions = {}): OceanHandle {
  host.insertAdjacentHTML('afterbegin', OCEAN_HTML);
  /** The site's audio context, when SHALLOWS is shown inside the front page. */
  let sharedCtx: AudioContext | undefined;
  // ---------- settings ----------
  interface Settings {
    intensity: number; volume: number;   // 0–100
    mix: Mix;                            // each layer 0–100
    muted: Layer[];                      // layers you've silenced (their sliders keep their place)
    key: number;                         // index into KEYS
    pace: number; noiseTone: number; reverb: number; echo: number; // 0–100
    palette: number;                     // index into PALETTES; 3 = Live (follows the clock)
    waveSpeed: number;                   // 0–100
    sleep: number;                       // minutes, 0 = off
    sheet: Sheet;                        // phone: how far the sheet is pulled up
    sideOpen: boolean;                   // wider screens: the side panel is out
    pinned: boolean;                     // … and stays out (or hides itself when you leave it)
    scene: string;                       // the preset last picked ('' = none)
    sceneSig: string;                    // … and what it set, to tell when you've changed it since
    version: number;                     // of the saved layout, for moving old saves forward
  }
  const DEFAULT_MIX: Mix = { waves: 70, music: 70, chimes: 55, fish: 65, turtle: 50, coral: 60, plants: 70, jelly: 50, whale: 40, rain: 50 };
  const DEFAULTS: Settings = {
    intensity: 55, volume: 80, mix: { ...DEFAULT_MIX }, muted: [],
    key: 0, pace: 50, noiseTone: 40, reverb: 60, echo: 35,
    palette: 0, waveSpeed: 40,
    sleep: 0, sheet: 'peek', sideOpen: window.innerWidth >= 1100, pinned: true,
    scene: '', sceneSig: '', version: 3,
  };
  const SLEEPS = [0, 15, 30, 60, 90];
  const KEY = SETTINGS_KEY;

  function load(): Settings {
    const s: Settings = { ...DEFAULTS, mix: { ...DEFAULT_MIX } };
    try {
      // the first version's settings carry over where they still mean the same thing
      const old = JSON.parse(localStorage.getItem('ocean.settings') ?? '{}');
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? { intensity: old.intensity, noiseTone: old.noiseTone, reverb: old.reverb, waveSpeed: old.waveSpeed, palette: old.palette, panelOpen: old.panelOpen };
      const num = (v: unknown, d: number, max = 100) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : d);
      for (const k of ['intensity', 'volume', 'pace', 'noiseTone', 'reverb', 'echo', 'waveSpeed'] as const) s[k] = num(saved[k], DEFAULTS[k]);
      for (const L of LAYERS) s.mix[L] = num(saved.mix?.[L], DEFAULT_MIX[L]);
      const layers = (v: unknown) => (Array.isArray(v) ? LAYERS.filter(L => v.includes(L)) : []);
      s.muted = layers(saved.muted);
      s.key = num(saved.key, 0, KEYS.length - 1);
      s.palette = num(saved.palette, 0, LIVE);
      // (the sleep timer is for one sitting: it never comes back on by itself next time)
      // the panel used to be one box, open or folded (saves before version 3):
      // open becomes a half-pulled sheet on a phone and an open side panel
      if (SHEETS.includes(saved.sheet)) s.sheet = saved.sheet;
      else if (typeof saved.panelOpen === 'boolean') s.sheet = saved.panelOpen ? 'half' : 'peek';
      if (typeof saved.sideOpen === 'boolean') s.sideOpen = saved.sideOpen;
      else if (typeof saved.panelOpen === 'boolean') s.sideOpen = saved.panelOpen;
      if (typeof saved.pinned === 'boolean') s.pinned = saved.pinned;
      if (typeof saved.scene === 'string' && typeof saved.sceneSig === 'string') { s.scene = saved.scene.slice(0, 24); s.sceneSig = saved.sceneSig; }
    } catch { /* private mode, or nothing saved yet */ }
    return s;
  }
  const s = load();
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }, 300); };
  /** A layer is heard unless it's muted. */
  const heard = (L: Layer) => !s.muted.includes(L);
  /** What each layer is really set to, after mute (0–1). */
  const mix01 = (): Mix => Object.fromEntries(LAYERS.map(L => [L, heard(L) ? s.mix[L] / 100 : 0])) as Mix;
  const params = (): OceanParams => ({
    intensity: s.intensity / 100, volume: s.volume / 100, mix: mix01(),
    noiseTone: s.noiseTone / 100, reverb: s.reverb / 100, echo: s.echo / 100,
    waveSpeed: s.waveSpeed / 100, key: s.key, pace: s.pace / 100,
  });

  // ---------- the pieces ----------
  const scene = new Scene();
  const audio = new OceanAudio(params());
  audio.set(params());
  const body = document.body;
  /** Something changed: the sound glides to it, and it's remembered. */
  const changed = () => { audio.set(params()); save(); };
  // the page around the picture: the panel's place, keys, fullscreen, H, sleep (shared/shell.ts)
  let pageRefresh = () => {};
  const shell = makeShell({ root: host, embedded: !!opts.embedded, bodyClass: 'ocean', state: s, save, togglePause, onScroll: () => pageRefresh() });
  const { $, on, canvas, announce } = shell;
  const g = canvas.getContext('2d', { alpha: false })!;

  // ---------- the panel ----------
  const controls = $('controls');
  const refreshers: (() => void)[] = [];
  const add = <C extends { el: HTMLElement; refresh(): void }>(parent: HTMLElement, c: C): C => { parent.appendChild(c.el); refreshers.push(c.refresh); return c; };
  const refreshAll = () => refreshers.forEach(f => f());

  // the scene you picked, and what it set (to tell when you've changed it since)
  const sceneSig = () => JSON.stringify([s.intensity, s.palette, s.key, s.pace, LAYERS.map(L => s.mix[L])]);

  // presets: a whole scene at once
  interface Preset { intensity: number; palette: number; key: number; pace: number; mix: Mix }
  const PRESETS: Record<string, Preset | (() => Preset)> = {
    Lagoon: { intensity: 38, palette: 0, key: 1, pace: 40, mix: { waves: 65, music: 70, chimes: 50, fish: 80, turtle: 60, coral: 45, plants: 90, jelly: 20, whale: 0, rain: 0 } },
    Reef: { ...REEF, mix: { ...REEF.mix } },
    Night: { intensity: 60, palette: 2, key: 0, pace: 30, mix: { waves: 45, music: 80, chimes: 65, fish: 45, turtle: 25, coral: 90, plants: 55, jelly: 100, whale: 60, rain: 0 } },
    Storm: { intensity: 95, palette: 1, key: 0, pace: 60, mix: { waves: 100, music: 55, chimes: 45, fish: 35, turtle: 0, coral: 50, plants: 75, jelly: 40, whale: 70, rain: 100 } },
    Shuffle: () => {
      const r = (a: number, b: number) => Math.round(a + Math.random() * (b - a));
      const m = Object.fromEntries(LAYERS.map(L => [L, Math.random() < 0.15 ? 0 : r(25, 100)])) as Mix;
      m.rain = Math.random() < 0.6 ? 0 : r(30, 90);
      return { intensity: r(35, 85), palette: r(0, 2), key: r(0, KEYS.length - 1), pace: r(20, 80), mix: m };
    },
    Clear: () => ({ intensity: s.intensity, palette: s.palette, key: s.key, pace: s.pace, mix: Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix }),
  };
  function applyPreset(name: string): void {
    const p = PRESETS[name];
    const v = typeof p === 'function' ? p() : p;
    // a preset brings its own colours, unless the sea is following the clock (Live)
    Object.assign(s, { intensity: v.intensity, palette: s.palette === LIVE ? LIVE : v.palette, key: v.key, pace: v.pace, mix: { ...v.mix } });
    s.muted = [];   // a preset is the whole scene: everything in it is heard
    s.scene = name;
    s.sceneSig = sceneSig();
    refreshAll();
    changed();
  }
  // Each preset is a tile with a little picture of its sea (drawn by the real
  // scene, when the browser is idle; previews.ts). Shuffle shows a die, Clear
  // the bare sand. On a phone they're a strip you swipe; in the side panel, a grid.
  const LOOK_OF: Record<string, Look> = {
    Clear: { intensity: 55, palette: 0, mix: Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix },
  };
  const lookOf = (name: string): Look | null => { const p = PRESETS[name]; return typeof p === 'function' ? LOOK_OF[name] ?? null : p; };
  const tileOf = (name: string, w: number, h: number) => tile(name, w, h, !!lookOf(name));
  const presetRow = document.createElement('div');
  presetRow.className = 'o-presets';
  const tiles: [string, HTMLButtonElement][] = [];
  const jobs = new Map<string, HTMLCanvasElement[]>();
  // the panel shows four of them (Storm is one of the ways to start; Shuffle is kept for later)
  for (const name of ['Lagoon', 'Reef', 'Night', 'Clear']) {
    const { b, pic } = tileOf(name, 72, 54);
    b.title = name === 'Clear' ? 'Clear: everything at zero, just sand and rocks. Then add things back.'
      : name === 'Shuffle' ? 'Shuffle: a new sea, picked at random' : `${name}: set every layer at once`;
    b.addEventListener('click', () => applyPreset(name));
    presetRow.appendChild(b);
    tiles.push([name, b]);
    if (pic) jobs.set(name, [pic]);
  }
  refreshers.push(() => {
    for (const [name, b] of tiles) {
      b.classList.toggle('on', name === s.scene);
      if (name === s.scene) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
  });

  // the start card: or start in a mood
  const moods = $('moods');
  for (const name of ['Lagoon', 'Reef', 'Night', 'Storm']) {
    const { b, pic } = tileOf(name, 64, 48);
    b.title = `Start in ${name}`;
    b.addEventListener('click', () => { applyPreset(name); start(); });
    moods.appendChild(b);
    if (pic) jobs.set(name, [...(jobs.get(name) ?? []), pic]);
  }
  paintPreviews([...jobs].map(([name, into]) => ({ look: lookOf(name)!, into })));

  // Play, Intensity and Volume: always to hand, at the top of the panel.
  const minis: Mini[] = [];
  const mini = makeMini($('mini-panel'), {
    intensity: { get: () => s.intensity, set: v => { s.intensity = v; changed(); } },
    volume: { get: () => s.volume, set: v => { s.volume = v; changed(); } },
    onPlay: () => togglePause(),
    announce,
  });
  mini.play.id = 'pause';
  minis.push(mini);
  refreshers.push(mini.refresh);

  // Everything else is one page you scroll down: the presets and the layers,
  // the sound, the look. The row of names above it jumps to each part.
  const page = sections([{ value: 'mix', text: 'Layers' }, { value: 'sound', text: 'Sound' }, { value: 'look', text: 'Look' }], controls);
  pageRefresh = page.refresh;
  controls.before(page.bar);
  page.panes.mix.appendChild(presetRow);
  controls.append(page.panes.mix, rule(), page.panes.sound, rule(), page.panes.look);

  // LAYERS: one slider per layer, each with a light that blinks when the layer plays
  const LED: Record<Layer, string> = {
    waves: '#9fe3ff', music: '#c9a7ff', chimes: '#fff3b0', fish: '#ff9a5a', turtle: '#b9c46a',
    coral: '#ff7a8a', plants: '#7fd17a', jelly: '#f7a9c6', whale: '#8fb7ff', rain: '#d4e8ff',
  };
  // Each row: its light (tap to mute: the light goes hollow), the name and the
  // slider. A muted layer fades away in sound and picture alike; its slider
  // keeps its place.
  const rows = layerRows(page.panes.mix, {
    layers: LAYERS, names: LAYER_NAMES, led: LED,
    get: L => s.mix[L], set: (L, v) => { s.mix[L] = v; },
    muted: () => s.muted, setMuted: list => { s.muted = list; },
    changed,
  });
  const layerSliders = rows.sliders;
  refreshers.push(rows.refresh);
  const mixHint = document.createElement('p');
  mixHint.className = 'o-hint-row';
  mixHint.textContent = 'Bright part = what you hear now; Intensity brings each layer in. Tap a square to mute that layer.';
  page.panes.mix.appendChild(mixHint);

  // SOUND
  const sound = page.panes.sound;
  add(sound, choice('Key', KEYS.map((k, i) => ({ value: i, text: k.name })), () => s.key, v => { s.key = v; changed(); }));
  add(sound, slider({ label: 'Chord pace', ends: ['slow', 'quick'], get: () => s.pace, set: v => { s.pace = v; changed(); } }));
  add(sound, slider({ label: 'Noise tone', ends: ['dark', 'bright'], get: () => s.noiseTone, set: v => { s.noiseTone = v; changed(); } }));
  add(sound, slider({ label: 'Reverb', get: () => s.reverb, set: v => { s.reverb = v; changed(); } }));
  add(sound, slider({ label: 'Echo', get: () => s.echo, set: v => { s.echo = v; changed(); } }));
  const sleepRow = add(sound, choice('Sleep', SLEEPS.map(m => ({ value: m, text: m ? String(m) : 'Off' })), () => s.sleep, v => {
    s.sleep = v;
    shell.armSleep();
    save();
    announce(v ? `Sleep timer: ${v} minutes` : 'Sleep timer off');
  }));

  // LOOK
  const look = page.panes.look;
  add(look, choice('Palette', [...PALETTES.map((p, i) => ({ value: i, text: p.name })), { value: LIVE, text: 'Live' }], () => s.palette, v => { s.palette = v; save(); }));
  add(look, slider({ label: 'Wave speed', ends: ['slow', 'fast'], get: () => s.waveSpeed, set: v => { s.waveSpeed = v; changed(); } }));

  // ---------- size: a low-resolution canvas, scaled up by a whole number ----------
  // We count in device pixels so every art pixel is exactly sd × sd real pixels
  // (crisp on any screen), with about 72,000 art pixels filling the window
  // (about 360 × 200 on a wide screen).
  const TARGET = 72000;
  const fit = () => fitPixels(canvas, TARGET, (W, H) => { scene.resize(W, H); draw(0); });
  let resizeT = 0;
  on(window, 'resize', () => { clearTimeout(resizeT); resizeT = window.setTimeout(() => { fit(); shell.layout(); }, 120); });

  // ---------- start, pause ----------
  let started = false;
  let paused = false;
  const startScreen = $('start-screen');

  async function start(): Promise<void> {
    if (started) return;
    started = true;
    body.classList.remove('idle');
    startScreen.classList.add('gone');
    setTimeout(() => { startScreen.hidden = true; }, 1300);
    shell.armSleep();
    await audio.start(vt, sharedCtx);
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
    for (const { play } of minis) {
      play.innerHTML = paused ? ICON.play : ICON.pause;
      play.setAttribute('aria-label', paused ? 'Play (space)' : 'Pause (space)');
      play.title = paused ? 'Play (space)' : 'Pause (space)';
    }
  }
  $('start').addEventListener('click', () => start());
  // Touching the water: a soft note from the key (higher up the screen, higher
  // the note) and a ring where you touched, wherever it is (on a fish too: a
  // creature under your finger answers in its own voice as well). Drag and you stir it: a whoosh that
  // follows your finger, and the water moves with it. Hold still and you feed
  // the fish: food sprinkles from your finger and they come to eat. Taps on
  // the controls never get here.
  const strokes = new Map<number, { x0: number; y0: number; x: number; y: number; t: number; far: boolean; hold: number; feeding: boolean }>();
  const onSea = (x: number, y: number): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [(x - r.left) / r.width, (y - r.top) / r.height];
  };
  canvas.addEventListener('pointerdown', e => {
    if (!started || paused || (e.pointerType === 'mouse' && e.button !== 0)) return;
    // the water always answers (a drop, a ring); a creature under your finger too, in its own voice
    const [u, v] = onSea(e.clientX, e.clientY);
    const hit = scene.hit(u, v, 14 / (canvas.getBoundingClientRect().width / scene.W));
    audio.touch(u, v);
    if (hit) audio.poke(hit.kind, hit.who, hit.x / scene.W, hit.y / scene.H);
    const s = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: e.timeStamp, far: false, hold: 0, feeding: false };
    s.hold = window.setTimeout(() => {
      if (strokes.get(e.pointerId) !== s || s.far || paused) return;
      s.feeding = true;
      audio.feed(...onSea(s.x, s.y));
    }, 450);
    strokes.set(e.pointerId, s);
    canvas.setPointerCapture(e.pointerId); // keep stirring when a mouse wanders over the panel
  });
  const letGoOfWater = (e: PointerEvent) => {
    const s = strokes.get(e.pointerId);
    if (!s) return;
    clearTimeout(s.hold);
    if (s.feeding) audio.feedEnd();
    strokes.delete(e.pointerId);
    if (!strokes.size) audio.stirEnd();
  };
  canvas.addEventListener('pointermove', e => {
    const s = strokes.get(e.pointerId);
    if (!s) return;
    if (paused) { letGoOfWater(e); return; }
    if (s.feeding) { s.x = e.clientX; s.y = e.clientY; audio.feed(...onSea(s.x, s.y)); return; } // the food follows your finger
    const dt = (e.timeStamp - s.t) / 1000;
    if (dt < 0.03) return; // plenty often
    if (!s.far && Math.hypot(e.clientX - s.x0, e.clientY - s.y0) < 10) return; // still just a touch
    s.far = true;
    clearTimeout(s.hold);
    const r = canvas.getBoundingClientRect(), side = Math.min(r.width, r.height);
    audio.stir((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height,
      (e.clientX - s.x) / side / Math.min(dt, 0.2), (e.clientY - s.y) / side / Math.min(dt, 0.2));
    s.x = e.clientX; s.y = e.clientY; s.t = e.timeStamp;
  });
  canvas.addEventListener('pointerup', letGoOfWater);
  canvas.addEventListener('pointercancel', letGoOfWater);
  canvas.addEventListener('lostpointercapture', letGoOfWater);
  canvas.addEventListener('contextmenu', e => { if (strokes.size) e.preventDefault(); }); // a long press feeds; no menu
  canvas.addEventListener('click', () => { if (!started) start(); });
  showPause();

  // Leaving: fade the sound out first, then go. (Inside the front page: rise
  // back up to the sky, which fades the sound itself.)
  const back = $<HTMLAnchorElement>('back');
  back.addEventListener('click', e => {
    if (opts.onBack) { e.preventDefault(); opts.onBack(); return; }
    // on its own page: the sound fades and white fog closes in; the front
    // page then rises up out of the same fog
    e.preventDefault();
    try { sessionStorage.setItem('ecosynth.rise', '1'); } catch { /* storage blocked: it just opens */ }
    const fog = document.createElement('div');
    fog.className = 'o-fog';
    body.appendChild(fog);
    requestAnimationFrame(() => requestAnimationFrame(() => fog.classList.add('on')));
    const go = () => { location.href = back.href; };
    if (audio.running) {
      paused = true;
      showPause();
      void audio.pause(0.15).then(() => setTimeout(go, 100));
    } else setTimeout(go, 650);
  });
  // Coming back with the browser's back button: stay quiet until asked.
  on(window, 'pagehide', () => { if (audio.running) { paused = true; audio.pause(); showPause(); } });

  // the sleep timer's hooks (the timer itself: shared/shell.ts)
  shell.sleep({
    started: () => started, paused: () => paused,
    fade: f => audio.setFade(f),
    note: t => sleepRow.note(t),
    refresh: () => sleepRow.refresh(),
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
  const mixS = mix01();                // the layer sliders, eased
  let amt = amounts(iS, mixS);
  let lvl = 0;                         // loudness, eased
  /** The palette to show: the one chosen, or on Live the clock's blend of two (checked every few seconds). */
  let liveT = -1e9, livePal = PALETTES[0];
  const paletteNow = (): Palette => {
    if (s.palette !== LIVE) return PALETTES[s.palette];
    const now = performance.now();
    if (now - liveT > 5000) {
      liveT = now;
      const { a, b, k } = liveAt(hourNow());
      livePal = glide(PALETTES[a], PALETTES[b], k);
    }
    return livePal;
  };
  let pal = paletteNow();
  let last = performance.now();

  shell.colours(pal);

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
    const mixTo = mix01();
    for (const L of LAYERS) mixS[L] += (mixTo[L] - mixS[L]) * k(0.8);
    amt = amounts(iS, mixS);
    pal = glide(pal, paletteNow(), k(0.8));
    shell.colours(pal);
    const target = audio.level();
    lvl += (target - lvl) * k(target > lvl ? 0.08 : 0.5);
    // what the sound just did: the picture acts it out, the panel's lights blink
    const events = audio.ctx ? audio.takeEvents(vt) : [];
    for (const e of events) { const L = layerOf(e); if (L) layerSliders[L].pulse(e.vel); }
    for (const L of LAYERS) layerSliders[L].reach(amt[L]);
    const f: Frame = {
      t: vt, dt: dt * speed, I: iS, amt, mixWaves: mixS.waves,
      phase: tide.phase(vt), swell: tide.swell(vt), breath: breath(vt),
      level: lvl, waveSpeed: wsS, current: mixS.music, pal, events, ambient: !audio.ctx,
    };
    scene.update(f);
    scene.render(f);
    g.putImageData(scene.img, 0, 0);
  }

  // 30 frames a second is plenty for slow water (and half the work of 60).
  // When the page is paused and still, a few frames a second keep palette
  // changes gliding. In a background tab the browser stops this loop entirely.
  // (While SHALLOWS is away from the front page, the loop rests.)
  let looping = false;
  function frame(now: number): void {
    if (!shell.active) { looping = false; return; }
    requestAnimationFrame(frame);
    const gap = paused && speed < 0.002 ? 1 / 8 : 1 / 30;
    const dt = (now - last) / 1000;
    if (dt < gap - 0.004) return;
    last = now;
    draw(Math.min(dt, 1));
  }
  function loop(): void {
    if (looping) return;
    looping = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  fit();
  if (shell.active) loop();

  // ---------- inside the front page: arriving and leaving ----------
  let playingWhenLeft = true;
  if (opts.embedded) startScreen.hidden = true;
  const handle: OceanHandle = {
    begin(ctx) {
      sharedCtx = ctx;
      // the first visit opens on the Reef
      let saved = false;
      try { saved = localStorage.getItem(KEY) !== null; } catch { /* storage blocked */ }
      if (!saved) applyPreset('Reef');
      void start();
    },
    enter() {
      if (shell.active) return;
      shell.enter('SHALLOWS · ambient ocean', pal);
      fit();
      loop();
      if (started && playingWhenLeft && paused) togglePause();
    },
    async leave() {
      if (!shell.active) return;
      playingWhenLeft = !paused;
      if (started && !paused) {
        // paused quietly: the picture isn't dimmed while it's still being seen leaving
        paused = true;
        await audio.pause(0.3);
        showPause();
      }
      shell.leave();
    },
  };

  // for testing from the browser console
  Object.assign(window, {
    ocean: {
      audio, scene, settings: s, start, togglePause, fit, refreshAll, changed, setSheet: shell.setSheet, setSide: shell.setSide, Scene, Tide, PALETTES, breath, swellPeriod, amounts,
      get vt() { return vt; }, get level() { return lvl; }, get amt() { return amt; }, get paused() { return paused; },
      sleepIn: shell.sleepIn,
    },
  });
  return handle;
}
