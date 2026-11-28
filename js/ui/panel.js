// panel.js — the controls in the middle: knobs, mode and utility buttons.
//
// The panel turns pixels into parameter changes: knobs only report how far
// they moved, and the panel looks up (in modes.js) what that knob controls in
// the current mode and nudges the value. It also handles the PRESET actions,
// MIDI Learn, the Shift layer, octave/velocity/hold and the recorder.

import { Knob } from './knob.js';
import { ICONS } from './icons.js';
import { knobMap, MODES, MODE_LABELS, MODE_ACCENT } from '../modes.js';
import { PARAMS, toNorm, fromNorm, isDiscrete } from '../params.js';
import { CATEGORIES } from '../presets.js';
import { KNOB_COLORS, DEVICE_NAME } from '../config.js';

const PX_FULL = 220;   // drag distance for a full sweep of a continuous knob
const PX_STEP_LIST = 26;
const PX_STEP_INT = 16;

export class Panel {
  constructor(d) {
    Object.assign(this, d); // store, ui, router, engine, arp, presets, midi, screen, recorder, keybed, settings, els
    this.virtual = [null, null, null, null, null]; // fractional knob position per slot
    this.actionAcc = [0, 0, 0, 0, 0];
    this.touched = [0, 0, 0, 0, 0];
    this.deleteArmed = 0;
    this.ccLast = {};
    this.buttons = {};
    this.buildKnobs();
    this.buildButtons();
    this.bind();
    this.render();
  }

  // ---------- building ----------

  buildKnobs() {
    this.knobs = KNOB_COLORS.map((color, i) => new Knob(this.els.knobs, {
      index: i, color,
      onTurn: (dy, fine) => this.turn(i, dy, fine),
      onReset: () => this.reset(i),
      onPress: () => this.press(i),
      onLearn: () => this.learn({ kind: 'knob', id: i }),
      onGrab: () => { this.virtual[i] = null; },
    }));
  }

  buildButtons() {
    const make = (parent, id, label, icon, cls = '') => {
      const wrap = document.createElement('div');
      wrap.className = 'btn-wrap';
      wrap.innerHTML = `<button class="btn ${cls}" data-id="${id}" aria-label="${label}"><span class="led"></span>${icon}</button><span class="btn-label">${label}</span>`;
      parent.appendChild(wrap);
      const b = wrap.querySelector('button');
      b.addEventListener('contextmenu', e => { e.preventDefault(); this.learn({ kind: 'button', id }); });
      let lp = null;
      b.addEventListener('pointerdown', e => {
        if (e.pointerType !== 'mouse') lp = setTimeout(() => { lp = 'fired'; this.learn({ kind: 'button', id }); }, 650);
      });
      const clear = () => { if (lp && lp !== 'fired') clearTimeout(lp); };
      b.addEventListener('pointerup', clear);
      b.addEventListener('pointercancel', clear);
      b.addEventListener('click', e => {
        if (lp === 'fired') { lp = null; return; }
        lp = null;
        this.button(id, e);
      });
      this.buttons[id] = b;
      return b;
    };
    for (const m of MODES) make(this.els.modes, 'mode:' + m, MODE_LABELS[m], ICONS[m], 'mode');
    make(this.els.utils, 'octDown', 'OCT −', ICONS.octDown);
    make(this.els.utils, 'octUp', 'OCT +', ICONS.octUp);
    make(this.els.utils, 'hold', 'HOLD', ICONS.hold);
    make(this.els.utils, 'arp', 'ARP', ICONS.arpToggle);
    make(this.els.utils, 'rec', 'REC', ICONS.rec, 'rec');
    const shift = make(this.els.utils, 'shift', 'SHIFT', ICONS.shift, 'shift');
    // Shift: tap to latch, or hold it while turning a knob (momentary).
    shift.addEventListener('pointerdown', () => {
      this.shiftDown = { was: this.ui.state.shift, at: performance.now() };
      this.ui.set('shift', true);
    });
    const up = () => {
      const s = this.shiftDown;
      if (!s) return;
      this.shiftDown = null;
      if (s.was || performance.now() - s.at > 350) this.ui.set('shift', false);
    };
    shift.addEventListener('pointerup', up);
    shift.addEventListener('pointercancel', up);
  }

  bind() {
    this.store.on(id => {
      if (id === 'arpOn') this.router.arpToggled();
      if (id === 'arpLatch') this.arp.latchChanged();
      this.render();
    });
    this.ui.on(k => {
      if (k === 'mode' || k === 'shift') this.virtual = [null, null, null, null, null];
      if (k === 'octave') this.keybed.refresh();
      this.render();
    });
    this.presets.addEventListener('change', () => this.render());
    this.midi.addEventListener('mapped', e => this.mapped(e.detail));
    this.midi.addEventListener('learned', e => {
      const { key, target } = e.detail;
      const [type, , num] = key.split(':');
      const what = target.kind === 'knob' ? `KNOB ${target.id + 1}` : this.buttonName(target.id);
      this.screen.flash('LEARNED', { sub: `${type.toUpperCase()} ${num} > ${what}`, color: '#B4C85C' });
      this.render();
    });
    this.midi.addEventListener('activity', () => {
      this.els.midiLed.classList.add('on');
      this.midiLedAt = performance.now();
    });
  }

