import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { createEngine } from '../hooks/engine';
import type { EngineSettings, LiveEngine } from '../types';
import { playSound, soundFor } from '../hooks/sound';
import { STRENGTH_PRESETS, strengthConfig, type StrengthId } from '../lib/playStrength';
import { Board } from './Board';
import './PlayEngine.css';

interface Props {
  startFen: string;
  onExit: () => void;
  engineMode: EngineSettings['engine'];
}

interface Ply {
  san: string;
  from: string;
  to: string;
}

type Color = 'w' | 'b';

function replay(startFen: string, plies: Ply[]): Chess {
  const g = new Chess(startFen);
  for (const p of plies) g.move({ from: p.from, to: p.to, promotion: 'q' });
  return g;
}

function outcome(g: Chess, resigned: boolean, user: Color): string | null {
  if (resigned) return 'You resigned. Engine wins.';
  if (g.isCheckmate()) return g.turn() === user ? 'Checkmate. Engine wins.' : 'Checkmate. You win!';
  if (g.isStalemate()) return 'Draw by stalemate.';
  if (g.isThreefoldRepetition()) return 'Draw by threefold repetition.';
  if (g.isInsufficientMaterial()) return 'Draw by insufficient material.';
  if (g.isDrawByFiftyMoves()) return 'Draw by the fifty-move rule.';
  if (g.isDraw()) return 'Draw.';
  return null;
}

export function PlayEngine({ startFen, onExit, engineMode }: Props) {
  const sideToMove = useMemo<Color>(() => (startFen.split(' ')[1] === 'b' ? 'b' : 'w'), [startFen]);
  const [user, setUser] = useState<Color>(sideToMove);
  const [strength, setStrength] = useState<StrengthId>('casual');
  const [started, setStarted] = useState(false);
  const [plies, setPlies] = useState<Ply[]>([]);
  const [flipped, setFlipped] = useState(sideToMove === 'b');
  const [thinking, setThinking] = useState(false);
  const [resigned, setResigned] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const engineRef = useRef<LiveEngine | null>(null);

  const game = useMemo(() => replay(startFen, plies), [startFen, plies]);
  const fen = game.fen();
  const result = outcome(game, resigned, user);
  const engineTurn = started && !result && game.turn() !== user;

  // the dedicated engine is created on first use and terminated on unmount
  useEffect(() => {
    return () => {
      engineRef.current?.terminate();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!engineTurn) return;
    if (!engineRef.current) engineRef.current = createEngine(engineMode);
    const cfg = strengthConfig(strength);
    const h = engineRef.current.bestMove(fen, cfg.options, cfg.movetime);
    let stale = false;
    setThinking(true);
    h.promise
      .then((uci) => {
        if (stale) return;
        setThinking(false);
        if (!uci) return;
        try {
          const g = new Chess(fen);
          const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
          playSound(soundFor(m.san));
          setPlies((p) => [...p, { san: m.san, from: m.from, to: m.to }]);
        } catch {
          setEngineError('Engine returned an illegal move.');
        }
      })
      .catch((e: Error) => {
        if (stale || e.message === 'cancelled') return;
        setThinking(false);
        setEngineError(e.message);
      });
    return () => {
      stale = true;
      h.cancel();
      setThinking(false);
    };
  }, [engineTurn, fen, strength]);

  const onMove = (from: string, to: string, promotion?: string): boolean => {
    if (!started || result || game.turn() !== user) return false;
    try {
      const g = new Chess(fen);
      const m = g.move({ from, to, promotion });
      playSound(soundFor(m.san));
      setPlies((p) => [...p, { san: m.san, from: m.from, to: m.to }]);
      return true;
    } catch {
      return false;
    }
  };

  const undo = () => {
    if (thinking || plies.length === 0) return;
    let n = plies.length;
    do {
      n--;
    } while (n > 0 && replay(startFen, plies.slice(0, n)).turn() !== user);
    setResigned(false);
    setPlies(plies.slice(0, n));
  };

  const restart = () => {
    setPlies([]);
    setResigned(false);
    setEngineError(null);
  };

  const begin = () => {
    setFlipped(user === 'b');
    setStarted(true);
  };

  const lastPly = plies[plies.length - 1];
  const last = lastPly ? { from: lastPly.from, to: lastPly.to } : null;
  const firstWhite = sideToMove === 'w';
  const moveText = plies
    .map((p, i) => {
      const white = firstWhite ? i % 2 === 0 : i % 2 === 1;
      const num = Math.floor((i + (firstWhite ? 0 : 1)) / 2) + 1;
      if (white) return `${num}. ${p.san}`;
      return i === 0 ? `${num}... ${p.san}` : p.san;
    })
    .join(' ');

  if (!started) {
    return (
      <div className="play-overlay" data-testid="play-engine">
        <div className="play-card">
          <h2>Play from here</h2>
          <div className="play-row">
            <span>Play as</span>
            {(['w', 'b'] as const).map((c) => (
              <button key={c} className={user === c ? 'primary' : ''} data-testid={`play-color-${c}`} onClick={() => setUser(c)}>
                {c === 'w' ? 'White' : 'Black'}
              </button>
            ))}
          </div>
          <div className="play-row">
            <span>Strength</span>
            <select value={strength} data-testid="play-strength" onChange={(e) => setStrength(e.target.value as StrengthId)}>
              {STRENGTH_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="play-row">
            <button className="primary" data-testid="play-start" onClick={begin}>
              Start
            </button>
            <button onClick={onExit} data-testid="play-cancel">
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  const status = result ?? (thinking ? 'Engine thinking…' : game.turn() === user ? 'Your turn' : 'Engine to move');

  return (
    <div className="play-overlay" data-testid="play-engine">
      <div className="play-main">
        <Board fen={fen} flipped={flipped} last={last} onMove={onMove} />
        <div className="play-side">
          <h2>Play vs Stockfish</h2>
          <div className="muted small">
            You are {user === 'w' ? 'White' : 'Black'} · {STRENGTH_PRESETS.find((p) => p.id === strength)?.label}
          </div>
          <div className={'play-status' + (result ? ' over' : '')} data-testid="play-status" role="status">
            {status}
          </div>
          {engineError && <div className="error">{engineError}</div>}
          <div className="play-moves" data-testid="play-moves">
            {moveText}
          </div>
          <div className="play-buttons">
            <button onClick={undo} disabled={thinking || plies.length === 0} data-testid="play-undo">
              Undo
            </button>
            <button onClick={() => setResigned(true)} disabled={!!result} data-testid="play-resign">
              Resign
            </button>
            <button onClick={restart} data-testid="play-restart">
              Restart
            </button>
            <button onClick={() => setFlipped((f) => !f)} data-testid="play-flip">
              Flip
            </button>
            <button className="primary" onClick={onExit} data-testid="play-exit">
              Exit
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
