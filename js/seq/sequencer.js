// sequencer.js — the looper: plays, records and keeps 8 tracks in time.
//
// Time is counted in beats from the moment PLAY started (beat 0). Each
// track loops on its own length (1–16 bars × 4 beats), but every loop starts
// at beat 0, so tracks of different lengths stay locked to the bar.
//
// Scheduling uses the audio clock, never setTimeout: every 25 ms the core's
// clock asks "what happens in the next ~120 ms?", and each note is handed to
// its instrument with an exact start (and stop) time. That keeps loops tight
// even when the page is busy.
//
// Recording: notes you play on the selected track (keys, pads, MIDI, the
// arpeggiator) are written into its loop at the beat they happened, rounded
// to the quantise grid if one is set. Recording continues on every pass
// (overdub). Each pass is remembered, so UNDO takes the last one away.
// A note recorded in this pass isn't also played back in this pass (you
// already heard it), only from the next one on.

const GRID = [0, 0.5, 0.25]; // quantise: off, 1/8, 1/16 (in beats)

const same = (a, b) => a.length === b.length && a.every((e, i) => e.t === b[i].t && e.note === b[i].note && e.dur === b[i].dur);

export class Sequencer extends EventTarget {
  constructor(core, session) {
    super();
    this.core = core;
    this.session = session;
    this.playing = false;
    this.recording = false;
    this.t0 = 0;            // audio time of beat 0
    this.from = 0;          // scheduled up to this beat
    this.open = new Map();  // note → event being recorded (waiting for its note-off)
    this.recPass = -1;
    this.bpm = session.bpm;   // the tempo the clock is running at
    core.clockFns.add((now, ahead) => this.tick(now, ahead));
    session.addEventListener('bpm', () => this.tempoChanged());
  }

  get spb() { return 60 / this.bpm; }
  beatAt(t) { return (t - this.t0) / this.spb; }
  timeAt(b) { return this.t0 + b * this.spb; }
  get beat() { return this.playing ? this.beatAt(this.core.now) : 0; }
  get countingIn() { return this.playing && this.beat < 0; }

  // ---------- transport ----------

  play({ countIn = false } = {}) {
    if (this.playing) return;
    const lead = countIn ? 4 : 0;          // one bar of clicks first
    // a fresh start: notes recorded in an earlier run play from pass 0 again
    for (const t of this.session.tracks) for (const e of t.events) delete e.recK;
    this.t0 = this.core.now + 0.06 + lead * this.spb;
    this.from = -lead;
    this.playing = true;
    this.emit();
  }

  stop() {
    if (!this.playing) return;
    if (this.recording) this.stopRecording();
    this.playing = false;
    for (const t of this.session.tracks) t.inst?.panic();
    this.emit();
  }

  toggle() { this.playing ? this.stop() : this.play(); }

  /** REC: start (with a count-in if stopped), or stop recording. */
  rec() {
    if (this.recording) { this.stopRecording(); return; }
    const track = this.session.selected;
    this.recTrack = track;
    this.snapshot(track);
    this.recPass = -1;
    this.recording = true;
    if (!this.playing) this.play({ countIn: this.session.countIn });
    this.emit();
  }

  stopRecording() {
    const now = this.core.now;
    for (const note of [...this.open.keys()]) this.captureOff(this.session.sel, note, now);
    this.recording = false;
    this.recTrack = null;
    this.emit();
  }

  tempoChanged() {
    // keep the current beat where it is; only the speed changes
    const now = this.core.now;
    const b = this.beatAt(now);   // measured at the old tempo
    this.bpm = this.session.bpm;
    if (this.playing) this.t0 = now - b * this.spb;
  }

  // ---------- scheduling ----------

