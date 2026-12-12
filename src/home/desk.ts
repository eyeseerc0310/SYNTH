// desk.ts (HOMEBASE) — the picture: a wooden desk seen from high above, the
// gear on it (groovebox, synth, pedals, mixer, speakers), the clutter round
// the edges, and the patch cables. Low resolution, a limited palette and
// ordered dithering, like the other places.
//
// TWO LAYERS. What never moves (the desk, the gear's bodies, their printed
// names, the clutter's bodies) is painted once into a still picture and lit
// (baked): the room's light, the studio light's broad warm pool from the
// bar on the wall, the lava lamp's glow and the gear's shadows, stepped into a few levels with a dither
// between them. Each frame starts from that and draws what moves on top:
// knob pointers, LEDs, pads, screens, speaker cones, cables, the lava... lit
// by the same light (LEDs and screens give their own, and at night they
// light the room round them). Everything works on plain pixel arrays, so the
// front page's card can draw it in a worker.

import { BAYER, fbm, hash } from '../shared/noise';
import type { RGB } from '../shared/colour';
import { text, textW } from './font';
import type { Light } from './palettes';
import { PEDALS, TRACKS, TRACK_SHORT, type PedalKind, type Project } from './model';
import {
  WW, WH, GB, SYN, BOARD, MX, SPK_L, SPK_R, CABINET, GBL, SYNL, isBlack, pedalBox, controls,
  MUG, PLANT, STICKY, LIGHT, LAVA, CASSETTE, PHONE, SNACKS, ZOOMS, GBB, STRIP, STRIP_BTNS, TRAY, trayPedal,
  GB_FRAME, GB_JACKS, GB_JACK_X, GB_JACK_Y, SYN_JACKS, SYN_JACK_X, SYN_JACK_Y,
  type Box, type Ctl, type Device,
} from './layout';
import type { Rope } from './cables';
import type { LoopState } from './pedals';

const hexRGB = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const pk = (r: number, g: number, b: number) => (0xff000000 | (Math.min(255, Math.max(0, b | 0)) << 16) | (Math.min(255, Math.max(0, g | 0)) << 8) | Math.min(255, Math.max(0, r | 0))) | 0;
const P = (c: RGB) => pk(c[0], c[1], c[2]);
const dk = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const lt = (c: RGB, k: number): RGB => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k];

/** Each track's colour (the pads light up in it): kicks red-orange, snares and claps yellow and pink, hats blue-green, toms green, hand percussion violet, cymbals pale; the synth amber. */
export const TRACK_COL: RGB[] = [
  [240, 120, 80], [240, 92, 70], [240, 200, 90], [230, 180, 110], [250, 150, 190], [140, 220, 200], [110, 190, 240], [150, 230, 170],
  [170, 220, 110], [190, 226, 110], [212, 232, 120], [180, 140, 240], [230, 160, 240], [200, 170, 250], [240, 236, 200], [220, 226, 236], [255, 170, 100],
];
const SEQ_COL: RGB = [255, 170, 100];
/** The names printed on the groovebox's buttons. */
const GB_FACE: Record<string, string> = {
  'gb.play': 'PLAY', 'gb.stop': 'STOP', 'gb.rec': 'REC', 'gb.drums': 'DRUMS', 'gb.synth': 'SYNTH',
  'gb.pat0': 'A', 'gb.pat1': 'B', 'gb.pat2': 'C', 'gb.pat3': 'D', 'gb.m0': 'STEP', 'gb.m1': 'VEL', 'gb.m2': 'PROB', 'gb.m3': 'RAT',
  'gb.fill': 'FILL', 'gb.mute': 'MUTE', 'gb.solo': 'SOLO', 'gb.clear': 'CLEAR', 'gb.copy': 'COPY', 'gb.paste': 'PASTE', 'gb.gen': 'GEN', 'gb.chain': 'SONG',
};
const gbFace = (id: string): RGB => id === 'gb.rec' ? [150, 52, 48] : id === 'gb.play' ? [60, 126, 78] : id === 'gb.synth' ? [150, 100, 52] : id.startsWith('gb.kit') ? [104, 106, 116] : [84, 86, 94];
export const CABLE_COL: RGB[] = [[214, 64, 58], [236, 190, 60], [70, 130, 220], [80, 180, 90], [236, 130, 50], [160, 90, 200], [226, 222, 214]];

/** How brightly a pad with notes on it glows when it isn't playing. */
const DIM = 0.3;
/** The plant's leaves: all round the pot, a few sizes and greens; those pointing towards you (down) longer, hanging over its rim (drawn last, in front). */
const LEAVES = (() => {
  const out: { a: number; len: number; w: number; lift: number; droop: number; sgn: number; dark: RGB; mid: RGB; lit: RGB; rib: RGB; tip: RGB }[] = [];
  const greens: [RGB, RGB, RGB][] = [[[52, 108, 56], [74, 142, 68], [96, 168, 80]], [[46, 98, 60], [64, 128, 72], [88, 156, 86]], [[60, 116, 50], [86, 152, 64], [112, 178, 82]]];
  // (most up and out over the back and sides of the pot, its front rim left showing; three hang over it)
  const n = 17, up = 14;
  for (let i = 0; i < n; i++) {
    const a = i < up ? Math.PI - 0.55 + (i / (up - 1)) * (Math.PI + 1.1) + (hash(i, 3, 1) - 0.5) * 0.25 : [1.05, 1.75, 2.35][i - up];
    const hang = i >= up;
    const [dark, mid, lit] = greens[i % 3];
    out.push({
      a, len: (hang ? 19 : 17) + hash(i, 7, 2) * 7, w: 3 + hash(i, 5, 3) * 1.2,
      lift: hang ? 0 : 3 + hash(i, 1, 4) * 2, droop: hang ? 8 + hash(i, 2, 5) * 3 : 1.5,
      sgn: i % 2 ? 1 : -1, dark, mid, lit, rib: lt(lit, 0.25), tip: lt(lit, 0.12),
    });
  }
  // (the far ones first, so the near ones hang in front)
  return out.sort((p, q) => Math.sin(p.a) - Math.sin(q.a));
})();

const WOOD: RGB = [148, 98, 60];
const GB_BODY: RGB = [54, 56, 63];
const SYN_BODY: RGB = [224, 214, 192];
const SYN_CHEEK: RGB = [118, 70, 40];
const MX_BODY: RGB = [82, 86, 95];
const SPK_BODY: RGB = [40, 38, 41];
const KNOB_BLACK: RGB = [30, 30, 34];
const METAL: RGB = [176, 178, 184];
const PAD: RGB = [178, 174, 168];
const LCD: RGB = [30, 44, 40];
const AMBER: RGB = [255, 186, 92];
const LED_RED: RGB = [255, 72, 56];
const LED_GREEN: RGB = [110, 240, 120];
const INK: RGB = [235, 230, 220];
const INK_DARK: RGB = [40, 36, 34];

/** What the picture shows this frame (filled in by the page). */
export interface View {
  t: number; dt: number;
  p: Project;
  knob: Record<string, number>;
  lit: Record<string, number>;           // buttons' lights (0–1)
  padFlash: number[];                    // each drum's flash as it plays (0–1, fading back)
  padsUsed: boolean[];                   // which drums have hits in the pattern (their pads glow dimly)
  pageFlash: number[];                   // each synth page's flash as it plays (0–1, fading back)
  playhead: number;                      // the step playing (−1 stopped)
  track: number;                         // the track chosen
  synMode: boolean;                      // the groovebox in SYNTH (the pads are the synth's pages)
  page: number;                          // the synth page chosen
  pagesUsed: boolean[];                  // which pages have notes
  tapeTrack: number; tapeState: 'stopped' | 'play' | 'rec'; tapeHas: boolean[]; tapePos: number;
  mode: number;                          // step, vel, prob, ratchet
  gbScreen: string[];
  synScreen: string[];
  meters: number[];                      // the mixer's three channels and the master (0–1)
  out: number;                           // what's reaching the speakers (0–1)
  pump: number;                          // the speaker cones (0–1, on the kick)
  keysDown: Set<number>;                 // keys pressed (semitones from the keyboard's lowest C)
  keysHeld: Set<number>;                 // keys HOLD is holding (and not pressed just now)
  pedalOn: Partial<Record<PedalKind, boolean>>;
  loop: LoopState;
  ropes: { rope: Rope; col: number; level: number; from: string; to: string }[];
  dragging: { rope: Rope; col: number } | null;
  lampOn: boolean;
  drawer: number;                        // how far the drawer is open (0–1)
  drawerPedals: PedalKind[];
  /** A pedal being dragged out of the drawer: where (art px), and the board slot under it (−1 none). */
  pedalDrag: { kind: PedalKind; x: number; y: number; slot: number } | null;
  /** The wall strip: what can be undone or redone, and RESET waiting for its second press. */
  canUndo: boolean; canRedo: boolean; resetArmed: boolean; midiOn: boolean;
  phoneText: string[]; phoneFlash: number; metronome: boolean;
  muted: boolean; volume: number;
  tip: string[];
  tape: number;                          // the cassette's recording progress (−1 not recording)
  playing: boolean; recording: boolean;
  sparks: { x: number; y: number; age: number }[];
  calm: boolean;
  selected: string | null;               // a jack picked up from the keyboard
  hoverPin: { x: number; y: number } | null;   // a cable's clip under the pointer (it can be moved)
  view: string;                          // what the camera's on ('desk', or a device: its zoom button turns to zoom out)
}

