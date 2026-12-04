// audio.ts — the ocean's sound, all generated live with Web Audio.
//
//   surf:   brown + pink noise → low-pass (opens as each swell breaks) → swell gain ─┐
//   storm:  brown noise → low rumble ──────────────────────────────────────────────→┤
//   pads:   long chords in D Dorian, slow attacks, "breathing" gain ─────────────────┤→ dry ──┐
//   chimes: bell tones (a few inharmonic sine partials) at random moments ───────────┘        │
//           every layer also feeds a send → long generated reverb ─────────────────────────────┤
//                                                       master fade → soft limiter → speakers ┘
//
// TIMING. Like the synth, everything is scheduled a little ahead on the audio
// clock by a timer (setInterval). In a background tab timers only run about
// once a second, so we look 4 s ahead there; the sound never stutters.
//
// SHARED MOTION. The swell (how big the waves are right now) and the pads'
// breathing come from functions of time (Tide below). The sound schedules
// its volume curves from them and the picture draws from the same functions,
// so a wave breaking on screen and a wave breaking in your ears line up.

export interface OceanParams {
  intensity: number;  // 0–1, the master
  noiseVol: number;   // 0–1
  noiseTone: number;  // 0 dark … 1 bright
  musicVol: number;   // 0–1
  chimeFreq: number;  // 0 none … 1 often
  waveSpeed: number;  // 0 slow … 1 fast
  reverb: number;     // 0–1
}

export interface ChimeEvent { t: number; note: number; vel: number; pan: number }

/** 0 below a, 1 above b, smooth in between. */
export const smooth = (a: number, b: number, x: number): number => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const midiHz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** How long one swell takes (seconds), from wave speed and storminess. */
export const swellPeriod = (waveSpeed: number, intensity: number): number =>
  (14 - 9 * waveSpeed) * (1 - 0.35 * smooth(0.8, 1, intensity));

/**
 * The waves' phase over time. The speed can change at any moment without the
 * waves jumping: each change starts a new straight segment of phase.
 */
export class Tide {
  private segs: { t0: number; p0: number; rate: number }[] = [{ t0: 0, p0: 0, rate: 0.6 }];
  rate = 0.6;
  target = 0.6;

  phase(t: number): number {
    for (let i = this.segs.length - 1; i >= 0; i--) {
      const s = this.segs[i];
      if (s.t0 <= t || i === 0) return s.p0 + s.rate * (t - s.t0);
    }
    return 0;
  }

  /** Ease the speed toward `target`, the change taking effect at time t. */
  step(t: number, dt: number): void {
    const r = this.rate + (this.target - this.rate) * (1 - Math.exp(-dt / 1.5));
    if (Math.abs(r - this.rate) < 1e-5) return;
    this.segs.push({ t0: t, p0: this.phase(t), rate: r });
    this.rate = r;
    // keep the last few seconds' worth
    while (this.segs.length > 2 && this.segs[1].t0 < t - 12) this.segs.shift();
  }

  /** How big the waves are right now: 0 (lull) … 1 (a big set). Irregular, never repeating exactly. */
  swell(t: number): number {
    const p = this.phase(t);
    const a = 0.5 + 0.5 * Math.sin(p);
    const b = 0.5 + 0.5 * Math.sin(p * 0.618 + 1.3);
    return 0.65 * Math.pow(a, 1.5) + 0.35 * b;
  }
}

/** The pads breathe: a slow 0 → 1 → 0 every 6 s (jellyfish pulse with it). */
export const breath = (t: number): number => 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / 6);

// ---------- music ----------
// D Dorian: D E F G A B C. Each chord = a low root + four voices, spread wide
// so they sound open and calm rather than dense.
const CHORDS: number[][] = [
  [38, 57, 60, 64, 65],  // Dm9
  [41, 57, 60, 64, 67],  // Fmaj9
  [43, 59, 62, 64, 69],  // G6/9 (the bright chord Dorian is known for)
  [45, 55, 60, 64, 71],  // Am9
  [48, 55, 59, 62, 64],  // Cmaj9
  [40, 57, 59, 62, 67],  // Em7(11)
];

