import type { EngineSettings } from '../types';
import { chooseConfig, canUseMulti } from '../engine/EnginePool';

export function SettingsPanel({ s, onChange }: { s: EngineSettings; onChange: (s: EngineSettings) => void }) {
  const max = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 8;
  const cfg = chooseConfig();
  const setup = `${cfg.n} engine${cfg.n > 1 ? 's' : ''} x ${canUseMulti() ? cfg.threads : 1} thread${canUseMulti() && cfg.threads > 1 ? 's' : ''}`;
  const set = <K extends keyof EngineSettings>(k: K, v: EngineSettings[K]) => onChange({ ...s, [k]: v });
  const num = (k: keyof EngineSettings, lo: number, hi: number) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseInt(e.target.value, 10);
    if (!Number.isNaN(v)) set(k, Math.min(hi, Math.max(lo, v)) as never);
  };
  return (
    <div className="settings" data-testid="settings">
      <label>
        Mode
        <select value={s.mode} onChange={(e) => set('mode', e.target.value as 'depth' | 'time')} data-testid="set-mode">
          <option value="depth">Fixed depth</option>
          <option value="time">Time per move</option>
        </select>
      </label>
      {s.mode === 'depth' ? (
        <label>
          Depth
          <input type="number" min={1} max={40} value={s.depth} onChange={num('depth', 1, 40)} data-testid="set-depth" />
          <small className="hint" data-testid="depth-hint">
            Recommended: 18 (fast, accurate). 20–22 for deep review. Above 22 is slow with little gain.
          </small>
        </label>
      ) : (
        <label>
          Time per move (ms)
          <input type="number" min={100} max={60000} step={100} value={s.movetime} onChange={num('movetime', 100, 60000)} data-testid="set-movetime" />
        </label>
      )}
      <label>
        Threads
        <input type="number" min={1} max={max} value={s.threads} onChange={num('threads', 1, max)} />
      </label>
      <label>
        Hash (MB)
        <input type="number" min={16} max={2048} step={16} value={s.hash} onChange={num('hash', 16, 2048)} />
      </label>
      <label>
        Lines (MultiPV)
        <input type="number" min={1} max={5} value={s.multipv} onChange={num('multipv', 1, 5)} />
      </label>
      <small className="hint" data-testid="engine-setup">Review engines: {setup}</small>
    </div>
  );
}
