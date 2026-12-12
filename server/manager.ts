import fs from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';
import type { AnalysisEngine, EngineSettings, GameMeta, GameReview } from '../src/types';
import { defaultSettings } from '../src/types';
import { reviewGame, type ReviewProgress } from '../src/lib/reviewGame';
import { hashGame } from '../src/lib/hash';
import { parseGameInput } from '../src/lib/parse';

/** A set of engines that can analyze in parallel; terminate() kills their processes. */
export interface EnginePool extends AnalysisEngine {
  lanes: AnalysisEngine[];
  terminate(): void;
}
export type PoolFactory = (settings: EngineSettings) => Promise<EnginePool>;

export type ReviewStatus = 'queued' | 'running' | 'done' | 'error';

export interface ReviewRequest {
  pgn?: string;
  startFen?: string;
  sans?: string[];
  meta?: Partial<GameMeta>;
  settings?: Partial<EngineSettings>;
}

interface Entry {
  id: string;
  status: ReviewStatus;
  done: number;
  total: number;
  /** serialized SSE `progress` payloads, replayed to late subscribers */
  events: string[];
  result?: GameReview;
  error?: string;
  subs: Set<(event: string, data: string) => void>;
  run: () => Promise<void>;
}

export interface ManagerOptions {
  dataDir: string;
  /** Called with each finished review (used to save it to history). */
  onSaved?: (r: GameReview) => void;
  idleMs: number;
  createPool: PoolFactory;
  maxQueued?: number;
}

const ID_RE = /^[0-9a-f]{64}$/;
const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : d;
  return Math.min(hi, Math.max(lo, n));
};

export function sanitizeSettings(s: Partial<EngineSettings> | undefined): EngineSettings {
  const d = defaultSettings();
  return {
    ...d,
    mode: s?.mode === 'time' ? 'time' : 'depth',
    depth: clamp(s?.depth, 1, 30, d.depth),
    movetime: clamp(s?.movetime, 100, 60000, d.movetime),
    multipv: clamp(s?.multipv, 1, 5, d.multipv),
    hash: clamp(s?.hash, 16, 2048, d.hash),
    threads: clamp(s?.threads, 1, 64, d.threads),
    engine: 'server',
  };
}

