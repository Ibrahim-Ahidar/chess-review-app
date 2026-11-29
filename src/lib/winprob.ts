import type { Score } from '../types';

/** Win probability (0-100) from centipawns (positive = good for the side measured). */
export function winPercentCp(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** Win% (0-100) for White from a White-POV score. Mate => 100 / 0. */
export function winPercentWhite(s: Score): number {
  if (s.type === 'mate') return s.value > 0 ? 100 : s.value < 0 ? 0 : 50;
  return winPercentCp(s.value);
}

/** Win% from the POV of the given color, from a White-POV score. */
export function winPercent(s: Score, color: 'w' | 'b'): number {
  const w = winPercentWhite(s);
  return color === 'w' ? w : 100 - w;
}

/** Convert a side-to-move score (Stockfish) into a White-POV score. */
export function toWhitePov(s: Score, sideToMove: 'w' | 'b'): Score {
  return sideToMove === 'w' ? s : { type: s.type, value: -s.value };
}

/** Flip a score to the other side's point of view. */
export function negate(s: Score): Score {
  return { type: s.type, value: -s.value };
}

/** Pawn-unit string like "+0.3", "-1.2", "M3", "-M2". */
export function formatScore(s: Score): string {
  if (s.type === 'mate') return s.value === 0 ? '#0' : `${s.value < 0 ? '-' : ''}M${Math.abs(s.value)}`;
  if (Math.abs(s.value) >= 10000) return s.value > 0 ? '1-0' : '0-1'; // checkmate on the board
  const v = s.value / 100;
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
}
