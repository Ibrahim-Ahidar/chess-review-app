import { Chess } from 'chess.js';
import openingsData from '../data/openings.json';

const OPENINGS = openingsData as unknown as Record<string, [string, string]>;

/** EPD = first four FEN fields (placement, side, castling, en passant). */
export function epd(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

/** Lookup by FEN or EPD. Returns {eco,name} or null. */
export function lookupOpening(fenOrEpd: string): { eco: string; name: string } | null {
  const hit = OPENINGS[epd(fenOrEpd)];
  return hit ? { eco: hit[0], name: hit[1] } : null;
}

/** True if the position (after a move) is in the opening database. */
export function isBookPosition(fen: string): boolean {
  return epd(fen) in OPENINGS;
}

/** Deepest named opening among the given position FENs (ordered from the start). */
export function openingFor(fens: string[]): { eco: string; name: string } | null {
  for (let i = fens.length - 1; i >= 0; i--) {
    const o = lookupOpening(fens[i]);
    if (o) return o;
  }
  return null;
}

export interface BookMove {
  san: string;
  uci: string;
  eco: string;
  name: string;
}

/** Legal moves from `fen` whose resulting position is in the opening DB, in ECO order. */
export function bookMoves(fen: string): BookMove[] {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return [];
  }
  const out: BookMove[] = [];
  for (const m of chess.moves({ verbose: true })) {
    const o = lookupOpening(m.after);
    if (o) out.push({ san: m.san, uci: m.from + m.to + (m.promotion ?? ''), eco: o.eco, name: o.name });
  }
  return out.sort((a, b) => a.eco.localeCompare(b.eco) || a.san.localeCompare(b.san));
}
