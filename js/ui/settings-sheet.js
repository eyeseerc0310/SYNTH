// settings-sheet.js — the settings card (gear on the screen, or Shift + Power).

export class SettingsSheet {
  constructor(el, { settings, midi, router, engine, onClose }) {
    this.el = el;
    this.settings = settings;
    this.midi = midi;
    this.onClose = onClose;
    const $ = sel => el.querySelector(sel);
    this.input = $('#setMidiInput');
    this.channel = $('#setMidiChannel');
    this.bend = $('#setBend');
    this.letters = $('#setLetters');
    this.perf = $('#setPerf');
    this.midiNote = $('#midiNote');

    for (let c = 0; c <= 16; c++) this.channel.add(new Option(c ? `Channel ${c}` : 'All channels', c));
    for (const b of [1, 2, 3, 4, 5, 7, 12, 24]) this.bend.add(new Option(`± ${b} semitone${b > 1 ? 's' : ''}`, b));

    this.input.addEventListener('change', () => { settings.set('midiInput', this.input.value); midi.bind(); });
    this.channel.addEventListener('change', () => settings.set('midiChannel', Number(this.channel.value)));
    this.bend.addEventListener('change', () => settings.set('bendRange', Number(this.bend.value)));
    this.letters.addEventListener('change', () => settings.set('showLetters', this.letters.checked));
    this.perf.addEventListener('change', () => settings.set('perfMode', this.perf.checked));
    $('#setClearMidi').addEventListener('click', () => { midi.clearMappings(); this.note('MIDI mappings cleared.'); });
    $('#setPanic').addEventListener('click', () => { router.panic(); this.note('All notes off.'); });
    $('#setClose').addEventListener('click', () => this.close());
    el.addEventListener('pointerdown', e => { if (e.target === el) this.close(); });
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    midi.addEventListener('devices', () => this.fill());
    midi.addEventListener('status', () => this.fill());
  }

  get isOpen() { return !this.el.hidden; }

  open() {
    this.midi.init();
    this.fill();
    this.el.hidden = false;
    this.el.querySelector('#setClose').focus();
  }

  close() {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.onClose?.();
  }

  note(msg) {
    const n = this.el.querySelector('#setNote');
    n.textContent = msg;
    clearTimeout(this.noteT);
    this.noteT = setTimeout(() => { n.textContent = ''; }, 2500);
  }

  fill() {
    const s = this.settings;
    const m = this.midi;
    this.input.innerHTML = '';
    this.input.add(new Option('All inputs', 'all'));
    for (const i of m.inputs()) this.input.add(new Option(i.name || 'MIDI input', i.id));
    this.input.value = [...this.input.options].some(o => o.value === s.get('midiInput')) ? s.get('midiInput') : 'all';
    this.channel.value = s.get('midiChannel');
    this.bend.value = s.get('bendRange');
    this.letters.checked = s.get('showLetters');
    this.perf.checked = s.get('perfMode');
    const n = m.inputs().length;
    this.midiNote.textContent =
      m.status === 'unsupported' ? 'MIDI keyboards need Chrome or Edge. Computer keyboard still works.'
      : m.status === 'denied' ? 'MIDI access was blocked. Allow it in the browser’s site settings, then reload.'
      : m.status === 'ok' ? (n ? `${n} MIDI input${n > 1 ? 's' : ''} found.` : 'No MIDI keyboard found — plug one in, it will appear here.')
      : 'Looking for MIDI devices…';
    this.input.disabled = m.status !== 'ok';
  }
}
