// gallery.ts — a debug page: the reef's sprites on plain sand, in Day, Dusk
// and Night, at the three pixel sizes, with the current drawing beside the
// new one where there is one. Fish (drawn by the real code) give the scale.

import { Life, type LifeFrame, type Surface } from './creatures';
import { LAYERS, type Mix } from './life';
import { BAYER, fbm, hash, rng } from './noise';
import { PALETTES, pack, type Palette, type RGB } from './palettes';
import {
  anemoneDisc, brainCoral, branchCoral, drawCrab, drawGrass, drawKelp, drawShadow, drawSprite, drawTentacles, drawWeed, fanCoral,
  rockSprite, rockTones, tableCoral, tones, tubeCoral, type Blade, type Sprite, type Strand, type Sway,
} from './sprites';

const SIZES: [string, number][] = [['Chunky', 10], ['Medium', 6], ['Fine', 4]];
const LOOKS = PALETTES.slice(0, 3);

/** A small patch of sea floor to draw on (the same pixel plotting as the scene). */
class Plate implements Surface {
  U = 240;
  readonly px: Uint32Array;
  readonly img: ImageData;
  constructor(readonly W: number, readonly H: number) {
    this.img = new ImageData(W, H);
    this.px = new Uint32Array(this.img.data.buffer);
  }
  /** Plain sand: soft noise and grain, dithered into the palette like the scene's. */
  sand(pal: Palette): void {
    const ramp = pal.ramp.map(pack), top = ramp.length - 1;
    for (let y = 0; y < this.H; y++) {
      for (let x = 0; x < this.W; x++) {
        const s = 0.7 + (fbm(x / 22, y / 22, 1, 3) - 0.5) * 0.4 + (hash(x, y, 5) - 0.5) * 0.06;
        const L = s * 0.85 * pal.light;
        const k = Math.max(0, Math.min(top, (L * top + BAYER[((y & 3) << 2) | (x & 3)]) | 0));
        this.px[y * this.W + x] = ramp[k];
      }
    }
  }
  blend(x: number, y: number, c: RGB, a: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H || !(a > 0)) return;
    if (a > 1) a = 1;
    const i = y * this.W + x, d = this.px[i];
    const r = d & 255, g = (d >> 8) & 255, b = (d >> 16) & 255;
    this.px[i] = (0xff000000 | ((b + (c[2] - b) * a) << 16) | ((g + (c[1] - g) * a) << 8) | (r + (c[0] - r) * a)) >>> 0;
  }
  add(x: number, y: number, c: RGB, a: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H || !(a > 0)) return;
    const i = y * this.W + x, d = this.px[i];
    const r = Math.min(255, (d & 255) + c[0] * a), g = Math.min(255, ((d >> 8) & 255) + c[1] * a), b = Math.min(255, ((d >> 16) & 255) + c[2] * a);
    this.px[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  }
  darken(x: number, y: number, k: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = y * this.W + x, d = this.px[i];
    this.px[i] = (0xff000000 | (((((d >> 16) & 255) * k) | 0) << 16) | (((((d >> 8) & 255) * k) | 0) << 8) | (((d & 255) * k) | 0)) >>> 0;
  }
  depthAt(): number { return 0.3; }
}

// ---------- the current drawing, through the real code ----------

