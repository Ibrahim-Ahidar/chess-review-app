import { NodeEngine } from './node-engine';
import { parseGameInput } from '../src/lib/parse';
import { reviewGame } from '../src/lib/reviewGame';
import { defaultSettings, CLASSIFICATIONS } from '../src/types';
import { formatScore } from '../src/lib/winprob';

export const TEST_GAME = `1. b3 e5 2. Bb2 Nc6 3. Nf3 d6 4. e4 Nf6 5. Nc3 Bg4 6. Bc4 Bxf3 7. Qxf3 Be7
8. O-O-O O-O 9. Kb1 b6 10. Bd5 Nb4 11. Bxa8 Qxa8 12. Ba3 Nxe4 13. Qxe4 Qxe4
14. Nxe4 Nd5 15. Bb2 f6 16. h4 h5 17. g3 g6 18. d4 Kh7 19. a4 Nb4 20. dxe5 fxe5
21. Nc3 Rxf2 22. Rhf1 Rxf1 23. Rxf1 Bf8`;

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
