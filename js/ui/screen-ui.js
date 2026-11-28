// screen-ui.js — the main screen: top bar, pages, tabs, overlays.
//
// Design rules used on every page:
//   • an 8 px spacing grid; sections are subtle cards with a small label
//   • one style per control (see controls.js); every target ≥ 44 px
//   • black background, off-white text, grey for secondary, orange only for
//     what is active or selected
//   • 6–8 controls per page, in 2–3 cards
// Swipe the pages sideways or tap the tabs; PRESETS opens from the preset
// name in the top bar, Settings from the gear.

import { h, card, cols, row, hslider, segmented, onoff, stepper, button, dragScroll } from './controls.js';
import { EnvGraph } from './envgraph.js';
import { Sheet } from './sheet.js';
import { ICONS } from './icons.js';
import { PARAMS, toNorm, fromNorm, formatParam } from '../params.js';
import { KNOB_FUNCS, DEFAULT_KNOBS } from '../knobfuncs.js';
import { CATEGORIES } from '../presets.js';

const pct = v => `${Math.round(v * 100)}%`;
const low = s => String(s).toLowerCase();

export class ScreenUI {
  constructor(root, deps) {
    Object.assign(this, deps); // store, ui, presets, settings, midi, scope, recorder, actions, extraPages
    this.root = root;
    this.controls = [];
    this.memory = { tape: 0.3, chorus: 0.5, delayMix: 0.3, reverb: 0.3 };
    this.lfo = 0; // which LFO the MOVE page shows
    this.tabs = [];
    this.tabIndex = 0;
    this.build();
    this.bind();
    this.refresh();
    this.tab(0, false);
  }

  get p() { return this.store.p; }

  // ---------- helpers ----------

  add(ctl) { this.controls.push(ctl); return ctl.el; }

  /** Slider for one parameter. `id` may be a function (e.g. depends on the LFO shown). */
  ps(label, id, format, opts = {}) {
    const d = () => PARAMS[typeof id === 'function' ? id() : id];
    return this.add(hslider({
      label,
      get: () => toNorm(d(), this.p[d().id]),
      set: n => this.store.set(d().id, fromNorm(d(), n)),
      format: () => (format ? format(this.p[d().id]) : low(d().fmt(this.p[d().id]))),
      reset: () => this.store.set(d().id, d().def),
      bipolar: !!d().bipolar,
      ...opts,
    }));
  }

  /** Segmented control for a list parameter (or a custom get/set). */
  seg(options, get, set, cls = '') {
    return this.add(segmented({ options, get, set, cls }));
  }

  /** Card header switch that turns an amount to 0 and back (remembering it). */
  amountSwitch(id) {
    return this.add(onoff({
      title: 'On / off',
      get: () => this.p[id] > 0.001,
      set: on => {
        if (on) this.store.set(id, this.memory[id] || 0.3);
        else { this.memory[id] = this.p[id]; this.store.set(id, 0); }
      },
    }));
  }

  // ---------- building ----------

  build() {
    const r = this.root;
    // top bar
    this.topEl = h('div', 'ms-top');
    this.tracksEl = h('div', 'ms-tracks');
    this.presetBtn = button('', () => this.openView('presets'), 'ms-preset');
    this.bpmBtn = button('', () => this.bpmSheet(), 'ms-bpm');
    this.posEl = h('span', 'ms-pos');
    this.gear = button(ICONS.gear, () => (this.view === 'settings' ? this.closeView() : this.openView('settings')), 'ms-gear icon');
    this.gear.setAttribute('aria-label', 'Settings');
    this.topEl.append(this.tracksEl, this.presetBtn, h('span', 'spacer'), this.posEl, this.bpmBtn, this.gear);

    // pages
    this.body = h('div', 'ms-body');
    this.pages = h('div', 'pages');
    this.track = h('div', 'track');
    this.pages.appendChild(this.track);
    this.body.appendChild(this.pages);
    this.tabsEl = h('nav', 'ms-tabs');

    const pages = [
      { id: 'sound', label: 'Sound', build: () => this.soundPage() },
      { id: 'shape', label: 'Shape', build: () => this.shapePage() },
      { id: 'move', label: 'Move', build: () => this.movePage() },
      ...(this.extraPages?.before ?? []),
      { id: 'fx', label: 'FX', build: () => this.fxPage() },
      ...(this.extraPages?.after ?? []),
    ];
    for (const pg of pages) this.addPage(pg);

    // views that slide over the pages
    this.views = {
      presets: this.presetsView(),
      settings: this.settingsView(),
    };
    if (this.extraViews?.songs) {
      const v = h('div', 'view view-songs');
      v.appendChild(this.libraryHead(1));
      const songs = this.extraViews.songs(this);
      v.append(...songs.elements);
      this.songsRender = songs.render;
      this.views.songs = v;
    }
    for (const v of Object.values(this.views)) this.root.appendChild(v);

    this.kov = h('div', 'kov', '<div class="kov-name"></div><div class="kov-num"></div><div class="kov-bar"><i></i></div>');
    this.toastEl = h('div', 'toast');
    r.append(this.topEl, this.body, this.tabsEl, this.kov, this.toastEl);
    this.sheet = new Sheet(r);
  }

