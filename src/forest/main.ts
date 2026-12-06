// main.ts (forest) — wires UNDERGROWTH together: the settings panel, the
// Start button, the presets, pause and fullscreen, the sleep timer, taps on
// the ground, and the frame loop that plays every sound's event on the
// picture at the moment it's heard. mountForest puts it in place, either as
// its own page (page.ts) or inside the front page, which dives down to it
// and rises back (it then comes and goes: enter / leave).
//
// CLOCKS. Once the sound runs, the picture's event clock is the audio clock
// as heard (audio.heard(): its time minus the output's latency): each event
// the conductor queued is acted out on the first frame at or after its
// moment, starting its motion at how late that frame is. Before Start (and
// in the front page's preview) a silent metronome makes the events instead.
// The picture draws up to 60 frames a second, and drops to 30 if the device
// can't keep up.

import '../shared/pixel.css';
import '../shared/place.css';
import { BeatAudio, type BeatParams } from './audio';
import { EVENT_LAYER, LAYERS, LAYER_NAMES, amounts, stageOf, type Layer, type Mix } from './life';
import { KEYS, MOODS } from './music';
import { STYLES, type BassSound, type Kit, type StyleId } from './patterns';
import type { ArpSound, LeadSound } from './voices';
import { LIVE, LIVE_KEYS, PALETTES, glide, type Palette } from './palettes';
import { Scene, type Frame } from './scene';
import { Metro } from './metro';
import { paintPreviews, type Look } from './previews';
import { choice, sections, slider } from '../shared/ui';
import { ICON, layerRows, makeMini, rule, tile, type Mini } from '../shared/panel';
import { SHEETS, fitPixels, makeShell, type Sheet } from '../shared/shell';
import { blendAt, hourNow } from '../shared/clock';
import { placeHTML } from '../shared/markup';
import { FOREST_KEY } from './last';

export interface MountOptions {
  /** Shown inside the front page: no start card (the click on its card was the start). */
  embedded?: boolean;
  /** The Back button (inside the front page: rise back up to the sky). */
  onBack?: () => void;
}
export interface ForestHandle {
  begin(ctx: AudioContext): void;
  enter(): void;
  leave(): Promise<void>;
}


const FOREST_HTML = placeHTML({
  canvasLabel: 'A pixel-art forest floor seen from above: moss, leaves, mushrooms, flowers, ferns and bugs, all moving to the beat',
  title: 'UNDERGROWTH',
  tagline: 'A forest floor that grooves. Drums, bass, chords and bugs, always in time.',
  keys: '1–8 presets &nbsp;·&nbsp; T tap tempo &nbsp;·&nbsp; N new pattern &nbsp;·&nbsp; B build',
});

