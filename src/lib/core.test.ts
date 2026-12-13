import { describe, expect, it } from 'vitest';
import { parseGameInput } from './parse';
import { winPercentCp, winPercentWhite } from './winprob';
import { moveAccuracy, gameAccuracy, estimateRating } from './accuracy';
import { Chess } from 'chess.js';
import { classifyMove } from './classify';
import { isSacrifice } from './material';
import { explainMove } from './explain';
import type { PositionAnalysis, PvLine } from '../types';

const ONE_LINE = `1. b3 e5 2. Bb2 Nc6 3. Nf3 d6 4. e4 Nf6 5. Nc3 Bg4 6. Bc4 Bxf3 7. Qxf3 Be7 8. O-O-O O-O 9. Kb1 b6 10. Bd5 Nb4 11. Bxa8 Qxa8 12. Ba3 Nxe4 13. Qxe4 Qxe4 14. Nxe4 Nd5 15. Bb2 f6 16. h4 h5 17. g3 g6 18. d4 Kh7 19. a4 Nb4 20. dxe5 fxe5 21. Nc3 Rxf2 22. Rhf1 Rxf1 23. Rxf1 Bf8`;

const PER_LINE = `1. b3
e5
2. Bb2
Nc6
3. Nf3
d6
4. e4
Nf6
5. Nc3
Bg4
6. Bc4
Bxf3
7. Qxf3
Be7
8. O-O-O
O-O
9. Kb1
b6
10. Bd5
Nb4
11. Bxa8
Qxa8
12. Ba3
Nxe4
13. Qxe4
Qxe4
14. Nxe4
Nd5
15. Bb2
f6
16. h4
h5
17. g3
g6
18. d4
Kh7
19. a4
Nb4
20. dxe5
fxe5
21. Nc3
Rxf2
22. Rhf1
Rxf1
23. Rxf1
Bf8`;

describe('parseGameInput', () => {
  it('parses the one-line test game', () => {
    const r = parseGameInput(ONE_LINE);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.sans).toHaveLength(46);
      expect(r.sans[45]).toBe('Bf8');
    }
  });
  it('parses the one-move-per-line test game', () => {
    const r = parseGameInput(PER_LINE);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.sans).toHaveLength(46);
      expect(r.sans[45]).toBe('Bf8');
    }
  });
  it('handles headers, comments, clocks, NAGs and variations', () => {
    const pgn = `[Event "Test"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]

1. e4 {[%clk 0:03:00]} e5 $1 2. Nf3 (2. f4 exf4 3. Nf3) Nc6 {a comment} 3. Bb5 a6!? 1-0`;
    const r = parseGameInput(pgn);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.sans).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
      expect(r.headers.White).toBe('Alice');
    }
  });
  it('reports the illegal move number', () => {
    const r = parseGameInput('1. e4 e5 2. Nf3 Nc6 3. Ke3 a6');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.moveNumber).toBe(3);
      expect(r.color).toBe('w');
      expect(r.error).toContain('3.');
    }
  });
  it('accepts FEN-only input', () => {
    const r = parseGameInput('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.isFenOnly).toBe(true);
      expect(r.sans).toHaveLength(0);
    }
  });
});

describe('winprob and accuracy', () => {
  it('win% values', () => {
    expect(winPercentCp(0)).toBeCloseTo(50, 5);
    expect(winPercentCp(100)).toBeCloseTo(59.1, 0);
    expect(winPercentCp(-100)).toBeCloseTo(40.9, 0);
    expect(winPercentCp(1000)).toBeGreaterThan(97);
    expect(winPercentWhite({ type: 'mate', value: 3 })).toBe(100);
    expect(winPercentWhite({ type: 'mate', value: -3 })).toBe(0);
  });
  it('move accuracy', () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 0);
    expect(moveAccuracy(10)).toBeGreaterThan(55);
    expect(moveAccuracy(10)).toBeLessThan(70);
    expect(moveAccuracy(50)).toBeLessThan(15);
    expect(moveAccuracy(100)).toBeGreaterThanOrEqual(0);
  });
  it('game accuracy is high for perfect play and lower with errors', () => {
    const wins = new Array(21).fill(50);
    const perfect = gameAccuracy(wins, new Array(20).fill(100), 'w');
    expect(perfect).toBeGreaterThan(99);
    const accs = new Array(20).fill(100);
    accs[4] = 10;
    expect(gameAccuracy(wins, accs, 'w')).toBeLessThan(perfect);
    expect(estimateRating(95)).toBeGreaterThan(estimateRating(70));
  });
});

