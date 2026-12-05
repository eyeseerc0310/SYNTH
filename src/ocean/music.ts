// music.ts — keys and chords. Every pitched sound in the sea (chords, melody,
// chimes, fish, bubbles, jellyfish) picks its notes from the key and the chord
// that's playing, so everything is always in harmony with everything else.

export interface Key {
  name: string;
  pcs: number[];       // the scale's pitch classes (0 = C)
  chords: number[][];  // MIDI notes: a low root, then four voices spread wide
}

export const KEYS: Key[] = [
  {
    name: 'Dorian', pcs: [2, 4, 5, 7, 9, 11, 0],   // D Dorian
    chords: [[38, 57, 60, 64, 65], [41, 57, 60, 64, 67], [43, 59, 62, 64, 69], [45, 55, 60, 64, 71], [48, 55, 59, 62, 64], [40, 57, 59, 62, 67]],
  },
  {
    name: 'Lydian', pcs: [0, 2, 4, 6, 7, 9, 11],   // C Lydian (the raised 4th: F#)
    chords: [[36, 55, 59, 62, 66], [38, 54, 57, 59, 64], [40, 55, 59, 62, 66], [47, 54, 57, 62, 64], [45, 55, 59, 60, 64], [43, 54, 57, 59, 62]],
  },
  {
    name: 'Penta', pcs: [9, 0, 2, 4, 7],           // A minor pentatonic: no note can clash
    chords: [[45, 55, 60, 62, 64], [36, 55, 57, 62, 64], [43, 55, 60, 62, 64], [38, 55, 57, 60, 64], [40, 55, 57, 62, 64]],
  },
  {
    name: 'E♭ Maj', pcs: [3, 5, 7, 8, 10, 0, 2],   // E-flat major: warm and open
    chords: [[39, 55, 58, 62, 65], [44, 55, 60, 63, 67], [36, 55, 58, 62, 63], [41, 56, 60, 63, 67], [46, 53, 58, 60, 65]],
  },
];

export const midiHz = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

/** Every note of the key between lo and hi (inclusive), low to high. */
export function scaleNotes(key: Key, lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let n = lo; n <= hi; n++) if (key.pcs.includes(((n % 12) + 12) % 12)) out.push(n);
  return out;
}

/** The chord's notes (without the bass) moved into lo…hi. */
export function chordNotes(chord: number[], lo: number, hi: number): number[] {
  const pcs = new Set(chord.slice(1).map(n => n % 12));
  const out: number[] = [];
  for (let n = lo; n <= hi; n++) if (pcs.has(n % 12)) out.push(n);
  return out;
}

export const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
