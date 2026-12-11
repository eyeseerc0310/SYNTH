// audio.ts — the sea's sound engine and its conductor.
//
// THE GRAPH. Twelve layers, each with its own bus (a gain the sliders control).
// Every bus feeds the speakers directly ("dry"), a long generated reverb, and
// for the melodic layers a ping-pong echo:
//
//   waves  music  chimes  fish  turtle  coral  plants  jelly  whale  rain  octopus  bubbles
//     └──────┴──────┴───────┴──────┴──────┴──────┴──────┴──────┴──────┴──────┴────────┘
//                 dry ─┐   reverb ─┤   echo ─┤
//                       master (volume × sleep fade) → soft limiter → speakers
//
// THE CONDUCTOR. A timer (setInterval) looks a little ahead on the audio
// clock and schedules what happens next: waves break on the swell, chords
// change, schools of fish turn and pluck a run of notes, the coral plays a
// melody on a soft flute, the current gusts through the plants and they
// sing a few notes like an aeolian harp, a whale sings. The octopus answers
// each new chord, its arms curling one after another, each a soft watery
// note of the chord (a rippling run), and now and then curls just one; on
// a big moment (thunder, a whale, the biggest wave of a set), or when a
// turtle comes too close, it puffs ink with a deep, muffled swell. At night, stirring the water lights up the
// plankton: tiny high twinkles of the key as your finger moves. A crack in
// the sand lets go bursts of bubbles, and each one pops with a soft "bloop"
// on a note of the chord (more Bubbles, busier); touch a pufferfish and it
// blows itself up with a rising "bwoop".
// In a background tab timers only run about once a second, so we look 4 s
// ahead there and the sound never stutters.
//
// PLAYING OFF EACH OTHER. Things set each other off: a wave crash dips the
// chords for a moment, stirs the plants (a gust), and the wind of it rings the wind chimes; fish answer a bell with a run of
// notes; a bell answers the end of the coral's phrase and a whale's call; the
// fish go quiet while the whale sings; thunder makes everything flinch.
// Every note comes from the key and the chord playing, so it all agrees.
//
// THE PICTURE follows the sound: every event goes into a queue with its time,
// and the picture acts it out at that moment (fish turn on their notes,
// a bubble rises from the coral on each of its notes, lightning flashes before the thunder).

import { Tide, breath, smooth, swellPeriod } from './tide';
import { LAYERS, POKE, amounts, type EventType, type Layer, type Mix, type OceanEvent } from './life';
import { KEYS, chordNotes, midiHz, pick, scaleNotes } from './music';
import * as V from './voices';
import { hall, loopFold, loopTail, nextTask, noiseBuffer } from '../shared/dsp';

export interface OceanParams {
  intensity: number;  // 0–1, the master
  volume: number;     // 0–1
  mix: Mix;           // each layer 0–1
  noiseTone: number;  // 0 dark … 1 bright
  reverb: number;     // 0–1
  echo: number;       // 0–1
  waveSpeed: number;  // 0 slow … 1 fast
  key: number;        // index into KEYS
  pace: number;       // 0 slow chord changes … 1 quicker
}

// Each layer's loudness at full, then how much goes dry / to the reverb / to the echo.
const LEVEL: Mix = { waves: 0.95, music: 0.45, chimes: 0.3, fish: 0.3, turtle: 0.43, coral: 0.11, plants: 0.6, jelly: 0.26, whale: 0.2, rain: 0.42, octopus: 0.19, bubbles: 0.24, eel: 0.2, ray: 0.42 };
const DRY: Mix = { waves: 1, music: 0.6, chimes: 0.4, fish: 0.75, turtle: 0.7, coral: 0.7, plants: 0.8, jelly: 0.4, whale: 0.35, rain: 1, octopus: 0.6, bubbles: 0.7, eel: 0.85, ray: 0.8 };
const SEND: Mix = { waves: 0.22, music: 0.9, chimes: 1, fish: 0.55, turtle: 0.6, coral: 0.7, plants: 0.45, jelly: 1, whale: 1.4, rain: 0.15, octopus: 0.8, bubbles: 0.7, eel: 0.45, ray: 0.6 };
const ECHO: Mix = { waves: 0, music: 0, chimes: 0.45, fish: 0.6, turtle: 0.35, coral: 0.8, plants: 0, jelly: 0.4, whale: 0.3, rain: 0, octopus: 0.45, bubbles: 0.35, eel: 0, ray: 0 };

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const hz = midiHz;

export class OceanAudio {
  ctx: AudioContext | null = null;
  readonly tide = new Tide();
  /** scene time = audio time + offset (so the picture doesn't jump at Start) */
  offset = 0;
  private p: OceanParams;
  /** how much of each layer is present right now (0–1) */
  amt: Mix;
  private master!: GainNode;
  private fade = 1;
  private analyser!: AnalyserNode;
  private wave = new Float32Array(1024);
  private bus = {} as Record<Layer, GainNode>;
  private touchBus!: GainNode;      // your touches on the water
  private touches: number[] = [];   // when, lately (quick taps come out softer)
  private feeding: { u: number; v: number; next: number } | null = null; // a finger held on the water
  private nibbles: { at: number; u: number; v: number }[] = [];          // fish on their way to the food
  private stirV: { src: AudioBufferSourceNode; bp: BiquadFilterNode; g: GainNode; p: StereoPannerNode; last: number; sent: number } | null = null;
  private wetReturn!: GainNode;
  private echoOut!: GainNode;
  private echoFb: GainNode[] = [];
  private duck!: GainNode;          // the chords dip when a wave crashes
  private bedSwell!: GainNode;      // the low surf between waves
  private bedFilter!: BiquadFilterNode;
  private stormGain!: GainNode;
  private padFilter!: BiquadFilterNode;
  private padBreath!: GainNode;
  private eelSwell!: GainNode;      // the eel's low note swells as it opens its mouth (with the pads' breathing)
  private rustleFilter!: BiquadFilterNode;  // water moving through the seagrass
  private rustleGain!: GainNode;
  private buf = {} as Record<'brown' | 'pink' | 'rain', AudioBuffer>;
  private room: ConvolverNode | null = null;   // the hall (made ahead by warm(), or at the start)
  private timer = 0;
  private events: OceanEvent[] = [];
  paused = false;

  // the conductor's memory
  private autoT = 0;
  private waveT = 0;
  private waveHalf = 0;
  private nextChord = 0;
  private chord = 0;
  private keyIdx = 0;
  private next = { chime: 0, pluck: 0, turtle: 0, gust: 0, whale: 0, thunder: 0, jelly: 0, arm: 0, vent: 0 };
  private ventN = 0;                // the vent's bubbles so far (each one's pop is matched to it by number)
  private inkAt = -99;              // when the octopus last puffed its ink
  private twinkleAt = 0;            // the plankton's last twinkle
  /** How much it's night (0–1, from the picture's palette): stirring lights up the plankton. */
  night = 0;
  private mel = { next: 0, left: 0, deg: 7 };
  private hushUntil = 0;

