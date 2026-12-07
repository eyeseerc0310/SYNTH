// sound.ts (room) — the room's sound, made with Web Audio (no audio files):
// a soft room tone and, in the day, a bird now and then through the window.
// Pointing at a place plays a little of it, as if from where it is: the sea
// (muffled, from the tank), birdsong and a breeze (the window), a soft beat
// from the desk's speakers. Nothing plays until the first click, tap or key;
// the mute button silences it (remembered with the front page's).

import { unlockAudio } from '../shared/audio';

const MUTE_KEY = 'ecosynth.muted';
type Spot = 'sea' | 'trees' | 'beat' | null;

export class RoomSound {
  muted = false;
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private sea!: GainNode;
  private trees!: GainNode;
  private beat!: GainNode;
  private swell!: GainNode;
  private level = 1;
  private now: Spot = null;
  private nextChirp = 0;
  private nextBirdsong = 0;
  private nextStep = 0;
  private stepN = 0;
  private steps: { t: number; k: number }[] = [];
  day = 1;

  constructor() {
    try { this.muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* storage blocked */ }
  }

  get started(): boolean { return !!this.ctx; }

  /** Start (from inside a click, tap or key press). */
  start(): void {
    if (this.ctx) { if (!this.muted) void this.ctx.resume(); return; }
    const ctx = (this.ctx = unlockAudio());
    const t = ctx.currentTime;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(ctx.destination);
    const noise = this.noise(ctx);
    // the room's tone: very low, very soft
    const tone = ctx.createBufferSource();
    tone.buffer = noise; tone.loop = true;
    const tlp = ctx.createBiquadFilter();
    tlp.type = 'lowpass'; tlp.frequency.value = 160;
    const tg = ctx.createGain();
    tg.gain.value = 0.18;
    tone.connect(tlp).connect(tg).connect(this.out);
    tone.start(t);
    // the sea, from the tank: noise through a low filter, swelling and falling
    const sea = ctx.createBufferSource();
    sea.buffer = noise; sea.loop = true; sea.loopStart = 1.3; sea.playbackRate.value = 0.9;
    const slp = ctx.createBiquadFilter();
    slp.type = 'lowpass'; slp.frequency.value = 520; slp.Q.value = 0.4;
    this.swell = ctx.createGain();
    this.swell.gain.value = 0.5;
    this.sea = ctx.createGain();
    this.sea.gain.value = 0;
    const pl = ctx.createStereoPanner();
    pl.pan.value = -0.45;
    sea.connect(slp).connect(this.swell).connect(this.sea).connect(pl).connect(this.out);
    sea.start(t);
    // the window: a breeze (the birds are notes, added as they sing)
    const br = ctx.createBufferSource();
    br.buffer = noise; br.loop = true; br.loopStart = 2.7;
    const bbp = ctx.createBiquadFilter();
    bbp.type = 'bandpass'; bbp.frequency.value = 900; bbp.Q.value = 0.5;
    this.trees = ctx.createGain();
    this.trees.gain.value = 0;
    const pt = ctx.createStereoPanner();
    pt.pan.value = 0.25;
    const bg = ctx.createGain();
    bg.gain.value = 0.35;
    br.connect(bbp).connect(bg).connect(this.trees).connect(pt).connect(this.out);
    br.start(t);
    // the desk's speakers (the beat's notes are added as they come)
    this.beat = ctx.createGain();
    this.beat.gain.value = 0;
    const dlp = ctx.createBiquadFilter();
    dlp.type = 'lowpass'; dlp.frequency.value = 2400;
    const pd = ctx.createStereoPanner();
    pd.pan.value = 0.4;
    this.beat.connect(dlp).connect(pd).connect(this.out);
    this.out.gain.setTargetAtTime(this.muted ? 0 : 0.6 * this.level, t + 0.05, 1.2);
    this.nextChirp = t + 4 + Math.random() * 6;
  }