  addPage({ id, label, build }) {
    const page = h('section', `page page-${id}`);
    page.append(...[].concat(build(this)));
    if (['sound', 'shape', 'move'].includes(id)) {
      // shown instead of the synth controls when the track is a drum kit
      page.appendChild(h('div', 'drum-note', '<b>Drum kit</b><span>These pages shape synth tracks. On a drum track use the knobs, FX, ARP and TRACK — or load a synth sound from the sound name above.</span>'));
    }
    this.track.appendChild(page);
    const i = this.tabs.length;
    const b = button(`${ICONS[id] ?? ''}<span>${label}</span>`, () => this.tab(i), 'ms-tab');
    this.tabsEl.appendChild(b);
    this.tabs.push({ id, label, page, button: b });
    this.tabsEl.style.setProperty('--n', this.tabs.length);
  }

  // --- SOUND ---
  soundPage() {
    const waves = ['sine', 'triangle', 'saw', 'square'].map((w, i) => ({ label: ['Sine', 'Triangle', 'Saw', 'Square'][i], icon: ICONS[w] }));
    const osc = n => {
      const r = h('div', 'osc-row');
      r.append(
        h('span', 'osc-num', String(n)),
        this.seg(waves, () => this.p[`osc${n}Shape`], i => this.store.set(`osc${n}Shape`, i), 'icons'),
        this.add(stepper({ label: 'Oct', min: -2, max: 2, get: () => this.p[`osc${n}Oct`], set: v => this.store.set(`osc${n}Oct`, v), format: v => (v > 0 ? `+${v}` : String(v)) })),
        this.ps('Fine', `osc${n}Fine`, v => `${v > 0.5 ? '+' : ''}${Math.round(v)}c`),
      );
      return r;
    };
    return [
      card('Oscillators', [osc(1), osc(2)]),
      card('Voice', [
        cols(this.ps('Mix', 'oscMix', v => `${Math.round((1 - v) * 100)}:${Math.round(v * 100)}`),
             this.ps('Thick', 'detune', () => pct(toNorm(PARAMS.detune, this.p.detune))),
             this.ps('Glide', 'glide', v => (v < 0.001 ? 'off' : low(PARAMS.glide.fmt(v))))),
        cols(this.ps('Sub', 'sub', pct), this.ps('Noise', 'noise', pct),
             this.seg([{ label: 'Poly' }, { label: 'Mono' }, { label: 'Leg.', title: 'Legato' }], () => this.p.voiceMode, i => this.store.set('voiceMode', i))),
      ], { cls: 'voice' }),
    ];
  }

  // --- SHAPE ---
  shapePage() {
    this.env = new EnvGraph({ store: this.store });
    this.controls.push(this.env);
    const isAmp = () => this.p.envSel === 0;
    const k = s => () => (isAmp() ? 'amp' : 'filt') + s;
    this.amtSlot = h('div', 'slot');
    this.touchSlider = this.ps('Touch', 'velAmp', pct);
    this.amountSlider = this.ps('Amount', 'filterEnv', v => `${v > 0.005 ? '+' : ''}${Math.round(v * 100)}`);
    this.amtSlot.append(this.touchSlider, this.amountSlider);
    return card('Envelope', [
      cols(this.seg([{ label: 'Volume' }, { label: 'Filter' }], () => this.p.envSel, i => this.store.set('envSel', i)), this.amtSlot),
      this.env.el,
      cols(this.ps('Attack', k('A')), this.ps('Decay', k('D'))),
      cols(this.ps('Sustain', k('S'), pct), this.ps('Release', k('R'))),
    ], { cls: 'grow' });
  }

