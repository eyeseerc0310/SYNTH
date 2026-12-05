// preview.ts — the live picture on the SHALLOWS card: the real sea (the same
// Scene SHALLOWS draws), small and upright, as it was last left (or the Reef
// the first time). It's worked out in a worker (reef.worker.ts), so the sky
// keeps its 60 frames a second; this side only shows each picture as it
// comes. Pointed at or focused, the sea runs livelier. While the page is
// hidden it stops.

import { lastSea } from '../shared/shallows';
import type { FromReef, ToReef } from './reef.worker';

/** The picture, in art pixels (it fills the card's upright frame, 3 wide to 4 tall). */
export const PW = 96, PH = 128;

export class ReefPreview {
  private worker: Worker | null = null;
  private g: CanvasRenderingContext2D;

  constructor(private canvas: HTMLCanvasElement) {
    canvas.width = PW; canvas.height = PH;
    this.g = canvas.getContext('2d')!;
    try {
      this.worker = new Worker(new URL('./reef.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<FromReef>) => this.show(e.data.px);
      this.send({ type: 'start', sea: lastSea(), w: PW, h: PH });
    } catch { /* no workers: the card keeps its plain glass */ }
  }

  private send(m: ToReef): void { this.worker?.postMessage(m); }

  private show(px: Uint8ClampedArray): void {
    this.g.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, PW, PH), 0, 0);
    this.canvas.classList.add('ready');
  }

  /** Pointed at or focused: livelier. */
  set fast(on: boolean) { this.send({ type: 'fast', on }); }
  /** The page is hidden (or the sea isn't on screen): stop. */
  pause(on: boolean): void { this.send({ type: 'pause', on }); }
  tick(): void { /* the worker keeps its own time */ }
}