/** Runs reviews one at a time on a lazily started engine pool that is killed after idleMs without work. */
export class ReviewManager {
  private entries = new Map<string, Entry>();
  private queue: Entry[] = [];
  private busy = false;
  private pool: EnginePool | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private opts: ManagerOptions) {
    fs.mkdirSync(opts.dataDir, { recursive: true });
  }

  get engineRunning() {
    return this.pool !== null;
  }

  private file(id: string) {
    return path.join(this.opts.dataDir, `${id}.json`);
  }

  private readDisk(id: string): GameReview | null {
    try {
      return JSON.parse(fs.readFileSync(this.file(id), 'utf8')) as GameReview;
    } catch {
      return null;
    }
  }

  /** Validates the request and queues a review. Returns the review id (hash of game + settings). */
  async submit(req: ReviewRequest): Promise<string> {
    let startFen: string;
    let sans: string[];
    let meta: GameMeta;
    if (typeof req.pgn === 'string') {
      const p = parseGameInput(req.pgn);
      if (!p.ok) throw new Error(p.error);
      startFen = p.startFen;
      sans = p.sans;
      meta = { white: 'White', black: 'Black', mySide: null, startFen, headers: p.headers, ...req.meta } as GameMeta;
    } else if (typeof req.startFen === 'string' && Array.isArray(req.sans)) {
      startFen = req.startFen;
      sans = req.sans.map(String);
      meta = { white: 'White', black: 'Black', mySide: null, startFen, headers: {}, ...req.meta } as GameMeta;
    } else {
      throw new Error('Send pgn, or startFen and sans');
    }
    if (sans.length > 600) throw new Error('Game is too long');
    // validate by replaying
    const g = new Chess(startFen);
    const ucis: string[] = [];
    for (const san of sans) {
      const m = g.move(san);
      ucis.push(m.from + m.to + (m.promotion ?? ''));
    }
    const settings = sanitizeSettings(req.settings);
    const id = await hashGame(startFen, ucis, settings);

    const existing = this.entries.get(id);
    if (existing && existing.status !== 'error') return id;
    if (this.readDisk(id)) return id;
    if (this.queue.length >= (this.opts.maxQueued ?? 20)) throw new Error('Too many queued reviews');

    const entry: Entry = {
      id,
      status: 'queued',
      done: 0,
      total: sans.length + 1,
      events: [],
      subs: new Set(),
      run: async () => undefined,
    };
    entry.run = () => this.execute(entry, { startFen, sans, meta }, settings);
    this.entries.set(id, entry);
    this.queue.push(entry);
    void this.pump();
    return id;
  }

  private emit(e: Entry, event: string, data: unknown, keep = false) {
    const s = JSON.stringify(data);
    if (keep) e.events.push(s);
    for (const sub of e.subs) sub(event, s);
  }

  private async execute(e: Entry, input: { startFen: string; sans: string[]; meta: GameMeta }, settings: EngineSettings) {
    e.status = 'running';
    try {
      this.pool ??= await this.opts.createPool(settings);
      const { promise } = reviewGame(input, settings, this.pool, (p: ReviewProgress) => {
        e.done = p.done;
        e.total = p.total;
        this.emit(e, 'progress', p, true);
      });
      const review = await promise;
      this.persist(review);
      try {
        this.opts.onSaved?.(review);
      } catch (err) {
        console.error('history save failed', err);
      }
      e.result = review;
      e.status = 'done';
      e.events = [];
      this.emit(e, 'result', review);
    } catch (err) {
      e.status = 'error';
      e.error = err instanceof Error ? err.message : String(err);
      // a crashed engine must not be reused
      this.killPool();
      this.emit(e, 'error', { message: e.error });
    }
    for (const sub of e.subs) sub('end', '{}');
    e.subs.clear();
  }

  private persist(r: GameReview) {
    const tmp = this.file(r.id) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(r));
    fs.renameSync(tmp, this.file(r.id));
  }

  private async pump() {
    if (this.busy) return;
    this.busy = true;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    try {
      for (let e = this.queue.shift(); e; e = this.queue.shift()) await e.run();
    } finally {
      this.busy = false;
      this.idleTimer = setTimeout(() => this.killPool(), this.opts.idleMs);
      this.idleTimer.unref?.();
    }
  }

  private killPool() {
    this.pool?.terminate();
    this.pool = null;
  }

  shutdown() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.killPool();
  }

  /** Status snapshot, or null for an unknown id. */
  get(id: string): { id: string; status: ReviewStatus; done: number; total: number; result?: GameReview; error?: string } | null {
    if (!ID_RE.test(id)) return null;
    const e = this.entries.get(id);
    if (e) return { id, status: e.status, done: e.done, total: e.total, result: e.result, error: e.error };
    const r = this.readDisk(id);
    return r ? { id, status: 'done', done: r.positions.length, total: r.positions.length, result: r } : null;
  }

  /**
   * Subscribe to a review: replays earlier progress, then live events. `send` gets (event, json).
   * Returns an unsubscribe function, or null for an unknown id. Event 'end' closes the stream.
   */
  subscribe(id: string, send: (event: string, data: string) => void): (() => void) | null {
    const snap = this.get(id);
    if (!snap) return null;
    const e = this.entries.get(id);
    send('status', JSON.stringify({ status: snap.status, done: snap.done, total: snap.total }));
    if (snap.status === 'done') {
      send('result', JSON.stringify(snap.result));
      send('end', '{}');
      return () => undefined;
    }
    if (snap.status === 'error') {
      send('error', JSON.stringify({ message: snap.error }));
      send('end', '{}');
      return () => undefined;
    }
    for (const ev of e!.events) send('progress', ev);
    e!.subs.add(send);
    return () => e!.subs.delete(send);
  }
}
