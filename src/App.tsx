import { useEffect, useState } from 'react';
import { useSettings } from './hooks/settings';
import { InputPage, type ReviewJob } from './components/InputPage';
import { HistoryPage } from './components/HistoryPage';
import { PuzzlePage } from './components/PuzzlePage';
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
  const exitReview = () => {
    clearActive();
    setView({ k: 'input' });
  };

  if (view.k === 'puzzles') return <PuzzlePage onBack={() => setView({ k: 'history' })} />;
  if (view.k === 'history')
    return (
      <HistoryPage
        onBack={() => setView({ k: 'input' })}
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
  if (view.k === 'review')
    return (
      <ReviewPage
        key={view.key}
        job={view.job}
        preloaded={view.pre}
        settings={view.settings}
        onExit={exitReview}
      />
    );
  return (
    <InputPage
      settings={settings}
      onSettings={setSettings}
      onHistory={() => setView({ k: 'history' })}
      onStart={(job) => {
        setN(n + 1);
        setView({ k: 'review', key: n + 1, job, settings });
      }}
    />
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
