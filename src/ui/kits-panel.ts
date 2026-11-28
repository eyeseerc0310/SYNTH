// kits-panel.ts — opens over the screen when you tap the sound name on a drum
// track: the kits (tap one to load it and hear a short beat) and your own
// saved kits (a kit plus your pad changes).

import { button, esc, h } from './dom';
import { ICONS } from './icons';
import { KITS } from '../audio/kits';
import type { PadTweak } from '../audio/kit-store';
import { local } from '../state';

const USER_KEY = 'orbit.userKits';

export interface KitPreset { name: string; kit: string; about?: string; tweaks?: PadTweak[]; user?: boolean }

export class KitsPanel {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private chips: HTMLButtonElement[] = [];
  private filter: 'All' | 'User' = 'All';
  user: KitPreset[] = local.get<KitPreset[]>(USER_KEY, []).filter(k => k && typeof k.name === 'string' && typeof k.kit === 'string');

  constructor(
    private current: () => string,
    private onPick: (k: KitPreset) => void,
    private onSave: () => void,
    onClose: () => void,
  ) {
    this.el = h('div', 'overlay presets kits');
    const head = h('div', 'ov-head');
    head.append(button('icon-btn', ICONS.close, onClose, 'Close'), h('span', 'ov-title', 'Drum kits'));
    const chips = h('div', 'chips');
    for (const c of ['All', 'User'] as const) {
      const b = button('chip', c.toUpperCase(), () => { this.filter = c; this.render(); });
      b.dataset.cat = c;
      chips.appendChild(b);
      this.chips.push(b);
    }
    this.list = h('div', 'list');
    const foot = h('div', 'ov-foot');
    foot.append(button('btn', 'Save current as kit', () => this.onSave()));
    this.el.append(head, chips, this.list, foot);
  }

  all(): KitPreset[] {
    return [...KITS.map(k => ({ name: k.name, kit: k.name, about: k.about })), ...this.user.map(k => ({ ...k, user: true }))];
  }

  render(): void {
    for (const b of this.chips) b.classList.toggle('on', b.dataset.cat === this.filter);
    const items = this.all().filter(k => this.filter === 'All' || k.user);
    const cur = this.current();
    this.list.replaceChildren(...items.map(k => button(
      `row${k.name === cur ? ' on' : ''}`,
      `<span>${esc(k.name)}</span><em>${esc(k.user ? `Based on ${k.kit}` : k.about ?? '')}</em><small>${k.user ? 'USER' : 'KIT'}</small>`,
      () => this.onPick(k),
    )));
    if (!items.length) this.list.appendChild(h('div', 'empty', 'Nothing here yet — save a kit to fill this list.'));
  }

  saveUser(k: KitPreset): void {
    const entry = { name: k.name, kit: k.kit, tweaks: k.tweaks };
    const i = this.user.findIndex(u => u.name === k.name);
    if (i >= 0) this.user[i] = entry; else this.user.push(entry);
    local.set(USER_KEY, this.user);
    this.render();
  }
}
