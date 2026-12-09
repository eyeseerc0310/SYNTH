// engine.ts (HOMEBASE) — the studio's sound: the groovebox's conductor and
// tracks, the synth, the pedals, the mixer, the speakers, and the patch
// cables between them.
//
// THE PATCH. Every jack is a node: an output jack is where a device's sound
// comes out, an input jack is where it goes in. A cable is a gain from one
// to the other, faded in and out over about 20 ms when it's plugged or
// pulled (no clicks). Sound only reaches you through the speakers' input:
// a chain that isn't patched to them is silent. A cable that would make a
// loop (a device feeding itself) is refused (the desk shows a spark).
//
//   groovebox MAIN, group outs ────┐            ┌─ pedal IN → effect → OUT ─┐
//   synth OUT ─────────────────────┼─ cables ───┤                            ├─ mixer IN 1–3 → faders → MASTER ─ cable ─ speakers IN → limiter → volume
//                                                └────────────────────────────┘
//
// A drum whose group output (KICK, SNARE, HATS, PERC) is patched leaves the
// MAIN mix (as on real gear). The SEQ cable (groovebox SEQ → synth SEQ) is
// not sound: it's what lets the groovebox's SYNTH track play the synth.
//
// ONE CLOCK. A conductor on a 16th-note grid looks a little ahead on the
// audio clock and schedules each step that falls inside it (much further
// ahead while the tab is hidden, where timers run about once a second);
// each step's time is the last one's plus a 16th, counted on the audio
// clock, so nothing drifts. The arpeggiator and the looper's bar lines use
// the same grid. Everything that plays is queued for the picture with the
// moment it's heard.

import { DRUMS, GROUP_OF, GROUPS, PATTERNS, STEPS, TRACKS, type Project, type PedalKind, PEDAL_KINDS } from './model';
import { CHOKES, chokeVoice, drumHit, dropVoice, kitDirt, liveDrumVoices, type DrumVoice } from './drums';
import { Synth } from './synth';
import { notBefore, soon } from './soon';
import { VERB_ROOMS, makePedal, type Pedal } from './pedals';
import { hall, nextTask } from '../shared/dsp';
import { loadWorklets, wav } from './worklet';
import { makeBank, type Bank } from '../forest/voices';

export type HomeEvent =
  | { t: number; k: 'hit'; tr: number; vel: number }
  | { t: number; k: 'note'; n: number; vel: number; dur: number; pg?: number }
  | { t: number; k: 'step'; s: number }
  | { t: number; k: 'bar'; pat: number; pos: number }
  | { t: number; k: 'tick'; beat: number };

const VEL = [0, 0.45, 0.72, 1];
// ---------- the mix: headroom on each bus, then the master ----------
/** The drums' bus and the synth's (peaks around −6 dB with everything playing; the synth sits a few dB under the drums). */
const DRUM_BUS = 0.5, SYNTH_BUS = 1.5;
/** What goes into the master's clipper (after the compressor): the level heard. */
const MASTER_TRIM = 1.12;
/** The master's soft clipper over ±4: straight up to 0.8, then easing into 0.98 (so nothing ever reaches 1.0). */
const SOFT_CLIP = Float32Array.from({ length: 4097 }, (_, i) => {
  const x = ((i / 4096) * 2 - 1) * 4, a = Math.abs(x);
  return Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
});

/** For each drum track, the tracks whose last hit it chokes (see drums.ts `CHOKES`). */
const CHOKE_OF = TRACKS.map(id => (CHOKES[id] ?? []).map(x => TRACKS.indexOf(x)));
const PROB = [1, 0.75, 0.5, 0.25];

// ---------- jacks ----------
export const isOut = (j: string) => /^(gb\.(main|o[0-3]|seq)|syn\.out|pd\.[a-z]+\.out|mx\.out)$/.test(j);
export const isIn = (j: string) => /^(pd\.[a-z]+\.in|mx\.in[0-2]|spk\.in|syn\.seq)$/.test(j);
/** The SEQ jacks carry notes, not sound: they only go to each other. */
export const isSeq = (j: string) => j === 'gb.seq' || j === 'syn.seq';
/** Is the groovebox's SYNTH track patched to the synth? */
export const seqOn = (p: Project) => p.cables.some(c => c.from === 'gb.seq' && c.to === 'syn.seq');
/** Which device a jack is on: gb, syn, pd.<kind>, mx or spk. */
export const deviceOf = (j: string) => (j.startsWith('pd.') ? j.split('.').slice(0, 2).join('.') : j.split('.')[0]);

/** Would a cable from `from` to `to` make a loop (with the cables there already)? */
export function wouldLoop(from: string, to: string, cables: { from: string; to: string }[]): boolean {
  const target = deviceOf(from);
  const seen = new Set<string>();
  const stack = [deviceOf(to)];
  while (stack.length) {
    const d = stack.pop()!;
    if (d === target) return true;
    if (seen.has(d)) continue;
    seen.add(d);
    for (const c of cables) if (deviceOf(c.from) === d) stack.push(deviceOf(c.to));
  }
  return false;
}

