// ornaments.ts (shared) — the little pixel decorations both pages use: the
// leafy sprig that wraps a corner (SHALLOWS' panel, the front page's title),
// the cards' corner pieces, and a line that breaks up into dots as it goes.

import { pix } from './pix';

/** Rows turned about (pixel art stays crisp: whole pixels only). */
export const flipX = (r: string[]) => r.map(l => [...l].reverse().join(''));
export const flipY = (r: string[]) => [...r].reverse();
export const turn = (r: string[]) => flipX(flipY(r));   // half a turn (not a mirror image)

/** A leafy sprig wrapping a top-left corner (the corner sits about 4 pixels in). */
export const SPRIG = [
  '......HL..........',
  '....HLLG...HL.....',
  '...LLGGD..LLGD....',
  '..LGGDD.SSGGD.....',
  '..GGD.SS..DD..HL..',
  '...D.SS.......LGG.',
  '....SS.....SSSGGD.',
  '...SS.....S...DD..',
  '..LS.HL..S........',
  '.HLS.LGG..........',
  'LLGSGGD...........',
  'LGGS.D............',
  '.GDS..............',
  '..DS..............',
  '...S..............',
  '.HSS..............',
  'LLGD..............',
  'LGGD..............',
  '.DD...............',
];
export const GREEN = { H: 'fill="#d7f59a"', L: 'fill="#8fd06a"', G: 'fill="#4f9a4a"', D: 'fill="#2d6438"', S: 'fill="#3d5a2e"' };
export const sprig = (rows: string[] = SPRIG) => pix(rows, GREEN);

/** A card's corner piece (top-left): a bevelled block with a diamond set in
 *  it, and two arms along the frame's line that taper into it. Outlined dark.
 *  The line runs through row and column 6. */
export const CORNER = [
  '..OOOOOOO......',
  '.OHHHHHHHO.....',
  'OHHCCCCCSSO....',
  'OHCCCKCCCSO....',
  'OHCCKKKCCSOOO..',
  'OHCKKHKKCSHHHOO',
  'OHCCKKKCCSCCCCC',
  'OHCCCKCCCSSSSOO',
  'OHSCCCCCSSOOO..',
  '.OSSSSSSSO.....',
  '..OOOHCSO......',
  '....OHCSO......',
  '....OHCSO......',
  '.....OCO.......',
  '.....OCO.......',
];
/** A small diamond stud set on a line (its middle row sits on the line). */
export const STUD = [
  '...O...',
  '..OHO..',
  '.OHCSO.',
  'OHCKCSO',
  '.OCCSO.',
  '..OSO..',
  '...O...',
];
const CREAM = { H: 'fill="#fffaec"', C: 'fill="#e9dcb4"', S: 'fill="#b0a076"', K: 'fill="#0d3a44"', O: 'fill="#08242c"' };
const GREY = { H: 'fill="#d8dde6"', C: 'fill="#9aa3b4"', S: 'fill="#6e7686"', K: 'fill="#0d3a44"', O: 'fill="#08242c"' };
export const corner = (rows: string[], grey = false) => pix(rows, grey ? GREY : CREAM);

/** A line that's solid by the thing it leaves from, then breaks into dashes and
 *  dots further and further apart, fainter as they go (drawn going right;
 *  flipX for the left side). Two rows: the line, and a dark line under it. */
export function fadingLine(): string {
  const marks: [number, number][] = [[12, 0], [4, 0], [3, 0], [2, 1], [2, 1], [1, 2], [1, 2], [1, 3], [1, 3], [1, 4], [1, 4], [1, 5]];
  const gaps = [1, 1, 2, 2, 3, 3, 4, 5, 6, 8, 10, 13];
  const LEVELS = 'abcdef', SHADES = 'ABCDEF';
  let top = '', under = '';
  marks.forEach(([n, fade], i) => {
    top += LEVELS[fade].repeat(n) + '.'.repeat(gaps[i]);
    under += SHADES[fade].repeat(n) + '.'.repeat(gaps[i]);
  });
  const fills: Record<string, string> = {};
  [...LEVELS].forEach((c, i) => { fills[c] = `fill="#e9dcb4" fill-opacity="${(1 - i * 0.1).toFixed(2)}"`; });
  [...SHADES].forEach((c, i) => { fills[c] = `fill="#0d3a44" fill-opacity="${(0.8 * (1 - i * 0.08)).toFixed(2)}"`; });
  return pix([top, under], fills);
}
