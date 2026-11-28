// icons.js — tiny line icons for the panel buttons (24×24, stroke only).

const svg = body =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  play: svg('<path d="M8.5 6.5l9 5.5-9 5.5z"/>'),
  synth: svg('<path d="M3 12c1.5-5.5 3.5-5.5 4.5 0s3 5.5 4.5 0 3-5.5 4.5 0 3 5.5 4.5 0"/>'),
  filter: svg('<path d="M3 8.5h7.5c3.5 0 4.5 1.2 5.6 4.5S18.5 19 21 19"/>'),
  env: svg('<path d="M3 18.5L7 5.5l4 7h5.5l4.5 6"/>'),
  lfo: svg('<circle cx="12" cy="12" r="2.3"/><ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-18 12 12)"/>'),
  fx: svg('<path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4M6.3 6.3l2.6 2.6M15.1 15.1l2.6 2.6M6.3 17.7l2.6-2.6M15.1 8.9l2.6-2.6"/>'),
  arp: svg('<path d="M3.5 18.5h4v-4h4v-4h4v-4h5"/>'),
  preset: svg('<rect x="4" y="4.5" width="16" height="15" rx="2.5"/><path d="M8 9.5h8M8 13.5h5"/>'),
  octDown: svg('<path d="M6.5 12h11"/>'),
  octUp: svg('<path d="M6.5 12h11M12 6.5v11"/>'),
  hold: svg('<path d="M7.2 8.8C4.8 8.8 3.5 10.3 3.5 12s1.3 3.2 3.7 3.2c3.6 0 6-6.4 9.6-6.4 2.4 0 3.7 1.5 3.7 3.2s-1.3 3.2-3.7 3.2c-3.6 0-6-6.4-9.6-6.4z"/>'),
  arpToggle: svg('<path d="M4 17l4.5-4.5 3 3L19 8M15 8h4v4"/>'),
  rec: '<span class="rec-dot" aria-hidden="true"></span>',
  shift: svg('<path d="M12 4.5l7 7.5h-4v7H9v-7H5z"/>'),
  power: svg('<path d="M12 3.5v8M7.2 6.6a7 7 0 1 0 9.6 0"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M5.5 18.5l1.9-1.9M16.6 7.4l1.9-1.9"/>'),
};
