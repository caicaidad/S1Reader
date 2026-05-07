import { useState, useRef, useCallback, useEffect } from 'react';
import type { Thread, ForumSection } from '../types';
import { useThreadList } from '../hooks/useForumScraper';
import { Loader2, Settings, RefreshCw, Search } from 'lucide-react';
import { formatNumber } from '../utils/format';
import type { ThreadListDisplayConfig } from '../hooks/useThreadListDisplay';

interface ThreadListProps {
  section: ForumSection;
  onThreadClick: (thread: Thread) => void;
  onSettingsClick?: () => void;
  onSearchClick?: () => void;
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

export function ThreadList({ section, onThreadClick, onSettingsClick, onSearchClick, displayConfig }: ThreadListProps) {
  const { threads, loading, loadingMore, error, hasMore, refresh, loadMore } = useThreadList(section);
  const [trackingPull, setTrackingPull] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef(0);
  const startScrollTopRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const hasRestoredScrollRef = useRef(false);

  useEffect(() => {
    console.log('Section changed:', section?.name);
  }, [section]);

  console.log('ThreadList rendered:', {
    section: section?.name,
    threadsLength: threads.length,
    loading,
    loadingMore,
    error,
    hasMore
  });

  console.log('First 3 threads:', threads.slice(0, 3));

  const persistScrollPosition = useCallback((scrollTop: number) => {
    setThreadListScroll(section.id, scrollTop);
  }, [section.id]);

  // 当组件挂载或section变化时，重置滚动恢复标记
  useEffect(() => {
    hasRestoredScrollRef.current = false;
  }, [section.id]);

  // 当线程列表变化时，重置滚动恢复标记
  useEffect(() => {
    hasRestoredScrollRef.current = false;
  }, [threads.length]);

  // 当loading状态变化时，尝试恢复滚动位置
  useEffect(() => {
    if (loading) return;
    const el = containerRef.current;
    if (!el) return;
    if (threads.length === 0) return;

    // 强制重置恢复标记，确保每次loading结束后都尝试恢复滚动位置
    hasRestoredScrollRef.current = false;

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
      
      // 无论是否找到目标元素，都标记为已恢复
      hasRestoredScrollRef.current = true;
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [loading, section.id, threads.length]);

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
    persistScrollPosition(el.scrollTop);
    
    // 检测滚动到底部，加载更多
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight - scrollTop - clientHeight < 100 && !loadingMore && hasMore) {
      loadMore();
    }
  }, [persistScrollPosition, loadingMore, hasMore, loadMore]);

  const handleThreadSelect = useCallback((thread: Thread) => {
    const el = containerRef.current;
    if (el) {
      // 保存当前滚动位置和点击的线程ID
      setThreadListScroll(section.id, el.scrollTop, thread.id);
    }
    onThreadClick(thread);
  }, [onThreadClick, section.id]);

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
      <div
        className="flex items-center justify-center text-xs text-gray-500 overflow-hidden"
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

      <div className="divide-y divide-ide-border">
        <div className="px-2.5 py-2 bg-ide-tab flex items-center justify-between">
          <h2 className="text-lg font-bold text-ide-text-primary">{section.name}</h2>
          <div className="flex items-center gap-1">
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
        {threads.map((thread, index) => {
          console.log(`Rendering thread ${index}:`, thread.title);
          return (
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
                {showMeta ? (
                  <div className="flex items-center justify-between text-xs text-gray-500 mt-1">
                    <span>{thread.author}</span>
                    <span className="ml-2 whitespace-nowrap">
                      <span className="font-medium">{formatNumber(thread.replies)}</span> 回复
                      {thread.lastPostAuthor && <span className="ml-1.5">{thread.lastPostAuthor}</span>}
                      {thread.lastPostTime && <span className="ml-1.5">{thread.lastPostTime}</span>}
                    </span>
                  </div>
                ) : (
                  <div className="text-xs text-gray-500 mt-0.5">
                    <span className="font-medium">{formatNumber(thread.replies)}</span> 回复
                  </div>
                )}
              </div>
            </div>
          )
        })}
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
