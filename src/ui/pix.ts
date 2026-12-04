// pix.ts — tiny pixel-art icons drawn from text. Each character is one pixel:
// '.' is empty, any other character is filled (its look comes from `fills`).
// Neighbouring pixels in a row are merged into one rectangle.

const SOLID = 'fill="currentColor"';

export function pix(rows: string[], fills: Record<string, string> = {}): string {
  const w = Math.max(...rows.map(r => r.length));
  let body = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const c = row[x];
      if (c === '.' || c === ' ') { x++; continue; }
      let n = 1;
      while (row[x + n] === c) n++;
      body += `<rect x="${x}" y="${y}" width="${n}" height="1" ${fills[c] ?? SOLID}/>`;
      x += n;
    }
  });
  return `<svg viewBox="0 0 ${w} ${rows.length}" width="${w * 2}" height="${rows.length * 2}" shape-rendering="crispEdges" aria-hidden="true">${body}</svg>`;
}

/** The little fish that leads to the ocean. */
export const FISH = pix([
  '.....+++....',
  'X..XXXXXXX..',
  'XX.XXXXXX.X.',
  '.XXXXXXXXXXX',
  'XX.XXXXXXXX.',
  'X..XXXXXXX..',
  '.....+++....',
], { '+': 'fill="currentColor" fill-opacity=".6"' });
