import { useState } from 'react';
import { ChevronDown, ChevronRight, LogIn, LogOut, Moon, Sun } from 'lucide-react';
import type { ForumCategory, ForumSection } from '../types';
import { useApp } from '../contexts/AppContext';
import { useTheme } from '../contexts/ThemeContext';
import { addTab } from '../contexts/AppContext';

interface SidebarProps {
  categories: ForumCategory[];
  loading: boolean;
  onSectionClick: (section: ForumSection) => void;
  onLoginClick: () => void;
}

export function Sidebar({ categories, loading, onSectionClick, onLoginClick }: SidebarProps) {
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(categories.map(c => c.name))
  );
  const { state, dispatch } = useApp();
  const { isDark, toggleTheme } = useTheme();

  const toggleCategory = (name: string) => {
    const newExpanded = new Set(expandedCategories);
    if (newExpanded.has(name)) {
      newExpanded.delete(name);
    } else {
      newExpanded.add(name);
    }
    setExpandedCategories(newExpanded);
  };

  const handleSectionClick = (section: ForumSection) => {
    addTab(dispatch, {
      id: section.id,
      type: 'section',
      title: section.name,
      data: section,
      url: section.url,
    });
    onSectionClick(section);
  };

  return (
    <div className="w-64 h-full bg-ide-sidebar border-r border-ide-border flex flex-col">
      {/* Header */}
      <div className="h-12 border-b border-ide-border flex items-center px-4 justify-between">
        <h1 className="font-bold text-ide-text-primary">S1Reader</h1>
        <button
          onClick={toggleTheme}
          className="p-1 hover:bg-ide-border rounded"
          title="Toggle theme"
        >
          {isDark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto p-2">
        {loading ? (
          <div className="text-sm text-gray-500 p-2">Loading...</div>
        ) : (
          categories.map((category) => (
            <div key={category.name} className="mb-2">
              <div
                className="flex items-center cursor-pointer p-1 hover:bg-ide-border rounded"
                onClick={() => toggleCategory(category.name)}
              >
                {expandedCategories.has(category.name) ? (
                  <ChevronDown size={14} />
                ) : (
                  <ChevronRight size={14} />
                )}
                <span className="ml-1 font-medium text-sm text-ide-text-primary">
                  {category.name}
                </span>
              </div>
              {expandedCategories.has(category.name) && (
                <div className="ml-2 mt-1 space-y-1">
                  {category.sections.map((section) => (
                    <div
                      key={section.id}
                      className={`ide-sidebar-item text-sm ${
                        state.activeTabId === section.id ? 'active' : ''
                      }`}
                      onClick={() => handleSectionClick(section)}
                    >
                      {section.name}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Footer with auth status */}
      <div className="border-t border-ide-border p-2">
        {state.auth ? (
          <div className="flex items-center justify-between">
            <span className="text-xs text-ide-text">
              Logged in as {state.auth.username}
            </span>
            <button
              onClick={() => dispatch({ type: 'CLEAR_AUTH' })}
              className="p-1 hover:bg-ide-border rounded"
              title="Logout"
            >
              <LogOut size={14} />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <span className="text-xs text-ide-text">Not logged in</span>
            <button
              onClick={onLoginClick}
              className="p-1 hover:bg-ide-border rounded"
              title="Login"
            >
              <LogIn size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
