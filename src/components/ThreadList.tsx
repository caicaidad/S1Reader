import { useState, useRef, useCallback, useEffect } from 'react';
import type { Thread, ForumSection } from '../types';
import { useThreadList } from '../hooks/useForumScraper';
import { BookMarked, Loader2, Settings, RefreshCw, Search } from 'lucide-react';
import { formatNumber } from '../utils/format';
import type { ThreadListDisplayConfig } from '../hooks/useThreadListDisplay';
import { addThreadHistory } from '../services/threadLibrary';

interface ThreadListProps {
  section: ForumSection;
  onThreadClick: (thread: Thread) => void;
  onSettingsClick?: () => void;
  onSearchClick?: () => void;
  onLibraryClick?: () => void;
  displayConfig: ThreadListDisplayConfig;
}

const PULL_THRESHOLD = 60;
const PULL_MAX = PULL_THRESHOLD * 1.8;
const PULL_DECAY = PULL_THRESHOLD * 1.2;
const THREAD_LIST_SCROLL_STORAGE_KEY = 's1reader-thread-list-scroll';

interface ThreadListScrollState {
  scrollTop: number;
  timestamp: number;
  lastThreadId?: string;
}

function loadThreadListScrollMap(): Record<string, ThreadListScrollState> {
  try {
    const data = localStorage.getItem(THREAD_LIST_SCROLL_STORAGE_KEY);
    return data ? JSON.parse(data) : {};
  } catch {
    return {};
  }
}

function saveThreadListScrollMap(scrollMap: Record<string, ThreadListScrollState>) {
  try {
    localStorage.setItem(THREAD_LIST_SCROLL_STORAGE_KEY, JSON.stringify(scrollMap));
  } catch {
    // Ignore storage failures so scrolling still works normally.
  }
}

function getThreadListScroll(sectionId: string): number {
  const scrollMap = loadThreadListScrollMap();
  return scrollMap[sectionId]?.scrollTop ?? 0;
}

function getLastOpenedThreadId(sectionId: string): string | null {
  const scrollMap = loadThreadListScrollMap();
  return scrollMap[sectionId]?.lastThreadId ?? null;
}

function setThreadListScroll(sectionId: string, scrollTop: number, lastThreadId?: string) {
  const scrollMap = loadThreadListScrollMap();
  const existingState = scrollMap[sectionId];
  scrollMap[sectionId] = {
    scrollTop: Math.max(0, Math.round(scrollTop)),
    timestamp: Date.now(),
    lastThreadId: lastThreadId ?? existingState?.lastThreadId,
  };
  saveThreadListScrollMap(scrollMap);
}

function clearThreadListLastThread(sectionId: string) {
  const scrollMap = loadThreadListScrollMap();
  if (scrollMap[sectionId]) {
    delete scrollMap[sectionId].lastThreadId;
    saveThreadListScrollMap(scrollMap);
  }
}

const THREAD_LAST_SEEN_KEY = 's1reader-thread-last-seen';
const THREAD_LAST_SEEN_MAX = 500;
const THREAD_LAST_SEEN_TRIM = 300;

interface ThreadLastSeenEntry {
  replies: number;
  timestamp: number;
}

function loadThreadLastSeen(): Record<string, ThreadLastSeenEntry> {
  try {
    const data = localStorage.getItem(THREAD_LAST_SEEN_KEY);
    return data ? JSON.parse(data) : {};
  } catch {
    return {};
  }
}

