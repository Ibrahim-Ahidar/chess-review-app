import { useEffect, useState } from 'react';
import { defaultSettings, type EngineSettings } from '../types';

const KEY = 'chess-review-settings';

export function loadSettings(): EngineSettings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...d, ...(JSON.parse(raw) as Partial<EngineSettings>) };
  } catch {
    /* ignore */
  }
  return d;
}

export function useSettings(): [EngineSettings, (s: EngineSettings) => void] {
  const [s, setS] = useState<EngineSettings>(loadSettings);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* ignore */
    }
  }, [s]);
  return [s, setS];
}

export type SettingsTab = 'simple' | 'advanced';
const TAB_KEY = 'chess-review-settings-tab';

export function loadSettingsTab(): SettingsTab {
  try {
    return localStorage.getItem(TAB_KEY) === 'advanced' ? 'advanced' : 'simple';
  } catch {
    return 'simple';
  }
}

export function saveSettingsTab(t: SettingsTab) {
  try {
    localStorage.setItem(TAB_KEY, t);
  } catch {
    /* ignore */
  }
}
