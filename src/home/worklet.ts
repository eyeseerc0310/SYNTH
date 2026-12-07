// worklet.ts (HOMEBASE) — three small sound processors that Web Audio's own
// nodes can't do, loaded from text (no files): the bitcrusher, the looper,
// and the tape that records the master for the cassette's WAV.

const CODE = `
class Crush extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'bits', defaultValue: 8, minValue: 1, maxValue: 16 }, { name: 'hold', defaultValue: 1, minValue: 1, maxValue: 64 }]; }
  constructor() { super(); this.n = 0; this.v = [0, 0]; }
  process(ins, outs, p) {
    const i = ins[0], o = outs[0];
    if (!i || !i.length) return true;
    const bits = p.bits[0], hold = Math.max(1, Math.round(p.hold[0]));
    const q = Math.pow(2, bits - 1);
    for (let s = 0; s < o[0].length; s++) {
      if (this.n++ % hold === 0) for (let c = 0; c < o.length; c++) { const x = (i[c] || i[0])[s]; this.v[c] = Math.round(x * q) / q; }
      for (let c = 0; c < o.length; c++) o[c][s] = this.v[c];
    }
    return true;
  }
}
registerProcessor('hb-crush', Crush);

// The looper: it records whole bars. Commands come with the audio frame they
// take effect at (the next bar line), so everything stays on the grid.
class Looper extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = [new Float32Array(sampleRate * 40), new Float32Array(sampleRate * 40)];
    this.len = 0; this.pos = 0; this.state = 'empty'; this.queue = [];
    this.port.onmessage = e => { const m = e.data; if (m.cmd === 'cancel') { this.queue = []; return; } this.queue.push(m); this.queue.sort((a, b) => a.at - b.at); };
    this.lastPost = 0;
  }
  process(ins, outs) {
    const i = ins[0], o = outs[0];
    const n = o[0].length;
    for (let s = 0; s < n; s++) {
      const f = currentFrame + s;
      while (this.queue.length && this.queue[0].at <= f) this.apply(this.queue.shift());
      for (let c = 0; c < 2; c++) {
        const x = i && i.length ? (i[c] || i[0])[s] : 0;
        const b = this.buf[c];
        let y = 0;
        if (this.state === 'rec') { if (this.pos < b.length) b[this.pos] = x; }
        else if (this.state === 'play' || this.state === 'dub') {
          y = b[this.pos];
          if (this.state === 'dub') b[this.pos] = y * 0.97 + x;
        }
        if (o[c]) o[c][s] = y;
      }
      if (this.state === 'rec') { this.pos++; if (this.pos >= this.buf[0].length) { this.len = this.pos; this.pos = 0; this.state = 'play'; } }
      else if (this.state === 'play' || this.state === 'dub') { this.pos++; if (this.pos >= this.len) this.pos = 0; }
    }
    if (currentFrame - this.lastPost > sampleRate / 20) {
      this.lastPost = currentFrame;
      this.port.postMessage({ state: this.state, pos: this.len ? this.pos / this.len : 0, len: this.len / sampleRate });
    }
    return true;
  }
  apply(m) {
    if (m.cmd === 'rec') { this.state = 'rec'; this.pos = 0; this.len = 0; }
    else if (m.cmd === 'close') { this.len = m.len || this.pos; this.pos = 0; this.state = 'play'; }
    else if (m.cmd === 'dub') { if (this.len) this.state = 'dub'; }
    else if (m.cmd === 'play') { if (this.len) this.state = 'play'; }
    else if (m.cmd === 'stop') { if (this.len) this.state = 'stopped'; }
    else if (m.cmd === 'restart') { this.pos = 0; }
    else if (m.cmd === 'clear') { this.state = 'empty'; this.len = 0; this.pos = 0; for (const b of this.buf) b.fill(0); }
  }
}
registerProcessor('hb-loop', Looper);

// The tape: what reaches the speakers, handed back in chunks while it records,
// from the exact frame it's told to start at (a bar line) to the frame it's told to stop.
class Tape extends AudioWorkletProcessor {
  constructor() {
    super(); this.on = false; this.from = 0; this.to = Infinity; this.chunk = [[], []]; this.n = 0;
    this.port.onmessage = e => {
      const d = e.data;
      if (d.on) { this.on = true; this.from = d.at || 0; this.to = Infinity; this.chunk = [[], []]; this.n = 0; }
      else if (this.on) this.to = Math.max(this.from, d.at || currentFrame);
    };
  }
  process(ins) {
    if (!this.on) return true;
    const i = ins[0], len = i && i.length ? i[0].length : 128, f0 = currentFrame;
    const a = Math.max(0, this.from - f0), b = Math.min(len, this.to - f0);
    if (b > a) {
      for (let c = 0; c < 2; c++) { const src = i && i.length ? (i[c] || i[0]) : null; this.chunk[c].push(src ? src.slice(a, b) : new Float32Array(b - a)); }
      this.n += b - a;
    }
    if (f0 + len >= this.to) { this.on = false; this.flush(true); }
    else if (this.n >= 8192) this.flush(false);
    return true;
  }
  flush(end) {
    const join = a => { const out = new Float32Array(a.reduce((s, x) => s + x.length, 0)); let k = 0; for (const x of a) { out.set(x, k); k += x.length; } return out; };
    const L = join(this.chunk[0]), R = join(this.chunk[1]);
    this.port.postMessage({ L, R, end }, [L.buffer, R.buffer]);
    this.chunk = [[], []]; this.n = 0;
  }
}
registerProcessor('hb-tape', Tape);
`;

const loaded = new WeakMap<BaseAudioContext, Promise<boolean>>();

/** Load the processors into this context once (false if the browser can't). */
export function loadWorklets(ctx: BaseAudioContext): Promise<boolean> {
  let p = loaded.get(ctx);
  if (!p) {
    if (!ctx.audioWorklet) p = Promise.resolve(false);
    else {
      const url = URL.createObjectURL(new Blob([CODE], { type: 'application/javascript' }));
      p = ctx.audioWorklet.addModule(url).then(() => true, () => false).finally(() => URL.revokeObjectURL(url));
    }
    loaded.set(ctx, p);
  }
  return p;
}

/** Two channels of sound as a 16-bit WAV file. */
export function wav(L: Float32Array, R: Float32Array, rate: number): Blob {
  const n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (const x of [L[i], R[i]]) { v.setInt16(o, Math.max(-1, Math.min(1, x)) * 0x7fff, true); o += 2; }
  }
  return new Blob([buf], { type: 'audio/wav' });
}