function line(multipv: number, cp: number, uci: string): PvLine {
  return { multipv, depth: 14, score: { type: 'cp', value: cp }, uci: [uci], san: [] };
}
function pa(fen: string, lines: PvLine[]): PositionAnalysis {
  return { fen, depth: 14, lines, bestMove: lines[0].uci[0] };
}

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
// Black to move, a quiet middlegame-ish position (not in book)
const MID = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP1N1PPP/R2QK2R w KQ - 0 9';

describe('classifyMove (synthetic)', () => {
  it('marks a move losing a lot of win% as a blunder', () => {
    const after = 'x';
    const before = pa(MID, [line(1, 50, 'e1g1'), line(2, 30, 'd1c2'), line(3, -700, 'f4g5')]);
    const r = classifyMove({
      fenBefore: MID,
      fenAfter: after,
      uci: 'f4g5',
      color: 'w',
      before,
      after: pa(after, [line(1, 700, 'h7h6')]),
      bookSoFar: false,
    });
    expect(r.classification).toBe('blunder');
    expect(r.winLoss).toBeGreaterThan(20);
  });
  it('marks the engine top move as best (or better) with zero loss', () => {
    const before = pa(MID, [line(1, 20, 'e1g1'), line(2, 15, 'd1c2'), line(3, 10, 'a2a3')]);
    const r = classifyMove({ fenBefore: MID, fenAfter: 'x', uci: 'e1g1', color: 'w', before, after: pa('x', [line(1, 20, 'a7a6')]), bookSoFar: false });
    expect(r.winLoss).toBe(0);
    expect(['best', 'great', 'brilliant']).toContain(r.classification);
  });
  it('marks a small loss as good/excellent and a medium loss as inaccuracy', () => {
    const before = pa(MID, [line(1, 100, 'e1g1'), line(2, 90, 'd1c2'), line(3, -20, 'a2a3')]);
    const mk = (uci: string) =>
      classifyMove({ fenBefore: MID, fenAfter: 'x', uci, color: 'w', before, after: pa('x', [line(1, 0, 'a7a6')]), bookSoFar: false });
    expect(['excellent', 'good']).toContain(mk('d1c2').classification);
    expect(['inaccuracy', 'mistake']).toContain(mk('a2a3').classification);
  });
  it('marks a book move when the position is in the opening book', () => {
    const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const before = pa(START, [line(1, 20, 'e2e4'), line(2, 20, 'd2d4')]);
    const r = classifyMove({ fenBefore: START, fenAfter: AFTER_E4, uci: 'e2e4', color: 'w', before, after: pa(AFTER_E4, [line(1, 20, 'e7e5')]), bookSoFar: true });
    expect(r.classification).toBe('book');
  });
});

describe('great / explanations', () => {
  const CAP = '4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1';
  const CAP_AFTER = '4k3/8/8/3Q4/8/8/8/4K3 b - - 0 1';
  const before = pa(CAP, [line(1, 300, 'd1d5'), line(2, -300, 'e1e2'), line(3, -400, 'e1f2')]);
  const base = { fenBefore: CAP, fenAfter: CAP_AFTER, uci: 'd1d5', color: 'w' as const, before, after: pa(CAP_AFTER, [line(1, 300, 'e8d7')]), bookSoFar: false };
  it('does not award great for a free capture', () => {
    expect(classifyMove(base).classification).not.toBe('great');
  });
  it('does not award great for a recapture', () => {
    expect(classifyMove({ ...base, prevCaptureSquare: 'd5' }).classification).not.toBe('great');
  });
  it('names the hanging piece and square', () => {
    const fb = '1r2k3/8/8/8/8/2B5/8/4K3 w - - 0 1';
    const fa = '1r2k3/8/8/8/8/8/1B6/4K3 b - - 0 1';
    const text = explainMove({
      fenBefore: fb, fenAfter: fa, uci: 'c3b2', san: 'Bb2', color: 'w', classification: 'blunder',
      winBefore: 50, winAfter: 10, winLoss: 40, evalBefore: { type: 'cp', value: 0 }, evalAfter: { type: 'cp', value: -400 },
      bestMove: 'c3d4', topLines: [line(1, 0, 'c3d4'), line(2, -400, 'c3b2')],
    });
    expect(text).toContain('bishop on b2');
    expect(text).toContain('Bd4');
  });
});

