// voices.ts — the sea's instruments, each one built live from oscillators and
// noise every time it plays (no sound files). A voice is a small, short-lived
// patch of nodes: it plays at time t, fades away, and disconnects itself when
// its last oscillator stops, so nothing piles up over hours.
//
// STRUCK SOUNDS (bells, chimes, kalimba, marimba, glass) are sums of sine
// "partials". Real bells and bars ring at a few frequencies that are NOT whole
// multiples of the note (2.76×, 5.4×…); that's what makes them sound like
// metal or wood instead of a plain tone. High partials die first, like in life.

type AC = AudioContext;
type Part = [ratio: number, amp: number, decay: number];

const clampPan = (p: number) => Math.max(-1, Math.min(1, p));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** A voice's way out: gain → stereo position → destination. */
function outlet(ctx: AC, dest: AudioNode, level: number, pan: number) {
  const g = ctx.createGain();
  g.gain.value = level;
  const p = ctx.createStereoPanner();
  p.pan.value = clampPan(pan);
  g.connect(p).connect(dest);
  return {
    g, p,
    /** clean up when this (the longest-playing) source ends */
    done(src: AudioScheduledSourceNode) { src.onended = () => { g.disconnect(); p.disconnect(); }; },
  };
}

function osc(ctx: AC, type: OscillatorType, f: number): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = f;
  return o;
}

function noiseSrc(ctx: AC, buf: AudioBuffer, rate = 1): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.playbackRate.value = rate;
  return s;
}

function filter(ctx: AC, type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  return b;
}

/** A struck sound: each partial jumps up and fades away exponentially. */
function struck(ctx: AC, dest: AudioNode, t: number, f: number, parts: Part[], level: number, pan: number, attack = 0.004, detune = 0): void {
  const out = outlet(ctx, dest, level, pan);
  let longest: OscillatorNode | null = null;
  let maxEnd = 0;
  for (const [r, a, d] of parts) {
    if (f * r > 15000) continue;
    const o = osc(ctx, 'sine', f * r);
    if (detune) o.detune.value = rnd(-detune, detune);
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(a, t + attack);
    e.gain.setTargetAtTime(0, t + attack, d / 4); // after `d` seconds it's 2% of the start
    o.connect(e).connect(out.g);
    const end = t + attack + d * 1.6;
    o.start(t);
    o.stop(end);
    if (end > maxEnd) { maxEnd = end; longest = o; }
  }
  if (longest) out.done(longest);
}

// ---------- struck and plucked ----------

/** A small bell. */
export const bell = (ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number) =>
  struck(ctx, dest, t, f, [[1, 1, 3.6], [2, 0.35, 2.2], [2.76, 0.3, 1.6], [5.4, 0.12, 0.7]], vel, pan);

/** One tube of a wind chime: brighter, quicker, a little out of tune with itself. */
export const windChime = (ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number) =>
  struck(ctx, dest, t, f, [[1, 1, 2.6], [2.76, 0.42, 1.3], [5.4, 0.2, 0.6], [8.93, 0.07, 0.3]], vel, pan, 0.002, 4);

/** Kalimba (thumb piano): a round tone with a short metallic "tine" on top. The small fish. */
export const kalimba = (ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number) =>
  struck(ctx, dest, t, f, [[1, 1, 1.4], [2.01, 0.1, 0.5], [5.9, 0.16, 0.12]], vel, pan, 0.003);

/** Marimba: wooden, the 4× overtone of a tuned bar. The blue fish. */
export const marimba = (ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number) =>
  struck(ctx, dest, t, f, [[1, 1, 0.75], [3.93, 0.28, 0.16], [9.2, 0.06, 0.05]], vel, pan, 0.003);

/** Glass: thin and high. The silver fish. */
export const glass = (ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number) =>
  struck(ctx, dest, t, f, [[1, 1, 0.9], [2, 0.18, 0.45], [3, 0.05, 0.2]], vel, pan, 0.006);

/**
 * Singing bowl: each partial is two sines a hair apart, so they "beat"
 * (the slow wah-wah-wah of a real bowl). Long and low.
 */
