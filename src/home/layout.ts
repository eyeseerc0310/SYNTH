// layout.ts (HOMEBASE) — where everything is on the desk, in art pixels: the
// devices (each a box you can zoom to), and every control on them (knobs,
// buttons, pads, keys, jacks, faders) and the clutter you can touch. The
// picture (desk.ts) draws from it and the page (main.ts) lays a real,
// invisible control over each one, so mouse, touch, keyboard and screen
// reader all reach the same things.

import { PEDALS, TRACKS, TRACK_NAME, type PedalKind } from './model';
import { INSTS } from './samples';

export const WW = 640, WH = 360;

export interface Box { x: number; y: number; w: number; h: number }
export type Kind = 'knob' | 'button' | 'pad' | 'step' | 'key' | 'jack' | 'fader' | 'foot' | 'thing' | 'body' | 'zoom';
export interface Ctl extends Box {
  id: string;
  kind: Kind;
  label: string;        // printed under a knob, and read out
  dev: string;          // the device it's on
  /** Knobs that click between a few places (a waveform, a filter type): how many. */
  steps?: number;
  /** Jacks: in or out. */
  dir?: 'in' | 'out';
  /** The centre (knobs, jacks). */
  cx?: number; cy?: number;
}
export interface Device extends Box { id: string; name: string; front: number }

// ---------- the devices ----------
export const GB: Device = { id: 'gb', name: 'Groovebox', x: 8, y: 140, w: 190, h: 170, front: 6 };
export const SYN: Device = { id: 'syn', name: 'Synth', x: 210, y: 140, w: 322, h: 170, front: 6 };
export const BOARD: Device = { id: 'board', name: 'Pedalboard', x: 112, y: 26, w: 290, h: 96, front: 4 };
export const MX: Device = { id: 'mx', name: 'Mixer', x: 410, y: 26, w: 122, h: 94, front: 5 };
export const SPK_L: Device = { id: 'spk', name: 'Speakers', x: 8, y: 18, w: 92, h: 96, front: 62 };
export const SPK_R: Device = { id: 'spkR', name: 'Speakers', x: 540, y: 18, w: 92, h: 96, front: 62 };
/** The pedal drawer: a cabinet on the wall, left of the light; its tray slides down over the speaker. */
export const CABINET: Box = { x: 4, y: 1, w: 104, h: 12 };
/** (the part you press: its right end, clear of the page's Back button in the corner) */
export const DRAWER: Box = { x: 44, y: 1, w: 64, h: 12 };
export const TRAY = { x: 3, y: 13, w: 106, h: 102, cols: 3, pw: 30, ph: 44, gx: 34, gy: 48, ox: 6, oy: 5 };
/** Where the drawer's n-th pedal sits (the tray fully out). */
export const trayPedal = (i: number): Box => ({ x: TRAY.x + TRAY.ox + (i % TRAY.cols) * TRAY.gx, y: TRAY.y + TRAY.oy + Math.floor(i / TRAY.cols) * TRAY.gy, w: TRAY.pw, h: TRAY.ph });
/** The studio strip on the wall, right of the light: undo, redo, reset, WAV, MIDI. */
export const STRIP: Box = { x: 531, y: 1, w: 106, h: 12 };
export const STRIP_BTNS: [string, string, string, number][] = [
  ['wl.undo', 'UNDO', 'Undo (Ctrl+Z)', 19], ['wl.redo', 'REDO', 'Redo (Ctrl+Shift+Z)', 19],
  ['wl.reset', 'RESET', 'Reset: a fresh project (press twice; Undo brings it back)', 21],
  ['wl.wav', 'WAV', 'Save a WAV: the tape’s four tracks, or a few bars of the speakers', 18], ['wl.midi', 'MIDI', 'Play the synth from a MIDI keyboard', 19],
];
/** How far the groovebox's frame reaches up past its top row (its jacks sit there, their names above them). */
export const GB_TOP = 10;
/** The groovebox's body as drawn: GB, its frame reaching up GB_TOP. */
export const GB_FRAME: Device = { ...GB, y: GB.y - GB_TOP, h: GB.h + GB_TOP };
export const DEVICES = [GB, SYN, BOARD, MX, SPK_L, SPK_R];

