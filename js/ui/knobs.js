// knobs.js — the five panel knobs. Each always does one job (FILTER, RESO,
// SPACE, DRIVE, VOLUME by default; see knobfuncs.js). Turning one shows a
// one-second overlay on the screen. Long-press (or right-click) opens a small
// menu: MIDI Learn, or Assign a different job. Assignments are saved.

import { Knob } from './knob.js';
import { KNOB_FUNCS, DEFAULT_KNOBS } from '../knobfuncs.js';
import { h } from './controls.js';

const PX_FULL = 220; // drag distance for a full turn

export class KnobBank {
  constructor({ el, store, settings, midi, onShow, onMessage }) {
    this.store = store;
    this.settings = settings;
    this.midi = midi;
    this.onShow = onShow;       // (func, knobIndex) → screen overlay
    this.onMessage = onMessage; // (title, text) → small screen notice
    this.virtual = [null, null, null, null, null];
    this.knobs = [];
    // honeycomb: two on top, three below
    const top = h('div', 'knob-row upper');
    const bottom = h('div', 'knob-row lower');
    el.prepend(top, bottom);
    for (let i = 0; i < 5; i++) {
      this.knobs.push(new Knob(i < 2 ? top : bottom, {
        index: i,
        accent: i === 4, // the volume knob wears the orange cap
        onTurn: (dy, fine) => this.turn(i, dy, fine),
        onReset: () => this.reset(i),
        onMenu: () => this.menu(i),
        onGrab: () => { this.virtual[i] = null; },
      }));
    }
    this.menuEl = h('div', 'knob-menu');
    this.menuEl.hidden = true;
    document.body.appendChild(this.menuEl);
    document.addEventListener('pointerdown', e => {
      if (!this.menuEl.hidden && !this.menuEl.contains(e.target)) this.closeMenu();
    });
    store.on(() => this.render());
    settings.addEventListener('change', e => { if (e.detail.key === 'knobs') this.render(); });
    midi.addEventListener('learned', () => this.render());
    midi.addEventListener('mapped', e => {
      const { target, value } = e.detail;
      if (target.kind === 'knob') this.setFromMidi(target.id, value);
    });
    this.render();
  }

  func(i) { return KNOB_FUNCS[this.settings.get('knobs')[i]] ?? KNOB_FUNCS[DEFAULT_KNOBS[i]]; }

  turn(i, dy, fine) {
    const f = this.func(i);
    if (this.virtual[i] == null) this.virtual[i] = f.get(this.store.p);
    this.virtual[i] = Math.min(1, Math.max(0, this.virtual[i] + (dy / PX_FULL) * (fine ? 0.2 : 1)));
    f.set(this.store, this.virtual[i]);
    this.onShow?.(f);
  }

  reset(i) {
    const f = this.func(i);
    this.virtual[i] = null;
    f.reset(this.store);
    this.onShow?.(f);
  }

  setFromMidi(i, value) {
    const f = this.func(i);
    this.virtual[i] = null;
    f.set(this.store, value / 127);
    this.onShow?.(f);
  }

  render() {
    const p = this.store.p;
    const learn = this.midi.learn;
    this.knobs.forEach((k, i) => {
      const f = this.func(i);
      k.render(f.get(p), f.label, { learn: !!learn && learn.kind === 'knob' && learn.id === i });
    });
  }

  // ---------- long-press menu ----------

  menu(i) {
    const k = this.knobs[i].el.getBoundingClientRect();
    const m = this.menuEl;
    const show = items => {
      m.replaceChildren(...items);
      m.hidden = false;
      // place it next to the knob, kept on screen
      const r = m.getBoundingClientRect();
      const left = Math.min(window.innerWidth - r.width - 8, Math.max(8, k.left + k.width / 2 - r.width / 2));
      const below = k.bottom + 6 + r.height < window.innerHeight;
      m.style.left = `${left}px`;
      m.style.top = `${below ? k.bottom + 6 : Math.max(8, k.top - r.height - 6)}px`;
    };
    const item = (label, fn, cls = '') => {
      const b = h('button', 'km-item ' + cls, label);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    };
    const main = () => show([
      h('div', 'km-title', `KNOB ${i + 1} · ${this.func(i).label}`),
      item('MIDI Learn', () => { this.closeMenu(); this.learn(i); }),
      item('Assign…', assign),
    ]);
    const assign = () => {
      const current = this.settings.get('knobs')[i];
      show([
        h('div', 'km-title', `KNOB ${i + 1} DOES`),
        h('div', 'km-list', ''),
        item('‹ Back', main, 'back'),
      ]);
      const list = m.querySelector('.km-list');
      for (const [key, f] of Object.entries(KNOB_FUNCS)) {
        list.appendChild(item(`<span>${f.name}</span><small>${f.label}</small>`, () => {
          const knobs = [...this.settings.get('knobs')];
          knobs[i] = key;
          this.settings.set('knobs', knobs);
          this.virtual[i] = null;
          this.closeMenu();
          this.onShow?.(this.func(i));
        }, key === current ? 'on' : ''));
      }
      show([...m.children]);
    };
    main();
  }

  closeMenu() { this.menuEl.hidden = true; }

  learn(i) {
    const m = this.midi;
    if (!m.supported) { this.onMessage?.('No MIDI here', 'MIDI Learn needs Chrome or Edge.'); return; }
    m.init();
    m.startLearn({ kind: 'knob', id: i });
    this.onMessage?.(`MIDI Learn · knob ${i + 1}`, 'Move a knob or slider on your MIDI device.', true);
    this.render();
  }
}
