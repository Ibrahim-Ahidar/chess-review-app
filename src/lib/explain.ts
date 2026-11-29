import { Chess, type Color, type Square } from 'chess.js';
import type { Classification, Coach, CoachTag, PvLine, Score } from '../types';
import { CLASSIFICATION_INFO } from '../types';
import { findFork, hangingPieces, threatenedPieces, materialBalance, other, PIECE_NAME, PIECE_VALUE, playLine, see, withTurn } from './material';
import { winPercent } from './winprob';
import { lookupOpening } from './openings';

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

function article(piece: string): string {
  return `the ${piece}`;
}

function materialPhrase(n: number): string {
  const v = Math.round(Math.abs(n));
  if (v >= 9) return 'the queen';
  if (v >= 5) return v === 5 ? 'a rook' : 'a rook and more';
  if (v >= 3) return 'a piece';
  if (v === 2) return 'two pawns';
  return 'a pawn';
}

function edgePhrase(bal: number): string {
  const n = Math.round(bal);
  if (n >= 9) return 'a huge material edge';
  if (n >= 5) return 'a big material edge';
  if (n >= 3) return 'an extra piece';
  if (n === 2) return 'a two-pawn edge';
  return 'an extra pawn';
}

function mateIn(s: Score, color: Color): number | null {
  if (s.type !== 'mate') return null;
  const v = color === 'w' ? s.value : -s.value;
  return v;
}

/** Sentence describing what the best move offers. */
function bestTail(inp: ExplainInput, bestSan: string): string {
  const { fenBefore, color, topLines } = inp;
  const best = topLines[0];
  const mate = best ? mateIn(best.score, color) : null;
  if (mate !== null && mate > 0) return `Best was ${bestSan}, which leads to mate in ${mate}.`;
  const g = new Chess(fenBefore);
  let capture: string | null = null;
  try {
    const m = uciMove(g, inp.bestMove!);
    if (m.captured && PIECE_VALUE[m.captured] >= 1) capture = PIECE_NAME[m.captured];
  } catch {
    /* ignore */
  }
  const bw = best ? winPercent(best.score, color) : 50;
  const bal = best ? materialBalance(playLine(fenBefore, best.uci, 4), color) : materialBalance(fenBefore, color);
  if (capture) return `Best was ${bestSan}, which wins the ${capture}.`;
  if (bal >= 1 && bw >= 55) return `Best was ${bestSan}, which keeps ${edgePhrase(bal)}.`;
  if (bw >= 80) return `Best was ${bestSan}, which keeps a winning position.`;
  if (bw >= 60) return `Best was ${bestSan}, which keeps an advantage.`;
  if (bw >= 40) return `Best was ${bestSan}, which keeps the balance.`;
  return `Best was ${bestSan}, which limits the damage.`;
}

function newlyHanging(inp: ExplainInput) {
  const before = new Set(hangingPieces(inp.fenBefore, inp.color).map((h) => h.square));
  return hangingPieces(inp.fenAfter, inp.color).filter((h) => !before.has(h.square));
}

function threatKey(t: { square: string; attacker: string }) {
  return t.square + t.attacker;
}

function threatClause(san: string, t: ReturnType<typeof threatenedPieces>[number]): string {
  return t.kind === 'weaker'
    ? `${san} attacks your ${PIECE_NAME[t.piece]} on ${t.square} with a ${PIECE_NAME[t.attacker]}`
    : `${san} attacks your undefended ${PIECE_NAME[t.piece]} on ${t.square}`;
}

/**
 * Walk the opponent's PV (opponent move, our move, opponent move) and describe the threat the first reply
 * creates (a piece attacked by a cheaper piece, or an undefended piece), plus a follow-up threat that gains more time.
 */
