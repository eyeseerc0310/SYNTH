// preview.ts — the live pictures on the place cards: the real scene of each
// place (SHALLOWS' sea, UNDERGROWTH's forest floor, HOMEBASE's desk), small and upright, as
// it was last left. Each is worked out in a worker (reef.worker.ts,
// forest.worker.ts, home.worker.ts), so the sky keeps its 60 frames a second; this side
// only shows each picture as it comes. Pointed at or focused, it runs
// livelier. While the page is hidden (or a place is showing) it stops.

import { lastSea } from '../shared/shallows';
import { lastForest } from '../forest/last';
import { lastHome } from '../home/last';
import { hourNow } from '../shared/clock';

/** The picture, in art pixels (it fills the card's upright frame, 3 wide to 4 tall). */
export const PW = 96, PH = 128;

export class Preview {
  private worker: Worker | null = null;
  private g: CanvasRenderingContext2D;

  constructor(private canvas: HTMLCanvasElement, make: () => Worker, start: object) {
    canvas.width = PW; canvas.height = PH;
    this.g = canvas.getContext('2d')!;
    try {
      this.worker = make();
      this.worker.onmessage = (e: MessageEvent<{ px: Uint8ClampedArray }>) => this.show(e.data.px);
      this.worker.postMessage({ type: 'start', w: PW, h: PH, ...start });
    } catch { /* no workers: the card keeps its plain glass */ }
  }

  private show(px: Uint8ClampedArray): void {
    this.g.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, PW, PH), 0, 0);
    this.canvas.classList.add('ready');
  }

  /** Pointed at or focused: livelier. */
  set fast(on: boolean) { this.worker?.postMessage({ type: 'fast', on }); }
  /** The page is hidden (or a place is showing): stop. */
  pause(on: boolean): void { this.worker?.postMessage({ type: 'pause', on }); }
}

/** SHALLOWS' sea, as it was left. */
export const reefPreview = (canvas: HTMLCanvasElement) =>
  new Preview(canvas, () => new Worker(new URL('./reef.worker.ts', import.meta.url), { type: 'module' }), { sea: lastSea() });
/** UNDERGROWTH's forest floor, as it was left. */
export const forestPreview = (canvas: HTMLCanvasElement) =>
  new Preview(canvas, () => new Worker(new URL('./forest.worker.ts', import.meta.url), { type: 'module' }), { look: lastForest() });
/** HOMEBASE's desk, as it was left (a corner of it, by the lava lamp). */
export const deskPreview = (canvas: HTMLCanvasElement) =>
  new Preview(canvas, () => new Worker(new URL('./home.worker.ts', import.meta.url), { type: 'module' }), { look: lastHome(), hour: hourNow() });
