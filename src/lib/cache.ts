import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { GameReview } from '../types';
import { loadSettings } from '../hooks/settings';

interface ReviewDB extends DBSchema {
  reviews: { key: string; value: GameReview };
}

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

let dbp: Promise<IDBPDatabase<ReviewDB>> | null = null;
function db() {
  if (!dbp) {
    dbp = openDB<ReviewDB>('chess-review', 1, {
      upgrade(d) {
        d.createObjectStore('reviews', { keyPath: 'id' });
      },
    });
  }
  return dbp;
}

async function local_getReview(id: string): Promise<GameReview | undefined> {
  return (await db()).get('reviews', id);
}

async function local_saveReview(review: GameReview): Promise<void> {
  await (await db()).put('reviews', review);
}

/** Newest first. */
async function local_listHistory(): Promise<HistoryItem[]> {
  const all = await (await db()).getAll('reviews');
  return all
    .map((r) => ({
      id: r.id,
      white: r.meta.white,
      black: r.meta.black,
      date: r.createdAt,
      accuracy: r.summary.accuracy,
      opening: r.summary.opening?.name ?? null,
      plies: r.sans.length,
      mySide: r.meta.mySide,
    }))
    .sort((a, b) => b.date - a.date);
}

async function local_deleteReview(id: string): Promise<void> {
  await (await db()).delete('reviews', id);
}

// ---- Storage routing: server SQLite when the Engine setting is Server, else IndexedDB ----

const useServer = () => loadSettings().engine === 'server';

function redirectIfUnauthorized(r: Response) {
  if (r.status === 401 && typeof window !== 'undefined') window.location.href = '/auth/login';
}

async function api(path: string, init?: RequestInit): Promise<Response> {
  const r = await fetch(`/api/history${path}`, init);
  redirectIfUnauthorized(r);
  if (!r.ok && r.status !== 404) throw new Error(`History server error ${r.status}`);
  return r;
}

export async function getReview(id: string): Promise<GameReview | undefined> {
  if (!useServer()) return local_getReview(id);
  try {
    const r = await api(`/${encodeURIComponent(id)}`);
    if (r.ok) return (await r.json()) as GameReview;
  } catch {
    /* offline: fall back to what this browser has */
  }
  return local_getReview(id);
}

export async function saveReview(review: GameReview): Promise<void> {
  if (!useServer()) return local_saveReview(review);
  try {
    await api(`/${encodeURIComponent(review.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(review),
    });
  } catch {
    await local_saveReview(review); // never lose data while the server is offline
  }
}

/** Newest first. */
export async function listHistory(): Promise<HistoryItem[]> {
  if (!useServer()) return local_listHistory();
  try {
    return (await (await api('')).json()) as HistoryItem[];
  } catch {
    return local_listHistory();
  }
}

export async function deleteReview(id: string): Promise<void> {
  if (useServer()) {
    try {
      await api(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      /* offline */
    }
  }
  await local_deleteReview(id);
}

const IMPORTED_KEY = 'historyImported';

/** One-time, idempotent upload of this browser's IndexedDB history to the server. Flag is set only on success. */
export async function importLocalHistory(): Promise<void> {
  try {
    if (localStorage.getItem(IMPORTED_KEY)) return;
    const ids = (await local_listHistory()).map((i) => i.id);
    if (ids.length) {
      for (let i = 0; i < ids.length; i += 10) {
        const batch = (await Promise.all(ids.slice(i, i + 10).map((id) => local_getReview(id)))).filter((r): r is GameReview => !!r);
        const r = await fetch('/api/history/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(batch),
        });
        redirectIfUnauthorized(r);
        if (!r.ok) return;
      }
    }
    localStorage.setItem(IMPORTED_KEY, '1');
  } catch {
    /* server offline or no storage: try again next load */
  }
}
