// audio.ts — UNDERGROWTH's sound engine and its conductor.
//
// THE GRAPH. Eleven layers, each with its own bus: its notes go in, through
// the section's gain (a breakdown drops the drums), through a "duck" that
// dips on every kick (the sidechain pump: chords, arp, lead and bass make
// room for it), and out at the layer's level. Every bus feeds the speakers
// directly ("dry"), a shared reverb and a tempo-synced ping-pong delay:
//
//   kick snare hats perc bass chords lead arp texture rain snails
//     └────┴─────┴────┴────┴─────┴─────┴───┴──────┴──────┴────┘
//                dry ─┐   reverb ─┤   delay ─┤
//      style trim → tone filter → section filter → glue compressor → limiter → ceiling → volume → speakers
//
// ONE CLOCK. A conductor on a 16th-note grid: a timer looks a little ahead
// on the audio clock and schedules every step that falls inside it (a lot
// further ahead in a background tab, where timers only run about once a
// second). Tempo, swing, key and the chord are shared by everything, so
// nothing clashes and nothing drifts: each step's time is the last one's
// plus a 16th, counted on the audio clock itself, never on setTimeout.
//
// PLAYING OFF EACH OTHER. The drums play a fill into chord changes and new
// sections; the bass follows the chord's root and its rhythm locks to the
// kick (and the kick ducks it); the lead and the arp take turns (one busy
// while the other rests); the hats open up as the intensity rises; bars
// group into sections (intro, groove, build, drop, breakdown).
//
// RAIN falls on the same 16ths as everything else: each step of a two-bar
// pattern has its place in the order the drops come, so turning it up adds
// drops (on the eighths first) without moving the ones already falling; a
// drop in a puddle plips on a note of the chord, and the soft hiss beneath
// dips with the kick. SNAILS each hold a note of the chord, gliding to the
// nearest note of each new chord and now and then crawling a note up or
// down.
//
// THE PICTURE follows the sound: each note goes into a queue with the time
// it will be heard, and the picture acts it out at that moment.

import { LAYERS, RAIN_FALL, amounts, smooth, type BeatEvent, type EventType, type Layer, type Mix, type Section } from './life';
import { KEYS, MOODS, chordOn, chordTones, degreeNote, scaleNotes, tonicFrom, type Chord } from './music';
import { MAYBES, STYLES, barOf, newMotif, type BassSound, type Grid, type Kit, type Motif, type StyleId } from './patterns';
import * as V from './voices';
import { hall, nextTask, noiseBuffer } from '../shared/dsp';

export interface BeatParams {
  intensity: number;  // 0–1
  volume: number;     // 0–1
  mix: Mix;           // each layer 0–1 (after mute and solo)
  style: StyleId;
  bpm: number;
  swing: number;      // 0–1
  kit: Kit;
  bassSound: BassSound;
  busy: number;       // 0–1
  auto: boolean;      // the conductor moves between sections by itself
  key: number;        // index into KEYS
  mood: number;       // index into MOODS
  lead: V.LeadSound;
  arp: V.ArpSound;
  reverb: number;     // 0–1
  delay: number;      // 0–1
  tone: number;       // 0 dark … 1 bright
  night: number;      // 0–1: crickets instead of birds
}

// Each layer's loudness at full, how much it sends to the reverb and the delay, and how much the kick ducks it.
const LEVEL: Mix = { kick: 0.95, snare: 0.62, hats: 0.42, perc: 0.5, bass: 0.8, chords: 0.6, lead: 0.5, arp: 0.42, texture: 0.55, rain: 0.5, snails: 0.5 };
const SEND: Mix = { kick: 0.04, snare: 0.22, hats: 0.08, perc: 0.22, bass: 0, chords: 0.5, lead: 0.42, arp: 0.38, texture: 0.55, rain: 0.25, snails: 0.55 };
const ECHO: Mix = { kick: 0, snare: 0.1, hats: 0.04, perc: 0.2, bass: 0, chords: 0.22, lead: 0.32, arp: 0.28, texture: 0.15, rain: 0.05, snails: 0.18 };
const DUCK: Mix = { kick: 0, snare: 0, hats: 0, perc: 0, bass: 0.3, chords: 0.42, lead: 0.15, arp: 0.25, texture: 0, rain: 0, snails: 0.2 };

/** How much of each layer a section lets through. */
const SECTION_MIX: Record<Section, Mix> = {
  intro: { kick: 0, snare: 0, hats: 0.55, perc: 0.5, bass: 0, chords: 1, lead: 0, arp: 0.7, texture: 1, rain: 1, snails: 1 },
  groove: { kick: 1, snare: 1, hats: 1, perc: 1, bass: 1, chords: 1, lead: 1, arp: 1, texture: 1, rain: 1, snails: 1 },
  build: { kick: 1, snare: 1, hats: 1, perc: 0.8, bass: 0.8, chords: 1, lead: 0, arp: 1, texture: 1, rain: 1, snails: 1 },
  drop: { kick: 1, snare: 1, hats: 1, perc: 1, bass: 1, chords: 1, lead: 1, arp: 1, texture: 1, rain: 1, snails: 1 },
  breakdown: { kick: 0, snare: 0, hats: 0.25, perc: 0.35, bass: 0.6, chords: 1, lead: 1, arp: 1, texture: 1, rain: 0.8, snails: 1 },
};
/** How open the section's filter is (0–1). */
const SECTION_OPEN: Record<Section, number> = { intro: 0.62, groove: 1, build: 0.45, drop: 1, breakdown: 0.55 };
const SECTION_LEN: Record<Section, number> = { intro: 4, groove: 16, build: 4, drop: 16, breakdown: 8 };

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** One of the dragonfly's notes: its step in the two bars, how long, its place in the key, and whether it slides in. */
interface LeadNote { s: number; len: number; deg: number; strong: boolean; glide: boolean }
/** A half-bar rhythm (X a note, - held, . a rest) as notes from step `at`. */
const rhythmAt = (cell: string, at: number): { s: number; len: number }[] => {
  const out: { s: number; len: number }[] = [];
  for (let i = 0; i < cell.length; i++) if (cell[i] === 'X') {
    let len = 1;
    while (cell[i + len] === '-') len++;
    out.push({ s: at + i, len });
  }
  return out;
};
const pickOf = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** How much each 16th of a bar wants a raindrop: the beats most, then the eighths. */
const RAIN_W = [1, 0.3, 0.62, 0.38, 0.9, 0.3, 0.62, 0.42, 1, 0.3, 0.62, 0.38, 0.9, 0.34, 0.68, 0.48];
/** Snail i comes out once the slider passes SNAIL_AT[i]; each sings in its own stretch of notes. */
export const SNAIL_AT = [0, 0.34, 0.67];
const SNAIL_LANE: [number, number][] = [[52, 64], [59, 72], [66, 79]];
/** A snail's note as a height, 0 (low) – 1 (high), for the picture. */
export const snailHeight = (note: number) => Math.min(1, Math.max(0, (note - 52) / 27));