export class Studio {
  ctx: AudioContext | null = null;
  p: Project;
  private bank!: Bank;
  /** The reverb pedal's rooms, made ahead by warm() (or else by the pedal at the start). */
  private rooms: ConvolverNode[] = [];
  synth!: Synth;
  pedals = new Map<PedalKind, Pedal>();
  private jacks = new Map<string, GainNode>();
  private wires = new Map<string, GainNode>();             // "from>to" → the cable's gain
  private meters = new Map<string, { a: AnalyserNode; v: number }>();
  private buf = new Float32Array(256);
  private trackOut: GainNode[] = [];                        // each track's level (after mute and solo)
  private toMain: GainNode[] = [];
  private toOwn: GainNode[] = [];
  private dirt: BiquadFilterNode[] = [];                    // the kit's low-pass (on MAIN and each group out)
  private seqAt: number[] = [];                             // when the SEQ cable carried a note (for its light)
  private seqV = 0;
  private chIn: GainNode[] = [];
  private chFader: GainNode[] = [];
  private masterFader!: GainNode;
  private volume!: GainNode;
  private post!: GainNode;                                  // after the limiter (the tape listens here)
  private side!: GainNode;                                  // the metronome and the cat (heard whatever's patched)
  private analyser!: AnalyserNode;
  private wave = new Float32Array(1024);
  private tapeNode: AudioWorkletNode | null = null;   // the recorder (the cassette deck and the WAV)
  private tapeBus!: GainNode;                               // the cassette's tracks playing back (heard, not recorded again)
  private worklets = false;
  timer = 0;
  private events: HomeEvent[] = [];
  /** Each drum's last hit (its gain, and when it started), so the next one can fade it out. */
  private lastHit: (DrumVoice | null)[] = [];
  /** The hits queued ahead of the clock (Stop silences those not yet heard). */
  private queuedHits: DrumVoice[] = [];
  private fadeK = 1;
  vol = 0.8;
  muted = false;

  // ---------- the transport ----------
  playing = false;
  recording = false;
  metronome = false;
  private step = 0;           // the next 16th to schedule, counted from when the clock started
  private nextT = 0;          // its time (before swing)
  private stepZero = 0;       // when step 0 was (for quantizing what you play)
  /** The step playing in the pattern (0–15), and the bar since Play. */
  private patStep = 0;
  chainPos = 0;
  queued: number | null = null;
  private skip = new Set<string>();
  /** Pads held down with FILL on (track → how hard). */
  fills = new Map<number, number>();   // "track:step" hits already played live (recorded just now)
  /** The synth page the keys record onto (REC). */
  page = 0;
  /** The arpeggiator's held notes, and where it is in them. */
  private arpHeld: number[] = [];
  /** HOLD: a key pressed stays down (pressed again, it lets go); and the notes it's holding. */
  hold = false;
  private latched = new Set<number>();
  /** The keys down right now, oldest first (MONO goes back to the last of them when the one playing is let go). */
  private down: number[] = [];
  private arpMode = 'off';
  isLatched(n: number): boolean { return this.latched.has(n); }
  /** HOLD on or off (off lets go of every note it was holding). */
  setHold(on: boolean): void {
    this.hold = on;
    if (on) return;
    const ns = [...this.latched];
    this.latched.clear();
    for (const n of ns) this.letGo(n);
  }
  private arpI = 0;
  private arpLast = -1;

  constructor(p: Project) { this.p = p; }

  get running(): boolean { return !!this.ctx && this.ctx.state === 'running'; }
  get stepDur(): number { return 60 / this.p.bpm / 4; }
  /** What's sounding (for checking it stays bounded): drum voices and their nodes, synth voices. */
  get live(): { drums: number; drumNodes: number; synth: number } { const d = liveDrumVoices(); return { drums: d.voices, drumNodes: d.nodes, synth: this.synth?.liveVoices ?? 0 }; }
  /** The audio clock as heard (minus the output's latency). */
  heard(): number {
    if (!this.ctx) return 0;
    const lat = Math.min(0.3, (this.ctx as AudioContext & { outputLatency?: number }).outputLatency || this.ctx.baseLatency || 0);
    return this.ctx.currentTime - lat;
  }

  /**
   * Make the bigger buffers ahead, one at a time with a breath between, so a
   * busy page (the front page's sky) keeps its frames; start() then uses them.
   */
  async warm(ctx: AudioContext): Promise<void> {
    this.bank ??= makeBank(ctx); await nextTask();
    for (let i = this.rooms.length; i < VERB_ROOMS.length; i++) {
      const buf = hall(ctx, ...VERB_ROOMS[i]); await nextTask();
      const c = ctx.createConvolver();
      c.buffer = buf; await nextTask();   // (the browser readies the echo here)
      this.rooms.push(c);
    }
  }