export function bowl(ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number): void {
  const out = outlet(ctx, dest, vel, pan);
  let last: OscillatorNode | null = null;
  for (const [r, a, d] of [[1, 1, 10], [2.71, 0.42, 6], [4.98, 0.16, 3.5]] as Part[]) {
    const beat = rnd(0.6, 2.2);
    for (const df of [0, beat]) {
      const o = osc(ctx, 'sine', f * r + df);
      const e = ctx.createGain();
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(a / 2, t + 0.06);
      e.gain.setTargetAtTime(0, t + 0.06, d / 4);
      o.connect(e).connect(out.g);
      o.start(t);
      o.stop(t + d * 1.7);
      if (r === 1) last = o;
    }
  }
  if (last) out.done(last);
}

/** A jellyfish's note: a soft glassy swell, no strike. */
export function jellyTone(ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number): void {
  const out = outlet(ctx, dest, vel, pan);
  let last: OscillatorNode | null = null;
  for (const [r, a] of [[1, 1], [2, 0.25], [3.01, 0.08]]) {
    const o = osc(ctx, 'sine', f * r);
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(a, t + 0.35);
    e.gain.setTargetAtTime(0, t + 0.4, 0.9);
    o.connect(e).connect(out.g);
    o.start(t);
    o.stop(t + 6);
    last = o;
  }
  if (last) out.done(last);
}

/**
 * You touched the water: a soft, round note. Its pitch dips into place as it
 * lands (a drop's "plip"), with a little octave and twelfth that fade first.
 */
export function drop(ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number): void {
  const out = outlet(ctx, dest, vel, pan);
  let first: OscillatorNode | null = null;
  for (const [r, a, tc] of [[1, 1, 0.6], [2, 0.16, 0.25], [3, 0.05, 0.12]]) {
    const o = osc(ctx, 'sine', f * r);
    o.frequency.setValueAtTime(f * r * 1.05, t);
    o.frequency.exponentialRampToValueAtTime(f * r, t + 0.06);
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(a, t + 0.008);
    e.gain.setTargetAtTime(0, t + 0.012, tc);
    o.connect(e).connect(out.g);
    o.start(t);
    o.stop(t + tc * 9 + 0.1);
    first ??= o;
  }
  if (first) out.done(first);   // the note itself lasts longest
}

/** A crab's claw: a tiny, dry wooden click. */
export const claw = (ctx: AC, dest: AudioNode, t: number, vel: number, pan: number) =>
  struck(ctx, dest, t, rnd(1300, 1800), [[1, 1, 0.012], [2.3, 0.35, 0.006]], vel, pan, 0.002);

/** Food landing on the water: a few tiny, soft ticks, like a pinch of flakes. */
export function sprinkle(ctx: AC, dest: AudioNode, t: number, vel: number, pan: number, n: number, pink: AudioBuffer): void {
  const out = outlet(ctx, dest, vel, pan);
  let last: AudioBufferSourceNode | null = null;
  for (let i = 0, at = t; i < n; i++, at += rnd(0.03, 0.09)) {
    const s = noiseSrc(ctx, pink, rnd(0.9, 1.2));
    const bp = filter(ctx, 'bandpass', rnd(2500, 4500), 3);
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, at);
    e.gain.linearRampToValueAtTime(rnd(0.5, 1), at + 0.003);
    e.gain.setTargetAtTime(0, at + 0.004, 0.018);
    s.connect(bp).connect(e).connect(out.g);
    s.start(at, Math.random() * 6);
    s.stop(at + 0.15);
    last = s;
  }
  if (last) out.done(last);
}

/** A fish takes a flake: two tiny blips, the second a little higher ("tk-tk"). */
export function nibble(ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number): void {
  const out = outlet(ctx, dest, vel, pan);
  let last: OscillatorNode | null = null;
  for (const [dt, r, a] of [[0, 1, 1], [rnd(0.05, 0.08), 1.12, 0.7]]) {
    const at = t + dt;
    const o = osc(ctx, 'sine', f * r);
    o.frequency.setValueAtTime(f * r * 0.8, at);
    o.frequency.exponentialRampToValueAtTime(f * r * 1.2, at + 0.03);
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, at);
    e.gain.linearRampToValueAtTime(a, at + 0.005);
    e.gain.setTargetAtTime(0, at + 0.015, 0.022);
    o.connect(e).connect(out.g);
    o.start(at);
    o.stop(at + 0.2);
    last = o;
  }
  if (last) out.done(last);
}

// ---------- breath and voice ----------

