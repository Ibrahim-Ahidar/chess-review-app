import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { createApp } from '../server/app';
import { createAuth, type AuthEnv } from '../server/auth';
import { attachLiveEngine } from '../server/live';
import { HistoryStore } from '../server/history';
import { ReviewManager } from '../server/manager';

const SECRET = 'x'.repeat(40);
const GOOD: AuthEnv = {
  NODE_ENV: 'production',
  GITHUB_CLIENT_ID: 'cid',
  GITHUB_CLIENT_SECRET: 'csecret',
  ALLOWED_GITHUB_USERS: 'Alice, bob',
  SESSION_SECRET: SECRET,
  PUBLIC_URL: 'https://chess.example.com',
};

function sign(data: string, secret = SECRET) {
  return `${data}.${crypto.createHmac('sha256', secret).update(data).digest('base64url')}`;
}
function session(login: string, exp = Date.now() + 60_000, secret = SECRET) {
  return `session=${sign(Buffer.from(JSON.stringify({ login, exp })).toString('base64url'), secret)}`;
}

let dir: string;
let store: HistoryStore;
let server: http.Server;
let base: string;

async function start(env: AuthEnv) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-'));
  const manager = new ReviewManager({ dataDir: dir, idleMs: 1000, createPool: async () => { throw new Error('no engine'); } });
  const auth = createAuth(env);
  store = new HistoryStore(dir);
  server = createApp(manager, dir, store, auth);
  attachLiveEngine(server, { idleMs: 1000, authorize: (r) => auth.authorizeUpgrade(r), createEngine: async () => { throw new Error('no engine'); } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const get = (p: string, cookie?: string) => fetch(base + p, { redirect: 'manual', headers: cookie ? { cookie } : {} });

function upgrade(cookie?: string): Promise<'open' | 'rejected'> {
  return new Promise((resolve) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/api/engine', { headers: cookie ? { cookie } : {} });
    ws.on('open', () => { ws.close(); resolve('open'); });
    ws.on('error', () => resolve('rejected'));
  });
}

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await new Promise((r) => server.close(r));
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('auth on', () => {
  beforeEach(() => start(GOOD));

  it('redirects unauthenticated pages to login, 401s the API, keeps health open', async () => {
    const r = await get('/');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/auth/login');
    expect((await get('/api/history')).status).toBe(401);
    expect((await get('/api/health')).status).toBe(200);
    expect((await get('/auth/me')).status).toBe(401);
  });

  it('login redirects to GitHub with a signed state cookie', async () => {
    const r = await get('/auth/login');
    expect(r.status).toBe(302);
    const loc = new URL(r.headers.get('location')!);
    expect(loc.origin + loc.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(loc.searchParams.get('redirect_uri')).toBe('https://chess.example.com/auth/callback');
    expect(loc.searchParams.get('state')).toMatch(/^[0-9a-f]{64}$/);
    const c = r.headers.get('set-cookie')!;
    expect(c).toMatch(/oauth_state=.*HttpOnly.*Secure.*SameSite=Lax.*Max-Age=600.*Path=\/auth/);
  });

  it('rejects WebSocket upgrades without a valid session', async () => {
    expect(await upgrade()).toBe('rejected');
    expect(await upgrade(session('alice', Date.now() - 1))).toBe('rejected');
  });

  it('accepts a valid signed cookie', async () => {
    const c = session('alice');
    expect((await get('/api/history', c)).status).toBe(200);
    const me = await get('/auth/me', c);
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ login: 'alice' });
    expect(await upgrade(c)).toBe('open');
  });

  it('rejects tampered, wrongly signed and expired cookies', async () => {
    const good = session('alice');
    const tampered = good.replace(/^session=[^.]+/, 'session=' + Buffer.from(JSON.stringify({ login: 'mallory', exp: Date.now() + 60_000 })).toString('base64url'));
    expect((await get('/api/history', tampered)).status).toBe(401);
    expect((await get('/api/history', session('alice', Date.now() + 60_000, 'y'.repeat(40)))).status).toBe(401);
    expect((await get('/api/history', session('alice', Date.now() - 1000))).status).toBe(401);
  });

  it('callback with wrong or missing state gives 400', async () => {
    const login = await get('/auth/login');
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    expect((await get('/auth/callback?code=c&state=nope', cookie)).status).toBe(400);
    expect((await get('/auth/callback?code=c&state=abc')).status).toBe(400);
  });

  async function callback(user: string) {
    const login = await get('/auth/login');
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const state = new URL(login.headers.get('location')!).searchParams.get('state')!;
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string | URL | Request, init?: RequestInit) => {
      const url = String(u);
      if (url.startsWith('https://github.com/login/oauth/access_token')) return Response.json({ access_token: 'tok' });
      if (url === 'https://api.github.com/user') return Response.json({ login: user });
      return real(u, init);
    });
    return get(`/auth/callback?code=c&state=${state}`, cookie);
  }

  it('callback for a non-allowlisted user gives 403 and no session', async () => {
    const r = await callback('mallory');
    expect(r.status).toBe(403);
    expect(r.headers.get('set-cookie') ?? '').not.toContain('session=ey');
  });

  it('callback for an allowlisted user (case-insensitive) sets a working session cookie', async () => {
    const r = await callback('ALICE');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/');
    const cookies = r.headers.getSetCookie();
    const s = cookies.find((c) => c.startsWith('session='))!;
    expect(s).toMatch(/HttpOnly.*Secure.*SameSite=Lax.*Max-Age=2592000.*Path=\//);
    expect((await get('/api/history', s.split(';')[0])).status).toBe(200);
  });

  it('logout clears the cookie and lands on a page without redirecting to login', async () => {
    const r = await get('/auth/logout', session('alice'));
    expect(r.status).toBe(302);
    expect(r.headers.get('set-cookie')).toContain('Max-Age=0');
    const page = await get(r.headers.get('location')!);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('/auth/login');
  });
});

describe('production without config', () => {
  it('fails closed with 503 except health, and refuses upgrades', async () => {
    await start({ NODE_ENV: 'production' });
    const r = await get('/');
    expect(r.status).toBe(503);
    expect(await r.text()).toContain('Login not configured');
    expect((await get('/api/history')).status).toBe(503);
    expect((await get('/auth/login')).status).toBe(503);
    expect((await get('/api/health')).status).toBe(200);
    expect(await upgrade(session('alice'))).toBe('rejected');
  });

  it('refuses AUTH_MODE=off in production', async () => {
    await start({ ...GOOD, AUTH_MODE: 'off' });
    expect((await get('/api/history', session('alice'))).status).toBe(503);
  });
});

describe('dev (auth off)', () => {
  it('behaves as before', async () => {
    await start({ NODE_ENV: 'development' });
    expect((await get('/api/history')).status).toBe(200);
    expect((await get('/auth/me')).status).not.toBe(401);
    expect(await upgrade()).toBe('open');
  });
});
