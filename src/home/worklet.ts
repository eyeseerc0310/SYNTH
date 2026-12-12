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

// The looper. Armed, it waits for sound to come in, and starts recording
// from just before the first of it. Closed, it plays round. With a beat going
// (bar: the frames in a bar) its length is whole bars, the nearest to what
// was played (it records on to the end of the last bar, or what was played
// past it wraps round onto its start), so it stays in time with the beat;
// without one it's as long as you played. Overdub adds on top.
const TH = 0.01;                     // what counts as sound (a peak), and a rise of three times the recent level
class Looper extends AudioWorkletProcessor {
  constructor() {
    super();
    const N = sampleRate * 40;
    this.buf = [new Float32Array(N), new Float32Array(N)];        // the loop (while recording: from its start on)
    this.R = 2048;
    this.ring = [new Float32Array(this.R), new Float32Array(this.R)];    // the last moments in, always
    this.lead = Math.round(sampleRate * 0.01);                           // (kept from before the first sound)
    this.TAIL = Math.round(sampleRate * 0.03);
    this.len = 0; this.pos = 0; this.state = 'empty';
    this.inbox = []; this.bar = 0; this.seq = 0;
    this.S = 0; this.E = -1; this.hi = -1; this.dirty = false;
    this.slow = 0; this.act = 0; this.dg = 0; this.tail = 0;
    this.port.onmessage = e => this.inbox.push(e.data);
    this.lastPost = 0;
  }
  process(ins, outs) {
    const i = ins[0], o = outs[0], n = o[0].length;
    while (this.inbox.length) this.apply(this.inbox.shift(), currentFrame);
    const dgStep = 1 / (sampleRate * 0.005), slowK = 1 - Math.exp(-1 / (sampleRate * 0.2)), actK = Math.exp(-1 / (sampleRate * 0.05));
    for (let s = 0; s < n; s++) {
      const f = currentFrame + s;
      if (this.E >= 0 && f >= this.E) this.finish(f);
      const xl = i && i.length ? i[0][s] : 0, xr = i && i.length ? (i[1] || i[0])[s] : 0;
      const peak = Math.max(Math.abs(xl), Math.abs(xr));
      const rise = peak > TH && peak > 3 * this.slow;
      this.slow += (peak - this.slow) * slowK;
      this.act = peak > TH ? 1 : this.act * actK;
      this.ring[0][f % this.R] = xl; this.ring[1][f % this.R] = xr;
      if (this.state === 'armed' && rise) this.start(f);
      else if (this.state === 'rec') { this.put(f, xl, xr); if (f - this.S >= this.buf[0].length - 1) this.close(f, true); }
      const playing = this.state === 'play' || this.state === 'dub';
      this.dg = Math.max(0, Math.min(1, this.dg + (this.state === 'dub' ? dgStep : -dgStep)));
      for (let c = 0; c < 2; c++) {
        let y = 0;
        if (playing) {
          const b = this.buf[c];
          y = b[this.pos];
          const w = Math.max(this.dg, this.tail / this.TAIL);
          if (w > 0) b[this.pos] = y * (1 - 0.03 * this.act * this.dg) + (c ? xr : xl) * w;
        }
        if (o[c]) o[c][s] = y;
      }
      if (playing) { this.pos++; if (this.pos >= this.len) this.pos = 0; if (this.tail > 0) this.tail--; }
    }
    if (currentFrame - this.lastPost > sampleRate / 20) {
      this.lastPost = currentFrame;
      this.port.postMessage({ state: this.state, pos: this.len ? this.pos / this.len : 0, len: this.len / sampleRate, seq: this.seq });
    }
    return true;
  }
  /** A sample of the take, at frame f. */
  put(f, l, r) {
    const k = f - this.S;
    if (k >= 0 && k < this.buf[0].length) { this.buf[0][k] = l; this.buf[1][k] = r; if (k > this.hi) this.hi = k; this.dirty = true; }
  }
  /** The first sound, at frame f: the loop starts just before it (faded in from the quiet there). */
  start(f) {
    this.S = f - this.lead;
    this.state = 'rec'; this.hi = -1;
    for (let g = this.S; g <= f; g++) {
      const fade = Math.min(1, (g - this.S) / this.lead);
      this.put(g, this.ring[0][g % this.R] * fade, this.ring[1][g % this.R] * fade);
    }
  }
  /** Stop recording (asked at frame f). With a beat: whole bars, the nearest (a beat or so over rounds down); then it plays round. */
  close(f, full) {
    if (this.state !== 'rec') return;
    if (this.bar > 0) {
      const d = (f - this.S) / this.bar;
      const k = full ? Math.max(1, Math.floor(d)) : Math.max(1, Math.ceil(d - 0.25));
      this.E = this.S + Math.round(k * this.bar);
      if (this.E <= f) this.finish(f);
    } else { this.E = f; this.finish(f); }
  }
  /** The loop is E − S long: what was played past its end wraps round onto its start; it plays on from frame f. */
  finish(f) {
    const L = Math.max(1, this.E - this.S);
    this.E = -1;
    for (const b of this.buf) for (let k = L; k <= this.hi; k++) { b[k % L] += b[k]; b[k] = 0; }
    this.len = L; this.pos = ((f - this.S) % L + L) % L; this.state = 'play'; this.tail = this.TAIL;
    this.hi = -1;
  }
  apply(m, f) {
    if (m.seq) this.seq = m.seq;
    if (m.cmd === 'arm') { if (this.state === 'empty') { this.state = 'armed'; this.bar = m.bar || 0; } }
    else if (m.cmd === 'grid') { if (this.state === 'armed' || this.state === 'rec') this.bar = m.bar || 0; }
    else if (m.cmd === 'disarm') { if (this.state === 'armed') this.state = 'empty'; }
    else if (m.cmd === 'close') this.close(f, false);
    else if (m.cmd === 'dub') { if (this.len) this.state = 'dub'; }
    else if (m.cmd === 'play') { if (this.len) this.state = 'play'; }
    else if (m.cmd === 'clear') {
      this.state = 'empty'; this.len = 0; this.pos = 0; this.E = -1; this.tail = 0; this.dg = 0; this.hi = -1;
      if (this.dirty) { for (const b of this.buf) b.fill(0); this.dirty = false; }
    }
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
