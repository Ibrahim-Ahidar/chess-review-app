import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { explainMoveFull } from './explain';
import type { Classification, PvLine } from '../types';

function pv(fen: string, sans: string[], cp: number): PvLine {
  const g = new Chess(fen);
  const uci = sans.map((s) => {
    const m = g.move(s);
    return m.from + m.to + (m.promotion ?? '');
  });
  return { multipv: 1, depth: 14, score: { type: 'cp', value: cp }, uci, san: sans };
}

function run(
  fen: string,
  played: string,
  best: string,
  cls: Classification,
  evalBefore: number,
  evalAfter: number,
  replyLine: string[],
  bestLine: string[],
) {
  const g = new Chess(fen);
  const mv = g.move(played);
  const fenAfter = g.fen();
  const color = mv.color;
  const bm = new Chess(fen).move(best);
  const sign = color === 'w' ? 1 : -1;
  const win = (e: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * e * sign)) - 1);
  const wb = win(evalBefore);
  const wa = win(evalAfter);
  return explainMoveFull({
    fenBefore: fen,
    fenAfter,
    uci: mv.from + mv.to + (mv.promotion ?? ''),
    san: mv.san,
    color,
    classification: cls,
    winBefore: wb,
    winAfter: wa,
    winLoss: Math.max(0, wb - wa),
    evalBefore: { type: 'cp', value: evalBefore },
    evalAfter: { type: 'cp', value: evalAfter },
    bestMove: bm.from + bm.to + (bm.promotion ?? ''),
    topLines: [pv(fen, bestLine, evalBefore)],
    afterLines: replyLine.length ? [pv(fenAfter, replyLine, evalAfter)] : [],
  });
}

const NUMERIC = /\d\.\d|\bcp\b|%|[+-]\d|eval|win chance|centipawn/i;
const START = new Chess().fen();
const CASTLE_FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 1';

describe('coach ideas', () => {
  it('hanging piece', () => {
    const r = run('4k3/8/8/8/8/2n5/8/R3K3 w - - 0 1', 'Ra2', 'Kf1', 'blunder', 0, -500, ['Nxa2', 'Kd1'], ['Kf1', 'Kd7']);
    expect(r.coach.idea).toBe('hanging');
    expect(r.coach.wrong?.join(' ')).toMatch(/rook on a2/);
    expect(r.coach.tags).toContain('free_piece');
  });

  it('fork', () => {
    const fen = '4k3/8/8/4n3/8/8/PR3R2/4K3 w - - 0 1';
    const r = run(fen, 'a3', 'Kd1', 'blunder', 0, -400, ['Nd3+', 'Kd2'], ['Kd1', 'Kd7']);
    expect(r.coach.idea).toBe('fork');
    expect(r.coach.wrong?.join(' ')).toContain('...Nd3+');
  });

  it('missed mate', () => {
    const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
    const g = new Chess(fen);
    const mv = g.move('Kf1');
    const r = explainMoveFull({
      fenBefore: fen,
      fenAfter: g.fen(),
      uci: mv.from + mv.to,
      san: mv.san,
      color: 'w',
      classification: 'miss',
      winBefore: 100,
      winAfter: 50,
      winLoss: 50,
      evalBefore: { type: 'mate', value: 1 },
      evalAfter: { type: 'cp', value: 0 },
      bestMove: 'a1a8',
      topLines: [{ multipv: 1, depth: 10, score: { type: 'mate', value: 1 }, uci: ['a1a8'], san: ['Ra8#'] }],
      afterLines: [pv(g.fen(), ['g6'], 0)],
    });
    expect(r.coach.idea).toBe('missed_mate');
    expect(r.text).toContain('checkmate');
    expect(r.text).toContain('Ra8#');
  });

  it('allowed mate', () => {
    const fen = 'r5k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
    const g = new Chess(fen);
    const mv = g.move('Kh1');
    const r = explainMoveFull({
      fenBefore: fen,
      fenAfter: g.fen(),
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
    expect(r.coach.idea).toBe('mate_allowed');
    expect(r.text).toContain('checkmate');
    expect(r.text).toContain('Rxa8#');
  });

  it('giving up the center', () => {
    const r = run(START, 'a3', 'd4', 'mistake', 30, -20, ['e5'], ['d4', 'd5']);
    expect(r.coach.idea).toBe('center');
    expect(r.coach.better?.join(' ')).toContain('d4');
  });

  it('not castling', () => {
    const r = run(CASTLE_FEN, 'a3', 'O-O', 'mistake', 30, -20, ['d5'], ['O-O', 'd6']);
    expect(r.coach.idea).toBe('castling');
    expect(r.coach.better?.join(' ')).toContain('O-O');
  });
});

describe('coach text has no numbers', () => {
  const cases: [string, string, string][] = [
    [START, 'a3', 'd4'],
    [START, 'h3', 'e4'],
    [CASTLE_FEN, 'a3', 'O-O'],
    [CASTLE_FEN, 'h3', 'O-O'],
    ['4k3/8/8/8/8/2n5/8/R3K3 w - - 0 1', 'Ra2', 'Kf1'],
    ['4k3/8/8/q7/8/8/8/R3K3 w - - 0 1', 'Kf2', 'Rxa5'],
  ];
  const classes: Classification[] = ['inaccuracy', 'mistake', 'blunder', 'miss', 'best', 'excellent', 'good', 'book', 'great', 'brilliant'];
  for (const [fen, played, best] of cases) {
    for (const cls of classes) {
      it(`${played} as ${cls}`, () => {
        const g = new Chess(fen);
        const bm = g.moves({ verbose: true }).find((m) => m.san === best)!;
        const reply = (() => {
          const h = new Chess(fen);
          h.move(played);
          const m = h.moves({ verbose: true })[0];
          return m ? [m.san] : [];
        })();
        const r = run(fen, played, best, cls, 50, -150, reply, [bm.san]);
        const all = [r.text, ...(r.coach.wrong ?? []), ...(r.coach.better ?? []), r.coach.headline].join(' | ');
        expect(all).not.toMatch(NUMERIC);
        if (!['inaccuracy', 'mistake', 'blunder', 'miss'].includes(cls)) expect(r.coach.wrong).toBeUndefined();
      });
    }
  }
});
