import { useState, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { TabBar } from './components/TabBar';
import { Panel } from './components/Panel';
import { ThemeProvider } from './contexts/ThemeContext';
import { AppProvider, useApp, addTab } from './contexts/AppContext';
import { SpeechSettingsProvider } from './contexts/SpeechSettingsContext';
import { useForumScraper } from './hooks/useForumScraper';
import { useTabBarConfig } from './hooks/useTabBarConfig';
import { MANUAL_FORUM_SECTIONS } from './config/manualSections';
import type { ForumSection, Thread } from './types';
import './App.css';

function AppContent() {
  const { categories, loading, error } = useForumScraper();
  const [currentError, setCurrentError] = useState<string | null>(null);
  const [isViewingThread, setIsViewingThread] = useState(false);
  const { state, dispatch } = useApp();

  console.log('AppContent rendered:', {
    categoriesLength: categories.length,
    loading,
    error,
    activeTabId: state.activeTabId,
    tabsLength: state.tabs.length
  });

  const scrapedSections = categories.flatMap(c => c.sections);
  const manualSections = MANUAL_FORUM_SECTIONS.filter(
    (manualSection) => !scrapedSections.some((section) => section.id === manualSection.id),
  );
  const allSections = [...scrapedSections, ...manualSections];
  const { visibleSections, config: tabBarConfig, toggleSection, reorderSections, resetConfig } = useTabBarConfig(allSections);

  const handleSectionClick = (section: ForumSection) => {
    setCurrentError(null);
    addTab(dispatch, {
      id: section.id,
      type: 'section',
      title: section.name,
      data: section,
      url: section.url,
    });
  };

  const handleThreadClick = (thread: Thread) => {
    setCurrentError(null);
    const activeTab = state.activeTabId ? state.tabs.find((t) => t.id === state.activeTabId) : null;
    const parentId = activeTab?.type === 'section' ? activeTab.id : activeTab?.parentId;
    addTab(dispatch, {
      id: thread.id,
      type: 'thread',
      title: thread.title,
      data: {
        id: thread.id,
        title: thread.title,
        posts: [],
        totalPages: 1,
        currentPage: 1,
      },
      url: thread.url,
      parentId,
    });
  };

  const handlePageChange = () => {
    setCurrentError(null);
  };

  const handleThreadViewChange = useCallback((viewing: boolean) => {
    setIsViewingThread(viewing);
  }, []);

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-ide-bg">
      <Panel
        loading={loading}
        error={currentError || error}
        onThreadClick={handleThreadClick}
        onPageChange={handlePageChange}
        onThreadViewChange={handleThreadViewChange}
        allSections={allSections}
        tabBarConfig={tabBarConfig}
        onToggleSection={toggleSection}
        onReorderSections={reorderSections}
        onResetTabBar={resetConfig}
      />
      {!isViewingThread && (
        <TabBar
          sections={visibleSections}
          loading={loading}
          onSectionClick={handleSectionClick}
        />
      )}
    </div>
  );
}

function App() {
  const showBrowserPhoneShell = !Capacitor.isNativePlatform();
  console.log('App rendered:', { showBrowserPhoneShell });

  return (
    <ThemeProvider>
      <AppProvider>
        <SpeechSettingsProvider>
          <div className={`desktop-phone-shell ${showBrowserPhoneShell ? 'desktop-phone-shell--enabled' : ''}`}>
            <div className={`desktop-phone-shell__device ${showBrowserPhoneShell ? 'desktop-phone-shell__device--enabled' : ''}`}>
              <div className="desktop-phone-shell__side-button desktop-phone-shell__side-button--mute" />
              <div className="desktop-phone-shell__side-button desktop-phone-shell__side-button--volume-up" />
              <div className="desktop-phone-shell__side-button desktop-phone-shell__side-button--volume-down" />
              <div className="desktop-phone-shell__side-button desktop-phone-shell__side-button--power" />
              <div className="desktop-phone-shell__dynamic-island">
                <div className="desktop-phone-shell__earpiece" />
                <div className="desktop-phone-shell__camera" />
              </div>
              <div className="desktop-phone-shell__screen">
                <AppContent />
              </div>
              <div className="desktop-phone-shell__home-indicator" />
            </div>
          </div>
        </SpeechSettingsProvider>
      </AppProvider>
    </ThemeProvider>
  );
}

export default App;
