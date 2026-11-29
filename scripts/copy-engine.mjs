// Copies the Stockfish builds from node_modules/stockfish/bin to public/engine/
// and writes manifest.json {multi, single}. Runs from postinstall.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(root, 'node_modules', 'stockfish');
const out = path.join(root, 'public', 'engine');

if (!fs.existsSync(pkgDir)) {
  console.log('[copy-engine] stockfish package not found, skipping');
  process.exit(0);
}
const dirs = ['bin', 'src'].map((d) => path.join(pkgDir, d)).filter((d) => fs.existsSync(d));
const files = dirs.flatMap((d) => fs.readdirSync(d).map((f) => path.join(d, f)));
const names = files.map((f) => path.basename(f));

// full multi-threaded: stockfish-<v>[-hash].js (no -single/-lite/-asm); single: -single.js
const jsFiles = names.filter((n) => n.endsWith('.js') && !/-asm|-lite/.test(n));
const multi = jsFiles.find((n) => !n.includes('-single'));
const single = jsFiles.find((n) => n.includes('-single'));
if (!multi || !single) {
  console.error('[copy-engine] could not find engine builds in', dirs, names);
  process.exit(1);
}
fs.mkdirSync(out, { recursive: true });
const stem = (n) => n.replace(/\.js$/, '');
const need = (js) => names.filter((n) => n === js || (n.startsWith(stem(js)) && /^(.(wasm|nnue)|-part)/.test(n.slice(stem(js).length))));
for (const js of [multi, single]) {
  for (const n of need(js)) {
    const src = files.find((f) => path.basename(f) === n);
    const dst = path.join(out, n);
    if (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size) continue;
    fs.copyFileSync(src, dst);
    console.log('[copy-engine] copied', n);
  }
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ multi, single }, null, 2));
console.log('[copy-engine] manifest:', { multi, single });
