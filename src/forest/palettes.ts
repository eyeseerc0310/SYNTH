// palettes.ts — the forest floor's four times of day. The ground uses short
// ramps (soil, moss, leaf litter, stone), dithered between steps so the
// picture stays within a few colours like real pixel art; the life on it
// gets small bright accents. At Night the light comes mostly from fireflies
// and glowing mushrooms.

import { glideAll, hex, hexes, type RGB, type UiColours } from '../shared/colour';
export { pack, shade, type RGB } from '../shared/colour';

export interface Palette extends UiColours {
  name: string;
  soil: RGB[];        // dark → light, 6 steps
  moss: RGB[];        // dark → light, 5 steps
  litter: RGB[][];    // fallen leaves: three kinds, each dark → light (3 steps)
  stone: RGB[];       // shaded → lit, 4 steps
  twig: RGB[];        // dark, light
  root: RGB[];        // dark, light (and its glow comes from `glow`)
  sky: RGB[];         // the sky in the puddles: dark, light
  light: RGB;         // the sunlight's colour (dappled through the canopy)
  sun: number;        // how strong the dappled light is
  dark: number;       // how dark the shade is (0 none … 1 black)
  cap: RGB[][];       // mushroom caps: three kinds, each dark → light (3 steps)
  stem: RGB;
  spot: RGB;
  flower: RGB[];      // petals, one per chord (shifts as the chord changes)
  eye: RGB;           // a flower's middle
  fern: RGB[];        // dark → light (3)
  grass: RGB[];       // dark → light (3)
  ant: RGB;
  beetle: RGB[];      // shell dark, light, sheen
  lady: RGB[];        // red, its spots
  cricket: RGB[];     // dark, light
  wing: RGB[];        // butterfly: two colours, and the dragonfly's blue
  worm: RGB[];        // dark, light
  web: RGB;
  glow: RGB;          // fireflies, glowing mushrooms
  pollen: RGB;
  spore: RGB;
  bio: number;        // how much things glow (night)
}

