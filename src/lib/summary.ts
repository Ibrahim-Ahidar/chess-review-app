import type { GameReview, MoveReview } from '../types';

export interface CoachSummary {
  headline: string;
  paragraphs: string[];
  lessons: string[];
}

type Side = 'w' | 'b';
type Phase = 'opening' | 'middlegame' | 'endgame';
const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];
const BAD = new Set(['mistake', 'miss', 'blunder']);
const PIECES: Record<string, string> = { N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };

/** Deterministic template pick so the same game always reads the same. */
function pick<T>(opts: T[], seed: number): T {
  return opts[Math.abs(seed) % opts.length];
}

function pieceCount(fen: string): number {
  const board = fen.split(' ')[0];
  let n = 0;
  for (const ch of board) if (/[nbrqNBRQ]/.test(ch)) n++;
  return n;
}

function movePhases(moves: MoveReview[]): Phase[] {
  let endgame = false;
  return moves.map((m) => {
    if (!endgame && pieceCount(m.fenAfter) <= 6) endgame = true;
    if (endgame) return 'endgame';
    return m.moveNumber <= 12 ? 'opening' : 'middlegame';
  });
}

function describeMove(m: MoveReview): string {
  const p = PIECES[m.san[0]];
  return p ? `${m.san} with the ${p}` : m.san;
}

function lossWords(loss: number): string {
  if (loss >= 40) return 'threw away most of the advantage';
  if (loss >= 25) return 'swung the game badly';
  return 'was a real setback';
}

function join(xs: string[]): string {
  return xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
}

