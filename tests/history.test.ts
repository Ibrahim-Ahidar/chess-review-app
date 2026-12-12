import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../server/app';
import { HistoryStore } from '../server/history';
import { ReviewManager } from '../server/manager';
import type { GameReview } from '../src/types';

const review = (id: string, createdAt: number, white = 'W'): GameReview =>
  ({
    id,
    meta: { white, black: 'B', mySide: 'w', startFen: 'x', headers: {} },
    sans: ['e4', 'e5'],
    moves: [],
    positions: [],
    summary: { accuracy: { w: 90, b: 80 }, opening: { eco: 'C20', name: 'King Pawn' } },
    settings: {},
    createdAt,
  }) as unknown as GameReview;

let dir: string;
let store: HistoryStore;
let server: http.Server;
let base: string;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-'));
  store = new HistoryStore(dir);
  const manager = new ReviewManager({ dataDir: dir, idleMs: 1000, createPool: async () => { throw new Error('unused'); } });
  server = createApp(manager, dir, store);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => {
  server.close();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const send = (m: string, p: string, body?: unknown) =>
  fetch(base + p, { method: m, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

describe('history API', () => {
  it('saves, lists newest first, gets and deletes', async () => {
    expect((await send('PUT', '/api/history/a', review('a', 1))).status).toBe(200);
    expect((await send('PUT', '/api/history/b', review('b', 2))).status).toBe(200);
    const list = (await (await send('GET', '/api/history')).json()) as { id: string; accuracy: unknown; opening: string }[];
    expect(list.map((i) => i.id)).toEqual(['b', 'a']);
    expect(list[0].opening).toBe('King Pawn');
    expect(((await (await send('GET', '/api/history/a')).json()) as GameReview).meta.white).toBe('W');
    expect((await send('GET', '/api/history/zzz')).status).toBe(404);
    await send('DELETE', '/api/history/a');
    expect((await send('GET', '/api/history/a')).status).toBe(404);
  });

  it('PUT is an upsert and rejects an id mismatch', async () => {
    await send('PUT', '/api/history/a', review('a', 1, 'First'));
    await send('PUT', '/api/history/a', review('a', 1, 'Second'));
    const list = (await (await send('GET', '/api/history')).json()) as { white: string }[];
    expect(list).toHaveLength(1);
    expect(list[0].white).toBe('Second');
    expect((await send('PUT', '/api/history/a', review('b', 1))).status).toBe(400);
  });

  it('import twice gives no duplicates and keeps existing entries', async () => {
    await send('PUT', '/api/history/a', review('a', 1, 'Server'));
    const batch = [review('a', 1, 'Browser'), review('b', 2), review('c', 3)];
    expect(await (await send('POST', '/api/history/import', batch)).json()).toEqual({ imported: 2, skipped: 1 });
    expect(await (await send('POST', '/api/history/import', batch)).json()).toEqual({ imported: 0, skipped: 3 });
    expect(((await (await send('GET', '/api/history')).json()) as unknown[]).length).toBe(3);
    expect(((await (await send('GET', '/api/history/a')).json()) as GameReview).meta.white).toBe('Server');
    expect((await send('POST', '/api/history/import', { nope: 1 })).status).toBe(400);
  });

  it('persists after closing and reopening the database', () => {
    store.put(review('a', 1));
    store.close();
    const again = new HistoryStore(dir);
    expect(again.list().map((i) => i.id)).toEqual(['a']);
    expect(again.get('a')?.sans).toEqual(['e4', 'e5']);
    again.close();
    store = new HistoryStore(dir);
  });
});
