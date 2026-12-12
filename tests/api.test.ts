import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { Chess } from 'chess.js';
import { createApp } from '../server/app';
import { ReviewManager, type EnginePool } from '../server/manager';
import type { AnalysisEngine, GameReview, PositionAnalysis } from '../src/types';

class FakeEngine implements AnalysisEngine {
  analyze(fen: string, _opts?: unknown) {
    const g = new Chess(fen);
    const m = g.moves({ verbose: true })[0];
    const uci = m ? m.from + m.to : '';
    const a: PositionAnalysis = {
      fen,
      depth: 10,
      bestMove: uci || null,
      lines: [{ multipv: 1, depth: 10, score: { type: 'cp', value: 20 }, uci: uci ? [uci] : [], san: m ? [m.san] : [] }],
    };
    return { promise: new Promise<PositionAnalysis>((r) => setTimeout(() => r(a), 1)), cancel: () => undefined };
  }
}

const PGN = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6';
let dir: string;
let server: http.Server;
let base: string;
let manager: ReviewManager;
let pools = 0;
let killed = 0;

function start(idleMs = 60_000) {
  manager = new ReviewManager({
    dataDir: dir,
    idleMs,
    createPool: async () => {
      pools++;
      const lanes = [new FakeEngine(), new FakeEngine()];
      const pool: EnginePool = { lanes, analyze: (f, o) => lanes[0].analyze(f, o), terminate: () => void killed++ };
      return pool;
    },
  });
  server = createApp(manager, dir);
  return new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    }),
  );
}

const post = (body: unknown) =>
  fetch(`${base}/api/reviews`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

async function waitDone(id: string): Promise<GameReview> {
  for (let i = 0; i < 200; i++) {
    const s = (await (await fetch(`${base}/api/reviews/${id}`)).json()) as { status: string; result?: GameReview };
    if (s.status === 'done') return s.result!;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('timeout');
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-api-'));
  pools = 0;
  killed = 0;
});
afterEach(async () => {
  manager.shutdown();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('review API', () => {
  it('reports health', async () => {
    await start();
    const r = await (await fetch(`${base}/api/health`)).json();
    expect(r).toMatchObject({ ok: true });
  });

  it('rejects bad input', async () => {
    await start();
    expect((await post({ pgn: 'not a game at all' })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    expect((await fetch(`${base}/api/reviews/nope`)).status).toBe(404);
  });

  it('runs a review, streams SSE progress and result, and persists it', async () => {
    await start();
    const { id } = (await (await post({ pgn: PGN, settings: { depth: 8 } })).json()) as { id: string };
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    const res = await fetch(`${base}/api/reviews/${id}/events`);
    const text = await res.text(); // stream ends after the result
    expect(text).toContain('event: progress');
    expect(text).toContain('event: result');
    const progress = [...text.matchAll(/event: progress\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
    expect(progress.length).toBe(7);
    expect(progress.at(-1)).toMatchObject({ done: 7, total: 7 });

    const result = await waitDone(id);
    expect(result.moves).toHaveLength(6);
    expect(result.summary.accuracy.w).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(dir, `${id}.json`))).toBe(true);

    // same game again: same id, no second engine start
    const again = (await (await post({ pgn: PGN, settings: { depth: 8 } })).json()) as { id: string };
    expect(again.id).toBe(id);
    expect(pools).toBe(1);
  });

  it('accepts startFen + sans and serves finished reviews after a restart', async () => {
    await start();
    const g = new Chess();
    const sans = ['e4', 'e5', 'Nf3'];
    const { id } = (await (await post({ startFen: g.fen(), sans, settings: { depth: 6 } })).json()) as { id: string };
    await waitDone(id);
    manager.shutdown();
    await new Promise((r) => server.close(r));
    await start();
    const snap = (await (await fetch(`${base}/api/reviews/${id}`)).json()) as { status: string; result: GameReview };
    expect(snap.status).toBe('done');
    expect(snap.result.sans).toEqual(sans);
    const sse = await (await fetch(`${base}/api/reviews/${id}/events`)).text();
    expect(sse).toContain('event: result');
  });

  it('keeps running when the client disconnects, then kills idle engines', async () => {
    await start(50);
    const { id } = (await (await post({ pgn: PGN, settings: { depth: 8 } })).json()) as { id: string };
    const ac = new AbortController();
    const res = await fetch(`${base}/api/reviews/${id}/events`, { signal: ac.signal });
    await res.body!.getReader().read();
    ac.abort();
    await waitDone(id);
    expect(manager.engineRunning).toBe(true);
    await new Promise((r) => setTimeout(r, 150));
    expect(manager.engineRunning).toBe(false);
    expect(killed).toBe(1);
  });
});
