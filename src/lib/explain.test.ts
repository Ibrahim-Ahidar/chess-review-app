import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { explainMove, explainMoveFull } from './explain';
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

function run(fen: string, played: string, best: string, cls: 'blunder' | 'mistake', evalBefore: number, evalAfter: number, bestCp: number, replyLine: string[], bestLine: string[]) {
  const g = new Chess(fen);
  const mv = g.move(played);
  const fenAfter = g.fen();
  const color = mv.color;
  const bg = new Chess(fen);
  const bm = bg.move(best);
  const sign = color === 'w' ? 1 : -1;
  const wb = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * evalBefore * sign)) - 1);
  const wa = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * evalAfter * sign)) - 1);
  return explainMoveFull({
    fenBefore: fen,
    fenAfter,
    uci: mv.from + mv.to,
    san: mv.san,
    color,
    classification: cls,
    winBefore: wb,
    winAfter: wa,
    winLoss: wb - wa,
    evalBefore: { type: 'cp', value: evalBefore },
    evalAfter: { type: 'cp', value: evalAfter },
    bestMove: bm.from + bm.to,
    topLines: [pv(fen, bestLine, bestCp)],
    afterLines: [pv(fenAfter, replyLine, evalAfter)],
  });
}

describe('explainMoveFull: structured coach', () => {
  it('missed free piece names the piece and the winning move', () => {
    const fen = '4k3/8/8/q7/8/8/8/R3K3 w - - 0 1';
    const r = run(fen, 'Kf2', 'Rxa5', 'mistake', 900, 0, 900, ['Qd5+', 'Ke2'], ['Rxa5', 'Kd7']);
    expect(r.coach.better?.join(' ')).toContain('Rxa5');
    expect(r.text).toContain('queen');
    expect(r.coach.tags).toContain('free_piece');
    expect(r.coach.line?.some((l) => l.label.includes('Rxa5'))).toBe(true);
    console.log('MISSED FREE PIECE:', r.text);
  });

  it('hanging piece blunder names the piece, square and attacker', () => {
    const fen = '4k3/8/8/8/8/2n5/8/R3K3 w - - 0 1';
    const r = run(fen, 'Ra2', 'Kf1', 'blunder', 0, -500, 0, ['Nxa2', 'Kd1'], ['Kf1', 'Kd7']);
    expect(r.coach.wrong?.join(' ')).toMatch(/rook on a2/);
    expect(r.coach.wrong?.join(' ')).toContain('attacked by');
    expect(r.coach.tags).toContain('free_piece');
    console.log('HANGING:', r.text);
  });

  it('allowed mate says mate in N and shows the refutation', () => {
    const fen = 'r5k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
    const g = new Chess(fen);
    const mv = g.move('Kh1');
    const fenAfter = g.fen();
    const r = explainMoveFull({
      fenBefore: fen,
      fenAfter,
      uci: mv.from + mv.to,
      san: mv.san,
      color: 'w',
      classification: 'blunder',
      winBefore: 100,
      winAfter: 0,
      winLoss: 100,
      evalBefore: { type: 'mate', value: 1 },
      evalAfter: { type: 'mate', value: -1 },
      bestMove: 'a1a8',
      topLines: [{ multipv: 1, depth: 10, score: { type: 'mate', value: 1 }, uci: ['a1a8'], san: ['Rxa8#'] }],
      afterLines: [{ multipv: 1, depth: 10, score: { type: 'mate', value: -1 }, uci: ['a8a1'], san: ['Rxa1#'] }],
    });
    expect(r.text).toContain('mate in 1');
    expect(r.text).toContain('Rxa1#');
    expect(r.coach.tags).toContain('mate');
    expect(r.text).toContain('Rxa8#');
    console.log('ALLOWED MATE:', r.text);
  });

  it('best-move suggestion contains the SAN and a line', () => {
    const fen = '4k3/8/8/q7/8/8/8/R3K3 w - - 0 1';
    const r = run(fen, 'Kf2', 'Rxa5', 'mistake', 900, 0, 900, ['Qd5+', 'Ke2'], ['Rxa5', 'Kd7']);
    expect(r.coach.better?.[0]).toMatch(/Best was Rxa5/);
    expect(r.coach.line?.find((l) => l.label.startsWith('Better'))?.sans[0]).toBe('Rxa5');
  });
});
