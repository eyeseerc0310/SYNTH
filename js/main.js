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
import { ScreenUI } from './ui/screen-ui.js';
import { arpPage } from './ui/arp-page.js';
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

store.on(id => {
  if (id === 'arpOn') {
    router.arpToggled();
    // HOLD means "latch" while the arp is on, "sustain" when it is off
    if (store.p.arpOn) { router.setHold(false); store.set('arpLatch', ui.state.hold ? 1 : 0, { history: false }); }
    else { store.set('arpLatch', 0, { history: false }); router.setHold(ui.state.hold); }
  }
  if (id === 'arpLatch') arp.latchChanged();
});

// ---------- panel ----------
document.querySelectorAll('[data-name]').forEach(el => { el.textContent = DEVICE_NAME; });
document.querySelectorAll('[data-serial]').forEach(el => { el.textContent = SERIAL; });
document.title = `${DEVICE_NAME} · synth`;

const baseNote = () => KEYBED_BASE_NOTE + ui.state.octave * 12;
const keybed = new Keybed($('keybed'), { router, baseNote, count: KEY_COUNT });

const lowestNote = () => {
  let low = null;
  for (const v of engine.voices) if (!v.dead && (low == null || (v.pitchNote ?? v.note) < low)) low = v.pitchNote ?? v.note;
  return low == null ? null : low + 12 * store.p.osc1Oct;
};
const scope = new Scope({ canvas: $('scope'), grid: $('scopeGrid'), label: $('scopeMode'), engine, settings, lowestNote });

let arpUI = null;
const screenUI = new ScreenUI($('screenUI'), {
  store, ui, presets, settings, midi, scope, recorder,
  extraPages: {
    before: [{ id: 'arp', label: 'Arp', build: sui => (arpUI = arpPage(sui, arp, () => engine.now)).elements }],
  },
  actions: {
    getBpm: () => store.p.bpm,
    setBpm: v => store.set('bpm', v),
    importPresets: () => $('importFile').click(),
    exportPresets: () => download(new Blob([presets.exportJSON()], { type: 'application/json' }), `${DEVICE_NAME.toLowerCase()}-presets.json`),
  },
});

screenUI.frameHooks = [() => arpUI?.frame()];

const knobs = new KnobBank({
  el: $('knobs'), store, settings, midi,
  onShow: f => screenUI.showKnob(f),
  onMessage: (title, text, sticky) => screenUI.message(title, text, sticky),
});

const bendStrip = new Strip($('bendStrip'), { bipolar: true, spring: true, onChange: (v, slow) => engine.setBend(v, slow) });
const modStrip = new Strip($('modStrip'), { bipolar: false, spring: false, onChange: v => engine.setMod(v) });

// ---------- pill buttons ----------
const pills = {};
function pill(group, id, label, icon, { hot = false, aria = label } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `pill${hot ? ' hot' : ''}`;
  b.dataset.id = id;
  b.setAttribute('aria-label', aria);
  b.innerHTML = `<span class="pill-led"></span>${icon}<span class="pill-label">${label}</span>`;
  b.addEventListener('click', e => press(id, e));
  b.addEventListener('contextmenu', e => { e.preventDefault(); learnButton(id); });
  $(group).appendChild(b);
  pills[id] = b;
  return b;
}
pill('perfGroup', 'octDown', 'OCT', ICONS.octDown, { aria: 'Octave down' });
pill('perfGroup', 'octUp', 'OCT', ICONS.octUp, { aria: 'Octave up' });
pill('perfGroup', 'hold', 'HOLD', ICONS.hold);
pill('perfGroup', 'arp', 'ARP', ICONS.arp, { aria: 'Arpeggiator on/off' });
pill('transportGroup', 'rec', 'REC', ICONS.rec, { hot: true, aria: 'Record to WAV' });

function press(id) {
  switch (id) {
    case 'power': ui.state.power ? powerOff() : powerOn(); break;
    case 'octDown': octave(-1); break;
    case 'octUp': octave(1); break;
    case 'hold': hold(); break;
    case 'arp': store.set('arpOn', store.p.arpOn ? 0 : 1); break;
    case 'rec': record(); break;
  }
  renderPills();
}

function octave(step) {
  ui.set('octave', Math.max(-3, Math.min(3, ui.state.octave + step)));
  keybed.refresh();
  flash(step < 0 ? 'octDown' : 'octUp');
}

