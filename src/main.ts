// main.ts — builds the app and wires the parts together.
//
//   keybed / GROOVE keys or pads / computer keyboard / MIDI
//        → note router (sustain, no stuck notes) → the selected track:
//            synth track:  arpeggiator (if on) → synth
//            drum track:   drum machine (each key or pad is one drum)
//   all 8 tracks → core (master, limiter) → speakers + scope

import './styles/tokens.css';
import './styles/layout.css';
import './styles/panel.css';
import './styles/screen.css';

import { app, local } from './state';
import { h } from './ui/dom';
import { Screen } from './ui/screen';
import { Strip } from './ui/strip';
import { Keybed, type NoteSink } from './ui/keybed';
import { Groove } from './ui/groove';
import { ScopeView } from './ui/scope-view';
import { soundPage } from './ui/pages/sound';
import { drumPage } from './ui/pages/drums';
import { scopePage } from './ui/pages/scope';
import { settingsPage } from './ui/pages/settings';
import { PresetsPanel } from './ui/presets-panel';
import { KitsPanel, type KitPreset } from './ui/kits-panel';
import { tempoDialog } from './ui/tempo';
import type { Control } from './ui/controls';
import { AudioCore } from './audio/core';
import { Synth } from './audio/synth';
import { DrumMachine } from './audio/drums';
import { DRUM_NOTE, PAD_SHORT } from './audio/kits';
import { previewFor, type Preset } from './audio/presets';
import { NoteRouter } from './input/router';
import { initKeyboard } from './input/keyboard';
import { Midi } from './input/midi';
import { Track, defaultTrack, type TrackData } from './tracks';

const $ = (id: string) => document.getElementById(id)!;
const appEl = $('app');

// ---------- settings that persist ----------
app.state.showLetters = local.get('orbit.letters', true);
let perf = local.get('orbit.perf', false);
let bpm = local.get('orbit.bpm', 110);

// ---------- the tracks ----------
const core = new AudioCore();
const saved = local.get<TrackData[] | null>('orbit.tracks', null);
const tracks = Array.from({ length: 8 }, (_, i) => new Track(i, saved?.[i] ?? defaultTrack(i), core, () => bpm));
app.state.track = Math.min(7, Math.max(0, Math.floor(Number(local.get('orbit.track', 0)) || 0)));
const cur = () => tracks[app.state.track];

// Save every track's sound a moment after any change (songs arrive in step 6).
let saveT = 0;
function saveNow(): void {
  clearTimeout(saveT);
  local.set('orbit.tracks', tracks.map(t => t.data()));
}
function saveSoon(): void {
  clearTimeout(saveT);
  saveT = window.setTimeout(saveNow, 500);
}
// leaving the page: don't lose a change made in the last half second
window.addEventListener('pagehide', saveNow);
for (const t of tracks) {
  t.sound.on(id => {
    saveSoon();
    if (t !== cur()) return;
    refreshControls();
    if (id === 'arpOn') router.arpToggled();
  });
  t.kit.on(what => {
    saveSoon();
    if (t !== cur()) return;
    refreshControls();
    if (what === 'kit') renderTrack();
  });
}

const router = new NoteRouter({
  get ready() { return core.ready && !!cur().instrument; },
  arpOn: () => !cur().drums && cur().sound.p.arpOn === 1,
  arp: () => cur().arp,
  noteOn: (n, v) => cur().instrument?.noteOn(n, v),
  noteOff: n => cur().instrument?.noteOff(n),
});

async function powerOn(): Promise<void> {
  await core.start();
  cur().ensure();
  app.set('power', true);
  midi.init().then(() => { if (!midi.supported) note('MIDI keyboards need Chrome or Edge.'); });
}

async function powerOff(): Promise<void> {
  router.releaseAll();
  for (const t of tracks) t.instrument?.panic();
  await core.suspend();
  app.set('power', false);
}

