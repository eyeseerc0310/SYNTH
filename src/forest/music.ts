// music.ts — UNDERGROWTH's keys and chord progressions. A key is a mode on a
// root; a progression is a list of the mode's own degrees, so every chord is
// built from the key's notes and nothing can clash. Chords are stacked in
// thirds from the scale (with a 7th, and for some styles a 9th), and each one
// is voiced close to the last, so the chords glide rather than jump.

import { midiHz, pick } from '../shared/music';
export { midiHz, pick };

const MODES = {
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  ionian: [0, 2, 4, 5, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};

export interface Key { name: string; root: number; steps: number[]; pcs: number[] }
const key = (name: string, root: number, mode: keyof typeof MODES): Key =>
  ({ name, root, steps: MODES[mode], pcs: MODES[mode].map(s => (root + s) % 12) });

export const KEYS: Key[] = [
  key('A min', 9, 'aeolian'),
  key('D Dor', 2, 'dorian'),
  key('C min', 0, 'aeolian'),
  key('F Maj', 5, 'ionian'),
];

/** Chord progressions by mood: degrees of the key's mode (0 = its first chord), one a bar. */
export const MOODS: { name: string; degrees: number[] }[] = [
  { name: 'Warm', degrees: [0, 5, 3, 4] },
  { name: 'Wistful', degrees: [0, 3, 6, 2] },
  { name: 'Dreamy', degrees: [0, 2, 5, 3] },
  { name: 'Bright', degrees: [3, 4, 0, 5] },
  { name: 'Dark', degrees: [0, 0, 5, 4] },
];

/** The scale's note at a degree (any degree, any octave), as MIDI, with its first note at `base`. */
export function degreeNote(k: Key, deg: number, base: number): number {
  const oct = Math.floor(deg / 7), d = ((deg % 7) + 7) % 7;
  return base + oct * 12 + k.steps[d];
}
/** The key's first note in the octave starting at `lo`. */
export const tonicFrom = (k: Key, lo: number): number => lo + ((k.root - lo) % 12 + 12) % 12;

export interface Chord {
  degree: number;
  root: number;      // the bass's note (MIDI, low)
  tones: number[];   // the chord's pitch classes, root first
  voicing: number[]; // MIDI notes, for the pads and stabs
}

/** A chord on a degree: thirds stacked from the scale, voiced near the last one. */
export function chordOn(k: Key, degree: number, last: number[] | null, ninth: boolean): Chord {
  const base = tonicFrom(k, 36);
  const rootNote = degreeNote(k, degree, base);
  const stack = ninth ? [0, 2, 4, 6, 8] : [0, 2, 4, 6];
  const tones = stack.map(s => degreeNote(k, degree + s, k.root) % 12); // (from the key's own root: pitch classes, not steps)
  // voice: the notes between 52 and 74, the arrangement closest to the last one
  const options: number[][] = [];
  const up = (from: number, pc: number) => from + ((pc - from) % 12 + 12) % 12;   // the first note ≥ from with that pitch class
  for (let inv = 0; inv < stack.length; inv++) {
    let n = up(52, tones[inv]);
    const notes = [n];
    for (let i = 1; i < stack.length; i++) { n = up(n + 1, tones[(inv + i) % stack.length]); notes.push(n); }
    if (notes[notes.length - 1] <= 79) options.push(notes);
  }
  const target = last ? last.reduce((a, b) => a + b, 0) / last.length : 62;
  options.sort((a, b) => Math.abs(a.reduce((x, y) => x + y, 0) / a.length - target) - Math.abs(b.reduce((x, y) => x + y, 0) / b.length - target));
  const voicing = options[0] ?? [57, 60, 64, 67];
  let root = rootNote;
  while (root > 45) root -= 12;
  while (root < 33) root += 12;
  return { degree, root, tones, voicing };
}

/** The key's notes between lo and hi. */
export function scaleNotes(k: Key, lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let n = lo; n <= hi; n++) if (k.pcs.includes(((n % 12) + 12) % 12)) out.push(n);
  return out;
}
/** The chord's notes between lo and hi (without the 9th: the strong ones). */
export function chordTones(c: Chord, lo: number, hi: number): number[] {
  const pcs = c.tones.slice(0, 4);
  const out: number[] = [];
  for (let n = lo; n <= hi; n++) if (pcs.includes(((n % 12) + 12) % 12)) out.push(n);
  return out;
}
