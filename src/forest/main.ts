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
import { EVENT_LAYER, LAYERS, LAYER_NAMES, POKE, SLIDER_ORDER, amounts, stageOf, type Layer, type Mix } from './life';
import { KEYS } from './music';
import { STYLES } from './patterns';
import { LIVE, LIVE_KEYS, PALETTES, glide, type Palette } from './palettes';
import { Scene, type Frame } from './scene';
import { Metro } from './metro';
import { paintPreviews, type Look } from './previews';
import { choice, sections, slider } from '../shared/ui';
import { ICON, layerRows, makeMini, rule, tile, type Mini } from '../shared/panel';
import { fitPixels, makeShell } from '../shared/shell';
import { blendAt, hourNow } from '../shared/clock';
import { placeHTML } from '../shared/markup';
import { FOREST_KEY } from './last';
import { GLADE, M, SLEEPS, STYLE_IDS, load, mixOf, nightOf, paramsOf, setPreset, type Preset } from './settings';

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
  keys: '1–4 presets &nbsp;·&nbsp; T tap tempo &nbsp;·&nbsp; N new pattern &nbsp;·&nbsp; B build',
});

export function mountForest(host: HTMLElement, opts: MountOptions = {}): ForestHandle {
  host.insertAdjacentHTML('afterbegin', FOREST_HTML);
  let sharedCtx: AudioContext | undefined;

  const s = load();
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = window.setTimeout(() => { try { localStorage.setItem(FOREST_KEY, JSON.stringify(s)); } catch { /* private mode */ } }, 300); };
  const mix01 = (): Mix => mixOf(s);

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

  const params = (): BeatParams => paramsOf(s, mix01(), nightOf(paletteNow()));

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
  const PRESETS: Record<string, Preset | (() => Preset)> = {
    Glade: GLADE,
    Puddle: { title: 'Dub Puddle', style: 'dub', intensity: 64, palette: 2, key: 0, mood: 0, lead: 'dragonfly', arp: 'pluck', reverb: 60, delay: 85, tone: 40, busy: 35, mix: M(85, 70, 55, 60, 100, 75, 40, 30, 60) },
    // a slow, warm night groove: soft drums, round bass, dreamy pads, the dragonfly's whistle over the top
    Firefly: { title: 'Firefly Night', style: 'down', intensity: 62, palette: 3, key: 3, mood: 2, lead: 'dragonfly', arp: 'pluck', reverb: 65, delay: 45, tone: 46, busy: 35, mix: M(68, 55, 55, 50, 68, 88, 52, 58, 60) },
    Clear: () => ({
      title: 'Clear', style: s.style, intensity: s.intensity, palette: s.palette, key: s.key, mood: s.mood, lead: s.lead, arp: s.arp,
      reverb: s.reverb, delay: s.delay, tone: s.tone, busy: s.busy, bpm: s.bpm, swing: s.swing, kit: s.kit, bassSound: s.bassSound,
      mix: Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix,
    }),
  };
  const ORDER = ['Glade', 'Puddle', 'Firefly', 'Clear'];
  const sceneSig = () => JSON.stringify([s.intensity, s.style, s.bpm, s.key, s.mood, LAYERS.map(L => s.mix[L])]);
  function applyPreset(name: string): void {
    const p0 = PRESETS[name];
    const v = typeof p0 === 'function' ? p0() : p0;
    setPreset(s, v);
    s.scene = name;
    s.sceneSig = sceneSig();
    refreshAll();
    changed();
    announce(v.title);
  }
  const presetTitle = (name: string) => { const p = PRESETS[name]; return typeof p === 'function' ? name : p.title; };
  const LOOK_OF: Record<string, Look> = { Clear: { intensity: 50, palette: 1, mix: Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix } };
  const lookOf = (name: string): Look | null => { const p = PRESETS[name]; return typeof p === 'function' ? LOOK_OF[name] ?? null : p; };
  const tileOf = (name: string, w: number, h: number) => tile(name, w, h, !!lookOf(name));
  const presetRow = document.createElement('div');
  presetRow.className = 'o-presets';
  const tiles: [string, HTMLButtonElement][] = [];
  const jobs = new Map<string, HTMLCanvasElement[]>();
  ORDER.forEach((name, i) => {
    const { b, pic } = tileOf(name, 72, 54);
    b.title = name === 'Clear' ? `Clear (${i + 1}): everything at zero, just soil, leaves and stones. Then add things back.` : `${presetTitle(name)} (${i + 1})`;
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
  for (const name of ['Glade', 'Puddle', 'Firefly']) {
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

  const page = sections([{ value: 'mix', text: 'Layers' }, { value: 'sound', text: 'Sound' }, { value: 'look', text: 'Look' }], controls);
  pageRefresh = page.refresh;
  controls.before(page.bar);
  page.panes.mix.appendChild(presetRow);
  controls.append(page.panes.mix, rule(), page.panes.sound, rule(), page.panes.look);

  // LAYERS: a slider per layer, its light, mute (the light) and solo (S)
  const LED: Record<Layer, string> = {
    kick: '#f0a35e', snare: '#9fe0c8', hats: '#e9dcb4', perc: '#8cbf4a', bass: '#e8a0a0',
    chords: '#ff8fb1', lead: '#ffb347', arp: '#e9ff9a', texture: '#b4d36a', rain: '#8fc8e8', snails: '#d8a46a',
  };
  const rows = layerRows(page.panes.mix, {
    layers: SLIDER_ORDER, names: LAYER_NAMES, led: LED,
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

  // SOUND: the groove's style and key, its tempo, the room, and the sleep timer
  const sound = page.panes.sound;
  add(sound, choice('Style', STYLE_IDS.map(id => ({ value: id, text: STYLES[id].name.replace('Downtempo', 'Down') })), () => s.style, v => {
    const st = STYLES[v];
    Object.assign(s, { style: v, bpm: st.bpm, swing: st.swing, kit: st.kit, bassSound: st.bass });
    refreshAll();
    changed();
  }));
  add(sound, choice('Key', KEYS.map((k, i) => ({ value: i, text: k.name })), () => s.key, v => { s.key = v; changed(); }));
  const bpmOf = (v: number) => Math.round(70 + v * 0.7);
  add(sound, slider({ label: 'Tempo', ends: ['70', '140'], show: v => `${bpmOf(v)} BPM`, get: () => Math.round(((s.bpm - 70) / 70) * 100), set: v => { s.bpm = bpmOf(v); changed(); } }));
  add(sound, slider({ label: 'Reverb', get: () => s.reverb, set: v => { s.reverb = v; changed(); } }));
  add(sound, slider({ label: 'Echo', get: () => s.delay, set: v => { s.delay = v; changed(); } }));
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
  sound.appendChild(actions);
  const sleepRow = add(sound, choice('Sleep', SLEEPS.map(m => ({ value: m, text: m ? String(m) : 'Off' })), () => s.sleep, v => {
    s.sleep = v;
    shell.armSleep();
    save();
    announce(v ? `Sleep timer: ${v} minutes` : 'Sleep timer off');
  }));

  // LOOK: the light, and how many bugs
  const look = page.panes.look;
  add(look, choice('Palette', [{ value: 1, text: 'Day' }, { value: 2, text: 'Dusk' }, { value: 3, text: 'Night' }, { value: LIVE, text: 'Live' }], () => s.palette, v => { s.palette = v; save(); audio.set(params()); }));
  add(look, slider({ label: 'Bugs', ends: ['few', 'lots'], get: () => s.bugs, set: v => { s.bugs = v; save(); } }));

  // ---------- keys ----------
  let taps: number[] = [];
  function onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const n = Number(e.key);
    if (n >= 1 && n <= ORDER.length) { applyPreset(ORDER[n - 1]); if (!started && !opts.embedded) void start(); return true; }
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
  // A bug under your finger answers too; a mushroom plays its own note
  // instead (the caps are a xylophone). Taps on the panel never get here
  // (it sits above the picture).
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!started) return;
    if (paused) return;
    const r = canvas.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
    const hit = scene.hit(u, v, 12 / (r.width / scene.W) + 3);
    if (hit?.kind !== POKE.mushroom) audio.touch(u, v);
    if (hit) audio.poke(hit.kind, hit.x / scene.W, hit.y / scene.H, hit.p);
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
  let soon: Frame['events'] = [];   // raindrops handed over early: their lights blink as they land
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
    soon = soon.concat(events.filter(e => e.t > now));
    for (const e of events.filter(e => e.t <= now).concat(soon.filter(e => e.t <= now))) { const L = EVENT_LAYER[e.type]; if (L && audio.ctx) layerSliders[L].pulse(Math.min(1, e.vel * 1.4)); }
    soon = soon.filter(e => e.t > now && e.t < now + 1);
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
      if (!saved) applyPreset('Glade');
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
