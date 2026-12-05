// reef.worker.ts — the SHALLOWS card's sea, worked out away from the page
// (so the sky never waits for it). It grows the sea's life for a while, then
// moves and draws a frame of it 15 times a second (20, and time running
// faster, while the card is pointed at or focused), and hands each finished
// picture to the page. It stops while the page is hidden.

import { Scene, type Frame } from '../ocean/scene';
import { amounts } from '../ocean/life';
import { PALETTES } from '../ocean/palettes';
import { Tide, breath } from '../ocean/tide';
import type { SeaLook } from '../shared/shallows';

export type ToReef = { type: 'start'; sea: SeaLook; w: number; h: number } | { type: 'fast'; on: boolean } | { type: 'pause'; on: boolean };
export type FromReef = { type: 'frame'; px: Uint8ClampedArray };

const sc = new Scene(), tide = new Tide();
let f: Frame | null = null;
let t = 0, fast = false, speed = 1, paused = false, timer = 0, last = 0;

function frame(): void {
  timer = 0;
  if (!f || paused) return;
  const now = performance.now();
  const real = Math.min(0.2, (now - last) / 1000);
  last = now;
  speed += ((fast ? 2.2 : 1) - speed) * (1 - Math.exp(-real / 0.4));
  const dt = real * speed;
  t += dt;
  tide.step(t, dt);
  f.t = t; f.dt = dt;
  f.phase = tide.phase(t); f.swell = tide.swell(t); f.breath = breath(t);
  sc.update(f);
  sc.render(f);
  const px = sc.img.data.slice();
  (self as unknown as Worker).postMessage({ type: 'frame', px } satisfies FromReef, [px.buffer]);
  timer = setTimeout(frame, fast ? 50 : 66) as unknown as number;
}

self.onmessage = (e: MessageEvent<ToReef>) => {
  const m = e.data;
  if (m.type === 'start') {
    const { sea, w, h } = m;
    f = {
      t: 0, dt: 0.1, I: sea.intensity, amt: amounts(sea.intensity, sea.mix), mixWaves: sea.mix.waves,
      phase: 0, swell: 0.5, breath: 0.5, level: 0.4, waveSpeed: sea.waveSpeed, current: sea.current,
      pal: PALETTES[sea.palette], events: [], ambient: true,
    };
    sc.resize(w, h);
    // let the life grow and swim in before the first picture
    sc.settle(f, 16);
    t = 16; last = performance.now();
    frame();
  } else if (m.type === 'fast') fast = m.on;
  else if (m.type === 'pause') {
    paused = m.on;
    if (!paused && !timer && f) { last = performance.now(); frame(); }
  }
};
