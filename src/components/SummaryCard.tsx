import type { GameReview } from '../types';
import { CLASSIFICATIONS, CLASSIFICATION_INFO } from '../types';
import { ClassIcon } from './common';

export function SummaryCard({ review, white, black, elapsed }: { review: GameReview; white: string; black: string; elapsed?: number | null }) {
  const s = review.summary;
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
      {elapsed != null && (
        <div className="muted small" data-testid="review-time">
          Reviewed in {elapsed.toFixed(1)} s
        </div>
      )}
    </div>
  );
}