  /** Start the sound (on the site's context, when given). `out`: where it plays (the speakers, unless it's the front page's taste of it). */
  async start(shared?: AudioContext, out?: AudioNode): Promise<void> {
    if (this.ctx) return;
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    // (20 ms of buffer, not the least the browser can do (10 ms, which is what 'balanced' gets too): with too little, a busy
    // moment on a slower computer or over Bluetooth runs the sound dry and it pops. The beat is set 200 ms ahead; what's
    // played live starts a buffer and 8 ms ahead (soon.ts), so a bigger buffer would make the pads and keys feel late)
    const ctx = (this.ctx = shared ?? new AudioContext({ latencyHint: 0.02 }));
    this.worklets = await loadWorklets(ctx);
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.bank ??= makeBank(ctx);

    // the speakers (the master): a DC blocker, a gentle compressor, a soft clipper that never passes 0.98, the volume
    const spk = g(1);
    this.jacks.set('spk.in', spk);
    const dc = ctx.createBiquadFilter();
    dc.type = 'highpass'; dc.frequency.value = 15; dc.Q.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 2.5; comp.attack.value = 0.012; comp.release.value = 0.25;
    const clip = ctx.createWaveShaper();
    clip.curve = SOFT_CLIP;
    clip.oversample = '2x';
    this.post = g(1);
    this.side = g(1);
    this.volume = g(0);
    // (the clipper's curve spans ±4: a quarter goes in)
    spk.connect(dc).connect(comp).connect(g(MASTER_TRIM / 4)).connect(clip).connect(this.post);
    this.side.connect(dc);
    this.post.connect(this.volume).connect(out ?? ctx.destination);
    this.tapeBus = g(1);
    this.tapeBus.connect(this.volume);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.post.connect(this.analyser);
    if (this.worklets) {
      this.tapeNode = new AudioWorkletNode(ctx, 'hb-tape', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
      this.post.connect(this.tapeNode);
    }

    // the groovebox: each drum track into MAIN, or (its group patched) the group's output; the kit's colour on each
    const lp = () => { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 20000; f.Q.value = 0.5; this.dirt.push(f); return f; };
    const main = g(1), mainSum = g(DRUM_BUS);
    mainSum.connect(lp()).connect(main);
    this.jacks.set('gb.main', main);
    const groups = GROUPS.map((_, i) => { const sum = g(DRUM_BUS), jack = g(1); sum.connect(lp()).connect(jack); this.jacks.set(`gb.o${i}`, jack); return sum; });
    for (let i = 0; i < DRUMS; i++) {
      const tOut = g(0), m = g(1), own = g(0);
      tOut.connect(m).connect(mainSum);
      tOut.connect(own).connect(groups[GROUP_OF[i]]);
      this.trackOut.push(tOut); this.toMain.push(m); this.toOwn.push(own);
    }
    // the synth
    this.synth = new Synth(ctx, this.bank.noise, this.p.synth);
    const synOut = g(SYNTH_BUS);
    this.synth.out.connect(synOut);
    this.jacks.set('syn.out', synOut);
    // the pedals (all eleven exist; only the five on the board can be patched)
    for (const kind of PEDAL_KINDS) {
      const pd = makePedal(ctx, kind, this.worklets, kind === 'verb' && this.rooms.length === VERB_ROOMS.length ? this.rooms : undefined);
      this.pedals.set(kind, pd);
      this.jacks.set(`pd.${kind}.in`, pd.input);
      this.jacks.set(`pd.${kind}.out`, pd.output);
    }
    // the mixer
    const sum = g(1);
    this.masterFader = g(1);
    for (let i = 0; i < 3; i++) {
      const inp = g(1), f = g(1);
      inp.connect(f).connect(sum);
      this.chIn.push(inp); this.chFader.push(f);
      this.jacks.set(`mx.in${i}`, inp);
    }
    const mxOut = g(1);
    sum.connect(this.masterFader).connect(mxOut);
    this.jacks.set('mx.out', mxOut);

    this.sync(true);
    const t = ctx.currentTime;
    this.volume.gain.setValueAtTime(0, t);
    this.volume.gain.setTargetAtTime(this.volLevel(), t + 0.05, 0.4);   // a soft fade in
    this.nextT = t + 0.12;
    this.stepZero = this.nextT;
    this.step = 0;
    this.timer = window.setInterval(() => this.tick(), 25);
    await ctx.resume();
    this.tick();
  }

  /** A new project (loaded, undone): everything follows it. */
  setProject(p: Project): void {
    this.p = p;
    if (this.ctx) { this.synth.set(p.synth); this.sync(false); }
  }

  /** Every level and setting from the project (they glide; cables fade in and out). */
  sync(now = false): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, tc = now ? 0.005 : 0.02, p = this.p;
    const solo = p.tracks.some(x => x.solo);
    for (let i = 0; i < DRUMS; i++) {
      const tr = p.tracks[i];
      const heard = solo ? tr.solo : !tr.mute;
      this.trackOut[i].gain.setTargetAtTime(heard ? tr.vol * tr.vol * 1.2 : 0, t, tc);
      const own = p.cables.some(c => c.from === `gb.o${GROUP_OF[i]}`);
      this.toMain[i].gain.setTargetAtTime(own ? 0 : 1, t, 0.008);
      this.toOwn[i].gain.setTargetAtTime(own ? 1 : 0, t, 0.008);
    }
    const dirt = kitDirt(p.kit);
    for (const f of this.dirt) f.frequency.setTargetAtTime(dirt || 20000, t, 0.02);
    this.synth.set(p.synth);
    for (const pd of p.pedals) {
      const node = this.pedals.get(pd.kind)!;
      node.set(pd.k, p.bpm);
      node.setOn(pd.on);
    }
    const m = p.mixer;
    [m.groove, m.synth, m.aux].forEach((v, i) => this.chFader[i].gain.setTargetAtTime(m.mute[i] ? 0 : v * v * 1.3, t, tc));
    this.masterFader.gain.setTargetAtTime(m.master * m.master * 1.3, t, tc);
    this.patch();
    this.volume.gain.setTargetAtTime(this.volLevel(), t, 0.05);
  }
  private volLevel(): number { return this.muted ? 0 : Math.pow(this.vol, 1.6) * this.fadeK; }
  setVolume(v: number, muted: boolean): void {
    this.vol = v; this.muted = muted;
    if (this.ctx) this.volume.gain.setTargetAtTime(this.volLevel(), this.ctx.currentTime, 0.05);
  }
  /** Fade everything (leaving, the sleep timer): 1 full … 0 silent. */
  fade(k: number, tc = 0.1): void {
    this.fadeK = k;
    if (this.ctx) this.volume.gain.setTargetAtTime(this.volLevel(), this.ctx.currentTime, tc);
  }