describe('extendBook', () => {
  it('bridges a short gap that transposes back into the opening DB', async () => {
    const { extendBook } = await import('./reviewGame');
    const { Chess } = await import('chess.js');
    const g = new Chess();
    const mk = (san: string, winLoss: number, isBook: boolean) => {
      const fenBefore = g.fen();
      g.move(san);
      return { san, fenBefore, fenAfter: g.fen(), winLoss, isBook, classification: isBook ? 'book' : 'good' } as any;
    };
    // 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 (Ruy Lopez Morphy) - pretend the first two plies are the only prefix
    const moves = [mk('e4', 0, true), mk('e5', 0, true), mk('Nf3', 0, false), mk('Nc6', 0, false), mk('Bb5', 0, false), mk('a6', 0, false)];
    extendBook(moves);
    expect(moves.slice(0, 4).every((m: any) => m.isBook)).toBe(true);
    // a gap move that blunders must not be bridged
    const g2 = new Chess();
    const bad = ['e4', 'e5', 'Nf3', 'Nc6'].map((san, i) => {
      const fenBefore = g2.fen();
      g2.move(san);
      return { san, fenBefore, fenAfter: g2.fen(), winLoss: i === 2 ? 10 : 0, isBook: i < 2, classification: i < 2 ? 'book' : 'good' } as any;
    });
    extendBook(bad);
    expect(bad[2].isBook).toBe(false);
  });
});

describe('extendBook fallback', () => {
  it('keeps sound moves as book up to ply 10 after a 4-ply named opening, not past it', async () => {
    const { extendBook } = await import('./reviewGame');
    const mv = (i: number, winLoss: number) => ({ fenAfter: 'x', winLoss, isBook: i < 4, classification: i < 4 ? 'book' : 'good' }) as any;
    const moves = Array.from({ length: 14 }, (_, i) => mv(i, i === 12 ? 0 : 1));
    extendBook(moves);
    expect(moves.filter((m: any) => m.isBook).length).toBe(10);
    const bad = Array.from({ length: 12 }, (_, i) => mv(i, i === 6 ? 9 : 1));
    extendBook(bad);
    expect(bad.filter((m: any) => m.isBook).length).toBe(6);
  });
});

describe('opening book labelling', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const fenAfterMove = async (fen: string, uci: string) => {
    const { Chess } = await import('chess.js');
    const g = new Chess(fen);
    g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    return g.fen();
  };
  it('labels every first move as book, even with bookSoFar false and a worse engine eval', async () => {
    for (const uci of ['e2e4', 'd2d4', 'c2c4', 'g1f3', 'g2g3', 'b2b3', 'a2a3']) {
      const after = await fenAfterMove(START, uci);
      const before = pa(START, [line(1, 40, 'e2e4'), line(2, 35, 'd2d4'), line(3, -30, uci)]);
      const r = classifyMove({ fenBefore: START, fenAfter: after, uci, color: 'w', before, after: pa(after, [line(1, 30, 'e7e5')]), bookSoFar: false });
      expect(r.classification).toBe('book');
    }
  });
  it('labels a transposition into the DB as book even after leaving it earlier', async () => {
    const f1 = await fenAfterMove(START, 'e2e4');
    const f2 = await fenAfterMove(f1, 'e7e5');
    const before = pa(f1, [line(1, 20, 'e7e5'), line(2, 20, 'c7c5')]);
    const r = classifyMove({ fenBefore: f1, fenAfter: f2, uci: 'e7e5', color: 'b', before, after: pa(f2, [line(1, 20, 'g1f3')]), bookSoFar: false });
    expect(r.classification).toBe('book');
  });
  it('never calls a small-loss opening move an inaccuracy', () => {
    const before = pa(AFTER_E4, [line(1, -20, 'e7e5'), line(2, -10, 'c7c5'), line(3, 70, 'a7a6')]);
    const r = classifyMove({ fenBefore: AFTER_E4, fenAfter: 'x', uci: 'a7a6', color: 'b', before, after: pa('x', [line(1, 90, 'g1f3')]), bookSoFar: false });
    expect(r.winLoss).toBeGreaterThan(5);
    expect(r.winLoss).toBeLessThanOrEqual(10);
    expect(r.classification).toBe('good');
  });
  it('still flags a real opening blunder', () => {
    const before = pa(AFTER_E4, [line(1, -20, 'e7e5'), line(2, -10, 'c7c5'), line(3, 800, 'd8h4')]);
    const r = classifyMove({ fenBefore: AFTER_E4, fenAfter: 'x', uci: 'd8h4', color: 'b', before, after: pa('x', [line(1, 800, 'g1f3')]), bookSoFar: false });
    expect(['mistake', 'blunder']).toContain(r.classification);
  });
});