// HOLD: with the arp on it latches the arp's notes (the next chord replaces
// them); otherwise it sustains whatever you play.
function hold(on = !ui.state.hold) {
  ui.set('hold', on);
  if (store.p.arpOn) {
    store.set('arpLatch', on ? 1 : 0, { history: false });
    router.setHold(false);
  } else {
    router.setHold(on);
  }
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
      download(blob, `${DEVICE_NAME.toLowerCase()}-${stamp()}.wav`);
      screenUI.toast('Recording saved to Downloads');
    }
  } else if (await recorder.start()) {
    screenUI.toast('Recording to WAV…', 900);
  } else {
    screenUI.toast('This browser can’t record');
  }
  renderPills();
}
recorder.onLimit = () => record();

function renderPills() {
  pills.octDown.classList.toggle('on', ui.state.octave < 0);
  pills.octUp.classList.toggle('on', ui.state.octave > 0);
  pills.hold.classList.toggle('on', ui.state.hold);
  pills.arp.classList.toggle('on', store.p.arpOn === 1);
  pills.rec.classList.toggle('on', recorder.recording);
  $('power').setAttribute('aria-checked', ui.state.power);
  const learn = midi.learn;
  for (const id in pills) pills[id].classList.toggle('learn', !!learn && learn.kind === 'button' && learn.id === id);
}
ui.on(renderPills);
store.on(id => { if (id === 'arpOn' || id === '*') renderPills(); });

function learnButton(id) {
  if (!midi.supported) { screenUI.toast('MIDI Learn needs Chrome or Edge'); return; }
  midi.init();
  midi.startLearn({ kind: 'button', id });
  renderPills();
  screenUI.message(`MIDI Learn · ${id.toUpperCase()}`, 'Press a key or button on your MIDI device.', true);
}

// ---------- power ----------
$('power').addEventListener('click', e => {
  if (e.shiftKey) { if (!ui.state.power) powerOn(); screenUI.openView('settings'); return; }
  press('power');
});

async function powerOn() {
  if (ui.state.power) return;
  await engine.start();
  ui.set('power', true);
  device.classList.remove('off');
  device.classList.add('booting');
  scope.power(true);
  scope.boot(DEVICE_NAME, () => device.classList.remove('booting'));
  engine.setMod(modStrip.value);
  await midi.init();
  if (!midi.supported) showNote('MIDI keyboards need Chrome or Edge. Touch and the computer keyboard still work.');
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

router.addEventListener('blocked', () => {
  const b = $('power');
  b.classList.remove('nudge');
  void b.offsetWidth;
  b.classList.add('nudge');
});

// ---------- MIDI ----------
let midiLedAt = 0;
const ccLast = {};
midi.addEventListener('bend', e => { bendStrip.set(e.detail.value); engine.setBend(e.detail.value); });
midi.addEventListener('mod', e => { modStrip.set(e.detail.value); engine.setMod(e.detail.value); });
midi.addEventListener('sustain', e => hold(e.detail.on));
midi.addEventListener('activity', () => { $('midiLed').classList.add('on'); midiLedAt = performance.now(); });
midi.addEventListener('learned', renderPills);
midi.addEventListener('learning', renderPills);
midi.addEventListener('mapped', e => {
  const { target, value } = e.detail;
  if (target.kind !== 'button' || !(pills[target.id] || target.id === 'power')) return;
  const was = ccLast[target.id] ?? 0;
  ccLast[target.id] = value;
  if (value >= 64 && was < 64) press(target.id);
});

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
    undo: () => screenUI.toast(store.undo() ? 'Undone' : 'Nothing to undo', 800),
    redo: () => screenUI.toast(store.redo() ? 'Redone' : 'Nothing to redo', 800),
    tab: i => { if (i >= 0 && i < screenUI.tabs.length) screenUI.tab(i); },
    nextTab: step => screenUI.tab((screenUI.tabIndex + step + screenUI.tabs.length) % screenUI.tabs.length),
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

// No pinch-zoom or page scroll while playing (iOS Safari ignores user-scalable).
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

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

function stamp() { return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'); }

renderPills();

// For tests and tinkering in the console.
window.synth = { store, ui, engine, arp, router, presets, midi, screenUI, scope, knobs, recorder, settings, press };
