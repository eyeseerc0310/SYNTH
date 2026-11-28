// FILTER — a striped 70s sunset. The sun's height is the cutoff (including
// what the filter envelope and LFO are doing right now), the ripples on the
// water are the resonance, and DRIVE makes the horizon shimmer with heat.
// The little curve in the corner is the filter's real frequency response.

import { line, text, alpha, clamp } from '../draw.js';
import { PARAMS, toNorm, FILTER_NODE_TYPES } from '../../params.js';

const OCTAVES = Math.log2(PARAMS.cutoff.max / PARAMS.cutoff.min);
let probe = null;
const fr = new Float32Array(48);
const mag = new Float32Array(48);
const ph = new Float32Array(48);
for (let i = 0; i < 48; i++) fr[i] = 30 * Math.pow(18000 / 30, i / 47);

export function draw(g, s) {
  const { w, h, p, col, t } = s;
  const horizon = h * 0.6;

  // Effective cutoff: knob + newest voice's filter envelope + filter LFOs.
  let cents = 0;
  const v = s.newestVoice;
  if (v) cents += v.fltEnv.valueAt(s.audioT);
  for (const l of s.lfos) if (l.target === 'FILTER') cents += Math.sin(l.phase * Math.PI * 2) * l.key('Depth') * 3600;
  const n = clamp(toNorm(PARAMS.cutoff, p.cutoff) + cents / 1200 / OCTAVES);

  // sky: faint horizontal bands
  for (let i = 0; i < 6; i++) {
    g.fillStyle = alpha(col.orange, 0.03 + i * 0.012);
    g.fillRect(0, horizon - (6 - i) * 9, w, 9);
  }

  // the sun
  const R = 30;
  const cx = w * 0.5;
  const cy = horizon + R * 0.75 - n * (horizon + R * 0.75 - R - 6);
  g.save();
  g.beginPath(); g.rect(0, 0, w, horizon); g.clip();
  const grad = g.createLinearGradient(0, cy - R, 0, cy + R);
  grad.addColorStop(0, col.mustard);
  grad.addColorStop(0.55, col.orange);
  grad.addColorStop(1, col.rose);
  g.fillStyle = grad;
  if (s.glow) { g.shadowColor = col.orange; g.shadowBlur = 14 + s.level * 20; }
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0;
  // stripes cut through the lower half
  g.fillStyle = s.col.bg;
  for (let k = 0; k < 5; k++) {
    const y = cy + R * (0.12 + k * 0.19);
    g.fillRect(cx - R - 2, y, R * 2 + 4, 1 + k * 0.9);
  }
  g.restore();

  // horizon (shimmers with drive)
  line(g, s, col.cream, 1, 5);
  g.beginPath();
  for (let x = 0; x <= w; x += 3) {
    const y = horizon + Math.sin(x * 0.2 + t * 9) * p.drive * 1.6;
    x ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();

  // water ripples = resonance
  const r = Math.pow(p.resonance, 1.3);
  for (let j = 0; j < 7; j++) {
    const y = horizon + 5 + j * j * 0.95 + j * 2;
    if (y > h - 1) break;
    const amp = r * (0.8 + j * 0.7);
    line(g, s, alpha(col.teal, 0.85 - j * 0.08), 1, 3);
    g.beginPath();
    for (let x = 0; x <= w; x += 3) {
      const yy = y + Math.sin(x * (0.09 - j * 0.006) + t * (1.5 + j * 0.3) + j) * amp;
      x ? g.lineTo(x, yy) : g.moveTo(x, yy);
    }
    g.stroke();
    // reflection of the sun, shorter as it sinks
    const len = Math.max(0, (R * 1.4 - j * 3) * (0.3 + n * 0.7));
    line(g, s, alpha(col.orange, 0.9 - j * 0.1), 1.6, 4);
    g.beginPath(); g.moveTo(cx - len / 2, y + 1); g.lineTo(cx + len / 2, y + 1); g.stroke();
  }
  g.shadowBlur = 0;

  // frequency response, top right
  if (s.ctx) {
    if (!probe) probe = s.ctx.createBiquadFilter();
    probe.type = FILTER_NODE_TYPES[p.filterType];
    probe.frequency.value = p.cutoff;
    const rr = p.resonance;
    probe.Q.value = p.filterType === 2 ? 0.7 + rr * rr * 14 : rr * rr * 22;
    probe.getFrequencyResponse(fr, mag, ph);
    const bx = w - 104, by = 4, bw = 72, bh = 26;
    g.strokeStyle = alpha(col.cream, 0.2); g.lineWidth = 1;
    g.strokeRect(bx, by, bw, bh);
    line(g, s, col.avocado, 1.2, 4);
    g.beginPath();
    for (let i = 0; i < 48; i++) {
      const db = 20 * Math.log10(Math.max(1e-4, mag[i]));
      const y = by + bh * 0.4 - clamp(db, -30, 24) * (bh / 54);
      const x = bx + (i / 47) * bw;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    g.shadowBlur = 0;
  }
  text(g, s, ['LOW PASS', 'HIGH PASS', 'BAND PASS'][p.filterType], 4, 10, { color: col.avocado });
}
