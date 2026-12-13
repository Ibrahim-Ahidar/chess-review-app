import { getCurrentUser } from '../lib/auth';
import type { AnalyzeOptions, EngineSettings, LiveEngine, PositionAnalysis } from '../types';

type Uci = Record<string, string | number | boolean>;

interface Req {
  id: number;
  msg: Record<string, unknown>;
  onInfo?: (a: PositionAnalysis) => void;
  resolve: (v: never) => void;
  reject: (e: Error) => void;
  /** infinite searches are re-sent after a reconnect; everything else fails */
  resumable: boolean;
  stopped: boolean;
}

const url = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/engine`;

/** LiveEngine backed by the server's native Stockfish over WebSocket /api/engine, with auto-reconnect. */
export class ServerLiveEngine implements LiveEngine {
  private ws: WebSocket | null = null;
  private reqs = new Map<number, Req>();
  private nextId = 1;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(private makeSocket: () => WebSocket = () => new WebSocket(url())) {}

  private connect() {
    if (this.ws || this.disposed) return;
    const ws = this.makeSocket();
    this.ws = ws;
    let opened = false;
    ws.onopen = () => {
      opened = true;
      this.retry = 0;
      for (const r of this.reqs.values()) ws.send(JSON.stringify(r.msg));
    };
    ws.onmessage = (e) => this.onMessage(JSON.parse(String(e.data)) as Record<string, unknown>);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!opened) {
        // Never connected: maybe the session expired. Redirect to login instead of looping.
        void getCurrentUser(true).then((u) => {
          if (u === 'unauthorized') window.location.href = '/auth/login';
        });
      }
      for (const [id, r] of [...this.reqs]) {
        if (!r.resumable) {
          this.reqs.delete(id);
          r.reject(new Error('Engine server disconnected'));
        }
      }
      if (this.reqs.size && !this.disposed) {
        this.timer = setTimeout(() => this.connect(), Math.min(10000, 500 * 2 ** this.retry++));
      }
    };
    ws.onerror = () => ws.close();
  }

  private onMessage(m: Record<string, unknown>) {
    const id = m.id as number;
    const r = this.reqs.get(id);
    if (!r) return;
    switch (m.type) {
      case 'info':
        if (!r.stopped) r.onInfo?.(m.analysis as PositionAnalysis);
        break;
      case 'result':
      case 'bestmove':
        this.reqs.delete(id);
        (r.resolve as (v: unknown) => void)(m.type === 'result' ? m.analysis : m.move);
        break;
      case 'cancelled':
        this.reqs.delete(id);
        r.reject(new Error('cancelled'));
        break;
      case 'error':
        this.reqs.delete(id);
        r.reject(new Error(String(m.message ?? 'Engine error')));
        break;
    }
  }

  private request<T>(msg: Record<string, unknown>, onInfo?: (a: PositionAnalysis) => void, resumable = false) {
    const id = this.nextId++;
    let req!: Req;
    const promise = new Promise<T>((resolve, reject) => {
      req = { id, msg: { ...msg, id }, onInfo, resolve: resolve as (v: never) => void, reject, resumable, stopped: false };
    });
    this.reqs.set(id, req);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(req.msg));
    else this.connect();
    const cancel = () => {
      if (!this.reqs.has(id)) return;
      req.stopped = true;
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'cancel', id }));
      else {
        this.reqs.delete(id);
        req.reject(new Error('cancelled'));
      }
    };
    return { promise, cancel, req };
  }

  analyze(fen: string, opts: AnalyzeOptions, onInfo?: (a: PositionAnalysis) => void) {
    const { promise, cancel } = this.request<PositionAnalysis>({ type: 'analyze', fen, opts }, onInfo);
    return { promise, cancel };
  }

  bestMove(fen: string, uciOptions: Uci, movetime: number) {
    const { promise, cancel } = this.request<string | null>({ type: 'bestmove', fen, uciOptions, movetime });
    return { promise, cancel };
  }

  startInfinite(fen: string, multipv: number, onUpdate: (a: PositionAnalysis) => void): () => void {
    const { promise, cancel } = this.request<PositionAnalysis>({ type: 'analyze', fen, opts: { multipv, infinite: true } }, onUpdate, true);
    promise.catch(() => undefined);
    return cancel;
  }

  cancelAll() {
    for (const r of [...this.reqs.values()]) {
      r.stopped = true;
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'cancel', id: r.id }));
      else {
        this.reqs.delete(r.id);
        r.reject(new Error('cancelled'));
      }
    }
  }

  setOptions(_s: Partial<EngineSettings>) {
    /* thread and hash settings live on the server */
  }

  terminate() {
    this.disposed = true;
    clearTimeout(this.timer);
    for (const r of this.reqs.values()) r.reject(new Error('cancelled'));
    this.reqs.clear();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}
