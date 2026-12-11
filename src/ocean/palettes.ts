// palettes.ts — three small, soft palettes. The seabed and water use one
// 9-step ramp (deep teal → sea green → sand → light), dithered between steps,
// so the whole picture stays within a few colours like real pixel art; the
// creatures get warm accents.

import { glideAll, hex, hexes, type RGB, type UiColours } from '../shared/colour';
export { pack, shade, type RGB } from '../shared/colour';

export interface Palette extends UiColours {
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
  puffer: [RGB, RGB]; // a pufferfish: body, spots
  eel: [RGB, RGB];    // the moray: body, its dark mottling
  ray: [RGB, RGB, RGB]; // a stingray: back, its blue spots, its dark edge and tail
  crab: RGB;
  bubble: RGB;
  glow: RGB;          // bioluminescence
  star: RGB;          // starfish on the sand
  caustics: number;   // how strong the light patterns on the sand are
  light: number;      // overall brightness of the scene
  bio: number;        // how much things glow (night)
  // (and the controls' colours, uiBg…uiFillDim: shared/colour.ts)
}


export const PALETTES: Palette[] = [
  {
    name: 'Day',
    ramp: hexes('#0d3a44', '#11505a', '#18686a', '#2a8477', '#4f9f8a', '#8cc0a0', '#cfcca2', '#e9dcb4', '#fbf1d4'),
    foam: hex('#f3f7ef'), glint: hex('#ffffff'), speck: hex('#e6f3e6'),
    fish: hexes('#ff8758', '#ffb347', '#ffd76a'), tang: hexes('#2f63d8', '#7fa6ff', '#ffd23f'), silver: hex('#eef6f8'),
    jelly: hex('#f7a9c6'), weed: [hex('#2d6a3c'), hex('#4d9048')], grass: [hex('#4f9a4c'), hex('#7cbf62')], kelp: [hex('#6b6a24'), hex('#b0a23c')],
    coral: hexes('#ff7a6b', '#ffa94d', '#b77de0', '#ffd45e', '#ff5d8f'), rock: hexes('#e4dcc0', '#bdb79e', '#959480', '#64695c'), turtle: [hex('#7a5530'), hex('#8f9a5c')], crab: hex('#e0533a'),
    puffer: [hex('#e9c766'), hex('#6e4b2a')],
    eel: [hex('#8f8c3e'), hex('#3c3818')], ray: [hex('#bb9d6c'), hex('#3a8fe8'), hex('#5c4632')],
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
    jelly: hex('#e79ad9'), weed: [hex('#3b5747'), hex('#5c7a52')], grass: [hex('#5d7b58'), hex('#86a06c')], kelp: [hex('#5e5a32'), hex('#a3914c')],
    coral: hexes('#ff8576', '#ffb067', '#c48ad8', '#ffd98a', '#ff6f9b'), rock: hexes('#e6c6ae', '#b99c96', '#8a7684', '#5a4e66'), turtle: [hex('#5e4230'), hex('#a09a74')], crab: hex('#ee6a48'),
    puffer: [hex('#e6b874'), hex('#5c3f30')],
    eel: [hex('#8a7c4c'), hex('#382c22')], ray: [hex('#b4926e'), hex('#6f8fe6'), hex('#4c3a32')],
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
    jelly: hex('#89e6ff'), weed: [hex('#0f3229'), hex('#1b4a3a')], grass: [hex('#164a3a'), hex('#22604a')], kelp: [hex('#2c3a24'), hex('#4c5e34')],
    coral: hexes('#a86b71', '#a8815e', '#856ea0', '#b0a474', '#a5617b'), rock: hexes('#466466', '#344d51', '#273b42', '#1a2a32'), turtle: [hex('#3a2e20'), hex('#4f6a54')], crab: hex('#a8463a'),
    puffer: [hex('#8c7c4c'), hex('#2e2a20')],
    eel: [hex('#4c5632'), hex('#1a1e14')], ray: [hex('#5e5642'), hex('#3f78b4'), hex('#28241e')],
    bubble: hex('#8ef5ff'), glow: hex('#76ffde'), star: hex('#b0573a'),
    caustics: 0.14, light: 0.85, bio: 1,
    uiBg: hex('#040a15'), uiLine: hex('#4a9585'), uiText: hex('#cdeee6'), uiDim: hex('#7cc0ae'),
    uiAcc: hex('#76ffde'), uiInk: hex('#040a15'), uiFill: hex('#4a9585'), uiFillDim: hex('#1f4a4a'),
  },
];

/** Move palette `cur` a step toward `to` (colours glide when you switch). */
export const glide = (cur: Palette, to: Palette, k: number): Palette => glideAll(cur, to, k);
