// taste.ts (HOMEBASE) — a little of its beat for the front page, while its
// card is pointed at (the front page fades it in and out: landing/taste.ts).

import { Studio } from './engine';
import { load } from './settings';
import type { Taste } from '../shared/audio';

/**
 * The front page's taste of HOMEBASE (its card pointed at): its own beat, as
 * it was left, from the top of the pattern, played into `out` on the site's context.
 */
export function tasteHome(ctx: AudioContext, out: AudioNode): Taste {
  const studio = new Studio(load().p);
  let begun: Promise<void> | null = null, want = false;
  return {
    play() {
      want = true;
      const { s, p } = load();
      studio.setProject(p);
      studio.metronome = s.metronome;
      studio.setVolume(s.volume / 100, s.muted);
      // (its bigger buffers first, a piece at a time, so the sky keeps moving)
      begun ??= studio.warm(ctx).then(() => studio.start(ctx, out));
      void begun.then(() => { if (want) studio.play(); });
    },
    rest() {
      want = false;
      studio.stop();
      studio.takeEvents(Infinity);   // (nobody draws them here)
    },
  };
}
