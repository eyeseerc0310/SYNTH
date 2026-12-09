// audio.ts (shared) — one audio context for the whole site. Browsers only let
// sound start from a click, tap or key press, so the context is made (or
// woken) inside one; the landing page then hands this same, already-unlocked
// context to SHALLOWS, so its sound can start without another tap.

let ctx: AudioContext | null = null;

/** The context, made and woken now. Call it from inside a click, tap or key press. */
export function unlockAudio(): AudioContext {
  if (!ctx) {
    // iPad/iPhone: play like music, even in silent mode
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    ctx = new AudioContext({ latencyHint: 'playback' });
  }
  if (ctx.state !== 'running') void ctx.resume();
  return ctx;
}

/** The context if there is one yet (never makes one). */
export const audioContext = (): AudioContext | null => ctx;

/**
 * A place's own sound, played on the front page while its card is pointed at
 * (made by the place itself: tasteOcean, tasteForest, tasteHome).
 */
export interface Taste {
  /** Start it (the first time) or carry on (with the settings as they are now). */
  play(): void;
  /** Rest: silent, nothing scheduled. */
  rest(): void;
}