function threatSentence(fenAfter: string, pv: string[], color: Color): string | null {
  try {
    const g = new Chess(fenAfter);
    const seen = new Set(threatenedPieces(fenAfter, color).map(threatKey));
    const m1 = uciMove(g, pv[0]);
    const t1 = threatenedPieces(g.fen(), color).filter((t) => !seen.has(threatKey(t)));
    if (!t1.length) return null;
    const first = t1[0];
    for (const t of threatenedPieces(g.fen(), color)) seen.add(threatKey(t));
    let text = `After ${m1.san} your opponent attacks your ${PIECE_NAME[first.piece]} on ${first.square}${first.kind === 'weaker' ? ` with a ${PIECE_NAME[first.attacker]}` : ' and it is undefended'}, so you have to react`;
    if (pv.length >= 3) {
      uciMove(g, pv[1]);
      const m3 = uciMove(g, pv[2]);
      const t3 = threatenedPieces(g.fen(), color).filter((t) => !seen.has(threatKey(t)));
      if (t3.length) text += `, and ${m3.san} then ${threatClause(m3.san, t3[0]).slice(m3.san.length + 1)}, so your opponent keeps gaining time`;
    }
    return text + '.';
  } catch {
    return null;
  }
}

/** Plain-English explanation of one move (the joined text of the structured coach). */
export function explainMove(inp: ExplainInput): string {
  return explainMoveFull(inp).text;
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

/** Eval from the mover's point of view in plain words. */
function povText(s: Score, color: Color): string {
  const m = mateIn(s, color);
  if (m !== null) return m > 0 ? `mate in ${m} for you` : `mate in ${Math.abs(m)} for your opponent`;
  const pawns = (color === 'w' ? s.value : -s.value) / 100;
  return (pawns >= 0 ? '+' : '') + pawns.toFixed(1);
}

function cheapestAttacker(fen: string, square: Square, by: Color): string | null {
  try {
    const g = new Chess(fen);
    const at = g.attackers(square, by).map((q) => ({ q, t: g.get(q)!.type }));
    if (!at.length) return null;
    at.sort((a, b) => PIECE_VALUE[a.t] - PIECE_VALUE[b.t]);
    return `the ${PIECE_NAME[at[0].t]} on ${at[0].q}`;
  } catch {
    return null;
  }
}

/** What the engine's best move achieves, as short sentences plus tags. */
function bestWhy(inp: ExplainInput): { sentences: string[]; tags: CoachTag[] } {
  const sentences: string[] = [];
  const tags: CoachTag[] = [];
  if (!inp.bestMove) return { sentences, tags };
  try {
    const g = new Chess(inp.fenBefore);
    const mv = uciMove(g, inp.bestMove);
    const foe = other(inp.color);
    const before = new Set(threatenedPieces(inp.fenBefore, foe).map(threatKey));
    const fresh = threatenedPieces(g.fen(), foe).filter((t) => !before.has(threatKey(t)));
    if (mv.captured && see(inp.fenBefore, mv.to as Square) >= 1) tags.push('free_piece');
    if (mv.san.endsWith('#')) sentences.push('It is checkmate.');
    else if (fresh.length) {
      const t = fresh[0];
      sentences.push(`It attacks the ${PIECE_NAME[t.piece]} on ${t.square}${t.kind === 'weaker' ? ` with a ${PIECE_NAME[t.attacker]}` : ' and nothing defends it'}.`);
      tags.push('threat');
    } else if (mv.san.endsWith('+')) {
      sentences.push('It gives check and keeps the initiative.');
      tags.push('threat');
    }
    const hang = hangingPieces(inp.fenBefore, inp.color);
    const moved = hang.find((h) => h.square === mv.from);
    if (moved) {
      sentences.push(`It also moves your ${PIECE_NAME[moved.piece]} on ${mv.from} out of attack.`);
      tags.push('take_back');
    } else if (hang.length && !hangingPieces(g.fen(), inp.color).some((h) => h.square === hang[0].square)) {
      sentences.push(`It saves your ${PIECE_NAME[hang[0].piece]} on ${hang[0].square}, which was hanging.`);
    }
  } catch {
    /* ignore */
  }
  return { sentences, tags };
}

/** Structured explanation of one move, plus its plain text for older consumers. */
export function explainMoveFull(inp: ExplainInput): { text: string; coach: Coach } {
  const coach = buildCoach(inp);
  return { text: [coach.headline, ...(coach.wrong ?? []), ...(coach.better ?? [])].join(' '), coach };
}

function buildCoach(inp: ExplainInput): Coach {
  const { color, classification: c } = inp;
  const label = CLASSIFICATION_INFO[c].label;
  const core = explainCore(inp);
  const negative = c === 'inaccuracy' || c === 'mistake' || c === 'miss' || c === 'blunder';
  const bestSan = inp.bestMove ? sanOf(inp.fenBefore, inp.bestMove) : null;
  const playedIsBest = inp.bestMove === inp.uci;
  const tags = new Set<CoachTag>();
  const lines: { label: string; sans: string[] }[] = [];
  let wrong: string[] | undefined;
  let better: string[] = [];
  let headline: string;

  if (negative) {
    headline = `${inp.san} is ${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label.toLowerCase()}.`;
    const bestAt = core.indexOf(' Best was ');
    const reason = (bestAt >= 0 ? core.slice(label.length + 2, bestAt) : core.slice(label.length + 2)).trim();
    wrong = reason ? [reason] : [];
    if (bestAt >= 0) better.push(core.slice(bestAt + 1).trim());
    const hang = newlyHanging(inp);
    if (hang.length) {
      const by = cheapestAttacker(inp.fenAfter, hang[0].square, other(color));
      if (by) wrong.push(`It is attacked by ${by}.`);
      tags.add('free_piece');
    }
    const pv = inp.afterLines?.[0]?.uci ?? inp.topLines.find((l) => l.uci[0] === inp.uci)?.uci.slice(1) ?? [];
    const ref = sansOf(inp.fenAfter, pv, 5);
    if (ref.length) {
      lines.push({ label: `After ${inp.san}`, sans: ref });
      tags.add('threat');
    }
    wrong.push(
      `Evaluation went from ${povText(inp.evalBefore, color)} to ${povText(inp.evalAfter, color)} (win chance ${Math.round(inp.winBefore)}% to ${Math.round(inp.winAfter)}%).`,
    );
    if (bestSan && !playedIsBest) {
      const w = bestWhy(inp);
      better.push(...w.sentences);
      w.tags.forEach((t) => tags.add(t));
      const bl = sansOf(inp.fenBefore, inp.topLines[0]?.uci ?? [inp.bestMove!], 6);
      if (bl.length) lines.push({ label: `Better: ${bestSan}`, sans: bl });
    }
    if (c === 'miss' && bestSan) tags.add('free_piece');
  } else {
    headline = core;
    const myLine = inp.topLines.find((l) => l.uci[0] === inp.uci) ?? (playedIsBest ? inp.topLines[0] : undefined);
    const sans = myLine ? sansOf(inp.fenBefore, myLine.uci, 6) : [];
    if (sans.length > 1) lines.push({ label: 'Main line', sans });
    if (c !== 'book' && c !== 'forced') {
      const why = bestWhy({ ...inp, bestMove: inp.uci });
      better.push(...why.sentences);
      why.tags.forEach((t) => tags.add(t));
      const mate = myLine ? mateIn(myLine.score, color) : null;
      if (mate !== null && mate > 0) better.push(`This keeps a forced mate in ${mate}.`);
      const second = inp.topLines[1];
      if (playedIsBest && second && winPercent(inp.topLines[0].score, color) - winPercent(second.score, color) >= 15) {
        better.push('Every other move is clearly worse, so this was the only move that holds.');
      }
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
        better.push(`${sSan[0]} is almost as good (${povText(second.score, color)}).`);
        lines.push({ label: `Also good: ${sSan[0]}`, sans: sSan });
      } else if (playedIsBest && bw - sw >= 15) tags.add('critical');
    }
    if (third && Math.abs(bw - winPercent(third.score, color)) >= 30) tags.add('sharp');
  }
  if ([inp.evalBefore, inp.evalAfter, bestLine?.score].some((s) => s && s.type === 'mate')) tags.add('mate');
  const bm = bestLine ? mateIn(bestLine.score, color) : null;
  if (c !== 'book' && ((bm !== null && bm > 0) || (bw >= 92 && inp.winBefore >= 80))) tags.add('fast_win');

  return {
    headline,
    wrong: wrong && wrong.length ? wrong : undefined,
    better: better.length ? better : undefined,
    line: lines.length ? lines : undefined,
    tags: [...tags],
  };
}

