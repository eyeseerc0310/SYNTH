// config.js — the things you are most likely to want to change.

// The name printed on the badge and shown when the screen boots.
export const DEVICE_NAME = 'ORBIT-29';

// Lowest note of the 29-key keybed at octave 0 (48 = C3). The keys run C–E.
export const KEYBED_BASE_NOTE = 48;
export const KEY_COUNT = 29;

// Max simultaneous voices.
export const MAX_VOICES = 8;

// The panel palette (also in css/style.css as custom properties).
export const PALETTE = {
  cream: '#F2E6CF', warmGrey: '#CFC4B0', chocolate: '#2A1A12',
  orange: '#D9622B', mustard: '#E0A526', avocado: '#7A8B3A',
  teal: '#2F6F73', rose: '#C8566B',
};

// Brighter versions of the same hues for the dark screen, where the panel
// colours would look muddy.
export const SCREEN = {
  bg: '#0d0907', cream: '#F4E7CC', dim: 'rgba(244,231,204,0.28)',
  orange: '#FF7B3E', mustard: '#FFC447', avocado: '#B4C85C',
  teal: '#5CC4C6', rose: '#F2829A', red: '#FF4A3D',
};

// Knob cap colours, left to right.
export const KNOB_COLORS = ['orange', 'mustard', 'avocado', 'teal', 'rose'];
