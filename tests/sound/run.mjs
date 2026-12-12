// The sound lab: renders every synth preset (or those named) through HOMEBASE's
// real synth, offline in headless Chromium, and writes a WAV of each to the
// folder given (default tests/sound/.out). analyze.py then measures them.
//
//   node tests/sound/run.mjs [outDir] [Preset …]

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { build } = await import(path.join(root, 'node_modules/vite/dist/node/index.js'));

const outDir = path.resolve(process.argv[2] || path.join(here, '.out'));
const only = process.argv.slice(3);
const js = path.join(here, '.build');
await build({ configFile: false, logLevel: 'error', root, worker: { format: 'iife' }, build: { outDir: js, emptyOutDir: true, minify: false, lib: { entry: path.join(here, 'entry.ts'), formats: ['iife'], name: 'LAB', fileName: () => 'lab.js' } } });

const b = await chromium.launch();
const page = await b.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.addScriptTag({ path: path.join(js, 'lab.js') });
mkdirSync(outDir, { recursive: true });

function wav(L, R, sr) {
  const n = L.length / 2, buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { L.copy(buf, 44 + i * 4, i * 2, i * 2 + 2); R.copy(buf, 46 + i * 4, i * 2, i * 2 + 2); }
  return buf;
}
const names = only.length ? only : await page.evaluate(() => LAB.NAMES);
const sr = await page.evaluate(() => LAB.SR);
for (const name of names) {
  const r = await page.evaluate(n => LAB.renderPacked(n), name);
  const file = path.join(outDir, `${name.replace(/[^A-Za-z0-9]+/g, '_')}.wav`);
  writeFileSync(file, wav(Buffer.from(r.L, 'base64'), Buffer.from(r.R, 'base64'), sr));
  console.log(name.padEnd(12), 'peak', r.peak.toFixed(3));
}
if (errors.length) console.log('errors', errors);
await b.close();
