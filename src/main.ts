// main.ts — builds the app and wires the parts together.

import './styles/tokens.css';
import './styles/layout.css';
import './styles/panel.css';
import './styles/screen.css';

import { app } from './state';
import { h } from './ui/dom';
import { Screen } from './ui/screen';
import { Strip } from './ui/strip';
import { Keybed, type NoteSink } from './ui/keybed';
import { Groove } from './ui/groove';

const $ = (id: string) => document.getElementById(id)!;
const appEl = $('app');

// What the keys play into (the synth arrives in build step 2).
const held = new Set<number>();
const sink: NoteSink = {
  on: note => { held.add(note); },
  off: note => { held.delete(note); },
};

const base = () => 48 + app.state.octave * 12; // C3, shifted by octave

// ---------- screen ----------
const screen = new Screen($('screen'), {
  track: i => app.set('track', i),
  sound: () => screen.toast('Sounds arrive in build step 2'),
  bpm: () => screen.toast('Tempo arrives in build step 2'),
  mini: () => app.set('tab', 'scope'),
});
screen.setSound('Init', 'SYNTH');
screen.setBpm(110);
const soon = (title: string, text: string) => {
  const p = h('div');
  p.appendChild(h('div', 'soon', `<b>${title}</b><span>${text}</span>`));
  return p;
};
screen.addPage('sound', soon('SOUND', 'Synth controls arrive in build step 2.'));
screen.addPage('scope', soon('SCOPE', 'The oscilloscope arrives in build step 2.'));
screen.addPage('edit', soon('EDIT', 'Piano roll and drum grid arrive in build step 5.'));
screen.addPage('mix', soon('MIX', 'The mixer arrives in build step 6.'));
screen.addPage('settings', soon('SETTINGS', 'Settings arrive with the features they control.'));

// ---------- strip + bottom ----------
const keybed = new Keybed(sink, base);
const groove = new Groove(sink, base);
$('bottom').append(keybed.el, groove.el);

const strip = new Strip($('strip'), {
  power: () => app.set('power', !app.state.power),
  play: () => screen.toast('The sequencer arrives in build step 4'),
  rec: () => screen.toast('Recording arrives in build step 4'),
  octave: step => {
    app.set('octave', Math.max(-3, Math.min(3, app.state.octave + step)));
    strip.flash(step < 0 ? strip.octDown : strip.octUp);
  },
  mode: m => app.set('mode', m),
});

function render(): void {
  const s = app.state;
  appEl.classList.toggle('off', !s.power);
  appEl.classList.toggle('no-letters', !s.showLetters);
  keybed.el.hidden = s.mode !== 'keys';
  groove.el.hidden = s.mode !== 'groove';
  screen.trackButtons.forEach((b, i) => b.classList.toggle('on', i === s.track));
}
app.on(k => {
  if (k === 'octave') { keybed.label(); groove.label(); }
  render();
});
render();

// ---------- every frame ----------
const none = new Set<number>();
function frame(): void {
  requestAnimationFrame(frame);
  if (app.state.mode === 'keys') keybed.refresh(held, none);
  else groove.refresh(held, none);
}
requestAnimationFrame(frame);

// No pinch-zoom or page scroll while playing (iOS Safari ignores user-scalable=no).
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

Object.assign(window, { orbit: { app, screen, keybed, groove, strip } });
