// screen-ui.js — the touchscreen: five pages, tabs, settings, overlays.
//
// Rules every page follows: one idea per page, at most four controls,
// big touch targets, plain words. Black screen, off-white text, orange only
// for what's selected. Swipe left/right (or tap a tab) to change page; the
// gear opens Settings. Behind the controls, the XY scope keeps drawing.

import { h, slider, toggle, choice, dragScroll } from './controls.js';
import { EnvGraph } from './envgraph.js';
import { Sheet } from './sheet.js';
import { ICONS } from './icons.js';
import { PARAMS, toNorm, fromNorm } from '../params.js';
import { KNOB_FUNCS, DEFAULT_KNOBS, delayAmount, setDelayAmount } from '../knobfuncs.js';

export const TABS = [
  { id: 'sound', label: 'Sound' },
  { id: 'shape', label: 'Shape' },
  { id: 'move', label: 'Move' },
  { id: 'fx', label: 'FX' },
  { id: 'presets', label: 'Presets' },
];

const pct = n => `${Math.round(n * 100)}%`;

export class ScreenUI {
  constructor(root, deps) {
    Object.assign(this, deps); // store, ui, presets, settings, midi, router, scope, actions
    this.root = root;
    this.controls = [];
    this.moveView = 0; // 0 = Wobble, 1 = Arp
    // what an effect returns to when switched back on
    this.memory = { sub: 0.5, noise: 0.25, chorus: 0.5, delay: 0.4, reverb: 0.35 };
    this.tabIndex = 0;
    this.build();
    this.bind();
    this.refresh();
    this.tab(0, false);
  }

  get p() { return this.store.p; }

  // ---------- control helpers ----------

  add(ctl) { this.controls.push(ctl); return ctl.el; }

  paramSlider(label, id, format, opts = {}) {
    const d = () => PARAMS[typeof id === 'function' ? id() : id];
    return this.add(slider({
      label,
      get: () => toNorm(d(), this.p[d().id]),
      set: n => this.store.set(d().id, fromNorm(d(), n)),
      format: () => (format ? format(this.p[d().id]) : d().fmt(this.p[d().id]).toLowerCase()),
      reset: () => this.store.set(d().id, d().def),
      ...opts,
    }));
  }

  /** On/off that remembers the amount it had. */
  amountToggle(label, key, get, set) {
    return this.add(toggle({
      label,
      get: () => get() > 0.001,
      set: on => {
        if (on) set(this.memory[key]);
        else { this.memory[key] = get(); set(0); }
      },
    }));
  }

  // ---------- building ----------

  build() {
    const r = this.root;
    this.head = h('div', 'scr-head', '<span class="sh-preset"></span><span class="sh-flags"></span>');
    this.gear = h('button', 'gear', ICONS.gear);
    this.gear.type = 'button';
    this.gear.setAttribute('aria-label', 'Settings');
    this.pages = h('div', 'pages');
    this.track = h('div', 'track');
    this.pages.appendChild(this.track);
    this.tabsEl = h('nav', 'tabs');
    this.tabButtons = TABS.map((t, i) => {
      const b = h('button', 'tab', `${ICONS[t.id]}<span>${t.label}</span>`);
      b.type = 'button';
      b.addEventListener('click', () => this.tab(i));
      this.tabsEl.appendChild(b);
      return b;
    });
    this.kov = h('div', 'kov', '<div class="kov-name"></div><div class="kov-num"></div><div class="kov-bar"><i></i></div>');
    this.toastEl = h('div', 'toast');
    this.settingsEl = h('div', 'settings-view');
    r.append(this.head, this.pages, this.tabsEl, this.settingsEl, this.kov, this.toastEl, this.gear);
    this.sheet = new Sheet(r);

    this.track.append(this.soundPage(), this.shapePage(), this.movePage(), this.fxPage(), this.presetsPage());
    this.buildSettings();
  }