/** Rule-based core sentence(s) of one move. */
function explainCore(inp: ExplainInput): string {

  const { classification: c, color, uci, san } = inp;
  const label = CLASSIFICATION_INFO[c].label;
  const bestSan = inp.bestMove ? sanOf(inp.fenBefore, inp.bestMove) : null;
  const playedIsBest = inp.bestMove === uci;
  const g = new Chess(inp.fenBefore);
  let mv;
  try {
    mv = uciMove(g, uci);
  } catch {
    return label + '.';
  }
  const gives = san.endsWith('+') || san.endsWith('#');

  if (c === 'forced') return 'Forced. This is the only legal move.';
  if (c === 'book') {
    const o = lookupOpening(inp.fenAfter);
    return o ? `Book move. ${o.name} (${o.eco}).` : 'Book move. A standard opening move.';
  }

  if (c === 'brilliant') {
    const h = hangingPieces(inp.fenAfter, color).find((x) => PIECE_VALUE[x.piece] >= 3);
    const what = h ? ` the ${PIECE_NAME[h.piece]} on ${h.square}` : ' material';
    return `Brilliant! You sacrifice${what}, but the engine shows it pays off.`;
  }
  const fork = findFork(inp.fenAfter, mv.to);
  if (c === 'great') {
    return `Great move! It was the only move that kept things on track; the alternatives were clearly worse.${gives ? ' It also gives check.' : ''}`;
  }
  if (c === 'best' || c === 'excellent' || c === 'good') {
    const parts: string[] = [];
    if (mv.captured) parts.push(`Captures the ${PIECE_NAME[mv.captured]}.`);
    if (fork) parts.push(`Forks the ${fork.targets.map((t) => PIECE_NAME[t.piece]).join(' and the ')}.`);
    else if (mv.isKingsideCastle() || mv.isQueensideCastle()) parts.push('Castles to safety.');
    else if (gives) parts.push('Gives check.');
    if (c === 'best' && !playedIsBest && bestSan) parts.push(`${bestSan} is equally strong.`);
    if (c === 'best') return `Best move${parts.length ? '. ' + parts.join(' ') : ', the engine\'s top choice.'}`;
    const lead = c === 'excellent' ? 'Excellent move' : 'Good move';
    return `${lead}.${parts.length ? ' ' + parts.join(' ') : ''}${bestSan && !playedIsBest ? ` The engine slightly prefers ${bestSan}.` : ''}`;
  }

  // negative classes: inaccuracy, mistake, miss, blunder
  const reasons: string[] = [];
  const mateAgainst = mateIn(inp.evalAfter, color === 'w' ? 'b' : 'w');
  const bestLine = inp.topLines[0];
  const bestMate = bestLine ? mateIn(bestLine.score, color) : null;
  const bestG = inp.bestMove ? new Chess(inp.fenBefore) : null;
  let bestMv = null as ReturnType<Chess['move']> | null;
  if (bestG && inp.bestMove) {
    try {
      bestMv = uciMove(bestG, inp.bestMove);
    } catch {
      /* ignore */
    }
  }

  // opponent's best reply to the played move, from the engine PV
  const playedLine = inp.topLines.find((l) => l.uci[0] === uci);
  const pv = inp.afterLines?.[0]?.uci ?? playedLine?.uci.slice(1) ?? [];
  const replyUci = pv[0] ?? null;
  let replySan: string | null = null;
  let replyMv: ReturnType<Chess['move']> | null = null;
  if (replyUci) {
    try {
      const rg = new Chess(inp.fenAfter);
      replyMv = uciMove(rg, replyUci);
      replySan = replyMv.san;
    } catch {
      /* ignore */
    }
  }

  if (mateAgainst !== null && mateAgainst > 0) {
    reasons.push(`This allows mate in ${mateAgainst}${replySan ? `, starting with ${replySan}` : ''}.`);
  } else {
    const hang = newlyHanging(inp);
    if (hang.length) {
      const h = hang[0];
      let defended = false;
      try {
        defended = new Chess(inp.fenAfter).attackers(h.square, color).length > 0;
      } catch {
        /* ignore */
      }
      reasons.push(
        defended
          ? `This leaves the ${PIECE_NAME[h.piece]} on ${h.square} en prise, and you come out behind in the exchange.`
          : `This leaves the ${PIECE_NAME[h.piece]} on ${h.square} undefended.`,
      );
    }
  }
  if (!reasons.length && bestMate !== null && bestMate > 0 && !playedIsBest) {
    reasons.push(`You missed mate in ${bestMate}${bestSan ? ` with ${bestSan}` : ''}.`);
  }
  if (!reasons.length && bestMv) {
    const bestFork = (() => {
      try {
        return findFork(bestG!.fen(), bestMv.to);
      } catch {
        return null;
      }
    })();
    if (bestMv.captured && !mv.captured && see(inp.fenBefore, bestMv.to as Square) >= 1) {
      reasons.push(`You could have won the ${PIECE_NAME[bestMv.captured]} with ${bestMv.san}.`);
    } else if (bestFork) {
      reasons.push(`You missed a fork: ${bestMv.san} attacks the ${bestFork.targets.map((t) => PIECE_NAME[t.piece]).join(' and the ')}.`);
    }
  }
  if (!reasons.length && replySan && pv.length) {
    const replyFork = (() => {
      try {
        const rg = new Chess(inp.fenAfter);
        const m = uciMove(rg, replyUci!);
        return findFork(rg.fen(), m.to);
      } catch {
        return null;
      }
    })();
    const loss = materialBalance(inp.fenAfter, color) - materialBalance(playLine(inp.fenAfter, pv, 2), color);
    if (loss >= 1) reasons.push(`After ${replySan} you lose ${materialPhrase(loss)}.`);
    else if (replyFork) {
      reasons.push(`After ${replySan} your opponent forks your ${replyFork.targets.map((t) => PIECE_NAME[t.piece]).join(' and ')}.`);
    } else if (threatSentence(inp.fenAfter, pv, color)) {
      reasons.push(threatSentence(inp.fenAfter, pv, color)!);
    } else if (replyMv && replyMv.san.endsWith('+') && winPercent(inp.evalAfter, color) < 40) {
      reasons.push(`After ${replySan} your opponent seizes the initiative with check.`);
    }
  }
  if (!reasons.length && playedLine) {
    const bestLine0 = inp.topLines[0];
    const pb = materialBalance(playLine(inp.fenBefore, playedLine.uci, 4), color);
    const bb = bestLine0 ? materialBalance(playLine(inp.fenBefore, bestLine0.uci, 4), color) : pb;
    if (bb - pb >= 1) reasons.push(`Along the best lines this costs you ${materialPhrase(bb - pb)}.`);
  }
  if (!reasons.length) {
    // opponent's reply could fork? check king safety instead
    if (mv.piece === 'k' && !mv.isKingsideCastle() && !mv.isQueensideCastle()) {
      reasons.push('Moving the king here weakens your king safety.');
    } else {
      const rights = (f: string) => f.split(' ')[2].replace('-', '');
      const mine = (r: string) => (color === 'w' ? r.replace(/[a-z]/g, '') : r.replace(/[A-Z]/g, ''));
      if (mine(rights(inp.fenBefore)).length > mine(rights(inp.fenAfter)).length && mv.piece !== 'k') {
        reasons.push('This gives up the right to castle.');
      } else if (fork === null && gives && c !== 'miss') {
        reasons.push('The check does not achieve anything.');
      }
    }
  }
  if (!reasons.length) {
    const wb = inp.winBefore;
    const wa = inp.winAfter;
    const detail =
      wb >= 60 && wa >= 50
        ? 'This lets part of your advantage slip.'
        : wb >= 60
          ? 'This throws away your advantage and lets your opponent back into the game.'
          : wb >= 40 && wa < 40
            ? 'This lets your opponent take over the initiative.'
            : wa < 25
              ? 'This makes your difficult position even worse.'
              : 'This is less accurate than the alternatives.';
    const withReply = replySan && wa < 50 && wb - wa >= 5 ? `After ${replySan} your opponent is better. ` : '';
    reasons.push(c === 'miss' ? "This lets your opponent's mistake go unpunished." : withReply + detail);
  }
  if (c === 'miss' && !reasons[0].startsWith('You missed') && !reasons[0].startsWith('You could')) {
    reasons[0] = "You missed the chance to punish your opponent's mistake. " + reasons[0];
  }
  const tail = bestSan && !playedIsBest ? ' ' + bestTail(inp, bestSan) : '';
  void other;
  void withTurn;
  return `${label}. ${reasons[0]}${tail}`;
}
