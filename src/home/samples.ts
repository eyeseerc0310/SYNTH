// samples.ts (HOMEBASE) — the synth's sampled sounds: a choir, strings, a piano, mallets, plucked
// strings, reeds and the rest. Nothing is downloaded: each sound is worked out here, a few notes per
// octave, into a buffer (as if it had been recorded), and the synth plays it back like a sampler —
// the nearest of those notes, sped up or slowed down to the note asked for.
//
// How each is made:
//   CHOIR, OOH     — singers (a voice-like buzz, each with its own vibrato and drift) through the
//                    vowel's formants (a cascade of resonators, from bass to soprano by the note)
//   STRINGS        — eight bowed (saw-like) voices with vibrato, bow noise, a violin-ish body
//   ACCORDION      — three reeds (two a little apart, so they beat, and one an octave down)
//   PAN FLUTE      — a stopped pipe (odd harmonics), breath tuned to the note, a chiff to start
//   PIANO          — 40–80 partials, stretched (inharmonic) and each in two strings that beat,
//                    struck an eighth of the way along, dying away in two stages
//   E.PIANO        — a tine (a quick drop, a long sustain, its own high mode) seen lopsided by its
//                    pickup: the bark, strongest as the note starts
//   VIBES, MARIMBA, MUSIC BOX, KALIMBA, STEEL DRUM — their bars', tines' or pan's own modes (the
//                    marimba's tube, the kalimba's buzz, the pan's octave swelling up after the strike)
//   HARP, GUITAR, HARPSICHORD — plucked strings (Karplus–Strong), plucked where each is, with a body
//                    (the harp by a fingertip near the middle, the guitar by a pick near the bridge)
//
// The sounds that hold (CHOIR, OOH, STRINGS, ACCORDION, PAN FLUTE) are built so that, once started,
// they repeat exactly every two seconds (every pitch, wobble and noise is a whole number of times
// round in that time): they loop without a seam. The rest ring out and end.

export const INSTS = ['choir', 'ooh', 'strings', 'piano', 'epiano', 'vibes', 'marimba', 'musicbox', 'kalimba', 'steel', 'harp', 'guitar', 'harpsi', 'accordion', 'panflute'] as const;
export type Inst = (typeof INSTS)[number];
export const INST_NAME: Record<Inst, string> = {
  choir: 'CHOIR', ooh: 'OOH', strings: 'STRINGS', piano: 'PIANO', epiano: 'E.PIANO', vibes: 'VIBES', marimba: 'MARIMBA', musicbox: 'MUSIC BOX',
  kalimba: 'KALIMBA', steel: 'STEEL DRUM', harp: 'HARP', guitar: 'GUITAR', harpsi: 'HARPSICHORD', accordion: 'ACCORDION', panflute: 'PAN FLUTE',
};
export const isInst = (w: string): w is Inst => (INSTS as readonly string[]).includes(w);

/** One recorded note: its samples (at `rate`), its pitch (Hz), and its loop (in samples; both 0: it plays once). */
export interface Take { data: Float32Array; rate: number; f0: number; loopStart: number; loopEnd: number }

const TAU = 2 * Math.PI;
const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const db = (d: number) => Math.pow(10, d / 20);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** The loop's length (s): everything that moves in a held sound goes round a whole number of times in it. */
const T = 2;

function rng(seed: number): () => number {
  let s = (Math.imul(seed | 0, 2654435761) ^ 0x5bd1e995) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

type Filt = (x: Float64Array) => void;

/** RBJ biquads (in place). bp: 0 dB at its peak; peak/ls/hs: `gain` dB. */
function bq(type: 'lp' | 'hp' | 'bp' | 'peak' | 'ls' | 'hs', f: number, q: number, sr: number, gain = 0): Filt {
  const w = (TAU * Math.min(f, sr * 0.48)) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, gain / 40), sq = 2 * Math.sqrt(A) * al;
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
  else if (type === 'ls') { b0 = A * (A + 1 - (A - 1) * cs + sq); b1 = 2 * A * (A - 1 - (A + 1) * cs); b2 = A * (A + 1 - (A - 1) * cs - sq); a0 = A + 1 + (A - 1) * cs + sq; a1 = -2 * (A - 1 + (A + 1) * cs); a2 = A + 1 + (A - 1) * cs - sq; }
  else { b0 = A * (A + 1 + (A - 1) * cs + sq); b1 = -2 * A * (A - 1 + (A + 1) * cs); b2 = A * (A + 1 + (A - 1) * cs - sq); a0 = A + 1 - (A - 1) * cs + sq; a1 = 2 * (A - 1 - (A + 1) * cs); a2 = A + 1 - (A - 1) * cs - sq; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  return x => {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const x0 = x[i];
      let y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      if (y0 < 1e-30 && y0 > -1e-30) y0 = 0;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0; x[i] = y0;
    }
  };
}

/** A formant: a two-pole resonator with 1 at DC (Klatt's), so a cascade of them makes a vowel. */
function resonator(F: number, BW: number, sr: number): Filt {
  if (F > sr * 0.45) return () => {};
  const C = -Math.exp((-TAU * BW) / sr), B = 2 * Math.exp((-Math.PI * BW) / sr) * Math.cos((TAU * F) / sr), A = 1 - B - C;
  return x => {
    let y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { let y0 = A * x[i] + B * y1 + C * y2; if (y0 < 1e-30 && y0 > -1e-30) y0 = 0; y2 = y1; y1 = y0; x[i] = y0; }
  };
}