/** The coral's melody: a soft flute or ocarina, with breath noise and a vibrato that blooms late. */
export function flute(ctx: AC, dest: AudioNode, t: number, f: number, dur: number, vel: number, pan: number, noise: AudioBuffer): void {
  const out = outlet(ctx, dest, vel, pan);
  const lp = filter(ctx, 'lowpass', Math.min(9000, f * 6));
  lp.connect(out.g);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(1, t + 0.14);
  env.gain.linearRampToValueAtTime(0.8, t + dur);
  env.gain.setTargetAtTime(0, t + dur, 0.3);
  env.connect(lp);
  const o1 = osc(ctx, 'sine', f);
  const o2 = osc(ctx, 'triangle', f * 2);
  const g2 = ctx.createGain();
  g2.gain.value = 0.1;
  o1.connect(env);
  o2.connect(g2).connect(env);
  const lfo = osc(ctx, 'sine', 5.2);
  const vib = ctx.createGain();
  vib.gain.setValueAtTime(0, t);
  vib.gain.linearRampToValueAtTime(f * 0.007, t + Math.min(0.6, dur));
  lfo.connect(vib);
  vib.connect(o1.frequency);
  vib.connect(o2.frequency);
  const br = noiseSrc(ctx, noise, 1.3);
  const bp = filter(ctx, 'bandpass', f, 6);
  const bg = ctx.createGain();
  bg.gain.setValueAtTime(0.7, t);
  bg.gain.setTargetAtTime(0.18, t + 0.08, 0.2);
  br.connect(bp).connect(bg).connect(env);
  const end = t + dur + 1.8;
  for (const s of [o1, o2, lfo]) { s.start(t); s.stop(end); }
  br.start(t, Math.random() * 4);
  br.stop(end);
  out.done(o1);
}

/** A whale's call: a long, sliding moan through a resonant filter, with a ghostly octave above. */
export function whaleCall(ctx: AC, dest: AudioNode, t: number, base: number, dur: number, vel: number, pan: number): void {
  const out = outlet(ctx, dest, vel, pan);
  const o = osc(ctx, 'sawtooth', base);
  const o2 = osc(ctx, 'sine', base * 2);
  const shape = [[0, 0.85], [0.4, 1.45], [0.65, 1.25], [1, 0.7]].map(([k, m]) => [t + k * dur, m] as const);
  for (const [at, m] of shape) {
    if (at === t) { o.frequency.setValueAtTime(base * m, at); o2.frequency.setValueAtTime(base * 2 * m, at); }
    else { o.frequency.exponentialRampToValueAtTime(base * m, at); o2.frequency.exponentialRampToValueAtTime(base * 2 * m, at); }
  }
  const lfo = osc(ctx, 'sine', rnd(3.5, 5));
  const v1 = ctx.createGain(); v1.gain.value = base * 0.015;
  const v2 = ctx.createGain(); v2.gain.value = base * 0.03;
  lfo.connect(v1).connect(o.frequency);
  lfo.connect(v2).connect(o2.frequency);
  const lp = filter(ctx, 'lowpass', base * 3, 4);
  lp.frequency.setValueAtTime(base * 2.2, t);
  lp.frequency.linearRampToValueAtTime(base * 4, t + dur * 0.45);
  lp.frequency.linearRampToValueAtTime(base * 2, t + dur);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(1, t + dur * 0.3);
  env.gain.setValueAtTime(1, t + dur * 0.7);
  env.gain.setTargetAtTime(0, t + dur * 0.7, dur * 0.12);
  const g2 = ctx.createGain(); g2.gain.value = 0.22;
  o.connect(lp).connect(env);
  o2.connect(g2).connect(env);
  env.connect(out.g);
  const end = t + dur * 1.4;
  for (const s of [o, o2, lfo]) { s.start(t); s.stop(end); }
  out.done(o);
}

// ---------- water and weather ----------

/**
 * One wave breaking. It builds (filtered noise swelling and opening up as the
 * wave rises), crashes at `tc` (a burst, a low thump), then washes away as a
 * soft fizz of foam, drifting across the stereo field as it goes.
 */