export function mountForest(host: HTMLElement, opts: MountOptions = {}): ForestHandle {
  host.insertAdjacentHTML('afterbegin', FOREST_HTML);
  let sharedCtx: AudioContext | undefined;

  // ---------- settings ----------
  interface Settings {
    intensity: number; volume: number;            // 0–100
    mix: Mix;                                     // each layer 0–100
    muted: Layer[];
    solo: Layer | null;
    style: StyleId; bpm: number; swing: number;   // bpm 70–140, swing 0–100
    kit: Kit; bassSound: BassSound; busy: number; auto: boolean;
    key: number; mood: number; lead: LeadSound; arp: ArpSound;
    reverb: number; delay: number; tone: number;  // 0–100
    palette: number;                              // index into PALETTES; LIVE follows the clock
    bugs: number;                                 // 0–100
    motion: number;                               // 0 as the device says, 1 gentle, 2 full
    sleep: number;
    sheet: Sheet; sideOpen: boolean; pinned: boolean;
    scene: string; sceneSig: string;
    version: number;
  }
  const DEFAULT_MIX: Mix = { kick: 80, snare: 70, hats: 70, perc: 65, bass: 80, chords: 80, lead: 55, arp: 60, texture: 75 };
  const DEFAULTS: Settings = {
    intensity: 58, volume: 75, mix: { ...DEFAULT_MIX }, muted: [], solo: null,
    style: 'lofi', bpm: STYLES.lofi.bpm, swing: STYLES.lofi.swing, kit: STYLES.lofi.kit, bassSound: STYLES.lofi.bass, busy: 45, auto: true,
    key: 0, mood: 1, lead: 'flute', arp: 'pluck', reverb: 45, delay: 30, tone: 40,
    palette: 0, bugs: 60, motion: 0, sleep: 0,
    sheet: 'peek', sideOpen: window.innerWidth >= 1100, pinned: true,
    scene: '', sceneSig: '', version: 1,
  };
  const STYLE_IDS = Object.keys(STYLES) as StyleId[];
  const KITS: Kit[] = ['soft', 'punchy', 'dusty', 'electronic'];
  const BASSES: BassSound[] = ['sub', 'pluck', 'acid'];
  const LEADS: LeadSound[] = ['flute', 'square', 'bell'];
  const ARPS: ArpSound[] = ['pluck', 'bell', 'glass'];
  const SLEEPS = [0, 15, 30, 60, 90];

  function load(): Settings {
    const s: Settings = { ...DEFAULTS, mix: { ...DEFAULT_MIX } };
    try {
      const saved = JSON.parse(localStorage.getItem(FOREST_KEY) ?? 'null');
      if (!saved) return s;
      const num = (v: unknown, d: number, max = 100, min = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d);
      const one = <T>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
      for (const k of ['intensity', 'volume', 'swing', 'busy', 'reverb', 'delay', 'tone', 'bugs'] as const) s[k] = num(saved[k], DEFAULTS[k]);
      for (const L of LAYERS) s.mix[L] = num(saved.mix?.[L], DEFAULT_MIX[L]);
      s.muted = Array.isArray(saved.muted) ? LAYERS.filter(L => saved.muted.includes(L)) : [];
      s.solo = one(saved.solo, LAYERS, null as Layer | null);
      s.style = one(saved.style, STYLE_IDS, DEFAULTS.style);
      s.bpm = num(saved.bpm, STYLES[s.style].bpm, 140, 70);
      s.kit = one(saved.kit, KITS, STYLES[s.style].kit);
      s.bassSound = one(saved.bassSound, BASSES, STYLES[s.style].bass);
      s.auto = typeof saved.auto === 'boolean' ? saved.auto : true;
      s.key = num(saved.key, 0, KEYS.length - 1);
      s.mood = num(saved.mood, 1, MOODS.length - 1);
      s.lead = one(saved.lead, LEADS, 'flute');
      s.arp = one(saved.arp, ARPS, 'pluck');
      s.palette = num(saved.palette, 0, LIVE);
      s.motion = num(saved.motion, 0, 2);
      if (SHEETS.includes(saved.sheet)) s.sheet = saved.sheet;
      if (typeof saved.sideOpen === 'boolean') s.sideOpen = saved.sideOpen;
      if (typeof saved.pinned === 'boolean') s.pinned = saved.pinned;
      if (typeof saved.scene === 'string' && typeof saved.sceneSig === 'string') { s.scene = saved.scene.slice(0, 24); s.sceneSig = saved.sceneSig; }
    } catch { /* private mode, or nothing saved yet */ }
    return s;
  }
  const s = load();
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = window.setTimeout(() => { try { localStorage.setItem(FOREST_KEY, JSON.stringify(s)); } catch { /* private mode */ } }, 300); };
  const heard = (L: Layer) => (s.solo ? s.solo === L : !s.muted.includes(L));
  const mix01 = (): Mix => Object.fromEntries(LAYERS.map(L => [L, heard(L) ? s.mix[L] / 100 : 0])) as Mix;

  // ---------- the palette (or the clock's blend of two) ----------
  let liveT = -1e9, livePal = PALETTES[0];
  const paletteNow = (): Palette => {
    if (s.palette !== LIVE) return PALETTES[s.palette];
    const now = performance.now();
    if (now - liveT > 5000) {
      liveT = now;
      const { a, b, k } = blendAt(LIVE_KEYS, hourNow());
      livePal = glide(PALETTES[a], PALETTES[b], k);
    }
    return livePal;
  };
  const nightOf = (p: Palette) => (p.bio > 0.6 ? 1 : 0);

  const params = (): BeatParams => ({
    intensity: s.intensity / 100, volume: s.volume / 100, mix: mix01(),
    style: s.style, bpm: s.bpm, swing: s.swing / 100, kit: s.kit, bassSound: s.bassSound, busy: s.busy / 100, auto: s.auto,
    key: s.key, mood: s.mood, lead: s.lead, arp: s.arp, reverb: s.reverb / 100, delay: s.delay / 100, tone: s.tone / 100,
    night: nightOf(paletteNow()),
  });

  // ---------- the pieces ----------
  const scene = new Scene();
  const audio = new BeatAudio(params());
  const metro = new Metro(s.bpm);
  const body = document.body;
  const changed = () => { audio.set(params()); metro.bpm = s.bpm; save(); };
  let pageRefresh = () => {};
  const shell = makeShell({ root: host, embedded: !!opts.embedded, bodyClass: 'forest', state: s, save, togglePause, keys: onKey, onScroll: () => pageRefresh() });
  const { $, on, canvas, announce } = shell;
  const g = canvas.getContext('2d', { alpha: false })!;

  // ---------- the panel ----------
  const controls = $('controls');
  const refreshers: (() => void)[] = [];
  const add = <C extends { el: HTMLElement; refresh(): void }>(parent: HTMLElement, c: C): C => { parent.appendChild(c.el); refreshers.push(c.refresh); return c; };
  const refreshAll = () => refreshers.forEach(f => f());

  // presets: one tap sets everything
  interface Preset {
    title: string; style: StyleId; intensity: number; palette: number; key: number; mood: number;
    lead: LeadSound; arp: ArpSound; reverb: number; delay: number; tone: number; busy: number; mix: Mix;
    bpm?: number; swing?: number; kit?: Kit; bassSound?: BassSound;
  }
  const M = (kick: number, snare: number, hats: number, perc: number, bass: number, chords: number, lead: number, arp: number, texture: number): Mix => ({ kick, snare, hats, perc, bass, chords, lead, arp, texture });
  const PRESETS: Record<string, Preset | (() => Preset)> = {
    Moss: { title: 'Lo-fi Moss', style: 'lofi', intensity: 58, palette: 0, key: 0, mood: 1, lead: 'flute', arp: 'pluck', reverb: 45, delay: 30, tone: 35, busy: 45, mix: M(80, 75, 70, 60, 80, 85, 55, 55, 80) },
    Glade: { title: 'Deep House Glade', style: 'house', intensity: 74, palette: 1, key: 1, mood: 0, lead: 'bell', arp: 'pluck', reverb: 40, delay: 35, tone: 58, busy: 55, mix: M(90, 75, 80, 70, 85, 80, 45, 60, 50) },
    Brambles: { title: 'Breakbeat Brambles', style: 'breaks', intensity: 82, palette: 1, key: 2, mood: 4, lead: 'square', arp: 'glass', reverb: 35, delay: 25, tone: 62, busy: 70, mix: M(90, 90, 85, 80, 85, 60, 60, 55, 45) },
    Puddle: { title: 'Dub Puddle', style: 'dub', intensity: 64, palette: 2, key: 0, mood: 0, lead: 'bell', arp: 'pluck', reverb: 60, delay: 85, tone: 40, busy: 35, mix: M(85, 70, 55, 60, 100, 75, 40, 30, 60) },
    Ferns: { title: 'Downtempo Ferns', style: 'down', intensity: 56, palette: 0, key: 3, mood: 2, lead: 'flute', arp: 'bell', reverb: 60, delay: 40, tone: 45, busy: 40, mix: M(70, 65, 60, 70, 75, 85, 60, 60, 85) },
    Firefly: { title: 'Firefly Night', style: 'firefly', intensity: 68, palette: 3, key: 2, mood: 2, lead: 'bell', arp: 'glass', reverb: 70, delay: 55, tone: 35, busy: 30, mix: M(70, 40, 50, 60, 75, 70, 35, 100, 80) },
    Shuffle: () => {
      const r = (a: number, b: number) => Math.round(a + Math.random() * (b - a));
      const pick = <T>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)];
      const style = pick(STYLE_IDS);
      return {
        title: 'Shuffle', style, intensity: r(40, 90), palette: r(0, 3), key: r(0, KEYS.length - 1), mood: r(0, MOODS.length - 1),
        lead: pick(LEADS), arp: pick(ARPS), reverb: r(25, 70), delay: r(15, 70), tone: r(30, 70), busy: r(25, 75),
        mix: Object.fromEntries(LAYERS.map(L => [L, Math.random() < 0.1 ? 0 : r(40, 100)])) as Mix,
      };
    },
    Clear: () => ({
      title: 'Clear', style: s.style, intensity: s.intensity, palette: s.palette, key: s.key, mood: s.mood, lead: s.lead, arp: s.arp,
      reverb: s.reverb, delay: s.delay, tone: s.tone, busy: s.busy, bpm: s.bpm, swing: s.swing, kit: s.kit, bassSound: s.bassSound,
      mix: Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix,
    }),
  };
  const ORDER = ['Moss', 'Glade', 'Brambles', 'Puddle', 'Ferns', 'Firefly', 'Shuffle', 'Clear'];
  const sceneSig = () => JSON.stringify([s.intensity, s.style, s.bpm, s.key, s.mood, LAYERS.map(L => s.mix[L])]);
  function applyPreset(name: string): void {
    const p0 = PRESETS[name];
    const v = typeof p0 === 'function' ? p0() : p0;
    const st = STYLES[v.style];
    Object.assign(s, {
      style: v.style, intensity: v.intensity, key: v.key, mood: v.mood, lead: v.lead, arp: v.arp,
      reverb: v.reverb, delay: v.delay, tone: v.tone, busy: v.busy, mix: { ...v.mix },
      bpm: v.bpm ?? st.bpm, swing: v.swing ?? st.swing, kit: v.kit ?? st.kit, bassSound: v.bassSound ?? st.bass,
      palette: s.palette === LIVE ? LIVE : v.palette,
    });
    s.muted = []; s.solo = null;
    s.scene = name;
    s.sceneSig = sceneSig();
    refreshAll();
    changed();
    announce(v.title);
  }
  const presetTitle = (name: string) => { const p = PRESETS[name]; return typeof p === 'function' ? name : p.title; };
  const LOOK_OF: Record<string, Look> = { Clear: { intensity: 50, palette: 0, mix: Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix } };
  const lookOf = (name: string): Look | null => { const p = PRESETS[name]; return typeof p === 'function' ? LOOK_OF[name] ?? null : p; };
  const TILE_NAME: Record<string, string> = { Moss: 'Moss', Glade: 'Glade', Brambles: 'Bramble', Puddle: 'Puddle', Ferns: 'Ferns', Firefly: 'Firefly', Shuffle: 'Shuffle', Clear: 'Clear' };
  const tileOf = (name: string, w: number, h: number) => tile(TILE_NAME[name], w, h, !!lookOf(name));
  const presetRow = document.createElement('div');
  presetRow.className = 'o-presets many';
  const tiles: [string, HTMLButtonElement][] = [];
  const jobs = new Map<string, HTMLCanvasElement[]>();
  ORDER.forEach((name, i) => {
    const { b, pic } = tileOf(name, 72, 54);
    b.title = name === 'Clear' ? 'Clear (8): everything at zero, just soil, leaves and stones. Then add things back.'
      : name === 'Shuffle' ? 'Shuffle (7): a new groove, picked at random' : `${presetTitle(name)} (${i + 1})`;
    b.addEventListener('click', () => applyPreset(name));
    presetRow.appendChild(b);
    tiles.push([name, b]);
    if (pic) jobs.set(name, [pic]);
  });
  refreshers.push(() => {
    const mine = s.scene && s.sceneSig === sceneSig() ? s.scene : '';
    for (const [name, b] of tiles) {
      b.classList.toggle('on', name === mine);
      if (name === mine) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
  });

  // the start card: or start in a mood
  const moods = $('moods');
  for (const name of ['Moss', 'Glade', 'Puddle', 'Firefly']) {
    const { b, pic } = tileOf(name, 64, 48);
    b.title = `Start in ${presetTitle(name)}`;
    b.addEventListener('click', () => { applyPreset(name); start(); });
    moods.appendChild(b);
    if (pic) jobs.set(name, [...(jobs.get(name) ?? []), pic]);
  }
  paintPreviews([...jobs].map(([name, into]) => ({ look: lookOf(name)!, into })));

  // Play, Intensity (with its stage) and Volume, always at the top
  const minis: Mini[] = [];
  const mini = makeMini($('mini-panel'), {
    intensity: { get: () => s.intensity, set: v => { s.intensity = v; changed(); }, text: v => `${v} · ${stageOf(v)}` },
    volume: { get: () => s.volume, set: v => { s.volume = v; changed(); } },
    onPlay: () => togglePause(),
    announce,
  });
  mini.play.id = 'pause';
  minis.push(mini);
  refreshers.push(mini.refresh);

  const page = sections([{ value: 'mix', text: 'Mix' }, { value: 'beat', text: 'Beat' }, { value: 'sound', text: 'Sound' }, { value: 'look', text: 'Look' }], controls);
  pageRefresh = page.refresh;
  controls.before(page.bar);
  page.panes.mix.appendChild(presetRow);
  controls.append(page.panes.mix, rule(), page.panes.beat, rule(), page.panes.sound, rule(), page.panes.look);

  // MIX: a slider per layer, its light, mute (the light) and solo (S)
  const LED: Record<Layer, string> = {
    kick: '#f0a35e', snare: '#9fe0c8', hats: '#e9dcb4', perc: '#8cbf4a', bass: '#e8a0a0',
    chords: '#ff8fb1', lead: '#ffb347', arp: '#e9ff9a', texture: '#b4d36a',
  };
  const rows = layerRows(page.panes.mix, {
    layers: LAYERS, names: LAYER_NAMES, led: LED,
    get: L => s.mix[L], set: (L, v) => { s.mix[L] = v; },
    muted: () => s.muted, setMuted: list => { s.muted = list; },
    solo: { get: () => s.solo, set: L => { s.solo = L; } },
    changed,
  });
  const layerSliders = rows.sliders;
  refreshers.push(rows.refresh);
  const mixHint = document.createElement('p');
  mixHint.className = 'o-hint-row';
  mixHint.textContent = 'Bright part = what you hear now; Intensity brings each layer in. Square: mute. S: solo.';
  page.panes.mix.appendChild(mixHint);

  // BEAT
  const beat = page.panes.beat;
  const bpmOf = (v: number) => Math.round(70 + v * 0.7);
  add(beat, slider({ label: 'Tempo', ends: ['70', '140'], show: v => `${bpmOf(v)} BPM`, get: () => Math.round(((s.bpm - 70) / 70) * 100), set: v => { s.bpm = bpmOf(v); changed(); } }));
  add(beat, slider({ label: 'Swing', ends: ['straight', 'swung'], get: () => s.swing, set: v => { s.swing = v; changed(); } }));
  const styleRow = add(beat, choice('Style', STYLE_IDS.map(id => ({ value: id, text: STYLES[id].name.replace('Breakbeat', 'Breaks').replace('Downtempo', 'Down') })), () => s.style, v => {
    const st = STYLES[v];
    Object.assign(s, { style: v, bpm: st.bpm, swing: st.swing, kit: st.kit, bassSound: st.bass });
    refreshAll();
    changed();
  }));
  styleRow.el.classList.add('two');
  add(beat, choice('Drum kit', KITS.map(k => ({ value: k, text: k === 'electronic' ? 'Electro' : k })), () => s.kit, v => { s.kit = v; changed(); }));
  add(beat, choice('Bass', BASSES.map(b => ({ value: b, text: b })), () => s.bassSound, v => { s.bassSound = v; changed(); }));
  add(beat, slider({ label: 'Busyness', ends: ['sparse', 'busy'], get: () => s.busy, set: v => { s.busy = v; changed(); } }));
  add(beat, choice('Structure', [{ value: 1, text: 'Auto' }, { value: 0, text: 'Off' }], () => (s.auto ? 1 : 0), v => { s.auto = v === 1; changed(); announce(s.auto ? 'Auto structure on' : 'Auto structure off'); }));
  const actions = document.createElement('div');
  actions.className = 'o-actions';
  const action = (text: string, title: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'px-btn';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', fn);
    actions.appendChild(b);
    return b;
  };
  action('New', 'New pattern (N): from the next bar', () => newPattern());
  action('Build', 'Build up, then drop (B): from the next bar', () => buildDrop());
  action('Break', 'Breakdown: from the next bar', () => { if (!started) return; audio.requestBreakdown(); announce('Breakdown at the next bar'); });
  beat.appendChild(actions);

  // SOUND
  const sound = page.panes.sound;
  add(sound, choice('Key', KEYS.map((k, i) => ({ value: i, text: k.name })), () => s.key, v => { s.key = v; changed(); })).el.classList.add('two');
  add(sound, choice('Chords', MOODS.map((m, i) => ({ value: i, text: m.name })), () => s.mood, v => { s.mood = v; changed(); })).el.classList.add('two');
  add(sound, choice('Lead', LEADS.map(l => ({ value: l, text: l })), () => s.lead, v => { s.lead = v; changed(); }));
  add(sound, choice('Arp', ARPS.map(a => ({ value: a, text: a })), () => s.arp, v => { s.arp = v; changed(); }));
  add(sound, slider({ label: 'Reverb', get: () => s.reverb, set: v => { s.reverb = v; changed(); } }));
  add(sound, slider({ label: 'Delay', get: () => s.delay, set: v => { s.delay = v; changed(); } }));
  add(sound, slider({ label: 'Tone', ends: ['dark', 'bright'], get: () => s.tone, set: v => { s.tone = v; changed(); } }));
  const sleepRow = add(sound, choice('Sleep', SLEEPS.map(m => ({ value: m, text: m ? String(m) : 'Off' })), () => s.sleep, v => {
    s.sleep = v;
    shell.armSleep();
    save();
    announce(v ? `Sleep timer: ${v} minutes` : 'Sleep timer off');
  }));

  // LOOK
  const look = page.panes.look;
  add(look, choice('Palette', [...PALETTES.map((p, i) => ({ value: i, text: p.name })), { value: LIVE, text: 'Live' }], () => s.palette, v => { s.palette = v; save(); audio.set(params()); })).el.classList.add('two');
  add(look, slider({ label: 'Bugs', ends: ['few', 'lots'], get: () => s.bugs, set: v => { s.bugs = v; save(); } }));
  add(look, choice('Motion', [{ value: 0, text: 'Auto' }, { value: 1, text: 'Gentle' }, { value: 2, text: 'Full' }], () => s.motion, v => { s.motion = v; save(); }));

  // ---------- keys ----------
  let taps: number[] = [];
  function onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const n = Number(e.key);
    if (n >= 1 && n <= 8) { applyPreset(ORDER[n - 1]); if (!started && !opts.embedded) void start(); return true; }
    const k = e.key.toLowerCase();
    if (k === 't') { tapTempo(); return true; }
    if (k === 'n') { newPattern(); return true; }
    if (k === 'b') { buildDrop(); return true; }
    return false;
  }
  function tapTempo(): void {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now);
    if (taps.length > 5) taps.shift();
    if (taps.length < 2) { announce('Tap again'); return; }
    const gaps = taps.slice(1).map((t, i) => t - taps[i]);
    const bpm = Math.round(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length));
    s.bpm = Math.min(140, Math.max(70, bpm));
    refreshAll();
    changed();
    announce(`${s.bpm} BPM`);
  }
  function newPattern(): void { audio.newPattern(); announce('New pattern from the next bar'); }
  function buildDrop(): void {
    if (!started) return;
    audio.requestBuild();
    announce(audio.section === 'build' ? 'Drop at the next bar' : 'Build from the next bar');
  }

  // ---------- size: a low-resolution canvas, scaled up by a whole number ----------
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
    audio.set(params());
    await audio.start(sharedCtx);
    showPause();
  }
  function togglePause(): void {
    if (!started) { void start(); return; }
    paused = !paused;
    announce(paused ? 'Paused' : 'Playing');
    if (paused) void audio.pause();
    else void audio.resume();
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
  $('start').addEventListener('click', () => void start());

  // Tapping the ground: a note from the chord, on the next 16th, and a ring.
  // A bug (or a mushroom) under your finger answers too. Taps on the panel
  // never get here (it sits above the picture).
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!started) return;
    if (paused) return;
    const r = canvas.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
    const hit = scene.hit(u, v, 12 / (r.width / scene.W) + 3);
    audio.touch(u, v);
    if (hit) audio.poke(hit.kind, hit.x / scene.W, hit.y / scene.H);
  });
  canvas.addEventListener('click', () => { if (!started) void start(); });
  showPause();

  const back = $<HTMLAnchorElement>('back');
  back.addEventListener('click', e => {
    if (opts.onBack) { e.preventDefault(); opts.onBack(); return; }
    e.preventDefault();
    try { sessionStorage.setItem('ecosynth.rise', '1'); } catch { /* it just opens */ }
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
  on(window, 'pagehide', () => { if (audio.running) { paused = true; void audio.pause(); showPause(); } });

  shell.sleep({
    started: () => started, paused: () => paused,
    fade: f => audio.setFade(f),
    note: t => sleepRow.note(t),
    refresh: () => sleepRow.refresh(),
  });

  const calmMQ = matchMedia('(prefers-reduced-motion: reduce)');
  const calmNow = () => (s.motion === 0 ? calmMQ.matches : s.motion === 1);

  // ---------- the frame loop ----------
  let speed = 1;
  let iS = s.intensity / 100;
  const mixS = mix01();
  let amt = amounts(iS, mixS);
  let pal = paletteNow();
  let night = nightOf(pal);
  let last = performance.now();
  let cost = 0;          // how long a frame takes to draw (ms, smoothed)
  let gap = 1 / 60;
  shell.colours(pal);

  function draw(dt: number): void {
    const k = (tc: number) => 1 - Math.exp(-dt / tc);
    speed += ((paused ? 0 : 1) - speed) * k(0.3);
    iS += (s.intensity / 100 - iS) * k(1.2);
    const mixTo = mix01();
    for (const L of LAYERS) mixS[L] += (mixTo[L] - mixS[L]) * k(0.6);
    amt = amounts(iS, mixS);
    const want = paletteNow();
    pal = glide(pal, want, k(0.8));
    shell.colours(pal);
    if (nightOf(want) !== night) { night = nightOf(want); audio.set(params()); }
    // what the sound did just now (or, before Start, the silent beat)
    let now: number, events: Frame['events'];
    if (audio.ctx && started) {
      now = audio.heard();
      events = audio.running ? audio.takeEvents(now) : [];
    } else {
      now = performance.now() / 1000;
      events = metro.run(now, amt);
    }
    for (const e of events) { const L = EVENT_LAYER[e.type]; if (L && audio.ctx) layerSliders[L].pulse(Math.min(1, e.vel * 1.4)); }
    for (const L of LAYERS) layerSliders[L].reach(amt[L]);
    const f: Frame = {
      dt: dt * speed, now, I: iS, amt, pal, events, bugs: s.bugs / 100,
      beat: 60 / s.bpm, lead: s.lead, calm: calmNow(),
    };
    scene.update(f);
    scene.render(f);
    g.putImageData(scene.img, 0, 0);
  }

  let looping = false;
  function frame(nowMs: number): void {
    if (!shell.active) { looping = false; return; }
    requestAnimationFrame(frame);
    const still = paused && speed < 0.002;
    const want = still ? 1 / 8 : gap;
    const dt = (nowMs - last) / 1000;
    if (dt < want - 0.004) return;
    last = nowMs;
    const t0 = performance.now();
    draw(Math.min(dt, 0.25));
    // too slow for 60 a second? then 30 (and back up if it gets quick again)
    cost += (performance.now() - t0 - cost) * 0.05;
    if (gap < 1 / 40 && cost > 11) gap = 1 / 30;
    else if (gap > 1 / 40 && cost < 5) gap = 1 / 60;
  }
  function loop(): void {
    if (looping) return;
    looping = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  fit();
  if (shell.active) loop();

  // ---------- inside the front page ----------
  let playingWhenLeft = true;
  if (opts.embedded) startScreen.hidden = true;
  const handle: ForestHandle = {
    begin(ctx) {
      sharedCtx = ctx;
      let saved = false;
      try { saved = localStorage.getItem(FOREST_KEY) !== null; } catch { /* storage blocked */ }
      if (!saved) applyPreset('Moss');
      void start();
    },
    enter() {
      if (shell.active) return;
      shell.enter('UNDERGROWTH · forest beats', pal);
      fit();
      loop();
      if (started && playingWhenLeft && paused) togglePause();
    },
    async leave() {
      if (!shell.active) return;
      playingWhenLeft = !paused;
      if (started && !paused) {
        paused = true;
        await audio.pause(0.3);
        showPause();
      }
      shell.leave();
    },
  };

  Object.assign(window, {
    forest: {
      audio, scene, settings: s, start, togglePause, fit, refreshAll, changed, applyPreset, PRESETS, ORDER,
      setSheet: shell.setSheet, setSide: shell.setSide, sleepIn: shell.sleepIn,
      get amt() { return amt; }, get paused() { return paused; }, get cost() { return cost; }, get gap() { return gap; },
    },
  });
  return handle;
}
