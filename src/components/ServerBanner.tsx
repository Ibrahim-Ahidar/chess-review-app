import { useServerOnline } from '../hooks/serverStatus';
import type { EngineSettings } from '../types';

const STYLE: React.CSSProperties = {
  background: '#7a1f1f',
  color: '#fff',
  padding: '8px 12px',
  textAlign: 'center',
  fontSize: 14,
};

export function ServerBanner({ settings, onUseBrowser }: { settings: EngineSettings; onUseBrowser: () => void }) {
  const online = useServerOnline(settings.engine === 'server');
  if (settings.engine !== 'server' || online) return null;
  return (
    <div role="alert" style={STYLE} data-testid="server-offline">
      Engine server offline. Reviews need the server.{' '}
      <button onClick={onUseBrowser} style={{ marginLeft: 8 }} data-testid="use-browser-engine">
        Use browser engine
      </button>
    </div>
  );
}
