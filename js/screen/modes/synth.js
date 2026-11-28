// SYNTH — the two oscillators drawn as striped 70s vector waves.
// Changing a shape morphs smoothly from the old to the new one; detune
// makes osc 2 slide against osc 1; MIX sets their heights; the sub is a fat
// low wave and noise is a sprinkle of dots.

import { line, text, shapeAt, ease, alpha } from '../draw.js';
import { SHAPES } from '../../params.js';

const morph = [{ from: 2, to: 2, k: 1 }, { from: 2, to: 2, k: 1 }];
let phase = 0;
let slide = 0;

function track(m, shape, dt) {
  if (shape !== m.to) { m.from = m.k < 1 ? m.to : m.to; m.to = shape; m.k = 0; }
  m.k = Math.min(1, m.k + dt * 3.2);
}

function wave(g, s, { y, amp, cycles, ph, m, pw, colors, w }) {
  const k = ease(m.k);
  colors.forEach((c, j) => {
    line(g, s, c, j === 0 ? 1.6 : 1, j === 0 ? 7 : 3);
    g.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const p = (x / w) * cycles + ph;
      const v = shapeAt(m.from, p, pw) * (1 - k) + shapeAt(m.to, p, pw) * k;
      const yy = y - v * amp + j * 3.2;
      x ? g.lineTo(x, yy) : g.moveTo(x, yy);
    }
    g.stroke();
  });
  g.shadowBlur = 0;
}

export function draw(g, s) {
  const { w, h, p, col, dt } = s;
  track(morph[0], p.osc1Shape, dt);
  track(morph[1], p.osc2Shape, dt);
  const playing = s.sounding.size > 0;
  phase += dt * (playing ? 0.6 : 0.15);
  slide += dt * p.detune * 0.03;

  const mix = p.oscMix;
  const lvl1 = Math.cos(mix * Math.PI / 2);
  const lvl2 = Math.sin(mix * Math.PI / 2);
  const ratio = Math.min(8, Math.pow(2, p.osc2Oct - p.osc1Oct + p.osc2Semi / 12));
  const pulse = 1 + s.level * 0.6;
  const laneH = h * 0.2;

  wave(g, s, {
    y: h * 0.3, amp: laneH * (0.2 + lvl1 * 0.8) * pulse, cycles: 2.5, ph: phase,
    m: morph[0], pw: p.pulseWidth, w, colors: [col.orange, alpha(col.mustard, 0.7), alpha(col.rose, 0.5)],
  });
  wave(g, s, {
    y: h * 0.7, amp: laneH * (0.2 + lvl2 * 0.8) * pulse, cycles: 2.5 * ratio, ph: phase * ratio + slide,
    m: morph[1], pw: p.pulseWidth, w, colors: [col.mustard, alpha(col.avocado, 0.8), alpha(col.teal, 0.6)],
  });

  // sub oscillator: a wide square one octave under osc 1
  if (p.sub > 0.01) {
    line(g, s, alpha(col.rose, 0.35 + p.sub * 0.5), 1, 2);
    g.setLineDash([3, 3]);
    g.beginPath();
    for (let x = 0; x <= w; x += 3) {
      const v = shapeAt(3, (x / w) * 1.25 + phase / 2);
      const y = h * 0.5 - v * h * 0.08 * p.sub;
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    g.setLineDash([]);
  }
  // noise: twinkling dots
  if (p.noise > 0.01) {
    g.fillStyle = alpha(col.teal, 0.8);
    const n = Math.round(p.noise * 70);
    for (let i = 0; i < n; i++) g.fillRect(Math.random() * w, Math.random() * h, 1.2, 1.2);
  }

  const o1 = `OSC1 ${SHAPES[p.osc1Shape]}${p.osc1Shape === 3 ? ' ' + Math.round(p.pulseWidth * 100) + '%' : ''}`;
  const o2 = `OSC2 ${SHAPES[p.osc2Shape]} ${p.osc2Oct >= 0 ? '+' : ''}${p.osc2Oct}OCT${p.osc2Semi ? ` ${p.osc2Semi > 0 ? '+' : ''}${p.osc2Semi}ST` : ''}`;
  text(g, s, o1, 4, 10, { color: col.orange, size: 8 });
  text(g, s, o2, 4, h * 0.5 + 6, { color: col.mustard, size: 8 });
}
