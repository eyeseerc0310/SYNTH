// life.ts — UNDERGROWTH's eleven layers. Each layer is one part of the beat
// AND the life on the forest floor that belongs to it (turn up Hats: ants
// march in, one step per hat). Each layer's slider says how much of it there
// is; 0 means none at all. The master Intensity says how far into the groove
// we are, in four stages, bringing the layers in one after another:
//
//   Sprout 0–19   the forest's sounds and soft chords; moss, leaves, stones
//   Grow   20–49  kick and bass: mushrooms push up, worms in the soil
//   Bloom  50–79  hats and perc, the lead, then the snare: ants, crickets,
//                 the dragonfly, beetles
//   Swarm  80+    the arp: fireflies, pollen
//
// Rain and Snails aren't staged: they're there as soon as their slider is up.

export const LAYERS = ['kick', 'snare', 'hats', 'perc', 'bass', 'chords', 'lead', 'arp', 'texture', 'rain', 'snails'] as const;
export type Layer = (typeof LAYERS)[number];
export type Mix = Record<Layer, number>;

/** Each layer named for what you see of it (what it plays is for you to find out). */
export const LAYER_NAMES: Record<Layer, string> = {
  kick: 'Shrooms', snare: 'Beetles', hats: 'Ants', perc: 'Crickets', bass: 'Worms',
  chords: 'Flowers', lead: 'Dragonfly', arp: 'Firefly', texture: 'Breeze', rain: 'Rain', snails: 'Snails',
};

/** The sliders' order in the panel: the weather, then what grows, then the animals (on the ground, then flying). */
export const SLIDER_ORDER: readonly Layer[] = ['texture', 'rain', 'chords', 'kick', 'bass', 'snails', 'hats', 'snare', 'perc', 'arp', 'lead'];

/** 0 below a, 1 above b, smooth in between. */
export const smooth = (a: number, b: number, x: number): number => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** Where each layer comes in on the Intensity (from, fully there). */
export const COMES_IN: Record<Layer, [number, number]> = {
  texture: [0, 0.08], chords: [0.03, 0.17],
  kick: [0.19, 0.3], bass: [0.24, 0.38],
  hats: [0.48, 0.58], perc: [0.53, 0.64], snare: [0.6, 0.72],
  lead: [0.48, 0.6], arp: [0.78, 0.86],
  rain: [0, 0.02], snails: [0, 0.02],
};

/** How much of each layer is there, 0–1: its slider, brought in by Intensity. */
export function amounts(I: number, mix: Mix): Mix {
  const out = {} as Mix;
  for (const L of LAYERS) out[L] = mix[L] * smooth(COMES_IN[L][0], COMES_IN[L][1], I);
  return out;
}
export const zeroMix = (): Mix => Object.fromEntries(LAYERS.map(L => [L, 0])) as Mix;

export const STAGES = ['Sprout', 'Grow', 'Bloom', 'Swarm'] as const;
export const stageOf = (I100: number): (typeof STAGES)[number] => STAGES[I100 < 20 ? 0 : I100 < 50 ? 1 : I100 < 80 ? 2 : 3];

/** Song sections: the conductor moves between them (or a button does). */
export type Section = 'intro' | 'groove' | 'build' | 'drop' | 'breakdown';

/**
 * Things the sound did, with when (on the audio clock, as heard). The
 * picture acts each one out at its moment.
 */
export type EventType =
  | 'kick' | 'snare' | 'clap' | 'rim' | 'ghost' | 'hat' | 'ohat' | 'perc'
  | 'bass' | 'chord' | 'lead' | 'arp' | 'fx' | 'leaf' | 'gust' | 'bird' | 'cricket' | 'rain' | 'snail'
  | 'fill' | 'build' | 'drop' | 'breakdown' | 'groove' | 'bar' | 'touch' | 'poke';
export interface BeatEvent {
  t: number;
  type: EventType;
  vel: number;    // 0–1
  idx: number;    // which: a note (MIDI), a chord's place in the progression, a step, a drum
  pitch?: number; // 0–1: how high (the lead's flight)
  dur?: number;   // how long it lasts (s)
  x?: number; y?: number; // where (0–1), for a touch
}

/** What a tap found (the creature answers in its own voice: audio.poke). */
export const POKE = { beetle: 0, ants: 1, ladybug: 2, cricket: 3, mushroom: 4, other: 5 } as const;
export const POKE_LAYER: Layer[] = ['snare', 'hats', 'snare', 'perc', 'kick', 'texture'];

/** How long a raindrop is seen falling before it lands (its sound tells the picture this far ahead). */
export const RAIN_FALL = 0.2;

export const EVENT_LAYER: Partial<Record<EventType, Layer>> = {
  kick: 'kick', snare: 'snare', clap: 'snare', rim: 'snare', ghost: 'snare',
  hat: 'hats', ohat: 'hats', perc: 'perc', fill: 'perc', bass: 'bass', chord: 'chords',
  lead: 'lead', arp: 'arp', fx: 'texture', leaf: 'texture', gust: 'texture', bird: 'texture', cricket: 'texture',
  rain: 'rain', snail: 'snails',
};
