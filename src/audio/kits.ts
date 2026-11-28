// kits.ts — the drum kits: 16 pads each, every sound described by a recipe
// that drums.ts turns into oscillators, noise and envelopes (no samples).
//
// Pad layout (the same in every kit, so beats survive a kit change):
//   0 Kick   1 Snare   2 Clap    3 Rim     4 Closed hat  5 Open hat  6 Crash  7 Shaker
//   8 Low tom 9 Mid tom 10 High tom 11 Cowbell 12 Perc 1  13 Perc 2   14 Extra 15 FX
// Pads play from MIDI notes 36–51 (the usual range of a 16-pad controller).
//
// A recipe's numbers:
//   f      the main frequency in Hz (what PITCH shifts)
//   decay  how long it rings, in seconds (what LENGTH scales)
//   sweep  kick/tom/zap: the pitch starts this many times higher…
//   bend   …and falls back over roughly this many seconds
//   noise  how much noise is mixed in (0–1)
//   tone   brightness: where the filters sit (0–1)
//   level  loudness relative to the other pads
//   choke  pads with the same choke group cut each other off (the closed hat
//          silences a ringing open hat, as on a real hi-hat)

export type DrumType =
  | 'kick' | 'snare' | 'clap' | 'rim' | 'hat' | 'cymbal' | 'shaker'
  | 'tom' | 'cowbell' | 'perc' | 'clave' | 'zap' | 'tamb' | 'blip';

export interface DrumDef {
  type: DrumType;
  name: string;
  f: number;
  decay: number;
  sweep?: number;
  bend?: number;
  noise?: number;
  tone?: number;
  level?: number;
  choke?: number;
}

/** The kit's shared colour: everything plays through this. */
export interface KitBus {
  drive: number;    // 0–1 saturation (punch, grit)
  tone: number;     // low-pass cutoff in Hz (darker below ~6 kHz)
  crush: number;    // bit depth for a lo-fi crunch; 0 = off
  room: number;     // 0–1 how much of the room you hear
  size: number;     // 0–1 room size
}

export interface Kit { name: string; about: string; bus: KitBus; pads: DrumDef[] }

export const DRUM_NOTE = 36;
export const PAD_COUNT = 16;
/** Which pad a note plays: 36–51 directly; other notes wrap around. */
export const padFor = (note: number): number => (((note - DRUM_NOTE) % PAD_COUNT) + PAD_COUNT) % PAD_COUNT;

/** Short names for the pads (keys, GROOVE pads, the SOUND grid). */
export const PAD_SHORT = ['KICK', 'SNARE', 'CLAP', 'RIM', 'C-HAT', 'O-HAT', 'CRASH', 'SHAKE', 'TOM L', 'TOM M', 'TOM H', 'BELL', 'PERC1', 'PERC2', 'EXTRA', 'FX'];

const HATS = 1; // choke group

