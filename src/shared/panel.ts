// panel.ts (shared) — the pieces a place's controls panel is built from:
// its pixel icons, Play / Intensity / Volume at the top, a row per layer
// (with its light, mute and optionally solo), preset tiles and the thin
// rules between sections.

import { pix } from './pix';
import { slider, type Slider } from './ui';

export const ICON = {
  back: pix(['..X', '.XX', 'XXX', '.XX', '..X']),
  pause: pix(['XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX']),
  play: pix(['X...', 'XX..', 'XXX.', 'XXXX', 'XXX.', 'XX..', 'X...']),
  full: pix(['XX...XX', 'X.....X', '.......', '.......', '.......', 'X.....X', 'XX...XX']),
  unfull: pix(['.X...X.', 'XX...XX', '.......', '.......', '.......', 'XX...XX', '.X...X.']),
  vol: pix(['...X...', '..XX.X.', 'XXXX..X', 'XXXX..X', 'XXXX..X', '..XX.X.', '...X...']),
  mute: pix(['...X...', '..XX...', 'XXXXX.X', 'XXXX.X.', 'XXXXX.X', '..XX...', '...X...']),
  pin: pix(['.XXXXX.', '..XXX..', '..XXX..', '.XXXXX.', '...X...', '...X...', '...X...']),
  hide: pix(['XX..X..', '.XX..X.', '..XX..X', '.XX..X.', 'XX..X..']),
  die: pix(['XXXXXXX', 'X.....X', 'X.X.X.X', 'X.....X', 'X.X.X.X', 'X.....X', 'XXXXXXX']),
};

/** A thin line between sections, a small diamond at each end. */
export function rule(): HTMLElement {
  const r = document.createElement('div');
  r.className = 'o-rule';
  r.setAttribute('aria-hidden', 'true');
  return r;
}

/** A preset tile: a little picture (a canvas to paint, or an icon) over its name. */
export function tile(name: string, w: number, h: number, picture: boolean, icon = ICON.die): { b: HTMLButtonElement; pic: HTMLCanvasElement | null } {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'o-tile px-box';
  b.innerHTML = `<span class="o-pic" style="width:${w}px;height:${h}px" aria-hidden="true">${picture ? `<canvas width="${w}" height="${h}"></canvas>` : icon}</span><span class="o-tile-name">${name}</span>`;
  return { b, pic: b.querySelector('canvas') };
}

export interface Mini { el: HTMLElement; play: HTMLButtonElement; refresh(): void }
export interface MiniSpec {
  intensity: { get(): number; set(v: number): void; text?(v: number): string; label?: string };
  volume: { get(): number; set(v: number): void };
  onPlay(): void;
  announce(text: string): void;
}

/**
 * Play, Intensity and Volume: always to hand, at the top of the panel. The
 * speaker mutes (the volume goes to nothing) and unmutes (back to where it was).
 */
export function makeMini(slot: HTMLElement, spec: MiniSpec): Mini {
  let unmuteTo = 80;
  const el = document.createElement('div');
  el.className = 'o-mini';
  const first = spec.intensity.label ?? 'Intensity';
  el.innerHTML = `<span class="o-mini-top" aria-hidden="true"><span class="o-label">${first}</span><span class="o-val"></span></span>
    <button class="px-btn icon o-play" type="button"></button><span class="o-vol"><button class="o-spk" type="button"></button></span>`;
  const inten = slider({ label: first, bare: true, master: true, show: spec.intensity.text,
    get: spec.intensity.get, set: v => { spec.intensity.set(v); m.refresh(); } });
  const vol = slider({ label: 'Volume', bare: true, get: spec.volume.get, set: v => { spec.volume.set(v); m.refresh(); } });
  inten.el.classList.add('o-int');
  el.querySelector('.o-play')!.after(inten.el);
  el.querySelector('.o-vol')!.appendChild(vol.el);
  const val = el.querySelector('.o-mini-top .o-val')!;
  const play = el.querySelector<HTMLButtonElement>('.o-play')!;
  play.addEventListener('click', () => spec.onPlay());
  const spk = el.querySelector<HTMLButtonElement>('.o-spk')!;
  spk.addEventListener('click', () => {
    if (spec.volume.get() > 0) { unmuteTo = spec.volume.get(); spec.volume.set(0); } else spec.volume.set(unmuteTo || 80);
    m.refresh();
    spec.announce(spec.volume.get() ? 'Sound on' : 'Muted');
  });
  let spkOff: boolean | null = null;
  slot.appendChild(el);
  const m: Mini = {
    el, play,
    refresh() {
      inten.refresh();
      vol.refresh();
      const i = spec.intensity.get();
      const v = spec.intensity.text ? spec.intensity.text(i) : String(i);
      if (val.textContent !== v) val.textContent = v;
      const off = spec.volume.get() === 0;
      if (off !== spkOff) {
        spkOff = off;
        spk.innerHTML = off ? ICON.mute : ICON.vol;
        spk.setAttribute('aria-label', off ? 'Unmute' : 'Mute');
        spk.title = off ? 'Unmute' : 'Mute';
        spk.setAttribute('aria-pressed', String(off));
      }
    },
  };
  m.refresh();
  return m;
}

