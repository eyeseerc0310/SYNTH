// patterns.ts — the beat's styles, and the patterns each layer makes from
// them. A style is a set of rules written as little grids of sixteen steps
// (one bar of 16th notes). Most letters always play; some are maybes
// (MAYBES, below), kept or dropped by how busy the pattern is. Each layer picks one
// of its style's grids as its MOTIF (the part you'd hum) and keeps it; the
// maybes, the velocities and the bar ends vary around it every 4, 8 and 16
// bars, so the groove evolves but stays recognisable. "New pattern" picks
// new motifs.

import { rng } from '../shared/noise';

export type StyleId = 'lofi' | 'house' | 'breaks' | 'dub' | 'down' | 'firefly';
export type Kit = 'soft' | 'punchy' | 'dusty' | 'electronic';
export type BassSound = 'sub' | 'pluck' | 'acid';
export type ChordPlay = 'pad' | 'stab' | 'keys';

export interface Style {
  id: StyleId;
  name: string;
  bpm: number;
  swing: number;          // 0–100
  kit: Kit;
  bass: BassSound;
  chords: ChordPlay;
  ninth: boolean;         // chords with a 9th (softer, jazzier)
  /** Kick: X strong, x softer, o maybe. */
  kick: string[];
  /** Snare: X snare (or clap), r rim, g a maybe ghost note. */
  snare: string[];
  clap: boolean;          // the backbeat is a clap
  /** Hats: x closed, o open, c a maybe closed, p a maybe open. */
  hats: string[];
  /** Perc (all maybes): s shaker, w woodblock, t tom, k click. */
  perc: string[];
  /** Bass: R root, 5 fifth, O octave up, 3 the chord's third, ~ slide into the next, r a maybe root. */
  bassLine: string[];
  /** Chord stabs (for stab and keys): X on, x softer, small o maybe. */
  stabs: string[];
  delay: number;          // how much echo the style likes (0–1)
  /** A level trim (dB) so every style plays about as loud as the others (measured at its preset, in the groove: about −15 dB). */
  trim: number;
}

export const STYLES: Record<StyleId, Style> = {
  lofi: {
    id: 'lofi', name: 'Lo-fi', bpm: 82, swing: 58, kit: 'dusty', bass: 'sub', chords: 'keys', ninth: true,
    kick: ['X......x..X.....', 'X.......X.x.....', 'X......xo.X...o.', 'X.o....x..X..o..'],
    snare: ['....X.g.....X..g', '....X......gX...', '..g.X.....g.X.g.'], clap: false,
    hats: ['x.x.x.x.x.x.x.x.', 'x.xcx.x.x.xcx.x.', 'x.x.xcx.x.x.xcxc'],
    perc: ['..........k.....', 's.s.s.s.s.s.s.s.', '......w.......k.'],
    bassLine: ['R......5..R.....', 'R.......R.3.....', 'R......5..r...O.'],
    stabs: ['X.......x.......', 'X......x..o.....', 'X.....o.x.......'],
    delay: 0.25, trim: -2.6,
  },
  house: {
    id: 'house', name: 'House', bpm: 122, swing: 12, kit: 'punchy', bass: 'pluck', chords: 'stab', ninth: false,
    kick: ['X...X...X...X...', 'X...X...X...X..o', 'X...X...X.o.X...'],
    snare: ['....X.......X...', '....X.......X..g', '....X..g....X...'], clap: true,
    hats: ['ccx.ccx.ccx.ccx.', '..o...o...o...o.', 'xcoxxcoxxcoxxcox'],
    perc: ['s.s.s.s.s.s.s.s.', '.k.w...k.k.w....', '......t.......t.'],
    bassLine: ['..R...R...R...R.', '..R..rR...R..5R.', '.rR...O...R...5.'],
    stabs: ['...x..x....x..x.', '..X.....X.....o.', '...X......X.....'],
    delay: 0.3, trim: 0.5,
  },
  breaks: {
    id: 'breaks', name: 'Breakbeat', bpm: 128, swing: 20, kit: 'punchy', bass: 'acid', chords: 'pad', ninth: false,
    kick: ['X.........X.....', 'X.X.......X..o..', 'X.........Xo..o.'],
    snare: ['....X..g.g..X..g', '....X.g....gX.g.', '....X..g.g.gX...'], clap: false,
    hats: ['x.xcx.xcx.xcx.xc', 'xcxcxoxcxcxcxoxc', 'x.x.x.o.x.x.x.o.'],
    perc: ['.....k.....k....', '......t.....w..t', 's.ss.ss.s.ss.ss.'],
    bassLine: ['R.RO..R5.R~O..R.', 'R..R~5..R.O..R5.', 'R.R.O~R.5.R..O~R'],
    stabs: ['X.......X.......'],
    delay: 0.2, trim: 1.4,
  },
  dub: {
    id: 'dub', name: 'Dub', bpm: 74, swing: 28, kit: 'soft', bass: 'sub', chords: 'stab', ninth: false,
    kick: ['X.......X.......', 'X.......X.....o.', 'X......oX.......'],
    snare: ['........r.......', '........X.......', '....r...X...r...'], clap: false,
    hats: ['x.x.x.x.x.x.x.x.', 'x.xcx.x.x.xcx.o.', '..x...x...x...x.'],
    perc: ['......w.......w.', '..k...k...k...k.', '.......t......t.'],
    bassLine: ['R..R....5..O....', 'R.....R.5...3...', 'R...R..5..O..R..'],
    stabs: ['..X...X...X...X.', '..X...X...X...o.'],
    delay: 0.7, trim: -4.2,
  },
  down: {
    id: 'down', name: 'Downtempo', bpm: 94, swing: 30, kit: 'soft', bass: 'pluck', chords: 'pad', ninth: true,
    kick: ['X.....X...x.....', 'X.....x...X..o..', 'X..o..X...x.....'],
    snare: ['........X.......', '........X.....g.', '....g...X.......'], clap: false,
    hats: ['x.x.x.x.x.x.x.x.', 'xcx.xcx.xcx.xcx.', 'x...x...x...x...'],
    perc: ['s.ss.ss.s.ss.ss.', '...w.......w....', 'k.....k.....k...'],
    bassLine: ['R.....R...5.....', 'R.....r...5...3.', 'R..r..R...5.....'],
    stabs: ['X.......X.......'],
    delay: 0.4, trim: 4.5,
  },
  firefly: {
    id: 'firefly', name: 'Minimal', bpm: 100, swing: 18, kit: 'electronic', bass: 'sub', chords: 'pad', ninth: true,
    kick: ['X.......X.......', 'X.......X.....o.', 'X.....o.X.......'],
    snare: ['............r...', '....r.......r...', '............X...'], clap: false,
    hats: ['..x...x...x...x.', '..x.c.x...x.c.x.', 'c.x.c.x.c.x.c.x.'],
    perc: ['k...k...k...k...', '...k.....k....k.', '......w.........'],
    bassLine: ['R...............', 'R.......5.......', 'R.........r.....'],
    stabs: ['X...............'],
    delay: 0.5, trim: -0.8,
  },
};

