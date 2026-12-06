// previews.ts — small pictures of each preset's sea, drawn by the real scene.
//
// Each preview is its own little Scene: it lets the preset's life grow and
// swim in for a while (with the light on the sand held still, which is most
// of the cost), then draws one frame and keeps the middle of it. The seabed
// and the creatures come from fixed seeds, so a preset looks the same every
// visit. They're drawn one at a time when the browser is idle, so nothing
// else waits for them.

import { Scene, type Frame } from './scene';
import { amounts, LAYERS, type Mix } from './life';
import { PALETTES } from './palettes';

export const PW = 76, PH = 56;       // a preview, in art pixels (shown one to one)
const SW = 112, SH = 84;             // the sea it's taken from (the middle of it)

export interface Look { intensity: number; palette: number; mix: Mix } // 0–100, as in the settings

/** One preview, as a series of small steps (none long enough to hold up a frame). */
function* draw(look: Look): Generator<void, ImageData> {
  const sc = new Scene();
  yield;
  sc.resize(SW, SH);
  yield;
  const mix = Object.fromEntries(LAYERS.map(L => [L, look.mix[L] / 100])) as Mix;
  const I = look.intensity / 100;
  const f: Frame = {
    t: 0, dt: 0.1, I, amt: amounts(I, mix), mixWaves: mix.waves,
    phase: 0, swell: 0.6, breath: 0.5, level: 0.4, waveSpeed: 0.4, current: mix.music,
    pal: PALETTES[look.palette], events: [], ambient: true,
  };
  for (; f.t < 16; f.t += 2) { sc.settle(f, 2); yield; }
  sc.render(f);
  const out = new ImageData(PW, PH);
  const x0 = (SW - PW) >> 1, y0 = (SH - PH) >> 1;
  for (let y = 0; y < PH; y++) out.data.set(sc.img.data.subarray(((y0 + y) * SW + x0) * 4, ((y0 + y) * SW + x0 + PW) * 4), y * PW * 4);
  return out;
}

type Idle = { timeRemaining(): number };
const later = (fn: (d: Idle) => void) => {
  if ('requestIdleCallback' in window) window.requestIdleCallback(fn, { timeout: 2000 });
  else setTimeout(() => fn({ timeRemaining: () => 8 }), 50);   // (Safari) a step at a time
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
          // a smaller canvas takes the middle of the picture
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
