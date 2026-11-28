// ENV — the ADSR envelope as a mountain range. Each held note is a dot
// travelling along the ridge: up the attack, down the decay, along the
// sustain plateau, and down the release once you let go.

import { line, text, alpha } from '../draw.js';
import { PARAMS, toNorm } from '../../params.js';

export function draw(g, s) {
  const { w, h, p, col, audioT } = s;
  const isAmp = p.envSel === 0;
  const k = isAmp ? 'amp' : 'filt';
  const A = p[k + 'A'], D = p[k + 'D'], S = p[k + 'S'], R = p[k + 'R'];
  const c = isAmp ? col.rose : col.mustard;

  // Segment widths: proportional to the knob positions, so even short stages are visible.
  const wa = 0.05 + toNorm(PARAMS.ampA, A) * 0.3;
  const wd = 0.05 + toNorm(PARAMS.ampD, D) * 0.3;
  const ws = 0.3;
  const wr = 0.05 + toNorm(PARAMS.ampR, R) * 0.3;
  const total = wa + wd + ws + wr;
  const left = 6, right = w - 6, span = right - left;
  const top = 16, bottom = h - 4;
  const X = f => left + (f / total) * span;
  const Y = v => bottom - v * (bottom - top);
  const pts = [
    [X(0), Y(0)], [X(wa), Y(1)], [X(wa + wd), Y(S)], [X(wa + wd + ws), Y(S)], [X(total), Y(0)],
  ];

  // the ridge behind: a softer echo of the shape
  g.fillStyle = alpha(col.teal, 0.18);
  g.beginPath();
  g.moveTo(left, bottom);
  pts.forEach(([x, y], i) => g.lineTo(x + 18, Math.min(bottom, y + 14 + (i % 2) * 6)));
  g.lineTo(right, bottom);
  g.fill();

  // main range, filled with 70s stripes
  g.save();
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts) g.lineTo(x, y);
  g.closePath();
  g.clip();
  for (let y = top; y < bottom; y += 5) {
    g.fillStyle = alpha(c, 0.08 + ((y - top) / (bottom - top)) * 0.25);
    g.fillRect(0, y, w, 2.5);
  }
  g.restore();
  line(g, s, c, 1.6, 7);
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
  // snow caps
  line(g, s, col.cream, 1.2, 4);
  g.beginPath(); g.moveTo(pts[1][0] - 5, pts[1][1] + 8); g.lineTo(pts[1][0], pts[1][1]); g.lineTo(pts[1][0] + 4, pts[1][1] + 7); g.stroke();
  g.shadowBlur = 0;

  // a dot per sounding voice
  for (const v of s.voices) {
    if (v.dead || audioT < v.t0) continue;
    const el = audioT - v.t0;
    let x, y;
    if (v.relT != null && audioT >= v.relT) {
      const f = Math.min(1, (audioT - v.relT) / R);
      const lvl = isAmp ? v.ampEnv.valueAt(audioT) / Math.max(0.001, v.peak) : S * (1 - f);
      x = X(wa + wd + ws + wr * f); y = Y(Math.max(0, Math.min(1, lvl)));
      if (f >= 1) continue;
    } else if (el < A) {
      const f = el / A; x = X(wa * f); y = Y(f);
    } else if (el < A + D) {
      const f = (el - A) / D; x = X(wa + wd * f);
      y = Y(S + (1 - S) * Math.exp(-f * 4));
    } else {
      const f = Math.min(1, (el - A - D) / 3); x = X(wa + wd + ws * f); y = Y(S);
    }
    g.fillStyle = col.cream;
    if (s.glow) { g.shadowColor = c; g.shadowBlur = 10; }
    g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0;
  }

  text(g, s, isAmp ? 'AMP ENVELOPE' : 'FILTER ENVELOPE', 4, 10, { color: c });
  const labels = ['A', 'D', 'S', 'R'];
  const centers = [wa / 2, wa + wd / 2, wa + wd + ws / 2, wa + wd + ws + wr / 2];
  centers.forEach((f, i) => text(g, s, labels[i], X(f), bottom - 3, { color: alpha(col.cream, 0.55), size: 8, align: 'center' }));
}
