import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { BookMarked, Loader2, Settings as SettingsIcon, Search as SearchIcon } from 'lucide-react';
import type { ForumSection, Thread } from '../types';
import { useApp, switchTab, closeTab } from '../contexts/AppContext';
import { clearThreadPageCache, useThread } from '../hooks/useForumScraper';
import { useReadProgress } from '../hooks/useReadProgress';
import type { TabBarConfig } from '../hooks/useTabBarConfig';
import { useThreadListDisplay } from '../hooks/useThreadListDisplay';
import {
  addThreadHistory,
  getFavoriteThreads,
  getThreadHistory,
  toggleFavoriteThread,
  type StoredThreadRecord,
} from '../services/threadLibrary';
import { ThreadList } from './ThreadList';
import { ThreadView } from './ThreadView';
import { Settings } from './Settings';
import { SearchView } from './SearchView';
import { LibraryView } from './LibraryView';

interface PanelProps {
  loading: boolean;
  error: string | null;
  onThreadClick: (thread: Thread) => void;
  onPageChange: (page: number) => void;
  onThreadViewChange?: (isViewingThread: boolean) => void;
  allSections: ForumSection[];
  tabBarConfig: TabBarConfig;
  onToggleSection: (id: string) => void;
  onReorderSections: (ids: string[]) => void;
  onResetTabBar: () => void;
}

