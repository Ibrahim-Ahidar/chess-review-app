import { memo } from 'react';
import type { TreeNode } from '../state/tree';
import { whiteShare } from './common';
import { CLASSIFICATION_INFO } from '../types';

const DOT = new Set(['mistake', 'blunder', 'miss', 'brilliant']);

export const EvalGraph = memo(function EvalGraph({ nodes, curPly, onJump }: { nodes: TreeNode[]; ver?: number; curPly: number; onJump: (n: TreeNode) => void }) {
  const W = 1000;
  const H = 100;
  const n = nodes.length;
  if (n === 0) return null;
  const x = (i: number) => (i / n) * W;
  const ys: (number | undefined)[] = new Array(n + 1).fill(undefined);
  const startScore = nodes[0].review?.evalBefore ?? nodes[0].parent?.analysis?.lines[0]?.score;
  if (startScore) ys[0] = H - (whiteShare(startScore) / 100) * H;
  nodes.forEach((nd, i) => {
    const s = nd.review?.evalAfter ?? nd.analysis?.lines[0]?.score;
    if (s) ys[i + 1] = H - (whiteShare(s) / 100) * H;
  });
  const pts = ys.flatMap((y, i) => (y === undefined ? [] : [{ x: x(i), y }]));
  const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = pts.length > 1 ? `${pts[0].x},${H} ${line} ${pts[pts.length - 1].x.toFixed(1)},${H}` : '';
  const click = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const idx = Math.round(((e.clientX - r.left) / r.width) * n);
    onJump(idx <= 0 ? nodes[0].parent! : nodes[Math.min(n, idx) - 1]);
  };
  return (
    <div className="evalgraph" data-testid="evalgraph" onClick={click}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <rect className="eg-bg" x="0" y="0" width={W} height={H} />
        {area && <polygon className="eg-area" points={area} />}
        <line className="eg-mid" x1="0" x2={W} y1={H / 2} y2={H / 2} strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        {line && <polyline className="eg-line" points={line} fill="none" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
        <line className="eg-cursor" x1={x(curPly)} x2={x(curPly)} y1="0" y2={H} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {nodes.map((nd, i) =>
        nd.review && DOT.has(nd.review.classification) && ys[i + 1] !== undefined ? (
          <span
            key={nd.id}
            className="graph-dot"
            data-testid="graph-dot"
            style={{
              left: `${(x(i + 1) / W) * 100}%`,
              top: `${(ys[i + 1]! / H) * 100}%`,
              background: CLASSIFICATION_INFO[nd.review.classification].color,
            }}
          />
        ) : null,
      )}
    </div>
  );
});
