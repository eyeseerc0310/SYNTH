// core.ts — the audio parts everything shares.
//
//   instruments ─→ mix bus → master volume → limiter → trim → safety clip → speakers
//                                                                       ├→ analysers (scope)
//                                                                       └→ recorder tap (later)
//   metronome ─────────────────────────────────────────────────────────→ speakers only
//
// The limiter is a compressor with a high ratio and a very fast attack; the
// soft clipper after it guarantees the output never passes full scale, no
// matter how many notes or tracks play. The metronome bypasses all of it,
// so it's never recorded or drawn on the scope.
//
// THE CLOCK: every 25 ms the core asks everything that must land on time
// (the arpeggiator, random LFO steps, and later the sequencer) "what happens
// in the next ~120 ms?". They answer by scheduling notes on the audio clock
// (ctx.currentTime, sample-accurate). JavaScript timers are only used to
// wake up and look ahead — never to decide *when* a sound starts — so timing
// stays tight even while the page is busy drawing.

import { glideTo, noiseBuffer, softClipCurve } from './dsp';

export type ClockFn = (now: number, ahead: number) => void;

export class AudioCore {
  ctx: AudioContext | null = null;
  readonly clockFns = new Set<ClockFn>();
  masterVolume = 0.8;
  // created in start()
  mix!: GainNode;
  out!: GainNode;
  noiseBuf!: AudioBuffer;
  limiter!: DynamicsCompressorNode;
  private master!: GainNode;
  private metro!: GainNode;
  private analyser!: AnalyserNode;
  private analyserL!: AnalyserNode;
  private analyserR!: AnalyserNode;
  private bufL = new Float32Array(4096);
  private bufR = new Float32Array(4096);
  private bufF = new Float32Array(1024);

  get ready(): boolean { return !!this.ctx && this.ctx.state === 'running'; }
  get now(): number { return this.ctx ? this.ctx.currentTime : 0; }

  async start(): Promise<void> {
    if (this.ctx) { await this.ctx.resume(); return; }
    // iPad/iPhone Safari treats web audio as "ambient" sound, which silent
    // mode mutes. An instrument should play like music does: ask for playback.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.noiseBuf = noiseBuffer(ctx);

    this.mix = g();
    this.master = g(this.volumeGain());
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -4;
    this.limiter.knee.value = 3;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    const trim = g(0.78); // takes back the compressor's own make-up gain
    const clip = ctx.createWaveShaper();
    clip.curve = softClipCurve();
    this.out = g();
    this.mix.connect(this.master).connect(this.limiter).connect(trim).connect(clip).connect(this.out);
    this.out.connect(ctx.destination);

    // taps for the scope: mono (spectrum) + left and right (XY)
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.75;
    this.out.connect(this.analyser);
    const split = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserR = ctx.createAnalyser();
    this.analyserL.fftSize = this.analyserR.fftSize = 4096; // ~85 ms of each channel
    this.out.connect(split);
    split.connect(this.analyserL, 0);
    split.connect(this.analyserR, 1);

    this.metro = g(0.45);
    this.metro.connect(ctx.destination);

    setInterval(() => this.tick(), 25);
    await ctx.resume();
  }

  async suspend(): Promise<void> { if (this.ctx) await this.ctx.suspend(); }

  private volumeGain(): number { return Math.pow(this.masterVolume, 2) * 1.25; }
  setMasterVolume(v: number): void {
    this.masterVolume = Math.min(1, Math.max(0, v));
    if (this.ctx) glideTo(this.master.gain, this.volumeGain(), this.ctx, 0.03);
  }

  private tick(): void {
    if (!this.ready) return;
    const now = this.ctx!.currentTime;
    // a hidden tab's timers slow to about once a second, so look further ahead then
    const ahead = document.hidden ? 1.2 : 0.12;
    for (const fn of this.clockFns) fn(now, ahead);
  }

  // ---------- for the scope ----------
  readL(): Float32Array { this.analyserL.getFloatTimeDomainData(this.bufL); return this.bufL; }
  readR(): Float32Array { this.analyserR.getFloatTimeDomainData(this.bufR); return this.bufR; }
  readSpectrum(): Float32Array { this.analyser.getFloatFrequencyData(this.bufF); return this.bufF; }
  get sampleRate(): number { return this.ctx?.sampleRate ?? 48000; }

  /** A metronome tick at time t: higher and louder on beat one of a bar. */
  click(t: number, accent: boolean): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const e = ctx.createGain();
    const f = ctx.createBiquadFilter();
    o.type = 'square';
    o.frequency.value = accent ? 1760 : 1175;
    f.type = 'bandpass';
    f.frequency.value = accent ? 2400 : 1800;
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(accent ? 0.5 : 0.28, t + 0.001);
    e.gain.exponentialRampToValueAtTime(0.0008, t + 0.045);
    o.connect(f).connect(e).connect(this.metro);
    o.start(t);
    o.stop(t + 0.06);
  }
}