/** One cycle of a wave with harmonics 1..K (their levels and phases), long enough to read smoothly. */
function table(K: number, amp: (k: number) => number, phase: (k: number) => number): Float64Array {
  let N = 2048;
  while (N < K * 8 && N < 16384) N *= 2;
  const t = new Float64Array(N + 1);
  for (let k = 1; k <= K; k++) {
    const a = amp(k);
    if (!a) continue;
    const w = (TAU * k) / N, cw = Math.cos(w), sw = Math.sin(w), p = phase(k);
    let c = Math.cos(p), s = Math.sin(p);
    for (let i = 0; i < N; i++) { t[i] += a * s; const c2 = c * cw - s * sw; s = s * cw + c * sw; c = c2; }
  }
  t[N] = t[0];
  return t;
}
const rmsOf = (x: Float64Array, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
/** How many harmonics of f0 stay clear of the top, with the take played up to half a `step` faster. */
const kmax = (f0: number, sr: number, step: number, cap: number) => Math.max(1, Math.floor(Math.min(cap, (0.45 * sr) / Math.pow(2, (step / 2 + 0.5) / 12)) / f0));
/** White noise that repeats every `n` samples (so a held sound's breath loops too). */
function loopNoise(n: number, R: () => number): Float64Array { const x = new Float64Array(n); for (let i = 0; i < n; i++) x[i] = 2 * R() - 1; return x; }
/** A control block that divides the loop (so the slow wobbles land on it exactly). */
const blockFor = (P: number) => [16, 8, 4, 2, 1].find(b => P % b === 0)!;

interface Ens {
  voices: number;
  rate: [number, number];   // vibrato rate range (Hz)
  vib: number;              // vibrato depth (a fraction of the pitch)
  drift: number;            // slow wander (a fraction)
  spread: number;           // how far apart the voices may sit (Hz, rounded to the loop)
  fade: number;             // each voice's fade in (s)
  stagger: number;          // how late a voice may come in (s)
  vibIn: number;            // when the vibrato starts (s; it grows over 0.4 s)
  shimmer: number;          // a slow swell in each voice's level
  scoop?: number;           // starts this much flat and rises (a fraction)…
  scoopT?: number;          // …over about this long (s)
}

/** Voices reading `tabs` (one each, or one for all) at about f0, each with its own vibrato, drift and entry: added into `out`. */
function ensemble(out: Float64Array, tabs: Float64Array | Float64Array[], f0: number, sr: number, o: Ens, R: () => number, gain = 1): void {
  const P = T * sr, B = blockFor(P), vibLen = 0.4 * sr;
  // (most of the vibrato is shared, as a section breathes together: the voices drift apart slowly, not in a flutter)
  const shared = o.voices > 1 ? 0.6 : 0, crate = Math.max(1, Math.round((o.rate[0] + o.rate[1]) / 2 * T)) / T, cph = R() * TAU;
  for (let v = 0; v < o.voices; v++) {
    const tab = Array.isArray(tabs) ? tabs[v % tabs.length] : tabs, N = tab.length - 1;
    const rate = Math.max(1, Math.round((o.rate[0] + (o.rate[1] - o.rate[0]) * R()) * T)) / T;
    const f = f0 + (o.voices > 1 ? Math.round(o.spread * T * (2 * R() - 1)) / T : 0);
    const pv = R() * TAU, p1 = R() * TAU, p2 = R() * TAU, ps = R() * TAU;
    const start = Math.round(o.stagger * R() * sr), fade = Math.max(1, o.fade * sr), vin = o.vibIn * sr;
    let ph = R();
    for (let n0 = 0; n0 < out.length; n0 += B) {
      const t = n0 / sr, k = n0 - start;
      if (k + B <= 0) continue;
      const dv = n0 < vin ? 0 : n0 < vin + vibLen ? o.vib * (0.5 - 0.5 * Math.cos((Math.PI * (n0 - vin)) / vibLen)) : o.vib;
      let m = 1 + dv * ((1 - shared) * Math.sin(TAU * rate * t + pv) + shared * Math.sin(TAU * crate * t + cph)) + o.drift * (0.6 * Math.sin((TAU * t) / T + p1) + 0.4 * Math.sin((TAU * 2 * t) / T + p2));
      if (o.scoop) m *= 1 - o.scoop * Math.exp(-Math.max(0, k) / ((o.scoopT ?? 0.05) * sr));
      const a = gain * (1 + o.shimmer * Math.sin((TAU * 3 * t) / T + ps)), inc = (f * m) / sr;
      const end = Math.min(out.length, n0 + B);
      for (let n = n0; n < end; n++) {
        const kk = n - start;
        if (kk < 0) continue;
        ph += inc; ph -= Math.floor(ph);
        const x = ph * N, i = x | 0, fr = x - i;
        out[n] += (kk < fade ? 0.5 - 0.5 * Math.cos((Math.PI * kk) / fade) : 1) * a * (tab[i] + (tab[i + 1] - tab[i]) * fr);
      }
    }
  }
}

/** A few early reflections (a room, close up), all within 60 ms. */
function room(x: Float64Array, sr: number, amt: number): void {
  const taps: [number, number][] = [[11.3, 0.32], [17.9, -0.27], [23.1, 0.22], [31.7, -0.18], [41.3, 0.14], [53.9, -0.1]];
  const y = Float64Array.from(x);
  for (const [ms, g] of taps) { const d = Math.round((ms * sr) / 1000); for (let i = d; i < x.length; i++) y[i] += amt * g * x[i - d]; }
  x.set(y);
}

/** A hall (a small feedback delay network), for a held sound looping over [ls, ls + P): the loop gets the
 * hall as if the sound had always been going (so it loops too), crossfaded in from the start before ls. */
function hall(x: Float64Array, sr: number, ls: number, P: number, rt: number, mix: number): void {
  const len = ls + 3 * P + 256, e = new Float64Array(len);
  for (let n = 0; n < len; n++) e[n] = n < ls ? x[n] : x[ls + ((n - ls) % P)];
  const pre = Math.round(0.018 * sr), ms = [53.1, 67.7, 79.3, 97.1], d = ms.map(m => Math.round((m * sr) / 1000));
  const g = d.map(k => Math.pow(10, (-3 * k) / (rt * sr))), damp = Math.exp((-TAU * 4500) / sr);
  const lines = d.map(k => new Float64Array(k)), pos = [0, 0, 0, 0], lp = [0, 0, 0, 0];
  // (two diffusers on the way in)
  const ap = [Math.round(0.0047 * sr), Math.round(0.0017 * sr)].map(k => ({ b: new Float64Array(k), i: 0 }));
  const w = new Float64Array(len);
  for (let n = 0; n < len; n++) {
    let v = n >= pre ? e[n - pre] : 0;
    for (const a of ap) { const z = a.b[a.i]; const u = v + 0.6 * z; a.b[a.i] = u; a.i = (a.i + 1) % a.b.length; v = z - 0.6 * u; }
    const o = [0, 1, 2, 3].map(i => lines[i][pos[i]]);
    w[n] = o[0] + o[1] + o[2] + o[3];
    // Householder mix (each line gets the others, the same total)
    const h = 0.5 * (o[0] + o[1] + o[2] + o[3]);
    for (let i = 0; i < 4; i++) {
      lp[i] = (1 - damp) * (g[i] * (o[i] - h)) + damp * lp[i];
      if (lp[i] < 1e-30 && lp[i] > -1e-30) lp[i] = 0;
      lines[i][pos[i]] = lp[i] + v;
      pos[i] = (pos[i] + 1) % lines[i].length;
    }
  }
  const wet = mix / (rmsOf(w, ls + 2 * P, ls + 3 * P) / (rmsOf(x, ls, ls + P) || 1) || 1), X = Math.min(ls, Math.round(0.4 * sr));
  for (let n = 0; n < x.length; n++) {
    const steady = w[Math.min(len - 1, n + 2 * P)];
    const k = n < ls - X ? 0 : n >= ls ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * (n - (ls - X))) / X);
    x[n] += wet * (w[n] * (1 - k) + steady * k);
  }
}