export function waveBreak(ctx: AC, dest: AudioNode, t: number, tc: number, size: number, pan: number, tone: number, pink: AudioBuffer, brown: AudioBuffer): void {
  const out = outlet(ctx, dest, 1, pan);
  out.p.pan.setValueAtTime(clampPan(pan), t);
  out.p.pan.linearRampToValueAtTime(clampPan(pan + (Math.random() < 0.5 ? -0.35 : 0.35)), tc + 4);
  const bright = 0.6 + 0.8 * tone;
  // Every envelope starts at 0 and is set at the moment its sound starts. (A
  // GainNode is at 1, full volume, until its first scheduled value: a sound
  // started even a few milliseconds before that plays a loud burst. That was
  // the "scratch" before each crash.)
  const env = () => { const e = ctx.createGain(); e.gain.value = 0; return e; };
  // the body of the wave: it swells and opens up as the wave rises, roars as
  // it breaks (over a third of a second, not in a snap), then settles
  const pre = Math.max(t + 0.05, tc - 0.3);
  const body = noiseSrc(ctx, pink, rnd(0.8, 1.15));
  const lp = filter(ctx, 'lowpass', 180, 0.6);
  lp.frequency.setValueAtTime(180, t);
  lp.frequency.exponentialRampToValueAtTime(650 * bright, pre);
  lp.frequency.setTargetAtTime(2000 * bright * (0.6 + 0.4 * size), pre, 0.16);
  lp.frequency.setTargetAtTime(380, tc + 0.35, 1.1);
  const g = env();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.3 * size, pre);
  g.gain.setTargetAtTime(0.85 * size, pre, 0.14);
  g.gain.setTargetAtTime(0, tc + 0.35, 0.7 + 0.9 * size);
  body.connect(lp).connect(g).connect(out.g);
  // the wash: foam fizzing in as the water spreads, then draining back
  const ws = tc - 0.1;
  const wash = noiseSrc(ctx, pink, rnd(1.1, 1.4));
  const hp = filter(ctx, 'highpass', 1200);
  const lp2 = filter(ctx, 'lowpass', 3600 + 1400 * tone);
  const g2 = env();
  g2.gain.setValueAtTime(0, ws);
  g2.gain.linearRampToValueAtTime(0.13 * size * (0.5 + tone), tc + 0.6);
  g2.gain.setTargetAtTime(0, tc + 0.65, 1.3);
  wash.connect(hp).connect(lp2).connect(g2).connect(out.g);
  // the thump of the water landing
  const th = noiseSrc(ctx, brown, 1);
  const lp3 = filter(ctx, 'lowpass', 200);
  const g3 = env();
  g3.gain.setValueAtTime(0, ws);
  g3.gain.linearRampToValueAtTime(0.6 * size, tc + 0.1);
  g3.gain.setTargetAtTime(0, tc + 0.12, 0.35);
  th.connect(lp3).connect(g3).connect(out.g);
  const end = tc + 7;
  body.start(t, Math.random() * 6);
  wash.start(ws, Math.random() * 6);
  th.start(ws, Math.random() * 6);
  for (const s of [body, wash, th]) s.stop(end);
  out.done(body);
}

/** A gust of current through the plants: a hollow whoosh sweeping across. */
export function swish(ctx: AC, dest: AudioNode, t: number, vel: number, dir: number, pink: AudioBuffer): void {
  const out = outlet(ctx, dest, vel, -dir * 0.7);
  out.p.pan.linearRampToValueAtTime(clampPan(dir * 0.7), t + 3.2);
  const s = noiseSrc(ctx, pink, 0.7);
  const bp = filter(ctx, 'bandpass', 400, 1.4);
  bp.frequency.setValueAtTime(400, t);
  bp.frequency.exponentialRampToValueAtTime(1400, t + 1.4);
  bp.frequency.exponentialRampToValueAtTime(500, t + 3.2);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.5, t + 1.3);
  g.gain.setTargetAtTime(0, t + 1.6, 0.6);
  s.connect(bp).connect(g).connect(out.g);
  s.start(t, Math.random() * 6);
  s.stop(t + 5.5);
  out.done(s);
}

/**
 * The plants sing: a gust through the seagrass and kelp, like wind through
 * the strings of an aeolian harp. A few soft notes of the chord swell up with
 * the gust and fade with it, each wavering a little as the strands sway.
 */
