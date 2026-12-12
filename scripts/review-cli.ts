import { NodeEngine } from './node-engine';
import { parseGameInput } from '../src/lib/parse';
import { reviewGame } from '../src/lib/reviewGame';
import { defaultSettings, CLASSIFICATIONS } from '../src/types';
import { formatScore } from '../src/lib/winprob';

import { TEST_GAME } from './test-game';
export { TEST_GAME };

const args = process.argv.slice(2);
const di = args.indexOf('--depth');
const depth = di >= 0 ? parseInt(args[di + 1], 10) : 14;
const flavorIdx = args.indexOf('--engine');
const flavors = flavorIdx >= 0 ? [args[flavorIdx + 1]] : undefined;

const parsed = parseGameInput(TEST_GAME);
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(1);
}

const t0 = Date.now();
const engine = await NodeEngine.create(flavors, 2);
console.log(`engine: ${engine.flavor}, depth ${depth}, ${parsed.sans.length} plies`);
const settings = { ...defaultSettings(), mode: 'depth' as const, depth, multipv: 3 };
const { promise } = reviewGame(
  {
    startFen: parsed.startFen,
    sans: parsed.sans,
    meta: { white: 'White', black: 'Black', mySide: null, startFen: parsed.startFen, headers: parsed.headers },
  },
  settings,
  engine,
  (p) => {
    const m = p.move;
    if (!m) return;
    const num = m.color === 'w' ? `${m.moveNumber}.` : `${m.moveNumber}...`;
    console.log(
      `${num} ${m.san}  [${m.classification}] ${formatScore(m.evalBefore)} → ${formatScore(m.evalAfter)}  best: ${m.bestSan ?? '-'}  '${m.explanation}'`,
    );
  },
);
const review = await promise;
engine.terminate();
const s = review.summary;
console.log('\n--- Summary ---');
console.log(`Accuracy  White ${s.accuracy.w.toFixed(1)}  Black ${s.accuracy.b.toFixed(1)}`);
console.log(`Rating    White ${s.rating.w}  Black ${s.rating.b}`);
for (const c of CLASSIFICATIONS) {
  if (s.counts.w[c] || s.counts.b[c]) console.log(`${c.padEnd(11)} W ${s.counts.w[c]}  B ${s.counts.b[c]}`);
}
console.log(`Opening   ${s.opening ? `${s.opening.eco} ${s.opening.name}` : 'none'}`);
console.log(`Wall time ${((Date.now() - t0) / 1000).toFixed(1)}s`);
process.exit(0);