  buttonName(id) {
    return id.startsWith('mode:') ? MODE_LABELS[id.slice(5)] : { octDown: 'OCT -', octUp: 'OCT +', hold: 'HOLD', arp: 'ARP', rec: 'REC', shift: 'SHIFT' }[id];
  }

  // ---------- knobs ----------

  slots() { return knobMap(this.ui.state.mode, this.store.p, this.ui.state.shift); }

  turn(i, dy, fine) {
    const slot = this.slots()[i];
    if (!slot) return;
    if (fine) dy *= 0.2;
    this.touched[i] = performance.now();
    if (slot.action) {
      this.actionAcc[i] += dy;
      const steps = Math.trunc(this.actionAcc[i] / PX_STEP_LIST);
      if (steps) {
        this.actionAcc[i] -= steps * PX_STEP_LIST;
        this.action(slot.action, steps, false);
      }
      return;
    }
    const d = PARAMS[slot.param];
    const cur = this.store.p[slot.param];
    if (this.virtual[i] == null || this.virtual[i].id !== slot.param) {
      this.virtual[i] = { id: slot.param, n: toNorm(d, cur) };
    }
    // How far one pixel moves this knob depends on its kind.
    const range = d.max - d.min;
    let perPx = 1 / PX_FULL;
    if (d.type === 'list') perPx = 1 / (range * PX_STEP_LIST);
    else if (d.type === 'int' && range <= 24) perPx = 1 / (range * PX_STEP_INT);
    const v = this.virtual[i];
    v.n = Math.min(1, Math.max(0, v.n + dy * perPx));
    let value;
    if (isDiscrete(d)) value = Math.round(d.min + v.n * range);
    else value = fromNorm(d, v.n);
    this.store.set(slot.param, value);
  }

  reset(i) {
    const slot = this.slots()[i];
    if (!slot || slot.action) return;
    this.virtual[i] = null;
    this.store.set(slot.param, PARAMS[slot.param].def);
    this.touched[i] = performance.now();
  }

  press(i) {
    const slot = this.slots()[i];
    if (slot?.action) this.action(slot.action, 0, true);
  }

  /** Set a knob from an absolute MIDI value 0..127. */
  knobFromMidi(i, value) {
    const slot = this.slots()[i];
    if (!slot) return;
    this.touched[i] = performance.now();
    if (slot.action === 'browse') {
      const l = this.presets.list();
      const idx = Math.round((value / 127) * (l.length - 1));
      if (idx !== this.presets.index) this.presets.select(idx);
      return;
    }
    if (slot.action) return;
    const d = PARAMS[slot.param];
    this.virtual[i] = null;
    this.store.set(slot.param, isDiscrete(d) ? Math.round(d.min + (value / 127) * (d.max - d.min)) : fromNorm(d, value / 127));
  }

  mapped({ target, value }) {
    if (target.kind === 'knob') { this.knobFromMidi(target.id, value); return; }
    // Buttons fire on the rising edge (value crosses 64 going up).
    const key = target.id;
    const was = this.ccLast[key] ?? 0;
    this.ccLast[key] = value;
    if (value >= 64 && was < 64) this.button(key, null);
  }

  // ---------- preset actions ----------

