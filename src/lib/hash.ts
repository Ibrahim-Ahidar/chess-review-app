import type { EngineSettings } from '../types';

/** SHA-256 hex of startFen + uci moves + the settings that affect analysis. Cache key. */
export async function hashGame(startFen: string, uciMoves: string[], settings: EngineSettings): Promise<string> {
  const payload = JSON.stringify({
    f: startFen,
    m: uciMoves,
    s: { mode: settings.mode, depth: settings.depth, movetime: settings.movetime, multipv: settings.multipv },
  });
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