/** Levels it (its RMS over the stretch measured → 0.2), trims a one-shot's silent tail and fades its end. */
function finish(x: Float64Array, sr: number, f0: number, loop: [number, number] | null, from: number, len: number): Take {
  const a = Math.round(from * sr), b = Math.min(x.length, a + Math.round(len * sr));
  const g = 0.2 / (rmsOf(x, a, b) || 1);
  let end = x.length;
  if (!loop) {
    let peak = 0;
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
    let last = 0;
    for (let i = x.length - 1; i >= 0; i--) if (Math.abs(x[i]) > peak * 5e-4) { last = i; break; }
    end = Math.min(x.length, last + Math.round(0.05 * sr));
    const f = Math.min(Math.round(0.3 * sr), Math.floor(end / 3));
    for (let i = 0; i < f; i++) x[end - f + i] *= 0.5 + 0.5 * Math.cos((Math.PI * i) / f);
  }
  const data = new Float32Array(end);
  for (let i = 0; i < end; i++) data[i] = x[i] * g;
  return { data, rate: sr, f0, loopStart: loop ? loop[0] : 0, loopEnd: loop ? loop[1] : 0 };
}

// ---------- held sounds ----------

/** Vowel formants (Hz) and bandwidths, for bass, tenor, alto and soprano (at the notes given). */
const VOWELS: Record<'a' | 'u', [number, number[], number[]][]> = {
  a: [
    [43, [600, 1040, 2250, 2450, 2750], [60, 70, 110, 120, 130]],
    [52, [650, 1080, 2650, 2900, 3250], [80, 90, 120, 130, 140]],
    [62, [800, 1150, 2800, 3500, 4950], [80, 90, 120, 130, 140]],
    [72, [800, 1150, 2900, 3900, 4950], [80, 90, 120, 130, 140]],
  ],
  u: [
    [43, [350, 600, 2400, 2675, 2950], [40, 80, 100, 120, 120]],
    [52, [350, 600, 2700, 2900, 3300], [40, 60, 100, 120, 120]],
    [62, [325, 700, 2530, 3500, 4950], [50, 60, 170, 180, 200]],
    [72, [350, 600, 2700, 2900, 3300], [50, 60, 170, 180, 200]],
  ],
};
function vowelAt(v: 'a' | 'u', note: number): { F: number[]; BW: number[] } {
  const t = VOWELS[v];
  if (note <= t[0][0]) return { F: t[0][1], BW: t[0][2] };
  for (let i = 1; i < t.length; i++) if (note <= t[i][0]) {
    const u = (note - t[i - 1][0]) / (t[i][0] - t[i - 1][0]);
    return { F: t[i][1].map((f, j) => f * Math.pow(t[i - 1][1][j] / f, 1 - u)), BW: t[i][2].map((b, j) => b + (t[i - 1][2][j] - b) * (1 - u)) };
  }
  return { F: t[t.length - 1][1], BW: t[t.length - 1][2] };
}

function choir(root: number, sr: number, vowel: 'a' | 'u'): Take {
  const f0 = Math.round(hz(root) * T) / T, R = rng(root * 31 + (vowel === 'a' ? 1 : 2));
  const voices = 8, fade = vowel === 'a' ? 0.09 : 0.14, K = kmax(f0, sr, 3, 9000);
  const tabs = Array.from({ length: voices }, () => table(K, k => Math.pow(k, vowel === 'a' ? -1 : -1.45), () => R() * TAU)), tab = tabs[0];
  const P = T * sr, ls = Math.round(0.8 * sr), x = new Float64Array(ls + P + 128);
  ensemble(x, tabs, f0, sr, { voices, rate: [4.6, 5.9], vib: 0.0042, drift: vowel === 'a' ? 0.0011 : 0.0016, spread: f0 > 140 && vowel === 'u' ? 0.5 : 0, fade, stagger: 0.05, vibIn: 0.12, shimmer: 0.07 }, R);
  // breath, through the same vowel
  const nz = loopNoise(P, R), br = (vowel === 'a' ? 0.06 : 0.1) * Math.sqrt(voices) * rmsOf(tab);
  for (let n = 0; n < x.length; n++) x[n] += br * nz[n % P] * (n < fade * sr ? 0.5 - 0.5 * Math.cos((Math.PI * n) / (fade * sr)) : 1);
  const { F, BW } = vowelAt(vowel, root);
  F.forEach((f, i) => resonator(f, BW[i], sr)(x));
  bq('hp', 70, 0.7, sr)(x);
  hall(x, sr, ls, P, 1.8, 0.55);
  return finish(x, sr, f0, [ls, ls + P], 0.8, 0.6);
}

