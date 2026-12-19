import { useEffect, useState } from 'react';
import { useSettings } from './hooks/settings';
import { InputPage, type ReviewJob } from './components/InputPage';
import { HistoryPage } from './components/HistoryPage';
import { PuzzlePage } from './components/PuzzlePage';
import { AppNav, type NavKey } from './components/AppNav';
import { ReviewPage } from './components/ReviewPage';
import { getReview, importLocalHistory } from './lib/cache';
import { ServerBanner } from './components/ServerBanner';
import { clearActive, loadActive } from './engine/ServerEngine';
import type { EngineSettings, GameReview } from './types';

type View =
  | { k: 'input' }
  | { k: 'history' }
  | { k: 'puzzles' }
  | { k: 'review'; key: number; job?: ReviewJob; pre?: GameReview; settings: ReturnType<typeof useSettings>[0] };

function Routes({ settings, setSettings }: { settings: EngineSettings; setSettings: (s: EngineSettings) => void }) {
  const [view, setView] = useState<View>(() => {
    // Reopened tab: resume the review that was running on the server.
    const a = loadActive();
    return a ? { k: 'review', key: 0, job: a.job, settings: a.settings } : { k: 'input' };
  });
  const [n, setN] = useState(0);
  const navigate = (k: NavKey) => {
    clearActive();
    setView(k === 'new' ? { k: 'input' } : { k });
  };
  const active: NavKey | null = view.k === 'input' ? 'new' : view.k === 'review' ? null : view.k;

  let body;
  if (view.k === 'puzzles') body = <PuzzlePage />;
  else if (view.k === 'history')
    body = (
      <HistoryPage
        onPractise={() => setView({ k: 'puzzles' })}
        onOpen={(id) =>
          void getReview(id).then((r) => {
            if (r) {
              setN(n + 1);
              setView({ k: 'review', key: n + 1, pre: r, settings: r.settings });
            }
          })
        }
      />
    );
  else if (view.k === 'review')
    body = (
      <ReviewPage
        key={view.key}
        job={view.job}
        preloaded={view.pre}
        settings={view.settings}
      />
    );
  else
    body = (
    <InputPage
      settings={settings}
      onSettings={setSettings}
      onStart={(job) => {
        setN(n + 1);
        setView({ k: 'review', key: n + 1, job, settings });
      }}
    />
  );
  return (
    <>
      <AppNav active={active} onNavigate={navigate} hideOnPhone={view.k === 'review'} />
      {body}
    </>
  );
}

export default function App() {
  const [settings, setSettings] = useSettings();
  useEffect(() => {
    if (settings.engine === 'server') void importLocalHistory();
  }, [settings.engine]);
  return (
    <>
      <ServerBanner settings={settings} onUseBrowser={() => setSettings({ ...settings, engine: 'browser' })} />
      <Routes settings={settings} setSettings={setSettings} />
    </>
  );
}
