// main.js — builds the instrument and wires the parts together.
//
//   keys / pads / computer keyboard / MIDI
//        → note router (hold, stuck-note safety) → arpeggiator (if on)
//        → live port → the selected track's instrument  (+ the recorder, if REC)
//   sequencer → every track's instrument, on the audio clock
//   every track → core mix → master → limiter → speakers / scope / WAV

import { DEVICE_NAME, SERIAL, KEYBED_BASE_NOTE, KEY_COUNT } from './config.js';
import { observable, storage } from './store.js';
import { Settings } from './settings.js';
import { AudioCore } from './audio/core.js';
import { Arp } from './audio/arp.js';
import { Recorder } from './audio/recorder.js';
import { NoteRouter } from './input/notes.js';
import { initKeyboard } from './input/keyboard.js';
import { Midi } from './input/midi.js';
import { Presets } from './presets.js';
import { Session } from './seq/session.js';
import { Sequencer } from './seq/sequencer.js';
import { master } from './knobfuncs.js';
import { Keybed } from './ui/keybed.js';
import { Pads } from './ui/pads.js';
import { Strip } from './ui/strip.js';
import { KnobBank } from './ui/knobs.js';
import { ScreenUI } from './ui/screen-ui.js';
import { arpPage } from './ui/arp-page.js';
import { trackPage } from './ui/track-page.js';
import { TracksBar } from './ui/tracks-bar.js';
import { Songs, songsView } from './ui/songs-view.js';
import { ICONS } from './ui/icons.js';
import { Scope } from './screen/scope.js';

const $ = id => document.getElementById(id);
const device = $('device');

// ---------- state ----------
const ui = observable({ tab: 'sound', octave: 0, velocity: 100, hold: false, power: false, mode: 'keys' });
const settings = new Settings();
const core = new AudioCore();
core.masterVolume = storage.get('orbit29.master', 0.8);
const session = new Session(core);
const store = session.active;               // always the selected track's sound
const seq = new Sequencer(core, session);
const songs = new Songs();

master.get = () => core.masterVolume;
master.set = v => { core.setMasterVolume(v); storage.set('orbit29.master', core.masterVolume); };

// ---------- the live port: what you play goes to the selected track ----------
const inst = () => session.selected.inst;
const live = {
  get ready() { return core.ready && !!inst(); },
  get now() { return core.now; },
  get p() { return session.selected.store.p; },
  get bpm() { return session.bpm; },
  get voices() { return inst()?.voices ?? []; },
  clockFns: core.clockFns,
  noteOn(note, vel, t = core.now) {
    inst()?.noteOn(note, vel, t);
    seq.captureOn(session.sel, note, vel, t);
  },
  noteOff(note, t = core.now) {
    inst()?.noteOff(note, t);
    seq.captureOff(session.sel, note, t);
  },
  allNotesOff() { inst()?.allNotesOff(); for (const n of [...seq.open.keys()]) seq.captureOff(session.sel, n, core.now); },
  panic() { inst()?.panic(); },
};

const arp = new Arp(live);
const router = new NoteRouter(live, arp, store);
const presets = new Presets(store);
Object.defineProperty(presets, 'current', {
  get: () => session.selected.preset,
  set: v => { session.selected.preset = v; },
});
presets.onSound = preset => session.loadSound(preset);
presets.onKit = kit => session.loadKit(kit);
const recorder = new Recorder(core);
const midi = new Midi({ router, engine: live, settings });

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
document.title = `${DEVICE_NAME} · groovebox synth`;

// Key i plays this note: the keybed's range, or on a drum track the 16 sounds.
const noteFor = i => (session.selected.kind === 'drums' ? 36 + (i % 16) : KEYBED_BASE_NOTE + ui.state.octave * 12 + i);
const keybed = new Keybed($('keybed'), { router, noteFor, count: KEY_COUNT });
const pads = new Pads($('pads'), { router, session, octave: () => ui.state.octave });

// switching tracks: let go of held notes on the old one first
session.addEventListener('beforeselect', () => {
  router.releaseAll();
  inst()?.setBend?.(0);
});
session.addEventListener('select', () => {
  hold(false);
  applySettings();
  pads.label();
  keybed.refresh();
});
session.addEventListener('change', () => pads.label());

const lowestNote = () => {
  let low = null;
  for (const t of session.tracks) {
    if (t.kind !== 'synth' || !t.inst) continue;
    for (const v of t.inst.voices) {
      if (v.dead) continue;
      const n = (v.pitchNote ?? v.note) + 12 * t.store.p.osc1Oct;
      if (low == null || n < low) low = n;
    }
  }
  return low;
};
const scope = new Scope({ canvas: $('scope'), grid: $('scopeGrid'), label: $('scopeMode'), engine: core, settings, lowestNote });