  action(name, steps, pressed) {
    const pr = this.presets;
    const scr = this.screen;
    switch (name) {
      case 'browse': if (steps) pr.browse(steps); break;
      case 'category': if (steps) pr.setCategory(Math.sign(steps)); break;
      case 'save':
        this.prompt('SAVE AS', pr.isUser() ? pr.current.name : nextName(pr), name => {
          if (pr.save(name)) scr.flash('SAVED', { sub: name.toUpperCase() });
        });
        break;
      case 'rename':
        if (!pr.isUser()) { scr.flash('BUILT-IN SOUND', { sub: 'SAVE IT FIRST, THEN RENAME' }); break; }
        this.prompt('RENAME', pr.current.name, name => { if (pr.rename(name)) scr.flash('RENAMED', { sub: name.toUpperCase() }); });
        break;
      case 'delete': {
        if (!pr.isUser()) { scr.flash('BUILT-IN SOUND', { sub: 'ONLY YOUR OWN CAN BE DELETED' }); break; }
        // Confirm needs a second, separate press (not the second half of a
        // double-click) within 3 seconds.
        const since = performance.now() - this.deleteArmed;
        const armed = since > 450 && since < 3000;
        if (pressed && since <= 450) break;
        if (pressed && armed) {
          const n = pr.current.name;
          pr.remove();
          this.deleteArmed = 0;
          scr.flash('DELETED', { sub: n.toUpperCase() });
        } else {
          this.deleteArmed = performance.now();
          scr.flash(`DELETE ${pr.current.name.toUpperCase()}?`, { sub: 'PRESS KNOB 5 AGAIN TO CONFIRM', color: '#FF4A3D', ms: 3000 });
        }
        break;
      }
      case 'random': if (pressed || steps) { pr.randomise(); scr.flash('RANDOM SOUND', { sub: 'UNDO WITH KNOB 2' }); } break;
      case 'undo': for (let k = 0; k < Math.max(1, Math.abs(steps)); k++) this.undo(); break;
      case 'redo': for (let k = 0; k < Math.max(1, Math.abs(steps)); k++) this.redo(); break;
      case 'import': this.els.importFile.click(); break;
      case 'export': this.exportPresets(); break;
    }
    this.render();
  }

  undo() { this.screen.flash(this.store.undo() ? 'UNDO' : 'NOTHING TO UNDO', { ms: 700 }); }
  redo() { this.screen.flash(this.store.redo() ? 'REDO' : 'NOTHING TO REDO', { ms: 700 }); }

  prompt(title, value, done) {
    const f = this.els.screenInput;
    const input = f.querySelector('input');
    f.querySelector('label').textContent = title;
    input.value = value;
    f.hidden = false;
    input.focus();
    input.select();
    const close = () => { f.hidden = true; f.onsubmit = null; input.onkeydown = null; input.onblur = null; };
    f.onsubmit = e => { e.preventDefault(); const v = input.value; close(); done(v); };
    input.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    input.onblur = () => setTimeout(close, 150);
  }

  exportPresets() {
    const blob = new Blob([this.presets.exportJSON()], { type: 'application/json' });
    download(blob, `${DEVICE_NAME.toLowerCase()}-presets.json`);
    this.screen.flash('EXPORTED', { sub: 'PRESETS SAVED TO DOWNLOADS' });
  }

  async importFile(file) {
    try {
      const n = this.presets.importJSON(await file.text());
      this.screen.flash(n ? 'IMPORTED' : 'NOTHING FOUND', { sub: n ? `${n} PRESET${n === 1 ? '' : 'S'}` : 'NOT A PRESET FILE' });
    } catch {
      this.screen.flash('CAN\'T READ FILE', { sub: 'EXPECTED A PRESET .JSON', color: '#FF4A3D' });
    }
  }

  // ---------- buttons ----------

  button(id, e) {
    const ui = this.ui;
    if (id.startsWith('mode:')) { ui.set('mode', id.slice(5)); return; }
    switch (id) {
      case 'octDown': this.octave(-1); break;
      case 'octUp': this.octave(1); break;
      case 'hold': this.hold(); break;
      case 'arp': this.store.set('arpOn', this.store.p.arpOn ? 0 : 1); this.screen.flash(this.store.p.arpOn ? 'ARP ON' : 'ARP OFF', { ms: 700 }); break;
      case 'rec': this.record(); break;
      case 'shift': if (!e) ui.set('shift', !ui.state.shift); break; // MIDI-mapped shift toggles
    }
  }

  octave(step) {
    const o = Math.max(-3, Math.min(3, this.ui.state.octave + step));
    this.ui.set('octave', o);
    this.flashButton(step < 0 ? 'octDown' : 'octUp');
  }

  velocity(step) {
    this.ui.set('velocity', Math.max(1, Math.min(127, this.ui.state.velocity + step)));
  }

  hold() {
    const on = !this.ui.state.hold;
    this.ui.set('hold', on);
    this.router.setHold(on);
  }

  async record() {
    const r = this.recorder;
    if (!this.engine.ready) return;
    if (r.recording) {
      const blob = r.stop();
      if (blob) {
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        download(blob, `${DEVICE_NAME.toLowerCase()}-${stamp}.wav`);
        this.screen.flash('SAVED WAV', { sub: 'CHECK YOUR DOWNLOADS' });
      }
    } else if (await r.start()) {
      this.screen.flash('RECORDING', { color: '#FF4A3D', ms: 900 });
    } else {
      this.screen.flash('CAN\'T RECORD', { sub: 'THIS BROWSER HAS NO AUDIOWORKLET', color: '#FF4A3D' });
    }
    this.render();
  }

  nextMode(step) {
    const i = MODES.indexOf(this.ui.state.mode);
    this.ui.set('mode', MODES[(i + step + MODES.length) % MODES.length]);
  }

