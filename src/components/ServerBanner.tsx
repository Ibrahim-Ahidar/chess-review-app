import { useServerOnline } from '../hooks/serverStatus';
import type { EngineSettings } from '../types';

export function ServerBanner({ settings, onUseBrowser }: { settings: EngineSettings; onUseBrowser: () => void }) {
  const online = useServerOnline(settings.engine === 'server');
  if (settings.engine !== 'server' || online) return null;
  return (
    <div role="alert" className="server-banner" data-testid="server-offline">
      Engine server offline. Reviews need the server.{' '}
      <button onClick={onUseBrowser} data-testid="use-browser-engine">
        Use browser engine
      </button>
    </div>
  );
}