type Kind = 'branch' | 'brain' | 'fan' | 'table' | 'tube' | 'anemone';
const KINDS: Kind[] = ['branch', 'brain', 'fan', 'table', 'tube', 'anemone'];
const COL: Record<Kind, number> = { branch: 0, brain: 3, fan: 2, table: 1, tube: 4, anemone: 0 };
const life = new Life(rng(5));
life.layout([{ u: 0.5, v: 0.5, r: 0.03 }]);
const shapeOf = (kind: Kind) => (life as unknown as { shape(kind: string): unknown[] }).shape(kind);
const oldShapes = Object.fromEntries(KINDS.map(k => [k, shapeOf(k)])) as Record<Kind, unknown[]>;
const noMix = Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix;
const frameFor = (pal: Palette, t: number): LifeFrame => ({
  t, dt: 0, I: 0.5, amt: noMix, pal, level: 0.25, flowX: 4, flowY: -9, gustX: 0, gustY: 0, sway: 0.35, waveSpeed: 0.4,
});
type Bare = Record<string, unknown>;
function clearLife(): void {
  life.coral = []; life.plants = []; life.details = []; life.turtles = [];
  for (const c of life.crabs) { c.vis = 0; c.on = false; }
  for (const sc of life.schools) sc.fish = [];
}
function oldCoral(p: Plate, pal: Palette, kind: Kind, x: number, y: number, t = 0): void {
  clearLife();
  life.coral = [{ kind, col: COL[kind], order: 0, g: 1, rot: 0.4, pts: oldShapes[kind], u: 0, v: 0, ox: 0, oy: 0, x, y } as Bare as never];
  life.drawFloor(p, frameFor(pal, t));
}
function oldPlant(p: Plate, pal: Palette, kind: 'grass' | 'weed' | 'kelp', blades: Blade[], x: number, y: number, t: number): void {
  clearLife();
  life.plants = [{ kind, order: 0, g: 1, blades, u: 0, v: 0, ox: 0, oy: 0, x, y } as Bare as never];
  life.drawFloor(p, frameFor(pal, t));
}
function oldCrab(p: Plate, pal: Palette, x: number, y: number): void {
  clearLife();
  Object.assign(life.crabs[0], { x, y, vis: 1, on: true, walk: 0 });
  life.drawFloor(p, frameFor(pal, 0));
}
function turtle(p: Plate, pal: Palette, x: number, y: number, t: number): void {
  clearLife();
  life.turtles = [{ x, y, a: -0.5, ph: t * 1.4, out: false }];
  life.drawShadows(p);
  life.drawSwimmers(p, frameFor(pal, t));
}
/** Three fish (one of each school), for scale. */
function fish(p: Plate, pal: Palette, x: number, y: number): void {
  clearLife();
  life.schools.forEach((sc, i) => { sc.fish = [{ x: x + i * 9, y, vx: 10, vy: 0, ph: 0, flash: 0, out: false, col: 0 }]; });
  life.drawSwimmers(p, frameFor(pal, 0));
}

// ---------- the new drawing ----------

const KELP: Strand[] = [
  { dx: -2, dy: 0, len: 24, ph: 0.3, ang: -1.9 },
  { dx: 0, dy: 2, len: 30, ph: 2.1, ang: -1.2 },
  { dx: 2, dy: 0, len: 20, ph: 4, ang: -0.6 },
];
const rb = rng(77);
const GRASS: Blade[] = Array.from({ length: 26 }, () => {
  const a = rb() * Math.PI * 2, d = Math.sqrt(rb()) * 5;
  return { dx: Math.cos(a) * d * 1.3, dy: Math.sin(a) * d, len: 3 + rb() * 4, ph: rb() * 6.28, ang: rb() * 6.28 };
});
const GRASS_OLD: Blade[] = Array.from({ length: 18 }, () => ({ dx: (rb() - 0.5) * 14, dy: (rb() - 0.5) * 10, len: 3 + rb() * 4, ph: rb() * 6.28, ang: rb() * 6.28 }));
const WEED: Blade[] = Array.from({ length: 5 }, (_, k) => ({ dx: k - 2, dy: k % 2, len: 8 + rb() * 7, ph: rb() * 6.28, ang: -1.6 + (k - 2) * 0.35 }));
const NEW: Record<Kind, Sprite> = {
  branch: branchCoral(rng(31), 31),
  brain: brainCoral(rng(32), 6.5, 32),
  fan: fanCoral(rng(33), 12, 33),
  table: tableCoral(rng(34), 8, 34),
  tube: tubeCoral(rng(35), 4.5, 35),
  anemone: anemoneDisc(),
};
const rocks = [rockSprite(rng(41), 9, 41), rockSprite(rng(43), 6, 43)];
const swayAt = (t: number): Sway => ({ t, om: 0.7 + 1.3 * 0.4, sway: 0.35, flowA: Math.atan2(-9, 4), flowK: Math.min(1, Math.hypot(4, -9) / 20), gustX: 0, gustY: 0 });

function coral(p: Plate, pal: Palette, kind: Kind, x: number, y: number, g: number, t = 0): void {
  const s = NEW[kind], cols = tones(pal.coral[COL[kind]], pal.bio);
  drawShadow(p, s, x, y, g);
  drawSprite(p, s, x, y, g, cols, 1, pal.glow, 0.1 * pal.bio);
  if (kind === 'anemone') drawTentacles(p, x, y, g, t, 0.4, 0, cols, 1, pal.glow, 0.1 * pal.bio);
}
function rock(p: Plate, pal: Palette, s: Sprite, x: number, y: number): void {
  drawShadow(p, s, x, y, 1);
  drawSprite(p, s, x, y, 1, rockTones(pal));
}

// ---------- the page ----------

