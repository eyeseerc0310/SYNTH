// keyboard.ts — play with the computer keyboard (see keymap.ts for the layout).
//
//   ← / →   octave down / up       Space   play / stop
//   R       record                 Ctrl/⌘+Z undo (Shift for redo)
//   Esc     close / cancel, otherwise all notes off
//
// No stuck notes: auto-repeat is ignored, and when the window loses focus or
// the tab is hidden (we would never see the key-up), every key is let go.

import { KEY_CODES } from './keymap';
import type { NoteRouter } from './router';

export interface KeyActions {
  octave(step: number): void;
  playStop(): void;
  record(): void;
  undo(): void;
  redo(): void;
  escape(): void;
}

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function initKeyboard(router: NoteRouter, base: () => number, actions: KeyActions, velocity = () => 0.8): void {
  const down = new Map<string, number>(); // key code → the note it started

  window.addEventListener('keydown', e => {
    if (isTyping(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? actions.redo() : actions.undo(); return; }
    if (mod || e.altKey) return; // leave browser shortcuts alone

    const i = KEY_CODES[e.code];
    if (i !== undefined) {
      e.preventDefault();
      if (e.repeat || down.has(e.code)) return;
      const note = base() + i;
      down.set(e.code, note);
      router.on(note, velocity(), `kbd:${e.code}`);
      return;
    }
    switch (e.code) {
      case 'ArrowLeft': e.preventDefault(); actions.octave(-1); break;
      case 'ArrowRight': e.preventDefault(); actions.octave(1); break;
      case 'Space': e.preventDefault(); if (!e.repeat) actions.playStop(); break;
      case 'KeyR': if (!e.repeat) actions.record(); break;
      case 'Escape': actions.escape(); break;
    }
  });

  window.addEventListener('keyup', e => {
    const note = down.get(e.code);
    if (note === undefined) return;
    down.delete(e.code);
    router.off(note, `kbd:${e.code}`);
  });

  const releaseAll = () => { down.clear(); router.releaseSource('kbd:'); };
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
}
