// sound.ts — the SOUND page (synth track).
//
//   [ Wave ]   [ Tone ]     [ Wobble ]
//   [ Fade in ][ Fade out ] [ Space ]
//   [ Arp on/off · pattern · speed                ]
//
// Six simple controls; presets set everything else. Each maps onto the
// engine's parameters:
//   Wave     → both oscillators' waveform
//   Tone     → filter cutoff (brightness)
//   Wobble   → LFO amount (what it wobbles comes from the preset)
//   Fade in  → amp attack      Fade out → amp release
//   Space    → reverb + delay together (keeps the preset's balance)

import { choice, slider, tile, toggle, type Control } from '../controls';
import { h } from '../dom';
import { ICONS } from '../icons';
import { ARP_MODES, ARP_RATES, DEFS, fmtHz, fmtPct, fmtTime, fromNorm, toNorm, type ParamId } from '../../audio/params';
import type { SoundStore } from '../../audio/store';

/** `st` returns the selected track's sound (the page follows track changes). */
export function soundPage(st: () => SoundStore): { el: HTMLElement; controls: Control[] } {
  const p = () => st().p;
  const controls: Control[] = [];
  const add = <T extends Control>(c: T) => { controls.push(c); return c; };
  const param = (label: string, id: ParamId, fmt: (v: number) => string) => {
    const s = add(slider({
      label,
      get: () => toNorm(id, p()[id]),
      set: n => st().set(id, fromNorm(id, n)),
      format: () => fmt(p()[id]),
      reset: () => st().set(id, DEFS[id].def),
    }));
    return add(tile(label, () => fmt(p()[id]), s.el));
  };

  const wave = add(choice({
    cls: 'big',
    options: [
      { label: 'Sine', icon: ICONS.sine }, { label: 'Triangle', icon: ICONS.triangle },
      { label: 'Saw', icon: ICONS.saw }, { label: 'Square', icon: ICONS.square },
    ],
    get: () => p().osc1Wave,
    set: i => { st().set('osc1Wave', i); st().set('osc2Wave', i); },
  }));

  // SPACE moves reverb and delay together, by the same amount
  const spaceGet = () => (p().reverb + p().delayMix) / 2;
  const space = add(slider({
    label: 'Space',
    get: spaceGet,
    set: n => {
      const d = n - spaceGet();
      const r = p().reverb, dl = p().delayMix;
      st().set('reverb', r + d);
      st().set('delayMix', dl + d);
    },
    format: () => fmtPct(spaceGet()),
    reset: () => { st().set('reverb', DEFS.reverb.def); st().set('delayMix', DEFS.delayMix.def); },
  }));

  const arpOn = add(toggle({ label: 'ARP', get: () => p().arpOn === 1, set: on => st().set('arpOn', on ? 1 : 0) }));
  const arpMode = add(choice({ options: ARP_MODES.map(m => ({ label: m })), get: () => p().arpMode, set: i => st().set('arpMode', i) }));
  const arpRate = add(choice({ options: ARP_RATES.map(r => ({ label: r[0] })), get: () => p().arpRate, set: i => st().set('arpRate', i) }));

  const grid = h('div', 'tiles sound-grid');
  const arpRow = h('div', 'arp-row');
  arpRow.append(arpOn.el, h('span', 'arp-label', 'Pattern'), arpMode.el, h('span', 'arp-label', 'Speed'), arpRate.el);
  grid.append(
    add(tile('Wave', () => ['Sine', 'Triangle', 'Saw', 'Square'][p().osc1Wave], wave.el)).el,
    param('Tone', 'cutoff', fmtHz).el,
    param('Wobble', 'lfoDepth', fmtPct).el,
    param('Fade in', 'ampA', fmtTime).el,
    param('Fade out', 'ampR', fmtTime).el,
    add(tile('Space', () => fmtPct(spaceGet()), space.el)).el,
    add(tile('Arpeggiator', null, arpRow)).el,
  );
  return { el: grid, controls };
}
