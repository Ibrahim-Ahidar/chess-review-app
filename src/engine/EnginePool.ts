import { EngineClient } from './EngineClient';
import type { EngineSettings } from '../types';

export interface PoolConfig {
  /** number of engine instances */
  n: number;
  /** threads per instance (ignored by the single-threaded build) */
  threads: number;
  /** hash MB per instance */
  hash: number;
}

const TOTAL_HASH_MB = 512;

export function canUseMulti(): boolean {
  const g = globalThis as { crossOriginIsolated?: boolean };
  return typeof SharedArrayBuffer !== 'undefined' && g.crossOriginIsolated === true;
}

/** Pick N engines x threads from the core count; overridable with globalThis.__POOL = {n, threads} (benchmarks). */
export function chooseConfig(cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4, multi = canUseMulti()): PoolConfig {
  const usable = Math.max(1, cores - 1);
  const ov = (globalThis as { __POOL?: { n?: number; threads?: number } }).__POOL;
  let n: number;
  let threads: number;
  if (ov?.n) {
    n = ov.n;
    threads = ov.threads ?? 1;
  } else if (!multi) {
    n = usable;
    threads = 1;
  } else {
    // many 1-thread engines scale best for fixed-depth work; see README of the speed issue
    n = usable;
    threads = 1;
  }
  return { n, threads, hash: Math.max(16, Math.floor(TOTAL_HASH_MB / n)) };
}

/** A set of engines reused across reviews (booted once). */
export class EnginePool {
  engines: EngineClient[];
  constructor(public config: PoolConfig, multipv = 3) {
    this.engines = Array.from({ length: config.n }, () => new EngineClient({ threads: config.threads, hash: config.hash, multipv }));
  }
  cancelAll() {
    for (const e of this.engines) e.cancelAll();
  }
  terminate() {
    for (const e of this.engines) e.terminate();
  }
  /** "4 engines x 2 threads" */
  describe(): string {
    const multi = this.engines[0]?.build === 'multi';
    return `${this.config.n} engine${this.config.n > 1 ? 's' : ''} x ${multi ? this.config.threads : 1} thread${multi && this.config.threads > 1 ? 's' : ''}`;
  }
}

let pool: EnginePool | null = null;

export function getPool(settings?: Partial<EngineSettings>): EnginePool {
  const cfg = chooseConfig();
  if (pool && (pool.config.n !== cfg.n || pool.config.threads !== cfg.threads)) {
    pool.terminate();
    pool = null;
  }
  if (!pool) {
    pool = new EnginePool(cfg, settings?.multipv ?? 3);
    (globalThis as { __pool?: EnginePool }).__pool = pool;
  }
  return pool;
}

export function currentPoolDescription(): string {
  return (pool ?? getPool()).describe();
}
