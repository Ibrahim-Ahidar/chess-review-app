import { Chess } from 'chess.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export type ParseResult =
  | { ok: true; startFen: string; sans: string[]; headers: Record<string, string>; isFenOnly: boolean }
  | { ok: false; error: string; moveNumber: number; color: 'w' | 'b'; token: string };

const FEN_RE = /^\s*([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+\s+[wb]\s+(-|[KQkqA-Ha-h]+)\s+(-|[a-h][36])(\s+\d+\s+\d+)?\s*$/;

function stripComments(text: string): string {
  let out = '';
  let i = 0;
  let paren = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '{') {
      const end = text.indexOf('}', i);
      i = end === -1 ? text.length : end + 1;
      out += ' ';
    } else if (c === ';') {
      const end = text.indexOf('\n', i);
      i = end === -1 ? text.length : end;
    } else if (c === '(') {
      paren++;
      i++;
    } else if (c === ')') {
      if (paren > 0) paren--;
      i++;
      out += ' ';
    } else if (c === '%' && (i === 0 || text[i - 1] === '\n')) {
      const end = text.indexOf('\n', i);
      i = end === -1 ? text.length : end;
    } else {
      if (paren === 0) out += c;
      i++;
    }
  }
  return out;
}

/**
 * Parse pasted game text: full PGN, loose "move numbers and moves on separate lines" lists,
 * or a bare FEN (single position). Never throws.
 */
export function parseGameInput(raw: string): ParseResult {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const trimmed = text.trim();

  if (trimmed && !trimmed.includes('\n') && FEN_RE.test(trimmed)) {
    try {
      const c = new Chess(trimmed);
      return { ok: true, startFen: c.fen(), sans: [], headers: {}, isFenOnly: true };
    } catch (e) {
      return { ok: false, error: `Invalid FEN: ${(e as Error).message}`, moveNumber: 0, color: 'w', token: trimmed };
    }
  }

  // headers
  const headers: Record<string, string> = {};
  const bodyLines: string[] = [];
  let seenMoves = false;
  for (const line of text.split('\n')) {
    const m = /^\s*\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]\s*$/.exec(line);
    if (m && !seenMoves) headers[m[1]] = m[2].replace(/\\(["\\])/g, '$1');
    else {
      // a second game's headers after moves: stop (analyze first game only)
      if (m && seenMoves) break;
      if (line.trim()) seenMoves = true;
      bodyLines.push(line);
    }
  }

  let startFen = START_FEN;
  if (headers.FEN) {
    try {
      startFen = new Chess(headers.FEN).fen();
    } catch {
      return { ok: false, error: `Invalid FEN header: ${headers.FEN}`, moveNumber: 0, color: 'w', token: headers.FEN };
    }
  }

  let body = stripComments(bodyLines.join('\n'));
  body = body.replace(/\$\d+/g, ' '); // NAGs
  body = body.replace(/(?<![A-Za-z0-9])\d+\s*\.+/g, ' '); // move numbers: "1." "1..." "12 ."
  const tokens = body
    .split(/\s+/)
    .map((t) => t.replace(/\.+$/, '').replace(/[!?]+$/, '').replace(/^\.+/, ''))
    .map((t) => t.replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O'))
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*|½-½)$/.test(t));

  const game = new Chess(startFen);
  const startNum = parseInt(startFen.split(' ')[5] ?? '1', 10) || 1;
  const sans: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const color = game.turn();
    const moveNumber = game.moveNumber();
    try {
      const mv = game.move(tokens[i]);
      sans.push(mv.san);
    } catch {
      const dots = color === 'w' ? '.' : '...';
      return {
        ok: false,
        error: `Illegal move at ${moveNumber}${dots} ${tokens[i]}`,
        moveNumber: moveNumber || startNum,
        color,
        token: tokens[i],
      };
    }
  }
  return { ok: true, startFen, sans, headers, isFenOnly: false };
}
