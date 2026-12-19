import { memo, useMemo, useState, useEffect } from 'react';
import { Chessboard, defaultArrowOptions } from 'react-chessboard';
import { Chess } from 'chess.js';
import type { Classification } from '../types';
import { CLASSIFICATION_INFO } from '../types';
import { ClassIcon } from './common';

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
}

interface Props {
  fen: string;
  flipped: boolean;
  /** last move squares to highlight */
  last?: { from: string; to: string; cls?: Classification } | null;
  /** cls null = analysis pending (spinner) */
  badge?: { square: string; cls: Classification | null } | null;
  arrows?: BoardArrow[];
  /** phone portrait: bolder last-move tint, larger badge, thicker arrows */
  compact?: boolean;
  /** return true if the move was accepted */
  onMove: (from: string, to: string, promotion?: string) => boolean;
}

export const Board = memo(function Board({ fen, flipped, last, badge, arrows, compact, onMove }: Props) {
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => setSel(null), [fen]);

  const targets = useMemo(() => {
    if (!sel) return new Map<string, boolean>();
    try {
      const g = new Chess(fen);
      const m = new Map<string, boolean>();
      for (const mv of g.moves({ square: sel as never, verbose: true })) m.set(mv.to, !!mv.captured || mv.flags.includes('e'));
      return m;
    } catch {
      return new Map<string, boolean>();
    }
  }, [sel, fen]);

  const squareStyles = useMemo(() => {
    const st: Record<string, React.CSSProperties> = {};
    if (last) {
      const c = last.cls ? CLASSIFICATION_INFO[last.cls].color : '#f7c631';
      st[last.from] = { background: compact ? 'rgba(255, 213, 52, 0.55)' : 'rgba(247, 198, 49, 0.38)' };
      st[last.to] = { background: hexA(c, 0.45) };
    }
    if (sel) st[sel] = { background: 'rgba(20, 130, 200, 0.5)' };
    return st;
  }, [last, sel, compact]);

  const arrowOpts = useMemo(
    () => (arrows ?? []).map((a) => ({ startSquare: a.from, endSquare: a.to, color: compact ? 'rgba(255, 140, 0, 0.75)' : a.color })),
    [arrows, compact],
  );

  const tryMove = (from: string, to: string): boolean => {
    let promo: string | undefined;
    try {
      const g = new Chess(fen);
      const p = g.get(from as never);
      if (p?.type === 'p' && (to[1] === '8' || to[1] === '1')) promo = 'q';
    } catch {
      /* ignore */
    }
    return onMove(from, to, promo);
  };

  return (
    <div className="board" data-testid="board" data-fen={fen}>
      <Chessboard
        options={{
          position: fen,
          boardOrientation: flipped ? 'black' : 'white',
          squareStyles,
          arrows: arrowOpts,
          ...(compact
            ? {
                arrowOptions: { ...defaultArrowOptions, arrowWidthDenominator: 3.6, activeArrowWidthMultiplier: 1 },
                alphaNotationStyle: { fontSize: 11, fontWeight: 700 },
                numericNotationStyle: { fontSize: 11, fontWeight: 700 },
              }
            : {}),
          animationDurationInMs: 180,
          allowDrawingArrows: true,
          clearArrowsOnClick: true,
          darkSquareStyle: { backgroundColor: 'var(--sq-dark)' },
          lightSquareStyle: { backgroundColor: 'var(--sq-light)' },
          darkSquareNotationStyle: { color: 'var(--sq-light)', fontWeight: 600 },
          lightSquareNotationStyle: { color: 'var(--sq-dark)', fontWeight: 600 },
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            setSel(null);
            if (!targetSquare || sourceSquare === targetSquare) return false;
            return tryMove(sourceSquare, targetSquare);
          },
          onSquareClick: ({ piece, square }) => {
            if (sel && targets.has(square)) {
              setSel(null);
              tryMove(sel, square);
              return;
            }
            if (piece) {
              let turn = 'w';
              try {
                turn = new Chess(fen).turn();
              } catch {
                /* ignore */
              }
              const isWhitePiece = piece.pieceType.startsWith('w');
              if (isWhitePiece === (turn === 'w')) {
                setSel(sel === square ? null : square);
                return;
              }
            }
            setSel(null);
          },
          squareRenderer: ({ square, children }) => (
            <div className="sq" data-square={square}>
              {children}
              {sel && targets.has(square) && <span className={'dot' + (targets.get(square) ? ' cap' : '')} />}
              {badge && badge.square === square && (
                <span className="badge" data-testid={badge.cls ? 'badge' : 'badge-pending'}>
                  {badge.cls ? <ClassIcon c={badge.cls} size={compact ? 28 : 24} /> : <span className="spin" />}
                </span>
              )}
            </div>
          ),
        }}
      />
    </div>
  );
});

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