/** The boxes the camera zooms to. */
export const VIEWS: Record<string, Box> = {
  desk: { x: 0, y: 0, w: WW, h: WH },
  gb: { x: GB.x - 6, y: GB.y - 20, w: GB.w + 14, h: GB.h + 26 },
  syn: { x: SYN.x - 6, y: SYN.y - 15, w: SYN.w + 14, h: SYN.h + 21 },
  board: { x: BOARD.x - 6, y: BOARD.y - 10, w: BOARD.w + 14, h: BOARD.h + 16 },
  mx: { x: MX.x - 8, y: MX.y - 10, w: MX.w + 16, h: MX.h + 16 },
  spk: { x: 0, y: 10, w: 112, h: 120 },
  drawer: { x: 0, y: 0, w: 412, h: 126 },
};
/** Each device's zoom button (its middle), on its top right corner: in to it, and back out. */
export const ZOOMS: { view: 'gb' | 'syn' | 'board' | 'mx'; name: string; x: number; y: number }[] = [
  { view: 'gb', name: 'groovebox', x: GB.x + GB.w - 1, y: GB.y - GB_TOP - 3 },
  { view: 'syn', name: 'synth', x: SYN.x + SYN.w + 1, y: SYN.y - 8 },
  { view: 'board', name: 'pedals', x: BOARD.x + BOARD.w, y: BOARD.y - 2 },
  { view: 'mx', name: 'mixer', x: MX.x + MX.w - 1, y: MX.y - 2 },
];

// ---------- the clutter (what you can touch) ----------
export const MUG: Box = { x: 592, y: 316, w: 40, h: 38 };
/** The plant: its pot's middle is at (x + 30, y + 36); its leaves fill the box (clear of the speaker above, the lava lamp left and the cassette below). */
export const PLANT: Box = { x: 570, y: 120, w: 66, h: 66 };
export const STICKY: Box = { x: 584, y: 256, w: 50, h: 52 };
export const LAVA: Box = { x: 546, y: 126, w: 18, h: 52 };
export const CASSETTE: Box = { x: 544, y: 190, w: 90, h: 50 };
export const PHONE: Box = { x: 544, y: 254, w: 30, h: 56 };
/** The studio light: a long bar on the wall above the desk, shining down over all of it. */
export const LIGHT: Box = { x: 112, y: 1, w: 416, h: 11 };
export const SNACKS: Box = { x: 546, y: 322, w: 34, h: 28 };

// ---------- the controls ----------
const knob = (id: string, dev: string, label: string, cx: number, cy: number, steps?: number): Ctl =>
  ({ id, kind: 'knob', label, dev, x: cx - 7, y: cy - 6, w: 14, h: 16, cx, cy, steps });
const button = (id: string, dev: string, label: string, x: number, y: number, w: number, h: number, kind: Kind = 'button'): Ctl => ({ id, kind, label, dev, x, y, w, h });
const jack = (id: string, dev: string, label: string, cx: number, cy: number, dir: 'in' | 'out'): Ctl =>
  ({ id, kind: 'jack', label, dev, x: cx - 4, y: cy - 4, w: 9, h: 9, cx, cy, dir });

export const GB_KNOBS = ['tempo', 'swing', 'vol', 'pitch', 'decay', 'tone'];
export const GB_KNOB_LABEL = ['TEMPO', 'SWING', 'LEVEL', 'PITCH', 'DECAY', 'TONE'];
export const GB_MODES = ['STEP', 'VEL', 'PROB', 'RATCH'];
export const GB_FUNCS = ['fill', 'mute', 'solo', 'clear', 'copy', 'paste', 'gen', 'chain'];
export const GB_FUNC_LABEL = ['FILL', 'MUTE', 'SOLO', 'CLEAR', 'COPY', 'PASTE', 'GEN', 'SONG'];
/** The groovebox's buttons (on the right, names printed on them): where each row is. */
export const GBB = { x: 96, w: 90, play: 56, mode: 69, pat: 88, edit: 107, f1: 120, f2: 131 };

