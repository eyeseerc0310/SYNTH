// The pop detector: renders drum and bass patterns through HOMEBASE's real
// studio in an OfflineAudioContext (in headless Chromium) and reports, for
// each: clicks (with their times), samples past 1.0, and DC offset.
//
//   npm run test:pop                 # prints the table
//   npm run test:pop -- before       # also saves tests/pop/results/before.json
//
// Needs Playwright with Chromium (require('playwright')).

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { build } = await import(path.join(root, 'node_modules/vite/dist/node/index.js'));

const out = path.join(here, '.out');
await build({ configFile: false, logLevel: 'error', root, build: { outDir: out, emptyOutDir: true, minify: false, lib: { entry: path.join(here, 'entry.ts'), formats: ['iife'], name: 'POP', fileName: () => 'pop.js' } } });

const ALL = [...Array(16).keys()];
const K = 0, BOOM = 1, SN = 2, CHH = 5, OHH = 6, TL = 8, TM = 9, TH = 10;
const PATTERNS = [];
for (const [kit, kn] of [[0, '808'], [1, '909'], [5, 'TRAP']]) {
  PATTERNS.push(
    { name: `${kn} kick alone`, bpm: 140, kit, bars: 1, drums: { [K]: [0] } },
    { name: `${kn} kick 16ths @140`, bpm: 140, kit, bars: 4, drums: { [K]: ALL } },
    { name: `${kn} kick 16ths @160`, bpm: 160, kit, bars: 4, drums: { [K]: ALL } },
    { name: `${kn} 808 boom 16ths @140`, bpm: 140, kit, bars: 2, drums: { [BOOM]: ALL } },
    { name: `${kn} toms 16ths @140`, bpm: 140, kit, bars: 2, drums: { [TL]: [0, 3, 6, 9, 12, 15], [TM]: [1, 4, 7, 10, 13], [TH]: [2, 5, 8, 11, 14] } },
    { name: `${kn} kick + bass legato @140`, bpm: 140, kit, bars: 4, drums: { [K]: [0, 4, 8, 12] }, bass: { 0: 36, 1: 36, 2: 48, 3: 36, 4: 36, 5: 39, 6: 36, 7: 43, 8: 36, 9: 36, 10: 48, 11: 36, 12: 34, 13: 34, 14: 46, 15: 34 }, bassHold: 0.5 },
    { name: `${kn} kick + bass short @160`, bpm: 160, kit, bars: 4, drums: { [K]: [0, 3, 6, 8, 11, 14] }, bass: { 0: 36, 1: 36, 2: 36, 3: 36, 4: 39, 5: 39, 6: 41, 7: 41, 8: 36, 9: 36, 10: 36, 11: 36, 12: 43, 13: 43, 14: 41, 15: 39 }, bassHold: 0.15 },
    { name: `${kn} all drums @140`, bpm: 140, kit, bars: 4, drums: { 0: [0, 3, 8, 11], 1: [0, 10], 2: [4, 12], 3: [7, 15], 4: [4, 12], [CHH]: [0, 2, 4, 8, 10, 12, 14], [OHH]: [6], 7: ALL, 8: [13], 9: [14], 10: [15], 11: [5, 9], 12: [3], 13: [11], 14: [0], 15: [2, 6, 10, 14] }, bass: { 0: 36, 3: 36, 6: 39, 8: 36, 11: 43, 14: 41 }, bassHold: 0.3 },
  );
}

const b = await chromium.launch();
const page = await b.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.addScriptTag({ path: path.join(out, 'pop.js') });

// a click: a jump in the slope at least 8× what the sound around it does, and louder than −50 dB
// (fainter ones, −70 to −50 dB, are an envelope's corners: listed, not heard)
const AUDIBLE = -50;
const self = await page.evaluate(() => POP.selfTest());
console.log(`detector self-test: a sine cut off mid-cycle → ${self.hardStop.filter(db => db > AUDIBLE).length} click(s) (want ≥ 1); faded out → ${self.faded.filter(db => db > AUDIBLE).length} (want 0)\n`);

const results = [];
const pad = (s, n) => String(s).padEnd(n);
console.log(pad('pattern', 30), pad('clicks', 7), pad('tiny', 5), pad('worst click', 22), pad('peak', 7), pad('>1.0', 6), pad('pre-lim', 9), pad('DC', 9), 'sub-10Hz');
for (const pt of PATTERNS) {
  const r = await page.evaluate(p => POP.run(p), pt);
  results.push(r);
  const loud = r.clicks.filter(c => c.db > AUDIBLE);
  r.audible = loud.length; r.tiny = r.clicks.length - loud.length;
  const w = loud.reduce((a, c) => (!a || c.db > a.db ? c : a), null);
  console.log(pad(r.name, 30), pad(r.audible, 7), pad(r.tiny, 5), pad(w ? `${w.db.toFixed(0)} dB ×${w.ratio.toFixed(0)} @${w.t.toFixed(3)}s` : '-', 22),
    pad(r.peak.toFixed(3), 7), pad(r.over, 6), pad(`${r.preLimiterPeakDb.toFixed(1)} dB`, 9), pad(r.dc.toFixed(5), 9), r.sub.toFixed(4));
}
const total = results.reduce((a, r) => a + r.audible, 0), tiny = results.reduce((a, r) => a + r.tiny, 0), over = results.reduce((a, r) => a + r.over, 0);
const dc = Math.max(...results.map(r => Math.abs(r.dc))), sub = Math.max(...results.map(r => r.sub));
console.log(`\nTOTAL audible clicks ${total} (tiny ${tiny}) · samples over 1.0 ${over} · largest DC ${dc.toFixed(5)} · largest sub-10Hz swing ${sub.toFixed(4)}`, errors.length ? errors : '');

const label = process.argv[2];
if (label) {
  mkdirSync(path.join(here, 'results'), { recursive: true });
  writeFileSync(path.join(here, 'results', `${label}.json`), JSON.stringify({ self, results }, null, 1));
  console.log(`saved tests/pop/results/${label}.json`);
}
await b.close();
