// main.ts — builds the app and wires the parts together.
//
//   keybed / GROOVE keys / computer keyboard / MIDI
//        → note router (sustain, no stuck notes) → arpeggiator (if on) → synth
//   synth → core (master, limiter) → speakers + scope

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
import { scopePage } from './ui/pages/scope';
import { settingsPage } from './ui/pages/settings';
import { PresetsPanel } from './ui/presets-panel';
import { tempoDialog } from './ui/tempo';
import type { Control } from './ui/controls';
import { AudioCore } from './audio/core';
import { SoundStore } from './audio/store';
import { Synth } from './audio/synth';
import { Arp } from './audio/arp';
import { PRESETS, previewFor, type Preset } from './audio/presets';
import type { Params } from './audio/params';
import { NoteRouter } from './input/router';
import { initKeyboard } from './input/keyboard';
import { Midi } from './input/midi';

const $ = (id: string) => document.getElementById(id)!;
const appEl = $('app');

// ---------- settings that persist ----------
app.state.showLetters = local.get('orbit.letters', true);
let perf = local.get('orbit.perf', false);
let bpm = local.get('orbit.bpm', 110);

// ---------- sound ----------
const core = new AudioCore();
const store = new SoundStore();
let synth: Synth | null = null;
let current: Preset = PRESETS.find(p => p.name === 'Init')!;
// the sound you were editing last time
const saved = local.get<{ name: string; category: Preset['category']; params: Partial<Params> } | null>('orbit.sound', null);
if (saved?.params) { store.load(saved.params, false); current = { name: saved.name, category: saved.category, params: saved.params }; }
else store.load(current.params, false);
store.on(() => {
  clearTimeout(saveT);
  saveT = window.setTimeout(() => local.set('orbit.sound', { name: current.name, category: current.category, params: store.snapshot() }), 500);
});
let saveT = 0;

const arp = new Arp({
  get now() { return core.now; },
  params: () => store.p,
  bpm: () => bpm,
  noteOn: (n, v, t) => synth?.noteOn(n, v, t),
  noteOff: (n, t) => synth?.noteOff(n, t),
}, core.clockFns);

const router = new NoteRouter({
  get ready() { return core.ready && !!synth; },
  arpOn: () => store.p.arpOn === 1,
  noteOn: (n, v) => synth?.noteOn(n, v),
  noteOff: n => synth?.noteOff(n),
}, arp);
store.on(id => { if (id === 'arpOn') router.arpToggled(); });

async function powerOn(): Promise<void> {
  if (core.ready && synth) { app.set('power', true); return; }
  await core.start();
  if (!synth) synth = new Synth(core, store, core.mix, () => bpm);
  app.set('power', true);
  midi.init().then(() => { if (!midi.supported) note('MIDI keyboards need Chrome or Edge.'); });
}

async function powerOff(): Promise<void> {
  router.releaseAll();
  synth?.panic();
  await core.suspend();
  app.set('power', false);
}

