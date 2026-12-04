// screen.ts — the big touch screen's frame: top bar, pages, tabs, and the
// things that appear over it (the presets panel, dialogs, toasts).
//
// Top bar (always visible): T1–T8 · sound name (opens presets) · BPM ·
// bar:beat · the fish (to the ocean page) · a small live scope. Bottom: five tabs.

import { button, esc, h } from './dom';
import { ICONS } from './icons';
import { FISH } from './pix';
import { app, type Tab } from '../state';

export const TABS: { id: Tab; label: string }[] = [
  { id: 'sound', label: 'SOUND' },
  { id: 'scope', label: 'SCOPE' },
  { id: 'edit', label: 'EDIT' },
  { id: 'mix', label: 'MIX' },
  { id: 'settings', label: 'SETTINGS' },
];

export interface DialogButton { key: string; label: string; primary?: boolean; danger?: boolean }
export interface DialogOptions { title: string; text?: string; input?: string; body?: HTMLElement; buttons: DialogButton[] }
export type DialogResult = { key: string; value?: string } | null;

export class Screen {
  readonly root: HTMLElement;
  readonly trackButtons: HTMLButtonElement[] = [];
  readonly soundBtn: HTMLButtonElement;
  readonly bpmBtn: HTMLButtonElement;
  readonly pos: HTMLElement;
  readonly mini: HTMLCanvasElement;
  readonly pages = new Map<Tab, HTMLElement>();
  private tabButtons = new Map<Tab, HTMLButtonElement>();
  private pageHost: HTMLElement;
  private toastEl: HTMLElement;
  private toastT = 0;
  private dialogEl: HTMLElement | null = null;
  private dialogDone: ((r: DialogResult) => void) | null = null;
  overlay: HTMLElement | null = null;

  constructor(host: HTMLElement, handlers: { track(i: number): void; sound(): void; bpm(): void; mini(): void; ocean(): void }) {
    this.root = h('div', 'screen-ui');
    // --- top bar ---
    const top = h('div', 'topbar');
    const tracks = h('div', 'tracks');
    for (let i = 0; i < 8; i++) {
      const b = button('tbtn', `${ICONS.trackSynth}<span class="t-num">${i + 1}</span>`, () => handlers.track(i), `Track ${i + 1}`);
      tracks.appendChild(b);
      this.trackButtons.push(b);
    }
    this.soundBtn = button('sound-name', '', () => handlers.sound(), 'Choose a sound');
    this.bpmBtn = button('bpm-btn', '', () => handlers.bpm(), 'Tempo');
    this.pos = h('span', 'pos', '<small>BAR</small>1:1');
    this.mini = h('canvas', 'mini-scope');
    this.mini.setAttribute('aria-label', 'Scope');
    this.mini.addEventListener('click', () => handlers.mini());
    // the little fish: opens the ocean page (an ambient sound generator)
    const fish = h('a', 'fish-btn', FISH);
    fish.setAttribute('href', './ocean.html');
    fish.setAttribute('aria-label', 'Ocean: ambient sounds');
    fish.title = 'Ocean';
    fish.addEventListener('click', () => handlers.ocean());
    top.append(tracks, this.soundBtn, this.bpmBtn, this.pos, fish, this.mini);
    // --- pages + tabs ---
    this.pageHost = h('div', 'pages');
    const tabs = h('nav', 'tabs');
    for (const t of TABS) {
      const b = button('tab', `${ICONS[t.id]}<span>${t.label}</span>`, () => app.set('tab', t.id), t.label);
      b.setAttribute('role', 'tab');
      tabs.appendChild(b);
      this.tabButtons.set(t.id, b);
    }
    this.toastEl = h('div', 'toast');
    this.root.append(top, this.pageHost, tabs, this.toastEl, h('div', 'off-msg', 'PRESS ⏻ TO START'));
    host.appendChild(this.root);
    app.on(k => { if (k === 'tab') this.show(); });
  }

  addPage(id: Tab, el: HTMLElement): void {
    el.classList.add('page', `page-${id}`);
    this.pageHost.appendChild(el);
    this.pages.set(id, el);
    this.show();
  }