export class Desk {
  readonly W = WW;
  readonly H = WH;
  img: ImageData;
  px: Int32Array;
  private base = new Int32Array(WW * WH);         // the still picture, unlit
  private lit = new Int32Array(WW * WH);          // … and lit
  private shadow = new Float32Array(WW * WH);     // 0–1: how much the gear shades the desk here
  private L = new Float32Array(WW * WH * 3);      // the light (stepped), per pixel
  private ctls: Ctl[] = [];
  private light!: Light;
  // what the clutter's doing
  private ripple: number[] = [];      // the mug: rings from the kicks (their ages)
  private steam: { x: number; y: number; age: number }[] = [];
  private plant = 0; private plantV = 0;
  private lava = 0;
  private reels = 0;
  private loud = 0;
  private sip = 0;                    // a sip just now (the coffee rocks)

  constructor() {
    this.img = new ImageData(WW, WH);
    this.px = new Int32Array(this.img.data.buffer);
  }

  /** Paint and light the still picture (when the board, the light or the lamp changes). */
  bake(p: Project, light: Light, lampOn: boolean): void {
    this.light = light;
    this.ctls = controls(p.board);
    this.base.fill(0);
    this.shadow.fill(0);
    this.paintRoom();
    this.paintClutter();
    this.paintSpeaker(SPK_L, true);
    this.paintSpeaker(SPK_R, false);
    this.paintBoard(p.board);
    this.paintMixer();
    this.paintGroovebox();
    this.paintSynth();
    for (const c of this.ctls) {
      if (c.kind === 'knob') this.paintKnob(c);
      else if (c.kind === 'jack') this.paintJack(c);
    }
    this.lightUp(lampOn);
  }

