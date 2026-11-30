import { useMemo, useState } from 'react';
import { bookMoves, lookupOpening } from '../lib/openings';
import './OpeningExplorer.css';

interface Props {
  fen: string;
  /** UCI of the move actually played in the game from this position, if any. */
  playedUci?: string;
  onPlay: (uci: string) => void;
}

export function OpeningExplorer({ fen, playedUci, onPlay }: Props) {
  const [open, setOpen] = useState(true);
  const moves = useMemo(() => bookMoves(fen), [fen]);
  const cur = lookupOpening(fen);
  if (!moves.length) return null;
  return (
    <div className="opening-explorer" data-testid="opening-explorer">
      <button className="oe-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>Opening explorer</span>
        <span className="oe-sub">book moves</span>
        <span className="grow" />
        <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="oe-body">
          {cur && (
            <div className="oe-cur">
              <b>{cur.eco}</b> {cur.name}
            </div>
          )}
          <ul className="oe-list">
            {moves.map((m) => (
              <li key={m.uci}>
                <button data-testid="oe-move" className={m.uci === playedUci ? 'oe-move played' : 'oe-move'} onClick={() => onPlay(m.uci)}>
                  <span className="oe-san">{m.san}</span>
                  <span className="oe-name">
                    {m.eco} {m.name}
                  </span>
                  {m.uci === playedUci && <span className="oe-tag">played</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