  /** Plug and pull cables to match the project (each fades over ~20 ms). */
  private patch(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const want = new Set<string>();
    for (const c of this.p.cables) {
      const a = this.jacks.get(c.from), b = this.jacks.get(c.to);
      if (!a || !b) continue;
      const key = `${c.from}>${c.to}`;
      want.add(key);
      if (this.wires.has(key)) continue;
      const w = ctx.createGain();
      w.gain.value = 0;
      a.connect(w).connect(b);
      w.gain.setTargetAtTime(1, t, 0.006);
      this.wires.set(key, w);
    }
    for (const [key, w] of this.wires) {
      if (want.has(key)) continue;
      this.wires.delete(key);
      w.gain.setTargetAtTime(0, t, 0.006);
      setTimeout(() => w.disconnect(), 80);
    }
  }

  // ---------- the conductor ----------
  private tick(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    // fell behind (the tab was frozen): carry on from now, keeping the count of steps
    if (this.nextT < now - 0.05) {
      const sd = this.stepDur;
      const skip = Math.ceil((now + 0.05 - this.nextT) / sd);
      for (let i = 0; i < skip; i++) this.advance();
      this.nextT += skip * sd;
    }
    const ahead = document.hidden ? 1.6 : 0.2;   // 200 ms: a stall of the page (a busy frame, a GC) shorter than that never reaches the sound
    while (this.nextT < now + ahead) {
      this.schedule(this.nextT);
      this.nextT += this.stepDur;
      this.advance();
    }
  }
  /** On to the next 16th (and at a bar line, maybe the next pattern). */
  private advance(): void {
    this.step++;
    if (!this.playing) return;
    this.patStep = (this.patStep + 1) % STEPS;
    if (this.patStep === 0) this.barLine();
  }
  private barLine(): void {
    const p = this.p;
    if (this.queued !== null) { p.cur = this.queued; this.queued = null; }
    else if (p.chainOn && p.chain.length) { this.chainPos = (this.chainPos + 1) % p.chain.length; p.cur = p.chain[this.chainPos]; }
  }

  private swung(s: number, t: number): number { return s % 2 ? t + (this.p.swing * this.stepDur) / 3 : t; }

