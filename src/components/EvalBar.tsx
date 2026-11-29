import type { Score } from '../types';
import { scoreText, whiteShare } from './common';

export function EvalBar({ score, flipped }: { score: Score | null; flipped: boolean }) {
  const w = whiteShare(score);
  const text = scoreText(score);
  const whiteAhead = w >= 50;
  return (
    <div className={'evalbar' + (flipped ? ' flipped' : '')} data-testid="evalbar" data-white={w.toFixed(1)}>
      <div className="evalbar-white" style={{ height: `${w}%` }} />
      <span className={'evalbar-text ' + (whiteAhead ? 'at-white' : 'at-black')} data-testid="evalbar-text">
        {text.replace(/^\+/, '')}
      </span>
    </div>
  );
}
