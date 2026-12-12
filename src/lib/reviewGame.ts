import { Chess } from 'chess.js';
import type {
  AnalysisEngine,
  Classification,
  EngineSettings,
  GameMeta,
  GameReview,
  MoveReview,
  PositionAnalysis,
} from '../types';
import { CLASSIFICATIONS } from '../types';
import { classifyMove } from './classify';
import { explainMove } from './explain';
import { estimateRating, gameAccuracy, moveAccuracy } from './accuracy';
import { hashGame } from './hash';
import { isTerminal, terminalAnalysis } from './terminal';
import { isBookPosition, openingFor } from './openings';
import { winPercentWhite } from './winprob';
import { EngineClient } from '../engine/EngineClient';
import { getPool } from '../engine/EnginePool';

export interface ReviewInput {
  startFen: string;
  sans: string[];
  meta: GameMeta;
}

export interface ReviewProgress {
  /** positions analyzed so far (0..plies+1) */
  done: number;
  total: number;
  /** newly finished move review, if any */
  move?: MoveReview;
  /** analysis of the position that just finished */
  position?: PositionAnalysis;
}

function uciOf(m: { from: string; to: string; promotion?: string }): string {
  return m.from + m.to + (m.promotion ?? '');
}

/** Classify and explain one move from the analyses of the positions before and after it. */
export function reviewSingleMove(
  fenBefore: string,
  uci: string,
  analysisBefore: PositionAnalysis,
  analysisAfter: PositionAnalysis,
  prevMove?: MoveReview | null,
  bookSoFar = false,
): MoveReview {
  const g = new Chess(fenBefore);
  const color = g.turn();
  const moveNumber = g.moveNumber();
  const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const fenAfter = g.fen();
  const prevCaptureSquare = prevMove && /x/.test(prevMove.san) ? prevMove.to : null;

  const r = classifyMove({
    fenBefore,
    fenAfter,
    uci,
    color,
    before: analysisBefore,
    after: analysisAfter,
    prevClassification: prevMove?.classification,
    prevCaptureSquare,
    bookSoFar,
  });

  const bestMove = analysisBefore.bestMove ?? analysisBefore.lines[0]?.uci[0] ?? null;
  let bestSan: string | null = null;
  if (bestMove) {
    try {
      bestSan = new Chess(fenBefore).move({ from: bestMove.slice(0, 2), to: bestMove.slice(2, 4), promotion: bestMove[4] }).san;
    } catch {
      bestSan = null;
    }
  }

  const explanation = explainMove({
    afterLines: analysisAfter.lines,
    fenBefore,
    fenAfter,
    uci,
    san: mv.san,
    color,
    classification: r.classification,
    winBefore: r.winBefore,
    winAfter: r.winAfter,
    winLoss: r.winLoss,
    evalBefore: r.evalBefore,
    evalAfter: r.evalAfter,
    bestMove,
    topLines: analysisBefore.lines,
  });

  return {
    ply: 0,
    moveNumber,
    color,
    san: mv.san,
    uci,
    from: mv.from,
    to: mv.to,
    fenBefore,
    fenAfter,
    evalBefore: r.evalBefore,
    evalAfter: r.evalAfter,
    winBefore: r.winBefore,
    winAfter: r.winAfter,
    winLoss: r.winLoss,
    bestMove,
    bestSan,
    classification: r.classification,
    accuracy: moveAccuracy(r.winLoss),
    explanation,
    topLines: analysisBefore.lines,
    isBook: r.isBook,
  };
}

export const BOOK_MAX_PLY = 20;
const BOOK_GAP_MAX_LOSS = 5; // win% loss, i.e. up to "good" (never inaccuracy or worse)
export const BOOK_SOUND_MAX_PLY = 10;

/**
 * Extend Book labelling past the first position missing from the opening DB. After the
 * contiguous book prefix, a gap of up to 2 plies is also Book when the position right after
 * the gap is in the DB (a transposition), every gap move loses <= 5 win% and none is worse
 * than "good", and the ply is <= BOOK_MAX_PLY. Mutates and returns `moves`.
 */
export function extendBook(moves: MoveReview[]): MoveReview[] {
  let end = 0; // number of leading book plies
  while (end < moves.length && moves[end].isBook) end++;
  if (end === 0) return moves;
  const mark = (m: MoveReview) => {
    m.isBook = true;
    m.classification = 'book';
    m.explanation = 'Book move. A standard opening move.';
  };
  for (;;) {
    let found = -1;
    for (let gap = 1; gap <= 2; gap++) {
      const j = end + gap - 1; // index of the move that re-enters the DB
      if (j >= moves.length || j + 1 > BOOK_MAX_PLY) break;
      const gapMoves = moves.slice(end, j + 1);
      if (!gapMoves.every((m) => m.winLoss <= BOOK_GAP_MAX_LOSS)) break;
      if (isBookPosition(moves[j].fenAfter)) {
        found = j;
        break;
      }
    }
    if (found < 0) {
      // No transposition: the opening DB is sparse past move 2-3, so keep sound moves
      // (loss <= 5, i.e. good or better) as Book through the early opening (ply <= BOOK_SOUND_MAX_PLY), but only
      // after a named opening of at least 4 plies was established.
      if (end < 4) break;
      const m = moves[end];
      if (!m || end + 1 > BOOK_SOUND_MAX_PLY || m.winLoss > BOOK_GAP_MAX_LOSS) break;
      mark(m);
      end++;
      continue;
    }
    for (let k = end; k <= found; k++) mark(moves[k]);
    end = found + 1;
  }
  return moves;
}

