// FX — a starfield tunnel. Delay feedback speeds it up, reverb blurs it
// into long trails, tape drive warms the stars orange and makes them jitter,
// and chorus gives each star a ghostly twin.
//
// Trails need a canvas that is NOT cleared every frame, so this mode draws
// into its own offscreen canvas and fades it a little each frame instead.

import { alpha } from '../draw.js';

let off = null, og = null;
const stars = [];
let rings = 0;

function makeStar(z = Math.random()) {
  return { x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: z * 1.2 + 0.05, pz: null };
}

export function draw(g, s) {
  const { w, h, p, col, dt } = s;
  const scale = s.pixelScale;
  if (!off || off.width !== Math.round(w * scale) || off.height !== Math.round(h * scale)) {
    off = document.createElement('canvas');
    off.width = Math.round(w * scale);
    off.height = Math.round(h * scale);
    og = off.getContext('2d');
    og.setTransform(scale, 0, 0, scale, 0, 0);
  }
  const want = s.perf ? 70 : 150;
  while (stars.length < want) stars.push(makeStar());
  stars.length = want;

  // fade the previous frame: more reverb = longer trails
  og.globalCompositeOperation = 'source-over';
  og.fillStyle = `rgba(13,9,7,${0.85 - p.reverb * 0.72})`;
  og.fillRect(0, 0, w, h);

  const speed = (0.12 + p.delayFb * 1.6 + s.level * 0.8) * (0.7 + 0.6 * Math.min(1, 0.35 / p.delayTime));
  const cx = w / 2, cy = h / 2;
  const jitter = p.tape * 1.4;
  const warm = p.tape;

  // tunnel rings drifting towards you
  rings = (rings + dt * speed * 0.6) % 1;
  for (let i = 0; i < 5; i++) {
    const z = 1 - ((i / 5 + rings) % 1);
    const r = 12 / (z + 0.08);
    og.strokeStyle = alpha(col.teal, (1 - z) * 0.35);
    og.lineWidth = 1;
    og.beginPath(); og.ellipse(cx, cy, r * 1.6, r, 0, 0, Math.PI * 2); og.stroke();
  }

  og.lineCap = 'round';
  for (const st of stars) {
    st.pz = st.z;
    st.z -= dt * speed;
    if (st.z <= 0.04) { Object.assign(st, makeStar(1)); st.pz = st.z; continue; }
    const sx = cx + (st.x / st.z) * w * 0.25 + (Math.random() - 0.5) * jitter;
    const sy = cy + (st.y / st.z) * h * 0.35 + (Math.random() - 0.5) * jitter;
    const px = cx + (st.x / st.pz) * w * 0.25;
    const py = cy + (st.y / st.pz) * h * 0.35;
    if (sx < -10 || sx > w + 10 || sy < -10 || sy > h + 10) { Object.assign(st, makeStar(1)); continue; }
    const b = Math.min(1, (1.2 - st.z) * 1.1);
    const c = Math.random() < warm * 0.8 ? col.orange : col.cream;
    og.strokeStyle = alpha(c, b);
    og.lineWidth = 0.6 + (1 - st.z) * 1.4;
    og.beginPath(); og.moveTo(px, py); og.lineTo(sx, sy); og.stroke();
    if (p.chorus > 0.05) {
      og.strokeStyle = alpha(col.rose, b * p.chorus * 0.8);
      og.beginPath(); og.moveTo(px + 2.5, py + 1); og.lineTo(sx + 2.5, sy + 1); og.stroke();
    }
  }
  g.drawImage(off, 0, 0, w, h);
}