export interface Hit { v: number; k: string }
export type Grid = (Hit | null)[];

/** A layer's motif: one of its style's grids, kept until "New pattern". */
export interface Motif { grid: string; seed: number }

/** Which letters are maybes, for each layer. */
export const MAYBES = { kick: 'o', snare: 'g', hats: 'cp', perc: 'swtk', bass: 'r', stabs: 'o' } as const;

/**
 * One bar of a layer: the motif's sure hits always, its maybes by how busy
 * (each bar the same maybes, until the variation that's due changes them).
 * `bar` counts bars from the start of the pattern: at the end of every 4
 * bars a small change, every 8 a bigger one, every 16 the maybes are drawn
 * afresh (the groove evolves around the motif).
 */
export function barOf(m: Motif, bar: number, busy: number, maybes: string): Grid {
  const era = Math.floor(bar / 16);                     // the maybes stay the same for 16 bars
  const r = rng(m.seed * 7919 + era * 104729);
  const keep = Array.from({ length: 16 }, () => r());
  const vr = rng(m.seed * 31 + bar * 977);              // this bar's own little differences
  const out: Grid = [];
  for (let i = 0; i < 16; i++) {
    const c = m.grid[i] ?? '.';
    if (c === '.' || c === '-') { out.push(null); continue; }
    const maybe = maybes.includes(c);
    if (maybe && keep[i] > busy) { out.push(null); continue; }
    const strong = c === 'X' || c === 'R';
    out.push({ k: c, v: Math.min(1, (strong ? 0.95 : maybe ? 0.62 : 0.8) + (vr() - 0.5) * 0.12) });
  }
  // the end of a phrase: a little change in the last beat
  const p4 = bar % 4 === 3, p8 = bar % 8 === 7, p16 = bar % 16 === 15;
  if (p4 || p8 || p16) {
    const n = p16 ? 3 : p8 ? 2 : 1;
    for (let j = 0; j < n; j++) {
      const i = 12 + Math.floor(vr() * 4);
      if (out[i]) { if (vr() < 0.5) out[i] = null; }
      else {
        // borrow a hit from the motif's own vocabulary
        const letters = [...m.grid].filter(ch => ch !== '.' && ch !== '-');
        if (letters.length) out[i] = { k: letters[Math.floor(vr() * letters.length)], v: 0.55 + vr() * 0.2 };
      }
    }
  }
  return out;
}

/** A new motif for a layer (a different grid when there is one, and a new seed). */
export function newMotif(grids: string[], was?: Motif): Motif {
  let i = Math.floor(Math.random() * grids.length);
  if (was && grids.length > 1 && grids[i] === was.grid) i = (i + 1) % grids.length;
  return { grid: grids[i], seed: Math.floor(Math.random() * 1e6) };
}
