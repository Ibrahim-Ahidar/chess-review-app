import { useMemo, useState } from 'react';
import type { GameReview } from '../types';
import { CLASSIFICATIONS, CLASSIFICATION_INFO } from '../types';
import { ClassIcon, NamedIcon } from './common';
import { summarizeGame } from '../lib/summary';
import './SummaryCard.css';

function CoachSummarySection({ review, white, black }: { review: GameReview; white: string; black: string }) {
  const sums = useMemo(() => summarizeGame(review), [review]);
  const [tab, setTab] = useState<'w' | 'b'>(review.meta.mySide ?? 'w');
  const cur = sums[tab];
  return (
    <div className="coach-summary" data-testid="coach-summary">
      <h3>Coach's summary</h3>
      <div className="cs-tabs">
        {(['w', 'b'] as const).map((t) => (
          <button key={t} type="button" className={'cs-tab' + (tab === t ? ' active' : '')} onClick={() => setTab(t)}>
            {t === 'w' ? white : black}
          </button>
        ))}
      </div>
      <p className="cs-headline">{cur.headline}</p>
      {cur.paragraphs.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      {cur.lessons.length > 0 && (
        <>
          <div className="cs-lessons-title">What to practice</div>
          <ul>
            {cur.lessons.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Result icon and text from the PGN headers and last move, or null when the result is unknown. */
function resultInfo(review: GameReview): { icon: string; text: string } | null {
  const h = review.meta.headers ?? {};
  const res = h.Result ?? h.result;
  const term = (h.Termination ?? h.termination ?? '').toLowerCase();
  const last = review.sans[review.sans.length - 1] ?? '';
  if (res === '1-0' || res === '0-1') {
    const side = res === '1-0' ? 'white' : 'black';
    const name = side === 'white' ? 'White' : 'Black';
    if (last.endsWith('#')) return { icon: 'checkmate_' + side, text: name + ' won by checkmate' };
    if (term.includes('resign')) return { icon: 'resign_' + (side === 'white' ? 'black' : 'white'), text: name + ' won, opponent resigned' };
    return { icon: 'winner', text: name + ' won' };
  }
  if (res === '1/2-1/2') return { icon: 'draw_white', text: 'Draw' };
  return null;
}

export function SummaryCard({ review, white, black, elapsed }: { review: GameReview; white: string; black: string; elapsed?: number | null }) {
  const s = review.summary;
  const result = resultInfo(review);
  return (
    <div className="panel summary" data-testid="summary">
      <div className="sum-head">
        <div>
          <div className="muted small">White</div>
          <div className="pname">{white}</div>
          <div className="acc" data-testid="acc-w">
            {s.accuracy.w.toFixed(1)}
          </div>
          <div className="muted small">accuracy · est. {s.rating.w}</div>
        </div>
        <div>
          <div className="muted small">Black</div>
          <div className="pname">{black}</div>
          <div className="acc" data-testid="acc-b">
            {s.accuracy.b.toFixed(1)}
          </div>
          <div className="muted small">accuracy · est. {s.rating.b}</div>
        </div>
      </div>
      {result && (
        <div className="result" data-testid="result">
          <NamedIcon name={result.icon} size={22} fallback={result.text} /> <span>{result.text}</span>
        </div>
      )}
      <table className="counts">
        <tbody>
          {CLASSIFICATIONS.filter((c) => s.counts.w[c] + s.counts.b[c] > 0).map((c) => (
            <tr key={c}>
              <td className="cw">{s.counts.w[c]}</td>
              <td className="cl">
                <ClassIcon c={c} size={16} /> {CLASSIFICATION_INFO[c].label}
              </td>
              <td className="cb">{s.counts.b[c]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {s.opening && (
        <div className="opening" data-testid="opening">
          {s.opening.eco} {s.opening.name}
        </div>
      )}
      <CoachSummarySection review={review} white={white} black={black} />
      {elapsed != null && (
        <div className="muted small" data-testid="review-time">
          Reviewed in {elapsed.toFixed(1)} s
        </div>
      )}
    </div>
  );
}
