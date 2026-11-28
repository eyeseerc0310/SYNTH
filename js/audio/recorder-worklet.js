// recorder-worklet.js — runs on the audio thread. Copies the input into
// blocks of 4096 frames and posts them to the main thread while recording.

class RecTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.size = 4096;
    this.reset();
    this.port.onmessage = e => {
      if (e.data === 'start') { this.reset(); this.on = true; }
      if (e.data === 'stop') { this.flush(); this.on = false; }
    };
  }

  reset() {
    this.l = new Float32Array(this.size);
    this.r = new Float32Array(this.size);
    this.n = 0;
  }

  flush() {
    if (!this.n) return;
    const l = this.l.slice(0, this.n);
    const r = this.r.slice(0, this.n);
    this.port.postMessage([l, r], [l.buffer, r.buffer]);
    this.reset();
  }

  process(inputs) {
    const inp = inputs[0];
    if (this.on && inp && inp.length) {
      const L = inp[0];
      const R = inp[1] || inp[0];
      for (let i = 0; i < L.length; i++) {
        this.l[this.n] = L[i];
        this.r[this.n] = R[i];
        if (++this.n === this.size) this.flush();
      }
    }
    return true;
  }
}

registerProcessor('rec-tap', RecTap);
