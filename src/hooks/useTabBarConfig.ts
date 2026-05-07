import { useState, useCallback, useMemo } from 'react';
import type { ForumSection } from '../types';

const STORAGE_KEY = 's1reader-tabbar-config';

export interface TabBarConfig {
  sectionIds: string[];
}

function loadConfig(): TabBarConfig | null {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : null;
  } catch {
    return null;
  }
}

function saveConfig(config: TabBarConfig) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

export function useTabBarConfig(allSections: ForumSection[]) {
  const allSectionIds = useMemo(() => allSections.map(s => s.id).join(','), [allSections]);

  const [config, setConfig] = useState<TabBarConfig>(() => {
    const saved = loadConfig();
    if (saved && saved.sectionIds.length > 0) return saved;
    return { sectionIds: allSections.map(s => s.id) };
  });

  const visibleSections = config.sectionIds
    .map(id => allSections.find(s => s.id === id))
    .filter((s): s is ForumSection => !!s);

  const updateConfig = useCallback((newConfig: TabBarConfig) => {
    setConfig(newConfig);
    saveConfig(newConfig);
  }, []);

  const reorderSections = useCallback((sectionIds: string[]) => {
    updateConfig({ sectionIds });
  }, [updateConfig]);

  const toggleSection = useCallback((sectionId: string) => {
    setConfig(prev => {
      const exists = prev.sectionIds.includes(sectionId);
      const newIds = exists
        ? prev.sectionIds.filter(id => id !== sectionId)
        : [...prev.sectionIds, sectionId];
      const newConfig = { sectionIds: newIds };
      saveConfig(newConfig);
      return newConfig;
    });
  }, []);

  const resetConfig = useCallback(() => {
    const ids = allSectionIds.split(',');
    updateConfig({ sectionIds: ids });
  }, [allSectionIds, updateConfig]);

  return { visibleSections, config, reorderSections, toggleSection, resetConfig };
}