function strings(root: number, sr: number): Take {
  const f0 = Math.round(hz(root) * T) / T, R = rng(root * 17 + 3);
  const K = kmax(f0, sr, 4, 11000), lv = Array.from({ length: K }, () => db((R() - 0.5) * 3));
  const tabs = Array.from({ length: 8 }, () => table(K, k => lv[k - 1] / k, () => R() * TAU)), tab = tabs[0];
  const P = T * sr, ls = Math.round(0.8 * sr), x = new Float64Array(ls + P + 128);
  ensemble(x, tabs, f0, sr, { voices: 8, rate: [4.9, 6.1], vib: 0.003, drift: 0.0012, spread: f0 > 180 ? 0.5 : 0, fade: 0.16, stagger: 0.07, vibIn: 0.18, shimmer: 0.05 }, R);
  // the bows' noise
  const nz = loopNoise(P, R), bow = new Float64Array(x.length);
  for (let n = 0; n < x.length; n++) bow[n] = nz[n % P] * Math.min(1, n / (0.16 * sr));
  bq('bp', 2800, 0.6, sr)(bow);
  const g = (0.05 * Math.sqrt(8) * rmsOf(tab)) / (rmsOf(bow, ls) || 1);
  for (let n = 0; n < x.length; n++) x[n] += g * bow[n];
  for (const f of [bq('hp', 55, 0.7, sr), bq('peak', 290, 1.4, sr, 4), bq('peak', 520, 1.5, sr, 2), bq('peak', 1400, 1.3, sr, -3), bq('peak', 2600, 1, sr, 4), bq('lp', 7500, 0.6, sr), bq('lp', 10000, 0.7, sr)]) f(x);
  room(x, sr, 0.35);
  hall(x, sr, ls, P, 1.6, 0.45);
  return finish(x, sr, f0, [ls, ls + P], 0.8, 0.6);
}

function accordion(root: number, sr: number): Take {
  // (the pitch a whole number of Hz, so the reed an octave down loops too)
  const f0 = Math.max(2, Math.round(hz(root) * T / 2) * 2) / T, R = rng(root * 23 + 7);
  // (the harmonics' phases scattered, as a real reed's are: the same buzz, without a sharp edge each cycle)
  const ph = Array.from({ length: 512 }, () => R() * TAU);
  const reed = (K: number) => table(K, k => Math.pow(k, -0.75) * (k % 2 ? 1 : 0.75), k => (k === 1 ? 0 : ph[k % 512]));
  const tab = reed(kmax(f0, sr, 4, 7000)), low = reed(kmax(f0 / 2, sr, 4, 7000));
  const P = T * sr, ls = Math.round(0.5 * sr), x = new Float64Array(ls + P + 128);
  const beat = clamp(Math.round(f0 * 0.0075 * T) / T, 1 / T, 6);
  const one: Ens = { voices: 1, rate: [5, 5], vib: 0, drift: 0.0002, spread: 0, fade: 0.035, stagger: 0, vibIn: 10, shimmer: 0.01 };
  ensemble(x, tab, f0, sr, one, R, 1);
  ensemble(x, tab, f0 + beat, sr, one, R, 0.85);
  ensemble(x, low, f0 / 2, sr, one, R, 0.35);
  // the bellows
  const pb = R() * TAU;
  for (let n = 0; n < x.length; n++) x[n] *= 1 + 0.03 * Math.sin((TAU * n) / sr / T + pb);
  for (const f of [bq('hp', 70, 0.7, sr), bq('peak', 1100, 1, sr, 3), bq('hs', 3500, 0.7, sr, -5), bq('lp', 6500, 0.7, sr)]) f(x);
  room(x, sr, 0.4);
  return finish(x, sr, f0, [ls, ls + P], 0.5, 0.6);
}

function panflute(root: number, sr: number): Take {
  const f0 = Math.round(hz(root) * T) / T, R = rng(root * 41 + 11);
  const amps: Record<number, number> = { 1: 1, 2: 0.03, 3: 0.13, 4: 0.01, 5: 0.04, 7: 0.012 };
  const tab = table(Math.min(7, kmax(f0, sr, 4, 12000)), k => amps[k] ?? 0, () => 0);
  const P = T * sr, ls = Math.round(0.8 * sr), x = new Float64Array(ls + P + 128);
  ensemble(x, tab, f0, sr, { voices: 1, rate: [4.8, 5.3], vib: 0.0028, drift: 0.0008, spread: 0, fade: 0.05, stagger: 0, vibIn: 0.3, shimmer: 0.05, scoop: 0.012, scoopT: 0.05 }, R);
  const tone = rmsOf(x, ls);
  // breath: some tuned to the note (the pipe's own), some airy; both sway a little
  const nz = loopNoise(P, R), pitched = new Float64Array(x.length), air = new Float64Array(x.length);
  for (let n = 0; n < x.length; n++) { pitched[n] = nz[n % P]; air[n] = nz[(n + (P >> 1)) % P]; }
  bq('bp', f0, 10, sr)(pitched);
  bq('hp', 1800, 0.7, sr)(air); bq('lp', 9000, 0.7, sr)(air);
  const gp = (0.2 * tone) / (rmsOf(pitched, ls) || 1), ga = (0.07 * tone) / (rmsOf(air, ls) || 1), pb = R() * TAU;
  for (let n = 0; n < x.length; n++) {
    const sway = (1 + 0.2 * Math.sin((TAU * n) / sr / T + pb)) * Math.min(1, n / (0.03 * sr));
    x[n] += sway * (gp * pitched[n] + ga * air[n]);
  }
  // the chiff as it starts
  const ch = new Float64Array(Math.round(0.2 * sr));
  for (let n = 0; n < ch.length; n++) ch[n] = (2 * R() - 1) * Math.exp(-n / (0.025 * sr));
  bq('bp', Math.min(3 * f0, 8000), 2, sr)(ch);
  const gc = (0.9 * tone) / (rmsOf(ch, 0, Math.round(0.03 * sr)) || 1);
  for (let n = 0; n < ch.length; n++) x[n] += gc * ch[n];
  bq('lp', 9000, 0.7, sr)(x);
  hall(x, sr, ls, P, 1.4, 0.3);
  return finish(x, sr, f0, [ls, ls + P], 0.8, 0.6);
}

// ---------- struck and plucked ----------

interface Mode {
  r?: number;       // frequency, as a multiple of the note's…
  abs?: number;     // …or in Hz (a body's resonance)
  a: number;        // level
  tau: number;      // decay (s, to 1/e)
  det?: number;     // two of it, this many cents apart (they beat)
  swell?: number;   // grows in over about this long (s)
  bend?: number;    // starts this much sharp (a fraction)…
  bendT?: number;   // …settling over about this long (s)
}