  soundPage() {
    const page = h('section', 'page page-sound');
    page.appendChild(h('div', 'scope-space'));
    const waves = ['sine', 'triangle', 'saw', 'square'].map((w, i) => ({ label: ['Sine', 'Triangle', 'Saw', 'Square'][i], icon: ICONS[w] }));
    const osc = (n, extra) => {
      const row = h('div', 'row osc');
      row.appendChild(h('span', 'row-label', `Wave ${n}`));
      row.appendChild(this.add(choice({
        options: waves, cls: 'icons',
        get: () => this.p[`osc${n}Shape`],
        set: i => this.store.set(`osc${n}Shape`, i),
      })));
      row.appendChild(extra);
      return row;
    };
    page.appendChild(osc(1, this.amountToggle('Sub', 'sub', () => this.p.sub, v => this.store.set('sub', v))));
    page.appendChild(osc(2, this.amountToggle('Noise', 'noise', () => this.p.noise, v => this.store.set('noise', v))));
    const two = h('div', 'row two');
    two.appendChild(this.paramSlider('Mix 1 ↔ 2', 'oscMix', v => `${Math.round((1 - v) * 100)} / ${Math.round(v * 100)}`));
    two.appendChild(this.paramSlider('Thickness', 'detune', () => pct(toNorm(PARAMS.detune, this.p.detune))));
    page.appendChild(two);
    return page;
  }

  shapePage() {
    const page = h('section', 'page page-shape');
    const top = h('div', 'row');
    top.appendChild(this.add(choice({
      options: [{ label: 'Volume' }, { label: 'Filter' }], cls: 'switch',
      get: () => this.p.envSel,
      set: i => this.store.set('envSel', i),
    })));
    page.appendChild(top);
    this.env = new EnvGraph({ store: this.store });
    page.appendChild(this.add(this.env));
    // under the graph: how hard you play matters (Volume) / how far it sweeps (Filter)
    const bottom = h('div', 'row');
    this.touchSlider = this.paramSlider('Touch sensitivity', 'velAmp', v => pct(v));
    this.amountSlider = this.paramSlider('Amount', 'filterEnv', v => `${v > 0.005 ? '+' : ''}${Math.round(v * 100)}`, { bipolar: true });
    bottom.append(this.touchSlider, this.amountSlider);
    page.appendChild(bottom);
    return page;
  }

  movePage() {
    const page = h('section', 'page page-move');
    const top = h('div', 'row');
    top.appendChild(this.add(choice({
      options: [{ label: 'Wobble' }, { label: 'Arp' }], cls: 'switch',
      get: () => this.moveView,
      set: i => { this.moveView = i; this.refresh(); },
    })));
    page.appendChild(top);

    this.wobbleEl = h('div', 'sub');
    const t = h('div', 'row');
    t.appendChild(h('span', 'row-label', 'Wobbles'));
    t.appendChild(this.add(choice({
      options: [{ label: 'Pitch' }, { label: 'Filter' }, { label: 'Volume' }],
      get: () => this.p.lfo1Target,
      set: i => this.store.set('lfo1Target', i),
    })));
    const s = h('div', 'row two');
    s.appendChild(this.paramSlider('Speed', () => (this.p.lfo1Sync ? 'lfo1Div' : 'lfo1Rate'), v => (this.p.lfo1Sync ? PARAMS.lfo1Div.fmt(v) : `${v < 1 ? v.toFixed(2) : v.toFixed(1)} hz`)));
    s.appendChild(this.paramSlider('Amount', 'lfo1Depth', v => pct(v)));
    this.wobbleEl.append(t, s);

    this.arpEl = h('div', 'sub');
    const a = h('div', 'row');
    a.appendChild(this.add(toggle({ label: 'Arp', get: () => this.p.arpOn === 1, set: on => this.store.set('arpOn', on ? 1 : 0) })));
    a.appendChild(this.add(choice({
      options: [{ label: 'Up' }, { label: 'Down' }, { label: 'Bounce' }, { label: 'Random' }],
      get: () => this.p.arpMode,
      set: i => this.store.set('arpMode', i),
    })));
    const b = h('div', 'row');
    b.appendChild(this.paramSlider('Speed', 'bpm', v => `${v} bpm`));
    this.arpEl.append(a, b);
    page.append(this.wobbleEl, this.arpEl);
    return page;
  }