  // ---------- painting the still picture ----------
  private put(x: number, y: number, c: RGB): void {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= WW || y >= WH) return;
    this.base[y * WW + x] = P(c);
  }
  private rect(x: number, y: number, w: number, h: number, c: RGB): void {
    const v = P(c);
    for (let j = Math.max(0, y | 0); j < Math.min(WH, (y + h) | 0); j++) this.base.fill(v, j * WW + Math.max(0, x | 0), j * WW + Math.min(WW, (x + w) | 0));
  }
  private disc(cx: number, cy: number, r: number, c: RGB | ((dx: number, dy: number, d: number) => RGB | null)): void {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy);
      if (d > r) continue;
      const col = typeof c === 'function' ? c(dx, dy, d / r) : c;
      if (col) this.put(x, y, col);
    }
  }
  private label(x: number, y: number, s: string, c: RGB, centre = false): void {
    if (centre) x = Math.round(x - textW(s) / 2);
    text((a, b) => this.put(a, b, c), x, y, s);
  }
  /** A shadow cast down and to the right of a box (soft at its edge). */
  private castShadow(b: Box, dx = 3, dy = 4, k = 0.6): void {
    for (let y = b.y + dy; y < b.y + b.h + dy + 2; y++) for (let x = b.x + dx; x < b.x + b.w + dx + 2; x++) {
      if (x < 0 || y < 0 || x >= WW || y >= WH) continue;
      const edge = Math.min(x - b.x - dx, y - b.y - dy, b.x + b.w + dx + 1 - x, b.y + b.h + dy + 1 - y);
      const v = edge >= 1 ? k : k * 0.55;
      const i = y * WW + x;
      if (this.shadow[i] < v) this.shadow[i] = v;
    }
  }
  private castDisc(cx: number, cy: number, r: number, k = 0.5): void {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= WW || y >= WH) continue;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      if (d > 1) continue;
      const i = y * WW + x, v = d > 0.8 ? k * 0.55 : k;
      if (this.shadow[i] < v) this.shadow[i] = v;
    }
  }
  /** A device's body: a top face (lit edge at the top and left), a darker front face below it, a shadow. */
  private body(d: Box & { front: number }, top: RGB, front = dk(top, 0.62), chamfer = 2): void {
    this.castShadow(d);
    const fy = d.y + d.h - d.front;
    for (let y = d.y; y < d.y + d.h; y++) for (let x = d.x; x < d.x + d.w; x++) {
      const ex = Math.min(x - d.x, d.x + d.w - 1 - x), ey = Math.min(y - d.y, d.y + d.h - 1 - y);
      if (ex + ey < chamfer) continue;   // the rounded corners
      let c: RGB;
      if (y >= fy) c = y === fy ? dk(top, 0.8) : y === d.y + d.h - 1 ? dk(front, 0.75) : front;
      else if (y === d.y || x === d.x) c = lt(top, 0.18);
      else if (x === d.x + d.w - 1) c = dk(top, 0.85);
      else c = top;
      this.put(x, y, c);
    }
  }

  private paintRoom(): void {
    // the desk: one slab of wood, its grain running across, a seam or two
    for (let y = 16; y < WH; y++) for (let x = 0; x < WW; x++) {
      const g = fbm(x * 0.012, y * 0.22, 7, 3) + 0.25 * fbm(x * 0.05, y * 0.6, 9, 2);
      const knot = fbm(x * 0.04, y * 0.04, 13, 2);
      let k = g < 0.42 ? 0.86 : g < 0.56 ? 1 : 1.09;
      if (knot > 0.72) k *= 0.88;
      const seam = y === 132 || y === 250;
      this.put(x, y, seam ? dk(WOOD, 0.62) : dk(WOOD, k));
    }
    // the desk's front edge
    this.rect(0, WH - 6, WW, 6, dk(WOOD, 0.62));
    this.rect(0, WH - 6, WW, 1, lt(WOOD, 0.1));
    // the wall behind, and the studio light's bar on it (its glowing strip is drawn each frame)
    this.rect(0, 0, WW, 16, [58, 52, 60]);
    this.rect(0, 14, WW, 2, [40, 36, 42]);
    const lb = LIGHT;
    this.castShadow({ x: lb.x, y: lb.y, w: lb.w, h: lb.h }, 1, 3, 0.5);
    this.rect(lb.x, lb.y, lb.w, lb.h, [70, 72, 80]);
    this.rect(lb.x, lb.y, lb.w, 1, [120, 122, 130]);
    this.rect(lb.x, lb.y + lb.h - 1, lb.w, 1, [36, 36, 42]);
    for (const bx of [lb.x + 3, lb.x + lb.w - 6]) this.rect(bx, lb.y + 3, 3, 5, [110, 112, 120]);   // its end caps
    // left of the light: the pedal drawer, a wooden cabinet on the wall (its handle in the middle)
    const d = CABINET;
    this.castShadow({ x: d.x, y: d.y, w: d.w, h: d.h }, 1, 3, 0.5);
    this.rect(d.x, d.y, d.w, d.h, dk(WOOD, 0.8));
    this.rect(d.x, d.y, d.w, 1, WOOD);
    this.rect(d.x, d.y + d.h - 1, d.w, 1, dk(WOOD, 0.45));
    this.rect(d.x + 42, d.y + 2, d.w - 44, d.h - 4, dk(WOOD, 0.66));   // the drawer's front (its name lit each frame)
    this.rect(d.x + 82, d.y + 5, 16, 2, METAL);                        // its handle
    this.rect(d.x + 82, d.y + 7, 16, 1, dk(METAL, 0.6));
    // right of the light: the studio strip, the light's own grey; its buttons' names lit each frame
    const sb = STRIP;
    this.castShadow({ x: sb.x, y: sb.y, w: sb.w, h: sb.h }, 1, 3, 0.5);
    this.rect(sb.x, sb.y, sb.w, sb.h, [70, 72, 80]);
    this.rect(sb.x, sb.y, sb.w, 1, [120, 122, 130]);
    this.rect(sb.x, sb.y + sb.h - 1, sb.w, 1, [36, 36, 42]);
    for (const c of this.ctls) if (c.dev === 'wall') {
      this.rect(c.x, c.y, c.w, c.h, c.id === 'wl.reset' ? [104, 64, 60] : [50, 52, 58]);
      this.rect(c.x, c.y + c.h - 1, c.w, 1, [30, 30, 36]);
    }
  }

  private paintClutter(): void {
    // the plant's pot (its leaves move: drawn each frame)
    const px = PLANT.x + 30, py = PLANT.y + 38;
    this.castDisc(px + 3, py + 4, 14);
    this.disc(px, py, 14, (dx, dy, d) => d > 0.87 ? [150, 78, 52] : dx + dy < -7 ? [214, 122, 82] : [188, 102, 66]);
    this.disc(px, py, 11, (dx, dy) => hash(Math.floor(dx + 20), Math.floor(dy + 20), 9) > 0.8 ? [92, 66, 46] : [70, 50, 36]);
    // the pad of sticky notes: the sheets under the top one showing at its edge (its words are drawn each frame)
    const st = STICKY;
    this.castShadow(st, 2, 3, 0.4);
    this.rect(st.x + 1, st.y + 2, st.w, st.h, [214, 188, 74]);
    this.rect(st.x + 1, st.y + st.h, st.w, 2, [196, 170, 62]);
    this.rect(st.x, st.y, st.w, st.h, [246, 222, 104]);
    this.rect(st.x, st.y, st.w, 4, [232, 204, 84]);
    this.rect(st.x, st.y + 4, st.w, 1, [252, 232, 130]);
    // the mug's body (the coffee moves)
    const mx = MUG.x + 16, my = MUG.y + 19;
    this.castDisc(mx + 3, my + 2, 16.5, 0.55);
    this.rect(mx + 12, my - 7, 9, 13, [214, 206, 192]);
    this.rect(mx + 12, my - 6, 9, 1, [236, 230, 218]);
    this.rect(mx + 14, my - 4, 4, 7, dk(WOOD, 0.9));
    this.disc(mx, my, 15.5, (dx, dy, d) => d > 0.88 ? (dx + dy < 0 ? [250, 246, 236] : [196, 188, 176]) : d > 0.8 ? [44, 28, 18] : [64, 40, 26]);
    // the lava lamp: its base, the glass (the wax is drawn each frame), its cap
    const l = LAVA;
    this.castShadow({ x: l.x + 2, y: l.y + 10, w: l.w - 4, h: l.h - 10 }, 3, 3, 0.45);
    this.rect(l.x + 2, l.y + l.h - 12, l.w - 4, 12, [150, 150, 160]);
    this.rect(l.x + 4, l.y, l.w - 8, 6, [150, 150, 160]);
    // the cassette deck
    const c = CASSETTE;
    this.body({ ...c, front: 6 }, [70, 66, 62]);
    this.rect(c.x + 8, c.y + 6, 50, 30, [30, 28, 28]);
    this.rect(c.x + 10, c.y + 8, 46, 26, [196, 190, 176]);   // the tape's label
    this.rect(c.x + 14, c.y + 15, 38, 11, [40, 36, 34]);      // its window
    // its buttons: start, stop, back, forward (their icons are lit, drawn each frame)
    for (const b of this.ctls) if (b.dev === 'tape') {
      this.rect(b.x, b.y, b.w, b.h, [70, 68, 66]);
      this.rect(b.x, b.y, b.w, 1, [110, 106, 102]);
      this.rect(b.x, b.y + b.h - 1, b.w, 1, [36, 34, 32]);
    }
    this.rect(c.x + 62, c.y + 30, 24, 11, [30, 28, 28]);   // the track's window
    // the phone (its screen is drawn each frame)
    this.body({ ...PHONE, front: 2 }, [36, 36, 40], [20, 20, 24], 3);
    // the snacks: a crinkled bag
    this.castShadow(SNACKS, 2, 3, 0.4);
    for (let y = SNACKS.y; y < SNACKS.y + SNACKS.h; y++) for (let x = SNACKS.x; x < SNACKS.x + SNACKS.w; x++) {
      const k = hash(x >> 1, y >> 1, 5) > 0.7 ? 1.18 : 1;
      this.put(x, y, dk([210, 70, 60], 0.85 * k));
    }
    this.rect(SNACKS.x + 6, SNACKS.y + 10, 22, 8, [246, 210, 90]);
    this.label(SNACKS.x + 7, SNACKS.y + 11, 'CHIP', [150, 40, 30]);
  }

  private paintSpeaker(d: Device, withJack: boolean): void {
    this.body(d, [52, 50, 54], SPK_BODY, 2);
    // the front: a woofer and a tweeter (their cones are drawn each frame)
    const cx = d.x + d.w / 2, fy = d.y + d.h - d.front;
    this.disc(cx, fy + 9, 6, [18, 18, 20]);
    this.disc(cx, d.y + d.h - 27, 22, [18, 18, 20]);
    for (const sx of [d.x + 5, d.x + d.w - 6]) for (const sy of [fy + 3, d.y + d.h - 5]) this.disc(sx, sy, 1.5, METAL);
    this.label(cx, fy + 18, withJack ? 'L' : 'R', [90, 88, 92], true);
    // the top: a little brand plate
    this.rect(d.x + 8, d.y + 10, 26, 7, [30, 30, 32]);
    this.label(d.x + 10, d.y + 11, 'HOME', [150, 148, 150]);
  }

  private paintBoard(board: readonly PedalKind[]): void {
    this.body(BOARD, [40, 40, 44], [26, 26, 30], 2);
    // the board's rails
    for (let x = BOARD.x + 4; x < BOARD.x + BOARD.w - 4; x++) for (const y of [BOARD.y + 6, BOARD.y + BOARD.h - 12]) this.put(x, y, [60, 60, 66]);
    board.forEach((kind, i) => this.paintPedal(kind, pedalBox(i)));
  }
  paintPedal(kind: PedalKind, b: Box): void {
    const info = PEDALS[kind], col = hexRGB(info.colour);
    this.body({ ...b, front: 5 }, col, dk(col, 0.6), 2);
    this.label(b.x + b.w / 2, b.y + 12, info.label, dk(col, 0.35), true);
    // the footswitch's ring
    const fx = b.x + 23, fy = b.y + 56;
    this.disc(fx, fy, 8, (_x, _y, d) => d > 0.82 ? dk(METAL, 0.55) : null);
    // a spring or a room for the reverb, a tape window for the looper
    if (kind === 'verb') for (let x = b.x + 30; x < b.x + 42; x++) this.put(x, b.y + 41 + (x % 3 === 0 ? 0 : 1), dk(col, 0.4));
  }

  private paintMixer(): void {
    this.body(MX, MX_BODY, dk(MX_BODY, 0.6), 2);
    const names = ['GRV', 'SYN', 'AUX', 'OUT'];
    for (let i = 0; i < 4; i++) {
      const x = MX.x + 6 + i * 29;
      if (i) for (let y = MX.y + 3; y < MX.y + MX.h - 8; y++) this.put(x - 3, y, dk(MX_BODY, 0.8));
      this.label(x + 11, MX.y + 27, names[i], INK, true);
      // the fader's slot
      this.rect(x + 10, MX.y + 36, 2, 50, [16, 16, 18]);
      for (let k = 0; k <= 4; k++) this.rect(x + 6, MX.y + 36 + k * 12, 3, 1, dk(INK, 0.7));
    }
    // the master's needle meter
    this.rect(MX.x + 93, MX.y + 13, 24, 11, [236, 222, 186]);
  }

  private paintGroovebox(): void {
    this.body(GB_FRAME, GB_BODY);
    // the jacks' names, above them along the top
    GB_JACKS.forEach(([id, name], i) => this.label(GB.x + GB_JACK_X[i], GB.y + GB_JACK_Y - 9, name, id === 'gb.seq' ? SEQ_COL : INK, true));
    const s = GBL.screen;
    this.rect(s.x - 2, s.y - 2, s.w + 4, s.h + 4, [22, 22, 26]);
    this.rect(s.x, s.y, s.w, s.h, LCD);
    // the pads' wells
    for (const c of this.ctls) {
      if (c.kind === 'pad') { this.rect(c.x - 1, c.y - 1, c.w + 2, c.h + 2, [28, 28, 32]); this.rect(c.x, c.y, c.w, c.h, PAD); this.rect(c.x, c.y, c.w, 1, lt(PAD, 0.3)); this.rect(c.x, c.y + c.h - 1, c.w, 1, dk(PAD, 0.75)); }
      if (c.kind === 'step') { this.rect(c.x, c.y, c.w, c.h, [210, 204, 194]); this.rect(c.x, c.y + c.h - 1, c.w, 1, [150, 144, 136]); }
      if (c.kind === 'button' && c.dev === 'gb') {
        const col = gbFace(c.id);
        this.rect(c.x, c.y, c.w, c.h, col);
        this.rect(c.x, c.y, c.w, 1, lt(col, 0.25));
        this.rect(c.x, c.y + c.h - 1, c.w, 1, dk(col, 0.6));
        const name = GB_FACE[c.id];
        if (name) this.label(c.x + Math.ceil(c.w / 2), c.y + Math.floor((c.h - 5) / 2), name, INK, true);
      }
    }
    // the headings over the rows of buttons
    const bx = GB.x + GBB.x;
    this.label(bx, GB.y + GBB.pat - 7, 'PATTERN', dk(INK, 0.7));
    this.label(bx, GB.y + GBB.edit - 7, 'EDIT STEPS', dk(INK, 0.7));
    // the kit: two buttons, one over the other (up: the kit before, down: the next), its name under them
    const kn = this.ctls.find(x => x.id === 'gb.kitnext')!;
    this.label(kn.x + Math.ceil(kn.w / 2), kn.y + kn.h + 2, 'KIT', INK, true);
    for (const [id, dir] of [['gb.kitprev', -1], ['gb.kitnext', 1]] as const) {
      const c = this.ctls.find(x => x.id === id)!;
      const mx = c.x + Math.floor(c.w / 2), my = c.y + 4;
      for (let k = 0; k < 3; k++) for (let j = -k; j <= k; j++) this.put(mx + j, my + dir * (1 - k), [250, 246, 236]);
    }
    this.label(GB.x + 148, GB.y + 158, 'HB-16', [240, 150, 80]);
    // a sticker on its corner
    this.disc(GB.x + 178, GB.y + 160, 5, (_x, _y, d) => d > 0.8 ? [250, 250, 250] : [250, 210, 70]);
    this.put(GB.x + 176, GB.y + 159, INK_DARK); this.put(GB.x + 180, GB.y + 159, INK_DARK);
    for (let i = -2; i <= 2; i++) this.put(GB.x + 178 + i, GB.y + 162 + (Math.abs(i) === 2 ? -1 : 0), INK_DARK);
  }

  private paintSynth(): void {
    // wooden cheeks either side of a cream panel
    const s = SYN;
    this.body(s, SYN_BODY, dk(SYN_BODY, 0.62));
    for (const x of [s.x, s.x + s.w - 6]) {
      for (let y = s.y + 1; y < s.y + s.h; y++) for (let k = 0; k < 6; k++) {
        const g = fbm((x + k) * 0.3, y * 0.05, 3, 2);
        this.put(x + k, y, y >= s.y + s.h - s.front ? dk(SYN_CHEEK, 0.6) : dk(SYN_CHEEK, g > 0.5 ? 1.1 : 0.92));
      }
    }
    const sc = SYNL.screen;
    this.rect(sc.x - 2, sc.y - 2, sc.w + 4, sc.h + 4, [60, 56, 50]);
    this.rect(sc.x, sc.y, sc.w, sc.h, LCD);
    // the panel's printed sections
    this.rect(s.x + 8, s.y + 30, s.w - 16, 1, dk(SYN_BODY, 0.8));
    // buttons
    for (const c of this.ctls) {
      if (c.dev !== 'syn' || c.kind !== 'button') continue;
      this.rect(c.x, c.y, c.w, c.h, [80, 76, 70]);
      this.rect(c.x, c.y, c.w, 1, [120, 116, 108]);
    }
    this.label(s.x + 147, s.y + 3, 'MONO', dk(SYN_BODY, 0.5), true);
    this.label(s.x + 170, s.y + 3, 'LOCK', dk(SYN_BODY, 0.5), true);
    this.label(s.x + 194, s.y + 3, 'ARP', dk(SYN_BODY, 0.5), true);
    this.label(s.x + 218, s.y + 3, 'HOLD', dk(SYN_BODY, 0.5), true);
    // its jacks' names, under them (the jacks at the left of the top row)
    SYN_JACKS.forEach(([id, name], i) => this.label(s.x + SYN_JACK_X[i], s.y + SYN_JACK_Y + 6, name, id === 'syn.seq' ? [196, 104, 40] : dk(SYN_BODY, 0.5), true));
    // (the octave buttons and the name sit at the right end)
    const r = s.x + s.w;
    this.label(r - 45, s.y + 3, 'OCT', dk(SYN_BODY, 0.5), true);
    this.label(r - 54, s.y + 14, '-', INK);
    this.label(r - 40, s.y + 14, '+', INK);
    this.label(r - 22, s.y + 13, 'HB', [200, 90, 60]);
    this.label(r - 26, s.y + 20, 'SYN', dk(SYN_BODY, 0.5));
    // the keys' bed
    const k = SYNL.keys;
    const whites = Array.from({ length: k.count }, (_, n) => n).filter(n => !isBlack(n)).length;
    this.rect(k.x - 3, k.y - 3, whites * k.white + 6, k.h + 5, [36, 30, 26]);
    let wi = 0;
    for (let n = 0; n < k.count; n++) {
      if (isBlack(n)) continue;
      const x = k.x + wi * k.white;
      this.rect(x, k.y, k.white - 1, k.h, [244, 240, 230]);
      this.rect(x, k.y + k.h - 3, k.white - 1, 3, [206, 200, 188]);
      wi++;
    }
    for (const c of this.ctls) if (c.kind === 'key' && c.w < 10) { this.rect(c.x, c.y, c.w, c.h, [26, 24, 24]); this.rect(c.x + 1, c.y + c.h - 4, c.w - 2, 3, [60, 56, 54]); }
  }

  private paintKnob(c: Ctl): void {
    const cx = c.cx!, cy = c.cy!;
    const onPedal = c.dev.startsWith('pd.');
    const body: RGB = onPedal ? [26, 26, 28] : c.dev === 'syn' ? [40, 38, 38] : KNOB_BLACK;
    this.castDisc(cx + 1.5, cy + 2, 4.6, 0.5);
    this.disc(cx, cy, 4.6, (dx, dy, d) => d > 0.84 ? dk(body, 0.6) : dx + dy < -3 ? lt(body, 0.22) : body);
    const labCol: RGB = c.dev === 'syn' ? [80, 72, 62] : INK;
    if (!onPedal) this.label(cx, cy + 6, c.label, labCol, true);
    if (c.steps) for (let i = 0; i < c.steps; i++) {
      const a = (-135 + (270 * i) / (c.steps - 1)) * (Math.PI / 180);
      this.put(cx + Math.sin(a) * 6.4, cy - Math.cos(a) * 6.4, c.dev === 'syn' ? [80, 72, 62] : dk(INK, 0.75));
    }
  }
  private paintJack(c: Ctl): void {
    // (the SEQ jacks, which carry notes rather than sound, have amber rings)
    const seq = c.id === 'gb.seq' || c.id === 'syn.seq';
    this.disc(c.cx!, c.cy!, 3.6, (dx, dy, d) => d > 0.6 ? (seq ? (dx + dy < 0 ? lt(SEQ_COL, 0.2) : dk(SEQ_COL, 0.6)) : dx + dy < 0 ? [210, 210, 216] : [130, 130, 138]) : [8, 8, 10]);
  }

  /** The light: the room's, the studio light's broad pool, the lava lamp's glow, the shadows; stepped, then the still picture lit by it. */
  private lightUp(lampOn: boolean): void {
    const li = this.light, L = this.L;
    // the studio light: a long bar on the wall at the top, throwing a cone of light down the desk
    // (as wide as the bar where it starts, opening out towards the front), the top corners left in shade
    const barK = lampOn ? 0.4 + li.lamp * 0.8 : 0;
    const warm: RGB = [1.0, 0.86, 0.66];
    const lavaX = LAVA.x + LAVA.w / 2, lavaY = LAVA.y + LAVA.h / 2, lavaK = 0.15 + li.glow * 0.5;
    const cx = LIGHT.x + LIGHT.w / 2, half = LIGHT.w / 2 - 6, by = LIGHT.y + 6;
    const roomLum = (li.amb[0] + li.amb[1] + li.amb[2] + (li.sun[0] + li.sun[1] + li.sun[2]) * 0.35) / 3;
    for (let y = 0; y < WH; y++) for (let x = 0; x < WW; x++) {
      const i = y * WW + x;
      const sh = this.shadow[i];
      // the room's own light, and a little daylight from the room round it
      let r = li.amb[0] + li.sun[0] * 0.35, g = li.amb[1] + li.sun[1] * 0.35, b = li.amb[2] + li.sun[2] * 0.35;
      if (barK > 0) {
        const dy = Math.max(0, y - by);
        const hw = half + dy * 0.22, soft = 30 + dy * 0.3;           // the cone's half-width here, and how soft its edge
        const out = Math.max(0, Math.abs(x - cx) - hw + soft * 0.5) / soft;
        const e = out >= 1 ? 0 : 1 - out * out * (3 - 2 * out);       // (smooth from lit to shade across the edge)
        const along = 1 - Math.min(1, dy / 900);                      // a little dimmer further from the bar
        // outside the cone the room is darker too (the more the light outshines the room, the deeper the shade)
        const dim = (0.62 * barK) / (barK + roomLum) * (1 - e);
        r *= 1 - dim; g *= 1 - dim; b *= 1 - dim;
        const f = barK * (0.03 + 0.97 * e) * along;
        r += warm[0] * f; g += warm[1] * f; b += warm[2] * f;
      }
      // the lava lamp's warm red pool round it
      const dl = Math.hypot(x - lavaX, (y - lavaY) * 1.1);
      if (dl < 70) { const f = lavaK * (1 - dl / 70) ** 2; r += 1.0 * f; g += 0.42 * f; b += 0.3 * f; }
      const s = 1 - 0.55 * sh;
      r *= s; g *= s; b *= s;
      // stepped (eight levels of brightness), with a dither between the steps
      const lum = (r + g + b) / 3;
      const q = Math.floor(lum * 9 + BAYER[((y & 3) << 2) | (x & 3)]) / 9;
      const k = lum > 0 ? Math.max(0.12, q) / lum : 1;
      L[i * 3] = r * k; L[i * 3 + 1] = g * k; L[i * 3 + 2] = b * k;
      const c = this.base[i];
      this.lit[i] = pk((c & 255) * L[i * 3], ((c >> 8) & 255) * L[i * 3 + 1], ((c >> 16) & 255) * L[i * 3 + 2]);
    }
  }

  // ---------- each frame ----------
  /** Something happened in the music (the clutter answers). */
  react(kind: 'kick' | 'bass' | 'sip', v = 1): void {
    if (kind === 'kick') { this.ripple.push(0); if (this.ripple.length > 4) this.ripple.shift(); }
    else if (kind === 'bass') this.plantV -= 1.4 * v;
    else if (kind === 'sip') { this.sip = 1; for (let i = 0; i < 6; i++) this.steam.push({ x: MUG.x + 10 + Math.random() * 12, y: MUG.y + 10 + Math.random() * 8, age: -i * 0.15 }); }
  }

  /** Light a pixel by the room's light at that spot. */
  private lp(x: number, y: number, c: RGB): void {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= WW || y >= WH) return;
    const i = y * WW + x, L = this.L;
    this.px[i] = pk(c[0] * L[i * 3], c[1] * L[i * 3 + 1], c[2] * L[i * 3 + 2]);
  }
  /** A pixel that makes its own light (LEDs, screens). */
  private ep(x: number, y: number, c: RGB): void {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= WW || y >= WH) return;
    this.px[y * WW + x] = P(c);
  }
  /** Light spilling from something bright onto what's round it (mostly at night). */
  private glow(cx: number, cy: number, r: number, c: RGB, k: number): void {
    k *= this.light.glow;
    if (k < 0.02) return;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= WW || y >= WH) continue;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      if (d >= 1) continue;
      const f = k * (1 - d) * (1 - d);
      if (f < BAYER[((y & 3) << 2) | (x & 3)] * 0.5) continue;
      const i = y * WW + x, v = this.px[i];
      const a = Math.min(0.6, f);
      this.px[i] = pk((v & 255) + c[0] * a, ((v >> 8) & 255) + c[1] * a, ((v >> 16) & 255) + c[2] * a);
    }
  }
  private lrect(x: number, y: number, w: number, h: number, c: RGB): void { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.lp(i, j, c); }
  private erect(x: number, y: number, w: number, h: number, c: RGB): void { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.ep(i, j, c); }
  private ldisc(cx: number, cy: number, r: number, c: RGB | ((dx: number, dy: number, d: number) => RGB | null)): void {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy);
      if (d > r) continue;
      const col = typeof c === 'function' ? c(dx, dy, d / r) : c;
      if (col) this.lp(x, y, col);
    }
  }
  private etext(x: number, y: number, s: string, c: RGB, centre = false): void {
    if (centre) x = Math.round(x - textW(s) / 2);
    text((a, b) => this.ep(a, b, c), x, y, s);
  }
  private ltext(x: number, y: number, s: string, c: RGB, centre = false): void {
    if (centre) x = Math.round(x - textW(s) / 2);
    text((a, b) => this.lp(a, b, c), x, y, s);
  }

  draw(v: View): void {
    const dt = v.dt;
    this.px.set(this.lit);
    this.lightBar(v);
    // ---- the speakers' cones push out on the beat ----
    for (const d of [SPK_L, SPK_R]) {
      const cx = d.x + d.w / 2, cy = d.y + d.h - 27, pump = v.calm ? v.pump * 0.3 : v.pump;
      const r = 19 + pump * 2;
      this.ldisc(cx, cy, r, (dx, dy, q) => q > 0.9 ? [30, 30, 32] : q < 0.28 ? (dx + dy < 0 ? [120, 120, 128] : [80, 80, 88]) : (Math.round(q * 6 + pump * 2) % 2 ? [58, 58, 64] : [66, 66, 72]));
      this.ldisc(cx, d.y + d.h - d.front + 9, 4.5, (dx, dy) => dx + dy < -1 ? [200, 200, 206] : [130, 130, 136]);
    }
    // ---- the groovebox ----
    this.groovebox(v);
    this.synth(v);
    this.pedals(v);
    this.mixer(v);
    // ---- knobs: their pointers ----
    for (const c of this.ctls) if (c.kind === 'knob') {
      const val = v.knob[c.id] ?? 0;
      const a = (-135 + 270 * val) * (Math.PI / 180), s = Math.sin(a), co = -Math.cos(a);
      for (let r = 1; r <= 3.6; r += 0.5) this.lp(c.cx! + s * r + 0.5, c.cy! + co * r + 0.5, c.dev.startsWith('pd.') ? [250, 250, 250] : [236, 232, 220]);
    }
    this.clutter(v);
    // ---- the cables, over everything on the desk ----
    // (the SEQ cable is always amber, like its jacks)
    for (const r of v.ropes) this.cable(r.rope, r.from === 'gb.seq' ? SEQ_COL : CABLE_COL[r.col % CABLE_COL.length], r.level, v.t);
    if (v.dragging) this.cable(v.dragging.rope, CABLE_COL[v.dragging.col % CABLE_COL.length], 0, v.t);
    // the clips holding cables to the desk (over all of them), the one under the pointer ringed
    for (const r of v.ropes) for (const q of r.rope.pins) this.clip(q.x, q.y);
    if (v.dragging) for (const q of v.dragging.rope.pins) this.clip(q.x, q.y);
    if (v.hoverPin) {
      const { x, y } = v.hoverPin;
      for (let i = -5; i <= 5; i++) for (const [a, b] of [[i, -4], [i, 4]]) if ((i + 5) % 2 === 0) this.ep(x + a, y + b, [255, 230, 120]);
      for (let j = -3; j <= 3; j++) for (const a of [-6, 6]) if ((j + 3) % 2 === 0) this.ep(x + a, y + j, [255, 230, 120]);
    }
    // a jack picked up from the keyboard: a ring round it
    if (v.selected) {
      const c = this.ctls.find(x => x.id === v.selected);
      if (c) for (let a = 0; a < 24; a++) { const t = (a / 24) * Math.PI * 2 + v.t * 3; this.ep(c.cx! + Math.cos(t) * 6, c.cy! + Math.sin(t) * 6, a % 3 ? [255, 230, 120] : [255, 255, 255]); }
    }
    this.drawer(v);
    this.zoomButtons(v);
    this.pedalDrag(v);
    // sparks (a cable that would loop back on itself)
    for (const s of v.sparks) for (let i = 0; i < 10; i++) {
      const a = i * 2.4 + s.x, r = s.age * 40 * (0.5 + hash(i, 1, s.y | 0));
      if (s.age < 0.5) this.ep(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r, i % 2 ? [255, 240, 140] : [255, 160, 60]);
    }
    // ---- the clutter's moving parts, after the light ----
    this.plantV += (-this.plant * 90 - this.plantV * 7) * dt;
    this.plant += this.plantV * dt;
    void dt;
  }

  /** The studio light's strip: bright and warm when it's on. */
  private lightBar(v: View): void {
    const lb = LIGHT;
    const on = v.lampOn;
    for (let x = lb.x + 8; x < lb.x + lb.w - 8; x++) for (let y = lb.y + 3; y < lb.y + 8; y++) {
      if (on) this.ep(x, y, y === lb.y + 5 ? [255, 252, 236] : [255, 232, 186]);
      else this.lp(x, y, y === lb.y + 3 ? [150, 150, 150] : [110, 110, 116]);
    }
    // (its glow on the wall and the desk is in the baked light)
  }

  /** Each device's zoom button: a magnifier with + (in), or − on the one zoomed to (back out). */
  private zoomButtons(v: View): void {
    for (const z of ZOOMS) {
      const out = v.view === z.view;
      const ink: RGB = out ? [255, 190, 100] : [236, 232, 220];
      // a round button with a rim, lit from the top left
      this.ldisc(z.x, z.y, 6.5, (dx, dy, d) => d > 0.84 ? [18, 18, 22] : d > 0.7 ? (dx + dy < 0 ? [96, 98, 108] : [40, 42, 48]) : [52, 54, 62]);
      // the lens (a ring), its handle, and + or − inside it
      const lx = z.x - 1, ly = z.y - 1;
      for (let a = 0; a < 24; a++) { const t = (a / 24) * Math.PI * 2; this.ep(lx - 0.5 + Math.cos(t) * 3, ly - 0.5 + Math.sin(t) * 3, ink); }
      for (let k = 0; k < 3; k++) { this.ep(lx + 2 + k, ly + 2 + k, ink); this.ep(lx + 3 + k, ly + 2 + k, ink); }
      for (let k = -1; k <= 1; k++) this.ep(lx - 0.5 + k, ly - 0.5, ink);
      if (!out) for (let k = -1; k <= 1; k++) this.ep(lx - 0.5, ly - 0.5 + k, ink);
    }
  }

  private groovebox(v: View): void {
    const p = v.p;
    // the pads, the same in DRUMS and SYNTH: dark with nothing on them in this pattern, a dim glow with notes on
    // them, lit full the moment they play (fading back to the glow); the one chosen has a ring round it
    for (let i = 0; i < 16; i++) {
      const c = this.ctls.find(x => x.id === `gb.pad${i}`)!;
      const f = v.synMode ? v.pageFlash[i] : v.padFlash[i];
      const used = v.synMode ? v.pagesUsed[i] : v.padsUsed[i];
      const chosen = v.synMode ? v.page === i : v.track === i;
      const col = v.synMode ? SEQ_COL : TRACK_COL[i];
      const k = Math.max(f, used ? DIM : 0);
      if (k > 0.02) {
        for (let y = c.y + 1; y < c.y + c.h - 1; y++) for (let x = c.x; x < c.x + c.w; x++) {
          const th = BAYER[((y & 3) << 2) | (x & 3)];
          if (th < k * 1.4) this.ep(x, y, k > 0.6 ? lt(col, (k - 0.6) * 0.8) : dk(col, 0.6 + k * 0.5));
        }
        if (f > 0.3) this.glow(c.x + c.w / 2, c.y + c.h / 2, 16, col, f * 0.6);
      }
      if (chosen) {
        // (the one in use: a ring in its own colour)
        const ring = lt(col, 0.2);
        for (let x = c.x - 1; x <= c.x + c.w; x++) { this.ep(x, c.y - 1, ring); this.ep(x, c.y + c.h, ring); }
        for (let y = c.y; y < c.y + c.h; y++) { this.ep(c.x - 1, y, ring); this.ep(c.x + c.w, y, ring); }
        this.glow(c.x + c.w / 2, c.y + c.h / 2, 14, col, 0.35);
      }
      // its name (the drum's, or the page's number)
      const name = v.synMode ? String(i + 1) : TRACK_SHORT[TRACKS[i]];
      if (k > 0.5) this.etext(c.x + c.w / 2, c.y + 7, name, [60, 50, 44], true);
      else this.ltext(c.x + c.w / 2, c.y + 7, name, [104, 100, 96], true);
    }
    // the steps: their LEDs (the chosen track's hits; the playhead brightest)
    const pat = p.pats[p.cur];
    for (let s = 0; s < 16; s++) {
      const c = this.ctls.find(x => x.id === `gb.step${s}`)!;
      const vel = pat.vel[v.track][s];
      const head = v.playhead === s;
      let col: RGB = [70, 34, 30];
      if (vel) {
        const show = v.mode === 0 ? 1 : v.mode === 1 ? vel / 3 : v.mode === 2 ? 1 - pat.prob[v.track][s] * 0.25 : pat.rat[v.track][s] / 4;
        col = dk(LED_RED, 0.45 + 0.55 * show);
      }
      if (head) col = vel ? [255, 236, 200] : [200, 120, 90];
      this.erect(c.x + 2, c.y - 4, c.w - 4, 2, col);
      if (vel || head) this.glow(c.x + c.w / 2, c.y - 3, 6, col, 0.5);
      // beats of four marked under the steps
      if (s % 4 === 0) this.lp(c.x, c.y + c.h + 1, [150, 150, 160]);
      // (ratchets and chance written on the step itself in those modes)
      if (vel && v.mode === 3 && pat.rat[v.track][s] > 1) this.ltext(c.x + 3, c.y + 3, String(pat.rat[v.track][s]), INK_DARK);
    }
    // the buttons' lights
    for (const c of this.ctls) if (c.dev === 'gb' && c.kind === 'button') {
      const k = v.lit[c.id] ?? 0;
      if (k > 0.05) {
        const col: RGB = c.id === 'gb.rec' ? LED_RED : c.id === 'gb.play' ? LED_GREEN : AMBER;
        if (c.id.startsWith('gb.kit')) { this.glow(c.x + c.w / 2, c.y + c.h / 2, 8, AMBER, k * 0.5); continue; }
        // a lit button: its face glows, its name dark on it
        this.erect(c.x + 1, c.y + 1, c.w - 2, c.h - 2, dk(col, 0.45 + 0.55 * k));
        const name = GB_FACE[c.id];
        if (name) this.etext(c.x + Math.ceil(c.w / 2), c.y + Math.floor((c.h - 5) / 2), name, k > 0.5 ? [40, 30, 24] : INK, true);
        this.glow(c.x + c.w / 2, c.y + c.h / 2, 10, col, k * 0.4);
      }
    }
    // the screen
    const s = GBL.screen;
    v.gbScreen.forEach((line, i) => this.etext(s.x + 3, s.y + 3 + i * 7, line, AMBER));
    // its meter: the master level
    const m = Math.round(v.out * 30);
    for (let i = 0; i < 30; i++) this.ep(s.x + 46 + i, s.y + s.h - 5, i < m ? (i > 24 ? LED_RED : AMBER) : [50, 60, 52]);
    this.glow(s.x + s.w / 2, s.y + s.h / 2, 30, AMBER, 0.25);
  }

  private synth(v: View): void {
    const sc = SYNL.screen;
    v.synScreen.forEach((line, i) => this.etext(sc.x + 3, sc.y + 2 + i * 7, line, [140, 240, 180]));
    this.glow(sc.x + sc.w / 2, sc.y + sc.h / 2, 24, [140, 240, 180], 0.25);
    for (const c of this.ctls) if (c.dev === 'syn' && c.kind === 'button') {
      const k = v.lit[c.id] ?? 0;
      if (k > 0.05) this.erect(c.x + 2, c.y + 2, c.w - 4, 2, dk(AMBER, 0.4 + 0.6 * k));
    }
    // the keys: pressed (darker, pushed in) or held by HOLD (a warm face and a lit dot). White keys first, then
    // every black key over them whole, so a white key never covers the black keys beside it.
    const keys = this.keyCtls();
    let whites = false;
    for (const set of [v.keysHeld, v.keysDown]) for (const n of set) {
      const c = keys[n];
      if (!c || isBlack(n)) continue;
      whites = true;
      if (set === v.keysDown) {
        this.lrect(c.x, c.y, c.w - 1, c.h, [206, 196, 176]);
        this.lrect(c.x, c.y + c.h - 2, c.w - 1, 2, [178, 170, 154]);
      } else {
        this.lrect(c.x, c.y, c.w - 1, c.h, [248, 230, 190]);
        this.lrect(c.x, c.y + c.h - 3, c.w - 1, 3, [218, 196, 150]);
        this.erect(c.x + 3, c.y + c.h - 9, 3, 2, AMBER);
      }
    }
    for (const c of keys) {
      if (!c || c.w >= 10) continue;
      const n = c.n!, down = v.keysDown.has(n), held = !down && v.keysHeld.has(n);
      if (!whites && !down && !held) continue;
      if (down) {
        this.lrect(c.x, c.y, c.w, c.h, [44, 40, 40]);
        this.lrect(c.x + 1, c.y + c.h - 2, c.w - 2, 1, [72, 68, 66]);
      } else {
        this.lrect(c.x, c.y, c.w, c.h, [26, 24, 24]);
        this.lrect(c.x + 1, c.y + c.h - 4, c.w - 2, 3, [60, 56, 54]);
        if (held) this.erect(c.x + 2, c.y + c.h - 10, 2, 3, AMBER);
      }
    }
  }

  /** The keys' controls, by key (0 = the lowest C), with `n` set. */
  private keyCtls(): (Ctl & { n?: number })[] {
    if (this.keyCache && this.keyCache.src === this.ctls) return this.keyCache.keys;
    const keys: (Ctl & { n?: number })[] = [];
    for (const c of this.ctls) if (c.kind === 'key') { const n = Number(c.id.slice(7)); keys[n] = { ...c, n }; }
    this.keyCache = { src: this.ctls, keys };
    return keys;
  }
  private keyCache: { src: Ctl[]; keys: (Ctl & { n?: number })[] } | null = null;

  private pedals(v: View): void {
    v.p.board.forEach((kind, i) => {
      const b = pedalBox(i);
      const on = kind === 'loop' ? v.loop.state !== 'empty' : !!v.pedalOn[kind];
      let col: RGB = on ? LED_RED : [70, 30, 28];
      if (kind === 'loop') col = v.loop.state === 'rec' || v.loop.state === 'armed' ? LED_RED : v.loop.state === 'dub' ? [255, 160, 60] : v.loop.state === 'play' ? LED_GREEN : [60, 40, 36];
      // (armed, waiting for sound: a slow pulse; recording or overdubbing: a quick blink)
      const blink = kind === 'loop' && ((v.loop.state === 'rec' || v.loop.state === 'dub') && Math.sin(v.t * 12) < 0 || v.loop.state === 'armed' && Math.sin(v.t * 4.5) < 0);
      this.ldisc(b.x + 23, b.y + 41, 2.4, [30, 26, 26]);
      this.ldisc(b.x + 23, b.y + 41, 1.6, blink ? dk(col, 0.5) : col);
      if (on) { for (const [x, y] of [[0, 0], [-1, 0], [0, -1]]) this.ep(b.x + 23 + x, b.y + 41 + y, col); this.glow(b.x + 23, b.y + 41, 9, col, 0.7); }
      // the footswitch, pressed in a moment after a stomp
      const press = v.lit[`pd.${kind}.sw`] ?? 0;
      this.ldisc(b.x + 23, b.y + 56, 6.4 - press, (dx, dy, d) => d > 0.85 ? [110, 112, 118] : dx + dy < -2 ? [230, 232, 238] : [180, 182, 190]);
      // the looper: how far round its loop it is
      if (kind === 'loop' && v.loop.len > 0) {
        const n = Math.round(v.loop.pos * 30);
        for (let k = 0; k < 30; k++) this.ep(b.x + 8 + k, b.y + 36, k <= n ? LED_GREEN : [40, 60, 40]);
      }
    });
  }

  private mixer(v: View): void {
    for (let i = 0; i < 4; i++) {
      const x = MX.x + 6 + i * 29;
      const val = v.knob[`mx.f${i}`] ?? 0;
      const fy = MX.y + 82 - val * 44;
      this.lrect(x + 5, Math.round(fy), 12, 5, [210, 210, 214]);
      this.lrect(x + 5, Math.round(fy) + 2, 12, 1, [40, 40, 44]);
      // its meter
      const lv = v.meters[i] ?? 0;
      for (let k = 0; k < 10; k++) {
        const on = lv * 10 > k;
        const col: RGB = k > 7 ? LED_RED : k > 5 ? [250, 210, 70] : LED_GREEN;
        this.ep(x + 19, MX.y + 84 - k * 5, on ? col : dk(col, 0.22));
        this.ep(x + 19, MX.y + 83 - k * 5, on ? col : dk(col, 0.22));
      }
      if (i < 3) {
        const c = this.ctls.find(q => q.id === `mx.m${i}`)!;
        const muted = v.p.mixer.mute[i];
        this.lrect(c.x, c.y, c.w, c.h, muted ? [200, 70, 60] : [110, 112, 120]);
        this.ltext(c.x + 2, c.y + 2, 'MUTE', muted ? [255, 230, 220] : [40, 40, 44]);
      }
    }
    // the master's needle
    const nx = MX.x + 105, ny = MX.y + 23, a = (-50 + 100 * Math.min(1, v.meters[3] ?? 0)) * (Math.PI / 180);
    for (let r = 0; r < 9; r++) this.lp(nx + Math.sin(a) * r, ny - Math.cos(a) * r, [30, 30, 30]);
  }

  private clutter(v: View): void {
    const dt = v.dt, t = v.t;
    // the mug: rings on the kick, the coffee rocking after a sip
    const mx = MUG.x + 16, my = MUG.y + 19;
    this.ripple = this.ripple.map(a => a + dt).filter(a => a < 0.9);
    this.sip = Math.max(0, this.sip - dt * 0.8);
    for (const a of this.ripple) {
      const r = 1 + a * 13;
      for (let k = 0; k < 28; k++) {
        const ang = (k / 28) * Math.PI * 2;
        const x = mx + Math.cos(ang) * r, y = my + Math.sin(ang) * r;
        if (Math.hypot(x - mx, y - my) < 12.5 && (1 - a) > BAYER[(k * 5) & 15]) this.lp(x, y, [120, 84, 60]);
      }
    }
    if (this.sip > 0) this.ldisc(mx + Math.sin(t * 9) * this.sip * 3, my, 4.5, [96, 64, 44]);
    // steam
    if (!v.calm && Math.random() < dt * 1.2) this.steam.push({ x: mx - 5 + Math.random() * 10, y: my - 3, age: 0 });
    this.steam = this.steam.filter(s => s.age < 1.6);
    for (const s of this.steam) {
      s.age += dt;
      if (s.age < 0) continue;
      const x = s.x + Math.sin(s.age * 4 + s.y) * 2, y = s.y - s.age * 14;
      if (s.age / 1.6 < BAYER[((Math.floor(y) & 3) << 2) | (Math.floor(x) & 3)] + 0.2) { this.lp(x, y, [236, 236, 240]); this.lp(x + 1, y, [220, 220, 226]); }
    }
    // the plant: leaves out from its pot all round (the ones towards you hanging over its rim), bouncing with the bass
    const sway = this.plant + (v.calm ? 0 : Math.sin(t * 1.3) * 0.04);
    const ox = PLANT.x + 30, oy = PLANT.y + 33;
    for (const lf of LEAVES) {
      for (let k = 2; k < lf.len; k += 0.5) {
        const u = k / lf.len;
        const a = lf.a + sway * u * lf.sgn * 1.5;
        const x = ox + Math.cos(a) * k, y = oy + Math.sin(a) * k * 0.8 - Math.sin(Math.PI * u) * lf.lift + lf.droop * u * u * (1 + sway * lf.sgn * 0.8);
        const w = Math.sin(Math.PI * Math.min(1, u * 1.12)) * lf.w;
        const nx = -Math.sin(a), ny = Math.cos(a) * 0.8;
        for (let q = -w; q <= w; q += 0.5) {
          const edge = q > w - 1 || q < -w + 0.5;
          const col: RGB = edge ? lf.dark : Math.abs(q) < 0.5 && u < 0.85 ? lf.rib : u > 0.82 ? lf.tip : q < 0 ? lf.lit : lf.mid;
          this.lp(x + nx * q, y + ny * q, col);
        }
      }
    }
    // the lava lamp: the wax rises faster the louder it is
    this.loud += (v.out - this.loud) * Math.min(1, dt * 2);
    this.lava += dt * (0.15 + this.loud * 1.4) * (v.calm ? 0.3 : 1);
    const l = LAVA;
    const gx = l.x + 3, gy = l.y + 6, gw = l.w - 6, gh = l.h - 18;
    for (let y = gy; y < gy + gh; y++) for (let x = gx; x < gx + gw; x++) {
      let f = 0;
      for (let b = 0; b < 3; b++) {
        const by = gy + gh * (1 - ((this.lava * (0.2 + b * 0.07) + b * 0.37) % 1)), bx = gx + gw / 2 + Math.sin(this.lava + b * 2) * 2;
        f += 9 / ((x - bx) ** 2 + ((y - by) * 0.7) ** 2 + 1);
      }
      this.ep(x, y, f > 1 ? [255, 120, 60] : f > 0.6 ? [230, 80, 70] : [110, 40, 70]);
    }
    const pulse = 0.85 + 0.15 * Math.sin(this.lava * 3);
    this.glow(l.x + l.w / 2, l.y + l.h / 2, 38, [255, 110, 70], 1.1 * pulse);
    this.glow(l.x + l.w / 2, l.y + l.h / 2, 16, [255, 170, 110], 0.8 * pulse);
    // the cassette deck: its reels turn while it plays; the tape's progress while recording
    if (v.playing || v.tape >= 0 || v.tapeState !== 'stopped') this.reels += dt * (v.tape >= 0 || v.tapeState !== 'stopped' ? 6 : 3);
    const c = CASSETTE;
    for (const [i, rx] of [[0, c.x + 22], [1, c.x + 44]] as [number, number][]) {
      const ry = c.y + 20;
      this.ldisc(rx, ry, 4.5, [236, 230, 216]);
      for (let k = 0; k < 3; k++) {
        const a = this.reels * (i ? 1.1 : 1) + (k * Math.PI * 2) / 3;
        for (let r = 1; r < 4; r++) this.lp(rx + Math.cos(a) * r, ry + Math.sin(a) * r, [60, 56, 50]);
      }
    }
    const pos = v.tape >= 0 ? v.tape : v.tapePos;
    if (pos >= 0) {
      this.erect(c.x + 10, c.y + 30, 46, 3, [60, 40, 36]);
      this.erect(c.x + 10, c.y + 30, Math.round(46 * pos), 3, v.tapeState === 'play' ? LED_GREEN : LED_RED);
    }
    // the buttons' icons, backlit (START green while it plays, red while it records)
    for (const b of this.ctls) if (b.dev === 'tape') {
      const k = v.lit[b.id] ?? 0;
      const on = b.id === 'tp.start' && v.tapeState !== 'stopped';
      const col: RGB = on ? (v.tapeState === 'rec' ? LED_RED : LED_GREEN) : k > 0.05 ? lt(AMBER, 0.3) : [178, 172, 160];
      const mx = b.x + 5, my = b.y + 4;
      if (b.id === 'tp.start') { for (let q = 0; q < 4; q++) for (let j = -(3 - q); j <= 3 - q; j++) this.ep(mx - 1 + q, my + j, col); }
      else if (b.id === 'tp.stop') this.erect(mx - 2, my - 2, 5, 5, col);
      else {
        const dir = b.id === 'tp.next' ? 1 : -1;
        for (const off of [-3, 1]) for (let q = 0; q < 3; q++) for (let j = -(2 - q); j <= 2 - q; j++) this.ep(mx + off + (dir > 0 ? q : 2 - q), my + j, col);
      }
      if (on) this.glow(mx, my, 8, col, 0.35);
    }
    // the track it's on (in the corner), red while it records; and a light for each track with a take on it
    const rec = v.tapeState === 'rec', blink = Math.sin(t * 8) > 0;
    this.etext(c.x + 74, c.y + 33, `T${v.tapeTrack + 1}`, rec ? (blink ? LED_RED : [120, 40, 36]) : AMBER, true);
    this.glow(c.x + 74, c.y + 35, 10, rec ? LED_RED : AMBER, 0.25);
    for (let i = 0; i < 4; i++) {
      const on = v.tapeHas[i], cur = i === v.tapeTrack;
      this.erect(c.x + 10 + i * 12, c.y + 38, 8, 2, rec && cur ? (blink ? LED_RED : [90, 30, 28]) : on ? (cur ? LED_GREEN : dk(LED_GREEN, 0.5)) : cur ? [90, 84, 70] : [50, 46, 42]);
    }
    // the sticky note's words
    const ty = STICKY.y + 5 + Math.round((STICKY.h - 5 - v.tip.length * 9) / 2);
    v.tip.forEach((line, i) => this.ltext(STICKY.x + STICKY.w / 2, ty + i * 9, line, [70, 60, 40], true));
    // the phone: its screen
    const ph = PHONE;
    const scr: RGB = v.phoneFlash > 0 ? lt([40, 60, 110], v.phoneFlash * 0.3) : [24, 34, 60];
    this.erect(ph.x + 3, ph.y + 5, ph.w - 6, ph.h - 12, scr);
    v.phoneText.forEach((line, i) => this.etext(ph.x + ph.w / 2, ph.y + 9 + i * 8, line, [220, 230, 255], true));
    if (v.metronome) {
      const swing = Math.sin(t * Math.PI * (v.p.bpm / 60)) * 4;
      for (let k = 0; k < 9; k++) this.ep(ph.x + ph.w / 2 + swing * (k / 9), ph.y + ph.h - 16 + k * 0.5 - 4, [255, 210, 120]);
    }
    this.glow(ph.x + ph.w / 2, ph.y + ph.h / 2, 22, [140, 170, 255], 0.35);
  }

  private drawer(v: View): void {
    // the strip's buttons: their names lit (dim when there's nothing to undo or redo; RESET red while it waits)
    const blink = Math.sin(v.t * 8) > 0;
    for (const [id, name] of STRIP_BTNS) {
      const c = this.ctls.find(x => x.id === id);
      if (!c) continue;
      const k = v.lit[id] ?? 0;
      const off = (id === 'wl.undo' && !v.canUndo) || (id === 'wl.redo' && !v.canRedo);
      let col: RGB = off ? [86, 84, 80] : [190, 184, 170];
      if (id === 'wl.midi' && v.midiOn) col = LED_GREEN;
      if (id === 'wl.reset') col = v.resetArmed ? (blink ? LED_RED : [120, 40, 36]) : [230, 170, 160];
      if (k > 0.05) col = lt(AMBER, 0.3);
      this.etext(c.x + Math.ceil(c.w / 2), c.y + 2, name, col, true);
      if (k > 0.05 || (id === 'wl.reset' && v.resetArmed)) this.glow(c.x + c.w / 2, c.y + c.h / 2, 9, id === 'wl.reset' ? LED_RED : AMBER, 0.3 * Math.max(k, 0.6));
    }
    // the drawer's name, lit (amber while it's out)
    this.etext(CABINET.x + 61, CABINET.y + 4, 'PEDALS', v.drawer > 0.5 ? lt(AMBER, 0.3) : [190, 184, 170], true);
    if (v.drawer < 0.01) return;
    // the tray slides down out of the cabinet, over the speaker: the pedals not on the board
    const T = TRAY, h = Math.round(T.h * v.drawer), y0 = T.y, shift = h - T.h;
    for (let y = y0; y < y0 + h; y++) for (let x = T.x; x < T.x + T.w; x++) {
      const edge = x < T.x + 2 || x >= T.x + T.w - 2 || y >= y0 + h - 3;
      this.lp(x, y, edge ? lt(WOOD, 0.05) : dk(WOOD, 0.42));
    }
    for (let x = T.x; x < T.x + T.w; x++) this.lp(x, y0 + h, [20, 14, 10]);   // its shadow
    v.drawerPedals.forEach((kind, i) => {
      if (v.pedalDrag?.kind === kind) return;
      const b = trayPedal(i);
      this.miniPedal(kind, b.x, b.y + shift, y0);
    });
    this.drawerLight(v.drawer, y0, h);
  }
  /** A little strip light at the top of the drawer: as it opens, a warm light falls off from it over the pedals. */
  private drawerLight(open: number, y0: number, h: number): void {
    const T = TRAY, e = Math.max(0, Math.min(1, (open - 0.15) / 0.85)), k = e * e * (3 - 2 * e);
    const cx = T.x + T.w / 2, ly = y0 + 1, half = 26;
    if (k > 0.01) {
      for (let y = y0; y < y0 + h - 1; y++) for (let x = T.x + 2; x < T.x + T.w - 2; x++) {
        const dx = Math.max(0, Math.abs(x + 0.5 - cx) - half * 0.6) / (T.w * 0.8), dy = (y - ly) / (T.h * 1.3);
        const d = Math.hypot(dx, dy);
        if (d >= 1) continue;
        // (stepped, with a dither between the steps, like the room's light)
        const f = Math.floor(k * (1 - d) * (1 - d * 0.6) * 6 + BAYER[((y & 3) << 2) | (x & 3)]) / 6;
        if (f <= 0) continue;
        const i = y * WW + x, c = this.px[i];
        this.px[i] = pk((c & 255) * (1 + f * 1.5) + 64 * f, ((c >> 8) & 255) * (1 + f * 1.2) + 40 * f, ((c >> 16) & 255) * (1 + f * 0.6) + 12 * f);
      }
    }
    // the strip itself, under the cabinet's lip: a warm tube when lit, grey when not
    for (let x = cx - half; x < cx + half; x++) {
      const end = x === cx - half || x === cx + half - 1;
      if (k > 0.05) this.ep(x, ly, end ? [120, 100, 80] : lt([255, 214, 150], 0.5 * k));
      else this.lp(x, ly, [120, 116, 110]);
      this.lp(x, ly + 1, [40, 32, 26]);
    }
    if (k > 0.05) this.glow(cx, ly + 3, 30, [255, 190, 120], 0.5 * k);
  }
  /** The pedal being dragged, held up under the pointer; and the pedal on the board it would take the place of. */
  private pedalDrag(v: View): void {
    const d = v.pedalDrag;
    if (!d) return;
    if (d.slot >= 0) {
      const b = pedalBox(d.slot);
      for (let x = b.x - 2; x < b.x + b.w + 2; x++) { this.ep(x, b.y - 2, AMBER); this.ep(x, b.y + b.h + 1, AMBER); }
      for (let y = b.y - 2; y < b.y + b.h + 2; y++) { this.ep(b.x - 2, y, AMBER); this.ep(b.x + b.w + 1, y, AMBER); }
      this.glow(b.x + b.w / 2, b.y + b.h / 2, 40, AMBER, 0.25);
    }
    const x = Math.round(d.x - TRAY.pw / 2), y = Math.round(d.y - TRAY.ph / 2);
    for (let j = 0; j < TRAY.ph; j++) for (let i = 0; i < TRAY.pw; i++) { const k = (y + j + 4) * WW + x + i + 4; if (x + i + 4 < WW && k >= 0 && k < this.px.length) this.px[k] = this.darker(this.px[k]); }
    this.miniPedal(d.kind, x, y, 0);
  }
  /** A pedal in the drawer: the same body, drawn small (no knobs to turn); nothing above `top` (the cabinet hides it). */
  miniPedal(kind: PedalKind, x: number, y: number, top: number): void {
    const col = hexRGB(PEDALS[kind].colour), W = TRAY.pw, H = TRAY.ph;
    const lp = (px: number, py: number, c: RGB) => { if (py >= top) this.lp(px, py, c); };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if ((i < 1 || i > W - 2) && (j < 1 || j > H - 2)) continue;
      lp(x + i, y + j, j > H - 4 ? dk(col, 0.6) : i === 0 || j === 0 ? lt(col, 0.2) : col);
    }
    if (y + 3 >= top) this.ltext(x + W / 2, y + 3, PEDALS[kind].label, dk(col, 0.35), true);
    for (let k = 0; k < 3; k++) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (i * i + j * j <= 5) lp(x + 7 + k * 8 + i, y + 16 + j, [26, 26, 28]);
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) if (i * i + j * j <= 17) lp(x + W / 2 + i, y + 31 + j, i + j < -2 ? [220, 222, 228] : [170, 172, 180]);
  }

  private cable(r: Rope, col: RGB, level: number, t: number): void {
    const pts = r.pts;
    const samples: [number, number][] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * 2));
      for (let k = 0; k < n; k++) samples.push([p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n]);
    }
    const dark = dk(col, 0.4), hi = lt(col, 0.35);
    // its shadow on the desk, the outline, the colour, a highlight along the top
    for (const [x, y] of samples) { const i = (Math.round(y) + 4) * WW + Math.round(x) + 2; if (i >= 0 && i < this.px.length && Math.round(x) + 2 < WW) this.px[i] = this.darker(this.px[i]); }
    for (const [x, y] of samples) for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, 1]]) this.lp(x + ox, y + oy, dark);
    for (const [x, y] of samples) { this.lp(x, y, col); this.lp(x, y + 0.6, col); }
    for (const [x, y] of samples) this.lp(x, y - 0.6, hi);
    // the plugs at the ends
    for (const e of [pts[0], pts[pts.length - 1]]) {
      this.ldisc(e.x, e.y, 3.2, (dx, dy) => dx + dy < -1 ? lt(col, 0.4) : dk(col, 0.8));
      this.lp(e.x, e.y, [220, 220, 226]);
    }
    // the signal: bright pulses running along it, as strong as the sound in it
    if (level > 0.02) {
      for (let k = 0; k < 3; k++) {
        const u = (t * 0.7 + k / 3) % 1;
        const p = r.at(u);
        const c = lt(col, 0.6 + level * 0.4);
        for (const [ox, oy] of [[0, 0], [1, 0], [0, -1]]) if (level > BAYER[(k * 7 + ox * 3) & 15] * 0.6) this.ep(p.x + ox, p.y + oy, c);
        this.glow(p.x, p.y, 6, col, level * 0.8);
      }
    }
  }
  /** A cable clip: a little dark plastic saddle over the cable, screwed to the desk (lit from the top left). */
  private clip(cx: number, cy: number): void {
    const x0 = Math.round(cx) - 3, y0 = Math.round(cy) - 3;
    // its shadow, down and to the right
    for (let j = 1; j < 8; j++) for (let i = 1; i < 8; i++) {
      if (j < 7 && i < 7) continue;
      const k = (y0 + j) * WW + x0 + i;
      if (x0 + i < WW && k >= 0 && k < this.px.length) this.px[k] = this.darker(this.px[k]);
    }
    for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) {
      if ((i === 0 || i === 6) && (j === 0 || j === 6)) continue;   // (rounded)
      const c: RGB = j === 0 || i === 0 ? [120, 122, 132] : j === 6 || i === 6 ? [26, 26, 30] : [58, 58, 66];
      this.lp(x0 + i, y0 + j, c);
    }
    // the screw in its middle
    this.lp(x0 + 3, y0 + 3, [190, 190, 198]); this.lp(x0 + 2, y0 + 3, [96, 96, 104]); this.lp(x0 + 3, y0 + 2, [96, 96, 104]);
  }
  private darker(v: number): number { return pk((v & 255) * 0.72, ((v >> 8) & 255) * 0.72, ((v >> 16) & 255) * 0.72); }

  /** The controls as laid out for this board (the page puts its own on top). */
  get layout(): Ctl[] { return this.ctls; }
  static tracks = TRACKS;
}
