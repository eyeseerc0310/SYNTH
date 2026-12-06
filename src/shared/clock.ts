// clock.ts (shared) — the time of day, for palettes that follow the
// visitor's clock (each place's "Live" setting, like the front page's sky).

/** The hour on the visitor's clock (or ?hour=18.5 in the address, to look at another time). */
export function hourNow(): number {
  const h = parseFloat(new URLSearchParams(location.search).get('hour') ?? '');
  if (Number.isFinite(h)) return h;
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}

/**
 * Which two palettes an hour falls between, and how far (0–1, eased), given
 * keys of [hour, palette] from 0 to 24.
 */
export function blendAt(keys: [number, number][], hour: number): { a: number; b: number; k: number } {
  hour = ((hour % 24) + 24) % 24;
  let i = 0;
  while (keys[i + 1][0] <= hour && i < keys.length - 2) i++;
  const [h0, a] = keys[i], [h1, b] = keys[i + 1];
  const x = Math.min(1, Math.max(0, (hour - h0) / (h1 - h0)));
  return { a, b, k: x * x * (3 - 2 * x) };
}
