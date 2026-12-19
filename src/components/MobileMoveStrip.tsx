import { memo, useEffect, useRef, useState } from 'react';
import type { GameTree, TreeNode } from '../state/tree';
import { ClassIcon } from './common';
import * as Ic from './NavIcons';

export const MOBILE_QUERY = '(max-width: 640px) and (orientation: portrait)';

/** True on phones in portrait: the review page then shows the phone-style hero. */
export function useMobilePortrait(): boolean {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const q = window.matchMedia(MOBILE_QUERY);
    const h = () => setM(q.matches);
    h();
    q.addEventListener('change', h);
    return () => q.removeEventListener('change', h);
  }, []);
  return m;
}

/** Horizontal swipe on an element: left swipe = next, right swipe = previous. */
export function useSwipe(onNext: () => void, onPrev: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      start.current = { x: e.clientX, y: e.clientY };
      dragged.current = false;
    },
    onPointerUp: (e: React.PointerEvent) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      dragged.current = Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) (dx < 0 ? onNext : onPrev)();
    },
    /** a drag is not a tap: swallow the click that follows it */
    onClickCapture: (e: React.MouseEvent) => {
      if (dragged.current) {
        dragged.current = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
    onPointerCancel: () => {
      start.current = null;
    },
  };
}

const FIG: Record<string, string> = { K: '\u265A', Q: '\u265B', R: '\u265C', B: '\u265D', N: '\u265E' };
function figurine(san: string): string {
  const f = FIG[san[0]];
  return f ? f + san.slice(1) : san;
}

interface Props {
  tree: GameTree;
  cur: TreeNode;
  goto: (n: TreeNode) => void;
  /** bumped when review data arrives */
  ver: number;
}

export const MobileMoveStrip = memo(function MobileMoveStrip({ tree, cur, goto, ver }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const anchor = tree.gameAnchor(cur);
  const nodes = tree.mainline();
  const swipe = useSwipe(
    () => cur.children[0] && goto(cur.children[0]),
    () => cur.parent && goto(cur.parent),
  );
  useEffect(() => {
    const b = box.current;
    const el = b?.querySelector<HTMLElement>('[data-current="true"]');
    if (!b) return;
    const br = b.getBoundingClientRect();
    const er = el?.getBoundingClientRect();
    const target = er ? b.scrollLeft + (er.left + er.width / 2) - (br.left + br.width / 2) : 0;
    b.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
  }, [anchor.id, ver, nodes.length]);
  const atEnd = !cur.children[0];
  return (
    <div className="mobile-move-strip" data-testid="mobile-move-strip" {...swipe}>
      <button className="mms-btn" data-testid="mobile-prev" aria-label="Previous move" disabled={!cur.parent} onClick={() => cur.parent && goto(cur.parent)}>
        <Ic.IconPrev size={48} />
      </button>
      <div className="mms-scroll" data-scroll ref={box}>
        <div className="mms-track">
          {nodes.map((n) => {
            const isCur = n === anchor;
            const no = n.color === 'w' ? Math.ceil(n.ply / 2) : null;
            return (
              <button
                key={n.id}
                className={'mmove' + (isCur ? ' cur' : '')}
                data-testid="mmove"
                data-current={isCur ? 'true' : undefined}
                onClick={() => goto(n)}
              >
                {no !== null && <span className="mm-no">{no}.</span>}
                {n.review && <ClassIcon c={n.review.classification} size={16} />}
                <span className="mm-san">{figurine(n.san)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <button className="mms-btn" data-testid="mobile-next" aria-label="Next move" disabled={atEnd} onClick={() => cur.children[0] && goto(cur.children[0])}>
        <Ic.IconNext size={48} />
      </button>
    </div>
  );
});