  constructor(p: OceanParams) {
    this.p = { ...p, mix: { ...p.mix } };
    this.amt = amounts(p.intensity, p.mix);
    this.keyIdx = p.key;
  }

  private own = true;      // our own context (suspended when paused), or the site's (only silenced)

  get running(): boolean { return !!this.ctx && this.ctx.state === 'running' && !this.paused; }
  /** The scene's clock while the sound runs. */
  sceneTime(): number { return (this.ctx?.currentTime ?? 0) + this.offset; }
  private get key() { return KEYS[this.keyIdx] ?? KEYS[0]; }
  private get chordNow(): number[] { return this.key.chords[this.chord % this.key.chords.length]; }

  /**
   * Start the sound. Opened on its own, SHALLOWS makes its own context (from
   * the Start press). Reached from the front page it's handed the site's
   * context, already unlocked by the click on its card: then pausing only
   * silences SHALLOWS (the context carries on for the front page's wind).
   * `out`: where it plays (the speakers, unless it's the front page's taste of it).
   */
  async start(sceneNow: number, shared?: AudioContext, out?: AudioNode): Promise<void> {
    if (this.ctx) return;
    // iPad/iPhone: play like music, even in silent mode
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    this.own = !shared;
    const ctx = (this.ctx = shared ?? new AudioContext({ latencyHint: 'playback' }));
    this.offset = sceneNow - ctx.currentTime;
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const flt = (type: BiquadFilterType, f: number, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };

    this.buf.brown ??= noiseBuffer(ctx, 'brown', 12);
    this.buf.pink ??= noiseBuffer(ctx, 'pink', 9);
    this.buf.rain ??= this.rain(ctx, 8);

    // --- master: volume and fade, a gentle limiter, a tap for the picture ---
    this.master = g(0);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.02;
    limiter.release.value = 0.4;
    this.master.connect(limiter).connect(out ?? ctx.destination);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    limiter.connect(this.analyser);

    // --- reverb: a long, dark generated hall ---
    const wet = g(1);
    const conv = this.room ?? ctx.createConvolver();
    conv.buffer ??= hall(ctx, 7);
    this.wetReturn = g(0);
    wet.connect(conv).connect(this.wetReturn).connect(this.master);

    // --- echo: left, then right, then left… each repeat a little darker ---
    const echoIn = g(1);
    const dL = ctx.createDelay(2), dR = ctx.createDelay(2);
    dL.delayTime.value = 0.42;
    dR.delayTime.value = 0.42;
    const lpL = flt('lowpass', 2600), lpR = flt('lowpass', 2200);
    const fbA = g(0.35), fbB = g(0.35);
    this.echoFb = [fbA, fbB];
    echoIn.connect(dL).connect(lpL).connect(fbA).connect(dR).connect(lpR).connect(fbB).connect(dL);
    const merge = ctx.createChannelMerger(2);
    lpL.connect(merge, 0, 0);
    lpR.connect(merge, 0, 1);
    this.echoOut = g(0);
    merge.connect(this.echoOut).connect(this.master);
    this.echoOut.connect(g(0.4)).connect(wet);

    // --- the layers' buses ---
    for (const L of LAYERS) {
      const b = (this.bus[L] = g(0));
      b.connect(g(DRY[L])).connect(this.master);
      b.connect(g(SEND[L])).connect(wet);
      if (ECHO[L]) b.connect(g(ECHO[L])).connect(echoIn);
    }
    this.eelSwell = g(0.5);
    this.eelSwell.connect(this.bus.eel);

    // --- your touches: a little dry, more in the hall and the echo (it carries across the water) ---
    this.touchBus = g(0.5);
    this.touchBus.connect(g(0.7)).connect(this.master);
    this.touchBus.connect(g(0.55)).connect(wet);
    this.touchBus.connect(g(0.25)).connect(echoIn);

    // --- waves: a low bed of surf between the breaking waves ---
    const loop = (buf: AudioBuffer) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; return s; };
    const bedSrc = loop(this.buf.brown);
    this.bedFilter = flt('lowpass', 400, 0.4);
    this.bedSwell = g(0.7);
    bedSrc.connect(this.bedFilter).connect(flt('highpass', 35)).connect(this.bedSwell).connect(g(0.3)).connect(this.bus.waves);
    // a storm's deep rumble
    const rumble = loop(this.buf.brown);
    rumble.playbackRate.value = 0.7;
    this.stormGain = g(0);
    rumble.connect(flt('lowpass', 160)).connect(this.stormGain).connect(this.bedSwell);

    // --- chords: through a filter that slowly moves, a breathing gain and the duck ---
    this.padFilter = flt('lowpass', 1400, 0.3);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.045;
    const lfoDepth = g(380);
    lfo.connect(lfoDepth).connect(this.padFilter.frequency);
    this.padBreath = g(1);
    this.duck = g(1);
    this.padFilter.connect(this.padBreath).connect(this.duck).connect(this.bus.music);

    // --- plants: the hush of water moving through seagrass, rising with each surge ---
    const rustle = loop(this.buf.pink);
    this.rustleFilter = flt('bandpass', 900, 0.9);
    this.rustleGain = g(0);
    rustle.connect(this.rustleFilter).connect(this.rustleGain).connect(g(0.45)).connect(this.bus.plants);
    // --- rain: patter on the surface ---
    const rain = loop(this.buf.rain);
    rain.connect(flt('lowpass', 6500)).connect(this.bus.rain);