export function aeolian(ctx: AC, dest: AudioNode, t: number, freqs: number[], vel: number, pan: number): void {
  const out = outlet(ctx, dest, vel, pan);
  const lp = filter(ctx, 'lowpass', 1800, 0.5);
  lp.connect(out.g);
  let last: OscillatorNode | null = null;
  let maxEnd = 0;
  freqs.forEach((f, i) => {
    const at = t + 0.3 + i * rnd(0.15, 0.4);
    const dur = rnd(3, 5);
    const o = osc(ctx, 'triangle', f);
    const o2 = osc(ctx, 'sine', f * 2.002);   // a soft octave, a hair sharp: it shimmers
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.24 / Math.sqrt(freqs.length), at + rnd(0.9, 1.5));
    g.gain.setTargetAtTime(0, at + dur * 0.45, dur * 0.22);
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    const vib = osc(ctx, 'sine', rnd(3.5, 5.5)); // the waver
    const vd = ctx.createGain();
    vd.gain.value = f * 0.004;
    vib.connect(vd);
    vd.connect(o.frequency);
    vd.connect(o2.frequency);
    o.connect(g);
    o2.connect(g2).connect(g);
    g.connect(lp);
    const end = at + dur + 1.5;
    for (const n of [o, o2, vib]) { n.start(at); n.stop(end); }
    if (end > maxEnd) { maxEnd = end; last = o; }
  });
  if (last) out.done(last);
}

/** Distant thunder: a deep rolling rumble (and a crack, if it's close). */
export function thunder(ctx: AC, dest: AudioNode, t: number, vel: number, brown: AudioBuffer, pink: AudioBuffer): void {
  const out = outlet(ctx, dest, vel, rnd(-0.5, 0.5));
  const r = noiseSrc(ctx, brown, rnd(0.45, 0.65));
  const lp = filter(ctx, 'lowpass', rnd(150, 260));
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(1, t + rnd(0.5, 1.1));
  g.gain.setTargetAtTime(0, t + 1.3, rnd(1.6, 2.6));
  const roll = ctx.createGain();
  roll.gain.value = 0.75;
  const lfo = osc(ctx, 'sine', rnd(1.6, 2.6));
  const depth = ctx.createGain();
  depth.gain.value = 0.25;
  lfo.connect(depth).connect(roll.gain);
  r.connect(lp).connect(g).connect(roll).connect(out.g);
  const end = t + 11;
  r.start(t, Math.random() * 6);
  r.stop(end);
  lfo.start(t);
  lfo.stop(end);
  if (vel > 0.6) {
    const c = noiseSrc(ctx, pink, 1);
    const hp = filter(ctx, 'highpass', 600);
    const gc = ctx.createGain();
    gc.gain.setValueAtTime(0, t);
    gc.gain.linearRampToValueAtTime(0.18, t + 0.02);
    gc.gain.setTargetAtTime(0, t + 0.05, 0.25);
    c.connect(hp).connect(gc).connect(out.g);
    c.start(t, Math.random() * 6);
    c.stop(t + 2);
  }
  out.done(r);
}

/** One chord of the pads: every note two slightly detuned oscillators, slow in, slow out. */
export function padChord(ctx: AC, dest: AudioNode, t: number, notes: number[], dur: number, hz: (n: number) => number): void {
  const attack = 4.5, release = 7;
  notes.forEach((n, i) => {
    const bass = i === 0;
    const f = hz(n);
    const o1 = osc(ctx, bass ? 'sine' : 'triangle', f);
    const o2 = osc(ctx, bass ? 'triangle' : 'sawtooth', f);
    o2.detune.value = rnd(-7, 7);
    const m2 = ctx.createGain();
    m2.gain.value = bass ? 0.25 : 0.12;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.setTargetAtTime(bass ? 0.32 : 0.16, t, attack / 3);
    env.gain.setTargetAtTime(0, t + dur, release / 4);
    const out = outlet(ctx, dest, 1, bass ? 0 : (i % 2 ? -1 : 1) * rnd(0.25, 0.65));
    o1.connect(env);
    o2.connect(m2).connect(env);
    env.connect(out.g);
    const end = t + dur + release * 1.6;
    o1.start(t); o2.start(t);
    o1.stop(end); o2.stop(end);
    out.done(o1);
  });
}

// ---------- the octopus, and the plankton at night ----------

/**
 * One of the octopus's arms curling: a soft, watery note that bends up into
 * place, through a resonant filter that opens and closes like a mouth (a
 * "bloop"), with a slow wobble as it rings away.
 */
