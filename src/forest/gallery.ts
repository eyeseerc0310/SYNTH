// gallery.ts — a debug page: every sprite of the forest on its real ground,
// in all four palettes, at three zooms, with their beat animations playing
// to a silent beat. First the mushrooms, the ants and a flower on their own;
// then every sprite in its poses; then each layer's life on a small floor
// of its own, driven by the same events the sound sends.

import { Ground } from './ground';
import { Paint } from './paint';
import * as S from './sprites';
import { PALETTES, type Palette } from './palettes';
import { Scene, hitEnv, type Frame, type LeadLook } from './scene';
import { Metro } from './metro';
import { LAYERS, LAYER_NAMES, zeroMix, type Layer } from './life';

const BPM = 100, BEAT = 60 / BPM;
const ZOOMS = [6, 4, 3];
let zoom = 4;
const canvases: { c: HTMLCanvasElement; w: number }[] = [];
const gallery = document.getElementById('gallery')!;

function heading(text: string, note = ''): HTMLElement {
  const h = document.createElement('h2');
  h.textContent = text;
  gallery.appendChild(h);
  if (note) { const p = document.createElement('p'); p.textContent = note; gallery.appendChild(p); }
  const row = document.createElement('div');
  row.className = 'row';
  gallery.appendChild(row);
  return row;
}
function figure(row: HTMLElement, w: number, h: number, caption: string): CanvasRenderingContext2D {
  const fig = document.createElement('figure');
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fig.appendChild(c);
  const cap = document.createElement('figcaption');
  cap.textContent = caption;
  fig.appendChild(cap);
  row.appendChild(fig);
  canvases.push({ c, w });
  return c.getContext('2d')!;
}
const sizeAll = () => { for (const { c, w } of canvases) c.style.width = `${(w * zoom) / devicePixelRatio}px`; };
const zoomBar = document.getElementById('zoom')!;
for (const z of ZOOMS) {
  const b = document.createElement('button');
  b.textContent = `×${z}`;
  b.addEventListener('click', () => { zoom = z; sizeAll(); zoomBar.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });
  if (z === zoom) b.classList.add('on');
  zoomBar.appendChild(b);
}

/** A patch of real forest floor to draw on. */
class Plate {
  img: ImageData;
  px: Uint32Array;
  p = new Paint();
  g = new Ground();
  constructor(readonly W: number, readonly H: number, readonly pal: Palette, readonly ctx: CanvasRenderingContext2D, seed: number, readonly moss = 0.35) {
    this.img = new ImageData(W, H);
    this.px = new Uint32Array(this.img.data.buffer);
    this.p.bind(this.px, W, H);
    this.g.resize(W, H, seed);   // (no rain, so no puddles)
  }
  floor(t: number): void { this.g.render(this.px, this.pal, this.moss, 1, t); }
  show(): void { this.ctx.putImageData(this.img, 0, 0); }
}

// ---------- 1. first look: mushrooms, ants, a flower ----------
const first = heading('Mushrooms, ants and a flower', 'Caps bounce on each kick (and the shadow drops away as they rise); ants step forward one step per hat; the flower opens on each chord and takes its colour.');
const firstPlates = PALETTES.map((pal, i) => new Plate(110, 44, pal, figure(first, 110, 44, pal.name), 3 + i, 0.5));

function drawFirst(t: number): void {
  const kick = hitEnv(t % BEAT, 0.18), bar = Math.floor(t / (BEAT * 4));
  for (const pl of firstPlates) {
    const { p, pal } = pl;
    pl.floor(t);
    // three mushrooms of each kind
    [[0, 10, 12, 6.5], [0, 18, 18, 4], [1, 34, 13, 5.5], [1, 28, 22, 3], [2, 48, 14, 5], [2, 54, 20, 3.5]].forEach(([k, x, y, R]) => {
      const r = R * (1 + 0.2 * kick), s = S.cap(k, r);
      if (pal.bio > 0.25) p.glow(x, y, r * 2.6 + 2, pal.glow, pal.bio * (0.1 + 0.3 * kick));
      S.shadowOf(p, s, x, y, 2 + kick * 2.2, 0.3);
      S.put(p, s, x - kick * 0.5, y - kick * 0.8, S.capInk(pal, k, pal.bio * (0.12 + 0.35 * kick)));
    });
    // a line of ants, one step per eighth
    const steps = t / (BEAT / 2), whole = Math.floor(steps), frac = Math.min(1, (steps - whole) / 0.15);
    const ink = S.antInk(pal);
    for (let i = 0; i < 7; i++) {
      const s = ((whole + frac) * 1.6 + i * 5.5) % 56;
      S.put(p, S.ant(S.dir16(0), whole + i), 4 + s, 36 + Math.sin((s + i) * 0.3), ink);
    }
    // a flower, opening with each chord
    const open = 0.5 + 0.5 * hitEnv(t % (BEAT * 4), BEAT * 4 * 0.55, 0.1);
    const col = pal.flower[bar % pal.flower.length];
    const fs = S.flower(5, 4 * open, 1, 1.5);
    S.shadowOf(p, fs, 86, 22, 1.2, 0.22);
    S.put(p, fs, 86, 22, S.flowerInk(pal, col));
    pl.show();
  }
}

