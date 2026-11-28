// ARP — the pattern as a row of blocks (height = pitch). The block playing
// now lights up exactly when its note sounds; four dots blink on the beat.

import { line, text, alpha } from '../draw.js';
import { ARP_MODES, ARP_RATES } from '../../params.js';

export function draw(g, s) {
  const { w, h, p, col, audioT } = s;
  const seq = s.arp.sequence();
  const on = p.arpOn === 1;
  const cur = s.arp.current(audioT);

  const top = 18, bottom = h - 6;
  const n = Math.max(seq.length, 8);
  const gap = 3;
  const bw = Math.min(26, (w - 8 - gap * (n - 1)) / n);
  const x0 = (w - (bw * n + gap * (n - 1))) / 2;
  const lo = seq.length ? Math.min(...seq) : 0;
  const hi = seq.length ? Math.max(...seq) : 1;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (bw + gap);
    const has = i < seq.length;
    const f = has ? (hi === lo ? 0.5 : (seq[i] - lo) / (hi - lo)) : 0.15;
    const bh = 8 + f * (bottom - top - 8);
    const lit = on && cur && has && cur.index === i && cur.len === seq.length && audioT - cur.t < 0.25;
    if (lit) {
      g.fillStyle = col.mustard;
      if (s.glow) { g.shadowColor = col.mustard; g.shadowBlur = 14; }
      g.fillRect(x, bottom - bh, bw, bh);
      g.shadowBlur = 0;
    } else {
      g.fillStyle = alpha(has ? col.orange : col.cream, has ? 0.22 : 0.06);
      g.fillRect(x, bottom - bh, bw, bh);
      line(g, s, alpha(has ? col.orange : col.cream, has ? 0.8 : 0.2), 1, has ? 3 : 0);
      g.strokeRect(x + 0.5, bottom - bh + 0.5, bw - 1, bh - 1);
      g.shadowBlur = 0;
    }
  }

  // beat lights
  const beat = (audioT * p.bpm) / 60;
  for (let i = 0; i < 4; i++) {
    const active = on && s.arp.running && Math.floor(beat) % 4 === i;
    g.fillStyle = active ? col.rose : alpha(col.cream, 0.2);
    g.beginPath(); g.arc(w - 62 + i * 9, 8, 2.5, 0, Math.PI * 2); g.fill();
  }

  const label = on ? `ARP ${ARP_MODES[p.arpMode]} ${ARP_RATES[p.arpRate][0]} x${p.arpOct}` : 'ARP OFF - PRESS ARP';
  text(g, s, label, 4, 10, { color: on ? col.mustard : alpha(col.cream, 0.5) });
  if (on && !seq.length) text(g, s, p.arpLatch ? 'LATCH ON - PLAY A CHORD' : 'HOLD SOME KEYS', w / 2, h / 2, { align: 'center', color: alpha(col.cream, 0.6) });
}
