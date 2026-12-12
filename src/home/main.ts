// main.ts (HOMEBASE) — wires the studio together: the desk's picture with a
// real control laid over every knob, pad, key and jack (so the mouse, a
// finger, the keyboard and a screen reader all reach the same things), the
// camera that zooms to a device, the patch cables, the panel, saving,
// sharing, undo, and the frame loop that shows each sound as it's heard.
// mountHome puts it in place, as its own page (page.ts) or inside the front
// page, which comes down through the roof to it (enter / leave).

import '../shared/pixel.css';
import '../shared/place.css';
import './home.css';
import { Studio, isIn, isOut, isSeq, seqOn, wouldLoop, type HomeEvent } from './engine';
import { Desk, TRACK_COL, type View } from './desk';
import { Rope } from './cables';
import {
  DRUMS, GEN_STYLES, KITS, NOTE_NAMES, PAT_NAME, PEDALS, PEDAL_KINDS, PRESET_ORDER, SAMPLED_ORDER, STEPS, SYNTH_PRESETS, TRACKS, TRACK_NAME, TRACK_SHORT,
  WAVES, ENGINES, SRCS, FTYPES, LFO_TARGETS, ARP_MODES, blankProject, checkProject, checkSynth, clonePattern, emptyPattern, generate, generateLine, newProject, pagesUsed, snap,
  type Cable, type GenStyle, type Pattern, type PedalKind, type Project, type ScaleId, type SynthSet,
} from './model';
import { VIEWS, WW, WH, ZOOMS, SYNL, isBlack, pedalBox, trayPedal, type Ctl } from './layout';
import { INSTS, INST_NAME } from './samples';
import { LIGHTS, LIVE, LIVE_KEYS, glide, type Light } from './palettes';
import { HOME_KEY, PROJECTS_KEY, SYNTHS_KEY } from './last';
import { choice, sections, slider } from '../shared/ui';
import { ICON, makeMini, rule, tile } from '../shared/panel';
import { makeShell } from '../shared/shell';
import { blendAt, hourNow } from '../shared/clock';
import { placeHTML } from '../shared/markup';
import { pix } from '../shared/pix';
import { load, type Settings } from './settings';

export interface MountOptions { embedded?: boolean; onBack?: () => void }
export interface HomeHandle { begin(ctx: AudioContext): void; enter(): void; leave(): Promise<void> }

const HOME_HTML = placeHTML({
  canvasLabel: 'A pixel-art desk seen from above: a groovebox, a synth, effect pedals, a mixer and speakers, patch cables between them, a mug, a plant and a glowing lava lamp, lit by a light bar on the wall',
  title: 'HOMEBASE',
  tagline: 'A little studio on a cluttered desk. Program beats, play the synth, patch it all through pedals.',
  keys: 'ASDF… / 1234… synth (zoomed in) &nbsp;·&nbsp; 1–4 patterns &nbsp;·&nbsp; hold or tap \\ looper &nbsp;·&nbsp; Ctrl+Z undo',
});

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const TIPS: string[][] = [
  ['PRESS', 'PLAY'], ['DRAG A', 'CABLE'], ['ESC =', 'ZOOM', 'OUT'], ['GEN =', 'A NEW', 'BEAT'], ['REC +', 'PADS'],
  ['+ ZOOMS', 'IN'], ['DBL-CLK', 'RESETS', 'A KNOB'], ['TAPE =', '4', 'TRACKS'], ['SHIFT', 'FINE', 'TUNE'], ['LIGHT', 'ON/OFF'],
  ['< > =', 'DRUM', 'KITS'], ['SYNTH =', 'NOTE', 'PAGES'], ['PEDALS', 'DRAWER', 'TOP LEFT'],
];
const TIP_SAYS = [
  'Press Play (or Space) to hear the beat.', 'Drag from one jack to another to patch a cable. Click a cable to pull it out.',
  'Escape (or a double-click on the desk) zooms back out.', 'GEN writes a new beat in the style chosen in the panel.',
  'Press REC, then play the pads: what you play is written into the pattern.', 'The little magnifier on each device zooms in on it; press it again to zoom out.',
  'Double-click a knob to set it back.', 'The cassette is a 4-track: START records the speakers onto an empty track (or plays them all), the arrows choose the track, hold STOP to erase it.',
  'Hold Shift while turning a knob for fine steps.', 'Click the light bar at the top to turn it off or on.',
  'The arrows by KIT on the groovebox change the drum kit.', 'Press SYNTH on the groovebox: the pads become 16 pages of synth notes. Play a key to choose the note, then press the steps. The amber SEQ cable must be patched.',
  'The PEDALS drawer on the wall, top left, holds the spare pedals: open it and drag one onto a pedal on the board to swap them.',
];

