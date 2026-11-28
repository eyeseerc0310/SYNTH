// envgraph.js — the envelope as a graph with three handles you drag.
//
//   ● Fade in   — drag left/right: attack time
//   ● Fall/Hold — drag left/right: decay time; up/down: sustain level
//   ● Fade out  — drag left/right: release time
//
// The graph edits the amp ("Volume") or filter envelope, whichever is
// selected above it. Times use the same musical (log) curve as the knobs.

import { PARAMS, toNorm, fromNorm, formatParam } from '../params.js';
import { h, doubleTap } from './controls.js';

const W = 504, H = 168;
const X0 = 18, XR = W - 18;
const Y_TOP = 14, Y_BOT = H - 30;
const SPAN = XR - X0;
const ZONE_A = 0.26, ZONE_D = 0.26, HOLD = 0.16, ZONE_R = 0.32;

export class EnvGraph {
  constructor({ store }) {
    this.store = store;
    const el = (this.el = h('div', 'ctl envgraph'));
    el.dataset.control = '';
    el.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" aria-label="Envelope">
        <g class="eg-grid">${Array.from({ length: 9 }, (_, i) => `<line x1="${X0 + (SPAN / 8) * i}" y1="${Y_TOP}" x2="${X0 + (SPAN / 8) * i}" y2="${Y_BOT}"/>`).join('')}
          <line x1="${X0}" y1="${Y_BOT}" x2="${XR}" y2="${Y_BOT}" class="eg-base"/></g>
        <path class="eg-fill"/>
        <path class="eg-line"/>
        <g class="eg-labels">
          <text data-l="a">Fade in</text><text data-l="d">Fall</text><text data-l="s">Hold</text><text data-l="r">Fade out</text>
        </g>
        ${['a', 'd', 'r'].map(k => `<g class="eg-handle" data-h="${k}"><circle class="hit" r="25"/><circle class="ring" r="9"/></g>`).join('')}
      </svg>
      <span class="bubble eg-bubble"></span>`;
    this.svg = el.querySelector('svg');
    this.fillPath = el.querySelector('.eg-fill');
    this.linePath = el.querySelector('.eg-line');
    this.handles = Object.fromEntries([...el.querySelectorAll('.eg-handle')].map(g => [g.dataset.h, g]));
    this.labels = Object.fromEntries([...el.querySelectorAll('[data-l]')].map(t => [t.dataset.l, t]));
    this.bubble = el.querySelector('.eg-bubble');
    this.bind();
  }

  ids() {
    const k = this.store.p.envSel === 0 ? 'amp' : 'filt';
    return { a: k + 'A', d: k + 'D', s: k + 'S', r: k + 'R' };
  }

  geometry() {
    const p = this.store.p;
    const id = this.ids();
    const nA = toNorm(PARAMS[id.a], p[id.a]);
    const nD = toNorm(PARAMS[id.d], p[id.d]);
    const nR = toNorm(PARAMS[id.r], p[id.r]);
    const S = p[id.s];
    const x1 = X0 + SPAN * ZONE_A * nA;
    const x2 = x1 + SPAN * ZONE_D * nD;
    const x3 = x2 + SPAN * HOLD;
    const x4 = x3 + SPAN * ZONE_R * nR;
    const yS = Y_BOT - S * (Y_BOT - Y_TOP);
    return { x1, x2, x3, x4, yS };
  }

  update() {
    const { x1, x2, x3, x4, yS } = this.geometry();
    const pts = `M${X0},${Y_BOT} L${x1},${Y_TOP} L${x2},${yS} L${x3},${yS} L${x4},${Y_BOT}`;
    this.linePath.setAttribute('d', pts);
    this.fillPath.setAttribute('d', pts + ' Z');
    const place = (k, x, y) => this.handles[k].setAttribute('transform', `translate(${x},${y})`);
    place('a', x1, Y_TOP);
    place('d', x2, yS);
    place('r', x4, Y_BOT);
    // labels sit under each stage's zone, so they never crowd together
    const lab = (k, x) => { this.labels[k].setAttribute('x', x); this.labels[k].setAttribute('y', H - 6); };
    lab('a', X0 + SPAN * ZONE_A * 0.5);
    lab('d', X0 + SPAN * (ZONE_A + ZONE_D * 0.5));
    lab('s', X0 + SPAN * (ZONE_A + ZONE_D + HOLD * 0.5));
    lab('r', X0 + SPAN * (ZONE_A + ZONE_D + HOLD + ZONE_R * 0.5));
  }

  /** Pointer position in graph units. */
  local(e) {
    const r = this.svg.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  }

  bind() {
    let drag = null;
    const taps = { a: doubleTap(() => this.reset('a')), d: doubleTap(() => this.reset('d')), r: doubleTap(() => this.reset('r')) };
    this.el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      // the nearest handle within reach (generous for fingers); away from
      // the handles the event carries on, so a swipe there changes page
      const [x, y] = this.local(e);
      const g = this.geometry();
      const pos = { a: [g.x1, Y_TOP], d: [g.x2, g.yS], r: [g.x4, Y_BOT] };
      let best = null, bestD = 46;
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
    if (k === 'a') {
      st.set(id.a, fromNorm(PARAMS[id.a], (x - X0) / (SPAN * ZONE_A)));
    } else if (k === 'd') {
      const x1 = g.x1;
      st.set(id.d, fromNorm(PARAMS[id.d], (x - x1) / (SPAN * ZONE_D)));
      st.set(id.s, Math.min(1, Math.max(0, (Y_BOT - y) / (Y_BOT - Y_TOP))));
    } else {
      st.set(id.r, fromNorm(PARAMS[id.r], (x - g.x3) / (SPAN * ZONE_R)));
    }
  }

  reset(k) {
    const id = this.ids();
    const keys = k === 'd' ? [id.d, id.s] : [id[k]];
    for (const pid of keys) this.store.set(pid, PARAMS[pid].def);
  }

  showBubble(k) {
    const p = this.store.p;
    const id = this.ids();
    const text = k === 'a' ? `Fade in ${formatParam(id.a, p[id.a]).toLowerCase()}`
      : k === 'd' ? `Fall ${formatParam(id.d, p[id.d]).toLowerCase()} · Hold ${Math.round(p[id.s] * 100)}%`
      : `Fade out ${formatParam(id.r, p[id.r]).toLowerCase()}`;
    this.bubble.textContent = text;
    const g = this.geometry();
    const x = k === 'a' ? g.x1 : k === 'd' ? g.x2 : g.x4;
    const y = k === 'a' ? Y_TOP : k === 'd' ? g.yS : Y_BOT;
    this.bubble.style.left = `${(x / W) * 100}%`;
    this.bubble.style.top = `${(y / H) * 100}%`;
    this.bubble.classList.add('show');
  }
}