  /** Soft noise (a few seconds, looping smoothly). */
  private noise(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 5, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; d[i] = last * 3.4; }
    for (let i = 0; i < 2000; i++) { const k = i / 2000; d[i] = d[i] * k + d[len - 2000 + i] * (1 - k); }
    return buf;
  }

  /** Which place is pointed at: its sound comes up, the others go. */
  point(s: Spot): void {
    if (s === this.now) return;
    this.now = s;
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.sea.gain.setTargetAtTime(s === 'sea' ? 0.9 : 0, t, s === 'sea' ? 0.25 : 0.4);
    this.trees.gain.setTargetAtTime(s === 'trees' ? 0.8 : 0, t, s === 'trees' ? 0.25 : 0.4);
    this.beat.gain.setTargetAtTime(s === 'beat' ? 0.9 : 0, t, s === 'beat' ? 0.08 : 0.35);
    if (s === 'beat') { this.nextStep = t + 0.05; this.stepN = 0; }
    if (s === 'trees') this.nextBirdsong = t + 0.15;
  }

  /** How loud overall (1 as normal), gliding over about 3 × `tc` seconds. */
  setLevel(v: number, tc: number): void {
    this.level = v;
    if (this.ctx && !this.muted) this.out.gain.setTargetAtTime(0.6 * v, this.ctx.currentTime, tc);
  }

  /** The beat's notes that have just sounded (for the pads to light). */
  takeSteps(): number[] {
    const ctx = this.ctx;
    if (!ctx) return [];
    const now = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
    const out: number[] = [];
    this.steps = this.steps.filter(s => { if (s.t <= now) { out.push(s.k); return false; } return true; });
    return out;
  }

  /** Each frame: the sea swells, birds sing, the beat goes on (a little ahead). */
  update(t: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    this.swell.gain.setTargetAtTime(0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.9)) ** 2, now, 0.3);
    if (this.now === 'trees' && now > this.nextBirdsong) {
      this.chirp(now, 0.2, 0.06);
      this.nextBirdsong = now + 0.7 + Math.random() * 1.4;
    }
    if (this.level > 0.5 && !this.now && this.day > 0.3 && now > this.nextChirp) {
      this.chirp(now, 0.3, 0.012);
      this.nextChirp = now + 9 + Math.random() * 14;
    }
    if (this.now === 'beat') {
      const spb = 60 / 88 / 4;
      while (this.nextStep < now + 0.12) {
        this.note(this.nextStep, this.stepN);
        this.nextStep += spb * (this.stepN % 2 ? 0.92 : 1.08);   // (a little swing)
        this.stepN = (this.stepN + 1) % 16;
      }
    }
  }

  /** One sixteenth of the beat: kick, snare, hats, and the pad each lights. */
  private note(t: number, n: number): void {
    const ctx = this.ctx!;
    const kick = n === 0 || n === 7 || n === 10, snare = n === 4 || n === 12, hat = n % 2 === 0;
    if (kick) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(120, t);
      o.frequency.exponentialRampToValueAtTime(46, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      o.connect(g).connect(this.beat);
      o.start(t); o.stop(t + 0.34);
      this.steps.push({ t, k: 0 });
    }
    if (snare || hat) {
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = this.hiss ??= this.makeHiss(ctx);
      f.type = snare ? 'bandpass' : 'highpass';
      f.frequency.value = snare ? 1800 : 7000;
      const len = snare ? 0.16 : 0.035, v = snare ? 0.28 : n % 4 === 2 ? 0.09 : 0.05;
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(f).connect(g).connect(this.beat);
      src.start(t); src.stop(t + len + 0.02);
      this.steps.push({ t, k: snare ? 5 : 10 + (n % 4) });
    }
  }
  private hiss: AudioBuffer | null = null;
  private makeHiss(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.2), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** A few quick, high notes (a bird), `pan` and how loud. */
  private chirp(t: number, pan: number, v: number): void {
    const ctx = this.ctx!;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.out);
    const n = 2 + Math.floor(Math.random() * 3), base = 2600 + Math.random() * 1400;
    for (let i = 0; i < n; i++) {
      const at = t + i * (0.09 + Math.random() * 0.05);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      const f = base * (1 + (Math.random() - 0.5) * 0.15);
      o.frequency.setValueAtTime(f * 1.25, at);
      o.frequency.exponentialRampToValueAtTime(f * 0.85, at + 0.06);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(v, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0005, at + 0.07);
      o.connect(g).connect(p);
      o.start(at); o.stop(at + 0.09);
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* storage blocked */ }
    if (!this.ctx) return;
    if (!m) void this.ctx.resume();
    this.out.gain.setTargetAtTime(m ? 0 : 0.6 * this.level, this.ctx.currentTime, 0.25);
  }

  /** Background tab: stop; back: carry on (unless muted). */
  hidden(h: boolean): void {
    if (!this.ctx) return;
    if (h) void this.ctx.suspend();
    else if (!this.muted) void this.ctx.resume();
  }
}