  fxPage() {
    const page = h('section', 'page page-fx');
    const row = (name, key, get, set) => {
      const r = h('div', 'row fx');
      r.appendChild(this.amountToggle(name, key, get, set));
      r.appendChild(this.add(slider({
        label: 'Amount', get, set: n => set(n), format: () => pct(get()),
        reset: () => set(key === 'delay' ? 0 : PARAMS[key].def),
      })));
      return r;
    };
    const st = this.store;
    page.appendChild(row('Chorus', 'chorus', () => this.p.chorus, v => st.set('chorus', v)));
    page.appendChild(row('Delay', 'delay', () => delayAmount(this.p), v => setDelayAmount(st, v)));
    page.appendChild(row('Reverb', 'reverb', () => this.p.reverb, v => st.set('reverb', v)));
    return page;
  }

  presetsPage() {
    const page = h('section', 'page page-presets');
    const top = h('div', 'row buttons');
    const btn = (label, fn) => {
      const b = h('button', 'pill-btn', label);
      b.type = 'button';
      b.addEventListener('click', fn);
      top.appendChild(b);
    };
    btn('Save', () => this.savePreset());
    btn('Random', () => { this.presets.randomise(); this.toast('Random sound · Undo to go back'); });
    btn('Undo', () => this.toast(this.store.undo() ? 'Undone' : 'Nothing to undo'));
    page.appendChild(top);
    this.plist = h('div', 'plist');
    dragScroll(this.plist, {
      onTap: row => this.loadPreset(Number(row.dataset.row)),
      onLong: row => this.presetMenu(Number(row.dataset.row)),
      onSwipe: dir => this.tab(this.tabIndex + dir),
    });
    page.appendChild(this.plist);
    this.renderPresets();
    return page;
  }

  renderPresets() {
    const all = this.presets.all();
    const cur = this.presets.current?.name;
    this.plist.replaceChildren(...all.map((p, i) => {
      const r = h('div', 'prow' + (p.name === cur ? ' on' : ''), `<span class="pr-name"></span><span class="pr-cat">${p.category}</span>`);
      r.querySelector('.pr-name').textContent = p.name;
      r.dataset.row = i;
      return r;
    }));
  }

  // ---------- settings ----------

