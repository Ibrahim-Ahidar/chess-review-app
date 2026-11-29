import type { PositionAnalysis, PvLine } from '../types';
import type { TreeNode } from '../state/tree';
import { scoreText } from './common';

interface Props {
  on: boolean;
  setOn: (b: boolean) => void;
  live: PositionAnalysis | null;
  paused: boolean;
  node: TreeNode;
  onPlayLine: (from: TreeNode, line: PvLine) => void;
}

export function EnginePanel({ on, setOn, live, paused, node, onPlayLine }: Props) {
  const lines = live && live.fen === node.fen ? live.lines : [];
  return (
    <div className="panel engine" data-testid="engine-panel">
      <div className="row between">
        <strong>Engine</strong>
        <label className="switch">
          <input type="checkbox" data-testid="engine-toggle" checked={on} onChange={(e) => setOn(e.target.checked)} />
          <span>{on ? 'On' : 'Off'}</span>
        </label>
      </div>
      {on && paused && <div className="muted small">Paused while analysis is running…</div>}
      {on && !paused && (
        <>
          <div className="muted small" data-testid="engine-depth">
            {lines.length ? `Depth ${lines[0].depth}` : 'Thinking…'}
          </div>
          {lines.map((l) => (
            <button key={l.multipv} className="line" data-testid="engine-line" onClick={() => onPlayLine(node, l)}>
              <span className="line-eval">{scoreText(l.score)}</span>
              <span className="line-san">{l.san.slice(0, 8).join(' ')}</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