export function Panel({ loading: globalLoading, error: globalError, onThreadClick, onPageChange, onThreadViewChange, allSections, tabBarConfig, onToggleSection, onReorderSections, onResetTabBar }: PanelProps) {
  const { state, dispatch } = useApp();
  const { getProgress } = useReadProgress();
  const { config: displayConfig, updateConfig: updateDisplayConfig } = useThreadListDisplay();
  const activeTab = state.activeTabId ? state.tabs.find((t) => t.id === state.activeTabId) : null;
  const [currentPage, setCurrentPage] = useState(1);
  const [showSettings, setShowSettings] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [libraryRecords, setLibraryRecords] = useState(() => ({
    history: getThreadHistory(),
    favorites: getFavoriteThreads(),
  }));
  const [searchOriginTabId, setSearchOriginTabId] = useState<string | null>(null);
  const [searchThreadId, setSearchThreadId] = useState<string | null>(null);
  const [threadReloadKey, setThreadReloadKey] = useState(0);
  const mainRef = useRef<HTMLElement>(null);
  const isAndroidApp = Capacitor.getPlatform() === 'android';

  const isThreadTab = activeTab?.type === 'thread' && !!activeTab.url;

  useEffect(() => {
    onThreadViewChange?.(!!isThreadTab);
  }, [isThreadTab, onThreadViewChange]);

  const { thread: loadedThread, loading: threadLoading, error: threadError } = useThread(
    isThreadTab ? activeTab!.url! : '',
    currentPage,
    threadReloadKey
  );

  const activeThreadRecord = useMemo<StoredThreadRecord | null>(() => {
    if (!activeTab || activeTab.type !== 'thread' || !activeTab.url) return null;

    return {
      id: activeTab.id,
      title: loadedThread?.title || activeTab.title,
      url: activeTab.url,
      sectionId: activeTab.parentId,
    };
  }, [activeTab, loadedThread?.title]);

  const favoriteIds = useMemo(() => {
    return new Set(libraryRecords.favorites.map((record) => record.id));
  }, [libraryRecords.favorites]);

  const isActiveThreadFavorite = activeThreadRecord ? favoriteIds.has(activeThreadRecord.id) : false;

  const refreshLibrary = () => {
    setLibraryRecords({
      history: getThreadHistory(),
      favorites: getFavoriteThreads(),
    });
  };

  useEffect(() => {
    if (!activeTab) {
      setCurrentPage(1);
      return;
    }
    if (activeTab.type === 'thread') {
      const saved = getProgress(activeTab.id);
      if (saved?.page && saved.page > 1) {
        setCurrentPage(saved.page);
        return;
      }
    }
    setCurrentPage(1);
  }, [activeTab, getProgress]);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    onPageChange(page);
  };

  const handleBackToList = useCallback(() => {
    if (activeTab?.id === searchThreadId) {
      setShowSearch(true);
      closeTab(dispatch, activeTab.id);
      if (searchOriginTabId) {
        switchTab(dispatch, searchOriginTabId);
      }
      return;
    }
    if (activeTab?.type === 'thread') {
      closeTab(dispatch, activeTab.id);
    }
  }, [activeTab, dispatch, searchOriginTabId, searchThreadId]);

  const openSearch = () => {
    setSearchOriginTabId(activeTab?.id || null);
    setShowSearch(true);
  };

  const closeSearchView = () => {
    setShowSearch(false);
    setSearchOriginTabId(null);
    setSearchThreadId(null);
  };

  const openLibrary = () => {
    setShowLibrary(true);
  };

  const closeLibraryView = () => {
    setShowLibrary(false);
  };

  const handleSearchThreadClick = (thread: Thread) => {
    setSearchThreadId(thread.id);
    setShowSearch(false);
    onThreadClick(thread);
  };

  const handleLibraryThreadClick = (thread: Thread) => {
    setShowLibrary(false);
    onThreadClick(thread);
  };

  const handleToggleFavorite = () => {
    if (!activeThreadRecord) return;
    toggleFavoriteThread(activeThreadRecord);
    refreshLibrary();
  };

  const handleReplySubmitted = useCallback(() => {
    if (activeTab?.type !== 'thread' || !activeTab.url) return;
    clearThreadPageCache(activeTab.url);
    setThreadReloadKey((key) => key + 1);
  }, [activeTab]);

  useEffect(() => {
    if (!activeThreadRecord || !loadedThread) return;

    addThreadHistory({
      ...activeThreadRecord,
      title: loadedThread.title || activeThreadRecord.title,
    });
    refreshLibrary();
  }, [activeThreadRecord, loadedThread]);

  useEffect(() => {
    if (!isAndroidApp) return;

    let listenerHandle: { remove: () => Promise<void> } | null = null;

    const registerBackHandler = async () => {
      listenerHandle = await CapacitorApp.addListener('backButton', () => {
        if (showLibrary) {
          closeLibraryView();
          return;
        }
        if (showSearch) {
          closeSearchView();
          return;
        }
        if (showSettings) {
          setShowSettings(false);
          return;
        }
        if (activeTab?.type === 'thread') {
          handleBackToList();
          return;
        }
        if (activeTab) {
          closeTab(dispatch, activeTab.id);
          return;
        }
        void CapacitorApp.minimizeApp();
      });
    };

    void registerBackHandler();

    return () => {
      if (listenerHandle) {
        void listenerHandle.remove();
      }
    };
  }, [activeTab, dispatch, handleBackToList, isAndroidApp, showLibrary, showSearch, showSettings, searchThreadId, searchOriginTabId]);

  const renderContent = () => {
    console.log('activeTab:', activeTab);
    
    if (showSettings) {
      return <Settings onClose={() => setShowSettings(false)} allSections={allSections} tabBarConfig={tabBarConfig} onToggleSection={onToggleSection} onReorderSections={onReorderSections} onResetTabBar={onResetTabBar} displayConfig={displayConfig} onUpdateDisplayConfig={updateDisplayConfig} />;
    }

    if (!activeTab) {
      return (
        <div className="flex items-center justify-center h-full text-ide-text relative">
          <div className="absolute top-3 right-3 flex items-center gap-1">
            <button
              onClick={openLibrary}
              className="p-2 hover:bg-ide-border rounded transition-colors text-ide-text"
              title="浏览记录与收藏"
            >
              <BookMarked size={20} />
            </button>
            <button
              onClick={openSearch}
              className="p-2 hover:bg-ide-border rounded transition-colors text-ide-text"
              title="搜索"
            >
              <SearchIcon size={20} />
            </button>
            <button
              onClick={() => setShowSettings(true)}
              className="p-2 hover:bg-ide-border rounded transition-colors text-ide-text"
              title="设置"
            >
              <SettingsIcon size={20} />
            </button>
          </div>
          <div className="text-center">
            <h2 className="text-xl font-bold mb-2">Welcome to S1Reader</h2>
            <p>Click a forum section below to start browsing</p>
          </div>
        </div>
      );
    }

    if (globalLoading) {
      return (
        <div className="flex items-center justify-center h-full">
          <Loader2 className="animate-spin mr-2" />
          <span>Loading forum index...</span>
        </div>
      );
    }

    if (globalError) {
      return (
        <div className="flex items-center justify-center h-full">
          <div className="text-red-500">
            <h2 className="text-lg font-bold mb-2">Error</h2>
            <p>{globalError}</p>
          </div>
        </div>
      );
    }

    if (activeTab.type === 'section') {
      return (
        <ThreadList
          key={activeTab.id}
          section={activeTab.data as ForumSection}
          onThreadClick={onThreadClick}
          onSettingsClick={() => setShowSettings(true)}
          onSearchClick={openSearch}
          onLibraryClick={openLibrary}
          displayConfig={displayConfig}
        />
      );
    }

    if (activeTab.type === 'thread') {
      if (threadLoading && !loadedThread) {
        return (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="animate-spin mr-2" />
            <span>Loading thread...</span>
          </div>
        );
      }

      if (threadError) {
        return (
          <div className="flex items-center justify-center h-full">
            <div className="text-red-500">
              <h2 className="text-lg font-bold mb-2">Error</h2>
              <p>{threadError}</p>
            </div>
          </div>
        );
      }

      if (!loadedThread) {
        return (
          <div className="flex items-center justify-center h-full text-ide-text">
            <span>No thread data</span>
          </div>
        );
      }

      return (
        <ThreadView
          thread={loadedThread}
          threadId={activeTab.id}
          displayConfig={displayConfig}
          onPageChange={handlePageChange}
          onThreadClick={onThreadClick}
          onBack={handleBackToList}
          isFavorite={isActiveThreadFavorite}
          onToggleFavorite={handleToggleFavorite}
          onReplySubmitted={handleReplySubmitted}
        />
      );
    }

    return null;
  };

  const [swipeStartX, setSwipeStartX] = useState<number | null>(null);
  const [swipeStartY, setSwipeStartY] = useState<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isAndroidApp) return;
    setSwipeStartX(e.touches[0].clientX);
    setSwipeStartY(e.touches[0].clientY);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (isAndroidApp || swipeStartX === null || swipeStartY === null) return;
    const deltaX = e.changedTouches[0].clientX - swipeStartX;
    const deltaY = Math.abs(e.changedTouches[0].clientY - swipeStartY);
    if (swipeStartX < 24 && deltaX > 80 && deltaY < 40 && activeTab?.type === 'thread') {
      handleBackToList();
    }
    setSwipeStartX(null);
    setSwipeStartY(null);
  };

  return (
    <main
      ref={mainRef}
      style={{ position: 'relative', flex: 1, overflow: 'auto' }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {renderContent()}
      <div className={showSearch ? 'absolute inset-0 z-20' : 'hidden'}>
        <SearchView onClose={closeSearchView} onThreadClick={handleSearchThreadClick} displayConfig={displayConfig} />
      </div>
      <div className={showLibrary ? 'absolute inset-0 z-20' : 'hidden'}>
        <LibraryView
          onClose={closeLibraryView}
          onThreadClick={handleLibraryThreadClick}
          displayConfig={displayConfig}
          historyRecords={libraryRecords.history}
          favoriteRecords={libraryRecords.favorites}
        />
      </div>
    </main>
  );
}