  flashButton(id) {
    const b = this.buttons[id];
    if (!b) return;
    b.classList.add('pressed');
    clearTimeout(b._t);
    b._t = setTimeout(() => b.classList.remove('pressed'), 140);
  }

  // ---------- MIDI learn ----------

  learn(target) {
    const m = this.midi;
    if (!m.supported) {
      this.screen.flash('NO WEB MIDI HERE', { sub: 'MIDI LEARN NEEDS CHROME OR EDGE', color: '#FF4A3D', ms: 2200 });
      return;
    }
    if (m.learn && m.learn.kind === target.kind && m.learn.id === target.id) {
      m.cancelLearn();
      this.screen.clearFlash();
      this.render();
      return;
    }
    m.init();
    m.startLearn(target);
    const what = target.kind === 'knob' ? `KNOB ${target.id + 1}` : this.buttonName(target.id);
    this.screen.flash(`MIDI LEARN: ${what}`, { sub: 'MOVE A CONTROL ON YOUR MIDI DEVICE', color: '#5CC4C6', sticky: true });
    this.render();
  }

  cancelLearn() {
    if (!this.midi.learn) return false;
    this.midi.cancelLearn();
    this.screen.clearFlash();
    this.render();
    return true;
  }

  // ---------- drawing ----------

  accentName() { return MODE_ACCENT[this.ui.state.mode]; }

  render() {
    const ui = this.ui.state;
    const p = this.store.p;
    const slots = this.slots();
    const learn = this.midi.learn;
    this.els.device.dataset.mode = ui.mode;
    this.els.device.style.setProperty('--accent', `var(--${this.accentName()})`);
    slots.forEach((slot, i) => {
      const lk = !!learn && learn.kind === 'knob' && learn.id === i;
      if (!slot) return this.knobs[i].render({ norm: null, learn: lk });
      if (slot.action) {
        let norm = null;
        if (slot.action === 'browse') { const n = this.presets.list().length; norm = n > 1 ? this.presets.index / (n - 1) : 0; }
        if (slot.action === 'category') norm = this.presets.category / (CATEGORIES.length - 1);
        return this.knobs[i].render({ norm, single: true, action: true, learn: lk });
      }
      const d = PARAMS[slot.param];
      this.knobs[i].render({
        norm: toNorm(d, p[slot.param]), bipolar: !!d.bipolar,
        single: d.type === 'list' || (d.type === 'int' && d.min < 0), learn: lk,
      });
    });
    for (const m of MODES) this.buttons['mode:' + m].classList.toggle('active', ui.mode === m);
    this.buttons.hold.classList.toggle('active', ui.hold);
    this.buttons.arp.classList.toggle('active', p.arpOn === 1);
    this.buttons.rec.classList.toggle('active', !!this.recorder.recording);
    this.buttons.shift.classList.toggle('active', ui.shift);
    this.buttons.octDown.classList.toggle('lit', ui.octave < 0);
    this.buttons.octUp.classList.toggle('lit', ui.octave > 0);
    for (const id in this.buttons) {
      this.buttons[id].classList.toggle('learn', !!learn && learn.kind === 'button' && learn.id === id);
    }
  }

  /** Labels and values for the screen's bottom strip. */
  screenSlots() {
    const p = this.store.p;
    const now = performance.now();
    return this.slots().map((slot, i) => {
      const color = KNOB_COLORS[i];
      if (!slot) return { color };
      const active = now - this.touched[i] < 900;
      if (slot.action) return { label: slot.label, value: this.actionValue(slot.action), color, active };
      const d = PARAMS[slot.param];
      return { label: d.label, value: d.fmt(p[slot.param]), color, active };
    });
  }

  actionValue(a) {
    const pr = this.presets;
    switch (a) {
      case 'browse': return `${pr.list().length ? pr.index + 1 : 0}/${pr.list().length}`;
      case 'category': return CATEGORIES[pr.category];
      case 'rename': return pr.isUser() ? 'PRESS' : '-';
      case 'delete': return !pr.isUser() ? '-' : performance.now() - this.deleteArmed < 3000 ? 'SURE?' : 'PRESS';
      case 'undo': return String(this.store.undoStack.length);
      case 'redo': return String(this.store.redoStack.length);
      case 'import': case 'export': return 'FILE';
      default: return 'PRESS';
    }
  }

  /** Called every animation frame by the screen. */
  frame() {
    if (this.engine.ctx) this.keybed.refresh(this.engine.soundingNotes());
    if (this.midiLedAt && performance.now() - this.midiLedAt > 70) {
      this.els.midiLed.classList.remove('on');
      this.midiLedAt = 0;
    }
  }
}

function nextName(pr) {
  let n = pr.user.length + 1;
  while (pr.user.some(u => u.name === `My Sound ${n}`)) n++;
  return `My Sound ${n}`;
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
