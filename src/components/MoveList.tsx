import { memo, useEffect, useRef } from 'react';
import type { GameTree, TreeNode } from '../state/tree';
import { ClassIcon, scoreText } from './common';

interface Props {
  tree: GameTree;
  cur: TreeNode;
  onSelect: (n: TreeNode) => void;
  onDelete: (n: TreeNode) => void;
  pendingIds?: Set<number>;
  /** bumped when review data changes in place, so the memo re-renders */
  ver?: number;
}

function moveNo(n: TreeNode): number {
  const full = parseInt(n.fen.split(' ')[5] ?? '1', 10) || 1;
  return n.color === 'w' ? full : full - 1;
}

function Tok({ n, cur, onSelect, label, pend }: { n: TreeNode; cur: TreeNode; onSelect: (n: TreeNode) => void; label?: string; pend?: Set<number> }) {
  const ref = useRef<HTMLSpanElement>(null);
  const active = n === cur;
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const box = el.closest('.movelist') as HTMLElement | null;
    if (!box) return;
    const br = box.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (er.top < br.top) box.scrollTop += er.top - br.top - 4;
    else if (er.bottom > br.bottom) box.scrollTop += er.bottom - br.bottom + 4;
  }, [active]);
  return (
    <span
      ref={ref}
      className={'tok' + (active ? ' active' : '')}
      data-testid="move"
      data-ply={n.ply}
      onClick={() => onSelect(n)}
      title={n.review ? `${n.review.classification}  ${scoreText(n.review.evalAfter)}` : undefined}
    >
      {label && <span className="tok-no">{label}</span>}
      {n.review ? <ClassIcon c={n.review.classification} size={15} /> : pend?.has(n.id) ? <span className="spin small" data-testid="tok-pending" /> : null}
      <span className="tok-san">{n.san}</span>
      {n.review && <span className="tok-eval">{scoreText(n.review.evalAfter)}</span>}
    </span>
  );
}

/** A variation line, rendered inline with nested variations. */
function Line({ first, cur, onSelect, onDelete, tree, depth, pend }: { pend?: Set<number>; first: TreeNode; cur: TreeNode; onSelect: Props['onSelect']; onDelete: Props['onDelete']; tree: GameTree; depth: number }) {
  const out: React.ReactNode[] = [];
  let n: TreeNode | undefined = first;
  let firstTok = true;
  while (n) {
    const label = n.color === 'w' ? `${moveNo(n)}.` : firstTok ? `${moveNo(n)}...` : undefined;
    out.push(<Tok key={n.id} n={n} cur={cur} onSelect={onSelect} label={label} pend={pend} />);
    firstTok = false;
    const next: TreeNode | undefined = n.children[0];
    // alternatives to the next move
    if (next && n.children.length > 1) {
      for (const alt of n.children.slice(1)) {
        out.push(<Line key={'v' + alt.id} first={alt} cur={cur} onSelect={onSelect} onDelete={onDelete} tree={tree} depth={depth + 1} pend={pend} />);
      }
    }
    n = next;
  }
  return (
    <div className="variation" data-testid="variation" style={{ marginLeft: 8 + depth * 6 }}>
      <button className="var-del" title="Delete this variation" data-testid="var-delete" onClick={() => onDelete(first)}>
        ×
      </button>
      <span className="var-br">(</span>
      {out}
      <span className="var-br">)</span>
    </div>
  );
}

export const MoveList = memo(function MoveList({ tree, cur, onSelect, onDelete, pendingIds }: Props) {
  const rows: React.ReactNode[] = [];
  let row: { num: number; w?: TreeNode; b?: TreeNode } | null = null;
  const flush = () => {
    if (!row) return;
    const r = row;
    rows.push(
      <div className="mrow" key={'r' + (r.w?.id ?? r.b?.id)}>
        <span className="mnum">{r.num}.</span>
        <div className="mcell">{r.w ? <Tok n={r.w} cur={cur} onSelect={onSelect} pend={pendingIds} /> : <span className="tok-dots">…</span>}</div>
        <div className="mcell">{r.b && <Tok n={r.b} cur={cur} onSelect={onSelect} pend={pendingIds} />}</div>
      </div>,
    );
    row = null;
  };
  let p: TreeNode = tree.root;
  while (p.children[0]) {
    const m: TreeNode = p.children[0];
    const num = moveNo(m);
    if (m.color === 'w') {
      flush();
      row = { num, w: m };
    } else if (row && row.num === num && !row.b) row.b = m;
    else {
      flush();
      row = { num, b: m };
    }
    if (p.children.length > 1) {
      flush();
      for (const alt of p.children.slice(1)) {
        rows.push(<Line key={'v' + alt.id} first={alt} cur={cur} onSelect={onSelect} onDelete={onDelete} tree={tree} depth={1} pend={pendingIds} />);
      }
    }
    p = m;
  }
  flush();
  return (
    <div className="movelist" data-testid="movelist">
      {rows.length === 0 && <div className="muted">No moves yet — make a move on the board.</div>}
      {rows}
    </div>
  );
});
