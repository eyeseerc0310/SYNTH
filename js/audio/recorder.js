// recorder.js — record the synth's output to a WAV file.
//
// A tiny AudioWorklet (recorder-worklet.js) taps the master output and posts
// the raw samples back here in blocks. On stop we write a standard 16-bit
// stereo WAV: a 44-byte header followed by interleaved samples.

export class Recorder {
  constructor(engine) {
    this.e = engine;
    this.node = null;
    this.chunks = [];
    this.recording = false;
    this.frames = 0;
  }

  async ensure() {
    if (this.node) return true;
    const ctx = this.e.ctx;
    if (!ctx.audioWorklet) return false;
    await ctx.audioWorklet.addModule(new URL('./recorder-worklet.js', import.meta.url));
    this.node = new AudioWorkletNode(ctx, 'rec-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
    this.node.port.onmessage = e => {
      if (!this.recording) return;
      this.chunks.push(e.data);
      this.frames += e.data[0].length;
      // Stop at 15 minutes so memory can't run away.
      if (this.frames > this.e.ctx.sampleRate * 900) this.onLimit?.();
    };
    this.e.out.connect(this.node);
    // Keep the node pulled by the graph; its output is silent.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    this.node.connect(mute).connect(ctx.destination);
    return true;
  }

  async start() {
    if (!(await this.ensure())) return false;
    this.chunks = [];
    this.frames = 0;
    this.recording = true;
    this.node.port.postMessage('start');
    return true;
  }

  /** Stop and return the recording as a WAV Blob. */
  stop() {
    if (!this.recording) return null;
    this.recording = false;
    this.node.port.postMessage('stop');
    const blob = encodeWav(this.chunks, this.frames, this.e.ctx.sampleRate);
    this.chunks = [];
    return blob;
  }

  get seconds() { return this.e.ctx ? this.frames / this.e.ctx.sampleRate : 0; }
}

export function encodeWav(chunks, frames, rate) {
  const ch = 2;
  const bytes = frames * ch * 2;
  const buf = new ArrayBuffer(44 + bytes);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); // PCM
  v.setUint16(22, ch, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, bytes, true);
  let o = 44;
  for (const [l, r] of chunks) {
    for (let i = 0; i < l.length; i++) {
      for (const s of [l[i], r[i]]) {
        const x = Math.max(-1, Math.min(1, s));
        v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
        o += 2;
      }
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}
