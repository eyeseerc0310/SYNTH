// main.ts (landing) — the site's front page. For now a plain link to
// SHALLOWS; the sky, the cards and the dive come next.

import './landing.css';

// The synth that used to live here kept its settings under "orbit.*": clear them out once.
try {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k && k.startsWith('orbit.')) localStorage.removeItem(k);
  }
} catch { /* storage blocked: nothing to clear */ }