export class BeatAudio {
  ctx: AudioContext | null = null;
  private p: BeatParams;
  /** how much of each layer is present right now (0–1) */
  amt: Mix;
  paused = false;
  private own = true;
  private bank!: V.Bank;
  /** Made ahead by warm() (or at the start): the wind's noise and the room's echo. */
  private made: { wind?: AudioBuffer; room?: AudioBuffer } = {};
  private master!: GainNode;
  private fade = 1;
  private analyser!: AnalyserNode;
  private wave = new Float32Array(1024);
  private inp = {} as Record<Layer, GainNode>;     // where a layer's notes go
  private sec = {} as Record<Layer, GainNode>;     // the section's gain
  private duck = {} as Record<Layer, GainNode>;    // the sidechain
  private bus = {} as Record<Layer, GainNode>;     // the layer's level
  private touchBus!: GainNode;
  private tone!: BiquadFilterNode;
  /** Before the compressor and limiter: each style's level trim, so they all play about as loud. */
  private trim!: GainNode;
  private secFilter!: BiquadFilterNode;
  private wetReturn!: GainNode;
  private dL!: DelayNode;
  private dR!: DelayNode;
  private fb: GainNode[] = [];
  private delayOut!: GainNode;
  private crackleGain!: GainNode;
  private windGain!: GainNode;
  private timer = 0;
  private events: BeatEvent[] = [];

  // ---------- the transport ----------
  private step = 0;          // the next step to schedule (16ths since the start)
  private nextT = 0;         // its time, before swing
  private bar = -1;          // the bar being scheduled
  private patBar = 0;        // bars since the motifs were picked
  section: Section = 'groove';
  private secBar = 0;
  private secLen = 16;
  private pending: Section | null = null;
  private renew = false;     // new motifs at the next bar
  private chord!: Chord;
  private nextChord!: Chord;
  private motif = {} as Record<'kick' | 'snare' | 'hats' | 'perc' | 'bass' | 'stabs', Motif>;
  private grid = {} as Record<'kick' | 'snare' | 'hats' | 'perc' | 'bass' | 'stabs', Grid>;
  private fillFrom = 99;     // this bar's fill starts at this step (99: no fill)
  private openHat: GainNode | null = null;
  /** Which offbeats may open the hat: drawn once a phrase (4 bars), so the groove repeats. */
  private openAt = [1, 1, 1, 1];
  private bassFrom: number | undefined;
  private call: LeadNote[] = [];
  private answer: LeadNote[] = [];
  private leadLast = 0;      // the dragonfly's last note, and when it ended (for its slides)
  private leadEnd = -1;
  private arpShape = 0;
  private birdAt = -1;
  private birdNotes: number[] = [];
  private crickets = 0;      // this bar's crickets (a pattern of steps, as bits)
  private lastStyle: StyleId;
  /** The rain's two-bar pattern: each step's place in the order the drops come, whether it doubles, whether it lands in a puddle. */
  private rainRank: number[] = [];
  private rainTwin: number[] = [];
  private rainPud: number[] = [];
  private rainBed!: GainNode;      // the hiss under the drops (it dips with the kick)
  private snails: { note: number; out: boolean; hum: V.Hum | null }[] = SNAIL_AT.map(() => ({ note: 0, out: false, hum: null }));

  constructor(p: BeatParams) {
    this.p = { ...p, mix: { ...p.mix } };
    this.amt = amounts(p.intensity, p.mix);
    this.lastStyle = p.style;
    this.pickMotifs();
    this.makePhrase();
  }

  get running(): boolean { return !!this.ctx && this.ctx.state === 'running' && !this.paused; }
  /** How long a 16th lasts now (s). */
  get stepDur(): number { return 60 / this.p.bpm / 4; }
  /** The audio clock as heard: what's coming out of the speakers right now. */
  heard(): number {
    if (!this.ctx) return 0;
    const lat = Math.min(0.3, (this.ctx as AudioContext & { outputLatency?: number }).outputLatency || this.ctx.baseLatency || 0);
    return this.ctx.currentTime - lat;
  }
  private get key() { return KEYS[this.p.key] ?? KEYS[0]; }
  private get style() { return STYLES[this.p.style] ?? STYLES.lofi; }

  /**
   * Start the sound. Opened on its own, it makes its own context (from the
   * Start press); reached from the front page it's handed the site's context,
   * already unlocked by the click on its card. `out`: where it plays (the
   * speakers, unless it's the front page's taste of it).
   */
  /**
   * Make the bigger buffers ahead, one at a time with a breath between, so a
   * busy page (the front page's sky) keeps its frames; start() then uses them.
   */
  async warm(ctx: AudioContext): Promise<void> {
    this.bank ??= V.makeBank(ctx); await nextTask();
    this.made.wind ??= noiseBuffer(ctx, 'pink', 8); await nextTask();
    this.made.room ??= hall(ctx, 2.6, 0.4); await nextTask();
  }