/** Decaying sines (a bar's, a tine's or a pan's modes), added into `out`. */
function modes(out: Float64Array, f0: number, sr: number, list: Mode[], maxHz: number, attack: number): void {
  const att = Math.max(1, attack * sr);
  for (const m of list) {
    const f = m.abs ?? f0 * (m.r ?? 1);
    if (f > maxHz) continue;
    // (a pair beating: one louder than the other, so they waver but never cancel)
    const parts: [number, number][] = m.det ? [[f * Math.pow(2, m.det / 2400), 0.72], [f * Math.pow(2, -m.det / 2400), 0.28]] : [[f, 1]];
    const nEnd = Math.min(out.length, Math.ceil(m.tau * sr * Math.log(2e4 * m.a + 1)) + (m.swell ? Math.ceil(5 * m.swell * sr) : 0));
    const dec = Math.exp(-1 / (m.tau * sr)), sw = m.swell ? Math.exp(-1 / (m.swell * sr)) : 0;
    for (const [fc, share] of parts) {
      let env = m.a * share, swl = 1, ph = 0;
      const w = (TAU * fc) / sr, cw = Math.cos(w), sn = Math.sin(w);
      let c = 1, s = 0;
      for (let n = 0; n < nEnd; n++) {
        let v: number;
        if (m.bend) { ph += (w * (1 + m.bend * Math.exp(-n / ((m.bendT ?? 0.03) * sr)))); v = Math.sin(ph); }
        else { v = s; const c2 = c * cw - s * sn; s = s * cw + c * sn; c = c2; }
        const a = n < att ? 0.5 - 0.5 * Math.cos((Math.PI * n) / att) : 1;
        out[n] += a * env * (m.swell ? 1 - swl : 1) * v;
        env *= dec; swl *= sw;
      }
    }
  }
}

/** A burst of filtered noise (a mallet's knock, a hammer's thump, a pluck's tick), added into `out`. */
function knock(out: Float64Array, sr: number, R: () => number, level: number, tau: number, filts: Filt[]): void {
  const n = Math.min(out.length, Math.round(tau * 8 * sr)), x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = (2 * R() - 1) * Math.exp(-i / (tau * sr)) * Math.min(1, i / (0.0005 * sr));
  for (const f of filts) f(x);
  const g = level / (rmsOf(x, 0, Math.max(1, Math.round(tau * sr))) || 1);
  for (let i = 0; i < n; i++) out[i] += g * x[i];
}

const lenFor = (s: number, sr: number) => new Float64Array(Math.round(s * sr));

function piano(root: number, sr: number): Take {
  const f0 = hz(root), R = rng(root * 13 + 5);
  const B = root >= 45 ? Math.pow(10, -3.4 + 0.022 * (root - 60)) : Math.pow(10, -3.73) * (1 + 0.03 * (45 - root));
  const tau2 = clamp(7 * Math.pow(2, -(root - 40) / 16), 0.35, 9), dur = clamp(2.5 + 3.5 * Math.pow(2, -(root - 48) / 18), 2.2, 6.5);
  const x = lenFor(dur, sr), top = Math.min(10000, (0.45 * sr) / Math.pow(2, 2.5 / 12));
  const fc = 1600 * Math.pow(f0 / 262, 0.4), x0 = 1 / 8.3;
  for (let k = 1; k <= 80; k++) {
    const fk = k * f0 * Math.sqrt(1 + B * k * k);
    if (fk > top) break;
    // struck an eighth of the way along, through felt (a gentle top), off a soundboard (weak in the deep bass)
    const a = (Math.abs(Math.sin(Math.PI * k * x0)) / k) / Math.sqrt(1 + Math.pow(fk / fc, 4)) * (fk * fk / (fk * fk + 90 * 90));
    if (a < 1e-4) continue;
    const t2 = tau2 / (1 + Math.pow(fk / 1800, 1.3)), t1 = t2 / 5;
    const nEnd = Math.min(x.length, Math.ceil(t2 * sr * Math.log(1.2e4 * a)));
    // (its strings a cent or so apart: they beat, slower low down)
    const beat = (TAU * fk * (0.3 + 0.9 * R()) / 1731) / sr;
    const env = (n: number) => a * (0.75 * Math.exp(-n / (t1 * sr)) + 0.25 * Math.exp(-n / (t2 * sr))) * (1 - 0.35 * Math.pow(Math.sin(0.5 * beat * n), 2));
    const w = (TAU * fk) / sr, cw = Math.cos(w), sn = Math.sin(w);
    let c = 1, s = 0, eA = env(0);
    for (let n0 = 0; n0 < nEnd; n0 += 64) {
      const n1 = Math.min(nEnd, n0 + 64), eB = env(n1), de = (eB - eA) / (n1 - n0);
      let e = eA;
      for (let n = n0; n < n1; n++) { x[n] += e * s; const c2 = c * cw - s * sn; s = s * cw + c * sn; c = c2; e += de; }
      eA = eB;
    }
  }
  const body = rmsOf(x, 0, Math.round(0.05 * sr));
  knock(x, sr, R, 0.12 * body, 0.004, [bq('lp', 2500 * Math.pow(f0 / 262, 0.3), 0.7, sr)]);
  knock(x, sr, R, 0.08 * body, 0.03, [bq('bp', 140, 2, sr)]);
  for (let n = 0; n < Math.round(0.001 * sr); n++) x[n] *= n / (0.001 * sr);
  for (const f of [bq('hp', 30, 0.7, sr), bq('peak', 250, 1, sr, 1.5), bq('peak', 3000, 1.5, sr, 1)]) f(x);
  return finish(x, sr, f0, null, 0.005, 0.15);
}

