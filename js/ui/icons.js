// icons.js — small line icons (24×24, stroke only, currentColor).

const svg = body =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  // tabs
  sound: svg('<path d="M2.5 12c1.6-6 3.2-6 4.8 0s3.2 6 4.8 0 3.2-6 4.8 0 3.2 6 4.6 0"/>'),
  shape: svg('<path d="M3 19L7.5 5l4 8h4.5l5 6"/><circle cx="7.5" cy="5" r="1.2"/><circle cx="16" cy="13" r="1.2"/>'),
  move: svg('<circle cx="12" cy="12" r="2"/><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-25 12 12)"/>'),
  fx: svg('<path d="M12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21M5.6 5.6l2.5 2.5M15.9 15.9l2.5 2.5M5.6 18.4l2.5-2.5M15.9 8.1l2.5-2.5"/>'),
  presets: svg('<path d="M5 6.5h14M5 12h14M5 17.5h9"/>'),
  // waveforms
  sine: svg('<path d="M3 12c2-7.5 4.5-7.5 6.5 0s4.5 7.5 6.5 0 3-5 5-4"/>'),
  triangle: svg('<path d="M3 15l4.5-8 5 10 5-10 3.5 6"/>'),
  saw: svg('<path d="M3 17L10 6v11l7-11v11l4-5"/>'),
  square: svg('<path d="M3 16h3V7h6v10h6V7h3"/>'),
  random: svg('<path d="M3 15h4v-6h4v9h4V6h4v7h2"/>'),
  // panel pills
  power: svg('<path d="M12 4v7M7.4 6.8a6.5 6.5 0 1 0 9.2 0"/>'),
  octDown: svg('<path d="M7 12h10"/>'),
  octUp: svg('<path d="M7 12h10M12 7v10"/>'),
  hold: svg('<path d="M7.5 9C5.3 9 4 10.4 4 12s1.3 3 3.5 3c3.3 0 5.7-6 9-6 2.2 0 3.5 1.4 3.5 3s-1.3 3-3.5 3c-3.3 0-5.7-6-9-6z"/>'),
  rec: '<span class="rec-dot" aria-hidden="true"></span>',
  // screen
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M5.5 18.5l1.9-1.9M16.6 7.4l1.9-1.9"/>'),
  back: svg('<path d="M14.5 5.5L8 12l6.5 6.5"/>'),
  chevron: svg('<path d="M9.5 5.5L16 12l-6.5 6.5"/>'),
  chevronDown: svg('<path d="M6.5 9.5L12 15l5.5-5.5"/>'),
  arp: svg('<path d="M3.5 18.5h4v-4h4v-4h4v-4h5"/>'),
  track: svg('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 10h17M3.5 14.5h17M9 5v14M14.5 5v14"/>'),
  play: svg('<path d="M8 5.5l10.5 6.5L8 18.5z"/>'),
  stop: svg('<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>'),
  metro: svg('<path d="M9 3.5h6l3.5 17h-13zM12 15l4.5-8"/>'),
  keys: svg('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M8 5v8M12 5v8M16 5v8M6.5 13h3M10.5 13h3M14.5 13h3"/>'),
  pads: svg('<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.5"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.5"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.5"/><rect x="13" y="13" width="7.5" height="7.5" rx="1.5"/>'),
};
