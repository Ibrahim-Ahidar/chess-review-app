import { Chess } from 'chess.js';
import type { PositionAnalysis } from '../types';

/** Synthetic cp magnitude used for "checkmate on the board" scores. */
export const MATE_CP = 10000;

/** True if the game is over (mate, stalemate, draw) so the engine must not be asked. */
export function isTerminal(fen: string): boolean {
  try {
    return new Chess(fen).isGameOver();
  } catch {
    return false;
  }
}

/**
 * Analysis for a terminal position without calling the engine. Checkmate becomes a
 * +/-10000 cp line (White POV) for the winner; stalemate/draw becomes 0.
 */
export function terminalAnalysis(fen: string): PositionAnalysis {
  const g = new Chess(fen);
  let value = 0;
  if (g.isCheckmate()) value = g.turn() === 'w' ? -MATE_CP : MATE_CP;
  return {
    fen,
    depth: 0,
    bestMove: null,
    lines: [{ multipv: 1, depth: 0, score: { type: 'cp', value }, uci: [], san: [] }],
  };
}