function epiano(root: number, sr: number): Take {
  // a tine piano: the tine rings (a quick drop, then a long sustain) with its own higher mode (a cantilever's, 6.27 times up)
  // dying fast; the pickup sees it lopsided (tanh, off-centre), which gives the bark: the second harmonic and up, most at the start
  const f0 = hz(root), R = rng(root * 37 + 3), dur = clamp(3.4 + 2 * Math.pow(2, -(root - 48) / 24), 2.5, 5.5), x = lenFor(dur, sr);
  const tau = clamp(3 * Math.pow(2, -(root - 60) / 18), 0.5, 7), w = (TAU * f0) / sr, top = maxFor(sr, 6);
  const ding = 6.27 * f0 < top ? 0.22 : 0, wd = (TAU * 6.27 * f0) / sr;
  const gain = 2.6 * clamp((90 - root) / 36, 0.35, 1.1), off = 0.32, t0 = Math.tanh(gain * off);
  const ph = R() * TAU;
  for (let n = 0; n < x.length; n++) {
    const t = n / sr, A = 0.5 * Math.exp(-t / tau) + 0.5 * Math.exp(-t / (tau / 7));
    const d = A * Math.sin(w * n) + ding * Math.exp(-t / 0.05) * Math.sin(wd * n + ph);
    x[n] = (Math.tanh(gain * (d + off)) - t0) / gain * Math.min(1, n / (0.0008 * sr));
  }
  // (the pickup hears the tine's speed more than where it is: a little more top)
  for (const f of [bq('hp', 45, 0.7, sr), bq('hs', 1200, 0.7, sr, 3), bq('peak', 2600, 1.2, sr, 2), bq('lp', 7500, 0.7, sr)]) f(x);
  const body = rmsOf(x, 0, Math.round(0.05 * sr));
  knock(x, sr, R, 0.1 * body, 0.005, [bq('lp', 900, 0.7, sr)]);
  return finish(x, sr, f0, null, 0.005, 0.15);
}

const maxFor = (sr: number, step: number) => (0.45 * sr) / Math.pow(2, (step / 2 + 0.5) / 12);

function vibes(root: number, sr: number): Take {
  const f0 = hz(root), R = rng(root * 7 + 1), t0 = clamp(3.2 * Math.pow(2, -(root - 65) / 24), 0.6, 7);
  const x = lenFor(Math.min(6, t0 * 2.2 + 0.4), sr);
  modes(x, f0, sr, [{ r: 1, a: 1, tau: t0, det: 0.6 }, { r: 4, a: 0.22, tau: t0 / 3.5 }, { r: 10, a: 0.05, tau: t0 / 10 }], maxFor(sr, 6), 0.0015);
  knock(x, sr, R, 0.05, 0.002, [bq('lp', 3000, 0.7, sr)]);
  return finish(x, sr, f0, null, 0.005, 0.15);
}

function marimba(root: number, sr: number): Take {
  // a rosewood bar: short, its fourth-partial "tok" gone at once, the tube under it swelling the note a moment; a soft mallet's thud
  const f0 = hz(root), R = rng(root * 5 + 2), t0 = clamp(0.62 * Math.pow(2, -(root - 60) / 18), 0.16, 2.2);
  const x = lenFor(Math.min(3.5, t0 * 5 + 0.3), sr);
  modes(x, f0, sr, [{ r: 1, a: 1, tau: t0 }, { r: 1, a: 0.5, tau: t0 * 1.6, swell: 0.018 }, { r: 3.93, a: 0.32, tau: t0 / 7 }, { r: 9.2, a: 0.1, tau: t0 / 20 }, { abs: Math.min(2200, 2.4 * f0), a: 0.06, tau: 0.012 }], maxFor(sr, 6), 0.003);
  knock(x, sr, R, 0.4, 0.007, [bq('lp', 700, 0.7, sr), bq('peak', 250, 1, sr, 4)]);
  bq('peak', 2 * f0 < 4000 ? 2 * f0 : 4000, 1.5, sr, -3)(x);
  return finish(x, sr, f0, null, 0.005, 0.15);
}

function musicbox(root: number, sr: number): Take {
  const f0 = hz(root), R = rng(root * 3 + 9), t0 = clamp(2.2 * Math.pow(2, -(root - 76) / 24), 0.6, 5);
  const x = lenFor(Math.min(6, t0 * 2.4 + 0.3), sr);
  modes(x, f0, sr, [{ r: 1, a: 1, tau: t0, det: 2 }, { r: 2, a: 0.06, tau: t0 / 2 }, { r: 5.93, a: 0.22, tau: t0 / 7 }, { r: 17.5, a: 0.07, tau: t0 / 18 }], maxFor(sr, 6), 0.0004);
  knock(x, sr, R, 0.04, 0.0008, [bq('hp', 3000, 0.7, sr)]);
  bq('peak', 900, 1.5, sr, 4)(x); bq('hp', 150, 0.7, sr)(x);
  return finish(x, sr, f0, null, 0.005, 0.15);
}

function kalimba(root: number, sr: number): Take {
  const f0 = hz(root), R = rng(root * 11 + 4), t0 = clamp(1.3 * Math.pow(2, -(root - 67) / 24), 0.4, 3.5);
  const x = lenFor(Math.min(5, t0 * 3 + 0.3), sr);
  modes(x, f0, sr, [{ r: 1, a: 1, tau: t0, bend: 0.006, bendT: 0.02 }, { r: 2.02, a: 0.06, tau: t0 / 2 }, { r: 5.4, a: 0.5, tau: t0 / 9 }, { r: 13.2, a: 0.14, tau: t0 / 25 }, { abs: 230, a: 0.15, tau: 0.06 }], maxFor(sr, 6), 0.0008);
  knock(x, sr, R, 0.16, 0.008, [bq('lp', 700, 0.7, sr)]);
  // the buzz: the tine rattling on its bridge for a moment (a little noise, at the note's own beat)
  const bz = new Float64Array(Math.round(0.25 * sr));
  for (let n = 0; n < bz.length; n++) bz[n] = (2 * R() - 1) * Math.exp(-n / (0.05 * sr)) * Math.max(0, Math.sin((TAU * f0 * n) / sr));
  bq('bp', Math.min(3500, 6 * f0), 1.2, sr)(bz);
  const gb = (0.12 * rmsOf(x, 0, Math.round(0.05 * sr))) / (rmsOf(bz, 0, Math.round(0.05 * sr)) || 1);
  for (let n = 0; n < bz.length; n++) x[n] += gb * bz[n];
  bq('peak', 220, 2, sr, 4)(x); bq('peak', 1000, 1, sr, 2)(x);
  return finish(x, sr, f0, null, 0.005, 0.15);
}