export const KITS: Kit[] = [
  {
    name: '808', about: 'Long booming kick, soft snare, sizzling hats',
    bus: { drive: 0.15, tone: 16000, crush: 0, room: 0.12, size: 0.25 },
    pads: [
      { type: 'kick', name: 'Boom Kick', f: 47, decay: 0.9, sweep: 3.2, bend: 0.035, tone: 0.15, level: 0.69 },
      { type: 'snare', name: 'Snare', f: 185, decay: 0.22, noise: 0.6, tone: 0.55, level: 0.62 },
      { type: 'clap', name: 'Clap', f: 1100, decay: 0.28, tone: 0.5, level: 0.80 },
      { type: 'rim', name: 'Rimshot', f: 480, decay: 0.05, tone: 0.6, level: 0.42 },
      { type: 'hat', name: 'Closed Hat', f: 205, decay: 0.06, tone: 0.6, choke: HATS, level: 0.83 },
      { type: 'hat', name: 'Open Hat', f: 205, decay: 0.45, tone: 0.6, choke: HATS, level: 0.75 },
      { type: 'cymbal', name: 'Cymbal', f: 225, decay: 1.6, noise: 0.35, tone: 0.55, level: 0.78 },
      { type: 'shaker', name: 'Maracas', f: 7000, decay: 0.06, tone: 0.7, level: 0.81 },
      { type: 'tom', name: 'Low Tom', f: 82, decay: 0.45, sweep: 1.5, bend: 0.06, noise: 0.08, level: 0.57 },
      { type: 'tom', name: 'Mid Tom', f: 120, decay: 0.38, sweep: 1.5, bend: 0.05, noise: 0.08, level: 0.57 },
      { type: 'tom', name: 'High Tom', f: 170, decay: 0.32, sweep: 1.5, bend: 0.04, noise: 0.08, level: 0.59 },
      { type: 'cowbell', name: 'Cowbell', f: 540, decay: 0.35, tone: 0.5, level: 0.60 },
      { type: 'perc', name: 'Low Conga', f: 190, decay: 0.28, sweep: 1.25, bend: 0.02, level: 0.69 },
      { type: 'perc', name: 'High Conga', f: 290, decay: 0.22, sweep: 1.25, bend: 0.02, level: 0.69 },
      { type: 'clave', name: 'Clave', f: 2500, decay: 0.05, level: 0.68 },
      { type: 'kick', name: 'Sub Boom', f: 38, decay: 1.6, sweep: 2.2, bend: 0.06, tone: 0, level: 0.76 },
    ],
  },
  {
    name: '909', about: 'Punchy kick, bright snare, crisp metal hats',
    bus: { drive: 0.35, tone: 18000, crush: 0, room: 0.1, size: 0.2 },
    pads: [
      { type: 'kick', name: 'Punch Kick', f: 54, decay: 0.42, sweep: 5, bend: 0.018, tone: 0.55, level: 0.67 },
      { type: 'snare', name: 'Snare', f: 210, decay: 0.2, noise: 0.75, tone: 0.75, level: 0.48 },
      { type: 'clap', name: 'Clap', f: 1250, decay: 0.25, tone: 0.65, level: 0.79 },
      { type: 'rim', name: 'Rim', f: 520, decay: 0.04, tone: 0.8, level: 0.37 },
      { type: 'hat', name: 'Closed Hat', f: 260, decay: 0.05, noise: 0.35, tone: 0.8, choke: HATS, level: 0.79 },
      { type: 'hat', name: 'Open Hat', f: 260, decay: 0.38, noise: 0.35, tone: 0.8, choke: HATS, level: 0.59 },
      { type: 'cymbal', name: 'Crash', f: 300, decay: 1.4, noise: 0.55, tone: 0.75, level: 0.56 },
      { type: 'cymbal', name: 'Ride', f: 420, decay: 1.1, noise: 0.15, tone: 0.9, level: 0.42 },
      { type: 'tom', name: 'Low Tom', f: 95, decay: 0.34, sweep: 2, bend: 0.03, noise: 0.2, level: 0.51 },
      { type: 'tom', name: 'Mid Tom', f: 135, decay: 0.3, sweep: 2, bend: 0.03, noise: 0.2, level: 0.52 },
      { type: 'tom', name: 'High Tom', f: 190, decay: 0.26, sweep: 2, bend: 0.025, noise: 0.2, level: 0.53 },
      { type: 'cowbell', name: 'Cowbell', f: 560, decay: 0.25, tone: 0.65, level: 0.54 },
      { type: 'tamb', name: 'Tambourine', f: 6000, decay: 0.2, tone: 0.8, level: 0.77 },
      { type: 'perc', name: 'Bongo', f: 340, decay: 0.16, sweep: 1.3, bend: 0.015, level: 0.59 },
      { type: 'snare', name: 'Tight Snare', f: 240, decay: 0.12, noise: 0.85, tone: 0.9, level: 0.56 },
      { type: 'zap', name: 'Zap', f: 120, decay: 0.18, sweep: 18, bend: 0.025, level: 0.63 },
    ],
  },
  {
    name: 'Lo-fi', about: 'Dusty and dark: crunchy bits, soft edges',
    bus: { drive: 0.45, tone: 4800, crush: 7, room: 0.2, size: 0.3 },
    pads: [
      { type: 'kick', name: 'Dusty Kick', f: 58, decay: 0.35, sweep: 2.6, bend: 0.025, tone: 0.3, level: 0.74 },
      { type: 'snare', name: 'Snare', f: 200, decay: 0.24, noise: 0.7, tone: 0.4, level: 0.64 },
      { type: 'clap', name: 'Clap', f: 900, decay: 0.3, tone: 0.3, level: 0.62 },
      { type: 'rim', name: 'Rim', f: 430, decay: 0.05, tone: 0.4, level: 0.40 },
      { type: 'hat', name: 'Closed Hat', f: 180, decay: 0.05, noise: 0.8, tone: 0.4, choke: HATS, level: 1.88 },
      { type: 'hat', name: 'Open Hat', f: 180, decay: 0.32, noise: 0.8, tone: 0.4, choke: HATS, level: 1.45 },
      { type: 'cymbal', name: 'Crash', f: 200, decay: 1.2, noise: 0.8, tone: 0.35, level: 1.09 },
      { type: 'shaker', name: 'Shaker', f: 5000, decay: 0.08, tone: 0.4, level: 0.92 },
      { type: 'tom', name: 'Low Tom', f: 88, decay: 0.36, sweep: 1.4, bend: 0.05, noise: 0.15, level: 0.50 },
      { type: 'tom', name: 'Mid Tom', f: 124, decay: 0.32, sweep: 1.4, bend: 0.05, noise: 0.15, level: 0.51 },
      { type: 'tom', name: 'High Tom', f: 168, decay: 0.28, sweep: 1.4, bend: 0.04, noise: 0.15, level: 0.52 },
      { type: 'cowbell', name: 'Bell', f: 610, decay: 0.3, tone: 0.3, level: 0.41 },
      { type: 'perc', name: 'Wood', f: 420, decay: 0.08, sweep: 1.1, bend: 0.01, level: 0.56 },
      { type: 'blip', name: 'Tape Blip', f: 880, decay: 0.12, level: 0.60 },
      { type: 'snare', name: 'Brush', f: 180, decay: 0.3, noise: 0.95, tone: 0.2, level: 0.58 },
      { type: 'shaker', name: 'Vinyl Crackle', f: 2500, decay: 0.03, tone: 0.2, level: 0.52 },
    ],
  },
  {
    name: 'Tight', about: 'Short, dry and close-up — every hit clean',
    bus: { drive: 0.2, tone: 17000, crush: 0, room: 0, size: 0.1 },
    pads: [
      { type: 'kick', name: 'Tight Kick', f: 62, decay: 0.2, sweep: 4.5, bend: 0.012, tone: 0.7, level: 0.60 },
      { type: 'snare', name: 'Snare', f: 230, decay: 0.11, noise: 0.7, tone: 0.8, level: 0.58 },
      { type: 'clap', name: 'Clap', f: 1400, decay: 0.14, tone: 0.7, level: 0.65 },
      { type: 'rim', name: 'Rim', f: 560, decay: 0.03, tone: 0.9, level: 0.37 },
      { type: 'hat', name: 'Closed Hat', f: 280, decay: 0.03, noise: 0.25, tone: 0.9, choke: HATS, level: 0.83 },
      { type: 'hat', name: 'Open Hat', f: 280, decay: 0.18, noise: 0.25, tone: 0.9, choke: HATS, level: 0.73 },
      { type: 'cymbal', name: 'Splash', f: 320, decay: 0.6, noise: 0.4, tone: 0.85, level: 0.85 },
      { type: 'shaker', name: 'Shaker', f: 8000, decay: 0.04, tone: 0.85, level: 0.64 },
      { type: 'tom', name: 'Low Tom', f: 105, decay: 0.18, sweep: 1.8, bend: 0.02, noise: 0.1, level: 0.55 },
      { type: 'tom', name: 'Mid Tom', f: 150, decay: 0.16, sweep: 1.8, bend: 0.02, noise: 0.1, level: 0.58 },
      { type: 'tom', name: 'High Tom', f: 210, decay: 0.14, sweep: 1.8, bend: 0.015, noise: 0.1, level: 0.56 },
      { type: 'cowbell', name: 'Cowbell', f: 580, decay: 0.12, tone: 0.8, level: 0.67 },
      { type: 'perc', name: 'Knock', f: 260, decay: 0.07, sweep: 1.6, bend: 0.008, level: 0.68 },
      { type: 'clave', name: 'Click', f: 3200, decay: 0.02, level: 0.71 },
      { type: 'kick', name: 'Thump', f: 75, decay: 0.12, sweep: 3, bend: 0.01, tone: 0.4, level: 0.57 },
      { type: 'blip', name: 'Tick', f: 1800, decay: 0.03, level: 0.60 },
    ],
  },
  {
    name: 'Industrial', about: 'Heavy, distorted and metallic, in a big hall',
    bus: { drive: 0.85, tone: 12000, crush: 0, room: 0.35, size: 0.65 },
    pads: [
      { type: 'kick', name: 'Hammer Kick', f: 50, decay: 0.5, sweep: 6, bend: 0.02, tone: 0.9, level: 0.56 },
      { type: 'snare', name: 'Steel Snare', f: 170, decay: 0.3, noise: 0.8, tone: 0.65, level: 0.39 },
      { type: 'clap', name: 'Slam', f: 800, decay: 0.35, tone: 0.45, level: 0.77 },
      { type: 'rim', name: 'Pipe', f: 380, decay: 0.12, tone: 0.5, level: 0.36 },
      { type: 'hat', name: 'Grind Hat', f: 330, decay: 0.07, noise: 0.5, tone: 0.7, choke: HATS, level: 0.46 },
      { type: 'hat', name: 'Steam', f: 330, decay: 0.6, noise: 0.7, tone: 0.6, choke: HATS, level: 0.42 },
      { type: 'cymbal', name: 'Sheet Metal', f: 150, decay: 2, noise: 0.3, tone: 0.5, level: 0.47 },
      { type: 'shaker', name: 'Chain', f: 4000, decay: 0.12, tone: 0.5, level: 0.50 },
      { type: 'tom', name: 'Low Drum', f: 70, decay: 0.55, sweep: 2.5, bend: 0.04, noise: 0.3, level: 0.55 },
      { type: 'tom', name: 'Mid Drum', f: 100, decay: 0.45, sweep: 2.5, bend: 0.035, noise: 0.3, level: 0.53 },
      { type: 'tom', name: 'High Drum', f: 140, decay: 0.38, sweep: 2.5, bend: 0.03, noise: 0.3, level: 0.51 },
      { type: 'cowbell', name: 'Anvil', f: 720, decay: 0.6, tone: 0.75, level: 0.42 },
      { type: 'tamb', name: 'Spark', f: 7000, decay: 0.25, tone: 0.9, level: 0.46 },
      { type: 'perc', name: 'Clang', f: 230, decay: 0.3, sweep: 1.05, bend: 0.01, noise: 0.4, level: 0.49 },
      { type: 'kick', name: 'Boiler', f: 36, decay: 1.2, sweep: 4, bend: 0.05, tone: 0.6, level: 0.68 },
      { type: 'zap', name: 'Laser', f: 90, decay: 0.3, sweep: 30, bend: 0.04, level: 0.45 },
    ],
  },
  {
    name: 'Minimal', about: 'Clicks, pure tones and tiny noises',
    bus: { drive: 0.05, tone: 15000, crush: 0, room: 0.18, size: 0.35 },
    pads: [
      { type: 'kick', name: 'Round Kick', f: 50, decay: 0.32, sweep: 2.4, bend: 0.02, tone: 0, level: 0.39 },
      { type: 'rim', name: 'Snap', f: 650, decay: 0.035, tone: 0.9, level: 0.40 },
      { type: 'clap', name: 'Soft Clap', f: 1500, decay: 0.12, tone: 0.75, level: 0.95 },
      { type: 'clave', name: 'Click', f: 3800, decay: 0.012, level: 0.88 },
      { type: 'shaker', name: 'Hiss Hat', f: 9000, decay: 0.035, tone: 0.9, choke: HATS, level: 0.62 },
      { type: 'shaker', name: 'Open Hiss', f: 9000, decay: 0.25, tone: 0.9, choke: HATS, level: 0.78 },
      { type: 'cymbal', name: 'Air', f: 400, decay: 1, noise: 0.8, tone: 0.95, level: 0.50 },
      { type: 'shaker', name: 'Grain', f: 6000, decay: 0.02, tone: 0.6, level: 0.72 },
      { type: 'blip', name: 'Low Blip', f: 220, decay: 0.12 },
      { type: 'blip', name: 'Mid Blip', f: 440, decay: 0.09, level: 0.94 },
      { type: 'blip', name: 'High Blip', f: 880, decay: 0.07, level: 0.94 },
      { type: 'clave', name: 'Glass', f: 2100, decay: 0.08, level: 0.73 },
      { type: 'perc', name: 'Drop', f: 300, decay: 0.1, sweep: 2.2, bend: 0.012, level: 0.77 },
      { type: 'perc', name: 'Pluck', f: 520, decay: 0.06, sweep: 1.2, bend: 0.005, level: 0.78 },
      { type: 'kick', name: 'Sub Pulse', f: 42, decay: 0.6, sweep: 1.5, bend: 0.03, tone: 0, level: 0.78 },
      { type: 'zap', name: 'Chirp', f: 600, decay: 0.08, sweep: 5, bend: 0.01, level: 0.72 },
    ],
  },
  {
    name: 'Electro', about: 'Snappy machine funk with zaps and claps',
    bus: { drive: 0.3, tone: 15000, crush: 0, room: 0.15, size: 0.3 },
    pads: [
      { type: 'kick', name: 'Electro Kick', f: 52, decay: 0.6, sweep: 4, bend: 0.025, tone: 0.35, level: 0.59 },
      { type: 'snare', name: 'Snap Snare', f: 250, decay: 0.16, noise: 0.65, tone: 0.85, level: 0.54 },
      { type: 'clap', name: 'Big Clap', f: 1000, decay: 0.4, tone: 0.55, level: 0.52 },
      { type: 'rim', name: 'Rim', f: 500, decay: 0.045, tone: 0.7, level: 0.37 },
      { type: 'hat', name: 'Closed Hat', f: 240, decay: 0.045, noise: 0.15, tone: 0.75, choke: HATS, level: 0.96 },
      { type: 'hat', name: 'Open Hat', f: 240, decay: 0.35, noise: 0.15, tone: 0.75, choke: HATS, level: 0.70 },
      { type: 'cymbal', name: 'Crash', f: 260, decay: 1.3, noise: 0.4, tone: 0.7, level: 0.69 },
      { type: 'shaker', name: 'Shaker', f: 7500, decay: 0.05, tone: 0.75, level: 0.53 },
      { type: 'tom', name: 'Syn Tom L', f: 90, decay: 0.4, sweep: 2.8, bend: 0.05, level: 0.54 },
      { type: 'tom', name: 'Syn Tom M', f: 130, decay: 0.35, sweep: 2.8, bend: 0.045, level: 0.54 },
      { type: 'tom', name: 'Syn Tom H', f: 180, decay: 0.3, sweep: 2.8, bend: 0.04, level: 0.53 },
      { type: 'cowbell', name: 'Cowbell', f: 540, decay: 0.3, tone: 0.55, level: 0.53 },
      { type: 'zap', name: 'Zap Low', f: 80, decay: 0.2, sweep: 25, bend: 0.03, level: 0.66 },
      { type: 'zap', name: 'Zap High', f: 200, decay: 0.14, sweep: 12, bend: 0.02, level: 0.65 },
      { type: 'clave', name: 'Clave', f: 2400, decay: 0.05, level: 0.58 },
      { type: 'blip', name: 'Bleep', f: 1320, decay: 0.1, level: 0.71 },
    ],
  },
];

export const kitByName = (name: string): Kit => KITS.find(k => k.name === name) ?? KITS[0];
