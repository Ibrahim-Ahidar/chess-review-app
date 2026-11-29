import { describe, expect, it } from 'vitest';
import type { Classification, GameReview, MoveReview } from '../types';
import { summarizeGame, summarizeSide } from './summary';

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const ENDFEN = '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1';

function mv(ply: number, san: string, cls: Classification, winLoss = 0, over: Partial<MoveReview> = {}): MoveReview {
  return {
    ply, moveNumber: Math.ceil(ply / 2), color: ply % 2 ? 'w' : 'b', san, uci: '', from: '', to: '',
    fenBefore: FEN, fenAfter: FEN, evalBefore: { type: 'cp', value: 0 }, evalAfter: { type: 'cp', value: 0 },
    winBefore: 50, winAfter: 50, winLoss, bestMove: null, bestSan: null, classification: cls,
    accuracy: 90, explanation: '', topLines: [], isBook: cls === 'book', ...over,
  };
}

function review(moves: MoveReview[], accW = 90, accB = 90): GameReview {
  return {
    id: 'x', meta: { white: 'Ann', black: 'Bob', mySide: 'w', startFen: FEN, headers: {} },
    sans: moves.map((m) => m.san), moves, positions: [],
    summary: { accuracy: { w: accW, b: accB }, counts: {} as never, rating: { w: 1500, b: 1500 }, opening: { eco: 'C50', name: 'Italian Game' } },
    settings: {} as never, createdAt: 0,
  };
}

describe('summary', () => {
  it('describes a clean game without numbers', () => {
    const moves = Array.from({ length: 20 }, (_, i) => mv(i + 1, 'Nf3', i < 4 ? 'book' : 'best'));
    const s = summarizeSide(review(moves), 'w');
    expect(s.headline).toMatch(/clean|tidy/);
    expect(s.paragraphs[0]).toContain('Italian Game');
    expect(s.lessons.length).toBeGreaterThan(0);
    expect(s.paragraphs.join(' ')).not.toMatch(/\d+%|centipawn/);
  });

  it('finds the turning point and blunder lessons', () => {
    const moves = Array.from({ length: 30 }, (_, i) => mv(i + 1, 'a3', 'good'));
    moves[22] = mv(23, 'Rxe5', 'blunder', 45, { bestSan: 'Rd1' });
    const s = summarizeSide(review(moves, 60), 'w');
    const text = s.paragraphs.join(' ');
    expect(text).toContain('move 12');
    expect(text).toContain('Rxe5 with the rook');
    expect(text).toContain('blunder');
    expect(s.lessons[0]).toContain('undefended');
  });

  it('credits the opponent error and notes missed chances', () => {
    const moves = Array.from({ length: 20 }, (_, i) => mv(i + 1, 'h3', 'good'));
    moves[9] = mv(10, 'Qxf2', 'blunder', 40);
    moves[10] = mv(11, 'a3', 'miss', 20);
    const s = summarizeSide(review(moves), 'w');
    expect(s.paragraphs.join(' ')).toContain('That was your chance');
    expect(s.paragraphs.join(' ')).toContain('chances');
  });

  it('detects losing control in the endgame', () => {
    const moves = Array.from({ length: 40 }, (_, i) => mv(i + 1, 'Kf3', 'good', 0, i >= 24 ? { fenAfter: ENDFEN } : {}));
    moves[30] = mv(31, 'Kf3', 'blunder', 30, { fenAfter: ENDFEN });
    moves[32] = mv(33, 'Ke2', 'mistake', 15, { fenAfter: ENDFEN });
    const s = summarizeSide(review(moves, 70), 'w');
    expect(s.paragraphs.join(' ')).toContain('lost control in the endgame');
  });

  it('returns both sides', () => {
    const r = summarizeGame(review([mv(1, 'e4', 'book'), mv(2, 'e5', 'book')]));
    expect(r.w.headline).toContain('Ann');
    expect(r.b.headline).toContain('Bob');
  });
});
