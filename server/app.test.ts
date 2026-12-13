import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from './app';
import type { ReviewManager } from './manager';

function get(server: http.Server, p: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const port = (server.address() as AddressInfo).port;
    http.get({ port, path: p }, (r) => {
      let b = '';
      r.on('data', (c) => (b += c));
      r.on('end', () => resolve({ status: r.statusCode ?? 0, body: b }));
    }).on('error', reject);
  });
}

async function serve(dir: string) {
  const server = createApp({} as ReviewManager, dir);
  await new Promise<void>((r) => server.listen(0, r));
  return server;
}

describe('index.html icon inlining', () => {
  it('injects window.__ICONS with data URIs', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
    fs.mkdirSync(path.join(dir, 'icons'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<html><head></head><body></body></html>');
    fs.writeFileSync(path.join(dir, 'icons', 'best.svg'), '<svg/>');
    const server = await serve(dir);
    try {
      const r = await get(server, '/');
      expect(r.status).toBe(200);
      expect(r.body).toContain('window.__ICONS=');
      expect(r.body).toContain('"best.svg":"data:image/svg+xml;base64,' + Buffer.from('<svg/>').toString('base64'));
    } finally {
      server.close();
    }
  });

  it('injects nothing without an icons folder', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noicons-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<html><head></head></html>');
    const server = await serve(dir);
    try {
      expect((await get(server, '/')).body).not.toContain('__ICONS');
    } finally {
      server.close();
    }
  });
});
