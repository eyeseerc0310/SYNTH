// effects.ts — each synth's effects.
//
//  in → drive → chorus ─┬───────────────────────────────→ out
//                       ├→ delay send → [tape-ish delay] → out
//                       └→ reverb send → [convolver] ────→ out
//
// • Drive: a tanh WaveShaper. More DRIVE pushes harder into the curve; the
//   output divides the curve's 3× small-signal gain back out, so quiet parts
//   stay the same level and only the peaks round off (warmth, not volume).
// • Chorus: two short delays (≈12 and 17 ms) whose times wobble slowly in
//   opposite directions, panned left and right. The tiny pitch shifts make
//   one voice sound like several — and make left and right differ, which the
//   XY scope shows.
// • Delay: synced to the tempo (1/16 … 1/4). It feeds back through a band-
//   pass, so every repeat is darker and thinner, like tape.
// • Reverb: a ConvolverNode playing a generated room. Changing its size
//   builds a new room and crossfades to it (no click).

import { reverbImpulse, tanhCurve } from './dsp';
import { DELAY_DIVS, type ParamId, type Params } from './params';

export class Effects {
  readonly input: GainNode;
  readonly output: GainNode;
  private satIn: GainNode;
  private satOut: GainNode;
  private chDry: GainNode;
  private chWet: GainNode;
  private chDepthL: GainNode;
  private chDepthR: GainNode;
  private delay: DelayNode;
  private delaySend: GainNode;
  private delayFb: GainNode;
  private revSend: GainNode;
  private dry: GainNode;
  private room: { conv: ConvolverNode; fade: GainNode } | null = null;
  private sizeTimer = 0;

  constructor(private ctx: AudioContext, private p: Params, private bpm: () => number) {
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.input = g();
    this.output = g();

    // drive
    this.satIn = g();
    const sat = ctx.createWaveShaper();
    sat.curve = tanhCurve();
    sat.oversample = '2x';
    this.satOut = g();
    this.input.connect(this.satIn).connect(sat).connect(this.satOut);

    // chorus
    this.chDry = g();
    this.chWet = g(0);
    const dL = ctx.createDelay(0.05), dR = ctx.createDelay(0.05);
    dL.delayTime.value = 0.012;
    dR.delayTime.value = 0.017;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.45;
    this.chDepthL = g(0.002);
    this.chDepthR = g(-0.002);
    lfo.connect(this.chDepthL).connect(dL.delayTime);
    lfo.connect(this.chDepthR).connect(dR.delayTime);
    lfo.start();
    const panL = ctx.createStereoPanner(); panL.pan.value = -0.85;
    const panR = ctx.createStereoPanner(); panR.pan.value = 0.85;
    const chorusOut = g();
    this.satOut.connect(this.chDry).connect(chorusOut);
    this.satOut.connect(dL).connect(panL).connect(this.chWet);
    this.satOut.connect(dR).connect(panR).connect(this.chWet);
    this.chWet.connect(chorusOut);

    // dry
    this.dry = g();
    chorusOut.connect(this.dry).connect(this.output);

    // delay (feedback loop through a band-pass)
    this.delaySend = g(0);
    this.delay = ctx.createDelay(3);
    const hi = ctx.createBiquadFilter(); hi.type = 'lowpass'; hi.frequency.value = 3800;
    const lo = ctx.createBiquadFilter(); lo.type = 'highpass'; lo.frequency.value = 150;
    this.delayFb = g(0);
    const delayOut = g(0.9);
    chorusOut.connect(this.delaySend).connect(this.delay);
    this.delay.connect(hi).connect(lo);
    lo.connect(this.delayFb).connect(this.delay);
    lo.connect(delayOut).connect(this.output);

    // reverb
    this.revSend = g(0);
    chorusOut.connect(this.revSend);
    this.buildRoom(p.reverbSize, true);

    for (const id of ['drive', 'chorus', 'delayMix', 'delayFb', 'delayDiv', 'reverb'] as ParamId[]) this.set(id, true);
  }

  /** Apply a parameter (or the tempo) to the effects. */
  set(id: ParamId | 'bpm', immediate = false): void {
    const p = this.p;
    const t = this.ctx.currentTime;
    const to = (param: AudioParam, v: number, tc = 0.03) => {
      if (immediate) { param.value = v; return; }
      param.cancelScheduledValues(t);
      param.setTargetAtTime(v, t, tc);
    };
    switch (id) {
      case 'drive': {
        const pre = 0.25 + p.drive * 2.4;
        to(this.satIn.gain, pre);
        to(this.satOut.gain, (1 + p.drive * 0.35) / (pre * 3));
        break;
      }
      case 'chorus':
        to(this.chWet.gain, p.chorus * 0.8);
        to(this.chDry.gain, 1 - p.chorus * 0.3);
        to(this.chDepthL.gain, 0.001 + p.chorus * 0.003);
        to(this.chDepthR.gain, -(0.001 + p.chorus * 0.003));
        break;
      case 'delayMix': to(this.delaySend.gain, p.delayMix * 0.8); break;
      case 'delayFb': to(this.delayFb.gain, p.delayFb); break;
      case 'delayDiv': case 'bpm': {
        const beats = DELAY_DIVS[p.delayDiv][1];
        to(this.delay.delayTime, Math.min(2.9, (beats * 60) / this.bpm()), immediate ? 0 : 0.06);
        break;
      }
      case 'reverb':
        to(this.revSend.gain, p.reverb * 0.85);
        to(this.dry.gain, 1 - p.reverb * 0.2);
        break;
      case 'reverbSize':
        clearTimeout(this.sizeTimer);
        this.sizeTimer = window.setTimeout(() => this.buildRoom(p.reverbSize), 250);
        break;
    }
  }

  private buildRoom(size: number, immediate = false): void {
    const ctx = this.ctx;
    const conv = ctx.createConvolver();
    conv.buffer = reverbImpulse(ctx, size);
    const fade = ctx.createGain();
    this.revSend.connect(conv).connect(fade).connect(this.output);
    const t = ctx.currentTime;
    if (immediate) fade.gain.value = 1;
    else { fade.gain.setValueAtTime(0, t); fade.gain.linearRampToValueAtTime(1, t + 0.3); }
    const old = this.room;
    if (old) {
      old.fade.gain.cancelScheduledValues(t);
      old.fade.gain.setValueAtTime(old.fade.gain.value, t);
      old.fade.gain.linearRampToValueAtTime(0, t + 0.3);
      setTimeout(() => { try { this.revSend.disconnect(old.conv); old.fade.disconnect(); } catch { /* gone */ } }, 450);
    }
    this.room = { conv, fade };
  }
}
