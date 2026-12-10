// previews.ts — small pictures of each preset's forest floor, drawn by the
// real scene: each one is its own little Scene with the preset's life grown
// in (it starts settled), drawn once and kept. They're drawn one at a time
// when the browser is idle, so nothing else waits for them.

import { Scene, type Frame } from './scene';
import { amounts, LAYERS, type Mix } from './life';
import { PALETTES } from './palettes';

export const PW = 72, PH = 54;       // a preview, in art pixels (shown one to one)
const SW = 120, SH = 90;             // the floor it's taken from (the middle of it)

export interface Look { intensity: number; palette: number; mix: Mix } // 0–100, as in the settings

function* draw(look: Look): Generator<void, ImageData> {
  const sc = new Scene();
  yield;
  sc.resize(SW, SH);
  yield;
  const mix = Object.fromEntries(LAYERS.map(L => [L, look.mix[L] / 100])) as Mix;
  const I = look.intensity / 100;
  const f: Frame = { dt: 0, now: 0, I, amt: amounts(I, mix), pal: PALETTES[Math.min(look.palette, PALETTES.length - 1)], events: [], bugs: 0.7, beat: 0.6, lead: 'dragonfly', calm: true };
  sc.update(f);
  for (let i = 0; i < 6; i++) { sc.update({ ...f, dt: 0.25 }); yield; }
  sc.render(f);
  const out = new ImageData(PW, PH);
  const x0 = (SW - PW) >> 1, y0 = (SH - PH) >> 1;
  for (let y = 0; y < PH; y++) out.data.set(sc.img.data.subarray(((y0 + y) * SW + x0) * 4, ((y0 + y) * SW + x0 + PW) * 4), y * PW * 4);
  return out;
}

type Idle = { timeRemaining(): number };
const later = (fn: (d: Idle) => void) => {
  if ('requestIdleCallback' in window) window.requestIdleCallback(fn, { timeout: 2000 });
  else setTimeout(() => fn({ timeRemaining: () => 8 }), 50);
};

/** Draw each look into its canvases, a few small steps whenever the browser is idle. */
export function paintPreviews(jobs: { look: Look; into: HTMLCanvasElement[] }[]): void {
  let job = jobs.shift();
  let steps = job && draw(job.look);
  const work = (d: Idle) => {
    while (job && steps) {
      const r = steps.next();
      if (r.done) {
        for (const c of job.into) {
          c.getContext('2d')!.putImageData(r.value, -((PW - c.width) >> 1), -((PH - c.height) >> 1));
          c.classList.add('ready');
        }
        job = jobs.shift();
        steps = job && draw(job.look);
      }
      if (d.timeRemaining() < 6) break;
    }
    if (job) later(work);
  };
  later(work);
}
