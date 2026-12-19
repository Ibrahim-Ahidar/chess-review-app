import type { TreeNode } from '../state/tree';
import { CLASSIFICATION_INFO } from '../types';
import { ClassIcon, scoreText, whiteShare } from './common';
import { useCoach } from './CoachPanel';

interface Props {
  node: TreeNode;
  analyzing: boolean;
  retrying: boolean;
  /** full text (bottom sheet) instead of the clamped strip text */
  full?: boolean;
}

/** Label such as "Nf3 is a best move", shared by the desktop panel head and the mobile bubble. */
export function moveLabel(san: string, label: string): string {
  const l = label.toLowerCase();
  if (l === 'best') return `${san} is the best move`;
  const noun = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(l) ? l : `${l} move`;
  return `${san} is ${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;
}

/** Eval pill: dark when the side to move is worse, light when better. */
function EvalPill({ node }: { node: TreeNode }) {
  const r = node.review!;
  const share = whiteShare(r.evalAfter);
  const whiteToMove = node.fen.split(' ')[1] !== 'b';
  const worse = whiteToMove ? share < 50 : share > 50;
  return (
    <span className={'eval-pill ' + (worse ? 'dark' : 'light')} data-testid="eval-pill">
      {scoreText(r.evalAfter)}
    </span>
  );
}

export function CoachBubble({ node, analyzing, retrying, full }: Props) {
  const coach = useCoach(node);
  const r = node.review;
  let head: React.ReactNode;
  let text = '';
  if (retrying) {
    head = <span className="cb-title">Find the best move</span>;
    text = 'Play the move you think is best, or open the panel below to show the answer.';
  } else if (!node.parent) {
    head = <span className="cb-title">Start position</span>;
    text = 'Step through the moves with the strip below, or play your own on the board.';
  } else if (!r) {
    head = <span className="cb-title">{node.san}</span>;
    text = analyzing ? 'Analyzing…' : 'Not analyzed yet.';
  } else {
    const info = CLASSIFICATION_INFO[r.classification];
    head = (
      <>
        <ClassIcon c={r.classification} size={28} />
        <span className="cb-title" style={{ color: info.color }} data-testid="bubble-label">
          {moveLabel(r.san, info.label)}
        </span>
        <EvalPill node={node} />
      </>
    );
    if (coach) {
      const parts = [coach.headline, ...(coach.wrong ?? []), ...(coach.better ?? [])];
      text = full ? parts.join('\n\n') : parts.join(' ');
    } else text = r.explanation;
  }
  return (
    <div className={'coach-bubble' + (full ? ' full' : '')} data-testid="coach-bubble">
      <div className="cb-head">{head}</div>
      <p className="cb-text" data-testid="bubble-text">
        {text}
      </p>
    </div>
  );
}
