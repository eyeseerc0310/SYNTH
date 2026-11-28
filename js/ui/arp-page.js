// arp-page.js — the ARP page on the main screen.
//
//   PATTERN  Up · Down · Up-Down · Random · As played · Chord   (+ on/off)
//            a row of step lights that follows the arp in time
//   TIMING   Rate 1/4 … 1/32 (synced to the BPM) · Octaves · Gate · Swing

import { h, card, cols, stepper, onoff } from './controls.js';
import { ARP_RATES } from '../params.js';

const PATTERNS = [
  { label: 'Up' }, { label: 'Down' }, { label: 'Up-Dn', title: 'Up and down' },
  { label: 'Rand', title: 'Random' }, { label: 'Played', title: 'As played' }, { label: 'Chord' },
];
const STEPS = 16;

export function arpPage(sui, arp, engineNow) {
  const st = sui.store;
  const lights = h('div', 'arp-lights');
  const cells = Array.from({ length: STEPS }, () => lights.appendChild(h('i', 'arp-light')));
  const hint = h('span', 'arp-hint');

  const pattern = card('Pattern', [
    sui.seg(PATTERNS, () => sui.p.arpMode, i => st.set('arpMode', i)),
    (() => { const r = h('div', 'arp-row'); r.append(lights, hint); return r; })(),
  ], { right: sui.add(onoff({ label: 'On', get: () => sui.p.arpOn === 1, set: on => st.set('arpOn', on ? 1 : 0) })) });

  const timing = card('Timing', [
    sui.seg(ARP_RATES.map(r => ({ label: r[0] })), () => sui.p.arpRate, i => st.set('arpRate', i)),
    cols(
      sui.add(stepper({ label: 'Oct', min: 1, max: 4, get: () => sui.p.arpOct, set: v => st.set('arpOct', v) })),
      sui.ps('Gate', 'arpGate', v => `${Math.round(v * 100)}%`),
      sui.ps('Swing', 'arpSwing', v => (v < 0.005 ? 'off' : `${Math.round(50 + v * 25)}%`)),
    ),
  ], { cls: 'arp-timing' });

  // the lights follow the audio clock, so they match what you hear
  let lastLit = -1, lastLen = -1, lastHint = '';
  const frame = () => {
    const len = Math.min(STEPS, arp.length());
    const cur = sui.p.arpOn ? arp.current(engineNow()) : null;
    const lit = cur ? cur.index % STEPS : -1;
    if (len !== lastLen) {
      cells.forEach((c, i) => c.classList.toggle('used', i < len));
      lastLen = len;
    }
    if (lit !== lastLit) {
      cells.forEach((c, i) => c.classList.toggle('on', i === lit));
      lastLit = lit;
    }
    const text = !sui.p.arpOn ? 'Off — press ARP' : len ? `${len} step${len > 1 ? 's' : ''}` : sui.p.arpLatch ? 'Play a chord' : 'Hold some keys';
    if (text !== lastHint) { hint.textContent = text; lastHint = text; }
  };
  return { elements: [pattern, timing], frame };
}