let arpUI = null, trackUI = null;
let importKind = 'presets';
const screenUI = new ScreenUI($('screenUI'), {
  store, ui, presets, settings, midi, scope, recorder,
  isDrums: () => session.selected.kind === 'drums',
  extraPages: {
    before: [{ id: 'arp', label: 'Arp', build: sui => (arpUI = arpPage(sui, arp, () => core.now)).elements }],
    after: [{ id: 'track', label: 'Track', build: sui => (trackUI = trackPage(sui, { session, seq, openSounds: () => sui.openView('presets') })).elements }],
  },
  extraViews: {
    songs: sui => songsView(sui, {
      session, songs,
      actions: {
        stop: () => seq.stop(),
        exportSong: () => {
          const name = (sui.songName || 'song').replace(/[^\w\- ]/g, '').trim() || 'song';
          download(new Blob([JSON.stringify({ name, ...session.serialize() }, null, 2)], { type: 'application/json' }), `${DEVICE_NAME.toLowerCase()}-${name}.json`);
          sui.toast('Song saved to Downloads');
        },
        importSong: () => { importKind = 'song'; $('importFile').click(); },
        recordWav: () => recordWav(),
        isRecordingWav: () => recorder.recording,
      },
    }),
  },
  actions: {
    getBpm: () => session.bpm,
    setBpm: v => session.setBpm(v),
    importPresets: () => { importKind = 'presets'; $('importFile').click(); },
    exportPresets: () => download(new Blob([presets.exportJSON()], { type: 'application/json' }), `${DEVICE_NAME.toLowerCase()}-presets.json`),
  },
  extraBpm: sui => {
    const row = document.createElement('div');
    row.className = 'r bpm-extra';
    const metro = toggleButton(() => `Metronome ${session.metro ? 'on' : 'off'}`, () => { session.metro = !session.metro; session.changed(); renderPills(); });
    const count = toggleButton(() => `Count-in ${session.countIn ? 'on' : 'off'}`, () => { session.countIn = !session.countIn; session.changed(); });
    row.append(metro.el, count.el);
    sui.controls.push(metro, count);
    return [row];
  },
});
screenUI.frameHooks = [() => arpUI?.frame(), () => trackUI?.frame()];
const tracksBar = new TracksBar(screenUI.tracksEl, { session });

function toggleButton(text, fn) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pill';
  const update = () => { b.textContent = text(); b.classList.toggle('on', / on$/.test(text())); };
  b.addEventListener('click', () => { fn(); update(); });
  return { el: b, update };
}

const knobs = new KnobBank({
  el: $('knobs'), store, settings, midi,
  onShow: f => screenUI.showKnob(f),
  onMessage: (title, text, sticky) => screenUI.message(title, text, sticky),
});

const bendStrip = new Strip($('bendStrip'), { bipolar: true, spring: true, onChange: (v, slow) => inst()?.setBend?.(v, slow) });
const modStrip = new Strip($('modStrip'), { bipolar: false, spring: false, onChange: v => inst()?.setMod?.(v) });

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
pill('transportGroup', 'rec', 'REC', ICONS.rec, { hot: true, aria: 'Record into the selected track' });
pill('transportGroup', 'play', 'PLAY', ICONS.play, { hot: true, aria: 'Play / stop all tracks' });
pill('transportGroup', 'metro', 'METRO', ICONS.metro, { aria: 'Metronome' });

// KEYS | PADS
const modeSeg = document.createElement('div');
modeSeg.className = 'mode-seg';
modeSeg.setAttribute('role', 'radiogroup');
for (const [m, label] of [['keys', 'KEYS'], ['pads', 'PADS']]) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.mode = m;
  b.setAttribute('role', 'radio');
  b.innerHTML = `${ICONS[m]}<span class="pill-label">${label}</span>`;
  b.addEventListener('click', () => setMode(m));
  modeSeg.appendChild(b);
}
$('modeGroup').appendChild(modeSeg);

