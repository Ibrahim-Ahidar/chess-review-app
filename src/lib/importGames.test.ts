import { describe, it, expect } from 'vitest';
import { fetchChesscomGames, fetchLichessGames, ImportError, parseChesscomGames, parseLichessNdjson } from './importGames';

const cg = (end: number, w: string, b: string, wr: string, br: string) => ({
  pgn: '1. e4 e5 *',
  end_time: end,
  time_class: 'blitz',
  url: 'u' + end,
  white: { username: w, result: wr },
  black: { username: b, result: br },
});
const resp = (body: unknown, status = 200) =>
  ({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  }) as unknown as Response;

describe('chess.com', () => {
  it('parses colour, result, opponent, newest first', () => {
    const g = parseChesscomGames({ games: [cg(1, 'Bob', 'Me', 'win', 'resigned'), cg(2, 'Me', 'Al', 'agreed', 'agreed')] }, 'me');
    expect(g[0]).toMatchObject({ opponent: 'Al', userColor: 'w', result: 'draw', date: 2000 });
    expect(g[1]).toMatchObject({ opponent: 'Bob', userColor: 'b', result: 'loss' });
  });
  it('uses previous archive when short', async () => {
    const urls: string[] = [];
    const f = async (u: string) => {
      urls.push(u);
      if (u.endsWith('/archives')) return resp({ archives: ['a1', 'a2', 'a3'] });
      return resp({ games: [cg(u === 'a3' ? 3 : 2, 'Me', 'X', 'win', 'lost')] });
    };
    const g = await fetchChesscomGames('ME', f);
    expect(urls[0]).toContain('/player/me/');
    expect(urls.slice(1)).toEqual(['a3', 'a2']);
    expect(g).toHaveLength(2);
  });
  it('maps 404, offline and empty', async () => {
    await expect(fetchChesscomGames('x', async () => resp({}, 404))).rejects.toMatchObject({ kind: 'not-found' });
    await expect(
      fetchChesscomGames('x', async () => {
        throw new TypeError('fail');
      }),
    ).rejects.toMatchObject({ kind: 'offline' });
    await expect(fetchChesscomGames('x', async () => resp({ archives: [] }))).rejects.toBeInstanceOf(ImportError);
  });
});

describe('lichess', () => {
  const nd = [
    JSON.stringify({ id: 'a', pgn: '1. d4 *', createdAt: 5, speed: 'rapid', status: 'mate', winner: 'black', players: { white: { user: { name: 'Me' } }, black: { user: { name: 'Zed' } } } }),
    'garbage',
    JSON.stringify({ id: 'b', pgn: '1. c4 *', createdAt: 4, speed: 'blitz', status: 'draw', players: { white: { user: { name: 'Q' } }, black: { user: { name: 'me' } } } }),
  ].join('\n');
  it('parses ndjson', () => {
    const g = parseLichessNdjson(nd, 'me');
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ opponent: 'Zed', userColor: 'w', result: 'loss', timeClass: 'rapid' });
    expect(g[1]).toMatchObject({ userColor: 'b', result: 'draw' });
  });
  it('fetches with ndjson header and maps errors', async () => {
    let seen: RequestInit | undefined;
    const g = await fetchLichessGames('Me', async (_u, i) => {
      seen = i;
      return resp(nd);
    });
    expect(g).toHaveLength(2);
    expect((seen?.headers as Record<string, string>).Accept).toBe('application/x-ndjson');
    await expect(fetchLichessGames('x', async () => resp({}, 404))).rejects.toMatchObject({ kind: 'not-found' });
    await expect(fetchLichessGames('x', async () => resp(''))).rejects.toMatchObject({ kind: 'empty' });
  });
});