// The first key you press also starts the sound (a key press counts as the
// tap browsers need before they allow audio). If you let go before the audio
// is ready, the note is simply skipped — never left hanging.
const pending = new Set<string>();
const sink: NoteSink & { releaseSource(p: string): void } = {
  on(n, v, src) {
    if (core.ready && cur().instrument) { router.on(n, v, src); return; }
    const k = `${src}|${n}`;
    pending.add(k);
    powerOn().then(() => { if (pending.delete(k)) router.on(n, v, src); });
  },
  off(n, src) {
    if (pending.delete(`${src}|${n}`)) return;
    router.off(n, src);
  },
  releaseSource: prefix => router.releaseSource(prefix),
};

const midi = new Midi(router);
midi.onBend = v => { const s = cur().instrument; if (s instanceof Synth) s.setBend(v); };
midi.onSustain = on => router.setSustain(on);
router.onBlocked = () => nudgePower();

/** Which note the first key plays: C3 shifted by octave, or the first pad on drums. */
const base = () => (cur().drums ? DRUM_NOTE : 48 + app.state.octave * 12);
const lowest = () => cur().instrument?.lowest() ?? null;

function selectTrack(i: number): void {
  if (i === app.state.track) return;
  router.releaseAll();   // let go of the old track's notes first
  screen.closeOverlay();
  app.set('track', i);
  local.set('orbit.track', i);
  cur().ensure();
  renderTrack();
}

// ---------- screen ----------
const panel: PresetsPanel = new PresetsPanel(
  () => cur().soundName,
  p => loadPreset(p),
  () => savePreset(),
  () => screen.closeOverlay(),
);
const kitsPanel: KitsPanel = new KitsPanel(
  () => cur().kitName,
  k => loadKit(k),
  () => saveKit(),
  () => screen.closeOverlay(),
);
const screen = new Screen($('screen'), {
  track: i => selectTrack(i),
  sound: () => {
    const p = cur().drums ? kitsPanel : panel;
    p.render();
    screen.openOverlay(p.el);
  },
  bpm: () => tempoDialog(screen, () => bpm, v => {
    bpm = v;
    local.set('orbit.bpm', v);
    for (const t of tracks) t.instrument?.tempoChanged();
    renderTop();
  }),
  mini: () => app.set('tab', 'scope'),
  ocean: () => goOcean(),
});

/** The fish: stop all music, then the link opens the ocean page. */
function goOcean(): void {
  saveNow();
  screen.closeOverlay();
  if (app.state.power) powerOff();
}

const controls: Control[] = [];
// SOUND: the synth page or the drum page, whichever the track is
const synthUI = soundPage(() => cur().sound);
const drumUI = drumPage(() => cur().kit, sink);
controls.push(...synthUI.controls, ...drumUI.controls);
const soundEl = h('div');
soundEl.append(synthUI.el, drumUI.el);
screen.addPage('sound', soundEl);
const scope = scopePage(core, lowest, () => perf);
screen.addPage('scope', scope.el);
const soon = (title: string, text: string) => {
  const p = h('div');
  p.appendChild(h('div', 'soon', `<b>${title}</b><span>${text}</span>`));
  return p;
};
screen.addPage('edit', soon('EDIT', 'The piano roll and drum grid arrive in build step 5.'));
screen.addPage('mix', soon('MIX', 'The mixer arrives in build step 6.'));
const settings = settingsPage({
  midi,
  letters: { get: () => app.state.showLetters, set: on => { app.set('showLetters', on); local.set('orbit.letters', on); } },
  perf: { get: () => perf, set: on => { perf = on; local.set('orbit.perf', on); scope.view.resize(); mini.resize(); } },
});
controls.push(...settings.controls);
screen.addPage('settings', settings.el);
const mini = new ScopeView(screen.mini, core, lowest, { mini: true, perf: () => perf });

function refreshControls(): void { for (const c of controls) c.update(); }

