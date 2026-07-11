import { useState, useEffect, useRef } from 'react';
import type { ForumCategory, Thread, ThreadData, ForumSection } from '../types';
import { loadForumIndex, loadThreadList, loadThread } from '../services/api';
import { extractPostImageUrlsFromHtml } from '../utils/postContent';

const threadListCache = new Map<string, Thread[]>();
const threadListMetaCache = new Map<string, { currentPage: number; totalPages: number }>();
const threadPageCache = new Map<string, ThreadData>();
const threadPageInflight = new Map<string, Promise<ThreadData>>();

function mergeThreadsUnique(existing: Thread[], incoming: Thread[]) {
  const merged = [...existing];
  const seen = new Set(existing.map((thread) => thread.id));
  for (const thread of incoming) {
    if (seen.has(thread.id)) continue;
    seen.add(thread.id);
    merged.push(thread);
  }
  return merged;
}

function getThreadPageCacheKey(url: string, page: number) {
  return `${url}::${page}`;
}

async function fetchThreadPageCached(url: string, page: number): Promise<ThreadData> {
  const cacheKey = getThreadPageCacheKey(url, page);
  const cached = threadPageCache.get(cacheKey);
  if (cached) return cached;

  const inflight = threadPageInflight.get(cacheKey);
  if (inflight) return inflight;

  const request = loadThread(url, page)
    .then((data) => {
      threadPageCache.set(cacheKey, data);
      return data;
    })
    .finally(() => {
      threadPageInflight.delete(cacheKey);
    });

  threadPageInflight.set(cacheKey, request);
  return request;
}

function preloadThreadImages(thread: ThreadData) {
  if (typeof Image === 'undefined') return;

  const imageUrls = thread.posts.flatMap((post) => extractPostImageUrlsFromHtml(post.content));
  imageUrls.forEach((url) => {
    const img = new Image();
    img.decoding = 'async';
    img.loading = 'eager';
    img.src = url;
  });
}

export function clearThreadListCache() {
  threadListCache.clear();
  threadListMetaCache.clear();
}

export function clearThreadPageCache(url?: string) {
  if (!url) {
    threadPageCache.clear();
    threadPageInflight.clear();
    return;
  }

  const prefix = `${url}::`;
  for (const key of Array.from(threadPageCache.keys())) {
    if (key.startsWith(prefix)) {
      threadPageCache.delete(key);
    }
  }
  for (const key of Array.from(threadPageInflight.keys())) {
    if (key.startsWith(prefix)) {
      threadPageInflight.delete(key);
    }
  }
}

export function useForumScraper() {
  const [categories, setCategories] = useState<ForumCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadIndex();
  }, []);

  const loadIndex = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await loadForumIndex();
      setCategories(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load forum');
    } finally {
      setLoading(false);
    }
  };

  return {
    categories,
    loading,
    error,
    refresh: loadIndex,
  };
}