  show(): void {
    const tab = app.state.tab;
    for (const [id, el] of this.pages) {
      const on = id === tab;
      el.classList.toggle('on', on);
      el.inert = !on;
    }
    for (const [id, b] of this.tabButtons) {
      b.classList.toggle('on', id === tab);
      b.setAttribute('aria-selected', String(id === tab));
    }
  }

  setSound(name: string, kind: string): void {
    const html = `<small>${esc(kind)}</small><span>${esc(name)}</span>${ICONS.down}`;
    if (this.soundBtn.innerHTML !== html) this.soundBtn.innerHTML = html;
  }

  /** Track buttons: a wave for a synth track, a dot for drums; the selected one lit. */
  setTracks(drums: boolean[], current: number): void {
    this.trackButtons.forEach((b, i) => {
      const kind = drums[i] ? 'drums' : 'synth';
      if (b.dataset.kind !== kind) {
        b.dataset.kind = kind;
        b.innerHTML = `${drums[i] ? ICONS.trackDrum : ICONS.trackSynth}<span class="t-num">${i + 1}</span>`;
        b.setAttribute('aria-label', `Track ${i + 1} (${drums[i] ? 'drums' : 'synth'})`);
      }
      b.classList.toggle('on', i === current);
    });
  }

  setBpm(bpm: number): void {
    const html = `${bpm}<small>BPM</small>`;
    if (this.bpmBtn.innerHTML !== html) this.bpmBtn.innerHTML = html;
  }

  setPos(text: string, live: boolean): void {
    const html = `<small>BAR</small>${text}`;
    if (this.pos.innerHTML !== html) this.pos.innerHTML = html;
    this.pos.classList.toggle('live', live);
  }

  // ---------- over the screen ----------

  openOverlay(el: HTMLElement): void {
    if (!el.parentElement) this.root.appendChild(el);
    this.overlay?.classList.remove('open');
    requestAnimationFrame(() => el.classList.add('open'));
    this.overlay = el;
  }

  closeOverlay(): boolean {
    if (!this.overlay) return false;
    this.overlay.classList.remove('open');
    this.overlay = null;
    return true;
  }

  toast(text: string, ms = 1600): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  get dialogOpen(): boolean { return !!this.dialogEl; }

  /** A small dialog: a question, an optional text field or custom body, and buttons. */
  dialog(o: DialogOptions): Promise<DialogResult> {
    this.closeDialog(null);
    const wrap = h('div', 'dialog');
    const box = h('div', 'dialog-box');
    box.setAttribute('role', 'dialog');
    box.appendChild(h('div', 'dialog-title', esc(o.title)));
    if (o.text) box.appendChild(h('div', 'dialog-text', esc(o.text)));
    let input: HTMLInputElement | null = null;
    if (o.input != null || o.body) {
      const body = h('div', 'dialog-body');
      if (o.input != null) {
        input = h('input', 'dialog-input');
        input.value = o.input;
        input.maxLength = 24;
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.setAttribute('aria-label', o.title);
        body.appendChild(input);
      }
      if (o.body) body.appendChild(o.body);
      box.appendChild(body);
    }
    const row = h('div', 'dialog-buttons');
    for (const b of o.buttons) {
      row.appendChild(button(`btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`, esc(b.label), () => this.closeDialog({ key: b.key, value: input?.value })));
    }
    box.appendChild(row);
    wrap.appendChild(box);
    wrap.addEventListener('pointerdown', e => { if (e.target === wrap) this.closeDialog(null); });
    this.root.appendChild(wrap);
    this.dialogEl = wrap;
    if (input) {
      const field = input;
      field.addEventListener('keydown', e => {
        e.stopPropagation(); // typing a name must never play notes
        if (e.key === 'Enter') this.closeDialog({ key: o.buttons.find(b => b.primary)?.key ?? 'ok', value: field.value });
        if (e.key === 'Escape') this.closeDialog(null);
      });
      field.focus();
      field.select();
    }
    return new Promise(res => { this.dialogDone = res; });
  }

  closeDialog(r: DialogResult): void {
    if (!this.dialogEl) return;
    this.dialogEl.remove();
    this.dialogEl = null;
    const done = this.dialogDone;
    this.dialogDone = null;
    done?.(r);
  }
}
