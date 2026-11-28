// draw.js — shared canvas helpers for the screen visuals.
//
// The look: thin glowing vector lines on near-black. "Glow" is the canvas
// shadow blur in the line's own colour; performance mode turns it off.

export const FONT = '"Silkscreen", "VT323", ui-monospace, monospace';

export function glow(g, s, color, blur = 6) {
  if (s.glow) { g.shadowColor = color; g.shadowBlur = blur; }
  else g.shadowBlur = 0;
}

export function noGlow(g) { g.shadowBlur = 0; }

export function line(g, s, color, width = 1.2, blur = 6) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  glow(g, s, color, blur);
}

export function text(g, s, str, x, y, { color = s.col.cream, size = 8, align = 'left', base = 'alphabetic', blur = 4 } = {}) {
  g.font = `${size}px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = base;
  g.fillStyle = color;
  glow(g, s, color, blur);
  g.fillText(str, x, y);
  noGlow(g);
}

/** Colour with alpha from a #rrggbb hex. */
export function alpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

export const ease = k => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2); // slow-fast-slow
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, k) => a + (b - a) * k;

/** Oscillator / LFO shapes as plain functions of phase (0..1) → −1..1. */
export function shapeAt(shape, ph, pw = 0.5) {
  ph -= Math.floor(ph);
  switch (shape) {
    case 0: return Math.sin(ph * Math.PI * 2);
    case 1: return ph < 0.25 ? ph * 4 : ph < 0.75 ? 2 - ph * 4 : ph * 4 - 4;
    case 2: return ph * 2 - 1;
    case 3: return ph < pw ? 1 : -1;
    default: return 0;
  }
}