function setMode(m) {
  router.releaseAll();
  ui.set('mode', m);
  $('keysWrap').hidden = m !== 'keys';
  $('pads').hidden = m !== 'pads';
  pads.label();
  for (const b of modeSeg.children) { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-checked', b.dataset.mode === m); }
}

function press(id) {
  switch (id) {
    case 'power': ui.state.power ? powerOff() : powerOn(); break;
    case 'octDown': octave(-1); break;
    case 'octUp': octave(1); break;
    case 'hold': hold(); break;
    case 'arp': store.set('arpOn', store.p.arpOn ? 0 : 1); break;
    case 'rec': if (core.ready) seq.rec(); break;
    case 'play': if (core.ready) seq.toggle(); break;
    case 'metro': session.metro = !session.metro; session.changed(); break;
  }
  renderPills();
}

function octave(step) {
  ui.set('octave', Math.max(-3, Math.min(3, ui.state.octave + step)));
  keybed.refresh();
  pads.label();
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

async function recordWav() {
  if (!core.ready) return;
  if (recorder.recording) {
    const blob = recorder.stop();
    if (blob) {
      download(blob, `${DEVICE_NAME.toLowerCase()}-${stamp()}.wav`);
      screenUI.toast('WAV saved to Downloads');
    }
  } else if (await recorder.start()) {
    screenUI.toast('Recording the output to WAV…', 1200);
  } else {
    screenUI.toast('This browser can’t record WAV');
  }
  screenUI.refresh();
}
recorder.onLimit = () => recordWav();

function renderPills() {
  pills.octDown.classList.toggle('on', ui.state.octave < 0);
  pills.octUp.classList.toggle('on', ui.state.octave > 0);
  pills.hold.classList.toggle('on', ui.state.hold);
  pills.arp.classList.toggle('on', store.p.arpOn === 1);
  pills.rec.classList.toggle('on', seq.recording && !seq.countingIn);
  pills.rec.classList.toggle('wait', seq.recording && seq.countingIn);
  pills.play.classList.toggle('on', seq.playing);
  const playHtml = `<span class="pill-led"></span>${seq.playing ? ICONS.stop : ICONS.play}<span class="pill-label">${seq.playing ? 'STOP' : 'PLAY'}</span>`;
  if (pills.play.innerHTML !== playHtml) pills.play.innerHTML = playHtml;
  pills.metro.classList.toggle('on', session.metro);
  $('power').setAttribute('aria-checked', ui.state.power);
  const learn = midi.learn;
  for (const id in pills) pills[id].classList.toggle('learn', !!learn && learn.kind === 'button' && learn.id === id);
}
ui.on(renderPills);
store.on(id => { if (id === 'arpOn' || id === '*') renderPills(); });
seq.addEventListener('change', () => { renderPills(); screenUI.refreshTop(); });
session.addEventListener('change', renderPills);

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
  const first = !core.ctx;
  await core.start();
  if (first) session.build();
  ui.set('power', true);
  device.classList.remove('off');
  device.classList.add('booting');
  scope.power(true);
  scope.boot(DEVICE_NAME, () => device.classList.remove('booting'));
  applySettings();
  inst()?.setMod?.(modStrip.value);
  await midi.init();
  if (!midi.supported) showNote('MIDI keyboards need Chrome or Edge. Touch and the computer keyboard still work.');
}

async function powerOff() {
  seq.stop();
  if (recorder.recording) await recordWav();
  router.panic();
  hold(false);
  for (const t of session.tracks) t.inst?.panic();
  await core.suspend();
  ui.set('power', false);
  device.classList.add('off');
  device.classList.remove('booting');
  scope.power(false);
  renderPills();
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
midi.addEventListener('bend', e => { bendStrip.set(e.detail.value); inst()?.setBend?.(e.detail.value); });
midi.addEventListener('mod', e => { modStrip.set(e.detail.value); inst()?.setMod?.(e.detail.value); });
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
function applySettings() {
  for (const t of session.tracks) if (t.inst) t.inst.bendRange = settings.get('bendRange');
  device.classList.toggle('no-letters', !settings.get('showLetters'));
}
settings.addEventListener('change', applySettings);
applySettings();

// ---------- computer keyboard ----------
initKeyboard({
  router, ui, noteFor,
  actions: {
    undo: () => screenUI.toast(store.undo() ? 'Undone' : 'Nothing to undo', 800),
    redo: () => screenUI.toast(store.redo() ? 'Redone' : 'Nothing to redo', 800),
    tab: i => { if (i >= 0 && i < screenUI.tabs.length) screenUI.tab(i); },
    nextTab: step => screenUI.tab((screenUI.tabIndex + step + screenUI.tabs.length) % screenUI.tabs.length),
    octave,
    velocity: step => ui.set('velocity', Math.max(1, Math.min(127, ui.state.velocity + step))),
    hold: () => hold(),
    playStop: () => press('play'),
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
    const text = await f.text();
    if (importKind === 'song') {
      const data = JSON.parse(text);
      seq.stop();
      session.restore(data);
      screenUI.songName = data.name || f.name.replace(/\.json$/i, '');
      screenUI.toast('Song imported');
    } else {
      const n = presets.importJSON(text);
      screenUI.toast(n ? `Imported ${n} preset${n === 1 ? '' : 's'}` : 'No presets in that file');
    }
  } catch {
    screenUI.toast(importKind === 'song' ? 'That isn’t a song file' : 'That isn’t a preset file');
  }
});

// ---------- every frame ----------
let lastPos = '';
function frame(now) {
  requestAnimationFrame(frame);
  if (settings.get('perfMode') && (frame.n = (frame.n || 0) + 1) % 2) return; // 30 fps
  scope.frame(now);
  screenUI.frame(now);
  const t = core.now;
  if (core.ctx && inst()) {
    const sounding = inst().soundingNotes(t);
    if (ui.state.mode === 'keys') keybed.refresh(sounding);
    else pads.frame(sounding);
  }
  tracksBar.frame(t);
  const pos = seq.position();
  if (pos !== lastPos) {
    lastPos = pos;
    screenUI.posEl.textContent = pos;
    screenUI.posEl.classList.toggle('count', pos.startsWith('-'));
    renderPills(); // the REC light changes when the count-in ends
  }
  if (midiLedAt && performance.now() - midiLedAt > 70) { $('midiLed').classList.remove('on'); midiLedAt = 0; }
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

setMode('keys');
renderPills();

// For tests and tinkering in the console.
window.synth = {
  store, ui, core, session, seq, arp, router, presets, midi, screenUI, scope, knobs, recorder, settings, press, pads, setMode,
  get engine() { return inst(); },
};