/** Plain-language coach report for one player. No raw numbers apart from move numbers. */
export function summarizeSide(review: GameReview, side: Side, name?: string): CoachSummary {
  const who = name || (side === 'w' ? 'White' : 'Black');
  const opp = side === 'w' ? 'Black' : 'White';
  const moves = review.moves;
  const phases = movePhases(moves);
  const mine = moves.filter((m) => m.color === side);
  const seed = review.sans.length + (side === 'w' ? 0 : 7);
  const paragraphs: string[] = [];
  const lessons: string[] = [];

  if (mine.length === 0) {
    return { headline: `${who} did not make a move.`, paragraphs: [], lessons: [] };
  }

  const count = (c: string) => mine.filter((m) => m.classification === c).length;
  const blunders = count('blunder');
  const mistakes = count('mistake');
  const misses = count('miss');
  const strong = count('brilliant') + count('great');
  const acc = review.summary.accuracy[side];

  let headline: string;
  if (blunders === 0 && mistakes + misses === 0) {
    headline = pick([`A clean, confident game from ${who}.`, `${who} played a very tidy game.`], seed);
  } else if (acc >= 80) {
    headline = pick([`A solid game from ${who}, with a few things to tidy up.`, `${who} played well overall but let a few chances slip.`], seed);
  } else if (acc >= 60) {
    headline = pick([`A mixed game for ${who}: good ideas, but some costly errors.`, `${who} had good moments, but a few mistakes decided the game.`], seed);
  } else {
    headline = pick([`A tough game for ${who}. Let us look at what went wrong.`, `${who} struggled in this one, but there is plenty to learn.`], seed);
  }

  // Opening
  const book = mine.filter((m) => m.isBook || m.classification === 'book');
  const opening = review.summary.opening;
  const firstOff = moves.find((m) => !m.isBook && m.classification !== 'book');
  const bookText = opening ? `The game began as the ${opening.name}.` : 'The game did not follow a well-known opening.';
  let openText: string;
  if (book.length === 0) {
    openText = pick(['You were out of the usual opening theory almost immediately.', 'You left the well-known paths from the very first moves.'], seed);
  } else if (firstOff) {
    openText = pick(
      [`You followed opening theory until move ${firstOff.moveNumber}.`, `Your opening knowledge held up until move ${firstOff.moveNumber}, then you were on your own.`],
      seed,
    );
  } else {
    openText = 'You stayed in known opening theory for the whole game.';
  }
  paragraphs.push(`${bookText} ${openText}`);

  // Phases
  const phaseNotes: string[] = [];
  const good: Phase[] = [];
  const bad: Phase[] = [];
  for (const ph of PHASES) {
    const ms = mine.filter((m) => phases[m.ply - 1] === ph);
    if (ms.length < 2) continue;
    const errs = ms.filter((m) => BAD.has(m.classification)).length;
    const avgLoss = ms.reduce((s, m) => s + m.winLoss, 0) / ms.length;
    if (errs === 0 && avgLoss < 4) good.push(ph);
    else if (errs >= 1 && (avgLoss >= 8 || errs >= 2)) bad.push(ph);
  }
  if (good.length) phaseNotes.push(`You played the ${join(good)} well and kept control.`);
  if (bad.length) phaseNotes.push(`You lost control in the ${join(bad)}.`);
  if (!phaseNotes.length) phaseNotes.push('No single phase stood out; the quality was fairly even throughout.');
  paragraphs.push(phaseNotes.join(' '));

  // Turning point
  const worst = moves.reduce<MoveReview | null>((b, m) => (!b || m.winLoss > b.winLoss ? m : b), null);
  if (worst && worst.winLoss >= 15) {
    const text =
      worst.color === side
        ? `The turning point came on move ${worst.moveNumber}. Your ${describeMove(worst)} ${lossWords(worst.winLoss)}.` +
          (worst.bestSan ? ` ${worst.bestSan} was the better idea.` : '')
        : `The turning point came on move ${worst.moveNumber}, when ${opp} played ${describeMove(worst)}, which ${lossWords(worst.winLoss)}. That was your chance.`;
    paragraphs.push(text);
  } else {
    paragraphs.push('There was no dramatic turning point; the game was decided by small differences.');
  }

  // Patterns
  const pat: string[] = [];
  if (blunders) pat.push(blunders === 1 ? 'You made one blunder.' : `You made ${blunders} blunders.`);
  if (mistakes) pat.push(mistakes === 1 ? 'There was also one clear mistake.' : `There were also ${mistakes} clear mistakes.`);
  const hung = mine.filter((m) => BAD.has(m.classification) && m.coach?.idea === 'hanging').length;
  if (hung) pat.push('At least once you left a piece hanging.');
  const missedChances = mine.filter((m) => {
    const prev = moves[m.ply - 2];
    return prev && prev.color !== side && BAD.has(prev.classification) && (m.winLoss >= 10 || m.classification === 'miss');
  }).length;
  if (missedChances || misses) pat.push(`${opp} gave you chances, but you did not always take them.`);
  if (strong) pat.push('You also found some excellent moves along the way, well done.');
  if (pat.length) paragraphs.push(pat.join(' '));

  // Lessons
  if (blunders || hung) lessons.push('Before every move, check which of your pieces are undefended and what your opponent can capture.');
  if (missedChances || misses) lessons.push('After each opponent move, ask what changed: did they leave something loose or weaken their king?');
  if (bad.includes('opening') || book.length === 0) lessons.push('Develop your pieces, fight for the center and castle early before starting any attack.');
  if (bad.includes('endgame')) lessons.push('Practice basic endgames: king activity and passed pawns decide most of them.');
  if (bad.includes('middlegame') && lessons.length < 3) lessons.push("In the middlegame, look for the opponent's threats first, then for your own plan.");
  if (mistakes && lessons.length < 3) lessons.push("When a move looks good, spend a moment looking for the opponent's best reply before you play it.");
  if (lessons.length === 0) lessons.push('Keep doing what you are doing, and try harder positions against stronger opponents.');
  return { headline, paragraphs, lessons: lessons.slice(0, 3) };
}

export function summarizeGame(review: GameReview): { w: CoachSummary; b: CoachSummary } {
  return {
    w: summarizeSide(review, 'w', review.meta.white || 'White'),
    b: summarizeSide(review, 'b', review.meta.black || 'Black'),
  };
}