/** The jacks: the groovebox's along the top of its frame, the synth's at the left of its top row; each jack's name printed above it (clear of the cable hanging from it). */
/** The groovebox's jacks: id, the name printed under it, what it's called (read out, and the tooltip's start). */
export const GB_JACKS: [string, string, string][] = [
  ['gb.o0', 'KICK', 'KICK out: Kick, Boom (patched, they leave MAIN)'],
  ['gb.o1', 'SNR', 'SNR out: Snare, Rimshot, Clap (patched, they leave MAIN)'],
  ['gb.o2', 'HAT', 'HAT out: Closed hat, Open hat, Shaker, Crash, Ride (patched, they leave MAIN)'],
  ['gb.o3', 'PERC', 'PERC out: Low, Mid and High tom, Conga, Cowbell, Clave (patched, they leave MAIN)'],
  ['gb.main', 'MAIN', 'Groovebox main out'], ['gb.seq', 'SEQ', 'Groovebox SEQ out (its synth track, to the synth)'],
];
/** Where along the groovebox each jack's middle is (the four group outs together, a gap, MAIN and SEQ), and how far down. */
export const GB_JACK_X = [22, 44, 66, 88, 134, 160];
export const GB_JACK_Y = 3;
export const SYN_JACKS: [string, string, string, 'in' | 'out'][] = [['syn.seq', 'SEQ', 'Synth SEQ in (from the groovebox)', 'in'], ['syn.out', 'OUT', 'Synth out', 'out']];
export const SYN_JACK_X = [18, 38];
/** (the synth's jacks' names go under them: their cables go up, to the pedals and the mixer) */
export const SYN_JACK_Y = 11;

/** Where the groovebox's parts are. */
export const GBL = {
  screen: { x: GB.x + 8, y: GB.y + 12, w: 80, h: 34 },
  pads: { x: GB.x + 8, y: GB.y + 52, size: 18, gap: 2 },
  steps: { x: GB.x + 8, y: GB.y + 146, w: 9, gap: 2, h: 10 },
};

export const SYN_KNOBS: [string, string, number?][][] = [
  [['w1', 'WAVE 1', 4 + INSTS.length], ['w2', 'WAVE 2', 4], ['det', 'DETUNE'], ['mix', 'MIX'], ['sub', 'SUB'], ['noise', 'NOISE'], ['ftype', 'FILTER', 3]],
  [['cut', 'CUTOFF'], ['res', 'RESO'], ['env', 'ENV'], ['fa', 'F.ATK'], ['fd', 'F.DEC'], ['fs', 'F.SUS'], ['fr', 'F.REL']],
  [['a', 'ATTACK'], ['d', 'DECAY'], ['s', 'SUSTN'], ['r', 'RELEAS'], ['glide', 'GLIDE'], ['level', 'LEVEL'], ['key', 'KEY', 12]],
  [['lfoRate', 'LFO'], ['lfoDepth', 'DEPTH'], ['lfoTarget', 'TO', 3], ['arp', 'ARP', 4], ['arpRate', 'A.RATE', 4], ['arpOct', 'A.OCT', 3], ['scale', 'SCALE', 4]],
];
export const SYNL = {
  screen: { x: SYN.x + 52, y: SYN.y + 9, w: 66, h: 16 },
  keys: { x: SYN.x + 16, y: SYN.y + 118, white: 10, h: 44, count: 49 },   // four octaves, C to C
};
/** The keyboard's white keys (in semitones from its lowest C). */
export const WHITE = [0, 2, 4, 5, 7, 9, 11];
export const isBlack = (n: number) => [1, 3, 6, 8, 10].includes(n % 12);

/** A pedal's place on the board (slot 0–4). */
export const pedalBox = (slot: number): Box => ({ x: BOARD.x + 10 + slot * 56, y: BOARD.y + 10, w: 46, h: 72 });