  // --- MOVE ---
  movePage() {
    const n = () => this.lfo + 1;
    const key = s => () => `lfo${n()}${s}`;
    const shapes = ['sine', 'triangle', 'saw', 'square', 'random'].map((s, i) => ({ label: ['Sine', 'Triangle', 'Saw', 'Square', 'Random'][i], icon: ICONS[s] }));
    return [
      this.seg([{ label: 'LFO 1' }, { label: 'LFO 2' }], () => this.lfo, i => { this.lfo = i; this.refresh(); }, 'wide'),
      card('Shape & target', [
        cols(
          this.seg(shapes, () => this.p[key('Shape')()], i => this.store.set(key('Shape')(), i), 'icons'),
          this.seg([{ label: 'Pitch' }, { label: 'Filter' }, { label: 'Volume' }, { label: 'Pan' }], () => this.p[key('Target')()], i => this.store.set(key('Target')(), i)),
        ),
      ]),
      card('Motion', [
        cols(
          this.ps('Speed', () => (this.p[key('Sync')()] ? key('Div')() : key('Rate')()), v => (typeof v === 'number' && this.p[key('Sync')()] ? PARAMS.lfo1Div.fmt(v) : `${v < 1 ? v.toFixed(2) : v.toFixed(1)} hz`)),
          this.ps('Amount', key('Depth'), pct),
        ),
      ], { right: this.add(onoff({ label: 'Sync', get: () => this.p[key('Sync')()] === 1, set: on => this.store.set(key('Sync')(), on ? 1 : 0) })) }),
    ];
  }

  // --- FX ---
  fxPage() {
    const grid = h('div', 'fx-grid');
    grid.append(
      card('Drive', [this.ps('Amount', 'tape', pct)], { right: this.amountSwitch('tape') }),
      card('Chorus', [this.ps('Amount', 'chorus', pct)], { right: this.amountSwitch('chorus') }),
      card('Delay', [
        this.ps('Time', () => (this.p.delaySync ? 'delayDiv' : 'delayTime')),
        this.ps('Feedback', 'delayFb', v => pct(v / 0.95)),
        this.ps('Mix', 'delayMix', pct),
      ], { right: this.amountSwitch('delayMix') }),
      card('Reverb', [
        this.ps('Size', 'reverbSize', pct),
        this.ps('Mix', 'reverb', pct),
      ], { right: this.amountSwitch('reverb') }),
    );
    return grid;
  }

  // --- PRESETS (slides over the pages) ---
  presetsView() {
    const v = h('div', 'view view-presets');
    v.appendChild(this.extraViews?.songs ? this.libraryHead(0) : this.viewHead('Sounds'));
    const chips = h('div', 'chips');
    this.chipButtons = CATEGORIES.map((c, i) => {
      const b = button(c, () => { this.presets.category = i; this.presets.index = 0; this.renderPresets(); }, 'chip');
      chips.appendChild(b);
      return b;
    });
    this.plist = h('div', 'plist');
    dragScroll(this.plist, {
      onTap: rowEl => this.loadPreset(rowEl.dataset.name),
      onLong: rowEl => this.presetMenu(rowEl.dataset.name),
    });
    const actions = h('div', 'view-actions');
    actions.append(
      button('Save', () => this.savePreset(), 'pill'),
      button('Rename', () => this.renamePreset(), 'pill'),
      button('Delete', () => this.deletePreset(), 'pill'),
      button('Random', () => {
        if (this.isDrums?.()) { this.toast('Random works on synth tracks'); return; }
        this.presets.randomise();
        this.toast('Random sound · Ctrl+Z to undo');
      }, 'pill'),
    );
    v.append(chips, this.plist, actions);
    return v;
  }

  renderPresets() {
    const list = this.presets.list();
    const cur = this.presets.current?.name;
    this.chipButtons.forEach((b, i) => b.classList.toggle('on', i === this.presets.category));
    this.plist.replaceChildren(...list.map(p => {
      const r = h('div', 'prow' + (p.name === cur ? ' on' : ''), '<span class="pr-name"></span><span class="pr-cat"></span>');
      r.querySelector('.pr-name').textContent = p.name;
      r.querySelector('.pr-cat').textContent = p.category;
      r.dataset.row = '';
      r.dataset.name = p.name;
      return r;
    }));
    if (!list.length) this.plist.appendChild(h('div', 'empty', 'Nothing here yet. Save a sound to fill this list.'));
  }

