import { useEffect, useState } from 'react';
import { defaultSettings, type EngineSettings } from '../types';
import { loadSettingsTab, saveSettingsTab, type SettingsTab } from '../hooks/settings';
import { EngineChoice } from './EngineChoice';
import { chooseConfig, canUseMulti } from '../engine/EnginePool';

function AdvancedSettings({ s, onChange }: { s: EngineSettings; onChange: (s: EngineSettings) => void }) {
  const max = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 8;
  const cfg = chooseConfig();
  const setup = `${cfg.n} engine${cfg.n > 1 ? 's' : ''} x ${canUseMulti() ? cfg.threads : 1} thread${canUseMulti() && cfg.threads > 1 ? 's' : ''}`;
  const set = <K extends keyof EngineSettings>(k: K, v: EngineSettings[K]) => onChange({ ...s, [k]: v });
  const num = (k: keyof EngineSettings, lo: number, hi: number) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseInt(e.target.value, 10);
    if (!Number.isNaN(v)) set(k, Math.min(hi, Math.max(lo, v)) as never);
  };
  return (
    <div className="settings" data-testid="settings-advanced">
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
            Recommended: 18 (fast, accurate). 20-22 for deep review. Above 22 is slow with little gain.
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

/** Shows a Sign out link only when a login session exists (GET /auth/me returns 200). */
function SignOut() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let live = true;
    fetch('/auth/me')
      .then((r) => live && setSignedIn(r.status === 200))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!signedIn) return null;
  return (
    <div className="settings-account" data-testid="account">
      <span className="muted">Signed in</span>
      <a href="/auth/logout" data-testid="sign-out">
        Sign out
      </a>
    </div>
  );
}

const PRESETS = [
  { id: 'fast', label: 'Fast', hint: 'Depth 14, about 30 s per game', depth: 14, multipv: 2 },
  { id: 'normal', label: 'Normal', hint: 'Depth 18, about 1 min', depth: 18, multipv: 3 },
  { id: 'deep', label: 'Deep', hint: 'Depth 22, about 5 min', depth: 22, multipv: 3 },
] as const;

export function SettingsPanel({ s, onChange }: { s: EngineSettings; onChange: (s: EngineSettings) => void }) {
  const [tab, setTab] = useState<SettingsTab>(loadSettingsTab);
  const pick = (t: SettingsTab) => {
    setTab(t);
    saveSettingsTab(t);
  };
  const active = PRESETS.find((p) => s.mode === 'depth' && s.depth === p.depth && s.multipv === p.multipv);
  const d = defaultSettings();
  return (
    <div className="settings-wrap" data-testid="settings">
      <EngineChoice s={s} onChange={onChange} />
      <div className="settings-tabs" role="tablist">
        {(['simple', 'advanced'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => pick(t)} data-testid={`tab-${t}`}>
            {t === 'simple' ? 'Simple' : 'Advanced'}
          </button>
        ))}
      </div>
      {tab === 'simple' ? (
        <div className="settings-presets" data-testid="settings-simple">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              className={'preset' + (active?.id === p.id ? ' on' : '')}
              aria-pressed={active?.id === p.id}
              data-testid={`preset-${p.id}`}
              onClick={() => onChange({ ...s, mode: 'depth', depth: p.depth, multipv: p.multipv, threads: d.threads, hash: d.hash })}
            >
              <strong>{p.label}</strong>
              <small>{p.hint}</small>
            </button>
          ))}
          {!active && <small className="hint" data-testid="preset-custom">Custom (set in Advanced)</small>}
        </div>
      ) : (
        <AdvancedSettings s={s} onChange={onChange} />
      )}
      <SignOut />
    </div>
  );
}
