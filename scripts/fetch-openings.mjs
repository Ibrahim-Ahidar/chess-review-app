// Downloads lichess chess-openings TSVs and writes src/data/openings.json
// map: EPD (first 4 FEN fields) -> [eco, name]. Run once; the output is committed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');

const lines = [];
for (const l of ['a', 'b', 'c', 'd', 'e']) {
  const res = await fetch(`${base}${l}.tsv`);
  if (!res.ok) throw new Error(`fetch ${l}.tsv: ${res.status}`);
  const text = await res.text();
  for (const row of text.split(/\r?\n/).slice(1)) {
    if (!row.trim()) continue;
    const [eco, name, pgn] = row.split('\t');
    lines.push({ eco, name, pgn });
  }
}
const own = {}; // positions that are the final position of a named line
const inter = {}; // intermediate positions
for (const { eco, name, pgn } of lines) {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    console.warn('bad pgn', eco, name, pgn);
    continue;
  }
  const moves = chess.history();
  const g = new Chess();
  moves.forEach((m, i) => {
    g.move(m);
    const k = epd(g.fen());
    if (i === moves.length - 1) own[k] = [eco, name];
    else if (!inter[k]) inter[k] = [eco, name];
  });
}
const result = { ...inter, ...own };
const outFile = path.join(root, 'src', 'data', 'openings.json');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(result));
console.log('lines', lines.length, 'positions', Object.keys(result).length);
