import { Chess } from 'chess.js';
import type { AnalysisEngine, AnalyzeOptions, EngineSettings, PositionAnalysis, PvLine, Score } from '../types';
import { toWhitePov } from '../lib/winprob';
import { isTerminal, terminalAnalysis } from '../lib/terminal';

interface Job {
  fen: string;
  opts: AnalyzeOptions;
  onInfo?: (a: PositionAnalysis) => void;
  resolve: (a: PositionAnalysis) => void;
  reject: (e: Error) => void;
  infinite?: boolean;
  multipvOverride?: number;
  cancelled: boolean;
  uciOptions?: Record<string, string | number | boolean>;
}

/** Convert a UCI pv into SAN, stopping at the first illegal move. */
function pvToSan(fen: string, pv: string[]): string[] {
  const g = new Chess(fen);
  const out: string[] = [];
  for (const u of pv) {
    try {
      out.push(g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}

/** Parse one UCI "info" line; returns null if it carries no score/pv. */
export function parseInfo(line: string, fen: string): PvLine | null {
  const t = line.split(/\s+/);
  if (t[0] !== 'info') return null;
  let depth = 0;
  let multipv = 1;
  let score: Score | null = null;
  let pv: string[] = [];
  for (let i = 1; i < t.length; i++) {
    if (t[i] === 'depth') depth = parseInt(t[++i], 10);
    else if (t[i] === 'multipv') multipv = parseInt(t[++i], 10);
    else if (t[i] === 'score') {
      const kind = t[++i];
      const value = parseInt(t[++i], 10);
      if (kind === 'cp' || kind === 'mate') score = { type: kind, value };
    } else if (t[i] === 'lowerbound' || t[i] === 'upperbound') return null;
    else if (t[i] === 'pv') {
      pv = t.slice(i + 1);
      break;
    }
  }
  if (!score || pv.length === 0) return null;
  const stm = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const uci = pv;
  return { multipv, depth, score: toWhitePov(score, stm), uci, san: pvToSan(fen, uci) };
}

export class EngineClient implements AnalysisEngine {
  isMultiThreaded = false;
  private worker: Worker | null = null;
  private ready: Promise<void>;
  private queue: Job[] = [];
  private active: Job | null = null;
  private lines = new Map<number, PvLine>();
  private waitingBestmove: ((best: string | null) => void) | null = null;
  private opts: { threads: number; hash: number; multipv: number } = { threads: 1, hash: 64, multipv: 3 };
  private lastEmit = 0;
  private pendingEmit: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(settings?: Partial<EngineSettings>, base = '/engine/') {
    if (settings) this.opts = { ...this.opts, ...pick(settings) };
    this.ready = this.boot(base);
  }

  /** Which engine build is running: 'multi' | 'single' (set after boot). */
  build: 'multi' | 'single' | null = null;
  /** Non-fatal notes (e.g. why the multi-threaded build was skipped). */
  notes: string[] = [];

  private async boot(base: string): Promise<void> {
    const res = await fetch(base + 'manifest.json');
    const manifest = (await res.json()) as { multi: string; single: string };
    const canMulti = typeof SharedArrayBuffer !== 'undefined' && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
    if (canMulti) {
      try {
        this.isMultiThreaded = true;
        await this.startWorker(base + manifest.multi, 15000);
        this.build = 'multi';
        return;
      } catch (e) {
        this.notes.push('multi-threaded build failed (' + (e as Error).message + '), falling back to single');
        this.worker?.terminate();
        this.worker = null;
      }
    } else {
      this.notes.push('not cross-origin isolated: using single-threaded build');
    }
    this.isMultiThreaded = false;
    await this.startWorker(base + manifest.single, 30000);
    this.build = 'single';
  }

  private startWorker(url: string, timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const w = new Worker(url);
      this.worker = w;
      let settled = false;
      const timer = setTimeout(() => fail(new Error('timeout waiting for readyok')), timeoutMs);
      const fail = (e: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(e);
      };
      w.onerror = (e) => {
        const err = new Error('Engine error: ' + (e.message || 'worker failed'));
        if (!settled) return fail(err);
        this.active?.reject(err);
        this.active = null;
      };
      w.onmessage = (e: MessageEvent) => {
        const line = String(e.data).trim();
        if (!settled) {
          if (line === 'readyok') {
            settled = true;
            clearTimeout(timer);
            w.onmessage = (ev: MessageEvent) => this.onLine(String(ev.data));
            resolve();
          }
          return;
        }
        this.onLine(String(e.data));
      };
      w.postMessage('uci');
      this.applyOptions();
      w.postMessage('isready');
    });
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  private applyOptions() {
    const threads = this.isMultiThreaded ? this.opts.threads : 1;
    this.send(`setoption name Threads value ${threads}`);
    this.send(`setoption name Hash value ${this.opts.hash}`);
  }

  setOptions(s: Partial<EngineSettings>) {
    this.opts = { ...this.opts, ...pick(s) };
    if (this.worker && !this.active) this.applyOptions();
  }

  analyze(fen: string, opts: AnalyzeOptions, onInfo?: (a: PositionAnalysis) => void) {
    let job!: Job;
    const promise = new Promise<PositionAnalysis>((resolve, reject) => {
      job = { fen, opts, onInfo, resolve, reject, cancelled: false };
    });
    if (isTerminal(fen)) {
      const t = terminalAnalysis(fen);
      job.resolve(t);
      return { promise, cancel: () => undefined };
    }
    this.queue.push(job);
    void this.pump();
    return { promise, cancel: () => this.cancelJob(job) };
  }

  /** Pick a move with custom UCI options (strength limits) for `movetime` ms. Resolves to a UCI move or null. */
  bestMove(fen: string, uciOptions: Record<string, string | number | boolean>, movetime: number) {
    let job!: Job;
    const promise = new Promise<string | null>((resolve, reject) => {
      job = {
        fen,
        opts: { movetime },
        uciOptions,
        multipvOverride: 1,
        resolve: (a) => resolve(a.bestMove),
        reject,
        cancelled: false,
      };
    });
    if (isTerminal(fen)) return { promise: Promise.resolve(null), cancel: () => undefined };
    this.queue.push(job);
    void this.pump();
    return { promise, cancel: () => this.cancelJob(job) };
  }

  /** Infinite analysis that preempts the queue. Returns stop(). */
  startInfinite(fen: string, multipv: number, onUpdate: (a: PositionAnalysis) => void): () => void {
    const job: Job = {
      fen,
      opts: {},
      onInfo: onUpdate,
      resolve: () => undefined,
      reject: () => undefined,
      infinite: true,
      multipvOverride: multipv,
      cancelled: false,
    };
    if (isTerminal(fen)) {
      onUpdate(terminalAnalysis(fen));
      return () => undefined;
    }
    this.queue.unshift(job);
    if (this.active && !this.active.infinite) {
      // preempt: stop the current job and requeue it behind
      const cur = this.active;
      this.queue.splice(this.queue.indexOf(job) + 1, 0, cur);
      cur.cancelled = false;
      (cur as Job & { requeued?: boolean }).requeued = true;
      this.send('stop');
    } else if (this.active && this.active.infinite) {
      this.active.cancelled = true;
      this.send('stop');
    }
    void this.pump();
    return () => this.cancelJob(job);
  }

  cancelAll() {
    for (const j of this.queue) {
      j.cancelled = true;
      j.reject(new Error('cancelled'));
    }
    this.queue = [];
    if (this.active) this.cancelJob(this.active);
  }

  private cancelJob(job: Job) {
    job.cancelled = true;
    const i = this.queue.indexOf(job);
    if (i >= 0) {
      this.queue.splice(i, 1);
      job.reject(new Error('cancelled'));
      return;
    }
    if (this.active === job) this.send('stop');
  }

  private async pump() {
    if (this.active || this.disposed) return;
    await this.ready;
    if (this.active) return;
    const job = this.queue.shift();
    if (!job) return;
    if (job.cancelled) {
      job.reject(new Error('cancelled'));
      return void this.pump();
    }
    this.active = job;
    this.lines.clear();
    const mp = job.multipvOverride ?? job.opts.multipv ?? this.opts.multipv;
    this.send(`setoption name MultiPV value ${mp}`);
    if (job.uciOptions) for (const [k, v] of Object.entries(job.uciOptions)) this.send(`setoption name ${k} value ${v}`);
    this.send(`position fen ${job.fen}`);
    if (job.infinite) this.send('go infinite');
    else if (job.opts.movetime) this.send(`go movetime ${job.opts.movetime}`);
    else this.send(`go depth ${job.opts.depth ?? 16}`);
  }

  private snapshot(job: Job, best: string | null): PositionAnalysis {
    const lines = [...this.lines.values()].sort((a, b) => a.multipv - b.multipv);
    return { fen: job.fen, depth: lines[0]?.depth ?? 0, lines, bestMove: best ?? lines[0]?.uci[0] ?? null };
  }

  private onLine(line: string) {
    const job = this.active;
    if (!job) return;
    if (line.startsWith('info')) {
      const pl = parseInfo(line, job.fen);
      if (!pl) return;
      this.lines.set(pl.multipv, pl);
      if (job.onInfo && !job.cancelled) {
        const now = Date.now();
        const emit = () => {
          this.pendingEmit = null;
          this.lastEmit = Date.now();
          if (this.active === job && job.onInfo) job.onInfo(this.snapshot(job, null));
        };
        if (now - this.lastEmit >= 100) emit();
        else if (!this.pendingEmit) this.pendingEmit = setTimeout(emit, 100 - (now - this.lastEmit));
      }
    } else if (line.startsWith('bestmove')) {
      if (this.pendingEmit) {
        clearTimeout(this.pendingEmit);
        this.pendingEmit = null;
      }
      const bm = line.split(/\s+/)[1];
      const best = bm && bm !== '(none)' ? bm : null;
      const result = this.snapshot(job, best);
      this.active = null;
      const requeued = (job as Job & { requeued?: boolean }).requeued;
      if (requeued) {
        (job as Job & { requeued?: boolean }).requeued = false;
      } else if (job.cancelled) {
        if (!job.infinite) job.reject(new Error('cancelled'));
      } else {
        job.resolve(result);
      }
      void this.pump();
    }
  }

  terminate() {
    this.disposed = true;
    this.cancelAll();
    this.worker?.terminate();
    this.worker = null;
  }
}

function pick(s: Partial<EngineSettings>) {
  const o: Partial<{ threads: number; hash: number; multipv: number }> = {};
  if (s.threads !== undefined) o.threads = s.threads;
  if (s.hash !== undefined) o.hash = s.hash;
  if (s.multipv !== undefined) o.multipv = s.multipv;
  return o;
}