interface Subject { name: string; note: string; w: number; h: number; draw(p: Plate, pal: Palette, t: number): void; moves?: boolean }
const SUBJECTS: Subject[] = [
  {
    name: 'Coral: the six kinds', note: 'Top: now. Bottom: new. Branching, brain, sea fan, table, tube, anemone; each lit from the top-left in four shades, with a short shadow (the table stands off the sand, so its shadow falls further).', w: 150, h: 62, moves: true,
    draw(p, pal, t) {
      fish(p, pal, 4, 4);
      KINDS.forEach((k, i) => { oldCoral(p, pal, k, 13 + i * 25, 18, t); coral(p, pal, k, 13 + i * 25, 46, 1, t); });
    },
  },
  {
    name: 'Coral: growing', note: 'New: each kind from a bud to full size (growth 0.1, 0.3, 0.5, 0.75, 1), spreading from the base with an uneven edge. The newest growth is pale.', w: 134, h: 140, moves: true,
    draw(p, pal, t) { fish(p, pal, 4, 4); KINDS.forEach((k, j) => [0.1, 0.3, 0.5, 0.75, 1].forEach((g, i) => coral(p, pal, k, 14 + i * 26, 16 + j * 22, g, t))); },
  },
  {
    name: 'Rocks', note: 'New: irregular outline, lit top-left edge, shaded far side, mottling, cracks, a contact shadow. (Now: rocks are dark patches in the sand; see the screenshots.)', w: 54, h: 34,
    draw(p, pal) { fish(p, pal, 4, 4); rock(p, pal, rocks[0], 17, 20); rock(p, pal, rocks[1], 41, 21); },
  },
  {
    name: 'Plants', note: 'Left of each pair: now. Right: new. Seagrass (a fuller clump, dark base, pale tips), seaweed (a ribbon with leaflets), kelp (wider blades, floats near the surface). Swaying.', w: 150, h: 46, moves: true,
    draw(p, pal, t) {
      fish(p, pal, 4, 4);
      oldPlant(p, pal, 'grass', GRASS_OLD, 14, 28, t); drawGrass(p, 36, 28, GRASS, 1, swayAt(t), pal);
      oldPlant(p, pal, 'weed', WEED, 60, 38, t); drawWeed(p, 78, 38, WEED, 1, swayAt(t), pal);
      oldPlant(p, pal, 'kelp', KELP, 100, 42, t); drawKelp(p, 132, 42, KELP, 1, swayAt(t), pal);
    },
  },
  {
    name: 'Turtle and crabs', note: 'The turtle as it is now (it gets its depth and shadow in fix 5). Crab: now (left) and new (right): a shell lit on top, eyes, claws, stepping legs, a contact shadow.', w: 80, h: 40, moves: true,
    draw(p, pal, t) {
      fish(p, pal, 4, 4);
      turtle(p, pal, 22, 22, t);
      oldCrab(p, pal, 52, 24); drawCrab(p, 66, 24, pal.crab, Math.sin(t * 14));
    },
  },
];

const root = document.getElementById('gallery')!;
const live: { c: HTMLCanvasElement; p: Plate; pal: Palette; s: Subject }[] = [];
for (const s of SUBJECTS) {
  const h2 = document.createElement('h2');
  h2.textContent = s.name;
  const note = document.createElement('p');
  note.textContent = s.note;
  root.append(h2, note);
  for (const [size, k] of SIZES) {
    const label = document.createElement('div');
    label.className = 'size';
    label.textContent = `${size} (×${k})`;
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.subject = s.name;
    row.dataset.size = size;
    for (const pal of LOOKS) {
      const fig = document.createElement('figure');
      const c = document.createElement('canvas');
      c.width = s.w; c.height = s.h;
      c.style.width = `${s.w * k}px`; c.style.height = `${s.h * k}px`;
      const cap = document.createElement('figcaption');
      cap.textContent = pal.name;
      fig.append(c, cap);
      row.append(fig);
      const p = new Plate(s.w, s.h);
      live.push({ c, p, pal, s });
    }
    root.append(label, row);
  }
}

function paint(t: number): void {
  for (const { c, p, pal, s } of live) {
    if (t > 0 && !s.moves) continue;
    p.sand(pal);
    s.draw(p, pal, t);
    c.getContext('2d')!.putImageData(p.img, 0, 0);
  }
}
paint(0);
// ?still: hold the kelp still (for screenshots)
const still = new URLSearchParams(location.search).has('still');
if (still) paint(1.5);
let last = 0;
const tick = (ms: number) => {
  if (still) return;
  requestAnimationFrame(tick);
  if (ms - last < 33) return;
  last = ms;
  paint(ms / 1000 || 0.001);
};
requestAnimationFrame(tick);
(window as unknown as { gallery: unknown }).gallery = { paint };
