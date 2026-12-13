import { Chess, type Color, type Square } from 'chess.js';
import type { Classification, PositionAnalysis, PvLine, Score } from '../types';
import { winPercent } from './winprob';
import { isBookPosition } from './openings';
import { isSacrifice, see } from './material';

export interface ClassifyInput {
  fenBefore: string;
  fenAfter: string;
  /** played move in UCI */
  uci: string;
  color: Color;
  /** engine analysis of fenBefore (multipv lines, White-POV scores) */
  before: PositionAnalysis;
  /** engine analysis of fenAfter */
  after: PositionAnalysis;
  /** classification of the opponent's previous move (for "miss"), if any */
  prevClassification?: Classification;
  /** destination square of the opponent's previous move if it was a capture (to skip trivial recaptures) */
  prevCaptureSquare?: string | null;
  /** true if every earlier move of the game was a book move */
  bookSoFar: boolean;
}

export interface ClassifyResult {
  classification: Classification;
  evalBefore: Score;
  evalAfter: Score;
  winBefore: number;
  winAfter: number;
  winLoss: number;
  isBook: boolean;
}

/** Score for a terminal/missing analysis: mate or draw value as a White-POV Score. */
const ZERO: Score = { type: 'cp', value: 0 };

function lineFor(lines: PvLine[], uci: string): PvLine | undefined {
  return lines.find((l) => l.uci[0] === uci);
}

const START_EPD = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
const OPENING_MAX_LOSS = 5;
const OPENING_MAX_MOVE = 6; // full moves treated as "the opening"

/** Classify one move. Pure function over engine results; see PROMPT.md section 4. */
export function classifyMove(inp: ClassifyInput): ClassifyResult {
  const { color, uci, before, after } = inp;
  const lines = before.lines;
  const best = lines[0];
  const evalBefore = best?.score ?? ZERO;
  const bestWin = winPercent(evalBefore, color);

  const playedLine = lineFor(lines, uci);
  const playedIsTop = !!best && best.uci[0] === uci;
  const evalAfter = playedLine?.score ?? after.lines[0]?.score ?? evalBefore;
  const playedWin = playedIsTop ? bestWin : winPercent(evalAfter, color);
  const winLoss = playedIsTop ? 0 : Math.max(0, bestWin - playedWin);

  const g = new Chess(inp.fenBefore);
  const legalCount = g.moves().length;
  const inDb = isBookPosition(inp.fenAfter);
  // First move from the start position: every legal first move is book. Otherwise any move landing in
  // the DB is book (transpositions), unless it clearly loses ground after having left the DB earlier.
  const firstMove = inp.fenBefore.split(' ').slice(0, 4).join(' ') === START_EPD;
  const isBook = firstMove || (inDb && (inp.bookSoFar || winLoss <= OPENING_MAX_LOSS));
  const openingPly = g.moveNumber() <= OPENING_MAX_MOVE;

  const res = (classification: Classification): ClassifyResult => ({
    classification,
    evalBefore,
    evalAfter: playedIsTop && best ? best.score : evalAfter,
    winBefore: bestWin,
    winAfter: playedWin,
    winLoss,
    isBook,
  });

  if (legalCount === 1) return res('forced');
  if (isBook) return res('book');

  // best win% among OTHER first moves (needs multipv >= 2)
  const others = lines.filter((l) => l.uci[0] !== uci);
  const othersBestWin = others.length ? Math.max(...others.map((l) => winPercent(l.score, color))) : null;

  // brilliant
  const matesAfter = evalAfter.type === 'mate' && (evalAfter.value > 0 ? 'w' : 'b') === color;
  // Already completely winning only counts when the sacrifice starts a forced mate.
  if (winLoss <= 2 && (bestWin < 98 || matesAfter) && playedWin >= 50 && playedWin >= bestWin - 2) {
    const pvAfter = (playedLine ?? best)?.uci.slice(1) ?? [];
    const to = uci.slice(2, 4) as Square;
    if (isSacrifice(inp.fenBefore, inp.fenAfter, color, to, pvAfter)) return res('brilliant');
  }

  // great
  const toSq = uci.slice(2, 4) as Square;
  const trivialRecapture = !!inp.prevCaptureSquare && inp.prevCaptureSquare === toSq && g.get(toSq) !== undefined;
  // plain capture that wins material (free piece or favourable exchange): not "great"
  const freeCapture = g.get(toSq) !== undefined && g.get(toSq)!.color !== color && see(inp.fenBefore, toSq) >= 1;
  if (winLoss <= 2 && othersBestWin !== null && bestWin < 95 && !trivialRecapture && !freeCapture) {
    const gap = playedWin - othersBestWin;
    // only move that holds: alternatives fall from a good position to a bad one
    if (gap >= 8 || (playedWin >= 50 && othersBestWin < 35)) {
      return res('great');
    }
  }

  if (playedIsTop) return res('best');
  // essentially equal to the engine's top move
  if (playedLine && best && winLoss < 0.5) {
    const a = playedLine.score;
    const b = best.score;
    if (a.type === 'cp' && b.type === 'cp' && Math.abs(a.value - b.value) <= 10) return res('best');
  }

  // allows a forced mate that did not exist before
  const bestMated = evalMateAgainst(evalBefore, color);
  if (evalMateAgainst(evalAfter, color) && !bestMated) return res('blunder');

  // miss: the mover had a real chance (opponent just erred, or the best line was clearly winning)
  // and did not take it, but is not left clearly worse (that stays a mistake/blunder)
  const prevBad = inp.prevClassification === 'mistake' || inp.prevClassification === 'blunder';
  if (playedWin >= 45 && ((prevBad && winLoss > 5 && bestWin >= 55) || (bestWin >= 70 && winLoss > 15))) {
    return res('miss');
  }
  if (winLoss <= 2) return res('excellent');
  if (winLoss <= 5) return res('good');
  // opening: reasonable moves (small loss, or one of the engine's top lines) are never inaccuracies
  if (openingPly && (winLoss <= 10 || (!!playedLine && lines.indexOf(playedLine) < 3 && winLoss <= 12))) return res('good');
  if (winLoss <= 10) return res('inaccuracy');
  if (winLoss <= 20) return res('mistake');
  return res('blunder');
}

/** True if a White-POV score is a forced mate against `color`. */
export function evalMateAgainst(s: Score, color: Color): boolean {
  return s.type === 'mate' && (color === 'w' ? s.value < 0 : s.value > 0);
}