  // --- SETTINGS (slides over the pages) ---
  settingsView() {
    const v = h('div', 'view view-settings');
    v.appendChild(this.viewHead('Settings'));
    const list = h('div', 'set-list');
    v.appendChild(list);
    dragScroll(list, {});
    const st = this.settings;
    const midi = this.midi;
    const rowEl = (label, ...ctls) => {
      const r = h('div', 'set-row');
      r.appendChild(h('span', 'set-label', label));
      const right = h('div', 'set-ctl');
      right.append(...ctls.map(c => c.el ?? c));
      r.appendChild(right);
      list.appendChild(r);
      return r;
    };
    const valueBtn = (getText, onTap) => {
      const b = button('', () => { onTap(); this.refresh(); }, 'value-btn');
      this.controls.push({ update: () => { b.innerHTML = `<span>${getText()}</span>${ICONS.chevron}`; } });
      return b;
    };
    rowEl('MIDI device', valueBtn(() => {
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
    rowEl('MIDI channel', valueBtn(() => (st.get('midiChannel') ? `Channel ${st.get('midiChannel')}` : 'All'),
      () => st.set('midiChannel', (st.get('midiChannel') + 1) % 17)));
    const RANGES = [1, 2, 3, 4, 5, 7, 12, 24];
    rowEl('Pitch bend range', this.add(stepper({
      min: 0, max: RANGES.length - 1,
      get: () => RANGES.indexOf(st.get('bendRange')),
      set: i => st.set('bendRange', RANGES[i]),
      format: i => `±${RANGES[i]}`,
    })));
    rowEl('Show key letters', this.add(onoff({ get: () => st.get('showLetters'), set: on => st.set('showLetters', on), title: 'Show key letters' })));
    const summary = h('span', 'set-sub');
    this.controls.push({ update: () => { summary.textContent = st.get('knobs').map(k => KNOB_FUNCS[k].label).join(' · '); } });
    rowEl('Knob assignments', summary, button('Reset', () => { st.set('knobs', [...DEFAULT_KNOBS]); this.toast('Knobs back to default'); }, 'pill small'));
    rowEl('Scope', this.seg([{ label: 'XY' }, { label: 'Wave' }, { label: 'Bars' }, { label: 'Off' }],
      () => ['xy', 'line', 'spectrum', 'off'].indexOf(st.get('scopeStyle')),
      i => st.set('scopeStyle', ['xy', 'line', 'spectrum', 'off'][i]), 'compact'));
    rowEl('Performance mode', this.add(onoff({ get: () => st.get('perfMode'), set: on => st.set('perfMode', on), title: 'Performance mode' })));
    for (const extra of this.extraSettings ?? []) rowEl(extra.label, ...extra.controls(this));
    rowEl('Preset file', button('Import', () => this.actions.importPresets(), 'pill small'), button('Export', () => { this.actions.exportPresets(); this.toast('Presets saved to Downloads'); }, 'pill small'));
    rowEl('MIDI Learn', button('Clear all', () => { midi.clearMappings(); this.toast('MIDI Learn cleared'); }, 'pill small'));
    return v;
  }

  /** Back + a Sounds | Songs switch (the two halves of the library). */
  libraryHead(which) {
    const head = h('div', 'view-head');
    const sw = segmented({ options: [{ label: 'Sounds' }, { label: 'Songs' }], get: () => which, set: i => this.openView(i ? 'songs' : 'presets') });
    sw.update();
    head.append(button(`${ICONS.back}<span>Back</span>`, () => this.closeView(), 'back'), sw.el);
    return head;
  }

  viewHead(title) {
    const head = h('div', 'view-head');
    head.append(button(`${ICONS.back}<span>Back</span>`, () => this.closeView(), 'back'), h('span', 'view-title', title));
    return head;
  }

  openView(name) {
    for (const [k, el] of Object.entries(this.views)) el.classList.toggle('open', k === name);
    this.view = name;
    this.root.dataset.view = name;
    if (name === 'presets') this.renderPresets();
    if (name === 'songs') this.songsRender?.();
    if (name === 'settings') this.midi.init();
    this.refresh();
  }

  closeView() {
    if (!this.view) return false;
    for (const el of Object.values(this.views)) el.classList.remove('open');
    this.view = null;
    delete this.root.dataset.view;
    return true;
  }

  // ---------- behaviour ----------

  bind() {
    this.store.on(id => {
      this.refresh();
      if (id === 'envSel' || id === '*') this.env.update();
    });
    this.presets.addEventListener('change', () => { if (this.view === 'presets') this.renderPresets(); this.refreshTop(); });
    this.settings.addEventListener('change', () => this.refresh());
    this.ui.on(() => this.refreshTop());
    this.midi.addEventListener('devices', () => this.refresh());
    this.midi.addEventListener('status', () => this.refresh());
    this.midi.addEventListener('learned', e => {
      this.sheet.close(null);
      const { key, target } = e.detail;
      const [type, , num] = key.split(':');
      this.toast(`Learned ${type.toUpperCase()} ${num} → ${target.kind === 'knob' ? `knob ${target.id + 1}` : target.id}`);
    });

    // swipe between pages (controls stop the event, so they never swipe)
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
      let off = dx;
      if ((this.tabIndex === 0 && off > 0) || (this.tabIndex === this.tabs.length - 1 && off < 0)) off *= 0.3;
      this.track.style.transform = `translateX(${-this.tabIndex * pages.clientWidth + off}px)`;
    });
    const end = e => {
      if (!sw || e.pointerId !== sw.id) return;
      const s = sw;
      sw = null;
      if (!s.active) return;
      this.track.classList.remove('dragging');
      const dx = e.clientX - s.x;
      const go = Math.abs(dx) / (performance.now() - s.t) > 0.5 || Math.abs(dx) > pages.clientWidth * 0.18;
      this.swallowClick = true;
      setTimeout(() => { this.swallowClick = false; }, 60);
      this.tab(this.tabIndex + (go ? (dx < 0 ? 1 : -1) : 0));
    };
    pages.addEventListener('pointerup', end);
    pages.addEventListener('pointercancel', end);
    pages.addEventListener('click', e => { if (this.swallowClick) { e.stopPropagation(); e.preventDefault(); } }, true);
    // The screen's containers clip but must never scroll (focusing something
    // inside can make a browser try to scroll it into view).
    for (const el of [this.root, this.root.parentElement, this.body, pages]) {
      el.addEventListener('scroll', () => { el.scrollLeft = 0; el.scrollTop = 0; });
    }
    // keep the current page in place when the screen changes size (rotation)
    new ResizeObserver(() => {
      this.track.classList.add('instant');
      this.track.style.transform = `translateX(${-this.tabIndex * pages.clientWidth}px)`;
    }).observe(pages);
  }

  tab(i, animate = true) {
    i = Math.max(0, Math.min(this.tabs.length - 1, i));
    this.closeView();
    this.tabIndex = i;
    this.track.classList.toggle('instant', !animate);
    this.track.style.transform = `translateX(${-i * this.pages.clientWidth}px)`;
    this.tabs.forEach((t, j) => {
      t.button.classList.toggle('on', j === i);
      t.button.setAttribute('aria-selected', j === i);
      // off-screen pages can't take focus (focus would scroll the screen sideways)
      t.page.inert = j !== i;
    });
    this.root.dataset.page = this.tabs[i].id;
    this.ui.set('tab', this.tabs[i].id);
  }

  tabById(id) {
    const i = this.tabs.findIndex(t => t.id === id);
    if (i >= 0) this.tab(i);
  }

  refresh() {
    for (const c of this.controls) c.update();
    const amp = this.p.envSel === 0;
    this.touchSlider.hidden = !amp;
    this.amountSlider.hidden = amp;
    this.root.classList.toggle('drum-track', !!this.isDrums?.());
    this.refreshTop();
    this.onRefresh?.();
  }

  refreshTop() {
    const name = this.presets.current?.name || 'Init';
    const html = `<span>${esc(name)}</span>${ICONS.chevronDown}`;
    if (this.presetBtn.innerHTML !== html) this.presetBtn.innerHTML = html;
    const bpm = `<b>${this.actions.getBpm()}</b><small>BPM</small>`;
    if (this.bpmBtn.innerHTML !== bpm) this.bpmBtn.innerHTML = bpm;
    this.onRefreshTop?.();
  }

  /** Called every animation frame. */
  frame(now) {
    for (const f of this.frameHooks ?? []) f(now);
    this.onFrame?.(now);
  }

  // ---------- BPM ----------

  async bpmSheet() {
    const box = h('div', 'bpm-box');
    const bpm = this.add(hslider({
      label: 'Tempo',
      get: () => (this.actions.getBpm() - 40) / 200,
      set: n => this.actions.setBpm(Math.round(40 + n * 200)),
      format: () => `${this.actions.getBpm()} bpm`,
      reset: () => this.actions.setBpm(110),
    }));
    let taps = [];
    const tap = button('Tap tempo', () => {
      const now = performance.now();
      taps = taps.filter(t => now - t < 2500);
      taps.push(now);
      if (taps.length >= 2) {
        const gaps = taps.slice(1).map((t, i) => t - taps[i]);
        const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
        this.actions.setBpm(Math.round(Math.min(240, Math.max(40, 60000 / avg))));
        this.refresh();
      }
    }, 'pill tap');
    box.append(bpm.el ?? bpm, tap, ...(this.extraBpm?.(this) ?? []));
    this.refresh();
    await this.sheet.open({ title: 'Tempo', body: box, buttons: [{ key: 'ok', label: 'Done', primary: true }] });
  }

  // ---------- knob overlay, toasts, messages ----------

  showKnob(f) {
    const p = this.p;
    this.kov.querySelector('.kov-name').textContent = f.name;
    this.kov.querySelector('.kov-num').textContent = low(f.show(p, this));
    this.kov.querySelector('.kov-bar i').style.width = `${f.get(p, this) * 100}%`;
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

  async message(title, text, cancellable = false) {
    if (!cancellable) { this.toast(`${title} · ${text}`, 2200); return; }
    const r = await this.sheet.open({ title, text, buttons: [{ key: 'cancel', label: 'Cancel' }] });
    if (r?.key === 'cancel' || r === null) this.midi.cancelLearn();
  }

  // ---------- presets ----------

  loadPreset(name) {
    const all = this.presets.all();
    const item = all.find(p => p.name === name);
    if (!item) return;
    this.presets.load(item);
    this.presets.index = Math.max(0, this.presets.list().findIndex(p => p.name === name));
    if (this.onLoadPreset) this.onLoadPreset(item);
    this.renderPresets();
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
    if (pr.save(r.value)) { this.renderPresets(); this.toast(`Saved “${pr.current.name}”`); }
  }

  async renamePreset() {
    const pr = this.presets;
    if (!pr.isUser()) { this.toast('Built-in sounds can’t be renamed. Save a copy first.'); return; }
    const n = await this.sheet.open({
      title: 'Rename', input: pr.current.name,
      buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'ok', label: 'Rename', primary: true }],
    });
    if (n?.key === 'ok' && pr.rename(n.value)) { this.renderPresets(); this.toast('Renamed'); }
  }

  async deletePreset() {
    const pr = this.presets;
    if (!pr.isUser()) { this.toast('Only your own sounds can be deleted'); return; }
    const name = pr.current.name;
    const c = await this.sheet.open({
      title: `Delete “${name}”?`, text: 'This can’t be undone.',
      buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'delete', label: 'Delete', danger: true }],
    });
    if (c?.key === 'delete') { pr.remove(); this.renderPresets(); this.toast('Deleted'); }
  }

  async presetMenu(name) {
    const item = this.presets.all().find(p => p.name === name);
    if (!item) return;
    this.loadPreset(name);
    if (item.builtin || item.kit) return;
    const r = await this.sheet.open({
      title: item.name,
      buttons: [{ key: 'rename', label: 'Rename' }, { key: 'delete', label: 'Delete', danger: true }, { key: 'cancel', label: 'Cancel' }],
    });
    if (r?.key === 'rename') this.renamePreset();
    if (r?.key === 'delete') this.deletePreset();
  }

  /** Esc: close the top-most thing. Returns false if nothing was open. */
  escape() {
    if (this.sheet.isOpen) { this.sheet.close(null); return true; }
    return this.closeView();
  }
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
