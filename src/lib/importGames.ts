export type Site = 'chesscom' | 'lichess';
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface ImportedGame {
  pgn: string;
  white: string;
  black: string;
  /** 'w' / 'b' for the searched user's colour, null if unknown */
  userColor: 'w' | 'b' | null;
  /** from the user's view, '*' if unknown */
  result: 'win' | 'loss' | 'draw' | '*';
  opponent: string;
  /** ms epoch */
  date: number;
  timeClass: string;
  url?: string;
}

export class ImportError extends Error {
  kind: 'not-found' | 'offline' | 'http' | 'empty';
  constructor(kind: ImportError['kind'], message: string) {
    super(message);
    this.kind = kind;
  }
}

const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

function userColor(white: string, black: string, user: string): 'w' | 'b' | null {
  const u = user.toLowerCase();
  if (white.toLowerCase() === u) return 'w';
  if (black.toLowerCase() === u) return 'b';
  return null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseChesscomGames(data: unknown, user: string): ImportedGame[] {
  const games = (data as { games?: unknown[] } | null)?.games;
  if (!Array.isArray(games)) return [];
  const out: ImportedGame[] = [];
  for (const g of games as Array<Record<string, any>>) {
    if (!g || typeof g.pgn !== 'string' || !g.pgn) continue;
    const white = g.white?.username ?? 'White';
    const black = g.black?.username ?? 'Black';
    const color = userColor(white, black, user);
    const mine = color === 'b' ? g.black : g.white;
    let result: ImportedGame['result'] = '*';
    if (color && mine?.result) {
      result = mine.result === 'win' ? 'win' : DRAWS.has(mine.result) ? 'draw' : 'loss';
    }
    out.push({
      pgn: g.pgn,
      white,
      black,
      userColor: color,
      result,
      opponent: color === 'b' ? white : color === 'w' ? black : `${white} vs ${black}`,
      date: (Number(g.end_time) || 0) * 1000,
      timeClass: g.time_class ?? '',
      url: g.url,
    });
  }
  return out.sort((a, b) => b.date - a.date);
}

export function parseLichessNdjson(text: string, user: string): ImportedGame[] {
  const out: ImportedGame[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let g: Record<string, any>;
    try {
      g = JSON.parse(line);
    } catch {
      continue;
    }
    if (!g || typeof g.pgn !== 'string' || !g.pgn) continue;
    const name = (p: any) => p?.user?.name ?? (p?.aiLevel ? `Stockfish ${p.aiLevel}` : 'Anonymous');
    const white = name(g.players?.white);
    const black = name(g.players?.black);
    const color = userColor(white, black, user);
    let result: ImportedGame['result'] = '*';
    if (g.status && g.status !== 'started' && g.status !== 'created') {
      if (!g.winner) result = 'draw';
      else if (color) result = (g.winner === 'white') === (color === 'w') ? 'win' : 'loss';
    }
    out.push({
      pgn: g.pgn,
      white,
      black,
      userColor: color,
      result,
      opponent: color === 'b' ? white : color === 'w' ? black : `${white} vs ${black}`,
      date: Number(g.createdAt) || 0,
      timeClass: g.speed ?? '',
      url: g.id ? `https://lichess.org/${g.id}` : undefined,
    });
  }
  return out;
}

async function get(f: FetchFn, url: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await f(url, init);
  } catch {
    throw new ImportError('offline', 'Could not reach the server. Check your internet connection and try again.');
  }
  if (res.status === 404) throw new ImportError('not-found', 'User not found. Check the spelling and the site.');
  if (!res.ok) throw new ImportError('http', `The site returned an error (${res.status}). Try again later.`);
  return res;
}

export async function fetchChesscomGames(user: string, f: FetchFn = (u, i) => fetch(u, i), limit = 20): Promise<ImportedGame[]> {
  const name = user.trim().toLowerCase();
  const arch = (await (await get(f, `https://api.chess.com/pub/player/${encodeURIComponent(name)}/games/archives`)).json()) as {
    archives?: string[];
  };
  const urls = (arch.archives ?? []).slice(-2).reverse();
  let games: ImportedGame[] = [];
  for (const u of urls) {
    const data = await (await get(f, u)).json();
    games = games.concat(parseChesscomGames(data, name));
    if (games.length >= limit) break;
  }
  if (games.length === 0) throw new ImportError('empty', 'No games found for this user.');
  return games.slice(0, limit);
}

export async function fetchLichessGames(user: string, f: FetchFn = (u, i) => fetch(u, i), limit = 20): Promise<ImportedGame[]> {
  const name = user.trim();
  const res = await get(
    f,
    `https://lichess.org/api/games/user/${encodeURIComponent(name)}?max=${limit}&pgnInJson=true&clocks=false&evals=false`,
    { headers: { Accept: 'application/x-ndjson' } },
  );
  const games = parseLichessNdjson(await res.text(), name);
  if (games.length === 0) throw new ImportError('empty', 'No games found for this user.');
  return games;
}

export function fetchGames(site: Site, user: string, f?: FetchFn): Promise<ImportedGame[]> {
  return site === 'chesscom' ? fetchChesscomGames(user, f) : fetchLichessGames(user, f);
}
