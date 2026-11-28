// core.js — the audio parts every track shares.
//
//   track 1 ┐
//   track 2 ├→ mix bus → master volume → limiter → trim → safety clip → speakers
//    …      │                                                       ├→ analysers (scope)
//   track 8 ┘                                                       └→ recorder tap
//   metronome ──────────────────────────────────────────────────────→ speakers only
//
// The limiter is a compressor with a high ratio and a fast attack; the soft
// clipper after it guarantees nothing ever passes full scale, however many
// tracks play at once. The metronome goes straight to the speakers, so it is
// never recorded and never drawn on the scope.
//
// The clock (setInterval, every 25 ms) calls everything that must land on
// time — the sequencer, the arpeggiator, random LFO steps — with "now" and
// how far ahead to schedule. They schedule on the audio clock (sample-
// accurate), never with setTimeout, so loops stay tight while the page draws.

import { noiseBuffer, tanhCurve, softClipCurve, smooth } from './dsp.js';

export class AudioCore {
  constructor() {
    this.ctx = null;
    this.clockFns = new Set();
    this.masterVolume = 0.8;
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  async start() {
    if (this.ctx) { await this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.noiseBuf = noiseBuffer(ctx);
    this.driveCurve = tanhCurve();

    this.mix = g();                      // every track connects here
    this.master = g(this.volumeGain());
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -4;
    this.limiter.knee.value = 3;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    this.trim = g(0.78);                 // takes back the compressor's own make-up gain
    this.clip = ctx.createWaveShaper();
    this.clip.curve = softClipCurve();
    this.out = g();
    this.mix.connect(this.master).connect(this.limiter).connect(this.trim).connect(this.clip).connect(this.out);
    this.out.connect(ctx.destination);

    // taps for the scope: mono (spectrum) and left/right (XY)
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.75;
    this.out.connect(this.analyser);
    const split = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserR = ctx.createAnalyser();
    this.analyserL.fftSize = this.analyserR.fftSize = 4096;
    this.bufL = new Float32Array(4096);
    this.bufR = new Float32Array(4096);
    this.bufF = new Float32Array(this.analyser.frequencyBinCount);
    this.out.connect(split);
    split.connect(this.analyserL, 0);
    split.connect(this.analyserR, 1);

    // metronome: straight to the speakers
    this.metroOut = g(0.5);
    this.metroOut.connect(ctx.destination);

    this.clock = setInterval(() => this.tick(), 25);
    await ctx.resume();
  }

  volumeGain() { return Math.pow(this.masterVolume, 2) * 1.25; }
  setMasterVolume(v) {
    this.masterVolume = Math.min(1, Math.max(0, v));
    if (this.ctx) smooth(this.master.gain, this.volumeGain(), this.ctx, 0.03);
  }

  tick() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    // a hidden tab's timers slow to ~1/s, so look further ahead then
    const ahead = document.hidden ? 1.2 : 0.12;
    for (const fn of this.clockFns) fn(now, ahead);
  }

  async suspend() { if (this.ctx) await this.ctx.suspend(); }

  // For the scope: the latest samples of each channel, and the spectrum (dB).
  readL() { this.analyserL.getFloatTimeDomainData(this.bufL); return this.bufL; }
  readR() { this.analyserR.getFloatTimeDomainData(this.bufR); return this.bufR; }
  readSpectrum() { this.analyser.getFloatFrequencyData(this.bufF); return this.bufF; }

  /** A metronome tick at time t (higher and louder on the first beat of a bar). */
  click(t, accent) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const e = ctx.createGain();
    o.type = 'square';
    o.frequency.value = accent ? 1760 : 1175;
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(accent ? 0.5 : 0.28, t + 0.001);
    e.gain.exponentialRampToValueAtTime(0.0008, t + 0.045);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = accent ? 2400 : 1800;
    o.connect(f).connect(e).connect(this.metroOut);
    o.start(t);
    o.stop(t + 0.06);
  }
}
