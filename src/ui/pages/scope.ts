// scope.ts — the SCOPE page: a large, clean oscilloscope filling the page.
// Tap it to cycle XY · WAVEFORM · SPECTRUM.

import { h } from '../dom';
import { SCOPE_MODES, SCOPE_NAMES, ScopeView, type ScopeMode, type ScopeSource } from '../scope-view';
import { local } from '../../state';

export function scopePage(src: ScopeSource, lowest: () => number | null, perf: () => boolean): { el: HTMLElement; view: ScopeView } {
  const el = h('div');
  const box = h('div', 'scope-box');
  const canvas = h('canvas', 'scope-canvas');
  const label = h('span', 'scope-label');
  const hint = h('span', 'scope-hint', 'TAP TO CHANGE');
  box.append(canvas, label, hint);
  el.appendChild(box);
  const view = new ScopeView(canvas, src, lowest, { perf });
  const show = (m: ScopeMode) => {
    view.setMode(m);
    label.textContent = SCOPE_NAMES[m];
    local.set('orbit.scope', m);
  };
  show(local.get<ScopeMode>('orbit.scope', 'xy'));
  box.addEventListener('click', () => {
    show(SCOPE_MODES[(SCOPE_MODES.indexOf(view.mode) + 1) % SCOPE_MODES.length]);
    hint.remove();
  });
  return { el, view };
}
