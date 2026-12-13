import type http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { AnalyzeOptions, PositionAnalysis } from '../src/types';

export type UciOptions = Record<string, string | number | boolean>;

/** What the live endpoint needs from an engine (NativeEngine implements it). */
export interface LiveEngine {
  analyze(
    fen: string,
    opts: AnalyzeOptions & { infinite?: boolean },
    onInfo?: (a: PositionAnalysis) => void,
  ): { promise: Promise<PositionAnalysis>; cancel: () => void };
  bestMove(fen: string, uciOptions: UciOptions, movetime: number): { promise: Promise<string | null>; cancel: () => void };
  terminate(): void;
}

export interface LiveOptions {
  createEngine: () => Promise<LiveEngine>;
  idleMs: number;
  /** Max engines running at once across all sockets. */
  maxEngines?: number;
  path?: string;
  /** Return false to refuse the upgrade with 401. */
  authorize?: (req: http.IncomingMessage) => boolean;
}

interface ClientMsg {
  type: string;
  id?: number;
  fen?: string;
  opts?: AnalyzeOptions & { infinite?: boolean };
  uciOptions?: UciOptions;
  movetime?: number;
}

const INFO_INTERVAL_MS = 100;

/** WebSocket endpoint /api/engine: one lazily started native engine per connection. */
export function attachLiveEngine(server: http.Server, o: LiveOptions) {
  const path = o.path ?? '/api/engine';
  const max = o.maxEngines ?? 2;
  const wss = new WebSocketServer({ noServer: true });
  let running = 0;

  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== path) return; // not ours
    if (o.authorize && !o.authorize(req)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => handle(ws));
  });

  function handle(ws: WebSocket) {
    let engine: Promise<LiveEngine> | null = null;
    let current: { id: number; cancel: () => void; cancelled: boolean } | null = null;
    let idle: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const send = (m: object) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
    };

    const killEngine = () => {
      if (!engine) return;
      const e = engine;
      engine = null;
      running--;
      e.then((x) => x.terminate()).catch(() => undefined);
    };
    const armIdle = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        if (!current) killEngine();
      }, o.idleMs);
    };

    function getEngine(): Promise<LiveEngine> | null {
      if (engine) return engine;
      if (running >= max) return null;
      running++;
      engine = o.createEngine();
      engine.catch(() => {
        engine = null;
        running--;
      });
      return engine;
    }

    function stopCurrent() {
      if (!current) return;
      const c = current;
      c.cancelled = true;
      c.cancel();
      send({ type: 'cancelled', id: c.id });
      current = null;
    }

    async function start(id: number, kind: 'analyze' | 'bestmove', msg: ClientMsg) {
      stopCurrent();
      clearTimeout(idle);
      const p = getEngine();
      if (!p) return send({ type: 'error', id, message: 'Engine server busy' });
      const job = { id, cancel: () => undefined as void, cancelled: false };
      current = job;
      try {
        const e = await p;
        if (closed || job.cancelled) return;
        const fen = String(msg.fen);
        if (kind === 'analyze') {
          let last = 0;
          let pending: ReturnType<typeof setTimeout> | undefined;
          let latest: PositionAnalysis | null = null;
          const flush = () => {
            pending = undefined;
            last = Date.now();
            if (latest && !job.cancelled) send({ type: 'info', id, analysis: latest });
          };
          const h = e.analyze(fen, msg.opts ?? {}, (a) => {
            latest = a;
            const wait = INFO_INTERVAL_MS - (Date.now() - last);
            if (wait <= 0) flush();
            else if (!pending) pending = setTimeout(flush, wait);
          });
          job.cancel = h.cancel;
          const analysis = await h.promise;
          clearTimeout(pending);
          if (!job.cancelled) send({ type: 'result', id, analysis });
        } else {
          const h = e.bestMove(fen, msg.uciOptions ?? {}, msg.movetime ?? 1000);
          job.cancel = h.cancel;
          const move = await h.promise;
          if (!job.cancelled) send({ type: 'bestmove', id, move });
        }
      } catch (err) {
        if (!job.cancelled) send({ type: 'error', id, message: err instanceof Error ? err.message : String(err) });
      } finally {
        if (current === job) current = null;
        if (!closed) armIdle();
      }
    }

    ws.on('message', (data) => {
      let m: ClientMsg;
      try {
        m = JSON.parse(String(data)) as ClientMsg;
      } catch {
        return send({ type: 'error', message: 'Invalid JSON' });
      }
      if (m.type === 'cancel') {
        if (current && current.id === m.id) {
          stopCurrent();
          armIdle();
        }
        return;
      }
      if ((m.type === 'analyze' || m.type === 'bestmove') && typeof m.id === 'number' && typeof m.fen === 'string') {
        void start(m.id, m.type, m);
      } else send({ type: 'error', id: m.id, message: 'Bad request' });
    });
    ws.on('close', () => {
      closed = true;
      clearTimeout(idle);
      current?.cancel();
      current = null;
      killEngine();
    });
    ws.on('error', () => ws.terminate());
  }

  return {
    close() {
      for (const c of wss.clients) c.terminate();
      wss.close();
    },
    get engines() {
      return running;
    },
  };
}
