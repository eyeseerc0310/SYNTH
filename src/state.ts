// state.ts — a tiny observable for app-wide state (what's on screen, octave…).

export type Listener<T> = (key: keyof T, value: T[keyof T]) => void;

export class Observable<T extends object> {
  private subs = new Set<Listener<T>>();
  constructor(public readonly state: T) {}

  on(fn: Listener<T>): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  set<K extends keyof T>(key: K, value: T[K]): void {
    if (this.state[key] === value) return;
    this.state[key] = value;
    for (const fn of this.subs) fn(key, value);
  }
}

export type Mode = 'keys' | 'groove';
export type Tab = 'sound' | 'scope' | 'edit' | 'mix' | 'settings';

export interface AppState {
  power: boolean;
  mode: Mode;
  tab: Tab;
  octave: number;       // keybed shift, −3…+3
  track: number;        // selected track 0–7
  playing: boolean;
  recording: boolean;
  showLetters: boolean;
}

export const app = new Observable<AppState>({
  power: false,
  mode: 'keys',
  tab: 'sound',
  octave: 0,
  track: 0,
  playing: false,
  recording: false,
  showLetters: true,
});

/** localStorage that never throws (private mode, blocked storage). */
export const local = {
  get<T>(key: string, fallback: T): T {
    try {
      const s = localStorage.getItem(key);
      return s == null ? fallback : (JSON.parse(s) as T);
    } catch { return fallback; }
  },
  set(key: string, value: unknown): void {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
  },
};
