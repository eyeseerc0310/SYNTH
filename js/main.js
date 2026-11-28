// main.js — builds the instrument and wires the parts together.

import { DEVICE_NAME, SERIAL, KEYBED_BASE_NOTE, KEY_COUNT } from './config.js';
import { Store, observable } from './store.js';
import { Settings } from './settings.js';
import { Engine } from './audio/engine.js';
import { Arp } from './audio/arp.js';
import { Recorder } from './audio/recorder.js';
import { NoteRouter } from './input/notes.js';
import { initKeyboard } from './input/keyboard.js';
import { Midi } from './input/midi.js';
import { Presets, BUILTIN } from './presets.js';
import { Keybed } from './ui/keybed.js';
import { Strip } from './ui/strip.js';
import { KnobBank } from './ui/knobs.js';
import { ScreenUI, TABS } from './ui/screen-ui.js';
import { ICONS } from './ui/icons.js';
import { Scope } from './screen/scope.js';

const $ = id => document.getElementById(id);
const device = $('device');

// ---------- state ----------
const store = new Store();
const ui = observable({ tab: 'sound', octave: 0, velocity: 100, hold: false, power: false });
const settings = new Settings();

// ---------- sound ----------
const engine = new Engine(store);
engine.bendRange = settings.get('bendRange');
const arp = new Arp(engine);
const router = new NoteRouter(engine, arp, store);
const presets = new Presets(store);
presets.current = BUILTIN[0];
const recorder = new Recorder(engine);
const midi = new Midi({ router, engine, settings });

// The arp takes over held notes (and hands them back) when it's switched.
store.on(id => {
  if (id === 'arpOn') router.arpToggled();
  if (id === 'arpLatch') arp.latchChanged();
});

// ---------- panel ----------
document.querySelectorAll('[data-name]').forEach(el => { el.textContent = DEVICE_NAME; });
document.querySelectorAll('[data-serial]').forEach(el => { el.textContent = SERIAL; });
document.title = `${DEVICE_NAME} · pocket synth`;

const baseNote = () => KEYBED_BASE_NOTE + ui.state.octave * 12;
const keybed = new Keybed($('keybed'), { router, baseNote, count: KEY_COUNT });
const scope = new Scope($('scope'), { engine, settings });

const screenUI = new ScreenUI($('screenUI'), {
  store, ui, presets, settings, midi, router, scope, recorder,
  actions: {
    importPresets: () => $('importFile').click(),
    exportPresets: () => {
      const blob = new Blob([presets.exportJSON()], { type: 'application/json' });
      download(blob, `${DEVICE_NAME.toLowerCase()}-presets.json`);
    },
  },
});

const knobs = new KnobBank({
  el: $('knobs'), store, settings, midi,
  onShow: f => screenUI.showKnob(f),
  onMessage: (title, text, sticky) => screenUI.message(title, text, sticky),
});

const bendStrip = new Strip($('bendStrip'), { bipolar: true, spring: true, onChange: (v, slow) => engine.setBend(v, slow) });
const modStrip = new Strip($('modStrip'), { bipolar: false, spring: false, onChange: v => engine.setMod(v) });

// ---------- pill buttons ----------
const PILLS = [
  ['power', 'POWER', ICONS.power],
  ['octDown', 'OCT', ICONS.octDown],
  ['octUp', 'OCT', ICONS.octUp],
  ['hold', 'HOLD', ICONS.hold],
  ['rec', 'REC', ICONS.rec],
];
const pills = {};
for (const [id, label, icon] of PILLS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `pill pill-${id}`;
  b.dataset.id = id;
  b.setAttribute('aria-label', { power: 'Power (Shift + Power: settings)', octDown: 'Octave down', octUp: 'Octave up' }[id] ?? label);
  b.innerHTML = `<span class="pill-led"></span>${icon}<span class="pill-label">${label}</span>`;
  b.addEventListener('click', e => press(id, e));
  b.addEventListener('contextmenu', e => { e.preventDefault(); learnButton(id); });
  $('pills').appendChild(b);
  pills[id] = b;
}

function press(id, e) {
  switch (id) {
    case 'power':
      if (e?.shiftKey) { if (!ui.state.power) powerOn(); screenUI.openSettings(); return; }
      ui.state.power ? powerOff() : powerOn();
      break;
    case 'octDown': octave(-1); break;
    case 'octUp': octave(1); break;
    case 'hold': hold(); break;
    case 'rec': record(); break;
  }
}

function octave(step) {
  ui.set('octave', Math.max(-3, Math.min(3, ui.state.octave + step)));
  keybed.refresh();
  flash(step < 0 ? 'octDown' : 'octUp');
}

function hold(on = !ui.state.hold) {
  ui.set('hold', on);
  router.setHold(on);
}

function flash(id) {
  const b = pills[id];
  b.classList.add('pressed');
  clearTimeout(b._t);
  b._t = setTimeout(() => b.classList.remove('pressed'), 140);
}

async function record() {
  if (!engine.ready) return;
  if (recorder.recording) {
    const blob = recorder.stop();
    if (blob) {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      download(blob, `${DEVICE_NAME.toLowerCase()}-${stamp}.wav`);
      screenUI.toast('Recording saved to Downloads');
    }
  } else if (await recorder.start()) {
    screenUI.toast('Recording…', 900);
  } else {
    screenUI.toast('This browser can’t record');
  }
  renderPills();
  screenUI.refreshHead();
}
recorder.onLimit = () => record();