export function useThreadList(section: ForumSection | null) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const loadedSectionRef = useRef<ForumSection | null>(null);
  const accumulatedThreadsRef = useRef<Thread[]>([]);
  const inflightPagesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!section) {
      loadedSectionRef.current = null;
      inflightPagesRef.current.clear();
      setThreads([]);
      setCurrentPage(1);
      setTotalPages(1);
      setHasMore(true);
      setLoading(false);
      setLoadingMore(false);
      setError(null);
      return;
    }

    if (loadedSectionRef.current?.id === section.id) return;

    loadedSectionRef.current = section;

    const cached = threadListCache.get(section.id);
    accumulatedThreadsRef.current = cached ?? [];
    if (cached && cached.length > 0) {
      const cachedMeta = threadListMetaCache.get(section.id) ?? { currentPage: 1, totalPages: 1 };
      setThreads(cached);
      setLoading(false);
      setLoadingMore(false);
      setError(null);
      setHasMore(cachedMeta.currentPage < cachedMeta.totalPages);
      setCurrentPage(cachedMeta.currentPage);
      setTotalPages(cachedMeta.totalPages);
      return;
    }

    loadData(section, 1, true);
  }, [section]);

  const loadData = async (sec: ForumSection, page: number, replace: boolean = false) => {
    const inflightKey = `${sec.id}:${page}:${replace ? 'replace' : 'append'}`;
    if (inflightPagesRef.current.has(inflightKey)) return;
    // 对于加载更多的情况，即使 page 大于 totalPages，也应该继续加载
    if (page > totalPages && !replace && page > 10) return; // 防止无限加载，限制最大页数为 10

    const cacheKey = `${sec.id}_page_${page}`;
    const cached = threadListCache.get(cacheKey);
    if (cached) {
      setError(null);
      if (replace) {
        const cachedMeta = threadListMetaCache.get(sec.id) ?? { currentPage: page, totalPages: page };
        setThreads(cached);
        setTotalPages(cachedMeta.totalPages);
        setCurrentPage(page);
        setHasMore(page < cachedMeta.totalPages);
        accumulatedThreadsRef.current = cached;
        threadListCache.set(sec.id, cached);
        threadListMetaCache.set(sec.id, {
          currentPage: page,
          totalPages: cachedMeta.totalPages,
        });
        setLoading(false);
        setLoadingMore(false);
      } else {
        const merged = mergeThreadsUnique(accumulatedThreadsRef.current, cached);
        setThreads(merged);
        setCurrentPage(page);
        const cachedMeta = threadListMetaCache.get(sec.id) ?? { currentPage: page, totalPages: Math.max(page, totalPages) };
        setHasMore(page < cachedMeta.totalPages);
        accumulatedThreadsRef.current = merged;
        threadListCache.set(sec.id, accumulatedThreadsRef.current);
        threadListMetaCache.set(sec.id, {
          currentPage: Math.max(page, cachedMeta.currentPage),
          totalPages: cachedMeta.totalPages,
        });
        setLoading(false);
        setLoadingMore(false);
      }
      return;
    }

    inflightPagesRef.current.add(inflightKey);
    if (replace) {
      setLoading(true);
    } else {
      setLoadingMore(true);
    }
    setError(null);

    try {
      let url = sec.url;
      if (url.includes('?')) {
        url += `&page=${page}`;
      } else {
        url += `?page=${page}`;
      }

      const data = await loadThreadList(url);

      if (replace) {
        setThreads(data.threads);
        setTotalPages(data.totalPages);
        setCurrentPage(1);
        setHasMore(data.totalPages > 1);
        accumulatedThreadsRef.current = data.threads;
        threadListMetaCache.set(sec.id, {
          currentPage: 1,
          totalPages: data.totalPages,
        });
      } else {
        const merged = mergeThreadsUnique(accumulatedThreadsRef.current, data.threads);
        setThreads(merged);
        setCurrentPage(page);
        setHasMore(page < data.totalPages);
        accumulatedThreadsRef.current = merged;
        threadListMetaCache.set(sec.id, {
          currentPage: page,
          totalPages: data.totalPages,
        });
      }

      threadListCache.set(cacheKey, data.threads);
      threadListCache.set(sec.id, accumulatedThreadsRef.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load thread list');
    } finally {
      inflightPagesRef.current.delete(inflightKey);
      setLoading(false);
      setLoadingMore(false);
    }
  };

  const refresh = async () => {
    if (!section) return;
    threadListCache.delete(section.id);
    threadListMetaCache.delete(section.id);
    for (const key of [...threadListCache.keys()]) {
      if (key.startsWith(`${section.id}_page_`)) {
        threadListCache.delete(key);
      }
    }
    await loadData(section, 1, true);
  };

  const loadMore = async () => {
    if (!section || loadingMore || !hasMore) return;
    await loadData(section, currentPage + 1);
  };

  return {
    threads,
    loading,
    loadingMore,
    error,
    hasMore,
    refresh,
    loadMore,
  };
}

export function useThread(url: string, page: number = 1, reloadKey: number = 0) {
  const [thread, setThread] = useState<ThreadData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!url) {
      setThread(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    const cacheKey = getThreadPageCacheKey(url, page);
    const cached = threadPageCache.get(cacheKey);
    if (cached) {
      setThread(cached);
      setLoading(false);
      setError(null);
      if (cached.currentPage < cached.totalPages) {
        const nextPage = cached.currentPage + 1;
        void fetchThreadPageCached(url, nextPage)
          .then((nextData) => {
            preloadThreadImages(nextData);
          })
          .catch(() => {});
      }
      preloadThreadImages(cached);
      return () => {
        cancelled = true;
      };
    }

    setLoading(true);
    setError(null);
    void fetchThreadPageCached(url, page)
      .then((data) => {
        if (cancelled) return;
        setThread(data);
        preloadThreadImages(data);
        if (data.currentPage < data.totalPages) {
          const nextPage = data.currentPage + 1;
          void fetchThreadPageCached(url, nextPage)
            .then((nextData) => {
              preloadThreadImages(nextData);
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load thread');
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [url, page, reloadKey]);

  return {
    thread,
    loading,
    error,
  };
}