export function mountHome(host: HTMLElement, opts: MountOptions = {}): HomeHandle {
  host.insertAdjacentHTML('afterbegin', HOME_HTML);
  let sharedCtx: AudioContext | undefined;

  // ---------- settings and the project ----------
  const loaded = load();
  const s: Settings = loaded.s;
  let p: Project = loaded.p;
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = window.setTimeout(() => { try { localStorage.setItem(HOME_KEY, JSON.stringify({ ...s, project: p })); } catch { /* private mode */ } }, 300); };

  // ---------- the pieces ----------
  const studio = new Studio(p);
  const desk = new Desk();
  const body = document.body;
  const shell = makeShell({ root: host, embedded: !!opts.embedded, bodyClass: 'home', state: s, save, togglePause, keys: onKey });
  const { $, on, canvas, announce } = shell;
  canvas.width = WW; canvas.height = WH;
  const g = canvas.getContext('2d', { alpha: false })!;
  // the stage: the desk's picture and the controls over it, zoomed and moved together
  const stage = document.createElement('div');
  stage.className = 'hb-stage';
  canvas.replaceWith(stage);
  stage.appendChild(canvas);
  const layer = document.createElement('div');
  layer.className = 'hb-ctls';
  stage.appendChild(layer);
  const tipEl = document.createElement('div');
  tipEl.className = 'hb-tip';
  tipEl.setAttribute('aria-hidden', 'true');
  host.appendChild(tipEl);

  // ---------- undo ----------
  let undo: string[] = [JSON.stringify(p)], redo: string[] = [];
  let undoT = 0, undoPending = false;
  /** Something changed: the sound follows, it's saved, and (a moment later) it's one step to undo. */
  function commit(rebake = false): void {
    studio.sync();
    save();
    if (rebake) bake();
    clearTimeout(undoT);
    undoPending = true;
    undoT = window.setTimeout(() => {
      undoPending = false;
      const now = JSON.stringify(p);
      if (now === undo[undo.length - 1]) return;
      undo.push(now);
      if (undo.length > 80) undo.shift();
      redo = [];
    }, 350);
  }
  function restore(json: string): void {
    const cur = p.cur;
    p = checkProject(JSON.parse(json));
    p.cur = cur;
    studio.setProject(p);
    bake();
    buildControls();
    refreshAll();
    save();
  }
  function doUndo(): void {
    clearTimeout(undoT);
    undoPending = false;
    const now = JSON.stringify(p);
    if (now !== undo[undo.length - 1]) undo.push(now);
    if (undo.length < 2) { announce('Nothing to undo'); return; }
    redo.push(undo.pop()!);
    restore(undo[undo.length - 1]);
    announce('Undone');
  }
  /** RESET: a fresh project (the one before stays a step back in Undo). */
  function resetProject(): void {
    clearTimeout(undoT);
    undoPending = false;
    const was = JSON.stringify(p);
    stopPlay();
    studio.allOff(); keysDown.clear();
    studio.setHold(false); latchKeys.clear();
    p = blankProject();
    studio.setProject(p);
    // (the tape and the looper are wiped too)
    studio.tape.takes = [null, null, null, null]; studio.tape.track = 0;
    studio.pedals.get('loop')?.clear?.();
    presetName = 'Keys'; lastArp = 'up'; fill = false; mode = 0; clip = null;
    if (undo[undo.length - 1] !== was) undo.push(was);
    undo.push(JSON.stringify(p));
    redo = [];
    synMode = false; track = 0; drumSel = 0; synPage = 0; studio.page = 0;
    bake(); buildControls(); refreshAll(); save();
    notify(['FRESH', 'START']);
    announce('A blank slate: no beats, no cables, the tape wiped. Patch the cables to hear it. Undo brings the last project back.');
  }
  let resetArmed = 0;
  let lastArp: Exclude<SynthSet['arp'], 'off'> = 'up';
  function doRedo(): void {
    const next = redo.pop();
    if (!next) { announce('Nothing to redo'); return; }
    undo.push(next);
    restore(next);
    announce('Redone');
  }

  // ---------- the light ----------
  let liveT = -1e9, livePal = LIGHTS[1];
  const lightNow = (): Light => {
    if (s.light !== LIVE) return LIGHTS[s.light];
    const now = performance.now();
    if (now - liveT > 5000) {
      liveT = now;
      const { a, b, k } = blendAt(LIVE_KEYS, hourNow());
      livePal = glide(LIGHTS[a], LIGHTS[b], k);
    }
    return livePal;
  };
  let light = lightNow();
  let bakedSig = '';
  function bake(): void {
    const li = lightNow();
    light = li;
    bakedSig = sigOf(li);
    desk.bake(p, li, s.lampOn);
    shell.colours(li);
  }
  const sigOf = (li: Light) => `${p.board.join()}|${s.lampOn}|${li.amb.map(v => v.toFixed(2)).join()}|${li.sun.map(v => v.toFixed(2)).join()}`;

  // ---------- state of the groovebox ----------
  let track = 0;           // the track the steps edit: a drum, or (in SYNTH) the page chosen
  let synMode = false;     // SYNTH: the pads are the synth's 16 pages (the drums play on)
  let drumSel = 0;         // the drum chosen
  let synPage = 0;            // the synth page chosen
  /** Into DRUMS or SYNTH. */
  function setMode(syn: boolean): void {
    synMode = syn;
    padFlash.fill(0);
    track = syn ? DRUMS + synPage : drumSel;
    refreshAria();
  }
  let mode = 0;            // step, velocity, chance, ratchet
  let fill = false;
  let clip: Pattern | null = null;
  /** Each pad's flash as its drum (or, in SYNTH, its page) plays: 1 the moment it sounds, fading back. */
  const padFlash = new Array<number>(16).fill(0);
  const pageFlash = new Array<number>(16).fill(0);
  const lit: Record<string, number> = {};
  const flash = (id: string, k = 1) => { lit[id] = Math.max(lit[id] ?? 0, k); };
  let lastNote = 57;
  let tipI = s.seen ? 1 : 0;
  let phoneNote: { text: string[]; until: number } | null = null;
  const notify = (text: string[]) => { phoneNote = { text, until: performance.now() + 2200 }; };

  // ---------- the camera ----------
  type ViewId = keyof typeof VIEWS;
  let view: ViewId = 'desk';
  const cam = { s: 1, tx: 0, ty: 0 };
  /** The part of the window the desk can use (not under the panel). */
  function visible(): { x: number; y: number; w: number; h: number } {
    const W = innerWidth, H = innerHeight;
    // (below the top bar)
    const top = Math.round($('back').getBoundingClientRect().bottom + 6);
    if (shell.mode === 'sheet') {
      const ph = $('panel').getBoundingClientRect().height;
      return { x: 0, y: top, w: W, h: Math.max(120, H - top - Math.min(ph, H * 0.5)) };
    }
    const side = body.classList.contains('side-open') ? 424 : 0;
    return { x: 0, y: view === 'desk' ? 0 : top, w: W - side, h: view === 'desk' ? H : H - top };
  }
  function place(animate = true): void {
    const box = VIEWS[view], vis = visible();
    const pad = view === 'desk' ? 0 : 12;
    let sc = Math.min((vis.w - pad * 2) / box.w, (vis.h - pad * 2) / box.h);
    // whole device pixels per art pixel where that's close enough (crisp), else as it comes
    const dpr = devicePixelRatio || 1, sd = sc * dpr;
    if (sd >= 1 && Math.floor(sd) / sd > 0.92) sc = Math.floor(sd) / dpr;
    let tx = vis.x + vis.w / 2 - (box.x + box.w / 2) * sc, ty = vis.y + vis.h / 2 - (box.y + box.h / 2) * sc;
    // don't show past the desk's edges where the desk is big enough to fill the view
    const dw = WW * sc, dh = WH * sc;
    tx = dw > vis.w ? clamp(tx, vis.x + vis.w - dw, vis.x) : vis.x + (vis.w - dw) / 2;
    ty = dh > vis.h ? clamp(ty, vis.y + vis.h - dh, vis.y) : vis.y + (vis.h - dh) / 2;
    Object.assign(cam, { s: sc, tx, ty });
    stage.classList.toggle('still', !animate);
    stage.style.transform = `translate(${Math.round(tx * dpr) / dpr}px, ${Math.round(ty * dpr) / dpr}px) scale(${sc})`;
    refreshZooms();
  }
  function zoom(to: ViewId): void {
    if (to === view) return;
    view = to;
    place(true);
    hideTip();
    const names: Record<string, string> = { desk: 'The whole desk', gb: 'The groovebox', syn: 'The synth: keys A to K play it', board: 'The pedals', mx: 'The mixer', spk: 'The speakers', drawer: 'The pedal drawer and the pedalboard' };
    announce(names[to] ?? to);
  }
  // world position of a pointer
  const toWorld = (e: { clientX: number; clientY: number }) => ({ x: (e.clientX - cam.tx) / cam.s, y: (e.clientY - cam.ty) / cam.s });

  // each device's zoom button: in to it, or (on the one zoomed to) back out
  function refreshZooms(): void {
    for (const z of ZOOMS) {
      const el = elOf.get(`zm.${z.view}`);
      if (!el) continue;
      const on = view === z.view;
      el.setAttribute('aria-label', on ? 'Zoom back out to the whole desk' : `Zoom in on the ${z.name}`);
      el.setAttribute('aria-pressed', String(on));
    }
  }

  // ---------- the controls over the picture ----------
  interface KnobDef { get(): number; set(v: number): void; text(v: number): string; def: number; steps?: number }
  const trk = () => p.tracks[track];
  function knobDef(id: string): KnobDef | null {
    const [dev, k] = id.split('.');
    if (dev === 'gb') {
      if (k === 'tempo') return { get: () => (p.bpm - 60) / 120, set: v => { p.bpm = Math.round(60 + v * 120); }, text: () => `${p.bpm} BPM`, def: 0.3 };
      if (k === 'swing') return { get: () => p.swing, set: v => { p.swing = v; }, text: v => pct(v), def: 0 };
      if (k === 'vol') return { get: () => trk().vol, set: v => { trk().vol = v; }, text: v => `${TRACK_NAME[TRACKS[track]]} ${pct(v)}`, def: 0.75 };
      if (k === 'pitch') return { get: () => trk().pitch, set: v => { trk().pitch = v; }, text: v => { const st = Math.round((v - 0.5) * (track === DRUMS ? 24 : 24)); return `${st > 0 ? '+' : ''}${st} st`; }, def: 0.5 };
      if (k === 'decay') return { get: () => trk().decay, set: v => { trk().decay = v; }, text: v => pct(v), def: 0.5 };
      if (k === 'tone') return { get: () => trk().tone, set: v => { trk().tone = v; }, text: v => pct(v), def: 0.5 };
    }
    if (dev === 'syn') {
      const S = p.synth as unknown as Record<string, unknown>;
      const listed = (list: readonly string[], names?: string[]): KnobDef => ({
        get: () => list.indexOf(S[k] as string) / (list.length - 1), set: v => { S[k] = list[Math.round(v * (list.length - 1))]; },
        text: v => (names ?? list.map(x => x.toUpperCase()))[Math.round(v * (list.length - 1))], def: 0, steps: list.length,
      });
      if (k === 'key') return { get: () => p.root / 11, set: v => { p.root = Math.round(v * 11); }, text: v => `KEY ${NOTE_NAMES[Math.round(v * 11)]}`, def: 9 / 11, steps: 12 };
      if (k === 'scale') {
        const list: ScaleId[] = ['minor', 'major', 'dorian', 'penta'];
        return { get: () => list.indexOf(p.scale) / 3, set: v => { p.scale = list[Math.round(v * 3)]; }, text: v => list[Math.round(v * 3)].toUpperCase(), def: 0, steps: 4 };
      }
      if (k === 'w1') return listed(SRCS, [...WAVES.map(w => w.toUpperCase()), ...ENGINES.map(w => w.toUpperCase()), ...INSTS.map(i => INST_NAME[i])]);
      if (k === 'w2') return listed(WAVES);
      if (k === 'ftype') return listed(FTYPES, ['LOW PASS', 'HIGH PASS', 'BAND PASS', 'VOWEL']);
      if (k === 'lfoTarget') return listed(LFO_TARGETS);
      if (k === 'arp') return listed(ARP_MODES);
      if (k === 'arpRate') return { get: () => p.synth.arpRate / 3, set: v => { p.synth.arpRate = Math.round(v * 3); }, text: v => ['1/8', '1/16', '1/16T', '1/32'][Math.round(v * 3)], def: 1 / 3, steps: 4 };
      if (k === 'arpOct') return { get: () => (p.synth.arpOct - 1) / 2, set: v => { p.synth.arpOct = 1 + Math.round(v * 2); }, text: v => `${1 + Math.round(v * 2)} OCT`, def: 0, steps: 3 };
      const d = SYNTH_PRESETS.Keys as unknown as Record<string, number>;
      return { get: () => S[k] as number, set: v => { S[k] = v; }, text: v => (k === 'env' ? `${Math.round((v - 0.5) * 200)}%` : pct(v)), def: d[k] ?? 0.5 };
    }
    if (dev === 'pd') {
      const kind = k as PedalKind, i = Number(id.split('.')[2].slice(1));
      const pd = p.pedals.find(x => x.kind === kind)!;
      const name = PEDALS[kind].knobs[i];
      const text = (v: number) => {
        if (kind === 'delay' && i === 0) return ['1/16', '1/8', '3/16', '1/4', '3/8', '1/2'][Math.min(5, Math.floor(v * 6))];
        if (kind === 'trem' && i === 1) return ['1/2', '1/4', '1/8', '1/8T', '1/16'][Math.min(4, Math.floor(v * 5))];
        if (kind === 'loop' && i === 1) return v < 0.25 ? 'SNAP OFF' : 'SNAP TO BARS';
        if (kind === 'verb' && i === 1) return ['SPRING', 'ROOM', 'HALL'][Math.round(v * 2)];
        return `${name} ${pct(v)}`;
      };
      return { get: () => pd.k[i], set: v => { pd.k[i] = v; }, text, def: PEDALS[kind].defaults[i] };
    }
    if (dev === 'mx') {
      const i = Number(k.slice(1));
      const key = (['groove', 'synth', 'aux', 'master'] as const)[i];
      return { get: () => p.mixer[key], set: v => { p.mixer[key] = v; }, text: v => pct(v), def: i === 3 ? 0.8 : 0.75 };
    }
    return null;
  }

  // the tooltip: a knob's name and value, by the knob
  let tipFor: HTMLElement | null = null;
  function showTip(el: HTMLElement, textStr: string, wide = false): void {
    tipFor = el;
    tipEl.textContent = textStr;
    tipEl.classList.toggle('wide', wide);   // (a few lines)
    const r = el.getBoundingClientRect();
    tipEl.style.left = `${Math.round(r.left + r.width / 2)}px`;
    tipEl.style.top = `${Math.round(r.top - 6)}px`;
    tipEl.classList.add('on');
  }
  function hideTip(el?: HTMLElement): void { if (!el || el === tipFor) { tipEl.classList.remove('on'); tipFor = null; } }

  const elOf = new Map<string, HTMLElement>();
  let ctls: Ctl[] = [];
  function buildControls(): void {
    layer.textContent = '';
    elOf.clear();
    ctls = desk.layout;
    for (const c of ctls) {
      const el = document.createElement(c.kind === 'knob' || c.kind === 'fader' ? 'div' : 'button');
      el.className = `hb-c ${c.kind}`;
      el.style.left = `${c.x}px`; el.style.top = `${c.y}px`; el.style.width = `${c.w}px`; el.style.height = `${c.h}px`;
      el.dataset.id = c.id;
      if (el instanceof HTMLButtonElement) el.type = 'button';
      if (c.kind === 'knob' || c.kind === 'fader') wireKnob(el, c);
      else if (c.kind === 'jack') wireJack(el, c);
      else wireButton(el, c);
      layer.appendChild(el);
      elOf.set(c.id, el);
    }
    // the pedals' handles: drag one along the board to move it
    p.board.forEach((kind, slot) => {
      const b = pedalBox(slot);
      const h = document.createElement('button');
      h.type = 'button';
      h.className = 'hb-c handle';
      Object.assign(h.style, { left: `${b.x + 9}px`, top: `${b.y + 1}px`, width: `${b.w - 18}px`, height: '15px' });
      h.setAttribute('aria-label', `${PEDALS[kind].name} pedal, slot ${slot + 1}: arrow keys move it along the board`);
      wireHandle(h, kind, slot);
      layer.appendChild(h);
    });
    if (drawerOpen) buildDrawer();
    refreshAria();
  }

  function refreshAria(): void {
    refreshZooms();
    for (const c of ctls) {
      const el = elOf.get(c.id);
      if (!el) continue;
      if (c.kind === 'knob' || c.kind === 'fader') {
        const d = knobDef(c.id);
        if (!d) continue;
        const v = d.get();
        el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
        el.setAttribute('aria-valuetext', d.text(v));
      } else if (c.kind === 'step') {
        const pat = p.pats[p.cur], v = pat.vel[track][Number(c.id.slice(7))];
        el.setAttribute('aria-pressed', String(v > 0));
        el.setAttribute('aria-label', `Step ${Number(c.id.slice(7)) + 1}, ${TRACK_NAME[TRACKS[track]]}${v ? `: on, ${['', 'soft', 'medium', 'hard'][v]}` : ': off'}`);
      } else if (c.kind === 'jack') {
        const n = p.cables.filter(x => x.from === c.id || x.to === c.id).length;
        el.setAttribute('aria-label', `${c.label} jack${n ? `, ${n} cable${n > 1 ? 's' : ''}` : ', empty'}`);
      }
    }
  }

  function setKnob(el: HTMLElement, c: Ctl, d: KnobDef, v: number): void {
    v = clamp(v);
    if (d.steps) v = Math.round(v * (d.steps - 1)) / (d.steps - 1);
    if (v === d.get()) return;
    d.set(v);
    if (c.id === 'gb.tempo') notify([String(p.bpm), 'BPM']);
    el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
    el.setAttribute('aria-valuetext', d.text(v));
    showTip(el, `${c.label} ${d.text(v)}`.replace(/^(\S+) \1 /, '$1 '));
    commit();
    mini.refresh();
    refreshPanel();
  }
  function wireKnob(el: HTMLElement, c: Ctl): void {
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', c.kind === 'fader' ? c.label : `${c.dev === 'gb' ? 'Groovebox' : c.dev === 'syn' ? 'Synth' : c.dev.startsWith('pd.') ? PEDALS[c.dev.slice(3) as PedalKind].name : ''} ${c.label.toLowerCase()}`);
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    if (c.kind === 'fader') el.setAttribute('aria-orientation', 'vertical');
    const d = () => knobDef(c.id)!;
    let drag: { id: number; y: number; x: number; v: number } | null = null;
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      el.focus({ preventScroll: true });
      if (c.kind === 'fader') {
        // a fader: the cap goes to where you press, then follows
        const r = el.getBoundingClientRect();
        setKnob(el, c, d(), 1 - (e.clientY - r.top - 4) / (r.height - 8));
      }
      drag = { id: e.pointerId, y: e.clientY, x: e.clientX, v: d().get() };
      try { el.setPointerCapture(e.pointerId); } catch { /* gone */ }
      showTip(el, `${c.label} ${d().text(d().get())}`);
    });
    el.addEventListener('pointermove', e => {
      if (!drag || drag.id !== e.pointerId) return;
      if (c.kind === 'fader') {
        const r = el.getBoundingClientRect();
        setKnob(el, c, d(), 1 - (e.clientY - r.top - 4) / (r.height - 8));
        return;
      }
      // up (or right) turns it up; 160 px for the whole way round, Shift for fine
      const fine = e.shiftKey ? 0.2 : 1;
      const dv = ((drag.y - e.clientY) + (e.clientX - drag.x) * 0.5) / 160 * fine;
      drag.y = e.clientY; drag.x = e.clientX;
      drag.v = clamp(drag.v + dv);
      setKnob(el, c, d(), drag.v);
    });
    const end = (e: PointerEvent) => { if (drag?.id === e.pointerId) { drag = null; setTimeout(() => { if (document.activeElement !== el || !el.matches(':focus-visible')) hideTip(el); }, 700); } };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', e => {
      e.preventDefault();
      const k = d();
      const step = k.steps ? 1 / (k.steps - 1) : e.shiftKey ? 0.005 : 0.025;
      setKnob(el, c, k, k.get() + (e.deltaY < 0 ? step : -step));
    }, { passive: false });
    el.addEventListener('dblclick', () => { const k = d(); setKnob(el, c, k, k.def); announce(`${c.label} reset`); });
    el.addEventListener('keydown', e => {
      const k = d();
      const step = k.steps ? 1 / (k.steps - 1) : e.shiftKey ? 0.005 : 0.025;
      const big = k.steps ? step : 0.1;
      const m: Record<string, number> = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: big, PageDown: -big };
      if (e.key in m) { e.preventDefault(); setKnob(el, c, k, k.get() + m[e.key]); }
      else if (e.key === 'Home') { e.preventDefault(); setKnob(el, c, k, 0); }
      else if (e.key === 'End') { e.preventDefault(); setKnob(el, c, k, 1); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setKnob(el, c, k, k.def); }
    });
    el.addEventListener('focus', () => { if (el.matches(':focus-visible')) showTip(el, `${c.label} ${d().text(d().get())}`); });
    el.addEventListener('blur', () => hideTip(el));
    el.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') showTip(el, `${c.label} ${d().text(d().get())}`); });
    el.addEventListener('pointerleave', () => { if (!drag) hideTip(el); });
  }

  // ---------- buttons, pads, keys, the clutter ----------
  const heldKeys = new Map<number, number>();   // pointer → the note it's holding (keys, synth pads)
  const keysDown = new Set<number>();
  function wireButton(el: HTMLElement, c: Ctl): void {
    el.setAttribute('aria-label', c.label);
    if (c.kind === 'key') { wireKey(el, c); return; }
    if (c.kind === 'pad') {
      // pads and keys sound the moment they're pressed (not on release)
      el.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        e.preventDefault();
        try { el.releasePointerCapture(e.pointerId); } catch { /* fine */ }
        const r = el.getBoundingClientRect();
        // harder towards the top of a pad
        const vel = c.kind === 'pad' ? 0.55 + 0.45 * clamp(1 - (e.clientY - r.top) / r.height) : 0.85;
        press(c, vel, e.pointerId);
      });
      const up = (e: PointerEvent) => release(e.pointerId);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('keydown', e => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); press(c, 0.85, -1); }
      });
      el.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); release(-1); } });
      return;
    }
    if (c.id === 'tp.stop') {
      // the tape's STOP: a press stops it; holding it (stopped) erases the track
      let holdT = 0, held = false;
      el.addEventListener('pointerdown', () => {
        held = false;
        holdT = window.setTimeout(() => {
          const tp = studio.tape;
          held = true;
          if (tp.state !== 'stopped') tapeHalt();
          studio.tapeErase(tp.track);
          flash('tp.stop');
          announce(`Tape track ${tp.track + 1} erased`);
        }, 700);
      });
      el.addEventListener('pointerup', () => clearTimeout(holdT));
      el.addEventListener('pointercancel', () => clearTimeout(holdT));
      el.addEventListener('click', () => { if (held) { held = false; return; } tapeHalt(); });
      return;
    }
    if (c.kind === 'foot' && c.id === 'pd.loop.sw') {
      // the looper (see loopDown): stepped on, held, let go; the same as \ from anywhere
      el.setAttribute('aria-label', 'Looper footswitch: press or hold it (or the backslash key) to record what is plugged into it, from when you start playing');
      el.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        e.preventDefault();
        hideTip(el);
        try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
        loopDown();
      });
      el.addEventListener('pointerup', () => loopUp());
      el.addEventListener('pointercancel', () => loopUp());
      el.addEventListener('lostpointercapture', () => loopUp());
      el.addEventListener('click', e => { if (e.detail === 0) { loopDown(); loopUp(); } });   // (Enter or Space on it: a tap)
      el.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && !e.buttons) showTip(el, loopTip(), true); });
      el.addEventListener('pointerleave', () => hideTip(el));
      return;
    }
    el.addEventListener('click', () => press(c, 1, -1));
  }

  // ---------- the synth's keys ----------
  // A press takes the pointer (pointer capture): from then on it's where the pointer is that decides the key,
  // so sliding along the keys plays each one as you reach it (the one before let go, unless HOLD keeps it), and
  // letting go anywhere (off the keys, out of the window) lets go of the note. In the top part of the keys a
  // black key wins over the white key under it; lower down there are only white keys.
  const slides = new Map<number, { k: number; x: number; y: number }>();   // pointer → the key it's on (−1 off the keys), where it was
  /** The key at a point (art px), or −1. */
  function keyAt(x: number, y: number): number {
    const kb = SYNL.keys;
    if (y < kb.y || y >= kb.y + kb.h) return -1;
    let white = -1;
    for (const c of ctls) {
      if (c.kind !== 'key' || x < c.x || x >= c.x + c.w || y < c.y || y >= c.y + c.h) continue;
      if (c.w < kb.white) return Number(c.id.slice(7));
      white = Number(c.id.slice(7));
    }
    return white;
  }
  function keyDown(k: number, pointer: number, slide: boolean): void {
    ensureStarted();
    let n = p.octave + k;
    if (p.lock) n = snap(n, p.root, p.scale);
    playNote(n, slide ? 0.8 : 0.85, pointer, k, slide);
  }
  function endSlide(pointer: number): void {
    if (!slides.has(pointer)) return;
    slides.delete(pointer);
    release(pointer);
  }
  function wireKey(el: HTMLElement, c: Ctl): void {
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
      const w = toWorld(e);
      let k = keyAt(w.x, w.y);
      if (k < 0) k = Number(c.id.slice(7));
      endSlide(e.pointerId);
      slides.set(e.pointerId, { k, x: w.x, y: w.y });
      keyDown(k, e.pointerId, false);
    });
    el.addEventListener('pointermove', e => {
      const sl = slides.get(e.pointerId);
      if (!sl) return;
      // (every point it passed through, so a fast slide doesn't skip keys)
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const ev of evs.length ? evs : [e]) {
        const w = toWorld(ev);
        const steps = Math.min(60, Math.ceil(Math.hypot(w.x - sl.x, w.y - sl.y) / 2));
        for (let i = 1; i <= steps; i++) {
          const k = keyAt(sl.x + ((w.x - sl.x) * i) / steps, sl.y + ((w.y - sl.y) * i) / steps);
          if (k === sl.k) continue;
          release(e.pointerId);
          sl.k = k;
          if (k >= 0) keyDown(k, e.pointerId, true);
        }
        sl.x = w.x; sl.y = w.y;
      }
    });
    const end = (e: PointerEvent) => endSlide(e.pointerId);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); press(c, 0.85, -1); }
    });
    el.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); release(-1); } });
  }
  window.addEventListener('blur', () => { for (const id of [...slides.keys()]) endSlide(id); });

  /** A pad, key or button pressed. */
  function press(c: Ctl, vel: number, pointer: number): void {
    const id = c.id;
    if (c.kind === 'pad') {
      const i = Number(id.slice(6));
      ensureStarted();
      if (synMode) {
        // in SYNTH a pad is a page: choosing it (no sound) is all it does
        synPage = i; studio.page = i; track = DRUMS + i;
        refreshAria();
        notify(['PAGE', String(i + 1)]);
        const used = p.pats[p.cur].vel[track].filter(Boolean).length;
        announce(`Synth page ${i + 1}${used ? `, ${used} note${used > 1 ? 's' : ''}` : ', empty'}`);
        return;
      }
      // every pad is a drum: it plays, and its track is the one the steps edit
      track = i; drumSel = i;
      const at = studio.pad(i, vel);
      if (fill) studio.fills.set(i, vel);
      heldKeys.set(pointer, -1 - i);
      if (at !== null) commit();
      refreshAria();
      return;
    }
    if (c.kind === 'key') {
      ensureStarted();
      const k = Number(id.slice(7));
      let n = p.octave + k;
      if (p.lock) n = snap(n, p.root, p.scale);
      playNote(n, vel, pointer, k);
      return;
    }
    if (c.kind === 'step') { stepPress(Number(id.slice(7))); return; }
    if (c.kind === 'foot') { stomp(id.split('.')[1] as PedalKind); return; }
    switch (id) {
      case 'gb.play': ensureStarted(); if (studio.playing) stopPlay(); else startPlay(); return;
      case 'gb.stop': stopPlay(); return;
      case 'gb.rec':
        ensureStarted();
        studio.recording = !studio.recording;
        if (studio.recording && !studio.playing) startPlay();
        announce(studio.recording ? 'Recording: play the pads or the keys' : 'Recording off');
        return;
      case 'gb.drums':
        setMode(false);
        notify(['DRUMS']);
        announce('Drums: the pads are the drums');
        return;
      case 'gb.synth':
        setMode(true);
        notify(seqOn(p) ? ['SYNTH', `PAGE ${synPage + 1}`] : ['PATCH', 'SEQ']);
        announce(seqOn(p) ? `Synth, page ${synPage + 1}: the pads choose the page, a key on the synth chooses the note, and the steps place it. The drums play on.`
          : 'Synth: the pads are its pages. Patch the SEQ cable from the groovebox to the synth to hear them.');
        return;
      case 'gb.kitprev': case 'gb.kitnext': {
        p.kit = (p.kit + (id === 'gb.kitnext' ? 1 : KITS.length - 1)) % KITS.length;
        commit(); refreshPanel(); flash(id);
        notify(['KIT', KITS[p.kit]]);
        announce(`Drum kit: ${KITS[p.kit]}`);
        // (a taste of it: the chosen drum, when nothing's playing)
        if (studio.running && !studio.playing) studio.preview(track < DRUMS ? track : 0);
        return;
      }
      case 'gb.fill': fill = !fill; if (!fill) studio.fills.clear(); announce(fill ? 'Fill on: hold a pad to repeat it' : 'Fill off'); return;
      case 'gb.mute': trk().mute = !trk().mute; commit(); announce(`${TRACK_NAME[TRACKS[track]]} ${trk().mute ? 'muted' : 'on'}`); return;
      case 'gb.solo': { const was = trk().solo; for (const t of p.tracks) t.solo = false; trk().solo = !was; commit(); announce(was ? 'Solo off' : `${TRACK_NAME[TRACKS[track]]} solo`); return; }
      case 'gb.copy': clip = clonePattern(p.pats[p.cur]); flash('gb.copy'); announce(`Pattern ${PAT_NAME[p.cur]} copied`); return;
      case 'gb.paste': if (!clip) { announce('Copy a pattern first'); return; } p.pats[p.cur] = clonePattern(clip); commit(); refreshAria(); flash('gb.paste'); announce(`Pasted into ${PAT_NAME[p.cur]}`); return;
      case 'gb.clear': {
        const pat = p.pats[p.cur];
        pat.vel[track].fill(0); pat.prob[track].fill(0); pat.rat[track].fill(1);
        if (track >= DRUMS) pat.note[track - DRUMS].fill(0);
        commit(); refreshAria(); flash('gb.clear');
        announce(`${TRACK_NAME[TRACKS[track]]} cleared in ${PAT_NAME[p.cur]}`);
        return;
      }
      case 'gb.gen': genNow(); return;
      case 'gb.chain': p.chainOn = !p.chainOn; commit(); refreshPanel(); announce(p.chainOn ? `Song on: ${p.chain.map(i => PAT_NAME[i]).join(' ')}` : 'Song off: the pattern loops'); return;
      case 'syn.prev': case 'syn.next': cyclePreset(id === 'syn.next' ? 1 : -1); return;
      case 'syn.mono': p.synth.mono = !p.synth.mono; commit(); announce(p.synth.mono ? 'Mono' : 'Poly'); return;
      case 'syn.hold':
        studio.setHold(!studio.hold);
        if (!studio.hold) latchKeys.clear();
        announce(studio.hold ? 'Hold on: a key you press stays down; press it again to let go' : 'Hold off: every held note let go');
        return;
      case 'syn.arpbtn':
        if (p.synth.arp === 'off') p.synth.arp = lastArp;
        else { lastArp = p.synth.arp; p.synth.arp = 'off'; }
        commit(); refreshAria();
        announce(p.synth.arp === 'off' ? 'Arpeggiator off' : `Arpeggiator on: ${p.synth.arp} (the ARP knob chooses up, down or random)`);
        return;
      case 'syn.lock': p.lock = !p.lock; commit(); announce(p.lock ? `Scale lock: ${NOTE_NAMES[p.root]} ${p.scale}` : 'Scale lock off'); return;
      case 'syn.octdn': case 'syn.octup': p.octave = clamp(p.octave + (id === 'syn.octup' ? 12 : -12), 24, 60); commit(); flash(id); announce(`Octave ${p.octave / 12 - 1}`); return;
      case 'cl.mug': desk.react('sip'); announce('A sip of coffee'); return;
      case 'cl.sticky': tipI = (tipI + 1) % TIPS.length; announce(TIP_SAYS[tipI]); return;
      case 'cl.phone': s.metronome = !s.metronome; studio.metronome = s.metronome; save(); notify(['METRO', s.metronome ? 'ON' : 'OFF']); announce(`Metronome ${s.metronome ? 'on' : 'off'}`); return;
      case 'cl.light': s.lampOn = !s.lampOn; save(); bake(); announce(s.lampOn ? 'Light on' : 'Light off'); return;
      case 'zm.gb': case 'zm.syn': case 'zm.board': case 'zm.mx': { const to = id.slice(3) as ViewId; zoom(view === to ? 'desk' : to); return; }
      case 'tp.start': void tapeGo(); return;
      case 'wl.undo': flash(id); doUndo(); return;
      case 'wl.redo': flash(id); doRedo(); return;
      case 'wl.wav': flash(id); saveTape(); return;
      case 'wl.midi': flash(id); void midi(); return;
      case 'wl.reset':
        if (performance.now() > resetArmed) {
          resetArmed = performance.now() + 3000;
          notify(['RESET?', 'PRESS', 'AGAIN']);
          announce('Press RESET again to start a fresh project (Undo brings this one back)');
          return;
        }
        resetArmed = 0; resetProject(); return;
      case 'tp.prev': case 'tp.next': {
        const tp = studio.tape;
        if (tp.state !== 'stopped') { announce('Stop the tape to change track'); return; }
        tp.track = (tp.track + (id === 'tp.next' ? 1 : 3)) % 4;
        flash(id);
        announce(`Tape track ${tp.track + 1}${tp.takes[tp.track] ? ', has a take' : ', empty'}`);
        return;
      }
      case 'cl.drawer': toggleDrawer(); return;
      case 'cl.plant': desk.react('bass', 1); return;
      case 'mx.m0': case 'mx.m1': case 'mx.m2': { const i = Number(id[4]); p.mixer.mute[i] = !p.mixer.mute[i]; commit(); announce(`${['Groove', 'Synth', 'Aux'][i]} ${p.mixer.mute[i] ? 'muted' : 'on'}`); return; }
    }
    if (id.startsWith('gb.pat')) {
      const i = Number(id.slice(6));
      studio.choose(i);
      if (!studio.playing) refreshAria();
      notify(['PATTERN', PAT_NAME[i]]);
      announce(studio.playing ? `Pattern ${PAT_NAME[i]} from the next bar` : `Pattern ${PAT_NAME[i]}`);
      save();
      return;
    }
    if (id.startsWith('gb.m')) { mode = Number(id.slice(4)); refreshAria(); announce(`${['Step', 'Velocity', 'Chance', 'Ratchet'][mode]} mode: the step buttons ${['turn steps on and off', 'set how hard', 'set how often', 'set repeats'][mode]}`); }
  }
  function release(pointer: number): void {
    const n = heldKeys.get(pointer);
    if (n === undefined) return;
    heldKeys.delete(pointer);
    if (n < 0) { studio.fills.delete(-1 - n); return; }
    studio.keyOff(n);
    keysDown.delete(keyOf.get(pointer) ?? -1);
    keyOf.delete(pointer);
  }
  const keyOf = new Map<number, number>();
  /** Notes HOLD is holding, and the key each was pressed on (they stay lit). */
  const latchKeys = new Map<number, number>();
  function playNote(n: number, vel: number, pointer: number, key?: number, slide = false): void {
    const at = studio.keyOn(n, vel, slide);
    lastNote = n;     // (the note the steps place, in SYNTH)
    if (key !== undefined) { if (studio.isLatched(n)) latchKeys.set(n, key); else latchKeys.delete(n); }
    heldKeys.set(pointer, n);
    if (key !== undefined) { keysDown.add(key); keyOf.set(pointer, key); }
    if (n < 52) desk.react('bass', 0.7);
    if (at !== null) { commit(); refreshAria(); }
  }

  function stepPress(i: number): void {
    const pat = p.pats[p.cur];
    const v = pat.vel[track][i];
    if (mode === 0 && track >= DRUMS) {
      // a synth page: the step takes the note you last played (the same note again takes it off)
      const pg = track - DRUMS, was = pat.note[pg][i];
      if (v && was === lastNote) pat.vel[track][i] = 0;
      else {
        if (!v) { pat.vel[track][i] = 2; pat.prob[track][i] = 0; pat.rat[track][i] = 1; }
        pat.note[pg][i] = lastNote;
      }
      commit(); refreshAria();
      const on = pat.vel[track][i] > 0;
      announce(on ? `Step ${i + 1}: ${noteName(lastNote)} on page ${pg + 1}` : `Step ${i + 1} off`);
      if (on && !seqOn(p)) notify(['PATCH', 'SEQ']);
      return;
    }
    if (mode === 0) {
      pat.vel[track][i] = v ? 0 : 2;
      if (!v) { pat.prob[track][i] = 0; pat.rat[track][i] = 1; if (track >= DRUMS) pat.note[track - DRUMS][i] ||= lastNote; }
    } else if (mode === 1) pat.vel[track][i] = v ? (v % 3) + 1 : 1;
    else if (mode === 2) { if (!v) pat.vel[track][i] = 2; pat.prob[track][i] = (pat.prob[track][i] + 1) % 4; }
    else { if (!v) pat.vel[track][i] = 2; pat.rat[track][i] = (pat.rat[track][i] % 4) + 1; }
    commit();
    refreshAria();
    const nv = pat.vel[track][i];
    announce(nv ? `Step ${i + 1} ${['', 'soft', 'medium', 'hard'][nv]}${pat.prob[track][i] ? `, ${[100, 75, 50, 25][pat.prob[track][i]]}% chance` : ''}${pat.rat[track][i] > 1 ? `, ${pat.rat[track][i]} hits` : ''}` : `Step ${i + 1} off`);
  }

  function stomp(kind: PedalKind): void {
    if (kind === 'loop') { loopDown(); loopUp(); return; }
    flash(`pd.${kind}.sw`);
    const pd = p.pedals.find(x => x.kind === kind)!;
    pd.on = !pd.on;
    commit();
    announce(`${PEDALS[kind].name} ${pd.on ? 'on' : 'off'}`);
  }

  // ---------- the looper: its footswitch, and \ from anywhere ----------
  // A press arms it: it starts recording when sound comes into it, and the
  // next press stops it (it plays round). Held down, it's armed till you
  // start playing, and letting go stops it. With a loop going, a press
  // overdubs (held: while it's held). Two presses quickly clear it.
  let loopHeld = false, loopDownAt = 0, loopLastPress = -1e9, loopMode: 'arm' | 'dub' | null = null;
  let loopBusy: Promise<void> = Promise.resolve(), loopGridKey = '';
  const TAP_MS = 250, DOUBLE_MS = 320;
  /** What's plugged into the looper (through any pedals before it). */
  function loopFeeds(): string[] {
    const out = new Set<string>(), seen = new Set<string>();
    const walk = (to: string): void => {
      for (const cb of p.cables) {
        if (cb.to !== to) continue;
        const m = /^pd\.([a-z]+)\.out$/.exec(cb.from);
        if (m) { if (!seen.has(m[1])) { seen.add(m[1]); walk(`pd.${m[1]}.in`); } }
        else if (cb.from === 'syn.out') out.add('synth');
        else if (cb.from.startsWith('gb.')) out.add('groovebox');
        else if (cb.from === 'mx.out') out.add('mixer');
      }
    };
    walk('pd.loop.in');
    return [...out];
  }
  function loopTip(): string {
    const f = loopFeeds(), st = studio.pedals.get('loop')?.loop?.state ?? 'empty';
    const what = f.length ? `RECORDS THE ${f.join(' AND THE ').toUpperCase()} WHEN YOU PLAY` : 'NOTHING IS PLUGGED INTO IT YET';
    const then = st === 'play' || st === 'dub' ? 'TAP OR HOLD TO OVERDUB · DOUBLE-TAP CLEARS' : 'TAP AGAIN OR LET GO TO STOP';
    return `LOOPER: HOLD OR TAP \\ (ANYWHERE)\n${what}\n${then}`;
  }
  function loopDown(): void {
    if (loopHeld) return;
    loopHeld = true;
    flash('pd.loop.sw');
    loopBusy = loopBusy.then(() => ensureStarted()).then(() => {
      const lp = studio.pedals.get('loop'), now = performance.now();
      if (!lp?.looper) return;
      const st = lp.loop?.state ?? 'empty', had = (lp.loop?.len ?? 0) > 0;
      loopDownAt = now; loopMode = null;
      // (two presses with the loop going: the stop press and one just after it don't count, so a fresh loop is safe)
      if (now - loopLastPress < DOUBLE_MS && had) { lp.clear?.(); loopLastPress = -1e9; announce('Loop cleared'); return; }
      loopLastPress = st === 'play' || st === 'dub' ? now : -1e9;
      if (st === 'empty') {
        lp.looper.arm(studio.barGrid());
        loopMode = 'arm';
        const f = loopFeeds();
        announce(f.length ? `Looper armed: it records the ${f.join(' and the ')} when you start playing` : 'Looper armed, but nothing is plugged into it');
      } else if (st === 'armed') { lp.looper.disarm(); announce('Looper off'); }
      else if (st === 'rec') { lp.looper.close(); announce('Looper: playing'); }
      else if (st === 'play') { lp.looper.dub(); loopMode = 'dub'; announce('Looper: overdub'); }
      else if (st === 'dub') { lp.looper.play(); announce('Looper: playing'); }
    });
  }
  function loopUp(): void {
    if (!loopHeld) return;
    loopHeld = false;
    loopBusy = loopBusy.then(() => {
      const lp = studio.pedals.get('loop'), mode = loopMode;
      loopMode = null;
      if (!lp?.looper || !mode || performance.now() - loopDownAt < TAP_MS) return;   // (a tap: it stays as it is)
      // held: letting go stops what holding it started
      if (mode === 'arm') { const was = lp.loop?.state; lp.looper.close(); if (was === 'rec') announce('Looper: playing'); }
      else if (mode === 'dub') { lp.looper.play(); announce('Looper: playing'); }
    });
  }
  /** Each frame: the footswitch stays down while held; armed or recording, the looper hears how long a bar is (the beat may start, stop or change). */
  function looperFrame(): void {
    if (loopHeld) lit['pd.loop.sw'] = 1;
    const lp = studio.pedals.get('loop');
    if (lp?.looper && (lp.loop?.state === 'armed' || lp.loop?.state === 'rec')) {
      const g = studio.barGrid(), key = g ? String(Math.round(g.bar)) : '-';
      if (key !== loopGridKey) { loopGridKey = key; lp.looper.grid(g); }
    } else loopGridKey = '';
  }

  function genNow(): void {
    const st = GEN_STYLES.find(x => x.id === s.style)!;
    // (in SYNTH it writes a line on the page chosen; otherwise a beat, the drums only)
    if (synMode) generateLine(p, p.cur, synPage, s.style, s.wild / 100);
    else generate(p, p.cur, s.style, s.wild / 100);
    commit();
    refreshAria();
    flash('gb.gen');
    announce(synMode ? `A new ${st.name} line on synth page ${synPage + 1}` : `A new ${st.name} beat in pattern ${PAT_NAME[p.cur]}`);
  }
  const noteName = (n: number) => NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 1);

  // synth presets: the fifteen, and yours
  const userSynths = (): Record<string, SynthSet> => {
    try { const o = JSON.parse(localStorage.getItem(SYNTHS_KEY) ?? '{}'); return typeof o === 'object' && o ? o : {}; } catch { return {}; }
  };
  let presetName = 'Keys';
  function presetList(): string[] { return [...PRESET_ORDER, ...SAMPLED_ORDER, ...Object.keys(userSynths())]; }
  function loadPreset(name: string): void {
    const u = userSynths();
    const src = SYNTH_PRESETS[name] ?? u[name];
    if (!src) return;
    p.synth = checkSynth(src, SYNTH_PRESETS.Keys);
    presetName = name;
    commit();
    refreshPanel();
    announce(`Synth: ${name}`);
  }
  function cyclePreset(d: number): void {
    const list = presetList();
    const i = list.indexOf(presetName);
    loadPreset(list[(i + d + list.length) % list.length]);
  }

  // ---------- the cables ----------
  const ropes = new Map<string, Rope>();
  let colourNext = p.cables.length;
  const jackXY = (id: string) => { const c = ctls.find(x => x.id === id); return c ? { x: c.cx!, y: c.cy! } : null; };
  let dragging: { rope: Rope; col: number; fixed: string; end: { x: number; y: number }; old: Cable | null; moved: boolean } | null = null;
  let picked: string | null = null;   // a jack picked up by keyboard or a tap: the next jack chosen gets the cable
  const sparks: { x: number; y: number; age: number }[] = [];

  function connect(a: string, b: string, col?: number, pins?: { x: number; y: number }[]): boolean {
    let from = a, to = b;
    if (isIn(a) && isOut(b)) { from = b; to = a; }
    if (!isOut(from) || !isIn(to)) { announce('A cable goes from an output to an input'); return false; }
    if (isSeq(from) !== isSeq(to)) { spark(to); announce('The SEQ jacks carry notes, not sound: the groovebox SEQ out goes to the synth SEQ in'); return false; }
    if (from.split('.').slice(0, 2).join('.') === to.split('.').slice(0, 2).join('.') && from.startsWith('pd.')) { spark(to); announce('Not into itself'); return false; }
    const others = p.cables.filter(c => c.to !== to);
    if (wouldLoop(from, to, others)) { spark(to); announce('That would feed back into itself: blocked'); return false; }
    const replaced = p.cables.length !== others.length;
    p.cables = [...others, { from, to, col: col ?? colourNext++ % 7, ...(pins?.length ? { pins: pins.map(q => ({ ...q })) } : {}) }];
    commit();
    refreshAria();
    const name = (j: string) => ctls.find(x => x.id === j)?.label ?? j;
    announce(`${replaced ? 'Replugged' : 'Patched'}: ${name(from)} to ${name(to)}`);
    return true;
  }
  function unplugAll(j: string): void {
    const n = p.cables.length;
    p.cables = p.cables.filter(c => c.from !== j && c.to !== j);
    if (p.cables.length !== n) { commit(); refreshAria(); announce('Unplugged'); }
  }
  function spark(j: string): void {
    const xy = jackXY(j);
    if (xy) sparks.push({ ...xy, age: 0 });
  }
  function wireJack(el: HTMLElement, c: Ctl): void {
    el.dataset.jack = c.id;
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      const here = jackXY(c.id)!;
      // an input with a cable in it: pick up that cable's plug; otherwise a new cable from here
      const inCable = c.dir === 'in' ? p.cables.find(x => x.to === c.id) : undefined;
      if (inCable) {
        p.cables = p.cables.filter(x => x !== inCable);
        studio.sync();
        const from = jackXY(inCable.from)!;
        const rope = ropes.get(`${inCable.from}>${inCable.to}`) ?? new Rope(from, here);
        ropes.delete(`${inCable.from}>${inCable.to}`);
        dragging = { rope, col: inCable.col, fixed: inCable.from, end: here, old: inCable, moved: false };
      } else {
        dragging = { rope: new Rope(here, here, 1.1), col: colourNext % 7, fixed: c.id, end: here, old: null, moved: false };
      }
      try { el.setPointerCapture(e.pointerId); } catch { /* gone */ }
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up, { once: true });
      el.addEventListener('pointercancel', up, { once: true });
      function move(ev: PointerEvent): void {
        if (!dragging) return;
        const w = toWorld(ev);
        if (Math.hypot(w.x - here.x, w.y - here.y) > 4) dragging.moved = true;
        dragging.end = w;
      }
      function up(ev: PointerEvent): void {
        el.removeEventListener('pointermove', move);
        const d = dragging;
        dragging = null;
        if (!d) return;
        const target = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-jack]')?.dataset.jack;
        if (!d.moved) {
          // a tap: put a picked-up plug back, and pick this jack (the next one tapped gets the cable)
          if (d.old) { p.cables.push(d.old); studio.sync(); }
          pick(c.id);
          return;
        }
        if (target && target !== d.fixed && connect(d.fixed, target, d.col, d.old?.pins)) {
          // (the rope carries on from where it was dropped)
          const a = isOut(d.fixed) ? d.fixed : target, b = isOut(d.fixed) ? target : d.fixed;
          if (isOut(d.fixed)) ropes.set(`${a}>${b}`, d.rope);
          return;
        }
        if (d.old) { commit(); refreshAria(); announce('Unplugged'); }
      }
    });
    el.addEventListener('dblclick', () => { picked = null; unplugAll(c.id); });
    el.addEventListener('keydown', e => {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); unplugAll(c.id); }
      else if (e.key === 'Escape' && picked) { e.stopPropagation(); picked = null; announce('Cable put down'); }
    });
    el.addEventListener('click', e => { if (e.detail === 0) pick(c.id); });
    // (what it is, on hover: for the groovebox's group outs, which drums come out of it)
    el.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && !e.buttons) showTip(el, c.label); });
    el.addEventListener('pointerleave', () => hideTip(el));
    el.addEventListener('pointerdown', () => hideTip(el));
  }
  function pick(j: string): void {
    if (picked && picked !== j) {
      const a = picked;
      picked = null;
      connect(a, j);
      return;
    }
    if (picked === j) { picked = null; announce('Cable put down'); return; }
    picked = j;
    announce(`${ctls.find(x => x.id === j)?.label}: now choose the jack to patch it to`);
  }

  // ---------- the pedals: moving them along the board, and the drawer ----------
  let drawerOpen = false, drawerK = 0;
  let lastSlot = 4;
  function wireHandle(h: HTMLElement, kind: PedalKind, slot: number): void {
    let drag: { id: number; x0: number } | null = null;
    h.addEventListener('pointerdown', e => { lastSlot = slot; drag = { id: e.pointerId, x0: e.clientX }; try { h.setPointerCapture(e.pointerId); } catch { /* gone */ } });
    h.addEventListener('pointerup', e => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = (e.clientX - drag.x0) / cam.s;
      drag = null;
      const to = clamp(Math.round(slot + dx / 56), 0, 4);
      if (to !== slot) movePedal(slot, to);
    });
    h.addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft' && slot > 0) { e.preventDefault(); movePedal(slot, slot - 1); }
      if (e.key === 'ArrowRight' && slot < 4) { e.preventDefault(); movePedal(slot, slot + 1); }
    });
    h.addEventListener('focus', () => { lastSlot = slot; });
    void kind;
  }
  function movePedal(from: number, to: number): void {
    const b = p.board.slice();
    const [k] = b.splice(from, 1);
    b.splice(to, 0, k);
    p.board = b;
    commit(true);
    buildControls();
    elOf.get(`pd.${k}.k0`)?.parentElement?.querySelectorAll<HTMLElement>('.handle')[to]?.focus();
    announce(`${PEDALS[k].name} moved to slot ${to + 1}`);
  }
  const drawerPedals = () => PEDAL_KINDS.filter(k => !p.board.includes(k));
  let drawerFrom: ViewId | null = null;
  let pedalDrag: { kind: PedalKind; id: number; x0: number; y0: number; moved: boolean; x: number; y: number; slot: number } | null = null;
  function toggleDrawer(): void {
    drawerOpen = !drawerOpen;
    // (from a device zoomed in, or on a small screen, the camera goes to the drawer and the pedals together)
    if (drawerOpen && (view !== 'desk' || innerWidth < 900)) { drawerFrom = view; zoom('drawer'); }
    else if (!drawerOpen && view === 'drawer') { zoom(drawerFrom && drawerFrom !== 'drawer' ? drawerFrom : 'desk'); drawerFrom = null; }
    buildControls();
    announce(drawerOpen ? `The pedal drawer: ${drawerPedals().map(k => PEDALS[k].name).join(', ')}. Drag one onto a pedal on the board to swap it in.` : 'Drawer closed');
  }
  /** The board's slot at a point (art px), or −1. */
  const slotAt = (x: number, y: number) => {
    for (let i = 0; i < 5; i++) { const b = pedalBox(i); if (x >= b.x - 4 && x < b.x + b.w + 4 && y >= b.y - 6 && y < b.y + b.h + 6) return i; }
    return -1;
  };
  function buildDrawer(): void {
    drawerPedals().forEach((kind, i) => {
      const b = document.createElement('button');
      const box = trayPedal(i);
      b.type = 'button';
      b.className = 'hb-c drawer-pedal';
      Object.assign(b.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
      b.setAttribute('aria-label', `${PEDALS[kind].name}: drag it onto a pedal on the board (Enter swaps it in for the ${PEDALS[p.board[lastSlot]].name})`);
      // drag it out of the drawer and drop it on a pedal on the board: they swap
      b.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        e.preventDefault();
        try { b.setPointerCapture(e.pointerId); } catch { /* gone */ }
        const w = toWorld(e);
        pedalDrag = { kind, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, x: w.x, y: w.y, slot: -1 };
      });
      b.addEventListener('pointermove', e => {
        const d = pedalDrag;
        if (!d || d.id !== e.pointerId) return;
        if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 5) d.moved = true;
        const w = toWorld(e);
        d.x = w.x; d.y = w.y; d.slot = d.moved ? slotAt(w.x, w.y) : -1;
      });
      const end = (e: PointerEvent, drop: boolean) => {
        const d = pedalDrag;
        if (!d || d.id !== e.pointerId) return;
        pedalDrag = null;
        if (!d.moved) { announce(`${PEDALS[kind].name}: drag it onto a pedal on the board to swap it in`); return; }
        if (drop && d.slot >= 0) swapIn(kind, d.slot);
        else announce('Drop it on a pedal on the board to swap them');
      };
      b.addEventListener('pointerup', e => end(e, true));
      b.addEventListener('pointercancel', e => end(e, false));
      // (from the keyboard: Enter swaps it in for the pedal last chosen)
      b.addEventListener('click', e => { if (e.detail === 0) swapIn(kind, lastSlot); });
      layer.appendChild(b);
    });
  }
  function swapIn(kind: PedalKind, slot: number): void {
    const out = p.board[slot];
    p.board = p.board.map((k, i) => (i === slot ? kind : k));
    // its cables come out with it
    p.cables = p.cables.filter(c => !c.from.startsWith(`pd.${out}.`) && !c.to.startsWith(`pd.${out}.`));
    commit(true);
    buildControls();
    announce(`${PEDALS[kind].name} in, ${PEDALS[out].name} back in the drawer`);
  }

  // ---------- the canvas itself: zoom to a device, pull a cable, pan ----------
  let pan: { id: number; x: number; y: number; moved: boolean } | null = null;

  // ---------- the cables' clips ----------
  // Drag a cable (anywhere but its plugs) and a clip goes on where you took it: the cable then hangs from jack to
  // clip to clip to jack. Drag a clip to move it; double-click or hold it to take it off; right-click a cable to
  // reset it (no clips: hanging freely). The clips are over everything (they can be grabbed wherever they are);
  // the cables themselves only take clicks where nothing else is under them, so they never get in the way of a
  // knob or a key. A plug is the jack's: dragging it unplugs or replugs as ever.
  const PIN_R = 4;   // (art px: how near a clip a press grabs it)
  // (the bare desk: the picture, or the layer of controls over it where there's no control)
  const bare = (e: Event) => e.target === canvas || e.target === layer;
  let hoverPin: { x: number; y: number } | null = null;
  let grab: { id: number; key: string; f: number; x0: number; y0: number; i: number; moved: boolean; timer: number } | null = null;
  const cableOf = (key: string): Cable | undefined => p.cables.find(c => `${c.from}>${c.to}` === key);
  function pinUnder(x: number, y: number): { key: string; i: number; x: number; y: number } | null {
    if (ctls.some(c => c.kind === 'jack' && Math.hypot(c.cx! - x, c.cy! - y) <= 4.5)) return null;   // (a plug)
    for (const [key, r] of ropes) { const i = r.pinAt(x, y, PIN_R); if (i >= 0) return { key, i, ...r.pins[i] }; }
    return null;
  }
  function cableUnder(x: number, y: number, near = 2.5): { key: string; f: number } | null {
    let best: { key: string; f: number } | null = null, bd = near;
    for (const [key, r] of ropes) { const n = r.nearest(x, y); if (n.d < bd) { bd = n.d; best = { key, f: n.f }; } }
    return best;
  }
  function removePin(key: string, i: number): void {
    const c = cableOf(key), r = ropes.get(key);
    if (!c?.pins || !r || i >= r.pins.length) return;
    r.removePin(i);
    c.pins.splice(i, 1);
    if (!c.pins.length) delete c.pins;
    hoverPin = null;
    commit();
    announce('Clip taken off');
  }
  function resetCable(key: string): void {
    const c = cableOf(key), r = ropes.get(key);
    if (!c || !r) return;
    const had = r.pins.length;
    while (r.pins.length) r.removePin(r.pins.length - 1);
    delete c.pins;
    if (had) commit();
    announce(had ? 'Cable reset: hanging freely' : 'This cable hangs freely already');
  }
  function startGrab(e: PointerEvent, key: string, f: number, i: number): void {
    const w = toWorld(e);
    grab = { id: e.pointerId, key, f, x0: w.x, y0: w.y, i, moved: false, timer: 0 };
    try { stage.setPointerCapture(e.pointerId); } catch { /* fine */ }
    // holding a clip still takes it off (the way to on a touch screen)
    if (i >= 0) grab.timer = window.setTimeout(() => { if (grab && !grab.moved && grab.i >= 0) { const g = grab; grab = null; removePin(g.key, g.i); } }, 600);
  }
  // (the clips first, before the controls under them)
  stage.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const w = toWorld(e), pin = pinUnder(w.x, w.y);
    if (!pin) return;
    e.preventDefault(); e.stopPropagation();
    startGrab(e, pin.key, -1, pin.i);
  }, true);
  stage.addEventListener('dblclick', e => {
    const w = toWorld(e), pin = pinUnder(w.x, w.y);
    if (!pin) return;
    e.preventDefault(); e.stopPropagation();
    if (grab) { clearTimeout(grab.timer); grab = null; }
    removePin(pin.key, pin.i);
  }, true);
  stage.addEventListener('pointermove', e => {
    if (grab && e.pointerId === grab.id) {
      const w = toWorld(e);
      const x = clamp(w.x, 0, WW - 1), y = clamp(w.y, 0, WH - 1);
      if (!grab.moved && Math.hypot(x - grab.x0, y - grab.y0) * cam.s < 5) return;
      const c = cableOf(grab.key), r = ropes.get(grab.key);
      if (!c || !r) { grab = null; return; }
      if (!grab.moved) {
        grab.moved = true;
        clearTimeout(grab.timer);
        // a cable taken hold of: a new clip where it was taken
        if (grab.i < 0) {
          if (r.pins.length >= 8) { announce('Eight clips at most on a cable'); grab = null; return; }
          grab.i = r.insertPin(grab.f, { x: grab.x0, y: grab.y0 });
          c.pins = r.pins.map(q => ({ ...q }));
        }
      }
      r.pins[grab.i].x = x; r.pins[grab.i].y = y;
      c.pins![grab.i] = { x, y };
      hoverPin = { x, y };
      return;
    }
    // (with a mouse: the clip under it is ringed, and the pointer shows what a press would do)
    if (e.pointerType !== 'mouse' || e.buttons) return;
    const w = toWorld(e), pin = pinUnder(w.x, w.y);
    hoverPin = pin ? { x: pin.x, y: pin.y } : null;
    stage.classList.toggle('on-pin', !!pin);
    stage.classList.toggle('on-cable', !pin && bare(e) && !!cableUnder(w.x, w.y));
  });
  const endGrab = (e: PointerEvent) => {
    if (!grab || e.pointerId !== grab.id) return;
    const g = grab;
    grab = null;
    clearTimeout(g.timer);
    if (g.moved) { commit(); announce('Cable clipped'); return; }
    // a click on a cable, not a drag: it's pulled out (as ever)
    if (g.i < 0 && e.type === 'pointerup') {
      const [from, to] = g.key.split('>');
      p.cables = p.cables.filter(c => !(c.from === from && c.to === to));
      commit(); refreshAria();
      announce('Cable pulled out');
    }
  };
  stage.addEventListener('pointerup', endGrab);
  stage.addEventListener('pointercancel', endGrab);
  // right-click a cable: a little menu to reset it
  const menu = document.createElement('div');
  menu.className = 'hb-menu';
  menu.setAttribute('role', 'menu');
  const resetBtn = document.createElement('button');
  resetBtn.textContent = 'RESET CABLE';
  resetBtn.setAttribute('role', 'menuitem');
  menu.append(resetBtn);
  document.body.append(menu);
  let menuFor = '';
  const closeMenu = () => { menu.classList.remove('on'); menuFor = ''; };
  resetBtn.addEventListener('click', () => { const k = menuFor; closeMenu(); if (k) resetCable(k); });
  stage.addEventListener('contextmenu', e => {
    const w = toWorld(e);
    const pin = pinUnder(w.x, w.y);
    const hit = pin ? { key: pin.key } : bare(e) ? cableUnder(w.x, w.y, 3.5) : null;
    if (!hit) return;
    e.preventDefault();
    menuFor = hit.key;
    resetBtn.disabled = !cableOf(hit.key)?.pins?.length;
    menu.style.left = `${e.clientX}px`; menu.style.top = `${e.clientY}px`;
    menu.classList.add('on');
    resetBtn.focus({ preventScroll: true });
  });
  window.addEventListener('pointerdown', e => { if (menuFor && !menu.contains(e.target as Node)) closeMenu(); }, true);
  window.addEventListener('keydown', e => { if (menuFor && e.key === 'Escape') { e.stopPropagation(); closeMenu(); } }, true);

  stage.addEventListener('pointerdown', e => {
    if (!bare(e) || e.button > 0) return;
    const w = toWorld(e);
    // a cable under the pointer: take hold of it (a drag clips it; a click pulls it out)
    const cab = cableUnder(w.x, w.y);
    if (cab) { startGrab(e, cab.key, cab.f, -1); return; }
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  });
  window.addEventListener('pointermove', e => {
    if (!pan || pan.id !== e.pointerId) return;
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 6) return;
    if (view === 'desk' && cam.s * WW <= innerWidth + 1 && cam.s * WH <= innerHeight + 1) return;
    pan.moved = true;
    pan.x = e.clientX; pan.y = e.clientY;
    cam.tx += dx; cam.ty += dy;
    stage.classList.add('still');
    stage.style.transform = `translate(${cam.tx}px, ${cam.ty}px) scale(${cam.s})`;
  });
  window.addEventListener('pointerup', e => {
    if (!pan || pan.id !== e.pointerId) return;
    const was = pan;
    pan = null;
    void was;
  });
  stage.addEventListener('dblclick', e => { if (e.target === canvas) zoom('desk'); });

  // ---------- keys ----------
  // white keys from the lowest up, then black keys from the lowest up
  // (the last two black keys sit just past the keyboard's top C)
  const WHITE_KEYS = 'asdfghjkl;zxcvbnm,.', BLACK_KEYS = '1234567890qwertyuiop[]';
  const QWERTY = new Map<string, number>();     // computer key -> semitones from the keyboard's lowest C
  for (let n = 0, w = 0, b = 0; w < WHITE_KEYS.length || b < BLACK_KEYS.length; n++) {
    if (isBlack(n)) { if (b < BLACK_KEYS.length) QWERTY.set(BLACK_KEYS[b++], n); }
    else if (w < WHITE_KEYS.length) QWERTY.set(WHITE_KEYS[w++], n);
  }
  const typed = new Map<string, number>();
  window.addEventListener('keydown', e => {
    if (!shell.active) return;
    const tgt = e.target as Element;
    if (tgt?.closest?.('input, textarea')) return;
    // undo and redo
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // \ from anywhere (zoomed in or not): the looper's footswitch, pressed and held
    if (e.key === '\\' || e.code === 'Backslash') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) loopDown(); return; }
    // the synth's keys while the synth is in view (the letters and digits then all play)
    const k = e.key.toLowerCase();
    const i = QWERTY.get(k) ?? -1;
    if (view === 'syn' && i >= 0 && !tgt?.closest?.('[role="slider"]')) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat || typed.has(k)) return;
      ensureStarted();
      let n = p.octave + i;
      if (p.lock) n = snap(n, p.root, p.scale);
      const at = studio.keyOn(n, 0.85);
      if (studio.isLatched(n)) latchKeys.set(n, i); else latchKeys.delete(n);
      typed.set(k, n);
      keysDown.add(i);
      lastNote = n;
      if (at !== null) { commit(); refreshAria(); }
      return;
    }
    if (view === 'syn' && (k === '-' || k === '=')) { e.preventDefault(); e.stopImmediatePropagation(); p.octave = clamp(p.octave + (k === '=' ? 12 : -12), 24, 60); save(); announce(`Octave ${p.octave / 12 - 1}`); return; }
    if (e.key === 'Escape' && view !== 'desk' && !$('panel').contains(document.activeElement)) { zoom('desk'); }
  }, true);
  window.addEventListener('keyup', e => {
    if (e.key === '\\' || e.code === 'Backslash') { loopUp(); return; }
    const k = e.key.toLowerCase();
    const n = typed.get(k);
    if (n === undefined) return;
    typed.delete(k);
    keysDown.delete(QWERTY.get(k) ?? -1);
    studio.keyOff(n);
  }, true);
  window.addEventListener('blur', () => loopUp());   // (the key let go where this page can't hear it)
  function onKey(e: KeyboardEvent): boolean {
    const n = Number(e.key);
    if (n >= 1 && n <= 4) { press({ id: `gb.pat${n - 1}`, kind: 'button', label: '', dev: 'gb', x: 0, y: 0, w: 0, h: 0 }, 1, -1); return true; }
    if (e.key.toLowerCase() === 'r') { press({ id: 'gb.rec', kind: 'button', label: '', dev: 'gb', x: 0, y: 0, w: 0, h: 0 }, 1, -1); return true; }
    return false;
  }

  // ---------- MIDI keyboards ----------
  let midiOn = false;
  async function midi(): Promise<void> {
    const nav = navigator as Navigator & { requestMIDIAccess?: () => Promise<MIDIAccess> };
    if (!nav.requestMIDIAccess) { announce('This browser has no MIDI'); return; }
    try {
      const access = await nav.requestMIDIAccess();
      const hook = () => access.inputs.forEach(inp => {
        inp.onmidimessage = (m: MIDIMessageEvent) => {
          const d = m.data;
          if (!d || d.length < 3) return;
          const cmd = d[0] & 0xf0;
          if (cmd === 0x90 && d[2] > 0) { ensureStarted(); const at = studio.keyOn(d[1], d[2] / 127); lastNote = d[1]; if (at !== null) commit(); }
          else if (cmd === 0x80 || (cmd === 0x90 && d[2] === 0)) studio.keyOff(d[1]);
        };
      });
      hook();
      access.onstatechange = hook;
      midiOn = true;
      announce(access.inputs.size ? `MIDI: ${access.inputs.size} keyboard${access.inputs.size > 1 ? 's' : ''} connected` : 'MIDI on: plug in a keyboard');
      refreshPanel();
    } catch { announce('MIDI was not allowed'); }
  }

  // ---------- the cassette: a 4-track (and a WAV of what the speakers play) ----------
  async function tapeGo(): Promise<void> {
    ensureStarted();
    await started;
    if (studio.tape.state !== 'stopped') return;
    if (tape >= 0) { announce('The tape is busy saving a WAV'); return; }
    const was = studio.playing;
    const st = studio.tapeStart();
    if (!st) { announce('This browser can’t record'); return; }
    if (!was) { studio.playing = false; startPlay(); }
    flash('tp.start');
    const tr = studio.tape.track + 1;
    announce(st === 'rec' ? `Recording tape track ${tr} from the next bar: press STOP to end the take` : 'Tape playing');
  }
  function tapeHalt(): void {
    const tp = studio.tape, was = tp.state;
    if (was === 'stopped') return;
    studio.tapeStop();
    flash('tp.stop');
    announce(was === 'rec' ? `Take on track ${tp.track + 1}` : 'Tape stopped');
  }
  /** The tape's tracks mixed to a WAV, or (when it's empty) a few bars of the speakers. */
  function saveTape(): void {
    const blob = studio.ctx ? studio.tapeMix() : null;
    if (!blob) { void exportWav(); return; }
    download(blob);
    announce('Saved the tape as a WAV');
  }
  function download(blob: Blob): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(p.name || 'homebase').replace(/[^\w-]+/g, '-').toLowerCase()}-${p.bpm}bpm.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  let tape = -1;
  async function exportWav(): Promise<void> {
    if (tape >= 0) return;
    ensureStarted();
    await started;
    if (!studio.playing) startPlay();
    const bars = p.chainOn ? Math.max(2, p.chain.length) : 4;
    tape = 0;
    announce(`Recording ${bars} bars to tape`);
    const blob = await studio.record(bars, k => { tape = k; });
    tape = -1;
    if (!blob) { announce('This browser can’t record'); return; }
    download(blob);
    announce('Saved a WAV');
  }

  // ---------- projects: the notebook ----------
  interface Saved { name: string; at: number; data: Project }
  const projects = (): Saved[] => { try { const a = JSON.parse(localStorage.getItem(PROJECTS_KEY) ?? '[]'); return Array.isArray(a) ? a.filter(x => x && typeof x.name === 'string') : []; } catch { return []; } };
  const putProjects = (list: Saved[]) => { try { localStorage.setItem(PROJECTS_KEY, JSON.stringify(list.slice(0, 40))); } catch { announce('Couldn’t save: storage is full or blocked'); } };
  function saveProject(): void {
    const list = projects().filter(x => x.name !== p.name);
    list.unshift({ name: p.name, at: Date.now(), data: JSON.parse(JSON.stringify(p)) });
    putProjects(list);
    refreshProjects();
    announce(`Saved “${p.name}”`);
  }
  function loadProject(x: Saved): void {
    stopPlay();
    p = checkProject(x.data);
    studio.setProject(p);
    undo = [JSON.stringify(p)]; redo = [];
    bake(); buildControls(); refreshAll(); save();
    announce(`Opened “${p.name}”`);
  }
  async function share(): Promise<void> {
    const json = JSON.stringify(p);
    let code = '';
    try {
      const cs = new CompressionStream('deflate-raw');
      const buf = await new Response(new Blob([json]).stream().pipeThrough(cs)).arrayBuffer();
      code = 'z' + btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch { code = 'j' + btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
    const url = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}homebase.html#p=${code}`;
    try { await navigator.clipboard.writeText(url); announce('Link copied: anyone who opens it gets this project'); }
    catch { window.prompt('Copy this link:', url); }
  }
  async function fromLink(): Promise<Project | null> {
    const m = location.hash.match(/#p=([zj])([\w-]+)/);
    if (!m) return null;
    try {
      const b64 = m[2].replace(/-/g, '+').replace(/_/g, '/');
      const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      let json: string;
      if (m[1] === 'z') {
        const ds = new DecompressionStream('deflate-raw');
        json = await new Response(new Blob([bin]).stream().pipeThrough(ds)).text();
      } else json = decodeURIComponent(escape(String.fromCharCode(...bin)));
      return checkProject(JSON.parse(json));
    } catch { return null; }
  }

  // ---------- the panel ----------
  const controlsEl = $('controls');
  const refreshers: (() => void)[] = [];
  const add = <C extends { el: HTMLElement; refresh(): void }>(parent: HTMLElement, c: C): C => { parent.appendChild(c.el); refreshers.push(c.refresh); return c; };
  const refreshPanel = () => refreshers.forEach(f => f());
  function refreshAll(): void { refreshPanel(); refreshAria(); mini.refresh(); }
  const mini = makeMini($('mini-panel'), {
    intensity: { label: 'Tempo', get: () => Math.round(((p.bpm - 60) / 120) * 100), set: v => { p.bpm = Math.round(60 + v * 1.2); commit(); }, text: () => `${p.bpm} BPM` },
    volume: { get: () => (s.muted ? 0 : s.volume), set: v => { s.volume = v; s.muted = v === 0; studio.setVolume(s.volume / 100, s.muted); save(); } },
    onPlay: () => togglePause(),
    announce,
  });
  mini.play.id = 'pause';
  const page = sections([{ value: 'groove', text: 'Beats' }, { value: 'synth', text: 'Synth' }, { value: 'board', text: 'Pedals' }, { value: 'desk', text: 'Desk' }], controlsEl);
  controlsEl.before(page.bar);
  controlsEl.append(page.panes.groove, rule(), page.panes.synth, rule(), page.panes.board, rule(), page.panes.desk);
  const actions = (parent: HTMLElement, list: [string, string, () => void][]) => {
    const row = document.createElement('div');
    row.className = 'o-actions';
    for (const [text, title, fn] of list) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'px-btn'; b.textContent = text; b.title = title;
      b.addEventListener('click', fn);
      row.appendChild(b);
    }
    parent.appendChild(row);
    return row;
  };
  const hint = (parent: HTMLElement, t: string) => { const el = document.createElement('p'); el.className = 'o-hint-row'; el.textContent = t; parent.appendChild(el); return el; };

  // BEATS: the generator, the song, the key
  const gp = page.panes.groove;
  add(gp, choice('Style', GEN_STYLES.map(x => ({ value: x.id, text: x.name })), () => s.style, v => { s.style = v; save(); }));
  add(gp, slider({ label: 'Wildness', ends: ['plain', 'wild'], get: () => s.wild, set: v => { s.wild = v; save(); } }));
  actions(gp, [
    ['+ tempo', 'Set the tempo and swing for this style', () => { const st = GEN_STYLES.find(x => x.id === s.style)!; p.bpm = st.bpm; p.swing = st.swing; commit(); refreshAll(); announce(`${st.bpm} BPM`); }],
    ['Clear', 'Clear the whole pattern playing', () => { p.pats[p.cur] = emptyPattern(); commit(); refreshAria(); announce(`Pattern ${PAT_NAME[p.cur]} cleared`); }],
  ]);
  // the song: a row of up to eight patterns, each tap cycles A–D, then off
  const songRow = document.createElement('div');
  songRow.className = 'o-row hb-song';
  songRow.innerHTML = '<span class="o-label">Song</span><div class="hb-song-slots"></div>';
  gp.appendChild(songRow);
  const slots = songRow.querySelector('.hb-song-slots')!;
  const songBtns = Array.from({ length: 8 }, (_, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'px-btn';
    b.addEventListener('click', () => {
      const ch = p.chain.slice();
      if (i < ch.length) { if (ch[i] === 3) ch.splice(i, 1); else ch[i]++; }
      else ch.push(0);
      p.chain = ch.length ? ch : [0];
      commit(); refreshPanel();
      announce(`Song: ${p.chain.map(x => PAT_NAME[x]).join(' ')}`);
    });
    slots.appendChild(b);
    return b;
  });
  refreshers.push(() => songBtns.forEach((b, i) => {
    b.textContent = i < p.chain.length ? PAT_NAME[p.chain[i]] : i === p.chain.length ? '+' : '';
    b.hidden = i > p.chain.length;
    b.setAttribute('aria-label', i < p.chain.length ? `Song slot ${i + 1}: pattern ${PAT_NAME[p.chain[i]]} (press to change)` : 'Add a pattern to the song');
  }));
  hint(gp, 'DRUMS: each of the 16 pads is a drum, and the arrows by KIT change the kit. SYNTH: the pads become 16 pages of synth notes (the drums play on). Choose a page with a pad, play a key on the synth to choose the note, then press the steps to place it; pages with notes stay lit. The amber SEQ cable from the groovebox to the synth must be patched. REC writes what you play. STEP, VEL, PROB and RAT choose what the step buttons set.');

  // SYNTH: presets, and saving your own
  const sp = page.panes.synth;
  const presetRow = document.createElement('div');
  presetRow.className = 'o-presets';
  sp.appendChild(presetRow);
  // (then the sampled sounds, under their own heading, a note for their picture)
  const sampledHead = document.createElement('div');
  sampledHead.className = 'hb-presets-head';
  sampledHead.innerHTML = '<span class="o-label">Sampled</span>';
  const sampledRow = document.createElement('div');
  sampledRow.className = 'o-presets';
  sp.append(sampledHead, sampledRow);
  const presetTiles = [...PRESET_ORDER, ...SAMPLED_ORDER].map(name => {
    const sampled = SAMPLED_ORDER.includes(name);
    const { b } = tile(name, 40, 24, false, pix(sampled ? ['..XX.', '..X.X', '..X..', 'XXX..', 'XXX..'] : ['..X..', '.XXX.', 'XXXXX', '.XXX.', '..X..']));
    b.classList.toggle('long', name.split(' ').some(w => w.length > 8));
    b.addEventListener('click', () => loadPreset(name));
    (sampled ? sampledRow : presetRow).appendChild(b);
    return [name, b] as const;
  });
  refreshers.push(() => presetTiles.forEach(([n, b]) => b.classList.toggle('on', n === presetName)));
  const userRow = document.createElement('div');
  userRow.className = 'hb-user';
  sp.appendChild(userRow);
  const refreshUser = () => {
    userRow.textContent = '';
    for (const name of Object.keys(userSynths())) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'px-btn'; b.textContent = name;
      b.addEventListener('click', () => loadPreset(name));
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'px-btn icon'; x.textContent = '×'; x.setAttribute('aria-label', `Delete ${name}`);
      x.addEventListener('click', () => { const u = userSynths(); delete u[name]; try { localStorage.setItem(SYNTHS_KEY, JSON.stringify(u)); } catch { /* */ } refreshUser(); announce(`Deleted ${name}`); });
      userRow.append(b, x);
    }
  };
  refreshUser();
  actions(sp, [
    ['Save sound', 'Keep this synth sound as a preset of your own', () => {
      const name = (window.prompt('Name this sound:', 'My sound') ?? '').trim().slice(0, 14);
      if (!name) return;
      const u = userSynths(); u[name] = { ...p.synth };
      try { localStorage.setItem(SYNTHS_KEY, JSON.stringify(u)); } catch { /* */ }
      presetName = name; refreshUser(); refreshPanel(); announce(`Saved ${name}`);
    }],
    ['Panic', 'All notes off', () => { studio.allOff(); keysDown.clear(); announce('All notes off'); }],
  ]);
  const midiNote = hint(sp, 'Zoom in on the synth and your keyboard plays it: A S D F G H J K L ; Z X C V B N M , . are the white keys, 1 2 3 4 5 6 7 8 9 0 Q W E R T Y U I O P [ ] the black keys (− and = change octave).');
  refreshers.push(() => { midiNote.textContent = `${midiOn ? 'MIDI is on. ' : ''}Zoom in on the synth and your keyboard plays it: A S D F G H J K L ; Z X C V B N M , . are the white keys, 1 2 3 4 5 6 7 8 9 0 Q W E R T Y U I O P [ ] the black keys (− and = change octave).`; });

  // PEDALS: the cables (the pedals themselves, their order and the drawer are all on the desk)
  const bp = page.panes.board;
  actions(bp, [
    ['Re-patch', 'Put the starting cables back', () => { p.cables = newProject().cables; commit(); refreshAria(); announce('The starting patch is back'); }],
    ['Unplug all', 'Pull every cable out', () => { p.cables = []; commit(); refreshAria(); announce('Every cable pulled out: no sound reaches the speakers'); }],
  ]);
  hint(bp, 'Drag from a jack to another to patch a cable (out to in). Click a cable, or drag its plug away, to pull it out. Double-click a jack to clear it. Only cables that reach the speakers are heard.');

  // DESK: the light, the lamp, your projects, the tape
  const dp = page.panes.desk;
  add(dp, choice('Light', [...LIGHTS.map((l, i) => ({ value: i, text: l.name === 'Golden' ? 'Gold' : l.name === 'Morning' ? 'Morn' : l.name })), { value: LIVE, text: 'Live' }], () => s.light, v => { s.light = v; liveT = -1e9; save(); bake(); }));
  const nameRow = document.createElement('div');
  nameRow.className = 'o-row hb-name';
  nameRow.innerHTML = '<label class="o-label" for="hb-name">Project</label><input id="hb-name" class="hb-input" maxlength="40" autocomplete="off">';
  dp.appendChild(nameRow);
  const nameIn = nameRow.querySelector('input')!;
  nameIn.addEventListener('change', () => { p.name = nameIn.value.trim().slice(0, 40) || 'Untitled'; commit(); });
  refreshers.push(() => { if (document.activeElement !== nameIn) nameIn.value = p.name; });
  actions(dp, [
    ['Save', 'Save this project in the notebook', () => saveProject()],
    ['Share', 'Copy a link to this project', () => void share()],
  ]);
  const list = document.createElement('div');
  list.className = 'hb-projects';
  dp.appendChild(list);
  function refreshProjects(): void {
    list.textContent = '';
    const all = projects();
    if (!all.length) { hint(list, 'Saved projects show here.'); return; }
    for (const x of all) {
      const row = document.createElement('div');
      row.className = 'hb-proj';
      const open = document.createElement('button');
      open.type = 'button'; open.className = 'px-btn'; open.textContent = x.name;
      open.setAttribute('aria-label', `Open ${x.name}`);
      open.addEventListener('click', () => loadProject(x));
      const ren = document.createElement('button');
      ren.type = 'button'; ren.className = 'px-btn icon'; ren.textContent = '✎'; ren.setAttribute('aria-label', `Rename ${x.name}`);
      ren.addEventListener('click', () => {
        const n = (window.prompt('New name:', x.name) ?? '').trim().slice(0, 40);
        if (!n) return;
        putProjects(projects().map(y => (y.name === x.name ? { ...y, name: n, data: { ...y.data, name: n } } : y)));
        refreshProjects();
      });
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'px-btn icon'; del.textContent = '×'; del.setAttribute('aria-label', `Delete ${x.name}`);
      del.addEventListener('click', () => { if (window.confirm(`Delete “${x.name}”?`)) { putProjects(projects().filter(y => y.name !== x.name)); refreshProjects(); announce(`Deleted ${x.name}`); } });
      row.append(open, ren, del);
      list.appendChild(row);
    }
  }
  refreshProjects();
  const SLEEPS = [0, 15, 30, 60];
  const sleepRow = add(dp, choice('Sleep', SLEEPS.map(m => ({ value: m, text: m ? String(m) : 'Off' })), () => s.sleep, v => { s.sleep = v; shell.armSleep(); save(); announce(v ? `Sleep timer: ${v} minutes` : 'Sleep timer off'); }));
  hint(dp, 'SPACE play/stop · 1–4 patterns · R record · Ctrl+Z undo · Esc zoom out · F fullscreen · H hide.');

  // ---------- start, play, stop ----------
  let started: Promise<void> | null = null;
  const startScreen = $('start-screen');
  function ensureStarted(): Promise<void> {
    if (!started) {
      body.classList.remove('idle');
      startScreen.classList.add('gone');
      setTimeout(() => { startScreen.hidden = true; }, 1300);
      studio.metronome = s.metronome;
      studio.setVolume(s.volume / 100, s.muted);
      started = studio.start(sharedCtx).then(() => shell.armSleep());
    }
    return started;
  }
  function startPlay(): void {
    void ensureStarted().then(() => {
      studio.play();
      if (!s.seen) { s.seen = true; tipI = 1; save(); }
      showPlay();
    });
  }
  function stopPlay(): void { studio.stop(); keysDown.clear(); showPlay(); }
  function togglePause(): void {
    if (studio.playing) { stopPlay(); announce('Stopped'); } else { startPlay(); announce('Playing'); }
  }
  function showPlay(): void {
    const on = studio.playing;
    body.classList.toggle('paused', !on && !!studio.ctx);
    mini.play.innerHTML = on ? ICON.pause : ICON.play;
    mini.play.setAttribute('aria-label', on ? 'Stop (space)' : 'Play (space)');
    mini.play.title = on ? 'Stop (space)' : 'Play (space)';
  }
  $('start').addEventListener('click', () => startPlay());
  // the start card's moods: a beat in that style, playing
  const moods = $('moods');
  for (const id of ['lofi', 'house', 'dub'] as GenStyle[]) {
    const st = GEN_STYLES.find(x => x.id === id)!;
    const { b } = tile(st.name, 48, 30, false, pix(['XX.XX', 'XX.XX', '.....', 'XX.XX', 'XX.XX']));
    b.title = `Start with a ${st.name} beat`;
    b.addEventListener('click', () => { s.style = id; generate(p, 0, id, 0.3); p.cur = 0; p.bpm = st.bpm; p.swing = st.swing; commit(); refreshAll(); startPlay(); });
    moods.appendChild(b);
  }
  const back = $<HTMLAnchorElement>('back');
  back.addEventListener('click', e => {
    e.preventDefault();
    if (opts.onBack) { opts.onBack(); return; }
    try { sessionStorage.setItem('ecosynth.rise', '1'); } catch { /* it just opens */ }
    const fog = document.createElement('div');
    fog.className = 'o-fog';
    body.appendChild(fog);
    requestAnimationFrame(() => requestAnimationFrame(() => fog.classList.add('on')));
    studio.fade(0, 0.08);
    setTimeout(() => { location.href = back.href; }, 650);
  });
  on(window, 'pagehide', () => { stopPlay(); });
  shell.sleep({
    started: () => !!studio.ctx, paused: () => !studio.playing,
    fade: f => studio.fade(f, 1.5),
    note: t => sleepRow.note(t),
    refresh: () => sleepRow.refresh(),
  });

  // ---------- the frame ----------
  const calmMQ = matchMedia('(prefers-reduced-motion: reduce)');
  const view0: View = {
    t: 0, dt: 0, p, knob: {}, lit, padFlash, pageFlash, padsUsed: new Array<boolean>(16).fill(false), keysHeld: new Set<number>(), hoverPin: null, playhead: -1, track: 0, mode: 0, gbScreen: [], synScreen: [], meters: [0, 0, 0, 0], out: 0, pump: 0,
    pedalDrag: null, canUndo: false, canRedo: false, resetArmed: false, midiOn: false,
    synMode: false, page: 0, pagesUsed: new Array<boolean>(16).fill(false), tapeTrack: 0, tapeState: 'stopped', tapeHas: [false, false, false, false], tapePos: -1,
    keysDown, pedalOn: {}, loop: { state: 'empty', pos: 0, len: 0 }, ropes: [], dragging: null, lampOn: true, drawer: 0, drawerPedals: [],
    phoneText: [], phoneFlash: 0, metronome: false, muted: false, volume: 0.75, tip: [], tape: -1, playing: false, recording: false,
    sparks, calm: false, selected: null, view: 'desk',
  };
  let t = 0, last = performance.now(), cost = 0, gap = 1 / 60, kickPush = 0, pump = 0, bakeT = 0;
  let playhead = -1, pending: HomeEvent[] = [], synPulse = 0;
  function frame(dt: number): void {
    t += dt;
    const v = view0;
    v.t = t; v.dt = dt; v.p = p; v.calm = calmMQ.matches;
    // the light follows the clock (re-lit every few seconds when it has moved)
    bakeT -= dt;
    if (bakeT <= 0) { bakeT = 3; const li = lightNow(); if (sigOf(li) !== bakedSig) bake(); }
    // (the pads' flashes back down to the dim glow in about 150 ms; the hits heard just now light them full, below)
    for (let i = 0; i < 16; i++) { padFlash[i] = Math.max(0, padFlash[i] - dt * 5); pageFlash[i] = Math.max(0, pageFlash[i] - dt * 5); }
    // what the sound did just now
    if (studio.ctx) {
      const now = studio.heard();
      pending = studio.takeEvents(now);
      for (const e of pending) {
        if (e.k === 'step') playhead = e.s;
        else if (e.k === 'hit') {
          if (e.tr < 16) padFlash[e.tr] = 1;
          if (e.tr <= 1) { kickPush = 1.2; pump = 1; desk.react('kick', e.vel); }
        } else if (e.k === 'note') {
          synPulse = 1;
          if (e.pg !== undefined) pageFlash[e.pg] = 1;
          if (e.n < 52) desk.react('bass', e.vel);
        } else if (e.k === 'bar') { refreshAria(); }
      }
    }
    if (!studio.playing) playhead = -1;
    synPulse = Math.max(0, synPulse - dt * 4);
    for (const k of Object.keys(lit)) lit[k] = Math.max(0, lit[k] - dt * 3);
    looperFrame();
    pump = Math.max(0, pump - dt * 6);
    // the lights on the buttons
    const st = studio;
    const blink = Math.sin(t * 10) > 0 ? 1 : 0.25;
    lit['gb.play'] = st.playing ? 1 : 0;
    lit['gb.rec'] = st.recording ? (st.playing ? 1 : blink) : 0;
    for (let i = 0; i < 4; i++) lit[`gb.pat${i}`] = p.cur === i ? 1 : st.queued === i ? blink : Math.max(0, (lit[`gb.pat${i}`] ?? 0) - 0);
    for (let i = 0; i < 4; i++) lit[`gb.m${i}`] = mode === i ? 1 : 0;
    lit['gb.fill'] = fill ? 1 : 0;
    lit['gb.mute'] = trk().mute ? 1 : 0;
    lit['gb.solo'] = trk().solo ? 1 : 0;
    lit['gb.chain'] = p.chainOn ? 1 : 0;
    lit['gb.drums'] = synMode ? 0 : 1;
    lit['gb.synth'] = synMode ? 1 : synPulse * 0.4;
    const tps = st.tape.state;
    lit['tp.start'] = tps === 'rec' ? blink : tps === 'play' ? 1 : lit['tp.start'] ?? 0;
    lit['syn.mono'] = p.synth.mono ? 1 : 0;
    lit['syn.lock'] = p.lock ? 1 : 0;
    lit['syn.arpbtn'] = p.synth.arp !== 'off' ? 1 : 0;
    lit['syn.hold'] = studio.hold ? 1 : 0;
    // knobs and faders where they are
    for (const c of ctls) if (c.kind === 'knob' || c.kind === 'fader') v.knob[c.id] = knobDef(c.id)?.get() ?? 0;
    v.playhead = playhead; v.track = track; v.mode = mode;
    // (the keys pressed, and the ones HOLD is holding)
    for (const n of latchKeys.keys()) if (!studio.isLatched(n)) latchKeys.delete(n);
    v.keysDown = keysDown;
    v.keysHeld = new Set([...latchKeys.values()].filter(k => !keysDown.has(k)));
    v.synMode = synMode; v.page = synPage; v.pagesUsed = pagesUsed(p.pats[p.cur]);
    v.padsUsed = p.pats[p.cur].vel.slice(0, DRUMS).map(r => r.some(Boolean));
    v.pageFlash = pageFlash; v.hoverPin = hoverPin;
    v.tapeTrack = st.tape.track; v.tapeState = st.tape.state; v.tapeHas = st.tape.takes.map(Boolean); v.tapePos = st.tapePos();
    const out = st.ctx ? st.out().rms : 0;
    v.out = out;
    v.pump = pump * Math.min(1, out * 6);
    v.meters = st.ctx ? [st.level('mx.in0'), st.level('mx.in1'), st.level('mx.in2'), st.level('mx.out')] : [0, 0, 0, 0];
    const tn = TRACKS[track];
    v.gbScreen = [
      `${PAT_NAME[p.cur]}${p.chainOn ? `${st.chainPos + 1}/${p.chain.length}` : ''} ${synMode ? `SYNTH PG${synPage + 1}` : TRACK_SHORT[tn]}${trk().mute ? ' M' : ''}${trk().solo ? ' S' : ''}`,
      synMode ? (seqOn(p) ? `NOTE ${noteName(lastNote)}` : 'PATCH SEQ') : `KIT ${KITS[p.kit]}`,
      `${p.bpm} BPM SW ${Math.round(p.swing * 100)}`,
      `${['STEP', 'VEL', 'PROB', 'RAT'][mode]}${st.recording ? ' REC' : ''}${fill ? ' FIL' : ''} ${st.playing ? `${playhead >= 0 ? playhead + 1 : 1}/16` : 'STOP'}`,
    ];
    v.synScreen = [presetName.toUpperCase().slice(0, 15), `C${p.octave / 12 - 1} ${p.synth.arp !== 'off' ? `ARP ${p.synth.arp.toUpperCase()}` : p.synth.mono ? 'MONO' : 'POLY'}${studio.hold ? ' HOLD' : ''}`];
    v.pedalOn = Object.fromEntries(p.pedals.map(x => [x.kind, x.on]));
    v.loop = st.pedals.get('loop')?.loop ?? { state: 'empty', pos: 0, len: 0 };
    // the cables: one rope each, held at its jacks
    const want = new Set<string>();
    for (const c of p.cables) {
      const key = `${c.from}>${c.to}`;
      want.add(key);
      const a = jackXY(c.from), b = jackXY(c.to);
      if (!a || !b) continue;
      let r = ropes.get(key);
      const pins = c.pins ?? [];
      if (!r) { r = new Rope(a, b, 1.02, pins); ropes.set(key, r); }
      else if (r.pins.length !== pins.length) r.layout(a, b, pins);   // (undone, redone, loaded)
      else pins.forEach((q, i) => { r!.pins[i].x = q.x; r!.pins[i].y = q.y; });
      r.step(Math.min(dt, 1 / 30), a, b, kickPush * 0.25, v.calm);
    }
    for (const k of ropes.keys()) if (!want.has(k)) ropes.delete(k);
    v.ropes = p.cables.filter(c => ropes.has(`${c.from}>${c.to}`)).map(c => ({ rope: ropes.get(`${c.from}>${c.to}`)!, col: c.col, level: st.ctx ? st.level(c.from) : 0, from: c.from, to: c.to }));
    kickPush = 0;
    if (dragging) {
      const a = jackXY(dragging.fixed)!;
      dragging.rope.step(Math.min(dt, 1 / 30), a, dragging.end, 0, v.calm);
      v.dragging = { rope: dragging.rope, col: dragging.col };
    } else v.dragging = null;
    v.selected = picked;
    for (const sp of sparks) sp.age += dt;
    while (sparks.length && sparks[0].age > 0.6) sparks.shift();
    // the clutter
    drawerK += ((drawerOpen ? 1 : 0) - drawerK) * Math.min(1, dt * 8);
    v.drawer = drawerK; v.drawerPedals = drawerPedals();
    v.pedalDrag = pedalDrag && pedalDrag.moved ? { kind: pedalDrag.kind, x: pedalDrag.x, y: pedalDrag.y, slot: pedalDrag.slot } : null;
    v.canUndo = undo.length > 1 || undoPending; v.canRedo = redo.length > 0;
    v.resetArmed = performance.now() < resetArmed; v.midiOn = midiOn;
    v.lampOn = s.lampOn; v.metronome = s.metronome; v.muted = s.muted; v.volume = s.volume / 100;
    v.tape = tape; v.playing = st.playing; v.recording = st.recording; v.view = view;
    v.tip = TIPS[tipI];
    const d = new Date();
    if (phoneNote && performance.now() > phoneNote.until) phoneNote = null;
    v.phoneText = phoneNote ? phoneNote.text : [`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, '', String(p.bpm), 'BPM', PAT_NAME[p.cur]];
    v.phoneFlash = phoneNote ? Math.max(0, (phoneNote.until - performance.now()) / 2200) : 0;
    desk.draw(v);
    g.putImageData(desk.img, 0, 0);
  }

  let looping = false;
  function loopFrame(nowMs: number): void {
    if (!shell.active) { looping = false; return; }
    requestAnimationFrame(loopFrame);
    const dt = (nowMs - last) / 1000;
    if (dt < gap - 0.004) return;
    last = nowMs;
    const t0 = performance.now();
    frame(Math.min(dt, 0.1));
    cost += (performance.now() - t0 - cost) * 0.05;
    if (gap < 1 / 40 && cost > 11) gap = 1 / 30;
    else if (gap > 1 / 40 && cost < 6) gap = 1 / 60;
  }
  function loop(): void {
    if (looping) return;
    looping = true;
    last = performance.now();
    requestAnimationFrame(loopFrame);
  }

  bake();
  buildControls();
  refreshAll();
  showPlay();
  // (a phone, or a tall screen like an upright tablet: the whole desk would be a thin strip, so start on the groovebox)
  if ((shell.mode === 'sheet' && innerWidth < 700) || innerHeight > innerWidth * 1.15) view = 'gb';
  place(false);
  let resizeT = 0;
  on(window, 'resize', () => { clearTimeout(resizeT); resizeT = window.setTimeout(() => { shell.layout(); place(false); }, 120); });
  // the panel opening and closing changes the room the desk has
  new MutationObserver(() => place(true)).observe(body, { attributes: true, attributeFilter: ['class'] });
  let roT = 0;
  new ResizeObserver(() => { clearTimeout(roT); roT = window.setTimeout(() => place(true), 60); }).observe($('panel'));
  if (shell.active) loop();
  frame(0);
  // a shared link: its project (once it's read)
  void fromLink().then(lp => {
    if (!lp) return;
    p = lp; studio.setProject(p); undo = [JSON.stringify(p)]; redo = [];
    bake(); buildControls(); refreshAll(); save();
    announce(`Opened a shared project: ${p.name}`);
    history.replaceState(history.state, '', location.pathname + location.search);
  });

  // ---------- inside the front page ----------
  let playingWhenLeft = true;
  if (opts.embedded) startScreen.hidden = true;
  const handle: HomeHandle = {
    begin(ctx) {
      sharedCtx = ctx;
      startPlay();
    },
    enter() {
      if (shell.active) return;
      shell.enter('HOMEBASE · desk studio', light);
      place(false);
      loop();
      studio.fade(1, 0.3);
      if (studio.ctx && playingWhenLeft && !studio.playing) startPlay();
    },
    async leave() {
      if (!shell.active) return;
      playingWhenLeft = studio.playing;
      studio.fade(0, 0.1);
      await new Promise(r => setTimeout(r, 350));
      stopPlay();
      shell.leave();
    },
  };
  Object.assign(window, { home: { studio, desk, get p() { return p; }, press: (id: string) => { const c = ctls.find(x => x.id === id); if (c) press(c, 1, -1); }, zoom, connect, get view() { return view; }, get look() { return view0; }, get cost() { return cost; }, frame, doUndo, doRedo } });
  void STEPS; void TRACK_COL;
  return handle;
}
