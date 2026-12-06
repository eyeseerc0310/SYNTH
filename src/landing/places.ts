// places.ts — the places you can go from the front page, one card each.
// Adding a place is one more entry here (and its picture). A place that
// isn't open yet shows fog (each its own tint) and "COMING SOON": it can be
// focused and read out, says it's unavailable, and only wobbles when pressed.

import type { Tint } from './fog';
import { CORNER, STUD, corner, flipX, flipY, turn } from '../shared/ornaments';

export interface Place {
  id: string;
  name: string;                 // on the card's label
  says: string;                 // what a screen reader hears
  href?: string;                // where it opens (none: coming soon)
  picture: 'reef' | 'forest' | 'desk' | 'fog';
  tint?: Tint;                  // the fog's colour
}

export const PLACES: Place[] = [
  { id: 'shallows', name: 'SHALLOWS', says: 'SHALLOWS: a living reef with its own sound. Open.', href: './ocean.html', picture: 'reef' },
  { id: 'undergrowth', name: 'UNDERGROWTH', says: 'UNDERGROWTH: a forest floor with its own beat. Open.', href: './undergrowth.html', picture: 'forest' },
  { id: 'homebase', name: 'HOMEBASE', says: 'HOMEBASE: a desk studio with a groovebox, a synth and pedals to patch. Open.', href: './homebase.html', picture: 'desk' },
];

/** The cards, as real buttons. Each has a frame (the picture) and a label. */
export function buildCards(into: HTMLElement): { place: Place; card: HTMLButtonElement; canvas: HTMLCanvasElement }[] {
  return PLACES.map((place, i) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `l-card${place.href ? '' : ' soon'}`;
    card.dataset.place = place.id;
    card.style.setProperty('--i', String(i));
    card.setAttribute('aria-label', place.says);
    if (!place.href) card.setAttribute('aria-disabled', 'true');
    const lift = document.createElement('span');
    lift.className = 'l-lift';
    const frame = document.createElement('span');
    frame.className = 'l-frame';
    const canvas = document.createElement('canvas');
    canvas.className = 'l-pic';
    canvas.setAttribute('aria-hidden', 'true');
    frame.append(canvas);
    if (!place.href) {
      const soon = document.createElement('span');
      soon.className = 'l-soon';
      soon.setAttribute('aria-hidden', 'true');
      soon.innerHTML = 'COMING<br>SOON';
      frame.append(soon);
    }
    const label = document.createElement('span');
    label.className = 'l-label';
    label.setAttribute('aria-hidden', 'true');
    label.textContent = place.name;
    // the four corner pieces (turned to each corner; grey on a place not open yet)
    const pieces: [string, string[]][] = [['tl', CORNER], ['tr', flipX(CORNER)], ['bl', flipY(CORNER)], ['br', turn(CORNER)]];
    lift.insertAdjacentHTML('beforeend', pieces.map(([c, rows]) => `<i class="l-corner ${c}" aria-hidden="true">${corner(rows, !place.href)}</i>`).join('') +
      `<i class="l-corner stud" aria-hidden="true">${corner(STUD, !place.href)}</i>`);
    lift.append(frame, label);
    card.append(lift);
    into.append(card);
    return { place, card, canvas };
  });
}
