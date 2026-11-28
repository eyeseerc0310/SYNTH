// settings.ts — the SETTINGS page. Each row appears when the feature it
// controls exists; metronome, count-in, quantise and songs join later.

import { button, h } from '../dom';
import { toggle, type Control } from '../controls';
import type { Midi } from '../../input/midi';

export interface SettingsDeps {
  midi: Midi;
  letters: { get(): boolean; set(on: boolean): void };
  perf: { get(): boolean; set(on: boolean): void };
}

export function settingsPage(d: SettingsDeps): { el: HTMLElement; controls: Control[] } {
  const controls: Control[] = [];
  const el = h('div');
  const list = h('div', 'settings');
  const row = (label: string, ...right: HTMLElement[]) => {
    const r = h('div', 'set-row', `<span class="set-label">${label}</span>`);
    const box = h('div', 'set-ctl');
    box.append(...right);
    r.appendChild(box);
    list.appendChild(r);
  };

  // MIDI device: tap to step through the connected keyboards
  const midiBtn = button('btn value', '', () => {
    const m = d.midi;
    if (!m.supported) return;
    m.init();
    const ids = ['all', ...m.inputs().map(i => i.id)];
    m.select(ids[(ids.indexOf(m.device) + 1) % ids.length]);
  }, 'MIDI device');
  controls.push({
    el: midiBtn,
    update: () => {
      const m = d.midi;
      midiBtn.textContent = !m.supported ? 'Needs Chrome or Edge'
        : m.status === 'denied' ? 'Blocked by the browser'
        : m.device === 'all' ? (m.inputs().length ? `All (${m.inputs().length})` : 'None found')
        : m.inputs().find(i => i.id === m.device)?.name ?? 'All';
    },
  });
  row('MIDI device', midiBtn);
  const letters = toggle({ label: 'Key letters', states: ['Hide', 'Show'], get: d.letters.get, set: d.letters.set });
  const perf = toggle({ label: 'Performance mode', states: ['Off', 'On'], get: d.perf.get, set: d.perf.set });
  controls.push(letters, perf);
  row('Key letters', letters.el);
  row('Performance mode <small>simpler scope for slower computers</small>', perf.el);
  el.append(list, h('p', 'set-foot', 'Metronome, count-in, quantise and songs arrive with the sequencer.'));
  d.midi.addEventListener('change', () => controls.forEach(c => c.update()));
  return { el, controls };
}