export function arm(ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number): void {
  const out = outlet(ctx, dest, vel, pan);
  const o = osc(ctx, 'triangle', f), sub = osc(ctx, 'sine', f / 2);
  o.frequency.setValueAtTime(f * 0.94, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
  const wob = osc(ctx, 'sine', rnd(4.5, 6)), wobD = ctx.createGain();
  wobD.gain.setValueAtTime(0, t);
  wobD.gain.linearRampToValueAtTime(f * 0.006, t + 0.4);
  wob.connect(wobD).connect(o.frequency);
  const lp = filter(ctx, 'lowpass', 380, 5);
  lp.frequency.setValueAtTime(380, t);
  lp.frequency.exponentialRampToValueAtTime(Math.min(5000, f * 4), t + 0.06);
  lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * 1.3), t + 0.5);
  const e = ctx.createGain(), se = ctx.createGain();
  e.gain.setValueAtTime(0, t);
  e.gain.linearRampToValueAtTime(0.5, t + 0.015);
  e.gain.setTargetAtTime(0, t + 0.03, 0.32);
  se.gain.value = 0.25;
  o.connect(lp);
  sub.connect(se).connect(lp);
  lp.connect(e).connect(out.g);
  for (const x of [o, sub, wob]) { x.start(t); x.stop(t + 2.2); }
  out.done(o);
}

/** The octopus puffs its ink: a deep, soft, muffled swell that sinks away. */
export function ink(ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number, brown: AudioBuffer): void {
  const out = outlet(ctx, dest, vel, pan);
  const o = osc(ctx, 'sine', f);
  o.frequency.setValueAtTime(f * 1.5, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.25);
  o.frequency.exponentialRampToValueAtTime(f * 0.7, t + 2.5);
  const e = ctx.createGain();
  e.gain.setValueAtTime(0, t);
  e.gain.linearRampToValueAtTime(0.55, t + 0.12);
  e.gain.setTargetAtTime(0, t + 0.2, 0.6);
  o.connect(e).connect(out.g);
  const n = noiseSrc(ctx, brown, 0.8), lp = filter(ctx, 'lowpass', 900, 0.7), ne = ctx.createGain();
  lp.frequency.setValueAtTime(900, t);
  lp.frequency.exponentialRampToValueAtTime(140, t + 2);
  ne.gain.setValueAtTime(0, t);
  ne.gain.linearRampToValueAtTime(0.7, t + 0.08);
  ne.gain.setTargetAtTime(0, t + 0.12, 0.5);
  n.connect(lp).connect(ne).connect(out.g);
  o.start(t); o.stop(t + 4);
  n.start(t, Math.random() * 6); n.stop(t + 4);
  out.done(o);
}

/** A speck of plankton lighting up: a tiny, glassy twinkle, high and soft. */
export function twinkle(ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number): void {
  struck(ctx, dest, t, f, [[1, 1, 0.5], [2.01, 0.3, 0.18], [3.98, 0.1, 0.08]], vel, pan, 0.003);
}

// ---------- the bubble vent, and the pufferfish ----------

/**
 * A bubble from the vent popping: a soft, round "bloop". A sine that rises
 * into its note as the bubble reaches the surface (the way a real bubble
 * rings), with a breath of the octave on top, and a short, soft ring after.
 */
export function bloop(ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number): void {
  const out = outlet(ctx, dest, vel, pan);
  let first: OscillatorNode | null = null;
  for (const [r, a, tc] of [[1, 0.6, 0.11], [2, 0.07, 0.04]]) {
    const o = osc(ctx, 'sine', f * r);
    o.frequency.setValueAtTime(f * r * 0.62, t);
    o.frequency.exponentialRampToValueAtTime(f * r, t + 0.045);
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(a, t + 0.006);
    e.gain.setTargetAtTime(0, t + 0.02, tc);
    o.connect(e).connect(out.g);
    o.start(t);
    o.stop(t + tc * 10 + 0.1);
    first ??= o;
  }
  if (first) out.done(first);
}

/**
 * A pufferfish blowing itself up: a round "bwoop" that rises an octave into
 * its note as it swells, through a filter that opens as it goes (the "oo"
 * opening up), then lets go.
 */
export function bwoop(ctx: AC, dest: AudioNode, t: number, f: number, vel: number, pan: number): void {
  const out = outlet(ctx, dest, vel, pan);
  const o = osc(ctx, 'triangle', f), sub = osc(ctx, 'sine', f / 2);
  for (const [x, k] of [[o, 1], [sub, 0.5]] as const) {
    x.frequency.setValueAtTime(f * k * 0.5, t);
    x.frequency.exponentialRampToValueAtTime(f * k, t + 0.38);
  }
  const lp = filter(ctx, 'lowpass', f, 3);
  lp.frequency.setValueAtTime(f * 0.8, t);
  lp.frequency.exponentialRampToValueAtTime(Math.min(6000, f * 4), t + 0.38);
  lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * 1.5), t + 1);
  const e = ctx.createGain(), se = ctx.createGain();
  e.gain.setValueAtTime(0, t);
  e.gain.linearRampToValueAtTime(0.45, t + 0.06);
  e.gain.setTargetAtTime(0.3, t + 0.1, 0.15);
  e.gain.setTargetAtTime(0, t + 0.42, 0.14);
  se.gain.value = 0.35;
  o.connect(lp);
  sub.connect(se).connect(lp);
  lp.connect(e).connect(out.g);
  for (const x of [o, sub]) { x.start(t); x.stop(t + 1.6); }
  out.done(o);
}