function renderTop(): void {
  const t = cur();
  screen.setSound(t.name, t.drums ? 'DRUMS' : 'SYNTH');
  screen.setBpm(bpm);
  screen.setPos('1:1', false);
  screen.setTracks(tracks.map(x => x.drums), app.state.track);
}

/** Everything that depends on which track is selected (and its kit). */
function renderTrack(): void {
  const t = cur();
  synthUI.el.hidden = t.drums;
  drumUI.el.hidden = !t.drums;
  keybed.setDrums(t.drums ? PAD_SHORT : null);
  groove.setDrums(t.drums ? t.kit.kit.pads.map(p => p.name) : null);
  // octave buttons do nothing on drums (each key is a pad)
  for (const b of [strip.octDown, strip.octUp]) {
    b.classList.toggle('dim', t.drums);
    b.setAttribute('aria-disabled', String(t.drums));
  }
  renderTop();
  refreshControls();
}

function loadPreset(p: Preset): void {
  const t = cur();
  t.soundName = p.name;
  t.soundCategory = p.category;
  t.sound.load(p.params);
  renderTop();
  panel.render();
  saveSoon();
  preview(p);
}

/** Play a short phrase so you hear a sound as soon as you pick it. */
async function preview(p: Preset): Promise<void> {
  await powerOn();
  router.releaseAll();
  const t = cur();
  const s = t.instrument;
  if (!(s instanceof Synth)) return;
  const { notes, dur, stagger } = previewFor(p.category);
  const t0 = core.now + 0.03;
  if (t.sound.p.arpOn === 1) {
    notes.forEach(n => t.arp.noteOn(n, 0.8));
    setTimeout(() => notes.forEach(n => t.arp.noteOff(n)), dur * 1000);
    return;
  }
  notes.forEach((n, i) => { s.noteOn(n, 0.8, t0 + i * stagger); s.noteOff(n, t0 + i * stagger + dur); });
}

async function savePreset(): Promise<void> {
  const t = cur();
  const r = await screen.dialog({
    title: 'Save sound as', input: t.soundCategory === 'User' ? t.soundName : `My ${t.soundName}`.slice(0, 24),
    buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'save', label: 'Save', primary: true }],
  });
  const name = r?.key === 'save' ? r.value?.trim() : '';
  if (!name) return;
  t.soundName = name;
  t.soundCategory = 'User';
  panel.saveUser({ name, category: 'User', params: t.sound.snapshot() });
  renderTop();
  saveSoon();
  screen.toast(`Saved “${name}”`);
}

function loadKit(k: KitPreset): void {
  const t = cur();
  t.kitName = k.name;
  t.kit.load(k.kit, k.tweaks);
  renderTop();
  kitsPanel.render();
  saveSoon();
  previewBeat();
}

/** A one-bar beat so you hear a kit as soon as you pick it. */
async function previewBeat(): Promise<void> {
  await powerOn();
  const d = cur().instrument;
  if (!(d instanceof DrumMachine)) return;
  const step = 60 / bpm / 2; // eighth notes
  const t0 = core.now + 0.05;
  // kick 0, snare 1, closed hat 4, open hat 5
  const beat = [[0, 4], [4], [1, 4], [4], [0, 4], [0, 4], [1, 4], [5]];
  beat.forEach((pads, i) => pads.forEach(p => d.hit(p, p >= 4 ? 0.6 : 0.85, t0 + i * step)));
}

async function saveKit(): Promise<void> {
  const t = cur();
  const r = await screen.dialog({
    title: 'Save kit as', input: kitsPanel.user.some(u => u.name === t.kitName) ? t.kitName : `My ${t.kitName}`.slice(0, 24),
    buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'save', label: 'Save', primary: true }],
  });
  const name = r?.key === 'save' ? r.value?.trim() : '';
  if (!name) return;
  const k = t.kit.snapshot();
  t.kitName = name;
  kitsPanel.saveUser({ name, kit: k.kit, tweaks: k.tweaks });
  renderTop();
  saveSoon();
  screen.toast(`Saved “${name}”`);
}

