// palettes.ts — three small, soft palettes. The seabed and water use one
// 9-step ramp (deep teal → sea green → sand → light), dithered between steps,
// so the whole picture stays within a few colours like real pixel art; the
// creatures get warm accents.

export type RGB = [number, number, number];

export interface Palette {
  name: string;
  ramp: RGB[];        // dark → light, 9 steps
  foam: RGB;
  glint: RGB;
  speck: RGB;
  fish: RGB[];        // small fish: warm accents (body, alt body, head)
  tang: RGB[];        // blue fish: body, belly, tail
  silver: RGB;        // the silver school
  jelly: RGB;
  weed: [RGB, RGB];
  grass: [RGB, RGB];
  kelp: [RGB, RGB];
  coral: RGB[];       // five coral colours
  rock: RGB[];        // rocks: lit, light, mid, shaded
  turtle: [RGB, RGB]; // shell, skin
  crab: RGB;
  bubble: RGB;
  glow: RGB;          // bioluminescence
  star: RGB;          // starfish on the sand
  caustics: number;   // how strong the light patterns on the sand are
  light: number;      // overall brightness of the scene
  bio: number;        // how much things glow (night)
  // the controls' colours, so the panel turns with the sea
  uiBg: RGB;          // the glass (drawn see-through)
  uiLine: RGB;        // borders, the chosen tab
  uiText: RGB;
  uiDim: RGB;         // labels
  uiAcc: RGB;         // Intensity, focus rings, START
  uiInk: RGB;         // text on light fills
  uiFill: RGB;        // a slider's fill (what you hear)
  uiFillDim: RGB;     // a layer's setting beyond what you hear
}

const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const hexes = (...s: string[]) => s.map(hex);

export const PALETTES: Palette[] = [
  {
    name: 'Day',
    ramp: hexes('#0d3a44', '#11505a', '#18686a', '#2a8477', '#4f9f8a', '#8cc0a0', '#cfcca2', '#e9dcb4', '#fbf1d4'),
    foam: hex('#f3f7ef'), glint: hex('#ffffff'), speck: hex('#e6f3e6'),
    fish: hexes('#ff8758', '#ffb347', '#ffd76a'), tang: hexes('#2f63d8', '#7fa6ff', '#ffd23f'), silver: hex('#eef6f8'),
    jelly: hex('#f7a9c6'), weed: [hex('#2d6a3c'), hex('#4d9048')], grass: [hex('#4f9a4c'), hex('#7cbf62')], kelp: [hex('#6b6a24'), hex('#9a9234')],
    coral: hexes('#ff7a6b', '#ffa94d', '#b77de0', '#ffd45e', '#ff5d8f'), rock: hexes('#e4dcc0', '#bdb79e', '#959480', '#64695c'), turtle: [hex('#7a5530'), hex('#8f9a5c')], crab: hex('#e0533a'),
    bubble: hex('#ecfdff'), glow: hex('#8ff7e4'), star: hex('#f47b4a'),
    caustics: 0.55, light: 1, bio: 0,
    uiBg: hex('#0d3a44'), uiLine: hex('#e9dcb4'), uiText: hex('#fbf1d4'), uiDim: hex('#bcdcc4'),
    uiAcc: hex('#ff9a5a'), uiInk: hex('#0d3a44'), uiFill: hex('#8cc0a0'), uiFillDim: hex('#3f7c70'),
  },
  {
    name: 'Dusk',
    ramp: hexes('#1a1c38', '#262c55', '#36466d', '#516683', '#7d7c92', '#b4928b', '#dcae8c', '#f0c79c', '#ffe1b8'),
    foam: hex('#ffeadb'), glint: hex('#fff1dc'), speck: hex('#f5d9c4'),
    fish: hexes('#ff7653', '#ffad5c', '#ffe08a'), tang: hexes('#4a5fc4', '#9aa6ef', '#ffcf6a'), silver: hex('#fbe8e2'),
    jelly: hex('#e79ad9'), weed: [hex('#3b5747'), hex('#5c7a52')], grass: [hex('#5d7b58'), hex('#86a06c')], kelp: [hex('#5e5a32'), hex('#8a7d44')],
    coral: hexes('#ff8576', '#ffb067', '#c48ad8', '#ffd98a', '#ff6f9b'), rock: hexes('#e6c6ae', '#b99c96', '#8a7684', '#5a4e66'), turtle: [hex('#5e4230'), hex('#a09a74')], crab: hex('#ee6a48'),
    bubble: hex('#ffe9f0'), glow: hex('#a3efff'), star: hex('#ff8a5c'),
    caustics: 0.38, light: 0.95, bio: 0.25,
    uiBg: hex('#1a1c38'), uiLine: hex('#f0c79c'), uiText: hex('#ffe8c8'), uiDim: hex('#d4b2a8'),
    uiAcc: hex('#ffb067'), uiInk: hex('#1a1c38'), uiFill: hex('#dcae8c'), uiFillDim: hex('#6e5d74'),
  },
  {
    name: 'Night',
    ramp: hexes('#040a15', '#061423', '#0a2032', '#0e2c3d', '#143a48', '#1c4c55', '#276163', '#357a72', '#4a9585'),
    foam: hex('#62f0d3'), glint: hex('#a8fff0'), speck: hex('#6ce8cf'),
    fish: hexes('#ff9e78', '#ffbf7a', '#ffe39b'), tang: hexes('#3f6fd0', '#7ea4f0', '#e0c25a'), silver: hex('#b4f0f4'),
    jelly: hex('#89e6ff'), weed: [hex('#0f3229'), hex('#1b4a3a')], grass: [hex('#164a3a'), hex('#22604a')], kelp: [hex('#2a3622'), hex('#3c4a2c')],
    coral: hexes('#a86b71', '#a8815e', '#856ea0', '#b0a474', '#a5617b'), rock: hexes('#466466', '#344d51', '#273b42', '#1a2a32'), turtle: [hex('#3a2e20'), hex('#4f6a54')], crab: hex('#a8463a'),
    bubble: hex('#8ef5ff'), glow: hex('#76ffde'), star: hex('#b0573a'),
    caustics: 0.14, light: 0.85, bio: 1,
    uiBg: hex('#040a15'), uiLine: hex('#4a9585'), uiText: hex('#cdeee6'), uiDim: hex('#7cc0ae'),
    uiAcc: hex('#76ffde'), uiInk: hex('#040a15'), uiFill: hex('#4a9585'), uiFillDim: hex('#1f4a4a'),
  },
];

const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Move palette `cur` a step toward `to` (colours glide when you switch). */
export function glide(cur: Palette, to: Palette, k: number): Palette {
  const out = { ...to } as Record<string, unknown>;
  for (const key of Object.keys(to) as (keyof Palette)[]) {
    const a = cur[key], b = to[key];
    if (typeof b === 'number') out[key] = (a as number) + (b - (a as number)) * k;
    else if (Array.isArray(b) && typeof b[0] === 'number') out[key] = mix(a as RGB, b as RGB, k);
    else if (Array.isArray(b)) out[key] = (b as RGB[]).map((c, i) => mix((a as RGB[])[i], c, k));
  }
  return out as unknown as Palette;
}

/** An RGB colour packed for a Uint32 view of ImageData (bytes R,G,B,A in memory). */
export const pack = (c: RGB): number => (0xff000000 | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) >>> 0;

/** A lighter or darker shade of a colour. */
export const shade = (c: RGB, k: number): RGB => (k >= 0 ? mix(c, [255, 255, 255], k) : [c[0] * (1 + k), c[1] * (1 + k), c[2] * (1 + k)]);