export interface LayerRowsSpec<L extends string> {
  layers: readonly L[];
  names: Record<L, string>;
  led: Record<L, string>;
  get(L: L): number;
  set(L: L, v: number): void;
  muted(): L[];
  setMuted(list: L[]): void;
  /** With solo: one layer heard on its own (S on its row; again to let them all back). */
  solo?: { get(): L | null; set(L: L | null): void };
  changed(): void;
}

/**
 * One slider per layer. Each row: its light (tap to mute: the light goes
 * hollow), the name, the slider, and with solo an S at the end. A layer
 * that isn't heard fades away in sound and picture alike; its slider keeps
 * its place.
 */
export function layerRows<L extends string>(into: HTMLElement, spec: LayerRowsSpec<L>): { sliders: Record<L, Slider>; refresh(): void } {
  const sliders = {} as Record<L, Slider>;
  const rows = {} as Record<L, { row: HTMLElement; mute: HTMLButtonElement; solo?: HTMLButtonElement }>;
  const heard = (L: L) => { const s = spec.solo?.get(); return s ? s === L : !spec.muted().includes(L); };
  const show = () => {
    for (const L of spec.layers) {
      const { row, mute, solo } = rows[L];
      mute.setAttribute('aria-pressed', String(spec.muted().includes(L)));
      solo?.setAttribute('aria-pressed', String(spec.solo!.get() === L));
      row.classList.toggle('dim', !heard(L));
    }
  };
  for (const L of spec.layers) {
    const name = spec.names[L];
    const sl = slider({ label: name, compact: true, led: spec.led[L], get: () => spec.get(L), set: v => { spec.set(L, v); spec.changed(); } });
    into.appendChild(sl.el);
    sliders[L] = sl;
    const row = sl.el;
    row.classList.add('lrow');
    const mute = document.createElement('button');
    mute.type = 'button';
    mute.className = 'o-mute';
    mute.setAttribute('aria-label', `Mute ${name}`);
    mute.title = `Mute ${name}`;
    mute.appendChild(row.querySelector('.o-led')!);
    row.prepend(mute);
    mute.addEventListener('click', () => {
      const list = spec.muted();
      spec.setMuted(list.includes(L) ? list.filter(x => x !== L) : [...list, L]);
      show();
      spec.changed();
    });
    let solo: HTMLButtonElement | undefined;
    if (spec.solo) {
      row.classList.add('solo');
      solo = document.createElement('button');
      solo.type = 'button';
      solo.className = 'o-solo';
      solo.textContent = 'S';
      solo.setAttribute('aria-label', `Solo ${name}`);
      solo.title = `Solo ${name}: hear it on its own`;
      row.appendChild(solo);
      solo.addEventListener('click', () => { spec.solo!.set(spec.solo!.get() === L ? null : L); show(); spec.changed(); });
    }
    rows[L] = { row, mute, solo };
  }
  show();
  return { sliders, refresh: () => { for (const L of spec.layers) sliders[L].refresh(); show(); } };
}
