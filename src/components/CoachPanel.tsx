import { useMemo } from 'react';
import type { Coach, CoachTag, PvLine } from '../types';
import { CLASSIFICATION_INFO } from '../types';
import type { TreeNode } from '../state/tree';
import { ClassIcon, NamedIcon, scoreText } from './common';
import { explainMoveFull } from '../lib/explain';

const TAG_LABEL: Record<CoachTag, string> = {
  threat: 'Threat',
  free_piece: 'Free piece',
  mate: 'Mate',
  fast_win: 'Fast win',
  critical: 'Critical',
  sharp: 'Sharp',
  alternative: 'Alternative',
  take_back: 'Take back',
};

const coachCache = new WeakMap<object, Coach | null>();

function coachFor(node: TreeNode): Coach | null {
  const r = node.review;
  if (!r) return null;
  if (r.coach) return r.coach;
  const hit = coachCache.get(r);
  if (hit !== undefined) return hit;
  let c: Coach | null = null;
  try {
    c = explainMoveFull({ ...r, afterLines: node.analysis?.lines }).coach;
  } catch {
    c = null;
  }
  coachCache.set(r, c);
  return c;
}

/** Compute explanations for finished moves in idle time so stepping through a review does no chess work. */
export function prewarmCoaches(nodes: TreeNode[]): () => void {
  let i = 0;
  let stop = false;
  const ric: (cb: () => void) => number = (cb) =>
    typeof requestIdleCallback === 'function' ? requestIdleCallback(cb, { timeout: 500 }) : window.setTimeout(cb, 16);
  const cic = (h: number) => (typeof cancelIdleCallback === 'function' ? cancelIdleCallback(h) : clearTimeout(h));
  let h = 0;
  const step = () => {
    if (stop) return;
    const t0 = performance.now();
    while (i < nodes.length && performance.now() - t0 < 8) coachFor(nodes[i++]);
    if (i < nodes.length) h = ric(step);
  };
  h = ric(step);
  return () => {
    stop = true;
    cic(h);
  };
}

export function useCoach(node: TreeNode): Coach | null {
  const r = node.review;
  const after = node.analysis?.lines;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => coachFor(node), [node, r, after]);
}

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
  const coach = useCoach(node);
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
      {coach ? (
        <div className="explain" data-testid="explanation">
          <p className="coach-headline">{coach.headline}</p>
          {coach.tags && coach.tags.length > 0 && (
            <div className="tags" data-testid="coach-tags">
              {coach.tags.map((t) => (
                <span key={t} className="tag" data-tag={t}>
                  <NamedIcon name={t} size={16} fallback={TAG_LABEL[t]} /> {TAG_LABEL[t]}
                </span>
              ))}
            </div>
          )}
          {coach.wrong && coach.wrong.length > 0 && (
            <div className="coach-sec wrong">
              <h4>What went wrong</h4>
              {coach.wrong.map((t, i) => (
                <p key={i}>{t}</p>
              ))}
            </div>
          )}
          {coach.better && coach.better.length > 0 && (
            <div className="coach-sec better">
              <h4>{coach.wrong ? 'What to do instead' : 'Why it works'}</h4>
              {coach.better.map((t, i) => (
                <p key={i}>{t}</p>
              ))}
            </div>
          )}
          {coach.line?.map((l, i) => (
            <div className="coach-line" key={i} data-testid="coach-line">
              <span className="muted small">{l.label}</span>
              <div className="chips">
                {l.sans.map((s, j) => (
                  <span key={j} className="chip">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="explain" data-testid="explanation">
          {r.explanation}
        </p>
      )}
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
