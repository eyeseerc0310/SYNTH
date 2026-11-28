// keymap.ts — the computer keyboard as a piano (two rows).
//
//   W E   T Y U   O P        ← black keys (top letter row)
//  A S D F G H J K L ; '     ← white keys (home row)
//  C D E F G A B C D E F
//
// 18 notes from C, following the on-screen keys' octave. Letters are matched
// by physical position (event.code), so it works on any keyboard layout.
// R and Space are left free (record, play/stop).

export const KEY_CODES: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8,
  KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17,
};

const LABELS: Record<string, string> = { Semicolon: ';', Quote: "'" };

/** The letter that plays key number i (counting semitones from the lowest C), or ''. */
export function letterFor(i: number): string {
  for (const [code, n] of Object.entries(KEY_CODES)) {
    if (n === i) return LABELS[code] ?? code.replace('Key', '');
  }
  return '';
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const isBlack = (note: number) => [1, 3, 6, 8, 10].includes(((note % 12) + 12) % 12);
export const noteName = (note: number) => `${NOTE_NAMES[((note % 12) + 12) % 12]}${Math.floor(note / 12) - 1}`;
