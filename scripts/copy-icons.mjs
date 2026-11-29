// Copies classification SVGs from brilliance_v2/svg (repo root, or the main checkout
// when run inside a worktree) to public/icons/ and writes manifest.json. Never fails.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'icons');
const FILES = ['book', 'brilliant', 'great_find', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'missed_win', 'blunder', 'forced'].map((n) => n + '.svg');

const roots = [root];
try {
  const common = execSync('git rev-parse --git-common-dir', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  roots.push(path.resolve(root, common, '..'));
} catch {
  /* not a git checkout */
}
const src = roots.map((r) => path.join(r, 'brilliance_v2', 'svg')).find((d) => fs.existsSync(d));
fs.mkdirSync(out, { recursive: true });
const copied = [];
if (src) {
  for (const f of FILES) {
    const from = path.join(src, f);
    if (fs.existsSync(from)) {
      fs.copyFileSync(from, path.join(out, f));
      copied.push(f);
    }
  }
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ files: copied }, null, 2));
console.log(`[copy-icons] ${copied.length} icons copied${src ? ' from ' + src : ' (pack not found)'}`);