// The first key you press also starts the sound (a key press counts as the
// tap browsers need before they allow audio). If you let go before the audio
// is ready, the note is simply skipped — never left hanging.
const pending = new Set<string>();
const sink: NoteSink & { releaseSource(p: string): void } = {
  on(n, v, src) {
    if (core.ready && synth) { router.on(n, v, src); return; }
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
midi.onBend = v => synth?.setBend(v);
midi.onSustain = on => router.setSustain(on);
router.onBlocked = () => nudgePower();

// ---------- screen ----------
const base = () => 48 + app.state.octave * 12; // C3, shifted by octave
const lowest = () => synth?.lowest() ?? null;

const panel: PresetsPanel = new PresetsPanel(
  () => current.name,
  p => loadPreset(p),
  () => savePreset(),
  () => screen.closeOverlay(),
);
const screen = new Screen($('screen'), {
  track: i => { if (i !== 0) screen.toast('More tracks arrive in build step 4'); },
  sound: () => { panel.render(); screen.openOverlay(panel.el); },
  bpm: () => tempoDialog(screen, () => bpm, v => { bpm = v; local.set('orbit.bpm', v); synth?.tempoChanged(); renderTop(); }),
  mini: () => app.set('tab', 'scope'),
});

const controls: Control[] = [];
const sound = soundPage(store);
controls.push(...sound.controls);
screen.addPage('sound', sound.el);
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
store.on(refreshControls);
refreshControls();

function renderTop(): void {
  screen.setSound(current.name, 'SYNTH');
  screen.setBpm(bpm);
  screen.setPos('1:1', false);
  screen.trackButtons.forEach((b, i) => b.classList.toggle('on', i === 0));
}
renderTop();

function loadPreset(p: Preset): void {
  current = p;
  store.load(p.params);
  renderTop();
  panel.render();
  preview(p);
}

/** Play a short phrase so you hear a sound as soon as you pick it. */
async function preview(p: Preset): Promise<void> {
  await powerOn();
  router.releaseAll();
  const s = synth!;
  const { notes, dur, stagger } = previewFor(p.category);
  const t = core.now + 0.03;
  const arpOn = store.p.arpOn === 1;
  if (arpOn) {
    notes.forEach(n => arp.noteOn(n, 0.8));
    setTimeout(() => notes.forEach(n => arp.noteOff(n)), dur * 1000);
    return;
  }
  notes.forEach((n, i) => { s.noteOn(n, 0.8, t + i * stagger); s.noteOff(n, t + i * stagger + dur); });
}

async function savePreset(): Promise<void> {
  const r = await screen.dialog({
    title: 'Save sound as', input: current.category === 'User' ? current.name : `My ${current.name}`.slice(0, 24),
    buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'save', label: 'Save', primary: true }],
  });
  const name = r?.key === 'save' ? r.value?.trim() : '';
  if (!name) return;
  current = { name, category: 'User', params: store.snapshot() };
  panel.saveUser(current);
  renderTop();
  screen.toast(`Saved “${name}”`);
}

// ---------- strip + bottom ----------
const keybed = new Keybed(sink, base);
const groove = new Groove(sink, base);
$('bottom').append(keybed.el, groove.el);

const strip = new Strip($('strip'), {
  power: () => (app.state.power ? powerOff() : powerOn()),
  play: () => screen.toast('The sequencer arrives in build step 4'),
  rec: () => screen.toast('Recording arrives in build step 4'),
  octave: step => {
    app.set('octave', Math.max(-3, Math.min(3, app.state.octave + step)));
    strip.flash(step < 0 ? strip.octDown : strip.octUp);
  },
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
  if (k === 'octave') { keybed.label(); groove.label(); }
  render();
});
render();

// ---------- computer keyboard ----------
initKeyboard(router, base, {
  octave: step => {
    app.set('octave', Math.max(-3, Math.min(3, app.state.octave + step)));
    strip.flash(step < 0 ? strip.octDown : strip.octUp);
  },
  playStop: () => screen.toast('The sequencer arrives in build step 4'),
  record: () => screen.toast('Recording arrives in build step 4'),
  undo: () => screen.toast(store.undo() ? 'Undone' : 'Nothing to undo', 900),
  redo: () => screen.toast(store.redo() ? 'Redone' : 'Nothing to redo', 900),
  escape: () => {
    if (screen.dialogOpen) { screen.closeDialog(null); return; }
    if (screen.closeOverlay()) return;
    router.releaseAll();
    synth?.panic();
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
  const sounding = synth ? synth.sounding() : held;
  if (app.state.mode === 'keys') keybed.refresh(held, sounding);
  else groove.refresh(held, sounding);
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

Object.assign(window, { orbit: { app, core, store, router, arp, midi, screen, keybed, groove, strip, panel, get synth() { return synth; }, loadPreset, powerOn } });
