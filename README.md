# ORBIT-29

A future-retro synthesizer and groovebox that runs in the browser. It's a
matte off-white instrument with a touchscreen, a separate XY oscilloscope,
five knobs, a 29-key keybed or 16 pads, an arpeggiator and 8 loop tracks.
Play it with a finger, the computer keyboard, a mouse or a USB MIDI keyboard.

Plain HTML, CSS and JavaScript modules with no build step, so it runs as-is on
GitHub Pages.

## Run it locally

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Flip the **POWER** switch (top-right corner) first. Browsers only start audio
after a click or tap.

## The panel

- **Main screen** (left)
  - **Top bar:** tracks **T1–T8** (tap to select; a dot means it has notes),
    the sound name (tap for the Sounds / Songs library), the bar position
    while playing (e.g. `2.3`), the **BPM** (tap for tempo, tap tempo,
    metronome and count-in) and the gear (Settings).
  - **Tabs:**
    - **SOUND:** two oscillators (wave, octave, fine), mix, thickness,
      glide, sub, noise, poly / mono / legato
    - **SHAPE:** drag the envelope's handles, or use the A/D/S/R sliders;
      switch between Volume and Filter
    - **MOVE:** two LFOs (shape, target, speed with sync, amount)
    - **ARP:** pattern (Up, Down, Up-Down, Random, As played, Chord), rate,
      octaves, gate, swing, and step lights
    - **FX:** drive, chorus, delay (time, feedback, mix) and reverb (size,
      mix), each with on/off
    - **TRACK:** instrument, mute, solo, volume, the pads' scale and root,
      loop length (1–16 bars), quantise, and a **Pattern** grid (tap a step
      to add or remove a note, Undo pass, Clear)
  - Sliders: drag or tap to jump, a bubble shows the value, double-tap
    resets. Swipe sideways between pages.
- **Scope screen** (right): tap it to cycle **XY · Wave · Spectrum · Off**.
- **Knobs:** FILTER · RESO · SPACE (reverb + delay) · DRIVE · VOLUME
  (master). They act on the selected track. Turning one shows its value on
  the main screen for a second. Long-press (or right-click) a knob for
  **MIDI Learn** or **Assign** (give it a different job).
- **Button strip:**
  - **OCT − / OCT +**, **HOLD** (sustain; with the arp on it latches the
    notes) and **ARP**
  - **KEYS | PADS** switches the bottom between the keybed and 16 pads
  - **REC** (count-in, then records into the selected track), **PLAY /
    STOP** and **METRO**
  - **BEND** and **MOD** strips
- **Pads:** on a drum track each pad is a drum sound. On a synth track they
  play the track's scale. Hit nearer the top for louder.

## Making a loop

1. Select a track (T1–T8). Load a sound or a drum kit from the sound name.
   Kits are under **KITS**: 808, Tight and Lo-fi.
2. On **TRACK**, pick the loop length and quantise.
3. Press **REC**. One bar of count-in clicks, then play. When the loop comes
   round it keeps playing and keeps recording, so each pass adds more
   (overdub). **Undo pass** takes back the last pass.
4. Press **REC** again to stop recording, then pick another track and record
   that too. Loops of different lengths stay locked to the bar. They keep
   playing while you change tabs, tracks, sounds or KEYS/PADS.
5. **Songs** (in the library): Save, load, New, Export / Import as JSON,
   and **Record WAV** of the output. Your work is also kept automatically
   in the browser.

## Computer keyboard

| Keys | What they do |
| --- | --- |
| `Z S X D C V G B H N J M , L . ; /` | lower 17 keys (on a drum track: the 16 sounds) |
| `Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P` | upper 17 keys |
| `←` `→` / `↑` `↓` | octave / velocity |
| `Space` | hold |
| `Enter` | play / stop |
| `Tab`, `Shift` + `1`–`6` | change page |
| `Ctrl/⌘ + Z`, `Ctrl/⌘ + Shift + Z` | undo / redo (sound changes) |
| `Esc` | close / cancel; otherwise all notes off |

**MIDI** works in Chrome and Edge, and in Firefox once you allow it. Notes go
to the selected track; drum pads that send notes 36–51 play the 16 sounds.
Safari and iPad have no Web MIDI, but touch and the computer keyboard still
work.

## How it fits together

```
keys / pads / keyboard / MIDI → note router → arp → live port → selected track
sequencer (audio-clock look-ahead) → every track's instrument
each track: synth engine or drum machine → its own effects → track gain
all tracks → core mix → master volume → limiter → speakers, scope, WAV
```

```
js/main.js              wiring (live port, pills, power, frame loop)
js/audio/core.js        shared: context, master, limiter, scope taps, clock, metronome
js/audio/engine.js      one synth instrument (voices, LFOs, effects)
js/audio/drums.js       synthesised drum kits (808, Tight, Lo-fi)
js/audio/arp.js         the arpeggiator (patterns, rate, octaves, gate, swing)
js/seq/session.js       the 8 tracks, their sounds, mute/solo, save/restore
js/seq/sequencer.js     play / record / overdub / quantise / undo / metronome
js/screen/scope.js      the oscilloscope (XY, wave, spectrum) and boot trace
js/ui/screen-ui.js      main screen: top bar, pages, library, settings
js/ui/controls.js       the screen's controls (one style each)
js/ui/arp-page.js, track-page.js, songs-view.js, tracks-bar.js, pads.js …
css/style.css           the whole look; a fluid grid that fills the window
```

The audio and sequencer files are commented to explain what each part does
and why.
