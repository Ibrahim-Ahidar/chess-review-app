import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { GameReview } from '../src/types';

// createRequire keeps bundlers/vitest from mangling the node:-only builtin specifier.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

export interface HistoryItem {
  id: string;
  white: string;
  black: string;
  date: number;
  accuracy: { w: number; b: number };
  opening: string | null;
  plies: number;
  mySide: 'w' | 'b' | null;
}

function summarize(r: GameReview): HistoryItem {
  return {
    id: r.id,
    white: r.meta.white,
    black: r.meta.black,
    date: r.createdAt,
    accuracy: r.summary.accuracy,
    opening: r.summary.opening?.name ?? null,
    plies: r.sans.length,
    mySide: r.meta.mySide,
  };
}

/** Saved reviews in `${dataDir}/chess.db` (SQLite). Saving the same id twice replaces it. */
export class HistoryStore {
  private db: InstanceType<typeof DatabaseSync>;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(path.join(dataDir, 'chess.db'));
    this.db.exec(
      'PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS history (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, summary TEXT NOT NULL, review TEXT NOT NULL);' +
        'CREATE INDEX IF NOT EXISTS history_created ON history(created_at DESC);',
    );
  }

  static valid(r: unknown): r is GameReview {
    const x = r as GameReview | null;
    return !!x && typeof x.id === 'string' && x.id.length > 0 && !!x.meta && Array.isArray(x.sans) && !!x.summary && typeof x.createdAt === 'number';
  }

  /** Insert or replace. */
  put(r: GameReview): void {
    this.db
      .prepare('INSERT OR REPLACE INTO history (id, created_at, summary, review) VALUES (?, ?, ?, ?)')
      .run(r.id, r.createdAt, JSON.stringify(summarize(r)), JSON.stringify(r));
  }

  /** Returns how many were new (existing ids are left untouched). */
  import(list: GameReview[]): { imported: number; skipped: number } {
    const stmt = this.db.prepare('INSERT OR IGNORE INTO history (id, created_at, summary, review) VALUES (?, ?, ?, ?)');
    let imported = 0;
    this.db.exec('BEGIN');
    try {
      for (const r of list) {
        const res = stmt.run(r.id, r.createdAt, JSON.stringify(summarize(r)), JSON.stringify(r));
        imported += Number(res.changes);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return { imported, skipped: list.length - imported };
  }

  list(): HistoryItem[] {
    const rows = this.db.prepare('SELECT summary FROM history ORDER BY created_at DESC').all() as { summary: string }[];
    return rows.map((r) => JSON.parse(r.summary) as HistoryItem);
  }

  get(id: string): GameReview | null {
    const row = this.db.prepare('SELECT review FROM history WHERE id = ?').get(id) as { review: string } | undefined;
    return row ? (JSON.parse(row.review) as GameReview) : null;
  }

  delete(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM history WHERE id = ?').run(id).changes) > 0;
  }

  close(): void {
    this.db.close();
  }
}
