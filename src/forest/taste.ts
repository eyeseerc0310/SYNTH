// taste.ts (UNDERGROWTH) — a little of its beat for the front page, while its
// card is pointed at (the front page fades it in and out: landing/taste.ts).

import { BeatAudio, type BeatParams } from './audio';
import { GLADE, load, mixOf, nightOf, paramsOf, setPreset } from './settings';
import { LIVE, LIVE_KEYS, PALETTES, glide } from './palettes';
import { blendAt, hourNow } from '../shared/clock';
import { FOREST_KEY } from './last';
import type { Taste } from '../shared/audio';

/**
 * The front page's taste of UNDERGROWTH (its card pointed at): its own sound,
 * as it was left (the Glade on a first visit), played into `out` on the site's context.
 */
export function tasteForest(ctx: AudioContext, out: AudioNode): Taste {
  const now = (): BeatParams => {
    const s = load();
    let saved = false;
    try { saved = localStorage.getItem(FOREST_KEY) !== null; } catch { /* storage blocked */ }
    if (!saved) setPreset(s, GLADE);
    let pal = PALETTES[s.palette];
    if (s.palette === LIVE) { const { a, b, k } = blendAt(LIVE_KEYS, hourNow()); pal = glide(PALETTES[a], PALETTES[b], k); }
    return paramsOf(s, mixOf(s), nightOf(pal));
  };
  const audio = new BeatAudio(now());
  let begun: Promise<void> | null = null, want = false;
  return {
    play() {
      want = true;
      if (begun) { audio.set(now()); void audio.resume(); return; }
      // (its bigger buffers first, a piece at a time, so the sky keeps moving)
      begun = audio.warm(ctx).then(() => audio.start(ctx, out)).then(() => { if (!want) void audio.pause(0.05); });
    },
    rest() { want = false; void audio.pause(0.05); },
  };
}
