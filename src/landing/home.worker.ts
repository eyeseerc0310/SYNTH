// home.worker.ts — the HOMEBASE card's picture, worked out away from the page
// (so the sky never waits for it): the real desk (desk.ts), as it was last
// left, cropped to the corner with the synth's knobs, the glowing lava lamp
// and the cassette deck. A silent beat plays its pattern: the cables
// sway on the kick and the lava rises and falls. It draws 15 frames a second (20, and livelier,
// while the card is pointed at or focused), and stops while the page is hidden.

import { Desk, type View } from '../home/desk';
import { Rope } from '../home/cables';
import { controls } from '../home/layout';
import { LIGHTS, LIVE, LIVE_KEYS, glide } from '../home/palettes';
import { DRUMS, KITS, STEPS, type Project } from '../home/model';
import { blendAt } from '../shared/clock';
import type { HomeLook } from '../home/last';

export type ToHome = { type: 'start'; look: HomeLook; hour: number; w: number; h: number } | { type: 'fast'; on: boolean } | { type: 'pause'; on: boolean };

/** The corner shown (in the desk's pixels): by the lava lamp. */
const CX = 478, CY = 136;

const desk = new Desk();
let p: Project | null = null, v: View | null = null;
let W = 96, H = 128;
let t = 0, fast = false, speed = 1, paused = false, timer = 0, last = 0;
let step = -1, acc = 0;
const ropes: { rope: Rope; a: { x: number; y: number }; b: { x: number; y: number }; col: number; from: string; to: string }[] = [];

function frame(): void {
  timer = 0;
  if (!p || !v || paused) return;
  const now = performance.now();
  const real = Math.min(0.2, (now - last) / 1000);
  last = now;
  speed += ((fast ? 1.5 : 1) - speed) * (1 - Math.exp(-real / 0.4));
  const dt = real * speed;
  t += dt;
  // the silent beat: the pattern as it was left
  const sd = 60 / p.bpm / 4;
  acc += dt;
  let kick = 0;
  while (acc >= sd) {
    acc -= sd;
    step = (step + 1) % STEPS;
    const pat = p.pats[p.cur];
    for (let tr = 0; tr < DRUMS; tr++) {
      const vel = pat.vel[tr][step];
      if (!vel || p.tracks[tr].mute) continue;
      v.padFlash[tr] = 1;
      if (tr <= 1) { desk.react('kick', vel / 3); kick = 1; }
    }
  }
  for (let i = 0; i < 16; i++) v.padFlash[i] = Math.max(0, v.padFlash[i] - dt * 6);
  v.t = t; v.dt = dt; v.playhead = step;
  v.pump = kick ? 0.6 : Math.max(0, v.pump - dt * 6);
  v.gbScreen[3] = `STEP ${step + 1}/16`;
  v.lit['gb.play'] = 1;
  for (const r of ropes) r.rope.step(Math.min(dt, 1 / 30), r.a, r.b, kick * 0.25, false);
  v.ropes = ropes.map(r => ({ rope: r.rope, col: r.col, level: 0.4 + 0.4 * (v!.pump), from: r.from, to: r.to }));
  desk.draw(v);
  // the corner, out of the whole desk
  const out = new Uint8ClampedArray(W * H * 4), src = desk.img.data;
  for (let y = 0; y < H; y++) out.set(src.subarray(((CY + y) * desk.W + CX) * 4, ((CY + y) * desk.W + CX + W) * 4), y * W * 4);
  (self as unknown as Worker).postMessage({ type: 'frame', px: out }, [out.buffer]);
  timer = setTimeout(frame, fast ? 50 : 66) as unknown as number;
}

self.onmessage = (e: MessageEvent<ToHome>) => {
  const m = e.data;
  if (m.type === 'start') {
    const { look, hour } = m;
    W = m.w; H = m.h;
    p = look.project;
    let light = LIGHTS[Math.min(look.light, LIGHTS.length - 1)];
    if (look.light === LIVE) { const { a, b, k } = blendAt(LIVE_KEYS, hour); light = glide(LIGHTS[a], LIGHTS[b], k); }
    desk.bake(p, light, look.lampOn);
    const ctls = controls(p.board);
    const at = (id: string) => { const c = ctls.find(x => x.id === id); return c ? { x: c.cx!, y: c.cy! } : null; };
    for (const c of p.cables) {
      const a = at(c.from), b = at(c.to);
      if (a && b) ropes.push({ rope: new Rope(a, b, 1.02, c.pins ?? []), a, b, col: c.col, from: c.from, to: c.to });
    }
    const knob: Record<string, number> = {};
    for (const c of ctls) if (c.kind === 'knob' || c.kind === 'fader') knob[c.id] = 0.35 + 0.3 * ((c.x * 7 + c.y * 13) % 10) / 10;
    const pad = (n: number) => String(n);
    v = {
      t: 0, dt: 0, p, knob, lit: {}, padFlash: new Array<number>(16).fill(0), pageFlash: new Array<number>(16).fill(0), playhead: -1,
      padsUsed: p.pats[p.cur].vel.slice(0, 16).map(r => r.some(Boolean)), keysHeld: new Set(), hoverPin: null, track: 0, mode: 0,
      pedalDrag: null, canUndo: false, canRedo: false, resetArmed: false, midiOn: false,
      synMode: false, page: 0, pagesUsed: new Array<boolean>(16).fill(false), tapeTrack: 0, tapeState: 'stopped', tapeHas: [false, false, false, false], tapePos: -1,
      gbScreen: [`${'ABCD'[p.cur]} KICK`, `KIT ${KITS[p.kit]}`, `${p.bpm} BPM SW ${Math.round(p.swing * 100)}`, 'STEP 1/16'],
      synScreen: [p.name.toUpperCase().slice(0, 15), 'POLY'], meters: [0.4, 0.3, 0.2, 0.4], out: 0.3, pump: 0,
      keysDown: new Set(), pedalOn: Object.fromEntries(p.pedals.map(x => [x.kind, x.on])), loop: { state: 'empty', pos: 0, len: 0 },
      ropes: [], dragging: null, lampOn: look.lampOn, drawer: 0, drawerPedals: [],
      phoneText: ['', '', pad(p.bpm), 'BPM', 'ABCD'[p.cur]], phoneFlash: 0, metronome: false, muted: false, volume: 0.75,
      tip: [], tape: -1, playing: true, recording: false, sparks: [], calm: true, selected: null, view: 'desk',
    };
    // (the ropes settle before the first picture)
    for (let i = 0; i < 90; i++) for (const r of ropes) r.rope.step(1 / 30, r.a, r.b, 0, false);
    last = performance.now();
    frame();
  } else if (m.type === 'fast') fast = m.on;
  else if (m.type === 'pause') {
    paused = m.on;
    if (!paused && !timer && p) { last = performance.now(); frame(); }
  }
};
