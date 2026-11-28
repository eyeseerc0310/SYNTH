// main.js — builds the instrument and wires the parts together.

import { DEVICE_NAME, KEYBED_BASE_NOTE, KEY_COUNT } from './config.js';
import { Store, observable } from './store.js';
import { MODES } from './modes.js';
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
import { Panel } from './ui/panel.js';
import { SettingsSheet } from './ui/settings-sheet.js';
import { ICONS } from './ui/icons.js';
import { Screen } from './screen/screen.js';

const $ = id => document.getElementById(id);
const device = $('device');

// ---------- state ----------
const store = new Store();
const ui = observable({ mode: 'play', shift: false, octave: 0, velocity: 100, hold: false, power: false });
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

// ---------- panel ----------
document.querySelectorAll('[data-name]').forEach(el => { el.textContent = DEVICE_NAME; });
document.title = `${DEVICE_NAME} · pocket synth`;
$('power').insertAdjacentHTML('beforeend', ICONS.power);
$('gear').innerHTML = ICONS.gear;

const baseNote = () => KEYBED_BASE_NOTE + ui.state.octave * 12;
const keybed = new Keybed($('keybed'), { router, baseNote, count: KEY_COUNT });
const screen = new Screen($('screen'), { store, ui, engine, arp, presets, settings, recorder });
const panel = new Panel({
  store, ui, router, engine, arp, presets, midi, screen, recorder, keybed, settings,
  els: {
    knobs: $('knobs'), modes: $('modeButtons'), utils: $('utilButtons'), device,
    midiLed: $('midiLed'), screenInput: $('screenInput'), importFile: $('importFile'),
  },
});
screen.panel = panel;
recorder.onLimit = () => panel.record();

const bendStrip = new Strip($('bendStrip'), { bipolar: true, spring: true, onChange: (v, slow) => engine.setBend(v, slow) });
const modStrip = new Strip($('modStrip'), { bipolar: false, spring: false, onChange: v => engine.setMod(v) });

const sheet = new SettingsSheet($('settings'), { settings, midi, router, engine });

// ---------- power ----------
async function powerOn() {
  await engine.start();
  ui.set('power', true);
  device.classList.remove('off');
  screen.power(true);
  engine.setMod(modStrip.value);
  await midi.init();
  if (!midi.supported) showNote('MIDI keyboards need Chrome or Edge. Computer keyboard still works.');
}

async function powerOff() {
  if (recorder.recording) panel.record();
  router.panic();
  ui.set('hold', false);
  router.setHold(false);
  await engine.suspend();
  ui.set('power', false);
  device.classList.add('off');
  screen.power(false);
}

$('power').addEventListener('click', e => {
  if (e.shiftKey || ui.state.shift) { ui.set('shift', false); sheet.open(); return; }
  ui.state.power ? powerOff() : powerOn();
});
$('gear').addEventListener('click', () => sheet.open());

// A key played while the power is off: nudge the power button.
router.addEventListener('blocked', () => {
  const b = $('power');
  b.classList.remove('nudge');
  void b.offsetWidth;
  b.classList.add('nudge');
});
router.addEventListener('noteon', e => {
  const { note, vel } = e.detail;
  screen.ripple(Math.min(1, Math.max(0, (note - baseNote()) / (KEY_COUNT - 1))), vel);
});

// ---------- MIDI performance messages ----------
midi.addEventListener('bend', e => { bendStrip.set(e.detail.value); engine.setBend(e.detail.value); });
midi.addEventListener('mod', e => { modStrip.set(e.detail.value); engine.setMod(e.detail.value); });
midi.addEventListener('sustain', e => { ui.set('hold', e.detail.on); router.setHold(e.detail.on); });

// ---------- settings ----------
const applySettings = () => {
  engine.bendRange = settings.get('bendRange');
  device.classList.toggle('no-letters', !settings.get('showLetters'));
};
settings.addEventListener('change', applySettings);
applySettings();

// ---------- computer keyboard ----------
initKeyboard({
  router, ui, baseNote,
  actions: {
    undo: () => panel.undo(),
    redo: () => panel.redo(),
    mode: i => ui.set('mode', MODES[i]),
    nextMode: step => panel.nextMode(step),
    octave: step => panel.octave(step),
    velocity: step => panel.velocity(step),
    hold: () => panel.hold(),
    escape: () => {
      if (sheet.isOpen) sheet.close();
      else if (!panel.cancelLearn()) { router.panic(); ui.set('hold', false); router.setHold(false); }
    },
  },
});

$('importFile').addEventListener('change', e => {
  const f = e.target.files[0];
  if (f) panel.importFile(f);
  e.target.value = '';
});

// ---------- fit the device to the window ----------
const W = 1120, H = 600;
function fit() {
  const pad = window.innerWidth < 700 ? 10 : 28;
  const s = Math.min((window.innerWidth - pad * 2) / W, (window.innerHeight - pad * 2 - 20) / H, 1.6);
  document.documentElement.style.setProperty('--s', s.toFixed(4));
  screen.resize(s);
  document.body.classList.toggle('portrait', window.innerHeight > window.innerWidth && window.innerWidth < 700);
}
window.addEventListener('resize', fit);
fit();

// ---------- notes under the device ----------
function showNote(text) {
  const n = $('note');
  n.textContent = text;
  n.classList.add('show');
  clearTimeout(showNote.t);
  showNote.t = setTimeout(() => n.classList.remove('show'), 9000);
}

// Fonts load after first paint; redraw keybed letters etc. once they arrive.
document.fonts?.ready.then(() => panel.render());

// For tests and tinkering in the console.
window.synth = { store, ui, engine, arp, router, presets, midi, panel, screen, recorder, settings };
