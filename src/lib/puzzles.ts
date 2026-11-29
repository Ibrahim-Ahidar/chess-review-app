import type { Classification, GameReview, MoveReview } from '../types';
import { winPercent } from './winprob';

export interface Puzzle {
  id: string;
  fen: string;
  side: 'w' | 'b';
  /** engine best move (uci) */
  solution: string;
  /** best line (uci), starting with the solution */
  line: string[];
  played: string;
  playedSan: string;
  classification: Classification;
  gameTitle: string;
  date: number;
  ply: number;
  /** alternative moves (uci) that lose only a little win% versus the best */
  alternatives: string[];
}

const PUZZLE_CLASSES: Classification[] = ['mistake', 'blunder', 'miss'];
/** max win% a stored alternative may lose relative to the best line to still count */
export const ALT_TOLERANCE = 3;

function alternatives(m: MoveReview): string[] {
  const lines = m.topLines ?? [];
  if (!m.bestMove || lines.length < 2) return [];
  const best = lines.find((l) => l.uci[0] === m.bestMove) ?? lines[0];
  const bw = winPercent(best.score, m.color);
  const out: string[] = [];
  for (const l of lines) {
    const u = l.uci[0];
    if (!u || u === m.bestMove || u === m.uci) continue;
    if (bw - winPercent(l.score, m.color) <= ALT_TOLERANCE) out.push(u);
  }
  return out;
}

export function collectPuzzles(reviews: GameReview[], opts: { blundersOnly?: boolean } = {}): Puzzle[] {
  const out: Puzzle[] = [];
  for (const r of reviews) {
    const title = `${r.meta.white} vs ${r.meta.black}`;
    for (const m of r.moves) {
      if (!PUZZLE_CLASSES.includes(m.classification)) continue;
      if (opts.blundersOnly && m.classification !== 'blunder') continue;
      if (!m.bestMove || m.bestMove === m.uci) continue;
      const top = (m.topLines ?? []).find((l) => l.uci[0] === m.bestMove);
      out.push({
        id: `${r.id}:${m.ply}`,
        fen: m.fenBefore,
        side: m.color,
        solution: m.bestMove,
        line: top && top.uci.length ? top.uci : [m.bestMove],
        played: m.uci,
        playedSan: m.san,
        classification: m.classification,
        gameTitle: title,
        date: r.createdAt,
        ply: m.ply,
        alternatives: alternatives(m),
      });
    }
  }
  return out;
}

/** uci of a board move, promotion included when given */
export function moveUci(from: string, to: string, promo?: string): string {
  return from + to + (promo ?? '');
}

export function isCorrect(p: Puzzle, uci: string): boolean {
  const norm = (u: string) => u.slice(0, 4) + (u[4] ?? '');
  const u = norm(uci);
  return u === norm(p.solution) || p.alternatives.some((a) => norm(a) === u);
}

export function filterPuzzles(ps: Puzzle[], f: { blundersOnly: boolean; side: 'w' | 'b' | 'both' }): Puzzle[] {
  return ps.filter(
    (p) => (!f.blundersOnly || p.classification === 'blunder') && (f.side === 'both' || p.side === f.side),
  );
}
