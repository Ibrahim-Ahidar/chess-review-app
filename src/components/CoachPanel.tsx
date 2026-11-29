import type { PvLine } from '../types';
import { CLASSIFICATION_INFO } from '../types';
import type { TreeNode } from '../state/tree';
import { ClassIcon, scoreText } from './common';

export interface RetryState {
  state: 'idle' | 'correct' | 'wrong';
  shown: boolean;
}

interface Props {
  node: TreeNode;
  analyzing: boolean;
  onPlayLine: (from: TreeNode, line: PvLine) => void;
  retry: RetryState | null;
  canRetry: boolean;
  onRetry: () => void;
  onShowAnswer: () => void;
  onExitRetry: () => void;
}

export function CoachPanel({ node, analyzing, onPlayLine, retry, canRetry, onRetry, onShowAnswer, onExitRetry }: Props) {
  const r = node.review;
  if (!node.parent) {
    return (
      <div className="panel coach" data-testid="coach">
        <div className="muted">Start position. Step through the moves, or play your own on the board to explore.</div>
      </div>
    );
  }
  if (retry) {
    return (
      <div className="panel coach" data-testid="coach">
        <div className="coach-head">
          <strong>Retry: find the best move</strong>
        </div>
        {retry.state === 'idle' && <p>Play the move you think is best in this position.</p>}
        {retry.state === 'wrong' && <p className="bad">Not the best move. Try again, or show the answer.</p>}
        {retry.state === 'correct' && <p className="good">Correct! That is the engine's top move.</p>}
        {retry.shown && r?.bestSan && (
          <p>
            Best was <strong>{r.bestSan}</strong>.
          </p>
        )}
        <div className="row">
          {!retry.shown && retry.state !== 'correct' && (
            <button data-testid="show-answer" onClick={onShowAnswer}>
              Show answer
            </button>
          )}
          <button onClick={onExitRetry}>Exit retry</button>
        </div>
      </div>
    );
  }
  if (!r) {
    return (
      <div className="panel coach" data-testid="coach">
        <div className="coach-head">
          <strong>{node.san}</strong>
        </div>
        <div className="muted">{analyzing ? 'Analyzing…' : 'Not analyzed yet.'}</div>
      </div>
    );
  }
  const info = CLASSIFICATION_INFO[r.classification];
  const parent = node.parent;
  return (
    <div className="panel coach" data-testid="coach">
      <div className="coach-head">
        <ClassIcon c={r.classification} size={26} />
        <span className="coach-label" style={{ color: info.color }} data-testid="coach-label">
          {r.san} is {/^[aeiou]/i.test(info.label) ? 'an' : 'a'} {info.label.toLowerCase()}
        </span>
      </div>
      <p className="explain" data-testid="explanation">
        {r.explanation}
      </p>
      <div className="evals">
        <span>
          Before <b data-testid="eval-before">{scoreText(r.evalBefore)}</b>
        </span>
        <span>
          After <b data-testid="eval-after">{scoreText(r.evalAfter)}</b>
        </span>
        {r.bestSan && r.bestMove !== r.uci && (
          <span>
            Best <b className="best">{r.bestSan}</b>
          </span>
        )}
      </div>
      <div className="row">
        {canRetry && (
          <button data-testid="retry-btn" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
      {r.topLines.length > 0 && (
        <div className="lines" data-testid="toplines">
          <div className="muted small">Engine lines before this move (click to play)</div>
          {r.topLines.slice(0, 3).map((l) => (
            <button key={l.multipv} className="line" data-testid="topline" onClick={() => onPlayLine(parent, l)}>
              <span className="line-eval">{scoreText(l.score)}</span>
              <span className="line-san">{l.san.slice(0, 8).join(' ')}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