  private schedule(t0: number): void {
    const p = this.p, sd = this.stepDur;
    this.stepZero = t0 - this.step * sd;
    const ps = this.patStep;
    const t = this.swung(ps, t0);
    if (this.metronome && this.step % 4 === 0) this.click(t, this.step % 16 === 0);
    if (this.step % 4 === 0) this.events.push({ t, k: 'tick', beat: (this.step / 4) % 4 });
    this.arpTick(t0, sd);
    // pads held with FILL on: a hit on every 16th
    for (const [tr, v] of this.fills) this.hit(tr, t, v);
    if (!this.playing) return;
    if (ps === 0) this.events.push({ t, k: 'bar', pat: p.cur, pos: this.chainPos });
    this.events.push({ t, k: 'step', s: ps });
    const pat = p.pats[p.cur];
    const solo = p.tracks.some(x => x.solo);
    const seq = seqOn(p);
    for (let tr = 0; tr < TRACKS.length; tr++) {
      if (tr >= DRUMS && !seq) break;   // (the synth's pages play only through the SEQ cable)
      const v = pat.vel[tr][ps];
      if (!v) continue;
      const set = p.tracks[tr];
      if (solo ? !set.solo : set.mute) continue;
      if (this.skip.delete(`${tr}:${this.step}`)) continue;
      if (Math.random() >= PROB[pat.prob[tr][ps]]) continue;
      const r = pat.rat[tr][ps];
      for (let j = 0; j < r; j++) {
        const at = t + (j * sd) / r, vel = VEL[v] * Math.pow(0.82, j);
        if (tr >= DRUMS) {
          const n = pat.note[tr - DRUMS][ps];
          if (n) { this.synthNote(n + Math.round((set.pitch - 0.5) * 24), at, vel * (0.4 + 0.6 * set.vol), (sd / r) * (0.35 + set.decay * 1.6), tr - DRUMS); if (this.seqAt.push(at) > 64) this.seqAt.shift(); }
        } else this.hit(tr, at, vel);
      }
    }
  }

  /** A drum hit on track `tr`, at `t`. */
  private hit(tr: number, t: number, vel: number): void {
    const ctx = this.ctx!;
    t = notBefore(ctx, t);   // (a step caught up on after a stall, or a pad: never set for a moment already being played)
    const set = this.p.tracks[tr];
    // a drum that chokes (the kick, the boom, the hats, the toms: CHOKES) cuts its last hit off so it's
    // silent exactly as this one starts, on that hit's own choke gain; the rest ring on under the next
    for (const i of CHOKE_OF[tr]) {
      const h = this.lastHit[i];
      if (h && h.start < t) chokeVoice(h, t);
    }
    const h = drumHit(ctx, this.trackOut[tr], tr, this.p.kit, t, vel, set);
    const prev = this.lastHit[tr];
    if (!prev || t >= prev.start) this.lastHit[tr] = h;
    if (t > soon(ctx)) {
      if (this.queuedHits.length > 48) this.queuedHits = this.queuedHits.filter(q => q.start > ctx.currentTime);
      this.queuedHits.push(h);
    }
    this.events.push({ t, k: 'hit', tr, vel });
  }
  private synthNote(n: number, t: number, vel: number, dur: number, pg?: number): void {
    this.synth.noteOn(n, t, vel);
    this.synth.noteOff(n, t + dur);
    this.events.push({ t, k: 'note', n, vel, dur, pg });
  }

  // ---------- playing live ----------
  /** Hit a pad now (drum tracks 0–15). Recording: it's written to the nearest step. Returns that step, if written. */
  pad(tr: number, vel = 0.85): number | null {
    if (!this.ctx) return null;
    this.hit(tr, soon(this.ctx), vel);
    return this.recordAt(tr, vel);
  }
  /** Hear a drum now (nothing written). */
  preview(tr: number, vel = 0.8): void {
    if (this.ctx) this.hit(tr, soon(this.ctx), vel);
  }
  /** Where something played now lands on the grid (recording only): the step, written in. */
  private recordAt(tr: number, vel: number, note = 0): number | null {
    if (!this.recording || !this.playing || !this.ctx) return null;
    const sd = this.stepDur;
    // the step you meant: the nearest one to what you heard
    const heard = this.heard();
    const k = Math.round((heard - this.stepZero) / sd);
    const at = ((this.patStepAt(k) % STEPS) + STEPS) % STEPS;
    const pat = this.p.pats[this.p.cur];
    pat.vel[tr][at] = vel > 0.9 ? 3 : vel > 0.6 ? 2 : 1;
    pat.prob[tr][at] = 0; pat.rat[tr][at] = 1;
    if (tr >= DRUMS) pat.note[tr - DRUMS][at] = note;
    // (if that step is still to be scheduled this time round, it mustn't play twice)
    if (k >= this.step) this.skip.add(`${tr}:${k}`);
    return at;
  }
  /** The pattern step that absolute step `k` falls on. */
  private patStepAt(k: number): number { return this.patStep + (k - this.step); }

