// keyboard.js — play with the computer keyboard (tracker-style layout).
//
//   Bottom rows: Z S X D C V G B H N J M , L . ; /   → keys 1–17  (C … E)
//   Top rows:    Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P   → keys 13–29 (C … E)
//
// The two rows overlap on C–E in the middle, so either hand can reach it.
// We match on `event.code` (the physical key), so it works on any layout.
//
//   ← / →  octave down / up        ↑ / ↓   velocity up / down
//   Space  hold                    Tab     next screen page (Shift+Tab: back)
//   Shift + 1…6  jump to a page    Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z redo
//   Enter  play / stop the loops         Esc  close / cancel, or all notes off

export const KEY_CODES = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8,
  KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12, KeyL: 13, Period: 14, Semicolon: 15, Slash: 16,
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19,
  Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27, KeyP: 28,
};

const LABEL = code => ({ Comma: ',', Period: '.', Semicolon: ';', Slash: '/' }[code] ?? code.replace(/^(Key|Digit)/, ''));

/** Letters printed on each of the 29 keys. */
export function keyLabels() {
  const labels = Array.from({ length: 29 }, () => []);
  for (const [code, i] of Object.entries(KEY_CODES)) labels[i].push(LABEL(code));
  return labels.map(l => l.join(' '));
}

const isTyping = el =>
  el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function initKeyboard({ router, ui, actions, noteFor }) {
  const down = new Map(); // code → note it started (octave can change while held)

  window.addEventListener('keydown', e => {
    if (isTyping(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;

    if (mod && e.code === 'KeyZ') {
      e.preventDefault();
      e.shiftKey ? actions.redo() : actions.undo();
      return;
    }
    if (mod && e.code === 'KeyY') { e.preventDefault(); actions.redo(); return; }
    if (mod || e.altKey) return; // leave browser shortcuts alone

    // Shift + a digit picks a page; it never plays a note
    if (e.shiftKey && /^Digit[0-9]$/.test(e.code)) {
      e.preventDefault();
      actions.tab(Number(e.code.slice(5)) - 1);
      return;
    }

    const i = KEY_CODES[e.code];
    if (i !== undefined) {
      e.preventDefault();
      if (e.repeat || down.has(e.code)) return; // auto-repeat must not retrigger
      const note = noteFor(i);
      down.set(e.code, note);
      router.on(note, ui.state.velocity / 127, 'kbd:' + e.code);
      return;
    }

    switch (e.code) {
      case 'ArrowLeft': e.preventDefault(); actions.octave(-1); break;
      case 'ArrowRight': e.preventDefault(); actions.octave(1); break;
      case 'ArrowUp': e.preventDefault(); actions.velocity(e.repeat ? 4 : 8); break;
      case 'ArrowDown': e.preventDefault(); actions.velocity(e.repeat ? -4 : -8); break;
      case 'Space': e.preventDefault(); if (!e.repeat) actions.hold(); break;
      case 'Tab': e.preventDefault(); actions.nextTab(e.shiftKey ? -1 : 1); break;
      case 'Escape': actions.escape(); break;
      case 'Enter': if (!e.repeat) { e.preventDefault(); actions.playStop?.(); } break;
    }
  });

  window.addEventListener('keyup', e => {
    const note = down.get(e.code);
    if (note === undefined) return;
    down.delete(e.code);
    router.off(note, 'kbd:' + e.code);
  });

  // No stuck notes: if the page loses focus we never see the keyup.
  const releaseAll = () => {
    down.clear();
    router.releaseSource('kbd:');
  };
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
}