  async start(shared?: AudioContext, out?: AudioNode): Promise<void> {
    if (this.ctx) return;
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    this.own = !shared;
    const ctx = (this.ctx = shared ?? new AudioContext({ latencyHint: 'playback' }));
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const flt = (type: BiquadFilterType, f: number, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    this.bank ??= V.makeBank(ctx);

    // --- the end of the chain: tone, the section's filter, glue, a limiter that never lets it clip, volume ---
    this.master = g(0);
    // (gentle and slow, so it holds the mix together without pumping; the
    // browser adds its own make-up gain to both of these)
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -18; glue.knee.value = 12; glue.ratio.value = 1.8; glue.attack.value = 0.025; glue.release.value = 0.3;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.1;
    // a clean ceiling under the limiter: nothing ever gets past 0 dB, and nothing below it is touched
    const clip = ctx.createWaveShaper();
    clip.curve = this.bank.ceiling;
    this.trim = g(1);   // (each style's trim goes in before the limiter, so it holds the peaks)
    this.tone = flt('lowpass', 12000, 0.5);
    this.secFilter = flt('lowpass', 20000, 0.6);
    const sum = g(1);
    sum.connect(this.trim).connect(this.tone).connect(this.secFilter).connect(glue).connect(limiter).connect(g(0.8 * 0.5)).connect(clip).connect(g(2)).connect(this.master).connect(out ?? ctx.destination);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.master.connect(this.analyser);

    // --- reverb: a mid-sized generated room ---
    const wet = g(1);
    const conv = ctx.createConvolver();
    conv.buffer = this.made.room ?? hall(ctx, 2.6, 0.4);
    this.wetReturn = g(0);
    wet.connect(flt('highpass', 180)).connect(conv).connect(this.wetReturn).connect(sum);

    // --- delay: left, then right, each repeat darker; its time follows the tempo ---
    const echoIn = g(1);
    this.dL = ctx.createDelay(3); this.dR = ctx.createDelay(3);
    const lpL = flt('lowpass', 3000), lpR = flt('lowpass', 2400);
    const fbA = g(0.3), fbB = g(0.3);
    this.fb = [fbA, fbB];
    echoIn.connect(flt('highpass', 250)).connect(this.dL).connect(lpL).connect(fbA).connect(this.dR).connect(lpR).connect(fbB).connect(this.dL);
    const merge = ctx.createChannelMerger(2);
    lpL.connect(merge, 0, 0);
    lpR.connect(merge, 0, 1);
    this.delayOut = g(0);
    merge.connect(this.delayOut).connect(sum);
    this.delayOut.connect(g(0.3)).connect(wet);

    // --- the nine buses ---
    for (const L of LAYERS) {
      const i = (this.inp[L] = g(1)), s = (this.sec[L] = g(1)), d = (this.duck[L] = g(1)), b = (this.bus[L] = g(0));
      i.connect(s).connect(d).connect(b);
      b.connect(sum);
      if (SEND[L]) b.connect(g(SEND[L])).connect(wet);
      if (ECHO[L]) b.connect(g(ECHO[L])).connect(echoIn);
    }
    // --- your taps on the ground: always heard, whatever the sliders say ---
    this.touchBus = g(0.7);
    this.touchBus.connect(sum);
    this.touchBus.connect(g(0.5)).connect(wet);
    this.touchBus.connect(g(0.35)).connect(echoIn);

    // --- the forest's bed: wind through the leaves, and the record's crackle ---
    const loop = (buf: AudioBuffer) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; return s; };
    const wind = loop(this.made.wind ?? noiseBuffer(ctx, 'pink', 8));
    const windBp = flt('bandpass', 700, 0.6);
    const windLfo = ctx.createOscillator(), windDepth = g(300);
    windLfo.frequency.value = 0.07;
    windLfo.connect(windDepth).connect(windBp.frequency);
    this.windGain = g(0.35);
    wind.connect(windBp).connect(this.windGain).connect(this.inp.texture);
    const rain = loop(this.made.wind ?? noiseBuffer(ctx, 'pink', 8));
    this.rainBed = g(1);
    rain.connect(flt('highpass', 1100)).connect(flt('lowpass', 7000)).connect(g(0.07)).connect(this.rainBed).connect(this.inp.rain);
    const crackle = loop(this.bank.crackle);
    this.crackleGain = g(0);
    crackle.connect(flt('bandpass', 2500, 0.5)).connect(this.crackleGain).connect(this.inp.texture);

    const t = ctx.currentTime;
    wind.start(t, Math.random() * 4);
    rain.start(t, 4 + Math.random() * 3);
    crackle.start(t, Math.random() * 3);
    windLfo.start(t);
    this.section = this.p.auto ? 'intro' : 'groove';
    this.secBar = -1;
    this.secLen = SECTION_LEN[this.section];
    this.bar = -1;
    this.step = 0;
    this.nextT = t + 0.15;
    this.apply(true);
    this.master.gain.setValueAtTime(0, t);
    this.master.gain.setTargetAtTime(this.masterLevel(), t + 0.05, 1.1);   // a soft fade in
    this.timer = window.setInterval(() => this.tick(), 25);
    await ctx.resume();
    this.tick();
  }

  /** New settings: levels glide; patterns, chords and tempo take them up at the next step or bar. */
  set(p: BeatParams): void {
    this.p = { ...p, mix: { ...p.mix } };
    this.amt = amounts(p.intensity, p.mix);
    if (p.style !== this.lastStyle) { this.lastStyle = p.style; this.renew = true; }
    if (this.ctx) this.apply(false);
  }

  /** Sleep timer: 1 = full volume … 0 = silent (glides). */
  setFade(f: number): void {
    this.fade = f;
    if (this.ctx && !this.paused) this.master.gain.setTargetAtTime(this.masterLevel(), this.ctx.currentTime, 1.5);
  }
  private masterLevel(): number { return Math.pow(this.p.volume, 1.6) * this.fade; }

