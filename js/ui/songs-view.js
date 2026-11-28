// songs-view.js — SONGS: save the whole session (all 8 tracks, their sounds
// and loops, the tempo) under a name, load it back, export / import it as a
// JSON file, start a new one, and record the output to a WAV file.

import { h, button, dragScroll } from './controls.js';
import { storage } from '../store.js';

const KEY = 'orbit29.songs';

export class Songs {
  constructor() { this.list = storage.get(KEY, []).filter(s => s && typeof s.name === 'string' && s.data); }
  save() { storage.set(KEY, this.list); }
  put(name, data) {
    const i = this.list.findIndex(s => s.name === name);
    const song = { name, data, saved: Date.now() };
    if (i >= 0) this.list[i] = song; else this.list.unshift(song);
    this.save();
  }
  remove(name) { this.list = this.list.filter(s => s.name !== name); this.save(); }
  rename(from, to) { const s = this.list.find(x => x.name === from); if (s) { s.name = to; this.save(); } }
}

export function songsView(sui, { session, songs, actions }) {
  const list = h('div', 'plist songs-list');
  const render = () => {
    list.replaceChildren(...songs.list.map(s => {
      const r = h('div', 'prow' + (s.name === sui.songName ? ' on' : ''), '<span class="pr-name"></span><span class="pr-cat"></span>');
      r.querySelector('.pr-name').textContent = s.name;
      const notes = s.data.tracks.reduce((n, t) => n + (t.events?.length ?? 0), 0);
      r.querySelector('.pr-cat').textContent = `${s.data.bpm} BPM · ${notes} NOTES`;
      r.dataset.row = '';
      r.dataset.name = s.name;
      return r;
    }));
    if (!songs.list.length) list.appendChild(h('div', 'empty', 'No songs yet. Record some loops, then Save.'));
  };
  const load = async name => {
    const s = songs.list.find(x => x.name === name);
    if (!s) return;
    const r = await sui.sheet.open({ title: `Load “${name}”?`, text: 'This replaces the tracks you have now (unsaved changes are lost).', buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'load', label: 'Load', primary: true }] });
    if (r?.key !== 'load') return;
    actions.stop();
    session.restore(s.data);
    sui.songName = name;
    render();
    sui.toast(`Loaded “${name}”`);
  };
  dragScroll(list, {
    onTap: row => load(row.dataset.name),
    onLong: async row => {
      const name = row.dataset.name;
      const r = await sui.sheet.open({ title: name, buttons: [{ key: 'rename', label: 'Rename' }, { key: 'delete', label: 'Delete', danger: true }, { key: 'cancel', label: 'Cancel' }] });
      if (r?.key === 'rename') {
        const n = await sui.sheet.open({ title: 'Rename song', input: name, buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'ok', label: 'Rename', primary: true }] });
        if (n?.key === 'ok' && n.value.trim()) { songs.rename(name, n.value.trim().slice(0, 24)); if (sui.songName === name) sui.songName = n.value.trim(); render(); }
      } else if (r?.key === 'delete') {
        const c = await sui.sheet.open({ title: `Delete “${name}”?`, text: 'This can’t be undone.', buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'delete', label: 'Delete', danger: true }] });
        if (c?.key === 'delete') { songs.remove(name); render(); sui.toast('Deleted'); }
      }
    },
  });
  const save = async () => {
    const r = await sui.sheet.open({ title: 'Save song', input: sui.songName || `Song ${songs.list.length + 1}`, buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'save', label: 'Save', primary: true }] });
    if (r?.key !== 'save' || !r.value.trim()) return;
    const name = r.value.trim().slice(0, 24);
    songs.put(name, session.serialize());
    sui.songName = name;
    render();
    sui.toast(`Saved “${name}”`);
  };
  const fresh = async () => {
    const r = await sui.sheet.open({ title: 'New song?', text: 'Clears all 8 tracks and goes back to the starting sounds.', buttons: [{ key: 'cancel', label: 'Cancel' }, { key: 'new', label: 'New song', danger: true }] });
    if (r?.key !== 'new') return;
    actions.stop();
    session.reset();
    sui.songName = '';
    render();
    sui.toast('New song');
  };
  const wav = button('Record WAV', () => actions.recordWav(), 'pill');
  sui.controls.push({ update: () => { wav.textContent = actions.isRecordingWav() ? 'Stop WAV' : 'Record WAV'; wav.classList.toggle('on', actions.isRecordingWav()); } });
  const bar = h('div', 'view-actions');
  bar.append(button('Save', save, 'pill'), button('New', fresh, 'pill'), button('Export', () => actions.exportSong(), 'pill'), button('Import', () => actions.importSong(), 'pill'), wav);
  return { elements: [list, bar], render };
}