// ---------- 2. every sprite, in its poses ----------
const all = heading('Every sprite', 'Caps (three kinds, each size); a flower from bud to open; ants, beetles, ladybugs and crickets turning; a beetle on its back; a ladybug with its wings out; a cricket mid-jump; the butterfly\'s wingbeat; the dragonfly; the spider; falling leaves.');
const sheetPlates = PALETTES.map((pal, i) => new Plate(132, 106, pal, figure(all, 132, 106, pal.name), 11 + i, 0.2));
function drawSheet(t: number): void {
  const f = Math.floor(t * 8);
  for (const pl of sheetPlates) {
    const { p, pal } = pl;
    pl.floor(0);
    for (let k = 0; k < 3; k++) for (let R = 2; R <= 7; R++) {
      const x = 6 + (R - 2) * 13 + R * 0.4, y = 8 + k * 14, s = S.cap(k, R);
      S.shadowOf(p, s, x, y, 2, 0.3);
      S.put(p, s, x, y, S.capInk(pal, k, pal.bio * 0.12));
    }
    for (let i = 0; i < 6; i++) {
      const s = i === 0 ? S.flower(5, 0, 2, 0.8) : i === 1 ? S.flower(5, 0, 2, 1.6) : S.flower(i % 2 ? 6 : 5, (i - 1) * 1, 2, 1.5);
      S.put(p, s, 88 + (i % 3) * 14, 8 + Math.floor(i / 3) * 14, S.flowerInk(pal, pal.flower[i % 5]));
    }
    const bugs: [S.Stamp, S.Ink][] = [];
    for (let d = 0; d < 16; d += 2) bugs.push([S.ant(d, f), S.antInk(pal)]);
    for (let d = 0; d < 16; d += 4) bugs.push([S.beetle(d, false), S.beetleInk(pal)]);
    bugs.push([S.beetle(4, true, f), S.beetleInk(pal)], [S.beetle(4, false, 0, 2), S.beetleInk(pal)]);
    for (let d = 0; d < 16; d += 4) bugs.push([S.ladybug(d, false), S.ladyInk(pal)]);
    bugs.push([S.ladybug(12, true, 1), S.ladyInk(pal)]);
    for (let d = 0; d < 16; d += 4) bugs.push([S.cricket(d, false), S.cricketInk(pal)]);
    bugs.push([S.cricket(0, true, 1), S.cricketInk(pal)]);
    for (let w = 0; w < 4; w++) bugs.push([S.butterfly(12, w), S.butterflyInk(pal)]);
    bugs.push([S.dragonfly(12, f), S.dragonInk(pal)], [S.spider(f >> 2), S.spiderInk(pal)]);
    bugs.forEach(([s, ink], i) => {
      const x = 7 + (i % 9) * 14, y = 52 + Math.floor(i / 9) * 13;
      S.shadowOf(p, s, x, y, 1, 0.25);
      S.put(p, s, x, y, ink);
    });
    // falling leaves (beech, oak, chestnut) at their smallest size, turning: each needs a wider slot
    for (let k = 0; k < 3; k++) {
      const s = S.leaf(f % 16, 10, k), x = 60 + k * 26, y = 91;
      S.shadowOf(p, s, x, y, 3, 0.25);
      S.put(p, s, x, y, S.leafInk(pal, k));
    }
    pl.show();
  }
}

// ---------- 3. each layer's life, on a floor of its own ----------
interface Live { sc: Scene; metro: Metro; ctx: CanvasRenderingContext2D; pal: Palette; L: Layer; lead: LeadLook }
const lives: Live[] = [];
const ROWS: [Layer, LeadLook, string][] = [
  ['kick', 'flute', 'mushrooms bounce, the moss pulses out from them, plants lean'],
  ['snare', 'flute', 'beetles hop, spores puff up; a fill sends a ladybug running'],
  ['hats', 'flute', 'ants step on each hat; open hats make grass tips shimmer'],
  ['perc', 'flute', 'crickets flick, pebbles tick'],
  ['bass', 'flute', 'worms ripple, roots glow along their length'],
  ['chords', 'flute', 'flowers open and close, their colour follows the chord'],
  ['lead', 'flute', 'a butterfly flies the tune (higher notes higher up), its path drawn behind it'],
  ['lead', 'square', 'with the square lead, the dragonfly darts instead'],
  ['arp', 'flute', 'fireflies blink in turn'],
  ['texture', 'flute', 'ferns, the web and its spider, dew gathering before a change, leaves drifting down'],
  ['rain', 'flute', 'each drop you hear falls and lands in time (a ring on a puddle, a splash on the ground); quieter drops fall between'],
  ['snails', 'flute', 'snails crawl toward their note\'s height, head stretching out then the body catching up, a glistening trail fading behind'],
];
for (const [L, lead, note] of ROWS) {
  const row = heading(`${LAYER_NAMES[L]}${lead === 'square' ? ' (square)' : ''}`, note);
  PALETTES.forEach((pal, i) => {
    const sc = new Scene();
    sc.dense = 9;
    sc.resize(96, 60);
    lives.push({ sc, metro: new Metro(BPM), ctx: figure(row, 96, 60, pal.name), pal, L, lead });
    void i;
  });
}
function drawLives(t: number, dt: number): void {
  for (const lv of lives) {
    const amt = zeroMix();
    amt[lv.L] = 1;
    if (lv.L !== 'texture') amt.texture = 0.25;   // a little moss under everything
    const f: Frame = { dt, now: t, I: 1, amt, pal: lv.pal, events: lv.metro.run(t, amt), bugs: 0.8, beat: BEAT, lead: lv.lead, calm: false };
    lv.sc.update(f);
    lv.sc.render(f);
    lv.ctx.putImageData(lv.sc.img, 0, 0);
  }
}

sizeAll();
let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = (now - last) / 1000;
  if (dt < 1 / 32) return;
  last = now;
  const t = now / 1000;
  drawFirst(t);
  drawSheet(t);
  drawLives(t, Math.min(dt, 0.1));
}
requestAnimationFrame(frame);
Object.assign(window, { gallery: { LAYERS } });
