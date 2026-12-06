// colour.ts (shared) — colours as [r, g, b] 0–255: mixing, packing for a
// pixel buffer, shades, and palettes that glide from one to the next.

export type RGB = [number, number, number];

export const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
export const hexes = (...s: string[]): RGB[] => s.map(hex);

export const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** One value a step toward another: numbers and colours glide, lists of them too (at any depth). */
function glideVal(a: unknown, b: unknown, k: number): unknown {
  if (typeof b === 'number') return (a as number) + (b - (a as number)) * k;
  if (Array.isArray(b) && Array.isArray(a)) return typeof b[0] === 'number' ? mix(a as RGB, b as RGB, k) : b.map((c, i) => glideVal(a[i], c, k));
  return b;
}

/**
 * Move palette `cur` a step toward `to` (colours glide when you switch). Any
 * palette shape works: numbers, colours and lists of colours glide, anything
 * else (a name) is taken from `to`.
 */
export function glideAll<P extends object>(cur: P, to: P, k: number): P {
  const out = { ...to } as Record<string, unknown>;
  const a0 = cur as Record<string, unknown>, b0 = to as Record<string, unknown>;
  for (const key of Object.keys(to)) out[key] = glideVal(a0[key], b0[key], k);
  return out as P;
}

/** An RGB colour packed for a Uint32 view of ImageData (bytes R,G,B,A in memory). */
export const pack = (c: RGB): number => (0xff000000 | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) >>> 0;

/** A lighter or darker shade of a colour. */
export const shade = (c: RGB, k: number): RGB => (k >= 0 ? mix(c, [255, 255, 255], k) : [c[0] * (1 + k), c[1] * (1 + k), c[2] * (1 + k)]);

/** The colours a place gives its controls (so the panel turns with the picture). */
export interface UiColours {
  uiBg: RGB;          // the glass (drawn see-through)
  uiLine: RGB;        // borders, the chosen tab
  uiText: RGB;
  uiDim: RGB;         // labels
  uiAcc: RGB;         // Intensity, focus rings, START
  uiInk: RGB;         // text on light fills
  uiFill: RGB;        // a slider's fill (what you hear)
  uiFillDim: RGB;     // a layer's setting beyond what you hear
}