function saveThreadLastSeen(map: Record<string, ThreadLastSeenEntry>) {
  try {
    const keys = Object.keys(map);
    if (keys.length > THREAD_LAST_SEEN_MAX) {
      const sorted = keys.sort((a, b) => map[b].timestamp - map[a].timestamp);
      const trimmed: Record<string, ThreadLastSeenEntry> = {};
      for (let i = 0; i < THREAD_LAST_SEEN_TRIM; i++) {
        trimmed[sorted[i]] = map[sorted[i]];
      }
      map = trimmed;
    }
    localStorage.setItem(THREAD_LAST_SEEN_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage failures.
  }
}

function getThreadLastSeenReplies(threadId: string): number | null {
  const map = loadThreadLastSeen();
  return map[threadId]?.replies ?? null;
}

function setThreadLastSeen(threadId: string, replies: number) {
  const map = loadThreadLastSeen();
  map[threadId] = { replies, timestamp: Date.now() };
  saveThreadLastSeen(map);
}

export function ThreadList({ section, onThreadClick, onSettingsClick, onSearchClick, onLibraryClick, displayConfig }: ThreadListProps) {
  const { threads, loading, loadingMore, hasMore, refresh, loadMore } = useThreadList(section);
  const [trackingPull, setTrackingPull] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef(0);
  const startScrollTopRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const prevSectionIdRef = useRef(section.id);
  const restoreOnceRef = useRef(false);

  const persistScrollPosition = useCallback((scrollTop: number) => {
    setThreadListScroll(section.id, scrollTop);
  }, [section.id]);

  // 切换版块时重置一次性标记
  useEffect(() => {
    if (prevSectionIdRef.current !== section.id) {
      prevSectionIdRef.current = section.id;
      restoreOnceRef.current = false;
    }
  }, [section.id]);

  // 恢复滚动位置：threads 就绪时执行一次
  useEffect(() => {
    if (restoreOnceRef.current) return;
    if (loading) return;
    if (threads.length === 0) return;

    const el = containerRef.current;
    if (!el) return;

    restoreOnceRef.current = true;

    const savedScrollTop = getThreadListScroll(section.id);
    const lastOpenedThreadId = getLastOpenedThreadId(section.id);

    const frameId = window.requestAnimationFrame(() => {
      const targetThreadEl = lastOpenedThreadId
        ? el.querySelector<HTMLElement>(`[data-thread-id="${lastOpenedThreadId}"]`)
        : null;
      const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);

      if (targetThreadEl) {
        const centeredScrollTop = targetThreadEl.offsetTop - (el.clientHeight - targetThreadEl.offsetHeight) / 2;
        el.scrollTop = Math.min(Math.max(0, centeredScrollTop), maxScrollTop);
      } else if (savedScrollTop > 0) {
        el.scrollTop = Math.min(savedScrollTop, maxScrollTop);
      }
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [loading, threads.length, section.id]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const el = containerRef.current;
    if (!el || refreshing) return;
    startYRef.current = e.touches[0].clientY;
    startScrollTopRef.current = el.scrollTop;
    setTrackingPull(true);
  }, [refreshing]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (!trackingPull || refreshing) return;
    const el = containerRef.current;
    if (!el) {
      setPullDistance(0);
      return;
    }

    const delta = e.touches[0].clientY - startYRef.current;

    if (delta <= 0) {
      setPullDistance(0);
      return;
    }

    const effectivePull = Math.max(0, delta - startScrollTopRef.current);
    if (effectivePull > 0 && el.scrollTop <= 0) {
      e.preventDefault();
      // Rubber-band damping: fast response near the top, more resistance as you pull further.
      const damped = PULL_MAX * (1 - Math.exp(-effectivePull / PULL_DECAY));
      const distance = Math.min(damped, PULL_MAX);
      setPullDistance(distance);
    } else {
      setPullDistance(0);
    }
  }, [trackingPull, refreshing]);

  const handleTouchEnd = useCallback(async () => {
    if (!trackingPull) return;
    setTrackingPull(false);
    if (pullDistance >= PULL_THRESHOLD && !refreshing) {
      setRefreshing(true);
      setPullDistance(PULL_THRESHOLD);
      await refresh();
      setRefreshing(false);
    }
    setPullDistance(0);
  }, [trackingPull, pullDistance, refreshing, refresh]);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const saved = loadThreadListScrollMap()[section.id];
    if (saved?.lastThreadId) {
      const threadEl = el.querySelector<HTMLElement>(`[data-thread-id="${saved.lastThreadId}"]`);
      if (threadEl) {
        const threadCenter = threadEl.offsetTop + threadEl.offsetHeight / 2;
        const viewCenter = el.scrollTop + el.clientHeight / 2;
        if (Math.abs(threadCenter - viewCenter) > el.clientHeight) {
          clearThreadListLastThread(section.id);
          persistScrollPosition(el.scrollTop);
        } else {
          persistScrollPosition(el.scrollTop);
        }
      } else {
        clearThreadListLastThread(section.id);
        persistScrollPosition(el.scrollTop);
      }
    } else {
      persistScrollPosition(el.scrollTop);
    }
    
    // 检测滚动到底部，加载更多
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight - scrollTop - clientHeight < 100 && !loadingMore && hasMore) {
      loadMore();
    }
  }, [section.id, persistScrollPosition, loadingMore, hasMore, loadMore]);

  const handleThreadSelect = useCallback((thread: Thread) => {
    const el = containerRef.current;
    if (el) {
      setThreadListScroll(section.id, el.scrollTop, thread.id);
    }
    setThreadLastSeen(thread.id, thread.replies);
    addThreadHistory({
      ...thread,
      sectionId: section.id,
      sectionName: section.name,
    });
    onThreadClick(thread);
  }, [onThreadClick, section.id, section.name]);

  const { showMeta, titleSize } = displayConfig;
  const titleClassName = titleSize === 'small'
    ? 'text-sm leading-snug'
    : titleSize === 'large'
      ? 'text-lg leading-snug'
      : 'text-base leading-snug';

  const pullIndicatorOpacity = Math.min(pullDistance / PULL_THRESHOLD, 1);
  const pullIndicatorRotate = pullDistance >= PULL_THRESHOLD ? 180 : 0;

  return (
    <div
      ref={containerRef}
      style={{ height: '100%', overflowY: 'auto' }}
      onScroll={handleScroll}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <div className="sticky top-0 z-10 app-chrome-bar border-b border-ide-border">
        <div
          className="flex items-center justify-center text-xs text-gray-500 overflow-hidden app-chrome-bar"
          style={{
            height: refreshing ? 36 : pullDistance > 0 ? pullDistance : 0,
            opacity: refreshing ? 1 : pullIndicatorOpacity,
            transition: trackingPull ? 'none' : 'height 180ms ease, opacity 180ms ease',
          }}
        >
          {refreshing ? (
            <Loader2 size={14} className="animate-spin mr-1.5" />
          ) : (
            <RefreshCw
              size={14}
              className="mr-1.5 transition-transform"
              style={{ transform: `rotate(${pullIndicatorRotate}deg)` }}
            />
          )}
          <span>{refreshing ? '刷新中...' : pullDistance >= PULL_THRESHOLD ? '释放刷新' : '下拉刷新'}</span>
        </div>

        <div className="px-2.5 py-2 app-chrome-bar flex items-center justify-between">
          <h2 className="text-lg font-bold text-ide-text-primary">{section.name}</h2>
          <div className="flex items-center gap-1">
            {onLibraryClick && (
              <button
                onClick={onLibraryClick}
                className="p-2 hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border"
                title="浏览记录与收藏"
              >
                <BookMarked size={18} />
              </button>
            )}
            {onSearchClick && (
              <button
                onClick={onSearchClick}
                className="p-2 hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border"
                title="搜索"
              >
                <Search size={18} />
              </button>
            )}
            {onSettingsClick && (
              <button
                onClick={onSettingsClick}
                className="p-2 hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border"
                title="设置"
              >
                <Settings size={18} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="divide-y divide-ide-border">
        {threads.map((thread) => (
            <div
              key={thread.id}
              data-thread-id={thread.id}
              className="thread-item px-2.5 py-2 border-b border-ide-border"
              onClick={() => handleThreadSelect(thread)}
            >
              <div>
                <div className={`font-medium text-ide-text-primary ${titleClassName}`}>
                  {thread.isSticky && (
                    <span className="inline-block px-1.5 py-0.5 mr-1 text-xs bg-ide-accent/20 text-ide-accent rounded">
                      置顶
                    </span>
                  )}
                  {thread.isClosed && (
                    <span className="inline-block px-1.5 py-0.5 mr-1 text-xs bg-gray-500/20 rounded">
                      关闭
                    </span>
                  )}
                  {thread.title}
                </div>
                {(() => {
                  const lastSeen = getThreadLastSeenReplies(thread.id);
                  const isSeen = lastSeen !== null;
                  const hasNew = isSeen && thread.replies > lastSeen;
                  const replyCountClass = isSeen ? 'text-ide-accent' : '';
                  return showMeta ? (
                    <div className="flex items-center justify-between text-xs text-gray-500 mt-1">
                      <span>{thread.author}</span>
                      <span className="ml-2 whitespace-nowrap">
                        <span className={`font-medium ${replyCountClass}`}>{formatNumber(thread.replies)}</span>
                        <span className={replyCountClass}> 回复</span>
                        {hasNew && <span className="text-red-500 font-medium ml-0.5">(New)</span>}
                        {thread.lastPostAuthor && <span className="ml-1.5">{thread.lastPostAuthor}</span>}
                        {thread.lastPostTime && <span className="ml-1.5">{thread.lastPostTime}</span>}
                      </span>
                    </div>
                  ) : (
                    <div className="text-xs text-gray-500 mt-0.5">
                      <span className={`font-medium ${replyCountClass}`}>{formatNumber(thread.replies)}</span>
                      <span className={replyCountClass}> 回复</span>
                      {hasNew && <span className="text-red-500 font-medium ml-0.5">(New)</span>}
                    </div>
                  );
                })()}
              </div>
            </div>
        ))}
        {threads.length === 0 && !loading && (
          <div className="p-4 text-center text-gray-500">
            No threads found in this section
          </div>
        )}
        {loadingMore && (
          <div className="p-4 text-center text-gray-500">
            <Loader2 size={16} className="animate-spin mx-auto mb-2" />
            <span>加载更多主题...</span>
          </div>
        )}
        {!hasMore && threads.length > 0 && (
          <div className="p-4 text-center text-gray-500 text-xs">
            已加载全部主题
          </div>
        )}
      </div>
    </div>
  );
}
