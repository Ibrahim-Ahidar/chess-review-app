import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { listHistory, getReview } from '../lib/cache';
import { collectPuzzles, filterPuzzles, isCorrect, moveUci, type Puzzle } from '../lib/puzzles';
import { playSound, soundFor } from '../hooks/sound';
import { CLASSIFICATION_INFO, type GameReview } from '../types';
import { Board } from './Board';
import './PuzzlePage.css';
import { TopbarMenu } from './TopbarMenu';
import * as Ic from './NavIcons';

interface Props {
  onBack: () => void;
}

type Status = 'ask' | 'wrong' | 'solved' | 'shown';

function applyUci(fen: string, uci: string): { fen: string; san: string; from: string; to: string } | null {
  try {
    const g = new Chess(fen);
    const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { fen: g.fen(), san: m.san, from: m.from, to: m.to };
  } catch {
    return null;
  }
}

export function PuzzlePage({ onBack }: Props) {
  const [all, setAll] = useState<Puzzle[] | null>(null);
  const [blundersOnly, setBlundersOnly] = useState(false);
  const [side, setSide] = useState<'w' | 'b' | 'both'>('both');
  const [idx, setIdx] = useState(0);
  const [fen, setFen] = useState('');
  const [status, setStatus] = useState<Status>('ask');
  const [hint, setHint] = useState(false);
  const [last, setLast] = useState<{ from: string; to: string } | null>(null);
  const [score, setScore] = useState({ first: 0, total: 0 });
  const counted = useRef(false);
  const timers = useRef<number[]>([]);

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  useEffect(() => {
    void (async () => {
      const items = await listHistory();
      const reviews = (await Promise.all(items.map((i) => getReview(i.id)))).filter((r): r is GameReview => !!r);
      setAll(collectPuzzles(reviews));
    })();
    return clearTimers;
  }, []);

  const puzzles = useMemo(() => filterPuzzles(all ?? [], { blundersOnly, side }), [all, blundersOnly, side]);
  const p: Puzzle | undefined = puzzles[idx];

  useEffect(() => setIdx(0), [blundersOnly, side]);

  useEffect(() => {
    clearTimers();
    counted.current = false;
    setStatus('ask');
    setHint(false);
    setLast(null);
    setFen(p ? p.fen : '');
  }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** count the puzzle in the session score once, on the first attempt */
  const count = (firstTry: boolean) => {
    if (counted.current) return;
    counted.current = true;
    setScore((s) => ({ first: s.first + (firstTry ? 1 : 0), total: s.total + 1 }));
  };

  const playOut = (startFen: string, rest: string[]) => {
    let f = startFen;
    rest.forEach((u, i) => {
      timers.current.push(
        window.setTimeout(() => {
          const r = applyUci(f, u);
          if (!r) return;
          f = r.fen;
          setFen(r.fen);
          setLast({ from: r.from, to: r.to });
          playSound(soundFor(r.san));
        }, 700 * (i + 1)),
      );
    });
  };

  const onMove = (from: string, to: string, promo?: string): boolean => {
    if (!p || (status !== 'ask' && status !== 'wrong')) return false;
    const uci = moveUci(from, to, promo);
    const r = applyUci(fen, uci);
    if (!r) return false;
    if (isCorrect(p, uci)) {
      count(true);
      setFen(r.fen);
      setLast({ from: r.from, to: r.to });
      playSound(soundFor(r.san));
      setStatus('solved');
      if (uci.slice(0, 4) === p.solution.slice(0, 4)) playOut(r.fen, p.line.slice(1, 4));
      return true;
    }
    count(false);
    setStatus('wrong');
    return false;
  };

  const showSolution = () => {
    if (!p) return;
    const r = applyUci(p.fen, p.solution);
    if (!r) return;
    clearTimers();
    count(false);
    setFen(r.fen);
    setLast({ from: r.from, to: r.to });
    setStatus('shown');
    playOut(r.fen, p.line.slice(1, 4));
  };

  const next = () => setIdx((i) => (puzzles.length ? (i + 1) % puzzles.length : 0));

  const done = status === 'solved' || status === 'shown';
  const hintSq = p && hint && !done ? p.solution.slice(0, 2) : null;

  return (
    <div className="page puzzle-page">
      <header className="topbar">
        <h1>Practise your mistakes</h1>
        <TopbarMenu items={[{ key: 'back', label: 'Back', icon: <Ic.IconBack />, onClick: onBack }]} />
      </header>
      <main className="puzzle-main" data-testid="puzzles">
        {all === null && <div className="muted">Loading…</div>}
        {all !== null && all.length === 0 && (
          <div className="muted" data-testid="puzzle-empty">
            No mistakes found in your saved reviews yet. Review a game first.
          </div>
        )}
        {all !== null && all.length > 0 && (
          <>
            <div className="puzzle-board" data-testid="puzzle-board" data-solution={p?.solution}>
              {p && (
                <Board
                  fen={fen || p.fen}
                  flipped={p.side === 'b'}
                  last={hintSq ? { from: hintSq, to: hintSq } : last}
                  onMove={onMove}
                />
              )}
            </div>
            <div className="puzzle-side">
              <div className="puzzle-filters">
                <label>
                  <input type="checkbox" checked={blundersOnly} onChange={(e) => setBlundersOnly(e.target.checked)} />
                  Blunders only
                </label>
                <label>
                  Side
                  <select value={side} onChange={(e) => setSide(e.target.value as 'w' | 'b' | 'both')}>
                    <option value="both">Both</option>
                    <option value="w">White</option>
                    <option value="b">Black</option>
                  </select>
                </label>
              </div>
              <div className="puzzle-score" data-testid="puzzle-score">
                Solved first try: {score.first} / {score.total}
              </div>
              {!p && <div className="muted">No puzzles match these filters.</div>}
              {p && (
                <>
                  <div className="puzzle-prompt">Find the better move</div>
                  <div>{p.side === 'w' ? 'White' : 'Black'} to move</div>
                  <div className="muted small">
                    Puzzle {idx + 1} / {puzzles.length} · {p.gameTitle} · {new Date(p.date).toLocaleDateString()} · you
                    played {p.playedSan} ({CLASSIFICATION_INFO[p.classification].label})
                  </div>
                  {status === 'wrong' && (
                    <div className="puzzle-fb bad" data-testid="puzzle-wrong">
                      Not quite, try again
                    </div>
                  )}
                  {status === 'solved' && (
                    <div className="puzzle-fb ok" data-testid="puzzle-correct">
                      Correct!
                    </div>
                  )}
                  {status === 'shown' && <div className="puzzle-fb info">Solution shown</div>}
                  <div className="puzzle-actions">
                    {!done && (
                      <>
                        <button onClick={() => setHint(true)} disabled={hint}>
                          Hint
                        </button>
                        <button onClick={showSolution} data-testid="puzzle-solution">Show solution</button>
                      </>
                    )}
                    {done && (
                      <button className="primary" onClick={next} data-testid="puzzle-next">
                        Next
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
