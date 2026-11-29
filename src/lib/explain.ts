import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { Classification, Coach, CoachIdea, CoachTag, PvLine, Score } from '../types';
import { CLASSIFICATION_INFO } from '../types';
import { findFork, hangingPieces, threatenedPieces, other, PIECE_NAME, PIECE_VALUE, see, withTurn } from './material';
import { winPercent } from './winprob';
import { lookupOpening } from './openings';

/*
 * Teacher-style coach text. Everything here is worded in chess ideas (center, development, forks, open files...).
 * No evaluation numbers, centipawns or win percentages ever appear in the generated text.
 */

export interface ExplainInput {
  fenBefore: string;
  fenAfter: string;
  uci: string;
  san: string;
  color: Color;
  classification: Classification;
  winBefore: number;
  winAfter: number;
  winLoss: number;
  evalBefore: Score;
  evalAfter: Score;
  bestMove: string | null;
  topLines: PvLine[];
  /** Engine lines for the position after the move (opponent to move); lines[0] is the opponent's best continuation. */
  afterLines?: PvLine[];
}

// ---------------------------------------------------------------- small helpers

const FILES = 'abcdefgh';

function uciMove(g: Chess, uci: string) {
  return g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

function sanOf(fen: string, uci: string): string | null {
  try {
    return uciMove(new Chess(fen), uci).san;
  } catch {
    return null;
  }
}

function sansOf(fen: string, ucis: string[], max = 6): string[] {
  const out: string[] = [];
  try {
    const g = new Chess(fen);
    for (const u of ucis.slice(0, max)) out.push(uciMove(g, u).san);
  } catch {
    /* stop at the first illegal move */
  }
  return out;
}

function seedOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function pick<T>(seed: number, arr: T[], salt = 0): T {
  return arr[(seed + salt * 7) % arr.length];
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

function a(piece: PieceSymbol): string {
  return `a ${PIECE_NAME[piece]}`;
}

/** A move written the way a teacher would: ...Nxe4 for black, Nxe4 for white. */
function label(san: string, color: Color): string {
  return color === 'b' ? `...${san}` : san;
}

function mateIn(s: Score, color: Color): number | null {
  if (s.type !== 'mate') return null;
  return color === 'w' ? s.value : -s.value;
}

function cheapestAttacker(fen: string, square: Square, by: Color): string | null {
  try {
    const g = new Chess(fen);
    const at = g.attackers(square, by).map((q) => ({ q, t: g.get(q)!.type }));
    if (!at.length) return null;
    at.sort((x, y) => PIECE_VALUE[x.t] - PIECE_VALUE[y.t]);
    return `the ${PIECE_NAME[at[0].t]} on ${at[0].q}`;
  } catch {
    return null;
  }
}

function kingSquare(g: Chess, color: Color): Square | null {
  for (const row of g.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
  return null;
}

// ---------------------------------------------------------------- position features

const CENTER: Square[] = ['d4', 'e4', 'd5', 'e5'];

interface Snap {
  center: number;
  undeveloped: number;
  castled: boolean;
  canCastle: boolean;
  shield: number;
  exposed: number;
  rookFiles: number;
  doubled: number;
  isolated: number;
  passed: number;
  mobility: number;
  badBishops: number;
  outposts: number;
}

function snap(fen: string, color: Color): Snap {
  const g = new Chess(fen);
  const foe = other(color);
  const home = color === 'w' ? 1 : 8;
  const rel = (r: number) => (color === 'w' ? r : 9 - r);
  const pieces = g.board().flat().filter((p) => p !== null) as { square: Square; type: PieceSymbol; color: Color }[];
  const rc = (sq: Square) => ({ f: FILES.indexOf(sq[0]), r: parseInt(sq[1], 10) });
  const mine = pieces.filter((p) => p.color === color);
  const theirs = pieces.filter((p) => p.color === foe);
  const myPawns = mine.filter((p) => p.type === 'p').map((p) => rc(p.square));
  const foePawns = theirs.filter((p) => p.type === 'p').map((p) => rc(p.square));
  const anyPawnOnFile = (f: number) => myPawns.some((p) => p.f === f) || foePawns.some((p) => p.f === f);

  let center = 0;
  for (const sq of CENTER) {
    const p = g.get(sq);
    if (p && p.color === color) center += p.type === 'p' ? 2 : 1;
    center += g.attackers(sq, color).length;
  }

  const undeveloped = mine.filter((p) => (p.type === 'n' || p.type === 'b') && rc(p.square).r === home && 'bcfg'.includes(p.square[0])).length;

  const k = kingSquare(g, color);
  const kc = k ? rc(k) : { f: 4, r: home };
  const rights = fen.split(' ')[2] ?? '-';
  const canCastle = color === 'w' ? /[KQ]/.test(rights) : /[kq]/.test(rights);
  const castled = kc.r === home && [1, 2, 6, 7].includes(kc.f);
  let shield = 0;
  let exposed = 0;
  for (let f = kc.f - 1; f <= kc.f + 1; f++) {
    if (f < 0 || f > 7) continue;
    if (!myPawns.some((p) => p.f === f)) exposed++;
    if (rel(kc.r) === 1 && myPawns.some((p) => p.f === f && (rel(p.r) === 2 || rel(p.r) === 3))) shield++;
  }
  if (rel(kc.r) >= 3) exposed += 2;

  let rookFiles = 0;
  for (const p of mine) {
    if (p.type !== 'r') continue;
    const f = rc(p.square).f;
    if (!anyPawnOnFile(f)) rookFiles += 2;
    else if (!myPawns.some((q) => q.f === f)) rookFiles += 1;
  }

  const files = new Array(8).fill(0);
  for (const p of myPawns) files[p.f]++;
  const doubled = files.reduce((s, n) => s + Math.max(0, n - 1), 0);
  const isolated = myPawns.filter((p) => !myPawns.some((q) => Math.abs(q.f - p.f) === 1)).length;
  const passed = myPawns.filter(
    (p) => !foePawns.some((q) => Math.abs(q.f - p.f) <= 1 && (color === 'w' ? q.r > p.r : q.r < p.r)),
  ).length;

  const mover = withTurn(fen, color);
  let mobility = 0;
  try {
    mobility = mover ? mover.moves({ verbose: true }).filter((m) => m.piece !== 'p' && m.piece !== 'k').length : 0;
  } catch {
    mobility = 0;
  }

  let badBishops = 0;
  for (const p of mine) {
    if (p.type !== 'b') continue;
    const { f, r } = rc(p.square);
    const same = myPawns.filter((q) => (q.f + q.r) % 2 === (f + r) % 2).length;
    if (same >= 5) badBishops++;
  }

  let outposts = 0;
  for (const p of mine) {
    if (p.type !== 'n') continue;
    const { f, r } = rc(p.square);
    if (rel(r) < 4 || rel(r) > 6) continue;
    const attackable = foePawns.some((q) => Math.abs(q.f - f) === 1 && (color === 'w' ? q.r > r : q.r < r));
    const supported = myPawns.some((q) => Math.abs(q.f - f) === 1 && (color === 'w' ? q.r === r - 1 : q.r === r + 1));
    if (!attackable && supported) outposts++;
  }

  return { center, undeveloped, castled, canCastle, shield, exposed, rookFiles, doubled, isolated, passed, mobility, badBishops, outposts };
}

function playAll(fen: string, ucis: string[]): string {
  try {
    const g = new Chess(fen);
    for (const u of ucis) uciMove(g, u);
    return g.fen();
  } catch {
    return fen;
  }
}

// ---------------------------------------------------------------- what the best move does

function moveBits(fen: string, uci: string, color: Color): { bits: string[]; tags: CoachTag[] } {
  const bits: string[] = [];
  const tags: CoachTag[] = [];
  try {
    const g = new Chess(fen);
    const foe = other(color);
    const mv = uciMove(g, uci);
    const after = g.fen();
    if (mv.san.endsWith('#')) return { bits: ['delivers checkmate'], tags: ['mate'] };

    if (mv.captured) {
      bits.push(see(fen, mv.to as Square) >= 1 ? `wins the ${PIECE_NAME[mv.captured]}` : `takes the ${PIECE_NAME[mv.captured]}`);
      if (see(fen, mv.to as Square) >= 1) tags.push('free_piece');
    }
    const castle = mv.isKingsideCastle() || mv.isQueensideCastle();
    if (castle) bits.push('castles, tucking your king away and bringing a rook toward the action');

    const fork = findFork(after, mv.to as Square);
    if (fork) {
      bits.push(`forks the ${fork.targets.map((t) => PIECE_NAME[t.piece]).join(' and the ')}`);
      tags.push('threat');
    } else {
      const seen = new Set(threatenedPieces(fen, foe).map((t) => t.square + t.attacker));
      const fresh = threatenedPieces(after, foe).filter((t) => !seen.has(t.square + t.attacker));
      if (fresh.length) {
        bits.push(`attacks the ${PIECE_NAME[fresh[0].piece]} on ${fresh[0].square}`);
        tags.push('threat');
      } else if (mv.san.endsWith('+')) {
        bits.push('gives check and keeps the initiative');
        tags.push('threat');
      }
    }

    const before = hangingPieces(fen, color);
    const afterHang = hangingPieces(after, color);
    const rescued = before.find((h) => !afterHang.some((x) => x.square === h.square || (h.square === mv.from && x.square === mv.to)));
    if (rescued) {
      bits.push(rescued.square === mv.from ? `moves your ${PIECE_NAME[rescued.piece]} out of attack` : `saves your ${PIECE_NAME[rescued.piece]} on ${rescued.square}`);
      tags.push('take_back');
    }

    const homeRank = color === 'w' ? '1' : '8';
    if ((mv.piece === 'n' || mv.piece === 'b') && mv.from[1] === homeRank) bits.push(`develops your ${PIECE_NAME[mv.piece]}`);

    const s0 = snap(fen, color);
    const s1 = snap(after, color);
    if (!castle && s1.center - s0.center >= 2) bits.push(mv.piece === 'p' ? 'stakes a claim in the center' : 'adds pressure on the center');

    if (!rescued) {
      const gb = new Chess(fen);
      for (const row of g.board()) {
        for (const p of row) {
          if (!p || p.color !== color || p.type === 'k' || p.square === mv.to) continue;
          const attacked = g.attackers(p.square, foe).length > 0;
          if (attacked && g.attackers(p.square, color).length > gb.attackers(p.square, color).length) {
            bits.push(`protects the ${PIECE_NAME[p.type]} on ${p.square}`);
            break;
          }
        }
        if (bits.length >= 4) break;
      }
    }

    if (mv.piece === 'r') {
      const f = FILES.indexOf(mv.to[0]);
      const pawns = g.board().flat().filter((p) => p && p.type === 'p') as { color: Color; square: Square }[];
      const onFile = pawns.filter((p) => FILES.indexOf(p.square[0]) === f);
      if (!onFile.length) bits.push(`puts the rook on the open ${mv.to[0]}-file`);
      else if (!onFile.some((p) => p.color === color)) bits.push(`puts the rook on the half-open ${mv.to[0]}-file`);
    }
    if (mv.piece === 'n' && s1.outposts > s0.outposts) bits.push('plants the knight on a strong outpost');
    if (mv.piece === 'b' && !bits.some((b) => b.startsWith('develops')) && s1.mobility - s0.mobility >= 4) bits.push('activates your bishop');
    if (mv.piece === 'p' && s1.passed > s0.passed) bits.push('creates a passed pawn');

    const rights = (f: string) => ((f.split(' ')[2] ?? '-').match(color === 'w' ? /[KQ]/g : /[kq]/g) ?? []).length;
    if (!castle && (mv.piece === 'n' || mv.piece === 'b') && mv.from[1] === homeRank && rights(fen) > 0 && s1.undeveloped <= 2 && 'fg'.includes(mv.to[0])) {
      bits.push('gets you closer to castling');
    }

    if (!bits.length) {
      if (mv.piece === 'k') bits.push('improves the safety of your king');
      else if (mv.piece === 'p') bits.push('makes useful space');
      else bits.push(`improves the position of your ${PIECE_NAME[mv.piece]}`);
    }
  } catch {
    /* ignore */
  }
  return { bits: bits.slice(0, 3), tags };
}

// ---------------------------------------------------------------- consequences of the played move

interface Exchange {
  lost: PieceSymbol[];
  won: PieceSymbol[];
  net: number;
}

/** Captures along the opponent's best continuation (their move, yours, theirs). */
function exchangeOf(fenAfter: string, pv: string[], color: Color, plies = 3): Exchange {
  const ex: Exchange = { lost: [], won: [], net: 0 };
  try {
    const g = new Chess(fenAfter);
    for (const u of pv.slice(0, plies)) {
      const m = uciMove(g, u);
      if (!m.captured) continue;
      (m.color === color ? ex.won : ex.lost).push(m.captured);
    }
  } catch {
    /* stop at the first illegal move */
  }
  const v = (xs: PieceSymbol[]) => xs.reduce((s, p) => s + PIECE_VALUE[p], 0);
  ex.net = v(ex.lost) - v(ex.won);
  ex.lost.sort((x, y) => PIECE_VALUE[y] - PIECE_VALUE[x]);
  ex.won.sort((x, y) => PIECE_VALUE[y] - PIECE_VALUE[x]);
  return ex;
}

function exchangeText(ex: Exchange): string | null {
  if (ex.net < 1 || !ex.lost.length) return null;
  const lost = ex.lost.length > 1 && ex.net >= 3 ? `your ${PIECE_NAME[ex.lost[0]]} and ${a(ex.lost[1])}` : ex.lost[0] === 'p' ? 'a pawn' : `your ${PIECE_NAME[ex.lost[0]]}`;
  const gain = ex.won.length ? ` for ${a(ex.won[0])}` : '';
  return `you lose ${lost}${gain || (ex.lost[0] === 'p' ? '' : ' for nothing')}`;
}

interface Tactic {
  idea: CoachIdea;
  /** what the reply does, worded to follow "After <move>" */
  text: string;
}

const DIAG: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTHO: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Simple tactical motifs created by the opponent's first reply. */
function replyTactic(fenAfter: string, replyUci: string, color: Color): Tactic | null {
  let g: Chess;
  let m: ReturnType<Chess['move']>;
  try {
    g = new Chess(fenAfter);
    m = uciMove(g, replyUci);
  } catch {
    return null;
  }
  const fenR = g.fen();
  const mine = color;
  const k = kingSquare(g, mine);
  const home = mine === 'w' ? '1' : '8';
  const gives = m.san.includes('+') || m.san.includes('#');

  if (gives && k && k[1] === home && m.to[1] === home && (m.piece === 'r' || m.piece === 'q')) {
    const rankN = parseInt(home, 10) + (mine === 'w' ? 1 : -1);
    const kf = FILES.indexOf(k[0]);
    let boxed = 0;
    for (let f = kf - 1; f <= kf + 1; f++) {
      if (f < 0 || f > 7) continue;
      const p = g.get((FILES[f] + rankN) as Square);
      if (p && p.color === mine && p.type === 'p') boxed++;
    }
    if (m.san.includes('#')) return { idea: 'back_rank', text: 'mates you on the back rank, where your own pawns block the king in' };
    if (boxed >= 2) return { idea: 'back_rank', text: 'checks on the back rank, where your own pawns box the king in' };
  }

  const fork = findFork(fenR, m.to as Square);
  if (fork) return { idea: 'fork', text: `forks your ${list(fork.targets.map((t) => PIECE_NAME[t.piece]))}` };

  if (m.piece === 'b' || m.piece === 'r' || m.piece === 'q') {
    const dirs = m.piece === 'b' ? DIAG : m.piece === 'r' ? ORTHO : [...DIAG, ...ORTHO];
    const f0 = FILES.indexOf(m.to[0]);
    const r0 = parseInt(m.to[1], 10);
    for (const [df, dr] of dirs) {
      const seen: { type: PieceSymbol; square: Square }[] = [];
      for (let i = 1; i < 8 && seen.length < 2; i++) {
        const f = f0 + df * i;
        const r = r0 + dr * i;
        if (f < 0 || f > 7 || r < 1 || r > 8) break;
        const sq = (FILES[f] + r) as Square;
        const p = g.get(sq);
        if (!p) continue;
        if (p.color !== mine) break;
        seen.push({ type: p.type, square: sq });
      }
      if (seen.length < 2) continue;
      const [x, y] = seen;
      if (y.type === 'k' && x.type !== 'k') return { idea: 'pin', text: `pins your ${PIECE_NAME[x.type]} on ${x.square} to your king` };
      if (x.type !== 'k' && x.type !== 'p' && PIECE_VALUE[y.type] > PIECE_VALUE[x.type]) {
        return { idea: 'pin', text: `pins your ${PIECE_NAME[x.type]} on ${x.square} against your ${PIECE_NAME[y.type]}` };
      }
      if (y.type !== 'k' && (x.type === 'k' || PIECE_VALUE[x.type] > PIECE_VALUE[y.type]) && PIECE_VALUE[y.type] >= 3) {
        return { idea: 'skewer', text: `skewers your ${PIECE_NAME[x.type]}, with your ${PIECE_NAME[y.type]} behind it` };
      }
    }
  }

  // discovered attack: a piece moved away and uncovered another attacker
  try {
    const before = new Chess(fenAfter);
    for (const row of g.board()) {
      for (const p of row) {
        if (!p || p.color !== mine || p.type === 'p' || (p.type !== 'k' && PIECE_VALUE[p.type] < 3)) continue;
        const was = before.attackers(p.square, other(mine));
        const now = g.attackers(p.square, other(mine));
        const fresh = now.filter((s) => !was.includes(s) && s !== m.to);
        if (fresh.length) {
          return {
            idea: 'discovered',
            text: p.type === 'k' ? 'uncovers a discovered check' : `uncovers a discovered attack on your ${PIECE_NAME[p.type]} on ${p.square}`,
          };
        }
      }
    }
  } catch {
    /* ignore */
  }

  const seenT = new Set(threatenedPieces(fenAfter, mine).map((t) => t.square + t.attacker));
  const fresh = threatenedPieces(fenR, mine).filter((t) => !seenT.has(t.square + t.attacker));
  if (fresh.length >= 2) {
    return { idea: 'double_attack', text: `attacks your ${PIECE_NAME[fresh[0].piece]} and your ${PIECE_NAME[fresh[1].piece]} at once` };
  }
  if (fresh.length === 1) {
    const t = fresh[0];
    return {
      idea: 'threat',
      text: `attacks your ${PIECE_NAME[t.piece]} on ${t.square}${t.kind === 'weaker' ? ` with a ${PIECE_NAME[t.attacker]}` : ', which nothing protects'}, so you lose time dealing with it`,
    };
  }
  return null;
}

/** What the opponent's reply does in plain words (used when no tactic or material idea applies). */
function replyBits(fenAfter: string, replyUci: string): string[] {
  const bits: string[] = [];
  try {
    const g = new Chess(fenAfter);
    const m = uciMove(g, replyUci);
    if (m.captured) bits.push(m.captured === 'p' ? 'wins a pawn' : `wins your ${PIECE_NAME[m.captured]}`);
    if (CENTER.includes(m.to as Square)) {
      bits.push(m.piece === 'p' ? 'grabs space in the center' : m.piece === 'n' ? 'lands a knight on a strong central square' : `puts a ${PIECE_NAME[m.piece]} on a strong central square`);
    }
    if (m.san.endsWith('+')) bits.push('gains time with check');
    if (m.piece === 'r') {
      const f = m.to[0];
      const pawns = g.board().flat().filter((p) => p && p.type === 'p' && p.square[0] === f);
      if (!pawns.length) bits.push(`takes over the open ${f}-file`);
    }
  } catch {
    /* ignore */
  }
  return bits.slice(0, 2);
}

// ---------------------------------------------------------------- static ideas

type StaticIdea = Extract<CoachIdea, 'center' | 'development' | 'castling' | 'king_safety' | 'open_file' | 'outpost' | 'activity' | 'bad_bishop' | 'doubled_pawns' | 'isolated_pawn' | 'passed_pawn' | 'initiative'>;

const IDEA_TEXT: Record<StaticIdea, { headline: string[]; detail: string[]; better: string[] }> = {
  center: {
    headline: ['This gives up control of the center.', 'This lets your opponent take over the center.', 'This loosens your grip on the center.'],
    detail: [
      'Fewer of your pieces and pawns now watch d4, e4, d5 and e5, so your opponent gets to use the central squares.',
      'Without pressure on the center, your pieces get less room while your opponent\'s get more.',
      'The center is the hub of the board, and this move hands part of it over.',
    ],
    better: ['Fighting for the center first keeps your pieces flexible.', 'Central control gives your pieces more room to work.', 'Taking space in the middle is worth more than this.'],
  },
  development: {
    headline: ['This ignores your development.', 'This spends time while your pieces are still at home.', 'This leaves your pieces asleep.'],
    detail: [
      'Your knights and bishops are still on the back rank, and every move that does not bring one out lets your opponent get ahead in development.',
      'Pieces that stay at home cannot fight, so your opponent gains time.',
      'In the opening the side with more pieces in play usually gets the better game, and this move does not add one.',
    ],
    better: ['Bringing a piece into the game is the priority.', 'Developing first keeps up with your opponent.'],
  },
  castling: {
    headline: ['This puts off castling.', 'This leaves your king in the center.', 'This costs you your best way to safety.'],
    detail: [
      'Your king stays in the middle where it can come under fire, and your rook is stuck in the corner.',
      'Castling tucks the king away and connects the rooks, but this move delays it or throws the chance away.',
      'A king in the center makes every opponent threat more dangerous.',
    ],
    better: ['Getting the king safe first is the sensible plan.', 'Castling solves two problems at once: king safety and rook activity.'],
  },
  king_safety: {
    headline: ['This weakens your king.', 'This opens up the position around your king.', 'This leaves your king exposed.'],
    detail: [
      'The pawns in front of your king have moved or gone, so your opponent can aim pieces straight at it.',
      'Your king has less cover now, and attacks against it get easier.',
      'Once the shelter is loosened, even a quiet piece move can become a threat to your king.',
    ],
    better: ['Keeping the king\'s shelter intact is more important here.', 'Safety first: do not open lines toward your own king.'],
  },
  open_file: {
    headline: ['This hands your opponent an open file.', 'This lets a rook onto an open file.', 'This lets your opponent control a key file.'],
    detail: [
      'A rook is strongest on an open file, and your opponent gets one while you do not.',
      'With the file open, your opponent\'s rook can invade your position.',
      'Control of the open file gives your opponent a way into your camp.',
    ],
    better: ['Putting your own rook on the open file is stronger.', 'Fight for the open file before your opponent takes it.'],
  },
  outpost: {
    headline: ['This gives your opponent a strong outpost.', 'This lets a knight settle on a great square.'],
    detail: [
      'A knight can now sit on a square your pawns can no longer attack, where it is very hard to remove.',
      'An outpost supported by a pawn is a lasting thorn in your position.',
    ],
    better: ['Keeping the square under pawn control denies it.', 'Stopping the knight from landing there is more important.'],
  },
  activity: {
    headline: ['This leaves your pieces passive.', 'This lets your opponent\'s pieces become more active.', 'This takes squares away from your own pieces.'],
    detail: [
      'Your pieces have fewer good squares to go to while your opponent\'s become more active.',
      'Active pieces make threats, passive ones only defend, and this move makes yours more passive.',
      'Your opponent\'s pieces end up with more room to maneuver than yours.',
    ],
    better: ['A move that activates a piece is better than this.', 'Giving your pieces room to breathe is the priority.'],
  },
  bad_bishop: {
    headline: ['This locks in your bishop.', 'This blocks your bishop with your own pawns.'],
    detail: [
      'Your pawns sit on the same color as your bishop, so it is hemmed in by its own pawns.',
      'A bishop that bumps into its own pawns is a bad bishop, and this move makes it worse.',
    ],
    better: ['Keeping the bishop\'s diagonals open is the better plan.', 'Leave the bishop room to breathe.'],
  },
  doubled_pawns: {
    headline: ['This damages your pawn structure.', 'This doubles your pawns.'],
    detail: [
      'Doubled pawns are harder to defend and cover fewer squares, so they become a long-term weakness.',
      'Stacked pawns on one file cannot protect each other, which makes them targets.',
    ],
    better: ['Keeping your pawns healthy matters more than this.'],
  },
  isolated_pawn: {
    headline: ['This leaves you with an isolated pawn.', 'This damages your pawn structure.'],
    detail: [
      'An isolated pawn has no neighbors to protect it, so it becomes a long-term target.',
      'With no pawns on the next file, that pawn can only be defended by pieces.',
    ],
    better: ['Keeping your pawns connected is the better idea.'],
  },
  passed_pawn: {
    headline: ['This lets your opponent create a passed pawn.', 'This gives your opponent a dangerous passed pawn.'],
    detail: [
      'A passed pawn has no enemy pawns left to stop it, so it can march toward promotion and ties your pieces down.',
      'Once a pawn is passed, your opponent can push it and force you to watch it every move.',
    ],
    better: ['Stopping that pawn from getting free is more urgent.'],
  },
  initiative: {
    headline: ['This lets your opponent take over the initiative.', 'This hands your opponent the initiative.', 'This is less accurate than the alternatives.'],
    detail: [
      'Your opponent\'s pieces get easier moves while you have to react.',
      'The move does not do enough, and your opponent gets to make the plans.',
      'It is not a disaster, but your opponent is now the one dictating play.',
    ],
    better: ['The better move keeps you in control of what happens next.', 'The better move keeps the pressure on.'],
  },
};

interface Scored {
  idea: StaticIdea;
  score: number;
}

function staticIdeas(inp: ExplainInput, playedFen: string, bestFen: string | null): Scored[] {
  const out: Scored[] = [];
  try {
    const me = inp.color;
    const foe = other(me);
    const P = { me: snap(playedFen, me), opp: snap(playedFen, foe) };
    const B = bestFen ? { me: snap(bestFen, me), opp: snap(bestFen, foe) } : null;
    if (!B) return out;
    const fullmove = parseInt(inp.fenBefore.split(' ')[5] ?? '1', 10) || 1;
    const early = fullmove <= 15;

    const center = B.me.center - P.me.center + (P.opp.center - B.opp.center);
    if (center >= 2) out.push({ idea: 'center', score: center * (early ? 1.4 : 1) });

    const dev = P.me.undeveloped - B.me.undeveloped;
    if (dev >= 1 && early) out.push({ idea: 'development', score: dev * 2.6 });

    const rights = (f: string) => ((f.split(' ')[2] ?? '-').match(me === 'w' ? /[KQ]/g : /[kq]/g) ?? []).length;
    const castledNow = (f: string) => snap(f, me).castled;
    const lost = rights(inp.fenBefore) > rights(playedFen) && !castledNow(playedFen);
    if (lost && B.me.canCastle) out.push({ idea: 'castling', score: 4 });
    else if (/^O-O/.test(sanOf(inp.fenBefore, inp.bestMove ?? '') ?? '')) out.push({ idea: 'castling', score: 6 });
    else if (!P.me.castled && B.me.castled && !(P.me.canCastle === false)) out.push({ idea: 'castling', score: 3.6 });

    const ks = B.me.shield - P.me.shield + (P.me.exposed - B.me.exposed);
    if (ks >= 2) out.push({ idea: 'king_safety', score: ks * 1.5 });

    const files = P.opp.rookFiles - B.opp.rookFiles + (B.me.rookFiles - P.me.rookFiles);
    if (files >= 1) out.push({ idea: 'open_file', score: files * 2 });

    if (P.opp.outposts - B.opp.outposts >= 1) out.push({ idea: 'outpost', score: 2.6 });
    if (P.me.badBishops - B.me.badBishops >= 1) out.push({ idea: 'bad_bishop', score: 2 });
    const act = B.me.mobility - P.me.mobility + (P.opp.mobility - B.opp.mobility);
    if (act >= 6) out.push({ idea: 'activity', score: act / 3 });

    if (P.me.doubled - B.me.doubled >= 1) out.push({ idea: 'doubled_pawns', score: 2 });
    if (P.me.isolated - B.me.isolated >= 1) out.push({ idea: 'isolated_pawn', score: 1.6 });
    if (P.opp.passed - B.opp.passed >= 1) out.push({ idea: 'passed_pawn', score: 2.8 });
  } catch {
    /* ignore */
  }
  return out.sort((x, y) => y.score - x.score);
}

// ---------------------------------------------------------------- building the coach

export function explainMove(inp: ExplainInput): string {
  return explainMoveFull(inp).text;
}

/** Structured explanation of one move, plus its plain text for older consumers. */
export function explainMoveFull(inp: ExplainInput): { text: string; coach: Coach } {
  const coach = buildCoach(inp);
  return { text: [coach.headline, ...(coach.wrong ?? []), ...(coach.better ?? [])].join(' '), coach };
}

function bestSentence(fenBefore: string, bestUci: string, bestSan: string, color: Color): { text: string; tags: CoachTag[] } {
  const { bits, tags } = moveBits(fenBefore, bestUci, color);
  if (bestSan.endsWith('#')) return { text: `${bestSan} is checkmate.`, tags };
  return { text: `${bestSan} ${list(bits)}.`, tags };
}

function buildCoach(inp: ExplainInput): Coach {
  const { color, classification: c } = inp;
  const seed = seedOf(inp.fenBefore + inp.uci);
  const negative = c === 'inaccuracy' || c === 'mistake' || c === 'miss' || c === 'blunder';
  const bestSan = inp.bestMove ? sanOf(inp.fenBefore, inp.bestMove) : null;
  const playedIsBest = inp.bestMove === inp.uci;
  const tags = new Set<CoachTag>();
  const lines: { label: string; sans: string[] }[] = [];
  const better: string[] = [];
  let wrong: string[] | undefined;
  let headline: string;
  let idea: CoachIdea | undefined;

  if (negative) {
    const n = explainNegative(inp, seed, bestSan);
    headline = n.headline;
    wrong = n.wrong;
    idea = n.idea;
    n.tags.forEach((t) => tags.add(t));
    const pv = inp.afterLines?.[0]?.uci ?? inp.topLines.find((l) => l.uci[0] === inp.uci)?.uci.slice(1) ?? [];
    const ref = sansOf(inp.fenAfter, pv, 4);
    if (ref.length) lines.push({ label: 'Key line', sans: [inp.san, ...ref] });
    if (bestSan && !playedIsBest && inp.bestMove) {
      const b = bestSentence(inp.fenBefore, inp.bestMove, bestSan, color);
      better.push(b.text);
      b.tags.forEach((t) => tags.add(t));
      const noteKind = n.idea && n.idea in IDEA_TEXT ? (n.idea as StaticIdea) : null;
      if (noteKind) better.push(pick(seed, IDEA_TEXT[noteKind].better, 1));
      const bl = sansOf(inp.fenBefore, inp.topLines[0]?.uci ?? [inp.bestMove], 5);
      if (bl.length) lines.push({ label: `Better: ${bestSan}`, sans: bl });
    }
    if (c === 'miss' && bestSan) tags.add('free_piece');
  } else {
    const p = explainPositive(inp, seed, bestSan);
    headline = p.headline;
    better.push(...p.better);
    idea = p.idea;
    p.tags.forEach((t) => tags.add(t));
    const myLine = inp.topLines.find((l) => l.uci[0] === inp.uci) ?? (playedIsBest ? inp.topLines[0] : undefined);
    const sans = myLine ? sansOf(inp.fenBefore, myLine.uci, 6) : [];
    if (sans.length > 1 && c !== 'forced') lines.push({ label: 'Main line', sans });
    const second = inp.topLines[1];
    const best0 = inp.topLines[0];
    if (c === 'great' || (playedIsBest && second && best0 && winPercent(best0.score, color) - winPercent(second.score, color) >= 15 && c !== 'book')) {
      if (c !== 'great') better.push('Every other move is clearly worse, so this was the only move that holds.');
    }
  }

  const bestLine = inp.topLines[0];
  const second = inp.topLines[1];
  const third = inp.topLines[2];
  const bw = bestLine ? winPercent(bestLine.score, color) : 50;
  if (c !== 'book' && c !== 'forced') {
    if (second && second.uci[0] !== inp.uci) {
      const sw = winPercent(second.score, color);
      const sSan = sansOf(inp.fenBefore, second.uci, 5);
      const dup = !!bestSan && sSan[0] === bestSan;
      if (bw - sw <= 4 && sSan.length && !dup && second.uci[0] !== inp.bestMove) {
        tags.add('alternative');
        better.push(`${sSan[0]} is almost as good.`);
        lines.push({ label: `Also good: ${sSan[0]}`, sans: sSan });
      } else if (playedIsBest && bw - sw >= 15) tags.add('critical');
    }
    if (third && Math.abs(bw - winPercent(third.score, color)) >= 30) tags.add('sharp');
  }
  if ([inp.evalBefore, inp.evalAfter, bestLine?.score].some((s) => s && s.type === 'mate')) tags.add('mate');
  const bm = bestLine ? mateIn(bestLine.score, color) : null;
  if (c !== 'book' && ((bm !== null && bm > 0) || (bw >= 92 && inp.winBefore >= 80))) tags.add('fast_win');

  return {
    idea,
    headline,
    wrong: wrong && wrong.length ? wrong : undefined,
    better: better.length ? better : undefined,
    line: lines.length ? lines : undefined,
    tags: [...tags],
  };
}

function explainPositive(inp: ExplainInput, seed: number, bestSan: string | null): { headline: string; better: string[]; tags: CoachTag[]; idea: CoachIdea } {
  const { classification: c, color, san, uci } = inp;
  const playedIsBest = inp.bestMove === uci;
  const better: string[] = [];
  const idea: CoachIdea = 'good_move';
  if (c === 'forced') return { headline: 'Forced. This is the only legal move.', better, tags: [], idea };

  const { bits, tags } = moveBits(inp.fenBefore, uci, color);
  const sentence = san.endsWith('#') ? `${san} is checkmate.` : `${san} ${list(bits)}.`;

  if (c === 'book') {
    const o = lookupOpening(inp.fenAfter);
    return {
      headline: o ? `Book move: ${o.name}.` : 'Book move: a standard opening move.',
      better: [`${san} ${list(bits.slice(0, 2))}.`],
      tags: [],
      idea,
    };
  }
  if (c === 'brilliant') {
    let given = 'material';
    try {
      const h = hangingPieces(inp.fenAfter, color).find((x) => PIECE_VALUE[x.piece] >= 3);
      if (h) given = `the ${PIECE_NAME[h.piece]} on ${h.square}`;
    } catch {
      /* ignore */
    }
    return {
      headline: pick(seed, [
        `A brilliant sacrifice: you give up ${given} to get something stronger in return.`,
        `Brilliant. Giving up ${given} looks risky, but the attack that follows is worth more.`,
      ]),
      better: [sentence],
      tags,
      idea,
    };
  }
  if (c === 'great') {
    return {
      headline: pick(seed, ['The only move that keeps your position together.', 'A precise find: nearly every other move lets things slip.']),
      better: [sentence],
      tags,
      idea,
    };
  }
  const lead = pick(seed, c === 'best' ? ['Well played: ', 'Exactly the right idea: ', 'Strong move: '] : c === 'excellent' ? ['Nicely done: ', 'Accurate: '] : ['Sound: ', 'Good idea: ']);
  if (!playedIsBest && bestSan && c !== 'best') better.push(`${bestSan} was a shade stronger.`);
  return { headline: lead + sentence, better, tags, idea };
}

function explainNegative(
  inp: ExplainInput,
  seed: number,
  bestSan: string | null,
): { headline: string; wrong: string[]; tags: CoachTag[]; idea: CoachIdea } {
  const { color, uci, classification: c } = inp;
  const foe = other(color);
  const tags: CoachTag[] = [];
  const wrong: string[] = [];
  const playedIsBest = inp.bestMove === uci;

  const playedLine = inp.topLines.find((l) => l.uci[0] === uci);
  const pv = inp.afterLines?.[0]?.uci ?? playedLine?.uci.slice(1) ?? [];
  const replyUci = pv[0] ?? null;
  let replySan: string | null = null;
  if (replyUci) {
    const s = sanOf(inp.fenAfter, replyUci);
    if (s) replySan = label(s, foe);
  }
  const after = replySan ? `After ${replySan}` : 'Afterwards';

  const bestLine = inp.topLines[0];
  const mateAgainst = mateIn(inp.evalAfter, foe);
  const bestMate = bestLine ? mateIn(bestLine.score, color) : null;
  let bestMv: ReturnType<Chess['move']> | null = null;
  let bestAfterFen: string | null = null;
  if (inp.bestMove) {
    try {
      const bg = new Chess(inp.fenBefore);
      bestMv = uciMove(bg, inp.bestMove);
      bestAfterFen = bg.fen();
    } catch {
      /* ignore */
    }
  }

  const done = (idea: CoachIdea, headline: string, extra?: string): { headline: string; wrong: string[]; tags: CoachTag[]; idea: CoachIdea } => {
    if (extra) wrong.push(extra);
    if (c === 'miss' && !headline.startsWith('You missed')) headline = headline.replace(/^This /, "You missed the chance to punish your opponent's mistake. This ");
    return { headline, wrong, tags, idea };
  };

  // 1. allowing checkmate
  if (mateAgainst !== null && mateAgainst > 0) {
    wrong.push(
      pick(seed, [
        `${after} your opponent has a forced checkmate and you cannot stop it.`,
        `Your opponent can now force checkmate, starting with ${replySan ?? 'a check'}.`,
      ]),
    );
    tags.push('mate');
    return done('mate_allowed', pick(seed, ['This lets your opponent force checkmate.', 'This walks into a forced checkmate.']));
  }

  // 2. a piece left hanging
  let hang: ReturnType<typeof hangingPieces> = [];
  try {
    const before = new Set(hangingPieces(inp.fenBefore, color).map((h) => h.square));
    hang = hangingPieces(inp.fenAfter, color).filter((h) => !before.has(h.square));
  } catch {
    /* ignore */
  }
  if (hang.length) {
    const h = hang[0];
    let defended = false;
    try {
      defended = new Chess(inp.fenAfter).attackers(h.square, color).length > 0;
    } catch {
      /* ignore */
    }
    const by = cheapestAttacker(inp.fenAfter, h.square, foe);
    wrong.push(
      defended
        ? `Your ${PIECE_NAME[h.piece]} on ${h.square} is attacked${by ? ` by ${by}` : ''} more often than it is defended, so the trade goes against you.`
        : `Your ${PIECE_NAME[h.piece]} on ${h.square} is left hanging${by ? `: ${by} can simply take it` : ' with nothing to protect it'}.`,
    );
    const ex = exchangeText(exchangeOf(inp.fenAfter, pv, color));
    if (replySan && ex) wrong.push(`${after} ${ex}.`);
    tags.push('free_piece');
    return done('hanging', pick(seed, [`This leaves your ${PIECE_NAME[h.piece]} hanging.`, `This puts your ${PIECE_NAME[h.piece]} where it can be captured.`, `This drops your ${PIECE_NAME[h.piece]}.`]));
  }

  // 3. missed mate / missed material or tactic by the best move
  if (!playedIsBest && bestMate !== null && bestMate > 0 && bestSan) {
    wrong.push(pick(seed, [`You had a forced checkmate: ${bestSan} starts it.`, `${bestSan} led to a forced checkmate, and this move lets your opponent off the hook.`]));
    tags.push('mate');
    return done('missed_mate', pick(seed, ['You missed a forced checkmate.', 'You missed the chance to force checkmate.']));
  }
  if (!playedIsBest && bestMv) {
    let playedCaptures = false;
    try {
      playedCaptures = !!new Chess(inp.fenBefore).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).captured;
    } catch {
      /* ignore */
    }
    const bestFork = bestAfterFen ? findFork(bestAfterFen, bestMv.to as Square) : null;
    if (bestMv.captured && !playedCaptures && see(inp.fenBefore, bestMv.to as Square) >= 1) {
      wrong.push(`You could have won the ${PIECE_NAME[bestMv.captured]} on ${bestMv.to} with ${bestMv.san}, and this move lets it go.`);
      tags.push('free_piece');
      return done('missed_material', pick(seed, [`This misses a free ${PIECE_NAME[bestMv.captured]}.`, `You missed a chance to win a ${PIECE_NAME[bestMv.captured]}.`]));
    }
    if (bestFork) {
      wrong.push(`${bestMv.san} would have forked the ${bestFork.targets.map((t) => PIECE_NAME[t.piece]).join(' and the ')}, winning material.`);
      tags.push('threat');
      return done('missed_material', 'You missed a fork.');
    }
  }

  // 4. what the opponent's best reply does
  const ex = exchangeOf(inp.fenAfter, pv, color);
  const exText = exchangeText(ex);
  const tactic = replyUci ? replyTactic(inp.fenAfter, replyUci, color) : null;
  if (tactic && (tactic.idea !== 'threat' || ex.net >= 1 || inp.winLoss >= 10)) {
    wrong.push(`${after} your opponent ${tactic.text}${exText ? `, and ${exText}` : ''}.`);
    tags.push('threat');
    const heads: Record<string, string[]> = {
      fork: ['This walks into a fork.', 'This allows a fork.'],
      pin: ['This allows a pin.', 'This lets a piece get pinned.'],
      skewer: ['This allows a skewer.'],
      discovered: ['This allows a discovered attack.'],
      back_rank: ['This leaves your back rank weak.', 'This allows a back-rank tactic.'],
      double_attack: ['This allows a double attack.'],
      threat: ['This lets your opponent gain time with a threat.', 'This hands your opponent a tempo.'],
    };
    return done(tactic.idea, pick(seed, heads[tactic.idea]));
  }
  if (exText && replySan) {
    wrong.push(`${after} ${exText}.`);
    tags.push('free_piece');
    return done('material', pick(seed, ['This loses material.', 'This costs you material.', 'This gives away material.']));
  }

  // 5. positional ideas: compare the line after the played move with the line after the best move
  let playedFen = inp.fenAfter;
  if (replyUci) playedFen = playAll(inp.fenAfter, [replyUci]);
  let bestFen: string | null = null;
  if (bestAfterFen) {
    const reply = inp.topLines[0]?.uci?.[1];
    bestFen = reply ? playAll(bestAfterFen, [reply]) : bestAfterFen;
  }
  const ideas = staticIdeas(inp, playedFen, bestFen);
  const top = ideas[0];
  if (top) {
    const text = IDEA_TEXT[top.idea];
    const bits = replyUci ? replyBits(inp.fenAfter, replyUci) : [];
    if (replySan && bits.length) wrong.push(`${after} your opponent ${list(bits)}.`);
    let detail = pick(seed, text.detail, 2);
    if (top.idea === 'castling') {
      const rights = (f: string) => ((f.split(' ')[2] ?? '-').match(color === 'w' ? /[KQ]/g : /[kq]/g) ?? []).length;
      if (rights(inp.fenBefore) > rights(inp.fenAfter) && !inp.san.startsWith('O-O')) detail = 'This costs you the right to castle, so your king has to stay in the middle.';
    }
    wrong.push(detail);
    const next = ideas.find((i) => i.idea !== top.idea && i.score >= 2);
    if (next && wrong.length < 3) wrong.push(pick(seed, IDEA_TEXT[next.idea].detail, 3));
    return done(top.idea, pick(seed, text.headline));
  }

  // 6. king walks, wasted checks, no clear idea
  if (inp.san.startsWith('K') && !inp.san.startsWith('O')) {
    wrong.push('Moving the king here takes away its shelter and wastes time.');
    return done('king_safety', 'This weakens your king.');
  }
  if (inp.san.includes('+') && c !== 'miss') {
    wrong.push('The check does not achieve anything and only helps your opponent.');
    return done('initiative', 'This check goes nowhere.');
  }
  const it = IDEA_TEXT.initiative;
  const bits = replyUci ? replyBits(inp.fenAfter, replyUci) : [];
  if (replySan && bits.length) wrong.push(`${after} your opponent ${list(bits)}.`);
  else if (replySan) wrong.push(`${after} your opponent simply improves their position.`);
  wrong.push(pick(seed, it.detail, 2));
  if (bestSan && !playedIsBest) void 0;
  return done('initiative', inp.winBefore >= 60 && inp.winAfter >= 40 ? 'This lets part of your advantage slip.' : pick(seed, it.headline));
}