describe('miss / brilliant / great rules', () => {
  const mv = (fen: string, uci: string) => new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }) && (() => {
    const g = new Chess(fen);
    g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return g.fen();
  })();
  const pvLine = (multipv: number, cp: number, uci: string[]): PvLine => ({ multipv, depth: 14, score: { type: 'cp', value: cp }, uci, san: [] });

  it('labels a big missed chance as miss when the mover is still fine', () => {
    const before = pa(MID, [line(1, 500, 'e1g1'), line(2, 30, 'a2a3')]);
    const r = classifyMove({ fenBefore: MID, fenAfter: 'x', uci: 'a2a3', color: 'w', before, after: pa('x', [line(1, 30, 'a7a6')]), prevClassification: 'blunder', bookSoFar: false });
    expect(r.winLoss).toBeGreaterThan(25);
    expect(r.classification).toBe('miss');
  });
  it('keeps blunder when the same missed chance leaves the mover clearly worse', () => {
    const before = pa(MID, [line(1, 500, 'e1g1'), line(2, -400, 'a2a3')]);
    const r = classifyMove({ fenBefore: MID, fenAfter: 'x', uci: 'a2a3', color: 'w', before, after: pa('x', [line(1, -400, 'a7a6')]), prevClassification: 'blunder', bookSoFar: false });
    expect(r.classification).toBe('blunder');
  });
  it('labels a sound queen sacrifice leading to mate as brilliant', () => {
    const fen = '5r1k/6pp/8/3Q2N1/8/8/8/6K1 w - - 0 1';
    const after = mv(fen, 'd5g8');
    const before = pa(fen, [pvLine(1, 500, ['d5g8', 'f8g8', 'g5f7']), pvLine(2, 480, ['g5f7'])]);
    const r = classifyMove({ fenBefore: fen, fenAfter: after, uci: 'd5g8', color: 'w', before, after: pa(after, [pvLine(1, 500, ['f8g8', 'g5f7'])]), bookSoFar: false });
    expect(r.classification).toBe('brilliant');
  });
  it('does not call a quiet pawn move brilliant when another piece was already hanging', () => {
    const fen = '4k3/8/8/4p3/3N4/8/7P/4K3 w - - 0 1';
    const after = mv(fen, 'h2h3');
    const before = pa(fen, [pvLine(1, 300, ['h2h3', 'e5d4']), pvLine(2, 280, ['d4b5'])]);
    const r = classifyMove({ fenBefore: fen, fenAfter: after, uci: 'h2h3', color: 'w', before, after: pa(after, [pvLine(1, 300, ['e5d4', 'e1d2'])]), bookSoFar: false });
    expect(r.classification).not.toBe('brilliant');
  });
  it('labels the only good move as great', () => {
    const before = pa(MID, [line(1, 30, 'e1g1'), line(2, -300, 'd1c2'), line(3, -400, 'a2a3')]);
    const r = classifyMove({ fenBefore: MID, fenAfter: 'x', uci: 'e1g1', color: 'w', before, after: pa('x', [line(1, 30, 'a7a6')]), bookSoFar: false });
    expect(r.classification).toBe('great');
  });
});

describe('isSacrifice', () => {
  it('counts a queen left en prise that leads to mate (Opera Game 16.Qb8+)', () => {
    const before = '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16';
    const g = new Chess(before);
    g.move('Qb8+');
    expect(isSacrifice(before, g.fen(), 'w', 'b8', ['d7b8', 'd1d8'])).toBe(true);
  });
  it('does not count an even trade (Bxc6 dxc6)', () => {
    const g = new Chess();
    for (const m of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']) g.move(m);
    const before = g.fen();
    g.move('Bxc6');
    expect(isSacrifice(before, g.fen(), 'w', 'c6', ['d7c6', 'e1g1'])).toBe(false);
  });
});