export class OceanAudio {
  ctx: AudioContext | null = null;
  readonly tide = new Tide();
  /** scene time = audio time + offset (so the picture doesn't jump at Start) */
  offset = 0;
  private p: OceanParams;
  private master!: GainNode;
  private analyser!: AnalyserNode;
  private wave = new Float32Array(1024);
  private surfLevel!: GainNode;
  private surfSwell!: GainNode;
  private surfFilter!: BiquadFilterNode;
  private brownGain!: GainNode;
  private pinkGain!: GainNode;
  private stormGain!: GainNode;
  private padLevel!: GainNode;
  private padBreath!: GainNode;
  private padFilter!: BiquadFilterNode;
  private chimeBus!: GainNode;
  private wet!: GainNode;
  private wetReturn!: GainNode;
  private autoT = 0;      // automation scheduled up to here (audio time)
  private nextChord = 0;
  private chord = 0;
  private nextChime = 0;
  private timer = 0;
  private chimeQueue: ChimeEvent[] = [];
  /** scene times when a new chord began (the jellyfish react) */
  chordTimes: number[] = [];
  paused = false;

  constructor(p: OceanParams) { this.p = { ...p }; }

  get running(): boolean { return !!this.ctx && this.ctx.state === 'running' && !this.paused; }
  /** The scene's clock while the sound runs. */
  sceneTime(): number { return (this.ctx?.currentTime ?? 0) + this.offset; }

