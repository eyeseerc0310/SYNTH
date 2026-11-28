// strip.ts — the slim strip between the screen and the keys:
//   ⏻  ▶ PLAY  ● REC        OCT −  OCT +        KEYS | GROOVE

import { button, h } from './dom';
import { ICONS } from './icons';
import { app, type Mode } from '../state';

export interface StripActions {
  power(): void;
  play(): void;
  rec(): void;
  octave(step: number): void;
  mode(m: Mode): void;
}

export class Strip {
  readonly power: HTMLButtonElement;
  readonly play: HTMLButtonElement;
  readonly rec: HTMLButtonElement;
  readonly octDown: HTMLButtonElement;
  readonly octUp: HTMLButtonElement;
  private modeButtons: HTMLButtonElement[];

  constructor(root: HTMLElement, act: StripActions) {
    const pill = (html: string, fn: () => void, label: string, extra = '') =>
      button(`pill ${extra}`, `<span class="led"></span>${html}`, fn, label);
    this.power = button('pill power', ICONS.power, () => act.power(), 'Power');
    this.play = pill(`${ICONS.play}<span class="lbl">PLAY</span>`, () => act.play(), 'Play / stop');
    this.rec = pill(`${ICONS.rec}<span class="lbl">REC</span>`, () => act.rec(), 'Record');
    this.octDown = pill(`${ICONS.minus}<span class="lbl">OCT</span>`, () => act.octave(-1), 'Octave down', 'white');
    this.octUp = pill(`${ICONS.plus}<span class="lbl">OCT</span>`, () => act.octave(1), 'Octave up', 'white');
    const modes = h('div', 'modes');
    modes.setAttribute('role', 'radiogroup');
    this.modeButtons = (['keys', 'groove'] as Mode[]).map(m => {
      const b = button('', `${m === 'keys' ? ICONS.keys : ICONS.groove}<span class="lbl">${m.toUpperCase()}</span>`, () => act.mode(m), m === 'keys' ? 'Keys' : 'Groove');
      b.dataset.mode = m;
      b.setAttribute('role', 'radio');
      modes.appendChild(b);
      return b;
    });
    const transport = h('div', 'group');
    transport.append(this.power, this.play, this.rec);
    const oct = h('div', 'group');
    oct.append(this.octDown, this.octUp);
    root.append(transport, h('span', 'spacer'), oct, h('span', 'spacer'), modes);
    app.on(() => this.render());
    this.render();
  }

  render(): void {
    const s = app.state;
    this.power.classList.toggle('on', s.power);
    this.play.classList.toggle('on', s.playing);
    const playHtml = `<span class="led"></span>${s.playing ? ICONS.stop : ICONS.play}<span class="lbl">${s.playing ? 'STOP' : 'PLAY'}</span>`;
    if (this.play.innerHTML !== playHtml) this.play.innerHTML = playHtml;
    this.rec.classList.toggle('on', s.recording);
    this.octDown.classList.toggle('on', s.octave < 0);
    this.octUp.classList.toggle('on', s.octave > 0);
    for (const b of this.modeButtons) {
      const on = b.dataset.mode === s.mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
  }

  flash(b: HTMLElement): void {
    b.classList.add('pressed');
    setTimeout(() => b.classList.remove('pressed'), 120);
  }
}
