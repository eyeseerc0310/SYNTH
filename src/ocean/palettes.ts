// palettes.ts — three small, soft palettes. The seabed and water use one
// 9-step ramp (deep teal → sea green → sand → light), dithered between steps,
// so the whole picture stays within a few colours like real pixel art.

export type RGB = [number, number, number];

export interface Palette {
  name: string;
  ramp: RGB[];        // dark → light, 9 steps
  foam: RGB;
  glint: RGB;
  speck: RGB;
  fish: RGB[];        // warm accents
  jelly: RGB;
  weed: [RGB, RGB];
  bubble: RGB;
  glow: RGB;          // bioluminescence
  star: RGB;          // starfish on the sand
  caustics: number;   // how strong the light patterns on the sand are
  light: number;      // overall brightness of the scene
  bio: number;        // how much things glow (night)
}

const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

export const PALETTES: Palette[] = [
  {
    name: 'Day',
    ramp: ['#0d3a44', '#11505a', '#18686a', '#2a8477', '#4f9f8a', '#8cc0a0', '#cfcca2', '#e9dcb4', '#fbf1d4'].map(hex),
    foam: hex('#f3f7ef'), glint: hex('#ffffff'), speck: hex('#e6f3e6'),
    fish: ['#ff8758', '#ffb347', '#ffd76a'].map(hex),
    jelly: hex('#f7a9c6'), weed: [hex('#2d6a3c'), hex('#4d9048')], bubble: hex('#ecfdff'),
    glow: hex('#8ff7e4'), star: hex('#f47b4a'),
    caustics: 0.55, light: 1, bio: 0,
  },
  {
    name: 'Dusk',
    ramp: ['#1a1c38', '#262c55', '#36466d', '#516683', '#7d7c92', '#b4928b', '#dcae8c', '#f0c79c', '#ffe1b8'].map(hex),
    foam: hex('#ffeadb'), glint: hex('#fff1dc'), speck: hex('#f5d9c4'),
    fish: ['#ff7653', '#ffad5c', '#ffe08a'].map(hex),
    jelly: hex('#e79ad9'), weed: [hex('#3b5747'), hex('#5c7a52')], bubble: hex('#ffe9f0'),
    glow: hex('#a3efff'), star: hex('#ff8a5c'),
    caustics: 0.38, light: 0.95, bio: 0.25,
  },
  {
    name: 'Night',
    ramp: ['#040a15', '#061423', '#0a2032', '#0e2c3d', '#143a48', '#1c4c55', '#276163', '#357a72', '#4a9585'].map(hex),
    foam: hex('#62f0d3'), glint: hex('#a8fff0'), speck: hex('#6ce8cf'),
    fish: ['#ff9e78', '#ffbf7a', '#ffe39b'].map(hex),
    jelly: hex('#89e6ff'), weed: [hex('#0f3229'), hex('#1b4a3a')], bubble: hex('#8ef5ff'),
    glow: hex('#76ffde'), star: hex('#b0573a'),
    caustics: 0.14, light: 0.85, bio: 1,
  },
];

const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Move palette `cur` a step toward `to` (colours glide when you switch). */
export function glide(cur: Palette, to: Palette, k: number): Palette {
  return {
    name: to.name,
    ramp: cur.ramp.map((c, i) => mix(c, to.ramp[i], k)),
    foam: mix(cur.foam, to.foam, k), glint: mix(cur.glint, to.glint, k), speck: mix(cur.speck, to.speck, k),
    fish: cur.fish.map((c, i) => mix(c, to.fish[i], k)),
    jelly: mix(cur.jelly, to.jelly, k), weed: [mix(cur.weed[0], to.weed[0], k), mix(cur.weed[1], to.weed[1], k)],
    bubble: mix(cur.bubble, to.bubble, k), glow: mix(cur.glow, to.glow, k), star: mix(cur.star, to.star, k),
    caustics: cur.caustics + (to.caustics - cur.caustics) * k,
    light: cur.light + (to.light - cur.light) * k,
    bio: cur.bio + (to.bio - cur.bio) * k,
  };
}

/** An RGB colour packed for a Uint32 view of ImageData (bytes R,G,B,A in memory). */
export const pack = (c: RGB): number => (0xff000000 | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) >>> 0;
