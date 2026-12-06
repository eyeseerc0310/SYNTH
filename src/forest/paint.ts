// paint.ts — drawing into the forest's pixel buffer: single pixels, see-
// through pixels, discs, lines and soft glows. Everything is whole pixels
// (it's pixel art); colours are packed RGBA as the buffer holds them.

import type { RGB } from './palettes';

export class Paint {
  W = 0;
  H = 0;
  px: Uint32Array = new Uint32Array(0);

  bind(px: Uint32Array, W: number, H: number): void { this.px = px; this.W = W; this.H = H; }

  /** A solid pixel. */
  put(x: number, y: number, c: number): void {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    this.px[y * this.W + x] = c;
  }
  /** A see-through pixel: `a` of the colour over what's there. */
  blend(x: number, y: number, c: RGB, a: number): void {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.W || y >= this.H || a <= 0) return;
    if (a > 1) a = 1;
    const i = y * this.W + x, d = this.px[i];
    const r = d & 255, g = (d >> 8) & 255, b = (d >> 16) & 255;
    this.px[i] = (0xff000000 | ((b + (c[2] - b) * a) << 16) | ((g + (c[1] - g) * a) << 8) | (r + (c[0] - r) * a)) >>> 0;
  }
  /** Lighten (k > 0, toward `c`) or darken (k < 0) what's there. */
  tint(x: number, y: number, k: number, c: RGB = [255, 255, 255]): void {
    if (k >= 0) { this.blend(x, y, c, k); return; }
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = y * this.W + x, d = this.px[i], m = 1 + k;
    this.px[i] = (0xff000000 | (((d >> 16) & 255) * m) << 16 | (((d >> 8) & 255) * m) << 8 | ((d & 255) * m)) >>> 0;
  }
  /** A filled disc (radius r, centred on a pixel or between them). */
  disc(cx: number, cy: number, r: number, c: number): void {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) this.put(x, y, c);
      }
  }
  /** A darker patch on the ground (a shadow): an ellipse, rx × ry. */
  shadow(cx: number, cy: number, rx: number, ry: number, k: number): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.tint(x, y, -k);
      }
  }
  /** A soft light: it lifts what's there toward `c`, strongest in the middle. */
  glow(cx: number, cy: number, r: number, c: RGB, a: number): void {
    if (a <= 0.01) return;
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d2 = dx * dx + dy * dy;
        if (d2 < r2) { const k = 1 - d2 / r2; this.blend(x, y, c, a * k * k); }
      }
  }
  /** A line, one pixel wide. */
  line(x0: number, y0: number, x1: number, y1: number, c: number): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) this.put(Math.round(x0 + ((x1 - x0) * i) / n - 0.5), Math.round(y0 + ((y1 - y0) * i) / n - 0.5), c);
  }
  /** A see-through line. */
  lineA(x0: number, y0: number, x1: number, y1: number, c: RGB, a: number): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) this.blend(Math.round(x0 + ((x1 - x0) * i) / n - 0.5), Math.round(y0 + ((y1 - y0) * i) / n - 0.5), c, a);
  }
}
