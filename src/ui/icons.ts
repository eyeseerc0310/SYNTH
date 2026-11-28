// icons.ts — small line icons (24×24, stroke, currentColor). Original drawings.

const svg = (body: string, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  // strip
  power: svg('<path d="M12 4v7M7.4 6.8a6.5 6.5 0 1 0 9.2 0"/>'),
  play: svg('<path d="M8 5.5l10.5 6.5L8 18.5z"/>'),
  stop: svg('<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>'),
  rec: '<span class="rec-dot" aria-hidden="true"></span>',
  minus: svg('<path d="M6.5 12h11"/>'),
  plus: svg('<path d="M6.5 12h11M12 6.5v11"/>'),
  keys: svg('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M8 5v8M12 5v8M16 5v8M6.5 13h3M10.5 13h3M14.5 13h3"/>'),
  groove: svg('<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><path d="M3.5 16h2M8 16h2M12.5 16h2M17 16h3.5M3.5 20h17"/>'),
  // tabs
  sound: svg('<path d="M2.5 12c1.6-6 3.2-6 4.8 0s3.2 6 4.8 0 3.2-6 4.8 0 3.2 6 4.6 0"/>'),
  scope: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><ellipse cx="12" cy="12" rx="5.5" ry="3.2" transform="rotate(-30 12 12)"/>'),
  edit: svg('<path d="M3.5 7h6M12.5 7h8M3.5 12h3M9.5 12h8M3.5 17h11M17.5 17h3"/>'),
  mix: svg('<path d="M6 4v16M12 4v16M18 4v16"/><rect x="4" y="13" width="4" height="3" rx="1"/><rect x="10" y="7" width="4" height="3" rx="1"/><rect x="16" y="11" width="4" height="3" rx="1"/>'),
  settings: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M5.5 18.5l1.9-1.9M16.6 7.4l1.9-1.9"/>'),
  // waves
  sine: svg('<path d="M3 12c2-7.5 4.5-7.5 6.5 0s4.5 7.5 6.5 0 3-5 5-4"/>'),
  triangle: svg('<path d="M3 15l4.5-8 5 10 5-10 3.5 6"/>'),
  saw: svg('<path d="M3 17L10 6v11l7-11v11l4-5"/>'),
  square: svg('<path d="M3 16h3V7h6v10h6V7h3"/>'),
  // track markers
  trackSynth: svg('<path d="M1 5c2-4 4-4 6 0s4 4 6 0"/>', '0 0 14 9'),
  trackDrum: svg('<circle cx="7" cy="4.5" r="2.6" fill="currentColor" stroke="none"/>', '0 0 14 9'),
  // misc
  down: svg('<path d="M6.5 9.5L12 15l5.5-5.5"/>'),
  back: svg('<path d="M14.5 5.5L8 12l6.5 6.5"/>'),
  close: svg('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'),
} as const;