  private apply(now: boolean): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime, tc = now ? 0.01 : 0.25;
    const p = this.p, a = this.amt;
    for (const L of LAYERS) this.bus[L].gain.setTargetAtTime(LEVEL[L] * a[L], t, tc);
    this.tone.frequency.setTargetAtTime(700 * Math.pow(2, p.tone * 4.8), t, 0.1);
    this.trim.gain.setTargetAtTime(Math.pow(10, this.style.trim / 20), t, 0.3);
    this.wetReturn.gain.setTargetAtTime(0.9 * p.reverb, t, 0.2);
    const d = Math.min(1, p.delay * (0.5 + this.style.delay));
    this.delayOut.gain.setTargetAtTime(0.75 * d, t, 0.2);
    for (const f of this.fb) f.gain.setTargetAtTime(0.18 + 0.42 * d, t, 0.2);
    const beat = 60 / p.bpm;
    this.dL.delayTime.setTargetAtTime(beat * 0.75, t, 0.05);   // a dotted eighth
    this.dR.delayTime.setTargetAtTime(beat * 0.75, t, 0.05);
    const dusty = this.p.kit === 'dusty' || this.p.style === 'lofi' || this.p.style === 'dub';
    this.crackleGain.gain.setTargetAtTime(dusty ? 0.55 : 0.15, t, 0.5);
    this.windGain.gain.setTargetAtTime(0.18 + 0.3 * (1 - smooth(0.3, 0.9, p.intensity)), t, 1);
    if (!this.paused) this.master.gain.setTargetAtTime(this.masterLevel(), t, now ? 0.01 : 0.15);
  }

  // ---------- the conductor ----------
  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || this.paused) return;
    const now = ctx.currentTime;
    // fell behind (the tab was frozen): carry on from now, keeping the count of steps
    if (this.nextT < now - 0.05) {
      const sd = this.stepDur;
      const skip = Math.ceil((now + 0.05 - this.nextT) / sd);
      for (let i = 0; i < skip; i++) { if (this.step % 16 === 15) this.bar++; this.step++; }
      this.nextT += skip * sd;
    }
    // (a quarter of a second ahead: enough that a slow moment on a phone never makes a note late)
    const ahead = document.hidden ? 1.6 : 0.25;
    while (this.nextT < now + ahead) {
      this.schedule(this.step, this.nextT);
      this.nextT += this.stepDur;
      this.step++;
    }
  }

  /** Where a step lands, with the swing (the off 16ths come a little late). */
  private swung(step: number, t: number): number { return step % 2 ? t + (this.p.swing * this.stepDur) / 3 : t; }

  private pickMotifs(): void {
    const s = this.style;
    this.motif = {
      kick: newMotif(s.kick, this.motif.kick), snare: newMotif(s.snare, this.motif.snare), hats: newMotif(s.hats, this.motif.hats),
      perc: newMotif(s.perc, this.motif.perc), bass: newMotif(s.bassLine, this.motif.bass), stabs: newMotif(s.stabs, this.motif.stabs),
    };
    this.arpShape = Math.floor(Math.random() * 3);
    this.patBar = 0;
  }

  /**
   * A new tune for the dragonfly: a two-bar call and a two-bar answer, made of
   * the style's half-bar rhythms. The first rhythm comes back (the second time
   * a step or two away), so it's a tune you could hum rather than a wander. The
   * line moves mostly by steps, turns back after a leap, and each phrase ends on
   * a held note: the call on the chord's 3rd or 5th (a question), the answer on
   * the root (home). The answer's first bar is the call's.
   */
  private makePhrase(): void {
    const cells = this.style.lead;
    const ends = cells.filter(c => c.split('X').length === 2);   // one held note: how a phrase ends
    const a = pickOf(cells);
    const rhythm = [a, Math.random() < 0.6 ? a : pickOf(cells), Math.random() < 0.35 ? a : pickOf(cells), ends.length ? pickOf(ends) : 'X-------'];
    let deg = Math.random() < 0.5 ? 2 : 4, leap = 0;
    const step = () => {
      let i = leap >= 3 ? -1 : leap <= -3 ? 1 : pickOf([0, 1, -1, 1, -1, 1, -1, 2, -2, 2, -2, 3, -3, 4]);
      if ((deg > 5 && i > 0) || (deg < 1 && i < 0)) i = -i;      // stay in the middle of its range
      deg = Math.max(-2, Math.min(8, deg + i));
      leap = i;
    };
    const half = (h: number, cell: string, first: LeadNote[] | null, last: boolean, home: number): LeadNote[] => {
      const shift = pickOf([-2, -1, 1, 2]);
      const ns = rhythmAt(cell, h * 8);
      return ns.map((n, i) => {
        if (first?.[i]) deg = Math.max(-2, Math.min(8, first[i].deg + shift));   // the same rhythm again: the same shape, moved
        else if (h + i > 0) step();
        if (last && i === ns.length - 1) deg = [home, home + 7, home - 7].filter(x => x >= -2 && x <= 8).reduce((b, x) => (Math.abs(x - deg) < Math.abs(b - deg) ? x : b));
        return { ...n, deg, strong: n.s % 4 === 0 || n.len >= 4, glide: false };
      });
    };
    const h0 = half(0, rhythm[0], null, false, 0);
    const h1 = half(1, rhythm[1], rhythm[1] === rhythm[0] ? h0 : null, false, 0);
    const at = { deg, leap };
    // it darts: now and then a note slides in from the one before (a step or two, straight after it)
    const glides = (ph: LeadNote[], from: number) => ph.forEach((n, i) => {
      const p = ph[i - 1];
      if (i >= from) n.glide = !!p && p.s + p.len === n.s && Math.abs(n.deg - p.deg) >= 1 && Math.abs(n.deg - p.deg) <= 2 && Math.random() < 0.4;
    });
    this.call = [...h0, ...h1, ...half(2, rhythm[2], null, false, 0), ...half(3, rhythm[3], null, true, Math.random() < 0.5 ? 2 : 4)];
    glides(this.call, 0);
    deg = at.deg; leap = at.leap;
    const first = h0.length + h1.length;
    this.answer = [...this.call.slice(0, first).map(n => ({ ...n })), ...half(2, rhythm[2], null, false, 0), ...half(3, rhythm[3], null, true, 0)];
    glides(this.answer, first);
  }

  private newBar(t: number): void {
    this.bar++;
    this.patBar++;
    this.secBar++;
    const p = this.p;
    // the section: on to the next one when it's done (or when asked, at this bar)
    if (this.pending) this.enter(this.pending, t);
    else if (this.secBar >= this.secLen) this.enter(this.after(this.section), t);
    else if (this.bar === 0) this.enter(this.section, t);
    if (this.renew) { this.renew = false; this.pickMotifs(); this.makePhrase(); }
    if (this.patBar % 32 === 0) this.makePhrase();   // a new tune now and then (the beat's motifs stay)
    // the chord: one a bar, round the mood's progression
    const mood = MOODS[p.mood] ?? MOODS[0];
    const n = mood.degrees.length;
    const ninth = this.style.ninth;
    this.chord = chordOn(this.key, mood.degrees[this.bar % n], this.chord?.voicing ?? null, ninth);
    this.nextChord = chordOn(this.key, mood.degrees[(this.bar + 1) % n], this.chord.voicing, ninth);
    // this bar's patterns
    const busy = Math.min(1, Math.max(0, p.busy * (0.45 + 0.6 * p.intensity) + (this.section === 'drop' ? 0.15 : 0) - (this.section === 'intro' || this.section === 'breakdown' ? 0.25 : 0)));
    for (const L of ['kick', 'snare', 'hats', 'perc', 'bass', 'stabs'] as const) this.grid[L] = barOf(this.motif[L], this.patBar, busy, MAYBES[L]);
    if (this.patBar % 4 === 0 || this.bar === 0) this.openAt = this.openAt.map(() => Math.random());
    // a fill into the next section, and now and then at the end of 8 bars
    const last = this.secBar === this.secLen - 1 || !!this.pending;
    this.fillFrom = this.section === 'build' ? 99
      : last && this.section !== 'breakdown' ? (Math.random() < 0.5 ? 8 : 12)
      : this.patBar % 8 === 7 && Math.random() < 0.55 ? 12 : 99;
    if (this.fillFrom < 99 && (this.amt.snare > 0.04 || this.amt.perc > 0.04)) this.emit('fill', this.swung(this.fillFrom, t + this.fillFrom * this.stepDur), 1, this.fillFrom);
    else this.fillFrom = 99;
    // the forest: a bird by day, crickets by night, now and then a leaf, every 8 bars a gust
    this.birdAt = -1;
    if (p.night < 0.5 && Math.random() < 0.4) {
      this.birdAt = Math.floor(rnd(0, 12));
      const high = scaleNotes(this.key, 79, 96);
      let i = Math.floor(rnd(2, high.length - 4));
      this.birdNotes = Array.from({ length: Math.floor(rnd(2, 5)) }, () => high[Math.max(0, Math.min(high.length - 1, (i += Math.round(rnd(-2, 2)))))]);
    }
    this.crickets = 0;
    if (p.night >= 0.5) for (let s = 2; s < 16; s += 4) if (Math.random() < 0.6) this.crickets |= 1 << s;
    if (this.bar % 4 === 2) {
      this.emit('leaf', t + rnd(0, 8) * this.stepDur, rnd(0.4, 1), Math.floor(rnd(0, 1000)));
      if (this.amt.texture > 0.02) V.rustle(this.ctx!, this.inp.texture, t + rnd(0, 6) * this.stepDur, 0.6, this.bank);
    }
    if (this.bar % 8 === 0 && this.bar > 0) {
      this.emit('gust', t, 1, 0);
      this.windGain.gain.setTargetAtTime(0.5 + 0.2 * (1 - p.intensity), t, 0.6);
      this.windGain.gain.setTargetAtTime(0.18 + 0.3 * (1 - smooth(0.3, 0.9, p.intensity)), t + 2.5, 1.2);
    }
    // a reverse swell into a new section (and every 8 bars)
    if ((last || this.patBar % 8 === 7) && this.amt.texture > 0.03 && this.amt.chords > 0.03) {
      V.pad(this.ctx!, this.inp.texture, t + 8 * this.stepDur, 8 * this.stepDur, this.nextChord.voicing, 0.7, p.tone, true);
      this.emit('fx', t + 8 * this.stepDur, 0.7, 0, undefined, 8 * this.stepDur);
    }
    this.rainBar();
    this.snailBar(t);
    this.emit('bar', t, 1, this.bar);
  }

  /** A new rain pattern every eight bars (the shower shifts, but always in time). */
  private rainBar(): void {
    if (this.bar % 8 !== 0 && this.rainRank.length) return;
    const r = () => Array.from({ length: 32 }, () => Math.random());
    this.rainRank = r(); this.rainTwin = r(); this.rainPud = r();
  }

  /** Each bar the snails out take the new chord: the nearest note of it, and now and then they crawl a note up or down. */
  private snailBar(t: number): void {
    const a = this.amt.snails, sec = SECTION_MIX[this.section].snails, ctx = this.ctx!;
    this.snails.forEach((sn, i) => {
      const out = a * sec > SNAIL_AT[i] + 0.01;
      if (!out && !sn.out) return;
      const tones = chordTones(this.chord, SNAIL_LANE[i][0], SNAIL_LANE[i][1]);
      if (!tones.length) return;
      const was = sn.note;
      if (!sn.out) sn.note = tones[Math.floor(tones.length / 2)];
      else {
        let j = tones.reduce((b, x, k) => (Math.abs(x - sn.note) < Math.abs(tones[b] - sn.note) ? k : b), 0);
        if ((this.bar + i * 3) % (3 + i) === 0) j += Math.random() < 0.5 ? -1 : 1;
        sn.note = tones[Math.max(0, Math.min(tones.length - 1, j))];
      }
      sn.hum ??= V.hum(ctx, this.inp.snails, sn.note, this.p.tone);
      if (out && !sn.out) { sn.hum.to(sn.note, t, 0.05); sn.hum.level(1, t, 0.9); }
      else if (!out) sn.hum.level(0, t, 0.7);
      else if (sn.note !== was) sn.hum.to(sn.note, t, 0.9);
      if (out && (sn.note !== was || !sn.out)) this.emit('snail', t, a, i, snailHeight(sn.note), 0.9);
      sn.out = out;
    });
  }

  /** What comes after a section, in Auto; without it, the groove. */
  private after(s: Section): Section {
    if (s === 'build') return 'drop';
    if (!this.p.auto) return 'groove';
    return s === 'intro' ? 'groove' : s === 'groove' ? 'build' : s === 'drop' ? 'breakdown' : 'groove';
  }

  private enter(s: Section, t: number): void {
    this.pending = null;
    this.section = s;
    this.secBar = 0;
    this.secLen = SECTION_LEN[s] * (s === 'groove' && this.bar > 8 ? 0.5 : 1);
    const m = SECTION_MIX[s];
    for (const L of LAYERS) this.sec[L].gain.setTargetAtTime(m[L], t, s === 'drop' ? 0.005 : 0.08);
    const open = SECTION_OPEN[s], f = (k: number) => 300 * Math.pow(2, k * 6);
    if (s === 'build') {
      this.secFilter.frequency.setTargetAtTime(f(0.5), t, 0.3);
      this.secFilter.frequency.setTargetAtTime(f(0.95), t + 2 * 16 * this.stepDur, 16 * this.stepDur * 0.8);
      if (this.amt.texture > 0.02 || this.amt.chords > 0.02) V.riser(this.ctx!, this.inp.texture, t, this.secLen * 16 * this.stepDur, 0.8, this.bank);
    } else this.secFilter.frequency.setTargetAtTime(f(open), t, s === 'drop' ? 0.01 : 0.6);
    if (s === 'drop') V.crash(this.ctx!, this.inp.hats, t, 0.9, this.bank);
    if (s !== 'intro' || this.bar > 0) this.emit(s === 'intro' ? 'groove' : s, t, 1, 0);
  }

  /** Build up and drop (from the next bar). */
  requestBuild(): void { this.pending = this.section === 'build' ? 'drop' : 'build'; }
  /** A breakdown (from the next bar). */
  requestBreakdown(): void { this.pending = 'breakdown'; }
  /** New motifs for every layer (from the next bar). */
  newPattern(): void { this.renew = true; }

  private schedule(step: number, t0: number): void {
    const ctx = this.ctx!;
    const sib = step % 16;
    if (sib === 0) this.newBar(t0);
    const t = this.swung(step, t0);
    const a = this.amt, p = this.p, sd = this.stepDur, kit = p.kit;
    const sec = SECTION_MIX[this.section];
    const on = (L: Layer) => a[L] * sec[L] > 0.01;
    const lastBar = this.secBar === this.secLen - 1;

    // --- kick (it ducks the others: the sidechain) ---
    let k = this.grid.kick[sib];
    if (this.section === 'build' && lastBar && sib >= 8) k = null;          // the kick drops out just before the drop
    if (this.section === 'build' && this.secBar === 2 && sib % 4 === 0) k = { k: 'X', v: 0.85 };
    if (k && on('kick')) {
      V.kick(ctx, this.inp.kick, t, k.v, kit, this.bank);
      this.emit('kick', t, k.v * a.kick, sib);
      const rel = Math.min(0.16, sd * 1.4);
      for (const L of LAYERS) if (DUCK[L]) {
        // (dipping over ~25 ms, not at once: a sudden dip clicks on a low bass)
        const g = this.duck[L].gain, depth = DUCK[L] * k.v * a.kick;
        g.setTargetAtTime(1 - depth, t, 0.009);
        g.setTargetAtTime(1, t + 0.035, rel / 2.2);
      }
      if (on('rain')) {
        const g = this.rainBed.gain;
        g.setTargetAtTime(1 - 0.55 * k.v * a.kick, t, 0.012);
        g.setTargetAtTime(1, t + 0.04, sd);
      }
    }

    // --- snare, and the fills ---
    if (this.section === 'build' && on('snare')) {
      // the roll: quarters, then eighths, then sixteenths, louder and louder
      const every = this.secBar < this.secLen - 2 ? 4 : this.secBar < this.secLen - 1 ? 2 : 1;
      if (sib % every === 0) {
        const v = 0.35 + 0.6 * ((this.secBar * 16 + sib) / (this.secLen * 16));
        V.snare(ctx, this.inp.snare, t, v, kit, this.bank, every === 4 && sib % 8 === 4 ? 'snare' : 'ghost');
        this.emit('snare', t, v * a.snare, sib);
      }
    } else if (sib >= this.fillFrom) {
      this.fill(sib, t);
    } else {
      const s = this.grid.snare[sib];
      if (s && on('snare')) {
        const kind: V.SnareKind = s.k === 'g' ? 'ghost' : s.k === 'r' ? 'rim' : this.style.clap ? 'clap' : 'snare';
        V.snare(ctx, this.inp.snare, t, s.v, kit, this.bank, kind);
        this.emit(kind === 'snare' ? 'snare' : kind, t, s.v * a.snare * (kind === 'ghost' ? 0.4 : 1), sib);
      }
    }

    // --- hats: they open up as the intensity rises ---
    const h = this.grid.hats[sib];
    if (h && on('hats') && !(sib >= this.fillFrom && sib % 2)) {
      const openness = smooth(0.45, 1, p.intensity) * (this.section === 'drop' ? 1 : 0.8);
      let open = h.k === 'o' || h.k === 'p';
      if (!open && sib % 4 === 2 && this.openAt[sib >> 2] < 0.35 * openness) open = true;
      if (this.openHat && !open) { V.choke(this.openHat, t); this.openHat = null; }
      const g = V.hat(ctx, this.inp.hats, t, h.v * (sib % 4 === 0 ? 1 : 0.8), kit, this.bank, open, openness);
      if (open) this.openHat = g;
      this.emit(open ? 'ohat' : 'hat', t, h.v * a.hats, sib);
    }

    // --- perc ---
    const pc = this.grid.perc[sib];
    if (pc && on('perc') && sib < this.fillFrom) {
      const kind = pc.k as V.PercKind;
      const tom = kind === 't' ? tonicFrom(this.key, 43) + (sib > 8 ? 0 : 7) : tonicFrom(this.key, 79) + (sib % 8 === 6 ? 7 : 0);
      V.perc(ctx, this.inp.perc, t, pc.v, kind, tom, this.bank);
      this.emit('perc', t, pc.v * a.perc, 'swtk'.indexOf(kind));
    }

    // --- bass: the chord's root (or its fifth, octave, third), as long as till the next note ---
    const b = this.grid.bass[sib];
    if (b && b.k !== '~' && on('bass')) {
      const root = this.chord.root;
      const note = b.k === '5' ? root + 7 : b.k === 'O' ? root + 12 : b.k === '3' ? root + (((this.chord.tones[1] - root) % 12) + 12) % 12 : root;
      let len = 1;
      while (sib + len < 16 && !this.grid.bass[sib + len] && len < 8) len++;
      const slideNext = this.grid.bass[sib + len]?.k === '~';
      const cap = p.bassSound === 'sub' ? 8 : p.bassSound === 'acid' ? (slideNext ? len + 1 : 2) : 3;
      const dur = Math.min(len, cap) * sd * (p.bassSound === 'sub' ? 0.92 : 0.8);
      const from = this.grid.bass[sib - 1]?.k === '~' ? this.bassFrom : undefined;
      V.bass(ctx, this.inp.bass, t, dur, note, b.v, p.bassSound, p.tone, from, b.k === 'R' && sib % 4 === 0);
      this.bassFrom = note;
      this.emit('bass', t, b.v * a.bass, note, (note - 28) / 30, dur);
    }

    // --- chords ---
    if (on('chords')) {
      const play = this.style.chords;
      if (play === 'pad' && sib === 0) {
        const dur = 16 * sd;
        V.pad(ctx, this.inp.chords, t, dur, this.chord.voicing, 0.9, p.tone);
        this.emit('chord', t, a.chords, this.bar % (MOODS[p.mood] ?? MOODS[0]).degrees.length, this.chord.degree / 7, dur);
      } else if (play !== 'pad') {
        const c = this.grid.stabs[sib];
        if (c) {
          if (play === 'keys') V.keys(ctx, this.inp.chords, t, this.chord.voicing, c.v, p.tone, 8 * sd);
          else V.stab(ctx, this.inp.chords, t, this.chord.voicing, c.v, p.tone, p.style === 'dub' ? 0.16 : 0.22);
          this.emit('chord', t, c.v * a.chords, this.bar % (MOODS[p.mood] ?? MOODS[0]).degrees.length, this.chord.degree / 7, sd * 2);
        }
      }
    }

    // --- lead and arp take turns ---
    const cyc = this.patBar % 8;
    const leadBusy = on('lead');
    const arpBusy = on('arp');
    const leadBars = arpBusy ? cyc === 0 || cyc === 1 || cyc === 4 || cyc === 5 : true;
    if (leadBusy && leadBars) {
      const phrase = cyc >= 4 ? this.answer : this.call;
      const at = (cyc % 2) * 16 + sib;
      phrase.forEach((n, i) => { if (n.s === at) this.leadNote(phrase, i, t); });
    }
    if (arpBusy) {
      const thin = leadBusy && leadBars;              // the lead is singing: the arp stays out of its way
      const rate = thin ? 4 : p.busy * (0.5 + p.intensity) > 0.55 ? 1 : 2;
      if (sib % rate === 0) {
        const notes = chordTones(this.chord, 62, 86).slice(0, p.intensity > 0.85 ? 8 : 5);
        const n = notes.length, i = sib / rate;
        const shape = this.arpShape;
        const j = shape === 0 ? i % n : shape === 1 ? n - 1 - (i % n) : (() => { const q = i % (2 * n - 2 || 1); return q < n ? q : 2 * n - 2 - q; })();
        const note = notes[Math.max(0, Math.min(n - 1, j))];
        const v = (thin ? 0.5 : sib % 4 === 0 ? 0.9 : 0.7) * rnd(0.9, 1);
        V.arp(ctx, this.inp.arp, t, note, v, p.arp, p.tone);
        this.emit('arp', t, v * a.arp, j, (note - 60) / 26);
      }
    }

    // --- rain: on the 16ths, the beats and eighths first ---
    if (on('rain') && this.rainRank.length) {
      const j = (this.bar % 2) * 16 + sib, w = RAIN_W[sib], amt = a.rain * sec.rain;
      if (this.rainRank[j] < Math.pow(amt, 0.8) * (0.15 + 0.95 * w)) {
        const v = (0.4 + 0.6 * w) * rnd(0.8, 1);
        const pud = this.rainPud[j] < 0.4;
        const tones = pud ? chordTones(this.chord, 84, 98) : [];
        V.drop(ctx, this.inp.rain, t, v, this.bank, tones.length ? tones[(j * 3) % tones.length] : null);
        this.emit('rain', t, v * a.rain, pud ? 1 : 0);
        if (amt > 0.55 && this.rainTwin[j] < (amt - 0.55) * 0.6) {
          V.drop(ctx, this.inp.rain, t + sd / 2, v * 0.6, this.bank, null);
          this.emit('rain', t + sd / 2, v * 0.6 * a.rain, 0);
        }
      }
    }

    // --- the forest ---
    if (on('texture')) {
      if (sib === this.birdAt && this.birdNotes.length) {
        V.bird(ctx, this.inp.texture, t, this.birdNotes, sd * 0.5, 0.9);
        this.emit('bird', t, a.texture, this.birdNotes.length, (this.birdNotes[0] - 79) / 17);
      }
      if (this.crickets & (1 << sib)) {
        V.cricket(ctx, this.inp.texture, t, tonicFrom(this.key, 96) + 7, 0.8, 3, sd / 3);
        this.emit('cricket', t, a.texture, sib);
      }
    }
  }

  /** A drum fill: toms walking down, the snare rolling into the next bar. */
  private fill(sib: number, t: number): void {
    const ctx = this.ctx!;
    const n = 16 - this.fillFrom, i = sib - this.fillFrom;
    const v = 0.55 + 0.4 * (i / n);
    if (this.amt.perc > 0.02 && (i % 2 === 0 || n <= 4)) {
      const toms = [12, 7, 5, 0].map(x => tonicFrom(this.key, 43) + x);
      V.perc(ctx, this.inp.perc, t, v, 't', toms[Math.min(3, Math.floor((i / n) * 4))], this.bank);
      this.emit('perc', t, v * this.amt.perc, 2);
    }
    if (this.amt.snare > 0.02 && (i % 2 === 1 || i >= n - 2)) {
      V.snare(ctx, this.inp.snare, t, v * 0.8, this.p.kit, this.bank, i >= n - 1 ? 'snare' : 'ghost');
      this.emit('snare', t, v * this.amt.snare, sib);
    }
  }

  /** Where one of the dragonfly's notes falls: a strong one (on a beat, or held) on the chord's own notes (a long one on its triad), the others on the key. */
  private leadPitch(n: LeadNote, chord: Chord): number {
    const note = degreeNote(this.key, n.deg, tonicFrom(this.key, 67));
    if (!n.strong) return note;
    const pcs = chord.tones.slice(0, n.len >= 6 ? 3 : 4);
    let best = note, bd = 99;
    for (let x = 62; x <= 90; x++) if (pcs.includes(x % 12) && Math.abs(x - note) < bd) { bd = Math.abs(x - note); best = x; }
    return best;
  }

  /** One of the dragonfly's notes. A quick one just before a strong one leans into it from a step away (from the side it came from). */
  private leadNote(ph: LeadNote[], i: number, t: number): void {
    const n = ph[i], next = ph[i + 1];
    let note = this.leadPitch(n, this.chord);
    if (!n.strong && next && next.s - (n.s + n.len) <= 1) {
      const to = this.leadPitch(next, Math.floor(next.s / 16) === Math.floor(n.s / 16) ? this.chord : this.nextChord);
      const sc = scaleNotes(this.key, to - 5, to + 5), j = sc.indexOf(to);
      if (j > 0 && j < sc.length - 1 && Math.abs(note - to) !== 1 && Math.abs(note - to) !== 2) note = this.leadLast > to ? sc[j + 1] : sc[j - 1];
    }
    const dur = n.len * this.stepDur * 0.92;
    const from = n.glide && this.leadEnd > t - 0.04 && note !== this.leadLast && Math.abs(note - this.leadLast) <= 5 ? this.leadLast : null;
    const v = n.s % 16 === 0 ? 1 : n.strong ? 0.9 : 0.74;
    V.lead(this.ctx!, this.inp.lead, t, dur, note, v, this.p.lead, this.p.tone, this.bank, from);
    this.leadLast = note; this.leadEnd = t + dur;
    this.emit('lead', t, this.amt.lead, note, (note - 60) / 30, dur);
  }

  // ---------- you ----------
  /** The next 16th from now (and its step), so a tap is always in time. */
  private nextStep(): { t: number; step: number } {
    const now = this.ctx!.currentTime + 0.012;
    const sd = this.stepDur;
    let st = this.step, t = this.nextT;
    while (t - sd > now && st > 0) { t -= sd; st--; }
    return { t: this.swung(st, t), step: st };
  }

  /** A tap on the ground: a note of the chord (higher up the screen, higher the note), on the next 16th. */
  touch(x: number, y: number): void {
    if (!this.running) return;
    const { t } = this.nextStep();
    const tones = chordTones(this.chord, 60, 86);
    const note = tones[Math.max(0, Math.min(tones.length - 1, Math.floor((1 - y) * tones.length)))];
    V.arp(this.ctx!, this.touchBus, t, note, 0.8, 'bell', this.p.tone);
    this.emit('touch', t, 0.8, note, (note - 60) / 26, undefined, x, y);
  }

  /** A tap on a creature: it answers in its own voice, on the next 16th. A mushroom plays its own note (`p`: 0 the biggest, lowest … 1 the smallest, highest). */
  poke(kind: number, x: number, y: number, p?: number): void {
    if (!this.running) return;
    const ctx = this.ctx!, { t } = this.nextStep();
    const out = this.touchBus, root = tonicFrom(this.key, 60);
    switch (kind) {
      case 0: V.perc(ctx, out, t, 0.9, 'w', root - 5, this.bank); break;                 // a beetle: a knock
      case 1: for (let i = 0; i < 4; i++) V.perc(ctx, out, t + i * this.stepDur / 2, 0.7, 's', 0, this.bank); break; // ants: a scurry
      case 2: chordTones(this.chord, 72, 90).slice(0, 4).forEach((n, i) => V.arp(ctx, out, t + i * this.stepDur / 2, n, 0.7, 'bell', this.p.tone)); break; // a ladybug flies off
      case 3: V.cricket(ctx, out, t, tonicFrom(this.key, 96) + 7, 1.4, 4, this.stepDur / 3); break;  // a cricket
      case 4: {                                                                            // a mushroom: its note, like a marimba's
        const notes = scaleNotes(this.key, 52, 84);
        V.mallet(ctx, out, t, notes[Math.round((p ?? 0.5) * (notes.length - 1))], 0.9, this.bank);
        break;
      }
      default: V.arp(ctx, out, t, chordTones(this.chord, 76, 92)[0] ?? 84, 0.7, 'glass', this.p.tone);
    }
    this.emit('poke', t, 0.8, kind, undefined, undefined, x, y);
  }

  // ---------- the picture's side ----------
  private emit(type: EventType, t: number, vel: number, idx: number, pitch?: number, dur?: number, x?: number, y?: number): void {
    this.events.push({ t, type, vel, idx, pitch, dur, x, y });
    if (this.events.length > 600) this.events.splice(0, this.events.length - 600);
  }

  /** Events whose moment has come (as heard); stale ones are dropped. */
  takeEvents(now: number): BeatEvent[] {
    if (!this.events.length) return [];
    const due: BeatEvent[] = [];
    const later: BeatEvent[] = [];
    // a raindrop is handed over a moment early: the picture shows it falling, to land as it's heard
    for (const e of this.events) (e.t <= now || (e.type === 'rain' && e.t <= now + RAIN_FALL) ? due : later).push(e);
    this.events = later;
    return due.filter(e => now - e.t < 0.5);
  }

  /** The chord playing now (its place in the progression), for the flowers' colour. */
  get chordIndex(): number { const n = (MOODS[this.p.mood] ?? MOODS[0]).degrees.length; return ((this.bar % n) + n) % n; }
  /** Where we are in the bar now (0–1), as heard. */
  beatPhase(): number {
    if (!this.ctx) return 0;
    const sd = this.stepDur, t = this.heard();
    const steps = this.step - (this.nextT - t) / sd;
    return (((steps / 4) % 1) + 1) % 1;
  }

  /** How loud it is right now, 0–1 (roughly). */
  level(): number {
    if (!this.running) return 0;
    this.analyser.getFloatTimeDomainData(this.wave);
    let s = 0;
    for (let i = 0; i < this.wave.length; i++) s += this.wave[i] * this.wave[i];
    return Math.min(1, Math.sqrt(s / this.wave.length) * 3);
  }
  /** The loudest sample in the last stretch (for tests: it should never reach 1). */
  peak(): number {
    if (!this.ctx) return 0;
    this.analyser.getFloatTimeDomainData(this.wave);
    let m = 0;
    for (let i = 0; i < this.wave.length; i++) m = Math.max(m, Math.abs(this.wave[i]));
    return m;
  }

  /** Fade out (over about 4 × `fade` seconds) and stop. */
  async pause(fade = 0.12): Promise<void> {
    if (!this.ctx || this.paused) return;
    this.paused = true;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0, t, fade);
    await new Promise(r => setTimeout(r, fade * 3750));
    if (this.paused && this.own) await this.ctx.suspend();
  }

  stop(): void {
    clearInterval(this.timer);
    if (this.own) void this.ctx?.close();
  }

  async resume(): Promise<void> {
    if (!this.ctx || !this.paused) return;
    this.paused = false;
    await this.ctx.resume();
    const t = this.ctx.currentTime;
    // pick the beat up at the next bar
    this.nextT = t + 0.08;
    this.step = Math.ceil(this.step / 16) * 16;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(this.masterLevel(), t, 0.4);
    this.tick();
  }
}
