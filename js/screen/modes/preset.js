// PRESET — category tabs and a scrolling list of sounds.

import { line, text, alpha } from '../draw.js';
import { CATEGORIES } from '../../presets.js';

export function draw(g, s) {
  const { w, h, col } = s;
  const pr = s.presets;

  // category tabs
  let x = 4;
  CATEGORIES.forEach((c, i) => {
    const active = i === pr.category;
    g.font = '8px "Silkscreen", monospace';
    const tw = g.measureText(c).width + 8;
    if (active) {
      g.fillStyle = col.rose;
      g.fillRect(x, 2, tw, 11);
      text(g, s, c, x + 4, 10.5, { color: s.col.bg, blur: 0 });
    } else {
      text(g, s, c, x + 4, 10.5, { color: alpha(col.cream, 0.45), blur: 0 });
    }
    x += tw + 2;
  });

  const list = pr.list();
  const rows = 5;
  const rowH = (h - 20) / rows;
  const sel = pr.index;
  const first = Math.max(0, Math.min(sel - 2, list.length - rows));
  for (let r = 0; r < rows; r++) {
    const i = first + r;
    const item = list[i];
    if (!item) break;
    const y = 18 + r * rowH;
    const active = i === sel;
    if (active) {
      g.fillStyle = alpha(col.orange, 0.2);
      g.fillRect(2, y, w - 4, rowH - 2);
      line(g, s, col.orange, 1, 6);
      g.strokeRect(2.5, y + 0.5, w - 5, rowH - 3);
      g.shadowBlur = 0;
    }
    text(g, s, String(i + 1).padStart(2, '0'), 8, y + rowH * 0.68, { color: alpha(col.cream, 0.4) });
    text(g, s, item.name.toUpperCase(), 28, y + rowH * 0.68, { color: active ? col.cream : alpha(col.cream, 0.7), size: 9 });
    text(g, s, item.category, w - 8, y + rowH * 0.68, { color: alpha(col.mustard, active ? 0.9 : 0.4), align: 'right' });
  }
  if (!list.length) text(g, s, 'NO PRESETS HERE YET - SAVE ONE', w / 2, h / 2 + 6, { align: 'center', color: alpha(col.cream, 0.6) });
}
