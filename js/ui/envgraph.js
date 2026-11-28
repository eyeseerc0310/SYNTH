// envgraph.js — the envelope as a graph with three handles you drag.
//
//   ● Attack           — drag left/right: attack time
//   ● Decay / Sustain  — drag left/right: decay time; up/down: sustain level
//   ● Release          — drag left/right: release time
//
// It edits the amp ("Volume") or filter envelope, whichever is selected.
// The graph measures itself, so it stays crisp and the handles stay round
// at any size. Times use the same musical (log) curve as the sliders.

import { PARAMS, toNorm, fromNorm, formatParam } from '../params.js';
import { h, doubleTap } from './controls.js';

const ZONE_A = 0.26, ZONE_D = 0.26, HOLD = 0.16, ZONE_R = 0.32;
const PAD_X = 16, PAD_TOP = 14, PAD_BOT = 14;

export class EnvGraph {
  constructor({ store }) {
    this.store = store;
    const el = (this.el = h('div', 'envgraph'));
    el.dataset.control = '';
    el.innerHTML = `
      <svg aria-label="Envelope">
        <g class="eg-grid"></g>
        <path class="eg-fill"/>
        <path class="eg-line"/>
        ${['a', 'd', 'r'].map(k => `<g class="eg-handle" data-h="${k}"><circle class="ring" r="8"/></g>`).join('')}
      </svg>
      <span class="bubble eg-bubble"></span>`;
    this.svg = el.querySelector('svg');
    this.gridG = el.querySelector('.eg-grid');
    this.fillPath = el.querySelector('.eg-fill');
    this.linePath = el.querySelector('.eg-line');
    this.handles = Object.fromEntries([...el.querySelectorAll('.eg-handle')].map(g => [g.dataset.h, g]));
    this.bubble = el.querySelector('.eg-bubble');
    this.W = 300; this.H = 120;
    new ResizeObserver(() => this.measure()).observe(el);
    this.bind();
  }

  measure() {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.W = r.width; this.H = r.height;
    this.svg.setAttribute('viewBox', `0 0 ${this.W} ${this.H}`);
    const span = this.W - PAD_X * 2;
    this.gridG.innerHTML = Array.from({ length: 9 }, (_, i) => {
      const x = PAD_X + (span / 8) * i;
      return `<line x1="${x}" y1="${PAD_TOP}" x2="${x}" y2="${this.H - PAD_BOT}"/>`;
    }).join('') + `<line class="eg-base" x1="${PAD_X}" y1="${this.H - PAD_BOT}" x2="${this.W - PAD_X}" y2="${this.H - PAD_BOT}"/>`;
    this.update();
  }

  ids() {
    const k = this.store.p.envSel === 0 ? 'amp' : 'filt';
    return { a: k + 'A', d: k + 'D', s: k + 'S', r: k + 'R' };
  }

  geometry() {
    const p = this.store.p;
    const id = this.ids();
    const span = this.W - PAD_X * 2;
    const yTop = PAD_TOP, yBot = this.H - PAD_BOT;
    const x1 = PAD_X + span * ZONE_A * toNorm(PARAMS[id.a], p[id.a]);
    const x2 = x1 + span * ZONE_D * toNorm(PARAMS[id.d], p[id.d]);
    const x3 = x2 + span * HOLD;
    const x4 = x3 + span * ZONE_R * toNorm(PARAMS[id.r], p[id.r]);
    const yS = yBot - p[id.s] * (yBot - yTop);
    return { x1, x2, x3, x4, yS, yTop, yBot, span };
  }

  update() {
    const { x1, x2, x3, x4, yS, yTop, yBot } = this.geometry();
    const d = `M${PAD_X},${yBot} L${x1},${yTop} L${x2},${yS} L${x3},${yS} L${x4},${yBot}`;
    this.linePath.setAttribute('d', d);
    this.fillPath.setAttribute('d', d + ' Z');
    this.handles.a.setAttribute('transform', `translate(${x1},${yTop})`);
    this.handles.d.setAttribute('transform', `translate(${x2},${yS})`);
    this.handles.r.setAttribute('transform', `translate(${x4},${yBot})`);
  }

  local(e) {
    const r = this.svg.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * this.W, ((e.clientY - r.top) / r.height) * this.H];
  }

  bind() {
    let drag = null;
    const taps = { a: doubleTap(() => this.reset('a')), d: doubleTap(() => this.reset('d')), r: doubleTap(() => this.reset('r')) };
    this.el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      // the nearest handle within finger reach; elsewhere the event carries on
      const [x, y] = this.local(e);
      const g = this.geometry();
      const pos = { a: [g.x1, g.yTop], d: [g.x2, g.yS], r: [g.x4, g.yBot] };
      let best = null, bestD = 40;
      for (const k in pos) {
        const dist = Math.hypot(pos[k][0] - x, pos[k][1] - y);
        if (dist < bestD) { best = k; bestD = dist; }
      }
      if (!best) return;
      e.stopPropagation();
      e.preventDefault();
      this.el.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, k: best, x: e.clientX, y: e.clientY, moved: false };
      this.handles[best].classList.add('active');
      this.showBubble(best);
    });
    this.el.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 3) drag.moved = true;
      if (!drag.moved) return;
      this.dragTo(drag.k, ...this.local(e));
      this.showBubble(drag.k);
    });
    const end = e => {
      if (!drag || e.pointerId !== drag.id) return;
      this.handles[drag.k].classList.remove('active');
      this.bubble.classList.remove('show');
      if (!drag.moved && e.type === 'pointerup') taps[drag.k](e);
      drag = null;
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    this.el.addEventListener('lostpointercapture', end);
  }

  dragTo(k, x, y) {
    const st = this.store;
    const id = this.ids();
    const g = this.geometry();
    if (k === 'a') st.set(id.a, fromNorm(PARAMS[id.a], (x - PAD_X) / (g.span * ZONE_A)));
    else if (k === 'd') {
      st.set(id.d, fromNorm(PARAMS[id.d], (x - g.x1) / (g.span * ZONE_D)));
      st.set(id.s, Math.min(1, Math.max(0, (g.yBot - y) / (g.yBot - g.yTop))));
    } else st.set(id.r, fromNorm(PARAMS[id.r], (x - g.x3) / (g.span * ZONE_R)));
  }

  reset(k) {
    const id = this.ids();
    for (const pid of k === 'd' ? [id.d, id.s] : [id[k]]) this.store.set(pid, PARAMS[pid].def);
  }

  showBubble(k) {
    const p = this.store.p;
    const id = this.ids();
    const t = v => formatParam(v, p[v]).toLowerCase();
    this.bubble.textContent = k === 'a' ? `Attack ${t(id.a)}`
      : k === 'd' ? `Decay ${t(id.d)} · Sustain ${Math.round(p[id.s] * 100)}%`
      : `Release ${t(id.r)}`;
    const g = this.geometry();
    const x = k === 'a' ? g.x1 : k === 'd' ? g.x2 : g.x4;
    const y = k === 'a' ? g.yTop : k === 'd' ? g.yS : g.yBot;
    this.bubble.style.left = `${x}px`;
    this.bubble.style.top = `${y}px`;
    this.bubble.classList.add('show');
  }
}
