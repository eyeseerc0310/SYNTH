// tempo.ts — the BPM dialog: a slider, − / +, and tap tempo.

import { button, h } from './dom';
import { slider } from './controls';
import type { Screen } from './screen';

export async function tempoDialog(screen: Screen, get: () => number, set: (bpm: number) => void): Promise<void> {
  const body = h('div', 'tempo');
  const s = slider({
    label: 'Tempo',
    get: () => (get() - 40) / 200,
    set: n => set(Math.round(40 + n * 200)),
    format: () => `${get()} BPM`,
    reset: () => set(110),
  });
  const big = h('div', 'tempo-big');
  const refresh = () => { big.innerHTML = `${get()}<small>BPM</small>`; s.update(); };
  let taps: number[] = [];
  const row = h('div', 'tempo-row');
  row.append(
    button('btn', '−', () => { set(Math.max(40, get() - 1)); refresh(); }, 'Slower'),
    button('btn', '+', () => { set(Math.min(240, get() + 1)); refresh(); }, 'Faster'),
    button('btn primary tap', 'TAP', () => {
      // average the gaps between the last few taps
      const now = performance.now();
      taps = taps.filter(t => now - t < 2500);
      taps.push(now);
      if (taps.length >= 2) {
        const gaps = taps.slice(1).map((t, i) => t - taps[i]);
        set(Math.round(Math.min(240, Math.max(40, 60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)))));
        refresh();
      }
    }, 'Tap tempo'),
  );
  s.el.addEventListener('pointermove', refresh);
  s.el.addEventListener('pointerdown', refresh);
  body.append(big, s.el, row);
  refresh();
  await screen.dialog({ title: 'Tempo', body, buttons: [{ key: 'ok', label: 'Done', primary: true }] });
}