export function controls(board: readonly PedalKind[]): Ctl[] {
  const out: Ctl[] = [];
  // the groovebox: its jacks in a row along the top (the four group outs, MAIN, SEQ)
  const g = GB;
  GB_JACKS.forEach(([id, , label], i) => out.push(jack(id, 'gb', label, g.x + GB_JACK_X[i], g.y + GB_JACK_Y, 'out')));
  // the kit: up and down, one over the other, right of the knobs (its name under them, clear of the SEQ cable)
  out.push(button('gb.kitprev', 'gb', 'Previous drum kit', g.x + 171, g.y + 26, 13, 9));
  out.push(button('gb.kitnext', 'gb', 'Next drum kit', g.x + 171, g.y + 37, 13, 9));
  GB_KNOBS.forEach((k, i) => out.push(knob(`gb.${k}`, 'gb', GB_KNOB_LABEL[i], g.x + 101 + (i % 3) * 26, g.y + 18 + Math.floor(i / 3) * 22)));
  const { pads, steps } = GBL;
  for (let i = 0; i < 16; i++) {
    const r = Math.floor(i / 4), c = i % 4;
    // pad 1 at the bottom left, as on the real thing
    out.push(button(`gb.pad${i}`, 'gb', `Pad ${i + 1}: ${TRACK_NAME[TRACKS[i]]}`, pads.x + c * (pads.size + pads.gap), pads.y + (3 - r) * (pads.size + pads.gap), pads.size, pads.size, 'pad'));
  }
  for (let i = 0; i < 16; i++) out.push(button(`gb.step${i}`, 'gb', `Step ${i + 1}`, steps.x + i * (steps.w + steps.gap), steps.y, steps.w, steps.h, 'step'));
  const bx = g.x + GBB.x;
  ['play', 'stop', 'rec'].forEach((id, i) => out.push(button(`gb.${id}`, 'gb', id.toUpperCase(), bx + i * 31, g.y + GBB.play, 28, 10)));
  out.push(button('gb.drums', 'gb', 'DRUMS: the pads play the drums', bx, g.y + GBB.mode, 44, 10));
  out.push(button('gb.synth', 'gb', 'SYNTH: the pads choose the synth’s pages; play a key, then the steps', bx + 46, g.y + GBB.mode, 44, 10));
  for (let i = 0; i < 4; i++) out.push(button(`gb.pat${i}`, 'gb', `Pattern ${'ABCD'[i]}`, bx + i * 23, g.y + GBB.pat, 21, 9));
  for (let i = 0; i < 4; i++) out.push(button(`gb.m${i}`, 'gb', `${GB_MODES[i]} mode`, bx + i * 23, g.y + GBB.edit, 21, 9));
  GB_FUNCS.forEach((id, i) => out.push(button(`gb.${id}`, 'gb', GB_FUNC_LABEL[i], bx + (i % 4) * 23, g.y + (i < 4 ? GBB.f1 : GBB.f2), 21, 9)));
  // the synth
  const s = SYN;
  // its jacks at the left of the top row; then the screen, the preset buttons, MONO, LOCK, ARP, HOLD
  SYN_JACKS.forEach(([id, , label, dir], i) => out.push(jack(id, 'syn', label, s.x + SYN_JACK_X[i], s.y + SYN_JACK_Y, dir)));
  out.push(button('syn.prev', 'syn', 'Previous preset', s.x + 122, s.y + 9, 9, 8));
  out.push(button('syn.next', 'syn', 'Next preset', s.x + 122, s.y + 18, 9, 8));
  out.push(button('syn.mono', 'syn', 'MONO', s.x + 138, s.y + 12, 18, 9));
  out.push(button('syn.lock', 'syn', 'LOCK: the keys keep to the key and scale', s.x + 160, s.y + 12, 20, 9));
  out.push(button('syn.hold', 'syn', 'HOLD: a key you press stays down (press it again to let go); with ARP, the held keys keep playing', s.x + 208, s.y + 12, 20, 9));
  out.push(button('syn.arpbtn', 'syn', 'ARP: the held keys play one after another', s.x + 184, s.y + 12, 20, 9));
  out.push(button('syn.octdn', 'syn', 'Octave down', s.x + s.w - 58, s.y + 12, 12, 9));
  out.push(button('syn.octup', 'syn', 'Octave up', s.x + s.w - 44, s.y + 12, 12, 9));
  SYN_KNOBS.forEach((row, r) => row.forEach(([id, label, n], c) => out.push(knob(`syn.${id}`, 'syn', label, s.x + 22 + Math.round((c * (s.w - 44)) / 6), s.y + 36 + r * 20, n))));
  const k = SYNL.keys;
  let wi = 0;
  for (let n = 0; n < k.count; n++) {
    const black = isBlack(n);
    if (black) out.push(button(`syn.key${n}`, 'syn', `Key ${n + 1}`, k.x + wi * k.white - 3, k.y, 6, 25, 'key'));
    else { out.push(button(`syn.key${n}`, 'syn', `Key ${n + 1}`, k.x + wi * k.white, k.y, k.white, k.h, 'key')); wi++; }
  }
  // the pedals on the board
  board.forEach((kind, slot) => {
    const b = pedalBox(slot), info = PEDALS[kind];
    out.push(jack(`pd.${kind}.in`, `pd.${kind}`, `${info.name} in`, b.x + 5, b.y + 5, 'in'));
    out.push(jack(`pd.${kind}.out`, `pd.${kind}`, `${info.name} out`, b.x + b.w - 6, b.y + 5, 'out'));
    const n = info.knobs.length;
    info.knobs.forEach((label, i) => out.push(knob(`pd.${kind}.k${i}`, `pd.${kind}`, label, b.x + b.w / 2 + (i - (n - 1) / 2) * 15, b.y + 25)));
    out.push(button(`pd.${kind}.sw`, `pd.${kind}`, `${info.name} footswitch`, b.x + 13, b.y + 46, 20, 20, 'foot'));
  });
  // the mixer: three channels and the master
  const m = MX;
  for (let i = 0; i < 4; i++) {
    const x = m.x + 6 + i * 29;
    if (i < 3) out.push(jack(`mx.in${i}`, 'mx', `Mixer input ${['groove', 'synth', 'aux'][i]}`, x + 10, m.y + 6, 'in'));
    else out.push(jack('mx.out', 'mx', 'Mixer master out', x + 10, m.y + 6, 'out'));
    out.push(button(`mx.f${i}`, 'mx', `${['Groove', 'Synth', 'Aux', 'Master'][i]} fader`, x + 5, m.y + 34, 12, 54, 'fader'));
    if (i < 3) out.push(button(`mx.m${i}`, 'mx', `Mute ${['groove', 'synth', 'aux'][i]}`, x + 2, m.y + 16, 18, 8));
  }
  // the speakers
  out.push(jack('spk.in', 'spk', 'Speakers in', SPK_L.x + SPK_L.w - 10, SPK_L.y + 8, 'in'));
  // the things on the desk you can touch
  const thing = (id: string, label: string, b: Box) => out.push({ id, kind: 'thing', label, dev: 'desk', ...b });
  thing('cl.mug', 'Coffee mug: take a sip', MUG);
  thing('cl.sticky', 'Sticky note: the next tip', STICKY);
  thing('cl.phone', 'Phone: metronome on or off', PHONE);
  thing('cl.light', 'Studio light: on or off', LIGHT);
  // the cassette deck's buttons: start, stop, back and forward through its four tracks
  const c = CASSETTE;
  out.push(button('tp.start', 'tape', 'Tape: start (records onto an empty track)', c.x + 62, c.y + 7, 11, 9));
  out.push(button('tp.stop', 'tape', 'Tape: stop (hold to erase this track)', c.x + 75, c.y + 7, 11, 9));
  out.push(button('tp.prev', 'tape', 'Tape: previous track', c.x + 62, c.y + 18, 11, 9));
  out.push(button('tp.next', 'tape', 'Tape: next track', c.x + 75, c.y + 18, 11, 9));
  thing('cl.drawer', 'Pedal drawer: open it, then drag a pedal onto the board', DRAWER);
  let sx = STRIP.x + 1;
  for (const [id, , label, w] of STRIP_BTNS) { out.push(button(id, 'wall', label, sx, STRIP.y + 2, w, 8)); sx += w + 2; }
  thing('cl.plant', 'The plant', PLANT);
  for (const z of ZOOMS) out.push({ id: `zm.${z.view}`, kind: 'zoom', label: `Zoom in on the ${z.name}`, dev: 'desk', x: z.x - 7, y: z.y - 7, w: 14, h: 14, cx: z.x, cy: z.y });
  return out;
}
