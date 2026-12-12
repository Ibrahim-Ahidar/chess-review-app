import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { AnalysisEngine, AnalyzeOptions, PositionAnalysis, PvLine } from '../src/types';
import { parseInfo } from '../src/engine/EngineClient';
import { isTerminal, terminalAnalysis } from '../src/lib/terminal';

/** AnalysisEngine backed by a native Stockfish binary speaking UCI over stdin/stdout. */
export class NativeEngine implements AnalysisEngine {
  private proc!: ChildProcessWithoutNullStreams;
  private lines = new Map<number, PvLine>();
  private cur: { fen: string; resolve: (a: PositionAnalysis) => void } | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private waiters: Array<{ match: string; done: () => void }> = [];

  static async create(binary: string, threads: number, hash: number): Promise<NativeEngine> {
    const e = new NativeEngine();
    await e.start(binary, threads, hash);
    return e;
  }

  private async start(binary: string, threads: number, hash: number) {
    this.proc = spawn(binary, [], { stdio: ['pipe', 'pipe', 'inherit'] }) as unknown as ChildProcessWithoutNullStreams;
    this.proc.on('error', (err) => {
      console.error(`cannot start ${binary}: ${err.message}`);
      process.exit(1);
    });
    createInterface({ input: this.proc.stdout }).on('line', (l) => this.onLine(l));
    this.send('uci');
    await this.waitFor('uciok');
    this.send(`setoption name Threads value ${threads}`);
    this.send(`setoption name Hash value ${hash}`);
    this.send('isready');
    await this.waitFor('readyok');
  }

  private send(cmd: string) {
    this.proc.stdin.write(cmd + '\n');
  }

  private waitFor(match: string) {
    return new Promise<void>((done) => this.waiters.push({ match, done }));
  }

  private onLine(line: string) {
    const w = this.waiters.findIndex((x) => line.trim() === x.match);
    if (w >= 0) this.waiters.splice(w, 1)[0].done();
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
    const promise = (this.chain = this.chain.then(
      () =>
        new Promise<PositionAnalysis>((resolve) => {
          this.lines.clear();
          this.cur = { fen, resolve };
          this.send(`setoption name MultiPV value ${opts.multipv ?? 3}`);
          this.send(`position fen ${fen}`);
          this.send(opts.movetime ? `go movetime ${opts.movetime}` : `go depth ${opts.depth ?? 14}`);
        }),
    )) as Promise<PositionAnalysis>;
    return { promise, cancel: () => this.send('stop') };
  }

  terminate() {
    try {
      this.send('quit');
    } catch {
      /* ignore */
    }
    this.proc.kill();
  }
}
