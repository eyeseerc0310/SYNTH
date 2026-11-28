// sheet.js — a small dialog that appears inside the screen: a question with
// buttons, a list to pick from, or a name to type. One level only, and Esc
// (or tapping outside it) always closes it.

import { h } from './controls.js';

export class Sheet {
  constructor(parent) {
    this.el = h('div', 'sheet');
    this.el.hidden = true;
    this.el.dataset.control = '';
    parent.appendChild(this.el);
    this.resolve = null;
    this.el.addEventListener('pointerdown', e => {
      e.stopPropagation();
      if (e.target === this.el) this.close(null);
    });
  }

  get isOpen() { return !this.el.hidden; }

  /**
   * open({ title, text, input, body, buttons: [{ key, label, primary, danger }] })
   * → Promise<{ key, value } | null>
   */
  open({ title, text = '', input = null, body = null, buttons = [] }) {
    this.close(null);
    const box = h('div', 'sheet-box');
    box.setAttribute('role', 'dialog');
    box.appendChild(h('div', 'sheet-title', esc(title)));
    if (text) box.appendChild(h('div', 'sheet-text', esc(text)));
    if (body) box.appendChild(body);
    let field = null;
    if (input != null) {
      field = h('input', 'sheet-input');
      field.value = input;
      field.maxLength = 16;
      field.spellcheck = false;
      field.autocomplete = 'off';
      field.setAttribute('aria-label', title);
      box.appendChild(field);
    }
    const row = h('div', 'sheet-buttons' + (buttons.length > 2 ? ' stack' : ''));
    for (const b of buttons) {
      const btn = h('button', 'sheet-btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''), esc(b.label));
      btn.type = 'button';
      btn.addEventListener('click', () => this.close({ key: b.key, value: field?.value }));
      row.appendChild(btn);
    }
    box.appendChild(row);
    this.el.replaceChildren(box);
    this.el.hidden = false;
    if (field) {
      field.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); this.close({ key: buttons.find(b => b.primary)?.key ?? 'ok', value: field.value }); }
        if (e.key === 'Escape') { e.stopPropagation(); this.close(null); }
      });
      // focus right away, so the first letters typed land in the field
      // (and don't play notes)
      field.focus();
      field.select();
    }
    return new Promise(res => { this.resolve = res; });
  }

  close(result) {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.el.replaceChildren();
    const r = this.resolve;
    this.resolve = null;
    r?.(result);
  }
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
