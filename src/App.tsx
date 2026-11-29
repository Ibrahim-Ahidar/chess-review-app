import { useState } from 'react';
import { useSettings } from './hooks/settings';
import { InputPage, type ReviewJob } from './components/InputPage';
import { HistoryPage } from './components/HistoryPage';
import { PuzzlePage } from './components/PuzzlePage';
import { ReviewPage } from './components/ReviewPage';
import { getReview } from './lib/cache';
import type { GameReview } from './types';

type View =
  | { k: 'input' }
  | { k: 'history' }
  | { k: 'puzzles' }
  | { k: 'review'; key: number; job?: ReviewJob; pre?: GameReview; settings: ReturnType<typeof useSettings>[0] };

export default function App() {
  const [settings, setSettings] = useSettings();
  const [view, setView] = useState<View>({ k: 'input' });
  const [n, setN] = useState(0);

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
        onExit={() => setView({ k: 'input' })}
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
