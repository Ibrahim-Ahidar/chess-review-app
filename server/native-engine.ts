import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { AnalysisEngine, AnalyzeOptions, PositionAnalysis, PvLine } from '../src/types';
import { parseInfo } from '../src/engine/EngineClient';
import { isTerminal, terminalAnalysis } from '../src/lib/terminal';

/** AnalysisEngine backed by a native Stockfish binary speaking UCI over stdin/stdout. */
export class NativeEngine implements AnalysisEngine {
  private proc!: ChildProcessWithoutNullStreams;
  private lines = new Map<number, PvLine>();
  private cur: { fen: string; resolve: (a: PositionAnalysis) => void; onInfo?: (a: PositionAnalysis) => void } | null = null;
  private appliedUci = new Set<string>();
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
    this.proc.on('exit', () => {
      // a killed engine never answers: settle the running search so callers do not hang
      const c = this.cur;
      this.cur = null;
      if (c) c.resolve(this.snapshot(c.fen, null));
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
      if (pl) {
        this.lines.set(pl.multipv, pl);
        c.onInfo?.(this.snapshot(c.fen, null));
      }
    } else if (line.startsWith('bestmove')) {
      const bm = line.split(/\s+/)[1];
      this.cur = null;
      c.resolve(this.snapshot(c.fen, bm && bm !== '(none)' ? bm : null));
    }
  }

  private snapshot(fen: string, best: string | null): PositionAnalysis {
    const lines = [...this.lines.values()].sort((a, b) => a.multipv - b.multipv);
    return { fen, depth: lines[0]?.depth ?? 0, lines, bestMove: best ?? lines[0]?.uci[0] ?? null };
  }

  /** Strength options set by bestMove() are put back so later analysis runs at full strength. */
  private resetUci() {
    if (this.appliedUci.has('UCI_LimitStrength')) this.send('setoption name UCI_LimitStrength value false');
    if (this.appliedUci.has('Skill Level')) this.send('setoption name Skill Level value 20');
    this.appliedUci.clear();
  }

  analyze(fen: string, opts: AnalyzeOptions & { infinite?: boolean }, onInfo?: (a: PositionAnalysis) => void) {
    return this.run(fen, opts, undefined, onInfo);
  }

  /** Pick a move with custom UCI options (strength limits) for `movetime` ms. */
  bestMove(fen: string, uciOptions: Record<string, string | number | boolean>, movetime: number) {
    if (isTerminal(fen)) return { promise: Promise.resolve<string | null>(null), cancel: () => undefined };
    const h = this.run(fen, { movetime, multipv: 1 }, uciOptions);
    return { promise: h.promise.then((a) => a.bestMove), cancel: h.cancel };
  }

  private run(
    fen: string,
    opts: AnalyzeOptions & { infinite?: boolean },
    uciOptions?: Record<string, string | number | boolean>,
    onInfo?: (a: PositionAnalysis) => void,
  ) {
    if (isTerminal(fen)) return { promise: Promise.resolve(terminalAnalysis(fen)), cancel: () => undefined };
    let cancelled = false;
    let live = false;
    const promise = (this.chain = this.chain.then(
      () =>
        new Promise<PositionAnalysis>((resolve) => {
          if (cancelled) return resolve(this.snapshot(fen, null));
          live = true;
          this.lines.clear();
          this.cur = { fen, resolve, onInfo };
          this.resetUci();
          if (uciOptions) {
            for (const [k, v] of Object.entries(uciOptions)) {
              this.send(`setoption name ${k} value ${v}`);
              this.appliedUci.add(k);
            }
          }
          this.send(`setoption name MultiPV value ${opts.multipv ?? 3}`);
          this.send(`position fen ${fen}`);
          this.send(opts.infinite ? 'go infinite' : opts.movetime ? `go movetime ${opts.movetime}` : `go depth ${opts.depth ?? 14}`);
        }),
    )) as Promise<PositionAnalysis>;
    void promise.then(() => (live = false));
    return {
      promise,
      cancel: () => {
        cancelled = true;
        if (live) this.send('stop');
      },
    };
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
