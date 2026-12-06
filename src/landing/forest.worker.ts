// forest.worker.ts — the UNDERGROWTH card's forest floor, worked out away
// from the page (so the sky never waits for it): the real forest Scene,
// small and upright, as it was last left, its plants and bugs bouncing
// gently to a silent beat (the same events the sound would send). It draws
// 15 frames a second (20, and livelier, while the card is pointed at or
// focused), and stops while the page is hidden.

import { Scene, type Frame } from '../forest/scene';
import { amounts } from '../forest/life';
import { PALETTES } from '../forest/palettes';
import { Metro } from '../forest/metro';
import type { ForestLook } from '../forest/last';

export type ToForest = { type: 'start'; look: ForestLook; w: number; h: number } | { type: 'fast'; on: boolean } | { type: 'pause'; on: boolean };
export type FromForest = { type: 'frame'; px: Uint8ClampedArray };

const sc = new Scene();
let f: Frame | null = null, metro: Metro | null = null;
let t = 0, fast = false, speed = 1, paused = false, timer = 0, last = 0;

function frame(): void {
  timer = 0;
  if (!f || !metro || paused) return;
  const now = performance.now();
  const real = Math.min(0.2, (now - last) / 1000);
  last = now;
  speed += ((fast ? 1.6 : 1) - speed) * (1 - Math.exp(-real / 0.4));
  const dt = real * speed;
  t += dt;
  f.dt = dt; f.now = t;
  f.events = metro.run(t, f.amt);
  sc.update(f);
  sc.render(f);
  const px = sc.img.data.slice();
  (self as unknown as Worker).postMessage({ type: 'frame', px } satisfies FromForest, [px.buffer]);
  timer = setTimeout(frame, fast ? 50 : 66) as unknown as number;
}

self.onmessage = (e: MessageEvent<ToForest>) => {
  const m = e.data;
  if (m.type === 'start') {
    const { look, w, h } = m;
    metro = new Metro(look.bpm);
    // a quiet beat: the bounces small (it's a preview), the forest as it was left
    f = { dt: 0, now: 0, I: look.intensity, amt: amounts(look.intensity, look.mix), pal: PALETTES[look.palette], events: [], bugs: look.bugs, beat: 60 / look.bpm, lead: 'flute', calm: true };
    sc.dense = 1.6;
    sc.resize(w, h);
    sc.update(f);
    last = performance.now();
    frame();
  } else if (m.type === 'fast') fast = m.on;
  else if (m.type === 'pause') {
    paused = m.on;
    if (!paused && !timer && f) { last = performance.now(); frame(); }
  }
};
