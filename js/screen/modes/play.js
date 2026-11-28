// PLAY — a live oscilloscope over a bouncing spectrum skyline.

import { line, alpha } from '../draw.js';

const N = 38;
const bars = new Float32Array(N);
const peaks = new Float32Array(N);
let gain = 1;

export function draw(g, s) {
  const { w, h, col, dt } = s;

  // --- spectrum skyline: log-spaced bands drawn as little buildings ---
  const freq = s.freq;
  const nyq = s.sampleRate / 2;
  const bw = w / N;
  const ground = h - 2;
  const bin = f => Math.min(freq.length - 1, Math.round((f / nyq) * freq.length));
  for (let i = 0; i < N; i++) {
    const f0 = 45 * Math.pow(12000 / 45, i / N);
    const f1 = 45 * Math.pow(12000 / 45, (i + 1) / N);
    let v = 0, c = 0;
    for (let b = bin(f0); b <= bin(f1); b++) { v += freq[b]; c++; }
    v = c ? v / c / 255 : 0;
    v = Math.max(0, (v - 0.25) / 0.75); // ignore the noise floor
    bars[i] += (v - bars[i]) * Math.min(1, dt * 14);
    peaks[i] = Math.max(peaks[i] - dt * 0.25, bars[i]);
    const bh = 3 + bars[i] * h * 0.5;
    const x = i * bw + 1;
    // body
    g.fillStyle = alpha(col.orange, 0.16 + bars[i] * 0.25);
    g.fillRect(x, ground - bh, bw - 2, bh);
    // windows
    g.fillStyle = alpha(col.mustard, 0.25 + bars[i] * 0.5);
    for (let y = ground - bh + 3; y < ground - 2; y += 4) {
      if ((i * 7 + y) % 3) g.fillRect(x + 2, y, 1.2, 1.2);
      if ((i * 5 + y) % 4 && bw > 9) g.fillRect(x + bw - 5, y, 1.2, 1.2);
    }
    // roof line + falling peak
    line(g, s, col.mustard, 1, 3);
    g.beginPath(); g.moveTo(x, ground - bh); g.lineTo(x + bw - 2, ground - bh); g.stroke();
    g.fillStyle = col.rose;
    g.fillRect(x, ground - 4 - peaks[i] * h * 0.5 - 2, bw - 2, 1);
  }
  g.shadowBlur = 0;
  g.fillStyle = alpha(col.cream, 0.35);
  g.fillRect(0, ground, w, 1);

  // --- oscilloscope: start on a rising zero crossing so the wave stands still ---
  const d = s.wave;
  let start = 0;
  for (let i = 1; i < d.length / 2; i++) {
    if (d[i - 1] < 0 && d[i] >= 0) { start = i; break; }
  }
  const span = Math.min(d.length - start, 700);
  // gentle auto-gain, like a scope's trigger level: quiet sounds still show,
  // loud chords stay on screen
  let peak = 0;
  for (let i = 0; i < span; i++) peak = Math.max(peak, Math.abs(d[start + i]));
  gain += (1 / Math.max(0.12, peak) - gain) * Math.min(1, dt * 4);
  const mid = h * 0.36;
  const amp = h * 0.3;
  line(g, s, col.cream, 1.4, 8);
  g.beginPath();
  for (let i = 0; i < span; i++) {
    const x = (i / (span - 1)) * w;
    const y = mid - Math.max(-1, Math.min(1, d[start + i] * gain)) * amp;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
  g.shadowBlur = 0;
}
