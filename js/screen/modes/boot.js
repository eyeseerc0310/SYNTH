// BOOT — power-on animation: a striped sun rises, the name types in, a
// line sweeps across. About 1.8 seconds.

import { line, text, alpha, ease, clamp } from '../draw.js';

export const BOOT_TIME = 1.8;

export function draw(g, s, k, name) {
  const { w, h, col } = s;
  const fullH = s.fullH;
  // sweep line
  const sweep = ease(clamp(k / 0.35));
  line(g, s, col.cream, 1, 8);
  g.beginPath(); g.moveTo(w * (0.5 - sweep / 2), fullH / 2); g.lineTo(w * (0.5 + sweep / 2), fullH / 2); g.stroke();
  g.shadowBlur = 0;

  // the sun rises out of the line
  const rise = ease(clamp((k - 0.2) / 0.45));
  if (rise > 0) {
    const R = 22, cx = w / 2, cy = fullH / 2 + R - rise * R * 1.2;
    g.save();
    g.beginPath(); g.rect(0, 0, w, fullH / 2); g.clip();
    const grad = g.createLinearGradient(0, cy - R, 0, cy + R);
    grad.addColorStop(0, col.mustard); grad.addColorStop(0.55, col.orange); grad.addColorStop(1, col.rose);
    g.fillStyle = grad;
    if (s.glow) { g.shadowColor = col.orange; g.shadowBlur = 16; }
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0;
    g.fillStyle = col.bg;
    for (let i = 0; i < 4; i++) g.fillRect(cx - R, cy + R * (0.1 + i * 0.22), R * 2, 1 + i);
    g.restore();
  }

  // name types in
  const typed = Math.floor(clamp((k - 0.45) / 0.3) * name.length);
  if (typed > 0) text(g, s, name.slice(0, typed), w / 2, fullH / 2 + 22, { align: 'center', size: 14, color: col.cream, blur: 8 });
  if (k > 0.8) text(g, s, 'POCKET SYNTHESIZER', w / 2, fullH / 2 + 36, { align: 'center', size: 8, color: alpha(col.mustard, clamp((k - 0.8) / 0.15)) });
}
