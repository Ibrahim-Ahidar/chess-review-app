import os from 'node:os';
import { NativeEngine } from './native-engine';
import { TEST_GAME } from '../scripts/test-game';
import { parseGameInput } from '../src/lib/parse';
import { reviewGame } from '../src/lib/reviewGame';
import { defaultSettings } from '../src/types';

const binary = process.env.STOCKFISH_PATH ?? 'stockfish';
const depth = parseInt(process.env.BENCH_DEPTH ?? '18', 10);
const multipv = 3;
const hash = parseInt(process.env.BENCH_HASH ?? '256', 10);
const threads = parseInt(process.env.BENCH_THREADS ?? String(Math.max(1, os.availableParallelism() - 1)), 10);

const parsed = parseGameInput(TEST_GAME);
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(1);
}

const engine = await NativeEngine.create(binary, threads, hash);
console.log(`engine: ${binary}, depth ${depth}, MultiPV ${multipv}, Threads ${threads}, Hash ${hash}`);
const positions = parsed.sans.length + 1;
const settings = { ...defaultSettings(), mode: 'depth' as const, depth, multipv, threads, hash };
const t0 = performance.now();
const { promise } = reviewGame(
  {
    startFen: parsed.startFen,
    sans: parsed.sans,
    meta: { white: 'White', black: 'Black', mySide: null, startFen: parsed.startFen, headers: parsed.headers },
  },
  settings,
  engine,
  () => undefined,
);
await promise;
const secs = (performance.now() - t0) / 1000;
engine.terminate();
console.log(`BENCH RESULT: ${secs.toFixed(1)} seconds for ${positions} positions (${(positions / secs).toFixed(2)} positions/sec)`);
process.exit(0);
