import { createRequire } from 'node:module';
import type { AnalysisEngine, AnalyzeOptions, PositionAnalysis, PvLine } from '../src/types';
import { parseInfo } from '../src/engine/EngineClient';
import { isTerminal, terminalAnalysis } from '../src/lib/terminal';

const require = createRequire(import.meta.url);

interface SF {
  processCommand(cmd: string): void;
  terminate(): void;
}

/** AnalysisEngine backed by the stockfish npm package running in Node (for the CLI and tests). */
export class NodeEngine implements AnalysisEngine {
  private sf!: SF;
  private lines = new Map<number, PvLine>();
  private cur: { fen: string; resolve: (a: PositionAnalysis) => void; reject: (e: Error) => void } | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  flavor = '';

  /** Try each flavor in order until one answers `uci`. */
  static async create(flavors = ['full', 'single', 'lite-single'], threads = 1, hash = 128): Promise<NodeEngine> {
    let lastErr: unknown;
    for (const f of flavors) {
      const e = new NodeEngine();
      try {
        await e.start(f, threads, hash);
        return e;
      } catch (err) {
        lastErr = err;
        try {
          e.sf?.terminate();
        } catch {
          /* ignore */
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('no engine could start');
  }

  private start(flavor: string, threads: number, hash: number): Promise<void> {
    this.flavor = flavor;
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`engine ${flavor} timed out`)), 30000);
      let ready = false;
      try {
        this.sf = (require('stockfish') as (k: string, cb: (l: string) => void) => SF)(flavor, (line: string) => {
          if (!ready) {
            if (line.trim() === 'readyok') {
              ready = true;
              clearTimeout(timer);
              resolve();
            }
            return;
          }
          this.onLine(line);
        });
        this.sf.processCommand('uci');
        this.sf.processCommand(`setoption name Threads value ${flavor.includes('single') ? 1 : threads}`);
        this.sf.processCommand(`setoption name Hash value ${hash}`);
        this.sf.processCommand('isready');
      } catch (e) {
        clearTimeout(timer);
        reject(e as Error);
      }
    });
  }

  private onLine(line: string) {
    const c = this.cur;
    if (!c) return;
    if (line.startsWith('info')) {
      const pl = parseInfo(line, c.fen);
      if (pl) this.lines.set(pl.multipv, pl);
    } else if (line.startsWith('bestmove')) {
      const bm = line.split(/\s+/)[1];
      const lines = [...this.lines.values()].sort((a, b) => a.multipv - b.multipv);
      this.cur = null;
      c.resolve({ fen: c.fen, depth: lines[0]?.depth ?? 0, lines, bestMove: bm && bm !== '(none)' ? bm : (lines[0]?.uci[0] ?? null) });
    }
  }

  analyze(fen: string, opts: AnalyzeOptions) {
    if (isTerminal(fen)) return { promise: Promise.resolve(terminalAnalysis(fen)), cancel: () => undefined };
    let cancel = () => undefined as void;
    const promise = (this.chain = this.chain.then(
      () =>
        new Promise<PositionAnalysis>((resolve, reject) => {
          this.lines.clear();
          this.cur = { fen, resolve, reject };
          cancel = () => this.sf.processCommand('stop');
          this.sf.processCommand(`setoption name MultiPV value ${opts.multipv ?? 3}`);
          this.sf.processCommand(`position fen ${fen}`);
          this.sf.processCommand(opts.movetime ? `go movetime ${opts.movetime}` : `go depth ${opts.depth ?? 14}`);
        }),
    )) as Promise<PositionAnalysis>;
    return { promise, cancel: () => cancel() };
  }

  terminate() {
    this.sf?.terminate();
  }
}