  buildSettings() {
    const s = this.settingsEl;
    const head = h('div', 'set-head');
    const back = h('button', 'back-btn', `${ICONS.back}<span>Back</span>`);
    back.type = 'button';
    back.addEventListener('click', () => this.closeSettings());
    head.append(back, h('span', 'set-title', 'Settings'));
    const list = h('div', 'set-list');
    s.append(head, list);
    dragScroll(list, { onSwipe: dir => { if (dir < 0) this.closeSettings(); } });

    const row = (label, ctl) => {
      const r = h('div', 'set-row');
      r.appendChild(h('span', 'set-label', label));
      r.appendChild(ctl);
      list.appendChild(r);
      return r;
    };
    const valueBtn = (getText, onTap) => {
      const b = h('button', 'value-btn');
      b.type = 'button';
      b.addEventListener('click', () => { onTap(); this.refresh(); });
      this.controls.push({ update: () => { b.innerHTML = `<span>${getText()}</span>${ICONS.chevron}`; } });
      return b;
    };
    const st = this.settings;
    const midi = this.midi;
    this.midiRow = row('MIDI device', valueBtn(() => {
      if (!midi.supported) return 'Needs Chrome or Edge';
      if (midi.status === 'denied') return 'Blocked by browser';
      const id = st.get('midiInput');
      if (id === 'all') return midi.inputs().length ? 'All inputs' : 'None found';
      return midi.inputs().find(i => i.id === id)?.name || 'All inputs';
    }, () => {
      if (!midi.supported) return;
      midi.init();
      const ids = ['all', ...midi.inputs().map(i => i.id)];
      st.set('midiInput', ids[(ids.indexOf(st.get('midiInput')) + 1) % ids.length]);
      midi.bind();
    }));
    row('MIDI channel', valueBtn(() => (st.get('midiChannel') ? `Channel ${st.get('midiChannel')}` : 'All'),
      () => st.set('midiChannel', (st.get('midiChannel') + 1) % 17)));

    const bend = h('div', 'stepper');
    const minus = h('button', 'step', '−'); minus.type = 'button';
    const plus = h('button', 'step', '+'); plus.type = 'button';
    const val = h('span', 'step-val');
    const RANGES = [1, 2, 3, 4, 5, 7, 12, 24];
    const stepBend = d => {
      const i = Math.max(0, Math.min(RANGES.length - 1, RANGES.indexOf(st.get('bendRange')) + d));
      st.set('bendRange', RANGES[i]);
      this.refresh();
    };
    minus.addEventListener('click', () => stepBend(-1));
    plus.addEventListener('click', () => stepBend(1));
    bend.append(minus, val, plus);
    this.controls.push({ update: () => { val.textContent = `±${st.get('bendRange')} st`; } });
    row('Pitch bend range', bend);

    row('Show key letters', this.add(toggle({ label: on => (on ? 'On' : 'Off'), get: () => st.get('showLetters'), set: v => st.set('showLetters', v) })));

    const knobs = h('div', 'set-knobs');
    const reset = h('button', 'pill-btn small', 'Reset');
    reset.type = 'button';
    reset.addEventListener('click', () => { st.set('knobs', [...DEFAULT_KNOBS]); this.refresh(); this.toast('Knobs back to default'); });
    const summary = h('span', 'set-sub');
    knobs.append(summary, reset);
    this.controls.push({ update: () => { summary.textContent = st.get('knobs').map(k => KNOB_FUNCS[k].label).join(' · '); } });
    row('Knob assignments', knobs).classList.add('tall');

    row('Scope style', this.add(choice({
      options: [{ label: 'XY' }, { label: 'Line' }, { label: 'Off' }], cls: 'small',
      get: () => ['xy', 'line', 'off'].indexOf(st.get('scopeStyle')),
      set: i => st.set('scopeStyle', ['xy', 'line', 'off'][i]),
    })));
    row('Performance mode', this.add(toggle({ label: on => (on ? 'On' : 'Off'), get: () => st.get('perfMode'), set: v => st.set('perfMode', v) })));

    const files = h('div', 'set-pair');
    const imp = h('button', 'pill-btn small', 'Import'); imp.type = 'button';
    const exp = h('button', 'pill-btn small', 'Export'); exp.type = 'button';
    imp.addEventListener('click', () => this.actions.importPresets());
    exp.addEventListener('click', () => { this.actions.exportPresets(); this.toast('Presets saved to Downloads'); });
    files.append(imp, exp);
    row('Preset file', files);

    const clear = h('button', 'pill-btn small', 'Clear'); clear.type = 'button';
    clear.addEventListener('click', () => { midi.clearMappings(); this.toast('MIDI Learn cleared'); });
    row('MIDI Learn mappings', clear);
  }

  openSettings() {
    this.midi.init();
    this.settingsEl.classList.add('open');
    this.root.classList.add('in-settings');
    this.scope.setView('dim');
    this.refresh();
  }

  closeSettings() {
    if (!this.settingsOpen) return false;
    this.settingsEl.classList.remove('open');
    this.root.classList.remove('in-settings');
    this.scope.setView(this.tabIndex === 0 ? 'band' : 'dim');
    return true;
  }

  get settingsOpen() { return this.settingsEl.classList.contains('open'); }

  // ---------- behaviour ----------

