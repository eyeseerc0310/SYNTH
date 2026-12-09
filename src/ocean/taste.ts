// taste.ts (SHALLOWS) — a little of its sound for the front page, while its
// card is pointed at (the front page fades it in and out: landing/taste.ts).

import { OceanAudio, type OceanParams } from './audio';
import { KEY, load, paramsOf } from './settings';
import { REEF } from '../shared/shallows';
import type { Taste } from '../shared/audio';

/**
 * The front page's taste of SHALLOWS (its card pointed at): its own sound, as
 * it was left (the Reef on a first visit), played into `out` on the site's context.
 */
export function tasteOcean(ctx: AudioContext, out: AudioNode): Taste {
  const now = (): OceanParams => {
    const s = load();
    let saved = false;
    try { saved = localStorage.getItem(KEY) !== null; } catch { /* storage blocked */ }
    if (!saved) Object.assign(s, { intensity: REEF.intensity, key: REEF.key, pace: REEF.pace, mix: { ...REEF.mix } });
    return paramsOf(s);
  };
  const audio = new OceanAudio(now());
  let begun: Promise<void> | null = null, want = false;
  return {
    play() {
      want = true;
      if (begun) { audio.set(now()); void audio.resume(); return; }
      // (its long buffers first, a piece at a time, so the sky keeps moving)
      begun = audio.warm(ctx).then(() => audio.start(0, ctx, out)).then(() => { if (!want) void audio.pause(0.05); });
    },
    rest() { want = false; void audio.pause(0.05); },
  };
}