// ---------- strip + bottom ----------
const keybed = new Keybed(sink, base);
const groove = new Groove(sink, base);
$('bottom').append(keybed.el, groove.el);

function shiftOctave(step: number): void {
  if (cur().drums) return;
  app.set('octave', Math.max(-3, Math.min(3, app.state.octave + step)));
  strip.flash(step < 0 ? strip.octDown : strip.octUp);
}

const strip = new Strip($('strip'), {
  power: () => (app.state.power ? powerOff() : powerOn()),
  play: () => screen.toast('The sequencer arrives in build step 4'),
  rec: () => screen.toast('Recording arrives in build step 4'),
  octave: shiftOctave,
  mode: m => { router.releaseAll(); app.set('mode', m); },
});

function nudgePower(): void {
  strip.power.classList.remove('nudge');
  void strip.power.offsetWidth;
  strip.power.classList.add('nudge');
}

function render(): void {
  const s = app.state;
  appEl.classList.toggle('off', !s.power);
  appEl.classList.toggle('no-letters', !s.showLetters);
  keybed.el.hidden = s.mode !== 'keys';
  groove.el.hidden = s.mode !== 'groove';
}
app.on(k => {
  if (k === 'octave' || k === 'track') { keybed.label(); groove.label(); }
  render();
});
render();
renderTrack();

// ---------- computer keyboard ----------
initKeyboard(router, base, {
  octave: shiftOctave,
  playStop: () => screen.toast('The sequencer arrives in build step 4'),
  record: () => screen.toast('Recording arrives in build step 4'),
  undo: () => screen.toast((cur().drums ? cur().kit : cur().sound).undo() ? 'Undone' : 'Nothing to undo', 900),
  redo: () => screen.toast((cur().drums ? cur().kit : cur().sound).redo() ? 'Redone' : 'Nothing to redo', 900),
  escape: () => {
    if (screen.dialogOpen) { screen.closeDialog(null); return; }
    if (screen.closeOverlay()) return;
    router.releaseAll();
    for (const t of tracks) t.instrument?.panic();
  },
});
// a computer key while the sound is off also starts it
window.addEventListener('keydown', e => {
  if (!app.state.power && !e.repeat && !(e.target instanceof HTMLInputElement) && /^Key[A-Z]$|^Semicolon$|^Quote$/.test(e.code)) powerOn();
}, true);

// ---------- every frame ----------
let frameN = 0;
function frame(now: number): void {
  requestAnimationFrame(frame);
  if (perf && frameN++ % 2) return; // 30 fps in performance mode
  const held = router.held();
  const t = cur();
  const sounding = t.instrument ? t.instrument.sounding() : held;
  if (app.state.mode === 'keys') keybed.refresh(held, sounding);
  else groove.refresh(held, sounding);
  if (t.drums && app.state.tab === 'sound') drumUI.lights(sounding);
  if (!core.ready) return;
  if (app.state.tab === 'scope') scope.view.draw(now);
  mini.draw(now);
}
requestAnimationFrame(frame);

// No pinch-zoom or page scroll while playing (iOS Safari ignores user-scalable=no).
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

function note(text: string): void {
  const n = $('note');
  n.textContent = text;
  n.classList.add('show');
  setTimeout(() => n.classList.remove('show'), 8000);
}

// for testing from the browser console
Object.assign(window, {
  orbit: {
    app, core, router, midi, screen, keybed, groove, strip, panel, kitsPanel, tracks, cur, selectTrack,
    get store() { return cur().sound; },
    get arp() { return cur().arp; },
    get synth() { const s = cur().instrument; return s instanceof Synth ? s : null; },
    get drums() { const d = cur().instrument; return d instanceof DrumMachine ? d : null; },
    loadPreset, loadKit, powerOn,
  },
});