  bind() {
    this.gear.addEventListener('click', () => (this.settingsOpen ? this.closeSettings() : this.openSettings()));
    this.store.on(id => {
      this.refresh();
      if (id === 'envSel') this.env.update();
    });
    this.presets.addEventListener('change', () => { this.renderPresets(); this.refreshHead(); });
    this.settings.addEventListener('change', () => this.refresh());
    this.ui.on(() => this.refreshHead());
    this.midi.addEventListener('devices', () => this.refresh());
    this.midi.addEventListener('status', () => this.refresh());
    this.midi.addEventListener('learned', e => {
      this.sheet.close(null);
      const { key, target } = e.detail;
      const [type, , num] = key.split(':');
      this.toast(`Learned ${type.toUpperCase()} ${num} → ${target.kind === 'knob' ? `knob ${target.id + 1}` : target.id}`);
    });

    // --- swipe between pages ---
    let sw = null;
    const pages = this.pages;
    pages.addEventListener('pointerdown', e => {
      if (e.button > 0 || this.sheet.isOpen) return;
      sw = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), active: false };
    });
    pages.addEventListener('pointermove', e => {
      if (!sw || e.pointerId !== sw.id) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
      if (!sw.active) {
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
        sw.active = true;
        pages.setPointerCapture(e.pointerId);
        this.track.classList.add('dragging');
      }
      const scale = pages.getBoundingClientRect().width / pages.clientWidth;
      let off = dx / scale;
      const atEnd = (this.tabIndex === 0 && off > 0) || (this.tabIndex === TABS.length - 1 && off < 0);
      if (atEnd) off *= 0.3; // resist at the ends
      this.track.style.transform = `translateX(${-this.tabIndex * pages.clientWidth + off}px)`;
    });
    const end = e => {
      if (!sw || e.pointerId !== sw.id) return;
      const s = sw;
      sw = null;
      if (!s.active) return;
      this.track.classList.remove('dragging');
      const dx = e.clientX - s.x;
      const scale = pages.getBoundingClientRect().width / pages.clientWidth;
      const fast = Math.abs(dx) / (performance.now() - s.t) > 0.5;
      const far = Math.abs(dx / scale) > pages.clientWidth * 0.18;
      this.swallowClick = true;
      setTimeout(() => { this.swallowClick = false; }, 60);
      this.tab(this.tabIndex + ((fast || far) ? (dx < 0 ? 1 : -1) : 0));
    };
    pages.addEventListener('pointerup', end);
    pages.addEventListener('pointercancel', end);
    // a swipe that began on a button must not also press it
    pages.addEventListener('click', e => { if (this.swallowClick) { e.stopPropagation(); e.preventDefault(); } }, true);
    window.addEventListener('resize', () => this.tab(this.tabIndex, false));
  }

  tab(i, animate = true) {
    i = Math.max(0, Math.min(TABS.length - 1, i));
    this.tabIndex = i;
    this.track.classList.toggle('instant', !animate);
    this.track.style.transform = `translateX(${-i * this.pages.clientWidth}px)`;
    this.tabButtons.forEach((b, j) => { b.classList.toggle('on', j === i); b.setAttribute('aria-selected', j === i); });
    this.root.dataset.page = TABS[i].id;
    if (!this.settingsOpen) this.scope.setView(i === 0 ? 'band' : 'dim');
    this.ui.set('tab', TABS[i].id);
  }

  refresh() {
    for (const c of this.controls) c.update();
    const filt = this.p.envSel === 1;
    this.touchSlider.hidden = filt;
    this.amountSlider.hidden = !filt;
    this.wobbleEl.hidden = this.moveView !== 0;
    this.arpEl.hidden = this.moveView !== 1;
    this.refreshHead();
  }

  refreshHead() {
    const ui = this.ui.state;
    this.head.querySelector('.sh-preset').textContent = this.presets.current?.name || 'Init';
    const flags = [];
    if (ui.octave) flags.push(`OCT ${ui.octave > 0 ? '+' : ''}${ui.octave}`);
    if (ui.hold) flags.push('HOLD');
    if (this.p.arpOn) flags.push('ARP');
    if (this.recorder?.recording) {
      const s = Math.floor(this.recorder.seconds);
      flags.push(`<b>REC ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</b>`);
    }
    const html = flags.map(f => `<span>${f}</span>`).join('');
    const el = this.head.querySelector('.sh-flags');
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  /** Called every animation frame. */
  frame(now) {
    if (this.recorder?.recording && now - (this.lastHead || 0) > 500) {
      this.lastHead = now;
      this.refreshHead();
    }
  }

  // ---------- knob overlay, toasts ----------

  showKnob(f) {
    const p = this.p;
    this.kov.querySelector('.kov-name').textContent = f.name;
    this.kov.querySelector('.kov-num').textContent = f.show(p).toLowerCase();
    this.kov.querySelector('.kov-bar i').style.width = `${f.get(p) * 100}%`;
    this.kov.classList.add('show');
    clearTimeout(this.kovT);
    this.kovT = setTimeout(() => this.kov.classList.remove('show'), 1000);
  }

  toast(text, ms = 1600) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  /** A message that may stay until cancelled (MIDI Learn). */
  async message(title, text, cancellable = false) {
    if (!cancellable) { this.toast(`${title} · ${text}`, 2200); return; }
    const r = await this.sheet.open({ title, text, buttons: [{ key: 'cancel', label: 'Cancel' }] });
    if (r?.key === 'cancel' || r === null) this.midi.cancelLearn();
  }

  // ---------- presets ----------

  loadPreset(i) {
    this.presets.category = 0;
    this.presets.select(i);
  }

  nextName() {
    let n = this.presets.user.length + 1;
    while (this.presets.user.some(u => u.name === `My Sound ${n}`)) n++;
    return `My Sound ${n}`;
  }

  async savePreset(name) {
    const pr = this.presets;
    const r = await this.sheet.open({
      title: 'Save sound', input: name ?? (pr.isUser() ? pr.current.name : this.nextName()),
      buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'save', label: 'Save', primary: true }],
    });
    if (r?.key !== 'save' || !r.value.trim()) return;
    if (pr.save(r.value)) {
      pr.category = 0;
      pr.index = pr.list().findIndex(p => p.name === pr.current.name);
      this.renderPresets();
      this.toast(`Saved “${pr.current.name}”`);
    }
  }

  async presetMenu(i) {
    const pr = this.presets;
    const item = pr.all()[i];
    if (!item) return;
    if (item.builtin) {
      const r = await this.sheet.open({
        title: item.name, text: 'Built-in sounds can’t be changed. Save a copy to make it yours.',
        buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'copy', label: 'Save a copy', primary: true }],
      });
      if (r?.key === 'copy') { this.loadPreset(i); this.savePreset(`${item.name} 2`.slice(0, 16)); }
      return;
    }
    const r = await this.sheet.open({
      title: item.name,
      buttons: [{ key: 'rename', label: 'Rename' }, { key: 'delete', label: 'Delete', danger: true }, { key: 'cancel', label: 'Cancel' }],
    });
    if (!r || r.key === 'cancel') return;
    this.loadPreset(i);
    if (r.key === 'rename') {
      const n = await this.sheet.open({
        title: 'Rename', input: item.name,
        buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'ok', label: 'Rename', primary: true }],
      });
      if (n?.key === 'ok' && pr.rename(n.value)) { this.renderPresets(); this.toast('Renamed'); }
    } else {
      const c = await this.sheet.open({
        title: `Delete “${item.name}”?`, text: 'This can’t be undone.',
        buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'delete', label: 'Delete', danger: true }],
      });
      if (c?.key === 'delete') { pr.category = 0; pr.remove(); this.renderPresets(); this.toast('Deleted'); }
    }
  }

  /** Esc: close the top-most thing. Returns false if nothing was open. */
  escape() {
    if (this.sheet.isOpen) { this.sheet.close(null); return true; }
    return this.closeSettings();
  }
}
