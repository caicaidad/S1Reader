import type { ForumSection } from '../types';
import { useApp } from '../contexts/AppContext';
import {
  alignItemsClass,
  justifyContentClass,
  sectionTabBarUi,
  selfAlignClass,
  textAlignClass,
} from '../config/navigationUi';

interface TabBarProps {
  sections: ForumSection[];
  loading: boolean;
  onSectionClick: (section: ForumSection) => void;
}

export function TabBar({ sections, loading, onSectionClick }: TabBarProps) {
  const { state } = useApp();
  const { bar, button } = sectionTabBarUi;

  const activeSectionId = state.activeTabId
    ? (() => {
        const tab = state.tabs.find(t => t.id === state.activeTabId);
        if (tab?.type === 'section') return tab.id;
        if (tab?.type === 'thread') return tab.parentId || null;
        return null;
      })()
    : null;

  return (
    <div className={`flex bg-ide-sidebar border-t border-ide-border ${bar.heightClass} ${bar.paddingXClass} ${bar.paddingTopClass || ''} ${bar.gapClass} ${alignItemsClass(bar.contentAlign)}`}>
      <div className={`flex-1 flex overflow-x-auto overflow-y-hidden ${bar.gapClass} ${alignItemsClass(bar.contentAlign)}`}>
        {loading ? (
          <span className={`text-sm text-ide-text ${sectionTabBarUi.loadingPaddingXClass} ${sectionTabBarUi.loadingPaddingTopClass || ''}`}>Loading...</span>
        ) : (
          sections.map((section) => {
            const isActive = section.id === activeSectionId;
            return (
              <button
                key={section.id}
                className={`${button.minWidthClass} ${button.heightClass} ${button.paddingXClass} ${button.paddingTopClass || ''} ${button.textSizeClass} ${button.textLeadingClass} rounded transition-colors whitespace-nowrap ${textAlignClass(button.textHorizontalAlign)} flex ${alignItemsClass(button.textVerticalAlign)} ${justifyContentClass(button.textHorizontalAlign)} ${selfAlignClass(button.selfAlign)} ${
                  isActive
                    ? 'bg-ide-accent text-white'
                    : 'text-ide-text hover:bg-ide-border'
                }`}
                onClick={() => onSectionClick(section)}
              >
                {section.name}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
