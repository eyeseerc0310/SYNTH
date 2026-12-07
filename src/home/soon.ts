// soon.ts (HOMEBASE) — how far ahead of the audio clock anything played
// "now" is scheduled.
//
// The browser makes sound in bursts, a whole buffer at a time (10–30 ms; its
// `baseLatency`), and a voice is built over many calls. If a burst starts just
// after we read the clock, it makes everything up to a buffer ahead at once:
// a sound set for a moment inside that would start late, part-way through its
// fade-in (at nearly full volume), and a choke would start half done. Both
// are clicks. So nothing (a pad, a key, a step the conductor caught up on
// after a stall, a let-go, a choke's start) is ever set sooner than one
// buffer, and a little more, after `currentTime`.

/** Seconds ahead of `currentTime` that anything played now starts: one of the browser's buffers and 8 ms (a choke starts 4 ms before it: still past the buffer). */
export function lead(ctx: BaseAudioContext): number {
  const buf = (ctx as AudioContext).baseLatency || 0;
  return Math.min(0.06, Math.max(0.015, buf + 0.008));
}
/** The earliest anything played now may start or end. */
export const soon = (ctx: BaseAudioContext): number => ctx.currentTime + lead(ctx);
/** `t`, or `soon` if `t` is sooner than that. */
export const notBefore = (ctx: BaseAudioContext, t: number): number => Math.max(t, soon(ctx));
