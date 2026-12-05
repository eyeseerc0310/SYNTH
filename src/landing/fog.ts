// fog.ts — the Coming Soon card's picture: banks of fog drifting past each
// other in four grey tones, ordered-dithered like the rest. Nothing to see
// yet. Drawn small (64 × 64) and a dozen times a second.

import { BAYER, vnoise } from '../ocean/noise';

const N = 64;
const TONES = ['#2e3648', '#3d4659', '#4f596d', '#646e82', '#7d879a'].map(h => (0xff000000 | (parseInt(h.slice(5, 7), 16) << 16) | (parseInt(h.slice(3, 5), 16) << 8) | parseInt(h.slice(1, 3), 16)) | 0);

export class Fog {
  private g: CanvasRenderingContext2D;
  private img = new ImageData(N, N);
  private px = new Int32Array(this.img.data.buffer);
  private t = Math.random() * 100;
  private wait = 0;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = N; canvas.height = N;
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
    const t = this.t, px = this.px;
    for (let y = 0; y < N; y++) {
      const v = y / N;
      for (let x = 0; x < N; x++) {
        // two banks at different speeds, thicker toward the bottom
        const a = vnoise(x * 0.05 + t * 0.22, y * 0.08, 4);
        const b = vnoise(x * 0.11 - t * 0.4, y * 0.15 + t * 0.05, 9);
        const k = a * 0.6 + b * 0.4 + v * 0.3 - 0.12;
        const i = Math.max(0, Math.min(4, Math.floor(k * 4.2 + BAYER[((y & 3) << 2) | (x & 3)] - 0.5)));
        px[y * N + x] = TONES[i];
      }
    }
    this.g.putImageData(this.img, 0, 0);
  }
}
