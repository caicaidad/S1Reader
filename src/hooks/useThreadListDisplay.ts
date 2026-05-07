import { useState, useCallback } from 'react';

export interface ThreadListDisplayConfig {
  showMeta: boolean;
  titleSize: 'small' | 'medium' | 'large';
  showClientSignature: boolean;
}

const STORAGE_KEY = 's1reader-threadlist-display';

const defaults: ThreadListDisplayConfig = {
  showMeta: true,
  titleSize: 'medium',
  showClientSignature: false,
};

function loadConfig(): ThreadListDisplayConfig {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? { ...defaults, ...JSON.parse(data) } : defaults;
  } catch {
    return defaults;
  }
}

function saveConfig(config: ThreadListDisplayConfig) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

export function useThreadListDisplay() {
  const [config, setConfig] = useState<ThreadListDisplayConfig>(loadConfig);

  const updateConfig = useCallback((patch: Partial<ThreadListDisplayConfig>) => {
    setConfig(prev => {
      const next = { ...prev, ...patch };
      saveConfig(next);
      return next;
    });
  }, []);

  return { config, updateConfig };
}
