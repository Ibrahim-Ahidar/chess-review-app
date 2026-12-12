import { useEffect, useState } from 'react';
import { serverHealthy } from '../engine/ServerEngine';

/** Polls /api/health while enabled; returns false only after a failed check. */
export function useServerOnline(enabled: boolean): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    if (!enabled) {
      setOnline(true);
      return;
    }
    let dead = false;
    const check = async () => {
      const ok = await serverHealthy();
      if (!dead) setOnline(ok);
    };
    void check();
    const t = setInterval(check, 10000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, [enabled]);
  return online;
}
