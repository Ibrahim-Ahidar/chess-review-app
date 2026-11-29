import { useState } from 'react';
import { fetchGames, type ImportedGame, type Site } from '../lib/importGames';
import './ImportGames.css';

const KEY = 'chess-review-import';

function load(): { site: Site; user: string } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '');
    if ((v.site === 'chesscom' || v.site === 'lichess') && typeof v.user === 'string') return v;
  } catch {
    /* ignore */
  }
  return { site: 'chesscom', user: '' };
}

const RESULT_LABEL = { win: 'Won', loss: 'Lost', draw: 'Draw', '*': '' } as const;

interface Props {
  onPick: (g: ImportedGame) => void;
}

export function ImportGames({ onPick }: Props) {
  const init = load();
  const [site, setSite] = useState<Site>(init.site);
  const [user, setUser] = useState(init.user);
  const [games, setGames] = useState<ImportedGame[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const fetchNow = async () => {
    const name = user.trim();
    if (!name) {
      setErr('Enter a username.');
      return;
    }
    try {
      localStorage.setItem(KEY, JSON.stringify({ site, user: name }));
    } catch {
      /* ignore */
    }
    setBusy(true);
    setErr(null);
    setGames([]);
    try {
      setGames(await fetchGames(site, name));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="import-games" data-testid="import-games">
      <h2>Import from chess.com / Lichess</h2>
      <div className="import-row">
        <select value={site} onChange={(e) => setSite(e.target.value as Site)} data-testid="import-site" aria-label="Site">
          <option value="chesscom">chess.com</option>
          <option value="lichess">Lichess</option>
        </select>
        <input
          value={user}
          onChange={(e) => setUser(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !busy && fetchNow()}
          placeholder="Username"
          aria-label="Username"
          data-testid="import-user"
          spellCheck={false}
        />
        <button onClick={fetchNow} disabled={busy} data-testid="import-fetch">
          {busy ? 'Fetching...' : 'Fetch'}
        </button>
      </div>
      {err && (
        <div className="error" role="alert" data-testid="import-error">
          {err}
        </div>
      )}
      {games.length > 0 && (
        <ul className="import-list" data-testid="import-list">
          {games.map((g, i) => (
            <li key={g.url ?? i}>
              <span className={`import-res ${g.result}`}>{RESULT_LABEL[g.result]}</span>
              <span className="import-main">
                vs {g.opponent}
                {g.userColor && <span className="muted"> as {g.userColor === 'w' ? 'White' : 'Black'}</span>}
              </span>
              <span className="muted import-meta">
                {g.date ? new Date(g.date).toLocaleDateString() : ''} {g.timeClass}
              </span>
              <button className="primary" onClick={() => onPick(g)} data-testid={`import-review-${i}`}>
                Review
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