  /** A key on the synth goes down (or the arpeggiator takes it). */
  keyOn(n: number, vel = 0.85, slide = false): number | null {
    if (!this.ctx) return null;
    this.down = this.down.filter(x => x !== n); this.down.push(n);
    let drop: number[] = [];
    if (this.hold) {
      // (held already: a press lets it go; sliding onto it leaves it held)
      if (this.latched.has(n)) { if (slide) return null; this.latched.delete(n); this.letGo(n); return null; }
      // (MONO holds one note: the new one takes the place of the one held, gliding from it)
      if (this.p.synth.mono) { drop = [...this.latched]; this.latched.clear(); }
      this.latched.add(n);
    }
    if (this.p.synth.arp !== 'off') {
      if (!this.arpHeld.includes(n)) this.arpHeld.push(n);
      for (const m of drop) this.letGo(m);
      return null;
    }
    this.synth.noteOn(n, soon(this.ctx), vel);
    for (const m of drop) this.letGo(m);
    this.events.push({ t: this.ctx.currentTime, k: 'note', n, vel, dur: 0.3 });
    return this.recordAt(DRUMS + this.page, vel, n);
  }
  /** A key on the synth comes up. */
  keyOff(n: number): void {
    if (!this.ctx) return;
    const i = this.down.lastIndexOf(n), last = i >= 0 && i === this.down.length - 1;
    if (i >= 0) this.down.splice(i, 1);
    // MONO: letting go of the note playing while other keys are still down goes back to the last of them (legato)
    const s = this.p.synth, back = this.down[this.down.length - 1];
    if (last && back !== undefined && s.mono && s.arp === 'off' && !this.hold && this.synth.held.has(n)) {
      this.synth.noteOn(back, soon(this.ctx));
      return;
    }
    this.letGo(n);
  }
  /** A note lets go (unless HOLD is holding it). */
  private letGo(n: number): void {
    if (!this.ctx || this.latched.has(n)) return;   // (HOLD keeps it)
    this.arpHeld = this.arpHeld.filter(x => x !== n);
    this.synth.noteOff(n, soon(this.ctx));
  }
  allOff(): void { this.arpHeld = []; this.latched.clear(); this.down = []; this.synth?.allOff(); }

  /** The arpeggiator: the held notes, in turn, on the grid. */
  private arpTick(t0: number, sd: number): void {
    const s = this.p.synth;
    // the arp switched on or off while HOLD holds notes: they move across (sounding ↔ arpeggiated)
    if (s.arp !== this.arpMode) {
      const was = this.arpMode, now = soon(this.ctx!);
      this.arpMode = s.arp;
      if (this.latched.size && (was === 'off') !== (s.arp === 'off')) {
        for (const n of this.latched) {
          if (s.arp === 'off') { this.arpHeld = this.arpHeld.filter(x => x !== n); this.synth.noteOn(n, now, 0.8); }
          else { this.synth.noteOff(n, now); if (!this.arpHeld.includes(n)) this.arpHeld.push(n); }
        }
      }
    }
    if (s.arp === 'off' || !this.arpHeld.length) { this.arpI = 0; return; }
    const odd = this.step % 2 === 1;
    const offs = s.arpRate === 0 ? (odd ? [] : [0]) : s.arpRate === 1 ? [0] : s.arpRate === 2 ? (odd ? [1 / 3] : [0, 2 / 3]) : [0, 0.5];
    const gap = s.arpRate === 0 ? 2 * sd : s.arpRate === 1 ? sd : s.arpRate === 2 ? (2 * sd) / 3 : sd / 2;
    const notes: number[] = [];
    const held = [...this.arpHeld].sort((a, b) => a - b);
    for (let o = 0; o < s.arpOct; o++) for (const n of held) notes.push(n + 12 * o);
    for (const off of offs) {
      let n: number;
      if (s.arp === 'up') n = notes[this.arpI % notes.length];
      else if (s.arp === 'down') n = notes[notes.length - 1 - (this.arpI % notes.length)];
      else { do n = notes[Math.floor(Math.random() * notes.length)]; while (notes.length > 1 && n === this.arpLast); }
      this.arpI++;
      this.arpLast = n;
      this.synthNote(n, this.swung(this.step, t0) + off * sd, 0.8, gap * 0.7);
    }
  }

  // ---------- transport ----------
  play(): void {
    if (!this.ctx || this.playing) return;
    // from the next 16th, at the top of the pattern
    this.playing = true;
    this.patStep = 0;
    this.chainPos = 0;
    if (this.p.chainOn && this.p.chain.length) this.p.cur = this.p.chain[0];
  }
  stop(): void {
    this.tapeStop();
    this.playing = false;
    this.recording = false;
    this.queued = null;
    this.skip.clear();
    this.allOff();   // (the synth too: the notes HOLD held, the arp's)
    // what the conductor had already queued, up to 200 ms ahead, doesn't sound after Stop
    if (this.ctx) {
      const now = soon(this.ctx);
      for (const q of this.queuedHits) if (q.start > now) dropVoice(q, now);
      this.queuedHits = [];
      this.lastHit = this.lastHit.map(x => (x && x.start > now ? null : x));
      this.synth?.cancelFrom(now);
      this.events = this.events.filter(e => e.t <= now);   // (nor shows in the picture)
    }
  }
  /** Switch pattern: at once when stopped, at the next bar line while playing. */
  choose(i: number): void {
    if (i < 0 || i >= PATTERNS) return;
    if (this.playing) this.queued = i;
    else this.p.cur = i;
  }
  /** The current place in the pattern (0–15) as heard (for the step lights). */
  heardStep(): number { return this.patStep; }
  /** Seconds to the next bar line, and that moment's audio frame (the looper starts there). */
  nextBar(): { t: number; frame: number; barFrames: number } {
    const ctx = this.ctx!;
    const sd = this.stepDur;
    const toBar = (STEPS - (this.step % STEPS)) % STEPS;
    const t = this.nextT + toBar * sd;
    return { t, frame: Math.round(t * ctx.sampleRate), barFrames: Math.round(STEPS * sd * ctx.sampleRate) };
  }
  stompLooper(): void {
    const lp = this.pedals.get('loop');
    if (!lp?.stomp || !this.ctx) return;
    const b = this.nextBar();
    lp.stomp(b.frame, b.barFrames);
  }