// ---------- a turtle's breath ----------

/**
 * A sea turtle at the surface: a quick, forceful breath out ("puh"), then a
 * longer, softer breath in. Breathy noise through a band that opens as the
 * air rushes, with a little low puff of the lips at the start.
 */
export function breath(ctx: AC, dest: AudioNode, t: number, vel: number, pan: number, pink: AudioBuffer): void {
  const out = outlet(ctx, dest, vel, pan);
  // out: short and strong
  const n1 = noiseSrc(ctx, pink, 1), b1 = filter(ctx, 'bandpass', 700, 0.9), e1 = ctx.createGain();
  b1.frequency.setValueAtTime(500, t);
  b1.frequency.exponentialRampToValueAtTime(1100, t + 0.08);
  b1.frequency.exponentialRampToValueAtTime(650, t + 0.35);
  e1.gain.setValueAtTime(0, t);
  e1.gain.linearRampToValueAtTime(0.9, t + 0.025);
  e1.gain.setTargetAtTime(0, t + 0.06, 0.09);
  n1.connect(b1).connect(e1).connect(out.g);
  // the puff of the lips
  const o = osc(ctx, 'sine', 150), oe = ctx.createGain();
  o.frequency.setValueAtTime(190, t);
  o.frequency.exponentialRampToValueAtTime(90, t + 0.1);
  oe.gain.setValueAtTime(0, t);
  oe.gain.linearRampToValueAtTime(0.35, t + 0.01);
  oe.gain.setTargetAtTime(0, t + 0.02, 0.035);
  o.connect(oe).connect(out.g);
  // in: longer, softer, rising
  const ti = t + 0.42;
  const n2 = noiseSrc(ctx, pink, 1), b2 = filter(ctx, 'bandpass', 600, 1.2), e2 = ctx.createGain();
  b2.frequency.setValueAtTime(520, ti);
  b2.frequency.exponentialRampToValueAtTime(1300, ti + 0.55);
  e2.gain.setValueAtTime(0, ti);
  e2.gain.linearRampToValueAtTime(0.32, ti + 0.38);
  e2.gain.setTargetAtTime(0, ti + 0.45, 0.08);
  n2.connect(b2).connect(e2).connect(out.g);
  n1.start(t, Math.random() * 4); n1.stop(t + 0.7);
  o.start(t); o.stop(t + 0.3);
  n2.start(ti, Math.random() * 4); n2.stop(ti + 1.1);
  out.done(n2);
}

// ---------- the moray eel ----------

/**
 * The eel's low note: the chord's root, round and soft (a sine and a little
 * of its octave and twelfth, filtered dark), fading in slowly and held till
 * the next chord. It goes through a gain the conductor swells with the
 * music's breathing, as the eel opens its mouth.
 */
export function eelNote(ctx: AC, dest: AudioNode, t: number, f: number, dur: number, vel: number): void {
  const out = outlet(ctx, dest, vel, 0);
  const lp = filter(ctx, 'lowpass', 420, 0.6), e = ctx.createGain();
  let last: OscillatorNode | null = null;
  for (const [r, a, type] of [[1, 0.6, 'sine'], [2, 0.22, 'sine'], [3, 0.06, 'triangle']] as const) {
    const o = osc(ctx, type, f * r), og = ctx.createGain();
    og.gain.value = a;
    o.detune.value = (Math.random() - 0.5) * 6;
    o.connect(og).connect(lp);
    o.start(t); o.stop(t + dur + 2.5);
    last = o;
  }
  e.gain.setValueAtTime(0, t);
  e.gain.linearRampToValueAtTime(1, t + 1.4);
  e.gain.setValueAtTime(1, t + dur);
  e.gain.setTargetAtTime(0, t + dur, 0.6);
  lp.connect(e).connect(out.g);
  out.done(last!);
}

