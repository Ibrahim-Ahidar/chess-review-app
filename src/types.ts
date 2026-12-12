/** Shared types for the chess review core. All scores are from White's point of view. */

export interface Score {
  type: 'cp' | 'mate';
  /** centipawns, or moves to mate (positive = White mates, negative = Black mates) */
  value: number;
}

export interface PvLine {
  multipv: number;
  depth: number;
  score: Score;
  uci: string[];
  san: string[];
}

export interface PositionAnalysis {
  fen: string;
  depth: number;
  lines: PvLine[];
  /** UCI best move or null if the position is terminal */
  bestMove: string | null;
}

export type Classification =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder'
  | 'forced';

/** Display order for summaries. */
export const CLASSIFICATIONS: Classification[] = [
  'brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder',
];

export const CLASSIFICATION_INFO: Record<Classification, { label: string; symbol: string; color: string; iconFile: string }> = {
  book: { label: 'Book', symbol: '\u{1F4D6}', color: '#a88865', iconFile: 'book.svg' },
  brilliant: { label: 'Brilliant', symbol: '!!', color: '#1baca6', iconFile: 'brilliant.svg' },
  great: { label: 'Great', symbol: '!', color: '#5c8bb0', iconFile: 'great_find.svg' },
  best: { label: 'Best', symbol: '★', color: '#98bc4a', iconFile: 'best.svg' },
  excellent: { label: 'Excellent', symbol: '\u{1F44D}', color: '#98bc4a', iconFile: 'excellent.svg' },
  good: { label: 'Good', symbol: '✓', color: '#97af8b', iconFile: 'good.svg' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', color: '#f7c631', iconFile: 'inaccuracy.svg' },
  mistake: { label: 'Mistake', symbol: '?', color: '#e58f2a', iconFile: 'mistake.svg' },
  miss: { label: 'Miss', symbol: '✖', color: '#ff7769', iconFile: 'missed_win.svg' },
  blunder: { label: 'Blunder', symbol: '??', color: '#ca3431', iconFile: 'blunder.svg' },
  forced: { label: 'Forced', symbol: '⚡', color: '#97af8b', iconFile: 'forced.svg' },
};

export type CoachTag = 'threat' | 'free_piece' | 'mate' | 'fast_win' | 'critical' | 'sharp' | 'alternative' | 'take_back';

/** The main chess idea a coach explanation is about. */
export type CoachIdea =
  | 'mate_allowed' | 'missed_mate' | 'hanging' | 'material' | 'missed_material'
  | 'fork' | 'pin' | 'skewer' | 'discovered' | 'back_rank' | 'double_attack' | 'threat'
  | 'center' | 'development' | 'castling' | 'king_safety' | 'open_file' | 'outpost' | 'activity'
  | 'bad_bishop' | 'doubled_pawns' | 'isolated_pawn' | 'passed_pawn' | 'initiative'
  | 'good_move';

export interface Coach {
  /** the main idea behind the explanation */
  idea?: CoachIdea;
  headline: string;
  /** what went wrong, concrete sentences */
  wrong?: string[];
  /** what to do instead, or what the move achieves */
  better?: string[];
  line?: { label: string; sans: string[] }[];
  tags?: CoachTag[];
}

export interface MoveReview {
  /** 1-based ply */
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: Score;
  evalAfter: Score;
  /** win% 0-100 from the mover's point of view */
  winBefore: number;
  winAfter: number;
  /** max(0, win% of best - win% of played), mover POV */
  winLoss: number;
  bestMove: string | null;
  bestSan: string | null;
  classification: Classification;
  /** 0-100 */
  accuracy: number;
  explanation: string;
  /** structured coach explanation (older cached reviews lack it) */
  coach?: Coach;
  /** engine lines for fenBefore */
  topLines: PvLine[];
  isBook: boolean;
}

export interface GameMeta {
  white: string;
  black: string;
  mySide: 'w' | 'b' | null;
  startFen: string;
  headers: Record<string, string>;
}

export interface EngineSettings {
  mode: 'depth' | 'time';
  depth: number;
  movetime: number;
  threads: number;
  hash: number;
  multipv: number;
  /** where full game reviews run: native Stockfish on the server, or WASM in the browser */
  engine: 'server' | 'browser';
}

export function defaultSettings(): EngineSettings {
  const hc = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
  return { mode: 'depth', depth: 18, movetime: 1000, threads: Math.max(1, hc - 1), hash: 256, multipv: 3, engine: 'server' };
}

export interface GameSummary {
  accuracy: { w: number; b: number };
  counts: { w: Record<Classification, number>; b: Record<Classification, number> };
  rating: { w: number; b: number };
  opening: { eco: string; name: string } | null;
}

export interface GameReview {
  /** cache key (see lib/hash.ts) */
  id: string;
  meta: GameMeta;
  sans: string[];
  moves: MoveReview[];
  /** length = plies + 1 */
  positions: PositionAnalysis[];
  summary: GameSummary;
  settings: EngineSettings;
  createdAt: number;
}

export interface AnalyzeOptions {
  depth?: number;
  movetime?: number;
  multipv?: number;
}

/** Engine-agnostic interface used by the review pipeline. */
export interface AnalysisEngine {
  /** Optional parallel lanes: reviewGame analyzes one position per lane at a time. */
  lanes?: AnalysisEngine[];
  analyze(
    fen: string,
    opts: AnalyzeOptions,
    onInfo?: (a: PositionAnalysis) => void,
  ): { promise: Promise<PositionAnalysis>; cancel: () => void };
}

/** Engine used by live analysis, play-vs-engine and the review queue (WASM or server WebSocket). */
export interface LiveEngine extends AnalysisEngine {
  bestMove(
    fen: string,
    uciOptions: Record<string, string | number | boolean>,
    movetime: number,
  ): { promise: Promise<string | null>; cancel: () => void };
  /** Infinite analysis; returns stop(). */
  startInfinite(fen: string, multipv: number, onUpdate: (a: PositionAnalysis) => void): () => void;
  cancelAll(): void;
  setOptions(s: Partial<EngineSettings>): void;
  terminate(): void;
}
