import { afterEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { attachLiveEngine, type LiveEngine } from '../server/live';
import type { PositionAnalysis } from '../src/types';

const analysis = (fen: string, depth: number, best: string | null = 'e2e4'): PositionAnalysis => ({
  fen,
  depth,
  bestMove: best,
  lines: [{ multipv: 1, depth, score: { type: 'cp', value: 10 }, uci: ['e2e4'], san: ['e4'] }],
});

class FakeEngine implements LiveEngine {
  terminated = false;
  log: string[] = [];
  analyze(fen: string, opts: { infinite?: boolean; depth?: number }, onInfo?: (a: PositionAnalysis) => void) {
    this.log.push(opts.infinite ? 'infinite' : 'analyze');
    let finish!: (a: PositionAnalysis) => void;
    const promise = new Promise<PositionAnalysis>((r) => (finish = r));
    let t: ReturnType<typeof setTimeout> | undefined;
    if (!opts.infinite) t = setTimeout(() => finish(analysis(fen, 12)), 40);
    setTimeout(() => onInfo?.(analysis(fen, 5)), 5);
    return {
      promise,
      cancel: () => {
        clearTimeout(t);
        this.log.push('stop');
        finish(analysis(fen, 3));
      },
    };
  }
  bestMove(_fen: string, uci: Record<string, string | number | boolean>, movetime: number) {
    this.log.push(`bestmove ${JSON.stringify(uci)} ${movetime}`);
    return { promise: Promise.resolve<string | null>('g1f3'), cancel: () => undefined };
  }
  terminate() {
    this.terminated = true;
  }
}

let server: http.Server;
let live: ReturnType<typeof attachLiveEngine>;
let engines: FakeEngine[];
const sockets: WebSocket[] = [];

async function setup(idleMs = 60_000, maxEngines = 2) {
  engines = [];
  server = http.createServer();
  live = attachLiveEngine(server, {
    idleMs,
    maxEngines,
    createEngine: async () => {
      const e = new FakeEngine();
      engines.push(e);
      return e;
    },
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
}

function connect(): Promise<{ ws: WebSocket; next: (type?: string) => Promise<Record<string, unknown>> }> {
  const port = (server.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/engine`);
  sockets.push(ws);
  const queue: Record<string, unknown>[] = [];
  const waiters: Array<() => void> = [];
  ws.on('message', (d) => {
    queue.push(JSON.parse(String(d)));
    waiters.splice(0).forEach((w) => w());
  });
  const next = async (type?: string) => {
    for (;;) {
      const i = queue.findIndex((m) => !type || m.type === type);
      if (i >= 0) return queue.splice(i, 1)[0];
      await new Promise<void>((r) => waiters.push(r));
    }
  };
  return new Promise((res, rej) => {
    ws.on('open', () => res({ ws, next }));
    ws.on('error', rej);
  });
}

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(async () => {
  sockets.splice(0).forEach((s) => s.terminate());
  live.close();
  await new Promise((r) => server.close(r));
});

describe('live engine websocket', () => {
  it('streams info then a result', async () => {
    await setup();
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: 'analyze', id: 1, fen: FEN, opts: { depth: 12 } }));
    const info = await next('info');
    expect(info.id).toBe(1);
    expect((info.analysis as PositionAnalysis).depth).toBe(5);
    const res = await next('result');
    expect(res.id).toBe(1);
    expect((res.analysis as PositionAnalysis).depth).toBe(12);
  });

  it('cancel stops the search', async () => {
    await setup();
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: 'analyze', id: 7, fen: FEN, opts: { infinite: true } }));
    await next('info');
    ws.send(JSON.stringify({ type: 'cancel', id: 7 }));
    expect((await next('cancelled')).id).toBe(7);
    expect(engines[0].log).toContain('stop');
  });

  it('a new analyze cancels the previous one', async () => {
    await setup();
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: 'analyze', id: 1, fen: FEN, opts: { infinite: true } }));
    await next('info');
    ws.send(JSON.stringify({ type: 'analyze', id: 2, fen: FEN, opts: { depth: 12 } }));
    expect((await next('cancelled')).id).toBe(1);
    expect((await next('result')).id).toBe(2);
    expect(engines).toHaveLength(1);
  });

  it('answers bestmove with the uci options', async () => {
    await setup();
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: 'bestmove', id: 3, fen: FEN, uciOptions: { 'Skill Level': 5 }, movetime: 500 }));
    const m = await next('bestmove');
    expect(m).toMatchObject({ id: 3, move: 'g1f3' });
    expect(engines[0].log[0]).toBe('bestmove {"Skill Level":5} 500');
  });

  it('kills the engine when the socket closes', async () => {
    await setup();
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: 'analyze', id: 1, fen: FEN, opts: { depth: 12 } }));
    await next('result');
    ws.close();
    for (let i = 0; i < 50 && !engines[0].terminated; i++) await sleep(10);
    expect(engines[0].terminated).toBe(true);
    expect(live.engines).toBe(0);
  });

  it('kills an idle engine and restarts it lazily', async () => {
    await setup(60);
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: 'analyze', id: 1, fen: FEN, opts: { depth: 12 } }));
    await next('result');
    await sleep(150);
    expect(engines[0].terminated).toBe(true);
    ws.send(JSON.stringify({ type: 'analyze', id: 2, fen: FEN, opts: { depth: 12 } }));
    expect((await next('result')).id).toBe(2);
    expect(engines).toHaveLength(2);
  });

  it('limits the number of live engines', async () => {
    await setup(60_000, 1);
    const a = await connect();
    a.ws.send(JSON.stringify({ type: 'analyze', id: 1, fen: FEN, opts: { depth: 12 } }));
    await a.next('result');
    const b = await connect();
    b.ws.send(JSON.stringify({ type: 'analyze', id: 1, fen: FEN, opts: { depth: 12 } }));
    expect((await b.next('error')).message).toMatch(/busy/);
  });
});
