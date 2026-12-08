// model.ts (HOMEBASE) — what a project is: the groovebox's patterns and
// tracks, the synth's settings, the pedals, the cables and the mixer. Plain
// data (it's saved, shared as a link and undone), checked on the way in, and
// the generator that writes a beat in a style.

import { INSTS, type Inst } from './samples';

export const DRUM_IDS = [
  'kick', 'boom', 'snare', 'rim', 'clap', 'chh', 'ohh', 'shaker',
  'tomL', 'tomM', 'tomH', 'conga', 'bell', 'clave', 'crash', 'ride',
] as const;
export type Drum = (typeof DRUM_IDS)[number];
/** The synth's sixteen pages: each its own line of sixteen steps (all play together, so they stack into chords). */
export const PAGES = 16;
export type Page = `p${number}`;
export type Track = Drum | Page;
/** The tracks: the sixteen drums (one per pad), then the synth's sixteen pages (played through the SEQ cable). */
export const TRACKS: Track[] = [...DRUM_IDS, ...Array.from({ length: PAGES }, (_, i) => `p${i + 1}` as Page)];
export const DRUMS = 16;
const DRUM_NAME: Record<Drum, string> = {
  kick: 'Kick', boom: 'Boom', snare: 'Snare', rim: 'Rimshot', clap: 'Clap', chh: 'Closed hat', ohh: 'Open hat', shaker: 'Shaker',
  tomL: 'Low tom', tomM: 'Mid tom', tomH: 'High tom', conga: 'Conga', bell: 'Cowbell', clave: 'Clave', crash: 'Crash', ride: 'Ride',
};
const DRUM_SHORT: Record<Drum, string> = {
  kick: 'KICK', boom: 'BOOM', snare: 'SNR', rim: 'RIM', clap: 'CLAP', chh: 'CHH', ohh: 'OHH', shaker: 'SHKR',
  tomL: 'LTOM', tomM: 'MTOM', tomH: 'HTOM', conga: 'CONG', bell: 'BELL', clave: 'CLAV', crash: 'CRSH', ride: 'RIDE',
};
const isDrum = (t: Track): t is Drum => (DRUM_IDS as readonly string[]).includes(t);
export const TRACK_NAME = Object.fromEntries(TRACKS.map(t => [t, isDrum(t) ? DRUM_NAME[t] : `Synth page ${t.slice(1)}`])) as Record<Track, string>;
/** What's printed on each pad (and the screen): four letters at most. */
export const TRACK_SHORT = Object.fromEntries(TRACKS.map(t => [t, isDrum(t) ? DRUM_SHORT[t] : `PG${t.slice(1)}`])) as Record<Track, string>;
/** The groovebox's four group outputs (a drum track whose group is patched leaves MAIN): which group each drum is in. */
export const GROUPS = ['KICK', 'SNARE', 'HATS', 'PERC'];
export const GROUP_OF = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3, 3, 2, 2];

/** The drum kits: the same sixteen voices, tuned and shaped (see drums.ts). */
export const KITS = ['808', '909', 'DUSTY', 'ROOM', 'ELECTRO', 'TRAP', 'HOUSE', 'TECHNO', 'DISCO', 'DNB', 'DUB', 'JAZZ', 'PERC', 'CHIP', 'CRUSH'] as const;

export const STEPS = 16;
export const PATTERNS = 4;
export const PAT_NAME = ['A', 'B', 'C', 'D'];

/** One pattern: for each track, 16 steps. vel 0 = off, 1–3 soft/mid/hard; prob 0–3 = 100/75/50/25 %; rat 1–4 hits; note: each synth page's notes (MIDI), page by page. */
export interface Pattern { vel: number[][]; prob: number[][]; rat: number[][]; note: number[][] }
export interface TrackSet { vol: number; pitch: number; decay: number; tone: number; mute: boolean; solo: boolean }

