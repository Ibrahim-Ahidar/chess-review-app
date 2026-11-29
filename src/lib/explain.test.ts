import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { explainMove } from './explain';
import { threatenedPieces } from './material';
import type { PvLine } from '../types';

const SANS = 'b3 e5 Bb2 Nc6 Nf3 d6 e4 Nf6 Nc3 Bg4 Bc4 Bxf3 Qxf3 Be7 O-O-O O-O Kb1 b6'.split(' ');

function pv(fen: string, sans: string[], cp: number): PvLine {
  const g = new Chess(fen);
  const uci = sans.map((s) => {
    const m = g.move(s);
    return m.from + m.to + (m.promotion ?? '');
  });
  return { multipv: 1, depth: 14, score: { type: 'cp', value: cp }, uci, san: sans };
}

describe('explainMove: concrete reply for a blunder', () => {
  const g = new Chess();
  for (const s of SANS) g.move(s);
  const fenBefore = g.fen();
  const mv = g.move('Bd5');
  const fenAfter = g.fen();

  it('names the reply, the attacked piece and the follow-up', () => {
    const text = explainMove({
      fenBefore,
      fenAfter,
      uci: mv.from + mv.to,
      san: mv.san,
      color: 'w',
      classification: 'blunder',
      winBefore: 60,
      winAfter: 40,
      winLoss: 20,
      evalBefore: { type: 'cp', value: 100 },
      evalAfter: { type: 'cp', value: -120 },
      bestMove: 'c3e2',
      topLines: [pv(fenBefore, ['Ne2', 'Na5'], 100)],
      afterLines: [pv(fenAfter, ['Nd4', 'Qh3', 'c6', 'Bc4'], -120)],
    });
    expect(text).toContain('After Nd4');
    expect(text).toContain('queen on f3');
    expect(text).toContain('c6');
    expect(text).toContain('bishop on d5');
    expect(text).not.toContain('take over the initiative');
  });

  it('finds pieces attacked by a cheaper piece', () => {
    const after = new Chess(fenAfter);
    after.move('Nd4');
    const t = threatenedPieces(after.fen(), 'w');
    expect(t.some((x) => x.square === 'f3' && x.piece === 'q' && x.attacker === 'n')).toBe(true);
  });
});
