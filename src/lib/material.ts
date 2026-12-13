import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
};

export function other(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}

/** Material (pawn units) of `color` minus the opponent's. */
export function materialBalance(game: Chess | string, color: Color): number {
  const g = typeof game === 'string' ? new Chess(game) : game;
  let bal = 0;
  for (const row of g.board()) {
    for (const p of row) {
      if (p) bal += (p.color === color ? 1 : -1) * PIECE_VALUE[p.type];
    }
  }
  return bal;
}

/** Position clone with the given side to move (en passant dropped). May return null if invalid. */
export function withTurn(fen: string, turn: Color): Chess | null {
  const parts = fen.split(' ');
  if (parts[1] === turn) {
    try {
      return new Chess(fen);
    } catch {
      return null;
    }
  }
  parts[1] = turn;
  parts[3] = '-';
  try {
    return new Chess(parts.join(' '));
  } catch {
    return null;
  }
}

/**
 * Static exchange evaluation on `square` for the side to move in `fen`:
 * the best net material gain (>= 0, pawn units) that side can force by capturing on that
 * square and continuing the capture sequence there. Uses legal moves, so pins are respected.
 */
export function see(fen: string, square: Square, depth = 0): number {
  let g: Chess;
  try {
    g = new Chess(fen);
  } catch {
    return 0;
  }
  if (depth > 12) return 0;
  const caps = g.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (caps.length === 0) return 0;
  caps.sort((a, b) => PIECE_VALUE[a.piece] - PIECE_VALUE[b.piece]);
  let best = 0;
  const seen = new Set<string>();
  for (const m of caps) {
    const key = m.piece + (m.promotion ?? '');
    if (seen.has(key)) continue;
    seen.add(key);
    const target = PIECE_VALUE[m.captured as PieceSymbol] + (m.promotion ? PIECE_VALUE[m.promotion] - 1 : 0);
    g.move(m);
    const reply = see(g.fen(), square, depth + 1);
    g.undo();
    best = Math.max(best, target - reply);
  }
  return best;
}

export interface Hanging {
  square: Square;
  piece: PieceSymbol;
  /** net material the opponent wins by capturing it */
  loss: number;
}

/**
 * Pieces of `color` (not kings) that the opponent could win material from by capturing
 * (positive SEE), as if the opponent were to move.
 */
export function hangingPieces(fen: string, color: Color): Hanging[] {
  const g = withTurn(fen, other(color));
  if (!g) return [];
  const res: Hanging[] = [];
  const f = g.fen();
  for (const row of g.board()) {
    for (const p of row) {
      if (!p || p.color !== color || p.type === 'k') continue;
      const loss = see(f, p.square);
      if (loss > 0) res.push({ square: p.square, piece: p.type, loss });
    }
  }
  return res.sort((a, b) => b.loss - a.loss);
}

export interface ForkInfo {
  attacker: PieceSymbol;
  square: Square;
  targets: { square: Square; piece: PieceSymbol }[];
}

/**
 * Does the piece on `square` fork >= 2 enemy pieces/king (each higher-valued than the forker or undefended)?
 * The forker itself must not be capturable at a profit.
 */
export function findFork(fen: string, square: Square): ForkInfo | null {
  let g: Chess;
  try {
    g = new Chess(fen);
  } catch {
    return null;
  }
  const me = g.get(square);
  if (!me || me.type === 'k') return null;
  const enemy = other(me.color);
  // the forker must be safe
  const opp = withTurn(fen, enemy);
  if (opp && see(opp.fen(), square) > 0) return null;
  const targets: ForkInfo['targets'] = [];
  for (const row of g.board()) {
    for (const p of row) {
      if (!p || p.color !== enemy) continue;
      if (!g.attackers(p.square, me.color).includes(square)) continue;
      const isKing = p.type === 'k';
      const higher = PIECE_VALUE[p.type] > PIECE_VALUE[me.type];
      const undefended = g.attackers(p.square, enemy).length === 0;
      if (isKing || higher || (undefended && p.type !== 'p')) targets.push({ square: p.square, piece: p.type });
    }
  }
  return targets.length >= 2 ? { attacker: me.type, square, targets } : null;
}

/** Play `ucis` from `fen` (up to `plies`), return the final Chess. Stops at the first illegal move. */
export function playLine(fen: string, ucis: string[], plies = ucis.length): Chess {
  const g = new Chess(fen);
  for (const u of ucis.slice(0, plies)) {
    try {
      g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    } catch {
      break;
    }
  }
  return g;
}

/**
 * Did `color`'s move (already played, `fenAfter`) sacrifice material? The sacrificed piece (worth >= 3)
 * must be the moved piece or a piece that was not already hanging before the move, and the material
 * balance of `color` after playing `pv` (up to 8 plies, whatever exists) must be >= 2 below the balance
 * before the move. A pv shorter than 2 plies is not trusted.
 */
export function isSacrifice(fenBefore: string, fenAfter: string, color: Color, movedTo: Square, pv: string[]): boolean {
  if (pv.length < 2) return false;
  const hangingBefore = new Set(hangingPieces(fenBefore, color).map((h) => h.square));
  const sacrificable = hangingPieces(fenAfter, color).filter(
    (h) => PIECE_VALUE[h.piece] >= 3 && (h.square === movedTo || !hangingBefore.has(h.square)),
  );
  if (sacrificable.length === 0) return false;
  // A piece left en prise that would cost at least 2 points to take is a sacrifice, even when the
  // engine line wins it back later (the usual reason a sacrifice is good).
  let captured = 0;
  try {
    const c = new Chess(fenBefore).get(movedTo);
    if (c && c.color !== color) captured = PIECE_VALUE[c.type];
  } catch {
    /* ignore */
  }
  if (sacrificable.some((h) => h.loss - (h.square === movedTo ? captured : 0) >= 2)) return true;
  const before = materialBalance(fenBefore, color);
  const after = materialBalance(playLine(fenAfter, pv, 8), color);
  return before - after >= 2;
}

export interface Threat {
  square: Square;
  piece: PieceSymbol;
  attacker: PieceSymbol;
  /** 'weaker': attacked by a cheaper piece; 'undefended': attacked and nothing defends it */
  kind: 'weaker' | 'undefended';
}

/** Pieces (not kings or pawns) of `color` that are attacked by a cheaper enemy piece or are attacked and undefended. */
export function threatenedPieces(fen: string, color: Color): Threat[] {
  let g: Chess;
  try {
    g = new Chess(fen);
  } catch {
    return [];
  }
  const foe = other(color);
  const res: Threat[] = [];
  for (const row of g.board()) {
    for (const p of row) {
      if (!p || p.color !== color || p.type === 'k' || p.type === 'p') continue;
      const atk = g.attackers(p.square, foe);
      if (!atk.length) continue;
      const cheapest = atk.map((s) => g.get(s)!.type).sort((a, b) => PIECE_VALUE[a] - PIECE_VALUE[b])[0];
      if (PIECE_VALUE[cheapest] < PIECE_VALUE[p.type]) res.push({ square: p.square, piece: p.type, attacker: cheapest, kind: 'weaker' });
      else if (g.attackers(p.square, color).length === 0) res.push({ square: p.square, piece: p.type, attacker: cheapest, kind: 'undefended' });
    }
  }
  return res.sort((a, b) => PIECE_VALUE[b.piece] - PIECE_VALUE[a.piece]);
}
