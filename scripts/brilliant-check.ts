// Runs famous games through the review path (reviewGame + real Stockfish) and prints brilliant/great counts.
// usage: npx tsx scripts/brilliant-check.ts [--depth 14]
import { NodeEngine } from './node-engine';
import { parseGameInput } from '../src/lib/parse';
import { reviewGame } from '../src/lib/reviewGame';
import { defaultSettings } from '../src/types';

const GAMES: Record<string, string> = {
  'Opera Game (Morphy, 10.Nxb5 16.Qb8+)':
    '1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8#',
  'Byrne-Fischer 1956 (11...Na4 17...Be6)':
    '1.Nf3 Nf6 2.c4 g6 3.Nc3 Bg7 4.d4 O-O 5.Bf4 d5 6.Qb3 dxc4 7.Qxc4 c6 8.e4 Nbd7 9.Rd1 Nb6 10.Qc5 Bg4 11.Bg5 Na4 12.Qa3 Nxc3 13.bxc3 Nxe4 14.Bxe7 Qb6 15.Bc4 Nxc3 16.Bc5 Rfe8+ 17.Kf1 Be6 18.Bxb6 Bxc4+ 19.Kg1 Ne2+ 20.Kf1 Nxd4+ 21.Kg1 Ne2+ 22.Kf1 Nc3+ 23.Kg1 axb6 24.Qb4 Ra4 25.Qxb6 Nxd1 26.h3 Rxa2 27.Kh2 Nxf2 28.Re1 Rxe1 29.Qd8+ Bf8 30.Nxe1 Bd5 31.Nf3 Ne4 32.Qb8 b5 33.h4 h5 34.Ne5 Kg7 35.Kg1 Bc5+ 36.Kf1 Ng3+ 37.Ke1 Bb4+ 38.Kd1 Bb3+ 39.Kc1 Ne2+ 40.Kb1 Nc3+ 41.Kc1 Rc2#',
  'Immortal Game (Anderssen)':
    '1.e4 e5 2.f4 exf4 3.Bc4 Qh4+ 4.Kf1 b5 5.Bxb5 Nf6 6.Nf3 Qh6 7.d3 Nh5 8.Nh4 Qg5 9.Nf5 c6 10.g4 Nf6 11.Rg1 cxb5 12.h4 Qg6 13.h5 Qg5 14.Qf3 Ng8 15.Bxf4 Qf6 16.Nc3 Bc5 17.Nd5 Qxb2 18.Bd6 Bxg1 19.e5 Qxa1+ 20.Ke2 Na6 21.Nxg7+ Kd8 22.Qf6+ Nxf6 23.Be7#',
  'Quiet game (no sacrifices expected)':
    '1. b3 e5 2. Bb2 Nc6 3. Nf3 d6 4. e4 Nf6 5. Nc3 Bg4 6. Bc4 Bxf3 7. Qxf3 Be7 8. O-O-O O-O 9. Kb1 b6 10. Bd5 Nb4 11. Bxa8 Qxa8 12. Ba3 Nxe4 13. Qxe4 Qxe4 14. Nxe4 Nd5 15. Bb2 f6 16. h4 h5 17. g3 g6 18. d4 Kh7 19. a4 Nb4 20. dxe5 fxe5 21. Nc3 Rxf2 22. Rhf1 Rxf1 23. Rxf1 Bf8',
};

const di = process.argv.indexOf('--depth');
const depth = di >= 0 ? parseInt(process.argv[di + 1], 10) : 14;
const engine = await NodeEngine.create(undefined, 2);
const settings = { ...defaultSettings(), mode: 'depth' as const, depth, multipv: 3 };
let tb = 0, tg = 0, tm = 0;
for (const [name, pgn] of Object.entries(GAMES)) {
  const p = parseGameInput(pgn);
  if (!p.ok) { console.error(name, p.error); continue; }
  const r = await reviewGame({ startFen: p.startFen, sans: p.sans, meta: { white: 'W', black: 'B', mySide: null, startFen: p.startFen, headers: p.headers } }, settings, engine).promise;
  const tag = r.moves.filter((m) => m.classification === 'brilliant' || m.classification === 'great');
  const nb = tag.filter((m) => m.classification === 'brilliant').length;
  tb += nb; tg += tag.length - nb; tm += r.moves.length;
  console.log(`\n${name}: ${r.moves.length} moves, brilliant ${nb}, great ${tag.length - nb}`);
  for (const m of tag) console.log(`  ${m.moveNumber}${m.color === 'w' ? '.' : '...'} ${m.san} [${m.classification}]`);
}
console.log(`\nTOTAL moves ${tm}, brilliant ${tb} (${((100 * tb) / tm).toFixed(1)}%), great ${tg}`);
engine.terminate();
process.exit(0);