function emptyCounts(): Record<Classification, number> {
  const o = {} as Record<Classification, number>;
  for (const c of CLASSIFICATIONS) o[c] = 0;
  return o;
}

/**
 * Review a whole game. Analyzes positions 0..N sequentially and reports each move as soon as
 * the positions before and after it are done.
 */
export function reviewGame(
  input: ReviewInput,
  settings: EngineSettings,
  engine: AnalysisEngine,
  onProgress?: (p: ReviewProgress) => void,
): { promise: Promise<GameReview>; cancel: () => void } {
  let cancelled = false;
  let cancelPool: () => void = () => undefined;

  const promise = (async (): Promise<GameReview> => {
    const g = new Chess(input.startFen);
    const fens = [g.fen()];
    const ucis: string[] = [];
    for (const san of input.sans) {
      const m = g.move(san);
      ucis.push(uciOf(m));
      fens.push(g.fen());
    }
    const total = fens.length;
    const positions: (PositionAnalysis | undefined)[] = new Array(total).fill(undefined);
    const moves: MoveReview[] = [];
    let bookSoFar = true;

    // Book prefix: positions 0..k-1 only matter as "before" of book moves, so use a lower depth.
    let k = 0;
    while (k + 1 < total && isBookPosition(fens[k + 1])) k++;
    const BOOK_DEPTH = 12;
    const depthFor = (i: number) =>
      settings.mode === 'depth' ? (i < k - 1 ? Math.min(settings.depth, BOOK_DEPTH) : settings.depth) : undefined;

    // Engine lanes: a pool in the browser, otherwise the single engine given.
    const lanes: AnalysisEngine[] = engine instanceof EngineClient && typeof Worker !== 'undefined' ? getPool(settings).engines : (engine.lanes ?? [engine]);
    const handles = new Set<{ cancel: () => void }>();
    cancelPool = () => {
      for (const h of handles) h.cancel();
    };

    const todo: number[] = [];
    for (let i = 0; i < total; i++) {
      if (isTerminal(fens[i])) positions[i] = terminalAnalysis(fens[i]);
      else todo.push(i);
    }

    let emitted = 0;
    const emit = () => {
      while (emitted < total && positions[emitted]) {
        const i = emitted;
        const pa = positions[i] as PositionAnalysis;
        let move: MoveReview | undefined;
        if (i > 0) {
          const prev = moves[i - 2] ?? null;
          move = reviewSingleMove(fens[i - 1], ucis[i - 1], positions[i - 1] as PositionAnalysis, pa, prev, bookSoFar);
          move.ply = i;
          if (!move.isBook) bookSoFar = false;
          moves.push(move);
        }
        emitted++;
        onProgress?.({ done: emitted, total, move, position: pa });
      }
    };

    // Workers pull small contiguous chunks in game order: warm hash inside a chunk, and the
    // finished prefix advances steadily so progress stays smooth.
    const CHUNK = 3;
    let cursor = 0;
    const lane = async (eng: AnalysisEngine) => {
      for (;;) {
        if (cancelled) throw new Error('cancelled');
        const from = cursor;
        if (from >= todo.length) return;
        cursor = from + CHUNK;
        for (const i of todo.slice(from, from + CHUNK)) {
          if (cancelled) throw new Error('cancelled');
          const h = eng.analyze(fens[i], {
            depth: depthFor(i),
            movetime: settings.mode === 'time' ? settings.movetime : undefined,
            multipv: settings.multipv,
          });
          handles.add(h);
          try {
            positions[i] = await h.promise;
          } finally {
            handles.delete(h);
          }
          if (cancelled) throw new Error('cancelled');
          emit();
        }
      }
    };
    emit(); // leading terminal positions (rare)
    try {
      await Promise.all(lanes.map((l) => lane(l)));
    } catch (e) {
      cancelled = true;
      cancelPool();
      throw e;
    }
    emit();

    extendBook(moves);
    const winsWhite = (positions as PositionAnalysis[]).map((p) => winPercentWhite(p.lines[0]?.score ?? { type: 'cp', value: 0 }));
    const acc = moves.map((m) => m.accuracy);
    const counts = { w: emptyCounts(), b: emptyCounts() };
    for (const m of moves) counts[m.color][m.classification]++;
    const accuracy = { w: gameAccuracy(winsWhite, acc, 'w'), b: gameAccuracy(winsWhite, acc, 'b') };
    const id = await hashGame(input.startFen, ucis, settings);
    return {
      id,
      meta: input.meta,
      sans: input.sans,
      moves,
      positions: positions as PositionAnalysis[],
      summary: {
        accuracy,
        counts,
        rating: { w: estimateRating(accuracy.w), b: estimateRating(accuracy.b) },
        opening: openingFor(fens),
      },
      settings,
      createdAt: Date.now(),
    };
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      cancelPool();
    },
  };
}
