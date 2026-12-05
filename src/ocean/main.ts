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
import '../styles/ocean.css';
import { OceanAudio, type OceanParams } from './audio';
import { Tide, breath, swellPeriod } from './tide';
import { LAYERS, LAYER_NAMES, amounts, layerOf, type Layer, type Mix } from './life';
import { KEYS } from './music';
import { PALETTES, glide, type Palette, type RGB } from './palettes';
import { Scene, type Frame } from './scene';
import { choice, slider, tabs, type Slider } from './ui';
import { paintPreviews, type Look } from './previews';
import { pix } from '../shared/pix';
import { CYCLE, REEF, SETTINGS_KEY, cyclePalette } from '../shared/shallows';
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
  /** Showing (inside the front page it can be away). Keys and the like only act while it is. */
  let active = !opts.embedded;
  const on = <E extends Event>(t: EventTarget, type: string, fn: (e: E) => void, o?: AddEventListenerOptions) =>
    t.addEventListener(type, e => { if (active) fn(e as E); }, o);
  /** The site's audio context, when SHALLOWS is shown inside the front page. */
  let sharedCtx: AudioContext | undefined;
  // ---------- settings ----------
  type PixelSize = 'chunky' | 'medium' | 'fine';
  type Tab = 'mix' | 'sound' | 'look';
  type Sheet = 'peek' | 'half' | 'full';
  const SHEETS: Sheet[] = ['peek', 'half', 'full'];
  interface Settings {
    intensity: number; volume: number;   // 0–100
    mix: Mix;                            // each layer 0–100
    muted: Layer[];                      // layers you've silenced (their sliders keep their place)
    key: number;                         // index into KEYS
    pace: number; noiseTone: number; reverb: number; echo: number; // 0–100
    palette: number;                     // index into PALETTES; 3 = cycle through them
    pixel: PixelSize;
    waveSpeed: number; current: number;  // 0–100
    sleep: number;                       // minutes, 0 = off
    sheet: Sheet;                        // phone: how far the sheet is pulled up
    sideOpen: boolean;                   // wider screens: the side panel is out
    pinned: boolean;                     // … and stays out (or hides itself when you leave it)
    tab: Tab;
    scene: string;                       // the preset last picked ('' = none)
    sceneSig: string;                    // … and what it set, to tell when you've changed it since
    version: number;                     // of the saved layout, for moving old saves forward
  }
  const DEFAULT_MIX: Mix = { waves: 70, music: 70, melody: 50, chimes: 55, fish: 65, coral: 60, plants: 70, jelly: 50, whale: 40, rain: 50 };
  const DEFAULTS: Settings = {
    intensity: 55, volume: 80, mix: { ...DEFAULT_MIX }, muted: [],
    key: 0, pace: 50, noiseTone: 40, reverb: 60, echo: 35,
    palette: 0, pixel: 'medium', waveSpeed: 40, current: 50,
    sleep: 0, sheet: 'peek', sideOpen: window.innerWidth >= 1100, pinned: true, tab: 'mix',
    scene: '', sceneSig: '', version: 3,
  };
  const SLEEPS = [0, 15, 30, 60, 90];
  const KEY = SETTINGS_KEY;

  function load(): Settings {
    const s: Settings = { ...DEFAULTS, mix: { ...DEFAULT_MIX } };
    try {
      // the first version's settings carry over where they still mean the same thing
      const old = JSON.parse(localStorage.getItem('ocean.settings') ?? '{}');
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? { intensity: old.intensity, noiseTone: old.noiseTone, reverb: old.reverb, waveSpeed: old.waveSpeed, palette: old.palette, pixel: old.pixel, panelOpen: old.panelOpen };
      const num = (v: unknown, d: number, max = 100) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : d);
      for (const k of ['intensity', 'volume', 'pace', 'noiseTone', 'reverb', 'echo', 'waveSpeed', 'current'] as const) s[k] = num(saved[k], DEFAULTS[k]);
      for (const L of LAYERS) s.mix[L] = num(saved.mix?.[L], DEFAULT_MIX[L]);
      const layers = (v: unknown) => (Array.isArray(v) ? LAYERS.filter(L => v.includes(L)) : []);
      s.muted = layers(saved.muted);
      s.key = num(saved.key, 0, KEYS.length - 1);
      s.palette = num(saved.palette, 0, CYCLE);
      if (['chunky', 'medium', 'fine'].includes(saved.pixel)) s.pixel = saved.pixel;
      // (the sleep timer is for one sitting: it never comes back on by itself next time)
      // the panel used to be one box, open or folded (saves before version 3):
      // open becomes a half-pulled sheet on a phone and an open side panel
      if (SHEETS.includes(saved.sheet)) s.sheet = saved.sheet;
      else if (typeof saved.panelOpen === 'boolean') s.sheet = saved.panelOpen ? 'half' : 'peek';
      if (typeof saved.sideOpen === 'boolean') s.sideOpen = saved.sideOpen;
      else if (typeof saved.panelOpen === 'boolean') s.sideOpen = saved.panelOpen;
      if (typeof saved.pinned === 'boolean') s.pinned = saved.pinned;
      if (typeof saved.scene === 'string' && typeof saved.sceneSig === 'string') { s.scene = saved.scene.slice(0, 24); s.sceneSig = saved.sceneSig; }
      if (['mix', 'sound', 'look'].includes(saved.tab)) s.tab = saved.tab;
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
    vol: pix(['...X...', '..XX.X.', 'XXXX..X', 'XXXX..X', 'XXXX..X', '..XX.X.', '...X...']),
    mute: pix(['...X...', '..XX...', 'XXXXX.X', 'XXXX.X.', 'XXXXX.X', '..XX...', '...X...']),
    bars: pix(['....XX..', '....XX..', 'XX..XX..', 'XX..XX.X', 'XX..XX.X', 'XX.XXX.X', 'XX.XXX.X']),
    pin: pix(['.XXXXX.', '..XXX..', '..XXX..', '.XXXXX.', '...X...', '...X...', '...X...']),
    hide: pix(['XX..X..', '.XX..X.', '..XX..X', '.XX..X.', 'XX..X..']),
  };
  $('back').innerHTML = `${ICON.back}<span>BACK</span>`;
  $('pin').innerHTML = ICON.pin;
  $('hide').innerHTML = ICON.hide;
  $('panel').querySelector('.o-side-title')!.insertAdjacentHTML('beforebegin', `<i class="o-side-icon">${ICON.bars}</i>`);
  // leafy sprigs on three of the panel's corners (just for looks)
  {
    const SPRIG = [
      '......HL..........',
      '....HLLG...HL.....',
      '...LLGGD..LLGD....',
      '..LGGDD.SSGGD.....',
      '..GGD.SS..DD..HL..',
      '...D.SS.......LGG.',
      '....SS.....SSSGGD.',
      '...SS.....S...DD..',
      '..LS.HL..S........',
      '.HLS.LGG..........',
      'LLGSGGD...........',
      'LGGS.D............',
      '.GDS..............',
      '..DS..............',
      '...S..............',
      '.HSS..............',
      'LLGD..............',
      'LGGD..............',
      '.DD...............',
    ];
    const GREEN = { H: 'fill="#d7f59a"', L: 'fill="#8fd06a"', G: 'fill="#4f9a4a"', D: 'fill="#2d6438"', S: 'fill="#3d5a2e"' };
    const flipX = (r: string[]) => r.map(l => [...l].reverse().join(''));
    const flipY = (r: string[]) => [...r].reverse();
    const corners: [string, string[]][] = [['tl', SPRIG], ['bl', flipY(SPRIG)], ['br', flipX(flipY(SPRIG))]];
    $('panel').insertAdjacentHTML('beforeend', corners.map(([c, r]) => `<i class="o-sprig ${c}" aria-hidden="true">${pix(r, GREEN)}</i>`).join(''));
  }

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
    Lagoon: { intensity: 38, palette: 0, key: 1, pace: 40, mix: { waves: 65, music: 70, melody: 45, chimes: 50, fish: 80, coral: 45, plants: 90, jelly: 20, whale: 0, rain: 0 } },
    Reef: { ...REEF, mix: { ...REEF.mix } },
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
  function applyPreset(name: string): void {
    const p = PRESETS[name];
    const v = typeof p === 'function' ? p() : p;
    // a preset brings its own colours, unless you've chosen to cycle through them
    Object.assign(s, { intensity: v.intensity, palette: s.palette === CYCLE ? CYCLE : v.palette, key: v.key, pace: v.pace, mix: { ...v.mix } });
    s.muted = [];   // a preset is the whole scene: everything in it is heard
    s.scene = name;
    s.sceneSig = sceneSig();
    refreshAll();
    changed();
  }
  // Each preset is a tile with a little picture of its sea (drawn by the real
  // scene, when the browser is idle; previews.ts). Shuffle shows a die, Clear
  // the bare sand. On a phone they're a strip you swipe; in the side panel, a grid.
  const DIE = pix(['XXXXXXX', 'X.....X', 'X.X.X.X', 'X.....X', 'X.X.X.X', 'X.....X', 'XXXXXXX']);
  const LOOK_OF: Record<string, Look> = {
    Clear: { intensity: 55, palette: 0, mix: Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix },
  };
  const lookOf = (name: string): Look | null => { const p = PRESETS[name]; return typeof p === 'function' ? LOOK_OF[name] ?? null : p; };
  function tile(name: string, w: number, h: number): { b: HTMLButtonElement; pic: HTMLCanvasElement | null } {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'o-tile';
    const look = lookOf(name);
    b.innerHTML = `<span class="o-pic" style="width:${w}px;height:${h}px" aria-hidden="true">${look ? `<canvas width="${w}" height="${h}"></canvas>` : DIE}</span><span class="o-tile-name">${name}</span>`;
    return { b, pic: b.querySelector('canvas') };
  }
  const presetRow = document.createElement('div');
  presetRow.className = 'o-presets';
  const tiles: [string, HTMLButtonElement][] = [];
  const jobs = new Map<string, HTMLCanvasElement[]>();
  // the panel shows four of them (Storm is one of the ways to start; Shuffle is kept for later)
  /** A thin line between sections, a small diamond at each end. */
  const rule = () => { const r = document.createElement('div'); r.className = 'o-rule'; r.setAttribute('aria-hidden', 'true'); return r; };
  controls.appendChild(rule());
  const presetHead = document.createElement('h2');
  presetHead.className = 'o-head';
  presetHead.textContent = 'Presets';
  controls.appendChild(presetHead);
  for (const name of ['Lagoon', 'Reef', 'Night', 'Clear']) {
    const { b, pic } = tile(name, 72, 54);
    b.title = name === 'Clear' ? 'Clear: everything at zero, just sand and rocks. Then add things back.'
      : name === 'Shuffle' ? 'Shuffle: a new sea, picked at random' : `${name}: set every layer at once`;
    b.addEventListener('click', () => applyPreset(name));
    presetRow.appendChild(b);
    tiles.push([name, b]);
    if (pic) jobs.set(name, [pic]);
  }
  controls.appendChild(presetRow);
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
    const { b, pic } = tile(name, 64, 48);
    b.title = `Start in ${name}`;
    b.addEventListener('click', () => { applyPreset(name); start(); });
    moods.appendChild(b);
    if (pic) jobs.set(name, [...(jobs.get(name) ?? []), pic]);
  }
  paintPreviews([...jobs].map(([name, into]) => ({ look: lookOf(name)!, into })));

  // Play, Intensity and Volume: always to hand, at the top of the panel.
  // The speaker mutes (the volume goes to nothing) and unmutes (back to where it was).
  let unmuteTo = 80;
  interface Mini { el: HTMLElement; play: HTMLButtonElement; refresh(): void }
  const minis: Mini[] = [];
  const refreshMinis = () => minis.forEach(m => m.refresh());
  function makeMini(slot: HTMLElement): Mini {
    const el = document.createElement('div');
    el.className = 'o-mini';
    el.innerHTML = `<span class="o-mini-top" aria-hidden="true"><span class="o-label">Intensity</span><span class="o-val"></span></span>
      <button class="px-btn icon o-play" type="button"></button><span class="o-vol"><button class="o-spk" type="button"></button></span>`;
    const inten = slider({ label: 'Intensity', bare: true, master: true,
      get: () => s.intensity, set: v => { s.intensity = v; changed(); refreshMinis(); } });
    const vol = slider({ label: 'Volume', bare: true, get: () => s.volume, set: v => { s.volume = v; changed(); refreshMinis(); } });
    inten.el.classList.add('o-int');
    el.querySelector('.o-play')!.after(inten.el);
    el.querySelector('.o-vol')!.appendChild(vol.el);
    const val = el.querySelector('.o-mini-top .o-val')!;
    const play = el.querySelector<HTMLButtonElement>('.o-play')!;
    play.addEventListener('click', () => togglePause());
    const spk = el.querySelector<HTMLButtonElement>('.o-spk')!;
    spk.addEventListener('click', () => {
      if (s.volume > 0) { unmuteTo = s.volume; s.volume = 0; } else s.volume = unmuteTo || 80;
      changed();
      refreshMinis();
      announce(s.volume ? 'Sound on' : 'Muted');
    });
    let spkOff: boolean | null = null;
    slot.appendChild(el);
    const m: Mini = {
      el, play,
      refresh() {
        inten.refresh();
        vol.refresh();
        const v = String(s.intensity);
        if (val.textContent !== v) val.textContent = v;
        const off = s.volume === 0;
        if (off !== spkOff) {
          spkOff = off;
          spk.innerHTML = off ? ICON.mute : ICON.vol;
          spk.setAttribute('aria-label', off ? 'Unmute' : 'Mute');
          spk.title = off ? 'Unmute' : 'Mute';
          spk.setAttribute('aria-pressed', String(off));
        }
      },
    };
    minis.push(m);
    refreshers.push(m.refresh);
    m.refresh();
    return m;
  }
  makeMini($('mini-panel')).play.id = 'pause';

  const tabBar = tabs<Tab>([{ value: 'mix', text: 'Layers' }, { value: 'sound', text: 'Sound' }, { value: 'look', text: 'Look' }], () => s.tab, v => { s.tab = v; save(); });
  controls.appendChild(rule());
  controls.appendChild(tabBar.bar);
  for (const pane of Object.values(tabBar.panes)) controls.appendChild(pane);
  refreshers.push(tabBar.refresh);

  // LAYERS: one slider per layer, each with a light that blinks when the layer plays
  const LED: Record<Layer, string> = {
    waves: '#9fe3ff', music: '#c9a7ff', melody: '#ffd27a', chimes: '#fff3b0', fish: '#ff9a5a',
    coral: '#ff7a8a', plants: '#7fd17a', jelly: '#f7a9c6', whale: '#8fb7ff', rain: '#d4e8ff',
  };
  // Each row: its light (tap to mute: the light goes hollow), the name and the
  // slider. A muted layer fades away in sound and picture alike; its slider
  // keeps its place.
  const layerSliders = {} as Record<Layer, Slider>;
  const toggle = (list: Layer[], L: Layer) => (list.includes(L) ? list.filter(x => x !== L) : [...list, L]);
  const rowOf = {} as Record<Layer, { row: HTMLElement; mute: HTMLButtonElement }>;
  for (const L of LAYERS) {
    const name = LAYER_NAMES[L];
    const sl = add(tabBar.panes.mix, slider({ label: name, compact: true, led: LED[L], get: () => s.mix[L], set: v => { s.mix[L] = v; changed(); } }));
    layerSliders[L] = sl;
    const row = sl.el;
    row.classList.add('lrow');
    const mute = document.createElement('button');
    mute.type = 'button';
    mute.className = 'o-mute';
    mute.setAttribute('aria-label', `Mute ${name}`);
    mute.title = `Mute ${name}`;
    mute.appendChild(row.querySelector('.o-led')!);
    row.prepend(mute);
    mute.addEventListener('click', () => { s.muted = toggle(s.muted, L); showLayers(); changed(); });
    rowOf[L] = { row, mute };
  }
  function showLayers(): void {
    for (const L of LAYERS) {
      const { row, mute } = rowOf[L];
      mute.setAttribute('aria-pressed', String(s.muted.includes(L)));
      row.classList.toggle('dim', !heard(L));
    }
  }
  refreshers.push(showLayers);
  showLayers();
  const mixHint = document.createElement('p');
  mixHint.className = 'o-hint-row';
  mixHint.textContent = 'Bright part = what you hear now; Intensity brings each layer in. Tap a square to mute that layer.';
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

  // ---------- where the panel sits ----------
  // Narrow, or a tablet held upright: a sheet along the bottom with three
  // heights (peek: just Play, Intensity and Volume; half; full), pulled by its
  // handle. Otherwise a side panel, which either stays out (pinned) or slides
  // away three seconds after the mouse leaves it; while it's away a tab on the
  // edge brings it back (nothing else floats over the sea).
  // Whatever is out of sight is also out of the Tab order (inert).
  const panel = $('panel');
  const panelBody = $('panel-body');
  const grab = $<HTMLButtonElement>('grab');
  const pinBtn = $('pin');
  const edge = $('edge');
  const miniSlot = $('mini-panel');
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
    save();
    if (v === 'peek') rescueFocus(grab);
  }
  function setSide(open: boolean): void {
    clearTimeout(awayT);
    if (s.sideOpen === open) return;
    s.sideOpen = open;
    layout();
    save();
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
  pinBtn.addEventListener('click', () => { s.pinned = !s.pinned; layout(); save(); });
  $('hide').addEventListener('click', () => setSide(false));
  const bringBack = (e: MouseEvent) => {
    setClean(false);
    setSide(true);
    if (e.detail === 0) pinBtn.focus();   // from the keyboard: carry on inside the panel
  };
  edge.addEventListener('click', bringBack);
  let edgeT = 0;
  edge.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') edgeT = window.setTimeout(() => setSide(true), 250); });
  edge.addEventListener('pointerleave', () => clearTimeout(edgeT));
  panel.addEventListener('pointerenter', () => clearTimeout(awayT));
  panel.addEventListener('pointerleave', e => {
    if (e.pointerType !== 'mouse' || !autoHides()) return;
    clearTimeout(awayT);
    awayT = window.setTimeout(() => {
      // not while it's being used from the keyboard
      if (autoHides() && !panel.matches(':hover') && !panel.querySelector(':focus-visible')) setSide(false);
    }, 3000);
  });
  // with a finger there's no "leaving": a touch on the sea puts it away
  canvas.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' && autoHides()) setSide(false); });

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
    for (const c of inner.children) ro.observe(c);   // (a tab switch changes how much there is)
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
  layout();
  document.fonts?.ready.then(layout);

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
  on(window, 'resize', () => { clearTimeout(resizeT); resizeT = window.setTimeout(() => { fit(); layout(); }, 120); });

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

  async function start(): Promise<void> {
    if (started) return;
    started = true;
    body.classList.remove('idle');
    startScreen.classList.add('gone');
    setTimeout(() => { startScreen.hidden = true; }, 1300);
    armSleep();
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
    const clock = left > 0 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : '';
    sleepRow.note(clock);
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

  let quietT = 0;   // (the controls' quiet timer: see wake, below)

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
  on(document, 'fullscreenchange', showFull);
  on(document, 'webkitfullscreenchange', showFull);
  showFull();

  // In fullscreen the controls fade away after a few quiet seconds; any movement brings them back.
  function wake(): void {
    body.classList.remove('quiet');
    clearTimeout(quietT);
    if (isFull() || clean) quietT = window.setTimeout(() => body.classList.add('quiet'), clean ? 3000 : 4000);
  }

  // ---------- clean screen (H) ----------
  // Everything steps aside. A move, a tap or a key brings back just the small
  // things (the top bar, the edge tab, and on a phone the sheet's Play,
  // Intensity and Volume), which fade again after a few quiet seconds. H again, or opening the panel, ends it.
  function setClean(on: boolean): void {
    if (clean === on) return;
    clean = on;
    body.classList.toggle('clean', on);
    layout();
    announce(on ? 'Controls hidden. Press H to bring them back.' : 'Controls back');
    if (on) {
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
  on<KeyboardEvent>(window, 'keydown', e => {
    wake();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const onPressable = e.target instanceof Element && !!e.target.closest(PRESSABLE);
    if (e.code === 'Space' && !onPressable) {
      e.preventDefault();   // no page scroll
      if (!e.repeat) togglePause();
    } else if (e.code === 'KeyF' && !e.repeat && !(e.target instanceof Element && e.target.closest('input, textarea'))) {
      toggleFull();
    } else if (e.code === 'KeyH' && !e.repeat && !(e.target instanceof Element && e.target.closest('input, textarea'))) {
      setClean(!clean);
    } else if (e.key === 'Escape' && panel.contains(document.activeElement)) {
      // Escape from inside the controls puts them away
      if (mode === 'sheet' && s.sheet !== 'peek') { setSheet('peek'); grab.focus(); }
      else if (mode === 'side' && s.sideOpen) { setSide(false); edge.focus(); }
    }
  });
  // A button clicked with a mouse or finger lets go of the focus afterwards,
  // so Space goes back to play/pause (a keyboard press keeps it, as it should).
  on<MouseEvent>(document, 'click', e => {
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
  const paletteNow = () => (s.palette === CYCLE ? cyclePalette() : s.palette);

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
    const mixTo = mix01();
    for (const L of LAYERS) mixS[L] += (mixTo[L] - mixS[L]) * k(0.8);
    amt = amounts(iS, mixS);
    pal = glide(pal, PALETTES[paletteNow()], k(s.palette === CYCLE ? 15 : 0.8));
    uiColours(pal);
    const target = audio.level();
    lvl += (target - lvl) * k(target > lvl ? 0.08 : 0.5);
    // what the sound just did: the picture acts it out, the panel's lights blink
    const events = audio.ctx ? audio.takeEvents(vt) : [];
    for (const e of events) { const L = layerOf(e); if (L) layerSliders[L].pulse(e.vel); }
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
  // (While SHALLOWS is away from the front page, the loop rests.)
  let looping = false;
  function frame(now: number): void {
    if (!active) { looping = false; return; }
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
  if (active) loop();

  // ---------- inside the front page: arriving and leaving ----------
  // SHALLOWS' classes on <body> and its colours on the page are only there
  // while it's showing; the front page's title and theme colour come back.
  const BODY_CLASSES = ['ocean', 'idle', 'paused', 'quiet', 'clean', 'full', 'sheet', 'side', 'side-open', 'side-away'];
  let stashed: string[] = ['ocean'];
  let away = { title: document.title, theme: themeMeta?.content ?? '' };
  let playingWhenLeft = true;
  if (opts.embedded) {
    startScreen.hidden = true;
    stashed = ['ocean', ...BODY_CLASSES.filter(c => c !== 'ocean' && c !== 'idle' && body.classList.contains(c))];
    for (const c of BODY_CLASSES) body.classList.remove(c);
    host.inert = true;
  }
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
      if (active) return;
      active = true;
      host.inert = false;
      away = { title: document.title, theme: themeMeta?.content ?? '' };
      document.title = 'SHALLOWS · ambient ocean';
      for (const c of stashed) body.classList.add(c);
      for (const k of Object.keys(uiShown)) delete uiShown[k];
      uiColours(pal);
      fit();
      layout();
      loop();
      if (started && playingWhenLeft && paused) togglePause();
    },
    async leave() {
      if (!active) return;
      playingWhenLeft = !paused;
      if (started && !paused) {
        // paused quietly: the picture isn't dimmed while it's still being seen leaving
        paused = true;
        await audio.pause(0.3);
        showPause();
      }
      active = false;
      host.inert = true;
      stashed = BODY_CLASSES.filter(c => body.classList.contains(c));
      for (const c of BODY_CLASSES) body.classList.remove(c);
      const root = document.documentElement.style;
      for (const name of ['--o-bg', ...UI_VARS.map(([, n]) => n)]) root.removeProperty(name);
      document.title = away.title;
      if (themeMeta) themeMeta.content = away.theme;
    },
  };

  // for testing from the browser console
  Object.assign(window, {
    ocean: {
      audio, scene, settings: s, start, togglePause, fit, refreshAll, changed, setSheet, setSide, Scene, Tide, PALETTES, breath, swellPeriod, amounts,
      get vt() { return vt; }, get level() { return lvl; }, get amt() { return amt; }, get paused() { return paused; },
      sleepIn(sec: number) { s.sleep = 15; sleepRow.refresh(); sleepEnd = Date.now() + sec * 1000; sleepTick(); },
    },
  });
  return handle;
}
