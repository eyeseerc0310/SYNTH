// tracks-bar.js — T1–T8 in the main screen's top bar.
//
// Tap a track to select it (that's what the keys and pads play, and what REC
// records into). A small dot means the track has notes; a dimmed number means
// it's muted; the number flashes when the loop plays a note on it.

import { h } from './controls.js';

export class TracksBar {
  constructor(el, { session }) {
    this.session = session;
    this.buttons = session.tracks.map((_, i) => {
      const b = h('button', 'tb', `<span>${i + 1}</span><i></i>`);
      b.type = 'button';
      b.setAttribute('aria-label', `Track ${i + 1}`);
      b.addEventListener('click', () => session.select(i));
      el.appendChild(b);
      return b;
    });
    session.addEventListener('change', () => this.render());
    session.addEventListener('select', () => this.render());
    this.render();
  }

  render() {
    const s = this.session;
    this.buttons.forEach((b, i) => {
      const t = s.tracks[i];
      b.classList.toggle('on', i === s.sel);
      b.classList.toggle('has', t.events.length > 0);
      b.classList.toggle('muted', !s.audible(t));
      b.classList.toggle('drums', t.kind === 'drums');
      b.title = `Track ${i + 1}: ${t.preset?.name ?? ''}`;
    });
  }

  /** Every frame: flash tracks the loop is playing. */
  frame(now) {
    this.session.tracks.forEach((t, i) => {
      const hot = t.lastHit && now >= t.lastHit && now - t.lastHit < 0.1;
      this.buttons[i].classList.toggle('hit', !!hot);
    });
  }
}
