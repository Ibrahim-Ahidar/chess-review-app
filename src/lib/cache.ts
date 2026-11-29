import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { GameReview } from '../types';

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

export async function getReview(id: string): Promise<GameReview | undefined> {
  return (await db()).get('reviews', id);
}

export async function saveReview(review: GameReview): Promise<void> {
  await (await db()).put('reviews', review);
}

/** Newest first. */
export async function listHistory(): Promise<HistoryItem[]> {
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

export async function deleteReview(id: string): Promise<void> {
  await (await db()).delete('reviews', id);
}
