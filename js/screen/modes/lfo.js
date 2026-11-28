// LFO — a planet orbiting a star. Speed = rate, orbit size = depth.
// The shape changes how it moves: smooth (sine), rocking (triangle),
// snapping back (saw), jumping between two points (square), or hopping at
// random (sample & hold). The other LFO orbits faintly in the background.

import { line, text, alpha, shapeAt } from '../draw.js';
import { LFO_SHAPES, LFO_TARGETS } from '../../params.js';

const trails = [[], []];

function planetPos(l, cx, cy, rx, ry) {
  const shape = l.key('Shape');
  let a;
  if (shape === 0) a = l.phase;
  else if (shape === 1) a = (shapeAt(1, l.phase) + 1) / 4;      // rocks back and forth
  else if (shape === 2) a = l.phase;                              // ramps, then snaps
  else if (shape === 3) a = l.phase < 0.5 ? 0.12 : 0.62;          // two stations
  else a = (l.shValue + 1) / 2;                                   // random hops
  a = a * Math.PI * 2 - Math.PI / 2;
  return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
}

export function draw(g, s) {
  const { w, h, p, col, t } = s;
  const sel = p.lfoSel;
  const cx = w * 0.42, cy = h * 0.52;

  // star field backdrop
  g.fillStyle = alpha(col.cream, 0.35);
  for (let i = 0; i < 30; i++) {
    const x = (i * 97.3) % w, y = (i * 53.7) % h;
    const tw = 0.5 + 0.5 * Math.sin(t * 2 + i);
    g.fillRect(x, y, tw + 0.4, tw + 0.4);
  }

  // the star
  const rad = 6 + s.level * 5;
  const sg = g.createRadialGradient(cx, cy, 0, cx, cy, rad * 3);
  sg.addColorStop(0, col.cream); sg.addColorStop(0.25, col.mustard);
  sg.addColorStop(0.6, alpha(col.orange, 0.35)); sg.addColorStop(1, alpha(col.orange, 0));
  g.fillStyle = sg;
  g.beginPath(); g.arc(cx, cy, rad * 3, 0, Math.PI * 2); g.fill();
  line(g, s, alpha(col.mustard, 0.6), 1, 3);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + t * 0.2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * rad * 1.4, cy + Math.sin(a) * rad * 1.4);
    g.lineTo(cx + Math.cos(a) * rad * 2.2, cy + Math.sin(a) * rad * 2.2);
    g.stroke();
  }

  // both orbits; the selected LFO on top
  for (const idx of [1 - sel, sel]) {
    const l = s.lfos[idx];
    const active = idx === sel;
    const depth = l.key('Depth');
    const rx = 22 + depth * (w * 0.4);
    const ry = rx * 0.32;
    const c = idx === 0 ? col.teal : col.rose;
    g.save();
    g.translate(cx, cy); g.rotate(-0.16); g.translate(-cx, -cy);
    line(g, s, alpha(c, active ? 0.6 : 0.18), 1, active ? 4 : 0);
    g.setLineDash(active ? [] : [2, 4]);
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    const [px, py] = planetPos(l, cx, cy, rx, ry);
    const tr = trails[idx];
    tr.push([px, py]);
    if (tr.length > 14) tr.shift();
    if (active) {
      tr.forEach(([x, y], i) => {
        g.fillStyle = alpha(c, (i / tr.length) * 0.4);
        g.beginPath(); g.arc(x, y, 1.5 + i * 0.12, 0, Math.PI * 2); g.fill();
      });
    }
    g.fillStyle = active ? c : alpha(c, 0.35);
    if (s.glow && active) { g.shadowColor = c; g.shadowBlur = 10; }
    g.beginPath(); g.arc(px, py, active ? 4.5 : 3, 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0;
    if (active) {
      // a ring around the planet
      line(g, s, alpha(col.cream, 0.7), 0.8, 0);
      g.beginPath(); g.ellipse(px, py, 7.5, 2.2, -0.3, 0, Math.PI * 2); g.stroke();
    }
    g.restore();
  }

  const l = s.lfos[sel];
  const c = sel === 0 ? col.teal : col.rose;
  text(g, s, `LFO ${sel + 1}`, 4, 10, { color: c });
  text(g, s, `${LFO_SHAPES[l.key('Shape')]} > ${LFO_TARGETS[l.key('Target')]}`, w - 26, 10, { color: c, align: 'right' });
  // tiny live wave readout
  line(g, s, alpha(c, 0.8), 1, 0);
  g.beginPath();
  for (let i = 0; i <= 40; i++) {
    const ph = i / 40;
    const shape = l.key('Shape');
    // random: a fixed pseudo-random staircase, just to show the idea
    const v = shape === 4 ? (Math.abs(Math.sin(Math.floor(ph * 6) * 12.9898) * 43758.5453) % 1) * 2 - 1 : shapeAt(shape, ph);
    const x = w - 48 + i, y = h - 10 - v * 6;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
  g.fillStyle = c;
  g.fillRect(w - 48 + l.phase * 40 - 0.5, h - 18, 1, 16);
}
