// sound.ts (landing) — a soft wind that comes in gusts and, now and then, a
// bird's chirp, made with Web Audio (no audio files). The wind mostly lies
// quiet; a gust picks up slowly, blows a while (a little unsteady), and dies
// away slowly; sometimes two come close together, now and then a stronger one.
// The stronger it blows, the brighter it sounds. Nothing plays until the first click, tap
// or key press; the mute button silences it (and is remembered). In a
// background tab the sound stops. Diving through the clouds the wind rushes,
// then gives way to the sea's sound; rising back, it returns.

import { unlockAudio } from '../shared/audio';

const MUTE_KEY = 'ecosynth.muted';
/** How loud it all is (an eighth of what it once was). */
const LOUD = 0.0625;

export class SkySound {
  muted = false;
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private wind!: GainNode;
  private band!: BiquadFilterNode;
  private nextChirp = 0;
  private gustLevel = 0;
  // the wind's own gusts: what it's heading for (a lull or a gust) and until
  // when; two smoothers follow it, so it rises and settles slow-fast-slow
  private aim = 0.08;
  private aimUntil = 0;
  private lullNext = false;
  private env1 = 0.08;
  private env2 = 0.08;
  private lastT = -1;
  private level = 1;      // 1 as normal; more while the wind rushes past; 0 while the sea plays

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
    // wind: soft noise through a band that wanders, rising and falling
    const len = ctx.sampleRate * 6, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) { last = (last + 0.035 * (Math.random() * 2 - 1)) / 1.035; d[i] = last * 3.2; }
      // fade the loop's ends into each other
      for (let i = 0; i < 2000; i++) { const k = i / 2000; d[i] = d[i] * k + d[len - 2000 + i] * (1 - k); }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    this.band = ctx.createBiquadFilter();
    this.band.type = 'bandpass'; this.band.frequency.value = 420; this.band.Q.value = 0.55;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass'; low.frequency.value = 1600;
    this.wind = ctx.createGain();
    this.wind.gain.value = 0.1;
    src.connect(this.band).connect(low).connect(this.wind).connect(this.out);
    src.start(t);
    this.out.gain.setTargetAtTime(this.muted ? 0 : LOUD * this.level, t + 0.05, 1.5);
    this.nextChirp = t + 3 + Math.random() * 5;
  }

  /** How loud overall (1 as normal), gliding over about 3 × `tc` seconds. */
  setLevel(v: number, tc: number): void {
    this.level = v;
    if (this.ctx && !this.muted) this.out.gain.setTargetAtTime(LOUD * v, this.ctx.currentTime, tc);
  }

  /** How hard the wind's own gusts blow now (0 still … 1 a strong gust); `t` in seconds. */
  private gusts(t: number): number {
    const dt = this.lastT < 0 ? 0 : Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    if (t >= this.aimUntil) {
      if (this.lullNext) {
        // a lull: pretty quiet for a while (sometimes only a breath, between two gusts close together)
        this.aim = 0.03 + Math.random() * 0.08;
        this.aimUntil = t + (Math.random() < 0.25 ? 1.5 + Math.random() * 2 : 8 + Math.random() * 14);
      } else {
        // a gust: up a bit (now and then a stronger one)
        this.aim = Math.random() < 0.2 ? 0.75 + Math.random() * 0.25 : 0.35 + Math.random() * 0.3;
        this.aimUntil = t + 1 + Math.random() * 2.5;
      }
      this.lullNext = !this.lullNext;
    }
    // (picking up takes a few seconds; dying away takes longer)
    const up = this.aim > this.env1;
    this.env1 += (this.aim - this.env1) * (1 - Math.exp(-dt / (up ? 1 : 1.8)));
    this.env2 += (this.env1 - this.env2) * (1 - Math.exp(-dt / (up ? 1 : 1.5)));
    return this.env2;
  }

  /**
   * Each frame: the wind gusts (and gusts more where you've dragged the sky);
   * a chirp now and then where the birds are. `rush` (0–1): falling or rising
   * through the clouds, the wind roars higher and louder.
   */
  update(t: number, gust: number, birdAt: number | null, rush = 0): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    this.gustLevel += (Math.min(1, Math.abs(gust) / 40) - this.gustLevel) * 0.05;
    const e = this.gusts(t);
    // a gust isn't steady: it flutters a little as it blows; and even a lull breathes, very slowly
    const flutter = 1 + 0.2 * e * (0.5 * Math.sin(t * 2.3) + 0.3 * Math.sin(t * 3.7 + 1.3) + 0.2 * Math.sin(t * 1.1 + 4));
    const breath = 0.012 * (1 + Math.sin(t * 0.23) * Math.sin(t * 0.41 + 2));
    this.wind.gain.setTargetAtTime(0.05 + breath + 0.6 * e * flutter + 0.6 * this.gustLevel + 1.4 * rush, now, rush ? 0.15 : 0.4);
    this.band.frequency.setTargetAtTime(260 + 480 * e + 500 * this.gustLevel + 900 * rush, now, rush ? 0.15 : 0.5);
    if (rush < 0.1 && this.level > 0.5 && now > this.nextChirp) {
      if (birdAt !== null) this.chirp(now, birdAt);
      this.nextChirp = now + 5 + Math.random() * 12;
    }
  }

  /** A few quick, high notes (pan: −1 left … 1 right). */
  private chirp(t: number, pan: number): void {
    const ctx = this.ctx!;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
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
      g.gain.linearRampToValueAtTime(0.045, at + 0.008);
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
    this.out.gain.setTargetAtTime(m ? 0 : LOUD * this.level, this.ctx.currentTime, 0.25);
  }

  /** Background tab: stop; back: carry on (unless muted). */
  hidden(h: boolean): void {
    if (!this.ctx) return;
    if (h) void this.ctx.suspend();
    else if (!this.muted) void this.ctx.resume();
  }
}
