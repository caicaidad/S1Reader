import type { Thread } from '../types';

const HISTORY_KEY = 's1reader-thread-history';
const FAVORITES_KEY = 's1reader-thread-favorites';
const MAX_HISTORY = 300;

export interface StoredThreadRecord {
  id: string;
  title: string;
  url: string;
  author?: string;
  replies?: number;
  views?: number;
  lastPostTime?: string;
  lastPostAuthor?: string;
  isSticky?: boolean;
  isClosed?: boolean;
  sectionId?: string;
  sectionName?: string;
  viewedAt?: number;
  favoritedAt?: number;
}

type ThreadRecordInput = Thread | StoredThreadRecord;

function canUseStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function loadRecords(key: string): StoredThreadRecord[] {
  if (!canUseStorage()) return [];

  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed.filter((record): record is StoredThreadRecord => (
      !!record &&
      typeof record.id === 'string' &&
      typeof record.title === 'string' &&
      typeof record.url === 'string'
    ));
  } catch {
    return [];
  }
}

function saveRecords(key: string, records: StoredThreadRecord[]) {
  if (!canUseStorage()) return;

  try {
    window.localStorage.setItem(key, JSON.stringify(records));
  } catch {
    // Storage can fail in private mode or when the quota is full.
  }
}

function normalizeRecord(record: ThreadRecordInput): StoredThreadRecord | null {
  if (!record.id || !record.title || !record.url) return null;

  return {
    id: record.id,
    title: record.title,
    url: record.url,
    author: record.author,
    replies: record.replies,
    views: record.views,
    lastPostTime: record.lastPostTime,
    lastPostAuthor: record.lastPostAuthor,
    isSticky: record.isSticky,
    isClosed: record.isClosed,
    sectionId: 'sectionId' in record ? record.sectionId : undefined,
    sectionName: 'sectionName' in record ? record.sectionName : undefined,
    viewedAt: 'viewedAt' in record ? record.viewedAt : undefined,
    favoritedAt: 'favoritedAt' in record ? record.favoritedAt : undefined,
  };
}

function mergeRecord(existing: StoredThreadRecord | undefined, incoming: StoredThreadRecord): StoredThreadRecord {
  return {
    ...existing,
    ...incoming,
    author: incoming.author ?? existing?.author,
    replies: incoming.replies ?? existing?.replies,
    views: incoming.views ?? existing?.views,
    lastPostTime: incoming.lastPostTime ?? existing?.lastPostTime,
    lastPostAuthor: incoming.lastPostAuthor ?? existing?.lastPostAuthor,
    isSticky: incoming.isSticky ?? existing?.isSticky,
    isClosed: incoming.isClosed ?? existing?.isClosed,
    sectionId: incoming.sectionId ?? existing?.sectionId,
    sectionName: incoming.sectionName ?? existing?.sectionName,
    viewedAt: incoming.viewedAt ?? existing?.viewedAt,
    favoritedAt: incoming.favoritedAt ?? existing?.favoritedAt,
  };
}

export function getThreadHistory(): StoredThreadRecord[] {
  return loadRecords(HISTORY_KEY);
}

export function getFavoriteThreads(): StoredThreadRecord[] {
  return loadRecords(FAVORITES_KEY);
}

export function addThreadHistory(record: ThreadRecordInput) {
  const normalized = normalizeRecord(record);
  if (!normalized) return;

  const history = getThreadHistory();
  const existing = history.find((item) => item.id === normalized.id);
  const updated = mergeRecord(existing, {
    ...normalized,
    viewedAt: Date.now(),
  });

  saveRecords(HISTORY_KEY, [
    updated,
    ...history.filter((item) => item.id !== updated.id),
  ].slice(0, MAX_HISTORY));
}

export function isThreadFavorited(threadId: string): boolean {
  return getFavoriteThreads().some((record) => record.id === threadId);
}

export function toggleFavoriteThread(record: ThreadRecordInput): boolean {
  const normalized = normalizeRecord(record);
  if (!normalized) return false;

  const favorites = getFavoriteThreads();
  const existing = favorites.find((item) => item.id === normalized.id);

  if (existing) {
    saveRecords(FAVORITES_KEY, favorites.filter((item) => item.id !== normalized.id));
    return false;
  }

  const fromHistory = getThreadHistory().find((item) => item.id === normalized.id);
  const favorite = mergeRecord(fromHistory, {
    ...normalized,
    favoritedAt: Date.now(),
  });

  saveRecords(FAVORITES_KEY, [
    favorite,
    ...favorites,
  ]);
  return true;
}

export function threadRecordToThread(record: StoredThreadRecord): Thread {
  return {
    id: record.id,
    title: record.title,
    author: record.author ?? '',
    replies: record.replies ?? 0,
    views: record.views ?? 0,
    lastPostTime: record.lastPostTime ?? '',
    lastPostAuthor: record.lastPostAuthor ?? '',
    url: record.url,
    isSticky: record.isSticky ?? false,
    isClosed: record.isClosed ?? false,
  };
}