function steel(root: number, sr: number): Take {
  const f0 = hz(root), R = rng(root * 19 + 6), t0 = clamp(1.3 * Math.pow(2, -(root - 64) / 30), 0.45, 3);
  const x = lenFor(Math.min(5, t0 * 3.2 + 0.3), sr);
  // a pan's note: its octave and twelfth tuned in, the octave swelling up after the strike (the "wah"), a ping of metal
  modes(x, f0, sr, [
    { r: 1, a: 1, tau: t0, bend: 0.005, bendT: 0.025 }, { r: 2, a: 0.85, tau: t0 * 0.8, det: 5, swell: 0.05 },
    { r: 3, a: 0.4, tau: t0 * 0.5, swell: 0.025 }, { r: 4, a: 0.2, tau: t0 * 0.32 }, { r: 5, a: 0.08, tau: t0 * 0.2 }, { r: 2.62, a: 0.05, tau: t0 * 0.2 },
  ], maxFor(sr, 6), 0.0015);
  knock(x, sr, R, 0.08, 0.004, [bq('lp', 500, 0.7, sr)]);
  knock(x, sr, R, 0.05, 0.002, [bq('hp', 2500, 0.7, sr)]);
  bq('peak', 2200, 1, sr, 2)(x); bq('lp', 9000, 0.7, sr)(x);
  return finish(x, sr, f0, null, 0.005, 0.15);
}

interface Pluck {
  beta: number;     // where it's plucked (a fraction of the string)
  width: number;    // how soft the pluck (a fraction of the period)
  g1: number;       // the loop's damping of the top (0: none; 0.25: a lot)
  tau: number;      // how long the note rings (s, to 1/e)
  noise: number;
  octave?: number;  // a second string an octave up (a harpsichord's 4'), this loud
  pick?: number;    // a pick's click, this loud
  body: Filt[];
}

/** One plucked string (Karplus–Strong): `n1` samples round, its bridge force for `len` samples. */
function string(len: number, n1: number, sr: number, o: Pluck, R: () => number): Float64Array {
  // the force at the bridge from a string plucked at beta: a pulse beta long (softened by the finger)
  const init = new Float64Array(n1), on = Math.max(1, Math.round(o.beta * n1));
  for (let i = 0; i < n1; i++) init[i] = (i < on ? 1 : -on / (n1 - on)) + o.noise * (2 * R() - 1);
  const w = Math.max(1, Math.round(o.width * n1));
  if (w > 1) {
    const sm = new Float64Array(n1);
    for (let i = 0; i < n1; i++) { let s = 0; for (let j = 0; j < w; j++) s += init[(i + j) % n1]; sm[i] = s / w; }
    init.set(sm);
  }
  const mean = init.reduce((a, b) => a + b, 0) / n1;
  // (the loop's damping: its top gentle enough that the note itself still rings for tau, so short strings stay bright)
  const f0 = sr / n1, want = Math.exp(-1 / (f0 * o.tau)), cw = Math.cos(TAU / n1);
  const g1 = Math.min(o.g1, (0.9 * (1 - want)) / (2 * (1 - cw))), g0 = 1 - 2 * g1, rho = Math.min(0.99999, want / (1 - 2 * g1 * (1 - cw)));
  const y = new Float64Array(len);
  for (let n = 0; n < len; n++) {
    if (n <= n1) { y[n] = init[n % n1] - mean; continue; }
    let v = rho * (g1 * y[n - n1 + 1] + g0 * y[n - n1] + g1 * y[n - n1 - 1]);
    if (v < 1e-30 && v > -1e-30) v = 0;
    y[n] = v;
  }
  return y;
}

function pluck(root: number, sr: number, o: Pluck, dur: number): Take {
  const R = rng(root * 29 + 8);
  // (a harpsichord's two strings: the period even, so the 4' is exactly an octave up)
  const n1 = o.octave ? Math.max(4, 2 * Math.round(sr / hz(root) / 2)) : Math.max(2, Math.round(sr / hz(root)));
  const len = Math.round(dur * sr), x = string(len, n1, sr, o, R);
  if (o.octave) { const y = string(len, n1 / 2, sr, { ...o, tau: o.tau * 0.7 }, R); for (let i = 0; i < len; i++) x[i] += o.octave * y[i]; }
  if (o.pick) knock(x, sr, R, o.pick * rmsOf(x, 0, Math.round(0.03 * sr)), 0.0012, [bq('hp', 2500, 0.7, sr)]);
  for (const f of o.body) f(x);
  return finish(x, sr, sr / n1, null, 0.005, 0.15);
}

function harp(root: number, sr: number): Take {
  // gut strings plucked by a fingertip near the middle (round, hollow: few even harmonics), ringing long
  const tau = clamp(4 * Math.pow(2, -(root - 55) / 22), 0.5, 8);
  return pluck(root, sr, { beta: 0.42, width: 0.1, g1: 0.12, tau, noise: 0.02, body: [bq('hp', 50, 0.7, sr), bq('peak', 280, 1.2, sr, 3), bq('peak', 700, 1.5, sr, 1), bq('hs', 3000, 0.7, sr, -3), bq('lp', 7000, 0.7, sr)] }, Math.min(6.5, tau * 2.4 + 0.5));
}
function guitar(root: number, sr: number): Take {
  // a steel-string acoustic: picked near the bridge (bright, a pick's click), the spruce top's low body and a little sparkle
  const tau = clamp(3 * Math.pow(2, -(root - 52) / 20), 0.5, 5);
  const t = pluck(root, sr, { beta: 0.12, width: 0.015, g1: 0.07, tau, noise: 0.06, pick: 0.35, body: [bq('hp', 75, 0.7, sr), bq('peak', 100, 3, sr, 5), bq('peak', 210, 2.5, sr, 3.5), bq('peak', 420, 2, sr, 1), bq('peak', 3200, 1, sr, 2.5), bq('lp', 10000, 0.7, sr)] }, Math.min(5.5, tau * 2.6 + 0.4));
  return t;
}
function harpsi(root: number, sr: number): Take {
  const tau = clamp(3.0 * Math.pow(2, -(root - 55) / 24), 0.5, 5);
  return pluck(root, sr, { beta: 0.09, width: 0.012, g1: 0.06, tau, noise: 0.04, octave: 0.45, body: [bq('hp', 90, 0.7, sr), bq('peak', 300, 1.5, sr, 2), bq('peak', 1800, 1.2, sr, 3), bq('peak', 4500, 1.5, sr, 2), bq('lp', 10000, 0.7, sr)] }, Math.min(5.5, tau * 2.4 + 0.4));
}

// ---------- the list ----------