  tick(now, ahead) {
    if (!this.playing) return;
    const to = this.beatAt(now + ahead);
    const from = this.from;
    if (to <= from) return;
    const s = this.session;

    // metronome (always during the count-in)
    for (let b = Math.ceil(from); b < to; b++) {
      if (b < 0 || s.metro) this.core.click(this.timeAt(b), ((b % 4) + 4) % 4 === 0);
    }

    // a new pass of the track being recorded: remember it for UNDO
    if (this.recording && this.recTrack) {
      const len = this.recTrack.bars * 4;
      const pass = Math.floor(Math.max(0, to) / len);
      if (this.recPass === -1) this.recPass = Math.floor(Math.max(0, from) / len);
      else if (pass > this.recPass) { this.snapshot(this.recTrack); this.recPass = pass; }
    }

    for (const t of s.tracks) {
      if (!t.inst || !t.events.length || !s.audible(t)) continue;
      const len = t.bars * 4;
      const k0 = Math.floor(Math.max(0, from) / len);
      const k1 = Math.floor(Math.max(0, to) / len);
      for (let k = k0; k <= k1; k++) {
        for (const e of t.events) {
          const b = k * len + e.t;
          if (b < from || b >= to || b < 0) continue;
          if (e.recK === k) continue; // recorded during this very pass
          const at = this.timeAt(b);
          t.inst.noteOn(e.note, e.vel, at);
          t.inst.noteOff(e.note, this.timeAt(b + e.dur));
          t.lastHit = at;
        }
      }
    }
    this.from = to;
  }

  // ---------- recording (called for every live note on the selected track) ----------

  captureOn(trackIdx, note, vel, t) {
    if (!this.recording || !this.playing || this.session.tracks[trackIdx] !== this.recTrack) return;
    const track = this.recTrack;
    let b = this.beatAt(t);
    if (b < -0.25) return;       // played during the count-in: not recorded
    b = Math.max(0, b);
    const q = GRID[this.session.quantise];
    const qb = q ? Math.round(b / q) * q : b;
    const len = track.bars * 4;
    const e = { t: ((qb % len) + len) % len, note, vel, dur: len * 0.99, recK: Math.floor(qb / len), startBeat: b };
    if (this.open.has(note)) this.captureOff(trackIdx, note, t);
    track.events.push(e);
    this.open.set(note, e);
    this.session.changed();
    this.emit('notes');
  }

  captureOff(trackIdx, note, t) {
    const e = this.open.get(note);
    if (!e) return;
    this.open.delete(note);
    const len = this.recTrack ? this.recTrack.bars * 4 : 4;
    const q = GRID[this.session.quantise];
    let dur = this.beatAt(t) - e.startBeat;
    if (q) dur = Math.max(q * 0.5, dur);
    e.dur = Math.min(len - 0.01, Math.max(0.03, dur));
    delete e.startBeat;
    this.session.changed();
  }

  // ---------- undo, clear, step editing ----------

  snapshot(track) {
    const last = track.passes.at(-1);
    if (last && same(last, track.events)) return; // nothing new since the last one
    track.passes.push(track.events.map(e => ({ ...e })));
    if (track.passes.length > 30) track.passes.shift();
  }

  /** Take back the last recording pass on a track (skipping passes that added nothing). */
  undoPass(track = this.session.selected) {
    while (track.passes.length && same(track.passes.at(-1), track.events)) track.passes.pop();
    if (!track.passes.length) return false;
    for (const t of this.session.tracks) if (t === track) t.inst?.panic();
    track.events = track.passes.pop();
    this.open.clear();
    if (this.recording && track === this.recTrack) this.recPass = Math.floor(Math.max(0, this.beat) / (track.bars * 4));
    this.session.changed();
    this.emit('notes');
    return true;
  }

  clear(track = this.session.selected) {
    if (!track.events.length) return;
    this.snapshot(track);
    track.events = [];
    track.inst?.panic();
    this.session.changed();
    this.emit('notes');
  }

  /** Step editing: add or remove a note starting in [beat, beat + step). */
  toggleStep(track, beat, step, note, vel = 0.8) {
    const hit = track.events.findIndex(e => e.note === note && e.t >= beat - 1e-6 && e.t < beat + step - 1e-6);
    if (hit >= 0) track.events.splice(hit, 1);
    else track.events.push({ t: beat, note, vel, dur: step * (track.kind === 'drums' ? 0.5 : 0.95) });
    this.session.changed();
    this.emit('notes');
    return hit < 0;
  }

  /** "bar.beat" of a track's loop, e.g. 2.3 (or the count-in). */
  position(track = this.session.selected) {
    if (!this.playing) return '';
    const b = this.beat;
    if (b < 0) return `-${Math.min(4, Math.ceil(-b))}`;
    const len = track.bars * 4;
    const inLoop = b % len;
    return `${Math.floor(inLoop / 4) + 1}.${Math.floor(inLoop % 4) + 1}`;
  }

  emit(what = 'state') { this.dispatchEvent(new CustomEvent('change', { detail: what })); }
}
