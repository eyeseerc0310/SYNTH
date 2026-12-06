// fog.ts — a Coming Soon card's picture: banks of fog drifting past each
// other in five tones, ordered-dithered like the rest. Nothing to see yet.
// Each card's fog has its own tint (night blue, or a warm dusk haze). Drawn
// small (48 × 64, upright like the card) and a dozen times a second.

import { BAYER, vnoise } from '../shared/noise';

const N = 48, M = 64;
const pack = (h: string) => (0xff000000 | (parseInt(h.slice(5, 7), 16) << 16) | (parseInt(h.slice(3, 5), 16) << 8) | parseInt(h.slice(1, 3), 16)) | 0;
export const TINTS = {
  night: ['#2e3648', '#3d4659', '#4f596d', '#646e82', '#7d879a'],
  dusk: ['#3f3440', '#544250', '#6d5660', '#8a6e72', '#a98c86'],
};
export type Tint = keyof typeof TINTS;

export class Fog {
  private g: CanvasRenderingContext2D;
  private img = new ImageData(N, M);
  private px = new Int32Array(this.img.data.buffer);
  private t = Math.random() * 100;
  private wait = 0;
  private tones: number[];

  constructor(canvas: HTMLCanvasElement, tint: Tint = 'night') {
    this.tones = TINTS[tint].map(pack);
    canvas.width = N; canvas.height = M;
    this.g = canvas.getContext('2d')!;
    this.draw();
  }

  tick(dt: number): void {
    this.t += dt;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 1 / 12;
    this.draw();
  }

  private draw(): void {
    const t = this.t, px = this.px, tones = this.tones;
    for (let y = 0; y < M; y++) {
      const v = y / M;
      for (let x = 0; x < N; x++) {
        // two banks at different speeds, thicker toward the bottom
        const a = vnoise(x * 0.05 + t * 0.22, y * 0.08, 4);
        const b = vnoise(x * 0.11 - t * 0.4, y * 0.15 + t * 0.05, 9);
        const k = a * 0.6 + b * 0.4 + v * 0.3 - 0.12;
        const i = Math.max(0, Math.min(4, Math.floor(k * 4.2 + BAYER[((y & 3) << 2) | (x & 3)] - 0.5)));
        px[y * N + x] = tones[i];
      }
    }
    this.g.putImageData(this.img, 0, 0);
  }
}