  async start(sceneNow: number): Promise<void> {
    if (this.ctx) return;
    // iPad/iPhone: play like music, even in silent mode
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'playback' }));
    this.offset = sceneNow - ctx.currentTime;
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    // --- master: fade, gentle limiter, scope tap ---
    this.master = g(0);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.02;
    limiter.release.value = 0.4;
    this.master.connect(limiter).connect(ctx.destination);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    limiter.connect(this.analyser);
    const dry = g(1);
    dry.connect(this.master);

    // --- reverb: a long, dark generated hall ---
    this.wet = g(1);
    const conv = ctx.createConvolver();
    conv.buffer = this.hall(ctx, 7);
    this.wetReturn = g(0);
    this.wet.connect(conv).connect(this.wetReturn).connect(this.master);

    // --- surf: noise that swells and opens up like breaking waves ---
    const brown = ctx.createBufferSource();
    brown.buffer = this.noise(ctx, 'brown', 12);
    brown.loop = true;
    const pink = ctx.createBufferSource();
    pink.buffer = this.noise(ctx, 'pink', 9);
    pink.loop = true;
    this.brownGain = g(0);
    this.pinkGain = g(0);
    this.surfFilter = ctx.createBiquadFilter();
    this.surfFilter.type = 'lowpass';
    this.surfFilter.Q.value = 0.4;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 35;
    this.surfSwell = g(0.7);
    this.surfLevel = g(0);
    brown.connect(this.brownGain).connect(this.surfFilter);
    pink.connect(this.pinkGain).connect(this.surfFilter);
    this.surfFilter.connect(hp).connect(this.surfSwell).connect(this.surfLevel);
    this.surfLevel.connect(dry);
    this.surfLevel.connect(g(0.22)).connect(this.wet);

    // --- storm: a deep rumble under the surf (only near 100) ---
    const rumble = ctx.createBufferSource();
    rumble.buffer = this.noise(ctx, 'brown', 10);
    rumble.loop = true;
    const lowp = ctx.createBiquadFilter();
    lowp.type = 'lowpass';
    lowp.frequency.value = 170;
    this.stormGain = g(0);
    rumble.connect(lowp).connect(this.stormGain).connect(this.surfSwell);

    // --- pads ---
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.Q.value = 0.3;
    this.padBreath = g(1);
    this.padLevel = g(0);
    this.padFilter.connect(this.padBreath).connect(this.padLevel);
    this.padLevel.connect(g(0.6)).connect(dry);
    this.padLevel.connect(g(0.9)).connect(this.wet);

    // --- chimes ---
    this.chimeBus = g(1);
    this.chimeBus.connect(g(0.4)).connect(dry);
    this.chimeBus.connect(this.wet);

    const t = ctx.currentTime;
    for (const s of [brown, pink, rumble]) s.start(t, Math.random() * 3);
    this.autoT = t;
    this.nextChord = t + 0.5;
    this.nextChime = t + 6;
    this.apply(true);
    this.master.gain.setTargetAtTime(1, t + 0.05, 1.2); // a slow fade in
    this.timer = window.setInterval(() => this.tick(), 100);
    await ctx.resume();
    this.tick();
  }

  /** New settings: every change glides (nothing jumps). */
  set(p: OceanParams): void {
    this.p = { ...p };
    this.tide.target = (2 * Math.PI) / swellPeriod(p.waveSpeed, p.intensity);
    if (this.ctx) this.apply(false);
  }

  private apply(now: boolean): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const p = this.p;
    const I = p.intensity;
    const to = (param: AudioParam, v: number, tc: number) => {
      if (now) param.value = v;
      else param.setTargetAtTime(v, t, tc);
    };
    // surf is always there, louder and brighter as intensity rises
    to(this.surfLevel.gain, p.noiseVol * (0.28 + 0.72 * I) * 0.9, 0.8);
    to(this.brownGain.gain, 1 - p.noiseTone * 0.55, 0.5);
    to(this.pinkGain.gain, 0.15 + p.noiseTone * 0.6, 0.5);
    to(this.stormGain.gain, p.noiseVol * smooth(0.8, 1, I) * 1.1, 1.5);
    // pads fade in between 20 and 50
    to(this.padLevel.gain, p.musicVol * smooth(0.2, 0.5, I) * 0.5, 1.5);
    to(this.padFilter.frequency, 900 + 1300 * I, 1);
    to(this.wetReturn.gain, p.reverb * 1.1, 0.6);
  }

  /** The scheduler: runs every 100 ms (about once a second in a background tab). */
  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const ahead = document.hidden ? 4 : 0.6;
    const p = this.p;
    const I = p.intensity;

    // 1) swell + breath curves, a point every 0.1 s
    if (this.autoT < now) this.autoT = now;
    const toneBase = 250 + 1900 * p.noiseTone;
    const depth = 0.35 + 0.45 * I;
    while (this.autoT < now + ahead) {
      const at = this.autoT + 0.1;
      const st = at + this.offset;
      this.tide.step(st, 0.1);
      const s = this.tide.swell(st);
      this.surfSwell.gain.linearRampToValueAtTime(1 - depth + depth * s, at);
      this.surfFilter.frequency.linearRampToValueAtTime(toneBase * (0.55 + 0.25 * I + 0.7 * s), at);
      this.padBreath.gain.linearRampToValueAtTime(0.78 + 0.22 * breath(st), at);
      this.autoT = at;
    }

    // 2) chords: a new one every 10–20 s, crossfading with the last
    while (this.nextChord < now + ahead) {
      const dur = 10 + Math.random() * 10;
      this.playChord(this.nextChord, dur);
      this.nextChord += dur;
    }

    // 3) chimes: random, gentle; only from intensity ~50 up
    const rate = 0.32 * p.chimeFreq; // per second, at most
    if (rate <= 0.001) this.nextChime = Math.max(this.nextChime, now + 1);
    while (rate > 0.001 && this.nextChime < now + ahead) {
      if (Math.random() < smooth(0.5, 0.72, I)) this.playChime(this.nextChime);
      this.nextChime += Math.max(1.2, -Math.log(1 - Math.random()) / rate);
    }
  }

  private playChord(t: number, dur: number): void {
    const ctx = this.ctx!;
    // pick a different chord, preferring a neighbour (smooth movement)
    let next = this.chord;
    while (next === this.chord) next = (this.chord + [1, 2, -1, 3, -2][Math.floor(Math.random() * 5)] + CHORDS.length) % CHORDS.length;
    this.chord = next;
    const notes = CHORDS[next];
    this.chordTimes.push(t + this.offset);
    if (this.chordTimes.length > 8) this.chordTimes.shift();
    const attack = 4.5, release = 7;
    notes.forEach((n, i) => {
      const bass = i === 0;
      const f = midiHz(n);
      // two oscillators per note, slightly detuned: a slow, gentle shimmer
      const o1 = ctx.createOscillator();
      o1.type = bass ? 'sine' : 'triangle';
      o1.frequency.value = f;
      const o2 = ctx.createOscillator();
      o2.type = bass ? 'triangle' : 'sawtooth';
      o2.frequency.value = f;
      o2.detune.value = (Math.random() * 2 - 1) * 7;
      const m2 = ctx.createGain();
      m2.gain.value = bass ? 0.25 : 0.12;
      const env = ctx.createGain();
      const peak = bass ? 0.32 : 0.16;
      env.gain.setValueAtTime(0, t);
      env.gain.setTargetAtTime(peak, t, attack / 3);
      env.gain.setTargetAtTime(0, t + dur, release / 4);
      const pan = ctx.createStereoPanner();
      pan.pan.value = bass ? 0 : (i % 2 ? -1 : 1) * (0.25 + Math.random() * 0.4);
      o1.connect(env);
      o2.connect(m2).connect(env);
      env.connect(pan).connect(this.padFilter);
      const end = t + dur + release * 1.6;
      o1.start(t); o2.start(t);
      o1.stop(end); o2.stop(end);
      o1.onended = () => pan.disconnect();
    });
  }

  private playChime(t: number): void {
    const ctx = this.ctx!;
    // a note from the chord that's playing, two octaves up: always in harmony
    const tones = CHORDS[this.chord].slice(1);
    const note = tones[Math.floor(Math.random() * tones.length)] + (Math.random() < 0.6 ? 12 : 24);
    const vel = 0.35 + Math.random() * 0.55;
    const panV = (Math.random() * 2 - 1) * 0.7;
    const f = midiHz(note);
    const pan = ctx.createStereoPanner();
    pan.pan.value = panV;
    const level = ctx.createGain();
    level.gain.value = vel * this.p.musicVol * 0.22;
    pan.connect(level).connect(this.chimeBus);
    // a bell: a few sine partials at "wrong" ratios, the high ones dying first
    const partials: [number, number, number][] = [[1, 1, 3.6], [2.0, 0.35, 2.2], [2.76, 0.3, 1.6], [5.4, 0.12, 0.7]];
    let last: OscillatorNode | null = null;
    for (const [ratio, amp, decay] of partials) {
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      const e = ctx.createGain();
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(amp, t + 0.006);
      e.gain.setTargetAtTime(0, t + 0.006, decay / 4);
      o.connect(e).connect(pan);
      o.start(t);
      o.stop(t + decay * 1.7);
      last = o;
    }
    if (last) last.onended = () => level.disconnect();
    this.chimeQueue.push({ t: t + this.offset, note, vel, pan: panV });
    if (this.chimeQueue.length > 32) this.chimeQueue.shift(); // nobody's watching (background tab)
  }

  /** Chimes whose moment has come (for the picture), in scene time. */
  takeChimes(sceneNow: number): ChimeEvent[] {
    const due = this.chimeQueue.filter(e => e.t <= sceneNow);
    if (due.length) this.chimeQueue = this.chimeQueue.filter(e => e.t > sceneNow);
    return due;
  }

  /** How loud it is right now, 0–1 (roughly). */
  level(): number {
    if (!this.running) return 0;
    this.analyser.getFloatTimeDomainData(this.wave);
    let s = 0;
    for (let i = 0; i < this.wave.length; i++) s += this.wave[i] * this.wave[i];
    return Math.min(1, Math.sqrt(s / this.wave.length) * 4);
  }

  async pause(): Promise<void> {
    if (!this.ctx || this.paused) return;
    this.paused = true;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0, t, 0.12);
    await new Promise(r => setTimeout(r, 450));
    if (this.paused) await this.ctx.suspend();
  }

  async resume(): Promise<void> {
    if (!this.ctx || !this.paused) return;
    this.paused = false;
    await this.ctx.resume();
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(1, t, 0.6);
    this.tick();
  }

  stop(): void {
    clearInterval(this.timer);
    this.ctx?.close();
  }

  // ---------- generated buffers ----------

  /**
   * Noise. Brown = white noise "integrated" (each sample drifts from the
   * last), so it's mostly low rumble, like distant surf. Pink = equal energy
   * per octave (Paul Kellet's filter), softer than white, like spray.
   */
  private noise(ctx: AudioContext, kind: 'brown' | 'pink', seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let last = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === 'brown') {
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.5;
        } else {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
          b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        }
      }
      // fade the loop's ends into each other so it has no seam
      const fade = Math.floor(ctx.sampleRate * 0.5);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        d[i] = d[i] * k + d[len - fade + i] * (1 - k);
      }
    }
    return buf;
  }

  /** A long hall: decaying stereo noise that darkens as it fades. */
  private hall(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const k = i / len;
        const a = 0.6 - 0.55 * k; // the low-pass closes over time
        lp += a * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * Math.pow(1 - k, 2.2) * (i < 600 ? i / 600 : 1);
      }
    }
    return buf;
  }
}