/** The eel snapping: a quick wet "chop" of its jaws, a low thump and a swirl of water. */
export function snap(ctx: AC, dest: AudioNode, t: number, vel: number, pan: number, pink: AudioBuffer): void {
  const out = outlet(ctx, dest, vel, pan);
  const o = osc(ctx, 'sine', 120), oe = ctx.createGain();
  o.frequency.setValueAtTime(170, t);
  o.frequency.exponentialRampToValueAtTime(55, t + 0.12);
  oe.gain.setValueAtTime(0, t);
  oe.gain.linearRampToValueAtTime(0.8, t + 0.005);
  oe.gain.setTargetAtTime(0, t + 0.01, 0.06);
  o.connect(oe).connect(out.g);
  // the jaws: a short, dull click
  const n = noiseSrc(ctx, pink, 1), bp = filter(ctx, 'bandpass', 1500, 1.4), ne = ctx.createGain();
  ne.gain.setValueAtTime(0, t);
  ne.gain.linearRampToValueAtTime(0.7, t + 0.003);
  ne.gain.setTargetAtTime(0, t + 0.006, 0.018);
  n.connect(bp).connect(ne).connect(out.g);
  // the water it moved
  const w = noiseSrc(ctx, pink, 0.6), wl = filter(ctx, 'lowpass', 700, 0.7), we = ctx.createGain();
  wl.frequency.setValueAtTime(900, t);
  wl.frequency.exponentialRampToValueAtTime(200, t + 0.4);
  we.gain.setValueAtTime(0, t);
  we.gain.linearRampToValueAtTime(0.35, t + 0.03);
  we.gain.setTargetAtTime(0, t + 0.06, 0.14);
  w.connect(wl).connect(we).connect(out.g);
  o.start(t); o.stop(t + 0.5);
  n.start(t, Math.random() * 4); n.stop(t + 0.2);
  w.start(t, Math.random() * 4); w.stop(t + 1);
  out.done(w);
}

// ---------- the stingray ----------

/**
 * A stingray lifting off the sand: a low, soft whoosh as its wings push off
 * (dark rumbling noise, swelling and opening up, then settling), with a
 * breath of sand hissing in it.
 */
export function rayLift(ctx: AC, dest: AudioNode, t: number, vel: number, pan: number, brown: AudioBuffer, pink: AudioBuffer): void {
  const out = outlet(ctx, dest, vel, pan);
  const n = noiseSrc(ctx, brown, 0.9), lp = filter(ctx, 'lowpass', 180, 0.9), e = ctx.createGain();
  lp.frequency.setValueAtTime(140, t);
  lp.frequency.exponentialRampToValueAtTime(620, t + 0.35);
  lp.frequency.exponentialRampToValueAtTime(160, t + 1.6);
  e.gain.setValueAtTime(0, t);
  e.gain.linearRampToValueAtTime(0.9, t + 0.25);
  e.gain.setTargetAtTime(0, t + 0.45, 0.45);
  n.connect(lp).connect(e).connect(out.g);
  const h = noiseSrc(ctx, pink, 1), hp = filter(ctx, 'bandpass', 2600, 0.8), he = ctx.createGain();
  he.gain.setValueAtTime(0, t);
  he.gain.linearRampToValueAtTime(0.1, t + 0.08);
  he.gain.setTargetAtTime(0, t + 0.15, 0.25);
  h.connect(hp).connect(he).connect(out.g);
  n.start(t, Math.random() * 6); n.stop(t + 3);
  h.start(t, Math.random() * 4); h.stop(t + 1.5);
  out.done(n);
}

/** A stingray settling into the sand: a soft, low puff as its wings flick sand over itself. */
export function raySettle(ctx: AC, dest: AudioNode, t: number, vel: number, pan: number, brown: AudioBuffer): void {
  const out = outlet(ctx, dest, vel, pan);
  const n = noiseSrc(ctx, brown, 0.8), lp = filter(ctx, 'lowpass', 300, 0.8), e = ctx.createGain();
  lp.frequency.setValueAtTime(380, t);
  lp.frequency.exponentialRampToValueAtTime(120, t + 0.8);
  e.gain.setValueAtTime(0, t);
  e.gain.linearRampToValueAtTime(0.7, t + 0.06);
  e.gain.setTargetAtTime(0, t + 0.1, 0.25);
  n.connect(lp).connect(e).connect(out.g);
  n.start(t, Math.random() * 6); n.stop(t + 1.6);
  out.done(n);
}
