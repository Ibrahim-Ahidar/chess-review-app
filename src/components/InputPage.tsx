import { useState } from 'react';
import type { EngineSettings, GameMeta } from '../types';
import { parseGameInput } from '../lib/parse';
import { SettingsPanel } from './SettingsPanel';
import { ImportGames } from './ImportGames';

export interface ReviewJob {
  startFen: string;
  sans: string[];
  meta: GameMeta;
  fenOnly: boolean;
}

export const TEST_GAME = [
  '1. b3 e5',
  '2. Bb2 Nc6',
  '3. Nf3 d6',
  '4. e4 Nf6',
  '5. Nc3 Bg4',
  '6. Bc4 Bxf3',
  '7. Qxf3 Be7',
  '8. O-O-O O-O',
  '9. Kb1 b6',
  '10. Bd5 Nb4',
  '11. Bxa8 Qxa8',
  '12. Ba3 Nxe4',
  '13. Qxe4 Qxe4',
  '14. Nxe4 Nd5',
  '15. Bb2 f6',
  '16. h4 h5',
  '17. g3 g6',
  '18. d4 Kh7',
  '19. a4 Nb4',
  '20. dxe5 fxe5',
  '21. Nc3 Rxf2',
  '22. Rhf1 Rxf1',
  '23. Rxf1 Bf8',
].join('\n');

interface Props {
  settings: EngineSettings;
  onSettings: (s: EngineSettings) => void;
  onStart: (job: ReviewJob) => void;
}

export function InputPage({ settings, onSettings, onStart }: Props) {
  const [text, setText] = useState('');
  const [manual, setManual] = useState(false);
  const [white, setWhite] = useState('');
  const [black, setBlack] = useState('');
  const [side, setSide] = useState<'w' | 'b' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const go = (src: string = text, mySide: 'w' | 'b' | null = side, names?: [string, string]) => {
    const r = parseGameInput(src);
    if (!r.ok) {
      setError(r.error);
      setManual(true);
      return;
    }
    if (!r.isFenOnly && r.sans.length === 0) {
      setError('No moves found. Paste a PGN, a list of moves, or a FEN.');
      setManual(true);
      return;
    }
    setError(null);
    onStart({
      startFen: r.startFen,
      sans: r.sans,
      fenOnly: r.isFenOnly,
      meta: {
        white: names?.[0] || white.trim() || r.headers.White || 'White',
        black: names?.[1] || black.trim() || r.headers.Black || 'Black',
        mySide,
        startFen: r.startFen,
        headers: r.headers,
      },
    });
  };

  return (
    <div className="page input-page">
      <main className="input-main">
        <ImportGames
          onPick={(g) => {
            setText(g.pgn);
            setSide(g.userColor);
            go(g.pgn, g.userColor, [g.white, g.black]);
          }}
        />
        {!manual ? (
          <button className="link manual-toggle" data-testid="show-manual" onClick={() => setManual(true)}>
            Paste a game manually (PGN / moves / FEN)
          </button>
        ) : (
          <section className="manual-entry" data-testid="manual-entry">
            <div className="manual-head">
              <h2>Paste a game</h2>
              <button className="link" data-testid="hide-manual" onClick={() => setManual(false)}>
                Hide
              </button>
            </div>
            <p className="muted">Paste a PGN, a list of moves (one per line is fine), or a FEN to explore a position.</p>
            <textarea
              data-testid="pgn-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={'1. e4 e5 2. Nf3 Nc6 ...'}
              spellCheck={false}
              rows={12}
            />
            {error && (
              <div className="error" data-testid="parse-error" role="alert">
                {error}
              </div>
            )}
            <div className="input-row">
              <label>
                White
                <input data-testid="name-white" value={white} onChange={(e) => setWhite(e.target.value)} placeholder="White" />
              </label>
              <label>
                Black
                <input data-testid="name-black" value={black} onChange={(e) => setBlack(e.target.value)} placeholder="Black" />
              </label>
              <fieldset className="side">
                <legend>I am</legend>
                {(
                  [
                    ['w', 'White'],
                    ['b', 'Black'],
                    [null, 'Neither'],
                  ] as const
                ).map(([v, label]) => (
                  <label key={label} className="radio">
                    <input type="radio" name="side" checked={side === v} onChange={() => setSide(v)} data-testid={`side-${v ?? 'none'}`} />
                    {label}
                  </label>
                ))}
              </fieldset>
            </div>
            <div className="input-row">
              <button className="primary" data-testid="review-btn" onClick={() => go()}>
                Review
              </button>
              <button
                className="link"
                data-testid="load-test"
                onClick={() => {
                  setText(TEST_GAME);
                  setError(null);
                }}
              >
                Load test game
              </button>
              <button className="link" onClick={() => setShowSettings((v) => !v)} data-testid="toggle-settings">
                {showSettings ? 'Hide' : 'Engine'} settings
              </button>
            </div>
            {showSettings && <SettingsPanel s={settings} onChange={onSettings} />}
          </section>
        )}
      </main>
    </div>
  );
}
