import type { EngineSettings } from '../types';

/** "Engine: Server / Browser" setting for full game reviews. */
export function EngineChoice({ s, onChange }: { s: EngineSettings; onChange: (s: EngineSettings) => void }) {
  return (
    <div className="settings" data-testid="engine-choice">
      <label>
        Engine
        <select value={s.engine} onChange={(e) => onChange({ ...s, engine: e.target.value as 'server' | 'browser' })} data-testid="set-engine">
          <option value="server">Server (native Stockfish)</option>
          <option value="browser">Browser (WASM)</option>
        </select>
      </label>
    </div>
  );
}
