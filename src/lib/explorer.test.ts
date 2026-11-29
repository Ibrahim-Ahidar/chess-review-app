import { describe, expect, it } from 'vitest';
import { bookMoves } from './openings';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('bookMoves', () => {
  it('lists main openings from the start position', () => {
    const sans = bookMoves(START).map((m) => m.san);
    for (const s of ['e4', 'd4', 'Nf3', 'c4']) expect(sans).toContain(s);
    const e4 = bookMoves(START).find((m) => m.san === 'e4')!;
    expect(e4.uci).toBe('e2e4');
    expect(e4.eco).toMatch(/^[A-E]\d\d$/);
    expect(e4.name.length).toBeGreaterThan(0);
  });
  it('returns [] for a non-book middlegame position', () => {
    expect(bookMoves('r2q1rk1/pp2bppp/2n1pn2/3p4/3P1B2/2NBPN2/PP3PPP/R2Q1RK1 b - - 3 10')).toEqual([]);
  });
  it('returns [] for invalid fen', () => {
    expect(bookMoves('garbage')).toEqual([]);
  });
});
