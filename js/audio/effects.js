// effects.js — the effects chain after the voices.
//
//  in → tape saturation → tone → chorus ─┬──────────────────────────→ out
//                                        ├→ delay send → [tape delay] → out
//                                        └→ reverb send → [convolver] → out
//
// • Tape saturation: a tanh WaveShaper. Turning DRIVE up pushes more level
//   into the curve (rounder, warmer peaks) and pulls the output back down.
// • Chorus: two short delays (≈12 and 17 ms) whose times wobble slowly in
//   opposite directions, panned left and right. The tiny pitch shifts make
//   one voice sound like several — the classic 70s string-machine shimmer.
// • Tape delay: a delay line feeding back into itself through a band-pass
//   (each repeat gets darker and thinner, like tape) with a slow "wow" wobble.
// • Reverb: a ConvolverNode with a generated impulse (see dsp.reverbImpulse).
//   Changing SIZE builds a new impulse and crossfades to it.

import { tanhCurve, reverbImpulse } from './dsp.js';
import { DIVS, beatsToSec } from '../params.js';

export class Effects {
  constructor(ctx, p) {
    this.ctx = ctx;
    this.p = p;
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    this.input = g();
    this.output = g();

    // --- tape saturation ---
    this.satIn = g();
    this.sat = ctx.createWaveShaper();
    this.sat.curve = tanhCurve();
    this.sat.oversample = '2x';
    this.satOut = g();
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.4;
    this.input.connect(this.satIn).connect(this.sat).connect(this.satOut).connect(this.tone);

    // --- chorus ---
    this.chorusDry = g();
    this.chorusWet = g(0);
    this.chL = ctx.createDelay(0.05);
    this.chR = ctx.createDelay(0.05);
    this.chL.delayTime.value = 0.012;
    this.chR.delayTime.value = 0.017;
    this.chLfo = ctx.createOscillator();
    this.chLfo.frequency.value = 0.5;
    this.chDepthL = g(0.0025);
    this.chDepthR = g(-0.0025);
    this.chLfo.connect(this.chDepthL).connect(this.chL.delayTime);
    this.chLfo.connect(this.chDepthR).connect(this.chR.delayTime);
    this.chLfo.start();
    const panL = ctx.createStereoPanner(); panL.pan.value = -0.8;
    const panR = ctx.createStereoPanner(); panR.pan.value = 0.8;
    this.chorusOut = g();
    this.tone.connect(this.chorusDry).connect(this.chorusOut);
    this.tone.connect(this.chL).connect(panL).connect(this.chorusWet);
    this.tone.connect(this.chR).connect(panR).connect(this.chorusWet);
    this.chorusWet.connect(this.chorusOut);

    // --- dry path ---
    this.dry = g();
    this.chorusOut.connect(this.dry).connect(this.output);

    // --- tape delay ---
    this.delaySend = g(0);
    this.delay = ctx.createDelay(3);
    this.delayHi = ctx.createBiquadFilter(); this.delayHi.type = 'lowpass'; this.delayHi.frequency.value = 3800;
    this.delayLo = ctx.createBiquadFilter(); this.delayLo.type = 'highpass'; this.delayLo.frequency.value = 140;
    this.delayFb = g(0);
    this.delayOut = g(0.9);
    this.wow = ctx.createOscillator(); this.wow.frequency.value = 0.6;
    this.wowDepth = g(0.0012);
    this.wow.connect(this.wowDepth).connect(this.delay.delayTime);
    this.wow.start();
    this.chorusOut.connect(this.delaySend).connect(this.delay);
    this.delay.connect(this.delayHi).connect(this.delayLo);
    this.delayLo.connect(this.delayFb).connect(this.delay); // the feedback loop
    this.delayLo.connect(this.delayOut).connect(this.output);

    // --- reverb ---
    this.revSend = g(0);
    this.revOut = g(1);
    this.convolver = null;
    this.chorusOut.connect(this.revSend);
    this.revOut.connect(this.output);
    this.buildReverb(p.reverbSize, true);

    for (const id of ['tape', 'chorus', 'chorusRate', 'delayFb', 'delayMix', 'delayTime', 'reverb']) this.set(id, true);
  }

  /** Apply a parameter (called by the engine when the store changes). */
  set(id, immediate = false) {
    const p = this.p;
    const ctx = this.ctx;
    const to = (param, v, tc = 0.03) => {
      if (immediate) { param.value = v; return; }
      param.cancelScheduledValues(ctx.currentTime);
      param.setTargetAtTime(v, ctx.currentTime, tc);
    };
    switch (id) {
      case 'tape':
        // unity gain for quiet signals (see the drive note in voice.js)
        to(this.satIn.gain, 0.2 + p.tape * 2.2);
        to(this.satOut.gain, (1 + p.tape * 0.4) / ((0.2 + p.tape * 2.2) * 3));
        // a touch of high-cut as the tape is driven harder
        to(this.tone.frequency, 18000 - p.tape * 9000);
        break;
      case 'chorus':
        to(this.chorusWet.gain, p.chorus * 0.8);
        to(this.chorusDry.gain, 1 - p.chorus * 0.3);
        to(this.chDepthL.gain, 0.001 + p.chorus * 0.003);
        to(this.chDepthR.gain, -(0.001 + p.chorus * 0.003));
        break;
      case 'chorusRate': to(this.chLfo.frequency, p.chorusRate, 0.1); break;
      case 'delayFb': case 'delayMix': {
        // Feedback at 0 means "delay off"; turning it up brings the echo in.
        const on = Math.min(1, p.delayFb * 12);
        to(this.delaySend.gain, p.delayMix * on);
        to(this.delayFb.gain, p.delayFb);
        break;
      }
      case 'delayTime': case 'delayDiv': case 'delaySync': case 'bpm': {
        const time = p.delaySync
          ? Math.min(2.9, beatsToSec(DIVS[p.delayDiv][1], p.bpm))
          : p.delayTime;
        // A slower glide on delay time gives the tape-style pitch swoop.
        to(this.delay.delayTime, time, immediate ? 0 : 0.08);
        break;
      }
      case 'reverb':
        to(this.revSend.gain, p.reverb * 0.85);
        to(this.dry.gain, 1 - p.reverb * 0.25);
        break;
      case 'reverbSize':
        clearTimeout(this.sizeTimer);
        this.sizeTimer = setTimeout(() => this.buildReverb(p.reverbSize), 250);
        break;
    }
  }

  /** Build a new impulse and crossfade from the old convolver to the new. */
  buildReverb(size, immediate = false) {
    const ctx = this.ctx;
    const conv = ctx.createConvolver();
    conv.buffer = reverbImpulse(ctx, size);
    const fade = ctx.createGain();
    this.revSend.connect(conv).connect(fade).connect(this.revOut);
    const t = ctx.currentTime;
    if (immediate) fade.gain.value = 1;
    else { fade.gain.setValueAtTime(0, t); fade.gain.linearRampToValueAtTime(1, t + 0.3); }
    const old = this.convolver;
    if (old) {
      old.fade.gain.cancelScheduledValues(t);
      old.fade.gain.setValueAtTime(old.fade.gain.value, t);
      old.fade.gain.linearRampToValueAtTime(0, t + 0.3);
      setTimeout(() => { try { this.revSend.disconnect(old.conv); old.fade.disconnect(); } catch { /* */ } }, 450);
    }
    this.convolver = { conv, fade };
  }
}
