import crypto from 'node:crypto';
import type http from 'node:http';

export type AuthEnv = Record<string, string | undefined>;

const SESSION_MS = 30 * 24 * 3600 * 1000;
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export interface Auth {
  mode: 'off' | 'github' | 'unconfigured';
  /** Handles /auth/*, health and the gate. Returns true when the response was written. */
  handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean>;
  /** True when a WebSocket upgrade may proceed. */
  authorizeUpgrade(req: http.IncomingMessage): boolean;
}

function parseCookies(h: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (h ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function page(res: http.ServerResponse, code: number, body: string, extra: Record<string, string | string[]> = {}) {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  res.end(`<!doctype html><meta charset="utf-8"><title>Chess review</title><body style="font:16px system-ui;margin:3rem">${body}</body>`);
}

export function createAuth(env: AuthEnv = process.env): Auth {
  const production = env.NODE_ENV === 'production';
  const requested = env.AUTH_MODE ?? (production ? 'github' : 'off');

  if (requested === 'off' && !production) {
    return { mode: 'off', handle: async () => false, authorizeUpgrade: () => true };
  }

  const clientId = env.GITHUB_CLIENT_ID;
  const clientSecret = env.GITHUB_CLIENT_SECRET;
  const secret = env.SESSION_SECRET;
  const publicUrl = (env.PUBLIC_URL ?? '').replace(/\/+$/, '');
  const allowed = new Set((env.ALLOWED_GITHUB_USERS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  const missing: string[] = [];
  if (requested !== 'github') missing.push('AUTH_MODE (must be github in production)');
  if (!clientId) missing.push('GITHUB_CLIENT_ID');
  if (!clientSecret) missing.push('GITHUB_CLIENT_SECRET');
  if (!secret || secret.length < 32) missing.push('SESSION_SECRET (>= 32 chars)');
  if (!publicUrl) missing.push('PUBLIC_URL');
  if (!allowed.size) missing.push('ALLOWED_GITHUB_USERS');

  if (missing.length) {
    console.error(`auth: NOT CONFIGURED, refusing all requests except /api/health. Missing: ${missing.join(', ')}. Run deploy/setup-auth.sh`);
    return {
      mode: 'unconfigured',
      authorizeUpgrade: () => false,
      async handle(req, res) {
        if (new URL(req.url ?? '/', 'http://x').pathname === '/api/health') return false;
        page(res, 503, 'Login not configured - run deploy/setup-auth.sh');
        return true;
      },
    };
  }
  console.log(`auth: GitHub login on, ${allowed.size} allowed user(s)`);

  const key = secret as string;
  const sign = (data: string) => crypto.createHmac('sha256', key).update(data).digest('base64url');
  const cookie = (name: string, value: string, maxAge: number, path: string) =>
    `${name}=${value}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}; Path=${path}`;
  const signed = (data: string) => `${data}.${sign(data)}`;

  function unsign(v: string | undefined): string | null {
    if (!v) return null;
    const i = v.lastIndexOf('.');
    if (i < 0) return null;
    const data = v.slice(0, i);
    return safeEq(v.slice(i + 1), sign(data)) ? data : null;
  }

  function sessionUser(req: http.IncomingMessage): string | null {
    const data = unsign(parseCookies(req.headers.cookie).session);
    if (!data) return null;
    try {
      const s = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as { login?: unknown; exp?: unknown };
      if (typeof s.login !== 'string' || typeof s.exp !== 'number' || s.exp < Date.now()) return null;
      return s.login;
    } catch {
      return null;
    }
  }

  return {
    mode: 'github',
    authorizeUpgrade: (req) => sessionUser(req) !== null,
    async handle(req, res) {
      const p = new URL(req.url ?? '/', 'http://x').pathname;
      if (p === '/api/health') return false;

      if (p === '/auth/login') {
        const state = crypto.randomBytes(32).toString('hex');
        const q = new URLSearchParams({ client_id: clientId as string, redirect_uri: `${publicUrl}/auth/callback`, state, allow_signup: 'false' });
        res.writeHead(302, {
          'Set-Cookie': cookie('oauth_state', signed(state), 600, '/auth'),
          Location: `https://github.com/login/oauth/authorize?${q}`,
        });
        res.end();
        return true;
      }
      if (p === '/auth/callback') {
        const url = new URL(req.url ?? '/', 'http://x');
        const state = url.searchParams.get('state');
        const code = url.searchParams.get('code');
        const expected = unsign(parseCookies(req.headers.cookie).oauth_state);
        if (!state || !expected || !safeEq(state, expected) || !code) {
          page(res, 400, 'Bad login request. <a href="/auth/login">Try again</a>');
          return true;
        }
        let login: string | undefined;
        try {
          const tr = await fetch('https://github.com/login/oauth/access_token', {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'chess-review-app' },
            body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: `${publicUrl}/auth/callback` }),
          });
          const token = ((await tr.json()) as { access_token?: string }).access_token;
          if (token) {
            const ur = await fetch('https://api.github.com/user', {
              headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'chess-review-app' },
            });
            login = ((await ur.json()) as { login?: string }).login;
          }
        } catch {
          login = undefined;
        }
        if (!login) {
          page(res, 502, 'GitHub login failed. <a href="/auth/login">Try again</a>');
          return true;
        }
        if (!allowed.has(login.toLowerCase())) {
          page(res, 403, 'Not allowed', { 'Set-Cookie': cookie('oauth_state', '', 0, '/auth') });
          return true;
        }
        const value = signed(b64(JSON.stringify({ login, exp: Date.now() + SESSION_MS })));
        res.writeHead(302, {
          'Set-Cookie': [cookie('session', value, SESSION_MS / 1000, '/'), cookie('oauth_state', '', 0, '/auth')],
          Location: '/',
        });
        res.end();
        return true;
      }
      if (p === '/auth/me') {
        const login = sessionUser(req);
        res.writeHead(login ? 200 : 401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(login ? { login } : { error: 'unauthorized' }));
        return true;
      }
      if (p === '/auth/logout') {
        res.writeHead(302, { 'Set-Cookie': cookie('session', '', 0, '/'), Location: '/auth/signed-out' });
        res.end();
        return true;
      }
      if (p === '/auth/signed-out') {
        page(res, 200, 'Signed out. <a href="/auth/login">Sign in</a>');
        return true;
      }
      if (sessionUser(req)) return false;
      if (p.startsWith('/api/')) {
        res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
      } else {
        res.writeHead(302, { Location: '/auth/login', 'Cache-Control': 'no-store' });
        res.end();
      }
      return true;
    },
  };
}
