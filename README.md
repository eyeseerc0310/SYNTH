# ORBIT-29

A small future-retro synthesizer that runs in the browser: a matte off-white
instrument with a touchscreen, an XY oscilloscope, five knobs and a 29-key
keybed. Play it with the computer keyboard, a finger, a mouse, or a USB MIDI
keyboard.

Plain HTML, CSS and JavaScript modules with no build step, so it runs as-is on
GitHub Pages.

## Run it locally

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Press **POWER** first. Browsers only start audio after a click or tap.

## The panel

- **Screen:** touch it, or use a mouse. Five pages are listed along the
  bottom. Swipe left/right or tap a tab to move between them. The gear opens
  Settings.
  - **SOUND:** pick a wave for each oscillator, switch *Sub* and *Noise* on
    or off, and set *Mix* and *Thickness*.
  - **SHAPE:** drag the three handles of the envelope (*Fade in*, *Fall* /
    *Hold*, *Fade out*). Switch between the *Volume* and *Filter* envelopes.
  - **MOVE:** *Wobble* (target, speed, amount) or *Arp* (on/off, pattern,
    speed).
  - **FX:** *Chorus*, *Delay* and *Reverb*, each with an on/off switch and
    an amount.
  - **PRESETS:** tap to load, drag to scroll, *Save*, *Random*, *Undo*.
    Long-press a sound to rename or delete it.
- **Sliders:** drag anywhere on them or tap to jump. A bubble shows the value
  while you drag. Double-tap resets.
- **Knobs:** each does one job. By default these are FILTER, RESO, SPACE
  (reverb + delay), DRIVE and VOLUME. Turning one shows its value on the
  screen for a second. Drag up/down or scroll; hold Shift for fine steps;
  double-click resets. **Long-press** (or right-click) a knob for **MIDI
  Learn** or **Assign** (give it a different job). Assignments are saved.
- **Pills:** POWER, OCT −, OCT +, HOLD, REC. Shift + POWER opens Settings.
  Right-click a pill for MIDI Learn.
- **BEND / MOD strips:** drag sideways. Bend springs back to the centre.

## Computer keyboard

| Keys | What they do |
| --- | --- |
| `Z S X D C V G B H N J M , L . ; /` | lower 17 keys (C–E) |
| `Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P` | upper 17 keys (C–E, an octave up; overlaps in the middle) |
| `←` `→` | octave down / up |
| `↑` `↓` | velocity up / down |
| `Space` | hold on/off |
| `Tab` / `Shift+Tab` | next / previous screen page |
| `Shift` + `1`–`5` | jump to a page |
| `Ctrl/⌘ + Z`, `Ctrl/⌘ + Shift + Z` | undo / redo |
| `Esc` | close / cancel; otherwise all notes off |

**MIDI** works in Chrome and Edge, and in Firefox once you allow it. Safari
and iPad have no Web MIDI, but touch and the computer keyboard still work.

## The XY scope

The left channel moves the beam sideways and the right channel moves it up
and down, like vintage lab gear. The synth's dry sound is the same in both
channels, which on a true XY scope is just a diagonal line. So Y reads the
right channel a quarter-cycle later than X (of the lowest note playing). A
pure tone then draws a circle, richer waves draw loops, chords and detune
make the figure twist, and silence is a dot in the middle. Chorus and reverb
make the channels really differ, and that shows up too.

In Settings you can switch the scope to a plain waveform line, or off.
Performance mode uses a shorter trail and lower resolution. If your system
asks for reduced motion, the scope shows still frames with no trail.

## Change the name

Edit `DEVICE_NAME` in `js/config.js`. The scope traces it when the synth
boots.

## How the code is laid out

```
index.html             the device's markup
css/style.css          the whole look (drawn at 900×740, scaled to fit)
js/main.js             builds everything and wires it together
js/config.js           name, serial line, keybed range
js/params.js           every sound parameter: range, default, display format
js/knobfuncs.js        the jobs a knob can have (FILTER, SPACE, …)
js/store.js            parameter values + undo/redo
js/presets.js          built-in and user presets, import/export
js/settings.js         saved settings (MIDI, scope style, knob jobs …)
js/audio/              the sound engine (voices, envelopes, LFOs, effects, arp, recorder)
js/input/              notes (hold, arp, stuck-note safety), computer keyboard, MIDI
js/screen/scope.js     the XY oscilloscope and boot animation
js/screen/vecfont.js   the single-stroke font the boot traces
js/ui/screen-ui.js     the touchscreen pages, tabs, settings, overlays
js/ui/controls.js      touch controls: slider, toggle, choice, drag-to-scroll
js/ui/envgraph.js      the envelope graph with draggable handles
js/ui/sheet.js         small dialogs inside the screen
js/ui/knobs.js, knob.js   the five knobs and their menu
js/ui/keybed.js, strip.js the keys and the touch strips
```

The audio files are commented to explain what each part does and why.
