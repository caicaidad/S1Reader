import type { ForumSection } from '../types';
import { useApp } from '../contexts/AppContext';

interface TabBarProps {
  sections: ForumSection[];
  loading: boolean;
  onSectionClick: (section: ForumSection) => void;
}

export function TabBar({ sections, loading, onSectionClick }: TabBarProps) {
  const { state } = useApp();

  const activeSectionId = state.activeTabId
    ? (() => {
        const tab = state.tabs.find(t => t.id === state.activeTabId);
        if (tab?.type === 'section') return tab.id;
        if (tab?.type === 'thread') return tab.parentId || null;
        return null;
      })()
    : null;

  return (
    <nav className="section-tabbar" aria-label="论坛版块">
      <div className="section-tabbar__scroll">
        {loading ? (
          <span className="section-tabbar__loading">Loading...</span>
        ) : (
          sections.map((section) => {
            const isActive = section.id === activeSectionId;
            return (
              <button
                key={section.id}
                className={`section-tabbar__item${isActive ? ' section-tabbar__item--active' : ''}`}
                onClick={() => onSectionClick(section)}
                type="button"
              >
                {section.name}
              </button>
            );
          })
        )}
      </div>
    </nav>
  );
}
