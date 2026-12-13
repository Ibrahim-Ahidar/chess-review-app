import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { ReviewManager, ReviewRequest } from './manager';
import { HistoryStore } from './history';
import { createAuth, type Auth } from './auth';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.nnue': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
};

function json(res: http.ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req: http.IncomingMessage, limit = 1_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** index.html with every <staticDir>/icons/*.svg inlined as window.__ICONS data URIs. Null when there are no icons. */
const htmlCache = new Map<string, string>();
export function indexHtmlWithIcons(staticDir: string): string | null {
  const cached = htmlCache.get(staticDir);
  if (cached !== undefined) return cached;
  const indexFile = path.join(staticDir, 'index.html');
  if (!fs.existsSync(indexFile)) return null;
  let html = fs.readFileSync(indexFile, 'utf8');
  const iconsDir = path.join(staticDir, 'icons');
  const map: Record<string, string> = {};
  try {
    for (const f of fs.readdirSync(iconsDir)) {
      if (!f.endsWith('.svg')) continue;
      map[f] = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(iconsDir, f)).toString('base64');
    }
  } catch {
    // icons folder missing: fine
  }
  if (Object.keys(map).length) {
    const tag = `<script>window.__ICONS=${JSON.stringify(map).replace(/</g, '\\u003c')}</script>`;
    html = html.includes('</head>') ? html.replace('</head>', () => tag + '</head>') : tag + html;
  }
  htmlCache.set(staticDir, html);
  return html;
}

function serveStatic(staticDir: string, urlPath: string, res: http.ServerResponse) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  let file = path.join(staticDir, path.normalize(rel));
  if (!file.startsWith(path.resolve(staticDir))) file = path.join(staticDir, 'index.html');
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    // SPA fallback, but real missing assets stay 404
    if (path.extname(rel)) {
      res.writeHead(404).end('Not found');
      return;
    }
    file = path.join(staticDir, 'index.html');
    if (!fs.existsSync(file)) {
      res.writeHead(404).end('Frontend not built');
      return;
    }
  }
  if (path.basename(file) === 'index.html' && path.dirname(file) === path.resolve(staticDir)) {
    const html = indexHtmlWithIcons(path.resolve(staticDir));
    if (html !== null) {
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
      res.end(html);
      return;
    }
  }
  const ext = path.extname(file);
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

export function createApp(manager: ReviewManager, staticDir: string, history?: HistoryStore, auth: Auth = createAuth()): http.Server {
  const server = http.createServer(async (req, res) => {
    // Needed by the browser (WASM) engine, which uses SharedArrayBuffer.
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    const url = new URL(req.url ?? '/', 'http://x');
    const p = url.pathname;
    try {
      if (await auth.handle(req, res)) return;
      if (p === '/api/health' && req.method === 'GET') {
        return json(res, 200, { ok: true, engineRunning: manager.engineRunning });
      }
      if (p.startsWith('/api/history')) {
        if (!history) return json(res, 503, { error: 'History unavailable' });
        const readJson = async (limit: number): Promise<unknown> => {
          try {
            return JSON.parse(await readBody(req, limit));
          } catch {
            return undefined;
          }
        };
        if (p === '/api/history' && req.method === 'GET') return json(res, 200, history.list());
        if (p === '/api/history/import' && req.method === 'POST') {
          const body = await readJson(200_000_000);
          if (!Array.isArray(body) || !body.every((r) => HistoryStore.valid(r))) return json(res, 400, { error: 'Expected an array of reviews' });
          return json(res, 200, history.import(body));
        }
        const hm = /^\/api\/history\/([^/]+)$/.exec(p);
        if (hm) {
          const id = decodeURIComponent(hm[1]);
          if (req.method === 'GET') {
            const r = history.get(id);
            return r ? json(res, 200, r) : json(res, 404, { error: 'Unknown review' });
          }
          if (req.method === 'PUT') {
            const body = await readJson(50_000_000);
            if (!HistoryStore.valid(body) || body.id !== id) return json(res, 400, { error: 'Invalid review' });
            history.put(body);
            return json(res, 200, { ok: true });
          }
          if (req.method === 'DELETE') {
            history.delete(id);
            return json(res, 200, { ok: true });
          }
        }
        return json(res, 404, { error: 'Not found' });
      }
      if (p === '/api/reviews' && req.method === 'POST') {
        let body: ReviewRequest;
        try {
          body = JSON.parse(await readBody(req)) as ReviewRequest;
        } catch {
          return json(res, 400, { error: 'Invalid JSON body' });
        }
        try {
          return json(res, 200, { id: await manager.submit(body) });
        } catch (e) {
          return json(res, 400, { error: e instanceof Error ? e.message : String(e) });
        }
      }
      const m = /^\/api\/reviews\/([^/]+)(\/events)?$/.exec(p);
      if (m && req.method === 'GET') {
        if (!m[2]) {
          const snap = manager.get(m[1]);
          return snap ? json(res, 200, snap) : json(res, 404, { error: 'Unknown review' });
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        let hb: ReturnType<typeof setInterval> | undefined;
        const unsub = manager.subscribe(m[1], (event, data) => {
          if (event === 'end') {
            if (hb) clearInterval(hb);
            res.end();
          } else res.write(`event: ${event}\ndata: ${data}\n\n`);
        });
        if (!unsub) {
          res.end(`event: error\ndata: ${JSON.stringify({ message: 'Unknown review' })}\n\n`);
          return;
        }
        hb = setInterval(() => res.write(': ping\n\n'), 15000);
        // Client disconnects never cancel the review.
        req.on('close', () => {
          if (hb) clearInterval(hb);
          unsub();
        });
        return;
      }
      if (p.startsWith('/api/')) return json(res, 404, { error: 'Not found' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
      serveStatic(staticDir, p, res);
    } catch (e) {
      if (!res.headersSent) json(res, 500, { error: e instanceof Error ? e.message : String(e) });
      else res.end();
    }
  });
  return server;
}