  /** The metronome's click (straight to the speakers, whatever's patched). */
  private click(t: number, down: boolean): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = down ? 1800 : 1200;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.18, t + 0.001);
    g.gain.setTargetAtTime(0, t + 0.001, 0.012);
    o.connect(g).connect(this.side);
    o.start(t); o.stop(t + 0.08);
  }

  // ---------- what the picture needs ----------
  takeEvents(now: number): HomeEvent[] {
    if (!this.events.length) return [];
    const due: HomeEvent[] = [], later: HomeEvent[] = [];
    for (const e of this.events) (e.t <= now ? due : later).push(e);
    this.events = later;
    return due;
  }
  /** How loud a jack is now (0–1, smoothed): for the light along its cables, the meters. */
  level(jack: string): number {
    const ctx = this.ctx;
    if (ctx && jack === 'gb.seq') {
      // the SEQ cable: a pulse for each note it carries
      const now = this.heard();
      if (this.seqAt.some(x => x <= now)) { this.seqAt = this.seqAt.filter(x => x > now); this.seqV = 1; }
      this.seqV *= 0.86;
      return this.seqV;
    }
    const node = this.jacks.get(jack);
    if (!ctx || !node) return 0;
    let m = this.meters.get(jack);
    if (!m) {
      const a = ctx.createAnalyser();
      a.fftSize = 256;
      node.connect(a);
      m = { a, v: 0 };
      this.meters.set(jack, m);
    }
    m.a.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    const rms = Math.min(1, Math.sqrt(s / this.buf.length) * 3.2);
    m.v = rms > m.v ? rms : m.v * 0.9 + rms * 0.1;
    return m.v;
  }
  /** What reaches the speakers: its level (0–1) and the waveform. */
  out(): { rms: number; wave: Float32Array } {
    if (!this.ctx || !this.analyser) return { rms: 0, wave: this.wave };
    this.analyser.getFloatTimeDomainData(this.wave);
    let s = 0;
    for (let i = 0; i < this.wave.length; i++) s += this.wave[i] * this.wave[i];
    return { rms: Math.min(1, Math.sqrt(s / this.wave.length) * 2.5), wave: this.wave };
  }

  // ---------- the cassette: four tracks of tape ----------
  // START runs the tape from the next bar line (starting the beat if it's
  // stopped). On an empty track it records what the speakers play while the
  // other tracks play back (heard, but not recorded again); on a track with
  // a take it just plays them all. A take is trimmed or padded to whole bars,
  // and the tape loops round its longest take.
  tape = { track: 0, state: 'stopped' as 'stopped' | 'play' | 'rec', takes: [null, null, null, null] as (Take | null)[], t0: 0, len: 0 };
  private tapeSrc: AudioBufferSourceNode[] = [];
  private tapeRec: { L: Float32Array[]; R: Float32Array[]; n: number; track: number; bar: number } | null = null;
  /** When the next bar starts (the pattern's step 1). */
  private barStart(): number {
    const sd = this.stepDur;
    return this.nextT + ((STEPS - this.patStep) % STEPS) * sd;
  }
  tapeStart(): 'rec' | 'play' | null {
    const ctx = this.ctx, node = this.tapeNode, tp = this.tape;
    if (!ctx || tp.state !== 'stopped' || this.recBusy) return null;
    const rec = !tp.takes[tp.track];
    if (rec && !node) return null;
    if (!this.playing) this.play();
    const from = this.barStart(), sr = ctx.sampleRate;
    tp.t0 = from;
    tp.len = Math.max(0, ...tp.takes.map(k => k?.len ?? 0));
    tp.takes.forEach((k, i) => {
      if (!k || (rec && i === tp.track)) return;
      const frames = Math.max(1, Math.round(tp.len * sr));
      const b = ctx.createBuffer(2, frames, sr);
      b.copyToChannel(k.L.subarray(0, frames), 0); b.copyToChannel(k.R.subarray(0, frames), 1);
      const src = ctx.createBufferSource();
      src.buffer = b; src.loop = true;
      src.connect(this.tapeBus);
      src.start(from);
      this.tapeSrc.push(src);
    });
    this.tapeBus.gain.cancelScheduledValues(ctx.currentTime);
    this.tapeBus.gain.setValueAtTime(1, ctx.currentTime);
    if (rec && node) {
      const bar = STEPS * this.stepDur, max = Math.round(Math.min(120, bar * 32) * sr);
      this.tapeRec = { L: [], R: [], n: 0, track: tp.track, bar };
      node.port.onmessage = (e: MessageEvent<{ L: Float32Array; R: Float32Array; end: boolean }>) => {
        const r = this.tapeRec;
        if (!r) return;
        r.L.push(e.data.L); r.R.push(e.data.R); r.n += e.data.L.length;
        if (r.n >= max && !e.data.end) { this.tapeStop(); return; }
        if (e.data.end) this.tapeKeep();
      };
      node.port.postMessage({ on: true, at: Math.round(from * sr) });
    }
    tp.state = rec ? 'rec' : 'play';
    return tp.state;
  }
  tapeStop(): void {
    const ctx = this.ctx, tp = this.tape;
    if (!ctx || tp.state === 'stopped') return;
    const now = ctx.currentTime;
    this.tapeBus.gain.setTargetAtTime(0, now, 0.01);
    for (const s of this.tapeSrc) { try { s.stop(now + 0.08); } catch { /* not started */ } }
    this.tapeSrc = [];
    if (tp.state === 'rec' && this.tapeNode) this.tapeNode.port.postMessage({ on: false, at: Math.round(now * ctx.sampleRate) });
    tp.state = 'stopped';
  }
  /** The take just recorded: trimmed or padded to whole bars, onto its track. */
  private tapeKeep(): void {
    const r = this.tapeRec, ctx = this.ctx;
    this.tapeRec = null;
    if (this.tapeNode) this.tapeNode.port.onmessage = null;
    if (!r || !ctx || r.n < 64) return;
    const sr = ctx.sampleRate, barF = r.bar * sr;
    const bars = Math.max(1, Math.round(r.n / barF));
    const n = Math.round(bars * barF);
    const join = (a: Float32Array[]) => { const o = new Float32Array(n); let k = 0; for (const x of a) { if (k >= n) break; o.set(x.subarray(0, n - k), k); k += x.length; } return o; };
    this.tape.takes[r.track] = { L: join(r.L), R: join(r.R), len: n / sr };
  }
  tapeErase(i: number): void { if (this.tape.state === 'stopped') this.tape.takes[i] = null; }
  /** Where the tape is (0–1 round its loop), or −1 stopped. */
  tapePos(): number {
    const tp = this.tape;
    if (tp.state === 'stopped' || !this.ctx) return -1;
    const at = this.heard() - tp.t0;
    if (at < 0) return 0;
    const len = tp.len || STEPS * this.stepDur * 4;
    return (at % len) / len;
  }
  /** The four tracks mixed down (null when the tape's empty). */
  tapeMix(): Blob | null {
    const ctx = this.ctx, takes = this.tape.takes.filter((k): k is Take => !!k);
    if (!ctx || !takes.length) return null;
    const n = Math.max(...takes.map(k => k.L.length));
    const L = new Float32Array(n), R = new Float32Array(n);
    for (const k of takes) for (let i = 0; i < k.L.length; i++) { L[i] += k.L[i]; R[i] += k.R[i]; }
    return wav(L, R, ctx.sampleRate);
  }

  // ---------- recording the speakers to a WAV (when the tape's empty) ----------
  private recBusy = false;
  /** Record `bars` bars from the next bar line; progress goes 0–1. */
  async record(bars: number, progress: (k: number) => void): Promise<Blob | null> {
    const ctx = this.ctx, node = this.tapeNode;
    if (!ctx || !node || this.tape.state !== 'stopped' || this.recBusy) return null;
    this.recBusy = true;
    const from = this.playing ? this.barStart() : ctx.currentTime + 0.05;
    const len = bars * STEPS * this.stepDur + 1.5;   // (and a little of the tail)
    const L: Float32Array[] = [], R: Float32Array[] = [];
    let got = 0;
    const need = Math.round(len * ctx.sampleRate);
    return new Promise(resolve => {
      node.port.onmessage = (e: MessageEvent<{ L: Float32Array; R: Float32Array; end: boolean }>) => {
        L.push(e.data.L); R.push(e.data.R);
        got += e.data.L.length;
        progress(Math.min(1, got / need));
        if (got >= need || e.data.end) {
          node.port.postMessage({ on: false });
          node.port.onmessage = null;
          this.recBusy = false;
          const join = (a: Float32Array[]) => { const o = new Float32Array(need); let k = 0; for (const x of a) { o.set(x.subarray(0, Math.min(x.length, need - k)), k); k += x.length; if (k >= need) break; } return o; };
          resolve(wav(join(L), join(R), ctx.sampleRate));
        }
      };
      node.port.postMessage({ on: true, at: Math.round(from * ctx.sampleRate) });
    });
  }
}

/** A take on the cassette: two channels, a whole number of bars long. */
export interface Take { L: Float32Array<ArrayBuffer>; R: Float32Array<ArrayBuffer>; len: number }