export type Wave = 'saw' | 'square' | 'tri' | 'sine';
export const WAVES: Wave[] = ['saw', 'square', 'tri', 'sine'];
/** What WAVE 1 can be: a wave, or one of the sampled sounds. */
export type Src = Wave | Inst;
export const SRCS: Src[] = [...WAVES, ...INSTS];
export type FType = 'lp' | 'hp' | 'bp';
export const FTYPES: FType[] = ['lp', 'hp', 'bp'];
export type LfoTarget = 'pitch' | 'filter' | 'amp';
export const LFO_TARGETS: LfoTarget[] = ['pitch', 'filter', 'amp'];
export type ArpMode = 'off' | 'up' | 'down' | 'random';
export const ARP_MODES: ArpMode[] = ['off', 'up', 'down', 'random'];
export const SCALES: Record<string, number[]> = {
  minor: [0, 2, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10], penta: [0, 3, 5, 7, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
export type ScaleId = keyof typeof SCALES;
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** The synth: every knob 0–1 unless said. */
export interface SynthSet {
  w1: Src; w2: Wave; det: number; mix: number; sub: number; noise: number;
  ftype: FType; cut: number; res: number; env: number;            // env: 0.5 = none, below closes, above opens
  fa: number; fd: number; fs: number; fr: number;                 // the filter's envelope
  a: number; d: number; s: number; r: number;                     // the amp's envelope
  lfoRate: number; lfoDepth: number; lfoTarget: LfoTarget;
  glide: number; mono: boolean; arp: ArpMode; arpRate: number;    // arpRate 0–3: 8ths, 16ths, 16th triplets, 32nds
  arpOct: number;                                                 // 1–3
  level: number;
}

export type PedalKind = 'drive' | 'fuzz' | 'crush' | 'wah' | 'chorus' | 'phaser' | 'trem' | 'delay' | 'verb' | 'comp' | 'loop';
export const PEDAL_KINDS: PedalKind[] = ['drive', 'fuzz', 'crush', 'wah', 'chorus', 'phaser', 'trem', 'delay', 'verb', 'comp', 'loop'];
export interface PedalInfo { name: string; label: string; knobs: string[]; defaults: number[]; colour: string }
/** Each pedal: its name in pixel letters, its knobs (2–3) and their starting places. */
export const PEDALS: Record<PedalKind, PedalInfo> = {
  drive: { name: 'Overdrive', label: 'DRIVE', knobs: ['GAIN', 'TONE', 'LEVEL'], defaults: [0.45, 0.55, 0.6], colour: '#e0b23a' },
  fuzz: { name: 'Fuzz', label: 'FUZZ', knobs: ['FUZZ', 'TONE', 'LEVEL'], defaults: [0.6, 0.45, 0.5], colour: '#c8553d' },
  crush: { name: 'Bitcrusher', label: 'CRUSH', knobs: ['BITS', 'RATE', 'MIX'], defaults: [0.55, 0.4, 0.7], colour: '#6aa84f' },
  wah: { name: 'Filter wah', label: 'WAH', knobs: ['SENS', 'RESO', 'RANGE'], defaults: [0.6, 0.55, 0.5], colour: '#9b5fc0' },
  chorus: { name: 'Chorus', label: 'CHORUS', knobs: ['RATE', 'DEPTH', 'MIX'], defaults: [0.35, 0.5, 0.5], colour: '#5fb3c8' },
  phaser: { name: 'Phaser', label: 'PHASE', knobs: ['RATE', 'DEPTH', 'FDBK'], defaults: [0.3, 0.6, 0.4], colour: '#e07a3a' },
  trem: { name: 'Tremolo', label: 'TREM', knobs: ['DEPTH', 'RATE', 'SHAPE'], defaults: [0.6, 0.5, 0.3], colour: '#c8c35f' },
  delay: { name: 'Delay', label: 'DELAY', knobs: ['TIME', 'FDBK', 'TONE'], defaults: [0.5, 0.4, 0.5], colour: '#3d7fc8' },
  verb: { name: 'Reverb', label: 'VERB', knobs: ['MIX', 'SIZE', 'TONE'], defaults: [0.4, 0.5, 0.55], colour: '#7f8fa8' },
  comp: { name: 'Compressor', label: 'COMP', knobs: ['SQUASH', 'ATTACK', 'LEVEL'], defaults: [0.5, 0.4, 0.5], colour: '#a8a8a8' },
  loop: { name: 'Looper', label: 'LOOP', knobs: ['LEVEL', 'BARS'], defaults: [0.8, 0.34], colour: '#d6d0c0' },
};
export interface PedalSet { kind: PedalKind; on: boolean; k: number[] }

/** A patch cable: from an output jack to an input jack (ids: see engine.ts). */
/** A patch cable; `pins` are where it's clipped to the desk along the way (art px, from its out end), if anywhere. */
export interface Cable { from: string; to: string; col: number; pins?: { x: number; y: number }[] }

export interface MixerSet { groove: number; synth: number; aux: number; master: number; mute: [boolean, boolean, boolean] }

export interface Project {
  v: 3;
  name: string;
  bpm: number; swing: number;          // swing 0–1
  kit: number;                         // the drum kit (KITS)
  root: number; scale: ScaleId;        // the key: the synth's scale lock and the generator's notes
  lock: boolean;                       // scale lock on the keys
  pats: Pattern[];
  cur: number;                         // the pattern playing (0–3)
  chain: number[]; chainOn: boolean;   // the song: patterns in order
  tracks: TrackSet[];
  synth: SynthSet;
  pedals: PedalSet[];                  // all eleven, in any order
  board: PedalKind[];                  // the five on the board, left to right (the rest are in the drawer)
  cables: Cable[];
  mixer: MixerSet;
  octave: number;                      // the keyboard's lowest C (MIDI)
}

// ---------- making things ----------
const grid = (v = 0) => TRACKS.map(() => new Array<number>(STEPS).fill(v));
export const emptyPattern = (): Pattern => ({ vel: grid(0), prob: grid(0), rat: grid(1), note: Array.from({ length: PAGES }, () => new Array<number>(STEPS).fill(0)) });
export const clonePattern = (p: Pattern): Pattern => ({ vel: p.vel.map(r => r.slice()), prob: p.prob.map(r => r.slice()), rat: p.rat.map(r => r.slice()), note: p.note.map(r => r.slice()) });
/** Which of the synth's pages have notes in a pattern. */
export const pagesUsed = (p: Pattern): boolean[] => Array.from({ length: PAGES }, (_, i) => p.vel[DRUMS + i].some(Boolean));

export const SYNTH_PRESETS: Record<string, SynthSet> = {
  Pad: { w1: 'saw', w2: 'saw', det: 0.35, mix: 0.5, sub: 0.15, noise: 0.04, ftype: 'lp', cut: 0.45, res: 0.15, env: 0.62, fa: 0.55, fd: 0.6, fs: 0.6, fr: 0.6, a: 0.6, d: 0.5, s: 0.8, r: 0.65, lfoRate: 0.18, lfoDepth: 0.25, lfoTarget: 'filter', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.6 },
  Pluck: { w1: 'saw', w2: 'square', det: 0.12, mix: 0.4, sub: 0.1, noise: 0.02, ftype: 'lp', cut: 0.3, res: 0.3, env: 0.85, fa: 0, fd: 0.28, fs: 0, fr: 0.2, a: 0, d: 0.35, s: 0, r: 0.25, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 1 },
  Bass: { w1: 'saw', w2: 'square', det: 0.05, mix: 0.35, sub: 0.6, noise: 0, ftype: 'lp', cut: 0.22, res: 0.35, env: 0.75, fa: 0, fd: 0.3, fs: 0.15, fr: 0.2, a: 0, d: 0.4, s: 0.7, r: 0.12, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'filter', glide: 0.15, mono: true, arp: 'off', arpRate: 1, arpOct: 1, level: 0.75 },
  Lead: { w1: 'square', w2: 'saw', det: 0.2, mix: 0.5, sub: 0.1, noise: 0, ftype: 'lp', cut: 0.55, res: 0.4, env: 0.7, fa: 0.05, fd: 0.4, fs: 0.4, fr: 0.3, a: 0.04, d: 0.4, s: 0.7, r: 0.3, lfoRate: 0.45, lfoDepth: 0.15, lfoTarget: 'pitch', glide: 0.25, mono: true, arp: 'off', arpRate: 1, arpOct: 1, level: 0.55 },
  Keys: { w1: 'tri', w2: 'sine', det: 0.08, mix: 0.35, sub: 0.05, noise: 0.01, ftype: 'lp', cut: 0.5, res: 0.1, env: 0.65, fa: 0, fd: 0.45, fs: 0.3, fr: 0.35, a: 0.01, d: 0.55, s: 0.35, r: 0.4, lfoRate: 0.5, lfoDepth: 0.12, lfoTarget: 'amp', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.7 },
  Bell: { w1: 'sine', w2: 'tri', det: 0.9, mix: 0.45, sub: 0, noise: 0, ftype: 'hp', cut: 0.25, res: 0.2, env: 0.5, fa: 0, fd: 0.5, fs: 0.2, fr: 0.5, a: 0, d: 0.6, s: 0.15, r: 0.7, lfoRate: 0.6, lfoDepth: 0.06, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.6 },
  // an organ: a sine and a square with the sub under them, held as long as the key is, a fast tremolo like a spinning speaker
  Organ: { w1: 'sine', w2: 'square', det: 0, mix: 0.3, sub: 0.45, noise: 0, ftype: 'lp', cut: 0.62, res: 0.05, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.2, a: 0.02, d: 0.2, s: 1, r: 0.12, lfoRate: 0.72, lfoDepth: 0.35, lfoTarget: 'amp', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.36},
  // brass: two saws, the filter swelling open as the note starts, a touch of vibrato
  Brass: { w1: 'saw', w2: 'saw', det: 0.1, mix: 0.5, sub: 0.2, noise: 0, ftype: 'lp', cut: 0.32, res: 0.15, env: 0.8, fa: 0.55, fd: 0.55, fs: 0.55, fr: 0.3, a: 0.35, d: 0.5, s: 0.85, r: 0.3, lfoRate: 0.55, lfoDepth: 0.12, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.5 },
  // acid: one saw through a squelching, ringing filter that snaps shut, sliding from note to note
  Acid: { w1: 'saw', w2: 'square', det: 0, mix: 0.1, sub: 0.1, noise: 0, ftype: 'lp', cut: 0.2, res: 0.82, env: 0.9, fa: 0, fd: 0.32, fs: 0.05, fr: 0.15, a: 0, d: 0.35, s: 0.6, r: 0.1, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'filter', glide: 0.3, mono: true, arp: 'off', arpRate: 1, arpOct: 1, level: 0.55 },
  // wobble: a thick low bass whose filter the LFO opens and shuts
  Wobble: { w1: 'saw', w2: 'square', det: 0.15, mix: 0.45, sub: 0.55, noise: 0, ftype: 'lp', cut: 0.3, res: 0.5, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.2, a: 0.01, d: 0.3, s: 1, r: 0.15, lfoRate: 0.55, lfoDepth: 0.75, lfoTarget: 'filter', glide: 0.1, mono: true, arp: 'off', arpRate: 1, arpOct: 1, level: 0.6 },
  // arp: the held keys play one after another in sixteenths, up two octaves, short and bright
  Arp: { w1: 'square', w2: 'saw', det: 0.08, mix: 0.35, sub: 0.1, noise: 0, ftype: 'lp', cut: 0.42, res: 0.35, env: 0.72, fa: 0, fd: 0.3, fs: 0.1, fr: 0.2, a: 0, d: 0.3, s: 0.25, r: 0.25, lfoRate: 0.2, lfoDepth: 0.3, lfoTarget: 'filter', glide: 0, mono: false, arp: 'up', arpRate: 1, arpOct: 2, level: 0.65},
  // a flute: soft and round with breath in it, a gentle swell and vibrato, gliding between notes
  Flute: { w1: 'sine', w2: 'tri', det: 0.02, mix: 0.3, sub: 0, noise: 0.4, ftype: 'lp', cut: 0.66, res: 0.1, env: 0.58, fa: 0.45, fd: 0.5, fs: 0.3, fr: 0.3, a: 0.5, d: 0.5, s: 0.85, r: 0.3, lfoRate: 0.8, lfoDepth: 0.3, lfoTarget: 'pitch', glide: 0.12, mono: true, arp: 'off', arpRate: 1, arpOct: 1, level: 0.6 },
  // chip: raw square waves, barely filtered, a quick vibrato, like an old games machine
  Chip: { w1: 'square', w2: 'square', det: 0, mix: 0.5, sub: 0, noise: 0, ftype: 'lp', cut: 0.8, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.2, a: 0, d: 0.4, s: 0.55, r: 0.08, lfoRate: 0.82, lfoDepth: 0.22, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.4 },
  // vox: voices: detuned saws through a band like a sung "ah", slow to come in, with a little vibrato
  Vox: { w1: 'saw', w2: 'saw', det: 0.2, mix: 0.5, sub: 0.25, noise: 0.15, ftype: 'bp', cut: 0.5, res: 0.25, env: 0.55, fa: 0.6, fd: 0.6, fs: 0.5, fr: 0.5, a: 0.6, d: 0.6, s: 0.9, r: 0.5, lfoRate: 0.55, lfoDepth: 0.25, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 1},
  // a mallet: a wooden knock, quickly dying away, like a marimba
  Mallet: { w1: 'sine', w2: 'tri', det: 0, mix: 0.3, sub: 0, noise: 0.12, ftype: 'lp', cut: 0.55, res: 0.1, env: 0.7, fa: 0, fd: 0.15, fs: 0, fr: 0.1, a: 0, d: 0.55, s: 0, r: 0.35, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.8},
  // the sampled sounds (WAVE 1 a recording, the filter open, the envelope leaving the recording's own shape alone)
  Choir: { w1: 'choir', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0.3, d: 0.5, s: 1, r: 0.6, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.42 },
  Ooh: { w1: 'ooh', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0.45, d: 0.5, s: 1, r: 0.62, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.29 },
  Strings: { w1: 'strings', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0.45, d: 0.5, s: 1, r: 0.6, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.45 },
  Piano: { w1: 'piano', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.38, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.7 },
  'E.Piano': { w1: 'epiano', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.4, lfoRate: 0.62, lfoDepth: 0.3, lfoTarget: 'amp', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.7 },
  Vibes: { w1: 'vibes', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.62, lfoRate: 0.79, lfoDepth: 0.55, lfoTarget: 'amp', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.75 },
  Marimba: { w1: 'marimba', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.45, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.8 },
  'Music Box': { w1: 'musicbox', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 1, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.66, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.66 },
  Kalimba: { w1: 'kalimba', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.55, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.75 },
  'Steel Drum': { w1: 'steel', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.55, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.64 },
  Harp: { w1: 'harp', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.68, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.68 },
  Guitar: { w1: 'guitar', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.48, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.55 },
  Harpsichord: { w1: 'harpsi', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 1, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0, d: 0.5, s: 1, r: 0.35, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.4 },
  Accordion: { w1: 'accordion', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0.3, d: 0.5, s: 1, r: 0.38, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.5 },
  'Pan Flute': { w1: 'panflute', w2: 'sine', det: 0, mix: 0, sub: 0, noise: 0, ftype: 'lp', cut: 0.96, res: 0, env: 0.5, fa: 0, fd: 0.3, fs: 1, fr: 0.3, a: 0.35, d: 0.5, s: 1, r: 0.5, lfoRate: 0.3, lfoDepth: 0, lfoTarget: 'pitch', glide: 0, mono: false, arp: 'off', arpRate: 1, arpOct: 1, level: 0.44 },
};
export const PRESET_ORDER = ['Pad', 'Pluck', 'Bass', 'Lead', 'Keys', 'Bell', 'Organ', 'Brass', 'Acid', 'Wobble', 'Arp', 'Flute', 'Chip', 'Vox', 'Mallet'];
export const SAMPLED_ORDER = ['Choir', 'Ooh', 'Strings', 'Piano', 'E.Piano', 'Vibes', 'Marimba', 'Music Box', 'Kalimba', 'Steel Drum', 'Harp', 'Guitar', 'Harpsichord', 'Accordion', 'Pan Flute'];

export const TRACK_DEFAULT: TrackSet = { vol: 0.75, pitch: 0.5, decay: 0.5, tone: 0.5, mute: false, solo: false };
const TRACK_VOL = [0.85, 0.7, 0.72, 0.6, 0.66, 0.55, 0.5, 0.5, 0.62, 0.62, 0.6, 0.6, 0.5, 0.55, 0.45, 0.45, ...new Array<number>(PAGES).fill(0.75)];

/** The default patch: the beat into the mixer, the groovebox's SYNTH track sequencing the synth, the synth through the delay and the reverb, the mixer into the speakers. */
export const SEQ_CABLE: Cable = { from: 'gb.seq', to: 'syn.seq', col: 6 };
export const DEFAULT_CABLES: Cable[] = [
  { from: 'gb.main', to: 'mx.in0', col: 0 },
  SEQ_CABLE,
  { from: 'syn.out', to: 'pd.delay.in', col: 1 },
  { from: 'pd.delay.out', to: 'pd.verb.in', col: 2 },
  { from: 'pd.verb.out', to: 'mx.in1', col: 3 },
  { from: 'mx.out', to: 'spk.in', col: 4 },
];

export function newProject(): Project {
  const pats = [0, 1, 2, 3].map(() => emptyPattern());
  const p: Project = {
    v: 3, name: 'Untitled', bpm: 96, swing: 0.25, kit: 2, root: 9, scale: 'minor', lock: true,
    pats, cur: 0, chain: [0, 0, 1, 0], chainOn: false,
    tracks: TRACKS.map((_, i) => ({ ...TRACK_DEFAULT, vol: TRACK_VOL[i] })),
    synth: { ...SYNTH_PRESETS.Keys },
    pedals: PEDAL_KINDS.map(kind => ({ kind, on: true, k: PEDALS[kind].defaults.slice() })),
    board: ['drive', 'wah', 'delay', 'verb', 'loop'],
    cables: DEFAULT_CABLES.map(c => ({ ...c })),
    mixer: { groove: 0.8, synth: 0.7, aux: 0.7, master: 0.8, mute: [false, false, false] },
    octave: 48,
  };
  p.pedals.find(x => x.kind === 'drive')!.on = false;
  p.pedals.find(x => x.kind === 'wah')!.on = false;
  // the opening beat: a lo-fi groove, its B a little busier (the synth's pages start empty: they're yours)
  generate(p, 0, 'lofi', 0.25, 7);
  generate(p, 1, 'lofi', 0.5, 11);
  generate(p, 2, 'house', 0.3, 5);
  generate(p, 3, 'dub', 0.3, 3);
  return p;
}

/** A blank slate (RESET): no beats, no notes, no cables, every pedal off, every knob where it starts. */
export function blankProject(): Project {
  const p = newProject();
  p.pats = [0, 1, 2, 3].map(() => emptyPattern());
  p.chain = [0];
  p.swing = 0;
  p.cables = [];
  for (const pd of p.pedals) pd.on = false;
  return p;
}

// ---------- checking what comes in (saved, or from a link) ----------
const num = (v: unknown, d: number, lo = 0, hi = 1) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const int = (v: unknown, d: number, lo: number, hi: number) => Math.round(num(v, d, lo, hi));
const one = <T>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const JACK = /^(gb\.(main|o[0-3]|seq)|syn\.(out|seq)|pd\.[a-z]+\.(in|out)|mx\.(in[0-2]|out)|spk\.in)$/;

export function checkProject(x: unknown): Project {
  const d = newProject();
  if (!x || typeof x !== 'object') return d;
  const o = x as Record<string, unknown>;
  const p: Project = { ...d };
  p.name = typeof o.name === 'string' ? o.name.slice(0, 40) : d.name;
  p.bpm = int(o.bpm, d.bpm, 60, 180);
  p.swing = num(o.swing, d.swing);
  p.root = int(o.root, d.root, 0, 11);
  p.scale = one(o.scale, Object.keys(SCALES), d.scale);
  p.lock = typeof o.lock === 'boolean' ? o.lock : d.lock;
  p.kit = int(o.kit, d.kit, 0, KITS.length - 1);
  // a project from before the sixteen pads (eight drums and the synth): its drums moved to their new places.
  // (Before the synth's pages, its one line was mostly the generator's: the pages start empty.)
  const old = o.v !== 2 && o.v !== 3;
  const FROM_V1 = [0, -1, 1, -1, 2, 3, 4, -1, -1, 6, -1, 5, -1, -1, 7, -1];
  const src = (t: number) => (o.v === 3 ? t : t >= DRUMS ? -1 : old ? FROM_V1[t] : t);
  if (Array.isArray(o.pats)) {
    p.pats = d.pats.map((dp, i) => {
      const q = (o.pats as unknown[])[i] as Record<string, unknown> | undefined;
      if (!q) return dp;
      const rows = (v: unknown, lo: number, hi: number, dv: number) => TRACKS.map((_, t) => {
        const r = Array.isArray(v) && src(t) >= 0 ? (v as unknown[])[src(t)] : null;
        return Array.from({ length: STEPS }, (_, s) => int(Array.isArray(r) ? r[s] : null, dv, lo, hi));
      });
      return {
        vel: rows(q.vel, 0, 3, 0), prob: rows(q.prob, 0, 3, 0), rat: rows(q.rat, 1, 4, 1),
        note: Array.from({ length: PAGES }, (_, pg) => {
          const r = o.v === 3 && Array.isArray(q.note) ? (q.note as unknown[])[pg] : null;
          return Array.from({ length: STEPS }, (_, s) => int(Array.isArray(r) ? r[s] : null, 0, 0, 108));
        }),
      };
    });
  }
  p.cur = int(o.cur, 0, 0, PATTERNS - 1);
  p.chain = Array.isArray(o.chain) ? (o.chain as unknown[]).slice(0, 16).map(v => int(v, 0, 0, PATTERNS - 1)) : d.chain;
  if (!p.chain.length) p.chain = [0];
  p.chainOn = typeof o.chainOn === 'boolean' ? o.chainOn : false;
  p.tracks = TRACKS.map((_, i) => {
    const t = (Array.isArray(o.tracks) && src(i) >= 0 ? (o.tracks as unknown[])[src(i)] : null) as Record<string, unknown> | null;
    const dt = d.tracks[i];
    if (!t) return dt;
    return { vol: num(t.vol, dt.vol), pitch: num(t.pitch, dt.pitch), decay: num(t.decay, dt.decay), tone: num(t.tone, dt.tone), mute: t.mute === true, solo: t.solo === true };
  });
  p.synth = checkSynth(o.synth, d.synth);
  p.pedals = PEDAL_KINDS.map(kind => {
    const f = Array.isArray(o.pedals) ? (o.pedals as Record<string, unknown>[]).find(q => q && q.kind === kind) : null;
    const def = PEDALS[kind].defaults;
    return { kind, on: f ? f.on !== false : true, k: def.map((v, i) => num(Array.isArray(f?.k) ? (f!.k as unknown[])[i] : null, v)) };
  });
  if (Array.isArray(o.board)) {
    const b = (o.board as unknown[]).filter((k): k is PedalKind => PEDAL_KINDS.includes(k as PedalKind));
    p.board = [...new Set(b)].slice(0, 5);
    for (const k of d.board) if (p.board.length < 5 && !p.board.includes(k)) p.board.push(k);
    for (const k of PEDAL_KINDS) if (p.board.length < 5 && !p.board.includes(k)) p.board.push(k);
  }
  if (Array.isArray(o.cables)) {
    // (the old eight track outs: into the group each drum is in now)
    const V1_OUT = ['gb.o0', 'gb.o1', 'gb.o1', 'gb.o2', 'gb.o2', 'gb.o3', 'gb.o3', 'gb.o2'];
    const seen = new Set<string>();
    p.cables = (o.cables as Record<string, unknown>[])
      .filter(c => c && typeof c.from === 'string' && typeof c.to === 'string')
      .map(c => {
        const cable: Cable = { from: old && /^gb\.t[0-7]$/.test(c.from as string) ? V1_OUT[Number((c.from as string)[4])] : (c.from as string), to: c.to as string, col: int(c.col, 0, 0, 6) };
        // (its clips on the desk: kept if they're on it, eight at most)
        const pins = Array.isArray(c.pins) ? (c.pins as Record<string, unknown>[])
          .filter(q => q && Number.isFinite(q.x) && Number.isFinite(q.y))
          .map(q => ({ x: Math.max(0, Math.min(639, Number(q.x))), y: Math.max(0, Math.min(359, Number(q.y))) })).slice(0, 8) : [];
        if (pins.length) cable.pins = pins;
        return cable;
      })
      .filter(c => JACK.test(c.from) && JACK.test(c.to) && (c.from === 'gb.seq') === (c.to === 'syn.seq') && !seen.has(c.to) && !!seen.add(c.to))
      .slice(0, 40);
    // (before, the synth track always played the synth: now it's the SEQ cable that does)
    if (old && !p.cables.some(c => c.from === 'gb.seq')) p.cables.push({ ...SEQ_CABLE });
  }
  const m = (o.mixer ?? {}) as Record<string, unknown>;
  p.mixer = {
    groove: num(m.groove, d.mixer.groove), synth: num(m.synth, d.mixer.synth), aux: num(m.aux, d.mixer.aux), master: num(m.master, d.mixer.master),
    mute: [0, 1, 2].map(i => Array.isArray(m.mute) && m.mute[i] === true) as [boolean, boolean, boolean],
  };
  p.octave = int(o.octave, d.octave, 24, 60);
  return p;
}

export function checkSynth(x: unknown, d: SynthSet): SynthSet {
  if (!x || typeof x !== 'object') return { ...d };
  const o = x as Record<string, unknown>;
  const s = { ...d };
  for (const k of ['det', 'mix', 'sub', 'noise', 'cut', 'res', 'env', 'fa', 'fd', 'fs', 'fr', 'a', 'd', 's', 'r', 'lfoRate', 'lfoDepth', 'glide', 'level'] as const) s[k] = num(o[k], d[k]);
  s.w1 = one(o.w1, SRCS, d.w1); s.w2 = one(o.w2, WAVES, d.w2);
  s.ftype = one(o.ftype, FTYPES, d.ftype);
  s.lfoTarget = one(o.lfoTarget, LFO_TARGETS, d.lfoTarget);
  s.mono = typeof o.mono === 'boolean' ? o.mono : d.mono;
  s.arp = one(o.arp, ARP_MODES, d.arp);
  s.arpRate = int(o.arpRate, d.arpRate, 0, 3);
  s.arpOct = int(o.arpOct, d.arpOct, 1, 3);
  return s;
}

// ---------- the generator ----------
export type GenStyle = 'house' | 'hiphop' | 'lofi' | 'breakbeat' | 'techno' | 'dub';
export const GEN_STYLES: { id: GenStyle; name: string; bpm: number; swing: number }[] = [
  { id: 'house', name: 'House', bpm: 122, swing: 0.1 },
  { id: 'hiphop', name: 'Hip hop', bpm: 90, swing: 0.45 },
  { id: 'lofi', name: 'Lo-fi', bpm: 84, swing: 0.55 },
  { id: 'breakbeat', name: 'Breaks', bpm: 132, swing: 0.15 },
  { id: 'techno', name: 'Techno', bpm: 128, swing: 0 },
  { id: 'dub', name: 'Dub', bpm: 76, swing: 0.3 },
];

/** How likely each track hits on each step (0–1), and how hard (1–3), per style. One string per track: '.' never, 1–9 a chance, X always. */
const SHAPES: Record<GenStyle, Partial<Record<Track, string>>> = {
  house: { kick: 'X...X...X...X...', clap: '....X.......X...', chh: 'X.X.X.X.X.X.X.X.', ohh: '..2...2...2...2.', shaker: '.3.3.3.3.3.3.3.3', conga: '...2..3....2.3..', bell: '.......1......2.', tomM: '..............2.', crash: '1...............' },
  hiphop: { kick: 'X.....3.X.4..2..', boom: '1.........2.....', snare: '....X.......X...', rim: '..2.......2...2.', clap: '............2...', chh: 'X.X.X.X.X.X.X.X.', ohh: '..............3.', conga: '.....2.....2....', tomL: '...............2' },
  lofi: { kick: 'X......4..X..3..', snare: '....X.......X..1', rim: '.......2.....2..', chh: 'X.6.X.6.X.6.X.6.', ohh: '.......2........', shaker: '..3...3...3...3.', conga: '...2.......3....', tomM: '..............1.', ride: '1...............' },
  breakbeat: { kick: 'X.........X.....', snare: '....X..3.4..X..3', chh: 'X.X.X.X.X.X.X.X.', ohh: '.....3.........3', rim: '..2.....2..2....', tomH: '.............3..', tomL: '..............3.', crash: '1.......1.......' },
  techno: { kick: 'X...X...X...X...', clap: '....5.......X...', chh: 'XXXXXXXXXXXXXXXX', ohh: '..X...X...X...X.', rim: '.3..3..3.3..3...', clave: '...3......3.....', tomL: '......2.......2.', ride: '..4...4...4...4.' },
  dub: { kick: 'X.........X.....', boom: 'X...............', snare: '........X.......', rim: '....3.......3...', chh: '..4...4...4...4.', ohh: '......2.........', shaker: '.2.2.2.2.2.2.2.2', bell: '...3.......3....', tomM: '.............2..', clave: '..2.....2.......' },
};
/** Accents: where the hard hits go. */
const ACCENT = [3, 1, 2, 1, 3, 1, 2, 1, 3, 1, 2, 1, 3, 1, 2, 1];
/** The synth line's rhythm per style (1 = a note). */
const LINE: Record<GenStyle, string> = {
  house: '..X...X...X...X.', hiphop: 'X.....X...X.....', lofi: 'X.......X...X...', breakbeat: 'X..X..X...X..X..', techno: '..X.X...X.X...X.', dub: 'X.......X.......',
};

function rand(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => { a ^= a << 13; a ^= a >>> 17; a ^= a << 5; return (a >>> 0) / 4294967296; };
}

/** Write a beat in `style` into pattern `at`. `wild` 0–1: from plain to ghost notes, ratchets, chance and syncopation. */
export function generate(p: Project, at: number, style: GenStyle, wild: number, seed = Math.floor(Math.random() * 1e9)): void {
  const r = rand(seed);
  // (the drums only: the synth's pages are kept as they are)
  const pat = p.pats[at] ? clonePattern(p.pats[at]) : emptyPattern();
  for (let t = 0; t < DRUMS; t++) { pat.vel[t].fill(0); pat.prob[t].fill(0); pat.rat[t].fill(1); }
  const shape = SHAPES[style];
  DRUM_IDS.forEach((tr, t) => {
    const s = shape[tr] ?? '';
    for (let i = 0; i < STEPS; i++) {
      const c = s[i] ?? '.';
      let chance = c === 'X' ? 1 : c === '.' ? 0 : Number(c) / 10;
      // wildness: extra hits off the grid's strong places, and fewer of the sure ones
      if (c === '.') chance = !s ? 0 : wild * wild * (tr === 'chh' || tr === 'conga' || tr === 'shaker' || tr === 'rim' ? 0.35 : tr === 'kick' ? 0.14 : tr === 'crash' || tr === 'boom' || tr.startsWith('tom') ? 0.06 : 0.1) * (i % 2 ? 1 : 0.6);
      if (r() >= chance) continue;
      const strong = c === 'X';
      pat.vel[t][i] = strong ? Math.max(2, ACCENT[i]) : r() < 0.6 ? 1 : 2;
      if (tr === 'chh' && !strong) pat.vel[t][i] = 1 + (ACCENT[i] > 1 ? 1 : 0);
      if (!strong && wild > 0.3 && r() < wild * 0.5) pat.prob[t][i] = 1 + Math.floor(r() * 2);
      if ((tr === 'chh' || tr === 'snare' || tr === 'conga' || tr === 'shaker') && wild > 0.35 && r() < wild * 0.18) pat.rat[t][i] = 2 + Math.floor(r() * (wild > 0.7 ? 3 : 2));
    }
  });
  p.pats[at] = pat;
}

/** Write a synth line in `style` onto page `page` of pattern `at`: notes of the scale round the root, on the style's rhythm (and a few more when wild). */
export function generateLine(p: Project, at: number, page: number, style: GenStyle, wild: number, seed = Math.floor(Math.random() * 1e9)): void {
  const r = rand(seed);
  const pat = p.pats[at], t = DRUMS + page;
  pat.vel[t].fill(0); pat.prob[t].fill(0); pat.rat[t].fill(1); pat.note[page].fill(0);
  const sc = SCALES[p.scale];
  const base = 36 + p.root + (style === 'dub' || style === 'techno' || style === 'house' ? 0 : 12);
  const line = LINE[style];
  let deg = 0;
  for (let i = 0; i < STEPS; i++) {
    const on = line[i] === 'X' || (wild > 0.2 && r() < wild * 0.2 && i % 2 === 1);
    if (!on) continue;
    if (r() < 0.55) deg += Math.floor(r() * 5) - 2;
    deg = Math.max(-2, Math.min(9, deg));
    const oct = Math.floor(deg / sc.length), di = ((deg % sc.length) + sc.length) % sc.length;
    pat.note[page][i] = base + oct * 12 + sc[di];
    pat.vel[t][i] = i % 4 === 0 ? 3 : 2;
  }
}

/** A note snapped to the scale (the nearest note of it, going down on a tie). */
export function snap(n: number, root: number, scale: ScaleId): number {
  const sc = SCALES[scale];
  for (let d = 0; d < 12; d++) {
    for (const m of [n - d, n + d]) if (sc.includes((((m - root) % 12) + 12) % 12)) return m;
  }
  return n;
}
