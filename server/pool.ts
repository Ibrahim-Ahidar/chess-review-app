import fs from 'node:fs';
import { NativeEngine } from './native-engine';
import type { EnginePool, PoolFactory } from './manager';

/** Builds N native engines whose thread counts add up to `totalThreads`. */
export function nativePoolFactory(binary: string, totalThreads: number, engines = totalThreads): PoolFactory {
  return async (settings) => {
    const n = Math.max(1, Math.min(engines, totalThreads));
    const threads = Math.max(1, Math.floor(totalThreads / n));
    const hash = Math.min(settings.hash, 256);
    const lanes = await Promise.all(Array.from({ length: n }, () => NativeEngine.create(binary, threads, hash)));
    const pool: EnginePool = {
      lanes,
      analyze: (fen, opts, onInfo) => lanes[0].analyze(fen, opts, onInfo),
      terminate: () => lanes.forEach((l) => l.terminate()),
    };
    return pool;
  };
}

export function stockfishBinary(): string {
  const p = process.env.STOCKFISH_PATH;
  if (p) return p;
  return fs.existsSync('/opt/stockfish/stockfish-generic') ? '/opt/stockfish/stockfish-generic' : 'stockfish';
}
