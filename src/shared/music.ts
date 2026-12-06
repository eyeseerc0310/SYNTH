// music.ts (shared) — notes and chords. Every pitched sound picks its notes
// from the key and the chord that's playing, so everything agrees.

export const midiHz = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

/** Every note of the scale (its pitch classes, 0 = C) between lo and hi (inclusive), low to high. */
export function scaleNotes(key: { pcs: number[] }, lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let n = lo; n <= hi; n++) if (key.pcs.includes(((n % 12) + 12) % 12)) out.push(n);
  return out;
}

/** The chord's notes (without the bass, its first note) moved into lo…hi. */
export function chordNotes(chord: number[], lo: number, hi: number): number[] {
  const pcs = new Set(chord.slice(1).map(n => n % 12));
  const out: number[] = [];
  for (let n = lo; n <= hi; n++) if (pcs.has(n % 12)) out.push(n);
  return out;
}

export const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