function renderPills() {
  pills.power.classList.toggle('on', ui.state.power);
  pills.octDown.classList.toggle('on', ui.state.octave < 0);
  pills.octUp.classList.toggle('on', ui.state.octave > 0);
  pills.hold.classList.toggle('on', ui.state.hold);
  pills.rec.classList.toggle('on', recorder.recording);
  const learn = midi.learn;
  for (const id in pills) pills[id].classList.toggle('learn', !!learn && learn.kind === 'button' && learn.id === id);
}
ui.on(renderPills);

function learnButton(id) {
  if (!midi.supported) { screenUI.toast('MIDI Learn needs Chrome or Edge'); return; }
  midi.init();
  midi.startLearn({ kind: 'button', id });
  renderPills();
  screenUI.message(`MIDI Learn · ${id.toUpperCase()}`, 'Press a key or button on your MIDI device.', true);
}

// ---------- power ----------
async function powerOn() {
  if (ui.state.power) return;
  await engine.start();
  ui.set('power', true);
  device.classList.remove('off');
  device.classList.add('booting');
  scope.power(true);
  scope.boot(DEVICE_NAME, () => {
    device.classList.remove('booting');
    screenUI.tab(0, false);
  });
  engine.setMod(modStrip.value);
  await midi.init();
  if (!midi.supported) showNote('MIDI keyboards need Chrome or Edge. Computer keyboard still works.');
}

async function powerOff() {
  if (recorder.recording) await record();
  router.panic();
  hold(false);
  await engine.suspend();
  ui.set('power', false);
  device.classList.add('off');
  device.classList.remove('booting');
  scope.power(false);
}

// A key played while the power is off: nudge the power button.
router.addEventListener('blocked', () => {
  const b = pills.power;
  b.classList.remove('nudge');
  void b.offsetWidth;
  b.classList.add('nudge');
});

// ---------- MIDI ----------
midi.addEventListener('bend', e => { bendStrip.set(e.detail.value); engine.setBend(e.detail.value); });
midi.addEventListener('mod', e => { modStrip.set(e.detail.value); engine.setMod(e.detail.value); });
midi.addEventListener('sustain', e => hold(e.detail.on));
midi.addEventListener('activity', () => { $('midiLed').classList.add('on'); midiLedAt = performance.now(); });
midi.addEventListener('learned', renderPills);
midi.addEventListener('learning', renderPills);
midi.addEventListener('mapped', e => {
  const { target, value } = e.detail;
  if (target.kind !== 'button' || !pills[target.id]) return;
  // buttons fire when the control crosses the middle going up
  const was = ccLast[target.id] ?? 0;
  ccLast[target.id] = value;
  if (value >= 64 && was < 64) press(target.id);
});
const ccLast = {};
let midiLedAt = 0;

// ---------- settings ----------
const applySettings = key => {
  engine.bendRange = settings.get('bendRange');
  device.classList.toggle('no-letters', !settings.get('showLetters'));
  if (key === 'perfMode') scope.resize();
};
settings.addEventListener('change', e => applySettings(e.detail.key));
applySettings();

// ---------- computer keyboard ----------
initKeyboard({
  router, ui, baseNote,
  actions: {
    undo: () => screenUI.toast(store.undo() ? 'Undone' : 'Nothing to undo', 800),
    redo: () => screenUI.toast(store.redo() ? 'Redone' : 'Nothing to redo', 800),
    tab: i => { if (i >= 0 && i < TABS.length) screenUI.tab(i); },
    nextTab: step => screenUI.tab((screenUI.tabIndex + step + TABS.length) % TABS.length),
    octave,
    velocity: step => ui.set('velocity', Math.max(1, Math.min(127, ui.state.velocity + step))),
    hold: () => hold(),
    escape: () => {
      if (!knobs.menuEl.hidden) { knobs.closeMenu(); return; }
      if (midi.learn) { midi.cancelLearn(); screenUI.sheet.close(null); knobs.render(); renderPills(); return; }
      if (screenUI.escape()) return;
      router.panic();
      hold(false);
    },
  },
});

$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const n = presets.importJSON(await f.text());
    screenUI.renderPresets();
    screenUI.toast(n ? `Imported ${n} preset${n === 1 ? '' : 's'}` : 'No presets in that file');
  } catch {
    screenUI.toast('That isn’t a preset file');
  }
});

// ---------- every frame ----------
function frame(now) {
  requestAnimationFrame(frame);
  if (settings.get('perfMode') && (frame.n = (frame.n || 0) + 1) % 2) return; // 30 fps
  scope.frame(now);
  screenUI.frame(now);
  if (engine.ctx) keybed.refresh(engine.soundingNotes());
  if (midiLedAt && now - midiLedAt > 70) { $('midiLed').classList.remove('on'); midiLedAt = 0; }
}
requestAnimationFrame(frame);

// ---------- fit the device to the window ----------
const W = 900, H = 740;
function fit() {
  const pad = window.innerWidth < 1000 ? 10 : 24;
  const s = Math.min((window.innerWidth - pad * 2) / W, (window.innerHeight - pad * 2) / H, 1.5);
  document.documentElement.style.setProperty('--s', s.toFixed(4));
  scope.resize(s);
  document.body.classList.toggle('portrait', window.innerHeight > window.innerWidth && window.innerWidth < 700);
}
window.addEventListener('resize', fit);
fit();

// iOS Safari: no pinch-zoom while playing.
document.addEventListener('gesturestart', e => e.preventDefault());

// ---------- helpers ----------
function showNote(text) {
  const n = $('note');
  n.textContent = text;
  n.classList.add('show');
  clearTimeout(showNote.t);
  showNote.t = setTimeout(() => n.classList.remove('show'), 9000);
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

renderPills();

// For tests and tinkering in the console.
window.synth = { store, ui, engine, arp, router, presets, midi, screenUI, scope, knobs, recorder, settings, press };
