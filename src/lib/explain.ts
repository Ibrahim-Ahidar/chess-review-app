import { Chess, type Color, type Square } from 'chess.js';
import type { Classification, PvLine, Score } from '../types';
import { CLASSIFICATION_INFO } from '../types';
import { findFork, hangingPieces, materialBalance, other, PIECE_NAME, PIECE_VALUE, playLine, see, withTurn } from './material';
import { winPercent } from './winprob';
import { lookupOpening } from './openings';

export interface ExplainInput {
  fenBefore: string;
  fenAfter: string;
  uci: string;
  san: string;
  color: Color;
  classification: Classification;
  winBefore: number;
  winAfter: number;
  winLoss: number;
  evalBefore: Score;
  evalAfter: Score;
  bestMove: string | null;
  topLines: PvLine[];
}

function uciMove(g: Chess, uci: string) {
  return g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

function sanOf(fen: string, uci: string): string | null {
  try {
    return uciMove(new Chess(fen), uci).san;
  } catch {
    return null;
  }
}

function article(piece: string): string {
  return `the ${piece}`;
}

function materialPhrase(n: number): string {
  const v = Math.round(Math.abs(n));
  if (v >= 9) return 'the queen';
  if (v >= 5) return v === 5 ? 'a rook' : 'a rook and more';
  if (v >= 3) return 'a piece';
  if (v === 2) return 'two pawns';
  return 'a pawn';
}

function mateIn(s: Score, color: Color): number | null {
  if (s.type !== 'mate') return null;
  const v = color === 'w' ? s.value : -s.value;
  return v;
}

/** Sentence describing what the best move offers. */
function bestTail(inp: ExplainInput, bestSan: string): string {
  const { fenBefore, color, topLines } = inp;
  const best = topLines[0];
  const mate = best ? mateIn(best.score, color) : null;
  if (mate !== null && mate > 0) return `Best was ${bestSan}, which leads to mate in ${mate}.`;
  const g = new Chess(fenBefore);
  let capture: string | null = null;
  try {
    const m = uciMove(g, inp.bestMove!);
    if (m.captured && PIECE_VALUE[m.captured] >= 1) capture = PIECE_NAME[m.captured];
  } catch {
    /* ignore */
  }
  const bw = best ? winPercent(best.score, color) : 50;
  const bal = materialBalance(fenBefore, color);
  if (capture) return `Best was ${bestSan}, which wins the ${capture}.`;
  if (bal >= 1 && bw >= 55) return `Best was ${bestSan}, which keeps the extra ${bal >= 3 ? 'material' : bal >= 2 ? 'pawns' : 'pawn'}.`;
  if (bw >= 80) return `Best was ${bestSan}, which keeps a winning position.`;
  if (bw >= 60) return `Best was ${bestSan}, which keeps an advantage.`;
  if (bw >= 40) return `Best was ${bestSan}, which keeps the balance.`;
  return `Best was ${bestSan}, which limits the damage.`;
}

function newlyHanging(inp: ExplainInput) {
  const before = new Set(hangingPieces(inp.fenBefore, inp.color).map((h) => h.square));
  return hangingPieces(inp.fenAfter, inp.color).filter((h) => !before.has(h.square));
}

/** Plain-English explanation of one move. Rule based; 1-2 sentences. */
export function explainMove(inp: ExplainInput): string {
  const { classification: c, color, uci, san } = inp;
  const label = CLASSIFICATION_INFO[c].label;
  const bestSan = inp.bestMove ? sanOf(inp.fenBefore, inp.bestMove) : null;
  const playedIsBest = inp.bestMove === uci;
  const g = new Chess(inp.fenBefore);
  let mv;
  try {
    mv = uciMove(g, uci);
  } catch {
    return label + '.';
  }
  const gives = san.endsWith('+') || san.endsWith('#');

  if (c === 'forced') return 'Forced. This is the only legal move.';
  if (c === 'book') {
    const o = lookupOpening(inp.fenAfter);
    return o ? `Book move. ${o.name} (${o.eco}).` : 'Book move. A standard opening move.';
  }

  if (c === 'brilliant') {
    const h = hangingPieces(inp.fenAfter, color).find((x) => PIECE_VALUE[x.piece] >= 3);
    const what = h ? ` the ${PIECE_NAME[h.piece]} on ${h.square}` : ' material';
    return `Brilliant! You sacrifice${what}, but the engine shows it pays off.`;
  }
  const fork = findFork(inp.fenAfter, mv.to);
  if (c === 'great') {
    return `Great move! It was the only move that kept things on track; the alternatives were clearly worse.${gives ? ' It also gives check.' : ''}`;
  }
  if (c === 'best' || c === 'excellent' || c === 'good') {
    const parts: string[] = [];
    if (mv.captured) parts.push(`Captures the ${PIECE_NAME[mv.captured]}.`);
    if (fork) parts.push(`Forks the ${fork.targets.map((t) => PIECE_NAME[t.piece]).join(' and the ')}.`);
    else if (mv.isKingsideCastle() || mv.isQueensideCastle()) parts.push('Castles to safety.');
    else if (gives) parts.push('Gives check.');
    if (c === 'best') return `Best move${parts.length ? '. ' + parts.join(' ') : ', the engine\'s top choice.'}`;
    const lead = c === 'excellent' ? 'Excellent move' : 'Good move';
    return `${lead}.${parts.length ? ' ' + parts.join(' ') : ''}${bestSan && !playedIsBest ? ` The engine slightly prefers ${bestSan}.` : ''}`;
  }

  // negative classes: inaccuracy, mistake, miss, blunder
  const reasons: string[] = [];
  const mateAgainst = mateIn(inp.evalAfter, color === 'w' ? 'b' : 'w');
  const bestLine = inp.topLines[0];
  const bestMate = bestLine ? mateIn(bestLine.score, color) : null;
  const bestG = inp.bestMove ? new Chess(inp.fenBefore) : null;
  let bestMv = null as ReturnType<Chess['move']> | null;
  if (bestG && inp.bestMove) {
    try {
      bestMv = uciMove(bestG, inp.bestMove);
    } catch {
      /* ignore */
    }
  }

  if (mateAgainst !== null && mateAgainst > 0) {
    reasons.push(`This allows mate in ${mateAgainst}.`);
  } else {
    const hang = newlyHanging(inp);
    if (hang.length) {
      const h = hang[0];
      reasons.push(`This hangs ${article(PIECE_NAME[h.piece])} on ${h.square}.`);
    }
  }
  if (!reasons.length && bestMate !== null && bestMate > 0 && !playedIsBest) {
    reasons.push(`This misses a forced mate in ${bestMate}.`);
  }
  if (!reasons.length && bestMv) {
    const bestFork = (() => {
      try {
        return findFork(bestG!.fen(), bestMv.to);
      } catch {
        return null;
      }
    })();
    if (bestMv.captured && !mv.captured && see(inp.fenBefore, bestMv.to as Square) >= 2) {
      reasons.push(`This misses a chance to win the ${PIECE_NAME[bestMv.captured]} on ${bestMv.to}.`);
    } else if (bestFork) {
      reasons.push(`This misses a fork: ${bestMv.san} attacks the ${bestFork.targets.map((t) => PIECE_NAME[t.piece]).join(' and the ')}.`);
    }
  }
  if (!reasons.length) {
    // material along the opponent's best reply line
    const line = inp.topLines.find((l) => l.uci[0] === uci);
    if (line) {
      const after = materialBalance(playLine(inp.fenBefore, line.uci, 4), color);
      const loss = materialBalance(inp.fenBefore, color) - after;
      if (loss >= 1) reasons.push(`This loses ${materialPhrase(loss)}.`);
    }
  }
  if (!reasons.length) {
    // opponent's reply could fork? check king safety instead
    if (mv.piece === 'k' && !mv.isKingsideCastle() && !mv.isQueensideCastle()) {
      reasons.push('Moving the king here weakens your king safety.');
    } else {
      const rights = (f: string) => f.split(' ')[2].replace('-', '');
      const mine = (r: string) => (color === 'w' ? r.replace(/[a-z]/g, '') : r.replace(/[A-Z]/g, ''));
      if (mine(rights(inp.fenBefore)).length > mine(rights(inp.fenAfter)).length && mv.piece !== 'k') {
        reasons.push('This gives up the right to castle.');
      } else if (fork === null && gives && c !== 'miss') {
        reasons.push('The check does not achieve anything.');
      }
    }
  }
  if (!reasons.length) {
    reasons.push(
      c === 'miss'
        ? "This lets your opponent's mistake go unpunished."
        : c === 'inaccuracy'
          ? 'This is not the most accurate.'
          : 'This gives your opponent a better position.',
    );
  }
  if (c === 'miss' && !reasons[0].startsWith('This misses') && !reasons[0].includes('Missed')) {
    reasons[0] = "You missed the chance to punish your opponent's mistake. " + reasons[0];
  }
  const tail = bestSan && !playedIsBest ? ' ' + bestTail(inp, bestSan) : '';
  void other;
  void withTurn;
  return `${label}. ${reasons[0]}${tail}`;
}
