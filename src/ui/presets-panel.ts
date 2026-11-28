// presets-panel.ts — opens over the screen when you tap the sound name.
// Categories at the top, a scrollable list (the only scrolling in the app),
// tap a sound to load it and hear it straight away; save the current sound.

import { button, esc, h } from './dom';
import { ICONS } from './icons';
import { CATEGORIES, PRESETS, type Category, type Preset } from '../audio/presets';
import { local } from '../state';

const USER_KEY = 'orbit.userPresets';

export class PresetsPanel {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private chips: HTMLButtonElement[] = [];
  private cat: Category | 'All' = 'All';
  user: Preset[] = local.get<Preset[]>(USER_KEY, []).filter(p => p && typeof p.name === 'string' && p.params);

  constructor(
    private current: () => string,
    private onPick: (p: Preset) => void,
    private onSave: () => void,
    onClose: () => void,
  ) {
    this.el = h('div', 'overlay presets');
    const head = h('div', 'ov-head');
    head.append(button('icon-btn', ICONS.close, onClose, 'Close'), h('span', 'ov-title', 'Synth sounds'));
    const chips = h('div', 'chips');
    for (const c of ['All', ...CATEGORIES, 'User'] as const) {
      const b = button('chip', c.toUpperCase(), () => { this.cat = c; this.render(); });
      b.dataset.cat = c;
      chips.appendChild(b);
      this.chips.push(b);
    }
    this.list = h('div', 'list');
    const foot = h('div', 'ov-foot');
    foot.append(button('btn', 'Save current as preset', () => this.onSave()));
    this.el.append(head, chips, this.list, foot);
  }

  all(): Preset[] { return [...PRESETS, ...this.user.map(p => ({ ...p, category: 'User' as const }))]; }

  render(): void {
    for (const b of this.chips) b.classList.toggle('on', b.dataset.cat === this.cat);
    const items = this.all().filter(p => this.cat === 'All' || p.category === this.cat);
    const cur = this.current();
    this.list.replaceChildren(...items.map(p => {
      const r = button(`row${p.name === cur ? ' on' : ''}`, `<span>${esc(p.name)}</span><small>${esc(p.category.toUpperCase())}</small>`, () => this.onPick(p));
      return r;
    }));
    if (!items.length) this.list.appendChild(h('div', 'empty', 'Nothing here yet — save a sound to fill this list.'));
  }

  saveUser(p: Preset): void {
    const i = this.user.findIndex(u => u.name === p.name);
    if (i >= 0) this.user[i] = p; else this.user.push(p);
    local.set(USER_KEY, this.user);
    this.render();
  }
}
