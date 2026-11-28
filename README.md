# ORBIT-29

A small 70s retro-future synthesizer that runs in the browser. It has a cream
panel, five coloured knobs, a glowing screen and a 29-key keybed. Play it with
the computer keyboard, the mouse or touch, or a USB MIDI keyboard.

Plain HTML, CSS and JavaScript modules with no build step, so it runs as-is on
GitHub Pages.

## Run it locally

Any static server works (the browser won't load modules from `file://`):

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Press **POWER** first. Browsers only start audio after a click.

## Playing

| Keys | What they do |
| --- | --- |
| `Z S X D C V G B H N J M , L . ; /` | lower 17 keys (C–E) |
| `Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P` | upper 17 keys (C–E, an octave up; overlaps in the middle) |
| `←` `→` | octave down / up |
| `↑` `↓` | velocity up / down |
| `Space` | hold (sustain) on/off |
| `Tab` / `Shift+Tab` | next / previous mode |
| `Shift` + `1`–`8` | jump to a mode |
| `Ctrl/⌘ + Z`, `Ctrl/⌘ + Shift + Z` | undo / redo |
| `Esc` | close / cancel; otherwise all notes off |

**Knobs:** drag up/down or scroll. Hold `Shift` for fine steps. Double-click
resets a knob. Right-click (or long-press) starts **MIDI Learn**: move a
control on your MIDI device and it's mapped. Buttons can be learned the same
way.

**SHIFT button:** tap to latch the second knob layer, or hold it while you
turn a knob.

**Settings:** the gear on the screen, or Shift + POWER. They cover the MIDI
input and channel, pitch-bend range, the letters on the keys, and a
performance mode for slower computers such as a Raspberry Pi.

**MIDI** works in Chrome and Edge, and in Firefox once you allow it. Safari
and iPad have no Web MIDI, but the computer keyboard and touch still work.

## What the knobs do

| Mode | 1 | 2 | 3 | 4 | 5 | Shift layer |
| --- | --- | --- | --- | --- | --- | --- |
| PLAY | Cutoff | Resonance | Attack | Release | Volume | Glide · Drift · Poly/Mono/Legato · LFO 1 depth · Delay mix |
| SYNTH | Osc 1 shape | Osc 2 shape | Detune | Osc mix | Sub | Osc 1 oct · Osc 2 oct · Osc 2 semi · Pulse width · Noise |
| FILTER | Cutoff | Resonance | Env amount | Drive | LP/HP/BP | Key tracking · Velocity → filter |
| ENV | Attack | Decay | Sustain | Release | Amp/Filter | Velocity → amp · Velocity → filter |
| LFO | Rate | Depth | Shape | Target | LFO 1/2 | Free / BPM sync |
| FX | Tape drive | Chorus | Delay time | Delay feedback | Reverb | Chorus rate · Delay sync · Delay mix · Reverb size |
| ARP | Mode | Rate | Octaves | Gate | BPM | Latch |
| PRESET | Browse | Category | Save | Rename | Delete | Random · Undo · Redo · Import · Export |

In PRESET mode, *click* knobs 3–5 to save, rename or delete. Delete asks you
to press again to confirm. Delay feedback at 0 turns the delay off.

## Change the name

Edit `DEVICE_NAME` in `js/config.js`. It's used on the badge, the boot screen
and file names. The same file holds the palette, the lowest note of the
keybed and the voice count.

## How the code is laid out

```
index.html            the device's markup
css/style.css         the whole look (drawn at 1120×600, scaled to fit)
js/main.js            builds everything and wires it together
js/config.js          name, palette, keybed range
js/params.js          every sound parameter: range, default, display format
js/modes.js           what the 5 knobs control in each mode
js/store.js           parameter values + undo/redo
js/presets.js         built-in and user presets, import/export
js/settings.js        saved settings
js/audio/
  engine.js           voices, modulation buses, master chain, clock
  voice.js            one note: oscillators → drive → filter → amp
  envelope.js         ADSR on AudioParams
  lfo.js              the two LFOs
  effects.js          tape saturation, chorus, tape delay, reverb
  arp.js              arpeggiator
  dsp.js              pulse waves, curves, noise, reverb impulse
  recorder.js (+ recorder-worklet.js)   WAV recording
js/input/
  notes.js            every note goes through here (hold, arp, stuck-note safety)
  keyboard.js         computer keyboard
  midi.js             Web MIDI + MIDI Learn
js/ui/                knob, keybed, touch strips, buttons/panel, settings sheet
js/screen/
  screen.js           the display: strip, ripples, messages, scanlines
  modes/*.js          one file per screen visual
```

The audio files are commented to explain what each part does and why.
`engine.js` and `voice.js` are a good place to start.