interface Spec { lo: number; hi: number; step: number; make: (root: number, sr: number) => Take; half?: (root: number) => boolean }
const always = () => true;
const SPECS: Record<Inst, Spec> = {
  choir: { lo: 36, hi: 96, step: 3, make: (r, sr) => choir(r, sr, 'a'), half: always },
  ooh: { lo: 36, hi: 96, step: 3, make: (r, sr) => choir(r, sr, 'u'), half: always },
  strings: { lo: 28, hi: 100, step: 4, make: strings, half: always },
  piano: { lo: 21, hi: 108, step: 4, make: piano, half: always },
  epiano: { lo: 28, hi: 100, step: 4, make: epiano, half: r => r <= 52 },
  vibes: { lo: 41, hi: 101, step: 6, make: vibes, half: r => r <= 72 },
  marimba: { lo: 33, hi: 99, step: 6, make: marimba, half: r => r <= 72 },
  musicbox: { lo: 48, hi: 108, step: 6, make: musicbox },
  kalimba: { lo: 45, hi: 99, step: 6, make: kalimba },
  steel: { lo: 45, hi: 99, step: 6, make: steel },
  harp: { lo: 24, hi: 104, step: 4, make: harp, half: always },
  guitar: { lo: 36, hi: 88, step: 4, make: guitar, half: always },
  harpsi: { lo: 29, hi: 89, step: 4, make: harpsi },
  accordion: { lo: 36, hi: 96, step: 4, make: accordion, half: always },
  panflute: { lo: 48, hi: 96, step: 4, make: panflute, half: always },
};

/** The notes each sound is recorded at. */
export function rootsOf(inst: Inst): number[] {
  const s = SPECS[inst], out: number[] = [];
  for (let r = s.lo; r <= s.hi; r += s.step) out.push(r);
  return out;
}
/** The recorded note nearest `note`. */
export function rootFor(inst: Inst, note: number): number {
  const s = SPECS[inst];
  return clamp(s.lo + Math.round((note - s.lo) / s.step) * s.step, s.lo, s.lo + Math.floor((s.hi - s.lo) / s.step) * s.step);
}
/** Record one note (at half the rate, for the sounds with nothing up top: half the memory, half the time). */
export function render(inst: Inst, root: number, sr: number): Take { return SPECS[inst].make(root, SPECS[inst].half?.(root) ? sr / 2 : sr); }

// ---------- the sampler's store ----------

export interface Zone { buf: AudioBuffer; f0: number; loop: boolean; loopStart: number; loopEnd: number }

/** The recorded notes, made as they're needed: the sound chosen is recorded in the background, in a
 * worker (the notes nearest the middle first); a note wanted before its recording is made uses the
 * nearest one made, or is made there and then. Keeps the last three sounds. */
export class Bank {
  private zones = new Map<string, Zone>();
  private recent: Inst[] = [];
  private queue: [Inst, number][] = [];
  private busy = false;
  private ctx: BaseAudioContext;
  private worker: Worker | null = null;
  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    try {
      this.worker = new Worker(new URL('./samples.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<{ inst: Inst; root: number; take: Take }>) => {
        const { inst, root, take } = e.data;
        if (this.recent.includes(inst) && !this.zones.has(`${inst}:${root}`)) this.zones.set(`${inst}:${root}`, this.wrap(take));
        this.busy = false;
        this.kick();
      };
      // (no worker after all: the recordings are made here, between frames)
      this.worker.onerror = () => { this.worker = null; this.busy = false; this.kick(); };
    } catch { this.worker = null; }
  }

  /** Get the sound ready (in the background). */
  prepare(inst: Inst): void {
    this.touch(inst);
    const todo = rootsOf(inst).filter(r => !this.zones.has(`${inst}:${r}`)).sort((a, b) => Math.abs(a - 62) - Math.abs(b - 62));
    this.queue = [...todo.map(r => [inst, r] as [Inst, number]), ...this.queue.filter(([i]) => i !== inst)];
    this.kick();
  }

  /** The recording to play `note` with. */
  zone(inst: Inst, note: number): Zone {
    const ideal = rootFor(inst, note), z = this.zones.get(`${inst}:${ideal}`);
    if (z) return z;
    let best: Zone | null = null, bd = 8;
    for (const r of rootsOf(inst)) {
      const zz = this.zones.get(`${inst}:${r}`);
      if (zz && Math.abs(r - note) < bd) { best = zz; bd = Math.abs(r - note); }
    }
    if (best) {
      this.queue = [[inst, ideal] as [Inst, number], ...this.queue.filter(([i, r]) => !(i === inst && r === ideal))];
      this.kick();
      return best;
    }
    return this.make(inst, ideal);
  }

  private make(inst: Inst, root: number): Zone {
    const key = `${inst}:${root}`, had = this.zones.get(key);
    if (had) return had;
    this.touch(inst);
    const z = this.wrap(render(inst, root, this.ctx.sampleRate));
    this.zones.set(key, z);
    return z;
  }
  private wrap(t: Take): Zone {
    const buf = this.ctx.createBuffer(1, t.data.length, t.rate);
    buf.copyToChannel(t.data as Float32Array<ArrayBuffer>, 0);
    return { buf, f0: t.f0, loop: t.loopEnd > 0, loopStart: t.loopStart / t.rate, loopEnd: t.loopEnd / t.rate };
  }

  private touch(inst: Inst): void {
    this.recent = [inst, ...this.recent.filter(i => i !== inst)];
    for (const old of this.recent.splice(3)) {
      for (const k of [...this.zones.keys()]) if (k.startsWith(`${old}:`)) this.zones.delete(k);
      this.queue = this.queue.filter(([i]) => i !== old);
    }
  }

  private kick(): void {
    if (this.busy) return;
    // (the next note still wanted, and not made yet)
    while (this.queue.length && (!this.recent.includes(this.queue[0][0]) || this.zones.has(`${this.queue[0][0]}:${this.queue[0][1]}`))) this.queue.shift();
    if (!this.queue.length) return;
    this.busy = true;
    if (this.worker) {
      const [inst, root] = this.queue.shift()!;
      this.worker.postMessage({ inst, root, sr: this.ctx.sampleRate });
      return;
    }
    setTimeout(() => {
      this.busy = false;
      const next = this.queue.shift();
      if (next && this.recent.includes(next[0])) this.make(next[0], next[1]);
      this.kick();
    }, 0);
  }
}
