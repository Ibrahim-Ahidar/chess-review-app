import { describe, expect, it } from 'vitest';
import { collectPuzzles, filterPuzzles, isCorrect } from './puzzles';
import type { GameReview, MoveReview, PvLine } from '../types';

const line = (uci: string[], cp: number): PvLine => ({ multipv: 1, depth: 10, score: { type: 'cp', value: cp }, uci, san: uci });

function mv(over: Partial<MoveReview>): MoveReview {
  return {
    ply: 1, moveNumber: 1, color: 'w', san: 'a3', uci: 'a2a3', from: 'a2', to: 'a3',
    fenBefore: 'start', fenAfter: 'x', evalBefore: { type: 'cp', value: 0 }, evalAfter: { type: 'cp', value: 0 },
    winBefore: 50, winAfter: 50, winLoss: 0, bestMove: 'e2e4', bestSan: 'e4', classification: 'best',
    accuracy: 100, explanation: '', topLines: [], isBook: false, ...over,
  };
}

const review = (moves: MoveReview[]): GameReview =>
  ({ id: 'g1', meta: { white: 'A', black: 'B' }, moves, createdAt: 5 }) as unknown as GameReview;

describe('puzzles', () => {
  const r = review([
    mv({ ply: 1, classification: 'best' }),
    mv({ ply: 2, color: 'b', classification: 'blunder', bestMove: 'e7e5', uci: 'a7a6', topLines: [line(['e7e5', 'g1f3'], 0), line(['d7d5'], 0), line(['h7h6'], 300)] }),
    mv({ ply: 3, classification: 'mistake' }),
    mv({ ply: 5, classification: 'inaccuracy' }),
    mv({ ply: 7, classification: 'miss', bestMove: null }),
  ]);

  it('collects only mistake/blunder/miss with a best move', () => {
    const ps = collectPuzzles([r]);
    expect(ps.map((p) => p.id)).toEqual(['g1:2', 'g1:3']);
    expect(ps[0]).toMatchObject({ side: 'b', solution: 'e7e5', line: ['e7e5', 'g1f3'], played: 'a7a6', gameTitle: 'A vs B' });
  });

  it('blundersOnly and filters', () => {
    expect(collectPuzzles([r], { blundersOnly: true }).length).toBe(1);
    const ps = collectPuzzles([r]);
    expect(filterPuzzles(ps, { blundersOnly: false, side: 'w' }).map((p) => p.ply)).toEqual([3]);
  });

  it('checks best move and near-equal alternatives', () => {
    const p = collectPuzzles([r])[0];
    expect(isCorrect(p, 'e7e5')).toBe(true);
    expect(isCorrect(p, 'd7d5')).toBe(true);
    expect(isCorrect(p, 'h7h6')).toBe(false);
    expect(isCorrect(p, 'a7a6')).toBe(false);
  });
});
