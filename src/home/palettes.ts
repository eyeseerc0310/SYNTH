// palettes.ts (HOMEBASE) — the light in the room. Morning, day, golden hour
// and night: how bright the room is and its colour, the sun through the
// window (its colour, strength and slant), the sky in the window, and the
// panel's colours. "Live" follows the visitor's clock. At night the room is
// lit by the lamp, the screens and the LEDs.

import { glideAll, hexes, type RGB, type UiColours } from '../shared/colour';

export interface Light extends UiColours {
  name: string;
  amb: RGB;          // the room's light (a multiplier: 1 = as painted)
  sun: RGB;          // the window's light on the desk (added)
  slant: number;     // how far the window's light leans (art pixels across per pixel down)
  sky: RGB[];        // the window: top to bottom
  stars: number;     // 0–1
  lamp: number;      // how much the lamp adds when it's on (at night it's most of the light)
  glow: number;      // how much the LEDs and screens light what's round them
}

const ui = (bg: string, line: string, text: string, dim: string, acc: string, ink: string, fill: string, fillDim: string) => {
  const [uiBg, uiLine, uiText, uiDim, uiAcc, uiInk, uiFill, uiFillDim] = hexes(bg, line, text, dim, acc, ink, fill, fillDim);
  return { uiBg, uiLine, uiText, uiDim, uiAcc, uiInk, uiFill, uiFillDim };
};

export const LIGHTS: Light[] = [
  { name: 'Morning', amb: [0.78, 0.8, 0.86], sun: [0.32, 0.28, 0.2], slant: -0.55, sky: hexes('#9cc6e8', '#cfe2ee', '#f3e3c4'), stars: 0, lamp: 0.25, glow: 0.15,
    ...ui('#2a2f38', '#e9dcc0', '#f4ead6', '#b6ac98', '#f2c46a', '#2a2522', '#f2c46a', '#7d6c4a') },
  { name: 'Day', amb: [0.92, 0.92, 0.9], sun: [0.3, 0.29, 0.25], slant: -0.15, sky: hexes('#6fb0e8', '#a6d0f0', '#d8ecf6'), stars: 0, lamp: 0.2, glow: 0.1,
    ...ui('#262b33', '#e9e0cc', '#f6efe0', '#b4ad9e', '#7fc4e8', '#20262c', '#7fc4e8', '#4d6a7a') },
  { name: 'Golden', amb: [0.74, 0.62, 0.55], sun: [0.55, 0.34, 0.14], slant: 0.6, sky: hexes('#5e6aa8', '#e08a5e', '#f6c46e'), stars: 0, lamp: 0.45, glow: 0.3,
    ...ui('#2e2424', '#f0d2a8', '#f8e6cc', '#c0a088', '#f0965e', '#2b1d18', '#f0965e', '#7a4e36') },
  { name: 'Night', amb: [0.2, 0.22, 0.34], sun: [0.04, 0.05, 0.09], slant: 0.2, sky: hexes('#0b1026', '#141c3a', '#22264a'), stars: 1, lamp: 1, glow: 1,
    ...ui('#14141e', '#d9c9a6', '#efe4cc', '#968c7a', '#f2b45e', '#1c1712', '#f2b45e', '#6a5030') },
];
export const LIVE = LIGHTS.length;
/** The clock's hours and the light at each (glided between). */
export const LIVE_KEYS: [number, number][] = [[0, 3], [5.5, 3], [7.5, 0], [10, 1], [16.5, 1], [19, 2], [20.5, 3], [24, 3]];
export const glide = (a: Light, b: Light, k: number): Light => glideAll(a, b, k);
