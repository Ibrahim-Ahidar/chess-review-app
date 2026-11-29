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
