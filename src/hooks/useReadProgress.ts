import { useCallback } from 'react';

interface ReadProgress {
  page: number;
  floor: number;
  timestamp: number;
}

const STORAGE_KEY = 's1reader-read-progress';

function loadProgress(): Record<string, ReadProgress> {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : {};
  } catch {
    return {};
  }
}

function saveProgress(progress: Record<string, ReadProgress>) {
  try {
    const keys = Object.keys(progress);
    if (keys.length > 500) {
      const sorted = keys.sort((a, b) => (progress[b]?.timestamp || 0) - (progress[a]?.timestamp || 0));
      const trimmed: Record<string, ReadProgress> = {};
      for (let i = 0; i < 300; i++) {
        trimmed[sorted[i]] = progress[sorted[i]];
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    }
  } catch {
    // ignore quota errors
  }
}

export function useReadProgress() {
  const getProgress = useCallback((threadId: string): ReadProgress | null => {
    const progress = loadProgress();
    return progress[threadId] || null;
  }, []);

  const setProgress = useCallback((threadId: string, page: number, floor: number) => {
    if (page <= 0 || floor <= 0) return;
    const progress = loadProgress();
    const existing = progress[threadId];
    if (existing && existing.page === page && existing.floor === floor) return;
    progress[threadId] = { page, floor, timestamp: Date.now() };
    saveProgress(progress);
  }, []);

  return { getProgress, setProgress };
}
