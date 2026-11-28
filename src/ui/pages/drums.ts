// drums.ts — the SOUND page on a drum track.
//
//   [ 4 × 4 pads            ] [ BOOM KICK        PAD 1 ]
//   [ tap = hear it and     ] [ Pitch    ──────●────── ]
//   [ pick it for editing   ] [ Length   ──────●────── ]
//   [                       ] [ Volume   ──────●────── ]
//
// The three sliders change only the selected pad. A small dot on a pad means
// you've changed it from how the kit made it.

import { slider, tile, type Control } from '../controls';
import { esc, h } from '../dom';
import { DRUM_NOTE, PAD_COUNT } from '../../audio/kits';
import { TWEAK_DEFAULT, lengthMult, type KitStore, type PadTweak } from '../../audio/kit-store';
import type { NoteSink } from '../keybed';

export interface DrumPage {
  el: HTMLElement;
  controls: Control[];
  /** Light the pads that are sounding (their notes). */
  lights(sounding: Set<number>): void;
}

const fmtLen = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`);
const changed = (t: PadTweak) => t.pitch !== TWEAK_DEFAULT.pitch || t.length !== TWEAK_DEFAULT.length || t.volume !== TWEAK_DEFAULT.volume;

/** `kit` returns the selected track's kit (the page follows track changes). */
export function drumPage(kit: () => KitStore, sink: NoteSink): DrumPage {
  let sel = 0;
  const controls: Control[] = [];
  const tw = () => kit().s.tweaks[sel];
  const def = () => kit().kit.pads[sel];

  // --- the pads ---
  const grid = h('div', 'drum-grid');
  const pads: HTMLButtonElement[] = [];
  for (let i = 0; i < PAD_COUNT; i++) {
    const b = h('button', 'dpad', `<span class="dp-num">${i + 1}</span><span class="dp-name"></span><i class="dp-dot"></i>`);
    b.type = 'button';
    const src = (e: PointerEvent) => `dp:${e.pointerId}`;
    b.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      sel = i;
      refresh();
      sink.on(DRUM_NOTE + i, 0.85, src(e));
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) b.addEventListener(type, e => sink.off(DRUM_NOTE + i, src(e)));
    b.addEventListener('contextmenu', e => e.preventDefault());
    grid.appendChild(b);
    pads.push(b);
  }

  // --- the selected pad's settings ---
  const head = h('div', 'drum-head');
  const fmtPitch = () => `${tw().pitch > 0 ? '+' : ''}${tw().pitch} st`;
  const fmtLength = () => fmtLen(def().decay * lengthMult(tw()));
  const fmtVolume = () => `${Math.round(tw().volume * 100)}%`;
  const pitch = slider({
    label: 'Pitch',
    get: () => (tw().pitch + 12) / 24,
    set: n => kit().set(sel, 'pitch', n * 24 - 12),
    format: fmtPitch,
    reset: () => kit().set(sel, 'pitch', TWEAK_DEFAULT.pitch),
  });
  const length = slider({
    label: 'Length',
    get: () => tw().length,
    set: n => kit().set(sel, 'length', n),
    format: fmtLength,
    reset: () => kit().set(sel, 'length', TWEAK_DEFAULT.length),
  });
  const volume = slider({
    label: 'Volume',
    get: () => tw().volume,
    set: n => kit().set(sel, 'volume', n),
    format: fmtVolume,
    reset: () => kit().set(sel, 'volume', TWEAK_DEFAULT.volume),
  });
  const tiles = [tile('Pitch', fmtPitch, pitch.el), tile('Length', fmtLength, length.el), tile('Volume', fmtVolume, volume.el)];
  const side = h('div', 'drum-side tiles');
  side.append(head, ...tiles.map(t => t.el));

  function refresh(): void {
    const k = kit();
    pads.forEach((b, i) => {
      const name = k.kit.pads[i]?.name ?? '';
      const n = b.querySelector('.dp-name')!;
      if (n.textContent !== name) n.textContent = name;
      b.classList.toggle('sel', i === sel);
      b.classList.toggle('changed', changed(k.s.tweaks[i]));
    });
    const html = `<b>${esc(def().name)}</b><small>PAD ${sel + 1}</small>`;
    if (head.innerHTML !== html) head.innerHTML = html;
    for (const c of [pitch, length, volume, ...tiles]) c.update();
  }
  controls.push({ el: grid, update: refresh });

  const el = h('div', 'drum-page');
  el.append(grid, side);
  return {
    el,
    controls,
    lights(sounding) { pads.forEach((b, i) => b.classList.toggle('lit', sounding.has(DRUM_NOTE + i))); },
  };
}
