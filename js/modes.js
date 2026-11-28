// modes.js — what the 5 knobs do in each mode.
//
// knobMap() returns 5 slots. A slot is either
//   { param: 'cutoff' }                 → the knob turns that parameter
//   { action: 'save', label: 'SAVE' }   → the knob is a button-like action
//   null                                → nothing on this knob
// The second list in each mode is the SHIFT layer (hold or latch the panel's
// Shift button). ENV and LFO slots depend on which envelope / LFO is selected.

export const MODES = ['play', 'synth', 'filter', 'env', 'lfo', 'fx', 'arp', 'preset'];
export const MODE_LABELS = {
  play: 'PLAY', synth: 'SYNTH', filter: 'FILTER', env: 'ENV',
  lfo: 'LFO', fx: 'FX', arp: 'ARP', preset: 'PRESET',
};

// The panel colour each mode uses for its glow (keys, screen accents).
export const MODE_ACCENT = {
  play: 'orange', synth: 'mustard', filter: 'avocado', env: 'rose',
  lfo: 'teal', fx: 'orange', arp: 'mustard', preset: 'rose',
};

const P = id => ({ param: id });
const A = (action, label) => ({ action, label });

export function knobMap(mode, p, shift) {
  switch (mode) {
    case 'synth':
      return shift
        ? [P('osc1Oct'), P('osc2Oct'), P('osc2Semi'), P('pulseWidth'), P('noise')]
        : [P('osc1Shape'), P('osc2Shape'), P('detune'), P('oscMix'), P('sub')];
    case 'filter':
      return shift
        ? [P('keyTrack'), P('velFilter'), null, null, null]
        : [P('cutoff'), P('resonance'), P('filterEnv'), P('drive'), P('filterType')];
    case 'env': {
      const e = p.envSel === 0 ? 'amp' : 'filt';
      return shift
        ? [P('velAmp'), P('velFilter'), null, null, P('envSel')]
        : [P(e + 'A'), P(e + 'D'), P(e + 'S'), P(e + 'R'), P('envSel')];
    }
    case 'lfo': {
      const n = p.lfoSel + 1;
      return shift
        ? [P(`lfo${n}Sync`), null, null, null, P('lfoSel')]
        : [P(p[`lfo${n}Sync`] ? `lfo${n}Div` : `lfo${n}Rate`), P(`lfo${n}Depth`),
           P(`lfo${n}Shape`), P(`lfo${n}Target`), P('lfoSel')];
    }
    case 'fx':
      return shift
        ? [P('chorusRate'), P('delaySync'), P('delayMix'), P('reverbSize'), null]
        : [P('tape'), P('chorus'), P(p.delaySync ? 'delayDiv' : 'delayTime'), P('delayFb'), P('reverb')];
    case 'arp':
      return shift
        ? [P('arpLatch'), null, null, null, null]
        : [P('arpMode'), P('arpRate'), P('arpOct'), P('arpGate'), P('bpm')];
    case 'preset':
      return shift
        ? [A('random', 'RANDOM'), A('undo', 'UNDO'), A('redo', 'REDO'), A('import', 'IMPORT'), A('export', 'EXPORT')]
        : [A('browse', 'BROWSE'), A('category', 'CATEG'), A('save', 'SAVE'), A('rename', 'RENAME'), A('delete', 'DELETE')];
    case 'play':
    default:
      return shift
        ? [P('glide'), P('drift'), P('voiceMode'), P('lfo1Depth'), P('delayMix')]
        : [P('cutoff'), P('resonance'), P('ampA'), P('ampR'), P('volume')];
  }
}