    const t = ctx.currentTime;
    for (const s of [bedSrc, rumble, rustle, rain]) s.start(t, Math.random() * 3);
    lfo.start(t);
    this.autoT = this.waveT = t;
    this.waveHalf = Math.floor((this.tide.phase(t + this.offset) - Math.PI / 2) / Math.PI);
    this.nextChord = t + 0.3;
    this.mel.next = t + 8;
    for (const k of Object.keys(this.next) as (keyof typeof this.next)[]) this.next[k] = t + rnd(1, 5);
    this.next.whale = t + rnd(6, 14);
    this.next.thunder = t + rnd(4, 10);
    this.inkAt = t + 5;   // (it comes out before it ever inks)
    this.apply(true);
    this.master.gain.setTargetAtTime(this.masterLevel(), t + 0.05, 1.2); // a slow fade in
    this.timer = window.setInterval(() => this.tick(), 100);
    await ctx.resume();
    this.tick();
  }

  /** New settings: every change glides (nothing jumps). */
  set(p: OceanParams): void {
    const was = this.amt;
    this.p = { ...p, mix: { ...p.mix } };
    this.amt = amounts(p.intensity, p.mix);
    this.tide.target = (2 * Math.PI) / swellPeriod(p.waveSpeed, p.intensity);
    if (!this.ctx) { this.keyIdx = p.key; return; }
    this.apply(false);
    // a layer just turned up from silence: let it speak soon rather than wait out an old gap
    const now = this.ctx.currentTime;
    const wake = (L: Layer, k: keyof typeof this.next) => { if (was[L] < 0.02 && this.amt[L] >= 0.02) this.next[k] = Math.min(this.next[k], now + rnd(0.8, 3)); };
    wake('chimes', 'chime'); wake('fish', 'pluck'); wake('turtle', 'turtle'); wake('plants', 'gust'); wake('jelly', 'jelly'); wake('whale', 'whale'); wake('bubbles', 'vent');
    if (was.coral < 0.02 && this.amt.coral >= 0.02) this.mel.next = Math.min(this.mel.next, now + rnd(1, 3));
  }

  /** Sleep timer: 1 = full volume … 0 = silent (glides). */
  setFade(f: number): void {
    this.fade = f;
    if (this.ctx && !this.paused) this.master.gain.setTargetAtTime(this.masterLevel(), this.ctx.currentTime, 1.5);
  }

  private masterLevel(): number { return Math.pow(this.p.volume, 1.6) * this.fade; }

  private apply(now: boolean): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const p = this.p, a = this.amt;
    const to = (param: AudioParam, v: number, tc: number) => {
      if (now) param.value = v;
      else param.setTargetAtTime(v, t, tc);
    };
    for (const L of LAYERS) to(this.bus[L].gain, a[L] * LEVEL[L], L === 'waves' ? 0.6 : 1);
    to(this.stormGain.gain, smooth(0.8, 1, p.intensity) * 1.3, 1.5);
    to(this.padFilter.frequency, 900 + 1300 * p.intensity, 1);
    to(this.wetReturn.gain, p.reverb * 1.1, 0.6);
    to(this.echoOut.gain, p.echo * 0.7, 0.6);
    for (const fb of this.echoFb) to(fb.gain, 0.2 + 0.32 * p.echo, 0.6);
    if (!now && !this.paused) to(this.master.gain, this.masterLevel(), 0.4);
  }

  // ---------- the conductor ----------

  /** Runs every 100 ms (about once a second in a background tab). */
  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.paused) return;
    const now = ctx.currentTime;
    if (this.stirV && now - this.stirV.last > 2) this.stirEnd(); // a lost finger
    const end = now + (document.hidden ? 4 : 0.6);
    this.feedTick(now, end);
    const p = this.p, a = this.amt, I = p.intensity;

    // 1) the surf bed and the pads' breathing follow the swell, a point every 0.1 s
    if (this.autoT < now) this.autoT = now;
    const toneBase = 220 + 1500 * p.noiseTone;
    const depth = 0.35 + 0.45 * I;
    while (this.autoT < end) {
      const at = this.autoT + 0.1;
      const st = at + this.offset;
      this.tide.step(st, 0.1);
      const s = this.tide.swell(st);
      this.bedSwell.gain.linearRampToValueAtTime(1 - depth + depth * s, at);
      this.bedFilter.frequency.linearRampToValueAtTime(toneBase * (0.5 + 0.25 * I + 0.6 * s), at);
      this.padBreath.gain.linearRampToValueAtTime(0.78 + 0.22 * breath(st), at);
      this.eelSwell.gain.linearRampToValueAtTime(0.3 + 0.7 * breath(st), at);
      // the water surges back and forth twice a swell; the grass hisses as it moves
      const surge = Math.pow(0.5 + 0.5 * Math.sin(this.tide.phase(st) * 2 + 1), 2) * (0.5 + 0.5 * s);
      this.rustleGain.gain.linearRampToValueAtTime(0.2 + 0.8 * surge, at);
      this.rustleFilter.frequency.linearRampToValueAtTime(650 + 1100 * surge, at);
      this.autoT = at;
    }

    // 2) waves: a wave breaks every half swell (big ones on the crest of a set).
    //    We look 3 s further ahead so each wave can build up before it crashes.
    while (this.waveT < end + 3.2) {
      this.waveT += 0.05;
      const half = Math.floor((this.tide.phase(this.waveT + this.offset) - Math.PI / 2) / Math.PI);
      if (half > this.waveHalf) { this.waveHalf = half; this.waveAt(this.waveT, half, now); }
    }

    // 3) chords: a new one every 10–20 s (sooner or later with the pace)
    while (this.nextChord < end) {
      const dur = (10 + Math.random() * 10) * (1.5 - p.pace);
      this.playChord(this.nextChord, dur);
      this.nextChord += dur;
    }

    // 4) the random voices, each a "Poisson process": events at random moments, at a set average rate
    this.next.chime = this.poisson(this.next.chime, end, a.chimes > 0.02 ? 0.04 + 0.4 * a.chimes : 0, t => this.chime(t));
    const hush = now < this.hushUntil ? 0.25 : 1; // the fish go quiet while a whale sings
    this.next.pluck = this.poisson(this.next.pluck, end, a.fish > 0.02 ? (0.06 + 0.32 * a.fish) * hush : 0, t => this.pluckRun(t, -1, 0));
    this.next.turtle = this.poisson(this.next.turtle, end, a.turtle > 0.02 ? 0.04 + 0.12 * a.turtle : 0, t => this.turtleCall(t), 3.5);
    this.next.gust = this.poisson(this.next.gust, end, a.plants > 0.02 ? 0.03 + 0.09 * a.plants : 0, t => this.gust(t, 0.5 + Math.random() * 0.5), 4);
    this.next.whale = this.poisson(this.next.whale, end, a.whale > 0.02 ? 0.006 + 0.016 * a.whale : 0, t => this.whaleSong(t), 25);
    this.next.thunder = this.poisson(this.next.thunder, end, a.rain > 0.2 ? (0.006 + 0.026 * a.rain) * smooth(0.6, 0.95, I) : 0, t => this.thunder(t), 12);
    this.next.arm = this.poisson(this.next.arm, end, a.octopus > 0.02 ? 0.03 + 0.1 * a.octopus : 0, t => this.armNote(t, Math.floor(Math.random() * 8), 0.75), 3);
    this.next.vent = this.poisson(this.next.vent, end, a.bubbles > 0.02 ? 0.1 + 0.5 * a.bubbles : 0, t => this.ventBurst(t, a.bubbles), 0.7);

    // 5) jellyfish sing on the pads' in-breath (every 6 s)
    while (this.next.jelly < end) {
      const st = this.next.jelly + this.offset;
      const peak = Math.ceil((st - 3) / 6) * 6 + 3 - this.offset; // the next moment breath() = 1
      if (peak >= end) { this.next.jelly = peak; break; }
      if (a.jelly > 0.02 && Math.random() < 0.4 + 0.6 * a.jelly) this.jellyNote(peak - 0.4);
      this.next.jelly = peak + 0.5;
    }

    // 6) the coral's melody: short phrases with rests between
    if (a.coral < 0.02) this.mel.next = Math.max(this.mel.next, end);
    while (this.mel.next < end) this.melodyStep(this.mel.next);
  }

  /** Events at random moments, `rate` per second on average, at least `gap` s apart. */
  private poisson(next: number, end: number, rate: number, fire: (t: number) => void, gap = 0.5): number {
    if (rate <= 0) return end + rnd(1, 3);
    while (next < end) {
      fire(next);
      next += Math.max(gap, -Math.log(1 - Math.random()) / rate);
    }
    return next;
  }

  private emit(type: EventType, t: number, note: number, vel: number, pan: number, idx = 0, x?: number, y?: number, dx?: number, dy?: number, who?: number, dur?: number): void {
    this.events.push({ t: t + this.offset, type, note, vel, pan, idx, x, y, dx, dy, who, dur });
    if (this.events.length > 300) this.events.shift(); // nobody's watching (background tab)
  }

  /**
   * The crack in the sand lets go a burst of bubbles: one to five (more, and
   * longer bursts, the more Bubbles there is), a moment apart. Each rises for
   * a second or two and pops with a soft "bloop" on a note of the chord, so a
   * burst pops as a little run, mostly rising; the bigger bubbles are the
   * lower notes. The picture gets each bubble as it leaves the vent ('vent',
   * with how long it rises) and its pop ('bloop', the same number).
   */
  private ventBurst(t: number, amt: number): void {
    const notes = chordNotes(this.chordNow, 70, 93);
    if (!notes.length) return;
    const n = 1 + Math.floor(Math.random() * (1 + 4 * amt));
    let dir = Math.random() < 0.7 ? 1 : -1;
    let i = Math.floor(Math.random() * notes.length);
    const gap = rnd(0.11, 0.2), rise = rnd(1.4, 2.4), pan = rnd(-0.25, 0.25);
    for (let k = 0; k < n; k++) {
      const note = notes[i], vel = rnd(0.55, 0.9) * (k ? 0.85 : 1);
      const leave = t + k * gap * rnd(0.85, 1.15), pop = t + rise + k * gap + rnd(-0.015, 0.015);
      V.bloop(this.ctx!, this.bus.bubbles, pop, hz(note), vel, pan);
      const id = ++this.ventN;
      this.emit('vent', leave, note, vel, pan, id, undefined, undefined, undefined, undefined, undefined, pop - leave);
      this.emit('bloop', pop, note, vel, pan, id);
      const step = Math.random() < 0.8 ? 1 : 2;
      if (i + dir * step < 0 || i + dir * step >= notes.length) dir = -dir; // (turns back at the top or the bottom)
      i = Math.max(0, Math.min(notes.length - 1, i + dir * step));
    }
  }

  private waveAt(tc: number, half: number, now: number): void {
    const a = this.amt;
    if (a.waves < 0.02) return;
    const s = this.tide.swell(tc + this.offset);
    const size = half % 2 === 0 ? 0.55 + 0.45 * s : 0.25 + 0.35 * s; // every other wave is smaller
    // a wave needs time to build; one already about to break (just after Start) is skipped, not rushed
    if (tc - now < 0.9) return;
    const rise = Math.min(1.4 + size * 1.6, tc - now - 0.05);
    const pan = rnd(-0.8, 0.8);
    V.waveBreak(this.ctx!, this.bus.waves, tc - rise, tc, size, pan, this.p.noiseTone, this.buf.pink, this.buf.brown);
    this.emit('wave', tc, 0, size, pan);
    // the crash dips the chords for a breath, then they swell back
    const dip = 1 - 0.22 * size * Math.min(1, a.waves * 1.4);
    this.duck.gain.setTargetAtTime(dip, tc, 0.08);
    this.duck.gain.setTargetAtTime(1, tc + 0.5, 0.9);
    // …and stirs up the rest of the sea
    if (Math.random() < a.plants * 0.4 * size) this.gust(tc + rnd(0.3, 0.9), size);
    if (Math.random() < a.chimes * 0.3 * size) this.windCluster(tc + rnd(0.6, 1.5), 0.55);
    if (size > 0.96 && a.waves > 0.4 && Math.random() < 0.35) this.ink(tc + rnd(0.2, 0.5));
  }

  private playChord(t: number, dur: number): void {
    if (this.keyIdx !== this.p.key) { this.keyIdx = this.p.key; this.chord = 0; } // a new key starts on its home chord
    const n = this.key.chords.length;
    let next = this.chord;
    while (next === this.chord) next = (this.chord + pick([1, 2, -1, 3, -2]) + n) % n;
    this.chord = next;
    const notes = this.chordNow;
    const a = this.amt;
    if (a.octopus > 0.02) this.armRipple(t + 0.3);
    // the eel's low note: the chord's root, down low, held till the next chord (it swells as the eel breathes)
    if (a.eel > 0.02) {
      let root = 36 + (notes[0] % 12);
      if (root > 43) root -= 12;
      V.eelNote(this.ctx!, this.eelSwell, t, hz(root), dur + 0.8, 0.9);
      this.emit('eel', t, root, a.eel, 0);
    }
    if (a.music > 0.02) {
      V.padChord(this.ctx!, this.padFilter, t, notes, dur, hz);
      this.emit('chord', t, notes[0], a.music, 0);
      // a singing bowl on the new root, now and then
      if (Math.random() < a.chimes * 0.4) {
        const root = 48 + (notes[0] % 12);
        const at = t + rnd(0.5, 2);
        V.bowl(this.ctx!, this.bus.chimes, at, hz(root), 0.55, rnd(-0.4, 0.4));
        this.emit('chime', at, root, 0.5, 0, 1);
      }
    }
  }

  private chime(t: number): void {
    const a = this.amt;
    const k = Math.random();
    const vel = rnd(0.35, 0.9);
    const pan = rnd(-0.75, 0.75);
    let note: number;
    if (k < 0.6) {
      note = pick(chordNotes(this.chordNow, 76, 98));
      V.bell(this.ctx!, this.bus.chimes, t, hz(note), vel, pan);
      this.emit('chime', t, note, vel, pan, 0);
    } else if (k < 0.86) {
      this.windCluster(t, vel);
      note = 84;
    } else {
      note = 48 + (this.chordNow[0] % 12);
      V.bowl(this.ctx!, this.bus.chimes, t, hz(note), vel * 0.8, pan);
      this.emit('chime', t, note, vel * 0.7, pan, 1);
    }
    // the fish answer with a run that starts near the bell's note; the jellyfish glow along
    if (Math.random() < a.fish * 0.55) this.pluckRun(t + rnd(0.3, 0.8), -1, note);
    if (Math.random() < a.jelly * 0.5) this.jellyNote(t + rnd(0.2, 0.6));
  }

  /** A breath of wind through the chimes: a few tubes, quickly, in the key's gentlest notes. */
  private windCluster(t: number, vel: number): void {
    if (this.amt.chimes < 0.02) return;
    const inChord = chordNotes(this.chordNow, 79, 96);
    const notes = scaleNotes(this.key, 79, 96).filter(n => inChord.includes(n) || Math.random() < 0.3);
    const centre = rnd(-0.5, 0.5);
    let at = t;
    for (let i = 0, n = 3 + Math.floor(Math.random() * 5); i < n; i++) {
      const note = pick(notes);
      const v = vel * rnd(0.35, 0.9);
      const pan = centre + rnd(-0.3, 0.3);
      V.windChime(this.ctx!, this.bus.chimes, at, hz(note), v * 0.6, pan);
      this.emit('chime', at, note, v * 0.7, pan, 2);
      at += rnd(0.06, 0.24);
    }
  }

  /**
   * A school of fish turns and plays a quick run of notes: the small orange
   * fish on a kalimba, the blue ones on a marimba, the silver ones on glass.
   * (Schools join as the Fish layer grows, so more fish = more voices.)
   */
  private pluckRun(t: number, school: number, near: number, side?: number): void {
    const a = this.amt.fish;
    if (a < 0.02) return;
    const open = [0, ...(a > 0.3 ? [1] : []), ...(a > 0.55 ? [2] : [])];
    const s = school >= 0 ? school : pick(open);
    const [lo, hi, play, gap] = ([[72, 88, V.kalimba, 0.13], [60, 76, V.marimba, 0.15], [84, 98, V.glass, 0.08]] as const)[s];
    const notes = scaleNotes(this.key, lo, hi);
    let i = near ? notes.findIndex(n => n >= near - 12) : Math.floor(Math.random() * notes.length);
    if (i < 0) i = Math.floor(Math.random() * notes.length);
    const dir = Math.random() < 0.5 ? -1 : 1;
    const pan = side ?? rnd(-0.6, 0.6);
    let at = t;
    for (let k = 0, n = 2 + Math.floor(Math.random() * (2 + a * 3)); k < n; k++) {
      i = Math.max(0, Math.min(notes.length - 1, i + dir * (Math.random() < 0.75 ? 1 : 2)));
      const vel = rnd(0.55, 0.95) * (1 - k * 0.08);
      play(this.ctx!, this.bus.fish, at, hz(notes[i]), vel * (s === 2 ? 0.6 : 1), pan + rnd(-0.15, 0.15));
      this.emit('pluck', at, notes[i], vel, pan, s);
      at += gap * rnd(0.8, 1.25);
    }
  }

  /**
   * A turtle calls on its own: the low wooden notes it gives when you touch
   * it, in variations, on the chord now playing (root and fifth, fifth and
   * root, a rise through the chord, an octave leap, a soft double knock).
   * The turtle it belongs to paddles a little faster as it calls.
   */
  private turtleCall(t: number): void {
    const a = this.amt.turtle;
    if (a < 0.02) return;
    const tones = chordNotes(this.chordNow, 43, 67);
    const low = tones.filter(n => n < 58);
    const root = low.length ? pick(low) : tones[0];
    const up = (n: number, k: number) => tones.find(x => x > n + k - 1) ?? n + 12;   // the next chord tone at least k above
    const shapes: number[][] = [
      [root, root + 7], [root + 7, root], [root, up(root, 3), up(up(root, 3), 2)],
      [root, root + 12], [root, root, root + 7], [up(root, 3), root],
    ];
    const notes = pick(shapes);
    const pan = rnd(-0.7, 0.7), gap = rnd(0.15, 0.28), vel = rnd(0.5, 0.85);
    const idx = Math.floor(Math.random() * 3);
    let at = t;
    notes.forEach((n, k) => {
      const v = vel * (k === 0 ? 1 : rnd(0.45, 0.7));
      V.marimba(this.ctx!, this.bus.turtle, at, hz(n), v, pan);
      if (k === 0) this.emit('turtle', at, n, v, pan, idx);
      at += gap * rnd(0.85, 1.2);
    });
  }

  /** A gust of current: the plants whoosh and bend, and the wind may ring the chimes. */
  private gust(t: number, vel: number): void {
    if (this.amt.plants < 0.02) return;
    const dir = Math.random() < 0.5 ? -1 : 1;
    V.swish(this.ctx!, this.bus.plants, t, vel, dir, this.buf.pink);
    // …and the plants sing a few notes of the chord, like an aeolian harp
    const notes = chordNotes(this.chordNow, 55, 74);
    const pickN = notes.sort(() => Math.random() - 0.5).slice(0, 2 + Math.floor(Math.random() * 2)).sort((x, y) => x - y);
    V.aeolian(this.ctx!, this.bus.plants, t, pickN.map(hz), vel * 0.8, dir * 0.4);
    this.emit('gust', t, 0, vel, dir);
    if (Math.random() < this.amt.chimes * 0.6) this.windCluster(t + rnd(1, 1.8), 0.5 * vel);
  }

  private jellyNote(t: number): void {
    const note = pick(chordNotes(this.chordNow, 72, 88));
    const vel = rnd(0.5, 1);
    const pan = rnd(-0.6, 0.6);
    V.jellyTone(this.ctx!, this.bus.jelly, t, hz(note), vel, pan);
    this.emit('jelly', t, note, vel, pan, Math.floor(Math.random() * 8));
  }

  /** One step of the coral's melody: the next note of a phrase, or a rest before a new one. Each note sends up a bubble from a coral head. */
  private melodyStep(t: number): void {
    const a = this.amt, p = this.p;
    if (this.mel.left <= 0) {
      this.mel.left = 3 + Math.floor(Math.random() * 5);
      this.mel.next = t + rnd(2, 8) * (1.5 - a.coral);
      return;
    }
    const notes = scaleNotes(this.key, 62, 81);
    const chordPcs = this.chordNow.slice(1).map(n => n % 12);
    let d = Math.max(0, Math.min(notes.length - 1, this.mel.deg + pick([-2, -1, -1, 0, 1, 1, 2])));
    // end a phrase on a note of the chord: it sounds settled
    if (this.mel.left === 1) {
      for (let k = 0; k < notes.length && !chordPcs.includes(notes[d] % 12); k++) d = (d + 1) % notes.length;
    }
    this.mel.deg = d;
    const note = notes[d];
    const beat = 0.5 * (1.3 - 0.5 * p.pace);
    const dur = beat * pick([1, 1, 2, 2, 3]);
    const vel = rnd(0.6, 0.95);
    const pan = rnd(-0.3, 0.3);
    V.flute(this.ctx!, this.bus.coral, t, hz(note), dur * 0.92, vel, pan, this.buf.pink);
    this.emit('melody', t, note, vel, pan, Math.floor(Math.random() * 16));
    // a bell answers the end of the phrase, an octave up
    if (this.mel.left === 1 && Math.random() < a.chimes * 0.6) {
      V.bell(this.ctx!, this.bus.chimes, t + dur + 0.4, hz(note + 12), 0.5, -pan);
      this.emit('chime', t + dur + 0.4, note + 12, 0.5, -pan, 0);
    }
    this.mel.left--;
    this.mel.next = t + dur;
  }

  /** A whale sings two to four long calls; the fish hush; a bell answers. */
  private whaleSong(t: number): void {
    const a = this.amt.whale;
    const root = 45 + (this.chordNow[0] % 12);
    const pan = rnd(-0.5, 0.5);
    this.emit('whale', t, root, a, pan);
    let at = t;
    for (let i = 0, n = 2 + Math.floor(Math.random() * 3); i < n; i++) {
      const dur = rnd(3, 5.5);
      V.whaleCall(this.ctx!, this.bus.whale, at, hz(root + pick([0, 0, 7, 12])), dur, rnd(0.7, 1), pan + rnd(-0.2, 0.2));
      at += dur + rnd(1, 3);
    }
    this.hushUntil = at;
    if (Math.random() < 0.6) this.ink(t + rnd(1, 2.5));
    if (Math.random() < this.amt.chimes * 0.7) {
      V.bell(this.ctx!, this.bus.chimes, at + 0.5, hz(root + 36), 0.45, -pan);
      this.emit('chime', at + 0.5, root + 36, 0.45, -pan, 0);
    }
  }

  /** Lightning, then (sound being slower than light) the thunder rolls in. */
  private thunder(t: number): void {
    const vel = rnd(0.45, 1) * Math.min(1, this.amt.rain * 1.3);
    this.emit('thunder', t, 0, vel, rnd(-0.6, 0.6));
    const at = t + rnd(0.4, 2.2);
    V.thunder(this.ctx!, this.bus.rain, at, vel, this.buf.brown, this.buf.pink);
    this.duck.gain.setTargetAtTime(0.75, at, 0.3);
    this.duck.gain.setTargetAtTime(1, at + 1.5, 1.5);
    this.ink(at + 0.15);
  }

  // ---------- the octopus ----------

  /** The chord's notes from low to high across two octaves and a bit (the octopus's eight arms). */
  private armNotes(): number[] {
    const pcs = this.chordNow.map(n => ((n % 12) + 12) % 12), out: number[] = [];
    for (let n = 55; n <= 86 && out.length < 8; n++) if (pcs.includes(n % 12)) out.push(n);
    return out;
  }

  /** A new chord: its arms curl one after another, each a note of it, rising then falling away (how many with the slider). */
  private armRipple(t: number): void {
    const a = this.amt.octopus, notes = this.armNotes();
    const n = Math.min(notes.length, 3 + Math.round(5 * a));
    const up = Math.random() < 0.7;
    for (let i = 0; i < n; i++) {
      const k = up ? i : n - 1 - i;
      this.armNote(t + i * rnd(0.1, 0.13), k, 0.55 + 0.45 * Math.sin((Math.PI * (i + 0.5)) / n), notes[k], i === 0);
    }
  }

  /** Arm `i` curls and sings (a note of the chord); the first of a ripple also tells the picture the chord changed. */
  private armNote(t: number, i: number, vel: number, note?: number, first = false): void {
    const notes = this.armNotes();
    const n = note ?? notes[i % notes.length] ?? 67;
    const pan = -0.5 + (i / 7);
    V.arm(this.ctx!, this.bus.octopus, t, hz(n), vel, pan);
    this.emit('arm', t, n, vel, pan, i % 8, undefined, undefined, undefined, undefined, first ? this.chord : -1);
  }

  /** A big moment: the octopus puffs its ink (not too often). */
  private ink(t: number): void {
    if (this.amt.octopus < 0.05 || t - this.inkAt < 20) return;
    this.inkAt = t;
    const root = 36 + (this.chordNow[0] % 12);
    V.ink(this.ctx!, this.bus.octopus, t, hz(root), 0.9, rnd(-0.3, 0.3), this.buf.brown);
    this.emit('ink', t, root, 1, 0);
  }

  /** The octopus inked because a turtle came too close (the picture already shows it): its sound, now. */
  inkNow(): void {
    if (!this.running || this.amt.octopus < 0.05) return;
    const t = this.ctx!.currentTime + 0.02;
    this.inkAt = Math.max(this.inkAt, t);
    const root = 36 + (this.chordNow[0] % 12);
    V.ink(this.ctx!, this.bus.octopus, t, hz(root), 0.9, rnd(-0.3, 0.3), this.buf.brown);
  }

  /** A turtle came up for air, at u across: its breath (the picture shows it, so it's heard now). */
  breathNow(u: number): void {
    if (!this.running || this.amt.turtle < 0.03) return;
    V.breath(this.ctx!, this.bus.turtle, this.ctx!.currentTime + 0.01, rnd(0.75, 0.95), (u - 0.5) * 1.4, this.buf.pink);
  }

  /** The eel snapped at a fish, at u across: a quick, wet snap of its jaws (the picture shows it, so it's heard now). */
  snapNow(u: number): void {
    if (!this.running || this.amt.eel < 0.03) return;
    V.snap(this.ctx!, this.bus.eel, this.ctx!.currentTime + 0.01, rnd(0.65, 0.8), Math.max(-0.8, Math.min(0.8, (u - 0.5) * 1.4)), this.buf.pink);
  }

  /** A stingray lifting off the sand (`lift` true) in a puff of it, or settling back down into it, at u across. */
  rayNow(u: number, lift: boolean, vel = 1): void {
    if (!this.running || this.amt.ray < 0.03) return;
    const pan = Math.max(-0.8, Math.min(0.8, (u - 0.5) * 1.4)), t = this.ctx!.currentTime + 0.01;
    if (lift) { V.rayLift(this.ctx!, this.bus.ray, t, vel, pan, this.buf.brown, this.buf.pink); this.emit('ray', t, 0, vel, pan); }
    else V.raySettle(this.ctx!, this.bus.ray, t, vel * 0.7, pan, this.buf.brown);
  }

  /** A pufferfish blew itself up by itself (a turtle or the octopus came too close), at u across: its "bwoop". */
  puffNow(u: number): void {
    if (!this.running || this.amt.fish < 0.05) return;
    const note = pick(chordNotes(this.chordNow, 60, 70));
    V.bwoop(this.ctx!, this.bus.fish, this.ctx!.currentTime + 0.02, hz(note), 0.85, Math.max(-0.8, Math.min(0.8, (u - 0.5) * 1.4)));
  }

  // ---------- for the picture ----------

  /**
   * You touched the water at (u, v), 0–1 across and down: a soft note from
   * the key (higher up the screen, higher the note), from where you touched,
   * and its ring. Quick taps come out softer, so a flurry never gets loud.
   */
  touch(u: number, v: number): void {
    if (!this.ctx || this.paused) return;
    const t = this.ctx.currentTime + 0.01;
    this.touches = this.touches.filter(w => w > t - 1.5);
    const vel = 0.6 * Math.pow(0.75, this.touches.length);
    this.touches.push(t);
    const notes = scaleNotes(this.key, 60, 84);
    const note = notes[Math.round((1 - Math.max(0, Math.min(1, v))) * (notes.length - 1))];
    const pan = (u - 0.5) * 1.4;
    V.drop(this.ctx, this.touchBus, t, hz(note), vel, pan);
    this.emit('touch', t, note, vel, pan, 0, u, v);
  }

  /**
   * You're stirring the water at (u, v), moving at (vx, vy) screens a second:
   * a whoosh that follows your finger, louder and brighter the faster you go,
   * settling when you hold still. One voice however many fingers.
   */
  stir(u: number, v: number, vx: number, vy: number): void {
    if (!this.ctx || this.paused) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const speed = Math.hypot(vx, vy);
    const lvl = Math.min(1, speed / 2.5); // a brisk stroke
    let s = this.stirV;
    if (!s) {
      const src = ctx.createBufferSource();
      src.buffer = this.buf.pink;
      src.loop = true;
      src.playbackRate.value = 0.8;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 320;
      bp.Q.value = 1.1;
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = ctx.createStereoPanner();
      src.connect(bp).connect(g).connect(p).connect(this.touchBus);
      src.start(now, Math.random() * 6);
      s = this.stirV = { src, bp, g, p, last: now, sent: -1 };
    }
    s.last = now;
    const pan = Math.max(-0.8, Math.min(0.8, (u - 0.5) * 1.4));
    for (const prm of [s.g.gain, s.bp.frequency, s.p.pan]) prm.cancelScheduledValues(now);
    s.g.gain.setTargetAtTime(0.4 * Math.sqrt(lvl), now, 0.12);
    s.g.gain.setTargetAtTime(0, now + 0.25, 0.3); // a finger held still: the water settles
    s.bp.frequency.setTargetAtTime(320 + 1000 * lvl, now, 0.2);
    s.p.pan.setTargetAtTime(pan, now, 0.2);
    // at night the plankton your finger stirs up lights up: tiny twinkles, more the faster you go
    if (this.night > 0.4 && lvl > 0.05 && now - this.twinkleAt > 0.32 - 0.22 * lvl) {
      this.twinkleAt = now;
      const notes = scaleNotes(this.key, 84, 101);
      const note = notes[Math.floor(Math.random() * notes.length)];
      V.twinkle(ctx, this.touchBus, now + 0.01, hz(note), (0.15 + 0.2 * lvl) * smooth(0.4, 0.8, this.night), pan + rnd(-0.2, 0.2));
    }
    if (now - s.sent >= 0.08) {
      s.sent = now;
      this.emit('stir', now, 0, lvl, pan, 0, u, v, speed ? vx / speed : 0, speed ? vy / speed : 0);
    }
  }

  /** You let go: the whoosh dies away. */
  stirEnd(): void {
    const s = this.stirV;
    if (!s || !this.ctx) return;
    this.stirV = null;
    const now = this.ctx.currentTime;
    s.g.gain.cancelScheduledValues(now);
    s.g.gain.setTargetAtTime(0, now, 0.3);
    s.src.stop(now + 2.5);
    s.src.onended = () => s.p.disconnect();
  }

  /**
   * You touched a creature (what kind, which one, where it is): it answers in
   * its own voice, on its own layer's channel. A jellyfish sings and glows,
   * coral breathes a few bubbles, a crab clicks and scuttles off, a turtle
   * gives a low wooden note and turns away, a starfish or shell rings like
   * glass, a school plays its notes, the whale (or ray) calls softly.
   */
  poke(kind: number, who: number, u: number, v: number): void {
    if (!this.ctx || this.paused) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    const pan = Math.max(-0.8, Math.min(0.8, (u - 0.5) * 1.4));
    const ev = (at: number, note: number, vel: number) => this.emit('poke', at, note, vel, pan, kind, u, v, undefined, undefined, who);
    switch (kind) {
      case POKE.jelly: {
        const note = pick(chordNotes(this.chordNow, 72, 88));
        V.jellyTone(ctx, this.bus.jelly, t, hz(note), 0.9, pan);
        ev(t, note, 0.9);
        break;
      }
      case POKE.coral: { // a few flute notes up the chord, a bubble on each
        const notes = chordNotes(this.chordNow, 64, 84);
        let i = Math.floor(Math.random() * Math.max(1, notes.length - 3)), at = t;
        for (let k = 0, n = 2 + Math.floor(Math.random() * 2); k < n; k++, i++) {
          const note = notes[Math.min(notes.length - 1, i)], vel = rnd(0.6, 0.85), dur = k === n - 1 ? 0.7 : rnd(0.22, 0.32);
          V.flute(ctx, this.bus.coral, at, hz(note), dur * 0.92, vel, pan, this.buf.pink);
          ev(at, note, vel);
          at += dur;
        }
        break;
      }
      case POKE.crab: {
        let at = t;
        for (let k = 0, n = 3 + Math.floor(Math.random() * 3); k < n; k++, at += rnd(0.05, 0.11)) V.claw(ctx, this.bus.coral, at, rnd(0.35, 0.6), pan);
        ev(t, 0, 0.6);
        break;
      }
      case POKE.turtle: { // the key's root, low, and its fifth a moment later
        const root = scaleNotes(this.key, 48, 60)[0];
        V.marimba(ctx, this.bus.turtle, t, hz(root), 0.8, pan);
        V.marimba(ctx, this.bus.turtle, t + 0.18, hz(root + 7), 0.45, pan);
        ev(t, root, 0.8);
        break;
      }
      case POKE.star: {
        const note = pick(scaleNotes(this.key, 84, 96));
        V.glass(ctx, this.touchBus, t, hz(note), 0.5, pan);
        ev(t, note, 0.5);
        break;
      }
      case POKE.fish: // the school plays its run (and turns), from where you touched; the fish nearest dart off
        this.pluckRun(t, who, 0, pan);
        ev(t, 0, 0.6);
        break;
      case POKE.eel: // it pulls back into its hole: a quick swirl of water
        V.raySettle(ctx, this.bus.eel, t, 0.7, pan, this.buf.brown);
        ev(t, 0, 0.6);
        break;
      case POKE.puffer: { // it blows itself up: a rising "bwoop" on a note of the chord
        const note = pick(chordNotes(this.chordNow, 60, 70));
        V.bwoop(ctx, this.bus.fish, t, hz(note), 1, pan);
        ev(t, note, 1);
        break;
      }
      case POKE.giant: {
        const root = 45 + (this.chordNow[0] % 12);
        V.whaleCall(ctx, this.bus.whale, t, hz(root + 12), 2.5, 0.6, pan);
        ev(t, root + 12, 0.6);
        break;
      }
    }
  }

  /**
   * A finger held still on the water at (u, v): a pinch of food lands there
   * every half second or so (a few soft ticks), and the fish come up for it.
   * Call again as the finger moves.
   */
  feed(u: number, v: number): void {
    if (!this.ctx || this.paused) return;
    if (this.feeding) { this.feeding.u = u; this.feeding.v = v; return; }
    this.feeding = { u, v, next: this.ctx.currentTime + 0.02 };
    this.feedTick(this.ctx.currentTime, this.ctx.currentTime + 0.1);
  }

  /** The finger lifts: no more food (the fish still eat what's there). */
  feedEnd(): void { this.feeding = null; }

  private feedTick(now: number, end: number): void {
    const fd = this.feeding;
    if (fd && !this.paused) {
      if (fd.next < now) fd.next = now + 0.01; // never a backlog
      while (fd.next < end) {
        this.sprinkle(fd.next, fd.u, fd.v);
        fd.next += rnd(0.4, 0.7);
      }
    }
    if (!this.nibbles.some(n => n.at < end)) return;
    const due = this.nibbles.filter(n => n.at < end);
    this.nibbles = this.nibbles.filter(n => n.at >= end);
    for (const n of due) if (this.amt.fish > 0.05 && n.at > now - 0.1) this.nibble(Math.max(n.at, now + 0.01), n.u, n.v);
  }

  /** A pinch of food: two to four flakes; each may be eaten a few seconds later (more fish, more eaten). */
  private sprinkle(t: number, u: number, v: number): void {
    const n = 2 + Math.floor(Math.random() * 3);
    const pan = Math.max(-0.8, Math.min(0.8, (u - 0.5) * 1.4));
    V.sprinkle(this.ctx!, this.touchBus, t, 0.35, pan, n, this.buf.pink);
    this.emit('feed', t, 0, 0.35, pan, n, u, v);
    for (let i = 0; i < n; i++) if (Math.random() < 0.35 + 0.6 * this.amt.fish) this.nibbles.push({ at: t + rnd(2, 6), u, v });
    if (this.nibbles.length > 40) this.nibbles.splice(0, this.nibbles.length - 40);
  }

  /** A fish takes a flake: a high little "tk-tk" from the key, on the fish's own channel. */
  private nibble(t: number, u: number, v: number): void {
    const note = pick(scaleNotes(this.key, 79, 96));
    const vel = rnd(0.3, 0.5);
    const pan = Math.max(-0.8, Math.min(0.8, (u - 0.5) * 1.4));
    V.nibble(this.ctx!, this.bus.fish, t, hz(note), vel, pan);
    this.emit('nibble', t, note, vel, pan, 0, u, v);
  }

  /** Events whose moment has come (in scene time); stale ones are dropped. */
  takeEvents(sceneNow: number): OceanEvent[] {
    if (!this.events.length) return [];
    const due: OceanEvent[] = [];
    const later: OceanEvent[] = [];
    for (const e of this.events) (e.t <= sceneNow ? due : later).push(e);
    this.events = later;
    return due.filter(e => sceneNow - e.t < 1.5);
  }

  /** How loud it is right now, 0–1 (roughly). */
  level(): number {
    if (!this.running) return 0;
    this.analyser.getFloatTimeDomainData(this.wave);
    let s = 0;
    for (let i = 0; i < this.wave.length; i++) s += this.wave[i] * this.wave[i];
    return Math.min(1, Math.sqrt(s / this.wave.length) * 4);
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

  async resume(): Promise<void> {
    if (!this.ctx || !this.paused) return;
    this.paused = false;
    await this.ctx.resume();
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(this.masterLevel(), t, 0.6);
    this.tick();
  }

  stop(): void {
    clearInterval(this.timer);
    this.ctx?.close();
  }

  // ---------- generated buffers (the noises and the hall: shared/dsp.ts) ----------

  /**
   * Make the long buffers ahead, one at a time with a breath between, so a
   * busy page (the front page's sky) keeps its frames; start() then uses them.
   */
  async warm(ctx: AudioContext): Promise<void> {
    this.buf.brown ??= noiseBuffer(ctx, 'brown', 12); await nextTask();
    this.buf.pink ??= noiseBuffer(ctx, 'pink', 9); await nextTask();
    this.buf.rain ??= this.rain(ctx, 8); await nextTask();
    if (!this.room) {
      const buf = hall(ctx, 7); await nextTask();
      this.room = ctx.createConvolver();
      this.room.buffer = buf; await nextTask();   // (the browser readies the echo here)
    }
  }

  /** Rain on water: many tiny droplet "ticks" over a soft hiss. */
  private rain(ctx: AudioContext, seconds: number): AudioBuffer {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = loopTail(len, sr);
      let lp = 0;
      for (let i = 0; i < d.length; i++) { lp += 0.25 * ((Math.random() * 2 - 1) - lp); d[i] = lp * 0.22; }
      for (let i = 0, n = seconds * 160; i < n; i++) {
        const at = Math.floor(Math.random() * (d.length - 400));
        const f = 1600 + Math.random() * 3600;
        const amp = 0.05 + 0.35 * Math.pow(Math.random(), 3);
        const L = Math.floor(sr * (0.003 + Math.random() * 0.006));
        for (let k = 0; k < L; k++) d[at + k] += amp * Math.sin((2 * Math.PI * f * (1 - (0.3 * k) / L) * k) / sr) * Math.exp((-4 * k) / L);
      }
      buf.copyToChannel(loopFold(d, len), ch);
    }
    return buf;
  }
}
