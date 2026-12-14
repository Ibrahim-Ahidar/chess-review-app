import { useEffect, useState } from 'react';
import { deleteReview, listHistory, type HistoryItem } from '../lib/cache';
import { TopbarMenu } from './TopbarMenu';
import * as Ic from './NavIcons';

interface Props {
  onOpen: (id: string) => void;
  onBack: () => void;
  onPractise: () => void;
}

export function HistoryPage({ onOpen, onBack, onPractise }: Props) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const refresh = () => void listHistory().then(setItems);
  useEffect(refresh, []);

  return (
    <div className="page history-page">
      <header className="topbar">
        <h1>History</h1>
        <TopbarMenu
          items={[
            { key: 'practise', label: 'Practise mistakes', icon: <Ic.IconPuzzle />, onClick: onPractise, testid: 'practise-mistakes' },
            { key: 'new', label: 'New review', icon: <Ic.IconPlus />, onClick: onBack },
          ]}
        />
      </header>
      <main className="history-main" data-testid="history">
        {items === null && <div className="muted">Loading…</div>}
        {items?.length === 0 && <div className="muted">No reviewed games yet.</div>}
        {items?.map((it) => (
          <div className="hist-row" key={it.id} data-testid="history-row">
            <button className="hist-open" onClick={() => onOpen(it.id)}>
              <div className="hist-names">
                {it.white} vs {it.black}
              </div>
              <div className="muted small">
                {new Date(it.date).toLocaleString()} · {Math.ceil(it.plies / 2)} moves
                {it.opening ? ` · ${it.opening}` : ''}
              </div>
            </button>
            <div className="hist-acc">
              <span>{it.accuracy.w.toFixed(1)}</span>
              <span className="muted"> / </span>
              <span>{it.accuracy.b.toFixed(1)}</span>
            </div>
            <button
              className="del"
              title="Delete"
              data-testid="history-delete"
              onClick={() => {
                void deleteReview(it.id).then(refresh);
              }}
            >
              ×
            </button>
          </div>
        ))}
      </main>
    </div>
  );
}