export const PALETTES: Palette[] = [
  {
    name: 'Morning',
    soil: hexes('#2a1d17', '#3b2a1f', '#4f3826', '#66492f', '#7e5d3c', '#9a7650'),
    moss: hexes('#25401f', '#335a26', '#447330', '#5c8c37', '#7fa548'),
    litter: [hexes('#6e3b1f', '#a05a2a', '#d08a3c'), hexes('#7a6224', '#b0923a', '#dcc067'), hexes('#5a2e2a', '#8c4434', '#bf6a48')],
    stone: hexes('#56545a', '#7d7b80', '#a7a3a2', '#d6d0c4'),
    twig: hexes('#3a2618', '#7a5a3a'), root: hexes('#4a3020', '#8a6440'),
    sky: hexes('#8fb8d8', '#e0eef5'),
    light: hex('#fff1c8'), sun: 0.5, dark: 0.32,
    cap: [hexes('#8c1e1e', '#c8352a', '#ee6a4a'), hexes('#6e4626', '#9c6a3a', '#c8975a'), hexes('#b88a4c', '#dcb877', '#f4e2b0')],
    stem: hex('#efe3c8'), spot: hex('#fff8ec'),
    flower: hexes('#ffd23f', '#ff8fb1', '#b58cff', '#7fd0ff', '#ff9f5a'), eye: hex('#f6c64a'),
    fern: hexes('#2e5a2a', '#4f8a3a', '#86c062'), grass: hexes('#3b6a2a', '#68a03c', '#a8d468'),
    ant: hex('#241612'), beetle: hexes('#173a3c', '#2f7a6c', '#9fe0c8'), lady: hexes('#e2392b', '#1c1210'),
    cricket: hexes('#3f6a2a', '#8cbf4a'), wing: hexes('#ffb347', '#fff0c0', '#5ab8ff'), worm: hexes('#b8606a', '#e8a0a0'),
    web: hex('#eef4f4'), glow: hex('#e9ff9a'), pollen: hex('#fff4a0'), spore: hex('#efe6d0'),
    bio: 0,
    uiBg: hex('#1f2a1a'), uiLine: hex('#e9dcb4'), uiText: hex('#f8f1dc'), uiDim: hex('#b9b08e'), uiAcc: hex('#ffd36a'),
    uiInk: hex('#1c2416'), uiFill: hex('#a8d468'), uiFillDim: hex('#4c6a34'),
  },
  {
    name: 'Afternoon',
    soil: hexes('#30201a', '#452f22', '#5c412b', '#775537', '#926d45', '#b08a5a'),
    moss: hexes('#26421c', '#355e22', '#47792a', '#619534', '#88b244'),
    litter: [hexes('#7a3e1c', '#b4602a', '#e69a40'), hexes('#806426', '#bc9c3c', '#ecd070'), hexes('#642e26', '#9c4a32', '#d4744a')],
    stone: hexes('#5a5656', '#858180', '#b1ada6', '#e4ddcc'),
    twig: hexes('#3e2818', '#84603c'), root: hexes('#503420', '#946a42'),
    sky: hexes('#6aa8e0', '#cfe6ff'),
    light: hex('#fff8dc'), sun: 0.62, dark: 0.38,
    cap: [hexes('#901e1a', '#d23a2a', '#f8784e'), hexes('#704424', '#a46c38', '#d4a05e'), hexes('#bc8c4a', '#e2bc78', '#faecbc')],
    stem: hex('#f4ead2'), spot: hex('#fffcf2'),
    flower: hexes('#ffdc3f', '#ff7fa8', '#a97cff', '#62c8ff', '#ff8f4a'), eye: hex('#f8c840'),
    fern: hexes('#2e5e26', '#4f9436', '#8acc5e'), grass: hexes('#3c6e26', '#6aa83a', '#b0dc66'),
    ant: hex('#201410'), beetle: hexes('#14363a', '#2a7e6c', '#a8f0d0'), lady: hexes('#ea3a2a', '#1a100e'),
    cricket: hexes('#3e6e26', '#94c84a'), wing: hexes('#ffa83a', '#fff4cc', '#4ab0ff'), worm: hexes('#bc5e66', '#eca2a0'),
    web: hex('#f4f8f6'), glow: hex('#ecff9c'), pollen: hex('#fff6a6'), spore: hex('#f2ead6'),
    bio: 0,
    uiBg: hex('#22301c'), uiLine: hex('#ecdfb6'), uiText: hex('#faf4e0'), uiDim: hex('#bdb48e'), uiAcc: hex('#ffd860'),
    uiInk: hex('#1c2614'), uiFill: hex('#b0dc66'), uiFillDim: hex('#4e6e32'),
  },
  {
    name: 'Dusk',
    soil: hexes('#22161a', '#33212a', '#462e32', '#5c3e3a', '#765244', '#926a50'),
    moss: hexes('#263a26', '#35522c', '#4c6c32', '#6c8a3e', '#a2a85a'),
    litter: [hexes('#5e2a22', '#904634', '#c26a44'), hexes('#6a4e2a', '#9a7638', '#c8a058'), hexes('#4c2430', '#7a3640', '#aa544c')],
    stone: hexes('#45404e', '#69627a', '#938aa0', '#c8b6b8'),
    twig: hexes('#2e1e1c', '#6a4a3a'), root: hexes('#3e2622', '#7c5442'),
    sky: hexes('#c86a6a', '#ffcc94'),
    light: hex('#ffb87a'), sun: 0.42, dark: 0.45,
    cap: [hexes('#701a24', '#a82e34', '#d85a4c'), hexes('#5a3626', '#86563a', '#b07e56'), hexes('#9a7048', '#c09870', '#e8c8a0')],
    stem: hex('#e2cdb8'), spot: hex('#fbe8dc'),
    flower: hexes('#ffc24a', '#ff7a9a', '#b07cf0', '#6ab8f0', '#ff8a5a'), eye: hex('#f2b040'),
    fern: hexes('#263e26', '#3e6232', '#6c9452'), grass: hexes('#30502a', '#567c36', '#8cac5a'),
    ant: hex('#1a0e10'), beetle: hexes('#1c2c40', '#3a5c7a', '#b0c8f0'), lady: hexes('#d6342e', '#140c0c'),
    cricket: hexes('#36522a', '#7c9c48'), wing: hexes('#ff9a5a', '#ffe0c0', '#6aa8f0'), worm: hexes('#a85a64', '#d89496'),
    web: hex('#ffe8d8'), glow: hex('#f4ff9a'), pollen: hex('#ffe09a'), spore: hex('#ecd6c8'),
    bio: 0.3,
    uiBg: hex('#2a1e26'), uiLine: hex('#f0d4b4'), uiText: hex('#fff0e0'), uiDim: hex('#c4a898'), uiAcc: hex('#ffb070'),
    uiInk: hex('#241820'), uiFill: hex('#e8a070'), uiFillDim: hex('#6a4a4a'),
  },
  {
    name: 'Night',
    soil: hexes('#0c0d14', '#14161f', '#1c1f2a', '#252a36', '#303744', '#3e4654'),
    moss: hexes('#0e1a1a', '#142624', '#1c342e', '#284638', '#3a5c44'),
    litter: [hexes('#1e1618', '#2e2224', '#423234'), hexes('#22201a', '#343024', '#4a4434'), hexes('#1e1420', '#2c1e2c', '#40303c')],
    stone: hexes('#1c1e2a', '#2a2e3e', '#3e4458', '#5c6680'),
    twig: hexes('#12100e', '#2c2a2a'), root: hexes('#161418', '#2e2a30'),
    sky: hexes('#141c34', '#3c4c78'),
    light: hex('#a8c4ff'), sun: 0.2, dark: 0.5,
    cap: [hexes('#2a1a30', '#42305a', '#6a58a0'), hexes('#1e2a2e', '#2e4a4e', '#4a7a78'), hexes('#2c3a2e', '#4a6a4c', '#7aa07a')],
    stem: hex('#6a7a8a'), spot: hex('#bfffe8'),
    flower: hexes('#d8f07a', '#a8c8ff', '#c8a0ff', '#7ae8e0', '#f0d080'), eye: hex('#e8ff9a'),
    fern: hexes('#0e2420', '#1a3c34', '#2e5a4a'), grass: hexes('#10261e', '#1c3c2c', '#2e5a40'),
    ant: hex('#06070a'), beetle: hexes('#0e1626', '#22385a', '#7ab0ff'), lady: hexes('#8a2a3a', '#08080c'),
    cricket: hexes('#14301e', '#2e5a34'), wing: hexes('#a0b8ff', '#e0f0ff', '#7af0e0'), worm: hexes('#4a3a4a', '#7a5a6a'),
    web: hex('#a8c0e0'), glow: hex('#d8ff6a'), pollen: hex('#d8ff8a'), spore: hex('#8affd8'),
    bio: 1,
    uiBg: hex('#121828'), uiLine: hex('#c8d4f0'), uiText: hex('#eef2ff'), uiDim: hex('#8a96b8'), uiAcc: hex('#d8ff6a'),
    uiInk: hex('#0c1020'), uiFill: hex('#9ad86a'), uiFillDim: hex('#2e4a3a'),
  },
];

/** Move palette `cur` a step toward `to` (colours glide when you switch). */
export const glide = (cur: Palette, to: Palette, k: number): Palette => glideAll(cur, to, k);

/** The palette setting that follows the clock: Night, Morning, Afternoon, Dusk through the day. */
export const LIVE = 4;
export const LIVE_KEYS: [number, number][] = [[0, 3], [4.8, 3], [6.5, 0], [10.5, 0], [12.5, 1], [16.5, 1], [18.8, 2], [20.6, 3], [24, 3]];
