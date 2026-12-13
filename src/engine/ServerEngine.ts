import type { EngineSettings, GameMeta, GameReview } from '../types';
import type { ReviewProgress } from '../lib/reviewGame';

/** Client for the home-server review API (native Stockfish, results streamed over SSE). */

export interface ServerJob {
  startFen: string;
  sans: string[];
  meta: GameMeta;
}

const ACTIVE_KEY = 'chess-review-active';

export interface ActiveReview {
  reviewId: string;
  job: ServerJob & { fenOnly: boolean };
  settings: EngineSettings;
}

export function loadActive(): ActiveReview | null {
  try {
    const raw = localStorage.getItem(ACTIVE_KEY);
    return raw ? (JSON.parse(raw) as ActiveReview) : null;
  } catch {
    return null;
  }
}

export function saveActive(a: ActiveReview) {
  try {
    localStorage.setItem(ACTIVE_KEY, JSON.stringify(a));
  } catch {
    /* ignore */
  }
}

export function clearActive() {
  try {
    localStorage.removeItem(ACTIVE_KEY);
  } catch {
    /* ignore */
  }
}

export async function serverHealthy(timeoutMs = 4000): Promise<boolean> {
  try {
    const r = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    return r.ok;
  } catch {
    return false;
  }
}

export async function submitReview(job: ServerJob, settings: EngineSettings): Promise<string> {
  let r: Response;
  try {
    r = await fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startFen: job.startFen, sans: job.sans, meta: job.meta, settings }),
    });
  } catch {
    throw new Error('Engine server offline');
  }
  if (r.status === 401 && typeof window !== 'undefined') window.location.href = '/auth/login';
  const body = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!r.ok || !body.id) throw new Error(body.error ?? `Server error ${r.status}`);
  return body.id;
}

/** True if the server still knows this review (running, queued or finished). */
export async function reviewKnown(id: string): Promise<boolean> {
  try {
    const r = await fetch(`/api/reviews/${id}`, { cache: 'no-store' });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * Follow a review over Server-Sent Events. Replays progress from the start, resolves with the
 * finished review. Cancel only closes the stream; the server keeps reviewing.
 */
export function followReview(id: string, onProgress: (p: ReviewProgress) => void): { promise: Promise<GameReview>; cancel: () => void } {
  let es: EventSource | null = null;
  const promise = new Promise<GameReview>((resolve, reject) => {
    es = new EventSource(`/api/reviews/${id}/events`);
    es.addEventListener('progress', (e) => onProgress(JSON.parse((e as MessageEvent).data) as ReviewProgress));
    es.addEventListener('result', (e) => {
      es?.close();
      resolve(JSON.parse((e as MessageEvent).data) as GameReview);
    });
    es.addEventListener('error', (e) => {
      const data = (e as MessageEvent).data;
      if (typeof data === 'string') {
        es?.close();
        reject(new Error((JSON.parse(data) as { message?: string }).message ?? 'Review failed'));
      }
      // no data: connection dropped; EventSource reconnects and the server replays progress
    });
  });
  return { promise, cancel: () => es?.close() };
}
