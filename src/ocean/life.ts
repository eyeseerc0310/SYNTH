// life.ts — the fourteen layers of the sea. Each layer is one sound AND the things
// you see that belong to it (turn up Fish: more fish arrive, and you hear them
// pluck little notes as the schools turn). Each layer's own slider says how
// much of it there is; 0 means none at all. The master Intensity says how far
// into the sea we are: it brings every layer in, some sooner than others.
//
//   0      just sand and rocks (and the quietest lapping water)
//   20–50  plants sprout, fish arrive, the chords come in, foam lines
//   50–80  coral (and its melody), jellyfish, shells (chimes), a whale far off
//   80–100 storm: big swells, rain and thunder
//   (and an octopus in the rocks, from the time the chords come in, and a
//   crack in the sand that streams bubbles, each popping a soft note; a
//   moray eel in a hole in a big rock, its low note breathing with the
//   music; stingrays buried in the sand, that lift off in a puff of it)

import { smooth } from './tide';

export const LAYERS = ['waves', 'music', 'chimes', 'fish', 'turtle', 'coral', 'plants', 'jelly', 'whale', 'rain', 'octopus', 'bubbles', 'eel', 'ray'] as const;
export type Layer = (typeof LAYERS)[number];
export type Mix = Record<Layer, number>;

export const LAYER_NAMES: Record<Layer, string> = {
  waves: 'Waves', music: 'Current', chimes: 'Shells', fish: 'Fish', turtle: 'Turtles',
  coral: 'Coral', plants: 'Kelp', jelly: 'Jellies', whale: 'Whales', rain: 'Rain', octopus: 'Octopus', bubbles: 'Bubbles',
  eel: 'Eel', ray: 'Stingray',
};

/** The sliders' order in the panel: the water and the weather, then what grows, then the animals (smallest first). */
export const SLIDER_ORDER: readonly Layer[] = ['waves', 'music', 'rain', 'plants', 'coral', 'bubbles', 'chimes', 'fish', 'jelly', 'turtle', 'octopus', 'eel', 'ray', 'whale'];

/** How much of each layer is present (0–1) at intensity I with the layer sliders `mix` (0–1). */
export function amounts(I: number, mix: Mix): Mix {
  return {
    waves: mix.waves * (0.18 + 0.82 * I),
    music: mix.music * smooth(0.04, 0.4, I),
    chimes: mix.chimes * smooth(0.08, 0.45, I),
    fish: mix.fish * smooth(0.02, 0.55, I),
    turtle: mix.turtle * smooth(0.05, 0.55, I),
    coral: mix.coral * smooth(0.02, 0.55, I),
    plants: mix.plants * smooth(0.01, 0.5, I),
    jelly: mix.jelly * smooth(0.2, 0.65, I),
    whale: mix.whale * smooth(0.3, 0.8, I),
    rain: mix.rain * smooth(0.45, 0.95, I),
    octopus: mix.octopus * smooth(0.04, 0.4, I),
    bubbles: mix.bubbles * smooth(0.02, 0.45, I),
    eel: mix.eel * smooth(0.04, 0.4, I),
    ray: mix.ray * smooth(0.02, 0.45, I),
  };
}

export const zeroMix = (): Mix => ({ waves: 0, music: 0, chimes: 0, fish: 0, turtle: 0, coral: 0, plants: 0, jelly: 0, whale: 0, rain: 0, octopus: 0, bubbles: 0, eel: 0, ray: 0 });

/** Things that happen, decided by the sound and shown by the picture. */
export type EventType = 'wave' | 'chord' | 'melody' | 'chime' | 'pluck' | 'gust' | 'jelly' | 'turtle' | 'whale' | 'thunder' | 'touch' | 'stir' | 'feed' | 'nibble' | 'poke' | 'arm' | 'ink' | 'vent' | 'bloop' | 'eel' | 'ray';
export interface OceanEvent {
  t: number;        // scene time
  type: EventType;
  note: number;     // MIDI note (0 if none)
  vel: number;      // 0–1
  pan: number;      // −1 left … 1 right
  idx: number;      // which school / jellyfish / coral / octopus arm (or 0)
  x?: number;       // where on the screen, 0–1 across and down (a touch)
  y?: number;
  dx?: number;      // which way (a stir): a unit vector on the screen
  dy?: number;
  who?: number;     // which creature you touched (a poke; idx says what kind); the chord (an octopus's arm)
  dur?: number;     // how long a bubble from the vent rises before it pops (its 'bloop', with the same idx)
}

/** The creatures you can touch (a poke's idx). */
export const POKE = { jelly: 0, turtle: 1, crab: 2, coral: 3, star: 4, fish: 5, giant: 6, puffer: 7, eel: 8 } as const;
/** Each one's layer (a starfish or shell is yours: no layer). */
const POKE_LAYER: (Layer | undefined)[] = ['jelly', 'turtle', 'coral', 'coral', undefined, 'fish', 'whale', 'fish', 'eel'];

/** Which layer an event belongs to (the panel's little lights), if any. */
export const layerOf = (e: OceanEvent): Layer | undefined => (e.type === 'poke' ? POKE_LAYER[e.idx] : EVENT_LAYER[e.type]);

/** Which layer each event belongs to (the panel's little lights). A touch is yours: no layer. */
export const EVENT_LAYER: Partial<Record<EventType, Layer>> = {
  wave: 'waves', chord: 'music', melody: 'coral', chime: 'chimes', pluck: 'fish',
  gust: 'plants', jelly: 'jelly', turtle: 'turtle', whale: 'whale', thunder: 'rain', nibble: 'fish',
  arm: 'octopus', ink: 'octopus', bloop: 'bubbles', // (a bubble leaving the vent is quiet: its light is its pop)
  eel: 'eel', ray: 'ray',
};
